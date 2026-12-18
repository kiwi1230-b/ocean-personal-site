// 设备性能分级：决定生物数量、植被密度、分辨率等
// 可用网址参数强制指定：?quality=high | medium | low
import { lensStrength } from './lens.js';
import { safeProfile } from './graphics-safety.js';

const PRESETS = {
  high: { pixelRatio: 2, fish: 1400, coral: 900, grass: 3500, particles: 3000, bubbles: 500, terrain: [160, 560], godrays: 16, rocks: 220, starfish: 160, crabs: 14, shadows: 2048, dof: true, ao: false, bloom: true, chroma: true },
  medium: { pixelRatio: 1.5, fish: 800, coral: 550, grass: 2000, particles: 1800, bubbles: 300, terrain: [110, 380], godrays: 11, rocks: 140, starfish: 100, crabs: 10, shadows: 1024, dof: false, ao: false, bloom: true, chroma: true },
  low: { pixelRatio: 1.5, fish: 400, coral: 300, grass: 1000, particles: 900, bubbles: 180, terrain: [70, 240], godrays: 7, rocks: 80, starfish: 60, crabs: 6, shadows: 0, dof: false, ao: false, bloom: false, chroma: false },
};

const PIXELS = { high: 3700000, medium: 2000000, low: 1200000 };
// 手机保留高清场景和光照。限制大屏的绘制缓冲与投影贴图，避免按整块高密度屏幕分配显存。
const PHONE_PIXELS = 1350000;
const PHONE_SHADOWS = 1536;
const PHONE_DOF_TAPS = 16;
export const QUALITY_KEY = 'ocean-quality';
const SOFTWARE = /SwiftShader|llvmpipe|Microsoft Basic Render|softpipe|software rasterizer/i;
const PHONE_GPU = /Adreno|Mali|PowerVR|Xclipse|Apple A\d+/i;
const INTEGRATED = /Intel.*(?:UHD|Iris|HD Graphics|Arc(?:\(TM\))?\s*(?:Graphics|\d{3}[VT]))|Intel(?:\(R\))? Graphics|Radeon(?:\(TM\))?\s*(?:Graphics|\d{3}M\b|Vega)|Vega \d\b|Apple (?:M\d+|GPU)/i;

// 自动选档在正式画布上读取显卡，避免刚唤起独显就销毁上下文、紧接着再建一次。
let rendererName, detectedCanvas;
function readRenderer() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance', antialias: false });
    if (gl) detectedCanvas = canvas;
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
  } catch {
    return ''; // 隐私保护模式可能隐藏显卡型号
  }
}

export function rendererOptions(quality) {
  const antialias = quality.msaa !== false && !(quality.dof || quality.ao || quality.bloom);
  // 直出画质需要画布自身支持抗锯齿。显式选档或手机未提前创建画布，交给 Three 初始化。
  const canvas = antialias ? undefined : detectedCanvas;
  detectedCanvas = undefined;
  return { canvas, antialias, powerPreference: 'high-performance' };
}

export function chooseTier(gpu, mobile, cores, memory) {
  if (SOFTWARE.test(gpu)) return 'low';
  if (mobile) return 'low';
  if (PHONE_GPU.test(gpu)) return 'low';
  if (INTEGRATED.test(gpu) || cores <= 4 || memory <= 4) return 'medium';
  return 'high';
}

export function pixelLimit(tier, w = innerWidth, h = innerHeight, dpr = devicePixelRatio, mobile = false) {
  const budget = mobile ? Math.min(PHONE_PIXELS, PIXELS[tier]) : PIXELS[tier];
  return Math.min(dpr || 1, PRESETS[tier].pixelRatio, Math.sqrt(budget / Math.max(1, w * h)));
}

export function isMobileDevice() {
  return /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
    || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
    || matchMedia('(pointer: coarse) and (hover: none)').matches;
}

// 预取资源和真正建场景共用同一份决定，测试选档不会写回访客的画质偏好。
export let launchQuality;
export function prepareQuality(params, plan) {
  launchQuality = detectQuality(params, plan);
  return launchQuality;
}

export function qualityChoice(params) {
  let saved;
  try { saved = localStorage.getItem(QUALITY_KEY); } catch { /* 隐私模式下仍可自动选档 */ }
  const value = params.get('quality');
  const forced = Object.hasOwn(PRESETS, value);
  return { forced, preference: forced ? value : ['high', 'low'].includes(saved) ? saved : 'auto' };
}

export function detectQuality(params = new URLSearchParams(location.search), plan = qualityChoice(params), gpu) {
  const mobile = isMobileDevice();
  const { preference } = plan;
  const requested = preference === 'auto'
    ? chooseTier(mobile ? '' : (gpu ?? (rendererName ??= readRenderer())), mobile, navigator.hardwareConcurrency, navigator.deviceMemory)
    : preference;

  const profile = safeProfile(requested, plan);
  const { tier, off } = profile;
  const preset = { ...PRESETS[tier] };
  if (mobile && tier === 'high') {
    preset.shadows = PHONE_SHADOWS;
    preset.dofTaps = PHONE_DOF_TAPS;
    // 高清贴图与光影缓冲同时占用内存。让浏览器管理原图解码，画布重建时不复用旧位图。
    preset.nativeImages = true;
  }
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (params.get('dof') === '0') preset.dof = false; // ?dof=0 关闭景深
  if (params.get('shadows') === '0') preset.shadows = 0; // ?shadows=0 关闭阴影
  // 环境遮蔽默认关闭：它在远处细碎的珊瑚枝上会算出成片黑点，而且几乎让帧率减半；?ao=1 可临时打开对比
  if (params.get('ao')) preset.ao = params.get('ao') === '1';
  if (params.get('bloom') === '0') preset.bloom = false; // ?bloom=0 关闭泛光
  if (profile.level === 1) preset.dof = preset.bloom = false;
  for (const effect of off) preset[effect] = effect === 'shadows' ? 0 : false;
  return {
    ...profile,
    preference,
    ...preset,
    pixelRatio: pixelLimit(tier, innerWidth, innerHeight, devicePixelRatio, mobile),
    mobile,
    reducedMotion,
    lens: lensStrength(mobile, reducedMotion),
    lensDust: params.get('dust') !== '0',
    debug: params.has('debug'),
  };
}

