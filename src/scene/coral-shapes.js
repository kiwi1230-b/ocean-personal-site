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

// 礁石：扭曲的多面体
export function rock(seed) {
  const rand = createRandom(seed);
  let g = new THREE.DodecahedronGeometry(1, 2);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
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
