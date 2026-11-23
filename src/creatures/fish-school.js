// 热带鱼群：每种鱼一个 InstancedMesh，按鱼群（school）组织
// - 平时缓慢巡游；滚动越快，鱼群游得越快、摆尾越急
// - 鼠标靠近时受惊散开
// - 被镜头甩在身后的鱼群会在前方重新出现
import * as THREE from 'three';
import { groundHeight, shared } from '../core/env.js';
import { zoneAt } from '../core/zones.js';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';
import { buildFishGeometry } from './fish-geometry.js';
import { modelOrFallback, createInstancedWithModel } from '../core/models.js';
import { createFishTexture } from './fish-textures.js';

const SPECIES = [
  // share：占总数比例；size：整体放大倍数；school：每群条数；yOff：离海底高度；near：在镜头附近出现的概率；forward：顺着前进方向游的概率
  { name: 'clownfish', share: 0.05, size: 1.9, body: { length: 0.55, height: 0.26, width: 0.15, tail: 0.16, tailH: 0.22, dorsal: 0.08, profile: 0.55 }, school: [3, 5], speed: 0.45, radius: 1.1, yOff: [0.8, 2.2], forward: 0.2, near: 0.5 },
  { name: 'blueTang', share: 0.12, size: 1.7, body: { length: 0.9, height: 0.5, width: 0.14, tail: 0.24, tailH: 0.4, dorsal: 0.1, profile: 0.5 }, school: [6, 12], speed: 1.2, radius: 3, yOff: [2, 7], forward: 0.7, near: 0.4 },
  { name: 'yellowTang', share: 0.1, size: 1.7, body: { length: 0.7, height: 0.62, width: 0.12, tail: 0.18, tailH: 0.36, dorsal: 0.16, profile: 0.45 }, school: [5, 10], speed: 1, radius: 2.5, yOff: [1.5, 6], forward: 0.6, near: 0.4 },
  { name: 'butterfly', share: 0.06, size: 1.6, body: { length: 0.6, height: 0.56, width: 0.1, tail: 0.14, tailH: 0.26, dorsal: 0.14, profile: 0.42 }, school: [2, 4], speed: 0.7, radius: 1.2, yOff: [1.2, 4], forward: 0.4, near: 0.5 },
  { name: 'parrotfish', share: 0.03, size: 1.5, body: { length: 1.6, height: 0.62, width: 0.34, tail: 0.38, tailH: 0.55, dorsal: 0.1, profile: 0.5 }, school: [1, 3], speed: 0.9, radius: 2, yOff: [1.5, 5], forward: 0.5, near: 0.7 },
  { name: 'anthias', share: 0.27, size: 1.6, body: { length: 0.4, height: 0.16, width: 0.08, tail: 0.16, tailH: 0.18, dorsal: 0.06, profile: 0.6 }, school: [25, 45], speed: 1.6, radius: 4, yOff: [2.5, 9], forward: 0.75, near: 0.35 },
  { name: 'chromis', share: 0.33, size: 1.5, body: { length: 0.32, height: 0.14, width: 0.07, tail: 0.12, tailH: 0.14, dorsal: 0.05, profile: 0.6 }, school: [30, 55], speed: 1.8, radius: 5, yOff: [3, 10], forward: 0.8, near: 0.3 },
  { name: 'shrimp', share: 0.04, size: 1.4, body: { length: 0.36, height: 0.1, width: 0.1, tail: 0.1, tailH: 0.12, dorsal: 0, profile: 0.35 }, school: [3, 6], speed: 0.35, radius: 0.8, yOff: [0.15, 0.5], forward: 0.3, near: 0.4 },
];

// 鱼尾摆动：越靠近尾部摆幅越大
const SWIM = /* glsl */ `
  float bodyT = clamp((uHalfLen - position.x) / (uHalfLen * 2.0), 0.0, 1.4);
  float freq = (5.0 + uSwimBoost * 12.0) * aRate;
  float amp = (0.07 + uSwimBoost * 0.05) * uHalfLen * 2.0;
  transformed.z += sin(uTime * freq - bodyT * 4.0 + aPhase) * amp * bodyT * bodyT;
`;

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YZX');
const _s = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

