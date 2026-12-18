import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Ray, PerspectiveCamera, InstancedBufferAttribute } from 'three';
import { createOrbit } from '../../src/creatures/fish-knot.js';

// 场景的色调模块在初始化时读取网址参数。
globalThis.location = new URL('http://localhost/');
const { buildZoneLayout, zoneValue } = await import('../../src/core/zones.js');
const { SURFACE_Y, groundHeight, shared } = await import('../../src/core/env.js');
const { createCameraRig } = await import('../../src/core/camera-rig.js');
const { projectLens, lensStrength } = await import('../../src/core/lens.js');
const { createVortex } = await import('../../src/creatures/vortex.js');

test('鱼群一次采样海床仍与原来的逐字段计算完全一致，包括区域接缝和两侧礁壁', () => {
  const world = buildZoneLayout(Array.from({ length: 6 }, () => ({})));
  for (let d = -10; d <= world.length + 30; d += 0.25) {
    for (const x of [-34, -18, -2, 0, 9, 18, 22]) {
      const z = -d;
      const dune = zoneValue(d, 'dunes') * (
        0.9 * Math.sin(x * 0.13 + z * 0.045) +
        0.7 * Math.sin(z * 0.11 + 1.3) * Math.cos(x * 0.08) +
        0.25 * Math.sin(x * 0.5 + z * 0.37)
      );
      const wall = Math.pow(Math.max(0, Math.abs(x) - 18), 1.35) * 0.12 * zoneValue(d, x < 0 ? 'wallL' : 'wallR');
      assert.equal(groundHeight(x, z), dune + wall - zoneValue(d, 'floor'));
    }
  }
});

