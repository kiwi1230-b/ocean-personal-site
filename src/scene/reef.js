// 珊瑚礁：把各种珊瑚、海绵、海葵、礁石成簇地撒在旅途两侧，形成连续礁带（深海段逐渐稀少）
import * as THREE from 'three';
import { groundHeight, depthFactor } from '../core/env.js';
import { forEachZoneCount, randomZ, pickWeighted, world, RHYTHM, rhythmAt } from '../core/zones.js';
import { stationSpot } from './stations.js';
import { patchMaterial } from '../core/material-patch.js';
import { applyPbr } from '../core/textures.js';
import { variantInstances } from '../core/variant-instances.js';
import { createRandom } from '../core/random.js';
import { branchCoral, brainCoral, tubeSponge, vaseSponge, tableCoral, anemone, rock } from './coral-shapes.js';

// 珊瑚色板：统一成一个暖色家族（珊瑚粉、三文鱼橙、桃色、赭黄、灰玫瑰），只留少量灰紫做点缀。
// 所有种类都从这个家族里取色，画面才有主色调；鲜艳的颜色留给鱼
const PALETTE = {
  branch: ['#e07a66', '#e2697a', '#eaa27a', '#d4a45c', '#c77a90', '#8d74c4'],
  brain: ['#cdb46a', '#bca774', '#d9b98a', '#aab072', '#d4a45c'],
  tube: ['#d98560', '#c77a90', '#dcae62', '#8d74c4'],
  vase: ['#d9764f', '#e09a5e', '#c77a90'],
  table: ['#c8b27a', '#b6b97c', '#d8a274'],
  anemone: ['#f0d8b0', '#e89aa8', '#c9a8e0'],
  rock: ['#8f8277', '#9a8f86', '#7d7068', '#a69585'],
};

// 珊瑚表面：根部暗、顶端亮的渐变 + 珊瑚虫孔洞纹理
const CORAL_VERT = 'varying float vLocalY;';
const CORAL_TRANSFORM = 'vLocalY = position.y;';
const CORAL_COLOR = /* glsl */ `
{
  float g = smoothstep(-0.1, 1.8, vLocalY);
  diffuseColor.rgb *= mix(0.5, 1.15, g);
  float pores = vnoise(vCWorldPos * 9.0) * 0.5 + vnoise(vCWorldPos * 26.0) * 0.5;
  diffuseColor.rgb *= 0.76 + 0.34 * pores;
}`;

// 海葵触手摆动
const ANEMONE_SWAY = /* glsl */ `
  vLocalY = position.y;
  #ifdef USE_INSTANCING
    vec3 ip = vec3(instanceMatrix[3]);
  #else
    vec3 ip = vec3(0.0);
  #endif
  float b = max(0.0, position.y - 0.15);
  transformed.x += sin(uTime * 1.6 + ip.x + position.z * 3.0) * 0.12 * b * b;
  transformed.z += cos(uTime * 1.3 + ip.z + position.x * 3.0) * 0.12 * b * b;
`;

export const ROCK_TEXTURE = 'coral_ground_02'; // 礁石与岩拱共用的珊瑚岩贴图
// 礁石与岩拱共用的表面处理：贴图只当明暗细节用（它在球面上会被拉伸，直接当颜色会像树皮），
// 颜色改用冷灰褐色；朝上的面落一层沙色，和海底融在一起；背阴处带一点藻绿
export const ROCK_LOOK = /* glsl */ `
{
  float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 base = mix(vec3(0.34, 0.32, 0.31), vec3(0.60, 0.56, 0.52), vnoise(vCWorldPos * 0.35));
  vec3 rockCol = base * (0.6 + 1.2 * lum);
  float top = smoothstep(0.45, 0.9, vCWorldNormal.y);
  float algae = smoothstep(0.5, 0.8, vnoise(vCWorldPos * 0.9 + 7.0)) * (1.0 - top);
  rockCol = mix(rockCol, vec3(0.30, 0.40, 0.30), algae * 0.4);
  rockCol = mix(rockCol, vec3(0.80, 0.76, 0.66), top * (0.18 + 0.3 * vnoise(vCWorldPos * 1.7)));
  diffuseColor.rgb = rockCol;
}`;
const MODEL_TINT = 0.68; // 使用外部模型时，色板颜色向白色靠拢的比例（越大越接近模型原色）
const WHITE = new THREE.Color('#ffffff');

// 换成模型后：把已有的色板颜色向白色靠拢，让模型贴图颜色显出来
function tintTowardModel(inst) {
  const c = new THREE.Color();
  for (let i = 0; i < inst.count; i++) inst.setColorAt(i, inst.getColorAt(i, c).lerp(WHITE, MODEL_TINT));
}

