import test from 'node:test';
import assert from 'node:assert/strict';
import { resumeDistance, trackDive } from '../../src/core/dive-position.js';

function dive(t, { storage = true, state = true } = {}) {
  const entries = new Map();
  const nav = { type: 'navigate' };
  const tab = new EventTarget();
  const doc = new EventTarget();
  const canvas = new EventTarget();
  const travel = { distance: 0, velocity: 0 };
  const url = new URL('https://example.test/sea/?quality=high#/');
  let time = 0, writes = 0;
  const history = {
    state: { unrelated: '保留' },
    replaceState(value, _, href) {
      if (!state) throw new Error('不可写');
      assert.equal(href, undefined);
      this.state = structuredClone(value);
      writes++;
    },
  };
  const sessionStorage = {
    getItem(key) { if (!storage) throw new Error('不可读'); return entries.get(key) ?? null; },
    setItem(key, value) { if (!storage) throw new Error('不可写'); entries.set(key, value); },
    removeItem(key) { entries.delete(key); },
  };
  const globals = {
    window: tab, document: doc, location: url, history, sessionStorage,
    performance: { now: () => time, getEntriesByType: () => [nav] },
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  const save = trackDive(travel, canvas);
  return {
    tab, doc, travel, canvas, history, nav, url,
    move(d, dt = 260) { travel.distance = d; save(time += dt); },
    writes: () => writes,
  };
}

test('中途重载接续最近的位置，不改网址或添加历史，主动回水面清空', (t) => {
  const d = dive(t);
  d.nav.type = 'reload';
  for (let i = 0; i < 600; i++) d.move(40 + i * 0.25, 16);
  assert.ok(d.writes() <= 7);
  assert.ok(Math.abs(resumeDistance() - d.travel.distance) < 5);
  d.tab.dispatchEvent(new Event('pagehide'));
  assert.equal(resumeDistance(), d.travel.distance);
  assert.equal(d.url.href, 'https://example.test/sea/?quality=high#/');
  d.move(0, 10);
  assert.equal(resumeDistance(), null);
  assert.deepEqual(d.history.state, { unrelated: '保留' });
});

test('直接打开、分享和内容深链接不取上次潜水位置，系统丢弃标签页后仍能恢复', (t) => {
  const d = dive(t);
  d.move(204.5);
  d.tab.dispatchEvent(new Event('pagehide'));
  d.history.state = null;
  assert.equal(resumeDistance(), null);
  d.doc.wasDiscarded = true;
  assert.equal(resumeDistance(), 204.5);
  d.url.hash = '#/projects';
  assert.equal(resumeDistance(), null);
  d.url.hash = '#/';
  d.url.pathname = '/other/';
  assert.equal(resumeDistance(), null);
});

test('禁止存储也能通过当前历史项保留画布中断和切后台时的位置', (t) => {
  const d = dive(t, { storage: false });
  d.nav.type = 'reload';
  d.travel.distance = 201.25;
  d.canvas.dispatchEvent(new Event('webglcontextlost'));
  assert.equal(resumeDistance(), 201.25);
  d.doc.hidden = true;
  d.travel.distance = 279;
  d.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(resumeDistance(), 279);
  assert.equal(d.history.state.unrelated, '保留');
});

test('历史与存储都受限不阻止继续游动', (t) => {
  const d = dive(t, { storage: false, state: false });
  d.nav.type = 'reload';
  d.move(202);
  d.tab.dispatchEvent(new Event('pagehide'));
  assert.equal(resumeDistance(), null);
});
