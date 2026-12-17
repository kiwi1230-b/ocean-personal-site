import test from 'node:test';
import assert from 'node:assert/strict';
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
