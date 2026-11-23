// 鼠标：屏幕坐标、平滑后的视差偏移、指向场景的射线、点击回调
import * as THREE from 'three';

export class Pointer {
  constructor(dom) {
    this.ndc = new THREE.Vector2(0, 0); // -1 ~ 1
    this.smooth = new THREE.Vector2(0, 0); // 平滑后的值，用于镜头微移
    this.active = false; // 鼠标在画面内（触屏时为 false）
    this.raycaster = new THREE.Raycaster();
    this.clickHandlers = [];

    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      this.active = true;
    });
    dom.addEventListener('pointerleave', () => { this.active = false; });
    dom.addEventListener('pointerdown', (e) => {
      this.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      this.downAt = performance.now();
    });
    dom.addEventListener('pointerup', () => {
      if (performance.now() - (this.downAt || 0) < 350) this.clickHandlers.forEach((fn) => fn(this));
    });
  }

  onClick(fn) { this.clickHandlers.push(fn); }

  get ray() { return this.raycaster.ray; }

  update(dt, camera) {
    const target = this.active ? this.ndc : new THREE.Vector2(0, 0);
    this.smooth.lerp(target, 1 - Math.exp(-dt * 2.5));
    this.raycaster.setFromCamera(this.ndc, camera);
  }
}
