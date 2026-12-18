import test from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_MS, EFFECTS, LEVELS, safetyPlan, safeProfile } from '../../src/core/graphics-safety.js';
import { detectQuality, rendererOptions } from '../../src/core/quality.js';
import { createTrace, readTrace } from '../../src/core/startup-trace.js';

const AUTO = { preference: 'auto' };
const NOW = 4000000000;
const next = (prior, choice = AUTO, version = 'v1', options = {}) =>
  safetyPlan(prior, choice, version, { now: NOW, ...options });
function failure(level = 0, overrides = {}) {
  return {
    version: 'v1', start: NOW - 5000, level, tier: LEVELS[level], status: 'starting', source: 'auto',
    effects: { msaa: true, shadows: 2048, dof: true, bloom: true }, steps: [['编译着色器', 112]], ...overrides,
  };
}

function browser(t) {
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem(k, v) { values.set(k, v); } };
  const globals = {
    localStorage: storage, navigator: { userAgent: 'Desktop', hardwareConcurrency: 8, deviceMemory: 8 },
    window: new EventTarget(), devicePixelRatio: 1, innerWidth: 1366, innerHeight: 768, matchMedia: () => ({ matches: false }),
  };
  for (const [k, v] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, k, original) : delete globalThis[k]);
  }
}
function desktop(plan, gpu = 'AMD Radeon RX 7900 XT') {
  return detectQuality(new URLSearchParams(), plan, gpu);
}

test('首次启动的 AMD 独显与 NVIDIA 相同，低档手机和集显不会被保护策略升档', t => {
  browser(t);
  const a = desktop(next(null));
  assert.deepEqual(a, desktop(next(null), 'GeForce RTX 4070'));
  assert.equal(a.level, 0);
  assert.equal(a.shadows, 2048);
  assert.ok(a.dof && a.bloom && !a.safer);
  assert.equal(desktop(next(failure()), 'Intel Iris Xe').level, 2);
  assert.equal(safeProfile('low', next(failure())).level, 3);
});

test('每次未正常结束仅退一级，到静态后须主动重试流畅，失败仍回静态', t => {
  browser(t);
  const profiles = [0, 1, 2].map(n => desktop(next(failure(n))));
  assert.deepEqual(profiles.map(q => [q.tier, q.shadows, q.dof, q.bloom]), [
    ['high', 2048, false, false], ['medium', 1024, false, true], ['low', 0, false, false],
  ]);
  assert.equal(next(failure(3)).static, true);
  const saved = failure(3, { status: 'static', policy: next(failure(3)).policy });
  assert.equal(next(saved).static, true);
  const retry = next(saved, AUTO, 'v1', { retry: true });
  assert.equal(desktop(retry).tier, 'low');
  assert.equal(next(failure(3, { source: 'retry' })).static, true);
  assert.equal(next(saved, AUTO, 'v2').policy.level, 3);
});

test('能确定是哪项特效时只关一项，多重采样覆盖后期和直出画布', t => {
  browser(t);
  for (const active of Object.keys(EFFECTS)) {
    const q = desktop(next(failure(0, { active })));
    assert.equal(q.tier, 'high');
    assert.deepEqual(q.off, [active]);
    for (const k of Object.keys(EFFECTS)) assert.equal(k === 'msaa' ? q.msaa !== false : !!q[k], k !== active);
    assert.deepEqual(next(failure(0, { status: 'ok', policy: next(failure(0, { active })).policy }), AUTO, 'v2').policy, null);
  }
  const q = desktop(next(failure(3, { active: 'msaa' })));
  assert.equal(rendererOptions(q).antialias, false);
  assert.equal(desktop(next(failure(0, { active: '未知' }))).level, 1);
});

test('仅新构建可向上试一级，同版稳定保持限制，30 天后或记录损坏不限制', () => {
  const policy = next(failure(2)).policy;
  const prior = failure(3, { policy, status: 'ok' });
  assert.equal(next(prior).policy.level, 3);
  const newer = next(prior, AUTO, 'v2');
  assert.equal(newer.policy.level, 2);
  assert.equal(next({ ...prior, policy: newer.policy }, AUTO, 'v2').policy.level, 2);
  assert.equal(next({ ...prior, start: NOW - HISTORY_MS }).policy, null);
  assert.equal(next({ ...prior, policy: { ...policy, off: 'invalid' } }).policy, null);
  assert.equal(next(failure(2, { start: NOW + 1000 })).policy, null);
});

test('手动档第二次连续失败才回到自动，正常离开会清零。强制网址始终有效', t => {
  browser(t);
  const manual = { preference: 'high' };
  const first = failure(0, { source: 'manual' });
  const a = next(first, manual);
  assert.equal(a.misses, 1);
  assert.equal(desktop(a).level, 0);
  const second = { ...first, misses: 1 };
  const b = next(second, manual);
  assert.equal(b.forget, true);
  assert.equal(desktop(b).level, 1);
  assert.equal(b.preference, 'auto');
  assert.equal(next({ ...second, status: 'ok' }, manual).misses, 0);
  assert.equal(next(second, { preference: 'low' }).misses, 0);
  for (const prior of [second, failure(3)]) {
    const forced = next(prior, { preference: 'high', forced: true });
    assert.ok(!forced.static && !forced.forget);
    assert.equal(desktop(forced).level, 0);
  }
});

test('并行标签不误判启动中，旧页的 pagehide 不覆盖更新的启动记录', t => {
  browser(t);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  assert.equal(next(failure(3), AUTO, 'v1', { concurrent: true }).policy, null);
  const plan = next(null);
  const trace = createTrace(null, { plan, initial: desktop(plan) });
  trace.mark('创建渲染器');
  assert.equal(readTrace().status, 'starting');
  assert.equal(readTrace().tier, 'high');
  const shadow = { render() { assert.equal(readTrace().active, 'shadows'); return 42; } };
  trace.firstRender('shadows', shadow);
  assert.equal(shadow.render(), 42);
  assert.equal(readTrace().active, undefined);
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(readTrace().status, 'ok');
  t.mock.timers.tick(100);
  createTrace(null, { plan, initial: desktop(plan) }).mark('更新');
  trace.mark('最后中断');
  assert.deepEqual(readTrace().steps, [['更新', 0]]);
});

test('稳定 10 秒标记正常且释放启动锁，之前不提前清除', t => {
  browser(t);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const plan = next(null);
  let released = 0;
  const trace = createTrace(null, { plan, initial: desktop(plan), release() { released++; } });
  trace.attach({
    domElement: new EventTarget(), info: { programs: [] }, getContext: () => ({}), getPixelRatio: () => 1,
  }, desktop(plan));
  trace.drawn(true);
  t.mock.timers.tick(9999);
  trace.drawn(true);
  assert.equal(readTrace().status, 'starting');
  t.mock.timers.tick(1);
  trace.drawn(true);
  assert.equal(readTrace().status, 'ok');
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(released, 1);
});
