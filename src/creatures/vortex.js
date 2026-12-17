// 珊瑚花园尽头的一群海金鱼。主群借用原有实例，经过时补一层轻量小鱼。
import * as THREE from 'three';
import { world, baseHeight, smoothstep, SURFACE_Y } from '../core/env.js';
import { createRandom } from '../core/random.js';

const COUNT = { high: 348, medium: 206, low: 108 };
const SMALL = { high: 1180, medium: 820, low: 520 };
const VIEW_DISTANCE = 30;
const RADIUS = 8.95;
const TOP_RADIUS = 4.65;
const ASCENT_TIME = 44;
const SURFACE_GAP = 0.85;
const MIDWATER = 11.45; // 观察点前方中层水域，给下半幅的岩拱和海床留白
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const TAP_TIME = 0.95;
const FOLLOW = 13; // 离群后的回游力度
const DAMPING = 5.2;
const PUSH = 76;
const _aim = new THREE.Vector3();
const _delta = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _size = new THREE.Vector3();
const _rot = new THREE.Quaternion();
const _angles = new THREE.Euler(0, 0, 0, 'YZX');
const _matrix = new THREE.Matrix4();

// Y 是海底到水面的高度，X/Z 围绕竖轴旋转。每条鱼沿自己的路径上升，前后两侧游向相反。
function ascend(f, base, t, h, out) {
  // 每个高度都有完整一圈。方位独立于高度，只有单条鱼的轨迹呈螺旋。
  const a = f.angle + t * f.spin + 0.07 * Math.sin(t * 0.71 + f.phase);
  const radius = RADIUS + (TOP_RADIUS - RADIUS) * h;
  const r = radius * f.radius + 0.36 * Math.sin(3 * a + h * 5 + t * 0.47) + 0.18 * Math.cos(f.phase + t);
  const sway = 0.46 * Math.sin(6.5 * h - t * 0.18);
  out.set(
    base.x + Math.cos(a) * r + sway,
    base.y + h * (SURFACE_Y - SURFACE_GAP - base.y) + f.lift + 0.23 * Math.sin(t * 0.82 + f.phase),
    base.z + Math.sin(a) * r + 0.38 * Math.cos(h * 8 + t * 0.21),
  );
}

// 只推开射线附近的鱼，偏移与轨道分开计算。移开后它们会追上正在转动的队伍。
function scatter(f, ray, force) {
  _delta.subVectors(f.pos, ray.origin);
  const along = _delta.dot(ray.direction);
  if (along <= 0 || along > 52) return;
  _delta.addScaledVector(ray.direction, -along);
  const r = Math.min(3.2, 0.75 + along * 0.078);
  const d = _delta.length();
  if (d >= r) return;
  if (d < 0.001) _delta.set(Math.cos(f.angle), Math.sin(f.angle), 0);
  else _delta.divideScalar(d);
  f.velocity.addScaledVector(_delta, force * (1 - d / r));
}

