// 给 Three.js 标准材质注入：顶点摆动（鱼尾、海草）、海底焦散光斑、自发光保色
import { shared } from './env.js';
import { CAUSTICS_GLSL } from '../scene/caustics.js';

/**
 * @param {THREE.MeshStandardMaterial} material
 * @param {object} opts
 * @param {string} opts.key          唯一标识（用于着色器缓存）
 * @param {string} [opts.vertexHead]  顶点着色器头部额外声明
 * @param {string} [opts.vertexTransform] 修改 transformed（局部坐标）的代码
 * @param {object} [opts.uniforms]   额外 uniform
 * @param {number} [opts.selfLit]    自发光比例，让颜色在蓝色水体中保持鲜艳
 * @param {boolean} [opts.caustics]  是否接收焦散光斑
 */
export function patchMaterial(material, opts) {
  const { key, vertexHead = '', vertexTransform = '', uniforms = {}, selfLit = 0, caustics = true } = opts;
  const uSelfLit = { value: selfLit };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      uTime: shared.uTime,
      uLight: shared.uLight,
      uCaustic: shared.uCaustic,
      uSwimBoost: shared.uSwimBoost,
      uSelfLit,
    });

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime;
uniform float uSwimBoost;
varying vec3 vCWorldPos;
varying vec3 vCWorldNormal;
${vertexHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${vertexTransform}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
{
  mat4 cm = modelMatrix;
  #ifdef USE_INSTANCING
    cm = modelMatrix * instanceMatrix;
  #endif
  vCWorldPos = (cm * vec4(transformed, 1.0)).xyz;
  vCWorldNormal = normalize(mat3(cm) * objectNormal);
}`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uTime;
uniform float uLight;
uniform float uCaustic;
uniform float uSelfLit;
varying vec3 vCWorldPos;
varying vec3 vCWorldNormal;
${CAUSTICS_GLSL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * uSelfLit * (0.25 + 0.75 * uLight);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
${caustics ? `{
  float facing = clamp(vCWorldNormal.y * 0.8 + 0.25, 0.0, 1.0);
  float c = caustics(vCWorldPos.xz * 0.22, uTime * 0.6);
  reflectedLight.directDiffuse += diffuseColor.rgb * c * uCaustic * facing * 1.8;
}` : ''}`);
  };
  material.customProgramCacheKey = () => `patched-${key}`;
  return material;
}
