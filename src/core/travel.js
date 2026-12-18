// 旅程控制：滚轮 / 触摸 / 键盘 → 带惯性的前进速度与位置
import { world } from './zones.js';

const MAX_SPEED = 60;
const DAMPING = 1.6; // 越大停得越快
const SPEED_FOR_FULL_BOOST = 26; // 达到这个速度时，生物加速效果满格
const WHEEL_FORCE = 0.06; // 每单位滚轮增加的速度
// —— 到站轻吸附：慢慢漂到站点附近时被轻轻带到正好的位置；一滚轮就能离开，不会卡住 ——
const STOP_RANGE = 4; // 离站点多近开始吸附
const STOP_SPEED = 4; // 速度低于这个值才吸附（快速划过时不打扰）
const STOP_PULL = 1.4; // 吸附力度

// 焦点在网页控件上时，让浏览器处理回车、空格和翻页，不再同时操作海景。
export function isSceneKey(e) {
  if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
  if (e.target !== document.body && e.target !== document.documentElement && !(e.target instanceof HTMLCanvasElement)) return false;
  return !document.querySelector('body.is-loading, body.is-reading, .panel.is-open, .toc.is-open');
}

export class Travel {
  constructor(target = window) {
    this.distance = 0; // 已游距离 0 ~ world.length（总长由区域数量决定）
    this.velocity = 0;
    this.impulse = 0;
    this.flyTarget = null; // 短距离导航时平滑游过去的目标距离
    this.jumps = 0; // 瞬移次数
    this.stops = []; // 站点停靠距离（由 main.js 设置）
    this.listeners = new Set();

    // 在面板、目录等可滚动界面内滚动时，不带动镜头前进
    const inUi = (e) => document.body.classList.contains('is-loading')
      || (e.target instanceof Element && e.target.closest('[data-ui-scroll]'));

    target.addEventListener('wheel', (e) => {
      if (inUi(e)) return;
      // 触控板：双指捏合（缩放手势）在浏览器里是"按着 Ctrl 的滚轮"，横向滑动是 deltaX 为主——这两种都不是想前进，忽略
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16;
      else if (e.deltaMode === 2) dy *= 800;
      this.push(Math.max(-200, Math.min(200, dy)) * WHEEL_FORCE);
    }, { passive: true });

    let lastY = null;
    target.addEventListener('touchstart', (e) => {
      lastY = e.touches.length === 1 && !inUi(e) ? e.touches[0].clientY : null;
    }, { passive: true });
    target.addEventListener('touchmove', (e) => {
      if (lastY === null || e.touches.length !== 1 || inUi(e)) { lastY = null; return; }
      const y = e.touches[0].clientY;
      this.push((lastY - y) * 0.2);
      lastY = y;
    }, { passive: true });
    target.addEventListener('touchend', () => { lastY = null; });
    target.addEventListener('touchcancel', () => { lastY = null; });

    target.addEventListener('keydown', (e) => {
      if (!isSceneKey(e)) return;
      if (['ArrowDown', 'PageDown', ' '].includes(e.key)) this.push(e.key === 'PageDown' ? 12 : 5);
      if (['ArrowUp', 'PageUp'].includes(e.key)) this.push(e.key === 'PageUp' ? -12 : -5);
    });
  }

  push(amount) {
    this.flyTarget = null; // 用户手动操作时取消自动跳转
    this.impulse += amount;
    this.listeners.forEach((fn) => fn());
  }

  onInput(fn) { this.listeners.add(fn); }

  // 平滑游到指定距离（导航用）
  flyTo(distance) {
    this.flyTarget = Math.max(0, Math.min(world.length, distance));
  }

  // 瞬移到指定距离；jumps 计数变化时，各场景模块会在新位置重新布置生物
  jumpTo(distance) {
    this.distance = Math.max(0, Math.min(world.length, distance));
    this.velocity = 0;
    this.flyTarget = null;
    this.jumps++;
  }

  get z() { return -this.distance; }
  get progress() { return this.distance / world.length; }
  get speed01() { return Math.min(1, Math.abs(this.velocity) / SPEED_FOR_FULL_BOOST); }

  update(dt) {
    if (this.flyTarget !== null) {
      const diff = this.flyTarget - this.distance;
      this.velocity = Math.max(-MAX_SPEED * 1.5, Math.min(MAX_SPEED * 1.5, diff * 3));
      if (Math.abs(diff) < 0.3) this.flyTarget = null;
    } else {
      this.velocity += this.impulse;
      if (this.impulse === 0 && Math.abs(this.velocity) < STOP_SPEED) {
        for (const stop of this.stops) {
          const diff = stop - this.distance;
          if (Math.abs(diff) < STOP_RANGE) { this.velocity += diff * STOP_PULL * dt; break; }
        }
      }
      this.velocity *= Math.exp(-DAMPING * dt);
      this.velocity = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, this.velocity));
    }
    this.impulse = 0;
    this.distance += this.velocity * dt;
    if (this.distance < 0 || this.distance > world.length) {
      this.distance = Math.max(0, Math.min(world.length, this.distance));
      this.velocity *= 0.5;
    }
  }
}
