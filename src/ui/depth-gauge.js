// 深度计：右侧竖条，显示当前深度与各板块位置；悬停刻度展开二级菜单，点击直接游过去
import { TRAVEL_LENGTH } from '../core/env.js';
import { el, treeList } from './dom.js';

const MAX_DEPTH_M = 60; // 终点显示的深度（米）

export function createDepthGauge(root, sections) {
  const gauge = el('nav', 'gauge');
  gauge.setAttribute('aria-label', '深度导航');
  const track = el('div', 'gauge-track');
  const fill = el('div', 'gauge-fill');
  const marker = el('div', 'gauge-marker');
  const readout = el('div', 'gauge-readout', '0 m');
  track.append(fill, marker);

  const stops = sections.map((s) => {
    const stop = el('div', 'gauge-stop');
    stop.style.top = `${(s.distance / TRAVEL_LENGTH) * 100}%`;
    const dot = el('a', 'gauge-dot');
    dot.href = `#/${s.route}`;
    dot.setAttribute('aria-label', s.title);
    const pop = el('div', 'gauge-pop');
    const head = el('a', 'gauge-pop-title', s.title);
    head.href = `#/${s.route}`;
    pop.append(head);
    if (s.children.length) pop.append(treeList(s.children, 2));
    stop.append(dot, pop);
    track.append(stop);
    return { stop, section: s };
  });

  gauge.append(readout, el('div', 'gauge-label', '水面'), track, el('div', 'gauge-label', '深海'));
  root.appendChild(gauge);

  return {
    update(travel) {
      const p = travel.progress;
      fill.style.height = `${p * 100}%`;
      marker.style.top = `${p * 100}%`;
      readout.textContent = `${Math.round(2 + p * (MAX_DEPTH_M - 2))} m`;
      // 当前所在板块高亮：最后一个已经游过的站点
      let active = -1;
      stops.forEach((s, i) => { if (travel.distance >= s.section.distance - 8) active = i; });
      stops.forEach((s, i) => s.stop.classList.toggle('is-active', i === active));
    },
  };
}
