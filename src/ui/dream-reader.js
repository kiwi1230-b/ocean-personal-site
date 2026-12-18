// 临时书签只在正文打开期间存在，翻页不增加浏览历史，也不改变潜水位置。
import { el } from './dom.js';

export function readBookmark(length) {
  const page = Number(new URLSearchParams(location.search).get('story'));
  if (!length || !Number.isInteger(page) || page < 1 || page > length) return null;
  const d = history.state?.oceanDreamDistance;
  return { page, distance: Number.isFinite(d) && d >= 0 ? d : null };
}

export function markPage(page, distance) {
  const url = new URL(location.href);
  const state = { ...history.state };
  if (page) {
    url.searchParams.set('story', page);
    if (Number.isFinite(distance)) state.oceanDreamDistance = distance;
  } else {
    url.searchParams.delete('story');
    delete state.oceanDreamDistance;
  }
  try { history.replaceState(state, '', url.href); } catch { /* 历史记录受限时仍可就地阅读 */ }
}

export function createDreamReader(book, { fullscreen, distance, onOpen, onClose } = {}) {
  const dialog = el('dialog', 'dream-reader');
  dialog.dataset.uiScroll = '';
  if (fullscreen) dialog.classList.add('dream-fullscreen');
  dialog.setAttribute('aria-labelledby', 'dream-book dream-scene');
  dialog.innerHTML = `
    <header>
      <div><strong id="dream-book"></strong><small></small></div>
      <button type="button" class="dream-close" aria-label="关闭，继续潜水">×</button>
    </header>
    <article tabindex="0" autofocus aria-labelledby="dream-scene" aria-live="polite">
      <h2 id="dream-scene"></h2>
      <div></div>
      <small></small>
    </article>
    <footer>
      <button type="button" class="dream-prev">← 上一段</button>
      <button type="button" class="dream-return">继续潜水</button>
      <button type="button" class="dream-next">下一段 →</button>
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
    markPage(index + 1, distance?.());
    if (!dialog.open) onOpen?.();
    find('h2').textContent = section.title;
    body.replaceChildren(...section.paragraphs.map((line) => el('p', '', line)));
    prev.disabled = index === 0;
    next.textContent = index + 1 < book.scenes.length ? '下一段 →' : '从头读';
    if (!dialog.open) dialog.showModal();
    page.scrollTop = 0;
    page.focus({ preventScroll: true });
  };
  const close = () => dialog.close();
  dialog.addEventListener('close', () => {
    markPage(null);
    onClose?.();
  });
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
  return {
    read,
    get isOpen() { return dialog.open; },
    dispose() {
      window.removeEventListener('hashchange', close);
      dialog.remove();
    },
  };
}
