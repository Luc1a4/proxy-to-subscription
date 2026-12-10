(function (root) {
  'use strict';

  const TYPE_ALIASES = {
    http: 'http',
    https: 'https',
    socks: 'socks5',
    socks5: 'socks5',
    socks5h: 'socks5',
    sock5: 'socks5',
    s5: 'socks5',
    socks4: 'socks5',
    socks4a: 'socks5',
  };

  const UNSUPPORTED_SCHEMES = new Set([
    'ss', 'ssr', 'vmess', 'vless', 'trojan', 'hysteria', 'hysteria2',
    'hy2', 'tuic', 'wireguard', 'wg', 'snell', 'anytls',
  ]);

  const IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  const DOMAIN_RE = /^(?=.{1,253}$)(?!-)([A-Za-z0-9_-]{1,63}\.)+[A-Za-z][A-Za-z0-9-]{1,62}$/;
  const IPV6_RE = /^[0-9a-fA-F]{0,4}(:[0-9a-fA-F]{0,4}){2,7}$/;
  const URI_RE = /([A-Za-z][A-Za-z0-9+.-]{1,15}):\/\/\S+/g;

  class ParseError extends Error {}

  // ----------------------------------------------------------------- 基础工具
  function cleanHost(h) {
    let s = String(h || '').trim();
    if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
    return s;
  }

  function isHost(s) {
    const h = cleanHost(s);
    if (!h) return false;
    const colonCount = (h.match(/:/g) || []).length;
    return (
      IPV4_RE.test(h) ||
      DOMAIN_RE.test(h) ||
      h.toLowerCase() === 'localhost' ||
      (colonCount >= 2 && IPV6_RE.test(h))
    );
  }

  function isPort(s) {
    const t = String(s ?? '').trim();
    if (!/^\d+$/.test(t)) return false;
    const n = Number(t);
    return n >= 1 && n <= 65535;
  }

  function splitHostPort(s) {
    const t = String(s || '').trim().replace(/\/+$/, '');
    const m6 = t.match(/^\[([0-9a-fA-F:.]+)\]:(\d{1,5})$/);
    if (m6 && isPort(m6[2])) return [m6[1], parseInt(m6[2], 10)];
    const idx = t.indexOf(':');
    if (idx > 0 && idx === t.lastIndexOf(':')) {
      const h = t.slice(0, idx);
      const p = t.slice(idx + 1);
      if (isHost(h) && isPort(p)) return [cleanHost(h), parseInt(p, 10)];
    }
    return null;
  }

  function b64EncodeUtf8(str) {
    const bytes = new TextEncoder().encode(String(str));
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64DecodeText(s) {
    let raw = String(s || '').replace(/\s+/g, '');
    if (raw.length < 4 || !/^[A-Za-z0-9+/=_-]+$/.test(raw)) return null;
    raw = raw.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    const pad = '='.repeat((4 - (raw.length % 4)) % 4);
    try {
      const bin = atob(raw + pad);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (!text) return null;
      // Reject control chars other than \r \n \t
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) {
          return null;
        }
      }
      return text;
    } catch (_) {
      return null;
    }
  }

  function safeDecodeURIComponent(s) {
    try {
      return decodeURIComponent(s);
    } catch (_) {
      return s;
    }
  }

  function normType(t) {
    if (!t) return null;
    const s = String(t).trim().toLowerCase().replace(/(代理|proxy)$/, '').trim();
    return TYPE_ALIASES[s] || null;
  }

  function stripWrapping(s) {
    let t = String(s || '').trim().replace(/^[,;]+|[,;]+$/g, '').trim();
    if (t.length >= 2 && t[0] === t[t.length - 1] && `"'` .includes(t[0])) {
      t = t.slice(1, -1).trim();
    }
    return t;
  }

  function mkProxy(host, port, user = '', pwd = '', ptype = null, name = '') {
    const h = cleanHost(host);
    if (!isHost(h)) throw new ParseError('主机地址无效: ' + h);
    if (!isPort(port)) throw new ParseError('端口无效: ' + port);
    return {
      type: ptype || null,
      server: h,
      port: parseInt(String(port).trim(), 10),
      username: user == null ? '' : String(user),
      password: pwd == null ? '' : String(pwd),
      name: String(name || '').trim(),
    };
  }

  function splitCreds(s, isUri) {
    let raw = s || '';
    if (!raw.includes(':')) {
      const dec = b64DecodeText(raw);
      if (dec && dec.includes(':')) {
        raw = dec;
        isUri = false;
      }
    }
    const idx = raw.indexOf(':');
    let u = idx >= 0 ? raw.slice(0, idx) : raw;
    let p = idx >= 0 ? raw.slice(idx + 1) : '';
    if (isUri) {
      u = safeDecodeURIComponent(u);
      p = safeDecodeURIComponent(p);
    }
    return [u, p];
  }

  // ----------------------------------------------------------------- 纯文本行
  function fromColon(tok, hint = null, name = '') {
    // Handle [ipv6]:port... first so IPv6 colons aren't split blindly
    const m6 = tok.match(/^(?:([A-Za-z0-9]+):)?\[([0-9a-fA-F:.]+)\]:(\d{1,5})(?::(.*))?$/);
    if (m6 && isHost(m6[2]) && isPort(m6[3])) {
      const h2 = m6[1] ? normType(m6[1]) : null;
      let user = '', pwd = '';
      if (m6[4]) {
        const idx = m6[4].indexOf(':');
        user = idx >= 0 ? m6[4].slice(0, idx) : m6[4];
        pwd = idx >= 0 ? m6[4].slice(idx + 1) : '';
      }
      return mkProxy(m6[2], m6[3], user, pwd, hint || h2, name);
    }

    let t = tok.split(':');
    if (t.length >= 3 && normType(t[0])) {
      hint = hint || normType(t[0]);
      t = t.slice(1);
    }
    if (t.length >= 3 && normType(t[t.length - 1]) && !isPort(t[t.length - 1])) {
      hint = hint || normType(t[t.length - 1]);
      t = t.slice(0, -1);
    }
    const n = t.length;
    if (n >= 2 && isHost(t[0]) && isPort(t[1])) {
      const user = n > 2 ? t[2] : '';
      const pwd = n > 3 ? t.slice(3).join(':') : '';
      return mkProxy(t[0], t[1], user, pwd, hint, name);
    }
    if (n >= 4 && isHost(t[n - 2]) && isPort(t[n - 1])) {
      return mkProxy(t[n - 2], t[n - 1], t[0], t.slice(1, n - 2).join(':'), hint, name);
    }
    return null;
  }

  function fromTokens(parts, hint = null) {
    for (let i = 0; i < parts.length - 1; i++) {
      if (isHost(parts[i]) && isPort(parts[i + 1])) {
        const before = parts.slice(0, i);
        const after = parts.slice(i + 2);
        if (after.length >= 2) {
          return mkProxy(
            parts[i],
            parts[i + 1],
            after[0],
            after[1],
            hint,
            before.concat(after.slice(2)).join(' ')
          );
        }
        if (before.length >= 2 && after.length === 0) {
          return mkProxy(
            parts[i],
            parts[i + 1],
            before[before.length - 2],
            before[before.length - 1],
            hint,
            before.slice(0, -2).join(' ')
          );
        }
        if (before.length === 0 && after.length === 1) {
          return mkProxy(parts[i], parts[i + 1], '', '', hint, after[0]);
        }
        if (before.length === 0 && after.length === 0) {
          return mkProxy(parts[i], parts[i + 1], '', '', hint, '');
        }
        return mkProxy(parts[i], parts[i + 1], '', '', hint, before.concat(after).join(' '));
      }
    }
    return null;
  }

  function parsePlain(line, hint = null, name = '', isUri = false) {
    let s = String(line || '').trim();
    if (!s) throw new ParseError('空行');

    // 1) @ 格式 (无空白)
    if (s.includes('@') && !/\s/.test(s)) {
      const lastAt = s.lastIndexOf('@');
      const left = s.slice(0, lastAt);
      const right = s.slice(lastAt + 1);
      const hp1 = splitHostPort(right);
      if (hp1) {
        const [u, p] = splitCreds(left, isUri);
        return mkProxy(hp1[0], hp1[1], u, p, hint, name);
      }
      const firstAt = s.indexOf('@');
      const left2 = s.slice(0, firstAt);
      const right2 = s.slice(firstAt + 1);
      const hp2 = splitHostPort(left2);
      if (hp2) {
        const [u, p] = splitCreds(right2, isUri);
        return mkProxy(hp2[0], hp2[1], u, p, hint, name);
      }
    }

    // 2) 空白 / 逗号 / 竖线 / 分号 分隔
    const parts = s.split(/[\s,|;，、]+/).filter(Boolean);
    let hint2 = hint;
    const kept = [];
    for (const x of parts) {
      const nt = normType(x);
      if (nt && !isHost(x)) {
        hint2 = hint2 || nt;
      } else {
        kept.push(x);
      }
    }
    if (kept.length >= 2) {
      const expanded = [];
      for (const x of kept) {
        const c1 = x.indexOf(':');
        if (c1 > 0 && c1 === x.lastIndexOf(':') && !x.includes('@')) {
          expanded.push(x.slice(0, c1), x.slice(c1 + 1));
        } else {
          expanded.push(x);
        }
      }
      const r =
        fromTokens(expanded, hint2) ||
        (expanded.length !== kept.length ? fromTokens(kept, hint2) : null);
      if (r) {
        if (name && !r.name) r.name = name;
        return r;
      }
      for (let idx = 0; idx < kept.length; idx++) {
        try {
          const item = parsePlain(kept[idx], hint2, '', isUri);
          const rest = kept.slice(0, idx).concat(kept.slice(idx + 1)).join(' ');
          item.name = item.name || name || rest;
          return item;
        } catch (_) {
          // continue
        }
      }
    } else if (kept.length === 1) {
      s = kept[0];
      hint = hint2;
      if (s.includes('@') && s !== line.trim()) {
        return parsePlain(s, hint, name, isUri);
      }
    }

    // 3) 冒号分隔
    const r = fromColon(s, hint, name);
    if (r) return r;
    throw new ParseError('无法识别的格式');
  }

  // ----------------------------------------------------------------- URI
  function parseUri(text, name = '') {
    const m = String(text || '').trim().match(/^([A-Za-z][A-Za-z0-9+.-]*):\/\/([\s\S]*)$/);
    if (!m) throw new ParseError('不是 URI');
    const scheme = m[1].toLowerCase();
    let rest = m[2].trim();
    if (UNSUPPORTED_SCHEMES.has(scheme)) {
      throw new ParseError(`暂不支持 ${scheme}:// (本工具只处理 HTTP/HTTPS/SOCKS5 代理)`);
    }
    const ptype = TYPE_ALIASES[scheme];
    if (!ptype) throw new ParseError(`未知协议 ${scheme}://`);

    const at = rest.lastIndexOf('@');
    const start = at >= 0 ? at + 1 : 0;
    const hashIdx = rest.indexOf('#', start);
    if (hashIdx >= 0) {
      const frag = safeDecodeURIComponent(rest.slice(hashIdx + 1)).trim();
      name = name || frag;
      rest = rest.slice(0, hashIdx);
    }
    const qIdx = rest.indexOf('?', start);
    if (qIdx >= 0) {
      const qs = new URLSearchParams(rest.slice(qIdx + 1));
      for (const k of ['remarks', 'remark', 'name', 'tag']) {
        const v = qs.get(k);
        if (v && v.trim()) {
          name = name || v.trim();
          break;
        }
      }
      rest = rest.slice(0, qIdx);
    }
    const body = rest.trim();
    const trimmedBody = body.replace(/\/+$/, '');

    if (!body.includes('@') && !splitHostPort(trimmedBody)) {
      const dec = b64DecodeText(body);
      if (dec) {
        const d = dec.trim();
        if (d.includes('://')) return parseUri(d, name);
        return parsePlain(d, ptype, name, false);
      }
    }
    return parsePlain(trimmedBody, ptype, name, true);
  }

  // ----------------------------------------------------------------- JSON / YAML / 键值对
  const KEYMAP = {
    server: ['server', 'host', 'ip', 'address', 'addr', 'hostname', 'proxy_address', 'proxy_host', 'proxy_ip'],
    port: ['port', 'server_port', 'proxy_port', 'ports'],
    username: ['username', 'user', 'login', 'proxy_username', 'auth_user', 'account'],
    password: ['password', 'pass', 'passwd', 'pwd', 'proxy_password', 'auth_pass'],
    type: ['type', 'protocol', 'scheme', 'proxy_type'],
    name: ['name', 'remark', 'remarks', 'tag', 'label', 'country', 'location'],
  };

  function fromObj(o) {
    const low = {};
    for (const [k, v] of Object.entries(o || {})) low[String(k).toLowerCase()] = v;
    const get = (field) => {
      for (const k of KEYMAP[field]) {
        if (k in low && low[k] !== null && low[k] !== undefined && low[k] !== '') return low[k];
      }
      return '';
    };
    const t = get('type');
    if (t && !(String(t).toLowerCase() in TYPE_ALIASES)) {
      throw new ParseError('不支持的类型: ' + t);
    }
    let srv = String(get('server'));
    let port = String(get('port'));
    if (!port) {
      const hp = splitHostPort(srv);
      if (hp) {
        srv = hp[0];
        port = String(hp[1]);
      }
    }
    const p = mkProxy(srv, port, get('username'), get('password'), normType(t), String(get('name')));
    const tlsEnabled =
      String(low.tls || '').toLowerCase() === 'true' ||
      (low.tls && typeof low.tls === 'object' && Boolean(low.tls.enabled));
    if (tlsEnabled && (!p.type || p.type === 'http')) {
      p.type = 'https';
    }
    return p;
  }

  function yamlScalar(v) {
    let s = String(v || '').trim();
    if (s && (s[0] === '"' || s[0] === "'")) {
      const q = s[0];
      const end = s.indexOf(q, 1);
      if (end > 0) {
        const inner = s.slice(1, end);
        if (q === '"') {
          try {
            return JSON.parse('"' + inner + '"');
          } catch (_) {
            return inner;
          }
        }
        return inner.replace(/''/g, "'");
      }
    }
    s = s.split(/\s+#/, 1)[0];
    return s.trim();
  }

  function splitFlow(s) {
    const out = [];
    let cur = '';
    let q = null;
    for (const c of s) {
      if (q) {
        cur += c;
        if (c === q) q = null;
      } else if (c === '"' || c === "'") {
        q = c;
        cur += c;
      } else if (c === ',') {
        out.push(cur);
        cur = '';
      } else {
        cur += c;
      }
    }
    if (cur.trim()) out.push(cur);
    return out;
  }

  function parseClashYaml(text) {
    const items = [];
    let cur = null;
    let curIndent = -1;
    for (const raw of text.split('\n')) {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      let m = raw.match(/^(\s*)-\s*\{(.*)\}\s*$/);
      if (m) {
        const d = {};
        for (const kv of splitFlow(m[2])) {
          const idx = kv.indexOf(':');
          if (idx > 0) {
            const k = kv.slice(0, idx).trim().replace(/^["']|["']$/g, '');
            d[k] = yamlScalar(kv.slice(idx + 1));
          }
        }
        items.push(d);
        cur = null;
        continue;
      }
      m = raw.match(/^(\s*)-\s+([\w-]+)\s*:\s*(.*)$/);
      if (m) {
        cur = { [m[2]]: yamlScalar(m[3]) };
        curIndent = m[1].length;
        items.push(cur);
        continue;
      }
      m = raw.match(/^(\s*)([\w-]+)\s*:\s*(.*)$/);
      if (m && cur !== null && m[1].length > curIndent) {
        cur[m[2]] = yamlScalar(m[3]);
      } else {
        cur = null;
      }
    }
    const proxies = [];
    const errors = [];
    for (const d of items) {
      if (!('server' in d) || !('port' in d)) continue;
      try {
        proxies.push(fromObj(d));
      } catch (e) {
        errors.push({ line: 0, text: String(d.name || d.server), reason: e.message });
      }
    }
    return { proxies, errors };
  }

  const LABELS = [
    ['server', 'ip地址|代理ip|代理地址|服务器地址|主机地址|hostname|server|address|host|addr|ip|地址|主机|服务器|域名'],
    ['port', '端口号|port|端口'],
    ['username', 'username|用户名|账号|帳號|帐号|账户|login|user|用户'],
    ['password', 'password|passwd|密码|密碼|pass|pwd'],
    ['type', 'protocol|scheme|type|协议|类型'],
    ['name', 'remarks|remark|备注|名称|节点名|地区|国家|country|location|name'],
  ];

  // Build label regex without lookbehind so older Safari/WebViews stay compatible
  const LABEL_SRC =
    '(^|[^A-Za-z0-9._-])(' +
    LABELS.map(([k, v]) => `(?<${k}>${v})`).join('|') +
    ')\\s*[:：=]\\s*';
  const KV_DETECT = /(^|[^A-Za-z0-9._-])(ip|host|server|address|地址|主机|服务器|代理ip)\s*[:：=]/im;
  const PORT_DETECT = /(^|[^A-Za-z0-9._-])(port|端口|username|user|password|pass|用户名|账号|帐号|密码)\s*[:：=]/im;

  function parseKv(text, startLine = 1) {
    const proxies = [];
    const errors = [];
    let cur = {};
    let curLine = 0;

    function flush() {
      if (!Object.keys(cur).length) return;
      try {
        const srv = cur.server || '';
        const port = cur.port || '';
        if (srv && !isHost(srv)) {
          const p = parsePlain(srv, normType(cur.type), cur.name || '');
          if (cur.username) p.username = cur.username;
          if (cur.password) p.password = cur.password;
          proxies.push(p);
        } else {
          if (!port && srv) throw new ParseError('缺少端口');
          proxies.push(
            mkProxy(srv, port, cur.username || '', cur.password || '', normType(cur.type), cur.name || '')
          );
        }
      } catch (e) {
        errors.push({ line: curLine, text: JSON.stringify(cur), reason: e.message });
      }
      cur = {};
    }

    const lines = text.split('\n');
    for (let idx = 0; idx < lines.length; idx++) {
      const lineNo = startLine + idx;
      const line = lines[idx].trim();
      if (!line) {
        flush();
        continue;
      }
      const re = new RegExp(LABEL_SRC, 'gi');
      const ms = [];
      let m;
      while ((m = re.exec(line)) !== null) {
        const prefixLen = m[1] ? m[1].length : 0;
        let key = null;
        for (const [k] of LABELS) {
          if (m.groups && m.groups[k] !== undefined) {
            key = k;
            break;
          }
        }
        ms.push({ key, start: m.index + prefixLen, end: m.index + m[0].length });
      }
      if (!ms.length) {
        try {
          for (const p of parseLine(line)) proxies.push(p);
        } catch (_) {
          // ignore prose inside KV block
        }
        continue;
      }
      for (let j = 0; j < ms.length; j++) {
        const item = ms[j];
        const end = j + 1 < ms.length ? ms[j + 1].start : line.length;
        const val = line.slice(item.end, end).trim().replace(/^[,;|，；]+|[,;|，；]+$/g, '').trim();
        if (!val) continue;
        if (item.key in cur) flush();
        if (!Object.keys(cur).length) curLine = lineNo;
        if (item.key === 'server') {
          const hp = splitHostPort(val);
          if (hp) {
            cur.server = hp[0];
            if (!('port' in cur)) cur.port = String(hp[1]);
            continue;
          }
        }
        cur[item.key] = val;
      }
    }
    flush();
    return { proxies, errors };
  }

  // ----------------------------------------------------------------- 总入口
  function parseLine(rawLine) {
    let line = stripWrapping(rawLine);
    if (!line) return [];

    const uris = [...line.matchAll(new RegExp(URI_RE.source, 'g'))];
    if (uris.length === 1 && uris[0][0].includes('#')) {
      const m0 = uris[0];
      const p = parseUri(line.slice(m0.index).replace(/[,;"']+$/, ''));
      const rest = line.slice(0, m0.index).replace(/[\s:：\-|,，=>]+/g, ' ').trim();
      if (rest && !p.name) p.name = rest;
      return [p];
    }
    if (uris.length) {
      const rest = line
        .replace(new RegExp(URI_RE.source, 'g'), ' ')
        .replace(/[\s:：\-|,，=>]+/g, ' ')
        .trim();
      const out = [];
      for (const m of uris) {
        const p = parseUri(m[0].replace(/[,;"']+$/, ''));
        if (uris.length === 1 && rest && !p.name) p.name = rest;
        out.push(p);
      }
      return out;
    }

    let name = '';
    const hm = line.match(/\s+#\s*(.+)$/);
    if (hm) {
      name = hm[1].trim();
      line = line.slice(0, hm.index);
    }
    return [parsePlain(line, null, name)];
  }

  function parseText(input) {
    const text = String(input || '').replace(/^\ufeff/, '').replace(/\r\n/g, '\n').trim();
    if (!text) return { proxies: [], errors: [] };

    // 整段 Base64 订阅
    if (/^[A-Za-z0-9+/=_\-\s]+$/.test(text) && text.length >= 16) {
      const dec = b64DecodeText(text);
      if (dec && (dec.includes('://') || dec.includes('\n'))) {
        return parseText(dec);
      }
    }

    // JSON
    if (text[0] === '[' || text[0] === '{') {
      let data = null;
      try {
        data = JSON.parse(text);
      } catch (_) {
        data = null;
      }
      if (data !== null) {
        let isSingboxOutbounds = false;
        if (!Array.isArray(data) && typeof data === 'object') {
          if (Array.isArray(data.outbounds)) {
            data = data.outbounds;
            isSingboxOutbounds = true;
          } else {
            data = data.proxies || data.data || [data];
          }
        }
        const SINGBOX_SKIP = new Set(['selector', 'urltest', 'direct', 'block', 'dns']);
        const proxies = [];
        const errors = [];
        if (Array.isArray(data)) {
          data.forEach((o, i) => {
            try {
              if (o && typeof o === 'object') {
                if (isSingboxOutbounds && SINGBOX_SKIP.has(String(o.type || '').toLowerCase())) return;
                proxies.push(fromObj(o));
              } else if (typeof o === 'string') proxies.push(...parseLine(o));
            } catch (e) {
              errors.push({ line: i + 1, text: JSON.stringify(o).slice(0, 120), reason: e.message });
            }
          });
        }
        return { proxies, errors };
      }
    }

    // Clash YAML
    if (/^\s*proxies\s*:/m.test(text) || /^\s*-\s*\{.*\bserver\s*:/m.test(text)) {
      const res = parseClashYaml(text);
      if (res.proxies.length || res.errors.length) return res;
    }

    // 键值对
    if (KV_DETECT.test(text) && PORT_DETECT.test(text)) {
      const res = parseKv(text);
      if (res.proxies.length) return res;
    }

    // 逐行
    const proxies = [];
    const errors = [];
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const s = lines[i].trim();
      if (!s || s.startsWith('//') || s.startsWith('#')) continue;
      try {
        proxies.push(...parseLine(s));
      } catch (e) {
        errors.push({ line: i + 1, text: s.slice(0, 160), reason: e.message });
      }
    }
    return { proxies, errors };
  }

  function finalize(proxies, defaultType = 'http', prefix = 'ISP') {
    const def = TYPE_ALIASES[String(defaultType || 'http').toLowerCase()] || 'http';
    const out = [];
    const seen = new Set();
    const names = new Set();

    for (const raw of proxies || []) {
      const p = mkProxy(
        raw.server,
        raw.port,
        raw.username,
        raw.password,
        TYPE_ALIASES[String(raw.type || def).toLowerCase()] || def,
        raw.name
      );
      const key = `${p.type}|${p.server.toLowerCase()}|${p.port}|${p.username}|${p.password}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }

    const width = Math.max(2, String(out.length).length);
    out.forEach((p, idx) => {
      const base = (p.name || '').trim() || `${prefix || 'ISP'}-${String(idx + 1).padStart(width, '0')}`;
      let name = base;
      let k = 2;
      while (names.has(name)) {
        name = `${base}-${k}`;
        k++;
      }
      names.add(name);
      p.name = name;
    });
    return out;
  }

  // ----------------------------------------------------------------- 输出
  function fmtHost(h) {
    return h.includes(':') ? `[${h}]` : h;
  }

  function shadowrocketUri(p, style = 'sr') {
    const t = p.type || 'http';
    const host = fmtHost(p.server);
    const hasAuth = Boolean(p.username || p.password);
    const encName = encodeURIComponent(p.name || '');

    // 'sr' (推荐): SOCKS5 使用小火箭原生 socks://BASE64(user:pass@host:port)#name，避免密码特殊字符问题；HTTP/HTTPS 用明文 URL 编码凭据
    if (style === 'sr' && t === 'socks5') {
      const raw = (hasAuth ? `${p.username || ''}:${p.password || ''}@` : '') + `${host}:${p.port}`;
      return `socks://${b64EncodeUtf8(raw)}#${encName}`;
    }
    if (style === 'base64') {
      const scheme = t === 'socks5' ? 'socks' : t;
      const raw = (hasAuth ? `${p.username || ''}:${p.password || ''}@` : '') + `${host}:${p.port}`;
      return `${scheme}://${b64EncodeUtf8(raw)}#${encName}`;
    }

    const scheme = t === 'socks5' ? 'socks5' : t;
    const auth = hasAuth
      ? `${encodeURIComponent(p.username || '')}:${encodeURIComponent(p.password || '')}@`
      : '';
    return `${scheme}://${auth}${host}:${p.port}#${encName}`;
  }

  function clashYaml(proxies, ruleMode = 'cn', title = '') {
    const GROUP_SELECT = '🚀 节点选择';
    const GROUP_AUTO = '♻️ 自动选择';
    const q = (s) => JSON.stringify(String(s));
    const L = [];
    if (title) L.push('# ' + String(title).replace(/\n/g, ' '));
    L.push(
      'mixed-port: 7890',
      'allow-lan: false',
      'mode: rule',
      'log-level: info',
      'ipv6: true',
      'unified-delay: true',
      '',
      'proxies:'
    );
    for (const p of proxies) {
      L.push(`  - name: ${q(p.name)}`);
      L.push(`    type: ${p.type === 'socks5' ? 'socks5' : 'http'}`);
      L.push(`    server: ${q(p.server)}`);
      L.push(`    port: ${p.port}`);
      if (p.username) L.push(`    username: ${q(p.username)}`);
      if (p.password) L.push(`    password: ${q(p.password)}`);
      if (p.type === 'https') {
        L.push('    tls: true');
        L.push('    skip-cert-verify: true');
      }
      if (p.type === 'socks5') L.push('    udp: true');
    }
    const names = proxies.map((p) => p.name);
    L.push('', 'proxy-groups:', `  - name: ${q(GROUP_SELECT)}`, '    type: select', '    proxies:');
    if (names.length > 1) L.push(`      - ${q(GROUP_AUTO)}`);
    for (const n of names) L.push(`      - ${q(n)}`);
    L.push('      - DIRECT');
    if (names.length > 1) {
      L.push(
        `  - name: ${q(GROUP_AUTO)}`,
        '    type: url-test',
        '    url: "http://www.gstatic.com/generate_204"',
        '    interval: 300',
        '    tolerance: 50',
        '    proxies:'
      );
      for (const n of names) L.push(`      - ${q(n)}`);
    }
    L.push(
      '',
      'rules:',
      '  - DOMAIN-SUFFIX,local,DIRECT',
      '  - IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
      '  - IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
      '  - IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
      '  - IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
      '  - IP-CIDR,100.64.0.0/10,DIRECT,no-resolve'
    );
    if (ruleMode === 'cn') {
      L.push('  - DOMAIN-SUFFIX,cn,DIRECT', '  - GEOIP,CN,DIRECT');
    }
    L.push(`  - MATCH,${GROUP_SELECT}`);
    return L.join('\n') + '\n';
  }

  function safeIniName(name, fallback = 'ISP') {
    const cleaned = String(name || '')
      .replace(/[\r\n,=]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned || fallback;
  }

  function uniqueIniNames(proxies) {
    const used = new Set();
    return (proxies || []).map((p, idx) => {
      const base = safeIniName(p.name, `ISP-${idx + 1}`);
      let name = base;
      let k = 2;
      while (used.has(name)) {
        name = `${base}-${k}`;
        k++;
      }
      used.add(name);
      return name;
    });
  }

  function iniVal(v) {
    const s = String(v ?? '');
    if (/[\s,"'#;=]/.test(s)) return JSON.stringify(s);
    return s;
  }

  function plainUri(p) {
    return shadowrocketUri(p, 'plain');
  }

  function plainUris(proxies) {
    return (proxies || []).map((p) => plainUri(p));
  }

  function base64Sub(proxies, style = 'plain') {
    const lines = (proxies || []).map((p) => shadowrocketUri(p, style));
    return b64EncodeUtf8(lines.join('\n'));
  }

  function singboxJson(proxies, ruleMode = 'cn', title = '') {
    const GROUP_SELECT = '🚀 节点选择';
    const GROUP_AUTO = '♻️ 自动选择';
    const names = (proxies || []).map((p) => p.name);
    const outbounds = [];

    const selectMembers = [];
    if (names.length > 1) selectMembers.push(GROUP_AUTO);
    selectMembers.push(...names, 'direct');

    outbounds.push({
      type: 'selector',
      tag: GROUP_SELECT,
      outbounds: selectMembers,
      default: names.length > 1 ? GROUP_AUTO : (names[0] || 'direct'),
    });

    if (names.length > 1) {
      outbounds.push({
        type: 'urltest',
        tag: GROUP_AUTO,
        outbounds: names.slice(),
        url: 'http://www.gstatic.com/generate_204',
        interval: '5m',
        tolerance: 50,
      });
    }

    for (const p of proxies || []) {
      const node = {
        type: p.type === 'socks5' ? 'socks' : 'http',
        tag: p.name,
        server: p.server,
        server_port: Number(p.port),
      };
      if (p.type === 'socks5') node.version = '5';
      if (p.username) node.username = p.username;
      if (p.password) node.password = p.password;
      if (p.type === 'https') {
        node.tls = { enabled: true, insecure: true };
      }
      outbounds.push(node);
    }

    outbounds.push({ type: 'direct', tag: 'direct' });

    const rules = [{ ip_is_private: true, outbound: 'direct' }];
    const route = {
      auto_detect_interface: true,
      final: GROUP_SELECT,
      rules,
    };

    if (ruleMode === 'cn') {
      rules.push({ domain_suffix: ['cn'], outbound: 'direct' });
      rules.push({ rule_set: ['geoip-cn'], outbound: 'direct' });
      route.rule_set = [
        {
          tag: 'geoip-cn',
          type: 'remote',
          format: 'binary',
          url: 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-cn.srs',
          download_detour: GROUP_SELECT,
        },
      ];
    }

    const cfg = {
      log: { level: 'info', timestamp: true },
      inbounds: [
        {
          type: 'mixed',
          tag: 'mixed-in',
          listen: '127.0.0.1',
          listen_port: 7890,
        },
      ],
      outbounds,
      route,
    };
    if (title) {
      // Keep strict valid JSON (no comments); title is handled by profile metadata/filename
    }
    return JSON.stringify(cfg, null, 2) + '\n';
  }

  function surgeNodes(proxies) {
    const names = uniqueIniNames(proxies);
    const L = [];
    (proxies || []).forEach((p, idx) => {
      const name = names[idx];
      const proto = p.type === 'socks5' ? 'socks5' : p.type === 'https' ? 'https' : 'http';
      const parts = [`${name} = ${proto}`, p.server, String(p.port)];
      if (p.username || p.password) {
        parts.push(`username=${iniVal(p.username || '')}`);
        parts.push(`password=${iniVal(p.password || '')}`);
      }
      if (p.type === 'https') {
        parts.push('skip-cert-verify=true');
      }
      L.push(parts.join(', '));
    });
    return L.join('\n') + (L.length ? '\n' : '');
  }

  function surgeConf(proxies, ruleMode = 'cn', title = '', managedUrl = '') {
    const GROUP_SELECT = '🚀 节点选择';
    const GROUP_AUTO = '♻️ 自动选择';
    const names = uniqueIniNames(proxies);
    const L = [];
    if (managedUrl) {
      L.push(`#!MANAGED-CONFIG ${managedUrl} interval=86400 strict=false`);
    }
    if (title) L.push('# ' + String(title).replace(/\n/g, ' '));
    L.push(
      '[General]',
      'loglevel = notify',
      'ipv6 = true',
      'skip-proxy = 127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, 100.64.0.0/10, localhost, *.local',
      '',
      '[Proxy]'
    );
    const nodesText = surgeNodes(proxies).trimEnd();
    if (nodesText) L.push(nodesText);

    L.push('', '[Proxy Group]');
    const selList = names.length > 1 ? [GROUP_AUTO, ...names, 'DIRECT'] : [...names, 'DIRECT'];
    L.push(`${GROUP_SELECT} = select, ${selList.join(', ')}`);
    if (names.length > 1) {
      L.push(
        `${GROUP_AUTO} = url-test, ${names.join(', ')}, url=http://www.gstatic.com/generate_204, interval=300, tolerance=50`
      );
    }

    L.push(
      '',
      '[Rule]',
      'DOMAIN-SUFFIX,local,DIRECT',
      'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
      'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
      'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
      'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
      'IP-CIDR,100.64.0.0/10,DIRECT,no-resolve'
    );
    if (ruleMode === 'cn') {
      L.push('DOMAIN-SUFFIX,cn,DIRECT', 'GEOIP,CN,DIRECT');
    }
    L.push(`FINAL,${GROUP_SELECT}`);
    return L.join('\n') + '\n';
  }

  function loonNodes(proxies) {
    const names = uniqueIniNames(proxies);
    const L = [];
    (proxies || []).forEach((p, idx) => {
      const name = names[idx];
      const proto = p.type === 'socks5' ? 'socks5' : p.type === 'https' ? 'https' : 'http';
      const parts = [`${name} = ${proto}`, p.server, String(p.port)];
      if (p.username || p.password) {
        parts.push(JSON.stringify(String(p.username || '')));
        parts.push(JSON.stringify(String(p.password || '')));
      }
      if (p.type === 'https') parts.push('skip-cert-verify=true');
      if (p.type === 'socks5') parts.push('udp=true');
      L.push(parts.join(', '));
    });
    return L.join('\n') + (L.length ? '\n' : '');
  }

  function loonConf(proxies, ruleMode = 'cn', title = '') {
    const GROUP_SELECT = '🚀 节点选择';
    const GROUP_AUTO = '♻️ 自动选择';
    const names = uniqueIniNames(proxies);
    const L = [];
    if (title) L.push('# ' + String(title).replace(/\n/g, ' '));
    L.push(
      '[General]',
      'ipv6 = true',
      'skip-proxy = 127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, 100.64.0.0/10, localhost, *.local',
      '',
      '[Proxy]'
    );
    const nodesText = loonNodes(proxies).trimEnd();
    if (nodesText) L.push(nodesText);

    L.push('', '[Proxy Group]');
    const selList = names.length > 1 ? [GROUP_AUTO, ...names, 'DIRECT'] : [...names, 'DIRECT'];
    L.push(`${GROUP_SELECT} = select, ${selList.join(', ')}`);
    if (names.length > 1) {
      L.push(
        `${GROUP_AUTO} = url-test, ${names.join(', ')}, url=http://www.gstatic.com/generate_204, interval=300, tolerance=50`
      );
    }

    L.push(
      '',
      '[Rule]',
      'DOMAIN-SUFFIX,local,DIRECT',
      'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
      'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
      'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
      'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
      'IP-CIDR,100.64.0.0/10,DIRECT,no-resolve'
    );
    if (ruleMode === 'cn') {
      L.push('DOMAIN-SUFFIX,cn,DIRECT', 'GEOIP,CN,DIRECT');
    }
    L.push(`FINAL,${GROUP_SELECT}`);
    return L.join('\n') + '\n';
  }

  function quanxNodes(proxies) {
    const names = uniqueIniNames(proxies);
    const L = [];
    (proxies || []).forEach((p, idx) => {
      const name = names[idx];
      const addr = `${fmtHost(p.server)}:${p.port}`;
      const head = p.type === 'socks5' ? `socks5=${addr}` : `http=${addr}`;
      const parts = [head];
      if (p.username || p.password) {
        parts.push(`username=${iniVal(p.username || '')}`);
        parts.push(`password=${iniVal(p.password || '')}`);
      }
      if (p.type === 'https') {
        parts.push('over-tls=true', 'tls-verification=false', 'fast-open=false', 'udp-relay=false');
      } else if (p.type === 'socks5') {
        parts.push('udp-relay=true');
      } else {
        parts.push('fast-open=false', 'udp-relay=false');
      }
      parts.push(`tag=${name}`);
      L.push(parts.join(', '));
    });
    return L.join('\n') + (L.length ? '\n' : '');
  }

  function buildAllFormats(proxies, ruleMode = 'cn', title = '', srStyle = 'sr') {
    const clash = clashYaml(proxies, ruleMode, title);
    const singbox = singboxJson(proxies, ruleMode, title);
    const plain = plainUris(proxies).join('\n');
    const base64 = base64Sub(proxies, 'plain');
    const srLines = (proxies || []).map((p) => shadowrocketUri(p, srStyle)).join('\n');
    const sr = b64EncodeUtf8(srLines);
    const surge = surgeConf(proxies, ruleMode, title);
    const surge_nodes = surgeNodes(proxies);
    const loon = loonConf(proxies, ruleMode, title);
    const loon_nodes = loonNodes(proxies);
    const quanx = quanxNodes(proxies);
    return {
      clash,
      singbox,
      plain,
      base64,
      sr,
      sr_lines: srLines,
      surge,
      surge_nodes,
      loon,
      loon_nodes,
      quanx,
    };
  }

  function buildSchemeUrls(baseUrl, token, name = 'ISP代理') {
    const base = String(baseUrl || '').replace(/\/+$/, '');
    const enc = encodeURIComponent;
    const sub = (fmt) => `${base}/sub/${token}/${fmt}`;
    const qxPayload = JSON.stringify({
      server_remote: [`${sub('quanx')}, tag=${safeIniName(name, 'ISP')}, enabled=true`],
    });
    return {
      sub: {
        clash: sub('clash'),
        singbox: sub('singbox'),
        base64: sub('base64'),
        plain: sub('plain'),
        sr: sub('sr'),
        surge: sub('surge'),
        surfboard: sub('surfboard'),
        loon: sub('loon'),
        loon_nodes: sub('loon-nodes'),
        quanx: sub('quanx'),
      },
      scheme: {
        clash: `clash://install-config?url=${enc(sub('clash'))}&name=${enc(name)}`,
        singbox: `sing-box://import-remote-profile?url=${enc(sub('singbox'))}#${enc(name)}`,
        hiddify: `hiddify://import/${sub('clash')}#${enc(name)}`,
        karing: `karing://install-config?url=${enc(sub('clash'))}&name=${enc(name)}`,
        v2rayng: `v2rayng://install-sub?url=${enc(sub('base64'))}&name=${enc(name)}`,
        shadowrocket: `shadowrocket://add/sub://${b64EncodeUtf8(sub('sr'))}?remark=${enc(name)}`,
        surge: `surge:///install-config?url=${enc(sub('surge'))}`,
        surfboard: `surfboard:///install-config?url=${enc(sub('surfboard'))}`,
        stash: `stash://install-config?url=${enc(sub('clash'))}&name=${enc(name)}`,
        egern: `egern:/profiles/new?name=${enc(name)}&url=${enc(sub('clash'))}`,
        loon: `loon://import?nodelist=${enc(sub('loon-nodes'))}&name=${enc(name)}`,
        loonFull: `loon://import?sub=${enc(sub('loon'))}`,
        quanx: `quantumult-x:///add-resource?remote-resource=${enc(qxPayload)}`,
      },
    };
  }

  const api = {
    ParseError,
    parseText,
    parseLine,
    parseUri,
    finalize,
    shadowrocketUri,
    plainUri,
    plainUris,
    base64Sub,
    clashYaml,
    singboxJson,
    surgeNodes,
    surgeConf,
    loonNodes,
    loonConf,
    quanxNodes,
    buildAllFormats,
    buildSchemeUrls,
    b64EncodeUtf8,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ProxyParser = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
