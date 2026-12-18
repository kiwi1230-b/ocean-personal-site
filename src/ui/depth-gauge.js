// 深度计：右侧竖条，只管两件事——显示现在游到哪了、点刻度直接游到那个板块；点顶部的「水面」回到起点。
// 当前板块的名字一直显示，其余板块指上去才显示；完整的多级目录只在右上角「目录」里（ui/toc.js），这里不重复
import { world } from '../core/zones.js';
import { requireTap } from '../core/tap.js';
import { el } from './dom.js';

const MAX_DEPTH_M = 60; // 终点显示的深度（米）

export function depthLabel(progress) {
  return Math.round(2 + progress * (MAX_DEPTH_M - 2)) + ' m';
}

/** @param onSurface 点击顶部「水面」时调用（回到旅程起点） */
export function createDepthGauge(root, sections, { onSurface } = {}) {
  const gauge = el('nav', 'gauge');
  gauge.setAttribute('aria-label', '深度导航');
  const track = el('div', 'gauge-track');
  const fill = el('div', 'gauge-fill');
  const marker = el('div', 'gauge-marker');
  const readout = el('div', 'gauge-readout', '0 m');
  track.append(fill, marker);

  const stops = sections.map((s) => {
    const stop = el('div', s.empty ? 'gauge-stop is-empty' : 'gauge-stop');
    stop.style.top = `${(s.distance / world.length) * 100}%`;
    if (s.empty) {
      // 空站点（还没填内容的板块）：只留一个点
      const blank = el('span', 'gauge-blank');
      blank.append(el('span', 'gauge-dot'));
      stop.append(blank);
    } else {
      const link = el('a', 'gauge-link');
      link.href = `#/${s.route}`;
      link.setAttribute('aria-label', s.title);
      link.append(el('span', 'gauge-name', s.title), el('span', 'gauge-dot'));
      stop.append(link);
    }
    track.append(stop);
    return { stop, section: s };
  });

  const surface = el('button', 'gauge-label gauge-surface', '水面');
  surface.setAttribute('aria-label', '回到水面');
  surface.title = '回到水面';
  requireTap(surface);
  surface.addEventListener('click', () => onSurface?.());
  gauge.append(readout, surface, track, el('div', 'gauge-label', '深海'));
  root.appendChild(gauge);
  let lastDepth, lastProgress, lastActive = -1;

  return {
    update(travel) {
      const p = travel.progress;
      if (p === lastProgress) return;
      lastProgress = p;
      fill.style.height = `${p * 100}%`;
      marker.style.top = `${p * 100}%`;
      const depth = depthLabel(p);
      if (depth !== lastDepth) {
        readout.textContent = depth;
        lastDepth = depth;
      }
      // 当前所在板块高亮：最后一个已经游过的站点
      let active = -1;
      stops.forEach((s, i) => { if (travel.distance >= s.section.distance - 8) active = i; });
      if (active !== lastActive) {
        stops[lastActive]?.stop.classList.remove('is-active');
        stops[active]?.stop.classList.add('is-active');
        lastActive = active;
      }
    },
  };
}
