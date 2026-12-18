// 试读只借用原本游过的鱼和长在海床上的草，不另外放置可收集的物件。
import * as THREE from 'three';
import { projectLens } from '../core/lens.js';
import { patchSettings } from '../core/material-patch.js';
import { groundHeight, shared, smoothstep } from '../core/env.js';

const NEAR = 3.8, FAR = 23;
const MIN_WIDTH = 28, TOUCH_WIDTH = 18;
const TOOLBAR_HEIGHT = 65, GAUGE_WIDTH = 58, EDGE_FADE = 26;
const LOOK_AHEAD = 3.4; // 沿鱼头朝向预看几倍身长，避免刚亮就游进工具栏
const SAFE_MARGIN = 0.13; // 预判游向后，离操作区至少留出这部分屏高的鱼优先
const GLINTS = { high: 15, medium: 11, low: 8 };
// 本体为线性光颜色，外晕按生物尺寸缩放。只影响试读对象，不改变海底的全屏泛光。
const GLOW = {
  plant: { light: [1.08, 0.56, 0.085], color: 0xffcd6b, width: 1.16, opacity: 0.145 },
  fish: { light: [0.24, 1.03, 1.38], color: 0x79f6ff, width: 1.96, opacity: 0.18 },
};
const GLINT_LIGHT = 1.36;
const _matrix = new THREE.Matrix4();
const _eye = new THREE.Vector3();
const _size = new THREE.Vector3();

// 直接在所选实例身上加光，沿用它本来的纹理、摆尾、叶片摆动、雾和深度遮挡。
export function createDreamLight(texture, quality) {
  const spot = { value: new THREE.Vector4(0, 0, 0, 0) };
  patchSettings.previewKey = (key) => key.startsWith('plants-') ? 'plant' : key.startsWith('fish-') ? 'fish' : '';
  patchSettings.preview = (shader, key) => {
    const type = patchSettings.previewKey(key);
    if (!type) return;
    const plant = type === 'plant';
    shader.uniforms.uDream = spot;
    // 同一小丛里相邻的叶子也接到一点反光。正负号区分植株和鱼，避免别的鱼经过时被点亮。
    const falloff = plant
      ? 'max(0., -uDream.w) * (1. - smoothstep(0.01, 0.53, dot(dr,dr)))'
      : 'max(0., uDream.w) * (1. - step(0.000001, dot(dr,dr)))';
    shader.vertexShader = 'uniform vec4 uDream; varying float vDream;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', `#include <project_vertex>
      vDream = 0.0;
      #ifdef USE_INSTANCING
        vec3 dr = instanceMatrix[3].xyz - uDream.xyz;
        vDream = ${falloff};
      #endif`);
    // 微光集中到叶尖和鱼身轮廓，正面仍能读出原来的纹理。
    const detail = plant
      ? 'smoothstep(0.19, 0.92, vBladeY) * (0.65 + 0.35 * rim)'
      : '0.19 + 0.81 * rim';
    shader.fragmentShader = 'varying float vDream;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
      if (vDream > 0.) {
        vec3 viewDir = normalize(vViewPosition);
        float rim = 1. - clamp(abs(dot(normal, viewDir)), 0., 1.);
        float shine = vDream * (${detail});
        vec3 headroom = 1. - 0.65 * clamp(outgoingLight, 0., 1.);
        outgoingLight += vec3(${GLOW[type].light.join(', ')}) * shine * headroom;
      }
      #include <opaque_fragment>`);
  };
  const material = new THREE.SpriteMaterial({
    map: texture, color: 0xffdc83, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0,
  });
  const halo = new THREE.Sprite(material);
  halo.userData.noAO = true;
  const object = new THREE.Group();
  object.add(halo);
  const trail = quality.reducedMotion ? null : createTrail(GLINTS[quality.tier], spot, material.color);
  if (trail) object.add(trail);
  object.visible = false;
  return {
    object,
    update(host, intensity) {
      object.visible = intensity > 0;
      if (!object.visible) { spot.value.w = 0; return; }
      spot.value.set(host.origin.x, host.origin.y, host.origin.z, host.plant ? -intensity : intensity);
      object.position.copy(host.point);
      object.scale.setScalar(host.size * THREE.MathUtils.clamp(56 / host.pixels, 0.82, 1.65));
      const glow = host.plant ? GLOW.plant : GLOW.fish;
      halo.scale.setScalar(glow.width);
      material.color.set(glow.color);
      material.opacity = intensity * glow.opacity;
      if (trail) {
        trail.material.uniforms.uPlant.value = host.plant;
        trail.material.uniforms.uAxis.value.copy(host.axis);
      }
    },
  };
}

