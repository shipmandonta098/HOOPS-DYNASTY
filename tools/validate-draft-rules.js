#!/usr/bin/env node
/* Validates the Draft & Lottery league rules (scripts/draft-rules.js) and their effect on the
   draft, the lottery, prospect generation, the pick book, trades and rookie contracts.
     A rules: defaults, validation (ranges, custom odds total exactly 100%, maxAge >= minAge), the
       league fit (eligible teams, draws), summary rows, warnings
     B odds math: NBA odds for 14 teams, every pick and every team sums to 100%, equal and custom
       formats, a 0% team is never drawn, simulated tables for large lotteries, resampling
     C league sizes 16 / 30 / 36: eligible teams per eligibility mode, class size, selections
     D generation: custom class size, ages within the rule, quality levels shift the class
       (many classes: mean POT strictly ordered, Normal identical to the classic distribution),
       mixed-gender classes follow Personnel & Generation
     E lottery on a played season: weighted / equal / custom / inverse / off, bottom N and all-team
       eligibility, picks drawn, convergence of many draws to the odds table
     F rounds: 1 and 3-round drafts (pick book, order, selections, round labels)
     G draft off: no picks created, the class enters free agency on draft night, history kept
     H existing dynasties: structural rules wait for the next draft, generation rules for the next
       class, turning the draft off / dropping a round is blocked while traded picks are owed
     I trading: pick trading off, Stepien Rule off, future-draft horizon
     J rookie contracts: scale by slot (scaled to league size), scale off signs at market
     K save: migration fills defaults, validateDynasty, presets carry the rules
   Usage: node tools/validate-draft-rules.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'dr-check-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var DR = require('../scripts/draft.js');
var R = require('../scripts/draft-rules.js');
var T = require('../scripts/trades.js');
var K = require('../scripts/contracts.js');
var PR = require('../scripts/player-ratings.js');
var S = require('../scripts/schedule.js');
var TM = require('../scripts/teams.js');
var PS = require('../scripts/presets.js');

var fails = 0, checks = 0;
function ok(c, m) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function near(a, b, e) { return Math.abs(a - b) <= (e || 1e-9); }
function sum(a) { return a.reduce(function (s, x) { return s + x; }, 0); }
function rules(x) { return Object.assign({}, D.DEFAULT_RULES, x || {}); }
function make(x, teams, seed) {
  return D.createDynasty({ leagueName: 'Draft Rules', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: seed || 'dr-' + SEED, rules: rules(x), teams: teams }, F);
}
function rngFor(seed) { var x = seed >>> 0; return function () { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }
function play(save, g, r) {
  var h = 95 + Math.floor(r() * 30), a = 95 + Math.floor(r() * 30);
  if (a === h) h++;
  S.recordResult(save, g.id, { awayScore: a, homeScore: h });
}
// plays the whole season by score (no engine): regular season, play-in and playoffs
function playSeason(save, seed) {
  var Y = save.calendar.seasonYear, s = S.season(save, Y), r = rngFor(seed || 7);
  s.games.filter(function (g) { return g.phase === 'regular' && g.status !== 'final'; }).forEach(function (g) { play(save, g, r); });
  G.updatePhase(save);
  for (var guard = 0; guard < 400; guard++) {
    var g = s.games.filter(function (x) { return x.phase !== 'regular' && x.phase !== 'preseason' && x.status === 'scheduled'; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1; })[0];
    if (!g) break;
    play(save, g, r);
    G.updatePhase(save);
  }
  return s;
}
// a small league the league checks accept: three teams in each division (18)
function small() {
  var by = {}, out = [];
  TM.defaultLeague().forEach(function (t) { (by[t.division] = by[t.division] || []).push(t); });
  Object.keys(by).forEach(function (d) { out = out.concat(by[d].slice(0, 3)); });
  return out;
}
function leagueOf(n) {
  var all = TM.defaultLeague();
  if (n <= all.length) {
    // keep both conferences balanced
    var east = all.filter(function (t) { return t.conference === all[0].conference; }), west = all.filter(function (t) { return t.conference !== all[0].conference; });
    return east.slice(0, n / 2).concat(west.slice(0, n / 2));
  }
  return null;
}

/* --- A rules --------------------------------------------------------------------------------------- */
console.log('A) rules');
(function () {
  ok(D.validateRules({}).valid && R.KEYS.every(function (k) { return D.DEFAULT_RULES[k] === R.DEFAULTS[k]; }), 'defaults valid and identical in HDDynasty / HDDraftRules');
  ok(D.DEFAULT_RULES.draftRounds === 2 && D.DEFAULT_RULES.lotteryDraws === 4 && D.DEFAULT_RULES.draftMinAge === 19 && D.DEFAULT_RULES.draftMaxAge === 23 && D.DEFAULT_RULES.tradePickYears === 7, 'spec defaults: 2 rounds, 4 drawn, ages 19–23, 7 future drafts');
  ok(!D.validateRules(rules({ draftRounds: 8 })).valid && !D.validateRules(rules({ draftRounds: 0 })).valid && D.validateRules(rules({ draftRounds: 7 })).valid, 'rounds 1–7');
  ok(!D.validateRules(rules({ lotteryDraws: 50 })).valid, 'draws capped');
  ok(!D.validateRules(rules({ draftMinAge: 22, draftMaxAge: 20 })).valid, 'maximum age below the minimum is rejected');
  ok(!D.validateRules(rules({ lotteryFormat: 'custom', lotteryOdds: '50,30,20.1' })).valid, 'custom odds totalling 100.1% rejected');
  ok(D.validateRules(rules({ lotteryFormat: 'custom', lotteryOdds: '50,30,20', lotteryDraws: 3 })).valid, 'custom odds totalling exactly 100% accepted');
  ok(!D.validateRules(rules({ lotteryFormat: 'custom', lotteryOdds: '100,0,0', lotteryDraws: 2 })).valid, 'more draws than teams with odds rejected');
  ok(!D.validateRules(rules({ draftClassSize: 'custom', draftClassCustom: 5 })).valid, 'custom class size range');
  ok(!D.validateRules(rules({ draftQuality: 'legendary' })).valid && !D.validateRules(rules({ lotteryFormat: 'x' })).valid, 'unknown options rejected');
  var league = TM.defaultLeague();
  ok(R.problem(rules(), league) === null, 'default lottery fits a 30-team league');
  var pb = R.problem(rules({ lotteryEligibility: 'bottom', lotteryBottom: 4, lotteryDraws: 6 }), league);
  ok(pb && pb.key === 'lotteryDraws', 'more picks drawn than lottery teams: ' + (pb && pb.text));
  ok(R.problem(rules({ lotteryEligibility: 'bottom', lotteryBottom: 40 }), league) !== null, 'bottom N beyond the league size flagged');
  var w = R.warnings(rules({ draftClassSize: 'custom', draftClassCustom: 40 }), 30);
  ok(w.length && /60/.test(w[0]), 'warning when the class can’t fill every selection: ' + w[0]);
  var rows = R.summary(rules(), { teams: league, n: 30 });
  var lab = rows.map(function (r) { return r.label; });
  ok(['Draft rounds', 'Lottery format', 'Lottery-eligible teams', 'Randomized selections', 'Generated prospects', 'Draft class quality', 'Future tradable drafts', 'Stepien Rule', 'Rookie salary scale'].every(function (l) { return lab.indexOf(l) !== -1; }), 'summary covers structure, lottery, generation, trading and contracts');
  ok(rows.some(function (r) { return r.label === 'Pick protections' && r.value === 'On'; }) && rows.some(function (r) { return r.label === 'Pick swaps' && /Not available/.test(r.value); }), 'summary: pick protections On (the default), swaps not available yet');
  var off = R.summary(rules({ draftEnabled: 'off' }), { teams: league, n: 30 }).map(function (r) { return r.label; });
  ok(off.indexOf('Lottery format') === -1 && off.indexOf('Stepien Rule') === -1, 'draft off: lottery and trading rows dropped');
})();

