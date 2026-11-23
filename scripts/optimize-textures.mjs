// 一键压缩贴图：把 textures-src/ 里的 JPG/PNG 转成 WebP，输出到 public/textures/（保持同样的子目录）
// 用法：npm run textures
import sharp from 'sharp';
import { readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, parse, relative, dirname } from 'node:path';

const SRC = 'textures-src';
const OUT = 'public/textures';
const QUALITY = { diff: 82, nor: 90, arm: 85 }; // 法线贴图保留更多精度，避免凹凸出现色块

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

let before = 0;
let after = 0;
for (const input of walk(SRC).filter((f) => /\.(jpe?g|png)$/i.test(f))) {
  const { name } = parse(input);
  const output = join(OUT, dirname(relative(SRC, input)), `${name}.webp`);
  mkdirSync(dirname(output), { recursive: true });
  const kind = Object.keys(QUALITY).find((k) => name.includes(`_${k}`)) || 'diff';
  await sharp(input).webp({ quality: QUALITY[kind] }).toFile(output);
  before += statSync(input).size;
  after += statSync(output).size;
  console.log(`${relative(SRC, input)} → ${(statSync(output).size / 1024).toFixed(0)} KB`);
}
console.log(`合计：${(before / 1048576).toFixed(1)} MB → ${(after / 1048576).toFixed(1)} MB`);
