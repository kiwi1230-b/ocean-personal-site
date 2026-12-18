// 阅读版不加载 Three.js。即使图形模块无法下载或显卡无法建立上下文，正文仍在当前页面。
import { modeUrl, restartInReader } from './ui/loader.js';
import { bindArticle } from './ui/article.js';

const reader = document.getElementById('reader');
const enter = document.getElementById('enter-ocean');
const skip = document.getElementById('read-now');
let articleEvents;

function syncReader() {
  reader.querySelector('.reader-menu').open = false;
  enter.href = modeUrl(false);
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
  document.body.className = 'is-reading';
  document.getElementById('loader')?.remove();
  if (failed) {
    const status = document.getElementById('reader-status');
    status.textContent = '3D 暂时不可用，可继续浏览。';
    status.hidden = false;
    enter.textContent = '重试 3D';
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

if (document.body.classList.contains('is-reading')) {
  read(false);
} else {
  skip.href = modeUrl(true);
  // 复用静态首页的同机位海景。画布准备好之前就能看到完整的浅滩。
  const picture = reader.querySelector('.reader-home picture').cloneNode(true);
  picture.querySelector('img').loading = 'eager';
  document.getElementById('loader').prepend(picture);
  document.getElementById('app').addEventListener('webglcontextlost', restartInReader, { capture: true, once: true });
  // 保留原链接的纯 HTML 入口，但在三维模式下移除重复锚点，避免浏览器把键盘焦点交给隐藏正文。
  import('./main.js').then(() => reader.remove(), (error) => {
    console.warn('无法启动三维场景', error);
    read(true);
  });
}
