// 气泡：海底气泡串 + 游动时擦身而过的气泡 + 点击冒泡
import * as THREE from 'three';
import { shared, SURFACE_Y, groundHeight, depthFactor } from '../core/env.js';
import { createRandom } from '../core/random.js';

const material = () => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: true, // 写入深度，景深才能正确判断气泡远近
  uniforms: { uLight: shared.uLight, uFogColor: shared.uFogColor, uFogDensity: shared.uFogDensity },
  vertexShader: /* glsl */ `
    varying vec3 vN; varying vec3 vV; varying float vDepth;
    void main() {
      mat4 m = modelMatrix * instanceMatrix;
      vec4 wp = m * vec4(position, 1.0);
      vN = normalize(mat3(m) * normal + 1e-6);
      vV = normalize(cameraPosition - wp.xyz);
      vec4 mv = viewMatrix * wp;
      vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uLight; uniform vec3 uFogColor; uniform float uFogDensity;
    varying vec3 vN; varying vec3 vV; varying float vDepth;
    void main() {
      float rim = pow(clamp(1.0 - dot(vN, vV), 0.0, 1.0), 2.2); // clamp 防止 pow 负数得到 NaN
      float spec = pow(max(dot(reflect(-vV, vN), normalize(vec3(0.3, 1.0, 0.2))), 0.0), 30.0);
      vec3 col = vec3(0.85, 1.0, 1.0) * (rim + spec * 1.6) * (0.35 + 0.65 * uLight);
      float fog = 1.0 - exp(-pow(vDepth * uFogDensity, 2.0));
      float a = clamp(rim * 0.85 + spec + 0.06, 0.0, 1.0) * (1.0 - fog);
      gl_FragColor = vec4(mix(col, uFogColor, fog), a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

export function createBubbles(quality) {
  const rand = createRandom(5);
  const max = quality.bubbles;
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), material(), max);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const bubbles = [];
  const vents = Array.from({ length: 10 }, () => ({ x: 0, z: 0, timer: 0, ready: false }));
  const dummy = new THREE.Object3D();
  let ambientTimer = 0;
  let clusterTimer = 1;

  const spawn = (x, y, z, r, rise = 1) => {
    if (bubbles.length >= max) bubbles.shift();
    bubbles.push({
      x, y, z, r,
      vy: (1.2 + r * 6) * rise * rand.range(0.85, 1.15),
      phase: rand() * 6.28,
      wobble: rand.range(0.15, 0.4),
      life: 0,
    });
  };

  const placeVent = (v, camZ, initial) => {
    v.z = initial ? camZ - rand.range(0, 120) : camZ - rand.range(90, 130);
    v.x = rand.sign() * rand.range(2, 22);
    v.timer = rand.range(0, 3);
  };

  return {
    object: mesh,

    // 在某点冒一串气泡（点击时调用）
    burst(point, amount = 16) {
      for (let i = 0; i < amount; i++) {
        spawn(point.x + rand.range(-0.25, 0.25), point.y + rand.range(-0.25, 0.25), point.z + rand.range(-0.25, 0.25), rand.range(0.03, 0.12), 1.4);
      }
    },

    update(dt, ctx) {
      const cam = ctx.camera.position;
      const t = shared.uTime.value;

      // 海底气泡口：一串一串往上冒
      for (const v of vents) {
        if (!v.ready) { placeVent(v, cam.z, true); v.ready = true; }
        if (v.z > cam.z + 8) placeVent(v, cam.z, false);
        v.timer -= dt;
        if (v.timer <= 0) {
          const y = groundHeight(v.x, v.z) + 0.2;
          for (let i = 0; i < rand.int(3, 7); i++) spawn(v.x + rand.range(-0.1, 0.1), y - i * 0.25, v.z, rand.range(0.03, 0.09));
          v.timer = rand.range(1.5, 4);
        }
      }

      // 随机散落的气泡（静止时也有），游动时迎面而来的更多
      const rate = (7 + ctx.travel.speed01 * 50) * (1 - depthFactor(cam.z) * 0.6);
      ambientTimer += dt * rate;
      while (ambientTimer > 1) {
        ambientTimer -= 1;
        spawn(cam.x + rand.range(-9, 9), cam.y + rand.range(-5, 3), cam.z - rand.range(3, 22), rand.range(0.02, 0.08));
      }

      // 时不时在视野里随机冒出一小串较大的气泡
      clusterTimer -= dt;
      if (clusterTimer <= 0) {
        clusterTimer = rand.range(0.8, 2.6);
        const x = cam.x + rand.range(-6, 6);
        const y = cam.y + rand.range(-4, 1);
        const z = cam.z - rand.range(4, 14);
        for (let i = 0; i < rand.int(4, 10); i++) spawn(x + rand.range(-0.15, 0.15), y - i * 0.18, z + rand.range(-0.15, 0.15), rand.range(0.05, 0.16));
      }

      // 更新并压缩存活列表
      let n = 0;
      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        b.life += dt;
        b.y += b.vy * dt;
        const wx = Math.sin(t * 3 + b.phase) * b.wobble * dt;
        const alive = b.y < SURFACE_Y && b.life < 14 && b.z < cam.z + 4;
        if (!alive) continue;
        b.x += wx;
        bubbles[n++] = b;
        const grow = Math.max(0.1, Math.min(1, b.life * 4)); // 缩放不能为 0，否则法线为 NaN
        dummy.position.set(b.x, b.y, b.z);
        dummy.scale.set(b.r * grow, b.r * grow * (0.9 + Math.sin(t * 8 + b.phase) * 0.08), b.r * grow);
        dummy.updateMatrix();
        mesh.setMatrixAt(n - 1, dummy.matrix);
      }
      bubbles.length = n;
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
