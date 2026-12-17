// 加载画面：等着色器编译完、场景画出头几帧后再淡出，避免看到空白或卡顿。
// 加载期间 body 带 is-loading：首屏的名字和介绍照常显示在水色底上，按钮和导航先藏起来，加载完再出现
const MAX_WAIT_MS = 10000; // 最长等待，超时也会淡出
const FRAMES_BEFORE_HIDE = 3; // 编译完成后再渲染几帧，让画面稳定

export function createLoader() {
  const loader = document.getElementById('loader');

  let ready = false;
  let frames = 0;
  const hide = () => {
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
      promise.catch(() => {}).finally(() => { ready = true; });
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
