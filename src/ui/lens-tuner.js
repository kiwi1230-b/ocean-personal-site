// 仅从本地开发入口加载。拖动只改镜片参数，松手后把选值留在当前网址。
import { edgeIOR, lensStrength, MAX_IOR } from '../core/lens.js';
import { el } from './dom.js';
import '../styles/lens-tuner.css';

const STEP = 0.01;

export function createLensTuner(root, quality, onChange) {
  const box = el('div', 'lens-tuner');
  box.dataset.uiScroll = '';
  const label = el('label', '', '折射率');
  const input = el('input');
  input.id = label.htmlFor = 'lens-ior';
  input.type = 'range';
  input.min = '1';
  input.max = String(MAX_IOR);
  input.step = String(STEP);
  input.value = edgeIOR(quality.mobile, new URLSearchParams(location.search).get('ior')).toFixed(2);
  const number = el('output');
  number.htmlFor.add(input.id);
  const reset = el('button', '', '复位');
  const standard = edgeIOR(quality.mobile);
  reset.type = 'button';
  reset.title = `恢复默认折射率 ${standard.toFixed(2)}`;
  reset.setAttribute('aria-label', reset.title);

  function display() {
    const index = input.valueAsNumber;
    number.value = index.toFixed(2);
    input.style.setProperty('--fill', `${100 * (index - 1) / (MAX_IOR - 1)}%`);
    const calm = quality.reducedMotion ? '，减少动态效果已开启' : '';
    input.setAttribute('aria-valuetext', number.value + calm);
  }
  function apply() {
    onChange(lensStrength(quality.mobile, quality.reducedMotion, input.valueAsNumber));
    display();
  }
  function syncUrl() {
    const url = new URL(location.href);
    if (input.valueAsNumber === standard) url.searchParams.delete('ior');
    else url.searchParams.set('ior', number.value);
    history.replaceState(history.state, '', url.href);
  }
  input.addEventListener('input', apply);
  input.addEventListener('change', syncUrl);
  reset.addEventListener('click', () => {
    input.value = String(standard);
    apply();
    syncUrl();
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') event.target.blur();
  });
  display();
  box.append(label, input, number, reset);
  root.append(box);
}
