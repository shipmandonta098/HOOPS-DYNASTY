#!/usr/bin/env node
/* Validates draft-pick protections (scripts/pick-protections.js, HDTrades, HDDraft).
     A terms model: normalize, validate, labels, covers, rollover claims and outcomes
     B rule: pickProtections default, validation, summary row, migration 55 -> 56
     C trade legality: new protections (original team only, valid range, lottery terms, rule off),
       claimed later picks encumbered, terms travel with the pick, rule off keeps existing terms,
       the original team getting the pick back clears them
     D valuation: protection lowers a pick's value in order (unprotected > rollover > ends)
     E Stepien: every conveyance scenario is checked
     F resolution: conveys outside the range; inside, returns and rolls over; carry exhausted ->
       next pick unprotected or the obligation ends; lottery protection; chained rollovers; once only
     G played seasons: lottery on (settled after the lottery) and lottery off (settled when the
       field is set), news, the draft uses the right owner, draft-off blocked while owed
     H save: validateDynasty, JSON round trip, proposals keep terms, deal signatures differ
   Usage: node tools/validate-pick-protections.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'pp-check-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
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
  return D.createDynasty({ leagueName: 'Protections', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: seed || 'pp-' + SEED, rules: rules(x) }, F);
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

/* --- A terms model ---------------------------------------------------------------------------------- */
console.log('A) terms model');
(function () {
  ok(P.normalize(null) === null && P.normalize({ kind: 'nope' }) === null && P.normalize({ kind: 'top' }) === null, 'unprotected / unreadable terms normalize to null');
  var s = P.normalize({ kind: 'top', n: 5, carry: 9, final: 'x' });
  ok(s.n === 5 && s.carry === 3 && s.final === 'void', 'carry capped at 3, unknown final -> void');
  ok(P.validate({ kind: 'top', n: N }, { round: 1, teams: N }) && P.validate({ kind: 'top', n: 0 }, { round: 1, teams: N }) && !P.validate({ kind: 'top', n: N - 1 }, { round: 1, teams: N }), 'range 1..teams-1 (a whole round can’t be protected)');
  ok(!!P.validate({ kind: 'lottery' }, { round: 2, teams: N }) && !P.validate({ kind: 'lottery' }, { round: 1, teams: N }), 'lottery protection: first round only');
  ok(P.short({ kind: 'top', n: 5 }) === 'Top-5 protected' && P.short({ kind: 'lottery' }) === 'Lottery protected' && P.short(null) === 'Unprotected', 'short labels');
  ok(/rolls over 2 drafts, then unprotected/.test(P.label({ kind: 'top', n: 3, carry: 2, final: 'unprotected' })) && /obligation ends/.test(P.label({ kind: 'top', n: 3 })), 'full labels describe the rollover');
  ok(P.covers({ kind: 'top', n: 5 }, 5) && !P.covers({ kind: 'top', n: 5 }, 6) && P.covers({ kind: 'lottery' }, 20, true) && !P.covers({ kind: 'lottery' }, 2, false), 'covers: top-N by slot, lottery by lottery status');
  ok(JSON.stringify(P.claimYears(2026, { kind: 'top', n: 1, carry: 2, final: 'unprotected' })) === '[2027,2028,2029]' && JSON.stringify(P.claimYears(2026, { kind: 'top', n: 1, carry: 1 })) === '[2027]' && P.claimYears(2026, { kind: 'top', n: 1 }).length === 0, 'claims: carry drafts (+1 when it ends unprotected)');
  ok(JSON.stringify(P.outcomes(2026, { kind: 'top', n: 1, carry: 1 })) === '[2026,2027,null]' && JSON.stringify(P.outcomes(2026, { kind: 'top', n: 1, final: 'unprotected' })) === '[2026,2027]', 'outcomes include "never conveys" only when it can end');
  ok(Math.abs(P.conveyChance({ kind: 'top', n: 2 }, [0.5, 0.3, 0.2]) - 0.2) < 1e-9 && P.conveyChance(null, [1]) === 1, 'convey chance excludes the protected slots');
})();

