/* ==========================================================================
   HOOPS DYNASTY — Draft & Lottery rules (model: no DOM, no save writes)
   The league rules behind Settings › Draft & Lottery and New Dynasty › League
   Rules, their validation, and the arithmetic the draft (scripts/draft.js),
   trades (scripts/trades.js) and the settings screens share: lottery weights,
   exact (or simulated) lottery odds, eligible lottery teams for a league
   structure, prospect-class size, age weights and class quality.

   Rules (flat keys in save.league.rules, HDDynasty.DEFAULT_RULES):
     draftEnabled        'on' | 'off'          annual rookie draft. Off: no lottery, no draft, no new
                                              picks; each year's incoming class enters free agency on
                                              draft night. History and existing picks are never deleted.
     draftRounds         1..7                 selections = teams × rounds (forfeited picks aside)
     lotteryEnabled      'on' | 'off'          off = inverse standings (the same as format 'inverse')
     lotteryFormat       'weighted' | 'equal' | 'custom' | 'inverse'
     lotteryEligibility  'non-playoff' | 'bottom' | 'all'   non-playoff: every team outside the main
                                              bracket (play-in losers included)
     lotteryBottom       2..60                'bottom': the N worst records
     lotteryDraws        1..40                picks decided by drawings (never more than the lottery teams)
     lotteryOdds         '' | 'p1,p2,…'       custom first-pick odds (percent, one decimal) per lottery
                                              position, worst record first, totalling exactly 100. ''
                                              = the weighted defaults. A list made for another number
                                              of lottery teams is resampled to fit (resample).
     draftMinAge         17..22               eligibility: age on opening day of the rookie season
     draftMaxAge         min..26              oldest age of ordinarily generated prospects
     draftClassSize      'auto' | 'custom'    auto: max(picks + 10, picks × 1.5)
     draftClassCustom    10..400
     draftQuality        'very-weak' | 'weak' | 'normal' | 'strong' | 'very-strong' | 'random'
     pickTrading         'on' | 'off'          off: no pick can be added to a new trade (ownership kept)
     pickProtections     'on' | 'off'          off: no new protected-pick agreements (existing ones stay until resolved;
                                               scripts/pick-protections.js)
     pickSwaps           'on' | 'off'          off: no new swap rights (existing ones stay until resolved)
     stepienRule         'on' | 'off'
     rookieScale         'on' | 'off'          off: draftees sign at their market asking price
     rookieYears         2..5                 first-round scale length in seasons (default 4)
     rookieOptionYears   0..rookieYears-1     team options on the last N seasons of it (default 2)
     laterRoundYears     1..3                 later-round picks: a minimum deal of N seasons, every
                                              season after the first non-guaranteed (default 2)
                                              (the three apply to contracts signed from now on;
                                              rookieTerms turns them into a contract shape)
     (tradePickYears, the future pick horizon, stays in HDDynasty with its 3–7 range.)

   Lottery drawing: each draw picks one remaining team with probability
   proportional to its first-pick odds among the teams still in the drawing
   (weighted sampling without replacement), so a team wins at most one drawn
   pick and later draws redistribute the winners' share over the rest in
   proportion. Undrawn lottery teams follow in record order (worst first).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () { return node ? require('./playoff-format.js') : root.HDPlayoffFormat; });
  if (node) module.exports = api;
  else root.HDDraftRules = api;
})(typeof self !== 'undefined' ? self : this, function (PFdep) {
  'use strict';

  var KEYS = ['draftEnabled', 'draftRounds', 'lotteryEnabled', 'lotteryFormat', 'lotteryEligibility', 'lotteryBottom', 'lotteryDraws', 'lotteryOdds',
    'draftMinAge', 'draftMaxAge', 'draftClassSize', 'draftClassCustom', 'draftQuality', 'pickTrading', 'pickProtections', 'pickSwaps', 'stepienRule', 'rookieScale',
    'rookieYears', 'rookieOptionYears', 'laterRoundYears'];
  var DEFAULTS = Object.freeze({
    draftEnabled: 'on', draftRounds: 2, lotteryEnabled: 'on', lotteryFormat: 'weighted', lotteryEligibility: 'non-playoff', lotteryBottom: 14,
    lotteryDraws: 4, lotteryOdds: '', draftMinAge: 19, draftMaxAge: 23, draftClassSize: 'auto', draftClassCustom: 90, draftQuality: 'normal',
    pickTrading: 'on', pickProtections: 'on', pickSwaps: 'on', stepienRule: 'on', rookieScale: 'on',
    rookieYears: 4, rookieOptionYears: 2, laterRoundYears: 2
  });
  // Structural rules: read when a draft's order is formed (HDDynasty RULE_TIMING 'draft')
  var STRUCTURAL = ['draftEnabled', 'draftRounds', 'lotteryEnabled', 'lotteryFormat', 'lotteryEligibility', 'lotteryBottom', 'lotteryDraws', 'lotteryOdds'];
  // Read when the next class is generated
  var GENERATION = ['draftMinAge', 'draftMaxAge', 'draftClassSize', 'draftClassCustom', 'draftQuality'];
  var LIMITS = { draftRounds: { min: 1, max: 7 }, lotteryBottom: { min: 2, max: 60 }, lotteryDraws: { min: 1, max: 40 },
    draftMinAge: { min: 17, max: 22 }, draftMaxAge: { min: 17, max: 26 }, draftClassCustom: { min: 10, max: 400 },
    rookieYears: { min: 2, max: 5 }, rookieOptionYears: { min: 0, max: 4 }, laterRoundYears: { min: 1, max: 3 } };
  var ONOFF = { on: { label: 'On' }, off: { label: 'Off' } };
  var OPTIONS = {
    draftEnabled: { on: { label: 'On', detail: 'An annual rookie draft after the lottery, on draft night.' }, off: { label: 'Off', detail: 'No lottery and no draft: each year’s incoming players enter free agency on draft night and sign by negotiation. No new draft picks are created; history and existing picks are kept.' } },
    lotteryEnabled: { on: { label: 'On', detail: 'A lottery decides the top picks before the draft.' }, off: { label: 'Off', detail: 'No lottery: the order follows the regular-season standings, worst record first.' } },
    lotteryFormat: {
      weighted: { label: 'Weighted', detail: 'Worse records get better odds (scaled to the number of lottery teams).' },
      equal: { label: 'Equal odds', detail: 'Every lottery team has the same chance at each drawn pick.' },
      custom: { label: 'Custom', detail: 'You set each lottery position’s first-pick odds.' },
      inverse: { label: 'Inverse standings', detail: 'No drawing: the order follows the regular-season standings, worst record first.' }
    },
    lotteryEligibility: {
      'non-playoff': { label: 'Non-playoff teams', detail: 'Every team outside the main playoff bracket, play-in losers included.' },
      bottom: { label: 'Bottom teams', detail: 'The teams with the worst records, playoff teams included if they fall in that group.' },
      all: { label: 'All franchises', detail: 'Every franchise is in the lottery.' }
    },
    draftClassSize: { auto: { label: 'Automatic', detail: 'Enough prospects for every pick plus an undrafted pool (about 1.5 per pick).' }, custom: { label: 'Custom', detail: 'A fixed number of prospects every year.' } },
    draftQuality: {
      'very-weak': { label: 'Very weak', detail: 'Lower ratings and ceilings; franchise talents are rare (still possible).' },
      weak: { label: 'Weak', detail: 'Somewhat thinner classes.' },
      normal: { label: 'Normal', detail: 'The standard talent distribution. Classes still vary from year to year.' },
      strong: { label: 'Strong', detail: 'Deeper classes with more high-upside prospects (none guaranteed).' },
      'very-strong': { label: 'Very strong', detail: 'Much deeper classes; busts and late bloomers still happen.' },
      random: { label: 'Randomized', detail: 'Each class draws its own strength, from very weak to very strong.' }
    },
    pickTrading: { on: { label: 'On', detail: 'Draft picks can be traded.' }, off: { label: 'Off', detail: 'No pick can be added to a new trade, by you or a CPU team. Picks already traded keep their owner.' } },
    pickProtections: { on: { label: 'On', detail: 'A team trading its own pick can protect it (top 1, 3, 5 or 10, a custom range, or lottery protected), with rollover terms if it lands protected.' }, off: { label: 'Off', detail: 'No new protected picks. Protections already agreed stay in force until they resolve.' } },
    pickSwaps: { on: { label: 'On', detail: 'Teams can trade the right to swap draft picks: once the order is official, the holder takes the better of the two picks.' }, off: { label: 'Off', detail: 'No new swap rights. Swaps already agreed stay in force until they resolve.' } },
    stepienRule: { on: { label: 'On', detail: 'No trade may leave a team without a first-round pick in two consecutive future drafts (counting every first it owns, not only its own).' }, off: { label: 'Off', detail: 'Teams may trade away consecutive first-round picks.' } },
    rookieScale: { on: { label: 'On', detail: 'First-round picks sign a four-year scale deal by slot (team options in years 3 and 4); later rounds a two-year minimum, second year non-guaranteed.' }, off: { label: 'Off', detail: 'Every draftee signs at their market asking price (the free-agency demand), any round.' } }
  };
  // Class quality: overall shift, × chance of day-one players, × generational chance, + potential growth
  var QUALITY = {
    'very-weak': { shift: -3.5, ready: 0.4, gen: 0.45, growth: -2 },
    weak: { shift: -1.75, ready: 0.7, gen: 0.7, growth: -1 },
    normal: { shift: 0, ready: 1, gen: 1, growth: 0 },
    strong: { shift: 1.75, ready: 1.4, gen: 1.5, growth: 1 },
    'very-strong': { shift: 3.5, ready: 1.8, gen: 2.2, growth: 2 }
  };
  var RANDOM_LEVELS = [['very-weak', 1], ['weak', 2], ['normal', 4], ['strong', 2], ['very-strong', 1]];
  // NBA-style weights per 1000, worst record first (14 teams); scaled to other sizes by position
  var WEIGHTED = [140, 140, 140, 125, 105, 90, 75, 60, 45, 30, 20, 15, 10, 5];
  // Prospect age weights (data/rating-config.js DRAFT.AGE_WEIGHTS covers 19–23; the tails extend it)
  var AGE_TAIL = { 17: 8, 18: 18, 24: 4, 25: 2, 26: 1 };

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function int(v) { var n = typeof v === 'number' ? v : (String(v == null ? '' : v).trim() === '' ? NaN : Number(v)); return n; }

  /** The rules with every draft key present (old saves and partial input read as defaults). */
  function read(rules) {
    var r = rules || {}, out = {};
    KEYS.forEach(function (k) { out[k] = r[k] === undefined || r[k] === null ? DEFAULTS[k] : r[k]; });
    return out;
  }

  /* --- custom odds ------------------------------------------------------------------------------- */

  function parseOdds(v) {
    if (Array.isArray(v)) return v.map(Number);
    var s = String(v == null ? '' : v).trim();
    if (!s) return [];
    return s.split(',').map(function (x) { return Number(String(x).trim()); });
  }
  function oddsString(list) { return list.map(function (x) { return String(Math.round(x * 10) / 10); }).join(','); }
  // Percentages in tenths that total exactly 100 (the remainder goes to the largest entries)
  function normalize(list) {
    var sum = list.reduce(function (s, x) { return s + (x > 0 ? x : 0); }, 0);
    if (!(sum > 0)) return equalOdds(list.length);
    var raw = list.map(function (x) { return (x > 0 ? x : 0) / sum * 1000; }), t = raw.map(Math.floor), left = 1000 - t.reduce(function (s, x) { return s + x; }, 0);
    var order = raw.map(function (x, i) { return { i: i, f: x - Math.floor(x) }; }).sort(function (a, b) { return b.f - a.f || a.i - b.i; });
    for (var k = 0; k < left; k++) t[order[k % order.length].i]++;
    return t.map(function (x) { return x / 10; });
  }
  function equalOdds(L) { var a = []; for (var i = 0; i < L; i++) a.push(1); return L ? normalize(a) : []; }
  function weightedRaw(L) {
    var out = [];
    for (var i = 0; i < L; i++) out.push(L === 1 ? WEIGHTED[0] : WEIGHTED[Math.round(i * (WEIGHTED.length - 1) / (L - 1))]);
    return out;
  }
  function defaultOdds(L) { return L ? normalize(weightedRaw(L)) : []; }
  /** A custom list made for another number of lottery teams, mapped by position and renormalized. */
  function resample(list, L) {
    if (!L) return [];
    if (!list.length) return defaultOdds(L);
    if (list.length === L) return list.slice();
    var out = [];
    for (var i = 0; i < L; i++) out.push(list[L === 1 ? 0 : Math.round(i * (list.length - 1) / (L - 1))]);
    return normalize(out);
  }
  function tenths(x) { return Math.round(x * 10); }

  /* --- validation -------------------------------------------------------------------------------- */

  /** -> { values, errors } (league-independent; draws against the league: problem()) */
  function validate(input) {
    var r = input || {}, v = {}, e = {};
    function choice(k) { var x = r[k] === undefined || r[k] === null || r[k] === '' ? DEFAULTS[k] : String(r[k]); v[k] = x; if (!has(OPTIONS[k] || ONOFF, x)) e[k] = 'Choose an option.'; }
    function range(k, msg) {
      var x = r[k] === undefined || r[k] === null || r[k] === '' ? DEFAULTS[k] : int(r[k]);
      v[k] = x;
      if (!Number.isInteger(x) || x < LIMITS[k].min || x > LIMITS[k].max) e[k] = msg;
    }
    ['draftEnabled', 'lotteryEnabled', 'lotteryFormat', 'lotteryEligibility', 'draftClassSize', 'draftQuality', 'pickTrading', 'pickProtections', 'pickSwaps', 'stepienRule', 'rookieScale'].forEach(choice);
    range('draftRounds', 'Choose 1–' + LIMITS.draftRounds.max + ' rounds.');
    range('lotteryBottom', 'Bottom teams must be ' + LIMITS.lotteryBottom.min + '–' + LIMITS.lotteryBottom.max + '.');
    range('lotteryDraws', 'Randomized picks must be ' + LIMITS.lotteryDraws.min + '–' + LIMITS.lotteryDraws.max + '.');
    range('draftMinAge', 'Minimum draft age must be ' + LIMITS.draftMinAge.min + '–' + LIMITS.draftMinAge.max + '.');
    range('draftMaxAge', 'Maximum prospect age must be ' + LIMITS.draftMaxAge.min + '–' + LIMITS.draftMaxAge.max + '.');
    range('draftClassCustom', 'Class size must be ' + LIMITS.draftClassCustom.min + '–' + LIMITS.draftClassCustom.max + ' prospects.');
    range('rookieYears', 'Rookie scale length must be ' + LIMITS.rookieYears.min + '–' + LIMITS.rookieYears.max + ' seasons.');
    range('rookieOptionYears', 'Team-option seasons must be ' + LIMITS.rookieOptionYears.min + '–' + LIMITS.rookieOptionYears.max + '.');
    range('laterRoundYears', 'Later-round contracts must be ' + LIMITS.laterRoundYears.min + '–' + LIMITS.laterRoundYears.max + ' seasons.');
    if (!e.rookieYears && !e.rookieOptionYears && v.rookieOptionYears > v.rookieYears - 1) e.rookieOptionYears = 'At most ' + (v.rookieYears - 1) + ' of a ' + v.rookieYears + '-season deal can be team options: the first season is always guaranteed.';
    if (!e.draftMinAge && !e.draftMaxAge && v.draftMaxAge < v.draftMinAge) e.draftMaxAge = 'The maximum prospect age can’t be below the minimum draft age (' + v.draftMinAge + ').';
    var raw = r.lotteryOdds === undefined || r.lotteryOdds === null ? DEFAULTS.lotteryOdds : r.lotteryOdds;
    var list = parseOdds(raw);
    v.lotteryOdds = list.length ? oddsString(list) : '';
    if (v.lotteryFormat === 'custom' && list.length) {
      if (list.some(function (x) { return !isFinite(x) || x < 0 || x > 100; })) e.lotteryOdds = 'Each first-pick chance must be a percentage from 0 to 100.';
      else if (list.reduce(function (s, x) { return s + tenths(x); }, 0) !== 1000) e.lotteryOdds = 'First-pick odds must total exactly 100% (now ' + (list.reduce(function (s, x) { return s + tenths(x); }, 0) / 10) + '%). Use Normalize Odds to scale them.';
      else if (!e.lotteryDraws && list.filter(function (x) { return x > 0; }).length < Math.min(v.lotteryDraws, list.length)) e.lotteryOdds = 'At least ' + v.lotteryDraws + ' lottery positions need odds above 0% to draw ' + v.lotteryDraws + ' picks.';
    }
    return { values: v, errors: e };
  }

  /* --- league structure ------------------------------------------------------------------------- */

  function lotteryOn(rules) { var r = read(rules); return r.draftEnabled === 'on' && r.lotteryEnabled === 'on' && r.lotteryFormat !== 'inverse'; }
  function format(rules) { return lotteryOn(rules) ? read(rules).lotteryFormat : 'inverse'; }
  /** Playoff qualifiers for these rules and teams (main bracket), or null when the format doesn't fit. */
  function qualifiers(rules, teams) {
    var PF = PFdep();
    if (!PF || !teams || !teams.length) return null;
    var s = PF.structure(rules, teams);
    if (!s.pools || !s.pools.length || s.errors.length) return null;
    return s.pools.reduce(function (n, p) { return n + p.qualifiers; }, 0);
  }
  /** Lottery-eligible teams for a league of n teams (teams: for the playoff structure). */
  function eligibleCount(rules, teams, n) {
    var r = read(rules), N = n != null ? n : (teams || []).length;
    if (r.lotteryEligibility === 'all') return N;
    if (r.lotteryEligibility === 'bottom') return Math.min(r.lotteryBottom, N);
    var q = qualifiers(rules, teams);
    return Math.max(0, N - (q == null ? Math.min(N, 16) : q));
  }
  /** Raw drawing weights (any positive scale) for L lottery teams. */
  function weights(rules, L) {
    var r = read(rules);
    if (format(rules) === 'equal') { var e = []; for (var i = 0; i < L; i++) e.push(1); return e; }
    if (format(rules) === 'custom') return resample(parseOdds(r.lotteryOdds), L);
    return weightedRaw(L);
  }
  /** First-pick odds (percent, totalling 100) for L lottery teams; [] without a lottery. */
  function firstPickOdds(rules, L) {
    if (!lotteryOn(rules) || !L) return [];
    var f = format(rules);
    return f === 'custom' ? resample(parseOdds(read(rules).lotteryOdds), L) : f === 'equal' ? equalOdds(L) : defaultOdds(L);
  }
  /** Picks actually drawn: the rule, capped by the lottery teams and the teams with odds above 0. */
  function draws(rules, L, w) {
    if (!lotteryOn(rules) || !L) return 0;
    var pos = (w || weights(rules, L)).filter(function (x) { return x > 0; }).length;
    return Math.max(0, Math.min(read(rules).lotteryDraws, L, pos));
  }

  var CACHE = {};
  function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  /**
   * Where each lottery team can land. slots[i][j] = P(team at pre-lottery position i ends at
   * lottery pick j). Exact by enumeration while it's small (≤ EXACT_NODES drawing sequences),
   * otherwise estimated from SIM_TRIALS seeded simulations. -> { exact, trials, slots, best, worst }
   */
  var EXACT_NODES = 300000, SIM_TRIALS = 40000;
  function oddsTable(w, k) {
    var L = w.length, key = w.join(',') + '|' + k;
    if (CACHE[key]) return CACHE[key];
    var slots = w.map(function () { var a = []; for (var j = 0; j < L; j++) a.push(0); return a; });
    var nodes = 1; for (var q = 0; q < k; q++) nodes *= Math.max(1, L - q);
    var total = w.reduce(function (s, x) { return s + x; }, 0), exact = nodes <= EXACT_NODES, trials = 0;
    function settle(taken, prob) {
      var at = k;
      for (var i = 0; i < L; i++) if (!taken[i]) slots[i][at++] += prob;
    }
    if (!k || !(total > 0)) { for (var i0 = 0; i0 < L; i0++) slots[i0][i0] = 1; exact = true; }
    else if (exact) {
      (function walk(depth, taken, prob, left) {
        if (depth === k) { settle(taken, prob); return; }
        for (var i = 0; i < L; i++) {
          if (taken[i] || !(w[i] > 0)) continue;
          var p = prob * w[i] / left;
          slots[i][depth] += p;
          taken[i] = true; walk(depth + 1, taken, p, left - w[i]); taken[i] = false;
        }
      })(0, {}, 1, total);
    } else {
      var rnd = mulberry(L * 7919 + k * 104729), unit = 1 / SIM_TRIALS;
      trials = SIM_TRIALS;
      for (var t = 0; t < SIM_TRIALS; t++) {
        var taken = {}, left = total;
        for (var d = 0; d < k; d++) {
          var x = rnd() * left, i = 0;
          for (; i < L; i++) { if (taken[i] || !(w[i] > 0)) continue; x -= w[i]; if (x <= 0) break; }
          if (i >= L) { for (i = L - 1; i >= 0 && (taken[i] || !(w[i] > 0)); i--); }
          taken[i] = true; left -= w[i]; slots[i][d] += unit;
        }
        settle(taken, unit);
      }
    }
    var best = [], worst = [];
    slots.forEach(function (row, i) {
      var lo = null, hi = null;
      row.forEach(function (p, j) { if (p > 1e-12) { if (lo == null) lo = j; hi = j; } });
      // a simulation can miss rare outcomes: the reachable range is known exactly
      if (!exact) { lo = w[i] > 0 && k ? 0 : Math.max(i, k); hi = Math.min(L - 1, i + k); }
      best.push(lo == null ? i + 1 : lo + 1); worst.push(hi == null ? i + 1 : hi + 1);
    });
    var out = { exact: exact, trials: trials, slots: slots, best: best, worst: worst };
    CACHE[key] = out;
    return out;
  }

  /* --- prospect generation ----------------------------------------------------------------------- */

  /** Prospects in a class for n teams. */
  function classSize(rules, n) {
    var r = read(rules), picks = n * r.draftRounds;
    if (r.draftClassSize === 'custom') return r.draftClassCustom;
    return Math.max(picks + 10, Math.round(picks * 1.5));
  }
  function selections(rules, n) { return read(rules).draftEnabled === 'on' ? n * read(rules).draftRounds : 0; }
  /** Age weights for generation: the standard 19–23 table, cut or extended to the rules' range. -> [[age, w]] */
  function ageWeights(rules, base) {
    var r = read(rules), out = [];
    for (var a = r.draftMinAge; a <= r.draftMaxAge; a++) {
      var w = base && base[a] != null ? base[a] : AGE_TAIL[a];
      if (w > 0) out.push([a, w]);
    }
    return out.length ? out : [[r.draftMinAge, 1]];
  }
  function agesStandard(rules) { var r = read(rules); return r.draftMinAge === DEFAULTS.draftMinAge && r.draftMaxAge === DEFAULTS.draftMaxAge; }
  /** A class's quality level ('random': drawn per class from u in [0, 1)). */
  function qualityLevel(rules, u) {
    var q = read(rules).draftQuality;
    if (q !== 'random') return q;
    var tot = RANDOM_LEVELS.reduce(function (s, x) { return s + x[1]; }, 0), x = (u || 0) * tot;
    for (var i = 0; i < RANDOM_LEVELS.length; i++) { x -= RANDOM_LEVELS[i][1]; if (x < 0) return RANDOM_LEVELS[i][0]; }
    return 'normal';
  }

  /* --- labels ------------------------------------------------------------------------------------- */

  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  /** 1 -> '1st', 3 -> '3rd' */
  function roundShort(r) { return ordinal(r); }
  /** 1 -> 'first-round', 3 -> 'third-round' */
  function roundWord(r) { return (['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'][r - 1] || ordinal(r)) + '-round'; }
  function valueLabel(key, v) {
    if (key === 'draftRounds') return v + (Number(v) === 1 ? ' round' : ' rounds');
    if (key === 'lotteryBottom') return 'Bottom ' + v;
    if (key === 'lotteryDraws') return v + (Number(v) === 1 ? ' pick drawn' : ' picks drawn');
    if (key === 'draftMinAge' || key === 'draftMaxAge') return 'Age ' + v;
    if (key === 'draftClassCustom') return v + ' prospects';
    if (key === 'rookieYears' || key === 'laterRoundYears') return v + (Number(v) === 1 ? ' season' : ' seasons');
    if (key === 'rookieOptionYears') return Number(v) === 0 ? 'No team options' : v + (Number(v) === 1 ? ' team-option season' : ' team-option seasons');
    if (key === 'lotteryOdds') return v ? parseOdds(v).map(function (x) { return x + '%'; }).join(' · ') : 'Default weighted odds';
    var o = OPTIONS[key] || ONOFF;
    return (o[v] || {}).label || String(v);
  }

  /**
   * The settings summary for a league. ctx = { teams, n (league size), joining (new franchises
   * outside the lottery this year) }. -> [{ key, label, value }] (projected values; the official
   * draft order and class are on the Draft tab)
   */
  function summary(rules, ctx) {
    ctx = ctx || {};
    var r = read(rules), n = ctx.n != null ? ctx.n : (ctx.teams || []).length, on = r.draftEnabled === 'on';
    var L = on ? eligibleCount(rules, ctx.teams, n) : 0, f = format(rules), k = on ? draws(rules, L) : 0;
    var rows = [
      { key: 'teams', label: 'Franchises', value: String(n) },
      { key: 'draft', label: 'Rookie draft', value: on ? 'On' : 'Off (incoming players enter free agency)' }
    ];
    if (on) {
      rows.push({ key: 'rounds', label: 'Draft rounds', value: String(r.draftRounds) });
      rows.push({ key: 'selections', label: 'Expected selections', value: n + ' × ' + r.draftRounds + ' = ' + selections(rules, n) });
    }
    rows.push({ key: 'prospects', label: on ? 'Generated prospects' : 'Incoming players per year', value: String(classSize(rules, n)) });
    rows.push({ key: 'age', label: 'Draft eligibility', value: 'Age ' + r.draftMinAge + '+ (generated ' + r.draftMinAge + '–' + r.draftMaxAge + ')' });
    if (on) {
      rows.push({ key: 'format', label: 'Lottery format', value: f === 'inverse' ? 'Inverse standings (no lottery)' : OPTIONS.lotteryFormat[f].label });
      rows.push({ key: 'eligible', label: 'Lottery-eligible teams', value: f === 'inverse' ? '—' : String(L) + ' (' + OPTIONS.lotteryEligibility[r.lotteryEligibility].label.toLowerCase() + ')' });
      rows.push({ key: 'draws', label: 'Randomized selections', value: f === 'inverse' ? 'None' : String(k) });
    }
    rows.push({ key: 'quality', label: 'Draft class quality', value: OPTIONS.draftQuality[r.draftQuality].label });
    if (on) {
      rows.push({ key: 'trading', label: 'Draft pick trading', value: r.pickTrading === 'on' ? 'On' : 'Off' });
      if (r.pickTrading === 'on') rows.push({ key: 'years', label: 'Future tradable drafts', value: String((rules && rules.tradePickYears) || 7) });
      rows.push({ key: 'protections', label: 'Pick protections', value: r.pickTrading === 'on' ? (r.pickProtections === 'on' ? 'On' : 'Off (existing protections stay)') : '—' });
      rows.push({ key: 'swaps', label: 'Pick swaps', value: r.pickTrading === 'on' ? (r.pickSwaps === 'on' ? 'On' : 'Off (existing swaps stay)') : '—' });
      rows.push({ key: 'stepien', label: 'Stepien Rule', value: r.pickTrading === 'on' ? (r.stepienRule === 'on' ? 'On' : 'Off') : '—' });
      rows.push({ key: 'scale', label: 'Rookie salary scale', value: r.rookieScale === 'on' ? 'On' : 'Off (market contracts)' });
      if (r.rookieScale === 'on') rows.push({ key: 'terms', label: 'Rookie contracts', value: termsText(rules) });
    }
    return rows;
  }
  var RAISES = [1, 1.05, 1.05, 1.1, 1.1];            // year-over-year scale multipliers (the first four: data/contract-rules.js ROOKIE.RAISES)
  /**
   * Contract shape for rookie-scale signings: { years, raises: [multiplier per season], optionSeasons: [1-based seasons
   * with team options], laterYears }. The defaults give the classic 4 seasons, options in 3 and 4, a 2-season later-round minimum.
   */
  function rookieTerms(rules) {
    var r = read(rules), y = clampInt(r.rookieYears, LIMITS.rookieYears), o = Math.min(clampInt(r.rookieOptionYears, LIMITS.rookieOptionYears), y - 1), opt = [];
    for (var i = y - o + 1; i <= y; i++) opt.push(i);
    return { years: y, raises: RAISES.slice(0, y), optionSeasons: opt, laterYears: clampInt(r.laterRoundYears, LIMITS.laterRoundYears) };
  }
  function clampInt(v, lim) { v = Math.round(Number(v)); return isFinite(v) ? Math.max(lim.min, Math.min(lim.max, v)) : lim.min; }
  /** "1st round: 4 seasons (team options in 3–4) · later rounds: 2-season minimum" */
  function termsText(rules) {
    var t = rookieTerms(rules), o = t.optionSeasons;
    return '1st round: ' + t.years + ' seasons (' + (o.length ? 'team option' + (o.length > 1 ? 's in seasons ' + o[0] + '–' + o[o.length - 1] : ' in season ' + o[0]) : 'no team options') + ') · later rounds: ' +
      t.laterYears + '-season minimum' + (t.laterYears > 1 ? ' (only the first guaranteed)' : '');
  }
  /** Warnings about a configuration that is valid but probably unintended (teams: for the playoff field). -> [text] */
  function warnings(rules, n, teams) {
    var r = read(rules), out = [];
    if (r.draftEnabled !== 'on') return out;
    var size = classSize(rules, n), picks = selections(rules, n);
    if (size < picks) out.push('The class (' + size + ' prospects) can’t fill all ' + picks + ' selections: the last ' + (picks - size) + ' picks would go unused. No duplicate prospects are created.');
    else if (size === picks) out.push('Every prospect would be drafted: no undrafted pool will enter free agency.');
    // non-playoff eligibility follows the playoff format: too few teams means no lottery is held (not an error)
    if (teams && lotteryOn(rules) && r.lotteryEligibility === 'non-playoff') {
      var L = eligibleCount(rules, teams, n);
      if (L < 2) out.push('With this playoff format ' + (L === 0 ? 'no team misses' : 'only one team misses') + ' the playoffs, so no lottery is held: the draft order follows the standings, worst record first.');
      else if (r.lotteryDraws > L) out.push('Only ' + L + ' teams miss the playoffs, so only ' + L + ' picks are drawn.');
    }
    return out;
  }
  /**
   * Problems with these rules in this league (teams: the league's teams). -> { key, text } | null
   * Bottom-N and every-team lotteries are checked here; a non-playoff field too small for the
   * lottery or the draws is only a warning (the draft already handles it: no lottery, fewer draws).
   */
  function problem(rules, teams, n) {
    var r = read(rules), N = n != null ? n : (teams || []).length;
    if (r.draftEnabled !== 'on' || !lotteryOn(rules) || r.lotteryEligibility === 'non-playoff') return null;
    if (r.lotteryEligibility === 'bottom' && r.lotteryBottom > N) return { key: 'lotteryBottom', text: 'This league has ' + N + ' teams, so at most the bottom ' + N + ' can be lottery teams.' };
    var L = eligibleCount(rules, teams, N);
    if (r.lotteryDraws > L) return { key: 'lotteryDraws', text: 'This league has ' + L + ' lottery teams, so at most ' + L + ' picks can be drawn.' };
    return null;
  }

  return {
    KEYS: KEYS, DEFAULTS: DEFAULTS, STRUCTURAL: STRUCTURAL, GENERATION: GENERATION, LIMITS: LIMITS, OPTIONS: OPTIONS, QUALITY: QUALITY, WEIGHTED: WEIGHTED,
    read: read, validate: validate, problem: problem, warnings: warnings, summary: summary, valueLabel: valueLabel,
    lotteryOn: lotteryOn, format: format, qualifiers: qualifiers, eligibleCount: eligibleCount, weights: weights, firstPickOdds: firstPickOdds, draws: draws, oddsTable: oddsTable,
    parseOdds: parseOdds, oddsString: oddsString, normalize: normalize, equalOdds: equalOdds, defaultOdds: defaultOdds, resample: resample,
    classSize: classSize, selections: selections, rookieTerms: rookieTerms, termsText: termsText, ageWeights: ageWeights, agesStandard: agesStandard, qualityLevel: qualityLevel,
    ordinal: ordinal, roundShort: roundShort, roundWord: roundWord
  };
});
