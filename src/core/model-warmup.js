// 把编译、贴图上传和替换分散到不同帧。预热的是最终材质，包含摆尾、焦散等注入。
import { Box2, Group, Texture, Vector2 } from 'three';

const UPLOADS_PER_FRAME = 1;
const STARTUP_UPLOADS = 4;
const STARTUP_BUDGET_MS = 9;
const MAX_DRAIN_MS = 2500;
const RESOURCE_GAP_MS = 140;
const FIRST_ARRIVAL_MS = 400; // 首批模型还要先读取清单和解码
const STREAM_PIXELS = 1024 * 1024; // 游动时大图分成约一百万像素的小段
const STREAM_JOBS = 2; // 海景可见后，限制同时编译和上传的模型种类

// 迟到的 2K 位图分行上传。用原来的 ImageBitmap 做来源，不重采样，也不复制一张 CPU 像素表。
function textureUpload(renderer, texture) {
  let source, rows, y = 0;
  return (starting) => {
    const image = texture.image;
    if (!source) {
      if (starting || typeof ImageBitmap === 'undefined' || !(image instanceof ImageBitmap)
        || image.width * image.height <= STREAM_PIXELS || texture.flipY || texture.mipmaps.length
        || Math.max(image.width, image.height) > renderer.capabilities.maxTextureSize) {
        renderer.initTexture(texture);
        return true;
      }
      rows = Math.max(1, Math.floor(STREAM_PIXELS / image.width));
      source = new Texture(image);
      // 只分配原尺寸的显存，恢复标志以便上下文重建时仍可整张上传。
      texture.source.dataReady = false;
      try { renderer.initTexture(texture); } finally { texture.source.dataReady = true; }
    }

    const end = Math.min(image.height, y + rows);
    const start = new Vector2(0, y);
    const rect = new Box2(start, new Vector2(image.width, end));
    const auto = texture.mipmapsAutoUpdate;
    texture.mipmapsAutoUpdate = auto && end === image.height;
    try {
      renderer.copyTextureToTexture(source, texture, rect, start);
    } finally {
      texture.mipmapsAutoUpdate = auto;
    }
    y = end;
    return y === image.height;
  };
}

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
  let lastArrival = null;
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
      for (const texture of textures) {
        const upload = textureUpload(renderer, texture);
        uploads.push((starting) => {
          if (!uploaded.has(texture)) {
            try {
              if (!upload(starting)) return false;
              uploaded.add(texture);
            } catch (err) { reject(err); return true; }
          }
          if (--left === 0) resolve();
          return true;
        });
      }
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
      const start = performance.now();
      const deadline = start + MAX_DRAIN_MS;
      while (performance.now() < deadline) {
        const waitUntil = lastArrival === null ? start + FIRST_ARRIVAL_MS : lastArrival + RESOURCE_GAP_MS;
        if (!pending.length && !preparing && !ready.length && performance.now() >= waitUntil) break;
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
      if (pending.length && (starting || preparing < STREAM_JOBS)) {
        const job = pending.shift();
        try { prepare(job); } catch (err) { job.reject(err); }
      }
      // 还没开始绘制海景时利用空隙多传几张。游动时每帧只传一张小图或一段大图。
      const limit = starting ? STARTUP_UPLOADS : UPLOADS_PER_FRAME;
      for (let i = 0; i < limit && uploads.length; i++) {
        if (uploads[0](starting)) uploads.shift();
        if (starting && performance.now() >= deadline) break;
      }
      if (compilingScene || !ready.length) return false;
      const job = ready.shift();
      try { job.swap(); job.resolve(); } catch (err) { job.reject(err); }
      return true;
    },
  };
}
