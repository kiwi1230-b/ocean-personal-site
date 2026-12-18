// node --test tools/perf/quality.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseTier, pixelLimit, createFpsGuard, detectQuality, QUALITY_KEY } from '../../src/core/quality.js';

test('软件渲染、手机、集显和独显分档', () => {
  for (const gpu of ['SwiftShader', 'llvmpipe', 'Microsoft Basic Render Driver', 'Adreno 730', 'Mali-G78', 'PowerVR']) {
    assert.equal(chooseTier(gpu, false, 8, 8), 'low', gpu);
  }
  for (const gpu of ['Apple GPU', 'Adreno 730', 'Mali-G78', '']) {
    assert.equal(chooseTier(gpu, true, 6, undefined), 'low');
  }
  assert.equal(chooseTier('SwiftShader', true, 8, 8), 'low');
  for (const gpu of ['Intel(R) Arc(TM) Graphics', 'Intel Arc 140V', 'Intel Iris Xe', 'Intel(R) UHD Graphics',
    'AMD Radeon(TM) Graphics', 'AMD Radeon 780M Graphics', 'Radeon Vega 8', 'Apple GPU', 'Apple M4 Pro']) {
    assert.equal(chooseTier(gpu, false, 8, 8), 'medium', gpu);
  }
  for (const gpu of ['Intel(R) Arc(TM) A770 Graphics', 'NVIDIA RTX 3060 Ti', 'Radeon RX 7900 XT']) {
    assert.equal(chooseTier(gpu, false, 8, 8), 'high', gpu);
  }
  assert.equal(chooseTier('', false, 4, 8), 'medium');
});

test('像素预算跟随窗口尺寸，低像素比设备不放大', () => {
  for (const [tier, max] of Object.entries({ high: 3700000, medium: 2000000, low: 1200000 })) {
    const ratio = pixelLimit(tier, 1920, 1080, 2);
    assert.ok(1920 * 1080 * ratio ** 2 <= max + 1);
    assert.equal(pixelLimit(tier, 1024, 768, 0.9), 0.9);
  }
  assert.equal(pixelLimit('low', 390, 844, 3), 1.5);
  assert.equal(pixelLimit('high', 393, 695, 3, true), 2);
  assert.ok(pixelLimit('high', 1366, 1024, 2, true) ** 2 * 1366 * 1024 <= 1350001);
});

test('手机自动选流畅，保留手动高清设置，临时链接优先且不覆盖已保存的选择', (t) => {
  const saved = new Map();
  const env = {
    innerWidth: 393, innerHeight: 695, devicePixelRatio: 3, location: new URL('http://localhost/'),
    matchMedia: (q) => ({ matches: q.includes('coarse') }),
    localStorage: { getItem: (key) => saved.get(key) },
  };
  Object.assign(globalThis, env);
  t.after(() => { for (const key of Object.keys(env)) delete globalThis[key]; });
  const q = detectQuality();
  assert.equal(q.preference, 'auto');
  assert.equal(q.tier, 'low');
  assert.equal(q.pixelRatio, 1.5);
  assert.ok(!q.nativeImages && !q.dof && !q.bloom && !q.shadows);
  assert.equal(saved.size, 0);
  saved.set(QUALITY_KEY, 'high');
  const hd = detectQuality();
  assert.equal(hd.preference, 'high');
  assert.equal(hd.tier, 'high');
  assert.equal(hd.pixelRatio, 2);
  assert.ok(hd.nativeImages && hd.dof && hd.bloom && hd.chroma);
  assert.equal(hd.shadows, 1536);
  assert.equal(hd.dofTaps, 16);
  assert.equal(hd.godrays, 16);
  location.search = '?quality=low';
  assert.equal(detectQuality().tier, 'low');
  assert.equal(saved.get(QUALITY_KEY), 'high');
  location.search = '?quality=medium';
  assert.equal(detectQuality().tier, 'medium');
  location.search = '';
  assert.equal(detectQuality().tier, 'high');
  saved.set(QUALITY_KEY, 'low');
  assert.equal(detectQuality().tier, 'low');
  assert.ok(!detectQuality().nativeImages);
  location.search = '?quality=high';
  assert.equal(detectQuality().tier, 'high');
  assert.ok(detectQuality().nativeImages);
  globalThis.matchMedia = () => ({ matches: false });
  const desktop = detectQuality();
  assert.ok(!desktop.nativeImages);
  assert.equal(desktop.shadows, 2048);
  assert.equal(desktop.pixelRatio, 2);
  assert.equal(saved.get(QUALITY_KEY), 'low');
});

