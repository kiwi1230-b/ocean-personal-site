// 设备性能分级：决定生物数量、植被密度、分辨率等
// 可用网址参数强制指定：?quality=high | medium | low

const PRESETS = {
  high: { pixelRatio: 2, fish: 1400, coral: 900, grass: 3500, particles: 3000, bubbles: 500, terrain: [160, 560], godrays: 16, rocks: 220, starfish: 160, crabs: 14, shadows: 2048, dof: true, ao: false, bloom: true, chroma: true },
  medium: { pixelRatio: 1.5, fish: 800, coral: 550, grass: 2000, particles: 1800, bubbles: 300, terrain: [110, 380], godrays: 11, rocks: 140, starfish: 100, crabs: 10, shadows: 1024, dof: false, ao: false, bloom: true, chroma: true },
  low: { pixelRatio: 1.5, fish: 400, coral: 300, grass: 1000, particles: 900, bubbles: 180, terrain: [70, 240], godrays: 7, rocks: 80, starfish: 60, crabs: 6, shadows: 0, dof: false, ao: false, bloom: false, chroma: false },
};

const PIXELS = { high: 3700000, medium: 2000000, low: 1200000 };
const SOFTWARE = /SwiftShader|llvmpipe|Microsoft Basic Render|softpipe|software rasterizer/i;
const PHONE_GPU = /Adreno|Mali|PowerVR|Xclipse|Apple A\d+/i;
const INTEGRATED = /Intel.*(?:UHD|Iris|HD Graphics|Arc(?:\(TM\))?\s*(?:Graphics|\d{3}[VT]))|Intel(?:\(R\))? Graphics|Radeon(?:\(TM\))?\s*(?:Graphics|\d{3}M\b|Vega)|Vega \d\b|Apple (?:M\d+|GPU)/i;

function readRenderer() {
  let gl;
  try {
    gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
  } catch {
    return ''; // 隐私保护模式可能隐藏显卡型号
  } finally {
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

export function chooseTier(gpu, mobile, cores, memory) {
  if (mobile || SOFTWARE.test(gpu) || PHONE_GPU.test(gpu)) return 'low';
  if (INTEGRATED.test(gpu) || cores <= 4 || memory <= 4) return 'medium';
  return 'high';
}

export function pixelLimit(tier, w = innerWidth, h = innerHeight, dpr = devicePixelRatio) {
  return Math.min(dpr || 1, PRESETS[tier].pixelRatio, Math.sqrt(PIXELS[tier] / Math.max(1, w * h)));
}

export function detectQuality() {
  const params = new URLSearchParams(location.search);
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
    || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
    || matchMedia('(pointer: coarse) and (hover: none)').matches;
  const forced = params.get('quality');
  const tier = Object.hasOwn(PRESETS, forced) ? forced
    : chooseTier(mobile ? '' : readRenderer(), mobile, navigator.hardwareConcurrency, navigator.deviceMemory);

  const preset = { ...PRESETS[tier] };
  if (params.get('dof') === '0') preset.dof = false; // ?dof=0 关闭景深
  if (params.get('shadows') === '0') preset.shadows = 0; // ?shadows=0 关闭阴影
  // 环境遮蔽默认关闭：它在远处细碎的珊瑚枝上会算出成片黑点，而且几乎让帧率减半；?ao=1 可临时打开对比
  if (params.get('ao')) preset.ao = params.get('ao') === '1';
  if (params.get('bloom') === '0') preset.bloom = false; // ?bloom=0 关闭泛光
  return {
    tier,
    ...preset,
    pixelRatio: pixelLimit(tier),
    mobile,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    debug: params.has('debug'),
  };
}

// 运行时监测帧率，持续偏低就降低分辨率（手机上卡顿时会自动从 1.5 倍降下来）
export function createFpsGuard(renderer, quality) {
  let frames = 0;
  let elapsed = 0;
  let checks = 0;
  return {
    fps: 60,
    update(dt) {
      frames++;
      elapsed += dt;
      if (elapsed < 2) return;
      this.fps = frames / elapsed;
      frames = 0;
      elapsed = 0;
      checks++;
      if (checks > 1 && this.fps < 38 && renderer.getPixelRatio() > 0.75) {
        renderer.setPixelRatio(Math.max(0.75, renderer.getPixelRatio() - 0.25));
        quality.pixelRatio = renderer.getPixelRatio();
      }
    },
  };
}
