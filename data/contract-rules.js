/* ==========================================================================
   HOOPS DYNASTY — league contract rules (single source)
   Every amount is a share of the league's salary cap (league rules), so
   custom caps scale everything. Modeled on the structure of the NBA's
   collective bargaining agreement, simplified where the game has no
   matching mechanic yet (documented below).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDContractRules = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Minimum salary by years of experience (share of the cap), 10+ = last
  var MINIMUM = [0.0082, 0.0132, 0.0148, 0.0153, 0.0159, 0.0172, 0.0185, 0.0198, 0.0211, 0.0212, 0.0235];

  // Maximum salary by years of experience (first-year salary, share of cap)
  var MAXIMUM = [
    { minExp: 10, share: 0.35 },
    { minExp: 7, share: 0.30 },
    { minExp: 0, share: 0.25 }
  ];
  // "Supermax" (designated veteran) requires award eligibility (MVP / All-League /
  // DPOY in recent seasons). Awards aren't simulated yet, so it is never assigned.
  var SUPERMAX = { share: 0.35, minExp: 7, maxExp: 9, requiresAwards: true };

  // Rookie scale: first-round picks, four seasons (years 3 and 4 team options)
  var ROOKIE = {
    YEARS: 4,
    FIRST_PICK_SHARE: 0.0715, LAST_PICK_SHARE: 0.0158, CURVE: 1.6,
    RAISES: [1, 1.05, 1.05, 1.1],             // year-over-year multipliers
    TEAM_OPTION_YEARS: [3, 4]
  };

  var RAISE = 0.05;                          // annual raise on veteran deals
  var PAYDAYS = 12;                          // semi-monthly paychecks, Nov 15 – Apr 30

  // Contract types the game can create today; others are architecture only
  var TYPES = {
    'rookie-scale': { label: 'Rookie Scale', supported: true },
    'veteran': { label: 'Veteran', supported: true },
    'minimum': { label: 'Minimum', supported: true },
    'maximum': { label: 'Maximum', supported: true },
    'supermax': { label: 'Designated Veteran (Supermax)', supported: false, note: 'requires awards' },
    'two-way': { label: 'Two-Way', supported: false, note: 'requires two-way roster slots' },
    'short-term': { label: 'Short-Term', supported: false, note: 'requires in-season signings' },
    '10-day': { label: '10-Day', supported: true },
    'hardship-10-day': { label: 'Hardship 10-Day', supported: true }
  };

  /* Salary guarantees. A non- or partially-guaranteed season vests in full on the
     league guarantee date of that season (NBA-style: January 10 of the season's
     second calendar year) if the player is still under contract. A season signed
     after its guarantee date is guaranteed at signing (the deadline has passed). */
  var GUARANTEE_DATE = { month: 1, day: 10 };
  var GUARANTEE_KINDS = ['full', 'partial', 'none'];
  var PARTIAL_RANGE = { min: 0.1, max: 0.9, step: 0.05 };   // share of the salary guaranteed
  // the season calendar service (scripts/season.js) when loaded: single-calendar-year seasons move these dates
  function seasonDates(Y) {
    var Sn = typeof module === 'object' && module.exports ? require('../scripts/season.js') : (typeof HDSeason !== 'undefined' ? HDSeason : null);
    return Sn && Sn.dates ? Sn.dates(Y) : null;
  }
  function guaranteeDate(seasonYear) {
    var sd = seasonDates(seasonYear);
    if (sd) return sd.guarantee;
    return (seasonYear + 1) + '-' + String(GUARANTEE_DATE.month).padStart(2, '0') + '-' + String(GUARANTEE_DATE.day).padStart(2, '0');
  }

  /* 10-day contracts (NBA-style defaults). From January 5 of the season's second
     calendar year; 10 calendar days or 3 team games, whichever is longer; the
     prorated minimum (minimum for his experience × days / regular-season days);
     at most 2 standard 10-day deals with the same team in a season, then a
     standard contract or free agency; a roster spot; never into the postseason;
     no options, no multi-year terms. Hardship 10-day deals are not counted
     toward the limit, may start any time in the regular season and are cut
     short at the end of the regular season. */
  var TEN_DAY = { opens: { month: 1, day: 5 }, days: 10, games: 3, maxPerTeam: 2 };
  function tenDayOpens(seasonYear) {
    var sd = seasonDates(seasonYear);
    if (sd) return sd.tenDay;
    return (seasonYear + 1) + '-' + String(TEN_DAY.opens.month).padStart(2, '0') + '-' + String(TEN_DAY.opens.day).padStart(2, '0');
  }
  function proratedMinimum(exp, cap, days, seasonDays, rules) {
    return Math.round(minimumFor(exp, cap, rules) * Math.max(0, days) / Math.max(1, seasonDays));
  }
  /** Annual raise for multi-year deals (a fraction). */
  function raiseOf(rules) { return rules && FR() ? FR().raise(rules) : RAISE; }
  /** 10-day terms: { on, days, games, maxPerTeam, anyTime } */
  function tenDayTerms(rules) {
    var t = rules && FR() ? FR().tenDay(rules) : { on: true, days: TEN_DAY.days, maxPerTeam: TEN_DAY.maxPerTeam, anyTime: false };
    return { on: t.on, days: t.days, games: TEN_DAY.games, maxPerTeam: t.maxPerTeam, anyTime: t.anyTime };
  }

  /* Hardship exceptions (NBA-style defaults; league rules hardshipPlayers /
     hardshipGames / hardshipDays override them): at least 4 rostered players out
     with qualifying injuries or illnesses, each having missed 3+ consecutive team
     games and expected out about 2 more weeks. One extra roster spot per
     qualifying player beyond the threshold minus one (4 out: +1), at most
     HARDSHIP.maxSpots. Needs injury tracking; without it hardship is unavailable. */
  var HARDSHIP = { players: 4, games: 3, days: 14, maxSpots: 3,
    ranges: { players: [2, 8], games: [1, 10], days: [3, 42] } };

  /* League Financial Rules (scripts/financial-rules.js): pass the league's rules and the minimum,
     maximum, raise and 10-day terms follow them; without rules, the classic values below. */
  function FR() { return typeof module === 'object' && module.exports ? require('../scripts/financial-rules.js') : (typeof HDFinancialRules !== 'undefined' ? HDFinancialRules : null); }   // eslint-disable-line no-undef
  function minimumFor(exp, cap, rules) {
    if (rules && FR()) return FR().minimumFor(rules, exp, cap);
    return Math.round(cap * MINIMUM[Math.max(0, Math.min(MINIMUM.length - 1, exp))]);
  }
  function maximumFor(exp, cap, rules) {
    if (rules && FR()) return FR().maximumFor(rules, exp, cap);
    for (var i = 0; i < MAXIMUM.length; i++) if (exp >= MAXIMUM[i].minExp) return Math.round(cap * MAXIMUM[i].share);
    return Math.round(cap * MAXIMUM[MAXIMUM.length - 1].share);
  }
  function rookieScale(pick, cap) {
    var p = Math.max(1, Math.min(30, pick));
    var share = ROOKIE.LAST_PICK_SHARE + (ROOKIE.FIRST_PICK_SHARE - ROOKIE.LAST_PICK_SHARE) * Math.pow((30 - p) / 29, ROOKIE.CURVE);
    return Math.round(cap * share);
  }

  /* Free agency (implemented rule): a player finishing a rookie-scale
     contract becomes a Restricted Free Agent (subject to a qualifying
     offer); everyone else becomes Unrestricted. */
  function freeAgencyStatus(contract) { return contract && contract.type === 'rookie-scale' ? 'RFA' : 'UFA'; }

  return {
    MINIMUM: MINIMUM, MAXIMUM: MAXIMUM, SUPERMAX: SUPERMAX, ROOKIE: ROOKIE, RAISE: RAISE, PAYDAYS: PAYDAYS, TYPES: TYPES,
    minimumFor: minimumFor, maximumFor: maximumFor, rookieScale: rookieScale, freeAgencyStatus: freeAgencyStatus,
    GUARANTEE_DATE: GUARANTEE_DATE, GUARANTEE_KINDS: GUARANTEE_KINDS, PARTIAL_RANGE: PARTIAL_RANGE, guaranteeDate: guaranteeDate,
    TEN_DAY: TEN_DAY, tenDayOpens: tenDayOpens, proratedMinimum: proratedMinimum, HARDSHIP: HARDSHIP,
    raiseOf: raiseOf, tenDayTerms: tenDayTerms
  };
});
