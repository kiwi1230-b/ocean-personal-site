// 给 Three.js 标准材质注入：顶点动画（鱼尾、海草）、海底焦散光斑（受阴影遮挡）、表面细节、自发光保色
import * as THREE from 'three';
import { shared } from './env.js';
import { ANGLE_GLSL, UNIT_GLSL } from './shader-guards.js';
import { CAUSTICS_GLSL, CAUSTICS_WAVE_GLSL, CAUSTICS_FAST_GLSL, NOISE_GLSL } from '../scene/caustics.js';
import { LOOK_ON, POOL_GLSL, poolApplyGlsl, causticLookGlsl } from './look.js';

// —— 焦散光斑参数 ——
const CAUSTIC_SCALE = 0.42; // 光斑网格密度：越大网格越小越细（原 0.22 网格过大，像龟裂地砖）
const CAUSTIC_STRENGTH = 1.7; // 光斑亮度
const CAUSTIC_PATCH = 0.65; // 斑驳程度 0~1：越大，光斑越成片出现、中间夹着暗处，不再均匀铺满

// —— 水下色彩衰减 ——
// 海水会先吸收红光、再吸收绿光：物体离镜头越远，红橙色越先消失，整体偏蓝绿。
// 所有经过 patchMaterial 的物体都按同一规律变色，这是画面统一色调、分出远近主次的关键
const ABSORB = [0.022, 0.006, 0.003]; // 每个世界单位吸收多少红 / 绿 / 蓝（越大，该颜色在远处消失得越快）

// 全局设置：由 main.js 根据画质设定
export const patchSettings = { chroma: true, fastCaustics: false };

// Three 会区分贴图类型、实例颜色和宏定义。这里只区分注入的代码，避免为每条鱼和每种珊瑚重复编译。
const programIds = new Map();
function patchProgram(...parts) {
  const signature = JSON.stringify(parts);
  if (!programIds.has(signature)) programIds.set(signature, `ocean-${programIds.size}`);
  return programIds.get(signature);
}

// 把方向光的阴影值记下来，让焦散在阴影里也变暗
const SHADOW_LINE = /directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap[^;]*);/;

