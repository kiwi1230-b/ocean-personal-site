// 沿途站点：每个一级板块在旅程中对应一个海底物件 + 浮动标签。悬停发光，点击打开内容
import * as THREE from 'three';
import { groundHeight, shared } from '../core/env.js';
import { createMarker } from './markers.js';

const AHEAD = 14; // 物件放在站点距离前方多远（镜头停在站点时正好看到它）
const SIDE_X = 4.2; // 左右交替的横向位置
/** 第 i 个板块的站点物件所在位置 { x, z }（珊瑚礁据此给站点让出空地） */
export function stationSpot(section, i) {
  return { x: (i % 2 ? -1 : 1) * SIDE_X, z: -(section.distance + AHEAD) };
}

const LABEL_RANGE = 70; // 多远以内显示标签
const LABEL_LIFT = 3; // 标签高出物件多少
const LABEL_FADE = 8; // 标签在可见范围边缘多长距离内淡入（越小，远处标签越早变清楚）

export function createStations(sections, labelLayer) {
  const root = new THREE.Group();
  const _v = new THREE.Vector3();

  const items = sections.map((section, i) => {
    const { group, glow } = createMarker(section.marker);
    const { x, z } = stationSpot(section, i);
    group.position.set(x, groundHeight(x, z) - 0.05, z);
    group.scale.setScalar(1.3);
    group.traverse((o) => {
      o.userData.station = i;
      if (o.isMesh) o.castShadow = true;
    });
    root.add(group);

    const label = document.createElement('button');
    label.className = 'station-label';
    label.innerHTML = `<span class="station-title"></span><span class="station-sub"></span>`;
    label.querySelector('.station-title').textContent = section.title;
    label.querySelector('.station-sub').textContent = section.subtitle || '';
    labelLayer.appendChild(label);

    return { section, group, glow, label, hover: 0, baseY: group.position.y, anchor: new THREE.Vector3() };
  });

  let hovered = -1;
  let labelHovered = -1;
  items.forEach((item, i) => {
    item.label.addEventListener('pointerenter', () => { labelHovered = i; });
    item.label.addEventListener('pointerleave', () => { labelHovered = -1; });
  });

  return {
    object: root,
    items,
    get hovered() { return hovered >= 0 ? items[hovered].section : null; },
    onLabelClick(fn) { items.forEach((item) => item.label.addEventListener('click', () => fn(item.section))); },

    update(dt, ctx) {
      // 鼠标指向的物件
      hovered = labelHovered;
      if (hovered < 0 && ctx.pointer.active) {
        const hit = ctx.pointer.raycaster.intersectObject(root, true)[0];
        if (hit && hit.distance < 45) hovered = hit.object.userData.station;
      }
      document.body.classList.toggle('is-hovering', hovered >= 0);

      const t = shared.uTime.value;
      const cam = ctx.camera;
      items.forEach((item, i) => {
        const on = i === hovered ? 1 : 0;
        item.hover += (on - item.hover) * Math.min(1, dt * 6);
        const pulse = 0.5 + 0.5 * Math.sin(t * 4);
        item.glow.forEach((m) => { m.emissiveIntensity = item.hover * (0.6 + pulse * 0.5); });
        item.group.position.y = item.baseY + item.hover * 0.15 * Math.sin(t * 2);

        // 标签：把 3D 位置投影到屏幕
        const dist = item.group.position.z - cam.position.z;
        const visible = dist < -2 && dist > -LABEL_RANGE;
        item.label.classList.toggle('is-visible', visible);
        item.label.classList.toggle('is-hovered', on === 1);
        if (!visible) return;
        _v.copy(item.group.position);
        _v.y += LABEL_LIFT + Math.sin(t * 1.2 + i) * 0.15;
        _v.project(cam);
        const sx = (_v.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-_v.y * 0.5 + 0.5) * window.innerHeight;
        const fade = Math.min(1, (LABEL_RANGE + dist) / LABEL_FADE);
        item.label.style.transform = `translate(-50%, -100%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
        item.label.style.opacity = fade.toFixed(2);
      });
    },
  };
}
