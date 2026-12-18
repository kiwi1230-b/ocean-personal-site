import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Color, DirectionalLight, InstancedBufferAttribute, Matrix4, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, SphereGeometry } from 'three';
import { InstanceChanges, uploadInstances } from '../../src/core/instance-upload.js';

globalThis.location = new URL('http://localhost/');
globalThis.innerHeight = 900;
const { DetailView, clusterVertices, coralDetail, fishDetail, plantDetail, prepareDetail } = await import('../../src/core/distance-detail.js');
const { VariantInstances, hideInstance } = await import('../../src/core/variant-instances.js');
const { OPAQUE_ORDER } = await import('../../src/core/env.js');
const { enableModelShadow } = await import('../../src/core/models.js');

test('实心模型共用无颜色贴图的投影，保留主材质、镂空和自定义投影', () => {
  const map = {};
  const mesh = { material: { map } };
  enableModelShadow(mesh);
  assert.equal(mesh.castShadow, true);
  const shadow = (props, object = mesh) => {
    const depth = { isMeshDepthMaterial: true, map, ...props };
    mesh.onBeforeShadow(null, object, null, null, null, depth);
    return depth.map;
  };
  assert.equal(shadow({}), null);
  assert.equal(mesh.material.map, map);
  assert.equal(shadow({ alphaTest: 0.1 }), map);
  assert.equal(shadow({ alphaHash: true }), map);
  assert.equal(shadow({ isMeshDepthMaterial: false }), map);
  assert.equal(shadow({}, { customDepthMaterial: {} }), map);
});

const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 400);
camera.updateMatrixWorld();
const main = new DetailView().update(camera, false, innerHeight);

function fixture(settings, distances, geometry = new SphereGeometry(1, 64, 40)) {
  const material = new MeshStandardMaterial();
  const detail = prepareDetail(geometry, material, settings);
  const group = new VariantInstances(distances.length, { chunked: true, castShadow: true });
  distances.forEach((d, i) => group.setMatrixAt(i, new Matrix4().makeTranslation(3, 0, -d)));
  group.setParts([{ geometry, material, detail }]);
  return { group, geometry, detail };
}

test('远景只去掉已经缩到零面积的面，保留其余面的顺序、原贴图和法线', () => {
  const geo = new SphereGeometry(1, 64, 40);
  const vertices = geo.attributes.position.array.slice();
  const { target, index } = clusterVertices(geo, 15);
  const far = [];
  for (let i = 0; i < geo.index.count; i += 3) {
    const tri = [...geo.index.array.subarray(i, i + 3)];
    const distinct = new Set(tri.map(j => target.array.subarray(3 * j, 3 * j + 3).join(',')));
    if (distinct.size === 3) far.push(...tri);
  }
  assert.deepEqual([...index.array], far);
  assert.ok(far.length > 0 && far.length < geo.index.count / 2);
  assert.deepEqual(geo.attributes.position.array, vertices);
  assert.equal(clusterVertices(new BoxGeometry(), 15), null);
  assert.equal(clusterVertices(geo.toNonIndexed(), 15), null);
});

test('珊瑚逐株平滑过渡，前进和后退一致，每株完全收拢才精简索引', () => {
  const { group, detail, geometry } = fixture(coralDetail('table'), [40, 47]);
  const [mesh, far] = group.parts;
  assert.equal(group.parts.length, 2);
  assert.equal(geometry.attributes.uv, mesh.geometry.attributes.uv);
  assert.equal(geometry.attributes.normal, mesh.geometry.attributes.normal);
  assert.ok(group.batches[0].shadow.mesh.customDepthMaterial);
  const view = camera.clone();
  const details = new DetailView();
  function sample(z) {
    view.position.z = z;
    view.updateMatrixWorld();
    group.updateChunks(view, 0.013, 1, details.update(view, false, innerHeight));
    assert.equal(mesh.geometry.index, detail.full);
    assert.equal(far.geometry.index, detail.reduced);
    assert.equal(mesh.count + far.count, 2);
    const weights = [];
    for (const part of group.parts) for (let j = 0; j < part.count; j++) {
      const w = part.geometry.attributes.aDetail.getX(j);
      assert.equal(part === far, w === 1);
      weights[part.sourceIds[j]] = w;
    }
    return weights;
  }
  const history = [];
  for (let i = -20; i <= 25; i++) {
    const values = sample(i);
    if (i === 0) assert.ok(values[0] > 0 && values[0] < values[1] && values[1] < 1);
    if (history.length) values.forEach((w, j) => assert.ok(w >= history.at(-1)[j] && w - history.at(-1)[j] < 0.08));
    history.push(values);
  }
  assert.deepEqual(history[0], [0, 0]);
  assert.deepEqual(history.at(-1), [1, 1]);
  for (let i = 25; i >= -20; i--) assert.deepEqual(sample(i), history.pop());
});

