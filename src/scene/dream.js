// 发光对象随机出现，内容顺着下潜方向展开，同一处可以反复读。
import { world } from '../core/zones.js';
import { smoothstep } from '../core/env.js';
import { TAP_DISTANCE } from '../core/pointer.js';
import { createDreamReader } from '../ui/dream-reader.js';
import { chooseHost, createDreamLight, locate } from './dream-host.js';

const START = 24;
const END_MARGIN = 14;
const FADE = 0.8;
const WAIT = 1.8;
const MAX_SPEED = 18;
const DURATION = [10, 17];
const HOVER_LIGHT = 1.15;
const PULSE = 0.11;
const TAP_HOLD = 450; // 已经按下时给手指留一点抬起的时间，避免鱼恰好游离热区

export function createDream(book, { fish, plants, halo, quality, startAt, sections, readerOptions }) {
  const isText = (s) => typeof s === 'string' && s.trim();
  if (!isText(book?.title) || !Array.isArray(book.scenes) || !book.scenes.length ||
    !book.scenes.every((s) => isText(s?.title) && Array.isArray(s.paragraphs) && s.paragraphs.length && s.paragraphs.every(isText))) {
    throw new Error('试读稿需要标题，每一段都要有小标题和正文。');
  }
  const end = (world.zones.find((z) => z.id === 'abyss')?.start ?? world.length) - END_MARGIN;
  const span = (end - START) / book.scenes.length;
  let view = 0;
  if (Number.isInteger(startAt) && startAt > 0 && startAt <= book.scenes.length) {
    view = START + (startAt - 0.5) * span;
    // 直达镜头避开已有的站点大标题。正常潜水没有任何额外停靠点。
    const nearby = sections.find((s) => Math.abs(view - s.distance) < 10);
    if (nearby) view = nearby.distance + (view < nearby.distance ? -10.6 : 10.6);
  }
  const reader = createDreamReader(book, { fullscreen: quality.mobile, ...readerOptions });
  const light = createDreamLight(halo, quality);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dream-host';
  button.hidden = true;
  button.setAttribute('aria-haspopup', 'dialog');
  document.getElementById('labels').append(button);
  let host, page, lastPlant, born = 0, expires = 0, ready = 0;
  let down;
  button.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, host, at: performance.now() };
    button.setPointerCapture(e.pointerId);
  });
  button.addEventListener('pointermove', (e) => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_DISTANCE) down = null;
  });
  button.addEventListener('pointercancel', () => { down = null; });
  button.addEventListener('click', (e) => {
    if (!host || (e.detail && host !== down?.host)) return;
    down = null;
    reader.read(page);
  });

  return {
    object: light.object,
    view,
    get isOpen() { return reader.isOpen; },
    update(dt, ctx) {
      if (reader.isOpen) return;
      const { time, travel } = ctx;
      const d = travel.distance;
      const available = !ctx.panelOpen && d >= START && d < end && Math.abs(travel.velocity) < MAX_SPEED &&
        !document.querySelector('body.is-loading, .station-label.is-arrived, .toc.is-open, .veil.is-on');
      if (down && performance.now() - down.at >= TAP_HOLD) down = null;
      const engaged = host && (down || button.matches(':focus-visible') || (!quality.mobile && button.matches(':hover')));
      if (engaged) expires = Math.max(time + FADE + 2, expires);
      if (host && (!available || time > expires || !locate(host, ctx))) {
        if (down && available) return;
        ready = time + (time > expires ? WAIT + Math.random() * 2 : 0.4);
        host = down = null;
        ctx.pointer.litFish = null;
        button.hidden = true;
        light.update(null, 0);
      }
      if (!host && available && time >= ready) {
        // 偏向与上一次不同的生物，但不规定下一次一定轮到谁。
        const preferPlant = Math.random() < (lastPlant === undefined ? 0.5 : lastPlant ? 0.3 : 0.7);
        host = chooseHost(fish, plants, ctx, preferPlant);
        ready = time + 0.75;
        if (!host) return;
        lastPlant = host.plant;
        ctx.pointer.litFish = host.plant ? null : host.origin;
        born = time;
        expires = time + DURATION[0] + Math.random() * (DURATION[1] - DURATION[0]);
        page = Math.floor((d - START) / span);
        button.setAttribute('aria-label', `阅读《${book.title}》· ${book.scenes[page].title}`);
      }
      if (!host) return;
      const k = host.visibility * smoothstep(0, host.plant ? FADE : FADE * 0.55, time - born) * smoothstep(0, FADE, expires - time);
      const breath = ctx.reducedMotion ? 1 : 0.9 + PULSE * Math.sin((time - born) * 2.45);
      light.update(host, k * (engaged ? HOVER_LIGHT : breath));
      const w = Math.max(54, host.pixels * (host.plant ? 0.65 : 1.15));
      const h = Math.max(54, host.pixels * (host.plant ? 1.03 : 0.8));
      const x = (host.screen.x + 1) * innerWidth / 2;
      const y = (1 - host.screen.y) * innerHeight / 2;
      button.hidden = !down && k < 0.18;
      button.style.width = w + 'px';
      button.style.height = h + 'px';
      button.style.transform = `translate3d(${x - w / 2}px,${y - h / 2}px,0)`;
    },
  };
}
