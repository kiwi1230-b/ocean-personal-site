// 加载画面：等着色器编译完、场景画出头几帧后再淡出，避免看到空白或卡顿
const MAX_WAIT_MS = 10000; // 最长等待，超时也会淡出
const FRAMES_BEFORE_HIDE = 3; // 编译完成后再渲染几帧，让画面稳定

export function createLoader(site) {
  const loader = document.getElementById('loader');
  if (site.name) loader.querySelector('.loader-name').textContent = site.name;

  let ready = false;
  let frames = 0;
  const hide = () => {
    loader.classList.add('is-done');
    setTimeout(() => loader.remove(), 1000);
  };
  const timer = setTimeout(hide, MAX_WAIT_MS);

  return {
    // 传入编译 Promise；完成后开始计帧
    waitFor(promise) {
      promise.catch(() => {}).finally(() => { ready = true; });
    },
    // 每帧调用
    tick() {
      if (!ready || !loader.isConnected || loader.classList.contains('is-done')) return;
      if (++frames >= FRAMES_BEFORE_HIDE) {
        clearTimeout(timer);
        hide();
      }
    },
  };
}
