// 先 npm run build。使用开发机已有的 Playwright 和本机 Chrome / Edge，不自动安装浏览器。
// node tools/perf/graphics-matrix.mjs 报告目录 [d3d11,gl,gl-copy,vulkan,d3d9,swiftshader,edge,no-gl] [high,medium,low] [start]
// 最后加 start 只测冷启动，便于定位长帧。完整测试每一档都新开浏览器，串行运行。
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { preview } from 'vite';
import { watchStartup, inspectStart, swim, inspectView } from './graphics-probe.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const targets = {
  d3d11: ['--use-angle=d3d11'],
  gl: ['--use-angle=gl'],
  // 另测浏览器合成器与 OpenGL 互操作失败的情况。只在该次测试用软件合成，Three 仍由硬件 OpenGL 绘制。
  'gl-copy': ['--use-angle=gl', '--disable-gpu-compositing'],
  vulkan: ['--use-angle=vulkan'],
  d3d9: ['--use-angle=d3d9'],
  swiftshader: ['--use-angle=swiftshader'],
  edge: ['--headless=new'],
  // 新版 Chrome 请求 D3D9 时可能回落到 SwiftShader，另跑一遍真正没有 WebGL2 的路径。
  'no-gl': ['--use-angle=d3d9', '--disable-webgl2'],
};
const tiers = ['high', 'medium', 'low'];
const cameras = [0, 16, 48.2, 60, 98.5, 110, 130, 160, 197, 222, 256, 287, 323, 354];
const [folder, names, profiles, mode] = process.argv.slice(2);
if (!folder) throw Error('请提供本地报告目录');
const list = names ? names.split(',') : Object.keys(targets);
const runs = profiles ? profiles.split(',') : tiers;
if (!list.every(k => Object.hasOwn(targets, k)) || !runs.every(k => tiers.includes(k))) throw Error('后端或档位无效');

async function test(base, name, tier) {
  const id = name + '-' + tier;
  const file = suffix => join(folder, id + suffix);
  const result = { name, tier, args: targets[name], errors: [], warnings: [], views: [] };
  const save = () => writeFile(file('.json'), JSON.stringify(result, null, 2));
  let browser;
  try {
    browser = await chromium.launch({
      headless: true, channel: name === 'edge' ? 'msedge' : 'chrome',
      args: ['--enable-gpu', '--mute-audio', ...targets[name]],
    });
    result.version = browser.version();
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(600000);
    page.on('console', m => {
      if (m.type() === 'error') result.errors.push(m.text().slice(0, 2000));
      if (m.type() === 'warning' && !m.text().includes('ReadPixels')) result.warnings.push(m.text().slice(0, 500));
    });
    page.on('pageerror', e => result.errors.push(e.message));
    page.on('crash', () => result.errors.push('进程崩溃'));
    page.on('response', r => { if (r.status() >= 400) result.errors.push(r.url() + ' ' + r.status()); });
    await page.addInitScript(watchStartup);
    const url = base + '?debug&quality=' + tier;
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__startupProbe?.finish);
    result.start = await page.evaluate(inspectStart);
    const cdp = await browser.newBrowserCDPSession();
    const info = await cdp.send('SystemInfo.getInfo');
    result.backend = info.gpu.auxAttributes.glImplementationParts;
    result.driver = info.gpu.auxAttributes.glRenderer;
    await cdp.detach();
    const { longest, finish, mode: state } = result.start;
    console.log(id, result.backend, state, '加载最长', longest.toFixed(1), 'ms，启动', finish.toFixed(0), 'ms');
    result.slow = longest > 500;
    await save();
    if (state === 'static') {
      result.static = await page.locator('#enter-ocean').isVisible() && await page.locator('#reader .reader-home h1').isVisible();
      await page.locator('.reader-home img').evaluate(image => image.decode());
      await page.waitForTimeout(500);
      await page.screenshot({ path: file('-static.png') });
      // 不仅验证首页露出，还要能进入内容并在当前文章重试三维。
      await page.locator('.reader-home .hero-actions a').first().click({ timeout: 5000 });
      await page.locator('#reader article:target h1').waitFor({ state: 'visible', timeout: 5000 });
      // :target 可在 hashchange 前一帧生效。等正文和重试链接都指向当前文章，避免误报。
      await page.waitForFunction(() => {
        const href = document.getElementById('enter-ocean')?.href;
        if (!href) return false;
        const retry = new URL(href);
        return !!location.hash && retry.hash === location.hash && !retry.searchParams.has('read');
      }, null, { timeout: 5000 });
      result.article = true;
    } else if (state === 'scene' && mode !== 'start') {
      result.swim = await page.evaluate(swim);
      result.trace = await page.evaluate(() => JSON.parse(localStorage.getItem('ocean-startup')));
      console.log(id, '游动', result.swim.to.toFixed(1), 'm', result.swim.fps.toFixed(2), 'fps');
      await save();
      await page.goto(url + '&freeze', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__startupProbe?.finish);
      await page.evaluate(async () => { await window.__ocean.modelsReady; });
      for (const distance of cameras) {
        const { preview: image, ...stats } = await page.evaluate(inspectView, distance);
        await writeFile(file('-' + distance + '.jpg'), Buffer.from(image.split(',')[1], 'base64'));
        result.views.push(stats);
        if (!stats.ok) console.error(id, distance, 'm 画面异常', stats);
      }
      result.frozen = await page.evaluate(() => JSON.parse(localStorage.getItem('ocean-startup')));
    }
    const route = result.swim;
    const valid = state === 'scene' && result.start.trace?.tier === tier
      && (mode === 'start' || (route.from === 0 && route.to >= route.target - 0.3 && route.frames > 0
        && result.views.length === cameras.length && result.views.every(view => view.ok)));
    result.rendered = valid;
    result.recovered = state === 'static' && result.static && result.article;
    const healthy = [result.start.trace, result.trace, result.frozen].every(t => !t?.errors && !t?.losses);
    result.ok = !result.errors.length && healthy && (name === 'no-gl' ? result.recovered : valid);
  } catch (error) {
    result.ok = false;
    result.errors.push(error.stack);
  } finally {
    await browser?.close();
    await save();
  }
  console.log(id, result.ok ? '通过' : '请检查', result.errors.length, '个错误', result.errors[0]?.slice(0, 220) || '');
  if (!result.ok || result.slow) process.exitCode = 1;
}

await mkdir(folder, { recursive: true });
const server = await preview({
  configFile: false, preview: { host: '127.0.0.1', port: 0, open: false },
});
try {
  const base = 'http://127.0.0.1:' + server.httpServer.address().port + '/';
  for (const name of list) {
    for (const tier of runs) await test(base, name, tier);
  }
} finally {
  await server.close();
}
