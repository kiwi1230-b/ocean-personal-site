// 区域：每个一级板块对应一个独特的海底场景。这里定义各区域的水色、地形、植被、生物，
// 并根据 content/sections 计算每个区域在旅程中的位置
import * as THREE from 'three';
import { zoneLook } from './look.js';

const INTRO = 30; // 起点（水面下潜段）长度
const ZONE_LENGTH = 52; // 每个区域的长度
const OUTRO = 12; // 最后一个区域之后的余量
const BLEND = 12; // 相邻区域之间渐变过渡的半宽

/**
 * 区域预设。字段说明：
 * water 水色 / density 雾浓度 / light 阳光 0~1 / floor 海床下沉深度 / dunes 沙丘起伏 / wallL、wallR 两侧礁壁陡峭度 / sand 沙色
 * coral 珊瑚密度倍数 / coralTypes 珊瑚种类权重 / rocks 礁石 / grass 海草 / kelp 海带 / starfish 海星 / crabs 是否有螃蟹
 * fish 各鱼种出现权重（小丑鱼住在海葵上，哪里有海葵由 coralTypes 的 anemone 决定；这里再配 clownfish 只会让不领路时的向导鱼群在该区域闲逛） / wanderers 大型生物 / jelly 水母密度 / prop 地标物件
 */
export const ZONE_PRESETS = {
  sandbar: {
    name: '阳光沙洲', water: '#16b6e8', density: 0.011, light: 1, floor: 0, dunes: 0.35, wallL: 0.5, wallR: 0.5, sand: '#f4ede0',
    coral: 0.35, coralTypes: { brain: 1, tube: 0.6, anemone: 0.8 }, rocks: 0.4, grass: 1.0, kelp: 0, starfish: 1.8, crabs: true,
    fish: { yellowTang: 1, butterfly: 1, chromis: 0.6 }, wanderers: [], jelly: 0, prop: null,
  },
  meadow: {
    name: '海草草甸', water: '#13a9c4', density: 0.013, light: 0.95, floor: 3, dunes: 0.6, wallL: 0.7, wallR: 0.7, sand: '#e6dfc6',
    coral: 0.25, coralTypes: { brain: 1, vase: 1, anemone: 0.5 }, rocks: 0.6, grass: 3.2, kelp: 0, starfish: 0.6, crabs: true,
    fish: { parrotfish: 1, anthias: 0.7, shrimp: 1, yellowTang: 0.5 }, wanderers: [], jelly: 0, prop: 'shipwreck',
  },
  garden: {
    name: '珊瑚花园', water: '#0d96d8', density: 0.013, light: 0.9, floor: 6, dunes: 0.9, wallL: 1, wallR: 1, sand: '#efe6d4',
    coral: 2.4, coralTypes: { branchA: 1, branchB: 1, brain: 1, tube: 1, vase: 0.8, table: 0.8, anemone: 1 }, rocks: 0.8, grass: 0.8, kelp: 0, starfish: 0.5, crabs: false,
    fish: { blueTang: 1, butterfly: 1, anthias: 1, chromis: 1 }, wanderers: [], jelly: 0, prop: null,
  },
  wall: {
    name: '礁壁洞穴', water: '#0a80c9', density: 0.015, light: 0.75, floor: 12, dunes: 0.8, wallL: 5, wallR: 1, sand: '#d9d6cc',
    coral: 1.2, coralTypes: { table: 2, branchA: 2, tube: 0.8 }, rocks: 1.6, grass: 0.4, kelp: 0, starfish: 0.3, crabs: false,
    fish: { chromis: 1.5, blueTang: 0.6, anthias: 1 }, wanderers: ['manta'], jelly: 0, prop: 'arch',
  },
  kelp: {
    name: '海带森林', water: '#0d7f8f', density: 0.017, light: 0.6, floor: 18, dunes: 0.6, wallL: 0.8, wallR: 0.8, sand: '#c9c4b0',
    coral: 0.3, coralTypes: { brain: 1, tube: 1 }, rocks: 1, grass: 1.2, kelp: 3.2, starfish: 0.4, crabs: true,
    fish: { anthias: 1, shrimp: 0.5, yellowTang: 0.4 }, wanderers: ['turtle', 'manta'], jelly: 0.2, prop: null,
  },
  abyss: {
    name: '发光深海', water: '#04173a', density: 0.03, light: 0.1, floor: 45, dunes: 0.4, wallL: 1, wallR: 1, sand: '#8a8f99',
    coral: 0.05, coralTypes: { tube: 1 }, rocks: 1.2, grass: 0, kelp: 0, starfish: 0.1, crabs: false,
    fish: {}, wanderers: [], jelly: 1, prop: null,
  },
};

// 没在内容里指定 zone 时，按顺序依次使用；最后一个板块默认是深海
const DEFAULT_ORDER = ['sandbar', 'meadow', 'garden', 'wall', 'kelp'];

export const world = { length: 300, zones: [] };

// 按预设生成一个区域；电影感画面（core/look.js）会改写其中的字段：cine 是"电影感程度"，gloom 是阴影有多暗
function makeZone(id, start, end) {
  const preset = { cine: 0, gloom: 1, ...ZONE_PRESETS[id], ...zoneLook(id) };
  const top = ZONE_PRESETS[id]; // 水面附近用原来的明亮水色和雾浓度（见 core/env.js）
  return { ...preset, id, start, end, water: new THREE.Color(preset.water), sand: new THREE.Color(preset.sand), waterTop: new THREE.Color(top.water), densityTop: top.density };
}

