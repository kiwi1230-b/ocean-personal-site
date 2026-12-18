// 加载画面：等着色器编译完、场景画出头几帧后再淡出，避免看到空白或卡顿。
// 加载期间 body 带 is-loading：首屏的名字和介绍照常显示在水色底上，按钮和导航先藏起来，加载完再出现
const MAX_WAIT_MS = 10000; // 最长等待，超时也会淡出
const FRAMES_BEFORE_HIDE = 5; // 留出首轮阴影、后期和浏览器合成的时间，再开始淡入

export function modeUrl(read) {
  const url = new URL(location.href);
  if (read) url.searchParams.set('read', '1');
  else url.searchParams.delete('read');
  return url.href;
}

// 已经启动的场景遇到显卡故障时，重新进入无渲染循环的阅读版，保留当前文章。
export function restartInReader() {
  location.replace(modeUrl(true));
}

export function createLoader() {
  const loader = document.getElementById('loader');

  let ready = false;
  let frames = 0;
  const hide = () => {
    loader.inert = true;
    loader.classList.add('is-done');
    document.body.classList.remove('is-loading');
    setTimeout(() => loader.remove(), 1600);
  };
  const timer = setTimeout(hide, MAX_WAIT_MS);

  return {
    get isDone() { return loader.classList.contains('is-done'); },
    get canRender() { return ready || this.isDone; },
    // 传入编译 Promise；完成后开始计帧
    waitFor(promise) {
      promise.then(() => { ready = true; }, (error) => {
        console.warn('无法编译三维场景', error);
        restartInReader();
      });
    },
    // 每帧调用
    tick() {
      if (!ready || !loader.isConnected || this.isDone) return;
      if (++frames >= FRAMES_BEFORE_HIDE) {
        clearTimeout(timer);
        hide();
      }
    },
  };
}
