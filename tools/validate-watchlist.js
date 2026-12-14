#!/usr/bin/env node
/* Validates HDWatchList (scripts/watchlist.js) with a real league:
     A setup: schema, empty store, valid save, migration from 45 (history before it isn't news)
     B editing: players anywhere (roster, free agent, prospect, retired) and teams by permanent id;
       categories (valid ids only, a default), shared custom labels (cleaned up when unused),
       notes (capped), mute, remove, toggle; invalid stores are rejected
     C snapshots: written once when added, never regenerated; "when added vs now"
     D alerts from the transaction log: a watched player's release (player + team alerts), muted
       and unwatched entries stay silent, no duplicates, the cursor moves
     E alerts from a player's own record: injury (and clearance), trade request, final contract
       season, retirement (archived, kept on the list)
     F trade status: request, the user's block / untouchables, ineligible (no-trade clause),
       free agent, prospect (scouted ratings only)
     G alert feed: newest first, filters, read / unread, mark all read, remove, cap; overview counts
     H simulation: daily processing over real days, save stays valid, game results unchanged
       (the Watch List draws no random numbers)
     I analysis (HDWatchIntel) on synthetic box scores: windows, baselines, polarity, hot / cold,
       breakout (age / minutes rule), slump, short samples, role changes; analysis alerts start
       quiet, fire once per change, respect cooldowns; milestones, award races, a CPU team's
       official strategy; team outlook (official vs projection) and the matchup
     J notification frequency: all / significant / daily / weekly / muted, held alerts, validation
   Usage: node tools/validate-watchlist.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var fakeUUID = function () { return 'wl-check-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: fakeUUID }, configurable: true, writable: true }); } catch (e) { /* keep the real one */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var FA = require('../scripts/free-agency.js');
