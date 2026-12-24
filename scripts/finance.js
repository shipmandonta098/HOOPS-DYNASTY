/* ==========================================================================
   HOOPS DYNASTY — finance configuration and calculations
   League-wide thresholds (salary cap, luxury tax) are configuration stored
   in each dynasty save (finances.config) so future seasons can grow them.

   Team payroll is DERIVED from player contracts: the cap charges in
   save.contracts (scripts/contracts.js, the single source), passed in as
   a number. Without contract data payroll is null ("unavailable") rather
   than an invented figure.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDFinance = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // taxMode 'flat': (payroll − threshold) × taxRate; 'progressive': the brackets below.
  // A season's values come from the league's Financial Rules (HDFinancialRules.financeConfig);
  // a config without taxMode (saves before schema 59) is progressive.
  var DEFAULT_CONFIG = Object.freeze({
    currency: 'USD',
    salaryCap: 141000000,
    luxuryTax: 171300000,
    taxMode: 'progressive',
    taxRate: 1.5,
    // Incremental tax: rate per $1 over the line, for each $5M bracket;
    // brackets past the table add 0.5 each.
    taxBracketSize: 5000000,
    taxRates: [1.5, 1.75, 2.5, 3.25]
  });

  // overrides: HDFinancialRules.financeConfig (cap, threshold, tax method, plus taxEnabled, capType,
  // minPayroll and minPayrollPenalty from schema 60, minPayrollEnabled from 61, revenueSharePct / taxDistribution from 62 (missing: no sharing); a config without taxEnabled taxes as before)
  function initFinances(seasonYear, overrides) {
    var config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    if (overrides) ['salaryCap', 'luxuryTax', 'taxMode', 'taxRate', 'taxBracketSize', 'taxRates', 'taxEnabled', 'capType', 'minPayroll', 'minPayrollPenalty', 'minPayrollEnabled', 'revenueSharePct', 'taxDistribution'].forEach(function (k) { if (overrides[k] !== undefined) config[k] = overrides[k]; });
    return {
      seasonYear: seasonYear,
      config: config,
      // Per-team ledgers (revenue, expenses...) land here later.
      teams: {}
    };
  }

  // Sum of active contract salaries; null when no contract data exists.
  function payroll(roster) {
    var withContracts = roster.filter(function (p) { return p.contract && typeof p.contract.salary === 'number'; });
    if (!withContracts.length) return null;
    return withContracts.reduce(function (sum, p) { return sum + p.contract.salary; }, 0);
  }

  function taxBill(pay, config) {
    var over = pay - config.luxuryTax;
    if (over <= 0 || config.taxEnabled === false) return 0;
    if (config.taxMode === 'flat') return Math.round(over * config.taxRate);
    var bill = 0, bracket = 0;
    while (over > 0) {
      var amount = Math.min(over, config.taxBracketSize);
      var rate = bracket < config.taxRates.length
        ? config.taxRates[bracket]
        : config.taxRates[config.taxRates.length - 1] + 0.5 * (bracket - config.taxRates.length + 1);
      bill += amount * rate;
      over -= amount;
      bracket++;
    }
    return Math.round(bill);
  }

  /**
   * rosterOrPayroll: the team's payroll (number, from HDContracts.teamPayroll)
   *                  or a roster (legacy `contract.salary` fields)
   * -> { payroll|null, salaryCap, luxuryTax, capSpace|null, taxStatus, taxBill|null }
   * taxStatus: 'unavailable' | 'under-cap' | 'over-cap' | 'taxpayer'
   */
  function teamSummary(finances, rosterOrPayroll) {
    var config = (finances && finances.config) || DEFAULT_CONFIG;
    var pay = typeof rosterOrPayroll === 'number' ? rosterOrPayroll : Array.isArray(rosterOrPayroll) ? payroll(rosterOrPayroll) : null;
    var status = 'unavailable';
    // Financial Rules: no taxpayers without a tax, nobody over a cap that doesn't exist
    if (pay != null) status = pay > config.luxuryTax && config.taxEnabled !== false ? 'taxpayer' : pay > config.salaryCap && config.capType !== 'none' ? 'over-cap' : 'under-cap';
    return {
      payroll: pay,
      salaryCap: config.salaryCap,
      luxuryTax: config.luxuryTax,
      capSpace: pay == null ? null : config.salaryCap - pay,
      taxStatus: status,
      taxBill: pay == null ? null : taxBill(pay, config)
    };
  }

  var STATUS_LABELS = {
    'unavailable': 'Unavailable',
    'under-cap': 'Under the Cap',
    'over-cap': 'Over the Cap',
    'taxpayer': 'Luxury Taxpayer'
  };

  function money(value) {
    if (value == null || !isFinite(value)) return '—';
    var sign = value < 0 ? '−' : '';
    var abs = Math.abs(value);
    return sign + '$' + (abs >= 1e6 ? (abs / 1e6).toFixed(1) + 'M' : Math.round(abs / 1e3) + 'K');
  }

  return {
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    STATUS_LABELS: STATUS_LABELS,
    initFinances: initFinances,
    payroll: payroll,
    taxBill: taxBill,
    teamSummary: teamSummary,
    money: money
  };
});