// 用真实帧间隔评估负载，独立于动画的 dt 上限。切换时不重建场景。
const WINDOW_MS = 2000;
const START_MS = 3000;
const RECOVER_MS = 10000;
const FPS = { desktop: [38, 48], mobile: [24, 28] };
const CAP_TOLERANCE_MS = 2;
const CAP_SHARE = 0.8;
const REDUCED_DENSITY = 0.6;
const PIXEL_STEP = 0.25;
// 自动档电脑刚入水时，连续多帧低于 20 fps 才临时收缩绘制缓冲。一次编译卡顿不算。
const PRESSURE_MS = 1400;
const PRESSURE_FRAMES = 8;
const PRESSURE_FRAME_MS = 50;
const PRESSURE_SCALE = 0.8;
const PRESSURE_SHARE = 0.75;

export function createFpsGuard(quality) {
  // 手机高清先小幅收缩画布、减少密度，尽量保留水下光影。恢复时反序开启。
  const phone = quality.mobile && quality.tier === 'high';
  const automatic = !quality.mobile && quality.preference === 'auto' && quality.tier !== 'low';
  const order = phone ? ['density', 'dof', 'shadows', 'bloom'] : ['dof', 'bloom', 'shadows', 'density'];
  const effects = order.filter((key) => key === 'density' || quality[key]);
  const [slow, fast] = quality.mobile ? FPS.mobile : FPS.desktop;
  let ceiling = quality.pixelRatio;
  let level = 0, healthy = 0, resume = 0, previous = null;
  let frames = 0, elapsed = 0, capped = 0;
  let started = false;
  let effectLevel = 0;
  let reduced = false, sampleStart = null, lastFrame = null, count = 0, slowFrames = 0;

  function apply() {
    // 常规调节保留屏幕像素上限。只有自动档持续过载时才额外缩小画布，保留光影和模型。
    const steps = Math.ceil(Math.max(0, ceiling - 1) / PIXEL_STEP);
    level = Math.min(level, effects.length + steps);
    const first = phone && steps ? 1 : 0;
    effectLevel = Math.max(0, level - first);
    const pixels = Math.max(Math.min(first, level), level - effects.length);
    quality.pixelRatio = Math.max(Math.min(1, ceiling), ceiling - pixels * PIXEL_STEP);
    if (reduced) quality.pixelRatio = Math.min(quality.pixelRatio, ceiling * PRESSURE_SCALE);
    quality.density = effectLevel > effects.indexOf('density') ? REDUCED_DENSITY : 1;
  }
  apply();

  function watchPressure(now) {
    if (!automatic || reduced || level) return;
    if (lastFrame === null || now - lastFrame > PRESSURE_MS) {
      sampleStart = now;
      count = slowFrames = 0;
    } else {
      count++;
      if (now - lastFrame >= PRESSURE_FRAME_MS) slowFrames++;
    }
    lastFrame = now;
    if (now - sampleStart < PRESSURE_MS || count < PRESSURE_FRAMES) return;
    if (slowFrames >= count * PRESSURE_SHARE) {
      reduced = true;
      healthy = frames = elapsed = capped = 0;
      previous = null;
      apply();
    }
    lastFrame = null;
  }

  function settle(now, ms = WINDOW_MS) {
    resume = Math.max(resume, now + ms);
    previous = null;
    healthy = frames = elapsed = capped = 0;
  }

  return {
    fps: 0,
    settle,
    enabled(key) { return !!quality[key] && effects.indexOf(key) >= effectLevel; },
    setLimit(value) { ceiling = value; apply(); },
    pause(now = performance.now(), ms = WINDOW_MS) {
      lastFrame = null;
      settle(now, ms);
    },
    update(now) {
      if (!started) { started = true; this.pause(now, START_MS); }
      watchPressure(now);
      if (now < resume) return;
      const interval = previous === null ? 0 : now - previous;
      previous = now;
      if (interval <= 0) return;
      elapsed += interval;
      frames++;
      if (Math.abs(interval - 1000 / 30) <= CAP_TOLERANCE_MS) capped++;
      if (elapsed < WINDOW_MS) return;

      this.fps = frames * 1000 / elapsed;
      const limited = capped / frames >= CAP_SHARE && this.fps >= FPS.mobile[0];
      healthy = this.fps >= fast ? healthy + elapsed : 0;
      if (this.fps < slow && !limited) {
        level++;
        apply();
      } else if (healthy >= RECOVER_MS && (level || reduced)) {
        if (level) level--;
        else reduced = false;
        lastFrame = null;
        healthy = 0;
        apply();
      }
      frames = elapsed = capped = 0;
    },
  };
}
