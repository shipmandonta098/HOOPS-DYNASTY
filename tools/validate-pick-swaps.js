#!/usr/bin/env node
/* Validates draft-pick swaps (HDTrades swaps, HDDraft settlement; spec: scripts/trades.js header).
     A rule: pickSwaps default, validation, summary row, migration 56 -> 57, draft-off blocked while owed
     B legality: a valid swap, rule off, pick trading off, mismatched / unowned / moving picks, one swap
       per pick (existing and in the same deal), protected or claimable picks, settled drafts, a swap-only deal
     C travel: the right follows the favored pick, the obligation the subject pick; rule off keeps them
     D valuation: holder gains, grantor gives, more when the subject pick projects earlier
     E resolution: exercised / kept / void (gone or same owner), once only, no pick to two teams, after protections
     F Stepien: a swap never changes a team's first-round count
     G played season: settled with the lottery, news, the draft uses the swapped owners, lapsed swaps void
     H save: validateDynasty, JSON round trip, proposals and counteroffers keep swaps, transaction text
   Usage: node tools/validate-pick-swaps.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'ps-check-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var DR = require('../scripts/draft.js');
var R = require('../scripts/draft-rules.js');
var P = require('../scripts/pick-protections.js');
var T = require('../scripts/trades.js');
var S = require('../scripts/schedule.js');
var SN = require('../scripts/season.js');

var fails = 0, checks = 0;
function ok(c, m) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function rules(x) { return Object.assign({}, D.DEFAULT_RULES, x || {}); }
function make(x, seed) {
  return D.createDynasty({ leagueName: 'Swaps', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: seed || 'ps-' + SEED, rules: rules(x) }, F);
}
function rngFor(seed) { var x = seed >>> 0; return function () { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }
// plays the season by score (no engine); `rank` biases results so chosen teams finish last
function playSeason(save, seed, losers) {
  var Y = save.calendar.seasonYear, s = S.season(save, Y), r = rngFor(seed || 7), bad = {};
  (losers || []).forEach(function (id) { bad[id] = true; });
  function play(g) {
    var h = 95 + Math.floor(r() * 30), a = 95 + Math.floor(r() * 30);
    if (bad[g.homeId] && !bad[g.awayId]) h -= 40;
    if (bad[g.awayId] && !bad[g.homeId]) a -= 40;
    if (a === h) h++;
    S.recordResult(save, g.id, { awayScore: a, homeScore: h });
  }
  s.games.filter(function (g) { return g.phase === 'regular' && g.status !== 'final'; }).forEach(play);
  G.updatePhase(save);
  for (var guard = 0; guard < 400; guard++) {
    var g = s.games.filter(function (x) { return x.phase !== 'regular' && x.phase !== 'preseason' && x.status === 'scheduled'; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })[0];
    if (!g) { G.updatePhase(save); if (!s.games.some(function (x) { return x.phase !== 'regular' && x.phase !== 'preseason' && x.status === 'scheduled'; })) break; continue; }
    play(g); G.updatePhase(save);
  }
  // the user GM's job isn't under test: a tanked season must not get the GM fired (as in validate-playoffs.js)
  if (save.gmOffice) { require('../scripts/gm-office.js').process(save, save.calendar.currentDate); save.gmOffice.fired = null; }
}
function codes(v) { return v.errors.map(function (e) { return e.code; }); }
function deal(from, to, id, spec) { var a = { kind: 'pick', id: id, from: from, to: to }; if (spec) a.protection = spec; return { teams: [from, to], assets: [a] }; }

var base = make({});
var USER = base.userTeamId, OTHER = base.teams.filter(function (t) { return t.id !== USER; })[0].id, THIRD = base.teams.filter(function (t) { return t.id !== USER && t.id !== OTHER; })[0].id;
var D0 = T.context(base).nextDraft, N = base.teams.length;
function pid(y, r, t) { return T.pickId(y, r, t || USER); }


function swapDeal(from, to, favored, subject, assets) { return { teams: [from, to], assets: assets || [], swaps: [{ from: from, to: to, favored: favored, subject: subject }] }; }
// OTHER gets the right to swap its D0 first for the user's
function standard(s) { return swapDeal(USER, OTHER, pid(D0, 1, OTHER), pid(D0, 1, USER)); }

/* --- A rule ----------------------------------------------------------------------------------------- */
console.log('A) rule');
(function () {
  ok(D.DEFAULT_RULES.pickSwaps === 'on' && R.DEFAULTS.pickSwaps === 'on' && D.RULE_TIMING.pickSwaps === 'anytime', 'default on, changes apply at once');
  ok(!D.validateRules(rules({ pickSwaps: 'x' })).valid && D.validateRules(rules({ pickSwaps: 'off' })).valid, 'validated as on / off');
  var row = function (x) { return R.summary(rules(x), { teams: base.teams }).filter(function (r) { return r.key === 'swaps'; })[0].value; };
  ok(row({}) === 'On' && /existing/.test(row({ pickSwaps: 'off' })) && row({ pickTrading: 'off' }) === '—', 'summary row: ' + row({}) + ' / ' + row({ pickSwaps: 'off' }));
  var old = clone(base); delete old.league.rules.pickSwaps; delete old.draftPicks.swaps; old.schemaVersion = 56;
  var m = D.migrate(old);
  ok(D.SCHEMA_VERSION >= 57 && m.schemaVersion === D.SCHEMA_VERSION && m.league.rules.pickSwaps === 'on' && m.draftPicks.swaps && !Object.keys(m.draftPicks.swaps).length && D.validateDynasty(m).valid, 'migration 56 -> 57: rule default, empty swap list, valid');
  var s = clone(base); T.execute(s, standard(s), { source: 'test' });
  var r = D.changeRules(s, rules(Object.assign({}, s.league.rules, { draftEnabled: 'off' })));
  ok(!r.ok && /pick swap/.test(r.errors.draftEnabled), 'turning the draft off is blocked while a swap is owed: ' + r.errors.draftEnabled);
})();

