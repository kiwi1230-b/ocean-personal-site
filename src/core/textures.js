// PBR 贴图加载（WebP，由 npm run textures 从 textures-src/ 生成）：public/textures/<id>/ 下的 diff（颜色）、nor_gl（凹凸）、arm（环境遮蔽/粗糙度/金属度）
// 来源与协议登记在 public/textures/CREDITS.md
import * as THREE from 'three';
import { fetchAsset, retryAsset } from './asset-request.js';

const loader = new THREE.ImageLoader();
const cache = new Map();
const assets = new Map();
const SURFACE_END = 12; // 开场在远处俯视沙洲，从深处恢复或直接进站则使用原图

// 仅手机高清画布中断后检查。法线图的蓝色通道不受深海光照影响，采到全黑说明上传异常。
export function surfaceReadable(renderer, normalMap) {
  if (!normalMap?.image) return true; // 首次下载还没结束，继续由进场队列接管。
  const sample = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const rect = new THREE.Box2(new THREE.Vector2(), new THREE.Vector2(1, 1));
  const pixel = new Uint8Array(4);
  try {
    normalMap.needsUpdate = true;
    renderer.initTexture(normalMap);
    renderer.initRenderTarget(sample);
    renderer.copyTextureToTexture(normalMap, sample.texture, rect);
    renderer.readRenderTargetPixels(sample, 0, 0, 1, 1, pixel);
    return !!(pixel[0] || pixel[1] || pixel[2]);
  } finally { sample.dispose(); }
}

function load(path, srgb) {
  const tex = new THREE.Texture();
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  assets.set(tex, { path, copies: [tex] });
  return tex;
}

async function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const image = await loader.loadAsync(url);
    await image.decode?.();
    return image;
  } finally { URL.revokeObjectURL(url); }
}

export function decodeSurface(bytes, nativeImages) {
  const blob = new Blob([bytes], { type: 'image/webp' });
  if (typeof createImageBitmap !== 'function') return loadImage(blob);
  // 原图由 WebGL 上传时翻转，位图则必须在解码时翻转。两条路径共用已下载的字节。
  const bitmap = async () => createImageBitmap(blob, {
    imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none',
  });
  return nativeImages ? loadImage(blob).catch(bitmap) : bitmap().catch(() => loadImage(blob));
}

function install(asset, image) {
  // WebGL 已分配的纹理不能原地改尺寸。换 Source 时所有平铺副本共享新的显存和像素。
  const source = new THREE.TextureSource(image);
  for (const texture of asset.copies) {
    if (texture.image) texture.dispose();
    texture.source = source;
    texture.needsUpdate = true;
  }
}

export function surfaceTextures(pack, distance, { nativeImages } = {}) {
  const root = import.meta.env.BASE_URL;
  let bundle;
  const details = [];
  const original = (asset) => retryAsset(async (retry) => {
    const bytes = await fetchAsset(root + 'textures/' + asset.path, retry);
    install(asset, await decodeSurface(bytes, nativeImages));
  });
  async function overview(asset, slice) {
    bundle ??= fetchAsset(root + pack.file);
    install(asset, await decodeSurface((await bundle).slice(...slice), nativeImages));
  }
  const first = Array.from(assets.values(), async (asset) => {
    const slice = pack.images[asset.path];
    if (!slice) return original(asset);
    if (distance > SURFACE_END) {
      // 在深处切换画质或打开直达链接，单张原图重试失败也能用远景层保住亮度。
      return original(asset).catch(() => overview(asset, slice));
    }
    try {
      await overview(asset, slice);
      details.push(asset);
    } catch {
      await original(asset); // 远景合包不可用时，回退到独立原图
    }
  });
  // 近景图陆续到达，先到先换。即使连接中断，也有完整的真实地表贴图。
  async function refine() {
    while (details.length) {
      const asset = details.shift();
      try {
        await original(asset);
        await new Promise(requestAnimationFrame);
      } catch (error) {
        console.warn('暂用远景贴图', asset.path, error);
      }
    }
  }
  // 近景贴图一次传一张，先细化占画面较大的沙地，给前方模型留出带宽。
  return {
    first,
    release() {
      // 远景原图可能在中断后才换成近景。先解除旧上下文对所有平铺副本的监听。
      for (const asset of assets.values()) for (const texture of asset.copies) texture.dispose();
    },
    finish() {
      details.sort((a, b) => a.path.localeCompare(b.path));
      return refine();
    },
  };
}

/** 返回一组可直接放进 MeshStandardMaterial 的贴图参数（同一 id 只加载一次） */
export function pbrSet(id) {
  if (!cache.has(id)) {
    const base = `${id}/${id}`;
    const arm = load(`${base}_arm_1k.webp`, false);
    cache.set(id, {
      map: load(`${base}_diff_1k.webp`, true),
      normalMap: load(`${base}_nor_gl_1k.webp`, false),
      roughnessMap: arm, // G 通道 = 粗糙度
      aoMap: arm, // R 通道 = 环境遮蔽
    });
  }
  return cache.get(id);
}

/** 把一组贴图应用到材质上，并设置平铺次数 */
export function applyPbr(material, id, repeatX, repeatY = repeatX, normalStrength = 1) {
  const set = pbrSet(id);
  // 同一组贴图被多个材质共用时平铺次数可能不同，所以克隆一份
  for (const [key, tex] of Object.entries(set)) {
    const t = tex.clone();
    assets.get(tex).copies.push(t);
    t.repeat.set(repeatX, repeatY);
    material[key] = t;
  }
  material.normalScale = new THREE.Vector2(normalStrength, normalStrength);
  material.roughness = 1;
  material.metalness = 0;
  material.needsUpdate = true;
  return material;
}
