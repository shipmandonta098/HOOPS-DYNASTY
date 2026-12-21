#!/usr/bin/env node
/* Pace check (engine version 22; see P.v22 and possession() in game-engine.js). Plays N
   regular-season games of a seeded league at version 21 and version 22 (pinned to 22) and checks:
   - more possessions (FGA + 0.44 FTA − ORB + TOV per team-game): up 1.5–4% from version 21, to
     100–103.5 (NBA 2023-25 about 101.5 by the same formula);
   - the scoring gap closes: points per team-game up 1.5+ to 112.5–116.5 (NBA ~114), field-goal
     attempts 88–91.5, free-throw attempts 20–23.5, turnovers 12.8–14.5;
   - shooting unchanged: FG%, 3P% and TS within 0.6 points of version 21, the three-point share of
     attempts within 1 point;
   - minutes unchanged: every team plays 5 × the game length (overtime included) at both versions;
   - versions are gated: a version 21 game replays identically, and the same game at 22 differs.
   node tools/validate-pace.js [games=1230] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var PV = 22;   // the pace version
var N = Number(process.argv[2]) || 1230;
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function f(x, d) { return x.toFixed(d == null ? 1 : d); }
function pct(x) { return f(100 * x); }

var save = D.createDynasty({ leagueName: 'Pace Check', gmName: 'Pace Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'pace-check' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);

function play(g, v) { var st = E.create(save, g); st.v = v; E.run(st, 'end'); return st; }
function measure(v) {
  var L = { pts: 0, fga: 0, fg: 0, tp: 0, tpa: 0, fta: 0, orb: 0, tov: 0 }, G = 0, minOk = 0;
  games.forEach(function (g) {
    var st = play(g, v); G += 2;
    var R2 = st.rules, length = R2.periods * R2.periodSec + Math.max(0, st.period - R2.periods) * (R2.otSec || 300);
    [0, 1].forEach(function (t) {
      var sec = 0;
      st.stats[t].forEach(function (s) { sec += s.sec; Object.keys(L).forEach(function (k) { L[k] += s[k] || 0; }); });
      if (Math.abs(sec - 5 * length) < 5) minOk++;
    });
  });
  Object.keys(L).forEach(function (k) { L[k] /= G; });
  L.poss = L.fga + 0.44 * L.fta - L.orb + L.tov;
  L.fgPct = L.fg / L.fga; L.tpPct = L.tp / L.tpa; L.ts = L.pts / (2 * (L.fga + 0.44 * L.fta)); L.share = L.tpa / L.fga;
  L.minOk = minOk; L.teams = G;
  return L;
}

console.log('Pace: ' + N + ' games, engine v' + PV + ' vs v21');
var A = measure(21), B = measure(PV);
var line = function (v, X) { return '  v' + v + '  poss ' + f(X.poss) + '  PTS ' + f(X.pts) + '  FGA ' + f(X.fga) + '  FTA ' + f(X.fta) + '  TOV ' + f(X.tov) + '  ORB ' + f(X.orb) + '  FG ' + pct(X.fgPct) + '%  3P ' + pct(X.tpPct) + '%  TS ' + pct(X.ts); };
console.log(line(21, A)); console.log(line(PV, B));
var up = B.poss / A.poss - 1;
ok(up >= 0.015 && up <= 0.04 && B.poss >= 100 && B.poss <= 103.5, 'possessions up 1.5–4% to 100–103.5 (' + f(A.poss) + ' → ' + f(B.poss) + ', +' + pct(up) + '%)');
ok(B.pts >= A.pts + 1.5 && B.pts >= 112.5 && B.pts <= 116.5, 'points per team-game up to 112.5–116.5 (' + f(A.pts) + ' → ' + f(B.pts) + ')');
ok(B.fga >= 88 && B.fga <= 91.5, 'field-goal attempts 88–91.5 (' + f(A.fga) + ' → ' + f(B.fga) + ')');
ok(B.fta >= 20 && B.fta <= 23.5, 'free-throw attempts 20–23.5 (' + f(A.fta) + ' → ' + f(B.fta) + ')');
ok(B.tov >= 12.8 && B.tov <= 14.5, 'turnovers 12.8–14.5 (' + f(A.tov) + ' → ' + f(B.tov) + ')');
ok(Math.abs(B.fgPct - A.fgPct) < 0.006 && Math.abs(B.tpPct - A.tpPct) < 0.006 && Math.abs(B.ts - A.ts) < 0.006, 'shooting unchanged: FG% ' + pct(A.fgPct) + ' → ' + pct(B.fgPct) + ', 3P% ' + pct(A.tpPct) + ' → ' + pct(B.tpPct) + ', TS ' + pct(A.ts) + ' → ' + pct(B.ts));
ok(Math.abs(B.share - A.share) < 0.01, 'three-point share of attempts unchanged (' + pct(A.share) + '% → ' + pct(B.share) + '%)');
ok(A.minOk === A.teams && B.minOk === B.teams, 'every team plays 5 × the game length at both versions (' + A.minOk + '/' + A.teams + ', ' + B.minOk + '/' + B.teams + ')');

var g0 = games[0], h = function (s) { return JSON.stringify(s.events) + JSON.stringify(s.stats); };
ok(h(play(g0, 21)) === h(play(g0, 21)), 'a version 21 game replays identically');
ok(h(play(g0, 21)) !== h(play(g0, PV)), 'version ' + PV + ' plays the same game differently (gated)');

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : checks + ' checks, all passed') + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
