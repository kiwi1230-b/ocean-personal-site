import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, ShaderLib, Texture } from 'three';
import { compileForScene, compileInBatches, createModelWarmup } from '../../src/core/model-warmup.js';

test('高清进场的试绘不占第一帧，每次只准备一种材质，随后归还全部资源', async () => {
  globalThis.location = new URL('http://localhost/');
  const { startupMaterials } = await import('../../src/core/startup-materials.js');
  const scene = new Group();
  for (const slot of ['branchA', 'vase', 'shrimp', 'grass']) {
    const node = new Group();
    node.modelSlot = slot;
    node.attributes = slot === 'shrimp' ? { aRate: {}, aPhase: {} } : {};
    node.colors = slot !== 'shrimp';
    node.opts = { detail: node.colors, patch: (m) => m };
    scene.add(node);
  }
  const warm = startupMaterials(scene);
  const samples = scene.children.filter((m) => m.isInstancedMesh);
  assert.equal(samples.length, 3);
  assert.ok(samples[0].material.defines.OCEAN_DETAIL);
  assert.ok(samples[1].material.isMeshPhysicalMaterial);
  assert.ok(samples[2].geometry.attributes.aRate);
  assert.equal(samples[2].instanceColor, null);
  let disposed = 0;
  for (const sample of samples) {
    assert.ok(sample.position.y < -400 && !sample.castShadow);
    for (const resource of [sample, sample.geometry, sample.material]) {
      resource.addEventListener('dispose', () => disposed++);
    }
  }
  samples[0].material.map.addEventListener('dispose', () => disposed++);
  for (const count of [0, 1, 1, 1, 0]) {
    warm.step();
    assert.equal(scene.children.filter((m) => m.isInstancedMesh && m.visible).length, count);
  }
  assert.equal(scene.children.length, 4);
  warm.dispose();
  warm.dispose(); // 画布中断后，异步模型队列结束不能再释放旧画布的试绘资源
  assert.equal(disposed, 10);
  assert.equal(warm.step(), false);
});

function rendererStub() {
  return {
    info: { programs: [] },
    target: 'screen',
    getRenderTarget() { return this.target; },
    setRenderTarget(target) { this.target = target; },
    compileAsync() { return Promise.resolve(); },
    uploads: [],
    initTexture(map) { this.uploads.push(map); },
  };
}

test('共用程序的两种鱼保留各自的长度与颜色参数，改动动画或光照代码才换程序', async () => {
  globalThis.location = new URL('http://localhost/');
  const { patchMaterial, patchSettings } = await import('../../src/core/material-patch.js');
  const fish = (key, length, opts) => patchMaterial(new MeshStandardMaterial(), {
    key, selfLit: length / 10, vertexHead: 'uniform float uHalfLen;',
    uniforms: { uHalfLen: { value: length / 2 } }, ...opts,
  });
  const short = fish('fish-a', 1), long = fish('fish-b', 3);
  const shader = (mat) => {
    const source = { ...ShaderLib.standard, uniforms: {} };
    mat.onBeforeCompile(source);
    return source;
  };
  const a = shader(short), b = shader(long);
  assert.equal(short.customProgramCacheKey(), long.customProgramCacheKey());
  assert.equal(a.vertexShader, b.vertexShader);
  assert.equal(a.fragmentShader, b.fragmentShader);
  assert.equal(a.uniforms.uSelfLit.value, 0.1);
  assert.equal(b.uniforms.uSelfLit.value, 0.3);
  assert.equal(a.uniforms.uHalfLen.value, 0.5);
  assert.equal(b.uniforms.uHalfLen.value, 1.5);
  for (const opts of [{ vertexTransform: 'transformed.y += 1.0;' }, { fragmentHead: 'uniform float x;' },
    { fragmentColor: 'diffuseColor.r = 1.0;' }, { caustics: 0 }, { shade: 0.6 }]) {
    assert.notEqual(short.customProgramCacheKey(), fish('fish-a', 1, opts).customProgramCacheKey());
  }
  const previous = patchSettings.fastCaustics;
  try {
    patchSettings.fastCaustics = !previous;
    assert.notEqual(short.customProgramCacheKey(), fish('fish-a', 1).customProgramCacheKey());
  } finally { patchSettings.fastCaustics = previous; }
});

