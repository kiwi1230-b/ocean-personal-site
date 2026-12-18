// 阅读版不加载 Three.js。即使图形模块无法下载或显卡无法建立上下文，正文仍在当前页面。
import { modeUrl, offerRetry } from './ui/loader.js';
import { resumeDistance } from './core/dive-position.js';
import { requireTap } from './core/tap.js';
import { bindArticle } from './ui/article.js';
import { DISTANCE_KEY } from './ui/quality-menu.js';
import { readTrace, startup } from './core/startup-trace.js';
import { planLaunch, clearGraphicsStart, openCanvas } from './core/graphics-session.js';
import { configureMirror, modelResource, primeAsset } from './core/asset-request.js';
import modelFiles, { mirror, shore } from 'virtual:ocean-assets';

const reader = document.getElementById('reader');
const enter = document.getElementById('enter-ocean');
const skip = document.getElementById('read-now');
requireTap(skip);
requireTap(document.getElementById('retry-scene'));
let articleEvents;

// 只在确实从水面进入时抢先取首屏文件。直达内容、恢复位置和静态浏览都不多发请求。
function primeShallows(quality) {
  const params = new URLSearchParams(location.search);
  if ((location.hash && location.hash !== '#/') || params.has('dream') || params.has('view')) return;
  if (history.state?.[DISTANCE_KEY] || resumeDistance()) return;
  try { if (Number(sessionStorage.getItem(DISTANCE_KEY)) > 0) return; } catch { /* 隐私模式 */ }
  const root = import.meta.env.BASE_URL;
  // 浅滩贴图所有画质相同，让网络先动起来，不必等电脑唤醒显卡。
  primeAsset(root + shore.file);
  const firstMarker = reader.querySelector('.reader-home').dataset.firstMarker;
  for (const slot of ['clownfish', firstMarker]) {
    if (!Object.hasOwn(modelFiles, slot)) continue;
    for (const entry of [modelFiles[slot]].flat()) {
      primeAsset(root + 'models/' + modelResource(entry, quality).path);
    }
  }
}

function syncReader() {
  reader.querySelector('.reader-menu').open = false;
  enter.href = modeUrl(false);
  if (enter.dataset.retry) {
    const url = new URL(enter.href);
    url.searchParams.set('retry3d', '1');
    enter.href = url.href;
  }
  reader.scrollTop = 0;
  const current = reader.querySelector('article:target') || reader.querySelector('.reader-home');
  articleEvents?.abort();
  articleEvents = new AbortController();
  bindArticle(current, articleEvents.signal);
  const title = current.querySelector('h1');
  document.title = title.textContent;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}

function read(failed) {
  clearGraphicsStart();
  document.body.className = 'is-reading';
  document.getElementById('loader')?.remove();
  if (failed) {
    const status = document.getElementById('reader-status');
    const safe = failed === 'safe';
    status.textContent = safe ? '上次没能正常显示，已切换到静态版。' : '3D 暂时不可用，可继续浏览。';
    status.hidden = false;
    enter.textContent = safe ? '再试一次 3D' : '重试 3D';
    if (safe) enter.dataset.retry = '1';
    // 保持锚点，让重试按钮能真正重新加载三维场景。
    history.replaceState(history.state, '', modeUrl(true));
  }
  enter.hidden = false;
  const menu = reader.querySelector('.reader-menu');
  document.addEventListener('keydown', (e) => {
    if (menu.open && e.key === 'Escape') {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (menu.open && !menu.contains(e.target)) menu.open = false;
  });
  // 初次打开深链接时，浏览器要到首轮布局才会设置 :target。
  requestAnimationFrame(syncReader);
  window.addEventListener('hashchange', syncReader);
}

// 中途被系统重载且无法再次启动时，留在重试界面，避免自动返回静态首页或反复重建显卡。
function unavailable() {
  if (!resumeDistance()) return read(true);
  clearGraphicsStart();
  offerRetry(document.getElementById('loader'), '海景暂时中断，已保留潜水位置');
}

async function start(trial) {
  const recovering = new URLSearchParams(location.search).has('story');
  if (recovering) {
    try {
      const { resumeDream } = await import('./ui/dream-book.js');
      await resumeDream();
    } catch (error) {
      console.warn('无法恢复试读，继续加载海景。', error);
    }
  }
  if (document.body.classList.contains('is-reading')) return read(readTrace()?.status === 'static' ? 'safe' : false);
  const quality = await planLaunch(trial, recovering);
  if (quality === null) return read('safe');
  if (!quality) return unavailable();
  if (!openCanvas(quality)) {
    if (trial) return offerRetry(document.getElementById('loader'), '无法启动测试');
    return unavailable();
  }
  configureMirror(mirror, import.meta.env.BASE_URL, location.origin, document.getElementById('ocean-shore')?.href);
  skip.href = modeUrl(true);
  // 复用静态首页的同机位海景。画布准备好之前就能看到完整的浅滩。
  const picture = reader.querySelector('.reader-home picture').cloneNode(true);
  picture.querySelector('img').loading = 'eager';
  document.getElementById('loader').prepend(picture);
  // 保留原链接的纯 HTML 入口，但在三维模式下移除重复锚点，避免浏览器把键盘焦点交给隐藏正文。
  import('./main.js').then(() => reader.remove(), (error) => {
    console.warn('无法启动三维场景', error);
    startup.mark('启动失败');
    if (trial) return offerRetry(document.getElementById('loader'), '无法启动测试');
    unavailable();
  });
  if (!recovering) primeShallows(quality);
}

if (document.body.classList.contains('is-diagnosing')) {
  import('./ui/diagnostics.js').then(({ showDiagnostics }) => showDiagnostics(start));
} else start();
