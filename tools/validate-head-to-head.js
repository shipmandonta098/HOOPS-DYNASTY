#!/usr/bin/env node
/* Validates HDHeadToHead (scripts/head-to-head.js):
     A reciprocity: every pair's two cells mirror each other in every season and competition;
       a franchise against itself is empty; no meetings is 0–0 with no win %
     B sums: a franchise's head-to-head wins and losses add up to its record in the same period
       and competition (regular season = the standings; playoffs; play-in; preseason); Combined is
       regular season + playoffs only
     C one matchup: record, points, margin, home / away, streaks (current, longest), last 10,
       largest win / loss, first / last meeting, overtime and close games, all against a brute
       force over the schedule; GP = W + L; the splits; this season's series; season by season
     D playoff series: every completed series between two franchises once, round names from the
       playoff format, wins, totals by round, winner-take-all and elimination games; an ongoing
       series apart and out of the totals
     E what counts: only completed games; canceled / scheduled never; recording a final again
       changes nothing; a new final updates the cached matrix
     F seasons and franchises: a single season holds only its games and its franchises; an
       expansion franchise isn't in seasons before it joined and starts with no meetings; a
       rebrand and a relocation keep the history (permanent ids), past seasons keep the old names
     G persistence and purity: no save writes, JSON round trip identical, the dynasty validates
     H opponents() (Team History rows) agree with the pair records; orders share one team set
     I long dynasty: build and cached times
     J Team History overview (opponents, summed record, best / worst with the minimum meetings, current
       head-to-head streaks) and View Matchup (HDTeamMatchup.headToHead reads the same records)
   Usage: node tools/validate-head-to-head.js [seed] [seasons]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
var SEASONS = Number(process.argv[3]) || 6;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'h2h-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var S = require('../scripts/schedule.js');
var H = require('../scripts/head-to-head.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(clone(s)); return v.valid ? '' : v.errors.join('; '); }
function fresh(tag) { return D.createDynasty({ leagueName: 'H2H League ' + tag, gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'h2h-' + SEED + '-' + tag }, F); }
var x = 4242 + SEED;
function rnd() { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }
function ids(s) { return s.teams.map(function (t) { return t.id; }); }

// fake results recorded straight into the schedule; overtime now and then; stop early when asked
function finishSeason(s, opts) {
  opts = opts || {};
  var Y = s.calendar.seasonYear, guard = 0, str = opts.strength || {};
  while (guard++ < 20000) {
    var g = S.season(s, Y).games.filter(function (g) { return g.status === 'scheduled'; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })[0];
    if (!g) { G.updatePhase(s); if (!S.season(s, Y).games.some(function (g) { return g.status === 'scheduled'; })) break; continue; }
    if (opts.stop && opts.stop(g)) return Y;
    var h = 98 + Math.floor(rnd() * 26) + (str[g.homeId] || 0), a = 98 + Math.floor(rnd() * 26) + (str[g.awayId] || 0), per = null;
    if (a === h) {   // tied after regulation: one overtime, home by 2
      var q = Math.floor(a / 4), reg = [q, q, q, a - 3 * q];
      per = { away: reg.concat([8]), home: reg.concat([10]) }; a += 8; h += 10;
    }
    S.recordResult(s, g.id, { awayScore: a, homeScore: h, periods: per });
  }
  if (s.gmOffice) { require('../scripts/gm-office.js').process(s, s.calendar.currentDate); s.gmOffice.fired = null; }   // the user GM's job isn't under test (as in validate-pick-swaps.js)
  return Y;
}
function finals(s, Y, phases) {
  var out = [];
  (Y == null ? S.seasons(s) : [Y]).forEach(function (y) { S.games(s, y).forEach(function (g) { if (g.status === 'final' && phases.indexOf(g.phase) !== -1) out.push(g); }); });
  return out.sort(function (p, q) { return p.date < q.date ? -1 : p.date > q.date ? 1 : (p.id < q.id ? -1 : 1); });
}
var PH = { regular: ['regular'], playoffs: ['playoffs', 'finals'], combined: ['regular', 'playoffs', 'finals'], playin: ['play-in'], preseason: ['preseason'] };

/* --- build a dynasty -------------------------------------------------------------------- */
var s = fresh('main'), strength = {};
ids(s).forEach(function (id, i) { strength[id] = i % 6 === 0 ? 7 : 0; });
var Ys = [];
for (var y = 0; y < 3; y++) { Ys.push(finishSeason(s, { strength: strength })); G.startNextSeason(s); }
// the current season stops in the middle of the playoffs (an ongoing series)
var Ylast = finishSeason(s, { strength: strength, stop: function (g) { return g.phase === 'playoffs' && g.round === 2 && g.gameNumber === 3; } });
Ys.push(Ylast);
console.log('    seasons ' + Ys.join(', ') + '; current season stopped in round 2');

