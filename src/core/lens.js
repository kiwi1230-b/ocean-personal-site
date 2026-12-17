// 面镜只改变海景。用归一化屏幕坐标（-1 到 1）描述镜片，中央区域保持原像素。
const CENTER = 0.34;
const WIDTH = 1 - CENTER;
const VERTICAL = 0.42; // 让两边的上下轮廓也略微弯曲
const DESKTOP = 0.155;
const MOBILE = 0.105; // 竖屏本身视野窄，少裁一点

export function lensStrength(mobile, reducedMotion) {
  return (mobile ? MOBILE : DESKTOP) * (reducedMotion ? 0.6 : 1);
}

// 屏幕 -> 原相机。与下面的着色器同一条曲线，用于鼠标射线、触屏和鱼群避让。
export function sampleLens(p, strength) {
  if (!strength || Math.abs(p.x) <= CENTER) return p;
  const t = (Math.abs(p.x) - CENTER) / WIDTH;
  const pull = strength * t * t;
  p.x -= Math.sign(p.x) * pull;
  p.y *= 1 - VERTICAL * pull;
  return p;
}

// 相机 -> 屏幕。解二次方程，让站点标签跟上物件；画面外的点按边缘斜率延伸。
export function projectLens(p, strength) {
  const d = Math.abs(p.x) - CENTER;
  if (d <= 0 || !strength) return p;
  const edge = Math.min(d, WIDTH - strength);
  const t = 2 * edge / (WIDTH + Math.sqrt(WIDTH * WIDTH - 4 * strength * edge));
  p.x = Math.sign(p.x) * (CENTER + WIDTH * (t + (d - edge) / (WIDTH - 2 * strength)));
  p.y /= 1 - VERTICAL * strength * t * t;
  return p;
}

export const LENS_GLSL = /* glsl */ `
  uniform float uLens;
  vec2 lensUV(vec2 uv) {
    vec2 p = uv * 2.0 - 1.0;
    float t = max(0.0, abs(p.x) - ${CENTER}) / ${WIDTH.toFixed(5)};
    float pull = uLens * t * t;
    return uv - 0.5 * pull * vec2(sign(p.x), ${VERTICAL} * p.y);
  }`;
