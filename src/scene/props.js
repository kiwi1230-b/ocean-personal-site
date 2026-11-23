// 区域地标：草甸区的沉船、礁壁区横跨头顶的岩拱。由 core/zones.js 中区域的 prop 字段决定放哪个
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundHeight, world } from '../core/env.js';
import { patchMaterial } from '../core/material-patch.js';
import { applyPbr } from '../core/textures.js';
import { ROCK_TEXTURE } from './reef.js';
import { instantiateModel } from '../core/models.js';

const SHIP_OFFSET = 36; // 沉船放在区域起点后多远（镜头停靠点右前方）
const SHIP_X = 8; // 沉船横向位置（右侧，避开左侧的站点物件）
const ARCH_OFFSET = 40; // 岩拱放在区域起点后多远（在站点物件后方，作为背景框景）

// 木头：深色 + 木纹 + 顶部长了绿藻
const WOOD_COLOR = /* glsl */ `
  diffuseColor.rgb *= 0.7 + 0.35 * vnoise(vec3(vCWorldPos.x * 0.6, vCWorldPos.y * 8.0, vCWorldPos.z * 0.6));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.5, 0.2), smoothstep(0.4, 0.9, vCWorldNormal.y) * 0.6 * vnoise(vCWorldPos * 2.0));
`;

function shipwreck() {
  const g = new THREE.Group();
  const wood = patchMaterial(new THREE.MeshStandardMaterial({ color: '#7a5636', roughness: 0.95, side: THREE.DoubleSide }), { key: 'wood', selfLit: 0.04, fragmentColor: WOOD_COLOR });

  // 船体：开口朝上的半圆筒，两端收窄成船头船尾
  const hull = new THREE.CylinderGeometry(1, 1, 10, 18, 12, true, Math.PI / 2, Math.PI);
  const p = hull.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / 5; // -1 ~ 1，沿船身
    const taper = 1 - Math.pow(Math.abs(y), 3) * 0.85;
    p.setX(i, p.getX(i) * taper * 1.7);
    p.setZ(i, p.getZ(i) * (0.6 + 0.4 * taper) * 1.3);
  }
  hull.computeVertexNormals();
  const hullMesh = new THREE.Mesh(hull, wood);
  hullMesh.rotation.x = Math.PI / 2; // 筒轴沿 z（船身前后方向）
  hullMesh.rotation.y = Math.PI; // 开口朝上
  hullMesh.position.y = 1.2;

  // 肋骨与断桅
  const parts = [hullMesh];
  for (let k = -3; k <= 3; k += 1.5) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.08, 6, 16, Math.PI), wood);
    rib.rotation.z = Math.PI;
    rib.position.set(0, 1.25, k);
    rib.scale.set(1.1, 0.9, 1);
    parts.push(rib);
  }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 6, 8), wood);
  mast.position.set(0.3, 3.2, -1.5);
  mast.rotation.set(0.5, 0, -0.35);
  parts.push(mast);
  const plank = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.35), wood);
  plank.position.set(2.6, 0.3, 2);
  plank.rotation.set(0.2, 0.6, 0.1);
  parts.push(plank);

  g.add(...parts);
  g.rotation.set(0, 0.5, 0.28); // 斜躺在沙里
  return g;
}

function rockArch() {
  let geo = new THREE.TorusGeometry(13, 2.6, 12, 48, Math.PI);
  geo.deleteAttribute('normal');
  geo = mergeVertices(geo); // 保留圆环自带的 uv，用于贴图
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 0.9) * Math.sin(v.y * 1.1 + 1) * Math.sin(v.z * 1.3 + 2);
    v.multiplyScalar(1 + n * 0.06);
    v.z *= 1.6; // 拱更厚
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const mat = patchMaterial(
    applyPbr(new THREE.MeshStandardMaterial({ color: '#b8aca0' }), ROCK_TEXTURE, 10, 2, 1.6),
    { key: 'arch', selfLit: 0.03, fragmentColor: 'diffuseColor.rgb *= 1.2 * (0.8 + 0.3 * vnoise(vCWorldPos * 0.5)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.5, 0.6), smoothstep(0.7, 0.8, vnoise(vCWorldPos * 3.0)) * 0.25);' },
  );
  return new THREE.Mesh(geo, mat);
}

const PROPS = {
  shipwreck: (zone) => {
    const model = instantiateModel('shipwreck'); // 有外部模型就用模型
    const ship = model ? new THREE.Group().add(model.object) : shipwreck();
    if (model) ship.rotation.set(0, 0.5, 0.15);
    const z = -(zone.start + SHIP_OFFSET);
    ship.position.set(SHIP_X, groundHeight(SHIP_X, z) - 0.7, z);
    return ship;
  },
  arch: (zone) => {
    const arch = rockArch();
    const z = -(zone.start + ARCH_OFFSET);
    arch.position.set(0, groundHeight(0, z) - 1.5, z);
    return arch;
  },
};

export function createProps() {
  const group = new THREE.Group();
  world.zones.forEach((zone) => {
    if (!PROPS[zone.prop]) return;
    const obj = PROPS[zone.prop](zone);
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(obj);
  });
  return { object: group };
}
