// 海浪和气泡都在设备上合成。只有缺少或无法启动 Web Audio 时才生成可由媒体元素播放的 WAV。
const RATE = 24000;
const LOOP_SECONDS = 16;
const HEADER = 44;
const BLIPS = [0.06, 0.19, 4.3, 4.41, 4.55, 10.1, 10.24];
const BLEND_SECONDS = 0.04;

export function fillWaterNoise(data, sampleRate = 0) {
  let last = 0;
  function sample() {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    return last * 3.5;
  }
  for (let i = 0; i < data.length; i++) data[i] = sample();
  // Web Audio 的短循环首尾要连续。沿着末尾的噪声再走一小段，平滑混回开头，避免每圈突跳。
  const blend = Math.min(data.length, Math.round(sampleRate * BLEND_SECONDS));
  for (let i = 0; i < blend; i++) {
    const mix = 0.5 - 0.5 * Math.cos(Math.PI * i / blend);
    data[i] = (i ? sample() : data[data.length - 1]) * (1 - mix) + data[i] * mix;
  }
}

// 复现气泡的上扬音高和短衰减，避免在手机上单独下载音频。
function addBlip(data, start, volume) {
  let phase = 0;
  const frequency = 400 + Math.random() * 400;
  const offset = Math.round(start * RATE);
  for (let i = 0; i < RATE * 0.1; i++) {
    const t = i / RATE;
    phase += 2 * Math.PI * frequency * 2.2 ** Math.min(1, t / 0.07) / RATE;
    const envelope = t < 0.01 ? t / 0.01 : Math.exp(-60 * (t - 0.01));
    data[offset + i] += Math.sin(phase) * envelope * volume * 0.12;
  }
}

export function seaWave(volume, bubblesOnly = false) {
  const data = new Float32Array(RATE * (bubblesOnly ? 0.36 : LOOP_SECONDS));
  if (!bubblesOnly) {
    fillWaterNoise(data);
    let filtered = 0;
    for (let i = 0; i < data.length; i++) {
      filtered += 0.14 * (data[i] - filtered);
      const swell = 0.6 + 0.35 * Math.sin(2 * Math.PI * i / (RATE * 8));
      const fade = Math.min(1, i / 600, (data.length - 1 - i) / 600);
      data[i] = filtered * swell * fade * volume;
    }
  }
  for (const t of bubblesOnly ? BLIPS.slice(0, 2) : BLIPS) addBlip(data, t, volume);

  const bytes = new ArrayBuffer(HEADER + data.length * 2);
  const view = new DataView(bytes);
  const tag = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, bytes.byteLength - 8, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM，单声道，16 位
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, bytes.byteLength - HEADER, true);
  for (let i = 0; i < data.length; i++) {
    const sample = Math.min(1, Math.max(-1, data[i]));
    view.setInt16(HEADER + i * 2, Math.round(32767 * sample), true);
  }
  return new Blob([bytes], { type: 'audio/wav' });
}
