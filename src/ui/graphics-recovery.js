// 画布短暂失效时留在当前文档。仅在访客明确选择时才重新载入或进入静态页。
import { el } from './dom.js';
import { modeUrl } from './loader.js';
import { restartAt } from './quality-menu.js';
import { depthLabel } from './depth-gauge.js';
import { requireTap } from '../core/tap.js';

const RETRY_DELAY = 4000;

function showPause(travel) {
  const dialog = el('dialog', 'scene-pause');
  dialog.dataset.uiScroll = '';
  dialog.setAttribute('aria-labelledby', 'scene-pause-title');
  const status = el('p', '', '正在恢复海景');
  status.id = 'scene-pause-title';
  status.setAttribute('role', 'status');
  const depth = el('small', '', '当前深度 ' + depthLabel(travel.progress));
  const actions = el('div');
  actions.hidden = true;
  const retry = el('button', '', '原地重试');
  retry.type = 'button';
  retry.onclick = () => restartAt(travel.distance);
  const read = el('a', '', '静态浏览');
  read.href = modeUrl(true);
  requireTap(retry);
  requireTap(read);
  actions.append(retry, read);
  dialog.append(depth, status, actions);
  dialog.addEventListener('cancel', (event) => event.preventDefault());
  document.body.append(dialog);
  dialog.showModal();
  const timer = setTimeout(() => {
    status.textContent = '海景暂时中断';
    actions.hidden = false;
  }, RETRY_DELAY);
  return () => {
    clearTimeout(timer);
    dialog.close();
    dialog.remove();
  };
}

export function watchGraphics(canvas, travel, { reading, resume, show = showPause }) {
  let lost = false, dismiss;
  function pause() {
    lost = true;
    travel.impulse = travel.velocity = 0;
    travel.flyTarget = null;
    // 阅读时不盖住正文，关掉正文后若仍未恢复再提示。
    if (!reading()) dismiss ??= show(travel);
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    pause();
  });
  // 在 Three 重新初始化渲染器之后，同步画布尺寸并重绘阴影。
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    if (!reading()) resume();
  });
  return {
    get lost() { return lost; },
    pause,
    // 恢复事件可能早于模型就绪。等画面真的画出来才撤下提示。
    drawn() {
      if (lost || !dismiss) return;
      dismiss();
      dismiss = null;
    },
  };
}
