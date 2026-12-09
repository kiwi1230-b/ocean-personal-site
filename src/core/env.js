// 环境：地形高度、随区域变化的水色/光照，以及所有着色器共享的 uniform
// 区域的具体参数在 core/zones.js
import * as THREE from 'three';
import { world, zoneValue, zoneColor } from './zones.js';
import { CINE } from './look.js';

export { world };
export const SURFACE_Y = 22; // 海面高度
export const CAMERA_HEIGHT = 6.5; // 镜头离海底的高度
const CAUSTIC_FLOOR = 0.25; // 光照低于这个值的区域（深海）没有焦散光斑
const HEMI_LIGHT = 1.0; // 环境光强度（低一些，暗部才沉得下去）
const SUN_LIGHT = 3.0; // 阳光强度（高一些，受光面与背光面拉开）

// 所有自定义着色器共享这些 uniform（同一个对象引用，改一次处处生效）
export const shared = {
  uTime: { value: 0 },
  uLight: { value: 1 }, // 阳光强度 0~1，随区域变暗
  uCaustic: { value: 1 }, // 焦散光斑强度
  uFogColor: { value: new THREE.Color() },
  uFogDensity: { value: 0.02 },
  uPixelRatio: { value: 1 },
  uCine: { value: 0 }, // 电影感画面（core/look.js）的程度 0~1，?look=classic 时一直是 0
  uGloom: { value: 1 }, // 电影感画面里阴影有多暗 0~1，随区域变化
  uSpot: { value: new THREE.Vector4() }, // 前方最近的站点物件：xyz 位置，w 亮起程度（试验画面的光池用，由 scene/stations.js 更新）
};

const { lerp } = THREE.MathUtils;
const DIVE_LENGTH = 28; // 从水面潜到海底附近需要游的距离
const LIFT_MAX = 20; // 途中上浮最多升高多少（深水区离水面太远，只升这么多，画面也只亮回一部分）
const _top = new THREE.Color();
let lift = 0; // 途中上浮的程度 0~1（由 ui/lift.js 设置）

/** 设置途中上浮的程度：0 贴着海底，1 升到最高 */
export function setLift(v) {
  lift = v;
}

/** 下潜进度：0 = 水面下方不远（起点，或途中上浮到顶），1 = 贴着海底 */
export function diveAt(distance) {
  const span = SURFACE_Y - 3 - (baseHeight(-distance) + CAMERA_HEIGHT); // 从海底的镜头位置到水面下方有多高
  return smoothstep(0, DIVE_LENGTH, distance) * (1 - lift * Math.min(1, LIFT_MAX / span));
}

export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// 0 = 明亮浅海，1 = 漆黑深海；z 向前为负
export function depthFactor(z) {
  return Math.min(1, (1 - zoneValue(-z, 'light')) / 0.9);
}

// 不含起伏的基础海床高度（镜头沿它移动，避免上下颠簸）
export function baseHeight(z) {
  return -zoneValue(-z, 'floor');
}

// 海底地形高度：沙丘起伏 + 两侧礁壁（左右陡峭度可不同）+ 区域下沉
export function groundHeight(x, z) {
  const d = -z;
  const dunes = zoneValue(d, 'dunes');
  let h = dunes * (
    0.9 * Math.sin(x * 0.13 + z * 0.045) +
    0.7 * Math.sin(z * 0.11 + 1.3) * Math.cos(x * 0.08) +
    0.25 * Math.sin(x * 0.5 + z * 0.37)
  );
  const side = Math.max(0, Math.abs(x) - 18);
  h += Math.pow(side, 1.35) * 0.12 * zoneValue(d, x < 0 ? 'wallL' : 'wallR');
  return h + baseHeight(z);
}

export function updateEnvironment(z, scene, lights) {
  const d = -z;
  // 电影感画面只在潜下去之后出现；水面附近用各区域原来的明亮水色（waterTop / densityTop）
  const deep = smoothstep(CINE.surface[0], CINE.surface[1], diveAt(d));
  const fog = zoneColor(d, 'water', shared.uFogColor.value).lerp(zoneColor(d, 'waterTop', _top), 1 - deep);
  const density = lerp(zoneValue(d, 'densityTop'), zoneValue(d, 'density'), deep);
  shared.uFogDensity.value = density;
  scene.fog.color.copy(fog);
  scene.fog.density = density;

  const light = zoneValue(d, 'light');
  shared.uLight.value = light;
  shared.uCaustic.value = Math.pow(Math.max(0, (light - CAUSTIC_FLOOR) / (1 - CAUSTIC_FLOOR)), 1.4); // 光照低于下限（深水）就没有光斑
  const cine = zoneValue(d, 'cine') * deep;
  shared.uCine.value = cine;
  const gloom = zoneValue(d, 'gloom');
  shared.uGloom.value = gloom;
  lights.hemi.intensity = (HEMI_LIGHT * light + 0.12) * lerp(1, CINE.hemi, cine * gloom);
  lights.sun.intensity = SUN_LIGHT * light * lerp(1, CINE.sun, cine * gloom);
}

/** 镜头离海底的高度（试验画面里压低） */
export function cameraHeight() {
  return lerp(CAMERA_HEIGHT, CINE.camHeight, shared.uCine.value);
}
