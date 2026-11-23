// 海草：零星成丛、颜色偏橄榄绿的宽叶带，随水流柔和摆动（GPU 顶点动画）
import * as THREE from 'three';
import { groundHeight, depthFactor, TRAVEL_LENGTH } from '../core/env.js';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';

const GREENS = ['#6f9a3a', '#5c8a32', '#8aa83e', '#4f7f3a', '#7a9440'];

function bladeGeometry() {
  const g = new THREE.PlaneGeometry(0.1, 1, 1, 8);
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

export function createSeagrass(quality) {
  const rand = createRandom(99);
  const count = quality.grass;
  const material = patchMaterial(
    new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide }),
    {
      key: 'seagrass',
      vertexHead: 'varying float vBladeY;',
      vertexTransform: `vBladeY = position.y;\n${SWAY}`,
      fragmentHead: 'varying float vBladeY;',
      fragmentColor: BLADE_COLOR,
      selfLit: 0.05,
    },
  );
  const mesh = new THREE.InstancedMesh(bladeGeometry(), material, count);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  let i = 0;
  while (i < count) {
    const z = rand.range(-TRAVEL_LENGTH - 30, 40);
    if (rand() < depthFactor(z) * 0.95) continue;
    const cx = rand.sign() * (1.5 + Math.pow(rand(), 1.2) * 16);
    const n = rand.int(8, 25);
    const base = rand.pick(GREENS);
    for (let k = 0; k < n && i < count; k++, i++) {
      const x = cx + rand.range(-1.1, 1.1);
      const zz = z + rand.range(-1.1, 1.1);
      const h = rand.range(0.5, 1.8);
      dummy.position.set(x, groundHeight(x, zz) - 0.05, zz);
      dummy.rotation.set(rand.range(-0.2, 0.2), rand() * Math.PI, rand.range(-0.2, 0.2));
      dummy.scale.set(rand.range(0.9, 1.6), h, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(base).offsetHSL(rand.range(-0.02, 0.02), rand.range(-0.1, 0), rand.range(-0.06, 0.05)));
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return { object: mesh };
}
