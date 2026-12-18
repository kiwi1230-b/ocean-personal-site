import test from 'node:test';
import assert from 'node:assert/strict';
import { requireTap } from '../../src/core/tap.js';

globalThis.location = new URL('https://example.test/sea/');
globalThis.PointerEvent = Event;
const { Travel } = await import('../../src/core/travel.js');

const emit = (target, type, data = {}) => target.dispatchEvent(
  Object.assign(new Event(type, { cancelable: true }), data),
);

test('水面等按钮要求完整点按，滑过、滑回、被取消都不触发，保留键盘激活', () => {
  const control = new EventTarget();
  requireTap(control);
  let activated = 0;
  control.addEventListener('click', () => activated++);
  const point = (type, y = 200) => emit(control, type, {
    pointerId: 1, isPrimary: true, button: 0, clientX: 365, clientY: y,
  });
  const click = () => emit(control, 'click', { detail: 1 });
  point('pointerup');
  assert.equal(click(), false);
  point('pointerdown');
  point('pointermove', 100);
  point('pointerup');
  assert.equal(click(), false);
  point('pointerdown');
  point('pointerup', 100);
  assert.equal(click(), false);
  point('pointerdown');
  point('pointercancel');
  assert.equal(click(), false);
  assert.equal(activated, 0);
  point('pointerdown');
  point('pointerup', 197);
  assert.equal(click(), true);
  assert.equal(click(), false);
  emit(control, 'click', { detail: 0 });
  assert.equal(activated, 2);
});

test('多指、系统取消和等待加载时的手势不产生额外游动，下一次正常上滑仍然生效', (t) => {
  let loading = false;
  globalThis.document = { body: { classList: { contains: () => loading } } };
  globalThis.Element = class extends EventTarget { closest() { return null; } };
  t.after(() => { delete globalThis.document; delete globalThis.Element; });
  const target = new Element();
  const travel = new Travel(target);
  const touch = (type, ...ys) => emit(target, type, { touches: ys.map((clientY) => ({ clientY })) });
  touch('touchstart', 650);
  touch('touchcancel');
  touch('touchmove', 100);
  touch('touchmove', 240);
  touch('touchstart', 490);
  touch('touchstart', 490, 260);
  touch('touchmove', 220, 135);
  touch('touchend', 220);
  touch('touchmove', 350);
  loading = true;
  touch('touchstart', 620);
  loading = false;
  touch('touchmove', 450);
  touch('touchmove', 320);
  assert.equal(travel.impulse, 0);
  touch('touchstart', 460);
  touch('touchmove', 360);
  touch('touchend');
  assert.equal(travel.impulse, 20);
});
