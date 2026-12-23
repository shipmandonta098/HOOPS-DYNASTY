/* ==========================================================================
   HOOPS DYNASTY — Watch List intelligence (model: no DOM, no randomness)
   Read-only analysis for watched players and teams. Everything is derived
   from records the game already keeps; nothing is stored here and nothing
   hidden (CPU AI values, trade-request risk, true ratings) is shown.

   SOURCES
     · Box scores: save.gameLog records for the current season's regular
       season (HDGameLog keeps box scores for the current and previous season).
     · Last season: HDCareerStats regular-season totals (combined over teams).
     · Morale: HDMorale.breakdown (value, mood, trend, the biggest negative
       factor, complaint / trade-request dates). Team mood: the counts and the
       average only. The locker-room "unhappy enough to ask out" lines come from
       a hidden risk value and are never used.
     · Standings (HDStandings), team ratings (HDLeagueStats), the official CPU
       strategy (HDTrades.direction), schedule (HDSchedule records), career
       totals (save.careerStats, regular season + playoffs, the same totals
       and thresholds as the news milestones), award races (save.awards
       snapshots; the same top-10 lists the Awards tab shows).
     Milestones show the next threshold of each stat within CONFIG.milestoneHorizon
     games at the current per-game pace; "approaching" within CONFIG.milestoneGames.

   TREND METHOD (trends)
     Windows: last 5 / 10 / 20 games played, the season, last season.
     Rates are per game, shooting is TS% = PTS / (2 × (FGA + 0.44 FTA)), and
     minutes-adjusted production is Game Score per 36 minutes:
       GmSc = PTS + 0.4 FG − 0.7 FGA − 0.4 (FTA − FT) + 0.7 ORB + 0.3 DRB + STL + 0.7 AST + 0.7 BLK − 0.4 PF − TOV
     Usage proxy: (FGA + 0.44 FTA + TOV) per 36 minutes.
     Baseline for a window: this season's games before the window when there
     are at least CONFIG.baselineMin of them; otherwise last season (≥ CONFIG.lastMin
     games); otherwise there is no baseline and no signal ("not enough games").
     Signals (each needs its sample, otherwise it isn't claimed):
       hot / cold     last 5 (≥ CONFIG.hotMpg MPG): GmSc/36 ≥ +35% and +5 over the
                      baseline / ≤ −35% and −5
       breakout       last 10 (≥ 15 MPG): GmSc/36 ≥ +25% and +4, TS% no more
                      than 3 points lower, and the player is 27 or younger or his
                      minutes rose by 4+ a game
       slump          last 10, same sample: GmSc/36 ≤ −25% and −4 (baseline ≥ 15 MPG)
       regression risk  season TS% ≥ 8 points above last season's (≥ 10 games this season,
                      ≥ 20 last season): an efficiency spike likely to cool
     A stat change is highlighted (delta) when it moves ≥ 15% and by ≥ 1.0 a game
     (TS% / 3P%: 4 points; MPG: 4; usage: 2), with its polarity (turnovers: lower is better).

   ROLE (role): games played for the current team only. The last 5 versus the
     10 before them: into the starting lineup (4+ of 5 starts after ≤ 30%),
     out of it (≤ 1 of 5 after ≥ 70%), minutes up / down (6+ MPG).

   TEAM OUTLOOK (outlook): the official CPU strategy (HDTrades.direction) kept
     apart from an analytical projection (needs CONFIG.outlookGp games):
       contender  conference rank ≤ 4 and net rating ≥ +3
       playoff    inside the automatic playoff places
       fringe     in the play-in places (or within 2 of the cut without a play-in)
       lottery    below that
     Market read (analysis, never a claim about the CPU's plans): likely buyer =
     a projected playoff team not officially rebuilding; likely seller = officially
     rebuilding, or a lottery projection under .400.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      Season: require('./season.js'), CareerStats: require('./career-stats.js'), Standings: require('./standings.js'),
      Trades: require('./trades.js'), Morale: require('./morale.js'), LS: require('./league-stats.js'),
      Awards: require('./awards.js'), News: require('./news-events.js')
    } : {
      Season: root.HDSeason, CareerStats: root.HDCareerStats, Standings: root.HDStandings, Trades: root.HDTrades,
      Morale: root.HDMorale, LS: root.HDLeagueStats, Awards: root.HDAwards, News: root.HDNewsEvents
    };
  });
  if (node) module.exports = api;
  else root.HDWatchIntel = api;
})(typeof self !== 'undefined' ? self : this, function (depsOf) {
  'use strict';

  var cache = null;
  function deps() { return cache || (cache = depsOf()); }

  var CONFIG = {
    baselineMin: 10, lastMin: 10, hotMpg: 12, trendMpg: 15,
    hot: { ratio: 0.35, abs: 5 }, trend: { ratio: 0.25, abs: 4 }, tsDrop: 0.03, regressTs: 0.08,
    delta: { rel: 0.15, abs: 1.0, pct: 0.04, mpg: 4, usg: 2 },
    role: { recent: 5, prior: 10, mpg: 6 },
    outlookGp: 10, milestoneGames: 10, milestoneHorizon: 164, paceGap: 3
  };
  var STATS = [   // [key, label, kind, polarity]   polarity −1: lower is better
    ['mpg', 'MPG', 'mpg', 1], ['pts', 'PTS', 'count', 1], ['reb', 'REB', 'count', 1], ['ast', 'AST', 'count', 1],
    ['stl', 'STL', 'count', 1], ['blk', 'BLK', 'count', 1], ['tov', 'TOV', 'count', -1], ['ts', 'TS%', 'pct', 1],
    ['tpPct', '3P%', 'pct', 1], ['usg36', 'USG/36', 'usg', 1], ['gmsc36', 'GMSC/36', 'count', 1]
  ];
  var KEYS = ['sec', 'pts', 'fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pm'];   // HDGameLog BOX order

  /* --- box-score index -------------------------------------------------------- */

  var idxCache = { games: null, n: -1, Y: null, data: null };
  /** -> { [playerId]: [Game] } this season's regular-season games played, oldest first.
   *  Game = { id, date, teamId, oppId, starter, sec, pts, … (BOX keys) } */
  function index(save, Y) {
    var games = (save.gameLog && save.gameLog.games) || {};
    var ids = Object.keys(games);
    Y = Y == null ? save.calendar.seasonYear : Y;
    if (idxCache.games === games && idxCache.n === ids.length && idxCache.Y === Y) return idxCache.data;
    var out = {}, recs = [];
    ids.forEach(function (id) { var r = games[id]; if (r && r.seasonYear === Y && r.phase === 'regular' && r.box) recs.push(r); });
    recs.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id < b.id ? -1 : 1); });
    recs.forEach(function (r) {
      r.teams.forEach(function (team, t) {
        team.players.forEach(function (p, i) {
          var row = r.box[t] && r.box[t][i];
          if (!row) return;                                   // did not play
          var g = { id: r.id, date: r.date, teamId: team.id, oppId: r.teams[1 - t].id, starter: !!p[3] };
          KEYS.forEach(function (k, j) { g[k] = row[j] || 0; });
          if (g.sec <= 0) return;
          (out[p[0]] || (out[p[0]] = [])).push(g);
        });
      });
    });
    idxCache = { games: games, n: ids.length, Y: Y, data: out };
    return out;
  }

  function gmsc(t) {
    return t.pts + 0.4 * t.fg - 0.7 * t.fga - 0.4 * (t.fta - t.ft) + 0.7 * t.orb + 0.3 * t.drb + t.stl + 0.7 * t.ast + 0.7 * t.blk - 0.4 * t.pf - t.tov;
  }
  function r1(x) { return x == null ? null : Math.round(x * 10) / 10; }
  function r3(x) { return x == null ? null : Math.round(x * 1000) / 1000; }
  /** Totals (box keys + g + starts + min) -> the per-game line every window shows. */
  function lineOf(t) {
    if (!t || !t.g) return null;
    var min = t.min, g = t.g, tsa = 2 * (t.fga + 0.44 * t.fta);
    return { g: g, starts: t.starts == null ? null : t.starts, mpg: r1(min / g), pts: r1(t.pts / g), reb: r1((t.orb + t.drb) / g), ast: r1(t.ast / g),
      stl: r1(t.stl / g), blk: r1(t.blk / g), tov: r1(t.tov / g), ts: tsa > 0 ? r3(t.pts / tsa) : null, tpPct: t.tpa > 0 ? r3(t.tp / t.tpa) : null,
      usg36: min > 0 ? r1((t.fga + 0.44 * t.fta + t.tov) * 36 / min) : null, gmsc36: min > 0 ? r1(gmsc(t) * 36 / min) : null };
  }
  function sum(games) {
    var t = { g: games.length, starts: 0, min: 0 };
    KEYS.forEach(function (k) { t[k] = 0; });
    games.forEach(function (g) { KEYS.forEach(function (k) { t[k] += g[k]; }); if (g.starter) t.starts++; });
    t.min = t.sec / 60;
    return t;
  }
  function lastSeasonTotals(save, pid, Y) {
    var CS = deps().CareerStats;
    if (!CS || !save.careerStats) return null;
    var rows = (CS.playerRows(save, pid, 'regular').rows || []).filter(function (x) { return x.seasonYear === Y - 1 && (x.kind === 'season' || x.kind === 'combined'); });
    var r = rows.filter(function (x) { return x.kind === 'combined'; })[0] || rows[0];
    if (!r || !r.line || !r.line.totals || !r.line.totals.g) return null;
    var s = r.line.totals, t = { g: s.g, starts: s.gs == null ? null : s.gs, min: s.mp || 0 };
    KEYS.forEach(function (k) { t[k] = s[k] || 0; });
    t.sec = t.min * 60;
    return t;
  }

  /** Change of one stat between a window and its baseline: 'up' | 'down' | null, and whether that's good. */
  function delta(key, a, b) {
    var s = STATS.filter(function (x) { return x[0] === key; })[0];
    if (!s || a == null || b == null) return null;
    var d = a - b, D = CONFIG.delta, big;
    if (s[2] === 'pct') big = Math.abs(d) >= D.pct;
    else if (s[2] === 'mpg') big = Math.abs(d) >= D.mpg;
    else if (s[2] === 'usg') big = Math.abs(d) >= D.usg;
    else big = Math.abs(d) >= D.abs && (b === 0 || Math.abs(d) / Math.abs(b) >= D.rel);
    if (!big) return null;
    var dir = d > 0 ? 'up' : 'down';
    return { dir: dir, good: (d > 0) === (s[3] > 0), diff: s[2] === 'pct' ? r3(d) : r1(d) };
  }
  function change(win, base, ratio, abs) {
    if (!win || !base || win.gmsc36 == null || base.gmsc36 == null) return 0;
    var d = win.gmsc36 - base.gmsc36, rel = base.gmsc36 > 0 ? d / base.gmsc36 : null;
    if (d >= abs && (rel == null || rel >= ratio)) return 1;
    if (d <= -abs && (rel == null || rel <= -ratio)) return -1;
    return 0;
  }
  /** Baseline for the last n games: earlier games this season, else last season. */
  function baselineFor(games, n, last) {
    var before = games.slice(0, Math.max(0, games.length - n));
    if (before.length >= CONFIG.baselineMin) return { source: 'season', label: 'Earlier this season', games: before.length, line: lineOf(sum(before)) };
    if (last && last.g >= CONFIG.lastMin) return { source: 'last', label: 'Last season', games: last.g, line: lineOf(last) };
    return null;
  }

  /**
   * Trends for one player. idx: index() (optional, computed when missing).
   * -> { gp, windows: [{ id, label, line }], baseline: {source, label, line} | null,
   *      deltas: { windowId: { stat: delta } }, signals: [{ id, label, detail }], enough }
   */
  function trends(save, pid, idx, age) {
    var Y = save.calendar.seasonYear, games = (idx || index(save, Y))[pid] || [];
    var last = lastSeasonTotals(save, pid, Y);
    var windows = [
      { id: 'l5', label: 'Last 5', line: games.length >= 5 ? lineOf(sum(games.slice(-5))) : null },
      { id: 'l10', label: 'Last 10', line: games.length >= 10 ? lineOf(sum(games.slice(-10))) : null },
      { id: 'l20', label: 'Last 20', line: games.length >= 20 ? lineOf(sum(games.slice(-20))) : null },
      { id: 'season', label: 'Season', line: lineOf(sum(games)) },
      { id: 'last', label: 'Last season', line: last ? lineOf(last) : null }
    ];
    var by = {}; windows.forEach(function (w) { by[w.id] = w.line; });
    var base10 = baselineFor(games, 10, last), base5 = baselineFor(games, 5, last);
    var deltas = {};
    ['l5', 'l10', 'l20'].forEach(function (id) {
      var b = id === 'l5' ? base5 : baselineFor(games, id === 'l10' ? 10 : 20, last);
      if (!by[id] || !b) return;
      deltas[id] = {};
      STATS.forEach(function (s) { var d = delta(s[0], by[id][s[0]], b.line[s[0]]); if (d) deltas[id][s[0]] = d; });
    });
    if (by.season && by.last) {
      deltas.season = {};
      STATS.forEach(function (s) { var d = delta(s[0], by.season[s[0]], by.last[s[0]]); if (d) deltas.season[s[0]] = d; });
    }
    var signals = [];
    function sig(id, label, detail) { signals.push({ id: id, label: label, detail: detail }); }
    function gs(x) { return x.toFixed(1); }
    var l5 = by.l5, l10 = by.l10;
    if (l5 && base5 && l5.mpg >= CONFIG.hotMpg) {
      var h = change(l5, base5.line, CONFIG.hot.ratio, CONFIG.hot.abs);
      if (h > 0) sig('hot', 'Hot streak', 'Game Score per 36 of ' + gs(l5.gmsc36) + ' over the last 5 games, versus ' + gs(base5.line.gmsc36) + ' ' + base5.label.toLowerCase() + ' (' + base5.games + ' GP).');
      if (h < 0) sig('cold', 'Cold streak', 'Game Score per 36 of ' + gs(l5.gmsc36) + ' over the last 5 games, versus ' + gs(base5.line.gmsc36) + ' ' + base5.label.toLowerCase() + ' (' + base5.games + ' GP).');
    }
    if (l10 && base10 && l10.g >= 8 && l10.mpg >= CONFIG.trendMpg) {
      var c = change(l10, base10.line, CONFIG.trend.ratio, CONFIG.trend.abs);
      var tsOk = l10.ts == null || base10.line.ts == null || l10.ts >= base10.line.ts - CONFIG.tsDrop;
      var minsUp = base10.line.mpg != null && l10.mpg - base10.line.mpg >= 4;
      if (c > 0 && tsOk && (age == null || age <= 27 || minsUp)) {
        sig('breakout', 'Breakout', 'Last 10: ' + gs(l10.gmsc36) + ' Game Score per 36 on ' + l10.mpg.toFixed(1) + ' MPG, versus ' + gs(base10.line.gmsc36) + ' on ' + base10.line.mpg.toFixed(1) + ' ' + base10.label.toLowerCase() + ' (' + base10.games + ' GP).');
      }
      if (c < 0 && base10.line.mpg >= CONFIG.trendMpg) {
        sig('slump', 'Slump', 'Last 10: ' + gs(l10.gmsc36) + ' Game Score per 36, versus ' + gs(base10.line.gmsc36) + ' ' + base10.label.toLowerCase() + ' (' + base10.games + ' GP).');
      }
    }
    if (by.season && by.last && by.season.g >= 10 && by.last.g >= 20 && by.season.ts != null && by.last.ts != null && by.season.ts - by.last.ts >= CONFIG.regressTs) {
      sig('regression', 'Regression risk', 'Shooting ' + (by.season.ts * 100).toFixed(1) + ' TS% this season, ' + ((by.season.ts - by.last.ts) * 100).toFixed(1) + ' points above last season — an efficiency jump that big usually cools off.');
    }
    return { gp: games.length, windows: windows, baseline: base10, baseline5: base5, deltas: deltas, signals: signals, enough: !!(base5 && l5) };
  }

  /* --- role changes ------------------------------------------------------------- */

  /** -> { recent: {g, starts, mpg}, prior: {...}, change: id | null, label, detail } | null (not enough games) */
  function role(save, pid, idx, teamId) {
    var games = ((idx || index(save))[pid] || []).filter(function (g) { return !teamId || g.teamId === teamId; });
    var R = CONFIG.role;
    if (games.length < R.recent + 5) return null;
    var recent = games.slice(-R.recent), prior = games.slice(-(R.recent + R.prior), -R.recent);
    function part(list) { var t = sum(list); return { g: list.length, starts: t.starts, mpg: r1(t.min / list.length) }; }
    var a = part(recent), b = part(prior), out = { recent: a, prior: b, change: null, label: null, detail: null };
    var priorRate = b.starts / b.g;
    if (a.starts >= 4 && priorRate <= 0.3) { out.change = 'starter'; out.label = 'Moved into the starting lineup'; }
    else if (a.starts <= 1 && priorRate >= 0.7) { out.change = 'bench'; out.label = 'Moved to the bench'; }
    else if (a.mpg - b.mpg >= R.mpg) { out.change = 'minutes-up'; out.label = 'Minutes up'; }
    else if (b.mpg - a.mpg >= R.mpg) { out.change = 'minutes-down'; out.label = 'Minutes down'; }
    if (out.change) out.detail = a.starts + ' starts and ' + a.mpg.toFixed(1) + ' MPG in the last ' + a.g + ' games, after ' + b.starts + ' starts and ' + b.mpg.toFixed(1) + ' MPG in the ' + b.g + ' before.';
    return out;
  }

  /* --- injury tracker ------------------------------------------------------------ */

  function scheduleGames(save, Y) {
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[Y == null ? save.calendar.seasonYear : Y];
    return (s && s.games) || [];
  }
  /** -> { gamesMissed, thisSeason } for a player who is out (team games since the injury, injuries this season). */
  function injuryTrack(save, p) {
    var inj = p.injury, Y = save.calendar.seasonYear, S = deps().Season;
    var start = S.phaseStartDate ? S.phaseStartDate(Y, 'preseason') : null;
    var hist = (p.injuryHistory || []).filter(function (h) { return h.date && (!start || S.compareDates(h.date, start) >= 0); });
    var missed = null;
    if (inj && p.teamId) {
      missed = scheduleGames(save, Y).filter(function (g) {
        // an in-game injury: that game was played (in part), so the count starts the next day
        return g.status === 'final' && (g.homeId === p.teamId || g.awayId === p.teamId) && g.date <= save.calendar.currentDate &&
          (inj.source === 'game' ? g.date > inj.date : g.date >= inj.date);
      }).length;
    }
    return { gamesMissed: missed, thisSeason: hist.length };
  }

  /* --- teams -------------------------------------------------------------------- */

  var DIRECTION = { contending: 'Contending', rebuilding: 'Rebuilding', middle: 'Middle of the pack' };
  var PROJECTION = { contender: 'Contender', playoff: 'Playoff team', fringe: 'Fringe playoff team', lottery: 'Lottery team' };
  /** One-time context for several teams. */
  function teamContext(save) {
    var Y = save.calendar.seasonYear, St = deps().Standings, LS = deps().LS, T = deps().Trades;
    var st = null, adv = {};
    try { st = St && save.schedule ? St.compute(save, Y) : null; } catch (e) { st = null; }
    try {
      if (LS && LS.table && save.leagueStats) LS.table(save, { view: 'teams', category: 'advanced', mode: 'perGame', year: Y, type: 'regular' }).rows.forEach(function (r) { adv[r.id] = r.v; });
    } catch (e) { adv = {}; }
    var tc = null;
    try { tc = T && save.trades ? T.context(save) : null; } catch (e) { tc = null; }
    return { standings: st, adv: adv, trades: tc };
  }
  /** -> { official: {id, label} | null, projection: {id, label, detail} | null, early, market: {id, label, detail} | null } */
  function outlook(save, tid, ctx) {
    ctx = ctx || teamContext(save);
    var T = deps().Trades, s = ctx.standings && ctx.standings.teams[tid], f = ctx.standings && ctx.standings.format;
    var dir = T && save.trades ? T.direction(save, tid, ctx.trades || undefined) : null;
    var out = { official: dir && tid !== save.userTeamId ? { id: dir, label: DIRECTION[dir] } : null, user: tid === save.userTeamId, projection: null, early: false, market: null };
    if (!s || !f) return out;
    if (s.gp < CONFIG.outlookGp) { out.early = true; return out; }
    var net = ctx.adv[tid] && typeof ctx.adv[tid].netRtg === 'number' ? ctx.adv[tid].netRtg : null;
    var id;
    var pr = s.poolRank || s.confRank;      // the playoff race: the conference, or the league when seeding is league-wide
    if (s.confRank <= 4 && net != null && net >= 3) id = 'contender';
    else if (pr <= f.auto) id = 'playoff';
    else if (pr <= (f.playIn ? f.perConf : f.auto + 2)) id = 'fringe';
    else id = 'lottery';
    out.projection = { id: id, label: PROJECTION[id], detail: s.w + '-' + s.l + ', ' + ordinal(s.confRank) + ' in the conference' + (net == null ? '' : ', net rating ' + (net > 0 ? '+' : '') + net.toFixed(1)) + '.' };
    if (tid === save.userTeamId) return out;
    if (dir === 'rebuilding' || (id === 'lottery' && s.pct < 0.4)) out.market = { id: 'seller', label: 'Likely seller', detail: dir === 'rebuilding' ? 'The front office is officially rebuilding.' : 'A lottery team under .400.' };
    else if ((id === 'contender' || id === 'playoff') && dir !== 'rebuilding') out.market = { id: 'buyer', label: 'Likely buyer', detail: 'A projected playoff team that isn’t rebuilding.' };
    else out.market = { id: 'hold', label: 'Unclear', detail: 'Neither clearly buying nor selling.' };
    return out;
  }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

  var MATCHUP = [['pace', 'Pace', 1], ['offRtg', 'Offensive rating', 1], ['defRtg', 'Defensive rating', -1], ['netRtg', 'Net rating', 1],
    ['tpar', '3PA rate', 1], ['efg', 'Effective FG%', 1], ['tovPct', 'Turnover %', -1]];
  function rankOf(adv, id, key, pol) {
    var vals = Object.keys(adv).map(function (k) { return adv[k][key]; }).filter(function (v) { return typeof v === 'number'; });
    var v = adv[id] && adv[id][key];
    if (typeof v !== 'number') return null;
    return 1 + vals.filter(function (x) { return pol > 0 ? x > v : x < v; }).length;
  }
  /** Watched team versus the user's team. -> { series: {w, l}, next: {date, home} | null, rows: [{key, label, them, us, themRank, usRank}], paceGap, teams } | null */
  function matchup(save, tid, ctx) {
    var me = save.userTeamId;
    if (!me || tid === me) return null;
    ctx = ctx || teamContext(save);
    var games = scheduleGames(save).filter(function (g) { return (g.homeId === tid && g.awayId === me) || (g.homeId === me && g.awayId === tid); });
    var w = 0, l = 0, next = null;
    games.forEach(function (g) {
      if (g.status === 'final' && g.phase === 'regular') {
        var mine = g.homeId === me ? g.homeScore : g.awayScore, theirs = g.homeId === me ? g.awayScore : g.homeScore;
        if (mine > theirs) w++; else l++;
      } else if (g.status === 'scheduled' && (!next || g.date < next.date)) next = { date: g.date, home: g.homeId === me };
    });
    var adv = ctx.adv, rows = [];
    MATCHUP.forEach(function (m) {
      var a = adv[tid] && adv[tid][m[0]], b = adv[me] && adv[me][m[0]];
      rows.push({ key: m[0], label: m[1], them: typeof a === 'number' ? a : null, us: typeof b === 'number' ? b : null,
        themRank: rankOf(adv, tid, m[0], m[2]), usRank: rankOf(adv, me, m[0], m[2]) });
    });
    var pace = rows[0], gap = pace.them != null && pace.us != null ? r1(pace.them - pace.us) : null;
    return { series: { w: w, l: l }, played: w + l, next: next, rows: rows, teams: Object.keys(adv).length,
      paceGap: gap != null && Math.abs(gap) >= CONFIG.paceGap ? gap : null };
  }

  /* --- morale ------------------------------------------------------------------- */

  /** Player morale (rostered players only). -> { value, mood{id,label}, trend: [{date, delta, why}] (last 3 changes), concern: {label, detail} | null, complaintAt, tradeRequestAt } | null */
  function morale(save, p) {
    var M = deps().Morale;
    if (!M || !save.morale || !p || !p.teamId) return null;
    try {
      var b = M.breakdown(save, p);
      return { value: b.value, mood: b.mood ? { id: b.mood.id, label: b.mood.label } : null,
        trend: (b.trend || []).filter(function (x) { return x && typeof x.delta === 'number'; }).map(function (x) { return { date: x.d, delta: x.delta, why: x.why || '' }; }),
        concern: b.concern ? { label: b.concern.label, detail: b.concern.detail } : null, complaintAt: b.complaintAt, tradeRequestAt: b.tradeRequestAt };
    } catch (e) { return null; }
  }
  /** Team mood: average and counts only. -> { average, counts{high,mid,low}, players } | null */
  function teamMorale(save, tid) {
    var M = deps().Morale;
    if (!M || !save.morale) return null;
    try {
      var ev = M.evaluateTeam(save, tid), ids = Object.keys(ev.players), counts = { high: 0, mid: 0, low: 0 };
      if (!ids.length) return null;
      var total = 0;
      ids.forEach(function (id) { var m = ev.players[id]; counts[m.mood.id]++; total += m.value; });
      return { average: Math.round(total / ids.length), counts: counts, players: ids.length };
    } catch (e) { return null; }
  }

  /* --- milestones --------------------------------------------------------------- */

  var MS_NAMES = { pts: 'points', trb: 'rebounds', ast: 'assists' };
  function careerTotals(save, pid) {
    var list = save.careerStats && save.careerStats.players && save.careerStats.players[pid];
    if (!list) return null;
    var tot = { pts: 0, trb: 0, ast: 0 };
    list.forEach(function (s) { if (s.competition === 'regular' || s.competition === 'playoffs') { tot.pts += s.pts || 0; tot.trb += (s.orb || 0) + (s.drb || 0); tot.ast += s.ast || 0; } });
    return tot;
  }
  function milestoneList() { var N = deps().News; return (N && N.CONFIG && N.CONFIG.milestones) || {}; }
  /** -> [{ stat, label, total, next, remaining, pace (per game), gamesAway, approaching, inView }] (the next threshold of each stat;
   *  inView: within CONFIG.milestoneHorizon games at the current pace) */
  function milestones(save, pid, tr) {
    var tot = careerTotals(save, pid), list = milestoneList();
    if (!tot) return [];
    var season = tr && tr.windows.filter(function (w) { return w.id === 'season'; })[0].line;
    var last = tr && tr.windows.filter(function (w) { return w.id === 'last'; })[0].line;
    var src = season && season.g >= 5 ? season : last;
    var pace = { pts: src && src.pts, trb: src && src.reb, ast: src && src.ast };
    return Object.keys(list).map(function (k) {
      var next = list[k].filter(function (m) { return m > tot[k]; })[0];
      if (!next) return null;
      var rem = next - tot[k], p = pace[k];
      var away = p > 0 ? Math.ceil(rem / p) : null;
      return { stat: k, label: MS_NAMES[k], total: tot[k], next: next, remaining: rem, pace: p == null ? null : p, gamesAway: away,
        approaching: away != null && away <= CONFIG.milestoneGames, inView: away != null && away <= CONFIG.milestoneHorizon };
    }).filter(Boolean);
  }
  /** True when the player's whole career is in the league's records (HDNewsEvents.fullHistory). */
  function fullHistory(save, p) { var N = deps().News; return N && N.fullHistory ? N.fullHistory(save, p) : true; }
  /** Thresholds already reached: { pts: highest, … } */
  function reached(save, pid) {
    var tot = careerTotals(save, pid), list = milestoneList(), out = {};
    if (!tot) return out;
    Object.keys(list).forEach(function (k) { var r = list[k].filter(function (m) { return m <= tot[k]; }); out[k] = r.length ? r[r.length - 1] : 0; });
    return out;
  }

  /* --- award races -------------------------------------------------------------- */

  /** A player's place in this season's official race snapshots. -> [{ award, label, rank, date, final, move }] */
  function awardRanks(save, pid, Y) {
    var A = deps().Awards;
    Y = Y == null ? save.calendar.seasonYear : Y;
    var sr = save.awards && save.awards.seasons && save.awards.seasons[Y];
    if (!A || !sr || !sr.races) return [];
    var out = [];
    (A.PLAYER_AWARDS || []).forEach(function (k) {
      var race = sr.races[k];
      if (!race || !race.rows || race.off) return;
      var row = race.rows.filter(function (r) { return r.id === pid; })[0];
      if (!row) return;
      out.push({ award: k, label: A.label(save, k), rank: row.rank, date: race.date, final: !!race.final, move: row.move == null ? null : row.move });
    });
    return out;
  }

  /** Every player in this season's latest official race snapshots. -> [{ id, award, label, rank, date, final }] */
  function awardRanksAll(save, Y) {
    var A = deps().Awards;
    Y = Y == null ? save.calendar.seasonYear : Y;
    var sr = save.awards && save.awards.seasons && save.awards.seasons[Y];
    if (!A || !sr || !sr.races) return [];
    var out = [];
    (A.PLAYER_AWARDS || []).forEach(function (k) {
      var race = sr.races[k];
      if (!race || !race.rows || race.off) return;
      race.rows.forEach(function (r) { out.push({ id: r.id, award: k, label: A.label(save, k), rank: r.rank, date: race.date, final: !!race.final }); });
    });
    return out;
  }

  return {
    CONFIG: CONFIG, STATS: STATS, DIRECTION: DIRECTION, PROJECTION: PROJECTION, MATCHUP: MATCHUP,
    index: index, lineOf: lineOf, delta: delta, trends: trends, role: role, injuryTrack: injuryTrack,
    teamContext: teamContext, outlook: outlook, matchup: matchup, morale: morale, teamMorale: teamMorale,
    careerTotals: careerTotals, fullHistory: fullHistory, milestones: milestones, reached: reached, awardRanks: awardRanks, awardRanksAll: awardRanksAll, ordinal: ordinal
  };
});
