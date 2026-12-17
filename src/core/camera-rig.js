// 镜头：沿旅程前进 + 静止时的轻微漂浮 + 游动时的划水起伏 + 鼠标视差 + 速度感（视野变宽）
import { rhythmAt, world } from './zones.js';
import { baseHeight, cameraHeight, diveAt, CAMERA_HEIGHT, SURFACE_Y, smoothstep, shared } from './env.js';
import { CINE } from './look.js';
import { sampleLens } from './lens.js';

const BASE_FOV = 60; // 横屏的竖直视野角
const MAX_FOV = 85; // 竖屏时最多放宽到多少
const MIN_H_FOV = 58; // 竖屏时希望保留的水平视野角（让两侧站点物件不出画）

// 竖屏（手机）时加大竖直视野，保证水平方向看得够宽
function baseFov(aspect, horizontal = MIN_H_FOV, maximum = MAX_FOV) {
  const rad = Math.PI / 180;
  const needed = (2 * Math.atan(Math.tan((horizontal * rad) / 2) / aspect)) / rad;
  return Math.min(maximum, Math.max(BASE_FOV, needed));
}
const PATH_SWAY = 0.9; // 路线左右摆幅：镜头略微让到礁石主体的对侧
const LOOK_LEAN = 0.07; // 镜头朝礁石主体一侧偏转的角度（弧度）
// —— 聚焦：打开某个板块时，镜头转向并靠近它的物件 ——
const FOCUS_SPEED = 2.2; // 转过去 / 转回来的快慢
const FOCUS_DOLLY = 0.4; // 朝物件靠近的比例（0 不动，1 贴到物件上）
const FOCUS_DROP = 1.6; // 聚焦时镜头下降多少
const FOCUS_LIFT = 1.2; // 视线对准物件上方多高
const FOCUS_ASPECT = [0.16, 0.6]; // 左侧海景从竖窄到宽敞，逐渐恢复完整的推镜幅度
// —— 结尾：快到终点时镜头慢慢仰起，看向那道通往水面的光柱 ——
const END_RANGE = 26; // 离终点多远开始仰头
const END_LOOK_UP = 0.36; // 到终点时仰起的角度（弧度）
const VORTEX_PITCH = 0.205; // 从近海床的观察点看向双环中段
const VORTEX_RISE = 0.16; // 游近时再抬头一点，随后从鱼群下方经过
const VORTEX_FOV = 62;
const VORTEX_H_FOV = 52;
const VORTEX_MAX_FOV = 100;

