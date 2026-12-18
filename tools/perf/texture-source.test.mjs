import test from 'node:test';
import assert from 'node:assert/strict';
import { ImageLoader } from 'three';
import { decodeSurface } from '../../src/core/textures.js';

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
