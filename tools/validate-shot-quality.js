#!/usr/bin/env node
/* Team defense and shot quality (engine version 23; scripts/shot-quality.js, shotQuality() in
   game-engine.js, HDCoaches.defenseSystem). Plays full seasons of seeded leagues at version 23 (and
   version 22 on the same games) and checks:
   A. calibration: the league shoots as at version 22 (FG%, 3P%, TS, points, free throws, blocks,
      turnovers, three-point share), stars still stand out (85+ rated: TS 1.5+ points above the
      league; a 25+ PPG scoring leader);
   B. contest levels: every shot at 23 has one (q 0 wide open … 3 heavily contested; heaves none),
      shares per shot group in believable bands, the make chance falls with each level, three-point
      makes by level near the NBA's tracking bands (closest defender: wide open ~39%, very tight ~27%);
   C. team defense drives it: over a season, the defense on the floor (the five's Perimeter / Interior
      Defense, per shot) tracks the open looks a team allows (r ≤ −0.6) and the points per shot it
      allows (r ≤ −0.3); the five best defenses allow 8+ points fewer open looks than the five worst;
      the spread stays believable (no team under 35% or over 75% open looks allowed);
   D. the five on the floor, not the roster: within each team, its better defensive units allow fewer
      open looks than its weaker ones, and sitting a strong defense's two best defenders (injured: the
      rotation covers) gives its opponents more open looks in the same games;
   E. breakdowns: every kind happens, every breakdown leaves its shooter wide open on the next shot
      and names that shot's defender, poor defenses break down far more often than good ones, and the
      best defenses still do now and then;
   F. ratings, strategy and fatigue matter (controlled, the same games): better defenders, a better
      defensive coach, fresh legs and each scheme move the looks the way they claim (Protect the Paint:
      tighter inside, looser threes; Protect the Perimeter: the reverse; Aggressive Help: more wide-open
      kick-outs, tighter drives; Stay Home: tighter catch-and-shoot, looser drives; Switch-Heavy: far
      more switches), and no scheme breaks the league (points per shot within 4%);
   G. offense counts too: a sharper offense (passing, IQ, shooting) gets more open looks against the
      same defense; elite offenses still get open looks against elite defenses, and poor offenses do
      not get the open looks elite ones get against the same poor defenses;
   H. no double counting: the defense reaches the make chance only through the contest level. With
      the same games and offense, stronger defenders lower FG% only as far as their tighter contest
      mix predicts (the weaker defense's make rates per level and shot group, reweighted); across the
      seasons, at each level and shot group, good defenses never sit below poor
      ones at a level (the looks that beat a good defense are, if anything, the better ones) while
      allowing 6+ points fewer open looks; the source agrees (no defender rating or coaches'
      multiplier in the version 23 make chance, no overall rating anywhere in the contest model);
   I. versions and coaches: a version 22 game replays identically with no contest levels or
      breakdowns, a version 23 game is deterministic, restores identically from its snapshot and
      differs from 22; every head coach has a scheme, the snapshot carries it, all six exist.
   node tools/validate-shot-quality.js [games=1230] [leagues=3]   (~3–4 min) */
