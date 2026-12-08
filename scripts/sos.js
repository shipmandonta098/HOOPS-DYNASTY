/* ==========================================================================
   HOOPS DYNASTY — Strength of Schedule (analytics only; no DOM, no side effects)
   Read from the schedule database (save.schedule.seasons[year].games), the
   same final results the standings use. Nothing here touches games,
   ratings or spreads.

   Method
   - Regular season only (preseason, play-in and playoff games never count).
   - An opponent's winning percentage EXCLUDES its games against the team
     being evaluated: (W − W vs. team) / (G − G vs. team), from final games
     (current records in an active season, final records in a past one).
   - Every matchup counts: an opponent met four times adds its percentage
     four times. Played = final games, Remaining = games not yet final
     (scheduled or in progress; canceled games are out), Overall = both.
   - An opponent with no eligible games (none played, or only against this
     team) has no percentage: it's left out of the average and the metric is
     marked incomplete. Nobody is treated as a .500 team by default.
   - Rank 1 = hardest (highest value) among the teams that have a value; values
     equal at the displayed precision (three decimals) share a rank (1, 2, 2, 4).
     Tiers split the ranked teams into fifths by rank (Very Difficult,
     Difficult, Average, Easy, Very Easy): with 30 teams, ranks 1–6, 7–12, …;
     ties share a rank and so a tier. If every team is tied, all are Average.
   - Provisional: before 10% of the season's regular-season games are final,
     values are shown as provisional (records are too young to mean much).

   HDSOS.compute(save, seasonYear) -> {
     seasonYear, provisional, completedShare, teams: { teamId: {
       played | remaining | overall: { value|null, matchups, counted, omitted, incomplete, rank|null, of, tier|null },
       breakdown: { completed: { above, even, below, none }, remaining: { … } } } } }
   HDSOS.TIERS  [{ key, label }] hardest first
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDSOS = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TIERS = [
    { key: 'very-difficult', label: 'Very Difficult' }, { key: 'difficult', label: 'Difficult' }, { key: 'average', label: 'Average' },
    { key: 'easy', label: 'Easy' }, { key: 'very-easy', label: 'Very Easy' }
  ];
  var PROVISIONAL_SHARE = 0.10;
  var KINDS = ['played', 'remaining', 'overall'];

  function isRegular(g) { return g.phase === 'regular'; }
  function isFinal(g) { return g.status === 'final' && typeof g.homeScore === 'number' && typeof g.awayScore === 'number'; }
  function counts(g) { return g.status !== 'canceled' && g.status !== 'postponed'; }

  /** Win–loss records from final regular-season games, overall and head-to-head. */
  function records(games) {
    var rec = {}, h2h = {};
    function r(t) { return rec[t] || (rec[t] = { w: 0, g: 0 }); }
    function h(t, o) { var a = h2h[t] || (h2h[t] = {}); return a[o] || (a[o] = { w: 0, g: 0 }); }
    games.forEach(function (g) {
      if (!isRegular(g) || !isFinal(g) || g.homeScore === g.awayScore) return;
      var homeWin = g.homeScore > g.awayScore;
      [[g.homeId, g.awayId, homeWin], [g.awayId, g.homeId, !homeWin]].forEach(function (x) {
        var a = r(x[0]); a.g++; if (x[2]) a.w++;
        var b = h(x[0], x[1]); b.g++; if (x[2]) b.w++;
      });
    });
    return { rec: rec, h2h: h2h };
  }

  /** Opponent's winning percentage without its games against `team` (null: no eligible games). */
  function oppPct(R, opp, team) {
    var a = R.rec[opp] || { w: 0, g: 0 }, b = (R.h2h[opp] && R.h2h[opp][team]) || { w: 0, g: 0 };
    var g = a.g - b.g;
    return g > 0 ? (a.w - b.w) / g : null;
  }

  function average(pcts) {
    var counted = pcts.filter(function (p) { return p != null; });
    var sum = counted.reduce(function (s, p) { return s + p; }, 0);
    return { value: counted.length ? sum / counted.length : null, matchups: pcts.length, counted: counted.length,
      omitted: pcts.length - counted.length, incomplete: pcts.length - counted.length > 0 };
  }
  function bucketOf(p) { return p == null ? 'none' : p > 0.5 ? 'above' : p < 0.5 ? 'below' : 'even'; }

  /** Ranks (1 = hardest) with shared ranks for ties, and tiers by rank fifths. */
  function rank(teams, kind) {
    var ids = Object.keys(teams).filter(function (t) { return teams[t][kind].value != null; });
    // ties are judged at the displayed precision, so two teams shown as .547 share a rank
    function key3(t) { return Math.round(teams[t][kind].value * 1000); }
    ids.sort(function (a, b) { return key3(b) - key3(a) || teams[b][kind].value - teams[a][kind].value || a.localeCompare(b); });
    var n = ids.length;
    ids.forEach(function (t, i) {
      var m = teams[t][kind];
      var prev = i > 0 ? teams[ids[i - 1]][kind] : null;
      m.rank = prev && key3(ids[i - 1]) === key3(t) ? prev.rank : i + 1;
      m.of = n;
    });
    // tier from the displayed rank (ties share a rank, so they share a tier); a league where
    // every team is tied has no harder or easier schedules: all Average
    var allTied = n > 1 && key3(ids[0]) === key3(ids[n - 1]);
    ids.forEach(function (t) {
      var m = teams[t][kind];
      m.tier = allTied ? 'average' : TIERS[Math.min(4, Math.floor((m.rank - 1) * 5 / n))].key;
    });
    Object.keys(teams).forEach(function (t) { if (teams[t][kind].value == null) { teams[t][kind].rank = null; teams[t][kind].of = n; teams[t][kind].tier = null; } });
  }

  /**
   * Strength of schedule for every team of a season.
   * @param save        dynasty save (save.schedule.seasons[year])
   * @param seasonYear  start year; defaults to the current season
   */
  function compute(save, seasonYear) {
    var Y = seasonYear == null ? save.calendar.seasonYear : seasonYear;
    var season = save.schedule && save.schedule.seasons ? save.schedule.seasons[Y] : null;
    var games = season && Array.isArray(season.games) ? season.games : [];
    var reg = games.filter(function (g) { return isRegular(g) && counts(g); });
    var R = records(games);
    var teamIds = season && season.teams ? Object.keys(season.teams) : [];
    reg.forEach(function (g) { [g.homeId, g.awayId].forEach(function (t) { if (teamIds.indexOf(t) === -1) teamIds.push(t); }); });
    var done = reg.filter(isFinal).length;
    var out = { seasonYear: Y, provisional: !reg.length || done < PROVISIONAL_SHARE * reg.length, completedShare: reg.length ? done / reg.length : 0, teams: {} };
    teamIds.forEach(function (t) {
      var mine = reg.filter(function (g) { return g.homeId === t || g.awayId === t; });
      var p = { played: [], remaining: [] };
      var br = { completed: { above: 0, even: 0, below: 0, none: 0 }, remaining: { above: 0, even: 0, below: 0, none: 0 } };
      mine.forEach(function (g) {
        var opp = g.homeId === t ? g.awayId : g.homeId, pct = oppPct(R, opp, t), fin = isFinal(g);
        p[fin ? 'played' : 'remaining'].push(pct);
        br[fin ? 'completed' : 'remaining'][bucketOf(pct)]++;
      });
      out.teams[t] = { played: average(p.played), remaining: average(p.remaining), overall: average(p.played.concat(p.remaining)), breakdown: br };
    });
    KINDS.forEach(function (k) { rank(out.teams, k); });
    return out;
  }

  function tierLabel(key) { var t = TIERS.filter(function (x) { return x.key === key; })[0]; return t ? t.label : null; }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  /** ".547" (three decimals, no leading zero), or "—" */
  function fmt(v) { return v == null || !isFinite(v) ? '—' : v.toFixed(3).replace(/^0/, ''); }

  return { compute: compute, oppPct: oppPct, records: records, TIERS: TIERS, KINDS: KINDS, tierLabel: tierLabel, ordinal: ordinal, fmt: fmt,
    PROVISIONAL_SHARE: PROVISIONAL_SHARE };
});
