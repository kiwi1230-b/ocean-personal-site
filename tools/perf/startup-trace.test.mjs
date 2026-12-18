import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrace, readTrace } from '../../src/core/startup-trace.js';
import { probeGraphics, reportText, TESTS } from '../../src/ui/diagnostic-report.js';
import { detectQuality } from '../../src/core/quality.js';

function setup(t, overrides = {}) {
  const values = new Map();
  const writes = [];
  const storage = {
    getItem: key => values.get(key),
    setItem(key, value) { values.set(key, value); writes.push(key); },
  };
  const globals = {
    localStorage: storage, matchMedia: () => ({ matches: false }), innerWidth: 393, innerHeight: 695, devicePixelRatio: 3,
    navigator: { userAgent: 'iPhone', hardwareConcurrency: 8 }, ...overrides,
  };
  for (const [k, v] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, k, original) : delete globalThis[k]);
  }
  return { values, writes };
}

function attach(trace, gl = {}) {
  const renderer = {
    info: { programs: [] }, domElement: new EventTarget(), getPixelRatio: () => 1.5,
    getContext: () => ({ drawingBufferWidth: 589, drawingBufferHeight: 1042, ...gl }),
  };
  trace.attach(renderer, { tier: 'low' });
  return renderer;
}

test('每个正常节点只记一次，测试与普通启动分开，10 秒统计的是场景绘制帧', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 800000 });
  const { writes } = setup(t);
  const normal = createTrace();
  normal.mark('创建渲染器');
  const renderer = attach(normal);
  normal.mark('编译着色器');
  normal.mark('上传贴图');
  normal.drawn(false);
  for (let i = 0; i <= 600; i++) {
    normal.drawn(true);
    t.mock.timers.tick(20);
  }
  assert.equal(writes.length, 6);
  assert.deepEqual(readTrace().steps.map(s => s[0]), ['创建渲染器', '编译着色器', '上传贴图', '画出第一帧', '开始游动', '稳定 10 秒']);
  assert.equal(readTrace().width, 589);
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
  assert.equal(readTrace().losses, 1);
  const trial = createTrace('low');
  attach(trial);
  for (let i = 0; i <= 500; i++) {
    trial.drawn(true);
    t.mock.timers.tick(20);
  }
  assert.equal(readTrace('low').fps, 50);
  assert.equal(readTrace().losses, 1);
  t.mock.timers.tick(31 * 86400000);
  assert.equal(readTrace(), null);
});

test('着色器只查已链接的新程序，成功不读日志，失败去重并截断', t => {
  setup(t);
  const trace = createTrace();
  let logs = 0, checks = 0;
  const renderer = attach(trace, {
    getProgramParameter(p) { checks++; return p.ok; }, isContextLost: () => false,
    getShaderInfoLog() { logs++; return '语法错误 '.repeat(300); },
  });
  const good = { program: { ok: true }, isReady: () => true };
  const bad = { program: { ok: false }, vertexShader: {}, isReady: () => true };
  trace.inspect([good, good, { program: {}, isReady: () => false }]);
  assert.equal(logs, 0);
  renderer.info.programs.push(good, bad);
  trace.drawn(false);
  trace.inspect([bad]);
  assert.equal(checks, 2);
  assert.equal(logs, 1);
  assert.equal(readTrace().errors, 1);
  assert.equal(readTrace().logs[0].length, 240);
});

test('禁用或损坏存储不影响渲染和当前诊断', t => {
  const { values } = setup(t);
  const trace = createTrace();
  trace.mark('创建渲染器');
  values.set('ocean-startup', '{');
  assert.equal(readTrace(), null);
  localStorage.getItem = localStorage.setItem = () => { throw Error('拒绝访问'); };
  trace.mark('编译着色器');
  assert.equal(readTrace(), null);
  assert.equal(trace.data.steps.length, 2);
});

test('独立探测画布即使读显卡失败也立即释放，没有 WebGL2 仍能复制', t => {
  let released = 0, blocked = false;
  const gl = {
    getExtension: name => name === 'WEBGL_lose_context' ? { loseContext() { released++; } }
      : name === 'WEBGL_debug_renderer_info' ? { UNMASKED_VENDOR_WEBGL: 1, UNMASKED_RENDERER_WEBGL: 2 } : null,
    getParameter(n) { if (blocked) throw Error(); return n === 1 ? '厂商' : '型号'; },
  };
  const canvas = { getContext: name => name === 'webgl2' ? gl : null };
  setup(t, { document: { createElement: () => canvas } });
  assert.equal(probeGraphics().renderer, '型号');
  assert.equal(canvas.width * canvas.height, 1);
  blocked = true;
  probeGraphics();
  assert.equal(released, 2);
  canvas.getContext = () => null;
  assert.equal(probeGraphics().webgl2, false);
  assert.match(reportText([['设备', [['WebGL2', '否']]]]), /WebGL2　否/);
});

test('四种诊断对应独立配置，原来的手机高清记录不变', t => {
  setup(t);
  localStorage.setItem('ocean-quality', 'high');
  const configs = Object.values(TESTS).map(([, query]) => {
    const q = detectQuality(new URLSearchParams(query));
    return [q.tier, q.shadows, q.dof, q.bloom];
  });
  assert.deepEqual(configs, [
    ['low', 0, false, false], ['medium', 1024, false, true],
    ['high', 0, false, false], ['high', 1536, true, true],
  ]);
  assert.equal(localStorage.getItem('ocean-quality'), 'high');
});
