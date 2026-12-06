// MemeSniper Pro – Engine (läuft im Server UND im Browser)
// createEngine({ load, save, WS, log }) -> { start(mode), stop(), snapshot(), handle(url, data) }
function createEngine(opt) {
const log = opt.log || (() => {});
/* ---------- Einstellungen & Strategien ---------- */
const G0 = { start: 5, maxOpen: 3, delay: 1500, slip: 1, fee: 1.25, prio: 0.0005, dayLoss: 1, streakN: 5, streakPause: 15, black: 'test,rug,scam', apiKey: '' };
// Profi-Filter (Recherche): Bundle-Anteil, Dev-Anteil, Top-1/Top-10-Holder, Ø Kaufgröße (Liquiditäts-Tempo), Mini-Käufe (Bot-Aktivität), Smart-Money
const B = { stake: 0.1, minAge: 20, maxAge: 300, win: 30, minBuyers: 20, minRatio: 1.5, minNet: 3, minMc: 45, maxMc: 150,
  maxTop: 8, maxTop10: 35, maxDevPct: 5, maxBundle: 15, minAvgBuy: 0.2, maxMicro: 30, minSmart: 0, maxDev: 2,
  devBlock: 1, maxDevLaunches: 3, minAccel: 0, minHolderRate: 0, reqSocials: 0, minMarket: 0, dipBuy: 0, sizeByScore: 0,
  sl: 15, trail: 20, ptp: 100, ptpPct: 35, ptp2: 200, ptp2Pct: 50, trail2: 30, trailDecay: 0, sellPressure: 3, tp: 0, gradExit: 0, stall: 30, maxHold: 0 };
const PRE = [
  { id: 'mom', name: 'Momentum Pro', risk: 'Mittel', desc: 'Kauft junge Coins (20 s–5 Min.), wenn echtes Geld reinfließt: viele Käufer, mehr Käufe als Verkäufe, saubere Holder-Verteilung, keine Bundles oder Bots. Sichert früh die Hälfte.', cfg: { ...B } },
  { id: 'grad', name: 'Graduation-Play', risk: 'Niedrig', desc: 'Kauft nur Coins kurz vor der Graduierung (230–340 ◎ MC) mit starkem Zufluss und verkauft vor der Migration. Wenige, dafür ausgewählte Trades.', cfg: { ...B, minAge: 60, maxAge: 900, win: 60, minBuyers: 60, minRatio: 1.3, minNet: 5, minMc: 230, maxMc: 340, maxTop: 8, maxTop10: 40, maxBundle: 25, minAvgBuy: 0.25, sl: 12, trail: 12, ptp: 0, ptp2: 0, trail2: 20, sellPressure: 2.5, gradExit: 97, stall: 45 } },
  { id: 'smart', name: 'Smart Money', risk: 'Mittel', desc: 'Kauft, wenn Wallets einsteigen, die schon mehrfach früh in Gewinnern waren. Der Scout lernt diese Wallets selbst – braucht anfangs Anlaufzeit.', cfg: { ...B, minAge: 5, maxAge: 240, win: 30, minBuyers: 8, minRatio: 1.2, minNet: 1, minMc: 30, maxMc: 200, maxTop: 10, maxTop10: 45, minAvgBuy: 0.1, maxMicro: 40, minSmart: 2, sl: 20, trail: 25, ptp: 100, ptp2: 250, trail2: 35, stall: 45 } },
  { id: 'early', name: 'Früh-Sniper', risk: 'Sehr hoch', desc: 'Kauft in den ersten Sekunden fast alles ohne Profi-Filter. Viele Trades, extrem hohe Ausfallrate – eher als Vergleich gedacht.', cfg: { ...B, minAge: 0, maxAge: 15, win: 15, minBuyers: 5, minRatio: 1, minNet: 0, minMc: 0, maxMc: 45, maxTop: 100, maxTop10: 100, maxDevPct: 100, maxBundle: 100, minAvgBuy: 0, maxMicro: 100, devBlock: 0, maxDevLaunches: 0, sellPressure: 0, sl: 25, trail: 20, ptp: 100, ptpPct: 50, ptp2: 0, stall: 30 } },
];
const VER = 3;
// Bonding Curve: virtuelle SOL-Reserve aus Market Cap (k = 30 × 1,073 Mrd.), Graduierung bei 115 vSOL (~410 ◎ MC)
const vSol = mc => Math.sqrt(32.2 * Math.max(1, mc));
const prog = mc => Math.max(0, Math.min(100, (vSol(mc) - 30) / 85 * 100));

// Getrennte Konten: Demo und Live haben je eigenes Spielgeld, eigene Trades und Einstellungen
let g = { ...G0 }, S, ACC = { live: null, demo: null }, curAcc = 'demo';
// Konto = [Wallet (deine Strategie), ...Schatten-Strategien (nur Vergleich, unsichtbar)]
const fresh = p => ({ id: p.id, name: p.name, cfg: { ...p.cfg }, bal: g.start, hist: [], open: {}, peakEq: g.start, maxDD: 0, shadow: true });
function bindW(w) { if (!PRE.find(p => p.id === w.strat)) w.strat = 'mom'; w.cfgs = w.cfgs || {}; PRE.forEach(p => { w.cfgs[p.id] = Object.assign({}, p.cfg, w.cfgs[p.id]); }); w.cfg = w.cfgs[w.strat]; w.name = PRE.find(p => p.id === w.strat).name; }
const freshW = (strat, cfgs) => { const w = { id: 'wallet', shadow: false, strat: strat || 'mom', cfgs: cfgs ? JSON.parse(JSON.stringify(cfgs)) : null, bal: g.start, hist: [], open: {}, peakEq: g.start, maxDD: 0, since: Date.now() }; bindW(w); return w; };
let DEV = {}; // Dev-Wallet -> { l: [Launch-Zeiten], r: Rugs }
let SW = {}; // Smart-Money: Wallet -> { n: Coins, w: Treffer (×3 nach Einstieg) }
let TEAM0 = null; // gespeicherter Team-Stand (Chat, Zähler) für Neuladen
try { const st = opt.load(); if (st) { g = Object.assign({}, G0, st.g); if (st.ver === VER && st.acc) { ACC = st.acc; curAcc = st.cur === 'live' ? 'live' : 'demo'; SW = st.sw || {}; DEV = st.dev || {}; TEAM0 = st.team || null; } else { g.fee = G0.fee; g.slip = G0.slip; } } } catch (e) { /* neu */ }
const norm = a => {
  if (!Array.isArray(a)) a = [];
  let w = a.find(x => x.id === 'wallet'); if (!w) w = freshW(); else { bindW(w); w.open = w.open || {}; w.hist = w.hist || []; w.shadow = false; w.peakEq = w.peakEq ?? g.start; w.maxDD = w.maxDD || 0; }
  const sh = PRE.map(p => { const x = a.find(y => y.id === p.id) || fresh(p); x.cfg = Object.assign({}, p.cfg, x.cfg); x.name = p.name; x.shadow = true; x.open = x.open || {}; x.hist = x.hist || []; x.peakEq = x.peakEq ?? g.start; x.maxDD = x.maxDD || 0; return x; });
  const tn = a.filter(x => x.tune && x.base === w.strat).map(x => { x.shadow = true; x.open = x.open || {}; x.hist = x.hist || []; x.maxDD = x.maxDD || 0; x.peakEq = x.peakEq ?? g.start; return x; });
  return [w, ...sh, ...(tn.length ? tn : makeTunes(w))];
};
// Feintuning-Labor: Kontrolle (deine Einstellungen) + 4 Varianten, alle starten gleichzeitig
const TUNE = [['sl', -5, 'Stop Loss'], ['sl', 5, 'Stop Loss'], ['trail', -5, 'Trailing'], ['trail', 5, 'Trailing']];
function makeTunes(w) {
  const mk = (id, name, cfg, k, v) => ({ id, name, cfg, bal: g.start, hist: [], open: {}, peakEq: g.start, maxDD: 0, shadow: true, tune: true, base: w.strat, k, v, since: Date.now() });
  const out = [mk('tune-base', 'Deine Einstellungen', { ...w.cfg }, null, null)];
  for (const [k, d, lb] of TUNE) { const v = Math.max(3, (+w.cfg[k] || 0) + d); if (v === +w.cfg[k]) continue; out.push(mk(`tune-${k}-${d > 0 ? 'p' : 'm'}`, `${lb} ${v} % statt ${w.cfg[k]} %`, { ...w.cfg, [k]: v }, k, v)); }
  return out;
}
function rebuildTunes() {
  const W = S[0]; S = ACC[curAcc] = [...S.filter(x => !x.tune), ...makeTunes(W)];
  S.forEach(x => { if (!done[x.id]) done[x.id] = new Set(); if (!rej[x.id]) rej[x.id] = new Set(); });
  for (const x of S) if (x.tune) { done[x.id] = new Set(); rej[x.id] = new Set(); }
}
ACC.live = norm(ACC.live); ACC.demo = norm(ACC.demo); S = ACC[curAcc];

const done = { wallet: new Set() }; S.forEach(s => done[s.id] = new Set());
const tok = {}; let seen = 0, status = 'gestoppt', dirty = true, MODE = 'off';

/* ---------- Team-Kommunikation (Agenten-Events) ---------- */
let evId = 0, epoch = 0; const EV = [], LAUNCH = [];
const AG = { tmsg: 0, rejected: 0, checked: 0, passed: 0, ok: 0, block: 0, orders: 0, saves: 0, moves: 0, tip: '', tipT: 0 };
const rej = {}; S.forEach(s => rej[s.id] = new Set());
const pctS = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1) + ' %';
const solS = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(3) + ' ◎';
const ACTM = { scout: {}, analyst: {}, risk: {}, trader: {}, guard: {}, coach: {} };
function say(a, text, o = {}) {
  if (o.sh) return; // Schatten-Strategien reden nicht im Team-Chat
  const t = Date.now(); EV.push({ id: ++evId, t, a, text, ...o }); if (EV.length > 400) EV.shift(); dirty = true;
  const mn = Math.floor(t / 60000), h = ACTM[a]; if (h) { h[mn] = (h[mn] || 0) + 1; for (const k in h) if (k < mn - 40) delete h[k]; }
}
const F = () => 1 - g.fee / 100;
const later = fn => setTimeout(fn, Math.max(0, +g.delay || 0));
const save = () => { dirty = true; };
function flush() {
  dirty = false;
  const team = { ev: EV.slice(-200), ag: AG, actm: ACTM, seen, evId, launch: LAUNCH.slice(-300) };
  try { opt.save({ ver: VER, g, acc: ACC, cur: curAcc, sw: SW, dev: DEV, team }); }
  catch (e) { // Speicher voll: Verlauf kürzen und nochmal
    log('Speichern fehlgeschlagen', e.message);
    for (const a of Object.values(ACC)) for (const x of a) x.hist = x.hist.slice(0, 300);
    try { opt.save({ ver: VER, g, acc: ACC, cur: curAcc, sw: {}, team: { ...team, ev: EV.slice(-60) } }); } catch (e2) {}
  }
}
setInterval(() => { if (dirty) flush(); }, 3000);

