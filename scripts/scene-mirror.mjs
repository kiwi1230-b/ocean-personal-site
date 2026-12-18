// 仅处理场景清单实际引用的二进制文件，不扫描或发布整站。
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { mirrorName } from '../src/core/asset-request.js';

export const SITE = 'https://kequankiwi.com';
export const COS = 'https://kiwi-web-1465071340.cos.ap-guangzhou.myqcloud.com';
export const FOLDER = 'ocean-v1';
export const INDEX = new URL('./scene-mirror.json', import.meta.url);
const digest = (data) => createHash('sha256').update(data).digest('hex');

export async function sceneCatalog(root, { manifest, shore, files }) {
  const paths = new Set(files.keys());
  for (const { file } of Object.values(manifest).flat()) {
    paths.add('models/' + file);
    paths.add('models/lite/' + file);
  }
  for (const name of Object.keys(shore.images)) paths.add('textures/' + name);
  return Promise.all([...paths].sort().map(async (path) => {
    if (!/^(?:models\/(?:lite\/)?[\w-]+\.glb|textures\/[\w-]+\/[\w-]+\.webp|(?:models|textures)\/packed\/[\w-]+\.bin)$/.test(path)) {
      throw new Error('非场景资源 ' + path);
    }
    const data = files.get(path) ?? await readFile(join(root, path));
    const sha = digest(data);
    const name = mirrorName(path, sha);
    return { path, name, sha, data };
  }));
}

// 仅把已从广州公开地址校验过、且与本次构建内容相同的文件交给浏览器。
export function verifiedMirror(catalog, verified) {
  const files = {};
  for (const { path, sha } of catalog) {
    if (verified[path] === sha) files[path] = sha;
  }
  return Object.keys(files).length ? { site: SITE, prefix: COS + '/' + FOLDER + '/', files } : null;
}

export async function checkObject({ name, sha, path }) {
  const response = await fetch(COS + '/' + FOLDER + '/' + name, {
    headers: { Origin: SITE }, signal: AbortSignal.timeout(30000), redirect: 'error',
  });
  if (response.status !== 200) throw new Error(path + ' 返回 ' + response.status);
  const origin = response.headers.get('access-control-allow-origin');
  if (origin !== SITE && origin !== '*') throw new Error(path + ' 不允许正式站跨域读取');
  if (digest(new Uint8Array(await response.arrayBuffer())) !== sha) throw new Error(path + ' 内容校验失败');
}
