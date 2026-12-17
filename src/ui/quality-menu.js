// 切换要重建画布、场景和模型，只在本标签页恢复一次进度。
import { QUALITY_KEY } from '../core/quality.js';
import { el } from './dom.js';

const DISTANCE_KEY = 'ocean-quality-distance';
const LABELS = { auto: '自动', low: '流畅', high: '高清' };

export function restoreDistance(travel) {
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
  try { sessionStorage.setItem(DISTANCE_KEY, String(distance)); } catch { /* 存储受限 */ }
  // 带 #/ 路由时重访同一地址只会跳到锚点，必须显式刷新才能创建新画布。
  if (url.href !== location.href) history.replaceState(history.state, '', url.href);
  location.reload();
}

export function createQualityMenu(root, quality, travel) {
  const current = quality.preference;
  const button = el('button', 'sound-button quality-button', '画质 · ' + (LABELS[current] || '中档'));
  const menu = el('div', 'toc quality-options');
  menu.id = 'quality-options';
  menu.dataset.uiScroll = '';
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', '画质');
  button.setAttribute('aria-controls', menu.id);
  const setOpen = (open) => {
    menu.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
  };
  setOpen(false);
  for (const [value, label] of Object.entries(LABELS)) {
    const option = el('button', 'quality-option', label);
    option.setAttribute('aria-pressed', String(current === value));
    option.addEventListener('click', () => {
      setOpen(false);
      if (value === current) button.focus();
      else switchTo(value, travel.distance);
    });
    menu.append(option);
  }
  root.append(button, menu);
  button.addEventListener('click', () => setOpen(!menu.classList.contains('is-open')));
  const dismiss = (e) => {
    if (!menu.contains(e.target) && e.target !== button) setOpen(false);
  };
  window.addEventListener('pointerdown', dismiss);
  window.addEventListener('focusin', dismiss);
  // 避免键盘确认画质时同时触发到站导航或向前游。
  for (const node of [button, menu]) node.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.classList.contains('is-open')) {
      setOpen(false);
      button.focus();
    }
  });
}
