/* ==========================================================================
   HOOPS DYNASTY — Player Life Events rules (model: no DOM, no save writes)
   League rules behind Settings › Player Life Events. Flat keys in
   save.league.rules (HDDynasty.DEFAULT_RULES), RULE_TIMING 'anytime': a
   change applies to people generated from then on and never rewrites a
   family that already exists (scripts/family.js).

     lifeSiblingRate  0..100 (2)   % chance that a newly generated player (a
                                   draft prospect or a generated free agent)
                                   is the sibling of someone already in the
                                   league's history (active, free agent,
                                   prospect or retired). 0 = off.
     lifeChildRate    0..100 (2)   % chance that a newly generated player is
                                   the son or daughter of a player in the
                                   league's history. 0 = off.

   Both are evaluated once per new player, on the player's own seeded stream
   (scripts/family.js): a reload or a second pass never rolls again. When
   the roll hits but no believable relative exists (age, generation), the
   player is simply unrelated. Rates take up to two decimals.

   Pregnancy and maternity leave (scripts/maternity.js):
     lifePregnancy        'on' | 'off' (on)  pregnancy events for eligible players
     lifePregnancyRate    0..100 (1)     % chance per eligible player per year
                                         (rolled as a daily share of it, so events
                                         spread over the calendar). 0 = none.
     lifeMaternityLeave   'on' | 'off' (on)  a pregnancy leads to maternity leave
                                         (unavailable); off: the player stays available
     lifeLeaveMin / Max   30..730 days (180 / 365)  total leave, calendar days
     lifeRecoveryMin / Max 0..365 days (30 / 120)   postpartum recovery: the last
                                         part of the leave (Max ≤ the leave minimum)
     lifeSalaryProtection 0..100 % (100)  share of salary paid during the leave
     lifeReplacements     'on' | 'off' (on)  a player on leave lets the team sign a
                                         temporary replacement (the hardship exception)
     lifeCapRelief        'on' | 'off' (on)  her cap hit leaves the team's cap
                                         payroll while she is on leave (the salary
                                         is still owed and paid)
   The leave settings are copied onto each pregnancy when it is announced, so a
   change applies to later events and never rewrites an active leave.

   Tragic death events (Settings › League Events; scripts/deaths.js):
     deathEvents      'on' | 'off' (off)  rare tragic deaths
     deathRate        0..5 (0.02)    % chance per eligible person per year (rolled
                                     as a daily share of it). 0 = none.
     deathPlayers     'on' | 'off' (on)  active players (rosters and free agents)
     deathRetired     'on' | 'off' (on)  retired players (up to CONFIG.retiredAgeMax
                                     in deaths.js: ordinary age-related mortality
                                     is not modeled)
     deathCoaches     'on' | 'off' (on)  employed head and assistant coaches
     deathOwners      'on' | 'off' (on)  team owners
   Every person in Hoops Dynasty is fictional (generated, or the fictional
   catalogs in data/), so no real individual is ever eligible. That is also
   why there is no "fictional life events for real players" switch: the game
   has no real players to exempt.

   AI league activity (Settings › League Events):
     aiTradeFrequency 0..5 (1.00)    multiplier on how often two CPU teams explore a
                                     trade (scripts/trades.js process); 0 = no AI-to-AI
                                     trades. Valuation, legality and cooldowns never change.
     aiJerseys        'on' | 'off' (on)  CPU franchises retire the numbers of their
                                     greats (scripts/jerseys.js)
   LEAGUE_KEYS = these two + DEATH_KEYS (the League Events category).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDLifeRules = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // type: 'rate' (%, two decimals), 'mult' (×, two decimals), 'days' / 'pct' (whole numbers), 'toggle' ('on' | 'off')
  var TYPES = Object.freeze({
    lifeSiblingRate: 'rate', lifeChildRate: 'rate', lifePregnancy: 'toggle', lifePregnancyRate: 'rate', lifeMaternityLeave: 'toggle',
    lifeLeaveMin: 'days', lifeLeaveMax: 'days', lifeRecoveryMin: 'days', lifeRecoveryMax: 'days', lifeSalaryProtection: 'pct',
    lifeReplacements: 'toggle', lifeCapRelief: 'toggle',
    deathEvents: 'toggle', deathRate: 'rate', deathPlayers: 'toggle', deathRetired: 'toggle', deathCoaches: 'toggle', deathOwners: 'toggle',
    aiTradeFrequency: 'mult', aiJerseys: 'toggle'
  });
  var KEYS = Object.keys(TYPES);
  var FAMILY_KEYS = ['lifeSiblingRate', 'lifeChildRate'];
  var DEATH_KEYS = ['deathEvents', 'deathRate', 'deathPlayers', 'deathRetired', 'deathCoaches', 'deathOwners'];
  var LEAGUE_KEYS = ['aiTradeFrequency', 'aiJerseys'].concat(DEATH_KEYS);
  var MATERNITY_KEYS = KEYS.filter(function (k) { return FAMILY_KEYS.indexOf(k) === -1 && LEAGUE_KEYS.indexOf(k) === -1; });
  var DEFAULTS = Object.freeze({ lifeSiblingRate: 2, lifeChildRate: 2, lifePregnancy: 'on', lifePregnancyRate: 1, lifeMaternityLeave: 'on',
    lifeLeaveMin: 180, lifeLeaveMax: 365, lifeRecoveryMin: 30, lifeRecoveryMax: 120, lifeSalaryProtection: 100, lifeReplacements: 'on', lifeCapRelief: 'on',
    deathEvents: 'off', deathRate: 0.02, deathPlayers: 'on', deathRetired: 'on', deathCoaches: 'on', deathOwners: 'on',
    aiTradeFrequency: 1, aiJerseys: 'on' });
  var LIMITS = Object.freeze({ lifeSiblingRate: [0, 100], lifeChildRate: [0, 100], lifePregnancyRate: [0, 100],
    lifeLeaveMin: [30, 730], lifeLeaveMax: [30, 730], lifeRecoveryMin: [0, 365], lifeRecoveryMax: [0, 365], lifeSalaryProtection: [0, 100], deathRate: [0, 5], aiTradeFrequency: [0, 5] });
  var LABELS = Object.freeze({ lifeSiblingRate: 'Sibling Rate', lifeChildRate: 'Child Rate', lifePregnancy: 'Pregnancy Events',
    lifePregnancyRate: 'Annual Pregnancy Rate', lifeMaternityLeave: 'Maternity Leave', lifeLeaveMin: 'Maternity leave minimum',
    lifeLeaveMax: 'Maternity leave maximum', lifeRecoveryMin: 'Postpartum recovery minimum', lifeRecoveryMax: 'Postpartum recovery maximum',
    lifeSalaryProtection: 'Maternity Salary Protection', lifeReplacements: 'Temporary Roster Replacements', lifeCapRelief: 'Maternity Salary Cap Relief',
    deathEvents: 'Tragic Death Events', deathRate: 'Annual Tragic Death Rate', deathPlayers: 'Active players', deathRetired: 'Retired players',
    deathCoaches: 'Coaches', deathOwners: 'Owners', aiTradeFrequency: 'AI-to-AI Trade Frequency', aiJerseys: 'AI Jersey Retirements' });
  var HELP = Object.freeze({
    lifeSiblingRate: 'Chance that each newly generated player (draft prospects and generated free agents) is the brother, sister, half-sibling or twin of a player already in this league’s history. 0% turns it off.',
    lifeChildRate: 'Chance that each newly generated player is the son or daughter of a current or former player in this league. The parent was at least 18 at the birth. 0% turns it off.',
    lifePregnancy: 'Pregnancy events for women players aged 18–40 (players and free agents). Never for minors, and never two at once for one player.',
    lifePregnancyRate: 'Chance per eligible player per year (not per game or per day). Events are spread across the whole calendar.',
    lifeMaternityLeave: 'A pregnancy leads to maternity leave: the player is unavailable for games until the return date. Off: the player stays available.',
    lifeLeave: 'Total time away, in calendar days (it can span seasons). Gameplay settings, not medical advice.',
    lifeRecovery: 'Postpartum recovery is the last part of the leave, in calendar days.',
    lifeSalaryProtection: 'Share of the player’s salary paid during the leave. 100% = full pay.',
    lifeReplacements: 'During the leave, the team can sign a temporary replacement through the hardship exception (needs hardship exceptions and 10-day contracts on in Financial Rules).',
    lifeCapRelief: 'During the leave, the player’s cap hit doesn’t count toward the team’s cap room. The salary is still owed and paid, and the luxury tax and minimum payroll still use the full payroll.',
    deathEvents: 'Rare, unexpected deaths of fictional league personnel. Off by default. Stories are respectful and never describe circumstances.',
    deathRate: 'Chance per eligible person per year (not per game or per day). Events are spread across the calendar.',
    aiTradeFrequency: 'How often CPU teams explore trades with each other: 1.00 is the standard pace, 0 turns AI-to-AI trades off, 2.00 is a busy market. CPU teams still only accept deals that make sense for them, and every trade rule still applies.',
    aiJerseys: 'CPU franchises may retire the numbers of their greats after they retire, based on what they did for that franchise (seasons, records, titles, honors, playoffs). The Hall of Fame isn’t required, and nobody qualifies automatically. Your own franchise is left out: the AI never retires a number for you.',
    deathPopulation: 'Who can be affected. Retired players are eligible up to age 75: this is a rare tragic event, not age-related mortality, which the game doesn’t model.'
  });

  function num(v) { return typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.trim().replace(/%$/, '')) : NaN; }
  function clean(v) { return Math.round(v * 100) / 100; }
  function fmt(v) { return String(clean(v)) + '%'; }

  function unit(k) { return TYPES[k] === 'days' ? ' days' : TYPES[k] === 'mult' ? '×' : '%'; }
  function one(rules, k) {
    var raw = rules ? rules[k] : undefined;
    if (TYPES[k] === 'toggle') return raw === 'on' || raw === 'off' ? raw : raw === true ? 'on' : raw === false ? 'off' : DEFAULTS[k];
    var v = num(raw), L = LIMITS[k];
    if (!isFinite(v) || v < L[0] || v > L[1]) return DEFAULTS[k];
    return TYPES[k] === 'rate' || TYPES[k] === 'mult' ? clean(v) : Math.round(v);
  }

  /** Rules with every life-event key valid (missing or bad → default; ranges in order). */
  function normalize(rules) {
    var o = {};
    KEYS.forEach(function (k) { o[k] = one(rules, k); });
    if (o.lifeLeaveMin > o.lifeLeaveMax) { o.lifeLeaveMin = DEFAULTS.lifeLeaveMin; o.lifeLeaveMax = DEFAULTS.lifeLeaveMax; }
    if (o.lifeRecoveryMin > o.lifeRecoveryMax || o.lifeRecoveryMax > o.lifeLeaveMin) {
      o.lifeRecoveryMin = Math.min(DEFAULTS.lifeRecoveryMin, o.lifeLeaveMin); o.lifeRecoveryMax = Math.min(DEFAULTS.lifeRecoveryMax, o.lifeLeaveMin);
    }
    return o;
  }

  /** -> [{ key, message }] for values that can't be used. Missing keys are fine (the default). */
  function validate(rules) {
    var errs = [], bad = {};
    KEYS.forEach(function (k) {
      if (!rules || rules[k] === undefined || rules[k] === null || rules[k] === '') return;
      if (TYPES[k] === 'toggle') { if (!(rules[k] === 'on' || rules[k] === 'off' || rules[k] === true || rules[k] === false)) { errs.push({ key: k, message: LABELS[k] + ' must be on or off.' }); bad[k] = 1; } return; }
      var v = num(rules[k]), L = LIMITS[k], err = null;
      if (!isFinite(v)) err = LABELS[k] + ' must be a number.';
      else if (v < L[0] || v > L[1]) err = LABELS[k] + ' must be between ' + L[0] + unit(k) + ' and ' + L[1] + unit(k) + '.';
      else if ((TYPES[k] === 'rate' || TYPES[k] === 'mult') && Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) err = LABELS[k] + ' takes at most two decimals.';
      else if (TYPES[k] !== 'rate' && TYPES[k] !== 'mult' && Math.abs(v - Math.round(v)) > 1e-9) err = LABELS[k] + ' must be a whole number.';
      if (err) { errs.push({ key: k, message: err }); bad[k] = 1; }
    });
    function val(k) { return rules && rules[k] !== undefined && rules[k] !== null && rules[k] !== '' && !bad[k] ? num(rules[k]) : DEFAULTS[k]; }
    if (!bad.lifeLeaveMin && !bad.lifeLeaveMax && val('lifeLeaveMin') > val('lifeLeaveMax'))
      errs.push({ key: 'lifeLeaveMax', message: 'The maternity leave maximum can’t be shorter than the minimum.' });
    else if (!bad.lifeRecoveryMin && !bad.lifeRecoveryMax && val('lifeRecoveryMin') > val('lifeRecoveryMax'))
      errs.push({ key: 'lifeRecoveryMax', message: 'The postpartum recovery maximum can’t be shorter than the minimum.' });
    else if (!bad.lifeRecoveryMax && !bad.lifeLeaveMin && val('lifeRecoveryMax') > val('lifeLeaveMin'))
      errs.push({ key: 'lifeRecoveryMax', message: 'Postpartum recovery is part of the leave: its maximum can’t be longer than the leave minimum (' + val('lifeLeaveMin') + ' days).' });
    return errs;
  }

  /** The probability (0..1) of one roll (rate keys). */
  function chance(rules, k) { return normalize(rules)[k] / 100; }
  /** The daily share of an annual chance: 1 − (1 − p)^(1/365.25), so a year of days adds up to p. */
  function daily(annual) { return annual >= 1 ? 1 : annual <= 0 ? 0 : 1 - Math.pow(1 - annual, 1 / 365.25); }

  /** Expected count among n new players at this rate (a long-run average, not a promise). */
  function expected(rules, k, n) { return chance(rules, k) * n; }

  function valueLabel(k, v) {
    if (TYPES[k] === 'toggle') return v === 'on' || v === true ? 'On' : v === 'off' || v === false ? 'Off' : '—';
    var x = num(v);
    return !isFinite(x) ? '—' : TYPES[k] === 'days' ? Math.round(x) + ' days' : TYPES[k] === 'pct' ? Math.round(x) + '%' : TYPES[k] === 'mult' ? clean(x).toFixed(2) + '×' : fmt(x);
  }

  return { KEYS: KEYS, FAMILY_KEYS: FAMILY_KEYS, MATERNITY_KEYS: MATERNITY_KEYS, DEATH_KEYS: DEATH_KEYS, LEAGUE_KEYS: LEAGUE_KEYS, TYPES: TYPES, DEFAULTS: DEFAULTS, LIMITS: LIMITS, LABELS: LABELS, HELP: HELP,
    normalize: normalize, validate: validate, chance: chance, daily: daily, expected: expected, valueLabel: valueLabel };
});
