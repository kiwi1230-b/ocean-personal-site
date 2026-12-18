// 只在同一标签页重载时接续潜水，不改地址，不把深度带给新访客或分享链接。
const KEY = 'ocean-dive-distance';
const SAMPLE_MS = 250;
const HISTORY_MS = 1500;
export const SURFACE_RANGE = 8;

const storageKey = () => KEY + ':' + location.pathname;
const inSea = () => !location.hash || location.hash === '#/';

export function resumeDistance() {
  if (!inSea()) return null;
  const nav = performance.getEntriesByType?.('navigation')?.[0]?.type;
  let distance = history.state?.[KEY];
  if (nav === 'reload' || document.wasDiscarded) {
    try {
      const recent = sessionStorage.getItem(storageKey());
      if (recent !== null) distance = Number(recent);
    } catch { /* 会话存储受限时使用当前历史项 */ }
  }
  return Number.isFinite(distance) && distance > SURFACE_RANGE ? distance : null;
}

export function trackDive(travel, canvas) {
  const key = storageKey();
  let saved, recorded, nextSample = 0, nextHistory = 0;

  function save(now, force = false) {
    let distance = travel.distance > SURFACE_RANGE ? travel.distance : 0;
    if (!force && distance && now < nextSample) return;
    if (!force && Math.abs(distance - saved) < 0.1) distance = saved;
    if (!force && distance === saved && distance === recorded) return;
    nextSample = now + SAMPLE_MS;
    if (!inSea()) return;
    if (force || distance !== saved) {
      saved = distance;
      try {
        if (distance) sessionStorage.setItem(key, String(distance));
        else sessionStorage.removeItem(key);
      } catch { /* 禁止存储时仍能用历史项 */ }
    }
    // 正常刷新、切后台和显卡中断时精确记下位置。平时限制历史写入频率。
    if (!force && distance && now < nextHistory) return;
    nextHistory = distance ? now + HISTORY_MS : 0;
    recorded = distance;
    if ((history.state?.[KEY] ?? 0) === distance) return;
    try {
      const state = { ...history.state };
      if (distance) state[KEY] = distance;
      else delete state[KEY];
      history.replaceState(state, '');
    } catch { /* 浏览器限制历史写入时沿用会话记录 */ }
  }
  const flush = () => save(performance.now(), true);
  window.addEventListener('hashchange', flush);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  canvas.addEventListener('webglcontextlost', flush);
  flush();
  return save;
}
