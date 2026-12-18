// 鳍肢/双翼扇动：给没有骨骼动画的模型加上划水效果（海龟的鳍肢、蝠鲼的双翼）
// 原理：在模型自身坐标里，沿翼展方向离身体中心越远，上下摆动越大；身体部分保持不动
import { patchMaterial } from '../core/material-patch.js';

/**
 * @param {THREE.Object3D} object 模型（会替换其中每个网格的材质）
 * @param {object} opt
 * @param {'x'|'z'} opt.axis   模型自身坐标里鳍肢/翅膀张开的方向
 * @param {number} opt.body    身体占半个翼展的比例，这个范围内不动
 * @param {number} opt.amount  鳍尖上下摆动的幅度（相对半个翼展）
 * @param {{value:number}} opt.flap 扇动相位，由调用方逐帧推进（游得快就推进得快）
 * @param {string} opt.key     着色器缓存标识
 */
export function addFinFlap(object, { axis, body, amount, flap, key }) {
  const code = /* glsl */ `
    float side = (position.${axis} - uFinCenter) / max(uFinHalf, 1e-6);
    float reach = max(0.0, abs(side) - ${body.toFixed(2)}) / ${Math.max(0.01, 1 - body).toFixed(2)};
    transformed.y += sin(uFlap - reach * 0.8) * reach * reach * uFinHalf * ${amount.toFixed(2)};
  `;
  object.traverse((mesh) => {
    if (!mesh.isMesh) return;
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    mesh.material = patchMaterial(mesh.material.clone(), {
      key,
      selfLit: 0.06,
      vertexHead: 'uniform float uFinCenter; uniform float uFinHalf; uniform float uFlap;',
      vertexTransform: code,
      uniforms: {
        uFinCenter: { value: (box.min[axis] + box.max[axis]) / 2 },
        uFinHalf: { value: (box.max[axis] - box.min[axis]) / 2 },
        uFlap: flap,
      },
    });
  });
}