test('预热等编译完成才读取参数，立即还原目标，释放的程序和其他任务的程序不受影响', async () => {
  const renderer = rendererStub();
  const warmed = [];
  const make = (name) => ({ program: {}, isReady: () => true, getUniforms: () => warmed.push(name) });
  const programs = renderer.info.programs;
  programs.push(make('previous'));
  let finish;
  renderer.compileAsync = () => {
    assert.equal(renderer.target, 'hdr');
    programs.push(make('new'), make('removed'));
    return new Promise((resolve) => { finish = resolve; });
  };
  const pending = compileForScene(renderer, {}, {}, {}, 'hdr');
  assert.equal(renderer.target, 'screen');
  assert.deepEqual(warmed, []);
  programs.pop().program = undefined;
  programs.push(make('later'));
  finish();
  await pending;
  assert.deepEqual(warmed, ['new']);
});

for (const parallel of [true, false]) {
  test('分帧准备场景时按程序分批、原树不动，支持并行编译 ' + parallel, async t => {
    const renderer = rendererStub();
    const scene = new Group();
    const parent = new Group();
    scene.add(parent);
    const nodes = Array.from({ length: 10 }, () => new Mesh());
    parent.add(...nodes);
    const original = globalThis.requestAnimationFrame;
    let frames = 0;
    globalThis.requestAnimationFrame = cb => { frames++; setImmediate(cb); };
    t.after(() => {
      if (original) globalThis.requestAnimationFrame = original;
      else delete globalThis.requestAnimationFrame;
    });
    const seen = [], counts = [];
    renderer.extensions = { has: () => parallel };
    renderer.compileAsync = () => assert.fail('该驱动不支持并行编译');
    renderer[parallel ? 'compileAsync' : 'compile'] = (batch, camera, lights) => {
      assert.equal(lights, scene);
      assert.equal(renderer.target, 'hdr');
      const before = seen.length;
      batch.traverse(node => {
        assert.equal(node.parent, parent);
        seen.push(node);
        renderer.info.programs.push({});
      });
      counts.push(seen.length - before);
      return Promise.resolve();
    };
    await compileInBatches(renderer, scene, {}, 'hdr');
    assert.deepEqual(counts, [3, 3, 3, 1]);
    assert.ok(frames >= counts.length);
    assert.deepEqual(seen, nodes);
    assert.deepEqual(parent.children, nodes);
    assert.equal(renderer.target, 'screen');
  });
}

test('并行编译时两批分帧提交，链接未结束时不继续堆积任务', async t => {
  const renderer = rendererStub();
  renderer.extensions = { has: () => true };
  const scene = new Group();
  scene.add(...Array.from({ length: 10 }, () => new Mesh()));
  const frames = [], jobs = [];
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = cb => frames.push(cb);
  t.after(() => {
    if (original) globalThis.requestAnimationFrame = original;
    else delete globalThis.requestAnimationFrame;
  });
  const advance = async () => {
    frames.splice(0).forEach(cb => cb());
    await new Promise(resolve => setImmediate(resolve));
  };
  renderer.compileAsync = batch => {
    batch.traverse(() => renderer.info.programs.push({}));
    return new Promise(resolve => jobs.push(resolve));
  };
  const result = compileInBatches(renderer, scene, {}, 'hdr');
  assert.equal(jobs.length, 1);
  await advance();
  assert.equal(jobs.length, 2);
  await advance();
  assert.equal(jobs.length, 2);
  jobs[0]();
  jobs[1]();
  await advance();
  assert.equal(jobs.length, 3);
  await advance();
  assert.equal(jobs.length, 4);
  jobs[2]();
  jobs[3]();
  await advance();
  await result;
  assert.equal(renderer.target, 'screen');
});

test('同一贴图只预热一次，游动中每帧只传一张，全部就绪后再换模型', async () => {
  const renderer = rendererStub();
  const queue = createModelWarmup(renderer, new Group(), {}, null);
  const [a, b] = [new Texture(), new Texture()];
  const stage = new Mesh(undefined, new MeshBasicMaterial({ map: a, alphaMap: a, aoMap: b }));
  let swaps = 0;
  const done = queue.enqueue(() => [{ object: stage, swap() { swaps++; } }]);
  assert.equal(queue.tick(), false);
  assert.deepEqual(renderer.uploads, [a]);
  assert.equal(queue.tick(), false);
  assert.equal(swaps, 0);
  assert.deepEqual(renderer.uploads, [a, b]);
  await new Promise(setImmediate);
  assert.equal(queue.tick(), true);
  await done;
  assert.equal(swaps, 1);
});

