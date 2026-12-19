// 入口：组装场景、主循环
import * as THREE from 'three';
import { shared, updateEnvironment, depthFactor, baseHeight } from './core/env.js';
import { lookFocus } from './core/look.js';
import { launchQuality as quality, createFpsGuard, pixelLimit } from './core/quality.js';
import { drawingOptions } from './core/graphics-session.js';
import { startup } from './core/startup-trace.js';
import { DetailView } from './core/distance-detail.js';
import { patchSettings } from './core/material-patch.js';
import { Travel, isSceneKey } from './core/travel.js';
import { resumeDistance, trackDive } from './core/dive-position.js';
import { watchViewport } from './core/viewport.js';
import { Pointer } from './core/pointer.js';
import { createCameraRig } from './core/camera-rig.js';
import { createPostFX, applyDirectGrade } from './core/postfx.js';
import { createDirectLens } from './core/direct-lens.js';
import { createLensDust } from './core/lens-dust.js';
import { createWaterVolume } from './scene/surface.js';
import { createSeabed } from './scene/seabed.js';
import { createReef } from './scene/reef.js';
import { createAbyssGlow } from './scene/abyss-glow.js';
import { createFinale } from './scene/finale.js';
import { createPlants } from './scene/plants.js';
import { createProps, propFootprints } from './scene/props.js';
import { buildZoneLayout } from './core/zones.js';
import { createHero } from './ui/hero.js';
import { createEnding } from './ui/ending.js';
import { createDiveLog } from './ui/divelog.js';
import { createProgress } from './core/progress.js';
import { createPearls } from './scene/pearls.js';
import { createGodRays } from './scene/godrays.js';
import { createParticles } from './scene/particles.js';
import { createBubbles } from './scene/bubbles.js';
import { createStations, haloTexture } from './scene/stations.js';
import { createDream } from './scene/dream.js';
import { book, bookmark } from './ui/dream-book.js';
import { loadContent } from './content/loader.js';
import { createRouter } from './ui/router.js';
import { createPanel } from './ui/panel.js';
import { createDepthGauge, depthLabel } from './ui/depth-gauge.js';
import { createToc } from './ui/toc.js';
import { createVeil } from './ui/veil.js';
import { createSound } from './ui/sound.js';
import { createQualityMenu, restoreDistance, showSaferPicture } from './ui/quality-menu.js';
import { watchGraphics } from './ui/graphics-recovery.js';
import { createLoader } from './ui/loader.js';
import { loadModels, registerModels } from './core/models.js';
import { surfaceReadable, surfaceTextures } from './core/textures.js';
import modelFiles, { shore } from 'virtual:ocean-assets';
import { createModelWarmup, nextStartupFrame } from './core/model-warmup.js';
import { startupMaterials } from './core/startup-materials.js';
import { createFirstDraw, createStartupFence } from './core/first-draw.js';
import { createFishSchools } from './creatures/fish-school.js';
import { createTurtles } from './creatures/turtle.js';
import { createMantas } from './creatures/manta.js';
import { createCritters } from './creatures/critters.js';
import { createJellyfish } from './creatures/jellyfish.js';

registerModels(modelFiles);
const SHADOW_INTERVAL = 2; // 阴影隔帧更新，瞬移时立即重画
const MOBILE_INTERVAL = 1000 / 30;
const FRAME_TOLERANCE = 2; // 浏览器时间戳的抖动余量（毫秒）
const PANEL_TRANSITION = 500; // 与全屏内容面板的展开时长一致
const fullPanel = matchMedia('(max-width: 720px)');
patchSettings.chroma = quality.chroma;
patchSettings.fastCaustics = quality.tier !== 'high';
const container = document.getElementById('app');
const params = new URLSearchParams(location.search);
// ?debug&freeze 只手动逐帧推进，便于固定镜头、动画时间和鱼群位置做像素对比
const frozen = quality.debug && params.has('freeze');

