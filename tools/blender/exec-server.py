# Blender 内的「执行 Python」小服务：让 AI 助手通过本机端口实时操控一个打开着的 Blender 窗口
# 启动：blender.exe --python tools/blender/exec-server.py   （端口用环境变量 BLENDER_EXEC_PORT，默认 8889）
# 发送：node tools/blender/send.mjs 脚本.py   或   node tools/blender/send.mjs -e "print(1)"
# 只监听 127.0.0.1，外部电脑连不上
import io
import json
import os
import queue
import socket
import threading
import traceback
from contextlib import redirect_stdout

import bpy

HOST = '127.0.0.1'
PORT = int(os.environ.get('BLENDER_EXEC_PORT', 8889))
TIMEOUT = 300  # 单条命令最长等待秒数

_jobs = queue.Queue()
_scope = {'bpy': bpy}  # 多次调用之间共享变量


def _run(code):
    out = io.StringIO()
    try:
        with redirect_stdout(out):
            exec(compile(code, '<ai>', 'exec'), _scope)
        return {'ok': True, 'output': out.getvalue()}
    except Exception:
        return {'ok': False, 'output': out.getvalue(), 'error': traceback.format_exc()}


def _tick():
    # 在 Blender 主线程里执行排队的代码（bpy 只能在主线程调用）
    while not _jobs.empty():
        code, done, box = _jobs.get_nowait()
        box['result'] = _run(code)
        done.set()
    return 0.05


def _read_all(conn):
    # 协议：前 8 字节是长度，后面是 UTF-8 代码
    head = b''
    while len(head) < 8:
        chunk = conn.recv(8 - len(head))
        if not chunk:
            return None
        head += chunk
    size, data = int(head), b''
    while len(data) < size:
        chunk = conn.recv(min(65536, size - len(data)))
        if not chunk:
            break
        data += chunk
    return data.decode('utf-8')


def _serve():
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind((HOST, PORT))
    srv.listen(4)
    print(f'[exec-server] 正在监听 {HOST}:{PORT}')
    while True:
        conn, _ = srv.accept()
        try:
            conn.settimeout(TIMEOUT)
            code = _read_all(conn)
            if code is None:
                continue
            done, box = threading.Event(), {}
            _jobs.put((code, done, box))
            result = box['result'] if done.wait(TIMEOUT) else {'ok': False, 'error': '超时'}
            conn.sendall(json.dumps(result, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            print('[exec-server] 连接出错', e)
        finally:
            conn.close()


bpy.app.timers.register(_tick, persistent=True)
threading.Thread(target=_serve, daemon=True).start()
