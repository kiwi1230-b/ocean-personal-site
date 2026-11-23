// 海底沙床：按 groundHeight 起伏，偶白珊瑚沙 + 细沙粒与沙纹 + 焦散光斑 + 接收阴影
import * as THREE from 'three';
import { groundHeight, world } from '../core/env.js';
import { zoneColor } from '../core/zones.js';
import { patchMaterial } from '../core/material-patch.js';

const WIDTH = 140;
const BEHIND = 60; // 起点后方多铺的长度
const BEYOND = 120; // 终点前方多铺的长度
const REF_LENGTH = 960; // quality.terrain 的分段数是按这个长度设定的

// 沙纹（水流冲刷出的细长波纹）+ 细沙粒
const SAND_DETAIL = /* glsl */ `
{
  vec3 wp = vCWorldPos;
  float warp = vnoise(wp * 0.35) * 4.0;
  float ripple = sin(wp.x * 2.4 + wp.z * 0.5 + warp);
  float grain = vnoise(wp * 38.0) - 0.5;
  float speck = step(0.93, vnoise(wp * 21.0));
  diffuseColor.rgb *= 0.94 + 0.045 * ripple + 0.08 * grain;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.56, 0.5), speck * 0.25);
}
`;

export function createSeabed(quality) {
  const length = world.length + BEHIND + BEYOND;
  const [segX, segZRef] = quality.terrain;
  const segZ = Math.ceil((segZRef * length) / REF_LENGTH);
  const geo = new THREE.PlaneGeometry(WIDTH, length, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, BEHIND - length / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const sand = new THREE.Color();
  const WHITE = new THREE.Color('#ffffff');
  const WARM = new THREE.Color('#d9b98a');
  const reefStone = new THREE.Color('#a99a8e');
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundHeight(x, z));

    // 区域沙色 + 低频斑块 + 两侧礁壁颜色偏石色
    zoneColor(-z, 'sand', sand);
    const n = Math.sin(x * 0.21 + z * 0.13) * Math.sin(z * 0.07 - x * 0.05) + 0.3 * Math.sin(x * 1.3 + z * 0.9);
    c.copy(sand).lerp(n > 0 ? WHITE : WARM, Math.min(1, Math.abs(n) * 0.7) * 0.35);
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
    { key: 'seabed', selfLit: 0.02, fragmentColor: SAND_DETAIL },
  );
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'seabed';
  mesh.receiveShadow = true;
  return { object: mesh };
}
