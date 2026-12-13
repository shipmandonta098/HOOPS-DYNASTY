/* ==========================================================================
   HOOPS DYNASTY — Simple Rating System and expected wins (analytics only; no DOM,
   no side effects, nothing stored)

     HDSRS.compute(save, seasonYear) -> {
       seasonYear, games, complete, provisional,
       teams: { [teamId]: { gp, mov, sos, srs, pf, pa, expW, expL, expPct } }
     }
     HDSRS.expected(pf, pa, gp, exponent?) -> { pct, w, l } | null

   SRS (Basketball-Reference's Simple Rating System) from the season's completed
   REGULAR-SEASON games in save.schedule (the same records the standings use):
       SRS(team) = MOV(team) + average SRS of the opponents it played (game by game)
       MOV = average scoring margin; SOS = SRS − MOV (strength of schedule)
   Only games between rated teams enter the system (a team needs CONFIG.minGames games
   to be rated), so it stays exactly centred; `mov` reported is over all the team's games.
   Solved by iterating the equation for every team at once (Jacobi steps, each
   followed by re-centring so the league average is exactly 0) until no rating
   moves by more than CONFIG.tolerance. Home court and blowouts are not adjusted,
   as on Basketball-Reference. A team with fewer than CONFIG.minGames games gets
   null ("—"); the whole table is `provisional` until the regular season is over.
   Results are cached per season and invalidated by a fingerprint of the results.

   Expected W–L (Pythagorean expectation, basketball exponent):
       pct = PF^e / (PF^e + PA^e)      e = CONFIG.exponent (13.91, Daryl Morey's NBA value)
       expected wins = round(pct × games played)  (nearest whole win, .5 rounds up)
       expected losses = games played − expected wins (so they always add up)
   Uses actual points for and against; it is not a preseason projection.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDSRS = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = {
    exponent: 13.91,      // Pythagorean exponent for basketball (NBA)
    minGames: 5,          // fewer games than this: no rating
    tolerance: 1e-7,
    maxIterations: 2000
  };

  var cache = {};

  function seasonOf(save, Y) { var s = save && save.schedule && save.schedule.seasons; return s ? s[Y] || null : null; }
  function isFinal(g) { return g.status === 'final' && typeof g.homeScore === 'number' && typeof g.awayScore === 'number'; }

  function expected(pf, pa, gp, exponent) {
    var e = exponent || CONFIG.exponent;
    if (!(gp > 0) || !(pf > 0) || !(pa > 0)) return null;
    var a = Math.pow(pf, e), b = Math.pow(pa, e), pct = a / (a + b);
    var w = Math.floor(pct * gp + 0.5);
    return { pct: pct, w: w, l: gp - w };
  }
  // Per-game averages keep the powers small; the ratio (and so the result) is the same as with totals
  function expectedFromTotals(pf, pa, gp) { return gp > 0 ? expected(pf / gp, pa / gp, gp) : null; }

  function compute(save, seasonYear) {
    var Y = seasonYear == null ? save.calendar.seasonYear : seasonYear, s = seasonOf(save, Y);
    var out = { seasonYear: Y, games: 0, complete: false, provisional: true, teams: {} };
    if (!s) return out;
    var games = (s.games || []).filter(function (g) { return g.phase === 'regular' && isFinal(g); });
    var regular = (s.games || []).filter(function (g) { return g.phase === 'regular' && g.status !== 'canceled'; });
    var fp = (save.id || '') + ':' + Y + ':' + regular.length + ':' + games.length + ':' + games.reduce(function (a, g) { return a + g.homeScore * 3 + g.awayScore; }, 0);
    if (cache[Y] && cache[Y].fp === fp) return cache[Y].out;

    var ids = Object.keys(s.teams || {}), rec = {};
    ids.forEach(function (id) { rec[id] = { gp: 0, pf: 0, pa: 0, opp: [] }; });
    games.forEach(function (g) {
      var h = rec[g.homeId], a = rec[g.awayId];
      if (!h || !a) return;
      h.gp++; h.pf += g.homeScore; h.pa += g.awayScore; h.opp.push(g.awayId);
      a.gp++; a.pf += g.awayScore; a.pa += g.homeScore; a.opp.push(g.homeId);
    });
    // The system is solved over games between rated teams only (a team with too few
    // games has no rating to lean on); early in a season that's what keeps it centred.
    var isRated = {}, sub = {};
    ids.forEach(function (id) { if (rec[id].gp >= CONFIG.minGames) isRated[id] = true; });
    ids.forEach(function (id) { if (isRated[id]) sub[id] = { m: 0, opp: [] }; });
    games.forEach(function (g) {
      if (!isRated[g.homeId] || !isRated[g.awayId]) return;
      sub[g.homeId].m += g.homeScore - g.awayScore; sub[g.homeId].opp.push(g.awayId);
      sub[g.awayId].m += g.awayScore - g.homeScore; sub[g.awayId].opp.push(g.homeId);
    });
    var rated = ids.filter(function (id) { return isRated[id] && sub[id].opp.length; });
    var mov = {}, srs = {};
    rated.forEach(function (id) { mov[id] = sub[id].m / sub[id].opp.length; srs[id] = mov[id]; });
    for (var it = 0; it < CONFIG.maxIterations && rated.length; it++) {
      var next = {}, mean = 0, delta = 0;
      rated.forEach(function (id) {
        var o = sub[id].opp, sum = 0;
        for (var i = 0; i < o.length; i++) sum += srs[o[i]];
        next[id] = mov[id] + sum / o.length;
        mean += next[id];
      });
      mean /= rated.length;
      rated.forEach(function (id) { next[id] -= mean; delta = Math.max(delta, Math.abs(next[id] - srs[id])); });
      srs = next;
      if (delta < CONFIG.tolerance) break;
    }
    ids.forEach(function (id) {
      var r = rec[id], ok = srs[id] != null, ex = expectedFromTotals(r.pf, r.pa, r.gp);
      out.teams[id] = {
        gp: r.gp, pf: r.pf, pa: r.pa,
        mov: r.gp ? (r.pf - r.pa) / r.gp : null,
        srs: ok ? srs[id] : null,
        sos: ok ? srs[id] - mov[id] : null,
        expW: ex ? ex.w : null, expL: ex ? ex.l : null, expPct: ex ? ex.pct : null
      };
    });
    out.games = games.length;
    out.complete = regular.length > 0 && regular.every(isFinal);
    out.provisional = !out.complete;
    cache[Y] = { fp: fp, out: out };
    return out;
  }

  function invalidate() { cache = {}; }

  return { CONFIG: CONFIG, compute: compute, expected: expected, invalidate: invalidate };
});
