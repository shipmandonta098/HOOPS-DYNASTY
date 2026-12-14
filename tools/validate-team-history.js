#!/usr/bin/env node
/* Validates HDSRS (scripts/srs.js) and HDTeamHistory (scripts/team-history.js). Results are recorded
   through HDSchedule.recordResult with seeded scores (no engine), as validate-playoffs does, so whole
   seasons take seconds:
     A expected W–L: Pythagorean formula (exponent 13.91), rounding, W + L = games, null without games
     B SRS: hand-made league (exact fixed point, centred on 0, opponent strength matters, too few games → null)
     C every playoff format (play-in, 16 teams, 8 teams): one result per team, round names by format,
       play-in losers are not playoff teams, one champion, finals loser, asterisk = a playoff series,
       SRS centred and solving its equation for the whole league, provisional until the season ends
     D franchise totals: all-time W–L adds wins and losses (not percentages), postseason and play-in
       records apart, appearances, division / conference / league titles, championships with the
       Finals opponent and score
     E history across seasons: rollover, a rename and a relocation (earlier names / cities, each season
       keeps its own identity), past rows unchanged, in-progress season, coach fired mid-season (both
       coaches credited), the user's GM jobs vs CPU GMs (a fired GM's old and new teams)
     F save / load: JSON round trip gives the same history
     G season overview (HDTeamSeason): coaches' records add up to the team's (mid-season firing),
       ranks agree with sorted league values, schedule's running record ends at the standings record,
       postseason series and games, transactions involve the team, prev / next, per-game attendance
       adds up to the season's attendance, the arena snapshot
     H roster stints and game highs on hand-made data: trades, waivers, re-signings, retirement,
       a player who arrives mid-season, a traded player's highs split by team
     I franchise coaches, GMs and awards (HDFranchiseHistory): every game credited once (coaches' and
       GMs' records add up to the franchise's, regular season and playoffs), a coach fired mid-season and
       his interim split by date, the champion's coach and GM credited with the title, the user's GM
       tenure vs the CPU GM on both teams, awards only when recorded with the franchise (COTY / EOTY
       counted for the right person); franchise leaders / records are checked in validate-league §I
   Usage: node tools/validate-team-history.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'th-' + Math.floor(Math.random() * 1e12).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var S = require('../scripts/schedule.js');
var ST = require('../scripts/standings.js');
var Gs = require('../scripts/game-sim.js');
var SRS = require('../scripts/srs.js');
var TH = require('../scripts/team-history.js');
var GM = require('../scripts/gm-office.js');
var CS = require('../scripts/coaching-staff.js');
var TS = require('../scripts/team-season.js');
var FF = require('../scripts/franchise-finance.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function close(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-6); }
function rngFor(seed) { var x = seed >>> 0; return function () { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }
// Stronger teams (by id) win more often, so the standings and SRS have shape
function play(save, g, r) {
  var edge = (parseInt(g.homeId.slice(3), 10) - parseInt(g.awayId.slice(3), 10)) * 0.25;
  var h = 100 + Math.floor(r() * 24) + Math.round(edge), a = 100 + Math.floor(r() * 24);
  if (a === h) h++;
  var res = S.recordResult(save, g.id, { awayScore: a, homeScore: h });
  if (!res.recorded) throw new Error('not recorded ' + g.id + ' ' + res.reason);
  if (g.date > save.calendar.currentDate) save.calendar.currentDate = g.date;    // the calendar follows the games, as when simulating
}
function playRegular(save, Y, r, upTo) {
  var regular = S.season(save, Y).games.filter(function (g) { return g.phase === 'regular' && g.status === 'scheduled'; });
  regular.slice(0, upTo == null ? regular.length : upTo).forEach(function (g) { play(save, g, r); });
  Gs.updatePhase(save);
}
function playPostseason(save, Y, r) {
  var s = S.season(save, Y), guard = 0;
  while (!s.postseason.champion && guard++ < 3000) {
    var next = s.games.filter(function (g) { return g.phase !== 'regular' && g.phase !== 'preseason' && g.status === 'scheduled'; })
      .sort(function (a, c) { return a.date < c.date ? -1 : a.date > c.date ? 1 : a.time < c.time ? -1 : 1; })[0];
    if (!next) break;
    play(save, next, r);
  }
  Gs.updatePhase(save);
  return !!s.postseason.champion;
}
function league(fmt) {
  return D.createDynasty({ leagueName: 'History League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001',
    rules: Object.assign({}, D.DEFAULT_RULES, { playoffFormat: fmt, seriesLength: 7 }) }, F);
}
// SRS's own equation, independently: srs = mov + mean(srs of each opponent faced), mean 0
function residual(save, Y, out) {
  var s = S.season(save, Y), rec = {}, worst = 0;
  s.games.forEach(function (g) {
    if (g.phase !== 'regular' || g.status !== 'final') return;
    if (out.teams[g.homeId].srs == null || out.teams[g.awayId].srs == null) return;   // the system covers rated teams only
    [[g.homeId, g.awayId, g.homeScore - g.awayScore], [g.awayId, g.homeId, g.awayScore - g.homeScore]].forEach(function (x) {
      (rec[x[0]] = rec[x[0]] || { m: 0, o: [] }).m += x[2]; rec[x[0]].o.push(x[1]);
    });
  });
  Object.keys(rec).forEach(function (id) {
    var t = out.teams[id]; if (t.srs == null) return;
    var opp = rec[id].o.reduce(function (a, o) { return a + out.teams[o].srs; }, 0) / rec[id].o.length;
    worst = Math.max(worst, Math.abs(t.srs - (rec[id].m / rec[id].o.length + opp)));
  });
  return worst;
}

var t0 = Date.now();

console.log('A) expected W–L');
(function () {
  var e = SRS.expected(110, 100, 82), want = 1 / (1 + Math.pow(100 / 110, 13.91));
  ok(e && close(e.pct, want, 1e-12) && e.w === Math.round(want * 82) && e.w + e.l === 82, '110 vs 100 PPG over 82 games → ' + e.w + '–' + e.l + ' (' + e.pct.toFixed(4) + ')');
  var even = SRS.expected(105, 105, 81);
  ok(even.pct === 0.5 && even.w === 41 && even.l === 40, 'even margin: .500, 40.5 rounds up to 41–40');
  ok(SRS.expected(100, 110, 82).w === 82 - e.w, 'symmetric');
  ok(SRS.expected(0, 0, 0) === null && SRS.expected(100, 100, 0) === null, 'no games → null');
  ok(close(SRS.expected(110, 100, 82, 16.5).pct, 1 / (1 + Math.pow(100 / 110, 16.5)), 1e-12), 'exponent is configurable');
  ok(SRS.CONFIG.exponent === 13.91, 'default exponent 13.91');
})();

console.log('B) SRS on a hand-made league');
(function () {
  var Y = 2030, games = [], n = 0;
  function g(h, a, hs, as) { games.push({ id: 'g' + (n++), phase: 'regular', status: 'final', homeId: h, awayId: a, homeScore: hs, awayScore: as }); }
  // A beats everyone by 10, D loses to everyone by 10, B and C split; plus E with only 2 games
  for (var i = 0; i < 3; i++) { g('A', 'B', 110, 100); g('A', 'C', 110, 100); g('A', 'D', 115, 100); g('B', 'C', 105, 100); g('C', 'B', 105, 100); g('B', 'D', 110, 100); g('C', 'D', 110, 100); }
  g('E', 'A', 90, 120); g('E', 'D', 100, 99);
  var save = { id: 'hand', calendar: { seasonYear: Y }, schedule: { seasons: {} } };
  save.schedule.seasons[Y] = { teams: { A: {}, B: {}, C: {}, D: {}, E: {} }, games: games };
  var out = SRS.compute(save, Y), t = out.teams;
  ok(t.E.srs === null && t.E.gp === 2, 'E (2 games) has no rating');
  var sum = ['A', 'B', 'C', 'D'].reduce(function (a, k) { return a + t[k].srs; }, 0);
  ok(close(sum, 0, 1e-9), 'centred on 0 (sum ' + sum.toExponential(1) + ')');
  ok(residual(save, Y, out) < 1e-5, 'solves srs = MOV + opponents’ average (residual ' + residual(save, Y, out).toExponential(1) + ')');
  ok(t.A.srs > t.B.srs && t.B.srs > t.D.srs && t.C.srs > t.D.srs, 'order A > B, C > D: ' + ['A', 'B', 'C', 'D'].map(function (k) { return k + ' ' + t[k].srs.toFixed(2); }).join(', '));
  ok(t.D.sos > 0 && t.A.sos < 0, 'D faced stronger opponents than itself, A weaker');
  ok(out.complete && !out.provisional, 'all games final → not provisional');
  games.push({ id: 'late', phase: 'regular', status: 'scheduled', homeId: 'A', awayId: 'B' });
  var again = SRS.compute(save, Y);
  ok(again.provisional && close(again.teams.A.srs, t.A.srs, 1e-12), 'a scheduled game left → provisional, same ratings');
})();

console.log('C) every playoff format');
var keep = null;
['play-in', 'sixteen', 'eight'].forEach(function (fmt) {
  var save = league(fmt), Y = save.calendar.seasonYear, r = rngFor(SEED * 31 + fmt.length), FMT = ST.FORMATS[fmt];
  var ids = save.teams.map(function (t) { return t.id; });
  ok(ids.every(function (id) { return TH.playoffResult(save, id, Y).key === 'in-progress'; }), fmt + ': before any game every team is in progress');
  playRegular(save, Y, r, 60);
  var early = SRS.compute(save, Y);
  ok(early.provisional && Object.keys(early.teams).every(function (id) { return early.teams[id].gp >= SRS.CONFIG.minGames || early.teams[id].srs === null; }), fmt + ': early season provisional, too few games → null');
  playRegular(save, Y, r);
  ok(playPostseason(save, Y, r), fmt + ': champion crowned');
  var s = S.season(save, Y), out = SRS.compute(save, Y);
  var vals = ids.map(function (id) { return out.teams[id].srs; });
  ok(vals.every(function (v) { return typeof v === 'number'; }) && close(vals.reduce(function (a, b) { return a + b; }, 0), 0, 1e-6), fmt + ': every team rated, centred on 0');
  ok(residual(save, Y, out) < 1e-5 && !out.provisional, fmt + ': league SRS solves its equation, final');
  var res = {}; ids.forEach(function (id) { res[id] = TH.playoffResult(save, id, Y); });
  var count = function (k) { return ids.filter(function (id) { return res[id].key === k; }).length; };
  var po = {}; s.series.forEach(function (x) { if (x.round !== 'play-in') { po[x.topId] = 1; po[x.bottomId] = 1; } });
  var nPo = Object.keys(po).length, perConf = FMT.playIn ? FMT.auto + 2 : FMT.perConf;
  ok(nPo === perConf * 2, fmt + ': ' + nPo + ' playoff teams');
  ok(count('champion') === 1 && res[s.postseason.champion].key === 'champion' && count('finals') === 1, fmt + ': one champion, one finals loser');
  ok(count('play-in') === (FMT.playIn ? 4 : 0), fmt + ': ' + count('play-in') + ' eliminated in the play-in');
  ok(count('missed') === ids.length - nPo - count('play-in') && count('in-progress') === 0, fmt + ': the rest missed the playoffs');
  var names = ids.filter(function (id) { return res[id].key === 'lost'; }).map(function (id) { return res[id].label; });
  var want = fmt === 'eight' ? ['Lost Conference Semifinals', 'Lost Conference Finals'] : ['Lost First Round', 'Lost Conference Semifinals', 'Lost Conference Finals'];
  ok(names.every(function (l) { return want.indexOf(l) !== -1; }) && want.every(function (l) { return names.indexOf(l) !== -1; }), fmt + ': round names ' + want.join(' / '));
  var rows = ids.map(function (id) { return TH.seasonRow(save, id, Y); });
  ok(rows.every(function (rw, i) { return rw.playoffs === !!po[ids[i]]; }), fmt + ': asterisk exactly for teams in a playoff series');
  ok(rows.every(function (rw) { return rw.playoffs === ['lost', 'finals', 'champion'].indexOf(rw.result.key) !== -1; }), fmt + ': asterisk ⇔ playoff result');
  var st = ST.compute(save, Y);
  ok(rows.every(function (rw, i) { var x = st.teams[ids[i]]; return rw.w === x.w && rw.l === x.l && rw.gp === x.w + x.l && close(rw.ppg, x.pf / rw.gp) && rw.confRank >= 1 && rw.divRank >= 1; }), fmt + ': records and finishes from the standings');
  ok(rows.every(function (rw, i) { var x = out.teams[ids[i]]; return rw.expW + rw.expL === rw.gp && rw.expW === x.expW; }), fmt + ': expected W + L = games');
  if (fmt === 'play-in') keep = { save: save, r: r };
});

console.log('D) franchise totals');
var save = keep.save, r = keep.r, Y0 = save.calendar.seasonYear;
(function () {
  var s = S.season(save, Y0), champ = s.postseason.champion, ov = TH.overview(save, champ), h = ov.header;
  var st = ST.compute(save, Y0).teams[champ];
  ok(h.w === st.w && h.l === st.l && close(h.pct, st.w / (st.w + st.l)), 'all-time record ' + h.w + '–' + h.l);
  var pw = 0, pl = 0, iw = 0, il = 0;
  s.games.forEach(function (g) {
    if (g.status !== 'final' || (g.homeId !== champ && g.awayId !== champ) || g.phase === 'regular') return;
    var won = (g.homeId === champ) === (g.homeScore > g.awayScore);
    if (g.phase === 'play-in') { if (won) iw++; else il++; } else if (won) pw++; else pl++;
  });
  ok(h.playoffW === pw && h.playoffL === pl && h.playInW === iw && h.playInL === il, 'postseason ' + pw + '–' + pl + ' and play-in ' + iw + '–' + il + ' kept apart');
  ok(h.titles === 1 && h.confTitles === 1 && h.playoffApps === 1, 'one title, one conference title, one appearance');
  var fin = s.series.filter(function (x) { return x.round === 'finals'; })[0], opp = fin.topId === champ ? fin.bottomId : fin.topId;
  ok(ov.championships.length === 1 && ov.championships[0].opponentId === opp && ov.championships[0].score === fin.wins[champ] + '–' + fin.wins[opp], 'championship: def. ' + ov.championships[0].opponent.fullName + ' ' + ov.championships[0].score);
  var loser = TH.overview(save, opp);
  ok(loser.header.confTitles === 1 && loser.header.titles === 0 && loser.championships.length === 0, 'finals loser: conference title, no championship');
  var divs = ST.compute(save, Y0).divisions, titled = 0;
  save.teams.forEach(function (t) { titled += TH.overview(save, t.id).header.divTitles; });
  ok(titled === divs.length, titled + ' division titles for ' + divs.length + ' divisions');
  ok(ov.rows.length === 1 && ov.rows[0].champion && ov.rows[0].current && !ov.rows[0].inProgress, 'one season row: champion, current season no longer in progress');
})();

console.log('E) history across seasons');
var userOld = save.userTeamId, renamed = null, past = null, firedTo = null;
(function () {
  var champ = S.season(save, Y0).postseason.champion;
  past = JSON.stringify(TH.seasonRow(save, champ, Y0));
  // rename one franchise and relocate another before the next season's schedule is made
  renamed = save.teams.filter(function (t) { return t.id !== champ && t.id !== userOld; })[0];
  var oldName = renamed.fullName, moved = save.teams.filter(function (t) { return t.id !== champ && t.id !== userOld && t.id !== renamed.id; })[0], oldCity = moved.city;
  renamed.name = 'Comets'; renamed.fullName = renamed.city + ' Comets';
  moved.city = 'Las Vegas'; moved.fullName = 'Las Vegas ' + moved.name;
  // the owner fires the user at the review → take a job (GM history)
  if (!GM.blocked(save)) { var o = save.owners.filter(function (x) { return x.teamId === userOld; })[0]; o.confidence = 10; save.gmOffice.approvalExact = 10; save.gmOffice.seasons[Y0].reviewed = false; save.gmOffice.reviews = []; GM.review(save, save.calendar.currentDate); }
  ok(GM.blocked(save), 'user GM fired at the review');
  firedTo = save.gmOffice.fired.offers[0];
  ok(GM.acceptJob(save, firedTo).ok, 'took the ' + firedTo + ' job');
  var fa = Gs.milestones(save).filter(function (m) { return m.key === 'freeAgency'; })[0];
  Gs.advanceTo(save, fa.date);
  var started = Gs.startNextSeason(save);
  ok(started.started && save.calendar.seasonYear === Y0 + 1, 'next season started');
  var Y1 = Y0 + 1;
  ok(JSON.stringify(Object.assign(TH.seasonRow(save, champ, Y0), { current: true })) === JSON.stringify(Object.assign(JSON.parse(past), { current: true })), 'past season row unchanged after the rollover');
  var rv = TH.overview(save, renamed.id);
  ok(rv.rows[0].identity.fullName === renamed.fullName && rv.rows[1].identity.fullName === oldName, 'each season keeps its own name');
  ok(rv.header.names.length === 1 && rv.header.names[0].fullName === oldName && rv.header.locations.length === 0, 'earlier name listed: ' + oldName);
  var mv = TH.overview(save, moved.id);
  ok(mv.header.locations.length === 1 && mv.header.locations[0].city === oldCity && mv.header.names.length === 1, 'relocation listed: ' + oldCity);
  var untouched = TH.overview(save, champ);
  ok(untouched.header.names.length === 0 && untouched.header.locations.length === 0, 'no earlier names when nothing changed');
  ok(TH.franchises(save).length === save.teams.length && TH.franchises(save).filter(function (f) { return f.user; })[0].id === firedTo, 'franchise list marks your new team');
  // in-progress season
  var cur = TH.seasonRow(save, champ, Y1);
  ok(cur.current && cur.inProgress && cur.gp === 0 && cur.srs === null && cur.result.key === 'in-progress', 'new season: in progress, no games, no SRS');
  // fire a head coach mid-season: both coaches credited for that season
  var victim = save.teams.filter(function (t) { return t.id !== firedTo; })[1].id, headId = save.coaches.byTeam[victim];
  playRegular(save, Y1, r, 300);
  var during = TH.seasonRow(save, victim, Y1);
  ok(during.gp > 0 && during.gp < 82 && during.inProgress, 'record updates as games are played (' + during.w + '–' + during.l + ')');
  var term = CS.terminate(save, headId, save.calendar.currentDate);
  ok(term.done, 'coach fired mid-season');
  playRegular(save, Y1, r, 300);
  var coached = TH.seasonRow(save, victim, Y1).coaches;
  ok(coached.length === 2 && coached[0].id === headId && coached[1].interim, 'both coaches for that season: ' + coached.map(function (c) { return c.name + (c.interim ? ' (interim)' : ''); }).join(', '));
  ok(TH.seasonRow(save, victim, Y0).coaches.length === 1 && TH.seasonRow(save, victim, Y0).coaches[0].id === headId, 'the earlier season keeps one coach');
  // GMs: the user ran userOld in Y0, firedTo from Y1; CPU GMs otherwise
  var gmName = save.gm.name, cpuOld = save.trades.gms[userOld] && save.trades.gms[userOld].name, cpuNew = save.trades.gms[firedTo] && save.trades.gms[firedTo].name;
  var g = function (id, Y) { return TH.seasonRow(save, id, Y).gms; };
  ok(g(userOld, Y0).length === 1 && g(userOld, Y0)[0].user && g(userOld, Y0)[0].name === gmName, 'old team, first season: you');
  ok(g(userOld, Y1).length === 1 && !g(userOld, Y1)[0].user && g(userOld, Y1)[0].name === cpuOld, 'old team, after you left: its CPU GM (' + cpuOld + ')');
  ok(g(firedTo, Y0).length === 1 && !g(firedTo, Y0)[0].user && g(firedTo, Y0)[0].name === cpuNew, 'new team, before you arrived: its CPU GM (' + cpuNew + ')');
  ok(g(firedTo, Y1).length === 1 && g(firedTo, Y1)[0].user, 'new team now: you');
  var ov = TH.overview(save, champ);
  ok(ov.rows.length === 2 && ov.rows[0].seasonYear === Y1 && ov.header.seasons === 2 && ov.header.firstSeason === ov.rows[1].label, 'two seasons, newest first');
  var st0 = ST.compute(save, Y0).teams[champ], st1 = ST.compute(save, Y1).teams[champ];
  ok(ov.header.w === st0.w + st1.w && ov.header.l === st0.l + st1.l, 'all-time record adds both seasons (' + ov.header.w + '–' + ov.header.l + ')');
  var v = D.validateDynasty(JSON.parse(JSON.stringify(save)));
  ok(v.valid, 'save still valid ' + (v.valid ? '' : v.errors.join('; ')));
})();

console.log('F) save / load');
(function () {
  var copy = JSON.parse(JSON.stringify(save));
  var same = save.teams.every(function (t) { return JSON.stringify(TH.overview(copy, t.id)) === JSON.stringify(TH.overview(save, t.id)); });
  ok(same, 'every franchise’s history survives a JSON round trip');
})();

console.log('G) season overview');
(function () {
  var Y1 = save.calendar.seasonYear, Y0 = Y1 - 1;
  var victim = save.teams.filter(function (t) { return t.id !== firedTo; })[1].id;
  var o = TS.overview(save, victim, Y1), st = ST.compute(save, Y1).teams[victim];
  ok(o.coaches.length === 2 && o.coaches.reduce(function (a, c) { return a + c.w; }, 0) === st.w && o.coaches.reduce(function (a, c) { return a + c.l; }, 0) === st.l,
    'coaches’ records add up: ' + o.coaches.map(function (c) { return c.name + ' ' + c.w + '–' + c.l; }).join(', ') + ' = ' + st.w + '–' + st.l);
  ok(o.prev === Y0 && o.next === null && o.current, 'prev / next seasons');
  var champ = S.season(save, Y0).postseason.champion, c0 = TS.overview(save, champ, Y0);
  ok(c0.prev === null && c0.next === Y1 && !c0.current && c0.row.champion, 'champion’s first season');
  // ranks: 1 = best by each stat's direction, ties share
  var all = save.teams.map(function (t) { return TS.overview(save, t.id, Y0); });
  ['ppg', 'oppPpg', 'srs', 'mov', 'pct'].forEach(function (k) {
    var low = k === 'oppPpg';
    var good = all.every(function (x) { var better = all.filter(function (y) { return low ? y.values[k] < x.values[k] : y.values[k] > x.values[k]; }).length; return x.ranks[k] === better + 1; });
    ok(good, 'rank of ' + k + ' agrees with the sorted league');
  });
  ok(all.filter(function (x) { return x.leagueRank === 1; }).length >= 1, 'someone ranks 1st');
  // schedule: running record ends at the standings record; finals series present for the champion
  var sc = TS.schedule(save, champ, Y0), reg = sc.filter(function (g) { return g.phase === 'regular' && g.final; }), s0 = ST.compute(save, Y0).teams[champ];
  ok(reg.length === s0.w + s0.l && reg[reg.length - 1].record === s0.w + '–' + s0.l, 'running record ends ' + reg[reg.length - 1].record);
  ok(sc.every(function (g, i) { return i === 0 || sc[i - 1].date <= g.date; }), 'schedule in date order');
  var po = TS.postseason(save, champ, Y0);
  ok(po.series.length >= 1 && po.series[po.series.length - 1].round === 'finals' && po.series.every(function (x) { return x.won && x.games.length === x.w + x.l; }), 'champion’s series all won, games listed (' + po.series.map(function (x) { return x.name + ' ' + x.w + '–' + x.l; }).join(', ') + ')');
  ok(po.seed >= 1, 'seed ' + po.seed);
  var tx = TS.transactions(save, firedTo, Y0);
  ok(tx.every(function (x) { return x.tx.seasonYear === Y0 && (x.tx.toTeamIds.concat(x.tx.fromTeamIds)).indexOf(firedTo) !== -1 && x.segments.length; }), tx.length + ' transactions, all involving the team');
  ok(TS.overview(save, 'nope', Y0) === null, 'unknown team → null');
  // arena snapshot (new seasons) and per-game attendance from the finance hook
  var snapA = S.season(save, Y1).teams[victim].arena, team = save.teams.filter(function (t) { return t.id === victim; })[0];
  ok(snapA && snapA.name === team.arena.name && o.arena && o.arena.name === team.arena.name, 'arena from the season snapshot: ' + (snapA && snapA.name));
  if (save.finances) {
    var f0 = save.finances.teams[victim] && save.finances.teams[victim].seasons[Y1], before = f0 ? f0.attendance : 0, next = S.season(save, Y1).games.filter(function (g) { return g.homeId === victim && g.phase === 'regular' && g.status === 'scheduled'; })[0];
    play(save, next, r);
    var booked = FF.recordGame(save, next), fin = save.finances.teams[victim].seasons[Y1];
    ok(typeof next.attendance === 'number' && next.attendance > 0 && fin.attendance - before === next.attendance, 'game attendance recorded (' + next.attendance + ') and equals the season’s increase');
    var row = TS.schedule(save, victim, Y1).filter(function (g) { return g.id === next.id; })[0];
    ok(row.attendance === next.attendance, 'schedule shows it');
    ok(booked !== undefined && TS.schedule(save, victim, Y0).every(function (g) { return g.attendance === null || typeof g.attendance === 'number'; }), 'older games: — (null) where not recorded');
  }
  var copy = JSON.parse(JSON.stringify(save));
  ok(JSON.stringify(TS.overview(copy, victim, Y1)) === JSON.stringify(TS.overview(save, victim, Y1)) && JSON.stringify(TS.roster(copy, victim, Y1)) === JSON.stringify(TS.roster(save, victim, Y1)), 'overview and roster survive a JSON round trip');
  var v = D.validateDynasty(JSON.parse(JSON.stringify(save)));
  ok(v.valid, 'save still valid ' + (v.valid ? '' : v.errors.join('; ')));
  // every player on a live roster is on that team's season roster
  var missing = []; save.teams.forEach(function (t) { var ids = TS.roster(save, t.id, Y1).map(function (x) { return x.id; }); save.players.filter(function (p) { return p.teamId === t.id && ids.indexOf(p.id) === -1; }).forEach(function (p) { missing.push(t.id + ':' + p.id + ' ' + JSON.stringify(TS.stints(save)[p.id]) + ' ' + JSON.stringify(save.transactions.items.filter(function (x) { return x.playerIds.indexOf(p.id) !== -1; }).map(function (x) { return [x.date, x.type, x.fromTeamIds, x.toTeamIds, !!x.preDynasty]; }))); }); });
  ok(!missing.length, 'every current player is on his team’s season roster ' + missing.slice(0, 3).join(' | '));
})();

console.log('H) roster stints and game highs (hand-made)');
(function () {
  var Y = 2030;
  function tx(id, type, date, pid, from, to, extra) { return Object.assign({ id: id, type: type, date: date, seasonYear: Y, playerIds: [pid], fromTeamIds: from, toTeamIds: to, playerNames: {} }, extra || {}); }
  var games = [
    { id: 'g2030-R1', date: '2030-10-20', phase: 'regular', status: 'final', homeId: 'A', awayId: 'B', homeScore: 100, awayScore: 90 },
    { id: 'g2030-R2', date: '2031-01-10', phase: 'regular', status: 'final', homeId: 'C', awayId: 'A', homeScore: 100, awayScore: 90 },
    { id: 'g2030-R3', date: '2031-04-10', phase: 'regular', status: 'final', homeId: 'B', awayId: 'C', homeScore: 100, awayScore: 90 }
  ];
  var sv = {
    id: 'h-save', calendar: { seasonYear: 2031 }, teams: [{ id: 'A' }, { id: 'B' }, { id: 'C' }],
    schedule: { seasons: { 2030: { teams: { A: { fullName: 'A' }, B: { fullName: 'B' }, C: { fullName: 'C' } }, games: games, series: [] } } },
    players: [{ id: 'p1', firstName: 'Traded', lastName: 'Guy', teamId: 'C' }, { id: 'p2', firstName: 'Stays', lastName: 'Put', teamId: 'A' }, { id: 'p4', firstName: 'Late', lastName: 'Signing', teamId: 'B' }],
    freeAgents: [{ id: 'p3', firstName: 'Waived', lastName: 'Guy', teamId: null }], retiredPlayers: [{ id: 'p5', firstName: 'Old', lastName: 'Timer', teamId: null }],
    transactions: { items: [
      tx('t0', 'signed', '2029-07-01', 'p1', [], ['A'], { preDynasty: true }),              // ignored: before the league
      tx('t1', 'trade', '2030-12-01', 'p1', ['A'], ['C'], { assets: [{ kind: 'player', playerId: 'p1', from: 'A', to: 'C' }] }),
      tx('t2', 're-signed', '2030-07-05', 'p2', [], ['A']),
      tx('t3', 'waived', '2031-02-01', 'p3', ['B'], []),
      tx('t4', 'signed-free-agent', '2031-03-01', 'p4', [], ['B']),
      tx('t5', 'retired', '2031-06-30', 'p5', [], [])
    ] },
    rosterHistory: [], careerStats: { players: { p5: [{ seasonYear: Y, teamId: 'C', competition: 'regular', g: 1, gs: 1, mp: 30 }] } },
    gameHighs: { players: { p1: { '2030|regular': { t: ['A', 'C'], g: 2, h: { pts: [30, 1, 'R1'], ast: [9, 1, 'R2'], stl: [3, 2, 'R1', 'R2'] } } } } }
  };
  var ids = function (t) { return TS.roster(sv, t, Y).map(function (x) { return x.id; }).sort().join(','); };
  ok(ids('A') === 'p1,p2', 'A: the traded player and the re-signed one (' + ids('A') + ')');
  ok(ids('B') === 'p3,p4', 'B: the waived player and the late signing (' + ids('B') + ')');
  ok(ids('C') === 'p1,p5', 'C: the traded player and a retiree who played (' + ids('C') + ')');
  var a1 = TS.roster(sv, 'A', Y).filter(function (x) { return x.id === 'p1'; })[0], c1 = TS.roster(sv, 'C', Y).filter(function (x) { return x.id === 'p1'; })[0];
  ok(a1.left && !a1.joined && c1.joined && !c1.left, 'traded player: left A, joined C');
  var b3 = TS.roster(sv, 'B', Y).filter(function (x) { return x.id === 'p3'; })[0], b4 = TS.roster(sv, 'B', Y).filter(function (x) { return x.id === 'p4'; })[0];
  ok(b3.left && !b3.played && b4.joined && b4.overall === null, 'waived: left, did not play; no snapshot → no ratings');
  ok(TS.roster(sv, 'C', Y).filter(function (x) { return x.id === 'p5'; })[0].retired, 'retiree flagged');
  ok(TS.stints(sv).p1.A.length === 1 && TS.stints(sv).p1.A[0].from === null && TS.stints(sv).p1.A[0].to === '2030-12-01', 'pre-league records ignored; first stint from the league’s start');
  var hA = TS.gameHighs(sv, 'A', Y, 'regular')[0], hC = TS.gameHighs(sv, 'C', Y, 'regular')[0];
  ok(hA.cells.pts.value === 30 && hC.cells.pts.value === null && hC.cells.pts.other, 'a high goes to the team it came with (30 pts with A)');
  ok(hC.cells.ast.value === 9 && hA.cells.ast.value === null, '… and 9 ast with C');
  ok(hA.cells.stl.value === 3 && hC.cells.stl.value === 3 && hA.cells.stl.gameIds[0] === 'g2030-R1' && hC.cells.stl.gameIds[0] === 'g2030-R2', 'a high reached with both: each team links its own game');
  ok(hA.traded && TS.gameHighs(sv, 'B', Y, 'regular').length === 0, 'traded flag; nothing for a team he never played for');
})();

console.log('I) franchise coaches, GMs and awards');
(function () {
  var FH = require('../scripts/franchise-history.js'), Y1 = Y0 + 1, champ = S.season(save, Y0).postseason.champion;
  var sumOk = true, gmOk = true;
  save.teams.forEach(function (t) {
    var h = TH.overview(save, t.id).header, cs = FH.coaches(save, t.id), gs = FH.executives(save, t.id);
    var cw = 0, cl = 0, cp = 0, gw = 0, gl = 0;
    cs.forEach(function (c) { cw += c.w; cl += c.l; cp += c.pw + c.pl; });
    gs.forEach(function (g) { gw += g.w; gl += g.l; });
    if (cw !== h.w || cl !== h.l || cp !== h.playoffW + h.playoffL) sumOk = false;
    if (gw !== h.w || gl !== h.l) gmOk = false;
  });
  ok(sumOk, 'every franchise: its coaches’ records add up to its regular-season and playoff records');
  ok(gmOk, 'every franchise: its GMs’ records add up to its regular-season record');
  var victim = save.teams.filter(function (t) { return TH.seasonRow(save, t.id, Y1).coaches.length === 2; })[0];
  var vc = FH.coaches(save, victim.id), stints = TS.coachStints(save, victim.id, TS.windowOf(S.season(save, Y1))), recs = TS.coachRecords(save, victim.id, Y1, stints);
  var head = vc.filter(function (c) { return c.id === recs[0].id; })[0], interim = vc.filter(function (c) { return c.id === recs[1].id; })[0];
  var y0rec = TS.coachRecords(save, victim.id, Y0, TS.coachStints(save, victim.id, TS.windowOf(S.season(save, Y0))))[0];
  ok(vc.length === 2 && interim.current && !head.current && head.seasons === 2 && interim.seasons === 1, 'fired coach: two seasons, ended; interim: current, one season');
  ok(head.w === y0rec.w + recs[0].w && head.l === y0rec.l + recs[0].l && interim.w === recs[1].w && interim.l === recs[1].l, 'records split on the firing date (' + head.w + '–' + head.l + ' / ' + interim.w + '–' + interim.l + ')');
  var cc = FH.coaches(save, champ), cg = FH.executives(save, champ);
  ok(cc.reduce(function (a, c) { return a + c.titles; }, 0) === 1 && cg.reduce(function (a, g) { return a + g.titles; }, 0) === 1 && cc.filter(function (c) { return c.titles; })[0].playoffs === 1, 'champion: its coach and GM credited with the title and a playoff appearance');
  ok(save.teams.filter(function (t) { return t.id !== champ; }).every(function (t) { return FH.coaches(save, t.id).every(function (c) { return !c.titles; }); }), 'no title for anyone else');
  var uo = FH.executives(save, userOld), fn = FH.executives(save, firedTo);
  var you = uo.filter(function (g) { return g.user; })[0], cpu = uo.filter(function (g) { return !g.user; })[0], st0 = ST.compute(save, Y0).teams[userOld];
  ok(you && cpu && !you.current && cpu.current && you.seasons === 1 && you.w === st0.w && you.l === st0.l && cpu.name === save.trades.gms[userOld].name, 'old team: you for ' + you.w + '–' + you.l + ', then its CPU GM (current)');
  ok(fn.length === 2 && fn[0].user && fn[0].current && !fn[1].user && fn[1].fromSeason === fn[1].toSeason, 'new team: you now, its CPU GM before');
  // awards: only those recorded with the franchise, credited to the right person
  var sv = JSON.parse(JSON.stringify(save)), other = sv.teams.filter(function (t) { return t.id !== champ; })[0].id, coachId = cc[0].id;
  var star = sv.players.filter(function (p) { return p.teamId === champ; })[0];
  sv.awards.seasons[Y0] = Object.assign(sv.awards.seasons[Y0] || {}, { finalized: true, finalDate: S.season(sv, Y0).games.filter(function (g) { return g.phase === 'regular'; }).map(function (g) { return g.date; }).sort().pop(),
    winners: { MVP: { award: 'MVP', kind: 'player', id: star.id, name: 'Star', teamId: champ }, MIP: { award: 'MIP', kind: 'player', id: 'x', name: 'Elsewhere', teamId: other },
      COTY: { award: 'COTY', kind: 'coach', id: coachId, name: 'Coach', teamId: champ }, EOTY: { award: 'EOTY', kind: 'executive', id: null, name: sv.gm.name, teamId: userOld, user: true } } });
  var aw = FH.awards(sv, champ);
  ok(aw.length === 2 && aw.some(function (a) { return a.award === 'MVP' && a.id === star.id; }) && aw.some(function (a) { return a.award === 'COTY'; }) && !aw.some(function (a) { return a.award === 'MIP'; }), 'franchise awards: MVP and COTY here, an award won elsewhere left out');
  ok(FH.coaches(sv, champ).filter(function (c) { return c.id === coachId; })[0].coty === 1, 'COTY counted for that coach');
  ok(FH.executives(sv, userOld).filter(function (g) { return g.user; })[0].eoty === 1 && FH.executives(sv, userOld).filter(function (g) { return !g.user; })[0].eoty === 0, 'EOTY counted for you, not the CPU GM');
  ok(FH.awards(sv, firedTo).length === 0, 'nothing for a franchise without awards');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