// —— 渲染器 / 场景 / 相机 ——
// 等加载页先合成一帧。浏览器刚创建上下文就中断时，跳过 Three 的同步扩展查询。
await nextStartupFrame();
await nextStartupFrame();
const gl = drawingOptions.canvas.getContext('webgl2');
if (!gl || gl.isContextLost()) throw new Error('画布在启动时中断');
let startupFence = !frozen && !quality.mobile ? createStartupFence(gl, () => startup.mark('显卡确认超时')) : null;
if (startupFence) {
  // 等驱动确认第一批命令后再查询扩展。若浏览器已经丢失上下文，停止创建渲染器。
  startupFence.submit();
  do { await nextStartupFrame(); } while (startupFence.pending());
  if (gl.isContextLost()) throw new Error('画布在启动时中断');
}
const renderer = new THREE.WebGLRenderer(drawingOptions);
startup.attach(renderer, quality);
// Three 在第一次绘制时会同步读回三份编译日志。保留 ?debug 检查，正常游动不等待显卡回传。
renderer.debug.checkShaderErrors = quality.debug;
if (quality.debug) renderer.info.autoReset = false; // 调试计数覆盖整帧，包含最后的镜片绘制
// 分配全屏缓冲会促使浏览器初始化合成表面，和渲染器能力查询分开，失败时不再接入大画布。
await nextSceneStep();
renderer.setDrawingBufferSize(innerWidth, innerHeight, quality.pixelRatio);
renderer.toneMapping = THREE.NeutralToneMapping; // 保留高饱和色彩
renderer.toneMappingExposure = 1.05;
container.appendChild(renderer.domElement);
shared.uPixelRatio.value = renderer.getPixelRatio();

async function nextSceneStep() {
  await nextStartupFrame();
  // 还没有场景可以恢复。浏览器合成器在接入画布时失败，直接保留可浏览的静态页。
  if (gl.isContextLost()) {
    renderer.domElement.remove();
    renderer.dispose();
    throw new Error('画布在启动时中断');
  }
}
await nextSceneStep();

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#0d96d8', 0.0125);
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 400);
camera.rotation.order = 'YXZ';

const lights = {
  hemi: new THREE.HemisphereLight('#bfefff', '#f2e6cc', 1.35),
  sun: new THREE.DirectionalLight('#fff3d6', 2.4),
};
scene.add(lights.hemi, lights.sun, lights.sun.target);

// 阴影：太阳光的阴影相机跟着镜头前方移动
if (quality.shadows) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const { sun } = lights;
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadows, quality.shadows);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 180 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.intensity = 0.8; // 水下的阴影柔和偏淡
}

// —— 场景模块：每个模块返回 { object, update? } ——
const content = loadContent(
  import.meta.glob('/content/site.json', { eager: true, import: 'default' })['/content/site.json'] || {},
  import.meta.glob('/content/sections/*.json', { eager: true, import: 'default' }),
  import.meta.env.BASE_URL,
);
buildZoneLayout(content.allSections); // 先算出各区域位置（空站点也占一段场景），地形和生物都依赖它
document.title = content.site.title || document.title;
const water = createWaterVolume(quality);
const bubbles = createBubbles(quality);
const stations = createStations(content.sections, document.getElementById('labels'), (section) => router.go(section));
const reef = createReef(quality, content.sections, propFootprints()); // 珊瑚、海草、小生物避开沉船和岩拱脚
await nextSceneStep();
// 小游戏：沿途的珍珠（每颗对应 site.json 里 pearls 的一句话）、会陪游的海龟、追气泡的鱼群
const progress = createProgress();
const pearlTexts = content.site.pearls || [];
const pearls = createPearls(pearlTexts.length, haloTexture(), progress, (i, pos) => { bubbles.burst(pos, 10); sound.bubbles(5); diveLog.announce(i); });
const fishSchools = createFishSchools(quality, reef.anemones); // 小丑鱼住在路线附近的海葵上
const turtles = createTurtles(2);
const plants = createPlants(quality, reef.corals, reef.blocked);
const seabed = createSeabed(quality);
const modules = [
  water,
  seabed,
  reef,
  plants,
  createProps(),
  createCritters(quality, reef.blocked), // 海星、螃蟹避开珊瑚、礁石、地标和站点物件
  createGodRays(quality),
  createParticles(quality),
  fishSchools,
  turtles,
  pearls,
  createMantas(2),
  createJellyfish(quality.tier === 'low' ? 8 : 16),
  createAbyssGlow(quality, reef.blocked), // 发光海笔不从礁石里长出来
  createFinale(quality),
  bubbles,
  stations,
];
let dream, parked = false;
if (book) {
  try {
    dream = createDream(book, {
      fish: fishSchools.object, plants: plants.object, halo: haloTexture(), quality,
      startAt: bookmark?.page ?? Number(params.get('dream')), sections: content.sections,
      readerOptions: { distance: () => travel.distance, onOpen: pauseForDream, onClose: resumeAfterDream },
    });
    modules.push(dream);
  } catch (error) {
    console.warn('试读稿未载入，继续正常潜水。', error);
  }
}
modules.forEach((m) => scene.add(m.object));
await nextSceneStep();