/* --- A reciprocity ---------------------------------------------------------------------- */
console.log('A reciprocity');
var bad = 0, checked = 0, selfOk = true, zeroOk = true;
['all'].concat(Ys).forEach(function (Y) {
  H.COMPS.forEach(function (c) {
    var m = H.matrix(s, { season: Y, comp: c.id });
    m.teams.forEach(function (a) {
      m.teams.forEach(function (b) {
        var p = m.cell(a.id, b.id);
        if (a.id === b.id) { if (p !== null) selfOk = false; return; }
        var q = m.cell(b.id, a.id); checked++;
        if (p.w !== q.l || p.l !== q.w || p.g !== q.g) bad++;
        if (!p.g && p.pct !== null) zeroOk = false;
        if (p.g && Math.abs(p.pct - p.w / p.g) > 1e-12) bad++;
      });
    });
  });
});
ok(bad === 0 && checked > 10000, 'every cell mirrors its pair in every season and competition (' + checked + ' cells)');
ok(selfOk, 'a franchise against itself has no record');
ok(zeroOk, 'no meetings: 0–0 with no win % (never .000)');

/* --- B sums ---------------------------------------------------------------------------- */
console.log('B sums');
var mis = { regular: 0, playoffs: 0, combined: 0, playin: 0, preseason: 0 }, counted = { playin: 0, preseason: 0 };
Ys.forEach(function (Y) {
  Object.keys(PH).forEach(function (c) {
    var m = H.matrix(s, { season: Y, comp: c }), list = finals(s, Y, PH[c]);
    m.teams.forEach(function (a) {
      var w = 0, l = 0;
      m.teams.forEach(function (b) { var p = m.cell(a.id, b.id); if (p) { w += p.w; l += p.l; } });
      var ew = 0, el = 0;
      list.forEach(function (g) { if (g.homeId !== a.id && g.awayId !== a.id) return; var us = g.homeId === a.id ? g.homeScore : g.awayScore, th = g.homeId === a.id ? g.awayScore : g.homeScore; if (us > th) ew++; else el++; });
      if (c === 'playin' || c === 'preseason') counted[c] += ew + el;
      if (w !== ew || l !== el) mis[c]++;
      if (c === 'regular') { var r = S.record(s, Y, a.id, 'regular'); if (r.w !== w || r.l !== l) mis[c]++; }
    });
  });
});
ok(mis.regular === 0, 'regular season: head-to-head wins and losses add up to the standings record, every team, every season');
ok(mis.playoffs === 0 && mis.combined === 0, 'playoffs (games, Finals included) and Combined add up to the games played');
ok(mis.playin === 0 && mis.preseason === 0, 'play-in (' + counted.playin / 2 + ' games) and preseason (' + counted.preseason / 2 + ' games) add up and stay apart');
var t0 = ids(s)[0], allC = H.matrix(s, { season: 'all', comp: 'combined' }), allR = H.matrix(s, { season: 'all', comp: 'regular' }), allP = H.matrix(s, { season: 'all', comp: 'playoffs' }), allI = H.matrix(s, { season: 'all', comp: 'playin' });
var sumOk = allC.teams.every(function (b) { if (b.id === t0) return true; var c = allC.cell(t0, b.id), r = allR.cell(t0, b.id), p = allP.cell(t0, b.id); return c.w === r.w + p.w && c.l === r.l + p.l; });
ok(sumOk, 'Combined = regular season + playoffs, without play-in or preseason');
ok(H.available(s).preseason === (counted.preseason > 0) && H.available(s).playin === (counted.playin > 0), 'available() reports play-in / preseason only when such games exist');

