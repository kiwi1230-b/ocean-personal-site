// 结尾：游到旅程终点时浮现的一句话和按钮（内容来自 content/site.json 的 ending）；离开终点或打开内容面板时隐藏。
// 有珍珠时多一行：没集齐显示还差几颗，集齐了显示彩蛋 ending.secret
import { world } from '../core/zones.js';
import { requireTap } from '../core/tap.js';
import { el } from './dom.js';

const SHOW_WITHIN = 5; // 离终点多远以内显示

/** @param pearlCount 珍珠总数；progress 见 core/progress.js */
export function createEnding(root, ending, { onSurface, progress, pearlCount = 0 }) {
  if (!ending) return { update() {} };
  const box = el('footer', 'ending is-hidden');
  box.inert = true;
  if (ending.title) box.append(el('h2', 'ending-title', ending.title));
  if (ending.text) box.append(el('p', 'ending-text', ending.text));
  const actions = el('div', 'hero-actions');
  (ending.actions || []).forEach((a) => {
    if (a.url) {
      const btn = el('a', 'hero-btn', a.label);
      btn.href = a.url;
      btn.target = '_blank';
      btn.rel = 'noopener';
      actions.append(btn);
      return;
    }
    // route 为空表示"回到水面"：回到旅程起点
    const btn = el('a', a.route ? 'hero-btn' : 'hero-btn is-primary', a.label);
    btn.href = a.route ? `#/${a.route}` : '#/';
    if (!a.route) {
      requireTap(btn);
      btn.addEventListener('click', (e) => { e.preventDefault(); onSurface(); });
    }
    actions.append(btn);
  });
  const pearls = el('p', 'ending-pearls');
  const renderPearls = () => {
    const left = pearlCount - progress.count('pearls');
    pearls.hidden = !pearlCount;
    pearls.classList.toggle('is-complete', left <= 0);
    pearls.textContent = left > 0 ? `还有 ${left} 颗珍珠藏在路上` : ending.secret || '你找齐了所有珍珠';
  };
  progress.onChange(renderPearls);
  renderPearls();
  box.append(pearls, actions);
  root.appendChild(box);

  return {
    update(travel, panelOpen) {
      const hidden = panelOpen || travel.distance < world.length - SHOW_WITHIN;
      if (box.inert !== hidden) box.inert = hidden;
      box.classList.toggle('is-hidden', hidden);
    },
  };
}
