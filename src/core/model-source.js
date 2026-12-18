// 高清与流畅共用源文件清单。浅水区的小模型合并请求，解码和贴图上传仍按种类分帧。
import { TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { fetchAsset, retryAsset } from './asset-request.js';

// 个别内置浏览器限制了 WebAssembly。只在无法初始化时下载同一库的 JS 解码器。
const native = MeshoptDecoder.supported && MeshoptDecoder.ready.then(() => MeshoptDecoder, () => null);

async function createParsers() {
  const decoder = await native || (await import('virtual:meshopt-js')).MeshoptDecoder;
  const normal = new GLTFLoader().setMeshoptDecoder(decoder);
  const html = new GLTFLoader().setMeshoptDecoder(decoder);
  html.register((parser) => {
    parser.textureLoader = new TextureLoader(parser.options.manager);
    return { name: 'ocean-image' };
  });
  return { normal, html };
}

async function parse(loader, bytes) {
  const gltf = await loader.parseAsync(bytes, '');
  // GLTFLoader 遇到图片解码失败时仍可能返回一个没有纹理的网格。
  const textures = await gltf.parser.getDependencies('texture');
  if (textures.some((texture) => !texture?.image)) throw new Error('模型贴图未能解码');
  return gltf;
}

export function createModelSource({ tier, mobile }) {
  const base = import.meta.env.BASE_URL + 'models/';
  const packs = new Map();
  const parsers = createParsers();
  const high = tier === 'high';
  let preferHtml = false;

  async function bytesFor(entry, retry) {
    const slice = entry[high ? 'high' : 'lite'];
    if (slice && !retry) {
      const { pack, start, end } = slice;
      if (!packs.has(pack)) packs.set(pack, fetchAsset(base + pack));
      return (await packs.get(pack)).slice(start, end);
    }
    // 合包不可用时独立请求原件。流畅版缺文件时沿用原版，保留真实模型。
    if (!retry && !high) return fetchAsset(base + 'lite/' + entry.file);
    if (!retry && mobile && entry.mobile) return fetchAsset(base + entry.mobile);
    return fetchAsset(base + entry.file, retry);
  }

  return (entry) => retryAsset(async (retry) => {
    const [{ normal, html }, bytes] = await Promise.all([parsers, bytesFor(entry, retry)]);
    if (preferHtml) return parse(html, bytes);
    try { return await parse(normal, bytes); } catch (error) {
      if (typeof createImageBitmap !== 'function') throw error;
      // 同一份数据改走 Image。确认能成功才记住，避免每个模型都要解码两次。
      const gltf = await parse(html, bytes);
      preferHtml = true;
      return gltf;
    }
  });
}