/* --- C one matchup ----------------------------------------------------------------------- */
console.log('C one matchup');
// the pair with the most meetings
var best = null, bestN = 0;
allC.teams.forEach(function (a) { allC.teams.forEach(function (b) { if (a.id < b.id) { var p = allC.cell(a.id, b.id); if (p.g > bestN) { bestN = p.g; best = [a.id, b.id]; } } }); });
var A = best[0], B = best[1], d = H.detail(s, A, B, { season: 'all', comp: 'combined' }), sm = d.summary;
var bf = finals(s, null, PH.combined).filter(function (g) { return (g.homeId === A && g.awayId === B) || (g.homeId === B && g.awayId === A); }).map(function (g) {
  var home = g.homeId === A, us = home ? g.homeScore : g.awayScore, th = home ? g.awayScore : g.homeScore; return { g: g, home: home, us: us, th: th, win: us > th, m: us - th };
});
var w = bf.filter(function (r) { return r.win; }).length, pf = bf.reduce(function (t, r) { return t + r.us; }, 0), pa = bf.reduce(function (t, r) { return t + r.th; }, 0);
ok(sm.g === bf.length && sm.w === w && sm.l === bf.length - w && sm.g === sm.w + sm.l, 'record ' + sm.w + '–' + sm.l + ' = brute force, GP = W + L');
ok(Math.abs(sm.ppg - Math.round(pf / bf.length * 10) / 10) < 1e-9 && Math.abs(sm.oppg - Math.round(pa / bf.length * 10) / 10) < 1e-9 && Math.abs(sm.diff - Math.round((pf - pa) / bf.length * 10) / 10) < 1e-9, 'points for / against and margin per game (' + sm.ppg + ' / ' + sm.oppg + ', ' + sm.diff + ')');
var hw = bf.filter(function (r) { return r.home && !r.g.neutral; }), aw = bf.filter(function (r) { return !r.home && !r.g.neutral; });
ok(sm.home.g === hw.length && sm.home.w === hw.filter(function (r) { return r.win; }).length && sm.away.g === aw.length && sm.away.w === aw.filter(function (r) { return r.win; }).length, 'home ' + sm.home.w + '–' + sm.home.l + ', away ' + sm.away.w + '–' + sm.away.l + ' from the venue');
var run = 0, prev = null, lw = 0, ll = 0; bf.forEach(function (r) { run = prev === r.win ? run + 1 : 1; prev = r.win; if (r.win) lw = Math.max(lw, run); else ll = Math.max(ll, run); });
ok(sm.streak.type === (prev ? 'W' : 'L') && sm.streak.n === run && sm.longestW === lw && sm.longestL === ll, 'streaks: current ' + sm.streak.type + sm.streak.n + ', longest W ' + lw + ', longest L ' + ll);
var l10 = bf.slice(-10); ok(sm.last10.g === l10.length && sm.last10.w === l10.filter(function (r) { return r.win; }).length, 'last 10 ' + sm.last10.w + '–' + sm.last10.l);
var bigW = Math.max.apply(null, bf.filter(function (r) { return r.win; }).map(function (r) { return r.m; }).concat([-1])), bigL = Math.min.apply(null, bf.filter(function (r) { return !r.win; }).map(function (r) { return r.m; }).concat([1]));
ok((sm.largestWin ? sm.largestWin.margin : -1) === bigW && (sm.largestLoss ? sm.largestLoss.margin : 1) === bigL, 'largest win +' + bigW + ', largest loss ' + bigL);
ok(sm.first.gameId === bf[0].g.id && sm.last.gameId === bf[bf.length - 1].g.id, 'first and most recent meeting');
ok(sm.ot.g === bf.filter(function (r) { return r.g.ot > 0; }).length && sm.close.g === bf.filter(function (r) { return Math.abs(r.m) <= H.CLOSE; }).length, 'overtime (' + sm.ot.g + ') and close games (' + sm.close.g + ')');
ok(d.splits.combined.g === d.splits.regular.g + d.splits.playoffs.g && d.splits.combined.w === d.splits.regular.w + d.splits.playoffs.w, 'splits: Combined = regular + playoffs');
var rv = H.detail(s, B, A, { season: 'all', comp: 'combined' }).summary;
ok(rv.w === sm.l && rv.l === sm.w && rv.pf === sm.pa && rv.home.w === sm.away.l, 'the other side of the detail mirrors it');
var cur = finals(s, s.calendar.seasonYear, ['regular']).filter(function (g) { return (g.homeId === A && g.awayId === B) || (g.homeId === B && g.awayId === A); });
ok(d.currentSeries.g === cur.length, 'this season’s series: ' + d.currentSeries.w + '–' + d.currentSeries.l);
ok(d.seasons.reduce(function (t, r) { return t + r.g; }, 0) === sm.g && d.seasons.every(function (r) { return r.g === r.w + r.l; }), 'season by season adds up (' + d.seasons.length + ' seasons)');
ok(d.meetings.length === sm.g && d.meetings.every(function (m, i) { return i === 0 || d.meetings[i - 1].date <= m.date; }), 'meetings oldest first');
var one = H.detail(s, A, B, { season: Ys[0], comp: 'regular' });
ok(one.meetings.every(function (m) { return m.seasonYear === Ys[0] && m.comp === 'regular'; }), 'a single season and competition hold only those games');
ok(H.record(s, A, B, { season: 'all', comp: 'combined' }).w === sm.w, 'record() agrees with detail()');

