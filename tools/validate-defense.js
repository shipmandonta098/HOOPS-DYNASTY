#!/usr/bin/env node
/* Defensive actions (engine version 24; scripts/defense-actions.js, defensePass() in game-engine.js,
   the play-by-play in play-by-play.js / pbp-broadcast.js). Plays seeded leagues at version 24 (and 23 on
   the same games) and checks:
   A. versions: version 23 (and 22) games replay exactly as the engine before version 24 played them (the
      pre-24 engine is loaded from git when available); version 24 is deterministic, resumes identically
      from a saved mid-game state, and stepping one possession at a time (Watch Live) equals instant sim;
   B. integrity: every defender a defensive line names is on the floor for the defense at that moment and
      every offensive player for the offense; the duel defender is the defender of record on the shot (no
      switch in between); actions come in order (before the shot, help after the drive / post-up it
      answers, a rotation names the next shooter, transition defense after the push); steals, blocks and
      turnovers match the box score, every steal follows its turnover by the player it names, dead-ball
      turnovers (violations, offensive fouls, out of bounds) never carry a steal, a deflection alone is
      not a steal (a fouled shot's helper is checked against the lineup at its foul); a chase-down block happens only in transition; a charge is drawn by a defender on the
      ball handler; possessions take the time they took at version 23;
   C. the actions matter (pooled shots): contained shooters are never wide open and beaten ones never
      heavily contested; help tightens the driver's own shot; after help a rotation in time means no wide
      open shot and a missed one a wide-open shot; a trap and a denied pass make the next pass likelier to
      be deflected (a messy escape more than a clean one); help tightens the driver's shot within the same
      duel result (pooled, help follows beaten drivers, so it would look looser); beaten backdoor, beaten by a screen, a defense
      late in transition all open the shot; help leaves offensive rebounds;
   D. ratings, personnel and strategy (controlled where needed, same games): better perimeter defenders
      contain more and get beaten less; helpers are the rim protectors; a more aware defense rotates in
      time more often and breaks down less; each scheme does what it says (Aggressive Help helps more,
      Stay Home less, Protect the Paint drops more, Switch-Heavy switches more); good passers escape traps
      more cleanly; hot scorers draw more help and double-teams;
   E. calibration: the league plays as at version 23 (points, ratings, shooting, steals, turnovers,
      blocks, assists, fouls, contest mix) — no inflated defensive statistics;
   F. commentary: every version 24 event reads in Standard and Broadcast with no placeholders or
      fallbacks, each kind has several lines, defensive lines rarely repeat the one before in a possession, no gendered
      pronouns in the templates.
   node tools/validate-defense.js [games=500] [leagues=2]   (~1–2 min) */
'use strict';
var path = require('path'), fs = require('fs'), cp = require('child_process'), Module = require('module');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var DA = require(R + '/scripts/defense-actions.js');
var PB = require(R + '/scripts/play-by-play.js');
var BR = require(R + '/scripts/pbp-broadcast.js');
var N = Number(process.argv[2]) || 500, NL = Number(process.argv[3]) || 2;
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function f(x, d) { return x == null || !isFinite(x) ? '—' : x.toFixed(d == null ? 1 : d); }
function mean(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : NaN; }
function slot(k) { return +String(k).split(':')[1]; }
function side(k) { return +String(k).split(':')[0]; }
var DEF = { cover: 1, duel: 1, help: 1, rot: 1, deny: 1, tdef: 1 };
var SHOT = { shot: 1, shotFouled: 1 };

