// 可换模型、可多变体的实例化物体（鱼群、珊瑚、海草、海马、螃蟹、海星共用）
// 用法和 InstancedMesh 类似：setMatrixAt / setColorAt 写入每个实例，写完调用 sync()。
// 一开始只有一个代码生成的网格；模型下载完成后自动换成 N 个变体网格，实例 i 分给第 i % N 个变体
import * as THREE from 'three';
import { onModelReady, variantCount, modelGeometry, eachMaterial } from './models.js';

const _m = new THREE.Matrix4();
const _c = new THREE.Color();

export class VariantInstances extends THREE.Group {
  /**
   * @param {number} count 实例数量
   * @param {object} opts  { castShadow, receiveShadow, dynamic（每帧都动）, skipHidden（缩放为 0 的实例不交给显卡；只用于没有自定义每实例属性的物体）}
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
  }

  /** 设置各变体的 { geometry, material }，重建网格并写入现有实例数据 */
  setParts(parts) {
    this.parts.forEach((mesh) => { mesh.geometry.dispose(); this.remove(mesh); });
    const k = parts.length;
    this.parts = parts.map((p, v) => {
      const n = Math.max(1, Math.ceil((this.count - v) / k));
      const mesh = new THREE.InstancedMesh(p.geometry, p.material, n);
      mesh.castShadow = !!this.opts.castShadow;
      mesh.receiveShadow = !!this.opts.receiveShadow;
      if (this.opts.dynamic) {
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      }
      this.add(mesh);
      return mesh;
    });
    for (const [name, { array, size }] of Object.entries(this.attributes)) this.#applyAttribute(name, array, size);
    this.sync(true);
  }

  setMatrixAt(i, matrix) { matrix.toArray(this.matrices, i * 16); }

  setColorAt(i, color) {
    if (!this.colors) this.colors = new Float32Array(this.count * 3).fill(1);
    color.toArray(this.colors, i * 3);
  }

  getColorAt(i, color) { return color.fromArray(this.colors, i * 3); }

  /** 每实例属性（数组长度 = count × size），换模型后会自动带到新网格上 */
  setAttribute(name, array, size = 1) {
    this.attributes[name] = { array, size };
    this.#applyAttribute(name, array, size);
    if (this.opts.skipHidden) this.sync(); // 有了每实例属性就不再跳过隐藏实例（见 sync），立即按原顺序重排
  }

  #applyAttribute(name, array, size) {
    const k = this.parts.length;
    this.parts.forEach((mesh, v) => {
      const local = new Float32Array(mesh.instanceMatrix.count * size); // 按容量分配：跳过隐藏实例后 mesh.count 会变小
      for (let i = v, j = 0; i < this.count; i += k, j++) local.set(array.subarray(i * size, i * size + size), j * size);
      mesh.geometry.setAttribute(name, new THREE.InstancedBufferAttribute(local, size));
    });
  }

  /** 把 CPU 端的矩阵与颜色写到各个网格；静态物体（bounds = true）同时重算视锥剔除范围 */
  sync(bounds = !this.opts.dynamic) {
    const k = this.parts.length;
    const skip = this.opts.skipHidden && !Object.keys(this.attributes).length; // 跳过实例会打乱每实例属性的对应，有属性时不跳
    this.parts.forEach((mesh, v) => {
      let j = 0;
      for (let i = v; i < this.count; i += k) {
        if (skip && this.#isHidden(i)) continue; // 缩放为 0 的实例画不出东西，但顶点照样要算，直接不交给显卡
        mesh.instanceMatrix.array.set(this.matrices.subarray(i * 16, i * 16 + 16), j * 16);
        if (this.colors) mesh.setColorAt(j, _c.fromArray(this.colors, i * 3));
        j++;
      }
      mesh.count = j; // 实际写入的实例数（跳过隐藏实例时少于容量）
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (bounds) mesh.computeBoundingSphere();
    });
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
 * @param {boolean} [cfg.castShadow] [cfg.receiveShadow] [cfg.dynamic]
 */
export function variantInstances(slot, cfg) {
  const inst = new VariantInstances(cfg.count, cfg);
  inst.setParts([{ geometry: cfg.geometry(), material: eachMaterial(cfg.material(), (m, i) => cfg.patch(m, `${slot}-code-${i}`, false)) }]);
  // 放到微任务里执行：即使模型已经提前加载好，也要等调用方写完实例数据后再替换
  onModelReady(slot, () => queueMicrotask(() => {
    const parts = Array.from({ length: variantCount(slot) }, (_, v) => {
      const model = modelGeometry(slot, v);
      return { geometry: model.geometry, material: eachMaterial(model.material, (m, i) => cfg.patch(m, `${slot}-${v}-${i}`, true)) };
    });
    inst.isModel = true;
    cfg.onModel?.(inst);
    inst.setParts(parts);
  }));
  return inst;
}

/** 隐藏某个实例（缩放为 0） */
export function hideInstance(inst, i) {
  inst.setMatrixAt(i, _m.makeScale(0, 0, 0));
}
