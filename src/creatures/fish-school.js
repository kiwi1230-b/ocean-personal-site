// 热带鱼群：按鱼种和远近批量绘制，按鱼群（school）组织
// - 平时按各自的节奏缓慢巡游，珊瑚花园的两群蓝色雀鲷交织成三叶结
// - 鼠标靠近时受惊散开
// - 被镜头甩在身后的鱼群会在前方重新出现
// - 向导：访客开始潜水后，一小群小丑鱼从旁边游过来，一路跟在画面边上（见 GUIDE 常量与 updateGuide）
// - 海葵住户：其余小丑鱼住在路线附近的海葵上，在海葵顶上绕来绕去，受惊就躲进海葵（见 anemone-homes.js）
import * as THREE from 'three';
import { groundHeight, shared } from '../core/env.js';
import { zoneAt } from '../core/zones.js';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';
import { buildFishGeometry } from './fish-geometry.js';
import { variantInstances } from '../core/variant-instances.js';
import { fishDetail } from '../core/distance-detail.js';
import { createFishTexture } from './fish-textures.js';
import { residentPlan, household, residentScale, updateHousehold, steerResident, homeFloor } from './anemone-homes.js';
import { createVortex } from './vortex.js';

const SPECIES = [
  // share：占总数比例；size：整体放大倍数；school：每群条数；yOff：离海底高度；near：在镜头附近出现的概率；forward：顺着前进方向游的概率
  // anemone：住在海葵上（除了向导，其余分到路线附近的海葵上，总条数上限仍按 share 算，见 anemone-homes.js）
  { name: 'clownfish', guide: true, anemone: true, share: 0.1, size: 1.15, body: { length: 0.55, height: 0.26, width: 0.15, tail: 0.16, tailH: 0.22, dorsal: 0.08, profile: 0.55 }, school: [3, 5], speed: 0.45, radius: 1.1, yOff: [0.8, 2.2], forward: 0.2, near: 0.5 },
  { name: 'blueTang', share: 0.12, size: 1.05, body: { length: 0.9, height: 0.5, width: 0.14, tail: 0.24, tailH: 0.4, dorsal: 0.1, profile: 0.5 }, school: [6, 12], speed: 1.2, radius: 3, yOff: [2, 7], forward: 0.7, near: 0.4 },
  { name: 'yellowTang', share: 0.1, size: 1.05, body: { length: 0.7, height: 0.62, width: 0.12, tail: 0.18, tailH: 0.36, dorsal: 0.16, profile: 0.45 }, school: [5, 10], speed: 1, radius: 2.5, yOff: [1.5, 6], forward: 0.6, near: 0.4 },
  { name: 'butterfly', share: 0.06, size: 1.0, body: { length: 0.6, height: 0.56, width: 0.1, tail: 0.14, tailH: 0.26, dorsal: 0.14, profile: 0.42 }, school: [2, 4], speed: 0.7, radius: 1.2, yOff: [1.2, 4], forward: 0.4, near: 0.5 },
  { name: 'parrotfish', share: 0.03, size: 0.72, body: { length: 1.6, height: 0.62, width: 0.34, tail: 0.38, tailH: 0.55, dorsal: 0.1, profile: 0.5 }, school: [1, 3], speed: 0.9, radius: 2, yOff: [1.5, 5], forward: 0.5, near: 0.25 },
  { name: 'anthias', share: 0.27, size: 1.0, body: { length: 0.4, height: 0.16, width: 0.08, tail: 0.16, tailH: 0.18, dorsal: 0.06, profile: 0.6 }, school: [25, 45], speed: 1.6, radius: 4, yOff: [2.5, 9], forward: 0.75, near: 0.35 },
  { name: 'chromis', share: 0.33, size: 0.95, body: { length: 0.32, height: 0.14, width: 0.07, tail: 0.12, tailH: 0.14, dorsal: 0.05, profile: 0.6 }, school: [30, 55], speed: 1.8, radius: 5, yOff: [3, 10], forward: 0.8, near: 0.3 },
  { name: 'shrimp', share: 0.04, size: 0.9, body: { length: 0.36, height: 0.1, width: 0.1, tail: 0.1, tailH: 0.12, dorsal: 0, profile: 0.35 }, school: [3, 6], speed: 0.35, radius: 0.8, yOff: [0.15, 0.5], forward: 0.3, near: 0.4 },
];