// 微光从叶片间上浮，或顺鱼尾散开。相位各异，寿命很短，不在海中留下固定标志。
function createTrail(count, spot, color) {
  const geo = new THREE.BufferGeometry();
  const seeds = new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3);
  for (let i = 0; i < count; i++) seeds.setXYZ(i, i / count, i * 2.4, i * 0.618 % 1);
  geo.setAttribute('position', seeds);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: shared.uTime, uPixelRatio: shared.uPixelRatio, uDream: spot,
      uAxis: { value: new THREE.Vector3() }, uPlant: { value: false }, uColor: { value: color },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uPixelRatio;
      uniform vec3 uAxis;
      uniform bool uPlant;
      varying float vFade;
      void main() {
        float life = fract(position.x + uTime * (uPlant ? 0.52 : 0.94));
        float angle = position.y + 2.6 * life;
        vec3 p = uAxis * (uPlant ? (0.06 + 0.88 * life) : (0.22 + 1.14 * life));
        p.xz += vec2(cos(angle), sin(angle)) * (0.1 + 0.13 * life);
        if (!uPlant) p.y += sin(angle) * (0.05 + 0.16 * life) + 0.1 * life;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
        gl_PointSize = uPixelRatio * (4.5 + 4.5 * position.z);
        vFade = smoothstep(0., 0.26, life) * (1. - smoothstep(0.53, 1., life));
      }`,
    fragmentShader: /* glsl */ `
      uniform vec4 uDream;
      uniform vec3 uColor;
      varying float vFade;
      void main() {
        vec2 uv = gl_PointCoord * 2. - 1.;
        float d = dot(uv, uv);
        float glow = exp(-d * 18.) + 0.22 * exp(-d * 4.);
        gl_FragColor = vec4(uColor * ${GLINT_LIGHT.toFixed(2)}, glow * vFade * abs(uDream.w));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const trail = new THREE.Points(geo, mat);
  trail.frustumCulled = false;
  trail.userData.noAO = true;
  return trail;
}

function candidate(mesh, index, plant) {
  return {
    mesh, index, plant, spaceAhead: 1,
    sourceId: mesh.sourceIds?.[index],
    phase: mesh.geometry.getAttribute('aPhase')?.getX(index),
    origin: new THREE.Vector3(), point: new THREE.Vector3(), screen: new THREE.Vector3(), axis: new THREE.Vector3(),
  };
}

function clearance(screen, width, height) {
  const x = (1 + screen.x) * width / 2, y = (1 - screen.y) * height / 2;
  return Math.min(x - 15, width - x - GAUGE_WIDTH, y - TOOLBAR_HEIGHT, height - y - 18);
}

