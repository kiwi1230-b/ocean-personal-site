// 悬浮颗粒（海雪）：在镜头周围循环包裹，营造水体的通透与流动感
import * as THREE from 'three';
import { shared } from '../core/env.js';
import { createRandom } from '../core/random.js';

const BOX = 50;

export function createParticles(quality) {
  const rand = createRandom(11);
  const count = quality.particles;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = rand() * BOX;
    positions[i * 3 + 1] = rand() * BOX;
    positions[i * 3 + 2] = rand() * BOX;
    seeds[i] = rand();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

  const uCam = { value: new THREE.Vector3() };
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uCam, uTime: shared.uTime, uLight: shared.uLight, uPixelRatio: shared.uPixelRatio, uBox: { value: BOX } },
    vertexShader: /* glsl */ `
      uniform vec3 uCam; uniform float uTime; uniform float uBox; uniform float uPixelRatio;
      attribute float aSeed;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x += cos(uTime * 0.2 + aSeed * 12.0) * 0.5;
        p.y += sin(uTime * 0.3 + aSeed * 6.28) * 0.5 - uTime * 0.08;
        vec3 rel = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5;
        vec4 mv = viewMatrix * vec4(uCam + rel, 1.0);
        gl_PointSize = (0.4 + aSeed) * 2.2 * uPixelRatio * (12.0 / max(1.0, -mv.z));
        float d = length(rel) / (uBox * 0.5);
        vAlpha = (1.0 - smoothstep(0.55, 1.0, d)) * smoothstep(0.5, 2.5, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLight;
      varying float vAlpha;
      void main() {
        float a = smoothstep(-0.5, -0.1, -length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vec3(0.9, 1.0, 0.95) * (0.35 + 0.65 * uLight), a * vAlpha * 0.6);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  return {
    object: points,
    update(dt, ctx) { uCam.value.copy(ctx.camera.position); },
  };
}
