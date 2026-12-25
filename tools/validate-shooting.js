#!/usr/bin/env node
/* Shooting calibration check (engine version 21; see P.v21 and makeChance() in game-engine.js).
   Plays N regular-season games of a seeded league at version 20 and version 21 (pinned to 21:
   later versions may change shooting again) and checks:
   - the league lands on NBA norms (2023-25: FG about 47%, 3P about 36% on 35–38 threes, about 21
     free throws at 78%, TS about 57.7): FG%, 3P%, threes attempted, free throws, TS and points per
     team-game inside NBA bands, averaged over the 6 seeded leagues at version 21 (one league's
     rosters swing FG% by almost a point: 46.0–46.9 over 8 seeds), and FG%, 3P% and TS down from
     version 20 while threes go up (main league, both versions);
   - help defense on a high-usage scorer inside: high-usage players' inside shooting (rim / close)
     drops more from version 20 than low-usage players' (a low-usage rim runner keeps his
     efficiency), while players with 28%+ usage still shoot 1+ TS point above the league (pooled over
     the 6 leagues at version 21: one league's group of 10–18 swings from +0.1 to +1.8, and even
     3 leagues pooled can land under the bar by chance);
   - stars still stand out: players rated 85+ shoot 1.5+ points of TS above the league and the
     scoring leader stays at 26+ PPG;
   - the rest holds: turnovers steady, blocks in the NBA range (4.3–5.6 a team);
   - versions are gated: a version 20 game replays identically, and the same game at 21 differs.
   node tools/validate-shooting.js [games=1230]   (~2.5 min) */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var SV = 21;   // the shooting version
var N = Number(process.argv[2]) || 1230;
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function f(x, d) { return x.toFixed(d == null ? 1 : d); }
function pct(x) { return f(100 * x); }

