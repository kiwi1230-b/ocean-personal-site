// 站点物件：漂流瓶、宝箱、木牌、巨蚌、发光灯。每个返回 { group, glow }，glow 为悬停时发光的材质；
// 横躺、一端要朝向路中间的物件（漂流瓶）再带 faceCenter: true，由 stations.js 按站点在左还是右调朝向
// 在 content/sections/*.json 中用 "marker" 字段选择。有 3D 模型的漂流瓶和船舵只在原件就绪后显示。
import * as THREE from 'three';
import { patchMaterial } from '../core/material-patch.js';
import { LOOK_ON } from '../core/look.js';
import { hasModel, onModelReady, instantiateModel, eachMaterial, clearPlaceholder } from '../core/models.js';

// 有 3D 模型的物件：槽位名 → 悬停时发光的颜色
const MODEL_GLOW = { bottle: '#7ffcff', sign: '#ffe2a8' };
const MODEL_GLOW_CINE = 0.15; // 电影感画面里模型发多少光（整块均匀发光会冲平贴图细节，所以比代码版本弱）

const std = (key, params, selfLit = 0.1, opts = {}) => patchMaterial(new THREE.MeshStandardMaterial(params), { key, selfLit, ...opts });

// 试验画面（core/look.js）里的玻璃质感：正对镜头的地方通透，斜着看的边缘厚实、泛白
const GLASS_LOOK = !LOOK_ON ? '' : /* glsl */ `
{
  float edge = pow(clamp(1.0 - abs(dot(normalize(vCWorldNormal), normalize(cameraPosition - vCWorldPos))), 0.0, 1.0), 2.2); // clamp 防止 pow 负数得到 NaN
  diffuseColor.a = mix(0.3, 0.92, edge);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 1.0, 0.97), edge * 0.55);
}`;

function bottle() {
  const g = new THREE.Group();
  if (hasModel('bottle')) return useModel('bottle', { group: g, glow: [], faceCenter: true });
  const pts = [[0, 0], [0.32, 0], [0.36, 0.1], [0.36, 0.75], [0.3, 0.95], [0.13, 1.1], [0.11, 1.45], [0.13, 1.5]].map(([x, y]) => new THREE.Vector2(x, y));
  const glass = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), std('glass', { color: '#6fe6c8', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.72, emissive: '#7ffcff', emissiveIntensity: 0 }, 0.2, { fragmentColor: GLASS_LOOK }));
  const paper = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.6, 12), new THREE.MeshStandardMaterial({ color: '#fff1c7', roughness: 0.9, emissive: '#fff1c7', emissiveIntensity: 0.15 }));
  paper.position.y = 0.45;
  const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.18, 10), new THREE.MeshStandardMaterial({ color: '#b07a45', roughness: 1 }));
  cork.position.y = 1.55;
  const inner = new THREE.Group();
  inner.add(glass, paper, cork);
  inner.rotation.z = Math.PI / 2.4;
  inner.position.y = 0.3;
  g.add(inner);
  // 瓶口朝左（模型的朝向在 models.json 里用 rotateY 摆好），对着右侧站点旁边的路中间；左侧站点由 stations.js 转半圈
  return useModel('bottle', { group: g, glow: [glass.material], faceCenter: true });
}

function chest() {
  const g = new THREE.Group();
  const wood = std('chest', { color: '#9a5a2e', roughness: 0.85, emissive: '#ffcf6b', emissiveIntensity: 0 });
  const gold = new THREE.MeshStandardMaterial({ color: '#ffcc33', metalness: 0.8, roughness: 0.3, emissive: '#ffb300', emissiveIntensity: 0 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1), wood);
  base.position.y = 0.45;
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.6, 16, 1, false, 0, Math.PI), wood);
  lid.rotation.z = Math.PI / 2;
  lid.position.y = 0.9;
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 1.04), gold);
  band.position.set(-0.55, 0.45, 0);
  const band2 = band.clone();
  band2.position.x = 0.55;
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.08), gold);
  lock.position.set(0, 0.8, 0.52);
  g.add(base, lid, band, band2, lock);
  g.rotation.y = 0.5;
  wood.userData.glowCine = 0; // 电影感画面里木头不发光（近看整个箱子会是一块平平的黄色），只有金属包边发光
  return { group: g, glow: [wood, gold] };
}

