// 一键处理模型：npm run models
// 1. 把 models-src/ 里的原始模型压缩后输出到 public/models/
//    - 网格：meshopt 压缩（网站的 GLTFLoader 已支持解码）
//    - 贴图：转 WebP，并限制尺寸（小型生物 512，其余 1024）
//    - 减面：只对植物（grass / kelp）自动减到目标面数；鱼等不减面，避免摆尾时身体弯成折线
//    models-src 里删掉的模型，public/models 里的压缩文件也会被移除
// 2. 按文件名自动生成 public/models/models.json：
//    槽位名.glb 或 槽位名_编号.glb（多个变体），已设置的 rotateX/Y/Z、scale 会保留
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, statSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, parse } from 'node:path';

const SRC = 'models-src';
const OUT = 'public/models';
const MANIFEST = join(OUT, 'models.json');
const CLI = 'node_modules/@gltf-transform/cli/bin/cli.js';

// 槽位名单直接从 src/core/models.js 的 MODEL_SLOTS 读取，避免两处维护
const slotSource = readFileSync('src/core/models.js', 'utf8').match(/MODEL_SLOTS = \{([\s\S]*?)\n\};/)[1];
const SLOTS = new Set([...slotSource.matchAll(/^\s+(\w+):\s*\{/gm)].map((m) => m[1]));

// 这些槽位在画面里都很小，贴图 512 就够
const SMALL = new Set(['clownfish', 'blueTang', 'yellowTang', 'butterfly', 'anthias', 'chromis', 'shrimp', 'seahorse', 'crab', 'starfish', 'anemone', 'grass']);

// 自动减面的槽位与目标三角面数（植物数量多、形状简单，减面看不出差别；鱼不减，避免摆尾弯成折线）
const TARGET_TRIS = { grass: 1500, kelp: 3000 };
const SIMPLIFY_ERROR = 0.02; // 允许的形状误差（模型尺寸的比例），越大减得越狠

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

// —— 1. 压缩 ——
mkdirSync(OUT, { recursive: true });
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
  const output = join(OUT, `${name}.glb`);
  const size = SMALL.has(slot) ? 512 : 1024;
  const before = triangleCount(input);
  const target = TARGET_TRIS[slot];
  const simplify = target && before > target
    ? ['--simplify', 'true', '--simplify-ratio', (target / before).toFixed(3), '--simplify-error', String(SIMPLIFY_ERROR)]
    : ['--simplify', 'false'];
  execFileSync(process.execPath, [
    CLI, 'optimize', input, output,
    '--compress', 'meshopt',
    '--texture-compress', 'webp',
    '--texture-size', String(size),
    ...simplify,
  ], { stdio: 'ignore' });
  const tris = simplify[1] === 'true' ? `，${before} → ${triangleCount(output)} 面` : `，${before} 面`;
  console.log(`${name}: ${kb(input)} KB → ${kb(output)} KB（贴图上限 ${size}px${tris}）`);
}

// 删除 public/models 里源文件已不存在的压缩模型（在 models-src 删掉模型 = 从网站移除）
const sourceNames = new Set(files.map((f) => parse(f).name));
for (const file of readdirSync(OUT).filter((f) => f.endsWith('.glb'))) {
  if (!sourceNames.has(parse(file).name)) {
    rmSync(join(OUT, file));
    console.log(`已移除 ${file}（models-src 里没有它的源文件）`);
  }
}

// —— 2. 生成登记表 ——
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
