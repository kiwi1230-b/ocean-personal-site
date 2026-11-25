// 海龟：龟壳 + 头 + 四只划动的鳍肢（程序生成，之后可换真实模型）
import * as THREE from 'three';
import { patchMaterial } from '../core/material-patch.js';
import { createRandom } from '../core/random.js';
import { Wanderer } from './wanderer.js';
import { swapGroupWhenReady } from '../core/models.js';

function shellTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#6b5a2e'; ctx.fillRect(0, 0, 256, 128);
  // 龟甲盾片
  for (let y = 0; y < 128; y += 22) {
    for (let x = 0; x < 256; x += 30) {
      const ox = x + ((y / 22) % 2) * 15;
      const g = ctx.createRadialGradient(ox, y, 2, ox, y, 16);
      g.addColorStop(0, '#c49a4a'); g.addColorStop(0.7, '#8a6a32'); g.addColorStop(1, '#3d301a');
      ctx.fillStyle = g;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; ctx.lineTo(ox + Math.cos(a) * 14, y + Math.sin(a) * 10); }
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildTurtle() {
  const g = new THREE.Group();
  const shellMat = patchMaterial(new THREE.MeshStandardMaterial({ map: shellTexture(), roughness: 0.6 }), { key: 'turtle-shell', selfLit: 0.08 });
  const skinMat = patchMaterial(
    new THREE.MeshStandardMaterial({ color: '#9c8c58', roughness: 0.8 }),
    { key: 'turtle-skin', selfLit: 0.06, fragmentColor: 'diffuseColor.rgb *= 0.7 + 0.5 * step(0.55, vnoise(vCWorldPos * 9.0));' },
  );
  const belly = new THREE.MeshStandardMaterial({ color: '#e8dcae', roughness: 0.8 });

  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), shellMat);
  shell.scale.set(1.25, 0.5, 0.95);
  const plastron = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), belly);
  plastron.scale.set(1.15, 0.18, 0.85);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), skinMat);
  head.scale.set(1.4, 0.9, 1);
  head.position.set(1.45, 0.05, 0);

  const flipper = (len, wid) => {
    const pivot = new THREE.Group();
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), skinMat);
    m.scale.set(wid, 0.06, len / 2);
    m.position.z = len / 2;
    pivot.add(m);
    return pivot;
  };
  const fins = {
    fl: flipper(1.4, 0.32), fr: flipper(1.4, 0.32),
    bl: flipper(0.6, 0.22), br: flipper(0.6, 0.22),
  };
  fins.fl.position.set(0.65, 0, 0.7);
  fins.fr.position.set(0.65, 0, -0.7); fins.fr.scale.z = -1;
  fins.bl.position.set(-0.8, 0, 0.55);
  fins.br.position.set(-0.8, 0, -0.55); fins.br.scale.z = -1;
  g.add(shell, plastron, head, ...Object.values(fins));
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, fins, head };
}

// —— 模型海龟的鳍肢划水（没有骨骼动画时使用）——
const FLAP_SPEED = 1.6; // 划水快慢（越大越快）
const FLAP_AMOUNT = 0.35; // 鳍尖上下摆动的幅度（相对半个翼展）
const BODY_HALF = 0.32; // 龟壳占半个翼展的比例，龟壳范围内不动

// 在模型自身坐标里：鳍肢沿 X 方向张开（与 Tripo 导出的海龟一致），离中心越远摆得越大
const FLAP = /* glsl */ `
  float side = (position.x - uCenterX) / uHalfSpan;
  float reach = max(0.0, abs(side) - ${BODY_HALF.toFixed(2)}) / ${(1 - BODY_HALF).toFixed(2)};
  transformed.y += sin(uTime * ${FLAP_SPEED.toFixed(2)} + uPhase - reach * 0.8) * reach * reach * uHalfSpan * ${FLAP_AMOUNT.toFixed(2)};
`;

function addFlipperFlap(object, phase) {
  object.traverse((mesh) => {
    if (!mesh.isMesh) return;
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    mesh.material = patchMaterial(mesh.material.clone(), {
      key: 'turtle-model',
      selfLit: 0.06,
      vertexHead: 'uniform float uCenterX; uniform float uHalfSpan; uniform float uPhase;',
      vertexTransform: FLAP,
      uniforms: {
        uCenterX: { value: (box.min.x + box.max.x) / 2 },
        uHalfSpan: { value: (box.max.x - box.min.x) / 2 },
        uPhase: { value: phase },
      },
    });
  });
}

export function createTurtles(count = 2) {
  const rand = createRandom(404);
  const root = new THREE.Group();
  const turtles = Array.from({ length: count }, (_, index) => {
    // 先用代码生成的海龟；模型下载完成后替换（模型自带动画则播放，不再用代码划鳍）
    const t = buildTurtle();
    swapGroupWhenReady('turtle', t.group, (model) => {
      t.fins = null;
      t.mixer = model.mixer;
      if (!model.mixer) addFlipperFlap(model.object, rand() * 6.28); // 模型没有自带动画：用着色器让鳍肢划水
    }, index); // 多只海龟轮流使用不同变体
    t.group.scale.setScalar(rand.range(0.9, 1.2));
    root.add(t.group);
    t.wander = new Wanderer(t.group, { kind: 'turtle', rand, speed: 1.1, height: [3, 7], ahead: [25, 70], spreadX: 14 });
    t.phase = rand() * 6;
    return t;
  });
  return {
    object: root,
    update(dt, ctx) {
      const time = ctx.time;
      for (const t of turtles) {
        const speed = t.wander.update(dt, ctx, time);
        t.phase += dt * (0.9 + speed * 0.35);
        if (!t.fins) { // 外部模型：用自带动画，游得快时播放得快
          t.mixer?.update(dt * (0.8 + speed * 0.3));
          continue;
        }
        const s = Math.sin(t.phase);
        // 前鳍大幅上下划水并前后扫动，后鳍小幅摆动
        t.fins.fl.rotation.set(s * 0.7, -0.3 + Math.cos(t.phase) * 0.35, 0);
        t.fins.fr.rotation.set(-s * 0.7, 0.3 - Math.cos(t.phase) * 0.35, 0);
        t.fins.bl.rotation.set(s * 0.3, 0.4, 0);
        t.fins.br.rotation.set(-s * 0.3, -0.4, 0);
        t.head.rotation.y = Math.sin(time * 0.5 + t.phase) * 0.15;
      }
    },
  };
}
