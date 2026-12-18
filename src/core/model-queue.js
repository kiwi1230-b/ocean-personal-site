// 按游览路线而非文件名排队。先保证初始视野，再在游动中预取；瞬移时未发出的请求重新排序。
const PARALLEL = 4;
const AHEAD = 26; // 当前站点能看清的范围。再远一段的模型按距离继续预取。
const BEHIND = 10;
const MARKER_AHEAD = 58; // 站点物件比普通鱼群更早预取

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
    const job = { slot, ranges: spans.get(slot) || [], needed: false };
    job.ready = new Promise((resolve, reject) => {
      job.resolve = () => { job.complete = true; resolve(); };
      job.reject = reject;
    });
    return job;
  });
  const pending = jobs.slice();
  let active = 0, streaming = false;
  const done = Promise.allSettled(jobs.map((job) => job.ready));

  function pump() {
    // 跳转后优先完成眼前的文件，避免最后一艘沉船和后两个海域抢带宽。
    const required = waiting.some((job) => !job.complete);
    while (active < PARALLEL && pending.length && (pending[0].needed || (streaming && !required))) {
      const job = pending.shift();
      active++;
      download(job.slot).then(job.resolve, job.reject).finally(() => { active--; pump(); });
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
      job.needed = job.priority === 0;
      if (job.needed) waiting.push(job);
    }
    pending.sort((a, b) => a.priority - b.priority);
    pump();
    return waiting;
  }

  return { at, done, stream() { streaming = true; pump(); } };
}
