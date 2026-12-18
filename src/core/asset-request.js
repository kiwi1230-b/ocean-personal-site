// 三维资源共用的请求。连续很久没有数据才中止，不用固定的总时长截断慢速下载。
const STALL_MS = 25000;
const MIRROR_STALL_MS = 4000;
const MIRROR_PAUSE_MS = 30000;
const RETRY_MS = 450;
const early = new Map();
const mirrors = new Map();
let resumeAt = 0;

export function mirrorName(path, sha) {
  return sha.slice(0, 24) + path.slice(path.lastIndexOf('.'));
}

// 只供正式站的三维入口调用。本地开发、预览及其他域名仍然走原路径。
export function configureMirror(config, base, origin, preload) {
  mirrors.clear();
  resumeAt = 0;
  if (!config || origin !== config.site || !globalThis.crypto?.subtle?.digest) return;
  for (const [path, sha] of Object.entries(config.files)) {
    const url = config.prefix + mirrorName(path, sha);
    // 匿名预载对应 same-origin。只对跨域且匹配的地址沿用它，广州不带 Cookie，Chrome 也不会重复下载。
    const credentials = url === preload && new URL(url).origin !== origin ? 'same-origin' : 'omit';
    mirrors.set(base + path, { url, sha, credentials });
  }
}

// 入口和场景共用选档逻辑。首屏的合包或手机贴图只下载一次。
export function modelResource(entry, { tier, mobile }) {
  const high = tier === 'high';
  const slice = entry[high ? 'high' : 'lite'];
  const file = high ? (mobile && entry.mobile) || entry.file : 'lite/' + entry.file;
  return { path: slice?.pack ?? file, slice };
}

// 与三维代码同时下载。即使预取已完成，仍把同一份结果交给稍后启动的加载器。
export function primeAsset(url) {
  if (early.has(url)) return;
  const request = download(url, false);
  early.set(url, request);
  request.catch(() => early.delete(url)); // 失败后由正式请求接管
}

// 在加载器取走首屏的请求前保留完成信号。静态页、深处直达和首屏传输失败都不抢跑。
export function afterFirstRequests(run) {
  if (early.size) Promise.all(early.values()).then(run, () => {});
}

export function fetchAsset(url, retry = false) {
  const pending = early.get(url);
  early.delete(url);
  return !retry && pending ? pending : download(url, retry);
}

async function download(url, retry) {
  const mirror = !retry && mirrors.get(url);
  if (mirror && Date.now() >= resumeAt) {
    try {
      const bytes = await transfer(mirror.url, false, MIRROR_STALL_MS, {
        mode: 'cors', credentials: mirror.credentials, referrerPolicy: 'no-referrer', redirect: 'error',
      });
      // 读完再验，保留逐块计时。慢网持续收到数据时不丢弃已经下载的进度。
      const sum = await crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(sum), (x) => x.toString(16).padStart(2, '0')).join('');
      if (hex === mirror.sha) return bytes;
    } catch (error) {
      // 跨域或连接受限时短暂绕开广州，单个文件缺失不影响其他资源。
      if (error instanceof TypeError || error.name === 'AbortError') resumeAt = Date.now() + MIRROR_PAUSE_MS;
    }
  }
  return transfer(url, retry, STALL_MS);
}

async function transfer(url, retry, stall, options) {
  const controller = new AbortController();
  const timeout = () => setTimeout(() => controller.abort(), stall);
  let timer = timeout();
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, cache: retry ? 'reload' : 'default' });
    if (!response.ok) throw new Error(`资源请求失败 ${response.status} · ${url}`);
    const reader = response.body?.getReader?.();
    if (!reader) return await response.arrayBuffer();
    const chunks = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      clearTimeout(timer);
      timer = timeout();
      chunks.push(value);
      length += value.byteLength;
    }
    const result = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
    return result.buffer;
  } finally { clearTimeout(timer); }
}

// 包含解码步骤。断网、数据不完整和临时返回的错误页都能重试。
export async function retryAsset(load) {
  try { return await load(false); } catch {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    return load(true);
  }
}
