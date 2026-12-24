#!/usr/bin/env node
/* Validates annual salary cap growth, financial presets, per-season rule records and the
   league economy over several played seasons (spec: scripts/financial-rules.js header,
   HDDynasty.applyCapGrowth / recordFinanceSeason, HDFranchiseFinance.capHistory, HDFreeAgency.cpuMoney / cpuLine).
     A growth model: fixed compounding and rounding, randomized inflation (seeded, inside the range),
       thresholds scaling or not, limits, invalid results refused
     B presets: every preset valid and recognized; a low-budget league scales everything it
       generates (contracts, maximums, the rookie scale, budgets, opening cash)
     C rollover pieces: applyCapGrowth idempotent, a scheduled cap wins, contracts untouched,
       news story, migrations 60 -> 61 and 61 -> 62, minimum payroll off; revenue sharing (zero-sum,
       50% of local revenue, small markets gain), luxury tax distribution, closing cash, projection
     B2 generated payrolls in the band (soft: none over the tax line; hard: under 97% of the cap;
        no cap and no tax: at most 120%); teams left under the minimum payroll are a NOTE
     D (default; --quick skips) several played seasons with 4% growth: the cap compounds, every
       season has its rule record and news story, signed contracts never move, payrolls track
       the cap (no runaway contract inflation), luxury tax payers stay a minority; franchises in the
       red are reported as NOTE lines (CPU spending ignores cash: a known gap, not judged here)
   Usage: node tools/validate-financial-seasons.js [seed] [--quick] [--seasons N]   (~4 min with 3 seasons)
*/
'use strict';
var QUICK = process.argv.indexOf('--quick') !== -1;
var NS = (function () { var i = process.argv.indexOf('--seasons'); return i !== -1 ? Number(process.argv[i + 1]) || 3 : 3; })();
var SEED = Number(process.argv.filter(function (a, i, all) { return /^\d+$/.test(a) && all[i - 1] !== '--seasons'; })[0]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'fs-check-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var FR = require('../scripts/financial-rules.js');
var CR = require('../data/contract-rules.js');
var K = require('../scripts/contracts.js');
var FF = require('../scripts/franchise-finance.js');
var TO = require('../scripts/team-ops.js');

var fails = 0, checks = 0, t0 = Date.now();
function ok(c, m) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function make(seed, rules) {
  return D.createDynasty({ leagueName: 'Fin Seasons', gmName: 'Fin GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'fs-' + seed,
    rules: Object.assign({}, D.DEFAULT_RULES, rules || {}) }, F);
}
var M = FR.moneyLabel;
function allSalaries(s, Y) {
  var out = [];
  Object.keys(s.contracts.contracts).forEach(function (id) {
    var c = s.contracts.contracts[id], y = K.yearFor(c, Y);
    if (c.status === 'active' && y) out.push({ c: c, salary: y.salary });
  });
  return out;
}

/* --- A growth model ------------------------------------------------------------------------------- */
console.log('A) growth model');
(function () {
  var r = Object.assign({}, FR.DEFAULTS, { capGrowthMode: 'fixed', capGrowthPct: 400 });
  var cap = r.salaryCap, cur = Object.assign({}, r), exact = true, intOk = true;
  for (var i = 0; i < 10; i++) {
    var g = FR.grow(cur, FR.growthRate(cur));
    var want = Math.round(cur.salaryCap * 1.04 / 1000) * 1000;
    if (g.values.salaryCap !== want) exact = false;
    Object.keys(g.values).forEach(function (k) { if (FR.MONEY.indexOf(k) !== -1 && !Number.isInteger(g.values[k])) intOk = false; });
    cur = Object.assign({}, cur, g.values);
  }
  ok(exact, 'fixed 4%: each season\u2019s cap = round(previous × 1.04) to the nearest $1,000 (10 seasons: ' + M(cap) + ' \u2192 ' + M(cur.salaryCap) + ')');
  ok(intOk, 'every grown amount is a whole number of dollars');
  ok(Math.abs(cur.luxuryTax / cur.salaryCap - r.luxuryTax / r.salaryCap) < 0.001 && Math.abs(cur.minPayroll / cur.salaryCap - r.minPayroll / r.salaryCap) < 0.001,
    'with scaling on, the tax line and minimum payroll keep their ratio to the cap (' + (cur.luxuryTax / cur.salaryCap).toFixed(3) + ', ' + (cur.minPayroll / cur.salaryCap).toFixed(3) + ')');
  ok(Math.abs(cur.minSalary / r.minSalary - cur.salaryCap / r.salaryCap) < 0.01, 'a fixed minimum salary grows with the cap (' + M(r.minSalary) + ' \u2192 ' + M(cur.minSalary) + ')');
  var off = FR.grow(Object.assign({}, r, { capGrowthScale: 'off' }), 400);
  ok(Object.keys(off.values).join() === 'salaryCap', 'scaling off: only the cap moves');
  var shrink = FR.grow(Object.assign({}, r, { capGrowthScale: 'off', luxuryTax: r.salaryCap, minPayroll: r.salaryCap }), -500);
  ok(shrink.ok && shrink.values.minPayroll === shrink.values.salaryCap && !shrink.values.luxuryTax, 'scaling off, cap falls: the minimum payroll is held at the cap; the tax line stays above it');
  var rr = Object.assign({}, FR.DEFAULTS, { capGrowthMode: 'random', capGrowthMin: -200, capGrowthMax: 600, capGrowthAvg: 200, capGrowthSd: 300 }), seen = {}, inside = true;
  var R = require('../scripts/random.js');
  for (var y = 0; y < 5000; y++) { var rate = FR.growthRate(rr, R.rng('t:' + y).next); seen[rate] = true; if (rate < -200 || rate > 600 || !Number.isInteger(rate)) inside = false; }
  ok(inside && seen[-200] && seen[600], 'random: whole hundredths inside [\u22122%, +6%], both ends reachable (' + Object.keys(seen).length + ' distinct rates in 5,000 draws)');
  ok(FR.growthRate(rr, R.rng('x').next) === FR.growthRate(rr, R.rng('x').next), 'random: the same seed draws the same rate');
  ok(FR.growthRate(FR.DEFAULTS) === 0 && FR.DEFAULTS.capGrowthMode === 'none', 'default: no growth');
  var hard = FR.grow(Object.assign({}, FR.DEFAULTS, { capType: 'hard', minSalaryMode: 'fixed', minSalary: 9000000, salaryCap: 140000000, capGrowthScale: 'off' }), -1000, 15);
  ok(!hard.ok && hard.errors && hard.errors.capType, 'a cut that would leave a hard cap unable to fit a minimum roster is refused (no change)');
  var v = FR.validate(Object.assign({}, FR.DEFAULTS, { capGrowthPct: 2500 })), v2 = FR.validate(Object.assign({}, FR.DEFAULTS, { capGrowthMin: 500, capGrowthMax: 100 }));
  ok(v.errors.capGrowthPct && v2.errors.capGrowthMax, 'invalid growth rates are refused (above +20%; a range whose top is below its bottom)');
})();

/* --- B presets -------------------------------------------------------------------------------------- */
console.log('B) presets');
var low;
(function () {
  ok(Object.keys(FR.PRESETS).every(function (k) { return !Object.keys(FR.validate(FR.PRESETS[k].values).errors).length && FR.presetOf(FR.PRESETS[k].values) === k; }),
    'every preset is valid and recognized (' + Object.keys(FR.PRESETS).join(', ') + ')');
  ok(FR.presetOf(FR.DEFAULTS) === 'standard' && FR.presetOf(Object.assign({}, FR.DEFAULTS, { maxRaise: 7 })) === 'custom', 'the new-dynasty defaults are the Standard preset; any change reads Custom');
  ok(FR.PRESETS.hard.values.capType === 'hard' && FR.PRESETS.uncapped.values.capType === 'none' && FR.PRESETS.uncapped.values.minPayrollEnabled === 'off', 'Hard Cap and Uncapped presets set their cap type (and Uncapped has no minimum payroll)');
  var std = make('std', FR.PRESETS.standard.values);
  low = make('low', FR.PRESETS.lowBudget.values);
  var k = low.finances.config.salaryCap / std.finances.config.salaryCap;
  var pay = function (s) { return s.teams.map(function (t) { return K.teamPayroll(s, t.id) / s.finances.config.salaryCap; }).reduce(function (a, b) { return a + b; }, 0) / s.teams.length; };
  ok(Math.abs(pay(low) - pay(std)) < 0.15, 'low budget: average opening payroll is the same share of the cap (' + pay(low).toFixed(2) + ' vs ' + pay(std).toFixed(2) + ' × cap)');
  var topLow = Math.max.apply(null, allSalaries(low, low.calendar.seasonYear).map(function (x) { return x.salary; }));
  var maxLow = FR.maximumFor(low.league.rules, 20, low.finances.config.salaryCap) * Math.pow(1 + FR.raise(low.league.rules), 4);
  ok(topLow <= maxLow, 'low budget: no contract above the league maximum plus its raises (top ' + M(topLow) + ', cap ' + M(low.finances.config.salaryCap) + ')');
  var u = low.userTeamId, us = std.userTeamId;
  var cashR = low.finances.teams[u].cash / std.finances.teams[us].cash;
  ok(Math.abs(cashR - k) < 0.02 * k + 1e-9 || Math.abs(low.finances.teams[u].cash / low.finances.config.salaryCap - std.finances.teams[us].cash / std.finances.config.salaryCap) < 0.6,
    'low budget: opening cash scales with the cap (' + M(low.finances.teams[u].cash) + ')');
  var bl = TO.budgetCost(low, u).total, bs = TO.budgetCost(std, us).total;
  ok(Math.abs(bl / bs - k) < 0.02 * k, 'low budget: franchise budget costs scale with the cap (' + M(bl) + ' vs ' + M(bs) + ')');
  ok(Math.abs(CR.rookieScale(1, low.finances.config.salaryCap) / CR.rookieScale(1, std.finances.config.salaryCap) - k) < 0.01, 'low budget: the rookie scale scales with the cap (No. 1 pick ' + M(CR.rookieScale(1, low.finances.config.salaryCap)) + ')');
  ok(FR.minimumFor(low.league.rules, 0, low.finances.config.salaryCap) === 48000, 'low budget: a $48K minimum salary');
  ok(D.validateDynasty(low).valid, 'a low-budget dynasty is valid');
})();

/* --- C rollover pieces ------------------------------------------------------------------------------- */
console.log('B2) generated payrolls stay in the band');
(function () {
  var over = 0, under = [], teams = 0;
  ['band-a', 'band-b', 'band-c'].forEach(function (sd) {
    var x = make(sd), c = x.finances.config;
    x.teams.forEach(function (t) { var p = K.teamPayroll(x, t.id); teams++; if (p > c.luxuryTax) over++; if (p < c.minPayroll) under.push(Math.round(p / 1e6)); });
  });
  ok(over === 0, 'soft cap: no generated payroll is over the luxury tax line (' + teams + ' teams, 3 leagues)');
  console.log('  NOTE generated payrolls under the minimum payroll (rosters of rookie-scale and minimum deals): ' + under.length + ' of ' + teams + (under.length ? ' ($' + under.join('M, $') + 'M)' : ''));
  var h = make('band-hard', { capType: 'hard', taxEnabled: 'off', minPayroll: 135000000 }), hc = h.finances.config.salaryCap;
  ok(h.teams.every(function (t) { return K.teamPayroll(h, t.id) <= hc * 0.97 + 1; }), 'hard cap: every generated payroll fits under 97% of the cap');
  var n = make('band-none', { capType: 'none', taxEnabled: 'off', minPayrollEnabled: 'off', minPayroll: 0 }), nc = n.finances.config.salaryCap;
  ok(n.teams.every(function (t) { return K.teamPayroll(n, t.id) <= nc * 1.2 + 1; }), 'no cap and no tax: every generated payroll is at most 120% of the cap');
})();

console.log('C) rollover pieces, migration, minimum payroll off');
(function () {
  var s = make('grow', { capGrowthMode: 'fixed', capGrowthPct: 500 }), Y0 = s.calendar.seasonYear;
  ok(s.league.financeHistory && s.league.financeHistory[Y0] && s.league.financeHistory[Y0].rules.capGrowthMode === 'fixed', 'a new dynasty records its first season\u2019s financial rules');
  var before = allSalaries(s, Y0 + 1).map(function (x) { return x.c.id + ':' + x.salary; }).join('|');
  s.calendar.seasonYear = Y0 + 1;
  var g = D.applyCapGrowth(s, Y0 + 1);
  ok(g.applied && g.to === 157500000 && s.finances.config.salaryCap === 157500000 && s.league.rules.salaryCap === 157500000, 'growth moves the cap in the rules and the season\u2019s finance config ($150M \u2192 ' + M(g.to) + ')');
  ok(s.finances.config.luxuryTax === 176400000 && s.finances.config.minPayroll === 99750000, 'and the thresholds by the same factor (tax line ' + M(s.finances.config.luxuryTax) + ', minimum ' + M(s.finances.config.minPayroll) + ')');
  ok(allSalaries(s, Y0 + 1).map(function (x) { return x.c.id + ':' + x.salary; }).join('|') === before, 'no signed contract changes');
  ok(D.applyCapGrowth(s, Y0 + 1).applied === false && s.finances.config.salaryCap === 157500000, 'once per season (a second call changes nothing)');
  var story = s.news.items.filter(function (n) { return n.eventKey === 'salary-cap-set:salary-cap:' + (Y0 + 1); });
  var N = require('../scripts/news.js'), shown = story.length ? (N.render ? N.render(s, story[0]) : story[0]) : null;
  ok(story.length === 1, 'one News Feed story for the new cap' + (shown && shown.headline ? ': \u201c' + shown.headline + '\u201d' : ''));
  ok(s.league.financeHistory[Y0 + 1].growth && s.league.financeHistory[Y0 + 1].growth.rate === 500, 'the season\u2019s record keeps the growth (from, to, rate)');
  // a cap scheduled for the season wins
  var s2 = make('sched', { capGrowthMode: 'fixed', capGrowthPct: 500 }), Y2 = s2.calendar.seasonYear;
  s2.league.pendingRules = { seasonYear: Y2 + 1, values: { salaryCap: 160000000 } };
  s2.calendar.seasonYear = Y2 + 1;
  var g2 = D.applyCapGrowth(s2, Y2 + 1);
  ok(!g2.applied && g2.reason === 'scheduled' && s2.finances.config.salaryCap === 150000000, 'a salary cap the user scheduled for the season wins: no growth on top');
  D.applyPendingRules(s2);
  ok(s2.finances.config.salaryCap === 160000000, 'and the scheduled cap then applies (' + M(s2.finances.config.salaryCap) + ')');
  // migration 60 -> 61
  var old = make('mig'); old.schemaVersion = 60;
  FR.KEYS_61.forEach(function (k2) { delete old.league.rules[k2]; });
  delete old.league.financeHistory; delete old.finances.config.minPayrollEnabled;
  var mig = D.migrate(old);
  ok(mig.schemaVersion === D.SCHEMA_VERSION && FR.KEYS_61.every(function (k2) { return mig.league.rules[k2] === FR.LEGACY[k2]; }), 'migration 60 \u2192 61: minimum payroll stays on, no cap growth');
  ok(mig.finances.config.minPayrollEnabled === true && mig.league.financeHistory[mig.calendar.seasonYear] && mig.league.financeHistory[mig.calendar.seasonYear].rules.salaryCap === mig.league.rules.salaryCap,
    'the season in progress gets its financial rule record');
  ok(D.validateDynasty(mig).valid, 'the migrated save is valid');
  // migration 61 -> 62: revenue sharing on for existing dynasties
  var o62 = make('mig62'); o62.schemaVersion = 61;
  FR.KEYS_62.forEach(function (k2) { delete o62.league.rules[k2]; delete o62.league.financeHistory[o62.calendar.seasonYear].rules[k2]; });
  delete o62.finances.config.revenueSharePct; delete o62.finances.config.taxDistribution;
  var m62 = D.migrate(o62);
  ok(m62.schemaVersion === D.SCHEMA_VERSION && m62.league.rules.revenueSharing === 'on' && m62.league.rules.revenueSharePct === 50 && m62.league.rules.taxDistribution === 'on' &&
    m62.finances.config.revenueSharePct === 50 && m62.finances.config.taxDistribution === true && m62.league.financeHistory[m62.calendar.seasonYear].rules.revenueSharePct === 50 && D.validateDynasty(m62).valid,
    'migration 61 \u2192 62: revenue sharing (50%) and the tax distribution turn on; the season\u2019s rule record gains them');

  // revenue sharing at the close: zero-sum, each pays its share of local revenue, the pool split equally
  function closeWith(rules) {
    var x = make('share', rules), Yx = x.calendar.seasonYear, k = x.finances.config.salaryCap / 141e6, before = {};
    FF.ensure(x);
    x.teams.forEach(function (t, i) {
      var r = x.finances.teams[t.id].seasons[Yx];
      r.paydays = 12;
      var add = { tickets: 30e6 + i * 3e6, concessions: 15e6 + i * 4e5, merchandise: 5e6 + i * 8e5, sponsorship: 14e6 + i * 1.6e6, broadcast: Math.round(75e6 * k) + 10e6 + i * 1e6, playoffs: i % 3 ? 0 : 9e6 };
      Object.keys(add).forEach(function (key) { r.revenue[key] = (r.revenue[key] || 0) + add[key]; x.finances.teams[t.id].cash += add[key]; });
    });
    x.teams.forEach(function (t) { before[t.id] = x.finances.teams[t.id].cash; });
    FF.closeSeason(x, x.calendar.currentDate);
    return { s: x, Y: Yx, before: before, rows: x.teams.map(function (t) { return x.finances.teams[t.id].seasons[Yx]; }) };
  }
  function tot(rows, side, key) { return rows.reduce(function (a, r) { return a + (r[side][key] || 0); }, 0); }
  var sh = closeWith({}), rs = sh.rows;
  var ins = rs.map(function (r) { return r.revenue.sharingIn || 0; });
  ok(tot(rs, 'revenue', 'sharingIn') === tot(rs, 'expenses', 'sharingOut') && tot(rs, 'revenue', 'sharingIn') > 0 && Math.max.apply(0, ins) - Math.min.apply(0, ins) <= 1,
    'revenue sharing is zero-sum: ' + M(tot(rs, 'expenses', 'sharingOut')) + ' paid in, split equally (shares within $1)');
  var natOk = rs.every(function (r) {
    var nat = Math.round(75e6 * sh.s.finances.config.salaryCap / 141e6), loc = r.revenue.tickets + r.revenue.concessions + r.revenue.merchandise + r.revenue.sponsorship + r.revenue.broadcast - nat;
    return r.localRevenue === loc && r.revenue.sharingIn - r.expenses.sharingOut === r.sharingNet && r.expenses.sharingOut === Math.round(loc * 0.5) && r.sharePct === 50;
  });
  ok(natOk, 'each team pays 50% of its local revenue (not the national deal, not the playoff gate)');
  var lo = rs.reduce(function (a, r) { return r.localRevenue < a.localRevenue ? r : a; }), hi = rs.reduce(function (a, r) { return r.localRevenue > a.localRevenue ? r : a; });
  ok(lo.sharingNet > 0 && hi.sharingNet < 0, 'the smallest local market comes out ahead (' + M(lo.sharingNet) + '), the biggest pays in (' + M(hi.sharingNet) + ')');
  var taxTot = rs.reduce(function (a, r) { return a + r.taxPaid; }, 0), recv = rs.filter(function (r) { return !r.taxPaid; });
  ok(taxTot === 0 ? tot(rs, 'revenue', 'taxShare') === 0 : tot(rs, 'revenue', 'taxShare') === taxTot && recv.every(function (r) { return r.taxShare > 0; }) && rs.every(function (r) { return !r.taxPaid || !r.taxShare; }),
    'the luxury tax (' + M(taxTot) + ', ' + (rs.length - recv.length) + ' payers) is split among the ' + recv.length + ' teams that paid none');
  ok(sh.s.teams.every(function (t, i) { var r = rs[i]; return r.closingCash === sh.before[t.id] - r.taxPaid - (r.floorPenalty || 0) - r.expenses.sharingOut + r.revenue.sharingIn + (r.revenue.taxShare || 0); }),
    'closing cash = cash before the close − tax − minimum payroll penalty − sharing paid + sharing received + tax share');
  var off2 = closeWith({ revenueSharing: 'off', taxDistribution: 'off' }).rows;
  ok(off2.every(function (r) { return !r.revenue.sharingIn && !r.expenses.sharingOut && !r.revenue.taxShare && r.sharePct === 0; }), 'revenue sharing and the tax distribution off: nothing moves');
  var nd = make('proj');
  FF.ensure(nd);
  var pj = FF.sharingProjection(nd, nd.userTeamId);
  ok(pj && pj.pct === 50 && typeof pj.net === 'number' && pj.net === pj['in'] + pj.taxShare - pj.out, 'the Finances tab projection uses the same plan on the books so far');
  // minimum payroll off
  var off = make('off', { minPayrollEnabled: 'off', minPayroll: 140000000, minPayrollPenalty: 'pay' }), Yo = off.calendar.seasonYear;
  FF.ensure(off);
  var st = FF.payrollStatus(off, off.userTeamId);
  ok(FF.salaryFloor(off) === null && st.salaryFloor === null && st.flags.indexOf('below-floor') === -1 && st.flags.indexOf('above-floor') === -1, 'minimum payroll off: no floor and no floor flag');
  FF.closeSeason(off, off.calendar.currentDate);
  ok(off.teams.every(function (t) { var r = off.finances.teams[t.id].seasons[Yo]; return !r.expenses.floor && r.belowFloor === false && r.floorMode === 'off'; }), 'minimum payroll off: nobody pays at the season\u2019s close');
  var hist = FF.capHistory(off);
  ok(hist.length && hist[0].seasonYear === Yo && hist[0].minPayrollOn === false && hist[0].source === 'rules', 'cap history lists the season from its rule record');

  // CPU money: cash and the owner's spending trait set how a CPU team spends
  var FA = require('../scripts/free-agency.js'), cm = make('money'), cpu = cm.teams.filter(function (t) { return t.id !== cm.userTeamId; })[0].id;
  FF.ensure(cm);
  var own = (cm.owners || []).filter(function (o) { return o.teamId === cpu; })[0], cpay = K.teamPayroll(cm, cpu), capv = cm.finances.config.salaryCap;
  var spv = own && own.traits && typeof own.traits.spending === 'number' ? own.traits.spending : 50;
  cm.finances.teams[cpu].cash = capv;
  var okState = FA.cpuMoney(cm, cpu) === 'ok';
  cm.finances.teams[cpu].cash = Math.floor(capv * (1 - spv / 100)) - 1;
  var tight = spv >= 100 || FA.cpuMoney(cm, cpu) === 'tight';
  cm.finances.teams[cpu].cash = -1;
  var red = FA.cpuMoney(cm, cpu) === 'red' && FA.cpuLine(cm, cpu) === Math.min(FA.cpuLine(cm), cpay);
  cm.finances.teams[cm.userTeamId].cash = -1;
  ok(okState && tight && red && FA.cpuMoney(cm, cm.userTeamId) === 'ok' && FA.cpuLine(cm, cm.userTeamId) === FA.cpuLine(cm),
    'CPU money: ok with cash, tight below cap \u00d7 (1 \u2212 owner spending), red below $0 (no salary added above the payroll); the user\u2019s team is never limited');
})();

/* --- D several played seasons ------------------------------------------------------------------------ */
if (!QUICK) (function () {
  console.log('D) ' + NS + ' played seasons with 4% annual growth');
  var G = require('../scripts/game-sim.js');
  var s = make('seasons', { capGrowthMode: 'fixed', capGrowthPct: 400 }), Y0 = s.calendar.seasonYear, t1 = Date.now();
  var caps = [s.finances.config.salaryCap], snaps = [], contractsOk = true, maxOk = true, compound = true;
  for (var n = 0; n < NS; n++) {
    var Y = s.calendar.seasonYear;
    var fin = G.milestones(s).filter(function (m) { return m.key === 'freeAgency'; })[0].date;
    G.advanceTo(s, fin);
    // contracts that run into next season, as signed
    var carry = allSalaries(s, Y + 1).map(function (x) { return x.c.id + ':' + x.salary; });
    var roll = G.startNextSeason(s);
    if (!roll.started) { ok(false, 'season ' + Y + ' rolled over'); return; }
    // the luxury tax is booked when the season closes (in the rollover)
    var paidTax = s.teams.filter(function (t) { var r = s.finances.teams[t.id].seasons[Y]; return r && r.taxPaid > 0; }).length;
    var Y1 = s.calendar.seasonYear, C1 = s.finances.config.salaryCap;
    if (C1 !== Math.round(caps[caps.length - 1] * 1.04 / 1000) * 1000) compound = false;
    caps.push(C1);
    var now = {}; allSalaries(s, Y1).forEach(function (x) { now[x.c.id] = x.salary; });
    carry.forEach(function (e) { var p = e.split(':'); if (now[p[0]] != null && String(now[p[0]]) !== p[1]) contractsOk = false; });
    var sal = allSalaries(s, Y1);
    sal.forEach(function (x) { if (x.salary > Math.max(FR.maximumFor(s.league.rules, 20, C1), x.c._max || 0) * 1.3) maxOk = false; });
    var pays = s.teams.map(function (t) { return K.teamPayroll(s, t.id); });
    var closed = s.teams.map(function (t) { return s.finances.teams[t.id].seasons[Y]; });
    snaps.push({ Y: Y, cap: caps[caps.length - 2], next: C1, avgPay: pays.reduce(function (a, b) { return a + b; }, 0) / pays.length / C1,
      top: Math.max.apply(null, sal.map(function (x) { return x.salary; })) / C1, taxPayers: paidTax,
      minCash: Math.min.apply(null, closed.map(function (r) { return r.closingCash; })) / caps[caps.length - 2],
      negative: closed.filter(function (r) { return r.closingCash < 0; }).length,
      story: s.news.items.some(function (x) { return x.eventKey === 'salary-cap-set:salary-cap:' + Y1; }), rec: !!(s.league.financeHistory[Y1] && s.league.financeHistory[Y1].rules && s.league.financeHistory[Y1].rules.salaryCap === C1) });
    var last = snaps[snaps.length - 1];
    console.log('       ' + Y + ' \u2192 ' + Y1 + ': cap ' + M(last.cap) + ' \u2192 ' + M(C1) + ' · avg payroll ' + last.avgPay.toFixed(2) + '× cap · top salary ' + (last.top * 100).toFixed(1) + '% of cap · tax payers ' + paidTax +
      ' · lowest closing cash ' + last.minCash.toFixed(2) + '× cap (' + last.negative + ' below $0) · ' + ((Date.now() - t1) / 1000).toFixed(0) + 's');
  }
  ok(compound, 'the cap compounds at 4% a season, rounded to $1,000 (' + caps.map(M).join(' \u2192 ') + ')');
  ok(snaps.every(function (x) { return x.story; }), 'every new season gets its salary cap story');
  ok(snaps.every(function (x) { return x.rec; }) && Object.keys(s.league.financeHistory).length >= NS + 1, 'every season has its financial rule record (' + Object.keys(s.league.financeHistory).length + ' seasons)');
  ok(contractsOk, 'no contract signed before a rollover changes salary when the cap grows');
  ok(maxOk, 'no salary far above the league maximum at the season\u2019s cap');
  ok(snaps.every(function (x) { return x.avgPay > 0.6 && x.avgPay < 1.35; }), 'league payroll tracks the cap: average ' + snaps.map(function (x) { return x.avgPay.toFixed(2); }).join(', ') + ' × cap (no runaway contract inflation)');
  ok(snaps.every(function (x) { return x.taxPayers <= Math.ceil(s.teams.length * 0.4); }), 'luxury tax payers stay a minority each season (' + snaps.map(function (x) { return x.taxPayers; }).join(', ') + ' of ' + s.teams.length + ')');
  // reported, not judged (a known gap in CPU financial behavior: CPU teams spend to the cap whatever their cash,
  // and never shed salary for money, so small markets at the cap and teams generated far over the tax line run
  // deficits; see PROJECT_CONTEXT §6.1)
  console.log('  NOTE franchises with negative cash at season end: ' + snaps.map(function (x) { return x.negative; }).join(', ') + ' of ' + s.teams.length);
  s.teams.forEach(function (t) {
    var r = s.finances.teams[t.id], last = r.seasons[snaps[snaps.length - 1].Y];
    if (last && last.closingCash < 0) console.log('  NOTE ' + t.fullName + ' (' + t.marketSize + ' market) closed ' + snaps[snaps.length - 1].Y + ' at ' + M(last.closingCash) + ': payroll ' + M(last.payroll) + ', tax paid ' + M(last.taxPaid || 0));
  });
  var h = FF.capHistory(s);
  ok(h.length >= NS + 1 && h.slice(0, NS).every(function (r) { return r.growth && r.growth.rate === 400; }), 'cap history shows each season\u2019s growth');
  ok(D.validateDynasty(s).valid, 'the save is valid after ' + NS + ' seasons');
})();

console.log('\n' + (fails ? fails + ' of ' + checks + ' check(s) FAILED' : 'All ' + checks + ' financial-seasons checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
