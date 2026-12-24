#!/usr/bin/env node
/* Validates randomized inflation and the annual growth modes (spec: scripts/financial-rules.js header,
   HDDynasty.applyCapGrowth, HDFranchiseFinance.capHistory / inflationStatus, HDTrades capGrowth).
     A model: disabled, constant (sd 0), min = max, a truncated normal inside its bounds (mean and spread
       near the settings, deterministic per seed), deflation, compounding from the previous season (not
       the inaugural cap), presets, validation (min > max, average outside the range, negative sd,
       non-finite), warnings, the projection (estimate only, no mutation), legacy mean / spread
     B rollovers without games (one league-wide rate a season): thresholds scale (tax line, minimum
       payroll, fixed minimum / maximum salary; a share-of-cap maximum follows the cap once, not twice),
       contracts, cash and past seasons never move, ticket prices follow the cap, budgets and revenue
       read the new cap, applyCapGrowth once per season (save / load / reopen), news once a season with
       a milestone only when the records support it, history rows (rate, before / after, index, mode),
       deflation under a hard cap (nobody released; over-cap teams flagged), uncapped and small leagues,
       inflation off keeps today's values
     C migration 62 -> 63 (a random range keeps its mean and spread; fixed / none unchanged), save / load
     D AI: trades weigh a future salary against the cap expected then (no future draw known)
     E long runs: 10, 25, 50, 100 seasons per preset at rule level: whole dollars, inside the limits,
       ratios kept, no NaN
   Usage: node tools/validate-inflation.js [seed]   (~20 s)
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'inf-check-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var FR = require('../scripts/financial-rules.js');
var K = require('../scripts/contracts.js');
var FF = require('../scripts/franchise-finance.js');
var TO = require('../scripts/team-ops.js');
var R = require('../scripts/random.js');
var N = require('../scripts/news.js');

var fails = 0, checks = 0, t0 = Date.now(), M = FR.moneyLabel;
function ok(c, m) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function make(seed, rules) {
  return D.createDynasty({ leagueName: 'Inflation Check', gmName: 'Inflation GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'inf-' + seed + '-' + SEED,
    rules: Object.assign({}, D.DEFAULT_RULES, rules || {}) }, F);
}
function rules(x) { return Object.assign({}, FR.DEFAULTS, x || {}); }
function draws(r, n, tag) { var out = []; for (var i = 0; i < n; i++) out.push(FR.growthRate(r, R.rng((tag || 'd') + ':' + i).next)); return out; }
function mean(a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; }
function sd(a) { var m = mean(a); return Math.sqrt(a.reduce(function (x, y) { return x + (y - m) * (y - m); }, 0) / a.length); }
function salaries(s, Y) { var o = {}; Object.keys(s.contracts.contracts).forEach(function (id) { var c = s.contracts.contracts[id], y = K.yearFor(c, Y); if (c.status === 'active' && y) o[id] = y.salary + '/' + y.capHit + '/' + K.guaranteedFor(y); }); return JSON.stringify(o); }
// a season boundary without games: the calendar moves on, the cap grows, the season's rules are recorded
function roll(s) {
  var Y = s.calendar.seasonYear + 1;
  s.calendar.seasonYear = Y;
  var g = D.applyCapGrowth(s, Y);
  if (s.finances) s.finances.seasonYear = Y;
  D.applyPendingRules(s);
  D.recordFinanceSeason(s, Y);
  return g;
}
function story(s, Y) { return (s.news.items || []).filter(function (n) { return n.eventKey === 'salary-cap-set:salary-cap:' + Y; }); }
function shown(s, n) { return N.render ? N.render(s, n) : n; }

/* --- A model ------------------------------------------------------------------------------------------ */
console.log('A) model');
(function () {
  ok(FR.DEFAULTS.capGrowthMode === 'none' && FR.DEFAULTS.capGrowthMin === 0 && FR.DEFAULTS.capGrowthMax === 0 && FR.DEFAULTS.capGrowthAvg === 0 && FR.DEFAULTS.capGrowthSd === 0,
    'off by default, with 0% minimum, maximum, average and standard deviation');
  ok(draws(rules(), 50).every(function (x) { return x === 0; }), 'disabled: no growth');
  var c = rules({ capGrowthMode: 'random', capGrowthMin: -200, capGrowthMax: 600, capGrowthAvg: 420, capGrowthSd: 0 });
  ok(draws(c, 200).every(function (x) { return x === 420; }), 'standard deviation 0: a constant rate equal to the average (+4.2%)');
  var e = rules({ capGrowthMode: 'random', capGrowthMin: 300, capGrowthMax: 300, capGrowthAvg: 300, capGrowthSd: 250 });
  ok(draws(e, 200).every(function (x) { return x === 300; }), 'minimum = maximum: that fixed rate (+3%)');
  Object.keys(FR.INFLATION_PRESETS).forEach(function (id) {
    var p = FR.INFLATION_PRESETS[id].values, r = rules(p), xs = draws(r, 20000, id);
    var inside = xs.every(function (x) { return Number.isInteger(x) && x >= p.capGrowthMin && x <= p.capGrowthMax; });
    var m = mean(xs), s = sd(xs);
    var near = p.capGrowthMode === 'none' ? m === 0 : Math.abs(m - p.capGrowthAvg) <= Math.max(15, p.capGrowthSd * 0.1) && s <= p.capGrowthSd * 1.02 && s >= p.capGrowthSd * 0.6;
    ok(inside && near, id + ': 20,000 draws in [' + FR.signedPct(p.capGrowthMin) + ', ' + FR.signedPct(p.capGrowthMax) + '], mean ' + FR.signedPct(Math.round(m)) + ' (target ' + FR.signedPct(p.capGrowthAvg) + '), spread ' + (s / 100).toFixed(2) + '% (setting ' + (p.capGrowthSd / 100).toFixed(2) + '%; the bounds trim it)');
    ok(FR.inflationPresetOf(r) === id, id + ': recognized by inflationPresetOf');
  });
  var v = rules(FR.INFLATION_PRESETS.volatile.values), neg = draws(v, 5000, 'neg').filter(function (x) { return x < 0; }).length;
  ok(neg > 0 && neg < 2500, 'Volatile Economy draws deflation some seasons (' + neg + ' of 5,000)');
  ok(FR.growthRate(v, R.rng('same').next) === FR.growthRate(v, R.rng('same').next), 'the same seed draws the same rate');
  // compounding from the previous season
  var cur = rules({ capGrowthMode: 'fixed', capGrowthPct: 400 }), exact = true;
  for (var i = 0; i < 5; i++) { var g = FR.grow(cur, 400); if (g.values.salaryCap !== FR.roundMoney(cur.salaryCap * 1.04)) exact = false; cur = Object.assign({}, cur, g.values); }
  ok(exact && cur.salaryCap > 182000000 && cur.salaryCap < 183000000, 'compounds from each previous season: $150M at +4% for 5 seasons = ' + M(cur.salaryCap) + ' (not $180M from the inaugural cap)');
  ok(FR.grow(rules(), 400).values.salaryCap === 156000000, 'the spec example: $150,000,000 at 4% = $156,000,000');
  var d = FR.grow(rules({ minSalaryMode: 'fixed', maxSalaryMode: 'fixed' }), -180);
  ok(d.ok && d.values.salaryCap === FR.roundMoney(150000000 * 0.982) && d.values.minSalary < FR.DEFAULTS.minSalary && d.values.maxSalary < FR.DEFAULTS.maxSalary && d.values.luxuryTax < FR.DEFAULTS.luxuryTax,
    'deflation (−1.8%) lowers the cap, tax line, minimum payroll and fixed minimum / maximum salary (' + M(d.values.salaryCap) + ')');
  var pct = FR.grow(rules({ maxSalaryMode: 'pct', maxSalaryPct: 35 }), 600);
  ok(pct.values.maxSalary === undefined && FR.maximumFor(Object.assign({}, rules(), pct.values), 0, pct.values.salaryCap) === Math.round(pct.values.salaryCap * 0.35),
    'a maximum set as 35% of the cap is recalculated from the new cap, never inflated a second time (' + M(FR.maximumFor(rules(), 0)) + ' → ' + M(Math.round(pct.values.salaryCap * 0.35)) + ')');
  // validation
  function err(x) { return FR.validate(rules(x)).errors; }
  ok(err({ capGrowthMode: 'random', capGrowthMin: 500, capGrowthMax: 100, capGrowthAvg: 300 }).capGrowthMax, 'refused: minimum above maximum');
  ok(err({ capGrowthMode: 'random', capGrowthMin: 100, capGrowthMax: 400, capGrowthAvg: 500, capGrowthSd: 50 }).capGrowthAvg, 'refused: average outside the range');
  ok(err({ capGrowthSd: -10 }).capGrowthSd, 'refused: a negative standard deviation');
  ok(err({ capGrowthAvg: 'abc' }).capGrowthAvg && err({ capGrowthMin: Infinity }).capGrowthMin && err({ capGrowthSd: NaN }).capGrowthSd, 'refused: non-numeric and non-finite values');
  ok(err({ capGrowthMin: -10000 }).capGrowthMin && err({ capGrowthMode: 'fixed', capGrowthPct: -10000 }).capGrowthPct, 'refused: −100% or lower (the range stops at −10%)');
  ok(!Object.keys(err(Object.assign({ capGrowthMode: 'random' }, { capGrowthMin: -500, capGrowthMax: 0, capGrowthAvg: -250, capGrowthSd: 100 }))).length, 'allowed: zero and negative inflation (−5% to 0%, around −2.5%)');
  ok(Object.keys(err({ capGrowthMode: 'random', capGrowthMin: 150, capGrowthMax: 275, capGrowthAvg: 225, capGrowthSd: 33 })).length === 0, 'decimal percentages (1.5%, 2.75%, 2.25%, 0.33%) are accepted in hundredths');
  var w = FR.warnings(rules(FR.INFLATION_PRESETS.rapid.values));
  ok(w.some(function (t) { return /limit/.test(t); }), 'extreme settings are warned about (Rapid Growth: ' + w.filter(function (t) { return /limit/.test(t); })[0] + ')');
  ok(FR.warnings(rules({ capGrowthMode: 'random', capGrowthMin: 0, capGrowthMax: 1000, capGrowthAvg: 100, capGrowthSd: 300 })).some(function (t) { return /centred/.test(t); }), 'an off-centre average warns that the observed average will drift');
  // projection
  var base = rules(FR.INFLATION_PRESETS.stable.values), snap = JSON.stringify(base);
  var p = [5, 10, 20, 25, 50].map(function (n) { return FR.project(base, n); });
  ok(JSON.stringify(base) === snap, 'projection changes nothing');
  ok(p.every(function (x, i) { return i === 0 || x.salaryCap > p[i - 1].salaryCap; }) && Math.abs(p[1].salaryCap / 150000000 - Math.pow(1.025, 10)) < 0.001,
    'projection at the average: cap after 5 / 10 / 20 / 25 / 50 seasons ' + p.map(function (x) { return M(x.salaryCap); }).join(', '));
  ok(p.every(function (x) { return x.luxuryTax > x.salaryCap && x.minPayroll < x.salaryCap && x.minSalary > 0 && x.maxSalary > x.minSalary; }), 'projection covers the tax line, minimum payroll, minimum and maximum salary');
  ok(FR.expectedRate(rules({ capGrowthMode: 'fixed', capGrowthPct: 300 })) === 300 && FR.expectedRate(base) === 250 && FR.expectedRate(rules()) === 0, 'expected rate: the fixed rate, the inflation average, or 0');
  ok(FR.legacyAvg({ capGrowthMin: 0, capGrowthMax: 500 }) === 250 && FR.legacySd({ capGrowthMin: 0, capGrowthMax: 500 }) === 144, 'legacy uniform range [0%, 5%] → average 2.5%, deviation 1.44% (same mean and spread)');
  ok(FR.moneyLabel(1.5e12) === '$1.5T' && FR.moneyLabel(2.25e9) === '$2.25B' && FR.moneyLabel(156300000) === '$156.3M', 'money labels in millions, billions and trillions');
  ok(FR.presetOf(rules(FR.INFLATION_PRESETS.moderate.values)) === 'standard', 'inflation settings don’t change which financial environment the rules match');
})();

