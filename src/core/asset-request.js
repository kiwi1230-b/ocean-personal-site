// 三维资源共用的请求。连续很久没有数据才中止，不用固定的总时长截断慢速下载。
const STALL_MS = 25000;
const RETRY_MS = 450;

export async function fetchAsset(url, retry = false) {
  const controller = new AbortController();
  const timeout = () => setTimeout(() => controller.abort(), STALL_MS);
  let timer = timeout();
  try {
    const response = await fetch(url, { signal: controller.signal, cache: retry ? 'reload' : 'default' });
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