// 使用实际提交给显卡的实例编号。画质降级、模型替换或群体离场后重新挑选。
export function locate(host, ctx, first = false) {
  const { mesh, plant, origin, point, screen } = host;
  if (!mesh.visible || !mesh.parent?.visible) return false;
  // 视野变化后从原编号找回同一丛草或同一条鱼。普通批次的鱼沿用摆尾相位。
  if (!first && host.sourceId !== undefined) {
    if (host.index >= mesh.count || mesh.sourceIds[host.index] !== host.sourceId) host.index = mesh.sourceIds.indexOf(host.sourceId);
  } else if (!first && host.phase !== undefined) {
    const phases = mesh.geometry.getAttribute('aPhase').array;
    if (host.index >= mesh.count || phases[host.index] !== host.phase) host.index = phases.indexOf(host.phase);
  }
  if (host.index < 0 || host.index >= mesh.count) return false;
  const { camera } = ctx;
  mesh.getMatrixAt(host.index, _matrix);
  if (!first && origin.distanceToSquared(_eye.setFromMatrixPosition(_matrix)) > 1) return false;
  origin.setFromMatrixPosition(_matrix);
  const distance = camera.position.z - origin.z;
  if (distance < NEAR || distance > FAR + (first ? 0 : 4)) return false;
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  mesh.geometry.boundingBox.getSize(_size);
  const scale = host.axis.setFromMatrixColumn(_matrix, plant ? 1 : 0).length();
  host.size = scale * (plant ? _size.y : _size.x);
  if (host.size < 0.3 || host.size > 4.5) return false;
  host.axis.multiplyScalar((plant ? 1 : -1) / scale);
  if (plant) {
    // 命中区落在草叶中上部，随叶片一起摆动。
    const y = 0.62, t = ctx.time;
    const sway = Math.sin(t * 0.9 + origin.x * 0.3 + origin.z * 0.2) + 0.3 * Math.sin(t * 1.9 + origin.z * 0.8);
    point.set(sway * 0.2 * y * y, y, Math.cos(t * 0.7 + origin.x * 0.45) * 0.1 * y * y).applyMatrix4(_matrix);
  } else point.copy(origin);
  projectLens(screen.copy(point).project(camera), ctx.quality.lens);
  // 横屏手机上工具栏占比更高，竖屏右侧是深度计。靠近这些区域先淡出。
  const height = innerHeight, width = height * camera.aspect;
  const room = clearance(screen, width, height);
  if (room <= 0 || (first && (Math.abs(screen.x) > 0.66 || Math.abs(screen.y) > 0.65 || room < EDGE_FADE))) return false;
  host.visibility = smoothstep(0, EDGE_FADE, room) * smoothstep(FAR + 4, FAR, distance);
  host.pixels = innerHeight * 0.5 * camera.projectionMatrix.elements[5] * host.size / distance;
  const minimum = ctx.quality.mobile ? Math.min(TOUCH_WIDTH, height * 0.035) : MIN_WIDTH;
  if (host.pixels < minimum * (first ? 1 : 0.6) || host.pixels > height * 0.35) return false;
  // 沿三叶结上游的鱼同样有清晰的侧影。只在挑选时检查与视线夹角，转身途中不换鱼。
  if (first && !plant) {
    const along = host.axis.dot(_eye.subVectors(camera.position, origin).normalize());
    if (Math.abs(along) > 0.88 || host.pixels * Math.sqrt(1 - along * along) < minimum) return false;
    const advance = host.size * LOOK_AHEAD * (ctx.reducedMotion ? 0.35 : 1);
    projectLens(_eye.copy(point).addScaledVector(host.axis, -advance).project(camera), ctx.quality.lens);
    const ahead = clearance(_eye, width, height);
    if (ahead < EDGE_FADE * 0.6) return false;
    // 三叶结里的鱼会转弯。优先点亮折射后前方还有余量的鱼，窄屏仅有一条时仍能选中。
    host.spaceAhead = smoothstep(0, height * SAFE_MARGIN, ahead);
  }
  // 不选被前方海床挡住的植株。
  if (first) for (const w of [0.45, 0.72, 0.9]) {
    _eye.lerpVectors(camera.position, point, w);
    if (_eye.y < groundHeight(_eye.x, _eye.z) + 0.12) return false;
  }
  return true;
}

export function chooseHost(fish, plants, ctx, preferPlant) {
  for (const plant of [preferPlant, !preferPlant]) {
    let best = null, score = 0;
    for (const group of (plant ? plants : fish).children) {
      for (const mesh of group.parts || []) {
        if (!mesh.visible || !mesh.count) continue;
        const values = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count; i++) {
          const gap = ctx.camera.position.z - values[i * 16 + 14];
          if (gap < NEAR || gap > FAR || Math.abs(values[i * 16 + 12] - ctx.camera.position.x) > 14) continue;
          const host = candidate(mesh, i, plant);
          if (!locate(host, ctx, true)) continue;
          // 更倾向选正游向画面中间的鱼，给人留出注意它、移近和点击的时间。
          const inward = plant ? 0 : host.screen.x * host.axis.x + host.screen.y * host.axis.y;
          const weight = host.spaceAhead * (Math.random() + Math.min(host.pixels / 60, 1) + inward
            - (host.screen.x ** 2 + host.screen.y ** 2) * 0.4);
          if (weight > score) { score = weight; best = host; }
        }
      }
    }
    if (best) return best;
  }
  return null;
}
