// 珊瑚花园尽头的两股蓝色鱼群，复用青蓝色雀鲷，经过时才绘制补充的小鱼。
import * as THREE from 'three';
import { world, baseHeight, smoothstep, SURFACE_Y } from '../core/env.js';
import { createRandom } from '../core/random.js';
import { uploadInstances } from '../core/instance-upload.js';
import { readingFish } from '../core/pointer.js';
import { createOrbit, SPAN } from './fish-knot.js';

const COUNT = { high: 348, medium: 206, low: 108 };
const SMALL = { high: 1180, medium: 820, low: 520 };
const VIEW_DISTANCE = 30;
const MIDWATER = 16.8; // 三叶结中心，给下半幅的岩拱和海床留白
const SIZE = { high: 1, medium: 1.08, low: 1.18 };
const CROSS_SECTION = { high: 1, medium: 0.95, low: 0.86 };
const BLUE = [new THREE.Color(0.34, 0.44, 1.65), new THREE.Color(0.84, 0.98, 2.45)];
const NATURAL = new THREE.Color(0xffffff);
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
  const orbit = createOrbit(), previous = createOrbit();
  const sizeFactor = SIZE[quality.tier];
  // 两股相差一圈，主鱼和小鱼都交替分配。用实心圆截面保留鱼群厚度。
  const fish = Array.from({ length: count + smallCount }, (_, i) => {
    const radius = Math.sqrt(rand()) * CROSS_SECTION[quality.tier];
    const theta = rand() * 2 * Math.PI;
    return {
      angle: (Math.floor(i / 2) * GOLDEN_ANGLE) % (2 * Math.PI) + (i % 2) * 2 * Math.PI,
      phase: rand() * Math.PI * 2,
      lane: Math.cos(theta) * radius, depth: Math.sin(theta) * radius,
      scale: rand.range(1.44, 2.03),
      pos: new THREE.Vector3(), offset: new THREE.Vector3(), velocity: new THREE.Vector3(),
      rotation: new THREE.Quaternion(),
    };
  });
  const tap = new THREE.Ray();
  let pulse = 0, active = false, previousCount = 0;

  return {
    view, count, smallCount, base,
    // 靠近观察点时缓缓抬头，继续游动后恢复原视线。
    framing(d) {
      return smoothstep(view - 20, view - 2, d) * smoothstep(distance - 4, view + 8, d);
    },
    // 附近巡游的大群从两翼绕行，避免挡住三叶结。
    passAround(pos, radius, dt) {
      const gap = pos.z - base.z;
      if (radius < 2 || gap < -9 || gap > VIEW_DISTANCE + 10) return;
      const weight = smoothstep(-9, -1, gap) * smoothstep(VIEW_DISTANCE + 10, VIEW_DISTANCE, gap);
      const clearance = (Math.max(4, SPAN - gap * 0.16) + radius * 0.68) * weight - Math.abs(pos.x);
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
      const visible = fade > 0;
      const reset = jump || !active;
      // 两套造型都完全淡出时换色，离开后其他区域的雀鲷恢复原图。
      if (active !== visible) {
        for (let i = 0; i < count; i++) school.mesh.setColorAt(i, visible ? BLUE[i % 2] : NATURAL);
      }
      active = visible;
      const density = ctx.quality.density ?? 1;
      const extra = active ? Math.round(smallCount * density) : 0;
      school.small.count = extra;
      school.small.visible = active;
      if (!active) return;
      if (reset || ctx.panelOpen) pulse = 0;
      const calm = ctx.reducedMotion ? 0.25 : 1;
      const t = ctx.time * calm;
      orbit.update(t);
      if (reset || extra > previousCount) previous.update(t - 0.02);
      const limit = Math.round(count * density);
      const damping = Math.exp(-DAMPING * dt);
      const turn = 1 - Math.exp(-dt * 10);
      const force = PUSH * dt * Math.sqrt(calm);
      for (let i = 0; i < count + extra; i++) {
        const f = fish[i];
        const entering = reset || i >= count + previousCount;
        if (entering) {
          f.velocity.setScalar(0);
          f.offset.setScalar(0);
          previous.position(f, base, f.pos);
        }
        orbit.position(f, base, _aim);
        f.velocity.addScaledVector(f.offset, -FOLLOW * dt);
        if (!ctx.panelOpen && ctx.pointer.active) {
          if (!import.meta.env?.DEV || !readingFish(ctx.pointer, f.pos)) scatter(f, ctx.pointer.ray, force);
        } else if (pulse > 0) scatter(f, tap, force * smoothstep(0, TAP_TIME, pulse));
        f.velocity.multiplyScalar(damping);
        f.offset.addScaledVector(f.velocity, dt).clampLength(0, 3.5);
        _aim.add(f.offset);
        _aim.y = Math.min(SURFACE_Y - 0.32, _aim.y);
        _dir.subVectors(_aim, f.pos);
        f.pos.copy(_aim);
        const range = f.pos.distanceTo(ctx.camera.position);
        const small = i >= count;
        const size = small ? f.scale * smoothstep(6, 14, range) : i < limit ? school.scale[i] * 2.44 : 0;
        const scale = sizeFactor * fade * smoothstep(1.9, 4.6, range) * size;
        if (_dir.lengthSq() > 1e-10) {
          const yaw = Math.atan2(-_dir.z, _dir.x);
          const pitch = Math.atan2(_dir.y, Math.hypot(_dir.x, _dir.z));
          _rot.setFromEuler(_angles.set(0, yaw, pitch));
          f.rotation.slerp(_rot, entering ? 1 : turn);
        }
        const mesh = small ? school.small : school.mesh;
        mesh.setMatrixAt(small ? i - count : i, _matrix.compose(f.pos, f.rotation, _size.setScalar(scale)));
      }
      uploadInstances(school.small.instanceMatrix, 0, extra);
      previousCount = extra;
      pulse = Math.max(0, pulse - dt);
    },
  };
}
