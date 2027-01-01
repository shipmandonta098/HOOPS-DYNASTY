/* ==========================================================================
   Validator — defensive tracking statistics (scripts/defense-actions.js tally,
   game-log.js extra.dt, league-stats.js 'defense' category / playerDefense / defenseLine,
   team-matchup.js 'tracking' group, the profile's Defense table model)

   A. the game record: every version 24 game keeps extra.dt; per player the deflections,
      steals and blocks equal the box score's DEFL, STL and BLK; every count is credited to
      the player its event names (a replay of the events gives the same tally); a team's
      counts are its players' plus breakdowns that name no defender; shots defended = the
      opponent's FGA minus heaves; an older engine version tallies nothing (null, not zeros)
   B. the Stats section: the bucket's player and team sums equal the game records; the
      Defense tables (players: per game, totals, per 36, per 100; teams: per game, totals,
      per 100) recompute from the sums; forced turnovers = steals + charges; DFG% = made /
      defended; lower-is-better columns highlight the right way and volume columns never;
      lineups have no Defense category; coverage counts the tracked games
   C. Team Comparisons / View Matchup: the 'tracking' group matches the Stats section; help
      rotations and closeouts are style stats; the sample reports the tracked games; the
      last-5 window counts only those games; untracked games read "—" (null), never 0
   D. the profile: a player's tracking by season and team equals the bucket, and the per-game
      line (defenseLine) recomputes; a player without a tracked game gets null ("—")
   E. backfill and migration: a schema 75 save regains identical tallies from the replay
      snapshots; games without a snapshot stay untracked
   F. the numbers mean something: deflections follow the steal rating, contests follow the
      defensive ratings, the volumes are basketball-sized

   node tools/validate-defense-stats.js [days=45]
   ========================================================================== */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var Sim = require('../scripts/game-sim.js');
var Log = require('../scripts/game-log.js');
var LS = require('../scripts/league-stats.js');
var TM = require('../scripts/team-matchup.js');
var DF = require('../scripts/defense-actions.js');
var E = require('../scripts/game-engine.js');
var CS = require('../scripts/career-stats.js');

var DAYS = Number(process.argv[2]) || 45;
var t0 = Date.now(), checks = 0, fails = 0;
function ok(c, msg) { checks++; if (!c) fails++; console.log((c ? '  PASS ' : '  FAIL ') + msg); }
function near(a, b, eps) { return a == null && b == null || a != null && b != null && Math.abs(a - b) <= (eps || 1e-9); }
function corr(xs, ys) {
  var n = xs.length, mx = xs.reduce(function (a, b) { return a + b; }, 0) / n, my = ys.reduce(function (a, b) { return a + b; }, 0) / n, sxy = 0, sxx = 0, syy = 0;
  for (var i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); syy += (ys[i] - my) * (ys[i] - my); }
  return sxy / Math.sqrt(sxx * syy);
}
var K = {}; DF.STAT_KEYS.forEach(function (k, i) { K[k] = i; });
var NK = DF.STAT_KEYS.length;

var save = D.createDynasty({ leagueName: 'Defense Stats', gmName: 'Defense Stats', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'defense-stats' }, F);
var Y = save.calendar.seasonYear;

// the engine's own view of each game, captured as it's packed
var truth = {}, orig = Log.pack;
Log.pack = function (st, o) {
  truth[st.gameId] = { v: st.v, events: st.events.slice(), stats: st.stats.map(function (side) { return side.map(function (s) { return { defl: s.defl, stl: s.stl, blk: s.blk, fga: s.fga }; }); }) };
  return orig.call(this, st, o);
};
for (var d = 0; d < DAYS; d++) Sim.advanceDay(save);
Log.pack = orig;
var recs = Object.keys(save.gameLog.games).map(function (id) { return save.gameLog.games[id]; });
var regular = recs.filter(function (r) { return r.phase === 'regular'; });
console.log('Defensive tracking statistics — ' + regular.length + ' regular-season games over ' + DAYS + ' days (engine v' + E.VERSION + ')');

