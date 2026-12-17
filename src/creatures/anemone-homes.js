// 海葵住户：小丑鱼住在路线附近的海葵上——在触手顶上停停游游、绕小圈，鼠标碰到或镜头靠太近就一起钻进触手中间
// fish-school.js 里带 anemone: true 的鱼种，除了向导都按这里分到海葵上；海葵的位置、大小、口盘高度和朝向来自 scene/reef.js
import { MathUtils } from 'three';

export const RESIDENT = {
  maxX: 16, // 只给离中线这么近、在起点前方的海葵分配住户（再远看不清；起点后面的镜头看不到）；离中线近的优先
  perAnemone: [2, 3], // 每株海葵住几条
  size: [0.8, 0.62], // 一户里第一条（雌鱼，最大）到最后一条的大小倍数（乘身长 0.55，约 0.44 m 到 0.34 m）
  sizeJitter: 0.05, // 大小再随机浮动这么多（比例）
  reach: 0.5, // 落脚点离海葵中轴最远多少（乘海葵顶部半径）；加上绕的小圈也不出海葵的范围，就不会钻进旁边的珊瑚
  hover: [0.6, 1], // 在海葵高度的哪一段活动（乘海葵高度，1 = 触手顶）；最低不低于躲藏的高度
  above: 0.35, // 最多再浮到触手顶上方多高（米）
  drift: 0.25, // 停在落脚点时也绕着小圈游（半径，乘海葵顶部半径），不会一动不动
  driftSpeed: 1.1, // 绕小圈的快慢（弧度/秒）
  pull: 1.8, // 游向落脚点的快慢（离得越近越慢）
  speed: 0.7, // 最快速度（米/秒）
  dash: 2, // 躲藏时最快速度乘这个
  pause: [1.2, 3.5], // 多久换一个落脚点（秒）
  calm: 2, // 减少动态效果时，换落脚点的间隔乘这个
  gap: 0.5, // 同一户的鱼相距小于这个（米，比一个身长略长）就互相让开，不叠在一起；挑落脚点时也尽量隔开这么远
  part: 3, // 互相让开的力度
  scareAt: 0.5, // 鼠标要多近才算碰到（躲避范围里的比例，1 = 正对着鱼）：只是从旁边划过不会惊动
  hideFor: [2, 4], // 受惊后躲多久（秒），受惊那一刻抽一次；鼠标一直停在上面就一直躲
  hideR: 0.5, // 躲藏时一户人家围着中轴均匀排开、各占一个位置（离中轴多远，乘海葵顶部半径），落在触手中间
  lift: 0.14, // 躲藏时鱼身中心比口盘（触手中间那块平面）高多少（米）：贴着口盘，不穿进去
  floor: 0.1, // 在海葵上方时，鱼身中心至少比口盘高这么多（米，约半个鱼身高），游得再急也不陷进口盘
  shyCam: 5, // 镜头离海葵顶这么近（米）就躲起来
  range: [90, 20], // 海葵在镜头前方多远、后方多远以内才出现和活动（其余不画）
};

/** 给海葵分配住户：在起点前方、离中线近的海葵优先（访客看得清），每株 perAnemone 条，总数不超过 budget */
export function residentPlan(anemones, budget, rand) {
  const plan = [];
  const seen = anemones.filter((a) => a.z < 0 && Math.abs(a.x) <= RESIDENT.maxX).sort((a, b) => Math.abs(a.x) - Math.abs(b.x));
  for (const anemone of seen) {
    if (budget < RESIDENT.perAnemone[0]) break; // 剩下的不够一户就不分了（不让一条鱼单独住）
    const size = Math.min(budget, rand.int(RESIDENT.perAnemone[0], RESIDENT.perAnemone[1]));
    plan.push({ anemone, size });
    budget -= size;
  }
  return plan;
}

