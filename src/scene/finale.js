// 深海结尾：旅程终点正前方，一道由发光浮游生物螺旋上升汇成的光柱，从海底一直通向看不见的水面。
// 远远就能看见（把访客引到终点），游到跟前镜头会慢慢仰起（见 core/camera-rig.js 的 END_*）
import * as THREE from 'three';
import { shared, groundHeight } from '../core/env.js';
import { world } from '../core/zones.js';
import { createRandom } from '../core/random.js';

// —— 可调参数 ——
export const FINALE_AHEAD = 20; // 光柱在旅程终点前方多远
const COUNT = { high: 2600, medium: 1600, low: 800 }; // 光点数量（按画质）
const HEIGHT = 62; // 光柱高度
const RADIUS = [8, 1.4]; // 底部半径 → 顶部半径（下宽上窄的漏斗形）
const RISE_SPEED = 0.035; // 光点上升快慢
const SPIN = 9; // 从底到顶绕几弧度
const SEEN_FROM = 110; // 多远开始看得见
const COLORS = ['#7ff6ff', '#5aa8ff', '#b890ff', '#8dffd0'];

function createSpiral(quality, rand) {
  const count = COUNT[quality.tier] ?? COUNT.medium;
  const seeds = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    seeds.set([rand(), rand(), rand()], i * 3);
    c.set(rand.pick(COLORS)).toArray(colors, i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3)); // 位置全在着色器里算
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: shared.uTime, uPixelRatio: shared.uPixelRatio,
      uHeight: { value: HEIGHT }, uRadius: { value: new THREE.Vector2(RADIUS[0], RADIUS[1]) },
      uSpeed: { value: RISE_SPEED * (quality.reducedMotion ? 0.25 : 1) }, uSpin: { value: SPIN }, uSeen: { value: SEEN_FROM },
    },
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uPixelRatio; uniform float uHeight; uniform vec2 uRadius; uniform float uSpeed; uniform float uSpin; uniform float uSeen;
      attribute vec3 aSeed; attribute vec3 aColor;
      varying vec3 vColor; varying float vAlpha;
      void main() {
        float t = fract(aSeed.x + uTime * uSpeed * (0.6 + 0.8 * aSeed.y)); // 0 底 → 1 顶，循环上升
        float r = mix(uRadius.x, uRadius.y, pow(t, 0.55)) * (0.25 + 0.75 * sqrt(aSeed.y));
        float a = aSeed.z * 6.2832 + t * uSpin + uTime * 0.12;
        vec3 p = vec3(cos(a) * r, t * uHeight, sin(a) * r);
        vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        gl_PointSize = (0.7 + aSeed.z) * 3.2 * uPixelRatio * clamp(14.0 / max(1.0, dist), 0.35, 4.0);
        float twinkle = 0.55 + 0.45 * sin(uTime * (1.0 + aSeed.x * 2.0) + aSeed.z * 40.0);
        float ends = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.75, 1.0, t)); // 底部冒出、顶部渐隐
        vAlpha = ends * twinkle * (1.0 - smoothstep(uSeen * 0.6, uSeen, dist));
        vColor = aColor;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor; varying float vAlpha;
      void main() {
        float a = smoothstep(-0.5, 0.0, -length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vColor * a * vAlpha * 1.5, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.userData.noAO = true;
  return points;
}

// 光柱中心一层很淡的柔光，让光点看起来是聚在一道光里
function createGlow() {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uSeen: { value: SEEN_FROM } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vDist;
      void main() {
        vUv = uv;
        vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uSeen;
      varying vec2 vUv; varying float vDist;
      void main() {
        float x = abs(vUv.x - 0.5) * 2.0;
        float core = exp(-x * x * 9.0) * (0.75 + 0.25 * sin(uTime * 0.5));
        float vertical = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float a = core * vertical * 0.16 * (1.0 - smoothstep(uSeen * 0.6, uSeen, vDist));
        gl_FragColor = vec4(vec3(0.45, 0.85, 1.0) * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(RADIUS[0] * 2.4, HEIGHT).translate(0, HEIGHT / 2, 0), material);
  mesh.frustumCulled = false;
  mesh.userData.noAO = true;
  return mesh;
}

export function createFinale(quality) {
  const rand = createRandom(606);
  const group = new THREE.Group();
  const z = -(world.length + FINALE_AHEAD);
  group.position.set(0, groundHeight(0, z), z);
  const glow = createGlow();
  group.add(createSpiral(quality, rand), glow);
  return {
    object: group,
    update(dt, ctx) {
      // 柔光始终正对镜头
      glow.rotation.y = Math.atan2(ctx.camera.position.x - group.position.x, ctx.camera.position.z - group.position.z);
    },
  };
}