const dust = quality.lensDust ? createLensDust(quality) : null;
const postfx = createPostFX(renderer, scene, camera, quality, dust);
if (!postfx) quality.msaa = !!renderer.getContext().getContextAttributes()?.antialias;
// 首次上传贴图要同步读回各向异性上限。直出没有前面的浮点缓冲检测，先让驱动完成此查询。
if (!postfx) renderer.capabilities.getMaxAnisotropy();
startup.profile(quality);
if (quality.shadows) startup.firstRender('shadows', renderer.shadowMap, () => renderer.shadowMap.needsUpdate);
startup.firstRender('dof', postfx?.dof);
startup.firstRender('bloom', postfx?.bloom);
const directLens = !postfx ? createDirectLens(renderer, quality.lens, dust) : null;
const warmup = createModelWarmup(renderer, scene, camera, postfx?.sceneTarget ?? null, !postfx ? applyDirectGrade : null);
await nextSceneStep();

// —— 输入 ——
const travel = new Travel(window);
const savedDistance = bookmark?.distance ?? resumeDistance();
const entryDistance = savedDistance ?? dream?.view;
if (entryDistance) travel.jumpTo(entryDistance);
else if (fishSchools.vortex && ['knot', 'mobius', 'vortex'].includes(params.get('view'))) {
  travel.jumpTo(fishSchools.vortex.view);
}
restoreDistance(travel);
const loader = createLoader(savedDistance ? depthLabel(travel.progress) : null);
await nextSceneStep();
const prepareModels = (starting) => warmup.tick(starting, travel.distance);
const models = loadModels(quality, warmup, content.sections);
const pointer = new Pointer(renderer.domElement, quality.lens);
const rig = createCameraRig(camera, travel, pointer, quality, fishSchools.vortex);
const details = quality.tier === 'high' ? new DetailView(quality.shadows ? lights.sun : null) : null;
const ctx = { camera, travel, pointer, quality, details, reducedMotion: quality.reducedMotion, time: 0 };

// —— 导航：网址决定打开哪个内容；近处游过去，远处转场瞬移 ——
const SWIM_RANGE = 40; // 小于这个距离直接游过去，否则转场瞬移
const uiRoot = document.getElementById('ui');
const hero = createHero(uiRoot);
// "回到水面"（结尾按钮和深度计顶部共用）：离得近直接游回去，远了转场后回到起点
const toSurface = () => {
  router.go(null);
  if (travel.distance < SWIM_RANGE) travel.flyTo(0);
  else veil.cover(() => travel.jumpTo(0));
};
const ending = createEnding(uiRoot, content.site.ending, { onSurface: toSurface, progress, pearlCount: pearlTexts.length });
const diveLog = createDiveLog(uiRoot, { pearls: pearlTexts, sections: content.sections, progress, onReset: () => pearls.restore() });
const gauge = createDepthGauge(uiRoot, content.allSections, { onSurface: toSurface }); // 空站点在深度计上只留一个点
createToc(uiRoot, content.site, content.sections);
const veil = createVeil(uiRoot);
const sound = createSound(uiRoot, quality.mobile);
if (!params.has('diag')) createQualityMenu(uiRoot, quality, travel);
let initialRoute = true;
let pendingNotice = quality.safer;
const router = createRouter(content.byRoute, (node) => {
  rig.setFocus(node ? stations.spotOf(node.section) : null); // 打开内容时镜头转向对应物件
  if (!node) { panel.close(); return; }
  const target = node.section.distance;
  if (initialRoute) travel.jumpTo(target);
  else if (Math.abs(target - travel.distance) < SWIM_RANGE) travel.flyTo(target);
  else veil.cover(() => travel.jumpTo(target));
  panel.open(node);
  rig.setPanelWidth(panel.width);
});
const panel = createPanel(uiRoot, { onClose: () => router.go(null) });
travel.stops = content.sections.map((s) => s.distance);
// 到站后按回车也能打开内容
window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.repeat && stations.arrived && isSceneKey(e)) router.go(stations.arrived);
});

