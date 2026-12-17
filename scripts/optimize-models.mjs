// 一键处理模型：npm run models（加 -- --lite 只重建中低画质文件，不碰原版和登记表）
// 1. 把 models-src/ 里的原始模型压缩后输出到 public/models/
//    - 网格：meshopt 压缩（网站的 GLTFLoader 已支持解码）
//    - 贴图：转 WebP，并限制尺寸（SMALL 名单 512，LARGE 名单 2048，其余 1024，名单见下方）
//    - 减面：高档超过目标面数（TARGET_TRIS）30% 以上的自动减面（KEEP_FULL 里的文件不减）
//    - 轻量版：public/models/lite/ 使用 LITE_TRIS 和较小贴图，沿用同一登记表
//    - 修补：颜色贴图里 AI 没上色的纯灰区域，用周围颜色自动填满（scripts/repair-texture.mjs）
//    models-src 里删掉的模型，public/models 里的压缩文件也会被移除
// 2. 按文件名自动生成 public/models/models.json：
//    槽位名.glb 或 槽位名_编号.glb（多个变体），已设置的 rotateX/Y/Z、scale 会保留
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, statSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, parse } from 'node:path';
import { tmpdir } from 'node:os';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { repairGrayTextures } from './repair-texture.mjs';

const SRC = 'models-src';
const OUT = 'public/models';
const LITE = join(OUT, 'lite');
const LITE_ONLY = process.argv.includes('--lite');
const LITE_TEXTURE = 1024;
const OUTPUTS = LITE_ONLY ? [LITE] : [OUT, LITE];
const MANIFEST = join(OUT, 'models.json');
const CLI = 'node_modules/@gltf-transform/cli/bin/cli.js';

// 槽位名单直接从 src/core/models.js 的 MODEL_SLOTS 读取，避免两处维护
const slotSource = readFileSync('src/core/models.js', 'utf8').match(/MODEL_SLOTS = \{([\s\S]*?)\n\};/)[1];
const SLOTS = new Set([...slotSource.matchAll(/^\s+(\w+):\s*\{/gm)].map((m) => m[1]));

// 贴图尺寸：画面里很小的用 512；大型生物、地标、珊瑚用 2048（近看细节多）；其余 1024
const SMALL = new Set(['clownfish', 'blueTang', 'yellowTang', 'butterfly', 'anthias', 'chromis', 'shrimp', 'seahorse', 'crab', 'starfish', 'anemone', 'grass']);
const LARGE = new Set(['turtle', 'manta', 'shipwreck', 'parrotfish', 'branchA', 'branchB', 'fan', 'brain', 'tube', 'vase', 'table', 'bottle', 'sign']);

// 各槽位的目标三角面数：超过就自动减面（与 docs/模型生成提示词.md 里的面数一致）
const TARGET_TRIS = {
  clownfish: 3000, blueTang: 3000, yellowTang: 3000, butterfly: 3000, parrotfish: 6000,
  anthias: 1500, chromis: 1500, shrimp: 1500,
  turtle: 25000, manta: 20000, seahorse: 4000, crab: 4000, starfish: 1500,
  branchA: 10000, branchB: 10000, fan: 8000, brain: 8000, tube: 6000, vase: 6000, table: 8000, anemone: 5000,
  grass: 1500, kelp: 3000, shipwreck: 60000,
  bottle: 8000, sign: 12000, // 站点物件：每站一个、离镜头近
};
const SIMPLIFY_SLACK = 1.3; // 只超出目标一点点（30% 以内）的不减，避免无谓的形状损失
const SIMPLIFY_ERROR = 0.02; // 允许的形状误差（模型尺寸的比例），越大减得越狠
// 不减面的文件（文件名，不带 .glb）：站主看过，这几个珊瑚减面后形状和贴图变差（2026-12-16 起先试用原始面数）。
// 只管这几个文件，同一槽位以后新加的变体照常减面。代价是每帧多画三角面；
// 以后觉得卡，从这里删掉名字、重新 npm run models 即可恢复减面
const KEEP_FULL = new Set(['branchA', 'branchB_1', 'vase_1']);

// 中低画质从同一份原件减面，避免二次压缩。误差或拓扑限制可能使面数略高于目标。
const LITE_TRIS = {
  ...TARGET_TRIS,
  clownfish: 800, blueTang: 800, yellowTang: 800, butterfly: 800, parrotfish: 800,
  anthias: 800, chromis: 700, shrimp: 800,
  turtle: 10000, manta: 8000, crab: 1800, starfish: 900,
  branchB: 8000, table: 6000, anemone: 3000,
  grass: 500, kelp: 1200, shipwreck: 25000,
  bottle: 6000, sign: 8000,
};
// 这些原件的 UV 接缝太多，普通减面会停在目标的 1.5～3 倍，或使鱼鳍变形。
// 按多角度轮廓和贴图对比调整 UV 权重；只用于这几个轻量版文件。
const UV_WEIGHT = { anthias: 1.2, chromis: 2.2, blueTang: 1, butterfly: 1, grass_1: 4.6 };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

const kb = (file) => (statSync(file).size / 1024).toFixed(0);
const slotOf = (name) => name.match(/^(.+?)(?:_(\d+))?$/);

// 读取 glb / gltf 的三角面数（只解析 JSON 部分，不解码网格）
function triangleCount(file) {
  const buf = readFileSync(file);
  const json = file.endsWith('.glb') ? JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12))) : JSON.parse(buf);
  let tris = 0;
  for (const mesh of json.meshes || []) {
    for (const p of mesh.primitives) tris += json.accessors[p.indices ?? p.attributes.POSITION].count / 3;
  }
  return Math.round(tris);
}

