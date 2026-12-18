import test from 'node:test';
import assert from 'node:assert/strict';
import { markPage, readBookmark } from '../../src/ui/dream-reader.js';
import { DISTANCE_KEY, restartAt, restoreDistance } from '../../src/ui/quality-menu.js';

function tab(t, allowStorage = true) {
  const url = new URL('https://example.test/sea/?quality=high&dream=1#/');
  const state = { other: '保留' };
  let reloads = 0;
  url.reload = () => { reloads++; };
  const history = {
    state,
    replaceState(value, _, href) {
      this.state = structuredClone(value);
      url.href = href;
    },
  };
  const storage = new Map();
  const sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem(key, value) {
      if (!allowStorage) throw new Error('存储不可用');
      storage.set(key, value);
    },
    removeItem: (key) => storage.delete(key),
  };
  for (const [key, value] of Object.entries({ location: url, history, sessionStorage })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  return { url, state, history, storage, reloads: () => reloads };
}

test('打开和翻页只更新临时书签，关闭后还原路线、画质和原有历史状态', (t) => {
  const { url, state, history, reloads } = tab(t);
  const original = url.href;
  assert.equal(readBookmark(8), null);
  markPage(1, 37.6);
  assert.deepEqual(readBookmark(8), { page: 1, distance: 37.6 });
  markPage(5, 37.6);
  assert.deepEqual(readBookmark(8), { page: 5, distance: 37.6 });
  assert.equal(url.hash, '#/');
  assert.equal(url.searchParams.get('quality'), 'high');
  assert.equal(url.searchParams.get('read'), null);
  markPage(null);
  assert.equal(readBookmark(8), null);
  assert.equal(url.href, original);
  assert.deepEqual(history.state, state);
  assert.equal(reloads(), 0);
});

test('链接没有历史状态时只按段落恢复，无效段落或缺少公开稿时仍能进海景', (t) => {
  const { url } = tab(t);
  for (const value of ['0', '1.2', '-1', 'abc', '9', '']) {
    url.searchParams.set('story', value);
    assert.equal(readBookmark(8), null);
  }
  url.searchParams.set('story', '8');
  assert.equal(readBookmark(0), null);
  assert.deepEqual(readBookmark(8), { page: 8, distance: null });
});

for (const allow of [true, false]) {
  test('显卡失效后仅恢复一次原潜水位置，' + (allow ? '会话存储正常' : '会话存储被禁用'), (t) => {
    const { state, history, reloads, storage } = tab(t, allow);
    const positions = [];
    const travel = { jumpTo: (d) => positions.push(d) };
    markPage(2, 134.25);
    markPage(null);
    restartAt(134.25);
    assert.equal(reloads(), 1);
    assert.equal(readBookmark(8), null);
    restoreDistance(travel);
    restoreDistance(travel);
    assert.deepEqual(positions, [134.25]);
    assert.equal(storage.has(DISTANCE_KEY), false);
    assert.deepEqual(history.state, state);
  });
}