pointer.onClick((p) => {
  // 触屏没有悬停，快速点按还可能落在两帧之间，按本次位置立即命中检测。
  p.raycaster.setFromCamera(p.ndc, camera);
  const station = stations.pick(p);
  if (station) router.go(station);
  else if (pearls.click(p)) return; // 点中珍珠：收下
  else if (turtles.click(p)) { progress.add('friends', 'turtle'); sound.bubbles(2); } // 点中海龟：陪游一段
  else {
    const point = p.ray.at(7, new THREE.Vector3());
    fishSchools.vortex?.tap(p.ray);
    bubbles.burst(point);
    fishSchools.lure(point); // 附近的鱼群好奇地游过来
    sound.bubbles(4);
  }
});

// —— 调试信息（网址加 ?debug）——
const debugEl = document.getElementById('debug');
debugEl.hidden = !quality.debug;
const fpsGuard = createFpsGuard(quality);
let submittedAt;
const graphics = watchGraphics(renderer.domElement, travel, {
  reading: () => dream?.isOpen,
  verify: quality.nativeImages ? () => surfaceReadable(renderer, seabed.object.material.normalMap) : null,
  resume: resumeDrawing,
});

// 旧画布的缓冲不能在新上下文里释放。中断时先归还它们，保留原始网格和贴图。
function releaseBuffers() {
  renderer.setDrawingBufferSize(1, 1, 1);
  postfx?.setSize();
}
renderer.domElement.addEventListener('webglcontextlost', releaseBuffers);

function pauseForDream() {
  travel.impulse = travel.velocity = 0;
  travel.flyTarget = null;
  if (!quality.mobile) return;
  // 先释放手机的大画布、抗锯齿、景深和泛光缓冲。模型和贴图留在原处。
  parked = true;
  releaseBuffers();
}

function resumeAfterDream() {
  parked = false;
  if (graphics.lost || renderer.getContext().isContextLost()) return graphics.pause();
  resumeDrawing();
}

function resumeDrawing() {
  if (renderer.domElement.width === 1) resize();
  shadowFrame = 0;
  last = performance.now();
  nextFrame = 0;
  fpsGuard.pause();
}

function resize() {
  if (parked || graphics.lost) return;
  submittedAt = undefined; // 调整缓冲会擦掉已有内容，等新尺寸的第一张完整画面。
  panelSince = null; // 旋转手机或改窗口后，重新画出面板背后的海
  renderer.setDrawingBufferSize(innerWidth, innerHeight, quality.pixelRatio);
  shared.uPixelRatio.value = quality.pixelRatio;
  postfx?.setSize(window.innerWidth, window.innerHeight);
}
watchViewport(window, quality.mobile, (aspect) => {
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  if (panel.isOpen) rig.setPanelWidth(panel.width);
  fpsGuard.pause();
}, () => {
  fpsGuard.setLimit(pixelLimit(quality.tier, innerWidth, innerHeight, devicePixelRatio, quality.mobile));
  resize();
});
document.addEventListener('visibilitychange', () => fpsGuard.pause());
router.start(); // 打开带 #/xxx 的链接时直接定位到对应内容
initialRoute = false;
hero.update(travel, panel.isOpen);
const saveDive = trackDive(travel, renderer.domElement);
await nextStartupFrame();

