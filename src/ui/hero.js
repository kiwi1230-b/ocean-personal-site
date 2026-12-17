// 首屏：名字、一句话定位、快捷入口按钮；开始游动或打开内容后淡出，回到起点时再出现
import { el } from './dom.js';

const SHOW_WITHIN = 8; // 离起点多远以内显示首屏

export function createHero(root, site, { onDive }) {
  const hero = el('header', 'hero');
  hero.append(el('h1', 'hero-name', site.name || ''));
  const identity = [site.owner, site.role].filter(Boolean).join('　·　');
  if (identity) hero.append(el('p', 'hero-identity', identity));
  if (site.tagline) hero.append(el('p', 'hero-tagline', site.tagline));

  const actions = el('div', 'hero-actions');
  (site.actions || []).forEach((a) => {
    // 带 url 的是外链（比如作品集）：新窗口打开，不走站内路由
    if (a.url) {
      const btn = el('a', 'hero-btn', a.label);
      btn.href = a.url;
      btn.target = '_blank';
      btn.rel = 'noopener';
      actions.append(btn);
      return;
    }
    // route 为空表示"开始潜水"：游到第一个站点
    const btn = el('a', a.route ? 'hero-btn' : 'hero-btn is-primary', a.label);
    btn.href = a.route ? `#/${a.route}` : '#/';
    if (!a.route) btn.addEventListener('click', (e) => { e.preventDefault(); onDive(); });
    actions.append(btn);
  });
  // 触屏设备没有滚轮，提示改为滑动
  const touch = matchMedia('(pointer: coarse)').matches;
  const hint = touch ? site.hintTouch || '向上滑动，向下潜 ↑' : site.hint || '滚动滚轮，向前游';
  hero.append(actions, el('div', 'hero-scroll', hint));
  root.appendChild(hero);

  return {
    update(travel, panelOpen) {
      const hidden = panelOpen || travel.distance > SHOW_WITHIN;
      if (hero.inert !== hidden) hero.inert = hidden;
      hero.classList.toggle('is-hidden', hidden);
      document.body.classList.toggle('hero-on', !hidden); // 首屏显示时隐藏站点标签，避免重叠
    },
  };
}