/* --- A. the game record ------------------------------------------------------------------- */
console.log('A. game records');
var aMiss = 0, aBox = 0, aSum = 0, aSd = 0, aRe = 0, nLines = 0;
recs.forEach(function (r) {
  var tr = truth[r.id]; if (!tr) return;
  if (!r.extra || !r.extra.dt || !Array.isArray(r.extra.dt.t)) { aMiss++; return; }
  var dt = r.extra.dt;
  if (JSON.stringify(DF.tally(tr.events, tr.v)) !== JSON.stringify(dt)) aRe++;
  [0, 1].forEach(function (t) {
    var sum = DF.STAT_KEYS.map(function () { return 0; });
    tr.stats[t].forEach(function (s, i) {
      var c = dt.p[t][i] || DF.STAT_KEYS.map(function () { return 0; }); nLines++;
      if (c[K.defl] !== s.defl || c[K.stl] !== s.stl || c[K.blk] !== s.blk) aBox++;
      for (var k = 0; k < NK; k++) sum[k] += c[k];
    });
    var noDef = tr.events.filter(function (e) { return e.t === 'brk' && !e.p1 && e.tm === 1 - t; }).length;
    sum[K.brk] += noDef;
    if (sum.join() !== dt.t[t].join()) aSum++;
    var fga = tr.stats[1 - t].reduce(function (a, s) { return a + s.fga; }, 0);
    var heaves = tr.events.filter(function (e) { return e.t === 'shot' && e.tm === 1 - t && (e.z === 'heave' || e.q == null); }).length;
    var noDf = tr.events.filter(function (e) { return e.t === 'shot' && e.tm === 1 - t && e.q != null && e.z !== 'heave' && !e.df; }).length;
    if (dt.t[t][K.sd] !== fga - heaves - noDf || noDf) aSd++;
  });
});
ok(aMiss === 0 && recs.length > 0, 'every version 24 game record keeps extra.dt (' + recs.length + ' games, ' + aMiss + ' without)');
ok(aBox === 0, 'per player, deflections / steals / blocks equal the box score\u2019s DEFL / STL / BLK (' + nLines + ' lines, ' + aBox + ' differ)');
ok(aRe === 0, 'the stored tally is exactly the tally of the game\u2019s events (' + aRe + ' differ)');
ok(aSum === 0, 'a team\u2019s counts are its players\u2019 plus breakdowns that name no defender (' + aSum + ' wrong)');
ok(aSd === 0, 'shots defended = the opponent\u2019s FGA minus heaves; every other attempt has a defender of record (' + aSd + ' wrong)');
// credited to the named player: each charge drawn and closeout is the event's player, on the defending side
var cBad = 0;
recs.slice(0, 40).forEach(function (r) {
  var tr = truth[r.id]; if (!tr) return;
  var chg = {}, clo = {};
  tr.events.forEach(function (e) {
    if (e.t === 'foul' && e.ch) { chg[e.p2] = (chg[e.p2] || 0) + 1; if (+String(e.p2).split(':')[0] === +String(e.p1).split(':')[0]) cBad++; }
    if (e.t === 'rot') clo[e.p1] = (clo[e.p1] || 0) + 1;
  });
  [0, 1].forEach(function (t) { r.extra.dt.p[t].forEach(function (c, i) { var k = t + ':' + i; if ((c ? c[K.chg] : 0) !== (chg[k] || 0) || (c ? c[K.clo] : 0) !== (clo[k] || 0)) cBad++; }); });
});
ok(cBad === 0, 'charges drawn go to the defender who drew them (never the fouler\u2019s team), closeouts to the rotating defender (' + cBad + ' wrong)');
var g0 = save.schedule.seasons[Y].games.filter(function (g) { return g.status !== 'final'; })[0];
var sn = E.snapshot(save, g0); sn.v = 23;
var st23 = E.restore(sn); E.run(st23, 'end');
ok(DF.tally(st23.events, st23.v) === null && Log.pack(st23, {}).extra.dt === undefined, 'an engine version 23 game tallies nothing: no extra.dt (null, never zeros)');

