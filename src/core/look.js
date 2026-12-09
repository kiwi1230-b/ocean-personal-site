// 「电影感」画面：现在是全程的默认画面。网址加 ?look=classic 可以看回原来的明亮画面（那时下面这些代码不会写进着色器），两个网址可以对比着看。
// 两版画面按镜头高低衔接：在水面附近是原来的明亮画面，往下潜的过程中逐渐变成电影感画面，往回游上去又亮回来（CINE.surface）。
// 每个区域暗的程度不同：浅水区亮一些，越往后越暗，结尾的深海本来就黑、不再额外压暗。
// 做法：镜头压低贴近海底、视野收窄、背景虚化加重；整体压暗偏青，只让航线中间和站点落在阳光里；
//       沙地加颗粒和反光点；光斑换成弯曲的细线、带彩边；站点物件拉近放大当主角；最后给整幅画面加色散、胶片颗粒和更重的暗角。
// 所有可调的数字都在这个文件里。某个区域不想用这套画面：把它从 CINE.zones 里删掉即可。

/** 这次打开网页是否启用电影感画面（默认启用；?look=classic 关闭） */
export const LOOK_ON = new URLSearchParams(location.search).get('look') !== 'classic';

export const CINE = {
  // —— 用这套画面的区域，以及它们的预设要改哪些字段（字段含义见 core/zones.js）——
  // cine 是"电影感程度" 0~1（镜头、景深、光斑、后期）；gloom 是阴影有多暗 0~1（浅水区小一些，保留"由浅入深"的变化）
  zones: {
    sandbar: {
      cine: 1, gloom: 0.82, water: '#0c6079', density: 0.018, sand: '#ead9b8',
      coral: 0.22, rocks: 0.3, grass: 0.8, // 少而精：周围的珊瑚、礁石减少，让站点物件当主角
      fish: { clownfish: 1, yellowTang: 0.3, butterfly: 0.6, chromis: 0.15 },
    },
    meadow: { cine: 1, gloom: 0.86, water: '#0b5d6c', density: 0.019, sand: '#ddd3b0', grass: 1.5, rocks: 0.4 },
    garden: { cine: 1, gloom: 0.9, water: '#09557a', density: 0.019, sand: '#e6d8bd', coral: 1.7 },
    wall: { cine: 1, gloom: 0.95, water: '#07466f', density: 0.02, rocks: 1.2 },
    kelp: { cine: 1, gloom: 1, water: '#06474f', density: 0.021 },
    abyss: { cine: 0.3, gloom: 0.25 }, // 深海本来就黑、发光生物都长得高：水色不改，镜头只压低一点，阴影只压一点
  },

  // —— 水面附近保留原来的明亮画面：下潜进度（0 水面 ~ 1 海底）在这两个数之间时，从明亮画面过渡到电影感画面 ——
  surface: [0.25, 0.9],

  // —— 镜头 ——
  camHeight: 2.6, // 离海底的高度（原来 6.5）
  fov: 46, // 竖直视野角（原来 60）：窄一些，像贴近拍的长焦
  pitch: -0.15, // 额外低头的角度（弧度），让沙地占画面大半（再低，站点上方的标题就出画了）
  focusDolly: 0.15, // 打开内容时镜头朝物件靠近的比例（原来 0.4；这里物件本来就近、就大，再凑那么近会出画）

  // —— 灯光：环境光压低、阳光略收，暗部才沉得下去 ——
  hemi: 0.4, // 环境光乘以多少
  sun: 0.8, // 阳光乘以多少

  // —— 光池：只有航线中间一条蜿蜒的通道和站点周围被阳光照到，其余在阴影里 ——
  lane: [1.2, 7.5], // 通道半宽：这个距离以内全亮 ~ 这个距离以外全暗（中间这段是又宽又软的过渡，边缘才不像一条路）
  spot: [3, 9.5], // 站点周围：这个半径以内全亮 ~ 这个半径以外不再照亮
  laneGaps: 0.7, // 通道沿途时明时暗的程度 0~1：0 是一条连续的光带（像路），越大越断成一片片光
  dapple: 0.9, // 斑驳程度：越大，光里越多暗斑、阴影里越多零星光斑
  shade: [0.05, 0.17, 0.21], // 阴影里剩下多少红 / 绿 / 蓝光（偏青）
  lit: [1.12, 1.0, 0.84], // 阳光里的红 / 绿 / 蓝倍数（偏暖）：暖光配冷影，主体才从背景里跳出来

  // —— 焦散光斑：换成"折射版"（scene/caustics.js 的 causticsWave），线条是弯的、粗细不匀，近看不像地砖 ——
  causticScale: 0.8, // 花纹疏密：越大越细碎
  causticFocus: 5, // 汇聚强度：小于 2 时只有零星的光圈，4 以上亮线才连成网；越大线越密越细
  causticSpread: 0.018, // 彩边宽度
  causticBoost: 0.7, // 亮度倍数
  causticPatch: 0.85, // 光斑时有时无的程度 0~1（近看时让一片片光斑之间留出素净的沙地）

  // —— 沙地颗粒 ——
  sandGrain: 0.42, // 沙粒深浅差异
  sandSpecks: 0.5, // 零星深色砂砾的深浅
  sandSparkle: 1.6, // 反光点亮度

  // —— 站点物件当主角：离停靠位置更近、更靠中间、更大，自己不再发那么亮的光（由阳光照亮它）——
  stationAhead: 9.5, // 物件在停靠位置前方多远（原来 14）
  stationSide: 3, // 横向位置（原来 4.2）
  stationScale: 1.7, // 大小（原来 1.3）
  stationFit: { sign: { ahead: 12, scale: 1.45 }, chest: { ahead: 11.5, scale: 1.35 } }, // 个别物件单独摆：又高又宽的放远一点、小一点，才不会顶出画面
  stationGlow: 0.3, // 自发光降到原来的多少
  stationHalo: 0.15, // 周围那圈光晕降到原来的多少（暗背景下光晕特别显眼，会把物件糊成一团光）

  // —— 景深：对准前方最近的站点物件，其余虚掉 ——
  dofFocus: [6, 15], // 对焦距离的上下限
  dofHigh: 1.6, // 镜头还在高处往下潜时，对焦到"离海底高度 × 这个倍数"的地方（否则整幅画面都是糊的）
  dofRange: 15, // 对焦距离为 12 时，再远多少达到最大模糊（对得越近，景深越浅）
  dofBlur: 11, // 最大模糊半径（原来 6）
  dofTaps: 24, // 模糊采样数（原来 16；模糊半径大了要多采几次才不出现斑点）

  // —— 整幅画面的后期 ——
  saturation: 0.96, // 饱和度（原来 0.86）
  contrast: 1.16, // 对比度（原来 1.1）
  vignette: 0.55, // 暗角（原来 0.28）
  chroma: 0.0035, // 色散：画面边缘红蓝错开的幅度（占画面宽度的比例）
  grain: 0.055, // 胶片颗粒强度
};