var T = require('../scripts/trades.js');
var K = require('../scripts/contracts.js');
var S = require('../scripts/season.js');
var W = require('../scripts/watchlist.js');
var I = require('../scripts/watchlist-intel.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(clone(s)); return v.valid ? '' : v.errors.join('; '); }
function roster(s, tid) { return s.players.filter(function (p) { return p.teamId === tid; }); }
function maxSeq(s) { return s.transactions.items.reduce(function (m, t) { return Math.max(m, t.seq || 0); }, 0); }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'Watch League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var user = base.userTeamId, Y = base.calendar.seasonYear;
var cpuTeams = base.teams.filter(function (t) { return t.id !== user; });
var cpu = cpuTeams[0].id;
console.log('League (seed ' + SEED + ') on ' + base.calendar.currentDate);

console.log('A) setup');
(function () {
  var s = clone(base);
  ok(s.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION >= 46 && W.isValid(s.watchlist), 'schema ' + s.schemaVersion + ', watch list valid');
  ok(!Object.keys(s.watchlist.players).length && !Object.keys(s.watchlist.teams).length && !s.watchlist.alerts.length, 'empty store');
  ok(s.watchlist.txSeq === maxSeq(s), 'cursor starts after the existing transaction history (' + s.watchlist.txSeq + ')');
  ok(!valid(s), 'new dynasty validates ' + valid(s));
  var old = clone(base); delete old.watchlist; old.schemaVersion = 45;
  var m = D.migrate(old);
  ok(m.schemaVersion === 46 && W.isValid(m.watchlist) && m.watchlist.txSeq === maxSeq(m) && !valid(m), 'migration 45 → 46: empty store, cursor at the end of history ' + valid(m));
  ok(W.process(m, m.calendar.currentDate).length === 0, 'nothing old reported after migration');
})();

console.log('B) editing');
(function () {
  var s = clone(base);
  var rp = roster(s, cpu)[0], fa = s.freeAgents[0], pr = s.draft.prospects[0];
  ok(W.add(s, 'player', rp.id).ok && W.add(s, 'player', fa.id).ok && W.add(s, 'player', pr.id).ok, 'adds a rostered player, a free agent and a draft prospect');
  ok(s.watchlist.players[rp.id].categories.join() === 'general' && s.watchlist.players[pr.id].categories.join() === 'draft-prospect', 'default categories (general / draft prospect)');
  ok(W.add(s, 'player', 'pl-nobody').ok === false && W.add(s, 'team', 'fr-nope').ok === false && W.add(s, 'pick', 'x').ok === false, 'unknown ids and kinds refused');
  ok(W.add(s, 'player', rp.id).already === true && Object.keys(s.watchlist.players).length === 3, 'adding twice keeps one entry');
  ok(W.add(s, 'team', cpu, ['rival', 'bogus']).ok && s.watchlist.teams[cpu].categories.join() === 'rival', 'team added; invalid categories dropped');
  W.setCategories(s, 'player', rp.id, ['trade-target', 'hot', 'nope', 'contract']);
  ok(s.watchlist.players[rp.id].categories.join() === 'trade-target,contract,hot', 'categories kept in catalog order, invalid ones dropped');
  W.toggleCategory(s, 'player', rp.id, 'hot');
  ok(s.watchlist.players[rp.id].categories.indexOf('hot') === -1, 'toggle category off');
  var l1 = W.addLabel(s, 'player', rp.id, '  Deadline   target  '), l2 = W.addLabel(s, 'team', cpu, 'deadline TARGET');
  ok(l1 === 'Deadline target' && l2 === 'Deadline target' && s.watchlist.labels.length === 1, 'labels cleaned and shared case-insensitively');
  ok(W.addLabel(s, 'player', rp.id, '   ') === null, 'blank label refused');
  W.removeLabel(s, 'player', rp.id, 'Deadline target');
  ok(s.watchlist.labels.length === 1, 'label still used by the team stays in the list');
  W.removeLabel(s, 'team', cpu, 'Deadline target');
  ok(s.watchlist.labels.length === 0, 'unused label leaves the list');
  W.setNote(s, 'player', rp.id, 'x'.repeat(5000));
  ok(s.watchlist.players[rp.id].note.length === W.CONFIG.maxNote && s.watchlist.players[rp.id].notedAt === s.calendar.currentDate, 'note capped, dated');
  W.setNote(s, 'player', rp.id, '');
  ok(s.watchlist.players[rp.id].notedAt === null, 'cleared note has no date');
  ok(W.setMuted(s, 'player', fa.id, true) && s.watchlist.players[fa.id].muted === true, 'mute');
  ok(W.toggle(s, 'player', fa.id) === false && !W.isWatched(s, 'player', fa.id) && !s.watchlist.seen[fa.id], 'toggle off removes the entry and its state');
  ok(W.toggle(s, 'player', fa.id) === true && W.isWatched(s, 'player', fa.id), 'toggle on adds it back');
  ok(W.remove(s, 'player', pr.id) && !W.remove(s, 'player', pr.id), 'remove (once)');
  ok(!valid(s), 'save valid after editing ' + valid(s));
  var bad = clone(s.watchlist); bad.players[rp.id].categories = ['made-up'];
  var bad2 = clone(s.watchlist); bad2.alerts = [{ id: 'x' }];
  ok(!W.isValid(bad) && !W.isValid(bad2) && !W.isValid(null), 'invalid stores rejected');
})();

console.log('C) snapshots');
var simmed = (function () {
  var s = clone(base);
  var stars = s.players.filter(function (p) { return p.teamId !== user; }).sort(function (a, b) { return b.overall - a.overall; }).slice(0, 15);
  stars.forEach(function (p) { W.add(s, 'player', p.id); });
  cpuTeams.slice(0, 3).forEach(function (t) { W.add(s, 'team', t.id); });
  var snaps = clone({ p: s.watchlist.players, t: s.watchlist.teams });
  for (var i = 0; i < 25; i++) G.advanceDay(s);
  var same = Object.keys(snaps.p).every(function (id) { return JSON.stringify(snaps.p[id].snap) === JSON.stringify(s.watchlist.players[id].snap); }) &&
    Object.keys(snaps.t).every(function (id) { return JSON.stringify(snaps.t[id].snap) === JSON.stringify(s.watchlist.teams[id].snap); });
  ok(same, 'snapshots unchanged after 25 days');
  var pid = stars[0].id, cmp = W.compare(s, 'player', pid);
  var ppg = cmp.filter(function (r) { return r.key === 'ppg'; })[0];
  ok(ppg && ppg.then === null && typeof ppg.now === 'number', 'compare: no PPG when added (preseason), now ' + (ppg && ppg.now && ppg.now.toFixed(1)));
  var tc = W.compare(s, 'team', cpuTeams[0].id), rec = tc.filter(function (r) { return r.key === 'record'; })[0];
  ok(rec && rec.then === '0-0' && /^\d+-\d+$/.test(rec.now) && rec.now !== '0-0', 'compare: team record ' + (rec && rec.then) + ' → ' + (rec && rec.now));
  var row = W.playerRow(s, pid);
  ok(row.stats.gp > 0 && row.contract && row.contract.salary > 0 && row.morale && typeof row.morale.value === 'number' && row.teamAbbr, 'player row: stats, contract, morale, team');
  var tr = W.teamRow(s, cpuTeams[0].id);
  ok(tr.w + tr.l > 0 && tr.ortg > 0 && tr.drtg > 0 && tr.pace > 0 && tr.payroll > 0 && tr.ovr > 0 && ['Contending', 'Rebuilding', 'Middle of the pack'].indexOf(tr.directionLabel) !== -1, 'team row: record, ratings, payroll, OVR, official direction (' + tr.directionLabel + ')');
  ok(!valid(s), 'valid after 25 simulated days ' + valid(s));
  return s;
})();

console.log('D) alerts from transactions');
(function () {
  var s = clone(base);
  var mine = roster(s, user).sort(function (a, b) { return a.overall - b.overall; });
  var watched = mine[0], muted = mine[1], other = mine[2];
  W.add(s, 'player', watched.id); W.add(s, 'player', muted.id); W.setMuted(s, 'player', muted.id, true);
  FA.release(s, user, watched.id); FA.release(s, user, muted.id); FA.release(s, user, other.id);
  var a = W.process(s, s.calendar.currentDate);
  var pa = a.filter(function (x) { return x.kind === 'player'; });
  ok(pa.length === 1 && pa[0].entityId === watched.id && /Waived|Released/.test(pa[0].headline) && /Charlotte/.test(pa[0].detail), 'release of a watched player: ' + (pa[0] && pa[0].headline + ' — ' + pa[0].detail));
  ok(!a.some(function (x) { return x.entityId === muted.id || x.entityId === other.id; }), 'muted and unwatched players stay silent');
  ok(W.process(s, s.calendar.currentDate).length === 0, 'reprocessing adds nothing');
  ok(s.watchlist.txSeq === maxSeq(s), 'cursor at the latest transaction');
  // a watched team hears about its moves
  W.add(s, 'team', user);
  var p4 = roster(s, user).sort(function (a, b) { return a.overall - b.overall; })[0];
  FA.release(s, user, p4.id);
  var ta = W.process(s, s.calendar.currentDate).filter(function (x) { return x.kind === 'team'; });
  ok(ta.length === 1 && ta[0].entityId === user && ta[0].detail.indexOf(p4.lastName) !== -1, 'watched team: ' + (ta[0] && ta[0].headline + ' — ' + ta[0].detail));
  ok(W.isWatched(s, 'player', watched.id) && W.playerRow(s, watched.id).where === 'free-agent', 'released player stays watched (now a free agent)');
})();

console.log('E) alerts from player records');
(function () {
  var s = clone(base), d = s.calendar.currentDate;
  var p = roster(s, cpu).sort(function (a, b) { return b.overall - a.overall; })[0];
  W.add(s, 'player', p.id);
  p.injury = { id: 'inj-check-1', code: 'knee-sprain', side: 'L', source: 'game', date: d, returnDate: S.addDays(d, 20), days: 20 };
  var a = W.process(s, d);
  ok(a.length === 1 && a[0].category === 'injury' && /Out with a left knee sprain/.test(a[0].detail) && /expected back/.test(a[0].detail), 'injury: ' + (a[0] && a[0].detail));
  ok(W.process(s, d).length === 0, 'same injury reported once');
  ok(W.playerRow(s, p.id).injury && W.playerRow(s, p.id).injury.returnDate === S.addDays(d, 20), 'injury shown in the row');
  delete p.injury;
  a = W.process(s, d);
  ok(a.length === 1 && /Cleared to return/.test(a[0].headline), 'cleared to return');
  p.condition = p.condition || {}; p.condition.tradeRequestAt = d;
  a = W.process(s, d);
  ok(a.length === 1 && a[0].category === 'morale' && /Trade request/.test(a[0].headline), 'trade request alert');
  ok(W.tradeStatus(s, W.findPlayer(s, p.id)) === 'request', 'status: Confirmed Trade Request');
  delete p.condition.tradeRequestAt;
  ok(W.tradeStatus(s, W.findPlayer(s, p.id)) !== 'request', 'no request record → never called a request (low morale alone doesn’t count)');
  // final contract season: a longer deal cut back to end this season
  var q = roster(s, cpu).filter(function (x) { var c = K.activeContract(s, x.id); return c && c.years.length > 1 && c.years[c.years.length - 1].seasonYear > Y && !c.years.some(function (y) { return y.option; }); })[0];
  if (q) {
    W.add(s, 'player', q.id);
    var c = K.activeContract(s, q.id); c.years = c.years.filter(function (y) { return y.seasonYear <= Y; });
    a = W.process(s, d);
    ok(a.length === 1 && a[0].category === 'contract' && /Final contract season/.test(a[0].headline) && /free agent in the \d{4} offseason/.test(a[0].detail), 'final contract season: ' + (a[0] && a[0].detail));
  } else ok(true, 'final-season check skipped (no multi-year deal without options)');
  // retirement
  var r = roster(s, cpu).sort(function (a, b) { return a.overall - b.overall; })[0];
  W.add(s, 'player', r.id);
  var res = D.retirePlayer(s, r.id, d);
  a = W.process(s, d);
  ok(res.retired !== false && a.some(function (x) { return x.entityId === r.id && x.category === 'retirement'; }), 'retirement alert');
  ok(W.isWatched(s, 'player', r.id) && s.watchlist.players[r.id].archived === d && W.overview(s).archived === 1, 'retired player archived, still on the list');
  ok(W.playerRow(s, r.id).where === 'retired' && W.playerRow(s, r.id).tradeStatus === 'retired', 'retired row');
  ok(!valid(s), 'valid ' + valid(s));
})();

console.log('F) trade status');
(function () {
  var s = clone(base);
  var mine = roster(s, user), a1 = mine[0], a2 = mine[1], a3 = mine[2];
  T.setStatus(s, { kind: 'player', id: a1.id }, 'block'); T.setStatus(s, { kind: 'player', id: a2.id }, 'untouchable');
  ok(W.tradeStatus(s, W.findPlayer(s, a1.id)) === 'block' && W.tradeStatus(s, W.findPlayer(s, a2.id)) === 'untouchable' && W.tradeStatus(s, W.findPlayer(s, a3.id)) === 'own', 'your block / untouchables / your roster');
  var cp = roster(s, cpu)[0], c = K.activeContract(s, cp.id);
  c.clauses = Object.assign({}, c.clauses, { noTrade: true });
  var row = W.playerRow(s, cp.id);
  ok(row.tradeStatus === 'ineligible' && row.issue && /no-trade/.test(row.issue.text), 'ineligible: ' + (row.issue && row.issue.text));
  ok(W.tradeStatus(s, W.findPlayer(s, s.freeAgents[0].id)) === 'free-agent', 'free agent');
  var pr = s.draft.prospects[0];
  W.add(s, 'player', pr.id);
  var prow = W.playerRow(s, pr.id), DR = require('../scripts/draft.js'), view = DR.view(s, user, pr);
  ok(prow.tradeStatus === 'prospect' && prow.scouted && prow.ovr === view.overall && prow.pot === view.potential && prow.stats === null, 'prospect: your scouts’ read only (' + prow.ovr + '/' + prow.pot + ')');
  // analysis only: 'opportunity' never claims a block, and never appears for a contender's young core
  var counts = {};
  s.players.filter(function (p) { return p.teamId && p.teamId !== user; }).forEach(function (p) { var st = W.tradeStatus(s, W.findPlayer(s, p.id)); counts[st] = (counts[st] || 0) + 1; });
  ok(!counts.block && !counts.untouchable && (counts.unavailable || 0) > 0, 'CPU players: ' + JSON.stringify(counts) + ' (no CPU trading block)');
})();

console.log('G) alert feed and overview');
(function () {
  var s = clone(simmed), d0 = s.calendar.currentDate;
  // a few events of our own on top of whatever the 25 days produced
  Object.keys(s.watchlist.players).slice(0, 3).forEach(function (id, i) {
    var p = W.findPlayer(s, id).player;
    if (!p.injury) p.injury = { id: 'inj-feed-' + i, code: 'ankle-sprain', side: 'L', source: 'game', date: d0, returnDate: S.addDays(d0, 6 + i), days: 6 + i };
  });
  W.process(s, d0);
  var n = s.watchlist.alerts.length, unread = W.unreadCount(s);
  ok(n >= 3 && unread === n, n + ' alerts, all unread');
  var list = W.alerts(s);
  ok(list.every(function (a, i) { return !i || list[i - 1].date >= a.date; }), 'newest first');
  ok(list.every(function (a) { return /^\d{4}-\d{2}-\d{2}$/.test(a.date) && a.seasonYear === Y && a.headline && a.key; }), 'every alert dated in game time, keyed');
  var inj = W.alerts(s, { category: 'injury' });
  ok(inj.every(function (a) { return a.category === 'injury'; }) && W.alerts(s, { kind: 'team' }).every(function (a) { return a.kind === 'team'; }), 'category / kind filters');
  W.markRead(s, list[0].id);
  ok(W.unreadCount(s) === unread - 1 && W.alerts(s, { unread: true }).length === unread - 1, 'mark read');
  W.markRead(s, list[0].id, false);
  ok(W.unreadCount(s) === unread, 'mark unread');
  ok(W.markAllRead(s) === unread && W.unreadCount(s) === 0, 'mark all read');
  ok(W.removeAlert(s, list[0].id) && s.watchlist.alerts.length === n - 1, 'remove alert');
  var o = W.overview(s);
  ok(o.players === 15 && o.teams === 3 && o.unread === 0 && o.tradeTargets === 0, 'overview counts ' + JSON.stringify(o));
  // cap
  for (var i = 0; i < W.CONFIG.maxAlerts + 20; i++) s.watchlist.alerts.push({ id: 'wa-x' + i, key: 'k' + i, date: s.calendar.currentDate, seasonYear: Y, kind: 'player', entityId: 'x', category: 'roster', headline: 'h', detail: '', read: true });
  var pl = Object.keys(s.watchlist.players)[0], pp = W.findPlayer(s, pl).player;
  pp.injury = { id: 'inj-cap', code: 'ankle-sprain', side: 'R', source: 'game', date: s.calendar.currentDate, returnDate: S.addDays(s.calendar.currentDate, 5), days: 5 };
  W.process(s, s.calendar.currentDate);
  ok(s.watchlist.alerts.length === W.CONFIG.maxAlerts && s.watchlist.alerts[s.watchlist.alerts.length - 1].key.indexOf('injury:inj-cap') === 0, 'alerts capped at ' + W.CONFIG.maxAlerts + ', newest kept');
})();

console.log('H) simulation');
(function () {
  var a = clone(base), b = clone(base);
  b.players.filter(function (p) { return p.teamId !== user; }).slice(0, 40).forEach(function (p) { W.add(b, 'player', p.id); });
  b.teams.forEach(function (t) { W.add(b, 'team', t.id); });
  var sa = seedState, ta = Date.now();
  for (var i = 0; i < 28; i++) G.advanceDay(a);
  var tA = Date.now() - ta;
  seedState = sa; var tb = Date.now();
  for (i = 0; i < 28; i++) G.advanceDay(b);
  var tB = Date.now() - tb;
  function scores(s) { return JSON.stringify(s.schedule.seasons[Y].games.filter(function (g) { return g.status === 'final'; }).map(function (g) { return [g.id, g.awayScore, g.homeScore]; })); }
  ok(scores(a) === scores(b) && JSON.parse(scores(a)).length > 10, 'same results with or without a Watch List (no random draws): ' + JSON.parse(scores(a)).length + ' games');
  ok(JSON.stringify(a.transactions.items.map(function (t) { return t.key; })) === JSON.stringify(b.transactions.items.map(function (t) { return t.key; })), 'same transactions');
  ok(!valid(b), 'valid with 40 players and every team watched ' + valid(b));
  console.log('    28 days: ' + tA + ' ms without, ' + tB + ' ms with 40 players + ' + b.teams.length + ' teams watched (' + b.watchlist.alerts.length + ' alerts)');
})();

console.log('I) analysis');
(function () {
  var s = clone(base), opp = cpuTeams[1].id, gameN = 0;
  var players = roster(s, cpu).slice(0, 4).map(function (p) { return p.id; });
  // one synthetic regular-season game for a player: [min, pts, fg, fga, ft, fta, orb, drb, ast, tov, starter]
  function game(pid, day, x) {
    var id = 'syn-' + (++gameN), date = S.addDays('2026-11-01', day);
    var row = [x[0] * 60, x[1], x[2], x[3], 0, 0, x[4], x[5], x[6], x[7], x[8], 0, 0, x[9], 1, 0];
    s.gameLog.games[id] = { id: id, date: date, seasonYear: Y, phase: 'regular', teams: [{ id: cpu, players: [[pid, 'X', 'G', x[10] ? 1 : 0]] }, { id: opp, players: [] }], box: [[row], []] };
  }
  //            min pts fg fga orb drb ast stl blk tov starter
  var AVG =    [30, 15, 6, 13, 1,  4,  3,  1,  0,  2,  1];
  var HOT =    [30, 30, 12, 18, 1, 6,  5,  1,  1,  2,  1];
  var COLD =   [30,  5, 2, 13, 0,  2,  1,  0,  0,  4,  1];
  var BENCH =  [14,  6, 2,  5, 0,  2,  1,  0,  0,  1,  0];
  var BIG =    [32, 22, 9, 15, 2,  6,  4,  1,  1,  2,  1];
  var a = players[0], b = players[1], c = players[2], d = players[3], i;
  for (i = 0; i < 15; i++) { game(a, i, AVG); game(b, i, AVG); game(c, i, BENCH); }
  for (i = 0; i < 4; i++) game(d, i, AVG);
  var idx = I.index(s);
  var t0 = I.trends(s, a, idx, 25);
  ok(t0.gp === 15 && t0.windows[0].line.g === 5 && t0.windows[2].line === null && t0.baseline5 && t0.baseline5.source === 'season' && t0.baseline === null && t0.signals.length === 0,
    'steady player: windows (L20 empty with 15 GP), last-5 baseline from earlier games, none yet for last 10 (5 earlier games), no signals');
  var td = I.trends(s, d, idx, 25);
  ok(!td.enough && td.signals.length === 0 && td.windows[1].line === null, 'short sample (4 GP): no baseline, no claims');
  ok(I.role(s, d, idx, cpu) === null, 'role needs 10 games');
  for (i = 15; i < 20; i++) { game(a, i, HOT); game(b, i, COLD); game(c, i, BIG); }
  idx = I.index(s);
  var ta = I.trends(s, a, idx, 25), tb = I.trends(s, b, idx, 25), tc = I.trends(s, c, idx, 24), tc30 = I.trends(s, c, idx, 31);
  ok(ta.signals.some(function (x) { return x.id === 'hot'; }) && ta.deltas.l5.pts.dir === 'up' && ta.deltas.l5.pts.good, 'hot streak: last 5 up, points marked better');
  ok(tb.signals.some(function (x) { return x.id === 'cold'; }) && tb.deltas.l5.tov && tb.deltas.l5.tov.dir === 'up' && !tb.deltas.l5.tov.good, 'cold streak; more turnovers marked worse (polarity)');
  ok(ta.baseline5.games === 15 && /15 GP/.test(ta.signals[0].detail), 'baseline excludes the window (15 earlier games) and says so');
  var ro = I.role(s, c, idx, cpu);
  ok(ro && ro.change === 'starter' && ro.recent.starts === 5 && ro.prior.starts === 0, 'role: moved into the starting lineup (5 of 5 after 0 of 10)');
  ok(I.role(s, c, idx, opp) === null, 'role counts games for the current team only');
  for (i = 20; i < 25; i++) game(c, i, BIG);
  idx = I.index(s);
  tc = I.trends(s, c, idx, 24); tc30 = I.trends(s, c, idx, 31);
  ok(tc.signals.some(function (x) { return x.id === 'breakout'; }), 'breakout: last 10 well above the earlier baseline on more minutes (age 24)');
  ok(tc30.signals.some(function (x) { return x.id === 'breakout'; }), 'breakout at 31 still counts when minutes rose 4+ a game');
  for (i = 20; i < 30; i++) game(b, i, COLD);
  idx = I.index(s);
  tb = I.trends(s, b, idx, 25);
  ok(tb.signals.some(function (x) { return x.id === 'slump'; }), 'slump: last 10 well below the earlier baseline');
  ok(Object.keys(I.trends(s, 'pl-nobody', idx).deltas).length === 0, 'player without games: no deltas');

  // analysis alerts
  W.add(s, 'player', a); W.add(s, 'player', c);
  var A0 = W.process(s, s.calendar.currentDate).filter(function (x) { return /^(sig|role|milestone|award|mood|dir):/.test(x.key); });
  ok(A0.length === 0 && s.watchlist.intel[a] && s.watchlist.intel[a].sig.hot, 'first look is quiet (state recorded, no alerts)');
  s.watchlist.intel[a].sig = {}; s.watchlist.intel[a].gp = 0;   // as if the streak started after the first look
  var A1 = W.process(s, s.calendar.currentDate).filter(function (x) { return x.key.indexOf('sig:hot:' + a) === 0; });
  ok(A1.length === 1 && A1[0].importance === 1 && A1[0].category === 'performance', 'hot streak alert (minor, performance)');
  s.watchlist.intel[a].gp = 0;
  ok(!W.process(s, s.calendar.currentDate).some(function (x) { return x.key.indexOf('sig:hot:' + a) === 0; }), 'a streak still running is not reported again');
  s.watchlist.intel[a].sig = {}; s.watchlist.intel[a].gp = 0;
  ok(!W.process(s, S.addDays(s.calendar.currentDate, 3)).some(function (x) { return x.key.indexOf('sig:hot:' + a) === 0; }), 'cooldown: a new streak 3 days later stays quiet');
  s.watchlist.intel[a].sig = {}; s.watchlist.intel[a].gp = 0;
  ok(W.process(s, S.addDays(s.calendar.currentDate, 30)).some(function (x) { return x.key.indexOf('sig:hot:' + a) === 0; }), 'after the cooldown it is reported again');
  // milestones (career totals, regular season + playoffs)
  var cs = s.careerStats.players[a] || (s.careerStats.players[a] = []);
  var stint = { competition: 'regular', seasonYear: Y - 3, teamId: cpu, pts: 9990, orb: 0, drb: 0, ast: 0 };
  cs.push(stint);
  W.process(s, s.calendar.currentDate);
  stint.pts = 10005;
  var ms = W.process(s, s.calendar.currentDate).filter(function (x) { return x.key === 'milestone:' + a + ':pts:10000'; });
  ok(ms.length === 1 && /10,000 points/.test(ms[0].headline), 'milestone reached: ' + (ms[0] && ms[0].headline));
  stint.pts = 9990;
  var near = I.milestones(s, a, I.trends(s, a, I.index(s), 25)).filter(function (m) { return m.stat === 'pts'; })[0];
  ok(near && near.next === 10000 && near.approaching && near.gamesAway >= 1, 'milestone approaching: ' + (near && near.remaining) + ' to go, ~' + (near && near.gamesAway) + ' games');
  cs.pop();
  // award races
  s.awards.seasons[Y] = s.awards.seasons[Y] || {};
  s.awards.seasons[Y].races = { MVP: { date: S.addDays(s.calendar.currentDate, -2), final: false, rows: [{ id: a, rank: 7 }] } };
  W.process(s, s.calendar.currentDate);
  s.awards.seasons[Y].races.MVP = { date: s.calendar.currentDate, final: false, rows: [{ id: a, rank: 1 }] };
  var aw = W.process(s, s.calendar.currentDate).filter(function (x) { return x.category === 'milestone' && x.entityId === a; });
  ok(aw.length === 1 && aw[0].importance === 3 && /Leads the/.test(aw[0].headline), 'award race: new #1 (major) — ' + (aw[0] && aw[0].headline));
  ok(I.awardRanks(s, a)[0].rank === 1 && I.awardRanks(s, c).length === 0, 'award ranks from the official snapshot only');
  // a CPU team's official strategy
  W.add(s, 'team', cpu);
  W.process(s, s.calendar.currentDate);
  var real = s.watchlist.intel['team:' + cpu].dir;
  s.watchlist.intel['team:' + cpu].dir = real === 'rebuilding' ? 'contending' : 'rebuilding';
  var dir = W.process(s, s.calendar.currentDate).filter(function (x) { return x.category === 'outlook'; });
  ok(dir.length === 1 && dir[0].kind === 'team', 'official strategy change reported: ' + (dir[0] && dir[0].headline));
  ok(!valid(s), 'save valid after analysis alerts ' + valid(s));

  // teams
  var ctx = I.teamContext(base), o = I.outlook(base, cpu, ctx), ou = I.outlook(base, user, ctx);
  ok(o.official && I.DIRECTION[o.official.id] && o.early && !o.projection && !o.market, 'outlook before 10 games: official strategy, projection "too early"');
  ok(ou.user && !ou.official, 'user team: no "official strategy" claim');
  var mu = I.matchup(base, cpu, ctx);
  ok(mu && mu.series.w === 0 && mu.series.l === 0 && mu.rows.length === I.MATCHUP.length && I.matchup(base, user, ctx) === null, 'matchup: empty series before games, user team has none');
  var mid = clone(simmed || base);
  if (simmed) {
    var c2 = I.teamContext(mid), anyProj = mid.teams.some(function (t) { var x = I.outlook(mid, t.id, c2); return x.projection && I.PROJECTION[x.projection.id]; });
    var gp = I.matchup(mid, cpu, c2);
    ok(anyProj || mid.teams.every(function (t) { return I.outlook(mid, t.id, c2).early; }), 'projections appear once teams have 10 games');
    ok(gp.rows.every(function (r) { return r.them == null || (r.themRank >= 1 && r.themRank <= mid.teams.length); }), 'matchup ranks within the league');
  }
})();

console.log('J) notification frequency');
(function () {
  var s = clone(base), w = W.ensure(s), today = s.calendar.currentDate;
  ok(w.prefs.frequency === 'all', 'default: all alerts');
  w.alerts = []; w.nextAlert = 1;
  function mk(key, date, imp) { w.alerts.push({ id: 'wa-' + w.nextAlert++, key: key, date: date, seasonYear: Y, kind: 'player', entityId: 'x', category: 'performance', importance: imp, headline: key, detail: '', read: false }); }
  mk('old-minor', S.addDays(today, -10), 1); mk('old-major', S.addDays(today, -10), 3); mk('today-minor', today, 1); mk('today-notable', today, 2);
  w.alerts.push({ id: 'wa-legacy', key: 'legacy', date: today, seasonYear: Y, kind: 'player', entityId: 'x', category: 'trade', headline: 'legacy', detail: '', read: false });
  ok(W.unreadCount(s) === 5 && W.held(s).count === 0, 'all: 5 delivered');
  W.setFrequency(s, 'significant');
  ok(W.unreadCount(s) === 3 && W.held(s).count === 2, 'significant: minor alerts held (alerts from before importance count as notable)');
  W.setFrequency(s, 'daily');
  ok(W.unreadCount(s) === 2 && W.held(s).next === S.addDays(today, 1), 'daily: today’s alerts arrive tomorrow');
  W.setFrequency(s, 'weekly');
  var h = W.held(s);
  ok(S.weekday(h.next) === 1 && W.alerts(s, { delivered: true }).length === W.unreadCount(s), 'weekly: next digest on a Monday (' + h.next + ')');
  W.setFrequency(s, 'muted');
  ok(W.unreadCount(s) === 0 && W.alerts(s, {}).length === 5, 'muted: no badge, alerts still kept');
  ok(W.setFrequency(s, 'hourly') === false && s.watchlist.prefs.frequency === 'muted', 'unknown frequency refused');
  ok(W.alerts(s, { importance: 3 }).length === 1 && W.alerts(s, { importance: 2 }).length === 3, 'importance filter');
  ok(W.isValid(s.watchlist) && !valid(s), 'valid with preferences');
  var bad = clone(s.watchlist); bad.prefs.frequency = 'sometimes';
  ok(!W.isValid(bad), 'bad frequency rejected');
  var old = clone(s.watchlist); delete old.prefs; delete old.intel; delete old.cool;
  ok(W.isValid(old), 'a PR1 store (no prefs / intel / cooldowns) is still valid');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
process.exit(fails ? 1 : 0);
