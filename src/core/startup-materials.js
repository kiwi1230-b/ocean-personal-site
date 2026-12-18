// 有些驱动在第一次真正绘制时才生成本机指令。利用进场的几帧，每帧只试绘一种迟到的材质。
// 复用正式模型的光照、实例颜色和动画补丁，不提前下载远处珊瑚的大贴图。
import { Color, DataTexture, DoubleSide, InstancedBufferAttribute, InstancedMesh,
  Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, Scene } from 'three';
import { patchDetail } from './distance-detail.js';
import { compileForScene, compileInBatches } from './model-warmup.js';

const SLOTS = ['shrimp', 'vase', 'branchA'];
const SAMPLE_HEIGHT = -10000;

// 对齐 FullScreenQuad 的属性，避免首帧才同步查询镜片或调色程序。
export function prepareScreen(renderer, camera, material) {
  const screen = new Mesh(new PlaneGeometry().deleteAttribute('normal'), material);
  return compileForScene(renderer, screen, camera, new Scene(), null);
}

export function preparePostMaterials(renderer, camera, sceneTarget, { dof, ao, bloom, sanitize, grade }) {
  // 后期通道不在海景的对象树里。提前编译景深、泛光和最终调色，避免首次绘制串行等候。
  const passes = new Scene();
  // 与 Three 的全屏三角形保持相同的属性，空几何或额外法线都会生成不同的程序。
  const geometry = new PlaneGeometry().deleteAttribute('normal');
  const materials = [dof?.material];
  if (bloom) {
    if (!dof || ao) materials.push(sanitize.material);
    materials.push(bloom.materialHighPassFilter, ...bloom.separableBlurMaterials,
      bloom.compositeMaterial, bloom.blendMaterial);
  }
  for (const material of materials) if (material) passes.add(new Mesh(geometry, material));
  return Promise.all([
    compileInBatches(renderer, passes, camera, sceneTarget),
    prepareScreen(renderer, camera, grade.material),
  ]);
}

export function startupMaterials(scene) {
  const map = new DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  map.needsUpdate = true;
  const samples = [];
  scene.traverse((inst) => {
    const slot = inst.modelSlot;
    if (!SLOTS.includes(slot)) return;
    const source = slot === 'vase' ? new MeshPhysicalMaterial() : new MeshStandardMaterial();
    source.side = DoubleSide;
    source.map = map;
    if (slot !== 'shrimp') source.normalMap = map;
    if (slot !== 'vase') source.roughnessMap = source.metalnessMap = map;
    const material = inst.opts.patch(source, slot + '-0-0', true);
    const geometry = new PlaneGeometry();
    const attribute = () => new InstancedBufferAttribute(new Float32Array(1), 1);
    for (const key of Object.keys(inst.attributes)) geometry.setAttribute(key, attribute());
    if (inst.opts.detail) {
      patchDetail(material);
      geometry.setAttribute('aDistant', geometry.attributes.position);
      geometry.setAttribute('aDetail', attribute());
    }
    const sample = new InstancedMesh(geometry, material, 1);
    if (inst.colors) sample.setColorAt(0, new Color());
    // 全部顶点在远裁剪面外，不写入画面、阴影或深度。编译阶段仍能遍历不可见的样本。
    sample.position.y = SAMPLE_HEIGHT;
    sample.frustumCulled = sample.visible = false;
    samples.push(sample);
  });
  for (const sample of samples) scene.add(sample);
  let next = -1; // 第一帧先准备光影和后期，从第二帧起依次试绘。
  let disposed = false;
  return {
    step() {
      if (next > 0) samples[next - 1].removeFromParent();
      if (next >= samples.length) return false;
      if (next >= 0) samples[next].visible = true;
      next++;
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const sample of samples) {
        sample.removeFromParent();
        sample.dispose();
        sample.geometry.dispose();
        sample.material.dispose();
      }
      next = 0;
      samples.length = 0;
      map.dispose();
    },
  };
}
