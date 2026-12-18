// 默认静音。记住的是访客的选择，开关显示的则是浏览器实际播放状态。
import { el } from './dom.js';
import { fillWaterNoise, seaWave } from './sea-wave.js';
import { monitorWater, watchPlayback } from './audio-watch.js';

const STORAGE_KEY = 'ocean-sound';
const VOLUME = 0.5; // 总音量
const BLIP_INTERVAL = [3, 8]; // 环境气泡声间隔（秒）
const START_LIMIT = 1800;
const CHECK_MS = 80;
const RETRY_COOLDOWN = 15000; // 连续两条通道停摆时交给访客重试，不循环抢占系统音频。

function noiseBuffer(ctx, seconds = 3) {
  const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  fillWaterNoise(buf.getChannelData(0), ctx.sampleRate);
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
  return { master, lowpass, hasSignal: monitorWater(ctx, master), cutoff: 500 };
}

export function createSound(root, mobile = false) {
  let ctx = null;
  let graph = null;
  let track, effect, previousSession;
  const ios = mobile && (/iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
  let preferMedia = ios;
  let wanted = false;
  try { wanted = localStorage.getItem(STORAGE_KEY) === 'on'; } catch { /* 禁止存储时默认静音 */ }
  let playing = false, starting = false, failed = false;
  let attempt = 0, timer, stopWatch;
  let retryAfter = 0;
  let nextBlip = 0;

  const button = el('button', 'sound-button');
  button.type = 'button';
  button.setAttribute('aria-label', '海浪和气泡声');
  root.appendChild(button);
  const render = () => {
    const label = playing ? '声音开' : starting ? '开启中' : failed ? '点按重试' : wanted ? '点按开声' : '开启声音';
    button.textContent = '♪ ' + label;
    button.setAttribute('aria-pressed', String(playing));
    button.setAttribute('aria-busy', String(starting));
  };

  // iOS 支持时将主动开启的海声设为媒体播放，离开页面和关声时归还原来的会话。
  function mediaSession(enable) {
    if (!mobile) return;
    try {
      const session = navigator.audioSession;
      if (!session) return;
      if (enable) {
        previousSession ??= session.type;
        if (session.type !== 'playback') session.type = 'playback';
        return session.type === 'playback';
      } else if (!enable && previousSession !== undefined) {
        if (session.type === 'playback') session.type = previousSession;
        previousSession = undefined;
      }
    } catch { /* 部分内置浏览器没有开放会话设置 */ }
  }

  function pause() {
    attempt++;
    clearTimeout(timer);
    stopWatch?.();
    stopWatch = null;
    playing = starting = false;
    if (graph) {
      graph.master.gain.cancelScheduledValues(ctx.currentTime);
      graph.master.gain.value = 0;
      if (ctx.state === 'running') ctx.suspend?.()?.catch(() => {});
    }
    track?.pause();
    effect?.pause();
    mediaSession(false);
    render();
  }

  function makeTrack(short = false) {
    const audio = new Audio(URL.createObjectURL(seaWave(VOLUME, short)));
    audio.loop = !short;
    audio.playsInline = true;
    return audio;
  }

  function interrupted() {
    if (playing && (ctx ? ctx.state !== 'running' : track.paused)) pause();
  }

  function discardContext() {
    if (!ctx) return;
    ctx.removeEventListener?.('statechange', interrupted);
    if (ctx.state !== 'closed') ctx.close?.()?.catch(() => {});
    ctx = graph = null;
  }

  function discardMedia() {
    if (!track) return;
    track.removeEventListener('pause', interrupted);
    track.removeEventListener('error', stalled);
    track.removeEventListener('ended', stalled);
    URL.revokeObjectURL(track.src);
    if (effect) URL.revokeObjectURL(effect.src);
    track = effect = null;
  }

  // 卡住的播放器即使再调用 play 也可能没有声音。先关闭它，再尝试另一条通道。
  function stalled() {
    if (!playing) return;
    const wasWebAudio = !!ctx;
    pause();
    discardContext();
    discardMedia();
    if (!wanted || document.hidden) return;
    const now = performance.now();
    if (now < retryAfter) {
      failed = true;
      render();
      return;
    }
    retryAfter = now + RETRY_COOLDOWN;
    preferMedia = wasWebAudio;
    start(false, wasWebAudio);
  }

  // 必须在点击或触摸完成的同一次回调里请求播放，不能先等网络或计时器。
  function start(gesture = true, useTrack = false) {
    if (!wanted || starting || playing || document.hidden) return;
    if (gesture) retryAfter = 0;
    const id = ++attempt;
    starting = true;
    failed = false;
    render();
    // 部分 iPhone 内置浏览器没有会话接口，此时先用原生媒体通道播放水声。
    const managedSession = mediaSession(true);
    const nativeFirst = useTrack || (!managedSession && preferMedia);
    const AudioEngine = window.AudioContext || window.webkitAudioContext;
    if (ctx?.state === 'closed') discardContext();
    if (!nativeFirst && !track && !ctx && AudioEngine) {
      try {
        ctx = new AudioEngine(mobile ? { latencyHint: 'playback' } : undefined);
        graph = buildGraph(ctx);
        ctx.addEventListener('statechange', interrupted);
      } catch { discardContext(); }
    }

    const fail = () => {
      if (id !== attempt || !starting) return;
      failed = gesture;
      pause();
      // 备用媒体也被拒绝后，下一次主动点击应能从头尝试两种通道，不能一直复用出错的播放器。
      if (!ctx) {
        if (gesture && AudioEngine) preferMedia = false;
        discardMedia();
      }
    };
    // 部分内置浏览器的 resume() 既不报错也不完成。时钟确实前进后再显示已开启。
    function confirm(player, initialTime, deadline = performance.now() + START_LIMIT) {
      if (id !== attempt || !starting) return;
      const ready = ctx ? ctx.state === 'running' : !player.paused;
      if (ready && Number.isFinite(player.currentTime) && player.currentTime !== initialTime) {
        playing = true;
        starting = false;
        if (graph) {
          graph.master.gain.setTargetAtTime(VOLUME, ctx.currentTime, 0.06);
          bubbles(2);
          nextBlip = 0;
        }
        stopWatch = watchPlayback(player, graph?.hasSignal, stalled);
        render();
      } else if (performance.now() >= deadline) {
        if (ctx && gesture) playTrack();
        else fail();
      } else timer = setTimeout(() => confirm(player, initialTime, deadline), CHECK_MS);
    }
    const playTrack = () => {
      if (id !== attempt || !starting) return;
      clearTimeout(timer);
      discardContext();
      try {
        if (!track) {
          track = makeTrack();
          track.addEventListener('pause', interrupted);
          track.addEventListener('error', stalled);
          track.addEventListener('ended', stalled);
        }
        const time = track.currentTime;
        track.play()?.catch(fail);
        confirm(track, time);
      } catch { fail(); }
    };
    if (!ctx) return playTrack();
    try {
      const time = ctx.currentTime;
      if (ctx.state !== 'running') {
        const current = ctx;
        ctx.resume().catch(() => {
          if (current !== ctx) return;
          if (gesture) playTrack();
          else fail();
        });
      }
      confirm(ctx, time);
    } catch { playTrack(); }
  }

  button.addEventListener('click', () => {
    wanted = !(playing || starting);
    failed = false;
    try { localStorage.setItem(STORAGE_KEY, wanted ? 'on' : 'off'); } catch { /* 只在本次访问生效 */ }
    if (wanted) start();
    else pause();
  });
  // 手机按下手指时可能还没有播放许可。保留后续手势的恢复机会，跳过开关自己的触摸事件。
  const activate = (event) => {
    if (!wanted || playing || starting || failed || event.target === button) return;
    if (event.type === 'pointerdown' && event.pointerType !== 'mouse') return;
    start();
  };
  for (const type of ['pointerdown', 'touchend', 'click', 'keydown', 'wheel']) {
    window.addEventListener(type, activate, { capture: true, passive: true });
  }
  const restore = () => {
    if ((ctx || track) && !failed) start(false);
  };
  document.addEventListener('visibilitychange', () => document.hidden ? pause() : restore());
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', restore);
  render();

  // 一串气泡"咕噜"声：几个快速上扬的正弦音
  const bubbles = (count = 3) => {
    if (!playing) return;
    if (track) {
      try {
        effect ??= makeTrack(true);
        effect.currentTime = 0;
        effect.play()?.catch(() => {});
      } catch { /* 不影响环境声 */ }
      return;
    }
    if (ctx.state !== 'running') return;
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
      if (!ctx || !playing) return;
      // 区域内光照大多恒定，只在目标频率变化时更新滤波器。
      const cutoff = 180 + 420 * light;
      if (Math.abs(cutoff - graph.cutoff) >= 1) {
        graph.cutoff = cutoff;
        graph.lowpass.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.5);
      }
      if (!nextBlip || time > nextBlip) {
        if (nextBlip) bubbles(2 + Math.floor(Math.random() * 3));
        nextBlip = time + BLIP_INTERVAL[0] + Math.random() * (BLIP_INTERVAL[1] - BLIP_INTERVAL[0]);
      }
    },
  };
}
