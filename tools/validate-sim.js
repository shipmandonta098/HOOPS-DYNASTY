#!/usr/bin/env node
/* Dev tool: simulate many games with the one engine and report league
   averages (balancing), stat-consistency checks and determinism.
     node tools/validate-sim.js [games=300] */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');

var N = Number(process.argv[2]) || 300;
var save = D.createDynasty({ leagueName: 'Sim League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);

var sum = {}, n = 0, ot = 0, homeW = 0, problems = [], margins = [], ms = 0;
function add(k, v) { sum[k] = (sum[k] || 0) + v; }
games.forEach(function (g) {
  var t0 = Date.now();
  var st = E.create(save, g);
  E.run(st, 'end');
  ms += Date.now() - t0;
  var b = E.box(st);
  if (st.period > 4) ot++;
  if (st.score[1] > st.score[0]) homeW++;
  margins.push(Math.abs(st.score[0] - st.score[1]));
  b.forEach(function (side, t) {
    var T = side.totals; n++;
    ['pts', 'fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'reb', 'ast', 'stl', 'blk', 'tov', 'pf', 'paint', 'fastBreak', 'second', 'bench'].forEach(function (k) { add(k, T[k]); });
    add('poss', new Set(st.events.filter(function (e) { return e.tm === t && (e.t === 'shot' || e.t === 'tov' || e.t === 'ft'); }).map(function (e) { return e.pos; })).size);
    // consistency
    if (T.pts !== st.score[t]) problems.push(g.id + ' points ' + T.pts + ' vs ' + st.score[t]);
    if (T.pts !== T.fg * 2 + T.tp + T.ft) problems.push(g.id + ' pts formula');
    var per = side.periods.reduce(function (a, v) { return a + v; }, 0);
    if (per !== st.score[t]) problems.push(g.id + ' periods sum');
    var reg = st.rules.periods * st.rules.periodSec + Math.max(0, st.period - 4) * st.rules.otSec;
    if (Math.abs(T.sec - reg * 5) > 10) problems.push(g.id + ' minutes ' + (T.sec / 60).toFixed(1) + ' vs ' + reg * 5 / 60);
    side.lines.forEach(function (l) { if (l.fg > l.fga || l.tp > l.fg || l.tpa > l.fga || l.ft > l.fta || l.pf > st.rules.foulLimit) problems.push(g.id + ' line ' + l.playerId); });
    var astFromEvents = st.events.filter(function (e) { return e.t === 'shot' && e.r && e.p2 && e.tm === t; }).length;
    if (astFromEvents !== T.ast) problems.push(g.id + ' assists');
    if (T.ast > T.fg) problems.push(g.id + ' more assists than made field goals');
    var pm = side.lines.reduce(function (a, l) { return a + l.pm; }, 0);
    if (pm !== (st.score[t] - st.score[1 - t]) * 5) problems.push(g.id + ' plus/minus ' + pm);
  });
  // every steal is the other side of a turnover: the event right before it is the opponent's turnover
  st.events.forEach(function (e, i) {
    if (e.t !== 'steal') return;
    var pv = st.events[i - 1];
    if (!pv || pv.t !== 'tov' || pv.tm !== 1 - e.tm) problems.push(g.id + ' steal without an opposing turnover');
  });
  b.forEach(function (side, t) { if (side.totals.stl > b[1 - t].totals.tov) problems.push(g.id + ' more steals than opposing turnovers'); });
  // clock never negative, events ordered
  var last = null;
  st.events.forEach(function (e) {
    if (e.c < 0 || e.sc < 0) problems.push(g.id + ' negative clock');
    if (last && e.p === last.p && e.c > last.c) problems.push(g.id + ' clock went up at ' + e.s);
    last = e;
  });
  // fouled-out players never re-enter
  var out = {};
  st.events.forEach(function (e) { if (e.t === 'foulOut') out[e.p1] = true; if (e.t === 'sub' && out[e.p1]) problems.push(g.id + ' fouled-out player re-entered'); });
});

// determinism + resumability: instant vs. stepwise with JSON round-trips
var g0 = games[0];
var a = E.create(save, g0); E.run(a, 'end');
var b = E.create(save, g0);
while (!b.done) { E.step(b); b = JSON.parse(JSON.stringify(b)); }
var same = JSON.stringify(a.events) === JSON.stringify(b.events);

function avg(k) { return (sum[k] / n).toFixed(1); }
console.log('Games: ' + games.length + '  (' + (ms / games.length).toFixed(1) + ' ms/game)');
console.log('PTS ' + avg('pts') + '  poss~' + avg('poss') + '  FG ' + avg('fg') + '/' + avg('fga') + ' (' + (sum.fg / sum.fga * 100).toFixed(1) + '%)' +
  '  3P ' + avg('tp') + '/' + avg('tpa') + ' (' + (sum.tp / sum.tpa * 100).toFixed(1) + '%)  FT ' + avg('ft') + '/' + avg('fta') + ' (' + (sum.ft / sum.fta * 100).toFixed(1) + '%)');
console.log('REB ' + avg('reb') + ' (ORB ' + avg('orb') + ')  AST ' + avg('ast') + '  STL ' + avg('stl') + '  BLK ' + avg('blk') + '  TOV ' + avg('tov') + '  PF ' + avg('pf'));
console.log('Paint ' + avg('paint') + '  Fast break ' + avg('fastBreak') + '  2nd chance ' + avg('second') + '  Bench ' + avg('bench'));
console.log('OT ' + (ot / games.length * 100).toFixed(1) + '%  Home win ' + (homeW / games.length * 100).toFixed(1) + '%  Avg margin ' + (margins.reduce(function (x, y) { return x + y; }, 0) / margins.length).toFixed(1));
console.log('Deterministic & resumable: ' + (same ? 'yes' : 'NO'));
console.log(problems.length ? 'PROBLEMS (' + problems.length + '):\n  ' + problems.slice(0, 25).join('\n  ') : 'Consistency: all checks passed');
process.exitCode = problems.length || !same ? 1 : 0;
