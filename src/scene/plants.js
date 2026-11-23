// 海底植物：海草（矮、成丛）与海带（高大、成林），共用同一种叶片几何与摆动着色器
// 各区域的密度由 core/zones.js 的 grass / kelp 字段决定
import * as THREE from 'three';
import { groundHeight } from '../core/env.js';
import { forEachZoneCount, randomZ } from '../core/zones.js';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';

// count：占 quality.grass 的比例；clump：每丛几株；spread：丛的半径；height / width：缩放范围；x：离中线的距离范围
const PLANTS = {
  grass: { count: 1, clump: [8, 25], spread: 1.1, height: [0.5, 1.8], width: [0.9, 1.6], x: [1.5, 18], colors: ['#6f9a3a', '#5c8a32', '#8aa83e', '#4f7f3a', '#7a9440'] },
  kelp: { count: 0.1, clump: [3, 8], spread: 3, height: [7, 15], width: [2.5, 4], x: [6, 26], colors: ['#8a7a2a', '#6f8a2a', '#9a8a3a', '#7d6a22'] },
};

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
  vBladeY = position.y;
  #ifdef USE_INSTANCING
    vec3 ip = vec3(instanceMatrix[3]);
  #else
    vec3 ip = vec3(0.0);
  #endif
  float bend = position.y * position.y;
  float s = sin(uTime * 0.9 + ip.x * 0.3 + ip.z * 0.2) + 0.3 * sin(uTime * 1.9 + ip.z * 0.8);
  transformed.x += s * 0.2 * bend;
  transformed.z += cos(uTime * 0.7 + ip.x * 0.45) * 0.1 * bend;
`;

// 叶片从根部深色渐变到叶尖浅色
const BLADE_COLOR = 'diffuseColor.rgb *= 0.55 + 0.6 * smoothstep(0.0, 1.0, vBladeY);';

function createPlantMesh(kind, quality, rand, geometry, material) {
  const def = PLANTS[kind];
  const blades = [];
  forEachZoneCount(quality.grass * def.count, kind, (zone, count) => {
    let placed = 0;
    while (placed < count) {
      const cx = rand.sign() * (def.x[0] + Math.pow(rand(), 1.2) * (def.x[1] - def.x[0]));
      const cz = randomZ(zone, rand);
      const base = rand.pick(def.colors);
      for (let k = rand.int(def.clump[0], def.clump[1]); k > 0 && placed < count; k--, placed++) {
        const x = cx + rand.range(-def.spread, def.spread);
        if (Math.abs(x) < def.x[0] * 0.7) continue; // 不挡镜头通道
        blades.push({ x, z: cz + rand.range(-def.spread, def.spread), base });
      }
    }
  });

  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, blades.length));
  mesh.count = blades.length;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  blades.forEach((b, i) => {
    dummy.position.set(b.x, groundHeight(b.x, b.z) - 0.05, b.z);
    dummy.rotation.set(rand.range(-0.2, 0.2), rand() * Math.PI, rand.range(-0.2, 0.2));
    dummy.scale.set(rand.range(def.width[0], def.width[1]), rand.range(def.height[0], def.height[1]), 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.set(b.base).offsetHSL(rand.range(-0.02, 0.02), rand.range(-0.1, 0), rand.range(-0.06, 0.05)));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

export function createPlants(quality) {
  const rand = createRandom(99);
  const geometry = bladeGeometry();
  const material = patchMaterial(
    new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide }),
    { key: 'plants', vertexHead: 'varying float vBladeY;', vertexTransform: SWAY, fragmentHead: 'varying float vBladeY;', fragmentColor: BLADE_COLOR, selfLit: 0.05 },
  );
  const group = new THREE.Group();
  Object.keys(PLANTS).forEach((kind) => group.add(createPlantMesh(kind, quality, rand, geometry, material)));
  return { object: group };
}
