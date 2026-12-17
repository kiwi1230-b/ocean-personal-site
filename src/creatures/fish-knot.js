// 《未来已来》约第 8 秒的三叶结。由原片扭转圆环的截面反解中心线，鱼沿两股前后相接的水流游动。
import { Matrix3, Matrix4 } from 'three';

const FRAME_BEAT = 19.2; // 原片 60 帧/秒，每 25 帧一拍，第 480 帧
const RATE = 0.24; // 原短片按音乐切镜，这里让扭转连续循环
const ROLL = -0.087;
const ROCK = 0.72;
const SWIM = 0.39;
const ELEVATION = 0.34;
const UNIT = 7.72;
const RADIUS = 0.84;
const BRAID = 0.27;
const TUBE = 0.177;
export const SPAN = (RADIUS + BRAID + TUBE) * UNIT;

export function createOrbit() {
  const basis = new Matrix3(), m = new Matrix4(), turn = new Matrix4();
  let time = 0, beat = FRAME_BEAT;
  return {
    update(t) {
      time = t;
      beat = FRAME_BEAT + RATE * t;
      // 只在原片最容易看清交错的视角之间俯仰，绕视线的自转和截面扭转始终向前。
      const pose = FRAME_BEAT + ROCK * (1 - Math.cos(RATE * t));
      // 原片把采样点转到局部空间。这里按反向次序还原到世界，再朝观察点略微倾斜。
      m.makeRotationX(ELEVATION)
        .multiply(turn.makeRotationZ(ROLL * t))
        .multiply(turn.makeRotationY(0.31 * pose))
        .multiply(turn.makeRotationZ(-0.23 * pose))
        .multiply(turn.makeRotationX(-0.65 - 0.4 * Math.sin(0.8 * pose)));
      basis.setFromMatrix4(m);
    },
    position(f, base, out) {
      // 截面沿大圆扭转一圈半，两股每绕一周互换，第二圈才闭合。
      const a = f.angle + SWIM * time + 0.045 * Math.sin(0.81 * time + f.phase);
      const twist = 1.5 * a + 0.53 * beat;
      const width = TUBE + 0.028 * Math.sin(6 * a + beat);
      const r = RADIUS + BRAID * Math.cos(twist) + width * f.lane;
      const z = -BRAID * Math.sin(twist) + width * f.depth;
      return out.set(r * Math.cos(a), r * Math.sin(a), z)
        .applyMatrix3(basis).multiplyScalar(UNIT).add(base);
    },
  };
}
