/* ==========================================================================
   HOOPS DYNASTY — playoff format (model; no DOM)
   The one place a postseason's structure is worked out: how many rounds, the
   series length of every round, first-round byes, the play-in tournament,
   conference or league-wide qualification, reseeding, the qualification
   pools, the bracket's seed order and the round names. HDSchedule builds the
   postseason from it, HDStandings draws qualification from it, HDPlayoffs
   reads it for the bracket and every other module asks it for a season's
   format (never the league's current rules: each season keeps the snapshot
   it was generated with).

   League rules (scripts/dynasty.js; timing 'next-season'):
     playoffRounds   1–6 (4)            bracket positions = 2 ^ rounds
     playoffSeries   'L1,L2,…' odd lengths 1–11, first round to League Finals ('7,7,7,7'; stored as a
                     string so rule values compare by value)
     playoffByes     0+ (0)             first-round byes for the top seeds
     playoffPlayIn   'off' | 'on'        play-in for the last two places of each pool
     playoffSplit    'on' | 'off'        conference brackets (two conferences) or league-wide
     playoffReseed   'off' | 'on'        re-pair the remaining teams by original seed after each round

   Structure (structure(rules, teams)):
     Pools: split on → one per conference, each with 2 ^ (rounds − 1) bracket
     positions and half the byes; the conference champions meet in the League
     Finals. Split off → one league-wide pool ('league') with every position;
     its last round is the League Finals.
     Per pool: P positions, b byes (to seeds 1..b), Q = P − b qualifiers. With
     the play-in, seeds 1..Q−2 qualify directly and seeds Q−1..Q+2 play for the
     last two places (Q−1 v Q: winner is seed Q−1; Q+1 v Q+2: loser out; loser
     of the first v winner of the second: winner is seed Q). Without it seeds
     1..Q qualify.
     Bracket order (seedOrder(P)): 1 v P, P/2 v P/2+1, … the conventional order
     that keeps the top seeds apart (16: 1-16, 8-9, 4-13, 5-12, 2-15, 7-10,
     3-14, 6-11). A first-round slot whose low seed is above Q is a bye: the top
     seed waits for round 2 (never a game, a win or a played series).
     Wins required = floor(length / 2) + 1.
   Validation (errors keyed by rule, each a plain-language fix; nothing is
   ever corrected silently): rounds 1–6; odd series lengths; a whole, non-negative
   bye count, even when split by conference, fewer than half a pool's positions
   (a round can't be all byes) and only to direct qualifiers when the play-in is
   on; split needs exactly two conferences that can each fill their positions
   (plus two play-in places); never more participants than teams.

   Seasons: snapshot(rules) is stored as season.config.playoff when the season's
   schedule is generated; ofSeason(season) reads it, or maps a season generated
   before (config.playoffFormat 'sixteen' | 'play-in' | 'eight', seriesLength).

   API: DEFAULTS, LIMITS, normalize, fromLegacy, legacyKey, snapshot, ofSeason,
        conferencesOf, structure, seedOrder, roundNames, winsNeeded, homePattern
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDPlayoffFormat = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULTS = { playoffRounds: 4, playoffSeries: '7,7,7,7', playoffByes: 0, playoffPlayIn: 'off', playoffSplit: 'on', playoffReseed: 'off' };
  var LIMITS = { rounds: { min: 1, max: 6 }, series: [1, 3, 5, 7, 9, 11] };
  var LEGACY = { 'sixteen': { rounds: 4, playIn: false }, 'play-in': { rounds: 4, playIn: true }, 'eight': { rounds: 3, playIn: false } };

  var UNAVAILABLE = 'Conference-based playoffs are unavailable because the current conference structure cannot fill both halves of the playoff bracket.';
  function isOdd(n) { return Number.isInteger(n) && n >= 1 && n % 2 === 1; }
  function winsNeeded(len) { return Math.floor(len / 2) + 1; }
  // '7,7,5' | [7, 7, 5] -> [7, 7, 5] (blank entries NaN)
  function seriesList(v) {
    if (Array.isArray(v)) return v.map(function (x) { return x === '' || x == null ? NaN : Number(x); });
    if (typeof v === 'string' && v.trim()) return v.split(',').map(function (x) { return x.trim() === '' ? NaN : Number(x); });
    if (typeof v === 'number') return [v];
    return [];
  }
  function seriesString(list) { return list.join(','); }

  /** Rules (any shape) -> { rounds, series[rounds], byes, playIn, split, reseed } (missing values: defaults). */
  function normalize(r) {
    r = r || {};
    var rounds = Number.isInteger(Number(r.playoffRounds)) ? Number(r.playoffRounds) : DEFAULTS.playoffRounds;
    var series = seriesList(r.playoffSeries);
    var out = [];
    // a length that isn't a number stays NaN (validation rejects it); only missing rounds take the last length
    for (var i = 0; i < rounds && i < 32; i++) out.push(i < series.length ? series[i] : (series.length ? series[series.length - 1] : 7));
    return { rounds: rounds, series: out, byes: r.playoffByes == null ? 0 : Number(r.playoffByes), playIn: r.playoffPlayIn === 'on', split: r.playoffSplit !== 'off', reseed: r.playoffReseed === 'on' };
  }
  /** A pre-settings format ('sixteen' | 'play-in' | 'eight', one series length) as rules. */
  function fromLegacy(key, len) {
    var L = LEGACY[key] || LEGACY.sixteen, n = isOdd(Number(len)) ? Number(len) : 7, s = [];
    for (var i = 0; i < L.rounds; i++) s.push(n);
    return { playoffRounds: L.rounds, playoffSeries: seriesString(s), playoffByes: 0, playoffPlayIn: L.playIn ? 'on' : 'off', playoffSplit: 'on', playoffReseed: 'off' };
  }
  /** The pre-settings format these rules equal, or null (byes, league-wide, reseeding, mixed lengths…). */
  function legacyKey(rules) {
    var n = normalize(rules);
    if (n.byes || !n.split || n.reseed || n.series.some(function (x) { return x !== n.series[0]; })) return null;
    if (n.rounds === 4) return n.playIn ? 'play-in' : 'sixteen';
    if (n.rounds === 3 && !n.playIn) return 'eight';
    return null;
  }
  /** The immutable copy stored with a season (season.config.playoff). */
  function snapshot(rules) {
    var n = normalize(rules);
    return { rounds: n.rounds, series: n.series.slice(), byes: n.byes, playIn: n.playIn, split: n.split, reseed: n.reseed };
  }
  /** A season's format: its snapshot, or the legacy format it was generated with. */
  function ofSeason(s) {
    var c = (s && s.config) || {};
    if (c.playoff && Number.isInteger(c.playoff.rounds)) {
      var p = c.playoff;
      return { rounds: p.rounds, series: p.series.slice(), byes: p.byes || 0, playIn: !!p.playIn, split: p.split !== false, reseed: !!p.reseed, legacy: null };
    }
    var key = (s && s.postseason && s.postseason.format) || c.playoffFormat || 'sixteen';
    var n = normalize(fromLegacy(key, c.seriesLength));
    n.legacy = LEGACY[key] ? key : 'sixteen';
    return n;
  }

  /** The league's conferences with team counts: [{ id, size }] (teams without a conference count as none). */
  function conferencesOf(teams) {
    var c = {}, order = [];
    (teams || []).forEach(function (t) {
      var k = t && t.conference;
      if (!k) return;
      if (!c[k]) { c[k] = 0; order.push(k); }
      c[k]++;
    });
    var rank = { east: 0, west: 1 };
    order.sort(function (a, b) { return (rank[a] == null ? 9 : rank[a]) - (rank[b] == null ? 9 : rank[b]) || String(a).localeCompare(String(b)); });
    return order.map(function (k) { return { id: k, size: c[k] }; });
  }

  /** Conventional bracket order for P positions (P a power of two): [1, P, P/2, P/2+1, …]. */
  function seedOrder(P) {
    var o = [1];
    while (o.length < P) {
      var n = o.length * 2, next = [];
      o.forEach(function (s) { next.push(s, n + 1 - s); });
      o = next;
    }
    return o;
  }

  var ORD = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'];
  /** Round names, first round to League Finals: rounds counted back from the final. */
  function roundNames(rounds, split) {
    var out = [];
    for (var r = 1; r <= rounds; r++) {
      var back = rounds - r, name;
      if (back === 0) name = 'League Finals';
      else if (split) name = back === 1 ? 'Conference Finals' : back === 2 ? 'Conference Semifinals' : r === 1 ? 'First Round' : (ORD[r - 1] || 'Round ' + r) + ' Round';
      else name = back === 1 ? 'Semifinals' : back === 2 ? 'Quarterfinals' : r === 1 ? 'First Round' : (ORD[r - 1] || 'Round ' + r) + ' Round';
      out.push(name);
    }
    return out;
  }

  // Home games of the higher seed by game: H-H-A-A-H-A-H… (best of 3: H-A-H). Seasons generated before
  // the settings keep their best-of-3 pattern (H-H-A).
  function homePattern(len, legacy) {
    if (legacy) return { 1: [1], 3: [1, 1, 0], 5: [1, 1, 0, 0, 1], 7: [1, 1, 0, 0, 1, 0, 1] }[len] || alt(len);
    if (len === 1) return [1];
    if (len === 3) return [1, 0, 1];
    var out = [1, 1, 0, 0];
    while (out.length < len) out.push(out.length % 2 === 0 ? 1 : 0);
    return out.slice(0, len);
  }
  function alt(len) { var o = []; for (var i = 0; i < len; i++) o.push(i % 2 === 0 ? 1 : 0); return o; }

  /**
   * The postseason these rules make for these teams (team records with `conference`).
   * opts.conferenceNames = { id: name }. -> Structure (see header) with errors [{ key, text }].
   */
  function structure(rules, teams, opts) {
    opts = opts || {};
    var n = normalize(rules), errors = [];
    function err(key, text) { if (!errors.some(function (e) { return e.key === key; })) errors.push({ key: key, text: text }); }
    var names = opts.conferenceNames || {};
    // rulesOnly: the rules' own consistency, without a league (two large conferences assumed)
    var confs = opts.rulesOnly ? [{ id: 'a', size: 1e6 }, { id: 'b', size: 1e6 }] : conferencesOf(teams), total = opts.rulesOnly ? 2e6 : (teams || []).length;
    if (!Number.isInteger(n.rounds) || n.rounds < LIMITS.rounds.min || n.rounds > LIMITS.rounds.max) err('playoffRounds', 'Choose 1 to ' + LIMITS.rounds.max + ' playoff rounds.');
    var given = seriesList(rules && rules.playoffSeries);
    var badLen = n.series.filter(function (x) { return !isOdd(x) || x > 11; })[0];
    if (badLen != null || (given.length && given.length !== n.rounds))
      err('playoffSeries', badLen != null ? 'Series lengths must be odd (single game, best of 3, 5, 7, 9 or 11): a tie can’t decide a series.' : 'Choose a series length for each of the ' + n.rounds + ' rounds.');
    if (!Number.isInteger(n.byes) || n.byes < 0) err('playoffByes', 'First-round byes must be a whole number, 0 or more.');
    var out = { rounds: n.rounds, series: n.series, byes: n.byes, playIn: n.playIn, split: n.split, reseed: n.reseed, pools: [], poolRounds: 0,
      positions: 0, bracketTeams: 0, direct: 0, playInTeams: 0, participants: 0, roundNames: [], wins: null, maxGames: null, errors: errors, valid: false };
    if (errors.some(function (e) { return e.key === 'playoffRounds'; })) return out;
    var P = Math.pow(2, n.split ? n.rounds - 1 : n.rounds);
    out.positions = Math.pow(2, n.rounds);
    out.poolRounds = n.split ? n.rounds - 1 : n.rounds;
    out.roundNames = roundNames(n.rounds, n.split);
    if (n.split) {
      if (confs.length !== 2) err('playoffSplit', UNAVAILABLE + ' The league has ' + (confs.length ? confs.length + ' conference' + (confs.length === 1 ? '' : 's') : 'no conferences') + ', and each half of the bracket belongs to one of two. Use league-wide seeding.');
      if (n.byes % 2 !== 0) err('playoffByes', 'Split by conference: first-round byes are shared equally between the two conferences, so the number must be even (' + Math.max(0, n.byes - 1) + ' or ' + (n.byes + 1) + ').');
    }
    var b = n.split ? n.byes / 2 : n.byes;
    var maxB = Math.max(0, P / 2 - 1);
    if (Number.isInteger(b) && b > maxB) err('playoffByes', P < 2 ? 'This bracket has no first round to skip: byes need at least ' + (n.split ? 3 : 2) + ' rounds.' :
      'At most ' + (n.split ? maxB * 2 + ' byes (' + maxB + ' per conference)' : maxB + ' byes') + ' with ' + n.rounds + ' rounds: more would leave the first round without enough games for every second-round place.');
    var Q = P - (Number.isInteger(b) ? b : 0);
    if (n.playIn) {
      if (Q < 2) err('playoffPlayIn', 'The play-in decides the last two playoff places, so it needs at least two qualifying places in each ' + (n.split ? 'conference' : 'bracket') + '. Add a round or turn the play-in off.');
      else if (b > Q - 2) err('playoffByes', 'With the play-in, byes go only to teams that qualify directly (seeds 1–' + (Q - 2) + '): use at most ' + (n.split ? (Q - 2) * 2 : Q - 2) + ' byes.');
    }
    var need = Q + (n.playIn ? 2 : 0);
    var pools = n.split && confs.length === 2 ? confs.map(function (c) { return { id: c.id, name: names[c.id] || null, size: c.size }; }) : [{ id: 'league', name: 'League', size: total }];
    pools.forEach(function (pl) {
      pl.positions = P; pl.byes = Number.isInteger(b) ? b : 0; pl.qualifiers = Q; pl.need = need;
      pl.direct = n.playIn ? Q - 2 : Q;
      pl.playIn = n.playIn ? [Q - 1, Q, Q + 1, Q + 2] : null;
      pl.order = seedOrder(P);
      if (pl.size < need && !errors.some(function (e) { return e.key === 'playoffSplit'; })) {
        var what = need + ' teams' + (n.playIn ? ' (' + Q + ' playoff places and two more for the play-in)' : '');
        if (n.split) err('playoffSplit', UNAVAILABLE + ' The ' + (pl.name || pl.id) + ' has ' + pl.size + ' teams; its half needs ' + what + '. Use league-wide seeding, fewer rounds or more byes.');
        else err('playoffRounds', 'The league has ' + pl.size + ' teams; this bracket needs ' + what + '. Choose fewer rounds' + (n.playIn ? ', add byes or turn the play-in off' : ' or add byes') + '.');
      }
    });
    out.pools = pools;
    out.bracketTeams = Q * pools.length;
    out.direct = (n.playIn ? Q - 2 : Q) * pools.length;
    out.playInTeams = n.playIn ? 4 * pools.length : 0;
    out.participants = out.direct + out.playInTeams;
    // the champion's path: every round's wins (minus round 1 with a bye), games at most
    var sum = function (arr) { return arr.reduce(function (a, x) { return a + x; }, 0); };
    out.wins = { min: sum(n.series.map(winsNeeded)), withBye: b > 0 ? sum(n.series.slice(1).map(winsNeeded)) : null };
    out.maxGames = sum(n.series) + (n.playIn ? 2 : 0);
    out.valid = !errors.length;
    return out;
  }

  return { UNAVAILABLE: UNAVAILABLE, DEFAULTS: DEFAULTS, LIMITS: LIMITS, LEGACY: LEGACY, seriesList: seriesList, seriesString: seriesString, normalize: normalize, fromLegacy: fromLegacy, legacyKey: legacyKey, snapshot: snapshot, ofSeason: ofSeason,
    conferencesOf: conferencesOf, structure: structure, seedOrder: seedOrder, roundNames: roundNames, winsNeeded: winsNeeded, homePattern: homePattern };
});
