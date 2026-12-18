// 由本地 Playwright 测试注入，独立于网站和诊断页。所有读回都放在计时之外。
export function watchStartup() {
  const timeline = window.__startupProbe = { longest: 0, slow: [], steps: [], finish: 0 };
  const write = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    if (key === 'ocean-startup') {
      const step = JSON.parse(value).steps.at(-1)?.[0];
      if (step && step !== timeline.steps.at(-1)?.[0]) timeline.steps.push([step, performance.now()]);
    }
    return write.apply(this, arguments);
  };
  let last = performance.now();
  function sample() {
    const now = performance.now();
    const delta = now - last;
    timeline.longest = Math.max(timeline.longest, delta);
    if (delta > 50) timeline.slow.push({ at: last, ms: delta, step: timeline.steps.at(-1)?.[0] });
    last = now;
    const fallback = document.querySelector('body.is-reading #enter-ocean:not([hidden])');
    const failed = document.querySelector('#loader.has-error, .scene-pause[open] div:not([hidden])');
    if (fallback || failed || (window.__ocean && !document.body.classList.contains('is-loading'))) {
      timeline.finish = now;
      timeline.mode = failed ? 'error' : fallback ? 'static' : 'scene';
      Storage.prototype.setItem = write;
      return;
    }
    requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
}

export function inspectStart() {
  const o = window.__ocean;
  const gl = o?.renderer.getContext();
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    ...window.__startupProbe,
    trace: JSON.parse(localStorage.getItem('ocean-startup')),
    renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
    dimensions: gl && [gl.drawingBufferWidth, gl.drawingBufferHeight],
    staticLink: document.querySelector('body.is-reading #enter-ocean')?.textContent,
  };
}

export async function swim() {
  const { modelsReady, renderer, scene, travel, quality, fpsGuard } = window.__ocean;
  const idleLimit = 120000;
  // 纯软件渲染每帧要数秒，远处模型仍按帧逐件上传。只在上传连续两分钟没有进展时判定为卡住。
  let latest = performance.now(), previousCount = '';
  let timer;
  try {
    await Promise.race([modelsReady, new Promise((_, reject) => {
      timer = setInterval(() => {
        const { geometries, textures } = renderer.info.memory;
        const progress = [geometries, textures, renderer.info.programs.length].join('/');
        if (progress !== previousCount) {
          previousCount = progress;
          latest = performance.now();
        }
        if (renderer.getContext().isContextLost() || performance.now() - latest > idleLimit) {
          reject(Error('海域资源加载中断，几何、纹理、程序数为 ' + progress));
        }
      }, 2000);
    })]);
  } finally {
    clearInterval(timer);
  }
  const draw = renderer.render;
  let frames = 0;
  const state = () => ({
    ratio: renderer.getPixelRatio(), density: quality.density,
    effects: ['shadows', 'dof', 'bloom'].filter(k => fpsGuard.enabled(k)),
  });
  const start = state();
  const next = () => new Promise(resolve => requestAnimationFrame(resolve));
  await next();
  renderer.render = function (object, camera) {
    if (object === scene) frames++;
    return draw.apply(this, arguments);
  };
  const from = travel.distance;
  travel.flyTo(Infinity);
  const target = travel.flyTarget;
  const begin = performance.now();
  let changed = begin, previous = from;
  try {
    do {
      await next();
      if (renderer.getContext().isContextLost()) throw Error('游动中丢失 WebGL 上下文');
      if (document.querySelector('#loader.has-error')) throw Error('后续海域加载失败');
      if (travel.distance !== previous) {
        previous = travel.distance;
        changed = performance.now();
      } else if (performance.now() - changed > idleLimit) throw Error('游动停在 ' + previous + ' m');
    } while (travel.flyTarget !== null);
    const ms = performance.now() - begin;
    return { frames, ms, fps: frames * 1000 / ms, from, to: travel.distance, target, start, end: state() };
  } finally {
    renderer.render = draw;
    renderer.setAnimationLoop(null);
  }
}

// 固定机位在另一次冻结启动中逐个重画，避免慢设备游动期间的自动保护影响特效覆盖。
export function inspectView(distance) {
  const { renderer: r, travel, postfx, frame } = window.__ocean;
  const gl = r.getContext();
  const failures = [];
  function check(phase) {
    const code = gl.getError();
    if (code) failures.push({ phase, code });
  }
  check('进入机位');
  travel.jumpTo(distance);
  frame(0);
  frame(0);
  check('绘制海景');
  const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
  const colors = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, colors);
  check('读取画布');
  let black = 0, white = 0, blank = 0, light = 0, invalid = 0;
  let lowest = 255, highest = 0;
  const tiles = new Uint32Array(16 * 9);
  for (let i = 0; i < width * height; i++) {
    const j = i * 4;
    const a = colors[j], b = colors[j + 1], c = colors[j + 2];
    const l = a * 0.299 + b * 0.587 + c * 0.114;
    light += l;
    lowest = Math.min(lowest, l);
    highest = Math.max(highest, l);
    if (colors[j + 3] === 0) blank++;
    if (a <= 1 && b <= 1 && c <= 1) black++;
    if (a >= 254 && b >= 254 && c >= 254) white++;
    if (a + b + c === 0) tiles[Math.floor((i % width) * 16 / width) + Math.floor(Math.floor(i / width) * 9 / height) * 16]++;
  }
  // 读解析后的半浮点纹理。只看最后的 8 位图会漏掉被后期安全清理遮住的 NaN。
  const target = postfx?.sceneTarget;
  let floatPeak = 0;
  if (target) {
    const old = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    const fbo = gl.createFramebuffer();
    try {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
      const texture = r.properties.get(target.texture).__webglTexture;
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      if (gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('无法读回浮点画面');
      const data = new Float32Array(target.width * target.height * 4);
      gl.readPixels(0, 0, target.width, target.height, gl.RGBA, gl.FLOAT, data);
      check('读取浮点纹理');
      for (let i = 0; i < data.length; i++) {
        if (!Number.isFinite(data[i])) invalid++;
        else if ((i & 3) !== 3) floatPeak = Math.max(floatPeak, data[i]);
      }
    } finally {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, old);
      gl.deleteFramebuffer(fbo);
    }
  }
  const pixels = width * height;
  const darkTiles = tiles.filter(n => n >= pixels / tiles.length * 0.95).length;
  check('恢复帧缓冲');
  const preview = document.createElement('canvas');
  preview.width = 342;
  preview.height = 192;
  preview.getContext('2d').drawImage(r.domElement, 0, 0, preview.width, preview.height);
  const image = preview.toDataURL('image/jpeg', 0.9);
  check('生成预览');
  const error = failures[0]?.code ?? 0;
  const ok = !error && !invalid && (!target || floatPeak > 0) && !gl.isContextLost() && highest - lowest > 2
    && Math.max(black, white, blank) < pixels * 0.99 && darkTiles < tiles.length * 0.25;
  return {
    distance: travel.distance, width, height, black, white, blank, darkTiles, light: light / pixels,
    lowest, highest, float: !!target, floatPeak, invalid, error, failures, ok, preview: image,
  };
}
