// 程序生成的鱼身：沿长度方向的椭圆截面 + 尾鳍 + 背鳍 + 臀鳍
// 鱼头朝 +x；uv.x 从头(0)到尾(1)，uv.y 绕身体一周（0.25=背，0.75=腹）
import * as THREE from 'three';

export function buildFishGeometry({ length = 1, height = 0.4, width = 0.14, tail = 0.3, tailH = 0.3, dorsal = 0.12, profile = 0.6 }) {
  const NX = 20;
  const NR = 14;
  const half = length / 2;
  const positions = [];
  const uvs = [];
  const indices = [];

  const radiusAt = (t) => Math.max(0.12, Math.pow(Math.sin(Math.PI * Math.pow(t, profile)), 0.75));

  for (let i = 0; i <= NX; i++) {
    const t = i / NX;
    const x = half - t * length;
    const r = radiusAt(t);
    for (let j = 0; j <= NR; j++) {
      const th = (j / NR) * Math.PI * 2;
      positions.push(x, (Math.sin(th) * height * r) / 2, (Math.cos(th) * width * r) / 2);
      uvs.push(t * 0.86, j / NR);
    }
  }
  for (let i = 0; i < NX; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * (NR + 1) + j;
      const b = a + NR + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  // 追加一个三角形鳍面，带统一 uv
  const fin = (pts, u, v) => {
    const start = positions.length / 3;
    pts.forEach(([x, y]) => { positions.push(x, y, 0); uvs.push(u, v); });
    for (let k = 1; k < pts.length - 1; k++) indices.push(start, start + k, start + k + 1);
  };

  const tailX = -half;
  const peduncle = (height * radiusAt(1)) / 2;
  // 尾鳍（叉形）
  fin([[tailX + 0.02, 0], [tailX - tail, tailH / 2], [tailX - tail * 0.62, 0], [tailX - tail, -tailH / 2], [tailX + 0.02, -peduncle]], 0.96, 0.25);
  fin([[tailX + 0.02, peduncle], [tailX - tail, tailH / 2], [tailX - tail * 0.62, 0]], 0.96, 0.25);
  // 背鳍
  const topAt = (t) => (height * radiusAt(t)) / 2 - 0.005;
  fin([[half - 0.28 * length, topAt(0.28)], [half - 0.55 * length, topAt(0.55) + dorsal], [half - 0.78 * length, topAt(0.78)]], 0.55, 0.25);
  // 臀鳍
  fin([[half - 0.55 * length, -topAt(0.55)], [half - 0.7 * length, -topAt(0.7) - dorsal * 0.6], [half - 0.8 * length, -topAt(0.8)]], 0.7, 0.75);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
