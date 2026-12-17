// 两种阅读方式共用同一套交互。换页时用面板传入的信号撤掉监听和临时控件。
import { el } from './dom.js';
import { bindCompanions } from './companions.js';

const COPY_FEEDBACK_MS = 2400;

function bindMail(root, signal) {
  const action = root.querySelector('.panel-links a[href^="mailto:"], a.reader-link[href^="mailto:"]');
  const link = action || root.querySelector('.markdown a[href^="mailto:"]');
  if (!link) return;
  // 只复制地址，去掉邮件主题和正文等参数。
  let address;
  try { address = decodeURIComponent(new URL(link.href).pathname); }
  catch { return; }
  if (!address) return;

  const copy = el('button', 'copy-mail', '复制邮箱');
  copy.type = 'button';
  const feedback = el('span', 'mail-feedback');
  feedback.setAttribute('role', 'status');
  link.after(copy, feedback);
  let timer, pending = false;
  copy.addEventListener('click', async () => {
    if (pending) return;
    pending = true;
    clearTimeout(timer);
    copy.textContent = '复制邮箱';
    feedback.replaceChildren();
    try {
      await navigator.clipboard.writeText(address);
      if (signal.aborted) return;
      copy.textContent = '已复制';
      feedback.textContent = '邮箱地址已复制';
      timer = setTimeout(() => {
        copy.textContent = '复制邮箱';
        feedback.textContent = '';
      }, COPY_FEEDBACK_MS);
    } catch {
      // 不支持自动复制或被拒绝时，直接选中地址，保留手动复制的方式。
      if (signal.aborted) return;
      const field = el('input');
      field.value = address;
      field.readOnly = true;
      field.setAttribute('aria-label', '邮箱地址');
      feedback.replaceChildren('请长按地址或用键盘复制', field);
      field.focus();
      field.select();
    } finally {
      pending = false;
    }
  }, { signal });
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    copy.remove();
    feedback.remove();
  }, { once: true });
}

function bindResume(root, signal) {
  const resume = root.querySelector('.resume');
  if (!resume) return;
  const headings = [...resume.querySelectorAll(':scope > h2')];
  if (!headings.length) return;
  const scroller = resume.closest('.panel-scroll, #reader');
  const nav = el('nav', 'resume-jumps');
  nav.setAttribute('aria-label', '简历跳读');
  let endSelection;
  const sections = headings.map((heading, index) => {
    const button = el('button', '', heading.textContent);
    button.type = 'button';
    nav.append(button);
    button.addEventListener('click', () => {
      // 只滚动内容区，不改动站内路由或海里的位置。留出吸顶导航的高度。
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      scroller.scrollTop += heading.getBoundingClientRect().top
        - scroller.getBoundingClientRect().top - nav.offsetHeight - 14;
      // 高屏上最后几节可能同时可见，点击另一节也不会再次触发滚动。
      endSelection = index;
      highlight();
    }, { signal });
    return button;
  });
  const top = el('button', 'resume-top', '↑');
  top.type = 'button';
  top.setAttribute('aria-label', '回到简历开头');
  top.addEventListener('click', () => {
    const title = root.querySelector('h1');
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    scroller.scrollTop = 0;
    endSelection = undefined;
    highlight();
  }, { signal });
  nav.append(top);
  headings[0].before(nav);

  let active;
  function highlight() {
    const line = scroller.getBoundingClientRect().top + nav.offsetHeight + 20;
    const atEnd = scroller.scrollTop > 0 && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 2;
    if (!atEnd) endSelection = undefined;
    const current = atEnd ? (endSelection ?? sections.length - 1)
      : headings.findLastIndex((heading) => heading.getBoundingClientRect().top < line);
    if (active === sections[current]) return;
    active?.removeAttribute('aria-current');
    active = sections[current];
    active?.setAttribute('aria-current', 'location');
  }
  scroller.addEventListener('scroll', highlight, { signal, passive: true });
  signal.addEventListener('abort', () => nav.remove(), { once: true });
}

export function bindArticle(root, signal) {
  bindCompanions(root, signal);
  bindResume(root, signal);
  bindMail(root, signal);
}
