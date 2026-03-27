const express = require('express');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const upload = multer({ storage: multer.memoryStorage() });
const PORT = process.env.PORT || 3000;
const PASSWORD = process.env.DASHBOARD_PASSWORD || 'changeme';
const DATA_FILE = path.join(__dirname, 'data', 'dashboard-data.json');

// Ensure data directory exists
fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });

app.use(express.urlencoded({ extended: false }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'procedure-dashboard-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// --- Auth middleware ---
function requireAuth(req, res, next) {
  if (req.session.authenticated) return next();
  res.redirect('/login');
}

// --- Default data (from the original HTML) ---
const DEFAULT_DATA = {
  months: ['Dec 2025', 'Jan 2026', 'Feb 2026', 'Mar 2026'],
  regions: ['Austin', 'Central Texas', 'Dallas', 'East Texas', 'El Paso/Las Cruces', 'Houston', 'San Antonio', 'W. Texas/Panhandle'],
  byMonth: [[46,39,95],[359,432,606],[349,328,628],[232,208,551]],
  byRegion: [
    [[0,2,0],[0,3,2],[0,0,1],[0,0,0]],
    [[2,0,0],[29,34,24],[35,19,28],[11,14,24]],
    [[14,21,28],[181,148,330],[145,135,373],[67,83,208]],
    [[1,0,6],[11,22,17],[22,20,17],[17,13,20]],
    [[2,1,4],[34,29,47],[26,35,44],[13,5,32]],
    [[1,0,19],[11,24,29],[32,35,32],[26,15,75]],
    [[11,8,25],[39,111,109],[28,50,95],[38,29,121]],
    [[15,7,13],[54,61,48],[61,34,38],[60,49,71]]
  ]
};

function loadData() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return DEFAULT_DATA;
  }
}

function saveData(data) {
  fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

// --- CSV parsing ---
// Expected CSV format:
//   Month,Region,Immunity,Nutrient,Wound
//   Dec 2025,Austin,0,2,0
//   Dec 2025,Central Texas,2,0,0
//   ...
function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) throw new Error('CSV must have a header row and at least one data row');

  const header = lines[0].split(',').map(h => h.trim().toLowerCase());
  const monthIdx = header.indexOf('month');
  const regionIdx = header.indexOf('region');
  const immIdx = header.indexOf('immunity');
  const nutIdx = header.indexOf('nutrient');
  const wndIdx = header.indexOf('wound');

  if ([monthIdx, regionIdx, immIdx, nutIdx, wndIdx].includes(-1)) {
    throw new Error('CSV must have columns: Month, Region, Immunity, Nutrient, Wound');
  }

  const monthOrder = [];
  const regionOrder = [];
  const map = {}; // map[month][region] = [imm, nut, wnd]

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(',').map(c => c.trim());
    const month = cols[monthIdx];
    const region = cols[regionIdx];
    const imm = parseInt(cols[immIdx]) || 0;
    const nut = parseInt(cols[nutIdx]) || 0;
    const wnd = parseInt(cols[wndIdx]) || 0;

    if (!monthOrder.includes(month)) monthOrder.push(month);
    if (!regionOrder.includes(region)) regionOrder.push(region);

    if (!map[month]) map[month] = {};
    map[month][region] = [imm, nut, wnd];
  }

  // Build byMonth: sum across regions for each month
  const byMonth = monthOrder.map(mo => {
    let imm = 0, nut = 0, wnd = 0;
    for (const reg of regionOrder) {
      const v = (map[mo] && map[mo][reg]) || [0, 0, 0];
      imm += v[0]; nut += v[1]; wnd += v[2];
    }
    return [imm, nut, wnd];
  });

  // Build byRegion: for each region, array of monthly [imm, nut, wnd]
  const byRegion = regionOrder.map(reg =>
    monthOrder.map(mo => (map[mo] && map[mo][reg]) || [0, 0, 0])
  );

  return { months: monthOrder, regions: regionOrder, byMonth, byRegion };
}

