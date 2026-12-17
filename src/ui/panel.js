// 右侧滑出的内容面板：面包屑、标题、信息、正文、技能条、链接、下一级卡片（可按分类筛选）
import { el } from './dom.js';
import { bindArticle } from './article.js';

export function createPanel(root, { onClose }) {
  // 三维启动成功后阅读页会移出文档，只保留面板要复用的正文。
  const articles = new Map();
  for (const article of document.querySelectorAll('#reader article[id]')) {
    articles.set(article.id.slice(1), article);
  }
  const panel = el('dialog', 'panel');
  panel.inert = true;
  panel.setAttribute('aria-labelledby', 'panel-title');
  panel.dataset.uiScroll = '';
  panel.innerHTML = `
    <button class="panel-close" aria-label="关闭">×</button>
    <nav class="panel-crumbs" aria-label="当前位置"></nav>
    <div class="panel-scroll" tabindex="0" autofocus aria-labelledby="panel-title"><article class="panel-body"></article></div>`;
  root.appendChild(panel);
  const crumbs = panel.querySelector('.panel-crumbs');
  const body = panel.querySelector('.panel-body');
  const scroller = panel.querySelector('.panel-scroll');
  let restorePending = false;
  let articleEvents;
  panel.querySelector('.panel-close').addEventListener('click', onClose);
  // Esc 和关闭按钮都经过路由，保留前进、后退时的面板状态。
  panel.addEventListener('cancel', (e) => {
    e.preventDefault();
    onClose();
  });
  // 原生对话框隔离背景，另外让首尾控件相接，避免连续 Tab 跳到浏览器地址栏。
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    const items = [...panel.querySelectorAll('a[href], button, input, [tabindex], video[controls], summary')]
      .filter((item) => item.tabIndex >= 0 && !item.disabled && item.getClientRects().length);
    const first = items[0], last = items.at(-1);
    if (e.target !== (e.shiftKey ? first : last)) return;
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  });

  const link = (node) => {
    const a = el('a', '', node.title);
    a.href = `#/${node.route}`;
    return a;
  };

  function renderCrumbs(node) {
    crumbs.replaceChildren();
    if (!node.parent) {
      if (node.subtitle) crumbs.append(el('span', 'crumb-current', node.subtitle));
      return;
    }
    const chain = [];
    for (let n = node; n; n = n.parent) chain.unshift(n);
    chain.forEach((n, i) => {
      if (i) crumbs.append(el('span', 'crumb-sep', '/'));
      crumbs.append(i === chain.length - 1 ? el('span', 'crumb-current', n.title) : link(n));
    });
  }

  function renderMeta(node) {
    const meta = el('div', 'panel-meta');
    if (node.date) meta.append(el('span', 'meta-date', node.date));
    if (node.category) meta.append(el('span', 'chip chip-category', node.category));
    (node.tags || []).forEach((t) => meta.append(el('span', 'chip', t)));
    return meta.childElementCount ? meta : null;
  }

  function renderSkills(skills) {
    const list = el('ul', 'skills');
    skills.forEach((s) => {
      const li = el('li', 'skill');
      li.append(el('span', 'skill-name', s.name));
      const bar = el('span', 'skill-bar');
      const fill = el('span', 'skill-fill');
      fill.style.width = `${Math.max(0, Math.min(5, s.level || 0)) * 20}%`;
      bar.append(fill);
      li.append(bar);
      list.append(li);
    });
    return list;
  }

  function renderCard(child) {
    const card = el('a', 'card');
    card.href = `#/${child.route}`;
    card.dataset.category = child.category || '';
    if (child.cover) {
      const img = el('img', 'card-cover');
      img.src = child.cover;
      img.alt = '';
      img.loading = 'lazy';
      card.append(img);
    }
    card.append(el('span', 'card-title', child.title));
    const sub = [child.date, child.summary].filter(Boolean).join(' · ');
    if (sub) card.append(el('span', 'card-sub', sub));
    if (child.skills) card.append(renderSkills(child.skills));
    return card;
  }

  function renderChildren(node, showcase) {
    const wrap = el('section', 'panel-children');
    const grid = showcase?.cloneNode(true) || el('div', 'cards');
    if (showcase) {
      // 作品就是正在浏览的站点时，回到眼前的海景，无需再下载和初始化一遍。
      for (const a of grid.querySelectorAll('.work-open')) {
        if (a.getAttribute('href') === import.meta.env.BASE_URL) a.href = '#/';
      }
    } else node.children.forEach((c) => grid.append(renderCard(c)));

    // 分类筛选
    const categories = [...new Set(node.children.map((c) => c.category).filter(Boolean))];
    if (node.filters && categories.length > 1) {
      const bar = el('div', 'filters');
      ['全部', ...categories].forEach((cat, i) => {
        const b = el('button', `chip chip-filter${i === 0 ? ' is-active' : ''}`, cat);
        b.addEventListener('click', () => {
          bar.querySelectorAll('.chip-filter').forEach((x) => x.classList.toggle('is-active', x === b));
          grid.querySelectorAll('[data-category]').forEach((card) => { card.hidden = i !== 0 && card.dataset.category !== cat; });
        });
        bar.append(b);
      });
      wrap.append(bar);
    }
    wrap.append(grid);
    return wrap;
  }

  function render(node) {
    articleEvents?.abort();
    articleEvents = new AbortController();
    renderCrumbs(node);
    body.replaceChildren();
    const title = el('h1', 'panel-title', node.title);
    title.id = 'panel-title';
    body.append(title);
    if (node.parent && node.subtitle) body.append(el('p', 'panel-subtitle', node.subtitle));
    const meta = renderMeta(node);
    if (meta) body.append(meta);
    if (node.cover && !node.duo) {
      const img = el('img', 'panel-cover');
      img.src = node.cover;
      img.alt = '';
      body.append(img);
    }
    // 正文由构建时的阅读页生成。复用同一份排版，无需在浏览器再次解析 Markdown。
    const article = articles.get(node.route);
    for (const part of article?.querySelectorAll(':scope > .pet-preview, :scope > .markdown') || []) {
      body.append(part.cloneNode(true));
    }
    if (node.skills) body.append(renderSkills(node.skills));
    if (node.links?.length) {
      const links = el('div', 'panel-links');
      node.links.forEach((l) => {
        const a = el('a', 'btn', l.label);
        a.href = l.url === import.meta.env.BASE_URL ? '#/' : l.url;
        if (!a.getAttribute('href').startsWith('#') && a.protocol !== 'mailto:') {
          a.target = '_blank';
          a.rel = 'noopener';
        }
        links.append(a);
      });
      body.append(links);
    }
    if (node.children.length) body.append(renderChildren(node, article?.querySelector('.work-grid')));
    const next = article?.querySelector('.article-next');
    if (next) body.append(next.cloneNode(true));
    bindArticle(body, articleEvents.signal);
    scroller.scrollTop = 0;
  }

  return {
    open(node) {
      restorePending = false;
      render(node);
      panel.inert = false;
      if (!panel.open) panel.showModal();
      panel.classList.add('is-open');
      scroller.focus({ preventScroll: true });
    },
    close() {
      if (!panel.open) return;
      articleEvents?.abort();
      panel.classList.remove('is-open');
      panel.close();
      panel.inert = true;
      restorePending = true;
    },
    // 浏览器会归还焦点。若原入口已隐藏或是从链接直接进站，在站点更新后补上落点。
    restoreFocus() {
      if (!restorePending) return;
      restorePending = false;
      // 关闭按钮有时要等下一次布局才会失焦，不能把它当作已恢复的入口。
      if (document.activeElement !== document.body && !panel.contains(document.activeElement)) return;
      const target = document.querySelector('.station-label.is-arrived') || root.querySelector('.toc-button');
      target?.focus({ preventScroll: true });
    },
    get isOpen() { return panel.open; },
    get width() { return panel.offsetWidth; },
  };
}
