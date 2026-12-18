// 3D 模型加载：读取 public/models/models.json，把 .glb 模型加载并统一朝向、大小。
// 一个槽位可以有多个变体（如 brain_1.glb、brain_2.glb），场景会把实例轮流分给各个变体，减少重复感。
// 实例化物体（鱼、珊瑚、海草等）请用 core/variant-instances.js；单个物体（海龟、沉船）用 swapGroupWhenReady。
// 模型要求见 docs/模型制作规范.md
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { world } from './zones.js';

const PARALLEL_SLOTS = 4; // 下载并发数，同一槽位的变体会一起加载

/**
 * 每个"槽位"的规格：模型加载后会被缩放，使它沿 axis 方向的长度等于 size；
 * anchor = 'center' 时居中（游动的生物），'bottom' 时底部贴地（珊瑚、植物、物件）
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
  crab: { axis: 'z', size: 0.55, anchor: 'bottom' },
  starfish: { axis: 'x', size: 0.5, anchor: 'bottom' },
  // 珊瑚（直立，底部贴地）
  branchA: { axis: 'y', size: 1.6, anchor: 'bottom' }, // 模型比代码版本茂密，尺寸略小才协调
  branchB: { axis: 'y', size: 1.6, anchor: 'bottom' },
  brain: { axis: 'x', size: 2, anchor: 'bottom' },
  tube: { axis: 'y', size: 2, anchor: 'bottom' },
  vase: { axis: 'y', size: 1.6, anchor: 'bottom' },
  table: { axis: 'x', size: 2.3, anchor: 'bottom' },
  anemone: { axis: 'x', size: 1.2, anchor: 'bottom' },
  // 植物（直立，高度统一为 1，场景再按每丛的高度缩放；摆动由着色器完成）
  grass: { axis: 'y', size: 1, anchor: 'bottom' },
  kelp: { axis: 'y', size: 1, anchor: 'bottom' },
  // 地标
  shipwreck: { axis: 'z', size: 10, anchor: 'bottom' },
  // 站点物件（scene/markers.js；尺寸与代码生成版本一致）
  bottle: { axis: 'x', size: 1.6, anchor: 'bottom' }, // 躺在沙上的漂流瓶，按长度定尺寸
  sign: { axis: 'y', size: 2.3, anchor: 'bottom' }, // 旧船舵路牌，按高度定尺寸
};

const loaded = new Map(); // 槽位名 → [{ scene, animations }, ...]（每个变体一项）
const listeners = new Map(); // 槽位名 → 该槽位全部变体加载完成后要执行的回调

/** 回调先准备离屏对象，返回 { object, swap }。动态添加已加载的槽位时等调用方写完矩阵再替换。 */
export function onModelReady(slot, fn) {
  if (loaded.has(slot)) queueMicrotask(() => fn().swap());
  else listeners.set(slot, [...(listeners.get(slot) || []), fn]);
}

/** 槽位已加载的变体数量（0 表示没有模型） */
export function variantCount(slot) {
  return loaded.get(slot)?.length || 0;
}

/**
 * 启动时调用一次，不需要等待：场景先用代码生成的版本显示，模型在后台下载，到了就自动替换。
 * 所有画质都加载模型（压缩后很小，是画面质感的关键）。清单不存在或某个模型失败都不影响网站运行
 * 清单格式：{ "槽位名": { "file": "x.glb", "rotateY": 90 } } 或 { "槽位名": [ {...}, {...} ] }（多个变体）
 */