function simulation(settings = {}) {
  const q = { dof: true, bloom: true, shadows: 2048, pixelRatio: 1.5, ...settings };
  const guard = createFpsGuard(q);
  let t = 0;
  guard.update(t);
  const run = (dt, n) => { for (let i = 0; i < n; i++) guard.update(t += dt); };
  return { q, guard, run, pause: () => guard.pause(t), swap: () => guard.settle(t) };
}

test('自动档连续过载时优先保留光影，模型到达不掩盖卡顿，流畅后恢复', () => {
  const { q, guard, run, swap } = simulation({ tier: 'high', preference: 'auto', pixelRatio: 1 });
  for (let i = 0; i < 7; i++) {
    swap();
    run(100, 2);
  }
  assert.equal(q.pixelRatio, 0.8);
  assert.equal(q.density, 1);
  assert.ok(['dof', 'shadows', 'bloom'].every((key) => guard.enabled(key)));
  guard.setLimit(1.5);
  assert.ok(Math.abs(q.pixelRatio - 1.2) < 1e-6);
  run(16, 800);
  assert.equal(q.pixelRatio, 1.5);
});

test('单次长帧、正常 30 帧、切回页面、指定画质及手机都不误触桌面保护', () => {
  const automatic = { tier: 'high', preference: 'auto' };
  const { q, run, pause } = simulation(automatic);
  run(1100, 1);
  run(16, 30);
  run(100, 7);
  pause();
  run(1000, 1);
  run(100, 6);
  run(1000 / 30, 60);
  assert.equal(q.pixelRatio, 1.5);
  for (const settings of [{ preference: 'high' }, { mobile: true }, { tier: 'low' }]) {
    const sim = simulation({ ...automatic, ...settings });
    sim.run(100, 25);
    assert.equal(sim.q.pixelRatio, 1.5);
  }
});

test('稳定 30 帧、启动和瞬移均不触发降档', () => {
  const { q, guard, run, pause } = simulation();
  run(100, 30);
  run(1000 / 30, 600);
  pause();
  run(1800, 1);
  run(1000 / 30, 200);
  assert.ok(guard.enabled('dof'));
  assert.equal(q.pixelRatio, 1.5);
});

test('先降低特效再降低密度和像素比，连续流畅约十秒后逐级恢复', () => {
  const { q, guard, run } = simulation();
  run(100, 30);
  for (const key of ['dof', 'bloom', 'shadows']) {
    assert.ok(guard.enabled(key));
    run(100, 20);
    assert.equal(guard.enabled(key), false);
    assert.equal(q.density, 1);
  }
  run(100, 20);
  assert.equal(q.density, 0.6);
  assert.equal(q.pixelRatio, 1.5);
  run(100, 20);
  assert.equal(q.pixelRatio, 1.25);
  run(100, 100);
  assert.equal(q.pixelRatio, 1);
  run(16, 624);
  assert.equal(q.pixelRatio, 1);
  run(16, 1);
  assert.equal(q.pixelRatio, 1.25);
  run(16, 625 * 6);
  assert.ok(guard.enabled('dof'));
  assert.equal(q.pixelRatio, 1.5);
  assert.equal(q.density, 1);
});

test('手机低档跳过不存在的效果，限帧后可恢复密度，窗口变化仍遵守预算', () => {
  const { q, guard, run } = simulation({ mobile: true, dof: false, bloom: false, shadows: 0 });
  run(100, 50);
  assert.equal(q.density, 0.6);
  run(1000 / 30, 350);
  assert.equal(q.density, 1);
  assert.equal(guard.enabled('shadows'), false);
  guard.setLimit(0.9);
  run(80, 160);
  assert.equal(q.pixelRatio, 0.9);
});

test('手机高清短时吃力，优先保留景深、投影和泛光，稳定后恢复像素比', () => {
  const { q, guard, run } = simulation({ mobile: true, tier: 'high', pixelRatio: 2 });
  run(100, 50);
  assert.equal(q.pixelRatio, 1.75);
  assert.equal(q.density, 1);
  run(100, 20);
  assert.equal(q.density, 0.6);
  for (const effect of ['dof', 'shadows', 'bloom']) assert.ok(guard.enabled(effect));
  run(1000 / 30, 690);
  assert.equal(q.pixelRatio, 2);
  assert.equal(q.density, 1);
});
