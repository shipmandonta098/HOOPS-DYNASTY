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
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDLifeRules = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEYS = ['lifeSiblingRate', 'lifeChildRate'];
  var DEFAULTS = Object.freeze({ lifeSiblingRate: 2, lifeChildRate: 2 });
  var LIMITS = Object.freeze({ lifeSiblingRate: [0, 100], lifeChildRate: [0, 100] });
  var LABELS = Object.freeze({ lifeSiblingRate: 'Sibling Rate', lifeChildRate: 'Child Rate' });
  var HELP = Object.freeze({
    lifeSiblingRate: 'Chance that each newly generated player (draft prospects and generated free agents) is the brother, sister, half-sibling or twin of a player already in this league’s history. 0% turns it off.',
    lifeChildRate: 'Chance that each newly generated player is the son or daughter of a current or former player in this league. The parent was at least 18 at the birth. 0% turns it off.'
  });

  function num(v) { return typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.trim().replace(/%$/, '')) : NaN; }
  function clean(v) { return Math.round(v * 100) / 100; }
  function fmt(v) { return String(clean(v)) + '%'; }

  /** Rules with every life-event key valid (missing or bad → default). */
  function normalize(rules) {
    var o = {};
    KEYS.forEach(function (k) {
      var v = num(rules ? rules[k] : undefined), L = LIMITS[k];
      o[k] = isFinite(v) && v >= L[0] && v <= L[1] ? clean(v) : DEFAULTS[k];
    });
    return o;
  }

  /** -> [{ key, message }] for values that can't be used. Missing keys are fine (the default). */
  function validate(rules) {
    var errs = [];
    KEYS.forEach(function (k) {
      if (!rules || rules[k] === undefined || rules[k] === null || rules[k] === '') return;
      var v = num(rules[k]), L = LIMITS[k];
      if (!isFinite(v)) errs.push({ key: k, message: LABELS[k] + ' must be a number.' });
      else if (v < L[0] || v > L[1]) errs.push({ key: k, message: LABELS[k] + ' must be between ' + L[0] + '% and ' + L[1] + '%.' });
      else if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) errs.push({ key: k, message: LABELS[k] + ' takes at most two decimals.' });
    });
    return errs;
  }

  /** The probability (0..1) of one roll. */
  function chance(rules, k) { return normalize(rules)[k] / 100; }

  /** Expected count among n new players at this rate (a long-run average, not a promise). */
  function expected(rules, k, n) { return chance(rules, k) * n; }

  function valueLabel(k, v) { var x = num(v); return isFinite(x) ? fmt(x) : '—'; }

  return { KEYS: KEYS, DEFAULTS: DEFAULTS, LIMITS: LIMITS, LABELS: LABELS, HELP: HELP,
    normalize: normalize, validate: validate, chance: chance, expected: expected, valueLabel: valueLabel };
});
