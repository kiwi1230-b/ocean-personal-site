// 海马：竖直悬停在海草、海带附近，轻轻上下浮动、左右转头
// 各区域数量由 core/zones.js 的 seahorse 字段决定
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundHeight } from '../core/env.js';
import { world, randomZ } from '../core/zones.js';
import { patchMaterial } from '../core/material-patch.js';
import { variantInstances } from '../core/variant-instances.js';
import { createRandom } from '../core/random.js';
import { driftAway } from '../core/pointer.js';

const PER_ZONE = 6; // seahorse 密度为 1 的区域放几只
const SIZE = [0.9, 1.4];
const FLEE_RADIUS = 1.2; // 鼠标离多近时海马会漂开
const MIN_CLEARANCE = 0.8; // 漂开时离海底的最小高度
const COLORS = ['#ffb11f', '#ff7a2f', '#f5d547', '#e86a8a'];
const SPECKLE = 'diffuseColor.rgb *= 0.78 + 0.3 * step(0.45, vnoise(vCWorldPos * 26.0));'; // 身上的小斑点

// 身体：沿 S 形曲线的管子，按"尾细—腹粗—颈细"重新缩放每一圈的半径
function seahorseGeometry() {
  const curve = new THREE.CatmullRomCurve3([
    [-0.08, -1.0], [0.08, -1.08], [0.14, -0.9], [0.02, -0.6], [-0.08, -0.25], [-0.04, 0.08], [0.06, 0.3], [0.12, 0.38],
  ].map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const SEG = 48;
  const RAD = 8;
  const body = new THREE.TubeGeometry(curve, SEG, 1, RAD, false);
  const radius = (t) => 0.015 + 0.12 * Math.sin(Math.PI * Math.pow(t, 0.9)) * (t > 0.85 ? 0.6 : 1);
  const p = body.attributes.position;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i <= SEG; i++) {
    curve.getPointAt(i / SEG, c);
    for (let j = 0; j <= RAD; j++) {
      const k = i * (RAD + 1) + j;
      v.fromBufferAttribute(p, k).sub(c).multiplyScalar(radius(i / SEG)).add(c);
      p.setXYZ(k, v.x, v.y, v.z);
    }
  }
  body.computeVertexNormals();

  const head = new THREE.SphereGeometry(0.1, 12, 8).scale(1.2, 1, 0.8).translate(0.14, 0.42, 0);
  const snout = new THREE.CylinderGeometry(0.022, 0.035, 0.24, 6).rotateZ(-Math.PI / 2 - 0.25).translate(0.32, 0.37, 0);
  const crown = new THREE.ConeGeometry(0.035, 0.1, 5).translate(0.1, 0.53, 0);
  const fin = new THREE.CircleGeometry(0.1, 8, -0.6, 1.6).translate(-0.12, -0.25, 0);
  return mergeGeometries([body, head, snout, crown, fin].map((g) => g.toNonIndexed()));
}

export function createSeahorses() {
  const rand = createRandom(777);
  const spots = world.zones.flatMap((zone) => Array.from({ length: Math.round(PER_ZONE * (zone.seahorse || 0)) }, () => {
    const x = rand.sign() * rand.range(3, 14);
    const z = randomZ(zone, rand);
    return { x, z, y: groundHeight(x, z) + rand.range(0.8, 2.8), s: rand.range(SIZE[0], SIZE[1]), phase: rand() * 6.28, yaw: rand() * Math.PI * 2 };
  }));

  const mesh = variantInstances('seahorse', {
    count: spots.length,
    dynamic: true,
    castShadow: true,
    geometry: seahorseGeometry,
    material: () => new THREE.MeshStandardMaterial({ roughness: 0.55 }),
    patch: (m, key) => {
      m.side = THREE.DoubleSide;
      return patchMaterial(m, { key, selfLit: 0.18, fragmentColor: SPECKLE });
    },
    onModel: (inst) => inst.whiten(), // 模型保留原色
  });
  const color = new THREE.Color();
  spots.forEach((_, i) => mesh.setColorAt(i, color.set(rand.pick(COLORS))));
  const dummy = new THREE.Object3D();

  return {
    object: mesh,
    update(dt, ctx) {
      const t = ctx.time;
      spots.forEach((h, i) => {
        dummy.position.set(h.x, h.y + Math.sin(t * 0.8 + h.phase) * 0.25, h.z);
        dummy.position.add(driftAway(ctx.pointer, h, dummy.position, FLEE_RADIUS, dt, { minY: groundHeight(h.x, h.z) + MIN_CLEARANCE })); // 被鼠标碰到时慢慢漂开，不沉进沙里
        dummy.rotation.set(0, h.yaw + Math.sin(t * 0.3 + h.phase) * 0.6, Math.sin(t * 1.1 + h.phase) * 0.08);
        dummy.scale.setScalar(h.s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.sync();
    },
  };
}
