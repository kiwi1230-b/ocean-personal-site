// node --test tools/perf/quality.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseTier, pixelLimit, createFpsGuard } from '../../src/core/quality.js';

test('软件渲染、手机、集显和独显分档', () => {
  for (const gpu of ['SwiftShader', 'llvmpipe', 'Microsoft Basic Render Driver', 'Adreno 730', 'Mali-G78', 'PowerVR']) {
    assert.equal(chooseTier(gpu, false, 8, 8), 'low', gpu);
  }
  assert.equal(chooseTier('Apple GPU', true, 8, 8), 'low');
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
});

function simulation(settings = {}) {
  const q = { dof: true, bloom: true, shadows: 2048, pixelRatio: 1.5, ...settings };
  const guard = createFpsGuard(q);
  let t = 0;
  guard.update(t);
  const run = (dt, n) => { for (let i = 0; i < n; i++) guard.update(t += dt); };
  return { q, guard, run, pause: () => guard.pause(t) };
}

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
