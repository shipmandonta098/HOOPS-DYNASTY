#!/usr/bin/env node
/* Validates HDRetirement (scripts/retirement.js):
     A store and old saves: optional store, validation, nothing evaluated before the season ends,
       existing retired players untouched
     B decisions (many seeded copies of real players): age matters but never forces it; a productive
       38-year-old starter usually plays on, a declining 35-year-old reserve often retires, a 29-year-old
       free agent unsigned for seasons may retire, recurring injuries and decline raise the chance,
       guaranteed money lowers it, productive young players almost never retire, an exceptional
       veteran can play past 40
     C the season end (the day the Finals end): archived with the retirement record, off rosters and the
       pool, contracts and transactions, lineups valid, no duplicates, news, report; once only;
       deterministic; no Math.random; the rollover doesn't run it again
     D a contracted player: the contract ends by the existing rule (forfeited guarantee recorded)
     E farewell seasons: announced, "retiring" status, plays on, retires at the season end, one story
     F in season: only long-unsigned free agents, once
     G rollovers: real HDGameSim.startNextSeason (fake scores), retirements each season, the free-agent
       pool stays bounded, reports pruned, valid save, JSON round trip
   Usage: node tools/validate-retirement.js [seed] [seasons]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
var SEASONS = Number(process.argv[3]) || 4;
var randomCalls = 0;
Math.random = function () { randomCalls++; seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var fakeUUID = function () { return 'rt-check-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: fakeUUID }, configurable: true, writable: true }); } catch (e) { /* keep the real one */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var S = require('../scripts/schedule.js');
var Sn = require('../scripts/season.js');
var K = require('../scripts/contracts.js');
var CS = require('../scripts/career-stats.js');
var RT = require('../scripts/retirement.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(clone(s)); return v.valid ? '' : v.errors.join('; '); }
function r2(x) { return Math.round(x * 100) / 100; }
function mean(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : 0; }

var base = D.createDynasty({ leagueName: 'Retire League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var Y0 = base.calendar.seasonYear;
var x = 4242 + SEED;
function rnd() { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }

// plays the season out with fake scores and gives everyone a plausible minutes line (valid stints)
function finishSeason(s) {
  var Y = s.calendar.seasonYear, guard = 0;
  while (guard++ < 20000) {
    var g = S.season(s, Y).games.filter(function (g) { return g.status === 'scheduled'; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })[0];
    if (!g) { G.updatePhase(s); if (!S.season(s, Y).games.some(function (g) { return g.status === 'scheduled'; })) break; continue; }
    var h = 95 + Math.floor(rnd() * 30), a = 95 + Math.floor(rnd() * 30); if (a === h) h++;
    S.recordResult(s, g.id, { awayScore: a, homeScore: h });
  }
  CS.ensure(s);
  s.teams.forEach(function (tm) {
    s.players.filter(function (p) { return p.teamId === tm.id; }).sort(function (a, b) { return b.overall - a.overall; }).forEach(function (p, i) {
      var mpg = [34, 33, 32, 30, 28, 24, 20, 16, 12, 8, 5, 3, 2, 1, 1][i] || 0;
      var line = { playerId: p.id, seasonYear: Y, competition: 'regular', g: mpg ? 75 : 0, gs: 0, mp: 75 * mpg };
      CS.COUNT.forEach(function (c) { line[c] = 0; });
      var k = Math.round(mpg * 0.25) * 75; line.fg = k; line.fga = k; line.pts = 2 * k; line.ast = Math.round(mpg * 0.1) * 75; line.drb = Math.round(mpg * 0.15) * 75;
      (s.careerStats.players[p.id] = s.careerStats.players[p.id] || []).push(line);
    });
  });
  // the GM's job isn't under test: review the season now, then clear any firing
  if (s.gmOffice) { require('../scripts/gm-office.js').process(s, s.calendar.currentDate); s.gmOffice.fired = null; }
  return Y;
}
// a copy of a real player in a set situation
var pool = base.players.filter(function (p) { return p.attributes; });
function subject(s, i, o) {
  var p = clone(pool[i % pool.length]);
  p.id = 'rt-subj-' + i; p.age = o.age; p.overall = o.ovr; p.teamId = o.fa ? null : p.teamId;
  p.traits = Object.assign({}, p.traits || {}, { workEthic: 50 });
  p.experience = o.exp != null ? o.exp : Math.max(0, o.age - 21);
  p.injuryHistory = o.injuries || [];
  delete p.development; delete p.condition;
  if (o.drop) p.development = { seasonYear: s.calendar.seasonYear - 1, from: { ovr: o.ovr + o.drop, pot: o.ovr + o.drop }, to: { ovr: o.ovr, pot: o.ovr }, changes: {} };
  if (o.fa) p.fa = { since: o.since || (s.calendar.seasonYear + '-07-01'), fromTeamId: null, source: 'expired' };
  CS.ensure(s);
  if (o.mpg != null) {
    var line = { playerId: p.id, seasonYear: s.calendar.seasonYear, competition: 'regular', g: o.mpg ? 70 : 0, gs: 0, mp: 70 * o.mpg };
    CS.COUNT.forEach(function (c) { line[c] = 0; });
    s.careerStats.players[p.id] = [line];
  }
  return p;
}
function avgChance(s, o, n) {
  var ctx = { replacement: RT.replacementLevel(s) }, ps = [];
  for (var i = 0; i < (n || 60); i++) ps.push(RT.chance(s, subject(s, i, o), s.calendar.seasonYear, ctx).p);
  return r2(mean(ps));
}

/* --- A ------------------------------------------------------------------------ */
console.log('A store and old saves');
(function () {
  var s = clone(base);
  ok(RT.isValid(undefined) && !valid(s), 'a save without the store is valid');
  RT.ensure(s);
  ok(RT.isValid(s.retirement) && !valid(s), 'ensure() creates a valid store');
  var bad = clone(s); bad.retirement.done = { x: 1 };
  ok(!RT.isValid(bad.retirement) && !!valid(bad), 'a malformed store is rejected');
  var n = s.players.length, f = (s.freeAgents || []).length;
  var r = RT.process(s, s.calendar.currentDate);
  ok(r === null && s.players.length === n && (s.freeAgents || []).length === f, 'nothing is evaluated before the season ends (no mass retirement on upgrade)');
  var old = clone(base); old.retiredPlayers = [{ id: 'old-ret', firstName: 'Old', lastName: 'Timer', retired: true, retiredDate: '2025-01-01' }];
  RT.ensure(old);
  ok(old.retiredPlayers.length === 1 && !old.retiredPlayers[0].retirement, 'existing retired players are kept as they are (nothing invented)');
  ok(RT.careerStatus(s, s.players[0]) === 'active' && (!s.freeAgents.length || RT.careerStatus(s, s.freeAgents[0]) === 'free-agent'), 'career status: active / free agent');
})();

/* --- B ------------------------------------------------------------------------ */
console.log('B decisions');
(function () {
  var s = clone(base);
  var byAge = [26, 30, 33, 35, 37, 39, 41].map(function (a) { return [a, avgChance(s, { age: a, ovr: 70, mpg: 22 })]; });
  console.log('    70 OVR rotation player by age: ' + byAge.map(function (x) { return x[0] + ': ' + x[1]; }).join(', '));
  ok(byAge[0][1] <= 0.003 && byAge[1][1] < 0.05, 'under 30 essentially never (' + byAge[0][1] + ', ' + byAge[1][1] + ')');
  ok(byAge.every(function (x, i) { return i === 0 || x[1] >= byAge[i - 1][1]; }), 'the chance rises with age');
  ok(byAge[4][1] > 0.3 && byAge[4][1] < 0.75, 'about even at 37 (' + byAge[4][1] + ')');
  ok(byAge[6][1] < 0.99, 'age alone never forces it (41: ' + byAge[6][1] + ')');
  var star38 = avgChance(s, { age: 38, ovr: 80, mpg: 30 }), res35 = avgChance(s, { age: 35, ovr: 60, mpg: 6, drop: 5 });
  ok(star38 < 0.4, 'a productive 38-year-old starter usually plays on (' + star38 + ')');
  ok(res35 > 0.5, 'a declining 35-year-old reserve often retires (' + res35 + ')');
  var fa29 = avgChance(s, { age: 29, ovr: 52, fa: true, since: (Y0 - 1) + '-07-01' });
  ok(fa29 >= 0.35, 'a 29-year-old free agent unsigned for seasons, no market, may retire (' + fa29 + ')');
  var hurt = avgChance(s, { age: 33, ovr: 70, mpg: 22, injuries: [{ date: Y0 + '-12-01', days: 90, seasonEnding: true }, { date: (Y0 - 1) + '-11-01', days: 45 }] });
  var fine = avgChance(s, { age: 33, ovr: 70, mpg: 22 });
  ok(hurt > fine * 1.5, 'recurring serious injuries bring retirement earlier (' + hurt + ' vs ' + fine + ')');
  var young = avgChance(s, { age: 25, ovr: 76, mpg: 30, injuries: [{ date: Y0 + '-12-01', days: 90, seasonEnding: true }, { date: (Y0 - 1) + '-11-01', days: 45 }] });
  ok(young <= 0.003, 'a productive young player almost never retires, even hurt (' + young + ')');
  var ex = avgChance(s, { age: 40, ovr: 86, mpg: 32 });
  ok(ex < 0.5, 'an exceptional veteran can play past 40 (' + ex + ')');
  var ctx = { replacement: RT.replacementLevel(s) };
  var v = subject(s, 7, { age: 36, ovr: 68, mpg: 20 });
  var withoutMoney = RT.chance(s, v, Y0, ctx).p;
  // the same player with guaranteed money owed next season
  K.ensure && K.ensure(s);
  s.players.push(v); v.teamId = s.teams[0].id;
  var hadC = K.activeContract(s, v.id);
  if (!hadC) K.sign(s, v.id, [5e6, 5e6, 5e6], { teamId: v.teamId, date: s.calendar.currentDate, startSeason: Y0, type: 'veteran' });
  var withMoney = RT.chance(s, v, Y0, ctx).p;
  ok(withMoney < withoutMoney, 'guaranteed money still owed lowers the chance (' + r2(withMoney) + ' vs ' + r2(withoutMoney) + ')');
  var decl = avgChance(s, { age: 34, ovr: 66, mpg: 18, drop: 5 }), steady = avgChance(s, { age: 34, ovr: 66, mpg: 18 });
  ok(decl > steady, 'a big decline raises it (' + decl + ' vs ' + steady + ')');
})();

/* --- C ------------------------------------------------------------------------ */
console.log('C the season end');
var ended;
(function () {
  var s = clone(base);
  var Y = finishSeason(s);
  ok(s.calendar.phase === 'offseason', 'the Finals are over (phase offseason)');
  var before = s.players.concat(s.freeAgents || []).length, beforeRet = (s.retiredPlayers || []).length;
  var probe = clone(s), calls = randomCalls;
  var date = s.calendar.currentDate;
  var res = RT.process(s, date);
  ok(randomCalls === calls, 'no Math.random calls (own seeded streams)');
  ok(res && res.ran && res.retired.length > 5, 'players retired: ' + (res && res.retired.length));
  var ids = {}; res.retired.forEach(function (r) { ids[r.id] = true; });
  ok(!s.players.concat(s.freeAgents || []).some(function (p) { return ids[p.id]; }), 'off the rosters and out of the free-agent pool');
  ok(s.players.concat(s.freeAgents || []).length === before - res.retired.length && s.retiredPlayers.length === beforeRet + res.retired.length, 'archived, never deleted');
  var arch = s.retiredPlayers.filter(function (p) { return ids[p.id]; });
  ok(arch.every(function (p) { var r = p.retirement; return p.retired && p.retiredDate === date && r && r.seasonYear === Y && typeof r.age === 'number' && r.seasons >= 0 && Array.isArray(r.reasons); }), 'retirement record: date, age, season, seasons, reasons');
  ok(arch.filter(function (p) { return p.retirement.teamId; }).every(function (p) { return s.teams.some(function (t) { return t.id === p.retirement.teamId; }); }), 'most recent franchise kept');
  ok(arch.every(function (p) { return (s.careerStats.players[p.id] || []).length === (probe.careerStats.players[p.id] || []).length; }), 'career statistics kept');
  var txs = (s.transactions && s.transactions.items || s.transactions && s.transactions.log || []);
  var txList = Array.isArray(txs) ? txs : [];
  ok(txList.length === 0 || arch.every(function (p) { return txList.some(function (t) { return t.type === 'retired' && (t.playerIds || []).indexOf(p.id) !== -1; }); }), 'a retired transaction for each');
  ok(arch.every(function (p) { var c = K.latestContract(s, p.id); return !c || c.status !== 'active'; }), 'no active contract left');
  var R = require('../scripts/roster.js');
  ok(s.teams.every(function (t) { return R.validateLineup(s.lineups[t.id], s.players.filter(function (p) { return p.teamId === t.id; })); }), 'every lineup valid');
  var all = {}, dup = 0; s.players.concat(s.freeAgents || [], s.retiredPlayers).forEach(function (p) { if (all[p.id]) dup++; all[p.id] = true; });
  ok(dup === 0, 'no player in two places');
  var stories = s.news.items.filter(function (n) { return /^story:retire/.test(n.eventKey); });
  ok(stories.length >= 1 && stories.some(function (n) { return /players? retires? after/.test(n.headline); }), 'news: individual stories and the season summary (' + stories.length + ')');
  ok(stories.every(function (n) { return n.feed === 'transactions'; }), 'retirement stories in the Transactions feed');
  var rep = RT.pendingReport(s);
  ok(rep && rep.seasonYear === Y && rep.rows.length === res.retired.length && rep.rows.every(function (r) { return typeof r.g === 'number' && Array.isArray(r.accomplishments); }), 'the season report lists everyone');
  ok(!valid(s), 'valid save ' + valid(s));
  var again = RT.process(s, Sn.addDays(date, 1));
  ok(again === null && s.retiredPlayers.length === beforeRet + res.retired.length, 'processed once (later days do nothing)');
  var roll = RT.completeForRollover(s, Y, date);
  ok(!roll.ran, 'the rollover doesn\'t run it again');
  var twin = clone(probe); RT.process(twin, date);
  ok(JSON.stringify(twin.retiredPlayers.map(function (p) { return p.id; })) === JSON.stringify(s.retiredPlayers.map(function (p) { return p.id; })), 'deterministic: the same save retires the same players');
  RT.markSeen(s, Y);
  ok(!RT.pendingReport(s), 'the report is shown once (markSeen)');
  ok(RT.careerStatus(s, arch[0].id) === 'retired', 'career status: retired');
  ended = s;
})();

/* --- D ------------------------------------------------------------------------ */
console.log('D a contracted player');
(function () {
  var s = clone(base), Y = s.calendar.seasonYear;
  var p = s.players.filter(function (q) { var c = K.activeContract(s, q.id); return c && K.remainingGuaranteed(c, Y + 1) > 0; })[0];
  if (!p) { ok(true, 'no multi-year guaranteed contract in this league (skip)'); return; }
  var c = K.activeContract(s, p.id), owed = K.remainingGuaranteed(c, Y + 1), team = p.teamId;
  var payBefore = K.teamPayroll(s, team, Y + 1);
  RT.retire(s, p, s.calendar.currentDate, { seasonYear: Y, reasons: ['test'] });
  var c2 = K.latestContract(s, p.id);
  ok(c2.status === 'retired', 'the contract ends as retired (existing rule)');
  var tx = s.contracts.transactions ? s.contracts.transactions.filter(function (t) { return t.type === 'retired' && t.playerId === p.id; })[0] : null;
  ok(!s.contracts.transactions || (tx && tx.meta && tx.meta.forfeited >= 0), 'the forfeited guarantee is recorded on the transaction (' + (tx ? tx.meta.forfeited : '—') + ' of ' + owed + ')');
  ok(K.teamPayroll(s, team, Y + 1) <= payBefore, 'next season\'s payroll no longer counts it');
  ok(!s.players.some(function (q) { return q.id === p.id; }) && s.retiredPlayers.some(function (q) { return q.id === p.id && q.retirement.teamId === team; }), 'off the roster, archived with the franchise');
  ok(!valid(s), 'valid save ' + valid(s));
})();

/* --- E ------------------------------------------------------------------------ */
console.log('E farewell seasons');
(function () {
  var s = clone(base), S0 = s.calendar.seasonYear;
  var p = s.players.filter(function (q) { return q.teamId; }).sort(function (a, b) { return b.overall - a.overall; })[0];
  p.age = 41; p.experience = 20;
  var keep = RT.CONFIG.farewell.share, keepMin = RT.CONFIG.farewell.min; RT.CONFIG.farewell.share = 50; RT.CONFIG.farewell.min = 0;   // force the roll for the test
  var ids = RT.announce(s, S0, s.calendar.currentDate);
  RT.CONFIG.farewell.share = keep; RT.CONFIG.farewell.min = keepMin;
  ok(ids.indexOf(p.id) !== -1 && p.retiring && p.retiring.seasonYear === S0, 'a prominent veteran announces the final season');
  ok(ids.length <= RT.CONFIG.farewell.max, 'at most ' + RT.CONFIG.farewell.max + ' a season (' + ids.length + ')');
  ok(RT.careerStatus(s, p) === 'retiring' && RT.isRetiring(s, p), 'career status: retiring');
  ok(s.news.items.some(function (n) { return n.eventKey === 'story:farewell:' + S0 + ':' + p.id && /will retire at the conclusion of the season/.test(n.headline); }), 'farewell story');
  var ovr = p.overall;
  ok(RT.announce(s, S0, s.calendar.currentDate).join() === ids.join() && s.news.items.filter(function (n) { return /^story:farewell:/.test(n.eventKey); }).length === ids.length, 'announced once (no repeat, no duplicate story)');
  var Y = finishSeason(s);
  ok(s.players.some(function (q) { return q.id === p.id; }) && p.overall === ovr, 'plays the season normally (still active, rating untouched)');
  RT.process(s, s.calendar.currentDate);
  var a = s.retiredPlayers.filter(function (q) { return q.id === p.id; })[0];
  ok(a && a.retirement.announced && a.retirement.seasonYear === Y, 'retires when the season ends');
  var row = RT.pendingReport(s).rows.filter(function (r) { return r.id === p.id; })[0];
  ok(row && row.announced && row.prominent, 'in the report as a prominent farewell');
  ok(s.news.items.some(function (n) { return n.eventKey === 'story:retired:' + p.id && n.importance === 3; }), 'a major retirement story');
  ok(!valid(s), 'valid save ' + valid(s));
})();

/* --- F ------------------------------------------------------------------------ */
console.log('F in season');
(function () {
  var s = clone(base), Y = s.calendar.seasonYear;
  s.calendar.phase = 'regular-season';
  var fa = (s.freeAgents || [])[0];
  if (!fa) { ok(true, 'no free agents (skip)'); return; }
  fa.age = 36; fa.fa.since = (Y - 1) + '-07-01'; fa.overall = 45;
  var rostered = s.players.length;
  ok(RT.process(s, Sn.isoDate(Y + 1, 1, 15)) === null, 'nothing before the in-season date');
  var keep = RT.CONFIG.midseason.share; RT.CONFIG.midseason.share = 50;
  var r = RT.process(s, Sn.isoDate(Y + 1, 2, 1));
  RT.CONFIG.midseason.share = keep;
  ok(r && r.retired.some(function (x) { return x.id === fa.id; }), 'a long-unsigned 36-year-old free agent can retire in season');
  ok(s.players.length === rostered, 'rostered players never retire in season');
  ok(r.retired.every(function (x) { return x.midseason; }), 'marked as in-season retirements');
  var n = s.retiredPlayers.length;
  RT.process(s, Sn.isoDate(Y + 1, 3, 1));
  ok(s.retiredPlayers.length === n, 'once a season');
  ok(!valid(s), 'valid save ' + valid(s));
})();

/* --- G ------------------------------------------------------------------------ */
console.log('G rollovers (' + SEASONS + ' seasons)');
(function () {
  var s = clone(base), pools = [(s.freeAgents || []).length], counts = [];
  for (var k = 0; k < SEASONS; k++) {
    var Y = finishSeason(s);
    var st = G.startNextSeason(s);
    if (!st.started) { ok(false, Y + ' rolled over: ' + JSON.stringify(st).slice(0, 160)); return; }
    var n = s.retiredPlayers.filter(function (p) { return p.retirement && p.retirement.seasonYear === Y; }).length;
    counts.push(n);
    ok(s.retirement.done[Y] && n > 10 && st.retirement && st.retirement.retired === n, Y + ': retirements at the rollover (' + n + ')');
    pools.push((s.freeAgents || []).length);
  }
  console.log('    retirements by season: ' + counts.join(', ') + '; free-agent pool: ' + pools.join(' → '));
  ok(pools[pools.length - 1] < pools[0] + 70 * SEASONS, 'the free-agent pool stays bounded');
  var reps = Object.keys(s.retirement.reports).map(Number);
  ok(reps.every(function (y) { var r = s.retirement.reports[y]; return y > s.calendar.seasonYear - 1 - RT.CONFIG.keepReports ? Array.isArray(r.rows) : !r.rows && typeof r.count === 'number'; }), 'old reports pruned to counts');
  ok(!valid(s), 'valid save after ' + SEASONS + ' rollovers ' + valid(s));
  var rt = JSON.parse(JSON.stringify(s));
  ok(JSON.stringify(rt.retirement) === JSON.stringify(s.retirement) && rt.retiredPlayers.length === s.retiredPlayers.length, 'JSON round trip keeps the records');
  var ids = {}, dup = 0; s.players.concat(s.freeAgents || [], s.retiredPlayers).forEach(function (p) { if (ids[p.id]) dup++; ids[p.id] = true; });
  ok(dup === 0, 'no player in two places');
  var ages = s.retiredPlayers.filter(function (p) { return p.retirement && p.retirement.teamId && p.retirement.reasons.every(function (r) { return !/Unsigned|Without/.test(r); }); }).map(function (p) { return p.retirement.age; });
  console.log('    rostered retirement age: mean ' + r2(mean(ages)) + ' (n ' + ages.length + ')');
  ok(!ages.length || (mean(ages) >= 32 && mean(ages) <= 38.5), 'rostered players retire in their mid-30s on average');
})();

console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASS');
process.exit(fails ? 1 : 0);
