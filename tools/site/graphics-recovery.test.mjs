import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = new URL('https://example.test/sea/#/');
const { watchGraphics } = await import('../../src/ui/graphics-recovery.js');

function scene() {
  const canvas = new EventTarget();
  const travel = { distance: 202, impulse: 9, velocity: 15, flyTarget: 260 };
  const events = [];
  let reading = false;
  const graphics = watchGraphics(canvas, travel, {
    reading: () => reading,
    resume: () => events.push('重绘'),
    show: ({ distance }) => {
      events.push(distance);
      return () => events.push('撤下提示');
    },
  });
  return {
    graphics, travel, events,
    read(value) { reading = value; },
    lose() {
      const event = new Event('webglcontextlost', { cancelable: true });
      canvas.dispatchEvent(event);
      assert.equal(event.defaultPrevented, true);
    },
    restore() { canvas.dispatchEvent(new Event('webglcontextrestored')); },
  };
}

test('中段丢失画布时停住并保留原深度，恢复后画出第一帧再撤下提示', () => {
  const s = scene();
  s.lose();
  s.lose();
  s.graphics.drawn();
  assert.equal(s.graphics.lost, true);
  assert.deepEqual(s.travel, { distance: 202, impulse: 0, velocity: 0, flyTarget: null });
  assert.deepEqual(s.events, [202]);
  s.restore();
  assert.equal(s.graphics.lost, false);
  assert.deepEqual(s.events, [202, '重绘']);
  s.graphics.drawn();
  s.graphics.drawn();
  assert.deepEqual(s.events, [202, '重绘', '撤下提示']);
  assert.equal(location.href, 'https://example.test/sea/#/');
});

test('读梦境期间中断或恢复都不盖住正文，关闭后仍中断才原地提示', () => {
  const s = scene();
  s.read(true);
  s.lose();
  s.restore();
  s.lose();
  assert.deepEqual(s.events, []);
  s.read(false);
  s.graphics.pause();
  s.restore();
  s.graphics.drawn();
  assert.deepEqual(s.events, [202, '重绘', '撤下提示']);
});
