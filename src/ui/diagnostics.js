import '../styles/diagnostics.css';
import { el } from './dom.js';
import { startup } from '../core/startup-trace.js';
import { TESTS, automaticTier, probeGraphics, buildReport, reportText } from './diagnostic-report.js';

const REFRESH_MS = 500;
const CONFIRM_MS = 2200;

function showSelection(text) {
  const box = el('dialog', 'diag-manual');
  const field = el('textarea');
  field.value = text;
  field.readOnly = true;
  field.setAttribute('aria-label', '诊断文字');
  const close = el('button', '', '完成');
  close.onclick = () => box.close();
  box.append(el('p', '', '已全选，请手动复制'), field, close);
  box.dataset.uiScroll = '';
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
  field.focus();
  field.select();
  field.setSelectionRange(0, text.length);
}

function reportSection([name, rows], i) {
  const section = el('details', 'diag-section');
  section.open = i === 1;
  const title = el('summary');
  const label = i === 1 ? 'WebGL2' : i === 2 ? 'UA' : rows[0][1];
  title.append(el('span', '', name), el('small', '', label));
  const list = el('dl');
  for (const [k, v] of rows) list.append(el('dt', '', k), el('dd', '', v));
  section.append(title, list);
  return section;
}

// 简洁的测试条只统计场景实际画出的帧。页面在等待资源或画布中断时也会刷新。
function watchTest(id, status) {
  let at = performance.now(), frames = 0;
  setInterval(() => {
    const now = performance.now();
    const count = startup?.frames || 0;
    const fps = Math.round((count - frames) * 1000 / (now - at));
    const data = startup?.data;
    const label = id === 'simple' ? '高清简测' : TESTS[id][0];
    const stage = data?.steps.at(-1)?.[0] || '正在准备';
    status.textContent = label + ' · ' + stage + ' · ' + fps + ' fps';
    at = now;
    frames = count;
  }, REFRESH_MS);
}

export function showDiagnostics(start) {
  document.title = '海景诊断';
  const root = el('main', 'diag');
  root.dataset.uiScroll = '';
  const panel = el('div', 'diag-content');
  const header = el('header');
  const copy = el('button', 'diag-copy', '复制诊断');
  copy.setAttribute('aria-live', 'polite');
  const intro = el('div');
  intro.append(el('h1', '', '海景诊断'), el('p', '', '仅在本机显示，由你复制分享。'));
  header.append(intro, copy);

  const controls = el('div', 'diag-picker');
  const list = el('select');
  list.setAttribute('aria-label', '测试画质');
  const action = el('button', '', '开始测试');
  const hint = el('p', 'diag-hint', '仅检测设备，未启动海景。每次测试一档。');
  controls.append(list, action);
  const info = el('div', 'diag-info');
  panel.append(header, controls, hint, info);
  root.append(panel);
  document.body.append(root);

  const gpu = probeGraphics();
  const auto = automaticTier(gpu);
  // 来测的多半是出过问题的设备。默认从最轻的流畅开始，由访客自己往上加。
  for (const [id, [label]] of Object.entries(TESTS)) {
    const option = el('option', '', label + (id === auto ? '（本机自动档）' : ''));
    option.value = id;
    list.append(option);
  }
  list.value = Object.keys(TESTS)[0];
  if (!gpu.webgl2) {
    list.disabled = action.disabled = true;
    hint.textContent = '未检测到 WebGL2，可直接复制诊断。';
  }

  let trial, notice;
  const status = el('span', 'diag-live');
  const report = () => buildReport(gpu, trial, status.textContent);
  function refresh() {
    const open = Array.from(info.children, item => item.open);
    const sections = report().map(reportSection);
    open.forEach((value, i) => { sections[i].open = value; });
    info.replaceChildren(...sections);
  }
  refresh();
  window.addEventListener('resize', refresh);
  copy.onclick = async () => {
    const text = reportText(report());
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = '已复制';
      clearTimeout(notice);
      notice = setTimeout(() => { copy.textContent = trial ? '复制' : '复制诊断'; }, CONFIRM_MS);
    } catch { showSelection(text); }
  };

  action.onclick = () => {
    trial = list.value;
    action.disabled = true;
    window.removeEventListener('resize', refresh);
    // 返回诊断时重新打开轻量页，卸载整个场景，不在同一页面连续创建多个上下文。
    history.replaceState(null, '', '?diag');
    const back = el('a', '', '结束');
    back.href = '?diag';
    back.onclick = (event) => { event.preventDefault(); location.replace('?diag'); };
    root.className = 'diag-bar';
    clearTimeout(notice);
    copy.textContent = '复制';
    status.textContent = '正在准备';
    root.replaceChildren(status, copy, back);
    document.getElementById('loader').hidden = false;
    document.body.className = 'is-loading';
    watchTest(trial, status);
    start({ id: trial, params: new URLSearchParams(TESTS[trial][1]) });
  };
}