export function createVortex(quality, available) {
  const reef = world.zones.find((z) => z.id === 'garden');
  if (!reef) return null;
  const rand = createRandom(161);
  const count = Math.min(available, COUNT[quality.tier]);
  const smallCount = SMALL[quality.tier];
  const distance = reef.end - 4;
  const view = distance - VIEW_DISTANCE;
  const base = new THREE.Vector3(1.05, baseHeight(-view) + MIDWATER, -distance);
  const fish = Array.from({ length: count + smallCount }, (_, i) => {
    const radius = 0.09 + 0.91 * Math.pow(rand(), 0.36);
    return {
      start: (i * GOLDEN_ANGLE / (Math.PI * 2)) % 1, last: 0,
      phase: rand() * Math.PI * 2, angle: rand() * Math.PI * 2,
      radius, lift: rand.range(-0.62, 0.62), spin: 0.54 - 0.22 * radius + rand.range(-0.025, 0.025),
      scale: rand.range(1.13, 1.76),
      rate: rand.range(0.94, 1.06) / ASCENT_TIME,
      pos: new THREE.Vector3(), offset: new THREE.Vector3(), velocity: new THREE.Vector3(),
      rotation: new THREE.Quaternion(),
    };
  });
  const tap = new THREE.Ray();
  let pulse = 0, active = false;

  return {
    view, count, smallCount, base,
    // 靠近观察点时缓缓抬头，继续游动后恢复原视线。
    framing(d) {
      return smoothstep(view - 20, view - 2, d) * smoothstep(distance - 4, view + 4, d);
    },
    // 附近巡游的大群从两翼绕行，避免在漩涡和观察者之间形成一道鱼墙。
    passAround(pos, radius, dt) {
      const gap = pos.z - base.z;
      if (radius < 2 || gap < -9 || gap > VIEW_DISTANCE + 10) return;
      const weight = smoothstep(-9, -1, gap) * smoothstep(VIEW_DISTANCE + 10, VIEW_DISTANCE, gap);
      const clearance = (Math.max(4, RADIUS - gap * 0.16) + radius * 0.68) * weight - Math.abs(pos.x);
      if (clearance > 0) pos.x += (pos.x < 0 ? -1 : 1) * clearance * Math.min(1, dt * 2.2);
    },
    tap(ray) {
      if (!active) return;
      tap.copy(ray);
      pulse = TAP_TIME;
    },
    // 离场和进场交接放在远处，避免一整群鱼突然出现或消失。
    normalScale(z) {
      const gap = z - base.z;
      return Math.max(smoothstep(64, 82, gap), smoothstep(-8, -24, gap));
    },
    draw(dt, ctx, jump, school) {
      const gap = ctx.camera.position.z - base.z;
      const fade = smoothstep(64, 43, gap) * smoothstep(-8, -4, gap);
      const reset = jump || !active;
      active = fade > 0;
      const density = ctx.quality.density ?? 1;
      const extra = active ? Math.round(smallCount * density) : 0;
      school.small.count = extra;
      school.small.visible = active;
      if (!active) return;
      if (reset || ctx.panelOpen) pulse = 0;
      const calm = ctx.reducedMotion ? 0.48 : 1;
      const t = ctx.time * calm;
      const limit = Math.round(count * density);
      const damping = Math.exp(-DAMPING * dt);
      const turn = 1 - Math.exp(-dt * 10);
      const force = PUSH * dt * Math.sqrt(calm);
      for (let i = 0; i < count + extra; i++) {
        const f = fish[i];
        const h = (f.start + t * f.rate) % 1;
        const entering = reset || h < f.last;
        f.last = h;
        if (entering) {
          f.velocity.setScalar(0);
          f.offset.setScalar(0);
          ascend(f, base, t - 0.02, h - f.rate * 0.02, f.pos);
        }
        ascend(f, base, t, h, _aim);
        f.velocity.addScaledVector(f.offset, -FOLLOW * dt);
        if (!ctx.panelOpen && ctx.pointer.active) scatter(f, ctx.pointer.ray, force);
        else if (pulse > 0) scatter(f, tap, force * smoothstep(0, TAP_TIME, pulse));
        f.velocity.multiplyScalar(damping);
        f.offset.addScaledVector(f.velocity, dt).clampLength(0, 3.5);
        _aim.add(f.offset);
        _aim.y = Math.min(SURFACE_Y - 0.32, _aim.y);
        _dir.subVectors(_aim, f.pos);
        f.pos.copy(_aim);
        const range = f.pos.distanceTo(ctx.camera.position);
        const ends = smoothstep(0, 0.04, h) * smoothstep(1, 0.96, h);
        const small = i >= count;
        const size = small ? f.scale * smoothstep(6, 14, range) : i < limit ? school.scale[i] * 1.85 : 0;
        const scale = fade * ends * smoothstep(1.9, 4.6, range) * size;
        if (_dir.lengthSq() > 1e-10) {
          const yaw = Math.atan2(-_dir.z, _dir.x);
          const pitch = Math.atan2(_dir.y, Math.hypot(_dir.x, _dir.z));
          _rot.setFromEuler(_angles.set(0, yaw, pitch));
          f.rotation.slerp(_rot, entering ? 1 : turn);
        }
        const mesh = small ? school.small : school.mesh;
        mesh.setMatrixAt(small ? i - count : i, _matrix.compose(f.pos, f.rotation, _size.setScalar(scale)));
      }
      school.small.instanceMatrix.needsUpdate = true;
      pulse = Math.max(0, pulse - dt);
    },
  };
}
