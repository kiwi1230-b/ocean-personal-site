import test from 'node:test';
import assert from 'node:assert/strict';
import { createSound } from '../../src/ui/sound.js';
import { seaWave } from '../../src/ui/sea-wave.js';

test('海声与短气泡能独立生成为带实际信号的单声道 WAV', async () => {
  for (const short of [true, false]) {
    const blob = seaWave(0.5, short);
    const bytes = Buffer.from(await blob.arrayBuffer());
    assert.equal(blob.type, 'audio/wav');
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 8, 16), 'WAVEfmt ');
    assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
    assert.equal(bytes.readUInt16LE(22), 1);
    assert.equal(bytes.readUInt16LE(34), 16);
    assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset + 44, (bytes.length - 44) / 2);
    assert.equal(pcm.length / bytes.readUInt32LE(24), short ? 0.36 : 16);
    assert(pcm.some((v) => v > 500) && pcm.some((v) => v < -500));
    assert.equal(pcm.at(-1), 0);
  }
});

function phone(t, stored = 'off', mobile = true) {
  const win = new EventTarget(), doc = new EventTarget(), button = new EventTarget();
  const session = { type: 'auto' }, players = [];
  button.setAttribute = (name, value) => { button[name] = value; };
  doc.createElement = () => button;
  class Audio extends EventTarget {
    paused = true;
    currentTime = 0;
    constructor(src) {
      super();
      this.src = src;
      players.push(this);
      t.after(() => URL.revokeObjectURL(src));
    }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  const localStorage = { getItem: () => stored, setItem: (_, value) => { stored = value; } };
  const navigator = { userAgent: 'iPhone', audioSession: session };
  for (const [key, value] of Object.entries({ window: win, document: doc, navigator, Audio, localStorage })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sound = createSound({ appendChild() {} }, mobile);
  const tap = () => button.dispatchEvent(new Event('click'));
  const advance = () => { players[0].currentTime += 0.1; t.mock.timers.tick(100); };
  return { win, doc, button, session, players, sound, tap, advance };
}

test('缺少 Web Audio 时只在实际播放后显示开启，水声和点按气泡一起静音', (t) => {
  const { button, players, session, sound, tap, advance } = phone(t);
  assert.equal(players.length, 0);
  tap();
  assert.equal(button['aria-pressed'], 'false');
  assert.equal(players[0].loop, true);
  advance();
  assert.equal(button['aria-pressed'], 'true');
  assert.equal(session.type, 'playback');
  sound.bubbles();
  assert.equal(players[1].loop, false);
  tap();
  assert(players.every((p) => p.paused));
  assert.equal(session.type, 'auto');
  assert.equal(button['aria-pressed'], 'false');
});

test('记住的开启偏好等待触摸完成，切后台会暂停，回前台继续，手动关声后不自动重开', (t) => {
  const { win, doc, button, players, tap, advance } = phone(t, 'on');
  win.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
  assert.equal(players.length, 0);
  win.dispatchEvent(new Event('touchend'));
  advance();
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert(players[0].paused);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  advance();
  assert.equal(button['aria-pressed'], 'true');
  tap();
  win.dispatchEvent(new Event('touchend'));
  assert(players[0].paused);
  assert.equal(players.length, 1);
});

test('播放遭拒时可再次点按，启动中关声后迟到的播放进度不能把开关改回去', async (t) => {
  const { button, session, tap, advance } = phone(t);
  t.mock.method(Audio.prototype, 'play', () => Promise.reject(new Error('禁止播放')), { times: 1 });
  tap();
  await Promise.resolve();
  assert.match(button.textContent, /重试/);
  assert.equal(session.type, 'auto');
  tap();
  assert.equal(button['aria-busy'], 'true');
  tap();
  advance();
  assert.equal(button['aria-pressed'], 'false');
  assert.equal(button['aria-busy'], 'false');
});

test('桌面两种播放通道都被拒绝后，主动重试会重新尝试 Web Audio', async (t) => {
  const { win, button, tap, players } = phone(t, 'off', false);
  let attempts = 0;
  win.AudioContext = class {
    constructor() { attempts++; throw new Error('暂时不可用'); }
  };
  t.mock.method(Audio.prototype, 'play', () => Promise.reject(new Error('媒体受限')), { times: 1 });
  tap();
  await Promise.resolve();
  assert.match(button.textContent, /重试/);
  tap();
  assert.equal(attempts, 2);
  assert.equal(players[0].paused, true);
  players.at(-1).currentTime = 0.1;
  t.mock.timers.tick(100);
  assert.equal(button['aria-pressed'], 'true');
});
