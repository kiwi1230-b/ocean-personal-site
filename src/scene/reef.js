// 珊瑚礁：把各种珊瑚、海绵、海葵、礁石成簇地撒在旅途两侧，形成连续礁带（深海段逐渐稀少）
import * as THREE from 'three';
import { groundHeight, depthFactor, shared } from '../core/env.js';
import { forEachZoneCount, randomZ, pickWeighted, world, RHYTHM, rhythmAt } from '../core/zones.js';
import { stationSpot } from './stations.js';
import { patchMaterial } from '../core/material-patch.js';
import { applyPbr } from '../core/textures.js';
import { VariantInstances, variantInstances } from '../core/variant-instances.js';
import { coralDetail } from '../core/distance-detail.js';
import { createRandom } from '../core/random.js';
import { branchCoral, brainCoral, tubeSponge, vaseSponge, tableCoral, anemone, rock } from './coral-shapes.js';

// 珊瑚色板：统一成一个暖色家族（珊瑚粉、三文鱼橙、桃色、赭黄、灰玫瑰），只留少量灰紫做点缀。
// 所有种类都从这个家族里取色，画面才有主色调；鲜艳的颜色留给鱼
const PALETTE = {
  branch: ['#e07a66', '#e2697a', '#eaa27a', '#d4a45c', '#c77a90', '#8d74c4'],
  brain: ['#cdb46a', '#bca774', '#d9b98a', '#aab072', '#d4a45c'],
  tube: ['#d98560', '#c77a90', '#dcae62', '#8d74c4'],
  vase: ['#d9764f', '#e09a5e', '#c77a90'],
  table: ['#c8b27a', '#b6b97c', '#d8a274'],
  anemone: ['#f0d8b0', '#e89aa8', '#c9a8e0'],
  rock: ['#8f8277', '#9a8f86', '#7d7068', '#a69585'],
};

// 珊瑚表面：根部暗、顶端亮的渐变 + 珊瑚虫孔洞纹理
const CORAL_VERT = 'varying float vLocalY;';
const CORAL_TRANSFORM = 'vLocalY = transformed.y;';
const CORAL_COLOR = /* glsl */ `
{
  float g = smoothstep(-0.1, 1.8, vLocalY);
  diffuseColor.rgb *= mix(0.5, 1.15, g);
  float pores = vnoise(vCWorldPos * 9.0) * 0.5 + vnoise(vCWorldPos * 26.0) * 0.5;
  diffuseColor.rgb *= 0.76 + 0.34 * pores;
}`;

// 海葵触手摆动
const ANEMONE_SWAY = /* glsl */ `
  vec3 rest = transformed;
  vLocalY = rest.y;
  #ifdef USE_INSTANCING
    vec3 ip = vec3(instanceMatrix[3]);
  #else
    vec3 ip = vec3(0.0);
  #endif
  float b = max(0.0, rest.y - 0.15);
  transformed.x += sin(uTime * 1.6 + ip.x + rest.z * 3.0) * 0.12 * b * b;
  transformed.z += cos(uTime * 1.3 + ip.z + rest.x * 3.0) * 0.12 * b * b;
`;

export const ROCK_TEXTURE = 'coral_ground_02'; // 礁石与岩拱共用的珊瑚岩贴图
// 礁石与岩拱共用的表面处理：贴图只当明暗细节用（它在球面上会被拉伸，直接当颜色会像树皮），
// 颜色改用冷灰褐色；朝上的面落一层沙色，和海底融在一起；背阴处带一点藻绿
export const ROCK_LOOK = /* glsl */ `
{
  float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 base = mix(vec3(0.34, 0.32, 0.31), vec3(0.60, 0.56, 0.52), vnoise(vCWorldPos * 0.35));
  vec3 rockCol = base * (0.6 + 1.2 * lum);
  float top = smoothstep(0.45, 0.9, vCWorldNormal.y);
  float algae = smoothstep(0.5, 0.8, vnoise(vCWorldPos * 0.9 + 7.0)) * (1.0 - top);
  rockCol = mix(rockCol, vec3(0.30, 0.40, 0.30), algae * 0.4);
  rockCol = mix(rockCol, vec3(0.80, 0.76, 0.66), top * (0.18 + 0.3 * vnoise(vCWorldPos * 1.7)));
  diffuseColor.rgb = rockCol;
}`;
const MODEL_TINT = 0.68; // 使用外部模型时，色板颜色向白色靠拢的比例（越大越接近模型原色）
const WHITE = new THREE.Color('#ffffff');
const ANEMONE_PADDING = 0.4; // 包围球为触手摆动多留的空间

