// 深海发光：终点深海里的生物荧光——海底成丛的发光海笔（细茎 + 发光圆头，缓慢明灭摇摆）
// 和镜头周围闪烁的发光浮游生物。只在光照很弱的区域出现，越深越亮，让终点成为整段旅程最亮眼的一帧
import * as THREE from 'three';
import { shared, groundHeight } from '../core/env.js';
import { world } from '../core/zones.js';
import { createRandom } from '../core/random.js';
import { VariantInstances } from '../core/variant-instances.js';

// —— 可调参数 ——
const DARK_ZONE = 0.3; // 区域阳光 light 低于这个值才长发光海笔
const PENS = { high: 260, medium: 160, low: 90 }; // 每个深海区域的发光海笔数量（按画质）
const PEN_CLUMP = [5, 14]; // 每丛几株
const PEN_X = [2.5, 26]; // 离中线距离
const PEN_HEIGHT = [0.5, 2.2]; // 高度
const PEN_SPREAD = 1.5; // 丛的半径
const PEN_ROOM = 0.1; // 根部的占地半径：不从礁石里长出来
const PEN_TRIES = 40; // 连续这么多丛都没长出一株（挤满了）就不再找，防止一直循环
const PEN_FOG = 0.7; // 海笔的有效雾浓度相对环境更低，剔除和着色保持一致
const PEN_PADDING = 0.5; // 为发光圆头的摆动留空间
const PLANKTON = { high: 1600, medium: 1000, low: 500 }; // 发光浮游生物数量
const PLANKTON_BOX = 40; // 浮游生物在镜头周围多大的范围内循环
const COLORS = ['#5ff6ff', '#4d8bff', '#b06bff', '#6bffb8', '#ff6bd5'];

// 深度系数：阳光越弱越亮（浅海里完全不可见）
// 同时取反两个边界和自变量，保持原曲线且满足 GLSL 对边界严格递增的要求。
const DEEP_GLSL = 'float deep = smoothstep(-0.45, -0.1, -uLight);';

// 发光海笔：细茎从底部到顶部逐渐变亮，顶端是一颗发光圆头
function penGeometry() {
  const stem = new THREE.CylinderGeometry(0.025, 0.05, 1, 5, 6, true).translate(0, 0.5, 0);
  const tip = new THREE.SphereGeometry(0.09, 8, 6).translate(0, 1.02, 0);
  const geo = new THREE.BufferGeometry();
  const pos = [...stem.attributes.position.array, ...tip.attributes.position.array];
  const index = [...stem.index.array, ...tip.index.array.map((i) => i + stem.attributes.position.count)];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  return geo;
}