/* --- B. the Stats section ------------------------------------------------------------------- */
console.log('B. Stats section');
var b = LS.bucket(save, Y, 'regular', false), tSums = {}, pSums = {};
regular.forEach(function (r) {
  r.teams.forEach(function (tm, i) {
    var s = tSums[tm.id] || (tSums[tm.id] = [0].concat(DF.STAT_KEYS.map(function () { return 0; })));
    s[0]++; for (var k = 0; k < NK; k++) s[k + 1] += r.extra.dt.t[i][k];
    tm.players.forEach(function (pl, slot) {
      var box = r.box[i][slot]; if (!box) return;
      var key = pl[0] + '|' + tm.id, ps = pSums[key] || (pSums[key] = [0, 0].concat(DF.STAT_KEYS.map(function () { return 0; })));
      ps[0]++; ps[1] = Math.round((ps[1] + box[0]) * 10) / 10;
      var c = r.extra.dt.p[i][slot]; if (c) for (var j = 0; j < NK; j++) ps[j + 2] += c[j];
    });
  });
});
var tBad = Object.keys(tSums).filter(function (id) { return !b.dt || !b.dt.t[id] || b.dt.t[id].join() !== tSums[id].join(); });
var pBad = Object.keys(pSums).filter(function (k) { return !b.dt || !b.dt.p[k] || b.dt.p[k].join() !== pSums[k].join(); });
ok(tBad.length === 0 && Object.keys(tSums).length === save.teams.length, 'the bucket\u2019s per-team tracking equals the sum of its game records (' + Object.keys(tSums).length + ' teams, ' + tBad.length + ' wrong)');
ok(pBad.length === 0 && Object.keys(b.dt.p).length === Object.keys(pSums).length, 'the bucket\u2019s per-player tracking (games, seconds, counts) equals the game records (' + Object.keys(pSums).length + ' player-teams, ' + pBad.length + ' wrong)');
var team = {}; Object.keys(b.dt.p).forEach(function (k) { var tid = k.split('|')[1], s = team[tid] || (team[tid] = DF.STAT_KEYS.map(function () { return 0; })); for (var j = 0; j < NK; j++) s[j] += b.dt.p[k][j + 2]; });
var sumBad = Object.keys(team).filter(function (tid) { return DF.STAT_KEYS.some(function (k, j) { return k !== 'brk' ? team[tid][j] !== b.dt.t[tid][j + 1] : team[tid][j] > b.dt.t[tid][j + 1]; }); });
ok(sumBad.length === 0, 'a team\u2019s counts are its players\u2019 sums (breakdowns: at least; some name no defender) (' + sumBad.length + ' wrong)');
function tbl(view, mode, sort) { return LS.table(save, { view: view, category: 'defense', year: Y, type: 'regular', mode: mode, sort: sort || { key: 'defl', dir: 'desc' } }); }
function byId(t) { var m = {}; t.rows.forEach(function (r) { m[r.id] = r; }); return m; }
var VK = ['defl', 'con', 'sd', 'stl', 'blk', 'chg', 'help', 'clo', 'brk'];
// teams
var TPG = byId(tbl('teams', 'perGame')), TTOT = byId(tbl('teams', 'totals')), TP100 = byId(tbl('teams', 'per100')), tvBad = [];
Object.keys(tSums).forEach(function (id) {
  var s = tSums[id], g = s[0], c = DF.toObject(s, 1), ts = b.c.teams[Y + '|regular|' + id], oppPoss = CS.possessions(ts.opp, ts.team);
  var live = save.stats && save.stats.season && save.stats.season.teams[id];
  if (live && live.gp === ts.g) oppPoss = live.oppPoss;
  VK.concat(['fto']).forEach(function (k) {
    var n = k === 'fto' ? c.stl + c.chg : c[k];
    if (!near(TTOT[id].v[k], n) || !near(TPG[id].v[k], n / g) || !near(TP100[id].v[k], n / (oppPoss * (g / ts.g) / 100))) tvBad.push(id + ' ' + k);
  });
  if (!near(TPG[id].v.dfgPct, c.sdm / c.sd) || TPG[id].v.dtGp !== g) tvBad.push(id + ' dfg');
});
ok(tvBad.length === 0, 'team Defense per game, totals and per 100 opponent possessions, FTO and DFG% recompute from the sums (' + tvBad.length + ' wrong' + (tvBad.length ? ': ' + tvBad.slice(0, 4).join(', ') : '') + ')');
// players (one row per player across the season's teams)
var PPG = byId(tbl('players', 'perGame')), PTOT = byId(tbl('players', 'totals')), P36 = byId(tbl('players', 'per36')), pvBad = [], byPid = {};
Object.keys(pSums).forEach(function (k) { var pid = k.split('|')[0], s = byPid[pid]; if (!s) byPid[pid] = pSums[k].slice(); else for (var j = 0; j < s.length; j++) s[j] += pSums[k][j]; });
Object.keys(byPid).forEach(function (pid) {
  var s = byPid[pid], g = s[0], min = s[1] / 60, c = DF.toObject(s, 2), r1 = PPG[pid], r2 = PTOT[pid], r3 = P36[pid];
  // the Stats table lists a player with a game in the season line; a cameo of a second or two can be
  // tracked on defense (a box entry) without counting as a game played there: no row is expected
  var gpLine = (b.c.players[pid] || []).some(function (x) { return x.seasonYear === Y && x.g > 0; });
  if (!r1 || !r2 || !r3) { if (gpLine || c.defl + c.con + c.sd + c.stl + c.blk + c.chg + c.help + c.clo + c.brk > 0) pvBad.push(pid + ' missing'); return; }
  VK.concat(['fto']).forEach(function (k) {
    var n = k === 'fto' ? c.stl + c.chg : c[k];
    if (!near(r2.v[k], n) || !near(r1.v[k], n / g) || !near(r3.v[k], min > 0 ? n / (min / 36) : null)) pvBad.push(pid + ' ' + k);
  });
  if (!near(r1.v.dfgPct, c.sd ? c.sdm / c.sd : null) || r1.v.dtGp !== g || !near(r1.v.min, min / g, 1e-6)) pvBad.push(pid + ' dfg/min');
});
ok(pvBad.length === 0 && Object.keys(byPid).length > 300, 'player Defense per game, totals and per 36, FTO, DFG% and minutes recompute from the sums (' + Object.keys(byPid).length + ' players, ' + pvBad.length + ' wrong' + (pvBad.length ? ': ' + pvBad.slice(0, 4).join(', ') : '') + ')');
var p100 = tbl('players', 'per100'), p100Bad = 0;
p100.rows.forEach(function (r) {
  var on = LS.bucket(save, Y, 'regular', false).on[r.id + '|' + (r.team && r.team.id)];
  if (!on || r.teams.length !== 1 || r.v.dtGp !== on.g) return;
  var oppPoss = on.oppPoss, s = byPid[r.id];
  if (oppPoss > 0 && !near(r.v.defl, s[2 + K.defl] / (oppPoss / 100), 1e-6)) p100Bad++;
});
ok(p100Bad === 0, 'player per 100 is per 100 opponent possessions with the player on the court (' + p100Bad + ' wrong)');
var pg = tbl('players', 'perGame', { key: 'defl', dir: 'desc' });
ok(pg.rows.every(function (r, i) { return i === 0 || r.v.defl == null || pg.rows[i - 1].v.defl >= r.v.defl; }) && pg.rows[0].rank === 1, 'rows sort by the chosen column and rank from 1 (most deflections: ' + pg.rows[0].name + ' ' + pg.rows[0].v.defl.toFixed(1) + ')');
var tp = tbl('teams', 'perGame', { key: 'brk', dir: 'asc' });
var hlBrk = tp.rows[0].hl && /elite|good/.test(tp.rows[0].hl.brk || '') && /bad|poor/.test((tp.rows[tp.rows.length - 1].hl || {}).brk || '');
var neverHl = tp.rows.concat(pg.rows).every(function (r) { return !r.hl || !(r.hl.sd || r.hl.help || r.hl.clo || r.hl.dtGp); });
ok(hlBrk && neverHl, 'fewer breakdowns highlight as good; shots defended, help rotations and closeouts are never highlighted');
var lu = LS.table(save, { view: 'lineups', category: 'defense', year: Y, type: 'regular', mode: 'perGame' });
ok(!LS.COLUMNS.lineups.defense && lu.columns === LS.COLUMNS.lineups.traditional && LS.COLUMNS.players.defense && LS.COLUMNS.teams.defense, 'Defense is a player and team category; lineups fall back to Traditional');
var cov = LS.defenseCoverage(save, Y, 'regular');
ok(cov.games === regular.length && cov.tracked === regular.length, 'coverage: ' + cov.tracked + ' of ' + cov.games + ' games tracked');

