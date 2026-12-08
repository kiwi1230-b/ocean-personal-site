// 结尾：游到旅程终点时浮现的一句话和按钮（内容来自 content/site.json 的 ending）；离开终点或打开内容面板时隐藏
import { world } from '../core/zones.js';
import { el } from './dom.js';

const SHOW_WITHIN = 5; // 离终点多远以内显示

export function createEnding(root, ending, { onSurface }) {
  if (!ending) return { update() {} };
  const box = el('footer', 'ending is-hidden');
  if (ending.title) box.append(el('h2', 'ending-title', ending.title));
  if (ending.text) box.append(el('p', 'ending-text', ending.text));
  const actions = el('div', 'hero-actions');
  (ending.actions || []).forEach((a) => {
    // route 为空表示"回到水面"：回到旅程起点
    const btn = el('a', a.route ? 'hero-btn' : 'hero-btn is-primary', a.label);
    btn.href = a.route ? `#/${a.route}` : '#/';
    if (!a.route) btn.addEventListener('click', (e) => { e.preventDefault(); onSurface(); });
    actions.append(btn);
  });
  box.append(actions);
  root.appendChild(box);

  return {
    update(travel, panelOpen) {
      box.classList.toggle('is-hidden', panelOpen || travel.distance < world.length - SHOW_WITHIN);
    },
  };
}
