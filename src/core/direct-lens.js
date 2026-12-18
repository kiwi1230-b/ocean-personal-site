// 流畅档没有全屏调色。沿用画布抗锯齿和直出颜色，只在显卡上用一张 8 位纹理做镜片采样。
import { FramebufferTexture, LinearFilter, ShaderMaterial } from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { LENS_GLSL } from './lens.js';

export function createDirectLens(renderer, uLens, dust) {
  const screen = { value: null };
  const quad = new FullScreenQuad(new ShaderMaterial({
    uniforms: { tScreen: screen, uLens },
    depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D tScreen;
      ${LENS_GLSL}
      void main() {
        if (lensOffset(vUv) == 0.0) discard;
        vec2 uv = lensUV(vUv);
        vec4 c = texture2D(tScreen, uv);
        gl_FragColor = vec4(lensScatter(c.rgb, vUv), c.a);
      }`,
  }));
  dust?.attach(quad.material);
  return () => {
    if (!uLens.value && !dust) return;
    const { width, height } = renderer.domElement;
    if (screen.value?.image.width !== width || screen.value.image.height !== height) {
      screen.value?.dispose();
      screen.value = new FramebufferTexture(width, height);
      screen.value.minFilter = screen.value.magFilter = LinearFilter;
    }
    renderer.copyFramebufferToTexture(screen.value);
    // 保留未变形的中央原像素，避免多采样边缘再次量化。
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    try { quad.render(renderer); }
    finally { renderer.autoClear = clear; }
  };
}
