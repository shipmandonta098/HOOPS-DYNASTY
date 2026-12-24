#!/usr/bin/env node
/* Dev tool: contract types (scripts/contracts.js, scripts/free-agency.js,
   data/contract-rules.js): salary guarantees, 10-day and hardship 10-day deals.
     · guarantees: full / partial / none stored per season with their
       guarantee date, separate from options; the cap hit is the full salary;
       the financial summary splits guaranteed / non-guaranteed / option money
     · guarantee dates vest (logged, a notice a week before); a season signed
       after its date is guaranteed at signing; vested money stays guaranteed
     · releasing: dead money = the larger of the guaranteed money and what he
       had earned, for each structure, before and during the season
     · agent: lines for each guarantee, stars want security, fringe players
       are flexible, not decided by age or overall alone; 10-day willingness
     · 10-day: the Jan 5 window, 10 days or 3 games (whichever is longer), the
       prorated minimum, roster spot (or a release), never into the
       postseason, at most 2 per team and season, expiry by the calendar and
       completed games, pay and cap, notices, no Bird rights, conversion to a
       standard contract
     · hardship: unavailable without injury records; with real injury records (scripts/injuries.js shape):
       qualification and rejection, the temporary roster spot, before Jan 5,
       cut short at the finale, recovery ends the approval
     · CPU teams over a season: 10-day use inside the rules, guarantee mix
       for fringe players only, CPU hardship only with an approval
     · save / load and the 33 -> 34 migration
     node tools/validate-contract-types.js [seed=7] */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var K = require('../scripts/contracts.js');