/* --- C. Team Comparisons / View Matchup ------------------------------------------------------ */
console.log('C. Team Comparisons / View Matchup');
var ids = save.teams.map(function (t) { return t.id; }), A = ids[0], B = ids[1];
var stm = TM.stats(save, A, B, { competition: 'regular' }), row = {};
stm.rows.forEach(function (r) { row[r.id] = r; });
var MAP = { dtDefl: 'defl', dtCon: 'con', dtFto: 'fto', dtChg: 'chg', dtHelp: 'help', dtClo: 'clo', dtBrk: 'brk' };
var mBad = Object.keys(MAP).filter(function (k) { return !row[k] || row[k].group !== 'tracking' || !near(row[k].a, TPG[A].v[MAP[k]], 1e-9) || !near(row[k].b, TPG[B].v[MAP[k]], 1e-9); });
ok(mBad.length === 0, 'the Defensive tracking group matches the Stats section for the season (' + mBad.length + ' differ' + (mBad.length ? ': ' + mBad.join(', ') : '') + ')');
ok(row.dtHelp.better === 0 && row.dtClo.better === 0 && row.dtHelp.edge === null && row.dtBrk.better === -1 && row.dtDefl.better === 1, 'help rotations and closeouts are style stats (no edge); breakdowns rank low-is-better, deflections high-is-better');
ok(stm.sample.a.dtGames === stm.sample.a.g && stm.sample.b.dtGames === stm.sample.b.g, 'the sample reports the tracked games (' + stm.sample.a.dtGames + ' / ' + stm.sample.a.g + ')');
var all = ids.map(function (id) { return TPG[id].v.defl; });
ok(row.dtDefl.rankA === 1 + all.filter(function (x) { return x > TPG[A].v.defl + 1e-9; }).length, 'league rank of deflections agrees with the Stats section (' + row.dtDefl.rankA + ')');
var aGames = save.schedule.seasons[Y].games.filter(function (g) { return g.status === 'final' && g.phase === 'regular' && (g.homeId === A || g.awayId === A); })
  .sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : 0; }).slice(-5);
