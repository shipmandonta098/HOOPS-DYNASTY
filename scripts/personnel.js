/* ==========================================================================
   HOOPS DYNASTY — personnel generation (model; no DOM)
   The one place the gender of newly generated people is decided, for three
   independent categories: players, coaches (head coaches, assistants and
   coaching candidates the game generates) and franchise owners. Gender sets
   names, portraits and (players only) the height baseline; it never sets
   ability, potential, traits, wealth, patience, contract demands or anything
   else that decides how someone plays, coaches, spends or behaves.

   League rules (scripts/dynasty.js; timing 'anytime': only people generated
   from then on follow a change, nobody who exists is altered):
     playerGender / coachGender / ownerGender   'male' | 'female' | 'custom'
     playerFemalePct / coachFemalePct / ownerFemalePct   0–100, whole numbers (the
       women's share for 'custom'; men = 100 − it)
     Defaults (game defaults, not real-world claims): players Male; coaches custom
     10% women; owners custom 15% women. Leagues from before these rules: 'mixed'
     players became custom 50%, coaches keep what the player setting used to give
     them (men's league: Male; women's: custom 65%; mixed: custom 50%), owners take
     the new default.

   Generation:
     share(rules, cat)        the women's share 0..1
     genderFor(rng, share)    'M' | 'F'. Share 0 or 1 draws nothing from rng (so a
                              men's or women's league keeps its exact random sequence).
     assign(n, share, rng)    exact counts for a group generated at once (league
                              creation): round(n × share) women, shuffled. Later
                              generation uses genderFor: the share is a long-run target,
                              small groups (one draft class, one hire) aren't forced to it.
     balance(f, m, share, rng, cap)  new people to generate alongside an inflow that
                              isn't generated (f women, m men: former players entering
                              coaching) so the inflow as a whole follows the share:
                              { F, M }, the fewest that do it (fractions rounded at
                              random, so unbiased over the seasons), at most cap.
   Pronouns (pronouns(person)): from the person's stored gender: 'F' she/her,
   'M' he/him, anything else (no gender on record) they/them. Never guessed from a name.
   fill(text, person) fills '{He} want{s} {his} …' templates (text about one person);
   text about nobody in particular is written neutrally (the player, they).
   Demographics (demographics(save)): actual counts of active players, head coaches
   and owners by gender, separate from the configured shares.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDPersonnel = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CATEGORIES = ['players', 'coaches', 'owners'];
  var KEYS = {
    players: { mode: 'playerGender', pct: 'playerFemalePct' },
    coaches: { mode: 'coachGender', pct: 'coachFemalePct' },
    owners: { mode: 'ownerGender', pct: 'ownerFemalePct' }
  };
  var LABELS = { players: 'Players', coaches: 'Coaches', owners: 'Owners' };
  var MODES = {
    male: { label: 'Male', detail: 'Every newly generated individual is male.' },
    female: { label: 'Female', detail: 'Every newly generated individual is female.' },
    custom: { label: 'Custom Distribution', detail: 'Choose the share of men and women, in steps of 1%.' }
  };
  // Game defaults (customizable; not claims about real-world demographics). The custom share is kept
  // even when the mode is Male or Female, so switching back to Custom restores it.
  var DEFAULTS = {
    players: { mode: 'male', pct: 50 },
    coaches: { mode: 'custom', pct: 10 },
    owners: { mode: 'custom', pct: 15 }
  };
  var NOTICE = 'Changes to gender distribution apply to newly generated personnel. Existing players, coaches and owners will remain unchanged.';

  function defaultRules() {
    var o = {};
    CATEGORIES.forEach(function (c) { o[KEYS[c].mode] = DEFAULTS[c].mode; o[KEYS[c].pct] = DEFAULTS[c].pct; });
    return o;
  }

  /** The category's setting from rules: { mode, pct } (pct = women's share in percent for custom). */
  function setting(rules, cat) {
    var k = KEYS[cat], r = rules || {}, mode = r[k.mode], pct = Number(r[k.pct]);
    if (cat === 'players' && mode === 'mixed') return { mode: 'custom', pct: 50 };    // pre-settings value
    if (!MODES[mode]) mode = DEFAULTS[cat].mode;
    if (!(pct >= 0 && pct <= 100)) pct = DEFAULTS[cat].pct;
    return { mode: mode, pct: Math.round(pct) };
  }
  /** The women's share 0..1 for a category. */
  function share(rules, cat) {
    var s = setting(rules, cat);
    return s.mode === 'male' ? 0 : s.mode === 'female' ? 1 : s.pct / 100;
  }
  function genderFor(rng, sh) {
    if (!(sh > 0)) return 'M';
    if (sh >= 1) return 'F';
    return rng.chance(sh) ? 'F' : 'M';
  }
  /** n genders with exactly round(n × share) women, in a random order. */
  function assign(n, sh, rng) {
    var k = Math.round(n * Math.max(0, Math.min(1, sh || 0))), out = [];
    for (var i = 0; i < n; i++) out.push(i < k ? 'F' : 'M');
    return k > 0 && k < n ? rng.shuffle(out) : out;
  }
  /**
   * How many new women / men to generate next to an inflow of f women and m men (people who
   * weren't generated: former players entering coaching) so the whole inflow follows the share.
   * Only the under-represented side is added; a pure share (0 or 1) adds nobody (that inflow
   * is filtered at the source instead). -> { F, M }
   */
  function balance(f, m, sh, rng, cap) {
    var out = { F: 0, M: 0 };
    if (!(sh > 0 && sh < 1) || f + m === 0) return out;
    var need = f / (f + m) < sh ? m * sh / (1 - sh) - f : f * (1 - sh) / sh - m, side = f / (f + m) < sh ? 'F' : 'M';
    if (need <= 0) return out;
    var n = Math.floor(need) + (rng.chance(need - Math.floor(need)) ? 1 : 0);
    out[side] = Math.min(n, cap == null ? n : cap);
    return out;
  }
  /** Estimated men / women for n people at a share (the Settings preview). */
  function estimate(n, sh) { var f = Math.round(n * sh); return { male: n - f, female: f }; }

  /** Validation of the six rules: { values, errors } (errors keyed by rule; nothing corrected silently). */
  function validate(input) {
    var values = {}, errors = {};
    CATEGORIES.forEach(function (c) {
      var k = KEYS[c], mode = input[k.mode], raw = input[k.pct];
      if (mode === undefined) mode = DEFAULTS[c].mode;
      if (c === 'players' && mode === 'mixed') { mode = 'custom'; if (raw === undefined) raw = 50; }
      if (!MODES[mode]) errors[k.mode] = 'Choose Male, Female or Custom Distribution.';
      if (raw === undefined || raw === null || raw === '') raw = DEFAULTS[c].pct;
      var n = typeof raw === 'number' ? raw : String(raw).trim() === '' ? NaN : Number(raw);
      if (!(n === Math.floor(n)) || n < 0 || n > 100) errors[k.pct] = 'Enter a whole percentage from 0 to 100.';
      values[k.mode] = mode;
      values[k.pct] = n;
    });
    return { values: values, errors: errors };
  }

  /* --- pronouns ------------------------------------------------------------------------------ */

  var PRONOUNS = {
    F: { subject: 'she', object: 'her', possessive: 'her', possessivePronoun: 'hers', reflexive: 'herself', plural: false },
    M: { subject: 'he', object: 'him', possessive: 'his', possessivePronoun: 'his', reflexive: 'himself', plural: false },
    X: { subject: 'they', object: 'them', possessive: 'their', possessivePronoun: 'theirs', reflexive: 'themselves', plural: true }
  };
  /** Pronouns for a person (or a gender code). No gender on record: they/them. */
  function pronouns(p) {
    var g = typeof p === 'string' ? p : p && p.gender;
    return PRONOUNS[g === 'F' || g === 'M' ? g : 'X'];
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  /** One pronoun form: kind 'subject' | 'object' | 'possessive' | 'possessivePronoun' | 'reflexive'; capitalized with opts.cap. */
  function pronoun(p, kind, opts) { var w = pronouns(p)[kind || 'subject']; return opts && opts.cap ? cap(w) : w; }
  /** A verb agreeing with the pronoun: verb(p, 'is', 'are') -> 'is' for she/he, 'are' for they. */
  function verb(p, singular, plural) { return pronouns(p).plural ? plural : singular; }

  /**
   * Fills pronoun tokens with the person's pronouns: {he} {him} {his} {hers} {himself}, verb agreement
   * {is} {was} {has} {does} {s} {es} ('{He} want{s}' -> 'She wants' / 'They want'). A capital first letter
   * capitalizes ({He}, {His}). Unknown tokens are left as they are.
   */
  var VERBS = { is: ['is', 'are'], was: ['was', 'were'], has: ['has', 'have'], does: ['does', 'do'], s: ['s', ''], es: ['es', ''] };
  var FORMS = { he: 'subject', him: 'object', his: 'possessive', hers: 'possessivePronoun', himself: 'reflexive' };
  function fill(text, p) {
    var pr = pronouns(p);
    return String(text == null ? '' : text).replace(/\{([A-Za-z]+)\}/g, function (m, tok) {
      var low = tok.toLowerCase(), w = FORMS[low] ? pr[FORMS[low]] : VERBS[low] ? VERBS[low][pr.plural ? 1 : 0] : null;
      if (w == null) return m;
      return tok.charAt(0) !== low.charAt(0) ? cap(w) : w;
    });
  }

  /* --- demographics ---------------------------------------------------------------------------- */

  function count(list) {
    var c = { total: list.length, male: 0, female: 0, unknown: 0 };
    list.forEach(function (x) { if (x.gender === 'F') c.female++; else if (x.gender === 'M') c.male++; else c.unknown++; });
    return c;
  }
  /** Actual personnel now: active players (on a roster), employed head coaches, franchise owners. */
  function demographics(save) {
    var players = (save.players || []).filter(function (p) { return p.teamId; });
    var it = save.coaches && save.coaches.items, coaches = [];
    if (it) Object.keys(it).forEach(function (k) { var c = it[k]; if (c && c.status === 'employed' && c.teamId && (c.role || 'head') === 'head') coaches.push(c); });
    return { players: count(players), coaches: count(coaches), owners: count(save.owners || []) };
  }

  return {
    CATEGORIES: CATEGORIES, KEYS: KEYS, LABELS: LABELS, MODES: MODES, DEFAULTS: DEFAULTS, NOTICE: NOTICE,
    defaultRules: defaultRules, setting: setting, share: share, genderFor: genderFor, assign: assign, balance: balance, estimate: estimate,
    validate: validate, pronouns: pronouns, pronoun: pronoun, verb: verb, fill: fill, demographics: demographics
  };
});
