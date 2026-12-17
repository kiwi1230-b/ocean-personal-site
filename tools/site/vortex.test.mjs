import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Ray } from 'three';

// 场景的色调模块在初始化时读取网址参数。
globalThis.location = new URL('http://localhost/');
const { buildZoneLayout } = await import('../../src/core/zones.js');
const { SURFACE_Y, groundHeight } = await import('../../src/core/env.js');
const { createVortex } = await import('../../src/creatures/vortex.js');

function setup(tier = 'high') {
  buildZoneLayout(['sandbar', 'meadow', 'garden', 'wall'].map((zone) => ({ zone })));
  const vortex = createVortex({ tier }, 400);
  const camera = { position: new Vector3(0, -0.5, -vortex.view) };
  const origin = camera.position.clone();
  const ray = new Ray(origin, new Vector3(3.2, 12.5, -30).normalize());
  const ctx = { quality: { density: 1 }, time: 0, camera, pointer: { active: false, ray } };
  const pos = Array.from({ length: vortex.count }, () => new Vector3());
  const scales = [];
  const school = {
    scale: new Float32Array(pos.length).fill(1),
    small: { count: 0, instanceMatrix: {}, setMatrixAt() {} },
    mesh: { setMatrixAt(i, m) {
      pos[i].setFromMatrixPosition(m);
      scales[i] = Math.hypot(...m.elements.slice(0, 3));
    } },
  };
  const step = (frames, dt = 1 / 30) => {
    for (let n = 0; n < frames; n++) {
      ctx.time += dt;
      vortex.draw(dt, ctx, false, school);
    }
  };
  step(1);
  return { vortex, ctx, ray, pos, scales, step, small: school.small };
}

test('漩涡跟随珊瑚花园，保持原有实例上限，适配低帧率和没有花园的内容树', () => {
  for (const tier of ['low', 'medium', 'high']) {
    const { vortex, scales, ctx, step, small } = setup(tier);
    assert.equal(vortex.normalScale(0), 1);
    assert.equal(vortex.normalScale(-vortex.view), 0);
    assert.equal(vortex.normalScale(vortex.base.z - 29), 1);
    assert.equal(small.count, vortex.smallCount);
    assert.equal(scales.filter((s) => s > 0).length, vortex.count);
    ctx.quality.density = 0.6;
    step(2, 1 / 20);
    assert.equal(scales.filter((s) => s > 0).length, Math.round(vortex.count * 0.6));
    assert.equal(small.count, Math.round(vortex.smallCount * 0.6));
    ctx.camera.position.z = 0;
    step(1);
    assert.equal(small.count, 0);
    assert.ok(!small.visible);
    assert.equal(createVortex({ tier }, 35).count, 35);
  }
  buildZoneLayout([{ zone: 'sandbar' }]);
  assert.equal(createVortex({ tier: 'low' }, 100), null);
});

test('中层水域到水面形成下宽上窄的整群鱼，每层覆盖一周，单条鱼盘旋上升', () => {
  const { pos, vortex, step } = setup();
  const before = pos.map((p) => p.clone());
  step(45);
  const { base } = vortex;
  const rise = pos.filter((p, i) => p.y > before[i].y + 0.25);
  assert.ok(rise.length > pos.length * 0.82);
  assert.ok(pos.every((p) => p.y < SURFACE_Y && p.y > groundHeight(p.x, p.z)));
  assert.ok(pos.every((p) => p.y >= base.y - 1));
  const low = pos.filter((p) => p.y < base.y + 3);
  const high = pos.filter((p) => p.y > SURFACE_Y - 4);
  const radius = (points) => points.reduce((sum, p) => sum + Math.hypot(p.x - base.x, p.z - base.z), 0) / points.length;
  assert.ok(low.length > 10 && high.length > 10 && radius(low) > radius(high) * 1.42);
  for (let y = base.y + 1; y < SURFACE_Y - 2; y += 2) {
    const ring = pos.filter((p) => Math.abs(p.y - y) < 1.25);
    const sectors = new Set(ring.map((p) => Math.floor(Math.atan2(p.z - base.z, p.x - base.x) * 4 / Math.PI)));
    assert.ok(sectors.size >= 7, '高度 ' + y + ' 的鱼群不应挤成单线');
  }
  const turns = rise.filter((p) => {
    const a = before[pos.indexOf(p)];
    return (a.x - base.x) * (p.z - base.z) - (p.x - base.x) * (a.z - base.z) > 0;
  });
  assert.ok(turns.length > rise.length * 0.9);
});

for (const input of ['鼠标', '轻点']) test(input + '只推开划过的部分，移开后追上移动中的同伴', () => {
  const ref = setup(), sim = setup();
  if (input === '鼠标') sim.ctx.pointer.active = true;
  else sim.vortex.tap(sim.ray);
  ref.step(16);
  sim.step(16);
  const diff = () => ref.pos.map((v, i) => sim.pos[i].distanceTo(v));
  const inPath = (p) => sim.ray.distanceToPoint(p) < 0.86;
  const near = ref.pos.filter(inPath).length;
  assert.ok(near > 0 && sim.pos.filter(inPath).length <= near * 0.5);
  assert.ok(Math.max(...diff()) > 0.6);
  assert.ok(diff().filter((d) => d === 0).length > sim.pos.length * 0.6);
  sim.ctx.pointer.active = false;
  ref.step(72);
  sim.step(72);
  assert.ok(Math.max(...diff()) < 0.02);
});
