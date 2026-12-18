import test from 'node:test';
import assert from 'node:assert/strict';
import { afterFirstRequests, fetchAsset, modelResource, primeAsset } from '../../src/core/asset-request.js';

test('地标在开场最后一份文件传完后再预取，不等待解码，直达链接不启动预取', async (t) => {
  const calls = [];
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url);
    if (url === 'bottle') await held;
    return new Response(url);
  });
  afterFirstRequests(() => primeAsset('unexpected'));
  primeAsset('sand');
  primeAsset('bottle');
  afterFirstRequests(() => primeAsset('sign'));
  await fetchAsset('sand');
  const bottle = fetchAsset('bottle');
  assert.deepEqual(calls, ['sand', 'bottle']);
  release();
  await bottle;
  await new Promise(setImmediate);
  assert.deepEqual(calls, ['sand', 'bottle', 'sign']);
  assert.equal(Buffer.from(await fetchAsset('sign')).toString(), 'sign');
  assert.equal(calls.length, 3);
});

test('预取与场景使用同一份合包和适配机型的文件，不会误取另一种画质', () => {
  const phone = { tier: 'high', mobile: true };
  const desktop = { tier: 'high', mobile: false };
  const low = { tier: 'low', mobile: true };
  const entry = { file: 'bottle.glb', mobile: 'packed/bottle.bin' };
  assert.equal(modelResource(entry, phone).path, entry.mobile);
  assert.equal(modelResource(entry, desktop).path, entry.file);
  assert.equal(modelResource(entry, low).path, 'lite/' + entry.file);
  const high = { pack: 'high.bin', start: 5, end: 9 };
  const lite = { pack: 'lite.bin', start: 2, end: 7 };
  const fish = { file: 'fish.glb', high, lite };
  assert.deepEqual(modelResource(fish, phone), { path: high.pack, slice: high });
  assert.deepEqual(modelResource(fish, low), { path: lite.pack, slice: lite });
});

test('引擎下载期间的预取即使已经完成也不重复请求，消费后释放', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url);
    return new Response(url);
  });
  primeAsset('shore');
  primeAsset('shoal');
  primeAsset('shoal');
  const first = fetchAsset('shore');
  await new Promise(setImmediate);
  assert.equal(Buffer.from(await first).toString(), 'shore');
  assert.equal(Buffer.from(await fetchAsset('shoal')).toString(), 'shoal');
  assert.deepEqual(requests, ['shore', 'shoal']);
  await fetchAsset('shoal');
  assert.deepEqual(requests, ['shore', 'shoal', 'shoal']);
});

test('预取失败不遗留被拒绝的任务，下一次正式加载仍能成功', async (t) => {
  let count = 0;
  t.mock.method(globalThis, 'fetch', async () => ++count === 1 ? new Response(null, { status: 503 }) : new Response('ok'));
  primeAsset('test-model');
  afterFirstRequests(() => primeAsset('unexpected'));
  await new Promise(setImmediate);
  assert.equal(Buffer.from(await fetchAsset('test-model')).toString(), 'ok');
  assert.equal(count, 2);
});