// 换成模型后：把已有的色板颜色向白色靠拢，让模型贴图颜色显出来
function tintTowardModel(inst) {
  const c = new THREE.Color();
  for (let i = 0; i < inst.count; i++) inst.setColorAt(i, inst.getColorAt(i, c).lerp(WHITE, MODEL_TINT));
}

// 珊瑚种类；各区域出现哪些、比例多少由 core/zones.js 的 coralTypes 决定
// radius：缩放为 1 时的占地半径，用来保持珊瑚之间的间距、避免互相穿插。
// 取实际显示的形状（有模型的按模型，brain、tube 按代码形状）最外一圈的水平半径，2026-12-16 在页面里实测；换模型后要重新量
// give：别的东西最多能伸进它的占地半径多少（比例）。实测两株交错不超过较小那株半径的约 0.2 时看不出穿插，所以都不超过 0.15；
// 桌状珊瑚的盘面和枝状珊瑚的枝冠一样高、脑珊瑚是实心圆顶，碰一下就看得出来，取 0
const TYPES = [
  { name: 'branchA', radius: 0.88, give: 0.15, colors: PALETTE.branch, scale: [0.9, 1.8], geo: () => branchCoral(3, { depth: 3, baseLen: 0.95 }) },
  { name: 'branchB', radius: 0.9, give: 0.15, colors: PALETTE.branch, scale: [0.9, 1.7], geo: () => branchCoral(19, { depth: 3, baseLen: 1 }) },
  { name: 'brain', radius: 1.06, give: 0, colors: PALETTE.brain, scale: [0.6, 1.6], geo: () => brainCoral(5) },
  { name: 'tube', radius: 0.71, give: 0.15, colors: PALETTE.tube, scale: [0.7, 1.4], geo: () => tubeSponge(8) },
  { name: 'vase', radius: 0.97, give: 0.1, colors: PALETTE.vase, scale: [0.6, 1.3], geo: () => vaseSponge() },
  { name: 'table', radius: 1.19, give: 0, colors: PALETTE.table, scale: [0.9, 1.8], geo: () => tableCoral(12) },
  { name: 'anemone', radius: 0.63, give: 0.15, colors: PALETTE.anemone, scale: [0.8, 1.4], geo: () => anemone(21), sway: true },
];
const TYPE_BY_NAME = Object.fromEntries(TYPES.map((t) => [t.name, t]));
// 海葵的尺寸（缩放为 1 时），交给 creatures/anemone-homes.js 让小丑鱼住在上面；换模型后要重新量
const ANEMONE_HEIGHT = 0.65; // 高度：模型约 0.61，代码生成的约 0.8
const ANEMONE_DISK = 0.33; // 口盘（触手中间那块平面）的高度：模型约 0.32，代码生成的约 0.22；小丑鱼躲藏时贴着它上方

// 布局的随机种子：换一个数字就是另一种摆法（海草、海星的位置也跟着变）。
// 257 是 2026-12-16 加了防穿插后从 300 个里挑的。先筛：三档画质的空沙地段都不比原来密；路线附近至少 78% 的珊瑚在那一段的主侧；
// 礁壁密集段的珊瑚不少于原来的 3/4，原来路线附近有成片珊瑚（20 m² 以上）的区域不少于一半；主角珊瑚不少于原来的八成，珊瑚花园里的不少于 3/4；
// 高画质（一般电脑默认用它）停靠时挡在站点物件前面的东西不比原来多，物件后面的珊瑚不少于原来的一半。
// 再从剩下的里挑：三档画质路线附近密集段的珊瑚面积（全线、珊瑚花园各一项）和原来比，最低的那一项最高（257 是高画质珊瑚花园，原来的八成）
const LAYOUT_SEED = 257;

