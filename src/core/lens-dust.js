// 镜头上的浮尘处于焦外。只生成一张单通道散光图，游动时不移动，也不重新随机。
import { DataTexture, LinearFilter, MathUtils, RedFormat, Vector2, Vector3 } from 'three';
import { createRandom } from './random.js';

const RESOLUTION = { high: 768, medium: 512, low: 384 };
const STRENGTH = 0.49;
const LIGHT_CUTOFF = 0.18; // 低于这档水下光照时不再散光
const SPECKS = 148; // 烘进贴图的零散细尘数量
const SEED = 3817;
// 在横竖屏都能照到上方来光的几簇浮尘，以镜片左下角为原点，依次为横坐标、纵坐标和半径。
const CLUSTERS = [
  [0.807, 0.665, 0.015], [0.149, 0.581, 0.011], [0.267, 0.734, 0.016],
  [0.658, 0.768, 0.011], [0.358, 0.64, 0.012], [0.88, 0.395, 0.008],
];

function makeDustMap(size) {
  const rand = createRandom(SEED);
  const data = new Uint8Array(size * size);
  // 软边椭圆叠加，外层散光相对亮心略有偏移，避免像一圈对焦清楚的气泡。
  function spot(x, y, radius, opacity, aspect = rand.range(0.65, 1), angle = rand() * Math.PI) {
    const rx = radius * size, ry = rx * aspect;
    const cx = x * size - 0.5, cy = y * size - 0.5;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const right = Math.min(size - 1, cx + rx), top = Math.min(size - 1, cy + rx);
    for (let j = Math.max(0, Math.ceil(cy - rx)); j <= top; j++) {
      for (let i = Math.max(0, Math.ceil(cx - rx)); i <= right; i++) {
        const u = ((i - cx) * cos + (j - cy) * sin) / rx;
        const v = ((j - cy) * cos - (i - cx) * sin) / ry;
        const f = 1 - u * u - v * v;
        if (f <= 0) continue;
        const k = j * size + i;
        data[k] = Math.min(255, data[k] + Math.round(255 * opacity * f * f));
      }
    }
  }
  for (const [x, y, r] of CLUSTERS) {
    spot(x, y, r, 0.47);
    spot(x - 0.4 * r, y + 0.6 * r, 5.2 * r, 0.15);
    // 掠过镜片的柔光在灰尘附近略微摊开，保留一些不规则的亮边。
    const tilt = rand.range(0.22, 0.55);
    spot(x + r * 0.6, y, r * 3.9, 0.16, 0.18, tilt);
    spot(x, y + r * 0.3, r * 2.4, 0.15, 0.09, tilt);
    const count = rand.int(3, 6);
    for (let i = 0; i < count; i++) {
      spot(x + r * rand.range(-3, 3), y + r * rand.range(-2, 2),
        r * rand.range(0.14, 0.66), rand.range(0.12, 0.44));
    }
  }
  for (let i = 0; i < SPECKS; i++) {
    const x = rand(), y = rand(), r = rand.range(0.0025, 0.01);
    spot(x, y, r, rand.range(0.09, 0.48));
    if (i % 5 === 0) spot(x, y, r * 5, 0.09);
  }
  const map = new DataTexture(data, size, size, RedFormat);
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function createLensDust({ tier, reducedMotion }) {
  const scale = new Vector2(), sun = new Vector3();
  const strength = STRENGTH * (reducedMotion ? 0.6 : 1);
  return {
    attach(material) {
      material.defines.LENS_DUST = '';
      material.uniforms.uDustMap = { value: makeDustMap(RESOLUTION[tier]) };
      material.uniforms.uDustScale = { value: scale };
      material.uniforms.uDustSun = { value: sun };
    },
    update(camera, sunDir, light) {
      // 沿短边裁切，不随窗口比例拉长光斑。将水下阳光转换到相机坐标，背光和深水时减弱。
      scale.set(Math.min(1, camera.aspect), Math.min(1, 1 / camera.aspect));
      sun.copy(sunDir).transformDirection(camera.matrixWorldInverse);
      const facing = MathUtils.smoothstep(-sun.z, -0.36, 0.65);
      sun.z = strength * MathUtils.smoothstep(light, LIGHT_CUTOFF, 1) * (0.44 + 0.56 * facing);
    },
  };
}
