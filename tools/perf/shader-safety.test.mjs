import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshStandardMaterial, PerspectiveCamera, Scene, ShaderLib, SRGBColorSpace } from 'three';
import { LENS_GLSL } from '../../src/core/lens.js';

globalThis.location = new URL('http://localhost/');
const { createPostFX } = await import('../../src/core/postfx.js');
const { patchMaterial } = await import('../../src/core/material-patch.js');
const { createParticles } = await import('../../src/scene/particles.js');
const { createWaterVolume } = await import('../../src/scene/surface.js');

test('实例空位在法线除法前处理，投影与灰尘在非一致分支中显式指定纹理层', () => {
  const mat = patchMaterial(new MeshStandardMaterial(), { key: 'test' });
  const shader = { ...ShaderLib.standard, uniforms: {} };
  mat.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /transformedNormal \/= max\(vec3\( dot\( im[^;]+vec3\(1e-20\)\)/);
  assert.match(shader.vertexShader, /vNormal = oceanUnit/);
  assert.equal(shader.fragmentShader.match(/textureLod\( shadowMap, vec3\(/g)?.length, 5);
  assert.match(LENS_GLSL, /textureLod\(uDustMap/);
});

test('水体与浮游粒子的 smoothstep 常量边界严格递增', () => {
  const q = { tier: 'high', particles: 10 };
  let count = 0;
  for (const { object } of [createWaterVolume(q), createParticles(q)]) {
    object.traverse(({ material }) => {
      for (const source of [material?.vertexShader, material?.fragmentShader]) {
        if (!source) continue;
        for (const [, a, b] of source.matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)) {
          count++;
          assert.ok(+a < +b, a + ' < ' + b);
        }
      }
    });
  }
  assert.ok(count >= 5);
});

test('高清、关景深、动态停景深、手机高清和中档在泛光读取之前都已清理无效颜色', () => {
  for (const [tier, dof, mobile, paused] of [
    ['high', true, false, false], ['high', false, false, false], ['high', true, false, true],
    ['high', true, true, false], ['medium', false, false, false],
  ]) {
    const scene = new Scene();
    let target, checked = false;
    const gl = {
      getExtension: () => ({}), getInternalformatParameter: () => [4, 2],
      FRAMEBUFFER_COMPLETE: 1, checkFramebufferStatus: () => 1,
    };
    const contents = new Map();
    const renderer = {
      getContext: () => gl, getPixelRatio: () => 1, getDrawingBufferSize: size => size.set(360, 640),
      getRenderTarget: () => target, setRenderTarget(value) { target = value; }, outputColorSpace: SRGBColorSpace,
      render(object) { contents.set(target, object.material?.fragmentShader); },
    };
    const quality = { tier, mobile, dof, bloom: true, dofTaps: mobile ? 16 : undefined };
    const fx = createPostFX(renderer, scene, new PerspectiveCamera(), quality);
    if (paused) fx.dof.enabled = false;
    fx.bloom.render = (r, destination, input) => {
      const source = contents.get(input);
      assert.match(source, /floatBitsToUint\(c\)/);
      assert.match(source, /gl_FragColor = cleanColor\(/);
      if (dof && !paused) {
        assert.match(source, /cleanColor\(col\); return/);
        assert.match(source, /cleanColor\(col \/ total\)/);
      }
      checked = true;
    };
    fx.render();
    assert.equal(checked, true);
  }
});
