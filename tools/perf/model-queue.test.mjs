import test from 'node:test';
import assert from 'node:assert/strict';
import { createModelQueue } from '../../src/core/model-queue.js';

const zone = (from, to, fish, extra = {}) => ({ from, to, fish, coralTypes: {}, wanderers: [], ...extra });
const zones = [zone(-20, 82, { yellowTang: 1 }, { grass: 1 }), zone(82, 134, { shrimp: 1 }, { prop: 'shipwreck' }),
  zone(134, 200, {}, { coralTypes: { branchA: 1 } }), zone(200, 300, {}, { wanderers: ['turtle'] })];
const sections = [{ distance: 48, marker: 'bottle' }, { distance: 100, marker: 'sign' }];
const slots = ['sign', 'clownfish', 'turtle', 'grass', 'branchA', 'yellowTang', 'bottle', 'shipwreck', 'shrimp'];
const settle = (jobs) => Promise.all(jobs.map((job) => job.ready));

test('初始视野等待浅滩和近处的地标，先不和后方的模型抢下载', async () => {
  const calls = [];
  const queue = createModelQueue(slots, zones, sections, async (id) => calls.push(id));
  assert.deepEqual(queue.nextLandmarks(), []);
  await settle(queue.at(0));
  assert.deepEqual(queue.nextLandmarks(), ['sign', 'shipwreck']);
  assert.deepEqual(calls.sort(), ['bottle', 'clownfish', 'grass', 'yellowTang']);
  assert.deepEqual(queue.at(21), []);
  queue.stream();
  assert.deepEqual(queue.nextLandmarks(), []);
  await queue.done;
  assert.equal(new Set(calls).size, slots.length);
  assert.equal(calls.length, slots.length);
  assert.deepEqual(queue.at(99), []);
});

test('直接跳到项目或往回游时，进入画面前必须等船舵和沉船真正替换完成', async () => {
  const calls = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const queue = createModelQueue(slots, zones, sections, async (id) => {
    calls.push(id);
    if (id === 'sign') await gate;
  });
  const first = queue.at(100);
  await new Promise(setImmediate);
  assert.ok(calls.includes('shipwreck'));
  assert.ok(!calls.includes('turtle'));
  assert.ok(queue.at(102).some((j) => j.slot === 'sign' && !j.complete));
  release();
  await settle(first);
  assert.equal(queue.at(102).length, 0);
  await settle(queue.at(1));
  assert.ok(calls.includes('bottle'));
  assert.equal(calls.filter((s) => s === 'sign').length, 1);
});

test('预取先给船舵和沉船让路，直接跳远仍能立刻开始下载目标模型', async () => {
  const calls = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const queue = createModelQueue(slots, zones, sections, async (id) => {
    calls.push(id);
    if (id === 'shipwreck') await gate;
  });
  await settle(queue.at(0));
  queue.stream();
  await new Promise(setImmediate);
  assert.ok(calls.includes('sign') && calls.includes('shipwreck'));
  assert.ok(!calls.includes('branchA') && !calls.includes('turtle'));
  await settle(queue.at(212));
  assert.ok(calls.includes('turtle'));
  release();
  await queue.done;
  assert.equal(calls.length, slots.length);
});

test('远处模型失败不影响浅滩，到达对应区域时会报告失败', async () => {
  const queue = createModelQueue(slots, zones, sections, async (slot) => {
    if (slot === 'turtle') throw new Error('失败');
  });
  await settle(queue.at(0));
  queue.stream();
  await queue.done;
  assert.deepEqual(queue.at(0), []);
  await assert.rejects(settle(queue.at(210)), /失败/);
});
