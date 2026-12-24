#!/usr/bin/env node
/* Star minutes (HDRotations.recommend -> game-engine.js teamSide targets).
   The staff's recommendation used to hand out starter minutes by position slot
   (PG 34, SG 33, SF 32, PF 31, C 30), so a team's best player averaged about
   30 MPG like any other starter. Now starters are ranked by the coach's eye.
   A. the model, every team of a fresh seeded league at full energy:
      the pool is exactly 5 × G, nobody passes the cap, the injured get nothing;
      each team's best starter (coach's ranking; under 32: veterans are trimmed
      on purpose) gets the most starter minutes; every best starter gets 34+; the gap from the best to the fifth starter is at least 5;
      minutes follow the player, not the slot (swapping two starters' positions
      changes nobody's minutes); the default rotation (defaults(), the editor's
      starting point) ranks starters the same way; deterministic.
   B. the engine, 40 days of a seeded league (energy and recent load are real):
      a team's best player (by rating) averages 31.5–36 MPG, its third 28–33,
      its fifth under its first by 5+; 90+ rated starters average 31.5+
      (both were about 30 before);
      the season's top MPG stays at or under 39 (minutes scaled to a regulation-length game, so overtime doesn't count); team minutes stay 5 × G.
   node tools/validate-minutes.js   (SEED=... for another league) */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var G = require(R + '/scripts/game-sim.js');
var Ro = require(R + '/scripts/rotations.js');
var Co = require(R + '/scripts/coaches.js');