// 鱼尾摆动：越靠近尾部摆幅越大
const SWIM = /* glsl */ `
  float bodyT = clamp((uHalfLen - transformed.x) / (uHalfLen * 2.0), 0.0, 1.4);
  float freq = 5.0 * aRate;
  float amp = 0.07 * uHalfLen * 2.0;
  transformed.z += sin(uTime * freq - bodyT * 4.0 + aPhase) * amp * bodyT * bodyT;
`;

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const _away = new THREE.Vector3();
const _want = [0, 0, 0]; // 海葵住户想要的速度（steerResident 写进来）
const FLEE_RADIUS = 2; // 鼠标离鱼多近时鱼会躲
const FLEE_FORCE = 16; // 躲开的力度
const CAM_CLEAR = 4.5; // 鱼与镜头保持的距离：再近就绕开，不贴脸挡画面
const CAM_CLEAR_PER_LENGTH = 2; // 鱼越长离镜头越远：每 1 单位身长多保持这么多距离（大鱼贴近时特别占画面）
const CAM_FORCE = 5; // 绕开镜头的力度
const NEAR_X = [2.5, 8]; // 近景鱼群离航线中心的横向距离（不正对镜头）
const LURE_RANGE = 16; // 气泡离鱼群多近，鱼群会好奇地游过来
const LURE_TIME = 5; // 好奇多少秒
const LURE_TURN = 2.5; // 转向气泡的快慢
// —— 向导鱼群（SPECIES 里带 guide: true 的鱼种，第一群当向导）——
const GUIDE = {
  size: 6, // 几条
  from: 10, // 访客游出多远后出现（离开首屏之后）
  minLight: 0.3, // 光照低于这个值的区域（深海）不跟下去；访客回到浅处再游过来
  offset: [6.5, -2.6, -12], // 跟随时相对镜头的位置：靠边、偏低、在前方较远处（不抢画面）
  arriveFrom: 22, // 从离镜头多远的地方出现
  follow: 1.3, // 跟上镜头的快慢
  catchSpeed: 3.5, // 从远处游过来的最快速度（再加访客自己的速度）
  orbit: 1.2, // 访客停下时在原地兜圈的半径
};
const MIN_CLEARANCE = 0.3; // 鱼离海底的最小高度（再乘以鱼的大小）
const PITCH_SPEED = 0.3; // 游得比这慢时鱼身逐渐放平（悬停时不会一直仰头或低头）

function swimmingMaterial(m, key, length, selfLit = 0.14) {
  m.side = THREE.DoubleSide;
  return patchMaterial(m, {
    key: `fish-${key}`, selfLit, shade: 0.6, vertexTransform: SWIM,
    vertexHead: 'uniform float uHalfLen; attribute float aPhase; attribute float aRate;',
    uniforms: { uHalfLen: { value: length / 2 } },
  });
}

// 两条带共用低面数鱼身和银鳞底图，颜色只在创建时写一次，仍然一次绘制。
function createSmallFish(def, vortex) {
  const count = vortex.smallCount;
  const rand = createRandom(183);
  const geometry = buildFishGeometry({ ...def.body, width: 0.11 }, 6, 6);
  const material = new THREE.MeshStandardMaterial({ map: createFishTexture('silver'), roughness: 0.42 });
  const mesh = new THREE.InstancedMesh(geometry, swimmingMaterial(material, 'vortex', def.body.length, 0.31), count);
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const pale = (vortex.count + i) % 2 === 1;
    tint.set(pale ? 0xb7d4ff : 0x426ee8).multiplyScalar(rand.range(1.03, 1.58));
    mesh.setColorAt(i, tint);
  }
  geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, () => rand() * 6.28), 1));
  geometry.setAttribute('aRate', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, () => rand.range(0.9, 1.5)), 1));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

