#!/usr/bin/env node
/* Dev tool: the late-clock scramble (engine version 35, scripts/late-clock.js).
     A  the rules: the late-clock rating; the one quick swing (only to a clearly better creator, more the
        smarter the handler, bounded); violations (fewer for a better creator, more against pressure and
        after the swing, bounded); the looks (a bailout when the time is gone, more for a poor creator,
        the shooter's range picks the pull-up); the make penalty (less for a better creator, bounded)
     B  the games: how often; each scramble row sits in a half-court trip (never transition or the end-of-
        period clock), after the set, and ends in the handler's or the swing's shot (self-created, a
        scramble look, under 2 s on the shot clock) or in a shot-clock violation; every violation comes
        from a scramble; every line reads as text, classic and broadcast
     C  what it does: the better the creator, the better the trip, and the fewer violations; a scramble trip
        is worse than an ordinary half-court one; the swing goes to a better creator
     D  replay: version 34 games have no scramble (and still their flat-rate violations); instant and
        step-by-step agree at version 35
     E  league totals: the same games (twice as many) at version 34 and 35
     node tools/validate-late-clock.js [games=300]   (~90 s) */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var LC = require('../scripts/late-clock.js');
var PBP = require('../scripts/play-by-play.js');
var BC = require('../scripts/pbp-broadcast.js');

var N = Number(process.argv[2]) || 300, t0 = Date.now();
var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function f3(x) { return x.toFixed(3); }
function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : '—'; }

/* --- A ------------------------------------------------------------------------------------- */
console.log('A) the rules');
var avg = { bh: 60, mid: 60, three: 60, speed: 60, clutch: 55, iq: 60 }, star = { bh: 88, mid: 85, three: 86, speed: 84, clutch: 85, iq: 82 };
ok(LC.rating(star) > LC.rating(avg) + 20, 'the rating: a real creator ' + LC.rating(star).toFixed(1) + ', a typical player ' + LC.rating(avg).toFixed(1));
ok(LC.rating(Object.assign({}, avg, { three: 85 })) === LC.rating(Object.assign({}, avg, { mid: 85 })), 'the better of Mid-Range and Three Point counts');
ok(LC.swing({ h: 70, best: 74, iq: 90 }) === 0, 'no swing to a teammate who is not clearly better (gap ' + LC.CONFIG.GAP + ')');
ok(LC.swing({ h: 60, best: 80, iq: 85 }) > LC.swing({ h: 60, best: 80, iq: 50 }) && LC.swing({ h: 0, best: 100, iq: 100 }) <= LC.CONFIG.SWING.max,
  'the swing: more the smarter the handler (' + f3(LC.swing({ h: 60, best: 80, iq: 50 })) + ' → ' + f3(LC.swing({ h: 60, best: 80, iq: 85 })) + '), at most ' + LC.CONFIG.SWING.max);
var V = function (o) { return LC.violation(Object.assign({ rating: 70, pressure: 55, swung: false }, o)); };
ok(V({ rating: 55 }) > V({}) * 2 && V({ rating: 85 }) < V({}) / 2, 'violations: far fewer for a better creator (' + f3(V({ rating: 55 })) + ' / ' + f3(V({})) + ' / ' + f3(V({ rating: 85 })) + ')');
ok(V({ pressure: 80 }) > V({}) && V({ swung: true }) > V({}), 'more against on-ball pressure and after the swing');
ok(V({ rating: 0, pressure: 100, swung: true }) <= LC.CONFIG.viol.max && V({ rating: 100, pressure: 0 }) >= LC.CONFIG.viol.min, 'bounded');
var L = function (o) { var w = LC.looks(Object.assign({ rating: 70, speed: 65, layups: 65, mid: 60, three: 60, left: null }, o)), s = 0; Object.keys(w).forEach(function (k) { s += w[k]; }); Object.keys(w).forEach(function (k) { w[k] /= s; }); return w; };
ok(L({ left: 0.4 }).bail === 1, 'with the time gone (under ' + LC.CONFIG.BAIL + ' s after the swing): nothing but a bailout');
ok(L({ rating: 55 }).bail > L({ rating: 80 }).bail * 2, 'a poor creator ends up chucking more (' + pct(L({ rating: 55 }).bail, 1) + ' against ' + pct(L({ rating: 80 }).bail, 1) + ')');
ok(L({ three: 85, mid: 55 }).pull3 > L({ three: 85, mid: 55 }).pull2 * 2 && L({ three: 50, mid: 85 }).pull2 > L({ three: 50, mid: 85 }).pull3 * 2, 'the shooter’s range picks the pull-up');
ok(L({ t3: 0 }).pull3 === 0 && L({ t3: 0 }).bail === 0 && L({ t3: 0, left: 0.4 }).pull2 === 1 && L({ t3: 0.5 }).pull3 < L({}).pull3, 'the league’s Three-Point Tendency scales the threes (at 0: none, the bailout a long two)');
ok(L({ speed: 90, layups: 90 }).drive > L({ speed: 50, layups: 50 }).drive * 1.5, 'a quick finisher drives more');
ok(LC.penalty(55) > LC.penalty(70) && LC.penalty(70) > LC.penalty(85) && LC.penalty(0) <= LC.CONFIG.pen.max && LC.penalty(100) >= 0,
  'the make penalty: less for a better creator, bounded (' + f3(LC.penalty(55)) + ' / ' + f3(LC.penalty(70)) + ' / ' + f3(LC.penalty(85)) + ')');

