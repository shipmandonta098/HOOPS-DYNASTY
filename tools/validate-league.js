#!/usr/bin/env node
/* Validates the League tab models: HDPowerRankings (scripts/power-rankings.js) and HDLeague
   (scripts/league.js). Most results are recorded through HDSchedule.recordResult with seeded scores
   (no engine) as validate-team-history does; section C plays a few real days with the engine so the
   statistics-based parts (league averages, leaders) have box scores.
     A Power Rankings: nothing before opening night; week 1 on opening night (prior only); weekly
       cadence (6 days: no edition, 7: one); ranks are 1..N; movement = previous − current; the same
       inputs give the same ranks; early-season shrinkage toward the prior; an injured star lowers the
       score by exactly CONFIG.absencePerOvr × the team overall lost; rankings differ from the
       win% order (not just the record); the final edition and nothing after it; older seasons
       pruned to their final week at the next season; JSON round trip; migration 38 → 39; isValid
     B overview counts, games played / remaining, champion only from completed Finals; team directory
       (owners, coaches, GMs, payroll / cap space from HDFranchiseFinance, championships)
     C real games: league PPG = league points ÷ team games, ORtg = points ÷ possessions; leaders =
       HDCareerStats.leagueLeaders' leader first, sorted, qualified only for rate stats
     D calendar: rule dates (10-day, guarantee), sorted, the next major event, the play-in only in that
       format, the preseason only with preseason games; transactions preview newest first, completed only
     E injury report: nothing invented (no injuries → no rows), statuses / games missed / return dates /
       durations from the injury records, recovery drops a player, hardship eligible → approved, filters'
       inputs (conference, severity); untracked injuries → unavailable
     F transactions log: completed records only (reconstructed pre-league records left out), newest first,
       season / franchise / category / type / date filters, head-coach changes from the coaches' records,
       the GM's firing and new job from gmOffice.history
     G trends: league sums from the stats database (per team game, totals, per 100), percentages from
       makes ÷ attempts and identical on every basis, paint / fast-break points = the box scores' extras,
       migration 39 → 40 rebuilds them, minutes per game follow a custom quarter length; unavailable
       measures listed
     H records and history: single-game book = the best box-score lines (recorded once, sorted, ties
       share a rank), postseason apart; migration 40 → 41 rebuilds it, and from game highs only when box
       scores are gone (season marked partial); season records = HDCareerStats qualified values, career =
       summed stints, a retired player keeps his record; team records (wins, streaks, high score,
       margin) recomputed by brute force; history: no champion or runner-up before the Finals end, best
       record only once the regular season is complete, champion / runner-up / series score after
     I franchise books (Team History): each franchise's single-game list = the best box-score lines of
       its own players in its games (recorded once), migration 41 → 42 rebuilds them; leaders = stints
       with the franchise summed (a traded player split by team, the parts adding up to his career);
       season records counting only the games with the franchise; team records = the league's rows
       for that franchise, in the same order
   Usage: node tools/validate-league.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'lg-' + Math.floor(Math.random() * 1e12).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var S = require('../scripts/schedule.js');
var ST = require('../scripts/standings.js');
var Gs = require('../scripts/game-sim.js');
var Sn = require('../scripts/season.js');
var PR = require('../scripts/power-rankings.js');
var L = require('../scripts/league.js');
var CS = require('../scripts/career-stats.js');
var RO = require('../scripts/roster.js');
var FF = require('../scripts/franchise-finance.js');
var Rules = require('../data/contract-rules.js');
var LT = require('../scripts/league-trends.js');
var LS = require('../scripts/league-stats.js');
var FA = require('../scripts/free-agency.js');
var TX = require('../scripts/transactions.js');
var CST = require('../scripts/coaching-staff.js');
var GO = require('../scripts/gm-office.js');
var GL = require('../scripts/game-log.js');
var LR = require('../scripts/league-records.js');
var GH = require('../scripts/game-highs.js');
var engineSave = null;

var fails = 0, t0 = Date.now();
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function rngFor(seed) { var x = seed >>> 0; return function () { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }
function play(save, g, r) {
  var edge = (parseInt(g.homeId.slice(3), 10) - parseInt(g.awayId.slice(3), 10)) * 0.25;
  var h = 100 + Math.floor(r() * 24) + Math.round(edge), a = 100 + Math.floor(r() * 24);
  if (a === h) h++;
  var res = S.recordResult(save, g.id, { awayScore: a, homeScore: h });
  if (!res.recorded) throw new Error('not recorded ' + g.id + ' ' + res.reason);
}
// Play every regular-season game up to (not including) `until`, morning by morning, running the Power Rankings step
function playUntil(save, until, r) {
  var Y = save.calendar.seasonYear, s = S.season(save, Y);
  while (save.calendar.currentDate < until) {
    var day = save.calendar.currentDate;
    s.games.filter(function (g) { return g.date === day && g.phase === 'regular' && g.status === 'scheduled'; }).forEach(function (g) { play(save, g, r); });
    var next = Sn.addDays(day, 1);
    save.calendar.currentDate = next;
    PR.process(save, next);
  }
  Gs.updatePhase(save);
}
function league(fmt) {
  return D.createDynasty({ leagueName: 'League Test', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001',
    rules: Object.assign({}, D.DEFAULT_RULES, { playoffFormat: fmt || 'play-in', seriesLength: 7 }) }, F);
}

console.log('A) Power Rankings');
var save = league('play-in'), r = rngFor(SEED * 7919), Y = save.calendar.seasonYear, s = S.season(save, Y), open = s.calendar.opening;
(function () {
  ok(save.schemaVersion === D.SCHEMA_VERSION && save.powerRankings && Object.keys(save.powerRankings.seasons).length === 0, 'new dynasty: current schema, empty store before opening night');
  ok(PR.process(save, Sn.addDays(open, -1)) === null && PR.current(save) === null, 'no edition before opening night');
  save.calendar.currentDate = Sn.addDays(open, -1);
  playUntil(save, Sn.addDays(open, 1), r);
  var c = PR.current(save);
  ok(c && c.week.week === 1 && c.week.date === open && c.rows.every(function (x) { return x.move === null; }), 'week 1 on opening night, no movement');
  var ids = c.rows.map(function (x) { return x.rank; }).sort(function (a, b) { return a - b; });
  ok(ids.length === save.teams.length && ids.every(function (v, i) { return v === i + 1; }), 'ranks are 1..' + ids.length);
  var exp = save.awards.seasons[Y].expected, best = Object.keys(exp).sort(function (a, b) { return exp[b].winPct - exp[a].winPct; })[0];
  ok(c.week.ranks[best] === 1, 'week 1 follows the preseason projection (best projection ranked 1st)');
  playUntil(save, Sn.addDays(open, 6), r);
  ok(PR.current(save).week.week === 1, '6 days later: no new edition');
  playUntil(save, Sn.addDays(open, 7), r);
  var c2 = PR.current(save);
  ok(c2.week.week === 2 && c2.week.date === Sn.addDays(open, 7), 'day 7: week 2');
  ok(c2.rows.every(function (x) { return x.move === c2.previous.ranks[x.teamId] - x.rank; }), 'movement = previous rank − current rank');
  var again = PR.compute(save), first = PR.compute(save);
  ok(JSON.stringify(again) === JSON.stringify(first), 'same inputs → same scores');
  var parts = first[save.teams[0].id].parts;
  ok(Math.abs(parts.observedWeight - parts.games / (parts.games + PR.CONFIG.priorGames)) < 1e-12 && parts.observedWeight < 0.5, 'early season leans on the prior (weight ' + parts.observedWeight.toFixed(2) + ' after ' + parts.games + ' games)');
  // absences: injure a team's three best players for 30 days
  var tid = save.teams[3].id, roster = save.players.filter(function (p) { return p.teamId === tid; }), stars = roster.slice().sort(function (a, b) { return b.overall - a.overall; }).slice(0, 3);
  var before = PR.compute(save)[tid].score, code = Object.keys(require('../scripts/injuries.js').CATALOG)[0];
  stars.forEach(function (p, i) { p.injury = { id: 'test-inj-' + i, code: code, side: null, source: 'game', date: save.calendar.currentDate, returnDate: Sn.addDays(save.calendar.currentDate, 30) }; });
  var lost = RO.teamOverall(roster.filter(function (p) { return stars.indexOf(p) === -1; })) - RO.teamOverall(roster), after = PR.compute(save)[tid];
  ok(lost < 0 && Math.abs(after.score - before - PR.CONFIG.absencePerOvr * lost) < 1e-9 && after.parts.absenceOvr === lost, 'injured stars: score drops by ' + (PR.CONFIG.absencePerOvr * lost).toFixed(3) + ' (' + lost + ' OVR)');
  stars.forEach(function (p) { p.injury.returnDate = Sn.addDays(save.calendar.currentDate, 1); });
  ok(PR.compute(save)[tid].parts.absenceOvr === 0, 'day-to-day absences don’t count');
  stars.forEach(function (p) { delete p.injury; });
  // play the regular season out
  var finale = s.calendar.finale;
  playUntil(save, Sn.addDays(finale, 2), r);
  var fin = PR.current(save), weeks = save.powerRankings.seasons[Y].weeks;
  ok(fin.week.final && weeks.filter(function (w) { return w.final; }).length === 1, 'one final edition after the last regular-season game (' + weeks.length + ' editions)');
  ok(weeks.every(function (w, i) { return i === 0 || Sn.daysBetween(weeks[i - 1].date, w.date) >= 7 || w.final; }), 'editions at least 7 days apart (except the final)');
  ok(PR.process(save, Sn.addDays(finale, 20)) === null, 'nothing after the final edition');
  var st = ST.compute(save, Y), byPct = Object.keys(st.teams).sort(function (a, b) { var x = st.teams[a], z = st.teams[b]; return z.w / (z.w + z.l) - x.w / (x.w + x.l); });
  ok(byPct.some(function (id, i) { return fin.week.ranks[id] !== i + 1; }), 'rankings are not just the win% order');
  var copy = JSON.parse(JSON.stringify(save));
  ok(JSON.stringify(PR.current(copy)) === JSON.stringify(PR.current(save)), 'JSON round trip: same rankings');
  ok(D.validateDynasty(copy).valid, 'save valid');
  ok(!PR.isValid({ powerRankings: { seasons: { 2026: { weeks: [{ ranks: {} }] } } } }) && PR.isValid({}), 'isValid rejects a malformed store');
  // migration 38 → 39 on a season under way
  var old = JSON.parse(JSON.stringify(save)); delete old.powerRankings; old.schemaVersion = 38;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && PR.current(m) && PR.current(m).week.week === 1, 'migration 38 → 39 (→ current) publishes the current edition');
})();

console.log('B) overview and team directory');
(function () {
  var o = L.overview(save), reg = s.games.filter(function (g) { return g.phase === 'regular' && g.status !== 'canceled'; });
  ok(o.franchises === save.teams.length && o.rostered === save.players.filter(function (p) { return p.teamId; }).length && o.freeAgents === (save.freeAgents || []).length, 'counts');
  ok(o.gamesPlayed === reg.length && o.gamesRemaining === 0, 'games played / remaining (' + o.gamesPlayed + ')');
  ok(o.champion === null, 'no champion before the Finals end');
  var teams = L.teams(save);
  ok(teams.length === save.teams.length, 'directory lists every franchise');
  var t = teams[5], owner = save.owners.filter(function (x) { return x.teamId === t.id; })[0], coach = save.coaches.items[save.coaches.byTeam[t.id]];
  ok(t.owner === owner.name && t.coach.id === coach.id && t.gm && t.gm.name === save.trades.gms[t.id].name && !t.gm.user, 'owner, coach and CPU GM from the records');
  var u = teams.filter(function (x) { return x.id === save.userTeamId; })[0];
  ok(u.gm.user && u.gm.name === save.gm.name, 'your team: you as GM');
  var pay = FF.payrollStatus(save, t.id);
  ok(t.payroll === pay.payroll && t.capSpace === pay.capSpace, 'payroll and cap space from HDFranchiseFinance');
  ok(teams.every(function (x) { return x.championships === 0; }), 'no titles yet');
  var stt = ST.compute(save, Y);
  ok(teams.every(function (x) { return x.w === stt.teams[x.id].w && x.l === stt.teams[x.id].l; }), 'records from the standings');
})();

console.log('C) real games: averages and leaders');
(function () {
  var sv = league('sixteen'), Y2 = sv.calendar.seasonYear, op = S.season(sv, Y2).calendar.opening;
  Gs.advanceTo(sv, Sn.addDays(op, 12));
  engineSave = sv;
  var o = L.overview(sv), st = ST.compute(sv, Y2), pts = 0, g = 0;
  Object.keys(st.teams).forEach(function (id) { pts += st.teams[id].pf; g += st.teams[id].w + st.teams[id].l; });
  ok(o.averages && Math.abs(o.averages.ppg - pts / g) < 1e-9, 'league PPG = league points ÷ team games (' + o.averages.ppg.toFixed(1) + ')');
  ok(o.averages.offRtg > 80 && o.averages.offRtg < 140 && o.averages.pace > 80 && o.averages.pace < 120, 'ORtg ' + o.averages.offRtg.toFixed(1) + ', pace ' + o.averages.pace.toFixed(1));
  var ll = CS.leagueLeaders(sv, Y2, 'regular');
  ['pts', 'reb', 'ast', 'ws'].forEach(function (k) {
    var lead = L.leaders(sv, k, k === 'ws' ? 'totals' : 'perGame', 5), key = lead.key;
    var sorted = lead.rows.every(function (x, i) { return i === 0 || lead.rows[i - 1].value >= x.value; });
    ok(lead.rows.length >= 5 && sorted && ll[key] && ll[key].indexOf(lead.rows[0].id) !== -1, k + ': top 5 sorted, #1 = the league leader (' + lead.rows[0].name + ' ' + lead.rows[0].value.toFixed(1) + ')');
  });
  var fg = L.leaders(sv, 'fgPct', 'perGame', 5), qual = CS.qualifiedValues(sv, Y2, 'regular')['pct.fg'] || [];
  ok(fg.rows.every(function (x) { return qual.some(function (q) { return q.pid === x.id; }); }), 'FG%: only qualified players (' + qual.length + ' qualify)');
  ok(PR.current(sv) && PR.current(sv).week.week === 2, 'the engine path publishes editions too (week ' + (PR.current(sv) && PR.current(sv).week.week) + ')');
  var fresh = league('sixteen');
  ok(L.leaders(fresh, 'pts', 'perGame', 5).rows.length === 0 && L.overview(fresh).averages === null, 'new league: no leaders, no averages (empty states)');
})();

console.log('D) calendar and transactions');
(function () {
  var cal = L.calendar(save), ev = {};
  cal.events.forEach(function (e) { ev[e.key] = e; });
  ok(ev.tenDay.date === Rules.tenDayOpens(Y) && ev.guarantee.date === Rules.guaranteeDate(Y), '10-day and guarantee dates from the contract rules');
  ok(ev.opening.date === s.calendar.opening && ev.finale.date === s.calendar.finale && ev.playIn && ev.playIn.date === s.calendar.playInStart, 'season dates from the schedule; play-in listed in the play-in format');
  var dated = cal.events.filter(function (e) { return e.date; });
  ok(dated.every(function (e, i) { return i === 0 || dated[i - 1].date <= e.date; }), 'sorted by date');
  ok(cal.next && cal.next.major && cal.next.date >= save.calendar.currentDate && cal.events.filter(function (e) { return e.next; }).length === 1, 'next major event: ' + (cal.next && cal.next.label));
  ok(cal.events.every(function (e) { return e.state === (e.date == null ? 'tbd' : e.date < save.calendar.currentDate ? 'past' : e.date === save.calendar.currentDate ? 'today' : 'upcoming'); }), 'past / today / upcoming');
  var six = league('sixteen'), c6 = L.calendar(six);
  ok(!c6.events.some(function (e) { return e.key === 'playIn'; }) && !c6.events.some(function (e) { return e.key === 'preseason'; }) === !(S.season(six, six.calendar.seasonYear).config.preseasonGames > 0), 'no play-in without the play-in; preseason only with preseason games');
  var tx = L.recentTransactions(save, 6);
  ok(tx.every(function (t, i) { return !t.preDynasty && (i === 0 || tx[i - 1].date >= t.date); }), 'transactions: completed, newest first (' + tx.length + ')');
})();

console.log('E) injury report and hardship');
(function () {
  var sv = league('sixteen'), Y2 = sv.calendar.seasonYear, op = S.season(sv, Y2).calendar.opening, rr = rngFor(SEED * 31);
  sv.players.forEach(function (p) { p.injury = null; });
  playUntil(sv, Sn.addDays(op, 25), rr);
  var rep = L.injuryReport(sv);
  ok(rep.tracked && rep.rows.length === 0 && Object.keys(rep.hardship).every(function (k) { return !rep.hardship[k].state; }), 'no injuries: an empty report, no hardship (nothing generated)');
  var today = sv.calendar.currentDate, X = sv.teams[3].id, Yt = sv.teams[8].id;
  function hurt(p, code, back, days, extra) { p.injury = Object.assign({ id: 'v-' + p.id, code: code, side: 'L', source: 'game', date: Sn.addDays(today, -back), returnDate: Sn.addDays(today, days), days: back + days, seasonEnding: false }, extra || {}); }
  var NEED = FA.hardshipRules(sv).players, xs = sv.players.filter(function (p) { return p.teamId === X; }).slice(0, NEED), ys = sv.players.filter(function (p) { return p.teamId === Yt; });
  xs.forEach(function (p) { hurt(p, 'knee-sprain', 15, 40); });
  hurt(ys[0], 'ankle-sprain', 1, 2);
  hurt(ys[1], 'torn-acl', 3, 300, { seasonEnding: true });
  rep = L.injuryReport(sv);
  var by = {}; rep.rows.forEach(function (x) { by[x.id] = x; });
  ok(rep.rows.length === NEED + 2, (NEED + 2) + ' injured players listed (' + rep.rows.length + ')');
  ok(by[ys[0].id].severity === 'dtd' && by[ys[0].id].status === 'Day-to-Day' && by[ys[1].id].severity === 'season' && by[xs[0].id].severity === 'out', 'statuses from the injury system: Day-to-Day, Out, Out for season');
  var finals = S.season(sv, Y2).games.filter(function (g) { return (g.homeId === X || g.awayId === X) && g.status === 'final' && g.date > xs[0].injury.date && g.date <= today; }).length;
  ok(by[xs[0].id].gamesMissed === finals && finals > 0, 'games missed = the team’s completed games since the injury (' + finals + ')');
  ok(by[xs[0].id].returnDate === xs[0].injury.returnDate && by[xs[0].id].duration === 'months' && by[ys[0].id].duration === 'week' && by[ys[1].id].duration === 'long', 'return dates and expected-absence buckets');
  ok(by[xs[0].id].injury === 'left knee sprain' && by[xs[0].id].conference === sv.teams[3].conference, 'injury type and conference');
  ok(rep.rows.every(function (x, i) { return i === 0 || (rep.rows[i - 1].overall || 0) >= (x.overall || 0); }), 'sorted by overall');
  var H = rep.hardship[X], R = FA.hardshipRules(sv);
  ok(H.state === 'eligible' && !rep.hardship[Yt].state, 'hardship: ' + X + ' ' + H.state + ' (' + H.qualifying + ' of ' + R.players + ' needed), ' + Yt + ' not eligible');
  if (H.state === 'eligible') {
    var req = FA.requestHardship(sv, X, today);
    rep = L.injuryReport(sv);
    ok(req.approved && rep.hardship[X].state === 'approved' && rep.hardship[X].spots === req.spots && rep.hardship[X].approvedOn === today, 'approved exception shown with its spots');
  }
  sv.calendar.currentDate = Sn.addDays(today, 3);
  ok(!L.injuryReport(sv).rows.some(function (x) { return x.id === ys[0].id; }) && L.injuryReport(sv).rows.length === NEED + 1, 'a recovered player leaves the report');
  sv.injuries = { tracked: false };
  ok(!L.injuryReport(sv).tracked && L.injuryReport(sv).rows.length === 0, 'injuries not tracked: no report');
})();

console.log('F) transactions log');
(function () {
  var sv = league('sixteen'), Y2 = sv.calendar.seasonYear, op = S.season(sv, Y2).calendar.opening, rr = rngFor(SEED * 53);
  playUntil(sv, Sn.addDays(op, 20), rr);
  var all = L.transactionLog(sv, {}), pre = (sv.transactions.items || []).filter(function (t) { return t.preDynasty; }).length;
  ok(all.rows.every(function (x) { return x.kind !== 'tx' || !x.tx.preDynasty; }) && all.total === (sv.transactions.items || []).length - pre, 'pre-league reconstructed records left out (' + pre + ')');
  var A = sv.teams[2], B = sv.teams[6], pa = sv.players.filter(function (p) { return p.teamId === A.id; })[0], pb = sv.players.filter(function (p) { return p.teamId === B.id; })[0];
  var d1 = Sn.addDays(op, 3), d2 = Sn.addDays(op, 9), d3 = Sn.addDays(op, 15);
  TX.log(sv, { type: 'trade', key: 'v-trade', date: d2, assets: [{ kind: 'player', playerId: pa.id, from: A.id, to: B.id }, { kind: 'player', playerId: pb.id, from: B.id, to: A.id }] });
  TX.log(sv, { type: 'waived', key: 'v-waive', date: d1, playerIds: [pa.id], fromTeamIds: [A.id] });
  TX.log(sv, { type: 'signed-free-agent', key: 'v-sign', date: d3, playerIds: [pb.id], toTeamIds: [B.id], money: { total: 2000000, years: 1, aav: 2000000 } });
  TX.log(sv, { type: 'signed', key: 'v-old', date: Sn.addDays(op, -400), playerIds: [pb.id], toTeamIds: [B.id] });
  // a head-coach change: fire B's coach (the best assistant becomes interim), then hire a new one
  var cid = sv.coaches.byTeam[B.id], fired = CST.terminate(sv, cid, d2);
  var cand = CST.available(sv).filter(function (c) { return c.role !== 'assistant'; })[0] || CST.available(sv)[0];
  var hired = cand ? CST.hireHead(sv, B.id, cand.id, d3) : { done: false };
  all = L.transactionLog(sv, {});
  ok(all.rows.every(function (x, i) { return i === 0 || all.rows[i - 1].date >= x.date; }), 'newest first (' + all.rows.length + ' rows)');
  var staff = all.rows.filter(function (x) { return x.kind === 'staff'; });
  ok(fired.done && staff.some(function (x) { return x.type === 'coach-departed' && x.person.coachId === cid && x.date === d2 && x.teamIds[0] === B.id; }), 'head coach departure from the coach’s career record');
  ok(!fired.interim || staff.some(function (x) { return x.type === 'coach-interim' && x.date === d2; }), 'interim head coach named');
  ok(!hired.done || staff.some(function (x) { return x.type === 'coach-hired' && x.person.coachId === cand.id && x.date === d3; }), 'new head coach hired' + (hired.done ? '' : ' (no candidate)'));
  ok(!staff.some(function (x) { return x.date == null; }) && !staff.some(function (x) { return x.type === 'coach-hired' && x.date < op; }), 'no hires invented for the coaches the league began with');
  var cur = L.transactionLog(sv, { season: Y2 });
  ok(cur.rows.every(function (x) { return x.seasonYear === Y2; }) && !cur.rows.some(function (x) { return x.id === 'tx-' || (x.tx && x.tx.key === 'v-old'); }) && all.rows.some(function (x) { return x.tx && x.tx.key === 'v-old'; }), 'season filter');
  var ta = L.transactionLog(sv, { teamId: A.id });
  ok(ta.rows.length >= 2 && ta.rows.every(function (x) { return x.teamIds.indexOf(A.id) !== -1; }), 'franchise filter (both sides of a trade): ' + ta.rows.length);
  ok(L.transactionLog(sv, { teamId: B.id }).rows.some(function (x) { return x.tx && x.tx.key === 'v-trade'; }), 'the trade shows for the other team too');
  var tr = L.transactionLog(sv, { type: 'trades' }), wv = L.transactionLog(sv, { type: 'waived' }), st = L.transactionLog(sv, { type: 'staff' });
  ok(tr.rows.length === 1 && wv.rows.every(function (x) { return x.type === 'waived'; }) && wv.rows.length >= 1 && st.rows.length === staff.length, 'category and type filters');
  var rg = L.transactionLog(sv, { from: d1, to: d2 });
  ok(rg.rows.length >= 2 && rg.rows.every(function (x) { return x.date >= d1 && x.date <= d2; }) && !rg.rows.some(function (x) { return x.tx && x.tx.key === 'v-sign'; }), 'date range');
  ok(all.categories.some(function (c) { return c.id === 'staff'; }) && all.seasons.indexOf(Y2) !== -1 && all.types.trade === 'Trade', 'filter options from the data');
  // the GM fired and hired elsewhere: both in the log
  var g0 = sv.userTeamId;
  GO.fire(sv, d3, 'fired');
  var offer = sv.gmOffice.fired && sv.gmOffice.fired.offers[0], acc = offer ? GO.acceptJob(sv, offer) : { ok: false };
  var gm = L.transactionLog(sv, { type: 'staff' }).rows.filter(function (x) { return /^gm-/.test(x.type); });
  ok(acc.ok && gm.some(function (x) { return x.type === 'gm-departed' && x.teamIds[0] === g0; }) && gm.some(function (x) { return x.type === 'gm-hired' && x.teamIds[0] === offer; }), 'GM dismissed and hired: ' + gm.map(function (x) { return x.typeLabel; }).join(', '));
})();

console.log('G) league trends');
(function () {
  var sv = engineSave, Y2 = sv.calendar.seasonYear, rows = LT.seasons(sv, 'regular');
  ok(rows.length === 1 && rows[0].seasonYear === Y2, 'one season of trends');
  var b = LS.bucket(sv, Y2, 'regular', false), sum = { pts: 0, fg: 0, fga: 0, tp: 0, tpa: 0, ast: 0 }, tg = 0, poss = 0;
  Object.keys(b.c.teams).forEach(function (k) { var ts = b.c.teams[k]; Object.keys(sum).forEach(function (f) { sum[f] += ts.team[f]; }); tg += ts.g; poss += CS.possessions(ts.team, ts.opp); });
  var t = rows[0], pg = t.values.perGame, tot = t.values.totals, p100 = t.values.per100;
  ok(t.teamGames === tg && t.games * 2 === tg, 'team games = 2 × games (' + t.games + ')');
  ok(Math.abs(pg.pts - sum.pts / tg) < 1e-9 && Math.abs(tot.pts - sum.pts) < 1e-9 && Math.abs(p100.pts - 100 * sum.pts / poss) < 1e-9, 'points: per team game, totals, per 100 possessions');
  ok(Math.abs(pg.fgp - sum.fg / sum.fga) < 1e-12 && Math.abs(pg.tpp - sum.tp / sum.tpa) < 1e-12 && Math.abs(pg.twp - (sum.fg - sum.tp) / (sum.fga - sum.tpa)) < 1e-12, 'shooting % = makes ÷ attempts');
  ok(['fgp', 'tpp', 'ts', 'efg', 'astp', 'tpar', 'ortg', 'pace'].every(function (k) { return pg[k] === tot[k] && pg[k] === p100[k]; }), 'percentages and ratings identical on every basis');
  ok(Math.abs(pg.ortg - p100.pts) < 1e-9 && Math.abs(pg.astp - sum.ast / sum.fg) < 1e-12, 'ORtg = points per 100 possessions; AST% = AST ÷ FG');
  var paint = 0, fb = 0, n = 0;
  Object.keys(sv.gameLog.games).forEach(function (id) { var g = sv.gameLog.games[id]; if (g.phase !== 'regular' || !b.c.games[id]) return; n++; paint += g.extra.paint[0] + g.extra.paint[1]; fb += g.extra.fastBreak[0] + g.extra.fastBreak[1]; });
  ok(t.coverage.extra === t.games && n === t.games && Math.abs(pg.paint - paint / (2 * n)) < 1e-9 && Math.abs(tot.fb - fb) < 1e-9, 'paint / fast-break points = the box scores’ extras (' + pg.paint.toFixed(1) + ' / ' + pg.fb.toFixed(1) + ' per team game)');
  ok(t.minutes > 48 && t.minutes < 50, 'minutes per game ~48 (' + t.minutes.toFixed(2) + ')');
  // migration 39 → 40 rebuilds the sums from the kept box scores
  var old = JSON.parse(JSON.stringify(sv)); Object.keys(old.leagueStats.seasons).forEach(function (y) { Object.keys(old.leagueStats.seasons[y]).forEach(function (k) { delete old.leagueStats.seasons[y][k].ex; }); });
  old.schemaVersion = 39;
  var m = D.migrate(old), mb = LS.bucket(m, Y2, 'regular', false);
  ok(m.schemaVersion === D.SCHEMA_VERSION && JSON.stringify(mb.ex) === JSON.stringify(b.ex) && D.validateDynasty(m).valid, 'migration 39 → 40 rebuilds paint / fast-break sums: ' + JSON.stringify(mb.ex));
  // pruned box scores: partial coverage, totals withheld
  var part = JSON.parse(JSON.stringify(old)), keep = 0; part.schemaVersion = 39;
  Object.keys(part.gameLog.games).forEach(function (id, i) { if (i % 2) delete part.gameLog.games[id]; else keep++; });
  var pm = D.migrate(part), pr = LT.summarize(pm, Y2, 'regular');
  ok(pr.coverage.extra < pr.coverage.games && pr.values.perGame.paint != null && pr.values.totals.paint === null && pr.values.per100.fb === null, 'partial coverage: per-game average from ' + pr.coverage.extra + ' of ' + pr.coverage.games + ' games, totals withheld');
  ok(LT.UNAVAILABLE.map(function (u) { return u.id; }).join() === 'mid,iso,post' && LT.STATS.length === 28, 'mid-range / isolation / post-up reported unavailable');
  var fresh = league('sixteen');
  ok(LT.seasons(fresh, 'regular').length === 0 && LT.seasons(fresh, 'playoffs').length === 0, 'new league: no trends yet');
  // custom game length: 6-minute quarters → about 24 minutes a game
  var short = league('sixteen'); short.league.rules.quarterMinutes = 6;
  var so = S.season(short, short.calendar.seasonYear).calendar.opening;
  Gs.advanceTo(short, Sn.addDays(so, 3));
  var sr = LT.seasons(short, 'regular')[0];
  ok(sr && sr.minutes > 23.9 && sr.minutes < 26 && sr.values.perGame.pts < pg.pts * 0.7, 'custom quarters: ' + (sr && sr.minutes.toFixed(2)) + ' minutes, ' + (sr && sr.values.perGame.pts.toFixed(1)) + ' PPG (per-game values as played)');
})();

console.log('H) records and history');
(function () {
  var sv = engineSave, Y2 = sv.calendar.seasonYear;
  // single game: the best box-score lines of every recorded game
  var best = {};
  Object.keys(sv.gameLog.games).forEach(function (id) {
    var rec = sv.gameLog.games[id]; if (rec.phase !== 'regular') return;
    GL.box(rec).forEach(function (side) { side.lines.forEach(function (l) { var v = GH.values(l); if (!v) return; LR.GAME_STATS.forEach(function (st) { var k = st[0]; (best[k] = best[k] || []).push(v[k]); }); }); });
  });
  var allOk = LR.GAME_STATS.every(function (st) {
    var k = st[0], top = best[k].slice().sort(function (a, b) { return b - a; }), list = sv.leagueRecords.games.regular[k];
    return list.length >= Math.min(LR.KEEP, top.filter(function (v) { return v > 0; }).length) && list.every(function (e, i) { return e[0] === top[i]; });
  });
  ok(allOk, 'single-game lists = the best box-score lines, in order (' + LR.GAME_STATS.map(function (x) { return x[0]; }).join(' ') + ')');
  var g = LR.gameRecords(sv, 'regular', 'pts', 10);
  ok(g.rows[0].value === Math.max.apply(null, best.pts) && g.rows.every(function (x, i) { return i === 0 || (x.value === g.rows[i - 1].value ? x.rank === g.rows[i - 1].rank : x.rank === i + 1); }), 'points record ' + g.rows[0].value + ' by ' + g.rows[0].player.name + '; ties share a rank');
  ok(g.rows[0].opponent && g.rows[0].team && g.rows[0].date && sv.gameLog.games[g.rows[0].gameId], 'record row has team, opponent, date and its game');
  var before = JSON.stringify(sv.leagueRecords);
  LR.recordGame(sv, sv.gameLog.games[g.rows[0].gameId]);
  ok(JSON.stringify(sv.leagueRecords) === before, 'recording a game twice changes nothing');
  ok(LR.gameRecords(sv, 'postseason', 'pts', 10).rows.length === 0, 'postseason book empty before the playoffs');
  ok(LR.isValid(sv.leagueRecords) && D.validateDynasty(sv).valid, 'store valid');
  var old = JSON.parse(JSON.stringify(sv)); delete old.leagueRecords; old.schemaVersion = 40;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && JSON.stringify(m.leagueRecords.games) === JSON.stringify(sv.leagueRecords.games) && m.leagueRecords.partial.regular.length === 0, 'migration 40 → 41 rebuilds the book from the kept box scores');
  var cut = JSON.parse(JSON.stringify(old)), gone = 0;
  Object.keys(cut.gameLog.games).forEach(function (id, i) { if (i % 3) { delete cut.gameLog.games[id]; gone++; } });
  var pm = D.migrate(cut), plist = pm.leagueRecords.games.regular.pts, highs = 0;
  Object.keys(pm.gameHighs.players).forEach(function (pid) { var h = pm.gameHighs.players[pid][Y2 + '|regular']; if (h && h.h.pts && h.h.pts[0] >= plist[plist.length - 1][0]) highs++; });
  ok(pm.leagueRecords.partial.regular.indexOf(Y2) !== -1 && plist[0][0] === sv.leagueRecords.games.regular.pts[0][0] && plist.every(function (e) { return e[2] && e[4]; }), 'box scores gone: season marked partial, the record still found through game highs (' + gone + ' boxes removed)');
  // season and career
  var q = CS.qualifiedValues(sv, Y2, 'regular'), sr = LR.seasonRecords(sv, 'regular', 'pg.pts', 10);
  ok(sr.rows[0].value === Math.max.apply(null, q['pg.pts'].map(function (x) { return x.v; })) && sr.rows.every(function (x) { return q['pg.pts'].some(function (y) { return y.pid === x.pid; }); }), 'season PPG record from the qualified players');
  var fg = LR.seasonRecords(sv, 'regular', 'pct.fg', 10);
  ok(fg.rows.every(function (x) { return (q['pct.fg'] || []).some(function (y) { return y.pid === x.pid; }); }), 'season FG% record: qualified only (' + fg.rows.length + ')');
  var cr = LR.careerRecords(sv, 'regular', 'pts', 10), sums = {};
  Object.keys(sv.careerStats.players).forEach(function (pid) { sv.careerStats.players[pid].forEach(function (st) { if (st.competition === 'regular') sums[pid] = (sums[pid] || 0) + st.pts; }); });
  var maxC = Math.max.apply(null, Object.keys(sums).map(function (k) { return sums[k]; }));
  ok(cr.rows[0].value === maxC, 'career points = summed stints (' + maxC + ')');
  var ws = LR.careerRecords(sv, 'regular', 'ws', 10);
  ok(ws.rows.length === 10 && ws.rows.every(function (x, i) { return i === 0 || ws.rows[i - 1].value >= x.value; }), 'career Win Shares sorted');
  var top = cr.rows[0].pid, pl = sv.players.filter(function (p) { return p.id === top; })[0];
  sv.players = sv.players.filter(function (p) { return p !== pl; }); sv.retiredPlayers = (sv.retiredPlayers || []).concat([pl]);
  var cr2 = LR.careerRecords(sv, 'regular', 'pts', 10);
  ok(cr2.rows[0].pid === top && cr2.rows[0].player.retired && cr2.rows[0].player.name === cr.rows[0].player.name, 'retired player keeps his record');
  sv.retiredPlayers = sv.retiredPlayers.filter(function (p) { return p !== pl; }); sv.players.push(pl);

  // team records and history on the seeded season (section A played the whole regular season)
  var sY = S.season(save, Y), reg = sY.games.filter(function (x) { return x.phase === 'regular'; }), st = ST.compute(save, Y);
  var wins = Object.keys(st.teams).map(function (t) { return st.teams[t].w; });
  ok(LR.teamRecords(save, 'regular', 'mostWins').rows[0].value === Math.max.apply(null, wins) && LR.teamRecords(save, 'regular', 'fewestWins').rows[0].value === Math.min.apply(null, wins), 'most / fewest wins from the standings');
  var bestRun = 0, worst = 0;
  save.teams.forEach(function (t) {
    var games = reg.filter(function (x) { return x.homeId === t.id || x.awayId === t.id; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }), w = 0, l = 0;
    games.forEach(function (x) { var won = (x.homeId === t.id) === (x.homeScore > x.awayScore); if (won) { w++; l = 0; } else { l++; w = 0; } bestRun = Math.max(bestRun, w); worst = Math.max(worst, l); });
  });
  ok(LR.teamRecords(save, 'regular', 'winStreak').rows[0].value === bestRun && LR.teamRecords(save, 'regular', 'loseStreak').rows[0].value === worst, 'streaks by brute force (' + bestRun + ' / ' + worst + ')');
  var hs = Math.max.apply(null, reg.map(function (x) { return Math.max(x.homeScore, x.awayScore); })), mg = Math.max.apply(null, reg.map(function (x) { return Math.abs(x.homeScore - x.awayScore); }));
  ok(LR.teamRecords(save, 'regular', 'highScore').rows[0].value === hs && LR.teamRecords(save, 'regular', 'margin').rows[0].value === mg, 'highest score ' + hs + ', largest margin ' + mg);
  var h0 = LR.history(save).filter(function (x) { return x.seasonYear === Y; })[0];
  ok(h0.regularComplete && h0.best && h0.best[0].w === Math.max.apply(null, wins) && h0.champion === null && h0.finals === null && LR.teamRecords(save, 'regular', 'titles').rows.length === 0, 'history before the Finals: best record, no champion, no titles');
  // play the postseason with seeded results
  var rr = rngFor(SEED * 97), guard = 0;
  while (!sY.postseason.champion && guard++ < 400) {
    var day = sY.games.filter(function (x) { return x.phase !== 'regular' && x.status === 'scheduled'; }).map(function (x) { return x.date; }).sort()[0];
    if (!day) break;
    sY.games.filter(function (x) { return x.date === day && x.phase !== 'regular' && x.status === 'scheduled'; }).forEach(function (x) { play(save, x, rr); });
  }
  var h1 = LR.history(save).filter(function (x) { return x.seasonYear === Y; })[0], fin = sY.series.filter(function (x) { return x.round === 'finals'; })[0];
  ok(h1.champion === sY.postseason.champion && h1.finals && h1.finals.runnerUp === (fin.winnerId === fin.topId ? fin.bottomId : fin.topId) && h1.finals.score === fin.wins[fin.winnerId] + '–' + fin.wins[h1.finals.runnerUp], 'after the Finals: champion, runner-up and series ' + (h1.finals && h1.finals.score));
  var tt = LR.teamRecords(save, 'postseason', 'titles');
  ok(tt.rows.length === 1 && tt.rows[0].teamId === h1.champion && tt.rows[0].value === 1, 'championships record');
  ok(LR.teamRecords(save, 'postseason', 'winStreak').rows.length > 0 && LR.teamRecords(save, 'postseason', 'highScore').rows.every(function (x) { var gg = sY.games.filter(function (y) { return y.id === x.gameId; })[0]; return gg && gg.phase !== 'regular'; }), 'postseason team records use postseason games only');
})();

console.log('I) franchise records');
(function () {
  var sv = engineSave, Y2 = sv.calendar.seasonYear, FH = require('../scripts/franchise-history.js');
  // per franchise: the best lines its players had in its games
  var best = {};
  Object.keys(sv.gameLog.games).forEach(function (id) {
    var rec = sv.gameLog.games[id]; if (rec.phase !== 'regular') return;
    GL.box(rec).forEach(function (side, t) {
      var tid = rec.teams[t].id, b = best[tid] = best[tid] || {};
      side.lines.forEach(function (l) { var v = GH.values(l); if (!v) return; LR.GAME_STATS.forEach(function (st) { (b[st[0]] = b[st[0]] || []).push(v[st[0]]); }); });
    });
  });
  var teams = Object.keys(best), bad = [];
  teams.forEach(function (tid) {
    LR.GAME_STATS.forEach(function (st) {
      var k = st[0], top = best[tid][k].filter(function (v) { return v > 0; }).sort(function (a, b) { return b - a; }), list = sv.leagueRecords.teams[tid] && sv.leagueRecords.teams[tid].regular[k] || [];
      var good = list.length >= Math.min(LR.KEEP_TEAM, top.length) && list.every(function (e, i) { return e[0] === top[i] && e[2] === tid; });
      if (!good) bad.push(tid + ':' + k);
    });
  });
  ok(teams.length === sv.teams.length && !bad.length, 'every franchise’s single-game lists = its own best box-score lines (' + teams.length + ' franchises)' + (bad.length ? ' bad: ' + bad.slice(0, 5) : ''));
  var t0id = teams[0], fr = FH.records(sv, t0id, 'regular', 'game', 'pts');
  ok(fr.rows.length && fr.rows.every(function (x) { return x.teamId === t0id && x.gameId; }) && fr.rows[0].value === Math.max.apply(null, best[t0id].pts), 'franchise points record ' + fr.rows[0].value + ' (' + t0id + ')');
  var before = JSON.stringify(sv.leagueRecords);
  LR.recordGame(sv, sv.gameLog.games[fr.rows[0].gameId]);
  ok(JSON.stringify(sv.leagueRecords) === before, 'recording a game twice changes no franchise list');
  var old = JSON.parse(JSON.stringify(sv)); delete old.leagueRecords.teams; delete old.leagueRecords.teamsPartial; old.leagueRecords.version = 1; old.schemaVersion = 41;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && JSON.stringify(m.leagueRecords.teams) === JSON.stringify(sv.leagueRecords.teams) && JSON.stringify(m.leagueRecords.games) === JSON.stringify(sv.leagueRecords.games) && m.leagueRecords.teamsPartial.regular.length === 0 && D.validateDynasty(m).valid,
    'migration 41 → 42 rebuilds the franchise books, league book untouched');
  // leaders: stints with the franchise only; a traded player's parts add up to his career
  var tid = sv.teams[3].id, sums = {};
  Object.keys(sv.careerStats.players).forEach(function (pid) { sv.careerStats.players[pid].forEach(function (st) { if (st.competition === 'regular' && st.teamId === tid) sums[pid] = (sums[pid] || 0) + st.pts; }); });
  var ld = FH.leaders(sv, tid, 'regular', 'pts'), maxP = Math.max.apply(null, Object.keys(sums).map(function (k) { return sums[k]; }));
  ok(ld.rows[0].value === maxP && ld.rows.every(function (x) { return x.value === sums[x.pid] && x.games > 0 && x.seasons >= 1; }), 'franchise points leaders = stints with it (' + maxP + ')');
  // split a player across two teams by hand: each franchise counts its part only
  var pid = ld.rows[0].pid, stints = sv.careerStats.players[pid], mine = stints.filter(function (x) { return x.competition === 'regular' && x.teamId === tid; })[0];
  var other = sv.teams.filter(function (t) { return t.id !== tid; })[0].id, part = Object.assign({}, mine, { teamId: other, pts: 1000, g: 10, gs: 10 });
  stints.push(part); sv.careerStats.games['fake-split'] = true;
  var here = FH.leaders(sv, tid, 'regular', 'pts').rows.filter(function (x) { return x.pid === pid; })[0], there = FH.leaders(sv, other, 'regular', 'pts').rows.filter(function (x) { return x.pid === pid; })[0];
  var career = LR.careerRecords(sv, 'regular', 'pts', 50).rows.filter(function (x) { return x.pid === pid; })[0];
  ok(here.value === maxP && there && there.value === 1000 && career.value === maxP + 1000, 'traded player: ' + here.value + ' here + 1000 there = ' + career.value + ' career');
  stints.pop(); delete sv.careerStats.games['fake-split'];
  // season records: values from the franchise's stints only, qualified
  var q = CS.qualifiedValues(sv, Y2, 'regular', tid), sr = FH.records(sv, tid, 'regular', 'season', 'pg.pts');
  var onTeam = function (p) { return sv.careerStats.players[p].some(function (x) { return x.seasonYear === Y2 && x.competition === 'regular' && x.teamId === tid; }); };
  ok(sr.rows.length && sr.rows.every(function (x) { return onTeam(x.pid) && q['pg.pts'].some(function (y) { return y.pid === x.pid && y.v === x.value; }); }) && sr.rows[0].value === Math.max.apply(null, q['pg.pts'].map(function (y) { return y.v; })), 'season PPG with the franchise: qualified values from its stints');
  // team records: the league rows for this franchise, same order
  ['mostWins', 'winStreak', 'loseStreak', 'highScore', 'margin'].forEach(function (id) {
    var lg = LR.teamRecords(save, 'regular', id, 2000).rows.filter(function (x) { return x.teamId === save.teams[5].id; }).slice(0, 10).map(function (x) { return x.value; });
    var fx = FH.records(save, save.teams[5].id, 'regular', 'team', id).rows.map(function (x) { return x.value; });
    ok(JSON.stringify(lg) === JSON.stringify(fx.slice(0, lg.length)) && FH.records(save, save.teams[5].id, 'regular', 'team', id).rows.every(function (x) { return x.teamId === save.teams[5].id; }), 'team record ' + id + ': the league rows for the franchise (' + fx.slice(0, 3).join(', ') + ')');
  });
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
