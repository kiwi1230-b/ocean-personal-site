// 珍珠：沿途藏着的发光小珠子，鼠标碰到（或手指点到）就收下。每颗对应 content/site.json 里 pearls 的一句话。
// 收过的不再出现（进度见 core/progress.js）
import * as THREE from 'three';
import { groundHeight, shared } from '../core/env.js';
import { world } from '../core/zones.js';
import { createRandom } from '../core/random.js';
import { rayDistance } from '../core/pointer.js';

// —— 可调参数 ——
const START = 22; // 第一颗离起点多远
const END_GAP = 12; // 最后一颗离终点多远
const SIDE_X = [3, 9]; // 离航线中心的横向距离（左右随机）
const LIFT = [0.5, 2.4]; // 离海底高度
const SIZE = 0.2; // 珍珠半径
const HALO_SIZE = 1.6; // 光晕大小
const COLOR = '#fff4d6'; // 珍珠颜色（暖白，和站点的青色光区分开）
const HALO_COLOR = '#ffd27a';
const REACH = 0.9; // 鼠标离珍珠多近算碰到
const MAX_DISTANCE = 30; // 多远以内才能收
const COLLECT_TIME = 0.7; // 收下时放大消散的时长（秒）

const rayGap = (ray, pos) => rayDistance(ray, pos, MAX_DISTANCE);

/**
 * @param {number} count 珍珠数量（= 内容里写了几句话）
 * @param {THREE.Texture} halo 光晕贴图（和站点共用，见 stations.js 的 haloTexture）
 * @param {object} progress core/progress.js
 * @param {Function} onCollect 收下第 i 颗时调用 onCollect(i, position)
 */
export function createPearls(count, halo, progress, onCollect) {
  const rand = createRandom(1357);
  const group = new THREE.Group();
  const geo = new THREE.SphereGeometry(SIZE, 16, 12);
  const span = world.length - END_GAP - START;

  const pearls = Array.from({ length: count }, (_, i) => {
    // 沿旅程大致均匀，带一点随机，避免太规律
    const d = START + ((i + 0.5 + rand.range(-0.3, 0.3)) / count) * span;
    const x = rand.sign() * rand.range(SIDE_X[0], SIDE_X[1]);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: COLOR, emissive: COLOR, emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.1, transparent: true }));
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: HALO_COLOR, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }));
    sprite.scale.setScalar(HALO_SIZE);
    sprite.userData.noAO = true;
    mesh.add(sprite);
    mesh.position.set(x, groundHeight(x, -d) + rand.range(LIFT[0], LIFT[1]), -d);
    mesh.visible = !progress.has('pearls', i);
    group.add(mesh);
    return { mesh, sprite, baseY: mesh.position.y, phase: rand() * 6.28, leaving: 0 };
  });

  const collect = (p, i) => {
    if (p.leaving || !p.mesh.visible || !progress.add('pearls', i)) return false;
    p.leaving = 0.0001;
    onCollect?.(i, p.mesh.position);
    return true;
  };

  return {
    object: group,
    /** 点击时调用（触屏没有悬停）：点中了珍珠返回 true */
    click(pointer) {
      let hit = false;
      pearls.forEach((p, i) => { if (rayGap(pointer.ray, p.mesh.position) < REACH && collect(p, i)) hit = true; });
      return hit;
    },
    /** 清空进度后，让所有珍珠重新出现 */
    restore() { pearls.forEach((p) => { p.leaving = 0; p.mesh.visible = true; p.mesh.scale.setScalar(1); p.mesh.material.opacity = 1; }); },
    update(dt, ctx) {
      const t = shared.uTime.value;
      pearls.forEach((p, i) => {
        if (!p.mesh.visible) return;
        if (p.leaving) { // 收下：放大、上浮、消散
          p.leaving += dt / COLLECT_TIME;
          const k = Math.min(1, p.leaving);
          p.mesh.scale.setScalar(1 + k * 1.8);
          p.mesh.position.y += dt * 1.5;
          p.mesh.material.opacity = 1 - k;
          p.sprite.material.opacity = 0.9 * (1 - k);
          if (k >= 1) p.mesh.visible = false;
          return;
        }
        p.mesh.position.y = p.baseY + Math.sin(t * 0.9 + p.phase) * 0.12;
        p.sprite.material.opacity = 0.35 + 0.25 * Math.sin(t * 1.6 + p.phase);
        if (ctx.pointer.active && !ctx.panelOpen && rayGap(ctx.pointer.ray, p.mesh.position) < REACH) collect(p, i);
      });
    },
  };
}
