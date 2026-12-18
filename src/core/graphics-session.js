import { BUILD, beginTrace, readTrace, rememberStatic } from './startup-trace.js';
import { reserveLaunch, safetyPlan } from './graphics-safety.js';
import { detectQuality, prepareQuality, qualityChoice, QUALITY_KEY } from './quality.js';

// localStorage 不可用或只有旧版记录时，保留原来的同标签页短时重载保护。
const KEY = 'ocean-graphics-start';
const EXPIRES = 120000;
const STABLE = 5000;
let token;

export function clearGraphicsStart() {
  if (!token) return;
  try {
    if (sessionStorage.getItem(KEY) === token) sessionStorage.removeItem(KEY);
  } catch { /* 隐私模式 */ }
  token = null;
}

export function beginGraphics(resumingStory = false) {
  try {
    const now = Date.now();
    const saved = sessionStorage.getItem(KEY);
    const age = now - Number(saved);
    const reloaded = performance.getEntriesByType('navigation')[0]?.type === 'reload' || document.wasDiscarded;
    if (!resumingStory && reloaded && saved && age >= 0 && age < EXPIRES) {
      sessionStorage.removeItem(KEY);
      return false;
    }
    token = String(now);
    sessionStorage.setItem(KEY, token);
    window.addEventListener('pagehide', clearGraphicsStart, { once: true });
  } catch { /* 存储受限不影响首次潜水 */ }
  return true;
}

export function graphicsReady() {
  setTimeout(clearGraphicsStart, STABLE);
}

export async function planLaunch(trial, recovering) {
  const params = trial?.params || new URLSearchParams(location.search);
  if (trial) {
    const quality = prepareQuality(params);
    beginTrace(trial.id, { initial: quality });
    return quality;
  }
  const reservation = await reserveLaunch().catch(() => ({}));
  const previous = readTrace();
  const retry = params.has('retry3d');
  if (retry) {
    const url = new URL(location.href);
    url.searchParams.delete('retry3d');
    history.replaceState(history.state, '', url.href);
  }
  const plan = safetyPlan(previous, qualityChoice(params), BUILD, { retry, concurrent: reservation.concurrent });
  if (plan.forget) {
    try { localStorage.removeItem(QUALITY_KEY); } catch { /* 本次仍回到自动档 */ }
  }
  if (plan.static) {
    if (!reservation.concurrent && previous.status !== 'static') rememberStatic(previous, plan.policy);
    reservation.release?.();
    return null;
  }
  if (!beginGraphics(recovering || retry || plan.forced || previous?.status)) {
    reservation.release?.();
    return false;
  }
  // 连用于自动选档的 WebGL2 探测也可能触发驱动故障。先按不访问显卡的配置登记，再校正。
  const initial = detectQuality(params, plan, '');
  const trace = beginTrace(null, { ...reservation, plan, initial });
  const quality = prepareQuality(params, plan);
  trace.profile(quality);
  if (initial.tier !== quality.tier) trace.mark('确认绘制档位');
  return quality;
}
