// 保留正常向量原来的归一化算法。零缩放实例、共点镜头和极点没有唯一方向。
export const UNIT_GLSL = /* glsl */ `
vec3 oceanUnit(vec3 v) {
  return normalize(dot(v, v) > 1e-20 ? v : vec3(0.0, 1.0, 0.0));
}`;

export const ANGLE_GLSL = /* glsl */ `
float oceanAngle(vec2 v) {
  if (v.x == 0.0 && v.y == 0.0) return 0.0;
  return atan(v.y, v.x);
}`;