/* --- D playoff series -------------------------------------------------------------------- */
console.log('D playoff series');
var serAll = [];
Ys.forEach(function (Y) { S.season(s, Y).series.forEach(function (sr) { if (sr.round !== 'play-in') serAll.push(sr); }); });
var done = serAll.filter(function (sr) { return sr.winnerId; }), open = serAll.filter(function (sr) { return !sr.winnerId && sr.games.some(function (id) { var g = S.get(s, id); return g && g.status === 'final'; }); });
var seen = {}, okSeries = true, okWins = true, okOpen = true, okRound = true, byRound = {};
done.concat(open).forEach(function (sr) {
  var P = H.playoffSeries(s, sr.topId, sr.bottomId, { season: 'all' });
  var hit = P.series.filter(function (x) { return x.seriesId === sr.id; }), hitO = P.ongoing.filter(function (x) { return x.seriesId === sr.id; });
  if (sr.winnerId) {
    if (hit.length !== 1 || hitO.length) okSeries = false;
    else { var h = hit[0]; if (h.aWins !== sr.wins[sr.topId] || h.bWins !== sr.wins[sr.bottomId] || h.winnerId !== sr.winnerId) okWins = false;
      var want = sr.round === 'finals' ? 'League Finals' : sr.round === 1 ? 'First Round' : null; if (want && h.label !== want) okRound = false; byRound[h.label] = (byRound[h.label] || 0) + 1; }
  } else if (hitO.length !== 1 || hit.length) okOpen = false;
  seen[sr.id] = 1;
});
ok(okSeries && done.length >= 30, 'every completed series listed once (' + done.length + ')');
ok(okWins, 'series wins and winner match the bracket');
ok(okRound, 'round names from the playoff format (' + Object.keys(byRound).map(function (k) { return k + ' ' + byRound[k]; }).join(', ') + ')');
ok(open.length >= 1 && okOpen, 'an ongoing series is listed apart (' + open.length + ') and not in the totals');
var pr = done[0], P0 = H.playoffSeries(s, pr.topId, pr.bottomId, { season: 'all' });
var gamesBf = finals(s, null, PH.playoffs).filter(function (g) { return (g.homeId === pr.topId && g.awayId === pr.bottomId) || (g.homeId === pr.bottomId && g.awayId === pr.topId); });
ok(P0.games.g === gamesBf.length && P0.played === P0.won + P0.lost && P0.won === P0.series.filter(function (x) { return x.winnerId === pr.topId; }).length, 'playoff games ' + P0.games.w + '–' + P0.games.l + ', series ' + P0.won + '–' + P0.lost);
// winner-take-all: a series that went the distance
var full = done.filter(function (sr) { return sr.wins[sr.topId] === sr.needed - 1 || sr.wins[sr.bottomId] === sr.needed - 1; }).filter(function (sr) { return Math.min(sr.wins[sr.topId], sr.wins[sr.bottomId]) === sr.needed - 1; })[0];
if (full) {
  var Pf = H.playoffSeries(s, full.topId, full.bottomId, { season: full.id.slice(1, 5) * 1 });
  var top = full.winnerId === full.topId;
  ok(Pf.winnerTakeAll.w + Pf.winnerTakeAll.l === 1 && Pf.winnerTakeAll.w === (top ? 1 : 0), 'a series that went the distance: one winner-take-all game (' + full.id + ')');
  ok(Pf.elimination.w + Pf.elimination.l >= 1 && (top ? Pf.elimination.w >= 1 : Pf.elimination.l === 1), 'elimination games counted from the first franchise’s side (' + Pf.elimination.w + '–' + Pf.elimination.l + ')');
} else ok(true, 'no series went the distance with this seed (winner-take-all skipped)');
var sweep = done.filter(function (sr) { return Math.min(sr.wins[sr.topId], sr.wins[sr.bottomId]) === 0; })[0];
if (sweep) { var loser = sweep.winnerId === sweep.topId ? sweep.bottomId : sweep.topId, Ps = H.playoffSeries(s, loser, sweep.winnerId, { season: Number(sweep.id.slice(1, 5)) }); ok(Ps.elimination.l === 1 && Ps.winnerTakeAll.w + Ps.winnerTakeAll.l === 0, 'a sweep: one elimination loss for the swept team, no winner-take-all'); }