/* --- B odds math ------------------------------------------------------------------------------------- */
console.log('B) odds');
(function () {
  var w = R.weights(rules(), 14), t = R.oddsTable(w, 4);
  ok(t.exact && near(t.slots[0][0], 0.14, 1e-9) && near(t.slots[0][1], 0.134, 0.0005) && near(t.slots[0][2], 0.127, 0.0005) && near(t.slots[0][3], 0.12, 0.0005) && near(t.slots[0][4], 0.479, 0.0005), 'NBA odds for 14 teams: worst record 14 / 13.4 / 12.7 / 12.0% at picks 1–4, 47.9% at 5');
  ok(t.slots.every(function (r) { return near(sum(r), 1, 1e-9); }) && [0, 1, 2, 3].every(function (k) { return near(sum(t.slots.map(function (r) { return r[k]; })), 1, 1e-9); }), 'every team and every drawn pick sums to 100%');
  ok(t.best[13] === 1 && t.worst[0] === 5 && t.worst[13] === 14, 'best / worst: last lottery team can still win No. 1, worst record falls at most to 5th');
  var e = R.oddsTable(R.weights(rules({ lotteryFormat: 'equal' }), 14), 4);
  ok(e.slots.every(function (r) { return near(r[0], 1 / 14, 1e-9); }), 'equal odds: 7.14% each');
  var c = rules({ lotteryFormat: 'custom', lotteryOdds: '40,30,20,10,0', lotteryDraws: 3 }), cw = R.weights(c, 5), ct = R.oddsTable(cw, 3);
  ok(near(ct.slots[0][0], 0.4, 1e-9) && near(ct.slots[4][0], 0, 1e-12) && near(ct.slots[4][1], 0) && near(ct.slots[4][2], 0) && ct.best[4] === 5, 'custom odds: 40% first pick; a 0% team is never drawn (always 5th)');
  var big = R.oddsTable(R.weights(rules({ lotteryEligibility: 'all' }), 30), 8);
  ok(!big.exact && big.trials > 0 && big.slots.every(function (r) { return near(sum(r), 1, 1e-6); }), 'large lottery (30 teams, 8 drawn): simulated table, rows sum to 1 (' + big.trials + ' trials)');
  var rs = R.resample(R.parseOdds('25,20,15,12,10,8,6,4'), 5);
  ok(rs.length === 5 && Math.round(sum(rs) * 10) === 1000, 'custom odds resample to a different lottery size and still total 100% (' + rs.join(', ') + ')');
  ok(R.normalize([30, 30, 30]).join(',') === '33.4,33.3,33.3' || Math.round(sum(R.normalize([30, 30, 30])) * 10) === 1000, 'normalize totals exactly 100.0');
  ok(R.draws(rules({ lotteryDraws: 10 }), 6) === 6, 'draws capped by lottery teams');
})();

