// 海底沙床：按 groundHeight 起伏，带顶点色斑驳与焦散光斑
import * as THREE from 'three';
import { groundHeight } from '../core/env.js';
import { patchMaterial } from '../core/material-patch.js';

const WIDTH = 140;
const LENGTH = 960;
const Z_OFFSET = -420; // 覆盖 z = +60 ~ -900

export function createSeabed(quality) {
  const [segX, segZ] = quality.terrain;
  const geo = new THREE.PlaneGeometry(WIDTH, LENGTH, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, Z_OFFSET);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const sand = new THREE.Color('#efcf95');
  const sandWarm = new THREE.Color('#f0b98c');
  const sandPale = new THREE.Color('#f8e2b4');
  const reefStone = new THREE.Color('#b59a8a');
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundHeight(x, z));

    // 低频斑块 + 两侧礁壁颜色偏石色
    const n = Math.sin(x * 0.21 + z * 0.13) * Math.sin(z * 0.07 - x * 0.05) + 0.3 * Math.sin(x * 1.3 + z * 0.9);
    c.copy(sand).lerp(n > 0 ? sandPale : sandWarm, Math.min(1, Math.abs(n) * 0.7));
    const wall = Math.min(1, Math.max(0, Math.abs(x) - 18) / 14);
    c.lerp(reefStone, wall * 0.6);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const material = patchMaterial(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }),
    { key: 'seabed', selfLit: 0.02 },
  );
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'seabed';
  return { object: mesh };
}