// 珊瑚种类；各区域出现哪些、比例多少由 core/zones.js 的 coralTypes 决定
// radius：缩放为 1 时的占地半径（按模型实测宽度的一半），用来保持珊瑚之间的间距、避免互相穿插
const TYPES = [
  { name: 'branchA', radius: 0.8, colors: PALETTE.branch, scale: [0.9, 1.8], geo: () => branchCoral(3, { depth: 3, baseLen: 0.95 }) },
  { name: 'branchB', radius: 0.8, colors: PALETTE.branch, scale: [0.9, 1.7], geo: () => branchCoral(19, { depth: 3, baseLen: 1 }) },
  { name: 'brain', radius: 0.95, colors: PALETTE.brain, scale: [0.6, 1.6], geo: () => brainCoral(5) },
  { name: 'tube', radius: 0.4, colors: PALETTE.tube, scale: [0.7, 1.4], geo: () => tubeSponge(8) },
  { name: 'vase', radius: 0.85, colors: PALETTE.vase, scale: [0.6, 1.3], geo: () => vaseSponge() },
  { name: 'table', radius: 0.95, colors: PALETTE.table, scale: [0.9, 1.8], geo: () => tableCoral(12) },
  { name: 'anemone', radius: 0.5, colors: PALETTE.anemone, scale: [0.8, 1.4], geo: () => anemone(21), sway: true },
];
const TYPE_BY_NAME = Object.fromEntries(TYPES.map((t) => [t.name, t]));

// —— 防穿插参数 ——
const OVERLAP = 0.8; // 两个物体中心距离至少为"占地半径之和 × OVERLAP"；越大越稀疏（1 = 刚好不碰，略小于 1 让枝叶边缘轻微交错更自然）
const ROCK_FOOTPRINT = 0.9; // 礁石占地半径 = 礁石缩放 × 这个比例（礁石下半截埋在沙里，露出的部分比缩放小）
const STATION_CLEAR = 3.5; // 站点物件周围留出的空地半径
// 近景"画框"礁石：沿旅程每隔一段在镜头两侧近处放一块大礁石，让画面有前景遮挡和纵深
const FRAME_EVERY = 11; // 平均间隔（世界单位）
const FRAME_X = [5, 8.5]; // 离中线的距离
const FRAME_SCALE = [1.8, 3]; // 大小
const HERO_SCALE = 1.4; // 每簇珊瑚的第一株是"主角"：取该品种最大尺寸再放大这么多，其余围着它
const PLACE_TRIES = 8; // 位置被占时最多换几次，仍放不下就放弃这一株

