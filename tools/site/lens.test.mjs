import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, ShaderMaterial, Vector3 } from 'three';
import { edgeIOR, lensStrength, MAX_IOR, projectLens, sampleLens } from '../../src/core/lens.js';
import { createLensDust } from '../../src/core/lens-dust.js';
import { Pointer } from '../../src/core/pointer.js';

test('面镜中心无畸变，两侧拉伸连续、不反转，画面与触点可互相还原', () => {
  for (const mobile of [true, false]) for (const calm of [true, false]) {
    const strength = lensStrength(mobile, calm);
    for (const sign of [-1, 1]) for (const y of [-1, -0.5, 0, 0.3, 1]) {
      let prev = -1;
      for (let i = 0; i <= 100; i++) {
        const x = sign * i / 100;
        const p = sampleLens({ x, y }, strength);
        if (i <= 34) assert.deepEqual(p, { x, y });
        else assert.ok(Math.abs(p.x) < Math.abs(x) && Math.abs(p.y) <= Math.abs(y));
        assert.ok(sign * p.x > prev);
        prev = sign * p.x;
        projectLens(p, strength);
        assert.ok(Math.abs(p.x - x) < 1e-10 && Math.abs(p.y - y) < 1e-10);
      }
    }
    assert.ok(projectLens({ x: 2, y: 1 }, strength).x > 1);
  }
});

test('折射率从中心的 1 逐渐升到边缘设定值，折射方向与入射方向匹配', () => {
  for (const [mobile, edge] of [[false, 1.30], [true, 1.08]]) {
    const strength = lensStrength(mobile, false);
    for (const t of [0.01, 0.1, 0.25, 0.5, 0.9, 1]) {
      const { x } = sampleLens({ x: 0.34 + 0.66 * t, y: 0 }, strength);
      const incident = Math.atan(0.5 * t);
      const refracted = Math.atan(0.5 * (x - 0.34) / 0.66);
      const index = Math.sqrt(1 + (edge * edge - 1) * t * t);
      assert.ok(Math.abs(Math.sin(incident) / Math.sin(refracted) - index) < 1e-10);
    }
    assert.ok(lensStrength(mobile, true) < strength);
  }
});

test('清晰区外的拉伸从零平滑起步，视野外的标签沿切线移出', () => {
  const strength = lensStrength(false, false);
  const sample = x => sampleLens({ x, y: 0.6 }, strength).x;
  const project = x => projectLens({ x, y: 0.6 }, strength).x;
  const dt = 1e-6;
  const curvature = (sample(0.34 + dt) + sample(0.34 - dt) - 0.68) / (dt * dt);
  assert.ok(Math.abs(curvature) < 1e-4);
  let prev = 1;
  for (let i = 35; i <= 100; i++) {
    const x = i / 100;
    const stretch = dt / (sample(x) - sample(x - dt));
    assert.ok(stretch > prev && stretch < 3.1);
    prev = stretch;
  }
  // 桌面默认折射率 1.30 时只在最外沿达到约 3.07 倍的横向放大。
  assert.ok(Math.abs(prev - 3.072) < 0.001);
  const edge = sample(1);
  assert.ok(Math.abs(project(edge) - 1) < 1e-10);
  assert.ok(Math.abs((project(edge + dt) - project(edge)) / dt - prev) < 1e-4);
  assert.ok(project(2) > project(1) && project(1) > 1);
});

test('可以单独关闭折射，越界和无效的镜片参数不会让画面折返', () => {
  assert.equal(edgeIOR(false), 1.30);
  assert.equal(edgeIOR(true), 1.08);
  assert.equal(edgeIOR(false, '1.20'), 1.2);
  assert.equal(lensStrength(false, false, '1'), 0);
  assert.equal(lensStrength(false, false, '1.08'), lensStrength(true, false));
  for (const bad of [null, '', '0', '-1', 'Infinity', 'abc']) {
    assert.equal(lensStrength(false, false, bad), lensStrength(false, false));
  }
  assert.equal(MAX_IOR, 2);
  const max = lensStrength(false, false, MAX_IOR);
  assert.equal(max, 3);
  assert.equal(lensStrength(false, false, '20'), max);
  let prev = -1;
  for (let i = -1000; i <= 1000; i++) {
    const x = i / 1000;
    const p = sampleLens({ x, y: -0.84 }, max);
    assert.ok(p.x > prev);
    prev = p.x;
    projectLens(p, max);
    assert.ok(Math.abs(p.x - x) < 1e-10 && Math.abs(p.y + 0.84) < 1e-10);
  }
});

test('拖动折射率时停在画面边缘的鼠标仍对准同一屏幕位置', () => {
  const quality = { lens: 0 };
  const pointer = new Pointer(new EventTarget(), quality);
  const camera = new PerspectiveCamera();
  const screen = pointer.screen.set(0.98, 0.6).clone();
  for (const index of [1, 1.12, 2, 1.99, 1]) {
    quality.lens = lensStrength(false, false, index);
    pointer.syncLens();
    pointer.update(1 / 60, camera);
    const hit = pointer.ray.at(10, new Vector3()).project(camera);
    projectLens(hit, quality.lens);
    assert.ok(pointer.screen.equals(screen));
    assert.ok(Math.abs(hit.x - screen.x) < 1e-10 && Math.abs(hit.y - screen.y) < 1e-10);
  }
});

