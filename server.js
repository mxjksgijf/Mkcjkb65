const express = require('express');
const http = require('http');
const httpProxy = require('http-proxy');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// تنظیمات اصلی پنل
const PORT = process.env.PORT || 8080;
const PANEL_PASS = process.env.PANEL_PASS || '123456';
const WS_PATH = process.env.WS_PATH || '/ws';
const XRAY_PORT = 10000;
const PANEL_NAME = process.env.PANEL_NAME || 'پنل مهدی';

// تنظیمات WireGuard (اختیاری - مثلاً برای Cloudflare WARP)
const WG_SECRET_KEY = process.env.WG_SECRET_KEY || '';
const WG_PUBLIC_KEY = process.env.WG_PUBLIC_KEY || 'bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo=';
const WG_ENDPOINT = process.env.WG_ENDPOINT || 'engage.cloudflareclient.com:2408';
const WG_ADDRESS = process.env.WG_ADDRESS || '172.16.0.2/32';
const WG_RESERVED = process.env.WG_RESERVED || '';
const WG_ENABLED = Boolean(WG_SECRET_KEY.trim());

// لیست کاربران
let clients = [
  {
    id: process.env.DEFAULT_UUID || crypto.randomUUID(),
    name: 'Admin',
    createdAt: new Date().toISOString()
  }
];

let xrayProcess = null;

function buildOutbounds() {
  const outbounds = [];

  if (WG_ENABLED) {
    const wgSettings = {
      secretKey: WG_SECRET_KEY.trim(),
      address: WG_ADDRESS.split(',').map(a => a.trim()).filter(Boolean),
      peers: [
        {
          publicKey: WG_PUBLIC_KEY.trim(),
          endpoint: WG_ENDPOINT.trim()
        }
      ],
      mtu: 1280
    };

    if (WG_RESERVED.trim()) {
      const parsed = WG_RESERVED.split(',')
        .map(n => parseInt(n.trim(), 10))
        .filter(n => !isNaN(n));
      if (parsed.length === 3) {
        wgSettings.reserved = parsed;
      }
    }

    outbounds.push({
      tag: 'wireguard-out',
      protocol: 'wireguard',
      settings: wgSettings
    });
  }

  outbounds.push({
    tag: 'direct',
    protocol: 'freedom'
  });

  return outbounds;
}

function restartXray() {
  if (xrayProcess) {
    xrayProcess.kill();
  }

  const config = {
    log: { loglevel: 'warning' },
    inbounds: [
      {
        port: XRAY_PORT,
        listen: '127.0.0.1',
        protocol: 'vless',
        settings: {
          clients: clients.map(c => ({ id: c.id })),
          decryption: 'none'
        },
        streamSettings: {
          network: 'ws',
          wsSettings: { path: WS_PATH }
        }
      }
    ],
    outbounds: buildOutbounds(),
    routing: {
      domainStrategy: 'IPIfNonMatch',
      rules: [
        {
          type: 'field',
          outboundTag: WG_ENABLED ? 'wireguard-out' : 'direct',
          network: 'tcp,udp'
        }
      ]
    }
  };

  fs.writeFileSync('/app/xray/config.json', JSON.stringify(config, null, 2));
  xrayProcess = spawn('/app/xray/xray', ['run', '-c', '/app/xray/config.json']);

  xrayProcess.stderr.on('data', data => console.error(`Xray: ${data}`));
  xrayProcess.on('close', code => console.log(`Xray exited with code ${code}`));
}

restartXray();

const proxy = httpProxy.createProxyServer({ ws: true });

