// 珊瑚礁：把各种珊瑚、海绵、海葵、礁石成簇地撒在旅途两侧，形成连续礁带（深海段逐渐稀少）
import * as THREE from 'three';
import { groundHeight, depthFactor, TRAVEL_LENGTH } from '../core/env.js';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';
import { branchCoral, brainCoral, tubeSponge, vaseSponge, tableCoral, anemone, rock } from './coral-shapes.js';

// 珊瑚色板：鲜艳但偏自然（不是纯色塑料感）
const PALETTE = {
  branch: ['#e8506e', '#f07a3c', '#d9a63a', '#a65bd9', '#e5486a', '#f2a65a'],
  fan: ['#d6336c', '#9b4dca', '#e8673c', '#c9a227'],
  brain: ['#d8c25a', '#9fc55a', '#e39ab8', '#e0a35a', '#6fd6b8', '#b8a070'],
  tube: ['#8f56d6', '#e0763a', '#d65bb8', '#e6b83a', '#2fb8b0'],
  vase: ['#e0663d', '#e8a13a', '#c25bd6'],
  table: ['#c8b27a', '#a9c27a', '#d89a6a', '#9a7fd0'],
  anemone: ['#f3d6a8', '#e88fb0', '#9be0c0', '#c9a0ff'],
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

const TYPES = [
  { name: 'branchA', weight: 0.16, colors: PALETTE.branch, scale: [0.9, 1.8], geo: () => branchCoral(3, { depth: 3, baseLen: 0.95 }) },
  { name: 'branchB', weight: 0.12, colors: PALETTE.branch, scale: [0.9, 1.7], geo: () => branchCoral(19, { depth: 3, baseLen: 1 }) },
  { name: 'fan', weight: 0.1, colors: PALETTE.fan, scale: [1.1, 2], geo: () => branchCoral(42, { flat: true, depth: 4, baseLen: 0.7, baseRad: 0.07 }) },
  { name: 'brain', weight: 0.16, colors: PALETTE.brain, scale: [0.6, 1.6], geo: () => brainCoral(5) },
  { name: 'tube', weight: 0.14, colors: PALETTE.tube, scale: [0.7, 1.4], geo: () => tubeSponge(8) },
  { name: 'vase', weight: 0.1, colors: PALETTE.vase, scale: [0.6, 1.3], geo: () => vaseSponge() },
  { name: 'table', weight: 0.1, colors: PALETTE.table, scale: [0.9, 1.8], geo: () => tableCoral(12) },
  { name: 'anemone', weight: 0.12, colors: PALETTE.anemone, scale: [0.8, 1.4], geo: () => anemone(21), sway: true },
];

function pickType(rand) {
  let r = rand();
  for (const t of TYPES) {
    if ((r -= t.weight) <= 0) return t;
  }
  return TYPES[0];
}

// 珊瑚簇中心：靠两侧更密，避开镜头正下方的通道（|x| < 2.5）
function clusterCenter(rand) {
  for (let tries = 0; tries < 20; tries++) {
    const z = rand.range(-TRAVEL_LENGTH - 40, 40);
    if (rand() < depthFactor(z) * 0.9) continue; // 深海段稀疏
    const x = rand.sign() * (2.8 + Math.pow(rand(), 1.3) * 28);
    return { x, z };
  }
  return { x: rand.sign() * 10, z: rand.range(-200, 0) };
}

export function createReef(quality) {
  const rand = createRandom(2024);
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // 先决定每个珊瑚的位置与类型
  const placements = new Map(TYPES.map((t) => [t, []]));
  let placed = 0;
  while (placed < quality.coral) {
    const c = clusterCenter(rand);
    const n = rand.int(5, 14);
    for (let i = 0; i < n && placed < quality.coral; i++, placed++) {
      const x = c.x + rand.range(-3.5, 3.5);
      if (Math.abs(x) < 2.2) continue;
      placements.get(pickType(rand)).push({ x, z: c.z + rand.range(-3.5, 3.5) });
    }
  }

  for (const type of TYPES) {
    const list = placements.get(type);
    if (!list.length) continue;
    const material = patchMaterial(
      new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide }),
      { key: `reef-${type.sway ? 'sway' : 'static'}`, selfLit: 0.08, vertexHead: CORAL_VERT, vertexTransform: type.sway ? ANEMONE_SWAY : CORAL_TRANSFORM, fragmentHead: CORAL_VERT, fragmentColor: CORAL_COLOR },
    );
    const mesh = new THREE.InstancedMesh(type.geo(), material, list.length);
    list.forEach((p, i) => {
      const s = rand.range(type.scale[0], type.scale[1]);
      dummy.position.set(p.x, groundHeight(p.x, p.z) - 0.08, p.z);
      dummy.rotation.set(rand.range(-0.12, 0.12), rand() * Math.PI * 2, rand.range(-0.12, 0.12));
      dummy.scale.set(s, s * rand.range(0.85, 1.2), s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(rand.pick(type.colors)).offsetHSL(rand.range(-0.025, 0.025), rand.range(-0.1, 0), rand.range(-0.06, 0.04)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // 礁石：两侧更大更密，形成礁壁
  const rockMat = patchMaterial(
    new THREE.MeshStandardMaterial({ roughness: 0.95 }),
    { key: 'rock', selfLit: 0.03, fragmentColor: 'diffuseColor.rgb *= 0.75 + 0.4 * vnoise(vCWorldPos * 3.0) * vnoise(vCWorldPos * 11.0);' },
  );
  const rocks = new THREE.InstancedMesh(rock(77), rockMat, quality.rocks);
  for (let i = 0; i < quality.rocks; i++) {
    const z = rand.range(-TRAVEL_LENGTH - 60, 40);
    const x = rand.sign() * (4 + Math.pow(rand(), 0.6) * 40);
    const s = rand.range(1, 4.5) * (1 + depthFactor(z) * 0.8) * (Math.abs(x) > 18 ? 1.5 : 1);
    dummy.position.set(x, groundHeight(x, z) - s * 0.25, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s * rand.range(0.8, 1.4), s, s * rand.range(0.8, 1.4));
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
    rocks.setColorAt(i, color.set(rand.pick(PALETTE.rock)));
  }
  rocks.instanceMatrix.needsUpdate = true;
  rocks.instanceColor.needsUpdate = true;
  rocks.computeBoundingSphere();
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  group.add(rocks);

  return { object: group };
}
