#!/usr/bin/env node
/* Dev tool: the Playoffs bracket (scripts/playoffs.js). For each playoff format
   (16 teams, 20 with play-in, 8 teams) it builds a league, records regular-season
   results through HDSchedule.recordResult (no engine: the bracket only reads
   results) and checks:
     · no games played: empty state, no seeds
     · projected: seeds = the standings' conference order; first round 1–8, 4–5,
       3–6, 2–7 (4 teams: 1–4, 2–3); later rounds TBD; no series, no wins, no
       games created; follows a standings change
     · play-in: seeds 7–10 in a separate play-in bracket, the 7 / 8 places are
       placeholders until decided; none without the play-in
     · official: same seeds as the postseason; a series winner moves on only once
       it has the needed wins; the next round's slot shows it before its series
       exists; eliminated / advancing sides; finals; champion + final score
     · history: after the next season starts the old bracket is unchanged
       (also after the league's rules and a team's name change)
     node tools/validate-playoffs.js */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var S = require('../scripts/schedule.js');
var ST = require('../scripts/standings.js');
var P = require('../scripts/playoffs.js');
var Gs = require('../scripts/game-sim.js');

var fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
function rngFor(seed) { var x = seed >>> 0; return function () { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }
function play(save, g, r, homeEdge) {
  var h = 95 + Math.floor(r() * 30), a = 95 + Math.floor(r() * 30);
  if (homeEdge != null) { if (homeEdge) { if (h <= a) h = a + 1 + Math.floor(r() * 9); } else if (a <= h) a = h + 1 + Math.floor(r() * 9); }
  if (a === h) h++;
  var res = S.recordResult(save, g.id, { awayScore: a, homeScore: h });
  if (!res.recorded) throw new Error('not recorded ' + g.id + ' ' + res.reason);
}
function pairSeeds(sl) { return [sl.top && sl.top.seed, sl.bottom && sl.bottom.seed]; }
function json(b) { return JSON.stringify(b); }

function run(fmt, seriesLength) {
  console.log('Format ' + fmt + ', best of ' + seriesLength);
  var save = D.createDynasty({ leagueName: 'Bracket League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001',
    rules: Object.assign({}, D.DEFAULT_RULES, { playoffFormat: fmt, seriesLength: seriesLength }) }, F);
  var Y = save.calendar.seasonYear, s = S.season(save, Y), r = rngFor(fmt.length * 97 + seriesLength);
  var FMT = ST.FORMATS[fmt], perBracket = FMT.playIn ? FMT.perConf - 2 : FMT.perConf;

  // 1) nothing played
  var b = P.bracket(save, Y);
  ok(b.mode === 'empty', 'empty state before any game (' + b.mode + ')');
  ok(P.slots(b).every(function (x) { return !x.top && !x.bottom; }), 'no seeds assigned before any game');

  // 2) projected, part way
  var regular = s.games.filter(function (g) { return g.phase === 'regular'; });
  regular.slice(0, Math.floor(regular.length * 0.4)).forEach(function (g) { play(save, g, r); });
  var gamesBefore = s.games.length;
  b = P.bracket(save, Y);
  ok(b.mode === 'projected', 'projected during the season');
  ok(/ended today/.test('If the regular season ended today.') && b.played === Math.floor(regular.length * 0.4), 'games played counted');
  P.CONF_SIDES.forEach(function (c) {
    var order = ST.conferenceOrder(save, Y, c), C = b.conferences[c];
    var r1 = C.rounds[0];
    var want = perBracket === 8 ? [[1, 8], [4, 5], [3, 6], [2, 7]] : [[1, 4], [2, 3]];
    ok(json(r1.map(pairSeeds).map(function (p, i) { return FMT.playIn && want[i][1] > FMT.auto ? [p[0], want[i][1]] : p; })) === json(want), c + ': first-round pairings ' + json(r1.map(pairSeeds)));
    r1.forEach(function (sl) {
      ok(sl.top && sl.top.teamId === order[sl.top.seed - 1], c + ': seed ' + sl.top.seed + ' from the standings');
      if (sl.bottom) ok(sl.bottom.teamId === order[sl.bottom.seed - 1], c + ': seed ' + sl.bottom.seed + ' from the standings');
      else ok(FMT.playIn && sl.placeholders.bottom === 'Play-In winner', c + ': play-in placeholder');
      ok(sl.top.wins === null && !sl.seriesId && sl.state !== 'active', c + ': projected series has no wins or games');
    });
    C.rounds.slice(1).forEach(function (rd) { rd.forEach(function (sl) { ok(!sl.top && !sl.bottom && sl.state === 'tbd', c + ': later rounds TBD'); }); });
    if (FMT.playIn) {
      ok(C.playIn && C.playIn.length === 3, c + ': play-in bracket');
      ok(json(pairSeeds(C.playIn[0])) === '[7,8]' && json(pairSeeds(C.playIn[1])) === '[9,10]', c + ': play-in 7–8 and 9–10');
      ok(!C.playIn[2].top && !C.playIn[2].bottom, c + ': game for the 8 seed waits for both play-in games');
      ok(C.playIn[0].top.teamId === order[6] && C.playIn[1].bottom.teamId === order[9], c + ': play-in seeds from the standings');
    } else ok(C.playIn === null, c + ': no play-in section');
  });
  ok(!b.finals.top && !b.finals.bottom && !b.champion, 'finals TBD');
  ok(s.games.length === gamesBefore && s.series.length === 0 && !s.postseason, 'the projection creates no series or games');

  // follows the standings: play more, the projection matches the new order
  regular.slice(Math.floor(regular.length * 0.4), Math.floor(regular.length * 0.6)).forEach(function (g) { play(save, g, r); });
  b = P.bracket(save, Y);
  ok(b.conferences.west.rounds[0][0].top.teamId === ST.conferenceOrder(save, Y, 'west')[0], 'projection follows a standings change');

  // 3) end of the regular season → official
  regular.forEach(function (g) { if (g.status !== 'final') play(save, g, r); });
  Gs.updatePhase(save);
  ok(!!s.postseason, 'postseason generated');
  b = P.bracket(save, Y);
  ok(b.mode === 'official', 'official once the regular season ends');
  P.CONF_SIDES.forEach(function (c) {
    var seeds = s.postseason.seeds[c];
    b.conferences[c].rounds[0].forEach(function (sl) {
      ok(sl.top.teamId === seeds[sl.top.seed - 1], c + ': official seed ' + sl.top.seed);
      if (!FMT.playIn || (sl.bottom && sl.bottom.seed <= FMT.auto)) ok(sl.bottom && sl.bottom.teamId === seeds[sl.bottom.seed - 1], c + ': official seed ' + (sl.bottom && sl.bottom.seed));
    });
  });

  // 4) play the postseason one game a step, checking progression throughout
  var guard = 0, sawPartial = false, sawPending = false;
  while (!s.postseason.champion && guard++ < 2000) {
    var next = s.games.filter(function (g) { return g.phase !== 'regular' && g.phase !== 'preseason' && g.status === 'scheduled'; })
      .sort(function (a, c) { return a.date < c.date ? -1 : a.date > c.date ? 1 : a.time < c.time ? -1 : 1; })[0];
    if (!next) { ok(false, 'postseason stalled'); break; }
    play(save, next, r);
    b = P.bracket(save, Y);
    P.slots(b).forEach(function (sl) {
      if (!sl.seriesId) return;
      var sr = S.seriesById(save, Y, sl.seriesId);
      ok(!!sl.winnerId === !!sr.winnerId, sl.key + ': winner only when the series is decided');
      if (sr.winnerId) {
        ok(sr.wins[sr.winnerId] === sr.needed, sl.key + ': winner has exactly the needed wins');
        var w = sl.top.teamId === sr.winnerId ? sl.top : sl.bottom, l = w === sl.top ? sl.bottom : sl.top;
        ok(w.result === 'won' && l.result === 'lost', sl.key + ': advancing / eliminated sides');
      } else {
        ok(sl.top.wins < sr.needed && sl.bottom.wins < sr.needed, sl.key + ': nobody has the needed wins yet');
        ok((sl.top.wins || 0) + (sl.bottom.wins || 0) === sr.games.map(function (id) { return S.get(save, id); }).filter(function (g) { return g.status === 'final'; }).length, sl.key + ': wins = finished games');
      }
      if (sr.wins[sr.topId] + sr.wins[sr.bottomId] > 0 && !sr.winnerId) sawPartial = true;
    });
    P.slots(b).forEach(function (sl) { if (!sl.seriesId) ok([sl.top, sl.bottom].every(function (x) { return !x || x.wins === null; }), sl.key + ': no wins shown before its series exists'); });
    // a winner shows in the next round before that round's series exists
    P.CONF_SIDES.forEach(function (c) {
      var rds = b.conferences[c].rounds;
      for (var k = 1; k < rds.length; k++) rds[k].forEach(function (sl, pos) {
        var a = rds[k - 1][pos * 2], d = rds[k - 1][pos * 2 + 1];
        ok((sl.top && sl.top.teamId) === (a.winnerId || null) || (sl.seriesId && sl.top), c + ' ' + sl.key + ': top = winner of ' + a.key);
        ok((sl.bottom && sl.bottom.teamId) === (d.winnerId || null) || (sl.seriesId && sl.bottom), c + ' ' + sl.key + ': bottom = winner of ' + d.key);
        if (!sl.seriesId && (sl.top || sl.bottom)) sawPending = true;
      });
    });
  }
  ok(sawPartial, 'saw series in progress');
  if (seriesLength > 1) ok(sawPending, 'saw a winner waiting in the next round');
  Gs.updatePhase(save);
  b = P.bracket(save, Y);
  var fs = S.seriesById(save, Y, b.finals.seriesId);
  ok(b.champion && b.champion.side.teamId === s.postseason.champion, 'champion shown');
  ok(b.champion && b.champion.score === fs.wins[fs.winnerId] + '–' + fs.wins[fs.winnerId === fs.topId ? fs.bottomId : fs.topId], 'final series score ' + (b.champion && b.champion.score));
  ok(/won the League Finals/.test(b.status), 'status names the champion: ' + b.status);
  if (FMT.playIn) P.CONF_SIDES.forEach(function (c) {
    var pi = b.conferences[c].playIn, r1 = b.conferences[c].rounds[0];
    ok(pi.every(function (x) { return x.state === 'complete'; }), c + ': play-in complete');
    var seven = r1.filter(function (x) { return x.bottom && x.bottom.seed === 7; })[0], eight = r1.filter(function (x) { return x.bottom && x.bottom.seed === 8; })[0];
    ok(seven && seven.bottom.teamId === pi[0].winnerId, c + ': 7–8 winner is the 7 seed');
    ok(eight && eight.bottom.teamId === pi[2].winnerId, c + ': the last play-in game decides the 8 seed');
    var l910 = pi[1].top.teamId === pi[1].winnerId ? pi[1].bottom.teamId : pi[1].top.teamId;
    ok(!r1.some(function (x) { return x.bottom && x.bottom.teamId === l910; }), c + ': 9–10 loser is out');
  });

  // 5) history: next season, change rules and a team's name; the old bracket stays
  var before = json(P.bracket(save, Y));
  // a random season can get the user GM fired at the season review, which blocks the rollover (GM Office's
  // own check): run the review first, then clear the firing
  if (save.gmOffice) { require('../scripts/gm-office.js').process(save, save.calendar.currentDate); save.gmOffice.fired = null; }
  var started = Gs.startNextSeason(save);
  ok(started.started, 'next season started' + (started.started ? '' : ': ' + JSON.stringify(started).slice(0, 300)));
  save.league.rules.playoffFormat = fmt === 'sixteen' ? 'play-in' : 'sixteen';
  var t0 = save.teams.filter(function (t) { return t.id === s.postseason.champion; })[0]; t0.name = 'Renamed'; t0.fullName = 'Renamed Team';
  var after = P.bracket(save, Y);
  after.current = true;                // only the "current season" flag differs
  var was = JSON.parse(before);
  ok(json(Object.assign({}, after, { current: was.current })) === before, 'past bracket unchanged after rollover, rule change and a rename');
  ok(P.bracket(save, Y + 1).mode === 'empty', 'new season starts empty');
  // save → load round trip (plain JSON)
  var copy = JSON.parse(JSON.stringify(save));
  ok(json(P.bracket(copy, Y)) === json(P.bracket(save, Y)), 'bracket survives a save / load');
}

run('sixteen', 7);
run('play-in', 7);
run('eight', 5);
run('sixteen', 1 + 2);
console.log(checks + ' checks, ' + (fails ? fails + ' FAILED' : 'all passed'));
process.exit(fails ? 1 : 0);
