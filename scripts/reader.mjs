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

function article(node, dir) {
  const links = node.links?.map(({ url, label }) =>
    `<a class="reader-link" href="${escape(url)}">${escape(label)}</a>`).join('') || '';
  const skills = node.skills?.map((s) => `<li>${escape(s.name)} · ${escape(s.level)}/5</li>`).join('') || '';
  const meta = [node.subtitle, node.date, node.category, ...(node.tags || [])].filter(Boolean).map(escape);
  return `<article id="/${escape(node.route)}" tabindex="-1">
    <a class="reader-back" href="#/${escape(node.parent?.route)}">‹　${escape(node.parent?.title || '全部内容')}</a>
    <h1>${escape(node.title)}</h1>
    ${meta.length ? `<p class="reader-meta">${meta.join('　·　')}</p>` : ''}
    ${node.cover ? `<img class="reader-cover" loading="lazy" src="${escape(node.cover)}" alt="">` : ''}
    ${renderMarkdown(node, dir)}
    ${skills ? `<ul>${skills}</ul>` : ''}
    ${links}
    ${node.children.length ? `<nav class="reader-links">${list(node.children)}</nav>` : ''}
  </article>`;
}

export function renderReader(dir, base) {
  dir = resolve(dir);
  const folder = resolve(dir, 'sections');
  const files = readdirSync(folder).filter((file) => file.endsWith('.json'));
  const sections = Object.fromEntries(files.map((file) => [file, readJson(resolve(folder, file))]));
  const content = loadContent(readJson(resolve(dir, 'site.json')), sections, base);
  const identity = [content.site.owner, content.site.role].filter(Boolean).join(' · ');
  const groups = content.sections.map((s) => `<section>
    <h2>${list([s])}</h2><nav class="reader-links">${list(s.children)}</nav>
  </section>`).join('');
  return `<header><a href="#/">${escape(content.site.name)}　<span>阅读版</span></a>
    <a id="enter-ocean" hidden>进入 3D　↗</a></header>
    <p id="reader-status" role="status" hidden></p>
    ${Array.from(content.byRoute.values(), (node) => article(node, dir)).join('')}
    <div class="reader-home"><h1>${escape(identity || content.site.tagline || content.site.name)}</h1>
      ${identity && content.site.tagline ? `<p class="reader-meta">${escape(content.site.tagline)}</p>` : ''}${groups}</div>`;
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