/* --- B rollovers without games -------------------------------------------------------------------- */
console.log('B) rollovers');
(function () {
  var s = make('roll', Object.assign({ minSalaryMode: 'fixed' }, FR.INFLATION_PRESETS.moderate.values)), Y0 = s.calendar.seasonYear;
  var cash0 = {}, price0 = {}, seas0 = JSON.stringify(s.finances.teams[s.userTeamId].seasons);
  s.teams.forEach(function (t) { cash0[t.id] = s.finances.teams[t.id].cash; price0[t.id] = s.finances.teams[t.id].ticketPrice; });
  var cfg0 = Object.assign({}, s.finances.config), range0 = FF.ticketRange(s), staff0 = TO.standardBudgetCost(s);
  var signed = salaries(s, Y0 + 1), hist0 = JSON.stringify(s.league.financeHistory[Y0]);
  var g = roll(s), Y1 = Y0 + 1, f = g.to / g.from;
  ok(g.applied && g.rate >= 0 && g.rate <= 700 && g.to === FR.roundMoney(150000000 * (1 + g.rate / 10000)), 'one league-wide rate drawn inside the range (' + FR.signedPct(g.rate) + '): ' + M(g.from) + ' → ' + M(g.to));
  ok(s.finances.config.salaryCap === g.to && s.league.rules.salaryCap === g.to, 'the new cap is in the rules and the season’s finance config');
  ok(Math.abs(s.finances.config.luxuryTax / cfg0.luxuryTax - f) < 0.001 && Math.abs(s.finances.config.minPayroll / cfg0.minPayroll - f) < 0.001 && Math.abs(s.league.rules.minSalary / FR.DEFAULTS.minSalary - f) < 0.002,
    'the tax line, minimum payroll and fixed minimum salary move by the same factor (×' + f.toFixed(4) + ')');
  ok(salaries(s, Y1) === signed, 'no signed contract changes: salaries, cap hits and guarantees as signed');
  ok(s.teams.every(function (t) { return s.finances.teams[t.id].cash === cash0[t.id]; }), 'accumulated franchise cash is not inflated');
  ok(JSON.stringify(s.league.financeHistory[Y0]) === hist0 && JSON.stringify(s.finances.teams[s.userTeamId].seasons) === seas0, 'completed seasons’ records and books don’t change');
  var r1 = FF.ticketRange(s);
  ok(Math.abs(r1.max / range0.max - f) < 0.01 && s.teams.every(function (t) { var p = s.finances.teams[t.id].ticketPrice; return Math.abs(p - Math.min(r1.max, Math.max(r1.min, Math.round(price0[t.id] * f)))) <= 1; }),
    'ticket prices and their range follow the cap (attendance, capacity and hype don’t)');
  var staff1 = TO.standardBudgetCost(s);
  ok(staff0 > 0 && Math.abs(staff1 / staff0 - f) < 0.01, 'franchise budget costs read the new cap: Standard budgets ' + M(staff0) + ' → ' + M(staff1) + ' (×' + (staff1 / staff0).toFixed(4) + '); staff already under contract keep their salaries');
  var again = D.applyCapGrowth(s, Y1);
  var loaded = D.migrate(JSON.parse(JSON.stringify(s)));
  ok(!again.applied && s.finances.config.salaryCap === g.to && D.applyCapGrowth(loaded, Y1).applied === false && loaded.finances.config.salaryCap === g.to, 'applied once per season: a second call, or a saved and reloaded dynasty, changes nothing');
  ok(story(s, Y1).length === 1, 'one announcement: “' + shown(s, story(s, Y1)[0]).headline + '”');
  ok(/rise|fall/.test(shown(s, story(s, Y1)[0]).body) && /from \$150M to/.test(shown(s, story(s, Y1)[0]).body), 'the body gives the old and new cap: “' + shown(s, story(s, Y1)[0]).body.slice(0, 120) + '…”');
  var h = FF.capHistory(s), cur = h[0];
  ok(cur.seasonYear === Y1 && cur.growth && cur.growth.rate === g.rate && cur.growth.from === g.from && cur.salaryCap === g.to && Math.abs(cur.index - f) < 1e-9 && cur.mode === 'random' && cur.minSalary > 0 && cur.maxSalary > 0,
    'history: season, official rate, cap before and after, tax line, minimum payroll, minimum / maximum salary, index ' + cur.index.toFixed(4) + ', mode');
  for (var k = 0; k < 8; k++) roll(s);
  var hh = FF.capHistory(s), prod = 1;
  hh.slice().reverse().forEach(function (r) { if (r.growth) prod *= r.growth.to / r.growth.from; });
  ok(hh.length === 10 && Math.abs(hh[0].index - prod) < 1e-9 && Math.abs(hh[0].index - hh[0].salaryCap / 150000000) < 1e-9, 'after 9 seasons the index compounds every season’s growth (' + hh[0].index.toFixed(3) + '; cap ' + M(hh[0].salaryCap) + ')');
  var st = FF.inflationStatus(s);
  ok(st.current === hh[0].growth.rate && st.previous === hh[1].growth.rate && st.index === hh[0].index, 'Settings status: this season ' + FR.signedPct(st.current) + ', last season ' + FR.signedPct(st.previous) + ', since inception ' + FR.signedPct(Math.round((st.index - 1) * 10000)));
  ok(hh.every(function (r) { return r.seasonYear === Y0 || story(s, r.seasonYear).length === 1; }), 'every season has exactly one announcement (no daily inflation news)');
  // milestone: only when the records support it
  var m = make('mile', { capGrowthMode: 'fixed', capGrowthPct: 2000 }), years = [];
  for (var j = 0; j < 4; j++) { var gg = roll(m); years.push({ Y: m.calendar.seasonYear, from: gg.from, to: gg.to }); }
  // +20% a season from $150M: $180M, $216M (passes $200M), $259.2M, $311.04M (passes $300M)
  var miles = years.filter(function (y) { return /for the first time/.test(shown(m, story(m, y.Y)[0]).headline); });
  ok(miles.length === 2 && miles.every(function (y) { var mk = Math.floor(y.to / 1e8) * 1e8; return y.from < mk && y.to >= mk; }), 'a milestone only in a season that passes a round amount no earlier season reached (2 of 4): ' + miles.map(function (y) { return '“' + shown(m, story(m, y.Y)[0]).headline + '”'; }).join(' '));
  var dn = make('dn', { capGrowthMode: 'fixed', capGrowthPct: 1000 }); roll(dn); roll(dn); dn.league.rules.capGrowthPct = -1000; roll(dn); dn.league.rules.capGrowthPct = 1000; var back = roll(dn);
  ok(!/for the first time/.test(shown(dn, story(dn, dn.calendar.seasonYear)[0]).headline), 'no milestone for climbing back past an amount already reached (' + M(back.from) + ' → ' + M(back.to) + ')');
  // turning inflation off keeps today's values
  var off = make('off', FR.INFLATION_PRESETS.rapid.values); roll(off); roll(off);
  var capNow = off.league.rules.salaryCap;
  off.league.rules.capGrowthMode = 'none';
  var g3 = roll(off);
  ok(!g3.applied && g3.reason === 'none' && off.league.rules.salaryCap === capNow && capNow > 150000000, 'turning inflation off keeps today’s cap (' + M(capNow) + '), not the inaugural one');
  // deflation under a hard cap
  var hc = make('hard', { capType: 'hard', taxEnabled: 'off', minPayroll: 120000000, capGrowthMode: 'fixed', capGrowthPct: -800 }), Yh = hc.calendar.seasonYear, before = salaries(hc, Yh + 1), roster = hc.players.filter(function (p) { return p.teamId; }).length;
  var gh = roll(hc);
  var over = hc.teams.filter(function (t) { return K.teamPayroll(hc, t.id) > hc.finances.config.salaryCap; });
  var flag = over.length ? FF.payrollStatus(hc, over[0].id).flags.indexOf('over-hard-cap') !== -1 : true;
  ok(gh.applied && salaries(hc, Yh + 1) === before && hc.players.filter(function (p) { return p.teamId; }).length === roster && flag,
    'deflation of −8% under a hard cap: ' + over.length + ' teams over ' + M(gh.to) + ' keep every contract and player, flagged over the hard cap');
  var Cap = FR.capFit(hc.league.rules, hc.finances.config.salaryCap, hc.finances.config.salaryCap + 1000000, 1000000, {});
  ok(!Cap.ok && Cap.reason === 'hard-cap', 'a team over the hard cap can’t add salary (the existing capFit rule)');
  // uncapped and small leagues
  var un = make('none', Object.assign({}, FR.PRESETS.uncapped.values, { capGrowthMode: 'fixed', capGrowthPct: 300 }));
  var gu = roll(un);
  ok(gu.applied && un.league.rules.capType === 'none' && un.league.rules.minPayrollEnabled === 'off' && un.finances.config.salaryCap === gu.to, 'uncapped: the salary reference grows; no cap or minimum payroll gets switched on');
  var sm = make('small', Object.assign({}, FR.PRESETS.lowBudget.values, FR.INFLATION_PRESETS.stable.values));
  var gs = roll(sm);
  ok(gs.applied && gs.to > 6000000 && gs.to < 6300000 && sm.league.rules.taxEnabled === 'on', 'a $6M league inflates in proportion (' + M(gs.from) + ' → ' + M(gs.to) + ')');
  var tx = make('notax', { taxEnabled: 'off', capGrowthMode: 'fixed', capGrowthPct: 500 }); roll(tx);
  ok(tx.league.rules.taxEnabled === 'off', 'a disabled luxury tax stays off');
})();

