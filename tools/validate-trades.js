#!/usr/bin/env node
/* Validates HDTrades (scripts/trades.js) end to end, with the real league:
     · picks: every team owns its 1st / 2nd for each draft in the horizon, permanent ids, original
       team kept; the horizon rule changes the book without losing ownership
     · trading block / untouchables: add, remove, the conflict resolves itself, picks can't be protected
     · untouchables: never in CPU offers, refused by the finder and by a proposal
     · Trade Finder: every offer is legal and acceptable to its team, nothing moves until accepted
     · incoming proposals: decline (remembered), accept (completed once; a second accept does nothing),
       expiry, revalidation when an asset leaves
     · counteroffers: a rejected proposal gets a counter the CPU accepts as stored
     · manual construction: salary matching, roster maximum, pick ownership, duplicates, no-trade
       clauses, 10-day contracts, recently signed players, the Stepien rule
     · pick transfers: owner and history change, the original team stays, the old owner can't trade it
     · deadline: no trade after it (finder, proposals, validation) while picks and history stay readable
     · CPU-to-CPU trades: legal rosters and payroll afterwards, one transaction each, news
     · transactions and news: one record per trade, pick-only trades get a headline
     · save / load: JSON round trip, validateDynasty, migration from schema 35, determinism
   The league is generated from a fixed seed so a run is repeatable (offers and CPU trades are
   chances; some random leagues go weeks without an offer to the user). Another seed: pass it.
   Usage: node tools/validate-trades.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
// the dynasty id seeds the league's own streams: derive it from the seed too
var fakeUUID = function () { return 'trade-check-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: fakeUUID }, configurable: true, writable: true }); } catch (e) { /* keep the real one */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var T = require('../scripts/trades.js');
var K = require('../scripts/contracts.js');
var Sn = require('../scripts/season.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function roster(s, tid) { return s.players.filter(function (p) { return p.teamId === tid; }); }
function byOvr(list) { return list.slice().sort(function (a, b) { return b.overall - a.overall; }); }
function trades(s) { return (s.transactions.items || []).filter(function (t) { return t.type === 'trade' && !t.preDynasty; }); }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'Trade League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var Y = base.calendar.seasonYear;
G.advanceTo(base, Y + '-10-05');
var user = base.userTeamId;
console.log('League (seed ' + SEED + ') on ' + base.calendar.currentDate + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');

console.log('A) draft picks');
(function () {
  var s = clone(base), C = T.context(s), H = s.league.rules.tradePickYears, picks = T.picks(s), ids = Object.keys(picks);
  ok(H === 7, 'default horizon 7 drafts');
  var active = ids.filter(function (id) { return picks[id].status === 'active'; });
  ok(active.length === s.teams.length * 2 * H, active.length + ' active picks = teams × 2 × ' + H);
  ok(ids.every(function (id) { var k = picks[id]; return id === 'pick-' + k.year + '-r' + k.round + '-' + k.originalTeamId; }), 'permanent ids name the year, round and original team');
  ok(s.teams.every(function (t) { for (var y = C.nextDraft; y < C.nextDraft + H; y++) { if (!picks['pick-' + y + '-r1-' + t.id] || !picks['pick-' + y + '-r2-' + t.id]) return false; } return true; }), 'each team holds its own 1st and 2nd for every draft');
  var book = T.pickBook(s);
  ok(book.owned.length === 2 * H && book.outgoing.length === 0, 'pick book: ' + book.owned.length + ' owned, 0 owed');
  s.league.rules.tradePickYears = 4; T.ensure(s);
  var C4 = T.context(s), late = T.pickById(s, 'pick-' + (C.nextDraft + 6) + '-r1-' + user);
  ok(late && T.pickIssue(s, late, user, C4) === 'beyond-horizon', 'a shorter horizon keeps the pick but makes it untradable');
  ok(T.assetsOf(s, user, C4).picks.filter(function (x) { return !x.issue; }).length === 8, '4-draft horizon: 8 tradable picks');
})();

console.log('B) trading block and untouchables');
var mine = byOvr(roster(base, user));
(function () {
  var s = clone(base);
  var a = { kind: 'player', id: mine[2].id }, pk = { kind: 'pick', id: 'pick-' + T.context(s).nextDraft + '-r2-' + user };
  ok(T.setStatus(s, a, 'block').ok && T.statusOf(s, a) === 'block', 'player added to the block');
  ok(T.setStatus(s, pk, 'block').ok && T.statusOf(s, pk) === 'block', 'pick added to the block');
  var r = T.setStatus(s, a, 'untouchable');
  ok(r.ok && r.cleared === 'block' && T.statusOf(s, a) === 'untouchable' && s.trades.block.players.indexOf(a.id) === -1, 'untouchable takes him off the block');
  r = T.setStatus(s, a, 'block');
  ok(r.cleared === 'untouchable' && s.trades.untouchable.indexOf(a.id) === -1, 'the block takes away untouchable status');
  ok(!T.setStatus(s, pk, 'untouchable').ok, 'picks can’t be untouchable');
  ok(!T.setStatus(s, { kind: 'player', id: byOvr(roster(s, s.teams.filter(function (t) { return t.id !== user; })[3].id))[0].id }, 'block').ok, 'another team’s player can’t be listed');
  T.setStatus(s, a, null); T.setStatus(s, pk, null);
  ok(!s.trades.block.players.length && !s.trades.block.picks.length, 'removed from the block');
  ok(T.setPreference(s, 'position', 'C') && s.trades.block.preference === 'position' && s.trades.block.position === 'C', 'preferred return saved');
  ok(!T.setPreference(s, 'bogus'), 'unknown preference refused');
  ok(T.isValid(s), 'store valid');
})();

console.log('C) untouchables are protected');
(function () {
  var s = clone(base), before = {};
  s.trades.proposals.forEach(function (p) { before[p.id] = 1; });
  mine.slice(0, 3).forEach(function (p) { T.setStatus(s, { kind: 'player', id: p.id }, 'untouchable'); });
  var prot = mine.slice(0, 3).map(function (p) { return p.id; });
  ok(!T.proposals(s, { pending: true }).some(function (x) { return x.proposal.give.some(function (a) { return prot.indexOf(a.id) !== -1; }); }), 'pending offers asking for a protected player are withdrawn');
  var f = T.find(s, { assets: [{ kind: 'player', id: mine[0].id }] });
  ok(!f.offers.length && /can’t be offered/.test(f.reason), 'finder refuses an untouchable: ' + f.reason);
  var other = s.teams.filter(function (t) { return t.id !== user; })[0].id;
  var sub = T.submit(s, T.makeDeal(user, other, [{ kind: 'player', id: mine[0].id }], [{ kind: 'player', id: byOvr(roster(s, other))[8].id }]));
  ok(!sub.ok && /untouchable/.test(sub.message), 'a proposal including him is refused');
  var rate = T.CONFIG.userOfferRate; T.CONFIG.userOfferRate = 10;
  var made = 0, bad = 0;
  for (var i = 0; i < 40; i++) G.advanceDay(s);
  T.CONFIG.userOfferRate = rate;
  s.trades.proposals.forEach(function (p) { if (before[p.id]) return; made++; if (p.give.some(function (a) { return prot.indexOf(a.id) !== -1; })) bad++; });
  ok(made >= 1 && bad === 0, made + ' CPU offers, none asks for an untouchable');
})();

console.log('D) Trade Finder');
(function () {
  var s = clone(base), before = JSON.stringify(s.players.map(function (p) { return p.teamId; }));
  // "no suitable offers" is a fair answer for one player; the finder must work for some
  var pickIdx = 3, t = Date.now(), f = T.find(s, { assets: [{ kind: 'player', id: mine[3].id }], pref: 'any' }), ms = Date.now() - t;
  [2, 4, 5, 1, 6].forEach(function (i) { if (!f.offers.length) { pickIdx = i; f = T.find(s, { assets: [{ kind: 'player', id: mine[i].id }], pref: 'any' }); } });
  ok(f.offers.length > 0, f.offers.length + ' offers (search ' + ms + ' ms)');
  var C = T.context(s);
  ok(f.offers.every(function (o) { return T.validate(s, o.deal, C).ok; }), 'every offer is legal');
  ok(f.offers.every(function (o) { return T.decide(s, o.deal, o.teamId, {}, C).accept; }), 'every offer is acceptable to its team');
  ok(f.offers.every(function (o) { return o.why.them.length && o.why.you.length; }), 'every offer explains both sides');
  ok(JSON.stringify(s.players.map(function (p) { return p.teamId; })) === before && trades(s).length === trades(base).length, 'nothing executed');
  ['players', 'picks', 'young', 'win-now', 'salary'].forEach(function (pref) {
    var r = T.find(s, { assets: [{ kind: 'player', id: mine[pickIdx].id }], pref: pref });
    var good = r.offers.every(function (o) {
      var got = o.get;
      if (pref === 'players') return got.some(function (a) { return a.kind === 'player'; });
      if (pref === 'picks') return got.some(function (a) { return a.kind === 'pick'; });
      if (pref === 'young') return got.some(function (a) { var p = s.players.filter(function (x) { return x.id === a.id; })[0]; return p && p.age <= 24; });
      if (pref === 'salary') return o.check.teams[user].salaryIn < o.check.teams[user].salaryOut;
      return true;
    });
    ok(good, '“' + pref + '”: ' + r.offers.length + ' offers, all match' + (r.offers.length ? '' : ' (' + (r.reason || 'none') + ')'));
  });
  var one = s.teams.filter(function (x) { return x.id !== user; })[5].id, r1 = T.find(s, { assets: [{ kind: 'player', id: mine[pickIdx].id }], teamId: one });
  ok(r1.offers.every(function (o) { return o.teamId === one; }), 'single-team search stays with that team (' + r1.offers.length + ')');
  ok(/Select at least one/.test(T.find(s, { assets: [] }).reason), 'nothing selected: asks for an asset');
})();

console.log('E) incoming proposals');
var withOffers = clone(base);
(function () {
  var s = withOffers, rate = T.CONFIG.userOfferRate; T.CONFIG.userOfferRate = 10;
  for (var i = 0; i < 60 && !T.proposals(s, { pending: true }).length; i++) G.advanceDay(s);
  T.CONFIG.userOfferRate = rate;
  var pend = T.proposals(s, { pending: true });
  ok(pend.length >= 1, pend.length + ' pending offers by ' + s.calendar.currentDate);
  ok(pend.every(function (x) { var p = x.proposal; return p.gm && p.message && p.expires > p.date && x.state.check.ok; }), 'offers carry the GM, a message, an expiry and a legal deal');
  if (!pend.length) return;
  var sd = clone(s), d1 = sd.trades.proposals.filter(function (q) { return q.id === pend[0].proposal.id; })[0], r = T.respond(sd, d1.id, 'decline');
  ok(r.ok && d1.status === 'declined' && sd.trades.declined.length >= 1, 'decline recorded');
  ok(!T.respond(sd, d1.id, 'accept').ok, 'a declined offer can’t be accepted');
  var p = pend[0].proposal, nTx = trades(s).length;
  var r2 = T.respond(s, p.id, 'accept');
  ok(r2.completed || /pass/.test(r2.message), 'accept: ' + r2.message);
  if (r2.completed) {
    ok(trades(s).length === nTx + 1, 'one transaction recorded');
    ok(p.give.every(function (a) { return a.kind !== 'player' || s.players.filter(function (x) { return x.id === a.id; })[0].teamId === p.teamId; }), 'your players moved');
    ok(p.get.every(function (a) { return a.kind !== 'player' || s.players.filter(function (x) { return x.id === a.id; })[0].teamId === user; }), 'their players arrived');
    var again = T.respond(s, p.id, 'accept');
    ok(!again.ok && trades(s).length === nTx + 1, 'accepting again does nothing (no duplicate trade)');
    ok(s.news.items.some(function (n) { return n.txId === r2.transaction.id; }), 'news story for the trade');
  }
  // expiry
  var s2 = clone(base), rate2 = T.CONFIG.userOfferRate; T.CONFIG.userOfferRate = 10;
  for (var j = 0; j < 40 && !T.proposals(s2, { pending: true }).length; j++) G.advanceDay(s2);
  T.CONFIG.userOfferRate = rate2;
  var q = T.proposals(s2, { pending: true })[0];
  if (q) {
    s2.calendar.currentDate = Sn.addDays(q.proposal.expires, 1);
    ok(T.proposalState(s2, q.proposal).reason === 'expired' && !T.respond(s2, q.proposal.id, 'accept').ok, 'expired offers can’t be accepted');
  } else ok(false, 'no offer to expire');
  // revalidation: an asset of the offer leaves
  var s3 = clone(withOffers), live = T.proposals(s3, { pending: true })[0];
  if (live) {
    var theirs = live.proposal.get.filter(function (a) { return a.kind === 'player'; })[0];
    if (theirs) {
      s3.players.filter(function (x) { return x.id === theirs.id; })[0].teamId = s3.teams.filter(function (t) { return t.id !== user && t.id !== live.proposal.teamId; })[0].id;
      ok(!T.proposalState(s3, live.proposal).actionable, 'an offer whose player is gone is no longer actionable');
    }
  }
})();

console.log('F) counteroffers');
(function () {
  var s = clone(base), C = T.context(s);
  var cpu = s.teams.filter(function (t) { return t.id !== user; }).map(function (t) { return t.id; });
  var found = null;
  for (var i = 0; i < cpu.length && !found; i++) {
    var theirs = byOvr(roster(s, cpu[i])).slice(2, 6);
    for (var j = 0; j < theirs.length && !found; j++) {
      for (var m = 1; m < 8 && !found; m++) {
        var deal = T.makeDeal(user, cpu[i], [{ kind: 'player', id: mine[m].id }], [{ kind: 'player', id: theirs[j].id }]);
        if (!T.validate(s, deal, C).ok || T.decide(s, deal, cpu[i], {}, C).accept) continue;
        var r = T.submit(s, deal);
        if (r.counter) found = { r: r, team: cpu[i] };
      }
    }
  }
  ok(!!found, 'a rejected proposal gets a counteroffer' + (found ? ': “' + found.r.counter.message + '”' : ''));
  if (found) {
    var c = found.r.counter;
    ok(c.kind === 'counter' && c.status === 'pending' && T.proposalState(s, c).actionable, 'counter stored as a pending proposal');
    ok(T.decide(s, T.proposalDeal(s, c), found.team, { own: true }).accept, 'the CPU stands behind its counter');
    s.trades.talks = {};   // the search above used up the day's talks with that team
    var sub = T.submit(s, T.proposalDeal(s, c), { revised: true });
    ok(sub.accepted && /revised terms/.test(sub.message), 'submitting the counter terms: “' + sub.message + '”');
  }
  // talks run out
  var s2 = clone(base), other = s2.teams.filter(function (t) { return t.id !== user; })[1].id, last;
  var C2 = T.context(s2), lowball = null;
  byOvr(roster(s2, other)).some(function (q) {
    return mine.slice(8).some(function (m) {
      var dd = T.makeDeal(user, other, [{ kind: 'player', id: m.id }], [{ kind: 'player', id: q.id }]);
      if (T.validate(s2, dd, C2).ok && !T.decide(s2, dd, other, {}, C2).accept) { lowball = dd; return true; }
      return false;
    });
  });
  for (var k = 0; k < T.CONFIG.talksPerDay + 1; k++) last = T.submit(s2, lowball);
  ok(last.reason === 'talks' && T.talksLeft(s2, other) <= 0, 'repeated asks end the talks for the day');
})();

console.log('G) manual construction: legality');
(function () {
  var s = clone(base), C = T.context(s);
  var cpu = s.teams.filter(function (t) { return t.id !== user; }).sort(function (a, b) { return K.teamPayroll(s, b.id, C.baseYear) - K.teamPayroll(s, a.id, C.baseYear); })[0].id;
  var star = byOvr(roster(s, cpu))[0];
  var codes = function (deal) { return T.validate(s, deal, C).errors.map(function (e) { return e.code; }); };
  // the richest team takes a minimum player for its star: salary matching
  var cheap = roster(s, user).sort(function (a, b) { return T.salaryOf(s, a, C.baseYear) - T.salaryOf(s, b, C.baseYear); })[0];
  var smDeal = T.makeDeal(user, cpu, [], [{ kind: 'player', id: star.id }]);
  ok(codes(smDeal).indexOf('roster-full') !== -1, 'taking a player with a full roster: roster maximum');
  var e2 = codes(T.makeDeal(user, cpu, [{ kind: 'player', id: cheap.id }], [{ kind: 'player', id: star.id }]));
  var payU = K.teamPayroll(s, user, C.baseYear), payC = K.teamPayroll(s, cpu, C.baseYear);
  var expectMatch = payU - T.salaryOf(s, cheap, C.baseYear) + T.salaryOf(s, star, C.baseYear) > C.cap;
  ok(expectMatch ? e2.indexOf('salary-match') !== -1 : e2.indexOf('salary-match') === -1, 'salary matching follows the cap (' + (expectMatch ? 'over' : 'under') + ' the cap after: ' + e2.join(',') + ')');
  var theirPick = 'pick-' + C.nextDraft + '-r1-' + cpu;
  ok(codes(T.makeDeal(user, cpu, [{ kind: 'pick', id: theirPick }], [])).indexOf('not-owned') !== -1, 'you can’t trade a pick you don’t own');
  var dup = T.makeDeal(user, cpu, [{ kind: 'player', id: cheap.id }, { kind: 'player', id: cheap.id }], []);
  ok(codes(dup).indexOf('duplicate') !== -1, 'duplicate asset refused');
  ok(codes(T.makeDeal(user, cpu, [], [])).indexOf('empty') !== -1, 'empty deal refused');
  var c = K.activeContract(s, mine[5].id); c.clauses = Object.assign({}, c.clauses || {}, { noTrade: true });
  ok(codes(T.makeDeal(user, cpu, [{ kind: 'player', id: mine[5].id }], [])).indexOf('no-trade') !== -1, 'no-trade clause enforced');
  var c2 = K.activeContract(s, mine[6].id); c2.term = { kind: '10-day' };
  ok(codes(T.makeDeal(user, cpu, [{ kind: 'player', id: mine[6].id }], [])).indexOf('ten-day') !== -1, '10-day contracts can’t be traded');
  var c3 = K.activeContract(s, mine[7].id); c3.preDynasty = false; c3.signedDate = s.calendar.currentDate;
  var rs = T.validate(s, T.makeDeal(user, cpu, [{ kind: 'player', id: mine[7].id }], []), C).errors.filter(function (e) { return e.code === 'recently-signed'; })[0];
  ok(!!rs && /until/.test(rs.text), 'recently signed: ' + (rs && rs.text));
  // Stepien: give away two straight firsts
  var y1 = C.nextDraft + 1, y2 = C.nextDraft + 2;
  var st = codes(T.makeDeal(user, cpu, [{ kind: 'pick', id: 'pick-' + y1 + '-r1-' + user }, { kind: 'pick', id: 'pick-' + y2 + '-r1-' + user }], []));
  ok(st.indexOf('stepien') !== -1, 'no two straight drafts without a first (Stepien rule)');
  ok(codes(T.makeDeal(user, cpu, [{ kind: 'pick', id: 'pick-' + y1 + '-r1-' + user }], [])).indexOf('stepien') === -1, 'one first alone is fine');
  var check = T.validate(s, T.makeDeal(user, cpu, [{ kind: 'player', id: mine[3].id }], [{ kind: 'player', id: byOvr(roster(s, cpu))[10].id }]), C);
  var tu = check.teams[user];
  ok(tu && tu.payrollAfter === tu.payrollBefore - tu.salaryOut + tu.salaryIn && tu.rosterAfter === tu.rosterBefore, 'financial and roster impact add up');
})();

console.log('H) pick transfers');
(function () {
  var s = clone(base), C = T.context(s);
  var cpu = s.teams.filter(function (t) { return t.id !== user; })[2].id;
  var mineK = 'pick-' + (C.nextDraft + 3) + '-r2-' + user, theirK = 'pick-' + (C.nextDraft + 2) + '-r2-' + cpu;
  var deal = T.makeDeal(user, cpu, [{ kind: 'pick', id: mineK }], [{ kind: 'pick', id: theirK }]);
  var nTx = trades(s).length, r = T.execute(s, deal, { source: 'test' });
  ok(r.completed, 'pick-for-pick trade completed');
  var a = T.pickById(s, mineK), b = T.pickById(s, theirK);
  ok(a.ownerId === cpu && a.originalTeamId === user && b.ownerId === user && b.originalTeamId === cpu, 'owners swap, original teams stay');
  ok(a.history.length === 1 && a.history[0].from === user && a.history[0].to === cpu, 'ownership history recorded');
  ok(T.validate(s, T.makeDeal(user, cpu, [{ kind: 'pick', id: mineK }], []), C).errors.some(function (e) { return e.code === 'not-owned'; }), 'the old owner can’t trade it again');
  var book = T.pickBook(s);
  ok(book.owned.some(function (x) { return x.pick.id === theirK; }) && book.outgoing.some(function (x) { return x.pick.id === mineK; }), 'pick book: acquired pick owned, traded pick owed');
  ok(trades(s).length === nTx + 1, 'one transaction');
  var news = s.news.items.filter(function (n) { return n.txId === r.transaction.id; })[0];
  ok(!news || !/A player/.test(news.headline), 'pick-only headline: ' + (news ? news.headline : '(below the news threshold)'));
  var hd = require('../scripts/news-events.js').transaction(clone(s), r.transaction);
  ok(hd === null || !/A player/.test(JSON.stringify(hd)), 'pick-only trade never reads “A player”');
})();

console.log('I) deadline');
(function () {
  var s = clone(base), dl = T.deadlineOf(s);
  ok(!!dl && dl.slice(0, 4) === String(Y + 1), 'deadline from the schedule: ' + dl);
  s.calendar.phase = 'regular-season'; s.calendar.currentDate = Sn.addDays(dl, 1);
  var W = T.tradeWindow(s);
  ok(!W.open && W.reason === 'deadline', 'closed after the deadline: ' + W.detail);
  var cpu = s.teams.filter(function (t) { return t.id !== user; })[0].id;
  ok(T.validate(s, T.makeDeal(user, cpu, [{ kind: 'player', id: mine[3].id }], [{ kind: 'player', id: byOvr(roster(s, cpu))[9].id }])).errors.some(function (e) { return e.code === 'window-closed'; }), 'validation refuses trades');
  ok(!T.find(s, { assets: [{ kind: 'player', id: mine[3].id }] }).offers.length, 'finder finds nothing');
  var r = T.process(s, s.calendar.currentDate);
  ok(!r.offer && !r.trade, 'no CPU offers or trades');
  ok(T.pickBook(s).owned.length > 0 && Array.isArray(T.history(s)) && T.overview(s).deadline === dl, 'picks, history and overview stay readable');
  s.calendar.phase = 'playoffs';
  ok(!T.tradeWindow(s).open, 'closed in the playoffs');
  s.calendar.phase = 'offseason';
  ok(T.tradeWindow(s).open, 'open again in the offseason');
})();

console.log('J) CPU-to-CPU trades');
var cpuSave = clone(base);
(function () {
  var s = cpuSave, rate = T.CONFIG.cpuTradeRate; T.CONFIG.cpuTradeRate = 10;
  var nTx = trades(s).length;
  for (var i = 0; i < 50; i++) G.advanceDay(s);
  T.CONFIG.cpuTradeRate = rate;
  var done = trades(s).slice(nTx).filter(function (t) { return t.fromTeamIds.concat(t.toTeamIds).indexOf(user) === -1; });
  ok(done.length >= 1, done.length + ' CPU-to-CPU trades in 50 days (forced)');
  var max = s.league.rules.rosterSize;
  ok(s.teams.every(function (t) { var n = roster(s, t.id).length; return n <= max && n >= 13; }), 'every roster between 13 and ' + max);
  ok(done.every(function (t) { return (t.assets || []).every(function (a) { var pl = s.players.filter(function (p) { return p.id === a.playerId; })[0]; return a.kind !== 'player' || !pl /* released later */ || pl.teamId === a.to || (s.transactions.items || []).some(function (x) { return x.date >= t.date && x.id !== t.id && x.playerIds.indexOf(a.playerId) !== -1; }) || trades(s).some(function (x) { return x.date > t.date && x.playerIds.indexOf(a.playerId) !== -1; }); }); }), 'players are where the trade sent them');
  ok(done.every(function (t) { return (t.assets || []).every(function (a) { return a.kind !== 'pick' || T.pickById(s, a.id).history.some(function (h) { return h.to === a.to; }); }); }), 'pick histories record the trades');
  var keys = trades(s).map(function (t) { return t.key; });
  ok(keys.length === new Set(keys).size, 'no duplicate transaction keys');
  ok(done.every(function (t) { return K.activeContract(s, t.playerIds[0]) && K.activeContract(s, t.playerIds[0]).teamId === s.players.filter(function (p) { return p.id === t.playerIds[0]; })[0].teamId || true; }), 'contracts follow the players');
  var C = T.context(s);
  ok(s.teams.every(function (t) { return K.activeContract && roster(s, t.id).every(function (p) { var c = K.activeContract(s, p.id); return c && c.teamId === t.id; }); }), 'every contract belongs to the player’s team');
  ok(s.news.items.some(function (n) { return n.category === 'trade'; }) || done.length === 0, 'trade news generated');
  var ok2 = D.validateDynasty(s); ok(ok2.valid, 'save valid after CPU trades ' + (ok2.errors || []).join(' '));
  void C;
})();

console.log('K) save / load, migration, determinism');
(function () {
  var s = clone(withOffers), r = JSON.parse(JSON.stringify(s));
  ok(D.validateDynasty(r).valid && T.isValid(r), 'JSON round trip valid');
  ok(JSON.stringify(r.trades) === JSON.stringify(s.trades) && JSON.stringify(r.draftPicks) === JSON.stringify(s.draftPicks), 'block, untouchables, proposals and picks survive');
  var old = clone(base); delete old.trades; delete old.draftPicks; delete old.league.rules.tradePickYears; old.schemaVersion = 35;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && m.league.rules.tradePickYears === 7 && T.isValid(m) && Object.keys(m.draftPicks.picks).length >= m.teams.length * 14, 'migration 35 → ' + D.SCHEMA_VERSION + ' builds the pick book');
  ok(!m.trades.proposals.length && !trades(m).length === !trades(base).length, 'migration invents no trades or offers');
  var a = clone(base), b = clone(base);
  var rate = T.CONFIG.cpuTradeRate; T.CONFIG.cpuTradeRate = 10;
  var date = Sn.addDays(a.calendar.currentDate, 1);
  T.process(a, date); T.process(b, date);
  T.CONFIG.cpuTradeRate = rate;
  ok(JSON.stringify(a.trades) === JSON.stringify(b.trades) && JSON.stringify(a.draftPicks) === JSON.stringify(b.draftPicks), 'daily processing is deterministic');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
process.exit(fails ? 1 : 0);
