// 从同一批已授权的 GLB 生成海景资源。只读 public，开发和正式打包共用，不依赖 models-src。
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { COS, sceneCatalog, SITE, verifiedMirror } from './scene-mirror.mjs';
import { mirrorName } from '../src/core/asset-request.js';

const MOBILE_SIZE = 1024;
const MOBILE_QUALITY = 85;
const SURFACE_SIZE = 256;
const SURFACE_QUALITY = 87;
const SHOAL = new Set(['clownfish', 'yellowTang', 'butterfly', 'chromis', 'grass', 'starfish', 'crab', 'anemone']);
const MODULE = 'virtual:ocean-assets';
const DECODER = new URL('../node_modules/meshoptimizer/', import.meta.url);
const padding = (length) => (4 - length % 4) % 4;

// 大图缩到手机近景所需的尺寸。网格、法线、UV、骨骼、动画的二进制内容逐字节保留。
export async function phoneModel(file) {
  const end = 20 + file.readUInt32LE(12);
  const json = JSON.parse(file.toString('utf8', 20, end));
  const bin = file.subarray(end + 8);
  const changes = [];
  for (const image of json.images || []) {
    const view = json.bufferViews[image.bufferView];
    if (image.mimeType !== 'image/webp' || view?.buffer !== 0) continue;
    const start = view.byteOffset || 0;
    const input = sharp(bin.subarray(start, start + view.byteLength));
    const { width, height } = await input.metadata();
    if (Math.max(width, height) <= MOBILE_SIZE) continue;
    const data = await input.resize(MOBILE_SIZE, MOBILE_SIZE, { fit: 'inside' })
      .webp({ quality: MOBILE_QUALITY }).toBuffer();
    changes.push({ view, start, data });
  }
  if (!changes.length) return file;

  // 仅替换图片所在字节段。每段补齐 4 字节，后面的普通视图和 meshopt 压缩视图一起平移。
  const views = json.bufferViews.flatMap((v) => [v, v.extensions?.EXT_meshopt_compression])
    .filter((v) => v?.buffer === 0);
  const parts = [];
  let cursor = 0, shift = 0;
  for (const { view, start, data } of changes.sort((a, b) => a.start - b.start)) {
    const finish = start + view.byteLength;
    const extra = padding(data.length - view.byteLength);
    parts.push(bin.subarray(cursor, start), data, Buffer.alloc(extra));
    const delta = data.length + extra - view.byteLength;
    for (const v of views) if (v.byteOffset >= finish + shift) v.byteOffset += delta;
    shift += delta;
    cursor = finish;
    view.byteLength = data.length;
  }
  parts.push(bin.subarray(cursor));
  json.buffers[0].byteLength += shift;
  const metadata = Buffer.from(JSON.stringify(json));
  const jsonSize = metadata.length + padding(metadata.length);
  const header = Buffer.from(file.subarray(0, 20));
  const chunk = Buffer.from(file.subarray(end, end + 8));
  header.writeUInt32LE(28 + jsonSize + bin.length + shift, 8);
  header.writeUInt32LE(jsonSize, 12);
  chunk.writeUInt32LE(bin.length + shift, 0);
  return Buffer.concat([header, metadata, Buffer.alloc(jsonSize - metadata.length, 32), chunk, ...parts]);
}

// 起点从水面俯视，先发送真实贴图的远景层。色彩、法线和粗糙度在第一帧就成套可用。
async function surfaceAtlas(directory, files) {
  const images = {}, parts = [];
  let offset = 0;
  for (const dir of await readdir(directory, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const name of (await readdir(join(directory, dir.name))).sort()) {
      if (!/_(diff|arm|nor_gl)_1k\.webp$/.test(name)) continue;
      const data = await sharp(join(directory, dir.name, name)).resize(SURFACE_SIZE)
        .webp({ quality: SURFACE_QUALITY }).toBuffer();
      images[dir.name + '/' + name] = [offset, offset + data.length];
      parts.push(data);
      offset += data.length;
    }
  }
  const data = Buffer.concat(parts);
  const file = 'textures/packed/shore-' + hash(data) + '.bin';
  files.set(file, data);
  return { file, images };
}

const hash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 12);

