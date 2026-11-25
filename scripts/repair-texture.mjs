// 修补 AI 生成模型的颜色贴图：Tripo 等工具看不到的部位会留下纯灰色（RGB ≈ 128），
// 这里把这些灰色像素找出来，用周围正常的颜色一圈一圈向内填满（类似"洋葱剥皮"式的修补）
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';

const GRAY = 132; // Tripo 未上色区域的灰度值（实测在 124～140 之间）
const GRAY_RANGE = 16; // 灰度容差
const NEUTRAL = 8; // R、G、B 三个通道最多相差多少才算"灰色"
const GROW = 2; // 灰块向外扩几个像素，把灰色和正常颜色之间的过渡边一起补掉
const MAX_RATIO = 0.6; // 灰色超过这个比例时认为是整张灰贴图，不处理
const NOISE = 6; // 填充时加一点随机明暗，避免一片死平

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

function isGray(d, i) {
  const r = d[i], g = d[i + 1], b = d[i + 2];
  return Math.max(r, g, b) - Math.min(r, g, b) <= NEUTRAL && Math.abs(r - GRAY) <= GRAY_RANGE;
}

// 在原始像素数据上修补，返回修补的像素数
function fillGray(data, width, height, channels) {
  const n = width * height;
  let unknown = new Uint8Array(n);
  let found = 0;
  for (let p = 0; p < n; p++) if (isGray(data, p * channels)) { unknown[p] = 1; found++; }
  if (!found || found > n * MAX_RATIO) return 0;

  // 向外扩 GROW 圈
  for (let step = 0; step < GROW; step++) {
    const grown = unknown.slice();
    for (let p = 0; p < n; p++) {
      if (!unknown[p]) continue;
      const x = p % width;
      if (x > 0) grown[p - 1] = 1;
      if (x < width - 1) grown[p + 1] = 1;
      if (p >= width) grown[p - width] = 1;
      if (p < n - width) grown[p + width] = 1;
    }
    unknown = grown;
  }
  let todo = [];
  for (let p = 0; p < n; p++) if (unknown[p]) todo.push(p);
  const total = todo.length;

  while (todo.length) {
    const filled = [];
    const rest = [];
    for (const p of todo) {
      const x = p % width;
      const y = (p / width) | 0;
      let r = 0, g = 0, b = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const q = ny * width + nx;
          if (unknown[q]) continue;
          const i = q * channels;
          r += data[i]; g += data[i + 1]; b += data[i + 2]; c++;
        }
      }
      if (c) filled.push([p, r / c, g / c, b / c]);
      else rest.push(p);
    }
    if (!filled.length) break; // 剩下的是完全被灰色包围、无法从周围取色的区域
    for (const [p, r, g, b] of filled) {
      const i = p * channels;
      const k = (Math.random() - 0.5) * NOISE;
      data[i] = Math.max(0, Math.min(255, r + k));
      data[i + 1] = Math.max(0, Math.min(255, g + k));
      data[i + 2] = Math.max(0, Math.min(255, b + k));
      unknown[p] = 0;
    }
    todo = rest;
  }
  return total;
}

/** 读取 input 模型，修补其中所有颜色贴图，写到 output。返回修补的像素占比（0~1） */
export async function repairGrayTextures(input, output) {
  const doc = await io.read(input);
  let fixed = 0;
  let pixels = 0;
  const textures = new Set(doc.getRoot().listMaterials().map((m) => m.getBaseColorTexture()).filter(Boolean));
  for (const tex of textures) {
    const { data, info } = await sharp(Buffer.from(tex.getImage())).raw().toBuffer({ resolveWithObject: true });
    const count = fillGray(data, info.width, info.height, info.channels);
    pixels += info.width * info.height;
    if (!count) continue;
    fixed += count;
    const encoded = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
    tex.setImage(new Uint8Array(await encoded.png().toBuffer())).setMimeType('image/png');
  }
  await io.write(output, doc);
  return pixels ? fixed / pixels : 0;
}