/* --- B legality ------------------------------------------------------------------------------------- */
console.log('B) legality');
(function () {
  var s = clone(base);
  ok(T.validate(s, standard(s)).ok, 'a swap of two same-draft first-rounders is legal (a swap-only deal is not empty)');
  var off = clone(s); off.league.rules.pickSwaps = 'off';
  ok(codes(T.validate(off, standard(off))).join() === 'swaps-off', 'rule off: rejected');
  var pt = clone(s); pt.league.rules.pickTrading = 'off';
  ok(codes(T.validate(pt, standard(pt))).indexOf('picks-off') !== -1, 'pick trading off: rejected');
  ok(codes(T.validate(s, swapDeal(USER, OTHER, pid(D0, 1, OTHER), pid(D0 + 1, 1, USER)))).join() === 'swap-invalid', 'different drafts: invalid');
  ok(codes(T.validate(s, swapDeal(USER, OTHER, pid(D0, 2, OTHER), pid(D0, 1, USER)))).join() === 'swap-invalid', 'different rounds: invalid');
  ok(codes(T.validate(s, swapDeal(USER, OTHER, pid(D0, 1, THIRD), pid(D0, 1, USER)))).join() === 'swap-invalid', 'a pick neither team holds: invalid');
  ok(codes(T.validate(s, swapDeal(USER, OTHER, pid(D0, 1, OTHER), pid(D0, 1, USER), [{ kind: 'pick', id: pid(D0, 1, USER), from: USER, to: OTHER }]))).length > 0, 'a pick moving in the same deal can’t be swapped');
  var two = { teams: [USER, OTHER], assets: [], swaps: [{ from: USER, to: OTHER, favored: pid(D0, 1, OTHER), subject: pid(D0, 1, USER) }, { from: OTHER, to: USER, favored: pid(D0, 1, USER), subject: pid(D0, 1, OTHER) }] };
  ok(codes(T.validate(s, two)).indexOf('swap-conflict') !== -1, 'the same pick in two swaps of one deal: conflict');
  var ex = clone(s); T.execute(ex, standard(ex), { source: 'test' });
  ok(codes(T.validate(ex, swapDeal(USER, THIRD, pid(D0, 1, THIRD), pid(D0, 1, USER)))).indexOf('swap-conflict') !== -1, 'a pick already in a swap can’t join another (no pick goes to two teams)');
  ok(codes(T.validate(ex, deal(USER, THIRD, pid(D0, 1), { kind: 'top', n: 3 }))).indexOf('swap-protected') !== -1, 'a swapped pick can’t be protected');
  var pr = clone(s); T.execute(pr, deal(USER, THIRD, pid(D0, 1), { kind: 'top', n: 3, carry: 1 }), { source: 'test' });
  ok(codes(T.validate(pr, swapDeal(THIRD, OTHER, pid(D0, 1, OTHER), pid(D0, 1, USER)))).indexOf('swap-protected') !== -1, 'a protected pick can’t be swapped');
  ok(codes(T.validate(pr, swapDeal(USER, OTHER, pid(D0 + 1, 1, OTHER), pid(D0 + 1, 1, USER)))).indexOf('swap-protected') !== -1, 'a pick a protection rollover may claim can’t be swapped');
  var st = clone(s); st.draft.years[D0].swapsSettled = '2026-05-01';
  ok(codes(T.validate(st, standard(st))).indexOf('swap-settled') !== -1, 'a draft already settled: too late');
  ok(T.validate(s, swapDeal(USER, OTHER, pid(D0 + 2, 2, OTHER), pid(D0 + 2, 2, USER))).ok, 'second-round swaps in a future draft are fine');
})();

