// 可换模型、可多变体的实例化物体（鱼群、珊瑚、海草、海马、螃蟹、海星共用）
// 用法和 InstancedMesh 类似：setMatrixAt / setColorAt 写入每个实例，写完调用 sync()。
// 实例 i 分给第 i % N 个变体。静态物体再沿路线分块，各块共享模型几何和材质，独立剔除。
import * as THREE from 'three';
import { hasModel, onModelReady, variantCount, modelGeometry, eachMaterial, enableModelShadow } from './models.js';
import { detailGeometry, detailProgress, prepareDetail, setupShadowMesh, staticBounds } from './distance-detail.js';
import { OPAQUE_ORDER } from './env.js';
import { InstanceChanges } from './instance-upload.js';

const CHUNK_DEPTH = 32; // 每块沿路线的长度（米）
// 指数雾中，剩余颜色占比 exp(-3²) 约万分之一。按区域雾浓度换算距离，水面附近比深海看得更远。
const FOG_LIMIT = 3;
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const _sphere = new THREE.Sphere();
const SWIM_RADIUS = 1.3; // 最大摆尾幅度为体长的 14%，多留 30% 半径。

// 鱼身等比缩放，直接从实例数组取得世界包围球，省去反复拆装整套变换矩阵。
function fishSphere(source, m, i) {
  const { x, y, z } = source.center;
  const o = i * 16;
  _sphere.center.set(
    m[o] * x + m[o + 4] * y + m[o + 8] * z + m[o + 12],
    m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + m[o + 13],
    m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + m[o + 14],
  );
  _sphere.radius = source.radius * Math.sqrt(m[o] ** 2 + m[o + 1] ** 2 + m[o + 2] ** 2);
  return _sphere;
}

export class VariantInstances extends THREE.Group {
  /**
   * @param {number} count 实例数量
   * @param {object} opts  { castShadow, receiveShadow, dynamic（每帧都动）, skipHidden（跳过缩放为 0 的实例）, chunked（静态分块）, padding（顶点摆动的余量）}
   */
  constructor(count, opts = {}) {
    super();
    this.count = count;
    this.opts = opts;
    this.isModel = false;
    this.matrices = new Float32Array(count * 16); // 全部实例的矩阵（CPU 端保留一份，换模型时据此重建）
    this.colors = null;
    this.attributes = {}; // 自定义的每实例属性，如鱼的 aPhase
    this.parts = [];
    this.templates = [];
    this.batches = [];
    this.density = 1;
  }

  /** 设置各变体的 { geometry, material }，重建网格并写入现有实例数据 */
  setParts(parts) {
    this.templates.forEach(({ geometry }) => geometry.dispose());
    this.templates = parts;
    this.layoutDirty = true;
    this.sync(true);
  }