// 平面网格：快速查找附近已放下的物体，判断新位置会不会和它们穿插
function createSpacing(cell = 4) {
  const grid = new Map();
  const cellOf = (v) => Math.floor(v / cell);
  let maxR = 0;
  return {
    fits(x, z, r) {
      const reach = Math.ceil((r + maxR) / cell);
      for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
        for (const p of grid.get(`${cellOf(x) + i},${cellOf(z) + j}`) || []) {
          if (Math.hypot(p.x - x, p.z - z) < (p.r + r) * OVERLAP) return false;
        }
      }
      return true;
    },
    add(x, z, r) {
      const k = `${cellOf(x)},${cellOf(z)}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push({ x, z, r });
      maxR = Math.max(maxR, r);
    },
  };
}

// 礁壁区（wallL 很大）的珊瑚贴着左侧礁壁长
const sideX = (zone, rand) => {
  if (zone.wallL > 2 && rand() < 0.7) return -(6 + rand() * 12);
  return rand.sign() * (2.8 + Math.pow(rand(), 1.3) * 28);
};

export function createReef(quality, sections = []) {
  const rand = createRandom(2024);
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const spacing = createSpacing();

  // 站点物件先占位，礁石和珊瑚都避开
  sections.forEach((section, i) => {
    // 物件在两种画面里位置不同（见 scene/stations.js），两个位置都留出空地
    for (const k of [0, 1]) {
      const { x, z } = stationSpot(section, i, k);
      spacing.add(x, z, STATION_CLEAR);
    }
  });

  // 礁石先定位置和大小，珊瑚再避开它们
  const rockList = [];
  // 近景画框礁石：左右随机，避开站点
  for (let d = FRAME_EVERY; d < world.length; d += FRAME_EVERY * rand.range(0.6, 1.4)) {
    const x = rand.sign() * rand.range(FRAME_X[0], FRAME_X[1]);
    const z = -d;
    const s = rand.range(FRAME_SCALE[0], FRAME_SCALE[1]);
    if (!spacing.fits(x, z, s * ROCK_FOOTPRINT)) continue;
    rockList.push({ x, z, s });
    spacing.add(x, z, s * ROCK_FOOTPRINT);
  }
  forEachZoneCount(quality.rocks, 'rocks', (zone, count) => {
    for (let i = 0; i < count; i++) {
      const z = randomZ(zone, rand);
      const x = rand.sign() * (4 + Math.pow(rand(), 0.6) * 40);
      const s = rand.range(1, 4.5) * (1 + depthFactor(z) * 0.8) * (Math.abs(x) > 18 ? 1.5 : 1);
      rockList.push({ x, z, s });
      spacing.add(x, z, s * ROCK_FOOTPRINT);
    }
  });

  // 再按区域决定每个珊瑚的类型、大小与位置（成簇分布，避开镜头正下方的通道，不和邻居穿插）；挤不下的就不放
  const placements = new Map(TYPES.map((t) => [t.name, []]));
  const corals = []; // 所有珊瑚的位置与占地半径，交给 plants.js 在旁边长海草
  forEachZoneCount(quality.coral, 'coral', (zone, count) => {
    let placed = 0;
    while (placed < count) {
      const cz = randomZ(zone, rand);
      const beat = rhythmAt(-cz);
      if (beat.open && rand() > RHYTHM.keepCoral) continue; // 空沙地段基本不长珊瑚
      let cx = sideX(zone, rand);
      if (zone.wallL <= 2 && rand() < RHYTHM.sideBias) cx = Math.abs(cx) * beat.side; // 这一段的礁石主体偏向一侧
      let hero = true; // 每簇第一株放在中心、个头最大
      for (let i = rand.int(5, 14); i > 0 && placed < count; i--, placed++) {
        const type = TYPE_BY_NAME[pickWeighted(rand, zone.coralTypes)];
        const s = hero ? type.scale[1] * HERO_SCALE : rand.range(type.scale[0], type.scale[1]);
        const r = type.radius * s;
        const reach = hero ? 0.6 : 3.5;
        hero = false;
        for (let t = 0; t < PLACE_TRIES; t++) {
          const x = cx + rand.range(-reach, reach);
          const z = cz + rand.range(-reach, reach);
          if (Math.abs(x) - r < 1.6 || !spacing.fits(x, z, r)) continue;
          spacing.add(x, z, r);
          placements.get(type.name).push({ x, z, s });
          corals.push({ x, z, r });
          break;
        }
      }
    }
  });

  for (const type of TYPES) {
    const list = placements.get(type.name);
    if (!list.length) continue;
    // 先用代码生成的形状，模型（可多个变体）下载完成后自动替换；都注入焦散、渐变与（海葵的）摆动
    const inst = variantInstances(type.name, {
      count: list.length,
      castShadow: true,
      receiveShadow: true,
      geometry: type.geo,
      material: () => new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 }),
      patch: (m, key, isModel) => {
        m.side = THREE.DoubleSide;
        return patchMaterial(m, { key: `reef-${key}`, selfLit: isModel ? 0.14 : 0.08, vertexHead: CORAL_VERT, vertexTransform: type.sway ? ANEMONE_SWAY : CORAL_TRANSFORM, fragmentHead: CORAL_VERT, fragmentColor: isModel ? "" : CORAL_COLOR }); // 模型自带贴图细节，不再叠加代码版本的明暗渐变
      },
      onModel: tintTowardModel, // 模型自带贴图颜色，只轻微染色
    });
    list.forEach((p, i) => {
      const s = p.s;
      dummy.position.set(p.x, groundHeight(p.x, p.z) - 0.08, p.z);
      dummy.rotation.set(rand.range(-0.12, 0.12), rand() * Math.PI * 2, rand.range(-0.12, 0.12));
      dummy.scale.set(s, s * rand.range(0.85, 1.2), s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, color.set(rand.pick(type.colors)).offsetHSL(rand.range(-0.025, 0.025), rand.range(-0.1, 0), rand.range(-0.06, 0.04)));
    });
    inst.sync();
    group.add(inst);
  }

  // 礁石：两侧更大更密，形成礁壁
  const rockMat = patchMaterial(
    applyPbr(new THREE.MeshStandardMaterial(), ROCK_TEXTURE, 1, 1, 1.6),
    { key: 'rock', selfLit: 0.03, fragmentColor: ROCK_LOOK },
  );
  const rocks = new THREE.InstancedMesh(rock(77), rockMat, Math.max(1, rockList.length));
  rocks.count = rockList.length;
  rockList.forEach(({ x, z, s }, i) => {
    dummy.position.set(x, groundHeight(x, z) - s * 0.25, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s * rand.range(0.8, 1.4), s, s * rand.range(0.8, 1.4));
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
    rocks.setColorAt(i, color.set(rand.pick(PALETTE.rock)));
  });
  rocks.instanceMatrix.needsUpdate = true;
  rocks.instanceColor.needsUpdate = true;
  rocks.computeBoundingSphere();
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  group.add(rocks);

  return { object: group, corals };
}
