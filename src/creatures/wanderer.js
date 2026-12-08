// 通用"漫游者"：大型生物（海龟、蝠鲼）在镜头前方缓慢巡游，被甩到身后时在前方重新出现
import * as THREE from 'three';
import { groundHeight } from '../core/env.js';
import { zoneAt } from '../core/zones.js';

// —— 受惊逃开（鼠标碰到时）——
const FLEE_RADIUS = 3; // 默认受惊范围（可用 opt.fleeRadius 按体型调整）
const FLEE_TURN = 4; // 转向远离鼠标的快慢
const FLEE_BOOST = 3; // 受惊时速度最多变为平时的几倍（1 + 该值）
const FLEE_CALM = 0.4; // 每秒恢复平静的程度（越小逃得越久）
const FLEE_RISE = 2; // 受惊时上浮/下潜的速度
// —— 陪游（被点到时）——
const FRIEND_TIME = 16; // 陪游多少秒
const FRIEND_OFFSET = [3.4, -1.4, -8]; // 陪游时相对镜头的位置：侧面、略低、前方
const FRIEND_FOLLOW = 1.3; // 跟上镜头的快慢
const _away = new THREE.Vector3();
const _flat = new THREE.Vector3();

export class Wanderer {
  /**
   * @param {object} opt
   * @param {string} opt.kind      生物名，对应区域的 wanderers 列表（如 'turtle'）
   * @param {number} opt.speed     基础速度
   * @param {number[]} opt.height  离海底高度范围
   * @param {number[]} opt.ahead   在镜头前方多远出现
   * @param {number} opt.spreadX   左右分布范围
   * @param {number} [opt.fleeRadius] 受惊范围（体型大的设大一些）
   * @param {Function} opt.rand
   */
  constructor(object, opt) {
    this.object = object;
    this.opt = opt;
    this.dir = new THREE.Vector3();
    this.heading = 0;
    this.seed = opt.rand() * 100;
    this.active = false;
  }

  /** 开始陪游：游到镜头侧前方，跟着访客一起往前，过一会儿自己离开 */
  befriend() { this.friend = FRIEND_TIME; }

  respawn(camZ, initial) {
    const { rand, ahead, spreadX, height } = this.opt;
    const z = camZ - (initial ? rand.range(15, ahead[1]) : rand.range(ahead[0], ahead[1]));
    const x = rand.range(-spreadX, spreadX);
    this.h = rand.range(height[0], height[1]);
    this.object.position.set(x, groundHeight(x, z) + this.h, z);
    // 大致横穿或顺着前进方向游
    const a = -Math.PI / 2 + rand.range(-1.3, 1.3) + (rand() < 0.3 ? Math.PI : 0);
    this.dir.set(Math.cos(a), 0, Math.sin(a));
    this.heading = Math.atan2(-this.dir.z, this.dir.x);
    this.active = true;
    // 只在区域的 wanderers 列表包含自己时出现
    this.object.visible = zoneAt(-z).wanderers.includes(this.opt.kind);
  }

  update(dt, ctx, t) {
    const camZ = ctx.camera.position.z;
    const p = this.object.position;
    if (this.jump !== ctx.travel.jumps) { this.jump = ctx.travel.jumps; this.active = false; }
    if (this.friend > 0) {
      this.friend -= dt;
      const cam = ctx.camera.position;
      const k = Math.min(1, dt * FRIEND_FOLLOW);
      const side = p.x >= cam.x ? 1 : -1; // 留在原来那一侧
      p.x += (cam.x + FRIEND_OFFSET[0] * side - p.x) * k;
      p.y += (cam.y + FRIEND_OFFSET[1] + Math.sin(t * 0.8 + this.seed) * 0.3 - p.y) * k;
      p.z += (cam.z + FRIEND_OFFSET[2] - p.z) * k;
      this.dir.lerp(_flat.set(0, 0, -1), k).normalize(); // 头朝前进方向
      this.h = Math.max(this.opt.height[0], p.y - groundHeight(p.x, p.z)); // 离开时从当前高度接着游
      this.fright = 0;
    } else if (!this.active || p.z > camZ + 20 || p.z < camZ - this.opt.ahead[1] - 40 || Math.abs(p.x) > 45) this.respawn(camZ, !this.active);
    // 被鼠标碰到：转向远离鼠标、加速游走，并稍微上浮或下潜；之后慢慢恢复平常速度
    const near = this.object.visible && !(this.friend > 0) ? ctx.pointer.proximity(p, this.opt.fleeRadius ?? FLEE_RADIUS, _away) : 0;
    if (near > 0) {
      _flat.set(_away.x, 0, _away.z).normalize();
      this.dir.lerp(_flat, Math.min(1, near * dt * FLEE_TURN)).normalize();
      this.h = Math.max(this.opt.height[0], this.h + _away.y * near * dt * FLEE_RISE); // 下潜不低于最低游动高度，避免钻进海底
      this.fright = Math.max(this.fright || 0, near);
    }
    this.fright = Math.max(0, (this.fright || 0) - dt * FLEE_CALM);
    const speed = this.opt.speed * (1 + this.fright * FLEE_BOOST);

    this.dir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, Math.sin(t * 0.15 + this.seed) * 0.12 * dt);
    if (!(this.friend > 0)) {
      p.addScaledVector(this.dir, speed * dt);
      const targetY = groundHeight(p.x, p.z) + this.h + Math.sin(t * 0.4 + this.seed) * 0.6;
      p.y += (targetY - p.y) * Math.min(1, dt * 0.5);
    }
    const target = Math.atan2(-this.dir.z, this.dir.x);
    let d = target - this.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.heading += d * Math.min(1, dt * 2);
    this.object.rotation.set(0, this.heading, 0);
    return this.friend > 0 ? this.opt.speed * 1.6 + Math.abs(ctx.travel.velocity) * 0.2 : speed; // 陪游时按访客速度划水
  }
}
