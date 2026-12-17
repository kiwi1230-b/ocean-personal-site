// 小工具：创建 DOM 元素
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

// 目录、画质和潜水日志共用收起规则。淡出还没结束时，Tab 也不会进入隐藏菜单。
export function bindDisclosure(button, menu, id) {
  menu.id = id;
  button.setAttribute('aria-controls', id);
  const setOpen = (open) => {
    menu.inert = !open;
    menu.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
  };
  setOpen(false);
  button.addEventListener('click', () => setOpen(menu.inert));
  const dismiss = (e) => {
    if (!menu.inert && !menu.contains(e.target) && !button.contains(e.target)) setOpen(false);
  };
  window.addEventListener('pointerdown', dismiss);
  window.addEventListener('focusin', dismiss);
  const close = () => {
    setOpen(false);
    button.focus({ preventScroll: true });
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.inert) close();
  });
  return close;
}

// 内容树 → 嵌套链接列表（目录用）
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