test('关掉镜片时原有站点投影不变', () => {
  const p = { x: 0.93, y: -0.84 };
  assert.deepEqual(projectLens({ ...p }, 0), p);
  assert.deepEqual(sampleLens({ ...p }, 0), p);
});

function dustFixture(tier, reducedMotion = false) {
  const dust = createLensDust({ tier, reducedMotion });
  const material = new ShaderMaterial();
  dust.attach(material);
  const { uDustMap, uDustScale, uDustSun } = material.uniforms;
  return { dust, map: uDustMap.value, scale: uDustScale.value, sun: uDustSun.value };
}

test('浮尘固定在镜片上，切换横竖屏保持光斑比例，低画质减小纹理', () => {
  const camera = new PerspectiveCamera();
  const sunDir = new Vector3(0.25, 1, -0.35).normalize();
  let bytes = 0;
  for (const tier of ['low', 'medium', 'high']) {
    const { dust, map, scale } = dustFixture(tier);
    const data = map.image.data;
    assert.ok(data.byteLength > bytes && data.byteLength <= 1024 * 1024);
    bytes = data.byteLength;
    assert.ok(data.some(v => v > 100));
    const copy = data.slice();
    for (const aspect of [16 / 9, 1, 390 / 844, 21 / 9]) {
      camera.aspect = aspect;
      camera.position.z -= 20;
      camera.rotateX(0.1);
      camera.updateMatrixWorld();
      dust.update(camera, sunDir, 1);
      assert.equal(Math.max(scale.x, scale.y), 1);
      assert.ok(Math.abs(scale.x / scale.y - aspect) < 1e-8);
    }
    assert.deepEqual(data, copy);
    assert.deepEqual(dustFixture(tier).map.image.data, copy);
  }
});

test('镜头微光迎光增强、背光减弱，深海熄灭，减少动态效果时更淡', () => {
  const camera = new PerspectiveCamera();
  const sunDir = new Vector3(0, 0, -1);
  const { dust, sun } = dustFixture('low');
  const calm = dustFixture('low', true);
  dust.update(camera, sunDir, 1);
  const front = sun.z;
  assert.ok(front > 0 && front < 1);
  calm.dust.update(camera, sunDir, 1);
  assert.ok(calm.sun.z > 0 && calm.sun.z < front);
  camera.rotateY(Math.PI);
  camera.updateMatrixWorld();
  dust.update(camera, sunDir, 1);
  const back = sun.z;
  assert.ok(back < front);
  dust.update(camera, sunDir, 0.6);
  assert.ok(sun.z > 0 && sun.z < back);
  dust.update(camera, sunDir, 0.1);
  assert.equal(sun.z, 0);
  assert.deepEqual(sunDir.toArray(), [0, 0, -1]);
});

test('打开简历、切回普通面板或旋转设备时，焦点保持在可见海景中部', async (t) => {
  globalThis.location = new URL('http://localhost/');
  globalThis.window = {};
  t.after(() => { delete globalThis.location; delete globalThis.window; });
  const { buildZoneLayout } = await import('../../src/core/zones.js');
  const { createCameraRig } = await import('../../src/core/camera-rig.js');
  const { groundHeight, shared } = await import('../../src/core/env.js');
  const { CINE } = await import('../../src/core/look.js');
  const section = { zone: 'sandbar' };
  buildZoneLayout([section, { zone: 'meadow' }]);
  const z = -section.distance;
  const x = CINE.stationSide, markerZ = z - CINE.stationAhead;
  const focus = new Vector3(x, groundHeight(x, markerZ), markerZ);
  const travel = { distance: -z, z, speed01: 0, velocity: 0 };
  const camera = new PerspectiveCamera(60, 1, 0.1, 400);
  camera.rotation.order = 'YXZ';
  shared.uCine.value = 1;
  for (const lens of [0, lensStrength(false, false), lensStrength(true, false)]) {
    const rig = createCameraRig(camera, travel, { smooth: { x: 0, y: 0 } }, { lens });
    rig.setFocus(focus);
    for (const [w, h, panel] of [[1440, 900, 720], [1024, 768, 666], [1024, 768, 560],
      [768, 1024, 500], [390, 844, 390], [920, 730, 598]]) {
      Object.assign(window, { innerWidth: w, innerHeight: h });
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      rig.setPanelWidth(panel);
      for (let i = 0; i < 100; i++) rig.update(1 / 30, i / 30);
      camera.updateMatrixWorld();
      const screen = projectLens(focus.clone().project(camera), lens);
      const x = (1 + screen.x) * w / 2;
      const visible = w === panel ? w : w - panel;
      assert.ok(Math.abs(x / visible - 0.5) < 0.1, `视口 ${w}，面板 ${panel}，站点横坐标 ${x}`);
      assert.ok(Math.abs(screen.y) < 1);
    }
  }
});