/** 根据板块列表计算区域布局，并写回每个板块的 distance（镜头停靠点） */
export function buildZoneLayout(sections) {
  const n = sections.length;
  world.zones = sections.map((s, i) => {
    const id = ZONE_PRESETS[s.zone] ? s.zone : i === n - 1 && n > 1 ? 'abyss' : DEFAULT_ORDER[i % DEFAULT_ORDER.length];
    const start = INTRO + i * ZONE_LENGTH;
    const zone = makeZone(id, start, start + ZONE_LENGTH);
    // from/to：布置植被生物的范围，首尾区域向外延伸，覆盖起点和终点
    zone.from = i === 0 ? -20 : start;
    zone.to = i === n - 1 ? zone.end + OUTRO + 40 : zone.end;
    s.zoneId = id;
    s.distance = start + ZONE_LENGTH * 0.35; // 停在区域靠前的位置，站点物件在前方
    return zone;
  });
  if (!world.zones.length) world.zones.push({ ...makeZone('sandbar', 0, 100), from: -20, to: 150 });
  world.length = world.zones[world.zones.length - 1].end + OUTRO;
  return world;
}

function zoneIndex(d) {
  const zs = world.zones;
  for (let i = zs.length - 1; i > 0; i--) if (d >= zs[i].start) return i;
  return 0;
}

/** 距离 d 所在的区域 */
export function zoneAt(d) {
  return world.zones[zoneIndex(d)];
}

// 两个区域之间的混合权重：在边界 ±BLEND 范围内平滑过渡
function blendAt(d) {
  const zs = world.zones;
  const i = zoneIndex(d);
  const a = zs[i];
  const toNext = a.end - d;
  if (toNext < BLEND && i < zs.length - 1) return { a, b: zs[i + 1], t: 0.5 * (1 - toNext / BLEND) };
  const fromPrev = d - a.start;
  if (fromPrev < BLEND && i > 0) return { a: zs[i - 1], b: a, t: 0.5 + 0.5 * (fromPrev / BLEND) };
  return { a, b: a, t: 0 };
}

const lerp = (x, y, t) => x + (y - x) * t;
const smooth = (t) => t * t * (3 - 2 * t);

// 每条鱼都要避开海床，一次查出当前位置的起伏、礁壁和海底深度。
export function sampleTerrain(d, x, out) {
  const { a, b, t } = blendAt(Math.max(0, d));
  const w = smooth(t);
  out.dunes = lerp(a.dunes, b.dunes, w);
  out.wall = x < 0 ? lerp(a.wallL, b.wallL, w) : lerp(a.wallR, b.wallR, w);
  out.floor = lerp(a.floor, b.floor, w);
  return out;
}

/** 取距离 d 处混合后的某个数值字段（如 'light'、'floor'） */
export function zoneValue(d, key) {
  const { a, b, t } = blendAt(Math.max(0, d));
  return lerp(a[key], b[key], smooth(t));
}

/** 取距离 d 处混合后的颜色字段（'water' 或 'sand'），写入 out */
export function zoneColor(d, key, out) {
  const { a, b, t } = blendAt(Math.max(0, d));
  return out.lerpColors(a[key], b[key], smooth(t));
}

/** 区域内随机一个 z（z 向前为负） */
export function randomZ(zone, rand) {
  return -rand.range(zone.from, zone.to);
}

// —— 构图节奏：沿旅程一段密、一段空，礁石主体左右交替，避免两侧均匀撒满 ——
export const RHYTHM = {
  period: 28, // 一个"密 + 空"的完整长度（世界单位）
  open: 0.36, // 每个周期里留作空沙地的比例
  keepCoral: 0.08, // 空沙地里珊瑚簇保留的概率
  keepPlant: 0.3, // 空沙地里植物丛保留的概率
  sideBias: 0.8, // 珊瑚簇落在"主侧"的概率（主侧每个周期左右交替）
};

/**
 * 旅程距离 d 处的构图节奏：open 是否空沙地段；side 主侧（1 右 / -1 左）；lean 平滑的主侧倾向 -1~1（镜头用）；
 * stretch 这一段的编号（每个周期先空后密，各算一段），两个位置编号相同就在同一段里
 */
export function rhythmAt(d) {
  const u = d / RHYTHM.period + RHYTHM.open / 2;
  const k = Math.floor(u);
  const open = u - k < RHYTHM.open;
  return { open, side: k % 2 ? -1 : 1, lean: Math.sin(Math.PI * (u - RHYTHM.open / 2)), stretch: 2 * k + (open ? 0 : 1) };
}

/** 把总数 total 按各区域的密度字段 key 分配，逐区域回调 fn(zone, count) */
export function forEachZoneCount(total, key, fn) {
  const base = total / world.zones.length;
  world.zones.forEach((z) => fn(z, Math.round(base * (z[key] || 0))));
}

/** 按权重表 { 名称: 权重 } 随机选一个名称 */
export function pickWeighted(rand, weights) {
  const entries = Object.entries(weights);
  let r = rand() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [k, w] of entries) if ((r -= w) <= 0) return k;
  return entries[0]?.[0];
}