/* --- B rule ----------------------------------------------------------------------------------------- */
console.log('B) rule');
(function () {
  ok(D.DEFAULT_RULES.pickProtections === 'on' && R.DEFAULTS.pickProtections === 'on', 'default: on');
  ok(!D.validateRules(rules({ pickProtections: 'maybe' })).valid && D.validateRules(rules({ pickProtections: 'off' })).valid, 'validated as on / off');
  ok(D.RULE_TIMING.pickProtections === 'anytime', 'changes apply at once (existing obligations unaffected)');
  var row = R.summary(rules({}), { teams: base.teams }).filter(function (x) { return x.key === 'protections'; })[0];
  var rowOff = R.summary(rules({ pickProtections: 'off' }), { teams: base.teams }).filter(function (x) { return x.key === 'protections'; })[0];
  ok(row && row.value === 'On' && /existing/.test(rowOff.value), 'summary row: ' + row.value + ' / ' + rowOff.value);
  var old = clone(base);
  delete old.league.rules.pickProtections;
  Object.keys(old.draftPicks.picks).forEach(function (id) { delete old.draftPicks.picks[id].protection; });
  old.schemaVersion = 55;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION >= 56 && m.league.rules.pickProtections === 'on', 'migration 55 -> 56 fills the rule');
  ok(Object.keys(m.draftPicks.picks).every(function (id) { return m.draftPicks.picks[id].protection === null; }), 'migration: every existing pick unprotected');
  ok(D.validateDynasty(m).valid, 'migrated save validates');
})();

