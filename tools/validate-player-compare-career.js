#!/usr/bin/env node
/* Player Comparisons, careers (scripts/player-compare-career.js, HDPlayerCompareCareer). Plays a short
   season with the Play-In through the Finals, then checks:
   - achievements are exactly the league's records: award / All-Star / championship counts are
     HDRetiredPlayers.honors, stat titles its accolades, weekly and monthly honors HDHonors items; franchises
     are the teams in the career stints, in order;
   - career lines are cumulative stint totals, regular season and postseason kept apart (never averaged
     season averages);
   - playoff appearances need a playoff series (a Play-In loser has postseason games but no appearance),
     Finals appearances the Finals, championships the champion's roster;
   - Game Highs are HDGameHighs' cells, and the points high is recounted here from the kept box scores;
   - head-to-head uses only games both played on opposite teams, recounted here from the box scores
     (record, per-game points), teammates' games are counted apart and never as meetings;
   - contracts are HDContracts' figures; rating history is real snapshots plus today, nothing estimated;
   - a retired player resolves (contract status retired, no fabricated numbers);
   - progression: one row per regular season, stint totals ÷ games, the age career stats record, and a
     rating only where a real snapshot (or today, for the season in progress) exists;
   - era context: league pace / TS% are HDLeagueTrends', TS+ = 100 × TS% ÷ league TS%, points per 100
     possessions the Stats section's per-100 row (null when it isn't tracked);
   - nothing writes to the save: it is unchanged after every call.
   node tools/validate-player-compare-career.js */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var G = require(R + '/scripts/game-sim.js');
var Season = require(R + '/scripts/season.js');
var Log = require(R + '/scripts/game-log.js');
var Ret = require(R + '/scripts/retirement.js');
var RP = require(R + '/scripts/retired-players.js');
var Hon = require(R + '/scripts/honors.js');
var K = require(R + '/scripts/contracts.js');
var GH = require(R + '/scripts/game-highs.js');
var Dev = require(R + '/scripts/development.js');
var PC = require(R + '/scripts/player-compare.js');
var C = require(R + '/scripts/player-compare-career.js');

var fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  ok   ' : '  FAIL ') + msg); if (!c) fails++; }
function near(a, b) { return a == null && b == null || (a != null && b != null && Math.abs(a - b) < 1e-9); }

