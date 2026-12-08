// 后期：景深（高画质）、环境遮蔽（高画质）、泛光（高/中画质）、统一调色（有后期时都开）
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const DofShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.1 },
    uFar: { value: 400 },
    uFocus: { value: 14 }, // 清晰距离
    uRange: { value: 50 }, // 超过清晰距离多远后达到最大模糊
    uMaxBlur: { value: 6 }, // 最大模糊半径（像素）
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform sampler2D tDepth;
    uniform vec2 uResolution; uniform float uNear; uniform float uFar;
    uniform float uFocus; uniform float uRange; uniform float uMaxBlur;
    varying vec2 vUv;
    float linDepth(vec2 uv) {
      float z = textureLod(tDepth, uv, 0.0).x * 2.0 - 1.0;
      return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
    }
    float coc(float z) {
      float far = clamp((z - uFocus) / uRange, 0.0, 1.0);
      float near = clamp((uFocus * 0.3 - z) / (uFocus * 0.3), 0.0, 1.0) * 0.7;
      return max(far, near);
    }
    void main() {
      float c = coc(linDepth(vUv));
      vec4 col = texture2D(tDiffuse, vUv);
      if (c < 0.02) { gl_FragColor = col; return; }
      float total = 1.0;
      float r = c * uMaxBlur;
      for (int i = 0; i < 16; i++) {
        float a = float(i) * 2.39996;
        float rr = sqrt(float(i) + 0.5) / 4.0;
        vec2 uv = vUv + vec2(cos(a), sin(a)) * rr * r / uResolution;
        float w = max(0.15, coc(linDepth(uv)));
        col += textureLod(tDiffuse, uv, 0.0) * w;
        total += w;
      }
      gl_FragColor = col / total;
    }`,
};

class DofPass extends ShaderPass {
  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    this.uniforms.tDepth.value = readBuffer.depthTexture;
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

// 环境遮蔽只该作用于实心物体：光束、气泡、水母等半透明物体和背景穹顶不参与计算，否则会在它们边缘算出黑边
class SolidOnlyGTAOPass extends GTAOPass {
  _overrideVisibility() {
    super._overrideVisibility();
    this.scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (o.visible && (o.userData.noAO || mats.some((m) => m?.transparent))) {
        o.visible = false;
        this._visibilityCache.push(o); // 渲染完后由父类恢复显示
      }
    });
  }
}

const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: DofShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      bool bad = any(isnan(c)) || any(isinf(c));
      // 无效像素用相邻像素代替，避免出现黑点
      if (bad) c = texture2D(tDiffuse, vUv + vec2(0.002, 0.0));
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = min(c, vec4(16.0));
    }`,
};

// 统一调色：放在最后一步，对整幅画面做同一套处理，让模型、代码物件、贴图的颜色落在同一个色调里
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSaturation: { value: 1 },
    uContrast: { value: 1 },
    uShadowTint: { value: new THREE.Color() },
    uHighlightTint: { value: new THREE.Color() },
    uTintAmount: { value: 0 },
    uVignette: { value: 0 },
  },
  vertexShader: DofShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSaturation; uniform float uContrast; uniform float uTintAmount; uniform float uVignette;
    uniform vec3 uShadowTint; uniform vec3 uHighlightTint;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(lum), c, uSaturation);
      c = (c - 0.5) * uContrast + 0.5;
      // 冷暖分离：暗部偏青蓝、亮部偏暖白
      c += uShadowTint * (1.0 - lum) * (1.0 - lum) * uTintAmount;
      c += uHighlightTint * lum * lum * uTintAmount;
      // 暗角：四周略暗，把视线收向画面中心
      float d = distance(vUv, vec2(0.5));
      c *= 1.0 - uVignette * smoothstep(0.35, 0.85, d);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

// —— 后期参数 ——
const GRADE = {
  saturation: 0.86, // 整体饱和度（1 = 不变）：压掉一点"荧光感"
  contrast: 1.1, // 对比度（1 = 不变）
  shadowTint: '#0a3a55', // 暗部染色
  highlightTint: '#fff2d8', // 亮部染色
  tintAmount: 0.1, // 染色强度
  vignette: 0.28, // 暗角强度
};
const AO = { radius: 0.8, thickness: 1.5, intensity: 0.9 }; // 环境遮蔽：物体交接处、缝隙变暗，增加体积感
const BLOOM = { strength: 0.35, radius: 0.5, threshold: 0.88 }; // 泛光：亮处（光斑、阳光、发光水母）微微溢出

export function createPostFX(renderer, scene, camera, quality) {
  if (!quality.dof && !quality.ao && !quality.bloom) return null;
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  target.depthTexture = new THREE.DepthTexture(size.x, size.y);

  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));

  let dof = null;
  if (quality.dof) { // 景深要读取场景深度，必须紧跟在场景渲染之后
    dof = new DofPass(DofShader);
    dof.uniforms.uNear.value = camera.near;
    dof.uniforms.uFar.value = camera.far;
    composer.addPass(dof);
  }
  if (quality.ao) {
    const gtao = new SolidOnlyGTAOPass(scene, camera, size.x, size.y);
    gtao.updateGtaoMaterial({ radius: AO.radius, thickness: AO.thickness });
    gtao.blendIntensity = AO.intensity;
    composer.addPass(gtao);
  }
  // 保护：泛光会把单个无效像素（NaN/无穷大）扩散成整屏纯色，所以先把这类像素清掉、过亮的值压住
  if (quality.bloom) composer.addPass(new ShaderPass(SanitizeShader));
  if (quality.bloom) composer.addPass(new UnrealBloomPass(size.clone(), BLOOM.strength, BLOOM.radius, BLOOM.threshold));
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  grade.uniforms.uSaturation.value = GRADE.saturation;
  grade.uniforms.uContrast.value = GRADE.contrast;
  grade.uniforms.uShadowTint.value.set(GRADE.shadowTint);
  grade.uniforms.uHighlightTint.value.set(GRADE.highlightTint);
  grade.uniforms.uTintAmount.value = GRADE.tintAmount;
  grade.uniforms.uVignette.value = GRADE.vignette;
  composer.addPass(grade);

  const sync = () => {
    if (!dof) return;
    renderer.getDrawingBufferSize(dof.uniforms.uResolution.value);
    dof.uniforms.uMaxBlur.value = 6 * renderer.getPixelRatio();
  };
  sync();

  return {
    render() { composer.render(); },
    setSize(w, h) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); sync(); },
  };
}
