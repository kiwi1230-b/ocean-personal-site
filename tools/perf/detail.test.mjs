import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Matrix4, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, SphereGeometry } from 'three';

globalThis.location = new URL('http://localhost/');
globalThis.innerHeight = 900;
const { clusterVertices, coralDetail, plantDetail, prepareDetail } = await import('../../src/core/distance-detail.js');
const { VariantInstances } = await import('../../src/core/variant-instances.js');

const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 400);
camera.updateMatrixWorld();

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

test('珊瑚逐株平滑过渡，前进和后退一致，最后一株完全收拢才精简整组索引', () => {
  const { group, detail, geometry } = fixture(coralDetail('table'), [40, 47]);
  const mesh = group.parts[0];
  const weights = mesh.geometry.attributes.aDetail.array;
  assert.equal(group.parts.length, 1);
  assert.equal(geometry.attributes.uv, mesh.geometry.attributes.uv);
  assert.equal(geometry.attributes.normal, mesh.geometry.attributes.normal);
  assert.ok(mesh.customDepthMaterial);
  const view = camera.clone();
  function sample(z) {
    view.position.z = z;
    view.updateMatrixWorld();
    group.updateChunks(view, 0.013);
    assert.equal(mesh.geometry.index, weights.every(w => w === 1) ? detail.reduced : detail.full);
    return [...weights];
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
  group.updateChunks(camera, 0.013);
  assert.deepEqual([...group.parts[0].geometry.attributes.aDetail.array], [1, 0]);
});
