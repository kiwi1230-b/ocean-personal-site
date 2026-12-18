// 面镜只改变海景。用归一化屏幕坐标（-1 到 1）描述镜片，中央区域保持原像素。
const CENTER = 0.34;
const WIDTH = 1 - CENTER;
const VERTICAL = 0.42; // 让两边的上下轮廓也略微弯曲
const EDGE_IOR = { desktop: 1.30, mobile: 1.08 };
export const MAX_IOR = 2; // 保证 (折射率² - 1) × SLOPE_SQ < 1，最外沿仍能单调映射。
const SLOPE_SQ = 0.25; // 镜片最外沿的入射角正切平方，与窗口比例无关

export function edgeIOR(mobile, override) {
  const value = Number(override);
  return Number.isFinite(value) && value >= 1
    ? Math.min(value, MAX_IOR) : (mobile ? EDGE_IOR.mobile : EDGE_IOR.desktop);
}

// 预存边缘折射率平方与 1 的差值，供画面、射线和标签共用。?ior=1 只关折射，保留浮尘。
export function lensStrength(mobile, reducedMotion, override) {
  const edge = edgeIOR(mobile, override);
  const index = 1 + (edge - 1) * (reducedMotion ? 0.6 : 1);
  return index * index - 1;
}

// 屏幕 -> 原相机。t 从清晰区边界到屏幕两侧由 0 变到 1。
// 折射率平方为 1 + strength * t²，按折射定律求出射与入射方向的正切比。
// 位移从三次项开始，清晰区交界处的位置、斜率和曲率均连续。
export function sampleLens(p, strength) {
  const d = Math.abs(p.x) - CENTER;
  if (!strength || d <= 0) return p;
  const t2 = (d / WIDTH) ** 2;
  const ratio = 1 / Math.sqrt(1 + strength * t2 * (1 + SLOPE_SQ * t2));
  const pull = d * (1 - ratio);
  p.x -= Math.sign(p.x) * pull;
  p.y *= 1 - VERTICAL * pull;
  return p;
}

// 相机 -> 屏幕。对同一折射公式解 t² 的二次方程，让站点标签和试读触点跟上物件。
export function projectLens(p, strength) {
  const d = Math.abs(p.x) - CENTER;
  if (!strength || d <= 0) return p;
  const s = d / WIDTH;
  const edge = 1 / Math.sqrt(1 + strength * (1 + SLOPE_SQ));
  let t, pull;
  if (s > edge) {
    // 屏幕外沿切线延伸，防止离场的物件折回画面。
    const slope = (1 - strength * SLOPE_SQ) * edge ** 3;
    t = 1 + (s - edge) / slope;
    pull = WIDTH * (1 - edge);
  } else {
    const s2 = s * s;
    const a = 1 - strength * s2;
    t = Math.sqrt(2 * s2 / (a + Math.sqrt(a * a - 4 * strength * SLOPE_SQ * s2 * s2)));
    pull = WIDTH * (t - s);
  }
  p.x = Math.sign(p.x) * (CENTER + WIDTH * t);
  p.y /= 1 - VERTICAL * pull;
  return p;
}

export const LENS_GLSL = /* glsl */ `
  uniform float uLens;
  float lensOffset(vec2 uv) {
    return max(0.0, abs(uv.x * 2.0 - 1.0) - ${CENTER});
  }
  vec2 lensUV(vec2 uv) {
    float d = lensOffset(uv);
    float t = d / ${WIDTH.toFixed(5)};
    float t2 = t * t;
    float ratio = inversesqrt(1.0 + uLens * t2 * (1.0 + ${SLOPE_SQ} * t2));
    float pull = d * (1.0 - ratio);
    return uv - 0.5 * pull * vec2(sign(uv.x - 0.5), ${VERTICAL} * (2.0 * uv.y - 1.0));
  }
  #ifdef LENS_DUST
    uniform sampler2D uDustMap;
    uniform vec2 uDustScale;
    uniform vec3 uDustSun; // 镜头空间的太阳方向 xy，散光强度 z
  #endif
  vec3 lensScatter(vec3 c, vec2 uv) {
    #ifdef LENS_DUST
      float side = smoothstep(${CENTER}, 0.57, abs(uv.x * 2.0 - 1.0));
      if (side > 0.0 && uDustSun.z > 0.0) {
        float dust = texture2D(uDustMap, (uv - 0.5) * uDustScale + 0.5).r;
        // 迎光侧的浮尘泛起柔光，暗处和镜片中央仍保留原来的颜色与清晰度。
        vec2 delta = uv - 0.5 - uDustSun.xy * vec2(0.86, 0.43);
        float beam = 1.0 - 0.77 * smoothstep(0.0, 0.9, length(delta));
        float lit = smoothstep(0.12, 0.66, dot(c, vec3(0.21, 0.72, 0.07)));
        float veil = dust * side * uDustSun.z * beam * lit;
        c += (vec3(0.91, 0.98, 1.0) - 0.88 * c) * veil;
      }
    #endif
    return c;
  }`;
