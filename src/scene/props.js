// 区域地标：草甸区的沉船、礁壁区横跨头顶的岩拱。由 core/zones.js 中区域的 prop 字段决定放哪个
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundHeight, world } from '../core/env.js';
import { patchMaterial } from '../core/material-patch.js';
import { applyPbr } from '../core/textures.js';
import { ROCK_TEXTURE, ROCK_LOOK } from './reef.js';
import { enableModelShadow, hasModel, swapGroupWhenReady } from '../core/models.js';

const SHIP_OFFSET = 36; // 沉船放在区域起点后多远（镜头停靠点右前方）
const SHIP_X = 11; // 沉船横向位置（右侧，避开左侧的站点物件）
const SHIP_SCALE = 1.7; // 沉船整体放大倍数（要比鱼大得多才像船）
const SHIP_YAW = 0.5; // 沉船朝向（绕竖直轴转多少弧度）
const SHIP_FOOTPRINT = [2.4, 5.7]; // 船身离沙面 4 m 以内部分俯视的半宽、半长（缩放为 1，按模型实测；船身斜躺，往上会伸出沙面处的轮廓）
const ARCH_OFFSET = 40; // 岩拱放在区域起点后多远（在站点物件后方，作为背景框景）
const ARCH_RADIUS = 13; // 岩拱半径（两个拱脚离中线多远）
const ARCH_TUBE = 2.6; // 拱身粗细（半径）
const ARCH_DEPTH = 1.6; // 拱身前后方向加厚的倍数
const ARCH_BUMP = 0.06; // 拱身表面起伏幅度
const ARCH_SINK = 1.5; // 岩拱埋进沙里多深
const ARCH_FOOT_COVER = 2.5; // 拱脚的占地要包住沙面以上多高的拱身（拱身越往上越向内收）

const shipZ = (zone) => -(zone.start + SHIP_OFFSET);
const archZ = (zone) => -(zone.start + ARCH_OFFSET);
const archY = (z) => groundHeight(0, z) - ARCH_SINK; // 岩拱局部坐标原点（两只拱脚连线的中点）的高度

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
  g.rotation.set(0, SHIP_YAW, 0.28); // 斜躺在沙里
  return g;
}

// 岩拱的形状（局部坐标：圆心在两只拱脚连线的中点，埋在沙下 ARCH_SINK 处）
function archGeometry() {
  let geo = new THREE.TorusGeometry(ARCH_RADIUS, ARCH_TUBE, 12, 48, Math.PI);
  geo.deleteAttribute('normal');
  geo = mergeVertices(geo); // 保留圆环自带的 uv，用于贴图
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 0.9) * Math.sin(v.y * 1.1 + 1) * Math.sin(v.z * 1.3 + 2);
    v.multiplyScalar(1 + n * ARCH_BUMP);
    v.z *= ARCH_DEPTH; // 拱更厚
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function rockArch() {
  const mat = patchMaterial(
    applyPbr(new THREE.MeshStandardMaterial({ color: '#b8aca0' }), ROCK_TEXTURE, 10, 2, 1.6),
    { key: 'arch', selfLit: 0.03, fragmentColor: ROCK_LOOK },
  );
  return new THREE.Mesh(archGeometry(), mat);
}

const PROPS = {
  shipwreck: (zone) => {
    const ship = hasModel('shipwreck') ? new THREE.Group() : shipwreck();
    swapGroupWhenReady('shipwreck', ship, () => ship.rotation.set(0, SHIP_YAW, 0.15));
    const z = shipZ(zone);
    ship.scale.setScalar(SHIP_SCALE);
    ship.position.set(SHIP_X, groundHeight(SHIP_X, z) - 0.7 * SHIP_SCALE, z);
    return ship;
  },
  arch: (zone) => {
    const arch = rockArch();
    const z = archZ(zone);
    arch.position.set(0, archY(z), z);
    return arch;
  },
};

// 两只拱脚的俯视占地：取离脚下沙面不超过 ARCH_FOOT_COVER 米（连同埋进沙里的部分）的拱身顶点，算出刚好把它们包住的椭圆
function archFeet(z) {
  const p = archGeometry().attributes.position;
  const base = archY(z);
  return [-1, 1].map((side) => {
    const pts = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), dz = p.getZ(i);
      if (x * side <= 0 || base + p.getY(i) - groundHeight(x, z + dz) > ARCH_FOOT_COVER) continue; // 另一只脚，或离沙面太高
      pts.push([x * side, dz]); // 换成离中线的距离，左右两只脚一样算
    }
    const inner = Math.min(...pts.map(([x]) => x)), outer = Math.max(...pts.map(([x]) => x));
    const cx = (inner + outer) / 2, a = (outer - inner) / 2, b = Math.max(...pts.map(([, dz]) => Math.abs(dz)));
    const k = Math.max(...pts.map(([x, dz]) => Math.hypot((x - cx) / a, dz / b))); // 椭圆放大到所有顶点都在里面
    return { x: side * cx, a: a * k, b: b * k };
  });
}

// 地标的俯视占地（椭圆，世界单位：a 横向半轴、b 前后半轴、yaw 朝向），交给 reef.js，珊瑚、海草、小生物都避开
// give：允许别的东西伸进来多少（同 reef.js）。船身是木板、拱脚是石头，碰一下都看得出来，取 0
const FOOTPRINTS = {
  shipwreck: (zone) => [{ x: SHIP_X, z: shipZ(zone), a: SHIP_FOOTPRINT[0] * SHIP_SCALE, b: SHIP_FOOTPRINT[1] * SHIP_SCALE, yaw: SHIP_YAW, give: 0 }],
  arch: (zone) => archFeet(archZ(zone)).map((foot) => ({ ...foot, z: archZ(zone), yaw: 0, give: 0 })),
};

/** 所有地标的占地（见 FOOTPRINTS）；要在 createReef 之前算好传进去 */
export function propFootprints() {
  return world.zones.flatMap((zone) => FOOTPRINTS[zone.prop]?.(zone) || []);
}

export function createProps() {
  const group = new THREE.Group();
  world.zones.forEach((zone) => {
    if (!PROPS[zone.prop]) return;
    const obj = PROPS[zone.prop](zone);
    obj.traverse((o) => { if (o.isMesh) { enableModelShadow(o); o.receiveShadow = true; } });
    group.add(obj);
  });
  return { object: group };
}
