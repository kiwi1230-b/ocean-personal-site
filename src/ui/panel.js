// 右侧滑出的内容面板：面包屑、标题、信息、正文、技能条、链接、下一级卡片（可按分类筛选）
import { renderBody } from '../content/loader.js';
import { el } from './dom.js';

export function createPanel(root, { onClose }) {
  const panel = el('aside', 'panel');
  panel.dataset.uiScroll = '';
  panel.innerHTML = `
    <button class="panel-close" aria-label="关闭">×</button>
    <nav class="panel-crumbs"></nav>
    <div class="panel-scroll"><article class="panel-body"></article></div>`;
  root.appendChild(panel);
  const crumbs = panel.querySelector('.panel-crumbs');
  const body = panel.querySelector('.panel-body');
  const scroller = panel.querySelector('.panel-scroll');
  panel.querySelector('.panel-close').addEventListener('click', onClose);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel.classList.contains('is-open')) onClose(); });

  const link = (node) => {
    const a = el('a', '', node.title);
    a.href = `#/${node.route}`;
    return a;
  };

  function renderCrumbs(node) {
    crumbs.replaceChildren();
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

  function renderChildren(node) {
    const wrap = el('section', 'panel-children');
    const grid = el('div', 'cards');
    node.children.forEach((c) => grid.append(renderCard(c)));

    // 分类筛选
    const categories = [...new Set(node.children.map((c) => c.category).filter(Boolean))];
    if (node.filters && categories.length > 1) {
      const bar = el('div', 'filters');
      ['全部', ...categories].forEach((cat, i) => {
        const b = el('button', `chip chip-filter${i === 0 ? ' is-active' : ''}`, cat);
        b.addEventListener('click', () => {
          bar.querySelectorAll('.chip-filter').forEach((x) => x.classList.toggle('is-active', x === b));
          grid.querySelectorAll('.card').forEach((card) => { card.hidden = i !== 0 && card.dataset.category !== cat; });
        });
        bar.append(b);
      });
      wrap.append(bar);
    }
    wrap.append(grid);
    return wrap;
  }

  function render(node) {
    renderCrumbs(node);
    body.replaceChildren();
    body.append(el('h1', 'panel-title', node.title));
    if (node.subtitle) body.append(el('p', 'panel-subtitle', node.subtitle));
    const meta = renderMeta(node);
    if (meta) body.append(meta);
    if (node.cover) {
      const img = el('img', 'panel-cover');
      img.src = node.cover;
      img.alt = '';
      body.append(img);
    }
    const html = renderBody(node);
    if (html) {
      const md = el('div', 'markdown');
      md.innerHTML = html;
      body.append(md);
    }
    if (node.skills) body.append(renderSkills(node.skills));
    if (node.links?.length) {
      const links = el('div', 'panel-links');
      node.links.forEach((l) => {
        const a = el('a', 'btn', l.label);
        a.href = l.url;
        if (/^https?:/.test(l.url)) { a.target = '_blank'; a.rel = 'noopener'; }
        links.append(a);
      });
      body.append(links);
    }
    if (node.children.length) body.append(renderChildren(node));
    scroller.scrollTop = 0;
  }

  return {
    open(node) {
      render(node);
      panel.classList.add('is-open');
    },
    close() { panel.classList.remove('is-open'); },
    get isOpen() { return panel.classList.contains('is-open'); },
  };
}
