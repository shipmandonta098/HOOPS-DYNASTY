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
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(
    node ? require('./random.js') : root.HDRandom,
    node ? require('./season.js') : root.HDSeason,
    function () { return node ? require('./coaches.js') : root.HDCoaches; }
  );
  if (node) module.exports = api;
  else root.HDSchedule = api;
})(typeof self !== 'undefined' ? self : this, function (R, Season, Coaches) {
  'use strict';

  var VERSION = 1;
  var CONFIG = {
    preseasonGames: 4,
    preseasonStart: { month: 10, day: 4 },
    regularStart: { month: 10, day: 21 },
    regularEnd: { month: 4, day: 12 },        // next calendar year
    playInStart: { month: 4, day: 14 },
    playoffStart: { month: 4, day: 18 },
    // relationship weights for opponent distribution (NBA-inspired: 4 / 3.6 / 2 at 82 games)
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
    playoffStarterWeight: 0.5 // playoff rotations shorten: starters count more
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }

  /* --- validation of a configuration --------------------------------------------- */

  /** Errors for scheduling `teams` (save or setup teams) with `rules`. */
  function validateConfig(teams, rules) {
    var errors = [];
    var n = (teams || []).length, g = Number(rules && rules.seasonGames);
    if (n < 2) errors.push('A league needs at least 2 teams to play a schedule.');
    if (!Number.isInteger(g) || g < 1) errors.push('Invalid number of regular-season games.');
    if (!errors.length && (n * g) % 2 !== 0) {
      errors.push(n + ' teams can’t each play ' + g + ' games: every game needs two teams, so the total (' + n + ' × ' + g + ') must be even. Add or remove a team, or choose another season length.');
    }
    var days = Season.daysBetween(Season.isoDate(2025, CONFIG.regularStart.month, CONFIG.regularStart.day), Season.isoDate(2026, CONFIG.regularEnd.month, CONFIG.regularEnd.day)) + 1;
    if (g > days) errors.push('A ' + g + '-game season doesn’t fit between opening night and the playoffs.');
    return errors;
  }

  /* --- opponent counts ---------------------------------------------------------- */

  function relation(a, b) { return a.division && a.division === b.division ? 'division' : a.conference === b.conference ? 'conference' : 'other'; }

  // Symmetric games-per-pair matrix so every team plays exactly G games
  function pairCounts(teams, G, r) {
    var n = teams.length, W = CONFIG.weights;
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

  // Home / away: even splits per pair, odd games oriented to balance each team
  function orient(teams, c, G, r) {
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
      while (queue.length && found < 0) {
        var u = queue.shift();
        for (var ei = 0; ei < odd.length; ei++) {
          var e2 = odd[ei];
          if (e2.home !== u) continue;
          var v = e2[0] === u ? e2[1] : e2[0];
          if (seen[v]) continue;
          seen[v] = true; prev[v] = ei;
          if (home[v] < Math.floor(target)) { found = v; break; }
          queue.push(v);
        }
      }
      if (found < 0) break;
      var w = found;
      while (w !== over) { var edge = odd[prev[w]]; var from = edge.home; edge.home = w; w = from; }
      home[over]--; home[found]++;
    }
    odd.forEach(function (e) { games.push(e.home === e[0] ? [e[0], e[1]] : [e[1], e[0]]); });
    return games;   // [homeIndex, awayIndex]
  }

  /* --- dates & times ---------------------------------------------------------------- */

  function timeFor(r, date, homeTeam) {
    var wd = Season.weekday(date);
    var west = homeTeam.conference === 'west';
    if (wd === 0 || wd === 6) return r.pick(west ? ['15:30', '18:00', '21:00', '21:30'] : ['13:00', '15:30', '18:00', '19:30']);
    return r.pick(west ? ['21:00', '22:00', '22:30'] : ['19:00', '19:30', '20:00']);
  }

  /**
   * Places directed games (home, away indices) on dates between `start` and
   * `end`, one game per team per day, rest days, few back-to-backs.
   */
  function placeGames(list, n, start, end, r) {
    var days = Season.daysBetween(start, end) + 1;
    var pending = {};          // "i|j" (i<j) -> [ [home, away], ... ]
    var remaining = [];
    for (var i = 0; i < n; i++) remaining.push(0);
    list.forEach(function (g) {
      var k = Math.min(g[0], g[1]) + '|' + Math.max(g[0], g[1]);
      (pending[k] = pending[k] || []).push(g);
      remaining[g[0]]++; remaining[g[1]]++;
    });
    Object.keys(pending).forEach(function (k) { r.shuffle ? r.shuffle(pending[k]) : null; });
    var lastDay = [], lastHome = [], run = [], runCap = [];
    for (i = 0; i < n; i++) { lastDay.push(-9); lastHome.push(null); run.push(0); runCap.push(r.int(2, 6)); }
    // Home stands / road trips of a few games: keep going until the trip's length, then switch
    function wantsHome(t) { return lastHome[t] === null ? null : run[t] < runCap[t] ? lastHome[t] : !lastHome[t]; }
    var placed = [], total = list.length;
    for (var d = 0; d < days && placed.length < total; d++) {
      var date = Season.addDays(start, d);
      var left = days - d;
      var wd = Season.weekday(date);
      var base = (total - placed.length) / left;
      var mult = d === 0 ? 0.35 : (wd === 5 || wd === 6) ? 1.2 : wd === 0 ? 0.9 : wd === 4 ? 0.85 : 1;
      var target = Math.min(Math.floor(n / 2), Math.max(1, Math.round(base * mult + (r.next() - 0.5))));
      var used = {};
      var order = [];
      for (i = 0; i < n; i++) if (remaining[i] > 0) order.push(i);
      order.sort(function (a, b) { return remaining[b] / left - remaining[a] / left || r.next() - 0.5; });
      var count = 0;
      for (var oi = 0; oi < order.length && count < target; oi++) {
        var a = order[oi];
        if (used[a]) continue;
        var urgA = remaining[a] / left;
        if (lastDay[a] === d - 1 && urgA < 0.62 && r.chance(0.85)) continue;      // rest unless behind
        var best = null, bestScore = -Infinity;
        for (var b = 0; b < n; b++) {
          if (b === a || used[b] || remaining[b] <= 0) continue;
          var key = Math.min(a, b) + '|' + Math.max(a, b);
          var pool = pending[key];
          if (!pool || !pool.length) continue;
          var urgB = remaining[b] / left;
          if (lastDay[b] === d - 1 && urgB < 0.62) continue;
          // prefer a game that continues each team's home stand / road trip
          var wa = wantsHome(a), wb = wantsHome(b);
          var g = pool[0];
          for (var pi = 0; pi < pool.length; pi++) { if (wa !== null && (pool[pi][0] === a) === wa) { g = pool[pi]; break; } }
          var fit = (wa === null || (g[0] === a) === wa ? 0.2 : -0.25) + (wb === null || (g[0] === b) === wb ? 0.2 : -0.25);
          var sc = urgB + fit + r.next() * 0.2;
          if (sc > bestScore) { bestScore = sc; best = { b: b, g: g, key: key }; }
        }
        if (!best) continue;
        var poolB = pending[best.key];
        poolB.splice(poolB.indexOf(best.g), 1);
        used[a] = used[best.b] = true;
        [best.g[0], best.g[1]].forEach(function (t) {
          remaining[t]--; lastDay[t] = d;
          var isHome = t === best.g[0];
          if (lastHome[t] === isHome) run[t]++; else { run[t] = 1; runCap[t] = r.int(2, 6); }
          lastHome[t] = isHome;
        });
        placed.push({ date: date, home: best.g[0], away: best.g[1] });
        count++;
      }
    }
    // Repair: any game left over goes on a day both teams are free,
    // preferring days that don't make a back-to-back for either team
    if (placed.length < total) {
      var busy = {};
      placed.forEach(function (x) { (busy[x.date] = busy[x.date] || {})[x.home] = true; busy[x.date][x.away] = true; });
      Object.keys(pending).forEach(function (k) {
        pending[k].slice().forEach(function (g) {
          var bestDay = null, bestCost = Infinity;
          for (var dd = 1; dd < days; dd++) {
            var dt = Season.addDays(start, dd);
            var bz = busy[dt] || {};
            if (bz[g[0]] || bz[g[1]]) continue;
            var prevD = busy[Season.addDays(dt, -1)] || {}, nextD = busy[Season.addDays(dt, 1)] || {};
            var cost = (prevD[g[0]] ? 1 : 0) + (prevD[g[1]] ? 1 : 0) + (nextD[g[0]] ? 1 : 0) + (nextD[g[1]] ? 1 : 0) + r.next() * 0.1;
            if (cost < bestCost) { bestCost = cost; bestDay = dt; }
          }
          if (!bestDay) return;
          (busy[bestDay] = busy[bestDay] || {})[g[0]] = true; busy[bestDay][g[1]] = true;
          placed.push({ date: bestDay, home: g[0], away: g[1] });
          pending[k].splice(pending[k].indexOf(g), 1);
        });
      });
    }
    if (placed.length < total) {
      var err = new Error('The schedule couldn’t fit every game between ' + start + ' and ' + end + '.');
      err.unplaced = total - placed.length;
      throw err;
    }
    return placed;
  }

  /* --- season generation ------------------------------------------------------------ */

  function teamSnapshot(t) {
    return { fullName: t.fullName, city: t.city, name: t.name, abbreviation: t.abbreviation, logo: t.logo,
      colors: { primary: t.colors.primary, secondary: t.colors.secondary, tertiary: t.colors.tertiary },
      conference: t.conference, division: t.division || null };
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
   * Generates the preseason and regular season for a season, once.
   * Throws with a clear message if the league rules can't be scheduled.
   */
  function generateSeason(save, seasonYear) {
    var st = store(save);
    var Y = seasonYear == null ? save.calendar.seasonYear : seasonYear;
    if (st.seasons[Y]) return st.seasons[Y];
    var rules = save.league.rules;
    var errors = validateConfig(save.teams, rules);
    if (errors.length) { var e = new Error(errors[0]); e.errors = errors; throw e; }
    var r = R.rng('schedule:' + save.id + ':' + Y);
    var teams = save.teams.slice();
    var n = teams.length, G = rules.seasonGames;
    var counts = pairCounts(teams, G, r);
    var directed = orient(teams, counts, G, r);
    var regular = placeGames(directed, n,
      Season.isoDate(Y, CONFIG.regularStart.month, CONFIG.regularStart.day),
      Season.isoDate(Y + 1, CONFIG.regularEnd.month, CONFIG.regularEnd.day), r);

    // Preseason: rounds of random pairings, a few days apart
    var pre = [];
    for (var round = 0; round < CONFIG.preseasonGames; round++) {
      var order = teams.map(function (t, i) { return i; });
      for (var i = order.length - 1; i > 0; i--) { var j = r.int(0, i); var tmp = order[i]; order[i] = order[j]; order[j] = tmp; }
      for (var k = 0; k + 1 < order.length; k += 2) {
        var day = Season.isoDate(Y, CONFIG.preseasonStart.month, CONFIG.preseasonStart.day + round * 4 + (k % 4 === 0 ? 0 : 1));
        pre.push(r.chance(0.5) ? { date: day, home: order[k], away: order[k + 1] } : { date: day, home: order[k + 1], away: order[k] });
      }
    }

    var games = [];
    function add(list, phase, prefix) {
      list.sort(function (a, b) { return Season.compareDates(a.date, b.date); });
      list.forEach(function (x, idx) {
        var home = teams[x.home], away = teams[x.away];
        games.push({
          id: 'g' + Y + '-' + prefix + String(idx + 1).padStart(4, '0'), seasonYear: Y, dynastyId: save.id,
          date: x.date, time: timeFor(r, x.date, home), awayId: away.id, homeId: home.id,
          phase: phase, round: null, seriesId: null, gameNumber: null, arenaId: home.id, neutral: false,
          status: 'scheduled', awayScore: null, homeScore: null, periods: null, ot: 0,
          spread: null, boxScoreRef: null, eventRef: null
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
      config: { seasonGames: G, playoffFormat: rules.playoffFormat, seriesLength: rules.seriesLength, teams: n },
      teams: snap, games: games, series: [], postseason: null
    };
    return st.seasons[Y];
  }

  function ensure(save) { if (!season(save)) generateSeason(save); return save; }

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
    return games(save, y).filter(function (g) { return g.date === date; })
      .sort(function (a, b) { return a.time.localeCompare(b.time) || a.id.localeCompare(b.id); });
  }
  // A season runs July 1 – June 30
  function seasonOfDate(iso) { var p = Season.parseDate(iso); return p.month >= 7 ? p.year : p.year - 1; }
  function seasons(save) { return Object.keys((save.schedule && save.schedule.seasons) || {}).map(Number).sort(function (a, b) { return b - a; }); }
  function isFinal(g) { return g.status === 'final'; }
  function counts(g) { return g.status !== 'canceled' && g.status !== 'postponed'; }

  // Identity of a team as of that season (falls back to the current team)
  function identity(save, seasonYear, teamId) {
    var s = season(save, seasonYear);
    return (s && s.teams[teamId]) || (function () { var t = teamById(save, teamId); return t ? teamSnapshot(t) : { fullName: teamId, abbreviation: '???', logo: '', colors: { primary: '#555555', secondary: '#dddddd', tertiary: '#999999' } }; })();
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
    return { value: roster + coachAdj + form, parts: { roster: Math.round(roster * 10) / 10, coach: Math.round(coachAdj * 100) / 100, form: Math.round(form * 100) / 100 } };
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

  function seeding(save, seasonYear, conf) {
    var s = season(save, seasonYear);
    var ids = Object.keys(s.teams).filter(function (id) { return s.teams[id].conference === conf && teamById(save, id); });
    var tb = R.rng('seeding:' + save.id + ':' + seasonYear);
    var rows = ids.map(function (id) { var r = record(save, seasonYear, id, 'regular'); return { id: id, pct: r.w + r.l ? r.w / (r.w + r.l) : 0, diff: r.pf - r.pa, coin: tb.next() }; });
    rows.sort(function (a, b) { return b.pct - a.pct || b.diff - a.diff || a.coin - b.coin; });
    return rows.map(function (x) { return x.id; });
  }

  function seriesGames(series) { return series.games; }

  // Home pattern by games in the series (higher seed = "top")
  function homePattern(len) {
    return { 1: [1], 3: [1, 1, 0], 5: [1, 1, 0, 0, 1], 7: [1, 1, 0, 0, 1, 0, 1] }[len] || Array.apply(null, Array(len)).map(function (_, i) { return i % 2 === 0 ? 1 : 0; });
  }

  function createSeries(save, s, o) {
    var len = o.length, needed = Math.floor(len / 2) + 1;
    var id = 's' + s.seasonYear + '-' + o.key;
    if (s.series.some(function (x) { return x.id === id; })) return null;
    var series = { id: id, round: o.round, conference: o.conference || null, name: o.name, topId: o.topId, bottomId: o.bottomId,
      topSeed: o.topSeed || null, bottomSeed: o.bottomSeed || null, length: len, needed: needed, wins: {}, winnerId: null, games: [] };
    series.wins[o.topId] = 0; series.wins[o.bottomId] = 0;
    var pattern = homePattern(len);
    var phase = o.round === 'finals' ? 'finals' : o.round === 'play-in' ? 'play-in' : 'playoffs';
    var r = R.rng('series:' + save.id + ':' + id);
    for (var i = 0; i < len; i++) {
      var date = Season.addDays(o.start, i * 2);
      var homeTop = pattern[i] === 1;
      var home = homeTop ? o.topId : o.bottomId;
      var g = { id: 'g' + s.seasonYear + '-' + o.key + '-G' + (i + 1), seasonYear: s.seasonYear, dynastyId: save.id, date: date,
        time: timeFor(r, date, teamById(save, home) || { conference: 'east' }), awayId: homeTop ? o.bottomId : o.topId, homeId: home,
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
   * the play-in (if enabled) or the first round. Later rounds are created
   * as series finish (advanceSeries). -> { generated, reason? }
   */
  function generatePostseason(save, seasonYear) {
    var Y = seasonYear == null ? save.calendar.seasonYear : seasonYear;
    var s = season(save, Y);
    if (!s) return { generated: false, reason: 'no-season' };
    if (s.postseason) return { generated: false, reason: 'already-generated' };
    if (!regularSeasonDone(save, Y)) return { generated: false, reason: 'regular-season-in-progress' };
    var fmt = s.config.playoffFormat, perConf = fmt === 'eight' ? 4 : 8;
    var confs = {};
    Object.keys(s.teams).forEach(function (id) { confs[s.teams[id].conference] = true; });
    s.postseason = { generated: true, format: fmt, seeds: {}, champion: null };
    Object.keys(confs).sort().forEach(function (conf) {
      var order = seeding(save, Y, conf);
      s.postseason.seeds[conf] = order.slice(0, fmt === 'play-in' ? 10 : perConf);
      if (fmt === 'play-in') {
        var start = Season.isoDate(Y + 1, CONFIG.playInStart.month, CONFIG.playInStart.day);
        createSeries(save, s, { key: conf + '-PI78', round: 'play-in', conference: conf, name: '7 vs 8', topId: order[6], bottomId: order[7], topSeed: 7, bottomSeed: 8, length: 1, start: start });
        createSeries(save, s, { key: conf + '-PI910', round: 'play-in', conference: conf, name: '9 vs 10', topId: order[8], bottomId: order[9], topSeed: 9, bottomSeed: 10, length: 1, start: start });
      } else firstRound(save, s, conf, order.slice(0, perConf));
    });
    s.games.sort(function (a, b) { return Season.compareDates(a.date, b.date) || a.time.localeCompare(b.time); });
    return { generated: true };
  }

  function firstRound(save, s, conf, seeds) {
    var start = Season.isoDate(s.seasonYear + 1, CONFIG.playoffStart.month, CONFIG.playoffStart.day);
    var n = seeds.length;
    for (var i = 0; i < n / 2; i++) {
      createSeries(save, s, { key: conf + '-R1-' + (i + 1), round: 1, conference: conf, name: (i + 1) + ' vs ' + (n - i),
        topId: seeds[i], bottomId: seeds[n - 1 - i], topSeed: i + 1, bottomSeed: n - i, length: s.config.seriesLength, start: start });
    }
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
    if (sr.winnerId) nextRound(save, s, sr);
  }

  function nextRound(save, s, done) {
    var fmt = s.config.playoffFormat;
    var conf = done.conference;
    function find(key) { return seriesById(s, 's' + s.seasonYear + '-' + key); }
    function loser(sr) { return sr.winnerId === sr.topId ? sr.bottomId : sr.topId; }
    if (done.round === 'play-in') {
      var a = find(conf + '-PI78'), b = find(conf + '-PI910');
      if (a && b && a.winnerId && b.winnerId && !find(conf + '-PI8')) {
        createSeries(save, s, { key: conf + '-PI8', round: 'play-in', conference: conf, name: 'For the 8 seed', topId: loser(a), bottomId: b.winnerId,
          topSeed: 8, bottomSeed: 9, length: 1, start: Season.isoDate(s.seasonYear + 1, CONFIG.playInStart.month, CONFIG.playInStart.day + 2) });
      }
      var c = find(conf + '-PI8');
      if (c && c.winnerId) {
        var seeds = s.postseason.seeds[conf].slice(0, 6).concat([a.winnerId, c.winnerId]);
        s.postseason.seeds[conf] = seeds;
        firstRound(save, s, conf, seeds);
      }
    } else if (done.round !== 'finals') {
      var round = done.round;
      var list = s.series.filter(function (x) { return x.round === round && x.conference === conf; });
      if (round === 3 || (round === 2 && fmt === 'eight')) {
        // Conference champion decided: Finals once both conferences are done
        var champs = s.series.filter(function (x) { return x.round === round && x.winnerId; });
        var confsDone = {};
        champs.forEach(function (x) { confsDone[x.conference] = x.winnerId; });
        var cids = Object.keys(s.postseason.seeds);
        if (cids.every(function (k) { return confsDone[k]; }) && !find('FINALS')) {
          var A = confsDone[cids[0]], B = confsDone[cids[1]];
          var ra = record(save, s.seasonYear, A, 'regular'), rb = record(save, s.seasonYear, B, 'regular');
          var aTop = ra.w - ra.l > rb.w - rb.l || (ra.w - ra.l === rb.w - rb.l && (ra.pf - ra.pa) >= (rb.pf - rb.pa));
          var last = latestDate(s);
          createSeries(save, s, { key: 'FINALS', round: 'finals', name: 'Finals', topId: aTop ? A : B, bottomId: aTop ? B : A,
            length: s.config.seriesLength, start: Season.addDays(last, 3) });
        }
      } else if (list.every(function (x) { return x.winnerId; })) {
        // Bracket: winners of (1v8, 4v5) and (2v7, 3v6)…, by bracket position
        var ordered = list.slice().sort(function (x, y) { return Number(x.id.split('-').pop()) - Number(y.id.split('-').pop()); });
        var pairs = [];
        var m = ordered.length;
        for (var i = 0; i < m / 2; i++) pairs.push([ordered[i], ordered[m - 1 - i]]);
        var start = Season.addDays(latestDate(s), 2);
        pairs.forEach(function (p, idx) {
          var w1 = p[0].winnerId, w2 = p[1].winnerId;
          var seed = function (id) { return s.postseason.seeds[conf].indexOf(id); };
          var top = seed(w1) <= seed(w2) ? w1 : w2, bot = top === w1 ? w2 : w1;
          createSeries(save, s, { key: conf + '-R' + (round + 1) + '-' + (idx + 1), round: round + 1, conference: conf,
            name: ROUND_NAMES[round + 1], topId: top, bottomId: bot, topSeed: seed(top) + 1, bottomSeed: seed(bot) + 1,
            length: s.config.seriesLength, start: start });
        });
      }
    } else {
      s.postseason.champion = done.winnerId;
    }
    s.games.sort(function (a, b) { return Season.compareDates(a.date, b.date) || a.time.localeCompare(b.time); });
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
    var conf = sr && sr.conference ? (sr.conference === 'east' ? 'Eastern' : 'Western') + ' Conference ' : '';
    var rn = g.round === 1 ? 'First Round' : g.round === 2 ? 'Semifinals' : g.round === 3 ? 'Finals' : 'Playoffs';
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
    validateConfig: validateConfig, generateSeason: generateSeason, ensure: ensure,
    season: season, seasons: seasons, games: games, get: get, teamGames: teamGames, gamesOn: gamesOn, seasonOfDate: seasonOfDate,
    identity: identity, record: record, isFinal: isFinal, statusLabel: statusLabel,
    strength: strength, projection: projection, spreadFor: spreadFor, formatSpread: formatSpread, favoriteLine: favoriteLine, lockSpread: lockSpread,
    recordResult: recordResult, generatePostseason: generatePostseason, seriesSummary: seriesSummary, roundName: roundName,
    seriesById: function (save, y, id) { var s = season(save, y); return s ? seriesById(s, id) : null; },
    isValid: isValid
  };
});
