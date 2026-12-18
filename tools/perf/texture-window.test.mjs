import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Mesh, MeshBasicMaterial, Texture } from 'three';
import { createTextureWindow, textureSpan } from '../../src/core/texture-window.js';
import { createModelWarmup } from '../../src/core/model-warmup.js';

function fixture() {
  const uploads = [], released = [];
  const renderer = {
    domElement: new EventTarget(), info: { programs: [] },
    getRenderTarget() {}, setRenderTarget() {}, async compileAsync() {},
    initTexture(texture) { uploads.push(texture); },
  };
  const textures = [new Texture({ id: 1 }), new Texture({ id: 2 })];
  for (const texture of textures) texture.addEventListener('dispose', () => released.push(texture));
  return { renderer, uploads, released, textures };
}

test('手机高清两端留出回游余量，共用贴图的两片海域之间不反复释放', () => {
  const { renderer, uploads, released, textures } = fixture();
  const maps = createTextureWindow(renderer);
  assert.ok(maps.register(new Set(textures), textureSpan([[220, 230], [90, 100]], true), 95));
  for (const distance of [120, 148, 230, 251, 247]) maps.update(distance, true);
  assert.deepEqual(released, []);
  maps.update(260, true);
  maps.update(262, true);
  assert.deepEqual(released, textures);
  maps.update(247, false);
  assert.equal(uploads.length, 0);
  maps.update(244, true);
  assert.equal(uploads.length, 1);
  maps.update(240, true);
  assert.deepEqual(uploads, textures);
  maps.update(36, true);
  assert.equal(released.length, 2);
  maps.update(24, true);
  assert.deepEqual(released, [...textures, ...textures]);
  assert.equal(textures[0].image.id, 1);
  maps.update(56, true);
  assert.equal(uploads[2], textures[0]);
});

test('从水面随行到终点的鱼和没有区间的模型沿用正常预热，不随深度释放', () => {
  const { renderer, uploads, released, textures } = fixture();
  const maps = createTextureWindow(renderer);
  assert.ok(maps.register(new Set([textures[0]]), textureSpan([[-Infinity, Infinity]]), 0));
  assert.equal(textureSpan([]), null);
  for (const distance of [1, 120, 355, 1]) maps.update(distance, true);
  assert.deepEqual(uploads, []);
  assert.deepEqual(released, []);
});

test('远处模型先装进场景，靠近时分帧预热，画布重建后仍用同一份原图', async () => {
  const { renderer, uploads, released, textures } = fixture();
  const queue = createModelWarmup(renderer, new Group(), {}, null);
  const mesh = new Mesh(undefined, new MeshBasicMaterial({ map: textures[0], aoMap: textures[1] }));
  let swaps = 0;
  const done = queue.enqueue(() => [{ object: mesh, swap() { swaps++; } }], textureSpan([[160, 200]], true));
  queue.tick(true, 0);
  await new Promise(setImmediate);
  assert.ok(queue.tick(true, 1));
  await done;
  assert.equal(swaps, 1);
  assert.deepEqual(uploads, []);
  queue.tick(false, 115);
  assert.equal(uploads.length, 1);
  queue.tick(false, 116);
  assert.deepEqual(uploads, textures);
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
  assert.deepEqual(released, textures);
  queue.tick(false, 116);
  queue.tick(false, 117);
  assert.deepEqual(uploads, [...textures, ...textures]);
  assert.equal(swaps, 1);
});

test('水面仍可看见前方珊瑚，回游不释放刚准备好的贴图。跳过预热直接绘制的鱼也能释放', () => {
  const { renderer, uploads, released, textures } = fixture();
  const maps = createTextureWindow(renderer);
  const ranges = [[165, 230]];
  assert.ok(maps.register(new Set([textures[0]]), textureSpan(ranges, false), 0));
  assert.equal(maps.register(new Set([textures[1]]), textureSpan(ranges, true), 0), false);
  maps.update(170, false);
  maps.update(0, true);
  maps.update(4, true);
  assert.deepEqual(uploads, []);
  assert.deepEqual(released, [textures[1]]);
});
