// 此模块只由 ?diag 动态载入。读硬件信息使用独立的 1×1 画布，不创建 Three 场景。
import { chooseTier, isMobileDevice, pixelLimit } from '../core/quality.js';
import { BUILD, readTrace, startup } from '../core/startup-trace.js';
import { EFFECTS, safetyPlan, safeProfile } from '../core/graphics-safety.js';

const UNKNOWN = '未提供';
const LEVEL_NAMES = ['完整高清', '高清（关景深、泛光）', '中档', '流畅', '静态版'];
const STATUS = {
  starting: '启动中，尚未确认稳定', hidden: '启动途中切到后台', failed: '启动途中画布中断', ok: '正常', static: '静态保护',
};
const SOURCE = { manual: '手动', url: '链接指定', auto: '自动', retry: '重新尝试' };
export const TESTS = {
  low: ['流畅', 'quality=low'],
  medium: ['中档', 'quality=medium'],
  simple: ['高清（关阴影、景深、泛光）', 'quality=high&shadows=0&dof=0&bloom=0'],
  high: ['完整高清', 'quality=high'],
};
const yes = value => value ? '是' : '否';
const formatSize = (w, h) => w + ' × ' + h;
const scale = r => Number(r.toFixed(3)) + ' 倍';

export function probeGraphics() {
  const result = { webgl2: false };
  let gl;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    gl = canvas.getContext('webgl2', { powerPreference: 'high-performance', antialias: false });
    if (!gl) return result;
    result.webgl2 = true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      result.vendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL);
      result.renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    }
    result.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    result.float = gl.getExtension('EXT_color_buffer_float') ? '支持'
      : gl.getExtension('EXT_color_buffer_half_float') ? '仅半浮点' : '不支持';
    result.samples = gl.getParameter(gl.MAX_SAMPLES);
  } catch { /* 隐私设置可能拦截某些字段，其余信息仍然可读 */ }
  finally {
    try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* 浏览器未开放主动释放 */ }
  }
  return result;
}

function automaticProfile(gpu, last) {
  const mobile = isMobileDevice();
  const tier = chooseTier(mobile ? '' : gpu.renderer || '', mobile, navigator.hardwareConcurrency, navigator.deviceMemory);
  return safeProfile(tier, safetyPlan(last, { preference: 'auto' }, BUILD));
}

export function automaticTier(gpu) {
  const auto = automaticProfile(gpu, readTrace());
  if (auto.tier === 'static') return 'low';
  return auto.level === 1 || (auto.off.length && auto.tier === 'high') ? 'simple' : auto.tier;
}

function traceRows(data, current) {
  if (!data) return [['状态', '暂无启动记录']];
  const rows = [
    ['最后阶段', data.steps.at(-1)?.[0] || UNKNOWN],
    ['启动时间', new Date(data.start).toLocaleString('zh-CN', { hour12: false })],
    ['构建时间', data.version],
    ['启动过程', data.steps.map(([name, ms]) => name + ' +' + ms + ' ms').join(' → ')],
    ['画布中断', data.losses + ' 次' + (data.lostAt != null ? '（+' + data.lostAt + ' ms）' : '')],
    ['着色器错误', data.errors + ' 次' + (data.logs.length ? ' · ' + data.logs.join(' / ') : '')],
  ];
  if (data.tier) rows.push(['实际档位', data.tier === 'high' ? '高清' : TESTS[data.tier]?.[0] || data.tier]);
  if (data.status) rows.push(['启动状态', STATUS[data.status]], ['选择来源', SOURCE[data.source]]);
  if (data.effects) rows.push(['启动特效', Object.entries(EFFECTS)
    .map(([key, name]) => name + (data.effects[key] ? '开' : '关')).join(' · ')]);
  if (data.active) rows.push(['中断时正在启用', EFFECTS[data.active]]);
  if (data.misses) rows.push(['上次手动档中断', data.misses + ' 次']);
  const incident = data.policy?.incident;
  if (incident) {
    rows.push(['上次异常', new Date(incident.at).toLocaleString('zh-CN') + ' · ' + LEVEL_NAMES[incident.from]
      + ' · ' + incident.step + ' · ' + incident.version]);
    rows.push(['保护上限', LEVEL_NAMES[data.policy.level]]);
    if (data.policy.off?.length) rows.push(['单独关闭', data.policy.off.map(key => EFFECTS[key]).join('、')]);
  }
  const size = current && startup?.currentSize() || data;
  if (size.ratio) rows.push(['实际绘制', scale(size.ratio) + ' · ' + formatSize(size.width, size.height)]);
  if (data.fps != null) rows.push(['前 10 秒', data.fps + ' fps']);
  return rows;
}

export function buildReport(gpu, trial, live) {
  const mobile = isMobileDevice();
  const last = readTrace();
  const auto = automaticProfile(gpu, last);
  const ratio = gpu.webgl2 && auto.tier !== 'static' && pixelLimit(auto.tier, innerWidth, innerHeight, devicePixelRatio, mobile);
  const groups = [
    ['上次启动', traceRows(last)],
    ['显卡与绘制', [
      ['显卡厂商', gpu.vendor || '浏览器未公开'],
      ['显卡型号', gpu.renderer || '浏览器未公开'],
      ['WebGL2', yes(gpu.webgl2)],
      ['最大纹理尺寸', gpu.maxTexture ?? UNKNOWN],
      ['浮点渲染目标', gpu.float || UNKNOWN],
      ['多重采样上限', gpu.samples == null ? UNKNOWN : gpu.samples + ' 倍'],
      ['自动档', gpu.webgl2 ? LEVEL_NAMES[auto.level] : '静态版'],
      ['预计绘制', ratio ? scale(ratio) + ' · ' + formatSize(Math.floor(innerWidth * ratio), Math.floor(innerHeight * ratio)) : '无'],
    ]],
    ['设备与浏览器', [
      ['网站构建时间', BUILD],
      ['手机', yes(mobile)],
      ['屏幕 CSS', formatSize(screen.width, screen.height)],
      ['视口 CSS', formatSize(innerWidth, innerHeight)],
      ['设备像素比', devicePixelRatio],
      ['逻辑核数', navigator.hardwareConcurrency ?? UNKNOWN],
      ['设备内存', navigator.deviceMemory ? navigator.deviceMemory + ' GB' : UNKNOWN],
      ['减少动态', yes(matchMedia('(prefers-reduced-motion: reduce)').matches)],
      ['浏览器 UA', navigator.userAgent],
    ]],
  ];
  for (const [id, [label]] of Object.entries(TESTS)) {
    const data = trial === id ? startup?.data : readTrace(id);
    const rows = data ? traceRows(data, trial === id) : [['状态', '未测试']];
    if (id === trial) rows.push(['当前', live]);
    groups.push(['测试 · ' + label, rows]);
  }
  return groups;
}

export function reportText(groups) {
  return groups.map(([name, rows]) => [name, ...rows.map(([k, v]) => k + '　' + v)].join('\n')).join('\n\n');
}
