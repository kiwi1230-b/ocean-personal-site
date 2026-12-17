// 首屏：名字、一句话定位、快捷入口按钮；开始游动或打开内容后淡出，回到起点时再出现
import { el } from './dom.js';

const SHOW_WITHIN = 8; // 离起点多远以内显示首屏

export function createHero(root) {
  const hero = el('header', 'hero');
  hero.append(document.querySelector('.reader-home .hero-copy').cloneNode(true));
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
