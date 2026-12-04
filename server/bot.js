// MemeSniper Pro – Server-Version (läuft 24/7, Paper-Trading)
// Start: npm install && npm start   |   Env: PORT, PASSWORD, MODE=live|demo, DATA_DIR
const http = require('http'), fs = require('fs'), path = require('path');
const WebSocket = require('ws');
const { createEngine } = require('./engine');

const PORT = +process.env.PORT || 3000;
const PASS = process.env.PASSWORD || '';
const MODE = (process.env.MODE || 'live').toLowerCase();
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });
const FILE = path.join(DATA, 'state.json');

const E = createEngine({
  load: () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { return null; } },
  save: st => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(st)); fs.renameSync(FILE + '.tmp', FILE); },
  WS: WebSocket,
  log: (...a) => console.log(...a),
});

const body = req => new Promise(r => { let b = ''; req.on('data', c => { b += c; if (b.length > 1e5) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch (e) { r({}); } }); });
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  if (req.method === 'GET' && (url === '/' || url === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return fs.createReadStream(path.join(__dirname, 'public', 'index.html')).pipe(res);
  }
  if (!url.startsWith('/api/')) { res.writeHead(404); return res.end(); }
  if (PASS && req.headers['x-pass'] !== PASS) return json(res, 401, { error: 'Passwort falsch' });
  if (req.method === 'GET' && url === '/api/state') return json(res, 200, E.snapshot());
  if (req.method !== 'POST') return json(res, 405, {});
  const ok = E.handle(url, await body(req));
  json(res, ok ? 200 : 404, { ok });
}).listen(PORT, () => console.log(`MemeSniper läuft auf Port ${PORT} (${MODE})${PASS ? ' mit Passwort' : ' OHNE Passwort'}`));

E.start(MODE);
