# -*- coding: utf-8 -*-
"""
ISP 代理 → 全平台主流软件一键导入（Clash / v2rayN / sing-box / Hiddify / Karing / Shadowrocket / Surge / Loon / Quantumult X / Stash / Surfboard 等）

运行:  python server.py            (默认仅监听本机 127.0.0.1:8866，不弹防火墙)
参数:  --port 8866                 监听端口
       --host 127.0.0.1            监听地址（填 0.0.0.0 可供局域网手机直接扫码拉取订阅）
       --public-url https://x.com  部署在公网 VPS 时，用于生成对外订阅地址
       --no-browser                不自动打开浏览器
"""
import argparse
import base64
import json
import os
import re
import secrets
import socket
import sys
import threading
import time
import webbrowser
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, quote

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, 'static')
DATA_DIR = os.path.join(BASE_DIR, 'data')
DATA_FILE = os.path.join(DATA_DIR, 'subs.json')

ARGS = None
LOCK = threading.Lock()


def load_db():
    try:
        with open(DATA_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


def save_db(db):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = DATA_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(db, f, ensure_ascii=False, indent=2)
    os.replace(tmp, DATA_FILE)


def detect_lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(('8.8.8.8', 80))
            ip = s.getsockname()[0]
            if ip and not ip.startswith('127.'):
                return ip
        finally:
            s.close()
    except Exception:
        pass
    return ''


def get_base_url():
    if ARGS.public_url:
        return ARGS.public_url.rstrip('/')
    if ARGS.host in ('0.0.0.0', '::'):
        lan = detect_lan_ip()
        if lan:
            return 'http://%s:%d' % (lan, ARGS.port)
    elif ARGS.host not in ('127.0.0.1', 'localhost', '::1'):
        return 'http://%s:%d' % (ARGS.host, ARGS.port)
    return 'http://127.0.0.1:%d' % ARGS.port


def is_remote_url(url):
    host = (urlparse(url).hostname or '').lower()
    return host not in ('', '127.0.0.1', 'localhost', '::1')


# ---------- Python fallback format generators (for subs.json entries without cached outputs) ----------
def _fmt_host(h):
    h = str(h or '')
    return ('[%s]' % h) if ':' in h else h


def _safe_ini_name(name, fallback='ISP'):
    cleaned = re.sub(r'\s+', ' ', re.sub(r'[\r\n,=]+', ' ', str(name or ''))).strip()
    return cleaned or fallback


def _unique_ini_names(proxies):
    used = set()
    out = []
    for idx, p in enumerate(proxies or []):
        base = _safe_ini_name(p.get('name'), 'ISP-%d' % (idx + 1))
        name = base
        k = 2
        while name in used:
            name = '%s-%d' % (base, k)
            k += 1
        used.add(name)
        out.append(name)
    return out


def _ini_val(v):
    s = str(v or '')
    if re.search(r'[\s,"\'#;=]', s):
        return json.dumps(s, ensure_ascii=False)
    return s


def _proxy_uri(p, style='plain'):
    t = p.get('type') or 'http'
    host = _fmt_host(p.get('server', ''))
    port = p.get('port', 0)
    user = p.get('username') or ''
    pwd = p.get('password') or ''
    has_auth = bool(user or pwd)
    enc_name = quote(str(p.get('name') or ''), safe='')
    if style == 'sr' and t == 'socks5':
        raw = ('%s:%s@' % (user, pwd) if has_auth else '') + '%s:%s' % (host, port)
        return 'socks://%s#%s' % (base64.b64encode(raw.encode('utf-8')).decode(), enc_name)
    scheme = 'socks5' if t == 'socks5' else t
    auth = ('%s:%s@' % (quote(user, safe=''), quote(pwd, safe=''))) if has_auth else ''
    return '%s://%s%s:%s#%s' % (scheme, auth, host, port, enc_name)


def _gen_singbox(proxies, rule_mode='cn'):
    g_sel = '🚀 节点选择'
    g_auto = '♻️ 自动选择'
    names = [str(p.get('name') or 'ISP') for p in (proxies or [])]
    outbounds = [{
        'type': 'selector',
        'tag': g_sel,
        'outbounds': ([g_auto] if len(names) > 1 else []) + names + ['direct'],
        'default': g_auto if len(names) > 1 else (names[0] if names else 'direct'),
    }]
    if len(names) > 1:
        outbounds.append({
            'type': 'urltest',
            'tag': g_auto,
            'outbounds': list(names),
            'url': 'http://www.gstatic.com/generate_204',
            'interval': '5m',
            'tolerance': 50,
        })
    for p in (proxies or []):
        t = p.get('type') or 'http'
        node = {
            'type': 'socks' if t == 'socks5' else 'http',
            'tag': str(p.get('name') or 'ISP'),
            'server': str(p.get('server') or ''),
            'server_port': int(p.get('port') or 0),
        }
        if t == 'socks5':
            node['version'] = '5'
        if p.get('username'):
            node['username'] = str(p['username'])
        if p.get('password'):
            node['password'] = str(p['password'])
        if t == 'https':
            node['tls'] = {'enabled': True, 'insecure': True}
        outbounds.append(node)
    outbounds.append({'type': 'direct', 'tag': 'direct'})
    rules = [{'ip_is_private': True, 'outbound': 'direct'}]
    route = {'auto_detect_interface': True, 'final': g_sel, 'rules': rules}
    if rule_mode == 'cn':
        rules.append({'domain_suffix': ['cn'], 'outbound': 'direct'})
        rules.append({'rule_set': ['geoip-cn'], 'outbound': 'direct'})
        route['rule_set'] = [{
            'tag': 'geoip-cn',
            'type': 'remote',
            'format': 'binary',
            'url': 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-cn.srs',
            'download_detour': g_sel,
        }]
    cfg = {
        'log': {'level': 'info', 'timestamp': True},
        'inbounds': [{'type': 'mixed', 'tag': 'mixed-in', 'listen': '127.0.0.1', 'listen_port': 7890}],
        'outbounds': outbounds,
        'route': route,
    }
    return json.dumps(cfg, ensure_ascii=False, indent=2) + '\n'


def _gen_surge_nodes(proxies):
    names = _unique_ini_names(proxies)
    lines = []
    for p, name in zip(proxies or [], names):
        t = p.get('type') or 'http'
        proto = 'socks5' if t == 'socks5' else ('https' if t == 'https' else 'http')
        parts = ['%s = %s' % (name, proto), str(p.get('server') or ''), str(p.get('port') or '')]
        if p.get('username') or p.get('password'):
            parts.append('username=%s' % _ini_val(p.get('username') or ''))
            parts.append('password=%s' % _ini_val(p.get('password') or ''))
        if t == 'https':
            parts.append('skip-cert-verify=true')
        lines.append(', '.join(parts))
    return '\n'.join(lines) + ('\n' if lines else '')


def _gen_surge_conf(proxies, rule_mode='cn', title=''):
    g_sel = '🚀 节点选择'
    g_auto = '♻️ 自动选择'
    names = _unique_ini_names(proxies)
    lines = []
    if title:
        lines.append('# ' + str(title).replace('\n', ' '))
    lines.extend([
        '[General]',
        'loglevel = notify',
        'ipv6 = true',
        'skip-proxy = 127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, 100.64.0.0/10, localhost, *.local',
        '',
        '[Proxy]',
    ])
    nodes = _gen_surge_nodes(proxies).rstrip('\n')
    if nodes:
        lines.append(nodes)
    lines.extend(['', '[Proxy Group]'])
    sel_list = ([g_auto] if len(names) > 1 else []) + names + ['DIRECT']
    lines.append('%s = select, %s' % (g_sel, ', '.join(sel_list)))
    if len(names) > 1:
        lines.append('%s = url-test, %s, url=http://www.gstatic.com/generate_204, interval=300, tolerance=50' % (g_auto, ', '.join(names)))
    lines.extend([
        '',
        '[Rule]',
        'DOMAIN-SUFFIX,local,DIRECT',
        'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
        'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
        'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
        'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
        'IP-CIDR,100.64.0.0/10,DIRECT,no-resolve',
    ])
    if rule_mode == 'cn':
        lines.extend(['DOMAIN-SUFFIX,cn,DIRECT', 'GEOIP,CN,DIRECT'])
    lines.append('FINAL,%s' % g_sel)
    return '\n'.join(lines) + '\n'


def _gen_loon_nodes(proxies):
    names = _unique_ini_names(proxies)
    lines = []
    for p, name in zip(proxies or [], names):
        t = p.get('type') or 'http'
        proto = 'socks5' if t == 'socks5' else ('https' if t == 'https' else 'http')
        parts = ['%s = %s' % (name, proto), str(p.get('server') or ''), str(p.get('port') or '')]
        if p.get('username') or p.get('password'):
            parts.append(json.dumps(str(p.get('username') or ''), ensure_ascii=False))
            parts.append(json.dumps(str(p.get('password') or ''), ensure_ascii=False))
        if t == 'https':
            parts.append('skip-cert-verify=true')
        if t == 'socks5':
            parts.append('udp=true')
        lines.append(', '.join(parts))
    return '\n'.join(lines) + ('\n' if lines else '')


def _gen_loon_conf(proxies, rule_mode='cn', title=''):
    g_sel = '🚀 节点选择'
    g_auto = '♻️ 自动选择'
    names = _unique_ini_names(proxies)
    lines = []
    if title:
        lines.append('# ' + str(title).replace('\n', ' '))
    lines.extend([
        '[General]',
        'ipv6 = true',
        'skip-proxy = 127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, 100.64.0.0/10, localhost, *.local',
        '',
        '[Proxy]',
    ])
    nodes = _gen_loon_nodes(proxies).rstrip('\n')
    if nodes:
        lines.append(nodes)
    lines.extend(['', '[Proxy Group]'])
    sel_list = ([g_auto] if len(names) > 1 else []) + names + ['DIRECT']
    lines.append('%s = select, %s' % (g_sel, ', '.join(sel_list)))
    if len(names) > 1:
        lines.append('%s = url-test, %s, url=http://www.gstatic.com/generate_204, interval=300, tolerance=50' % (g_auto, ', '.join(names)))
    lines.extend([
        '',
        '[Rule]',
        'DOMAIN-SUFFIX,local,DIRECT',
        'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
        'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
        'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
        'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
        'IP-CIDR,100.64.0.0/10,DIRECT,no-resolve',
    ])
    if rule_mode == 'cn':
        lines.extend(['DOMAIN-SUFFIX,cn,DIRECT', 'GEOIP,CN,DIRECT'])
    lines.append('FINAL,%s' % g_sel)
    return '\n'.join(lines) + '\n'


def _gen_quanx_nodes(proxies):
    names = _unique_ini_names(proxies)
    lines = []
    for p, name in zip(proxies or [], names):
        t = p.get('type') or 'http'
        addr = '%s:%s' % (_fmt_host(p.get('server') or ''), p.get('port') or '')
        head = ('socks5=%s' % addr) if t == 'socks5' else ('http=%s' % addr)
        parts = [head]
        if p.get('username') or p.get('password'):
            parts.append('username=%s' % _ini_val(p.get('username') or ''))
            parts.append('password=%s' % _ini_val(p.get('password') or ''))
        if t == 'https':
            parts.extend(['over-tls=true', 'tls-verification=false', 'fast-open=false', 'udp-relay=false'])
        elif t == 'socks5':
            parts.append('udp-relay=true')
        else:
            parts.extend(['fast-open=false', 'udp-relay=false'])
        parts.append('tag=%s' % name)
        lines.append(', '.join(parts))
    return '\n'.join(lines) + ('\n' if lines else '')


def get_format_body(entry, kind):
    fmts = entry.get('formats') or {}
    proxies = entry.get('proxies') or []
    opts = entry.get('options') or {}
    rule_mode = opts.get('rule_mode') or 'cn'
    sr_style = opts.get('sr_style') or 'sr'
    name = entry.get('name') or 'ISP代理'

    if kind == 'clash':
        return entry.get('clash_yaml') or fmts.get('clash') or ''
    if kind == 'singbox':
        return fmts.get('singbox') or _gen_singbox(proxies, rule_mode)
    if kind == 'plain':
        return fmts.get('plain') or '\n'.join(_proxy_uri(p, 'plain') for p in proxies)
    if kind == 'base64':
        if fmts.get('base64'):
            return fmts['base64']
        plain = '\n'.join(_proxy_uri(p, 'plain') for p in proxies)
        return base64.b64encode(plain.encode('utf-8')).decode()
    if kind == 'sr':
        if fmts.get('sr'):
            return fmts['sr']
        sr_lines = '\n'.join(_proxy_uri(p, sr_style) for p in proxies)
        return base64.b64encode(sr_lines.encode('utf-8')).decode()
    if kind in ('surge', 'surfboard'):
        return fmts.get('surge') or _gen_surge_conf(proxies, rule_mode, name)
    if kind == 'loon':
        return fmts.get('loon') or _gen_loon_conf(proxies, rule_mode, name)
    if kind == 'loon_nodes':
        return fmts.get('loon_nodes') or _gen_loon_nodes(proxies)
    if kind == 'quanx':
        return fmts.get('quanx') or _gen_quanx_nodes(proxies)
    return ''


class Handler(BaseHTTPRequestHandler):
    server_version = 'ProxySubTool/1.0.0'

    def log_message(self, fmt, *args):
        sys.stderr.write('[%s] %s %s\n' % (time.strftime('%H:%M:%S'), self.client_address[0], fmt % args))

    def is_local(self):
        return self.client_address[0] in ('127.0.0.1', '::1', '::ffff:127.0.0.1')

    def send(self, code, body, ctype='application/json; charset=utf-8', headers=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False)
        if isinstance(body, str):
            body = body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def read_json(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n > 5 * 1024 * 1024:
            raise ValueError('内容过大')
        data = self.rfile.read(n) if n else b'{}'
        return json.loads(data.decode('utf-8') or '{}')

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path = urlparse(self.path).path
        if path.startswith('/sub/'):
            return self.serve_sub(path)
        if not ARGS.lan_admin and not self.is_local():
            return self.send(403, {'error': '管理页面仅允许本机访问'})
        if path in ('/', '/index.html'):
            return self.serve_file(os.path.join(BASE_DIR, 'index.html'))
        if path.startswith('/static/'):
            rel = path[len('/static/'):].replace('\\', '/')
            full = os.path.normpath(os.path.join(STATIC_DIR, rel))
            if not full.startswith(STATIC_DIR):
                return self.send(404, 'not found', 'text/plain; charset=utf-8')
            return self.serve_file(full)
        if path == '/api/info':
            base = get_base_url()
            return self.send(200, {
                'ok': True,
                'port': ARGS.port,
                'host': ARGS.host,
                'base_url': base,
                'remote_accessible': is_remote_url(base),
            })
        if path == '/api/subs':
            db = load_db()
            items = [{
                'token': t,
                'name': v.get('name'),
                'count': len(v.get('proxies', [])),
                'created': v.get('created'),
                'updated': v.get('updated'),
            } for t, v in db.items()]
            items.sort(key=lambda x: x.get('updated') or 0, reverse=True)
            return self.send(200, items)
        if path.startswith('/api/sub/'):
            token = path.rsplit('/', 1)[-1]
            v = load_db().get(token)
            if not v:
                return self.send(404, {'error': '订阅不存在'})
            return self.send(200, {
                'token': token,
                'name': v.get('name'),
                'options': v.get('options', {}),
                'proxies': v.get('proxies', []),
            })
        self.send(404, {'error': 'not found'})

    def serve_file(self, full_path):
        if not os.path.isfile(full_path):
            return self.send(404, 'not found', 'text/plain; charset=utf-8')
        ctype = {
            '.html': 'text/html; charset=utf-8',
            '.js': 'application/javascript; charset=utf-8',
            '.css': 'text/css; charset=utf-8',
            '.png': 'image/png',
            '.svg': 'image/svg+xml',
            '.ico': 'image/x-icon',
        }.get(os.path.splitext(full_path)[1].lower(), 'application/octet-stream')
        with open(full_path, 'rb') as f:
            self.send(200, f.read(), ctype)

    def serve_sub(self, path):
        parts = [x for x in path.split('/') if x]  # ['sub', token, kind]
        if len(parts) < 2:
            return self.send(404, 'not found', 'text/plain; charset=utf-8')
        token = parts[1]
        raw_kind = (parts[2] if len(parts) > 2 else 'clash').lower()
        v = load_db().get(token)
        if not v:
            return self.send(404, 'subscription not found', 'text/plain; charset=utf-8')
        name = v.get('name') or 'ISP代理'
        title_b64 = 'base64:' + base64.b64encode(name.encode('utf-8')).decode()
        common_hdrs = {
            'profile-update-interval': '24',
            'profile-title': title_b64,
        }

        kind_map = {
            'clash': ('clash', 'text/yaml; charset=utf-8', '.yaml', True),
            'clash.yaml': ('clash', 'text/yaml; charset=utf-8', '.yaml', True),
            'yaml': ('clash', 'text/yaml; charset=utf-8', '.yaml', True),
            'singbox': ('singbox', 'application/json; charset=utf-8', '.json', False),
            'sing-box': ('singbox', 'application/json; charset=utf-8', '.json', False),
            'singbox.json': ('singbox', 'application/json; charset=utf-8', '.json', False),
            'base64': ('base64', 'text/plain; charset=utf-8', '.txt', False),
            'v2ray': ('base64', 'text/plain; charset=utf-8', '.txt', False),
            'v2rayn': ('base64', 'text/plain; charset=utf-8', '.txt', False),
            'v2rayng': ('base64', 'text/plain; charset=utf-8', '.txt', False),
            'sub': ('base64', 'text/plain; charset=utf-8', '.txt', False),
            'plain': ('plain', 'text/plain; charset=utf-8', '.txt', False),
            'uri': ('plain', 'text/plain; charset=utf-8', '.txt', False),
            'txt': ('plain', 'text/plain; charset=utf-8', '.txt', False),
            'sr': ('sr', 'text/plain; charset=utf-8', '.txt', False),
            'shadowrocket': ('sr', 'text/plain; charset=utf-8', '.txt', False),
            'surge': ('surge', 'text/plain; charset=utf-8', '.conf', False),
            'surge.conf': ('surge', 'text/plain; charset=utf-8', '.conf', False),
            'surfboard': ('surfboard', 'text/plain; charset=utf-8', '.conf', False),
            'surfboard.conf': ('surfboard', 'text/plain; charset=utf-8', '.conf', False),
            'loon': ('loon', 'text/plain; charset=utf-8', '.conf', False),
            'loon.conf': ('loon', 'text/plain; charset=utf-8', '.conf', False),
            'loon-nodes': ('loon_nodes', 'text/plain; charset=utf-8', '.txt', False),
            'loon_nodes': ('loon_nodes', 'text/plain; charset=utf-8', '.txt', False),
            'quanx': ('quanx', 'text/plain; charset=utf-8', '.txt', False),
            'qx': ('quanx', 'text/plain; charset=utf-8', '.txt', False),
            'quantumultx': ('quanx', 'text/plain; charset=utf-8', '.txt', False),
            'quantumult-x': ('quanx', 'text/plain; charset=utf-8', '.txt', False),
        }

        spec = kind_map.get(raw_kind)
        if not spec and raw_kind.startswith('clash'):
            spec = kind_map['clash']
        if not spec:
            return self.send(404, 'unknown format', 'text/plain; charset=utf-8')

        norm_kind, ctype, ext, attach = spec
        body = get_format_body(v, norm_kind)
        if not body:
            return self.send(404, 'empty config', 'text/plain; charset=utf-8')

        if norm_kind in ('surge', 'surfboard') and not body.startswith('#!MANAGED-CONFIG'):
            req_host = self.headers.get('Host')
            if ARGS.public_url:
                self_url = '%s/sub/%s/%s' % (get_base_url(), token, norm_kind)
            elif req_host:
                self_url = 'http://%s/sub/%s/%s' % (req_host, token, norm_kind)
            else:
                self_url = '%s/sub/%s/%s' % (get_base_url(), token, norm_kind)
            body = '#!MANAGED-CONFIG %s interval=86400 strict=false\n%s' % (self_url, body)

        hdrs = dict(common_hdrs)
        if attach or ext in ('.json', '.conf'):
            fn = quote(name + ext)
            hdrs['Content-Disposition'] = "attachment; filename*=UTF-8''%s" % fn
        return self.send(200, body, ctype, hdrs)

    def do_POST(self):
        if not ARGS.lan_admin and not self.is_local():
            return self.send(403, {'error': '管理页面仅允许本机访问'})
        path = urlparse(self.path).path
        try:
            body = self.read_json()
        except Exception as e:
            return self.send(400, {'error': '请求格式错误: %s' % e})

        try:
            if path == '/api/save':
                proxies = body.get('proxies') or []
                clash_yaml = body.get('clash_yaml') or ''
                formats = body.get('formats') if isinstance(body.get('formats'), dict) else {}
                if not clash_yaml and isinstance(formats.get('clash'), str):
                    clash_yaml = formats.get('clash')
                if not isinstance(proxies, list) or not proxies or not isinstance(clash_yaml, str) or not clash_yaml.strip():
                    return self.send(400, {'error': '没有可用的代理节点'})
                name = (str(body.get('name') or 'ISP代理')).strip()[:60] or 'ISP代理'
                opts = body.get('options') or {}
                allowed_fmts = ('singbox', 'plain', 'base64', 'sr', 'surge', 'loon', 'loon_nodes', 'quanx')
                clean_fmts = {k: v for k, v in formats.items() if k in allowed_fmts and isinstance(v, str)}
                with LOCK:
                    db = load_db()
                    token = body.get('token') or ''
                    now = int(time.time())
                    if token not in db:
                        token = secrets.token_urlsafe(12)
                        db[token] = {'created': now}
                    db[token].update({
                        'name': name,
                        'proxies': proxies,
                        'options': opts,
                        'clash_yaml': clash_yaml,
                        'formats': clean_fmts,
                        'updated': now,
                    })
                    save_db(db)
                base = get_base_url()
                return self.send(200, {
                    'token': token,
                    'name': db[token]['name'],
                    'base_url': base,
                    'remote_accessible': is_remote_url(base),
                })
            if path == '/api/delete':
                with LOCK:
                    db = load_db()
                    db.pop(body.get('token', ''), None)
                    save_db(db)
                return self.send(200, {'ok': True})
        except Exception as e:
            return self.send(500, {'error': '服务器错误: %s' % e})
        self.send(404, {'error': 'not found'})


def main():
    global ARGS
    ap = argparse.ArgumentParser(description='ISP 代理 → 全平台主流软件一键导入')
    ap.add_argument('--port', type=int, default=8866)
    ap.add_argument('--host', default='127.0.0.1', help='监听地址，默认仅本机 127.0.0.1 (不触发防火墙)；填 0.0.0.0 支持局域网手机扫码拉取订阅')
    ap.add_argument('--public-url', default=os.environ.get('PUBLIC_URL', ''), help='部署在公网服务器时的外部访问地址')
    ap.add_argument('--lan-admin', action='store_true', help='允许非本机打开管理页面')
    ap.add_argument('--no-browser', action='store_true')
    ARGS = ap.parse_args()

    try:
        srv = ThreadingHTTPServer((ARGS.host, ARGS.port), Handler)
    except OSError as e:
        print('端口 %d 被占用或无法监听: %s\n可用 --port 换一个端口' % (ARGS.port, e))
        sys.exit(1)

    url = 'http://127.0.0.1:%d/' % ARGS.port
    base = get_base_url()
    print('=' * 64)
    print(' ISP 代理工具已启动 (%s)' % ('仅本机 127.0.0.1，不会触发防火墙' if not is_remote_url(base) else '远程/局域网订阅地址: ' + base))
    print(' 打开网页: %s' % url)
    print(' - 电脑端: Clash / v2rayN / sing-box / Hiddify / Karing / Surge / Stash / Loon / QX')
    print(' - 手机端: Shadowrocket / v2rayNG / NekoBox / CMFA / FlClash / SFI / SFA / QX / Surge / Loon / Stash / Egern / Surfboard')
    print('=' * 64)
    if not ARGS.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
