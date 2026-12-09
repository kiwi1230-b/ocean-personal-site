// 上浮：点一下屏幕下方的「上浮」（或按一下键盘 W / Shift），镜头升向水面，画面随高度变亮（回到明亮画面）；再点一下「下潜」沉回海底
import { setLift } from '../core/env.js';
import { el } from './dom.js';

const RISE_SPEED = 1.5; // 上浮的快慢
const SINK_SPEED = 0.9; // 沉回去的快慢
const KEYS = ['w', 'W', 'Shift'];

export function createLift(root) {
  let up = false; // 现在是不是上浮状态
  let lift = 0; // 平滑后的上浮程度 0~1

  const btn = el('button', 'lift-btn');
  const setUp = (v) => {
    up = v;
    btn.textContent = up ? '下潜' : '上浮';
    btn.title = up ? '沉回海底（键盘 W 或 Shift 也可以）' : '往上浮，画面变亮（键盘 W 或 Shift 也可以）';
    btn.classList.toggle('is-on', up);
  };
  setUp(false);
  btn.addEventListener('click', () => { setUp(!up); btn.blur(); }); // 失去焦点：之后按空格是"往前游"，不会又触发按钮
  window.addEventListener('keydown', (e) => { if (KEYS.includes(e.key) && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) setUp(!up); });
  root.appendChild(btn);

  return {
    /** allowed：现在能不能上浮（打开内容面板时不行） */
    update(dt, allowed) {
      if (!allowed && up) setUp(false); // 打开内容时自动沉回去看物件
      const target = up ? 1 : 0;
      lift += (target - lift) * Math.min(1, dt * (target ? RISE_SPEED : SINK_SPEED));
      if (!target && lift < 0.002) lift = 0;
      setLift(lift * lift * (3 - 2 * lift));
      btn.classList.toggle('is-off', !allowed);
    },
  };
}