var w5 = 0; aGames.forEach(function (g) { var r = save.gameLog.games[g.id], i = r.teams[0].id === A ? 0 : 1; w5 += r.extra.dt.t[i][K.defl]; });
var l5 = TM.stats(save, A, B, { competition: 'regular', window: 'last5' });
ok(l5.sample.a.dtGames === 5 && near(l5.rows.filter(function (r) { return r.id === 'dtDefl'; })[0].a, w5 / 5), 'the last-5 window counts only those games (' + (w5 / 5).toFixed(1) + ' deflections)');
var bare = JSON.parse(JSON.stringify(save)); bare.id = save.id + '-untracked';
aGames.forEach(function (g) { delete bare.gameLog.games[g.id].extra.dt; });
var l5b = TM.stats(bare, A, B, { competition: 'regular', window: 'last5', season: Y });
ok(l5b.sample.a.dtGames === 0 && l5b.sample.a.g === 5 && l5b.rows.filter(function (r) { return r.group === 'tracking'; }).every(function (r) { return r.a === null; }), 'with no tracked games in the view every tracking value is null ("—"), not 0');
ok(Object.keys(MAP).every(function (k) { return !!TM.define(k); }), 'every tracking stat has a glossary entry');

/* --- D. the profile -------------------------------------------------------------------------- */
console.log('D. profile');
var dBad = 0, nP = 0;
Object.keys(pSums).slice(0, 200).forEach(function (k) {
  var pid = k.split('|')[0], tid = k.split('|')[1], pd = LS.playerDefense(save, pid, 'regular');
  nP++;
  if (!pd[Y] || !pd[Y][tid] || pd[Y][tid].join() !== pSums[k].join()) { dBad++; return; }
  var line = LS.defenseLine([pd[Y][tid]]), c = DF.toObject(pSums[k], 2);
  if (line.g !== pSums[k][0] || !near(line.perGame.defl, c.defl / line.g) || !near(line.ftoPg, (c.stl + c.chg) / line.g) || !near(line.dfgPct, c.sd ? c.sdm / c.sd : null) || !near(line.min, pSums[k][1] / 60)) dBad++;
});
ok(dBad === 0 && nP > 0, 'a player\u2019s tracking by season and team equals the bucket, and the per-game line recomputes (' + nP + ' checked, ' + dBad + ' wrong)');
var benchless = save.players.filter(function (p) { return !Object.keys(pSums).some(function (k) { return k.split('|')[0] === p.id; }); })[0], bSave = save;
if (!benchless) {   // everyone got into a game in this sample: the same league with one player's tracking taken out of the buckets
  bSave = JSON.parse(JSON.stringify(save)); bSave.id = save.id + '-no-tracking'; benchless = bSave.players[0];
  Object.keys(bSave.leagueStats.seasons).forEach(function (y) { Object.keys(bSave.leagueStats.seasons[y]).forEach(function (ty) {
    var m = bSave.leagueStats.seasons[y][ty] && bSave.leagueStats.seasons[y][ty].dt && bSave.leagueStats.seasons[y][ty].dt.p;
    if (m) Object.keys(m).forEach(function (k) { if (k.split('|')[0] === benchless.id) delete m[k]; });
  }); });
}
var bpd = benchless ? LS.playerDefense(bSave, benchless.id, 'regular') : null;
ok(benchless && Object.keys(bpd).length === 0 && LS.defenseLine([].concat.apply([], Object.keys(bpd).map(function (y) { return Object.keys(bpd[y]).map(function (t) { return bpd[y][t]; }); }))) === null && LS.defenseLine([null]) === null,
  'a player without a tracked game gets null ("—"), not zeros');
