// 海底沙床：按 groundHeight 起伏，偶白珊瑚沙 + 细沙粒与沙纹 + 焦散光斑 + 接收阴影
import * as THREE from 'three';
import { groundHeight, world, OPAQUE_ORDER } from '../core/env.js';
import { zoneColor } from '../core/zones.js';
import { patchMaterial } from '../core/material-patch.js';
import { applyPbr } from '../core/textures.js';
import { SAND_GRAIN_GLSL } from '../core/look.js'; // 试验画面的沙粒（平时为空）

const WIDTH = 140;
const BEHIND = 60; // 起点后方多铺的长度
const BEYOND = 120; // 终点前方多铺的长度
const REF_LENGTH = 960; // quality.terrain 的分段数是按这个长度设定的

const TILE = 5; // 沙子贴图每块覆盖多少世界单位
const SAND_TEXTURE = 'coast_sand_01';
const TEXTURE_MEAN = 0.42; // 贴图的平均亮度，用来把明暗细节归一化
const DETAIL = 0.55; // 贴图明暗细节的强度（0 = 纯区域沙色，1 = 完全按贴图明暗）

// 颜色用区域沙色（白沙），只借用贴图的明暗细节；再叠加大尺度沙纹
const SAND_DETAIL = /* glsl */ `
{
  vec3 wp = vCWorldPos;
  float lum = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114)) / ${TEXTURE_MEAN.toFixed(2)};
  float ripple = sin(wp.x * 0.9 + wp.z * 0.25 + vnoise(wp * 0.2) * 4.0);
  diffuseColor.rgb = vColor.rgb * mix(1.0, lum, ${DETAIL.toFixed(2)}) * (0.95 + 0.05 * ripple);
  ${SAND_GRAIN_GLSL}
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
    applyPbr(new THREE.MeshStandardMaterial({ vertexColors: true }), SAND_TEXTURE, WIDTH / TILE, length / TILE, 1.4),
    { key: 'seabed', selfLit: 0.02, fragmentColor: SAND_DETAIL },
  );
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'seabed';
  mesh.receiveShadow = true;
  if (quality.tier === 'high') {
    // 用同一张沙床只写深度，挡住礁壁背后的物件。颜色仍按原顺序画，避免草根等接触面闪烁。
    const depth = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false, fog: false, toneMapped: false }));
    depth.name = 'seabed-depth';
    depth.userData.noAO = true;
    depth.renderOrder = OPAQUE_ORDER.seabedDepth;
    mesh.add(depth);
  }
  return { object: mesh };
}
