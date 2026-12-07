// 海底沙床：按 groundHeight 起伏，偶白珊瑚沙 + 细沙粒与沙纹 + 焦散光斑 + 接收阴影
import * as THREE from 'three';
import { groundHeight, world } from '../core/env.js';
import { zoneColor, zoneValue } from '../core/zones.js';
import { patchMaterial } from '../core/material-patch.js';
import { applyPbr } from '../core/textures.js';

const WIDTH = 140;
const BEHIND = 60; // 起点后方多铺的长度
const BEYOND = 120; // 终点前方多铺的长度
const REF_LENGTH = 960; // quality.terrain 的分段数是按这个长度设定的

const TILE = 5; // 沙子贴图每块覆盖多少世界单位
const SAND_TEXTURE = 'coast_sand_01';
const TEXTURE_MEAN = 0.42; // 贴图的平均亮度，用来把明暗细节归一化
const DETAIL = 0.55;
// 草地底色：有短草（区域 turf 字段）的地方，沙色向草绿过渡，让草叶之间的缝隙看起来像草地而不是白沙
const MEADOW = '#6a8a42';
const MEADOW_MIX = 0.8; // 最大过渡比例（0 = 纯沙色）
const MEADOW_X = 18; // 离中线多远以内铺草绿色（和 plants.js 里短草的铺设范围对应） // 贴图明暗细节的强度（0 = 纯区域沙色，1 = 完全按贴图明暗）

// 颜色用区域沙色（白沙），只借用贴图的明暗细节；再叠加大尺度沙纹
const SAND_DETAIL = /* glsl */ `
{
  vec3 wp = vCWorldPos;
  float lum = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114)) / ${TEXTURE_MEAN.toFixed(2)};
  float ripple = sin(wp.x * 0.9 + wp.z * 0.25 + vnoise(wp * 0.2) * 4.0);
  diffuseColor.rgb = vColor.rgb * mix(1.0, lum, ${DETAIL.toFixed(2)}) * (0.95 + 0.05 * ripple);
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
  const meadow = new THREE.Color(MEADOW);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundHeight(x, z));

    // 区域沙色 + 低频斑块 + 两侧礁壁颜色偏石色
    zoneColor(-z, 'sand', sand);
    const n = Math.sin(x * 0.21 + z * 0.13) * Math.sin(z * 0.07 - x * 0.05) + 0.3 * Math.sin(x * 1.3 + z * 0.9);
    c.copy(sand).lerp(n > 0 ? WHITE : WARM, Math.min(1, Math.abs(n) * 0.7) * 0.35);
    // 草绿斑块：大块的低频起伏让草地有浓有淡，向两侧逐渐淡出
    const patch = 0.6 + 0.4 * Math.sin(x * 0.17 + z * 0.09) * Math.sin(z * 0.13 - x * 0.07);
    const edge = 1 - Math.min(1, Math.max(0, Math.abs(x) - MEADOW_X * 0.6) / (MEADOW_X * 0.4));
    c.lerp(meadow, Math.min(1, zoneValue(-z, 'turf')) * MEADOW_MIX * patch * edge);
    const wall = Math.min(1, Math.max(0, Math.abs(x) - 18) / 14);
    c.lerp(reefStone, wall * 0.6);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const material = patchMaterial(
    applyPbr(new THREE.MeshStandardMaterial({ vertexColors: true }), SAND_TEXTURE, WIDTH / TILE, length / TILE, 1.4),
    { key: 'seabed', selfLit: 0.02, fragmentColor: SAND_DETAIL },
  );
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'seabed';
  mesh.receiveShadow = true;
  return { object: mesh };
}
