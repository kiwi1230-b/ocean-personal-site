// 目录：右上角按钮，展开完整的一二三级目录树（全站唯一的完整目录）；点目录外面或按 Esc 收起
import { bindDisclosure, el, treeList } from './dom.js';

export function createToc(root, site, sections) {
  const button = el('button', 'toc-button', '目录');
  const overlay = el('nav', 'toc');
  overlay.setAttribute('aria-label', '目录');
  overlay.dataset.uiScroll = '';
  const head = el('div', 'toc-head');
  head.append(el('div', 'toc-name', site.name || ''), el('div', 'toc-tagline', site.tagline || ''));
  overlay.append(head, treeList(sections, 3));
  root.append(button, overlay);

  const close = bindDisclosure(button, overlay, 'site-toc');
  // 打开正文前先把焦点交给目录按钮，保证退出阅读时有可见的返回位置。
  overlay.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
  return { close };
}
