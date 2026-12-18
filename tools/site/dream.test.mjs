import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, PerspectiveCamera, ShaderLib, Texture } from 'three';

globalThis.location = new URL('http://localhost/');
globalThis.innerHeight = 840;
const { buildZoneLayout } = await import('../../src/core/zones.js');
const { patchMaterial, patchSettings } = await import('../../src/core/material-patch.js');
const { chooseHost, locate, createDreamLight } = await import('../../src/scene/dream-host.js');
buildZoneLayout([]);

function setup() {
  const camera = new PerspectiveCamera(55, 1.6, 0.1, 150);
  camera.position.y = 4;
  camera.updateMatrixWorld();
  const ctx = { camera, quality: { mobile: false, tier: 'low', lens: 0.14 }, time: 0 };
  const group = (x) => {
    const root = new Group(), batch = new Group();
    const mesh = new InstancedMesh(new BoxGeometry(), undefined, 1);
    mesh.setMatrixAt(0, new Matrix4().makeTranslation(x, 3.5, -12));
    batch.parts = [mesh];
    batch.add(mesh);
    root.add(batch);
    return root;
  };
  const fish = group(1), grass = group(-1);
  return { ctx, choose: (plant) => chooseHost(fish, grass, ctx, plant) };
}

test('试读只跟踪可见的实际实例，模型替换、数量变少或位置跳变时放开', () => {
  const { ctx, choose } = setup();
  const fish = choose(false);
  assert.equal(fish.plant, false);
  const left = fish.screen.x;
  fish.mesh.setMatrixAt(0, new Matrix4().makeTranslation(1.2, 3.5, -12));
  assert(locate(fish, ctx));
  assert(fish.screen.x > left);
  fish.mesh.setMatrixAt(0, new Matrix4().makeTranslation(-1, 3.5, -12));
  assert.equal(locate(fish, ctx), false);
  fish.mesh.count = 0;
  const blade = choose(false);
  assert(blade.plant);
  const tip = blade.point.clone();
  ctx.time += 1;
  assert(locate(blade, ctx));
  assert(blade.point.distanceTo(tip) > 0);
  blade.mesh.removeFromParent();
  assert.equal(locate(blade, ctx), false);
  assert.equal(choose(true), null);
});

test('高清视野变化后发光的海草依然是原来那一丛，不会转移给邻株', () => {
  const { ctx } = setup();
  const mesh = new InstancedMesh(new BoxGeometry(), undefined, 2);
  mesh.sourceIds = new Uint32Array([10, 25]);
  mesh.setMatrixAt(0, new Matrix4().makeTranslation(15, 3.5, -12));
  mesh.setMatrixAt(1, new Matrix4().makeTranslation(1, 3.5, -12));
  const batch = new Group();
  batch.parts = [mesh];
  batch.add(mesh);
  const host = chooseHost(new Group(), { children: [batch] }, ctx, true);
  assert.equal(host.index, 1);
  mesh.count = 1;
  mesh.sourceIds[0] = 25;
  mesh.setMatrixAt(0, new Matrix4().makeTranslation(1, 3.5, -12));
  assert.equal(locate(host, ctx), true);
  assert.equal(host.index, 0);
  mesh.sourceIds[0] = 26;
  assert.equal(locate(host, ctx), false);
});

test('试读避开边缘、远处、太小的生物和隐藏植被', () => {
  const { choose } = setup();
  const fish = choose(false);
  choose(true).mesh.visible = false;
  for (const mat of [
    new Matrix4().makeTranslation(-14, 4, -10),
    new Matrix4().makeTranslation(0, 4, -30),
    new Matrix4().makeScale(0.1, 0.1, 0.1).setPosition(0, 4, -10),
    new Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 4, -10),
  ]) {
    fish.mesh.setMatrixAt(0, mat);
    assert.equal(choose(true), null);
  }
});

test('优先选择游向安全区域的鱼，只有一条候选鱼时仍然能读', (t) => {
  const { ctx } = setup();
  const mesh = new InstancedMesh(new BoxGeometry(), undefined, 2);
  const group = new Group();
  group.parts = [mesh];
  group.add(mesh);
  const pick = () => chooseHost({ children: [group] }, new Group(), ctx, false);
  // 第一条眼下可点，但按游向预判会靠近顶栏。第二条横穿开阔水域。
  mesh.setMatrixAt(0, new Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, 5.55, -12));
  mesh.setMatrixAt(1, new Matrix4().makeTranslation(0, 4, -12));
  // 即使随机值最有利于第一条，也应给更容易点到的第二条留出机会。
  let call = 0;
  t.mock.method(Math, 'random', () => call++ % 2 === 0 ? 0.999 : 0);
  assert.equal(pick().index, 1);
  mesh.count = 1;
  assert.equal(pick().index, 0);
});