/* --- C league sizes -------------------------------------------------------------------------------- */
console.log('C) league sizes');
[16, 30, 36].forEach(function (n) {
  var teams = n === 36 ? null : leagueOf(n);
  if (n === 36) {
    var base = TM.defaultLeague(), extra = [];
    for (var i = 0; i < 6; i++) { var t = clone(base[i]); t.id = 'x-' + i; t.franchiseId = 'x-' + i; t.city = 'Expansion ' + i; t.name = 'Club'; t.abbreviation = 'X' + i; t.conference = base[i % 2 ? 0 : 15].conference; t.division = base[i % 2 ? 0 : 15].division; extra.push(t); }
    teams = base.concat(extra);
  }
  var L1 = R.eligibleCount(rules(), teams, n), L2 = R.eligibleCount(rules({ lotteryEligibility: 'bottom', lotteryBottom: 6 }), teams, n), L3 = R.eligibleCount(rules({ lotteryEligibility: 'all' }), teams, n);
  ok(L1 >= 0 && L1 < n && L2 === 6 && L3 === n, n + ' teams: non-playoff ' + L1 + ', bottom 6 = ' + L2 + ', all = ' + L3);
  ok(R.classSize(rules(), n) === Math.max(n * 2 + 10, Math.round(n * 2 * 1.5)) && R.selections(rules({ draftRounds: 3 }), n) === n * 3, n + ' teams: class ' + R.classSize(rules(), n) + ' for ' + n * 2 + ' selections; 3 rounds = ' + n * 3);
});
(function () {
  var s = make({}, small(), 'dr-18'), n = s.teams.length;
  var o = DR.order(s), y = DR.yearRec(s), w = R.warnings(rules(), n, s.teams);
  ok(n === 18 && o.rows.length === 36 && DR.prospects(s).length === R.classSize(rules(), 18) && y.status === 'scheduled', '18-team dynasty: 36 order rows, ' + DR.prospects(s).length + ' prospects, class scheduled');
  ok(R.eligibleCount(rules(), s.teams) === 2 && /only 2 picks are drawn/.test(w.join(' ')), 'two non-playoff teams: allowed, with a warning (' + w[0] + ')');
  ok(R.problem(rules({ lotteryEligibility: 'bottom', lotteryBottom: 20 }), s.teams) !== null, 'bottom 20 of 18 teams rejected');
  ok(DR.lotteryField(s).teams.length === 2, 'the lottery field has the 2 non-playoff teams');
})();

