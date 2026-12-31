# -*- coding: utf-8 -*-
"""本地高项学习网站服务器：静态页面 + 本地教材 PDF 流式读取（支持 Range 206 分段请求）。"""
import http.server
import socketserver
import os
import sys
import json
import re
import socket
import urllib.request
import urllib.error

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PDF_PATH = os.path.join(
    os.path.dirname(BASE_DIR),
    '软考高项-信息系统项目管理师',
    '02_考纲与教材',
    '4625 软考高级信息系统项目管理师教程（第4版）.pdf',
)
# 允许通过环境变量覆盖 PDF 路径
PDF_PATH = os.environ.get('GK_PDF_PATH', PDF_PATH)


class RangeHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def log_message(self, fmt, *args):
        # quiet routine requests to keep console clean
        pass

    def end_headers(self):
        # allow local static + API calls from file:// pages too (CORS for local helper APIs)
        self.send_header('Access-Control-Allow-Origin', '*')
        # always revalidate local static files so UI updates show up after a refresh
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Range, Content-Type, X-GK-Local')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_POST(self):
        path_only = self.path.split('?', 1)[0]
        if path_only == '/api/supabase-bootstrap':
            self._bootstrap_supabase()
            return
        self.send_error(404, 'Not Found')

    def _bootstrap_supabase(self):
        """Execute our fixed schema.sql via official Supabase Management API using user-supplied PAT.
        Token is used in memory only and never written to disk or logged."""
        try:
            length = int(self.headers.get('Content-Length', '0') or '0')
            if length <= 0 or length > 65536:
                self._send_json({'ok': False, 'error': '请求体无效'})
                return
            body = json.loads(self.rfile.read(length).decode('utf-8'))
            pat = str(body.get('pat') or '').strip()
            ref = str(body.get('ref') or '').strip()
            if not re.match(r'^[a-z0-9]{15,24}$', ref):
                self._send_json({'ok': False, 'error': 'Project 编号(ref)格式不正确，请检查 Project URL'})
                return
            if len(pat) < 20:
                self._send_json({'ok': False, 'error': 'Personal Access Token 长度不对，请粘贴完整的令牌'})
                return
            sql_file = os.path.join(BASE_DIR, 'supabase', 'schema.sql')
            with open(sql_file, encoding='utf-8') as f:
                sql = f.read()
            payload = json.dumps({'query': sql}).encode('utf-8')
            req = urllib.request.Request(
                f'https://api.supabase.com/v1/projects/{ref}/database/query',
                data=payload,
                method='POST',
                headers={'Authorization': 'Bearer ' + pat, 'Content-Type': 'application/json', 'User-Agent': 'gaoxiang-local-bootstrap'},
            )
            try:
                with urllib.request.urlopen(req, timeout=60) as resp:
                    _ = resp.read()
                self._send_json({'ok': True})
            except urllib.error.HTTPError as e:
                raw = e.read().decode('utf-8', 'replace')[:600]
                msg = raw
                try:
                    j = json.loads(raw)
                    msg = j.get('message') or j.get('error') or raw
                except Exception:
                    pass
                self._send_json({'ok': False, 'status': e.code, 'error': f'Management API 返回 {e.code}：{msg}'})
            except Exception as e:
                self._send_json({'ok': False, 'error': f'请求 Supabase 管理接口失败：{e}'})
        except Exception as e:
            self._send_json({'ok': False, 'error': f'本地处理异常：{e}'})

    def do_GET(self):
        path_only = self.path.split('?', 1)[0].split('#', 1)[0]
        if path_only == '/api/ping':
            self._send_json({'ok': True, 'app': 'gaoxiang-study', 'pdf': os.path.exists(PDF_PATH)})
            return
        if path_only == '/api/local-pdf-info':
            info = {'exists': os.path.exists(PDF_PATH), 'sizeMB': round(os.path.getsize(PDF_PATH) / 1048576, 2) if os.path.exists(PDF_PATH) else 0}
            self._send_json(info)
            return
        if path_only == '/textbook.pdf':
            self._serve_pdf()
            return
        # block access to tools python internals from public http
        if path_only.startswith('/tools/'):
            self.send_error(403, 'Forbidden')
            return
        super().do_GET()

    def do_HEAD(self):
        path_only = self.path.split('?', 1)[0].split('#', 1)[0]
        if path_only == '/textbook.pdf':
            if not os.path.exists(PDF_PATH):
                self.send_error(404, 'PDF not found')
                return
            self.send_response(200)
            self.send_header('Content-Type', 'application/pdf')
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Content-Length', str(os.path.getsize(PDF_PATH)))
            self.end_headers()
            return
        super().do_HEAD()

    def _send_json(self, obj):
        data = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def _serve_pdf(self):
        if not os.path.exists(PDF_PATH):
            self.send_error(404, 'Textbook PDF not found at configured local path')
            return
        size = os.path.getsize(PDF_PATH)
        rng = self.headers.get('Range')
        start, end, status = 0, size - 1, 200
        if rng:
            m = re.match(r'bytes=(\d*)-(\d*)', rng.strip())
            if m:
                s_str, e_str = m.groups()
                if s_str == '' and e_str.isdigit():
                    # suffix range: last N bytes
                    length = min(size, int(e_str))
                    start = size - length
                    end = size - 1
                else:
                    if s_str.isdigit():
                        start = int(s_str)
                    if e_str.isdigit():
                        end = min(size - 1, int(e_str))
                if start > end or start >= size:
                    self.send_response(416)
                    self.send_header('Content-Range', f'bytes */{size}')
                    self.send_header('Content-Length', '0')
                    self.end_headers()
                    return
                status = 206

        length = end - start + 1
        self.send_response(status)
        self.send_header('Content-Type', 'application/pdf')
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(length))
        self.send_header('Content-Disposition', 'inline; filename="itpm4_textbook.pdf"')
        if status == 206:
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.end_headers()
        try:
            with open(PDF_PATH, 'rb') as f:
                f.seek(start)
                remaining = length
                chunk_size = 256 * 1024
                while remaining > 0:
                    buf = f.read(min(chunk_size, remaining))
                    if not buf:
                        break
                    self.wfile.write(buf)
                    remaining -= len(buf)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            pass  # PDF viewer cancels ranges when turning pages quickly — normal


class ThreadedServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def find_port(start=8899, count=12):
    for p in range(start, start + count):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(('127.0.0.1', p))
                return p
            except OSError:
                continue
    raise RuntimeError('No free port found')


def main():
    preferred = int(sys.argv[1]) if len(sys.argv) > 1 else 8899
    port = find_port(preferred)
    httpd = ThreadedServer(('127.0.0.1', port), RangeHandler)
    with open(os.path.join(BASE_DIR, 'server.pid'), 'w', encoding='utf-8') as f:
        f.write(str(os.getpid()))
    with open(os.path.join(BASE_DIR, 'server.port'), 'w', encoding='utf-8') as f:
        f.write(str(port))
    print(f'Gaoxiang study server running at http://127.0.0.1:{port}/ (PDF available: {os.path.exists(PDF_PATH)})', flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == '__main__':
    main()
