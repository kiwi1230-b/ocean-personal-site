// 海底小生物：横着走的螃蟹、静静躺在沙上的海星
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundHeight, shared } from '../core/env.js';
import { forEachZoneCount, randomZ, zoneAt } from '../core/zones.js';
import { patchMaterial } from '../core/material-patch.js';
import { variantInstances } from '../core/variant-instances.js';
import { createRandom } from '../core/random.js';

// —— 螃蟹受惊（鼠标碰到时）——
const CRAB_FLEE_RADIUS = 1.2; // 受惊范围
const CRAB_FLEE_SPEED = 5; // 逃跑时速度是平时的几倍
const CRAB_FLEE_TIME = 1.2; // 逃跑持续几秒
// —— 避开珊瑚和礁石 ——
const STAR_ROOM = 0.35; // 海星占地半径
const CRAB_ROOM = 0.4; // 螃蟹占地半径：往前一步会进珊瑚或礁石就掉头
const SPOT_TRIES = 6; // 找空地最多试几次
const _crabPos = new THREE.Vector3();
const _away = new THREE.Vector3();

function crabGeometry() {
  const parts = [];
  const body = new THREE.SphereGeometry(1, 16, 10);
  body.scale(0.28, 0.13, 0.36);
  body.translate(0, 0.16, 0);
  parts.push(body);
  // 6 条腿：沿 ±z 两侧向外向下
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const leg = new THREE.CylinderGeometry(0.018, 0.025, 0.42, 4);
      leg.rotateX(side * 1.0);
      leg.translate(-0.12 + k * 0.12, 0.1, side * 0.42);
      parts.push(leg);
    }
    // 钳子
    const claw = new THREE.SphereGeometry(1, 8, 6);
    claw.scale(0.12, 0.07, 0.09);
    claw.translate(0.36, 0.17, side * 0.2);
    parts.push(claw);
    const eye = new THREE.CylinderGeometry(0.015, 0.015, 0.12, 4);
    eye.translate(0.22, 0.3, side * 0.07);
    parts.push(eye);
  }
  return mergeGeometries(parts);
}

function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = i % 2 === 0 ? 0.36 : 0.12;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
  g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

const CRAB_LEGS = /* glsl */ `
  #ifdef USE_INSTANCING
    vec3 ip = vec3(instanceMatrix[3]);
  #else
    vec3 ip = vec3(0.0);
  #endif
  if (abs(position.z) > 0.3) transformed.y += sin(uTime * 14.0 + ip.x * 3.0 + position.x * 20.0) * 0.03;
`;

