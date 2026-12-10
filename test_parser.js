const assert = require('assert');
const P = require('./static/parser.js');

const CASES = [
  ['1.2.3.4:8080', [[null, '1.2.3.4', 8080, '', '', '']]],
  ['1.2.3.4:8080:user1:p@ss:w', [[null, '1.2.3.4', 8080, 'user1', 'p@ss:w', '']]],
  ['user1:pass1:1.2.3.4:8080', [[null, '1.2.3.4', 8080, 'user1', 'pass1', '']]],
  ['user1:pass1@1.2.3.4:8080', [[null, '1.2.3.4', 8080, 'user1', 'pass1', '']]],
  ['1.2.3.4:8080@user1:pass1', [[null, '1.2.3.4', 8080, 'user1', 'pass1', '']]],
  ['1.2.3.4 8080 user1 pass1 美国 住宅', [[null, '1.2.3.4', 8080, 'user1', 'pass1', '美国 住宅']]],
  ['1.2.3.4\t8080\tuser1\tpass1', [[null, '1.2.3.4', 8080, 'user1', 'pass1', '']]],
  ['1.2.3.4,8080,user1,pass1', [[null, '1.2.3.4', 8080, 'user1', 'pass1', '']]],
  ['1.2.3.4|8080|user1|pass1', [[null, '1.2.3.4', 8080, 'user1', 'pass1', '']]],
  ['1.2.3.4:8080 user1 pass1', [[null, '1.2.3.4', 8080, 'user1', 'pass1', '']]],
  ['1.2.3.4:8080 美国', [[null, '1.2.3.4', 8080, '', '', '美国']]],
  ['1.2.3.4:8080:u:p 日本东京', [[null, '1.2.3.4', 8080, 'u', 'p', '日本东京']]],
  ['socks5 1.2.3.4 1080 u p', [['socks5', '1.2.3.4', 1080, 'u', 'p', '']]],
  ['socks5://u:p%40x@1.2.3.4:1080#HK%201', [['socks5', '1.2.3.4', 1080, 'u', 'p@x', 'HK 1']]],
  ['http://u:p@gate.example.com:7777', [['http', 'gate.example.com', 7777, 'u', 'p', '']]],
  ['https://u:p@1.2.3.4:443/', [['https', '1.2.3.4', 443, 'u', 'p', '']]],
  ['socks5h://1.2.3.4:1080:u:p', [['socks5', '1.2.3.4', 1080, 'u', 'p', '']]],
  ['socks://dXNlcjpwYXNzQDEuMi4zLjQ6MTA4MA==#n1', [['socks5', '1.2.3.4', 1080, 'user', 'pass', 'n1']]],
  ['socks://dXNlcjpwYXNz@1.2.3.4:1080#n2', [['socks5', '1.2.3.4', 1080, 'user', 'pass', 'n2']]],
  ['美国节点: http://u:p@1.2.3.4:80', [['http', '1.2.3.4', 80, 'u', 'p', '美国节点']]],
  ['gate.example.com:7000:user-zone-us-session-abc:Pa55w0rd', [[null, 'gate.example.com', 7000, 'user-zone-us-session-abc', 'Pa55w0rd', '']]],
  ['[2001:db8::1]:1080:u:p', [[null, '2001:db8::1', 1080, 'u', 'p', '']]],
  ['IP: 1.2.3.4\n端口: 8080\n用户名: aa\n密码: bb\n\nIP：5.6.7.8 端口：9090 账号：cc 密码：dd 类型: socks5',
    [[null, '1.2.3.4', 8080, 'aa', 'bb', ''], ['socks5', '5.6.7.8', 9090, 'cc', 'dd', '']]],
  ['Host: 1.2.3.4:3128, Username: x, Password: y', [[null, '1.2.3.4', 3128, 'x', 'y', '']]],
  ['[{"ip":"1.2.3.4","port":"8080","username":"a","password":"b","protocol":"socks5"}]',
    [['socks5', '1.2.3.4', 8080, 'a', 'b', '']]],
  ["proxies:\n  - {name: 'A', type: socks5, server: 1.2.3.4, port: 1080, username: u, password: p}\n  - name: B\n    type: http\n    server: h.example.com\n    port: 80\n    tls: true\nproxy-groups:\n  - name: x\n",
    [['socks5', '1.2.3.4', 1080, 'u', 'p', 'A'], ['https', 'h.example.com', 80, '', '', 'B']]],
];

