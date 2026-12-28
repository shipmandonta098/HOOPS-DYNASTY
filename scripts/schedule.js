/* ==========================================================================
   HOOPS DYNASTY — league schedule (the single authoritative game list)

     save.schedule = {
       version: 1,
       seasons: { [seasonYear]: Season }
     }
     Season = {
       seasonYear, dynastyId, generatedAt, config,
       teams:   { [teamId]: { fullName, city, name, abbreviation, logo, colors, conference, division } }
                identities AS OF THIS SEASON (relocations never rewrite history)
       games:   [ Game ]                  chronological
       series:  [ Series ]                postseason (created only once teams qualify)
       postseason: { generated, seeds: { conf: [teamId...] } } | null
     }
     Game = {
       id, seasonYear, dynastyId, date, time ('19:30'), awayId, homeId,
       phase: 'preseason' | 'regular' | 'play-in' | 'playoffs' | 'finals',
       round, seriesId, gameNumber, arenaId, neutral,
       status: 'scheduled' | 'in-progress' | 'final' | 'if-necessary' | 'postponed' | 'canceled',
       awayScore, homeScore, periods: { away: [], home: [] } | null, ot,
       spread: null | { homeMargin, version, inputs, lockedAt },   frozen before tip-off
       boxScoreRef, eventRef
     }
   One record per game: team views filter it, never copy it.

   Generation follows the league's rules (teams, conferences, divisions,
   games per season, playoff format, series length). Results come only
   from recordResult() — called by the game engine once it exists; nothing
   here invents a score.

   Scheduling settings (Settings › Scheduling):
     seasonGames any count; divisionGames / conferenceGames a number or 'auto'
     (interconference = the rest: quotasOf). Explicit quotas are met exactly
     for every team (quotaCounts / fillCounts, each matchup within one of its
     fair share, two when group sizes force it); 82 games with 16 / 36 keep
     the exact NBA matrix; all-Automatic leagues keep the weighted matrix.
     openingDate / endDate (MM-DD; endDate null = automatic: the playable days
     scale with the season, plus the fixed breaks; 82+ games unchanged).
     Scheduling Method (rules.schedulingMethod, methodOf; every method keeps
     conferences and divisions for standings, playoffs and awards):
       'conference' (default) exactly the above.
       'balanced'   no quotas: balancedCounts — one symmetric matrix (fillCounts,
                    equal weights), every pair ⌊G / (n − 1)⌋ or one more, any
                    league size or structure; rotateExtras moves the odd matchups
                    off last season's pairs (previousOf).
       'custom'     the quotas; rules.autoAdjustQuotas 'on' (default) =
                    quotaCounts(…, tolerant): a category the structure can't give
                    every team is met as far as possible and the rest is played
                    elsewhere (G never changes; analyze warns "Adjusted…"); 'off'
                    = exact, as conference-based.
     matrixFor is the one matrix builder (generation, analyze, distribution).
     Odd season lengths: orient(…, prefer) gives the extra home game to teams
     that had the short end last season (alternateHome).
     distribution(teams, rules, Y, save?) is the Schedule Distribution Preview
     (projected: per-team and per-opponent games, home, away).
     analyze(teams, rules, Y) is the one validator: errors keyed by rule with a
     plain-language fix (it never changes a value), warnings, the projected
     calendar, quotas, per-category counts and league totals. Anything it
     accepts generates (tools/validate-scheduling.js sweeps that).
     Trade deadline (tradeDeadline on/off, tradeDeadlineMode 'percent' | 'date',
     tradeDeadlinePct 0–100, tradeDeadlineDate MM-DD): tradeDeadlineFor fixes one
     league-wide date when the season is generated — the day the league reaches
     that share of its regular-season games, or the month-day in the season (a
     date outside opening night–finale is refused by analyze) — and stores it as
     calendar.tradeDeadline (null = no deadline). keyDates reads it; seasons
     generated before the setting derive it (10 days before the All-Star Game).
     Calendar format (rules.calendarFormat 'dual' | 'single', HDSeason): every date
     comes from the season's calendar entry (infoFor: the stored entry, else where
     the season would follow the previous one). Dual is the long-standing calendar.
     Single calendar year: opening May 15 by default; the automatic window is 123
     days for 40 games (longer seasons add days at a standard season's pace) and
     analyze warns when it runs past mid-September; the playoffs must finish
     before free agency opens (November 30), or the configuration is refused
     with the ways out (dates, fewer games, shorter series). The All-Star break
     looks for the third Sunday of July; there are no Christmas games.
     generateSeason stores config.calendarFormat / calendarYear and calendar.info.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(
    node ? require('./random.js') : root.HDRandom,
    node ? require('./season.js') : root.HDSeason,
    function () { return node ? require('./coaches.js') : root.HDCoaches; },
    node ? require('../data/geo.js') : root.HDGeo,
    function () { return node ? require('./standings.js') : root.HDStandings; },
    node ? require('./playoff-format.js') : root.HDPlayoffFormat,
    function () { return node ? require('./all-star-rules.js') : root.HDAllStarRules; },
    function () { return node ? require('./all-star.js') : root.HDAllStar; }
  );
  if (node) module.exports = api;
  else root.HDSchedule = api;
})(typeof self !== 'undefined' ? self : this, function (R, Season, Coaches, Geo, Standings, PF, ASR, AllStar) {
  'use strict';

  var VERSION = 1;
  var CONFIG = {
    // relationship weights for custom leagues' opponent distribution
    // (the standard 30-team league uses the exact NBA matrix instead)
    weights: { division: 4, conference: 3.6, other: 2 }
  };

  // Point spread model (tuning parameters, not laws of nature)
  var SPREAD = {
    version: 1,
    factor: 0.9,              // points per team-rating point
    homeCourt: 2.5,
    playoffHomeCourt: 2.0,
    neutralHomeCourt: 0,
    coachWeight: 0.05,        // strength per head-coach overall point above 60
    formWeight: 0.15,         // strength per point of recent average margin
    formGames: 10, formMinGames: 5, formCap: 1.5,
    b2bPenalty: 1.0,          // strength lost on the second night of a back-to-back (regular season / preseason)
    playoffStarterWeight: 0.5 // playoff rotations shorten: starters count more
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }

  /* --- validation of a configuration --------------------------------------------- */

  /** Errors for scheduling `teams` (save or setup teams) with `rules` (strings; see analyze). */
  function validateConfig(teams, rules, Y, inf) {
    return analyze(teams, rules, Y, inf).errors.map(function (e) { return e.text; });
  }

  /**
   * The calendar entry (HDSeason: { format, year }) season Y is scheduled in with `rules`: the season's
   * stored entry when it has one in that format; otherwise where it would go after the bound save's
   * previous season (HDSeason.infoAfter), or the format's default (a new league).
   */
  function infoFor(Y, rules) {
    var f = rules && rules.calendarFormat === 'single' ? 'single' : 'dual', reg = Season.bound();
    if (reg && reg[Y] && reg[Y].format === f) return reg[Y];
    if (reg && reg[Y - 1]) return Season.infoAfter(reg[Y - 1], Y, f);
    return Season.defaultInfo(Y, f);
  }

  /* --- structure, quotas and the schedule summary --------------------------------------- */

  // The league's actual structure: divisions and conferences in use, opponents per category
  function structureOf(teams) {
    var confs = {}, divs = {};
    teams.forEach(function (t) {
      confs[t.conference] = (confs[t.conference] || 0) + 1;
      if (t.division) divs[t.conference + '|' + t.division] = (divs[t.conference + '|' + t.division] || 0) + 1;
    });
    var hasDivisions = teams.some(function (t) { return !!t.division; });
    return { teams: teams.length, conferences: confs, divisions: divs, hasDivisions: hasDivisions, hasConferences: Object.keys(confs).length >= 2 };
  }
  // Explicit quota or null (Automatic / not applicable to this structure)
  function quotaValue(v) { return v === 'auto' || v == null || v === '' ? null : Number(v); }
  /**
   * Exact per-team targets by category (null = the generator decides):
   *   division     games against the same division (needs divisions)
   *   conference   same conference, other divisions (needs 2+ conferences; without divisions: the whole conference)
   *   inter        other conferences = games − division − conference, when both applicable quotas are explicit
   */
  /* Scheduling Method (rules.schedulingMethod): 'conference' (default: the long-standing system: exact
     quotas, the NBA matrix, the automatic opponent format), 'balanced' (no quotas: every opponent as
     equally often as the arithmetic allows, extra matchups rotating each season) or 'custom' (the
     quotas, changed as little as needed when rules.autoAdjustQuotas is on; exact like conference-based
     when it is off). Conferences and divisions stay for standings, playoffs and awards in every method. */
  function methodOf(rules) { var m = rules && rules.schedulingMethod; return m === 'balanced' || m === 'custom' ? m : 'conference'; }
  function adjusting(rules) { return methodOf(rules) === 'custom' && (rules.autoAdjustQuotas || 'on') !== 'off'; }
  function quotasOf(teams, rules) {
    var st = structureOf(teams), G = Number(rules.seasonGames), method = methodOf(rules);
    if (method === 'balanced') return { division: null, conference: null, inter: null, structure: st, method: method, adjust: false };
    var d = st.hasDivisions ? quotaValue(rules.divisionGames) : null;
    var c = st.hasConferences ? quotaValue(rules.conferenceGames) : null;
    var i = null;
    if (st.hasConferences && c != null && (d != null || !st.hasDivisions)) i = G - c - (d || 0);
    // one conference: everything that isn't a division game is a "conference" game
    if (!st.hasConferences && d != null) c = G - d;
    return { division: d, conference: c, inter: i, structure: st, method: method, adjust: adjusting(rules) };
  }
  function category(a, b) { return a.division && a.division === b.division && a.conference === b.conference ? 0 : a.conference === b.conference ? 1 : 2; }

  /**
   * Symmetric games-per-pair matrix where team i plays target[i] games against
   * eligible opponents (w(i, j) > 0), spread as evenly as the weights allow;
   * leftover matchups go to random pairs (so they rotate from season to season).
   * -> { c, short: [teams still short] }
   */
  function fillCounts(n, w, target, r) {
    var x = [], c = [], deficit = [];
    for (var i = 0; i < n; i++) {
      x.push([]); c.push([]);
      var sum = 0;
      for (var j = 0; j < n; j++) sum += i === j ? 0 : w(i, j);
      for (var k = 0; k < n; k++) x[i][k] = i === k || !sum ? 0 : target[i] * w(i, k) / sum;
    }
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) c[i][j] = i === j || !w(i, j) ? 0 : Math.floor(Math.min(x[i][j], x[j][i]) + 1e-9);
    function games(t) { var s0 = 0; for (var q = 0; q < n; q++) s0 += c[t][q]; return s0; }
    for (i = 0; i < n; i++) deficit[i] = target[i] - games(i);
    // Even spread: no pair above the ceiling of its fair share while that can be avoided
    var lim = [];
    for (i = 0; i < n; i++) { lim.push([]); for (j = 0; j < n; j++) lim[i].push(i === j || !w(i, j) ? 0 : Math.ceil(Math.max(x[i][j], x[j][i]) - 1e-9)); }
    /* Alternating path from a short team a: add a game u–v (below the cap), take away a game
       v–x, add x–y, … until a game is added to another short team (or a again, if it is short
       by 2+). Degrees change only at the two ends. BFS over (team, step parity). */
    function augment(a, capped) {
      var prev = {}, queue = [[a, 0]], seen = {};
      seen[a + ':0'] = true;
      while (queue.length) {
        var cur = queue.shift(), u = cur[0], par = cur[1];
        var order = []; for (var q = 0; q < n; q++) order.push(q);
        for (var z = n - 1; z > 0; z--) { var y = Math.floor(r.next() * (z + 1)), t0 = order[z]; order[z] = order[y]; order[y] = t0; }
        for (var oi = 0; oi < n; oi++) {
          var v = order[oi];
          if (v === u) continue;
          if (par === 0) {                                   // add u–v
            if (!w(u, v) || (capped && c[u][v] >= lim[u][v])) continue;
            var key = v + ':1';
            if (seen[key]) continue;
            seen[key] = true; prev[key] = [u, 0];
            if (deficit[v] > 0 && (v !== a || deficit[a] >= 2)) {
              // apply the path back to a
              var node = v, p2 = 1;
              while (!(node === a && p2 === 0)) {
                var pr = prev[node + ':' + p2], from = pr[0];
                if (p2 === 1) { c[from][node]++; c[node][from]++; } else { c[from][node]--; c[node][from]--; }
                node = from; p2 = pr[1];
              }
              deficit[a]--; deficit[v]--;
              return true;
            }
            queue.push([v, 1]);
          } else {                                           // take away u–v
            if (c[u][v] <= 0) continue;
            var key2 = v + ':0';
            if (seen[key2]) continue;
            seen[key2] = true; prev[key2] = [u, 1];
            queue.push([v, 0]);
          }
        }
      }
      return false;
    }
    function fill(capped) {
      for (var guard = 0; guard < 100000; guard++) {
        var need = [];
        for (var t = 0; t < n; t++) if (deficit[t] > 0) need.push(t);
        if (!need.length) return true;
        need.sort(function (p, q) { return deficit[q] - deficit[p] || (r.next() - 0.5); });
        if (!need.some(function (t2) { return augment(t2, capped); })) return false;
      }
      return false;
    }
    // the path search can miss a route through an odd cycle: retry the even fill from the
    // floor with fresh random orders before allowing a pair above its fair share
    var floorC = c.map(function (row) { return row.slice(); }), floorD = deficit.slice();
    for (var attempt = 0; attempt < 25; attempt++) {
      if (fill(true)) break;
      c = floorC.map(function (row) { return row.slice(); }); deficit = floorD.slice();
      if (attempt === 24) fill(false);
    }
    /* Even out: swap around a 4-cycle (i–j and k–l lose a game, i–k and j–l gain one; every
       team keeps its total) while that brings pairs closer to their fair share. */
    function dev(p, q, v) { var f = (x[p][q] + x[q][p]) / 2; return (v - f) * (v - f); }
    for (var pass = 0; pass < 40; pass++) {
      var moved = false;
      for (var i1 = 0; i1 < n; i1++) for (var j1 = 0; j1 < n; j1++) {
        if (j1 === i1 || c[i1][j1] <= 0) continue;
        for (var k1 = 0; k1 < n; k1++) {
          if (k1 === i1 || k1 === j1 || !w(i1, k1) || c[i1][k1] + 1 > c[i1][j1] - 1 + 1) continue;
          for (var l1 = 0; l1 < n; l1++) {
            if (l1 === i1 || l1 === j1 || l1 === k1 || c[k1][l1] <= 0 || !w(j1, l1)) continue;
            var d = dev(i1, j1, c[i1][j1] - 1) - dev(i1, j1, c[i1][j1]) + dev(k1, l1, c[k1][l1] - 1) - dev(k1, l1, c[k1][l1]) +
                    dev(i1, k1, c[i1][k1] + 1) - dev(i1, k1, c[i1][k1]) + dev(j1, l1, c[j1][l1] + 1) - dev(j1, l1, c[j1][l1]);
            if (d < -1e-9) {
              c[i1][j1]--; c[j1][i1]--; c[k1][l1]--; c[l1][k1]--; c[i1][k1]++; c[k1][i1]++; c[j1][l1]++; c[l1][j1]++;
              moved = true;
              if (c[i1][j1] <= 0) break;
            }
          }
          if (c[i1][j1] <= 0) break;
        }
      }
      if (!moved) break;
    }
    var short = [];
    for (i = 0; i < n; i++) if (deficit[i] !== 0) short.push(i);
    return { c: c, short: short };
  }

  /**
   * Games-per-pair matrix for explicit quotas: each explicit category exactly
   * (evenly over its opponents), the rest of the season over the remaining
   * categories with the opponent-format weights. Throws { reason } if impossible.
   */
  /* tolerant (Custom with automatic adjustment): a category that can't be met for every team gives
     each team as many of its games as the structure allows, and the shortfall is played in the other
     categories, so every team still plays exactly G games (changes as small as the matching allows). */
  function quotaCounts(teams, rules, r, tolerant) {
    var n = teams.length, G = Number(rules.seasonGames), Q = quotasOf(teams, rules);
    var cats = [Q.division, Q.conference, Q.inter], c = [], deg = [];
    for (var i = 0; i < n; i++) { c.push([]); deg.push(0); for (var j = 0; j < n; j++) c[i].push(0); }
    var catOf = [];
    for (i = 0; i < n; i++) { catOf.push([]); for (j = 0; j < n; j++) catOf[i].push(i === j ? -1 : category(teams[i], teams[j])); }
    var NAMES = ['division', 'conference', 'interconference'];
    function addIn(m) { for (var a = 0; a < n; a++) for (var b = 0; b < n; b++) { c[a][b] += m[a][b]; deg[a] += m[a][b]; } }
    [0, 1, 2].forEach(function (k) {
      if (cats[k] == null || cats[k] === 0) return;
      var tgt = teams.map(function (t, ti) { return tolerant ? Math.max(0, Math.min(cats[k], G - deg[ti])) : cats[k]; });
      var res = fillCounts(n, function (a, b) { return catOf[a][b] === k ? 1 : 0; }, tgt, r);
      if (res.short.length && !tolerant) { var e = new Error(NAMES[k] + ' quota'); e.category = NAMES[k]; e.team = teams[res.short[0]]; throw e; }
      addIn(res.c);
    });
    var rest = deg.map(function (d0) { return G - d0; });
    if (rest.some(function (x) { return x > 0; })) {
      var W = rules.scheduleFormat === 'balanced' ? [1, 1, 1] : [CONFIG.weights.division, CONFIG.weights.conference, CONFIG.weights.other];
      var open = [0, 1, 2].map(function (k) { return cats[k] == null; });
      var res2 = fillCounts(n, function (a, b) { var k = catOf[a][b]; return k >= 0 && open[k] ? W[k] : 0; }, rest, r);
      if (res2.short.length && tolerant) {
        addIn(res2.c);
        // what the open categories couldn't take: any opponent
        res2 = fillCounts(n, function (a, b) { return catOf[a][b] >= 0 ? 1 : 0; }, deg.map(function (d0) { return G - d0; }), r);
      }
      if (res2.short.length) { var e2 = new Error('remaining games'); e2.category = 'remaining'; e2.team = teams[res2.short[0]]; throw e2; }
      addIn(res2.c);
    }
    return c;
  }
  function usesQuotas(teams, rules) { var Q = quotasOf(teams, rules); return Q.division != null || Q.conference != null; }

  // Plain-language reasons a quota can't work in this structure (null: none found by the checks)
  function quotaProblem(teams, rules) {
    var Q = quotasOf(teams, rules), st = Q.structure, G = Number(rules.seasonGames);
    var d = Q.division, c = Q.conference;
    if (d != null && (d < 0 || !Number.isInteger(d))) return { key: 'divisionGames', hard: true, text: 'Division games must be a whole number, 0 or more.' };
    if (st.hasConferences && c != null && (c < 0 || !Number.isInteger(c))) return { key: 'conferenceGames', hard: true, text: 'Conference games must be a whole number, 0 or more.' };
    if (d != null && d > G) return { key: 'divisionGames', hard: true, text: d + ' division games is more than the ' + G + '-game season.' };
    if (Q.inter != null && Q.inter < 0) return { key: 'conferenceGames', hard: true, text: (d || 0) + ' division + ' + c + ' conference games is ' + ((d || 0) + c) + ', more than the ' + G + '-game season (that would leave ' + Q.inter + ' interconference games).' };
    if (d) {
      var dk = Object.keys(st.divisions);
      for (var i = 0; i < dk.length; i++) {
        var k = st.divisions[dk[i]], name = dk[i].split('|')[1];
        if (k < 2) return { key: 'divisionGames', text: 'A division with a single team (' + name + ') can’t play division games.' };
        if ((k * d) % 2) return { key: 'divisionGames', text: 'A ' + k + '-team division can’t give every team ' + d + ' division games: ' + k + ' × ' + d + ' is odd, and every game needs two teams.' };
      }
      if (teams.some(function (t) { return !t.division; })) return { key: 'divisionGames', text: 'Some teams have no division, so they can’t play division games.' };
    }
    if (st.hasConferences && c) {
      var ck = Object.keys(st.conferences);
      for (var j = 0; j < ck.length; j++) {
        var members = teams.filter(function (t) { return t.conference === ck[j]; });
        var anyOther = members.every(function (t) { return members.some(function (u) { return u !== t && category(t, u) === 1; }); });
        if (!anyOther) return { key: 'conferenceGames', text: 'Some teams have no conference opponents outside their own division, so they can’t play non-division conference games.' };
        if ((members.length * c) % 2) return { key: 'conferenceGames', text: 'A ' + members.length + '-team conference can’t give every team ' + c + ' conference games: ' + members.length + ' × ' + c + ' is odd.' };
        // Non-division conference games are played against the rest of the conference only, so no
        // division can need more of them than the rest of its conference has to give (every team
        // plays c of them: a division of k teams needs k × c, the other teams give (size − k) × c).
        // Exact for the counting (a games-per-pair matrix exists when this and the parity check
        // hold), and it spares the matrix builder a slow failure on every candidate.
        var byDiv = {};
        members.forEach(function (t) { if (t.division) byDiv[t.division] = (byDiv[t.division] || 0) + 1; });
        var big = Object.keys(byDiv).filter(function (k) { return byDiv[k] * 2 > members.length; })[0];
        if (big) {
          var dn = big.charAt(0).toUpperCase() + big.slice(1);
          return { key: 'conferenceGames', text: 'The ' + dn + ' division has ' + byDiv[big] + ' of its conference’s ' + members.length + ' teams, so they can’t each play ' + c + ' conference games outside their division: they need ' + (byDiv[big] * c) + ' of those games and the other ' + (members.length - byDiv[big]) + ' teams can only give ' + ((members.length - byDiv[big]) * c) + '.' };
        }
      }
    }
    if (Q.inter) {
      var sizes = Object.keys(st.conferences).map(function (x) { return st.conferences[x]; });
      var biggest = Math.max.apply(null, sizes);
      if (biggest * 2 > teams.length) return { key: 'conferenceGames', text: 'Conference sizes are uneven (' + sizes.join(' and ') + ' teams), so not every team can play ' + Q.inter + ' interconference games: the bigger conference has more games to give than the others can take.' };
      if ((teams.length * Q.inter) % 2) return { key: 'conferenceGames', text: teams.length + ' teams can’t each play ' + Q.inter + ' interconference games (the total is odd).' };
    }
    return null;
  }
  // Can the opponent matrix be built (a few seeded tries; `tries` defaults to 3)?
  function matrixOk(teams, rules, tries) {
    if (!usesQuotas(teams, rules)) return true;
    for (var a = 1; a <= (tries || 3); a++) { try { quotaCounts(teams, rules, R.rng('schedule-check:' + a)); return true; } catch (e) { void e; } }
    return false;
  }
  // Candidates suggestQuotas may test by building the matrix (each failed build of a large league
  // can take a few hundred ms; quotaProblem's arithmetic rejects nearly every impossible candidate first)
  var SUGGEST_MATRIX_BUDGET = 24;
  // Closest quotas that work in this structure (same season length)
  function suggestQuotas(teams, rules) {
    var Q = quotasOf(teams, rules), st = Q.structure, G = Number(rules.seasonGames);
    var d0 = Q.division, c0 = st.hasConferences ? quotaValue(rules.conferenceGames) : null, best = null, budget = SUGGEST_MATRIX_BUDGET;
    for (var dd = 0; dd <= 8 && !best; dd++) for (var dc = 0; dc <= 12 && !best; dc++) {
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (sg) {
        if (best) return;
        var d = d0 == null ? null : d0 + sg[0] * dd, c = c0 == null ? null : c0 + sg[1] * dc;
        if ((d != null && d < 0) || (c != null && c < 0) || (d || 0) + (c || 0) > G) return;
        var r2 = Object.assign({}, rules, { divisionGames: d == null ? 'auto' : d, conferenceGames: c == null ? 'auto' : c });
        if (quotaProblem(teams, r2) || budget <= 0) return;
        budget--;
        if (matrixOk(teams, r2)) best = { divisionGames: d, conferenceGames: c };
      });
    }
    return best;
  }

  // Month-day setting ('10-21') -> { month, day } or null
  function monthDay(v) {
    var m = /^(\d{1,2})-(\d{1,2})$/.exec(String(v == null ? '' : v));
    if (!m) return null;
    var mo = Number(m[1]), d = Number(m[2]);
    if (mo < 1 || mo > 12 || d < 1 || d > [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]) return null;
    return { month: mo, day: d };
  }
  // The date of a month-day in season Y (July–December: the start year; January–June: the end year).
  // February 29 falls on February 28 in common years.
  function seasonDate(inf, md) { return Season.monthDayIn(inf, md); }

  /**
   * The league's one trade deadline for season Y (null when the league has none).
   *   'date'    rules.tradeDeadlineDate in the season (a February deadline falls in the second year)
   *   'percent' the day the league reaches that share of its regular-season games: the date of game
   *             ⌈pct × total⌉ in schedule order (0% = the day before opening night). With the season's
   *             regular-season dates (generation) the date is exact; without (a projection) the share
   *             is taken over the window's playable days.
   */
  function tradeDeadlineFor(rules, cal, Y, regularDates) {
    if (!rules || rules.tradeDeadline === 'off') return null;
    if (rules.tradeDeadlineMode === 'date') { var md = monthDay(rules.tradeDeadlineDate); return md ? seasonDate(cal.info || infoFor(Y, rules), md) : null; }
    var pct = Number(rules.tradeDeadlinePct == null ? 65 : rules.tradeDeadlinePct);
    if (!(pct >= 0 && pct <= 100)) pct = 65;
    if (pct === 0) return Season.addDays(cal.opening, -1);
    var dates = regularDates;
    if (!dates || !dates.length) {
      dates = [];
      for (var d = cal.opening; Season.compareDates(d, cal.finale) <= 0; d = Season.addDays(d, 1)) if (!cal.off || !cal.off[d]) dates.push(d);
    }
    if (!dates.length) return null;
    return dates[Math.min(dates.length, Math.ceil(pct / 100 * dates.length)) - 1];
  }

  // Projected last possible day of the Finals (every series going the distance)
  // Game days within a series: one day of rest between games, two before the series changes venue (2-2-1-1-1…)
  var OFFSETS = { 1: [0], 3: [0, 2, 4], 5: [0, 2, 5, 7, 9], 7: [0, 2, 5, 7, 9, 11, 13] };
  function seriesOffsets(len) {
    if (OFFSETS[len]) return OFFSETS[len];
    var o = [0];
    for (var i = 1; i < len; i++) o.push(o[i - 1] + (i === 2 ? 3 : 2));
    return o;
  }
  var SERIES_DAYS = { 1: 1, 3: 5, 5: 10, 7: 14, 9: 18, 11: 22 };
  function postseasonEnd(cal, rules) {
    var n = PF.normalize(rules), days = 0;
    // every round going the distance; the next round starts 2 days after the last game (the Finals 3)
    n.series.forEach(function (len) { days += (SERIES_DAYS[len] || seriesOffsets(len)[len - 1] + 1) + 1; });
    return Season.addDays(cal.playoffStart, days - 1);
  }

  /**
   * Everything about scheduling `teams` with `rules` in season Y (default 2025),
   * without generating anything: errors (each { key, text }, with a suggested fix
   * where one exists), warnings, the calendar and per-team game counts.
   * The counts are exact when every applicable quota is explicit; otherwise they
   * come from a trial matrix (the generator's own method) as a range.
   */
  function analyze(teams, rules, Y, inf) {
    teams = teams || []; rules = rules || {};
    Y = Y == null ? 2025 : Y;
    inf = inf || infoFor(Y, rules);
    var errors = [], warnings = [];
    function err(key, text) { errors.push({ key: key, text: text }); }
    var n = teams.length, G = Number(rules.seasonGames);
    if (n < 2) err('teams', 'A league needs at least 2 teams to play a schedule.');
    if (!Number.isInteger(G) || G < 1) err('seasonGames', 'Invalid number of regular-season games.');
    var pre = preseasonCount(rules);
    if (!errors.length && (n * G) % 2 !== 0) {
      err('seasonGames', n + ' teams can’t each play ' + G + ' games: every game needs two teams, so the total (' + n + ' × ' + G + ') must be even. Choose ' + (G - 1) + ' or ' + (G + 1) + ' games, or add or remove a team.');
    }
    if (!errors.length && pre && (n * pre) % 2 !== 0) err('preseasonGames', n + ' teams can’t each play ' + pre + ' preseason games (the total is odd). Choose ' + (pre > 1 ? (pre - 1) + ' or ' : '') + (pre + 1) + '.');
    if (rules.openingDate != null && !monthDay(rules.openingDate)) err('openingDate', 'Choose a valid opening date.');
    if (rules.endDate != null && rules.endDate !== '' && !monthDay(rules.endDate)) err('endDate', 'Choose a valid ending date.');
    var cal = null, Q = quotasOf(teams, rules);
    if (!errors.length) {
      cal = buildCalendar(Y, rules, n, inf);
      var D = Season.daysBetween(cal.opening, cal.finale) + 1, sd = Season.datesFor(inf), single = inf.format === 'single';
      if (D < 1) err('endDate', 'The regular season ends (' + Season.formatDate(cal.finale) + ') before it opens (' + Season.formatDate(cal.opening) + ').' +
        (single ? ' In a single-calendar-year season every date falls in ' + inf.year + '.' : ''));
      var eveDay = Season.isoDate(inf.year, 12, 24);
      if (cal.opening === eveDay) err('openingDate', 'No games are played on Christmas Eve: choose another opening date.');
      if (rules.endDate && cal.finale === eveDay) err('endDate', 'No games are played on Christmas Eve: choose another ending date (December 23, or later).');
      else {
        var earliest = Season.addDays(cal.phaseStart, cal.preseasonLead);
        if (Season.compareDates(cal.opening, earliest) < 0) {
          err('openingDate', 'Opening night (' + Season.formatDate(cal.opening) + ') is too early: the preseason phase begins ' + Season.formatDate(cal.phaseStart) + ' after the offseason' +
            (pre ? ', and ' + pre + ' preseason games need until ' + Season.formatDate(earliest) : '') + '. Open on ' + Season.formatDate(earliest) + ' or later' + (pre ? ', or play fewer preseason games.' : '.'));
        }
        var days = D - Object.keys(cal.off).filter(function (x) { return Season.compareDates(x, cal.opening) >= 0 && Season.compareDates(x, cal.finale) <= 0; }).length;
        var dens = DENSITY[rules.densityRules || 'modern'] || DENSITY.modern;
        var maxPerTeam = Math.floor(days * dens.windows[2][1] / dens.windows[2][0]);
        if (G > maxPerTeam) {
          var need = Math.ceil(G * dens.windows[2][0] / dens.windows[2][1]) + (D - days);
          err(rules.endDate ? 'endDate' : 'seasonGames', 'A ' + G + '-game season doesn’t fit between ' + Season.formatDate(cal.opening) + ' and ' + Season.formatDate(cal.finale) + ' under the density rules (about ' + maxPerTeam + ' games at most). It needs about ' + need + ' days: ' +
            (rules.endDate ? 'move the ending date to ' + Season.formatDate(Season.addDays(cal.opening, need - 1)) + ' or later, ' : 'choose a longer automatic window or set a later ending date, ') + 'choose relaxed density rules, or play fewer games.');
        }
        // The lottery and the draft wait for the standings / the Finals (warnings); free agency opens June 30
        // (single calendar year: November 30), when the season's books close (a hard limit)
        var lot = sd.lottery, dr = sd.draft, fa = sd.freeAgency, pend = postseasonEnd(cal, rules);
        var lastPlayIn = PF.normalize(rules).playIn ? Season.addDays(cal.playInStart, 3) : cal.finale;
        if (Season.compareDates(pend, fa) >= 0) {
          var by = Season.addDays(cal.finale, -Season.daysBetween(fa, pend) - 1);
          err(rules.endDate ? 'endDate' : 'seasonGames', 'The playoffs could run to ' + Season.formatDate(pend) + ', past ' + Season.formatDate(fa, 'long') + ', when free agency opens and the season ends' +
            (single ? ' (a single-calendar-year season’s playoffs must finish inside ' + inf.year + ')' : '') + '. End the regular season by ' + Season.formatDate(by) + ', open sooner' +
            (rules.endDate ? '' : ' (or set an earlier ending date)') + ', ' + (single ? 'play fewer games, ' : '') + 'or shorten the playoff series.');
        }
        else if (Season.compareDates(lastPlayIn, lot) >= 0) warnings.push('The regular season' + (PF.normalize(rules).playIn ? ' and play-in' : '') + ' run past the usual draft lottery date (' + Season.formatDate(lot) + '): the lottery waits for the final standings.');
        else if (Season.compareDates(pend, dr) >= 0) warnings.push('Long playoff series could run past the usual draft date (' + Season.formatDate(dr) + '): the draft waits until the Finals end.');
        if (!errors.length && single && !rules.endDate && Season.compareDates(cal.finale, Season.monthDayIn(inf, sd.defaultEnd)) > 0)
          warnings.push('A ' + G + '-game season needs a longer window than a usual single-calendar-year season: the regular season runs to ' + Season.formatDate(cal.finale) + ' (usually about ' + Season.formatDate(Season.monthDayIn(inf, sd.defaultEnd)) + '). Open earlier, set an ending date, or play fewer games for a shorter season.');
        if (!errors.length && G / days > (82 / 160) * 1.15) warnings.push('This schedule is denser than a standard pro season (' + (G / days * 7).toFixed(1) + ' games per team per week): expect more back-to-backs and tired legs.');
      }
    }
    if (!errors.length) {
      var qp = quotaProblem(teams, rules);
      // Custom with automatic adjustment: only invalid numbers are errors; structural conflicts are adjusted
      if (Q.adjust && qp && !qp.hard) qp = null;
      if (!qp && !Q.adjust && !matrixOk(teams, rules)) qp = { key: Q.conference != null ? 'conferenceGames' : 'divisionGames', text: 'These division and conference quotas can’t be met in this league’s structure.' };
      if (qp) {
        var sg = suggestQuotas(teams, rules);
        var fix = sg ? ' Try ' + [sg.divisionGames != null ? sg.divisionGames + ' division' : null, sg.conferenceGames != null ? sg.conferenceGames + ' conference' : null].filter(Boolean).join(' and ') + ' games' +
          (Q.structure.hasConferences && sg.conferenceGames != null && (sg.divisionGames != null || !Q.structure.hasDivisions) ? ' (' + (G - (sg.divisionGames || 0) - sg.conferenceGames) + ' interconference)' : '') + ', or set them to Automatic.' : ' Set the quotas to Automatic.';
        fix += Q.method === 'custom' ? ' Or turn on Automatically Adjust Scheduling Quotas, or choose Balanced League.' : ' Or choose Balanced League (or Custom, which adjusts the quotas to fit).';
        err(qp.key, qp.text + fix);
        qp.suggestion = sg;
      }
    }
    // the All-Star break (scripts/all-star-rules.js): a fixed date or the break length must fit the season
    if (cal && cal.allStarProblem) {
      var ap = ASR().problemText(rules, { opening: cal.opening, finale: cal.finale, problem: cal.allStarProblem, info: inf });
      if (ap && ap.error) err(ap.key, ap.text); else if (ap) warnings.push(ap.text);
    }
    // the trade deadline: a fixed date must fall inside the regular season
    var deadline = null;
    if (cal && rules.tradeDeadline !== 'off') {
      if (rules.tradeDeadlineMode === 'date' && !monthDay(rules.tradeDeadlineDate)) err('tradeDeadlineDate', 'Choose a valid trade deadline date (month and day).');
      else {
        deadline = tradeDeadlineFor(rules, cal, Y);
        if (rules.tradeDeadlineMode === 'date' && deadline) {
          if (Season.compareDates(deadline, cal.opening) < 0) err('tradeDeadlineDate', 'The trade deadline (' + Season.formatDate(deadline) + ') would fall before opening night (' + Season.formatDate(cal.opening) + '). Choose a date during the regular season, which runs ' + Season.formatDate(cal.opening) + ' – ' + Season.formatDate(cal.finale) + '.');
          else if (Season.compareDates(deadline, cal.finale) > 0) err('tradeDeadlineDate', 'The trade deadline (' + Season.formatDate(deadline) + ') would fall after the regular season ends (' + Season.formatDate(cal.finale) + '), in the postseason. Choose a date during the regular season, which runs ' + Season.formatDate(cal.opening) + ' – ' + Season.formatDate(cal.finale) + '.');
        }
      }
    }
    // per-team counts by category: exact for explicit quotas; otherwise a trial matrix
    var counts = null;
    if (!errors.length) {
      var C = null;
      try {
        var tr = R.rng('schedule-summary');
        if (standardStructure(teams, rules)) C = standardGames(teams, standardStructure(teams, rules), Y).counts;
        else C = matrixFor(teams, rules, tr);
      } catch (e) { void e; }
      if (C) {
        var per = [[], [], []];
        for (var a = 0; a < n; a++) {
          var row = [0, 0, 0];
          for (var b = 0; b < n; b++) if (a !== b) row[category(teams[a], teams[b])] += C[a][b];
          for (var k = 0; k < 3; k++) per[k].push(row[k]);
        }
        counts = per.map(function (l) { return { min: Math.min.apply(null, l), max: Math.max.apply(null, l) }; });
        // the adjustments automatic adjustment made (Custom), category by category
        if (Q.adjust) {
          var want = [Q.division, Q.conference, Q.inter], NM = ['division', Q.structure.hasDivisions ? 'non-division conference' : 'conference', 'interconference'], changed = [];
          [0, 1, 2].forEach(function (k2) {
            if (want[k2] == null) return;
            if (counts[k2].min !== want[k2] || counts[k2].max !== want[k2]) changed.push(NM[k2] + ' games ' + range(counts[k2]) + ' per team (requested ' + want[k2] + ')');
          });
          if (changed.length) warnings.push('Adjusted for this league’s structure: ' + changed.join('; ') + '. Every team still plays ' + G + ' games.');
        }
      }
      else if (Q.adjust) err('conferenceGames', 'These quotas can’t be adjusted to a valid schedule in this league’s structure. Set them to Automatic or choose Balanced League.');
    }
    return { errors: errors, warnings: warnings, calendar: cal, quotas: Q, counts: counts, preseason: pre,
      leagueGames: Number.isInteger(G) ? n * G / 2 : null, tradeDeadline: deadline, calendarInfo: inf, label: Season.labelOf(inf) };
  }

  function range(c) { return c.min === c.max ? String(c.min) : c.min + '–' + c.max; }

  /**
   * The Schedule Distribution Preview: how the method would spread a season's games, from the
   * generator's own matrix (and home/away orientation) — projected: the season's own draw is made
   * when it is generated, so individual matchups can differ, but every count obeys the same rules.
   *   save (optional): last season for the Balanced rotation / home alternation
   * -> null when the configuration has errors, else { method, teams, games, home, away, opponents,
   *    perOpponent, leagueGames, rows: [{ id, name, abbreviation, conference, division, games, home, away,
   *    opponents: [{ id, name, abbreviation, conference, sameConference, games, home, away }] }] }
   */
  function distribution(teams, rules, Y, save) {
    teams = teams || [];
    var an = analyze(teams, rules, Y);
    if (an.errors.length) return null;
    var n = teams.length, G = Number(rules.seasonGames), r = R.rng('schedule-summary'), directed;
    var struct = standardStructure(teams, rules), prev = save ? previousOf(save, Y, teams) : null, prefer = null;
    if (prev && G % 2) prefer = teams.map(function (t, i) { return prev.home[i] != null && prev.games > 0 && prev.home[i] * 2 < prev.games; });
    try { directed = struct ? standardGames(teams, struct, Y).games : orient(teams, matrixFor(teams, rules, r, { prev: prev && prev.c }), G, r, prefer); } catch (e) { return null; }
    var H = [], A = [];
    for (var i = 0; i < n; i++) { H.push([]); A.push([]); for (var j = 0; j < n; j++) { H[i].push(0); A[i].push(0); } }
    directed.forEach(function (g) { H[g[0]][g[1]]++; A[g[1]][g[0]]++; });
    function mm(list) { return { min: Math.min.apply(null, list), max: Math.max.apply(null, list) }; }
    var rows = teams.map(function (t, a) {
      var opp = [], home = 0, away = 0;
      teams.forEach(function (o, b) {
        if (a === b) return;
        var h = H[a][b], w = A[a][b];
        home += h; away += w;
        if (h + w) opp.push({ id: o.id, name: o.fullName || o.name, abbreviation: o.abbreviation, conference: o.conference || null, sameConference: o.conference === t.conference, games: h + w, home: h, away: w });
      });
      opp.sort(function (x, y) { return y.games - x.games || String(x.name).localeCompare(String(y.name)); });
      return { id: t.id, name: t.fullName || t.name, abbreviation: t.abbreviation, conference: t.conference || null, division: t.division || null, games: home + away, home: home, away: away, opponents: opp };
    });
    var per = [];
    rows.forEach(function (rw) { rw.opponents.forEach(function (o) { per.push(o.games); }); });
    return { method: methodOf(rules), teams: n, games: G, home: mm(rows.map(function (x) { return x.home; })), away: mm(rows.map(function (x) { return x.away; })),
      opponents: mm(rows.map(function (x) { return x.opponents.length; })), perOpponent: per.length ? mm(per) : { min: 0, max: 0 },
      leagueGames: n * G / 2, rows: rows, warnings: an.warnings };
  }

  /* --- opponent counts ---------------------------------------------------------- */

  function relation(a, b) { return a.division && a.division === b.division ? 'division' : a.conference === b.conference ? 'conference' : 'other'; }

  // Symmetric games-per-pair matrix so every team plays exactly G games
  function pairCounts(teams, G, r, W) {
    var n = teams.length;
    W = W || CONFIG.weights;
    var x = [], c = [];
    for (var i = 0; i < n; i++) {
      x.push([]); c.push([]);
      var sum = 0;
      for (var j = 0; j < n; j++) sum += i === j ? 0 : W[relation(teams[i], teams[j])];
      for (var k = 0; k < n; k++) x[i][k] = i === k ? 0 : G * W[relation(teams[i], teams[k])] / sum;
    }
    var deficit = [];
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) c[i][j] = i === j ? 0 : Math.floor((x[i][j] + x[j][i]) / 2 + 1e-9);
    function games(t) { var s = 0; for (var q = 0; q < n; q++) s += c[t][q]; return s; }
    for (i = 0; i < n; i++) deficit[i] = G - games(i);
    // Over-full teams (rounding up can't happen with floor, but guard anyway)
    var guard = 0;
    while (guard++ < 100000) {
      var need = [];
      for (i = 0; i < n; i++) if (deficit[i] > 0) need.push(i);
      if (!need.length) break;
      need.sort(function (a, b) { return deficit[b] - deficit[a] || (r.next() - 0.5); });
      var a = need[0];
      // best partner: also short of games, highest leftover share
      var best = -1, bestScore = -Infinity;
      for (j = 0; j < n; j++) {
        if (j === a || deficit[j] <= 0) continue;
        var sc = (x[a][j] + x[j][a]) / 2 - c[a][j] + r.next() * 0.01;
        if (sc > bestScore) { bestScore = sc; best = j; }
      }
      if (best >= 0) { c[a][best]++; c[best][a]++; deficit[a]--; deficit[best]--; continue; }
      // Only `a` is short (by 2+): take a game from another pair (p,q) and give a-p, a-q
      var swap = null, swapScore = -Infinity;
      for (var p = 0; p < n; p++) for (var q = p + 1; q < n; q++) {
        if (p === a || q === a || c[p][q] <= 0) continue;
        var s2 = (x[a][p] - c[a][p]) + (x[a][q] - c[a][q]) - (x[p][q] - c[p][q]) + r.next() * 0.01;
        if (s2 > swapScore) { swapScore = s2; swap = [p, q]; }
      }
      if (!swap) break;
      c[swap[0]][swap[1]]--; c[swap[1]][swap[0]]--;
      c[a][swap[0]]++; c[swap[0]][a]++; c[a][swap[1]]++; c[swap[1]][a]++;
      deficit[a] -= 2;
    }
    return c;
  }

  /* --- Balanced League ------------------------------------------------------------------
     Every pair plays ⌊G / (n − 1)⌋ or one more (fillCounts with equal weights: one symmetric matrix,
     so A–B and B–A are the same games). The pairs that differ from the rest (the extra matchups, or the
     missing one when most pairs get the extra) rotate: 4-cycle swaps (i–j and k–l give a game to i–k
     and j–l; every team keeps its total, every pair stays within one) move them off pairs that were
     special the previous season. prev = last season's matrix by index (null rows: new teams). */
  function balancedCounts(teams, G, r, prev) {
    var n = teams.length;
    var res = fillCounts(n, function (a, b) { return a === b ? 0 : 1; }, teams.map(function () { return G; }), r);
    if (res.short.length) { var e = new Error('balanced matrix'); e.category = 'balanced'; e.team = teams[res.short[0]]; throw e; }
    if (prev) rotateExtras(res.c, prev, r);
    return res.c;
  }
  // the value most pairs have (a pair with any other value is "special")
  function majorityOf(m, ok) {
    var tally = {};
    for (var i = 0; i < m.length; i++) for (var j = i + 1; j < m.length; j++) if (ok(i, j)) tally[m[i][j]] = (tally[m[i][j]] || 0) + 1;
    var best = null; Object.keys(tally).forEach(function (v) { if (best == null || tally[v] > tally[best]) best = v; });
    return best == null ? null : Number(best);
  }
  function rotateExtras(c, prev, r) {
    var n = c.length;
    function known(i, j) { return !!(prev[i] && prev[j] && prev[i][j] != null); }
    var pm = majorityOf(prev, known), cm = majorityOf(c, function () { return true; });
    if (pm == null || cm == null) return;
    function was(i, j) { return known(i, j) && prev[i][j] !== pm ? 1 : 0; }
    function pen(i, j, v) { return v !== cm && was(i, j) ? 1 : 0; }
    var lo = Infinity, hi = -Infinity;
    for (var a = 0; a < n; a++) for (var b = a + 1; b < n; b++) { lo = Math.min(lo, c[a][b]); hi = Math.max(hi, c[a][b]); }
    if (hi - lo !== 1) return;
    var order = []; for (a = 0; a < n; a++) order.push(a);
    for (var pass = 0; pass < 30; pass++) {
      for (var z = n - 1; z > 0; z--) { var y = Math.floor(r.next() * (z + 1)), t0 = order[z]; order[z] = order[y]; order[y] = t0; }
      var moved = false;
      for (var ii = 0; ii < n; ii++) for (var jj = 0; jj < n; jj++) {
        var i = order[ii], j = order[jj];
        if (i === j || c[i][j] !== hi) continue;
        for (var k = 0; k < n && c[i][j] === hi; k++) {
          if (k === i || k === j || c[i][k] !== lo) continue;
          for (var l = 0; l < n; l++) {
            if (l === i || l === j || l === k || c[k][l] !== hi || c[j][l] !== lo) continue;
            var d = pen(i, j, lo) + pen(k, l, lo) + pen(i, k, hi) + pen(j, l, hi) - pen(i, j, hi) - pen(k, l, hi) - pen(i, k, lo) - pen(j, l, lo);
            if (d < 0) {
              c[i][j]--; c[j][i]--; c[k][l]--; c[l][k]--; c[i][k]++; c[k][i]++; c[j][l]++; c[l][j]++;
              moved = true; break;
            }
          }
        }
      }
      if (!moved) break;
    }
  }
  /* The one games-per-pair matrix for a non-standard season (generation, analyze and the
     distribution preview all use it). ctx.prev: the previous season's matrix (Balanced rotation). */
  function matrixFor(teams, rules, r, ctx) {
    var G = Number(rules.seasonGames);
    if (methodOf(rules) === 'balanced') return balancedCounts(teams, G, r, ctx && ctx.prev);
    if (usesQuotas(teams, rules)) return quotaCounts(teams, rules, r, adjusting(rules));
    return pairCounts(teams, G, r, rules.scheduleFormat === 'balanced' ? { division: 1, conference: 1, other: 1 } : CONFIG.weights);
  }
  /* The previous season of this save, by the current teams' indices: { c: matrix, home: [home games] }
     (null rows / entries: teams that didn't play it, e.g. a new expansion franchise). */
  function previousOf(save, Y, teams) {
    var ps = save && save.schedule && save.schedule.seasons && save.schedule.seasons[Y - 1];
    if (!ps || !Array.isArray(ps.games)) return null;
    var idx = {}, n = teams.length, c = [], home = [], played = [];
    teams.forEach(function (t, i) { idx[t.id] = i; });
    for (var i = 0; i < n; i++) { c.push([]); home.push(0); played.push(false); for (var j = 0; j < n; j++) c[i].push(0); }
    ps.games.forEach(function (g) {
      if (g.phase !== 'regular') return;
      var h = idx[g.homeId], a = idx[g.awayId];
      if (h == null || a == null) return;
      c[h][a]++; c[a][h]++; home[h]++; played[h] = played[a] = true;
    });
    if (!played.some(Boolean)) return null;
    for (i = 0; i < n; i++) if (!played[i]) { c[i] = null; home[i] = null; }
    for (i = 0; i < n; i++) if (c[i]) for (j = 0; j < n; j++) if (!c[j]) c[i][j] = null;
    var prevG = Number(ps.config && ps.config.seasonGames);
    return { c: c, home: home, games: prevG };
  }

  // Home / away: even splits per pair, odd games oriented to balance each team.
  // prefer[i] (optional): team i should take the extra home game of an odd-length season (it had the
  // short end last season), so the extra home game alternates between seasons where the matchups allow.
  function orient(teams, c, G, r, prefer) {
    var n = teams.length, home = [], games = [];
    for (var i = 0; i < n; i++) home.push(0);
    var odd = [];
    for (i = 0; i < n; i++) for (var j = i + 1; j < n; j++) {
      var half = Math.floor(c[i][j] / 2);
      for (var k = 0; k < half; k++) { games.push([i, j]); games.push([j, i]); home[i]++; home[j]++; }
      if (c[i][j] % 2) odd.push([i, j]);
    }
    // greedy then repair along alternating paths
    odd.forEach(function (e) {
      var h = home[e[0]] < home[e[1]] || (home[e[0]] === home[e[1]] && r.chance(0.5)) ? e[0] : e[1];
      e.home = h; home[h]++;
    });
    var target = G / 2;
    for (var pass = 0; pass < 400; pass++) {
      var over = -1, under = false;
      for (i = 0; i < n; i++) if (home[i] < Math.floor(target)) under = true;
      for (i = 0; i < n; i++) if (home[i] > Math.ceil(target)) { over = i; break; }
      if (over < 0 && under) { for (i = 0; i < n; i++) if (home[i] > Math.floor(target)) { over = i; break; } }
      if (over < 0) break;
      // BFS: over -> ... -> someone under target, flipping edges where the earlier team is home
      var prev = {}, seen = {}; seen[over] = true;
      var queue = [over], found = -1;
      // odd G: a team above the ceiling can hand a home game to anyone below the ceiling
      var room = home[over] > Math.ceil(target) ? Math.ceil(target) : Math.floor(target);
      while (queue.length && found < 0) {
        var u = queue.shift();
        for (var ei = 0; ei < odd.length; ei++) {
          var e2 = odd[ei];
          if (e2.home !== u) continue;
          var v = e2[0] === u ? e2[1] : e2[0];
          if (seen[v]) continue;
          seen[v] = true; prev[v] = ei;
          if (home[v] < room) { found = v; break; }
          queue.push(v);
        }
      }
      if (found < 0) break;
      var w = found;
      while (w !== over) { var edge = odd[prev[w]]; var from = edge.home; edge.home = w; w = from; }
      home[over]--; home[found]++;
    }
    var lo = Math.floor(target), hi = Math.ceil(target);
    if (home.some(function (h) { return h < lo || h > hi; })) balanceSingles(n, odd, r);
    if (prefer && lo !== hi) alternateHome(n, c, odd, prefer, lo, hi);
    odd.forEach(function (e) { games.push(e.home === e[0] ? [e[0], e[1]] : [e[1], e[0]]); });
    return games;   // [homeIndex, awayIndex]
  }

  /* Odd season length: hand the extra home game from a team that had it last season (home = hi, not
     preferred) to one that didn't (home = lo, preferred) along a path of single games (each step flips
     one game; the teams in between keep their counts). Splits stay within one throughout. */
  function alternateHome(n, c, odd, prefer, lo, hi) {
    var home = [];
    for (var i = 0; i < n; i++) { home.push(0); for (var j = 0; j < n; j++) if (i !== j) home[i] += Math.floor(c[i][j] / 2); }
    odd.forEach(function (e) { home[e.home]++; });
    for (var u = 0; u < n; u++) {
      if (home[u] !== hi || prefer[u]) continue;
      var prev = {}, seen = {}, queue = [u], found = -1;
      seen[u] = true;
      while (queue.length && found < 0) {
        var x = queue.shift();
        for (var ei = 0; ei < odd.length; ei++) {
          var e = odd[ei];
          if (e.home !== x) continue;
          var v = e[0] === x ? e[1] : e[0];
          if (seen[v]) continue;
          seen[v] = true; prev[v] = ei;
          if (home[v] === lo && prefer[v]) { found = v; break; }
          queue.push(v);
        }
      }
      if (found < 0) continue;
      var w = found;
      while (w !== u) { var edge = odd[prev[w]]; var from = edge.home; edge.home = w; w = from; }
      home[u]--; home[found]++;
    }
  }

  /* Fallback when the repair above leaves a team unbalanced (some odd season lengths): orient
     the single games along an Euler circuit of their graph, with a dummy team joined to every
     team of odd degree. Each team then leaves as often as it arrives, give or take the dummy
     edge, so its single games split home/away within one, and so does its season. */
  function balanceSingles(n, odd, r) {
    var adj = [], edges = [], deg = [];
    for (var i = 0; i <= n; i++) { adj.push([]); deg.push(0); }
    function add(a, b, ref) { var id = edges.length; edges.push({ a: a, b: b, ref: ref, used: false }); adj[a].push(id); adj[b].push(id); }
    odd.forEach(function (e) { add(e[0], e[1], e); deg[e[0]]++; deg[e[1]]++; });
    for (i = 0; i < n; i++) if (deg[i] % 2) add(i, n, null);
    adj.forEach(function (l) { for (var z = l.length - 1; z > 0; z--) { var y = Math.floor(r.next() * (z + 1)), t = l[z]; l[z] = l[y]; l[y] = t; } });
    var ptr = adj.map(function () { return 0; });
    for (var s0 = 0; s0 <= n; s0++) {
      var stack = [s0];
      while (stack.length) {
        var u = stack[stack.length - 1];
        while (ptr[u] < adj[u].length && edges[adj[u][ptr[u]]].used) ptr[u]++;
        if (ptr[u] === adj[u].length) { stack.pop(); continue; }
        var ed = edges[adj[u][ptr[u]]]; ed.used = true;
        var v = ed.a === u ? ed.b : ed.a;
        if (ed.ref) ed.ref.home = u;            // walked u -> v: u is home
        stack.push(v);
      }
    }
  }

  /* --- standard NBA-style matrix (2 conferences × 3 divisions × 5 teams, 82 games) --- */

  function mod(x, m) { return ((x % m) + m) % m; }

  // [conference][division] -> team indices, or null when the league isn't the standard shape
  function standardStructure(teams, rules) {
    if (Number(rules.seasonGames) !== 82 || methodOf(rules) === 'balanced') return null;
    var dq = quotaValue(rules.divisionGames), cq = quotaValue(rules.conferenceGames);
    if (!((dq === 16 && cq === 36) || (dq == null && cq == null && (rules.scheduleFormat || 'nba') === 'nba'))) return null;
    var confs = {};
    teams.forEach(function (t, i) { var c = confs[t.conference] = confs[t.conference] || {}; (c[t.division] = c[t.division] || []).push(i); });
    var cids = Object.keys(confs).sort();
    if (cids.length !== 2) return null;
    var ok = cids.every(function (c) { var ds = Object.keys(confs[c]); return ds.length === 3 && ds.every(function (d) { return confs[c][d].length === 5; }); });
    if (!ok) return null;
    return cids.map(function (c) {
      return Object.keys(confs[c]).sort().map(function (d) { return confs[c][d].slice().sort(function (a, b) { return teams[a].id.localeCompare(teams[b].id); }); });
    });
  }

  // Orient every edge of an even-degree graph along Euler circuits: each node gets in = out
  function eulerOrient(adj) {
    var used = {}, out = [], ptr = {};
    function key(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
    var nodes = Object.keys(adj).map(Number).sort(function (a, b) { return a - b; });
    nodes.forEach(function (x) { adj[x].sort(function (a, b) { return a - b; }); ptr[x] = 0; });
    nodes.forEach(function (start) {
      var stack = [start], path = [];
      while (stack.length) {
        var u = stack[stack.length - 1];
        while (ptr[u] < adj[u].length && used[key(u, adj[u][ptr[u]])]) ptr[u]++;
        if (ptr[u] < adj[u].length) { var v = adj[u][ptr[u]]; used[key(u, v)] = true; stack.push(v); }
        else path.push(stack.pop());
      }
      for (var i = 1; i < path.length; i++) out.push([path[i - 1], path[i]]);
    });
    return out;
  }

  /**
   * Exact NBA-style distribution: division ×4 (2–2), six conference
   * opponents ×4 (2–2), four ×3, the other conference ×2 (1–1). Which four
   * conference opponents are 3-game series rotates every season (5-year
   * cycle); each team hosts two of its four 3-game series twice (Euler
   * orientation), flipping every cycle, so everyone ends 41–41.
   */
  function standardGames(teams, struct, Y) {
    var n = teams.length, c = [], extra = [];
    for (var i = 0; i < n; i++) { c.push([]); extra.push([]); for (var j = 0; j < n; j++) { c[i].push(i === j ? 0 : teams[i].conference === teams[j].conference ? 4 : 2); extra[i].push(false); } }
    struct.forEach(function (divs, ci) {
      var adj = {};
      [[0, 1], [0, 2], [1, 2]].forEach(function (pr, pi) {
        var A = divs[pr[0]], B = divs[pr[1]];
        var k = mod(Y + pi * 2 + ci * 3, 5);
        A.forEach(function (a, ai) {
          [B[(ai + k) % 5], B[(ai + k + 1) % 5]].forEach(function (b) {
            c[a][b] = c[b][a] = 3;
            (adj[a] = adj[a] || []).push(b); (adj[b] = adj[b] || []).push(a);
          });
        });
      });
      var flip = mod(Math.floor(Y / 5), 2) === 1;
      eulerOrient(adj).forEach(function (e) { if (flip) extra[e[1]][e[0]] = true; else extra[e[0]][e[1]] = true; });
    });
    var games = [];
    for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
      var cnt = c[i][j];
      for (var k2 = 0; k2 < Math.floor(cnt / 2); k2++) { games.push([i, j]); games.push([j, i]); }
      if (cnt % 2) games.push(extra[i][j] ? [i, j] : [j, i]);
    }
    return { counts: c, games: games };
  }

  /* --- season calendar ---------------------------------------------------------------- */

  function nthWeekday(y, m, wd, nth) {
    var first = Season.isoDate(y, m, 1);
    return Season.addDays(first, mod(wd - Season.weekday(first), 7) + 7 * (nth - 1));
  }
  function nearestSunday(iso) { var w = Season.weekday(iso); return Season.addDays(iso, w <= 3 ? -w : 7 - w); }

  var CAL_DAYS = { compressed: 150, standard: 176, extended: 190 };

  // Preseason games per team: only when the league enables a preseason
  function preseasonCount(rules) { return rules.enablePreseason === 'on' ? Number(rules.preseasonGames == null ? 4 : rules.preseasonGames) : 0; }

  /**
   * A season's calendar events, for display: the stored ones (opening night,
   * Christmas, the finale) plus the trade deadline and the All-Star Weekend
   * events, derived from the calendar so older saves get them too.
   *   trade deadline: the season's stored official deadline (calendar.tradeDeadline, null = none);
   *                   seasons generated before the setting: the Thursday 10 days before the
   *                   All-Star Game (2nd Thursday of February when there's no break)
   *   All-Star Weekend: Friday Rising Stars, Saturday skills / three-point /
   *                     dunk contests, Sunday All-Star Game
   * -> [{ date, type, label, short }] in date order
   */
  function keyDates(s) {
    var c = s.calendar, Y = s.seasonYear, asg = c.allStar ? c.allStar.game : null;
    // seasons generated with the trade deadline settings store it (null = no deadline); older ones derive it
    var derived = asg ? Season.addDays(asg, -10) : nthWeekday(Y + 1, 2, 4, 2);
    var stored = Object.prototype.hasOwnProperty.call(c, 'tradeDeadline');
    return {
      deadline: stored ? c.tradeDeadline : derived,
      // the trade market's reference point for other systems (free agency's buyout season) even without a deadline
      marketDeadline: stored ? c.tradeDeadline || tradeDeadlineFor({ tradeDeadline: 'on', tradeDeadlineMode: 'percent', tradeDeadlinePct: 65 }, c, Y) : derived,
      // seasons made with the All-Star settings store their event days; older ones: Friday / Saturday before the game
      allStarFriday: asg ? c.allStar.rising || Season.addDays(asg, -2) : null,
      allStarSaturday: asg ? c.allStar.contests || Season.addDays(asg, -1) : null,
      allStarGame: asg,
      allStarStart: asg ? c.allStar.start : null, allStarEnd: asg ? c.allStar.end : null
    };
  }
  function eventsFor(save, seasonYear) {
    var s = season(save, seasonYear);
    if (!s || !s.calendar) return [];
    var k = keyDates(s);
    var SHORT = { 'opening-night': 'Opening', christmas: 'Christmas', finale: 'Finale' };
    var list = (s.events || []).filter(function (e) { return e.type !== 'all-star'; })
      .map(function (e) { return { date: e.date, type: e.type, label: e.label, short: SHORT[e.type] || e.label }; });
    if (k.deadline) list.push({ date: k.deadline, type: 'trade-deadline', label: 'Trade Deadline', short: 'Deadline' });
    if (k.allStarGame) {
      var host = AllStar() && AllStar().host ? AllStar().host(save, s.seasonYear) : null, at = host ? ' — ' + host.city : '';
      list.push({ date: k.allStarStart, type: 'all-star-break', label: 'All-Star Break begins (no games ' + Season.formatDate(k.allStarStart) + ' – ' + Season.formatDate(k.allStarEnd) + ')', short: 'All-Star Break' });
      list.push({ date: k.allStarFriday, type: 'all-star-friday', label: 'All-Star Weekend' + at + ': Rising Stars Challenge', short: 'Rising Stars' });
      // the competitions that season (off ones aren't held; HDAllStar.events skips them)
      var comps = AllStar() && AllStar().events ? AllStar().events(save, s.seasonYear).filter(function (e) { return e.kind === 'contest'; }).map(function (e) { return e.name; })
        : ['Skills Challenge', '3-Point Contest', 'Slam Dunk Contest'];
      if (comps.length) list.push({ date: k.allStarSaturday, type: 'all-star-saturday', label: 'All-Star Weekend' + at + ': ' + comps.join(' · '), short: 'All-Star Comps' });
      list.push({ date: k.allStarGame, type: 'all-star-game', label: 'All-Star Game' + at, short: 'All-Star Game' });
    }
    return list.sort(function (a, b) { return Season.compareDates(a.date, b.date); });
  }

  // Preseason rounds: an odd number of teams needs an extra round so everyone gets their games
  function preseasonRounds(n, pre) { return pre ? pre + (n % 2 ? Math.ceil(pre / Math.max(1, n - 1)) : 0) : 0; }
  // Automatic regular-season window: the season calendar's length for 82 games, scaled to the season length
  /* The automatic window: the playable days scale with the season length; the fixed breaks
     (the All-Star week and two holidays, AUTO_BREAK days) don't shrink with it. 82+ games keep
     the plain proportion, so the standard calendars are unchanged. */
  var AUTO_BREAK = 9;
  // single calendar year: the window for a 40-game season (May 15 – mid-September at the standard length)
  var SINGLE_DAYS = { compressed: 105, standard: 123, extended: 135 }, SINGLE_GAMES = 40;
  // an All-Star break longer than the standard week adds its extra days to the automatic window (a shorter one doesn't shrink it)
  function extraBreak(rules) { var a = ASR().normalize(rules); return a.allStarBreak === 'on' ? Math.max(0, a.allStarBreakDays - 7) : 0; }
  function autoDays(rules, inf) {
    var G = Number(rules.seasonGames) || 82;
    if (inf && inf.format === 'single') {
      var sc = SINGLE_DAYS[rules.seasonCalendar] || SINGLE_DAYS.standard;
      // longer seasons add days at a standard season's pace (82 games in the calendar's dual length)
      var per = (CAL_DAYS[rules.seasonCalendar] || CAL_DAYS.standard) / 82;
      return Math.max(14, Math.round(G >= SINGLE_GAMES ? sc + (G - SINGLE_GAMES) * per : (sc - AUTO_BREAK) * G / SINGLE_GAMES + AUTO_BREAK)) + extraBreak(rules);
    }
    var cal = CAL_DAYS[rules.seasonCalendar] || CAL_DAYS.standard;
    return Math.max(14, Math.round(G >= 82 ? cal * G / 82 : (cal - AUTO_BREAK) * G / 82 + AUTO_BREAK)) + extraBreak(rules);
  }

  /**
   * Dates for a season from the league rules (any year: no hardcoded weekdays).
   *   opening   rules.openingDate (month-day, default October 21)
   *   finale    rules.endDate when set; otherwise the automatic window (autoDays) ending on the nearest Sunday
   *   preseason rules.preseasonGames rounds every 3 days before opening night (closer together when the
   *             preseason phase, which begins October 1, leaves less room; at least every 2 days)
   *   All-Star  HDAllStarRules.place: a share of the league's game days (or a fixed date) with the
   *             configured break length; none in seasons under 42 days (allStarProblem says why)
   * `n` (teams) only matters for an odd-sized league's extra preseason round.
   */
  function buildCalendar(Y, rules, n, inf) {
    inf = inf || infoFor(Y, rules);
    var sd = Season.datesFor(inf), A = inf.year;
    var opening = seasonDate(inf, monthDay(rules.openingDate) || sd.defaultOpening);
    var md = rules.endDate ? monthDay(rules.endDate) : null;
    var eve = Season.isoDate(A, 12, 24);
    var finale = md ? seasonDate(inf, md) : nearestSunday(Season.addDays(opening, autoDays(rules, inf) - 1));
    if (!md && finale === eve) finale = Season.addDays(finale, -1);   // no games on Christmas Eve
    var D = Season.daysBetween(opening, finale) + 1;
    function inside(x) { return Season.compareDates(x, opening) >= 0 && Season.compareDates(x, finale) <= 0; }
    var pre = preseasonCount(rules), rounds = preseasonRounds(n || 2, pre);
    var phaseStart = sd.preseason;
    var preseasonStart = Season.addDays(opening, -(rounds * 3 + 3)), spacing = 3;
    if (rounds && Season.compareDates(preseasonStart, phaseStart) < 0) {
      preseasonStart = phaseStart;
      spacing = Math.max(2, Math.floor((Season.daysBetween(phaseStart, opening) - 2) / rounds));
    }
    var off = {};
    // holiday off days, except a Thanksgiving opening night or finale (Christmas Eve ones are refused by analyze)
    [[nthWeekday(A, 11, 4, 4), 'Thanksgiving'], [eve, 'Christmas Eve']].forEach(function (x) { if (inside(x[0]) && (x[1] !== 'Thanksgiving' || (x[0] !== opening && x[0] !== finale))) off[x[0]] = x[1]; });
    // the All-Star break (scripts/all-star-rules.js): placed among the days left after the holidays
    var asCtx = { opening: opening, finale: finale, off: Object.assign({}, off), info: inf };
    var allStar = D >= 1 ? ASR().place(rules, asCtx) : null;
    if (allStar) for (var i = 0; i < allStar.days; i++) { var bd = Season.addDays(allStar.start, i); if (!off[bd]) off[bd] = 'All-Star Break'; }
    var xmas = Season.isoDate(A, 12, 25);
    var christmas = rules.holidayGames !== 'off' && inside(xmas) && !off[xmas] && Season.compareDates(xmas, opening) > 0 && Season.compareDates(xmas, finale) < 0 ? xmas : null;
    var events = [{ date: opening, type: 'opening-night', label: 'Opening Night' }];
    if (christmas) events.push({ date: christmas, type: 'christmas', label: 'Christmas Day' });
    if (allStar) events.push({ date: allStar.game, type: 'all-star', label: 'All-Star Weekend (no games ' + allStar.start + ' – ' + allStar.end + ')' });
    events.push({ date: finale, type: 'finale', label: 'Regular-Season Finale' });
    return {
      preseasonStart: rounds ? preseasonStart : Season.addDays(opening, -3), preseasonSpacing: spacing, preseasonRounds: rounds,
      phaseStart: phaseStart, preseasonLead: rounds ? rounds * 2 + 2 : 0,
      opening: opening, finale: finale, allStar: allStar, allStarProblem: asCtx.problem || null, christmas: christmas, off: off, events: events,
      playInStart: Season.addDays(finale, 3), playoffStart: Season.addDays(finale, PF.normalize(rules).playIn ? 7 : 4),
      info: { format: inf.format, year: inf.year }
    };
  }

  /* --- density limits ------------------------------------------------------------------ */

  var DENSITY = {
    modern: { maxConsecutive: 2, windows: [[5, 3], [12, 7], [30, 17]] },
    relaxed: { maxConsecutive: 2, windows: [[5, 4], [12, 8], [30, 18]] }
  };
  // Opponent variety weights for the day-by-day scheduler (penalties in the
  // daily scoring; only "three straight" is forbidden outright)
  var VARIETY = {
    repeat: 3,            // same opponent as the team's previous game (a two-game mini-series)
    seriesGap: 20,        // games between mini-series before another is tolerated
    seriesSoon: 6,
    twiceInTen: 0.5,      // a second meeting within ten games
    // (a third meeting within ten games is not allowed in daily placement)
    alternate: 2,         // A, B, A, B
    fixedLookahead: 16,   // days ahead a fixed-night meeting (Christmas, finale) counts as recent
    spacing: 12, perDay: 0.2,           // ordinary rematches: at least ~12 days apart
    interSpacing: 30, interPerDay: 0.12, // interconference home-and-home: a month or more apart
    pace: 6, paceSlack: 0.08, catchUp: 4,  // season series spread across the season
    sameVenue: 0.6,                     // alternate home/away in 3–4 game series
    mixAhead: 0.25, mixBehind: 0.1      // division / conference / interconference pacing per team
  };
  var B2B_TARGET = { fewer: 9, standard: 14.5, more: 19 };
  /* Back-to-back plans (placeRegular): each team draws its own season total around the
     target and its own random target dates, so first back-to-backs, monthly counts and
     spacing differ from team to team instead of following one league-wide pace line. */
  var B2B_PLAN = {
    totalJitter: 1.25,       // each team's planned total: target + carry ± this (uniform)
    carry: 1.25,             // planned dates that the placement can't honor (a constraint wins) don't happen,
                             // so plans run this much above the target to land on it on average
    bumps: [1, 3],           // busy stretches per team (random centre, width and weight) over a lighter baseline
    baseline: 0.2,
    minGapDays: 4,           // planned dates at least this far apart (two within ten days still happen)
    window: [14, 2],         // at most 2 in any 14 days, planned and played (two within ten days happen;
                             // a third only when a team is out of choices)
    expireGames: 3,          // a planned date not used within about this many of the team's games is
                             // dropped (no backlog, so missed dates never bunch up later)
    behind: 1,               // safety net: a team this far behind its target's even pace may take one anyway
    attempts: 400            // redraws per date before relaxing
  };

  /* --- tip-off times (home team's local time) ------------------------------------------- */

  function timeFor(r, date, tz, special) {
    if (special === 'christmas') return null;      // assigned in order for the day
    var wd = Season.weekday(date);
    if (wd === 6) return r.pick(['17:00', '19:00', '19:30', '20:00', '20:30']);
    if (wd === 0) return r.pick(['12:00', '13:00', '15:30', '18:00', '19:00', '19:30']);
    return r.pick(['19:00', '19:30', '19:30', '20:00', '20:30']);
  }

  /* --- placement -------------------------------------------------------------------------- */

  /**
   * One team's back-to-back plan: sorted day indexes (second nights) spread at random over
   * the regular season, denser in this team's own random busy stretches: a planned total of
   * target + carry ± jitter, at least minGapDays apart and no more than window[1] inside
   * window[0] days. Off days and opening night never hold one.
   */
  function planBackToBacks(r, D, off, target) {
    var P = B2B_PLAN, total = Math.max(0, Math.round(target + P.carry + (r.next() * 2 - 1) * P.totalJitter));
    var days = [];
    // this team's intensity over the season: a baseline plus a few random busy stretches
    var bumps = [], nb = P.bumps[0] + Math.floor(r.next() * (P.bumps[1] - P.bumps[0] + 1));
    for (var bi = 0; bi < nb; bi++) bumps.push({ c: r.next(), w: 0.05 + r.next() * 0.12, a: 0.5 + r.next() });
    function intensity(x) {
      var f = x / D, v = P.baseline;
      bumps.forEach(function (bp) { v += bp.a * Math.exp(-Math.pow((f - bp.c) / bp.w, 2)); });
      return v;
    }
    var peak = P.baseline + bumps.reduce(function (s0, bp) { return s0 + bp.a; }, 0);
    function draw() { for (;;) { var x = 1 + Math.floor(r.next() * (D - 2)); if (r.next() * peak <= intensity(x)) return x; } }
    function fits(x, gap) {
      if (x < 1 || x >= D - 1 || off[x] || off[x - 1]) return false;
      var inWin = 0;
      for (var i = 0; i < days.length; i++) {
        if (Math.abs(days[i] - x) < gap) return false;
        if (Math.abs(days[i] - x) < P.window[0]) inWin++;
      }
      return inWin < P.window[1];
    }
    for (var k = 0; k < total; k++) {
      var placed = false;
      for (var a = 0; a < P.attempts && !placed; a++) {
        var x = draw();
        if (fits(x, P.minGapDays)) { days.push(x); placed = true; }
      }
      for (var b = 0; b < P.attempts && !placed; b++) {        // crowded: keep the gap, drop the window cap
        var y = 1 + Math.floor(r.next() * (D - 2));
        if (y >= 1 && y < D - 1 && !off[y] && days.every(function (z) { return Math.abs(z - y) >= P.minGapDays; })) { days.push(y); placed = true; }
      }
    }
    return days.sort(function (p, q) { return p - q; });
  }

  /**
   * Places a season's regular-season games on dates. Mandatory: one game per
   * team per day, density limits, no games on off days, every game placed.
   * Preferences (scored): back-to-back pace, geographic road trips, short
   * back-to-back travel, home stands / road trips of a few games, opening
   * week, varied nightly slates, a full final day. Returns placements or
   * throws (the caller retries with another seed, then explains).
   */
  function placeRegular(teams, list, cal, rules, r, G) {
    var n = teams.length;
    var D = Season.daysBetween(cal.opening, cal.finale) + 1;
    var dates = [];
    for (var d0 = 0; d0 < D; d0++) dates.push(Season.addDays(cal.opening, d0));
    var dayOf = {};
    dates.forEach(function (x, i) { dayOf[x] = i; });
    var off = {}, christmasDay = cal.christmas != null && dayOf[cal.christmas] != null ? dayOf[cal.christmas] : -1;
    Object.keys(cal.off).forEach(function (x) { if (dayOf[x] != null) off[dayOf[x]] = true; });
    var finalDay = D - 1;
    var dens = DENSITY[rules.densityRules] || DENSITY.modern;
    var travel = rules.travelOptimization !== 'off';
    var geo = teams.map(function (t) { return Geo.forTeam(t); });
    var dist = geo.map(function (a) { return geo.map(function (b) { return Geo.miles(a, b); }); });
    /* the per-82-game target, scaled to this season's length and its density against a standard
       season (82 games in 174 days). An automatic window counts as the calendar setting's nominal
       length (exactly the original formula); a set ending date uses the real span. */
    var span = rules.endDate || (cal.info && cal.info.format === 'single') ? D : (CAL_DAYS[rules.seasonCalendar] || 174) * G / 82;
    var b2bTarget = (B2B_TARGET[rules.backToBacks] || 14.5) * (G / 82) * ((G / span) / (82 / 174));

    // Each team's own back-to-back plan: a total around the target and random target dates
    // (day indexes) across the season. A team may only play a back-to-back while it is behind
    // its own plan (or when its remaining games leave no choice), so first back-to-backs,
    // months and spacing differ by team. Constraints (density, travel, 3-in-3) are unchanged.
    var expireDays = Math.max(5, Math.round(B2B_PLAN.expireGames * D / Math.max(1, G)));   // ~3 games, in days
    function behindPace(t2, d) { return b2b[t2] < b2bTarget * d / D - B2B_PLAN.behind; }
    var b2bPlan = [], b2bNext = [], b2bDays = [];
    for (var tp = 0; tp < n; tp++) { b2bPlan.push(planBackToBacks(r, D, off, b2bTarget)); b2bNext.push(0); b2bDays.push([]); }
    // realized back-to-backs (second nights) inside the window ending on day d
    function recentB2B(t2, d) { var c = 0, L = b2bDays[t2]; for (var q = L.length - 1; q >= 0 && L[q] > d - B2B_PLAN.window[0]; q--) c++; return c; }
    function roomFor(t2, d) { return recentB2B(t2, d) < B2B_PLAN.window[1]; }
    // the planned date this team may use on day d (null: none pending); expired dates are dropped
    function pendingPlan(t2, d) {
      var p = b2bPlan[t2];
      while (b2bNext[t2] < p.length && p[b2bNext[t2]] < d - expireDays) b2bNext[t2]++;
      return b2bNext[t2] < p.length && p[b2bNext[t2]] <= d ? p[b2bNext[t2]] : null;
    }
    function plannedBy(t2, d) { return pendingPlan(t2, d) != null ? b2b[t2] + 1 : b2b[t2]; }   // one pending date at most

    var played = [], pre = [], rem = [], loc = [], streak = [], plan = [], b2b = [], count = [], homes = [], restNet = [];
    for (var t = 0; t < n; t++) {
      played.push(new Uint8Array(D)); pre.push(new Int16Array(D + 1));
      rem.push(0); loc.push(t); streak.push({ type: null, len: 0 }); plan.push(3); b2b.push(0); count.push(0); homes.push(0); restNet.push(0);
    }
    var pool = list.map(function (g, i) { return { h: g[0], a: g[1], i: i, day: -1 }; });
    pool.forEach(function (g) { rem[g.h]++; rem[g.a]++; });
    // Opponent memory (variety): each team's recent opponents, each pair's
    // last meeting (day + host), meetings so far and season-series length
    var recent = [], series = [];
    for (var t0 = 0; t0 < n; t0++) { recent.push([]); series.push(-99); }
    var pairTotal = new Int16Array(n * n), pairMet = new Int16Array(n * n), pairLast = new Int16Array(n * n).fill(-1), pairHost = new Int16Array(n * n).fill(-1);
    function pk(x, y) { return x < y ? x * n + y : y * n + x; }
    pool.forEach(function (g) { pairTotal[pk(g.h, g.a)]++; });
    // Matchup categories per team (0 division, 1 conference, 2 interconference): each team's mix tracks the season
    function cat(x, y) { return teams[x].division && teams[x].division === teams[y].division ? 0 : teams[x].conference === teams[y].conference ? 1 : 2; }
    var catTotal = [], catPlayed = [];
    for (var t1 = 0; t1 < n; t1++) { catTotal.push([0, 0, 0]); catPlayed.push([0, 0, 0]); }
    pool.forEach(function (g) { var c0 = cat(g.h, g.a); catTotal[g.h][c0]++; catTotal[g.a][c0]++; });
    // nearAway[a][h]: a's unplaced road games at hosts within 700 miles of h (road-trip clusters)
    var near700 = dist.map(function (row) { var l = []; row.forEach(function (m, j) { if (m < 700) l.push(j); }); return l; });
    var nearAway = [];
    for (var na = 0; na < n; na++) nearAway.push(new Int16Array(n));
    pool.forEach(function (g) { near700[g.h].forEach(function (h2) { nearAway[g.a][h2]++; }); });
    var placed = [], fixedLater = [];

    function rebuild(t2) { var p = pre[t2]; for (var k = 0; k < D; k++) p[k + 1] = p[k] + played[t2][k]; }
    function countIn(t2, s, e) { s = Math.max(0, s); e = Math.min(D - 1, e); return e < s ? 0 : pre[t2][e + 1] - pre[t2][s]; }
    function on(t2, d) { return d >= 0 && d < D && played[t2][d] === 1; }
    function densityOk(t2, d) {
      if (on(t2, d)) return false;
      if (on(t2, d - 1) && on(t2, d - 2)) return false;
      if (on(t2, d - 1) && on(t2, d + 1)) return false;
      if (on(t2, d + 1) && on(t2, d + 2)) return false;
      for (var w = 0; w < dens.windows.length; w++) {
        var len = dens.windows[w][0], max = dens.windows[w][1];
        for (var s = d - len + 1; s <= d; s++) if (countIn(t2, s, s + len - 1) + 1 > max) return false;
      }
      return true;
    }
    function drawPlan(t2, type, firstHost) {
      var far = firstHost != null && dist[t2][firstHost] > 1300;
      if (type === 'H') return r.pick([1, 2, 2, 3, 3, 3, 4, 4, 5, 6]);
      return far && travel ? r.pick([3, 4, 4, 5, 5, 6, 7]) : r.pick([1, 2, 2, 3, 3, 4, 5]);
    }
    function put(g, d) {
      g.day = d; g.via = g.via || (d === 0 || d === finalDay || d === christmasDay ? 'fixed' : 'loop');
      placed.push(g);
      near700[g.h].forEach(function (h2) { nearAway[g.a][h2]--; });
      var key = pk(g.h, g.a), c1 = cat(g.h, g.a);
      pairMet[key]++; pairLast[key] = d; pairHost[key] = g.h;
      catPlayed[g.h][c1]++; catPlayed[g.a][c1]++;
      // Christmas / the finale are placed before the day loop: they join the
      // recent-opponent memory when the loop reaches them (opening night is first anyway)
      if (d === finalDay || (d === christmasDay && d > 0)) { fixedLater.push(g); return finishPut(g, d); }
      remember(g);
      finishPut(g, d);
    }
    function remember(g) {
      [[g.h, g.a], [g.a, g.h]].forEach(function (x) {
        var rc = recent[x[0]];
        if (rc[rc.length - 1] === x[1]) series[x[0]] = count[x[0]];         // a two-game mini-series
        rc.push(x[1]); if (rc.length > 9) rc.shift();
      });
    }
    function finishPut(g, d) {
      [g.h, g.a].forEach(function (t2) {
        if (on(t2, d - 1)) { b2b[t2]++; b2bDays[t2].push(d); if (pendingPlan(t2, d) != null) b2bNext[t2]++; }    // uses up its planned date
        played[t2][d] = 1; rebuild(t2); rem[t2]--; count[t2]++;
        if (t2 === g.h) homes[t2]++;
        var type = t2 === g.h ? 'H' : 'A';
        if (streak[t2].type === type) streak[t2].len++;
        else { streak[t2] = { type: type, len: 1 }; plan[t2] = drawPlan(t2, type, type === 'A' ? g.h : null); }
        loc[t2] = g.h;
      });
    }
    function strengthOf(t2) { return teams[t2].overall || 60; }

    /* Opponent variety, spacing and season-series pacing for game g on day d
       (a score adjustment; null = not allowed). See VARIETY. */
    var VY = VARIETY;
    function variety(g, d) {
      var adj = 0, key = pk(g.h, g.a), inter = teams[g.h].conference !== teams[g.a].conference;
      var sides = [[g.h, g.a], [g.a, g.h]];
      for (var i = 0; i < 2; i++) {
        var me = sides[i][0], op = sides[i][1], rc = recent[me], L = rc.length;
        if (L >= 2 && rc[L - 1] === op && rc[L - 2] === op) return null;
        var inLast9 = 0; for (var j = 0; j < L; j++) if (rc[j] === op) inLast9++;
        // a fixed night (Christmas / the finale) against this opponent coming up soon counts too
        for (var f = 0; f < fixedLater.length; f++) {
          var fx = fixedLater[f];
          if (fx.day > d && fx.day - d <= VY.fixedLookahead && ((fx.h === me && fx.a === op) || (fx.a === me && fx.h === op))) { inLast9++; adj -= VY.repeat; }
        }
        if (L && rc[L - 1] === op) {
          adj -= VY.repeat;
          if (count[me] - series[me] < VY.seriesGap) adj -= VY.seriesSoon;           // another mini-series right after one
        } else if (inLast9 >= 2) return null;                                       // a third meeting within ten games
        else if (inLast9 === 1) adj -= VY.twiceInTen;
        if (L >= 3 && rc[L - 2] === op && rc[L - 1] !== op && rc[L - 3] === rc[L - 1]) adj -= VY.alternate;   // A,B,A,B
      }
      var last = pairLast[key];
      if (last >= 0) {
        var gap = Math.abs(d - last), want = inter ? VY.interSpacing : VY.spacing;   // (fixed nights can lie ahead)
        if (gap < want) adj -= (want - gap) * (inter ? VY.interPerDay : VY.perDay);
      }
      // spread each season series across the season (only pushes back games that come too early)
      var total = pairTotal[key];
      if (total > 1) {
        var ideal = (pairMet[key] + 0.5) / total, prog = d / D;
        if (prog < ideal - VY.paceSlack) adj -= (ideal - VY.paceSlack - prog) * VY.pace;
        else if (prog > ideal + VY.paceSlack) adj += Math.min(1.5, (prog - ideal - VY.paceSlack) * VY.catchUp);   // series falling behind
      }
      if (pairHost[key] === g.h && total >= 3) adj -= VY.sameVenue;                 // alternate venues in long series
      // each team's division / conference / interconference mix stays close to its season share
      var c2 = cat(g.h, g.a);
      [g.h, g.a].forEach(function (t2) {
        var expected = catTotal[t2][c2] * (count[t2] + 1) / G, diff = catPlayed[t2][c2] + 1 - expected;
        adj -= diff > 0 ? diff * VY.mixAhead : diff * VY.mixBehind;      // ahead: penalty; behind: bonus
      });
      return adj;
    }

    // Fixed nights first: opening night marquee, Christmas, the final day
    function marquee(dayIdx, howMany) {
      var cand = pool.filter(function (g) { return g.day < 0 && densityOk(g.h, dayIdx) && densityOk(g.a, dayIdx); }).map(function (g) {
        var rival = teams[g.h].division && teams[g.h].division === teams[g.a].division ? 6 : teams[g.h].conference === teams[g.a].conference ? 2 : 0;
        return { g: g, s: strengthOf(g.h) + strengthOf(g.a) + rival + r.next() * 6 };
      }).sort(function (x, y) { return y.s - x.s; });
      var used = {}, k = 0;
      cand.forEach(function (c) {
        if (k >= howMany || used[c.g.h] || used[c.g.a]) return;
        used[c.g.h] = used[c.g.a] = true; put(c.g, dayIdx); k++;
      });
    }
    marquee(0, r.int(2, 4));
    if (christmasDay > 0 && !off[christmasDay]) marquee(christmasDay, Math.min(5, Math.floor(n / 2)));
    // Final day: everyone plays (a perfect matching of remaining games), favoring division games
    (function () {
      var best = null;
      for (var attempt = 0; attempt < 60 && (!best || best.length < Math.floor(n / 2)); attempt++) {
        var order = []; for (var q = 0; q < n; q++) order.push(q);
        for (var z = n - 1; z > 0; z--) { var y = r.int(0, z), tmp = order[z]; order[z] = order[y]; order[y] = tmp; }
        var used2 = {}, pick = [];
        order.forEach(function (a2) {
          if (used2[a2]) return;
          var options = pool.filter(function (g) { return g.day < 0 && (g.h === a2 || g.a === a2) && !used2[g.h] && !used2[g.a]; });
          options.sort(function (x, y2) { var dx = teams[x.h].division && teams[x.h].division === teams[x.a].division ? 1 : 0, dy = teams[y2.h].division && teams[y2.h].division === teams[y2.a].division ? 1 : 0; return dy - dx || r.next() - 0.5; });
          if (options[0]) { used2[options[0].h] = used2[options[0].a] = true; pick.push(options[0]); }
        });
        if (!best || pick.length > best.length) best = pick;
      }
      best.forEach(function (g) { put(g, finalDay); });
    })();

    // Playable days left from d (finale and special days hold only their fixed games)
    var playableAfter = new Int16Array(D + 1);
    for (var d1 = D - 1; d1 >= 0; d1--) playableAfter[d1] = playableAfter[d1 + 1] + (off[d1] || d1 === finalDay || d1 === christmasDay || d1 === 0 ? 0 : 1);
    var wdMult = [0.75, 0.9, 1.05, 1.25, 0.7, 1.2, 1.1];    // Sun … Sat

    for (var d = 1; d < finalDay; d++) {
      if (d === christmasDay + 1) fixedLater.filter(function (x) { return x.day === christmasDay; }).forEach(remember);
      if (off[d] || d === christmasDay) continue;
      var left = pool.filter(function (g) { return g.day < 0; });
      if (!left.length) break;
      var daysLeft = Math.max(1, playableAfter[d]);
      var avg = left.length / daysLeft;
      var target = Math.round(avg * 1.12 * wdMult[Season.weekday(dates[d])] * (0.75 + r.next() * 0.5));
      if (d <= 4) target = Math.max(target, Math.ceil(count.filter(function (c) { return c === 0; }).length / (5 - d) / 2));
      target = clamp(target, 1, Math.floor(n / 2));
      // rest balance: who is rested vs. on a back-to-back tonight
      var ok = [];
      for (t = 0; t < n; t++) {
        if (rem[t] <= 0 || !densityOk(t, d)) { ok.push(false); continue; }
        var urgent = rem[t] / daysLeft > 0.55;
        // a planned date is pending and no third back-to-back inside two weeks (unless out of choices)
        if (on(t, d - 1)) ok.push(urgent || behindPace(t, d) || (b2b[t] < plannedBy(t, d) && roomFor(t, d)));
        // the night before a fixed game (Christmas, the final day) makes a back-to-back too
        else if (on(t, d + 1)) ok.push(urgent || behindPace(t, d + 1) || (pendingPlan(t, d + 1) != null && roomFor(t, d + 1)));
        else ok.push(true);
      }
      var scored = [];
      left.forEach(function (g) {
        if (!ok[g.h] || !ok[g.a]) return;
        // no long flights between the two nights of a back-to-back (unless a team is behind schedule)
        if (travel && ((on(g.h, d - 1) && dist[loc[g.h]][g.h] > 1500 && rem[g.h] / daysLeft <= 0.6) ||
            (on(g.a, d - 1) && dist[loc[g.a]][g.h] > 1500 && rem[g.a] / daysLeft <= 0.6))) return;
        var v = variety(g, d);
        if (v === null) return;                                                          // never three straight vs. one team
        var s = (rem[g.h] / daysLeft + rem[g.a] / daysLeft) * 2.5 + v;
        // home/away spread evenly through the season
        s += ((count[g.h] / 2 - homes[g.h]) + (homes[g.a] - count[g.a] / 2)) * 0.12;
        // opening week: everyone starts within a few days
        if (d <= 4) { if (count[g.h] === 0) s += 3; if (count[g.a] === 0) s += 3; }
        // home stands / road trips
        [[g.h, 'H'], [g.a, 'A']].forEach(function (x) {
          var st = streak[x[0]];
          if (!st.type) return;
          if (st.type === x[1]) s += st.len >= 7 ? -3 : st.len < plan[x[0]] ? 0.5 : -0.45;
          else s += st.len >= plan[x[0]] ? 0.4 : -0.35;
        });
        if (travel) {
          var fromA = loc[g.a];
          if (streak[g.a].type === 'A') s -= dist[fromA][g.h] / 750;                   // next stop of the trip: nearby
          else {
            var near = nearAway[g.a][g.h] - 1;                                            // starting a trip: toward a cluster
            s += Math.min(near, 6) * 0.05;
          }
        }
        // back-to-backs: pace and travel between the two nights
        [g.h, g.a].forEach(function (t2) {
          if (!on(t2, d - 1)) return;
          s += (plannedBy(t2, d) - b2b[t2]) * 0.35 + (behindPace(t2, d) ? 0.35 : 0);
          if (travel) { var miles = dist[loc[t2]][g.h]; s -= miles / 700 + (miles > 1200 ? 2 : 0) + (miles > 1700 ? 5 : 0); }
        });
        if (on(g.h, d - 1) !== on(g.a, d - 1)) {                                          // rest fairness
          var tired = on(g.h, d - 1) ? g.h : g.a, rested = tired === g.h ? g.a : g.h;
          s -= 0.15 + 0.3 * Math.max(0, restNet[rested]) + 0.3 * Math.max(0, -restNet[tired]);
        }
        s += r.next() * 0.35;
        scored.push({ g: g, s: s });
      });
      scored.sort(function (x, y) { return y.s - x.s; });
      var usedToday = {}, k3 = 0;
      for (var si = 0; si < scored.length && k3 < target; si++) {
        var c = scored[si].g;
        if (usedToday[c.h] || usedToday[c.a]) continue;
        usedToday[c.h] = usedToday[c.a] = true;
        if (on(c.h, d - 1) !== on(c.a, d - 1)) { var tr = on(c.h, d - 1) ? c.h : c.a; restNet[tr]--; restNet[tr === c.h ? c.a : c.h]++; }
        put(c, d); k3++;
      }
    }

    // Repair: leftovers go on the least-bad legal day for both teams; if
    // none exists, move a game that blocks a day to another legal day.
    function unput(g) {
      var d2 = g.day;
      [g.h, g.a].forEach(function (t2) { played[t2][d2] = 0; rebuild(t2); });
      g.day = -1; placed.splice(placed.indexOf(g), 1);
    }
    function legalDays(g) {
      var out = [];
      for (var dd = 1; dd < finalDay; dd++) {
        if (off[dd] || dd === christmasDay) continue;
        if (!densityOk(g.h, dd) || !densityOk(g.a, dd)) continue;
        var cost = (on(g.h, dd - 1) ? 1 : 0) + (on(g.a, dd - 1) ? 1 : 0) + (on(g.h, dd + 1) ? 1 : 0) + (on(g.a, dd + 1) ? 1 : 0) + r.next() * 0.2;
        if (travel) [g.h, g.a].forEach(function (t2) {
          [dd - 1, dd + 1].forEach(function (nd) {
            if (!on(t2, nd)) return;
            var v = venueOn(t2, nd);
            if (v != null && dist[v][g.h] > 1500) cost += 4;
          });
        });
        out.push({ d: dd, cost: cost });
      }
      return out.sort(function (x, y) { return x.cost - y.cost; });
    }
    function venueOn(t2, d2) { for (var q = 0; q < placed.length; q++) { var x = placed[q]; if (x.day === d2 && (x.h === t2 || x.a === t2)) return x.h; } return null; }
    function quietPut(g, d2) { g.via = 'repair'; g.day = d2; placed.push(g); [g.h, g.a].forEach(function (t2) { played[t2][d2] = 1; rebuild(t2); }); }
    pool.filter(function (g) { return g.day < 0; }).forEach(function (g) {
      var direct = legalDays(g);
      if (direct.length) { quietPut(g, direct[0].d); return; }
      var days = [];
      for (var dd = 1; dd < finalDay; dd++) if (!off[dd] && dd !== christmasDay) days.push(dd);
      for (var z = days.length - 1; z > 0; z--) { var y = r.int(0, z), tmp = days[z]; days[z] = days[y]; days[y] = tmp; }
      for (var di = 0; di < days.length; di++) {
        var dd2 = days[di];
        // games near this day involving either team (they may block it through density)
        var blockers = placed.filter(function (x) { return (x.h === g.h || x.a === g.h || x.h === g.a || x.a === g.a) && Math.abs(x.day - dd2) <= 2 && x.day !== 0 && x.day !== finalDay && x.day !== christmasDay; });
        for (var bi = 0; bi < blockers.length; bi++) {
          var b = blockers[bi], from = b.day;
          unput(b);
          if (densityOk(g.h, dd2) && densityOk(g.a, dd2)) {
            quietPut(g, dd2);
            var alt = legalDays(b).filter(function (x) { return x.d !== from; });
            if (alt.length) { quietPut(b, alt[0].d); return; }
            unput(g);
          }
          quietPut(b, from);
        }
      }
    });
    // Variety repair: never three straight games against one opponent. Move
    // the middle game to another legal day that creates no new run.
    function seqOf(t2) { return placed.filter(function (x) { return x.h === t2 || x.a === t2; }).sort(function (x, y) { return x.day - y.day; }); }
    function oppOf(x, t2) { return x.h === t2 ? x.a : x.h; }
    // games to move: the middle of three straight, or a third meeting inside ten games
    function runsAt(t2) {
      var sq = seqOf(t2), bad = [];
      for (var q = 2; q < sq.length; q++) if (oppOf(sq[q], t2) === oppOf(sq[q - 1], t2) && oppOf(sq[q], t2) === oppOf(sq[q - 2], t2)) bad.push(sq[q - 1]);
      for (var w0 = 0; w0 + 10 <= sq.length; w0++) {
        var cnt = {}, last = {};
        for (var w1 = w0; w1 < w0 + 10; w1++) { var o = oppOf(sq[w1], t2); cnt[o] = (cnt[o] || 0) + 1; if (cnt[o] === 3) last[o] = sq[w1]; }
        Object.keys(last).forEach(function (o) {
          // move a meeting that isn't a fixed night
          var mv = sq.slice(w0, w0 + 10).filter(function (x) { return oppOf(x, t2) === Number(o) && x.day !== 0 && x.day !== finalDay && x.day !== christmasDay; })[1];
          if (mv && bad.indexOf(mv) === -1) bad.push(mv);
        });
      }
      return bad;
    }
    for (var pass = 0; pass < 4; pass++) {
      var fixedAny = false;
      for (var tt = 0; tt < n; tt++) {
        runsAt(tt).forEach(function (m) {
          if (m.day === 0 || m.day === finalDay || m.day === christmasDay || m.day < 0) return;
          var from = m.day, before = runsAt(m.h).length + runsAt(m.a).length;
          unput(m);
          var opts = legalDays(m);
          for (var oi = 0; oi < opts.length; oi++) {
            quietPut(m, opts[oi].d);
            if (runsAt(m.h).length + runsAt(m.a).length < before) { fixedAny = true; return; }
            unput(m);
          }
          quietPut(m, from);
        });
      }
      if (!fixedAny) break;
    }
    var missing = pool.filter(function (g) { return g.day < 0; }).length;
    if (missing) { var e = new Error(missing + ' games couldn’t be placed within the scheduling limits.'); e.unplaced = missing; throw e; }
    return pool.map(function (g) { return { date: dates[g.day], home: g.h, away: g.a, special: g.day === christmasDay ? 'christmas' : g.day === 0 ? 'opening' : g.day === finalDay ? 'finale' : null, via: g.via }; });
  }

  // Preseason: rounds against nearby opponents, a few days apart
  function placePreseason(teams, cal, P, r) {
    var n = teams.length, out = [], met = {}, homeCount = teams.map(function () { return 0; }), left = teams.map(function () { return P; });
    var geo = teams.map(function (t) { return Geo.forTeam(t); });
    var rounds = cal.preseasonRounds != null ? cal.preseasonRounds : P, gap = cal.preseasonSpacing || 3;
    for (var round = 0; round < rounds; round++) {
      var order = teams.map(function (t, i) { return i; });
      for (var i = n - 1; i > 0; i--) { var j = r.int(0, i), tmp = order[i]; order[i] = order[j]; order[j] = tmp; }
      if (n % 2) order = order.filter(function (a) { return left[a] > 0; }).sort(function (a, b) { return left[b] - left[a]; });
      var used = {};
      order.forEach(function (a, idx) {
        if (used[a] || left[a] <= 0) return;
        var options = order.filter(function (b) { return b !== a && !used[b] && left[b] > 0; })
          .map(function (b) { return { b: b, d: Geo.miles(geo[a], geo[b]) + (met[Math.min(a, b) + '|' + Math.max(a, b)] ? 5000 : 0) + r.next() * 400 }; })
          .sort(function (x, y) { return x.d - y.d; });
        if (!options.length) return;
        var b = options[0].b;
        used[a] = used[b] = true; left[a]--; left[b]--;
        met[Math.min(a, b) + '|' + Math.max(a, b)] = true;
        var home = homeCount[a] < homeCount[b] || (homeCount[a] === homeCount[b] && r.chance(0.5)) ? a : b;
        homeCount[home]++;
        var day = Season.addDays(cal.preseasonStart, round * gap + (gap > 2 ? idx % 2 : 0));
        out.push({ date: day, home: home, away: home === a ? b : a });
      });
    }
    return out;
  }

  // Mandatory checks on a finished regular season (throws with the reason)
  function checkSeason(teams, placedGames, rules, cal, struct) {
    var n = teams.length, G = Number(rules.seasonGames);
    var per = [], home = [], days = [], dens = DENSITY[rules.densityRules] || DENSITY.modern;
    for (var i = 0; i < n; i++) { per.push(0); home.push(0); days.push({}); }
    var problems = [];
    placedGames.forEach(function (g) {
      if (g.home === g.away) problems.push('a team scheduled against itself');
      [g.home, g.away].forEach(function (t) { if (days[t][g.date]) problems.push('two games on one day'); days[t][g.date] = true; per[t]++; });
      home[g.home]++;
      if (Season.compareDates(g.date, cal.opening) < 0 || Season.compareDates(g.date, cal.finale) > 0) problems.push('a game outside the season');
      if (cal.off[g.date]) problems.push('a game on ' + cal.off[g.date]);
    });
    per.forEach(function (c, t) { if (c !== G) problems.push(teams[t].fullName + ' has ' + c + ' games'); });
    home.forEach(function (h, t) { if (Math.abs(h - (G - h)) > 1) problems.push(teams[t].fullName + ' home/away is ' + h + '–' + (G - h)); });
    var Qx = quotasOf(teams, rules);
    if (!struct && !Qx.adjust && (Qx.division != null || Qx.conference != null)) {
      for (var tq = 0; tq < n; tq++) {
        var got = [0, 0, 0];
        placedGames.forEach(function (g) { if (g.home === tq || g.away === tq) got[category(teams[tq], teams[g.home === tq ? g.away : g.home])]++; });
        [Qx.division, Qx.conference, Qx.inter].forEach(function (want, k) { if (want != null && got[k] !== want) problems.push(teams[tq].fullName + ' has ' + got[k] + ' ' + ['division', 'conference', 'interconference'][k] + ' games (wanted ' + want + ')'); });
      }
    }
    if (struct) {
      // exact NBA distribution
      for (var t2 = 0; t2 < n; t2++) {
        var dv = 0, cf = 0, ot = 0;
        placedGames.forEach(function (g) {
          if (g.home !== t2 && g.away !== t2) return;
          var o = teams[g.home === t2 ? g.away : g.home], me = teams[t2];
          if (o.division === me.division) dv++; else if (o.conference === me.conference) cf++; else ot++;
        });
        if (dv !== 16 || cf !== 36 || ot !== 30) problems.push(teams[t2].fullName + ' distribution ' + dv + '/' + cf + '/' + ot);
      }
    }
    // never three straight games against the same opponent (leagues of 6+ teams)
    if (n >= 6) {
      var seq = []; for (var s0 = 0; s0 < n; s0++) seq.push([]);
      placedGames.slice().sort(function (a, b) { return Season.compareDates(a.date, b.date); }).forEach(function (g) { seq[g.home].push(g.away); seq[g.away].push(g.home); });
      seq.forEach(function (list, t) { for (var q = 2; q < list.length; q++) if (list[q] === list[q - 1] && list[q] === list[q - 2]) { problems.push(teams[t].fullName + ' plays one opponent three straight times'); break; } });
    }
    // density in rolling windows
    days.forEach(function (set, t) {
      var nums = Object.keys(set).map(Season.dayNumber).sort(function (a, b) { return a - b; });
      for (var k = 0; k < nums.length; k++) {
        if (k >= 2 && nums[k] - nums[k - 2] === 2) problems.push(teams[t].fullName + ' plays 3 straight days');
        dens.windows.forEach(function (w) {
          var cnt = 0; for (var m = k; m < nums.length && nums[m] - nums[k] < w[0]; m++) cnt++;
          if (cnt > w[1]) problems.push(teams[t].fullName + ' has ' + cnt + ' games in ' + w[0] + ' days');
        });
      }
    });
    if (problems.length) { var e = new Error('Schedule check failed: ' + problems[0]); e.problems = problems; throw e; }
  }

  /* --- season generation ------------------------------------------------------------ */

  function teamSnapshot(t) {
    var g = Geo.forTeam(t);
    return { fullName: t.fullName, city: t.city, name: t.name, abbreviation: t.abbreviation, logo: t.logo, secondaryLogo: t.secondaryLogo || null,
      colors: { primary: t.colors.primary, secondary: t.colors.secondary, tertiary: t.colors.tertiary },
      conference: t.conference, division: t.division || null, geo: { lat: g.lat, lon: g.lon, tz: g.tz, region: g.region },
      arena: t.arena && t.arena.name ? { name: t.arena.name, capacity: t.arena.capacity || null } : null };
  }

  function store(save) {
    if (!save.schedule || !save.schedule.seasons) save.schedule = { version: VERSION, seasons: {} };
    return save.schedule;
  }
  function season(save, seasonYear) {
    var s = save.schedule;
    return s && s.seasons ? s.seasons[seasonYear == null ? save.calendar.seasonYear : seasonYear] || null : null;
  }

  /**
   * Generates a season's preseason and regular season, once, through the
   * pipeline: validate → opponent matrix → home/away → calendar & events →
   * fixed nights (opening, Christmas, finale) → constrained placement →
   * repair → mandatory checks (bounded retries) → tip-off times. Throws a
   * clear error, leaving the save untouched, if no valid schedule exists.
   */
  function generateSeason(save, seasonYear) {
    var st = store(save);
    var Y = seasonYear == null ? save.calendar.seasonYear : seasonYear;
    if (st.seasons[Y]) return st.seasons[Y];
    var rules = save.league.rules;
    Season.bind(save);
    // the season's permanent calendar entry when it has one (HDSeason; written when the season begins)
    var reg = save.league.calendars, inf = reg && reg[Y] ? reg[Y] : infoFor(Y, rules);
    var errors = validateConfig(save.teams, rules, Y, inf);
    if (errors.length) { var e = new Error(errors[0]); e.errors = errors; throw e; }
    var t0 = Date.now();
    var teams = save.teams.slice();
    var n = teams.length, G = Number(rules.seasonGames);
    var cal = buildCalendar(Y, rules, n, inf);
    var struct = standardStructure(teams, rules);
    // last season (Balanced rotation; an odd-length season's extra home game alternates)
    var prev = previousOf(save, Y, teams), prefer = null;
    if (prev && G % 2) prefer = teams.map(function (t, i) { return prev.home[i] != null && prev.games > 0 && prev.home[i] * 2 < prev.games; });
    var regular = null, attempts = 0, lastErr = null, directed = null;
    for (attempts = 1; attempts <= 8 && !regular; attempts++) {
      // regenerations get a fresh draw (the first schedule keeps its original seed)
      var regen = st.regens && st.regens[Y] ? ':r' + st.regens[Y] : '';
      var r = R.rng('schedule:' + R.seedOf(save) + ':' + Y + ':' + attempts + regen);
      if (struct) directed = standardGames(teams, struct, Y).games;
      else {
        try { directed = orient(teams, matrixFor(teams, rules, r, { prev: prev && prev.c }), G, r, prefer); } catch (qe) { lastErr = qe; continue; }
      }
      try {
        var placedGames = placeRegular(teams, directed, cal, rules, r, G);
        checkSeason(teams, placedGames, rules, cal, struct);
        regular = placedGames;
      } catch (err) { lastErr = err; }
    }
    if (!regular) {
      var fail = new Error('A valid schedule couldn’t be built with these rules (' + (lastErr ? lastErr.message : 'unknown') + '). Try a longer season calendar or relaxed density rules.');
      fail.cause = lastErr;
      throw fail;
    }
    var r2 = R.rng('schedule-times:' + R.seedOf(save) + ':' + Y);
    var pre = placePreseason(teams, cal, preseasonCount(rules), r2);
    var games = [];
    function add(list, phase, prefix) {
      list.sort(function (a, b) { return Season.compareDates(a.date, b.date) || a.home - b.home; });
      var xmas = ['12:00', '14:30', '17:00', '20:00', '22:30'], xi = 0;
      list.forEach(function (x, idx) {
        var home = teams[x.home], away = teams[x.away];
        var tz = Geo.forTeam(home).tz;
        games.push({
          id: 'g' + Y + '-' + prefix + String(idx + 1).padStart(4, '0'), seasonYear: Y, dynastyId: save.id,
          date: x.date, time: x.special === 'christmas' ? xmas[xi++ % xmas.length] : timeFor(r2, x.date, tz), tz: tz,
          awayId: away.id, homeId: home.id,
          phase: phase, round: null, seriesId: null, gameNumber: null, arenaId: home.id, neutral: false,
          status: 'scheduled', awayScore: null, homeScore: null, periods: null, ot: 0,
          spread: null, boxScoreRef: null, eventRef: null, special: x.special || null
        });
      });
    }
    add(pre, 'preseason', 'P');
    add(regular, 'regular', 'R');
    games.sort(function (a, b) { return Season.compareDates(a.date, b.date) || a.time.localeCompare(b.time) || a.id.localeCompare(b.id); });
    var snap = {};
    teams.forEach(function (t) { snap[t.id] = teamSnapshot(t); });
    st.seasons[Y] = {
      seasonYear: Y, dynastyId: save.id, generatedAt: save.calendar.currentDate,
      config: { seasonGames: G, playoff: PF.snapshot(rules), teams: n,
        preseasonGames: preseasonCount(rules), scheduleFormat: rules.scheduleFormat || 'nba', schedulingMethod: methodOf(rules), autoAdjustQuotas: methodOf(rules) === 'custom' ? (rules.autoAdjustQuotas === 'off' ? 'off' : 'on') : null,
        backToBacks: rules.backToBacks || 'standard', seasonCalendar: rules.seasonCalendar || 'standard', densityRules: rules.densityRules || 'modern',
        travelOptimization: rules.travelOptimization || 'on', structure: struct ? 'standard' : 'custom',
        divisionGames: quotaValue(rules.divisionGames), conferenceGames: quotaValue(rules.conferenceGames),
        openingDate: rules.openingDate || null, endDate: rules.endDate || null,
        calendarFormat: inf.format, calendarYear: inf.year,
        tradeDeadline: rules.tradeDeadline === 'off' ? 'off' : 'on', tradeDeadlineMode: rules.tradeDeadlineMode === 'date' ? 'date' : 'percent',
        tradeDeadlinePct: rules.tradeDeadlineMode === 'date' ? null : Number(rules.tradeDeadlinePct == null ? 65 : rules.tradeDeadlinePct),
        tradeDeadlineDate: rules.tradeDeadlineMode === 'date' ? rules.tradeDeadlineDate || null : null,
        allStar: (function () { var a = ASR().normalize(rules); return { enabled: a.allStarBreak === 'on', timing: a.allStarTiming, pct: a.allStarTiming === 'percent' ? a.allStarPct : null, date: a.allStarTiming === 'date' ? a.allStarDate : null, days: a.allStarBreakDays, host: a.allStarHost }; })(),
        attempts: attempts - 1, generationMs: Date.now() - t0 },
      // the official trade deadline, fixed now (null: no deadline this season)
      calendar: { preseasonStart: cal.preseasonStart, opening: cal.opening, finale: cal.finale, allStar: withGameCounts(cal.allStar, regular), christmas: cal.christmas,
        playInStart: cal.playInStart, playoffStart: cal.playoffStart, off: cal.off,
        tradeDeadline: tradeDeadlineFor(rules, cal, Y, games.filter(function (g) { return g.phase === 'regular'; }).map(function (g) { return g.date; })) },
      events: cal.events,
      teams: snap, games: games, series: [], postseason: null
    };
    // the season's All-Star host city, chosen with the schedule (scripts/all-star.js)
    if (st.seasons[Y].calendar.allStar && AllStar() && AllStar().assignHost) AllStar().assignHost(save, Y);
    return st.seasons[Y];
  }

  // the league's regular-season games before the break (the share the timing setting aimed for)
  function withGameCounts(a, regular) {
    if (!a) return null;
    var o = Object.assign({}, a);
    o.gamesTotal = regular.length;
    o.gamesBefore = regular.filter(function (x) { return Season.compareDates(x.date, a.start) < 0; }).length;
    return o;
  }

  /**
   * Re-fix a season's trade deadline from the league's current rules without touching its games
   * (Settings: only the deadline changed while the schedule can still be rebuilt).
   */
  function refreshTradeDeadline(save, Y) {
    var s = season(save, Y), rules = save.league.rules;
    if (!s || !s.calendar) return null;
    s.calendar.tradeDeadline = tradeDeadlineFor(rules, s.calendar, Y, s.games.filter(function (g) { return g.phase === 'regular'; }).map(function (g) { return g.date; }).sort());
    s.config.tradeDeadline = rules.tradeDeadline === 'off' ? 'off' : 'on';
    s.config.tradeDeadlineMode = rules.tradeDeadlineMode === 'date' ? 'date' : 'percent';
    s.config.tradeDeadlinePct = rules.tradeDeadlineMode === 'date' ? null : Number(rules.tradeDeadlinePct == null ? 65 : rules.tradeDeadlinePct);
    s.config.tradeDeadlineDate = rules.tradeDeadlineMode === 'date' ? rules.tradeDeadlineDate || null : null;
    return s.calendar.tradeDeadline;
  }

  function ensure(save) { if (!season(save)) generateSeason(save); return save; }

  /** Regenerate a season (only while none of its games has been played). */
  function regenerateSeason(save, seasonYear) {
    var Y = seasonYear == null ? save.calendar.seasonYear : seasonYear;
    var s = season(save, Y);
    if (s && (s.games.some(function (g) { return g.status === 'final' || g.status === 'in-progress'; }) || s.series.length)) return { regenerated: false, reason: 'games-played' };
    var keep = s;
    var st0 = store(save), prevRegen = st0.regens && st0.regens[Y];
    if (s) { delete save.schedule.seasons[Y]; st0.regens = st0.regens || {}; st0.regens[Y] = (prevRegen || 0) + 1; }
    try { generateSeason(save, Y); } catch (e) { if (keep) { save.schedule.seasons[Y] = keep; if (prevRegen) st0.regens[Y] = prevRegen; else delete st0.regens[Y]; } return { regenerated: false, reason: e.message }; }
    return { regenerated: true };
  }

  /* --- schedule context (rest, travel) and per-team overview --------------------------- */

  function teamSeasonGames(save, Y, teamId, phase) {
    return teamGames(save, Y, teamId).filter(function (g) { return g.status !== 'canceled' && (!phase || g.phase === phase); })
      .sort(function (a, b) { return Season.compareDates(a.date, b.date) || a.time.localeCompare(b.time); });
  }
  function venueGeo(save, Y, g) { var s = season(save, Y); var t = s && s.teams[g.homeId]; return t && t.geo ? t.geo : Geo.forTeam(teamById(save, g.homeId) || {}); }

  /**
   * Scheduling context of a game for one team — for previews, spreads and
   * (later) fatigue: rest days, back-to-back night, games in the last 7
   * days, consecutive road games, travel from the previous game, time zones.
   */
  function context(save, game, teamId) {
    var phase = game.phase === 'preseason' ? 'preseason' : game.phase === 'regular' ? 'regular' : null;
    var list = teamSeasonGames(save, game.seasonYear, teamId, phase);
    var i = list.indexOf(list.filter(function (x) { return x.id === game.id; })[0]);
    if (i < 0) return null;
    var prev = i > 0 ? list[i - 1] : null, next = list[i + 1] || null;
    var rest = prev ? Season.daysBetween(prev.date, game.date) - 1 : null;
    var nextGap = next ? Season.daysBetween(game.date, next.date) - 1 : null;
    var road = 0;
    for (var k = i; k >= 0 && list[k].awayId === teamId; k--) road++;
    var last7 = list.filter(function (x) { var dd = Season.daysBetween(x.date, game.date); return dd >= 0 && dd < 7; }).length;
    var from = prev ? venueGeo(save, game.seasonYear, prev) : Geo.forTeam(teamById(save, teamId) || {});
    var to = venueGeo(save, game.seasonYear, game);
    return { restDays: rest, backToBack: rest === 0 ? 'second' : nextGap === 0 ? 'first' : null, gamesLast7: last7,
      consecutiveRoad: road, travelMiles: Geo.miles(from, to), timeZoneChange: Geo.tzShift(from, to) };
  }

  /** Regular-season overview for a team (from the generated games). */
  function overview(save, Y, teamId) {
    var list = teamSeasonGames(save, Y, teamId, 'regular');
    var s = season(save, Y);
    var me = s.teams[teamId];
    var o = { games: list.length, home: 0, away: 0, division: 0, conference: 0, interconference: 0, backToBacks: 0,
      restAdvantage: 0, restDisadvantage: 0, longestHomeStand: 0, longestRoadTrip: 0, travelMiles: 0, perMonth: {} };
    var run = 0, runType = null, here = Geo.forTeam(teamById(save, teamId) || me || {});
    var restOf = {};
    function restFor(tid, g) { var c = context(save, g, tid); return c ? c.restDays : null; }
    list.forEach(function (g, i) {
      var home = g.homeId === teamId;
      if (home) o.home++; else o.away++;
      var opp = s.teams[home ? g.awayId : g.homeId];
      if (opp.division && opp.division === me.division) o.division++;
      else if (opp.conference === me.conference) o.conference++; else o.interconference++;
      if (i > 0 && Season.daysBetween(list[i - 1].date, g.date) === 1) o.backToBacks++;
      var type = home ? 'H' : 'A';
      run = type === runType ? run + 1 : 1; runType = type;
      if (home) o.longestHomeStand = Math.max(o.longestHomeStand, run); else o.longestRoadTrip = Math.max(o.longestRoadTrip, run);
      var venue = venueGeo(save, Y, g);
      o.travelMiles += Geo.miles(here, venue); here = venue;
      var mk = g.date.slice(0, -3); o.perMonth[mk] = (o.perMonth[mk] || 0) + 1;
      var mine = restFor(teamId, g), theirs = restFor(home ? g.awayId : g.homeId, g);
      if (mine != null && theirs != null && mine !== theirs) { if (mine > theirs) o.restAdvantage++; else o.restDisadvantage++; }
    });
    o.conference += o.division;                       // conference games include division games
    o.travelMiles += Geo.miles(here, Geo.forTeam(teamById(save, teamId) || me || {}));
    return o;
  }

  /* --- queries ----------------------------------------------------------------------- */

  function games(save, seasonYear) { var s = season(save, seasonYear); return s ? s.games : []; }
  function get(save, id) {
    var all = save.schedule ? save.schedule.seasons : {};
    for (var y in all) { var g = all[y].games.filter(function (x) { return x.id === id; })[0]; if (g) return g; }
    return null;
  }
  function teamGames(save, seasonYear, teamId) { return games(save, seasonYear).filter(function (g) { return g.awayId === teamId || g.homeId === teamId; }); }
  function gamesOn(save, date) {
    var y = date ? seasonOfDate(date) : save.calendar.seasonYear;
    // a long postseason can run past July 1 (the next season's start)
    return games(save, y).concat(date ? games(save, y - 1) : []).filter(function (g) { return g.date === date; })
      .sort(function (a, b) { return absoluteTime(a) - absoluteTime(b) || a.id.localeCompare(b.id); });
  }
  // Tip-off in Eastern-time minutes (local times differ by time zone)
  function absoluteTime(g) {
    var m = Number(g.time.slice(0, 2)) * 60 + Number(g.time.slice(3));
    var off = g.tz && Geo.TZ_OFFSET[g.tz] != null ? Geo.TZ_OFFSET[g.tz] : -5;
    return m + (-5 - off) * 60;
  }
  // A season runs July 1 – June 30
  function seasonOfDate(iso) { return Season.seasonOfDate(iso); }
  function seasons(save) { return Object.keys((save.schedule && save.schedule.seasons) || {}).map(Number).sort(function (a, b) { return b - a; }); }
  function isFinal(g) { return g.status === 'final'; }
  function counts(g) { return g.status !== 'canceled' && g.status !== 'postponed'; }

  // Identity of a team as of that season (falls back to the current team)
  function identity(save, seasonYear, teamId) {
    var s = season(save, seasonYear), snap = s && s.teams[teamId];
    if (snap && !snap.secondaryLogo) {
      // no secondary logo when the season was generated (or added later): borrow the team's current one
      // only while its primary logo is unchanged (same branding)
      var now = teamById(save, teamId);
      return Object.assign({}, snap, { secondaryLogo: now && now.logo === snap.logo ? now.secondaryLogo || null : null });
    }
    return snap || (function () { var t = teamById(save, teamId); return t ? teamSnapshot(t) : { fullName: teamId, abbreviation: '???', logo: '', colors: { primary: '#555555', secondary: '#dddddd', tertiary: '#999999' } }; })();
  }

  /** Record from completed games: { w, l, last10: { w, l }, streak: { type, count }, pf, pa } */
  function record(save, seasonYear, teamId, phase, uptoDate) {
    var list = teamGames(save, seasonYear, teamId).filter(function (g) {
      return isFinal(g) && (phase ? (phase === 'postseason' ? ['play-in', 'playoffs', 'finals'].indexOf(g.phase) !== -1 : g.phase === phase) : true) &&
        (!uptoDate || Season.compareDates(g.date, uptoDate) < 0);
    }).sort(function (a, b) { return Season.compareDates(a.date, b.date) || a.time.localeCompare(b.time); });
    var w = 0, l = 0, pf = 0, pa = 0, res = [];
    list.forEach(function (g) {
      var mine = g.homeId === teamId ? g.homeScore : g.awayScore, theirs = g.homeId === teamId ? g.awayScore : g.homeScore;
      pf += mine; pa += theirs;
      if (mine > theirs) { w++; res.push({ win: true, margin: mine - theirs }); } else { l++; res.push({ win: false, margin: mine - theirs }); }
    });
    var last = res.slice(-10);
    var streak = { type: null, count: 0 };
    for (var i = res.length - 1; i >= 0; i--) {
      var t = res[i].win ? 'W' : 'L';
      if (!streak.type) streak.type = t;
      if (streak.type !== t) break;
      streak.count++;
    }
    return { w: w, l: l, pf: pf, pa: pa, results: res,
      last10: { w: last.filter(function (x) { return x.win; }).length, l: last.filter(function (x) { return !x.win; }).length }, streak: streak };
  }

  /* --- point spreads --------------------------------------------------------------- */

  function starterAverage(save, teamId) {
    var lu = (save.lineups || {})[teamId];
    if (!lu) return null;
    var byId = {};
    (save.players || []).forEach(function (p) { byId[p.id] = p; });
    var ids = Object.keys(lu).map(function (k) { return lu[k]; }).filter(function (id) { return byId[id]; });
    return ids.length ? ids.reduce(function (s, id) { return s + byId[id].overall; }, 0) / ids.length : null;
  }

  /**
   * Team strength for a game, from data the dynasty actually has:
   * roster rating (team overall), in the playoffs weighted toward the
   * starting five (shorter rotations), the head coach, and recent form
   * (average margin over the last 10 completed games, min 5, capped).
   * Injuries / fatigue / rest aren't tracked yet, so they aren't used.
   */
  function strength(save, teamId, game) {
    var t = teamById(save, teamId);
    if (!t) return { value: 60, parts: {} };
    var base = t.overall;
    var playoff = game && ['play-in', 'playoffs', 'finals'].indexOf(game.phase) !== -1;
    var starters = starterAverage(save, teamId);
    var roster = playoff && starters != null ? base * (1 - SPREAD.playoffStarterWeight) + starters * SPREAD.playoffStarterWeight : base;
    var coach = Coaches() && save.coaches ? Coaches().forTeam(save, teamId) : null;
    var coachAdj = coach ? (Coaches().overall(coach) - 60) * SPREAD.coachWeight : 0;
    var rec = record(save, game ? game.seasonYear : save.calendar.seasonYear, teamId, game && game.phase === 'preseason' ? 'preseason' : null, game ? game.date : null);
    var recent = rec.results.slice(-SPREAD.formGames);
    var form = recent.length >= SPREAD.formMinGames
      ? clamp(recent.reduce(function (s, x) { return s + x.margin; }, 0) / recent.length * SPREAD.formWeight, -SPREAD.formCap, SPREAD.formCap) : 0;
    // Rest: second night of a back-to-back (schedule data). Playoffs never have back-to-backs.
    var cx = game && !playoff ? context(save, game, teamId) : null;
    var rest = cx && cx.backToBack === 'second' ? -SPREAD.b2bPenalty : 0;
    return { value: roster + coachAdj + form + rest, parts: { roster: Math.round(roster * 10) / 10, coach: Math.round(coachAdj * 100) / 100, form: Math.round(form * 100) / 100, rest: rest } };
  }

  /**
   * Projected home margin = (home strength − away strength) × factor + home-court.
   * Locked (pregame / historical) spreads are returned as stored, never recalculated.
   */
  function projection(save, game) {
    if (game.spread) return game.spread;
    var playoff = ['play-in', 'playoffs', 'finals'].indexOf(game.phase) !== -1;
    var hs = strength(save, game.homeId, game), as = strength(save, game.awayId, game);
    var hca = game.neutral ? SPREAD.neutralHomeCourt : playoff ? SPREAD.playoffHomeCourt : SPREAD.homeCourt;
    var margin = (hs.value - as.value) * SPREAD.factor + hca;
    return { homeMargin: Math.round(margin * 100) / 100, version: SPREAD.version,
      inputs: { home: hs.parts, away: as.parts, factor: SPREAD.factor, homeCourt: hca, neutral: !!game.neutral, phase: game.phase }, lockedAt: null };
  }

  // Half-point spreads; |margin| under 0.25 is a pick'em
  function roundSpread(m) { return Math.round(m * 2) / 2; }
  /** Spread for one side of a game: negative = favored. -> number (0 = PK) */
  function spreadFor(save, game, teamId) {
    var m = roundSpread(projection(save, game).homeMargin);
    if (m === 0) return 0;
    return teamId === game.homeId ? -m : m;
  }
  function formatSpread(v) {
    if (!v) return 'PK';
    var abs = Math.abs(v), txt = abs % 1 ? abs.toFixed(1) : String(abs);
    return (v < 0 ? '−' : '+') + txt;
  }
  /** "ATL −3.5" (the favorite's line) or "PK" */
  function favoriteLine(save, game) {
    var m = roundSpread(projection(save, game).homeMargin);
    if (m === 0) return { teamId: null, text: 'PK', value: 0 };
    var fav = m > 0 ? game.homeId : game.awayId;
    return { teamId: fav, value: -Math.abs(m), text: identity(save, game.seasonYear, fav).abbreviation + ' ' + formatSpread(-Math.abs(m)) };
  }

  /** Freeze a game's spread just before tip-off (idempotent). */
  function lockSpread(save, gameId, when) {
    var g = get(save, gameId);
    if (!g || g.spread) return g ? g.spread : null;
    var p = projection(save, g);
    g.spread = { homeMargin: p.homeMargin, version: p.version, inputs: p.inputs, lockedAt: when || save.calendar.currentDate };
    return g.spread;
  }

  /* --- results ---------------------------------------------------------------------- */

  /**
   * Record a completed game (the game engine's entry point). Idempotent:
   * a final game is never recorded twice. Locks the pregame spread first.
   * result = { awayScore, homeScore, periods?: { away: [], home: [] }, boxScoreRef?, eventRef? }
   */
  function recordResult(save, gameId, result) {
    var g = get(save, gameId);
    if (!g) return { recorded: false, reason: 'not-found' };
    if (g.status === 'final') return { recorded: false, reason: 'already-final' };
    if (g.status === 'canceled') return { recorded: false, reason: 'canceled' };
    var a = result.awayScore, h = result.homeScore;
    if (!Number.isInteger(a) || !Number.isInteger(h) || a < 0 || h < 0 || a === h) return { recorded: false, reason: 'invalid-score' };
    lockSpread(save, gameId, g.date);
    g.awayScore = a; g.homeScore = h;
    g.periods = result.periods || null;
    g.ot = g.periods ? Math.max(0, g.periods.home.length - 4) : (result.ot || 0);
    g.status = 'final';
    g.boxScoreRef = result.boxScoreRef || null;
    g.eventRef = result.eventRef || null;
    if (g.phase === 'regular' && save.standings) {
      [[g.homeId, h > a], [g.awayId, a > h]].forEach(function (x) {
        var s = save.standings[x[0]];
        if (!s) return;
        if (x[1]) s.wins++; else s.losses++;
        var t = x[1] ? 'W' : 'L';
        s.streak = s.streak && s.streak.type === t ? { type: t, count: s.streak.count + 1 } : { type: t, count: 1 };
      });
    }
    if (g.seriesId) advanceSeries(save, g);
    return { recorded: true, game: g };
  }

  function statusLabel(g) {
    if (g.status === 'final') return g.ot ? 'Final/' + (g.ot > 1 ? g.ot : '') + 'OT' : 'Final';
    return { 'scheduled': 'Scheduled', 'in-progress': 'In Progress', 'if-necessary': 'If Necessary', 'postponed': 'Postponed', 'canceled': 'Canceled' }[g.status] || g.status;
  }

  /* --- postseason ------------------------------------------------------------------- */

  var ROUND_NAMES = { 'play-in': 'Play-In Tournament', 1: 'First Round', 2: 'Conference Semifinals', 3: 'Conference Finals', finals: 'Finals' };

  /*
   * The postseason follows the season's own playoff format (HDPlayoffFormat.ofSeason: the rules
   * snapshot stored when the season was generated, or the format of a season generated before).
   * Qualification pools: each conference (split) or the league ('league'). Series keys:
   *   <pool>-PI78 / -PI910 / -PI8   the play-in: seeds Q−1 v Q, Q+1 v Q+2, then the last place
   *                                 (the keys keep their 16-team names whatever Q is)
   *   <pool>-R<r>-<n>               pool round r. Fixed bracket: n = the best seed that can reach
   *                                 the slot (round 1: the top seed). Reseeded rounds (r > 1): n =
   *                                 the higher seed of the matchup.
   *   FINALS                        the League Finals (conference champions, or the league's last two)
   * A round is created once every series before it in the pool is decided (two days' rest after
   * its last game; three before the Finals); a first-round bye is no series at all.
   */
  function poolIds(s, f) {
    if (!f.split) return ['league'];
    var confs = {};
    Object.keys(s.teams).forEach(function (id) { if (s.teams[id].conference) confs[s.teams[id].conference] = true; });
    return Object.keys(confs).sort();
  }
  function poolSize(f) {
    var P = Math.pow(2, f.split ? f.rounds - 1 : f.rounds), b = f.split ? f.byes / 2 : f.byes;
    return { P: P, b: b, Q: P - b, R: f.rounds - 1 };
  }

  // Seeds come from the standings service: the same ranking and tiebreakers
  // the Standings tab shows (scripts/standings.js)
  function seeding(save, seasonYear, pool) {
    if (Standings && Standings()) {
      var o = (pool === 'league' ? Standings().leagueOrder(save, seasonYear) : Standings().conferenceOrder(save, seasonYear, pool)).filter(function (id) { return teamById(save, id); });
      if (o.length) return o;
    }
    var s = season(save, seasonYear);
    var ids = Object.keys(s.teams).filter(function (id) { return (pool === 'league' || s.teams[id].conference === pool) && teamById(save, id); });
    var tb = R.rng('seeding:' + R.seedOf(save) + ':' + seasonYear);
    var rows = ids.map(function (id) { var r = record(save, seasonYear, id, 'regular'); return { id: id, pct: r.w + r.l ? r.w / (r.w + r.l) : 0, diff: r.pf - r.pa, coin: tb.next() }; });
    rows.sort(function (a, b) { return b.pct - a.pct || b.diff - a.diff || a.coin - b.coin; });
    return rows.map(function (x) { return x.id; });
  }

  function seriesGames(series) { return series.games; }

  // Home pattern by games in the series (higher seed = "top"): H-H-A-A-H-A-H…, best of 3 H-A-H
  // (seasons generated before the playoff settings keep H-H-A)
  function homePattern(len, legacy) { return PF.homePattern(len, legacy); }

  function createSeries(save, s, o) {
    var len = o.length, needed = Math.floor(len / 2) + 1;
    var id = 's' + s.seasonYear + '-' + o.key;
    if (s.series.some(function (x) { return x.id === id; })) return null;
    var series = { id: id, round: o.round, conference: o.conference || null, name: o.name, topId: o.topId, bottomId: o.bottomId,
      topSeed: o.topSeed || null, bottomSeed: o.bottomSeed || null, length: len, needed: needed, wins: {}, winnerId: null, games: [] };
    series.wins[o.topId] = 0; series.wins[o.bottomId] = 0;
    var pattern = homePattern(len, !!PF.ofSeason(s).legacy);
    var phase = o.round === 'finals' ? 'finals' : o.round === 'play-in' ? 'play-in' : 'playoffs';
    var r = R.rng('series:' + R.seedOf(save) + ':' + id);
    var offsets = seriesOffsets(len);
    for (var i = 0; i < len; i++) {
      var date = Season.addDays(o.start, offsets[i]);
      var homeTop = pattern[i] === 1;
      var home = homeTop ? o.topId : o.bottomId;
      var g = { id: 'g' + s.seasonYear + '-' + o.key + '-G' + (i + 1), seasonYear: s.seasonYear, dynastyId: save.id, date: date,
        time: timeFor(r, date, null), tz: Geo.forTeam(teamById(save, home) || {}).tz, awayId: homeTop ? o.bottomId : o.topId, homeId: home,
        phase: phase, round: o.round, seriesId: id, gameNumber: len > 1 ? i + 1 : null, arenaId: home, neutral: false,
        status: i < needed ? 'scheduled' : 'if-necessary', awayScore: null, homeScore: null, periods: null, ot: 0,
        spread: null, boxScoreRef: null, eventRef: null };
      s.games.push(g);
      series.games.push(g.id);
    }
    s.series.push(series);
    return series;
  }

  function regularSeasonDone(save, seasonYear) {
    return games(save, seasonYear).filter(function (g) { return g.phase === 'regular'; }).every(isFinal);
  }

  /**
   * After the regular season: seeds from the actual standings and creates
   * the play-in (if the format has one) or the first round. Later rounds are
   * created as series finish (advanceSeries). -> { generated, reason? }
   */
  function generatePostseason(save, seasonYear) {
    var Y = seasonYear == null ? save.calendar.seasonYear : seasonYear;
    var s = season(save, Y);
    if (!s) return { generated: false, reason: 'no-season' };
    if (s.postseason) return { generated: false, reason: 'already-generated' };
    if (!regularSeasonDone(save, Y)) return { generated: false, reason: 'regular-season-in-progress' };
    var f = PF.ofSeason(s), z = poolSize(f), pools = poolIds(s, f), need = z.Q + (f.playIn ? 2 : 0);
    var orders = {};
    pools.forEach(function (p) { orders[p] = seeding(save, Y, p); });
    // the format was checked against the league when it was chosen; a pool that still can't fill
    // its places gets no postseason rather than phantom teams
    if ((f.split && pools.length !== 2) || pools.some(function (p) { return orders[p].length < need; })) return { generated: false, reason: 'format-does-not-fit' };
    s.postseason = { generated: true, format: f.legacy || null, seeds: {}, champion: null };
    pools.forEach(function (p) {
      var order = orders[p];
      s.postseason.seeds[p] = order.slice(0, need);
      if (f.playIn) {
        var start = s.calendar ? s.calendar.playInStart : Season.addDays(Season.dates(Y).playoffs, -4), Q = z.Q;
        createSeries(save, s, { key: p + '-PI78', round: 'play-in', conference: p, name: (Q - 1) + ' vs ' + Q, topId: order[Q - 2], bottomId: order[Q - 1], topSeed: Q - 1, bottomSeed: Q, length: 1, start: start });
        createSeries(save, s, { key: p + '-PI910', round: 'play-in', conference: p, name: (Q + 1) + ' vs ' + (Q + 2), topId: order[Q], bottomId: order[Q + 1], topSeed: Q + 1, bottomSeed: Q + 2, length: 1, start: start });
      }
    });
    progress(save, s);
    return { generated: true };
  }

  function seriesById(s, id) { return s.series.filter(function (x) { return x.id === id; })[0] || null; }

  function advanceSeries(save, g) {
    var s = season(save, g.seasonYear);
    var sr = seriesById(s, g.seriesId);
    if (!sr || sr.winnerId) return;
    var winner = g.homeScore > g.awayScore ? g.homeId : g.awayId;
    sr.wins[winner]++;
    var played = sr.games.map(function (id) { return s.games.filter(function (x) { return x.id === id; })[0]; });
    if (sr.wins[winner] >= sr.needed) {
      sr.winnerId = winner;
      played.forEach(function (x) { if (x.status !== 'final') x.status = 'canceled'; });   // never played, never counted
    } else {
      // The next game becomes necessary once neither side can have won yet
      var gamesLeftNeeded = sr.needed - Math.max(sr.wins[sr.topId], sr.wins[sr.bottomId]);
      var finals = played.filter(isFinal).length;
      played.forEach(function (x, i) { if (x.status === 'if-necessary' && i < finals + gamesLeftNeeded) x.status = 'scheduled'; });
    }
    if (sr.winnerId) progress(save, s);
  }

  /** Fixed bracket slots of a pool with P positions: rounds[r - 1] = [{ n, kids }] (round 1 kids: [top seed, low seed]). */
  function bracketTree(P) {
    var order = PF.seedOrder(P), out = [], cur = [];
    for (var i = 0; i < order.length; i += 2) cur.push({ n: Math.min(order[i], order[i + 1]), kids: [Math.min(order[i], order[i + 1]), Math.max(order[i], order[i + 1])] });
    while (cur.length >= 1) {
      out.push(cur);
      if (cur.length === 1) break;
      var next = [];
      for (var j = 0; j < cur.length; j += 2) next.push({ n: Math.min(cur[j].n, cur[j + 1].n), kids: [cur[j], cur[j + 1]] });
      cur = next;
    }
    return out;
  }

  /**
   * Create every series whose teams are now known (idempotent): the last play-in game, each pool
   * round once the round before it is decided, the League Finals, and the champion.
   */
  function progress(save, s) {
    var f = PF.ofSeason(s), z = poolSize(f), pools = poolIds(s, f), ps = s.postseason;
    function find(key) { return seriesById(s, 's' + s.seasonYear + '-' + key); }
    function loser(sr) { return sr.winnerId === sr.topId ? sr.bottomId : sr.topId; }
    function seedIn(sr, id) { return sr.topId === id ? sr.topSeed : sr.bottomSeed; }
    var names = PF.roundNames(f.rounds, f.split), tree = z.P >= 2 ? bracketTree(z.P) : [];
    var out = {}, lastRound = [];
    pools.forEach(function (p) {
      var Q = z.Q, roundStart = s.calendar ? s.calendar.playoffStart : Season.dates(s.seasonYear).playoffs;
      if (f.playIn) {
        var a = find(p + '-PI78'), b = find(p + '-PI910');
        if (!a || !b || !a.winnerId || !b.winnerId) return;
        var c = find(p + '-PI8');
        if (!c) c = createSeries(save, s, { key: p + '-PI8', round: 'play-in', conference: p, name: 'For the ' + Q + ' seed', topId: loser(a), bottomId: b.winnerId,
          topSeed: f.legacy ? 8 : seedIn(a, loser(a)), bottomSeed: f.legacy ? 9 : seedIn(b, b.winnerId), length: 1,
          start: Season.addDays(s.calendar ? s.calendar.playInStart : Season.addDays(Season.dates(s.seasonYear).playoffs, -4), 2) });
        if (!c.winnerId) return;
        // the play-in winners become seeds Q − 1 and Q
        if (ps.seeds[p].length > Q) ps.seeds[p] = ps.seeds[p].slice(0, Q - 2).concat([a.winnerId, c.winnerId]);
        var lastPlayIn = s.games.filter(function (g) { return g.phase === 'play-in' && g.status !== 'canceled'; }).reduce(function (m, g) { return !m || Season.compareDates(g.date, m) > 0 ? g.date : m; }, null);
        if (lastPlayIn && Season.compareDates(roundStart, Season.addDays(lastPlayIn, 2)) < 0) roundStart = Season.addDays(lastPlayIn, 2);
      }
      var seeds = ps.seeds[p];
      function seedOf(id) { return seeds.indexOf(id) + 1; }
      // round 1 from the fixed bracket: a slot whose low seed didn't qualify is a bye
      var alive = [];          // after each round: [{ id, n }] in bracket order
      if (!z.R) alive = seeds.slice(0, f.split ? 1 : 2).map(function (id, i) { return { id: id, n: i + 1 }; });   // one round: straight to the Finals
      else tree[0].forEach(function (sl) { alive.push({ slot: sl }); });
      for (var r = 1; r <= z.R; r++) {
        var matchups = [];
        if (r === 1) {
          alive = alive.map(function (x) {
            var hi = x.slot.kids[0], lo = x.slot.kids[1];
            if (lo > Q) return { id: seeds[hi - 1], n: x.slot.n, bye: true };
            matchups.push({ key: p + '-R1-' + x.slot.n, top: seeds[hi - 1], bot: seeds[lo - 1] });
            return { key: p + '-R1-' + x.slot.n, n: x.slot.n };
          });
        } else if (f.reseed) {
          var ids = alive.map(function (x) { return x.id; }).sort(function (u, v) { return seedOf(u) - seedOf(v); });
          var m = ids.length;
          alive = [];
          for (var i = 0; i < m / 2; i++) {
            var key = p + '-R' + r + '-' + seedOf(ids[i]);
            matchups.push({ key: key, top: ids[i], bot: ids[m - 1 - i] });
            alive.push({ key: key, n: seedOf(ids[i]) });
          }
        } else {
          var nx = [];
          for (var k = 0; k < alive.length; k += 2) {
            var u = alive[k], v = alive[k + 1], n = Math.min(u.n, v.n);
            var t1 = seedOf(u.id) <= seedOf(v.id) ? u.id : v.id;
            matchups.push({ key: p + '-R' + r + '-' + n, top: t1, bot: t1 === u.id ? v.id : u.id });
            nx.push({ key: p + '-R' + r + '-' + n, n: n });
          }
          alive = nx;
        }
        // start: the first round after the regular season / play-in; later rounds two days after this pool's previous round
        var start = r === 1 ? roundStart : Season.addDays(lastPlayed(s, lastRound), 2);
        var round = [];
        matchups.forEach(function (mu) {
          var sr = find(mu.key) || createSeries(save, s, { key: mu.key, round: r, conference: p,
            name: r === 1 ? seedOf(mu.top) + ' vs ' + seedOf(mu.bot) : names[r - 1], topId: mu.top, bottomId: mu.bot,
            topSeed: seedOf(mu.top), bottomSeed: seedOf(mu.bot), length: f.series[r - 1], start: start });
          round.push(sr);
        });
        lastRound = round;
        if (round.some(function (sr) { return !sr.winnerId; })) return;
        alive = alive.map(function (x) { return x.key ? { id: find(x.key).winnerId, n: x.n } : x; });
      }
      out[p] = { teams: alive.map(function (x) { return x.id; }), last: lastRound, start: roundStart };
    });
    if (pools.every(function (p) { return out[p]; }) && !find('FINALS')) {
      var A, B, last = [];
      pools.forEach(function (p) { last = last.concat(out[p].last); });
      if (f.split) {
        A = out[pools[0]].teams[0]; B = out[pools[1]].teams[0];
        var aTop;
        if (f.legacy) {
          var ra = record(save, s.seasonYear, A, 'regular'), rb = record(save, s.seasonYear, B, 'regular');
          aTop = ra.w - ra.l > rb.w - rb.l || (ra.w - ra.l === rb.w - rb.l && (ra.pf - ra.pa) >= (rb.pf - rb.pa));
        } else {
          // home court: the better regular-season record, by the league-wide standings and tiebreakers
          var lo = seeding(save, s.seasonYear, 'league');
          aTop = lo.indexOf(A) !== -1 && (lo.indexOf(B) === -1 || lo.indexOf(A) < lo.indexOf(B));
        }
        if (!aTop) { var t = A; A = B; B = t; }
      } else {
        var two = out.league.teams, sd = ps.seeds.league;
        A = sd.indexOf(two[0]) <= sd.indexOf(two[1]) ? two[0] : two[1]; B = A === two[0] ? two[1] : two[0];
      }
      var fs = last.length ? Season.addDays(lastPlayed(s, last), 3) : pools.reduce(function (m, p) { return Season.compareDates(out[p].start, m) > 0 ? out[p].start : m; }, out[pools[0]].start);
      createSeries(save, s, { key: 'FINALS', round: 'finals', name: 'Finals', topId: A, bottomId: B,
        topSeed: f.split ? null : ps.seeds.league.indexOf(A) + 1, bottomSeed: f.split ? null : ps.seeds.league.indexOf(B) + 1,
        length: f.series[f.rounds - 1], start: fs });
    }
    var fin = find('FINALS');
    if (fin && fin.winnerId) ps.champion = fin.winnerId;
    s.games.sort(function (a, b) { return Season.compareDates(a.date, b.date) || a.time.localeCompare(b.time); });
  }
  // Date of the last game played in these series (a new round follows them,
  // not unrelated series still scheduled elsewhere in the bracket)
  function lastPlayed(s, list) {
    var ids = {};
    list.forEach(function (sr) { sr.games.forEach(function (id) { ids[id] = true; }); });
    return s.games.filter(function (g) { return ids[g.id] && g.status === 'final'; })
      .reduce(function (m, g) { return !m || Season.compareDates(g.date, m) > 0 ? g.date : m; }, null) || latestDate(s);
  }
  function latestDate(s) {
    return s.games.filter(function (g) { return g.status !== 'canceled'; }).reduce(function (m, g) { return Season.compareDates(g.date, m) > 0 ? g.date : m; }, s.games[0].date);
  }

  /** "Boston leads series 2–1" / "Series tied 1–1" / "Atlanta wins series 4–2" */
  function seriesSummary(save, seriesId, seasonYear) {
    var s = season(save, seasonYear);
    var sr = s && seriesById(s, seriesId);
    if (!sr) return null;
    var a = sr.wins[sr.topId], b = sr.wins[sr.bottomId];
    var name = function (id) { return identity(save, s.seasonYear, id).name || identity(save, s.seasonYear, id).fullName; };
    if (sr.length === 1) return sr.winnerId ? name(sr.winnerId) + ' won' : null;
    if (sr.winnerId) return name(sr.winnerId) + ' wins series ' + Math.max(a, b) + '–' + Math.min(a, b);
    if (a === b) return 'Series tied ' + a + '–' + b;
    return name(a > b ? sr.topId : sr.bottomId) + ' leads series ' + Math.max(a, b) + '–' + Math.min(a, b);
  }
  function roundName(g, s) {
    if (g.phase === 'preseason') return 'Preseason';
    if (g.phase === 'regular') return 'Regular Season';
    var sr = s && seriesById(s, g.seriesId);
    if (g.phase === 'play-in') return 'Play-In Tournament' + (sr ? ' · ' + sr.name : '');
    if (g.phase === 'finals') return 'Finals' + (g.gameNumber ? ' — Game ' + g.gameNumber : '');
    var f = PF.ofSeason(s), rn = PF.roundNames(f.rounds, f.split)[g.round - 1] || 'Playoffs';
    var c = sr && sr.conference && sr.conference !== 'league' ? sr.conference : null;
    // "Eastern Conference First Round", "Western Conference Semifinals", "Quarterfinals" (league-wide)
    var conf = c ? (({ east: 'Eastern', west: 'Western' })[c] || c.charAt(0).toUpperCase() + c.slice(1)) + ' ' : '';
    if (conf && !/^Conference /.test(rn)) conf += 'Conference ';
    return conf + rn + (g.gameNumber ? ' — Game ' + g.gameNumber : '');
  }

  /* --- validation --------------------------------------------------------------------- */

  var STATUSES = ['scheduled', 'in-progress', 'final', 'if-necessary', 'postponed', 'canceled'];
  var PHASES = ['preseason', 'regular', 'play-in', 'playoffs', 'finals'];
  function isValid(save) {
    var st = save.schedule;
    if (st === undefined) return true;
    if (!st || !st.seasons || typeof st.seasons !== 'object') return false;
    var ids = {};
    return Object.keys(st.seasons).every(function (y) {
      var s = st.seasons[y];
      return s && Number(y) === s.seasonYear && Array.isArray(s.games) && Array.isArray(s.series) && s.teams && s.games.every(function (g) {
        if (!g || ids[g.id] || typeof g.id !== 'string') return false;
        ids[g.id] = true;
        return Season.isValidDate(g.date) && /^\d{2}:\d{2}$/.test(g.time) && g.awayId !== g.homeId && PHASES.indexOf(g.phase) !== -1 &&
          STATUSES.indexOf(g.status) !== -1 &&
          (g.status !== 'final' || (Number.isInteger(g.awayScore) && Number.isInteger(g.homeScore) && g.awayScore !== g.homeScore));
      });
    });
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, SPREAD: SPREAD, ROUND_NAMES: ROUND_NAMES,
    validateConfig: validateConfig, analyze: analyze, infoFor: infoFor, autoDays: autoDays, tradeDeadlineFor: tradeDeadlineFor, refreshTradeDeadline: refreshTradeDeadline, quotaCounts: quotaCounts, fillCounts: fillCounts, quotasOf: quotasOf, methodOf: methodOf, matrixFor: matrixFor, distribution: distribution, previousOf: previousOf, structureOf: structureOf, monthDay: monthDay, postseasonEnd: postseasonEnd, generateSeason: generateSeason, ensure: ensure, regenerateSeason: regenerateSeason,
    buildCalendar: buildCalendar, standardStructure: standardStructure, standardGames: standardGames, DENSITY: DENSITY, B2B_TARGET: B2B_TARGET, B2B_PLAN: B2B_PLAN, planBackToBacks: planBackToBacks, VARIETY: VARIETY, eventsFor: eventsFor, keyDates: keyDates,
    context: context, overview: overview, absoluteTime: absoluteTime,
    season: season, seasons: seasons, games: games, get: get, teamGames: teamGames, gamesOn: gamesOn, seasonOfDate: seasonOfDate,
    identity: identity, record: record, isFinal: isFinal, statusLabel: statusLabel,
    strength: strength, projection: projection, spreadFor: spreadFor, formatSpread: formatSpread, favoriteLine: favoriteLine, lockSpread: lockSpread,
    recordResult: recordResult, generatePostseason: generatePostseason, seriesOffsets: seriesOffsets, bracketTree: bracketTree, seriesSummary: seriesSummary, roundName: roundName,
    seriesById: function (save, y, id) { var s = season(save, y); return s ? seriesById(s, id) : null; },
    isValid: isValid
  };
});
