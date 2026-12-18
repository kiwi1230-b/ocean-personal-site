// 沿途站点：每个一级板块在旅程中对应一个海底物件。物件一直缓慢"呼吸"发光（亮起、渐隐），提示可以点击；
// 游到站点附近（到站）或鼠标指上去时更亮，并在上方浮现无边框的标题文字；点击物件或标题打开对应内容
import * as THREE from 'three';
import { groundHeight, shared } from '../core/env.js';
import { zoneValue } from '../core/zones.js';
import { CINE } from '../core/look.js';
import { projectLens } from '../core/lens.js';
import { createMarker } from './markers.js';

const AHEAD = 14; // 物件放在站点距离前方多远（镜头停在站点时正好看到它）
const SIDE_X = 4.2; // 左右交替的横向位置
const SCALE = 1.3; // 物件大小
const { lerp } = THREE.MathUtils;
/** 第 i 个板块的站点物件所在位置 { x, z }（珊瑚礁据此给站点让出空地） */
/** k：电影感程度（默认取物件所在区域的）；0 就是原来明亮画面里的位置 */
export function stationSpot(section, i, k = stationFit(section).k) {
  const { ahead } = stationFit(section);
  return { x: (i % 2 ? -1 : 1) * lerp(SIDE_X, CINE.stationSide, k), z: -(section.distance + lerp(AHEAD, ahead, k)) };
}

// 电影感画面（core/look.js）里物件离停靠位置更近、更靠中间、更大；k 是所在区域的电影感程度（?look=classic 时为 0）
function stationFit(section) {
  return { k: zoneValue(section.distance, 'cine'), ahead: CINE.stationAhead, scale: CINE.stationScale, ...CINE.stationFit[section.marker] };
}

const ARRIVE_RANGE = 9; // 离站点停靠位置多近算"到站"（标题自动浮现、物件亮起）
const ARRIVE_GLOW = 1.4; // 到站时的发光强度
const OPEN_DIM = 0.3; // 内容面板打开、镜头凑近时，发光和光晕降到原来的多少（离得近，太亮会糊成一片白）
const HINT_TEXT = '点击查看'; // 到站时标题下方的提示
const LABEL_RANGE = 70; // 多远以内计算标题位置
const LABEL_LIFT = 3; // 标题高出物件多少
// —— 呼吸发光 ——
const BREATH_SPEED = 1.3; // 一亮一暗的快慢
const BREATH_GLOW = [0.2, 1.2]; // 物件自发光强度：最暗 ~ 最亮
const HOVER_GLOW = 1.6; // 鼠标指向时的发光强度
const HALO_SIZE = 4.2; // 物件周围光晕的大小
const PICK_DISTANCE = 45;
const HALO_OPACITY = [0.1, 0.5]; // 光晕透明度：最暗 ~ 最亮（指向时再加亮）
const HALO_COLOR = '#8fe6f0';
// —— 试验画面（core/look.js）用：前方最近的站点被一圈阳光照亮，景深对准它 ——
const SPOT_BEHIND = 5; // 游过站点多远之后，才把"前方最近的站点"换成下一个
const SPOT_FADE = 0.7; // 换到下一个站点时，那圈光亮起来的快慢

