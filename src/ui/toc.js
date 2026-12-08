// 目录：右上角按钮，展开完整的一二三级目录树（全站唯一的完整目录）；点目录外面或按 Esc 收起
import { el, treeList } from './dom.js';

export function createToc(root, site, sections) {
  const button = el('button', 'toc-button', '目录');
  button.setAttribute('aria-expanded', 'false');
  const overlay = el('div', 'toc');
  overlay.dataset.uiScroll = '';
  const head = el('div', 'toc-head');
  head.append(el('div', 'toc-name', site.name || ''), el('div', 'toc-tagline', site.tagline || ''));
  overlay.append(head, treeList(sections, 3));
  root.append(button, overlay);

  const setOpen = (open) => {
    overlay.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', () => setOpen(!overlay.classList.contains('is-open')));
  overlay.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  window.addEventListener('pointerdown', (e) => { if (!overlay.contains(e.target) && e.target !== button) setOpen(false); });

  return { close: () => setOpen(false) };
}
