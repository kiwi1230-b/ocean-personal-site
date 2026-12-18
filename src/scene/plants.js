// 海底植物：海草（矮、成丛）与海带（高大、成林），共用同一种叶片几何与摆动着色器
// 各区域的密度由 core/zones.js 的 grass / kelp 字段决定
import * as THREE from 'three';
import { groundHeight, shared } from '../core/env.js';
import { forEachZoneCount, randomZ, RHYTHM, rhythmAt } from '../core/zones.js';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';
import { variantInstances } from '../core/variant-instances.js';
import { plantDetail } from '../core/distance-detail.js';

// 换成模型后：每 modelEvery 片叶子的位置放一个模型（一个模型本身就是一小丛），模型高度 = 该叶片高度 × modelScale
// count：占 quality.grass 的比例；clump：每丛几株；spread：丛的半径；height / width：缩放范围；x：离中线的距离范围
// clumpSize：每丛整体大小的随机倍数范围（整丛一起变大或变小，让植物高矮错落）
// leadRoom：放模型的那片叶子，根部离珊瑚、礁石至少留出"模型高度 × leadRoom"，模型的叶子才不伸进去（海带的叶子长在高处，根部细，留得少）
const PLANTS = {
  grass: { count: 3, modelEvery: 6, modelScale: 1.3, leadRoom: 0.16, clumpSize: [0.5, 1.7], clump: [8, 25], spread: 1.6, height: [0.5, 1.8], width: [0.9, 1.6], x: [1.5, 24], colors: ['#6f9a3a', '#5c8a32', '#8aa83e', '#4f7f3a', '#7a9440'] },
  kelp: { count: 0.1, modelEvery: 3, modelScale: 1, leadRoom: 0.06, clumpSize: [0.7, 1.3], clump: [3, 8], spread: 3, height: [7, 15], width: [2.5, 4], x: [6, 26], colors: ['#8a7a2a', '#6f8a2a', '#9a8a3a', '#7d6a22'] },
};

// 珊瑚旁的海草丛：chance 为每株珊瑚长草的概率；clumps 每株旁几丛；gap 离珊瑚边缘的距离；blades 每丛几片叶
const CORAL_GRASS = { chance: 0.7, clumps: [1, 2], gap: [0.2, 0.8], spread: 0.7, blades: [5, 10] };
const BLADE_ROOM = 0.1; // 叶片根部的占地半径：根部不能落在珊瑚或礁石里
const BLADE_TRIES = 4; // 落在珊瑚或礁石里时，在本丛范围内最多换几次位置，仍不行就不放
const CLUMP_TRIES = 40; // 一个区域里连续这么多次都没放下一片叶子（挤满了），就不再找，防止一直循环
const SWAY_PADDING = 0.28; // 叶尖最大偏移量（相对株高），为摆动留足剔除余量

function bladeGeometry() {
  const g = new THREE.PlaneGeometry(0.1, 1, 1, 10);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 - Math.pow(y, 3) * 0.7) + y * y * 0.18); // 叶尖收窄并自然弯曲
    p.setZ(i, Math.sin(y * 2.5) * 0.04);
  }
  g.computeVertexNormals();
  return g;
}

const SWAY = /* glsl */ `
  vBladeY = transformed.y;
  #ifdef USE_INSTANCING
    vec3 ip = vec3(instanceMatrix[3]);
  #else
    vec3 ip = vec3(0.0);
  #endif
  float bend = vBladeY * vBladeY;
  float s = sin(uTime * 0.9 + ip.x * 0.3 + ip.z * 0.2) + 0.3 * sin(uTime * 1.9 + ip.z * 0.8);
  transformed.x += s * 0.2 * bend;
  transformed.z += cos(uTime * 0.7 + ip.x * 0.45) * 0.1 * bend;
`;

// 叶片从根部深色渐变到叶尖浅色
const BLADE_COLOR = 'diffuseColor.rgb *= 0.55 + 0.6 * smoothstep(0.0, 1.0, vBladeY);';

// 模型版本：贴图自带明暗渐变，只把过于鲜亮的绿色压低一点、略偏橄榄色，和整体色调保持一致
const MODEL_MUTE = 'diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), diffuseColor.rgb, 0.78) * vec3(0.94, 0.95, 0.86);';

const dummy = new THREE.Object3D();

// 单根叶片（代码版本）或整丛（模型版本）的变换矩阵
function plantMatrix(b, def, isModel) {
  if (isModel && !b.lead) return dummy.matrix.makeScale(0, 0, 0); // 模型版本：只在部分叶片位置放模型
  dummy.position.set(b.x, groundHeight(b.x, b.z) - 0.05, b.z);
  dummy.rotation.set(b.tiltX, b.rotY, b.tiltZ);
  if (isModel) dummy.scale.setScalar(b.height * def.modelScale);
  else dummy.scale.set(b.width, b.height, 1);
  dummy.updateMatrix();
  return dummy.matrix;
}

// 在本丛范围内给一片叶子找位置：落在镜头通道里就不放；根部 room 范围内有珊瑚、礁石、地标或站点物件就换个位置（blocked 来自 reef.js）
function bladeSpot(def, rand, cx, cz, spread, room, blocked) {
  for (let t = 0; t < BLADE_TRIES; t++) {
    const x = cx + rand.range(-spread, spread);
    if (Math.abs(x) < def.x[0] * 0.7) return null; // 不挡镜头通道
    const z = cz + rand.range(-spread, spread);
    if (!blocked(x, z, room)) return { x, z };
  }
  return null;
}