// 光晕贴图：用代码画一张中心亮、边缘透明的圆形渐变
export function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** @param onOpen 点击到站标题时调用 onOpen(section) */
export function createStations(sections, labelLayer, onOpen) {
  // 和 ui.css 的固定站点卡条件一致，手机不必每帧重算和写入物件的屏幕坐标。
  const fixedCard = matchMedia('(max-width: 720px), (pointer: coarse)');
  const root = new THREE.Group();
  const _v = new THREE.Vector3();

  const halo = haloTexture();
  const items = sections.map((section, i) => {
    const { group, glow, faceCenter } = createMarker(section.marker);
    // 漂流瓶这类横躺的物件：瓶口朝左摆，正对右侧站点旁边的路中间；放在左侧时转半圈，瓶口也朝向路中间
    if (faceCenter && stationSpot(section, i).x < 0) {
      group.userData.yaw = Math.PI; // markers.js 换上 3D 模型时保留这个朝向
      group.rotation.y += Math.PI;
    }
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: HALO_COLOR, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    sprite.position.y = 0.9;
    sprite.scale.setScalar(HALO_SIZE);
    sprite.userData.noAO = true;
    group.add(sprite); // 光晕也参与鼠标检测，让物件更容易指中
    const fit = stationFit(section);
    // 位置和大小随电影感程度变化（上浮时回到原来的位置和大小），见 place()
    const place = (k) => {
      const { x, z } = stationSpot(section, i, k);
      group.position.set(x, groundHeight(x, z) - 0.05, z);
      group.scale.setScalar(lerp(SCALE, fit.scale, k));
    };
    place(fit.k);
    group.traverse((o) => {
      o.userData.station = i;
      if (o.isMesh) o.castShadow = true;
    });
    root.add(group);

    const label = document.createElement('button');
    label.type = 'button';
    label.setAttribute('aria-label', section.title + '，查看详情');
    label.inert = true;
    label.className = 'station-label';
    label.innerHTML = `<span class="station-title"></span><span class="station-sub"></span><span class="station-hint"></span>`;
    label.querySelector('.station-hint').textContent = HINT_TEXT;
    label.addEventListener('click', () => onOpen?.(section));
    label.querySelector('.station-title').textContent = section.title;
    label.querySelector('.station-sub').textContent = section.subtitle || '';
    labelLayer.appendChild(label);

    return { section, group, glow, sprite, label, place, k: fit.k, hover: 0, near: 0 };
  });

  let hovered = -1;
  let arrived = -1; // 当前到站的站点序号
  let dim = 1; // 面板打开时整体调暗的系数
  let spot = -1; // 前方最近的站点序号
  let spotFade = 0; // 它那圈光的亮起程度 0~1
  let spotDistance = Infinity; // 它离镜头多远
  const pickIndex = (pointer) => {
    const hit = pointer.raycaster.intersectObject(root, true)[0];
    return hit && hit.distance < PICK_DISTANCE ? hit.object.userData.station : -1;
  };

  return {
    object: root,
    items,
    pick(pointer) { return items[pickIndex(pointer)]?.section; },
    get arrived() { return arrived >= 0 ? items[arrived].section : null; },
    /** 板块对应物件的位置（镜头聚焦用） */
    spotOf(section) { return items.find((it) => it.section === section)?.group.position ?? null; },
    /** 前方最近的站点物件离镜头多远（没有则为无穷大） */
    get spotDistance() { return spotDistance; },

    update(dt, ctx) {
      // 鼠标指向的物件
      hovered = ctx.pointer.active ? pickIndex(ctx.pointer) : -1;
      document.body.classList.toggle('is-hovering', hovered >= 0);

      const t = shared.uTime.value;
      const cam = ctx.camera;
      const cine = shared.uCine.value;
      items.forEach((item) => {
        if (Math.abs(item.k - cine) < 0.001) return;
        item.k = cine;
        item.place(cine);
      });
      // 前方最近的站点（刚游过的也算）：位置写进共享 uniform；换目标时先暗后亮，免得远处突然跳亮
      const ahead = items.findIndex((it) => it.group.position.z < cam.position.z + SPOT_BEHIND);
      if (ahead !== spot) { spot = ahead; spotFade = 0; }
      spotFade = Math.min(1, spotFade + dt * SPOT_FADE);
      const spotPos = items[spot]?.group.position;
      spotDistance = spotPos ? cam.position.distanceTo(spotPos) : Infinity;
      if (spotPos) shared.uSpot.value.set(spotPos.x, spotPos.y, spotPos.z, spotFade);
      else shared.uSpot.value.w = 0;
      arrived = -1;
      dim += ((ctx.panelOpen ? OPEN_DIM : 1) - dim) * Math.min(1, dt * 3);
      // 试验画面里物件由阳光照亮，自己少发光
      const haloScale = dim * lerp(1, CINE.stationHalo, cine);
      items.forEach((item, i) => {
        const on = i === hovered ? 1 : 0;
        item.hover += (on - item.hover) * Math.min(1, dt * 6);
        const breath = 0.5 + 0.5 * Math.sin(t * BREATH_SPEED + i * 1.7); // 各站点错开节奏
        // 到站程度 0~1：镜头停靠位置离本站越近越大
        const here = Math.abs(ctx.travel.distance - item.section.distance) < ARRIVE_RANGE ? 1 : 0;
        item.near += (here - item.near) * Math.min(1, dt * 3);
        if (here) arrived = i;
        const calmGlow = THREE.MathUtils.lerp(BREATH_GLOW[0] + (BREATH_GLOW[1] - BREATH_GLOW[0]) * breath, ARRIVE_GLOW, item.near);
        const glow = THREE.MathUtils.lerp(calmGlow, HOVER_GLOW, item.hover);
        item.glow.forEach((m) => { m.emissiveIntensity = glow * dim * lerp(1, m.userData.glowCine ?? CINE.stationGlow, cine); }); // 个别材质可以自己定电影感画面里发多少光
        item.sprite.material.opacity = (HALO_OPACITY[0] + (HALO_OPACITY[1] - HALO_OPACITY[0]) * breath + item.hover * 0.4 + item.near * 0.25) * haloScale;
        item.group.position.y = groundHeight(item.group.position.x, item.group.position.z) - 0.05 + item.hover * 0.15 * Math.sin(t * 2);

        // 标题：到站时自动浮现（可点击），其余时候只在鼠标指向时浮现；内容面板打开时隐藏。把 3D 位置投影到屏幕
        const dist = item.group.position.z - cam.position.z;
        const visible = (on === 1 || here === 1) && !ctx.panelOpen && dist < -2 && dist > -LABEL_RANGE;
        item.label.classList.toggle('is-visible', visible);
        const clickable = visible && here === 1;
        item.label.classList.toggle('is-arrived', clickable);
        if (item.label.inert === clickable) item.label.inert = !clickable;
        if (!visible || fixedCard.matches) return;
        _v.copy(item.group.position);
        _v.y += LABEL_LIFT + Math.sin(t * 1.2 + i) * 0.15;
        projectLens(_v.project(cam), ctx.quality.lens);
        const sx = (_v.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-_v.y * 0.5 + 0.5) * window.innerHeight;
        item.label.style.setProperty('--station-x', `${sx.toFixed(1)}px`);
        item.label.style.setProperty('--station-y', `${sy.toFixed(1)}px`);
      });
    },
  };
}
