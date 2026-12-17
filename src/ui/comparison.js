// 静态阅读页先展示首帧和普通链接，只有用户主动播放时才给视频设置来源。
export function bindComparison(root, signal) {
  const clip = root.querySelector('.comparison');
  if (!clip) return;
  const play = clip.querySelector('.clip-play');
  const stills = [...clip.querySelectorAll('.clip-still')];
  const still = clip.querySelector('img');
  const frame = clip.querySelector('.clip-frame');
  const status = clip.querySelector('.clip-status');
  const options = clip.querySelector('fieldset');
  const result = clip.querySelector('.clip-result');
  const analysis = clip.querySelector('details');
  const video = document.createElement('video');
  video.hidden = true;
  video.controls = video.playsInline = video.muted = true;
  video.preload = 'none';
  video.setAttribute('aria-label', still.alt);
  frame.prepend(video);
  options.hidden = false;

  function showStill(index) {
    video.pause();
    video.hidden = true;
    still.src = stills[index].href;
    still.hidden = false;
    stills.forEach((a, i) => a.setAttribute('aria-current', String(i === index)));
    play.textContent = '播放对比';
  }
  function failed() {
    if (signal.aborted || video.hidden) return;
    showStill(0);
    status.textContent = '视频暂时无法播放。点「首帧」和「尾帧」也能对照观察。';
  }
  function handleLink(a, fn) {
    a.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      fn();
    }, { signal });
  }
  stills.forEach((a, i) => handleLink(a, () => showStill(i)));
  handleLink(play, () => {
    if (!video.paused) { video.pause(); return; }
    if (!video.src || video.error) video.src = play.href;
    else if (video.hidden || video.ended) video.currentTime = 0;
    video.poster = stills[0].href;
    video.hidden = false;
    still.hidden = true;
    stills.forEach((a) => a.removeAttribute('aria-current'));
    status.textContent = '';
    video.play().catch((e) => { if (e.name !== 'AbortError') failed(); });
  });
  video.addEventListener('play', () => { play.textContent = '暂停'; }, { signal });
  video.addEventListener('pause', () => {
    if (!video.hidden) play.textContent = video.ended ? '重新播放' : '继续播放';
  }, { signal });
  video.addEventListener('error', failed, { signal });

  options.addEventListener('click', (e) => {
    const choice = e.target.closest('button');
    if (!choice) return;
    for (const b of options.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === choice));
    result.textContent = choice.value === options.dataset.answer ? '答对了' : '再看看背景';
    analysis.open = true;
    analysis.querySelector('summary').scrollIntoView({ block: 'nearest' });
  }, { signal });
  signal.addEventListener('abort', () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
    still.hidden = false;
    still.src = stills[0].href;
    play.textContent = '播放对比';
    status.textContent = result.textContent = '';
    options.hidden = true;
    analysis.open = false;
    for (const b of options.querySelectorAll('button')) b.setAttribute('aria-pressed', 'false');
    stills.forEach((a, i) => a.setAttribute('aria-current', String(i === 0)));
  }, { once: true });
}