  #rebuild() {
    const release = ({ mesh, ownGeometry }) => {
      mesh.dispose();
      if (ownGeometry) mesh.geometry.dispose();
      this.remove(mesh);
    };
    for (const batch of this.batches) {
      release(batch);
      if (batch.far) release(batch.far);
      if (batch.shadow) release(batch.shadow);
    }
    this.layoutDirty = false;
    const k = this.templates.length;
    const groups = new Map();
    for (let i = 0; i < this.count && k; i++) {
      // 静态物体按原来的区块保留布局和降密度顺序。游动的鱼预留所有位置。
      if (this.opts.chunked && (!this.matrices[i * 16 + 15] || (this.opts.skipHidden && this.#isHidden(i)))) continue;
      const chunk = this.opts.chunked ? Math.floor(-this.matrices[i * 16 + 14] / CHUNK_DEPTH) : 0;
      const key = chunk * k + i % k;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(i);
    }
    const attributes = Object.entries(this.attributes);
    const make = (p, count, shadow = false) => {
      const ownGeometry = !!p.detail || (this.opts.chunked && attributes.length > 0);
      const geometry = p.detail ? detailGeometry(p.geometry, count) : ownGeometry ? p.geometry.clone() : p.geometry;
      const mesh = new THREE.InstancedMesh(geometry, p.material, count);
      if (this.opts.castShadow && !p.detail) enableModelShadow(mesh);
      mesh.receiveShadow = !!this.opts.receiveShadow && !shadow;
      if (this.opts.dynamic || p.detail) {
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      }
      if (shadow) setupShadowMesh(mesh);
      if (p.detail) {
        mesh.sourceIds = new Int32Array(count).fill(-1);
        mesh.count = 0;
      }
      if (this.colors && !shadow) mesh.setColorAt(0, _c);
      const local = shadow ? [] : attributes.map(([name, { array, size }]) => {
        const attr = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
        if (this.opts.dynamic) attr.setUsage(THREE.DynamicDrawUsage);
        mesh.geometry.setAttribute(name, attr);
        return { array, size, attr, changes: new InstanceChanges(attr) };
      });
      this.add(mesh);
      return {
        mesh, local, ownGeometry,
        matrixChanges: new InstanceChanges(mesh.instanceMatrix),
        colorChanges: mesh.instanceColor && new InstanceChanges(mesh.instanceColor),
        detailChanges: p.detail && new InstanceChanges(geometry.attributes.aDetail),
        transforms: mesh.instanceMatrix.array, tints: mesh.instanceColor?.array,
        weights: geometry.attributes.aDetail?.array,
      };
    };
    this.batches = [];
    // 同款模型跨区块合批。每个变体最多两次颜色绘制和一次太阳投影。
    const merged = new Map();
    for (const indices of groups.values()) {
      const p = this.templates[indices[0] % k];
      if (!p.detail) {
        this.batches.push({ ...make(p, indices.length), indices });
        continue;
      }
      if (!merged.has(p)) merged.set(p, []);
      merged.get(p).push(indices);
    }
    for (const [p, chunks] of merged) {
      const count = chunks.reduce((n, list) => n + list.length, 0);
      const batch = make(p, count);
      const far = make(p, count);
      // 近景先写深度。不改批内顺序，保留交界处深度相同时的颜色；透明材质仍由 Three 排序。
      if (!p.material.transparent && p.material.depthTest && p.material.depthWrite) far.mesh.renderOrder = OPAQUE_ORDER.far;
      far.mesh.geometry.setIndex(p.detail.reduced);
      far.mesh.geometry.attributes.aDetail.array.fill(1);
      const shadow = this.opts.castShadow ? make(p, count, true) : null;
      this.batches.push({ ...batch, chunks, detail: p.detail, far, shadow, bounds: null });
    }
    this.parts = this.batches.flatMap(({ mesh, far }) => far ? [mesh, far.mesh] : [mesh]);
  }

  setMatrixAt(i, matrix) {
    matrix.toArray(this.matrices, i * 16);
    if (this.opts.chunked) this.layoutDirty = true;
  }

  setColorAt(i, color) {
    if (!this.colors) {
      this.colors = new Float32Array(this.count * 3).fill(1);
      this.layoutDirty = true;
    }
    color.toArray(this.colors, i * 3);
  }

  getColorAt(i, color) { return color.fromArray(this.colors, i * 3); }

  /** 每实例属性（数组长度 = count × size），换模型后会自动带到新网格上 */
  setAttribute(name, array, size = 1) {
    this.attributes[name] = { array, size };
    this.layoutDirty = true;
    this.sync();
  }

  /** 以镜头空间的深度计算雾，整块的最近点都被雾遮住时才跳过。各块的实例矩阵使用世界坐标。 */
  updateChunks(camera, fogDensity, density = 1, details = null) {
    if (this.density !== density) {
      this.density = density;
      this.sync();
    }
    const view = camera.matrixWorldInverse.elements;
    const far = FOG_LIMIT / fogDensity;
    for (const batch of this.batches) {
      if (batch.detail) {
        this.#packDetail(batch, details, far);
        continue;
      }
      const { mesh } = batch;
      const { center, radius } = mesh.boundingSphere;
      const depth = -(view[2] * center.x + view[6] * center.y + view[10] * center.z + view[14]);
      mesh.visible = mesh.count > 0 && depth - radius <= far;
    }
  }

  /** 把 CPU 端的矩阵与颜色写到各个网格；静态物体同时重算视锥剔除范围 */
  sync(bounds = !this.opts.dynamic, details = null) {
    if (this.layoutDirty) this.#rebuild();
    for (const batch of this.batches) {
      if (batch.detail) {
        if (details) this.#packDetail(batch, details, Infinity);
        else if (!this.opts.dynamic) {
          batch.mesh.sourceIds.fill(-1);
          batch.far.mesh.sourceIds.fill(-1);
          batch.shadow?.mesh.sourceIds.fill(-1);
          batch.bounds = staticBounds(batch.chunks, this.matrices, batch.mesh.geometry, this.density);
        }
        continue;
      }
      const { mesh, indices } = batch;
      mesh.count = 0;
      const limit = Math.round(indices.length * this.density);
      for (let n = 0; n < limit; n++) {
        const i = indices[limit === indices.length ? n : Math.floor(n * indices.length / limit)];
        if (this.opts.skipHidden && this.#isHidden(i)) continue;
        this.#write(batch, i);
      }
      this.#upload(batch);
      if (bounds) {
        mesh.computeBoundingSphere();
        mesh.boundingSphere.radius += this.opts.padding || 0;
      }
    }
  }

  #packDetail(batch, view, fogLimit) {
    const { mesh, detail, bounds, far, shadow } = batch;
    mesh.count = far.mesh.count = 0;
    if (shadow) shadow.mesh.count = 0;
    const sun = shadow && view.shadow;
    const padding = this.opts.padding || 0;
    const indices = batch.chunks[0]; // 动态实例没有静态分块
    const limit = bounds ? bounds.length / 5 : indices.length;
    const m = view.view;
    const focal = view.focal;
    for (let n = 0; n < limit; n++) {
      const i = bounds ? bounds[n * 5 + 4] : indices[n];
      if (bounds) {
        _sphere.center.fromArray(bounds, n * 5);
        _sphere.radius = bounds[n * 5 + 3];
      } else {
        if (this.opts.skipHidden && this.#isHidden(i)) continue;
        fishSphere(mesh.geometry.boundingSphere, this.matrices, i);
      }
      const radius = _sphere.radius;
      _sphere.radius = bounds ? radius + padding : radius * SWIM_RADIUS;
      const { x, y, z } = _sphere.center;
      const depth = -(m[2] * x + m[6] * y + m[10] * z + m[14]);
      if (depth - _sphere.radius > fogLimit || (!sun && depth + _sphere.radius < 0)) continue;
      const visible = view.main.intersectsSphere(_sphere);
      const casts = sun && sun.intersectsSphere(_sphere);
      if (!visible && !casts) continue;
      const weight = detailProgress(detail, depth, radius, focal);
      if (visible) this.#write(weight === 1 ? far : batch, i, weight);
      if (casts) this.#write(shadow, i, weight);
    }
    this.#upload(batch);
    this.#upload(far);
    if (shadow) this.#upload(shadow);
  }

  #write(batch, i, weight) {
    const { mesh, weights, transforms, tints, local } = batch;
    const j = mesh.count++;
    if (weights) {
      // 渐变值和变换矩阵分别更新。停在原地时不会重复上传整片静态植被。
      if (weights[j] !== Math.fround(weight)) {
        weights[j] = weight;
        batch.detailChanges.touch(j);
      }
      if (!this.opts.dynamic && mesh.sourceIds[j] === i) return;
      mesh.sourceIds[j] = i;
    }
    batch.matrixChanges.touch(j);
    for (let k = 0; k < 16; k++) transforms[j * 16 + k] = this.matrices[i * 16 + k];
    if (tints) {
      // 三叶结进出时原编号不变但颜色会变，直接比较三个分量。
      const src = i * 3, dst = j * 3, rgb = this.colors;
      if (tints[dst] !== rgb[src] || tints[dst + 1] !== rgb[src + 1] || tints[dst + 2] !== rgb[src + 2]) {
        tints[dst] = rgb[src];
        tints[dst + 1] = rgb[src + 1];
        tints[dst + 2] = rgb[src + 2];
        batch.colorChanges.touch(j);
      }
    }
    if (!local.length) return;
    // aPhase、aRate 跟随鱼的原始编号，压实或进出远景后仍是各自的摆尾节奏。
    for (const { array, size, attr, changes } of local) {
      for (let c = 0; c < size; c++) {
        const k = j * size + c, value = array[i * size + c];
        if (attr.array[k] === value) continue;
        attr.array[k] = value;
        changes.touch(j);
      }
    }
  }

  #upload(batch) {
    const { mesh, local } = batch;
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    batch.detailChanges?.upload();
    batch.matrixChanges.upload();
    batch.colorChanges?.upload();
    for (const { changes } of local) changes.upload();
  }

  /** 实例 i 是否被缩放为 0（矩阵左上 3×3 全为 0，见 hideInstance） */
  #isHidden(i) {
    const m = this.matrices, o = i * 16;
    return !(m[o] || m[o + 1] || m[o + 2] || m[o + 4] || m[o + 5] || m[o + 6] || m[o + 8] || m[o + 9] || m[o + 10]);
  }

