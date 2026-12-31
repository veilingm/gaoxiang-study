# -*- coding: utf-8 -*-
"""无黑窗口启动器：检测本地服务是否已运行，未运行则后台拉起 server.py，然后打开浏览器。
用 pythonw.exe 运行本脚本即可完全无命令行窗口。
"""
import os
import sys
import time
import json
import urllib.request
import webbrowser
import subprocess

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def is_our_server(port):
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/ping', timeout=0.8) as r:
            d = json.loads(r.read().decode('utf-8'))
            return d.get('app') == 'gaoxiang-study'
    except Exception:
        return False


def find_running_port():
    # check recorded port first then scan 8899..8910
    candidates = []
    pf = os.path.join(BASE_DIR, 'server.port')
    if os.path.exists(pf):
        try:
            candidates.append(int(open(pf, encoding='utf-8').read().strip()))
        except Exception:
            pass
    for p in range(8899, 8911):
        if p not in candidates:
            candidates.append(p)
    for p in candidates:
        if is_our_server(p):
            return p
    return None


def start_server():
    # spawn detached pythonw server.py (no console window)
    exe = sys.executable
    if exe.lower().endswith('python.exe'):
        pyw = exe[:-len('python.exe')] + 'pythonw.exe'
        if os.path.exists(pyw):
            exe = pyw
    creationflags = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    log_path = os.path.join(BASE_DIR, 'server.log')
    logf = open(log_path, 'ab')
    proc = subprocess.Popen([exe, os.path.join(BASE_DIR, 'server.py')], cwd=BASE_DIR,
                            stdout=logf, stderr=logf, stdin=subprocess.DEVNULL,
                            creationflags=creationflags, close_fds=True)
    for _ in range(40):
        time.sleep(0.15)
        p = find_running_port()
        if p:
            return p
    return None


def main():
    port = find_running_port()
    if not port:
        port = start_server()
    url = f'http://127.0.0.1:{port}/' if port else ('file:///' + os.path.join(BASE_DIR, 'index.html').replace('\\', '/'))
    webbrowser.open(url, new=1)


if __name__ == '__main__':
    main()
