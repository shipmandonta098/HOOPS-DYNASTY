#!/usr/bin/env node
/* Center production check (engine version 19; see P.v19, rollMan(), lobFactor() and
   positionFit() in game-engine.js). Plays N regular-season games at version 19 and at
   version 18 on the same snapshots, and checks:
   - centers get their shots: starting centers' points and field-goal attempts rise from
     version 18, mostly at the rim, without losing efficiency (TS% within a point);
   - the roll man: more of the centers' makes are assisted, and the pick-and-roll handlers
     (PGs) pick up assists;
   - lobs go to the bigs: alley-oops by starting centers and power forwards at least double;
   - the rest keep a real role: starting PGs stay at 13+ points and within 90% of SGs' shots
     plus their v18 assist lead; wings stay at 13+ points;
   - centers still lead rebounding and the league stays put (points, assists, FGA, FG%,
     threes, turnovers, rebounds per team-game near version 18, assists at most 29);
   - versions are gated: a version 18 game replays identically and plays differently at 19.
   node tools/validate-centers.js [games=400] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var CV = 19;   // the center version
var N = Number(process.argv[2]) || 400;
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function f(x, d) { return x.toFixed(d == null ? 1 : d); }

var save = D.createDynasty({ leagueName: 'Center Check', gmName: 'Center Check', inauguralYear: '2026', franchiseId: 'fr-001' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);

function play(g, v) { var st = E.create(save, g); st.v = v; E.run(st, 'end'); return st; }
function measure(v) {
  var T = { pts: 0, ast: 0, fga: 0, fg: 0, tpa: 0, tov: 0, reb: 0 }, pos = {};
  games.forEach(function (g) {
    var st = play(g, v), who = {};
    [0, 1].forEach(function (t) {
      st.teams[t].players.forEach(function (p, i) {
        var s = st.stats[t][i];
        T.pts += s.pts; T.ast += s.ast; T.fga += s.fga; T.fg += s.fg; T.tpa += s.tpa; T.tov += s.tov; T.reb += s.orb + s.drb;
        if (!p.starter) return;
        who[t + ':' + i] = p.pos;
        var a = pos[p.pos] = pos[p.pos] || { n: 0, pts: 0, fga: 0, fta: 0, ast: 0, reb: 0, rim: 0, lob: 0, mk: 0, astd: 0 };
        a.n++; a.pts += s.pts; a.fga += s.fga; a.fta += s.fta; a.ast += s.ast; a.reb += s.orb + s.drb;
      });
    });
    st.events.forEach(function (e) {
      var k = e.t === 'shot' && who[e.p1]; if (!k) return;
      var a = pos[k];
      if (e.z === 'rim') a.rim++;
      if (/alley-oop/.test(e.st || '')) a.lob++;
      if (e.r) { a.mk++; if (e.p2 != null) a.astd++; }
    });
  });
  var G = games.length * 2, out = { league: {}, pos: {} };
  Object.keys(T).forEach(function (k) { out.league[k] = T[k] / G; });
  out.league.fgPct = T.fg / T.fga;
  Object.keys(pos).forEach(function (k) {
    var a = pos[k];
    out.pos[k] = { pts: a.pts / a.n, fga: a.fga / a.n, ast: a.ast / a.n, reb: a.reb / a.n, rim: a.rim / a.n, lob: a.lob / a.n,
      ts: a.pts / (2 * (a.fga + 0.44 * a.fta)), astd: a.astd / a.mk };
  });
  return out;
}

console.log('Center production: ' + N + ' games, engine v' + CV + ' vs v18');
var a = measure(18), b = measure(CV);
['PG', 'SG', 'SF', 'PF', 'C'].forEach(function (k) {
  var x = a.pos[k], y = b.pos[k];
  console.log('  ' + k + '  v18 ' + f(x.pts) + ' pts ' + f(x.fga) + ' fga ' + f(x.rim) + ' rim ' + f(x.lob, 2) + ' lob ' + f(x.ast) + ' ast ' + f(x.ts, 3) + ' ts   →   v' + CV + ' ' +
    f(y.pts) + ' pts ' + f(y.fga) + ' fga ' + f(y.rim) + ' rim ' + f(y.lob, 2) + ' lob ' + f(y.ast) + ' ast ' + f(y.ts, 3) + ' ts');
});
console.log('  league v18 ' + f(a.league.pts) + ' pts ' + f(a.league.ast) + ' ast ' + f(a.league.fga) + ' fga ' + f(a.league.fgPct, 3) + ' fg%   →   v' + CV + ' ' + f(b.league.pts) + ' pts ' + f(b.league.ast) + ' ast ' + f(b.league.fga) + ' fga ' + f(b.league.fgPct, 3) + ' fg%');

var C = b.pos.C, C0 = a.pos.C;
ok(C.pts > C0.pts + 1.5, 'starting C points up from v18 (' + f(C0.pts) + ' → ' + f(C.pts) + ')');
ok(C.fga > C0.fga + 0.8, 'starting C shots up from v18 (' + f(C0.fga) + ' → ' + f(C.fga) + ')');
ok(C.rim - C0.rim > 0.6 * (C.fga - C0.fga), 'most of the new C shots come at the rim (' + f(C0.rim) + ' → ' + f(C.rim) + ' rim attempts)');
ok(C.ts > C0.ts - 0.01, 'starting C efficiency held (TS% ' + f(C0.ts, 3) + ' → ' + f(C.ts, 3) + ')');
ok(C.astd > C0.astd + 0.04, 'more of the centers\' makes are assisted (' + f(C0.astd * 100) + '% → ' + f(C.astd * 100) + '%)');
ok(b.pos.PG.ast > a.pos.PG.ast, 'PGs pick up assists from the roll man (' + f(a.pos.PG.ast) + ' → ' + f(b.pos.PG.ast) + ')');
var lob0 = C0.lob + a.pos.PF.lob, lob1 = C.lob + b.pos.PF.lob;
ok(lob1 >= 2 * lob0, 'alley-oops by starting bigs at least double (' + f(lob0, 2) + ' → ' + f(lob1, 2) + ' per game)');
ok(b.pos.PG.pts >= 13 && b.pos.PG.fga >= 0.9 * b.pos.SG.fga, 'starting PGs keep their role (' + f(b.pos.PG.pts) + ' pts, ' + f(b.pos.PG.fga) + ' fga vs SG ' + f(b.pos.SG.fga) + ')');
ok(b.pos.SG.pts >= 13 && b.pos.SF.pts >= 13, 'wings keep their role (SG ' + f(b.pos.SG.pts) + ', SF ' + f(b.pos.SF.pts) + ')');
ok(['SG', 'SF', 'PF', 'C'].every(function (k) { return b.pos.PG.ast > b.pos[k].ast + 1.5; }), 'PGs still lead every position in assists (' + f(b.pos.PG.ast) + ')');
ok(C.reb > b.pos.PF.reb && b.pos.PF.reb > b.pos.SF.reb, 'centers still lead rebounding (' + f(C.reb) + ')');

var L = b.league, L0 = a.league;
ok(Math.abs(L.pts - L0.pts) < 2.5 && L.pts > 105 && L.pts < 120, 'points per team-game steady (' + f(L0.pts) + ' → ' + f(L.pts) + ')');
ok(Math.abs(L.ast - L0.ast) < 1.5 && L.ast > 23.5 && L.ast <= 29, 'assists per team-game steady (' + f(L0.ast) + ' → ' + f(L.ast) + ')');
ok(Math.abs(L.fga - L0.fga) < 1.5, 'field-goal attempts steady (' + f(L0.fga) + ' → ' + f(L.fga) + ')');
ok(Math.abs(L.fgPct - L0.fgPct) < 0.008, 'FG% steady (' + f(L0.fgPct, 3) + ' → ' + f(L.fgPct, 3) + ')');
ok(Math.abs(L.tpa - L0.tpa) < 1.5, 'threes attempted steady (' + f(L0.tpa) + ' → ' + f(L.tpa) + ')');
ok(Math.abs(L.tov - L0.tov) < 0.6, 'turnovers steady (' + f(L0.tov) + ' → ' + f(L.tov) + ')');
ok(Math.abs(L.reb - L0.reb) < 0.8, 'rebounds steady (' + f(L0.reb) + ' → ' + f(L.reb) + ')');

var g0 = games[0], h = function (st) { return JSON.stringify(st.events) + JSON.stringify(st.stats); };
ok(h(play(g0, 18)) === h(play(g0, 18)), 'a version 18 game replays identically');
ok(h(play(g0, 18)) !== h(play(g0, CV)), 'version ' + CV + ' plays the same game differently (gated)');

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : checks + ' checks, all passed') + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