// 海草的空位和正好淡出的鱼会缩放到零。只让法线计算避开零除，顶点位置仍按原矩阵折叠。
const INSTANCE_NORMAL = THREE.ShaderChunk.defaultnormal_vertex.replace(
  /transformedNormal \/= (vec3\( dot\( im[^;]+);/, 'transformedNormal /= max($1, vec3(1e-20));',
);
const NORMAL = THREE.ShaderChunk.normal_vertex.replaceAll('normalize(', 'oceanUnit(');
// 正交太阳投影只有第零层。通过视锥边界的片元不能在条件分支里隐式求纹理导数。
const PCF = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  /texture\( shadowMap, (vec3\( shadowCoord\.xy [^\n]*?shadowCoord\.z \)) \)/g, 'textureLod( shadowMap, $1, 0.0 )',
);

/**
 * @param {THREE.MeshStandardMaterial} material
 * @param {object} opts
 * @param {string} opts.key              材质标识（用于沿途试读的发光效果）
 * @param {string} [opts.vertexHead]     顶点着色器头部额外声明
 * @param {string} [opts.vertexTransform] 修改 transformed（局部坐标）的代码
 * @param {string} [opts.fragmentHead]   片元着色器头部额外声明
 * @param {string} [opts.fragmentColor]  修改 diffuseColor 的代码（可用 vCWorldPos、vnoise）
 * @param {object} [opts.uniforms]       额外 uniform
 * @param {number} [opts.selfLit]        自发光比例，让颜色在蓝色水体中保持鲜艳
 * @param {number} [opts.caustics]       焦散强度倍数，0 为关闭
 * @param {number} [opts.shade]          试验画面（core/look.js）里，阴影对这个材质的影响 0~1（鱼在水中游，不该像海底那样全黑）
 */
export function patchMaterial(material, opts) {
  const { key, vertexHead = '', vertexTransform = '', fragmentHead = '', fragmentColor = '', uniforms = {}, selfLit = 0, caustics = 1, shade = 1 } = opts;
  const uSelfLit = { value: selfLit };
  const { chroma, fastCaustics } = patchSettings;
  if (chroma && !fastCaustics) material.defines = { ...material.defines, CAUSTIC_CHROMA: '' };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      uTime: shared.uTime,
      uLight: shared.uLight,
      uCaustic: shared.uCaustic,
      uCine: shared.uCine,
      uGloom: shared.uGloom,
      uSpot: shared.uSpot,
      uSelfLit,
    });

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
${UNIT_GLSL}
uniform float uTime;
varying vec3 vCWorldPos;
varying vec3 vCWorldNormal;
${vertexHead}`)
      .replace('#include <defaultnormal_vertex>', INSTANCE_NORMAL)
      .replace('#include <normal_vertex>', NORMAL)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${vertexTransform}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
{
  mat4 cm = modelMatrix;
  #ifdef USE_INSTANCING
    cm = modelMatrix * instanceMatrix;
  #endif
  vCWorldPos = (cm * vec4(transformed, 1.0)).xyz;
  vCWorldNormal = oceanUnit(mat3(cm) * objectNormal);
}`);

    const lightsBegin = THREE.ShaderChunk.lights_fragment_begin.replace(
      SHADOW_LINE,
      '{ float sh_ = $1; directLight.color *= sh_; cShadow = sh_; }',
    );

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <shadowmap_pars_fragment>', PCF)
      .replace('#include <common>', `#include <common>
${UNIT_GLSL}
${ANGLE_GLSL}
uniform float uTime;
uniform float uLight;
uniform float uCaustic;
uniform float uSelfLit;
varying vec3 vCWorldPos;
varying vec3 vCWorldNormal;
${fastCaustics ? CAUSTICS_FAST_GLSL : CAUSTICS_GLSL}
${NOISE_GLSL}
${LOOK_ON && !fastCaustics ? CAUSTICS_WAVE_GLSL : ''}
${POOL_GLSL}
${fragmentHead}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
${fragmentColor}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * uSelfLit * (0.25 + 0.75 * uLight);`)
      .replace('#include <lights_fragment_begin>', `float cShadow = 1.0;
${lightsBegin}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
${caustics ? `{
  float facing = clamp(vCWorldNormal.y * 0.8 + 0.25, 0.0, 1.0);
  ${causticLookGlsl(CAUSTIC_SCALE)}
  // 大尺度缓慢流动的明暗斑块，让光斑有强有弱
  float patchy = smoothstep(0.2, 0.75, vnoise(vec3(vCWorldPos.xz * 0.06, uTime * 0.05)));
  c *= mix(1.0, 0.15 + 1.2 * patchy, ${CAUSTIC_PATCH.toFixed(2)});
  reflectedLight.directDiffuse += diffuseColor.rgb * c * uCaustic * facing * (0.25 + 0.75 * cShadow) * ${(CAUSTIC_STRENGTH * caustics).toFixed(2)};
}` : ''}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>${poolApplyGlsl(shade)}`) // 试验画面的光池（平时为空）
      .replace('#include <fog_fragment>', `#ifdef USE_FOG
  gl_FragColor.rgb *= exp(-vFogDepth * vec3(${ABSORB.map((v) => v.toFixed(4)).join(', ')}));
#endif
#include <fog_fragment>`);
    patchSettings.dream?.(shader, key);
  };
  // 长度、自发光等 uniform 仍按材质独立更新。试读补丁在材质创建之后注册，编译时再判断。
  const program = patchProgram(chroma, fastCaustics, vertexHead, vertexTransform, fragmentHead, fragmentColor, caustics, shade);
  material.customProgramCacheKey = () => patchSettings.dream
    ? `${program}-${patchSettings.dreamKey(key)}`
    : program;
  return material;
}
