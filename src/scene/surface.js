// 水体背景（抬头越亮）+ 从水下看到的、波光粼粼的海面
import * as THREE from 'three';
import { shared, SURFACE_Y, OPAQUE_ORDER } from '../core/env.js';
import { CAUSTICS_GLSL, CAUSTICS_FAST_GLSL } from './caustics.js';
import { UNIT_GLSL } from '../core/shader-guards.js';

const SUN_DIR = new THREE.Vector3(0.25, 1, -0.35).normalize();

export function createWaterVolume(quality) {
  const group = new THREE.Group();
  const fillBackgroundLast = quality.tier === 'high';

  // 1) 水体穹顶：替代纯色背景，向上看时逐渐变亮
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(350, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: fillBackgroundLast,
      uniforms: {
        uFogColor: shared.uFogColor,
        uLight: shared.uLight,
        uTop: { value: new THREE.Color('#7fdcff') },
        uBottom: { value: new THREE.Color('#032d5c') },
      },
      vertexShader: /* glsl */ `
        ${UNIT_GLSL}
        varying vec3 vDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vDir = oceanUnit(wp.xyz - cameraPosition);
          gl_Position = projectionMatrix * viewMatrix * wp;
          ${fillBackgroundLast ? 'gl_Position.z = gl_Position.w;' : ''}
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFogColor; uniform vec3 uTop; uniform vec3 uBottom; uniform float uLight;
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 c = mix(uFogColor, uTop, smoothstep(0.05, 0.95, y) * uLight);
          c = mix(c, uBottom * (0.3 + 0.7 * uLight), smoothstep(0.0, 0.8, -y) * 0.7);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  // 高清穹顶放在远裁面，只填还没有物件覆盖的像素，透明海面和光束仍在其上叠加。
  dome.renderOrder = fillBackgroundLast ? OPAQUE_ORDER.background : -10;
  dome.userData.noAO = true; // 背景穹顶不参与环境遮蔽
  dome.frustumCulled = false;
  group.add(dome);

  // 2) 海面：从下往上看的亮纹 + 太阳光晕（斯涅尔窗）
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(700, 700, 1, 1).rotateX(Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: shared.uTime,
        uLight: shared.uLight,
        uFogColor: shared.uFogColor,
        uSunDir: { value: SUN_DIR },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uLight; uniform vec3 uFogColor; uniform vec3 uSunDir;
        varying vec3 vWorld;
        ${quality.tier === 'high' ? CAUSTICS_GLSL : CAUSTICS_FAST_GLSL}
        void main() {
          vec3 toFrag = vWorld - cameraPosition;
          if (dot(toFrag, toFrag) < 1e-20) toFrag = vec3(0.0, 1e-6, 0.0);
          float dist = length(toFrag);
          vec3 dir = toFrag / dist;
          // 先把坐标揉皱再取波纹，避免出现笔直的多边形折线
          vec2 sp = vWorld.xz * 0.07;
          sp += 0.35 * vec2(sin(sp.y * 1.7 + uTime * 0.3), cos(sp.x * 1.3 - uTime * 0.25));
          float ripple = caustics(sp, uTime * 0.45) * 0.6;
          float sun = pow(max(dot(dir, uSunDir), 0.0), 18.0);
          float window = smoothstep(0.35, 0.85, dir.y); // 正上方更亮
          vec3 col = mix(vec3(0.62, 0.96, 1.0), vec3(1.0), ripple * 0.8 + sun);
          float a = (0.35 + ripple * 0.5 + sun * 1.2) * (0.4 + 0.6 * window);
          float fade = exp(-dist * 0.011);
          col = mix(uFogColor, col, fade);
          gl_FragColor = vec4(col, clamp(a * fade * uLight * 1.3, 0.0, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  surface.position.y = SURFACE_Y;
  surface.renderOrder = -5;
  surface.frustumCulled = false;
  group.add(surface);

  return {
    object: group,
    sunDir: SUN_DIR,
    update(dt, ctx) {
      const cam = ctx.camera.position;
      dome.position.copy(cam);
      surface.position.x = cam.x;
      surface.position.z = cam.z;
    },
  };
}