class Species {
  constructor(def, count, rand) {
    this.def = def;
    this.rand = rand;
    this.count = count;

    // 有外部模型就用模型（几何 + 贴图），否则先用代码生成的鱼身与花纹，模型下载完再自动替换；都注入摆尾动画
    ({ mesh: this.mesh } = createInstancedWithModel(def.name, () => modelOrFallback(
      def.name,
      () => buildFishGeometry(def.body),
      () => new THREE.MeshStandardMaterial({ map: createFishTexture(def.name), roughness: 0.45, metalness: 0.05 }),
      (m, key) => {
        m.side = THREE.DoubleSide;
        return patchMaterial(m, { key: `fish-${key}`, selfLit: 0.22, vertexHead: 'uniform float uHalfLen; attribute float aPhase; attribute float aRate;', vertexTransform: SWIM, uniforms: { uHalfLen: { value: def.body.length / 2 } } });
      },
    ), count));
    const phase = new Float32Array(count);
    const rate = new Float32Array(count);
    for (let i = 0; i < count; i++) { phase[i] = rand() * 6.28; rate[i] = rand.range(0.8, 1.25); }
    this.mesh.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    this.mesh.geometry.setAttribute('aRate', new THREE.InstancedBufferAttribute(rate, 1));

    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // 每条鱼的状态
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.off = new Float32Array(count * 3);
    this.yaw = new Float32Array(count);
    this.scale = new Float32Array(count);
    this.schoolOf = new Uint16Array(count);

    // 分配鱼群
    this.schools = [];
    let i = 0;
    while (i < count) {
      const size = Math.min(count - i, rand.int(def.school[0], def.school[1]));
      const s = { first: i, size, center: new THREE.Vector3(), dir: new THREE.Vector3(), yOff: 0, seed: rand() * 100, speedMul: rand.range(0.8, 1.2) };
      for (let k = 0; k < size; k++, i++) {
        this.schoolOf[i] = this.schools.length;
        const r = def.radius * Math.cbrt(rand());
        _v.set(rand.range(-1, 1), rand.range(-0.4, 0.4), rand.range(-1, 1)).normalize().multiplyScalar(r);
        this.off.set([_v.x, _v.y, _v.z], i * 3);
        this.scale[i] = def.size * rand.range(0.85, 1.2);
      }
      this.schools.push(s);
    }
  }

  respawn(s, camZ, initial) {
    const { def, rand } = this;
    const z = initial ? camZ + 8 - rand() * 150 : camZ - rand.range(45, 140);
    // 一部分鱼群出现在镜头附近（近景），其余分布在两侧礁区
    const x = rand() < def.near ? rand.range(-7, 7) : rand.sign() * rand.range(4, 26);
    // 按所在区域的鱼种权重决定这群鱼是否出现（不出现的鱼群在镜头经过后再重新抽签）
    s.hidden = rand() >= (zoneAt(-z).fish[def.name] || 0);
    s.yOff = rand.range(def.yOff[0], def.yOff[1]);
    s.center.set(x, groundHeight(x, z) + s.yOff, z);
    // 多数鱼群大致朝前方（-z）游，少数随机方向
    const angle = rand() < def.forward ? -Math.PI / 2 + rand.range(-0.9, 0.9) : rand() * Math.PI * 2;
    s.dir.set(Math.cos(angle), 0, Math.sin(angle));
    for (let i = s.first; i < s.first + s.size; i++) {
      this.pos[i * 3] = s.center.x + this.off[i * 3];
      this.pos[i * 3 + 1] = s.center.y + this.off[i * 3 + 1];
      this.pos[i * 3 + 2] = s.center.z + this.off[i * 3 + 2];
      this.vel.set([s.dir.x * def.speed, 0, s.dir.z * def.speed], i * 3);
      this.yaw[i] = Math.atan2(-s.dir.z, s.dir.x);
    }
  }

