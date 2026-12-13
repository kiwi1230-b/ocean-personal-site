// PBR 贴图加载（WebP，由 npm run textures 从 textures-src/ 生成）：public/textures/<id>/ 下的 diff（颜色）、nor_gl（凹凸）、arm（环境遮蔽/粗糙度/金属度）
// 来源与协议登记在 public/textures/CREDITS.md
import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const cache = new Map();

function load(url, srgb) {
  const tex = loader.load(url);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 返回一组可直接放进 MeshStandardMaterial 的贴图参数（同一 id 只加载一次） */
export function pbrSet(id) {
  if (!cache.has(id)) {
    const base = `${import.meta.env.BASE_URL}textures/${id}/${id}`; // BASE_URL 以 / 结尾，部署在子路径时也对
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
    t.repeat.set(repeatX, repeatY);
    material[key] = t;
  }
  material.normalScale = new THREE.Vector2(normalStrength, normalStrength);
  material.roughness = 1;
  material.metalness = 0;
  material.needsUpdate = true;
  return material;
}
