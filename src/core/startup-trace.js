// 普通启动只写关键节点，绝不逐帧写入。各档测试分开保存，不覆盖发生故障的那次启动。
export const BUILD = typeof __OCEAN_BUILD__ === 'string' ? __OCEAN_BUILD__ : '本地开发';
const KEY = 'ocean-startup';
const STABLE_MS = 10000;
const LOG_LIMIT = 3;
const LOG_LENGTH = 240;
const EXPIRES = 30 * 86400000;

function storageKey(trial) {
  return trial ? KEY + '-test-' + trial : KEY;
}

export function readTrace(trial) {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(trial)));
    if (data && Number.isFinite(data.start) && Array.isArray(data.steps) && Array.isArray(data.logs)
      && data.steps.every(item => Array.isArray(item) && typeof item[0] === 'string' && Number.isFinite(item[1]))
      && (!data.ratio || Number.isFinite(data.ratio)) && Date.now() - data.start < EXPIRES) return data;
  } catch { /* 损坏的记录或浏览器禁用存储 */ }
  return null;
}

export let startup;
export function beginTrace(trial) {
  startup = createTrace(trial);
  startup.mark('创建渲染器');
  return startup;
}

export function createTrace(trial) {
  const data = { version: BUILD, start: Date.now(), steps: [], losses: 0, errors: 0, logs: [] };
  const key = storageKey(trial);
  const known = new WeakSet();
  let renderer, size, lastCount = 0, swimming, stable = false;
  let frames = 0;
  const elapsed = () => Date.now() - data.start;
  function save() {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* 仍可在当前页复制 */ }
  }
  function mark(step) {
    if (data.steps.some(([name]) => name === step)) return;
    data.steps.push([step, elapsed()]);
    if (size) Object.assign(data, size());
    save();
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
    data, mark, inspect,
    get frames() { return frames; },
    currentSize: () => size?.(),
    attach(target, quality) {
      renderer = target;
      const gl = renderer.getContext();
      data.tier = quality.tier;
      // 待机时没有实际绘制，切回前台后重新计算连续的十秒。
      globalThis.document?.addEventListener?.('visibilitychange', () => { if (!stable) swimming = null; });
      size = () => ({ ratio: renderer.getPixelRatio(), width: gl.drawingBufferWidth, height: gl.drawingBufferHeight });
      renderer.domElement.addEventListener('webglcontextlost', () => {
        data.losses++;
        data.lostAt = elapsed();
        swimming = null;
        lastCount = 0;
        save();
      });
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
