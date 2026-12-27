/* ==========================================================================
   Validator — team shot defense statistics (scripts/shot-quality.js tally / summary,
   game-log.js extra.sq, league-stats.js shot defense, team-matchup.js 'defense' group)

   A. the game record: every version 23 game keeps extra.sq, and each team's tally is
      exactly the opponent's field-goal attempts minus heaves (which carry no contest
      level), makes included, split by shot group and level as the events say
   B. the Stats section: the bucket's per-team sums equal the game records; the Shot
      Defense table's per-game, totals and per-100 values all come from those sums;
      shares and FG% by level recompute; ranks follow the sorted column; lower-is-better
      columns highlight the right way and FG% by level is never highlighted; players
      and lineups have no Shot Defense category (falls back to Traditional)
   C. Team Comparisons / View Matchup: the 'defense' group matches the Stats section for
      the season view; the last-5 window counts only those games; FG% by level is a
      style stat (no edge); the sample reports the tracked games; a team whose games
      have no contest levels reads "—" (null), never 0
   D. backfill and migration: games recorded without a tally (before this update) gain
      the same tally from their replay snapshot; migrating a schema 74 save does it;
      games without a snapshot stay untracked and coverage says so
   E. the numbers mean something: the open-look share allowed tracks defensive rating
      and the team defense ratings (the five-man defense the engine uses)

   node tools/validate-shot-defense.js [days=60]
   ========================================================================== */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var Sim = require('../scripts/game-sim.js');
var Log = require('../scripts/game-log.js');
var LS = require('../scripts/league-stats.js');
var TM = require('../scripts/team-matchup.js');
var SQ = require('../scripts/shot-quality.js');
var CS = require('../scripts/career-stats.js');

var DAYS = Number(process.argv[2]) || 60;
var t0 = Date.now(), checks = 0, fails = 0;
function ok(c, msg) { checks++; if (!c) fails++; console.log((c ? '  PASS ' : '  FAIL ') + msg); }
function near(a, b, eps) { return a == null && b == null || a != null && b != null && Math.abs(a - b) <= (eps || 1e-9); }
function corr(xs, ys) {
  var n = xs.length, mx = xs.reduce(function (a, b) { return a + b; }, 0) / n, my = ys.reduce(function (a, b) { return a + b; }, 0) / n, sxy = 0, sxx = 0, syy = 0;
  for (var i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); syy += (ys[i] - my) * (ys[i] - my); }
  return sxy / Math.sqrt(sxx * syy);
}

var save = D.createDynasty({ leagueName: 'Shot Defense', gmName: 'Shot Defense', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'shot-defense' }, F);
var Y = save.calendar.seasonYear;

// the engine's own view of each game, captured as it's packed
var truth = {}, orig = Log.pack;
Log.pack = function (st, o) {
  truth[st.gameId] = [0, 1].map(function (t) {
    var shots = st.events.filter(function (e) { return e.t === 'shot' && e.tm === t; });
    var fga = st.stats[t].reduce(function (a, s) { return a + s.fga; }, 0), fg = st.stats[t].reduce(function (a, s) { return a + s.fg; }, 0);
    var lv = SQ.blankTally();
    shots.forEach(function (e) { if (e.q == null) return; var i = (SQ.GROUPS.indexOf(SQ.group(e.z)) * 4 + e.q) * 2; lv[i]++; if (e.r) lv[i + 1]++; });
    return { fga: fga, fg: fg, heaves: shots.filter(function (e) { return e.q == null; }).length, heaveMakes: shots.filter(function (e) { return e.q == null && e.r; }).length, lv: lv };
  });
  return orig.call(this, st, o);
};
for (var d = 0; d < DAYS; d++) Sim.advanceDay(save);
Log.pack = orig;
var recs = Object.keys(save.gameLog.games).map(function (id) { return save.gameLog.games[id]; });
var regular = recs.filter(function (r) { return r.phase === 'regular'; });
console.log('Shot defense statistics — ' + regular.length + ' regular-season games over ' + DAYS + ' days');