/** 某个区域在试验画面下要改写的预设字段（没开试验时什么都不改） */
export function zoneLook(id) {
  return (LOOK_ON && CINE.zones[id]) || {};
}

/** 景深对准多远：前方最近的站点物件（spotDistance）；镜头还在高处往下潜时（height 为离海底的高度）改为对准海底 */
export function lookFocus(spotDistance, height) {
  return Math.max(Math.min(spotDistance, CINE.dofFocus[1]), CINE.dofFocus[0], height * CINE.dofHigh);
}

const f = (v) => v.toFixed(3);

// 以下是只在试验画面打开时才写进着色器的代码（关闭时为空字符串，原来的着色器保持原样）

// 光池：返回这个位置剩下多少光（阳光里是 1，阴影里是偏青的暗色）。需要着色器里已有 uTime 和 vnoise
export const POOL_GLSL = !LOOK_ON ? '' : /* glsl */ `
uniform float uCine; // 电影感程度 0~1（镜头所在区域决定）
uniform float uGloom; // 阴影有多暗 0~1（各区域不同）
uniform vec4 uSpot;  // 前方最近的站点：xyz 位置，w 亮起程度
vec3 cinePool(vec3 wp) {
  float cx = sin(wp.z * 0.085) * 2.0 + sin(wp.z * 0.033 + 1.7) * 1.4; // 通道中线左右蜿蜒
  float lane = 1.0 - smoothstep(${f(CINE.lane[0])}, ${f(CINE.lane[1])}, abs(wp.x - cx));
  lane *= 1.0 - ${f(CINE.laneGaps)} * smoothstep(0.35, 0.7, vnoise(vec3(wp.z * 0.055, 3.7, 1.3))); // 沿途时明时暗
  float spot = (1.0 - smoothstep(${f(CINE.spot[0])}, ${f(CINE.spot[1])}, distance(wp.xz, uSpot.xz))) * uSpot.w;
  // 缓慢流动的大小两层斑块：像水面波浪和云影在海底投下的明暗
  float n = vnoise(vec3(wp.xz * 0.12, uTime * 0.04)) * 0.6 + vnoise(vec3(wp.xz * 0.35 + 5.0, uTime * 0.07)) * 0.4;
  float lit = smoothstep(0.22, 0.72, max(lane, spot) * 0.9 + (n - 0.5) * ${f(CINE.dapple)});
  return mix(vec3(${CINE.shade.map(f).join(', ')}), vec3(${CINE.lit.map(f).join(', ')}), lit);
}`;