// --- Login page ---
const LOGIN_HTML = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Login - Procedure Dashboard</title>
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root { --bg:#fff; --bg2:#f5f5f3; --text:#1a1a18; --text2:#5f5e5a; --border:rgba(0,0,0,.12); --radius:8px; --font:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; }
  @media(prefers-color-scheme:dark){ :root{ --bg:#1e1e1c; --bg2:#2a2a28; --text:#e8e6dc; --text2:#9c9a92; --border:rgba(255,255,255,.1); } }
  body { font-family:var(--font); background:var(--bg); color:var(--text); display:flex; align-items:center; justify-content:center; min-height:100vh; }
  .login-box { background:var(--bg2); border-radius:12px; padding:32px; width:320px; }
  h2 { font-size:16px; font-weight:500; margin-bottom:20px; }
  label { display:block; font-size:13px; color:var(--text2); margin-bottom:6px; }
  input { width:100%; padding:10px 12px; font-size:14px; font-family:var(--font); border:1px solid var(--border); border-radius:var(--radius); background:var(--bg); color:var(--text); margin-bottom:16px; }
  button { width:100%; padding:10px; font-size:14px; font-family:var(--font); font-weight:500; border:none; border-radius:var(--radius); background:var(--text); color:var(--bg); cursor:pointer; }
  button:hover { opacity:.85; }
  .error { color:#d85a30; font-size:13px; margin-bottom:12px; }
</style>
</head><body>
<div class="login-box">
  <h2>Procedure Volume Dashboard</h2>
  {{ERROR}}
  <form method="POST" action="/login">
    <label for="password">Password</label>
    <input type="password" id="password" name="password" autofocus required>
    <button type="submit">Sign in</button>
  </form>
</div>
</body></html>`;

// --- Routes ---

app.get('/login', (req, res) => {
  if (req.session.authenticated) return res.redirect('/');
  res.send(LOGIN_HTML.replace('{{ERROR}}', ''));
});

app.post('/login', (req, res) => {
  if (req.body.password === PASSWORD) {
    req.session.authenticated = true;
    return res.redirect('/');
  }
  res.send(LOGIN_HTML.replace('{{ERROR}}', '<p class="error">Incorrect password</p>'));
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

// --- Upload endpoint (accepts both session auth and password header) ---
app.post('/upload', (req, res, next) => {
  // Allow auth via X-Dashboard-Password header (for the update script)
  if (req.headers['x-dashboard-password'] === PASSWORD) return next();
  if (req.session && req.session.authenticated) return next();
  res.status(401).json({ error: 'Unauthorized' });
}, upload.single('csv'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No CSV file provided. Use field name "csv".' });
  try {
    const text = req.file.buffer.toString('utf8');
    const data = parseCSV(text);
    saveData(data);
    res.json({ ok: true, months: data.months.length, regions: data.regions.length });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// --- Dashboard (protected) ---
app.get('/', requireAuth, (req, res) => {
  const data = loadData();
  res.send(buildDashboard(data));
});

function buildDashboard(data) {
  const { months, regions, byMonth, byRegion } = data;

  // Compute KPI values
  const totalImm = byMonth.reduce((s, m) => s + m[0], 0);
  const totalNut = byMonth.reduce((s, m) => s + m[1], 0);
  const totalWnd = byMonth.reduce((s, m) => s + m[2], 0);
  const grandTotal = totalImm + totalNut + totalWnd;

  const pctImm = grandTotal ? (totalImm / grandTotal * 100).toFixed(1) : '0.0';
  const pctNut = grandTotal ? (totalNut / grandTotal * 100).toFixed(1) : '0.0';
  const pctWnd = grandTotal ? (totalWnd / grandTotal * 100).toFixed(1) : '0.0';

  const maxVal = Math.max(...byRegion.flat(2), 1);

  // Date range subtitle
  const subtitle = months.length > 1
    ? `Completed jobs &middot; ${months[0]} – ${months[months.length - 1]}`
    : `Completed jobs &middot; ${months[0]}`;

  // Month options for mix dropdown
  const monthOpts = months.map((m, i) => `<option value="${i}">${m}</option>`).join('');

  // Heatmap grand totals
  const gtImm = totalImm.toLocaleString();
  const gtNut = totalNut.toLocaleString();
  const gtWnd = totalWnd.toLocaleString();
  const gtAll = grandTotal.toLocaleString();

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Procedure Volume Dashboard</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.js"></script>
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --bg: #ffffff; --bg2: #f5f5f3; --bg3: #eeede8;
    --text: #1a1a18; --text2: #5f5e5a; --text3: #888780;
    --border: rgba(0,0,0,0.12); --border2: rgba(0,0,0,0.22);
    --radius: 8px; --radius-lg: 12px;
    --imm: #378ADD; --nut: #1D9E75; --wnd: #D85A30;
    --font: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #1e1e1c; --bg2: #2a2a28; --bg3: #333330;
      --text: #e8e6dc; --text2: #9c9a92; --text3: #6e6d67;
      --border: rgba(255,255,255,0.1); --border2: rgba(255,255,255,0.2);
    }
  }
  body { font-family: var(--font); background: var(--bg); color: var(--text); padding: 24px; max-width: 960px; margin: 0 auto; min-height: 100vh; }
  h1 { font-size: 18px; font-weight: 500; margin-bottom: 4px; color: var(--text); }
  .subtitle { font-size: 13px; color: var(--text2); margin-bottom: 20px; }
  .top-bar { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0; }
  .top-actions { display: flex; gap: 8px; align-items: center; }
  .btn-sm { font-size: 12px; font-family: var(--font); padding: 5px 12px; border-radius: var(--radius); border: 1px solid var(--border2); background: var(--bg); color: var(--text2); cursor: pointer; text-decoration: none; }
  .btn-sm:hover { color: var(--text); background: var(--bg2); }
  .kpi-row { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 10px; margin-bottom: 20px; }
  @media (max-width: 600px) { .kpi-row { grid-template-columns: repeat(2, 1fr); } }
  .kpi { background: var(--bg2); border-radius: var(--radius); padding: 14px 16px; }
  .kpi-label { font-size: 11px; color: var(--text2); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 4px; display: flex; align-items: center; gap: 5px; }
  .kpi-value { font-size: 26px; font-weight: 500; color: var(--text); }
  .kpi-sub { font-size: 11px; color: var(--text3); margin-top: 2px; }
  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 2px; flex-shrink: 0; }
  .tabs { display: flex; gap: 0; border-bottom: 0.5px solid var(--border); margin-bottom: 16px; }
  .tab { padding: 8px 16px; font-size: 13px; font-family: var(--font); color: var(--text2); cursor: pointer; border: none; background: none; border-bottom: 2px solid transparent; margin-bottom: -1px; transition: color .15s; }
  .tab:hover { color: var(--text); }
  .tab.active { color: var(--text); border-bottom-color: var(--text); font-weight: 500; }
  .panel { display: none; }
  .panel.active { display: block; }
  .legend { display: flex; gap: 16px; margin-bottom: 12px; font-size: 12px; color: var(--text2); flex-wrap: wrap; }
  .legend span { display: flex; align-items: center; gap: 5px; }
  .chart-wrap { position: relative; width: 100%; }
  .select-row { display: flex; gap: 10px; margin-bottom: 12px; align-items: center; font-size: 13px; color: var(--text2); }
  select { font-size: 13px; font-family: var(--font); padding: 5px 8px; border: 0.5px solid var(--border2); border-radius: var(--radius); background: var(--bg); color: var(--text); cursor: pointer; }
  .hm-wrap { overflow-x: auto; }
  .hm { border-collapse: collapse; width: 100%; font-size: 12px; }
  .hm th, .hm td { padding: 8px 10px; text-align: right; white-space: nowrap; }
  .hm th { color: var(--text2); font-weight: 400; padding-bottom: 6px; border-bottom: 0.5px solid var(--border); }
  .hm th:first-child, .hm td:first-child { text-align: left; }
  .hm td:first-child { color: var(--text2); }
  .hm tr:hover td { background: var(--bg2); }
  .hm .month-row td { font-weight: 500; color: var(--text); font-size: 13px; background: var(--bg2); }
  .hm .total-row td { font-weight: 500; border-top: 0.5px solid var(--border); color: var(--text); }
  .cell-bar { position: relative; }
  .bar-bg { position: absolute; right: 0; top: 3px; bottom: 3px; border-radius: 2px; opacity: .15; }
  .cell-val { position: relative; z-index: 1; }
  .donut-row { display: flex; gap: 24px; align-items: flex-start; flex-wrap: wrap; }
  .mix-legend { flex: 1; min-width: 180px; padding-top: 16px; font-size: 13px; }
  .mix-item { margin-bottom: 14px; }
  .mix-item-head { display: flex; align-items: center; gap: 7px; margin-bottom: 3px; }
  .mix-item-val { font-size: 20px; font-weight: 500; color: var(--text); margin-left: 17px; }
  .mix-item-sub { font-size: 11px; color: var(--text2); margin-left: 17px; }
  /* Upload modal */
  .modal-overlay { display:none; position:fixed; inset:0; background:rgba(0,0,0,.4); z-index:100; align-items:center; justify-content:center; }
  .modal-overlay.open { display:flex; }
  .modal { background:var(--bg); border-radius:var(--radius-lg); padding:28px; width:380px; max-width:90vw; }
  .modal h3 { font-size:15px; font-weight:500; margin-bottom:16px; }
  .modal input[type=file] { margin-bottom:16px; font-size:13px; }
  .modal-btns { display:flex; gap:8px; justify-content:flex-end; }
  .modal-btns button { font-size:13px; font-family:var(--font); padding:7px 16px; border-radius:var(--radius); cursor:pointer; }
  .modal-btns .cancel { border:1px solid var(--border2); background:var(--bg); color:var(--text2); }
  .modal-btns .submit { border:none; background:var(--text); color:var(--bg); font-weight:500; }
  .upload-msg { font-size:13px; margin-top:10px; }
</style>
</head>
<body>

<div class="top-bar">
  <div>
    <h1>Procedure Volume Dashboard</h1>
    <p class="subtitle">${subtitle}</p>
  </div>
  <div class="top-actions">
    <button class="btn-sm" onclick="document.getElementById('upload-modal').classList.add('open')">Upload CSV</button>
    <a class="btn-sm" href="/logout">Logout</a>
  </div>
</div>

<div class="kpi-row">
  <div class="kpi">
    <div class="kpi-label">Total procedures</div>
    <div class="kpi-value">${grandTotal.toLocaleString()}</div>
    <div class="kpi-sub">${months.length} month${months.length !== 1 ? 's' : ''}</div>
  </div>
  <div class="kpi">
    <div class="kpi-label"><span class="dot" style="background:var(--imm)"></span>Immunity</div>
    <div class="kpi-value">${totalImm.toLocaleString()}</div>
    <div class="kpi-sub">${pctImm}% of total</div>
  </div>
  <div class="kpi">
    <div class="kpi-label"><span class="dot" style="background:var(--nut)"></span>Nutrient</div>
    <div class="kpi-value">${totalNut.toLocaleString()}</div>
    <div class="kpi-sub">${pctNut}% of total</div>
  </div>
  <div class="kpi">
    <div class="kpi-label"><span class="dot" style="background:var(--wnd)"></span>Wound</div>
    <div class="kpi-value">${totalWnd.toLocaleString()}</div>
    <div class="kpi-sub">${pctWnd}% of total</div>
  </div>
</div>

<div class="tabs">
  <button class="tab active" onclick="switchTab(0)">Trends over time</button>
  <button class="tab" onclick="switchTab(1)">By region</button>
  <button class="tab" onclick="switchTab(2)">Heat map</button>
  <button class="tab" onclick="switchTab(3)">Procedure mix</button>
</div>

<div id="panel-0" class="panel active">
  <div class="legend">
    <span><span class="dot" style="background:var(--imm)"></span>Immunity</span>
    <span><span class="dot" style="background:var(--nut)"></span>Nutrient</span>
    <span><span class="dot" style="background:var(--wnd)"></span>Wound</span>
  </div>
  <div class="chart-wrap" style="height:300px"><canvas id="c-trend"></canvas></div>
</div>

<div id="panel-1" class="panel">
  <div class="select-row">
    <span>Show</span>
    <select id="region-type" onchange="renderRegion()">
      <option value="total">Total</option>
      <option value="0">Immunity</option>
      <option value="1">Nutrient</option>
      <option value="2">Wound</option>
    </select>
  </div>
  <div class="legend">
    <span><span class="dot" style="background:var(--imm)"></span>Immunity</span>
    <span><span class="dot" style="background:var(--nut)"></span>Nutrient</span>
    <span><span class="dot" style="background:var(--wnd)"></span>Wound</span>
  </div>
  <div class="chart-wrap" style="height:360px"><canvas id="c-region"></canvas></div>
</div>

<div id="panel-2" class="panel">
  <div class="hm-wrap" id="hm-container"></div>
</div>

<div id="panel-3" class="panel">
  <div class="select-row">
    <span>Month</span>
    <select id="mix-month" onchange="renderMix()">
      <option value="all">All months</option>
      ${monthOpts}
    </select>
  </div>
  <div class="donut-row">
    <div class="chart-wrap" style="height:260px;flex:1;min-width:200px;max-width:260px"><canvas id="c-mix"></canvas></div>
    <div class="mix-legend" id="mix-legend"></div>
  </div>
</div>

<!-- Upload modal -->
<div class="modal-overlay" id="upload-modal">
  <div class="modal">
    <h3>Upload CSV Data</h3>
    <p style="font-size:12px;color:var(--text2);margin-bottom:14px">
      CSV columns: <strong>Month, Region, Immunity, Nutrient, Wound</strong>
    </p>
    <form id="upload-form" enctype="multipart/form-data">
      <input type="file" name="csv" accept=".csv" required>
      <div class="modal-btns">
        <button type="button" class="cancel" onclick="document.getElementById('upload-modal').classList.remove('open')">Cancel</button>
        <button type="submit" class="submit">Upload</button>
      </div>
    </form>
    <div class="upload-msg" id="upload-msg"></div>
  </div>
</div>

<script>
const months = ${JSON.stringify(months)};
const regions = ${JSON.stringify(regions)};
const byMonth = ${JSON.stringify(byMonth)};
const byRegion = ${JSON.stringify(byRegion)};
const C = { imm:'#378ADD', nut:'#1D9E75', wnd:'#D85A30' };
const isDark = matchMedia('(prefers-color-scheme: dark)').matches;
const textCol = isDark ? '#9c9a92' : '#5f5e5a';
const gridCol = isDark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.07)';
let charts = {};

function makeChart(id, cfg) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(document.getElementById(id), cfg);
}

function renderTrend() {
  makeChart('c-trend', {
    type: 'bar',
    data: {
      labels: months,
      datasets: [
        { label:'Immunity', data: byMonth.map(d=>d[0]), backgroundColor: C.imm+'cc', stack:'s' },
        { label:'Nutrient',  data: byMonth.map(d=>d[1]), backgroundColor: C.nut+'cc', stack:'s' },
        { label:'Wound',    data: byMonth.map(d=>d[2]), backgroundColor: C.wnd+'cc', stack:'s' }
      ]
    },
    options: {
      responsive:true, maintainAspectRatio:false,
      plugins: { legend:{display:false}, tooltip:{callbacks:{label:c=>\` \${c.dataset.label}: \${c.parsed.y}\`}} },
      scales: {
        x: { ticks:{color:textCol,font:{size:12}}, grid:{color:gridCol}, border:{color:'transparent'} },
        y: { ticks:{color:textCol,font:{size:12},callback:v=>v.toLocaleString()}, grid:{color:gridCol}, border:{color:'transparent'} }
      }
    }
  });
}

function renderRegion() {
  const sel = document.getElementById('region-type').value;
  let datasets;
  if (sel === 'total') {
    datasets = [
      { label:'Immunity', data: byRegion.map(r=>r.reduce((s,m)=>s+m[0],0)), backgroundColor:C.imm+'cc', stack:'s' },
      { label:'Nutrient',  data: byRegion.map(r=>r.reduce((s,m)=>s+m[1],0)), backgroundColor:C.nut+'cc', stack:'s' },
      { label:'Wound',    data: byRegion.map(r=>r.reduce((s,m)=>s+m[2],0)), backgroundColor:C.wnd+'cc', stack:'s' }
    ];
  } else {
    const i = parseInt(sel);
    const lbl = ['Immunity','Nutrient','Wound'][i];
    const col = [C.imm,C.nut,C.wnd][i];
    datasets = [{ label:lbl, data: byRegion.map(r=>r.reduce((s,m)=>s+m[i],0)), backgroundColor:col+'cc' }];
  }
  makeChart('c-region', {
    type: 'bar',
    data: { labels: regions, datasets },
    options: {
      indexAxis: 'y', responsive:true, maintainAspectRatio:false,
      plugins: { legend:{display:false}, tooltip:{callbacks:{label:c=>\` \${c.dataset.label}: \${c.parsed.x}\`}} },
      scales: {
        x: { ticks:{color:textCol,font:{size:11},callback:v=>v.toLocaleString()}, grid:{color:gridCol}, border:{color:'transparent'} },
        y: { ticks:{color:textCol,font:{size:12}}, grid:{display:false}, border:{color:'transparent'} }
      }
    }
  });
}

function renderHeatMap() {
  const maxVal = ${maxVal};
  const rows = months.map((mo, mi) => {
    const regionRows = regions.map((reg, ri) => {
      const vals = byRegion[ri][mi];
      const tot = vals.reduce((a,b)=>a+b,0);
      return '<tr>' +
        '<td style="padding-left:20px;font-size:11px">' + reg + '</td>' +
        vals.map(v => '<td class="cell-bar"><div class="bar-bg" style="background:#888;width:' + Math.round(v/maxVal*100) + '%"></div><div class="cell-val">' + (v||'') + '</div></td>').join('') +
        '<td class="cell-bar"><div class="bar-bg" style="background:#888;width:' + Math.round(tot/maxVal*100) + '%"></div><div class="cell-val" style="font-weight:500">' + tot + '</div></td>' +
        '</tr>';
    }).join('');
    const mTot = byMonth[mi];
    return '<tr class="month-row">' +
      '<td>' + mo + '</td>' +
      '<td>' + mTot[0] + '</td><td>' + mTot[1] + '</td><td>' + mTot[2] + '</td>' +
      '<td>' + mTot.reduce((a,b)=>a+b,0) + '</td>' +
      '</tr>' + regionRows;
  }).join('');
  document.getElementById('hm-container').innerHTML =
    '<table class="hm"><thead><tr>' +
    '<th></th><th style="color:' + C.imm + '">Immunity</th><th style="color:' + C.nut + '">Nutrient</th><th style="color:' + C.wnd + '">Wound</th><th>Total</th>' +
    '</tr></thead><tbody>' + rows + '</tbody>' +
    '<tfoot><tr class="total-row"><td>Grand total</td><td>${gtImm}</td><td>${gtNut}</td><td>${gtWnd}</td><td>${gtAll}</td></tr></tfoot></table>';
}

function renderMix() {
  const sel = document.getElementById('mix-month').value;
  let imm, nut, wnd;
  if (sel === 'all') {
    imm = byMonth.reduce((s,m)=>s+m[0],0);
    nut = byMonth.reduce((s,m)=>s+m[1],0);
    wnd = byMonth.reduce((s,m)=>s+m[2],0);
  } else {
    const mi = parseInt(sel);
    imm = byMonth[mi][0]; nut = byMonth[mi][1]; wnd = byMonth[mi][2];
  }
  const total = imm+nut+wnd;
  makeChart('c-mix', {
    type: 'doughnut',
    data: {
      labels: ['Immunity','Nutrient','Wound'],
      datasets: [{ data:[imm,nut,wnd], backgroundColor:[C.imm+'cc',C.nut+'cc',C.wnd+'cc'], borderColor:[C.imm,C.nut,C.wnd], borderWidth:1.5, hoverOffset:6 }]
    },
    options: {
      responsive:true, maintainAspectRatio:false, cutout:'62%',
      plugins: { legend:{display:false}, tooltip:{callbacks:{label:c=>\` \${c.label}: \${c.parsed} (\${Math.round(c.parsed/total*100)}%)\`}} }
    }
  });
  const items = [['Immunity',imm,C.imm],['Nutrient',nut,C.nut],['Wound',wnd,C.wnd]];
  document.getElementById('mix-legend').innerHTML = items.map(([l,v,c]) =>
    '<div class="mix-item">' +
    '<div class="mix-item-head"><span class="dot" style="background:'+c+'"></span><span style="font-weight:500">'+l+'</span></div>' +
    '<div class="mix-item-val">'+v.toLocaleString()+'</div>' +
    '<div class="mix-item-sub">'+Math.round(v/total*100)+'% of '+total.toLocaleString()+'</div>' +
    '</div>').join('');
}

const panels = document.querySelectorAll('.panel');
const tabs = document.querySelectorAll('.tab');
let rendered = { 0: true };

function switchTab(i) {
  panels.forEach((p,j) => p.className = 'panel' + (j===i?' active':''));
  tabs.forEach((t,j) => t.className = 'tab' + (j===i?' active':''));
  if (!rendered[i]) {
    rendered[i] = true;
    if (i===1) renderRegion();
    if (i===2) renderHeatMap();
    if (i===3) renderMix();
  }
}

renderTrend();

// Upload form handler
document.getElementById('upload-form').addEventListener('submit', async function(e) {
  e.preventDefault();
  const msg = document.getElementById('upload-msg');
  msg.textContent = 'Uploading...';
  msg.style.color = 'var(--text2)';
  const formData = new FormData(this);
  try {
    const res = await fetch('/upload', { method: 'POST', body: formData });
    const json = await res.json();
    if (json.ok) {
      msg.textContent = 'Success! Reloading...';
      msg.style.color = 'var(--nut)';
      setTimeout(() => location.reload(), 800);
    } else {
      msg.textContent = json.error || 'Upload failed';
      msg.style.color = 'var(--wnd)';
    }
  } catch (err) {
    msg.textContent = 'Network error';
    msg.style.color = 'var(--wnd)';
  }
});
</script>
</body>
</html>`;
}

app.listen(PORT, () => {
  console.log('Dashboard server running on port ' + PORT);
});
