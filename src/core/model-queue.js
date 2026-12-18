// 按游览路线而非文件名排队。先保证初始视野，再在游动中预取；瞬移时未发出的请求重新排序。
const PARALLEL = 4;
const AHEAD = 26; // 当前站点能看清的范围。再远一段的模型按距离继续预取。
const BEHIND = 10;
const MARKER_AHEAD = 58; // 站点物件比普通鱼群更早预取
const NEXT_LANDMARKS = 2;

function ranges(zones, sections) {
  const ranges = new Map();
  function add(slot, start, end) {
    if (!ranges.has(slot)) ranges.set(slot, []);
    ranges.get(slot).push([start, end]);
  }
  add('clownfish', -Infinity, Infinity); // 向导鱼跟随镜头
  for (const zone of zones) {
    const slots = [...Object.keys(zone.fish), ...Object.keys(zone.coralTypes), ...zone.wanderers];
    for (const slot of ['grass', 'kelp', 'starfish']) if (zone[slot]) slots.push(slot);
    if (zone.crabs) slots.push('crab');
    if (zone.prop) slots.push(zone.prop);
    for (const slot of slots) add(slot, zone.from - AHEAD, zone.to + BEHIND);
  }
  for (const s of sections) add(s.marker, s.distance - MARKER_AHEAD, s.distance + BEHIND);
  return ranges;
}

export function createModelQueue(slots, zones, sections, download) {
  const spans = ranges(zones, sections);
  const jobs = slots.map((slot) => {
    const job = { slot, ranges: spans.get(slot) || [], priority: Infinity };
    job.ready = new Promise((resolve, reject) => {
      job.resolve = () => { job.complete = true; resolve(); };
      job.reject = reject;
    });
    return job;
  });
  const pending = jobs.slice();
  const active = new Set();
  let streaming = false;
  const done = Promise.allSettled(jobs.map((job) => job.ready));

  function pump() {
    // 游览时先取下一片海域。沉船尚在下载时，远处的重型珊瑚不抢带宽。
    // 跳转后重新排队，眼前尚缺的模型可以直接用空闲连接，不等之前的海域。
    const required = waiting.some((job) => !job.complete);
    let nearest = pending[0]?.priority ?? Infinity;
    for (const job of active) nearest = Math.min(nearest, job.priority);
    const limit = streaming && !required ? nearest + AHEAD : 0;
    while (active.size < PARALLEL && pending.length && pending[0].priority <= limit) {
      const job = pending.shift();
      active.add(job);
      download(job.slot, job.ranges).then(job.resolve, job.reject).finally(() => { active.delete(job); pump(); });
    }
  }

  // 两个边界之间所需的模型完全相同。常态游动只做区间判断，不逐帧排序或创建 Promise。
  let min = Infinity, max = -Infinity;
  let waiting = [];
  function at(distance) {
    if (distance >= min && distance < max) {
      if (waiting.length && waiting.every((job) => job.complete)) waiting = [];
      return waiting;
    }
    min = -Infinity;
    max = Infinity;
    waiting = [];
    for (const job of jobs) {
      if (job.complete) continue;
      job.priority = Infinity;
      for (const [start, end] of job.ranges) {
        if (start > distance) max = Math.min(max, start);
        else min = Math.max(min, start);
        if (end > distance) max = Math.min(max, end);
        else min = Math.max(min, end);
        const delta = distance < start ? start - distance : distance >= end ? distance - end + 1 : 0;
        job.priority = Math.min(job.priority, delta);
      }
      if (job.priority === 0) waiting.push(job);
    }
    pending.sort((a, b) => a.priority - b.priority);
    pump();
    return waiting;
  }

  // 只读队列。下一段的两件地标可先下载字节，不提前解码、编译或触发就绪。
  function nextLandmarks() {
    if (streaming) return [];
    const first = pending.find((job) => job.priority > 0);
    if (!first || !Number.isFinite(first.priority)) return [];
    const landmarks = new Set([...sections.map((s) => s.marker), ...zones.map((z) => z.prop)]);
    return pending.filter(({ slot, priority }) =>
      priority > 0 && priority <= first.priority + AHEAD && landmarks.has(slot)
    ).slice(0, NEXT_LANDMARKS).map((job) => job.slot);
  }

  return { at, done, nextLandmarks, stream() { streaming = true; pump(); } };
}