class Species {
  constructor(def, count, rand, homes, high) {
    this.def = def;
    this.rand = rand;
    this.count = count;

    // 有外部模型就用模型（几何 + 贴图），否则先用代码生成的鱼身与花纹，模型下载完再自动替换；都注入摆尾动画
    this.mesh = variantInstances(def.name, {
      count,
      dynamic: true,
      skipHidden: true,
      castShadow: high,
      detail: high ? fishDetail(def.name) : null,
      geometry: () => buildFishGeometry(def.body),
      material: () => new THREE.MeshStandardMaterial({ map: createFishTexture(def.name), roughness: 0.45, metalness: 0.05 }),
      patch: (m, key) => swimmingMaterial(m, key, def.body.length),
    });
    const phase = new Float32Array(count);
    const rate = new Float32Array(count);
    for (let i = 0; i < count; i++) { phase[i] = rand() * 6.28; rate[i] = rand.range(0.8, 1.25); }
    this.mesh.setAttribute('aPhase', phase);
    this.mesh.setAttribute('aRate', rate);

    // 每条鱼的状态
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.off = new Float32Array(count * 3);
    this.yaw = new Float32Array(count);
    this.scale = new Float32Array(count);
    this.schoolOf = new Uint16Array(count);

    // 分配鱼群：第一群当向导（guide）；住海葵的鱼种其余按 homes 一株海葵一群
    this.schools = [];
    let i = 0;
    while (i < count) {
      const guide = !!def.guide && !this.schools.length; // 第一群当向导
      const plan = def.anemone && !guide ? homes[this.schools.length - (def.guide ? 1 : 0)] : null;
      const size = Math.min(count - i, guide ? GUIDE.size : plan ? plan.size : rand.int(def.school[0], def.school[1]));
      const s = { first: i, size, center: new THREE.Vector3(), dir: new THREE.Vector3(), yOff: 0, seed: rand() * 100, speedMul: rand.range(0.8, 1.2), guide, ...(plan && household(plan.anemone, size)) };
      for (let k = 0; k < size; k++, i++) {
        this.schoolOf[i] = this.schools.length;
        const r = def.radius * Math.cbrt(rand());
        _v.set(rand.range(-1, 1), rand.range(-0.4, 0.4), rand.range(-1, 1)).normalize().multiplyScalar(r);
        this.off.set([_v.x, _v.y, _v.z], i * 3);
        // 海葵住户一户里第一条最大，往后依次变小；其余鱼在 size 上下随机
        this.scale[i] = plan ? residentScale(k, size, rand) : def.size * rand.range(0.85, 1.2);
      }
      this.schools.push(s);
    }
  }