/* --- C trade legality ------------------------------------------------------------------------------- */
console.log('C) trade legality');
var protectedSave;
(function () {
  var s = clone(base), top5 = { kind: 'top', n: 5, carry: 1, final: 'unprotected' };
  ok(T.validate(s, deal(USER, OTHER, pid(D0, 1), top5)).ok, 'the original team can protect its own pick');
  ok(codes(T.validate(s, deal(USER, OTHER, pid(D0, 1), { kind: 'top', n: N }))).indexOf('protection-invalid') !== -1, 'a whole-round range is rejected');
  ok(codes(T.validate(s, deal(USER, OTHER, pid(D0, 2), { kind: 'lottery' }))).indexOf('protection-invalid') !== -1, 'lottery protection on a second-rounder is rejected');
  var noLot = clone(s); noLot.league.rules.lotteryEnabled = 'off';
  ok(codes(T.validate(noLot, deal(USER, OTHER, pid(D0, 1), { kind: 'lottery' }))).indexOf('protection-invalid') !== -1, 'lottery protection needs a lottery');
  var off = clone(s); off.league.rules.pickProtections = 'off';
  var vo = T.validate(off, deal(USER, OTHER, pid(D0, 1), top5));
  ok(codes(vo).indexOf('protections-off') !== -1 && T.validate(off, deal(USER, OTHER, pid(D0, 1))).ok, 'rule off: no new protections, unprotected trades fine (' + vo.errors[0].text + ')');
  // claims blocked: next year's pick already traded
  var tr = clone(s);
  T.execute(tr, deal(USER, THIRD, pid(D0 + 1, 1)), { source: 'test' });
  ok(codes(T.validate(tr, deal(USER, OTHER, pid(D0, 1), top5))).indexOf('protection-claims') !== -1, 'rollover terms rejected when a later pick they claim is already traded');
  ok(codes(T.validate(tr, deal(USER, OTHER, pid(D0, 1), { kind: 'top', n: 5 }))).join() === 'stepien', 'terms without a rollover claim nothing (only Stepien: D0 may convey with D0+1 gone)');
  T.execute(tr, deal(USER, THIRD, pid(D0 + 1, 2)), { source: 'test' });
  ok(T.validate(tr, deal(USER, OTHER, pid(D0, 2), { kind: 'top', n: 5 })).ok && codes(T.validate(tr, deal(USER, OTHER, pid(D0, 2), { kind: 'top', n: 5, carry: 1 }))).indexOf('protection-claims') !== -1, 'second round: ending terms fine, a rollover onto a traded pick rejected');
  // same deal: protect D0 and send D0+1
  var both = { teams: [USER, OTHER], assets: [{ kind: 'pick', id: pid(D0, 1), from: USER, to: OTHER, protection: top5 }, { kind: 'pick', id: pid(D0 + 1, 1), from: USER, to: OTHER }] };
  ok(codes(T.validate(s, both)).some(function (c) { return c === 'protection-claims' || c === 'encumbered'; }), 'a claimed pick can’t go in the same deal');
  // execute
  var ex = T.execute(s, deal(USER, OTHER, pid(D0, 1), top5), { source: 'test' });
  var k = T.pickById(s, pid(D0, 1));
  ok(ex.completed && k.ownerId === OTHER && k.protection && k.protection.n === 5 && k.protection.carry === 1, 'executed: the pick carries its terms');
  var tx = ((s.transactions && s.transactions.items) || []).filter(function (t) { return t.type === 'trade'; }).slice(-1)[0];
  var txA = tx && (tx.assets || []).filter(function (a) { return a.kind === 'pick'; })[0];
  ok(txA && txA.protection === 'Top-5 protected', 'the transaction records the protection: ' + (txA && txA.protection));
  var C = T.context(s);
  ok(T.pickIssue(s, T.pickById(s, pid(D0 + 1, 1)), USER, C) === 'encumbered' && T.pickIssue(s, T.pickById(s, pid(D0 + 2, 1)), USER, C) === 'encumbered', 'the rollover drafts’ picks are encumbered');
  ok(T.pickIssue(s, T.pickById(s, pid(D0 + 3, 1)), USER, C) !== 'encumbered' && T.pickIssue(s, T.pickById(s, pid(D0 + 1, 2)), USER, C) !== 'encumbered', 'other drafts and rounds aren’t');
  ok(codes(T.validate(s, deal(OTHER, THIRD, pid(D0, 1), { kind: 'top', n: 3 }))).indexOf('protection-owner') !== -1, 'the holder can’t change the terms');
  // terms travel with the pick, even with the rule off
  var trav = clone(s); trav.league.rules.pickProtections = 'off';
  var r = D.changeRules(trav, rules(Object.assign({}, trav.league.rules, { pickProtections: 'off' })));
  ok(T.validate(trav, deal(OTHER, THIRD, pid(D0, 1))).ok, 'rule off: the holder can still trade the protected pick on');
  T.execute(trav, deal(OTHER, THIRD, pid(D0, 1)), { source: 'test' });
  ok(T.pickById(trav, pid(D0, 1)).ownerId === THIRD && T.pickById(trav, pid(D0, 1)).protection.n === 5, 'the terms travel with it and survive the rule change');
  ok(T.obligations(trav).length === 1 && T.obligations(trav)[0].holder === THIRD, 'the obligation follows the new holder');
  // back to the original team: cleared
  var back = clone(s);
  T.execute(back, deal(OTHER, USER, pid(D0, 1)), { source: 'test' });
  ok(T.pickById(back, pid(D0, 1)).protection === null && T.obligations(back).length === 0 && T.pickIssue(back, T.pickById(back, pid(D0 + 1, 1)), USER, T.context(back)) !== 'encumbered', 'the original team getting it back clears the terms and the encumbrance');
  protectedSave = s;
})();

/* --- D valuation ------------------------------------------------------------------------------------ */
console.log('D) valuation');
(function () {
  var s = clone(base), C = T.context(s), k = T.pickById(s, pid(D0, 1)), tp = { wn: 0.5 };
  var v0 = T.pickValue(s, k, tp, C, null), vRoll = T.pickValue(s, k, tp, C, { kind: 'top', n: 10, carry: 2, final: 'unprotected' });
  var vEnd = T.pickValue(s, k, tp, C, { kind: 'top', n: 10 }), v1 = T.pickValue(s, k, tp, C, { kind: 'top', n: 1 }), vL = T.pickValue(s, k, tp, C, { kind: 'lottery' });
  ok(v0 > vRoll && vRoll > vEnd && vEnd > 0, 'unprotected > rolls over then unprotected > ends (' + [v0, vRoll, vEnd].map(function (x) { return x.toFixed(4); }).join(' > ') + ')');
  ok(v1 > vEnd && v1 <= v0, 'top-1 costs less than top-10');
  ok(vL < v0, 'lottery protection lowers the value');
})();