test('没有指定高清远景策略的模型沿用原几何和材质', () => {
  const { group, geometry, detail } = fixture(null, [42, 63]);
  group.updateChunks(camera, 0.013);
  assert.equal(detail, null);
  assert.equal(group.parts[0].geometry, geometry);
  assert.equal(group.parts[0].customDepthMaterial, undefined);
  assert.equal(geometry.attributes.aDetail, undefined);
});

test('细海草保留横向宽度，大株植物等到投影足够小才开始简化', () => {
  const blade = new PlaneGeometry(0.02, 1, 12, 72);
  const detail = prepareDetail(blade, new MeshStandardMaterial(), plantDetail('grass'));
  const { aDistant } = blade.attributes;
  const xs = Array.from({ length: aDistant.count }, (_, i) => aDistant.getX(i));
  assert.ok(Math.max(...xs) - Math.min(...xs) > 0.015);
  assert.ok(detail.reduced.count < detail.full.count / 2);
  const { group } = fixture(plantDetail('kelp'), [80, 80], new PlaneGeometry(0.3, 1, 16, 96));
  group.setMatrixAt(1, new Matrix4().makeScale(16, 16, 16).setPosition(3, 0, -80));
  group.sync();
  group.updateChunks(camera, 0.013, 1, main);
  assert.deepEqual(group.parts.map(m => m.count), [1, 1]);
  assert.deepEqual(group.parts.map(m => m.sourceIds[0]), [1, 0]);
  assert.deepEqual(group.parts.map(m => m.geometry.attributes.aDetail.getX(0)), [0, 1]);
});

test('鱼群往返穿过远景时只画一次，保留各自的颜色、相位、速度和隐藏状态', () => {
  const shape = new SphereGeometry(0.35, 40, 28);
  const material = new MeshStandardMaterial();
  const settings = fishDetail('blueTang');
  const detail = prepareDetail(shape, material, settings);
  const fish = new VariantInstances(5, { dynamic: true, skipHidden: true, castShadow: true, detail: settings });
  const matrix = new Matrix4();
  const phases = new Float32Array([0.1, 0.4, 0.8, 1.2, 1.8]);
  const rates = new Float32Array([1.2, 0.7, 0.9, 0.8, 1.05]);
  fish.setAttribute('aPhase', phases);
  fish.setAttribute('aRate', rates);
  for (let i = 0; i < fish.count; i++) fish.setColorAt(i, new Color(i / 8, 0.5, 1));
  fish.setParts([{ geometry: shape, material, detail }]);
  assert.equal(fish.parts.length, 2);
  const [near, far] = fish.parts;
  assert.equal(near.geometry.index, detail.full);
  assert.equal(far.geometry.index, detail.reduced);
  assert.equal(near.geometry.attributes.position, far.geometry.attributes.position);
  assert.equal(near.castShadow || far.castShadow, false);
  for (const distance of [12, 31, 39, 46, 47, 105, 46, 39, 12]) {
    const depths = [distance, 10, 90, 60 - distance / 2, 12];
    depths.forEach((d, i) => fish.setMatrixAt(i, matrix.makeTranslation(i, 0, -d)));
    hideInstance(fish, 4);
    fish.sync(false, main);
    const visible = [];
    for (const mesh of fish.parts) {
      const { aDetail, aPhase, aRate } = mesh.geometry.attributes;
      for (let j = 0; j < mesh.count; j++) {
        const id = mesh.instanceMatrix.array[j * 16 + 12];
        assert.equal(mesh.sourceIds[j], id);
        visible.push(id);
        assert.equal(aPhase.getX(j), phases[id]);
        assert.equal(aRate.getX(j), rates[id]);
        assert.equal(mesh.instanceColor.getX(j), id / 8);
        assert.equal(aDetail.getX(j) === 1, mesh === far);
        if (depths[id] <= 30) assert.equal(aDetail.getX(j), 0);
        if (depths[id] >= 47) assert.equal(mesh, far);
        if (depths[id] === 39) assert.ok(aDetail.getX(j) > 0 && aDetail.getX(j) < 1);
      }
    }
    assert.deepEqual(visible.sort(), [0, 1, 2, 3]);
  }
  for (let i = 0; i < fish.count; i++) hideInstance(fish, i);
  fish.sync(false, main);
  assert.ok(fish.parts.every(mesh => !mesh.visible && !mesh.count));
});

