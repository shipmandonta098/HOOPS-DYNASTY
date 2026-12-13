#!/usr/bin/env node
/* Validates HDGMOffice (scripts/gm-office.js) end to end, with the real league and sim:
     A setup: schema, the GM contract, three mandates, approval = the owner's confidence
     B direction: declared direction feeds the trade AI (HDTrades), 14-day cooldown, 'auto' defers
     C approval: moves with results after user games, integer owner confidence, target parts,
       confidence history, Hot Seat thresholds
     D snapshots and inbox: cap status, trading block, inbox kinds, dismiss persists
     E season review: runs once after the champion is crowned, mandates final (met / failed)
     F outcomes: retained, renewed (new deal), not renewed, fired
     G fired flow: the season is blocked, three distinct offers, bad offers refused, accepting a
       job hands over the team cleanly (control flags, block reset, valid save), news
     H rollover with the new team: draft / free agency proceed, new mandates, fresh approval
     I save / load: JSON round trip, validateDynasty, migration from schema 37, determinism
   Usage: node tools/validate-gm-office.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var fakeUUID = function () { return 'gm-check-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: fakeUUID }, configurable: true, writable: true }); } catch (e) { /* keep the real one */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var GM = require('../scripts/gm-office.js');
var T = require('../scripts/trades.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(clone(s)); return v.valid ? '' : v.errors.join('; '); }
function owner(s, tid) { return s.owners.find(function (o) { return o.teamId === tid; }); }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'GM League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var Y = base.calendar.seasonYear, user = base.userTeamId;
console.log('League (seed ' + SEED + ') on ' + base.calendar.currentDate + ', season ' + Y);

console.log('A) setup');
(function () {
  var s = clone(base), g = s.gmOffice;
  ok(s.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION >= 38 && GM.isValid(s) && !!g, 'schema ' + s.schemaVersion + ', gmOffice valid');
  ok(g.contract.teamId === user && g.contract.startSeason === Y && g.contract.endSeason === Y + GM.CONFIG.contractYears - 1, 'contract ' + g.contract.startSeason + '–' + g.contract.endSeason);
  var ms = GM.mandates(s);
  ok(ms.length === 3 && new Set(ms.map(function (m) { return m.id; })).size === 3 && ms.every(function (m) { return m.text && m.status; }), '3 distinct mandates: ' + ms.map(function (m) { return m.id; }).join(', '));
  ok(GM.approval(s) === owner(s, user).confidence, 'approval is the owner confidence (' + GM.approval(s) + ')');
  ok(g.direction === 'auto' && !g.fired && !GM.blocked(s), 'direction auto, not fired, not blocked');
  ok(!valid(s), 'new dynasty validates ' + valid(s));
})();

console.log('B) direction');
(function () {
  var s = clone(base);
  ok(GM.tradeLean(s, user) === null, "'auto' leaves the trade AI's own read");
  var r = GM.setDirection(s, 'contending');
  ok(r.ok && T.direction(s, user) === 'contending', 'contending → trade AI direction contending');
  ok(GM.tradeLean(s, user).wn === GM.CONFIG.direction.contending.wn, 'win-now ' + GM.tradeLean(s, user).wn);
  var again = GM.setDirection(s, 'rebuilding');
  ok(!again.ok && again.reason === 'cooldown' && GM.directionState(s).locked, 'second change within ' + GM.CONFIG.directionDays + ' days refused');
  ok(!GM.setDirection(s, 'tanking').ok, 'invalid value refused');
  ok(GM.tradeLean(s, s.teams.find(function (t) { return t.id !== user; }).id) === null, 'CPU teams unaffected');
  var r2 = clone(base); GM.setDirection(r2, 'rebuilding');
  ok(T.direction(r2, user) === 'rebuilding' && GM.tradeLean(r2, user).wn < 0.5, 'rebuilding → trade AI rebuilding');
  var r3 = clone(base); GM.setDirection(r3, 'retooling');
  ok(T.direction(r3, user) === 'middle', 'retooling → trade AI middle');
})();

console.log('C) approval through the season');
var s = clone(base);
(function () {
  var ms = G.milestones(s), dl = ms.find(function (m) { return m.key === 'deadline'; }) || ms[2];
  G.advanceTo(s, dl.date);
  var o = owner(s, user), a = GM.approval(s), st = s.standings[user], gp = st.wins + st.losses;
  ok(gp > 20 && s.gmOffice.games.n === gp, 'counted ' + s.gmOffice.games.n + ' of ' + gp + ' user games');
  ok(Number.isInteger(o.confidence) && o.confidence === Math.round(s.gmOffice.approvalExact), 'owner confidence integer ' + o.confidence + ' (exact ' + s.gmOffice.approvalExact + ')');
  ok(a !== 75, 'approval moved from 75 to ' + a + ' at ' + st.wins + '–' + st.losses);
  var tg = GM.target(s);
  ok(tg && typeof tg.target === 'number' && Array.isArray(tg.parts) && tg.parts.length >= 5, 'target ' + tg.target + ' from ' + tg.parts.length + ' parts');
  var sum = GM.CONFIG.base + tg.parts.reduce(function (x, p) { return x + p.value; }, 0);
  ok(Math.abs(Math.max(0, Math.min(100, sum)) - tg.target) < 0.6, 'base ' + GM.CONFIG.base + ' + parts add up to the target');
  ok((o.confidenceHistory || []).length > 10, 'confidence history ' + o.confidenceHistory.length + ' points');
  var sec = GM.security(s);
  ok(sec && sec.level && (a < GM.CONFIG.hotSeat) === (sec.level === 'hot-seat' || sec.level === 'ultimatum'), 'security ' + sec.level + ' at ' + a);
  var hot = clone(s); owner(hot, user).confidence = 30; hot.gmOffice.approvalExact = 30;
  ok(GM.security(hot).level === 'hot-seat', 'Hot Seat below ' + GM.CONFIG.hotSeat);
  owner(hot, user).confidence = 15; hot.gmOffice.approvalExact = 15;
  ok(GM.security(hot).level === 'ultimatum', 'Ultimatum below ' + GM.CONFIG.ultimatum);
  ok(!valid(s), 'mid-season save validates ' + valid(s));
})();

console.log('D) snapshots and inbox');
(function () {
  var c = GM.capSnapshot(s);
  ok(c.payroll > 0 && c.cap > 0 && c.tax > c.cap && c.status === (c.payroll > c.tax ? 'taxpayer' : c.payroll > c.cap ? 'over-cap' : 'under-cap'), 'cap ' + c.label);
  var x = clone(s), mine = x.players.filter(function (p) { return p.teamId === user; });
  x.trades.block.players = [mine[0].id, mine[1].id];
  var b = GM.blockSnapshot(x);
  ok(b.players.length === 2 && b.players[0].id === mine[0].id, 'block snapshot lists the block');
  var items = GM.inbox(x), kinds = Object.keys(GM.KINDS);
  ok(items.length > 0 && items.every(function (i) { return i.key && i.title && kinds.indexOf(i.kind) !== -1; }), items.length + ' inbox items, known kinds');
  ok(new Set(items.map(function (i) { return i.key; })).size === items.length, 'unique keys');
  var k = items[0].key; GM.dismiss(x, k);
  var back = clone(x);
  ok(!GM.inbox(back).some(function (i) { return i.key === k; }) && GM.inbox(back, { all: true }).length >= 0, 'dismissed item stays gone after a round trip');
  var filt = GM.inbox(x, { kind: items[items.length - 1].kind });
  ok(filt.every(function (i) { return i.kind === items[items.length - 1].kind; }), 'kind filter');
})();

console.log('E) season review');
(function () {
  while (!G.seasonComplete(s)) { var r = G.advanceDay(s); if (r.blocked) break; }
  G.advanceDay(s);
  var g = s.gmOffice;
  ok(g.reviews.length === 1 && g.seasons[Y].reviewed, 'one review after the champion is crowned');
  GM.process(s, s.calendar.currentDate); GM.process(s, s.calendar.currentDate);
  ok(g.reviews.length === 1, 'process is idempotent');
  var rv = g.reviews[0];
  ok(rv.mandates.length === 3 && rv.mandates.every(function (m) { return m.status === 'met' || m.status === 'failed'; }), 'mandates final: ' + rv.mandates.map(function (m) { return m.id + ' ' + m.status; }).join(', '));
  ok(['retained', 'fired'].indexOf(rv.outcome) !== -1, 'first-season outcome ' + rv.outcome + ' at ' + rv.approval + '%');
  ok(!valid(s), 'season-end save validates ' + valid(s));
})();
var end = clone(s);
function reReview(conf, lastSeason) {
  var x = clone(end), g = x.gmOffice;
  if (g.fired) { g.fired = null; }
  g.seasons[Y].reviewed = false; g.reviews = []; g.standing = 0;
  owner(x, user).confidence = conf; g.approvalExact = conf;
  if (lastSeason) g.contract.endSeason = Y;
  x.news.items = x.news.items.filter(function (n) { return !/^story:gm-/.test(n.eventKey); });
  return { s: x, rec: GM.review(x, x.calendar.currentDate) };
}

console.log('F) outcomes');
(function () {
  var a = reReview(70, false); ok(a.rec.outcome === 'retained' && !a.s.gmOffice.fired, 'mid-contract, 70% → retained');
  var b = reReview(80, true);
  ok(b.rec.outcome === 'renewed' && b.s.gmOffice.contract.startSeason === Y + 1 && b.s.gmOffice.contract.endSeason === Y + GM.CONFIG.renewYears, 'final season, 80% → renewed through ' + b.s.gmOffice.contract.endSeason);
  ok(b.s.news.items.some(function (n) { return /gm-renewed/.test(n.eventKey); }), 'extension story');
  var c = reReview(42, true); ok(c.rec.outcome === 'not-renewed' && c.s.gmOffice.fired && c.s.gmOffice.fired.reason === 'not-renewed', 'final season, 42% → not renewed');
  var d = reReview(12, false); ok(d.rec.outcome === 'fired' && d.s.gmOffice.fired, 'below ' + GM.CONFIG.fireBelow + '% → fired');
  ok(d.s.news.items.some(function (n) { return /gm-fired/.test(n.eventKey); }), 'firing story');
})();

console.log('G) fired flow');
var f = reReview(12, false).s;
(function () {
  var g = f.gmOffice, offers = g.fired.offers;
  ok(GM.blocked(f) && G.advanceDay(f).blocked, 'advanceDay blocked');
  var ns = G.startNextSeason(f); ok(ns && !ns.started && ns.reason === 'gm-fired', 'startNextSeason blocked');
  ok(offers.length === GM.CONFIG.offers && new Set(offers).size === offers.length && offers.indexOf(user) === -1, offers.length + ' distinct offers, not the old team');
  ok(offers.every(function (id) { var i = GM.offerInfo(f, id); return i && i.team && i.team.id === id; }), 'offer details');
  ok(!valid(f), 'fired save validates ' + valid(f));
  ok(!GM.acceptJob(f, 'fr-nope').ok && !GM.acceptJob(f, user).ok && f.userTeamId === user, 'bad offers refused');
  var mine = f.players.filter(function (p) { return p.teamId === user; });
  f.trades.block.players = [mine[0].id]; f.trades.untouchable = [mine[1].id];
  var to = offers[0], r = GM.acceptJob(f, to);
  ok(r.ok && f.userTeamId === to && f.gm.teamId === to, 'accepted: now running ' + to);
  ok(f.teams.find(function (t) { return t.id === to; }).control === 'human' && f.teams.find(function (t) { return t.id === user; }).control === 'cpu', 'control flags swapped');
  ok(f.trades.block.players.length === 0 && f.trades.untouchable.length === 0, 'block and untouchables reset');
  ok(!g.fired && !GM.blocked(f) && g.contract.teamId === to && g.contract.startSeason === Y + 1, 'new contract ' + g.contract.startSeason + '–' + g.contract.endSeason);
  ok(owner(f, user).confidence === 75 && GM.approval(f) === 70, 'old owner reset, new owner approval 70');
  ok(g.history.length === 2 && g.history[0].teamId === user && g.history[0].to && g.history[1].teamId === to, 'job history');
  ok(f.news.items.some(function (n) { return /gm-hired/.test(n.eventKey); }), 'hire story');
  ok(!valid(f), 'save after the new job validates ' + valid(f));
})();

console.log('H) rollover with the new team');
(function () {
  var to = f.userTeamId, fa = G.milestones(f).find(function (m) { return m.key === 'freeAgency'; });
  G.advanceTo(f, fa.date);
  ok(f.calendar.currentDate >= fa.date, 'reached free agency ' + f.calendar.currentDate);
  var roll = G.startNextSeason(f);
  ok(roll.started && f.calendar.seasonYear === Y + 1, 'next season started');
  var ms = GM.mandates(f);
  ok(ms.length === 3 && f.gmOffice.seasons[Y + 1].teamId === to, 'new mandates for the new team');
  ok(f.gmOffice.games.teamId === to && f.gmOffice.games.n === 0, 'approval game counter reset');
  ok(!valid(f), 'rolled-over save validates ' + valid(f));
})();

console.log('I) save / load');
(function () {
  ok(!valid(clone(end)), 'JSON round trip validates');
  var m = clone(end); delete m.gmOffice; m.schemaVersion = 37;
  var mm = D.migrate(m);
  ok(mm.schemaVersion === D.SCHEMA_VERSION && GM.isValid(mm) && !!mm.gmOffice && mm.gmOffice.contract.teamId === mm.userTeamId, 'migrated from 37');
  ok(!valid(mm), 'migrated save validates ' + valid(mm));
  ok(JSON.stringify(GM.jobOffers(clone(end), user)) === JSON.stringify(GM.jobOffers(clone(end), user)), 'job offers deterministic');
  var bad = clone(end); bad.gmOffice.direction = 'tanking';
  ok(!GM.isValid(bad) && /GM Office/.test(valid(bad)), 'invalid gmOffice rejected');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