ok(Object.keys(LS.playerDefense(save, pg.rows[0].id, 'playoffs')).length === 0, 'the playoffs view holds only playoff games (none yet)');

/* --- E. backfill and migration -------------------------------------------------------------- */
console.log('E. backfill and migration');
var seeded = recs.filter(function (r) { return r.seed && r.phase === 'regular'; }), keep = {};
seeded.forEach(function (r) { keep[r.id] = JSON.stringify(r.extra.dt); });
var copy = JSON.parse(JSON.stringify(save));
copy.schemaVersion = 75;
Object.keys(copy.gameLog.games).forEach(function (id) { delete copy.gameLog.games[id].extra.dt; });
Object.keys(copy.leagueStats.seasons).forEach(function (y) { Object.keys(copy.leagueStats.seasons[y]).forEach(function (t) { delete copy.leagueStats.seasons[y][t].dt; }); });
var m = D.migrate(copy);
var same = seeded.every(function (r) { return JSON.stringify(m.gameLog.games[r.id].extra.dt) === keep[r.id]; });
var noSeed = Object.keys(m.gameLog.games).filter(function (id) { return !m.gameLog.games[id].seed; });
ok(m.schemaVersion === D.SCHEMA_VERSION && same && seeded.length > 0, 'migrating a schema 75 save replays the kept snapshots: ' + seeded.length + ' games regain the identical tally');
ok(noSeed.every(function (id) { return !m.gameLog.games[id].extra.dt; }), 'games without a snapshot stay untracked (' + noSeed.length + '), never invented');
var mc = LS.defenseCoverage(m, Y, 'regular'), mb = LS.bucket(m, Y, 'regular', false);
ok(mc.tracked === seeded.length && Object.keys(mb.dt.t).reduce(function (a, k) { return a + mb.dt.t[k][0]; }, 0) === 2 * seeded.length, 'the migrated Stats section counts exactly those games (coverage ' + mc.tracked + ' of ' + mc.games + ')');
var mt = LS.table(m, { view: 'teams', category: 'defense', year: Y, type: 'regular', mode: 'perGame' });
ok(mt.rows.every(function (r) { return r.v.dtGp > 0 || (r.v.defl === null && r.v.dfgPct === null); }), 'a team with no tracked game shows "—" in the Stats section');

/* --- F. the numbers mean something ----------------------------------------------------------- */
console.log('F. meaning');
var P = {}; save.players.forEach(function (p) { P[p.id] = p; });
var reg = p100.rows.filter(function (r) { return r.q.mp >= 150 && P[r.id]; });
var rs = corr(reg.map(function (r) { return P[r.id].attributes.steal; }), reg.map(function (r) { return P[r.id] && byPid[r.id][2 + K.defl] / (byPid[r.id][1] / 60) * 36; }));
ok(rs > 0.3, 'deflections per 36 follow the steal rating (r ' + rs.toFixed(2) + ', ' + reg.length + ' players with 150+ minutes)');
var rc = corr(reg.map(function (r) { var a = P[r.id].attributes; return (a.perimeterDefense + a.interiorDefense) / 2; }), reg.map(function (r) { var s = byPid[r.id]; return s[2 + K.sd] ? s[2 + K.con] / s[2 + K.sd] : 0; }));
ok(rc > 0.15, 'the share of shots defended that are contested follows the defensive ratings (r ' + rc.toFixed(2) + ')');
var lg = DF.STAT_KEYS.map(function () { return 0; }), gT = 0;
Object.keys(tSums).forEach(function (id) { gT += tSums[id][0]; for (var k = 0; k < NK; k++) lg[k] += tSums[id][k + 1]; });
lg = lg.map(function (x) { return x / gT; });
var sane = lg[K.defl] > 10 && lg[K.defl] < 22 && lg[K.con] > 25 && lg[K.con] < 60 && lg[K.chg] > 0.2 && lg[K.chg] < 2 && lg[K.help] > 4 && lg[K.brk] < 6 && lg[K.sdm] / lg[K.sd] > 0.4 && lg[K.sdm] / lg[K.sd] < 0.52;
ok(sane, 'per team game: ' + DF.STAT_KEYS.map(function (k, i) { return k + ' ' + lg[i].toFixed(1); }).join(', '));

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : checks + ' checks, all passed') + ' (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
