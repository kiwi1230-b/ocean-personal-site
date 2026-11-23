// 阳光光束：从海面斜射而下、缓慢摇曳的半透明光柱，始终分布在镜头前方
import * as THREE from 'three';
import { shared, SURFACE_Y, groundHeight } from '../core/env.js';
import { createRandom } from '../core/random.js';

const vertexShader = /* glsl */ `
  uniform float uSlant;
  varying vec2 vUv;
  varying float vDist;
  void main() {
    vUv = uv;
    vec3 p = position;
    p.x += (1.0 - uv.y) * uSlant; // 光束倾斜
    vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
    vDist = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;

const fragmentShader = /* glsl */ `
  uniform float uTime; uniform float uLight; uniform float uSeed; uniform float uStrength;
  varying vec2 vUv;
  varying float vDist;
  void main() {
    float x = vUv.x;
    float edge = smoothstep(0.0, 0.4, x) * smoothstep(1.0, 0.6, x);
    float stripes = 0.55 + 0.45 * sin(x * 17.0 + uSeed * 7.0 + uTime * 0.5) * sin(x * 6.0 - uTime * 0.35 + uSeed);
    float vertical = pow(vUv.y, 1.1);
    float flicker = 0.55 + 0.45 * sin(uTime * 0.7 + uSeed * 10.0);
    float near = smoothstep(3.0, 14.0, vDist);
    float far = 1.0 - smoothstep(55.0, 110.0, vDist);
    float a = edge * stripes * vertical * flicker * near * far * uLight * uStrength;
    gl_FragColor = vec4(vec3(0.85, 1.0, 0.9), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createGodRays(quality) {
  const rand = createRandom(7);
  const group = new THREE.Group();
  const rays = [];

  for (let i = 0; i < quality.godrays; i++) {
    const width = rand.range(3, 10);
    const geo = new THREE.PlaneGeometry(width, 1, 1, 1).translate(0, -0.5, 0); // 顶部在原点
    const mat = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: shared.uTime,
        uLight: shared.uLight,
        uSeed: { value: rand() * 10 },
        uStrength: { value: rand.range(0.3, 0.6) },
        uSlant: { value: rand.range(-6, -2) },
      },
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    group.add(mesh);
    rays.push(mesh);
  }

  const place = (mesh, camZ, initial) => {
    const z = initial ? camZ - rand.range(5, 100) : camZ - rand.range(80, 110);
    const x = rand.range(-26, 26);
    mesh.position.set(x, SURFACE_Y, z);
    mesh.scale.y = SURFACE_Y - groundHeight(x, z) + 2;
  };

  let seenJump = -1;
  return {
    object: group,
    update(dt, ctx) {
      const cam = ctx.camera.position;
      const initial = seenJump !== ctx.travel.jumps; // 首帧或瞬移后重新布置
      seenJump = ctx.travel.jumps;
      for (const ray of rays) {
        if (initial) place(ray, cam.z, true);
        else if (ray.position.z > cam.z + 6 || ray.position.z < cam.z - 120) place(ray, cam.z, false);
        // 绕 Y 轴朝向镜头
        ray.rotation.y = Math.atan2(cam.x - ray.position.x, cam.z - ray.position.z);
      }
    },
  };
}
