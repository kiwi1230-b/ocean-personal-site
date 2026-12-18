import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { checkObject, COS, FOLDER, sceneCatalog, SITE, verifiedMirror } from '../../scripts/scene-mirror.mjs';
import { configureMirror, fetchAsset, mirrorName, primeAsset } from '../../src/core/asset-request.js';

const root = '/ocean/';
const path = 'models/packed/sign-aa.bin';
const origin = root + path;
const data = Buffer.from('real model');
const sha = createHash('sha256').update(data).digest('hex');
const name = mirrorName(path, sha);
const url = COS + '/' + FOLDER + '/' + name;
const config = verifiedMirror([{ path, sha }], { [path]: sha });
const get = async (...args) => Buffer.from(await fetchAsset(...args)).toString();

test('广州清单仅包含已验证的当前字节，素材改版或未发布时走原站', async () => {
  const scene = { manifest: {}, shore: { images: {} }, files: new Map([[path, data]]) };
  const catalog = await sceneCatalog('public', scene);
  assert.deepEqual(catalog, [{ path, name, sha, data }]);
  assert.equal(verifiedMirror(catalog, {}), null);
  assert.equal(verifiedMirror(catalog, { [path]: 'old' }), null);
  assert.deepEqual(verifiedMirror(catalog, { [path]: sha }), config);
  scene.files.set('content/site.json', data);
  await assert.rejects(sceneCatalog('public', scene), /非场景资源/);
});

test('发布前实际检查正式域名跨域响应、内容和状态码', async (t) => {
  let response;
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    assert.equal(target, url);
    assert.equal(options.headers.Origin, SITE);
    return response;
  });
  const object = { path, sha, name };
  const headers = { 'Access-Control-Allow-Origin': SITE };
  response = new Response(data);
  await assert.rejects(checkObject(object), /跨域/);
  response = new Response('', { status: 403 });
  await assert.rejects(checkObject(object), /403/);
  response = new Response('error page', { headers });
  await assert.rejects(checkObject(object), /内容校验失败/);
  response = new Response(data, { headers });
  await checkObject(object);
});

test('广州匿名预载与正式请求模式匹配，未预载或同域资源不会带凭据', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    calls.push([target, options.credentials, options.referrerPolicy]);
    return new Response(data);
  });
  for (const preload of [url, url + '.old']) {
    configureMirror(config, root, SITE, preload);
    assert.equal(await get(origin), 'real model');
  }
  const same = { ...config, prefix: SITE + '/' };
  configureMirror(same, root, SITE, same.prefix + name);
  assert.equal(await get(origin), 'real model');
  assert.deepEqual(calls, [
    [url, 'same-origin', 'no-referrer'],
    [url, 'omit', 'no-referrer'],
    [same.prefix + name, 'omit', 'no-referrer'],
  ]);
});

test('正式站预取复用广州文件，子路径、重试、非清单请求和本机预览保持原地址', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (target, options) => {
    calls.push([target, options.cache, options.credentials, options.referrerPolicy]);
    return new Response(data);
  });
  configureMirror(config, root, SITE);
  primeAsset(origin);
  assert.equal(await get(origin), 'real model');
  await get(origin, true);
  await get('/other.glb');
  configureMirror(config, root, 'http://localhost:4173');
  await get(origin);
  assert.deepEqual(calls, [
    [url, 'default', 'omit', 'no-referrer'],
    [origin, 'reload', undefined, undefined],
    ['/other.glb', 'default', undefined, undefined],
    [origin, 'default', undefined, undefined],
  ]);
});

test('缺少文件校验能力的内置浏览器直接用原站，避免下载两份', async (t) => {
  const calls = [];
  t.mock.getter(globalThis, 'crypto', () => ({}));
  t.mock.method(globalThis, 'fetch', async (target) => {
    calls.push(target);
    return new Response(data);
  });
  configureMirror(config, root, SITE);
  await get(origin);
  assert.deepEqual(calls, [origin]);
});

test('广州单个文件损坏或缺失时重取同一路径，其他文件仍可加速', async (t) => {
  const calls = [];
  const results = [new Response(null, { status: 404 }), new Response('truncated'), new Response(data)];
  t.mock.method(globalThis, 'fetch', async (target) => {
    calls.push(target);
    return target === url ? results.shift() : new Response('original');
  });
  configureMirror(config, root, SITE);
  assert.equal(await get(origin), 'original');
  assert.equal(await get(origin), 'original');
  assert.equal(await get(origin), 'real model');
  assert.deepEqual(calls, [url, origin, url, origin, url]);
});

test('跨域拦截后暂时绕开广州，稍后可恢复', async (t) => {
  let now = 100000;
  t.mock.method(Date, 'now', () => now);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (target) => {
    calls.push(target);
    if (calls.length === 1) throw new TypeError('CORS');
    return new Response(data);
  });
  configureMirror(config, root, SITE);
  await get(origin);
  await get(origin);
  now += 31000;
  await get(origin);
  assert.deepEqual(calls, [url, origin, origin, url]);
});

test('广州无数据时中止等待，原站仍可完成已经预取的请求', async (t) => {
  const timeout = setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => timeout(fn, ms === 4000 ? 1 : ms));
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (target, { signal }) => {
    calls.push(target);
    if (target === origin) return new Response('original');
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  });
  configureMirror(config, root, SITE);
  primeAsset(origin);
  assert.equal(await get(origin), 'original');
  assert.deepEqual(calls, [url, origin]);
});