/* --- D generation ---------------------------------------------------------------------------------- */
console.log('D) generation');
var base30;
(function () {
  var s = make({ draftClassSize: 'custom', draftClassCustom: 120, draftMinAge: 18, draftMaxAge: 25 });
  var pros = DR.prospects(s);
  ok(pros.length === 120, 'custom class size: 120 prospects');
  var Y = s.calendar.seasonYear, ages = pros.map(function (p) { return p.age; });
  ok(Math.min.apply(null, ages) >= 18 && Math.max.apply(null, ages) <= 25, 'ages within 18–25 (' + Math.min.apply(null, ages) + '–' + Math.max.apply(null, ages) + ')');
  ok(new Set(pros.map(function (p) { return p.id; })).size === 120, 'no duplicate prospects');
  base30 = make({});
  var b = DR.prospects(base30).map(function (p) { return p.age; });
  ok(Math.min.apply(null, b) >= 19 && Math.max.apply(null, b) <= 23, 'default ages 19–23');
  // quality: many classes per level, same seeds
  var means = {}, gens = {};
  ['very-weak', 'weak', 'normal', 'strong', 'very-strong'].forEach(function (q) {
    var pot = [], top = 0;
    for (var k = 0; k < 40; k++) {
      var cls = PR.generateDraftClass('q-' + k, { size: 90, quality: q === 'normal' ? undefined : R.QUALITY[q] });
      cls.forEach(function (p) { pot.push(p.potential); if (p.potential >= 80) top++; });
    }
    means[q] = sum(pot) / pot.length; gens[q] = top;
  });
  ok(means['very-weak'] < means.weak && means.weak < means.normal && means.normal < means.strong && means.strong < means['very-strong'], 'mean POT strictly ordered by quality: ' + ['very-weak', 'weak', 'normal', 'strong', 'very-strong'].map(function (q) { return q + ' ' + means[q].toFixed(1); }).join(', '));
  ok(gens['very-strong'] > gens.normal && gens.normal > gens['very-weak'], 'elite ceilings (80+ POT over 40 classes): very weak ' + gens['very-weak'] + ', normal ' + gens.normal + ', very strong ' + gens['very-strong']);
  var a = PR.generateDraftClass('same', { size: 90 }), a2 = PR.generateDraftClass('same', { size: 90, quality: R.QUALITY.normal });
  ok(JSON.stringify(a.map(function (p) { return p.potential; })) === JSON.stringify(a2.map(function (p) { return p.potential; })), 'Normal quality leaves the classic distribution untouched');
  var rq = {}; for (var j = 0; j < 400; j++) { var lv = R.qualityLevel(rules({ draftQuality: 'random' }), (j + 0.5) / 400); rq[lv] = (rq[lv] || 0) + 1; }
  ok(rq.normal > rq.strong && rq.strong > rq['very-strong'] && rq.weak > rq['very-weak'], 'Randomized: Normal most common, extremes rare (' + JSON.stringify(rq) + ')');
  var mixed = make({ playerGender: 'mixed' }, null, 'dr-mixed');
  var gs = {}; DR.prospects(mixed).forEach(function (p) { gs[p.gender] = (gs[p.gender] || 0) + 1; });
  ok(Object.keys(gs).length >= 2, 'mixed-gender league: prospects of both genders (' + JSON.stringify(gs) + ')');
})();

