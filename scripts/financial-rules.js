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
     capType            'soft' | 'hard' | 'none'
                          soft: over the cap a team can still use Bird rights and the minimum exception
                          hard: no signing, claim, extension or trade may take a payroll over the cap (an
                                over-cap team may still shed salary); draft-night rookie contracts are the
                                only exception, so the draft never breaks. A full roster at the minimum
                                must fit under the cap.
                          none: no cap limits on signings or trades; salaryCap stays the salary
                                reference (maximums and minimums as a share of the cap, the rookie scale,
                                every finance figure scaled to the cap)
     minPayroll         $0..the cap         minimum payroll, checked on the final payroll when the season closes
     minPayrollPenalty  'pay' | 'distribute' | 'warning'
                          pay: a team below it pays the shortfall (expense "Minimum payroll penalty")
                          distribute: the same, and the total is shared equally by the teams at or above it
                          warning: a notice only
     taxEnabled         'on' | 'off'        the luxury tax (off: nobody pays it; the threshold is kept)
     tradeSalaryMatch   'on' | 'off'        soft cap: a team over the cap after a trade may take back at most
     tradeMatchPct      100..200              this % of the salary it sends (plus a small pad)
     budgets            'on' | 'off'        franchise budgets (scripts/team-ops.js: scouting, facilities,
                                            medical). Off: every team runs Standard budgets for effect and
                                            cost, and nobody can change them; staff still matter.
     birdRights         'on' | 'off'        soft cap: re-signing your own free agent over the cap
     minException       'on' | 'off'        soft cap: minimum contracts (and 10-day deals) over the cap
     minPayrollEnabled  'on' | 'off'        the minimum payroll (off: no minimum, no penalty, no flag)
     capGrowthMode      'none' | 'fixed' | 'random'   annual salary cap growth, applied once per offseason
                                            when the next season starts (HDDynasty.applyCapGrowth, from
                                            HDGameSim.startNextSeason before free agency):
     capGrowthPct       -1000..2000           fixed: hundredths of a percent a season (350 = +3.5%)
     capGrowthMin       -1000..2000           random (randomized inflation): one league-wide rate a season,
     capGrowthMax       -1000..2000             in whole hundredths, from a normal distribution around
     capGrowthAvg       -1000..2000             capGrowthAvg with standard deviation capGrowthSd, truncated to
     capGrowthSd        0..1000                 [min, max] (redrawn until inside it; schema 63). Seeded by the
                                              dynasty and the season, so it is fixed once drawn and nobody
                                              (the AI included) sees a season's rate before it is drawn. Sd 0
                                              (or min = max) gives a constant rate. The bounds can move the
                                              long-run observed average away from capGrowthAvg when it isn't
                                              centred in the range. Rates of −100% or less are impossible
                                              (the range stops at −10%).
                          The growth modes are exclusive: one system moves the cap. INFLATION_PRESETS (disabled,
                          stable, moderate, rapid, volatile) fill the five growth keys; expectedRate(rules) is
                          the rate a manager can plan on (fixed: the rate; random: the average; none: 0) and
                          project(rules, years) the cap and thresholds after that many seasons at it.
     capGrowthScale     'on' | 'off'        the cap's thresholds follow it by the same factor: luxury tax
                                            threshold, minimum payroll, tax bracket width, and a fixed
                                            minimum / maximum salary (amounts that are a share of the cap,
                                            the rookie scale and every finance figure follow the cap anyway).
                                            Off: only the cap moves (the threshold is kept at least the cap,
                                            the minimum payroll at most the cap).
                          Next cap = round(cap × (1 + rate / 10000)) to the nearest $1,000 ($100 under $1M).
     revenueSharing     'on' | 'off'        revenue sharing, settled when the season closes (HDFranchiseFinance
                                            closeSeason): every team pays revenueSharePct of its local revenue
     revenueSharePct    10..100               (tickets, concessions, merchandise, sponsorship, local broadcasting;
                                            not the national broadcast deal or the playoff gate) into a pool
                                            split equally among all teams. Zero-sum across the league.
     taxDistribution    'on' | 'off'        the luxury tax collected is split equally among the teams that paid
                                            none (off: it leaves the league)
                          Schema 62 gives existing dynasties the defaults (on, 50%, on): a fix for small markets
                          that couldn't afford a payroll near the cap.
                          Contracts already signed never change. A season whose cap the user set for it
                          (a scheduled salaryCap change) doesn't grow. Revenue-based growth isn't offered:
                          the game's revenue is itself scaled to the cap, so it would only feed back on itself.

   Timing: every key is HDDynasty RULE_TIMING 'next-season' (changes in season wait for the
   next season; in the offseason or preseason they apply at once). Contracts already signed,
   paid tax and history never change. The cap, threshold and tax method in force for a season
   are copied to save.finances.config (financeConfig) when they take effect.

   DEFAULTS are the values for a new dynasty; LEGACY are the values an existing save gets in
   the migrations (58 -> 59, 59 -> 60), which reproduce the economy it was already playing
   (progressive tax, a minimum of 0.82% of the cap, experience tiers for the maximum, a soft cap
   with both exceptions, the 90%-of-the-cap salary floor shown as a warning only).

   PRESETS: built-in financial environments (standard, small, lowBudget, hard, uncapped): complete
   values for every key; presetOf(rules) names the one a rule set matches ('custom' otherwise).
   Every amount the game generates (contracts, the rookie scale, revenue, expenses, budgets, opening
   cash) is scaled to the cap, so a small cap gives a small economy throughout.

   capFit(rules, cap, payroll, salary, { own, minimum }) is the one cap test every signing,
   claim, extension and 10-day deal uses -> { ok, exception: 'cap-space' | 'bird-rights' |
   'minimum' | 'no-cap', reason: 'over-cap' | 'hard-cap', room }.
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
    'playerOptions', 'teamOptions', 'tenDay', 'tenDayDays', 'tenDayMax', 'tenDayOpens', 'hardship', 'hardshipMaxSpots',
    'capType', 'minPayroll', 'minPayrollPenalty', 'taxEnabled', 'tradeSalaryMatch', 'tradeMatchPct', 'budgets', 'birdRights', 'minException',
    'minPayrollEnabled', 'capGrowthMode', 'capGrowthPct', 'capGrowthMin', 'capGrowthMax', 'capGrowthScale',
    'revenueSharing', 'revenueSharePct', 'taxDistribution', 'capGrowthAvg', 'capGrowthSd'];
  // the keys added with this module (salaryCap / luxuryTax are older); KEYS_59 came with schema 59, the rest with 60
  var NEW_KEYS = KEYS.filter(function (k) { return k !== 'salaryCap' && k !== 'luxuryTax'; });
  var KEYS_59 = NEW_KEYS.slice(0, NEW_KEYS.indexOf('capType'));
  var KEYS_60 = NEW_KEYS.slice(NEW_KEYS.indexOf('capType'), NEW_KEYS.indexOf('minPayrollEnabled'));
  var KEYS_61 = NEW_KEYS.slice(NEW_KEYS.indexOf('minPayrollEnabled'), NEW_KEYS.indexOf('revenueSharing'));
  var KEYS_62 = NEW_KEYS.slice(NEW_KEYS.indexOf('revenueSharing'), NEW_KEYS.indexOf('capGrowthAvg'));
  var KEYS_63 = NEW_KEYS.slice(NEW_KEYS.indexOf('capGrowthAvg'));
  // the growth keys: not part of a financial environment (presetOf), they have their own presets
  var GROWTH = ['capGrowthMode', 'capGrowthPct', 'capGrowthMin', 'capGrowthMax', 'capGrowthAvg', 'capGrowthSd', 'capGrowthScale'];
  var DEFAULTS = Object.freeze({
    salaryCap: 150000000, luxuryTax: 168000000, taxMode: 'flat', taxRate: 150, taxBracketSize: 5000000, taxRates: '150,175,250,325',
    minSalaryMode: 'fixed', minSalary: 1200000, minSalaryPct: 80, maxSalaryMode: 'pct', maxSalaryPct: 35, maxSalary: 50000000,
    maxYears: 5, maxYearsOwn: 5, maxRaise: 5, partialGuarantees: 'on', nonGuaranteed: 'on', playerOptions: 'on', teamOptions: 'on',
    tenDay: 'on', tenDayDays: 10, tenDayMax: 2, tenDayOpens: 'standard', hardship: 'on', hardshipMaxSpots: 3,
    capType: 'soft', minPayroll: 95000000, minPayrollPenalty: 'pay', taxEnabled: 'on', tradeSalaryMatch: 'on', tradeMatchPct: 125,
    budgets: 'on', birdRights: 'on', minException: 'on',
    minPayrollEnabled: 'on', capGrowthMode: 'none', capGrowthPct: 300, capGrowthMin: 0, capGrowthMax: 0, capGrowthScale: 'on',
    revenueSharing: 'on', revenueSharePct: 50, taxDistribution: 'on', capGrowthAvg: 0, capGrowthSd: 0
  });
  // what an existing dynasty was already playing with (the cap and threshold it has stay as they are)
  var LEGACY = Object.freeze({
    salaryCap: 141000000, luxuryTax: 171300000, taxMode: 'progressive', taxRate: 150, taxBracketSize: 5000000, taxRates: '150,175,250,325',
    minSalaryMode: 'pct', minSalary: 1200000, minSalaryPct: 82, maxSalaryMode: 'tiers', maxSalaryPct: 35, maxSalary: 50000000,
    maxYears: 5, maxYearsOwn: 5, maxRaise: 5, partialGuarantees: 'on', nonGuaranteed: 'on', playerOptions: 'on', teamOptions: 'on',
    tenDay: 'on', tenDayDays: 10, tenDayMax: 2, tenDayOpens: 'standard', hardship: 'on', hardshipMaxSpots: 3,
    capType: 'soft', minPayroll: null /* 90% of the dynasty's cap: read() */, minPayrollPenalty: 'warning', taxEnabled: 'on', tradeSalaryMatch: 'on', tradeMatchPct: 125,
    budgets: 'on', birdRights: 'on', minException: 'on',
    minPayrollEnabled: 'on', capGrowthMode: 'none', capGrowthPct: 300, capGrowthMin: 0, capGrowthMax: 500, capGrowthScale: 'on',
    revenueSharing: 'on', revenueSharePct: 50, taxDistribution: 'on',
    capGrowthAvg: null, capGrowthSd: null /* the old uniform range's mean and spread: read() */
  });
  function legacyFloor(cap) { return Math.round(cap * 0.9); }
  var MONEY = ['salaryCap', 'luxuryTax', 'taxBracketSize', 'minSalary', 'maxSalary', 'minPayroll'];
  var LIMITS = {
    salaryCap: { min: 1000000, max: 2000000000 }, luxuryTax: { min: 1000000, max: 3000000000 },
    taxRate: { min: 0, max: 1000 }, taxBracketSize: { min: 100000, max: 100000000 },
    minSalary: { min: 10000, max: 50000000 }, minSalaryPct: { min: 1, max: 1000 },
    maxSalaryPct: { min: 5, max: 100 }, maxSalary: { min: 100000, max: 1000000000 },
    maxYears: { min: 1, max: 10 }, maxYearsOwn: { min: 1, max: 10 }, maxRaise: { min: 0, max: 25 },
    tenDayDays: { min: 5, max: 30 }, tenDayMax: { min: 1, max: 5 }, hardshipMaxSpots: { min: 1, max: 5 },
    minPayroll: { min: 0, max: 2000000000 }, tradeMatchPct: { min: 100, max: 200 },
    capGrowthPct: { min: -1000, max: 2000 }, capGrowthMin: { min: -1000, max: 2000 }, capGrowthMax: { min: -1000, max: 2000 },
    revenueSharePct: { min: 10, max: 100 }, capGrowthAvg: { min: -1000, max: 2000 }, capGrowthSd: { min: 0, max: 1000 }
  };
  var ONOFF = { on: { label: 'On' }, off: { label: 'Off' } };
  var OPTIONS = {
    taxMode: { flat: { label: 'Flat multiplier', detail: 'Tax = (payroll − threshold) × the multiplier.' },
      progressive: { label: 'Progressive brackets', detail: 'Each bracket above the threshold is taxed at its own rate; brackets past the list add 0.5 each.' } },
    minSalaryMode: { fixed: { label: 'Fixed amount' }, pct: { label: 'Share of the cap' } },
    maxSalaryMode: { pct: { label: 'Share of the cap' }, fixed: { label: 'Fixed amount' }, tiers: { label: 'By experience' }, none: { label: 'No maximum' } },
    partialGuarantees: ONOFF, nonGuaranteed: ONOFF, playerOptions: ONOFF, teamOptions: ONOFF, tenDay: ONOFF, hardship: ONOFF,
    tenDayOpens: { standard: { label: 'League 10-day date', detail: 'From the league’s 10-day date (January 5, or its equivalent in a single-calendar-year season).' },
      season: { label: 'Opening night', detail: 'Any time in the regular season.' } },
    capType: { soft: { label: 'Soft cap', detail: 'Over the cap, teams can still re-sign their own players (Bird rights), sign minimum contracts and make salary-matched trades.' },
      hard: { label: 'Hard cap', detail: 'No signing, claim, extension or trade may take a payroll over the cap; a team already over it can only shed salary. Draft-night rookie contracts are the one exception.' },
      none: { label: 'No cap', detail: 'Any team can sign anyone it can afford and trade freely. The cap amount is kept as the salary reference for maximums, minimums, the rookie scale and the league’s finances.' } },
    minPayrollPenalty: { pay: { label: 'Pay the difference', detail: 'A team whose final payroll is below the minimum pays the shortfall as a penalty when the season closes.' },
      distribute: { label: 'Distribute to players', detail: 'A team below the minimum pays the shortfall to its rostered players under contract, in equal shares, when the season closes.' },
      warning: { label: 'Warning only', detail: 'Teams below the minimum are flagged; nobody pays anything.' } },
    taxEnabled: ONOFF, tradeSalaryMatch: ONOFF, budgets: ONOFF, birdRights: ONOFF, minException: ONOFF, minPayrollEnabled: ONOFF,
    capGrowthMode: { none: { label: 'No automatic growth', detail: 'The cap stays where you set it.' },
      fixed: { label: 'Fixed annual growth', detail: 'The cap changes by the same percentage every offseason.' },
      random: { label: 'Randomized inflation', detail: 'Each offseason one league-wide inflation rate is drawn around your average and kept inside your range. Negative rates are deflation.' } },
    capGrowthScale: { on: { label: 'Scale with the cap', detail: 'The tax threshold, minimum payroll, tax brackets and any fixed minimum or maximum salary change by the same factor.' },
      off: { label: 'Keep as set', detail: 'Only the cap changes.' } },
    revenueSharing: { on: { label: 'On', detail: 'When the season closes, every team pays a share of its local revenue into a pool split equally among all teams.' },
      off: { label: 'Off', detail: 'Every team keeps all of its local revenue.' } },
    taxDistribution: { on: { label: 'To non-taxpayers', detail: 'The luxury tax collected is split equally among the teams that paid none.' },
      off: { label: 'Leaves the league', detail: 'Tax payments go nowhere.' } }
  };
  // Built-in financial environments: every key set (DEFAULTS plus the preset's own values)
  function preset(label, detail, v) { return Object.freeze({ label: label, detail: detail, values: Object.freeze(Object.assign({}, DEFAULTS, v)) }); }
  var PRESETS = Object.freeze({
    standard: preset('Standard Professional League', 'A $150M soft cap with a $168M luxury tax line: the new-dynasty defaults.', {}),
    small: preset('Small Professional League', 'A $60M soft cap; contracts, revenue, budgets and cash scale with it.',
      { salaryCap: 60000000, luxuryTax: 67200000, minSalary: 480000, maxSalary: 20000000, minPayroll: 38000000, taxBracketSize: 2000000 }),
    lowBudget: preset('Low-Budget League', 'A $6M soft cap: a minimum near $48K, and every amount in the league scaled to match.',
      { salaryCap: 6000000, luxuryTax: 6720000, minSalary: 48000, maxSalary: 2000000, minPayroll: 3800000, taxBracketSize: 200000 }),
    hard: preset('Hard Cap League', 'A $150M hard cap, no luxury tax, and a $135M minimum payroll.',
      { capType: 'hard', taxEnabled: 'off', minPayroll: 135000000 }),
    uncapped: preset('Uncapped League', 'No salary cap; a progressive luxury tax from $190M is the only brake. No minimum payroll.',
      { capType: 'none', luxuryTax: 190000000, taxMode: 'progressive', minPayrollEnabled: 'off', minPayroll: 0 })
  });
  // veteran minimum scale (data/contract-rules.js MINIMUM, as multiples of the first-year minimum)
  var MINSCALE = [0.0082, 0.0132, 0.0148, 0.0153, 0.0159, 0.0172, 0.0185, 0.0198, 0.0211, 0.0212, 0.0235];

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function read(rules) {
    var r = rules || {}, out = {};
    KEYS.forEach(function (k) { out[k] = r[k] === undefined || r[k] === null ? LEGACY[k] : r[k]; });
    if (out.minPayroll == null) out.minPayroll = legacyFloor(out.salaryCap);
    if (out.capGrowthAvg == null) out.capGrowthAvg = legacyAvg(out);
    if (out.capGrowthSd == null) out.capGrowthSd = legacySd(out);
    return out;
  }
  // schema 63: an existing random range [min, max] (drawn uniformly) keeps its mean and spread
  function legacyAvg(r) { return Math.round((r.capGrowthMin + r.capGrowthMax) / 2); }
  function legacySd(r) { return Math.min(1000, Math.round(Math.abs(r.capGrowthMax - r.capGrowthMin) / Math.sqrt(12))); }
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
  function capType(rules) { return read(rules).capType; }
  /** Trade salary matching: null when no matching applies (hard cap / no cap / off), else the ratio (1.25). */
  function tradeMatch(rules) { var r = read(rules); return r.capType === 'soft' && r.tradeSalaryMatch === 'on' ? r.tradeMatchPct / 100 : null; }
  function budgetsOn(rules) { return read(rules).budgets === 'on'; }
  function minPayrollOn(rules) { return read(rules).minPayrollEnabled === 'on'; }
  /** The preset these rules match exactly ('custom' when none does). */
  function presetOf(rules) {
    var r = read(rules);
    return Object.keys(PRESETS).filter(function (id) { return KEYS.every(function (k) { return GROWTH.indexOf(k) !== -1 || String(PRESETS[id].values[k]) === String(r[k]); }); })[0] || 'custom';
  }

  // Inflation presets: fictional financial environments for the growth keys (hundredths of a percent)
  function ip(label, detail, mode, min, max, avg, sd) { return Object.freeze({ label: label, detail: detail, values: Object.freeze({ capGrowthMode: mode, capGrowthMin: min, capGrowthMax: max, capGrowthAvg: avg, capGrowthSd: sd }) }); }
  var INFLATION_PRESETS = Object.freeze({
    disabled: ip('Disabled', 'No inflation: the cap stays where it is.', 'none', 0, 0, 0, 0),
    stable: ip('Stable Growth', '1% to 4% a season, around 2.5%.', 'random', 100, 400, 250, 75),
    moderate: ip('Moderate Growth', '0% to 7% a season, around 3.5%.', 'random', 0, 700, 350, 150),
    rapid: ip('Rapid Growth', '2% to 10% a season, around 6%.', 'random', 200, 1000, 600, 200),
    volatile: ip('Volatile Economy', '−5% to +12% a season, around 3%: deflation is possible.', 'random', -500, 1200, 300, 400)
  });
  /** The inflation preset the growth keys match ('custom' when none does). */
  function inflationPresetOf(rules) {
    var r = read(rules);
    if (r.capGrowthMode === 'none') return 'disabled';
    return Object.keys(INFLATION_PRESETS).filter(function (id) {
      var p = INFLATION_PRESETS[id].values;
      return Object.keys(p).every(function (k) { return String(p[k]) === String(r[k]); });
    })[0] || 'custom';
  }

  /* --- annual cap growth --------------------------------------------------------------------------- */

  /** This offseason's growth in hundredths of a percent; rnd: a seeded () => [0, 1) for 'random'. */
  function growthRate(rules, rnd) {
    var r = read(rules);
    if (r.capGrowthMode === 'fixed') return r.capGrowthPct;
    if (r.capGrowthMode === 'random') return inflationDraw(r, rnd);
    return 0;
  }
  /**
   * Randomized inflation: a normal draw around the average, redrawn until it falls inside [min, max]
   * (a truncated normal; after 64 misses, the nearer bound). Sd 0 or min = max: a constant rate.
   * -> whole hundredths of a percent
   */
  function inflationDraw(r, rnd) {
    var lo = Math.min(r.capGrowthMin, r.capGrowthMax), hi = Math.max(r.capGrowthMin, r.capGrowthMax), mu = Math.max(lo, Math.min(hi, r.capGrowthAvg));
    if (lo === hi) return lo;
    if (!(r.capGrowthSd > 0) || !rnd) return Math.round(mu);
    for (var i = 0; i < 64; i++) {
      var u = Math.max(1e-12, rnd()), v = rnd();
      var x = mu + r.capGrowthSd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);   // Box–Muller
      if (x >= lo - 0.5 && x <= hi + 0.5) return Math.max(lo, Math.min(hi, Math.round(x)));
    }
    return Math.round(mu);
  }
  /** The growth a manager can plan on, in hundredths (fixed: the rate; random: the average; none: 0). Never a future draw. */
  function expectedRate(rules) {
    var r = read(rules);
    if (r.capGrowthMode === 'fixed') return r.capGrowthPct;
    if (r.capGrowthMode === 'random') return r.capGrowthMin === r.capGrowthMax ? r.capGrowthMin : Math.max(Math.min(r.capGrowthMin, r.capGrowthMax), Math.min(Math.max(r.capGrowthMin, r.capGrowthMax), r.capGrowthAvg));
    return 0;
  }
  /**
   * An estimate of the league after `years` seasons of growth at the expected rate (rate: override,
   * hundredths), from these rules. Changes nothing and reveals no future draw.
   * -> { years, rate, salaryCap, luxuryTax, minPayroll, minSalary, maxSalary, limit } (limit: growth hit a
   *    rule's range and stopped there, the season it did)
   */
  function project(rules, years, rate) {
    var r = read(rules), g = rate == null ? expectedRate(r) : rate, limit = null;
    for (var y = 1; y <= years && g !== 0; y++) {
      var n = grow(r, g);
      if (!n.ok || !Object.keys(n.values).length) { limit = y; break; }
      r = Object.assign({}, r, n.values);
      if (r.salaryCap === LIMITS.salaryCap.max || r.salaryCap === LIMITS.salaryCap.min) { limit = limit || y; }
    }
    return { years: years, rate: g, salaryCap: r.salaryCap, luxuryTax: r.luxuryTax, minPayroll: r.minPayrollEnabled === 'on' ? r.minPayroll : null,
      minSalary: minimumFor(r, 0, r.salaryCap), maxSalary: r.maxSalaryMode === 'none' ? null : maximumFor(r, 10, r.salaryCap), limit: limit };
  }
  function roundMoney(v) { return v >= 1000000 ? Math.round(v / 1000) * 1000 : Math.round(v / 100) * 100; }
  /**
   * The rules after a season of growth at `rate` (hundredths of a percent). Changes nothing.
   * -> { ok, rate, factor, values: { key: new value } (only the keys that change), errors }
   */
  function grow(rules, rate, rosterSize) {
    var r = read(rules), out = Object.assign({}, r), factor = 1 + rate / 10000;
    function clampK(k, v) { return Math.max(LIMITS[k].min, Math.min(LIMITS[k].max, v)); }
    out.salaryCap = clampK('salaryCap', roundMoney(r.salaryCap * factor));
    var f = out.salaryCap / r.salaryCap;
    if (r.capGrowthScale === 'on') {
      out.luxuryTax = clampK('luxuryTax', roundMoney(r.luxuryTax * f));
      out.minPayroll = roundMoney(r.minPayroll * f);
      out.taxBracketSize = clampK('taxBracketSize', roundMoney(r.taxBracketSize * f));
      if (r.minSalaryMode === 'fixed') out.minSalary = clampK('minSalary', roundMoney(r.minSalary * f));
      if (r.maxSalaryMode === 'fixed') out.maxSalary = clampK('maxSalary', roundMoney(r.maxSalary * f));
    }
    out.luxuryTax = Math.max(out.luxuryTax, out.salaryCap);
    out.minPayroll = Math.min(out.minPayroll, out.salaryCap);
    var check = validate(Object.assign({}, out, { rosterSize: rosterSize }), r), values = {};
    KEYS.forEach(function (k) { if (out[k] !== r[k]) values[k] = out[k]; });
    var errs = Object.keys(check.errors).length ? check.errors : null;
    return { ok: !errs, rate: rate, factor: f, values: errs ? {} : values, errors: errs };
  }

  /**
   * The one cap test (signings, claims, extensions, conversions, 10-day deals, offer sheets).
   * cap: the season's cap; payroll: the team's committed payroll for the season concerned;
   * opts.own: the team holds his Bird rights; opts.minimum: a minimum-salary deal.
   */
  function capFit(rules, cap, payroll, salary, opts) {
    var r = read(rules), o = opts || {}, room = capOf(rules, cap) - (payroll || 0);
    if (r.capType === 'none') return { ok: true, exception: 'no-cap', room: room };
    if (salary <= room) return { ok: true, exception: 'cap-space', room: room };
    if (r.capType === 'hard') return { ok: false, reason: 'hard-cap', room: room };
    if (o.own && r.birdRights === 'on') return { ok: true, exception: 'bird-rights', room: room };
    if (o.minimum && r.minException === 'on') return { ok: true, exception: 'minimum', room: room };
    return { ok: false, reason: 'over-cap', room: room };
  }

  /* --- luxury tax -------------------------------------------------------------------------------- */

  /** The tax fields of save.finances.config for these rules (decimal rates there, as before). */
  function financeConfig(rules) {
    var r = read(rules);
    return { salaryCap: r.salaryCap, luxuryTax: r.luxuryTax, taxMode: r.taxMode, taxRate: r.taxRate / 100,
      taxBracketSize: r.taxBracketSize, taxRates: parseRates(r.taxRates).map(function (x) { return x / 100; }),
      taxEnabled: r.taxEnabled !== 'off', capType: r.capType, minPayroll: r.minPayroll, minPayrollPenalty: r.minPayrollPenalty,
      minPayrollEnabled: r.minPayrollEnabled !== 'off', revenueSharePct: r.revenueSharing === 'on' ? r.revenueSharePct : 0,
      taxDistribution: r.taxDistribution === 'on' };
  }
  /** Tax on a payroll under these rules (the same arithmetic as HDFinance.taxBill on financeConfig). */
  function taxBill(rules, payroll) {
    var c = financeConfig(rules), over = payroll - c.luxuryTax;
    if (!(over > 0) || !c.taxEnabled) return 0;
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
  function moneyLabel(v) { var a = Math.abs(v), t = function (x, u) { return (v / x).toFixed(2).replace(/\.?0+$/, '') + u; }; return '$' + (a >= 1e12 ? t(1e12, 'T') : a >= 1e9 ? t(1e9, 'B') : t(1e6, 'M')); }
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
        if (k === 'minPayroll' && v[k] == null) v[k] = legacyFloor(v.salaryCap);
      } else if (OPTIONS[k]) {
        v[k] = raw(k) !== undefined ? String(r[k]) : B[k];
        if (!has(OPTIONS[k], v[k])) e[k] = 'Choose an option.';
      } else if (k === 'taxRates') {
        v[k] = raw(k) !== undefined ? String(r[k]) : B[k];
      } else {
        v[k] = raw(k) !== undefined ? int(r[k]) : B[k];
      }
    });
    // rules from before schema 63 (an old preset, an import): the random range keeps its mean and spread
    if (raw('capGrowthAvg') === undefined && raw('capGrowthSd') === undefined && (B === DEFAULTS || B.capGrowthAvg == null) && Number.isInteger(v.capGrowthMin) && Number.isInteger(v.capGrowthMax)) {
      v.capGrowthAvg = legacyAvg(v); v.capGrowthSd = legacySd(v);
    }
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
    range('minPayroll', 'The minimum payroll must be a whole-dollar amount from $0.');
    if (!e.minPayroll && !e.salaryCap && v.minPayroll > v.salaryCap) e.minPayroll = 'The minimum payroll can’t be above the salary cap (' + moneyLabel(v.salaryCap) + ').';
    range('tradeMatchPct', 'Salary matching must be 100%–200%.');
    ['capGrowthPct', 'capGrowthMin', 'capGrowthMax'].forEach(function (k) { range(k, 'Annual cap growth must be −10% to +20%, in steps of 0.01%.'); });
    if (!e.capGrowthMin && !e.capGrowthMax && v.capGrowthMin > v.capGrowthMax) e.capGrowthMax = 'The top of the growth range can’t be below the bottom.';
    range('capGrowthAvg', 'Average inflation must be −10% to +20%, in steps of 0.01%.');
    range('capGrowthSd', 'The standard deviation must be 0% to 10%, in steps of 0.01% (not negative).');
    if (v.capGrowthMode === 'random' && !e.capGrowthAvg && !e.capGrowthMin && !e.capGrowthMax && (v.capGrowthAvg < v.capGrowthMin || v.capGrowthAvg > v.capGrowthMax))
      e.capGrowthAvg = 'The average must be inside the range (' + signedPct(v.capGrowthMin) + ' to ' + signedPct(v.capGrowthMax) + ').';
    range('revenueSharePct', 'Revenue sharing must be 10%–100% of local revenue, in whole percents.');
    // the highest veteran minimum must fit under the lowest maximum (a 0-season player's)
    if (!Object.keys(e).some(function (k) { return /^(salaryCap|minSalary|minSalaryPct|maxSalary|maxSalaryPct|minSalaryMode|maxSalaryMode)$/.test(k); })) {
      var topMin = minimumFor(v, 10, v.salaryCap), lowMax = maximumFor(v, 0, v.salaryCap);
      if (topMin > lowMax) e[v.minSalaryMode === 'fixed' ? 'minSalary' : 'minSalaryPct'] = 'The minimum salary is too high: a 10-season veteran’s minimum (' + moneyLabel(topMin) + ') is above the maximum salary for a newcomer (' + moneyLabel(lowMax) + ').';
      else if (minimumFor(v, 0, v.salaryCap) > v.salaryCap) e[v.minSalaryMode === 'fixed' ? 'minSalary' : 'minSalaryPct'] = 'The minimum salary can’t exceed the salary cap.';
      // a hard cap must leave room for a full roster of first-year minimums
      var n = Number.isInteger(int(r.rosterSize)) ? int(r.rosterSize) : 15;
      if (!e.capType && v.capType === 'hard' && minimumFor(v, 0, v.salaryCap) * n > v.salaryCap) e.capType = 'A hard cap needs room for a full roster: ' + n + ' players at the minimum (' + moneyLabel(minimumFor(v, 0, v.salaryCap) * n) + ') cost more than the ' + moneyLabel(v.salaryCap) + ' cap.';
    }
    return { values: v, errors: e };
  }

  /** Valid but probably unintended (rosterSize: the league's). -> [text] */
  function warnings(rules, rosterSize) {
    var r = read(rules), out = [], n = rosterSize || 15, min = minimumFor(r, 0, r.salaryCap);
    if (min * n > r.salaryCap && r.capType === 'soft') out.push('A ' + n + '-player roster at the minimum salary (' + moneyLabel(min * n) + ') costs more than the cap: every team will rely on the minimum-salary exception' + (r.minException === 'off' ? ', which is off.' : '.'));
    if (r.luxuryTax === r.salaryCap && r.capType === 'soft' && r.taxEnabled === 'on') out.push('The luxury tax threshold equals the cap: any team over the cap pays tax.');
    if (r.capType === 'hard' && r.taxEnabled === 'on') out.push('With a hard cap, only a team already over the cap when it took effect can reach the luxury tax line.');
    if (r.capGrowthMode !== 'none' && r.capGrowthScale === 'off' && (r.capGrowthMode === 'fixed' ? r.capGrowthPct : r.capGrowthMax) > 0) out.push('The cap grows but its thresholds don’t: the luxury tax line and minimum payroll will fall behind it' + (r.minSalaryMode === 'fixed' || r.maxSalaryMode === 'fixed' ? ', and so will the fixed minimum or maximum salary.' : '.'));
    var ex = expectedRate(r);
    if (ex > 0) { var p50 = project(r, 50); if (p50.limit) out.push('At ' + signedPct(ex) + ' a season the cap reaches the ' + moneyLabel(LIMITS.salaryCap.max) + ' limit (or another money rule its limit) in about ' + p50.limit + ' seasons; growth stops there.'); else if (ex >= 800) out.push('At ' + signedPct(ex) + ' a season the cap would be about ' + moneyLabel(p50.salaryCap) + ' after 50 seasons.'); }
    if (r.capGrowthMode === 'random' && r.capGrowthSd > 0 && r.capGrowthMin !== r.capGrowthMax && Math.abs((r.capGrowthMin + r.capGrowthMax) / 2 - r.capGrowthAvg) > r.capGrowthSd / 2)
      out.push('The average isn’t centred in the range: the bounds cut one side of the distribution more, so the observed long-run average will drift toward the middle of the range.');
    if (r.capGrowthMode !== 'none' && (r.capGrowthMode === 'fixed' ? r.capGrowthPct : r.capGrowthMin) < 0 && r.capType === 'hard') out.push('A shrinking hard cap can leave teams over it: they keep their contracts and can only shed salary until they’re back under.');
    if (r.minPayrollEnabled === 'on' && r.minPayroll > r.salaryCap * 0.95 && r.capType === 'hard') out.push('The minimum payroll is within 5% of a hard cap: teams have almost no room between them.');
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
  function growthText(r) {
    if (r.capGrowthMode === 'none') return 'None';
    var g = r.capGrowthMode === 'fixed' ? signedPct(r.capGrowthPct) + ' a season'
      : r.capGrowthSd === 0 || r.capGrowthMin === r.capGrowthMax ? 'Inflation of ' + signedPct(expectedRate(r)) + ' a season'
      : 'Inflation averaging ' + signedPct(r.capGrowthAvg) + ' (standard deviation ' + pctLabel(r.capGrowthSd) + '), ' + signedPct(r.capGrowthMin) + ' to ' + signedPct(r.capGrowthMax) + ' a season';
    return g + (r.capGrowthScale === 'on' ? ', thresholds scale with the cap' : ', thresholds kept as set');
  }
  function sharingText(r) {
    var a = r.revenueSharing === 'on' ? r.revenueSharePct + '% of local revenue pooled and split equally' : 'Off';
    return a + (r.taxEnabled === 'on' ? (r.taxDistribution === 'on' ? '; luxury tax to non-taxpayers' : '; luxury tax leaves the league') : '');
  }
  function signedPct(h) { return (h > 0 ? '+' : h < 0 ? '−' : '') + pctLabel(Math.abs(h)); }
  /** -> [{ key, label, value }] */
  function summary(rules) {
    var r = read(rules), ex = [], soft = r.capType === 'soft';
    if (soft && r.birdRights === 'on') ex.push('Bird rights (re-signing your own players)');
    if (soft && r.minException === 'on') ex.push('Minimum-salary exception');
    ex.push('Rookie scale');
    if (r.hardship === 'on' && r.tenDay === 'on') ex.push('Hardship');
    var tm = tradeMatch(r);
    var g = ['full'].concat(r.partialGuarantees === 'on' ? ['partial'] : [], r.nonGuaranteed === 'on' ? ['non-guaranteed'] : []);
    var o = [].concat(r.playerOptions === 'on' ? ['player'] : [], r.teamOptions === 'on' ? ['team'] : []);
    return [
      { key: 'capType', label: 'Salary cap type', value: OPTIONS.capType[r.capType].label },
      { key: 'cap', label: r.capType === 'none' ? 'Salary reference (no cap)' : 'Salary cap', value: moneyLabel(r.salaryCap) },
      { key: 'minPayroll', label: 'Minimum payroll', value: r.minPayrollEnabled === 'on' ? moneyLabel(r.minPayroll) + ' · ' + OPTIONS.minPayrollPenalty[r.minPayrollPenalty].label.toLowerCase() : 'Off' },
      { key: 'tax', label: 'Luxury tax threshold', value: r.taxEnabled === 'on' ? moneyLabel(r.luxuryTax) : 'No luxury tax' },
      { key: 'taxRate', label: 'Luxury tax', value: r.taxEnabled === 'on' ? taxText(r) : 'Off' },
      { key: 'trades', label: 'Trade salary matching', value: tm ? Math.round(tm * 100) + '% of outgoing salary for teams over the cap' : r.capType === 'hard' ? 'None (payrolls must stay under the hard cap)' : 'None' },
      { key: 'sharing', label: 'Revenue sharing', value: sharingText(r) },
      { key: 'budgets', label: 'Franchise budgets', value: r.budgets === 'on' ? 'On' : 'Off (every team at Standard)' },
      { key: 'min', label: 'Minimum salary', value: minText(r) + ' (veteran minimums higher)' },
      { key: 'max', label: 'Maximum salary', value: maxText(r) },
      { key: 'years', label: 'Maximum contract length', value: r.maxYears + ' seasons (re-signing own players: ' + r.maxYearsOwn + ')' },
      { key: 'raise', label: 'Annual raises', value: r.maxRaise ? r.maxRaise + '% a season' : 'None (flat salaries)' },
      { key: 'guarantees', label: 'Guarantee types', value: g.join(', ') },
      { key: 'options', label: 'Contract options', value: o.length ? o.join(' and ') + ' options' : 'None' },
      { key: 'tenDay', label: '10-day contracts', value: r.tenDay === 'on' ? r.tenDayDays + ' days, up to ' + r.tenDayMax + ' per player and team' : 'Off' },
      { key: 'exceptions', label: 'Enabled exceptions', value: ex.join(', ') },
      { key: 'growth', label: 'Annual financial growth', value: growthText(r) }
    ];
  }
  /** Hypothetical payroll against these rules (changes nothing). -> { payroll, capSpace, overCap, overTax, tax } */
  function preview(rules, payroll) {
    var r = read(rules), p = Math.max(0, Math.round(payroll || 0));
    return { payroll: p, capSpace: r.salaryCap - p, overCap: Math.max(0, p - r.salaryCap), overTax: Math.max(0, p - r.luxuryTax), tax: taxBill(r, p),
      floorShortfall: r.minPayrollEnabled === 'on' ? Math.max(0, r.minPayroll - p) : 0,
      penalty: r.minPayrollEnabled !== 'on' || r.minPayrollPenalty === 'warning' ? 0 : Math.max(0, r.minPayroll - p) };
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
    if (key === 'tradeMatchPct') return v + '% of outgoing salary';
    if (key === 'capGrowthPct' || key === 'capGrowthMin' || key === 'capGrowthMax' || key === 'capGrowthAvg') return signedPct(Number(v));
    if (key === 'capGrowthSd') return pctLabel(Number(v));
    return (OPTIONS[key] && OPTIONS[key][v] && OPTIONS[key][v].label) || String(v);
  }

  return {
    KEYS: KEYS, NEW_KEYS: NEW_KEYS, KEYS_59: KEYS_59, KEYS_60: KEYS_60, KEYS_61: KEYS_61, KEYS_62: KEYS_62, KEYS_63: KEYS_63, GROWTH: GROWTH, PRESETS: PRESETS, presetOf: presetOf,
    INFLATION_PRESETS: INFLATION_PRESETS, inflationPresetOf: inflationPresetOf, expectedRate: expectedRate, project: project, legacyAvg: legacyAvg, legacySd: legacySd,
    growthRate: growthRate, grow: grow, roundMoney: roundMoney, minPayrollOn: minPayrollOn, signedPct: signedPct, legacyFloor: legacyFloor, DEFAULTS: DEFAULTS, LEGACY: LEGACY, MONEY: MONEY, LIMITS: LIMITS, OPTIONS: OPTIONS,
    read: read, validate: validate, warnings: warnings, summary: summary, preview: preview, valueLabel: valueLabel,
    minimumFor: minimumFor, maximumFor: maximumFor, maxYears: maxYears, raise: raise, guaranteeAllowed: guaranteeAllowed, optionAllowed: optionAllowed,
    tenDay: tenDay, hardship: hardship, capType: capType, tradeMatch: tradeMatch, budgetsOn: budgetsOn, capFit: capFit, financeConfig: financeConfig, taxBill: taxBill, parseRates: parseRates, moneyLabel: moneyLabel
  };
});
