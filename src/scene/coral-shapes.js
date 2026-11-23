// 程序生成的珊瑚 / 礁石几何体（之后可替换为真实 .glb 模型）
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from '../core/random.js';

const UP = new THREE.Vector3(0, 1, 0);

// 鹿角珊瑚 / 扇形珊瑚：递归分叉的圆柱。flat=true 时只在一个平面内生长（海扇）
export function branchCoral(seed, { flat = false, depth = 4, baseLen = 0.8, baseRad = 0.12 } = {}) {
  const rand = createRandom(seed);
  const parts = [];
  const q = new THREE.Quaternion();

  const grow = (start, dir, len, rad, level) => {
    const g = new THREE.CylinderGeometry(rad * 0.68, rad, len, 6, 1);
    g.translate(0, len / 2, 0);
    q.setFromUnitVectors(UP, dir);
    g.applyQuaternion(q);
    g.translate(start.x, start.y, start.z);
    parts.push(g);

    const end = start.clone().addScaledVector(dir, len);
    if (level === 0) {
      const tip = new THREE.SphereGeometry(rad * 0.75, 6, 4);
      tip.translate(end.x, end.y, end.z);
      parts.push(tip);
      return;
    }
    const n = rand() < 0.45 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const d = new THREE.Vector3(rand.range(-1, 1), 0, flat ? 0 : rand.range(-1, 1)).multiplyScalar(0.9).add(dir);
      d.y = Math.abs(d.y) + 0.35;
      d.normalize();
      grow(end, d, len * rand.range(0.62, 0.82), rad * 0.72, level - 1);
    }
  };

  grow(new THREE.Vector3(), UP.clone(), baseLen, baseRad, depth);
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

// 脑珊瑚：带沟回起伏的半球
export function brainCoral(seed) {
  const rand = createRandom(seed);
  const k = rand.range(5, 8);
  let g = new THREE.IcosahedronGeometry(1, 5);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const fold = Math.sin(v.x * k + Math.sin(v.z * k * 0.8) * 2) * Math.cos(v.z * k * 0.9 + v.y * 3);
    v.multiplyScalar(1 + fold * 0.06);
    v.y = v.y > 0 ? v.y * 0.75 : v.y * 0.2; // 压扁、底部埋入沙中
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// 管状海绵：一簇开口的管子
export function tubeSponge(seed) {
  const rand = createRandom(seed);
  const parts = [];
  const n = rand.int(3, 6);
  for (let i = 0; i < n; i++) {
    const h = rand.range(0.8, 2.2);
    const r = rand.range(0.14, 0.26);
    const g = new THREE.CylinderGeometry(r, r * 0.8, h, 10, 1, true);
    g.translate(0, h / 2, 0);
    g.rotateZ(rand.range(-0.25, 0.25));
    g.rotateX(rand.range(-0.25, 0.25));
    g.translate(rand.range(-0.35, 0.35), 0, rand.range(-0.35, 0.35));
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

// 花瓶海绵 / 杯状珊瑚：旋转体
export function vaseSponge() {
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push(new THREE.Vector2(0.25 + Math.pow(t, 1.6) * 0.75 + Math.sin(t * 9) * 0.03, t * 1.6));
  }
  return new THREE.LatheGeometry(pts, 18);
}

// 桌面珊瑚：短柄 + 不规则的扁平圆盘
export function tableCoral(seed) {
  const rand = createRandom(seed);
  const stalk = new THREE.CylinderGeometry(0.12, 0.22, 0.6, 8);
  stalk.translate(0, 0.3, 0);
  const plate = new THREE.CylinderGeometry(1.1, 0.95, 0.1, 28, 1);
  const p = plate.attributes.position;
  const k = rand.range(3, 6);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const a = Math.atan2(z, x);
    const r = 1 + Math.sin(a * k) * 0.08 + Math.sin(a * 13 + 1) * 0.04;
    p.setXYZ(i, x * r, p.getY(i) + Math.hypot(x, z) * 0.12, z * r); // 边缘微微上翘
  }
  plate.translate(0, 0.62, 0);
  const merged = mergeGeometries([stalk, plate]);
  stalk.dispose();
  plate.dispose();
  merged.computeVertexNormals();
  return merged;
}

// 海葵：底座 + 一圈向上向外的触手
export function anemone(seed) {
  const rand = createRandom(seed);
  const parts = [];
  const base = new THREE.CylinderGeometry(0.32, 0.38, 0.22, 14);
  base.translate(0, 0.11, 0);
  parts.push(base);
  const q = new THREE.Quaternion();
  const n = 46;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand.range(-0.1, 0.1);
    const ring = rand.range(0.05, 0.3);
    const len = rand.range(0.4, 0.7);
    const g = new THREE.CylinderGeometry(0.012, 0.035, len, 4, 3);
    g.translate(0, len / 2, 0);
    const dir = new THREE.Vector3(Math.cos(a) * 0.55, 1, Math.sin(a) * 0.55).normalize();
    q.setFromUnitVectors(UP, dir);
    g.applyQuaternion(q);
    g.translate(Math.cos(a) * ring, 0.2, Math.sin(a) * ring);
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return merged;
}

// 礁石：扭曲的多面体
export function rock(seed) {
  const rand = createRandom(seed);
  let g = new THREE.DodecahedronGeometry(1, 2);
  g.deleteAttribute('normal');
  g = mergeVertices(withSphericalUv(g)); // 先生成 uv 再合并顶点，接缝处保持分开
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const a = rand.range(1, 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 3 * a) * Math.sin(v.y * 4) * Math.sin(v.z * 3.5 * a);
    v.multiplyScalar(1 + n * 0.18);
    v.y *= 0.65;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// 按球面投影生成贴图坐标（岩石、岩拱这类没有 uv 的几何体用；需在合并顶点之前调用）
export function withSphericalUv(g, scale = 1) {
  const p = g.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    uv[i * 2] = (Math.atan2(z, x) / (Math.PI * 2) + 0.5) * 3 * scale;
    uv[i * 2 + 1] = (Math.atan2(y, Math.hypot(x, z)) / Math.PI + 0.5) * 1.5 * scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
