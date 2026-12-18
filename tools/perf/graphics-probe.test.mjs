import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectView } from './graphics-probe.js';

test('机位读回能区分完整画面、黑白帧、局部黑块、空纹理、无效浮点和读回错误', t => {
  const width = 32, height = 18;
  let issue, bound = 'previous', error = 0;
  const gl = {
    drawingBufferWidth: width, drawingBufferHeight: height, FLOAT: 1, UNSIGNED_BYTE: 2,
    FRAMEBUFFER_COMPLETE: 1, checkFramebufferStatus: () => 1,
    createFramebuffer: () => 'temporary', getParameter: () => bound, isContextLost: () => false,
    framebufferTexture2D() {}, bindFramebuffer(_, value) { bound = value; },
    deleteFramebuffer(item) { assert.equal(item, 'temporary'); },
    getError() { const e = error; error = 0; return e; },
    readPixels(x, y, w, h, format, type, data) {
      if (type === gl.FLOAT) {
        assert.equal(bound, 'temporary');
        if (issue === 'error') error = 1282;
        data.fill(issue === 'empty' ? 0 : 0.5);
        if (issue === 'nan') data[2] = NaN;
        if (issue === 'infinity') data[3] = Infinity;
        return;
      }
      for (let i = 0; i < w * h; i++) {
        const color = issue === 'black' || (issue === 'tiles' && i % w < w / 2)
          ? 0 : issue === 'white' ? 255 : 10 + i % w;
        data.set([color, color, color, issue === 'transparent' ? 0 : 255], i * 4);
      }
    },
  };
  const travel = { jumpTo(d) { this.distance = d; } };
  const renderer = { getContext: () => gl, properties: { get: () => ({}) } };
  const postfx = { sceneTarget: { width, height } };
  globalThis.window = { __ocean: { renderer, travel, postfx, frame() {} } };
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => '' }) };
  t.after(() => { delete globalThis.window; delete globalThis.document; });

  for (issue of ['ok', 'black', 'white', 'tiles', 'transparent', 'nan', 'infinity', 'empty', 'error']) {
    const view = inspectView(110);
    assert.equal(view.ok, issue === 'ok', issue);
    assert.equal(view.distance, 110);
    assert.equal(bound, 'previous');
    if (issue === 'error') assert.deepEqual(view.failures, [{ phase: '读取浮点纹理', code: 1282 }]);
  }
  issue = 'ok';
  window.__ocean.postfx = null;
  assert.equal(inspectView(0).ok, true);
});
