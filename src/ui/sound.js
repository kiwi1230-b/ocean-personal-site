// 声音：用 Web Audio 实时合成海浪低鸣与气泡声（不需要音频文件）。默认静音，右上角开关，选择会被记住
import { el } from './dom.js';

const STORAGE_KEY = 'ocean-sound';
const VOLUME = 0.5; // 总音量
const BLIP_INTERVAL = [3, 8]; // 环境气泡声间隔（秒）

function noiseBuffer(ctx, seconds = 3) {
  const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; // 褐噪声：低沉的水流声
    data[i] = last * 3.5;
  }
  return buf;
}

// 搭建音频图：褐噪声 → 低通 → 随"浪涌"起伏的音量 → 总音量
function buildGraph(ctx) {
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);

  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 500;
  const swell = ctx.createGain();
  swell.gain.value = 0.6;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.12; // 约 8 秒一次浪涌
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.35;
  lfo.connect(lfoDepth).connect(swell.gain);
  src.connect(lowpass).connect(swell).connect(master);
  src.start();
  lfo.start();
  return { master, lowpass };
}

export function createSound(root) {
  let ctx = null;
  let graph = null;
  let on = false;
  try { on = localStorage.getItem(STORAGE_KEY) === 'on'; } catch { /* 禁止存储时默认静音 */ }
  let nextBlip = 0;

  const button = el('button', 'sound-button');
  root.appendChild(button);
  const render = () => {
    button.textContent = on ? '♪ 声音开' : '♪ 声音关';
    button.setAttribute('aria-pressed', String(on));
  };

  const ensure = () => {
    if (!ctx) {
      ctx = new AudioContext();
      graph = buildGraph(ctx);
    }
    if (ctx.state === 'suspended') ctx.resume();
  };

  const apply = () => {
    if (!ctx) return;
    graph.master.gain.setTargetAtTime(on ? VOLUME : 0, ctx.currentTime, 0.4);
  };

  button.addEventListener('click', () => {
    on = !on;
    try { localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off'); } catch { /* 只在本次访问生效 */ }
    if (on) ensure();
    apply();
    render();
  });
  // 上次是开着的：浏览器要求用户先交互，第一次点击或滚动后再开始播放
  if (on) {
    const start = () => { ensure(); apply(); };
    window.addEventListener('pointerdown', start, { once: true });
    window.addEventListener('wheel', start, { once: true, passive: true });
  }
  render();

  // 一串气泡"咕噜"声：几个快速上扬的正弦音
  const bubbles = (count = 3) => {
    if (!on || !ctx || ctx.state !== 'running') return;
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * (0.06 + Math.random() * 0.08);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const f = 350 + Math.random() * 500;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 2.2, t + 0.07);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(g).connect(graph.master);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  };

  return {
    bubbles,
    // 越深越闷（低通频率降低），并偶尔冒出环境气泡声
    update(light, time) {
      if (!ctx || !on) return;
      graph.lowpass.frequency.setTargetAtTime(180 + 420 * light, ctx.currentTime, 0.5);
      if (time > nextBlip) {
        bubbles(2 + Math.floor(Math.random() * 3));
        nextBlip = time + BLIP_INTERVAL[0] + Math.random() * (BLIP_INTERVAL[1] - BLIP_INTERVAL[0]);
      }
    },
  };
}
