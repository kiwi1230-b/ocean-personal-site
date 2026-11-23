// 读取 content/ 下的内容，整理成一棵树：一级 = 板块（沿途站点），二级、三级 = children
import { marked } from 'marked';
import { TRAVEL_LENGTH } from '../core/env.js';

const FIRST_STATION = 45; // 第一个站点的距离
const LAST_STATION = TRAVEL_LENGTH - 25; // 最后一个站点（深海）

const site = import.meta.glob('/content/site.json', { eager: true, import: 'default' })['/content/site.json'] || {};
const sectionFiles = import.meta.glob('/content/sections/*.json', { eager: true, import: 'default' });
const markdownFiles = import.meta.glob('/content/**/*.md', { eager: true, query: '?raw', import: 'default' });

/**
 * @typedef {object} ContentNode
 * @property {string} id
 * @property {string} title
 * @property {number} level   1 / 2 / 3
 * @property {string} route   用于网址，例如 "projects/project-ai-1"
 * @property {ContentNode|null} parent
 * @property {ContentNode} section 所属一级板块
 * @property {ContentNode[]} children
 */

function normalize(raw, parent, section) {
  const node = { ...raw };
  node.level = parent ? parent.level + 1 : 1;
  node.parent = parent;
  node.section = section || node;
  node.route = parent ? `${parent.route}/${raw.id}` : raw.id;
  node.children = (raw.children || []).map((c) => normalize(c, node, node.section));
  return node;
}

// 正文 HTML：body 字段或 file 指向的 Markdown 文件
export function renderBody(node) {
  if (node.html !== undefined) return node.html;
  let md = node.body || '';
  if (node.file) md = markdownFiles[`/content/${node.file}`] ?? `> 找不到文件：content/${node.file}`;
  node.html = md ? marked.parse(md) : '';
  return node.html;
}

export function loadContent() {
  const sections = Object.keys(sectionFiles)
    .sort()
    .map((file) => normalize(sectionFiles[file]))
    .filter((s) => s.id && s.title);

  // 没写 distance 的板块：沿旅程均匀分布，最后一个在深海
  const n = sections.length;
  sections.forEach((s, i) => {
    if (typeof s.distance !== 'number') {
      s.distance = n === 1 ? FIRST_STATION : FIRST_STATION + (i * (LAST_STATION - FIRST_STATION)) / (n - 1);
    }
  });

  const byRoute = new Map();
  const walk = (node) => { byRoute.set(node.route, node); node.children.forEach(walk); };
  sections.forEach(walk);

  return { site, sections, byRoute };
}
