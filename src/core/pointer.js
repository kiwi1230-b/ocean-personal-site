// 鼠标：屏幕坐标、平滑后的视差偏移、指向场景的射线、点击回调
import * as THREE from 'three';
import { sampleLens } from './lens.js';

export const TAP_DISTANCE = 10; // 手指滑动超过这个距离当作游动，不打开沿途站点

// 试读时鼠标移近发光的鱼，只有这一条不再受惊，其他鱼照常避让。
export function readingFish(pointer, pos) {
  return pointer.litFish?.distanceToSquared(pos) < 0.00001;
}

export class Pointer {
  constructor(dom, quality = {}) {
    this.ndc = new THREE.Vector2(0, 0); // -1 ~ 1
    const screen = new THREE.Vector2();
    // 折射改变时即使鼠标停着，也要按原来的屏幕位置更新射线。
    this.syncLens = () => sampleLens(this.ndc.copy(screen), quality.lens);
    const locate = (e) => {
      screen.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      this.syncLens();
    };
    this.screen = screen;
    this.smooth = new THREE.Vector2(0, 0); // 平滑后的值，用于镜头微移
    this.active = false; // 鼠标在画面内（触屏时为 false）
    this.raycaster = new THREE.Raycaster();
    this.clickHandlers = [];

    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      locate(e);
      this.active = true;
    });
    dom.addEventListener('pointerleave', () => { this.active = false; });
    dom.addEventListener('pointerdown', (e) => {
      locate(e);
      this.downX = e.clientX;
      this.downY = e.clientY;
      this.downAt = performance.now();
    });
    dom.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch' && Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > TAP_DISTANCE) return;
      if (performance.now() - (this.downAt || 0) < 350) this.clickHandlers.forEach((fn) => fn(this));
    });
  }

  onClick(fn) { this.clickHandlers.push(fn); }

  get ray() { return this.raycaster.ray; }

  update(dt, camera) {
    const target = this.active ? this.screen : _zero;
    this.smooth.lerp(target, 1 - Math.exp(-dt * 2.5));
    this.raycaster.setFromCamera(this.ndc, camera);
  }

  /**
   * 生物躲避鼠标用：位置 pos 离鼠标射线有多近
   * @param {THREE.Vector3} pos    生物位置
   * @param {number} radius        受惊范围（离射线多远以内会躲）；越远处范围略大，便于在远处也能"碰到"
   * @param {THREE.Vector3} out    写入"从射线指向生物"的单位方向，也就是该逃开的方向
   * @returns {number} 0 = 不受影响，1 = 正好在射线上
   */
  proximity(pos, radius, out) {
    if (!this.active || (import.meta.env?.DEV && readingFish(this, pos))) return 0;
    const ray = this.raycaster.ray;
    _d.copy(pos).sub(ray.origin);
    const along = _d.dot(ray.direction);
    if (along <= 0 || along > AVOID_MAX_DISTANCE) return 0;
    _d.addScaledVector(ray.direction, -along);
    const d = _d.length();
    const r = radius + along * AVOID_DISTANCE_GROWTH;
    if (d >= r || d < 1e-4) return 0;
    out.copy(_d).divideScalar(d);
    return 1 - d / r;
  }
}
const _zero = new THREE.Vector2();

/**
 * 位置 pos 离射线 ray 有多远（点击 / 触碰判定用，不要求鼠标悬停，触屏也能用）
 * 在身后或超过 maxDistance 返回 Infinity；越远判定略宽松（每远 1 单位减 slack）
 */
export function rayDistance(ray, pos, maxDistance = 30, slack = 0.03) {
  _d.copy(pos).sub(ray.origin);
  const along = _d.dot(ray.direction);
  if (along <= 0 || along > maxDistance) return Infinity;
  return _d.addScaledVector(ray.direction, -along).length() - along * slack;
}

const AVOID_MAX_DISTANCE = 45; // 超过这个距离的生物不躲
const AVOID_DISTANCE_GROWTH = 0.06; // 每远 1 个单位，受惊范围增加多少
const _d = new THREE.Vector3();
const _away = new THREE.Vector3();
const _p = new THREE.Vector3();

/**
 * 原地悬浮的生物（海马、水母）躲开鼠标：被碰到时慢慢漂开，鼠标走后再慢慢回到原位
 * @param {object} state  每只生物自己的状态对象，会在上面保存偏移量 state.offset
 * @param {THREE.Vector3} pos 生物当前位置（不含偏移）
 * @param {object} [opt]  push 漂开力度 / maxOffset 最远漂多远 / settle 回位快慢 / minY 漂开后不能低于的高度（如海底）
 * @returns {THREE.Vector3} 应加到位置上的偏移
 */
export function driftAway(pointer, state, pos, radius, dt, { push = 3, maxOffset = 2.5, settle = 0.4, minY = -Infinity } = {}) {
  state.offset ||= new THREE.Vector3();
  const near = pointer.proximity(_p.copy(pos).add(state.offset), radius, _away);
  if (near > 0) state.offset.addScaledVector(_away, near * push * dt).clampLength(0, maxOffset);
  else state.offset.multiplyScalar(Math.exp(-settle * dt));
  state.offset.y = Math.max(state.offset.y, minY - pos.y);
  return state.offset;
}
