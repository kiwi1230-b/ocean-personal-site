import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Ray, PerspectiveCamera } from 'three';
import { createOrbit } from '../../src/creatures/mobius.js';

// 场景的色调模块在初始化时读取网址参数。
globalThis.location = new URL('http://localhost/');
const { buildZoneLayout } = await import('../../src/core/zones.js');
const { SURFACE_Y, groundHeight, shared } = await import('../../src/core/env.js');
const { createCameraRig } = await import('../../src/core/camera-rig.js');
const { projectLens, lensStrength } = await import('../../src/core/lens.js');
const { createVortex } = await import('../../src/creatures/vortex.js');

function setup(tier = 'high') {
  buildZoneLayout(['sandbar', 'meadow', 'garden', 'wall'].map((zone) => ({ zone })));
  const vortex = createVortex({ tier }, 400);
  const camera = { position: new Vector3(0, -0.5, -vortex.view) };
  const origin = camera.position.clone();
  const ray = new Ray(origin);
  const ctx = { quality: { density: 1 }, time: 0, camera, pointer: { active: false, ray } };
  const pos = Array.from({ length: vortex.count }, () => new Vector3());
  const extra = Array.from({ length: vortex.smallCount }, () => new Vector3());
  const scales = [];
  const school = {
    scale: new Float32Array(pos.length).fill(1),
    small: { count: 0, instanceMatrix: {}, setMatrixAt(i, m) { extra[i].setFromMatrixPosition(m); } },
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
  return { vortex, ctx, ray, pos, all: [...pos, ...extra], scales, step, small: school.small };
}

test('双环跟随珊瑚花园，降密度后保持两边数量均衡，也适配没有花园的内容树', () => {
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
    const silver = Array.from({ length: small.count }, (_, i) => vortex.isSilver(i)).filter(Boolean).length;
    assert.ok(Math.abs(silver * 2 - (small.count + Math.round(vortex.count * 0.6))) <= 1);
    ctx.camera.position.z = 0;
    step(1);
    assert.equal(small.count, 0);
    assert.ok(!small.visible);
    assert.equal(createVortex({ tier }, 35).count, 35);
  }
  buildZoneLayout([{ zone: 'sandbar' }]);
  assert.equal(createVortex({ tier: 'low' }, 100), null);
});

test('两条带各自只扭转半周，一圈换边、两圈复位，接缝不断开', () => {
  const orbit = createOrbit(), base = new Vector3();
  for (const t of [0, 7.5, 600]) {
    orbit.update(t);
    for (const side of [-1, 1]) {
      const sample = (angle, lane, depth) => orbit.position(
        { side, phase: 0.3, angle, lane, depth }, base, new Vector3(),
      );
      const start = sample(0, 1.5, 0.2);
      const other = sample(0, -1.5, -0.2);
      assert.ok(start.distanceTo(other) > 3);
      assert.ok(sample(2 * Math.PI, 1.5, 0.2).distanceTo(other) < 1e-8);
      assert.ok(sample(4 * Math.PI, 1.5, 0.2).distanceTo(start) < 1e-8);
      assert.ok(sample(2 * Math.PI - 1e-5, 1.5, 0.2).distanceTo(other) < 0.001);
    }
  }
});

test('每个环穿过另一个环的内孔，中心等距绕行，同时带面相对自身旋转', () => {
  const orbit = createOrbit(), base = new Vector3();
  function sample(t, side) {
    orbit.update(t);
    const point = (angle, lane = 0) => orbit.position(
      { side, phase: 0, angle, lane, depth: 0 }, base, new Vector3(),
    );
    const points = Array.from({ length: 240 }, (_, i) => point(i * Math.PI / 120));
    const center = points.reduce((c, p) => c.add(p), new Vector3()).divideScalar(points.length);
    const normal = points[0].clone().sub(center).cross(points[60].clone().sub(center)).normalize();
    // 离另一环最远的一点，测带宽向量相对环面法线的夹角。
    const index = points.reduce((best, p, i) => p.dot(center) > points[best].dot(center) ? i : best, 0);
    const edge = point(index * Math.PI / 120, 1).sub(points[index]);
    return { center, normal, points, tilt: Math.abs(edge.dot(normal)) };
  }
  for (const side of [-1, 1]) {
    const start = sample(0, side);
    const next = sample(8, side);
    assert.ok(start.center.distanceTo(next.center) > 3);
    assert.ok(Math.abs(start.center.length() - next.center.length()) < 1e-6);
    assert.ok(Math.abs(start.tilt - next.tilt) > 0.3);
    for (const t of [0, 3, 8, 24]) {
      const a = sample(t, side), b = sample(t, -side);
      assert.ok(a.center.clone().add(b.center).length() < 1e-6);
      assert.ok(Math.abs(a.normal.dot(b.normal)) < 0.3);
      // 共同直径的两端，一端在另一个环内、一端在环外，排除仅在屏幕上重叠的两个圆。
      const atPlane = a.points.filter((p, i) => {
        const d = (v) => v.clone().sub(b.center).dot(b.normal);
        return (d(p) > 0) !== (d(a.points[(i + 1) % a.points.length]) > 0);
      });
      assert.equal(atPlane.length, 2);
      assert.equal(atPlane.filter((p) => p.distanceTo(b.center) < 3).length, 1);
      assert.equal(atPlane.filter((p) => p.distanceTo(b.center) > 8).length, 1);
    }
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

test('环转一整周，观察点与向前五米的画面仍能容下两条鱼带', (t) => {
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
      for (let time = 0; time <= 35; time++) {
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
  // 分别对准暖色和银色两条鱼带。
  const target = sim.all[input === '鼠标' ? 0 : sim.vortex.count];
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
