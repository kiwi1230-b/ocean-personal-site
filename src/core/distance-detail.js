// 高清远景复用原模型、贴图和实例。把同格顶点缓缓并到一起，重合后才略去零面积的面。
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Frustum, InstancedBufferAttribute, Matrix4, MeshDepthMaterial, Sphere } from 'three';
import { smoothstep } from './env.js';
import { pixelLimit } from './quality.js';

// near 是完整保留原模型的最短距离。尺寸大的物件按投影大小推迟简化。
const CORAL = { near: 34, fade: 19, pixels: 100, cells: 18 };
const GRASS = { near: 29, fade: 16, pixels: 72, cells: 16, thinCells: 128 };
const KELP = { near: 40, fade: 27, pixels: 150, cells: 22, across: 55 };
// 试读和鼠标交互的近鱼保留原网格。三叶结的主体在观赏点也要完整显示。
const FISH = { near: 30, fade: 16, pixels: 30, cells: 14 };
const KNOT_FISH = { ...FISH, near: 40 };
const THIN_RATIO = 0.18;
const MAX_GRID = 128;
const MIN_TRIANGLES = 800;
const MIN_SAVING = 0.15;
const SHADOW_LAYER = 1; // 仅太阳可见。主镜头不会重复绘制投影用的实例。

export function coralDetail(slot) {
  if (slot === 'branchA') return { ...CORAL, cells: 26 };
  if (slot === 'branchB') return { ...CORAL, cells: 21 };
  return CORAL;
}

export function plantDetail(slot) {
  return slot === 'kelp' ? KELP : GRASS;
}

export function fishDetail(slot) {
  if (slot === 'shrimp') return null;
  return slot === 'chromis' ? KNOT_FISH : FISH;
}

// 按三维位置分组，接缝两侧的重复顶点也会落在同一点。保留各自的法线和 UV，避免串色。
export function clusterVertices(geometry, cells, across = cells) {
  const pos = geometry.getAttribute('position');
  const indices = geometry.index?.array;
  if (!indices || geometry.groups.length || indices.length < 3 * MIN_TRIANGLES) return null;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const extent = Math.max(max.x - min.x, max.y - min.y, max.z - min.z);
  if (!extent || cells < 1 || cells > MAX_GRID || across < 1 || across > MAX_GRID) return null;
  const scale = cells / extent, lateral = across / extent, stride = across + 1;
  const bins = new Uint32Array(stride * stride * (cells + 1));
  const groups = new Uint32Array(pos.count);
  const sums = new Float32Array(pos.count * 4);
  let count = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = Math.round((x - min.x) * lateral) + stride *
      (Math.round((z - min.z) * lateral) + stride * Math.round((y - min.y) * scale));
    if (!bins[key]) bins[key] = ++count;
    const j = groups[i] = (bins[key] - 1) * 4;
    sums[j] += x;
    sums[j + 1] += y;
    sums[j + 2] += z;
    sums[j + 3]++;
  }
  const compact = new indices.constructor(indices.length);
  let n = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    if (groups[a] === groups[b] || groups[b] === groups[c] || groups[c] === groups[a]) continue;
    compact[n++] = a;
    compact[n++] = b;
    compact[n++] = c;
  }
  if (!n || n > indices.length * (1 - MIN_SAVING)) return null;
  const target = new BufferAttribute(new Float32Array(pos.count * 3), 3);
  for (let i = 0; i < pos.count; i++) {
    const j = groups[i], size = sums[j + 3];
    target.setXYZ(i, sums[j] / size, sums[j + 1] / size, sums[j + 2] / size);
  }
  return { target, index: new BufferAttribute(compact.slice(0, n), 1) };
}