export function createCameraRig(camera, travel, pointer, quality, vortex) {
  const calm = quality.reducedMotion ? 0.25 : 1;
  let stroke = 0; // 划水节奏相位，随游过的距离推进
  let swim = 0; // 平滑后的游动强度 0~1
  let focus = null; // 聚焦目标位置（Vector3）或 null
  let focusW = 0; // 平滑后的聚焦程度 0~1
  let shift = 0, targetShift = 0; // 面板左侧可见区域的中心偏移量
  let approach = 1, targetApproach = 1;
  let focusX = 0, focusY = 0, focusZ = 0; // 记住最后的目标，转回来时仍朝它过渡

  return {
    /** 聚焦到某个位置；传 null 取消 */
    setFocus(target) { focus = target; },
    setPanelWidth(width) {
      // 把屏幕上的空白区中心换算到面镜变形前的相机坐标，手机全屏阅读时不偏转。
      const share = width / window.innerWidth;
      targetShift = share < 1 ? sampleLens({ x: share, y: 0 }, quality.lens).x : 0;
      const aspect = (window.innerWidth - width) / window.innerHeight;
      targetApproach = share < 1 ? smoothstep(FOCUS_ASPECT[0], FOCUS_ASPECT[1], aspect) : 1;
      if (focusW < 0.001 || quality.reducedMotion) {
        shift = targetShift;
        approach = targetApproach;
      }
    },
    update(dt, t) {
      const z = travel.z;
      swim += (travel.speed01 - swim) * Math.min(1, dt * 2.5);
      stroke += Math.abs(travel.velocity) * dt * 0.22;

      // 静止时：多个慢正弦叠加，像悬浮在水中随水流轻轻晃动
      const driftX = (Math.sin(t * 0.31) * 0.35 + Math.sin(t * 0.17 + 1.3) * 0.25) * calm;
      const driftY = (Math.sin(t * 0.43) * 0.28 + Math.sin(t * 0.23 + 2.1) * 0.18) * calm;
      // 游动时：一下一下划水的起伏与左右摆
      const strokeY = Math.sin(stroke * 2) * 0.32 * swim * calm;
      const strokeX = Math.sin(stroke) * 0.28 * swim * calm;

      // 起点在水面下方不远，往前游的过程中潜到海底附近
      const dive = diveAt(travel.distance);
      const cine = shared.uCine.value; // 电影感程度：水面附近为 0，潜下去后升到 1
      const height = cameraHeight();
      const y = SURFACE_Y - 3 + (baseHeight(z) + height - (SURFACE_Y - 3)) * dive;
      const lean = rhythmAt(travel.distance).lean * dive; // 这一段礁石主体在哪一侧（-1 左 ~ 1 右）
      camera.position.set(driftX + strokeX - lean * PATH_SWAY, y + driftY + strokeY, z);

      // 下潜时镜头随坡度低头；在水面附近略微俯视
      const slope = (baseHeight(z - 6) - baseHeight(z + 6)) / 12;
      const pitch = -0.06 + Math.atan(slope) * 0.9 - (1 - dive) * 0.18 + CINE.pitch * cine * dive;
      const parallax = quality.reducedMotion ? 0.3 : 1;
      let yaw = -lean * LOOK_LEAN - pointer.smooth.x * 0.13 * parallax + Math.sin(t * 0.21) * 0.03 * calm + Math.sin(stroke) * 0.015 * swim;
      let tilt = pitch + pointer.smooth.y * 0.08 * parallax + Math.sin(t * 0.27 + 0.7) * 0.022 * calm - Math.cos(stroke * 2) * 0.012 * swim;

      tilt += smoothstep(world.length - END_RANGE, world.length, travel.distance) * END_LOOK_UP;
      const lift = (vortex?.framing(travel.distance) ?? 0) * (1 - focusW);
      if (lift > 0) {
        const rise = VORTEX_RISE * smoothstep(vortex.view, vortex.view + 10, travel.distance);
        tilt += (VORTEX_PITCH + rise - pitch) * lift;
        // 正在拨鱼时减弱横向视差，避免手指和鱼群在窄屏上错开。
        yaw += (lean * LOOK_LEAN + pointer.smooth.x * 0.08 * parallax) * lift;
      }

      // 聚焦：位置朝物件靠近并下降，视线转向物件；宽屏时再偏一点，让物件落在面板左边的空处
      if (focus) { focusX = focus.x; focusY = focus.y; focusZ = focus.z; }
      focusW += ((focus ? 1 : 0) - focusW) * Math.min(1, dt * FOCUS_SPEED);
      if (focusW > 0.001) {
        const adjust = Math.min(1, dt * FOCUS_SPEED * 2);
        shift += (targetShift - shift) * adjust;
        approach += (targetApproach - approach) * adjust;
        const p = camera.position;
        const k = focusW * approach * (FOCUS_DOLLY + (CINE.focusDolly - FOCUS_DOLLY) * cine);
        p.set(p.x + (focusX - p.x) * k, p.y - focusW * FOCUS_DROP * (height / CAMERA_HEIGHT), p.z + (focusZ - p.z) * k); // 镜头本来就低时少降一些，免得钻进沙里
        const dx = focusX - p.x, dy = focusY + FOCUS_LIFT - p.y, dz = focusZ - p.z;
        // 低头时视线比水平距离长，按俯角修正侧向取景。
        const lookPitch = Math.atan2(dy, Math.hypot(dx, dz));
        const side = Math.atan2(shift * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect, Math.cos(lookPitch));
        yaw += (Math.atan2(-dx, -dz) - side - yaw) * focusW;
        tilt += (lookPitch - tilt) * focusW;
      }
      camera.rotation.y = yaw;
      camera.rotation.x = tilt;
      camera.rotation.z = (Math.sin(t * 0.19) * 0.014 + Math.sin(stroke) * 0.025 * swim) * calm;

      // 速度感：游得越快视野越宽
      const normalFov = baseFov(camera.aspect) + (CINE.fov - BASE_FOV) * cine;
      const wide = lift > 0 ? Math.max(VORTEX_FOV, baseFov(camera.aspect, VORTEX_H_FOV, VORTEX_MAX_FOV)) : 0;
      const fov = normalFov + Math.max(0, wide - normalFov) * lift + swim * 9 * calm;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    },
  };
}
