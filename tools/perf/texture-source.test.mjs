import test from 'node:test';
import assert from 'node:assert/strict';
import { ImageLoader, Texture } from 'three';
import { decodeSurface, surfaceReadable } from '../../src/core/textures.js';

test('恢复前只读海床法线图单像素，忽略透明度，每次归还临时缓冲', () => {
  const normal = new Texture();
  let released = 0, sample = [0, 0, 0, 255];
  const renderer = {
    initTexture(map) { assert.equal(map, normal); },
    initRenderTarget(rt) { rt.addEventListener('dispose', () => released++); },
    copyTextureToTexture(map, dest, rect) {
      assert.equal(map, normal);
      assert.deepEqual(rect.max.toArray(), [1, 1]);
    },
    readRenderTargetPixels(rt, x, y, w, h, out) {
      assert.deepEqual([rt.width, rt.height, x, y, w, h], [1, 1, 0, 0, 1, 1]);
      out.set(sample);
    },
  };
  assert.ok(surfaceReadable(renderer, normal)); // 首次下载未完成
  assert.equal(normal.version, 0);
  normal.image = {};
  assert.equal(surfaceReadable(renderer, normal), false);
  sample = [116, 171, 238, 255];
  assert.ok(surfaceReadable(renderer, normal));
  assert.equal(normal.version, 2);
  renderer.readRenderTargetPixels = () => { throw new Error('中断'); };
  assert.throws(() => surfaceReadable(renderer, normal), /中断/);
  assert.equal(released, 3);
});

for (const native of [true, false]) {
  test(`${native ? '手机高清' : '常规'}地表使用对应图源，解码失败用同一份字节重试并释放临时地址`, async (t) => {
    let fail = false, disposed = 0, decoded = 0;
    const calls = [];
    const image = { async decode() { decoded++; } };
    const png = new Uint8Array([5, 6, 8]);
    const bitmap = async (blob, options) => {
      calls.push('bitmap');
      assert.equal(options.imageOrientation, 'flipY');
      assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), png);
      if (fail && !native) throw new Error('位图不可用');
      return 'bitmap';
    };
    const prior = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
    Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: bitmap });
    t.after(() => prior ? Object.defineProperty(globalThis, 'createImageBitmap', prior) : delete globalThis.createImageBitmap);
    t.mock.method(URL, 'createObjectURL', (blob) => blob);
    t.mock.method(URL, 'revokeObjectURL', () => { disposed++; });
    t.mock.method(ImageLoader.prototype, 'loadAsync', async (blob) => {
      calls.push('img');
      assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), png);
      if (fail && native) throw new Error('原图不可用');
      return image;
    });
    assert.equal(await decodeSurface(png, native), native ? image : 'bitmap');
    fail = true;
    assert.equal(await decodeSurface(png, native), native ? 'bitmap' : image);
    assert.deepEqual(calls, native ? ['img', 'img', 'bitmap'] : ['bitmap', 'bitmap', 'img']);
    assert.equal(decoded, 1);
    assert.equal(disposed, native ? 2 : 1);
  });
}