/** 一户人家的状态（并进鱼群对象）：住哪株海葵、各条的落脚点和停留时间、还要躲多久 */
export function household(anemone, size) {
  return { home: anemone, hideT: 0, hideAng: new Float32Array(size), spot: new Float32Array(size * 3), wait: new Float32Array(size) };
}

/** 一户里第 k 条（共 size 条）的大小倍数：第一条最大，往后依次变小 */
export function residentScale(k, size, rand) {
  const j = RESIDENT.sizeJitter;
  return MathUtils.lerp(RESIDENT.size[0], RESIDENT.size[1], k / Math.max(1, size - 1)) * rand.range(1 - j, 1 + j);
}

// 口盘平面在 (x, z) 处的高度：口盘中心在略歪的中轴上，平面跟着海葵一起歪
function diskY(h, x, z) {
  const dx = x - (h.x + h.ux * h.disk);
  const dz = z - (h.z + h.uz * h.disk);
  return h.y + h.uy * h.disk - (h.ux * dx + h.uz * dz) / h.uy;
}

// 第 k 条落脚点离同户其他鱼的落脚点太近
function crowded(s, k) {
  const p = s.spot;
  for (let j = 0; j < s.size; j++) {
    if (j !== k && Math.hypot(p[k * 3] - p[j * 3], p[k * 3 + 1] - p[j * 3 + 1], p[k * 3 + 2] - p[j * 3 + 2]) < RESIDENT.gap) return true;
  }
  return false;
}

// 第 k 条的下一个落脚点：沿中轴在触手顶上下一小段，离中轴不远；尽量不挨着同户其他鱼的落脚点
function pickSpot(s, k, rand, calm) {
  const h = s.home;
  for (let tries = 0; tries < 4; tries++) {
    const a = rand() * Math.PI * 2;
    const d = h.r * RESIDENT.reach * Math.sqrt(rand());
    const up = Math.max(h.h * rand.range(RESIDENT.hover[0], RESIDENT.hover[1]), h.disk + RESIDENT.lift);
    s.spot[k * 3] = h.x + h.ux * up + Math.cos(a) * d;
    s.spot[k * 3 + 1] = h.y + h.uy * up + rand() * RESIDENT.above;
    s.spot[k * 3 + 2] = h.z + h.uz * up + Math.sin(a) * d;
    if (!crowded(s, k)) break;
  }
  s.wait[k] = rand.range(RESIDENT.pause[0], RESIDENT.pause[1]) * (calm ? RESIDENT.calm : 1);
}

// 受惊：躲 hideFor 秒（开始躲时抽一次时长；还在躲又受惊，就保证至少再躲 hideFor[0] 秒）
function scare(s, rand, pos) {
  if (s.hideT > 0) { s.hideT = Math.max(s.hideT, RESIDENT.hideFor[0]); return; }
  s.hideT = rand.range(RESIDENT.hideFor[0], RESIDENT.hideFor[1]);
  // 躲藏位置：按各条现在所在的方向排好顺序，均匀分到中轴四周，整体转到离各条最近——各自就近钻下去，不从中间穿过
  const n = s.size;
  const angle = (k) => Math.atan2(pos[(s.first + k) * 3 + 2] - s.home.z, pos[(s.first + k) * 3] - s.home.x);
  const order = Array.from({ length: n }, (_, k) => k).sort((p, q) => angle(p) - angle(q));
  let cx = 0, cz = 0;
  order.forEach((k, m) => { const a = angle(k) - (m / n) * Math.PI * 2; cx += Math.cos(a); cz += Math.sin(a); });
  const base = Math.atan2(cz, cx);
  order.forEach((k, m) => { s.hideAng[k] = base + (m / n) * Math.PI * 2; });
}