// 在色调映射之前把光池乘到颜色上（接在 <opaque_fragment> 之后）。amount：阴影对这个材质的影响 0~1
export const poolApplyGlsl = (amount) => (!LOOK_ON ? '' : /* glsl */ `
gl_FragColor.rgb *= mix(vec3(1.0), cinePool(vCWorldPos), uCine * uGloom * ${f(amount)});`);

// 焦散：按电影感程度从原来的网格版光斑过渡到折射版。c 是最终的光斑颜色，scaleBase 是原来的网格密度
export const causticLookGlsl = (scaleBase) => (!LOOK_ON
  ? `vec3 c = causticsRGB(vCWorldPos.xz * ${f(scaleBase)}, uTime * 0.6);`
  : /* glsl */ `vec3 c = vec3(0.0);
  if (uCine < 0.999) c = causticsRGB(vCWorldPos.xz * ${f(scaleBase)}, uTime * 0.6);
  if (uCine > 0.001) {
    vec3 fine = causticsWave(vCWorldPos.xz * ${f(CINE.causticScale)}, uTime * 0.6, ${f(CINE.causticFocus)}, ${f(CINE.causticSpread)}) * ${f(CINE.causticBoost)};
    // 中等大小的明暗斑块：一片有光斑、一片没有
    fine *= mix(1.0, 2.0 * smoothstep(0.3, 0.7, vnoise(vec3(vCWorldPos.xz * 0.3 + 11.0, uTime * 0.08))), ${f(CINE.causticPatch)});
    c = mix(c, fine, uCine);
  }`);

// 沙粒：近处能看清深浅不同的沙粒、零星深色砂砾和随视角闪动的反光点；比一个像素还小时自动淡掉，远处不闪烁
// 用在沙床的 fragmentColor 里：wp 是世界坐标，改写 diffuseColor
export const SAND_GRAIN_GLSL = !LOOK_ON ? '' : /* glsl */ `
if (uCine > 0.001) {
  vec2 gp = wp.xz * 42.0; // 每个世界单位约 42 粒
  float aa = 1.0 - smoothstep(0.3, 1.0, length(fwidth(gp))); // 沙粒小于一个像素时淡出
  if (aa > 0.0) {
    float grain = vnoise(vec3(gp, 1.0)) + 0.6 * vnoise(vec3(gp * 2.7, 4.0)) - 0.8;
    vec2 cell = floor(gp * 0.5);
    vec3 h = vec3(nHash(vec3(cell, 2.0)), nHash(vec3(cell, 5.0)), nHash(vec3(cell, 9.0)));
    float dot_ = 1.0 - smoothstep(0.1, 0.26, length(fract(gp * 0.5) - (0.25 + 0.5 * h.xy))); // 每格一个随机位置的小圆点
    float speck = step(0.9, h.z) * dot_; // 一成的格子里是深色砂砾
    // 反光点：极少数格子，随视线方向明灭（镜头一动就闪）
    vec3 vdir = normalize(cameraPosition - wp);
    float glint = step(h.z, 0.035) * dot_ * pow(max(0.0, sin(dot(vdir.xz, vec2(41.0, 57.0)) + h.x * 31.0)), 5.0);
    float k = uCine * aa;
    diffuseColor.rgb *= 1.0 + k * (grain * ${f(CINE.sandGrain)} - speck * ${f(CINE.sandSpecks)});
    diffuseColor.rgb += k * glint * ${f(CINE.sandSparkle)};
  }
}`;