export async function loadModels(tier = 'high', warmup, sections = [], distance = 0) {
  const directory = `${import.meta.env.BASE_URL}models/`;
  let manifest = {};
  try {
    const res = await fetch(directory + 'models.json');
    if (res.ok) manifest = await res.json();
  } catch { /* 没有清单就全部用代码生成的版本 */ }

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const priority = modelPriority(sections, distance);
  const queue = Object.entries(manifest).sort(([a], [b]) => priority(a) - priority(b));
  const swaps = [];
  async function download([slot, value]) {
    if (!MODEL_SLOTS[slot]) return;
    const entries = (Array.isArray(value) ? value : [value]).filter((e) => e?.file);
    const variants = (await Promise.all(entries.map(async (entry) => {
      try {
        // 两套文件共用清单。更新途中轻量版还没到时，回退到同名原版。
        const url = directory + entry.file;
        const gltf = tier === 'high' ? await loader.loadAsync(url)
          : await loader.loadAsync(directory + 'lite/' + entry.file).catch(() => loader.loadAsync(url));
        normalize(gltf.scene, MODEL_SLOTS[slot], entry);
        return { scene: gltf.scene, animations: gltf.animations };
      } catch (err) {
        console.warn(`模型 ${slot}（${entry.file}）加载失败`, err);
        return null;
      }
    }))).filter(Boolean);
    if (!variants.length) return;
    loaded.set(slot, variants);
    const callbacks = listeners.get(slot);
    listeners.delete(slot);
    if (!callbacks) return;
    const build = () => callbacks.map((fn) => fn());
    if (!warmup) build().forEach((change) => change.swap());
    else swaps.push(warmup.enqueue(build).catch((err) => console.warn(`模型 ${slot} 预热失败，保留占位`, err)));
  }
  await Promise.all(Array.from({ length: PARALLEL_SLOTS }, async () => {
    while (queue.length) await download(queue.shift());
  }));
  await Promise.all(swaps);
}

// 依据布局决定下载顺序，画质切换后从上次的位置就近加载。站点增删或重新排序无需改列表。
function modelPriority(sections, distance) {
  const nearest = new Map([['clownfish', 0]]);
  const mark = (slot, d) => nearest.set(slot, Math.min(d, nearest.get(slot) ?? Infinity));
  for (const zone of world.zones) {
    const d = Math.max(0, zone.from - distance, distance - zone.to);
    for (const slot of [...Object.keys(zone.fish), ...Object.keys(zone.coralTypes), ...zone.wanderers]) mark(slot, d);
    for (const slot of ['grass', 'kelp', 'starfish']) if (zone[slot]) mark(slot, d);
    if (zone.crabs) mark('crab', d);
    if (zone.prop) mark(zone.prop, d);
  }
  for (const section of sections) mark(section.marker, Math.abs(section.distance - distance));
  return (slot) => nearest.get(slot) ?? Infinity;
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

/**
 * 取某个变体的静态几何体与材质（用于大量实例化的鱼、珊瑚等）：所有网格合并成一个几何体，
 * 多个材质时用分组。返回 { geometry, material }，没有模型时返回 null
 */
export function modelGeometry(slot, variant = 0) {
  const list = loaded.get(slot);
  if (!list) return null;
  const m = list[variant % list.length];
  const geos = [];
  const mats = [];
  m.scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    for (const key of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv'].includes(key)) g.deleteAttribute(key); // 只保留通用属性，便于合并
      else g.setAttribute(key, toFloat32(g.attributes[key]));
    }
    g.applyMatrix4(o.matrixWorld); // 必须先转成 float 再变换，原因见 toFloat32
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    geos.push(g);
    const mat = (Array.isArray(o.material) ? o.material[0] : o.material).clone(); // 克隆后再改，不动加载出来的原材质
    if (o.geometry.attributes.tangent) flipNormalY(mat); // 原来带切线：上面删掉了切线，要补上取反，见 flipNormalY
    mats.push(mat);
  });
  if (!geos.length) return null;
  // 都带索引时保留索引：共用的顶点只存一份、只算一次（拆开后顶点数是 2.5～6 倍）。有不带索引的就全部拆开，合并要求一致
  const parts = geos.every((g) => g.index) ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const geometry = mergeGeometries(parts, parts.length > 1);
  return { geometry, material: mats.length > 1 ? mats : mats[0] };
}

