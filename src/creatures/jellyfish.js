// 水母：半透明的伞盖一张一缩地漂浮，拖着飘动的触须；越往深海越亮（生物荧光）
import * as THREE from 'three';
import { shared, groundHeight, depthFactor } from '../core/env.js';
import { world, randomZ } from '../core/zones.js';
import { driftAway } from '../core/pointer.js';
import { ANGLE_GLSL, UNIT_GLSL } from '../core/shader-guards.js';

const FLEE_RADIUS = 1.5; // 鼠标离多近时水母会漂开（按水母大小缩放）
const MIN_CLEARANCE = 3.5; // 漂开时伞盖离海底的最小高度（触须约 3 长，按水母大小缩放）
import { createRandom } from '../core/random.js';

const COLORS = ['#ff7ad9', '#7af0ff', '#b48cff', '#ffb36b', '#8affc1'];

const bellMaterial = (color) => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  uniforms: { uColor: { value: new THREE.Color(color) }, uGlow: { value: 0 }, uLight: shared.uLight, uFogColor: shared.uFogColor, uFogDensity: shared.uFogDensity },
  vertexShader: /* glsl */ `
    ${UNIT_GLSL}
    varying vec3 vN; varying vec3 vV; varying float vDepth; varying float vY;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vN = oceanUnit(mat3(modelMatrix) * normal);
      vV = oceanUnit(cameraPosition - wp.xyz);
      vY = position.y;
      vec4 mv = viewMatrix * wp;
      vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    ${ANGLE_GLSL}
    uniform vec3 uColor; uniform float uGlow; uniform float uLight; uniform float uFogDensity;
    varying vec3 vN; varying vec3 vV; varying float vDepth; varying float vY;
    void main() {
      float rim = pow(clamp(1.0 - abs(dot(vN, vV)), 0.0, 1.0), 2.0);
      float veins = 0.5 + 0.5 * sin(oceanAngle(vN.xz) * 16.0);
      float a = (0.12 + rim * 0.7 + veins * 0.08) * (0.5 + uGlow * 1.5);
      float fd = vDepth * uFogDensity * 0.8;
      float fog = exp(-fd * fd); // 用平方代替 pow，避免负数底产生 NaN
      gl_FragColor = vec4(uColor * a * fog * (0.5 * uLight + uGlow * 1.8), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

function tentacleGeometry(rand) {
  // 若干条细长的竖直条带，顶点在着色器中飘动
  const parts = [];
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = rand.range(0.2, 0.6);
    const len = rand.range(1.8, 3.5);
    const g = new THREE.PlaneGeometry(0.05, len, 1, 12);
    g.translate(Math.cos(a) * r, -len / 2, Math.sin(a) * r);
    g.rotateY(-a);
    parts.push(g);
  }
  return parts;
}

const tentacleMaterial = (color, seed) => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  uniforms: { uColor: { value: new THREE.Color(color) }, uGlow: { value: 0 }, uTime: shared.uTime, uLight: shared.uLight, uSeed: { value: seed } },
  vertexShader: /* glsl */ `
    uniform float uTime; uniform float uSeed;
    varying float vT;
    void main() {
      vec3 p = position;
      float t = clamp(-p.y / 3.5, 0.0, 1.0);
      vT = t;
      p.x += sin(uTime * 1.3 + uSeed + p.y * 1.5 + p.z * 4.0) * 0.35 * t;
      p.z += cos(uTime * 1.1 + uSeed + p.y * 1.2 + p.x * 4.0) * 0.3 * t;
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uColor; uniform float uGlow; uniform float uLight;
    varying float vT;
    void main() {
      float a = (1.0 - vT) * 0.35 * (0.4 + uGlow * 1.6);
      gl_FragColor = vec4(uColor * a * (0.5 * uLight + uGlow * 1.8), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

export function createJellyfish(count = 16) {
  const rand = createRandom(321);
  const root = new THREE.Group();
  const bellGeo = new THREE.LatheGeometry(
    Array.from({ length: 12 }, (_, i) => {
      const t = i / 11;
      return new THREE.Vector2(Math.sin(t * Math.PI * 0.5) * 0.9 * (1 + 0.08 * Math.sin(t * 12)), Math.cos(t * Math.PI * 0.5) * 0.75);
    }),
    28,
  );
  const jellies = [];
  // 每个区域放 count × 该区域 jelly 密度 只水母（主要在深海）
  const spots = world.zones.flatMap((zone) => Array.from({ length: Math.round(count * zone.jelly) }, () => randomZ(zone, rand)));
  for (const z of spots) {
    const color = rand.pick(COLORS);
    const g = new THREE.Group();
    const bellMat = bellMaterial(color);
    const tentMat = tentacleMaterial(color, rand() * 10);
    const bell = new THREE.Mesh(bellGeo, bellMat);
    g.add(bell);
    tentacleGeometry(rand).forEach((tg) => g.add(new THREE.Mesh(tg, tentMat)));
    const x = rand.sign() * rand.range(2, 18);
    g.position.set(x, groundHeight(x, z) + rand.range(3, 12), z);
    g.scale.setScalar(rand.range(0.6, 1.4));
    root.add(g);
    jellies.push({ g, bell, mats: [bellMat, tentMat], phase: rand() * 6, baseY: g.position.y, x: g.position.x, z, size: g.scale.x });
  }
  return {
    object: root,
    update(dt, ctx) {
      const t = ctx.time;
      for (const j of jellies) {
        if (Math.abs(j.z - ctx.camera.position.z) > 160) { j.g.visible = false; continue; }
        j.g.visible = true;
        const pulse = Math.sin(t * 1.6 + j.phase);
        j.bell.scale.set(1 + pulse * 0.12, 1 - pulse * 0.15, 1 + pulse * 0.12);
        j.g.position.set(j.x, j.baseY + Math.sin(t * 0.4 + j.phase) * 0.8 + Math.max(0, pulse) * 0.05, j.z);
        j.g.position.add(driftAway(ctx.pointer, j, j.g.position, FLEE_RADIUS * j.size, dt, { minY: groundHeight(j.x, j.z) + MIN_CLEARANCE * j.size })); // 被鼠标碰到时慢慢漂开，不沉进沙里
        const glow = Math.pow(depthFactor(j.z), 1.5) * (0.75 + 0.25 * Math.sin(t * 2 + j.phase));
        j.mats.forEach((m) => { m.uniforms.uGlow.value = glow; });
      }
    },
  };
}
