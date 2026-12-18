import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { sceneAssets } from '../../scripts/scene-assets.mjs';

// 提取 GLB 声明的各份数据，跳过 meshopt 预留的虚拟解压缓冲。
function inspect(file) {
  assert.equal(file.readUInt32LE(8), file.length);
  const end = 20 + file.readUInt32LE(12);
  const json = JSON.parse(file.toString('utf8', 20, end));
  const bin = file.subarray(end + 8);
  assert.equal(file.readUInt32LE(end), bin.length);
  assert.ok(Math.abs(json.buffers[0].byteLength - bin.length) < 4);
  const chunks = json.bufferViews.map((view) => {
    const { byteOffset = 0, byteLength, buffer } = view.extensions?.EXT_meshopt_compression ?? view;
    assert.equal(buffer, 0);
    assert.equal(byteOffset % 4, 0);
    assert.ok(byteOffset + byteLength <= bin.length);
    return bin.subarray(byteOffset, byteOffset + byteLength);
  });
  return { json, chunks };
}

test('两档浅滩包可还原原始文件，手机高清保留全部网格、材质和动画，仅缩小大图', async () => {
  const { files, manifest, shore } = await sceneAssets('public/models');
  assert.ok(shore.images['coast_sand_01/coast_sand_01_diff_1k.webp']);
  assert.ok(shore.images['coral_ground_02/coral_ground_02_nor_gl_1k.webp']);
  for (const slice of Object.values(shore.images)) {
    const { width, height } = await sharp(files.get(shore.file).subarray(...slice)).metadata();
    assert.equal(width, 256);
    assert.equal(height, 256);
  }
  assert.ok(manifest.yellowTang[0].high);
  assert.ok(manifest.sign[0].mobile);
  for (const entry of Object.values(manifest).flat()) {
    const original = await readFile('public/models/' + entry.file);
    for (const tier of ['high', 'lite']) {
      if (!entry[tier]) continue;
      const { pack, start, end } = entry[tier];
      const data = files.get('models/' + pack).subarray(start, end);
      assert.deepEqual(data, tier === 'high' ? original : await readFile('public/models/lite/' + entry.file));
    }
    const before = inspect(original);
    const after = entry.mobile ? inspect(files.get('models/' + entry.mobile)) : before;
    const images = new Set(after.json.images.map((image) => image.bufferView));
    for (const key of ['meshes', 'materials', 'accessors', 'animations', 'nodes', 'skins', 'textures']) {
      assert.deepEqual(after.json[key], before.json[key], entry.file);
    }
    for (const [i, data] of after.chunks.entries()) {
      if (images.has(i)) {
        const { width, height } = await sharp(data).metadata();
        assert.ok(Math.max(width, height) <= 1024, entry.file);
      } else {
        assert.deepEqual(data, before.chunks[i], entry.file);
      }
    }
  }
});