const tup = (p) => [p.type, p.server, p.port, p.username, p.password, p.name];

for (const [text, exp] of CASES) {
  const { proxies, errors } = P.parseText(text);
  assert.deepStrictEqual(errors, [], 'Unexpected errors for: ' + text);
  assert.deepStrictEqual(proxies.map(tup), exp, 'Mismatch for: ' + text);
}

// 整段 Base64 订阅
const sub = P.b64EncodeUtf8('socks5://u:p@1.2.3.4:1080#a\nhttp://9.9.9.9:80#b');
assert.deepStrictEqual(
  P.parseText(sub).proxies.map(tup),
  [['socks5', '1.2.3.4', 1080, 'u', 'p', 'a'], ['http', '9.9.9.9', 80, '', '', 'b']]
);

// 往返：三种小火箭链接风格都能被再次解析还原
const ps = P.finalize(P.parseText('1.2.3.4:8080:us:er:pw\nsocks5://a:b@5.6.7.8:1080#日本 01').proxies, 'http', 'T');
for (const style of ['sr', 'plain', 'base64']) {
  for (const p of ps) {
    const uri = P.shadowrocketUri(p, style);
    const q = P.parseUri(uri);
    assert.deepStrictEqual(tup(q), tup(p), `Roundtrip failed for ${style}: ${uri}`);
  }
}

// 混合 + 错误行
const mixed = P.parseText('1.2.3.4:80\nhello world\nvmess://abc\n2.2.2.2 81 u p');
assert.strictEqual(mixed.proxies.length, 2);
assert.strictEqual(mixed.errors.length, 2);

// Clash YAML 生成检查
const yaml = P.clashYaml(ps, 'cn', 'demo');
assert.ok(yaml.includes('type: socks5') && yaml.includes('udp: true') && yaml.includes('GEOIP,CN,DIRECT'));

// 全协议节点集（含 HTTP / HTTPS / SOCKS5 / IPv6 / 特殊字符密码 / 含逗号名称）
const fullProxies = P.finalize(
  [
    { type: 'http', server: '1.2.3.4', port: 8080, username: 'u1', password: 'p,1=x', name: '美国,01' },
    { type: 'https', server: 'gate.example.com', port: 443, username: 'u2', password: 'p2', name: '日本=TLS' },
    { type: 'socks5', server: '2001:db8::1', port: 1080, username: 'u3', password: 'p3', name: '香港 IPv6' },
    { type: 'http', server: '9.9.9.9', port: 80, username: '', password: '', name: '无认证' },
  ],
  'http',
  'T'
);

// sing-box JSON 检查 + 反向解析还原
const sbStr = P.singboxJson(fullProxies, 'cn', 'demo');
const sbObj = JSON.parse(sbStr);
assert.strictEqual(sbObj.route.final, '🚀 节点选择');
assert.ok(sbObj.route.rule_set && sbObj.route.rule_set[0].tag === 'geoip-cn');
assert.ok(sbObj.outbounds.some((o) => o.type === 'socks' && o.version === '5' && o.server === '2001:db8::1'));
assert.ok(sbObj.outbounds.some((o) => o.type === 'http' && o.tls && o.tls.enabled === true));
const sbBack = P.parseText(sbStr);
assert.deepStrictEqual(sbBack.errors, []);
assert.deepStrictEqual(sbBack.proxies.map(tup), fullProxies.map(tup), 'sing-box roundtrip failed');

const sbGlobal = JSON.parse(P.singboxJson(fullProxies.slice(0, 1), 'global'));
assert.ok(!sbGlobal.route.rule_set, 'global mode should not include geoip-cn rule_set');
assert.ok(!sbGlobal.outbounds.some((o) => o.type === 'urltest'), 'single node should not create urltest');

