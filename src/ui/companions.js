// 仅预览桌宠的短句，不收集输入、不连接聊天服务。
import { el } from './dom.js';

export function bindCompanions(root, signal) {
  const figure = root.querySelector('.pet-preview');
  if (!figure) return;
  const initial = figure.cloneNode(true);
  const scene = figure.querySelector('.pet-stage');
  const [speaker, quote] = scene.querySelector('.pet-voice').children;
  const photos = [...scene.querySelectorAll('.pet-pair img')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let wave;
  figure.querySelector('figcaption span').hidden = false;
  const buttons = photos.map((image, index) => {
    const lines = JSON.parse(image.dataset.lines);
    let turn = index === 0 ? 1 : 0;
    const button = el('button', 'pet-person');
    button.type = 'button';
    button.setAttribute('aria-label', `和${image.alt}打招呼`);
    button.setAttribute('aria-pressed', String(index === 0));
    image.replaceWith(button);
    button.append(image);
    button.addEventListener('click', () => {
      scene.classList.toggle('is-right', index === 1);
      for (const item of buttons) item.setAttribute('aria-pressed', String(item === button));
      speaker.textContent = image.alt;
      quote.textContent = lines[turn++ % lines.length];
      wave?.cancel();
      if (!reduce.matches) {
        wave = image.animate([
          { transform: 'translateY(0)' },
          { transform: 'translateY(-5%) rotate(-2deg)' },
          { transform: 'translateY(0)' },
        ], { duration: 380, easing: 'ease-out' });
      }
    }, { signal });
    return button;
  });
  signal.addEventListener('abort', () => {
    wave?.cancel();
    figure.replaceWith(initial);
  }, { once: true });
}
