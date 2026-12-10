// WettBot – Engine (Paper-Betting mit Value Bets)
// Läuft komplett im Browser. Keine echten Wetten, kein echtes Geld.
// API: createEngine({ load, save, fetch, log }) → { start(mode), stop(), snapshot(), handle(url, data), flush(), mode }
function createEngine(opt) {
const VER = 1;
const now0 = () => Date.now();

/* ---------- Einstellungen ---------- */
const G0 = {
  start: 1000, maxOpen: 15, dayLoss: 0,
  spSoccer: 1, spNba: 1, spNfl: 1, spNhl: 1, spTennis: 1,
  leagues: 'soccer_germany_bundesliga,soccer_epl,soccer_uefa_champs_league,soccer_spain_la_liga,soccer_italy_serie_a',
  hoursAhead: 48, ref: 'pinnacle', books: '',
  apiKey: '', refreshMin: 720, demoSpeed: 60,
  realism: 1, // Buchmacher-Limits, Quotenänderungen, abgelehnte Wetten
  taxPct: 5.3, taxFree: 'bwin,winamax', // deutsche Wettsteuer; diese Buchmacher übernehmen sie selbst
};
// Strategie-Parameter (pro Profil)
const B = { minEdge: 2.5, maxEdge: 15, minOdds: 1.5, maxOdds: 4, oddsAdj: 1, maxHours: 24, kelly: 25, maxStakePct: 2.5, minStake: 1, maxPerDay: 8, draws: 1 };
const PRE = [
  { id: 'safe', name: 'Vorsichtig', risk: 'Niedrig',
    desc: 'Nur klare Fehler kurz vor dem Spiel: mind. 3,5 % Vorteil, Quoten bis 3,0, max. 24 Std. vor Anstoß, 1/8-Kelly, max. 1,5 % pro Wette.',
    cfg: { ...B, minEdge: 3.5, maxOdds: 3, maxHours: 24, kelly: 12.5, maxStakePct: 1.5, maxPerDay: 5 } },
  { id: 'pro', name: 'Profi', risk: 'Mittel',
    desc: 'Wie Profi-Value-Bettor: mind. 2,5 % über der fairen Pinnacle-Quote (bei hohen Quoten mehr), Quoten 1,5–4,0, max. 24 Std. vor Anstoß, 1/4-Kelly, max. 2,5 % pro Wette, verteilt auf mehrere Buchmacher.',
    cfg: { ...B } },
  { id: 'aggr', name: 'Aggressiv', risk: 'Hoch',
    desc: 'Mehr Wetten, größere Einsätze: ab 2 % Vorteil auch bei Außenseitern bis 8,0, bis 48 Std. vor Anstoß, 40 % Kelly, bis 4 % pro Wette. Schwankt stark – auch lange Durststrecken.',
    cfg: { ...B, minEdge: 2, minOdds: 1.3, maxOdds: 8, oddsAdj: 0, maxHours: 48, kelly: 40, maxStakePct: 4, maxPerDay: 15 } },
];
const SPORTS = { soccer: 'Fußball', basketball: 'NBA', americanfootball: 'NFL', icehockey: 'NHL', tennis: 'Tennis' };
const sportOf = key => String(key).split('_')[0];
const sportOn = sp => ({ soccer: g.spSoccer, basketball: g.spNba, americanfootball: g.spNfl, icehockey: g.spNhl, tennis: g.spTennis })[sp] > 0;
const EXCH = /^(pinnacle|betfair|matchbook|smarkets|betdaq)/; // Referenz/Börsen: hier wird nicht gewettet

/* ---------- Zustand ---------- */
let g = { ...G0 }, ACC = { demo: null, live: null }, curAcc = 'demo', S = null, MODE = 'off';
let EV = [], EID = 0, epoch = 1, AGS = {}, dirty = false, timers = [];
let sim = null;          // Demo-Welt { t, evs:[], nextScan, lastSpawn, coachT }
let LV = { evs: {}, lastScan: 0, nextScan: 0, credits: null, used: null, noData: null, scanning: false, settleT: 0, coachT: 0, keys: 0 };
let VAL = [];            // aktuelle Value-Chancen (letzter Scan)
const AGN = ['scout', 'analyst', 'risk', 'trader', 'guard', 'coach'];
const resetTeam = () => { EV = []; AGS = {}; AGN.forEach(a => AGS[a] = { last: 0, n: 0, spark: [] }); epoch++; };
resetTeam();

const now = () => MODE === 'demo' || (MODE === 'off' && curAcc === 'demo') ? (sim ? sim.t : now0()) : now0();
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const eur = v => (Math.round(v * 100) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const of = v => (+v).toFixed(2).replace('.', ',');
const pc = v => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1).replace('.', ',') + ' %';
const fmtT = t => new Date(t).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

let QUIET = false; // beim Nachholen nicht jeden Schritt in den Chat schreiben
function say(a, text, o = {}) {
  if (o.sh || (QUIET && !o.force)) return; // Schatten-Konten reden nicht
  const t = now0(); EV.push({ id: ++EID, a, text, t, s: o.s || '', pnl: o.pnl });
  if (EV.length > 300) EV.splice(0, EV.length - 300);
  const A = AGS[a]; A.last = t; A.n++; if (o.pnl != null) { A.spark.push(o.pnl); if (A.spark.length > 40) A.spark.shift(); }
  dirty = true;
}

/* ---------- Konten ---------- */
const CFGV = 2; // neue Profi-Standards: alte Profil-Einstellungen einmalig ersetzen
function bindW(w) {
  if (w.cfgv !== CFGV) { w.cfgs = {}; w.cfgv = CFGV; }
  if (!PRE.find(p => p.id === w.strat)) w.strat = 'pro';
  w.cfgs = w.cfgs || {}; PRE.forEach(p => { w.cfgs[p.id] = Object.assign({}, p.cfg, w.cfgs[p.id]); });
  w.cfg = w.cfgs[w.strat]; w.name = PRE.find(p => p.id === w.strat).name;
}
const AGG0 = () => ({ n: 0, won: 0, pnl: 0, turn: 0, gw: 0, gl: 0, odds: 0, edge: 0, exp: 0, clv: 0, clvN: 0, clvPos: 0 });
const fresh = (id, shadow) => ({ id, shadow, lim: {}, bk: {}, tried: {}, agg: AGG0(), cash: g.start, bets: [], hist: [], days: {}, curve: [], peak: g.start, maxDD: 0, dayN: {} });
const freshW = (strat, cfgs) => { const w = fresh('wallet', false); w.strat = strat || 'pro'; w.cfgs = cfgs ? JSON.parse(JSON.stringify(cfgs)) : null; bindW(w); return w; };
const norm = a => {
  a.forEach(x => { x.lim = x.lim || {}; x.bk = x.bk || {}; x.tried = x.tried || {}; });
  const w = a.find(x => x.id === 'wallet') || freshW(); bindW(w);
  const sh = PRE.map(p => { const x = a.find(y => y.id === p.id) || fresh(p.id, true); x.shadow = true; x.cfg = { ...p.cfg }; x.name = p.name; return x; });
  return [w, ...sh];
};
const accOf = k => ACC[k] || (ACC[k] = norm([freshW()]));

/* ---------- Speichern ---------- */
function persist() {
  const st = { ver: VER, g, acc: ACC, cur: curAcc, sim, lv: { lastScan: LV.lastScan, credits: LV.credits, used: LV.used, realLast: LV.realLast }, val: VAL.slice(0, 40) };
  try { opt.save(st); } catch (e) { // Speicher voll → Verlauf kürzen
    for (const k in ACC) if (ACC[k]) ACC[k].forEach(a => { a.hist = a.hist.slice(0, 150); a.curve = a.curve.slice(-150); });
    try { opt.save(st); } catch (e2) {}
  }
  dirty = false;
}
(function load() {
  const st = opt.load && opt.load();
  if (st && st.ver === VER) {
    g = { ...G0, ...st.g }; ACC = st.acc || ACC; curAcc = st.cur === 'live' ? 'live' : 'demo'; sim = st.sim || null;
    if (st.lv) Object.assign(LV, st.lv); VAL = st.val || [];
  }
  ACC.demo = norm(ACC.demo || [freshW()]); ACC.live = norm(ACC.live || [freshW()]); S = ACC[curAcc];
})();
const saveT = setInterval(() => { if (dirty) persist(); }, 4000);

/* ---------- Kennzahlen ---------- */
function stats(a) {
  const A = a.agg || (a.agg = AGG0()), n = A.n;
  const openSt = a.bets.reduce((s, b) => s + b.stake, 0), eq = a.cash + openSt, td = a.days[dayKey(now())];
  return {
    n, won: A.won, lost: n - A.won, win: n ? A.won / n * 100 : 0, pnl: A.pnl, turn: A.turn, roi: A.turn ? A.pnl / A.turn : 0, eq, openSt,
    pf: A.gl ? A.gw / A.gl : A.gw ? 9.99 : 0, avgOdds: n ? A.odds / n : 0, avgEdge: n ? A.edge / n : 0,
    clv: A.clvN ? A.clv / A.clvN : null, clvN: A.clvN, clvPos: A.clvN ? A.clvPos / A.clvN : 0, today: td ? td.p : 0, expProfit: A.exp,
  };
}

/* ---------- Quoten-Analyse ---------- */
// Marge rausrechnen mit der „Power-Methode“: Buchmacher schlagen bei Außenseitern mehr Marge auf als bei Favoriten
// (Favorite-Longshot-Bias). Gesucht ist k mit Σ (1/Quote)^k = 1 – genauer als einfaches Normalisieren.
const devig = prices => {
  const imp = prices.map(p => 1 / p), f = k => imp.reduce((a, x) => a + Math.pow(x, k), 0);
  if (f(1) <= 1) { const s = f(1); return imp.map(x => x / s); }
  let lo = 1, hi = 3; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(m) > 1) lo = m; else hi = m; }
  return imp.map(x => Math.pow(x, (lo + hi) / 2));
};
// umgekehrt (Demo): aus echten Wahrscheinlichkeiten Quoten mit Marge m bauen
const withMargin = (q, m) => { const f = c => q.reduce((a, x) => a + Math.pow(x, c), 0); let lo = 0.5, hi = 1; for (let i = 0; i < 40; i++) { const c = (lo + hi) / 2; if (f(c) > 1 + m) lo = c; else hi = c; } return q.map(x => Math.round(100 / Math.pow(x, (lo + hi) / 2)) / 100); };
function analyze(ev) {
  const names = ev.names, keys = Object.keys(ev.books);
  const complete = k => names.every(n => ev.books[k].o[n] > 1);
  let fair = null, ref = '';
  if (g.ref === 'pinnacle' && ev.books.pinnacle && complete('pinnacle')) { fair = devig(names.map(n => ev.books.pinnacle.o[n])); ref = 'Pinnacle'; }
  else {
    const cs = keys.filter(k => complete(k) && !/^(betfair|matchbook|smarkets|betdaq)/.test(k));
    if (cs.length >= 4) { fair = names.map(() => 0); cs.forEach(k => devig(names.map(n => ev.books[k].o[n])).forEach((p, i) => fair[i] += p / cs.length)); ref = `Konsens aus ${cs.length} Buchmachern`; }
  }
  const allow = String(g.books || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  const bettable = keys.filter(k => !EXCH.test(k) && (!allow.length || allow.some(x => k.includes(x) || ev.books[k].title.toLowerCase().includes(x))));
  // Wettsteuer: effektive Quote = Quote × (1 − Steuer), außer der Buchmacher übernimmt sie → beste Quote NACH Steuer gewinnt
  const free = String(g.taxFree || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  const best = names.map(n => { let b = null; for (const k of bettable) { const p = ev.books[k].o[n]; if (!(p > 1)) continue;
    const tax = g.taxPct > 0 && !free.some(x => k.includes(x) || ev.books[k].title.toLowerCase().includes(x)), eff = tax ? p * (1 - g.taxPct / 100) : p;
    if (!b || eff > b.eff) b = { odds: p, eff, tax, book: ev.books[k].title, bk: k }; } return b; });
  ev.offers = names.map(n => bettable.filter(k => ev.books[k].o[n] > 1).map(k => { const p = ev.books[k].o[n], tax = g.taxPct > 0 && !free.some(x => k.includes(x) || ev.books[k].title.toLowerCase().includes(x)); return { odds: p, eff: tax ? p * (1 - g.taxPct / 100) : p, tax, book: ev.books[k].title, bk: k }; }).sort((x, y) => y.eff - x.eff));
  ev.fair = fair; ev.ref = ref; ev.best = best; ev.nBooks = keys.length;
  ev.edges = fair ? best.map((b, i) => b ? fair[i] * b.eff - 1 : null) : null;
  return ev;
}
const outLabel = (ev, n) => n === ev.home ? `Sieg ${ev.home}` : n === ev.away ? `Sieg ${ev.away}` : /draw|unentschieden/i.test(n) ? 'Unentschieden' : n;

/* ---------- Wetten platzieren ---------- */
const reqEdge = (c, odds) => c.minEdge / 100 * (c.oddsAdj > 0 ? Math.max(1, Math.sqrt(odds / 2.5)) : 1); // hohe Quoten = mehr Unsicherheit → mehr Vorteil nötig
function consider(a, ev, t) {
  const c = a.cfg;
  if (!ev.fair || ev.t <= t + 5 * 60000 || ev.t > t + Math.min(g.hoursAhead, c.maxHours) * 3600000) return null;
  if (a.bets.some(b => b.ev === ev.id) || a.hist.slice(0, 200).some(h => h.ev === ev.id) || (a.tried[ev.id] || 0) >= 2) return null;
  const st = stats(a);
  const base = Math.min(c.maxStakePct / 100 * st.eq, a.cash);
  let cand = null;
  ev.names.forEach((n, i) => {
    if (c.draws <= 0 && /draw/i.test(n)) return;
    for (const o of ev.offers[i] || []) { // beste Quote zuerst; limitierte Buchmacher überspringen
      const e = ev.fair[i] * o.eff - 1;
      if (e < reqEdge(c, o.odds) || e > c.maxEdge / 100 || o.odds < c.minOdds || o.odds > c.maxOdds) break;
      const lim = g.realism > 0 ? a.lim[o.bk] : 0;
      let stake = Math.min(e / (o.eff - 1) * c.kelly / 100 * st.eq, base); if (lim) stake = Math.min(stake, lim);
      stake = Math.floor(stake * 10) / 10;
      if (stake < c.minStake) continue;
      if (!cand || e * stake > cand.e * cand.stake) cand = { n, i, b: o, e, stake, lim };
      break;
    }
  });
  if (!cand) return null;
  const dk = dayKey(t);
  if (a.bets.length >= g.maxOpen) return { skip: `max. ${g.maxOpen} offene Wetten erreicht` };
  if ((a.dayN[dk] || 0) >= c.maxPerDay) return { skip: `Tageslimit von ${c.maxPerDay} Wetten erreicht` };
  if (g.dayLoss > 0 && st.today <= -g.dayLoss) return { skip: 'Tagesverlust-Limit erreicht' };
  return cand;
}
function place(a, ev, x, t) {
  const p = ev.fair[x.i];
  if (g.realism > 0) { // echte Welt: Quote kann sich bis zum Klick ändern, Buchmacher lehnen ab
    a.tried[ev.id] = (a.tried[ev.id] || 0) + 1;
    const r = Math.random();
    if (r < 0.06) { if (!a.shadow) say('trader', `${x.b.book} hat die Wette auf ${outLabel(ev, x.n)} abgelehnt („Quote nicht mehr verfügbar“). Nächster Versuch beim nächsten Scan.`, { s: x.b.book }); return; }
    if (r < 0.32) {
      const no = Math.round(x.b.odds * (1 - rnd(0.01, 0.05)) * 100) / 100, ne = x.b.tax ? no * (1 - g.taxPct / 100) : no, e2 = p * ne - 1;
      if (e2 < reqEdge(a.cfg, no)) { if (!a.shadow) say('trader', `Quote bei ${x.b.book} gefallen: ${of(x.b.odds)} → ${of(no)}. Kein Value mehr – Wette nicht platziert.`, { s: x.b.book }); return; }
      x = { ...x, b: { ...x.b, odds: no, eff: ne }, e: e2, stake: Math.floor(Math.min(x.stake, e2 / (ne - 1) * a.cfg.kelly / 100 * stats(a).eq) * 10) / 10 };
      if (x.stake < a.cfg.minStake) return;
      if (!a.shadow) say('trader', `Quote bei ${x.b.book} leicht gefallen → ${of(no)}, immer noch ${pc(e2)} Vorteil.`, { s: x.b.book });
    }
  }
  const bet = { id: ev.id + ':' + x.n, ev: ev.id, key: ev.key, sport: ev.sport, league: ev.league, home: ev.home, away: ev.away, pick: x.n, label: outLabel(ev, x.n),
    odds: x.b.odds, eff: x.b.eff, tax: x.b.tax, book: x.b.book, bk: x.b.bk, p, tp: ev.tru ? ev.tru[x.i] : undefined, fairOdds: 1 / p, edge: x.e, stake: x.stake, t, start: ev.t, closeP: p, ref: ev.ref };
  a.bets.push(bet); a.cash -= x.stake; a.dayN[dayKey(t)] = (a.dayN[dayKey(t)] || 0) + 1;
  for (const k in a.dayN) if (k < dayKey(t - 10 * 86400000)) delete a.dayN[k];
  const tk = Object.keys(a.tried); if (tk.length > 500) tk.slice(0, tk.length - 400).forEach(k => delete a.tried[k]);
  if (!a.shadow) {
    say('analyst', `Value gefunden: ${ev.home} – ${ev.away} (${ev.league}). ${bet.label} @ ${of(x.b.odds)} bei ${x.b.book}, faire Quote ${of(bet.fairOdds)} (${ev.ref}) → Vorteil ${pc(x.e)}.`, { s: SPORTS[ev.sport] });
    say('risk', `Kelly sagt ${(x.e / (x.b.eff - 1) * 100).toFixed(1).replace('.', ',')} % der Bankroll, wir nehmen ${a.cfg.kelly} % davon (max. ${a.cfg.maxStakePct} %) → Einsatz ${eur(x.stake)}.`, { s: a.name });
    say('trader', `Wette platziert: ${bet.label} @ ${of(x.b.odds)}${x.b.tax ? ` (nach ${String(g.taxPct).replace('.', ',')} % Wettsteuer ${of(x.b.eff)})` : ' · steuerfrei'} · ${eur(x.stake)} · Anstoß ${fmtT(ev.t)}.`, { s: bet.book });
  }
  dirty = true;
}
function evaluate(evs, t) {
  for (const a of S) {
    let skipped = null;
    for (const ev of evs) {
      const x = consider(a, ev, t);
      if (!x) continue; if (x.skip) { skipped = x.skip; break; }
      place(a, ev, x, t);
    }
    if (skipped && !a.shadow && (!a.lastSkip || a.lastSkip !== skipped)) { a.lastSkip = skipped; say('risk', `Weitere Value-Wetten übersprungen: ${skipped}.`, { s: a.name }); }
    if (!skipped) a.lastSkip = null;
  }
}
// laufende Wetten: letzte faire Quote vor Anstoß = „Closing Line“
function trackClose(evs, t) {
  const by = {}; evs.forEach(e => by[e.id] = e);
  for (const a of S) for (const b of a.bets) { const e = by[b.ev]; if (e && e.fair && t < e.t) { const i = e.names.indexOf(b.pick); if (i >= 0) b.closeP = e.fair[i]; } }
}

/* ---------- Abrechnen ---------- */
function settle(evId, winner, score, t) {
  let any = false;
  for (const a of S) {
    const left = [];
    for (const b of a.bets) {
      if (b.ev !== evId) { left.push(b); continue; }
      const res = winner == null ? 'void' : winner === b.pick ? 'won' : 'lost';
      const pnl = res === 'won' ? b.stake * ((b.eff || b.odds) - 1) : res === 'lost' ? -b.stake : 0;
      a.cash += b.stake + pnl;
      const clv = b.closeP ? b.odds * b.closeP - 1 : null;
      a.hist.unshift({ ...b, res, pnl, score, clv, end: t, day: dayKey(t) });
      const A = a.agg || (a.agg = AGG0());
      if (res !== 'void' && b.bk) { // Buchmacher-Konto: wer dauerhaft Value schlägt, wird limitiert
        a.bk = a.bk || {}; a.lim = a.lim || {};
        const K = a.bk[b.bk] || (a.bk[b.bk] = { name: b.book, n: 0, pnl: 0, clv: 0 }); K.n++; K.pnl += pnl; if (clv != null) K.clv += clv;
        if (g.realism > 0 && !a.lim[b.bk]) {
          const pr = (clv > 0 ? 0.01 : 0.002) * (K.pnl > 150 ? 2 : 1) * (K.n > 40 ? 1.5 : 1);
          if (Math.random() < pr) { a.lim[b.bk] = Math.round(rnd(2, 15)); if (!a.shadow) say('risk', `⚠️ ${b.book} hat dein Konto limitiert: ab jetzt max. ${eur(a.lim[b.bk])} pro Wette. Das passiert erfolgreichen Value-Bettorn bei fast jedem Buchmacher.`, { s: b.book }); }
        }
      }
      if (res !== 'void') { A.n++; if (pnl > 0) { A.won++; A.gw += pnl; } else A.gl -= pnl; A.pnl += pnl; A.turn += b.stake; A.odds += b.odds; A.edge += b.edge; A.exp += b.stake * b.edge; if (clv != null) { A.clv += clv; A.clvN++; if (clv > 0) A.clvPos++; } }
      if (a.hist.length > 500) a.hist.length = 500;
      const dk = dayKey(t), d = a.days[dk] || (a.days[dk] = { p: 0, n: 0, w: 0 }); d.p += pnl; if (res !== 'void') { d.n++; if (pnl > 0) d.w++; }
      const ks = Object.keys(a.days); if (ks.length > 400) delete a.days[ks.sort()[0]];
      const cur = (a.curve.length ? a.curve[a.curve.length - 1] : 0) + pnl; a.curve.push(cur); if (a.curve.length > 300) a.curve.shift();
      const eq = stats(a).eq; a.peak = Math.max(a.peak, eq); a.maxDD = Math.max(a.maxDD, a.peak - eq);
      if (!a.shadow) {
        any = true;
        say('guard', res === 'void' ? `${b.home} – ${b.away}: kein Ergebnis gefunden → Wette ungültig, Einsatz ${eur(b.stake)} zurück.`
          : `${b.home} – ${b.away} ${score || ''}: ${b.label} ${res === 'won' ? `✅ GEWONNEN +${eur(pnl)}` : `❌ verloren −${eur(b.stake)}`}${clv != null ? ` · CLV ${pc(clv)}` : ''}.`, { s: SPORTS[b.sport], pnl });
      }
    }
    a.bets = left;
  }
  if (any) dirty = true;
}

/* ---------- Coach ---------- */
function coach() {
  const w = S[0], st = stats(w);
  if (st.n < 5) { say('coach', `Noch zu wenig abgerechnete Wetten (${st.n}) für eine Auswertung. Value Betting braucht Hunderte Wetten, bis man echte Aussagen treffen kann.`); return; }
  const parts = [`Bilanz nach ${st.n} Wetten: ${st.pnl >= 0 ? '+' : ''}${eur(st.pnl)}, ROI ${pc(st.roi)}, erwartet waren ${eur(st.expProfit)}.`];
  if (st.clv != null) parts.push(st.clv > 0 ? `Closing Line Value ${pc(st.clv)} (${Math.round(st.clvPos * 100)} % der Wetten schlagen die Schlussquote) – das ist das wichtigste Profi-Zeichen, dass die Wetten echten Wert haben.` : `CLV ${pc(st.clv)} – die Quoten bewegen sich eher gegen uns. Mindest-Vorteil erhöhen.`);
  if (st.pnl < 0 && st.expProfit > 0) parts.push('Minus trotz positivem Erwartungswert = Pech/Varianz. Das gleicht sich erst über viele Wetten aus.');
  const sh = S.slice(1).map(x => ({ x, s: stats(x) })).filter(o => o.s.n >= 10).sort((p, q) => q.s.roi - p.s.roi)[0];
  if (sh && sh.x.id !== w.strat && sh.s.roi > st.roi + 0.03) parts.push(`Schatten-Test: „${sh.x.name}“ liegt bei ROI ${pc(sh.s.roi)} (${sh.s.n} Wetten).`);
  say('coach', parts.join(' '));
}

/* ======================= DEMO-WELT ======================= */
const TEAMS = {
  soccer_germany_bundesliga: ['FC Bayern München', 'Borussia Dortmund', 'Bayer Leverkusen', 'RB Leipzig', 'VfB Stuttgart', 'Eintracht Frankfurt', 'SC Freiburg', 'VfL Wolfsburg', 'Borussia Mönchengladbach', 'Werder Bremen', '1. FC Union Berlin', 'TSG Hoffenheim', 'FC Augsburg', '1. FSV Mainz 05', '1. FC Heidenheim', 'FC St. Pauli', 'Hamburger SV', '1. FC Köln'],
  soccer_epl: ['Arsenal', 'Manchester City', 'Liverpool', 'Chelsea', 'Tottenham Hotspur', 'Newcastle United', 'Aston Villa', 'Manchester United', 'Brighton', 'West Ham United', 'Brentford', 'Crystal Palace', 'Fulham', 'Everton', 'Nottingham Forest', 'Wolverhampton'],
  soccer_uefa_champs_league: ['Real Madrid', 'FC Barcelona', 'FC Bayern München', 'Manchester City', 'Paris Saint-Germain', 'Inter Mailand', 'Arsenal', 'Borussia Dortmund', 'Atlético Madrid', 'Juventus', 'Benfica', 'PSV Eindhoven'],
  soccer_spain_la_liga: ['Real Madrid', 'FC Barcelona', 'Atlético Madrid', 'Athletic Bilbao', 'Real Sociedad', 'Villarreal', 'Real Betis', 'FC Sevilla', 'Valencia', 'Girona', 'Celta Vigo', 'Osasuna'],
  soccer_italy_serie_a: ['Inter Mailand', 'AC Mailand', 'Juventus', 'SSC Neapel', 'Atalanta', 'AS Rom', 'Lazio Rom', 'AC Florenz', 'FC Bologna', 'FC Turin', 'Udinese', 'Genua'],
  basketball_nba: ['Boston Celtics', 'Denver Nuggets', 'Oklahoma City Thunder', 'Milwaukee Bucks', 'Los Angeles Lakers', 'Golden State Warriors', 'New York Knicks', 'Dallas Mavericks', 'Phoenix Suns', 'Miami Heat', 'Cleveland Cavaliers', 'Minnesota Timberwolves'],
  americanfootball_nfl: ['Kansas City Chiefs', 'Philadelphia Eagles', 'Buffalo Bills', 'Baltimore Ravens', 'Detroit Lions', 'San Francisco 49ers', 'Green Bay Packers', 'Dallas Cowboys', 'Cincinnati Bengals', 'Miami Dolphins'],
  icehockey_nhl: ['Florida Panthers', 'Edmonton Oilers', 'Colorado Avalanche', 'New York Rangers', 'Dallas Stars', 'Vegas Golden Knights', 'Toronto Maple Leafs', 'Boston Bruins', 'Carolina Hurricanes', 'Winnipeg Jets'],
  tennis_atp: ['Jannik Sinner', 'Carlos Alcaraz', 'Alexander Zverev', 'Novak Djokovic', 'Taylor Fritz', 'Daniil Medvedev', 'Casper Ruud', 'Alex de Minaur', 'Holger Rune', 'Ben Shelton', 'Tommy Paul', 'Stefanos Tsitsipas'],
};
const LEAGUE = { soccer_germany_bundesliga: 'Bundesliga', soccer_epl: 'Premier League', soccer_uefa_champs_league: 'Champions League', soccer_spain_la_liga: 'La Liga', soccer_italy_serie_a: 'Serie A', basketball_nba: 'NBA', americanfootball_nfl: 'NFL', icehockey_nhl: 'NHL', tennis_atp: 'ATP Tour' };
const RATE = { soccer_germany_bundesliga: 5, soccer_epl: 5, soccer_uefa_champs_league: 3, soccer_spain_la_liga: 5, soccer_italy_serie_a: 5, basketball_nba: 9, americanfootball_nfl: 2, icehockey_nhl: 9, tennis_atp: 18 }; // Spiele pro Tag (wie in echt)
const DUR = { soccer: 115, basketball: 150, americanfootball: 200, icehockey: 160, tennis: 130 };
const SOFT = [['tipico_de', 'Tipico', 0.065], ['bet365', 'bet365', 0.05], ['bwin', 'Bwin', 0.055], ['interwetten', 'Interwetten', 0.075], ['unibet_eu', 'Unibet', 0.06], ['betano', 'Betano', 0.06], ['williamhill', 'William Hill', 0.065], ['winamax', 'Winamax', 0.05]];
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; };
const rnd = (a, b) => a + Math.random() * (b - a);
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const rating = n => (hash(n) - 0.5) * 2.4 + (/Bayern|Real Madrid|Manchester City|Arsenal|Celtics|Chiefs|Panthers|Sinner|Alcaraz|Barcelona|Liverpool|Leverkusen/.test(n) ? 0.8 : 0);

function simTrue(key, h, a) {
  const sp = sportOf(key), d = rating(h) - rating(a) + gauss() * 0.35 + (sp === 'tennis' ? 0 : 0.25);
  if (sp === 'soccer') {
    const pd = Math.max(0.17, 0.29 - 0.06 * Math.abs(d)), ph = (1 - pd) / (1 + Math.exp(-1.1 * d));
    return [ph, 1 - pd - ph, pd];
  }
  const ph = 1 / (1 + Math.exp(-(sp === 'tennis' ? 1.4 : 1.0) * d)); return [ph, 1 - ph];
}
function simSpawn(t) {
  for (const key in TEAMS) {
    if (!sportOn(sportOf(key))) continue;
    if (sportOf(key) === 'soccer' && !String(g.leagues).split(',').map(s => s.trim()).includes(key)) continue;
    const per = RATE[key] / 24 * ((t - (sim.lastSpawn || t)) / 3600000 || 0);
    let k = Math.floor(per) + (Math.random() < per % 1 ? 1 : 0);
    while (k-- > 0) {
      const T = TEAMS[key], h = T[Math.floor(Math.random() * T.length)]; let a = h; while (a === h) a = T[Math.floor(Math.random() * T.length)];
      const sp = sportOf(key), start = t + rnd(8, 52) * 3600000, tru = simTrue(key, h, a);
      const names = sp === 'soccer' ? [h, a, 'Draw'] : [h, a];
      // Fehler der Buchmacher: Pinnacle klein (wird bis Anstoß 0), Soft-Bücher größer und zufällig
      const err0 = names.map(() => gauss() * 0.02);
      const soft = SOFT.filter(() => Math.random() < 0.85).map(([k2, ti, m]) => ({ k: k2, ti, m: m + rnd(-0.01, 0.01), e: names.map(() => gauss() * 0.045) })); // echte Buchmacher liegen selten weit daneben
      sim.evs.push({ id: 'D' + Math.floor(t / 1000) + Math.floor(Math.random() * 1e6), key, sport: sp, league: LEAGUE[key], home: h, away: a, names, t: start, open: t, tru, err0, soft });
    }
  }
  sim.lastSpawn = t;
}
const nrm = v => { const c = v.map(x => Math.max(0.02, x)), s = c.reduce((p, q) => p + q, 0); return c.map(x => x / s); };
function simOdds(e, t) {
  const left = Math.max(0, Math.min(1, (e.t - t) / (e.t - e.open)));
  const pin = nrm(e.tru.map((p, i) => p * Math.exp(e.err0[i] * left))), po = withMargin(pin, 0.025);
  const books = { pinnacle: { title: 'Pinnacle', o: {} } };
  e.names.forEach((n, i) => books.pinnacle.o[n] = po[i]);
  for (const s of e.soft) {
    s.e = s.e.map(x => x * 0.9 + gauss() * 0.013); // Linien bewegen sich
    // Soft-Bücher folgen Pinnacle (nur etwas verzögert) – Fehler kommen v. a. aus Verzögerung + eigenem Rauschen
    const q = nrm(e.tru.map((p, i) => p * Math.exp(s.e[i] + e.err0[i] * left * 0.6))), so = withMargin(q, s.m);
    books[s.k] = { title: s.ti, o: {} }; e.names.forEach((n, i) => books[s.k].o[n] = Math.max(1.01, so[i]));
  }
  return { id: e.id, key: e.key, sport: e.sport, league: e.league, home: e.home, away: e.away, names: e.names, t: e.t, books, tru: e.tru };
}
function simScore(e, w) {
  const sp = e.sport, hw = w === e.home, dr = w === 'Draw';
  if (sp === 'soccer') { if (dr) { const x = Math.floor(Math.random() * 3); return `${x}:${x}`; } const a = 1 + Math.floor(Math.random() * 3), b = Math.floor(Math.random() * a); return hw ? `${a}:${b}` : `${b}:${a}`; }
  if (sp === 'tennis') { const l = Math.random() < 0.45 ? 1 : 0; return hw ? `2:${l}` : `${l}:2`; }
  const base = { basketball: [100, 125], americanfootball: [17, 31], icehockey: [2, 5] }[sp], hi = Math.round(rnd(...base)), lo = hi - (sp === 'icehockey' ? 1 + Math.floor(Math.random() * 2) : sp === 'basketball' ? 2 + Math.floor(Math.random() * 14) : 3 + Math.floor(Math.random() * 10));
  return hw ? `${hi}:${lo}` : `${lo}:${hi}`;
}
function simStart() {
  if (!sim) sim = { t: now0(), evs: [], lastSpawn: 0, nextScan: 0, coachT: 0 };
  if (!sim.lastSpawn) { sim.lastSpawn = sim.t - 30 * 3600000; simSpawn(sim.t); }
  const away = sim.realLast ? now0() - sim.realLast : 0;
  say('scout', `Demo-Welt geöffnet: ${sim.evs.length} Spiele in den nächsten 2 Tagen. Tempo ${g.demoSpeed}× (1 Sekunde = ${spdLabel()}).`);
  if (away > 5000) catchUp(away);
  let last = now0();
  timers.push(setInterval(() => {
    const r = now0(), dt = r - last; last = r; sim.realLast = r;
    if (dt > 5000) catchUp(dt); // App war im Hintergrund / Handy gesperrt → verpasste Zeit nachholen
    else simTick(sim.t + dt * Math.max(1, +g.demoSpeed || 1) * 60);
  }, 250));
}
// Hintergrund: Browser pausieren Apps im Hintergrund. Beim Zurückkommen rechnet der Bot die verpasste Zeit im Schnelldurchlauf nach.
const MAXCATCH = 7 * 86400000;
function catchUp(realMs) {
  const want = realMs * Math.max(1, +g.demoSpeed || 1) * 60, simMs = Math.min(want, MAXCATCH), target = sim.t + simMs;
  const W = S[0], n0 = W.agg.n, p0 = W.agg.pnl, b0 = W.bets.length, lim0 = Object.keys(W.lim || {}).length;
  QUIET = true;
  try { while (sim.t < target) simTick(Math.min(target, sim.t + 15 * 60000)); } finally { QUIET = false; }
  const n = W.agg.n - n0, p = W.agg.pnl - p0, h = simMs / 3600000, nl = Object.keys(W.lim || {}).length - lim0;
  const dur = realMs >= 3600000 ? `${(realMs / 3600000).toFixed(1).replace('.', ',')} Std.` : `${Math.round(realMs / 60000)} Min.`;
  say('coach', `Willkommen zurück! Du warst ${dur} weg – der Bot hat ${h >= 48 ? Math.round(h / 24) + ' Demo-Tage' : Math.round(h) + ' Demo-Stunden'} nachgeholt${want > MAXCATCH ? ' (max. 7 Tage am Stück)' : ''}: ${n} Wetten abgerechnet (${p >= 0 ? '+' : '−'}${eur(Math.abs(p))}), jetzt ${W.bets.length} offen${nl > 0 ? `, ${nl} neue${nl > 1 ? '' : 's'} Buchmacher-Limit` : ''}.`, { force: true, pnl: n ? p : undefined });
  dirty = true;
}
const spdLabel = () => { const m = Math.max(1, +g.demoSpeed || 1); return m >= 1440 ? `${(m / 1440).toLocaleString('de-DE')} Tag` : m >= 60 ? `${(m / 60).toLocaleString('de-DE')} Std.` : `${m} Min.`; };
function simTick(t) {
  const prevDay = dayKey(sim.t); sim.t = t;
  if (t - sim.lastSpawn > 3600000) simSpawn(t);
  // Spiele abrechnen
  const done = sim.evs.filter(e => t >= e.t + DUR[e.sport] * 60000);
  for (const e of done) {
    const r = Math.random(); let acc = 0, w = e.names[e.names.length - 1];
    for (let i = 0; i < e.tru.length; i++) { acc += e.tru[i]; if (r < acc) { w = e.names[i]; break; } }
    settle(e.id, w, simScore(e, w), t);
  }
  if (done.length) sim.evs = sim.evs.filter(e => !done.includes(e));
  // Scan alle 30 Spielminuten
  if (t >= sim.nextScan) {
    sim.nextScan = t + 30 * 60000;
    const evs = sim.evs.filter(e => e.t > t).map(e => analyze(simOdds(e, t)));
    scanDone(evs, t, true);
  }
  if (t - sim.coachT > 12 * 3600000) { sim.coachT = t; if (sim.coachT && S[0].hist.length) coach(); }
  if (dayKey(t) !== prevDay) say('scout', `Neuer Tag: ${new Date(t).toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit' })} · ${sim.evs.filter(e => e.t > t).length} Spiele angesetzt.`);
  dirty = true;
}

/* ---------- Gemeinsam: Scan auswerten ---------- */
function scanDone(evs, t, demo) {
  trackClose(evs, t);
  evaluate([...evs].sort((a, b) => Math.max(...(b.edges || [-1]).map(x => x ?? -1)) - Math.max(...(a.edges || [-1]).map(x => x ?? -1))), t);
  const v = [];
  for (const e of evs) if (e.edges) e.edges.forEach((x, i) => { if (x != null && x > 0 && e.best[i]) v.push({ ev: e.id, sport: e.sport, league: e.league, home: e.home, away: e.away, start: e.t, label: outLabel(e, e.names[i]), pick: e.names[i], odds: e.best[i].odds, eff: e.best[i].eff, tax: e.best[i].tax, book: e.best[i].book, fairOdds: 1 / e.fair[i], edge: x, ref: e.ref, nBooks: e.nBooks }); });
  v.sort((a, b) => b.edge - a.edge); VAL = v.slice(0, 60);
  const nV = v.filter(x => x.edge >= S[0].cfg.minEdge / 100).length;
  LV.events = evs.length; LV.lastScanT = t;
  const W = S[0];
  if (!demo || !W.lastScanMsg || t - W.lastScanMsg > 6 * 3600000) {
    W.lastScanMsg = t;
    say('scout', `Scan fertig: ${evs.length} Spiele, ${evs.reduce((s, e) => s + e.nBooks, 0)} Quoten-Zeilen von Buchmachern verglichen.`);
    if (evs.length) say('analyst', nV ? `${nV} Wetten mit mind. ${W.cfg.minEdge} % Vorteil gefunden. Beste: ${v[0].label} @ ${of(v[0].odds)} (${pc(v[0].edge)}).` : `Keine Quote liegt ${W.cfg.minEdge} % über der fairen Quote – die Buchmacher sind gerade effizient. Geduld ist Teil der Strategie.`);
  }
  dirty = true;
}

/* ======================= LIVE (The Odds API) ======================= */
const API = 'https://api.the-odds-api.com/v4';
async function get(path) {
  const sep = path.includes('?') ? '&' : '?';
  const r = await opt.fetch(`${API}${path}${sep}apiKey=${encodeURIComponent(g.apiKey)}`);
  const rem = r.headers && r.headers.get('x-requests-remaining'), used = r.headers && r.headers.get('x-requests-used');
  if (rem != null) LV.credits = +rem; if (used != null) LV.used = +used;
  if (r.status === 401) { LV.noData = 'auth'; throw new Error('API-Key ungültig'); }
  if (r.status === 429 || r.status === 402) { LV.noData = 'quota'; throw new Error('Credits aufgebraucht'); }
  if (!r.ok) throw new Error('HTTP ' + r.status);
  if (rem == null) LV.used = (LV.used || 0) + (/\/odds/.test(path) ? 1 : /scores/.test(path) ? 2 : 0);
  return r.json();
}
function liveKeys(list) {
  const lg = String(g.leagues).split(',').map(s => s.trim()).filter(Boolean);
  return list.filter(s => s.active && !s.has_outrights && sportOn(sportOf(s.key)) && (sportOf(s.key) !== 'soccer' || lg.includes(s.key))
    && (sportOf(s.key) !== 'basketball' || s.key === 'basketball_nba') && (sportOf(s.key) !== 'americanfootball' || s.key === 'americanfootball_nfl') && (sportOf(s.key) !== 'icehockey' || s.key === 'icehockey_nhl'));
}
async function liveScan(manual) {
  if (LV.scanning || MODE !== 'live') return;
  if (!g.apiKey) { LV.noData = 'key'; dirty = true; return; }
  LV.scanning = true; LV.noData = null;
  try {
    const sports = await get('/sports');
    const keys = liveKeys(sports); LV.keys = keys.length;
    say('scout', `${manual ? 'Manueller Scan' : 'Scan'}: ${keys.length} Ligen/Turniere aktiv – lade Quoten (kostet ${keys.length} Credits)…`);
    const evs = [];
    for (const s of keys) {
      const data = await get(`/sports/${s.key}/odds?regions=eu&markets=h2h&oddsFormat=decimal&dateFormat=unix`);
      for (const d of data) {
        const books = {}; let names = null;
        for (const bk of d.bookmakers || []) {
          const m = (bk.markets || []).find(x => x.key === 'h2h'); if (!m) continue;
          books[bk.key] = { title: bk.title, o: {} }; m.outcomes.forEach(o => books[bk.key].o[o.name] = o.price);
          if (!names || m.outcomes.length > names.length) names = m.outcomes.map(o => o.name);
        }
        if (!names) continue;
        names.sort((a, b) => (a === d.home_team ? -1 : b === d.home_team ? 1 : a === d.away_team ? -1 : b === d.away_team ? 1 : 0));
        evs.push(analyze({ id: d.id, key: d.sport_key, sport: sportOf(d.sport_key), league: s.title || d.sport_title, home: d.home_team, away: d.away_team, names, t: d.commence_time * 1000, books }));
      }
    }
    LV.lastScan = now0(); LV.nextScan = LV.lastScan + g.refreshMin * 60000;
    scanDone(evs, now0(), false);
  } catch (e) {
    say('scout', `Scan fehlgeschlagen: ${e.message}${LV.noData === 'quota' ? ' – Monats-Credits verbraucht. Nächsten Monat geht es weiter (oder Demo nutzen).' : /fetch|network|Failed/i.test(e.message) ? ' (keine Verbindung?)' : ''}`);
    LV.nextScan = now0() + 15 * 60000;
  }
  LV.scanning = false; dirty = true;
}
async function liveSettle() {
  const t = now0(), due = {};
  for (const a of S) for (const b of a.bets) if (t > b.start + (DUR[b.sport] || 150) * 60000 + 30 * 60000) due[b.key] = true;
  const keys = Object.keys(due); if (!keys.length || !g.apiKey) return;
  for (const k of keys) {
    try {
      const data = await get(`/sports/${k}/scores?daysFrom=3&dateFormat=unix`);
      for (const d of data) {
        if (!d.completed || !d.scores) continue;
        const sc = {}; d.scores.forEach(s => sc[s.name] = parseFloat(s.score));
        const h = sc[d.home_team], a = sc[d.away_team]; if (!(h >= 0) || !(a >= 0)) continue;
        const w = h > a ? d.home_team : a > h ? d.away_team : 'Draw';
        settle(d.id, w, `${h}:${a}`, t);
      }
    } catch (e) { say('guard', `Ergebnisse konnten nicht geladen werden: ${e.message}`); }
  }
  // Nach 4 Tagen ohne Ergebnis: ungültig (Einsatz zurück)
  for (const a of S) for (const b of [...a.bets]) if (t > b.start + 4 * 86400000) settle(b.ev, null, '', t);
}
function liveStart() {
  if (!g.apiKey) { LV.noData = 'key'; say('scout', 'Für Live-Quoten fehlt der API-Key von the-odds-api.com (kostenlos, 500 Credits/Monat). Eintragen unter Einstellungen → Quoten-Daten.'); }
  else say('scout', `Live-Modus: Quoten von the-odds-api.com, Scan alle ${g.refreshMin >= 60 ? g.refreshMin / 60 + ' Std' : g.refreshMin + ' Min'}.`);
  if (!LV.lastScan || now0() >= LV.lastScan + g.refreshMin * 60000) LV.nextScan = now0(); else LV.nextScan = LV.lastScan + g.refreshMin * 60000;
  const away = LV.realLast ? now0() - LV.realLast : 0;
  if (away > 10 * 60000) say('coach', `Willkommen zurück! Du warst ${away >= 3600000 ? (away / 3600000).toFixed(1).replace('.', ',') + ' Std.' : Math.round(away / 60000) + ' Min.'} weg. Ich hole jetzt die Ergebnisse der offenen Wetten${now0() >= LV.nextScan ? ' und scanne neue Quoten' : ''}.`, { force: true });
  LV.settleT = 0;
  const loop = () => {
    const t = now0(); LV.realLast = t; dirty = true;
    if (t >= LV.nextScan && g.apiKey) liveScan(false);
    if (t - LV.settleT > 60 * 60000) { LV.settleT = t; liveSettle(); }
    if (t - LV.coachT > 3 * 3600000) { if (LV.coachT) coach(); LV.coachT = t; }
  };
  loop(); timers.push(setInterval(loop, 30000));
}

/* ---------- Steuerung ---------- */
function start(m) {
  stop(true);
  if (m === 'demo') { if (curAcc !== 'demo') switchAcc('demo'); MODE = 'demo'; simStart(); }
  else if (m === 'live') { if (curAcc !== 'live') switchAcc('live'); MODE = 'live'; liveStart(); }
  dirty = true;
}
function stop(silent) {
  timers.forEach(clearInterval); timers = [];
  if (!silent) { if (sim) sim.realLast = 0; LV.realLast = 0; }
  if (MODE !== 'off' && !silent) say('scout', 'Bot gestoppt. Offene Wetten bleiben bestehen und werden beim nächsten Start abgerechnet.');
  MODE = 'off'; persist();
}
function switchAcc(k) { curAcc = k; S = ACC[k] = norm(ACC[k] || [freshW()]); resetTeam(); }

function num(v, d) { const x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? x : d; }
function handle(url, d = {}) {
  if (url === '/api/config') {
    if (d.g) {
      const oldSp = g.demoSpeed;
      for (const k in d.g) if (k in G0) g[k] = typeof G0[k] === 'string' ? String(d.g[k]).trim() : num(d.g[k], g[k]);
      g.demoSpeed = Math.min(1440, Math.max(1, g.demoSpeed)); g.refreshMin = Math.max(30, g.refreshMin); g.hoursAhead = Math.min(168, Math.max(2, g.hoursAhead));
      if (MODE === 'demo' && g.demoSpeed !== oldSp) say('scout', `Demo-Tempo: ${g.demoSpeed}× (1 Sekunde = ${spdLabel()}).`);
      if (MODE === 'live' && 'apiKey' in d.g && g.apiKey) { LV.noData = null; LV.nextScan = now0(); }
    }
    if (d.cfg) { const w = S[0]; for (const k in d.cfg) if (k in B) w.cfg[k] = num(d.cfg[k], w.cfg[k]); w.cfgs[w.strat] = w.cfg; }
  } else if (url === '/api/strategy') {
    const w = S[0]; if (PRE.find(p => p.id === d.strat)) { w.strat = d.strat; bindW(w); say('coach', `Strategie gewechselt auf „${w.name}“.`); }
  } else if (url === '/api/default') {
    const w = S[0]; w.cfgs[w.strat] = { ...PRE.find(p => p.id === w.strat).cfg }; bindW(w);
  } else if (url === '/api/reset') {
    const w = S[0]; S = ACC[curAcc] = norm([freshW(w.strat, w.cfgs)]); resetTeam();
    if (curAcc === 'demo') { sim = null; if (MODE === 'demo') { timers.forEach(clearInterval); timers = []; simStart(); } }
    say('coach', `Konto zurückgesetzt: ${eur(g.start)} Spielgeld, alle Wetten und Statistiken gelöscht.`);
  } else if (url === '/api/acc') {
    if (MODE === 'off' && (d.acc === 'demo' || d.acc === 'live')) switchAcc(d.acc);
  } else if (url === '/api/scan') {
    if (MODE === 'live') liveScan(true); else if (MODE === 'demo' && sim) sim.nextScan = 0;
  }
  dirty = true; persist();
}

function snapshot() {
  const t = now(), W = S[0], st = stats(W);
  const shadows = S.slice(1).map(a => ({ id: a.id, name: a.name, stats: stats(a), maxDD: a.maxDD }));
  const upcoming = MODE === 'demo' || curAcc === 'demo' ? (sim ? sim.evs.filter(e => e.t > t).length : 0) : LV.events || 0;
  const vNow = VAL.filter(v => v.start > t), vMin = vNow.filter(v => v.edge >= W.cfg.minEdge / 100);
  const agents = {
    scout: { lines: [['list', `${upcoming} Spiele im Blick`], ['clock', LV.lastScanT || (sim && sim.nextScan) ? `Scan ${MODE === 'demo' ? 'alle 30 Spiel-Min.' : 'alle ' + (g.refreshMin >= 60 ? g.refreshMin / 60 + ' Std.' : g.refreshMin + ' Min.')}` : 'Wartet auf Start'], ['coins', curAcc === 'live' ? (LV.credits != null ? `${LV.credits} Credits übrig` : `${LV.used || 0} Credits genutzt`) : 'Demo: unbegrenzt']] },
    analyst: { lines: [['brain', `${vMin.length} Value-Chancen`], ['trend', vNow.length ? `Bester Vorteil ${pc(vNow[0].edge)}` : 'Noch kein Scan'], ['check', g.ref === 'pinnacle' ? 'Referenz: Pinnacle' : 'Referenz: Konsens']] },
    risk: { lines: [['shield', `${W.cfg.kelly} % Kelly`], ['coins', `Max. ${W.cfg.maxStakePct} % je Wette`], ['acct', `Bankroll ${eur(st.eq)}`]] },
    trader: { lines: [['slot', `${W.bets.length} offene Wetten`], ['coins', `Im Spiel ${eur(st.openSt)}`], ['up', `${st.n} Wetten abgerechnet`]] },
    guard: { lines: [['check', `${st.won} gewonnen`], ['x', `${st.lost} verloren`], ['trend', `${st.pnl >= 0 ? '+' : '−'}${eur(Math.abs(st.pnl))}`, st.pnl]] },
    coach: { lines: [['trend', st.clv != null ? `CLV ${pc(st.clv)}` : 'CLV: noch keine Daten', st.clv], ['brain', `ROI ${st.n ? pc(st.roi) : '–'}`, st.n ? st.roi : null], ['alert', st.n < 100 ? `${st.n}/100 Wetten bis zur 1. Aussage` : 'Genug Daten für Aussagen']] },
  };
  for (const a of AGN) { agents[a].last = AGS[a].last; agents[a].spark = AGS[a].spark; }
  return {
    app: 'wettbot', ver: VER, mode: MODE, acct: curAcc, epoch, t,
    clock: { label: MODE === 'demo' && sim ? `Demo-Zeit ${fmtT(sim.t)}` : MODE === 'live' ? (LV.scanning ? 'Scannt Quoten…' : LV.lastScan ? `Letzter Scan ${new Date(LV.lastScan).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} · nächster ${new Date(LV.nextScan).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : 'Live') : '', day: dayKey(t) },
    noData: curAcc === 'live' ? (g.apiKey ? LV.noData : 'key') : null,
    credits: { rem: LV.credits, used: LV.used, keys: LV.keys, perMonth: Math.round((LV.keys || 8) * 1440 / g.refreshMin * 30) },
    g, G0, B, PRE: PRE.map(p => ({ id: p.id, name: p.name, desc: p.desc, risk: p.risk, cfg: p.cfg })), SPORTS,
    W: { strat: W.strat, name: W.name, cfg: W.cfg, books: Object.entries(W.bk || {}).map(([k, v]) => ({ k, ...v, lim: (W.lim || {})[k] || 0 })).sort((x, y) => y.n - x.n), stats: st, maxDD: W.maxDD, bets: [...W.bets].sort((a, b) => a.start - b.start), hist: W.hist.slice(0, 150), days: W.days, curve: W.curve, paused: g.dayLoss > 0 && st.today <= -g.dayLoss },
    shadows, agents, ev: EV.slice(-150),
    value: vNow.slice(0, 40).map(v => ({ ...v, taken: W.bets.some(b => b.ev === v.ev && b.pick === v.pick) })),
  };
}

return { start, stop, snapshot, handle, flush: persist, get mode() { return MODE; } };
}
if (typeof module !== 'undefined') module.exports = { createEngine };