/* --- C migration ------------------------------------------------------------------------------------- */
console.log('C) migration 62 -> 63');
(function () {
  var s = make('mig'); s.schemaVersion = 62;
  s.league.rules.capGrowthMode = 'random'; s.league.rules.capGrowthMin = -100; s.league.rules.capGrowthMax = 500;
  delete s.league.rules.capGrowthAvg; delete s.league.rules.capGrowthSd;
  var Y = s.calendar.seasonYear; delete s.league.financeHistory[Y].rules.capGrowthAvg; delete s.league.financeHistory[Y].rules.capGrowthSd;
  var cap = s.league.rules.salaryCap, m = D.migrate(s);
  ok(m.schemaVersion === D.SCHEMA_VERSION && m.league.rules.capGrowthAvg === 200 && m.league.rules.capGrowthSd === 173, 'a random range [−1%, +5%] keeps its mean (+2%) and spread (1.73%)');
  ok(m.league.rules.salaryCap === cap && Number.isInteger(m.league.financeHistory[Y].rules.capGrowthAvg) && Number.isInteger(m.league.financeHistory[Y].rules.capGrowthSd), 'the cap is unchanged; the season’s record gains the keys');
  ok(D.validateRules(m.league.rules).valid, 'the migrated rules validate');
  var f = make('mig2', { capGrowthMode: 'fixed', capGrowthPct: 350 }); f.schemaVersion = 62; delete f.league.rules.capGrowthAvg; delete f.league.rules.capGrowthSd;
  var mf = D.migrate(f);
  ok(mf.league.rules.capGrowthMode === 'fixed' && mf.league.rules.capGrowthPct === 350, 'fixed growth is unchanged');
  var rt = D.migrate(JSON.parse(JSON.stringify(make('rt', FR.INFLATION_PRESETS.volatile.values))));
  ok(FR.inflationPresetOf(rt.league.rules) === 'volatile', 'settings survive a save / load round trip');
  var old = FR.validate(Object.assign({}, FR.DEFAULTS, { capGrowthMode: 'random', capGrowthMin: 0, capGrowthMax: 400, capGrowthAvg: undefined, capGrowthSd: undefined }));
  ok(old.values.capGrowthAvg === 200 && old.values.capGrowthSd === 115, 'an old preset or import without the new keys keeps its range’s mean and spread');
})();

