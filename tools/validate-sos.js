#!/usr/bin/env node
/* Strength of Schedule checks (scripts/sos.js).
   1) A hand-built schedule with known answers (worked out by hand below):
      opponent records exclude games against the evaluated team, every matchup
      counts (repeat opponents too), played / remaining / overall split, ties
      share a rank and a tier, an opponent with no eligible games is left out and
      flagged, preseason / play-in / playoff / canceled games never count.
   2) A simulated league: every team ranked 1..N, values agree with a brute-force
      recomputation, overall SOS averages about .500, SOS updates as games finish,
      a past season keeps its final records, and computing SOS never changes the save.
   node tools/validate-sos.js */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var Sim = require('../scripts/game-sim.js');
var X = require('../scripts/sos.js');

var checks = 0, fails = 0;
function ok(c, m) { checks++; if (!c) { fails++; if (fails <= 25) console.log('FAIL ' + m); } }
function near(a, b) { return a != null && Math.abs(a - b) < 1e-9; }

// --- 1) known schedule ------------------------------------------------------------------
// Final: A>B, A>C, B>C, D>A, C>D, B>D        Records: A 2-1, B 2-1, C 1-2, D 1-2, E 0-0
// Scheduled: A–B, A–D, C–D, A–B, A–E
// Ignored: playoff A>D (final), preseason B>A (final), canceled C–A
var n = 0;
function g(away, home, aS, hS, phase, status) {
  return { id: 'k' + (++n), seasonYear: 2030, phase: phase || 'regular', status: status || (aS == null ? 'scheduled' : 'final'),
    awayId: away, homeId: home, awayScore: aS == null ? null : aS, homeScore: hS == null ? null : hS, date: '2030-11-01', time: '19:00' };
}
var games = [
  g('B', 'A', 90, 100), g('C', 'A', 95, 101), g('C', 'B', 88, 99), g('A', 'D', 97, 104), g('D', 'C', 90, 93), g('D', 'B', 85, 95),
  g('A', 'B'), g('D', 'A'), g('C', 'D'), g('B', 'A'), g('E', 'A'),
  g('D', 'A', 80, 120, 'playoffs'), g('A', 'B', 70, 120, 'preseason'), g('C', 'A', null, null, 'regular', 'canceled')
];
var mini = { calendar: { seasonYear: 2030 }, schedule: { seasons: { 2030: { teams: { A: {}, B: {}, C: {}, D: {}, E: {} }, games: games } } } };
var R = X.compute(mini, 2030), T = R.teams;
// A: played B (1.000 without A), C (.500), D (.000) -> .500; remaining B, D, B -> .667, E has no games -> left out
ok(near(T.A.played.value, 0.5), 'A played SOS .500 (got ' + T.A.played.value + ')');
ok(near(T.A.remaining.value, 2 / 3) && T.A.remaining.matchups === 4 && T.A.remaining.counted === 3 && T.A.remaining.incomplete, 'A remaining SOS .667 over 3 of 4 matchups, incomplete (E has no games)');
ok(near(T.A.overall.value, 3.5 / 6) && T.A.overall.omitted === 1, 'A overall SOS .583 (B twice counts twice), E omitted');
ok(T.A.breakdown.completed.above === 1 && T.A.breakdown.completed.even === 1 && T.A.breakdown.completed.below === 1 && T.A.breakdown.completed.none === 0, 'A completed: 1 above, 1 at .500, 1 below');
ok(T.A.breakdown.remaining.above === 2 && T.A.breakdown.remaining.below === 1 && T.A.breakdown.remaining.none === 1, 'A remaining: B twice above, D below, E no games');
// D: played A (1.000 without D), C (.000), B (.500) -> .500; remaining A, C -> .500
ok(near(T.D.played.value, 0.5) && near(T.D.remaining.value, 0.5) && near(T.D.overall.value, 0.5), 'D played / remaining / overall .500');
ok(near(T.B.played.value, 0.5) && near(T.C.played.value, 0.5), 'B and C played .500');
// E: no games played; remaining vs A (A is 2-1 without E) -> .667
ok(T.E.played.value === null && T.E.played.rank === null && T.E.played.tier === null, 'E has no played SOS (unranked, no tier)');
ok(near(T.E.remaining.value, 2 / 3), 'E remaining SOS = A\'s record .667');
// ties: A–D played .500 all tied -> rank 1, shared tier; whole league tied reads Average
ok(['A', 'B', 'C', 'D'].every(function (t) { return T[t].played.rank === 1 && T[t].played.of === 4 && T[t].played.tier === 'average'; }), 'four-way tie: all rank 1, tier Average');
// remaining: A .667, E .667 tie at 1; B .500, C .500, D .500 tie at 3
ok(T.A.remaining.rank === 1 && T.E.remaining.rank === 1 && T.B.remaining.rank === 3 && T.D.remaining.rank === 3, 'remaining ranks 1, 1, 3, 3, 3');
ok(T.A.remaining.tier === T.E.remaining.tier && T.B.remaining.tier === T.C.remaining.tier, 'tied teams share a tier');
ok(T.A.remaining.tier === 'very-difficult' && T.B.remaining.tier === 'average', 'remaining tiers by rank: rank 1 of 5 Very Difficult, rank 3 of 5 Average');
// overall: E .667 (one game, vs A) > A .583 > B, C, D .500
ok(T.E.overall.rank === 1 && T.A.overall.rank === 2 && T.B.overall.rank === 3 && T.D.overall.rank === 3, 'overall ranks: E 1, A 2, B/C/D tied 3');
ok(X.fmt(T.A.overall.value) === '.583' && X.fmt(null) === '—' && X.fmt(1) === '1.000', 'three-decimal display, — when unavailable');
ok(!R.provisional, '6 of 11 regular games final: not provisional');
// provisional / empty
var empty = X.compute({ calendar: { seasonYear: 2030 }, schedule: { seasons: { 2030: { teams: { A: {} }, games: [] } } } }, 2030);
ok(empty.provisional && empty.teams.A.overall.value === null && empty.teams.A.overall.matchups === 0, 'empty schedule: nothing calculated, provisional');
ok(X.compute({ calendar: { seasonYear: 2030 }, schedule: {} }, 2030).teams && true, 'no schedule at all: no crash');
// --- 2) a simulated league ----------------------------------------------------------------
var save = D.createDynasty({ leagueName: 'SOS League', gmName: 'SOS GM', inauguralYear: '2026', franchiseId: 'fr-001' }, F);
var Y = save.calendar.seasonYear, days = 0;
var pre = X.compute(save, Y);
ok(pre.provisional && Object.keys(pre.teams).every(function (t) { return pre.teams[t].played.value === null && pre.teams[t].overall.value === null; }), 'before any game: no values (no .500 defaults)');
function finals() { return save.schedule.seasons[Y].games.filter(function (x) { return x.phase === 'regular' && x.status === 'final'; }).length; }
var total = save.schedule.seasons[Y].games.filter(function (x) { return x.phase === 'regular'; }).length;
while (finals() < total * 0.3 && days < 300) { Sim.advanceDay(save); days++; }
var before = JSON.stringify(save);
var A = X.compute(save, Y);
ok(JSON.stringify(save) === before, 'computing SOS never changes the save');
ok(!A.provisional, '30% played: not provisional');
var ids = Object.keys(A.teams), N = ids.length;
['played', 'remaining', 'overall'].forEach(function (k) {
  var ranked = ids.filter(function (t) { return A.teams[t][k].rank != null; }).sort(function (a, b) { return A.teams[a][k].rank - A.teams[b][k].rank; });
  ok(ranked.length === N, k + ': every team ranked (' + ranked.length + '/' + N + ')');
  // a better rank never shows a lower value (compared at the displayed precision, where ties share a rank)
  for (var i = 1; i < ranked.length; i++) {
    var p0 = A.teams[ranked[i - 1]][k], p1 = A.teams[ranked[i]][k];
    ok(Math.round(p0.value * 1000) >= Math.round(p1.value * 1000) && (p0.rank === p1.rank) === (Math.round(p0.value * 1000) === Math.round(p1.value * 1000)), k + ': ranks follow values');
  }
  ok(A.teams[ranked[0]][k].rank === 1, k + ': rank 1 is the hardest');
  var tiers = {}; ranked.forEach(function (t) { tiers[A.teams[t][k].tier] = (tiers[A.teams[t][k].tier] || 0) + 1; });
  // ties can push a tier to 7+ teams or empty the next one; with few ties it's about a fifth each
  ok(Object.keys(tiers).length >= 4, k + ': tiers spread across the league ' + JSON.stringify(tiers));
  ranked.forEach(function (t) { var m = A.teams[t][k]; ok(m.tier === X.TIERS[Math.min(4, Math.floor((m.rank - 1) * 5 / N))].key, k + ': tier follows rank (' + m.rank + ' → ' + m.tier + ')'); });
});
// brute force for a few teams
var G = save.schedule.seasons[Y].games;
function bf(team, which) {
  var pcts = [];
  G.forEach(function (x) {
    if (x.phase !== 'regular' || x.status === 'canceled' || x.status === 'postponed' || (x.homeId !== team && x.awayId !== team)) return;
    var fin = x.status === 'final';
    if (which === 'played' && !fin || which === 'remaining' && fin) return;
    var o = x.homeId === team ? x.awayId : x.homeId, w = 0, gp = 0;
    G.forEach(function (y) {
      if (y.phase !== 'regular' || y.status !== 'final' || (y.homeId !== o && y.awayId !== o) || y.homeId === team || y.awayId === team) return;
      gp++; if ((y.homeId === o) === (y.homeScore > y.awayScore)) w++;
    });
    if (gp) pcts.push(w / gp);
  });
  return pcts.length ? pcts.reduce(function (a, b) { return a + b; }, 0) / pcts.length : null;
}
ids.slice(0, 8).forEach(function (t) {
  ['played', 'remaining', 'overall'].forEach(function (k) { ok(near(A.teams[t][k].value, bf(t, k)), t + ' ' + k + ' matches brute force (' + A.teams[t][k].value + ' vs ' + bf(t, k) + ')'); });
  var b = A.teams[t].breakdown, played = G.filter(function (x) { return x.phase === 'regular' && x.status === 'final' && (x.homeId === t || x.awayId === t); }).length;
  ok(b.completed.above + b.completed.even + b.completed.below + b.completed.none === played, t + ': breakdown counts every completed matchup');
});
var mean = ids.reduce(function (s, t) { return s + A.teams[t].overall.value; }, 0) / N;
ok(Math.abs(mean - 0.5) < 0.03, 'league-average overall SOS about .500 (' + mean.toFixed(3) + ')');
// updates as games finish
var beforePlayed = A.teams[save.userTeamId].played.matchups;
for (var d = 0; d < 6; d++) Sim.advanceDay(save);
var B2 = X.compute(save, Y);
ok(B2.teams[save.userTeamId].played.matchups > beforePlayed, 'played matchups grow as games finish');
// finish the regular season: remaining empty, a final-record season
while (save.schedule.seasons[Y].games.some(function (x) { return x.phase === 'regular' && x.status !== 'final' && x.status !== 'canceled'; }) && days < 900) { Sim.advanceDay(save); days++; }
var Fin = X.compute(save, Y);
ok(ids.every(function (t) { return Fin.teams[t].remaining.value === null && Fin.teams[t].remaining.matchups === 0 && near(Fin.teams[t].played.value, Fin.teams[t].overall.value); }), 'season over: no remaining games, played = overall');
var snap = JSON.stringify(Fin.teams);
for (var e = 0; e < 10; e++) Sim.advanceDay(save);         // playoffs don't change regular-season SOS
ok(JSON.stringify(X.compute(save, Y).teams) === snap, 'postseason games do not change regular-season SOS');
var ex = ids[0];
console.log('  Example (' + ex + ', final): played ' + X.fmt(Fin.teams[ex].played.value) + ' — ' + X.ordinal(Fin.teams[ex].played.rank) + ' hardest of ' + Fin.teams[ex].played.of + ' (' + X.tierLabel(Fin.teams[ex].played.tier) + ')');
console.log('  League overall SOS range: ' + X.fmt(Math.min.apply(null, ids.map(function (t) { return Fin.teams[t].overall.value; }))) + '–' + X.fmt(Math.max.apply(null, ids.map(function (t) { return Fin.teams[t].overall.value; }))));

console.log('\n' + checks + ' checks, ' + (fails ? fails + ' FAILED' : 'all passed'));
process.exitCode = fails ? 1 : 0;