/* --- E what counts ------------------------------------------------------------------------ */
console.log('E what counts');
var totalFinal = 0, totalCount = 0;
Ys.forEach(function (Y) { totalFinal += S.games(s, Y).filter(function (g) { return g.status === 'final'; }).length; });
['regular', 'playoffs', 'playin', 'preseason'].forEach(function (c) { var m = H.matrix(s, { season: 'all', comp: c }); m.teams.forEach(function (a) { m.teams.forEach(function (b) { if (a.id < b.id) totalCount += m.cell(a.id, b.id).g; }); }); });
var canceled = 0, sched = 0; Ys.forEach(function (Y) { S.games(s, Y).forEach(function (g) { if (g.status === 'canceled') canceled++; if (g.status === 'scheduled' || g.status === 'if-necessary') sched++; }); });
ok(totalCount === totalFinal, 'each completed game counts exactly once (' + totalCount + ' = ' + totalFinal + '; ' + canceled + ' canceled and ' + sched + ' unplayed left out)');
var someFinal = finals(s, Ylast, ['regular'])[0], before = H.record(s, someFinal.homeId, someFinal.awayId, { season: 'all', comp: 'regular' });
var again = S.recordResult(s, someFinal.id, { awayScore: someFinal.awayScore + 30, homeScore: someFinal.homeScore });
var after = H.record(s, someFinal.homeId, someFinal.awayId, { season: 'all', comp: 'regular' });
ok(!again.recorded && before.w === after.w && before.g === after.g && before.pf === after.pf, 'recording a final game again is refused and changes nothing');
// a new final updates the cached matrix (the next playoff game)
var nextG = S.season(s, Ylast).games.filter(function (g) { return g.status === 'scheduled' && g.phase === 'playoffs'; }).sort(function (p, q) { return p.date < q.date ? -1 : 1; })[0];
var b0 = H.record(s, nextG.homeId, nextG.awayId, { season: Ylast, comp: 'playoffs' });
S.recordResult(s, nextG.id, { awayScore: 101, homeScore: 110 });
var b1 = H.record(s, nextG.homeId, nextG.awayId, { season: Ylast, comp: 'playoffs' });
ok(b1.g === b0.g + 1 && b1.w === b0.w + 1, 'a newly completed game shows up at once (cache invalidated): ' + b0.w + '–' + b0.l + ' → ' + b1.w + '–' + b1.l);

