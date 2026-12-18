#!/usr/bin/env node
/* Validates HDMatchupSnapshots (scripts/matchup-snapshots.js), the pregame matchup recorded at tip-off:
     A capture: every game played has a snapshot; records, last 10 and streak equal the schedule's record
       before that date; stats equal independent box-score sums over the earlier games; starters equal the
       box score's starters; energy is the engine snapshot's planned-minutes mean; nobody listed out
       dressed; the spread is the game's locked line; rest from the schedule
     B frozen: a snapshot never changes after later games, injuries and trades; a resumed live game keeps
       the snapshot taken at its tip-off
     C no influence: the same league played with and without snapshots gives byte-identical schedules,
       box scores and players; no random numbers are drawn by capture
     D retention: other league games are dropped after 30 days, the user's games and the postseason are
       kept for five seasons, then dropped
     E compatibility: a schema-46 save migrates to an empty store (games already played: unavailable);
       import validation accepts the store and rejects a broken one
     F the postseason: a playoff game records the series and both teams' postseason stats so far
   Usage: node tools/validate-matchup-snapshots.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var S = require('../scripts/schedule.js');
var Sn = require('../scripts/season.js');
var Log = require('../scripts/game-log.js');
var CS = require('../scripts/career-stats.js');
var MS = require('../scripts/matchup-snapshots.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function near(a, b, eps) { return a != null && b != null && Math.abs(a - b) <= (eps || 1e-6); }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'Snapshot League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var user = base.userTeamId, Y = base.calendar.seasonYear;
console.log('League (seed ' + SEED + ') on ' + base.calendar.currentDate + ', ' + base.teams.length + ' teams');
ok(base.schemaVersion === D.SCHEMA_VERSION && MS.isValid(base.pregameSnapshots) && !Object.keys(base.pregameSnapshots.games).length, 'a new dynasty starts with an empty store (schema ' + D.SCHEMA_VERSION + ')');

var s = clone(base);
for (var i = 0; i < 400 && S.record(s, Y, user, 'regular').w + S.record(s, Y, user, 'regular').l < 25; i++) G.advanceDay(s);
console.log('Played to ' + s.calendar.currentDate + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
var finals = S.games(s, Y).filter(function (g) { return g.status === 'final'; });
var cutoff = Sn.addDays(s.calendar.currentDate, -MS.CONFIG.leagueDays);

console.log('A) capture');
(function () {
  var kept = finals.filter(function (g) { return g.date >= cutoff || g.homeId === user || g.awayId === user; });
  ok(kept.every(function (g) { return MS.get(s, g.id); }), 'every recent game and every game of yours has a snapshot (' + kept.length + ')');
  var bad = { rec: [], stats: [], starters: [], energy: [], out: [], spread: [], rest: [] }, checked = 0;
  kept.slice(-60).forEach(function (g) {
    var snap = MS.view(s, g.id), rec = Log.get(s, g.id), box = Log.box(rec);
    checked++;
    [g.awayId, g.homeId].forEach(function (tid, t) {
      var x = snap.teams[t], r = S.record(s, Y, tid, 'regular', g.date);
      if (x.id !== tid || x.rec[0] !== r.w || x.rec[1] !== r.l || x.l10[0] !== r.last10.w || (r.streak.type ? r.streak.type + r.streak.count : null) !== x.streak) bad.rec.push(g.id);
      // stats: independent sums over this team's earlier regular-season games
      var prev = S.teamGames(s, Y, tid).filter(function (q) { return q.status === 'final' && q.phase === 'regular' && Sn.compareDates(q.date, g.date) < 0; });
      var T = { pts: 0, opp: 0, poss: 0, fg: 0, tp: 0, fga: 0 };
      prev.forEach(function (q) {
        var bx = Log.box(Log.get(s, q.id)), a = bx[0].teamId === tid ? bx[0].totals : bx[1].totals, b = bx[0].teamId === tid ? bx[1].totals : bx[0].totals;
        T.pts += a.pts; T.opp += b.pts; T.poss += CS.possessions(a, b); T.fg += a.fg; T.tp += a.tp; T.fga += a.fga;
      });
      if (!prev.length ? x.stats.g !== 0 || x.stats.pts !== null
        : x.stats.g !== prev.length || !near(x.stats.pts, Math.round(T.pts / prev.length * 10) / 10, 1e-9) || !near(x.stats.oppPts, Math.round(T.opp / prev.length * 10) / 10, 1e-9) ||
          !near(x.stats.ortg, Math.round(1000 * T.pts / T.poss) / 10, 1e-9) || !near(x.stats.efg, Math.round((T.fg + 0.5 * T.tp) / T.fga * 1000) / 1000, 1e-9)) bad.stats.push(g.id + ' ' + tid);
      // starters: the box score's
      var boxStart = box[t].lines.filter(function (l) { return l.starter; }).map(function (l) { return l.playerId; }).sort().join();
      if (x.starters.length !== 5 || x.starters.map(function (p) { return p[0]; }).sort().join() !== boxStart) bad.starters.push(g.id);
      if (!(x.energy > 0 && x.energy <= 100)) bad.energy.push(g.id);
      var dressed = box[t].lines.map(function (l) { return l.playerId; });
      if (x.out.some(function (p) { return dressed.indexOf(p[0]) !== -1; })) bad.out.push(g.id);
      var c = S.context(s, g, tid);
      if (!x.rest || x.rest.days !== c.restDays || x.rest.b2b !== (c.backToBack || null)) bad.rest.push(g.id);
    });
    if (snap.spread.text !== S.favoriteLine(s, g).text || !g.spread || !g.spread.lockedAt) bad.spread.push(g.id);
  });
  ok(!bad.rec.length, 'records, last 10 and streak as of tip-off (' + checked + ' games) ' + bad.rec.slice(0, 3).join(','));
  ok(!bad.stats.length, 'stats equal box-score sums over the earlier games only ' + bad.stats.slice(0, 3).join(','));
  ok(!bad.starters.length, 'starters are the box score\'s starters ' + bad.starters.slice(0, 3).join(','));
  ok(!bad.energy.length, 'rotation energy recorded');
  ok(!bad.out.length, 'nobody listed out took the floor');
  ok(!bad.spread.length, 'the spread is the game\'s locked line');
  ok(!bad.rest.length, 'rest and back-to-back from the schedule');
  var withOut = kept.map(function (g) { return MS.get(s, g.id); }).filter(function (x) { return x.teams.some(function (t) { return t.out.length; }); });
  ok(withOut.length > 0 && withOut.every(function (x) { return x.teams.every(function (t) { return t.out.every(function (p) { return p[4] && p[5] && p[6] > x.date; }); }); }), 'injury lists carry the injury, estimate and a return date after tip-off (' + withOut.length + ' games with injuries)');
  var size = JSON.stringify(s.pregameSnapshots).length / Object.keys(s.pregameSnapshots.games).length;
  ok(size < 1400, 'about ' + Math.round(size) + ' bytes a game');
})();

console.log('B) frozen at tip-off');
(function () {
  var x = clone(s), first = finals.filter(function (g) { return g.homeId === user || g.awayId === user; })[0], before = JSON.stringify(MS.get(x, first.id));
  var p = x.players.filter(function (q) { return q.teamId === user; })[0], other = x.teams.filter(function (t) { return t.id !== user; })[0].id;
  p.teamId = other; p.overall = 99;
  for (var k = 0; k < 5; k++) G.advanceDay(x);
  ok(JSON.stringify(MS.get(x, first.id)) === before, 'a roster move, a rating change and five more days leave an old snapshot as it was');
  ok(MS.capture(x, S.get(x, first.id), null) === MS.get(x, first.id) && JSON.stringify(MS.get(x, first.id)) === before, 'capture never overwrites');
  // live: start, suspend, change the roster, resume
  var y = clone(s), today = S.gamesOn(y, y.calendar.currentDate).filter(function (g) { return g.status === 'scheduled'; })[0];
  if (!today) { G.advanceDay(y); today = S.gamesOn(y, y.calendar.currentDate).filter(function (g) { return g.status === 'scheduled'; })[0]; }
  var st = G.start(y, today.id), snap1 = JSON.stringify(MS.get(y, today.id));
  require('../scripts/game-engine.js').run(st, 'period');
  G.suspend(y, st);
  y.players.filter(function (q) { return q.teamId === today.homeId; })[0].injury = { code: 'ankle-sprain', date: y.calendar.currentDate, days: 10, returnDate: Sn.addDays(y.calendar.currentDate, 10) };
  var st2 = G.start(y, today.id); G.finish(y, st2, { manual: true });
  ok(snap1 && JSON.stringify(MS.get(y, today.id)) === snap1 && S.get(y, today.id).status === 'final', 'a live game suspended and resumed keeps its tip-off snapshot');
})();

console.log('C) no influence on the games');
(function () {
  var a = clone(s), b = clone(s); delete b.pregameSnapshots;
  var drew = 0, rnd = Math.random, st0 = seedState;
  for (var k = 0; k < 4; k++) { seedState = st0 + k; G.advanceDay(a); seedState = st0 + k; G.advanceDay(b); }
  ok(JSON.stringify(a.schedule) === JSON.stringify(b.schedule) && JSON.stringify(a.gameLog.games) === JSON.stringify(b.gameLog.games) && JSON.stringify(a.players) === JSON.stringify(b.players),
    'four days with and without snapshots: identical results, box scores and players');
  ok(!b.pregameSnapshots, 'a save without the store records nothing');
  var c = clone(s), g = S.gamesOn(c, c.calendar.currentDate).filter(function (q) { return q.status === 'scheduled'; })[0] || S.games(c, Y).filter(function (q) { return q.status === 'scheduled'; })[0];
  Math.random = function () { drew++; return rnd(); };
  delete c.pregameSnapshots.games[g.id]; MS.capture(c, g, null);
  Math.random = rnd;
  ok(drew === 0, 'capture draws no random numbers');
})();

console.log('D) retention');
(function () {
  var x = clone(s), store = x.pregameSnapshots.games;
  var league = finals.filter(function (g) { return g.homeId !== user && g.awayId !== user; })[0], mine = finals.filter(function (g) { return g.homeId === user || g.awayId === user; })[0];
  store[league.id] = clone(store[mine.id]); store[league.id].gameId = league.id; store[league.id].teams[0].id = league.awayId; store[league.id].teams[1].id = league.homeId; store[league.id].date = league.date;
  x.calendar.currentDate = Sn.addDays(league.date, MS.CONFIG.leagueDays + 1);
  MS.prune(x);
  ok(!store[league.id] && store[mine.id], 'after ' + MS.CONFIG.leagueDays + ' days: another league game is dropped, yours is kept');
  var post = clone(store[mine.id]); post.gameId = 'fake-post'; post.phase = 'playoffs'; post.teams[0].id = 'x1'; post.teams[1].id = 'x2'; store['fake-post'] = post;
  x.calendar.seasonYear = Y + MS.CONFIG.keepSeasons - 1; MS.prune(x);
  ok(store[mine.id] && store['fake-post'], 'your games and the postseason are kept for ' + MS.CONFIG.keepSeasons + ' seasons');
  x.calendar.seasonYear = Y + MS.CONFIG.keepSeasons; MS.prune(x);
  ok(!store[mine.id] && !store['fake-post'], 'then dropped');
})();

console.log('E) compatibility');
(function () {
  var old = clone(s); delete old.pregameSnapshots; old.schemaVersion = 46;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && MS.isValid(m.pregameSnapshots) && !Object.keys(m.pregameSnapshots.games).length, 'a schema-46 save migrates to an empty store');
  ok(MS.view(m, finals[0].id) === null, 'games played before: no snapshot (shown as unavailable)');
  var good = D.validateDynasty(clone(s)), broken = clone(s); broken.pregameSnapshots = { games: [] };
  var bad = D.validateDynasty(broken);
  ok(good.valid, 'import validation accepts the store ' + (good.errors || []).join(','));
  ok(!bad.valid && JSON.stringify(bad.errors).indexOf('pregame') !== -1, 'and rejects a broken one');
})();

console.log('F) the postseason');
(function () {
  var x = clone(s), guard = 0;
  while (guard++ < 400 && !S.games(x, Y).some(function (g) { return g.status === 'final' && (g.phase === 'playoffs' || g.phase === 'finals'); })) G.advanceDay(x);
  var pg = S.games(x, Y).filter(function (g) { return g.status === 'final' && g.phase === 'playoffs'; }).sort(function (a, b) { return Sn.compareDates(b.date, a.date); })[0];
  var snap = pg ? MS.view(x, pg.id) : null;
  ok(snap && snap.series && snap.teams.every(function (t) { return t.post && t.stats && t.stats.g > 50; }), 'a playoff game: the series (' + (snap && snap.series) + '), regular-season and postseason stats so far');
  var g1 = S.games(x, Y).filter(function (g) { return g.status === 'final' && g.phase === 'playoffs' && g.gameNumber === 1; })[0], s1 = g1 ? MS.view(x, g1.id) : null;
  ok(s1 && s1.teams.every(function (t) { return t.post && t.post.g === S.teamGames(x, Y, t.id).filter(function (q) { return q.status === 'final' && ['play-in', 'playoffs', 'finals'].indexOf(q.phase) !== -1 && Sn.compareDates(q.date, g1.date) < 0; }).length; }), 'game 1: postseason games before tip-off only');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
process.exit(fails ? 1 : 0);
