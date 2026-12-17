import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { lensStrength, projectLens, sampleLens } from '../../src/core/lens.js';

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

test('关掉镜片时原有站点投影不变', () => {
  const p = { x: 0.93, y: -0.84 };
  assert.deepEqual(projectLens({ ...p }, 0), p);
  assert.deepEqual(sampleLens({ ...p }, 0), p);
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
