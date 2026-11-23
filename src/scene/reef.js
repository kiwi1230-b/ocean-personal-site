// 珊瑚礁：把各种珊瑚、海绵、礁石成簇地撒在旅途两侧（深海段逐渐稀少）
import * as THREE from 'three';
import { groundHeight, depthFactor, TRAVEL_LENGTH } from '../core/env.js';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';
import { branchCoral, brainCoral, tubeSponge, vaseSponge, rock } from './coral-shapes.js';

// 高饱和珊瑚色板
const PALETTE = {
  branch: ['#ff3d7f', '#ff7b2e', '#ffb02e', '#c84dff', '#ff5252'],
  fan: ['#ff2d6f', '#b43cff', '#ff6a3d', '#ffd23f'],
  brain: ['#ffd23f', '#9be04a', '#ff8ac1', '#ffb347', '#5ef0c8'],
  tube: ['#a64dff', '#ff7b2e', '#ff4fd8', '#ffcc33', '#00d2c8'],
  vase: ['#ff6a3d', '#ffb02e', '#e04dff'],
  rock: ['#8f8277', '#9a8f86', '#7d7068', '#a69585'],
};

const TYPES = [
  { name: 'branchA', weight: 0.2, colors: PALETTE.branch, scale: [0.8, 1.6], geo: () => branchCoral(3, { depth: 3, baseLen: 0.95 }) },
  { name: 'branchB', weight: 0.14, colors: PALETTE.branch, scale: [0.8, 1.5], geo: () => branchCoral(19, { depth: 3, baseLen: 1 }) },
  { name: 'fan', weight: 0.12, colors: PALETTE.fan, scale: [1, 1.8], geo: () => branchCoral(42, { flat: true, depth: 4, baseLen: 0.7, baseRad: 0.07 }) },
  { name: 'brain', weight: 0.2, colors: PALETTE.brain, scale: [0.6, 1.4], geo: () => brainCoral(5) },
  { name: 'tube', weight: 0.2, colors: PALETTE.tube, scale: [0.7, 1.3], geo: () => tubeSponge(8) },
  { name: 'vase', weight: 0.14, colors: PALETTE.vase, scale: [0.6, 1.2], geo: () => vaseSponge() },
];

function pickType(rand) {
  let r = rand();
  for (const t of TYPES) {
    if ((r -= t.weight) <= 0) return t;
  }
  return TYPES[0];
}

// 珊瑚簇中心：避开镜头正下方的通道（|x| < 2.5）
function clusterCenter(rand) {
  for (let tries = 0; tries < 20; tries++) {
    const z = rand.range(-TRAVEL_LENGTH - 40, 40);
    if (rand() < depthFactor(z) * 0.88) continue; // 深海段稀疏
    const x = rand.sign() * (2.5 + Math.pow(rand(), 0.8) * 34);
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
    const n = rand.int(3, 9);
    for (let i = 0; i < n && placed < quality.coral; i++, placed++) {
      const x = c.x + rand.range(-2.5, 2.5);
      const z = c.z + rand.range(-2.5, 2.5);
      placements.get(pickType(rand)).push({ x, z });
    }
  }

  for (const type of TYPES) {
    const list = placements.get(type);
    if (!list.length) continue;
    const material = patchMaterial(
      new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, side: THREE.DoubleSide }),
      { key: 'reef', selfLit: 0.16 },
    );
    const mesh = new THREE.InstancedMesh(type.geo(), material, list.length);
    list.forEach((p, i) => {
      const s = rand.range(type.scale[0], type.scale[1]);
      dummy.position.set(p.x, groundHeight(p.x, p.z) - 0.08, p.z);
      dummy.rotation.set(rand.range(-0.12, 0.12), rand() * Math.PI * 2, rand.range(-0.12, 0.12));
      dummy.scale.set(s, s * rand.range(0.85, 1.2), s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(rand.pick(type.colors)).offsetHSL(rand.range(-0.02, 0.02), 0, rand.range(-0.06, 0.04)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // 礁石
  const rockMat = patchMaterial(new THREE.MeshStandardMaterial({ roughness: 0.95 }), { key: 'rock', selfLit: 0.04 });
  const rocks = new THREE.InstancedMesh(rock(77), rockMat, quality.rocks);
  for (let i = 0; i < quality.rocks; i++) {
    const z = rand.range(-TRAVEL_LENGTH - 60, 40);
    const x = rand.sign() * (4 + Math.pow(rand(), 0.6) * 40);
    const s = rand.range(1, 4.5) * (1 + depthFactor(z) * 0.8);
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
  group.add(rocks);

  return { object: group };
}
