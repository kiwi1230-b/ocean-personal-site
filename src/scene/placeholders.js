// 占位的内容入口物件（漂流瓶、宝箱）：悬停发光，点击提示
// 第二阶段会改为由 content/ 配置生成，并打开对应内容面板
import * as THREE from 'three';
import { groundHeight, shared } from '../core/env.js';
import { patchMaterial } from '../core/material-patch.js';

function makeBottle() {
  const g = new THREE.Group();
  const pts = [[0, 0], [0.32, 0], [0.36, 0.1], [0.36, 0.75], [0.3, 0.95], [0.13, 1.1], [0.11, 1.45], [0.13, 1.5]].map(([x, y]) => new THREE.Vector2(x, y));
  const glass = new THREE.Mesh(
    new THREE.LatheGeometry(pts, 24),
    patchMaterial(new THREE.MeshStandardMaterial({ color: '#6fe6c8', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.72, emissive: '#7ffcff', emissiveIntensity: 0 }), { key: 'glass', selfLit: 0.2 }),
  );
  const paper = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 0.6, 12),
    new THREE.MeshStandardMaterial({ color: '#fff1c7', roughness: 0.9, emissive: '#fff1c7', emissiveIntensity: 0.15 }),
  );
  paper.position.y = 0.45;
  const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.18, 10), new THREE.MeshStandardMaterial({ color: '#b07a45', roughness: 1 }));
  cork.position.y = 1.55;
  g.add(glass, paper, cork);
  g.rotation.z = Math.PI / 2.4;
  return { group: g, glow: [glass.material] };
}

function makeChest() {
  const g = new THREE.Group();
  const wood = patchMaterial(new THREE.MeshStandardMaterial({ color: '#9a5a2e', roughness: 0.85, emissive: '#ffcf6b', emissiveIntensity: 0 }), { key: 'chest', selfLit: 0.1 });
  const gold = new THREE.MeshStandardMaterial({ color: '#ffcc33', metalness: 0.8, roughness: 0.3, emissive: '#ffb300', emissiveIntensity: 0.15 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1), wood);
  base.position.y = 0.45;
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.6, 16, 1, false, 0, Math.PI), wood);
  lid.rotation.z = Math.PI / 2;
  lid.position.y = 0.9;
  const band1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 1.04), gold);
  band1.position.set(-0.55, 0.45, 0);
  const band2 = band1.clone();
  band2.position.x = 0.55;
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.08), gold);
  lock.position.set(0, 0.8, 0.52);
  g.add(base, lid, band1, band2, lock);
  g.rotation.y = 0.5;
  return { group: g, glow: [wood, gold] };
}

export function createPlaceholders() {
  const root = new THREE.Group();
  const items = [];

  const add = ({ group, glow }, x, z, label, sink = 0) => {
    group.position.set(x, groundHeight(x, z) - sink, z);
    group.traverse((o) => { o.userData.item = items.length; });
    root.add(group);
    items.push({ group, glow, label, hover: 0, baseY: group.position.y });
  };
  add(makeBottle(), 3.2, -45, '漂流瓶（占位）', -0.25);
  add(makeChest(), -4, -110, '宝箱（占位）', 0.15);

  let hovered = -1;
  return {
    object: root,
    get hovered() { return hovered >= 0 ? items[hovered] : null; },

    update(dt, ctx) {
      hovered = -1;
      if (ctx.pointer.active) {
        const hit = ctx.pointer.raycaster.intersectObject(root, true)[0];
        if (hit && hit.distance < 45) hovered = hit.object.userData.item;
      }
      document.body.classList.toggle('is-hovering', hovered >= 0);

      const t = shared.uTime.value;
      items.forEach((item, i) => {
        item.hover += ((i === hovered ? 1 : 0) - item.hover) * Math.min(1, dt * 6);
        const pulse = 0.5 + 0.5 * Math.sin(t * 4);
        item.glow.forEach((m) => { m.emissiveIntensity = item.hover * (0.6 + pulse * 0.5) + (m.metalness > 0.5 ? 0.15 : 0); });
        item.group.position.y = item.baseY + item.hover * 0.15 * Math.sin(t * 2);
      });
    },
  };
}
