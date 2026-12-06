// MemeSniper Pro – Engine (läuft im Server UND im Browser)
// createEngine({ load, save, WS, log }) -> { start(mode), stop(), snapshot(), handle(url, data) }
function createEngine(opt) {
const log = opt.log || (() => {});
/* ---------- Einstellungen & Strategien ---------- */
const G0 = { start: 5, maxOpen: 3, delay: 1500, slip: 1, fee: 1.25, prio: 0.0005, dayLoss: 1, black: 'test,rug,scam', apiKey: '' };
// Profi-Filter (Recherche): Bundle-Anteil, Dev-Anteil, Top-1/Top-10-Holder, Ø Kaufgröße (Liquiditäts-Tempo), Mini-Käufe (Bot-Aktivität), Smart-Money
const B = { stake: 0.1, minAge: 20, maxAge: 300, win: 30, minBuyers: 20, minRatio: 1.5, minNet: 3, minMc: 45, maxMc: 150,
  maxTop: 8, maxTop10: 35, maxDevPct: 5, maxBundle: 15, minAvgBuy: 0.2, maxMicro: 30, minSmart: 0, maxDev: 2,
  sl: 15, trail: 20, ptp: 80, ptpPct: 50, trail2: 30, tp: 0, gradExit: 0, stall: 30, maxHold: 0 };
const PRE = [
  { id: 'mom', name: 'Momentum Pro', risk: 'Mittel', desc: 'Kauft junge Coins (20 s–5 Min.), wenn echtes Geld reinfließt: viele Käufer, mehr Käufe als Verkäufe, saubere Holder-Verteilung, keine Bundles oder Bots. Sichert früh die Hälfte.', cfg: { ...B } },
  { id: 'grad', name: 'Graduation-Play', risk: 'Niedrig', desc: 'Kauft nur Coins kurz vor der Graduierung (230–340 ◎ MC) mit starkem Zufluss und verkauft vor der Migration. Wenige, dafür ausgewählte Trades.', cfg: { ...B, minAge: 60, maxAge: 900, win: 60, minBuyers: 60, minRatio: 1.3, minNet: 5, minMc: 230, maxMc: 340, maxTop: 8, maxTop10: 40, maxBundle: 25, minAvgBuy: 0.25, sl: 12, trail: 12, ptp: 0, trail2: 20, gradExit: 97, stall: 45 } },
  { id: 'smart', name: 'Smart Money', risk: 'Mittel', desc: 'Kauft, wenn Wallets einsteigen, die schon mehrfach früh in Gewinnern waren. Der Scout lernt diese Wallets selbst – braucht anfangs Anlaufzeit.', cfg: { ...B, minAge: 5, maxAge: 240, win: 30, minBuyers: 8, minRatio: 1.2, minNet: 1, minMc: 30, maxMc: 200, maxTop: 10, maxTop10: 45, minAvgBuy: 0.1, maxMicro: 40, minSmart: 2, sl: 20, trail: 25, ptp: 100, trail2: 35, stall: 45 } },
  { id: 'early', name: 'Früh-Sniper', risk: 'Sehr hoch', desc: 'Kauft in den ersten Sekunden fast alles ohne Profi-Filter. Viele Trades, extrem hohe Ausfallrate – eher als Vergleich gedacht.', cfg: { ...B, minAge: 0, maxAge: 15, win: 15, minBuyers: 5, minRatio: 1, minNet: 0, minMc: 0, maxMc: 45, maxTop: 100, maxTop10: 100, maxDevPct: 100, maxBundle: 100, minAvgBuy: 0, maxMicro: 100, sl: 25, trail: 20, ptp: 100, stall: 30 } },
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
let SW = {}; // Smart-Money: Wallet -> { n: Coins, w: Treffer (×3 nach Einstieg) }
let TEAM0 = null; // gespeicherter Team-Stand (Chat, Zähler) für Neuladen
try { const st = opt.load(); if (st) { g = Object.assign({}, G0, st.g); if (st.ver === VER && st.acc) { ACC = st.acc; curAcc = st.cur === 'live' ? 'live' : 'demo'; SW = st.sw || {}; TEAM0 = st.team || null; } else { g.fee = G0.fee; g.slip = G0.slip; } } } catch (e) { /* neu */ }
const norm = a => {
  if (!Array.isArray(a)) a = [];
  let w = a.find(x => x.id === 'wallet'); if (!w) w = freshW(); else { bindW(w); w.open = w.open || {}; w.hist = w.hist || []; w.shadow = false; w.peakEq = w.peakEq ?? g.start; w.maxDD = w.maxDD || 0; }
  const sh = PRE.map(p => { const x = a.find(y => y.id === p.id) || fresh(p); x.cfg = Object.assign({}, p.cfg, x.cfg); x.name = p.name; x.shadow = true; x.open = x.open || {}; x.hist = x.hist || []; x.peakEq = x.peakEq ?? g.start; x.maxDD = x.maxDD || 0; return x; });
  return [w, ...sh];
};
ACC.live = norm(ACC.live); ACC.demo = norm(ACC.demo); S = ACC[curAcc];

const done = { wallet: new Set() }; S.forEach(s => done[s.id] = new Set());
const tok = {}; let seen = 0, status = 'gestoppt', dirty = true, MODE = 'off';

/* ---------- Team-Kommunikation (Agenten-Events) ---------- */
let evId = 0, epoch = 0; const EV = [], LAUNCH = [];
const AG = { rejected: 0, checked: 0, passed: 0, ok: 0, block: 0, orders: 0, saves: 0, moves: 0, tip: '', tipT: 0 };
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
  try { opt.save({ ver: VER, g, acc: ACC, cur: curAcc, sw: SW, team }); }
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
      onMsg({ txType: 'create', mint: m, name: n, symbol: n.slice(0, 6), marketCapSol: mc, solAmount: dv, initialBuy: dv / mc * 1e9, traderPublicKey: dev });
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
    sub(m); prune(now); for (const s of S) evalEntry(s, tk, now); return;
  }
  const tk = tok[m]; if (!tk) return;
  const buy = d.txType === 'buy', sv = +d.solAmount || 0, who = String(d.traderPublicKey || ''), amt = +d.tokenAmount || 0;
  tk.last = +d.marketCapSol; tk.peak = Math.max(tk.peak || 0, tk.last); tk.tr.push({ t: now, buy, sol: sv });
  if (buy) { tk.nb = (tk.nb || 0) + 1; tk.sb = (tk.sb || 0) + sv; if (sv < 0.01) tk.micro = (tk.micro || 0) + 1;
    if (now - tk.t0 < 2500) tk.bundle = (tk.bundle || 0) + amt; // Käufe in den ersten Sekunden ≈ Bundle/Sniper
    if (tk.eb && tk.eb.size < 80 && !tk.eb.has(who) && now - tk.t0 < 120000) tk.eb.set(who, tk.last); }
  while (tk.tr.length && tk.tr[0].t < now - 120000) tk.tr.shift();
  if (buy) { tk.buyers.add(who); tk.lastBuy = now; tk.hold.set(who, (tk.hold.get(who) || 0) + amt); if (tk.buyers.size === 12 && !tk.hot) { tk.hot = 1; say('scout', `${tk.sym} wird heiß: ${tk.buyers.size} Käufer nach ${Math.round((now - tk.t0) / 1000)} s, MC ${tk.last.toFixed(0)} ◎`, { m: tk.m }); } }
  else { tk.hold.set(who, Math.max(0, (tk.hold.get(who) || 0) - amt)); if (who && who === tk.dev && !tk.devSold) { tk.devSold = true; if (tk.hot || S[0].open[m]) say('scout', `Achtung: Dev von ${tk.sym} verkauft!`, { m }); } }
  for (const s of S) { if (s.open[m]) check(s, m); else evalEntry(s, tk, now); }
}
// Smart-Money lernen: Wer früh in Coins war, die danach ×3 gingen, bekommt einen Treffer
function learn(tk) {
  if (!tk || !tk.eb || tk.learned) return; tk.learned = 1;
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
    if (!held(m) && age > lim && (!alive || age > 3600000)) drop(m); }
}