/* --- E Stepien -------------------------------------------------------------------------------------- */
console.log('E) Stepien');
(function () {
  var s = clone(base);
  T.execute(s, deal(USER, OTHER, pid(D0, 1), { kind: 'top', n: 5, carry: 1 }), { source: 'test' });
  // D0 may convey (then D0+1 stays home) or roll to D0+1 (D0 kept): trading D0+2 leaves D0+1/D0+2 empty if it rolls
  var v = T.validate(s, deal(USER, OTHER, pid(D0 + 2, 1)));
  ok(codes(v).indexOf('stepien') !== -1, 'a rollover that could leave two straight drafts without a first is blocked');
  var s2 = clone(base);
  T.execute(s2, deal(USER, OTHER, pid(D0, 1), { kind: 'top', n: 5 }), { source: 'test' });
  ok(T.validate(s2, deal(USER, OTHER, pid(D0 + 2, 1))).ok, 'without a rollover the same trade is fine (D0+1 is always kept)');
  ok(codes(T.validate(s2, deal(USER, OTHER, pid(D0 + 1, 1)))).indexOf('stepien') !== -1, 'trading D0+1 after a protected D0 that may convey: blocked');
  var off = clone(s); off.league.rules.stepienRule = 'off';
  ok(codes(T.validate(off, deal(USER, OTHER, pid(D0 + 2, 1)))).indexOf('stepien') === -1, 'Stepien Rule off: allowed');
})();