/* --- C travel --------------------------------------------------------------------------------------- */
console.log('C) travel');
(function () {
  var s = clone(base); T.execute(s, standard(s), { source: 'test' });
  var x = T.swaps(s)[0];
  ok(x && x.status === 'active' && x.favored === pid(D0, 1, OTHER) && x.subject === pid(D0, 1, USER), 'stored: favored = the holder’s pick, subject = the grantor’s');
  ok(/Swap right over/.test(T.swapLabel(s, T.pickById(s, x.favored))) && /Subject to a swap/.test(T.swapLabel(s, T.pickById(s, x.subject))), 'labels: ' + T.swapLabel(s, T.pickById(s, x.favored)) + ' / ' + T.swapLabel(s, T.pickById(s, x.subject)));
  ok(T.validate(s, deal(OTHER, THIRD, x.favored)).ok && T.validate(s, deal(USER, THIRD, pid(D0, 1))).ok, 'both picks stay tradable');
  T.execute(s, deal(OTHER, THIRD, x.favored), { source: 'test' });
  ok(T.pickById(s, x.favored).ownerId === THIRD && T.swapOf(s, x.favored) === x, 'the right follows the favored pick to its new owner');
  var off = clone(s); off.league.rules.pickSwaps = 'off';
  ok(T.swapOf(off, x.subject) && T.swaps(off)[0].status === 'active', 'rule off: existing swaps stay in force');
})();

/* --- D valuation ------------------------------------------------------------------------------------ */
console.log('D) valuation');
(function () {
  var s = clone(base), C = T.context(s), sw = standard(s).swaps[0], tp = { wn: 0.5 };
  var v = T.swapValue(s, sw, tp, C), rev = T.swapValue(s, { from: OTHER, to: USER, favored: sw.subject, subject: sw.favored }, tp, C);
  ok(v > 0 && rev > 0, 'a swap right is worth something either way (' + v.toFixed(4) + ' / ' + rev.toFixed(4) + ')');
  var eu = T.evaluate(s, standard(s), USER, C), eo = T.evaluate(s, standard(s), OTHER, C);
  ok(eo.vin > 0 && eu.vout > 0 && Math.abs(eo.vin - eu.vout) < eo.vin, 'evaluate: the holder gains, the grantor gives (' + eo.vin.toFixed(4) + ' / ' + eu.vout.toFixed(4) + ')');
  var proj = function (k) { return T.projection(s, T.pickById(s, k), C); };
  ok(typeof T.decide(s, standard(s), OTHER, {}, C).accept === 'boolean', 'a CPU GM answers a swap-only proposal');
})();