// 在 (cx, cz) 放一丛 count 片叶子，返回实际放下的数量；每丛第一片叶子的位置在模型版本中放一个模型
function addClump(blades, def, rand, cx, cz, count, spread, blocked) {
  const base = rand.pick(def.colors);
  const size = rand.range(def.clumpSize[0], def.clumpSize[1]); // 这一丛的整体大小
  let n = 0; // 本丛已放的叶片数
  for (let k = 0; k < count; k++) {
    const lead = n % def.modelEvery === 0; // 模型版本在这片叶子的位置放一整丛模型
    const height = rand.range(def.height[0], def.height[1]) * size;
    const room = lead ? Math.max(BLADE_ROOM, height * def.modelScale * def.leadRoom) : BLADE_ROOM;
    const spot = bladeSpot(def, rand, cx, cz, spread, room, blocked);
    if (!spot) continue;
    n++;
    blades.push({
      x: spot.x, z: spot.z, base, lead,
      tiltX: rand.range(-0.2, 0.2), rotY: rand() * Math.PI * 2, tiltZ: rand.range(-0.2, 0.2),
      width: rand.range(def.width[0], def.width[1]) * size, height,
    });
  }
  return n;
}

function createPlantInstances(kind, quality, rand, corals, blocked) {
  const def = PLANTS[kind];
  const blades = [];
  forEachZoneCount(quality.grass * def.count, kind, (zone, count) => {
    let placed = 0, miss = 0; // miss：连续几次没放下
    while (placed < count && miss < CLUMP_TRIES) {
      miss++;
      const cx = rand.sign() * (def.x[0] + Math.pow(rand(), 1.2) * (def.x[1] - def.x[0]));
      const cz = randomZ(zone, rand);
      if (rhythmAt(-cz).open && rand() > RHYTHM.keepPlant) continue; // 空沙地段只留少量植物
      if (blocked(cx, cz)) continue; // 丛的中心落在珊瑚或礁石里：换个地方
      const n = addClump(blades, def, rand, cx, cz, Math.min(rand.int(def.clump[0], def.clump[1]), count - placed), def.spread, blocked);
      if (n) { placed += n; miss = 0; }
    }
  });
  // 海草额外长在珊瑚脚边，让珊瑚和沙地自然衔接
  if (kind === 'grass') {
    for (const c of corals) {
      if (rand() > CORAL_GRASS.chance) continue;
      for (let k = rand.int(CORAL_GRASS.clumps[0], CORAL_GRASS.clumps[1]); k > 0; k--) {
        const a = rand() * Math.PI * 2;
        const d = c.r + rand.range(CORAL_GRASS.gap[0], CORAL_GRASS.gap[1]);
        addClump(blades, def, rand, c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, rand.int(CORAL_GRASS.blades[0], CORAL_GRASS.blades[1]), CORAL_GRASS.spread, blocked);
      }
    }
  }

  // 先用代码生成的叶片；海草/海带模型（可多个变体）下载完成后，每丛换成一个模型
  const inst = variantInstances(kind, {
    count: blades.length,
    chunked: true,
    detail: quality.tier === 'high' ? plantDetail(kind) : null,
    padding: SWAY_PADDING * def.height[1] * def.clumpSize[1] * def.modelScale,
    receiveShadow: false,
    skipHidden: true, // 模型版本只在部分叶片位置放模型，其余位置缩放为 0，不交给显卡
    geometry: bladeGeometry,
    material: () => new THREE.MeshStandardMaterial({ roughness: 0.75 }),
    patch: (m, key, isModel) => {
      m.side = THREE.DoubleSide;
      // 模型贴图自带明暗渐变，不再叠加代码版本的根暗尖亮
      return patchMaterial(m, { key: `plants-${key}`, vertexHead: 'varying float vBladeY;', vertexTransform: SWAY, fragmentHead: 'varying float vBladeY;', fragmentColor: isModel ? MODEL_MUTE : BLADE_COLOR, selfLit: 0.05 });
    },
    onModel: (target) => {
      blades.forEach((b, i) => target.setMatrixAt(i, plantMatrix(b, def, true)));
      target.whiten(); // 模型保留原色
    },
  });
  const color = new THREE.Color();
  blades.forEach((b, i) => {
    inst.setMatrixAt(i, plantMatrix(b, def, false));
    inst.setColorAt(i, color.set(b.base).offsetHSL(rand.range(-0.02, 0.02), rand.range(-0.1, 0), rand.range(-0.06, 0.05)));
  });
  inst.sync();
  return inst;
}

/**
 * @param {Array<{x:number,z:number,r:number}>} corals 珊瑚位置与占地半径（来自 reef.js），旁边会长海草丛
 * @param {Function} blocked (x, z, r) => 该位置是否被珊瑚、礁石、地标或站点物件占住（来自 reef.js），叶片不从里面长出来
 */
export function createPlants(quality, corals = [], blocked = () => false) {
  const rand = createRandom(99);
  const group = new THREE.Group();
  const grass = createPlantInstances('grass', quality, rand, corals, blocked);
  const kelp = createPlantInstances('kelp', quality, rand, corals, blocked);
  group.add(grass, kelp);
  return {
    object: group,
    update(dt, ctx) {
      grass.updateChunks(ctx.camera, shared.uFogDensity.value, quality.density, ctx.details);
      kelp.updateChunks(ctx.camera, shared.uFogDensity.value, 1, ctx.details);
    },
  };
}
