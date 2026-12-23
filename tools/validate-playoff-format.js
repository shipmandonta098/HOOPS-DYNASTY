#!/usr/bin/env node
/* Dev tool: playoff format settings (scripts/playoff-format.js and the postseason it drives in
   scripts/schedule.js, scripts/standings.js and scripts/playoffs.js).
     A  structure: bracket positions, byes, play-in seeds, round names, home patterns, wins
     B  validation: rules and league compatibility (clear messages, nothing corrected silently)
     C  full postseasons across formats: the real series follow the settings (round counts, byes,
        play-in, fixed vs reseeded pairings, series lengths, early finish, home court, Finals)
     D  projected bracket and standings indicators
     E  saves: the schema 53 migration and seasons generated before keep their format
     F  rule timing: preseason applies, in season waits for next season, past seasons keep theirs
     G  news and history over a real season (league-wide, byes, play-in, reseeding): clinch and
        play-in stories by pool, the byes and reseeding stories, no duplicates; byes count as
        appearances (not series wins), play-in losers don't, no conference titles league-wide
     node tools/validate-playoff-format.js */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var S = require('../scripts/schedule.js');
var ST = require('../scripts/standings.js');
var P = require('../scripts/playoffs.js');
var PF = require('../scripts/playoff-format.js');
var T = require('../scripts/teams.js');
var Gs = require('../scripts/game-sim.js');

var fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
function json(x) { return JSON.stringify(x); }
function rngFor(seed) { var x = seed >>> 0; return function () { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }
function play(save, g, r) {
  var h = 95 + Math.floor(r() * 30), a = 95 + Math.floor(r() * 30);
  if (a === h) h++;
  var res = S.recordResult(save, g.id, { awayScore: a, homeScore: h });
  if (!res.recorded) throw new Error('not recorded ' + g.id + ' ' + res.reason);
}
function rules(x) { return Object.assign({}, D.DEFAULT_RULES, x); }
function make(r, teams) {
  return D.createDynasty({ leagueName: 'Format League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001', rules: r, teams: teams }, F);
}
function nextPost(s) {
  return s.games.filter(function (g) { return g.phase !== 'regular' && g.phase !== 'preseason' && g.status === 'scheduled'; })
    .sort(function (a, c) { return a.date < c.date ? -1 : a.date > c.date ? 1 : a.time < c.time ? -1 : a.id < c.id ? -1 : 1; })[0];
}

/* --- A: structure ------------------------------------------------------------------------- */
console.log('A  structure');
var league = T.defaultLeague();
ok(json(PF.seedOrder(16)) === json([1, 16, 8, 9, 4, 13, 5, 12, 2, 15, 7, 10, 3, 14, 6, 11]), 'league-wide 16 bracket order 1v16, 8v9, 4v13, 5v12, 2v15, 7v10, 3v14, 6v11');
ok(json(PF.roundNames(4, true)) === json(['First Round', 'Conference Semifinals', 'Conference Finals', 'League Finals']), 'conference 4-round names');
ok(json(PF.roundNames(4, false)) === json(['First Round', 'Quarterfinals', 'Semifinals', 'League Finals']), 'league-wide 4-round names');
ok(PF.roundNames(5, false).indexOf('Conference Finals') === -1 && PF.roundNames(3, false).indexOf('Conference Finals') === -1, 'no Conference Finals in a league-wide bracket');
ok(json(PF.roundNames(6, true)) === json(['First Round', 'Second Round', 'Third Round', 'Conference Semifinals', 'Conference Finals', 'League Finals']), 'six rounds: generic early rounds');
ok(json(PF.roundNames(1, true)) === json(['League Finals']), 'one round: League Finals');
[[1, 1], [3, 2], [5, 3], [7, 4], [9, 5], [11, 6]].forEach(function (x) { ok(PF.winsNeeded(x[0]) === x[1], 'best of ' + x[0] + ' needs ' + x[1]); });
var HP = { 1: 'H', 3: 'HAH', 5: 'HHAAH', 7: 'HHAAHAH', 9: 'HHAAHAHAH' };
Object.keys(HP).forEach(function (n) { ok(PF.homePattern(Number(n)).map(function (x) { return x ? 'H' : 'A'; }).join('') === HP[n], 'home pattern best of ' + n + ' = ' + HP[n]); });
ok(PF.homePattern(3, true).join('') === '110', 'seasons generated before keep H-H-A for best of 3');

function st(r, teams) { return PF.structure(rules(r), teams || league); }
var d = st({});
ok(d.valid && d.positions === 16 && d.bracketTeams === 16 && d.participants === 16 && d.playInTeams === 0 && d.pools.length === 2, 'default: 16 places, 16 teams, by conference');
ok(d.wins.min === 16 && d.maxGames === 28, 'default: 16 wins for a title, at most 28 games');
var pi = st({ playoffPlayIn: 'on' });
ok(pi.valid && pi.bracketTeams === 16 && pi.direct === 12 && pi.playInTeams === 8 && pi.participants === 20, 'play-in: 12 direct + 8 play-in = 20 participants, 16 in the bracket');
ok(json(pi.pools[0].playIn) === json([7, 8, 9, 10]), 'play-in: seeds 7–10 per conference');
var lw = st({ playoffPlayIn: 'on', playoffSplit: 'off' });
ok(lw.valid && json(lw.pools[0].playIn) === json([15, 16, 17, 18]) && lw.direct === 14 && lw.participants === 18, 'league-wide 16 with play-in: seeds 15–18');
var lw8 = st({ playoffRounds: 3, playoffSeries: '7,7,7', playoffPlayIn: 'on', playoffSplit: 'off' });
ok(lw8.valid && json(lw8.pools[0].playIn) === json([7, 8, 9, 10]), 'league-wide 8 with play-in: seeds 7–10');
var cb = st({ playoffRounds: 3, playoffSeries: '7,7,7', playoffByes: 2 });
ok(cb.valid && cb.pools.every(function (p) { return p.positions === 4 && p.byes === 1 && p.qualifiers === 3; }) && cb.bracketTeams === 6, '8 places, 2 byes: 3 per conference, one bye each');
ok(cb.wins.min === 12 && cb.wins.withBye === 8, 'min wins with and without a bye');
ok(st({ playoffByes: 3 }).errors.some(function (e) { return e.key === 'playoffByes' && /even/.test(e.text); }), 'odd byes split by conference: rejected');
ok(st({ playoffByes: 8 }).errors.some(function (e) { return e.key === 'playoffByes'; }), 'byes leaving a round without games: rejected');
ok(st({ playoffByes: 6 }).valid && st({ playoffByes: 6 }).pools[0].qualifiers === 5, 'three byes a conference in an 8-place half: valid (one first-round game)');
ok(st({ playoffByes: -2 }).errors.some(function (e) { return e.key === 'playoffByes'; }) && st({ playoffByes: 1.5, playoffSplit: 'off' }).errors.some(function (e) { return e.key === 'playoffByes'; }), 'negative / non-integer byes: rejected');
var bp = st({ playoffByes: 6, playoffPlayIn: 'on' });
ok(bp.valid && bp.pools[0].byes <= bp.pools[0].direct, 'with the play-in, byes only ever reach direct qualifiers (the bye limit keeps them above the play-in seeds)');
ok(st({ playoffByes: 4, playoffPlayIn: 'on' }).valid, 'byes to direct qualifiers only with the play-in: valid');
ok(st({ playoffSeries: '7,7,8,7' }).errors.some(function (e) { return e.key === 'playoffSeries'; }), 'even series length: rejected');
ok(st({ playoffRounds: 5, playoffSeries: '7,7,7,7,7' }).errors.some(function (e) { return e.key === 'playoffSplit' && e.text.indexOf(PF.UNAVAILABLE) === 0; }), '32 places by conference in a 15/15 league: unavailable, with the explanation');
ok(st({ playoffRounds: 5, playoffSeries: '7,7,7,7,7', playoffSplit: 'off' }).errors.some(function (e) { return e.key === 'playoffRounds' && /30 teams/.test(e.text); }), 'league-wide 32 places in a 30-team league: too many participants');
ok(st({ playoffRounds: 5, playoffSeries: '7,7,7,7,7', playoffSplit: 'off', playoffByes: 4 }).valid, 'league-wide 32 places with 4 byes (28 teams): valid');
ok(st({ playoffRounds: 5, playoffSeries: '7,7,7,7,7', playoffSplit: 'off', playoffByes: 2, playoffPlayIn: 'on' }).errors.length > 0, 'league-wide 30 + play-in in a 30-team league: not enough teams');
var uneven = league.map(function (t) { return Object.assign({}, t); });
var moved = uneven.filter(function (t) { return t.conference === 'east'; }).slice(0, 2);
moved.forEach(function (t) { t.conference = 'west'; });
ok(st({}, uneven).valid, 'uneven conferences (13 / 17) that can fill their halves: valid');
ok(!st({ playoffPlayIn: 'on', playoffRounds: 5, playoffSeries: '7,7,7,7,7', playoffByes: 2 }, uneven).valid, 'uneven conferences short of a half: invalid');
var three = league.map(function (t, i) { return Object.assign({}, t, { conference: i < 10 ? 'east' : i < 20 ? 'west' : 'north' }); });
ok(st({}, three).errors.some(function (e) { return e.key === 'playoffSplit'; }) && st({ playoffSplit: 'off' }, three).valid, 'three conferences: conference playoffs unavailable, league-wide works');
var none = league.map(function (t) { return Object.assign({}, t, { conference: null }); });
ok(!st({}, none).valid && st({ playoffSplit: 'off' }, none).valid, 'no conferences: league-wide only');
ok(st({ playoffRounds: 1, playoffSeries: '7' }).valid && st({ playoffRounds: 1, playoffSeries: '7' }).bracketTeams === 2, 'one round: the conference champions (top seeds) meet');
ok(!st({ playoffRounds: 1, playoffSeries: '7', playoffPlayIn: 'on' }).valid, 'one round with a play-in by conference: invalid');
ok(S.postseasonEnd({ playoffStart: '2026-04-18' }, rules({})) === '2026-06-16' && S.postseasonEnd({ playoffStart: '2026-04-18' }, rules({ playoffSeries: '1,1,1,1' })) === '2026-04-25', 'postseason window follows series lengths');

/* --- B: rule validation --------------------------------------------------------------------- */
console.log('B  validation');
var v = D.validateRules(D.DEFAULT_RULES);
ok(v.valid && v.values.playoffRounds === 4 && v.values.playoffSeries === '7,7,7,7' && v.values.playoffByes === 0 && v.values.playoffPlayIn === 'off' && v.values.playoffSplit === 'on' && v.values.playoffReseed === 'off', 'defaults: 4 rounds of best of 7, no byes, no play-in, by conference, fixed');
ok(D.validateRules(rules({ playoffSeries: '7,7,6,7' })).errors.playoffSeries, 'even length rejected');
ok(D.validateRules(rules({ playoffSeries: '7,7,7' })).errors.playoffSeries, 'a missing round length rejected');
ok(D.validateRules(rules({ playoffSeries: '7,x,7,7' })).errors.playoffSeries, 'non-numeric length rejected');
ok(D.validateRules(rules({ playoffByes: -1 })).errors.playoffByes, 'negative byes rejected');
ok(D.validateRules(rules({ playoffRounds: 9, playoffSeries: '7,7,7,7,7,7,7,7,7' })).errors.playoffRounds, 'too many rounds rejected');
ok(D.validateRules(rules({ playoffPlayIn: 'maybe' })).errors.playoffPlayIn, 'unknown play-in value rejected');
var lg = D.validateRules({ playoffFormat: 'play-in', seriesLength: 5 }).values;
ok(lg.playoffRounds === 4 && lg.playoffSeries === '5,5,5,5' && lg.playoffPlayIn === 'on', 'pre-settings format inputs map to the rules');
ok(D.validateRules({ playoffFormat: 'eight' }).values.playoffRounds === 3, '8-team format = 3 rounds');
ok(D.rulesSummary(rules({ playoffPlayIn: 'on' })).playoffs === '16 teams + play-in, 4 rounds (best of 7 each)', 'rules summary: ' + D.rulesSummary(rules({ playoffPlayIn: 'on' })).playoffs);
ok(/best of 5-7-7-7/.test(D.playoffSummaryText(rules({ playoffSeries: '5,7,7,7', playoffSplit: 'off', playoffReseed: 'on' }))), 'mixed lengths summary');
var thrown = null;
try { make(rules({ playoffRounds: 5, playoffSeries: '7,7,7,7,7' })); } catch (e) { thrown = e.message; }
ok(thrown && /Conference-based playoffs are unavailable/.test(thrown), 'New Dynasty: an incompatible format is refused');
ok(!!make(rules({ playoffRounds: 5, playoffSeries: '7,7,7,7,7', playoffSplit: 'off', playoffByes: 4 })), 'New Dynasty: a compatible custom format applies immediately');

/* --- C: full postseasons -------------------------------------------------------------------- */
console.log('C  full postseasons');
function seasonThrough(save, r) {
  var Y = save.calendar.seasonYear, s = S.season(save, Y);
  s.games.filter(function (g) { return g.phase === 'regular'; }).forEach(function (g) { if (g.status !== 'final') play(save, g, r); });
  Gs.updatePhase(save);
  return s;
}
function runPost(name, r0, teams, extra) {
  var save = make(rules(r0), teams), Y = save.calendar.seasonYear, s = S.season(save, Y), r = rngFor(name.length * 131 + 7);
  var f = PF.ofSeason(s), x = PF.structure(rules(r0), save.teams);
  ok(json(s.config.playoff) === json(PF.snapshot(rules(r0))), name + ': the season stores its playoff rules');
  // projected bracket mid-season creates nothing
  var reg = s.games.filter(function (g) { return g.phase === 'regular'; });
  reg.slice(0, Math.floor(reg.length / 2)).forEach(function (g) { play(save, g, r); });
  var b = P.bracket(save, Y), n0 = s.games.length;
  ok(b.mode === 'projected' && s.series.length === 0 && s.games.length === n0, name + ': projected bracket, no series made');
  var byeSlots = P.slots(b).filter(function (sl) { return sl.bye; });
  ok(byeSlots.length === x.byes && byeSlots.every(function (sl) { return sl.top && !sl.seriesId && sl.top.wins === null && /First-Round Bye/.test(sl.summary); }), name + ': ' + x.byes + ' projected byes shown as byes, not games');
  var stand = ST.compute(save, Y);
  var pools = x.split ? stand.conferences : [stand.league];
  pools.forEach(function (pl) {
    var rows = pl.order.map(function (id) { return stand.teams[id]; });
    ok(rows.filter(function (q) { return q.bye; }).length === x.pools[0].byes && rows.slice(0, x.pools[0].byes).every(function (q) { return q.bye; }), name + ': bye marks on the top ' + x.pools[0].byes + ' (' + (pl.id || 'league') + ')');
    ok(rows.filter(function (q) { return q.seedStatus === 'auto'; }).length === x.pools[0].direct && rows.filter(function (q) { return q.seedStatus === 'play-in'; }).length === (f.playIn ? 4 : 0), name + ': direct / play-in lines');
  });
  // the regular season ends: official postseason
  seasonThrough(save, r);
  ok(!!s.postseason, name + ': postseason generated');
  if (!s.postseason) return null;
  var poolIds = Object.keys(s.postseason.seeds);
  ok(poolIds.length === (f.split ? 2 : 1), name + ': ' + poolIds.length + ' qualification pool(s)');
  poolIds.forEach(function (p) {
    var order = ST.poolOrder(save, Y, p);
    ok(json(s.postseason.seeds[p]) === json(order.slice(0, x.pools[0].need)), name + ': ' + p + ' seeds from the standings');
  });
  // play everything, one game at a time
  var guard = 0, maxDate = null;
  while (!s.postseason.champion && guard++ < 5000) {
    var g = nextPost(s);
    if (!g) { ok(false, name + ': postseason stalled'); break; }
    play(save, g, r);
  }
  Gs.updatePhase(save);
  var series = s.series, Q = x.pools[0].qualifiers;
  // play-in
  if (f.playIn) poolIds.forEach(function (p) {
    var pis = series.filter(function (q) { return q.conference === p && q.round === 'play-in'; });
    ok(pis.length === 3 && pis.every(function (q) { return q.length === 1; }), name + ': ' + p + ' three single-game play-in games');
    var a = pis.filter(function (q) { return /-PI78$/.test(q.id); })[0], c = pis.filter(function (q) { return /-PI910$/.test(q.id); })[0], e = pis.filter(function (q) { return /-PI8$/.test(q.id); })[0];
    ok(a.topSeed === Q - 1 && a.bottomSeed === Q && c.topSeed === Q + 1 && c.bottomSeed === Q + 2, name + ': play-in seeds ' + (Q - 1) + '–' + (Q + 2));
    var seeds = s.postseason.seeds[p];
    ok(seeds.length === Q && seeds[Q - 2] === a.winnerId && seeds[Q - 1] === e.winnerId, name + ': play-in winners become seeds ' + (Q - 1) + ' and ' + Q);
    var out910 = c.winnerId === c.topId ? c.bottomId : c.topId;
    ok(!series.some(function (q) { return q.round !== 'play-in' && (q.topId === out910 || q.bottomId === out910); }), name + ': the lower play-in game loser is out');
    ok(s.games.filter(function (gg) { return gg.seriesId && /-PI/.test(gg.seriesId); }).every(function (gg) { return gg.phase === 'play-in'; }), name + ': play-in games are their own phase (separate stats)');
  });
  // each pool round
  var R = f.rounds - 1;
  poolIds.forEach(function (p) {
    var seeds = s.postseason.seeds[p], b0 = x.pools[0].byes;
    var r1 = series.filter(function (q) { return q.conference === p && q.round === 1; });
    ok(R === 0 || r1.length === (x.pools[0].positions - 2 * b0) / 2, name + ': ' + p + ' first round has ' + r1.length + ' series');
    for (var i = 0; i < b0; i++) ok(!r1.some(function (q) { return q.topId === seeds[i] || q.bottomId === seeds[i]; }), name + ': seed ' + (i + 1) + ' has a bye (no first-round series)');
    if (b0 && R > 1) {
      var r2 = series.filter(function (q) { return q.conference === p && q.round === 2; });
      for (var j = 0; j < b0; j++) ok(r2.some(function (q) { return q.topId === seeds[j] || q.bottomId === seeds[j]; }), name + ': bye seed ' + (j + 1) + ' plays in round 2');
    }
    r1.forEach(function (q) { ok(q.topSeed + q.bottomSeed === x.pools[0].positions + 1, name + ': first-round pairing ' + q.topSeed + 'v' + q.bottomSeed); });
    for (var rr = 2; rr <= R; rr++) {
      var cur = series.filter(function (q) { return q.conference === p && q.round === rr; });
      ok(cur.length === x.pools[0].positions / Math.pow(2, rr), name + ': ' + p + ' round ' + rr + ' has ' + cur.length + ' series');
      var prevW = series.filter(function (q) { return q.conference === p && q.round === rr - 1; }).map(function (q) { return q.winnerId; });
      if (rr === 2) for (var k = 0; k < b0; k++) prevW.push(seeds[k]);
      var inRound = []; cur.forEach(function (q) { inRound.push(q.topId, q.bottomId); });
      ok(json(inRound.slice().sort()) === json(prevW.slice().sort()), name + ': round ' + rr + ' = the winners (and byes) of the round before');
      var seedOf = function (id) { return seeds.indexOf(id) + 1; };
      cur.forEach(function (q) { ok(seedOf(q.topId) < seedOf(q.bottomId), name + ': higher seed has home court in round ' + rr); });
      if (f.reseed) {
        var al = inRound.map(seedOf).sort(function (u, w) { return u - w; });
        var want = []; for (var z = 0; z < al.length / 2; z++) want.push(al[z] + 'v' + al[al.length - 1 - z]);
        ok(json(cur.map(function (q) { return seedOf(q.topId) + 'v' + seedOf(q.bottomId); }).sort()) === json(want.sort()), name + ': reseeded round ' + rr + ' pairs highest with lowest');
      } else {
        // fixed: the bracket path (the best seed that can reach each slot)
        var tree = S.bracketTree(x.pools[0].positions)[rr - 1];
        cur.forEach(function (q) { ok(tree.some(function (sl) { return q.id === 's' + Y + '-' + p + '-R' + rr + '-' + sl.n; }), name + ': fixed bracket slot ' + q.id); });
      }
    }
  });
  // every series: length by round, early finish, home pattern, never past a decided series
  series.forEach(function (q) {
    var len = q.round === 'play-in' ? 1 : q.round === 'finals' ? f.series[f.rounds - 1] : f.series[q.round - 1];
    ok(q.length === len && q.needed === PF.winsNeeded(len), name + ': ' + q.id + ' best of ' + q.length);
    ok(q.winnerId && q.wins[q.winnerId] === q.needed && q.wins[q.winnerId === q.topId ? q.bottomId : q.topId] < q.needed, name + ': ' + q.id + ' winner has exactly the needed wins');
    var gs = q.games.map(function (id) { return S.get(save, id); });
    var finals = gs.filter(function (gg) { return gg.status === 'final'; });
    ok(finals.length === q.wins[q.topId] + q.wins[q.bottomId] && gs.filter(function (gg) { return gg.status === 'canceled'; }).length === q.length - finals.length, name + ': ' + q.id + ' ends when clinched (no extra games)');
    var pat = PF.homePattern(q.length);
    ok(gs.every(function (gg, i) { return (gg.homeId === q.topId) === (pat[i] === 1); }), name + ': ' + q.id + ' home pattern');
    var lastG = finals.map(function (gg) { return gg.date; }).sort().pop();
    if (!maxDate || lastG > maxDate) maxDate = lastG;
  });
  var fin = series.filter(function (q) { return q.round === 'finals'; });
  ok(fin.length === 1 && fin[0].winnerId === s.postseason.champion, name + ': one League Finals, its winner is the champion');
  if (fin.length) {
    var lo = ST.leagueOrder(save, Y);
    ok(lo.indexOf(fin[0].topId) < lo.indexOf(fin[0].bottomId), name + ': Finals home court by regular-season record and tiebreakers');
    var fg = S.get(save, fin[0].games[0]);
    ok(/^Finals/.test(S.roundName(fg, s)), name + ': Finals game named');
  }
  ok(maxDate <= S.postseasonEnd(s.calendar, rules(r0)), name + ': postseason within its projected window (' + maxDate + ')');
  // champion's wins: no 16-win assumption
  var champWins = series.filter(function (q) { return q.round !== 'play-in' && q.winnerId === s.postseason.champion; }).reduce(function (a2, q) { return a2 + q.needed; }, 0);
  ok(champWins >= x.wins.withBye || champWins === x.wins.min, name + ': champion won ' + champWins + ' games (' + x.wins.min + (x.wins.withBye != null ? ' / ' + x.wins.withBye + ' with a bye' : '') + ')');
  // bracket model
  b = P.bracket(save, Y);
  ok(b.mode === 'official' && b.champion && b.champion.side.teamId === s.postseason.champion, name + ': official bracket shows the champion');
  ok(P.slots(b).filter(function (sl) { return sl.bye; }).every(function (sl) { return !sl.seriesId && sl.top.result === null && sl.top.wins === null; }), name + ': byes are no series, no win');
  ok(P.slots(b).filter(function (sl) { return sl.seriesId; }).length === series.length, name + ': every series has a bracket slot');
  ok(json(b.roundNames) === json(PF.roundNames(f.rounds, f.split)), name + ': round names ' + b.roundNames.join(' · '));
  var g1 = s.games.filter(function (gg) { return gg.round === 1 && gg.status === 'final'; })[0];
  if (g1) ok(S.roundName(g1, s).indexOf(b.roundNames[0]) !== -1 || /Conference/.test(S.roundName(g1, s)), name + ': game round name ' + S.roundName(g1, s));
  if (extra) extra(save, s, b);
  // save / load
  var copy = JSON.parse(JSON.stringify(save));
  ok(json(P.bracket(copy, Y)) === json(b), name + ': bracket survives a save / load');
  return save;
}
runPost('default', {});
runPost('mixed lengths', { playoffSeries: '3,5,7,9' });
runPost('single elimination', { playoffSeries: '1,1,1,1' });
runPost('small bracket', { playoffRounds: 2, playoffSeries: '5,7' });
runPost('one round', { playoffRounds: 1, playoffSeries: '7' });
runPost('expanded league-wide 32 with byes', { playoffRounds: 5, playoffSeries: '3,5,7,7,7', playoffSplit: 'off', playoffByes: 4 });
runPost('conference byes', { playoffRounds: 3, playoffSeries: '7,7,7', playoffByes: 2 });
runPost('league-wide byes', { playoffSplit: 'off', playoffByes: 2 });
runPost('play-in', { playoffPlayIn: 'on' });
runPost('league-wide play-in', { playoffPlayIn: 'on', playoffSplit: 'off' }, null, function (save, s) {
  ok(s.postseason.seeds.league.length === 16, 'league-wide play-in: 16 bracket seeds');
});
runPost('play-in with byes', { playoffPlayIn: 'on', playoffByes: 4 });
runPost('reseed by conference', { playoffReseed: 'on', playoffSeries: '5,7,7,7' });
runPost('reseed league-wide with byes', { playoffReseed: 'on', playoffSplit: 'off', playoffByes: 2 });
runPost('league-wide fixed', { playoffSplit: 'off' }, null, function (save, s) {
  var q = s.series.filter(function (x) { return x.round === 1; }).map(function (x) { return x.topSeed + 'v' + x.bottomSeed; });
  ok(json(q.sort()) === json(['1v16', '2v15', '3v14', '4v13', '5v12', '6v11', '7v10', '8v9']), 'league-wide first round pairings');
});
runPost('uneven conferences', {}, uneven);

/* --- E: saves -------------------------------------------------------------------------------- */
console.log('E  saves');
var old = make(rules({}));
old.schemaVersion = 52;
delete old.league.rules.playoffRounds; delete old.league.rules.playoffSeries; delete old.league.rules.playoffByes;
delete old.league.rules.playoffPlayIn; delete old.league.rules.playoffSplit; delete old.league.rules.playoffReseed;
old.league.rules.playoffFormat = 'play-in'; old.league.rules.seriesLength = 5;
old.league.pendingRules = { seasonYear: old.calendar.seasonYear + 1, values: { playoffFormat: 'eight' } };
var os = S.season(old, old.calendar.seasonYear);
delete os.config.playoff; os.config.playoffFormat = 'sixteen'; os.config.seriesLength = 3;
var m = D.migrate(JSON.parse(JSON.stringify(old)));
ok(m.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION >= 53, 'migrated to the current schema (53+)');
ok(m.league.rules.playoffRounds === 4 && m.league.rules.playoffSeries === '5,5,5,5' && m.league.rules.playoffPlayIn === 'on' && m.league.rules.playoffFormat === undefined, 'rules converted (play-in, best of 5)');
ok(m.league.pendingRules && m.league.pendingRules.values.playoffRounds === 3 && m.league.pendingRules.values.playoffPlayIn === 'off' && m.league.pendingRules.values.playoffSeries === '5,5,5', 'scheduled change converted (8 teams next season)');
var ms = S.season(m, m.calendar.seasonYear), of = PF.ofSeason(ms);
ok(of.legacy === 'sixteen' && of.rounds === 4 && json(of.series) === '[3,3,3,3]' && !of.playIn, 'a season generated before keeps its format');
ok(D.validateRules(m.league.rules).valid, 'migrated rules validate');
// that season plays its postseason as before (best of 3: H-H-A)
var r9 = rngFor(99);
ms.games.filter(function (g) { return g.phase === 'regular'; }).forEach(function (g) { play(m, g, r9); });
Gs.updatePhase(m);
ok(ms.postseason && ms.postseason.format === 'sixteen' && ms.series.filter(function (q) { return q.round === 1; }).length === 8, 'legacy season: 16-team postseason');
var lq = ms.series[0], lgs = lq.games.map(function (id) { return S.get(m, id); });
ok(lgs[0].homeId === lq.topId && lgs[1].homeId === lq.topId && lgs[2].homeId === lq.bottomId, 'legacy season: best of 3 stays H-H-A');

/* --- F: rule timing ------------------------------------------------------------------------- */
console.log('F  timing');
var t = make(rules({}));
var res = D.changeRules(t, Object.assign({}, t.league.rules, { playoffPlayIn: 'on' }));
var ts = S.season(t, t.calendar.seasonYear);
ok(res.ok && res.applied.some(function (a) { return a.key === 'playoffPlayIn'; }) && ts.config.playoff.playIn && ts.calendar.playoffStart === S.season(t, t.calendar.seasonYear).calendar.playoffStart, 'preseason: applies to this season (its snapshot)');
ok(D.changeRules(t, Object.assign({}, t.league.rules, { playoffSeries: '11,11,11,11' })).errors.playoffSeries, 'a postseason that runs past free agency: rejected');
ok(D.changeRules(t, Object.assign({}, t.league.rules, { playoffRounds: 5, playoffSeries: '7,7,7,7,7' })).errors.playoffSplit, 'conference shortfall: rejected with the explanation');
// in season: waits
var r2 = rngFor(5), ts2 = S.season(t, t.calendar.seasonYear);
t.calendar.phase = 'regular-season';
play(t, ts2.games.filter(function (g) { return g.phase === 'regular'; })[0], r2);
res = D.changeRules(t, Object.assign({}, t.league.rules, { playoffSplit: 'off', playoffReseed: 'on' }));
ok(res.ok && !res.applied.length && res.scheduled.length === 2 && ts2.config.playoff.split === true && !ts2.config.playoff.reseed, 'in season: scheduled for next season, this season unchanged');
ok(D.nextSeasonRules(t).playoffSplit === 'off', 'next season rules carry the change');
var snapBefore = json(ts2.config.playoff);
seasonThrough(t, r2);
while (!ts2.postseason.champion) play(t, nextPost(ts2), r2);
Gs.updatePhase(t);
if (t.gmOffice) { require('../scripts/gm-office.js').process(t, t.calendar.currentDate); t.gmOffice.fired = null; }
var started = Gs.startNextSeason(t);
ok(started.started, 'next season started');
var nsn = S.season(t, t.calendar.seasonYear);
ok(nsn && nsn.config.playoff.split === false && nsn.config.playoff.reseed === true, 'the new season uses the new format');
ok(json(ts2.config.playoff) === snapBefore, 'the finished season keeps its own format');
ok(P.bracket(t, ts2.seasonYear).sides.length === 2 && P.bracket(t, t.calendar.seasonYear).sides[0] === 'league', 'past bracket by conference, new one league-wide');

/* --- G: news, ticker and history over a real season --------------------------------------- */
console.log('G  news and history (league-wide, byes, play-in, reseeding; a real season day by day)');
var NE = require('../scripts/news-events.js'), N = require('../scripts/news.js'), TH = require('../scripts/team-history.js');
var gR = rules({ playoffSplit: 'off', playoffByes: 4, playoffPlayIn: 'on', playoffReseed: 'on', playoffSeries: '5,7,7,7' });
var gs = D.createDynasty({ leagueName: 'Format News', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'pf-news', rules: gR }, F);
var gY = gs.calendar.seasonYear, gSe = S.season(gs, gY), gQ = 12, byeCheck = false, gDays = 0;
while (!(gSe.postseason && gSe.postseason.champion) && gDays++ < 420) {
  Gs.advanceDay(gs);
  // the field is set (play-in decided) but the bye teams haven't played: already playoff teams
  if (!byeCheck && gSe.postseason && gSe.postseason.seeds.league.length === gQ) {
    byeCheck = true;
    var b4 = gSe.postseason.seeds.league.slice(0, 4);
    ok(b4.every(function (id) { return !gSe.series.some(function (x) { return x.round === 2 && (x.topId === id || x.bottomId === id); }); }), 'G: bye teams have no series yet when the field is set');
    ok(b4.every(function (id) { var r = TH.seasonRow(gs, id, gY); return r.playoffs && r.result.key === 'in-progress'; }), 'G: Team History counts a bye team as a playoff team at once (in progress)');
  }
}
ok(!!gSe.postseason.champion && byeCheck, 'G: the season and postseason finish');
var gNews = gs.news.items.filter(function (n) { return n.seasonYear === gY && n.category === 'playoffs'; });
var gSeeds = gSe.postseason.seeds.league, gByes = gSeeds.slice(0, 4);
function storyFor(re, id) { return gNews.filter(function (n) { return re.test(n.headline) && (!id || n.teamIds.indexOf(id) !== -1); }); }
var bClinch = storyFor(/clinch a first-round bye|clinch the league’s top seed/);
ok(bClinch.length >= 3 && bClinch.every(function (n) { return gByes.indexOf(n.teamIds[0]) !== -1; }), 'G: bye clinch stories (' + bClinch.length + ') only for teams that got a bye');
ok(storyFor(/clinch a first-round bye/).every(function (n) { return storyFor(/clinch a first-round bye/, n.teamIds[0]).length === 1; }), 'G: one bye clinch story a team');
ok(storyFor(/clinch at least a play-in spot/).every(function (n) { return /no lower than 14th in the league/.test(n.body); }), 'G: play-in clinches name the pool’s last play-in seed (14th in the league)');
var gPi = storyFor(/in the play-in/);
ok(gPi.length === 3 && !gPi.some(function (n) { return /\b(7|8) seed/.test(n.headline); }) && gPi.some(function (n) { return /11 seed|12 seed/.test(n.headline); }), 'G: play-in results name seeds 11 and 12, never 7 or 8');
ok(storyFor(/First-round byes set/).length === 1, 'G: one first-round byes story for the pool');
ok(storyFor(/set after reseeding/).length === 2, 'G: reseeding stories for the quarterfinals and semifinals');
ok(!gNews.some(function (n) { return /Conference|conference/.test(n.headline + ' ' + n.body); }), 'G: no conference wording in a league-wide postseason');
ok(storyFor(/reach the Finals/).length === 2, 'G: two teams reach the Finals (no conference titles)');
// re-running the day hooks adds nothing
var gn0 = gs.news.items.length;
gSe.games.map(function (g) { return g.date; }).filter(function (d, i, a) { return a.indexOf(d) === i; }).slice(-30).forEach(function (d) { NE.afterDay(gs, d); });
ok(gs.news.items.length === gn0, 'G: re-running the day hooks adds no duplicate stories');
// history: appearances = bracket teams; play-in losers and byes
var bracketTeams = gSeeds.slice(0, gQ);
var apps = gs.teams.filter(function (t) { return TH.seasonRow(gs, t.id, gY).playoffs; }).map(function (t) { return t.id; });
ok(apps.length === gQ && bracketTeams.every(function (id) { return apps.indexOf(id) !== -1; }), 'G: playoff appearances = the ' + gQ + ' bracket teams (byes included)');
var piLosers = gSe.series.filter(function (x) { return x.round === 'play-in' && !/-PI78$/.test(x.id); }).map(function (x) { return x.winnerId === x.topId ? x.bottomId : x.topId; });
ok(piLosers.length === 2 && piLosers.every(function (id) { var r = TH.seasonRow(gs, id, gY); return !r.playoffs && r.result.key === 'play-in'; }), 'G: play-in losers get no playoff appearance');
ok(gs.teams.every(function (t) { return TH.overview(gs, t.id).header.confTitles === 0; }), 'G: no conference titles in a league-wide season');
ok(gByes.every(function (id) { return !gSe.series.some(function (x) { return x.round === 1 && (x.topId === id || x.bottomId === id); }); }), 'G: byes never appear as first-round series (no series win credited)');
var champ = gSe.postseason.champion, champWins = gSe.series.filter(function (x) { return x.winnerId === champ && x.round !== 'play-in'; }).reduce(function (a, x) { return a + x.wins[champ]; }, 0);
var champBye = gByes.indexOf(champ) !== -1;
ok(champWins === (champBye ? 12 : 15), 'G: the champion won ' + champWins + ' playoff games (' + (champBye ? 'with a bye: 4+4+4' : '3+4+4+4') + '), not 16');
console.log('  ' + gDays + ' days simulated');

console.log(checks + ' checks, ' + (fails ? fails + ' FAILED' : 'all passed'));
process.exit(fails ? 1 : 0);
