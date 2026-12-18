// 加载画面：等着色器编译完、场景画出头几帧后再淡出，避免看到空白或卡顿。
// 加载期间 body 带 is-loading：首屏的名字和介绍照常显示在水色底上，按钮和导航先藏起来，加载完再出现
import { graphicsReady } from '../core/graphics-session.js';

const FRAMES_BEFORE_HIDE = 5; // 留出首轮阴影、后期和浏览器合成的时间，再开始淡入
const PRESENTED_MS = 400; // 慢驱动已确认完整首帧时，无需继续空等五次相同的全屏绘制
const ROUTE_NOTICE_MS = 280; // 短暂的区域切换不闪进度提示
const SKIP_MS = 5000;

export function modeUrl(read) {
  const url = new URL(location.href);
  if (read) url.searchParams.set('read', '1');
  else url.searchParams.delete('read');
  return url.href;
}

export function offerRetry(loader, message) {
  loader.classList.add('has-error');
  loader.querySelector('.loader-text').textContent = message;
  const retry = loader.querySelector('#retry-scene');
  const skip = loader.querySelector('#read-now');
  retry.onclick = () => location.reload();
  retry.hidden = skip.hidden = false;
  skip.href = modeUrl(true);
  skip.textContent = '静态浏览';
}

export function createLoader(depth = null) {
  const loader = document.getElementById('loader');
  // 先显示海景，等渲染器就绪再合成两层模糊光束，避免冷启动时与创建画布挤在同一帧。
  loader.classList.add('is-lit');
  const bar = loader.querySelector('.loader-bar span');
  const status = loader.querySelector('.loader-text');
  const skip = loader.querySelector('#read-now');
  window.addEventListener('hashchange', () => { skip.href = modeUrl(true); });
  let ready = false, frames = 0, firstAt;
  let removeTimer, skipTimer;
  const hide = () => {
    if (!loader.classList.contains('is-route')) graphicsReady();
    clearTimeout(skipTimer);
    loader.inert = true;
    loader.classList.add('is-done');
    document.body.classList.remove('is-loading');
    removeTimer = setTimeout(() => loader.remove(), 850);
  };

  async function waitFor(tasks, compiling, manual = false) {
    const route = !compiling;
    ready = false;
    frames = 0;
    let done = 0, failed = false;
    const show = () => {
      clearTimeout(removeTimer);
      loader.inert = false;
      loader.classList.remove('is-done');
      loader.classList.toggle('is-route', route);
      if (!loader.isConnected) document.body.prepend(loader);
      document.body.classList.add('is-loading');
    };
    const notice = route ? setTimeout(show, ROUTE_NOTICE_MS) : null;
    if (route) {
      skip.hidden = true;
      skip.href = modeUrl(true);
      skipTimer = setTimeout(() => { skip.hidden = false; }, SKIP_MS);
    }
    const total = tasks.length + (route ? 0 : 1);
    const report = () => {
      bar.style.transform = `scaleX(${done / total})`;
      const start = depth ? '正在回到 ' + depth : '正在潜入';
      status.textContent = (route ? '正在载入前方海域' : start) + `　${done} / ${total}`;
    };
    report();
    try {
      const downloads = tasks.map(async (task) => {
        await task;
        if (!failed) { done++; report(); }
        if (!failed && !route && !depth && done === tasks.length) status.textContent = '正在准备光影';
      });
      await Promise.all([...downloads, compiling]);
      bar.style.transform = 'scaleX(1)';
      ready = true;
      if (manual) hide();
      return true;
    } catch (error) {
      failed = true;
      console.warn('海景资源未就绪', error);
      show();
      offerRetry(loader, '海景加载中断，请重试');
      return false;
    } finally {
      clearTimeout(notice);
      clearTimeout(skipTimer);
    }
  }

  return {
    get isDone() { return loader.classList.contains('is-done'); },
    get canRender() { return ready; },
    waitFor,
    tick(submittedAt) {
      if (!ready || !loader.isConnected || this.isDone) return;
      if (++frames === 1) firstAt = submittedAt;
      if (frames >= FRAMES_BEFORE_HIDE || (firstAt != null && performance.now() - firstAt >= PRESENTED_MS)) hide();
    },
  };
}
