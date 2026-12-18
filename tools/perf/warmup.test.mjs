import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Mesh, MeshBasicMaterial, Texture } from 'three';
import { compileForScene, createModelWarmup } from '../../src/core/model-warmup.js';

function rendererStub() {
  return {
    info: { programs: [] },
    target: 'screen',
    getRenderTarget() { return this.target; },
    setRenderTarget(target) { this.target = target; },
    compileAsync() { return Promise.resolve(); },
    uploads: [],
    initTexture(map) { this.uploads.push(map); },
  };
}

test('预热等编译完成才读取参数，立即还原目标，释放的程序和其他任务的程序不受影响', async () => {
  const renderer = rendererStub();
  const warmed = [];
  const make = (name) => ({ program: {}, isReady: () => true, getUniforms: () => warmed.push(name) });
  const programs = renderer.info.programs;
  programs.push(make('previous'));
  let finish;
  renderer.compileAsync = () => {
    assert.equal(renderer.target, 'hdr');
    programs.push(make('new'), make('removed'));
    return new Promise((resolve) => { finish = resolve; });
  };
  const pending = compileForScene(renderer, {}, {}, {}, 'hdr');
  assert.equal(renderer.target, 'screen');
  assert.deepEqual(warmed, []);
  programs.pop().program = undefined;
  programs.push(make('later'));
  finish();
  await pending;
  assert.deepEqual(warmed, ['new']);
});

test('同一贴图只预热一次，游动中每帧只传一张，全部就绪后再换模型', async () => {
  const renderer = rendererStub();
  const queue = createModelWarmup(renderer, new Group(), {}, null);
  const [a, b] = [new Texture(), new Texture()];
  const stage = new Mesh(undefined, new MeshBasicMaterial({ map: a, alphaMap: a, aoMap: b }));
  let swaps = 0;
  const done = queue.enqueue(() => [{ object: stage, swap() { swaps++; } }]);
  assert.equal(queue.tick(), false);
  assert.deepEqual(renderer.uploads, [a]);
  assert.equal(queue.tick(), false);
  assert.equal(swaps, 0);
  assert.deepEqual(renderer.uploads, [a, b]);
  await new Promise(setImmediate);
  assert.equal(queue.tick(), true);
  await done;
  assert.equal(swaps, 1);
});

test('场景并行编译时允许准备新模型，保留占位材质直到查询结束', async (t) => {
  const renderer = rendererStub();
  const scene = new Group();
  const queue = createModelWarmup(renderer, scene, {}, null);
  let time = 0, finish;
  t.mock.method(performance, 'now', () => time);
  globalThis.requestAnimationFrame = (run) => run(time += 100);
  t.after(() => { delete globalThis.requestAnimationFrame; });
  renderer.compileAsync = (object) => object === scene
    ? new Promise((resolve) => { finish = resolve; })
    : Promise.resolve();
  const start = queue.start();
  await new Promise(setImmediate);
  let swapped = false;
  const done = queue.enqueue(() => [{ object: new Group(), swap() { swapped = true; } }]);
  queue.tick(true);
  await new Promise(setImmediate);
  assert.equal(queue.tick(true), false);
  assert.equal(swapped, false);
  finish();
  await start;
  assert.equal(queue.tick(true), true);
  await done;
  assert.equal(swapped, true);
});