/* --- E lottery on a played season ------------------------------------------------------------------------ */
console.log('E) lottery formats   (playing a season by score…)');
var played;
(function () {
  played = clone(base30);
  playSeason(played, 11);
  G.advanceTo(played, DR.lotteryDate(played.calendar.seasonYear + 1));
  ok(DR.lotteryStatus(played).key === 'awaiting', 'lottery day reached: ' + DR.lotteryStatus(played).label);
  function run(x) { var s = clone(played); Object.assign(s.league.rules, x); var r = DR.runLottery(s, { force: true }); return { s: s, r: r }; }
  var wgt = run({});
  ok(wgt.r.ran && wgt.r.lottery.drawn.length === 4 && wgt.r.lottery.teams.length === 14, 'weighted: 14 non-playoff teams, 4 drawn');
  var eq = run({ lotteryFormat: 'equal' });
  ok(eq.r.ran && eq.r.lottery.weights.every(function (x) { return x === eq.r.lottery.weights[0]; }), 'equal: every team the same weight');
  var cu = run({ lotteryFormat: 'custom', lotteryOdds: R.oddsString(R.normalize([100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].map(function (x, i) { return i < 2 ? 50 : 0; }))), lotteryDraws: 2 });
  ok(cu.r.ran && cu.r.lottery.drawn.every(function (id) { return cu.r.lottery.teams.indexOf(id) < 2; }), 'custom: only teams with odds are drawn');
  var inv = run({ lotteryFormat: 'inverse' });
  var io = DR.order(inv.s);
  ok(!inv.r.ran && inv.r.reason === 'off' && DR.lotteryStatus(inv.s).key === 'off' && io.mode === 'official' && io.rows.every(function (r) { return !r.odds; }), 'inverse: no draw, official order by record (' + io.label + ')');
  var off = run({ lotteryEnabled: 'off' });
  ok(!off.r.ran && DR.order(off.s).rows[0].originalTeamId === DR.lotteryField(off.s).teams[0], 'lottery off: worst record picks first');
  var bot = run({ lotteryEligibility: 'bottom', lotteryBottom: 8, lotteryDraws: 3 });
  ok(bot.r.ran && bot.r.lottery.teams.length === 8 && bot.r.lottery.drawn.length === 3, 'bottom 8, 3 drawn');
  var all = run({ lotteryEligibility: 'all', lotteryDraws: 6 });
  ok(all.r.ran && all.r.lottery.teams.length === 30 && all.r.lottery.drawn.length === 6, 'every team eligible, 6 drawn');
  var o = DR.order(wgt.s);
  ok(o.rows.slice(0, 4).map(function (r) { return r.originalTeamId; }).join() === wgt.r.lottery.drawn.join() && o.rows.slice(4, 14).every(function (r) { return r.lottery; }), 'official order: drawn picks first, then the rest of the lottery by record');
  // convergence: many draws (re-seeded) against the odds table
  [['weighted', {}], ['equal', { lotteryFormat: 'equal' }]].forEach(function (cfg) {
    var s = clone(played); Object.assign(s.league.rules, cfg[1]);
    var y = DR.yearRec(s), f = DR.lotteryField(s), N = 3000, first = {}, slot = {};
    for (var i = 0; i < N; i++) {
      delete y.lottery; s.draft.seed = 'conv-' + i;
      var L = DR.runLottery(s, { force: true }).lottery;
      // by lottery position (re-seeding also re-flips standings ties, so team ids can trade places)
      first[L.teams.indexOf(L.drawn[0])] = (first[L.teams.indexOf(L.drawn[0])] || 0) + 1;
      L.drawn.forEach(function (id, k) { var key = L.teams.indexOf(id) + ':' + k; slot[key] = (slot[key] || 0) + 1; });
    }
    var tab = R.oddsTable(f.weights, 4), worst = 0, at = '';
    f.teams.forEach(function (id, i) { for (var k = 0; k < 4; k++) { var g = Math.abs((slot[i + ':' + k] || 0) / N - tab.slots[i][k]); if (g > worst) { worst = g; at = 'seed ' + (i + 1) + ' pick ' + (k + 1) + ': ' + ((slot[i + ':' + k] || 0) / N * 100).toFixed(1) + '% vs ' + (tab.slots[i][k] * 100).toFixed(1) + '%'; } } });
    if (process.env.DR_DEBUG) console.log('    ', at, JSON.stringify(f.weights));
    ok(worst < 0.025, cfg[0] + ': ' + N + ' lotteries converge to the odds table (largest gap ' + (worst * 100).toFixed(2) + ' pts; No. 1 for the worst record ' + ((first[0] || 0) / N * 100).toFixed(1) + '% vs ' + (tab.slots[0][0] * 100).toFixed(1) + '%)');
  });
})();

