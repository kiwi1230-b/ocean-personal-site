// 潜水进度：访客收集了哪些珍珠、到过哪些站、和哪些生物互动过。存在浏览器本地（localStorage），下次来还在
const STORAGE_KEY = 'ocean-dive-log-v1';

export function createProgress() {
  let data = { pearls: [], stations: [], friends: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved) data = { ...data, ...saved };
  } catch { /* 读不到（隐私模式等）就当作第一次来 */ }
  const listeners = new Set();
  const save = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* 存不了就只在本次访问有效 */ }
    listeners.forEach((fn) => fn());
  };

  return {
    /** 记一笔；kind 是 'pearls' / 'stations' / 'friends'。已经记过返回 false */
    add(kind, id) {
      if (data[kind].includes(id)) return false;
      data[kind].push(id);
      save();
      return true;
    },
    has: (kind, id) => data[kind].includes(id),
    count: (kind) => data[kind].length,
    reset() { data = { pearls: [], stations: [], friends: [] }; save(); },
    onChange(fn) { listeners.add(fn); },
  };
}
