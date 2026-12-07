// 焦散光斑：阳光穿过起伏海面后在海底形成的、会流动的网状亮纹
// 原理：两层动态 Voronoi 网格的"边缘"叠加，再用正弦扭曲让线条弯曲
// 尺寸、强度、斑驳程度在 core/material-patch.js 顶部的 CAUSTIC_* 常量里调

export const CAUSTICS_GLSL = /* glsl */ `
vec2 cHash(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}

// 返回到最近两个细胞点距离之差：越接近 0 越靠近边缘
float cEdge(vec2 p, float t) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = cHash(i + g);
      o = 0.5 + 0.45 * sin(t + 6.2831 * o);
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; }
      else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}

float caustics(vec2 p, float t) {
  vec2 w = p + 0.3 * vec2(sin(p.y * 1.7 + t * 0.8), cos(p.x * 1.3 + t * 0.7));
  float a = cEdge(w, t);
  float b = cEdge(w * 1.6 + 3.7, t * 1.3);
  // 细亮线 + 一圈柔和的光晕，避免硬边网格像龟裂的地砖
  float c = exp(-a * 16.0) * 0.8 + exp(-a * 5.0) * 0.2 + 0.5 * exp(-b * 18.0);
  return c * c * 0.8;
}

// 带极淡彩色边的焦散（三个颜色通道微微错开采样；错开太多会出现明显彩虹边）
vec3 causticsRGB(vec2 p, float t) {
  #ifdef CAUSTIC_CHROMA
    return vec3(caustics(p + vec2(0.006, 0.0), t), caustics(p, t), caustics(p - vec2(0.006, 0.0), t));
  #else
    return vec3(caustics(p, t));
  #endif
}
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
