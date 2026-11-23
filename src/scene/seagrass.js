// 海草：成丛分布、随水流摆动的细长叶片（GPU 顶点动画）
import * as THREE from 'three';
import { groundHeight, depthFactor, TRAVEL_LENGTH } from '../core/env.js';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';

const GREENS = ['#2fbf4a', '#5ad43c', '#9be04a', '#1fa86a', '#c6e84a'];

function bladeGeometry() {
  const g = new THREE.PlaneGeometry(0.14, 1, 1, 6);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 - y * 0.85)); // 叶尖收窄
  }
  g.computeVertexNormals();
  return g;
}

const SWAY = /* glsl */ `
  #ifdef USE_INSTANCING
    vec3 ip = vec3(instanceMatrix[3]);
  #else
    vec3 ip = vec3(0.0);
  #endif
  float bend = position.y * position.y;
  float s = sin(uTime * 1.1 + ip.x * 0.35 + ip.z * 0.22) + 0.4 * sin(uTime * 2.3 + ip.z * 0.9);
  transformed.x += s * 0.28 * bend;
  transformed.z += cos(uTime * 0.9 + ip.x * 0.5) * 0.14 * bend;
`;

export function createSeagrass(quality) {
  const rand = createRandom(99);
  const count = quality.grass;
  const material = patchMaterial(
    new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide }),
    { key: 'seagrass', vertexTransform: SWAY, selfLit: 0.14 },
  );
  const mesh = new THREE.InstancedMesh(bladeGeometry(), material, count);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  let i = 0;
  while (i < count) {
    const z = rand.range(-TRAVEL_LENGTH - 30, 40);
    if (rand() < depthFactor(z) * 0.95) continue;
    const cx = rand.sign() * (1.5 + Math.pow(rand(), 0.9) * 32);
    const n = rand.int(15, 45);
    const base = rand.pick(GREENS);
    for (let k = 0; k < n && i < count; k++, i++) {
      const x = cx + rand.range(-1.6, 1.6);
      const zz = z + rand.range(-1.6, 1.6);
      const h = rand.range(0.7, 2.6);
      dummy.position.set(x, groundHeight(x, zz) - 0.05, zz);
      dummy.rotation.set(rand.range(-0.15, 0.15), rand() * Math.PI, rand.range(-0.15, 0.15));
      dummy.scale.set(rand.range(0.8, 1.4), h, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(base).offsetHSL(rand.range(-0.03, 0.03), 0, rand.range(-0.08, 0.06)));
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return { object: mesh };
}