/* --- D AI ---------------------------------------------------------------------------------------------- */
console.log('D) AI');
(function () {
  var T = require('../scripts/trades.js');
  var a = make('ai'), b = make('ai', FR.INFLATION_PRESETS.rapid.values), c = make('ai', { capGrowthMode: 'fixed', capGrowthPct: -500 });
  var ctx = T._context || T.context;
  var Ca = ctx(a), Cb = ctx(b), Cc = ctx(c);
  ok(Ca.capGrowth === 1 && Math.abs(Cb.capGrowth - 1.03) < 1e-9 && Math.abs(Cc.capGrowth - 0.95) < 1e-9, 'trade valuation plans prudently on the expected rate: none ×1, Rapid Growth ×1.03 (half its +6% average), −5% deflation ×0.95 (all of it)');
  ok(Cb.capAt(3) > Cb.capAt(0) && Cc.capAt(3) < Cc.capAt(0), 'a salary 3 seasons out is weighed against a bigger cap under inflation, a smaller one under deflation');
  // the same long contract costs less in value terms under inflation than under deflation
  var p = b.players.filter(function (x) { var k = K.activeContract(b, x.id); return k && x.teamId && k.years.filter(function (y) { return y.seasonYear > Cb.baseYear; }).length >= 3; })[0];
  ok(!!p, 'a player with 3+ seasons left on his contract to value' + (p ? ' (' + p.id + ')' : ''));
  if (p) {
    var R2 = function (sv) { return sv.players.filter(function (x) { return x.teamId === p.teamId; }); };
    var vb = T.playerValue(b, p, T.teamCtx(b, p.teamId, Cb, R2(b)), Cb), vc = T.playerValue(c, c.players.filter(function (x) { return x.id === p.id; })[0], T.teamCtx(c, p.teamId, Cc, R2(c)), Cc);
    ok(vb.cost < vc.cost, 'his remaining seasons cost less against a growing cap than a shrinking one (' + vb.cost.toFixed(3) + ' vs ' + vc.cost.toFixed(3) + ')');
  }
  ok(b.league.capGrowthYear !== b.calendar.seasonYear + 1 && !(b.league.financeHistory[b.calendar.seasonYear + 1]), 'planning reads the settings only: no future season’s rate is drawn early');
})();