for (const starting of [true, false]) {
  test(`${starting ? '入场' : '游动'}时分段上传大贴图，传完最后一段才生成缩小层级和替换模型`, async (t) => {
    t.mock.method(performance, 'now', () => 0);
    const renderer = rendererStub();
    renderer.capabilities = { maxTextureSize: 4096 };
    const original = globalThis.ImageBitmap;
    globalThis.ImageBitmap = class { width = 2048; height = 1153; };
    t.after(() => {
      if (original) globalThis.ImageBitmap = original;
      else delete globalThis.ImageBitmap;
    });
    const map = new Texture(new ImageBitmap());
    map.flipY = false;
    const queue = createModelWarmup(renderer, new Group(), {}, null);
    const stage = new Mesh(undefined, new MeshBasicMaterial({ map }));
    const strips = [];
    renderer.initTexture = (tex) => {
      assert.equal(tex.source.dataReady, false);
      renderer.uploads.push(tex);
    };
    renderer.copyTextureToTexture = (input, output, box, position) => {
      assert.equal(input.image, map.image);
      assert.equal(output, map);
      assert.deepEqual(box.min, position);
      assert.equal(box.max.x, map.image.width);
      strips.push([box.min.y, box.max.y, output.mipmapsAutoUpdate]);
    };
    let visible = false;
    const done = queue.enqueue(() => [{ object: stage, swap() { visible = true; } }]);
    for (const count of starting ? [2, 3] : [1, 2, 3]) {
      assert.equal(queue.tick(starting), false);
      assert.equal(strips.length, count);
      assert.equal(map.source.dataReady, true);
      assert.equal(map.mipmapsAutoUpdate, true);
      assert.equal(visible, false);
      await new Promise(setImmediate);
    }
    assert.deepEqual(strips, [[0, 512, false], [512, 1024, false], [1024, 1153, true]]);
    assert.deepEqual(renderer.uploads, [map]);
    assert.equal(queue.tick(starting), true);
    await done;
    assert.equal(visible, true);
  });
}

test('游动中限制同时编译的模型数量，前一批完成后继续处理队列', async () => {
  const renderer = rendererStub();
  const finish = [];
  renderer.compileAsync = () => new Promise((resolve) => finish.push(resolve));
  const queue = createModelWarmup(renderer, new Group(), {}, null);
  const visible = [];
  const done = [1, 2, 3].map((id) => queue.enqueue(() => [{ object: new Group(), swap() { visible.push(id); } }]));
  for (let i = 0; i < 4; i++) queue.tick();
  assert.equal(finish.length, 2);
  finish[0]();
  await new Promise(setImmediate);
  queue.tick();
  assert.equal(finish.length, 3);
  assert.deepEqual(visible, [1]);
  finish[1]();
  finish[2]();
  await new Promise(setImmediate);
  queue.tick();
  queue.tick();
  await Promise.all(done);
  assert.deepEqual(visible, [1, 2, 3]);
});

test('场景并行编译时允许准备新模型，保留占位材质直到查询结束', async (t) => {
  const renderer = rendererStub();
  const scene = new Group();
  const queue = createModelWarmup(renderer, scene, {}, null);
  let time = 0, finish;
  t.mock.method(performance, 'now', () => time);
  globalThis.requestAnimationFrame = (run) => run(time += 100);
  t.after(() => { delete globalThis.requestAnimationFrame; });
  renderer.compileAsync = (object) => object === scene
    ? new Promise((resolve) => { finish = resolve; })
    : Promise.resolve();
  const start = queue.start();
  await new Promise(setImmediate);
  let swapped = false;
  const done = queue.enqueue(() => [{ object: new Group(), swap() { swapped = true; } }]);
  queue.tick(true);
  await new Promise(setImmediate);
  assert.equal(queue.tick(true), false);
  assert.equal(swapped, false);
  finish();
  await start;
  assert.equal(queue.tick(true), true);
  await done;
  assert.equal(swapped, true);
});