var FA = require('../scripts/free-agency.js');
var Rules = require('../data/contract-rules.js');
var S = require('../scripts/season.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(s); if (!v.valid) console.log('       ', JSON.stringify(v.errors).slice(0, 300)); return v.valid; }
function to(s, iso) { while (S.compareDates(s.calendar.currentDate, iso) < 0) G.advanceDay(s); return s; }
function mine(s) { return s.players.filter(function (q) { return q.teamId === s.userTeamId; }); }
function freeOne(s) { return s.freeAgents.filter(function (q) { return !q.fa.waivers && !q.fa.sheet; }).sort(function (a, b) { return b.overall - a.overall; })[0]; }
// the best free agent who'd take a 10-day deal (league generation isn't seeded, so pick, don't assume)
function willing(s, kind) { return s.freeAgents.filter(function (q) { return !q.fa.waivers && !q.fa.sheet && FA.shortReaction(s, s.userTeamId, q, kind || '10-day').willing; }).sort(function (a, b) { return b.overall - a.overall; })[0]; }
function worst(s) { return mine(s).slice().sort(function (a, b) { return a.overall - b.overall; })[0]; }
function txOf(s, pid, type) { return s.transactions.items.filter(function (t) { return t.playerIds.indexOf(pid) !== -1 && (!type || t.type === type); }); }
function notices(s) { return (s.news.items || []).filter(function (n) { return n.eventKey.indexOf('contract-notice:') === 0; }).map(function (n) { return n.headline; }); }
function deadOf(c) { return (c.dead || []).reduce(function (a, d) { return a + d.amount; }, 0); }
// signs a free agent directly (terms bypass the player's decision: contract math only)
function signDirect(s, guarantee, years, opts) {
  var p = freeOne(s), u = s.userTeamId;
  if (mine(s).length >= s.league.rules.rosterSize) FA.release(s, u, worst(s).id);
  var c = FA.sign(s, u, p.id, (opts && opts.salary) || 5000000, years || 2, Object.assign({ guarantee: guarantee }, opts || {}));
  return { p: p, c: c };
}

// A reproducible league: the dynasty id (and so every seeded stream) comes from Math.random and the clock
var SEED = Number(process.argv[2]) || 7, rnd = Math.random, now = Date.now;
Date.now = function () { return 1767225600000 + SEED; };
var cryptoDesc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });   // makeId falls back to Math.random + the clock
Math.random = (function (a) { return function () { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })(SEED);
var base = D.createDynasty({ leagueName: 'Contract Types League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
Math.random = rnd; Date.now = now;
if (cryptoDesc) Object.defineProperty(globalThis, 'crypto', cryptoDesc);
var Y = base.calendar.seasonYear, u = base.userTeamId;
console.log('Dynasty ' + Y + ' (seed ' + SEED + ') · ' + base.calendar.currentDate + ' (' + base.calendar.phase + ')');

/* --- guarantees: structure and the financial summary -------------------------------------- */
console.log('Guarantees at signing');
var s = clone(base), p0 = freeOne(s);
var full = FA.salaries(s, p0, 5e6, 3, null, { kind: 'full' });
var part = FA.salaries(s, p0, 5e6, 3, null, { kind: 'partial', pct: 0.5 });
var none = FA.salaries(s, p0, 5e6, 3, null, { kind: 'none' });
var po = FA.salaries(s, p0, 5e6, 3, 'player', { kind: 'partial', pct: 0.4 });
ok(full.secured === full.total && full.unsecured === 0 && full.guaranteeDeadline === null, 'fully guaranteed: all ' + full.total + ' guaranteed, no deadline');
ok(part.secured === Math.round(part.salaries[0] * 0.5) + Math.round(part.salaries[1] * 0.5) + Math.round(part.salaries[2] * 0.5) && part.unsecured === part.total - part.secured,
  'partially guaranteed 50%: guaranteed ' + part.secured + ', non-guaranteed ' + part.unsecured);
ok(none.secured === 0 && none.unsecured === none.total && none.guaranteeDeadline === Rules.guaranteeDate(Y), 'non-guaranteed: nothing guaranteed until ' + none.guaranteeDeadline);
ok(po.conditional === po.salaries[2] && po.secured + po.unsecured + po.conditional === po.total && po.years[2].option === 'player' && po.years[2].guarantee === 'partial',
  'a player option and a partial guarantee are separate provisions (option money is conditional)');
ok(full.capHit === full.salaries[0] && none.capHit === none.salaries[0], 'current-season cap hit is the full salary whatever the guarantee');
ok(none.years.every(function (y, i) { return y.guaranteeDate === Rules.guaranteeDate(Y + i); }), 'every season has its own guarantee date (Jan 10 of its second year)');

var sg = signDirect(s, { kind: 'none' }, 2);
var y0 = sg.c.years[0], y1 = sg.c.years[1];
ok(y0.guarantee === 'none' && y1.guarantee === 'none' && y0.guaranteeDate === Rules.guaranteeDate(Y) && y1.guaranteeDate === Rules.guaranteeDate(Y + 1), 'a non-guaranteed deal is stored per season with its dates');
ok(y0.capHit === y0.salary && K.teamPayroll(s, u) >= y0.salary, 'a non-guaranteed salary still counts in full on the cap');
ok(valid(s), 'save valid with guarantee structures');

/* --- releasing each structure before the season ----------------------------------------- */
console.log('Releasing before the season (nothing earned yet)');
[['full', { kind: 'full' }], ['partial 40%', { kind: 'partial', pct: 0.4 }], ['none', { kind: 'none' }]].forEach(function (k) {
  var s2 = clone(base), x = signDirect(s2, k[1], 2), pay = K.teamPayroll(s2, u);
  var want = x.c.years.reduce(function (a, y) { return a + K.guaranteedFor(y); }, 0);
  FA.release(s2, u, x.p.id);
  var c = K.contractsOf(s2, x.p.id).slice(-1)[0];
  ok(deadOf(c) === want, k[0] + ': dead money ' + deadOf(c) + ' = guaranteed ' + want + (k[0] === 'none' ? ' (owes nothing unearned)' : ''));
  ok(K.teamPayroll(s2, u) === pay - x.c.years[0].salary + c.dead.filter(function (d) { return d.seasonYear === Y; }).reduce(function (a, d) { return a + d.amount; }, 0), k[0] + ': payroll drops by the cap hit less this season’s dead money');
});

/* --- the season: vesting, mid-season release, notices -------------------------------------- */
console.log('Into the season (to Jan 4; ~25 s)');
var sv = clone(base);
var ngKeep = signDirect(sv, { kind: 'none' }, 2), ngCut = signDirect(sv, { kind: 'none' }, 2), pgCut = signDirect(sv, { kind: 'partial', pct: 0.3 }, 2);
to(sv, Rules.guaranteeDate(Y).replace(/-10$/, '-03'));
var notes = notices(sv);
ok(notes.some(function (h) { return /becomes fully guaranteed/.test(h); }), 'a notice a week before the guarantee date: “' + (notes.filter(function (h) { return /guaranteed/.test(h); })[0] || '').slice(0, 90) + '…”');
var b = K.seasonBounds(sv, Y), date = sv.calendar.currentDate;
var frac = (S.daysBetween(b.opening, date) + 1) / b.days;
var cNg = K.activeContract(sv, ngCut.p.id), sal = cNg.years[0].salary, paidBefore = cNg.years[0].paid;
FA.release(sv, u, ngCut.p.id);
var earned = Math.round(sal * frac), dNg = K.contractsOf(sv, ngCut.p.id).slice(-1)[0];
ok(Math.abs(deadOf(dNg) - earned) <= 1 && deadOf(dNg) >= paidBefore, 'non-guaranteed, released on ' + date + ': owes what he earned (' + deadOf(dNg) + ' ≈ ' + Math.round(frac * 100) + '% of ' + sal + ', paid so far ' + paidBefore + ')');
var cPg = K.activeContract(sv, pgCut.p.id), g30 = cPg.years.reduce(function (a, y) { return a + K.guaranteedFor(y); }, 0);
var earnedPg = K.earnedTo(sv, cPg, cPg.years[0], date);
FA.release(sv, u, pgCut.p.id);
var dPg = K.contractsOf(sv, pgCut.p.id).slice(-1)[0];
ok(deadOf(dPg) === Math.max(K.guaranteedFor(cPg.years[0]), earnedPg) + K.guaranteedFor(cPg.years[1]), 'partially guaranteed, released mid-season: max(guaranteed, earned) this season + next season’s guarantee (' + deadOf(dPg) + ', was ' + g30 + ' guaranteed)');
to(sv, Rules.guaranteeDate(Y));
var kept = K.activeContract(sv, ngKeep.p.id);
ok(kept.years[0].guarantee === 'full' && kept.years[1].guarantee === 'none', 'the guarantee date vests this season in full; next season keeps its own date');
ok(txOf(sv, ngKeep.p.id, 'guarantee-activated').length === 1, 'vesting is logged once (Guarantee Activated)');
G.advanceDay(sv); G.advanceDay(sv);
ok(txOf(sv, ngKeep.p.id, 'guarantee-activated').length === 1 && kept.years[0].guarantee === 'full', 'vested money stays guaranteed (no repeat)');
var paidK = kept.years[0].paid;
FA.release(sv, u, ngKeep.p.id);
var dK = K.contractsOf(sv, ngKeep.p.id).slice(-1)[0];
ok(dK.dead.filter(function (d) { return d.seasonYear === Y; })[0].amount === kept.years[0].salary && dK.dead.filter(function (d) { return d.seasonYear === Y + 1; }).length === 0,
  'after vesting a release owes this whole season (' + kept.years[0].salary + ', paid ' + paidK + ') and nothing for the non-guaranteed next season');
var late = signDirect(sv, { kind: 'none' }, 2, { salary: 3000000 });
ok(late.c.years[0].guarantee === 'full' && late.c.years[1].guarantee === 'none', 'signed after this season’s guarantee date: this season guaranteed at signing, next season non-guaranteed');
// a mid-season signing gets no back pay: the season's money is spread over the paydays left
var lateY = late.c.years[0], lateSal = lateY.salary, signedOn = sv.calendar.currentDate;
var left = K.paydays(Y).filter(function (d) { return S.compareDates(d, signedOn) >= 0; }).length;
ok((lateY.paid || 0) === 0, 'signed mid-season (' + signedOn + '): no back pay for earlier paychecks');
var bL = K.seasonBounds(sv, Y), e1 = K.earnedTo(sv, late.c, lateY, signedOn);
ok(e1 === Math.round(lateSal / (S.daysBetween(signedOn, bL.finale) + 1)), 'earned counts from the signing date (' + e1 + ' on day one)');
var nextPay = K.paydays(Y).filter(function (d) { return S.compareDates(d, signedOn) >= 0; })[0];
to(sv, nextPay);
ok(lateY.paid === Math.round(lateSal / left), 'first paycheck = salary / the ' + left + ' paydays left (' + lateY.paid + ')');
ok(valid(sv), 'save valid mid-season');

/* --- agent responses -------------------------------------------------------------------- */
console.log('Agent responses');
var sa = clone(base), fa = freeOne(sa), dmA = FA.demand(sa, fa);
ok(FA.agentGuaranteeLine(sa, fa, FA.guaranteeReaction(sa, fa, { kind: 'full' }, dmA, 2)) === 'My client appreciates the financial security provided by this offer.', 'fully guaranteed: “My client appreciates the financial security…”');
// candidates: every rostered player weighed as if he were a free agent
var cands = sa.players.map(function (q) { var dm = FA.demand(sa, q); return { p: q, dm: dm, lev: FA.leverage(sa, q, dm) }; });
var stars = cands.filter(function (x) { return x.lev >= 0.55; }), fringe = cands.filter(function (x) { return x.lev < 0.15; });
function prem(list, g) { return list.reduce(function (a, x) { return a + FA.guaranteeReaction(sa, x.p, g, x.dm, 2).premium; }, 0) / Math.max(1, list.length); }
ok(stars.length > 5 && fringe.length > 5 && prem(stars, { kind: 'none' }) > 2.5 * prem(fringe, { kind: 'none' }), 'non-guaranteed costs stars far more (avg premium ' + (prem(stars, { kind: 'none' }) * 100).toFixed(1) + '%) than fringe players (' + (prem(fringe, { kind: 'none' }) * 100).toFixed(1) + '%)');
ok(prem(stars, { kind: 'partial', pct: 0.75 }) < prem(stars, { kind: 'partial', pct: 0.25 }), 'a bigger partial guarantee costs less');
var refusals = stars.filter(function (x) { return FA.guaranteeReaction(sa, x.p, { kind: 'none' }, x.dm, 2).refuse; }).length;
ok(refusals > 0 && refusals < stars.length, 'some stars refuse a non-guaranteed deal outright, not all (' + refusals + ' of ' + stars.length + ')');
function acceptAt(x, g) { return FA.evaluate(sa, u, x.p, x.dm.salary, x.dm.years, x.dm, null, null, null, g).accepted; }
var fringeNg = fringe.filter(function (x) { return acceptAt(x, { kind: 'none' }); }).length, starNg = stars.filter(function (x) { return acceptAt(x, { kind: 'none' }); }).length;
ok(fringeNg / fringe.length > starNg / stars.length, 'at the asking salary fringe players take non-guaranteed deals more often (' + fringeNg + '/' + fringe.length + ') than stars (' + starNg + '/' + stars.length + ')');
var ages = {}; cands.forEach(function (x) { var k = x.p.age >= 30 ? 'old' : 'young'; ages[k] = ages[k] || { y: 0, n: 0 }; if (FA.evaluate(sa, u, x.p, Math.round(x.dm.salary * 1.05), x.dm.years, x.dm, null, null, null, { kind: 'partial', pct: 0.5 }).accepted) ages[k].y++; else ages[k].n++; });
ok(ages.old && ages.young && ages.old.y && ages.old.n && ages.young.y && ages.young.n, 'not decided by age: both answers in each age group (' + JSON.stringify(ages) + ')');
var rej = stars.map(function (x) { return FA.evaluate(sa, u, x.p, x.dm.salary, x.dm.years, x.dm, null, null, null, { kind: 'none' }); }).filter(function (e) { return !e.accepted && e.reason === 'guarantee'; })[0];
ok(!!rej && /guarantee|financial security/.test(rej.message), 'a rejection over the guarantee says so: “' + (rej ? rej.message : '') + '”');
var pRx = stars.map(function (x) { return FA.guaranteeReaction(sa, x.p, { kind: 'partial', pct: 0.5 }, x.dm, 2); }).filter(function (g) { return !g.refuse && g.level !== 'tolerates'; })[0];
ok(pRx && FA.agentGuaranteeLine(sa, fa, pRx) === 'We’re comfortable with the salary, but we’d like a larger portion of the contract guaranteed.', 'partially guaranteed: “…a larger portion of the contract guaranteed.”');
var nRx = stars.map(function (x) { return FA.guaranteeReaction(sa, x.p, { kind: 'none' }, x.dm, 2); }).filter(function (g) { return !g.refuse && g.level !== 'tolerates'; })[0];
ok(nRx && FA.agentGuaranteeLine(sa, fa, nRx) === 'My client is looking for greater financial security. We’d need to reconsider the guarantee provisions.', 'non-guaranteed: “…greater financial security…”');
ok(stars.every(function (x) { return FA.guaranteeReaction(sa, x.p, { kind: 'none' }, x.dm, 2).premium === FA.guaranteeReaction(sa, x.p, { kind: 'none' }, x.dm, 2).premium; }), 'reactions are seeded (the same offer, the same answer)');

/* --- 10-day deals ----------------------------------------------------------------------- */
console.log('10-day deals (to Jan 4; ~25 s)');
var st = to(clone(base), S.isoDate(Y + 1, 1, 4));
var snap = clone(st);
var tp = willing(st);
var early = FA.shortCheck(st, u, tp.id, '10-day');
ok(!early.ok && early.reason === 'too-early' && early.opens === Rules.tenDayOpens(Y), 'not before January 5 (' + early.opens + ')');
G.advanceDay(st);
var full10 = FA.shortCheck(st, u, tp.id, '10-day');
ok(!full10.ok && full10.reason === 'roster-full', 'needs an open roster spot');
var rel = worst(st), chk = FA.shortCheck(st, u, tp.id, '10-day', { releaseId: rel.id });
var minFor = Rules.minimumFor(tp.experience || 0, st.finances.config.salaryCap, st.league.rules);
ok(chk.ok && chk.total === Math.round(minFor * chk.term.days / chk.term.seasonDays), 'compensation is the prorated minimum: ' + minFor + ' × ' + chk.term.days + ' / ' + chk.term.seasonDays + ' days = ' + chk.total);
// 10 days or 3 games, whichever is longer, for every date of the window
var bt = K.seasonBounds(st, Y), bad = 0, longer = 0, gs = require('../scripts/schedule.js').teamGames(st, Y, u).filter(function (g) { return g.phase === 'regular'; });
for (var dt = S.isoDate(Y + 1, 1, 5); S.compareDates(dt, bt.finale) <= 0; dt = S.addDays(dt, 1)) {
  var tm = FA.termFor(st, u, '10-day', dt);
  var left = gs.filter(function (g) { return S.compareDates(g.date, dt) >= 0; }).sort(function (a, b2) { return S.compareDates(a.date, b2.date); });
  var want = left[2] ? (S.compareDates(left[2].date, S.addDays(dt, 9)) > 0 ? left[2].date : S.addDays(dt, 9)) : null;
  if (!want || S.compareDates(want, bt.finale) > 0) { if (!tm.intoPostseason) bad++; continue; }
  if (tm.end !== want || tm.intoPostseason) bad++;
  if (S.compareDates(want, S.addDays(dt, 9)) > 0) longer++;
}
ok(bad === 0, 'term = 10 days or 3 team games, whichever is longer, every day of the window (' + longer + ' days where the games ran longer)');
var lastOk = FA.termFor(st, u, '10-day', S.addDays(bt.finale, -3)), lastH = FA.termFor(st, u, 'hardship', S.addDays(bt.finale, -3));
ok(lastOk.intoPostseason && !lastH.intoPostseason && lastH.shortened && lastH.end === bt.finale, 'near the end: a standard 10-day would run into the postseason (refused); a hardship deal is cut short at the finale');
var off = FA.shortOffer(st, u, tp.id, { kind: '10-day', releaseId: rel.id });
ok(off.accepted && /short-term opportunity/.test(off.message), 'signed: “' + off.message.slice(0, 80) + '…”');
var tc = off.contract;
ok(tc.type === '10-day' && tc.term.number === 1 && tc.years.length === 1 && !tc.years[0].option && tc.years[0].capHit === chk.total && mine(st).length === st.league.rules.rosterSize,
  'one season, no options, cap charge = compensation, the released player made room');
ok(txOf(st, tp.id, 'signed-10-day').length === 1 && !!st.players.filter(function (q) { return q.id === tp.id; })[0], 'on the roster, logged as a 10-Day Contract');
var dd = 0;
while (K.activeContract(st, tp.id) && dd < 30) { G.advanceDay(st); dd++; }
var ec = K.contractsOf(st, tp.id).filter(function (c) { return c.id === tc.id; })[0];
var played = require('../scripts/schedule.js').teamGames(st, Y, u).filter(function (g) { return g.phase === 'regular' && g.status === 'final' && S.compareDates(g.date, tc.term.start) >= 0 && S.compareDates(g.date, tc.term.end) <= 0; }).length;
ok(ec.status === 'expired' && ec.term.ended === S.addDays(tc.term.end, 1) && played >= 3, 'expired the day after its term (' + ec.term.ended + ') with ' + played + ' team games played');
var withIt = K.teamPayroll(st, u); ec.status = 'terminated'; var without = K.teamPayroll(st, u); ec.status = 'expired';
ok(ec.years[0].paid === ec.years[0].salary && withIt - without === ec.years[0].capHit, 'paid in full, and the expired deal still counts on this season’s payroll');
ok(!!st.freeAgents.filter(function (q) { return q.id === tp.id; })[0] && txOf(st, tp.id, '10-day-expired').length === 1, 'back in the pool; expiry logged; stats and history kept (' + txOf(st, tp.id).length + ' transactions)');
var nt = notices(st);
ok(nt.some(function (h) { return /10-day contract ends/.test(h); }) && nt.some(function (h) { return /eligible for a second 10-day/.test(h); }), 'notices: ending soon, eligible for a second 10-day');
var bird = FA.canSign(st, u, tp.id, Rules.maximumFor(0, st.finances.config.salaryCap, st.league.rules), 1, { ignoreRoster: true });
ok(!bird.ok || bird.exception !== 'bird-rights', 'a 10-day deal gives no Bird rights');
// second, then the limit
if (mine(st).length >= st.league.rules.rosterSize) FA.release(st, u, worst(st).id);
var two = FA.shortOffer(st, u, tp.id, { kind: '10-day' });
ok(two.accepted && two.contract.term.number === 2, 'a second 10-day deal with the same team');
var cpuMoves = FA.cpuMoves;                                // CPU teams could sign him the day he's free: hold them off for this check
FA.cpuMoves = function () { return { signed: [], buyouts: [], sheets: [] }; };
dd = 0; while (K.activeContract(st, tp.id) && dd < 30) { G.advanceDay(st); dd++; }
FA.cpuMoves = cpuMoves;
var third = FA.shortCheck(st, u, tp.id, '10-day');
ok(!third.ok && third.reason === 'ten-day-limit', 'a third is refused: after 2 it’s a standard contract or free agency');
ok(notices(st).some(function (h) { return /maximum of 2 10-day/.test(h); }), 'notice: the maximum is reached');
var std = FA.canSign(st, u, tp.id, FA.demand(st, tp).minimum, 1, { ignoreRoster: true });
ok(std.ok, 'a standard contract is still possible');
// conversion before expiry
var cv = clone(snap); G.advanceDay(cv);
var cp = willing(cv); FA.release(cv, u, worst(cv).id);
var c10 = FA.shortOffer(cv, u, cp.id, { kind: '10-day' }).contract;
G.advanceDay(cv); G.advanceDay(cv); G.advanceDay(cv);
var dmc = FA.demand(cv, cp), conv = null;
for (var tries = 0; tries < 6 && !(conv && conv.accepted); tries++) conv = FA.convertOffer(cv, u, cp.id, { salary: Math.round(dmc.salary * (1 + tries * 0.1) / 1e4) * 1e4, years: 2, guarantee: { kind: 'none' } });
if (!conv.accepted) conv = FA.convertOffer(cv, u, cp.id, { salary: dmc.maximum, years: 2, guarantee: { kind: 'full' } });
var old = K.contractsOf(cv, cp.id).filter(function (c) { return c.id === c10.id; })[0], nw = K.activeContract(cv, cp.id);
ok(conv.accepted && old.status === 'expired' && old.term.endReason === 'converted' && old.years[0].salary === old.years[0].capHit && old.years[0].salary < c10.term.days * 1e9,
  'converted before expiry: the 10-day deal ends counting what he earned (' + old.years[0].salary + ')');
ok(nw && !nw.term && nw.years[0].seasonYear === Y && txOf(cv, cp.id, 'converted-10-day').length === 1, 'the standard contract starts this season, logged as a conversion');
ok(valid(cv) && valid(st), 'saves valid after 10-day deals');

/* --- hardship ----------------------------------------------------------------------------- */
console.log('Hardship exceptions');
var off = clone(snap); off.injuries = { tracked: false };
var hs0 = FA.hardshipStatus(off, u);
ok(!hs0.available && hs0.reason === 'no-injury-data' && FA.shortCheck(off, u, freeOne(off).id, 'hardship').reason === 'no-injury-data' && FA.requestHardship(off, u).approved === false,
  'without injury records hardship is unavailable');
var hsv = clone(snap);
var date0 = hsv.calendar.currentDate, ret = S.addDays(date0, 20);
var team = mine(hsv).sort(function (a, b2) { return b2.overall - a.overall; });
team.forEach(function (p) { delete p.injury; });                        // start from a healthy roster
var finals = FA.seasonGames(hsv, u).filter(function (g) { return g.status === 'final' && S.compareDates(g.date, date0) <= 0; });
// a real injury record (scripts/injuries.js shape) dated so he has missed `games` team games
function hurt(p, code, games, back) {
  var date = games > 0 ? S.addDays(finals[finals.length - games].date, -1) : date0;
  p.injury = { id: 'inj-test-' + p.id, code: code, side: null, source: 'game', date: date, returnDate: back, days: S.daysBetween(date, back), seasonEnding: false };
}
hurt(team[0], 'ankle-sprain', 4, ret); hurt(team[1], 'illness', 3, ret); hurt(team[2], 'knee-sprain', 5, ret);
hurt(team[3], 'finger-sprain', 6, S.addDays(date0, 2));                  // a day-to-day knock
hurt(team[5], 'calf-strain', 2, ret); hurt(team[6], 'hamstring-strain', 5, S.addDays(date0, 6));   // too few games / a short absence
// team[4]: resting (no injury record) doesn't count
var h1 = FA.hardshipStatus(hsv, u);
ok(finals.length >= 6 && h1.available && !h1.qualifies && h1.out.length === 3, 'rest, day-to-day knocks, too few games missed or a short absence don’t count (3 qualifying of 6 hurt)');
ok(FA.gamesMissed(hsv, u, team[2].injury, date0) === 5, 'games missed counted from the injury record and the schedule (5)');
var r1 = FA.requestHardship(hsv, u);
ok(!r1.approved && r1.reason === 'not-qualified', 'rejected with 3 qualifying players (needs ' + r1.needed + ')');
hurt(team[3], 'foot-fracture', 6, ret);
ok(FA.hardshipStatus(hsv, u).qualifies, 'qualifies with 4');
var strict = clone(hsv); strict.league.rules.hardshipPlayers = 5;
ok(!FA.hardshipStatus(strict, u).qualifies, 'the League Rules threshold applies (5 needed: no)');
var ch = D.changeRules(clone(hsv), Object.assign({}, hsv.league.rules, { hardshipPlayers: 6 }));
ok(ch.ok !== false && ch.applied.some(function (a) { return a.key === 'hardshipPlayers' && a.to === 6; }), 'hardship thresholds change mid-season from League Rules (applied at once)');
ok(S.compareDates(hsv.calendar.currentDate, Rules.tenDayOpens(Y)) < 0, 'before the 10-day window (' + hsv.calendar.currentDate + ')');
var r2 = FA.requestHardship(hsv, u);
ok(r2.approved && r2.spots === 1 && hsv.transactions.items.some(function (t) { return t.type === 'hardship-approved'; }) && notices(hsv).some(function (h) { return /Hardship exception approved/.test(h); }),
  'approved: +1 temporary roster spot, logged, notice');
var hp = willing(hsv, 'hardship'), n0 = mine(hsv).length, pay0 = K.teamPayroll(hsv, u);
ok(n0 === hsv.league.rules.rosterSize && FA.shortCheck(hsv, u, hp.id, '10-day').reason === 'too-early', 'roster full (' + n0 + '/' + hsv.league.rules.rosterSize + ') and no standard 10-day yet');
var hsg = FA.shortOffer(hsv, u, hp.id, { kind: 'hardship' });
ok(hsg.accepted && /immediate assistance/.test(hsg.message) && mine(hsv).length === n0 + 1, 'hardship 10-day signed before January 5 without a release: roster ' + mine(hsv).length + '/' + (n0 + 1) + ' (“' + hsg.message.slice(0, 60) + '…”)');
ok(K.teamPayroll(hsv, u) === pay0 + hsg.contract.years[0].capHit, 'its cap charge counts (no cap or tax relief)');
ok(FA.shortCheck(hsv, u, freeOne(hsv).id, 'hardship').reason === 'hardship-full', 'the allowance is used up (+1 only)');
ok(!FA.canSign(hsv, u, freeOne(hsv).id, FA.demand(hsv, freeOne(hsv)).minimum, 1).ok, 'no extra spot for ordinary signings');
team.forEach(function (p) { delete p.injury; });                        // everyone back
G.advanceDay(hsv);
var appr = hsv.hardship.teams[u][0];
ok(appr.ended && hsv.transactions.items.some(function (t) { return t.type === 'hardship-ended'; }) && notices(hsv).some(function (h) { return /Hardship exception ended/.test(h); }), 'players back: the exception ends (logged, notice)');
ok(!!K.activeContract(hsv, hp.id) && mine(hsv).length === n0 + 1, 'the hardship player’s deal runs its term; nobody else is released');
var hc = hsg.contract;
dd = 0; while (hc.status === 'active' && dd < 30) { G.advanceDay(hsv); hc = hsv.contracts.contracts[hsg.contract.id]; dd++; }
ok(hc.status === 'expired' && mine(hsv).length === n0 && !mine(hsv).some(function (q) { return q.id === hp.id; }), 'when it ends the roster is back to ' + n0 + ' (the limit)');
ok(valid(hsv), 'save valid with hardship records');

/* --- CPU teams ------------------------------------------------------------------------------ */
console.log('CPU decisions');
var cg = clone(base), cpuT = cg.teams.filter(function (t) { return t.id !== u; })[0].id;
var dec = cg.players.concat(cg.freeAgents).map(function (q) {
  var dm = FA.demand(cg, q); return { p: q, lev: FA.leverage(cg, q, dm), g: FA.cpuGuarantee(cg, cpuT, q, dm, { salary: dm.salary, years: dm.years }) };
});
var lev45 = dec.filter(function (x) { return x.lev >= 0.45; }), lowNon = dec.filter(function (x) { return x.lev < 0.3 && x.g.kind !== 'full'; });
ok(lev45.length > 0 && lev45.every(function (x) { return x.g.kind === 'full'; }), 'players with real leverage always get a full guarantee (' + lev45.length + ')');
ok(lowNon.length > 0, 'fringe, unproven, prospect and aging players sometimes get a partial or no guarantee (' + lowNon.length + ' of ' + dec.filter(function (x) { return x.lev < 0.3; }).length + ')');
ok(dec.every(function (x) { return JSON.stringify(x.g) === JSON.stringify(FA.cpuGuarantee(cg, cpuT, x.p, FA.demand(cg, x.p), { salary: FA.demand(cg, x.p).salary, years: FA.demand(cg, x.p).years })); }), 'CPU guarantee choices are seeded (not random each time)');
// an open roster spot after January 5: the CPU's pickup comes on a 10-day deal
var cs = clone(snap); G.advanceDay(cs);
var hole = cs.teams.filter(function (t) { return t.id !== u; })[1].id;
FA.release(cs, hole, cs.players.filter(function (q) { return q.teamId === hole; }).sort(function (a, b2) { return a.overall - b2.overall; })[0].id);
var got = null;
for (var k2 = 0; k2 < 30 && !got; k2++) {                 // the daily CPU step on successive (seeded) days, calendar held
  var mv = FA.cpuMoves(cs, S.addDays(cs.calendar.currentDate, k2));
  got = mv.signed.filter(function (x) { return x.teamId === hole; })[0] || null;
}
var gotC = got && K.activeContract(cs, got.playerId);
ok(got && got.kind === '10-day' && gotC && gotC.type === '10-day', 'a CPU team with an open spot after January 5 fills it with a 10-day deal' + (gotC ? ' (' + gotC.term.start + ' – ' + gotC.term.end + ')' : ''));
console.log('CPU teams through the regular season (~20 s)');
var sc = clone(st);
while (sc.calendar.phase === 'regular-season') G.advanceDay(sc);
var all = Object.keys(sc.contracts.contracts).map(function (id) { return sc.contracts.contracts[id]; });
var cpu10 = all.filter(function (c) { return c.term && c.signingTeamId !== u; });
var counts = {}; cpu10.filter(function (c) { return c.type === '10-day'; }).forEach(function (c) { var k = c.playerId + '|' + c.signingTeamId; counts[k] = (counts[k] || 0) + 1; });
var cpuDeals = all.filter(function (c) { return !c.term && !c.preDynasty && c.signingTeamId !== u && c.signedDate && c.startSeason === Y; });
var nonFull = cpuDeals.filter(function (c) { return c.years.some(function (y) { return y.guarantee !== 'full' || y.guaranteeDate; }); });
console.log('       this season: ' + cpu10.length + ' CPU 10-day deals; ' + nonFull.length + ' of ' + cpuDeals.length + ' CPU signings with a partial or no guarantee somewhere');
ok(cpu10.every(function (c) { return S.compareDates(c.term.start, Rules.tenDayOpens(Y)) >= 0 && S.compareDates(c.term.end, K.seasonBounds(sc, Y).finale) <= 0 && (c.status === 'expired' || c.status === 'waived'); }), 'every CPU 10-day inside the window, none into the postseason, all ended (expired or waived)');
ok(Object.keys(counts).every(function (k) { return counts[k] <= 2; }), 'never more than 2 with the same team');
var cpuH = cpu10.filter(function (c) { return c.type === 'hardship-10-day'; });
var apprs = sc.hardship ? sc.hardship.teams : {};
console.log('       ' + cpuH.length + ' CPU hardship 10-day deals; ' + Object.keys(apprs).reduce(function (a, t) { return a + apprs[t].length; }, 0) + ' hardship approvals (real injuries)');
ok(cpuH.every(function (c) { return (apprs[c.signingTeamId] || []).some(function (a) { return S.compareDates(a.date, c.term.start) <= 0; }); }), 'every CPU hardship deal is backed by an approval (qualifying injuries)');
ok(Object.keys(apprs).every(function (t) { return apprs[t].every(function (a) { return a.ended; }); }), 'every approval ended by the end of the regular season');
ok(nonFull.every(function (c) { var q = sc.players.concat(sc.freeAgents, sc.retiredPlayers || []).filter(function (x) { return x.id === c.playerId; })[0]; return !q || FA.leverage(sc, q) < 0.45 + 0.1; }), 'no CPU non-full guarantee for a player with leverage');

/* --- save / load and the migration ---------------------------------------------------------- */
console.log('Save / load');
var round = JSON.parse(JSON.stringify(st));
ok(valid(round) && JSON.stringify(round.contracts) === JSON.stringify(st.contracts), 'contracts with guarantees and terms survive save / load');
var old33 = clone(base); old33.schemaVersion = 33;
['hardshipPlayers', 'hardshipGames', 'hardshipDays'].forEach(function (k) { delete old33.league.rules[k]; });
var mig = D.migrate(old33);
ok(mig.schemaVersion === D.SCHEMA_VERSION && mig.league.rules.hardshipPlayers === 4 && mig.league.rules.hardshipGames === 3 && mig.league.rules.hardshipDays === 14 && valid(mig), '33 -> ' + D.SCHEMA_VERSION + ': hardship rules at their defaults, contracts unchanged');

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nALL PASS');
process.exit(fails ? 1 : 0);
