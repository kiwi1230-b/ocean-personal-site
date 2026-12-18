// 可换模型、可多变体的实例化物体（鱼群、珊瑚、海草、海马、螃蟹、海星共用）
// 用法和 InstancedMesh 类似：setMatrixAt / setColorAt 写入每个实例，写完调用 sync()。
// 实例 i 分给第 i % N 个变体。静态物体再沿路线分块，各块共享模型几何和材质，独立剔除。
import * as THREE from 'three';
import { onModelReady, variantCount, modelGeometry, eachMaterial } from './models.js';
import { detailGeometry, detailProgress, focalPixels, prepareDetail, updateStaticDetail, useDetailShadow } from './distance-detail.js';

const CHUNK_DEPTH = 32; // 每块沿路线的长度（米）
// 指数雾中，剩余颜色占比 exp(-3²) 约万分之一。按区域雾浓度换算距离，水面附近比深海看得更远。
const FOG_LIMIT = 3;
const _m = new THREE.Matrix4();
const _c = new THREE.Color();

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
    }
    this.layoutDirty = false;
    const k = this.templates.length;
    const groups = new Map();
    for (let i = 0; i < this.count && k; i++) {
      // 静态物体只需在布局变化时分组；动态物体为所有实例预留容量，每帧再压实。
      if (this.opts.chunked && (!this.matrices[i * 16 + 15] || (this.opts.skipHidden && this.#isHidden(i)))) continue;
      // 高面数物件分左右岸和更短的小块，避免一株近处珊瑚拖着整排远景一起绘制。
      const step = this.templates[i % k].detail?.chunkDepth;
      let chunk = this.opts.chunked ? Math.floor(-this.matrices[i * 16 + 14] / (step || CHUNK_DEPTH)) : 0;
      if (step) chunk = chunk * 2 + Number(this.matrices[i * 16 + 12] < 0);
      const key = chunk * k + i % k;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(i);
    }
    const attributes = Object.entries(this.attributes);
    const make = (p, indices, far) => {
      const ownGeometry = !!p.detail || (this.opts.chunked && attributes.length > 0);
      const geometry = p.detail ? detailGeometry(p.geometry, indices.length) : ownGeometry ? p.geometry.clone() : p.geometry;
      if (far) {
        geometry.setIndex(p.detail.reduced);
        geometry.attributes.aDetail.array.fill(1);
      }
      const mesh = new THREE.InstancedMesh(geometry, p.material, indices.length);
      mesh.castShadow = !!this.opts.castShadow;
      mesh.receiveShadow = !!this.opts.receiveShadow;
      if (p.detail) useDetailShadow(mesh);
      if (this.opts.dynamic) {
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      }
      const local = attributes.map(([name, { array, size }]) => {
        const attr = new THREE.InstancedBufferAttribute(new Float32Array(indices.length * size), size);
        if (this.opts.dynamic) attr.setUsage(THREE.DynamicDrawUsage);
        mesh.geometry.setAttribute(name, attr);
        return { array, size, attr };
      });
      this.add(mesh);
      return { mesh, local, ownGeometry };
    };
    this.batches = Array.from(groups.values(), (indices) => {
      const p = this.templates[indices[0] % k];
      const batch = make(p, indices, false);
      // 游动的鱼按当前距离分流。每个变体最多增加一次远景绘制，两个队列只在初始化时分配。
      const far = this.opts.dynamic && p.detail ? make(p, indices, true) : null;
      return { ...batch, indices, detail: p.detail, far };
    });
    this.parts = this.batches.flatMap(({ mesh, far }) => far ? [mesh, far.mesh] : [mesh]);
  }

  setMatrixAt(i, matrix) {
    matrix.toArray(this.matrices, i * 16);
    if (this.opts.chunked) this.layoutDirty = true;
  }

  setColorAt(i, color) {
    if (!this.colors) this.colors = new Float32Array(this.count * 3).fill(1);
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
  updateChunks(camera, fogDensity, density = 1) {
    if (this.density !== density) {
      this.density = density;
      this.sync();
    }
    const view = camera.matrixWorldInverse.elements;
    const far = FOG_LIMIT / fogDensity;
    for (const { mesh, detail } of this.batches) {
      const { center, radius } = mesh.boundingSphere;
      const depth = -(view[2] * center.x + view[6] * center.y + view[10] * center.z + view[14]);
      mesh.visible = mesh.count > 0 && depth - radius <= far;
      if (mesh.visible && detail) updateStaticDetail(mesh, detail, camera);
    }
  }

  /** 把 CPU 端的矩阵与颜色写到各个网格；静态物体（bounds = true）同时重算视锥剔除范围 */
  sync(bounds = !this.opts.dynamic, camera = null) {
    if (this.layoutDirty) this.#rebuild();
    const view = camera?.matrixWorldInverse.elements;
    const focal = camera && this.opts.detail ? focalPixels(camera) : 0;
    for (const batch of this.batches) {
      const { mesh, indices, detail, far } = batch;
      mesh.count = 0;
      if (far) far.mesh.count = 0;
      const limit = Math.round(indices.length * this.density);
      for (let n = 0; n < limit; n++) {
        // 每块均匀抽取，保留原始变体和颜色，不会整片删掉一端的植物。
        const i = indices[limit === indices.length ? n : Math.floor(n * indices.length / limit)];
        if (this.opts.skipHidden && this.#isHidden(i)) continue;
        const weight = far && view ? detailProgress(detail, this.matrices, i * 16, view, focal) : 0;
        const dest = weight === 1 ? far : batch;
        const j = dest.mesh.count++;
        dest.mesh.setMatrixAt(j, _m.fromArray(this.matrices, i * 16));
        if (this.colors) dest.mesh.setColorAt(j, _c.fromArray(this.colors, i * 3));
        if (far && dest === batch) mesh.geometry.attributes.aDetail.setX(j, weight);
        // aPhase、aRate 跟随鱼的原始编号，压实或进出远景后仍是各自的摆尾节奏。
        for (const { array, size, attr } of dest.local) {
          for (let c = 0; c < size; c++) attr.array[j * size + c] = array[i * size + c];
        }
      }
      if (far) {
        mesh.geometry.attributes.aDetail.needsUpdate = true;
        this.#upload(far, bounds);
      }
      this.#upload(batch, bounds);
    }
  }

  #upload({ mesh, local }, bounds) {
    if (this.opts.dynamic) mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    for (const { attr } of local) attr.needsUpdate = true;
    if (bounds) {
      mesh.computeBoundingSphere();
      mesh.boundingSphere.radius += this.opts.padding || 0;
    }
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
 * 创建一组"有模型用模型、没有先用代码生成版本，模型到了自动替换"的实例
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
  inst.setParts([{ geometry: cfg.geometry(), material: eachMaterial(cfg.material(), (m, i) => cfg.patch(m, `${slot}-code-${i}`, false)) }]);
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
