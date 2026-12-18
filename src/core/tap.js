export const TAP_DISTANCE = 10; // 与画布、发光生物共用同一滑动阈值（CSS 像素）
const CLICK_DELAY = 800;

// 可能离开当前海域的按钮只接受完整的点按。滑出再滑回来、取消手势或仅在按钮上松手都不算。
export function requireTap(control) {
  if (typeof PointerEvent === 'undefined') return;
  let down, released = -Infinity;
  control.addEventListener('pointerdown', (event) => {
    released = -Infinity;
    down = event.isPrimary && event.button === 0 ? event : null;
  });
  const check = (event) => {
    if (!down || down.pointerId !== event.pointerId ||
      Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > TAP_DISTANCE) down = null;
  };
  control.addEventListener('pointermove', check);
  control.addEventListener('pointercancel', () => { down = null; });
  control.addEventListener('pointerup', (event) => {
    check(event);
    if (down) released = performance.now();
    down = null;
  });
  control.addEventListener('click', (event) => {
    const tapped = performance.now() - released < CLICK_DELAY;
    released = -Infinity;
    if (tapped || !event.detail) return; // 键盘、辅助技术激活不必先触屏
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}
