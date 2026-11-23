// 环境：旅程长度、地形高度、随深度变化的水色/光照，以及所有着色器共享的 uniform
import * as THREE from 'three';

export const TRAVEL_LENGTH = 820; // 可游动的总距离（世界单位），终点在深海
export const SURFACE_Y = 22; // 海面高度
export const CAMERA_HEIGHT = 6.5; // 镜头离海底的高度
const DEEP_START = 480; // 从这里开始下潜
const DEEP_END = 800; // 到这里完全进入深海
const DEEP_DROP = 48; // 下潜的深度

// 所有自定义着色器共享这些 uniform（同一个对象引用，改一次处处生效）
export const shared = {
  uTime: { value: 0 },
  uLight: { value: 1 }, // 阳光强度 0~1，随深度变暗
  uCaustic: { value: 1 }, // 焦散光斑强度
  uSwimBoost: { value: 0 }, // 游速加成 0~1，滚动越快越大
  uFogColor: { value: new THREE.Color() },
  uFogDensity: { value: 0.02 },
  uPixelRatio: { value: 1 },
};

export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// 0 = 浅海，1 = 深海；z 向前为负
export function depthFactor(z) {
  return smoothstep(DEEP_START, DEEP_END, -z);
}

// 不含起伏的基础海床高度（镜头沿它移动，避免上下颠簸）
export function baseHeight(z) {
  return -DEEP_DROP * depthFactor(z);
}

// 海底地形高度：沙丘起伏 + 两侧礁壁 + 深海下潜
export function groundHeight(x, z) {
  let h =
    0.9 * Math.sin(x * 0.13 + z * 0.045) +
    0.7 * Math.sin(z * 0.11 + 1.3) * Math.cos(x * 0.08) +
    0.25 * Math.sin(x * 0.5 + z * 0.37);
  const side = Math.max(0, Math.abs(x) - 18);
  h += Math.pow(side, 1.35) * 0.12;
  return h + baseHeight(z);
}

// 三段水色：浅海清透宝石蓝 → 中层湛蓝 → 深海藏青
const FOG_SHALLOW = new THREE.Color('#0d96d8');
const FOG_MID = new THREE.Color('#0857a6');
const FOG_DEEP = new THREE.Color('#020d28');

export function updateEnvironment(z, scene, lights) {
  const df = depthFactor(z);
  const fog = shared.uFogColor.value;
  if (df < 0.5) fog.lerpColors(FOG_SHALLOW, FOG_MID, df * 2);
  else fog.lerpColors(FOG_MID, FOG_DEEP, (df - 0.5) * 2);

  const density = 0.0125 + df * 0.022;
  shared.uFogDensity.value = density;
  scene.fog.color.copy(fog);
  scene.fog.density = density;

  const light = 1 - df * 0.92;
  shared.uLight.value = light;
  shared.uCaustic.value = Math.pow(light, 1.6);
  lights.hemi.intensity = 1.3 * light + 0.12;
  lights.sun.intensity = 2.4 * light;
}