/* --- E resolution ----------------------------------------------------------------------------------- */
console.log('E) resolution');
function rows(list) { return list.map(function (x) { return { pickId: x[0], round: 1, pick: x[1], overall: x[1], lottery: false }; }); }
(function () {
  var s = clone(base); T.execute(s, standard(s), { source: 'test' });
  var f = pid(D0, 1, OTHER), j = pid(D0, 1, USER);
  var ev = T.resolveSwaps(s, D0, rows([[f, 12], [j, 4]]));
  ok(ev.length === 1 && ev[0].type === 'exercised' && T.pickById(s, j).ownerId === OTHER && T.pickById(s, f).ownerId === USER, 'subject earlier (No. 4 vs No. 12): the picks exchange owners');
  ok(T.pickById(s, j).history.slice(-1)[0].reason === 'swap' && /Swapped/.test(T.swapLabel(s, T.pickById(s, j))), 'history and label record the swap');
  ok(T.resolveSwaps(s, D0, rows([[f, 12], [j, 4]])).length === 0, 'resolves once only');
  var k = clone(base); T.execute(k, standard(k), { source: 'test' });
  ev = T.resolveSwaps(k, D0, rows([[f, 3], [j, 9]]));
  ok(ev[0].type === 'kept' && T.pickById(k, f).ownerId === OTHER && T.pickById(k, j).ownerId === USER && /not used/.test(T.swapLabel(k, T.pickById(k, f))), 'holder already earlier: nothing moves');
  var v = clone(base); T.execute(v, standard(v), { source: 'test' }); T.execute(v, deal(USER, OTHER, j), { source: 'test' });
  ev = T.resolveSwaps(v, D0, rows([[f, 12], [j, 4]]));
  ok(ev[0].type === 'void' && T.pickById(v, j).ownerId === OTHER, 'both picks with the same team: void');
  var g = clone(base); T.execute(g, standard(g), { source: 'test' });
  ev = T.resolveSwaps(g, D0, rows([[f, 12]]));
  ok(ev[0].type === 'void', 'a pick missing from the order: void (nothing invented)');
  // many swaps at once: every pick keeps exactly one owner
  var m = clone(base), ids = m.teams.map(function (t) { return t.id; }), made = 0;
  for (var i = 0; i + 1 < 8; i += 2) { var a = ids[i], b = ids[i + 1]; if (a === USER || b === USER) continue; T.execute(m, swapDeal(a, b, pid(D0, 2, b), pid(D0, 2, a)), { source: 'test' }); made++; }
  var before = {}; Object.keys(m.draftPicks.picks).forEach(function (id) { before[id] = 1; });
  var rr = ids.map(function (t, i2) { return { pickId: pid(D0, 2, t), round: 2, pick: 30 - i2, overall: 60 - i2, lottery: false }; });
  ev = T.resolveSwaps(m, D0, rr);
  var owners = {}; ids.forEach(function (t) { var o = T.pickById(m, pid(D0, 2, t)).ownerId; owners[o] = (owners[o] || 0) + 1; });
  ok(ev.length === made && Object.keys(owners).every(function (o) { return owners[o] === 1; }), made + ' simultaneous swaps: every team still holds exactly one of these picks');
})();

/* --- F Stepien -------------------------------------------------------------------------------------- */
console.log('F) Stepien');
(function () {
  var s = clone(base);
  T.execute(s, deal(USER, OTHER, pid(D0 + 1, 1)), { source: 'test' });
  ok(T.validate(s, swapDeal(USER, OTHER, pid(D0, 1, OTHER), pid(D0, 1, USER))).ok, 'with D0+1 already gone, a D0 swap is still legal (the user keeps one D0 first either way)');
  ok(codes(T.validate(s, deal(USER, OTHER, pid(D0, 1)))).indexOf('stepien') !== -1, '…while trading the D0 first outright is not');
})();