function league(seed) {
  var save = D.createDynasty({ leagueName: 'Defense Check', gmName: 'Defense Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed }, F);
  return { save: save, games: save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N) };
}
function play(save, g, v, mut) {
  var st = E.create(save, g); st.v = v;
  if (mut) mut(st);
  var on0 = st.on.map(function (x) { return x.slice(); });
  E.run(st, 'end');
  return { st: st, on0: on0 };
}

/* ---------------- A. versions ---------------- */
console.log('A. versions');
var L0 = league(4242);
(function () {
  var src = null;
  try { src = cp.execSync('git -C ' + JSON.stringify(R) + ' show 6587ede:scripts/game-engine.js', { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch (e) { src = null; }
  if (!src) { console.log('  (pre-24 engine not available from git: replay check skipped)'); return; }
  var m = new Module(path.join(R, 'scripts', '__pre24-engine.js'), module);
  m.filename = path.join(R, 'scripts', '__pre24-engine.js'); m.paths = Module._nodeModulePaths(path.join(R, 'scripts'));
  m._compile(src, m.filename);
  var OLD = m.exports, same = 0, tot = 0;
  [22, 23].forEach(function (v) {
    L0.games.slice(0, 12).forEach(function (g) {
      var a = OLD.create(L0.save, g); a.v = v; OLD.run(a, 'end');
      var b = E.create(L0.save, g); b.v = v; E.run(b, 'end');
      tot++; if (JSON.stringify(a.events) === JSON.stringify(b.events) && JSON.stringify(OLD.box(a)) === JSON.stringify(E.box(b))) same++;
    });
  });
  ok(same === tot, 'versions 22 and 23 replay exactly as before version 24 (' + same + ' / ' + tot + ' games: events and box scores)');
})();
(function () {
  var g = L0.games[3], a = play(L0.save, g, 24).st, b = play(L0.save, g, 24).st;
  ok(E.VERSION >= 24 && E.create(L0.save, g).v === E.VERSION, 'new games play at version 24 or later (' + E.VERSION + ')');
  ok(JSON.stringify(a.events) === JSON.stringify(b.events), 'version 24 is deterministic');
  a = play(L0.save, g, E.VERSION).st;                     // the saved / stepped games below play at the current version
  var c = E.create(L0.save, g), n = 0;
  while (!c.done && n < 120) { E.step(c); n++; }
  var d2 = JSON.parse(JSON.stringify(c));
  E.run(d2, 'end');
  ok(JSON.stringify(d2.events) === JSON.stringify(a.events), 'a game saved mid-way (plain JSON) and resumed plays identically');
  var s = E.create(L0.save, g); while (!s.done) E.step(s);
  ok(JSON.stringify(s.events) === JSON.stringify(a.events), 'stepping possession by possession (Watch Live) equals instant simulation');
  var v23 = play(L0.save, g, 23).st;
  ok(!v23.events.some(function (e) { return DEF[e.t] || (e.t === 'steal' && e.k) || e.hd || e.ch || (e.t === 'brk' && e.k === 'rotate'); }), 'a version 23 game has no version 24 events or fields');
})();

/* ---------------- play the leagues ---------------- */
var G = [];               // { st, on0, base (v23 st) }
for (var L = 0; L < NL; L++) {
  var lg = league(900 + L);
  lg.games.forEach(function (g) { var p = play(lg.save, g, 24); p.base = play(lg.save, g, 23).st; p.save = lg.save; p.g = g; G.push(p); });
}
console.log('played ' + G.length + ' games at 24 and 23 (' + ((Date.now() - t0) / 1000).toFixed(0) + ' s)');

/* ---------------- B. integrity ---------------- */
console.log('B. integrity');
var bad = { onFloor: [], sides: [], duelDf: 0, duelN: 0, order: [], box: [], stealSeq: [], deadSteal: 0, deflOnly: 0, chase: [], charge: [] };
var DEAD = /traveling|out of bounds|double dribble|backcourt|3-second|carrying|goaltending|8-second|5-second|shot clock|offensive foul|lane violation/;
var possSec24 = [], possSec23 = [];
function possSeconds(st) {
  var by = {}, out = [];
  st.events.forEach(function (e) { if (e.pos == null) return; var x = by[e.pos] = by[e.pos] || { p: e.p, hi: e.c, lo: e.c }; if (e.p === x.p) { x.hi = Math.max(x.hi, e.c); x.lo = Math.min(x.lo, e.c); } });
  Object.keys(by).forEach(function (k) { out.push((by[k].hi - by[k].lo) / 10); });
  return mean(out);
}
G.forEach(function (gm) {
  var st = gm.st, ev = st.events, on = gm.on0.map(function (x) { return x.slice(); });
  var stl = [{}, {}], blk = [{}, {}], onFoul = null;
  ev.forEach(function (e, j) {
    if (e.t === 'sub') { var tt = side(e.p1), ii = on[tt].indexOf(slot(e.p2)); if (ii !== -1) on[tt][ii] = slot(e.p1); return; }
    function onFor(k, t) { return k == null || (side(k) === t && on[t].indexOf(slot(k)) !== -1); }
    if (DEF[e.t]) {
      var d = 1 - e.tm;
      if (!onFor(e.p1, d) || !onFor(e.p3, d) || !onFor(e.p2, e.tm)) bad.onFloor.push(e.t + '@' + e.s);
    }
    if (e.t === 'steal') { if (!onFor(e.p1, e.tm) || !onFor(e.p2, 1 - e.tm)) bad.onFloor.push('steal@' + e.s); stl[e.tm][e.p1] = (stl[e.tm][e.p1] || 0) + 1;
      var pv = ev[j - 1];
      if (!pv || pv.t !== 'tov' || pv.tm !== 1 - e.tm || (e.p2 && pv.p1 !== e.p2) || !e.k || DA.KINDS.steal.indexOf(e.k) === -1) bad.stealSeq.push(e.s);
    }
    if (e.t === 'tov' && DEAD.test(e.k || '') && ev[j + 1] && ev[j + 1].t === 'steal') bad.deadSteal++;
    if (e.t === 'defl' && (e.k === 'oob' || e.k === 'recover') && ev[j + 1] && ev[j + 1].t === 'steal') bad.deflOnly++;
    if (e.t === 'block') { blk[e.tm][e.p1] = (blk[e.tm][e.p1] || 0) + 1;
      if (e.k === 'chase') { var sh = ev[j - 1]; var tr = false; for (var x = j - 1; x >= 0 && ev[x].pos === e.pos; x--) if ((ev[x].t === 'adv' && ev[x].k === 'push') || (ev[x].t === 'tdef')) tr = true; if (!tr || !sh || sh.t !== 'shot') bad.chase.push(e.s); } }
    if (e.t === 'foul') onFoul = on.map(function (x) { return x.slice(); });
    // a fouled shot is logged after the substitutions at its foul: check the helper against the lineup at the foul
    if (SHOT[e.t] && e.hd) { var lu = e.t === 'shotFouled' && onFoul ? onFoul : on, hs = side(e.hd); if (hs !== 1 - e.tm || lu[hs].indexOf(slot(e.hd)) === -1) bad.onFloor.push('hd@' + e.s); }
    if (e.t === 'foul' && e.ch && (side(e.p2) === e.tm || side(e.p1) !== e.tm)) bad.charge.push(e.s);
    // order inside the possession
    if (DEF[e.t] && e.t !== 'tdef') {
      var later = false;
      for (var y = j + 1; y < ev.length && ev[y].pos === e.pos; y++) if (SHOT[ev[y].t] || ev[y].t === 'tov' || ev[y].t === 'defl' || ev[y].t === 'foul') { later = true; break; }
      if (!later) bad.order.push(e.t + ':nothing after@' + e.s);
    }
    if (e.t === 'help') { var drv = false; for (var z = j - 1; z >= 0 && ev[z].pos === e.pos; z--) if ((ev[z].t === 'drive' || ev[z].t === 'post') && ev[z].p1 === e.p2) { drv = true; break; } if (!drv) bad.order.push('help@' + e.s); }
    if (e.t === 'rot') { var nx = null; for (var w = j + 1; w < ev.length && ev[w].pos === e.pos; w++) if (SHOT[ev[w].t]) { nx = ev[w]; break; } if (nx && nx.p1 !== e.p2) bad.order.push('rot@' + e.s); }
    if (e.t === 'tdef') { var pu = false; for (var u = j - 1; u >= 0 && ev[u].pos === e.pos; u--) if (ev[u].t === 'adv' && ev[u].k === 'push') { pu = true; break; } if (!pu) bad.order.push('tdef@' + e.s); }
    if (e.t === 'duel' && /^(beaten|separation|contain|cutoff|pressure)$/.test(e.k)) {
      for (var q = j + 1; q < ev.length && ev[q].pos === e.pos; q++) {
        if (ev[q].t === 'switch') break;                                // a switch anywhere can move the defender
        if (SHOT[ev[q].t]) { if (ev[q].p1 === e.p2) { bad.duelN++; if (ev[q].df !== e.p1) bad.duelDf++; } break; }
      }
    }
  });
  st.stats.forEach(function (sideS, t) { sideS.forEach(function (s, i) { var k = t + ':' + i; if ((stl[t][k] || 0) !== s.stl || (blk[t][k] || 0) !== s.blk) bad.box.push(k); }); });
  possSec24.push(possSeconds(st)); possSec23.push(possSeconds(gm.base));
});
ok(!bad.onFloor.length, 'every defender (and offensive player) a defensive line names is on the floor for the right team (' + bad.onFloor.slice(0, 5).join(', ') + ')');
ok(bad.duelN > 500 && bad.duelDf === 0, 'the duel defender is the shot’s defender of record when no switch came between (' + bad.duelN + ' shots, ' + bad.duelDf + ' off)');
ok(!bad.order.length, 'defensive actions come in order: before the possession’s result, help after its drive / post-up, rotation names the next shooter, transition defense after the push (' + bad.order.slice(0, 5).join(', ') + ')');
ok(!bad.box.length, 'steals and blocks in the events match the box score for every player');
ok(!bad.stealSeq.length, 'every steal has a kind and follows the turnover of the player it names (' + bad.stealSeq.length + ' off)');
ok(bad.deadSteal === 0 && bad.deflOnly === 0, 'dead-ball turnovers never carry a steal, and a deflection out of bounds or recovered is not a steal');
ok(!bad.chase.length, 'chase-down blocks only in transition (' + bad.chase.length + ' off)');
ok(!bad.charge.length, 'a charge is drawn by a defender, called on the offense');
var ps24 = mean(possSec24), ps23 = mean(possSec23);
ok(Math.abs(ps24 / ps23 - 1) < 0.015, 'possessions take the time they took at version 23 (' + f(ps24, 2) + ' s vs ' + f(ps23, 2) + ' s): defensive actions share the clock, they add none');

/* ---------------- C. the actions matter ---------------- */
console.log('C. the actions matter');
var C = { contain: [], beaten: [], helpQ: { beaten: [], contain: [] }, noHelpQ: { beaten: [], contain: [] }, rotOk: [], rotMiss: [], trapClean: [0, 0], trapMessy: [0, 0], deny: [0, 0], basePass: [0, 0],
  back: [], late: [], backdoor: [], cutQ: [], over: [[], []], chase: [[], []], helpOrb: [0, 0], noHelpOrb: [0, 0] };
function nextPassOutcome(ev, j, from, to) {   // -> 1 deflected, 0 completed, null none
  for (var x = j + 1; x < ev.length && ev[x].pos === ev[j].pos; x++) {
    var e = ev[x];
    if (e.t === 'defl' && e.v2 === 1 && (to ? e.p2 === to : true)) return 1;
    if (e.t === 'pass' && (from ? e.p1 === from : e.p2 === to)) return 0;
    if (SHOT[e.t] || e.t === 'tov') return null;
  }
  return null;
}
G.forEach(function (gm) {
  var ev = gm.st.events;
  ev.forEach(function (e, j) {
    if (e.t === 'pass' && e.tm != null) { C.basePass[1]++; }
    if (e.t === 'defl' && e.v2 === 1) { C.basePass[0]++; C.basePass[1]++; }
    if (e.t === 'cover' && e.k === 'trap') { var r = nextPassOutcome(ev, j, e.p2, null); if (r != null) { var b = e.r ? C.trapClean : C.trapMessy; b[0] += r; b[1]++; } }
    if (e.t === 'deny' && e.k === 'deny') { var r2 = nextPassOutcome(ev, j, null, e.p2); if (r2 != null) { C.deny[0] += r2; C.deny[1]++; } }
    if (!SHOT[e.t] || e.q == null) return;
    var drove = false, helped = false, duelK = null, pre = [];
    for (var x = j - 1; x >= 0 && ev[x].pos === e.pos && !SHOT[ev[x].t] && ev[x].t !== 'ft'; x--) pre.push(ev[x]);
    pre.forEach(function (p) {
      if (p.t === 'duel' && p.p2 === e.p1) { (/beaten|separation/.test(p.k) ? C.beaten : C.contain).push(e.q); duelK = /beaten|separation/.test(p.k) ? 'beaten' : 'contain'; }
      if (p.t === 'drive' && p.p1 === e.p1 && p.k !== 'transition') drove = true;
      if (p.t === 'help' && p.p2 === e.p1) helped = true;
      if (p.t === 'rot' && p.p2 === e.p1) C.rotOk.push(e.q);
      if (p.t === 'brk' && p.k === 'rotate' && p.p2 === e.p1) C.rotMiss.push(e.q);
      if (p.t === 'tdef') (p.k === 'back' ? C.back : C.late).push(e.q);
      if (p.t === 'deny' && p.k === 'backdoor' && p.p2 === e.p1) C.backdoor.push(e.q);
      if (p.t === 'pass' && p.k === 'cut' && p.p2 === e.p1 && !pre.some(function (y) { return y.t === 'deny' && y.p2 === e.p1; })) C.cutQ.push(e.q);
      if (p.t === 'cover' && p.k === 'over' && p.p2 === e.p1) C.over[p.r].push(e.q);
      if (p.t === 'cover' && p.k === 'chase' && p.p2 === e.p1) C.chase[p.r].push(e.q);
    });
    if (drove && duelK && /rim|close/.test(e.z)) (helped ? C.helpQ : C.noHelpQ)[duelK].push(e.q);   // compared within the duel's result: help comes mostly after the driver wins it
    if (e.t === 'shot' && !e.r) {
      var nx = ev[j + 1] && ev[j + 1].t === 'block' ? ev[j + 2] : ev[j + 1];
      if (nx && (nx.t === 'reb' || nx.t === 'teamReb')) { var orb = nx.tm === e.tm ? 1 : 0, any = pre.some(function (p) { return p.t === 'help'; }); var bb = any ? C.helpOrb : C.noHelpOrb; bb[0] += orb; bb[1]++; }
    }
  });
});
function rate(a) { return a[1] ? a[0] / a[1] : NaN; }
ok(C.contain.length > 300 && Math.min.apply(null, C.contain) >= 1 && C.beaten.length > 300 && Math.max.apply(null, C.beaten) <= 2 && mean(C.contain) > mean(C.beaten) + 0.5,
  'contained shooters are never wide open, beaten ones never heavily contested (mean contest ' + f(mean(C.contain), 2) + ' vs ' + f(mean(C.beaten), 2) + ')');
ok(['beaten', 'contain'].every(function (k) { return C.helpQ[k].length > 80 && mean(C.helpQ[k]) > mean(C.noHelpQ[k]) + 0.15; }),
  'help tightens the driver’s own shot at the rim, for a beaten and a contained defender alike (mean contest ' + ['beaten', 'contain'].map(function (k) { return k + ' ' + f(mean(C.helpQ[k]), 2) + ' with help vs ' + f(mean(C.noHelpQ[k]), 2); }).join('; ') + ')');
ok(C.rotOk.length > 100 && Math.min.apply(null, C.rotOk) >= 1 && C.rotMiss.length > 50 && Math.max.apply(null, C.rotMiss) === 0,
  'after help, a rotation in time means no wide-open shot and a missed rotation a wide-open one (' + C.rotOk.length + ' / ' + C.rotMiss.length + ')');
var base = rate(C.basePass);
ok(rate(C.trapMessy) > base * 1.8 && rate(C.trapClean) > base && rate(C.trapMessy) > rate(C.trapClean), 'the pass out of a trap is deflected more often (messy ' + f(100 * rate(C.trapMessy)) + '%, clean ' + f(100 * rate(C.trapClean)) + '%, any pass ' + f(100 * base) + '%; ' + C.trapMessy[1] + ' / ' + C.trapClean[1] + ' traps)');
ok(rate(C.deny) > base * 1.3, 'a denied pass is deflected more often (' + f(100 * rate(C.deny)) + '% vs ' + f(100 * base) + '%; ' + C.deny[1] + ' denials)');
ok(mean(C.backdoor) < mean(C.cutQ) - 0.2, 'beaten backdoor opens the cutter (mean contest ' + f(mean(C.backdoor), 2) + ' vs ' + f(mean(C.cutQ), 2) + ' on other cuts)');
ok(mean(C.over[0]) < mean(C.over[1]) - 0.2 && mean(C.chase[0]) < mean(C.chase[1]) - 0.2, 'beaten by a screen opens the shot (over: ' + f(mean(C.over[0]), 2) + ' vs ' + f(mean(C.over[1]), 2) + '; chase: ' + f(mean(C.chase[0]), 2) + ' vs ' + f(mean(C.chase[1]), 2) + ')');
ok(mean(C.late) < mean(C.back) - 0.2, 'a defense late in transition gives up looser shots (mean contest ' + f(mean(C.late), 2) + ' vs ' + f(mean(C.back), 2) + ' when it got back)');
ok(rate(C.helpOrb) > rate(C.noHelpOrb), 'help leaves offensive rebounds (' + f(100 * rate(C.helpOrb)) + '% after help vs ' + f(100 * rate(C.noHelpOrb)) + '%)');

/* ---------------- D. ratings, personnel, strategy ---------------- */
console.log('D. ratings, personnel and strategy');
var hiD = [0, 0], loD = [0, 0], helperRim = [], allRim = [];
G.forEach(function (gm) {
  var st = gm.st;
  st.events.forEach(function (e) {
    if (e.t === 'duel') {
      var p = st.teams[side(e.p1)].players[slot(e.p1)].a, c = /beaten|separation/.test(e.k) ? 0 : 1;
      if (p.perimeterDefense >= 75) { hiD[0] += c; hiD[1]++; } else if (p.perimeterDefense <= 55) { loD[0] += c; loD[1]++; }
    }
    if (e.t === 'help' && e.k === 'help') { var h = st.teams[side(e.p1)].players[slot(e.p1)].a; helperRim.push((h.interiorDefense + h.blocks) / 2); }
  });
  st.teams.forEach(function (t) { t.players.forEach(function (p) { allRim.push((p.a.interiorDefense + p.a.blocks) / 2); }); });
});
ok(hiD[1] > 100 && loD[1] > 100 && rate(hiD) > rate(loD) + 0.12, 'better perimeter defenders contain more and get beaten less (contain share ' + f(100 * rate(hiD)) + '% for 75+ vs ' + f(100 * rate(loD)) + '% for 55-)');
ok(mean(helperRim) > mean(allRim) + 4, 'the helpers at the rim are the rim protectors (interior / blocks ' + f(mean(helperRim)) + ' vs ' + f(mean(allRim)) + ' league-wide)');
// controlled: the same games with a mutated defense
var CG = G.slice(0, Math.min(G.length, 160));
function count(fn, mut) {
  var o = {};
  CG.forEach(function (gm) { var st = play(gm.save, gm.g, 24, mut).st; st.events.forEach(function (e) { fn(e, o); }); });
  return o;
}
function rotStats(e, o) { if (e.t === 'rot') o.ok = (o.ok || 0) + 1; if (e.t === 'brk') { o.brk = (o.brk || 0) + 1; if (e.k === 'rotate') o.miss = (o.miss || 0) + 1; } }
var aw0 = count(rotStats), aw1 = count(rotStats, function (st) { st.teams.forEach(function (t) { t.players.forEach(function (p) { p.m = Object.assign({}, p.m, { defConsistency: Math.min(99, (p.m && p.m.defConsistency || 50) + 18), iq: Math.min(99, (p.m && p.m.iq || 50) + 18) }); }); }); });
var r0 = aw0.ok / (aw0.ok + aw0.miss), r1 = aw1.ok / (aw1.ok + aw1.miss);
ok(r1 > r0 + 0.04 && aw1.brk < aw0.brk, 'a more aware defense rotates in time more often (' + f(100 * r1) + '% vs ' + f(100 * r0) + '%) and breaks down less (' + aw1.brk + ' vs ' + aw0.brk + ' breakdowns)');
function schemeCount(sys) {
  return count(function (e, o) {
    if (e.t === 'drive' && e.k !== 'transition') o.drv = (o.drv || 0) + 1;
    if (e.t === 'post') o.post = (o.post || 0) + 1;
    if (e.t === 'help') o[e.k] = (o[e.k] || 0) + 1;
    if (e.t === 'cover') o[e.k] = (o[e.k] || 0) + 1;
    if (e.t === 'switch') o.sw = (o.sw || 0) + 1;
    if (e.t === 'screen') o.scr = (o.scr || 0) + 1;
  }, function (st) { st.teams.forEach(function (t) { t.coach = Object.assign({}, t.coach, { dsys: sys }); }); });
}
var SC = {};
['balanced', 'help', 'home', 'paint', 'perimeter', 'switch'].forEach(function (k) { SC[k] = schemeCount(k); });
function per(o, a, b) { return (o[a] || 0) / (o[b] || 1); }
ok(per(SC.help, 'help', 'drv') > per(SC.balanced, 'help', 'drv') * 1.25 && per(SC.home, 'help', 'drv') < per(SC.balanced, 'help', 'drv') * 0.75,
  'Aggressive Help helps on more drives, Stay Home on fewer (' + ['help', 'balanced', 'home'].map(function (k) { return k + ' ' + f(100 * per(SC[k], 'help', 'drv')) + '%'; }).join(', ') + ')');
ok(per(SC.help, 'double', 'post') > per(SC.balanced, 'double', 'post') && per(SC.home, 'double', 'post') < per(SC.balanced, 'double', 'post'), 'double-teams follow the scheme too (help ' + f(100 * per(SC.help, 'double', 'post')) + '%, balanced ' + f(100 * per(SC.balanced, 'double', 'post')) + '%, home ' + f(100 * per(SC.home, 'double', 'post')) + '% of post-ups)');
ok(per(SC.paint, 'drop', 'scr') > per(SC.balanced, 'drop', 'scr') * 1.3, 'Protect the Paint drops on more screens (' + f(100 * per(SC.paint, 'drop', 'scr')) + '% vs ' + f(100 * per(SC.balanced, 'drop', 'scr')) + '%)');
ok(per(SC.perimeter, 'over', 'scr') + per(SC.perimeter, 'hedge', 'scr') > per(SC.paint, 'over', 'scr') + per(SC.paint, 'hedge', 'scr'), 'Protect the Perimeter fights over and hedges more than Protect the Paint');
ok(per(SC.switch, 'sw', 'scr') > per(SC.balanced, 'sw', 'scr') * 1.4, 'Switch-Heavy switches far more screens (' + f(100 * per(SC.switch, 'sw', 'scr')) + '% vs ' + f(100 * per(SC.balanced, 'sw', 'scr')) + '%)');
var tr = { pd: 70, steal: 70 }, good = DA.escape({ pass: 88, iq: 80, height: 78 }, tr, tr), poor = DA.escape({ pass: 50, iq: 45, height: 74 }, tr, tr);
ok(good > poor + 0.25, 'good passers escape traps cleanly far more often (' + f(100 * good) + '% vs ' + f(100 * poor) + '%)');
var hot = DA.helpChance({ scheme: 'balanced', threat: 1.8, helper: { helpBlock: 50, aware: 53 } }), cold = DA.helpChance({ scheme: 'balanced', threat: 0.8, helper: { helpBlock: 50, aware: 53 } });
var dHot = DA.doubleChance({ scheme: 'balanced', post: 75, threat: 1.8 }), dCold = DA.doubleChance({ scheme: 'balanced', post: 75, threat: 0.8 });
ok(hot > cold * 1.4 && dHot > dCold * 1.6, 'hot scorers and high-usage players draw more help (' + f(100 * hot) + '% vs ' + f(100 * cold) + '%) and double-teams (' + f(100 * dHot) + '% vs ' + f(100 * dCold) + '%)');

/* ---------------- E. calibration ---------------- */
console.log('E. calibration (same games, version 24 vs 23)');
function totals(list) {
  var s = {}, q = [0, 0, 0, 0], n = 0;
  list.forEach(function (st) {
    n += 2;
    st.stats.forEach(function (sd) { sd.forEach(function (x) { for (var k in x) if (typeof x[k] === 'number') s[k] = (s[k] || 0) + x[k]; }); });
    st.events.forEach(function (e) { if (e.t === 'shot' && e.q != null) q[e.q]++; });
  });
  var poss = (s.fga + 0.44 * s.fta - s.orb + s.tov) / n, qt = q.reduce(function (a, b) { return a + b; }, 0);
  return { pts: s.pts / n, ortg: 100 * s.pts / n / poss, fg: s.fg / s.fga, tp: s.tp / s.tpa, tpa: s.tpa / n, fta: s.fta / n, stl: s.stl / n, tov: s.tov / n, blk: s.blk / n, ast: s.ast / n, pf: s.pf / n, defl: s.defl / n,
    q: q.map(function (x) { return x / qt; }) };
}
var T24 = totals(G.map(function (g) { return g.st; })), T23 = totals(G.map(function (g) { return g.base; }));
console.log('  v24: ' + ['pts', 'ortg', 'tpa', 'fta', 'stl', 'tov', 'blk', 'ast', 'pf', 'defl'].map(function (k) { return k + ' ' + f(T24[k]) + ' (' + f(T23[k]) + ')'; }).join(', ') + ', FG ' + f(100 * T24.fg) + '% (' + f(100 * T23.fg) + '), 3P ' + f(100 * T24.tp) + '% (' + f(100 * T23.tp) + ')');
ok(Math.abs(T24.pts / T23.pts - 1) < 0.015 && Math.abs(T24.ortg - T23.ortg) < 1.5, 'scoring and efficiency as at version 23 (points ' + f(T24.pts) + ' vs ' + f(T23.pts) + ', rating ' + f(T24.ortg) + ' vs ' + f(T23.ortg) + ')');
ok(Math.abs(T24.fg - T23.fg) < 0.005 && Math.abs(T24.tp - T23.tp) < 0.007, 'field-goal and three-point percentages as at version 23');
ok(Math.abs(T24.stl - T23.stl) < 0.4 && Math.abs(T24.tov - T23.tov) < 0.5 && Math.abs(T24.blk - T23.blk) < 0.3 && T24.defl <= T23.defl * 1.05,
  'no inflated defensive statistics: steals ' + f(T24.stl, 2) + ' (' + f(T23.stl, 2) + '), turnovers ' + f(T24.tov, 2) + ' (' + f(T23.tov, 2) + '), blocks ' + f(T24.blk, 2) + ' (' + f(T23.blk, 2) + '), deflections ' + f(T24.defl, 2) + ' (' + f(T23.defl, 2) + ')');
ok(Math.abs(T24.ast - T23.ast) < 0.7 && Math.abs(T24.pf - T23.pf) < 0.7 && Math.abs(T24.fta - T23.fta) < 0.8, 'assists, fouls and free throws as at version 23');
ok(T24.q.every(function (x, i) { return Math.abs(x - T23.q[i]) < 0.02; }), 'the league’s contest mix as at version 23 (' + T24.q.map(function (x) { return f(100 * x); }).join(' / ') + ' vs ' + T23.q.map(function (x) { return f(100 * x); }).join(' / ') + ')');

/* ---------------- F. commentary ---------------- */
console.log('F. commentary');
var textBad = [], fallbacks = [], seen = {}, repeats = 0, defLines = 0;
G.slice(0, 60).forEach(function (gm) {
  var st = gm.st, ctx = { name: function (k) { var p = k.split(':'); return st.teams[+p[0]].players[+p[1]].short; }, team: function (t) { return { abbr: st.teams[t].abbr, name: st.teams[t].name }; }, regPeriods: 4 };
  var last = null;
  st.events.forEach(function (e, i) {
    var std = PB.describe(e, ctx).text, rows = BR.rows(st.events, i, ctx);
    [std].concat(rows.map(function (r) { return r.text; })).forEach(function (t) { if (/[{}]|undefined|NaN|null/.test(t)) textBad.push(e.t + ': ' + t); });
    if (DEF[e.t] || (e.t === 'steal' && e.k) || (e.t === 'brk' && e.k === 'rotate')) {
      defLines++;
      if (/defends the screen\.|guards .* \.$|helps\.$|rotates\.$|denies the pass\.$|The defense gets back\.$/.test(std) && !DA.KINDS[e.t]) fallbacks.push(std);
      var kk = e.t + ':' + e.k + (e.r != null ? e.r : '');
      (seen[kk] = seen[kk] || {})[std.replace(/[A-Z]\. [^ ]+( [A-Z][a-z]+)?/g, 'X')] = 1;
      if (last && last.t === std && last.pos === e.pos) repeats++;   // inside one possession, where lines sit next to each other
      last = { t: std, pos: e.pos };
    }
  });
});
ok(!textBad.length, 'every event reads in Standard and Broadcast with no placeholders (' + textBad.slice(0, 3).join(' | ') + ')');
var thin = Object.keys(seen).filter(function (k) { return Object.keys(seen[k]).length < 2 && !/^steal:(inbound|loose|trap|lob|entry|outlet|post)|cover:trap|tdef:late/.test(k); });
ok(!thin.length, 'each common defensive action has several lines (' + thin.join(', ') + ')');
ok(repeats / 60 < 0.1, 'a defensive line rarely repeats the one before it in the same possession (' + repeats + ' of ' + defLines + ' lines in 60 games)');
var tsrc = fs.readFileSync(R + '/scripts/play-by-play.js', 'utf8') + fs.readFileSync(R + '/scripts/pbp-broadcast.js', 'utf8');
var tables = ['COVER', 'DUEL', 'HELP', 'ROT', 'DENY', 'TDEF', 'STEAL', 'HELP_ATT', 'ALTERED', 'THROUGH', 'CHASE'].map(function (n) { var a = tsrc.indexOf('var ' + n + ' = '); return a === -1 ? '' : tsrc.slice(a, tsrc.indexOf('};', a) + 2); }).join('\n');
ok(tables.length > 2000 && !/\b(his|him|he|she|her)\b/i.test(tables.replace(/\{[^}]*\}/g, '')), 'no gendered pronouns in the defensive templates');

console.log((fails ? fails + ' FAILED' : checks + ' checks, all passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(0) + ' s)');
process.exit(fails ? 1 : 0);
