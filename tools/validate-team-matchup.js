#!/usr/bin/env node
/* Validates HDTeamMatchup (scripts/team-matchup.js), the pregame matchup analysis, with a real league
   played into the season:
     A fresh dynasty (no games yet): nothing is fabricated — every stat is null, no ranks, no form,
       no leaders, ratings vs results says too early; the header and game still work
     B stats: each team's numbers equal independent sums over its box scores; ranks run 1…N in the
       stat's direction (style stats high → low, never an edge); edges need 0.3 league SD
     C filters: last 5 / 10 / 20, home and road windows and the competition filter pick the right
       games; sample sizes match
     D header: records, home / road, streak and last 10 from the schedule, ranks from the standings,
       the spread is the schedule's own line; game(): the given game or the next meeting
     E form, head-to-head and leaders against the schedule and the season stats
     F availability: an injured player is out (or day-to-day) with the injury's return date and no
       projected minutes; ratings vs results verdicts follow the rank gap
     G analysis: every note names a team in the matchup (or none) and reflects its numbers
     H no side effects: the save is byte-identical and no random numbers are drawn
     I custom league size (teams removed) and game length (10-minute quarters)
     J the stat glossary (every stat defined, lower-is-better and style stats say so) and the
       table sorts (ranks, names, edges, availability; missing values last; input untouched)
   Usage: node tools/validate-team-matchup.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var S = require('../scripts/schedule.js');
var St = require('../scripts/standings.js');
var Log = require('../scripts/game-log.js');
var CS = require('../scripts/career-stats.js');
var Sn = require('../scripts/season.js');
var M = require('../scripts/team-matchup.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function near(a, b, eps) { return a != null && b != null && Math.abs(a - b) <= (eps || 1e-6); }
function row(st, id) { return st.rows.filter(function (r) { return r.id === id; })[0]; }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'Matchup League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'matchup-' + SEED }, F);
var user = base.userTeamId, N = base.teams.length, Y = base.calendar.seasonYear;
console.log('League (seed ' + SEED + ') on ' + base.calendar.currentDate + ', ' + N + ' teams');

function nextOpp(s, tid) {
  return S.teamGames(s, s.calendar.seasonYear, tid).filter(function (g) { return g.status !== 'final' && g.phase === 'regular'; }).sort(function (a, b) { return Sn.compareDates(a.date, b.date); })[0];
}

console.log('A) fresh dynasty: nothing fabricated');
(function () {
  var s = clone(base), g0 = nextOpp(s, user), opp = g0.homeId === user ? g0.awayId : g0.homeId;
  var st = M.stats(s, user, opp, {});
  ok(st && st.rows.length === M.STATS.length && st.rows.every(function (r) { return r.a == null && r.b == null && r.rankA == null && r.edge == null && r.league == null; }), 'no games: every stat, rank and edge is empty (' + st.rows.length + ' stats)');
  ok(st.sample.a.g === 0 && st.sample.b.g === 0, 'sample: 0 games');
  var f = M.form(s, user);
  ok(f.games === 0 && !f.results.length && f.last10 === null && f.streak === null && f.netSeason === null, 'form: no results, no streak');
  var h = M.headToHead(s, user, opp);
  ok(h.season.record.g === 0 && h.last === null && !h.top.length && h.season.meetings.length >= 1 && h.season.meetings.every(function (m) { return m.upcoming; }), 'head-to-head: upcoming meetings only (' + h.season.meetings.length + '), no record');
  var L = M.leaders(s, user);
  ok(L.rows.every(function (r) { return !r.player; }), 'leaders: none');
  var rv = M.ratingsVsResults(s, user);
  ok(rv.early && rv.games === 0 && !rv.rows.length, 'ratings vs results: too early');
  var g = M.game(s, user, opp), hd = M.header(s, g);
  ok(g && g.id === g0.id, 'game(): the next meeting (' + g.id + ')');
  ok(hd && hd.away.record.w === 0 && hd.home.record.l === 0 && hd.spread.text === S.favoriteLine(s, g).text, 'header: 0–0 records and the schedule\'s spread (' + hd.spread.text + ')');
  ok(M.analysis(s, user, opp, g).every(function (n) { return ['ratings', 'bench', 'positions', 'spread', 'injury', 'rest'].indexOf(n.kind) !== -1; }), 'analysis: only rating, roster, rest and spread notes without games');
})();

// play into the season
var s = clone(base);
for (var i = 0; i < 200 && S.record(s, Y, user, 'regular').w + S.record(s, Y, user, 'regular').l < 30; i++) G.advanceDay(s);
console.log('Played to ' + s.calendar.currentDate + ' (' + (Date.now() - t0) / 1000 + 's)');
var g1 = nextOpp(s, user), opp = g1.homeId === user ? g1.awayId : g1.homeId;

// independent per-team sums from the box scores
function finals(tid, phases) {
  return S.teamGames(s, Y, tid).filter(function (g) { return g.status === 'final' && (phases || ['regular']).indexOf(g.phase) !== -1; }).sort(function (a, b) { return Sn.compareDates(a.date, b.date) || String(a.time || '').localeCompare(String(b.time || '')); });
}
function sums(tid, list) {
  var T = { pts: 0, fg: 0, fga: 0, tp: 0, tpa: 0, ft: 0, fta: 0, orb: 0, drb: 0, ast: 0, tov: 0, sec: 0 }, O = clone(T), poss = 0, n = 0;
  list.forEach(function (g) {
    var bx = Log.box(Log.get(s, g.id)), a = bx[0].teamId === tid ? bx[0].totals : bx[1].totals, b = bx[0].teamId === tid ? bx[1].totals : bx[0].totals;
    Object.keys(T).forEach(function (k) { T[k] += a[k] || 0; O[k] += b[k] || 0; });
    poss += CS.possessions(a, b); n++;
  });
  return { T: T, O: O, poss: poss, g: n };
}

console.log('B) stats against the box scores');
(function () {
  var st = M.stats(s, user, opp, {}), A = sums(user, finals(user)), B = sums(opp, finals(opp));
  ok(st.sample.a.g === A.g && A.g >= 30 && st.sample.a.missing === 0, 'sample: ' + A.g + ' games, every box score kept');
  var exp = {
    pts: A.T.pts / A.g, oppPts: A.O.pts / A.g, fgPct: A.T.fg / A.T.fga, tpPct: A.T.tp / A.T.tpa, ftPct: A.T.ft / A.T.fta,
    reb: (A.T.orb + A.T.drb) / A.g, ortg: 100 * A.T.pts / A.poss, drtg: 100 * A.O.pts / A.poss,
    efg: (A.T.fg + 0.5 * A.T.tp) / A.T.fga, ts: A.T.pts / (2 * (A.T.fga + 0.44 * A.T.fta)),
    tovPct: A.T.tov / (A.T.fga + 0.44 * A.T.fta + A.T.tov), orbPct: A.T.orb / (A.T.orb + A.O.drb),
    pace: 48 * A.poss / (A.T.sec / 300)
  };
  var bad = Object.keys(exp).filter(function (k) { return !near(row(st, k).a, exp[k], 1e-9); });
  ok(!bad.length, 'team A: ' + Object.keys(exp).length + ' stats match independent box sums ' + bad.join(','));
  ok(near(row(st, 'pts').b, B.T.pts / B.g, 1e-9) && near(row(st, 'drtg').b, 100 * B.O.pts / B.poss, 1e-9), 'team B too');
  var pace = row(st, 'pace').a;
  ok(pace > 85 && pace < 115, 'pace is per 48 minutes (' + pace.toFixed(1) + ')');
  // ranks against every team's value
  var allBad = [];
  ['pts', 'drtg', 'tov', 'pace', 'tpar'].forEach(function (id) {
    var S2 = M.STATS.filter(function (x) { return x.id === id; })[0];
    var vals = s.teams.map(function (t) { return { id: t.id, v: row(M.stats(s, t.id, user, {}), id).a }; });
    var sorted = vals.slice().sort(function (a, b) { return S2.better === -1 ? a.v - b.v : b.v - a.v; });
    var rA = row(st, id).rankA;
    if (sorted[rA - 1].v !== row(st, id).a) allBad.push(id);
    if (!vals.every(function (x) { var r = row(M.stats(s, x.id, user, {}), id).rankA; return r >= 1 && r <= N; })) allBad.push(id + ' range');
  });
  ok(!allBad.length, 'ranks: 1 = most points / lowest defensive rating / fewest turnovers; style stats high → low ' + allBad.join(','));
  var style = st.rows.filter(function (r) { return r.better === 0; });
  ok(style.map(function (r) { return r.id; }).join() === 'tpa,bench,pace,tpar,astRate,sqFgWo,sqFgOp,sqFgCt,sqFgHc,dtHelp,dtClo' && style.every(function (r) { return r.edge === null; }), 'style stats (3PA, bench, pace, 3PA rate, assisted FG%, opponent FG% by contest level, help rotations, closeouts) never get an edge');
  // edge threshold
  var edgeBad = 0, edges = 0;
  s.teams.forEach(function (t) {
    if (t.id === user) return;
    var x = M.stats(s, user, t.id, {});
    x.rows.forEach(function (r) {
      if (!r.better) return;
      var vals = s.teams.map(function (q) { return row(M.stats(s, q.id, user, {}), r.id).a; }), m = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
      var sd = Math.sqrt(vals.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / vals.length), big = Math.abs(r.a - r.b) >= 0.3 * sd;
      var want = !big ? null : (r.better > 0 ? r.a > r.b : r.a < r.b) ? 'a' : 'b';
      if (want !== r.edge) edgeBad++;
      if (r.edge) edges++;
    });
  });
  ok(!edgeBad && edges > 0, 'edges: the better side when the gap ≥ 0.3 league SD, none otherwise (' + edges + ' edges across the league, ' + edgeBad + ' wrong)');
  ok(near(row(st, 'pts').league, s.teams.reduce(function (a, t) { var q = sums(t.id, finals(t.id)); return a + q.T.pts / q.g; }, 0) / N, 1e-9), 'league column: the mean of every team');
})();

console.log('C) filters');
(function () {
  var all = finals(user);
  [['last5', 5], ['last10', 10], ['last20', 20]].forEach(function (w) {
    var st = M.stats(s, user, opp, { window: w[0] }), A = sums(user, all.slice(-w[1]));
    ok(st.sample.a.g === w[1] && near(row(st, 'pts').a, A.T.pts / A.g, 1e-9) && st.sample.a.w === all.slice(-w[1]).filter(function (g) { return (g.homeId === user ? g.homeScore > g.awayScore : g.awayScore > g.homeScore); }).length, w[0] + ': the last ' + w[1] + ' games, record matches');
  });
  var home = all.filter(function (g) { return g.homeId === user; }), road = all.filter(function (g) { return g.awayId === user; });
  var sh = M.stats(s, user, opp, { window: 'home' }), sa = M.stats(s, user, opp, { window: 'away' });
  ok(sh.sample.a.g === home.length && sa.sample.a.g === road.length && near(row(sh, 'pts').a, sums(user, home).T.pts / home.length, 1e-9), 'home ' + home.length + ' / road ' + road.length + ' splits');
  var post = M.stats(s, user, opp, { competition: 'postseason' }), comb = M.stats(s, user, opp, { competition: 'combined' });
  ok(post.sample.a.g === 0 && row(post, 'pts').a === null && comb.sample.a.g === all.length, 'postseason before the playoffs: no games, no values; combined = regular');
  ok(M.filters(s, { window: 'bogus', competition: 'x' }).window === 'season' && M.filters(s, {}).competition === 'regular', 'unknown filters fall back to the season / regular season');
  ok(M.seasons(s).join() === String(Y), 'seasons with completed games: ' + M.seasons(s).join());
})();

console.log('D) header and game');
(function () {
  var g = M.game(s, user, opp), h = M.header(s, g), sd = St.compute(s, Y), side = h.home.id === user ? h.home : h.away;
  var rec = S.record(s, Y, user, 'regular'), r = sd.teams[user];
  ok(g.id === g1.id && M.game(s, opp, user).id === g1.id, 'game(): the next meeting, either order');
  var later = S.teamGames(s, Y, user).filter(function (x) { return x.status !== 'final' && x.id !== g1.id && (x.homeId === opp || x.awayId === opp); })[0];
  if (later) ok(M.game(s, user, opp, later.id).id === later.id, 'game(): a given later meeting is kept');
  ok(M.game(s, user, opp, finals(user)[0].id).id === g1.id, 'game(): a completed game id falls back to the next meeting');
  ok(side.record.w === rec.w && side.record.l === rec.l && JSON.stringify(side.streak) === JSON.stringify(rec.streak) && JSON.stringify(side.last10) === JSON.stringify(rec.last10), 'record, streak and last 10 from the schedule (' + rec.w + '–' + rec.l + ')');
  ok(JSON.stringify(side.home) === JSON.stringify(r.home) && side.confRank === r.confRank && side.divRank === r.divRank && side.conference && side.division, 'home / road splits and ranks from the standings (' + side.confRank + ' in conference)');
  var conf = sd.conferences.filter(function (c) { return c.id === r.conference; })[0], lead = sd.teams[conf.order[0]];
  ok(side.gamesBack === ((lead.w - r.w) + (r.l - lead.l)) / 2, 'games back from the conference leader (' + side.gamesBack + ')');
  var fav = S.favoriteLine(s, g);
  ok(h.spread.text === fav.text && h.spread.favoriteId === fav.teamId && !h.spread.locked, 'spread: the schedule\'s projected line (' + fav.text + ')');
  ok(h.arena && h.arena.name && h.competition && h.date === g.date && h.time === g.time && h.series === null, 'arena, competition, date, tip-off; no series in the regular season');
  ok(!('winProbability' in h), 'no win probability (the game computes none)');
})();

console.log('E) form, head-to-head, leaders');
(function () {
  var all = finals(user), f = M.form(s, user), last = all.slice(-10);
  var w10 = last.filter(function (g) { return g.homeId === user ? g.homeScore > g.awayScore : g.awayScore > g.homeScore; }).length;
  ok(f.games === all.length && f.results.length === 10 && f.results[0].gameId === all[all.length - 1].id && f.last10.w === w10, 'form: last 10 newest first, ' + f.last10.w + '–' + f.last10.l);
  var rec = S.record(s, Y, user, 'regular');
  ok(f.streak.type === rec.streak.type && f.streak.count === rec.streak.count, 'streak matches the schedule (' + rec.streak.type + rec.streak.count + ')');
  var m10 = last.reduce(function (a, g) { return a + (g.homeId === user ? g.homeScore - g.awayScore : g.awayScore - g.homeScore); }, 0) / 10;
  ok(near(f.margin10, Math.round(m10 * 10) / 10, 1e-9), 'average margin over the last 10 (' + f.margin10 + ')');
  // head-to-head: find a pair that has met
  var met = null;
  all.some(function (g) { var o = g.homeId === user ? g.awayId : g.homeId; met = o; return true; });
  var h = M.headToHead(s, user, met), meet = S.teamGames(s, Y, user).filter(function (g) { return g.status === 'final' && (g.homeId === met || g.awayId === met); });
  var hw = meet.filter(function (g) { return g.homeId === user ? g.homeScore > g.awayScore : g.awayScore > g.homeScore; }).length;
  ok(h.season.record.g === meet.length && h.season.record.w === hw && h.allTime.regular.g === meet.length, 'season series ' + hw + '–' + (meet.length - hw) + ' from the schedule');
  var rev = M.headToHead(s, met, user);
  ok(rev.season.record.w === h.season.record.l && rev.season.record.l === h.season.record.w, 'head-to-head mirrors when the teams swap');
  ok(h.top.length > 0 && h.top.every(function (x, i) { return (i === 0 || x.gameScore <= h.top[i - 1].gameScore) && (x.teamId === user || x.teamId === met); }), 'top performances: from the meetings, best game score first');
  ok(h.last && h.last.gameId === meet[meet.length - 1].id, 'last meeting');
  var L = M.leaders(s, user), pts = L.rows.filter(function (r) { return r.stat === 'pts'; })[0].player;
  ok(pts && s.players.filter(function (p) { return p.id === pts.id; })[0].teamId === user && pts.g >= L.minGames && pts.value > 5, 'points leader on the roster: ' + pts.name + ' ' + pts.value + ' in ' + pts.g + ' games');
  ok(L.rows.map(function (r) { return r.stat; }).join() === 'pts,trb,ast,stl,blk,tp,mp,per,ts,ws48,bpm', 'leader categories: points, rebounds, assists, steals, blocks, 3PM, minutes, PER, TS%, WS/48, BPM');
  ok(L.rows.every(function (r) { return r.top.length <= 3 && r.top.every(function (x, i) { return x.g >= L.minGames && (i === 0 || x.value <= r.top[i - 1].value); }); }), 'top three per category, best first, all qualified');
  var x = clone(s), lead = L.rows[0].top[0], q = x.players.filter(function (p) { return p.id === lead.id; })[0];
  q.injury = { code: 'ankle-sprain', date: x.calendar.currentDate, days: 20, returnDate: Sn.addDays(x.calendar.currentDate, 20) };
  ok(M.leaders(x, user).rows[0].top[0].status === 'out' && lead.status === 'available', 'an injured leader is flagged out');
  var f2 = M.form(s, user), last10 = finals(user).slice(-10);
  ok(near(f2.pts10, Math.round(last10.reduce(function (a, g) { return a + (g.homeId === user ? g.homeScore : g.awayScore); }, 0) / 10 * 10) / 10, 1e-9) &&
    near(f2.opp10, Math.round(last10.reduce(function (a, g) { return a + (g.homeId === user ? g.awayScore : g.homeScore); }, 0) / 10 * 10) / 10, 1e-9), 'recent scoring: ' + f2.pts10 + ' for, ' + f2.opp10 + ' against over the last 10');
  var hh = M.headToHead(s, user, met);
  ok(hh.history.length === hh.allTime.regular.g + hh.allTime.postseason.g + hh.allTime.playin.g && hh.history.every(function (m, i) { return i === 0 || Sn.compareDates(m.date, hh.history[i - 1].date) <= 0; }), 'every meeting on record, newest first (' + hh.history.length + ')');
})();

console.log('F) availability and ratings vs results');
(function () {
  var x = clone(s), g = nextOpp(x, user), av0 = M.availability(x, user, g);
  var star = av0.rows.filter(function (r) { return r.starter; }).sort(function (a, b) { return b.overall - a.overall; })[0];
  var p = x.players.filter(function (q) { return q.id === star.id; })[0];
  p.injury = { code: Object.keys(require('../scripts/injuries.js').CATALOG || { sprain: 1 })[0], date: x.calendar.currentDate, days: 30, returnDate: Sn.addDays(x.calendar.currentDate, 30) };
  var av = M.availability(x, user, g), r = av.rows.filter(function (q) { return q.id === star.id; })[0];
  var notes = M.analysis(x, user, g.homeId === user ? g.awayId : g.homeId, g).filter(function (n) { return n.kind === 'injury'; });
  ok(notes.some(function (n) { return /without their starting (point guard|shooting guard|small forward|power forward|center), /.test(n.text) && n.text.indexOf(star.name) !== -1 && /projects to start\.$/.test(n.text); }), 'a missing starter: named with the position and the projected replacement');
  ok(r.status === 'out' && r.injury.returnDate === p.injury.returnDate && r.minutes === 0 && !r.starter && av.out.some(function (q) { return q.id === star.id; }), 'an injured starter: out until ' + r.injury.returnDate + ', no minutes, not starting');
  var total = av.rows.reduce(function (a, q) { return a + q.minutes; }, 0);
  ok(Math.abs(total - 240) <= av.rows.length, 'projected minutes add up to the game (' + total + ')');
  ok(av.rows.every(function (q) { return q.energy >= 0 && q.energy <= 100 && q.tier; }) && av.energy > 0, 'energy and tier for everyone; rotation energy ' + av.energy);
  var gOpp = g.homeId === user ? g.awayId : g.homeId;
  ok(star.overall < M.CONFIG.injuryOverall || M.analysis(x, user, gOpp, g).some(function (n) { return n.kind === 'injury' && n.teamId === gOpp && n.text.indexOf(star.name) !== -1; }), 'analysis names the injured star (' + star.overall + ' overall; 75+ is called out) as favouring the other side');
  p.injury.returnDate = Sn.addDays(g.date, 2); p.injury.days = Sn.daysBetween(x.calendar.currentDate, p.injury.returnDate);
  ok(M.availability(x, user, g).rows.filter(function (q) { return q.id === star.id; })[0].status === 'day-to-day', 'back two days after game day: day-to-day');
  var rv = M.ratingsVsResults(s, user);
  ok(!rv.early && rv.rows.length === 6, 'ratings vs results: six pairs after ' + rv.games + ' games');
  var gap = Math.max(3, Math.round(N / 3));
  ok(rv.rows.every(function (q) { return q.verdict === (q.statRank <= q.ratingRank - gap ? 'over' : q.statRank >= q.ratingRank + gap ? 'under' : 'expected'); }), 'verdicts follow a ' + gap + '-place rank gap');
})();

console.log('G) analysis');
(function () {
  var bad = 0, kinds = {};
  s.teams.forEach(function (t) {
    if (t.id === user) return;
    var g = M.game(s, user, t.id);
    M.analysis(s, user, t.id, g).forEach(function (n) {
      kinds[n.kind] = (kinds[n.kind] || 0) + 1;
      if (n.teamId !== null && n.teamId !== user && n.teamId !== t.id) bad++;
      if (!n.text || /undefined|NaN|null/.test(n.text)) bad++;
    });
  });
  ok(!bad, 'every note names a team in the matchup (or none) and reads cleanly');
  ok(kinds.ratings > 0 && kinds.spread > 0, 'note kinds across the league: ' + Object.keys(kinds).map(function (k) { return k + ' ' + kinds[k]; }).join(', '));
  var g = M.game(s, user, opp), notes = M.analysis(s, user, opp, g), sp = notes.filter(function (n) { return n.kind === 'spread'; })[0];
  ok(sp && sp.teamId === S.favoriteLine(s, g).teamId, 'the spread note favours the schedule\'s favourite');
})();

console.log('H) no side effects');
(function () {
  var x = clone(s), before = JSON.stringify(x), drew = 0, rnd = Math.random;
  Math.random = function () { drew++; return rnd(); };
  x.teams.slice(0, 8).forEach(function (t) {
    if (t.id === user) return;
    var g = M.game(x, user, t.id);
    M.header(x, g); M.analysis(x, user, t.id, g); M.headToHead(x, user, t.id); M.availability(x, t.id, g); M.leaders(x, t.id); M.form(x, t.id);
    M.WINDOWS.forEach(function (w) { M.COMPETITIONS.forEach(function (c) { M.stats(x, user, t.id, { window: w.id, competition: c.id }); M.ratingsVsResults(x, t.id, { window: w.id, competition: c.id }); }); });
  });
  Math.random = rnd;
  ok(JSON.stringify(x) === before, 'the save is byte-identical afterwards');
  ok(drew === 0, 'no random numbers drawn (' + drew + ')');
  // the cache doesn't serve another save's numbers
  var y = clone(s); y.id = 'other-dynasty';
  var st1 = M.stats(s, user, opp, {}), st2 = M.stats(y, user, opp, {});
  ok(near(row(st1, 'pts').a, row(st2, 'pts').a, 1e-9) && st1 !== st2, 'a second save with the same games gives the same numbers');
})();

console.log('I) league size and game length');
(function () {
  var x = clone(s), keep = x.teams.slice(0, 20).map(function (t) { return t.id; });
  if (keep.indexOf(user) === -1) keep[0] = user;
  if (keep.indexOf(opp) === -1) keep[1] = opp;
  x.teams = x.teams.filter(function (t) { return keep.indexOf(t.id) !== -1; });
  var st = M.stats(x, user, opp, {});
  ok(st.teams === 20 && st.rows.every(function (r) { return r.rankA == null || (r.rankA >= 1 && r.rankA <= 20); }), '20-team league: ranks out of 20');
  // 40-minute games: pace stays per 48 minutes
  var y = clone(base); y.league.rules.quarterMinutes = 10;
  for (var k = 0; k < 40 && S.record(y, Y, user, 'regular').w + S.record(y, Y, user, 'regular').l < 6; k++) G.advanceDay(y);
  var gy = nextOpp(y, user), oy = gy.homeId === user ? gy.awayId : gy.homeId, sy = M.stats(y, user, oy, {});
  var list = S.teamGames(y, Y, user).filter(function (g) { return g.status === 'final' && g.phase === 'regular'; }), sec = 0, poss = 0;
  list.forEach(function (g) { var bx = Log.box(Log.get(y, g.id)), a = bx[0].teamId === user ? bx[0].totals : bx[1].totals, b = bx[0].teamId === user ? bx[1].totals : bx[0].totals; sec += a.sec; poss += CS.possessions(a, b); });
  ok(near(row(sy, 'pace').a, 48 * poss / (sec / 300), 1e-9) && row(sy, 'pace').a > 85 && row(sy, 'pace').a < 115, '40-minute games: pace still per 48 (' + row(sy, 'pace').a.toFixed(1) + ' over ' + list.length + ' games)');
  ok(row(sy, 'pts').a < row(M.stats(s, user, opp, {}), 'pts').a, 'points per game reflect the shorter games');
  var avy = M.availability(y, user, gy), tot = avy.rows.reduce(function (a, q) { return a + q.minutes; }, 0);
  ok(Math.abs(tot - 200) <= avy.rows.length && avy.rows.every(function (q) { return q.minutes <= 40; }), 'projected minutes: a 200-minute pool (' + tot + ')');
})();

console.log('J) stat glossary and table sorting');
(function () {
  var ids = M.STATS.map(function (x) { return x.id; }).concat(M.LEADER_STATS.map(function (x) { return x.id; }), ['energy', 'minutes', 'starter']);
  var missing = ids.filter(function (id) { return !M.define(id); });
  ok(!missing.length, 'every stat, leader category and availability column has a definition' + (missing.length ? ' (missing ' + missing.join(', ') + ')' : ''));
  ok(M.define('nope') === null && M.define(null) === null, 'an unknown id has no definition');
  ok(M.STATS.filter(function (x) { return x.better === -1; }).every(function (x) { return /Lower is better/.test(M.define(x.id)); }), 'every lower-is-better stat says so');
  ok(M.STATS.filter(function (x) { return x.better === 0; }).every(function (x) { return /style stat/i.test(M.define(x.id)); }), 'every style stat says so');
  var st = M.stats(s, user, opp, {}), trad = st.rows.filter(function (r) { return r.group === 'traditional'; });
  var before = JSON.stringify(trad);
  ok(JSON.stringify(M.sortStats(trad, null)) === before && JSON.stringify(M.sortStats(trad, { key: 'order', dir: 1 })) === before, 'default order is the table’s own');
  ok(JSON.stringify(trad) === before, 'sorting never changes the rows it was given');
  function ranksOk(list, k, dir) {
    var v = list.map(function (r) { return r[k]; }), seenNull = false;
    for (var i = 0; i < v.length; i++) { if (v[i] == null) { seenNull = true; continue; } if (seenNull) return false; if (i && v[i - 1] != null && (v[i] - v[i - 1]) * dir < 0) return false; }
    return true;
  }
  ok(ranksOk(M.sortStats(trad, { key: 'rankA', dir: 1 }), 'rankA', 1) && ranksOk(M.sortStats(trad, { key: 'rankA', dir: -1 }), 'rankA', -1), 'sort by Team A rank, both ways, missing ranks last');
  ok(ranksOk(M.sortStats(trad, { key: 'rankB', dir: 1 }), 'rankB', 1), 'sort by Team B rank');
  var lab = M.sortStats(trad, { key: 'label', dir: 1 }).map(function (r) { return r.label.toLowerCase(); });
  ok(lab.every(function (x, i) { return !i || lab[i - 1] <= x; }), 'sort by stat name A–Z');
  var adv = st.rows.filter(function (r) { return r.group === 'advanced'; }), byEdge = M.sortStats(adv, { key: 'edge', dir: 1 });
  function ev(r) { return !r.better ? 9 : r.edge === 'a' ? 0 : r.edge === 'b' ? 2 : 1; }
  var e = byEdge.map(ev);
  ok(e.every(function (x, i) { return !i || e[i - 1] <= x; }) && byEdge.length === adv.length, 'sort by edge: Team A’s edges, then even, then Team B’s, style stats last');
  var e2 = M.sortStats(adv, { key: 'edge', dir: -1 }).map(ev), styled = e2.filter(function (x) { return x === 9; }).length;
  ok(e2.slice(0, e2.length - styled).every(function (x, i, a) { return !i || a[i - 1] >= x; }) && e2.slice(e2.length - styled).every(function (x) { return x === 9; }), 'reversed edge order keeps style stats last');
  var av = M.availability(s, user, nextOpp(s, user)).rows;
  ok(JSON.stringify(M.sortAvailability(av, null)) === JSON.stringify(av), 'availability default order is the model’s (projected minutes)');
  var en = M.sortAvailability(av, { key: 'energy', dir: 1 }).map(function (r) { return r.energy; });
  ok(en.every(function (x, i) { return !i || en[i - 1] >= x; }), 'availability by energy: most rested first');
  var so = M.sortAvailability(av, { key: 'status', dir: 1 }).map(function (r) { return { available: 0, 'day-to-day': 1, out: 2 }[r.status]; });
  ok(so.every(function (x, i) { return !i || so[i - 1] <= x; }), 'availability by status: available, day-to-day, out');
  var sl = M.sortAvailability(av, { key: 'starter', dir: 1 }).slice(0, 5).map(function (r) { return r.starter; });
  ok(sl.join() === 'PG,SG,SF,PF,C' || sl.filter(Boolean).length < 5, 'availability by starter: PG … C first (' + sl.join(' ') + ')');
  var nm = M.sortAvailability(av, { key: 'name', dir: -1 }).map(function (r) { return r.name.toLowerCase(); });
  ok(nm.every(function (x, i) { return !i || nm[i - 1] >= x; }) && nm.length === av.length, 'availability by name, Z–A');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
process.exit(fails ? 1 : 0);
