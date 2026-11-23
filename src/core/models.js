// 3D 模型加载：读取 public/models/models.json，把 .glb 模型加载并统一朝向、大小。
// 场景模块用 modelGeometry() / instantiateModel() 取模型；没有提供模型的位置自动使用代码生成的版本。
// 模型要求见 docs/模型制作规范.md
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * 每个"槽位"的规格：模型加载后会被缩放，使它沿 axis 方向的长度等于 size；
 * anchor = 'center' 时居中（游动的生物），'bottom' 时底部贴地（珊瑚、物件）
 * 尺寸与代码生成版本保持一致，换模型后场景比例不变
 */
export const MODEL_SLOTS = {
  // 鱼（头朝 +X）
  clownfish: { axis: 'x', size: 0.55, anchor: 'center' },
  blueTang: { axis: 'x', size: 0.9, anchor: 'center' },
  yellowTang: { axis: 'x', size: 0.7, anchor: 'center' },
  butterfly: { axis: 'x', size: 0.6, anchor: 'center' },
  parrotfish: { axis: 'x', size: 1.6, anchor: 'center' },
  anthias: { axis: 'x', size: 0.4, anchor: 'center' },
  chromis: { axis: 'x', size: 0.32, anchor: 'center' },
  shrimp: { axis: 'x', size: 0.36, anchor: 'center' },
  // 大型生物（头朝 +X）
  turtle: { axis: 'x', size: 2.6, anchor: 'center' },
  manta: { axis: 'z', size: 5, anchor: 'center' }, // 蝠鲼按翼展（Z 方向）定尺寸
  seahorse: { axis: 'y', size: 1.5, anchor: 'center' },
  crab: { axis: 'z', size: 0.9, anchor: 'bottom' },
  starfish: { axis: 'x', size: 0.75, anchor: 'bottom' },
  // 珊瑚（直立，底部贴地）
  branchA: { axis: 'y', size: 2.4, anchor: 'bottom' },
  branchB: { axis: 'y', size: 2.4, anchor: 'bottom' },
  fan: { axis: 'y', size: 2.2, anchor: 'bottom' },
  brain: { axis: 'x', size: 2, anchor: 'bottom' },
  tube: { axis: 'y', size: 2, anchor: 'bottom' },
  vase: { axis: 'y', size: 1.6, anchor: 'bottom' },
  table: { axis: 'x', size: 2.3, anchor: 'bottom' },
  anemone: { axis: 'x', size: 1.2, anchor: 'bottom' },
  // 地标
  shipwreck: { axis: 'z', size: 10, anchor: 'bottom' },
};

const loaded = new Map(); // 槽位名 → { scene, animations }
const listeners = new Map(); // 槽位名 → 模型加载完成后要执行的回调

/** 某个槽位的模型可用时执行 fn（已加载则立即执行） */
export function onModelReady(slot, fn) {
  if (loaded.has(slot)) fn();
  else listeners.set(slot, [...(listeners.get(slot) || []), fn]);
}

/**
 * 启动时调用一次，不需要等待：场景先用代码生成的版本显示，模型在后台下载，到了就自动替换。
 * 低画质设备不加载模型（省流量、省性能）。清单不存在或某个模型失败都不影响网站运行
 */
export async function loadModels(quality) {
  if (quality?.tier === 'low') return;
  let manifest = {};
  try {
    const res = await fetch('/models/models.json');
    if (res.ok) manifest = await res.json();
  } catch { /* 没有清单就全部用代码生成的版本 */ }

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  await Promise.all(Object.entries(manifest).map(async ([slot, entry]) => {
    if (!MODEL_SLOTS[slot] || !entry?.file) return;
    try {
      const gltf = await loader.loadAsync(`/models/${entry.file}`);
      normalize(gltf.scene, MODEL_SLOTS[slot], entry);
      loaded.set(slot, { scene: gltf.scene, animations: gltf.animations });
      (listeners.get(slot) || []).forEach((fn) => fn());
      listeners.delete(slot);
    } catch (err) {
      console.warn(`模型 ${slot}（${entry.file}）加载失败，使用代码生成的版本`, err);
    }
  }));
}

// 统一朝向与大小：先按清单里的 rotateX/Y/Z（角度）旋转，再缩放、对齐
function normalize(root, spec, entry) {
  const d = THREE.MathUtils.degToRad;
  root.rotation.set(d(entry.rotateX || 0), d(entry.rotateY || 0), d(entry.rotateZ || 0));
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const s = (spec.size / (size[spec.axis] || 1)) * (entry.scale || 1);
  root.scale.setScalar(s);
  root.updateMatrixWorld(true);
  box.setFromObject(root);
  const c = box.getCenter(new THREE.Vector3());
  root.position.sub(new THREE.Vector3(c.x, spec.anchor === 'bottom' ? box.min.y : c.y, c.z));
  root.updateMatrixWorld(true);
}