/** 每帧、每户：海葵在镜头附近才出现；刚进入范围（或瞬移后）直接放在海葵上；镜头靠太近就躲 */
export function updateHousehold(s, dt, ctx, initial, rand, pos, vel) {
  const h = s.home;
  const cam = ctx.camera.position;
  if (h.z > cam.z + RESIDENT.range[1] || h.z < cam.z - RESIDENT.range[0]) { s.hidden = true; return; }
  if (s.hidden || initial) {
    s.hidden = false;
    s.hideT = 0;
    for (let k = 0; k < s.size; k++) {
      pickSpot(s, k, rand, ctx.reducedMotion);
      const i3 = (s.first + k) * 3;
      for (let c = 0; c < 3; c++) { pos[i3 + c] = s.spot[k * 3 + c]; vel[i3 + c] = 0; }
    }
  }
  if (Math.hypot(h.x + h.ux * h.h - cam.x, h.y + h.uy * h.h - cam.y, h.z + h.uz * h.h - cam.z) < RESIDENT.shyCam) scare(s, rand, pos);
  s.hideT = Math.max(0, s.hideT - dt);
}

/**
 * 每帧、每条：住户想要的速度，写进 out。near：鼠标离它多近（0~1，见 pointer.proximity）
 * 平时游向自己的落脚点并绕小圈，到时间换一个；受惊时一户人家围着中轴各占一个位置，贴着口盘钻进触手中间
 */
export function steerResident(s, i, t, dt, near, ctx, rand, pos, out) {
  const h = s.home;
  const k = i - s.first;
  const i3 = i * 3;
  if (near > RESIDENT.scareAt) scare(s, rand, pos);
  if ((s.wait[k] -= dt) <= 0) pickSpot(s, k, rand, ctx.reducedMotion);
  const hide = s.hideT > 0;
  let tx, ty, tz;
  if (hide) {
    const a = s.hideAng[k];
    tx = h.x + h.ux * h.disk + Math.cos(a) * h.r * RESIDENT.hideR;
    tz = h.z + h.uz * h.disk + Math.sin(a) * h.r * RESIDENT.hideR;
    ty = diskY(h, tx, tz) + RESIDENT.lift;
  } else {
    const a = t * RESIDENT.driftSpeed * (k % 2 ? 1 : -1) + i; // 绕小圈：相邻两条方向相反
    tx = s.spot[k * 3] + Math.cos(a) * RESIDENT.drift * h.r;
    ty = s.spot[k * 3 + 1];
    tz = s.spot[k * 3 + 2] + Math.sin(a) * RESIDENT.drift * h.r;
  }
  let dx = (tx - pos[i3]) * RESIDENT.pull;
  let dy = (ty - pos[i3 + 1]) * RESIDENT.pull;
  let dz = (tz - pos[i3 + 2]) * RESIDENT.pull;
  // 同一户的鱼在差不多高度挨得太近就水平地互相让开（不往下推，免得推进口盘）
  for (let j = s.first; j < s.first + s.size; j++) {
    if (j === i || Math.abs(pos[i3 + 1] - pos[j * 3 + 1]) > RESIDENT.gap / 2) continue;
    const ox = pos[i3] - pos[j * 3];
    const oz = pos[i3 + 2] - pos[j * 3 + 2];
    const d = Math.hypot(ox, oz);
    if (d >= RESIDENT.gap || d < 1e-4) continue;
    const push = ((RESIDENT.gap - d) / d) * RESIDENT.part;
    dx += ox * push;
    dz += oz * push;
  }
  const want = Math.hypot(dx, dy, dz);
  const max = RESIDENT.speed * (hide ? RESIDENT.dash : 1);
  if (want > max) { dx *= max / want; dy *= max / want; dz *= max / want; }
  out[0] = dx; out[1] = dy; out[2] = dz;
}

/** 住户在自家海葵上方时，鱼身中心最低到哪（口盘以上 floor 米）；不在海葵上方返回 -Infinity */
export function homeFloor(s, x, z) {
  const h = s.home;
  if (Math.hypot(x - h.x - h.ux * h.disk, z - h.z - h.uz * h.disk) > h.r) return -Infinity;
  return diskY(h, x, z) + RESIDENT.floor;
}
