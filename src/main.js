// 入口：组装场景、主循环
import * as THREE from 'three';
import { shared, updateEnvironment, baseHeight, CAMERA_HEIGHT, depthFactor } from './core/env.js';
import { detectQuality, createFpsGuard } from './core/quality.js';
import { Travel } from './core/travel.js';
import { Pointer } from './core/pointer.js';
import { createWaterVolume } from './scene/surface.js';
import { createSeabed } from './scene/seabed.js';
import { createReef } from './scene/reef.js';
import { createSeagrass } from './scene/seagrass.js';
import { createGodRays } from './scene/godrays.js';
import { createParticles } from './scene/particles.js';
import { createBubbles } from './scene/bubbles.js';
import { createPlaceholders } from './scene/placeholders.js';
import { createFishSchools } from './creatures/fish-school.js';

const quality = detectQuality();
const container = document.getElementById('app');

// —— 渲染器 / 场景 / 相机 ——
const renderer = new THREE.WebGLRenderer({ antialias: quality.tier !== 'low', powerPreference: 'high-performance' });
renderer.setPixelRatio(quality.pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping; // 保留高饱和色彩
renderer.toneMappingExposure = 1.05;
container.appendChild(renderer.domElement);
shared.uPixelRatio.value = renderer.getPixelRatio();

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#1ec0d6', 0.02);
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 400);
camera.rotation.order = 'YXZ';

const lights = {
  hemi: new THREE.HemisphereLight('#c4f8ff', '#f0cf96', 1.6),
  sun: new THREE.DirectionalLight('#fff3d6', 2.4),
};
scene.add(lights.hemi, lights.sun, lights.sun.target);

// —— 场景模块：每个模块返回 { object, update? } ——
const water = createWaterVolume();
lights.sun.position.copy(water.sunDir).multiplyScalar(50);
const bubbles = createBubbles(quality);
const placeholders = createPlaceholders();
const modules = [
  water,
  createSeabed(quality),
  createReef(quality),
  createSeagrass(quality),
  createGodRays(quality),
  createParticles(quality),
  createFishSchools(quality),
  bubbles,
  placeholders,
];
modules.forEach((m) => scene.add(m.object));

// —— 输入 ——
const travel = new Travel(window);
const pointer = new Pointer(renderer.domElement);
const ctx = { camera, travel, pointer, quality, reducedMotion: quality.reducedMotion };

const hint = document.getElementById('hint');
travel.onInput(() => hint.classList.add('is-hidden'));

const toast = document.getElementById('toast');
let toastTimer;
function showToast(text) {
  toast.textContent = text;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2200);
}

pointer.onClick((p) => {
  const item = placeholders.hovered;
  if (item) {
    showToast(`${item.label}：第二阶段将在这里打开内容面板`);
    return;
  }
  bubbles.burst(p.ray.at(7, new THREE.Vector3()));
});

// —— 调试信息（网址加 ?debug）——
const debugEl = document.getElementById('debug');
debugEl.hidden = !quality.debug;
if (quality.debug) window.__ocean = { travel, camera, scene, renderer }; // 方便调试：__ocean.travel.flyTo(600)
const fpsGuard = createFpsGuard(renderer, quality);

// —— 镜头 ——
function updateCamera(t) {
  const z = travel.z;
  const bob = quality.reducedMotion ? 0 : Math.sin(t * 0.5) * 0.25;
  camera.position.set(0, baseHeight(z) + CAMERA_HEIGHT + bob, z);
  // 下潜时镜头随坡度低头
  const slope = (baseHeight(z - 6) - baseHeight(z + 6)) / 12;
  const pitch = -0.06 + Math.atan(slope) * 0.9;
  const parallax = quality.reducedMotion ? 0.3 : 1;
  camera.rotation.y = -pointer.smooth.x * 0.12 * parallax;
  camera.rotation.x = pitch + pointer.smooth.y * 0.07 * parallax;
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// —— 主循环 ——
let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  shared.uTime.value += dt;
  const t = shared.uTime.value;

  travel.update(dt);
  updateEnvironment(travel.z, scene, lights);
  pointer.update(dt, camera);
  updateCamera(t);
  camera.updateMatrixWorld();
  lights.sun.target.position.copy(camera.position);
  lights.sun.position.copy(camera.position).addScaledVector(water.sunDir, 50);

  for (const m of modules) m.update?.(dt, ctx);
  renderer.render(scene, camera);

  fpsGuard.update(dt);
  shared.uPixelRatio.value = renderer.getPixelRatio();
  if (quality.debug) {
    debugEl.textContent = `fps ${fpsGuard.fps.toFixed(0)}  画质 ${quality.tier}  像素比 ${renderer.getPixelRatio()}\n距离 ${travel.distance.toFixed(0)}  速度 ${travel.velocity.toFixed(1)}  深度 ${(depthFactor(travel.z) * 100).toFixed(0)}%\ndraw ${renderer.info.render.calls}  tri ${(renderer.info.render.triangles / 1000).toFixed(0)}k`;
  }
});
