#!/usr/bin/env node
/* Guard production check (engine version 18; see P.v18, usage(), handleEdge() and
   callPlay() in game-engine.js). Plays N regular-season games at version 18 and at
   version 17 on the same snapshots (pinned to 18: later engine versions change who shoots),
   and checks:
   - point guards get their shots: starting PGs' points and field-goal attempts rise from
     version 17 and land close to starting shooting guards' (within 85% of their points);
   - they still run the offense: starting PGs keep the most assists of any position;
   - guards rebound a bit more (PG and SG rebounds up), while the bigs still lead;
   - the league stays put: points, assists, field-goal attempts, FG%, threes, turnovers and
     rebounds per team-game within small bands of version 17 and of NBA norms;
   - the handle matters: the same players' make rate on self-created looks (pull-ups,
     stepbacks, drives) goes up from version 17 for handlers rated 80+, and by more than for those under 60;
   - versions are gated: a game played at version 17 differs from the same game at 18,
     and replays identically at 17.
   node tools/validate-guards.js [games=400] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var GV = 18;   // the guard version: later engines change who shoots (version 19's roll man), so compare 18 with 17
var N = Number(process.argv[2]) || 400;
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function f(x, d) { return x.toFixed(d == null ? 1 : d); }

var save = D.createDynasty({ leagueName: 'Guard Check', gmName: 'Guard Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'guard-check' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var SELF = /pull-up|stepback|fadeaway|running jumper|driving/;

function play(g, v) { var st = E.create(save, g); st.v = v; E.run(st, 'end'); return st; }
function measure(v) {
  var T = { pts: 0, ast: 0, fga: 0, fg: 0, tpa: 0, tov: 0, reb: 0 }, pos = {}, handle = {};
  games.forEach(function (g) {
    var st = play(g, v), self = {};
    st.events.forEach(function (e) {
      if (e.t !== 'shot' || !SELF.test(e.st || '')) return;
      var s = self[e.p1] = self[e.p1] || [0, 0]; s[0]++; s[1] += e.r ? 1 : 0;
    });
    [0, 1].forEach(function (t) {
      st.teams[t].players.forEach(function (p, i) {
        var s = st.stats[t][i];
        T.pts += s.pts; T.ast += s.ast; T.fga += s.fga; T.fg += s.fg; T.tpa += s.tpa; T.tov += s.tov; T.reb += s.orb + s.drb;
        if (!p.starter) return;
        var a = pos[p.pos] = pos[p.pos] || { n: 0, pts: 0, fga: 0, ast: 0, reb: 0 };
        a.n++; a.pts += s.pts; a.fga += s.fga; a.ast += s.ast; a.reb += s.orb + s.drb;
        var sm = self[t + ':' + i], hp = handle[p.id] = handle[p.id] || { bh: p.a.ballHandling, n: 0, m: 0 };
        if (sm) { hp.n += sm[0]; hp.m += sm[1]; }
      });
    });
  });
  var G = games.length * 2, out = { league: {}, pos: {}, handle: handle };
  Object.keys(T).forEach(function (k) { out.league[k] = T[k] / G; });
  out.league.fgPct = T.fg / T.fga;
  Object.keys(pos).forEach(function (k) { var a = pos[k]; out.pos[k] = { pts: a.pts / a.n, fga: a.fga / a.n, ast: a.ast / a.n, reb: a.reb / a.n }; });
  return out;
}

console.log('Guard production: ' + N + ' games, engine v' + GV + ' vs v17');
var a = measure(17), b = measure(GV);
['PG', 'SG', 'SF', 'PF', 'C'].forEach(function (k) {
  var x = a.pos[k], y = b.pos[k];
  console.log('  ' + k + '  v17 ' + f(x.pts) + ' pts ' + f(x.fga) + ' fga ' + f(x.ast) + ' ast ' + f(x.reb) + ' reb   →   v' + GV + ' ' + f(y.pts) + ' pts ' + f(y.fga) + ' fga ' + f(y.ast) + ' ast ' + f(y.reb) + ' reb');
});
console.log('  league v17 ' + f(a.league.pts) + ' pts ' + f(a.league.ast) + ' ast ' + f(a.league.fga) + ' fga ' + f(a.league.fgPct, 3) + ' fg%   →   v' + GV + ' ' + f(b.league.pts) + ' pts ' + f(b.league.ast) + ' ast ' + f(b.league.fga) + ' fga ' + f(b.league.fgPct, 3) + ' fg%');

var PG = b.pos.PG, SG = b.pos.SG;
ok(PG.pts > a.pos.PG.pts + 1.5, 'starting PG points up from v17 (' + f(a.pos.PG.pts) + ' → ' + f(PG.pts) + ')');
ok(PG.fga > a.pos.PG.fga + 1, 'starting PG shots up from v17 (' + f(a.pos.PG.fga) + ' → ' + f(PG.fga) + ')');
ok(PG.pts >= 0.85 * SG.pts, 'starting PG points within 85% of starting SG (' + f(PG.pts) + ' vs ' + f(SG.pts) + ')');
ok(['SG', 'SF', 'PF', 'C'].every(function (k) { return PG.ast > b.pos[k].ast + 1.5; }), 'PGs still lead every position in assists (' + f(PG.ast) + ')');
ok(PG.reb > a.pos.PG.reb && SG.reb > a.pos.SG.reb, 'guards rebound more (PG ' + f(a.pos.PG.reb) + ' → ' + f(PG.reb) + ', SG ' + f(a.pos.SG.reb) + ' → ' + f(SG.reb) + ')');
ok(b.pos.C.reb > b.pos.PF.reb && b.pos.PF.reb > b.pos.SF.reb && b.pos.SF.reb > PG.reb, 'bigs still lead rebounding (C ' + f(b.pos.C.reb) + ', PF ' + f(b.pos.PF.reb) + ')');
ok(b.pos.C.pts > 9, 'centers keep a real scoring role (' + f(b.pos.C.pts) + ' pts)');

var L = b.league, L0 = a.league;
ok(Math.abs(L.pts - L0.pts) < 2.5 && L.pts > 105 && L.pts < 120, 'points per team-game steady (' + f(L0.pts) + ' → ' + f(L.pts) + ')');
ok(Math.abs(L.ast - L0.ast) < 1.2 && L.ast > 23.5 && L.ast < 29, 'assists per team-game steady (' + f(L0.ast) + ' → ' + f(L.ast) + ')');
ok(Math.abs(L.fga - L0.fga) < 1.5, 'field-goal attempts steady (' + f(L0.fga) + ' → ' + f(L.fga) + ')');
ok(Math.abs(L.fgPct - L0.fgPct) < 0.008, 'FG% steady (' + f(L0.fgPct, 3) + ' → ' + f(L.fgPct, 3) + ')');
ok(Math.abs(L.tpa - L0.tpa) < 1.5, 'threes attempted steady (' + f(L0.tpa) + ' → ' + f(L.tpa) + ')');
ok(Math.abs(L.tov - L0.tov) < 0.6, 'turnovers steady (' + f(L0.tov) + ' → ' + f(L.tov) + ')');
ok(Math.abs(L.reb - L0.reb) < 0.8, 'rebounds steady (' + f(L0.reb) + ' → ' + f(L.reb) + ')');

// same players at both versions: [Ball Handling, change in self-created make rate, attempts]
var rows = Object.keys(b.handle).filter(function (id) { return a.handle[id] && a.handle[id].n >= 10 && b.handle[id].n >= 10; }).map(function (id) {
  var x = a.handle[id], y = b.handle[id]; return [y.bh, y.m / y.n - x.m / x.n, Math.min(x.n, y.n)];
});
function groupDelta(test) {
  var n = 0, d = 0; rows.forEach(function (r) { if (test(r[0])) { n += r[2]; d += r[1] * r[2]; } }); return d / n;
}
var hi = groupDelta(function (bh) { return bh >= 80; }), lo = groupDelta(function (bh) { return bh < 60; });
ok(hi > 0.005 && hi > lo + 0.008, 'handlers 80+ gain on self-created looks (' + f(hi * 100) + ' pts of FG%), more than handlers under 60 (' + f(lo * 100) + ')');

var g0 = games[0], h = function (st) { return JSON.stringify(st.events) + JSON.stringify(st.stats); };
ok(h(play(g0, 17)) === h(play(g0, 17)), 'a version 17 game replays identically');
ok(h(play(g0, 17)) !== h(play(g0, GV)), 'version ' + GV + ' plays the same game differently (gated)');

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : checks + ' checks, all passed') + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