/* --- F rounds ---------------------------------------------------------------------------------------- */
console.log('F) rounds');
(function () {
  var s3 = make({ draftRounds: 3 }, null, 'dr-r3');
  var picks = Object.keys(s3.draftPicks.picks).map(function (id) { return s3.draftPicks.picks[id]; });
  ok(picks.length === 30 * 3 * 7 && picks.some(function (k) { return k.round === 3; }), '3 rounds: ' + picks.length + ' picks in the book (30 × 3 × 7)');
  ok(DR.order(s3).rows.length === 90 && DR.prospects(s3).length === R.classSize(rules({ draftRounds: 3 }), 30), '3 rounds: 90 order rows, ' + DR.prospects(s3).length + ' prospects');
  ok(T.pickLabel(s3, picks.filter(function (k) { return k.round === 3; })[0]).indexOf('3rd') !== -1, 'third-round pick label: ' + T.pickLabel(s3, picks.filter(function (k) { return k.round === 3; })[0]));
  var s1 = make({ draftRounds: 1 }, null, 'dr-r1');
  ok(Object.keys(s1.draftPicks.picks).length === 30 * 7 && DR.order(s1).rows.length === 30, '1 round: 210 picks, 30 order rows');
  // play the 1-round draft through draft night
  playSeason(s1, 21);
  G.advanceTo(s1, DR.draftDate(s1.calendar.seasonYear + 1));
  DR.start(s1); DR.simRemaining(s1, { includeUser: true });
  var y = DR.yearRec(s1);
  ok(y.status === 'complete' && y.selections.length === 30 && y.selections.every(function (x) { return x.round === 1; }), '1-round draft held: 30 selections');
  ok(D.validateDynasty(clone(s1)).valid, '1-round save valid after the draft');
})();

/* --- G draft off ------------------------------------------------------------------------------------- */
console.log('G) draft off');
(function () {
  var s = make({ draftEnabled: 'off' }, null, 'dr-off');
  var y = DR.yearRec(s);
  ok(Object.keys(s.draftPicks.picks).length === 0, 'no draft picks created');
  ok(y && y.status === 'skipped' && y.noDraft && DR.prospects(s).length > 0, 'the class is still generated (' + DR.prospects(s).length + ' incoming players)');
  ok(DR.lotteryStatus(s).key === 'disabled', 'no lottery');
  var n0 = DR.prospects(s).length;
  playSeason(s, 31);
  G.advanceTo(s, DR.draftDate(s.calendar.seasonYear + 1));
  G.advanceDay(s);
  var D0 = s.calendar.seasonYear + 1, fa = s.freeAgents.filter(function (p) { return p.draft && p.draft.noDraft && p.draft.year === D0; });
  ok(DR.yearRec(s, D0).released && fa.length === n0 && DR.prospects(s).length === 0, 'draft night: ' + fa.length + ' incoming players enter free agency');
  ok(s.news.items.some(function (n) { return n.eventKey === 'story:draft-none:' + D0; }), 'news: incoming players enter free agency');
  ok(D.validateDynasty(clone(s)).valid, 'save valid');
})();

