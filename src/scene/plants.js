// 海底植物：短草地毯（铺满沙地的细短叶片）、海草（矮、成丛）与海带（高大、成林），共用同一种叶片几何与摆动着色器
// 各区域的密度由 core/zones.js 的 turf / grass / kelp 字段决定
import * as THREE from 'three';
import { groundHeight } from '../core/env.js';
import { forEachZoneCount, randomZ } from '../core/zones.js';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';
import { variantInstances } from '../core/variant-instances.js';

// 换成模型后：每 modelEvery 片叶子的位置放一个模型（一个模型本身就是一小丛），模型高度 = 该叶片高度 × modelScale
// count：占 quality.grass 的比例；clump：每丛几株；spread：丛的半径；height / width：缩放范围；x：离中线的距离范围
// xBias：横向分布，1 = 均匀铺开，越大越集中在中线附近
// clumpSize：每丛整体大小的随机倍数范围（整丛一起变大或变小，让植物高矮错落）
// segments：叶片竖向分段数（越少越省，短草只需 3 段）
const PLANTS = {
  // 短草地毯：没有模型，只用代码叶片；数量大但每片只有 6 个三角面，用来把沙地铺满
  turf: { count: 32, segments: 3, modelEvery: 1, modelScale: 1, clumpSize: [0.6, 1.4], clump: [40, 80], spread: 3, height: [0.2, 0.6], width: [2.2, 3.4], x: [0.3, 16], xBias: 1, colors: ['#6f9a3a', '#5f8f34', '#7fa23c', '#55803a', '#86a845'] },
  grass: { count: 3, segments: 10, modelEvery: 6, modelScale: 1.3, clumpSize: [0.5, 1.7], clump: [8, 25], spread: 2.2, height: [0.5, 1.8], width: [0.9, 1.6], x: [1.5, 30], xBias: 1, colors: ['#6f9a3a', '#5c8a32', '#8aa83e', '#4f7f3a', '#7a9440'] },
  kelp: { count: 0.1, segments: 10, xBias: 1.2, modelEvery: 3, modelScale: 1, clumpSize: [0.7, 1.3], clump: [3, 8], spread: 3, height: [7, 15], width: [2.5, 4], x: [6, 26], colors: ['#8a7a2a', '#6f8a2a', '#9a8a3a', '#7d6a22'] },
};

function bladeGeometry(segments = 10) {
  const g = new THREE.PlaneGeometry(0.1, 1, 1, segments);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 - Math.pow(y, 3) * 0.7) + y * y * 0.18); // 叶尖收窄并自然弯曲
    p.setZ(i, Math.sin(y * 2.5) * 0.04);
  }
  g.computeVertexNormals();
  return g;
}

const SWAY = /* glsl */ `
  vBladeY = position.y;
  #ifdef USE_INSTANCING
    vec3 ip = vec3(instanceMatrix[3]);
  #else
    vec3 ip = vec3(0.0);
  #endif
  float bend = position.y * position.y;
  float s = sin(uTime * 0.9 + ip.x * 0.3 + ip.z * 0.2) + 0.3 * sin(uTime * 1.9 + ip.z * 0.8);
  transformed.x += s * 0.2 * bend;
  transformed.z += cos(uTime * 0.7 + ip.x * 0.45) * 0.1 * bend;
`;

// 叶片从根部深色渐变到叶尖浅色
const BLADE_COLOR = 'diffuseColor.rgb *= 0.55 + 0.6 * smoothstep(0.0, 1.0, vBladeY);';

const dummy = new THREE.Object3D();

// 单根叶片（代码版本）或整丛（模型版本）的变换矩阵
function plantMatrix(b, def, isModel) {
  if (isModel && !b.lead) return dummy.matrix.makeScale(0, 0, 0); // 模型版本：只在部分叶片位置放模型
  dummy.position.set(b.x, groundHeight(b.x, b.z) - 0.05, b.z);
  dummy.rotation.set(b.tiltX, b.rotY, b.tiltZ);
  if (isModel) dummy.scale.setScalar(b.height * def.modelScale);
  else dummy.scale.set(b.width, b.height, 1);
  dummy.updateMatrix();
  return dummy.matrix;
}

function createPlantInstances(kind, quality, rand) {
  const def = PLANTS[kind];
  const blades = [];
  forEachZoneCount(quality.grass * def.count, kind, (zone, count) => {
    let placed = 0;
    while (placed < count) {
      const cx = rand.sign() * (def.x[0] + Math.pow(rand(), def.xBias) * (def.x[1] - def.x[0]));
      const cz = randomZ(zone, rand);
      const base = rand.pick(def.colors);
      const size = rand.range(def.clumpSize[0], def.clumpSize[1]); // 这一丛的整体大小
      let n = 0; // 本丛已放的叶片数
      for (let k = rand.int(def.clump[0], def.clump[1]); k > 0 && placed < count; k--, placed++) {
        const x = cx + rand.range(-def.spread, def.spread);
        if (Math.abs(x) < def.x[0] * 0.7) continue; // 不挡镜头通道
        blades.push({
          x, z: cz + rand.range(-def.spread, def.spread), base, lead: n++ % def.modelEvery === 0,
          tiltX: rand.range(-0.2, 0.2), rotY: rand() * Math.PI * 2, tiltZ: rand.range(-0.2, 0.2),
          width: rand.range(def.width[0], def.width[1]) * size, height: rand.range(def.height[0], def.height[1]) * size,
        });
      }
    }
  });

  // 先用代码生成的叶片；海草/海带模型（可多个变体）下载完成后，每丛换成一个模型
  const inst = variantInstances(kind, {
    count: blades.length,
    receiveShadow: false,
    geometry: () => bladeGeometry(def.segments),
    material: () => new THREE.MeshStandardMaterial({ roughness: 0.75 }),
    patch: (m, key, isModel) => {
      m.side = THREE.DoubleSide;
      // 模型贴图自带明暗渐变，不再叠加代码版本的根暗尖亮
      return patchMaterial(m, { key: `plants-${key}`, vertexHead: 'varying float vBladeY;', vertexTransform: SWAY, fragmentHead: 'varying float vBladeY;', fragmentColor: isModel ? '' : BLADE_COLOR, selfLit: 0.05 });
    },
    onModel: (target) => {
      blades.forEach((b, i) => target.setMatrixAt(i, plantMatrix(b, def, true)));
      target.whiten(); // 模型保留原色
    },
  });
  const color = new THREE.Color();
  blades.forEach((b, i) => {
    inst.setMatrixAt(i, plantMatrix(b, def, false));
    inst.setColorAt(i, color.set(b.base).offsetHSL(rand.range(-0.02, 0.02), rand.range(-0.1, 0), rand.range(-0.06, 0.05)));
  });
  inst.sync();
  return inst;
}

export function createPlants(quality) {
  const rand = createRandom(99);
  const group = new THREE.Group();
  Object.keys(PLANTS).forEach((kind) => group.add(createPlantInstances(kind, quality, rand)));
  return { object: group };
}