function setup(tier = 'high') {
  buildZoneLayout(['sandbar', 'meadow', 'garden', 'wall'].map((zone) => ({ zone })));
  const vortex = createVortex({ tier }, 400);
  const camera = { position: new Vector3(0, -0.5, -vortex.view) };
  const origin = camera.position.clone();
  const ray = new Ray(origin);
  const ctx = { quality: { density: 1 }, time: 0, camera, pointer: { active: false, ray } };
  const pos = Array.from({ length: vortex.count }, () => new Vector3());
  const extra = Array.from({ length: vortex.smallCount }, () => new Vector3());
  const scales = [], colors = [];
  const school = {
    scale: new Float32Array(pos.length).fill(1),
    small: {
      count: 0, instanceMatrix: new InstancedBufferAttribute(new Float32Array(extra.length * 16), 16),
      setMatrixAt(i, m) { extra[i].setFromMatrixPosition(m); },
    },
    mesh: { setColorAt(i, c) { colors[i] = c.clone(); }, setMatrixAt(i, m) {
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
  return { vortex, ctx, ray, all: [...pos, ...extra], colors, scales, step, small: school.small };
}

test('三叶结跟随珊瑚花园，进场切换两种蓝色、出场还原，支持降密度与没有花园的内容树', () => {
  for (const tier of ['low', 'medium', 'high']) {
    const { vortex, scales, ctx, step, small, colors } = setup(tier);
    assert.equal(vortex.normalScale(0), 1);
    assert.equal(vortex.normalScale(-vortex.view), 0);
    assert.equal(vortex.normalScale(vortex.base.z - 29), 1);
    assert.equal(small.count, vortex.smallCount);
    small.instanceMatrix.clearUpdateRanges();
    assert.equal(scales.filter((s) => s > 0).length, vortex.count);
    ctx.quality.density = 0.6;
    step(2, 1 / 20);
    assert.equal(scales.filter((s) => s > 0).length, Math.round(vortex.count * 0.6));
    assert.equal(small.count, Math.round(vortex.smallCount * 0.6));
    assert.deepEqual(small.instanceMatrix.updateRanges, [{ start: 0, count: small.count * 16 }]);
    assert.ok(colors.every((c) => c.b > c.g && c.g > c.r));
    assert.notEqual(colors[0].b, colors[1].b);
    ctx.camera.position.z = 0;
    step(1);
    assert.equal(small.count, 0);
    assert.ok(!small.visible);
    assert.ok(colors.every((c) => c.r === 1 && c.g === 1 && c.b === 1));
    assert.equal(createVortex({ tier }, 35).count, 35);
  }
  buildZoneLayout([{ zone: 'sandbar' }]);
  assert.equal(createVortex({ tier: 'low' }, 100), null);
});

test('两股共用三叶结的圆心，连续上下交错三次，一圈换股、两圈复位', () => {
  const orbit = createOrbit(), base = new Vector3();
  for (const t of [0, 7.5, 15, 30, 45, 600]) {
    orbit.update(t);
    const sample = (angle, lane = 0, depth = 0) => orbit.position(
      { phase: 0.3, angle, lane, depth }, base, new Vector3(),
    );
    const tau = 2 * Math.PI;
    const axis = (a) => sample(a).add(sample(a + tau)).multiplyScalar(0.5);
    const normal = axis(0).cross(axis(tau / 4)).normalize();
    const start = sample(0, 0.3, -0.5);
    assert.ok(sample(2 * tau, 0.3, -0.5).distanceTo(start) < 1e-8);
    assert.ok(sample(2 * tau - 1e-5, 0.3, -0.5).distanceTo(start) < 0.001);
    let crossings = 0, above = sample(0).dot(normal) > 0;
    for (let i = 1; i <= 144; i++) {
      const a = i * tau / 144;
      const p = sample(a), q = sample(a + tau);
      assert.ok(p.distanceTo(q) > 4);
      assert.ok(Math.abs(axis(a).length() - axis(0).length()) < 1e-6);
      if ((p.dot(normal) > 0) !== above) crossings++;
      above = p.dot(normal) > 0;
    }
    assert.equal(crossings, 3);
    assert.ok(sample(0).dot(normal) * sample(tau).dot(normal) < 0);
  }
});

test('整组在中层水域游动，降低动态效果时沿原轨迹慢游', () => {
  const full = setup(), calm = setup();
  calm.ctx.reducedMotion = true;
  for (const t of [1, 4, 8, 14, 21, 32, 180]) {
    full.ctx.time = t;
    calm.ctx.time = 4 * t;
    full.step(1, 0);
    calm.step(1, 0);
    for (const [i, p] of full.all.entries()) {
      assert.ok(p.y < SURFACE_Y - 0.33 && p.y > groundHeight(p.x, p.z) + 4);
      assert.ok(calm.all[i].distanceTo(p) < 1e-7);
    }
  }
});

test('三叶结自转一整周，观察点与向前五米的画面仍能容下两股鱼群', (t) => {
  const cine = shared.uCine.value;
  t.after(() => { shared.uCine.value = cine; });
  shared.uCine.value = 1;
  const p = new Vector3();
  for (const [aspect, mobile] of [[1212 / 1027, false], [360 / 800, true]]) {
    const { ctx, vortex, step, all } = setup(mobile ? 'low' : 'high');
    const camera = new PerspectiveCamera(60, aspect, 0.1, 200);
    camera.rotation.order = 'YXZ';
    const travel = { velocity: 0, speed01: 0 };
    const rig = createCameraRig(camera, travel, { smooth: { x: 0, y: 0 } }, {}, vortex);
    for (const distance of [vortex.view, vortex.view + 5]) {
      travel.distance = distance;
      travel.z = -distance;
      for (let time = 0; time <= 74; time++) {
        ctx.time = time;
        rig.update(1 / 30, time);
        camera.updateMatrixWorld();
        ctx.camera = camera;
        step(1, 0);
        for (const point of all) {
          projectLens(p.copy(point).project(camera), lensStrength(mobile, false));
          assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y)) < 1);
        }
      }
    }
  }
});

for (const input of ['鼠标', '轻点']) test(input + '只推开划过的部分，移开后追上移动中的同伴', () => {
  const ref = setup(), sim = setup();
  // 分别对准深蓝和浅蓝两股。
  const target = sim.all[input === '鼠标' ? 0 : sim.vortex.count + 1];
  sim.ray.direction.subVectors(target, sim.ray.origin).normalize();
  if (input === '鼠标') sim.ctx.pointer.active = true;
  else sim.vortex.tap(sim.ray);
  ref.step(16);
  sim.step(16);
  const diff = () => ref.all.map((v, i) => sim.all[i].distanceTo(v));
  const inPath = (p) => sim.ray.distanceToPoint(p) < 0.86;
  const near = ref.all.filter(inPath).length;
  assert.ok(near > 0 && sim.all.filter(inPath).length <= near * 0.5);
  assert.ok(Math.max(...diff()) > 0.6);
  assert.ok(diff().filter((d) => d === 0).length > sim.all.length * 0.6);
  sim.ctx.pointer.active = false;
  ref.step(72);
  sim.step(72);
  assert.ok(Math.max(...diff()) < 0.02);
});
