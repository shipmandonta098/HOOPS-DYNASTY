#!/usr/bin/env node
/* Star usage check (engine version 20; see P.v20 and usage() in game-engine.js). Plays N
   regular-season games of a seeded league at version 19 and version 20 (pinned to 20: later
   versions may change who shoots) and checks, for players with 20+ MPG and enough games:
   - stars take over: the league's top usage and the top-10 average rise from version 19, more
     players reach 30% (this first-season league has few 90+ players: 3–8; developed leagues about
     10, like the NBA), the scoring leader moves up toward 30 PPG, and players rated 85+ use more
     possessions while role players (under 70) use fewer;
   - nothing else moves: points, field-goal attempts, FG%, threes, free throws, assists, turnovers
     and rebounds per team-game stay within small bands of version 19 and of NBA norms, and every
     position's average usage stays within 2 points of version 19;
   - star efficiency holds: players rated 85+ keep their true shooting (within 1.5 points);
   - versions are gated: a game played at version 19 differs from the same game at 20, and
     replays identically at 19.
   node tools/validate-usage.js [games=1230] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var UV = 20;   // the usage version
var N = Number(process.argv[2]) || 1230;
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function f(x, d) { return x.toFixed(d == null ? 1 : d); }

var save = D.createDynasty({ leagueName: 'Usage Check', gmName: 'Usage Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'usage-check' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);

function play(g, v) { var st = E.create(save, g); st.v = v; E.run(st, 'end'); return st; }
function measure(v) {
  var L = { pts: 0, fga: 0, fg: 0, tpa: 0, fta: 0, ast: 0, tov: 0, reb: 0 }, P = {}, G = 0;
  games.forEach(function (g) {
    var st = play(g, v); G += 2;
    [0, 1].forEach(function (t) {
      var T = { fga: 0, fta: 0, tov: 0, sec: 0 };
      st.stats[t].forEach(function (s) {
        T.fga += s.fga; T.fta += s.fta; T.tov += s.tov; T.sec += s.sec;
        L.pts += s.pts; L.fga += s.fga; L.fg += s.fg; L.tpa += s.tpa; L.fta += s.fta; L.ast += s.ast; L.tov += s.tov; L.reb += s.orb + s.drb;
      });
      st.teams[t].players.forEach(function (p, i) {
        var s = st.stats[t][i]; if (!s.sec) return;
        var a = P[p.id] = P[p.id] || { pos: p.pos, ovr: p.ovr, g: 0, sec: 0, pts: 0, fga: 0, fta: 0, use: 0, team: 0 };
        a.g++; a.sec += s.sec; a.pts += s.pts; a.fga += s.fga; a.fta += s.fta;
        a.use += s.fga + 0.44 * s.fta + s.tov; a.team += (T.fga + 0.44 * T.fta + T.tov) * s.sec / (T.sec / 5);
      });
    });
  });
  Object.keys(L).forEach(function (k) { L[k] /= G; });
  L.fgPct = L.fg / L.fga;
  var minG = N / 15 * 0.5;   // half of each team's games in the sample
  var rows = Object.keys(P).map(function (id) { var a = P[id]; a.id = id; a.usg = 100 * a.use / a.team; a.ppg = a.pts / a.g; a.mpg = a.sec / 60 / a.g; a.ts = a.pts / (2 * (a.fga + 0.44 * a.fta)); return a; })
    .filter(function (a) { return a.g >= minG && a.mpg >= 20; });
  return { L: L, rows: rows };
}
function avg(rows, k) { return rows.reduce(function (s, r) { return s + r[k]; }, 0) / rows.length; }
function desc(rows, k) { return rows.map(function (r) { return r[k]; }).sort(function (a, b) { return b - a; }); }
// the same players at both versions
function same(a, b, test) {
  var ids = {}; b.rows.forEach(function (r) { ids[r.id] = r; });
  var x = a.rows.filter(function (r) { return ids[r.id] && test(r); }), y = x.map(function (r) { return ids[r.id]; });
  return [x, y];
}

console.log('Star usage: ' + N + ' games, engine v' + UV + ' vs v19');
var a = measure(19), b = measure(UV);
var ua = desc(a.rows, 'usg'), ub = desc(b.rows, 'usg'), pa = desc(a.rows, 'ppg'), pb = desc(b.rows, 'ppg');
console.log('  usage top 10  v19 ' + ua.slice(0, 10).map(function (x) { return f(x); }).join(' '));
console.log('                v' + UV + ' ' + ub.slice(0, 10).map(function (x) { return f(x); }).join(' '));
console.log('  PPG top 5     v19 ' + pa.slice(0, 5).map(function (x) { return f(x); }).join(' ') + '   v' + UV + ' ' + pb.slice(0, 5).map(function (x) { return f(x); }).join(' '));
var top10 = function (u) { return u.slice(0, 10).reduce(function (s, x) { return s + x; }, 0) / 10; };
var n30 = function (u) { return u.filter(function (x) { return x >= 30; }).length; };
ok(ub[0] > ua[0] + 1.5 && ub[0] >= 32 && ub[0] <= 42, 'top usage rises to a star level (' + f(ua[0]) + '% → ' + f(ub[0]) + '%)');
ok(top10(ub) > top10(ua) + 2, 'top-10 usage up (' + f(top10(ua)) + '% → ' + f(top10(ub)) + '%)');
ok(n30(ub) >= 3 && n30(ub) <= 14 && n30(ub) >= n30(ua) + 2, 'players at 30%+ usage: ' + n30(ua) + ' → ' + n30(ub) + ' (first-season league; developed leagues ~10, NBA ~10)');
ok(pb[0] >= pa[0] + 1.5 && pb[0] >= 26 && pb[0] <= 37, 'scoring leader up toward 30 PPG (' + f(pa[0]) + ' → ' + f(pb[0]) + ')');

var st = same(a, b, function (r) { return r.ovr >= 85; }), rp = same(a, b, function (r) { return r.ovr < 70; });
ok(avg(st[1], 'usg') > avg(st[0], 'usg') + 0.8, 'players rated 85+ use more possessions (' + f(avg(st[0], 'usg')) + '% → ' + f(avg(st[1], 'usg')) + '%, ' + st[0].length + ' players)');
ok(avg(rp[1], 'usg') < avg(rp[0], 'usg') && avg(rp[1], 'usg') > avg(rp[0], 'usg') - 2, 'role players under 70 give up a little (' + f(avg(rp[0], 'usg')) + '% → ' + f(avg(rp[1], 'usg')) + '%)');
ok(Math.abs(avg(st[1], 'ts') - avg(st[0], 'ts')) < 0.015, 'stars keep their efficiency (TS ' + f(100 * avg(st[0], 'ts')) + ' → ' + f(100 * avg(st[1], 'ts')) + ')');
var posOk = true, posTxt = [];
['PG', 'SG', 'SF', 'PF', 'C'].forEach(function (k) {
  var x = avg(a.rows.filter(function (r) { return r.pos === k; }), 'usg'), y = avg(b.rows.filter(function (r) { return r.pos === k; }), 'usg');
  posTxt.push(k + ' ' + f(x) + '→' + f(y)); if (Math.abs(y - x) > 2) posOk = false;
});
ok(posOk, 'every position keeps its share (' + posTxt.join(', ') + ')');

var L = b.L, L0 = a.L;
ok(Math.abs(L.pts - L0.pts) < 2 && L.pts > 105 && L.pts < 120, 'points per team-game steady (' + f(L0.pts) + ' → ' + f(L.pts) + ')');
ok(Math.abs(L.fga - L0.fga) < 1.2, 'field-goal attempts steady (' + f(L0.fga) + ' → ' + f(L.fga) + ')');
ok(Math.abs(L.fgPct - L0.fgPct) < 0.008, 'FG% steady (' + f(L0.fgPct, 3) + ' → ' + f(L.fgPct, 3) + ')');
ok(Math.abs(L.tpa - L0.tpa) < 1.5, 'threes attempted steady (' + f(L0.tpa) + ' → ' + f(L.tpa) + ')');
ok(Math.abs(L.fta - L0.fta) < 1.2, 'free throws attempted steady (' + f(L0.fta) + ' → ' + f(L.fta) + ')');
ok(Math.abs(L.ast - L0.ast) < 1 && L.ast > 23.5 && L.ast < 29, 'assists per team-game steady (' + f(L0.ast) + ' → ' + f(L.ast) + ')');
ok(Math.abs(L.tov - L0.tov) < 0.6, 'turnovers steady (' + f(L0.tov) + ' → ' + f(L.tov) + ')');
ok(Math.abs(L.reb - L0.reb) < 0.8, 'rebounds steady (' + f(L0.reb) + ' → ' + f(L.reb) + ')');

var g0 = games[0], h = function (s) { return JSON.stringify(s.events) + JSON.stringify(s.stats); };
ok(h(play(g0, 19)) === h(play(g0, 19)), 'a version 19 game replays identically');
ok(h(play(g0, 19)) !== h(play(g0, UV)), 'version ' + UV + ' plays the same game differently (gated)');

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : checks + ' checks, all passed') + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