/* --- F seasons and franchises ----------------------------------------------------------------- */
console.log('F seasons and franchises');
var m0 = H.matrix(s, { season: Ys[0], comp: 'regular' });
ok(m0.teams.length === Object.keys(S.season(s, Ys[0]).teams).length && H.matrix(s, { season: 'all' }).teams.length === s.teams.length, 'a season lists its franchises; All Seasons every franchise (' + s.teams.length + ')');
ok(m0.teams.every(function (t) { return t.abbr === S.season(s, Ys[0]).teams[t.id].abbreviation; }), 'a past season shows that season’s names');
// expansion: a franchise that joined this season
var sx = clone(s), nt = clone(S.season(sx, Ylast).teams[sx.teams[0].id]); nt.abbreviation = 'XPN'; nt.fullName = 'Expansion Test'; nt.city = 'Testville';
S.season(sx, Ylast).teams['xp-test'] = nt;
ok(!H.matrix(sx, { season: Ys[0] }).teams.some(function (t) { return t.id === 'xp-test'; }) && H.matrix(sx, { season: Ylast }).teams.some(function (t) { return t.id === 'xp-test'; }), 'an expansion franchise isn’t in seasons before it joined');
var mx = H.matrix(sx, { season: 'all', comp: 'combined' });
ok(mx.teams.some(function (t) { return t.id === 'xp-test'; }) && mx.teams.every(function (t) { var c = mx.cell('xp-test', t.id); return c === null || (c.g === 0 && c.pct === null); }), 'it starts its own history: no meetings with anyone, nothing inherited from the franchise it was copied from');
// rebrand (anytime) and relocation (between seasons): permanent ids keep the history
var sr = clone(s), T = sr.teams[3], allBefore = H.opponents(sr, T.id, { season: 'all', comp: 'combined' });
var ed = D.editableTeams(sr).filter(function (e) { return e.id === T.id; })[0]; ed.abbreviation = 'RBR'; ed.name = 'Rebrands';
var res = D.updateTeam(sr, ed);
var allAfter = H.opponents(sr, T.id, { season: 'all', comp: 'combined' });
ok(res.ok && JSON.stringify(allBefore) === JSON.stringify(allAfter), 'a rebrand keeps every head-to-head record');
ok(H.identity(sr, T.id, Ys[0]).abbr !== 'RBR' && H.matrix(sr, { season: 'all' }).teams.filter(function (t) { return t.id === T.id; })[0].abbr === 'RBR', 'past seasons keep the old name; All Seasons shows the current one');
var sl = clone(s); finishSeason(sl, { strength: strength }); G.startNextSeason(sl);
var T2 = sl.teams[5], hb = H.opponents(sl, T2.id, { season: 'all', comp: 'combined' }), e2 = D.editableTeams(sl).filter(function (e) { return e.id === T2.id; })[0];
e2.city = 'Relocation City'; var r2 = D.updateTeam(sl, e2);
ok(r2.ok && JSON.stringify(hb) === JSON.stringify(H.opponents(sl, T2.id, { season: 'all', comp: 'combined' })) && H.identity(sl, T2.id).city === 'Relocation City', 'a relocation between seasons keeps the franchise’s history (' + (r2.ok ? 'moved' : JSON.stringify(r2.errors)) + ')');