/* --- F resolution ----------------------------------------------------------------------------------- */
console.log('F) resolution');
function rowsFor(s, Dy, slot, lottery, team) {
  var id = T.pickId(Dy, 1, team || USER);
  return [{ pickId: id, round: 1, pick: slot, overall: slot, lottery: !!lottery }];
}
(function () {
  function setup(spec) { var s = clone(base); T.execute(s, deal(USER, OTHER, pid(D0, 1), spec), { source: 'test' }); return s; }
  var a = setup({ kind: 'top', n: 5, carry: 1, final: 'unprotected' });
  var ev = T.resolveProtections(a, D0, rowsFor(a, D0, 9));
  var k = T.pickById(a, pid(D0, 1));
  ok(ev.length === 1 && ev[0].type === 'conveyed' && k.ownerId === OTHER && k.resolution.result === 'conveyed' && k.protection === null, 'outside the range (No. 9): conveys to the holder');
  ok(T.obligations(a).length === 0 && T.pickIssue(a, T.pickById(a, pid(D0 + 1, 1)), USER, T.context(a)) !== 'encumbered', 'conveyed: the later picks are free again');
  ok(T.protectionLabel(k) === 'Top-5 protected · conveyed', 'label keeps the outcome: ' + T.protectionLabel(k));
  var b = setup({ kind: 'top', n: 5, carry: 1, final: 'unprotected' });
  ev = T.resolveProtections(b, D0, rowsFor(b, D0, 3));
  k = T.pickById(b, pid(D0, 1));
  var nk = T.pickById(b, pid(D0 + 1, 1));
  ok(ev[0].type === 'kept' && k.ownerId === USER && nk.ownerId === OTHER && nk.protection && nk.protection.n === 5 && nk.protection.carry === 0 && nk.protection.final === 'unprotected', 'inside (No. 3): returns; next year’s pick goes over, top-5, then unprotected');
  ok(k.history.slice(-1)[0].reason === 'protected' && nk.history.slice(-1)[0].reason === 'protection-rollover', 'ownership history records both moves');
  ok(T.pickIssue(b, T.pickById(b, pid(D0 + 2, 1)), USER, T.context(b)) === 'encumbered', 'D0+2 still claimed (the final unprotected conveyance)');
  // second year: protected again -> D0+2 unprotected
  ev = T.resolveProtections(b, D0 + 1, rowsFor(b, D0 + 1, 2));
  var n2 = T.pickById(b, pid(D0 + 2, 1));
  ok(ev[0].type === 'kept' && ev[0].nextTerms === 'unprotected' && n2.ownerId === OTHER && n2.protection === null && T.pickById(b, pid(D0 + 1, 1)).ownerId === USER, 'protected again: D0+2 conveys unprotected');
  ok(T.obligations(b).length === 0, 'no obligation left');
  var c = setup({ kind: 'top', n: 5 });
  ev = T.resolveProtections(c, D0, rowsFor(c, D0, 1));
  ok(ev[0].nextTerms === 'ended' && T.pickById(c, pid(D0, 1)).ownerId === USER && T.pickById(c, pid(D0 + 1, 1)).ownerId === USER, 'no rollover: protected -> the obligation ends');
  var d = setup({ kind: 'top', n: 5, carry: 2 });
  T.resolveProtections(d, D0, rowsFor(d, D0, 4));
  T.resolveProtections(d, D0 + 1, rowsFor(d, D0 + 1, 5));
  var n3 = T.pickById(d, pid(D0 + 2, 1));
  ok(n3.ownerId === OTHER && n3.protection.carry === 0 && n3.protection.final === 'void', 'chained rollovers carry the terms (carry 2 -> 1 -> 0)');
  ev = T.resolveProtections(d, D0 + 2, rowsFor(d, D0 + 2, 6));
  ok(ev[0].type === 'conveyed' && n3.ownerId === OTHER, 'the last rollover conveys outside the range');
  var e = setup({ kind: 'lottery' });
  ev = T.resolveProtections(e, D0, rowsFor(e, D0, 12, true));
  ok(ev[0].type === 'kept', 'lottery protected: a lottery pick (No. 12) stays home');
  var e2 = setup({ kind: 'lottery' });
  ev = T.resolveProtections(e2, D0, rowsFor(e2, D0, 15, false));
  ok(ev[0].type === 'conveyed', 'lottery protected: a non-lottery pick conveys');
  ok(T.resolveProtections(e2, D0, rowsFor(e2, D0, 15, false)).length === 0, 'resolves once only');
  var f = setup({ kind: 'top', n: 5, carry: 1 });
  T.pickById(f, pid(D0 + 1, 1)).status = 'lapsed';
  ev = T.resolveProtections(f, D0, rowsFor(f, D0, 2));
  ok(ev[0].nextTerms === 'unavailable' && T.pickById(f, pid(D0, 1)).ownerId === USER, 'no later pick to claim: the obligation ends (never fabricated)');
})();