/* --- B ------------------------------------------------------------------------------------- */
console.log('B) the games');
var save = D.createDynasty({ leagueName: 'Late League', gmName: 'Late GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'lc' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var naming = { name: function (k) { return 'P' + k; }, full: function (k) { return 'Player ' + k; }, team: function (t) { return { name: 'Team' + t, abbr: 'T' + t }; }, regPeriods: 4, person: function () { return null; } };
var cur = null, rAt = {}, swAt = {}, oV = LC.violation, oS = LC.swing;
LC.violation = function (c) { rAt[cur.possId] = c.rating; return oV(c); };
LC.swing = function (c) { var p = oS(c); swAt[cur.possId] = c; return p; };
function play(g, v) { var st = E.create(save, g); st.v = v; cur = st; rAt = {}; swAt = {}; E.run(st, 'end'); return st; }
function trips(st) {
  var by = {}, out = [], prev = 0;
  st.events.forEach(function (e) { if (e.pos != null) (by[e.pos] = by[e.pos] || []).push(e); });
  Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).forEach(function (p) {
    var ev = by[p], last = ev[ev.length - 1], tot = (last.a || 0) + (last.h || 0);
    out.push({ pos: p, ev: ev, pts: tot - prev }); prev = tot;
  });
  return out;
}
var TYPES = {}; Object.keys(LC.TYPE).forEach(function (k) { TYPES[LC.TYPE[k]] = 1; });
var b = { g: 0, sc: 0, where: 0, order: 0, shot: 0, viol: 0, violOut: 0, text: [], swings: 0, swWorse: 0, half: [0, 0], lateP: [0, 0], band: {}, vBand: {} };
function band(r) { return r < 62 ? 'a <62' : r < 70 ? 'b 62–70' : r < 78 ? 'c 70–78' : 'd 78+'; }
games.forEach(function (g) {
  var st = play(g, 35); b.g++;
  var rA = rAt, sA = swAt;
  trips(st).forEach(function (T) {
    var ev = T.ev, li = -1;
    for (var j = 0; j < ev.length; j++) if (ev[j].t === 'clock' && ev[j].k === 'late') { li = j; break; }
    var viol = ev.some(function (e) { return e.t === 'tov' && e.k === 'shot clock violation'; });
    if (viol && li < 0) b.violOut++;
    var half = ev.some(function (e) { return e.t === 'adv' && e.k !== 'push'; }) || ev.some(function (e) { return e.t === 'inbound' && e.k === 'side'; });
    if (li < 0) { if (half) { b.half[0]++; b.half[1] += T.pts; } return; }
    b.sc++; b.lateP[0]++; b.lateP[1] += T.pts;
    var L0 = ev[li];
    if (ev.some(function (e, k) { return k < li && ((e.t === 'adv' && e.k === 'push') || (e.t === 'clock' && e.k !== 'late') || (e.t === 'drive' && e.k === 'transition')); })) b.where++;
    if (ev.slice(li + 1).some(function (e) { return e.t === 'inbound' || e.t === 'adv'; })) b.order++;
    var sw = ev.slice(li + 1).filter(function (e) { return e.t === 'pass' && e.k === 'late'; })[0] || null, who = sw ? sw.p2 : L0.p1;   // (a defense row may come between)
    if (sw) { b.swings++; var c = sA[T.pos]; if (!c || c.best - c.h < LC.CONFIG.GAP) b.swWorse++; }
    var sh = ev.filter(function (e) { return e.t === 'shot' || e.t === 'shotFouled'; })[0];
    if (viol) b.viol++;
    else if (sh && !(sh.p1 === who && !sh.p2 && TYPES[sh.st] && sh.sc <= 2)) b.shot++;
    var r = rA[T.pos];
    if (r != null) { var bb = band(r), x = b.band[bb] || (b.band[bb] = [0, 0]), y = b.vBand[bb] || (b.vBand[bb] = [0, 0]); x[0]++; x[1] += T.pts; y[0]++; if (viol) y[1]++; }
    [L0, sw].forEach(function (e) {
      if (!e) return;
      var tx = PBP.describe(e, naming).text;
      if (!tx || /\{|undefined|null/.test(tx)) b.text.push(tx);
    });
  });
  if (b.g <= 40) {                                             // broadcast rows for the scramble's rows
    st.events.forEach(function (e, i) {
      if (!((e.t === 'clock' && e.k === 'late') || (e.t === 'pass' && e.k === 'late'))) return;
      var rows = BC.rows(st.events, i, naming) || [];
      rows.forEach(function (rw) { var tx = rw && (rw.text || rw); if (typeof tx !== 'string' || /\{|undefined/.test(tx)) b.text.push(String(tx)); });
    });
  }
});
ok(b.sc / b.g >= 8 && b.sc / b.g <= 20, 'scrambles: ' + (b.sc / b.g).toFixed(1) + ' a game, ' + pct(b.swings, b.sc) + ' with the one quick swing');
ok(b.where === 0, 'only half-court trips: never after a transition push or in the end-of-period clock (' + b.where + ')');
ok(b.order === 0, 'the scramble comes after the set, never before the bring-up (' + b.order + ')');
ok(b.shot === 0, 'it ends in a self-created scramble look by the handler or the swing’s man, under 2 s on the shot clock (' + b.shot + ')');
ok(b.viol > 0 && b.violOut === 0, 'every shot-clock violation (' + b.viol + ', ' + (b.viol / b.g).toFixed(2) + ' a game) comes from a scramble (' + b.violOut + ' elsewhere)');
ok(b.text.length === 0, 'every scramble row reads as text, classic and broadcast (' + b.text.length + (b.text[0] ? ': ' + b.text[0] : '') + ')');

/* --- C ------------------------------------------------------------------------------------- */
console.log('C) what it does');
var bands = Object.keys(b.band).sort(), pp = function (k) { return b.band[k][1] / b.band[k][0]; }, vr = function (k) { return b.vBand[k][1] / b.vBand[k][0]; };
var lo = bands[0], hi = bands[bands.length - 1];
ok(bands.length >= 3 && pp(hi) > pp(lo) + 0.3, 'the better the creator, the better the trip: ' + bands.map(function (k) { return k + ' ' + f3(pp(k)) + ' (' + b.band[k][0] + ')'; }).join(', '));
ok(vr(lo) > vr(hi) * 3, 'and the fewer violations: ' + bands.map(function (k) { return k + ' ' + pct(b.vBand[k][1], b.vBand[k][0]); }).join(', '));
var pL = b.lateP[1] / b.lateP[0], pH = b.half[1] / b.half[0];
ok(pL < pH - 0.03, 'a scramble trip scores ' + f3(pL) + ' a trip, an ordinary half-court one ' + f3(pH));
ok(b.swings > 0 && b.swWorse === 0, 'the swing only goes to a clearly better creator (' + b.swWorse + ' of ' + b.swings + ' not)');

/* --- D ------------------------------------------------------------------------------------- */
console.log('D) replay');
var s33 = 0, v33 = 0; games.slice(0, 150).forEach(function (g) { var st = play(g, 34); st.events.forEach(function (e) { if ((e.t === 'clock' && e.k === 'late') || (e.t === 'pass' && e.k === 'late')) s33++; if (e.t === 'tov' && e.k === 'shot clock violation') v33++; }); });
ok(s33 === 0 && v33 > 0, 'version 34 games have no scramble (' + s33 + ') and still their flat-rate violations (' + v33 + ' in 150 games)');
var gi = games.findIndex(function (g) { return play(g, 35).events.some(function (e) { return e.t === 'pass' && e.k === 'late'; }); });
var sa = play(games[gi], 35), sb = E.create(save, games[gi]); sb.v = 35; while (!sb.done) { E.step(sb); sb = JSON.parse(JSON.stringify(sb)); }
ok(JSON.stringify(sa.events) === JSON.stringify(sb.events) && sa.score.join() === sb.score.join(), 'instant and step-by-step (save/restore every step) agree at version 35, in a game with a swing');
LC.violation = oV; LC.swing = oS;

/* --- E ------------------------------------------------------------------------------------- */
console.log('E) league totals');
var games2 = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, 2 * N);
function tot(v) {
  var a = { pts: 0, fga: 0, p3: 0, tov: 0 };
  games2.forEach(function (g) { var st = play(g, v); a.pts += st.score[0] + st.score[1]; st.events.forEach(function (e) { if (e.t === 'shot') { a.fga++; if (/three/.test(e.st || '')) a.p3++; } else if (e.t === 'tov') a.tov++; }); });
  Object.keys(a).forEach(function (k) { a[k] /= games2.length; }); return a;
}
var T0 = tot(34), T1 = tot(35);
// the scramble makes the dying-clock trips worse on purpose: points may drop a little (not rise), the rest barely moves
ok(T1.pts - T0.pts < 1 && T0.pts - T1.pts < 3.5 && Math.abs(T1.fga - T0.fga) < 1.5 && Math.abs(T1.tov - T0.tov) < 0.6 && Math.abs(T1.p3 - T0.p3) < 2,
  'per game v34 → v35: points ' + T0.pts.toFixed(1) + ' → ' + T1.pts.toFixed(1) + ', FGA ' + T0.fga.toFixed(1) + ' → ' + T1.fga.toFixed(1) + ', 3PA ' + T0.p3.toFixed(1) + ' → ' + T1.p3.toFixed(1) + ', turnovers ' + T0.tov.toFixed(1) + ' → ' + T1.tov.toFixed(1));

console.log(fails ? fails + ' of ' + total + ' late-clock checks FAILED (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)' : 'All ' + total + ' late-clock checks passed (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