// Konto wechseln; offene Positionen bekommen einen Token-Stub, damit sie weiter bewacht werden
// Team-Zähler, Chat und beobachtete Coins auf null (bei Konto-Reset und Kontowechsel)
function resetTeam() {
  for (const k in AG) AG[k] = typeof AG[k] === 'string' ? '' : 0;
  EV.length = 0; LAUNCH.length = 0; seen = 0; epoch++;
  for (const a in ACTM) ACTM[a] = {};
  for (const m in tok) { if (!S.some(s => s.open[m])) { delete tok[m]; unsub(m); } }
}
function useAcc(a, keep) {
  if (!keep) resetTeam();
  curAcc = a; S = ACC[a]; for (const k in tok) delete tok[k];
  S.forEach(s => { done[s.id] = new Set(); rej[s.id] = new Set(); });
  for (const s of S) for (const m in s.open) {
    const p = s.open[m]; p.busy = false;
    if (p.entry == null) { s.bal += p.stake + g.prio; delete s.open[m]; continue; }
    tok[m] = { m, name: p.name, sym: p.sym, dev: '', dev0: 0, t0: Date.now(), last: p.last || p.mc0, tr: [], buyers: new Set(), hold: new Map(), devSold: false, lastBuy: Date.now() };
  }
  save();
}
useAcc(curAcc, true);
// Team-Stand nach Neuladen wiederherstellen
if (TEAM0) {
  try {
    (TEAM0.ev || []).forEach(e => EV.push(e)); evId = Math.max(evId, TEAM0.evId || 0); seen = TEAM0.seen || 0;
    (TEAM0.launch || []).forEach(t => LAUNCH.push(t));
    for (const k in AG) if (TEAM0.ag && k in TEAM0.ag) AG[k] = TEAM0.ag[k];
    for (const a in ACTM) if (TEAM0.actm && TEAM0.actm[a]) ACTM[a] = TEAM0.actm[a];
  } catch (e) {}
}

