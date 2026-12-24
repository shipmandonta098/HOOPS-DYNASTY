/* ==========================================================================
   HOOPS DYNASTY — Financial Rules (the league's financial regulations; no DOM)
   The single source for every league-wide money rule. Values are flat keys in
   save.league.rules (validated by HDDynasty.validateRules, which calls validate
   here). Every amount of money is a whole number of dollars; percentages are
   whole numbers in the unit given below, so nothing is a float.

     salaryCap          $1M..$2B            the league salary cap (season value: save.finances.config)
     luxuryTax          $1M..$3B            luxury tax threshold, at least the cap
     taxMode            'flat' | 'progressive'
     taxRate            0..1000             flat: tax per $1 over the threshold, in hundredths (150 = 1.5)
     taxBracketSize     $0.1M..$100M        progressive: bracket width
     taxRates           '150,175,…'         progressive: rate per bracket in hundredths (1–8 brackets;
                                            brackets past the list add 0.5 each)
     minSalaryMode      'fixed' | 'pct'     the minimum salary for a player with no experience:
     minSalary          $10K..$50M            fixed amount, or
     minSalaryPct       1..1000               hundredths of a percent of the cap (82 = 0.82%)
                                            Veteran minimums rise with experience by the existing scale
                                            (data/contract-rules.js MINIMUM: 10+ seasons ≈ 2.9× the base).
     maxSalaryMode      'pct' | 'fixed' | 'tiers' | 'none'
     maxSalaryPct       5..100              pct: share of the cap for everyone; tiers: share for 10+
                                            seasons, 5 points less for 7–9, 10 less for 0–6
     maxSalary          $0.1M..$1B          fixed maximum
                                            'none': no individual maximum (a contract still can't pay
                                            more than the whole cap in a season)
     maxYears           1..10               longest standard contract with another team's player
     maxYearsOwn        1..10               re-signing your own player (Bird rights) and extensions
     maxRaise           0..25               annual raise in multi-year deals, whole percent (0 = flat)
     partialGuarantees  'on' | 'off'        new deals may be partly guaranteed
     nonGuaranteed      'on' | 'off'        new deals may be non-guaranteed (full guarantees are always
                                            available: rookie-scale and offer-sheet deals rely on them)
     playerOptions      'on' | 'off'        new deals may include a player option
     teamOptions        'on' | 'off'        new deals may include a team option
     tenDay             'on' | 'off'        10-day contracts (standard and hardship)
     tenDayDays         5..30               days per 10-day contract (or 3 team games, whichever is longer)
     tenDayMax          1..5                standard 10-day deals per player with one team in a season
     tenDayOpens        'standard' | 'season'   from the league's 10-day date, or from opening night
     hardship           'on' | 'off'        hardship exceptions (HDDynasty keeps hardshipPlayers / Games / Days)
     hardshipMaxSpots   1..5                most temporary roster spots at once

   Timing: every key is HDDynasty RULE_TIMING 'next-season' (changes in season wait for the
   next season; in the offseason or preseason they apply at once). Contracts already signed,
   paid tax and history never change. The cap, threshold and tax method in force for a season
   are copied to save.finances.config (financeConfig) when they take effect.

   DEFAULTS are the values for a new dynasty; LEGACY are the values an existing save gets in
   the migration, which reproduce the economy it was already playing (progressive tax, a
   minimum of 0.82% of the cap, experience tiers for the maximum).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDFinancialRules = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEYS = ['salaryCap', 'luxuryTax', 'taxMode', 'taxRate', 'taxBracketSize', 'taxRates', 'minSalaryMode', 'minSalary', 'minSalaryPct',
    'maxSalaryMode', 'maxSalaryPct', 'maxSalary', 'maxYears', 'maxYearsOwn', 'maxRaise', 'partialGuarantees', 'nonGuaranteed',
    'playerOptions', 'teamOptions', 'tenDay', 'tenDayDays', 'tenDayMax', 'tenDayOpens', 'hardship', 'hardshipMaxSpots'];
  // the keys added with this module (salaryCap / luxuryTax are older)
  var NEW_KEYS = KEYS.filter(function (k) { return k !== 'salaryCap' && k !== 'luxuryTax'; });
  var DEFAULTS = Object.freeze({
    salaryCap: 150000000, luxuryTax: 168000000, taxMode: 'flat', taxRate: 150, taxBracketSize: 5000000, taxRates: '150,175,250,325',
    minSalaryMode: 'fixed', minSalary: 1200000, minSalaryPct: 80, maxSalaryMode: 'pct', maxSalaryPct: 35, maxSalary: 50000000,
    maxYears: 5, maxYearsOwn: 5, maxRaise: 5, partialGuarantees: 'on', nonGuaranteed: 'on', playerOptions: 'on', teamOptions: 'on',
    tenDay: 'on', tenDayDays: 10, tenDayMax: 2, tenDayOpens: 'standard', hardship: 'on', hardshipMaxSpots: 3
  });
  // what an existing dynasty was already playing with (the cap and threshold it has stay as they are)
  var LEGACY = Object.freeze({
    salaryCap: 141000000, luxuryTax: 171300000, taxMode: 'progressive', taxRate: 150, taxBracketSize: 5000000, taxRates: '150,175,250,325',
    minSalaryMode: 'pct', minSalary: 1200000, minSalaryPct: 82, maxSalaryMode: 'tiers', maxSalaryPct: 35, maxSalary: 50000000,
    maxYears: 5, maxYearsOwn: 5, maxRaise: 5, partialGuarantees: 'on', nonGuaranteed: 'on', playerOptions: 'on', teamOptions: 'on',
    tenDay: 'on', tenDayDays: 10, tenDayMax: 2, tenDayOpens: 'standard', hardship: 'on', hardshipMaxSpots: 3
  });
  var MONEY = ['salaryCap', 'luxuryTax', 'taxBracketSize', 'minSalary', 'maxSalary'];
  var LIMITS = {
    salaryCap: { min: 1000000, max: 2000000000 }, luxuryTax: { min: 1000000, max: 3000000000 },
    taxRate: { min: 0, max: 1000 }, taxBracketSize: { min: 100000, max: 100000000 },
    minSalary: { min: 10000, max: 50000000 }, minSalaryPct: { min: 1, max: 1000 },
    maxSalaryPct: { min: 5, max: 100 }, maxSalary: { min: 100000, max: 1000000000 },
    maxYears: { min: 1, max: 10 }, maxYearsOwn: { min: 1, max: 10 }, maxRaise: { min: 0, max: 25 },
    tenDayDays: { min: 5, max: 30 }, tenDayMax: { min: 1, max: 5 }, hardshipMaxSpots: { min: 1, max: 5 }
  };
  var ONOFF = { on: { label: 'On' }, off: { label: 'Off' } };
  var OPTIONS = {
    taxMode: { flat: { label: 'Flat multiplier', detail: 'Tax = (payroll − threshold) × the multiplier.' },
      progressive: { label: 'Progressive brackets', detail: 'Each bracket above the threshold is taxed at its own rate; brackets past the list add 0.5 each.' } },
    minSalaryMode: { fixed: { label: 'Fixed amount' }, pct: { label: 'Share of the cap' } },
    maxSalaryMode: { pct: { label: 'Share of the cap' }, fixed: { label: 'Fixed amount' }, tiers: { label: 'By experience' }, none: { label: 'No maximum' } },
    partialGuarantees: ONOFF, nonGuaranteed: ONOFF, playerOptions: ONOFF, teamOptions: ONOFF, tenDay: ONOFF, hardship: ONOFF,
    tenDayOpens: { standard: { label: 'League 10-day date', detail: 'From the league’s 10-day date (January 5, or its equivalent in a single-calendar-year season).' },
      season: { label: 'Opening night', detail: 'Any time in the regular season.' } }
  };
  // veteran minimum scale (data/contract-rules.js MINIMUM, as multiples of the first-year minimum)
  var MINSCALE = [0.0082, 0.0132, 0.0148, 0.0153, 0.0159, 0.0172, 0.0185, 0.0198, 0.0211, 0.0212, 0.0235];

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function read(rules) {
    var r = rules || {}, out = {};
    KEYS.forEach(function (k) { out[k] = r[k] === undefined || r[k] === null ? LEGACY[k] : r[k]; });
    return out;
  }
  function parseRates(s) {
    return String(s == null ? '' : s).split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; }).map(Number);
  }
  function capOf(rules, cap) { return typeof cap === 'number' && cap > 0 ? cap : read(rules).salaryCap; }

  /* --- contract amounts ------------------------------------------------------------------------ */

  /** First-year minimum salary for a player with `exp` seasons (cap: the season's cap, else the rule). */
  function minimumFor(rules, exp, cap) {
    var r = read(rules), C = capOf(rules, cap);
    var m = MINSCALE[Math.max(0, Math.min(MINSCALE.length - 1, exp || 0))];
    // share of the cap: the scale times pct/82 (82 = the classic table exactly); fixed: the scale's multiples of the base
    return r.minSalaryMode === 'fixed' ? Math.round(r.minSalary * m / MINSCALE[0]) : Math.round(C * m * (r.minSalaryPct / 82));
  }
  /** First-year maximum salary for a player with `exp` seasons ('none': the whole cap). */
  function maximumFor(rules, exp, cap) {
    var r = read(rules), C = capOf(rules, cap);
    if (r.maxSalaryMode === 'fixed') return r.maxSalary;
    if (r.maxSalaryMode === 'none') return Math.round(C);
    var pct = r.maxSalaryPct;
    if (r.maxSalaryMode === 'tiers') pct = Math.max(1, exp >= 10 ? pct : exp >= 7 ? pct - 5 : pct - 10);
    return Math.round(C * pct / 100);
  }
  /** Longest contract: own = re-signing your own player / extensions. */
  function maxYears(rules, own) { var r = read(rules); return own ? r.maxYearsOwn : r.maxYears; }
  /** Annual raise as a fraction (0.05). */
  function raise(rules) { return read(rules).maxRaise / 100; }
  function guaranteeAllowed(rules, kind) {
    var r = read(rules);
    return kind === 'partial' ? r.partialGuarantees === 'on' : kind === 'none' ? r.nonGuaranteed === 'on' : true;
  }
  function optionAllowed(rules, option) {
    var r = read(rules);
    return option === 'player' ? r.playerOptions === 'on' : option === 'team' ? r.teamOptions === 'on' : true;
  }
  /** 10-day terms: { on, days, maxPerTeam, anyTime } */
  function tenDay(rules) { var r = read(rules); return { on: r.tenDay === 'on', days: r.tenDayDays, maxPerTeam: r.tenDayMax, anyTime: r.tenDayOpens === 'season' }; }
  function hardship(rules) { var r = read(rules); return { on: r.hardship === 'on', maxSpots: r.hardshipMaxSpots }; }

  /* --- luxury tax -------------------------------------------------------------------------------- */

  /** The tax fields of save.finances.config for these rules (decimal rates there, as before). */
  function financeConfig(rules) {
    var r = read(rules);
    return { salaryCap: r.salaryCap, luxuryTax: r.luxuryTax, taxMode: r.taxMode, taxRate: r.taxRate / 100,
      taxBracketSize: r.taxBracketSize, taxRates: parseRates(r.taxRates).map(function (x) { return x / 100; }) };
  }
  /** Tax on a payroll under these rules (the same arithmetic as HDFinance.taxBill on financeConfig). */
  function taxBill(rules, payroll) {
    var c = financeConfig(rules), over = payroll - c.luxuryTax;
    if (!(over > 0)) return 0;
    if (c.taxMode === 'flat') return Math.round(over * c.taxRate);
    var bill = 0, b = 0;
    while (over > 0) {
      var amt = Math.min(over, c.taxBracketSize), rate = b < c.taxRates.length ? c.taxRates[b] : c.taxRates[c.taxRates.length - 1] + 0.5 * (b - c.taxRates.length + 1);
      bill += amt * rate; over -= amt; b++;
    }
    return Math.round(bill);
  }

  /* --- validation -------------------------------------------------------------------------------- */

  function int(v) { if (typeof v === 'number') return v; var s = String(v == null ? '' : v).replace(/[$,\s%]/g, ''); return s === '' ? NaN : Number(s); }
  function moneyLabel(v) { return '$' + (Math.abs(v) >= 1e9 ? (v / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B' : (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M'); }
  function pctLabel(h) { return (h / 100).toFixed(2).replace(/\.?0+$/, '') + '%'; }
  function rateLabel(h) { return '×' + (h / 100).toFixed(2).replace(/\.?0+$/, ''); }

  /**
   * -> { values, errors }. Money may come in millions as <key>M ('7.5' -> $7,500,000) or in dollars;
   * a blank value keeps the default for a new dynasty. Nothing is silently replaced: an invalid value
   * stays in `values` with its error.
   */
  function validate(input, base) {
    var r = input || {}, v = {}, e = {}, B = base || DEFAULTS;
    function raw(k) { return r[k] === undefined || r[k] === null || r[k] === '' ? undefined : r[k]; }
    KEYS.forEach(function (k) {
      if (MONEY.indexOf(k) !== -1) {
        var m = raw(k + 'M');
        v[k] = m !== undefined ? Math.round(int(m) * 1e6) : raw(k) !== undefined ? Math.round(int(r[k])) : B[k];
      } else if (OPTIONS[k]) {
        v[k] = raw(k) !== undefined ? String(r[k]) : B[k];
        if (!has(OPTIONS[k], v[k])) e[k] = 'Choose an option.';
      } else if (k === 'taxRates') {
        v[k] = raw(k) !== undefined ? String(r[k]) : B[k];
      } else {
        v[k] = raw(k) !== undefined ? int(r[k]) : B[k];
      }
    });
    function range(k, msg) { var x = v[k]; if (!Number.isInteger(x) || x < LIMITS[k].min || x > LIMITS[k].max) e[k] = msg; }
    range('salaryCap', 'The salary cap must be ' + moneyLabel(LIMITS.salaryCap.min) + '–' + moneyLabel(LIMITS.salaryCap.max) + '.');
    range('luxuryTax', 'The luxury tax threshold must be ' + moneyLabel(LIMITS.luxuryTax.min) + '–' + moneyLabel(LIMITS.luxuryTax.max) + '.');
    if (!e.salaryCap && !e.luxuryTax && v.luxuryTax < v.salaryCap) e.luxuryTax = 'The luxury tax threshold can’t be below the salary cap (' + moneyLabel(v.salaryCap) + ').';
    range('taxRate', 'The tax multiplier must be 0–10.');
    range('taxBracketSize', 'Tax brackets must be ' + moneyLabel(LIMITS.taxBracketSize.min) + '–' + moneyLabel(LIMITS.taxBracketSize.max) + ' wide.');
    var rates = parseRates(v.taxRates);
    if (!rates.length || rates.length > 8 || rates.some(function (x) { return !Number.isInteger(x) || x < 0 || x > 1000; })) e.taxRates = 'Enter 1–8 bracket rates from 0 to 10, separated by commas.';
    else v.taxRates = rates.join(',');
    range('minSalary', 'The minimum salary must be ' + moneyLabel(LIMITS.minSalary.min) + '–' + moneyLabel(LIMITS.minSalary.max) + '.');
    range('minSalaryPct', 'The minimum salary must be 0.01%–10% of the cap.');
    range('maxSalaryPct', 'The maximum salary must be 5%–100% of the cap.');
    range('maxSalary', 'The maximum salary must be ' + moneyLabel(LIMITS.maxSalary.min) + '–' + moneyLabel(LIMITS.maxSalary.max) + '.');
    ['maxYears', 'maxYearsOwn'].forEach(function (k) { range(k, 'Contracts must be ' + LIMITS[k].min + '–' + LIMITS[k].max + ' seasons.'); });
    range('maxRaise', 'Annual raises must be 0%–25%.');
    range('tenDayDays', '10-day contracts must last ' + LIMITS.tenDayDays.min + '–' + LIMITS.tenDayDays.max + ' days.');
    range('tenDayMax', 'Allow 1–5 10-day contracts per player and team.');
    range('hardshipMaxSpots', 'Allow 1–5 temporary roster spots.');
    // the highest veteran minimum must fit under the lowest maximum (a 0-season player's)
    if (!Object.keys(e).some(function (k) { return /^(salaryCap|minSalary|minSalaryPct|maxSalary|maxSalaryPct|minSalaryMode|maxSalaryMode)$/.test(k); })) {
      var topMin = minimumFor(v, 10, v.salaryCap), lowMax = maximumFor(v, 0, v.salaryCap);
      if (topMin > lowMax) e[v.minSalaryMode === 'fixed' ? 'minSalary' : 'minSalaryPct'] = 'The minimum salary is too high: a 10-season veteran’s minimum (' + moneyLabel(topMin) + ') is above the maximum salary for a newcomer (' + moneyLabel(lowMax) + ').';
      else if (minimumFor(v, 0, v.salaryCap) > v.salaryCap) e[v.minSalaryMode === 'fixed' ? 'minSalary' : 'minSalaryPct'] = 'The minimum salary can’t exceed the salary cap.';
    }
    return { values: v, errors: e };
  }

  /** Valid but probably unintended (rosterSize: the league's). -> [text] */
  function warnings(rules, rosterSize) {
    var r = read(rules), out = [], n = rosterSize || 15, min = minimumFor(r, 0, r.salaryCap);
    if (min * n > r.salaryCap) out.push('A ' + n + '-player roster at the minimum salary (' + moneyLabel(min * n) + ') costs more than the cap: every team will rely on the minimum-salary exception.');
    if (r.luxuryTax === r.salaryCap) out.push('The luxury tax threshold equals the cap: any team over the cap pays tax.');
    if (r.tenDay === 'off' && r.hardship === 'on') out.push('Hardship exceptions add roster spots for hardship 10-day contracts, which are off: they can’t be used.');
    return out;
  }

  /* --- summary and preview ----------------------------------------------------------------------- */

  function taxText(r) {
    return r.taxMode === 'flat' ? rateLabel(r.taxRate) + ' per $1 over the threshold'
      : 'Progressive: ' + parseRates(r.taxRates).map(rateLabel).join(', ') + ' per ' + moneyLabel(r.taxBracketSize) + ' bracket';
  }
  function minText(r) { return r.minSalaryMode === 'fixed' ? moneyLabel(r.minSalary) : pctLabel(r.minSalaryPct) + ' of the cap (' + moneyLabel(minimumFor(r, 0)) + ')'; }
  function maxText(r) {
    if (r.maxSalaryMode === 'none') return 'No individual maximum';
    if (r.maxSalaryMode === 'fixed') return moneyLabel(r.maxSalary);
    if (r.maxSalaryMode === 'tiers') return Math.max(1, r.maxSalaryPct - 10) + '% / ' + Math.max(1, r.maxSalaryPct - 5) + '% / ' + r.maxSalaryPct + '% of the cap (0–6 / 7–9 / 10+ seasons)';
    return r.maxSalaryPct + '% of the cap (' + moneyLabel(maximumFor(r, 0)) + ')';
  }
  /** -> [{ key, label, value }] */
  function summary(rules) {
    var r = read(rules), ex = [];
    ex.push('Bird rights (re-signing your own players)', 'Minimum-salary exception', 'Rookie scale');
    if (r.hardship === 'on' && r.tenDay === 'on') ex.push('Hardship');
    var g = ['full'].concat(r.partialGuarantees === 'on' ? ['partial'] : [], r.nonGuaranteed === 'on' ? ['non-guaranteed'] : []);
    var o = [].concat(r.playerOptions === 'on' ? ['player'] : [], r.teamOptions === 'on' ? ['team'] : []);
    return [
      { key: 'capType', label: 'Salary cap type', value: 'Soft cap' },
      { key: 'cap', label: 'Salary cap', value: moneyLabel(r.salaryCap) },
      { key: 'tax', label: 'Luxury tax threshold', value: moneyLabel(r.luxuryTax) },
      { key: 'taxRate', label: 'Luxury tax', value: taxText(r) },
      { key: 'min', label: 'Minimum salary', value: minText(r) + ' (veteran minimums higher)' },
      { key: 'max', label: 'Maximum salary', value: maxText(r) },
      { key: 'years', label: 'Maximum contract length', value: r.maxYears + ' seasons (re-signing own players: ' + r.maxYearsOwn + ')' },
      { key: 'raise', label: 'Annual raises', value: r.maxRaise ? r.maxRaise + '% a season' : 'None (flat salaries)' },
      { key: 'guarantees', label: 'Guarantee types', value: g.join(', ') },
      { key: 'options', label: 'Contract options', value: o.length ? o.join(' and ') + ' options' : 'None' },
      { key: 'tenDay', label: '10-day contracts', value: r.tenDay === 'on' ? r.tenDayDays + ' days, up to ' + r.tenDayMax + ' per player and team' : 'Off' },
      { key: 'exceptions', label: 'Enabled exceptions', value: ex.join(', ') }
    ];
  }
  /** Hypothetical payroll against these rules (changes nothing). -> { payroll, capSpace, overCap, overTax, tax } */
  function preview(rules, payroll) {
    var r = read(rules), p = Math.max(0, Math.round(payroll || 0));
    return { payroll: p, capSpace: r.salaryCap - p, overCap: Math.max(0, p - r.salaryCap), overTax: Math.max(0, p - r.luxuryTax), tax: taxBill(r, p) };
  }
  function valueLabel(key, v) {
    if (MONEY.indexOf(key) !== -1) return moneyLabel(Number(v));
    if (key === 'taxRate') return rateLabel(Number(v));
    if (key === 'taxRates') return parseRates(v).map(rateLabel).join(', ');
    if (key === 'minSalaryPct') return pctLabel(Number(v)) + ' of the cap';
    if (key === 'maxSalaryPct') return v + '% of the cap';
    if (key === 'maxRaise') return v + '%';
    if (key === 'maxYears' || key === 'maxYearsOwn') return v + (Number(v) === 1 ? ' season' : ' seasons');
    if (key === 'tenDayDays') return v + ' days';
    if (key === 'tenDayMax') return v + (Number(v) === 1 ? ' contract' : ' contracts');
    if (key === 'hardshipMaxSpots') return v + (Number(v) === 1 ? ' spot' : ' spots');
    return (OPTIONS[key] && OPTIONS[key][v] && OPTIONS[key][v].label) || String(v);
  }

  return {
    KEYS: KEYS, NEW_KEYS: NEW_KEYS, DEFAULTS: DEFAULTS, LEGACY: LEGACY, MONEY: MONEY, LIMITS: LIMITS, OPTIONS: OPTIONS,
    read: read, validate: validate, warnings: warnings, summary: summary, preview: preview, valueLabel: valueLabel,
    minimumFor: minimumFor, maximumFor: maximumFor, maxYears: maxYears, raise: raise, guaranteeAllowed: guaranteeAllowed, optionAllowed: optionAllowed,
    tenDay: tenDay, hardship: hardship, financeConfig: financeConfig, taxBill: taxBill, parseRates: parseRates, moneyLabel: moneyLabel
  };
});