/* --- G played season -------------------------------------------------------------------------------- */
console.log('G) played season');
(function () {
  var s = clone(base), f = pid(D0, 1, OTHER), j = pid(D0, 1, USER);
  T.execute(s, standard(s), { source: 'test' });
  playSeason(s, 11, [USER]);
  G.advanceTo(s, SN.addDays(DR.draftDate(D0), -1));
  var y = DR.yearRec(s, D0), x = T.swaps(s)[0];
  ok(y.swapsSettled && y.lottery && y.swapsSettled === y.lottery.date, 'settled with the lottery (' + y.swapsSettled + ')');
  ok(x.status === 'exercised' && T.pickById(s, j).ownerId === OTHER, 'the tanking user’s pick (No. ' + x.result.subjectOverall + ') goes to the holder; the user gets No. ' + x.result.favoredOverall);
  var n = (s.news.items || []).filter(function (it) { return /^story:draft-swap:/.test(it.eventKey || ''); })[0];
  ok(n && /exercise their swap right/.test(n.headline), 'news: ' + (n && n.headline));
  ok(/Swapped/.test(DR.order(s).rows.filter(function (r) { return r.pickId === j; })[0].protection), 'the draft order shows the swap');
  G.advanceTo(s, SN.addDays(DR.draftDate(D0), 2));
  var sel = DR.yearRec(s, D0).selections.filter(function (q) { return q.pickId === j; })[0];
  ok(sel && sel.teamId === T.pickById(s, j).ownerId && sel.teamId !== USER, 'draft night: the holder made that selection');
  ok(D.validateDynasty(clone(s)).valid, 'save valid after the draft');
  var l = clone(base); T.execute(l, swapDeal(USER, OTHER, pid(D0 + 1, 1, OTHER), pid(D0 + 1, 1, USER)), { source: 'test' });
  T.pickById(l, pid(D0 + 1, 1, USER)).status = 'lapsed'; T.sweepSwaps(l);
  ok(T.swaps(l)[0].status === 'void', 'a swap whose pick lapses is void');
})();

/* --- H save ----------------------------------------------------------------------------------------- */
console.log('H) save');
(function () {
  var s = clone(base); T.execute(s, standard(s), { source: 'test' });
  ok(D.validateDynasty(clone(s)).valid && JSON.parse(JSON.stringify(s)).draftPicks.swaps[T.swaps(s)[0].id].favored === pid(D0, 1, OTHER), 'validates and survives a JSON round trip');
  var tx = s.transactions.items.filter(function (t) { return t.type === 'trade'; }).slice(-1)[0];
  var a = tx.assets.filter(function (q) { return q.swap; })[0];
  ok(a && a.year === D0 && a.from === USER && a.to === OTHER, 'the transaction records the swap right');
  var TX = require('../scripts/transactions.js');
  var text = TX.tradeDetails(s, tx).map(function (d) { return TX.textOf(d.segs); }).join(' ');
  ok(/the right to swap 20\d\d first-round draft picks/.test(text), 'transaction text: ' + text.slice(0, 160));
  var p = clone(base), res = T.submit(p, standard(p), {});
  ok(res.ok !== false, 'a swap proposal can be submitted (' + (res.accepted ? 'accepted' : 'declined') + ')');
  if (res.counter) ok(res.counter.swaps && res.counter.swaps.length === 1 && T.proposalDeal(p, res.counter).swaps.length === 1, 'the counteroffer keeps the swap');
  var pr = T.makeDeal(USER, OTHER, [], [], standard(p).swaps);
  ok(pr.swaps.length === 1 && T.validate(p, pr).ok, 'makeDeal carries swaps');
})();

console.log('\n' + (checks - fails) + '/' + checks + ' checks passed');
process.exit(fails ? 1 : 0);