var fails = 0, checks = 0, t0 = Date.now();
function ok(c, msg) { checks++; console.log((c ? '  ok   ' : '  FAIL ') + msg); if (!c) fails++; }
var POS = Ro.POSITIONS;
var save = D.createDynasty({ leagueName: 'Minutes', gmName: 'Minutes Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: process.env.SEED || 'minutes-check-1' }, F);
var T = Ro.totals(save);
var teams = save.teams.map(function (t) { return t.id; });
var byId = {}; save.players.forEach(function (p) { byId[p.id] = p; });

/* --- A. the model ------------------------------------------------------------------- */
console.log('A. recommend(), ' + teams.length + ' teams at full energy');
var defOk = 0, poolOk = 0, capOk = 0, bestTop = 0, bestN = 0, bestMin = [], spreadOk = 0, slotOk = 0, detOk = 0;
teams.forEach(function (tm) {
  var rec = Ro.recommend(save, tm, { phase: 'regular', nights: 3 });
  var ids = Object.keys(rec.minutes);
  if (ids.reduce(function (s, id) { return s + rec.minutes[id]; }, 0) === T.total) poolOk++;
  if (ids.every(function (id) { return rec.minutes[id] <= rec.cap; })) capOk++;
  var rot = Ro.get(save, tm), coach = Co.forTeam(save, tm);
  var st = POS.map(function (k) { return rot.units.starters[k]; }).filter(function (id) { return byId[id]; });
  var score = function (id) { return coach ? Co.minutesScore(coach, byId[id]) : byId[id].overall; };
  var ranked = st.slice().sort(function (a, b) { return score(b) - score(a) || a.localeCompare(b); });   // the staff's own tie-break
  var mins = ranked.map(function (id) { return rec.minutes[id]; });
  if (byId[ranked[0]].age < Ro.REC.ageFrom) { bestN++; if (mins[0] === Math.max.apply(null, mins)) bestTop++; }   // veterans are trimmed on purpose
  bestMin.push(mins[0]);
  if (mins[0] - mins[mins.length - 1] >= 5) spreadOk++;
  // swap the PG and the C: the same players, other slots -> the same minutes
  var sw = JSON.parse(JSON.stringify(rot)), a = sw.units.starters.PG; sw.units.starters.PG = sw.units.starters.C; sw.units.starters.C = a;
  var rec2 = Ro.recommend(save, tm, { phase: 'regular', nights: 3, rot: sw });
  if (st.every(function (id) { return rec2.minutes[id] === rec.minutes[id]; })) slotOk++;
  var dm = Ro.defaults(save, tm).minutes, dRank = ranked.map(function (id) { return dm[id]; });
  if (dRank.every(function (m, i) { return i === 0 || m <= dRank[i - 1]; })) defOk++;
  if (JSON.stringify(Ro.recommend(save, tm, { phase: 'regular', nights: 3 }).minutes) === JSON.stringify(rec.minutes)) detOk++;
});
var n = teams.length;
ok(poolOk === n, 'the minute pool is exactly ' + T.total + ' (' + poolOk + '/' + n + ' teams)');
ok(capOk === n, 'nobody passes the per-player cap (' + capOk + '/' + n + ')');
ok(bestTop === bestN && bestN > n / 2, "each team's best starter (under " + Ro.REC.ageFrom + ') gets the most starter minutes (' + bestTop + '/' + bestN + ')');
var minBest = Math.min.apply(null, bestMin), avgBest = bestMin.reduce(function (s, x) { return s + x; }, 0) / n;
ok(minBest >= 34, 'the best starter is recommended 34+ minutes (lowest ' + minBest + ', average ' + avgBest.toFixed(1) + ')');
ok(spreadOk >= n * 0.9, 'best to fifth starter: a gap of 5+ minutes (' + spreadOk + '/' + n + ')');
ok(slotOk === n, 'minutes follow the player, not the position slot (' + slotOk + '/' + n + ')');
ok(defOk === n, 'the default rotation (the Rotations editor\'s starting point) ranks starters the same way (' + defOk + '/' + n + ')');
ok(detOk === n, 'deterministic (' + detOk + '/' + n + ')');

/* --- B. the engine ------------------------------------------------------------------ */
console.log('B. the engine, 40 days');
var P = {}, teamMin = { ok: 0, n: 0 }, run = E.run;
E.run = function (st) {
  var r = run.apply(this, arguments);
  if (st.status === 'final' && !st.__minutes) {
    st.__minutes = 1;
    [0, 1].forEach(function (t) {
      var pl = st.teams[t].players, ovrs = pl.map(function (q) { return q.ovr; }).sort(function (x, y) { return y - x; });
      var tot = 0;
      pl.forEach(function (p, i) {
        var a = P[p.id] = P[p.id] || { ovr: p.ovr, g: 0, sec: 0, secReg: 0, rk: 0, st: 0 };
        var regLen = st.rules.periods * st.rules.periodSec, gameLen = regLen + Math.max(0, st.period - st.rules.periods) * (st.rules.otSec || 300);
        a.g++; a.sec += st.stats[t][i].sec; a.secReg += st.stats[t][i].sec * regLen / gameLen; a.rk += ovrs.indexOf(p.ovr) + 1; if (p.starter) a.st++;   // secReg: overtime scaled out
        tot += st.stats[t][i].sec;
      });
      var reg = st.rules.periods * st.rules.periodSec * 5, ot = Math.max(0, st.period - st.rules.periods) * (st.rules.otSec || 300) * 5;
      teamMin.n++; if (Math.abs(tot - reg - ot) < 5) teamMin.ok++;
    });
  }
  return r;
};
for (var d = 0; d < 40; d++) G.advanceDay(save);
E.run = run;
var rows = Object.keys(P).map(function (k) { var a = P[k]; a.mpg = a.sec / 60 / a.g; a.rank = Math.round(a.rk / a.g); return a; }).filter(function (a) { return a.g >= 8; });
var avg = function (x) { return x.length ? x.reduce(function (s, a) { return s + a.mpg; }, 0) / x.length : NaN; };
var r1 = avg(rows.filter(function (a) { return a.rank === 1; })), r3 = avg(rows.filter(function (a) { return a.rank === 3; })), r5 = avg(rows.filter(function (a) { return a.rank === 5; }));
var stars = rows.filter(function (a) { return a.ovr >= 90 && a.st >= a.g * 0.8; }), sAvg = avg(stars);
// the top-MPG cap is about the rotation, not overtime: minutes scaled to a regulation-length game
var top = rows.reduce(function (m, a) { return Math.max(m, a.secReg / 60 / a.g); }, 0);
ok(r1 >= 31.5 && r1 <= 36, "a team's best player averages 31.5–36 MPG (" + r1.toFixed(1) + ')');
ok(r3 >= 28 && r3 <= 33, 'its third-best 28–33 MPG (' + r3.toFixed(1) + ')');
ok(r1 - r5 >= 5, 'the best plays 5+ minutes more than the fifth-best (' + r1.toFixed(1) + ' vs ' + r5.toFixed(1) + ')');
ok(!stars.length || sAvg >= 31.5, '90+ rated starters average 31.5+ MPG (' + (stars.length ? sAvg.toFixed(1) + ', ' + stars.length + ' players' : 'none in this league') + ')');
ok(top <= 39, 'top MPG stays at or under 39, overtime scaled out (' + top.toFixed(1) + ')');
ok(teamMin.ok === teamMin.n, 'team minutes stay 5 × G every game (' + teamMin.ok + '/' + teamMin.n + ')');

console.log(checks + ' checks, ' + fails + ' failures (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
process.exit(fails ? 1 : 0);