/* --- E long runs --------------------------------------------------------------------------------------- */
console.log('E) long runs (rule level)');
(function () {
  [10, 25, 50, 100].forEach(function (n) {
    var lines = [];
    var good = Object.keys(FR.INFLATION_PRESETS).every(function (id) {
      var r = rules(Object.assign({ minSalaryMode: 'fixed', maxSalaryMode: 'pct' }, FR.INFLATION_PRESETS[id].values)), ok1 = true, capped = false;
      for (var y = 1; y <= n; y++) {
        var rate = FR.growthRate(r, R.rng('long:' + id + ':' + y).next), g = FR.grow(r, rate);
        if (!g.ok) { ok1 = false; break; }
        r = Object.assign({}, r, g.values);
        FR.MONEY.forEach(function (k) { if (!Number.isSafeInteger(r[k]) || r[k] < 0) ok1 = false; });
        if (r.salaryCap > FR.LIMITS.salaryCap.max || r.luxuryTax < r.salaryCap || r.minPayroll > r.salaryCap) ok1 = false;
        if (r.salaryCap === FR.LIMITS.salaryCap.max) capped = true;
        if (Math.abs(r.minSalary / r.salaryCap - FR.DEFAULTS.minSalary / FR.DEFAULTS.salaryCap) > 0.0002) ok1 = false;
      }
      lines.push(id + ' ' + M(r.salaryCap) + (capped ? ' (at the limit)' : ''));
      return ok1;
    });
    ok(good, n + ' seasons: whole safe dollars, tax line ≥ cap ≥ minimum payroll, minimum salary keeps its share of the cap · ' + lines.join(', '));
  });
})();

console.log('');
console.log(fails ? fails + ' of ' + checks + ' check(s) FAILED (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)' : 'All ' + checks + ' inflation checks passed (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
