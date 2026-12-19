// 普通启动只写关键节点，绝不逐帧写入。各档测试分开保存，不覆盖发生故障的那次启动。
import { EFFECTS, HISTORY_MS } from './graphics-safety.js';

export const BUILD = typeof __OCEAN_BUILD__ === 'string' ? __OCEAN_BUILD__ : '本地开发';
const KEY = 'ocean-startup';
const OPEN = ['starting', 'hidden']; // 尚未得出结论的启动
const STABLE_MS = 10000;
const LOG_LIMIT = 3;
const LOG_LENGTH = 240;

function storageKey(trial) {
  return trial ? KEY + '-test-' + trial : KEY;
}

export function readTrace(trial) {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(trial)));
    if (data && Number.isFinite(data.start) && Array.isArray(data.steps) && Array.isArray(data.logs)
      && data.steps.every(item => Array.isArray(item) && typeof item[0] === 'string' && Number.isFinite(item[1]))
      && (!data.ratio || Number.isFinite(data.ratio)) && Date.now() - data.start < HISTORY_MS) return data;
  } catch { /* 损坏的记录或浏览器禁用存储 */ }
  return null;
}

export let startup;
export function rememberStatic(previous, policy) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...previous, policy, status: 'static' }));
  } catch { /* 静态页在禁用存储时仍然可用 */ }
}

export function beginTrace(trial, session) {
  startup = createTrace(trial, session);
  startup.mark('创建渲染器');
  return startup;
}

export function createTrace(trial, session = {}) {
  const data = { version: BUILD, start: Date.now(), steps: [], losses: 0, errors: 0, logs: [] };
  const { plan, release, concurrent } = session;
  if (plan) Object.assign(data, { source: plan.source, policy: plan.policy, status: 'starting', misses: plan.misses });
  const key = storageKey(trial);
  const known = new WeakSet();
  let renderer, size, lastCount = 0, swimming, stable = false;
  let frames = 0, written = false;
  const elapsed = () => Date.now() - data.start;
  const visible = () => globalThis.document?.visibilityState !== 'hidden';
  function save() {
    if (concurrent) return;
    try {
      // 旧页面离开或延迟收到画布中断时，不得覆盖另一个标签页更新的启动记录。
      if (written && readTrace(trial)?.start !== data.start) return;
      localStorage.setItem(key, JSON.stringify(data));
      written = true;
    } catch { /* 仍可在当前页复制 */ }
  }
  function profile(q) {
    const effects = { msaa: q.msaa !== false, shadows: q.shadows, dof: q.dof, bloom: q.bloom };
    Object.assign(data, { tier: q.tier, level: q.level, off: q.off, effects, mobile: !!q.mobile });
  }
  // 动态模块仍在下载时，正式画布也可能已被浏览器回收。同一个监听函数不会重复注册。
  function lost() {
    data.losses++;
    data.lostAt = elapsed();
    // 访客正看着时启动途中画布中断，即使随后关掉页面也算这次失败。后台被系统回收画布不算。
    if (plan && !stable && visible()) data.failed = true;
    swimming = null;
    lastCount = 0;
    save();
  }
  function watch(canvas) { canvas.addEventListener('webglcontextlost', lost); }
  if (session.initial) profile(session.initial);
  function finish() {
    if (!OPEN.includes(data.status)) return;
    data.status = data.failed ? 'failed' : 'ok';
    if (!data.failed) {
      data.misses = 0;
      if (stable && data.source === 'manual' && data.level <= data.policy?.level) data.policy = null;
    }
    save();
    release?.();
  }
  if (plan) {
    window.addEventListener('pagehide', finish, { once: true });
    // 启动途中切到后台，系统或微信可能直接回收页面而不发 pagehide。这种结束不能算作显卡出事。
    globalThis.document?.addEventListener?.('visibilitychange', () => {
      if (!OPEN.includes(data.status)) return;
      data.status = visible() ? 'starting' : 'hidden';
      save();
    });
  }
  function mark(step) {
    if (data.steps.some(([name]) => name === step)) return;
    data.steps.push([step, elapsed()]);
    if (size) Object.assign(data, size());
    if (stable && OPEN.includes(data.status)) finish();
    else save();
  }
  // 只包住首次真正分配或绘制。调用返回后立刻撤销归因，后面的普通中断按整档处理。
  function effect(key, draw) {
    data.active = key;
    const name = '启用' + EFFECTS[key];
    if (data.steps.some(([step]) => step === name)) save();
    else mark(name);
    const result = draw();
    delete data.active;
    save();
    return result;
  }
  // 只检查已经完成链接的新程序。成功时不读取任何日志，不打开 Three 的同步调试开关。
  function inspect(programs) {
    if (!renderer) return;
    const gl = renderer.getContext();
    for (const p of programs) {
      if (!p.program || known.has(p) || !p.isReady?.()) continue;
      known.add(p);
      if (gl.getProgramParameter(p.program, gl.LINK_STATUS) !== false || gl.isContextLost()) continue;
      data.errors++;
      if (data.logs.length < LOG_LIMIT) {
        const log = [p.vertexShader, p.fragmentShader].filter(Boolean)
          .map(shader => gl.getShaderInfoLog(shader)).filter(Boolean).join(' ') || gl.getProgramInfoLog(p.program);
        data.logs.push((log || '链接失败').replace(/\s+/g, ' ').trim().slice(0, LOG_LENGTH));
        data.errorAt = elapsed();
      }
      if (data.errors <= LOG_LIMIT) save();
    }
  }
  return {
    data, mark, inspect, effect, profile, watch,
    firstRender(key, pass, active) {
      if (!pass) return;
      const render = pass.render;
      pass.render = function (...args) {
        if (active && !active()) return render.apply(this, args);
        this.render = render;
        return effect(key, () => render.apply(this, args));
      };
    },
    get frames() { return frames; },
    currentSize: () => size?.(),
    attach(target, quality) {
      renderer = target;
      const gl = renderer.getContext();
      data.tier = quality.tier;
      // 待机时没有实际绘制，切回前台后重新计算连续的十秒。
      globalThis.document?.addEventListener?.('visibilitychange', () => { if (!stable) swimming = null; });
      size = () => ({ ratio: renderer.getPixelRatio(), width: gl.drawingBufferWidth, height: gl.drawingBufferHeight });
      watch(renderer.domElement);
    },
    drawn(ready) {
      const programs = renderer.info.programs;
      if (lastCount !== programs.length) {
        inspect(programs);
        lastCount = programs.length;
      }
      if (frames++ === 0) mark('画出第一帧');
      if (stable || !ready) return;
      if (!swimming) {
        swimming = { at: elapsed(), frames };
        mark('开始游动');
      } else if (elapsed() - swimming.at >= STABLE_MS) {
        stable = true;
        if (trial) data.fps = Math.round((frames - swimming.frames) * 10000 / (elapsed() - swimming.at)) / 10;
        mark('稳定 10 秒');
      }
    },
  };
}
