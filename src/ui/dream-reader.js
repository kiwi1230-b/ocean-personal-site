// 海里遇到的生物只负责打开故事。翻页不改变潜水位置，也不记录或解锁内容。
import { el } from './dom.js';
import '../styles/dream.css';

export function createDreamReader(book) {
  const dialog = el('dialog', 'dream-reader');
  dialog.dataset.uiScroll = '';
  dialog.setAttribute('aria-labelledby', 'dream-book dream-scene');
  dialog.innerHTML = `
    <header>
      <div><strong id="dream-book"></strong><small></small></div>
      <button class="dream-close" aria-label="关闭，继续潜水">×</button>
    </header>
    <article tabindex="0" autofocus aria-labelledby="dream-scene" aria-live="polite">
      <h2 id="dream-scene"></h2>
      <div></div>
      <small></small>
    </article>
    <footer>
      <button class="dream-prev">← 上一段</button>
      <button class="dream-return">继续潜水</button>
      <button class="dream-next">下一段 →</button>
    </footer>`;
  document.body.append(dialog);
  const find = (selector) => dialog.querySelector(selector);
  const page = find('article'), body = find('article div');
  const prev = find('.dream-prev'), next = find('.dream-next');
  find('#dream-book').textContent = book.title;
  find('header small').textContent = book.chapter ?? '';
  find('article small').textContent = book.note ?? '';
  let at = 0;
  const read = (index) => {
    const section = book.scenes[index];
    if (!section) return;
    at = index;
    find('h2').textContent = section.title;
    body.replaceChildren(...section.paragraphs.map((line) => el('p', '', line)));
    prev.disabled = index === 0;
    next.textContent = index + 1 < book.scenes.length ? '下一段 →' : '从头读';
    if (!dialog.open) dialog.showModal();
    page.scrollTop = 0;
    page.focus({ preventScroll: true });
  };
  const close = () => dialog.close();
  prev.onclick = () => read(at - 1);
  next.onclick = () => read((at + 1) % book.scenes.length);
  find('.dream-return').onclick = find('.dream-close').onclick = close;
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  dialog.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    if (e.key === 'ArrowLeft') read(at - 1);
    if (e.key === 'ArrowRight') read(at + 1);
  });
  window.addEventListener('hashchange', close);
  return { read, get isOpen() { return dialog.open; } };
}
