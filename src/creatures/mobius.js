// 两条闭合鱼带。圆心沿共同的直径分开，两个环面向相反方向倾斜，互相穿过对方的内孔。
const RADIUS = 5.3;
const OFFSET = 3.15;
const INCLINE = 0.77; // 两环相对正面的倾角
const ELEVATION = 0.34; // 让共同的公转平面朝向下方的观察点
const ORBIT = 0.186; // 共同公转、自转、鱼沿带游动的角速度（弧度/秒）
const SPIN = 0.21;
const SWIM = 0.44;
const COS_I = Math.cos(INCLINE), SIN_I = Math.sin(INCLINE);
const COS_E = Math.cos(ELEVATION), SIN_E = Math.sin(ELEVATION);

export const SPAN = RADIUS + OFFSET;

// 绕共同圆心的转动每帧只求一次。每条鱼沿带游动一圈后换边，两圈才回到起始位置。
export function createOrbit() {
  let c = 1, s = 0, spin = 0, time = 0;
  return {
    update(t) {
      time = t;
      const orbit = ORBIT * t + 0.12;
      c = Math.cos(orbit);
      s = Math.sin(orbit);
      spin = SPIN * t;
    },
    position(f, base, out) {
      const { side, phase, lane, depth } = f;
      const a = f.angle + side * time * SWIM + 0.07 * Math.sin(time * 0.81 + phase);
      const theta = a + side * spin;
      // 把带宽与厚度绕路径切线转半圈。角度不对 2π 取余，经过接缝时方向连续。
      const twist = a * 0.5 + (side < 0 ? 1.45 : -0.17);
      const u = Math.cos(twist), v = Math.sin(twist);
      const ripple = 0.27 * Math.sin(3 * theta + time * 0.72) + 0.10 * Math.cos(time + phase);
      const r = RADIUS + lane * u - depth * v + ripple;
      const normal = lane * v + depth * u;
      const across = r * Math.sin(theta);
      const x = side * OFFSET + r * Math.cos(theta);
      const y = across * COS_I - side * normal * SIN_I;
      const z = across * side * SIN_I + normal * COS_I;
      const up = x * s + y * c;
      return out.set(
        base.x + x * c - y * s,
        base.y + up * COS_E - z * SIN_E,
        base.z + up * SIN_E + z * COS_E,
      );
    },
  };
}