// Surge / Surfboard 检查
const surge = P.surgeConf(fullProxies, 'cn', 'demo', 'http://127.0.0.1:8866/sub/tok/surge');
assert.ok(surge.startsWith('#!MANAGED-CONFIG http://127.0.0.1:8866/sub/tok/surge'));
assert.ok(surge.includes('美国 01 = http, 1.2.3.4, 8080, username=u1, password="p,1=x"'));
assert.ok(surge.includes('日本 TLS = https, gate.example.com, 443, username=u2, password=p2, skip-cert-verify=true'));
assert.ok(surge.includes('香港 IPv6 = socks5, 2001:db8::1, 1080, username=u3, password=p3'));
assert.ok(surge.includes('无认证 = http, 9.9.9.9, 80\n'));
assert.ok(surge.includes('GEOIP,CN,DIRECT'));

// Loon 检查
const loon = P.loonConf(fullProxies, 'cn', 'demo');
assert.ok(loon.includes('美国 01 = http, 1.2.3.4, 8080, "u1", "p,1=x"'));
assert.ok(loon.includes('日本 TLS = https, gate.example.com, 443, "u2", "p2", skip-cert-verify=true'));
assert.ok(loon.includes('香港 IPv6 = socks5, 2001:db8::1, 1080, "u3", "p3", udp=true'));
assert.ok(loon.includes('无认证 = http, 9.9.9.9, 80\n'));

// Quantumult X 检查
const qx = P.quanxNodes(fullProxies);
assert.ok(qx.includes('http=1.2.3.4:8080, username=u1, password="p,1=x", fast-open=false, udp-relay=false, tag=美国 01'));
assert.ok(qx.includes('http=gate.example.com:443, username=u2, password=p2, over-tls=true, tls-verification=false'));
assert.ok(qx.includes('socks5=[2001:db8::1]:1080, username=u3, password=p3, udp-relay=true, tag=香港 IPv6'));
assert.ok(qx.includes('http=9.9.9.9:80, fast-open=false, udp-relay=false, tag=无认证'));

// 通用 Base64 订阅往返
const b64 = P.base64Sub(fullProxies, 'plain');
assert.deepStrictEqual(P.parseText(b64).proxies.map(tup), fullProxies.map(tup), 'base64Sub roundtrip failed');

// buildAllFormats + buildSchemeUrls 检查
const all = P.buildAllFormats(fullProxies, 'cn', '测试订阅', 'sr');
for (const k of ['clash', 'singbox', 'plain', 'base64', 'sr', 'sr_lines', 'surge', 'surge_nodes', 'loon', 'loon_nodes', 'quanx']) {
  assert.ok(typeof all[k] === 'string' && all[k].length > 0, 'Missing format: ' + k);
}
const urls = P.buildSchemeUrls('http://127.0.0.1:8866', 'tok123', '测试订阅');
assert.ok(urls.scheme.clash.startsWith('clash://install-config?url='));
assert.ok(urls.scheme.singbox.startsWith('sing-box://import-remote-profile?url='));
assert.ok(urls.scheme.hiddify.startsWith('hiddify://import/http://127.0.0.1:8866/sub/tok123/clash#'));
assert.ok(urls.scheme.karing.startsWith('karing://install-config?url='));
assert.ok(urls.scheme.v2rayng.startsWith('v2rayng://install-sub?url='));
assert.ok(urls.scheme.shadowrocket.startsWith('shadowrocket://add/sub://'));
assert.ok(urls.scheme.surge.startsWith('surge:///install-config?url='));
assert.ok(urls.scheme.surfboard.startsWith('surfboard:///install-config?url='));
assert.ok(urls.scheme.stash.startsWith('stash://install-config?url='));
assert.ok(urls.scheme.egern.startsWith('egern:/profiles/new?name='));
assert.ok(urls.scheme.loon.startsWith('loon://import?nodelist='));
assert.ok(urls.scheme.quanx.startsWith('quantumult-x:///add-resource?remote-resource='));

console.log('ALL JS PARSER & FORMAT TESTS PASSED (' + CASES.length + ' cases + roundtrip + all formats & schemes)');
