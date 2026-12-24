/* ==========================================================================
   HOOPS DYNASTY — All-Star Weekend rules (model: no DOM, no save writes)
   The league rules behind Settings › All-Star and New Dynasty › League Rules,
   their validation, and the arithmetic the schedule (scripts/schedule.js),
   the weekend (scripts/all-star.js) and the settings screens share: where the
   break falls in a season, which days the events use, and host selection.

   Rules (flat keys in save.league.rules, HDDynasty.DEFAULT_RULES; all are
   scheduling rules, HDDynasty RULE_TIMING 'schedule': they apply to a season
   whose schedule isn't made yet, or can still be rebuilt):
     allStarBreak      'on' | 'off'       Enable All-Star Weekend. Off: no break is reserved, no
                                          selections, no events. History is never deleted.
     allStarTiming     'percent' | 'date'
     allStarPct        25..85             percent: the break starts once this share of the league's
                                          regular-season game days has gone by (65: ~53 games into 82)
     allStarDate       'MM-DD'            date: the All-Star Game's date (must fall inside the
                                          regular season with the whole break)
     allStarBreakDays  2..14              calendar days with no regular-season games (default 5)
     allStarHost       'rotating' | 'random' | 'manual'
     allStarHostTeam   '' | team id       manual: the host franchise's city and arena

   Placement (percent): the league's game days are every regular-season day
   that isn't a holiday off day. The break starts after round(pct × (game days
   − break days)) of them, never on opening night or the finale: the same day
   for every team, set from the league calendar (not one franchise's games).
   The generator then spreads the games over the remaining days, so the share
   of games before the break tracks the share of days (stored, after
   generation, as calendar.allStar.gamesBefore / gamesTotal).

   Event days inside the break (N days, offsets from its first day):
     All-Star Game        day g = N − 1 for N ≤ 4, otherwise ⌊N / 2⌋ + 1
     competitions         day g − 1   (Skills Challenge, Three-Point and Dunk contests)
     Rising Stars         day g − 2 when N ≥ 3, otherwise with the competitions
   so a 5-day break is: rest · Rising Stars · competitions · All-Star Game · rest.

   Seasons shorter than MIN_DAYS (42) days have no All-Star Weekend.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () { return node ? require('./season.js') : root.HDSeason; });
  if (node) module.exports = api;
  else root.HDAllStarRules = api;
})(typeof self !== 'undefined' ? self : this, function (SeasonDep) {
  'use strict';

  function Season() { return SeasonDep(); }

  var KEYS = ['allStarBreak', 'allStarTiming', 'allStarPct', 'allStarDate', 'allStarBreakDays', 'allStarHost', 'allStarHostTeam'];
  var NEW_KEYS = KEYS.slice(1);             // allStarBreak predates this module
  var DEFAULTS = Object.freeze({
    allStarBreak: 'on', allStarTiming: 'percent', allStarPct: 65, allStarDate: '02-15', allStarBreakDays: 5,
    allStarHost: 'rotating', allStarHostTeam: ''
  });
  // existing dynasties keep the break length they were made with (it was a fixed week)
  var LEGACY = Object.freeze({ allStarBreakDays: 7 });
  var LIMITS = { allStarPct: { min: 25, max: 85 }, allStarBreakDays: { min: 2, max: 14 } };
  var MIN_DAYS = 42;
  var OPTIONS = {
    allStarBreak: {
      on: { label: 'On', detail: 'An annual All-Star break in the regular season, with selections, the competitions and the All-Star Game.' },
      off: { label: 'Off', detail: 'No All-Star break, selections or competitions. Past All-Star history is kept.' }
    },
    allStarTiming: {
      percent: { label: 'Share of the season', detail: 'Once this share of the league’s regular season has gone by.' },
      date: { label: 'Fixed date', detail: 'The All-Star Game on the same calendar date every season.' }
    },
    allStarHost: {
      rotating: { label: 'Rotating', detail: 'Every franchise city hosts in turn before any city hosts again; new franchises join the rotation.' },
      random: { label: 'Random', detail: 'A random franchise city each year, never one that hosted in the last three years when others are available.' },
      manual: { label: 'Manual', detail: 'The franchise city you choose hosts every season until you change it.' }
    }
  };
  var LABELS = { allStarBreak: 'All-Star Weekend', allStarTiming: 'All-Star scheduling', allStarPct: 'All-Star Game timing (share of the season)',
    allStarDate: 'All-Star Game date', allStarBreakDays: 'All-Star break length', allStarHost: 'All-Star host city', allStarHostTeam: 'All-Star host franchise' };

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function pad2(n) { return String(n).padStart(2, '0'); }
  function md(x) {
    var m = /^(\d{1,2})-(\d{1,2})$/.exec(String(x == null ? '' : x).trim());
    if (!m) return null;
    var mo = Number(m[1]), d = Number(m[2]);
    return mo >= 1 && mo <= 12 && d >= 1 && d <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1] ? pad2(mo) + '-' + pad2(d) : null;
  }

  /** The All-Star rules with defaults filled in (older rule sets, presets and callers). */
  function normalize(rules) {
    var r = rules || {}, o = {};
    KEYS.forEach(function (k) { o[k] = r[k] === undefined || r[k] === null ? DEFAULTS[k] : r[k]; });
    o.allStarPct = Number(o.allStarPct); o.allStarBreakDays = Number(o.allStarBreakDays);
    return o;
  }

  /** Form values -> { values, errors } (strings accepted; percentages may carry a %). */
  function validate(input) {
    input = input || {};
    var v = {}, errors = {};
    function num(x) { return typeof x === 'number' ? x : Number(String(x == null ? '' : x).trim().replace(/%$/, '')); }
    ['allStarBreak', 'allStarTiming', 'allStarHost'].forEach(function (k) {
      v[k] = input[k] == null || input[k] === '' ? DEFAULTS[k] : String(input[k]);
      if (!Object.prototype.hasOwnProperty.call(OPTIONS[k], v[k])) errors[k] = 'Choose an option for ' + LABELS[k].toLowerCase() + '.';
    });
    var rawPct = input.allStarPct == null || String(input.allStarPct).trim() === '' ? DEFAULTS.allStarPct : input.allStarPct;
    v.allStarPct = num(rawPct);
    if (!Number.isInteger(v.allStarPct) || v.allStarPct < LIMITS.allStarPct.min || v.allStarPct > LIMITS.allStarPct.max) {
      errors.allStarPct = 'All-Star timing must be a whole percentage of the regular season, ' + LIMITS.allStarPct.min + '–' + LIMITS.allStarPct.max + '%.';
      v.allStarPct = rawPct;
    }
    v.allStarDate = input.allStarDate == null || input.allStarDate === '' ? DEFAULTS.allStarDate : md(input.allStarDate);
    if (!v.allStarDate) { errors.allStarDate = 'Choose a valid All-Star Game date (month and day).'; v.allStarDate = input.allStarDate; }
    var rawDays = input.allStarBreakDays == null || String(input.allStarBreakDays).trim() === '' ? DEFAULTS.allStarBreakDays : input.allStarBreakDays;
    v.allStarBreakDays = num(rawDays);
    if (!Number.isInteger(v.allStarBreakDays) || v.allStarBreakDays < LIMITS.allStarBreakDays.min || v.allStarBreakDays > LIMITS.allStarBreakDays.max) {
      errors.allStarBreakDays = 'The All-Star break must be a whole number of days, ' + LIMITS.allStarBreakDays.min + '–' + LIMITS.allStarBreakDays.max + ' (one for the competitions and one for the game, at least).';
      v.allStarBreakDays = rawDays;
    }
    v.allStarHostTeam = input.allStarHostTeam == null ? '' : String(input.allStarHostTeam);
    if (v.allStarBreak === 'on' && v.allStarHost === 'manual' && !v.allStarHostTeam) errors.allStarHostTeam = 'Choose the franchise city that hosts the All-Star Weekend.';
    return { values: v, errors: errors };
  }

  /** The host problem against a league's teams (changeRules / New Dynasty), or null. */
  function hostProblem(rules, teams) {
    var r = normalize(rules);
    if (r.allStarBreak !== 'on' || r.allStarHost !== 'manual') return null;
    if (!(teams || []).some(function (t) { return t.id === r.allStarHostTeam; })) return 'The chosen host franchise isn’t in the league: choose another host city, or Rotating.';
    return null;
  }

  /** Offsets of the events inside an N-day break. */
  function layout(N) {
    var g = N <= 4 ? N - 1 : Math.floor(N / 2) + 1;
    return { game: g, contests: g - 1, rising: N >= 3 ? g - 2 : g - 1 };
  }
  function fill(start, N, extra) {
    var S = Season(), L = layout(N);
    var o = { start: start, end: S.addDays(start, N - 1), game: S.addDays(start, L.game), contests: S.addDays(start, L.contests), rising: S.addDays(start, L.rising), days: N };
    Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; });
    return o;
  }

  /**
   * Where the break falls in a season.
   *   ctx = { opening, finale, off: { iso: label } (holiday off days), info: calendar entry }
   * -> { start, end, game, contests, rising, days, mode, pct, date, fallback? } or null (no break),
   *    with ctx.problem set to a reason when the settings can't be honored.
   */
  function place(rules, ctx) {
    var r = normalize(rules), S = Season();
    ctx.problem = null;
    if (r.allStarBreak !== 'on') return null;
    var D = S.daysBetween(ctx.opening, ctx.finale) + 1, N = r.allStarBreakDays;
    if (D < MIN_DAYS) { ctx.problem = 'short'; return null; }
    if (N > Math.floor(D / 4)) { ctx.problem = 'long'; return null; }
    var first = S.addDays(ctx.opening, 1), last = S.addDays(ctx.finale, -N);      // the break's earliest and latest start
    if (r.allStarTiming === 'date' && md(r.allStarDate)) {
      var game = S.monthDayIn(ctx.info, r.allStarDate), start = S.addDays(game, -layout(N).game);
      if (S.compareDates(start, first) >= 0 && S.compareDates(start, last) <= 0) return fill(start, N, { mode: 'date', pct: null, date: r.allStarDate });
      ctx.problem = 'outside';
      // can't be honored here (analyze refuses it before saving): fall back to the default share
    }
    var off = ctx.off || {}, gameDays = 0, d;
    for (d = ctx.opening; S.compareDates(d, ctx.finale) <= 0; d = S.addDays(d, 1)) if (!off[d]) gameDays++;
    var pct = r.allStarTiming === 'date' ? DEFAULTS.allStarPct : r.allStarPct;
    var k = Math.round(pct / 100 * Math.max(0, gameDays - N)), seen = 0, s0 = first;
    for (d = ctx.opening; S.compareDates(d, ctx.finale) <= 0; d = S.addDays(d, 1)) {
      if (!off[d]) seen++;
      if (seen >= k) { s0 = S.addDays(d, 1); break; }
    }
    if (S.compareDates(s0, first) < 0) s0 = first;
    if (S.compareDates(s0, last) > 0) s0 = last;
    return fill(s0, N, { mode: 'percent', pct: pct, date: null, fallback: ctx.problem === 'outside' || undefined });
  }

  /** The problem text for analyze (errors refuse saving; null = fine). */
  function problemText(rules, ctx, key) {
    var S = Season(), r = normalize(rules), D = S.daysBetween(ctx.opening, ctx.finale) + 1;
    if (ctx.problem === 'long') return { key: 'allStarBreakDays', error: true,
      text: 'A ' + r.allStarBreakDays + '-day All-Star break is too long for a ' + D + '-day regular season (' + S.formatDate(ctx.opening) + ' – ' + S.formatDate(ctx.finale) + '): at most ' + Math.floor(D / 4) + ' days. Shorten the break or lengthen the season.' };
    if (ctx.problem === 'outside') {
      var game = S.monthDayIn(ctx.info, r.allStarDate), L = layout(r.allStarBreakDays);
      return { key: key || 'allStarDate', error: true,
        text: 'An All-Star Game on ' + S.formatDate(game) + ' needs the whole ' + r.allStarBreakDays + '-day break (' + S.formatDate(S.addDays(game, -L.game)) + ' – ' + S.formatDate(S.addDays(game, r.allStarBreakDays - 1 - L.game)) + ') inside the regular season, after opening night and before the finale (' +
          S.formatDate(ctx.opening) + ' – ' + S.formatDate(ctx.finale) + '). Choose a date between ' + S.formatDate(S.addDays(ctx.opening, 1 + L.game)) + ' and ' + S.formatDate(S.addDays(ctx.finale, -r.allStarBreakDays + L.game)) + ', or schedule it by share of the season.' };
    }
    if (ctx.problem === 'short') return { key: 'allStarBreak', error: false,
      text: 'A ' + D + '-day regular season is too short for an All-Star Weekend (' + MIN_DAYS + ' days at least): this season has no All-Star break, selections or competitions.' };
    return null;
  }

  /** Plain-language timing ("65% of the season" / "February 15"). */
  function timingText(rules) {
    var r = normalize(rules);
    if (r.allStarBreak !== 'on') return 'No All-Star Weekend';
    if (r.allStarTiming === 'date') { var m = md(r.allStarDate); return 'All-Star Game on ' + (m ? MONTHS[Number(m.slice(0, 2)) - 1] + ' ' + Number(m.slice(3)) : r.allStarDate) + ' every season'; }
    return 'All-Star Game ' + r.allStarPct + '% of the way through the regular season';
  }

  /* --- hosts ----------------------------------------------------------------------- */

  function hash(s) { var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
  function cityOf(t) { return String(t.city || t.fullName || t.id); }

  /**
   * The host for a season.
   *   teams     the league's current franchises (expansion teams included once they exist)
   *   history   [{ seasonYear, city, teamId }] earlier hosts (any order)
   *   seed      the dynasty's seed (stable tie-breaks)
   * -> { teamId, city, arena, mode, fallback? } or null (no teams)
   * Rotating: the city that hosted longest ago (never = first), ties in a fixed seeded order,
   * so every city hosts once before any city hosts twice. Random: seeded by season, skipping
   * the last three hosts' cities while others remain. Manual: the chosen franchise, or rotating
   * when it's no longer in the league. A city with two franchises hosts as one city; its arena
   * is one of theirs (seeded).
   */
  function chooseHost(rules, teams, history, seed, Y) {
    var r = normalize(rules);
    teams = (teams || []).filter(function (t) { return t && t.id; });
    if (!teams.length) return null;
    var cities = {}, order = [];
    teams.forEach(function (t) { var c = cityOf(t); if (!cities[c]) { cities[c] = []; order.push(c); } cities[c].push(t); });
    function teamIn(c) { var l = cities[c].slice().sort(function (a, b) { return a.id.localeCompare(b.id); }); return l[hash(seed + ':host-arena:' + c + ':' + Y) % l.length]; }
    function rec(t, mode, extra) { var o = { teamId: t.id, city: cityOf(t), arena: (t.arena && t.arena.name) || t.arenaName || null, mode: mode }; Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; }); return o; }
    var past = (history || []).filter(function (h) { return h && h.city != null && Number(h.seasonYear) < Y; });
    if (r.allStarHost === 'manual') {
      var mt = teams.filter(function (t) { return t.id === r.allStarHostTeam; })[0];
      if (mt) return rec(mt, 'manual');
    }
    if (r.allStarHost === 'random') {
      var recent = past.slice().sort(function (a, b) { return b.seasonYear - a.seasonYear; }).slice(0, 3).map(function (h) { return h.city; });
      var pool = order.filter(function (c) { return recent.indexOf(c) === -1; });
      if (!pool.length) pool = order.filter(function (c) { return c !== (recent[0] || null); });
      if (!pool.length) pool = order.slice();
      pool.sort();
      return rec(teamIn(pool[hash(seed + ':host-random:' + Y) % pool.length]), 'random');
    }
    var lastYear = {};
    past.forEach(function (h) { if (lastYear[h.city] == null || h.seasonYear > lastYear[h.city]) lastYear[h.city] = Number(h.seasonYear); });
    var pick = order.slice().sort(function (a, b) {
      var la = lastYear[a] == null ? -Infinity : lastYear[a], lb = lastYear[b] == null ? -Infinity : lastYear[b];
      return la - lb || hash(seed + ':host-order:' + a) - hash(seed + ':host-order:' + b) || a.localeCompare(b);
    })[0];
    return rec(teamIn(pick), 'rotating', r.allStarHost === 'manual' ? { fallback: true } : null);
  }

  /** Summary lines for Settings / New Dynasty. */
  function summary(rules, teams) {
    var r = normalize(rules);
    if (r.allStarBreak !== 'on') return ['All-Star Weekend is off: no break, selections or competitions. Past All-Star history is kept.'];
    var L = layout(r.allStarBreakDays), host = r.allStarHost === 'manual'
      ? ((teams || []).filter(function (t) { return t.id === r.allStarHostTeam; })[0] || null) : null;
    function day(i) { return 'day ' + (i + 1); }
    return [
      timingText(r) + (r.allStarTiming === 'percent' ? ' (the same date for every team, set when the schedule is made).' : '.'),
      'A ' + r.allStarBreakDays + '-day break with no regular-season games: Rising Stars on ' + day(L.rising) + ', the competitions on ' + day(L.contests) + ', the All-Star Game on ' + day(L.game) + '.',
      'Host: ' + (r.allStarHost === 'manual' ? (host ? cityOf(host) + ((host.arena && host.arena.name) || host.arenaName ? ' (' + ((host.arena && host.arena.name) || host.arenaName) + ')' : '') + ' every season' : 'choose a franchise city') : OPTIONS.allStarHost[r.allStarHost].label.toLowerCase() + ' among franchise cities') + '.'
    ];
  }

  function valueLabel(key, v) {
    if (OPTIONS[key] && OPTIONS[key][v]) return OPTIONS[key][v].label;
    if (key === 'allStarPct') return v + '%';
    if (key === 'allStarBreakDays') return v + ' days';
    if (key === 'allStarHostTeam') return v || '—';
    return String(v);
  }

  return { KEYS: KEYS, NEW_KEYS: NEW_KEYS, DEFAULTS: DEFAULTS, LEGACY: LEGACY, LIMITS: LIMITS, OPTIONS: OPTIONS, LABELS: LABELS, MIN_DAYS: MIN_DAYS,
    normalize: normalize, validate: validate, hostProblem: hostProblem, layout: layout, place: place, problemText: problemText,
    timingText: timingText, chooseHost: chooseHost, summary: summary, valueLabel: valueLabel, monthDay: md };
});
