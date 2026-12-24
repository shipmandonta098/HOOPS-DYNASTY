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
   Usage: node tools/validate-financial-rules.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'fr-check-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var FR = require('../scripts/financial-rules.js');
var CR = require('../data/contract-rules.js');
var FIN = require('../scripts/finance.js');
var K = require('../scripts/contracts.js');
var FA = require('../scripts/free-agency.js');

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
  ok(FR.NEW_KEYS.every(function (k) { return r[k] === FR.LEGACY[k]; }), 'every new rule gets the legacy value (progressive tax, 0.82% minimum, maximum by experience)');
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

console.log('\n' + (fails ? fails + ' of ' + checks + ' check(s) FAILED' : 'All ' + checks + ' financial-rules checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
