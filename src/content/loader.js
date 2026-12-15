// 读取 content/ 下的内容，整理成一棵树：一级 = 板块（沿途站点），二级、三级 = children
import { marked } from 'marked';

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

// 板块有没有内容。只写了 id、title 的是"空站点"：照样占一段海底场景、在深度计上留一个点，
// 但不放站点物件、不显示标题、不进目录；以后填了内容就自动变成正常站点
function hasContent(s) {
  return Boolean(s.body || s.file || s.links?.length || s.skills?.length || s.children.length);
}

export function loadContent() {
  const allSections = Object.keys(sectionFiles)
    .sort()
    .map((file) => normalize(sectionFiles[file]))
    .filter((s) => s.id && s.title);
  allSections.forEach((s) => { s.empty = !hasContent(s); });
  const sections = allSections.filter((s) => !s.empty);
  // 板块在旅程中的位置（distance）由 core/zones.js 的 buildZoneLayout 计算（空站点也算一段）

  const byRoute = new Map();
  const walk = (node) => { byRoute.set(node.route, node); node.children.forEach(walk); };
  sections.forEach(walk);

  return { site, sections, allSections, byRoute };
}
