// 有些内置浏览器会保留 running 状态，但播放时钟或输出已停。独立于海景帧率检查。
const CHECK_MS = 650;
const MISSES = 3;
const SILENCE = 0.00001;

// 只检查本站合成的海浪总线，既不采集麦克风，也不保存音频。
export function monitorWater(ctx, master) {
  if (!ctx.createAnalyser) return;
  const meter = ctx.createAnalyser();
  if (!meter.getFloatTimeDomainData) return;
  meter.fftSize = 256;
  master.connect(meter);
  const samples = new Float32Array(meter.fftSize);
  return () => {
    meter.getFloatTimeDomainData(samples);
    for (const value of samples) if (Math.abs(value) > SILENCE) return true;
    return false;
  };
}

export function watchPlayback(player, signal, stalled) {
  let time = player.currentTime;
  let misses = 0;
  let lastActive = performance.now();
  let timer = setTimeout(check, CHECK_MS);
  function check() {
    const now = player.currentTime;
    // 循环越过结尾时，时间会回到起点，也属于正常播放。
    const advancing = Number.isFinite(now) && now !== time;
    time = now;
    if (advancing && (!signal || signal())) {
      misses = 0;
      lastActive = performance.now();
    } else if (++misses >= MISSES || performance.now() - lastActive >= CHECK_MS * MISSES) {
      // 画布重建时主线程可能忙过几个检查间隔，不用从恢复的这一帧重新计时。
      return stalled();
    }
    timer = setTimeout(check, CHECK_MS);
  }
  return () => clearTimeout(timer);
}
