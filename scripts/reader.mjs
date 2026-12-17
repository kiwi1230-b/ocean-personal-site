// 在 Vite 开发和打包时生成阅读页。HTML 单独就能读，三维面板也从这里取正文。
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { marked } from 'marked';
import { loadContent } from '../src/content/loader.js';

const PLACEHOLDER = '<!-- reader-content -->';
const escape = (text = '') => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function renderMarkdown(node, dir) {
  let md = node.body || '';
  if (node.file) {
    const file = resolve(dir, node.file);
    if (!file.startsWith(dir + sep) || !file.endsWith('.md')) throw new Error('正文必须是 content 内的 Markdown 文件');
    try { md = readFileSync(file, 'utf8'); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      md = `> 找不到文件：content/${node.file}`;
    }
  }
  return md ? `<div class="markdown">${marked.parse(md)}</div>` : '';
}

function list(nodes) {
  return nodes.map((node) => `<a href="#/${escape(node.route)}">${escape(node.title)}</a>`).join('');
}

function renderComparison(item, explanation) {
  return `<section class="comparison">
    <p class="clip-intro">${escape(item.intro)}</p>
    <figure>
      <div class="clip-frame">
        <img loading="lazy" src="${escape(item.first)}" alt="${escape(item.description)}">
        <span aria-hidden="true">A</span><span aria-hidden="true">B</span>
      </div>
      <figcaption class="clip-tools">
        <a class="clip-play" href="${escape(item.video)}">播放对比</a>
        <a class="clip-still" aria-current="true" href="${escape(item.first)}">首帧</a>
        <a class="clip-still" href="${escape(item.last)}">尾帧</a>
      </figcaption>
    </figure>
    <p class="clip-status" role="status"></p>
    <fieldset hidden data-answer="${escape(item.answer)}">
      <legend>${escape(item.question)}</legend>
      ${['A', 'B'].map((key) => `<button type="button" value="${key}" aria-pressed="false">${key} · ${key === 'A' ? '上方' : '下方'}</button>`).join('')}
    </fieldset>
    <details>
      <summary><span class="clip-result" role="status"></span>查看判断依据</summary>
      ${explanation}
    </details>
  </section>`;
}

// 作品封面直达成品，「看过程」进入站内详情。两个链接互为同级，键盘可分别访问。
function childrenOf(node, base) {
  if (!node.children.length) return '';
  if (node.layout !== 'showcase') return `<nav class="reader-links">${list(node.children)}</nav>`;
  const cards = node.children.map((item) => {
    const detail = `#/${escape(item.route)}`;
    const entry = item.links?.[0];
    const url = entry?.url;
    const target = url && url !== base && !url.startsWith('#') ? ' target="_blank" rel="noopener"' : '';
    return `<div class="work" data-category="${escape(item.category)}">
      <a class="work-open" href="${url ? escape(url) : detail}"${target}>
        ${item.cover ? `<img loading="lazy" src="${escape(item.cover)}" alt="">` : ''}
        <strong>${escape(item.title)}</strong>
        ${item.summary ? `<span class="work-summary">${escape(item.summary)}</span>` : ''}
        <span class="work-action">${escape(entry?.label || item.actionLabel || '查看案例 →')}</span>
      </a>
      ${url ? `<a class="work-detail" href="${detail}" aria-label="看过程，${escape(item.title)}">看过程</a>` : ''}
    </div>`;
  });
  return `<div class="work-grid">${cards.join('')}</div>`;
}

function article(node, dir, base) {
  const md = renderMarkdown(node, dir);
  const links = node.links?.map(({ url, label }) =>
    `<a class="reader-link" href="${escape(url)}">${escape(label)}</a>`).join('') || '';
  const skills = node.skills?.map((s) => `<li>${escape(s.name)} · ${escape(s.level)}/5</li>`).join('') || '';
  const meta = [node.subtitle, node.date, node.category, ...(node.tags || [])].filter(Boolean).map(escape);
  return `<article id="/${escape(node.route)}" tabindex="-1">
    <a class="reader-back" href="#/${escape(node.parent?.route)}">‹　${escape(node.parent?.title || '全部内容')}</a>
    <h1>${escape(node.title)}</h1>
    ${meta.length ? `<p class="reader-meta">${meta.join('　·　')}</p>` : ''}
    ${node.cover && !node.comparison ? `<img class="reader-cover" loading="lazy" src="${escape(node.cover)}" alt="">` : ''}
    ${node.comparison ? renderComparison(node.comparison, md) : md}
    ${skills ? `<ul>${skills}</ul>` : ''}
    ${links}
    ${childrenOf(node, base)}
  </article>`;
}

export function renderReader(dir, base = '/') {
  dir = resolve(dir);
  const folder = resolve(dir, 'sections');
  const files = readdirSync(folder).filter((file) => file.endsWith('.json'));
  const sections = Object.fromEntries(files.map((file) => [file, readJson(resolve(folder, file))]));
  const content = loadContent(readJson(resolve(dir, 'site.json')), sections, base);
  const groups = content.sections.map((s) => `<section>
    <h2>${list([s])}</h2><nav class="reader-links">${list(s.children)}</nav>
  </section>`).join('');
  return `<header><a href="#/">${escape(content.site.name)}　<span>阅读版</span></a>
    <a id="enter-ocean" hidden>进入 3D　↗</a></header>
    <p id="reader-status" role="status" hidden></p>
    ${Array.from(content.byRoute.values(), (node) => article(node, dir, base)).join('')}
    <div class="reader-home"><h1>${escape(content.site.tagline || content.site.name)}</h1>${groups}</div>`;
}

export function readerPlugin() {
  let dir, base;
  return {
    name: 'ocean-reader',
    configResolved(config) {
      dir = resolve(config.root, 'content');
      base = config.base;
    },
    transformIndexHtml(html) {
      if (!html.includes(PLACEHOLDER)) return html;
      return html.replace(PLACEHOLDER, () => renderReader(dir, base));
    },
    // 正文不再打入 JavaScript，编辑 Markdown 也要让本地预览刷新。
    handleHotUpdate({ file, server }) {
      if (resolve(file).startsWith(dir + sep) && file.endsWith('.md')) {
        server.ws.send({ type: 'full-reload' });
        return [];
      }
    },
  };
}
