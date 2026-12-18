// 切换要重建画布、场景和模型，只在本标签页恢复一次进度。
import { QUALITY_KEY } from '../core/quality.js';
import { bindDisclosure, el } from './dom.js';
import { requireTap } from '../core/tap.js';

export const DISTANCE_KEY = 'ocean-quality-distance';
const NOTICE_MS = 10000;
const LABELS = { auto: '自动', low: '流畅', high: '高清' };

// 切换画质或显卡无法恢复时才走这里。禁止会话存储时用当前历史项兜底。
export function restartAt(distance, url = new URL(location.href)) {
  let state = history.state;
  try { sessionStorage.setItem(DISTANCE_KEY, String(distance)); }
  catch { state = { ...state, [DISTANCE_KEY]: distance }; }
  // 带 #/ 路由时重访同一地址只会跳到锚点，必须显式刷新才能创建新画布。
  if (state !== history.state || url.href !== location.href) history.replaceState(state, '', url.href);
  location.reload();
}

export function restoreDistance(travel) {
  if (Number.isFinite(history.state?.[DISTANCE_KEY])) {
    const state = { ...history.state };
    travel.jumpTo(state[DISTANCE_KEY]);
    delete state[DISTANCE_KEY];
    history.replaceState(state, '', location.href);
    return;
  }
  try {
    const saved = sessionStorage.getItem(DISTANCE_KEY);
    sessionStorage.removeItem(DISTANCE_KEY);
    if (saved !== null && Number.isFinite(Number(saved))) travel.jumpTo(Number(saved));
  } catch { /* 禁止存储时从起点进入 */ }
}

function switchTo(value, distance) {
  const url = new URL(location.href);
  // 带参数的链接总是优先；主动改选时才退出该链接的强制档位。
  if (url.searchParams.has('quality')) url.searchParams.delete('quality');
  try {
    if (value === 'auto') localStorage.removeItem(QUALITY_KEY);
    else localStorage.setItem(QUALITY_KEY, value);
  } catch {
    if (value !== 'auto') url.searchParams.set('quality', value);
  }
  restartAt(distance, url);
}

export function showSaferPicture(root, travel) {
  const notice = el('div', 'quality-notice');
  notice.setAttribute('role', 'status');
  const tryHigh = el('button', '', '试试高清');
  requireTap(tryHigh);
  tryHigh.onclick = () => switchTo('high', travel.distance);
  notice.append(el('span', '', '上次没能正常显示，已换成更稳的画面'), tryHigh);
  root.append(notice);
  setTimeout(() => { if (!notice.matches(':focus-within')) notice.remove(); }, NOTICE_MS);
  tryHigh.addEventListener('blur', () => notice.remove());
}

export function createQualityMenu(root, quality, travel) {
  const current = quality.preference;
  // 手机按钮显示实际档位，菜单里仍选中「自动」，不写入手动偏好。
  const label = quality.mobile && current === 'auto' ? quality.tier : current;
  const button = el('button', 'sound-button quality-button', '画质 · ' + (LABELS[label] || '中档'));
  const menu = el('div', 'toc quality-options');
  menu.dataset.uiScroll = '';
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', '画质');
  const close = bindDisclosure(button, menu, 'quality-options');
  for (const [value, label] of Object.entries(LABELS)) {
    const option = el('button', 'quality-option', label);
    option.setAttribute('aria-pressed', String(current === value));
    option.addEventListener('click', () => {
      close();
      if (value !== current) switchTo(value, travel.distance);
    });
    menu.append(option);
  }
  root.append(button, menu);
}