test('画外的珊瑚仍在阴影里，转向后相机和太阳各自只画可见实例', () => {
  const { group } = fixture(coralDetail('table'), [40, 40]);
  group.setMatrixAt(0, new Matrix4().makeTranslation(-65, 0, -40));
  group.setMatrixAt(1, new Matrix4().makeTranslation(65, 0, -40));
  group.sync();
  const sun = new DirectionalLight();
  sun.position.set(0, 0, 10);
  Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 0.1, far: 200 });
  sun.shadow.camera.updateProjectionMatrix();
  const details = new DetailView(sun);
  const view = camera.clone();
  const sample = () => group.updateChunks(view, 0.013, 1, details.update(view, true, innerHeight));
  sample();
  const { mesh, shadow } = group.batches[0];
  assert.equal(mesh.visible, false);
  assert.equal(shadow.mesh.count, 2);
  assert.ok(shadow.mesh.castShadow && !mesh.castShadow);
  assert.ok(sun.shadow.camera.layers.test(shadow.mesh.layers));
  assert.equal(view.layers.test(shadow.mesh.layers), false);
  view.position.x = 65;
  view.updateMatrixWorld();
  sample();
  assert.equal(mesh.count, 1);
  assert.equal(mesh.sourceIds[0], 1);
  assert.equal(shadow.mesh.count, 2);
  assert.equal(mesh.geometry.attributes.aDetail.getX(0), shadow.mesh.geometry.attributes.aDetail.getX(1));
});

test('高清先写沙床深度，再画近景、远景和水体背景；透明物件仍交给原排序', () => {
  for (const transparent of [false, true]) {
    const material = new MeshStandardMaterial({ transparent });
    const geometry = new SphereGeometry(1, 64, 40);
    const detail = prepareDetail(geometry, material, coralDetail('table'));
    const group = new VariantInstances(2, { chunked: true });
    group.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, -10));
    group.setMatrixAt(1, new Matrix4().makeTranslation(0, 0, -100));
    group.setParts([{ geometry, material, detail }]);
    group.updateChunks(camera, 0.013, 1, main);
    const [near, far] = group.parts;
    assert.equal(near.count, 1);
    assert.equal(far.count, 1);
    assert.ok(OPAQUE_ORDER.seabedDepth < near.renderOrder);
    assert.equal(far.renderOrder, transparent ? near.renderOrder : OPAQUE_ORDER.far);
    if (!transparent) assert.ok(near.renderOrder < far.renderOrder && far.renderOrder < OPAQUE_ORDER.background);
  }
});

test('同款植物跨区块合批，降低密度时保留和原版逐块抽取相同的植株', () => {
  const { group } = fixture(plantDetail('grass'), [10, 12, 14, 38, 40, 42, 72, 74, 76]);
  const ids = () => group.parts.flatMap(m => [...m.sourceIds.slice(0, m.count)]).sort();
  group.updateChunks(camera, 0.013, 1, main);
  assert.equal(group.parts.length, 2);
  assert.equal(ids().length, 9);
  group.updateChunks(camera, 0.013, 0.6, main);
  assert.deepEqual(ids(), [0, 1, 3, 4, 6, 7]);
  group.updateChunks(camera, 0.013, 1, main);
  assert.equal(ids().length, 9);
});

test('停留时不重复传静态实例，游近时只更新实际变化的渐变值', () => {
  const { group } = fixture(plantDetail('grass'), [34, 37, 82]);
  const [near, far] = group.parts;
  const view = camera.clone();
  const details = new DetailView();
  const versions = () => group.parts.map(m => [m.instanceMatrix.version, m.geometry.attributes.aDetail.version]);
  const sample = () => group.updateChunks(view, 0.013, 1, details.update(view, false, innerHeight));
  sample();
  assert.equal(near.count, 2);
  assert.equal(far.count, 1);
  const initial = versions();
  sample();
  assert.deepEqual(versions(), initial);
  view.position.z = -1;
  view.updateMatrixWorld();
  sample();
  assert.deepEqual(versions(), [[initial[0][0], initial[0][1] + 1], initial[1]]);
});

test('鱼群位于镜头外时不提交颜色绘制，返回视野后仍用原实例和相位', () => {
  const material = new MeshStandardMaterial();
  const geometry = new SphereGeometry(0.35, 40, 28);
  const detail = prepareDetail(geometry, material, fishDetail('blueTang'));
  const fish = new VariantInstances(2, { dynamic: true, skipHidden: true });
  fish.setAttribute('aPhase', new Float32Array([0.3, 0.5]));
  fish.setParts([{ geometry, material, detail }]);
  fish.setMatrixAt(1, new Matrix4().makeTranslation(1, 0, -17));
  for (const x of [0, 100, -100, 2]) {
    fish.setMatrixAt(0, new Matrix4().makeTranslation(x, 0, -18));
    fish.sync(false, main);
    const [near, far] = fish.parts;
    assert.equal(far.count, 0);
    assert.equal(near.count, Math.abs(x) > 10 ? 1 : 2);
    assert.equal(near.sourceIds[near.count - 1], 1);
    assert.equal(near.geometry.attributes.aPhase.getX(near.count - 1), 0.5);
  }
});