  respawn(s, camZ, initial, vortex) {
    const { def, rand } = this;
    const z = initial ? camZ + 8 - rand() * 150 : camZ - rand.range(45, 140);
    // 一部分鱼群出现在镜头附近（近景），其余分布在两侧礁区
    const x = rand() < def.near ? rand.sign() * rand.range(NEAR_X[0], NEAR_X[1]) : rand.sign() * rand.range(4, 26);
    // 按所在区域的鱼种权重决定这群鱼是否出现（不出现的鱼群在镜头经过后再重新抽签）
    s.hidden = rand() >= (zoneAt(-z).fish[def.name] || 0);
    s.yOff = rand.range(def.yOff[0], def.yOff[1]);
    s.center.set(x, groundHeight(x, z) + s.yOff, z);
    vortex?.passAround(s.center, def.radius, 1);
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

  /**
   * 向导鱼群：跟在镜头侧前方。返回 true 表示这一帧由向导逻辑接管（不走平常的巡游）
   * - 鱼头朝实际游动方向，所以访客往回游时它们会调头跟着往回
   * - 访客停下时原地兜圈；到站时让到站点物件的另一侧；深海不跟
   */
  updateGuide(s, dt, ctx, initial) {
    const d = ctx.travel.distance;
    if (d <= GUIDE.from || zoneAt(d).light < GUIDE.minLight) { s.guiding = false; return false; }
    const cam = ctx.camera.position;
    if (!s.guiding || initial) { // 刚开始跟（或瞬移后）：从镜头前方的随机方向出现，再慢慢游过来
      const a = this.rand.range(-1.9, 1.9); // 以正前方为 0 的方位角，不会在正后方
      s.center.set(cam.x + Math.sin(a) * GUIDE.arriveFrom, cam.y + this.rand.range(-3, 2), cam.z - Math.cos(a) * GUIDE.arriveFrom);
      s.side = s.sideNow = Math.sin(a) >= 0 ? 1 : -1; // 从哪边来就跟在哪边
      s.guiding = true;
      s.hidden = false;
      s.lureT = 0;
      for (let i = s.first; i < s.first + s.size; i++) {
        for (let k = 0; k < 3; k++) { this.pos[i * 3 + k] = s.center.getComponent(k) + this.off[i * 3 + k]; this.vel[i * 3 + k] = 0; }
      }
    }
    const wantSide = ctx.avoidSide === s.side ? -s.side : s.side; // 到站时不挡站点物件
    s.sideNow += (wantSide - s.sideNow) * Math.min(1, dt * 0.8);
    const idle = 1 - ctx.travel.speed01;
    const orbit = shared.uTime.value * 0.4 + s.seed;
    _v.set(
      cam.x + GUIDE.offset[0] * s.sideNow + Math.cos(orbit) * GUIDE.orbit * idle,
      cam.y + GUIDE.offset[1],
      cam.z + GUIDE.offset[2] + Math.sin(orbit) * GUIDE.orbit * idle,
    ).sub(s.center);
    const dist = _v.length();
    const step = Math.min(dist * Math.min(1, dt * GUIDE.follow), (GUIDE.catchSpeed + Math.abs(ctx.travel.velocity)) * dt);
    if (dist > 1e-4) {
      s.center.addScaledVector(_v, step / dist);
      if (Math.hypot(_v.x, _v.z) > 1e-3) s.dir.set(_v.x, 0, _v.z).normalize();
    }
    s.speed = Math.min(step / Math.max(dt, 1e-4), 12);
    return true;
  }

  update(dt, ctx, initial, vortex) {
    const { def, pos, vel, off } = this;
    const density = ctx.quality?.density ?? 1;
    const camZ = ctx.camera.position.z;
    const normalScale = this.vortex?.normalScale(camZ) ?? 1;
    const cam = ctx.camera.position;
    const t = shared.uTime.value;

    for (const s of this.schools) {
      if (s.guide && this.updateGuide(s, dt, ctx, initial)) continue;
      if (s.home) { updateHousehold(s, dt, ctx, initial, this.rand, pos, vel); continue; }
      if (initial || s.center.z > camZ + 25 || s.center.z < camZ - 190) this.respawn(s, camZ, initial, vortex);
      // 缓慢转向，靠近边界时折返
      const turn = Math.sin(t * 0.25 + s.seed) * 0.25 * dt;
      s.dir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
      if (Math.abs(s.center.x) > 34 && Math.sign(s.dir.x) === Math.sign(s.center.x)) s.dir.x *= -1;
      // 被气泡吸引：转向气泡的位置，游到跟前就在附近打转
      if (s.lureT > 0) {
        s.lureT -= dt;
        _v.copy(s.lure).sub(s.center).setY(0);
        if (_v.length() > 1.5) s.dir.lerp(_v.normalize(), Math.min(1, dt * LURE_TURN)).normalize();
      }
      s.speed = def.speed * s.speedMul * (s.lureT > 0 ? 1.6 : 1); // 生物按自己的节奏游，不随访客滚动加速
      s.center.addScaledVector(s.dir, s.speed * dt);
      if (!(s.lureT > 0)) vortex?.passAround(s.center, def.radius, dt);
      const gy = s.lureT > 0 ? s.lure.y : groundHeight(s.center.x, s.center.z) + s.yOff;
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
      const near = ctx.pointer.proximity(_v.set(pos[i3], pos[i3 + 1], pos[i3 + 2]), FLEE_RADIUS, _away);
      let dx, dy, dz;
      if (s.home) {
        // 海葵住户：在自家海葵上停停游游，鼠标碰到就一起钻进触手中间（见 anemone-homes.js）
        steerResident(s, i, t, dt, near, ctx, this.rand, pos, _want);
        dx = _want[0]; dy = _want[1]; dz = _want[2];
      } else {
        // 朝鱼群内的目标点游
        const wob = Math.sin(t * 0.6 + i) * 0.35;
        dx = (s.center.x + off[i3] + wob - pos[i3]) * 1.1 + s.dir.x * s.speed;
        dy = (s.center.y + off[i3 + 1] + wob * 0.4 - pos[i3 + 1]) * 1.1;
        dz = (s.center.z + off[i3 + 2] - pos[i3 + 2]) * 1.1 + s.dir.z * s.speed;

        // 躲避鼠标
        if (near > 0) {
          dx += _away.x * near * FLEE_FORCE; dy += _away.y * near * FLEE_FORCE; dz += _away.z * near * FLEE_FORCE;
        }

        // 绕开镜头：离得太近时被推开
        const cx = pos[i3] - cam.x, cy = pos[i3 + 1] - cam.y, cz = pos[i3 + 2] - cam.z;
        const cd = Math.hypot(cx, cy, cz);
        const clear = CAM_CLEAR + def.body.length * this.scale[i] * CAM_CLEAR_PER_LENGTH;
        if (cd < clear && cd > 0.001) {
          const push = ((clear - cd) / cd) * CAM_FORCE;
          dx += cx * push; dy += cy * push; dz += cz * push;
        }
      }

      vel[i3] += (dx - vel[i3]) * steer;
      vel[i3 + 1] += (dy - vel[i3 + 1]) * steer;
      vel[i3 + 2] += (dz - vel[i3 + 2]) * steer;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += vel[i3 + 1] * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;

      // 不钻进海底（住户也不陷进自家海葵的口盘）：低于最小高度就托住，并去掉向下的速度
      let floor = groundHeight(pos[i3], pos[i3 + 2]) + MIN_CLEARANCE * this.scale[i];
      if (s.home) floor = Math.max(floor, homeFloor(s, pos[i3], pos[i3 + 2]));
      if (pos[i3 + 1] < floor) {
        pos[i3 + 1] = floor;
        if (vel[i3 + 1] < 0) vel[i3 + 1] = 0;
      }

      // 按整群抽稀。仍跟着群心游，恢复时不会从原地突然冲出；向导和海葵住户保留。
      const school = this.schoolOf[i];
      if (density < 1 && !s.guide && !s.home && Math.round((school + 1) * density) === Math.round(school * density)) {
        this.mesh.setMatrixAt(i, HIDDEN);
        continue;
      }

      // 朝向：平滑转向游动方向
      const hs = Math.hypot(vel[i3], vel[i3 + 2]);
      if (hs > 0.05) {
        const target = Math.atan2(-vel[i3 + 2], vel[i3]);
        let diff = target - this.yaw[i];
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.yaw[i] += diff * turnRate;
      }
      const level = Math.min(1, Math.hypot(hs, vel[i3 + 1]) / PITCH_SPEED);
      const pitch = Math.max(-0.5, Math.min(0.5, Math.atan2(vel[i3 + 1], hs + 0.001))) * level;
      // 原来的 YZX 朝向中 X 角始终为 0，直接合成偏航与俯仰，省去每条鱼的欧拉角转换。
      const sy = Math.sin(this.yaw[i] / 2), cy = Math.cos(this.yaw[i] / 2);
      const sp = Math.sin(pitch / 2), cp = Math.cos(pitch / 2);
      _q.set(sy * sp, sy * cp, cy * sp, cy * cp);
      _v.set(pos[i3], pos[i3 + 1], pos[i3 + 2]);
      _s.setScalar(this.scale[i] * (this.vortex && i < this.vortex.count ? normalScale : 1));
      _m.compose(_v, _q, _s);
      this.mesh.setMatrixAt(i, _m);
    }
    this.vortex?.draw(dt, ctx, initial, this);
    this.mesh.sync(false, ctx.details);
  }
}

/** @param {Array<{x,y,z,r,h,disk,ux,uy,uz}>} anemones 海葵（来自 reef.js：底部位置、顶部半径、高度、口盘高度、中轴方向），小丑鱼住在上面 */
export function createFishSchools(quality, anemones = []) {
  const rand = createRandom(31);
  const group = new THREE.Group();
  let vortex;
  const species = SPECIES.map((def) => {
    let count = Math.max(def.school[0], Math.round(quality.fish * def.share));
    let homes = [];
    if (def.anemone) { // 住海葵的鱼种：条数 = 向导 + 分到海葵上的住户
      const guide = def.guide ? GUIDE.size : 0;
      homes = residentPlan(anemones, count - guide, rand);
      count = guide + homes.reduce((n, p) => n + p.size, 0);
    }
    const sp = new Species(def, count, rand, homes, quality.tier === 'high');
    if (def.name === 'chromis') {
      vortex = createVortex(quality, count);
      sp.vortex = vortex;
      if (vortex) {
        // 预编译带实例颜色的同一套材质，第一次游到这里不用切换着色器。
        sp.mesh.setColorAt(0, new THREE.Color(0xffffff));
        sp.small = createSmallFish(def, vortex);
      }
    }
    group.add(sp.mesh);
    return sp;
  });
  for (const sp of species) if (sp.small) group.add(sp.small);
  let seenJump = -1;
  return {
    object: group,
    vortex,
    // 小鱼第一次出现时不再上传画布贴图。
    preload: species.filter((sp) => sp.small).map((sp) => sp.small.material.map),
    /** 在 point 冒了气泡：附近的鱼群好奇地游过来（海葵住户不离开海葵） */
    lure(point) {
      for (const sp of species) for (const s of sp.schools) {
        if (s.hidden || s.home || s.center.distanceTo(point) > LURE_RANGE) continue;
        s.lure = (s.lure || new THREE.Vector3()).copy(point);
        s.lureT = LURE_TIME;
      }
    },
    update(dt, ctx) {
      const initial = seenJump !== ctx.travel.jumps; // 首帧或瞬移后：在镜头周围重新布置
      seenJump = ctx.travel.jumps;
      species.forEach((sp) => sp.update(dt, ctx, initial, vortex));
    },
  };
}
