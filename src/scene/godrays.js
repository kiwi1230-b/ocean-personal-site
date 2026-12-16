// 阳光光束：从海面斜射而下、缓慢摇曳的半透明光柱，始终分布在镜头前方
import * as THREE from 'three';
import { shared, SURFACE_Y, groundHeight } from '../core/env.js';
import { createRandom } from '../core/random.js';

const RAY_WIDTH = [2, 6]; // 光柱宽度范围
const RAY_STRENGTH = [0.16, 0.32]; // 光柱亮度范围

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
    float s = sin(x * 3.14159);
    float edge = s * s; // 两侧柔和淡出，没有硬边（用平方代替 pow：边缘像素的 x 会略超出 0~1，sin 为负，pow 遇到负数可能得到 NaN）
    float stripes = 0.75 + 0.25 * sin(x * 9.0 + uSeed * 7.0 + uTime * 0.4) * sin(x * 4.0 - uTime * 0.3 + uSeed);
    float vertical = pow(max(vUv.y, 0.0), 1.6) * smoothstep(0.0, 0.25, vUv.y); // 越往下越淡，到海底前消散（底边像素的 vUv.y 会略小于 0，pow 会得到 NaN，变成一条白线，所以先 max）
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
    const width = rand.range(RAY_WIDTH[0], RAY_WIDTH[1]);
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
        uStrength: { value: rand.range(RAY_STRENGTH[0], RAY_STRENGTH[1]) },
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
