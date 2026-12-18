// 高清远景复用原模型、贴图和实例。把同格顶点缓缓并到一起，重合后才略去零面积的面。
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, MeshDepthMaterial } from 'three';
import { shared, smoothstep } from './env.js';

// near 是完整保留原模型的最短距离。尺寸大的物件按投影大小推迟简化。
const CORAL = { near: 34, fade: 19, pixels: 100, cells: 18 };
const BRANCH_DEPTH = 12;
const GRASS = { near: 29, fade: 16, pixels: 72, cells: 16, thinCells: 128, chunkDepth: 16 };
const KELP = { near: 40, fade: 27, pixels: 150, cells: 22, across: 55 };
// 试读和鼠标交互的近鱼保留原网格。三叶结的主体在观赏点也要完整显示。
const FISH = { near: 30, fade: 16, pixels: 30, cells: 14 };
const KNOT_FISH = { ...FISH, near: 40 };
const THIN_RATIO = 0.18;
const MAX_GRID = 128;
const MIN_TRIANGLES = 800;
const MIN_SAVING = 0.15;

export function coralDetail(slot) {
  if (slot === 'branchA') return { ...CORAL, cells: 26, chunkDepth: BRANCH_DEPTH };
  if (slot === 'branchB') return { ...CORAL, cells: 21, chunkDepth: BRANCH_DEPTH };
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
  const compile = material.onBeforeCompile;
  material.defines = { ...material.defines, OCEAN_DETAIL: 1 };
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    morph(shader);
  };
  return { ...settings, full: geometry.index, reduced: collapsed.index, diameter: 2 * geometry.boundingSphere.radius };
}

// 每块只独占进度，顶点缓冲和两份索引在各块间共享。
export function detailGeometry(source, count) {
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.setIndex(source.index);
  geometry.setAttribute('aDetail', new InstancedBufferAttribute(new Float32Array(count), 1).setUsage(DynamicDrawUsage));
  return geometry;
}

export function detailProgress(detail, matrices, offset, view, focal) {
  const z = Math.abs(view[2] * matrices[offset + 12] + view[6] * matrices[offset + 13] +
    view[10] * matrices[offset + 14] + view[14]);
  if (z <= detail.near) return 0;
  const w = matrices[offset] ** 2 + matrices[offset + 1] ** 2 + matrices[offset + 2] ** 2;
  const h = matrices[offset + 4] ** 2 + matrices[offset + 5] ** 2 + matrices[offset + 6] ** 2;
  const radius = Math.sqrt(Math.max(w, h)) * detail.diameter * 0.5;
  const start = Math.max(detail.near + radius, 2 * radius * focal / detail.pixels);
  return smoothstep(start, start + detail.fade, z);
}

export function focalPixels(camera) {
  return 0.5 * camera.projectionMatrix.elements[5] * innerHeight * shared.uPixelRatio.value;
}

export function updateStaticDetail(mesh, detail, camera) {
  const geometry = mesh.geometry;
  const weights = geometry.attributes.aDetail;
  const view = camera.matrixWorldInverse.elements, focal = focalPixels(camera);
  let changed = false, far = true;
  for (let i = 0; i < mesh.count; i++) {
    const mix = Math.fround(detailProgress(detail, mesh.instanceMatrix.array, i * 16, view, focal));
    if (mix < 1) far = false;
    if (weights.array[i] === mix) continue;
    weights.array[i] = mix;
    changed = true;
  }
  if (changed) weights.needsUpdate = true;
  // 同一批里的最后一株完成渐变，才切换索引。反向游动也使用同一条曲线。
  geometry.setIndex(far ? detail.reduced : detail.full);
}

export function useDetailShadow(mesh) {
  if (mesh.castShadow) mesh.customDepthMaterial = shadow;
}