/* --- A. the game record ------------------------------------------------------------------- */
console.log('A. game records');
var aBad = 0, aMap = 0, aMakes = 0;
recs.forEach(function (r) {
  var tr = truth[r.id]; if (!tr) return;
  if (!r.extra || !Array.isArray(r.extra.sq)) { aBad++; return; }
  [0, 1].forEach(function (t) {
    var S = SQ.summary(r.extra.sq[1 - t]);                    // team t's shots: what the other team allowed
    if (S.fga !== tr[t].fga - tr[t].heaves) aBad++;
    if (S.made.reduce(function (a, b) { return a + b; }, 0) !== tr[t].fg - tr[t].heaveMakes) aMakes++;
    if (r.extra.sq[1 - t].join() !== tr[t].lv.join()) aMap++;
  });
});
ok(aBad === 0 && recs.length > 0, 'every game record keeps extra.sq, and a team\u2019s tally = the opponent\u2019s FGA minus heaves (' + recs.length + ' games, ' + aBad + ' wrong)');
ok(aMakes === 0, 'makes in the tally = the opponent\u2019s field goals minus made heaves (' + aMakes + ' wrong)');
ok(aMap === 0, 'each attempt sits in its shot group and contest level, credited to the defending team (' + aMap + ' wrong)');

/* --- B. the Stats section ------------------------------------------------------------------- */
console.log('B. Stats section');
var b = LS.bucket(save, Y, 'regular', false), sums = {};
regular.forEach(function (r) { r.teams.forEach(function (tm, i) { var s = sums[tm.id] || (sums[tm.id] = [0].concat(SQ.blankTally())); s[0]++; for (var k = 0; k < 24; k++) s[k + 1] += r.extra.sq[i][k]; }); });
var bBad = Object.keys(sums).filter(function (id) { return !b.sq || !b.sq[id] || b.sq[id].join() !== sums[id].join(); });
ok(bBad.length === 0 && Object.keys(sums).length === save.teams.length, 'the bucket\u2019s per-team shot defense equals the sum of its game records (' + Object.keys(sums).length + ' teams, ' + bBad.length + ' wrong)');
function table(mode, sort) { return LS.table(save, { view: 'teams', category: 'shotDefense', year: Y, type: 'regular', mode: mode, sort: sort || { key: 'sqOpenPct', dir: 'asc' } }); }
var pg = table('perGame'), tot = table('totals'), p100 = table('per100');
function byId(t) { var m = {}; t.rows.forEach(function (r) { m[r.id] = r; }); return m; }
var PG = byId(pg), TOT = byId(tot), P100 = byId(p100), vBad = [];
Object.keys(sums).forEach(function (id) {
  var S = SQ.summary(sums[id].slice(1)), g = sums[id][0], ts = b.c.teams[Y + '|regular|' + id], oppPoss = CS.possessions(ts.opp, ts.team);
  var live = save.stats && save.stats.season && save.stats.season.teams[id];
  if (live && live.gp === ts.g) oppPoss = live.oppPoss;
  var want = { sqWo: S.att[0], sqOp: S.att[1], sqCt: S.att[2], sqHc: S.att[3], sqOpen3: S.open3, sqUncIn: S.uncInside };
  Object.keys(want).forEach(function (k) {
    if (!near(TOT[id].v[k], want[k]) || !near(PG[id].v[k], want[k] / g) || !near(P100[id].v[k], want[k] / (oppPoss * (g / ts.g) / 100))) vBad.push(id + ' ' + k);
  });
  if (!near(PG[id].v.sqOpenPct, (S.att[0] + S.att[1]) / S.fga)) vBad.push(id + ' share');
  for (var q = 0; q < 4; q++) if (!near(PG[id].v[['sqFgWo', 'sqFgOp', 'sqFgCt', 'sqFgHc'][q]], S.att[q] ? S.made[q] / S.att[q] : null)) vBad.push(id + ' fg' + q);
  if (PG[id].v.sqGp !== g) vBad.push(id + ' gp');
});
ok(vBad.length === 0, 'Shot Defense per game, totals and per 100 opponent possessions, the open share and FG% by level all recompute from the sums (' + vBad.length + ' wrong' + (vBad.length ? ': ' + vBad.slice(0, 4).join(', ') : '') + ')');
var sortedOk = pg.rows.every(function (r, i) { return i === 0 || pg.rows[i - 1].v.sqOpenPct <= r.v.sqOpenPct; }) && pg.rows[0].rank === 1;
ok(sortedOk, 'ranks follow the sorted column (fewest open looks first: ' + pg.rows[0].team.abbr + ' ' + (100 * pg.rows[0].v.sqOpenPct).toFixed(1) + '% … ' + pg.rows[pg.rows.length - 1].team.abbr + ' ' + (100 * pg.rows[pg.rows.length - 1].v.sqOpenPct).toFixed(1) + '%)');
var hlDir = pg.rows[0].hl && /elite|good/.test(pg.rows[0].hl.sqOpenPct) && pg.rows[pg.rows.length - 1].hl && /bad|poor/.test(pg.rows[pg.rows.length - 1].hl.sqOpenPct);
var fgHl = pg.rows.some(function (r) { return r.hl && (r.hl.sqFgWo || r.hl.sqFgOp || r.hl.sqFgCt || r.hl.sqFgHc); });
ok(hlDir && !fgHl, 'fewer open looks highlight as good, more as bad; FG% by level is never highlighted');
var pl = LS.table(save, { view: 'players', category: 'shotDefense', year: Y, type: 'regular', mode: 'perGame' });
ok(!LS.COLUMNS.players.shotDefense && !LS.COLUMNS.lineups.shotDefense && pl.columns === LS.COLUMNS.players.traditional, 'Shot Defense is a team category: players and lineups fall back to Traditional');
var cov = LS.shotDefenseCoverage(save, Y, 'regular');
ok(cov.games === regular.length && cov.tracked === regular.length, 'coverage: ' + cov.tracked + ' of ' + cov.games + ' games tracked');