// —— 防穿插参数 ——
// 相邻两个物体最多交错多深 = 两者"give × 自己的占地半径"里较小的那个（珊瑚的 give 见 TYPES）
const ROCK_GIVE = 0.3; // 礁石形状不规则，占地椭圆只是平均值，允许贴着边轻微交错
const ROCK_FOOTPRINT = 1; // 礁石占地半径 = 礁石水平缩放 × 这个比例（礁石形状不规则，沙面处的半径在 0.8～1.02 之间，按最宽的算）
const ROCK_STRETCH = [0.8, 1.4]; // 礁石两个水平方向各自的随机拉伸，占地因此是椭圆
const STATION_CLEAR = 3.5; // 站点物件周围留出的空地半径（珊瑚、礁石不进来，海草可以长）
const STATION_OBJECT = 1.2; // 站点物件本身（木牌、漂流瓶、灯笼）的占地半径：海草、海星、螃蟹也不能长进去
// 近景"画框"礁石：沿旅程每隔一段在镜头两侧近处放一块大礁石，让画面有前景遮挡和纵深
const FRAME_EVERY = 11; // 平均间隔（世界单位）
const FRAME_X = [5, 8.5]; // 离中线的距离
const FRAME_SCALE = [1.8, 3]; // 大小
const FRAME_SHIFT = 0.3; // 碰到站点或地标时，在同一侧前后最多挪开画框间隔的这么多，并重新取离中线的距离和大小再试
const HERO_SCALE = 1.4; // 每簇珊瑚的第一株是"主角"：取该品种最大尺寸再放大这么多，其余围着它（放不下就没有主角，其余围着原来的簇中心）
const CLUSTER_REACH = 8; // 一簇铺开多远：主角在这个范围里找空地，其余离主角（主角没放下时离原来的簇中心）前后、左右各不超过这么远（珊瑚不互相穿插，一簇要占的地方比允许交错时大）；只在簇中心那一段、通道同一侧铺开
const OPEN_REACH = 3.5; // 空沙地段里偶尔留下的一簇只铺这么远：空沙地段只有约 10 m，铺开了整段就看不到空沙了
const PLACE_TRIES = 128; // 珊瑚、礁石的位置被占时最多换几次，仍放不下就不放

// 平面网格：快速查找附近已放下的物体，判断新位置会不会和它们穿插
// 每个物体占地是一个椭圆：a、b 为两个半轴，yaw 为朝向（圆形时 a = b）；give 见上方"防穿插参数"
// kind：station 站点留出的空地 / prop 地标和站点物件本身 / rock 礁石 / coral 珊瑚，查询时可以按种类忽略
// 每个物体登记在它的占地（以较长半轴为半径的圆）盖到的所有格子里，查询时只看自己这个圆盖到的格子：
// 两者有交集才可能穿插，交集里的点一定落在两边共有的格子里，所以不会漏；小东西（海草的根、螃蟹）只查一两个格子
function createSpacing(cell = 4) {
  const grid = new Map();
  const cellOf = (v) => Math.floor(v / cell);
  // 以 (x, z) 为中心、半径 r 的圆盖到的每个格子
  const eachCell = (x, z, r, fn) => {
    for (let i = cellOf(x - r); i <= cellOf(x + r); i++) for (let j = cellOf(z - r); j <= cellOf(z + r); j++) fn(`${i},${j}`);
  };
  // 半径 r 的圆放在 (x, z) 会不会插进 p 太深：换到 p 的椭圆坐标里，和"半轴 + r - 允许交错的深度"比较
  const hits = (p, x, z, r, give) => {
    const dx = x - p.x, dz = z - p.z;
    const touch = Math.min(give * r, p.give * Math.min(p.a, p.b));
    const u = (dx * p.cos - dz * p.sin) / (p.a + r - touch);
    const v = (dx * p.sin + dz * p.cos) / (p.b + r - touch);
    return u * u + v * v < 1;
  };
  return {
    /** 半径 r 的圆放在 (x, z) 是否不和已放的物体穿插；ignore 里的种类不管 */
    fits(x, z, r, { give = 0, ignore = [] } = {}) {
      let ok = true;
      eachCell(x, z, r, (k) => {
        if (ok) for (const p of grid.get(k) || []) if (!ignore.includes(p.kind) && hits(p, x, z, r, give)) { ok = false; break; }
      });
      return ok;
    },
    add(x, z, a, { b = a, yaw = 0, give = 0, kind = 'coral' } = {}) {
      const p = { x, z, a, b, cos: Math.cos(yaw), sin: Math.sin(yaw), give, kind };
      eachCell(x, z, Math.max(a, b), (k) => {
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(p);
      });
    },
  };
}

// 礁壁区（wallL 很大）的珊瑚贴着左侧礁壁长
const sideX = (zone, rand) => {
  if (zone.wallL > 2 && rand() < 0.7) return -(6 + rand() * 12);
  return rand.sign() * (2.8 + Math.pow(rand(), 1.3) * 28);
};

