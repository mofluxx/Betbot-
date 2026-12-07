// AktienBot – Engine (Paper-Trading für US-Aktien & ETFs)
// createEngine({ load, save, WS, log }) -> { start(mode), stop(), snapshot(), handle(url, data), flush() }
function createEngine(opt) {
const log = opt.log || (() => {});

/* ---------- Einstellungen & Strategien ---------- */
const G0 = { start: 10000, maxOpen: 4, riskPct: 1, maxPosPct: 25, dayLoss: 200, streakN: 3, streakPause: 60, slip: 0.02, demoSpeed: 1,
  watch: 'SPY,QQQ,AAPL,MSFT,NVDA,AMZN,META,TSLA,AMD,GOOGL', keyId: '', secret: '' };
// Profi-Regeln (Recherche): Stocks in Play (rel. Volumen), Markt zuerst (SPY über VWAP), relative Stärke ggü. SPY,
// keine Mittagspause-Trades, Teilverkauf bei +1R mit Stop auf Einstand, Tageslimit ~2R, Pause nach 3 Verlusten
const B = { orbMin: 5, orbMaxMin: 60, volMult: 1.5, belowBars: 5, emaFast: 9, emaSlow: 21, emaTrend: 50, rsiLen: 14, rsiBuy: 30, rsiExit: 55, vwapSd: 2,
  rvolMin: 0, rvolMax: 0, mktFilter: 1, rsMin: 0, noLunch: 1, atrMult: 1.5, rr: 2, trailAtr: 0, scaleR: 1, scalePct: 50, startMin: 5, endMin: 30, maxTradesSym: 2, minPrice: 5 };
const PRE = [
  { id: 'orb', name: 'Opening-Range-Breakout', risk: 'Mittel', keys: ['orbMin', 'orbMaxMin', 'rvolMin', 'mktFilter', 'rsMin', 'rr', 'scaleR', 'scalePct', 'trailAtr', 'maxTradesSym', 'minPrice'],
    desc: 'Nach der Studie von Zarattini/Barbon/Aziz: 5-Min.-Opening-Range, nur „Stocks in Play“ (hohes relatives Volumen) mit grüner erster Kerze. Kauf beim Ausbruch, Stop unter der Spanne, Halten bis Stop oder Börsenschluss.',
    cfg: { ...B, orbMin: 5, orbMaxMin: 90, rvolMin: 2, volMult: 1, mktFilter: 1, rr: 0, scaleR: 0, trailAtr: 0, noLunch: 0 } },
  { id: 'trend', name: 'Trendfolge', risk: 'Mittel', keys: ['emaFast', 'emaSlow', 'rvolMin', 'mktFilter', 'rsMin', 'noLunch', 'atrMult', 'scaleR', 'scalePct', 'trailAtr', 'rr', 'startMin', 'endMin', 'maxTradesSym', 'minPrice'],
    desc: 'Nur „Stocks in Play“ (rel. Volumen ≥ 2×) und mind. 0,5 % stärker als SPY: EMA 9 kreuzt EMA 21 (5-Min.) nach oben, Kurs über VWAP, Markt (SPY) stark und Aktie stärker als SPY. Hälfte bei +1R verkaufen, Rest mit weitem Trailing Stop (3 ATR) laufen lassen.',
    cfg: { ...B, atrMult: 2, trailAtr: 3, rr: 0, startMin: 15, rsMin: 0.5, rvolMin: 2 } },
  { id: 'reclaim', name: 'VWAP-Reclaim', risk: 'Mittel', keys: ['belowBars', 'volMult', 'rvolMin', 'mktFilter', 'rsMin', 'noLunch', 'scaleR', 'scalePct', 'trailAtr', 'rr', 'startMin', 'endMin', 'maxTradesSym', 'minPrice'],
    desc: 'Nur „Stocks in Play“: Aktie lag eine Weile unter dem VWAP und erobert ihn mit hohem Volumen zurück – ein Zeichen, dass große Käufer einsteigen. Stop knapp unter dem VWAP, Gewinne laufen lassen mit Trailing Stop (3 ATR).',
    cfg: { ...B, belowBars: 5, volMult: 1.5, trailAtr: 3, scaleR: 0, rr: 0, startMin: 15, rsMin: 0.2, rvolMin: 1.5 } },
  { id: 'vwap', name: 'VWAP-Reversion', risk: 'Niedrig', keys: ['vwapSd', 'rsiLen', 'rsiBuy', 'rvolMax', 'atrMult', 'noLunch', 'startMin', 'endMin', 'maxTradesSym', 'minPrice'],
    desc: 'Kauft übertriebene Rücksetzer bei ruhigen Aktien: Kurs 3 Standardabweichungen unter dem VWAP und RSI unter 25. Nicht an Trend-/News-Tagen (rel. Volumen über 1,3×), max. 1 Trade pro Aktie und Tag. Verkauf zurück am VWAP.',
    cfg: { ...B, vwapSd: 3, rsiBuy: 25, rvolMax: 1.3, maxTradesSym: 1, atrMult: 4, startMin: 20, mktFilter: 0, noLunch: 0, scaleR: 0 } },
  { id: 'pull', name: 'RSI-Pullback', risk: 'Mittel', keys: ['emaTrend', 'rsiLen', 'rsiBuy', 'rsiExit', 'rvolMin', 'mktFilter', 'rsMin', 'noLunch', 'atrMult', 'scaleR', 'scalePct', 'startMin', 'endMin', 'maxTradesSym', 'minPrice'],
    desc: 'Kurzer Rücksetzer im Aufwärtstrend (Connors-Stil): „Stock in Play“, Kurs über dem EMA 50 (5-Min.), schneller RSI(3) fällt unter 15, Markt stark. Verkauf, wenn der RSI über 70 steigt, Teilverkauf bei +1R.',
    cfg: { ...B, rsiLen: 3, rsiBuy: 15, rsiExit: 70, rvolMin: 1.5, atrMult: 1.5, startMin: 30, rsMin: 0.2 } },
];
const VER = 1;
const NAMES = { SPY: 'S&P 500 ETF', QQQ: 'Nasdaq-100 ETF', AAPL: 'Apple', MSFT: 'Microsoft', NVDA: 'Nvidia', AMZN: 'Amazon', META: 'Meta', TSLA: 'Tesla', AMD: 'AMD', GOOGL: 'Alphabet', NFLX: 'Netflix', IWM: 'Russell 2000 ETF', DIA: 'Dow Jones ETF' };
const DEMO0 = { SPY: 600, QQQ: 520, AAPL: 230, MSFT: 450, NVDA: 140, AMZN: 210, META: 600, TSLA: 350, AMD: 150, GOOGL: 180 };

/* ---------- Konten ---------- */
let g = { ...G0 }, S, ACC = { live: null, demo: null }, curAcc = 'demo', TEAM0 = null;
const fresh = p => ({ id: p.id, name: p.name, cfg: { ...p.cfg }, cash: g.start, pos: {}, hist: [], tc: {}, peakEq: g.start, maxDD: 0, shadow: true });
const CFGV = 2; // Profi-Update: alte Strategie-Einstellungen werden einmalig auf die neuen Standards gesetzt
function bindW(w) { if (w.cfgv !== CFGV) { w.cfgs = {}; w.cfgv = CFGV; } if (!PRE.find(p => p.id === w.strat)) w.strat = 'orb'; w.cfgs = w.cfgs || {}; PRE.forEach(p => { w.cfgs[p.id] = Object.assign({}, p.cfg, w.cfgs[p.id]); }); w.cfg = w.cfgs[w.strat]; w.name = PRE.find(p => p.id === w.strat).name; }
const freshW = (strat, cfgs) => { const w = { id: 'wallet', shadow: false, days: {}, strat: strat || 'orb', cfgs: cfgs ? JSON.parse(JSON.stringify(cfgs)) : null, cash: g.start, pos: {}, hist: [], tc: {}, peakEq: g.start, maxDD: 0 }; bindW(w); return w; };
// Tages-Bilanz fürs Kalender (nur Hauptkonto, bleibt auch wenn der Verlauf gekürzt wird)
function addDay(w, day, pnl) {
  if (!day) return; const d = w.days[day] || (w.days[day] = { p: 0, n: 0, w: 0 }); d.p += pnl; d.n++; if (pnl > 0) d.w++;
  const k = Object.keys(w.days); if (k.length > 400) delete w.days[k[0]];
}
const norm = a => {
  if (!Array.isArray(a)) a = [];
  let w = a.find(x => x.id === 'wallet'); if (!w) w = freshW(); else { bindW(w); w.pos = w.pos || {}; w.hist = w.hist || []; w.tc = w.tc || {}; w.shadow = false; }
  if (!w.days) { w.days = {}; for (const h of w.hist.slice().reverse()) addDay(w, h.day, h.pnl); }
  const sh = PRE.map(p => { const x = a.find(y => y.id === p.id) || fresh(p); x.cfg = Object.assign({}, p.cfg, x.cfgv === CFGV ? x.cfg : {}); x.cfgv = CFGV; x.name = p.name; x.shadow = true; x.pos = x.pos || {}; x.hist = x.hist || []; x.tc = x.tc || {}; return x; });
  return [w, ...sh];
};
try { const st = opt.load(); if (st && st.ver === VER) { g = Object.assign({}, G0, st.g); ACC = st.acc || ACC; curAcc = st.cur === 'live' ? 'live' : 'demo'; TEAM0 = st.team || null; } } catch (e) {}
ACC.live = norm(ACC.live); ACC.demo = norm(ACC.demo); S = ACC[curAcc];

/* ---------- Team-Kommunikation ---------- */
let evId = 0, epoch = 0, dirty = true, MODE = 'off', status = 'gestoppt', noData = '';
const EV = [], ACTM = { scout: {}, analyst: {}, risk: {}, trader: {}, guard: {}, coach: {} };
const AG = { signals: 0, rejected: 0, ok: 0, block: 0, orders: 0, stops: 0, eod: 0, moves: 0, tip: '', tipT: 0 };
const usd = v => (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usdS = v => (v >= 0 ? '+' : '−') + '$' + Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pctS = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + ' %';
function say(a, text, o = {}) {
  if (o.sh) return;
  const t = Date.now(); EV.push({ id: ++evId, t, a, text, ...o }); if (EV.length > 400) EV.shift(); dirty = true;
  const mn = Math.floor(t / 60000), h = ACTM[a]; if (h) { h[mn] = (h[mn] || 0) + 1; for (const k in h) if (k < mn - 40) delete h[k]; }
}
const save = () => { dirty = true; };
function flush() {
  dirty = false;
  const team = { ev: EV.slice(-200), ag: AG, actm: ACTM, evId };
  try { opt.save({ ver: VER, g, acc: ACC, cur: curAcc, team }); }
  catch (e) { for (const a of Object.values(ACC)) for (const x of a) x.hist = x.hist.slice(0, 200); try { opt.save({ ver: VER, g, acc: ACC, cur: curAcc, team: { ...team, ev: EV.slice(-50) } }); } catch (e2) {} }
}
setInterval(() => { if (dirty) flush(); }, 3000);
if (TEAM0) { try { (TEAM0.ev || []).forEach(e => EV.push(e)); evId = TEAM0.evId || 0; for (const k in AG) if (TEAM0.ag && k in TEAM0.ag) AG[k] = TEAM0.ag[k]; for (const a in ACTM) if (TEAM0.actm && TEAM0.actm[a]) ACTM[a] = TEAM0.actm[a]; } catch (e) {} }
function resetTeam() { for (const k in AG) AG[k] = typeof AG[k] === 'string' ? '' : 0; EV.length = 0; epoch++; for (const a in ACTM) ACTM[a] = {}; }
function useAcc(a, keep) { if (!keep) resetTeam(); curAcc = a; S = ACC[a]; for (const k in SY) delete SY[k]; save(); }

/* ---------- Markt & Indikatoren ---------- */
const SY = {}; // Symbol -> Intraday-Daten
let clock = { open: false, min: -1, day: '', label: 'Börse geschlossen' };
const watchList = () => String(g.watch).toUpperCase().split(/[\s,;]+/).filter(x => /^[A-Z.]{1,6}$/.test(x)).slice(0, 30);
function sym(sm) { return SY[sm] || (SY[sm] = { sm, b1: [], b5: [], cur5: null, pv: 0, vv: 0, sq: 0, vwap: 0, sd: 0, orH: 0, orL: Infinity, last: 0, prev: 0, open: 0, day: '', fv: [], fvHist: [] }); }
function ema(a, n) { if (a.length < n) return null; const k = 2 / (n + 1); let e = a.slice(0, n).reduce((x, y) => x + y, 0) / n; for (let i = n; i < a.length; i++) e = a[i] * k + e * (1 - k); return e; }
function emaPrev(a, n) { return a.length > n ? ema(a.slice(0, -1), n) : null; }
function rsi(a, n) { if (a.length <= n) return null; let gn = 0, ls = 0; for (let i = 1; i <= n; i++) { const d = a[i] - a[i - 1]; if (d > 0) gn += d; else ls -= d; } gn /= n; ls /= n; for (let i = n + 1; i < a.length; i++) { const d = a[i] - a[i - 1]; gn = (gn * (n - 1) + Math.max(d, 0)) / n; ls = (ls * (n - 1) + Math.max(-d, 0)) / n; } return ls === 0 ? 100 : 100 - 100 / (1 + gn / ls); }
function atr(bars, n = 14) { if (bars.length < 2) return null; const tr = []; for (let i = 1; i < bars.length; i++) { const b = bars[i], p = bars[i - 1].c; tr.push(Math.max(b.h - b.l, Math.abs(b.h - p), Math.abs(b.l - p))); } const k = tr.slice(-n); return k.reduce((x, y) => x + y, 0) / k.length; }
function newDay(s, day) { if (s.day === day) return; if (s.fv && s.fv.length >= 5) { s.fvHist.push(s.fv); if (s.fvHist.length > 14) s.fvHist.shift(); } s.fv = []; s.orO = 0; s.orC = 0; s.prev = s.b1.length ? s.b1[s.b1.length - 1].c : s.prev; s.day = day; s.b1 = []; s.cur5 = null; s.pv = s.vv = s.sq = 0; s.vwap = 0; s.sd = 0; s.orH = 0; s.orL = Infinity; s.open = 0; s.orDone = false; }
// Neue fertige 1-Min.-Kerze; min = Minuten seit 9:30 New York
let lastDay = '';
function onBar(sm, b, min, day) {
  if (day !== lastDay) { lastDay = day; for (const acc of Object.values(ACC)) for (const x of acc) x.tc = {}; }
  const s = sym(sm); newDay(s, day);
  if (!s.open) s.open = b.o;
  s.b1.push(b); if (s.b1.length > 400) s.b1.shift();
  const tp = (b.h + b.l + b.c) / 3; s.pv += tp * b.v; s.vv += b.v; s.sq += tp * tp * b.v;
  s.vwap = s.vv ? s.pv / s.vv : b.c; s.sd = s.vv ? Math.sqrt(Math.max(0, s.sq / s.vv - s.vwap * s.vwap)) : 0; s.last = b.c;
  // Opening Range (Standard 15 Min.)
  const orb = Math.max(...S.map(a => a.cfg.orbMin || 15));
  if (min < orb) { s.orH = Math.max(s.orH, b.h); s.orL = Math.min(s.orL, b.l); if (!s.orO) s.orO = b.o; s.orC = b.c; }
  if (min < 30) s.fv[min] = b.v;
  // 5-Min.-Kerzen
  const bk = Math.floor(min / 5);
  if (!s.cur5 || s.cur5.bk !== bk) { if (s.cur5) { s.b5.push(s.cur5); if (s.b5.length > 400) s.b5.shift(); } s.cur5 = { bk, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }; }
  else { s.cur5.h = Math.max(s.cur5.h, b.h); s.cur5.l = Math.min(s.cur5.l, b.l); s.cur5.c = b.c; s.cur5.v += b.v; }
  if (min % 5 === 4 && s.cur5) { s.b5.push(s.cur5); if (s.b5.length > 400) s.b5.shift(); s.cur5 = null; s.new5 = true; } else s.new5 = false;
  for (const a of S) { if (a.pos[sm]) manage(a, sm, min, true); else evalEntry(a, sm, min); }
}
function onTrade(sm, p) { const s = SY[sm]; if (!s || !p) return; s.last = p; for (const a of S) if (a.pos[sm]) manage(a, sm, clock.min, false); }

/* ---------- Strategien ---------- */
// Relatives Volumen: Volumen der ersten n Minuten heute ÷ Durchschnitt der Vortage (Stocks in Play)
function rvol(s, n) { const k = Math.min(n, s.fv.length); if (k < 1 || s.fvHist.length < 3) return null; const sum = a => a.slice(0, k).reduce((x, y) => x + (y || 0), 0), avg = s.fvHist.reduce((x, h) => x + sum(h), 0) / s.fvHist.length; return avg > 0 ? sum(s.fv) / avg : null; }
const chgOf = s => s && s.last ? (s.last / (s.open || s.prev || s.last) - 1) * 100 : 0;
const eqOf = a => a.cash + Object.entries(a.pos).reduce((x, [sm, p]) => x + p.qty * ((SY[sm] && SY[sm].last) || p.last || p.entry), 0);
// Börsenzeit in Minuten (Demo: Demo-Minuten, damit Pausen zum Demo-Tempo passen; nur Handelsminuten zählen)
const mkMin = () => MODE === 'demo' && demo ? demo.day * 390 + Math.min(389, Math.max(0, demo.min)) : Math.floor(Date.now() / 60000);
const dayKey = () => clock.day || new Date().toDateString();
const dayPnl = a => a.hist.reduce((x, h) => h.day === dayKey() ? x + h.pnl : x, 0);
function evalEntry(a, sm, min) {
  const c = a.cfg, s = SY[sm], b = s.b1[s.b1.length - 1]; if (!b) return;
  if (min > 390 - c.endMin || b.c < c.minPrice || (a.tc[sm] || 0) >= c.maxTradesSym) return;
  const st = a.shadow ? null : a; let sig = null, why = '';
  if (a.cfg === undefined) return;
  const strat = a.shadow ? a.id : a.strat;
  const closes5 = s.b5.map(x => x.c), closes1 = s.b1.map(x => x.c);
  if (c.noLunch && min >= 120 && min < 270) return; // 11:30–14:00 New York: Mittagsflaute
  if (strat === 'orb') {
    if (min < c.orbMin || min > c.orbMaxMin || !isFinite(s.orL) || s.orH <= 0 || !(s.orC > s.orO)) return;
    if (b.c > s.orH && s.b1[s.b1.length - 2] && s.b1[s.b1.length - 2].c <= s.orH) {
      const av = s.b1.slice(-21, -1).reduce((x, y) => x + y.v, 0) / Math.max(1, Math.min(20, s.b1.length - 1));
      if (b.v < c.volMult * av) why = `Ausbruch über ${usd(s.orH)}, aber Volumen nur ${(b.v / Math.max(1, av)).toFixed(1)}× (min ${c.volMult}×)`;
      else { const stop = s.orL, risk = b.c - stop; sig = { stop, target: c.rr > 0 ? b.c + c.rr * risk : 0, txt: `Ausbruch über die Opening Range ${usd(s.orL)}–${usd(s.orH)} mit ${(b.v / Math.max(1, av)).toFixed(1)}× Volumen` }; }
    }
  } else if (strat === 'reclaim') {
    if (min < c.startMin || s.b1.length < c.belowBars + 2) return;
    const pr = s.b1.slice(-1 - c.belowBars, -1);
    if (pr.every(x => x.c < s.vwap) && b.c > s.vwap) {
      const av = s.b1.slice(-21, -1).reduce((x, y) => x + y.v, 0) / Math.max(1, Math.min(20, s.b1.length - 1));
      if (b.v < c.volMult * av) why = `VWAP zurückerobert, aber Volumen nur ${(b.v / Math.max(1, av)).toFixed(1)}× (min ${c.volMult}×)`;
      else { const stop = Math.min(b.l, s.vwap * 0.9985); sig = { stop, target: c.rr > 0 ? b.c + c.rr * (b.c - stop) : 0, atr: atr(s.b1) || b.c * 0.002, txt: `VWAP ${usd(s.vwap)} nach ${c.belowBars} Min. darunter mit ${(b.v / Math.max(1, av)).toFixed(1)}× Volumen zurückerobert` }; }
    }
  } else if (strat === 'trend') {
    if (min < c.startMin || !s.new5 || closes5.length < c.emaSlow + 2) return;
    const f = ema(closes5, c.emaFast), sl = ema(closes5, c.emaSlow), fp = emaPrev(closes5, c.emaFast), sp = emaPrev(closes5, c.emaSlow);
    if (fp != null && sp != null && fp <= sp && f > sl) {
      if (b.c < s.vwap) why = `EMA-Kreuzung, aber Kurs unter VWAP ${usd(s.vwap)}`;
      else { const at = atr(s.b5) || b.c * 0.003, stop = b.c - c.atrMult * at; sig = { stop, target: c.rr > 0 ? b.c + c.rr * (b.c - stop) : 0, atr: at, txt: `EMA ${c.emaFast} kreuzt EMA ${c.emaSlow} nach oben, Kurs über VWAP` }; }
    }
  } else if (strat === 'vwap') {
    if (min < c.startMin || s.sd <= 0) return;
    const lo = s.vwap - c.vwapSd * s.sd;
    if (b.c < lo) { const r = rsi(closes1, c.rsiLen); if (r == null) return;
      if (r >= c.rsiBuy) { if (!s['vw' + a.id + s.day + Math.floor(min / 15)]) { s['vw' + a.id + s.day + Math.floor(min / 15)] = 1; why = `${(-(b.c - s.vwap) / s.sd).toFixed(1)} σ unter VWAP, aber RSI ${r.toFixed(0)} (max ${c.rsiBuy})`; } }
      else { const at = atr(s.b1) || b.c * 0.002, stop = b.c - c.atrMult * at; sig = { stop, target: 0, toVwap: true, txt: `${((s.vwap - b.c) / s.sd).toFixed(1)} σ unter VWAP ${usd(s.vwap)}, RSI ${r.toFixed(0)}` }; } }
  } else if (strat === 'pull') {
    if (min < c.startMin || !s.new5 || closes5.length < c.emaTrend + 2) return;
    const et = ema(closes5, c.emaTrend), r = rsi(closes5, c.rsiLen); if (et == null || r == null) return;
    if (r < c.rsiBuy) {
      if (b.c < et) why = `RSI ${r.toFixed(0)} überverkauft, aber kein Aufwärtstrend (Kurs unter EMA ${c.emaTrend})`;
      else { const at = atr(s.b5) || b.c * 0.003, stop = b.c - c.atrMult * at; sig = { stop, target: 0, rsiExit: true, atr: at, txt: `Rücksetzer im Aufwärtstrend: RSI ${r.toFixed(0)}, Kurs über EMA ${c.emaTrend}` }; }
    }
  }
  // Profi-Filter nur prüfen, wenn ein Signal da ist
  if (sig && !why) {
    const spy = SY.SPY;
    if (c.mktFilter && sm !== 'SPY' && spy && spy.vwap && spy.last < spy.vwap) why = `Markt schwach – SPY unter seinem VWAP (Regel: Markt zuerst)`;
    else if (c.rsMin > 0 && sm !== 'SPY' && spy && spy.last && chgOf(s) - chgOf(spy) < c.rsMin) why = `relative Stärke nur ${(chgOf(s) - chgOf(spy)).toFixed(2)} % ggü. SPY (min ${c.rsMin} %)`;
    else if (c.rvolMax > 0 && (() => { const rv = rvol(s, 30); return rv != null && rv > c.rvolMax; })()) why = `zu viel Bewegung für Mean-Reversion – rel. Volumen ${rvol(s, 30).toFixed(1)}× (max ${c.rvolMax}×, Trendtag)`;
    else if (c.rvolMin > 0) { const rv = rvol(s, c.orbMin); if (rv != null && rv < c.rvolMin) why = `kein „Stock in Play“ – relatives Volumen ${rv.toFixed(1)}× (min ${c.rvolMin}×)`; else if (rv != null) sig.txt += `, rel. Volumen ${rv.toFixed(1)}×`; }
    if (why) sig = null;
  }
  if (why) { const rk = a.id + sm; if (!(s.rejT = s.rejT || {})[rk] || min - s.rejT[rk] >= 15 || min < s.rejT[rk]) { s.rejT[rk] = min; (a.shadow || AG.rejected++); say('analyst', `${sm} abgelehnt: ${why}`, { sh: a.shadow, s: a.name, m: sm }); } return; }
  if (!sig) return;
  (a.shadow || AG.signals++);
  // Risiko-Manager: Positionsgröße nach Risiko
  const eq = eqOf(a), entry = b.c * (1 + g.slip / 100), perSh = entry - sig.stop;
  let rb = '';
  if (perSh <= 0) rb = 'Stop liegt über dem Einstieg';
  else if (Object.keys(a.pos).length >= g.maxOpen) rb = `alle ${g.maxOpen} Plätze belegt`;
  else if (g.dayLoss > 0 && dayPnl(a) <= -g.dayLoss) rb = `Tagesverlust-Limit ${usd(g.dayLoss)} erreicht`;
  else if (a.pauseMk && mkMin() < a.pauseMk) rb = `Verlustserien-Bremse aktiv (noch ${a.pauseMk - mkMin()} Börsen-Min.)`;
  let qty = rb ? 0 : Math.floor(eq * g.riskPct / 100 / perSh);
  qty = Math.min(qty, Math.floor(eq * g.maxPosPct / 100 / entry), Math.floor(a.cash / entry));
  if (!rb && qty < 1) rb = 'Position wäre kleiner als 1 Aktie';
  say('analyst', `${sm}: ${sig.txt}`, { sh: a.shadow, s: a.name, m: sm });
  if (rb) { (a.shadow || AG.block++); say('risk', `${sm} blockiert: ${rb}`, { sh: a.shadow, s: a.name, m: sm }); return; }
  (a.shadow || AG.ok++); (a.shadow || AG.orders++);
  const riskUsd = qty * perSh;
  say('risk', `Freigabe ${sm}: ${qty} Stück (${usd(qty * entry)}), Risiko ${usd(riskUsd)} = ${(riskUsd / eq * 100).toFixed(2)} % vom Konto`, { sh: a.shadow, s: a.name, m: sm });
  a.cash -= qty * entry; a.tc[sm] = (a.tc[sm] || 0) + 1;
  a.pos[sm] = { qty, qty0: qty, got: 0, entry, stop: sig.stop, stop0: sig.stop, target: sig.target, toVwap: !!sig.toVwap, rsiExit: !!sig.rsiExit, atr: sig.atr || atr(s.b1) || entry * 0.003, high: b.c, last: b.c, t: Date.now(), min, day: dayKey() };
  say('trader', `Kauf ${qty}× ${sm} zu ${usd(entry)} (Stop ${usd(sig.stop)}${sig.target ? `, Ziel ${usd(sig.target)}` : sig.toVwap ? ', Ziel VWAP' : ''})`, { sh: a.shadow, s: a.name, m: sm });
  save();
}
function manage(a, sm, min, barClose) {
  const p = a.pos[sm], s = SY[sm]; if (!p || !s) return; const c = a.cfg, px = s.last; p.last = px;
  if (px > p.high) p.high = px;
  if (c.trailAtr > 0) { const ns = p.high - c.trailAtr * p.atr; if (ns > p.stop + p.atr * 0.5) { p.stop = ns; (a.shadow || AG.moves++); say('guard', `Trailing Stop ${sm} nachgezogen auf ${usd(ns)}`, { sh: a.shadow, s: a.name, m: sm }); } }
  if (c.scaleR > 0 && !p.scaled && p.stop0 < p.entry && px >= p.entry + c.scaleR * (p.entry - p.stop0)) {
    const q = Math.floor(p.qty * c.scalePct / 100);
    if (q >= 1 && q < p.qty) { const fx = px * (1 - g.slip / 100); a.cash += fx * q; p.got = (p.got || 0) + fx * q; p.qty -= q; p.scaled = true; p.stop = Math.max(p.stop, p.entry); (a.shadow || AG.orders++);
      say('guard', `${sm} bei +${c.scaleR}R: ${q} Stück verkauft (${usdS((fx - p.entry) * q)}), Stop auf Einstand ${usd(p.entry)} – der Rest läuft risikofrei`, { sh: a.shadow, s: a.name, m: sm }); save(); }
    else p.scaled = true;
  }
  let why = '';
  if (px <= p.stop) why = p.stop > p.entry ? 'Trailing Stop (Gewinn)' : p.scaled && p.stop >= p.entry ? 'Einstand-Stop' : p.stop > p.stop0 ? 'Trailing Stop' : 'Stop Loss';
  else if (p.target && px >= p.target) why = 'Kursziel erreicht';
  else if (p.toVwap && px >= s.vwap) why = 'Zurück am VWAP';
  else if (barClose && p.rsiExit && s.new5) { const r = rsi(s.b5.map(x => x.c), c.rsiLen); if (r != null && r > c.rsiExit) why = `RSI ${r.toFixed(0)} über ${c.rsiExit}`; }
  if (!why && min >= 385) { why = 'Börsenschluss'; (a.shadow || AG.eod++); }
  if (!why && p.day !== dayKey()) why = 'Neuer Handelstag';
  if (why) close(a, sm, why);
}
function close(a, sm, why) {
  const p = a.pos[sm]; if (!p) return; const s = SY[sm], px = ((s && s.last) || p.last) * (1 - g.slip / 100);
  const q0 = p.qty0 || p.qty, tot = (p.got || 0) + px * p.qty, pnl = tot - q0 * p.entry; a.cash += px * p.qty; delete a.pos[sm];
  a.hist.unshift({ sym: sm, qty: q0, entry: p.entry, exit: tot / q0, pnl, pct: (tot / q0 / p.entry - 1) * 100, why: (p.scaled && p.got ? 'Teilverkauf + ' : '') + why, hold: p.day === dayKey() && clock.min >= p.min ? clock.min - p.min : Math.round((Date.now() - p.t) / 60000), t: Date.now(), day: p.day || dayKey() });
  a.hist = a.hist.slice(0, 600);
  if (!a.shadow) addDay(a, p.day || dayKey(), pnl);
  const eq = eqOf(a); a.peakEq = Math.max(a.peakEq, eq); a.maxDD = Math.max(a.maxDD, a.peakEq - eq);
  a.streak = pnl < 0 ? (a.streak || 0) + 1 : 0;
  if (/Stop/.test(why)) (a.shadow || AG.stops++);
  (a.shadow || AG.orders++);
  if (/Stop Loss/.test(why)) say('guard', `${sm} hat den Stop bei ${usd(p.stop)} erreicht – raus`, { sh: a.shadow, s: a.name, m: sm });
  say('trader', `Verkauf ${p.qty}× ${sm} zu ${usd(px)}: gesamt ${usdS(pnl)} (${pctS((tot / q0 / p.entry - 1) * 100)}) · ${why}`, { sh: a.shadow, s: a.name, m: sm, pnl });
  if (g.streakN > 0 && a.streak >= g.streakN) { a.pauseMk = mkMin() + g.streakPause; a.pauseUntil = 0; a.streak = 0; say('risk', `${g.streakN} Verluste in Folge – ${g.streakPause} Min. Pause.`, { sh: a.shadow, s: a.name }); }
  save();
}

/* ---------- Börsenzeit ---------- */
function nyNow() {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' });
  const o = {}; for (const p of f.formatToParts(new Date())) o[p.type] = p.value;
  const h = +o.hour % 24, m = +o.minute, min = h * 60 + m - 570, wd = o.weekday;
  return { min, day: `${o.year}-${o.month}-${o.day}`, open: !['Sat', 'Sun'].includes(wd) && min >= 0 && min < 390, wd, hm: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` };
}
const fmtMin = min => { const t = 570 + min; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
setInterval(() => {
  if (MODE !== 'live') return;
  const n = nyNow(); const was = clock.open; clock = { open: n.open, min: n.min, day: n.day, label: n.open ? `Börse offen · ${n.hm} New York` : `Börse geschlossen · ${n.hm} New York (öffnet 9:30 = 15:30 dt. Zeit)` };
  if (n.open !== was) say('scout', n.open ? 'Die US-Börse hat geöffnet. Ich beobachte die Watchlist.' : 'Die US-Börse ist geschlossen. Offene Positionen wurden vor Schluss verkauft.');
  if (n.open && n.min >= 385) for (const a of S) for (const sm in a.pos) manage(a, sm, n.min, false);
}, 5000);

/* ---------- Live-Daten (Alpaca IEX) ---------- */
let ws = null, retry = 0, lastBarT = {};
function connect() {
  if (!g.keyId || !g.secret) { noData = 'keys'; status = 'keine API-Keys'; say('scout', 'Für Live-Kurse brauche ich deine kostenlosen Alpaca-API-Keys (Einstellungen → Daten).'); return; }
  status = 'verbinde…'; noData = '';
  ws = new opt.WS('wss://stream.data.alpaca.markets/v2/iex');
  ws.on('open', () => { retry = 0; ws.send(JSON.stringify({ action: 'auth', key: String(g.keyId).trim(), secret: String(g.secret).trim() })); });
  ws.on('message', buf => { let arr; try { arr = JSON.parse(buf.toString()); } catch (e) { return; } for (const m of [].concat(arr)) onLive(m); });
  ws.on('close', () => { if (MODE !== 'live') return; status = 'getrennt – neu…'; setTimeout(() => MODE === 'live' && connect(), Math.min(30000, 1000 * 2 ** retry++)); });
  ws.on('error', () => {});
}
function onLive(m) {
  if (m.T === 'success' && m.msg === 'authenticated') { status = 'LIVE'; noData = ''; ws.send(JSON.stringify({ action: 'subscribe', bars: watchList(), trades: watchList() })); say('scout', `Verbunden mit Alpaca (IEX). Watchlist: ${watchList().join(', ')}.`); warmup(); return; }
  if (m.T === 'error') { noData = m.code === 402 || m.code === 401 ? 'auth' : 'error'; status = 'Fehler'; say('scout', `Alpaca meldet einen Fehler: ${m.msg} (Code ${m.code}). Prüfe deine API-Keys.`); return; }
  const n = nyNow(); clock.min = n.min; clock.day = n.day; clock.open = n.open;
  if (m.T === 'b') { const t = Date.parse(m.t); if (lastBarT[m.S] === t) return; lastBarT[m.S] = t; const d = new Date(t), ny = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d), hh = +ny.find(x => x.type === 'hour').value % 24, mm = +ny.find(x => x.type === 'minute').value;
    const min = hh * 60 + mm - 570; if (min < 0 || min >= 390) return; onBar(m.S, { t, o: m.o, h: m.h, l: m.l, c: m.c, v: m.v }, min, n.day); }
  else if (m.T === 't') onTrade(m.S, m.p);
}
// Historische Kerzen von heute + 5-Min.-Kerzen der letzten Tage (falls der Browser es erlaubt)
async function warmup() {
  if (typeof fetch !== 'function') return;
  try {
    const n = nyNow(), syms = watchList().join(','), H = { 'APCA-API-KEY-ID': g.keyId, 'APCA-API-SECRET-KEY': g.secret };
    const start = new Date(Date.now() - 6 * 864e5).toISOString();
    const r = await fetch(`https://data.alpaca.markets/v2/stocks/bars?symbols=${syms}&timeframe=5Min&start=${start}&feed=iex&limit=10000`, { headers: H });
    const j = await r.json(); let k = 0;
    const nyKey = t => { const o = {}; for (const p of new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(t))) o[p.type] = p.value; return { day: `${o.year}-${o.month}-${o.day}`, min: (+o.hour % 24) * 60 + +o.minute - 570 }; };
    for (const sm in (j.bars || {})) {
      const s = sym(sm), bars = j.bars[sm]; s.b5 = bars.slice(-300).map(b => ({ o: b.o, h: b.h, l: b.l, c: b.c, v: b.v })); s.last = s.b5.length ? s.b5[s.b5.length - 1].c : s.last; k++;
      const days = {}; for (const b of bars) { const t = nyKey(Date.parse(b.t)); if (t.day === n.day || t.min < 0 || t.min >= 30) continue; const fv = days[t.day] || (days[t.day] = []); for (let i = 0; i < 5; i++) fv[t.min + i] = b.v / 5; }
      s.fvHist = Object.values(days).filter(f => f.length >= 25).slice(-14);
    }
    if (k) say('scout', `Historische Kerzen für ${k} Werte geladen – Indikatoren sind sofort bereit.`);
  } catch (e) { say('scout', 'Historische Kerzen konnten nicht geladen werden – die Indikatoren füllen sich mit den Live-Kerzen (ca. 1–2 Std.).'); }
}

/* ---------- Demo-Markt ---------- */
let demoT = null, demo = null;
const rnd = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
function demoDay() {
  demo.day++; demo.min = -1; demo.dayStr = 'Demo-Tag ' + demo.day; ACC.demo[0].demoDay = demo.day;
  for (const sm of watchList()) {
    const d = demo.s[sm] || (demo.s[sm] = { p: DEMO0[sm] || 50 + Math.random() * 300, vol: ['SPY', 'QQQ', 'DIA', 'IWM'].includes(sm) ? 0.0006 : 0.0011 + Math.random() * 0.0008, v0: 2e4 + Math.random() * 8e4 });
    d.p *= Math.exp(rnd() * 0.008); // Eröffnungs-Gap
    d.vmul = 1;
    if (d.inPlay) { d.vol /= 1.5; d.inPlay = 0; }
    const tr = Math.random(); d.drift = tr < 0.35 ? rnd() * 0.00004 + (Math.random() < 0.55 ? 0.00008 : -0.00008) : 0; d.mr = tr >= 0.35 ? 0.04 : 0; d.anchor = d.p; // Trendtag ~±3 %, sonst Seitwärts mit Rückkehr zum Mittel
  }
  // 1–2 „Stocks in Play“ pro Tag: News-Tag mit viel Volumen, Gap und meist Trend
  const ws = watchList().filter(x => x !== 'SPY' && x !== 'QQQ'); for (let k = 0; k < 1 + (Math.random() < 0.5 ? 1 : 0) && ws.length; k++) { const sm = ws.splice(Math.random() * ws.length | 0, 1)[0], d = demo.s[sm]; d.vmul = 2.5 + Math.random() * 2; const up = Math.random() < 0.6; d.p *= Math.exp((up ? 1 : -1) * (0.015 + Math.random() * 0.03)); d.drift = (up ? 1 : -1) * (0.00006 + Math.random() * 0.00012); d.mr = 0; d.vol *= 1.5; d.inPlay = 1; }
  clock = { open: true, min: 0, day: demo.dayStr, label: `Demo-Börse · ${demo.dayStr}` };
}
function startDemo() {
  status = 'DEMO'; demo = demo || { day: Math.max(0, +ACC.demo[0].demoDay || 0, ...Object.keys(S[0].days || {}).map(k => +(k.match(/^Demo-Tag (\d+)$/) || [])[1] || 0), ...S[0].hist.map(h => +(String(h.day).match(/^Demo-Tag (\d+)$/) || [])[1] || 0)), s: {}, min: -1 }; /* Tageszählung fortsetzen (Kalender) */ demoDay(); say('scout', `Demo-Börse geöffnet (${demo.dayStr}). Tempo ${spd()}× – ${spd() === 1 ? '1 Sekunde = 1 Börsenminute' : `1 Sekunde = ${spd()} Börsenminuten`}.`);
  const tick = () => {
    demo.min++;
    if (demo.min >= 390) { if (demo.min === 390) { clock.open = false; clock.label = `Demo-Börse geschlossen · ${demo.dayStr}`; say('scout', `Börsenschluss ${demo.dayStr}. Gleich startet der nächste Tag.`); } if (demo.min >= 395) { demoDay(); say('scout', `${demo.dayStr}: Börse offen.`); } return; }
    const min = demo.min; clock.min = min; clock.open = true; clock.label = `Demo-Börse · ${demo.dayStr} · ${fmtMin(min)}`;
    const u = 1 + 2.2 * Math.exp(-min / 25) + 1.2 * Math.exp(-(390 - min) / 30); // Volumen: U-Form
    for (const sm of watchList()) {
      const d = demo.s[sm]; if (!d) continue; const o = d.p;
      const r = d.drift + d.vol * Math.sqrt(u) * rnd() + d.mr * (Math.log(d.anchor / d.p)) * 0.05;
      d.p = Math.max(1, d.p * Math.exp(r)); const hi = Math.max(o, d.p) * (1 + Math.abs(rnd()) * d.vol * 0.4), lo = Math.min(o, d.p) * (1 - Math.abs(rnd()) * d.vol * 0.4);
      const v = Math.round(d.v0 * (d.vmul || 1) * u * (0.6 + Math.random() * 0.8) * (1 + Math.min(4, Math.abs(r) / d.vol) * 0.4));
      onBar(sm, { t: Date.now(), o, h: hi, l: lo, c: d.p, v }, min, demo.dayStr);
    }
    if (min === 385) for (const a of S) for (const sm in a.pos) manage(a, sm, min, false);
  };
  demoTick = tick; setDemoTimer();
}
// Demo-Tempo: 1× = 1 Börsenminute pro Sekunde … 120× = ein ganzer Börsentag in ~3 Sekunden
const spd = () => Math.min(240, Math.max(0.25, +g.demoSpeed || 1));
let demoTick = null;
function setDemoTimer() {
  if (demoT) clearInterval(demoT); if (!demoTick) return;
  const ms = Math.max(50, 1000 / spd()), k = Math.max(1, Math.round(spd() * ms / 1000));
  demoT = setInterval(() => { for (let i = 0; i < k; i++) demoTick(); }, ms);
}

/* ---------- Scout & Coach ---------- */
setInterval(() => {
  if (MODE === 'off' || !clock.open) return;
  const mv = Object.values(SY).filter(s => s.prev || s.open).map(s => ({ s: s.sm, ch: (s.last / (s.open || s.prev) - 1) * 100 })).sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch)).slice(0, 3);
  if (mv.length) say('scout', `Größte Bewegungen heute: ${mv.map(x => `${x.s} ${pctS(x.ch)}`).join(', ')}.`);
}, 180000);
function stats(a) {
  const h = a.hist, w = h.filter(x => x.pnl > 0), l = h.filter(x => x.pnl <= 0), sw = w.reduce((x, y) => x + y.pnl, 0), sl = -l.reduce((x, y) => x + y.pnl, 0), eq = eqOf(a);
  const srt = h.map(x => x.pnl).sort((x, y) => x - y), top3 = srt.slice(-3).filter(v => v > 0).reduce((x, v) => x + v, 0);
  const med = srt.length ? (srt.length % 2 ? srt[srt.length >> 1] : (srt[srt.length / 2 - 1] + srt[srt.length / 2]) / 2) : 0;
  return { n: h.length, win: h.length ? w.length / h.length * 100 : 0, pf: sl > 0 ? sw / sl : (sw > 0 ? 99 : 0), aw: w.length ? sw / w.length : 0, al: l.length ? sl / l.length : 0, eq, pnl: eq - g.start, today: dayPnl(a), ex3: eq - g.start - top3, med, best: srt.length ? srt[srt.length - 1] : 0 };
}
function coach() {
  if (MODE === 'off') return;
  const W = S[0], ws = stats(W), sh = S.slice(1).map(a => ({ a, st: stats(a) }));
  let t = `${curAcc === 'demo' ? 'Demo' : 'Live'}-Konto · ${W.name}: `;
  t += ws.n ? `${usdS(ws.pnl)} (${ws.n} Trades, ${Math.round(ws.win)} % Treffer, Profit-Faktor ${ws.pf.toFixed(2)}).` : 'noch keine abgeschlossenen Trades.';
  if (ws.n >= 20 && ws.ex3 < 0) t += ` Ohne die 3 besten Trades wärst du bei ${usdS(ws.ex3)} – Gewinn hängt an Ausreißern.`;
  const cnt = {}; for (const h of W.hist.slice(0, 40)) if (h.pnl < 0) cnt[h.why] = (cnt[h.why] || 0) + 1;
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  if (top) t += ` Häufigster Verlustgrund: „${top[0]}“ (${top[1]}×).${top[0] === 'Stop Loss' ? ' Tipp: Stop etwas weiter (ATR-Faktor) oder strengere Einstiegsbedingungen.' : ''}`;
  const mine = sh.find(r => r.a.id === W.strat), best = sh.filter(r => r.st.n >= 8).sort((x, y) => y.st.pnl - x.st.pnl)[0];
  if (best && mine && best.a.id !== W.strat && best.st.pnl > mine.st.pnl + 50) t += ` Schatten-Test: ${best.a.name} hätte ${usdS(best.st.pnl)} gemacht, ${mine.a.name} ${usdS(mine.st.pnl)}.`;
  if (ws.n < 50) t += ' Für ein sicheres Urteil braucht es mind. 50 Trades.';
  if (curAcc === 'demo') t += ' (Demo = Zufallskurse.)';
  AG.tip = t; AG.tipT = Date.now(); say('coach', t);
}
setInterval(coach, 300000);
if (!EV.length) say('coach', 'Team ist bereit: Scout beobachtet die Watchlist, Analyst sucht Signale, Risiko-Manager berechnet die Positionsgröße, Händler führt aus, Wächter bewacht die Stops.');

