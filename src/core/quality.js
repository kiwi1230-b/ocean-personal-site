// 设备性能分级：决定生物数量、植被密度、分辨率等
// 可用网址参数强制指定：?quality=high | medium | low

const PRESETS = {
  high: { pixelRatio: 2, fish: 420, coral: 900, grass: 9000, particles: 2500, bubbles: 400, terrain: [140, 480], godrays: 10, rocks: 160 },
  medium: { pixelRatio: 1.5, fish: 240, coral: 550, grass: 5000, particles: 1500, bubbles: 250, terrain: [100, 320], godrays: 7, rocks: 100 },
  low: { pixelRatio: 1, fish: 120, coral: 300, grass: 2500, particles: 800, bubbles: 150, terrain: [70, 220], godrays: 5, rocks: 60 },
};

export function detectQuality() {
  const params = new URLSearchParams(location.search);
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 8;

  let tier = 'high';
  if (mobile || cores <= 4 || memory <= 4) tier = 'medium';
  if (mobile && cores <= 4) tier = 'low';
  const forced = params.get('quality');
  if (forced && PRESETS[forced]) tier = forced;

  const preset = PRESETS[tier];
  return {
    tier,
    ...preset,
    pixelRatio: Math.min(window.devicePixelRatio || 1, preset.pixelRatio),
    mobile,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    debug: params.has('debug'),
  };
}

// 运行时监测帧率，持续偏低就降低分辨率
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
