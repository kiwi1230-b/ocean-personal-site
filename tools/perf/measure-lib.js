// 性能测量（只在 ?debug 页面里用，开发工具，不打包进网站）：
// 显卡每帧耗时（EXT_disjoint_timer_query_webgl2）、每帧绘制次数与三角形、网站每帧主线程耗时
// 用法：const m = await import('/tools/perf/measure-lib.js'); await m.ready(); m.install(); await m.run([60, 110], { pr: 1 })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (a, p = 0.5) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2) : null; };

export async function ready() {
  for (let i = 0; i < 120 && !window.__ocean; i++) await sleep(250);
  const { scene } = window.__ocean;
  const holders = []; scene.traverse((x) => { if (x.parts && 'isModel' in x) holders.push(x); });
  let lastN = -1, stable = 0;
  for (let i = 0; i < 80 && stable < 6; i++) { const n = holders.filter((v) => v.isModel).length; stable = n === lastN ? stable + 1 : 0; lastN = n; await sleep(500); }
  return { models: lastN, holders: holders.length };
}

let st = null;
export function install() {
  if (st) return st;
  const o = window.__ocean, R = o.renderer, gl = R.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  st = { gpu: [], cpu: [], rec: false, active: null, pending: [], inRender: 0 };
  const orig = R.render;
  R.render = function (s, c) {
    if (!st.active && ext) {
      st.active = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, st.active);
      setTimeout(() => { gl.endQuery(ext.TIME_ELAPSED_EXT); st.pending.push(st.active); st.active = null; }, 0);
    }
    return orig.call(this, s, c);
  };
  setInterval(() => {
    while (st.pending.length) {
      const q = st.pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const bad = gl.getParameter(ext.GPU_DISJOINT_EXT);
      const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      if (!bad && st.rec) st.gpu.push(ms);
      gl.deleteQuery(q); st.pending.shift();
    }
  }, 20);
  // 主线程：包住 requestAnimationFrame，量网站每帧回调用了多久
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => { const s = performance.now(); cb(t); if (st.rec && !cb.__mine) st.cpu.push(performance.now() - s); });
  R.info.autoReset = false;
  return st;
}

export async function sample(ms = 2500) {
  const R = window.__ocean.renderer;
  st.gpu = []; st.cpu = []; st.rec = true;
  const calls = [], tris = [], gaps = [];
  const t0 = performance.now();
  let last = t0;
  while (performance.now() - t0 < ms) {
    await new Promise((r) => { const f = () => r(); f.__mine = true; requestAnimationFrame(f); });
    const now = performance.now(); gaps.push(now - last); last = now;
    calls.push(R.info.render.calls); tris.push(R.info.render.triangles); R.info.reset();
  }
  st.rec = false;
  await sleep(300);
  return { pr: R.getPixelRatio(), gpu: med(st.gpu), p90: med(st.gpu, 0.9), cpu: med(st.cpu), frame: med(gaps.slice(2)), calls: med(calls.slice(2)), triK: Math.round(med(tris.slice(2)) / 1000) };
}

export async function at(d, { pr, ms = 2500, settle = 2000 } = {}) {
  const o = window.__ocean;
  if (pr) o.renderer.setPixelRatio(pr);
  o.travel.jumpTo(d);
  await sleep(settle);
  return { d: Math.round(o.travel.distance), ...(await sample(ms)) };
}

export async function run(ds = [60, 110, 160, 210, 260, 310], opts = { pr: 1 }) {
  const rows = [];
  for (const d of ds) rows.push(await at(d, opts));
  return rows;
}

export const fmt = (rows) => rows.map((r) => `d${r.d} pr${r.pr} gpu ${r.gpu}ms p90 ${r.p90} cpu ${r.cpu} frame ${r.frame} calls ${r.calls} tri ${r.triK}k`).join('\n');