  update(dt, ctx, initial) {
    const { def, pos, vel, off } = this;
    const camZ = ctx.camera.position.z;
    const boost = ctx.travel.speed01 * (ctx.reducedMotion ? 0.4 : 1);
    const t = shared.uTime.value;
    const ray = ctx.pointer.active ? ctx.pointer.ray : null;

    for (const s of this.schools) {
      if (initial || s.center.z > camZ + 25 || s.center.z < camZ - 190) this.respawn(s, camZ, initial);
      // 缓慢转向，靠近边界时折返
      const turn = Math.sin(t * 0.25 + s.seed) * 0.25 * dt;
      s.dir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
      if (Math.abs(s.center.x) > 34 && Math.sign(s.dir.x) === Math.sign(s.center.x)) s.dir.x *= -1;
      s.speed = def.speed * s.speedMul * (1 + boost * 3.5);
      s.center.addScaledVector(s.dir, s.speed * dt);
      const gy = groundHeight(s.center.x, s.center.z) + s.yOff;
      s.center.y += (gy - s.center.y) * Math.min(1, dt * 0.6);
    }

    const steer = 1 - Math.exp(-dt * 2.2);
    const turnRate = 1 - Math.exp(-dt * 6);
    for (let i = 0; i < this.count; i++) {
      const s = this.schools[this.schoolOf[i]];
      if (s.hidden) {
        this.mesh.setMatrixAt(i, HIDDEN);
        continue;
      }
      const i3 = i * 3;
      const wob = Math.sin(t * 0.6 + i) * 0.35;
      // 朝鱼群内的目标点游
      let dx = (s.center.x + off[i3] + wob - pos[i3]) * 1.1 + s.dir.x * s.speed;
      let dy = (s.center.y + off[i3 + 1] + wob * 0.4 - pos[i3 + 1]) * 1.1;
      let dz = (s.center.z + off[i3 + 2] - pos[i3 + 2]) * 1.1 + s.dir.z * s.speed;

      // 躲避鼠标射线
      if (ray) {
        _v.set(pos[i3], pos[i3 + 1], pos[i3 + 2]).sub(ray.origin);
        const along = _v.dot(ray.direction);
        if (along > 0 && along < 45) {
          _v.addScaledVector(ray.direction, -along); // 垂直于射线的分量
          const d = _v.length();
          const R = 2 + along * 0.06;
          if (d < R && d > 1e-4) {
            const k = (1 - d / R) * 16 / d;
            dx += _v.x * k; dy += _v.y * k; dz += _v.z * k;
          }
        }
      }

      vel[i3] += (dx - vel[i3]) * steer;
      vel[i3 + 1] += (dy - vel[i3 + 1]) * steer;
      vel[i3 + 2] += (dz - vel[i3 + 2]) * steer;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += vel[i3 + 1] * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;

      // 朝向：平滑转向游动方向
      const hs = Math.hypot(vel[i3], vel[i3 + 2]);
      if (hs > 0.05) {
        const target = Math.atan2(-vel[i3 + 2], vel[i3]);
        let diff = target - this.yaw[i];
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.yaw[i] += diff * turnRate;
      }
      const pitch = Math.max(-0.5, Math.min(0.5, Math.atan2(vel[i3 + 1], hs + 0.001)));
      _e.set(0, this.yaw[i], pitch);
      _q.setFromEuler(_e);
      _v.set(pos[i3], pos[i3 + 1], pos[i3 + 2]);
      _s.setScalar(this.scale[i]);
      _m.compose(_v, _q, _s);
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export function createFishSchools(quality) {
  const rand = createRandom(31);
  const group = new THREE.Group();
  const species = SPECIES.map((def) => {
    const sp = new Species(def, Math.max(def.school[0], Math.round(quality.fish * def.share)), rand);
    group.add(sp.mesh);
    return sp;
  });
  let seenJump = -1;
  return {
    object: group,
    update(dt, ctx) {
      shared.uSwimBoost.value += (ctx.travel.speed01 - shared.uSwimBoost.value) * Math.min(1, dt * 3);
      const initial = seenJump !== ctx.travel.jumps; // 首帧或瞬移后：在镜头周围重新布置
      seenJump = ctx.travel.jumps;
      species.forEach((sp) => sp.update(dt, ctx, initial));
    },
  };
}
