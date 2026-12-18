// 本脚本只生成待上传文件和校验公开下载。上传在控制台进行，不接收任何密钥。
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sceneAssets } from './scene-assets.mjs';
import { checkObject, FOLDER, INDEX, sceneCatalog } from './scene-mirror.mjs';

const BATCH_SIZE = 4;
const [action, target] = process.argv.slice(2);
if (!(action === 'stage' && target) && action !== 'verify') {
  throw new Error('请运行 npm run mirror -- stage <已有的父目录> 或 npm run mirror -- verify');
}
const catalog = await sceneCatalog('public', await sceneAssets('public/models'));
const unique = [...new Map(catalog.map((item) => [item.name, item])).values()];
const size = unique.reduce((sum, item) => sum + item.data.length, 0);
console.log('场景资源 %d 条，去重后 %d 个文件，共 %d 字节', catalog.length, unique.length, size);
if (action === 'stage') {
  // 目录必须是新建的，避免误带上次遗留的其他文件。
  const directory = join(target, FOLDER);
  await mkdir(directory);
  for (const { name, data } of unique) await writeFile(join(directory, name), data, { flag: 'wx' });
  console.log('待上传目录', directory);
} else {
  for (let i = 0; i < unique.length; i += BATCH_SIZE) {
    await Promise.all(unique.slice(i, i + BATCH_SIZE).map(checkObject));
  }
  // 全部验证成功后才替换清单，部分上传或中途断网不会启用未完成的版本。
  const verified = Object.fromEntries(catalog.map(({ path, sha }) => [path, sha]));
  await writeFile(INDEX, JSON.stringify(verified, null, 2) + '\n');
  console.log('正式站跨域读取和 SHA-256 校验通过，已更新广州清单');
}
