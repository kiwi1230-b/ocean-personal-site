// 焦散光斑：阳光穿过起伏海面后在海底形成的、会流动的网状亮纹
// 原理：两层动态 Voronoi 网格的"边缘"叠加，再用正弦扭曲让线条弯曲
// 尺寸、强度、斑驳程度在 core/material-patch.js 顶部的 CAUSTIC_* 常量里调

const FAST_FOCUS = 1.12; // 减少波组后补足曲率，维持光斑的平均亮度
const FAST_SURFACE_FOCUS = 3.55; // 水面和下潜前的亮纹比深处宽
const FAST_SURFACE_SCALE = 1.35;

export const CAUSTICS_GLSL = /* glsl */ `
vec2 cPoint(vec2 p, float t) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  vec2 seed = fract(sin(p) * 43758.5453);
  return 0.5 + 0.45 * sin(t + 6.2831 * seed);
}

// 返回到最近两个细胞点距离之差：越接近 0 越靠近边缘
float cEdge(vec2 p, float t) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  // 用平方距离筛出最近的两点，保留全部九个邻居，只对最终两项开方。
  float d1 = 64.0;
  float d2 = 64.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = cPoint(i + g, t);
      vec2 delta = g + o - f;
      float d = dot(delta, delta);
      d2 = min(d2, max(d1, d));
      d1 = min(d1, d);
    }
  }
  return sqrt(d2) - sqrt(d1);
}

vec2 cWarp(vec2 p, float t) {
  return p + 0.3 * vec2(sin(p.y * 1.7 + t * 0.8), cos(p.x * 1.3 + t * 0.7));
}

// 粗细两层光斑共用同一条亮度曲线，保留亮线外沿柔和的光晕。
vec3 cLight(vec3 a, vec3 b) {
  vec3 c = exp(-a * 16.0) * 0.8 + exp(-a * 5.0) * 0.2 + 0.5 * exp(-b * 18.0);
  return c * c * 0.8;
}

float caustics(vec2 p, float t) {
  vec2 w = cWarp(p, t);
  return cLight(vec3(cEdge(w, t)), vec3(cEdge(w * 1.6 + 3.7, t * 1.3))).x;
}

#ifdef CAUSTIC_CHROMA
// 三个颜色的偏移很小。落在同一格时，三色共用九个运动点，各自保留原采样坐标。
// 跨格时仍逐色查找，边缘不会跳变。
vec3 cEdges(vec2 r, vec2 g, vec2 b, float t) {
  vec2 i = floor(g);
  vec3 fx = fract(vec3(r.x, g.x, b.x));
  vec3 fy = fract(vec3(r.y, g.y, b.y));
  vec3 d1 = vec3(64.0), d2 = vec3(64.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec2 o = offset + cPoint(i + offset, t);
      vec3 dx = o.x - fx;
      vec3 dy = o.y - fy;
      vec3 d = dx * dx + dy * dy;
      d2 = min(d2, max(d1, d));
      d1 = min(d1, d);
    }
  }
  vec3 edges = sqrt(d2) - sqrt(d1);
  if (any(notEqual(i, floor(r)))) edges.r = cEdge(r, t);
  if (any(notEqual(i, floor(b)))) edges.b = cEdge(b, t);
  return edges;
}
#endif

// 带极淡彩色边的焦散（三个颜色通道微微错开采样；错开太多会出现明显彩虹边）
vec3 causticsRGB(vec2 p, float t) {
  #ifdef CAUSTIC_CHROMA
    vec2 r = cWarp(p + vec2(0.006, 0.0), t);
    vec2 g = cWarp(p, t);
    vec2 b = cWarp(p - vec2(0.006, 0.0), t);
    vec3 a = cEdges(r, g, b, t);
    vec3 fine = cEdges(r * 1.6 + 3.7, g * 1.6 + 3.7, b * 1.6 + 3.7, t * 1.3);
    return cLight(a, fine);
  #else
    return vec3(caustics(p, t));
  #endif
}
`;