// 在摆动之前改变基础轮廓。端点直接取原始值，重合的顶点不会因浮点舍入重新分开。
function morph(shader) {
  shader.vertexShader = 'attribute vec3 aDistant;\nattribute float aDetail;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>
    if (aDetail >= 1.0) transformed = aDistant;
    else if (aDetail > 0.0) transformed = mix(position, aDistant, aDetail);`,
  );
}

// 太阳投影与物体共用进度。保持原来阴影的材质、剔除和更新节奏。
const shadow = new MeshDepthMaterial();
shadow.onBeforeCompile = morph;

export function prepareDetail(geometry, material, settings) {
  if (!settings || Array.isArray(material)) return null;
  let across = settings.across;
  if (settings.thinCells) {
    // 扁长的草叶横向很薄。细分横截面，避免把叶片两侧挤成一条线。
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    if (Math.min(max.x - min.x, max.z - min.z) < THIN_RATIO * (max.y - min.y)) across = settings.thinCells;
  }
  const collapsed = clusterVertices(geometry, settings.cells, across);
  if (!collapsed) return null;
  geometry.computeBoundingSphere();
  geometry.setAttribute('aDistant', collapsed.target);
  patchDetail(material);
  return { ...settings, full: geometry.index, reduced: collapsed.index };
}

export function patchDetail(material) {
  const compile = material.onBeforeCompile;
  material.defines = { ...material.defines, OCEAN_DETAIL: 1 };
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    morph(shader);
  };
}

// 每批只独占进度，顶点缓冲和两份索引在各批之间共享。
export function detailGeometry(source, count) {
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.boundingSphere = source.boundingSphere;
  geometry.setIndex(source.index);
  geometry.setAttribute('aDetail', new InstancedBufferAttribute(new Float32Array(count), 1).setUsage(DynamicDrawUsage));
  return geometry;
}

// 相机每帧只算一次视野。投影有自己的可见列表，画外的珊瑚和鱼仍能投到画内。
export class DetailView {
  constructor(sun) {
    this.sun = sun;
    this.main = new Frustum();
    this.projection = new Matrix4();
    sun?.shadow.camera.layers.enable(SHADOW_LAYER);
  }

  update(camera, shadows, height = innerHeight * pixelLimit('high')) {
    this.view = camera.matrixWorldInverse.elements;
    // 采用高清原始像素预算。帧率保护临时降低分辨率时，不让模型跟着突然变形。
    this.focal = 0.5 * camera.projectionMatrix.elements[5] * height;
    this.main.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.shadow = null;
    if (shadows && this.sun) {
      this.sun.updateMatrixWorld();
      this.sun.target.updateMatrixWorld();
      this.sun.shadow.updateMatrices(this.sun);
      this.shadow = this.sun.shadow.getFrustum();
    }
    return this;
  }
}

export function detailProgress(detail, depth, radius, focal) {
  const start = Math.max(detail.near + radius, 2 * radius * focal / detail.pixels);
  return smoothstep(start, start + detail.fade, Math.abs(depth));
}

export function setupShadowMesh(mesh) {
  mesh.layers.set(SHADOW_LAYER);
  mesh.castShadow = true;
  mesh.customDepthMaterial = shadow;
}

// 静态实例的球心和半径只计算一次。先按原区块抽取，再从远到近排列。
// 游近时从远景队尾移出一株草，前面几百株仍留在原位置，不必整列重传。
export function staticBounds(chunks, matrices, geometry, density) {
  const indices = [];
  for (const list of chunks) {
    const limit = Math.round(list.length * density);
    for (let n = 0; n < limit; n++) {
      indices.push(list[limit === list.length ? n : Math.floor(n * list.length / limit)]);
    }
  }
  indices.sort((a, b) => matrices[a * 16 + 14] - matrices[b * 16 + 14]);
  const items = new Float64Array(indices.length * 5);
  const sphere = new Sphere(), transform = new Matrix4();
  for (let n = 0; n < indices.length; n++) {
    const i = indices[n], j = n * 5;
    sphere.copy(geometry.boundingSphere).applyMatrix4(transform.fromArray(matrices, i * 16));
    sphere.center.toArray(items, j);
    items[j + 3] = sphere.radius;
    items[j + 4] = i;
  }
  return items;
}
