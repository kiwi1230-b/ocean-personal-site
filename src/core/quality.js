// 设备性能分级：决定生物数量、植被密度、分辨率等
// 可用网址参数强制指定：?quality=high | medium | low

const PRESETS = {
  high: { pixelRatio: 2, fish: 700, coral: 1800, grass: 3500, particles: 3000, bubbles: 500, terrain: [160, 560], godrays: 16, rocks: 220, starfish: 160, crabs: 14, shadows: 2048, dof: true, ao: false, bloom: true, chroma: true },
  medium: { pixelRatio: 1.5, fish: 400, coral: 1100, grass: 2000, particles: 1800, bubbles: 300, terrain: [110, 380], godrays: 11, rocks: 140, starfish: 100, crabs: 10, shadows: 1024, dof: false, ao: false, bloom: true, chroma: true },
  low: { pixelRatio: 1.5, fish: 200, coral: 600, grass: 1000, particles: 900, bubbles: 180, terrain: [70, 240], godrays: 7, rocks: 80, starfish: 60, crabs: 6, shadows: 0, dof: false, ao: false, bloom: false, chroma: false },
};

export function detectQuality() {
  const params = new URLSearchParams(location.search);
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 8;

  // 手机和配置较低的电脑用中档（有阴影和泛光，生物数量约为高画质的一半，卡顿时自动降清晰度）；low 档只在网址加 ?quality=low 时使用
  let tier = 'high';
  if (mobile || cores <= 4 || memory <= 4) tier = 'medium';
  const forced = params.get('quality');
  if (forced && PRESETS[forced]) tier = forced;

  const preset = { ...PRESETS[tier] };
  if (params.get('dof') === '0') preset.dof = false; // ?dof=0 关闭景深
  if (params.get('shadows') === '0') preset.shadows = 0; // ?shadows=0 关闭阴影
  // 环境遮蔽默认关闭：它在远处细碎的珊瑚枝上会算出成片黑点，而且几乎让帧率减半；?ao=1 可临时打开对比
  if (params.get('ao')) preset.ao = params.get('ao') === '1';
  if (params.get('bloom') === '0') preset.bloom = false; // ?bloom=0 关闭泛光
  return {
    tier,
    ...preset,
    pixelRatio: Math.min(window.devicePixelRatio || 1, preset.pixelRatio),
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
