import test from 'node:test';
import assert from 'node:assert/strict';
import { beginGraphics, clearGraphicsStart, graphicsReady, openCanvas, drawingOptions } from '../../src/core/graphics-session.js';
import { createTrace } from '../../src/core/startup-trace.js';
import { detectQuality, rendererOptions } from '../../src/core/quality.js';

function install(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
}

function browser(t) {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  install(t, {
    window: new EventTarget(), document: {}, sessionStorage: storage,
    performance: { getEntriesByType: () => [{ type: 'reload' }] },
  });
  t.after(clearGraphicsStart);
  return data;
}

test('意外重载只暂停一次 3D，主动重试可进入，小说恢复不跳转首页', (t) => {
  browser(t);
  assert.equal(beginGraphics(), true);
  assert.equal(beginGraphics(), false);
  assert.equal(beginGraphics(), true);
  assert.equal(beginGraphics(true), true);
});

test('主动刷新、进场稳定和过期的标记都不误触降级', (t) => {
  const data = browser(t);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 900000 });
  assert.equal(beginGraphics(), true);
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(data.size, 0);
  assert.equal(beginGraphics(), true);
  graphicsReady();
  t.mock.timers.tick(5001);
  assert.equal(data.size, 0);
  assert.equal(beginGraphics(), true);
  t.mock.timers.tick(150000);
  assert.equal(beginGraphics(), true);
});

test('禁用存储时不阻止进入三维场景', (t) => {
  browser(t);
  sessionStorage.getItem = () => { throw new Error('不可用'); };
  assert.equal(beginGraphics(), true);
});

test('电脑自动高清检测和绘制共用画布，探测后不会主动让显卡丢失上下文', (t) => {
  let probes = 0;
  const gl = {
    getExtension(name) { assert.equal(name, 'WEBGL_debug_renderer_info'); return {}; },
    getParameter() { return 'NVIDIA GeForce RTX 4070 Laptop GPU'; },
  };
  const canvas = { getContext() { probes++; return gl; } };
  install(t, {
    document: { createElement: () => canvas }, location: new URL('https://example.test/'),
    localStorage: { getItem: () => null },
    navigator: { userAgent: 'Desktop', hardwareConcurrency: 8, deviceMemory: 8 },
    innerWidth: 2560, innerHeight: 1440, devicePixelRatio: 1, matchMedia: () => ({ matches: false }),
  });
  assert.equal(detectQuality().tier, 'high');
  const config = rendererOptions(detectQuality());
  assert.equal(probes, 1);
  assert.equal(config.canvas, canvas);
  assert.equal(config.antialias, false);
  assert.equal(rendererOptions({}).antialias, true);
});

test('直接在正式画布上检查 WebGL2，受限时不重试，提前中断不漏记也不重复计数', t => {
  let count = 0;
  const c = new EventTarget();
  const attrs = [];
  c.getContext = (type, options) => {
    assert.equal(type, 'webgl2');
    attrs.push(options.antialias);
    if (++count === 1) return null;
    if (count === 2) throw Error('不可用');
    return {};
  };
  install(t, { document: { createElement: () => c }, localStorage: { setItem() {} } });
  for (let n = 0; n < 2; n++) {
    const trial = createTrace();
    assert.equal(openCanvas({ dof: true }, trial), false);
    assert.equal(trial.data.steps.at(-1)[0], 'WebGL2 不可用');
  }
  const trace = createTrace();
  assert.ok(openCanvas({}, trace));
  assert.equal(drawingOptions.canvas, c);
  assert.deepEqual(attrs, [false, false, true]);
  c.dispatchEvent(new Event('webglcontextlost'));
  assert.equal(trace.data.losses, 1);
  trace.attach({ domElement: c, getContext: () => ({}) }, { tier: 'low' });
  c.dispatchEvent(new Event('webglcontextlost'));
  assert.equal(trace.data.losses, 2);
});