function sign() {
  const g = new THREE.Group();
  if (hasModel('sign')) return useModel('sign', { group: g, glow: [] });
  const wood = std('sign', { color: '#a8743f', roughness: 0.9, emissive: '#ffe2a8', emissiveIntensity: 0 });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.2, 8), wood);
  post.position.y = 1.1;
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.8, 0.08), wood);
  board.position.set(0, 1.85, 0.06);
  board.rotation.z = -0.08;
  g.add(post, board);
  g.rotation.y = -0.4;
  return useModel('sign', { group: g, glow: [wood] });
}

function clam() {
  // 巨蚌：两片带棱纹的壳，中间一颗发光珍珠
  const g = new THREE.Group();
  const shellMat = patchMaterial(
    new THREE.MeshStandardMaterial({ color: '#c7a4e8', roughness: 0.5, side: THREE.DoubleSide, emissive: '#f0d8ff', emissiveIntensity: 0 }),
    { key: 'clam', selfLit: 0.12, vertexHead: 'varying vec3 vObj;', vertexTransform: 'vObj = position;', fragmentHead: 'varying vec3 vObj;', fragmentColor: 'diffuseColor.rgb *= 0.75 + 0.25 * sin(atan(vObj.z, vObj.x) * 18.0);' },
  );
  const half = (flip) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.9, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), shellMat);
    m.scale.set(1, flip ? 0.35 : -0.35, 0.75);
    return m;
  };
  const bottom = half(false);
  bottom.position.y = 0.32;
  const top = half(true);
  top.position.set(-0.6, 0.36, 0);
  top.rotation.z = 0.55; // 张开
  top.position.x = -0.15;
  const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: 0.15, metalness: 0.3, emissive: '#fff6e0', emissiveIntensity: 0.4 }));
  pearl.position.y = 0.42;
  g.add(bottom, top, pearl);
  return { group: g, glow: [shellMat, pearl.material] };
}

function lantern() {
  // 深海发光灯：海底伸出的触柄 + 发光球（像鮟鱇鱼的诱饵）
  const g = new THREE.Group();
  const stalkMat = std('lantern-stalk', { color: '#3a4a6a', roughness: 0.7, emissive: '#7fd8ff', emissiveIntensity: 0 }, 0.05);
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.2, 1.2, 0), new THREE.Vector3(-0.1, 2.2, 0), new THREE.Vector3(0.5, 2.8, 0)]);
  const stalk = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.06, 8), stalkMat);
  const orbMat = new THREE.MeshStandardMaterial({ color: '#bff6ff', emissive: '#7fe8ff', emissiveIntensity: 2.2, roughness: 0.2 });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 24, 16), orbMat);
  orb.position.set(0.5, 2.9, 0);
  const light = new THREE.PointLight('#7fe8ff', 6, 14, 1.6);
  light.position.copy(orb.position);
  g.add(stalk, orb, light);
  return { group: g, glow: [stalkMat] };
}

/**
 * 模型可用时：去掉代码画的部分（留下 stations.js 加的光晕），换上模型。
 * glow 数组原地换成模型材质，悬停发光照旧；模型朝向在 public/models/models.json 里用 rotateY 调
 */
function useModel(type, marker) {
  onModelReady(type, () => {
    const { group, glow } = marker;
    const { object } = instantiateModel(type);
    const mats = [];
    object.traverse((o) => {
      if (!o.isMesh) return;
      o.material = eachMaterial(o.material, (m, i) => {
        const mat = patchMaterial(m.clone(), { key: `marker-${type}-${i}`, selfLit: 0.12 });
        mat.emissive.set(MODEL_GLOW[type]);
        mat.emissiveIntensity = 0;
        mat.userData.glowCine = MODEL_GLOW_CINE;
        mats.push(mat);
        return mat;
      });
      o.userData.station = group.userData.station; // 指中模型 = 指中这个站点（stations.js 靠它判断）
    });
    return {
      object,
      swap() {
        clearPlaceholder(group);
        group.rotation.set(0, group.userData.yaw || 0, 0); // 保留左侧站点的朝向
        group.add(object);
        glow.splice(0, glow.length, ...mats);
      },
    };
  });
  return marker;
}

export const MARKERS = { bottle, chest, sign, shell: clam, lantern };

export function createMarker(type) {
  return (MARKERS[type] || bottle)();
}
