// 气泡：海底气泡串 + 游动时擦身而过的气泡 + 点击冒泡
import * as THREE from 'three';
import { shared, SURFACE_Y, groundHeight, depthFactor } from '../core/env.js';
import { createRandom } from '../core/random.js';
import { uploadInstances } from '../core/instance-upload.js';
import { UNIT_GLSL } from '../core/shader-guards.js';

const material = () => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: true, // 写入深度，景深才能正确判断气泡远近
  uniforms: { uLight: shared.uLight, uFogColor: shared.uFogColor, uFogDensity: shared.uFogDensity },
  vertexShader: /* glsl */ `
    ${UNIT_GLSL}
    varying vec3 vN; varying vec3 vV; varying float vDepth;
    void main() {
      mat4 m = modelMatrix * instanceMatrix;
      vec4 wp = m * vec4(position, 1.0);
      vN = oceanUnit(mat3(m) * normal + 1e-6);
      vV = oceanUnit(cameraPosition - wp.xyz);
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
      vec3 col = min(vec3(0.85, 1.0, 1.0) * (rim + spec * 1.6), vec3(0.9)) * (0.35 + 0.65 * uLight); // 亮度封顶，避免被泛光放大成光团
      float fd = vDepth * uFogDensity;
      float fog = 1.0 - exp(-fd * fd); // 用平方代替 pow，避免负数底产生 NaN
      float a = clamp(rim * 0.85 + spec + 0.06, 0.0, 1.0) * (1.0 - fog);
      gl_FragColor = vec4(mix(col, uFogColor, fog), a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

// —— 气泡多少，改这里即可 ——
const VENT_COUNT = 3; // 海底同时存在的气泡口数量
const VENT_INTERVAL = [6, 12]; // 每个气泡口隔多少秒冒一串
const STREAM_INTERVAL = [5, 10]; // 视野中随机冒一串的间隔（秒）
const STREAM_SIZE = [4, 8]; // 每串几颗
const MOVING_RATE = 6; // 全速游动时每秒迎面零星气泡数（静止时为 0）

export function createBubbles(quality) {
  const rand = createRandom(5);
  const max = quality.bubbles;
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), material(), max);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const bubbles = [];
  const vents = Array.from({ length: VENT_COUNT }, () => ({ x: 0, z: 0, timer: 0, jump: -1 }));
  const dummy = new THREE.Object3D();
  let ambientTimer = 0;
  let streamTimer = rand.range(2, 4);

  // 从 (x, y, z) 往上冒一串
  const stream = (x, y, z, size, r0, r1) => {
    for (let i = 0; i < size; i++) spawn(x + rand.range(-0.12, 0.12), y - i * 0.22, z + rand.range(-0.12, 0.12), rand.range(r0, r1));
  };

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
    v.timer = rand.range(0, VENT_INTERVAL[1]);
  };

  return {
    object: mesh,

    // 在某点冒一串气泡（点击时调用）
    burst(point, amount = 8) {
      stream(point.x, point.y, point.z, amount, 0.03, 0.1);
    },

    update(dt, ctx) {
      const cam = ctx.camera.position;
      const t = shared.uTime.value;

      // 海底气泡口：一串一串往上冒
      for (const v of vents) {
        if (v.jump !== ctx.travel.jumps) { placeVent(v, cam.z, true); v.jump = ctx.travel.jumps; }
        if (v.z > cam.z + 8) placeVent(v, cam.z, false);
        v.timer -= dt;
        if (v.timer <= 0) {
          stream(v.x, groundHeight(v.x, v.z) + 0.2, v.z, rand.int(STREAM_SIZE[0], STREAM_SIZE[1]), 0.03, 0.09);
          v.timer = rand.range(VENT_INTERVAL[0], VENT_INTERVAL[1]);
        }
      }

      // 偶尔在视野里冒出一串
      streamTimer -= dt;
      if (streamTimer <= 0) {
        streamTimer = rand.range(STREAM_INTERVAL[0], STREAM_INTERVAL[1]);
        stream(cam.x + rand.range(-6, 6), cam.y + rand.range(-4, 0), cam.z - rand.range(5, 14), rand.int(STREAM_SIZE[0], STREAM_SIZE[1]), 0.04, 0.12);
      }

      // 游动时才有零星迎面气泡，增加速度感
      ambientTimer += dt * MOVING_RATE * ctx.travel.speed01 * (1 - depthFactor(cam.z) * 0.6);
      while (ambientTimer > 1) {
        ambientTimer -= 1;
        spawn(cam.x + rand.range(-9, 9), cam.y + rand.range(-5, 3), cam.z - rand.range(3, 22), rand.range(0.02, 0.06));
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
      uploadInstances(mesh.instanceMatrix, 0, n);
    },
  };
}