/* --- H existing dynasties --------------------------------------------------------------------------- */
console.log('H) existing dynasties');
(function () {
  var s = clone(base30);
  ok(!D.ruleLocked(s, 'draftRounds') && !D.ruleLocked(s, 'draftQuality'), 'preseason: draft rules can change now');
  var mid = clone(played);
  ok(D.ruleLocked(mid, 'draftRounds') && D.ruleLocked(mid, 'lotteryFormat') && !D.ruleLocked(mid, 'draftQuality') && !D.ruleLocked(mid, 'pickTrading'), 'during the season: structure locked, generation and trading not');
  var before = JSON.stringify(DR.prospects(mid).map(function (p) { return p.id + p.potential; }));
  var res = D.changeRules(mid, rules(Object.assign({}, mid.league.rules, { draftRounds: 3, draftQuality: 'very-strong' })));
  ok(res.ok && res.scheduled.some(function (x) { return x.key === 'draftRounds'; }) && mid.league.rules.draftRounds === 2 && mid.league.rules.draftQuality === 'very-strong', 'rounds scheduled for the next draft, quality applied');
  ok(JSON.stringify(DR.prospects(mid).map(function (p) { return p.id + p.potential; })) === before, 'the revealed class is never regenerated');
  // an owed traded pick blocks turning the draft off / dropping a round
  var t = clone(base30), book = t.draftPicks.picks, id = Object.keys(book).filter(function (k) { return book[k].round === 2; })[0];
  book[id].ownerId = t.teams.filter(function (x) { return x.id !== book[id].originalTeamId; })[0].id;
  var r1 = D.changeRules(t, rules(Object.assign({}, t.league.rules, { draftEnabled: 'off' })));
  var r2 = D.changeRules(t, rules(Object.assign({}, t.league.rules, { draftRounds: 1 })));
  ok(!r1.ok && r1.errors.draftEnabled && !r2.ok && r2.errors.draftRounds, 'owed traded picks block the change: ' + r1.errors.draftEnabled);
  ok(D.changeRules(t, rules(Object.assign({}, t.league.rules, { draftRounds: 3 }))).ok, 'adding a round is allowed');
  ok(Object.keys(t.draftPicks.picks).length >= 30 * 2 * 7 && t.draftPicks.picks[id].ownerId === book[id].ownerId, 'existing picks and owners kept');
  var c = clone(base30);
  var r3 = D.changeRules(c, rules(Object.assign({}, c.league.rules, { draftEnabled: 'off' })));
  ok(r3.ok && DR.yearRec(c).noDraft && DR.prospects(c).length > 0, 'turning the draft off before the season keeps the class (released on draft night)');
  var r4 = D.changeRules(c, rules(Object.assign({}, c.league.rules, { draftEnabled: 'on' })));
  ok(r4.ok && DR.yearRec(c).status === 'scheduled' && !DR.yearRec(c).noDraft, 'turning it back on restores the draft');
})();