/* ---------- Strategie-Logik ---------- */
const dayPnl = s => { const d = new Date().toDateString(); return s.hist.reduce((a, h) => new Date(h.t).toDateString() === d ? a + h.pnl : a, 0); };
function evalEntry(s, tk, now) {
  const c = s.cfg, m = tk.m; if (done[s.id].has(m) || s.open[m]) return;
  const age = (now - tk.t0) / 1000; if (age < c.minAge || age > c.maxAge) return;
  if (tk.last < c.minMc || tk.last > c.maxMc || tk.buyers.size < c.minBuyers) return;
  if (!tk.chk) { tk.chk = 1; AG.checked++; }
  const f = flow(tk, c.win, now), top = topPct(tk);
  let why = '';
  if (tk.devSold) why = 'Dev hat schon verkauft';
  else if (tk.dev0 > c.maxDev) why = `Dev kaufte beim Start ${tk.dev0.toFixed(2)} ◎ (max ${c.maxDev})`;
  else if (f.ratio < c.minRatio) why = `nur ${f.ratio.toFixed(1)}× mehr Käufe als Verkäufe (min ${c.minRatio})`;
  else if (f.net < c.minNet) why = `Netto-Zufluss nur ${f.net.toFixed(1)} ◎ (min ${c.minNet})`;
  else if (top > c.maxTop) why = `größter Holder hält ${top.toFixed(0)} % (max ${c.maxTop})`;
  const mt = metrics(tk);
  if (!why) {
    if (mt.bundle > c.maxBundle) why = `Bundle/Sniper kauften am Start ${mt.bundle.toFixed(0)} % (max ${c.maxBundle})`;
    else if (mt.devPct > c.maxDevPct) why = `Dev hält noch ${mt.devPct.toFixed(1)} % (max ${c.maxDevPct})`;
    else if (mt.top10 > c.maxTop10) why = `Top-10 halten ${mt.top10.toFixed(0)} % (max ${c.maxTop10})`;
    else if (mt.avgBuy < c.minAvgBuy) why = `Ø Kauf nur ${mt.avgBuy.toFixed(2)} ◎ – Geld kommt zu langsam (min ${c.minAvgBuy})`;
    else if (mt.micro > c.maxMicro) why = `${mt.micro.toFixed(0)} % Mini-Käufe – vermutlich Bots (max ${c.maxMicro})`;
    else if (mt.smart < c.minSmart) why = `nur ${mt.smart} Smart-Money-Wallets (min ${c.minSmart})`;
  }
  if (why) { if (!rej[s.id].has(m)) { rej[s.id].add(m); (s.shadow || AG.rejected++); say('analyst', `${tk.sym} abgelehnt: ${why}`, { sh: s.shadow, s: s.name, m }); } return; }
  const pass = `${tk.sym} passt: ${tk.buyers.size} Käufer, ${f.ratio.toFixed(1)}× Käufe, Netto +${f.net.toFixed(1)} ◎, Ø ${mt.avgBuy.toFixed(2)} ◎, Top-10 ${mt.top10.toFixed(0)} %, Bundle ${mt.bundle.toFixed(0)} %${mt.smart ? `, ${mt.smart} Smart-Money` : ''}, Kurve ${mt.prog.toFixed(0)} %`;
  const n = Object.keys(s.open).length; let rb = '';
  if (n >= g.maxOpen) rb = `alle ${g.maxOpen} Plätze belegt`;
  else if (s.bal < c.stake + g.prio) rb = 'zu wenig Guthaben';
  else if (g.dayLoss > 0 && dayPnl(s) <= -g.dayLoss) rb = `Tageslimit −${g.dayLoss} ◎ erreicht, Pause bis morgen`;
  if (rb) { if (!rej[s.id].has(m + 'r')) { rej[s.id].add(m + 'r'); (s.shadow || AG.block++); say('analyst', pass, { sh: s.shadow, s: s.name, m }); say('risk', `${tk.sym} blockiert: ${rb}`, { sh: s.shadow, s: s.name, m }); } return; }
  (s.shadow || AG.passed++); (s.shadow || AG.ok++);
  say('analyst', pass, { sh: s.shadow, s: s.name, m });
  say('risk', `Freigabe: ${c.stake} ◎ in ${tk.sym} (Platz ${n + 1}/${g.maxOpen}, heute ${solS(dayPnl(s))})`, { sh: s.shadow, s: s.name, m });
  done[s.id].add(m); s.bal -= c.stake + g.prio;
  const sig = tk.last;
  s.open[m] = { name: tk.name, sym: tk.sym, stake: c.stake, entry: null, mc0: null, peak: 0, last: tk.last, t: now, rem: 1, got: 0, part: false, busy: true };
  later(() => {
    const p = s.open[m]; if (!p) return; const mc = (tok[m] || {}).last || p.last;
    p.entry = mc * (1 + c.stake / vSol(mc)) * (1 + g.slip / 100); p.mc0 = mc; p.peak = mc; p.last = mc; p.t = Date.now(); p.busy = false; (s.shadow || AG.orders++);
    say('trader', `Kauf ${p.sym} ausgeführt @ MC ${mc.toFixed(0)} ◎ (${pctS((mc / sig - 1) * 100)} seit Signal, Preiswirkung ${(c.stake / vSol(mc) * 100).toFixed(1)} %)`, { sh: s.shadow, s: s.name, m });
    save(); check(s, m);
  });
}
function stopMc(c, p) { const b = p.part ? p.mc0 : p.mc0 * (1 - c.sl / 100), tr = p.part ? c.trail2 : c.trail; return tr > 0 ? Math.max(b, p.peak * (1 - tr / 100)) : b; }
const gain = (p, mc) => (F() * F() * mc * (1 - g.slip / 100) / p.entry - 1) * 100;
function check(s, m) {
  const p = s.open[m]; if (!p || p.busy || p.entry == null) return;
  const tk = tok[m], c = s.cfg, mc = tk ? tk.last : p.last;
  p.last = mc; p.peak = Math.max(p.peak, mc); const gn = gain(p, mc), age = (Date.now() - p.t) / 1000;
  if (tk && tk.devSold) { (s.shadow || AG.saves++); say('guard', `Alarm: Dev von ${p.sym} hat verkauft – Notausstieg!`, { sh: s.shadow, s: s.name, m }); return sell(s, m, 1, 'Dev verkauft'); }
  if (!p.part && c.ptp > 0 && gn >= c.ptp) { say('guard', `${p.sym} steht bei ${pctS(gn)}: verkaufe ${c.ptpPct} %, Einsatz wird gesichert`, { sh: s.shadow, s: s.name, m }); return sell(s, m, Math.min(1, c.ptpPct / 100), 'Teilverkauf'); }
  if (c.tp > 0 && gn >= c.tp) return sell(s, m, 1, 'Take Profit');
  if (c.gradExit > 0 && prog(mc) >= c.gradExit) { say('guard', `${p.sym} ist bei ${prog(mc).toFixed(0)} % der Bonding Curve – verkaufe vor der Graduierung`, { sh: s.shadow, s: s.name, m }); return sell(s, m, 1, 'Vor Graduierung'); }
  const sm = stopMc(c, p), sp = (sm / p.mc0 - 1) * 100;
  if (p.lsp == null) p.lsp = sp; else if (sp >= p.lsp + 10) { p.lsp = sp; (s.shadow || AG.moves++); say('guard', `Stop für ${p.sym} nachgezogen auf ${pctS(sp)} (Hoch ${pctS((p.peak / p.mc0 - 1) * 100)})`, { sh: s.shadow, s: s.name, m }); }
  if (mc <= sm) return sell(s, m, 1, sm > p.mc0 ? 'Trailing Stop (über Einstieg)' : p.part ? 'Break-even Stop' : sm > p.mc0 * (1 - c.sl / 100) ? 'Trailing Stop' : 'Stop Loss');
  if (c.stall > 0 && tk && (Date.now() - tk.lastBuy) / 1000 >= c.stall) { say('guard', `${p.sym}: seit ${c.stall} s kein Käufer – Momentum weg, raus`, { sh: s.shadow, s: s.name, m }); return sell(s, m, 1, 'Kein Momentum'); }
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
const TIP = { 'Vor Graduierung': 'Tipp: Verkauf vor der Graduierung war richtig – danach ist der Kurs oft wild.', 'Dev verkauft': 'Tipp: Min. Alter erhöhen oder Max. Holder-Anteil senken – Rugs kommen meist früh.', 'Stop Loss': 'Tipp: Einstiege kommen zu spät im Pump – Min. Netto-Zufluss oder Käufe÷Verkäufe erhöhen.', 'Kein Momentum': 'Tipp: Min. Käufer erhöhen oder Momentum-Fenster verkürzen.', 'Trailing Stop': 'Tipp: Trailing-Abstand etwas größer wählen, Meme-Coins schwanken stark.' };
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
        [['coins', `${Object.keys(tok).length} Coins im Blick`], ['rocket', `${lpm} Launches/Min.`], ['fire', `${Object.keys(SW).filter(isSmart).length} Smart-Money-Wallets`]],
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
    shadows: S.slice(1).map(s => ({ id: s.id, name: s.name, stats: stats(s), maxDD: s.maxDD, open: Object.keys(s.open).length })),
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
    if (d.cfg) for (const k in B) if (k in d.cfg) W.cfg[k] = num(d.cfg[k], B[k]);
  } else if (url === '/api/strategy' && PRE.find(p => p.id === d.strat)) {
    if (W.strat !== d.strat) { W.strat = d.strat; bindW(W); say('coach', `Strategie gewechselt auf ${W.name}. Offene Positionen laufen mit den neuen Regeln weiter.`); }
  } else if (url === '/api/sell') sell(W, String(d.mint), 1, 'Manuell');
  else if (url === '/api/default') { W.cfgs[W.strat] = { ...PRE.find(p => p.id === W.strat).cfg }; bindW(W); }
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
