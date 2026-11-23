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

/** 启动时调用一次：读取清单并加载所有模型。清单不存在或某个模型失败都不影响网站运行 */
export async function loadModels() {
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