// —— 主循环 ——
let last = performance.now();
let nextFrame = 0;
let panelSince = null;
let shadowsActive = !!quality.shadows;
let shadowFrame = 0;
let lastJump = -1;
const sunTarget = new THREE.Vector3();
let firstDraw = startupFence ? createFirstDraw(renderer, scene, camera, postfx?.sceneTarget) : null;
// 即使前面盖着加载页，浏览器也可能为合成尚未完成的画布而卡住。首次完整绘制确认后再展示。
if (startupFence) renderer.domElement.style.visibility = 'hidden';
renderer.domElement.addEventListener('webglcontextlost', () => {
  startupFence?.reset();
  submittedAt = undefined;
});
const surface = surfaceTextures(shore, travel.distance, quality);
renderer.domElement.addEventListener('webglcontextlost', surface.release);
const firstView = [...surface.first, ...models.at(travel.distance).map((job) => job.ready)];
let priming = !frozen && postfx && quality.tier === 'high' && !travel.distance
  ? startupMaterials(scene) : null;
if (priming) {
  const { dispose } = priming;
  const finish = () => {
    renderer.domElement.removeEventListener('webglcontextlost', finish);
    dispose();
    priming = null;
  };
  renderer.domElement.addEventListener('webglcontextlost', finish);
  models.done.then(finish);
}
// 固定场景的着色器和资源包同时准备，下载结束后不再串行地多等一轮编译。
// 先让海景主体完成编译，在贴图分段上传期间准备后期，避免同时提交所有程序。
startup.mark('编译着色器');
const preparing = warmup.start(fishSchools.preload).then(() => postfx ? postfx.prepare() : directLens.prepare(camera));
const sceneReady = loader.waitFor(firstView, preparing, frozen);
const loading = sceneReady.then((started) => {
  if (!started) return;
  models.stream();
  return Promise.all([models.done, surface.finish()]);
});
if (frozen) {
  // 冻结动画时仍需让预热队列跑完。
  let task;
  const tick = () => { prepareModels(true); task = requestAnimationFrame(tick); };
  tick();
  loading.finally(() => cancelAnimationFrame(task));
}
if (quality.debug) {
  const modelsReady = Promise.all([sceneReady, loading]);
  window.__ocean = { travel, camera, scene, renderer, pointer, postfx, shared, quality, modelsReady, frame, fpsGuard };
}
if (!frozen) renderer.setAnimationLoop((stamp) => {
  const now = performance.now();
  if (parked || graphics.lost || startupFence?.pending()) { last = now; return; }
  if (submittedAt != null) {
    confirmDraw(submittedAt);
    submittedAt = undefined;
    if (loader.isDone) {
      renderer.domElement.style.removeProperty('visibility');
      startupFence = null;
      last = now;
      return;
    }
  }
  // 等当前海域的贴图、模型和着色器。后续区域在正常游动中预取。
  if (!loader.canRender) {
    prepareModels(true);
    last = now;
    return;
  }
  // 用累计时间限帧，兼顾 60 / 90 / 120 Hz 和非整数倍刷新率。动画仍按实际经过时间推进。
  if (quality.mobile) {
    if (stamp < nextFrame - FRAME_TOLERANCE) return;
    nextFrame = (stamp - nextFrame > MOBILE_INTERVAL ? stamp : nextFrame) + MOBILE_INTERVAL;
  }
  if ((dream?.isOpen || (panel.isOpen && fullPanel.matches)) && loader.isDone) {
    panelSince ??= now;
    if (now - panelSince >= PANEL_TRANSITION && travel.flyTarget === null && travel.jumps === lastJump) {
      if (prepareModels()) shadowFrame = 0;
      last = now;
      return;
    }
  } else if (panelSince !== null) {
    panelSince = null;
    fpsGuard.pause(now);
    last = now;
  }
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  frame(dt, now);
});

