import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirstDraw, createStartupFence } from '../../src/core/first-draw.js';
import { createTrace } from '../../src/core/startup-trace.js';
import { createLoader } from '../../src/ui/loader.js';

test('等待实际呈现后才撤下进场画面，慢驱动不再强制重复五帧，手机保留五帧', async t => {
  let now = 100;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(performance, 'now', () => now);
  const classes = new Set();
  const classList = {
    contains: key => classes.has(key), add: key => classes.add(key), remove: key => classes.delete(key),
  };
  const loader = { classList, isConnected: true, querySelector: () => ({ style: {} }) };
  globalThis.window = new EventTarget();
  globalThis.document = { getElementById: () => loader, body: { classList } };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  for (const [confirmed, delay, count] of [[true, 20, 5], [true, 420, 1], [false, 420, 5]]) {
    classes.clear();
    const gate = createLoader();
    await gate.waitFor([], Promise.resolve());
    for (let n = 0; n < count; n++) {
      const submitted = now;
      now += delay;
      assert.equal(gate.isDone, false);
      gate.tick(confirmed ? submitted : undefined);
    }
    assert.equal(gate.isDone, true);
  }
});

function setup(fail = false) {
  const calls = [];
  const programs = [{}, {}, {}, {}, {}];
  const materials = [0, 0, 1, 2, 3, 4].map(key => ({ key, isMeshStandardMaterial: true }));
  const mesh = { count: 800, isInstancedMesh: true };
  const geometry = { drawRange: { start: 4, count: 122 } };
  const renderBufferDirect = (view, scene, g, m, o) => {
    assert.equal(renderer.target, 'hdr');
    assert.equal(renderer.shadowMap.needsUpdate, false);
    assert.deepEqual(g.drawRange, { start: 12, count: 3 });
    assert.equal(o.count, 1);
    calls.push(m.key);
    if (fail) throw Error('试绘中断');
  };
  const renderer = {
    target: 'screen', shadowMap: { needsUpdate: true },
    getRenderTarget() { return this.target; },
    setRenderTarget(t) { this.target = t; },
    properties: { get: m => ({ currentProgram: programs[m.key] }) },
    renderBufferDirect,
    render(scene, camera) {
      for (const mat of [{}, ...materials]) this.renderBufferDirect(camera, scene, geometry, mat, mesh, { start: 12 });
    },
  };
  return {
    calls, step: createFirstDraw(renderer, {}, {}, 'hdr'),
    check() {
      assert.equal(renderer.target, 'screen');
      assert.equal(renderer.shadowMap.needsUpdate, true);
      assert.equal(renderer.renderBufferDirect, renderBufferDirect);
      assert.equal(mesh.count, 800);
      assert.deepEqual(geometry.drawRange, { start: 4, count: 122 });
    },
  };
}

test('每帧只试绘两种新程序，之后归还绘制范围、实例数、阴影、绘制目标和正式绘制方法', () => {
  const { step, check, calls } = setup();
  for (const n of [2, 4, 5]) {
    assert.equal(step(), n === 5);
    assert.equal(calls.length, n);
    check();
  }
  assert.deepEqual(calls, [0, 1, 2, 3, 4]);
  const stopped = setup(true);
  assert.throws(stopped.step, /试绘中断/);
  stopped.check();
});

test('首次绘制只零等待查询，完成后删除同步对象，中断后不把旧对象交给新画布', () => {
  let flush = 0, removed = 0, lost = false, signalled = false;
  const sync = {};
  const gl = {
    TIMEOUT_EXPIRED: 1, SYNC_GPU_COMMANDS_COMPLETE: 2,
    isContextLost: () => lost,
    flush() { flush++; },
    fenceSync(state, flags) { assert.deepEqual([state, flags], [2, 0]); return sync; },
    clientWaitSync(item, flags, timeout) {
      assert.equal(item, sync);
      assert.equal(flags + timeout, 0);
      return signalled ? 3 : 1;
    },
    deleteSync(item) { assert.equal(item, sync); removed++; },
  };
  const fence = createStartupFence(gl);
  assert.equal(fence.pending(), false);
  fence.submit();
  assert.equal(fence.pending(), true);
  signalled = true;
  assert.equal(fence.pending(), false);
  assert.equal(fence.pending(), false);
  fence.submit();
  lost = true;
  assert.equal(fence.pending(), false);
  fence.reset();
  lost = false;
  assert.equal(fence.pending(), false);
  assert.equal(flush, 2);
  assert.equal(removed, 1);
});

test('驱动一直不报告完成时单次最多等 1.5 秒，连续两次超时后本次启动不再等待', () => {
  let now = 0, fences = 0, timeouts = 0, signalled = false;
  const gl = {
    TIMEOUT_EXPIRED: 1, SYNC_GPU_COMMANDS_COMPLETE: 2,
    isContextLost: () => false, flush() {},
    fenceSync() { fences++; return {}; },
    clientWaitSync: () => signalled ? 3 : 1,
    deleteSync() {},
  };
  const fence = createStartupFence(gl, () => timeouts++, () => now);
  fence.submit();
  now = 1499;
  assert.equal(fence.pending(), true);
  now = 1500;
  assert.equal(fence.pending(), false);
  assert.equal(timeouts, 1);
  fence.submit();
  signalled = true;
  assert.equal(fence.pending(), false);
  signalled = false;
  for (let i = 0; i < 2; i++) {
    fence.submit();
    now += 1500;
    assert.equal(fence.pending(), false);
  }
  assert.equal(timeouts, 3);
  fence.submit();
  assert.equal(fence.pending(), false);
  assert.equal(fences, 4);
});

test('离屏调色经过阴影模块时不提前记录启用，真实绘制时才登记', () => {
  const trace = createTrace(null, { concurrent: true });
  const shadow = { needsUpdate: false, render() { return trace.data.active; } };
  const original = shadow.render;
  trace.firstRender('shadows', shadow, () => shadow.needsUpdate);
  assert.equal(shadow.render(), undefined);
  assert.equal(trace.data.steps.length, 0);
  shadow.needsUpdate = true;
  assert.equal(shadow.render(), 'shadows');
  assert.equal(shadow.render, original);
  assert.equal(trace.data.active, undefined);
});