/* --- C. Team Comparisons / View Matchup ------------------------------------------------------ */
console.log('C. Team Comparisons / View Matchup');
var ids = save.teams.map(function (t) { return t.id; }), A = ids[0], B = ids[1];
var st = TM.stats(save, A, B, { competition: 'regular' }), row = {};
st.rows.forEach(function (r) { row[r.id] = r; });
var cBad = ['sqWo', 'sqOp', 'sqCt', 'sqHc', 'sqOpen3', 'sqUncIn', 'sqOpenPct', 'sqFgWo', 'sqFgOp', 'sqFgCt', 'sqFgHc'].filter(function (k) { return !near(row[k].a, PG[A].v[k], 1e-9) || !near(row[k].b, PG[B].v[k], 1e-9); });
ok(cBad.length === 0, 'the Shot defense group matches the Stats section for the season (' + cBad.length + ' differ' + (cBad.length ? ': ' + cBad.join(', ') : '') + ')');
var styleOk = ['sqFgWo', 'sqFgOp', 'sqFgCt', 'sqFgHc'].every(function (k) { return row[k].better === 0 && row[k].edge === null; }) && row.sqOpenPct.better === -1 && row.sqCt.better === 1;
ok(styleOk, 'FG% by level is a style stat (no edge); allowed counts rank low-is-better, forced counts high-is-better');
var rk = st.rows.filter(function (r) { return r.id === 'sqOpenPct'; })[0];
var all = ids.map(function (id) { return PG[id].v.sqOpenPct; });
ok(rk.rankA === 1 + all.filter(function (x) { return x < PG[A].v.sqOpenPct - 1e-9; }).length, 'league rank of the open-look share agrees with the Stats section (' + rk.rankA + ')');
ok(st.sample.a.sqGames === st.sample.a.g && st.sample.b.sqGames === st.sample.b.g, 'the sample reports the tracked games (' + st.sample.a.sqGames + ' / ' + st.sample.a.g + ')');
var l5 = TM.stats(save, A, B, { competition: 'regular', window: 'last5' }), aGames = save.schedule.seasons[Y].games.filter(function (g) { return g.status === 'final' && g.phase === 'regular' && (g.homeId === A || g.awayId === A); })
  .sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : 0; }).slice(-5);
