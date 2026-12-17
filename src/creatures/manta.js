// 蝠鲼：菱形双翼缓慢拍打滑翔（翼尖波动在顶点着色器中完成）
import * as THREE from 'three';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';
import { Wanderer } from './wanderer.js';
import { swapGroupWhenReady } from '../core/models.js';
import { addFinFlap } from './fin-flap.js';

// 机体沿 x（朝 +x 前进），翼展沿 z
function mantaGeometry(top) {
  const NX = 24;
  const NZ = 16;
  const pos = [];
  const idx = [];
  const span = (u) => { // u: -1 尾 → 1 头
    const t = (u + 1) / 2;
    return Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 1.2) * 2.4 + 0.15;
  };
  for (let i = 0; i <= NX; i++) {
    const u = (i / NX) * 2 - 1;
    const w = span(u) * (u > 0.75 ? 0.6 : 1);
    for (let j = 0; j <= NZ; j++) {
      const v = (j / NZ) * 2 - 1;
      const z = v * w;
      const thick = (1 - Math.abs(v)) * 0.22 * (1 - u * u * 0.6);
      pos.push(u * 1.6 - Math.abs(v) * Math.abs(v) * 0.6, top ? thick : -thick * 0.5, z);
    }
  }
  for (let i = 0; i < NX; i++) {
    for (let j = 0; j < NZ; j++) {
      const a = i * (NZ + 1) + j;
      const b = a + NZ + 1;
      if (top) idx.push(a, a + 1, b, b, a + 1, b + 1);
      else idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const FLAP = /* glsl */ `
  float s = abs(position.z);
  transformed.y += sin(uTime * 1.3 + uSeed - s * 0.9) * pow(s, 1.5) * 0.3;
`;

const MANTA_SPEED = 1.6; // 平时游速
const MODEL_FLAP_SPEED = 1.3; // 模型版本平时扇翅的快慢
// 蝠鲼模型自身坐标里翼展沿 Z；body：躯干占半个翼展的比例；amount：翼尖摆幅
const MODEL_FLAP = { axis: 'z', body: 0.22, amount: 0.3, key: 'manta-model' };

export function createMantas(count = 2) {
  const rand = createRandom(808);
  const root = new THREE.Group();
  const mantas = [];
  const mixers = [];
  for (let i = 0; i < count; i++) {
    // 先用代码生成的蝠鲼；模型下载完成后替换（翅膀扇动靠模型自带动画）
    const modelScale = rand.range(0.85, 1.15); // 模型已按翼展统一尺寸，只需小幅随机
    const uniforms = { uSeed: { value: rand() * 6 } };
    const opts = { vertexHead: 'uniform float uSeed;', vertexTransform: FLAP, uniforms };
    const top = new THREE.Mesh(mantaGeometry(true), patchMaterial(
      new THREE.MeshStandardMaterial({ color: '#1c2a3c', roughness: 0.55 }),
      { ...opts, key: 'manta-top', selfLit: 0.04, fragmentColor: 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.8, 0.85), smoothstep(0.62, 0.7, vnoise(vCWorldPos * 1.6)) * 0.5);' },
    ));
    const bottom = new THREE.Mesh(mantaGeometry(false), patchMaterial(
      new THREE.MeshStandardMaterial({ color: '#eef2f4', roughness: 0.6 }),
      { ...opts, key: 'manta-belly', selfLit: 0.08, caustics: 0 },
    ));
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.05, 2.2, 5).rotateZ(Math.PI / 2), top.material);
    tail.position.x = -2.6;
    const g = new THREE.Group();
    g.add(top, bottom, tail);
    g.scale.setScalar(rand.range(1.3, 1.7));
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const flap = { value: rand() * 6.28 }; // 模型版本的扇翅相位
    swapGroupWhenReady('manta', g, (model) => {
      g.scale.setScalar(modelScale);
      if (model.mixer) mixers.push(model.mixer);
    }, i, (model) => {
      if (!model.mixer) addFinFlap(model.object, { ...MODEL_FLAP, flap }); // 模型没有自带动画：用着色器扇动双翼
    });
    root.add(g);
    const wanderer = new Wanderer(g, { kind: 'manta', rand, speed: MANTA_SPEED, height: [7, 12], ahead: [30, 80], spreadX: 18, fleeRadius: 4 });
    wanderer.flap = flap;
    mantas.push(wanderer);
  }
  return {
    object: root,
    update(dt, ctx) {
      for (const m of mantas) {
        const speed = m.update(dt, ctx, ctx.time);
        m.flap.value += dt * MODEL_FLAP_SPEED * (speed / MANTA_SPEED); // 受惊游得快时扇得也快
        m.object.rotation.z = Math.sin(ctx.time * 0.3 + m.seed) * 0.08; // 轻微侧倾
      }
      mixers.forEach((mx) => mx.update(dt));
    },
  };
}
