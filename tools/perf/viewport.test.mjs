import test from 'node:test';
import assert from 'node:assert/strict';
import { watchViewport } from '../../src/core/viewport.js';

function viewport(t, mobile = true) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const win = Object.assign(new EventTarget(), { innerWidth: 393, innerHeight: 695, devicePixelRatio: 3 });
  const sizes = [], aspects = [];
  watchViewport(win, mobile, (aspect) => aspects.push(aspect),
    () => sizes.push([win.innerWidth, win.innerHeight, win.devicePixelRatio]));
  return {
    sizes, aspects,
    change(width, height, dpr = 3) {
      Object.assign(win, { innerWidth: width, innerHeight: height, devicePixelRatio: dpr });
      win.dispatchEvent(new Event('resize'));
    },
  };
}

test('手机工具栏连续收起只重设一次缓冲，镜头比例即时更新', (t) => {
  const view = viewport(t);
  for (let i = 1; i <= 16; i++) {
    const height = 695 + 5 * i;
    view.change(393, height);
    t.mock.timers.tick(30);
    assert.equal(view.aspects.at(-1), 393 / height);
  }
  assert.equal(view.sizes.length, 0);
  t.mock.timers.tick(200);
  assert.deepEqual(view.sizes, [[393, 775, 3]]);
});

test('相同、零尺寸或回到原高度不重设，旋转和像素比变更立即生效', (t) => {
  const view = viewport(t);
  view.change(393, 695);
  view.change(0, 0);
  assert.equal(view.aspects.length, 0);
  view.change(393, 746);
  view.change(393, 695);
  t.mock.timers.tick(200);
  assert.equal(view.sizes.length, 0);
  view.change(393, 768);
  view.change(844, 390);
  view.change(844, 390, 2);
  t.mock.timers.tick(200);
  assert.deepEqual(view.sizes, [[844, 390, 3], [844, 390, 2]]);
});

test('桌面窗口调整保持即时绘制', (t) => {
  const view = viewport(t, false);
  view.change(393, 814);
  assert.deepEqual(view.sizes, [[393, 814, 3]]);
});
