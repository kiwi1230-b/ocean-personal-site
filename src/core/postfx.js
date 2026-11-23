// 后期：景深（远处与极近处模糊，中景清晰）。只在高画质启用
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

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

export function createPostFX(renderer, scene, camera, quality) {
  if (!quality.dof) return null;
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  target.depthTexture = new THREE.DepthTexture(size.x, size.y);

  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const dof = new DofPass(DofShader);
  dof.uniforms.uNear.value = camera.near;
  dof.uniforms.uFar.value = camera.far;
  composer.addPass(dof);
  composer.addPass(new OutputPass());

  const sync = () => {
    renderer.getDrawingBufferSize(dof.uniforms.uResolution.value);
    dof.uniforms.uMaxBlur.value = 6 * renderer.getPixelRatio();
  };
  sync();

  return {
    render() { composer.render(); },
    setSize(w, h) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); sync(); },
  };
}