export async function sceneAssets(root) {
  const files = new Map();
  const shore = await surfaceAtlas(join(root, '..', 'textures'), files);
  const manifest = JSON.parse(await readFile(join(root, 'models.json'), 'utf8'));
  const save = (name, data) => {
    const path = 'models/packed/' + name + '-' + hash(data) + '.bin';
    files.set(path, data);
    return path.slice('models/'.length);
  };
  const packs = { high: [], lite: [] };
  for (const [slot, value] of Object.entries(manifest)) {
    const entries = Array.isArray(value) ? value : [value];
    for (const entry of entries) {
      const file = await readFile(join(root, entry.file));
      const mobile = await phoneModel(file);
      if (mobile !== file) entry.mobile = save(entry.file.slice(0, -4), mobile);
      if (!SHOAL.has(slot)) continue;
      packs.high.push({ entry, data: file });
      packs.lite.push({ entry, data: await readFile(join(root, 'lite', entry.file)) });
    }
  }
  // 浅滩九个小文件共用一次请求，加载器按偏移取出原 GLB。后续站点只取各自的模型。
  for (const [tier, items] of Object.entries(packs)) {
    if (!items.length) continue;
    const pack = save('shoal-' + tier, Buffer.concat(items.map(({ data }) => data)));
    let start = 0;
    for (const { entry, data } of items) {
      entry[tier] = { pack, start, end: start + data.length };
      start += data.length;
    }
  }
  return { manifest, shore, files };
}

export function sceneAssetPlugin(verified = {}) {
  let directory, assets, base, building, mirror = null;
  const get = () => assets ??= sceneAssets(directory);
  return {
    name: 'ocean-assets',
    configResolved(config) {
      directory = join(config.publicDir, 'models');
      base = config.base;
      building = config.command === 'build';
    },
    async transformIndexHtml(html, { bundle }) {
      // 正式站在解析首段 HTML 时就取三维模块，省去等待入口脚本的一次往返。静态阅读不下载。
      if (!bundle || !html.includes('<!-- scene-modules -->')) return;
      // 构建器可能同时生成梦境正文和仅供恢复阅读的同名入口。只抢先取三维入口真正引用的那份。
      const main = Object.values(bundle).find(chunk => chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith('/src/main.js'));
      const modules = main ? [main.fileName, ...main.imports.filter(file => ['three', 'dream-book'].includes(bundle[file]?.name))]
        .map(file => base + file) : [];
      const { shore } = await get();
      const sha = mirror?.files[shore.file];
      const preload = sha ? `
          if (globalThis.crypto?.subtle?.digest && (!location.hash || location.hash === '#/')
              && !oceanParams.has('dream') && !oceanParams.has('view')) {
            try {
              if (!Number(sessionStorage.getItem('ocean-quality-distance'))
                  && !history.state?.['ocean-quality-distance'] && !sessionStorage.getItem('ocean-graphics-start')) {
                const shore = document.createElement('link');
                shore.id = 'ocean-shore';
                shore.rel = 'preload';
                shore.as = 'fetch';
                shore.crossOrigin = 'anonymous';
                shore.referrerPolicy = 'no-referrer';
                shore.href = '${mirror.prefix + mirrorName(shore.file, sha)}';
                document.head.append(shore);
              }
            } catch {}
          }` : '';
      const connect = mirror ? `
        if (location.origin === '${SITE}') {
          const link = document.createElement('link');
          link.rel = 'preconnect';
          link.crossOrigin = '';
          link.href = '${COS}';
          document.head.append(link);${preload}
        }` : '';
      return html.replace('<!-- scene-modules -->', () => `<script>
      const oceanParams = new URLSearchParams(location.search);
      if (!oceanParams.has('read') && !oceanParams.has('story') && !oceanParams.has('diag')) {${connect}
        for (const href of ${JSON.stringify(modules)}) {
          const link = document.createElement('link');
          link.rel = 'modulepreload';
          link.crossOrigin = '';
          link.href = href;
          document.head.append(link);
        }
      }
    </script>`);
    },
    resolveId(id) {
      if (id === MODULE) return '\0' + id;
      if (id === 'virtual:meshopt-js') return fileURLToPath(new URL('meshopt_decoder_reference.js', DECODER));
    },
    async load(id) {
      if (id !== '\0' + MODULE) return;
      const scene = await get();
      if (building && Object.keys(verified).length) {
        mirror = verifiedMirror(await sceneCatalog(join(directory, '..'), scene), verified);
      }
      return 'export const mirror = ' + JSON.stringify(mirror)
        + '; export const shore = ' + JSON.stringify(scene.shore) + '; export default ' + JSON.stringify(scene.manifest);
    },
    configureServer(server) {
      // 预先处理，避免首次在本机打开时才开始转码。
      get().catch((err) => server.config.logger.error(err.message));
      server.middlewares.use(async (req, res, next) => {
        const path = req.url.split('?')[0].match(/\/(?:models|textures)\/packed\/[^/]+$/)?.[0];
        if (!path) return next();
        try {
          const data = (await get()).files.get(path.slice(1));
          if (!data) return next();
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('Content-Length', data.length);
          res.end(data);
        } catch (error) { next(error); }
      });
    },
    async generateBundle() {
      for (const [fileName, source] of (await get()).files) this.emitFile({ type: 'asset', fileName, source });
      this.emitFile({ type: 'asset', fileName: 'models/meshoptimizer-LICENSE.txt', source: await readFile(new URL('LICENSE.md', DECODER)) });
    },
  };
}
