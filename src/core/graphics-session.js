// 同一标签页在进场时意外重载，先保留静态海景，让访客自己决定是否再启动显卡。
// 正常刷新、切换画质和离开页面都会清除标记。只保留时间戳，不记录设备信息。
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