function createPens(quality, rand, blocked) {
  const zones = world.zones.filter((z) => z.light < DARK_ZONE);
  const perZone = PENS[quality.tier] ?? PENS.medium;
  const list = [];
  zones.forEach((zone) => {
    let miss = 0; // 连续几丛没长出来
    while (list.length < perZone * (zones.indexOf(zone) + 1) && miss < PEN_TRIES) {
      miss++;
      const cx = rand.sign() * rand.range(PEN_X[0], PEN_X[1]);
      const cz = -rand.range(zone.start, zone.to);
      if (blocked(cx, cz)) continue; // 丛的中心落在礁石里：换个地方
      const color = rand.pick(COLORS);
      for (let k = rand.int(PEN_CLUMP[0], PEN_CLUMP[1]); k > 0; k--) {
        const x = cx + rand.range(-PEN_SPREAD, PEN_SPREAD), z = cz + rand.range(-PEN_SPREAD, PEN_SPREAD);
        if (blocked(x, z, PEN_ROOM)) continue; // 落在礁石里的这株不长
        list.push({ x, z, color });
        miss = 0;
      }
    }
  });
  if (!list.length) return null;

  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uLight: shared.uLight, uFogColor: shared.uFogColor, uFogDensity: shared.uFogDensity, uMotion: { value: quality.reducedMotion ? 0 : 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uMotion;
      varying vec3 vColor; varying float vTip; varying float vSeed; varying float vDepth;
      void main() {
        vec3 ip = vec3(instanceMatrix[3]);
        vSeed = ip.x * 1.7 + ip.z * 0.9;
        vec3 p = position;
        float bend = p.y * p.y;
        p.x += sin(uTime * 0.6 + vSeed) * 0.12 * bend * uMotion;
        p.z += cos(uTime * 0.5 + vSeed * 1.3) * 0.08 * bend * uMotion;
        vTip = p.y;
        vColor = instanceColor;
        vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uLight; uniform vec3 uFogColor; uniform float uFogDensity;
      varying vec3 vColor; varying float vTip; varying float vSeed; varying float vDepth;
      void main() {
        ${DEEP_GLSL}
        float pulse = 0.65 + 0.35 * sin(uTime * 1.4 + vSeed);
        float glow = (0.15 + vTip * vTip * 0.9 + step(1.0, vTip) * 1.6) * pulse * deep;
        float fd = vDepth * uFogDensity * ${PEN_FOG.toFixed(2)};
        vec3 col = mix(uFogColor, vColor * glow * 2.2, exp(-fd * fd)); // 用平方代替 pow，避免负数底产生 NaN
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  const mesh = new VariantInstances(list.length, { chunked: true, padding: PEN_PADDING });
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  list.forEach((p, i) => {
    dummy.position.set(p.x, groundHeight(p.x, p.z) - 0.05, p.z);
    dummy.rotation.set(rand.range(-0.15, 0.15), 0, rand.range(-0.15, 0.15));
    dummy.scale.setScalar(rand.range(PEN_HEIGHT[0], PEN_HEIGHT[1]));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.set(p.color).offsetHSL(rand.range(-0.03, 0.03), 0, 0));
  });
  mesh.setParts([{ geometry: penGeometry(), material }]);
  mesh.userData.noAO = true;
  return mesh;
}

// 发光浮游生物：在镜头周围循环包裹的小光点，各自闪烁
function createPlankton(quality, rand) {
  const count = PLANKTON[quality.tier] ?? PLANKTON.medium;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    positions.set([rand() * PLANKTON_BOX, rand() * PLANKTON_BOX, rand() * PLANKTON_BOX], i * 3);
    seeds[i] = rand();
    c.set(rand.pick(COLORS)).toArray(colors, i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const uCam = { value: new THREE.Vector3() };
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uCam, uTime: shared.uTime, uLight: shared.uLight, uPixelRatio: shared.uPixelRatio, uBox: { value: PLANKTON_BOX } },
    vertexShader: /* glsl */ `
      uniform vec3 uCam; uniform float uTime; uniform float uBox; uniform float uPixelRatio; uniform float uLight;
      attribute float aSeed; attribute vec3 aColor;
      varying vec3 vColor; varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.15 + aSeed * 20.0) * 0.8;
        p.y += cos(uTime * 0.2 + aSeed * 9.0) * 0.6;
        vec3 rel = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5;
        vec4 mv = viewMatrix * vec4(uCam + rel, 1.0);
        gl_PointSize = (0.6 + aSeed) * 3.0 * uPixelRatio * (10.0 / max(1.0, -mv.z));
        ${DEEP_GLSL}
        float twinkle = max(0.0, sin(uTime * (0.8 + aSeed * 1.5) + aSeed * 40.0));
        float edge = 1.0 - smoothstep(0.6, 1.0, length(rel) / (uBox * 0.5));
        vAlpha = deep * edge * (0.15 + 0.85 * twinkle * twinkle);
        vColor = aColor;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor; varying float vAlpha;
      void main() {
        float a = smoothstep(-0.5, 0.0, -length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vColor * a * vAlpha * 1.4, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.userData.noAO = true;
  return { points, uCam };
}

/** @param {Function} blocked (x, z, r) => 该位置是否被礁石、珊瑚、地标或站点物件占住（来自 reef.js），海笔不从里面长出来 */
export function createAbyssGlow(quality, blocked = () => false) {
  const rand = createRandom(4242);
  const group = new THREE.Group();
  const pens = createPens(quality, rand, blocked);
  if (pens) group.add(pens);
  const { points, uCam } = createPlankton(quality, rand);
  group.add(points);
  return {
    object: group,
    update(dt, ctx) {
      uCam.value.copy(ctx.camera.position);
      pens?.updateChunks(ctx.camera, shared.uFogDensity.value * PEN_FOG);
    },
  };
}
