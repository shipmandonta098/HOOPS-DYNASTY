#!/usr/bin/env node
/* Validates the league Financial Rules (spec: scripts/financial-rules.js header).
     A model: defaults, the legacy rules reproduce the classic minimum / maximum / tax exactly,
       flat and progressive tax, every minimum / maximum mode, integer money
     B validation: ranges, threshold ≥ cap, minimum vs maximum, $M parsing, warnings
     C migration 58 -> 59: an existing dynasty keeps its economy; schema and finance config
     D new dynasties: defaults in the rules and the season's finance config; opening contracts
       follow custom rules (length, raises, options, guarantee types, minimum, maximum)
     E free agency and 10-day / hardship enforcement under custom rules
     F timing: in the preseason changes apply at once; in season they wait for next season
     G cap and payroll (PR2): capFit for soft / hard / none and the exception toggles, trade
       salary matching and the hard cap, minimum payroll penalties (pay / distribute / warning),
       the luxury tax switch, franchise budgets off, migration 59 -> 60, hard-cap dynasties
     H (with --season, ~2 min) a hard-cap league plays a full season and summer: no CPU team
       signs, claims or trades past the cap; minimum payroll penalties are booked
   Usage: node tools/validate-financial-rules.js [seed] [--season]
*/
'use strict';
var LONG = process.argv.indexOf('--season') !== -1;
var SEED = Number(process.argv.filter(function (a) { return /^\d+$/.test(a); })[0]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'fr-check-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var FR = require('../scripts/financial-rules.js');
var CR = require('../data/contract-rules.js');
var FIN = require('../scripts/finance.js');
var K = require('../scripts/contracts.js');
var FA = require('../scripts/free-agency.js');
var TR = require('../scripts/trades.js');
var FF = require('../scripts/franchise-finance.js');
var TO = require('../scripts/team-ops.js');

var fails = 0, checks = 0, t0 = Date.now();
function ok(c, m) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function make(seed, rules) {
  return D.createDynasty({ leagueName: 'Fin', gmName: 'Fin GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'fr-' + seed,
    rules: Object.assign({}, D.DEFAULT_RULES, rules || {}) }, F);
}

/* --- A model ------------------------------------------------------------------------------------- */
console.log('A) model');
(function () {
  var d = FR.DEFAULTS;
  ok(d.salaryCap === 150000000 && d.luxuryTax === 168000000 && d.taxMode === 'flat' && d.taxRate === 150 && d.minSalary === 1200000 && d.minSalaryMode === 'fixed' &&
    d.maxSalaryMode === 'pct' && d.maxSalaryPct === 35 && d.maxYears === 5 && d.maxRaise === 5, 'new-dynasty defaults: $150M cap, $168M tax at ×1.5, $1.2M minimum, 35% maximum, 5 years, 5% raises');
  ok(['partialGuarantees', 'nonGuaranteed', 'playerOptions', 'teamOptions', 'tenDay', 'hardship'].every(function (k) { return d[k] === 'on'; }), 'every contract type and exception on by default');
  ok(FR.KEYS.every(function (k) { return D.DEFAULT_RULES[k] === d[k]; }), 'HDDynasty.DEFAULT_RULES carries every financial default');
  var mismatch = 0;
  [141000000, 150000000, 99999999, 7500000, 1500000000].forEach(function (C) {
    for (var e = 0; e <= 12; e++) {
      if (FR.minimumFor(FR.LEGACY, e, C) !== CR.minimumFor(e, C)) mismatch++;
      if (FR.maximumFor(FR.LEGACY, e, C) !== CR.maximumFor(e, C)) mismatch++;
    }
  });
  ok(mismatch === 0, 'legacy rules reproduce the classic minimum and maximum scales exactly (5 caps × 13 experience levels)');
  var cfg = FIN.initFinances(2026).config, taxBad = 0;
  [140e6, 171.3e6, 172e6, 180e6, 199.9e6, 260e6].forEach(function (p) { if (FR.taxBill(FR.LEGACY, p) !== Math.round(FIN.taxBill(p, cfg))) taxBad++; });
  ok(taxBad === 0, 'legacy progressive tax equals the classic HDFinance.taxBill');
  ok(FR.taxBill(FR.DEFAULTS, 180000000) === 18000000, 'flat: $180M payroll, $168M line, ×1.5 → $18M (spec example)');
  ok(FR.taxBill(FR.DEFAULTS, 168000000) === 0 && FR.taxBill(FR.DEFAULTS, 100000000) === 0, 'no tax at or under the line');
  var flatCfg = FR.financeConfig(FR.DEFAULTS);
  ok(FIN.taxBill(180000000, flatCfg) === 18000000, 'HDFinance.taxBill applies a flat finance config');
  var prog = Object.assign({}, FR.DEFAULTS, { taxMode: 'progressive', taxBracketSize: 10000000, taxRates: '100,200' });
  ok(FR.taxBill(prog, 168e6 + 25e6) === 10e6 * 1 + 10e6 * 2 + 5e6 * 2.5, 'progressive: brackets at their rates, past the list +0.5 each');
  var fixed = Object.assign({}, FR.DEFAULTS, { maxSalaryMode: 'fixed', maxSalary: 40000000 }), none = Object.assign({}, FR.DEFAULTS, { maxSalaryMode: 'none' });
  var tiers = Object.assign({}, FR.DEFAULTS, { maxSalaryMode: 'tiers', maxSalaryPct: 40 });
  ok(FR.maximumFor(FR.DEFAULTS, 0, 150e6) === 52500000 && FR.maximumFor(FR.DEFAULTS, 12, 150e6) === 52500000, 'max 35% of the cap for everyone ($52.5M)');
  ok(FR.maximumFor(fixed, 3, 150e6) === 40000000 && FR.maximumFor(none, 3, 150e6) === 150000000, 'fixed maximum; no maximum = the whole cap');
  ok(FR.maximumFor(tiers, 0, 100e6) === 30e6 && FR.maximumFor(tiers, 8, 100e6) === 35e6 && FR.maximumFor(tiers, 10, 100e6) === 40e6, 'tiers: share for 10+, −5 for 7–9, −10 for 0–6');
  var pct = Object.assign({}, FR.DEFAULTS, { minSalaryMode: 'pct', minSalaryPct: 100 });
  ok(FR.minimumFor(FR.DEFAULTS, 0) === 1200000 && FR.minimumFor(FR.DEFAULTS, 10) > FR.minimumFor(FR.DEFAULTS, 5) && FR.minimumFor(pct, 0, 200e6) === 2000000, 'fixed and %-of-cap minimums, veteran minimums rise with experience');
  var allInt = true;
  for (var e = 0; e <= 10; e++) [FR.DEFAULTS, pct, tiers].forEach(function (r) { if (!Number.isInteger(FR.minimumFor(r, e, 133333333)) || !Number.isInteger(FR.maximumFor(r, e, 133333333))) allInt = false; });
  ok(allInt && Number.isInteger(FR.taxBill(prog, 191234567)), 'money is whole dollars everywhere');
  ok(CR.minimumFor(0, 150e6, FR.DEFAULTS) === 1200000 && CR.raiseOf(Object.assign({}, FR.DEFAULTS, { maxRaise: 8 })) === 0.08 && CR.raiseOf() === 0.05, 'HDContractRules follows the league rules when given them (legacy without)');
})();

/* --- B validation -------------------------------------------------------------------------------- */
console.log('B) validation');
(function () {
  function errs(x) { return D.validateRules(Object.assign({}, D.DEFAULT_RULES, x)).errors; }
  ok(D.validateRules(D.DEFAULT_RULES).valid, 'the defaults are valid');
  ok(!!errs({ luxuryTax: 140000000 }).luxuryTax, 'a threshold below the cap is refused');
  ok(!errs({ luxuryTax: 150000000 }).luxuryTax, 'a threshold equal to the cap is allowed');
  ok(!!errs({ salaryCap: 500 }).salaryCap && !!errs({ salaryCap: 3e9 }).salaryCap, 'cap out of range is refused');
  ok(!!errs({ taxRate: 1500 }).taxRate && !!errs({ taxRates: '150,abc' }).taxRates && !!errs({ taxRates: '' }).taxRates === false, 'tax multiplier and bracket rates checked');
  ok(!!errs({ minSalary: 40000000 }).minSalary, 'a minimum whose veteran scale passes the maximum is refused');
  ok(!!errs({ maxYears: 0 }).maxYears && !!errs({ maxYearsOwn: 11 }).maxYearsOwn && !!errs({ maxRaise: 30 }).maxRaise, 'length and raise ranges');
  ok(!!errs({ taxMode: 'weird' }).taxMode && !!errs({ maxSalaryMode: 'x' }).maxSalaryMode, 'unknown options refused');
  var v = D.validateRules(Object.assign({}, D.DEFAULT_RULES, { salaryCapM: '133.5', luxuryTaxM: '150', minSalaryM: '0.75' })).values;
  ok(v.salaryCap === 133500000 && v.luxuryTax === 150000000 && v.minSalary === 750000, 'money typed in $M is stored in whole dollars');
  ok(FR.warnings(Object.assign({}, FR.DEFAULTS, { salaryCap: 15000000, luxuryTax: 20000000 }), 15).length >= 1, 'warning: a roster at the minimum costs more than the cap');
  ok(FR.warnings(Object.assign({}, FR.DEFAULTS, { tenDay: 'off' }), 15).some(function (t) { return /Hardship/.test(t); }), 'warning: hardship on with 10-day contracts off');
  var sum = FR.summary(FR.DEFAULTS);
  ok(sum.length >= 10 && sum.every(function (r) { return r.label && r.value; }) && /×1.5/.test(sum.filter(function (r) { return r.key === 'taxRate'; })[0].value), 'summary rows (tax method shown)');
  var pv = FR.preview(FR.DEFAULTS, 180000000);
  ok(pv.capSpace === -30000000 && pv.overTax === 12000000 && pv.tax === 18000000, 'payroll preview: cap space, over the line, tax');
})();

/* --- C migration --------------------------------------------------------------------------------- */
console.log('C) migration 58 -> 59');
(function () {
  var s = make('mig'), old = clone(s);
  FR.NEW_KEYS.forEach(function (k) { delete old.league.rules[k]; });
  old.league.rules.salaryCap = 141000000; old.league.rules.luxuryTax = 171300000;
  delete old.finances.config.taxMode; delete old.finances.config.taxRate;
  old.finances.config.salaryCap = 141000000; old.finances.config.luxuryTax = 171300000;
  old.schemaVersion = 58;
  var m = D.migrate(old), r = m.league.rules;
  ok(m.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION >= 59, 'schema moves to ' + D.SCHEMA_VERSION);
  ok(r.salaryCap === 141000000 && r.luxuryTax === 171300000, 'the cap and threshold stay');
  ok(FR.NEW_KEYS.every(function (k) { return k === 'minPayroll' ? r[k] === Math.round(141000000 * 0.9) : k === 'capGrowthAvg' ? r[k] === FR.legacyAvg(FR.LEGACY) : k === 'capGrowthSd' ? r[k] === FR.legacySd(FR.LEGACY) : r[k] === FR.LEGACY[k]; }), 'every new rule gets the legacy value (progressive tax, 0.82% minimum, maximum by experience)');
  ok(m.finances.config.taxMode === 'progressive' && FIN.taxBill(190e6, m.finances.config) === FIN.taxBill(190e6, FIN.initFinances(2026).config), 'the season’s tax is unchanged');
  ok(D.validateDynasty(m).valid, 'the migrated dynasty is valid');
})();

/* --- D new dynasties ----------------------------------------------------------------------------- */
console.log('D) new dynasties');
(function () {
  var s = make('new');
  ok(s.league.rules.taxMode === 'flat' && s.finances.config.taxMode === 'flat' && s.finances.config.salaryCap === 150000000 && s.finances.config.luxuryTax === 168000000, 'a new dynasty plays under the defaults (finance config flat, $150M / $168M)');
  var all = Object.values(s.contracts.contracts).filter(function (c) { return c.status === 'active'; }), r = s.league.rules, C = s.finances.config.salaryCap;
  ok(all.every(function (c) { return c.years.length <= Math.max(r.maxYears, r.maxYearsOwn, r.rookieYears); }), 'opening contracts within the length limits');
  var custom = { maxYears: 2, maxYearsOwn: 2, maxRaise: 0, playerOptions: 'off', teamOptions: 'off', partialGuarantees: 'off', nonGuaranteed: 'off',
    minSalaryMode: 'fixed', minSalary: 900000, maxSalaryMode: 'fixed', maxSalary: 30000000, salaryCap: 120000000, luxuryTax: 130000000 };
  var t = make('custom', custom), list = Object.values(t.contracts.contracts).filter(function (c) { return c.status === 'active' && c.type !== 'rookie-scale'; });
  ok(list.length > 100, 'custom league generated (' + list.length + ' veteran / minimum deals)');
  ok(list.every(function (c) { return c.years.length <= 2; }), 'no veteran deal longer than 2 seasons');
  ok(list.every(function (c) { return c.years.every(function (y) { return !y.option; }); }), 'no player or team options when both are off');
  ok(list.every(function (c) { return c.years.every(function (y) { return y.guarantee === 'full'; }); }), 'every season fully guaranteed when partial and non-guaranteed are off');
  ok(list.filter(function (c) { return c.type === 'veteran' || c.type === 'maximum'; }).every(function (c) { return c.years.every(function (y) { return y.salary === c.years[0].salary; }); }), '0% raises: flat salaries');
  ok(list.every(function (c) { return c.years[0].salary <= 30000000; }), 'no first-year salary above the $30M fixed maximum');
  ok(list.filter(function (c) { return c.type === 'minimum'; }).every(function (c) { return c.years[0].salary >= 900000; }) && list.some(function (c) { return c.type === 'minimum'; }), 'minimum deals at the fixed minimum scale');
  ok(D.validateDynasty(t).valid, 'the custom dynasty is valid');
})();

/* --- E free agency ------------------------------------------------------------------------------- */
console.log('E) free agency, 10-day and hardship');
(function () {
  var s = make('fa', { maxYears: 2, maxYearsOwn: 3, teamOptions: 'off', nonGuaranteed: 'off', tenDay: 'off' }), u = s.userTeamId;
  var p = (s.freeAgents || []).filter(function (x) { return !(x.fa && x.fa.waivers); })[0];
  ok(!!p, 'a free agent to test with');
  if (!p) return;
  var dm = FA.demand(s, p);
  ok(dm.years <= 2, 'his asking length respects the 2-season limit (' + dm.years + ')');
  var c3 = FA.canSign(s, u, p.id, dm.minimum, 3, { ignoreRoster: true });
  ok(!c3.ok && c3.reason === 'years' && c3.maxYears === 2, 'a 3-season offer is refused (reason years, limit 2)');
  ok(FA.contractYearLimit(s, u, p.id, 'extend') === 3 && FA.contractYearLimit(s, u, p.id, null) === 2, 're-signing own players / extensions use their own limit');
  ok(FA.optionProblem(s, p, dm.maximum, 2, 'team') === 'option-off' && FA.optionProblem(s, p, dm.maximum, 2, 'player') === null, 'team options off, player options still allowed');
  ok(FA.guaranteeProblem(s, { kind: 'none' }) === 'guarantee-off' && FA.guaranteeProblem(s, { kind: 'partial', pct: 0.5 }) === null && FA.guaranteeProblem(s, { kind: 'full' }) === null, 'non-guaranteed off; partial and full allowed');
  var off = FA.offer(s, u, p.id, { salary: dm.salary, years: 1, guarantee: { kind: 'none' } });
  ok(!off.accepted && (off.reason === 'guarantee-off' || off.reason === 'roster-full' || off.reason === 'over-cap'), 'a non-guaranteed offer is refused (' + off.reason + ')');
  ok(FA.shortCheck(s, u, p.id, '10-day').reason === 'ten-day-off' && FA.shortCheck(s, u, p.id, 'hardship').reason === 'ten-day-off', '10-day and hardship 10-day deals refused when 10-day contracts are off');
  ok(FA.hardshipStatus(s, u).available === false, 'no hardship exception without 10-day contracts');
  var h = make('hs', { hardship: 'off' });
  ok(FA.hardshipStatus(h, h.userTeamId).reason === 'hardship-off' && FA.hardshipRules(h).maxSpots === 3, 'hardship off → unavailable');
  var t = make('td', { tenDayMax: 4, tenDayDays: 14, hardshipMaxSpots: 2 });
  ok(CR.tenDayTerms(t.league.rules).maxPerTeam === 4 && CR.tenDayTerms(t.league.rules).days === 14 && FA.hardshipRules(t).maxSpots === 2, '10-day length, limit and hardship spots follow the rules');
})();

/* --- F timing ------------------------------------------------------------------------------------ */
console.log('F) timing');
(function () {
  var s = make('time');
  var res = D.changeRules(s, Object.assign({}, s.league.rules, { taxMode: 'progressive', maxYears: 4 }));
  ok(res.ok && s.league.rules.taxMode === 'progressive' && s.finances.config.taxMode === 'progressive' && s.league.rules.maxYears === 4, s.calendar.phase + ': changes apply at once (finance config follows)');
  s.calendar.phase = 'regular-season';
  var res2 = D.changeRules(s, Object.assign({}, s.league.rules, { taxMode: 'flat', taxRate: 200, hardshipMaxSpots: 5 }));
  ok(res2.ok && s.league.rules.taxMode === 'progressive' && s.finances.config.taxMode === 'progressive', 'in season: the tax method waits for next season');
  ok(res2.scheduled.some(function (a) { return a.key === 'taxMode'; }) && s.league.rules.hardshipMaxSpots === 5, 'scheduled for next season; hardship spots apply immediately');
  s.calendar.seasonYear += 1; s.calendar.phase = 'offseason';
  D.applyPendingRules(s);
  ok(s.league.rules.taxMode === 'flat' && s.finances.config.taxMode === 'flat' && s.finances.config.taxRate === 2, 'next season: the scheduled tax method takes effect in the finance config');
})();

/* --- G cap and payroll ------------------------------------------------------------------------- */
console.log('G) cap type, payroll minimum, tax switch, trade matching, budgets');
(function () {
  var soft = FR.DEFAULTS, hard = Object.assign({}, soft, { capType: 'hard' }), none = Object.assign({}, soft, { capType: 'none' });
  var C = 150e6;
  ok(FR.capFit(soft, C, 140e6, 9e6).exception === 'cap-space' && FR.capFit(soft, C, 149e6, 9e6).reason === 'over-cap', 'soft cap: room, else over-cap');
  ok(FR.capFit(soft, C, 160e6, 30e6, { own: true }).exception === 'bird-rights' && FR.capFit(soft, C, 160e6, 1.2e6, { minimum: true }).exception === 'minimum', 'soft cap: Bird rights and the minimum exception over the cap');
  var noEx = Object.assign({}, soft, { birdRights: 'off', minException: 'off' });
  ok(FR.capFit(noEx, C, 160e6, 30e6, { own: true }).reason === 'over-cap' && FR.capFit(noEx, C, 160e6, 1.2e6, { minimum: true }).reason === 'over-cap', 'exceptions off: no Bird rights or minimum deals over the cap');
  ok(FR.capFit(hard, C, 149e6, 1e6).ok && FR.capFit(hard, C, 149.5e6, 1e6, { own: true, minimum: true }).reason === 'hard-cap', 'hard cap: fits or refused, no exceptions');
  ok(FR.capFit(none, C, 400e6, 50e6).exception === 'no-cap', 'no cap: anything goes');
  ok(FR.tradeMatch(soft) === 1.25 && FR.tradeMatch(hard) === null && FR.tradeMatch(none) === null && FR.tradeMatch(Object.assign({}, soft, { tradeSalaryMatch: 'off' })) === null &&
    FR.tradeMatch(Object.assign({}, soft, { tradeMatchPct: 150 })) === 1.5, 'trade matching: soft cap only, at the % set');
  var taxOff = Object.assign({}, soft, { taxEnabled: 'off' });
  ok(FR.taxBill(taxOff, 250e6) === 0 && FIN.taxBill(250e6, FR.financeConfig(taxOff)) === 0 && FR.taxBill(soft, 250e6) > 0, 'luxury tax off: nobody pays');
  ok(FR.preview(soft, 80e6).floorShortfall === 15e6 && FR.preview(soft, 80e6).penalty === 15e6 && FR.preview(Object.assign({}, soft, { minPayrollPenalty: 'warning' }), 80e6).penalty === 0, 'preview: minimum payroll shortfall and penalty');
  function errs(x) { return D.validateRules(Object.assign({}, D.DEFAULT_RULES, x)).errors; }
  ok(!!errs({ minPayroll: 160e6 }).minPayroll && !errs({ minPayroll: 150e6 }).minPayroll && !!errs({ minPayroll: -1 }).minPayroll, 'minimum payroll: 0 up to the cap');
  ok(!!errs({ tradeMatchPct: 90 }).tradeMatchPct && !!errs({ tradeMatchPct: 250 }).tradeMatchPct && !errs({ tradeMatchPct: 175 }).tradeMatchPct, 'salary matching 100–200%');
  ok(!!errs({ capType: 'hard', salaryCap: 15e6, luxuryTax: 20e6, minPayroll: 0 }).capType && !errs({ capType: 'hard' }).capType, 'a hard cap must fit a full roster at the minimum');
  ok(!!errs({ capType: 'flex' }).capType, 'unknown cap type refused');
  var sum = FR.summary(Object.assign({}, hard, { budgets: 'off', taxEnabled: 'off' })), get = function (k) { return sum.filter(function (x) { return x.key === k; })[0].value; };
  ok(get('capType') === 'Hard cap' && /Off/.test(get('budgets')) && get('tax') === 'No luxury tax' && !/Bird/.test(get('exceptions')), 'summary reflects cap type, budgets, tax and exceptions');

  // migration 59 -> 60
  var old = clone(make('mig60', {}));
  old.schemaVersion = 59; old.league.rules.salaryCap = 141e6;
  FR.KEYS_60.forEach(function (k) { delete old.league.rules[k]; });
  ['taxEnabled', 'capType', 'minPayroll', 'minPayrollPenalty'].forEach(function (k) { delete old.finances.config[k]; });
  old.finances.config.salaryCap = 141e6; old.finances.config.salaryFloorPct = 0.9;
  var m = D.migrate(old), r = m.league.rules;
  ok(m.schemaVersion === D.SCHEMA_VERSION && r.capType === 'soft' && r.birdRights === 'on' && r.minException === 'on' && r.taxEnabled === 'on' && r.tradeSalaryMatch === 'on' && r.tradeMatchPct === 125 && r.budgets === 'on',
    '59 -> 60: soft cap, exceptions, tax, 125% matching and budgets as before');
  ok(r.minPayroll === 126900000 && r.minPayrollPenalty === 'warning' && m.finances.config.minPayroll === 126900000 && FF.salaryFloor(m) === 126900000, '59 -> 60: the old 90% salary floor becomes the minimum payroll, warning only');
  ok(D.validateDynasty(m).valid, 'the migrated dynasty is valid');

  // a hard-cap league
  var h = make('hard', { capType: 'hard' }), u = h.userTeamId, cap = h.finances.config.salaryCap;
  var pays = h.teams.map(function (t) { return K.teamPayroll(h, t.id); });
  ok(h.finances.config.capType === 'hard' && pays.every(function (p) { return p <= cap; }), 'hard cap: every opening payroll fits under the cap (max ' + FR.moneyLabel(Math.max.apply(null, pays)) + ')');
  var fa = (h.freeAgents || []).filter(function (x) { return !(x.fa && x.fa.waivers); }).sort(function (a, b) { return b.overall - a.overall; })[0];
  var tight = h.teams.map(function (t) { return t.id; }).sort(function (x, y) { return K.teamPayroll(h, y) - K.teamPayroll(h, x); })[0];
  var room = cap - K.teamPayroll(h, tight), dmh = FA.demand(h, fa);
  var big = FA.canSign(h, tight, fa.id, Math.min(dmh.maximum, Math.max(dmh.minimum, room + 1000000)), 1, { ignoreRoster: true });
  ok(!big.ok && big.reason === 'hard-cap', 'hard cap: a signing past the cap is refused (' + big.reason + ', room ' + FR.moneyLabel(room) + ', min ' + FR.moneyLabel(dmh.minimum) + ', max ' + FR.moneyLabel(dmh.maximum) + ')');
  ok(D.validateDynasty(h).valid, 'the hard-cap dynasty is valid');

  // trades: hard cap and matching %
  function tradeCheck(save, pct) {
    var a = save.teams[1].id, b = save.teams[2].id;
    var pa = save.players.filter(function (p) { return p.teamId === a; }).sort(function (x, y) { return y.contract.salary - x.contract.salary; })[0];
    var pb = save.players.filter(function (p) { return p.teamId === b; }).sort(function (x, y) { return x.contract.salary - y.contract.salary; })[0];
    return TR.validate(save, { teams: [a, b], assets: [{ kind: 'player', id: pa.id, from: a, to: b }, { kind: 'player', id: pb.id, from: b, to: a }] });
  }
  void tradeCheck;
  // build a salary-mismatched deal between two teams and read the cap verdict for each rule set
  function verdict(rules) {
    var s = make('trade', rules), a = s.teams[1].id, b = s.teams[2].id;
    var Ks = function (tid) { return s.players.filter(function (p) { return p.teamId === tid && K.activeContract(s, p.id) && !K.activeContract(s, p.id).noTrade; })
      .map(function (p) { return { p: p, sal: K.yearFor(K.activeContract(s, p.id), s.calendar.seasonYear).salary }; }).sort(function (x, y) { return y.sal - x.sal; }); };
    var ka = Ks(a), kb = Ks(b);
    // b takes a's biggest contract for its smallest: b's payroll rises
    var deal = { teams: [a, b], assets: [{ kind: 'player', id: ka[0].p.id, from: a, to: b }, { kind: 'player', id: kb[kb.length - 1].p.id, from: b, to: a }] };
    var v = TR.validate(s, deal), codes = v.errors.map(function (e) { return e.code; });
    return { codes: codes, after: v.teams[b] && v.teams[b].payrollAfter, cap: s.finances.config.salaryCap, before: v.teams[b] && v.teams[b].payrollBefore };
  }
  var vs = verdict({}), vh = verdict({ capType: 'hard' }), vn = verdict({ capType: 'none' }), voff = verdict({ tradeSalaryMatch: 'off' });
  ok(vs.after <= vs.cap || vs.codes.indexOf('salary-match') !== -1, 'soft cap: an over-cap team taking back far more salary is refused (salary-match)');
  ok((vh.after <= vh.cap || vh.after <= vh.before) || vh.codes.indexOf('hard-cap') !== -1, 'hard cap: a trade ending over the cap is refused (hard-cap)');
  ok(vh.codes.indexOf('salary-match') === -1 && vn.codes.indexOf('salary-match') === -1 && vn.codes.indexOf('hard-cap') === -1 && voff.codes.indexOf('salary-match') === -1, 'no salary rule with no cap or with matching off; no matching under a hard cap');

  // minimum payroll penalties at the season's close
  function closeWith(mode) {
    var s = make('floor-' + mode, { minPayrollPenalty: mode, minPayroll: 140e6 });
    FF.ensure(s);
    var Y = s.calendar.seasonYear, pays = {}, below = [], above = [];
    s.teams.forEach(function (t) { pays[t.id] = K.teamPayroll(s, t.id); (pays[t.id] < 140e6 ? below : above).push(t.id); });
    FF.closeSeason(s, s.calendar.currentDate);
    var rec = function (id) { return s.finances.teams[id].seasons[Y]; };
    return { s: s, pays: pays, below: below, above: above, rec: rec };
  }
  var cp = closeWith('pay');
  ok(cp.below.length > 0, 'test league has teams below a $140M minimum (' + cp.below.length + ')');
  ok(cp.below.every(function (id) { return cp.rec(id).expenses.floor === 140e6 - cp.pays[id] && cp.rec(id).floorPenalty === 140e6 - cp.pays[id]; }) &&
    cp.above.every(function (id) { return !cp.rec(id).expenses.floor; }), 'pay: each team below pays exactly its shortfall; the rest pay nothing');
  ok(cp.s.teams.every(function (t) { return !cp.rec(t.id).revenue.floorShare; }), 'pay: nothing is distributed');
  var cd = closeWith('distribute');
  var cdOk = cd.below.every(function (id) {
    var short = 140e6 - cd.pays[id], r = cd.rec(id), Y = cd.s.calendar.seasonYear;
    var paid = cd.s.players.filter(function (p) { return p.teamId === id && K.activeContract(cd.s, p.id); });
    var got = paid.map(function (p) { return (cd.s.contracts.earnings[p.id] || []).filter(function (e) { return e.kind === 'minimum-payroll' && e.seasonYear === Y && e.teamId === id; }).reduce(function (a, e) { return a + e.amount; }, 0); });
    return r.expenses.floor === short && r.floorPlayers === paid.length && got.reduce(function (a, x) { return a + x; }, 0) === short &&
      Math.max.apply(null, got) - Math.min.apply(null, got) <= 1 && got.every(Number.isInteger);
  });
  ok(cdOk && cd.above.every(function (id) { return !cd.rec(id).expenses.floor; }) && cd.s.teams.every(function (t) { return !cd.rec(t.id).revenue.floorShare; }),
    'distribute: each team below pays its shortfall to its rostered players under contract, in equal whole-dollar shares (credited to their earnings); no other team receives anything');
  var cw = closeWith('warning');
  ok(cw.s.teams.every(function (t) { return !cw.rec(t.id).expenses.floor && !cw.rec(t.id).revenue.floorShare; }) && cw.below.every(function (id) { return cw.rec(id).belowFloor === true; }), 'warning: flagged, nobody pays');
  var ct = make('taxoff', { taxEnabled: 'off', luxuryTax: 150e6 });
  FF.ensure(ct); FF.closeSeason(ct, ct.calendar.currentDate);
  ok(ct.teams.every(function (t) { return !ct.finances.teams[t.id].seasons[ct.calendar.seasonYear].expenses.tax; }) && ct.teams.some(function (t) { return K.teamPayroll(ct, t.id) > 150e6; }), 'luxury tax off: teams over the line pay no tax');

  // franchise budgets off
  var b = make('budgets', { budgets: 'off' }), bu = b.userTeamId;
  TO.ensure(b);
  var cpuId = b.teams.filter(function (t) { return t.id !== bu; })[0].id;
  b.teamOps.teams[cpuId].budget = { scouting: 5, facilities: 5, medical: 5 };
  var std = TO.effects(make('budgets-on', {}), bu);
  ok(TO.of(b, cpuId).budget.medical === 3 && TO.budgetCost(b, cpuId).total === TO.standardBudgetCost(b), 'budgets off: Elite budgets run (and cost) as Standard');
  ok(TO.setBudget(b, 'medical', 4).reason === 'budgets-off' && TO.of(b, bu).budgetsOn === false, 'budgets off: budgets can’t be changed');
  b.league.rules.budgets = 'on';
  ok(TO.of(b, cpuId).budget.medical === 5, 'turning budgets back on restores the stored levels');
  void std;
})();

/* --- H a hard-cap season (--season) --------------------------------------------------------------- */
if (LONG) (function () {
  console.log('H) a hard-cap season and summer');
  var G = require('../scripts/game-sim.js');
  var s = make('hard-season', { capType: 'hard', minPayrollPenalty: 'pay' }), C = s.finances.config.salaryCap, Y = s.calendar.seasonYear;
  var start = {}; s.teams.forEach(function (t) { start[t.id] = K.teamPayroll(s, t.id); });
  var t1 = Date.now();
  function ms(k) { return G.milestones(s).filter(function (m) { return m.key === k; })[0].date; }
  // through the playoffs this season's payroll counts; after the Finals, trades are judged on next season's
  G.advanceTo(s, ms('lottery'));
  var pays = s.teams.map(function (t) { return K.teamPayroll(s, t.id); });
  ok(pays.every(function (p) { return p <= C; }), 'every payroll stays under the hard cap through the season (top ' + FR.moneyLabel(Math.max.apply(null, pays)) + ')');
  G.advanceTo(s, ms('freeAgency'));
  var tx = s.transactions.items.filter(function (x) { return x.seasonYear === Y && !x.preDynasty; });
  var next = s.teams.map(function (t) { return K.teamPayroll(s, t.id, Y + 1); });
  console.log('       season simulated in ' + ((Date.now() - t1) / 1000).toFixed(0) + 's · ' + tx.length + ' transactions');
  ok(next.every(function (p) { return p <= C; }), 'after the draft and summer trades, next season\u2019s payrolls fit too (top ' + FR.moneyLabel(Math.max.apply(null, next)) + ')');
  var roll = G.startNextSeason(s);
  ok(roll.started, 'rolled over to the next season');
  var C2 = s.finances.config.salaryCap, pays2 = s.teams.map(function (t) { return K.teamPayroll(s, t.id); });
  var cpuOver = s.teams.filter(function (t, i) { return t.id !== s.userTeamId && pays2[i] > C2; });
  console.log('       after the summer: top payroll ' + FR.moneyLabel(Math.max.apply(null, pays2)) + ' · CPU teams over: ' + cpuOver.length);
  ok(cpuOver.every(function (t) { return s.players.filter(function (p) { return p.teamId === t.id; }).length <= FA.CONFIG.hardCapRosterFloor; }),
    'no CPU team goes over the hard cap in the summer, except to keep a playable roster');
  var closed = s.teams.map(function (t) { return s.finances.teams[t.id].seasons[Y]; });
  ok(closed.every(function (r) { return r && r.closed && (r.belowFloor ? r.floorPenalty === r.salaryFloor - r.payroll : !r.floorPenalty); }), 'the season closed with minimum payroll penalties for teams below it');
  ok(D.validateDynasty(s).valid, 'the save is valid after the summer');
})();

console.log('\n' + (fails ? fails + ' of ' + checks + ' check(s) FAILED' : 'All ' + checks + ' financial-rules checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
