// 三个作品分类页共用查看器。沿用原有缩略图和地址，用原生对话框隔离背景并归还焦点。
const videoDialog = document.getElementById('videoModal');
const video = document.getElementById('modalVideo');
const loading = document.getElementById('modalLoading');
const imageDialog = document.getElementById('lightboxModal');
const image = document.getElementById('lightboxImg');

for (const dialog of [videoDialog, imageDialog]) {
  dialog.querySelector('.modal-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

function openVideo(src) {
  loading.style.display = 'flex';
  loading.textContent = '加载中…';
  videoDialog.showModal();
  video.src = src;
  video.oncanplay = () => {
    video.oncanplay = null;
    loading.style.display = 'none';
    video.play().catch(() => {});
  };
}
video.addEventListener('error', () => { loading.textContent = '播放失败，请稍后再试'; });
videoDialog.addEventListener('close', () => {
  video.oncanplay = null;
  video.pause();
  video.removeAttribute('src');
  video.load();
});

function openLightbox(src) {
  image.src = src;
  image.alt = document.activeElement.getAttribute('aria-label') || '作品大图';
  imageDialog.showModal();
}
imageDialog.addEventListener('close', () => image.removeAttribute('src'));

// 图库原有点击处理仍负责打开对应资源。使用产品组和组内序号区分无标题图片。
for (const grid of document.querySelectorAll('.masonry')) {
  const group = grid.closest('.project-group')?.querySelector('.project-label')?.textContent.trim();
  let index = 0;
  for (const item of grid.querySelectorAll('.masonry-item')) {
    const meta = item.querySelector('.video-meta')?.textContent.trim();
    const label = meta ? '播放视频，' + meta : (group || '作品') + '，查看图片 ' + (++index);
    item.tabIndex = 0;
    item.setAttribute('role', 'button');
    item.setAttribute('aria-label', label);
    item.setAttribute('aria-haspopup', 'dialog');
  }
  grid.addEventListener('click', (e) => {
    e.target.closest('.masonry-item')?.focus({ preventScroll: true });
  }, true);
  grid.addEventListener('keydown', (e) => {
    if (!e.target.matches('.masonry-item') || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (!e.repeat) e.target.click();
  });
}

const toggle = document.querySelector('.nav-toggle');
const links = document.querySelector('.nav-links');
function toggleMenu(open) {
  links.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', String(open));
}
toggle.addEventListener('click', () => toggleMenu(!links.classList.contains('open')));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !links.classList.contains('open')) return;
  toggleMenu(false);
  toggle.focus();
});
function dismissMenu(e) {
  if (!e.target.closest('nav') && links.classList.contains('open')) toggleMenu(false);
}
document.addEventListener('focusin', dismissMenu);
document.addEventListener('pointerdown', dismissMenu);