/* --- G persistence and purity ------------------------------------------------------------- */
console.log('G persistence and purity');
var snap = JSON.stringify(s);
H.matrix(s, { season: 'all', comp: 'combined', order: 'div' }); H.detail(s, A, B, { season: 'all', comp: 'playoffs' }); H.opponents(s, A, {}); H.playoffSeries(s, A, B, {});
ok(JSON.stringify(s) === snap, 'reading head-to-head records never writes to the save');
var rt = JSON.parse(snap), ma = H.matrix(s, { season: 'all', comp: 'combined' }), mb = H.matrix(rt, { season: 'all', comp: 'combined' });
ok(ma.teams.every(function (a) { return ma.teams.every(function (b) { return JSON.stringify(ma.cell(a.id, b.id)) === JSON.stringify(mb.cell(a.id, b.id)); }); }), 'a JSON round trip (save, load, export, import) gives the same records');
ok(!valid(s), 'the dynasty validates ' + valid(s));

/* --- H opponents and orders ---------------------------------------------------------------- */
console.log('H opponents and orders');
var opp = H.opponents(s, A, { season: 'all', comp: 'regular' });
ok(opp.every(function (r) { var p = allR.cell(A, r.opponentId); return p.w === r.w && p.l === r.l && r.g === r.w + r.l; }), 'every opponent row matches the pair record');
var rw = opp.reduce(function (t, r) { return t + r.w; }, 0), rl = opp.reduce(function (t, r) { return t + r.l; }, 0), tot = { w: 0, l: 0 };
Ys.forEach(function (Y) { var r = S.record(s, Y, A, 'regular'); tot.w += r.w; tot.l += r.l; });
ok(rw === tot.w && rl === tot.l, 'opponent rows add up to the all-time regular-season record (' + rw + '–' + rl + ')');
var oa = H.matrix(s, { order: 'alpha' }).teams.map(function (t) { return t.id; }), oc = H.matrix(s, { order: 'conf' }).teams, od = H.matrix(s, { order: 'div' }).teams;
ok(oa.slice().sort().join() === oc.map(function (t) { return t.id; }).sort().join() && oc.every(function (t, i) { return i === 0 || (oc[i - 1].conference || '') <= (t.conference || ''); }) && od.every(function (t, i) { return i === 0 || oc[0] && ((od[i - 1].conference || '') + (od[i - 1].division || '')) <= ((t.conference || '') + (t.division || '')); }), 'A–Z, conference and division orders: one team set, grouped');