// 允许合并接缝附近的顶点，把贴图坐标变化也计入误差。后续交给 CLI 清掉没用的顶点、压缩贴图和网格。
async function simplifyWithUV(file, target, weight) {
  const doc = await io.read(file);
  const parts = doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives());
  if (parts.length !== 1) return false;
  const part = parts[0];
  const indices = part.getIndices();
  const positions = part.getAttribute('POSITION')?.getArray();
  const uv = part.getAttribute('TEXCOORD_0')?.getArray();
  if (!indices || !(positions instanceof Float32Array) || !(uv instanceof Float32Array)) return false;
  await MeshoptSimplifier.ready;
  const [reduced] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(indices.getArray()), positions, 3, uv, 2, [weight, weight],
    null, target * 3, SIMPLIFY_ERROR, ['Permissive'],
  );
  if (!reduced.length) return false;
  indices.setArray(reduced);
  await io.write(file, doc);
  return true;
}

// —— 1. 压缩 ——
mkdirSync(LITE, { recursive: true });
const files = existsSync(SRC) ? readdirSync(SRC).filter((f) => /\.(glb|gltf)$/i.test(f)) : [];
if (!files.length) console.log(`${SRC}/ 里没有模型文件`);
for (const file of files) {
  const { name } = parse(file);
  const [, slot] = slotOf(name);
  if (!SLOTS.has(slot)) {
    console.warn(`跳过 ${file}：不认识的槽位名「${slot}」（可用：${[...SLOTS].join(', ')}）`);
    continue;
  }
  const input = join(SRC, file);
  const before = triangleCount(input);
  const repaired = join(tmpdir(), `ocean-${name}-${process.pid}.glb`);
  try {
    const grayRatio = await repairGrayTextures(input, repaired);
    if (grayRatio > 0.001) console.log(`${name} 补全灰色贴图 ${(grayRatio * 100).toFixed(1)}%`);
    const size = SMALL.has(slot) ? 512 : LARGE.has(slot) ? 2048 : 1024;
    if (!LITE_ONLY) {
      const target = KEEP_FULL.has(name) ? 0 : TARGET_TRIS[slot];
      optimize(repaired, join(OUT, `${name}.glb`), size, before, target, SIMPLIFY_SLACK);
    }
    // 高档输出完成后，才可在临时文件上做轻量版独有的处理。
    const target = LITE_TRIS[slot];
    const custom = UV_WEIGHT[name] && before > target && await simplifyWithUV(repaired, target, UV_WEIGHT[name]);
    optimize(repaired, join(LITE, `${name}.glb`), Math.min(size, LITE_TEXTURE), before, custom ? 0 : target);
  } finally {
    rmSync(repaired, { force: true });
  }
}

function optimize(input, output, size, before, target, slack = 1) {
  const simplify = target && before > target * slack
    ? ['--simplify', 'true', '--simplify-ratio', (target / before).toFixed(4), '--simplify-error', String(SIMPLIFY_ERROR)]
    : ['--simplify', 'false'];
  execFileSync(process.execPath, [
    CLI, 'optimize', input, output,
    '--compress', 'meshopt',
    '--texture-compress', 'webp',
    '--texture-size', String(size),
    ...simplify,
  ], { stdio: 'ignore' });
  console.log(`${output}: ${kb(output)} KB（贴图上限 ${size}px，${before} → ${triangleCount(output)} 面）`);
}

// 删除 public/models 里源文件已不存在的压缩模型（在 models-src 删掉模型 = 从网站移除）
const sourceNames = new Set(files.map((f) => parse(f).name));
for (const dir of OUTPUTS) {
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.glb'))) {
    if (!sourceNames.has(parse(file).name)) {
      rmSync(join(dir, file));
      console.log(`已移除 ${file}（models-src 里没有它的源文件）`);
    }
  }
}

// —— 2. 生成登记表 ——
if (LITE_ONLY) process.exit(0);
const old = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
const settingsByFile = new Map(); // 旧登记表里每个文件的设置（旋转、缩放）
for (const value of Object.values(old)) {
  for (const entry of Array.isArray(value) ? value : [value]) if (entry?.file) settingsByFile.set(entry.file, entry);
}

const manifest = {};
for (const file of readdirSync(OUT).filter((f) => f.endsWith('.glb')).sort()) {
  const [, slot, num] = slotOf(parse(file).name);
  if (!SLOTS.has(slot)) continue;
  (manifest[slot] ||= []).push({ order: Number(num || 0), entry: { ...settingsByFile.get(file), file } });
}
for (const slot of Object.keys(manifest)) {
  manifest[slot] = manifest[slot].sort((a, b) => a.order - b.order).map((x) => x.entry);
}
writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`已更新 ${MANIFEST}：${Object.entries(manifest).map(([s, v]) => `${s}×${v.length}`).join('，') || '（空）'}`);
