// 潜水日志：左下角一行计数（珍珠几颗 / 到过几站），点开是日志——收过的珍珠显示对应的话，没收的留空；
// 收下珍珠时，画面下方浮现那句话几秒钟。内容来自 content/site.json 的 pearls
import { el } from './dom.js';

const TOAST_MS = 5200; // 收下珍珠后那句话显示多久

export function createDiveLog(root, { pearls, sections, progress, onReset }) {
  const button = el('button', 'log-button');
  button.setAttribute('aria-expanded', 'false');
  const sheet = el('div', 'toc log');
  sheet.dataset.uiScroll = '';
  const toast = el('div', 'log-toast');
  toast.setAttribute('role', 'status');
  root.append(button, sheet, toast);
  if (!pearls.length) button.style.display = 'none'; // site.json 没写珍珠（不要这个小游戏）：不显示日志入口，免得出现"珍珠 0 / 0"

  const render = () => {
    const got = progress.count('pearls');
    button.textContent = `珍珠 ${got} / ${pearls.length}`;
    sheet.replaceChildren();
    const head = el('div', 'toc-head');
    head.append(el('div', 'toc-name', '潜水日志'), el('div', 'toc-tagline', `到过 ${progress.count('stations')} / ${sections.length} 站 · 珍珠 ${got} / ${pearls.length}`));
    const list = el('ol', 'log-list');
    pearls.forEach((text, i) => {
      const has = progress.has('pearls', i);
      list.append(el('li', has ? 'log-item' : 'log-item is-missing', has ? text : '还没找到'));
    });
    sheet.append(head, list);
    if (progress.count('friends')) sheet.append(el('p', 'log-note', '有一只海龟陪你游过一段。'));
    const reset = el('button', 'log-reset', '清空记录，重新潜一次');
    reset.addEventListener('click', () => { progress.reset(); onReset?.(); });
    sheet.append(reset);
  };
  progress.onChange(render);
  render();

  const setOpen = (open) => {
    sheet.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', () => setOpen(!sheet.classList.contains('is-open')));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  window.addEventListener('pointerdown', (e) => { if (!sheet.contains(e.target) && e.target !== button) setOpen(false); });

  let timer = 0;
  return {
    /** 收下第 i 颗珍珠：浮现对应的那句话 */
    announce(i) {
      toast.replaceChildren(el('span', 'log-toast-count', `珍珠 ${progress.count('pearls')} / ${pearls.length}`), el('span', 'log-toast-text', pearls[i] || ''));
      toast.classList.add('is-on');
      clearTimeout(timer);
      timer = setTimeout(() => toast.classList.remove('is-on'), TOAST_MS);
    },
  };
}
