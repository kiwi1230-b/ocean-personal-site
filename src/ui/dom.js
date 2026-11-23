// 小工具：创建 DOM 元素
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

// 内容树 → 嵌套链接列表（目录树与深度计弹出菜单共用）
export function treeList(nodes, maxLevel = 3) {
  const ul = el('ul', 'tree');
  nodes.forEach((n) => {
    const li = el('li', `tree-item tree-level-${n.level}`);
    const a = el('a', 'tree-link', n.title);
    a.href = `#/${n.route}`;
    li.append(a);
    if (n.children.length && n.level < maxLevel) li.append(treeList(n.children, maxLevel));
    ul.append(li);
  });
  return ul;
}