test('鱼群压实后仍跟着同一条鱼，原鱼被裁掉时不转移到邻鱼', () => {
  const { ctx } = setup();
  const mesh = new InstancedMesh(new BoxGeometry(), undefined, 2);
  const phase = new InstancedBufferAttribute(new Float32Array([0.3, 0.5]), 1);
  mesh.geometry.setAttribute('aPhase', phase);
  mesh.setMatrixAt(0, new Matrix4().makeTranslation(15, 3.5, -12));
  mesh.setMatrixAt(1, new Matrix4().makeTranslation(1, 3.5, -12));
  const batch = new Group();
  batch.parts = [mesh];
  batch.add(mesh);
  const host = chooseHost({ children: [batch] }, new Group(), ctx, false);
  assert.equal(host.index, 1);
  mesh.count = 1;
  phase.setX(0, 0.5);
  mesh.setMatrixAt(0, new Matrix4().makeTranslation(1.1, 3.5, -12));
  assert(locate(host, ctx));
  assert.equal(host.index, 0);
  phase.setX(0, 0.4);
  assert.equal(locate(host, ctx), false);
});

test('横屏鱼向上游时能选中，快游进工具栏时不再选它，已选的鱼转身仍可跟随', () => {
  const { ctx, choose } = setup();
  const fish = choose(false);
  choose(true).mesh.visible = false;
  const height = globalThis.innerHeight;
  try {
    globalThis.innerHeight = 375;
    ctx.quality.mobile = true;
    ctx.camera.aspect = 812 / 375;
    ctx.camera.updateProjectionMatrix();
    const matrix = new Matrix4().makeRotationZ(Math.PI / 2);
    fish.mesh.setMatrixAt(0, matrix.setPosition(0, 3.5, -12));
    const up = choose(false);
    assert(up && !up.plant);
    fish.mesh.setMatrixAt(0, new Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 3.8, -12));
    assert(locate(up, ctx));
    fish.mesh.setMatrixAt(0, matrix.setPosition(0, 6, -12));
    assert.equal(choose(false), null);
  } finally { globalThis.innerHeight = height; }
});

test('不依赖开发模式，试读只给鱼和草注入不同的发光程序，同类仍能共享程序', (t) => {
  const saved = { ...patchSettings };
  t.after(() => {
    delete patchSettings.dream;
    delete patchSettings.dreamKey;
    Object.assign(patchSettings, saved);
  });
  const make = (key) => patchMaterial(new MeshStandardMaterial(), { key });
  const fish = make('fish-blueTang'), plant = make('plants-grass'), rock = make('reef');
  createDreamLight(new Texture(), { tier: 'high' });
  const compile = (mat) => {
    const shader = { ...ShaderLib.standard, uniforms: {} };
    mat.onBeforeCompile(shader);
    return shader;
  };
  const blue = compile(fish), blade = compile(plant), stone = compile(rock);
  assert(blue.uniforms.uDream && blue.uniforms.uDream === blade.uniforms.uDream);
  assert.match(blue.vertexShader, /max\(0\., uDream\.w\)/);
  assert.match(blade.fragmentShader, /vBladeY/);
  assert.equal(stone.uniforms.uDream, undefined);
  assert.equal(fish.customProgramCacheKey(), make('fish-chromis').customProgramCacheKey());
  assert.equal(new Set([fish, plant, rock].map((m) => m.customProgramCacheKey())).size, 3);
});

test('微光跟随生物，光屑数量按画质分级，减少动态效果时只保留柔光', () => {
  const { choose } = setup();
  const fish = choose(false), plant = choose(true);
  const counts = ['high', 'medium', 'low'].map((tier) => {
    const light = createDreamLight(new Texture(), { tier });
    const halo = light.object.children.find((c) => c.isSprite);
    light.update(fish, 1);
    assert(light.object.visible && light.object.position.equals(fish.point));
    assert(halo.material.opacity > 0 && halo.material.opacity < 0.2);
    const fishWidth = halo.scale.x;
    light.update(plant, 1);
    assert(light.object.position.equals(plant.point));
    assert(halo.scale.x < fishWidth);
    assert(halo.material.opacity > 0 && halo.material.opacity < 0.16);
    light.update(null, 0);
    assert.equal(light.object.visible, false);
    return light.object.children.find((c) => c.isPoints).geometry.attributes.position.count;
  });
  assert(counts[0] > counts[1] && counts[1] > counts[2] && counts[2] > 0);
  const still = createDreamLight(new Texture(), { tier: 'high', reducedMotion: true });
  assert.equal(still.object.children.length, 1);
  assert(still.object.children[0].isSprite);
});