/* --- I trading --------------------------------------------------------------------------------------- */
console.log('I) trading');
(function () {
  var s = clone(base30), user = s.userTeamId;
  s.league.rules.pickTrading = 'off';
  var mine = T.assetsOf(s, user).picks;
  ok(mine.length > 0 && mine.every(function (x) { return x.issue === 'picks-off'; }), 'pick trading off: all ' + mine.length + ' of your picks untradable');
  s.league.rules.pickTrading = 'on';
  ok(T.assetsOf(s, user).picks.some(function (x) { return !x.issue; }), 'pick trading on: picks tradable');
  var C = T.context(s), firsts = T.assetsOf(s, user, C).picks.filter(function (x) { return x.pick.round === 1 && !x.issue; }).slice(0, 2);
  var other = s.teams[1].id === user ? s.teams[2].id : s.teams[1].id, assets = firsts.map(function (x) { return { kind: 'pick', id: x.pick.id, from: user, to: other }; });
  var y0 = firsts[0].pick.year, y1 = firsts[1].pick.year;
  function stepienErr(x) { return (T.validate(x, { teams: [user, x.teams[1].id === user ? x.teams[2].id : x.teams[1].id], assets: assets }).errors || []).some(function (e) { return e.code === 'stepien'; }); }
  ok(y1 === y0 + 1 && stepienErr(s), 'Stepien Rule on: trading consecutive firsts is illegal');
  s.league.rules.stepienRule = 'off';
  ok(!stepienErr(s), 'Stepien Rule off: allowed');
  s.league.rules.tradePickYears = 3;
  var horizon = T.assetsOf(s, user).picks.filter(function (x) { return !x.issue; }).map(function (x) { return x.pick.year; });
  ok(Math.max.apply(null, horizon) - Math.min.apply(null, horizon) === 2, 'future tradable drafts 3: ' + Math.min.apply(null, horizon) + '–' + Math.max.apply(null, horizon));
})();

/* --- J rookie contracts -------------------------------------------------------------------------------- */
console.log('J) rookie contracts   (to draft night…)');
(function () {
  var night = clone(played);
  G.advanceTo(night, DR.draftDate(night.calendar.seasonYear + 1));
  var a = clone(night); DR.start(a); DR.simRemaining(a, { includeUser: true });
  var ya = DR.yearRec(a), first = ya.selections[0], last1 = ya.selections.filter(function (x) { return x.round === 1; }).slice(-1)[0], sec = ya.selections.filter(function (x) { return x.round === 2; })[0];
  var c1 = K.activeContract(a, first.playerId), cL = K.activeContract(a, last1.playerId), c2 = K.activeContract(a, sec.playerId);
  ok(c1.type === 'rookie-scale' && c1.years.length === 4 && c1.years[0].salary > cL.years[0].salary && c2.type === 'minimum', 'scale on: No. 1 earns more than No. 30, second round a minimum deal');
  var b = clone(night); b.league.rules.rookieScale = 'off'; DR.start(b); DR.simRemaining(b, { includeUser: true });
  var yb = DR.yearRec(b), types = {};
  yb.selections.forEach(function (x) { var c = K.activeContract(b, x.playerId); if (c) types[c.type] = (types[c.type] || 0) + 1; });
  ok(!types['rookie-scale'] && yb.selections.every(function (x) { return K.activeContract(b, x.playerId); }), 'scale off: every draftee signed at market, none on the scale (' + JSON.stringify(types) + ')');
  })();

/* --- K save ------------------------------------------------------------------------------------------ */
console.log('K) save');
(function () {
  var old = clone(base30);
  R.KEYS.forEach(function (k) { delete old.league.rules[k]; });
  old.schemaVersion = 54;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && R.KEYS.every(function (k) { return m.league.rules[k] === R.DEFAULTS[k]; }), 'migration 54 → ' + D.SCHEMA_VERSION + ' fills the defaults');
  ok(D.validateDynasty(m).valid, 'migrated save valid');
  var cfg = PS.leagueConfig({ leagueName: 'X' }, rules({ draftRounds: 3, lotteryFormat: 'equal', draftQuality: 'strong' }));
  ok(cfg.rules && cfg.rules.draftRounds === 3 && cfg.rules.lotteryFormat === 'equal' && cfg.rules.draftQuality === 'strong', 'league presets carry the draft rules');
  ok(!D.validateRules(Object.assign({}, cfg.rules, { lotteryFormat: 'custom', lotteryOdds: '1,2' })).valid, 'an invalid preset lottery is rejected');
})();

console.log(fails ? '\n' + fails + ' of ' + checks + ' checks FAILED' : '\nALL PASS (' + checks + ' checks)');
process.exit(fails ? 1 : 0);
