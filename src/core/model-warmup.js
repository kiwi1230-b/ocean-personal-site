// 把编译、贴图上传和替换分散到不同帧。预热的是最终材质，包含摆尾、焦散等注入。
import { Group } from 'three';

const UPLOADS_PER_FRAME = 1;
const STARTUP_UPLOADS = 4;
const STARTUP_BUDGET_MS = 9;
const MAX_DRAIN_MS = 2500;
const RESOURCE_GAP_MS = 140;

// compileAsync 在返回 Promise 之前同步选择程序，必须立即还原目标，避免影响正在渲染的画面。
export async function compileForScene(renderer, object, camera, scene, target) {
  const previous = renderer.getRenderTarget();
  const known = new Set(renderer.info.programs);
  let compiled, programs;
  try {
    renderer.setRenderTarget(target);
    compiled = renderer.compileAsync(object, camera, scene);
    programs = renderer.info.programs.filter((program) => !known.has(program));
  } finally {
    renderer.setRenderTarget(previous);
  }
  await compiled;
  // Three r187 只等链接完成，直到第一次可见才查询参数位置。预先填充水母等远处材质的缓存。
  // 异步期间占位模型可能已被释放。后续版本若不再提供此缓存接口，沿用首次绘制的初始化。
  for (const program of programs) {
    if (program.program && program.isReady?.()) program.getUniforms?.();
  }
}

export function createModelWarmup(renderer, scene, camera, target, grade) {
  const pending = [], uploads = [], ready = [];
  const uploaded = new WeakSet();
  let lastArrival = 0;
  let preparing = 0;
  let compilingScene = false;

  function prepare(job) {
    const stage = new Group();
    const changes = job.build();
    for (const change of changes) stage.add(change.object);
    grade?.(stage);
    const textures = new Set();
    stage.traverse((node) => {
      if (!node.material) return;
      for (const mat of [node.material].flat()) {
        for (const value of Object.values(mat)) if (value?.isTexture && !uploaded.has(value)) textures.add(value);
      }
    });
    job.swap = () => changes.forEach((change) => change.swap());
    const compiled = compileForScene(renderer, stage, camera, scene, target);
    const initialized = new Promise((resolve, reject) => {
      if (!textures.size) return resolve();
      let left = textures.size;
      for (const texture of textures) uploads.push(() => {
        if (!uploaded.has(texture)) {
          try { renderer.initTexture(texture); } catch (err) { reject(err); return; }
          uploaded.add(texture);
        }
        if (--left === 0) resolve();
      });
    });
    preparing++;
    Promise.all([compiled, initialized]).then(() => {
      preparing--;
      ready.push(job);
    }, (error) => {
      preparing--;
      job.reject(error);
    });
  }

  return {
    async start(extraMaps = []) {
      // 代码生成的鱼鳞不经过模型队列。首次贴图初始化会读显卡参数，放在批量编译之前。
      for (const map of extraMaps) renderer.initTexture(map);
      // 先处理已经陆续到达的模型，避免把立即会被换掉的占位材质也编译一遍。
      // 下载有间断就先绘制海景，慢网和大批模型均不会阻塞首屏。
      lastArrival = performance.now();
      const deadline = lastArrival + MAX_DRAIN_MS;
      while (performance.now() < deadline) {
        if (!pending.length && !preparing && !ready.length && performance.now() - lastArrival >= RESOURCE_GAP_MS) break;
        await new Promise(requestAnimationFrame);
      }
      // 等场景编译完再释放占位材质，避免显卡仍在查询即将被删除的程序。
      compilingScene = true;
      try {
        await compileForScene(renderer, scene, camera, scene, target);
      } finally {
        compilingScene = false;
      }
    },
    enqueue(build) {
      lastArrival = performance.now();
      return new Promise((resolve, reject) => pending.push({ build, resolve, reject }));
    },
    // 每个渲染帧只替换一类模型，同类的多个变体一起切换，保持分配顺序不变。
    tick(starting = false) {
      const deadline = starting ? performance.now() + STARTUP_BUDGET_MS : 0;
      if (pending.length) {
        const job = pending.shift();
        try { prepare(job); } catch (err) { job.reject(err); }
      }
      // 还没开始绘制海景时利用空隙多传几张。一旦开始游动，仍按每帧一张处理迟到的模型。
      const limit = starting ? STARTUP_UPLOADS : UPLOADS_PER_FRAME;
      for (let i = 0; i < limit && uploads.length; i++) {
        uploads.shift()();
        if (starting && performance.now() >= deadline) break;
      }
      if (compilingScene || !ready.length) return false;
      const job = ready.shift();
      try { job.swap(); job.resolve(); } catch (err) { job.reject(err); }
      return true;
    },
  };
}