var save, games;
function league(seed) {
  save = D.createDynasty({ leagueName: 'Shooting Check', gmName: 'Shooting Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed }, F);
  games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
}
league('shooting-check');
var INSIDE = { rim: 1, close: 1 };

function play(g, v) { var st = E.create(save, g); st.v = v; E.run(st, 'end'); return st; }
function measure(v) {
  var L = { pts: 0, fga: 0, fg: 0, tp: 0, tpa: 0, ft: 0, fta: 0, tov: 0, blk: 0 }, P = {}, G = 0;
  games.forEach(function (g) {
    var st = play(g, v); G += 2;
    [0, 1].forEach(function (t) {
      var T = { fga: 0, fta: 0, tov: 0, sec: 0 };
      st.stats[t].forEach(function (s) {
        T.fga += s.fga; T.fta += s.fta; T.tov += s.tov; T.sec += s.sec;
        Object.keys(L).forEach(function (k) { L[k] += s[k] || 0; });
      });
      st.teams[t].players.forEach(function (p, i) {
        var s = st.stats[t][i]; if (!s.sec) return;
        var a = P[p.id] = P[p.id] || { pos: p.pos, ovr: p.ovr, g: 0, sec: 0, pts: 0, fga: 0, fta: 0, use: 0, team: 0, inM: 0, inA: 0 };
        a.g++; a.sec += s.sec; a.pts += s.pts; a.fga += s.fga; a.fta += s.fta;
        a.use += s.fga + 0.44 * s.fta + s.tov; a.team += (T.fga + 0.44 * T.fta + T.tov) * s.sec / (T.sec / 5);
      });
    });
    st.events.forEach(function (e) {   // inside shots (rim / close) by shooter
      if (e.t !== 'shot' || !INSIDE[e.z]) return;
      var k = String(e.p1).split(':'), p = st.teams[+k[0]].players[+k[1]], a = P[p.id];
      if (a) { a.inA++; if (e.r) a.inM++; }
    });
  });
  Object.keys(L).forEach(function (k) { L[k] /= G; });
  L.fgPct = L.fg / L.fga; L.tpPct = L.tp / L.tpa; L.ftPct = L.ft / L.fta; L.ts = L.pts / (2 * (L.fga + 0.44 * L.fta));
  var minG = N / 15 * 0.5;   // half of each team's games in the sample
  var rows = Object.keys(P).map(function (id) { var a = P[id]; a.id = id; a.usg = 100 * a.use / a.team; a.ppg = a.pts / a.g; a.mpg = a.sec / 60 / a.g; a.ts = a.pts / (2 * (a.fga + 0.44 * a.fta)); return a; })
    .filter(function (a) { return a.g >= minG && a.mpg >= 20; });
  return { L: L, rows: rows };
}
// pooled true shooting / inside FG% of a group
function ts(rows) { var p = 0, d = 0; rows.forEach(function (r) { p += r.pts; d += 2 * (r.fga + 0.44 * r.fta); }); return p / d; }
function inside(rows) { var m = 0, a = 0; rows.forEach(function (r) { m += r.inM; a += r.inA; }); return m / a; }
// the same players at both versions, grouped by their version 20 usage
function same(a, b, test) {
  var ids = {}; b.rows.forEach(function (r) { ids[r.id] = r; });
  var x = a.rows.filter(function (r) { return ids[r.id] && test(r); });
  return [x, x.map(function (r) { return ids[r.id]; })];
}

console.log('Shooting calibration: ' + N + ' games, engine v' + SV + ' vs v20');
var a = measure(20), b = measure(SV), L0 = a.L, L = b.L;
var line = function (v, X) { return '  v' + v + '  PTS ' + f(X.pts) + '  FG ' + pct(X.fgPct) + '%  3P ' + f(X.tp) + '/' + f(X.tpa) + ' ' + pct(X.tpPct) + '%  FT ' + f(X.ft) + '/' + f(X.fta) + ' ' + pct(X.ftPct) + '%  TS ' + pct(X.ts) + '  TOV ' + f(X.tov) + '  BLK ' + f(X.blk); };
console.log(line(20, L0)); console.log(line(SV, L));

// the same game counts in 5 more seeded leagues at version SV: the NBA bands use the mean of all 6
var extra = ['shooting-check-2', 'shooting-check-3', 'shooting-check-4', 'shooting-check-5', 'shooting-check-6'].map(function (sd) { league(sd); return measure(SV); });
league('shooting-check');   // back to the main league for the checks below
var all = [b].concat(extra), M = {};
['fgPct', 'tpPct', 'tpa', 'fta', 'ftPct', 'ts', 'pts'].forEach(function (k) { M[k] = all.reduce(function (x, m) { return x + m.L[k]; }, 0) / all.length; });
console.log('  v' + SV + ' over 6 leagues: PTS ' + f(M.pts) + '  FG ' + pct(M.fgPct) + '%  3P ' + f(M.tpa) + ' att ' + pct(M.tpPct) + '%  FT ' + f(M.fta) + ' at ' + pct(M.ftPct) + '%  TS ' + pct(M.ts) +
  '  (FG by league ' + all.map(function (m) { return pct(m.L.fgPct); }).join(', ') + ')');

ok(M.fgPct >= 0.46 && M.fgPct <= 0.48 && L.fgPct < L0.fgPct - 0.01, 'FG% down to the NBA range, 46–48% (main league ' + pct(L0.fgPct) + ' → ' + pct(L.fgPct) + '; 6 leagues ' + pct(M.fgPct) + ')');
ok(M.tpPct >= 0.35 && M.tpPct <= 0.372 && L.tpPct < L0.tpPct - 0.01, '3P% down to the NBA range, 35–37.2% (main league ' + pct(L0.tpPct) + ' → ' + pct(L.tpPct) + '; 6 leagues ' + pct(M.tpPct) + ')');
ok(M.tpa >= 34 && M.tpa <= 39.5 && L.tpa > L0.tpa + 2, 'more threes, 34–39.5 a team (main league ' + f(L0.tpa) + ' → ' + f(L.tpa) + '; 6 leagues ' + f(M.tpa) + ')');
ok(M.fta >= 19.5 && M.fta <= 23.5 && M.ftPct >= 0.75 && M.ftPct <= 0.8, 'free throws: 19.5–23.5 a team at 75–80% (6 leagues ' + f(M.fta) + ' at ' + pct(M.ftPct) + '%)');
ok(M.ts >= 0.565 && M.ts <= 0.585 && L.ts < L0.ts - 0.008, 'true shooting down to the NBA range, 56.5–58.5 (main league ' + pct(L0.ts) + ' → ' + pct(L.ts) + '; 6 leagues ' + pct(M.ts) + ')');
ok(M.pts >= 106 && M.pts <= 118, 'points per team-game 106–118 (main league ' + f(L0.pts) + ' → ' + f(L.pts) + '; 6 leagues ' + f(M.pts) + ')');

var hi = same(a, b, function (r) { return r.usg >= 25 && r.inA >= 100; }), lo = same(a, b, function (r) { return r.usg < 20 && r.inA >= 100; });
var dHi = inside(hi[0]) - inside(hi[1]), dLo = inside(lo[0]) - inside(lo[1]);
ok(hi[0].length >= 10 && lo[0].length >= 10 && dHi > dLo + 0.008, 'help defense: inside FG% drops more for 25%+ usage (' + pct(inside(hi[0])) + ' → ' + pct(inside(hi[1])) + ', ' + hi[0].length + ' players) than under 20% (' + pct(inside(lo[0])) + ' → ' + pct(inside(lo[1])) + ', ' + lo[0].length + ')');
// a group this small swings with one league's rosters: pooled over the 6 leagues (version SV only)
var use28 = [], leagueTs = [], per = [];
all.forEach(function (m) {
  var u = m.rows.filter(function (r) { return r.usg >= 28; });
  use28 = use28.concat(u); leagueTs.push(m.L.ts); per.push(pct(ts(u)) + ' vs ' + pct(m.L.ts));
});
var avgTs = leagueTs.reduce(function (x, y) { return x + y; }, 0) / leagueTs.length;
ok(use28.length >= 15 && ts(use28) >= avgTs + 0.01, 'players at 28%+ usage stay efficient: 1+ TS point above the league, over 6 leagues (' + pct(ts(use28)) + ' vs ' + pct(avgTs) + ', ' + use28.length + ' players; by league ' + per.join(', ') + ')');
var stars = b.rows.filter(function (r) { return r.ovr >= 85; });
ok(stars.length >= 5 && ts(stars) >= L.ts + 0.015, 'players rated 85+ still shoot 1.5+ TS points above the league (' + pct(ts(stars)) + ' vs ' + pct(L.ts) + ', ' + stars.length + ' players)');
var lead = b.rows.reduce(function (m, r) { return Math.max(m, r.ppg); }, 0);
ok(lead >= 26, 'the scoring leader stays at 26+ PPG (' + f(lead) + ')');

ok(Math.abs(L.tov - L0.tov) < 0.6, 'turnovers steady (' + f(L0.tov) + ' → ' + f(L.tov) + ')');
ok(L.blk >= 4.3 && L.blk <= 5.6, 'blocks in the NBA range, 4.3–5.6 a team (' + f(L0.blk) + ' → ' + f(L.blk) + ')');

var g0 = games[0], h = function (s) { return JSON.stringify(s.events) + JSON.stringify(s.stats); };
ok(h(play(g0, 20)) === h(play(g0, 20)), 'a version 20 game replays identically');
ok(h(play(g0, 20)) !== h(play(g0, SV)), 'version ' + SV + ' plays the same game differently (gated)');

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : checks + ' checks, all passed') + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
