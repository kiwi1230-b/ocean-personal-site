// node --test tools/perf/quality.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseTier, pixelLimit } from '../../src/core/quality.js';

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