'use strict';
var path = require('path'), fs = require('fs');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var C = require(R + '/scripts/coaches.js');
var SQ = require(R + '/scripts/shot-quality.js');
var PB = require(R + '/scripts/play-by-play.js');
var Season = require(R + '/scripts/season.js');
var V = 23;
var N = Number(process.argv[2]) || 1230, NL = Number(process.argv[3]) || 3;
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function f(x, d) { return x == null || !isFinite(x) ? '—' : x.toFixed(d == null ? 1 : d); }
function pct(x) { return f(100 * x); }
function corr(x, y) {
  var n = x.length, mx = x.reduce(function (a, b) { return a + b; }, 0) / n, my = y.reduce(function (a, b) { return a + b; }, 0) / n, sxy = 0, sx = 0, sy = 0;
  for (var i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sx += (x[i] - mx) * (x[i] - mx); sy += (y[i] - my) * (y[i] - my); }
  return sxy / Math.sqrt(sx * sy);
}
function league(seed) {
  var save = D.createDynasty({ leagueName: 'Shot Quality Check', gmName: 'Shot Quality Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed }, F);
  return { save: save, games: save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N) };
}
var SHOT = { shot: 1, shotFouled: 1 };
function unitDef(st, d, five) { return five.reduce(function (a, i) { var p = st.teams[d].players[i].a; return a + (p.perimeterDefense + p.interiorDefense) / 2; }, 0) / five.length; }
function kickTo(ev, j, e) {            // the shot's last pass, if it was a kick-out to the shooter
  for (var k = j - 1; k >= 0 && ev[k].pos === e.pos; k--) if (ev[k].t === 'pass') return ev[k].p2 === e.p1 && ev[k].k === 'kickout';
  return false;
}

/* Plays one game, step by step, recording for every shot the five defenders on the floor. mut(st) may
   change the game state before it starts (controlled experiments). -> { st, shots: [{ e, j, d, unit }] } */
function play(save, g, v, mut) {
  var st = E.create(save, g); st.v = v;
  if (mut) mut(st);
  var shots = [];
  while (!st.done) {
    var on = st.on.map(function (x) { return x.slice(); }), n0 = st.events.length;
    E.step(st);
    for (var j = n0; j < st.events.length; j++) {
      var e = st.events[j];
      if (e.t === 'sub') { var a = e.p1.split(':'), b = e.p2.split(':'), s = on[+a[0]].indexOf(+b[1]); if (s !== -1) on[+a[0]][s] = +a[1]; }
      if (SHOT[e.t]) { var d = 1 - e.tm; shots.push({ e: e, j: j, d: d, unit: unitDef(st, d, on[d]) }); }
    }
  }
  return { st: st, shots: shots };
}
function blank() { return { n: 0, q: [0, 0, 0, 0], fga: 0, pts: 0 }; }
function addShot(o, s) { var e = s.e; if (e.q == null) return; o.n++; o.q[e.q]++; if (e.t === 'shot') { o.fga++; o.pts += e.pts; } }
function openShare(o) { return o.n ? (o.q[0] + o.q[1]) / o.n : null; }
function contested(o) { return o.n ? (o.q[2] + o.q[3]) / o.n : null; }

/* --- A–E, H: full seasons ------------------------------------------------------------- */
var leagues = ['shot-quality-1', 'shot-quality-2', 'shot-quality-3', 'shot-quality-4', 'shot-quality-5'].slice(0, NL).map(league);
var POOL = { byLevel: {}, levelDef: {}, eo: blank(), ed: blank(), pp: blank(), ep: blank() };
var cal = null, firstGame = null, brkKinds = {}, brkBad = 0, brkN = 0, brkNoShot = 0, shotsNoQ = 0, heaveQ = 0, textBad = 0;
var withinGap = [], lineupOpp = [];
console.log('Team defense and shot quality — ' + leagues.length + ' league season(s) of ' + N + ' games, engine v' + V);
leagues.forEach(function (L, li) {
  var save = L.save, T = {}, offRate = {}; L.recs = [];
  save.teams.forEach(function (t) { T[t.id] = blank(); T[t.id].brk = 0; T[t.id].g = 0; T[t.id].unitSum = 0; T[t.id].units = []; offRate[t.id] = blank(); });
  var box = { 23: { pts: 0, fga: 0, fg: 0, tp: 0, tpa: 0, fta: 0, tov: 0, blk: 0, g: 0 }, 22: { pts: 0, fga: 0, fg: 0, tp: 0, tpa: 0, fta: 0, tov: 0, blk: 0, g: 0 } };
  var plStats = {};
  L.games.forEach(function (g, gi) {
    var r = play(save, g, V), st = r.st, ev = st.events;
    if (li === 0 && gi === 0) firstGame = g;
    [0, 1].forEach(function (t) { T[st.teams[t].id].g++; });
    r.shots.forEach(function (s) {
      var e = s.e, dt = st.teams[s.d].id, ot = st.teams[e.tm].id;
      if (e.z === 'heave') { if (e.q != null) heaveQ++; return; }
      if (e.q == null) { shotsNoQ++; return; }
      addShot(T[dt], s); addShot(offRate[ot], s); T[dt].unitSum += s.unit; T[dt].units.push({ u: s.unit, q: e.q });
      // make chance by level and shot group, against good / poor defenses (H) — set after the season
      var grp = SQ.group(e.z);
      var bl = POOL.byLevel[grp] || (POOL.byLevel[grp] = [[0, 0], [0, 0], [0, 0], [0, 0]]);
      if (e.t === 'shot') { bl[e.q][0]++; if (e.r) bl[e.q][1]++; }
      L.recs.push([dt, ot, grp + e.q, e.t === 'shot' ? (e.r ? 1 : 0) : -1, e.q, e.t === 'shot' ? e.pts : 0]);
    });
    // breakdowns: the shooter's next shot is wide open and names the defender at fault
    ev.forEach(function (e, j) {
      if (e.t !== 'brk') return;
      brkN++; brkKinds[e.k] = (brkKinds[e.k] || 0) + 1; T[st.teams[1 - e.tm].id].brk++;
      var nx = null;
      for (var k = j + 1; k < ev.length && ev[k].pos === e.pos; k++) if (SHOT[ev[k].t] || ev[k].t === 'tov') { nx = ev[k]; break; }
      if (!nx || nx.t === 'tov') brkNoShot++;
      else if (nx.p1 !== e.p2 || nx.q !== 0 || (e.p1 && nx.df !== e.p1)) brkBad++;
      var ctx = { name: function (k2) { var p = String(k2).split(':'); return st.teams[+p[0]].players[+p[1]].short; }, team: function (t) { return { name: st.teams[t].name }; } };
      var tx = PB.describe(e, ctx).text;
      var named = [e.p1, e.p2, e.p3].filter(Boolean).some(function (k2) { return tx.indexOf(ctx.name(k2)) !== -1; });
      if (!tx || /undefined|\{|\bnull\b/.test(tx) || !named) textBad++;
    });
    // the box, at 23 and (first league) at 22 on the same game
    var add = function (B, s2) { B.g++; s2.stats.forEach(function (side) { side.forEach(function (x) { B.pts += x.pts; B.fga += x.fga; B.fg += x.fg; B.tp += x.tp; B.tpa += x.tpa; B.fta += x.fta; B.tov += x.tov; B.blk += x.blk; }); }); };
    add(box[23], st);
    st.stats.forEach(function (side, t) { side.forEach(function (x, i) { var p = st.teams[t].players[i], q = plStats[p.id] || (plStats[p.id] = { ovr: p.ovr, pts: 0, fga: 0, fta: 0, gp: 0 }); q.pts += x.pts; q.fga += x.fga; q.fta += x.fta; if (x.sec > 0) q.gp++; }); });
    if (li === 0) { var o = E.create(save, g); o.v = 22; E.run(o, 'end'); add(box[22], o); }
  });
  var teams = save.teams.map(function (t) { var o = T[t.id]; return { id: t.id, def: o.unitSum / o.n, open: openShare(o), ppa: o.pts / o.fga, brk: o.brk / o.g, units: o.units, o: o }; });
  var cOpen = corr(teams.map(function (x) { return x.def; }), teams.map(function (x) { return x.open; }));
  var cPpa = corr(teams.map(function (x) { return x.def; }), teams.map(function (x) { return x.ppa; }));
  var sorted = teams.slice().sort(function (a, b) { return b.def - a.def; }), top = sorted.slice(0, 5), bot = sorted.slice(-5);
  var avg = function (arr, k) { return arr.reduce(function (a, x) { return a + x[k]; }, 0) / arr.length; };
  var opens = teams.map(function (x) { return x.open; });
  console.log('  league ' + (li + 1) + ': open looks allowed ' + pct(Math.min.apply(null, opens)) + '–' + pct(Math.max.apply(null, opens)) + '%; five best defenses ' + pct(avg(top, 'open')) +
    '% (' + f(avg(top, 'brk'), 2) + ' breakdowns a game), five worst ' + pct(avg(bot, 'open')) + '% (' + f(avg(bot, 'brk'), 2) + ')');
  ok(cOpen <= -0.6, 'C league ' + (li + 1) + ': the defense on the floor tracks the open looks a team allows (r = ' + f(cOpen, 2) + ')');
  ok(cPpa <= -0.3, 'C league ' + (li + 1) + ': … and the points per shot it allows (r = ' + f(cPpa, 2) + ')');
  ok(avg(bot, 'open') - avg(top, 'open') >= 0.08, 'C league ' + (li + 1) + ': the five best defenses allow ' + pct(avg(bot, 'open') - avg(top, 'open')) + ' points fewer open looks than the five worst (8+)');
  ok(Math.min.apply(null, opens) >= 0.35 && Math.max.apply(null, opens) <= 0.75, 'C league ' + (li + 1) + ': a believable spread (every team allows 35–75% open looks)');
  ok(avg(bot, 'brk') >= 1.3 * avg(top, 'brk') && teams.every(function (x) { return x.brk > 0; }), 'E league ' + (li + 1) + ': poor defenses break down far more often (' + f(avg(bot, 'brk'), 2) + ' vs ' + f(avg(top, 'brk'), 2) + ' a game), and every defense still does sometimes');
  // D: within each team, its better units vs its weaker ones (terciles of its own units)
  teams.forEach(function (x) {
    var us = x.units.slice().sort(function (a, b) { return a.u - b.u; }), k = Math.floor(us.length / 3);
    if (us[us.length - 1].u - us[0].u < 3) return;
    var lo = us.slice(0, k), hi = us.slice(-k), op = function (a) { return a.filter(function (z) { return z.q <= 1; }).length / a.length; };
    withinGap.push(op(lo) - op(hi));
  });
  // H: make chance at a level against good vs poor defenses (terciles by defense on the floor)
  var tdef = {}; teams.forEach(function (x) { tdef[x.id] = x.def; });
  var defs = teams.map(function (x) { return x.def; }).sort(function (a, b) { return a - b; }), lo3 = defs[Math.floor(defs.length / 3)], hi3 = defs[Math.floor(2 * defs.length / 3)];
  POOL.leagues = (POOL.leagues || []).concat([{ save: save, recs: L.recs, tdef: tdef, lo3: lo3, hi3: hi3, offRate: offRate }]);
  if (li === 0) {
    var a = box[23], b = box[22], per = function (B, k) { return B[k] / B.g / 2; }, ts = function (B) { return B.pts / (2 * (B.fga + 0.44 * B.fta)); };
    cal = { a: a, b: b };
    console.log('  league 1, v23 vs v22: ' + f(per(a, 'pts')) + ' / ' + f(per(b, 'pts')) + ' pts, FG ' + pct(a.fg / a.fga) + ' / ' + pct(b.fg / b.fga) + ', 3P ' + pct(a.tp / a.tpa) + ' / ' + pct(b.tp / b.tpa) +
      ', TS ' + pct(ts(a)) + ' / ' + pct(ts(b)) + ', FTA ' + f(per(a, 'fta')) + ' / ' + f(per(b, 'fta')) + ', BLK ' + f(per(a, 'blk')) + ' / ' + f(per(b, 'blk')) + ', TOV ' + f(per(a, 'tov')) + ' / ' + f(per(b, 'tov')));
    ok(Math.abs(a.fg / a.fga - b.fg / b.fga) <= 0.006 && Math.abs(a.tp / a.tpa - b.tp / b.tpa) <= 0.007 && Math.abs(ts(a) - ts(b)) <= 0.006, 'A FG%, 3P% and TS within 0.6–0.7 points of version 22');
    ok(Math.abs(per(a, 'pts') - per(b, 'pts')) <= 1.5 && Math.abs(per(a, 'fta') - per(b, 'fta')) <= 1 && Math.abs(per(a, 'blk') - per(b, 'blk')) <= 0.5 && Math.abs(per(a, 'tov') - per(b, 'tov')) <= 0.3,
      'A points (±1.5), free throws (±1), blocks (±0.5) and turnovers (±0.3) per team-game as at version 22');
    ok(Math.abs(a.tpa / a.fga - b.tpa / b.fga) <= 0.01, 'A the three-point share of attempts holds (' + pct(a.tpa / a.fga) + '% / ' + pct(b.tpa / b.fga) + '%)');
    var lgTs = ts(a), stars = Object.keys(plStats).map(function (k) { return plStats[k]; }).filter(function (q) { return q.ovr >= 85 && q.fga >= 300; });
    var sp = stars.reduce(function (s, q) { return s + q.pts; }, 0), sa = stars.reduce(function (s, q) { return s + q.fga + 0.44 * q.fta; }, 0);
    var lead = Object.keys(plStats).map(function (k) { return plStats[k]; }).filter(function (q) { return q.gp >= 40; }).reduce(function (m, q) { return Math.max(m, q.pts / q.gp); }, 0);
    ok(stars.length && sp / (2 * sa) - lgTs >= 0.015 && lead >= 25, 'A stars still stand out: ' + stars.length + ' players rated 85+ shoot ' + f(100 * (sp / (2 * sa) - lgTs)) + ' TS points above the league; scoring leader ' + f(lead) + ' PPG');
  }
});

// B: contest levels
ok(shotsNoQ === 0 && heaveQ === 0, 'B every shot has a contest level, heaves none (' + shotsNoQ + ' without, ' + heaveQ + ' heaves with)');
var BANDS = { three: [[0.3, 0.5], [0.22, 0.38], [0.12, 0.28], [0.04, 0.16]], mid: [[0.18, 0.38], [0.22, 0.38], [0.16, 0.34], [0.08, 0.26]], inside: [[0.07, 0.24], [0.13, 0.3], [0.2, 0.36], [0.24, 0.46]] };
Object.keys(BANDS).forEach(function (grp) {
  var bl = POOL.byLevel[grp], tot = bl.reduce(function (a, x) { return a + x[0]; }, 0), sh = bl.map(function (x) { return x[0] / tot; }), mk = bl.map(function (x) { return x[1] / x[0]; });
  ok(sh.every(function (x, i) { return x >= BANDS[grp][i][0] && x <= BANDS[grp][i][1]; }), 'B ' + grp + ' shots by level: ' + sh.map(pct).join(' / ') + '% (wide open / open / contested / heavily contested)');
  ok(mk[0] > mk[1] && mk[1] > mk[2] && mk[2] > mk[3], 'B ' + grp + ' makes fall with each level: ' + mk.map(pct).join(' / ') + '%');
  if (grp === 'three') ok(mk[0] >= 0.38 && mk[0] <= 0.46 && mk[3] >= 0.24 && mk[3] <= 0.32 && mk[0] - mk[3] >= 0.08 && mk[0] - mk[3] <= 0.2, 'B threes: wide open ' + pct(mk[0]) + '%, heavily contested ' + pct(mk[3]) + '% (NBA tracking: ~39 / ~27)');
});

// D: within teams
var wg = withinGap.reduce(function (a, b) { return a + b; }, 0) / withinGap.length;
ok(withinGap.length >= 20 && wg >= 0.03, 'D within a team, its weaker defensive units allow ' + pct(wg) + ' points more open looks than its better ones (' + withinGap.length + ' teams; 3+)');

// E: breakdowns
var kinds = ['screen', 'switch', 'help', 'closeout', 'assign', 'drive', 'transition'];
ok(kinds.every(function (k) { return brkKinds[k] > 0; }), 'E every breakdown kind happens: ' + kinds.map(function (k) { return k + ' ' + (brkKinds[k] || 0); }).join(', '));
ok(brkBad === 0, 'E every breakdown leaves its shooter wide open on the next shot and names that shot\u2019s defender (' + brkN + ' breakdowns, ' + brkBad + ' wrong, ' + brkNoShot + ' ended before the shot)');
ok(brkNoShot <= brkN * 0.02, 'E a breakdown is (almost) always followed by its shot (' + brkNoShot + ' not)');
ok(textBad === 0, 'E every breakdown reads in the play-by-play with the right players (' + textBad + ' bad)');

// H: no double counting
var hBad = [], hGap = [], hDiff = [];
function addRec(o, x) { o.n++; o.q[x[4]]++; if (x[3] !== -1) { o.fga++; o.pts += x[5]; } }
POOL.leagues.forEach(function (Lg) {
  var good = blank(), poor = blank(), mk = {};
  Lg.recs.forEach(function (x) {
    var side = Lg.tdef[x[0]] >= Lg.hi3 ? 'g' : Lg.tdef[x[0]] <= Lg.lo3 ? 'p' : null;
    if (!side) return;
    addRec(side === 'g' ? good : poor, x);
    if (x[3] === -1) return;
    var m = mk[x[2]] || (mk[x[2]] = { g: [0, 0], p: [0, 0] }); m[side][0]++; m[side][1] += x[3];
  });
  hGap.push(openShare(poor) - openShare(good));
    Object.keys(mk).forEach(function (k) { var m = mk[k]; if (m.g[0] < 400 || m.p[0] < 400) return; var dd = m.g[1] / m.g[0] - m.p[1] / m.p[0]; hDiff.push(dd); if (dd < -0.012) hBad.push(k + ' ' + pct(dd)); });
});
// at one contest level the shots that beat a good defense are, if anything, the better looks (breakdowns, transition,
// the best creators): a defense that also lowered the make chance would show good defenses BELOW poor ones
ok(hBad.length === 0 && hGap.every(function (x) { return x >= 0.06; }), 'H at a given level good defenses never lower the make chance (good − poor per level and group: ' + f(100 * Math.min.apply(null, hDiff)) + ' to +' + f(100 * Math.max.apply(null, hDiff)) + ' points' + (hBad.length ? '; below: ' + hBad.join(', ') : '') + '), while their open looks allowed differ by ' + hGap.map(pct).join(' / ') + ' points');
var eng = fs.readFileSync(R + '/scripts/game-engine.js', 'utf8'), mcAt = eng.indexOf('function makeChance('), mc = eng.slice(mcAt, eng.indexOf('\n  }\n', mcAt));
var v23 = mc.slice(mc.indexOf('if (st.v >= 23) {'), mc.indexOf('} else {', mc.indexOf('if (st.v >= 23) {')));
ok(v23.length > 50 && !/Defense|defConsistency|guard\(|coach\.def\b|coach\.off\b/.test(v23), 'H the version 23 make chance reads no defender rating and no coaches\u2019 multiplier (only the contest level; exhibition intensity aside)');
var sqSrc = fs.readFileSync(R + '/scripts/shot-quality.js', 'utf8'), fnAt = eng.indexOf('function shotQuality('), fn = eng.slice(fnAt, eng.indexOf('\n  }\n', fnAt));
ok(!/\bovr\b|overall/.test(sqSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')) && !/\.ovr\b|overall/.test(fn), 'H no overall rating in the contest model: the distributions come from the players on the floor');

/* --- D, F, G: controlled experiments on the same games -------------------------------- */
var L0 = leagues[0], G0 = L0.games.slice(0, 300);
function measure(save, games, mut, who) {      // who(st, e) -> true for the shots to count
  var o = blank(); o.sw = 0; o.mm = 0; o.g = 0; o.kick = blank(); o.inside = blank(); o.three = blank(); o.drive = blank(); o.cs = blank(); o.brk = 0; o.mk = {}; o.fg = 0;
  games.forEach(function (g) {
    var r = play(save, g, V, mut), ev = r.st.events; o.g++;
    ev.forEach(function (e) { if (e.t === 'switch') { if (!who || who(r.st, e, true)) { o.sw++; if (e.mm) o.mm++; } } if (e.t === 'brk' && (!who || who(r.st, e))) o.brk++; });
    r.shots.forEach(function (s) {
      var e = s.e; if (e.q == null || (who && !who(r.st, e))) return;
      addShot(o, s); var grp = SQ.group(e.z);
      if (e.t === 'shot') { var mk = o.mk[grp + e.q] || (o.mk[grp + e.q] = [0, 0]); mk[0]++; mk[1] += e.r ? 1 : 0; o.fg += e.r ? 1 : 0; }
      if (grp === 'inside') addShot(o.inside, s); if (grp === 'three') addShot(o.three, s);
      if (kickTo(ev, s.j, e)) addShot(o.kick, s);
      if (/driving|floater|running/.test(e.st || '')) addShot(o.drive, s);
      if (/catch-and-shoot/.test(e.st || '')) addShot(o.cs, s);
    });
  });
  return o;
}
// D: a strong defense's two best defenders sit (injured, the rotation covers) — its opponents' looks
var rank = L0.save.teams.map(function (t) {
  var ps = L0.save.players.filter(function (p) { return p.teamId === t.id; }).sort(function (a, b) { return b.overall - a.overall; }).slice(0, 8);
  return { id: t.id, d: ps.reduce(function (a, p) { return a + p.attributes.perimeterDefense + p.attributes.interiorDefense; }, 0) / ps.length, ps: ps };
}).sort(function (a, b) { return b.d - a.d; });
var strong = rank[0], sGames = L0.games.filter(function (g) { return g.homeId === strong.id || g.awayId === strong.id; }).slice(0, 60);
var against = function (id) { return function (st, e) { return st.teams[1 - e.tm].id === id; }; };
var withThem = measure(L0.save, sGames, null, against(strong.id));
var sat = JSON.parse(JSON.stringify(L0.save)), best2 = strong.ps.slice().sort(function (a, b) { return (b.attributes.perimeterDefense + b.attributes.interiorDefense) - (a.attributes.perimeterDefense + a.attributes.interiorDefense); }).slice(0, 2);
best2.forEach(function (p) { var q = sat.players.filter(function (x) { return x.id === p.id; })[0]; q.injury = { code: 'ankle-sprain', side: 'left', date: sat.calendar.currentDate, returnDate: Season.addDays(sat.calendar.currentDate, 400) }; });
var without = measure(sat, sGames, null, against(strong.id));
ok(openShare(without) - openShare(withThem) >= 0.03, 'D the best defense (' + strong.id + ') without its two best defenders: opponents\u2019 open looks ' + pct(openShare(withThem)) + '% → ' + pct(openShare(without)) + '% in the same ' + sGames.length + ' games');

var BASE = measure(L0.save, G0);
function scheme(k) { return function (st) { st.teams.forEach(function (t) { t.coach = Object.assign({}, t.coach, { dsys: k }); }); }; }
var BAL = measure(L0.save, G0, scheme('balanced'));
var S = {}; ['paint', 'perimeter', 'help', 'home', 'switch'].forEach(function (k) { S[k] = measure(L0.save, G0, scheme(k)); });
var d = function (a, b, fn) { return fn(a) - fn(b); };
console.log('  schemes vs Balanced (' + G0.length + ' games, every team): inside contested / three contested / kick-out wide open / switches a game');
['balanced', 'paint', 'perimeter', 'help', 'home', 'switch'].forEach(function (k) {
  var o = k === 'balanced' ? BAL : S[k];
  console.log('    ' + (SQ.SCHEMES[k].name + '                      ').slice(0, 24) + pct(contested(o.inside)) + ' / ' + pct(contested(o.three)) + ' / ' + pct(o.kick.q[0] / o.kick.n) + ' / ' + f(o.sw / o.g));
});
ok(d(S.paint.inside, BAL.inside, contested) >= 0.03 && d(S.paint.three, BAL.three, openShare) >= 0.02, 'F Protect the Paint: tighter inside (+' + pct(d(S.paint.inside, BAL.inside, contested)) + '), more open threes (+' + pct(d(S.paint.three, BAL.three, openShare)) + ')');
ok(d(S.perimeter.three, BAL.three, contested) >= 0.03 && d(S.perimeter.inside, BAL.inside, contested) <= -0.01, 'F Protect the Perimeter: tighter threes (+' + pct(d(S.perimeter.three, BAL.three, contested)) + '), looser inside (' + pct(d(S.perimeter.inside, BAL.inside, contested)) + ')');
var wo = function (o) { return o.n ? o.q[0] / o.n : 0; };
ok(d(S.help.kick, BAL.kick, wo) >= 0.04 && d(S.help.drive, BAL.drive, contested) >= 0.02, 'F Aggressive Help: more wide-open kick-outs (+' + pct(d(S.help.kick, BAL.kick, wo)) + '), tighter drives (+' + pct(d(S.help.drive, BAL.drive, contested)) + ')');
ok(d(S.home.cs, BAL.cs, contested) >= 0.03 && d(S.home.drive, BAL.drive, contested) <= -0.02, 'F Stay Home on Shooters: tighter catch-and-shoot (+' + pct(d(S.home.cs, BAL.cs, contested)) + '), looser drives (' + pct(d(S.home.drive, BAL.drive, contested)) + ')');
ok(S.switch.sw >= 1.4 * BAL.sw && S.switch.mm > BAL.mm, 'F Switch-Heavy: ' + f(S.switch.sw / S.switch.g) + ' switches a game vs ' + f(BAL.sw / BAL.g) + ', more mismatches (' + S.switch.mm + ' vs ' + BAL.mm + ')');
var ppa = function (o) { return o.pts / o.fga; };
ok(['paint', 'perimeter', 'help', 'home', 'switch'].every(function (k) { return Math.abs(ppa(S[k]) / ppa(BAL) - 1) <= 0.04; }), 'F no scheme breaks the league: points per shot ' + ['paint', 'perimeter', 'help', 'home', 'switch'].map(function (k) { return f(ppa(S[k]), 3); }).join(' / ') + ' vs ' + f(ppa(BAL), 3));

// ratings, coaching and fatigue on one side (the home team's defense), the same games
var G1 = G0.slice(0, 200), homeD = function (st, e) { return e.tm === 0; };      // shots by the away team = against the home defense
function defAttr(delta) { return function (st) { st.teams[1].players.forEach(function (p) { p.a = Object.assign({}, p.a); p.a.perimeterDefense = Math.max(1, Math.min(99, p.a.perimeterDefense + delta)); p.a.interiorDefense = Math.max(1, Math.min(99, p.a.interiorDefense + delta)); }); }; }
var dUp = measure(L0.save, G1, defAttr(10), homeD), dDown = measure(L0.save, G1, defAttr(-10), homeD), d0 = measure(L0.save, G1, null, homeD);
ok(openShare(dDown) - openShare(d0) >= 0.04 && openShare(d0) - openShare(dUp) >= 0.04, 'F defenders\u2019 ratings: open looks allowed ' + pct(openShare(dDown)) + '% (−10) / ' + pct(openShare(d0)) + '% / ' + pct(openShare(dUp)) + '% (+10)');
// the same games and offense, stronger defenders: the drop in FG% is the shift to tighter contests, nothing more
function predicted(mix, rates) { var n = 0, m = 0; Object.keys(mix.mk).forEach(function (k) { var r = rates.mk[k]; if (!r) return; n += mix.mk[k][0]; m += mix.mk[k][0] * r[1] / r[0]; }); return m / n; }
var act = dUp.fg / dUp.fga, pred = predicted(dUp, dDown);
ok(act - pred >= -0.005, 'H stronger defenders (+10 vs −10, same games and offense): FG% ' + pct(dDown.fg / dDown.fga) + ' → ' + pct(act) + '%, all of it the tighter contests (their contest mix at the weaker defense\u2019s make rates predicts ' + pct(pred) + '%)');
var coach = function (v) { return function (st) { st.teams[1].coach = Object.assign({}, st.teams[1].coach, { datt: v }); }; };
var cHi = measure(L0.save, G1, coach(95), homeD), cLo = measure(L0.save, G1, coach(5), homeD);
ok(openShare(cLo) - openShare(cHi) >= 0.015 && cLo.brk > cHi.brk, 'F the defensive coach (Defensive Scheme / IQ 5 vs 95): open looks allowed ' + pct(openShare(cLo)) + '% vs ' + pct(openShare(cHi)) + '%, breakdowns ' + cLo.brk + ' vs ' + cHi.brk);
var tired = function (st) { var e0 = st.energy[1]; for (var i = 0; i < e0.length; i++) e0[i] = Math.min(e0[i], 55); };
var early = function (st, e) { return e.tm === 0 && e.p === 1; };
var fT = measure(L0.save, G1, tired, early), fF = measure(L0.save, G1, null, early);
ok(openShare(fT) - openShare(fF) >= 0.02, 'F fatigue: a tired defense (energy 55 at tip-off) allows ' + pct(openShare(fT)) + '% open looks in the first quarter vs ' + pct(openShare(fF)) + '% fresh');

// G: offense
function offBoost(delta) { return function (st) { st.teams[0].players.forEach(function (p) { p.a = Object.assign({}, p.a); p.m = Object.assign({}, p.m); ['pass', 'threePoint', 'ballHandling'].forEach(function (k) { p.a[k] = Math.max(1, Math.min(99, p.a[k] + delta)); }); p.m.iq = Math.max(1, Math.min(99, (p.m.iq == null ? 50 : p.m.iq) + delta)); }); }; }
var oUp = measure(L0.save, G1, offBoost(12), homeD);
ok(openShare(oUp) - openShare(d0) >= 0.03, 'G a sharper offense (passing, shooting, handle, IQ +12) gets more open looks against the same defense: ' + pct(openShare(d0)) + '% → ' + pct(openShare(oUp)) + '%');
var ee = blank(), pe = blank(), ep = blank(), pp = blank();
POOL.leagues.forEach(function (Lg) {
  var offs = Lg.save.teams.map(function (t) { return { id: t.id, o: openShare(Lg.offRate[t.id]) }; }).sort(function (a, b) { return b.o - a.o; });
  var eOff = {}, pOff = {}; offs.slice(0, 8).forEach(function (x) { eOff[x.id] = 1; }); offs.slice(-8).forEach(function (x) { pOff[x.id] = 1; });
  Lg.recs.forEach(function (x) {
    var eD = Lg.tdef[x[0]] >= Lg.hi3, pD = Lg.tdef[x[0]] <= Lg.lo3;
    if (eOff[x[1]] && eD) addRec(ee, x); if (pOff[x[1]] && eD) addRec(pe, x); if (eOff[x[1]] && pD) addRec(ep, x); if (pOff[x[1]] && pD) addRec(pp, x);
  });
});
ok(openShare(ee) >= 0.3 && openShare(ee) > openShare(pe), 'G elite offenses still get open looks against elite defenses (' + pct(openShare(ee)) + '%, poor offenses ' + pct(openShare(pe)) + '%)');
ok(openShare(ep) - openShare(pp) >= 0.03, 'G against poor defenses, poor offenses get fewer open looks than elite ones (' + pct(openShare(pp)) + '% vs ' + pct(openShare(ep)) + '%)');

/* --- I. versions and coaches ----------------------------------------------------------- */
var s22a = E.create(L0.save, firstGame); s22a.v = 22; E.run(s22a, 'end');
var s22b = E.create(L0.save, firstGame); s22b.v = 22; E.run(s22b, 'end');
ok(JSON.stringify(s22a.events) === JSON.stringify(s22b.events) && s22a.events.every(function (e) { return e.q === undefined && e.t !== 'brk' && e.o === undefined; }), 'I a version 22 game replays identically, with no contest levels, breakdowns or open passes');
var s23a = E.create(L0.save, firstGame); E.run(s23a, 'end');
var s23b = E.restore(JSON.parse(JSON.stringify(E.snapshot(L0.save, firstGame)))); E.run(s23b, 'end');
ok(E.VERSION >= V && JSON.stringify(s23a.events) === JSON.stringify(s23b.events) && JSON.stringify(s23a.events) !== JSON.stringify(s22a.events), 'I a version 23 game is deterministic, restores identically from its stored snapshot, and differs from 22');
var keys = {}, all = true;
L0.save.teams.forEach(function (t) {
  var c = C.forTeam(L0.save, t.id), sys = C.defenseSystem(c);
  keys[sys.key] = (keys[sys.key] || 0) + 1;
  if (!SQ.SCHEMES[sys.key] || C.defenseSystem(JSON.parse(JSON.stringify(c))).key !== sys.key) all = false;
  var g = L0.games.filter(function (x) { return x.homeId === t.id; })[0], snap = E.snapshot(L0.save, g);
  if (snap.teams[1].coach.dsys !== sys.key || snap.teams[1].coach.datt !== c.attributes.defense) all = false;
});
ok(all, 'I every head coach has a scheme (deterministic), and the game snapshot carries it with the coach\u2019s Defensive Scheme / IQ');
var anyKeys = {}; leagues.forEach(function (Lg) { Object.keys(Lg.save.coaches.items || {}).forEach(function (id) { anyKeys[C.defenseSystem(Lg.save.coaches.items[id]).key] = 1; }); });
ok(Object.keys(SQ.SCHEMES).every(function (k) { return k === 'zone' || anyKeys[k]; }), 'I all six schemes exist among the leagues\u2019 coaches (head coaches: ' + Object.keys(keys).map(function (k) { return SQ.SCHEMES[k].name + ' ' + keys[k]; }).join(', ') + ')');

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : checks + ' checks, all passed') + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