/**
 * 法线贴图的 y 取反。合并时删掉了切线，three 改用屏幕导数推算切线方向，这时法线贴图的 y 要取反。
 * 加载器（GLTFLoader）只给本来就没有切线的网格做了这一步；本来带切线的模型要在这里补上，
 * 否则凹凸有一个方向的明暗是反的（2026-12-16 修复）
 */
function flipNormalY(material) {
  if (material.normalScale) material.normalScale.y *= -1;
  if (material.clearcoatNormalScale) material.clearcoatNormalScale.y *= -1;
}

/**
 * 把顶点属性转成 Float32。meshopt 压缩后，坐标、法线、UV 存成归一化的 int16/int8，只能表示 -1～1。
 * 直接对它 applyMatrix4，放大后超过 ±1 的坐标写回时会溢出、绕到另一头：
 * 珊瑚高 1.6，上半截被甩到地下，拉出一片片竖直的面（2026-12-16 修复）
 */
function toFloat32(attr) {
  if (attr.array instanceof Float32Array && !attr.isInterleavedBufferAttribute) return attr;
  const n = attr.itemSize;
  const out = new Float32Array(attr.count * n);
  for (let i = 0; i < attr.count; i++) {
    for (let k = 0; k < n; k++) out[i * n + k] = attr.getComponent(i, k); // getComponent 会还原归一化
  }
  return new THREE.BufferAttribute(out, n);
}

// Three 为每次投影从原材质重新填入 map。实心物体的深度只由几何决定，
// 去掉本次深度绘制用不到的颜色贴图，让螃蟹、地标等沿用已经编译的投影程序。
function skipShadowColorMap(_renderer, object, _camera, _shadowCamera, _geometry, depth) {
  if (depth.isMeshDepthMaterial && !object.customDepthMaterial && !depth.alphaTest && !depth.alphaHash) {
    depth.map = null;
  }
}

export function enableModelShadow(mesh) {
  mesh.castShadow = true;
  mesh.onBeforeShadow = skipShadowColorMap;
}

/** 克隆一份完整模型（带骨骼动画时用于海龟等少量生物），返回 { object, mixer } */
export function instantiateModel(slot, variant = 0) {
  const list = loaded.get(slot);
  if (!list) return null;
  const m = list[variant % list.length];
  const object = m.scene.clone(true);
  let mixer = null;
  if (m.animations.length) {
    mixer = new THREE.AnimationMixer(object);
    mixer.clipAction(m.animations[0]).play(); // 播放第一个动画（如游泳）
  }
  object.traverse((o) => { if (o.isMesh) enableModelShadow(o); });
  return { object, mixer };
}

// 只清理代码生成的占位网格，保留站点光晕和 GLB 共用资源。
export function clearPlaceholder(group) {
  const resources = new Set();
  group.traverse((node) => {
    if (!node.isMesh) return;
    resources.add(node.geometry);
    eachMaterial(node.material, (mat) => {
      resources.add(mat);
      if (mat.map?.isCanvasTexture) resources.add(mat.map);
    });
  });
  for (const resource of resources) resource.dispose();
  for (const child of [...group.children]) if (!child.isSprite) group.remove(child);
}

/**
 * 单个物体（海龟、蝠鲼、沉船）的"后到替换"：模型可用时，清空 group 里的代码生成版本，换上模型
 * @param {number} variant 用第几个变体（多只海龟可以各用一个）
 * @param {Function} [onSwap] ({ object, mixer }) => 替换后的回调
 * @param {Function} [prepare] 预编译前给材质加动画
 */
export function swapGroupWhenReady(slot, group, onSwap, variant = 0, prepare) {
  onModelReady(slot, () => {
    const model = instantiateModel(slot, variant);
    prepare?.(model);
    return {
      object: model.object,
      swap() {
        clearPlaceholder(group);
        group.add(model.object);
        onSwap?.(model);
      },
    };
  });
}

/** 对一个材质或材质数组逐个执行 fn（例如给模型材质注入焦散、摆尾） */
export function eachMaterial(material, fn) {
  return Array.isArray(material) ? material.map(fn) : fn(material, 0);
}