// 折射版焦散（近看用，试验画面 core/look.js 在用）：把水面当成几组方向、疏密不同的波浪叠在一起，
// 阳光穿过波面后在海底有的地方汇聚、有的地方散开，按光线被"挤"了多少倍来算亮度。
// 亮线天然是弯的、粗细不匀、时断时续，不像网格版那样近看是一块块直边地砖
// focus：汇聚强度（越大亮线越多越细）；spread：红绿蓝三色折射的差别（亮线边缘的彩边）
export const CAUSTICS_WAVE_GLSL = /* glsl */ `
vec3 causticsWave(vec2 p, float t, float focus, float spread) {
  // 先把坐标揉一揉，波峰线才不是笔直的
  p += 0.35 * vec2(sin(p.y * 0.9 + t * 0.31), cos(p.x * 0.8 - t * 0.27));
  #ifndef FAST_CAUSTICS
  p += 0.12 * vec2(sin(p.y * 2.3 - t * 0.5), cos(p.x * 2.1 + t * 0.45));
  #endif
  // 波面弯曲程度（二阶导数）的三个分量，逐组波累加。每组波：方向 (dx, dy)、疏密 k、强弱 a、快慢 w、起始相位 ph
  float hxx = 0.0, hxy = 0.0, hyy = 0.0;
  #define C_WAVE(dx, dy, k, a, w, ph) { float s = (a) * sin(((dx) * p.x + (dy) * p.y) * (k) + t * (w) + (ph)); hxx -= s * (dx) * (dx); hxy -= s * (dx) * (dy); hyy -= s * (dy) * (dy); }
  C_WAVE(0.985, 0.174, 2.1, 0.30, 1.1, 0.0)
  C_WAVE(-0.342, 0.940, 2.7, 0.30, -0.9, 1.7)
  C_WAVE(0.707, 0.707, 3.6, 0.28, 1.3, 4.1)
  C_WAVE(-0.809, 0.588, 4.4, 0.27, 1.7, 2.6)
  #ifndef FAST_CAUSTICS
  C_WAVE(0.259, -0.966, 5.3, 0.25, -1.5, 5.3)
  C_WAVE(0.921, -0.391, 6.4, 0.23, 2.1, 0.9)
  C_WAVE(0.174, 0.985, 7.7, 0.20, -1.9, 3.3)
  #else
  focus *= ${FAST_FOCUS};
  spread = 0.0;
  #endif
  // 一小束光落到海底后面积变成原来的 det 倍：det 越接近 0，光越集中、越亮
  vec3 d = focus * vec3(1.0 + spread, 1.0, 1.0 - spread);
  vec3 det = 1.0 + d * (hxx + hyy) + d * d * (hxx * hyy - hxy * hxy);
  // 亮线：det 过零的地方。线宽至少一个多像素（远处的线自动变宽变淡，不会闪烁），外面再罩一层很淡的光晕
  vec3 a = abs(det);
  float w = max(fwidth(det.g) * 1.2, 0.07);
  return 1.3 * exp(-a / w) * (0.07 / w) + 0.2 * exp(-a * 3.5);
}
`;

// 中低档共用四组波，省掉双层 Voronoi 的邻格查找和红蓝两次额外采样。
export const CAUSTICS_FAST_GLSL = /* glsl */ `
#define FAST_CAUSTICS
${CAUSTICS_WAVE_GLSL}
float caustics(vec2 p, float t) {
  return causticsWave(p * ${FAST_SURFACE_SCALE}, t, ${FAST_SURFACE_FOCUS}, 0.0).g;
}
vec3 causticsRGB(vec2 p, float t) { return vec3(caustics(p, t)); }
`;

// 三维值噪声：用于沙粒、珊瑚孔洞等细节
export const NOISE_GLSL = /* glsl */ `
float nHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(nHash(i), nHash(i + vec3(1, 0, 0)), f.x),
                 mix(nHash(i + vec3(0, 1, 0)), nHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(nHash(i + vec3(0, 0, 1)), nHash(i + vec3(1, 0, 1)), f.x),
                 mix(nHash(i + vec3(0, 1, 1)), nHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;
