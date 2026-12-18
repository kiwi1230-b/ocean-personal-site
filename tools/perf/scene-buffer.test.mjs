import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';

globalThis.location = new URL('http://localhost/');
const { createPostFX } = await import('../../src/core/postfx.js');

function probe(mobile, limit, supported = [4, 2]) {
  const tried = [], disposed = [];
  let current = null;
  const gl = {
    getExtension: () => ({}), getInternalformatParameter: () => supported,
    isContextLost: () => false, FRAMEBUFFER_COMPLETE: 1,
    checkFramebufferStatus: () => current.samples <= limit ? 1 : 0,
  };
  const renderer = {
    getContext: () => gl, getPixelRatio: () => 1,
    getDrawingBufferSize: (size) => size.set(2560, 1440),
    getRenderTarget: () => current,
    setRenderTarget(target) {
      current = target;
      if (!target) return;
      assert.deepEqual([target.width, target.height], [2560, 1440]);
      tried.push(target.samples);
      target.addEventListener('dispose', () => disposed.push(target.samples));
    },
  };
  const quality = { mobile, tier: 'high', dof: true, bloom: true };
  const fx = createPostFX(renderer, new Scene(), new PerspectiveCamera(), quality);
  assert.equal(current, null);
  assert.deepEqual(disposed, fx ? tried.slice(0, -1) : tried);
  assert.equal(quality.dof, !!fx);
  return [tried, fx?.sceneTarget.samples];
}

test('复用通过检查的全屏缓冲，只在分配失败时降低采样数', () => {
  assert.deepEqual(probe(false, 4), [[4], 4]);
  assert.deepEqual(probe(false, 2), [[4, 2], 2]);
  assert.deepEqual(probe(false, 0), [[4, 2, 0], 0]);
  assert.deepEqual(probe(false, -1), [[4, 2, 0], undefined]);
});

test('手机从两次采样开始，跳过不支持的采样数，失败后不再增加内存压力', () => {
  assert.deepEqual(probe(true, 4), [[2], 2]);
  assert.deepEqual(probe(true, 0), [[2, 0], 0]);
  assert.deepEqual(probe(true, 4, [4]), [[4], 4]);
});

test('预热时使用实际后期材质和全屏三角形的属性，最终调色单独对准屏幕', async t => {
  const { preparePostMaterials } = await import('../../src/core/startup-materials.js');
  globalThis.requestAnimationFrame = callback => setImmediate(callback);
  t.after(() => { delete globalThis.requestAnimationFrame; });
  const drawn = [];
  let current = 'previous';
  const renderer = {
    info: { programs: [] },
    getRenderTarget: () => current,
    setRenderTarget: (target) => { current = target; },
    async compileAsync(object) {
      object.traverse((node) => {
        if (!node.isMesh) return;
        assert.deepEqual(Object.keys(node.geometry.attributes), ['position', 'uv']);
        drawn.push([node.material, current]);
      });
    },
  };
  await preparePostMaterials(renderer, new PerspectiveCamera(), 'hdr', {
    dof: { material: 'focus' }, grade: { material: 'grade' }, sanitize: { material: 'clean' },
    bloom: { materialHighPassFilter: 'threshold', separableBlurMaterials: ['blur'], compositeMaterial: 'compose', blendMaterial: 'blend' },
  });
  assert.deepEqual(drawn, [['focus', 'hdr'], ['threshold', 'hdr'], ['blur', 'hdr'], ['compose', 'hdr'], ['blend', 'hdr'], ['grade', null]]);
  assert.equal(current, 'previous');
});