/* --- G played seasons ------------------------------------------------------------------------------- */
console.log('G) played seasons');
(function () {
  // lottery on: the user tanks, top-10 protected -> kept, rolls to next year
  var s = clone(base);
  T.execute(s, deal(USER, OTHER, pid(D0, 1), { kind: 'top', n: 10, carry: 1, final: 'void' }), { source: 'test' });
  var r = D.changeRules(s, rules(Object.assign({}, s.league.rules, { draftEnabled: 'off' })));
  ok(!r.ok && r.errors.draftEnabled, 'turning the draft off is blocked while the protected pick is owed');
  playSeason(s, 11, [USER]);
  G.advanceTo(s, SN.addDays(DR.draftDate(D0), -1));
  var y = DR.yearRec(s, D0);
  ok(!!y.lottery && y.protectionsSettled === y.lottery.date, 'settled right after the lottery (' + y.protectionsSettled + ')');
  var k = T.pickById(s, pid(D0, 1));
  ok(k.resolution && k.resolution.result === 'kept' && k.ownerId === USER, 'the tanking team keeps its top-10 protected pick (No. ' + (k.resolution && k.resolution.overall) + ')');
  var news = (s.news && s.news.items || []).filter(function (n) { return /^story:draft-protection:/.test(n.eventKey || ''); });
  ok(news.length === 1 && /keep their top-10 protected first-round pick/.test(news[0].headline) && /rolls to/.test(news[0].body), 'news: ' + (news[0] && news[0].headline));
  ok(DR.order(s).rows.filter(function (x) { return x.pickId === pid(D0, 1); })[0].ownerId === USER, 'the official order shows the original team making the pick');
  // the holder may legally trade the rolled-over pick on (a CPU team): the rollover itself goes to the holder
  var nx = T.pickById(s, pid(D0 + 1, 1)), roll = (nx.history || []).filter(function (h) { return h.reason === 'protection-rollover'; })[0];
  var later = (nx.history || []).slice((nx.history || []).indexOf(roll) + 1);
  ok(roll && roll.to === OTHER && nx.protection.n === 10 && (nx.ownerId === OTHER || (later.length && later.every(function (h) { return h.tradeId; }) && later[later.length - 1].to === nx.ownerId)),
    'next year’s pick now belongs to the holder, still top-10 protected' + (nx.ownerId !== OTHER ? ' (the holder has since traded it on)' : ''));
  G.advanceTo(s, SN.addDays(DR.draftDate(D0), 2));
  var sel = (DR.yearRec(s, D0).selections || []).filter(function (x) { return x.pickId === pid(D0, 1); })[0];
  ok(sel && sel.teamId === USER, 'draft night: the original team used the pick');
  ok(D.validateDynasty(clone(s)).valid, 'save valid after the draft');

  // lottery off: a playoff team's top-5 protected pick conveys
  var o = make({ lotteryEnabled: 'off' }, 'pp-off-' + SEED);
  var D1 = T.context(o).nextDraft, oth = o.teams.filter(function (t) { return t.id !== o.userTeamId; })[0].id;
  T.execute(o, deal(o.userTeamId, oth, T.pickId(D1, 1, o.userTeamId), { kind: 'top', n: 5 }), { source: 'test' });
  playSeason(o, 5, o.teams.filter(function (t) { return t.id !== o.userTeamId; }).slice(0, 6).map(function (t) { return t.id; }));
  G.advanceTo(o, SN.addDays(DR.draftDate(D1), 2));
  var ko = T.pickById(o, T.pickId(D1, 1, o.userTeamId)), yo = DR.yearRec(o, D1);
  ok(!!yo.protectionsSettled && ko.resolution && ko.resolution.result === 'conveyed', 'no lottery: settled once the order was set; conveyed at No. ' + (ko.resolution && ko.resolution.slot));
  var no = (o.news && o.news.items || []).filter(function (n) { return /^story:draft-protection:/.test(n.eventKey || ''); })[0];
  ok(no && /top-5 protected first-round pick will convey to/.test(no.headline), 'news: ' + (no && no.headline));
  var so = (yo.selections || []).filter(function (x) { return x.pickId === ko.id; })[0];
  ok(so && so.teamId === ko.ownerId && so.teamId !== o.userTeamId, 'draft night: used by its owner (the holder' + (ko.ownerId === oth ? ')' : ', who traded the conveyed pick on)'));
})();

/* --- H save ----------------------------------------------------------------------------------------- */
console.log('H) save');
(function () {
  var s = protectedSave;
  ok(D.validateDynasty(clone(s)).valid, 'a save with a protected pick validates');
  var rt = JSON.parse(JSON.stringify(s));
  ok(rt.draftPicks.picks[pid(D0, 1)].protection.n === 5, 'JSON round trip keeps the terms');
  var x = clone(base);
  var res = T.submit(x, deal(USER, OTHER, pid(D0 + 3, 1), { kind: 'top', n: 3 }), {});
  ok(res && res.ok !== false, 'a proposal with protection terms can be submitted (' + (res.accepted ? 'accepted' : 'declined') + ')');
  if (res.counter) ok(res.counter.give.some(function (g) { return g.protection && g.protection.n === 3; }), 'the CPU counteroffer keeps the terms');
})();

console.log('\n' + (checks - fails) + '/' + checks + ' checks passed');
process.exit(fails ? 1 : 0);