/* ---------- Snapshot ---------- */
function snapshot() {
  const now = Date.now(), W = S[0], st = stats(W), mn = Math.floor(now / 60000);
  const spark = a => Array.from({ length: 30 }, (_, i) => ACTM[a][mn - 29 + i] || 0);
  const lastT = a => { for (let i = EV.length - 1; i >= 0; i--) if (EV[i].a === a) return EV[i].t; return 0; };
  const nOpen = Object.keys(W.pos).length, mov = Object.values(SY).filter(s => s.last).length;
  const lines = {
    scout: [['coins', `${watchList().length} Werte auf der Watchlist`], ['clock', clock.label.split(' · ').slice(0, 2).join(' · ')], ['trend', `${mov} Werte mit Live-Kursen`]],
    analyst: [['check', `${AG.signals} Signale gefunden`], ['x', `${AG.rejected} Signale verworfen`], ['list', W.name]],
    risk: [['check', `${AG.ok} freigegeben`], ['block', `${AG.block} blockiert`], ['slot', `${nOpen}/${g.maxOpen} Plätze · ${g.riskPct} % Risiko/Trade`]],
    trader: [['list', `${AG.orders} Orders`], ['trend', `${usdS(st.today)} heute`, st.today], ['acct', `Bargeld ${usd(W.cash)}`]],
    guard: [['shield', `${nOpen} Positionen bewacht`], ['alert', `${AG.stops} Stops ausgelöst`], ['clock', `${AG.eod}× vor Börsenschluss verkauft`]],
    coach: [['brain', AG.tipT ? `Analyse um ${new Date(AG.tipT).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : 'Erste Analyse in Kürze'], ['acct', W.name], ['trend', `${usdS(st.pnl)} gesamt`, st.pnl]],
  };
  const agents = {}; for (const a in lines) agents[a] = { lines: lines[a], spark: spark(a), last: lastT(a) };
  return {
    app: 'aktien', status, mode: MODE, acct: curAcc, epoch, noData: MODE === 'live' ? noData : '', clock, now, g, G0, B, ev: EV.slice(-100), agents,
    PRE: PRE.map(p => ({ id: p.id, name: p.name, desc: p.desc, risk: p.risk, keys: p.keys, cfg: p.cfg })),
    W: { strat: W.strat, name: W.name, cfg: W.cfg, stats: st, maxDD: W.maxDD, paused: g.dayLoss > 0 && st.today <= -g.dayLoss, pauseUntil: W.pauseMk && mkMin() < W.pauseMk ? W.pauseMk - mkMin() : 0, cash: W.cash,
      open: Object.entries(W.pos).map(([sm, p]) => { const px = (SY[sm] && SY[sm].last) || p.last; return { sym: sm, name: NAMES[sm] || sm, qty: p.qty, entry: p.entry, last: px, stop: p.stop, target: p.target, toVwap: p.toVwap, val: p.qty * px, pnl: (p.got || 0) + p.qty * px - (p.qty0 || p.qty) * p.entry, gain: (px / p.entry - 1) * 100, scaled: !!p.scaled && !!p.got, age: p.day === dayKey() && clock.min >= p.min ? clock.min - p.min : Math.round((now - p.t) / 60000) }; }),
      hist: W.hist.slice(0, 100), days: W.days || {}, histDay: W.hist.slice(0, 600).map(h => [h.day, h.sym, h.pnl, h.why]), curve: (() => { let c = 0; const pts = W.hist.slice().reverse().map(x => c += x.pnl), stp = Math.max(1, Math.ceil(pts.length / 150)); return pts.filter((_, i) => i % stp === 0 || i === pts.length - 1); })() },
    shadows: S.slice(1).map(a => ({ id: a.id, name: a.name, stats: stats(a), maxDD: a.maxDD, open: Object.keys(a.pos).length })),
    feed: watchList().map(sm => { const s = SY[sm]; if (!s || !s.last) return { sym: sm, name: NAMES[sm] || sm, last: 0 }; const cl = s.b5.map(x => x.c), ch = (s.last / (s.prev || s.open || s.last) - 1) * 100;
      return { sym: sm, name: NAMES[sm] || sm, last: s.last, ch, vwap: s.vwap, rsi: rsi(s.b1.map(x => x.c), 14), trend: (() => { const e = ema(cl, 50); return e == null ? null : s.last > e; })(), orH: s.orH, orL: isFinite(s.orL) ? s.orL : 0, mine: !!W.pos[sm] }; }),
  };
}

/* ---------- Steuerung ---------- */
const num = (v, d) => v !== '' && v != null && isFinite(+v) ? +v : d;
function handle(url, d) {
  d = d || {}; const W = S[0];
  if (url === '/api/config') {
    if (d.g) { const oldW = g.watch; for (const k in G0) if (k in d.g) g[k] = typeof G0[k] === 'string' ? String(d.g[k]) : num(d.g[k], G0[k]); if (MODE === 'live' && (g.watch !== oldW || 'keyId' in d.g)) { const m = MODE; stop(true); start(m); } if ('demoSpeed' in d.g && MODE === 'demo') { setDemoTimer(); say('scout', `Demo-Tempo: ${spd()}×.`); } }
    if (d.cfg) for (const k in B) if (k in d.cfg) W.cfg[k] = num(d.cfg[k], B[k]);
  } else if (url === '/api/strategy' && PRE.find(p => p.id === d.strat)) {
    if (W.strat !== d.strat) { W.strat = d.strat; bindW(W); say('coach', `Strategie gewechselt auf ${W.name}. Offene Positionen behalten ihre Stops.`); }
  } else if (url === '/api/sell') { if (W.pos[d.mint]) close(W, d.mint, 'Manuell'); }
  else if (url === '/api/default') { W.cfgs[W.strat] = { ...PRE.find(p => p.id === W.strat).cfg }; bindW(W); }
  else if (url === '/api/reset') { S = ACC[curAcc] = norm([freshW(W.strat, W.cfgs)]); resetTeam(); if (curAcc === 'demo' && demo) { demo.day = 0; if (MODE === 'demo') demoDay(); } say('coach', `${curAcc === 'demo' ? 'Demo' : 'Live'}-Konto zurückgesetzt: ${usd(g.start)} Startkapital.`); }
  else if (url === '/api/acc' && MODE === 'off' && (d.acc === 'live' || d.acc === 'demo')) useAcc(d.acc);
  else return false;
  save(); return true;
}
function start(mode) {
  stop(true); MODE = mode === 'demo' ? 'demo' : 'live';
  if (curAcc !== MODE) useAcc(MODE);
  say('coach', `Bot gestartet · ${S[0].name} · ${MODE === 'demo' ? 'Demo-Börse (Zufallskurse)' : 'Live-Kurse von Alpaca'} · ${g.riskPct} % Risiko pro Trade, max. ${g.maxOpen} Positionen.`);
  if (MODE === 'demo') startDemo(); else { const n = nyNow(); clock = { open: n.open, min: n.min, day: n.day, label: n.open ? `Börse offen · ${n.hm} New York` : `Börse geschlossen · ${n.hm} New York (öffnet 15:30 dt. Zeit)` }; connect(); }
}
function stop(quiet) {
  const was = MODE; MODE = 'off'; status = 'gestoppt';
  if (ws) { try { ws.terminate(); } catch (e) {} ws = null; }
  if (demoT) { clearInterval(demoT); demoT = null; }
  if (was !== 'off' && !quiet) say('coach', 'Bot gestoppt. Offene Positionen bleiben im Depot.');
}
return { start, stop, snapshot, handle, flush, get mode() { return MODE; } };
}
if (typeof module !== 'undefined') module.exports = { createEngine };