app.get('/', (req, res) => {
  const wgStatusText = WG_ENABLED ? 'WireGuard / WARP فعال' : 'مستقیم (Direct)';
  const wgColor = WG_ENABLED ? '#10b981' : '#f59e0b';

  res.send(`<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${PANEL_NAME} | مدیریت کانفیگ</title>
  <link href="https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css" rel="stylesheet" />
  <style>
    :root {
      --bg: #0b0f19;
      --sidebar: #111827;
      --card: #151c2c;
      --border: #1f2a40;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --primary: #3b82f6;
      --primary-hover: #2563eb;
      --success: #10b981;
      --danger: #ef4444;
      --warning: #f59e0b;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Vazirmatn', Tahoma, sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
    }

    /* صفحه ورود */
    .login-wrap {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: radial-gradient(circle at top, #172554 0%, #0b0f19 55%);
    }
    .login-card {
      width: 100%;
      max-width: 400px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 32px;
      box-shadow: 0 20px 50px rgba(0,0,0,0.45);
      text-align: center;
    }
    .brand-logo {
      width: 56px;
      height: 56px;
      margin: 0 auto 14px;
      border-radius: 14px;
      background: linear-gradient(135deg, #3b82f6, #06b6d4);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 24px;
      font-weight: 800;
      color: #fff;
      box-shadow: 0 8px 24px rgba(59,130,246,0.35);
    }
    .login-card h1 { font-size: 22px; margin-bottom: 6px; }
    .login-card p { color: var(--muted); font-size: 13px; margin-bottom: 24px; }

    /* ورودی و دکمه‌ها */
    input {
      width: 100%;
      background: #0d1322;
      border: 1px solid var(--border);
      color: var(--text);
      padding: 12px 14px;
      border-radius: 10px;
      font-family: inherit;
      font-size: 14px;
      outline: none;
      transition: border-color 0.2s;
    }
    input:focus { border-color: var(--primary); }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      border: none;
      border-radius: 10px;
      padding: 11px 18px;
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
      color: #fff;
    }
    .btn-primary { background: var(--primary); }
    .btn-primary:hover { background: var(--primary-hover); }
    .btn-success { background: var(--success); }
    .btn-danger { background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.25); }
    .btn-danger:hover { background: var(--danger); color: #fff; }
    .btn-ghost { background: #1e293b; color: var(--text); border: 1px solid var(--border); }
    .btn-ghost:hover { background: #283548; }
    .btn-sm { padding: 7px 12px; font-size: 12px; border-radius: 8px; }
    .btn-full { width: 100%; margin-top: 12px; }

    /* چیدمان داشبورد */
    .app { display: none; min-height: 100vh; }
    .sidebar {
      width: 240px;
      background: var(--sidebar);
      border-left: 1px solid var(--border);
      padding: 22px 16px;
      position: fixed;
      top: 0; right: 0; bottom: 0;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .sidebar-brand {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 4px 8px 20px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 18px;
    }
    .sidebar-brand .brand-logo { width: 40px; height: 40px; margin: 0; font-size: 18px; border-radius: 10px; }
    .sidebar-brand h2 { font-size: 17px; }
    .sidebar-brand span { font-size: 11px; color: var(--muted); display: block; }
    .nav-item {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 11px 14px;
      border-radius: 10px;
      color: var(--text);
      font-size: 14px;
      background: rgba(59,130,246,0.12);
      border: 1px solid rgba(59,130,246,0.25);
      margin-bottom: 8px;
    }
    .main {
      margin-right: 240px;
      padding: 24px 28px;
    }
    .topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 24px;
    }
    .topbar h1 { font-size: 20px; }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      background: var(--card);
      border: 1px solid var(--border);
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: ${wgColor}; box-shadow: 0 0 8px ${wgColor}; }

    /* کارت‌های آمار */
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }
    .stat-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 18px 20px;
    }
    .stat-card .label { color: var(--muted); font-size: 12px; margin-bottom: 8px; }
    .stat-card .value { font-size: 24px; font-weight: 700; }

    /* کارت اصلی */
    .panel-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px;
      margin-bottom: 20px;
    }
    .panel-card-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 18px;
    }
    .add-form {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
    }
    .add-form input { flex: 1; min-width: 200px; }

    /* جدول کاربران */
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; min-width: 600px; }
    th, td {
      text-align: right;
      padding: 14px 12px;
      border-bottom: 1px solid var(--border);
      font-size: 13px;
      vertical-align: middle;
    }
    th { color: var(--muted); font-weight: 600; font-size: 12px; }
    tr:last-child td { border-bottom: none; }
    .status-pill {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11px;
      background: rgba(16,185,129,0.14);
      color: #34d399;
      border: 1px solid rgba(16,185,129,0.25);
    }
    .uuid-text {
      font-family: monospace;
      direction: ltr;
      color: var(--muted);
      font-size: 12px;
    }
    .actions { display: flex; gap: 6px; flex-wrap: wrap; }

    /* مودال QR */
    .modal-backdrop {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.7);
      align-items: center;
      justify-content: center;
      z-index: 999;
      padding: 20px;
    }
    .modal {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 24px;
      max-width: 380px;
      width: 100%;
      text-align: center;
    }
    .modal img { background: #fff; padding: 10px; border-radius: 12px; margin: 16px auto; display: block; }
    .link-box {
      background: #0d1322;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px;
      font-size: 11px;
      font-family: monospace;
      direction: ltr;
      word-break: break-all;
      color: var(--muted);
      margin-bottom: 14px;
    }

    @media (max-width: 820px) {
      .sidebar { position: static; width: 100%; border-left: none; border-bottom: 1px solid var(--border); }
      .main { margin-right: 0; padding: 18px; }
    }
  </style>
</head>
<body>

  <!-- صفحه ورود -->
  <div class="login-wrap" id="loginBox">
    <div class="login-card">
      <div class="brand-logo">م</div>
      <h1>${PANEL_NAME}</h1>
      <p>داشبورد مدیریت کانفیگ‌های V2Ray (VLESS + WS)</p>
      <input type="password" id="passInput" placeholder="رمز عبور پنل را وارد کنید" onkeydown="if(event.key==='Enter')login()" />
      <button class="btn btn-primary btn-full" onclick="login()">ورود به داشبورد</button>
    </div>
  </div>

  <!-- داشبورد اصلی -->
  <div class="app" id="app">
    <aside class="sidebar">
      <div>
        <div class="sidebar-brand">
          <div class="brand-logo">م</div>
          <div>
            <h2>${PANEL_NAME}</h2>
            <span>Xray Core • Railway</span>
          </div>
        </div>
        <div class="nav-item">👥 مدیریت کاربران</div>
      </div>
      <button class="btn btn-danger btn-full" onclick="logout()">خروج از حساب</button>
    </aside>

    <main class="main">
      <div class="topbar">
        <h1>داشبورد مدیریت ${PANEL_NAME}</h1>
        <div class="badge"><span class="dot"></span> خروجی: ${wgStatusText}</div>
      </div>

      <section class="stats">
        <div class="stat-card">
          <div class="label">تعداد کل کاربران</div>
          <div class="value" id="statTotal">0</div>
        </div>
        <div class="stat-card">
          <div class="label">پروتکل ورودی</div>
          <div class="value" style="font-size:18px;color:#60a5fa;">VLESS + WS + TLS</div>
        </div>
        <div class="stat-card">
          <div class="label">وضعیت هسته Xray</div>
          <div class="value" style="font-size:18px;color:#34d399;">فعال (Online)</div>
        </div>
      </section>

      <section class="panel-card">
        <div class="panel-card-header">
          <h3>ساخت کانفیگ جدید</h3>
        </div>
        <div class="add-form">
          <input type="text" id="newName" placeholder="نام کاربر (مثلاً: Mahdi-Mobile)" onkeydown="if(event.key==='Enter')addUser()" />
          <button class="btn btn-primary" onclick="addUser()">+ افزودن کاربر</button>
        </div>
      </section>

      <section class="panel-card">
        <div class="panel-card-header">
          <h3>لیست کاربران و کانفیگ‌ها</h3>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>نام کاربر</th>
                <th>وضعیت</th>
                <th>UUID</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody id="list"></tbody>
          </table>
        </div>
      </section>
    </main>
  </div>

  <!-- مودال نمایش QR -->
  <div class="modal-backdrop" id="qrModal" onclick="if(event.target===this)closeQr()">
    <div class="modal">
      <h3 id="qrTitle">QR Code کانفیگ</h3>
      <img id="qrImg" src="" alt="QR Code" width="220" height="220" />
      <div class="link-box" id="qrLink"></div>
      <div style="display:flex;gap:8px;justify-content:center;">
        <button class="btn btn-primary btn-sm" id="qrCopyBtn">کپی لینک</button>
        <button class="btn btn-ghost btn-sm" onclick="closeQr()">بستن</button>
      </div>
    </div>
  </div>

  <script>
    let token = '';
    const host = window.location.host;
    const wsPath = encodeURIComponent('${WS_PATH}');

    async function login() {
      token = document.getElementById('passInput').value;
      const res = await fetch('/api/users', { headers: { 'x-pass': token } });
      if (res.ok) {
        document.getElementById('loginBox').style.display = 'none';
        document.getElementById('app').style.display = 'block';
        renderList(await res.json());
      } else {
        alert('رمز عبور اشتباه است!');
      }
    }

    function logout() {
      token = '';
      document.getElementById('passInput').value = '';
      document.getElementById('app').style.display = 'none';
      document.getElementById('loginBox').style.display = 'flex';
    }

    async function addUser() {
      const name = document.getElementById('newName').value.trim() || 'User';
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-pass': token },
        body: JSON.stringify({ name })
      });
      if (res.ok) {
        document.getElementById('newName').value = '';
        renderList(await res.json());
      }
    }

    async function delUser(id) {
      if (!confirm('آیا از حذف این کاربر مطمئن هستید؟')) return;
      const res = await fetch('/api/users/' + id, {
        method: 'DELETE',
        headers: { 'x-pass': token }
      });
      if (res.ok) renderList(await res.json());
    }

    function buildVless(u) {
      return 'vless://' + u.id + '@' + host + ':443?encryption=none&security=tls&type=ws&path=' + wsPath + '#' + encodeURIComponent(u.name);
    }

    function copyText(text) {
      navigator.clipboard.writeText(text);
      alert('لینک کانفیگ کپی شد!');
    }

    function showQr(name, link) {
      document.getElementById('qrTitle').textContent = 'کانفیگ ' + name;
      document.getElementById('qrImg').src = 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=' + encodeURIComponent(link);
      document.getElementById('qrLink').textContent = link;
      document.getElementById('qrCopyBtn').onclick = () => copyText(link);
      document.getElementById('qrModal').style.display = 'flex';
    }

    function closeQr() {
      document.getElementById('qrModal').style.display = 'none';
    }

    function renderList(users) {
      document.getElementById('statTotal').textContent = users.length;
      const container = document.getElementById('list');
      container.innerHTML = '';

      users.forEach(u => {
        const vless = buildVless(u);
        const tr = document.createElement('tr');
        tr.innerHTML =
          '<td><strong>' + u.name + '</strong></td>' +
          '<td><span class="status-pill">فعال</span></td>' +
          '<td class="uuid-text">' + u.id + '</td>' +
          '<td>' +
            '<div class="actions">' +
              '<button class="btn btn-primary btn-sm" onclick="copyText(\'' + vless + '\')">کپی لینک</button>' +
              '<button class="btn btn-ghost btn-sm" onclick="showQr(\'' + u.name.replace(/'/g, '') + '\', \'' + vless + '\')">QR کد</button>' +
              '<button class="btn btn-danger btn-sm" onclick="delUser(\'' + u.id + '\')">حذف</button>' +
            '</div>' +
          '</td>';
        container.appendChild(tr);
      });
    }
  </script>
</body>
</html>`);
});

function auth(req, res, next) {
  if (req.headers['x-pass'] !== PANEL_PASS) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

app.get('/api/users', auth, (req, res) => res.json(clients));

app.post('/api/users', auth, (req, res) => {
  clients.push({
    id: crypto.randomUUID(),
    name: req.body.name || 'User',
    createdAt: new Date().toISOString()
  });
  restartXray();
  res.json(clients);
});

app.delete('/api/users/:id', auth, (req, res) => {
  clients = clients.filter(c => c.id !== req.params.id);
  restartXray();
  res.json(clients);
});

const server = http.createServer(app);
server.on('upgrade', (req, socket, head) => {
  if (req.url.startsWith(WS_PATH)) {
    proxy.ws(req, socket, head, { target: 'http://127.0.0.1:' + XRAY_PORT });
  } else {
    socket.destroy();
  }
});

server.listen(PORT, () => console.log(PANEL_NAME + ' running on port ' + PORT + ' | WireGuard: ' + (WG_ENABLED ? 'ON' : 'OFF')));