/** @param {Function} blocked (x, z, r) => 该位置是否被珊瑚、礁石、地标或站点物件占住（来自 reef.js） */
export function createCritters(quality, blocked = () => false) {
  const rand = createRandom(606);
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // —— 海星（静态，按区域密度分布，避开珊瑚和礁石；试几次都找不到空地就少放一只）——
  const starList = [];
  forEachZoneCount(quality.starfish, 'starfish', (zone, count) => {
    for (let i = 0; i < count; i++) {
      for (let t = 0; t < SPOT_TRIES; t++) {
        const x = rand.sign() * rand.range(1, 20), z = randomZ(zone, rand);
        if (blocked(x, z, STAR_ROOM)) continue;
        starList.push({ x, z });
        break;
      }
    }
  });
  const stars = variantInstances('starfish', {
    count: starList.length,
    chunked: true,
    receiveShadow: true,
    geometry: starGeometry,
    material: () => new THREE.MeshStandardMaterial({ roughness: 0.85 }),
    patch: (m, key) => patchMaterial(m, { key, selfLit: 0.12, fragmentColor: 'diffuseColor.rgb *= 0.8 + 0.35 * step(0.6, vnoise(vCWorldPos * 40.0));' }),
    onModel: (inst) => inst.whiten(), // 模型保留原色
  });
  const STAR_COLORS = ['#ff6a3d', '#e8453c', '#3b6dff', '#ff9a3d', '#c0459a', '#f2c14e'];
  for (let i = 0; i < starList.length; i++) {
    const { x, z } = starList[i];
    dummy.position.set(x, groundHeight(x, z) + 0.02, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.setScalar(rand.range(0.6, 1.3));
    dummy.updateMatrix();
    stars.setMatrixAt(i, dummy.matrix);
    stars.setColorAt(i, color.set(rand.pick(STAR_COLORS)));
  }
  stars.sync();
  group.add(stars);

  // —— 螃蟹（横向走动，在镜头前方循环出现）——
  const crabs = variantInstances('crab', {
    count: quality.crabs,
    dynamic: true,
    skipHidden: true,
    castShadow: true,
    geometry: crabGeometry,
    material: () => new THREE.MeshStandardMaterial({ roughness: 0.6 }),
    patch: (m, key) => patchMaterial(m, { key, selfLit: 0.14, vertexTransform: CRAB_LEGS }),
    onModel: (inst) => inst.whiten(),
  });
  const CRAB_COLORS = ['#e8452c', '#ff6a2a', '#d93a3a', '#f08a3c'];
  const crabState = Array.from({ length: quality.crabs }, (_, i) => {
    crabs.setColorAt(i, color.set(rand.pick(CRAB_COLORS)));
    return { x: 0, z: 0, yaw: 0, dir: 1, timer: 0, jump: -1, s: rand.range(0.8, 1.3) };
  });
  group.add(crabs);

  const placeCrab = (c, camZ, initial) => {
    let free = false;
    for (let t = 0; t < SPOT_TRIES && !free; t++) { // 出生点避开珊瑚和礁石
      c.z = camZ - (initial ? rand.range(6, 70) : rand.range(50, 80));
      c.x = rand.sign() * rand.range(1, 8);
      free = !blocked(c.x, c.z, CRAB_ROOM);
    }
    c.yaw = rand() * Math.PI * 2;
    c.timer = rand.range(1, 3);
    c.hidden = !free || !zoneAt(-c.z).crabs; // 只在有螃蟹的区域出现；找不到空地这一轮也不出现
  };

  return {
    object: group,
    update(dt, ctx) {
      stars.updateChunks(ctx.camera, shared.uFogDensity.value);
      const camZ = ctx.camera.position.z;
      crabState.forEach((c, i) => {
        if (c.jump !== ctx.travel.jumps) { placeCrab(c, camZ, true); c.jump = ctx.travel.jumps; } // 首帧或瞬移后
        else if (c.z > camZ + 4) placeCrab(c, camZ, false);
        // 被鼠标碰到：朝远离鼠标的一侧横着快速逃开
        _crabPos.set(c.x, groundHeight(c.x, c.z), c.z);
        if (!c.hidden && ctx.pointer.proximity(_crabPos, CRAB_FLEE_RADIUS, _away) > 0) {
          c.dir = Math.sign(Math.sin(c.yaw) * _away.x + Math.cos(c.yaw) * _away.z) || 1; // 横走方向里离鼠标更远的那一侧
          c.flee = CRAB_FLEE_TIME;
          c.timer = CRAB_FLEE_TIME;
        }
        c.flee = Math.max(0, (c.flee || 0) - dt);
        c.timer -= dt;
        if (c.timer < 0) { // 走走停停、偶尔转向
          c.dir = rand() < 0.25 ? 0 : rand.sign();
          if (rand() < 0.3) c.yaw += rand.range(-0.8, 0.8);
          c.timer = rand.range(0.8, 2.5);
        }
        const step = c.dir * 0.5 * (c.flee > 0 ? CRAB_FLEE_SPEED : 1) * dt;
        // 螃蟹横着走：沿自身 z 轴移动；前面是珊瑚或礁石就掉头
        const nx = c.x + Math.sin(c.yaw) * step, nz = c.z + Math.cos(c.yaw) * step;
        if (step && blocked(nx, nz, CRAB_ROOM)) c.dir = -c.dir;
        else { c.x = nx; c.z = nz; }
        const jitter = c.dir ? Math.abs(Math.sin(ctx.time * 16 + i)) * 0.02 : 0;
        dummy.position.set(c.x, groundHeight(c.x, c.z) + jitter, c.z);
        dummy.rotation.set(0, c.yaw, 0);
        dummy.scale.setScalar(c.hidden ? 0 : c.s);
        dummy.updateMatrix();
        crabs.setMatrixAt(i, dummy.matrix);
      });
      crabs.sync();
    },
  };
}