var w5 = 0; aGames.forEach(function (g) { var r = save.gameLog.games[g.id], i = r.teams[0].id === A ? 0 : 1; w5 += SQ.summary(r.extra.sq[i]).att[0]; });
ok(l5.sample.a.sqGames === 5 && near(l5.rows.filter(function (r) { return r.id === 'sqWo'; })[0].a, w5 / 5), 'the last-5 window counts only those games (' + (w5 / 5).toFixed(1) + ' wide-open attempts allowed)');
// a team whose games carry no contest levels: "—", never zero
// (a copy with its own id: the matchup tables cache per save and game)
var bare = JSON.parse(JSON.stringify(save)); bare.id = save.id + '-untracked';
aGames.forEach(function (g) { delete bare.gameLog.games[g.id].extra.sq; });
var l5b = TM.stats(bare, A, B, { competition: 'regular', window: 'last5', season: Y });
var nul = l5b.rows.filter(function (r) { return r.group === 'defense'; }).every(function (r) { return r.a === null; });
ok(l5b.sample.a.sqGames === 0 && l5b.sample.a.g === 5 && nul, 'with no tracked games in the view every shot defense value is null ("—"), not 0');

/* --- D. backfill and migration -------------------------------------------------------------- */
console.log('D. backfill and migration');
var seeded = recs.filter(function (r) { return r.seed && r.phase === 'regular'; }), keep = {};
seeded.forEach(function (r) { keep[r.id] = JSON.stringify(r.extra.sq); });
var copy = JSON.parse(JSON.stringify(save));
copy.schemaVersion = 74;
Object.keys(copy.gameLog.games).forEach(function (id) { delete copy.gameLog.games[id].extra.sq; });
Object.keys(copy.leagueStats.seasons).forEach(function (y) { Object.keys(copy.leagueStats.seasons[y]).forEach(function (t) { delete copy.leagueStats.seasons[y][t].sq; }); });
var m = D.migrate(copy);
var same = seeded.every(function (r) { return JSON.stringify(m.gameLog.games[r.id].extra.sq) === keep[r.id]; });
var noSeed = Object.keys(m.gameLog.games).filter(function (id) { return !m.gameLog.games[id].seed; });
ok(m.schemaVersion === D.SCHEMA_VERSION && same && seeded.length > 0, 'migrating a schema 74 save replays the kept snapshots: ' + seeded.length + ' games regain the identical tally');
ok(noSeed.every(function (id) { return !m.gameLog.games[id].extra.sq; }), 'games without a snapshot stay untracked (' + noSeed.length + '), never invented');
var mc = LS.shotDefenseCoverage(m, Y, 'regular'), mb = LS.bucket(m, Y, 'regular', false);
var mSum = 0; Object.keys(mb.sq || {}).forEach(function (id) { mSum += mb.sq[id][0]; });
ok(mc.tracked === seeded.length && mSum === 2 * seeded.length, 'the migrated Stats section counts exactly those games (coverage ' + mc.tracked + ' of ' + mc.games + ')');
var mt = LS.table(m, { view: 'teams', category: 'shotDefense', year: Y, type: 'regular', mode: 'perGame' });
ok(mt.rows.every(function (r) { return r.v.sqGp > 0 || (r.v.sqWo === null && r.v.sqOpenPct === null); }), 'a team with no tracked game shows "—" in the Stats section');

/* --- E. the numbers mean something ----------------------------------------------------------- */
console.log('E. meaning');
var TC = require('../scripts/team-compare.js');
var drtg = LS.table(save, { view: 'teams', category: 'advanced', year: Y, type: 'regular', mode: 'perGame' }), DR = byId(drtg);
var xs = ids.map(function (id) { return PG[id].v.sqOpenPct; }), ys = ids.map(function (id) { return DR[id].v.defRtg; });
var rD = corr(xs, ys);
ok(rD > 0.3, 'teams that allow more open looks allow more points per possession (r ' + rD.toFixed(2) + ' between open-look share and defensive rating)');
var prof = ids.map(function (id) { var c = TC.compare(save, id, ids[id === ids[0] ? 1 : 0], { scope: 'rotation' }); var cat = c.categories.filter(function (k) { return k.id === 'defense'; })[0]; return cat ? cat.a : null; });
var rR = corr(prof, xs);
ok(rR < -0.3, 'better defensive ratings (Team Comparisons, rotation) allow fewer open looks (r ' + rR.toFixed(2) + ')');

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : checks + ' checks, all passed') + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
