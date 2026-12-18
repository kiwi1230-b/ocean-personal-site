// 把编译、贴图上传和替换分散到不同帧。预热的是最终材质，包含摆尾、焦散等注入。
import { Box2, Group, Texture, Vector2 } from 'three';
import { createTextureWindow } from './texture-window.js';
import { startup } from './startup-trace.js';

const UPLOADS_PER_FRAME = 1;
const STARTUP_UPLOADS = 2;
const STARTUP_BUDGET_MS = 6;
const STREAM_PIXELS = 1024 * 1024; // 每段最多约一百万像素，进场时也不整张提交 2K 大图。
const STREAM_JOBS = 2; // 海景可见后，限制同时编译和上传的模型种类
const PROGRAM_BATCH = 3; // 同一帧不要给驱动连续提交整片海域的着色器

export function nextStartupFrame() {
  return new Promise(resolve => requestAnimationFrame(resolve));
}

// 2K 位图分行上传。用原来的 ImageBitmap 做来源，不重采样，也不复制一张 CPU 像素表。
function textureUpload(renderer, texture) {
  let source, rows, y = 0;
  return () => {
    const image = texture.image;
    if (!source) {
      if (typeof ImageBitmap === 'undefined' || !(image instanceof ImageBitmap)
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
    if (renderer.extensions?.has('KHR_parallel_shader_compile') === false) {
      // 不支持并行编译的驱动不能轮询完成状态。先分帧提交，再查链接和参数。
      renderer.compile(object, camera, scene);
      compiled = nextStartupFrame();
    } else compiled = renderer.compileAsync(object, camera, scene);
    programs = renderer.info.programs.filter((program) => !known.has(program));
  } finally {
    renderer.setRenderTarget(previous);
  }
  await compiled;
  // Three r187 只等链接完成，直到第一次可见才查询参数位置。预先填充水母等远处材质的缓存。
  // 异步期间占位模型可能已被释放。后续版本若不再提供此缓存接口，沿用首次绘制的初始化。
  let deadline = performance.now() + STARTUP_BUDGET_MS;
  for (const program of programs) {
    if (performance.now() > deadline) {
      await nextStartupFrame();
      deadline = performance.now() + STARTUP_BUDGET_MS;
    }
    startup?.inspect([program]);
    if (program.program && program.isReady?.()) program.getUniforms?.();
  }
}

// 固定场景里数百个对象复用少量程序。按实际新增程序分批，保持遍历顺序、父子关系和灯光不变。
export async function compileInBatches(renderer, scene, camera, target) {
  const meshes = [];
  scene.traverse(node => { if (node.material) meshes.push(node); });
  if (meshes.length <= PROGRAM_BATCH) return compileForScene(renderer, scene, camera, scene, target);
  const batch = new Group();
  let cursor = 0;
  // Three 的 compile 同步访问材质。只提供这一批的只读遍历，不把物件从原场景移除。
  batch.traverse = visit => {
    const limit = renderer.info.programs.length + PROGRAM_BATCH;
    while (cursor < meshes.length && renderer.info.programs.length < limit) visit(meshes[cursor++]);
  };
  // 能并行编译时，前一批在驱动里链接的同时，下一帧可以再交一批。最多两批，防止积压。
  const parallel = renderer.extensions?.has('KHR_parallel_shader_compile');
  async function submit(defer) {
    if (defer) await nextStartupFrame();
    if (cursor < meshes.length) {
      await Promise.all([compileForScene(renderer, batch, camera, scene, target), nextStartupFrame()]);
    }
  }
  while (cursor < meshes.length) await Promise.all([submit(false), parallel && submit(true)]);
}

export function createModelWarmup(renderer, scene, camera, target, grade) {
  const pending = [], uploads = [], ready = [];
  const uploaded = new WeakSet();
  let windowed;
  let preparing = 0;
  let compilingScene = false;
  let firstUpload = true;

  function prepare(job, distance) {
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
    if (job.span) {
      if (!windowed) {
        windowed = createTextureWindow(renderer);
        renderer.domElement.addEventListener('webglcontextlost', windowed.release);
      }
      if (!windowed.register(textures, job.span, distance)) textures.clear();
    }
    const compiled = compileForScene(renderer, stage, camera, scene, target);
    const initialized = new Promise((resolve, reject) => {
      if (!textures.size) return resolve();
      let left = textures.size;
      for (const texture of textures) {
        const upload = textureUpload(renderer, texture);
        uploads.push(() => {
          if (!uploaded.has(texture)) {
            try {
              if (!upload()) return false;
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
      // 固定场景可以在下载期间预热，当前海域的模型各自在 prepare 中预热。
      // 等场景编译完再释放占位材质，避免显卡仍在查询即将被删除的程序。
      compilingScene = true;
      try {
        await compileInBatches(renderer, scene, camera, target);
      } finally {
        compilingScene = false;
      }
    },
    enqueue(build, span) {
      return new Promise((resolve, reject) => pending.push({ build, span, resolve, reject }));
    },
    // 每个渲染帧只替换一类模型，同类的多个变体一起切换，保持分配顺序不变。
    tick(starting = false, distance = 0) {
      const deadline = starting ? performance.now() + STARTUP_BUDGET_MS : 0;
      if (pending.length && preparing < STREAM_JOBS) {
        const job = pending.shift();
        try { prepare(job, distance); } catch (err) { job.reject(err); }
      }
      // 还没开始绘制海景时利用空隙多传几张。游动时每帧只传一张小图或一段大图。
      const limit = starting ? STARTUP_UPLOADS : UPLOADS_PER_FRAME;
      if (firstUpload && uploads.length) {
        firstUpload = false;
        startup?.mark('上传贴图');
      }
      windowed?.update(distance, uploads.length === 0);
      for (let i = 0; i < limit && uploads.length; i++) {
        if (uploads[0]()) uploads.shift();
        if (starting && performance.now() >= deadline) break;
      }
      if (compilingScene || !ready.length) return false;
      const job = ready.shift();
      try { job.swap(); job.resolve(); } catch (err) { job.reject(err); }
      return true;
    },
  };
}
