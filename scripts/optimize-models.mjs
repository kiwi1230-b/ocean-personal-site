// 一键压缩模型：把 models-src/ 里的原始模型压缩后输出到 public/models/
// 用法：npm run models
// - 网格：meshopt 压缩（网站的 GLTFLoader 已支持解码）
// - 贴图：转 WebP，并限制尺寸（小型生物 512，其余 1024）
// - 不减面：鱼的摆尾靠顶点弯曲，自动减面可能让身体弯成折线；面数请在生成模型时控制
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, parse } from 'node:path';

const SRC = 'models-src';
const OUT = 'public/models';
const CLI = 'node_modules/@gltf-transform/cli/bin/cli.js';

// 这些槽位在画面里都很小，贴图 512 就够
const SMALL = new Set(['clownfish', 'blueTang', 'yellowTang', 'butterfly', 'anthias', 'chromis', 'shrimp', 'seahorse', 'crab', 'starfish', 'anemone']);

const kb = (file) => (statSync(file).size / 1024).toFixed(0);

mkdirSync(OUT, { recursive: true });
const files = readdirSync(SRC).filter((f) => /\.(glb|gltf)$/i.test(f));
if (!files.length) console.log(`${SRC}/ 里没有模型文件`);

for (const file of files) {
  const { name } = parse(file);
  const input = join(SRC, file);
  const output = join(OUT, `${name}.glb`);
  const size = SMALL.has(name) ? 512 : 1024;
  execFileSync(process.execPath, [
    CLI, 'optimize', input, output,
    '--compress', 'meshopt',
    '--texture-compress', 'webp',
    '--texture-size', String(size),
    '--simplify', 'false',
  ], { stdio: 'ignore' });
  console.log(`${name}: ${kb(input)} KB → ${kb(output)} KB（贴图上限 ${size}px）`);
}
