// 潜水和直接阅读共用同一棵内容树，构建时和浏览器里均可使用。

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

// 站主按站点根目录填写素材和作品链接。外链、邮件和页内锚点保持原样。
function publicUrl(url, base) {
  return /^\/(?!\/)/.test(url) ? base + url.slice(1) : url;
}

function withLinks(links, base) {
  return links?.map((link) => link.url ? { ...link, url: publicUrl(link.url, base) } : link);
}

function normalize(raw, base, parent, section) {
  const node = { ...raw };
  node.cover = publicUrl(raw.cover, base);
  if (raw.comparison) {
    node.comparison = { ...raw.comparison };
    for (const key of ['video', 'first', 'last']) node.comparison[key] = publicUrl(raw.comparison[key], base);
  }
  node.links = withLinks(raw.links, base);
  node.level = parent ? parent.level + 1 : 1;
  node.parent = parent;
  node.section = section || node;
  node.route = parent ? `${parent.route}/${raw.id}` : raw.id;
  node.children = (raw.children || []).map((c) => normalize(c, base, node, node.section));
  return node;
}

// 板块有没有内容。只写了 id、title 的是"空站点"：照样占一段海底场景、在深度计上留一个点，
// 但不放站点物件、不显示标题、不进目录；以后填了内容就自动变成正常站点
function hasContent(s) {
  return Boolean(s.body || s.file || s.comparison || s.links?.length || s.skills?.length || s.children.length);
}

export function loadContent(rawSite, sectionFiles, base = '/') {
  const site = { ...rawSite, actions: withLinks(rawSite.actions, base) };
  if (site.ending) site.ending = { ...site.ending, actions: withLinks(site.ending.actions, base) };
  const allSections = Object.keys(sectionFiles)
    .sort()
    .map((file) => normalize(sectionFiles[file], base))
    .filter((s) => s.id && s.title);
  allSections.forEach((s) => { s.empty = !hasContent(s); });
  const sections = allSections.filter((s) => !s.empty);
  // 板块在旅程中的位置（distance）由 core/zones.js 的 buildZoneLayout 计算（空站点也算一段）

  const byRoute = new Map();
  const walk = (node) => { byRoute.set(node.route, node); node.children.forEach(walk); };
  sections.forEach(walk);

  return { site, sections, allSections, byRoute };
}