  /** 把所有实例颜色设为白色（模型自带贴图颜色时用） */
  whiten() {
    if (!this.colors) return;
    this.colors.fill(1);
  }
}

/**
 * 创建一组实例。登记过的模型到达之前只记录位置和颜色，不绘制简易占位。
 * @param {string} slot 槽位名
 * @param {object} cfg
 * @param {number} cfg.count
 * @param {Function} cfg.geometry 代码生成版本的几何体
 * @param {Function} cfg.material 代码生成版本的材质
 * @param {Function} cfg.patch    (material, key, isModel) => 注入焦散、动画后的材质（模型和代码版本都会经过它）
 * @param {Function} [cfg.onModel] (inst) => 换成模型后的回调（例如把颜色调白、重算矩阵），之后会自动 sync
 * @param {object} [cfg.detail] 高清远景的距离、过渡宽度、屏幕尺寸与网格精度
 * @param {boolean} [cfg.castShadow] [cfg.receiveShadow] [cfg.dynamic]
 */
export function variantInstances(slot, cfg) {
  const inst = new VariantInstances(cfg.count, cfg);
  inst.modelSlot = slot;
  if (!hasModel(slot)) {
    inst.setParts([{ geometry: cfg.geometry(), material: eachMaterial(cfg.material(), (m, i) => cfg.patch(m, `${slot}-code-${i}`, false)) }]);
  }
  onModelReady(slot, () => {
    const object = new THREE.Group();
    const parts = Array.from({ length: variantCount(slot) }, (_, v) => {
      const model = modelGeometry(slot, v);
      const material = eachMaterial(model.material, (m, i) => cfg.patch(m, `${slot}-${v}-${i}`, true));
      const detail = prepareDetail(model.geometry, material, cfg.detail);
      // 按正式绘制的实例化和颜色标记预编译，只需每种材质一个样本。
      const sample = new THREE.InstancedMesh(model.geometry, material, 1);
      if (inst.colors) sample.setColorAt(0, _c);
      object.add(sample);
      return { geometry: model.geometry, material, detail };
    });
    return {
      object,
      swap() {
        for (const { material } of inst.templates) eachMaterial(material, (mat) => {
          if (mat.map?.isCanvasTexture) mat.map.dispose();
          mat.dispose();
        });
        inst.isModel = true;
        cfg.onModel?.(inst);
        inst.setParts(parts);
      },
    };
  });
  return inst;
}

/** 隐藏某个实例（缩放为 0） */
export function hideInstance(inst, i) {
  inst.setMatrixAt(i, _m.makeScale(0, 0, 0));
}