/* --- J Team History overview and View Matchup ---------------------------------------------------- */
console.log('J Team History overview and View Matchup');
var TM = require('../scripts/team-matchup.js');
var ov = H.teamOverview(s, A, { season: 'all', comp: 'regular' });
ok(ov.opponents === opp.length && ov.w === rw && ov.l === rl, 'overview: ' + ov.opponents + ' opponents, ' + ov.w + '–' + ov.l + ' (the rows summed)');
var qual = opp.filter(function (r) { return r.g >= H.MIN_MEETINGS; });
ok(ov.best && ov.worst && ov.best.g >= H.MIN_MEETINGS && ov.worst.g >= H.MIN_MEETINGS && qual.every(function (r) { return r.pct <= ov.best.pct && r.pct >= ov.worst.pct; }), 'best (' + Math.round(ov.best.pct * 1000) + ') and worst (' + Math.round(ov.worst.pct * 1000) + ') matchups among opponents with ' + H.MIN_MEETINGS + '+ meetings');
var ovOne = H.teamOverview(s, A, { season: Ys[0], comp: 'playoffs' });
ok(ovOne.rows.every(function (r) { return r.g < H.MIN_MEETINGS || ovOne.best; }) && (ovOne.best === null || ovOne.best.g >= H.MIN_MEETINGS), 'too few meetings: no best / worst is named');
var hotOk = opp.every(function (r) { return !r.streak || r.streak.type !== 'W' || (ov.hotW && r.streak.n <= ov.hotW.streak.n); }) && opp.every(function (r) { return !r.streak || r.streak.type !== 'L' || (ov.hotL && r.streak.n <= ov.hotL.streak.n); });
var bfA = finals(s, null, PH.regular).filter(function (g) { return (g.homeId === A || g.awayId === A) && (g.homeId === ov.hotW.opponentId || g.awayId === ov.hotW.opponentId); });
var runA = 0; for (var z = bfA.length - 1; z >= 0; z--) { var g0 = bfA[z], win0 = g0.homeId === A ? g0.homeScore > g0.awayScore : g0.awayScore > g0.homeScore; if (!win0) break; runA++; }
ok(hotOk && runA === ov.hotW.streak.n, 'longest current head-to-head streaks (W' + ov.hotW.streak.n + ' vs ' + ov.hotW.opponentId + ', from that opponent’s meetings only, not the overall streak)');
var tm = TM.headToHead(s, A, B), comb = H.detail(s, A, B, { season: 'all', comp: 'combined' });
ok(tm.allTime.regular.w === comb.splits.regular.w && tm.allTime.regular.l === comb.splits.regular.l && tm.allTime.postseason.g === comb.splits.playoffs.g && tm.allTime.postseason.w === comb.splits.playoffs.w, 'View Matchup reads the same records (regular ' + tm.allTime.regular.w + '–' + tm.allTime.regular.l + ', playoffs ' + tm.allTime.postseason.w + '–' + tm.allTime.postseason.l + ')');
ok(tm.allTime.series.played === comb.playoffs.played && tm.allTime.series.won === comb.playoffs.won && tm.allTime.streak.n === comb.summary.streak.n && tm.last5.length === Math.min(5, tm.history.length) && tm.last5[0].gameId === tm.history[0].gameId, 'series ' + tm.allTime.series.won + '–' + tm.allTime.series.lost + ', streak, last five newest first');
var tmr = TM.headToHead(s, B, A);
ok(tmr.allTime.regular.w === tm.allTime.regular.l && tmr.allTime.series.won === tm.allTime.series.lost, 'View Matchup mirrors when the teams swap');

/* --- I long dynasty ---------------------------------------------------------------------- */
console.log('I long dynasty (' + SEASONS + ' more seasons)');
var lg = clone(s); finishSeason(lg, { strength: strength }); G.startNextSeason(lg);
for (var k = 0; k < SEASONS; k++) { finishSeason(lg, { strength: strength }); G.startNextSeason(lg); }
var lt = JSON.parse(JSON.stringify(lg)), t1 = Date.now(); H.matrix(lt, { season: 'all', comp: 'combined' }); var build = Date.now() - t1;
t1 = Date.now(); for (var q = 0; q < 10; q++) H.matrix(lt, { season: 'all', comp: ['regular', 'combined', 'playoffs'][q % 3] }); var cached = (Date.now() - t1) / 10;
var nSeasons = S.seasons(lt).length, nGames = S.seasons(lt).reduce(function (t, Y) { return t + S.games(lt, Y).length; }, 0);
ok(build < 3000 && cached < 200, nSeasons + ' seasons, ' + nGames + ' games: first build ' + build + ' ms, then ' + cached.toFixed(1) + ' ms a matrix');

console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASSED');
process.exit(fails ? 1 : 0);
