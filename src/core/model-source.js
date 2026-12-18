// 高清与流畅共用源文件清单。浅水区的小模型合并请求，解码和贴图上传仍按种类分帧。
import { TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { fetchAsset, modelResource, retryAsset } from './asset-request.js';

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

export function createModelSource(quality) {
  const base = import.meta.env.BASE_URL + 'models/';
  const packs = new Map();
  const parsers = createParsers();
  let preferHtml = quality.nativeImages;

  async function bytesFor(entry, retry) {
    // 合包、手机或流畅版不可用时，独立请求原件。
    if (retry) return fetchAsset(base + entry.file, true);
    const { path, slice } = modelResource(entry, quality);
    if (!slice) return fetchAsset(base + path);
    if (!packs.has(path)) packs.set(path, fetchAsset(base + path));
    return (await packs.get(path)).slice(slice.start, slice.end);
  }

  return (entry) => retryAsset(async (retry) => {
    const [{ normal, html }, bytes] = await Promise.all([parsers, bytesFor(entry, retry)]);
    const useHtml = preferHtml;
    try { return await parse(useHtml ? html : normal, bytes); } catch (error) {
      if (typeof createImageBitmap !== 'function') throw error;
      // 同一份数据改走另一条解码路径。单张原图失败不改变手机后续模型的首选方式。
      const gltf = await parse(useHtml ? normal : html, bytes);
      if (!quality.nativeImages) preferHtml = true;
      return gltf;
    }
  });
}
