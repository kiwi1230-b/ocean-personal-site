// 用 Canvas 绘制各种热带鱼的花纹贴图（之后可换成真实贴图）
// 贴图坐标：x = 头→尾，y = 绕身一周（0.25H 背部，0.75H 腹部，0 / 0.5H 为两侧）
import * as THREE from 'three';

const W = 256;
const H = 128;

function shade(ctx) {
  // 背部稍暗、腹部偏亮，增加立体感
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.25, 'rgba(0,0,0,0.18)');
  g.addColorStop(0.5, 'rgba(255,255,255,0)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function eyes(ctx) {
  for (const v of [0.07, 0.43]) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(W * 0.07, H * v, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0a0a12';
    ctx.beginPath(); ctx.arc(W * 0.07, H * v, 3.4, 0, Math.PI * 2); ctx.fill();
  }
}

const band = (ctx, u, w, color, edge) => {
  if (edge) { ctx.fillStyle = edge; ctx.fillRect(W * (u - w / 2) - 3, 0, W * w + 6, H); }
  ctx.fillStyle = color;
  ctx.fillRect(W * (u - w / 2), 0, W * w, H);
};

const PAINTERS = {
  clownfish(ctx) {
    ctx.fillStyle = '#ff6a00'; ctx.fillRect(0, 0, W, H);
    band(ctx, 0.19, 0.08, '#ffffff', '#111');
    band(ctx, 0.5, 0.09, '#ffffff', '#111');
    band(ctx, 0.8, 0.05, '#ffffff', '#111');
    ctx.fillStyle = '#111'; ctx.fillRect(W * 0.985, 0, W * 0.015, H);
  },
  blueTang(ctx) {
    ctx.fillStyle = '#1d4dff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#0b0f2a';
    for (const v of [0.12, 0.38]) {
      ctx.beginPath(); ctx.ellipse(W * 0.5, H * v, W * 0.32, H * 0.07, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#ffd400'; ctx.fillRect(W * 0.86, 0, W * 0.14, H);
  },
  yellowTang(ctx) {
    ctx.fillStyle = '#ffe100'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    for (const v of [0.08, 0.42]) { ctx.beginPath(); ctx.arc(W * 0.82, H * v, 3, 0, Math.PI * 2); ctx.fill(); }
  },
  anthias(ctx) {
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, '#ff9a3d'); g.addColorStop(0.5, '#ff5fa8'); g.addColorStop(0.9, '#ff4f9a'); g.addColorStop(1, '#ffd23f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  },
  silver(ctx) {
    ctx.fillStyle = '#eef1ff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#657699'; ctx.fillRect(0, H * 0.07, W, H * 0.36);
    ctx.fillStyle = '#ffffff';
    for (const v of [0.04, 0.46]) ctx.fillRect(0, H * v, W * 0.9, H * 0.04);
  },
  butterfly(ctx) {
    // 白身黄背，黑色眼带，尾部黑点
    ctx.fillStyle = '#fff6dc'; ctx.fillRect(0, 0, W, H);
    const g = ctx.createLinearGradient(W * 0.35, 0, W, 0);
    g.addColorStop(0, 'rgba(255,200,0,0)'); g.addColorStop(0.4, '#ffc400'); g.addColorStop(1, '#ffb000');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(40,40,60,0.35)';
    for (let k = 0; k < 7; k++) ctx.fillRect(W * (0.25 + k * 0.08), 0, 2, H);
    band(ctx, 0.08, 0.05, '#14141c');
    ctx.fillStyle = '#14141c';
    for (const v of [0.12, 0.38]) { ctx.beginPath(); ctx.arc(W * 0.76, H * v, 6, 0, Math.PI * 2); ctx.fill(); }
  },
  parrotfish(ctx) {
    // 青绿到蓝的渐变 + 粉色鳞片纹
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, '#2fd6b0'); g.addColorStop(0.6, '#1f8dff'); g.addColorStop(1, '#7a5cff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,120,180,0.55)'; ctx.lineWidth = 1.5;
    for (let x = 30; x < W * 0.86; x += 12) {
      for (let y = 0; y < H; y += 10) { ctx.beginPath(); ctx.arc(x + (y % 20 ? 6 : 0), y, 6, -0.6, 0.6); ctx.stroke(); }
    }
    ctx.fillStyle = '#ff7ab0'; ctx.fillRect(0, H * 0.2, W * 0.12, 3); ctx.fillRect(0, H * 0.3, W * 0.12, 3);
    ctx.fillStyle = '#ff8fc0'; ctx.fillRect(W * 0.88, 0, W * 0.12, H);
  },
  shrimp(ctx) {
    // 清洁虾：红身，背部白线
    ctx.fillStyle = '#ff3b30'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, H * 0.21, W, H * 0.08);
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    for (let k = 1; k < 7; k++) ctx.fillRect(W * (k * 0.12), 0, 2, H);
  },
  chromis(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2fe3c8'); g.addColorStop(0.25, '#16a6ff'); g.addColorStop(0.5, '#2fe3c8'); g.addColorStop(0.75, '#a8fff0'); g.addColorStop(1, '#2fe3c8');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  },
};

export function createFishTexture(species) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  PAINTERS[species](ctx);
  shade(ctx);
  eyes(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