/** @param {Array<{x,z,a,b,yaw,give}>} obstacles 地标（沉船、拱脚）的占地，来自 props.js 的 propFootprints；珊瑚、海草、小生物都避开 */
export function createReef(quality, sections = [], obstacles = []) {
  const rand = createRandom(LAYOUT_SEED);
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const spacing = createSpacing();

  // 站点物件先占位，礁石和珊瑚都避开
  sections.forEach((section, i) => {
    // 物件在两种画面里位置不同（见 scene/stations.js），两个位置都留出空地
    for (const k of [0, 1]) {
      const { x, z } = stationSpot(section, i, k);
      spacing.add(x, z, STATION_CLEAR, { kind: 'station', give: 1 }); // 空地本身不怕碰，能伸进来多少由来者的 give 决定
      spacing.add(x, z, STATION_OBJECT, { kind: 'prop' }); // 物件本身
    }
  });
  obstacles.forEach((p) => spacing.add(p.x, p.z, p.a, { b: p.b, yaw: p.yaw, give: p.give, kind: 'prop' }));

  // 礁石先定位置和大小，珊瑚再避开它们。朝向和水平拉伸也在这时定下，占地椭圆才准
  const rockList = [];
  const addRock = (x, z, s) => {
    const r = { x, z, s, yaw: rand() * Math.PI * 2, sx: s * rand.range(ROCK_STRETCH[0], ROCK_STRETCH[1]), sz: s * rand.range(ROCK_STRETCH[0], ROCK_STRETCH[1]) };
    rockList.push(r);
    spacing.add(x, z, r.sx * ROCK_FOOTPRINT, { b: r.sz * ROCK_FOOTPRINT, yaw: r.yaw, give: ROCK_GIVE, kind: 'rock' });
  };
  // 礁石还没定拉伸时，按最大可能的拉伸粗略判断放不放得下
  const rockFits = (x, z, s, ignore) => spacing.fits(x, z, s * ROCK_STRETCH[1] * ROCK_FOOTPRINT, { give: ROCK_GIVE, ignore });
  // 近景画框礁石：左右随机，避开站点、地标和别的画框礁石；碰上了就在同一侧前后挪一点，重新取离中线的距离和大小再试
  for (let d = FRAME_EVERY; d < world.length; d += FRAME_EVERY * rand.range(0.6, 1.4)) {
    const side = rand.sign();
    for (let t = 0; t < PLACE_TRIES; t++) {
      const x = side * rand.range(FRAME_X[0], FRAME_X[1]);
      const z = -d - (t && rand.range(-FRAME_SHIFT, FRAME_SHIFT) * FRAME_EVERY);
      const s = rand.range(FRAME_SCALE[0], FRAME_SCALE[1]);
      if (!rockFits(x, z, s, [])) continue;
      addRock(x, z, s);
      break;
    }
  }
  forEachZoneCount(quality.rocks, 'rocks', (zone, count) => {
    for (let i = 0; i < count; i++) {
      for (let t = 0; t < PLACE_TRIES; t++) { // 避开站点和地标，放不下就换个位置；礁石之间不判断穿插：挤在一起正好像连成片的礁
        const z = randomZ(zone, rand);
        const x = rand.sign() * (4 + Math.pow(rand(), 0.6) * 40);
        const s = rand.range(1, 4.5) * (1 + depthFactor(z) * 0.8) * (Math.abs(x) > 18 ? 1.5 : 1);
        if (!rockFits(x, z, s, ['rock'])) continue;
        addRock(x, z, s);
        break;
      }
    }
  });

  // 再按区域决定每个珊瑚的类型、大小与位置（成簇分布，避开镜头正下方的通道，不和邻居穿插）；挤不下的就不放
  const placements = new Map(TYPES.map((t) => [t.name, []]));
  const corals = []; // 所有珊瑚的位置与占地半径，交给 plants.js 在旁边长海草
  forEachZoneCount(quality.coral, 'coral', (zone, count) => {
    let placed = 0;
    while (placed < count) {
      let cz = randomZ(zone, rand);
      const beat = rhythmAt(-cz);
      if (beat.open && rand() > RHYTHM.keepCoral) continue; // 空沙地段基本不长珊瑚
      let cx = sideX(zone, rand);
      if (zone.wallL <= 2 && rand() < RHYTHM.sideBias) cx = Math.abs(cx) * beat.side; // 这一段的礁石主体偏向一侧
      let hero = true; // 每簇第一株是主角、个头最大：在整簇范围里找空地，放在哪里簇中心就挪到哪里（中心常被礁石或别的珊瑚占住）
      const reach = beat.open ? OPEN_REACH : CLUSTER_REACH;
      for (let i = rand.int(5, 14); i > 0 && placed < count; i--, placed++) {
        const type = TYPE_BY_NAME[pickWeighted(rand, zone.coralTypes)];
        const s = hero ? type.scale[1] * HERO_SCALE : rand.range(type.scale[0], type.scale[1]);
        const r = type.radius * s;
        for (let t = 0; t < PLACE_TRIES; t++) {
          const x = cx + rand.range(-reach, reach);
          const z = cz + rand.range(-reach, reach);
          if (Math.abs(x) - r < 1.6 || x * cx < 0) continue; // 不挡镜头通道，也不跑到通道另一侧
          if (rhythmAt(-z).stretch !== beat.stretch) continue; // 只落在簇中心那一段里：不伸进相邻的空沙地段，也不越过空沙地段挤到下一段
          if (!spacing.fits(x, z, r, { give: type.give })) continue;
          spacing.add(x, z, r, { give: type.give });
          placements.get(type.name).push({ x, z, s });
          corals.push({ x, z, r });
          if (hero) { cx = x; cz = z; } // 其余围着主角
          break;
        }
        hero = false;
      }
    }
  });

  const anemones = []; // 海葵的底部位置、顶部半径、高度、口盘高度与中轴方向（海葵略歪），交给鱼群让小丑鱼住在上面
  const axis = new THREE.Vector3();
  for (const type of TYPES) {
    const list = placements.get(type.name);
    if (!list.length) continue;
    // 先用代码生成的形状，模型（可多个变体）下载完成后自动替换；都注入焦散、渐变与（海葵的）摆动
    const inst = variantInstances(type.name, {
      count: list.length,
      chunked: true,
      detail: quality.tier === 'high' ? coralDetail(type.name) : null,
      padding: type.sway ? ANEMONE_PADDING : 0,
      castShadow: true,
      receiveShadow: true,
      geometry: type.geo,
      material: () => new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 }),
      patch: (m, key, isModel) => {
        m.side = THREE.DoubleSide;
        return patchMaterial(m, { key: `reef-${key}`, selfLit: isModel ? 0.14 : 0.08, vertexHead: CORAL_VERT, vertexTransform: type.sway ? ANEMONE_SWAY : CORAL_TRANSFORM, fragmentHead: CORAL_VERT, fragmentColor: isModel ? "" : CORAL_COLOR }); // 模型自带贴图细节，不再叠加代码版本的明暗渐变
      },
      onModel: tintTowardModel, // 模型自带贴图颜色，只轻微染色
    });
    list.forEach((p, i) => {
      const s = p.s;
      dummy.position.set(p.x, groundHeight(p.x, p.z) - 0.08, p.z);
      dummy.rotation.set(rand.range(-0.12, 0.12), rand() * Math.PI * 2, rand.range(-0.12, 0.12));
      const sy = s * rand.range(0.85, 1.2);
      dummy.scale.set(s, sy, s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, color.set(rand.pick(type.colors)).offsetHSL(rand.range(-0.025, 0.025), rand.range(-0.1, 0), rand.range(-0.06, 0.04)));
      if (type.name === 'anemone') {
        axis.setFromMatrixColumn(dummy.matrix, 1).normalize();
        anemones.push({ x: p.x, y: dummy.position.y, z: p.z, r: type.radius * s, h: ANEMONE_HEIGHT * sy, disk: ANEMONE_DISK * sy, ux: axis.x, uy: axis.y, uz: axis.z });
      }
    });
    inst.sync();
    group.add(inst);
  }

  // 礁石：两侧更大更密，形成礁壁
  const rockMat = patchMaterial(
    applyPbr(new THREE.MeshStandardMaterial(), ROCK_TEXTURE, 1, 1, 1.6),
    { key: 'rock', selfLit: 0.03, fragmentColor: ROCK_LOOK },
  );
  const rocks = new VariantInstances(rockList.length, { chunked: true, castShadow: true, receiveShadow: true });
  rockList.forEach(({ x, z, s, yaw, sx, sz }, i) => {
    dummy.position.set(x, groundHeight(x, z) - s * 0.25, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(sx, s, sz);
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
    rocks.setColorAt(i, color.set(rand.pick(PALETTE.rock)));
  });
  rocks.setParts([{ geometry: rock(77), material: rockMat }]);
  group.add(rocks);

  // 海草、海星、螃蟹、发光海笔用：半径 r 的东西放在 (x, z) 会不会插进珊瑚、礁石、地标或站点物件（站点周围的空地不算）
  const blocked = (x, z, r = 0) => !spacing.fits(x, z, r, { ignore: ['station'] });
  return {
    object: group, corals, blocked, anemones,
    update(dt, ctx) {
      for (const inst of group.children) inst.updateChunks(ctx.camera, shared.uFogDensity.value, 1, ctx.details);
    },
  };
}
