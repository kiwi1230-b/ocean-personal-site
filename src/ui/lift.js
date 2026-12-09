// 上浮：按住屏幕下方的「按住上浮」（或键盘 W / Shift），镜头升向水面，画面随高度变亮（回到明亮画面）；松开慢慢沉回海底
import { setLift } from '../core/env.js';
import { el } from './dom.js';

const RISE_SPEED = 1.5; // 上浮的快慢
const SINK_SPEED = 0.9; // 松开后沉回去的快慢
const KEYS = ['w', 'W', 'Shift'];

export function createLift(root) {
  let held = false; // 是否正按着
  let lift = 0; // 平滑后的上浮程度 0~1

  const btn = el('button', 'lift-btn', '按住上浮');
  btn.title = '按住不放：往上浮，画面变亮；松开沉回海底（键盘 W 或 Shift 也可以）';
  const release = () => { held = false; };
  btn.addEventListener('pointerdown', (e) => { held = true; btn.setPointerCapture(e.pointerId); });
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointercancel', release);
  btn.addEventListener('contextmenu', (e) => e.preventDefault()); // 触屏长按不弹菜单
  window.addEventListener('keydown', (e) => { if (KEYS.includes(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) held = true; });
  window.addEventListener('keyup', (e) => { if (KEYS.includes(e.key)) release(); });
  window.addEventListener('blur', release);
  root.appendChild(btn);

  return {
    /** allowed：现在能不能上浮（打开内容面板时不行） */
    update(dt, allowed) {
      const target = held && allowed ? 1 : 0;
      lift += (target - lift) * Math.min(1, dt * (target ? RISE_SPEED : SINK_SPEED));
      if (!target && lift < 0.002) lift = 0;
      setLift(lift * lift * (3 - 2 * lift));
      btn.classList.toggle('is-on', target === 1);
      btn.classList.toggle('is-off', !allowed);
    },
  };
}