test('同一属性合并未绘制的多帧改动，显卡消费后从新范围开始', () => {
  const attr = new InstancedBufferAttribute(new Float32Array(32 * 16), 16);
  const changes = new InstanceChanges(attr);
  changes.touch(9);
  changes.touch(12);
  changes.upload();
  assert.deepEqual(attr.updateRanges, [{ start: 9 * 16, count: 4 * 16 }]);
  // 上一帧被裁掉，新的请求不应覆盖尚未提交的末尾。
  changes.touch(7);
  changes.upload();
  assert.deepEqual(attr.updateRanges, [{ start: 7 * 16, count: 6 * 16 }]);
  attr.clearUpdateRanges();
  changes.upload();
  uploadInstances(attr, 0, 0);
  assert.equal(attr.version, 2);
  changes.touch(3);
  changes.upload();
  assert.deepEqual(attr.updateRanges, [{ start: 48, count: 16 }]);
});

test('鱼只移动时保持摆尾和颜色缓冲，原地换色、进出视野时只提交改变的槽位', () => {
  const geometry = new SphereGeometry(0.35, 40, 28);
  const material = new MeshStandardMaterial();
  const detail = prepareDetail(geometry, material, fishDetail('blueTang'));
  const fish = new VariantInstances(4, { dynamic: true });
  fish.setAttribute('aPhase', new Float32Array([0.25, 0.5, 0.75, 1]));
  for (let i = 0; i < 4; i++) {
    fish.setMatrixAt(i, new Matrix4().makeTranslation(i === 3 ? 100 : i, 0, -18));
    fish.setColorAt(i, new Color(1, 0, 0));
  }
  fish.setParts([{ geometry, material, detail }]);
  fish.sync(false, main);
  const mesh = fish.parts[0];
  const phase = mesh.geometry.attributes.aPhase;
  const { instanceMatrix: matrix, instanceColor: color } = mesh;
  const consumed = () => [matrix, color, phase].forEach(a => a.clearUpdateRanges());
  assert.equal(mesh.count, 3);
  assert.deepEqual(matrix.updateRanges, [{ start: 0, count: 48 }]);
  consumed();
  fish.setMatrixAt(1, new Matrix4().makeTranslation(1, 0, -19));
  fish.sync(false, main);
  assert.deepEqual(phase.updateRanges, []);
  assert.deepEqual(color.updateRanges, []);
  fish.setColorAt(1, new Color(0, 0, 1));
  fish.sync(false, main);
  assert.deepEqual(color.updateRanges, [{ start: 3, count: 3 }]);
  consumed();
  fish.setMatrixAt(0, new Matrix4().makeTranslation(100, 0, -18));
  fish.sync(false, main);
  assert.deepEqual(phase.updateRanges, [{ start: 0, count: 2 }]);
  assert.equal(phase.getX(0), 0.5);
  assert.equal(color.getZ(0), 1);
});

test('一片海草整片进入远景、被视野裁切、重新出现时保持位置、颜色和数量', () => {
  const geometry = new SphereGeometry(0.35, 40, 28);
  const material = new MeshStandardMaterial();
  const detail = prepareDetail(geometry, material, plantDetail('grass'));
  const plants = new VariantInstances(8, { chunked: true, padding: 0.4 });
  for (let i = 0; i < plants.count; i++) {
    plants.setMatrixAt(i, new Matrix4().makeTranslation(3 + 2 * i, 0, -104));
    plants.setColorAt(i, new Color(i / 8, 0.5, 1));
  }
  plants.setParts([{ geometry, material, detail }]);
  const view = camera.clone();
  const details = new DetailView();
  const [near, far] = plants.parts;
  for (const [x, z] of [[0, 0], [0, 0], [116, 0], [200, 0], [0, 0], [0, -68], [0, 0]]) {
    view.position.set(x, 0, z);
    view.updateMatrixWorld();
    plants.updateChunks(view, 0.013, 1, details.update(view, false, innerHeight));
    assert.equal(near.count, z ? 8 : 0);
    if (x === 116) assert.ok(far.count > 0 && far.count < 8);
    else assert.equal(far.count, !x && !z ? 8 : 0);
    for (const m of plants.parts) for (let i = 0; i < m.count; i++) {
      const source = m.sourceIds[i];
      assert.equal(m.instanceMatrix.array[i * 16 + 12], 3 + 2 * source);
      assert.equal(m.instanceColor.getX(i), source / 8);
    }
  }
});