/* ---------- Verbindung zu PumpPortal ---------- */
let ws = null, retry = 0, lastMsg = Date.now();
const send = o => { if (MODE === 'live' && ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const sub = m => send({ method: 'subscribeTokenTrade', keys: [m] });
const unsub = m => send({ method: 'unsubscribeTokenTrade', keys: [m] });
function connect() {
  status = 'verbinde…';
  ws = new opt.WS('wss://pumpportal.fun/api/data' + (g.apiKey ? '?api-key=' + encodeURIComponent(String(g.apiKey).trim()) : ''));
  ws.on('open', () => {
    retry = 0; status = 'LIVE'; lastMsg = Date.now(); log('Verbunden mit PumpPortal');
    send({ method: 'subscribeNewToken' });
    const k = Object.keys(tok); if (k.length) send({ method: 'subscribeTokenTrade', keys: k });
  });
  ws.on('message', buf => { lastMsg = Date.now(); try { onMsg(JSON.parse(buf.toString())); } catch (_) {} });
  ws.on('close', () => { if (MODE !== 'live') return; status = 'getrennt – neu…'; const t = Math.min(30000, 1000 * 2 ** retry++); log('Getrennt, neuer Versuch in', t, 'ms'); setTimeout(() => MODE === 'live' && connect(), t); });
  ws.on('error', e => log('WS-Fehler', e && e.message));
}
// Watchdog: 90 s keine Daten -> Verbindung neu aufbauen
setInterval(() => { if (MODE === 'live' && ws && ws.readyState === 1 && Date.now() - lastMsg > 90000) { log('Keine Daten – reconnect'); ws.terminate(); } }, 15000);

/* ---------- Demo (Zufallsdaten) ---------- */
const rnd = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const W1 = ['PEPE', 'DOGE', 'CAT', 'FROG', 'MOON', 'WIF', 'BONK', 'CHAD', 'GIGA', 'NEKO', 'APE', 'BULL'], W2 = ['INU', 'AI', 'COIN', 'KING', 'X', 'GPT', 'MAX', 'SOL', 'CLUB'];
const dm = {};
let demoT = null;
function startDemo() {
  status = 'DEMO';
  demoT = setInterval(() => {
    const now = Date.now();
    if (Math.random() < 0.3) {
      const n = W1[Math.random() * W1.length | 0] + W2[Math.random() * W2.length | 0], m = 'DEMO' + Math.random().toString(36).slice(2, 12), f = Math.random(), mc = 28 + Math.random() * 3, dev = 'DEV' + m, dv = Math.random() * 2.5;
      // realistischer: 70 % Rug, 27 % Fade, 2,5 % kleiner Runner (×2–4), 0,5 % Moonshot (×10+)
      dm[m] = { mc, dev, t0: now, type: f < 0.70 ? 'rug' : f < 0.97 ? 'fade' : 'run', moon: f >= 0.995, rugAt: 8 + Math.random() * 80, runEnd: f >= 0.995 ? 120 + Math.random() * 150 : 30 + Math.random() * 90, act: 2 };
      // Dev-Recycling: manche Rugger launchen immer wieder
      const devW = f < 0.70 && Math.random() < 0.4 ? 'RUGDEV' + (Math.random() * 8 | 0) : dev;
      onMsg({ txType: 'create', mint: m, name: n, symbol: n.slice(0, 6), marketCapSol: mc, solAmount: dv, initialBuy: dv / mc * 1e9, traderPublicKey: devW, _soc: f < 0.70 ? (Math.random() < 0.7 ? 0 : 1) : 1 + (Math.random() * 3 | 0) });
      dm[m].dev = devW;
      const dd = dm[m];
      // Rugs sind oft gebundelt: mehrere große Käufe direkt nach dem Start
      if (dd.type === 'rug' && Math.random() < 0.6) for (let i = 0; i < 3 + (Math.random() * 4 | 0); i++) { const s = 0.8 + Math.random() * 1.5; dd.mc *= 1 + s / vSol(dd.mc); onMsg({ txType: 'buy', mint: m, marketCapSol: dd.mc, solAmount: s, tokenAmount: s / dd.mc * 1e9, traderPublicKey: 'BND' + m + i }); }
      dd.smart = dd.type === 'run' ? 0.5 : 0.03; dd.bot = Math.random() < 0.3;
    }
    for (const m in dm) {
      const d = dm[m], age = (now - d.t0) / 1000; if (age > 420) { delete dm[m]; continue; }
      const drift = d.type === 'run' && age < d.runEnd ? (d.moon ? 0.008 : 0.004) : d.type === 'fade' ? -0.004 : age < d.rugAt ? 0.006 : -0.02;
      if (d.type === 'rug' && age >= d.rugAt && !d.rugged) { d.rugged = 1; d.mc *= 0.12; d.act = 0.4; onMsg({ txType: 'sell', mint: m, marketCapSol: d.mc, solAmount: 20, tokenAmount: 5e7, traderPublicKey: d.dev }); continue; }
      if (d.type !== 'run' || age > d.runEnd) d.act = Math.max(0.15, d.act * 0.995);
      const k = Math.random() < d.act / 2 ? 1 + (Math.random() * d.act | 0) : 0;
      for (let i = 0; i < k; i++) {
        const buy = Math.random() < 0.5 + drift * 25, s = 0.05 + (-Math.log(Math.random())) * 0.5;
        d.mc = Math.max(2, d.mc * Math.exp(drift + 0.035 * rnd()));
        const smart = buy && age < 90 && Math.random() < d.smart / 3, micro = buy && d.bot && Math.random() < 0.6, sv = micro ? 0.001 + Math.random() * 0.005 : s;
        onMsg({ txType: buy ? 'buy' : 'sell', mint: m, marketCapSol: d.mc, solAmount: sv, tokenAmount: sv / d.mc * 1e9, traderPublicKey: smart ? 'SMART' + (Math.random() * 12 | 0) : 'W' + (Math.random() * 400 | 0) });
      }
    }
  }, 700);
}

/* ---------- Token-Analyse ---------- */
const topPct = tk => { let mx = 0; for (const v of tk.hold.values()) if (v > mx) mx = v; return mx / 1e9 * 100; };
function flow(tk, sec, now) { const w = now - sec * 1000; let b = 0, s = 0, net = 0; for (const x of tk.tr) { if (x.t < w) continue; if (x.buy) { b++; net += x.sol; } else { s++; net -= x.sol; } } return { b, s, net, ratio: s ? b / s : b }; }
const obsSec = () => Math.max(...S.map(s => +s.cfg.maxAge || 0)) + 10;
let noTrades = false;
function onMsg(d) {
  // PumpPortal liefert Trades nur mit API-Key (Wallet mit mind. 0,02 SOL, 0,01 SOL je 10.000 Trade-Nachrichten)
  if (d && typeof d.message === 'string' && /api key/i.test(d.message)) {
    if (!noTrades) { noTrades = true; say('scout', 'Ich sehe nur neue Launches, aber KEINE Trades: PumpPortal gibt Trade-Daten nur mit API-Key heraus (Wallet mit mind. 0,02 SOL, kostet 0,01 SOL je 10.000 Nachrichten). Ohne Trades kann das Team nicht kaufen. Key unter Einstellungen eintragen.'); }
    return;
  }
  if (!d || !d.mint || d.marketCapSol == null) return;
  if (d.txType && d.txType !== 'create') noTrades = false;
  const now = Date.now(), m = d.mint;
  if (d.txType === 'create') {
    const name = String(d.name || '?'), sym = String(d.symbol || '?'), bl = String(g.black).split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
    if (bl.some(w => (name + ' ' + sym).toLowerCase().includes(w))) return;
    seen++; LAUNCH.push(now);
    const tk = tok[m] = { m, name, sym, dev: String(d.traderPublicKey || ''), dev0: +d.solAmount || 0, t0: now, last: +d.marketCapSol, peak: +d.marketCapSol, tr: [], buyers: new Set(), hold: new Map(), devSold: false, lastBuy: now,
      bundle: (+d.initialBuy || 0), nb: 0, sb: 0, micro: 0, eb: new Map() };
    if (d.initialBuy) tk.hold.set(tk.dev, +d.initialBuy);
    tk.nbt = []; tk.soc = d._soc != null ? d._soc : null;
    if (tk.dev) { const dv = DEV[tk.dev] || (DEV[tk.dev] = { l: [], r: 0 }); dv.l = dv.l.filter(t => t > now - 3600000); dv.l.push(now); }
    // Socials aus den Metadaten (Website/X/Telegram) – best effort, unbekannt = kein Ausschluss
    if (MODE === 'live' && d.uri && typeof fetch === 'function') {
      const ac = typeof AbortController !== 'undefined' ? new AbortController() : null; if (ac) setTimeout(() => ac.abort(), 5000);
      fetch(String(d.uri), ac ? { signal: ac.signal } : {}).then(r => r.json()).then(j => { tk.soc = ['twitter', 'telegram', 'website'].filter(k => j && j[k]).length; }).catch(() => {});
    }
    sub(m); prune(now); for (const s of S) evalEntry(s, tk, now); return;
  }
  const tk = tok[m]; if (!tk) return;
  const buy = d.txType === 'buy', sv = +d.solAmount || 0, who = String(d.traderPublicKey || ''), amt = +d.tokenAmount || 0;
  if (MODE === 'live') AG.tmsg++;
  tk.last = +d.marketCapSol; tk.peak = Math.max(tk.peak || 0, tk.last); if (tk.rw) tk.rw.pk = Math.max(tk.rw.pk || 0, tk.last); tk.tr.push({ t: now, buy, sol: sv });
  if (buy) { tk.nb = (tk.nb || 0) + 1; tk.sb = (tk.sb || 0) + sv; if (sv < 0.01) tk.micro = (tk.micro || 0) + 1;
    if (now - tk.t0 < 2500) tk.bundle = (tk.bundle || 0) + amt; // Käufe in den ersten Sekunden ≈ Bundle/Sniper
    if (tk.eb && tk.eb.size < 80 && !tk.eb.has(who) && now - tk.t0 < 120000) tk.eb.set(who, tk.last); }
  while (tk.tr.length && tk.tr[0].t < now - 120000) tk.tr.shift();
  if (buy) { if (!tk.buyers.has(who) && tk.nbt) { tk.nbt.push(now); if (tk.nbt.length > 300) tk.nbt.shift(); } tk.buyers.add(who); tk.lastBuy = now; tk.hold.set(who, (tk.hold.get(who) || 0) + amt); if (tk.buyers.size === 12 && !tk.hot) { tk.hot = 1; say('scout', `${tk.sym} wird heiß: ${tk.buyers.size} Käufer nach ${Math.round((now - tk.t0) / 1000)} s, MC ${tk.last.toFixed(0)} ◎`, { m: tk.m }); } }
  else { tk.hold.set(who, Math.max(0, (tk.hold.get(who) || 0) - amt)); if (who && who === tk.dev && !tk.devSold) { tk.devSold = true; if (tk.hot || S[0].open[m]) say('scout', `Achtung: Dev von ${tk.sym} verkauft!`, { m }); } }
  // Dev-Blacklist: Dev hat verkauft und der Kurs ist um mehr als 60 % vom Hoch gefallen = Rug
  if (tk.devSold && !tk.rug && tk.dev && tk.last < tk.peak * 0.4) { tk.rug = 1; const dv = DEV[tk.dev] || (DEV[tk.dev] = { l: [], r: 0 }); dv.r++; if (dv.r === 1) say('scout', `Dev von ${tk.sym} hat gerugt – kommt auf die Blacklist.`, { m }); }
  for (const s of S) { if (s.open[m]) check(s, m); else evalEntry(s, tk, now); }
}
// Smart-Money lernen: Wer früh in Coins war, die danach ×3 gingen, bekommt einen Treffer
function fsRecord(tk) {
  const W = S[0]; if (!tk.rw || tk.rw.done || !W || done.wallet.has(tk.m)) return; tk.rw.done = 1;
  const fs = W.fs || (W.fs = {}), r = fs[tk.rw.cat] || (fs[tk.rw.cat] = { n: 0, x2: 0, x5: 0 }), mult = (tk.rw.pk || tk.rw.mc) / tk.rw.mc;
  r.n++; if (mult >= 2) r.x2++; if (mult >= 5) r.x5++; save();
}
function learn(tk) {
  if (!tk || !tk.eb || tk.learned) return; tk.learned = 1;
  // Dev-Blacklist: Dev hat verkauft und der Kurs ist um mehr als 60 % vom Hoch gefallen = Rug
  // Filter-Statistik: was wurde aus Coins, die deine Strategie abgelehnt hat?
  fsRecord(tk);
  const dk = Object.keys(DEV); if (dk.length > 6000) dk.filter(k => !DEV[k].r).sort((a, b) => (DEV[a].l[0] || 0) - (DEV[b].l[0] || 0)).slice(0, dk.length - 5000).forEach(k => delete DEV[k]);
  for (const [w, mc] of tk.eb) { if (!w || w === tk.dev) continue; const r = SW[w] || (SW[w] = { n: 0, w: 0 }); r.n++; if (tk.peak >= mc * 3) r.w++; }
  const k = Object.keys(SW); if (k.length > 3000) k.sort((a, b) => (SW[a].w - SW[b].w) || (SW[a].n - SW[b].n)).slice(0, k.length - 2500).forEach(w => delete SW[w]);
}
const isSmart = w => { const r = SW[w]; return r && r.w >= 2 && r.w / r.n >= 0.3; };
const smartIn = tk => { let n = 0; for (const w of tk.buyers) if (isSmart(w)) n++; return n; };
const top10 = tk => [...tk.hold.values()].sort((a, b) => b - a).slice(0, 10).reduce((a, v) => a + v, 0) / 1e9 * 100;
function metrics(tk) {
  return { devPct: (tk.hold.get(tk.dev) || 0) / 1e9 * 100, bundle: (tk.bundle || 0) / 1e9 * 100, avgBuy: tk.nb ? tk.sb / tk.nb : 0,
    micro: tk.nb ? tk.micro / tk.nb * 100 : 0, top10: top10(tk), smart: smartIn(tk), prog: prog(tk.last) };
}
function prune(now) {
  const lim = obsSec() * 1000, held = m => S.some(s => s.open[m]); let keys = Object.keys(tok);
  const drop = m => { learn(tok[m]); delete tok[m]; unsub(m); for (const s of S) { rej[s.id].delete(m); rej[s.id].delete(m + 'r'); done[s.id].delete(m); } };
  // Kein Maximum: ein Coin bleibt im Blick, solange er im Strategie-Zeitfenster ist ODER noch gekauft wird (Kauf in den letzten 2 Min.); nach 1 Std. ist Schluss
  for (const m of keys) { const t = tok[m], age = now - t.t0, alive = now - (t.lastBuy || t.t0) < 120000;
    if (t.rw && !t.rw.done && now - t.rw.t > 300000) fsRecord(t); // Ergebnis 5 Min. nach der Ablehnung
    if (!held(m) && age > lim && (!alive || age > 3600000)) drop(m); }
}

/* ---------- Strategie-Logik ---------- */
const dayPnl = s => { const d = new Date().toDateString(); return s.hist.reduce((a, h) => new Date(h.t).toDateString() === d ? a + h.pnl : a, 0); };
// Markt-Temperatur: Anteil der Launches der letzten 10 Min., die "heiß" wurden (12+ Käufer)
function market(now) { let n = 0, h = 0; for (const k in tok) { const t = tok[k]; if (now - t.t0 < 600000 && now - t.t0 > 30000) { n++; if (t.hot) h++; } } return n >= 10 ? h / n * 100 : null; }
// Qualitäts-Score 0..1: wie deutlich ein Coin die Mindestwerte übertrifft
function score(c, tk, f, mt) {
  const r = (v, min) => min > 0 ? Math.min(2, v / min) : 1;
  return Math.max(0, Math.min(1, ((r(tk.buyers.size, c.minBuyers) + r(f.ratio, c.minRatio) + r(f.net, c.minNet) + r(mt.avgBuy, c.minAvgBuy)) / 4 - 1)));
}
function evalEntry(s, tk, now) {
  const c = s.cfg, m = tk.m; if (done[s.id].has(m) || s.open[m]) return;
  const age = (now - tk.t0) / 1000; if (age < c.minAge || age > c.maxAge) return;
  if (tk.last < c.minMc || tk.last > c.maxMc || tk.buyers.size < c.minBuyers) return;
  if (!tk.chk) { tk.chk = 1; AG.checked++; }
  const f = flow(tk, c.win, now), top = topPct(tk), mt = metrics(tk), dv = DEV[tk.dev];
  const f15 = flow(tk, 15, now), prev = flow(tk, 30, now).net - f15.net, hr = (tk.nbt || []).filter(t => t > now - 60000).length, mk = market(now);
  let why = '', cat = '';
  const R = (k, t) => { if (!why) { why = t; cat = k; } };
  if (tk.devSold) R('Dev verkauft', 'Dev hat schon verkauft');
  if (c.devBlock && dv && dv.r > 0) R('Dev-Blacklist', `Dev hat schon ${dv.r} Rug${dv.r > 1 ? 's' : ''} gemacht (Blacklist)`);
  if (c.maxDevLaunches > 0 && dv) { const nl = dv.l.filter(t => t > now - 3600000).length; if (nl > c.maxDevLaunches) R('Serien-Launcher', `Dev hat ${nl} Coins in 1 Std. gelauncht (max ${c.maxDevLaunches})`); }
  if (tk.dev0 > c.maxDev) R('Dev-Erstkauf', `Dev kaufte beim Start ${tk.dev0.toFixed(2)} ◎ (max ${c.maxDev})`);
  if (f.ratio < c.minRatio) R('Käufe÷Verkäufe', `nur ${f.ratio.toFixed(1)}× mehr Käufe als Verkäufe (min ${c.minRatio})`);
  if (f.net < c.minNet) R('Netto-Zufluss', `Netto-Zufluss nur ${f.net.toFixed(1)} ◎ (min ${c.minNet})`);
  if (top > c.maxTop) R('Größter Holder', `größter Holder hält ${top.toFixed(0)} % (max ${c.maxTop})`);
  if (mt.bundle > c.maxBundle) R('Bundle', `Bundle/Sniper kauften am Start ${mt.bundle.toFixed(0)} % (max ${c.maxBundle})`);
  if (mt.devPct > c.maxDevPct) R('Dev-Anteil', `Dev hält noch ${mt.devPct.toFixed(1)} % (max ${c.maxDevPct})`);
  if (mt.top10 > c.maxTop10) R('Top-10', `Top-10 halten ${mt.top10.toFixed(0)} % (max ${c.maxTop10})`);
  if (mt.avgBuy < c.minAvgBuy) R('Ø Kaufgröße', `Ø Kauf nur ${mt.avgBuy.toFixed(2)} ◎ – Geld kommt zu langsam (min ${c.minAvgBuy})`);
  if (mt.micro > c.maxMicro) R('Bots', `${mt.micro.toFixed(0)} % Mini-Käufe – vermutlich Bots (max ${c.maxMicro})`);
  if (mt.smart < c.minSmart) R('Smart Money', `nur ${mt.smart} Smart-Money-Wallets (min ${c.minSmart})`);
  if (c.minAccel > 0 && (f15.net <= 0 || (prev > 0.2 && f15.net / prev < c.minAccel))) R('Beschleunigung', `Zufluss lässt nach (letzte 15 s ${f15.net.toFixed(1)} ◎ vs. davor ${prev.toFixed(1)} ◎)`);
  if (c.minHolderRate > 0 && hr < c.minHolderRate) R('Holder-Wachstum', `nur ${hr} neue Holder/Min. (min ${c.minHolderRate})`);
  if (c.reqSocials && tk.soc === 0) R('Socials', 'keine Website, X oder Telegram in den Metadaten');
  if (c.minMarket > 0 && mk != null && mk < c.minMarket) R('Markt kalt', `Markt kalt: nur ${mk.toFixed(0)} % heiße Coins (min ${c.minMarket} %)`);
  if (why) {
    if (!s.shadow && !tk.rw) tk.rw = { cat, mc: tk.last, t: now }; // für die Filter-Statistik
    if (!rej[s.id].has(m)) { rej[s.id].add(m); (s.shadow || AG.rejected++); say('analyst', `${tk.sym} abgelehnt: ${why}`, { sh: s.shadow, s: s.name, m }); }
    return;
  }
  // Dip-Kauf: erst nach einem Rücksetzer vom Hoch kaufen
  if (c.dipBuy > 0) { const dd = (1 - tk.last / Math.max(tk.peak, tk.last)) * 100; if (dd < c.dipBuy) { if (!tk.dipMsg && !s.shadow) { tk.dipMsg = 1; say('analyst', `${tk.sym} passt – warte auf Rücksetzer von ${c.dipBuy} % (jetzt −${dd.toFixed(0)} %)`, { s: s.name, m }); } return; } }
  const pass = `${tk.sym} passt: ${tk.buyers.size} Käufer, ${f.ratio.toFixed(1)}× Käufe, Netto +${f.net.toFixed(1)} ◎, Ø ${mt.avgBuy.toFixed(2)} ◎, Top-10 ${mt.top10.toFixed(0)} %, Bundle ${mt.bundle.toFixed(0)} %${mt.smart ? `, ${mt.smart} Smart-Money` : ''}${tk.soc ? `, ${tk.soc} Socials` : ''}, Kurve ${mt.prog.toFixed(0)} %`;
  const sc = score(c, tk, f, mt), stake = +(c.sizeByScore ? c.stake * (0.5 + sc) : c.stake).toFixed(3);
  const n = Object.keys(s.open).length; let rb = '';
  if (n >= g.maxOpen) rb = `alle ${g.maxOpen} Plätze belegt`;
  else if (s.bal < stake + g.prio) rb = 'zu wenig Guthaben';
  else if (g.dayLoss > 0 && dayPnl(s) <= -g.dayLoss) rb = `Tageslimit −${g.dayLoss} ◎ erreicht, Pause bis morgen`;
  else if (s.pauseUntil && now < s.pauseUntil) rb = `Verlustserien-Bremse: Pause noch ${Math.ceil((s.pauseUntil - now) / 60000)} Min.`;
  if (rb) { if (!rej[s.id].has(m + 'r')) { rej[s.id].add(m + 'r'); (s.shadow || AG.block++); say('analyst', pass, { sh: s.shadow, s: s.name, m }); say('risk', `${tk.sym} blockiert: ${rb}`, { sh: s.shadow, s: s.name, m }); } return; }
  (s.shadow || AG.passed++); (s.shadow || AG.ok++);
  say('analyst', pass, { sh: s.shadow, s: s.name, m });
  say('risk', `Freigabe: ${stake} ◎ in ${tk.sym}${c.sizeByScore ? ` (Qualität ${Math.round(sc * 100)} %)` : ''} · Platz ${n + 1}/${g.maxOpen}, heute ${solS(dayPnl(s))}`, { sh: s.shadow, s: s.name, m });
  done[s.id].add(m); s.bal -= stake + g.prio;
  const sig = tk.last;
  s.open[m] = { name: tk.name, sym: tk.sym, stake, entry: null, mc0: null, peak: 0, last: tk.last, t: now, rem: 1, got: 0, part: false, stage: 0, busy: true };
  later(() => {
    const p = s.open[m]; if (!p) return; const mc = (tok[m] || {}).last || p.last;
    p.entry = mc * (1 + stake / vSol(mc)) * (1 + g.slip / 100); p.mc0 = mc; p.peak = mc; p.last = mc; p.t = Date.now(); p.busy = false; (s.shadow || AG.orders++);
    say('trader', `Kauf ${p.sym} über ${stake} ◎ ausgeführt @ MC ${mc.toFixed(0)} ◎ (${pctS((mc / sig - 1) * 100)} seit Signal, Preiswirkung ${(stake / vSol(mc) * 100).toFixed(1)} %)`, { sh: s.shadow, s: s.name, m });
    save(); check(s, m);
  });
}
// Stop: Start-Stop-Loss, Trailing (zieht mit der Zeit enger, wenn Zeit-Trailing an), nach Teilverkauf mind. Einstieg
function trailOf(c, p) {
  let tr = p.part ? c.trail2 : c.trail; if (tr > 0 && c.trailDecay > 0) tr = Math.max(8, tr - c.trailDecay * (Date.now() - p.t) / 60000);
  return tr;
}
function stopMc(c, p) { const b = p.part ? p.mc0 : p.mc0 * (1 - c.sl / 100), tr = trailOf(c, p); return tr > 0 ? Math.max(b, p.peak * (1 - tr / 100)) : b; }
const gain = (p, mc) => (F() * F() * mc * (1 - g.slip / 100) / p.entry - 1) * 100;
function check(s, m) {
  const p = s.open[m]; if (!p || p.busy || p.entry == null) return;
  const tk = tok[m], c = s.cfg, mc = tk ? tk.last : p.last, now = Date.now();
  p.last = mc; p.peak = Math.max(p.peak, mc); const gn = gain(p, mc), age = (now - p.t) / 1000;
  const st = p.stage || (p.part ? 1 : 0);
  if (tk && tk.devSold) { (s.shadow || AG.saves++); say('guard', `Alarm: Dev von ${p.sym} hat verkauft – Notausstieg!`, { sh: s.shadow, s: s.name, m }); return sell(s, m, 1, 'Dev verkauft'); }
  // Gewinnleiter: Stufe 1 und Stufe 2
  if (st < 1 && c.ptp > 0 && gn >= c.ptp) { p.stage = 1; say('guard', `${p.sym} steht bei ${pctS(gn)}: Stufe 1 – verkaufe ${c.ptpPct} %, Einsatz wird gesichert`, { sh: s.shadow, s: s.name, m }); return sell(s, m, Math.min(1, c.ptpPct / 100), 'Teilverkauf'); }
  if (st === 1 && c.ptp2 > 0 && gn >= c.ptp2) { p.stage = 2; say('guard', `${p.sym} steht bei ${pctS(gn)}: Stufe 2 – verkaufe ${c.ptp2Pct} % vom Rest`, { sh: s.shadow, s: s.name, m }); return sell(s, m, Math.min(1, c.ptp2Pct / 100), 'Teilverkauf'); }
  if (c.tp > 0 && gn >= c.tp) return sell(s, m, 1, 'Take Profit');
  if (c.gradExit > 0 && prog(mc) >= c.gradExit) { say('guard', `${p.sym} ist bei ${prog(mc).toFixed(0)} % der Bonding Curve – verkaufe vor der Graduierung`, { sh: s.shadow, s: s.name, m }); return sell(s, m, 1, 'Vor Graduierung'); }
  const sm = stopMc(c, p), sp = (sm / p.mc0 - 1) * 100;
  if (p.lsp == null) p.lsp = sp; else if (sp >= p.lsp + 10) { p.lsp = sp; (s.shadow || AG.moves++); say('guard', `Stop für ${p.sym} nachgezogen auf ${pctS(sp)} (Hoch ${pctS((p.peak / p.mc0 - 1) * 100)})`, { sh: s.shadow, s: s.name, m }); }
  if (mc <= sm) return sell(s, m, 1, sm > p.mc0 ? 'Trailing Stop (über Einstieg)' : p.part ? 'Break-even Stop' : sm > p.mc0 * (1 - c.sl / 100) ? 'Trailing Stop' : 'Stop Loss');
  // Momentum-Ausstieg: Verkaufsdruck deutlich größer als Kaufdruck
  if (c.sellPressure > 0 && tk && age > 10) { const f = flow(tk, 20, now); if (f.s >= 5 && f.s / Math.max(1, f.b) >= c.sellPressure && f.net < 0) { say('guard', `${p.sym}: Verkaufsdruck ${(f.s / Math.max(1, f.b)).toFixed(1)}× – raus, bevor der Stop greift`, { sh: s.shadow, s: s.name, m }); return sell(s, m, 1, 'Verkaufsdruck'); } }
  if (c.stall > 0 && tk && (now - tk.lastBuy) / 1000 >= c.stall) { say('guard', `${p.sym}: seit ${c.stall} s kein Käufer – Momentum weg, raus`, { sh: s.shadow, s: s.name, m }); return sell(s, m, 1, 'Kein Momentum'); }
  if (c.maxHold > 0 && age >= c.maxHold) return sell(s, m, 1, 'Zeitlimit');
}
function sell(s, m, frac, why) {
  const p = s.open[m]; if (!p || p.busy) return; p.busy = true;
  later(() => {
    const p = s.open[m]; if (!p) return;
    const mc = tok[m] ? tok[m].last : p.last, amt = Math.min(1, frac) * p.rem;
    const val = p.stake * amt * mc / p.entry, imp = Math.min(0.5, val / vSol(mc));
    const out = Math.max(0, val * F() * F() * (1 - imp) * (1 - g.slip / 100) - g.prio);
    s.bal += out; p.got += out; p.rem -= amt; p.last = mc; p.busy = false;
    if (frac < 1 && p.rem > 1e-9) { p.part = true; (s.shadow || AG.orders++); say('trader', `Teilverkauf ${p.sym}: ${out.toFixed(3)} ◎ zurück, Rest läuft weiter`, { sh: s.shadow, s: s.name, m }); save(); return check(s, m); }
    close(s, m, why);
  });
}
const eqOf = s => s.bal + Object.values(s.open).reduce((a, p) => a + (p.entry ? p.stake * p.rem * F() * F() * p.last * (1 - g.slip / 100) / p.entry : p.stake), 0);
function close(s, m, why) {
  const p = s.open[m], pnl = p.got - p.stake - g.prio;
  s.hist.unshift({ sym: p.sym, name: p.name, mint: m, pnl, pct: pnl / p.stake * 100, why: (p.part && why !== 'Teilverkauf' ? 'Teilverkauf + ' : '') + why, hold: Math.round((Date.now() - p.t) / 1000), t: Date.now() });
  s.hist = s.hist.slice(0, 800); delete s.open[m];
  const eq = eqOf(s); s.peakEq = Math.max(s.peakEq, eq); s.maxDD = Math.max(s.maxDD, s.peakEq - eq);
  s.streak = pnl < 0 ? (s.streak || 0) + 1 : 0;
  if (g.streakN > 0 && s.streak >= g.streakN) { s.pauseUntil = Date.now() + g.streakPause * 60000; s.streak = 0; say('risk', `${g.streakN} Verluste in Folge – Verlustserien-Bremse: ${g.streakPause} Min. keine neuen Käufe.`, { sh: s.shadow, s: s.name }); }
  (s.shadow || AG.orders++); say('trader', `Verkauf ${p.sym}: ${pctS(pnl / p.stake * 100)} (${solS(pnl)}) · ${why}`, { sh: s.shadow, s: s.name, m, pnl });
  log(`[${s.name}] Verkauf ${p.sym}: ${pnl >= 0 ? '+' : ''}${pnl.toFixed(4)} SOL (${why})`);
  save();
}
setInterval(() => { prune(Date.now()); for (const s of S) for (const m in s.open) check(s, m); }, 1000);

/* ---------- Scout- & Coach-Berichte ---------- */
setInterval(() => {
  const now = Date.now(); while (LAUNCH.length && LAUNCH[0] < now - 120000) LAUNCH.shift();
  const hot = Object.values(tok).filter(t => t.hot && now - t.t0 < 120000).length;
  say('scout', `Letzte 2 Min.: ${LAUNCH.length} neue Launches, ${hot} davon heiß. ${Object.keys(tok).length} Coins im Blick.`);
}, 120000);
const TIP = { 'Verkaufsdruck': 'Tipp: Verkaufsdruck-Ausstieg spart oft Geld – steigt er zu früh aus, den Wert erhöhen (z. B. 4×).', 'Vor Graduierung': 'Tipp: Verkauf vor der Graduierung war richtig – danach ist der Kurs oft wild.', 'Dev verkauft': 'Tipp: Min. Alter erhöhen oder Max. Holder-Anteil senken – Rugs kommen meist früh.', 'Stop Loss': 'Tipp: Einstiege kommen zu spät im Pump – Min. Netto-Zufluss oder Käufe÷Verkäufe erhöhen.', 'Kein Momentum': 'Tipp: Min. Käufer erhöhen oder Momentum-Fenster verkürzen.', 'Trailing Stop': 'Tipp: Trailing-Abstand etwas größer wählen, Meme-Coins schwanken stark.' };
const acctN = () => curAcc === 'demo' ? 'Demo' : 'Live';
function coach() {
  const W = S[0], ws = stats(W), sh = S.slice(1).map(s => ({ s, st: stats(s) }));
  let t = `${acctN()}-Konto · ${W.name}: `;
  if (!ws.n) t += `noch keine abgeschlossenen Trades. Das Team beobachtet ${Object.keys(tok).length} Coins und wartet auf gute Signale.`;
  else {
    t += `${solS(ws.pnl)} (${ws.n} Trades, ${Math.round(ws.win)} % Treffer, PF ${ws.pf.toFixed(2)}).`;
    if (ws.n >= 20 && ws.ex3 < 0) t += ` Achtung: Ohne die 3 besten Trades wärst du bei ${solS(ws.ex3)} – der Gewinn hängt an wenigen Glückstreffern.`;
    const cnt = {}; for (const h of W.hist.slice(0, 50)) if (h.pnl < 0) { const k = h.why.replace('Teilverkauf + ', ''); cnt[k] = (cnt[k] || 0) + 1; }
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    if (top) t += ` Häufigster Verlustgrund: „${top[0]}“ (${top[1]}×). ${TIP[top[0]] || ''}`;
    if (ws.n < 50) t += ' Für ein sicheres Urteil braucht es mind. 50 Trades.';
  }
  // Schatten-Test: die anderen Strategien laufen unsichtbar mit
  const mine = sh.find(r => r.s.id === W.strat), best = sh.filter(r => r.st.n >= 10).sort((a, b) => b.st.pnl - a.st.pnl)[0];
  if (best && mine) {
    if (best.s.id !== W.strat && best.st.pnl > mine.st.pnl + 0.2 && best.st.pf > 1) t += ` Schatten-Test: ${best.s.name} hätte ${solS(best.st.pnl)} gemacht (${best.st.n} Trades), ${mine.s.name} mit Standard-Einstellungen ${solS(mine.st.pnl)}. Ein Wechsel könnte sich lohnen – siehe Tab „Strategie“.`;
    else if (best.s.id === W.strat) t += ` Schatten-Test: Deine Strategie liegt vorne.`;
  }
  // Feintuning-Labor
  const tu = S.filter(x => x.tune).map(x => ({ x, st: stats(x) })), base = tu.find(r => !r.x.k), bt = tu.filter(r => r.x.k && r.st.n >= 20).sort((a, b) => b.st.pnl - a.st.pnl)[0];
  if (base && bt && base.st.n >= 20 && bt.st.pnl > base.st.pnl + 0.15) t += ` Feintuning: „${bt.x.name}“ liegt bei ${solS(bt.st.pnl)} statt ${solS(base.st.pnl)} – unter Analytics übernehmen.`;
  // Filter-Statistik: verpasst ein Filter viele Gewinner?
  const fs = W.fs || {}, bad = Object.entries(fs).filter(([, r]) => r.n >= 15 && r.x2 / r.n > 0.15).sort((a, b) => b[1].x2 / b[1].n - a[1].x2 / a[1].n)[0];
  if (bad) t += ` Filter „${bad[0]}“ hat ${bad[1].x2} von ${bad[1].n} abgelehnten Coins verpasst, die sich danach verdoppelt haben – evtl. lockern.`;
  if (curAcc === 'demo') t += ' (Demo = Zufallsdaten, sagt nichts über echte Ergebnisse.)';
  AG.tip = t; AG.tipT = Date.now(); say('coach', t);
}
setTimeout(coach, 90000); setInterval(coach, 300000);
if (!EV.length) say('coach', 'Team ist online. Scout sucht Launches, Analyst prüft, Risiko-Manager gibt frei, Händler kauft, Wächter passt auf.');

/* ---------- Snapshot für die App ---------- */
function stats(s) {
  const h = s.hist, w = h.filter(x => x.pnl > 0), l = h.filter(x => x.pnl <= 0), sw = w.reduce((a, x) => a + x.pnl, 0), sl = -l.reduce((a, x) => a + x.pnl, 0), eq = eqOf(s);
  const srt = h.map(x => x.pnl).sort((a, b) => a - b), top3 = srt.slice(-3).filter(v => v > 0).reduce((a, v) => a + v, 0);
  const med = srt.length ? (srt.length % 2 ? srt[srt.length >> 1] : (srt[srt.length / 2 - 1] + srt[srt.length / 2]) / 2) : 0;
  return { n: h.length, win: h.length ? w.length / h.length * 100 : 0, pf: sl > 0 ? sw / sl : (sw > 0 ? 99 : 0), aw: w.length ? sw / w.length : 0, al: l.length ? sl / l.length : 0, eq, pnl: eq - g.start, today: dayPnl(s), ex3: eq - g.start - top3, med, best: srt.length ? srt[srt.length - 1] : 0 };
}
function snapshot() {
  const now = Date.now();
  return {
    status, mode: MODE, acct: curAcc, epoch, seen, noTrades: noTrades && MODE === 'live', smartN: Object.keys(SW).filter(isSmart).length, watched: Object.keys(tok).length, now, g, B, G0,
    ev: EV.slice(-100),
    agents: (() => {
      const W = S[0], nOpen = Object.keys(W.open).length, pend = Object.values(W.open).filter(p => p.busy).length;
      const lpm = LAUNCH.filter(t => t > now - 60000).length;
      const day = dayPnl(W), tot = eqOf(W) - g.start, mn = Math.floor(now / 60000);
      const spark = a => Array.from({ length: 30 }, (_, i) => ACTM[a][mn - 29 + i] || 0);
      const last = a => { for (let i = EV.length - 1; i >= 0; i--) if (EV[i].a === a) return EV[i].t; return 0; };
      const L = (scout, analyst, risk, trader, guard, coach) => ({ scout, analyst, risk, trader, guard, coach });
      const lines = L(
        [['coins', `${Object.keys(tok).length} Coins im Blick · ${lpm}/Min.`], ['fire', (mk => mk == null ? 'Markt: sammelt Daten' : `Markt: ${mk.toFixed(0)} % heiße Coins`)(market(now))], ['x', `${Object.keys(SW).filter(isSmart).length} Smart-Wallets · ${Object.values(DEV).filter(d => d.r > 0).length} Rugger gesperrt`]],
        [['list', `${AG.checked} Kandidaten geprüft`], ['check', `${AG.passed} Empfehlungen`], ['x', `${AG.rejected} abgelehnt`]],
        [['check', `${AG.ok} freigegeben`], ['block', `${AG.block} blockiert`], ['slot', `${nOpen}/${g.maxOpen} Plätze belegt`]],
        [['list', `${AG.orders} Orders`], ['clock', `${pend} laufen gerade`], ['trend', `${solS(day)} heute`, day]],
        [['shield', `${nOpen} Positionen bewacht`], ['alert', `${AG.saves} Notausstiege`], ['up', `${AG.moves}× Stop nachgezogen`]],
        [['brain', AG.tipT ? `Analyse um ${new Date(AG.tipT).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : 'Erste Analyse in Kürze'], ['acct', `${W.name}`], ['trend', `${solS(tot)} gesamt`, tot]],
      );
      const o = {}; for (const a in lines) o[a] = { lines: lines[a], spark: spark(a), last: last(a) };
      return o;
    })(),
    PRE: PRE.map(p => ({ id: p.id, name: p.name, desc: p.desc, risk: p.risk, cfg: p.cfg })),
    W: (() => { const s = S[0]; return {
      strat: s.strat, name: s.name, cfg: s.cfg, maxDD: s.maxDD, stats: stats(s), paused: g.dayLoss > 0 && dayPnl(s) <= -g.dayLoss, since: s.since,
      open: Object.entries(s.open).map(([m, p]) => p.entry == null ? { m, sym: p.sym, name: p.name, pending: true, stake: p.stake } : {
        m, sym: p.sym, name: p.name, stake: p.stake, age: Math.round((now - p.t) / 1000), gain: gain(p, p.last), sp: (stopMc(s.cfg, p) / p.mc0 - 1) * 100, hp: (p.peak / p.mc0 - 1) * 100, part: p.part, busy: p.busy, mc: p.last, mc0: p.mc0,
        val: p.stake * p.rem * F() * F() * p.last * (1 - g.slip / 100) / p.entry + (p.got || 0),
      }),
      hist: s.hist.slice(0, 100),
      curve: (() => { let c = 0; const pts = s.hist.slice().reverse().map(x => c += x.pnl), st = Math.max(1, Math.ceil(pts.length / 150)); return pts.filter((_, i) => i % st === 0 || i === pts.length - 1); })(),
    }; })(),
    shadows: S.filter(s => s.shadow && !s.tune).map(s => ({ id: s.id, name: s.name, stats: stats(s), maxDD: s.maxDD, open: Object.keys(s.open).length })),
    tunes: S.filter(s => s.tune).map(s => ({ id: s.id, name: s.name, k: s.k, v: s.v, since: s.since, stats: stats(s), maxDD: s.maxDD })),
    fs: S[0].fs || {}, market: market(now), devBl: Object.values(DEV).filter(d => d.r > 0).length, tmsg: AG.tmsg, cost: AG.tmsg / 10000 * 0.01,
    pauseUntil: S[0].pauseUntil && S[0].pauseUntil > now ? S[0].pauseUntil : 0,
    feed: Object.values(tok).sort((a, b) => b.t0 - a.t0).slice(0, 25).map(tk => ({
      m: tk.m, sym: tk.sym, age: Math.round((now - tk.t0) / 1000), mc: tk.last, buyers: tk.buyers.size, net: flow(tk, 30, now).net, top: topPct(tk), devSold: tk.devSold, bundle: (tk.bundle || 0) / 1e9 * 100, prog: prog(tk.last), smart: smartIn(tk),
      mine: !!(S[0].open[tk.m] || done.wallet.has(tk.m)),
    })),
  };
}


/* ---------- Steuerung ---------- */
const num = (v, d) => v !== '' && v != null && isFinite(+v) ? +v : d;
function handle(url, d) {
  d = d || {}; const W = S[0];
  if (url === '/api/config') {
    if (d.g) for (const k in G0) if (k in d.g) g[k] = typeof G0[k] === 'string' ? String(d.g[k]) : num(d.g[k], G0[k]);
    if (d.cfg) { for (const k in B) if (k in d.cfg) W.cfg[k] = num(d.cfg[k], B[k]); rebuildTunes(); }
  } else if (url === '/api/strategy' && PRE.find(p => p.id === d.strat)) {
    if (W.strat !== d.strat) { W.strat = d.strat; bindW(W); rebuildTunes(); say('coach', `Strategie gewechselt auf ${W.name}. Offene Positionen laufen mit den neuen Regeln weiter.`); }
  } else if (url === '/api/sell') sell(W, String(d.mint), 1, 'Manuell');
  else if (url === '/api/default') { W.cfgs[W.strat] = { ...PRE.find(p => p.id === W.strat).cfg }; bindW(W); rebuildTunes(); }
  else if (url === '/api/tune') { const t = S.find(x => x.tune && x.id === d.id); if (t && t.k) { W.cfg[t.k] = t.v; say('coach', `Feintuning übernommen: ${t.name}. Das Labor startet neu.`); rebuildTunes(); } }
  else if (url === '/api/reset') {
    S = ACC[curAcc] = norm([freshW(W.strat, W.cfgs)]); S.forEach(x => { done[x.id] = new Set(); rej[x.id] = new Set(); });
    resetTeam(); say('coach', `${acctN()}-Wallet zurückgesetzt: ${g.start} ◎ Startguthaben, Strategie ${S[0].name}.`);
  } else if (url === '/api/acc' && MODE === 'off' && (d.acc === 'live' || d.acc === 'demo')) useAcc(d.acc);
  else return false;
  save(); return true;
}
function start(mode) {
  stop(); MODE = mode === 'demo' ? 'demo' : 'live';
  if (curAcc !== MODE) useAcc(MODE);
  say('coach', `Bot gestartet · Strategie ${S[0].name} · ${MODE === 'demo' ? 'Demo-Modus (Zufallsdaten)' : 'Live-Modus (echte Pump.fun-Daten)'}. Einsatz ${S[0].cfg.stake} ◎ je Trade, max. ${g.maxOpen} Positionen.`);
  if (MODE === 'demo') startDemo(); else connect();
}
function stop() {
  const was = MODE; MODE = 'off'; status = 'gestoppt';
  if (ws) { try { ws.terminate(); } catch (e) {} ws = null; }
  if (demoT) { clearInterval(demoT); demoT = null; for (const k in dm) delete dm[k]; }
  if (was !== 'off') say('coach', 'Bot gestoppt. Offene Positionen werden beim nächsten Start weiter bewacht.');
}
return { start, stop, snapshot, handle, flush, get mode() { return MODE; } };
}
if (typeof module !== 'undefined') module.exports = { createEngine };
