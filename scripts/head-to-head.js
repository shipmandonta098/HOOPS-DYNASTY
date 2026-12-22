/* ==========================================================================
   HOOPS DYNASTY — head-to-head franchise records (scripts/head-to-head.js, HDHeadToHead)
   Read-only model: no DOM, no save writes, no random numbers. The only source is the
   schedule's completed games (status 'final' with both scores) in every season the save
   holds (HDSchedule.seasons / games). Seasons and their final scores are never pruned
   (box scores are, but a record doesn't need them), so the history covers every game
   since the dynasty began. Scheduled, postponed, if-necessary and canceled games never
   count; a game id is unique, so each completed game counts exactly once, and a resumed
   Watch Live game is still one schedule game. Franchises are keyed by their permanent id
   (fr-…), so relocations, renames, new logos / colors and realignment keep their history
   and an expansion franchise (a new id) starts its own. Names, abbreviations and logos of
   a past season come from that season's schedule identity (season.teams).

   Nothing is stored in the save: per-season indexes are cached in memory (per save
   object) and rebuilt when the season's game count or completed-game count changes, i.e.
   when a game becomes final. A season that's over is never rescanned.

   COMPS             regular | playoffs (playoff + Finals games, one game = one result) |
                     combined (regular + playoffs; play-in and preseason are not part of it) |
                     playin | preseason. Each is available on its own.
   seasons(save)     the seasons on record, newest first; coverage(save) → { first, last }
   available(save)   { playin, preseason }: whether any completed game of that kind exists
   teams(save, Y)    the franchises of season Y (that season's identity) or, with 'all', every
                     franchise that took part in any season (current identity; a franchise no
                     longer in the league keeps its last one), each { id, abbr, name, city,
                     logo, colors, conference, division, current }
   order(list, how)  alpha (abbreviation) | conf (conference, then abbreviation) | div
                     (conference, division, abbreviation); the matrix rows and columns share it
   matrix(save, f)   f = { season: 'all' | Y, comp, order } → { teams, cell(a, b) } where cell is
                     the row franchise's record against the column franchise { w, l, g, pct }
                     (pct null with no meetings, null for a franchise against itself). Both
                     cells of a pair read one tally, so a 3–1 row is always a 1–3 column.
   record(save, a, b, f)    one pair's { w, l, g, pct, pf, pa } from a's side
   results(save, a, b, f)   a's results against b, oldest first
   detail(save, a, b, f)    everything about a vs b in the period and competition chosen:
                     record, points per game for / against, average margin, home / away /
                     neutral, current streak, longest win and loss streaks, largest win and
                     loss, first and most recent meeting, overtime and close-game (≤ 5 points)
                     records, the other competitions' records for the same period, this
                     season's regular-season series, a season-by-season breakdown, the playoff
                     history (playoffSeries) and the meetings, oldest first
   playoffSeries(save, a, b, f)   every playoff series between the two (play-in excluded) in
                     the period: round names from the season's playoff format (HDPlayoffs.seasonRoundNames), length, wins, winner;
                     completed ones count in the series totals, an ongoing one is listed apart;
                     totals by round, playoff game record, winner-take-all games (both teams
                     one win from the series) and elimination games (a loses and the series is
                     over) from a's side
   opponents(save, teamId, f)     one row per franchise the team has met in the period:
                     record, PTS / OPP PTS per game, margin, home / away, last 10, current streak,
                     last meeting (for Team History)
   teamOverview(save, teamId, f)  those rows plus opponents faced, the summed record, the best and
                     worst matchups (MIN_MEETINGS = 4 meetings or more in the period; win %, then
                     margin) and the longest current winning / losing streak against one opponent
   Formulas: GP = W + L; WIN% = W / GP; PTS = points for / GP; OPP PTS = points against / GP;
   DIFF = (points for − points against) / GP. Streaks and last 10 run over the meetings in
   date order within the filters.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    function g(n, f) { return node ? require('./' + f) : root[n]; }
    return { S: g('HDSchedule', 'schedule.js'), Sn: g('HDSeason', 'season.js'), PO: g('HDPlayoffs', 'playoffs.js') };
  });
  if (node) module.exports = api;
  else root.HDHeadToHead = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var GROUP = { regular: 'regular', playoffs: 'playoffs', finals: 'playoffs', 'play-in': 'playin', preseason: 'preseason' };
  var COMPS = [
    { id: 'regular', label: 'Regular Season', groups: ['regular'] },
    { id: 'playoffs', label: 'Playoffs', groups: ['playoffs'] },
    { id: 'combined', label: 'Combined', groups: ['regular', 'playoffs'] },
    { id: 'playin', label: 'Play-In', groups: ['playin'] },
    { id: 'preseason', label: 'Preseason', groups: ['preseason'] }
  ];
  var CLOSE = 5, MIN_MEETINGS = 4;
  function comp(id) { return COMPS.filter(function (c) { return c.id === id; })[0] || COMPS[0]; }
  function pk(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  function pct(w, g) { return g ? w / g : null; }
  function r1(x) { return x == null ? null : Math.round(x * 10) / 10; }
  function isFinal(g) { return g.status === 'final' && g.homeScore != null && g.awayScore != null; }

  /* --- per-season index (cached per save object) ------------------------------------------ */

  var CACHE = typeof WeakMap === 'function' ? new WeakMap() : null;
  function store(save) {
    if (!CACHE) return {};
    var c = CACHE.get(save);
    if (!c) { c = {}; CACHE.set(save, c); }
    return c;
  }
  function index(save, Y) {
    var s = deps().S.season(save, Y);
    if (!s) return null;
    var c = store(save), cur = c[Y], games = s.games || [];
    var over = Y < save.calendar.seasonYear;
    if (cur && cur.ref === games && cur.len === games.length && over) return cur;
    var fin = 0;
    for (var i = 0; i < games.length; i++) if (isFinal(games[i])) fin++;
    if (cur && cur.ref === games && cur.len === games.length && cur.fin === fin) return cur;
    var list = games.filter(isFinal).map(function (g) {
      return { id: g.id, Y: Y, d: g.date, ph: g.phase, grp: GROUP[g.phase] || null, h: g.homeId, a: g.awayId, hs: g.homeScore, as: g.awayScore,
        ot: g.ot || 0, nt: !!g.neutral, rd: g.round == null ? null : g.round, gn: g.gameNumber || null, sid: g.seriesId || null };
    }).filter(function (m) { return m.grp; });
    list.sort(function (x, y) { return x.d < y.d ? -1 : x.d > y.d ? 1 : (x.id < y.id ? -1 : x.id > y.id ? 1 : 0); });
    var pairs = {};   // grp → pairKey → [wins of lower id, wins of higher id, pts lower, pts higher]
    var byPair = {};  // pairKey → [meeting]
    list.forEach(function (m) {
      var k = pk(m.h, m.a), lo = m.h < m.a ? m.h : m.a;
      var P = pairs[m.grp] || (pairs[m.grp] = {}), t = P[k] || (P[k] = [0, 0, 0, 0]);
      var loPts = lo === m.h ? m.hs : m.as, hiPts = lo === m.h ? m.as : m.hs;
      if (loPts > hiPts) t[0]++; else t[1]++;
      t[2] += loPts; t[3] += hiPts;
      (byPair[k] || (byPair[k] = [])).push(m);
    });
    cur = c[Y] = { ref: games, len: games.length, fin: fin, list: list, pairs: pairs, byPair: byPair, teams: s.teams || {}, series: s.series || [] };
    return cur;
  }

  function seasons(save) { return deps().S.seasons(save); }
  function coverage(save) { var y = seasons(save); return y.length ? { first: y[y.length - 1], last: y[0] } : { first: null, last: null }; }
  function years(save, season) { return season === 'all' || season == null ? seasons(save) : [Number(season)].filter(function (y) { return !!deps().S.season(save, y); }); }

  function available(save) {
    var out = { playin: false, preseason: false };
    seasons(save).forEach(function (Y) {
      var ix = index(save, Y); if (!ix) return;
      if (ix.pairs.playin) out.playin = true;
      if (ix.pairs.preseason) out.preseason = true;
    });
    return out;
  }

  /* --- franchises ------------------------------------------------------------------------- */

  function ident(id, t, current) {
    t = t || {};
    return { id: id, abbr: t.abbreviation || id, name: t.fullName || ((t.city || '') + ' ' + (t.name || '')).trim() || id, city: t.city || '', logo: t.logo || null,
      colors: t.colors || null, conference: t.conference || null, division: t.division || null, current: !!current };
  }
  function teams(save, season) {
    var cur = {};
    (save.teams || []).forEach(function (t) { cur[t.id] = t; });
    if (season !== 'all' && season != null) {
      var s = deps().S.season(save, Number(season));
      return s ? Object.keys(s.teams || {}).map(function (id) { return ident(id, s.teams[id], !!cur[id]); }) : [];
    }
    var last = {};
    seasons(save).slice().reverse().forEach(function (Y) { var s = deps().S.season(save, Y); Object.keys((s && s.teams) || {}).forEach(function (id) { last[id] = s.teams[id]; }); });
    return Object.keys(last).map(function (id) { return ident(id, cur[id] || last[id], !!cur[id]); });
  }
  /** One franchise's identity in a season (falls back to its current / latest one). */
  function identity(save, id, Y) {
    var s = Y != null ? deps().S.season(save, Y) : null;
    if (s && s.teams && s.teams[id]) return ident(id, s.teams[id], true);
    return teams(save, 'all').filter(function (t) { return t.id === id; })[0] || ident(id, null, false);
  }
  function order(list, how) {
    function cmp(x, y, k) { var a = x[k] || '', b = y[k] || ''; return a < b ? -1 : a > b ? 1 : 0; }
    return list.slice().sort(function (x, y) {
      if (how === 'conf' || how === 'div') { var c = cmp(x, y, 'conference'); if (c) return c; }
      if (how === 'div') { var d = cmp(x, y, 'division'); if (d) return d; }
      return cmp(x, y, 'abbr') || cmp(x, y, 'id');
    });
  }

  /* --- records ---------------------------------------------------------------------------- */

  function tally(save, f) {
    var C = comp(f && f.comp), out = {};
    years(save, f && f.season).forEach(function (Y) {
      var ix = index(save, Y); if (!ix) return;
      C.groups.forEach(function (gp) {
        var P = ix.pairs[gp]; if (!P) return;
        Object.keys(P).forEach(function (k) { var t = out[k] || (out[k] = [0, 0, 0, 0]), s = P[k]; t[0] += s[0]; t[1] += s[1]; t[2] += s[2]; t[3] += s[3]; });
      });
    });
    return out;
  }
  function fromTally(t, a, b) {
    if (!t) return { w: 0, l: 0, g: 0, pct: null, pf: 0, pa: 0 };
    var lo = a < b, w = lo ? t[0] : t[1], l = lo ? t[1] : t[0];
    return { w: w, l: l, g: w + l, pct: pct(w, w + l), pf: lo ? t[2] : t[3], pa: lo ? t[3] : t[2] };
  }
  function record(save, a, b, f) { return fromTally(tally(save, f)[pk(a, b)], a, b); }

  function matrix(save, f) {
    f = f || {};
    var list = order(teams(save, f.season == null ? 'all' : f.season), f.order), T = tally(save, f);
    return {
      teams: list, comp: comp(f.comp).id, season: f.season == null ? 'all' : f.season,
      cell: function (a, b) { if (a === b) return null; var r = fromTally(T[pk(a, b)], a, b); return { w: r.w, l: r.l, g: r.g, pct: r.pct }; }
    };
  }

  /* --- one matchup ------------------------------------------------------------------------ */

  function meetings(save, a, b, f) {
    var C = comp(f && f.comp), out = [];
    years(save, f && f.season).slice().reverse().forEach(function (Y) {
      var ix = index(save, Y); if (!ix) return;
      (ix.byPair[pk(a, b)] || []).forEach(function (m) { if (C.groups.indexOf(m.grp) !== -1) out.push(m); });
    });
    return out;
  }
  function side(m, a) {
    var home = m.h === a, us = home ? m.hs : m.as, them = home ? m.as : m.hs;
    return { gameId: m.id, seasonYear: m.Y, date: m.d, phase: m.ph, comp: m.grp, home: !m.nt && home, away: !m.nt && !home, neutral: m.nt,
      opponentId: home ? m.a : m.h, us: us, them: them, win: us > them, margin: us - them, ot: m.ot, round: m.rd, gameNumber: m.gn, seriesId: m.sid };
  }
  /** a's results against b in the period and competition, oldest first (the shape detail().meetings uses). */
  function results(save, a, b, f) { return meetings(save, a, b, f).map(function (m) { return side(m, a); }); }
  function wl(list) { var w = 0; list.forEach(function (r) { if (r.win) w++; }); return { w: w, l: list.length - w, g: list.length, pct: pct(w, list.length) }; }
  function streaks(res) {
    var cur = null, bestW = 0, bestL = 0, run = 0, prev = null;
    res.forEach(function (r) { run = prev === r.win ? run + 1 : 1; prev = r.win; if (r.win) bestW = Math.max(bestW, run); else bestL = Math.max(bestL, run); });
    if (res.length) cur = { type: prev ? 'W' : 'L', n: run };
    return { current: cur, longestW: bestW, longestL: bestL };
  }
  function summarize(res) {
    var r = wl(res), pf = 0, pa = 0;
    res.forEach(function (x) { pf += x.us; pa += x.them; });
    var big = null, worst = null;
    res.forEach(function (x) {
      if (x.win && (!big || x.margin > big.margin)) big = x;
      if (!x.win && (!worst || x.margin < worst.margin)) worst = x;
    });
    var st = streaks(res);
    return Object.assign(r, {
      pf: pf, pa: pa, ppg: r.g ? r1(pf / r.g) : null, oppg: r.g ? r1(pa / r.g) : null, diff: r.g ? r1((pf - pa) / r.g) : null,
      home: wl(res.filter(function (x) { return x.home; })), away: wl(res.filter(function (x) { return x.away; })), neutral: wl(res.filter(function (x) { return x.neutral; })),
      ot: wl(res.filter(function (x) { return x.ot > 0; })), close: wl(res.filter(function (x) { return Math.abs(x.margin) <= CLOSE; })),
      last10: wl(res.slice(-10)), streak: st.current, longestW: st.longestW, longestL: st.longestL,
      largestWin: big, largestLoss: worst, first: res[0] || null, last: res[res.length - 1] || null
    });
  }

  function roundLabel(save, Y, rd) {
    if (rd === 'finals') return 'League Finals';
    if (rd === 'play-in') return 'Play-In Tournament';
    var PO = deps().PO, names = PO && PO.seasonRoundNames ? PO.seasonRoundNames(save, Y) : null;
    return names && names[Number(rd) - 1] && Number(rd) < names.length ? names[Number(rd) - 1] : 'Round ' + rd;
  }

  function playoffSeries(save, a, b, f) {
    var done = [], ongoing = [], g = { w: 0, l: 0 }, wta = { w: 0, l: 0 }, elim = { w: 0, l: 0 }, rounds = {};
    years(save, f && f.season).slice().reverse().forEach(function (Y) {
      var ix = index(save, Y); if (!ix) return;
      var byId = {};
      (ix.byPair[pk(a, b)] || []).forEach(function (m) { byId[m.id] = m; });
      ix.series.forEach(function (s) {
        if (s.round === 'play-in') return;
        if (!((s.topId === a && s.bottomId === b) || (s.topId === b && s.bottomId === a))) return;
        var played = (s.games || []).map(function (id) { return byId[id]; }).filter(Boolean);
        if (!played.length && !s.winnerId) return;
        var wa = 0, wb = 0, need = s.needed || Math.floor((s.length || 1) / 2) + 1;
        played.forEach(function (m) {
          var r = side(m, a);
          var decider = wa === need - 1 && wb === need - 1, facing = wb === need - 1;
          if (decider) { if (r.win) wta.w++; else wta.l++; }
          if (facing) { if (r.win) elim.w++; else elim.l++; }
          if (r.win) { wa++; g.w++; } else { wb++; g.l++; }
        });
        var label = roundLabel(save, Y, s.round);
        var row = { seriesId: s.id, seasonYear: Y, round: s.round, label: label, length: s.length, winnerId: s.winnerId || null, wins: [wa, wb],
          aWins: wa, bWins: wb, games: played.map(function (m) { return m.id; }), complete: !!s.winnerId };
        if (row.complete) {
          done.push(row);
          var rk = String(s.round), R = rounds[rk] || (rounds[rk] = { label: label, n: 0, w: 0, l: 0 });
          R.n++; if (s.winnerId === a) R.w++; else R.l++;
        } else ongoing.push(row);
      });
    });
    var won = done.filter(function (s) { return s.winnerId === a; }).length;
    return { series: done, ongoing: ongoing, played: done.length, won: won, lost: done.length - won, games: { w: g.w, l: g.l, g: g.w + g.l },
      rounds: rounds, winnerTakeAll: wta, elimination: elim };
  }

  function detail(save, a, b, f) {
    f = f || {};
    var C = comp(f.comp), season = f.season == null ? 'all' : f.season;
    var res = meetings(save, a, b, { season: season, comp: C.id }).map(function (m) { return side(m, a); });
    var sum = summarize(res);
    var splits = {};
    COMPS.forEach(function (c) { var x = meetings(save, a, b, { season: season, comp: c.id }).map(function (m) { return side(m, a); }); splits[c.id] = summarize(x); });
    var Ycur = save.calendar.seasonYear;
    var curSeries = summarize(meetings(save, a, b, { season: Ycur, comp: 'regular' }).map(function (m) { return side(m, a); }));
    var bySeason = {};
    res.forEach(function (r) { (bySeason[r.seasonYear] || (bySeason[r.seasonYear] = [])).push(r); });
    var po = playoffSeries(save, a, b, { season: season });
    var seasonRows = Object.keys(bySeason).map(Number).sort(function (x, y) { return y - x; }).map(function (Y) {
      var s = summarize(bySeason[Y]);
      var ser = po.series.concat(po.ongoing).filter(function (x) { return x.seasonYear === Y; });
      return { seasonYear: Y, g: s.g, w: s.w, l: s.l, pct: s.pct, ppg: s.ppg, oppg: s.oppg, diff: s.diff,
        playoffGames: bySeason[Y].filter(function (r) { return r.comp === 'playoffs'; }).length, series: ser };
    });
    res.forEach(function (r) { if (r.comp === 'playoffs' && r.round != null) r.roundLabel = roundLabel(save, r.seasonYear, r.round); });
    return { a: a, b: b, season: season, comp: C.id, summary: sum, splits: splits, currentSeries: curSeries, seasons: seasonRows,
      playoffs: po, meetings: res, coverage: coverage(save) };
  }

  /* --- one franchise against everyone ------------------------------------------------------ */

  function opponents(save, teamId, f) {
    f = f || {};
    var C = comp(f.comp), by = {};
    years(save, f.season).slice().reverse().forEach(function (Y) {
      var ix = index(save, Y); if (!ix) return;
      ix.list.forEach(function (m) {
        if (C.groups.indexOf(m.grp) === -1 || (m.h !== teamId && m.a !== teamId)) return;
        var r = side(m, teamId);
        (by[r.opponentId] || (by[r.opponentId] = [])).push(r);
      });
    });
    return Object.keys(by).map(function (op) {
      var s = summarize(by[op]);
      return { opponentId: op, g: s.g, w: s.w, l: s.l, pct: s.pct, ppg: s.ppg, oppg: s.oppg, diff: s.diff, home: s.home, away: s.away,
        last10: s.last10, streak: s.streak, last: s.last, longestW: s.longestW, longestL: s.longestL };
    });
  }

  /** A franchise's head-to-head overview in the period: opponents faced, the summed record, best and worst
   *  matchups (at least MIN_MEETINGS meetings; ties go to the bigger margin) and the longest current streaks. */
  function teamOverview(save, teamId, f) {
    var rows = opponents(save, teamId, f), w = 0, l = 0;
    rows.forEach(function (r) { w += r.w; l += r.l; });
    var q = rows.filter(function (r) { return r.g >= MIN_MEETINGS; });
    function better(x, y) { return x.pct - y.pct || x.diff - y.diff || x.g - y.g; }
    var best = q.slice().sort(function (x, y) { return better(y, x); })[0] || null, worst = q.slice().sort(better)[0] || null;
    if (best && worst && best.opponentId === worst.opponentId) worst = null;
    function hot(type) { return rows.filter(function (r) { return r.streak && r.streak.type === type; }).sort(function (x, y) { return y.streak.n - x.streak.n || y.g - x.g; })[0] || null; }
    return { rows: rows, opponents: rows.length, w: w, l: l, g: w + l, pct: pct(w, w + l), best: best, worst: worst, hotW: hot('W'), hotL: hot('L'), min: MIN_MEETINGS };
  }

  return { COMPS: COMPS, CLOSE: CLOSE, MIN_MEETINGS: MIN_MEETINGS, teamOverview: teamOverview, comp: comp, seasons: seasons, coverage: coverage, available: available, teams: teams, identity: identity,
    order: order, matrix: matrix, record: record, meetings: meetings, results: results, detail: detail, playoffSeries: playoffSeries, opponents: opponents, roundLabel: roundLabel };
});
