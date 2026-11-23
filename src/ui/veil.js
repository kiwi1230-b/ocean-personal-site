// 转场：一层水色薄幕淡入 → 瞬移 → 淡出，让远距离跳转又快又不突兀
const FADE_MS = 280;

export function createVeil(root) {
  const veil = document.createElement('div');
  veil.className = 'veil';
  root.appendChild(veil);
  let busy = false;

  return {
    // 薄幕盖住后执行 action（如瞬移），再揭开
    cover(action) {
      if (busy) { action(); return; }
      busy = true;
      veil.classList.add('is-on');
      setTimeout(() => {
        action();
        setTimeout(() => { // 等新位置渲染一两帧再揭开
          veil.classList.remove('is-on');
          busy = false;
        }, 80);
      }, FADE_MS);
    },
  };
}
