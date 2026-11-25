// 把 Python 代码发给正在运行 exec-server.py 的 Blender，并打印结果
// 用法：node tools/blender/send.mjs 脚本.py      或   node tools/blender/send.mjs -e "print(bpy.app.version_string)"
// 端口：环境变量 BLENDER_EXEC_PORT，默认 8889
import { connect } from 'node:net';
import { readFileSync } from 'node:fs';

const PORT = Number(process.env.BLENDER_EXEC_PORT || 8889);
const [flag, arg] = process.argv.slice(2);
const code = flag === '-e' ? arg : readFileSync(flag, 'utf8');
if (!code) {
  console.error('用法：node tools/blender/send.mjs 脚本.py | -e "代码"');
  process.exit(1);
}

const body = Buffer.from(code, 'utf8');
const sock = connect(PORT, '127.0.0.1', () => {
  sock.write(String(body.length).padStart(8, '0'));
  sock.write(body);
});
const chunks = [];
sock.on('data', (c) => chunks.push(c));
sock.on('end', () => {
  const res = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (res.output) process.stdout.write(res.output);
  if (!res.ok) {
    console.error(res.error);
    process.exit(1);
  }
});
sock.on('error', (e) => {
  console.error(`连不上 Blender（端口 ${PORT}）：${e.message}`);
  process.exit(1);
});