// a short season with the Play-In, so a Play-In loser's postseason games can be told from a playoff appearance
var rules = Object.assign({}, D.DEFAULT_RULES, { seasonGames: 29, divisionGames: 'auto', conferenceGames: 'auto', playoffFormat: 'play-in', seriesLength: 3 });
var save = D.createDynasty({ leagueName: 'Career Check', gmName: 'Career Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'player-compare-career-1', rules: rules }, F, new Date('2026-01-01T00:00:00Z'));
var Y = save.calendar.seasonYear;
var games = save.schedule.seasons[Y].games;
var fs = require('fs'), CACHE = process.env.PCC_CACHE;   // optional: reuse a played season while iterating
if (CACHE && fs.existsSync(CACHE)) save = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
else { G.advanceTo(save, Season.addDays(games[games.length - 1].date, 75)); if (CACHE) fs.writeFileSync(CACHE, JSON.stringify(save)); }
var sea = save.schedule.seasons[Y];
ok(sea.postseason && sea.postseason.champion, 'the season is played through the Finals (champion ' + (sea.postseason && sea.postseason.champion) + ')');
var leaver = save.freeAgents.slice().sort(function (a, b) { return b.age - a.age; })[0];
Ret.retire(save, leaver, save.calendar.currentDate, { seasonYear: Y });
var before = JSON.stringify(save);

var everyone = save.players.concat(save.freeAgents);
var stintsOf = function (id) { return (save.careerStats.players[id] || []); };
var played = everyone.filter(function (p) { return stintsOf(p.id).some(function (s) { return s.competition === 'regular' && s.g > 0; }); });

/* --- achievements -------------------------------------------------------------------- */
var honored = played.filter(function (p) { return Object.keys(RP.honors(save, p.id)).length || Hon.list(save, { playerId: p.id }).length; });
ok(honored.length > 5, honored.length + ' players hold league honors');
var achOk = true, frOk = true;
honored.concat(played.slice(0, 40)).forEach(function (p) {
  var a = C.achievements(save, p.id), h = RP.honors(save, p.id), acc = RP.accolades(save, p.id), byId = {};
  a.rows.forEach(function (r) { byId[r.id] = r; });
  C.AWARD_ROWS.forEach(function (r) {
    var n = 0; r[0].forEach(function (c) { n += (h[c] || []).length; });
    if (byId[r[0][0]].count !== n || byId[r[0][0]].years.length !== n) achOk = false;
  });
  ['pts', 'trb', 'ast', 'stl', 'blk'].forEach(function (k) { if (byId['title-' + k].count !== (acc.titles[k] || []).length) achOk = false; });
  ['POTW', 'POTM', 'ROTM'].forEach(function (t) { if (byId[t].count !== Hon.list(save, { playerId: p.id, type: t }).length) achOk = false; });
  var teams = []; stintsOf(p.id).filter(function (s) { return s.competition !== 'preseason' && s.g > 0; }).forEach(function (s) { if (teams.indexOf(s.teamId) === -1) teams.push(s.teamId); });
  if (a.franchises.map(function (f) { return f.teamId; }).sort().join() !== teams.sort().join()) frOk = false;
});
ok(achOk, 'achievement counts are the league records: awards, All-Star, championships, stat titles, weekly and monthly honors');
ok(frOk, 'franchises are the teams in the career stints');
var gold = C.achievements(save, played[0].id).rows.filter(function (r) { return r.gold; }).map(function (r) { return r.id; }).sort().join();
ok(gold === 'CHAMP,FMVP,MVP', 'gold accents only on championships, Finals MVP and MVP');

/* --- career lines -------------------------------------------------------------------- */
var lineOk = true;
played.forEach(function (p) {
  var c = C.career(save, p.id);
  [['regular', c.regular], ['playoffs', c.postseason]].forEach(function (x) {
    var st = stintsOf(p.id).filter(function (s) { return s.competition === x[0] && s.g > 0; });
    if (!st.length) { if (x[1] !== null) lineOk = false; return; }
    var g = 0, pts = 0; st.forEach(function (s) { g += s.g; pts += s.pts; });
    if (x[1].g !== g || x[1].pts !== pts || !near(x[1].ppg, pts / g)) lineOk = false;
  });
});
ok(lineOk, 'career lines are stint totals ÷ games, regular season and postseason apart (' + played.length + ' players)');

/* --- playoff and Finals appearances, championships ----------------------------------- */
var series = sea.series || [];
var inPlayoffs = {}, inFinals = {}, inPlayIn = {};
series.forEach(function (r) {
  [r.topId, r.bottomId].forEach(function (t) { if (r.round === 'play-in') inPlayIn[t] = true; else inPlayoffs[t] = true; if (r.round === 'finals') inFinals[t] = true; });
});
var apOk = true, piChecked = 0, finOk = true, champOk = true, champIds = Object.keys((RP.championOf(save, Y) || { ids: {} }).ids);
played.forEach(function (p) {
  var c = C.career(save, p.id), post = stintsOf(p.id).filter(function (s) { return s.competition === 'playoffs' && s.g > 0; });
  var want = post.some(function (s) { return inPlayoffs[s.teamId]; }) ? 1 : 0, wantF = post.some(function (s) { return inFinals[s.teamId]; }) ? 1 : 0;
  if (c.playoffs !== want) apOk = false;
  if (c.finals !== wantF) finOk = false;
  if (post.length && !want && post.every(function (s) { return inPlayIn[s.teamId]; })) piChecked++;
  if (c.championships !== (champIds.indexOf(p.id) !== -1 ? 1 : 0)) champOk = false;
});
ok(apOk && piChecked > 0, 'playoff appearances need a playoff series; ' + piChecked + ' Play-In players with postseason games have none');
ok(finOk, 'Finals appearances: players who played postseason games for a finalist');
ok(champOk && champIds.length > 0, 'championships are the champion’s roster (' + champIds.length + ' players)');

/* --- best seasons, milestones, peak ------------------------------------------------- */
var star = save.players.filter(function (p) { return p.teamId; }).sort(function (a, b) { return b.overall - a.overall; })[0];
var cs = C.career(save, star.id);
ok(cs.best.length <= 3 && cs.best.every(function (b) { return b.qualified && b.per != null; }), 'best seasons are qualified seasons with a PER');
ok(cs.milestones.every(function (m) { return cs.regular[m.stat] >= m.value; }), 'milestones are only marks actually passed');
ok(cs.peak.value >= star.overall, 'peak overall is at least today’s rating');

/* --- game highs ---------------------------------------------------------------------- */
var hiOk = true, recOk = true, recounted = 0;
played.slice(0, 60).forEach(function (p) {
  var h = C.highs(save, p.id, { period: 'season', season: Y, comp: 'regular' }), t = GH.playerTable(save, p, 'regular');
  var row = t.rows.filter(function (r) { return r.seasonYear === Y; })[0];
  if (!row) { if (h.games !== 0) hiOk = false; return; }
  Object.keys(row.cells).forEach(function (k) { var a = row.cells[k], b = h.cells[k]; if ((a && a.v) !== (b && b.v)) hiOk = false; });
  // the points high recounted from the kept box scores
  var best = null;
  Object.keys(save.gameLog.games).forEach(function (id) {
    var r = save.gameLog.games[id];
    if (r.seasonYear !== Y || r.phase !== 'regular') return;
    [0, 1].forEach(function (ti) {
      Log.statLines(r, ti).forEach(function (l) { if (l.playerId === p.id) { var pts = 2 * l.fg + l.tp + l.ft; if (best == null || pts > best) best = pts; } });
    });
  });
  if (best != null) { recounted++; if (!h.cells.pts || h.cells.pts.v !== best) recOk = false; }
});
ok(hiOk, 'Game Highs are HDGameHighs’ season cells');
ok(recOk && recounted > 0, 'the points high matches the box scores (' + recounted + ' players recounted)');
var hc = C.highs(save, star.id, { period: 'career', comp: 'regular' });
ok(hc.stats.filter(function (s) { return s.better; }).every(function (s) { return ['mp', 'fga', 'tpa', 'twoa', 'fta', 'tov', 'pf'].indexOf(s.id) === -1; }), 'minutes, attempts, turnovers and fouls are never an advantage');
var ids = []; Object.keys(hc.cells).forEach(function (k) { if (hc.cells[k]) ids = ids.concat(hc.cells[k].ids); });
ok(ids.length && ids.every(function (id) { return !!GH.gameInfo(save, id); }), 'every high links to a real game');

/* --- head-to-head -------------------------------------------------------------------- */
// recount every pair among the top players independently from the box scores
var top = save.players.filter(function (p) { return p.teamId; }).sort(function (a, b) { return b.overall - a.overall; }).slice(0, 12);
var h2hOk = true, pairs = 0, mates = 0;
top.forEach(function (a, i) {
  top.slice(i + 1).forEach(function (b) {
    var n = 0, wa = 0, ptsA = 0, together = 0;
    Object.keys(save.gameLog.games).forEach(function (id) {
      var r = save.gameLog.games[id], sa = null, sb = null, la = null;
      [0, 1].forEach(function (ti) { Log.statLines(r, ti).forEach(function (l) { if (l.playerId === a.id) { sa = ti; la = l; } if (l.playerId === b.id) sb = ti; }); });
      if (sa == null || sb == null) return;
      if (sa === sb) { together++; return; }
      n++; ptsA += 2 * la.fg + la.tp + la.ft; if (r.score[sa] > r.score[1 - sa]) wa++;
    });
    var h = C.headToHead(save, a.id, b.id);
    if (h.count !== n || h.record.a !== wa || h.record.b !== n - wa || h.together !== together || (n && !near(h.lines.a.ppg, ptsA / n))) h2hOk = false;
    if (h.games.some(function (g) { return g.teamA === g.teamB; })) h2hOk = false;
    if (n) pairs++;
    if (together) mates++;
  });
});
ok(h2hOk && pairs > 10, 'head-to-head is recounted from the box scores: opposite teams only, record and per-game points (' + pairs + ' pairs met)');
ok(mates > 0, 'teammates’ shared games are counted apart, never as meetings (' + mates + ' teammate pairs)');
var anyH = C.headToHead(save, top[0].id, top[1].id);
ok(/not record|aren’t on record/.test(anyH.coverage) || anyH.coverage.length > 0, 'head-to-head states its box-score coverage');

/* --- contracts ----------------------------------------------------------------------- */
var kOk = true, checked = 0;
save.players.filter(function (p) { return p.teamId; }).slice(0, 80).forEach(function (p) {
  var c = C.contract(save, p.id), ac = K.activeContract(save, p.id);
  if (c.status !== K.playerStatus(save, p.id)) kOk = false;
  if (!ac) return;
  checked++;
  var yr = K.yearFor(ac, save.calendar.seasonYear);
  if (!c.current || c.contract.total !== K.totalValue(ac) || c.contract.remainingGuaranteed !== K.remainingGuaranteed(ac, save.calendar.seasonYear) || c.contract.years.length !== ac.years.length) kOk = false;
  if (yr && c.contract.salary !== yr.salary) kOk = false;
  if (c.earnings !== K.careerEarnings(save, p.id)) kOk = false;
});
ok(kOk && checked > 20, 'contract figures are HDContracts’ (' + checked + ' active deals)');

/* --- rating history ------------------------------------------------------------------ */
var snapYears = (save.rosterHistory || []).map(function (h) { return h.seasonYear; });
var rhOk = true;
played.slice(0, 60).forEach(function (p) {
  var r = C.ratingHistory(save, p.id), d = Dev.history(save, p.id);
  if (r.length !== d.length) rhOk = false;
  r.forEach(function (x, i) { if (x.ovr !== d[i].ovr || (x.point === 'season' && snapYears.indexOf(x.seasonYear) === -1)) rhOk = false; });
  if (r.filter(function (x) { return x.point === 'now'; }).length !== 1) rhOk = false;
});
ok(rhOk, 'rating history is the season-end snapshots plus today, nothing estimated');

/* --- retired player ------------------------------------------------------------------ */
var rc = C.contract(save, leaver.id), rh = C.ratingHistory(save, leaver.id), rk = C.career(save, leaver.id);
ok(rc.status === 'retired' && !rc.current, 'a retired player’s contract status is retired');
ok(rk && rh.every(function (x) { return x.point === 'season'; }), 'a retired player has no “today” rating point');
ok(C.career(save, 'nobody') === null && C.headToHead(save, 'nobody', star.id).count === 0, 'unknown ids give nothing, never invented rows');

/* --- progression and era context ---------------------------------------------------- */
var LT = require(R + '/scripts/league-trends.js'), LS = require(R + '/scripts/league-stats.js');
var prOk = true, rated = 0, unrated = 0;
played.slice(0, 80).forEach(function (p) {
  var rows = C.progression(save, p.id), reg = stintsOf(p.id).filter(function (s) { return s.competition === 'regular' && s.g > 0; });
  var ys = []; reg.forEach(function (s) { if (ys.indexOf(s.seasonYear) === -1) ys.push(s.seasonYear); });
  if (rows.length !== ys.length) prOk = false;
  var hist = Dev.history(save, p.id);
  rows.forEach(function (r) {
    var st = reg.filter(function (s) { return s.seasonYear === r.seasonYear; }), g = 0, pts = 0;
    st.forEach(function (s) { g += s.g; pts += s.pts; });
    if (r.g !== g || !near(r.ppg, pts / g) || r.age !== st[0].age) prOk = false;
    var real = hist.filter(function (h) { return h.seasonYear === r.seasonYear && (h.point === 'season' || r.seasonYear === save.calendar.seasonYear); })[0];
    if (r.ovr != null) { rated++; if (!real || real.ovr !== r.ovr) prOk = false; } else { unrated++; if (real) prOk = false; }
  });
});
ok(prOk && rated > 0, 'progression rows are stint totals per season with real ratings only (' + rated + ' rated, ' + unrated + ' without a snapshot)');
var lg = {}; LT.seasons(save, 'regular').forEach(function (r) { lg[r.seasonYear] = r.values.perGame; });
var erOk = true, p100 = 0;
played.slice(0, 40).forEach(function (p) {
  C.era(save, p.id).forEach(function (r) {
    var L = lg[r.seasonYear];
    if (!near(r.leaguePace, L.pace) || !near(r.leagueTs, L.ts) || !near(r.tsPlus, r.ts == null ? null : 100 * r.ts / L.ts)) erOk = false;
    var row = LS.table(save, { view: 'players', category: 'traditional', mode: 'per100', year: r.seasonYear, type: 'regular' }).rows.filter(function (x) { return x.id === p.id; })[0];
    var want = row && row.v.pts != null ? row.v.pts : null;
    if (!near(r.pts100, want)) erOk = false;
    if (want != null) p100++;
  });
});
ok(erOk && p100 > 0, 'era context: league pace and TS% from the league trends, TS+ from them, points per 100 from the Stats section');

ok(JSON.stringify(save) === before, 'the save is unchanged after every call');

console.log('\n' + (checks - fails) + '/' + checks + ' checks passed');
process.exit(fails ? 1 : 0);
