// 手机地址栏伸缩会连续改变可视高度。镜头比例始终跟手，只在高度稳定后重建整套绘制缓冲。
const RESIZE_DELAY = 140;

export function watchViewport(target, mobile, project, commit) {
  let width = target.innerWidth, height = target.innerHeight, ratio = target.devicePixelRatio;
  let bufferHeight = height, timer;
  function apply() {
    bufferHeight = height;
    commit();
  }
  target.addEventListener('resize', () => {
    const { innerWidth: w, innerHeight: h, devicePixelRatio: dpr } = target;
    if (!w || !h || (w === width && h === height && dpr === ratio)) return;
    const onlyHeight = w === width && dpr === ratio;
    width = w;
    height = h;
    ratio = dpr;
    project(w / h);
    clearTimeout(timer);
    if (!mobile || !onlyHeight) apply();
    else if (height !== bufferHeight) timer = setTimeout(apply, RESIZE_DELAY);
  });
}