function frame(dt, now = performance.now()) {
  if (quality.debug) renderer.info.reset();
  if (prepareModels(!loader.isDone) || lastJump !== travel.jumps) {
    shadowFrame = 0;
    // 模型到达会扰动常规帧率统计，但不能反复重置持续过载的检测窗口。
    if (lastJump !== travel.jumps) fpsGuard.pause(now);
    else fpsGuard.settle(now);
    lastJump = travel.jumps;
  }
  if (!frozen && loader.isDone && panelSince === null) fpsGuard.update(now);
  if (postfx?.dof) postfx.dof.enabled = fpsGuard.enabled('dof');
  if (postfx?.bloom) postfx.bloom.enabled = fpsGuard.enabled('bloom');
  if (shared.uPixelRatio.value !== quality.pixelRatio) resize();
  shared.uTime.value += dt;
  const t = shared.uTime.value;
  ctx.time = t;

  if (!dream?.isOpen) travel.update(dt);
  saveDive(now);
  const pending = models.at(travel.distance);
  if (pending.length) {
    // 游得比下载快时暂留最后一张完整画面，准备好再推进相机。
    loader.waitFor(pending.map((job) => job.ready)).then(() => fpsGuard.pause());
    return;
  }
  updateEnvironment(travel.z, scene, lights);
  pointer.update(dt, camera);
  rig.update(dt, t);
  camera.updateMatrixWorld();
  dust?.update(camera, water.sunDir, shared.uLight.value);

  // 太阳与阴影相机对准镜头前方 20 个单位处
  sunTarget.set(camera.position.x, camera.position.y - 6, camera.position.z - 20);
  lights.sun.target.position.copy(sunTarget);
  lights.sun.position.copy(sunTarget).addScaledVector(water.sunDir, 80);
  if (quality.shadows) {
    const active = fpsGuard.enabled('shadows');
    if (shadowsActive !== active) {
      // PCF 读取深度图，清成远平面即无遮挡。保持阴影材质与灯光不变，避免全场重编译。
      if (!active && lights.sun.shadow.map) {
        const target = renderer.getRenderTarget();
        renderer.setRenderTarget(lights.sun.shadow.map);
        renderer.clearDepth();
        renderer.setRenderTarget(target);
      }
      shadowsActive = active;
      shadowFrame = 0;
    }
    renderer.shadowMap.needsUpdate = active && shadowFrame++ % SHADOW_INTERVAL === 0;
  }

  details?.update(camera, renderer.shadowMap.needsUpdate);
  ctx.panelOpen = panel.isOpen || !!dream?.isOpen;
  ctx.avoidSide = stations.arrived ? Math.sign(stations.spotOf(stations.arrived).x) : 0; // 到站时站点物件在哪一侧（向导海龟让开）
  if (stations.arrived) progress.add('stations', stations.arrived.id); // 潜水日志：记下到过的站
  for (const m of modules) m.update?.(dt, ctx);
  gauge.update(travel);
  hero.update(travel, panel.isOpen);
  ending.update(travel, panel.isOpen);
  panel.restoreFocus();
  sound.update(shared.uLight.value, t);
  const focus = lookFocus(stations.spotDistance, camera.position.y - baseHeight(travel.z));
  const vortexFocus = panel.isOpen ? 0 : (fishSchools.vortex?.framing(travel.distance) ?? 0);
  postfx?.update(dt, shared.uCine.value, THREE.MathUtils.lerp(focus, 31, vortexFocus), quality.reducedMotion);
  if (firstDraw) {
    if (firstDraw()) firstDraw = null;
    shadowFrame = 0;
    startupFence.submit();
    return;
  }
  if (priming && !priming.step()) priming = null;
  if (postfx) postfx.render();
  else {
    renderer.render(scene, camera);
    directLens?.();
  }
  if (startupFence) {
    submittedAt = now;
    startupFence.submit();
  } else confirmDraw();

  if (quality.debug) {
    debugEl.textContent = `fps ${fpsGuard.fps.toFixed(0)}  画质 ${quality.tier}  像素比 ${quality.pixelRatio.toFixed(2)}  景深 ${postfx?.dof?.enabled ? '开' : '关'}  泛光 ${postfx?.bloom?.enabled ? '开' : '关'}  阴影 ${shadowsActive ? quality.shadows : '关'}  密度 ${quality.density}\n距离 ${travel.distance.toFixed(0)}  速度 ${travel.velocity.toFixed(1)}  深度 ${(depthFactor(travel.z) * 100).toFixed(0)}%\ndraw ${renderer.info.render.calls}  tri ${(renderer.info.render.triangles / 1000).toFixed(0)}k`;
  }
}

function confirmDraw(sentAt) {
  graphics.drawn();
  loader.tick(sentAt);
  startup.drawn(loader.isDone);
  if (pendingNotice && loader.isDone) {
    pendingNotice = false;
    showSaferPicture(uiRoot, travel);
  }
}