export function hasModel(slot) {
  return loaded.has(slot);
}

/**
 * 取模型的静态几何体与材质（用于大量实例化的鱼、珊瑚等）：所有网格合并成一个几何体，
 * 多个材质时用分组。返回 { geometry, material }，没有模型时返回 null
 */
export function modelGeometry(slot) {
  const m = loaded.get(slot);
  if (!m) return null;
  const geos = [];
  const mats = [];
  m.scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const key of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv'].includes(key)) g.deleteAttribute(key); // 只保留通用属性，便于合并
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    geos.push(g.index ? g.toNonIndexed() : g);
    mats.push(Array.isArray(o.material) ? o.material[0] : o.material);
  });
  if (!geos.length) return null;
  const geometry = mergeGeometries(geos, geos.length > 1);
  return { geometry, material: mats.length > 1 ? mats.map((x) => x.clone()) : mats[0].clone() };
}

/** 克隆一份完整模型（带骨骼动画时用于海龟等少量生物），返回 { object, mixer } */
export function instantiateModel(slot) {
  const m = loaded.get(slot);
  if (!m) return null;
  const object = m.scene.clone(true);
  let mixer = null;
  if (m.animations.length) {
    mixer = new THREE.AnimationMixer(object);
    mixer.clipAction(m.animations[0]).play(); // 播放第一个动画（如游泳）
  }
  object.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { object, mixer };
}

/**
 * 单个物体（海龟、蝠鲼、沉船）的"后到替换"：模型可用时，清空 group 里的代码生成版本，换上模型
 * @param {Function} [onSwap] ({ object, mixer }) => 替换后的回调
 */
export function swapGroupWhenReady(slot, group, onSwap) {
  onModelReady(slot, () => {
    const model = instantiateModel(slot);
    group.clear();
    group.add(model.object);
    onSwap?.(model);
  });
}

/** 对一个材质或材质数组逐个执行 fn（例如给模型材质注入焦散、摆尾） */
export function eachMaterial(material, fn) {
  return Array.isArray(material) ? material.map(fn) : fn(material, 0);
}

/**
 * 实例化物体通用写法：有模型就用模型的几何与材质，否则用代码生成的版本
 * @param {string} slot           槽位名（见 MODEL_SLOTS）
 * @param {Function} makeGeometry 没有模型时生成几何体
 * @param {Function} makeMaterial 没有模型时生成材质
 * @param {Function} patch        (material, key) => 处理后的材质，用于注入焦散、动画等；key 可用作着色器缓存标识
 * @returns {{ geometry, material, isModel: boolean }}
 */
export function modelOrFallback(slot, makeGeometry, makeMaterial, patch) {
  const model = modelGeometry(slot);
  const material = eachMaterial(model?.material ?? makeMaterial(), (m, i) => patch(m, `${slot}-${i}`));
  return { geometry: model?.geometry ?? makeGeometry(), material, isModel: !!model };
}

/** 替换为模型后，把所有实例颜色设为白色，让模型显示自己的贴图原色 */
export function whitenInstances(mesh) {
  if (!mesh.instanceColor) return;
  const white = new THREE.Color('#ffffff');
  for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, white);
  mesh.instanceColor.needsUpdate = true;
}

/**
 * 创建"模型到了自动替换"的实例化网格：先用 build() 的结果（模型没到时是代码生成的版本）创建，
 * 模型下载完成后再调用 build() 换上模型的几何与材质，保留每个实例的位置、颜色和自定义实例属性
 * @param {Function} build    () => modelOrFallback(...) 的结果
 * @param {number} count      实例数量
 * @param {Function} [onSwap] (mesh) => 替换完成后的回调，例如把实例颜色调成白色以显示模型原色
 * @returns {{ mesh: THREE.InstancedMesh, isModel: boolean }}
 */
export function createInstancedWithModel(slot, build, count, onSwap) {
  const first = build();
  const mesh = new THREE.InstancedMesh(first.geometry, first.material, count);
  if (!first.isModel) {
    onModelReady(slot, () => {
      const next = build();
      for (const [key, attr] of Object.entries(mesh.geometry.attributes)) {
        if (attr.isInstancedBufferAttribute) next.geometry.setAttribute(key, attr);
      }
      mesh.geometry.dispose();
      mesh.geometry = next.geometry;
      mesh.material = next.material;
      if (mesh.boundingSphere) mesh.computeBoundingSphere(); // 形状变了，重新计算视锥剔除范围
      onSwap?.(mesh);
    });
  }
  return { mesh, isModel: first.isModel };
}
