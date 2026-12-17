// 把编译、贴图上传和替换分散到不同帧。预热的是最终材质，包含摆尾、焦散等注入。
import { Group } from 'three';

const UPLOADS_PER_FRAME = 1;

// compileAsync 在返回 Promise 之前同步选择程序，必须立即还原目标，避免影响正在渲染的画面。
export async function compileForScene(renderer, object, camera, scene, target) {
  const previous = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    return renderer.compileAsync(object, camera, scene);
  } finally {
    renderer.setRenderTarget(previous);
  }
}

export function createModelWarmup(renderer, scene, camera, target, grade) {
  const pending = [], uploads = [], ready = [];
  const uploaded = new WeakSet();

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
    Promise.all([compiled, initialized]).then(() => ready.push(job), job.reject);
  }

  return {
    enqueue(build) {
      return new Promise((resolve, reject) => pending.push({ build, resolve, reject }));
    },
    // 每个渲染帧只替换一类模型，同类的多个变体一起切换，保持分配顺序不变。
    tick() {
      if (pending.length) {
        const job = pending.shift();
        try { prepare(job); } catch (err) { job.reject(err); }
      }
      for (let i = 0; i < UPLOADS_PER_FRAME && uploads.length; i++) uploads.shift()();
      if (!ready.length) return false;
      const job = ready.shift();
      try { job.swap(); job.resolve(); } catch (err) { job.reject(err); }
      return true;
    },
  };
}
