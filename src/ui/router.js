// 网址路由：#/projects/project-ai-1 → 打开对应内容；可以直接分享链接、浏览器后退
export function createRouter(byRoute, onChange) {
  const current = () => decodeURIComponent(location.hash.replace(/^#\/?/, '')).replace(/\/$/, '');

  const apply = () => onChange(byRoute.get(current()) || null);
  window.addEventListener('hashchange', apply);

  return {
    start: apply,
    go(node) {
      const hash = node ? `#/${node.route}` : '#/';
      if (location.hash === hash) apply();
      else location.hash = hash;
    },
  };
}
