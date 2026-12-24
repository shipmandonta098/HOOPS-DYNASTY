/* ==========================================================================
   HOOPS DYNASTY — weekly and monthly player honors (scripts/honors.js, HDHonors)
   save.honors = { version, settings, since, seasons: { Y: { done: { periodKey|type: announcedDate } } }, items: [honor] }

   Player of the Week (POTW), Player of the Month (POTM) and Rookie of the Month (ROTM),
   regular season only. Each is given once per conference (names and count read from
   league.conferences when settings.scope is 'conference' and the league has more than
   one), otherwise league-wide. Decided from the box scores of the period's games only
   (HDGameLog), never from season averages, ratings, draft position or potential.

   Periods (built from the season's regular-season schedule, in-game dates):
     week   Monday–Sunday. An opening stretch shorter than CONFIG.minDays joins the next
            week; a closing stretch shorter than that joins the previous one. A week
            the All-Star break leaves with fewer than CONFIG.minDays game days joins
            the next week (the previous one at the season's end); only calendars that
            store the break's layout (allStar.days, from the All-Star settings on), so
            seasons made earlier keep their weeks. Weeks without games are skipped.
     month  calendar months. An opening or closing month in which no team plays
            CONFIG.monthGames (scaled to the season length; minimum 4) joins the
            adjacent month ("October–November"). Months without games are skipped.
   A period is announced the first day after it ends with every game in it final:
   process(save, date) runs from HDGameSim.advanceDay, so every way of advancing the
   calendar (a day, Simulate Until, a week, a month, the season) announces every period
   in order. Each period × award is decided once (seasons[Y].done), so reloading,
   importing or re-running never duplicates or changes an honor; a period with no
   eligible player is marked done with no honor.

   Method (the season awards' approach in scripts/awards.js, on period stats): per-game
   averages of points, rebounds, assists, steals + blocks, turnovers, true shooting
   (counted fully from CONFIG.volumeFga shots a game), Game Score and plus-minus, plus
   the team's win% in the games the player was on the team. Each is a z-score against
   the period's league-wide pool (CONFIG.pool), weighted (CONFIG.weights; no position
   adjustments), then scaled by games / (games + shrink) and availability like the
   season awards. Rookie of the Month gives team success a smaller weight.

   Eligibility: POTW at least settings.weekGames games (default 2); POTM and ROTM at
   least settings.minShare (default 50%) of the team's games in the period; ROTM only
   first-year players (HDAwards.isRookie: the Rookie of the Year rule). A traded
   player's games are added up across teams (each game once); the team games the
   player could have played are counted per stint (from the transaction log, or the first
   and last appearances), and the honor goes to the last team played for. The
   conference is that team's at announcement and is stored with the honor.

   honor = { id, type, playerId, playerName, teamId, teamAbbr, teamName, conferenceId,
     conferenceName (null when league-wide), seasonYear, periodKey, label, start, end,
     announced, stats: { gp, teamGp, w, l, mpg, pts, reb, ast, stl, blk, tov, ts, fgPct,
     tpPct, ftPct, gmsc, pm }, notable: [{ gameId, date, opp, home, pts, reb, ast, stl, blk,
     fg, fga, gmsc, win }] }   Written once, never changed (trades, relocation and
     realignment don't rewrite it).

   Saves from before honors existed start tracking at the date they were upgraded
   (since): earlier periods have no winners unless backfill() is run on request.

     HDHonors.process(save, date)            announce every period that has ended (daily)
     HDHonors.periods(save, Y, kind)         [{ key, kind, start, end, label, games }]
     HDHonors.evaluate(save, Y, period, type) -> { groups: [{ conferenceId, conferenceName, ranked[], winner }], rows }
     HDHonors.list(save, filter) / forPlayer(save, pid) / counts(save, pid)
     HDHonors.backfill(save, Y)              decide the season's earlier periods (explicit request only)
     HDHonors.ensure / validateSettings / setSettings / isValid
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    function g(n, f) { return node ? require('./' + f) : root[n]; }
    return { Sn: g('HDSeason', 'season.js'), S: g('HDSchedule', 'schedule.js'), Log: g('HDGameLog', 'game-log.js'), Aw: g('HDAwards', 'awards.js'),
      News: g('HDNews', 'news.js'), Tx: g('HDTransactions', 'transactions.js'), Identity: g('HDPlayerIdentity', 'player-identity.js') };
  });
  if (node) module.exports = api;
  else root.HDHonors = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var TYPES = ['POTW', 'POTM', 'ROTM'];
  var LABELS = { POTW: 'Player of the Week', POTM: 'Player of the Month', ROTM: 'Rookie of the Month' };
  var KIND = { POTW: 'week', POTM: 'month', ROTM: 'month' };
  var CONFIG = {
    minDays: 4,                                  // shorter opening/closing weeks join the next/previous week
    monthGames: 7,                               // on an 82-game season (scaled; min 4): smaller edge months merge
    pool: { mpg: 10 },                           // who sets the period's averages (z-scores)
    shrink: { week: 1, month: 3 },               // individual score × g / (g + shrink)
    volumeFga: 12,                               // true shooting counts fully from this many shots a game
    weights: {
      POTW: { pts: 0.22, reb: 0.09, ast: 0.09, stocks: 0.07, tov: 0.04, ts: 0.10, gmsc: 0.19, pm: 0.06, team: 0.14 },
      POTM: { pts: 0.22, reb: 0.09, ast: 0.09, stocks: 0.07, tov: 0.04, ts: 0.10, gmsc: 0.19, pm: 0.06, team: 0.14 },
      ROTM: { pts: 0.25, reb: 0.10, ast: 0.10, stocks: 0.08, tov: 0.04, ts: 0.10, gmsc: 0.22, pm: 0.06, team: 0.05 }
    },
    notable: 2                                   // best games (by Game Score) listed with each honor
  };
  var DEFAULT_SETTINGS = { enabled: { POTW: true, POTM: true, ROTM: true }, scope: 'conference', weekGames: 2, minShare: 0.5, ticker: true };
  var SCOPES = ['conference', 'league'];
  var SHARES = [0.25, 0.33, 0.5, 0.6, 0.75];
  var FINAL = ['final', 'canceled'];

  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function Sn() { return deps().Sn; }

  /* --- store -------------------------------------------------------------------------------- */

  function ensure(save, opts) {
    if (!save.honors || typeof save.honors !== 'object') save.honors = { version: VERSION, settings: copy(DEFAULT_SETTINGS), since: (opts && opts.since) || null, seasons: {}, items: [] };
    var h = save.honors;
    if (!h.settings || typeof h.settings !== 'object') h.settings = copy(DEFAULT_SETTINGS);
    if (!h.settings.enabled || typeof h.settings.enabled !== 'object') h.settings.enabled = copy(DEFAULT_SETTINGS.enabled);
    TYPES.forEach(function (t) { if (typeof h.settings.enabled[t] !== 'boolean') h.settings.enabled[t] = true; });
    ['scope', 'weekGames', 'minShare', 'ticker'].forEach(function (k) { if (h.settings[k] == null) h.settings[k] = DEFAULT_SETTINGS[k]; });
    if (!h.seasons || typeof h.seasons !== 'object') h.seasons = {};
    if (!Array.isArray(h.items)) h.items = [];
    if (h.since === undefined) h.since = null;
    return h;
  }
  function isValid(h) {
    return !!h && typeof h === 'object' && Array.isArray(h.items) && !!h.seasons && typeof h.seasons === 'object' && !!h.settings && typeof h.settings === 'object' &&
      h.items.every(function (x) { return x && typeof x.id === 'string' && TYPES.indexOf(x.type) !== -1 && typeof x.playerId === 'string' && typeof x.start === 'string' && typeof x.end === 'string'; });
  }
  function settings(save) { return ensure(save).settings; }

  /** Form values -> { valid, errors, values } */
  function validateSettings(input) {
    input = input || {};
    var errors = {}, en = input.enabled || {};
    var v = { enabled: {}, scope: input.scope || DEFAULT_SETTINGS.scope, weekGames: input.weekGames != null && input.weekGames !== '' ? Number(input.weekGames) : DEFAULT_SETTINGS.weekGames,
      minShare: input.minShare != null && input.minShare !== '' ? Number(input.minShare) : DEFAULT_SETTINGS.minShare, ticker: input.ticker == null ? DEFAULT_SETTINGS.ticker : !!input.ticker };
    TYPES.forEach(function (t) { v.enabled[t] = en[t] == null ? true : !!en[t]; });
    if (SCOPES.indexOf(v.scope) === -1) errors.scope = 'Choose conference or league-wide honors.';
    if (!Number.isInteger(v.weekGames) || v.weekGames < 1 || v.weekGames > 4) errors.weekGames = 'Player of the Week needs 1–4 games.';
    if (!(v.minShare >= 0.25 && v.minShare <= 0.75)) errors.minShare = 'Monthly participation must be 25%–75% of the team’s games.';
    return { valid: !Object.keys(errors).length, errors: errors, values: v };
  }
  function setSettings(save, input) {
    var r = validateSettings(input);
    if (r.valid) ensure(save).settings = r.values;
    return r;
  }

  /* --- periods ------------------------------------------------------------------------------ */

  function regularGames(save, Y) { return deps().S.games(save, Y).filter(function (g) { return g.phase === 'regular'; }); }
  var periodCache = { key: null, val: null };
  function periods(save, Y, kind) {
    var games = regularGames(save, Y);
    var ck = save.id + '|' + Y + '|' + kind + '|' + games.length + '|' + (games.length ? games[0].date + games[games.length - 1].date : '');
    if (periodCache.key === ck) return periodCache.val;
    var out = kind === 'week' ? weeks(save, games, Y) : months(save, Y, games);
    periodCache = { key: ck, val: out };
    return out;
  }
  function span(games) {
    var first = null, last = null;
    games.forEach(function (g) { if (!first || g.date < first) first = g.date; if (!last || g.date > last) last = g.date; });
    return { first: first, last: last };
  }
  function within(g, p) { return g.date >= p.start && g.date <= p.end; }
  function fill(list, games) {
    list.forEach(function (p) { p.games = games.filter(function (g) { return within(g, p); }).map(function (g) { return g.id; }); });
    return list.filter(function (p) { return p.games.length > 0; });
  }
  function weeks(save, games, Y) {
    if (!games.length) return [];
    var S = Sn(), sp = span(games), list = [];
    var wd = S.weekday(sp.first), mon = S.addDays(sp.first, -((wd + 6) % 7));
    for (var d = mon; d <= sp.last; d = S.addDays(d, 7)) {
      list.push({ start: d < sp.first ? sp.first : d, end: S.addDays(d, 6) > sp.last ? sp.last : S.addDays(d, 6) });
    }
    if (list.length > 1 && S.daysBetween(list[0].start, list[0].end) + 1 < CONFIG.minDays) { list[1].start = list[0].start; list.shift(); }
    var n = list.length;
    if (n > 1 && S.daysBetween(list[n - 1].start, list[n - 1].end) + 1 < CONFIG.minDays) { list[n - 2].end = list[n - 1].end; list.pop(); }
    var ss = save.schedule && save.schedule.seasons && save.schedule.seasons[Y], a = ss && ss.calendar && ss.calendar.allStar;
    if (a && a.days && list.length > 1) {
      var days = {}; games.forEach(function (g) { days[g.date] = 1; });
      for (var i = 0; i < list.length && list.length > 1; i++) {
        var w = list[i];
        if (w.end < a.start || w.start > a.end) continue;
        var gd = Object.keys(days).filter(function (x) { return x >= w.start && x <= w.end; }).length;
        if (gd >= CONFIG.minDays) continue;
        if (i < list.length - 1) { list[i + 1].start = w.start; list.splice(i, 1); } else { list[i - 1].end = w.end; list.splice(i, 1); }
        i--;
      }
    }
    return fill(list, games).map(function (p) {
      return { key: 'W' + p.start, kind: 'week', start: p.start, end: p.end, games: p.games,
        label: 'Week of ' + rangeLabel(p.start, p.end) };
    });
  }
  // "Dec 8–14, 2025" · "Dec 29, 2025 – Jan 4, 2026" · "Oct 27 – Nov 2, 2025"
  function rangeLabel(a, b) {
    var S = Sn(), x = S.parseDate(a), y = S.parseDate(b);
    function md(p) { return S.MONTHS[p.month - 1].slice(0, 3) + ' ' + p.day; }
    if (x.year !== y.year) return md(x) + ', ' + x.year + ' – ' + md(y) + ', ' + y.year;
    if (x.month !== y.month) return md(x) + ' – ' + md(y) + ', ' + y.year;
    return md(x) + (x.day !== y.day ? '–' + y.day : '') + ', ' + y.year;
  }
  function maxTeamGames(games) {
    var c = {}, m = 0;
    games.forEach(function (g) { [g.awayId, g.homeId].forEach(function (t) { c[t] = (c[t] || 0) + 1; if (c[t] > m) m = c[t]; }); });
    return m;
  }
  function months(save, Y, games) {
    if (!games.length) return [];
    var S = Sn(), sp = span(games), list = [];
    var len = (save.league && save.league.rules && save.league.rules.seasonGames) || 82;
    var need = Math.max(4, Math.round(CONFIG.monthGames * len / 82));
    var p = S.parseDate(sp.first);
    for (var y = p.year, m = p.month; ; ) {
      var a = S.isoDate(y, m, 1), b = S.isoDate(y, m, S.daysInMonth(y, m));
      if (a > sp.last) break;
      list.push({ start: a < sp.first ? sp.first : a, end: b > sp.last ? sp.last : b, months: [m], years: [y] });
      m++; if (m > 12) { m = 1; y++; }
    }
    list = list.filter(function (x) { return games.some(function (g) { return within(g, x); }); });
    function merge(i, j) {                                   // j joins i (adjacent)
      var lo = Math.min(i, j), hi = Math.max(i, j);
      list[lo] = { start: list[lo].start, end: list[hi].end, months: list[lo].months.concat(list[hi].months), years: list[lo].years.concat(list[hi].years) };
      list.splice(hi, 1);
    }
    if (list.length > 1 && maxTeamGames(games.filter(function (g) { return within(g, list[0]); })) < need) merge(0, 1);
    if (list.length > 1 && maxTeamGames(games.filter(function (g) { return within(g, list[list.length - 1]); })) < need) merge(list.length - 2, list.length - 1);
    return fill(list, games).map(function (x) {
      var names = x.months.map(function (mm) { return S.MONTHS[mm - 1]; });
      var yr = x.years[x.years.length - 1];
      return { key: 'M' + x.start, kind: 'month', start: x.start, end: x.end, games: x.games,
        label: (names.length > 1 ? names[0] + '–' + names[names.length - 1] : names[0]) + ' ' + yr };
    });
  }

  /* --- period stats -------------------------------------------------------------------------- */

  function anyPlayer(save, id) {
    var lists = [save.players, save.freeAgents, save.retiredPlayers];
    for (var i = 0; i < lists.length; i++) { var l = lists[i] || []; for (var j = 0; j < l.length; j++) if (l[j].id === id) return l[j]; }
    return null;
  }
  function nameOf(p) { var I = deps().Identity; return p ? (I && I.fullName ? I.fullName(p) : (p.firstName + ' ' + p.lastName)) : 'Unknown player'; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function gameScore(l) {
    var A = deps().Aw;
    if (A && A.gameScore) return A.gameScore(l);
    return l.pts + 0.4 * l.fg - 0.7 * l.fga - 0.4 * (l.fta - l.ft) + 0.7 * l.orb + 0.3 * l.drb + l.stl + 0.7 * l.ast + 0.7 * l.blk - 0.4 * l.pf - l.tov;
  }

  // Team moves of a player inside [start, end]: [{ date, from, to }] (transaction log)
  function moves(save, pid, start, end) {
    var items = save.transactions && save.transactions.items;
    if (!items) return [];
    var out = [];
    items.forEach(function (tx) {
      if (!tx.date || tx.date < start || tx.date > end || !tx.playerIds || tx.playerIds.indexOf(pid) === -1) return;
      var a = (tx.assets || []).filter(function (x) { return x.kind === 'player' && x.playerId === pid; })[0];
      if (a) out.push({ date: tx.date, from: a.from || null, to: a.to || null });
      else if (tx.playerIds.length === 1) out.push({ date: tx.date, from: (tx.fromTeamIds || [])[0] || null, to: (tx.toTeamIds || [])[0] || null });
    });
    return out;
  }

  /**
   * Every player's lines in the period's final games -> { players: { pid: agg }, teamGames: { tid: [game] } }
   * agg = { pid, lines: [{ gameId, date, teamId, opp, home, win, line }], teams: { tid: { first, last } } }
   */
  function collect(save, period) {
    var Log = deps().Log, S = deps().S, players = {}, teamGames = {};
    period.games.forEach(function (gid) {
      var g = S.get(save, gid);
      if (!g || g.status !== 'final') return;
      [g.awayId, g.homeId].forEach(function (t) { (teamGames[t] = teamGames[t] || []).push(g); });
      var rec = Log.get(save, gid);
      if (!rec) return;
      var box = Log.box(rec);
      box.forEach(function (side, t) {
        var other = box[1 - t], win = rec.score[t] > rec.score[1 - t];
        side.lines.forEach(function (l) {
          var a = players[l.playerId] = players[l.playerId] || { pid: l.playerId, lines: [], teams: {} };
          var tm = a.teams[side.teamId] = a.teams[side.teamId] || { first: g.date, last: g.date };
          if (g.date < tm.first) tm.first = g.date;
          if (g.date > tm.last) tm.last = g.date;
          if (l.played && l.sec > 0) a.lines.push({ gameId: gid, date: g.date, teamId: side.teamId, opp: other.abbr, oppId: other.teamId, home: t === 1, win: win, line: l });
        });
      });
    });
    return { players: players, teamGames: teamGames };
  }

  // The team games a player could have played in the period, stint by stint
  function stints(save, agg, period, teamGames) {
    var ids = Object.keys(agg.teams), mv = moves(save, agg.pid, period.start, period.end), list = [];
    ids.forEach(function (tid) {
      var t = agg.teams[tid], from = period.start, to = period.end;
      var joins = mv.filter(function (m) { return m.to === tid; }).map(function (m) { return m.date; }).sort();
      var leaves = mv.filter(function (m) { return m.from === tid; }).map(function (m) { return m.date; }).sort();
      if (joins.length) from = joins.filter(function (d) { return d <= t.first; }).pop() || joins[0];
      else if (ids.length > 1 && ids.some(function (o) { return o !== tid && agg.teams[o].first < t.first; })) from = t.first;
      var after = leaves.filter(function (d) { return d > t.last; });
      if (after.length) to = Sn().addDays(after[0], -1);
      else if (ids.length > 1 && ids.some(function (o) { return o !== tid && agg.teams[o].last > t.last; })) to = t.last;
      var games = (teamGames[tid] || []).filter(function (g) { return g.date >= from && g.date <= to; });
      list.push({ teamId: tid, from: from, to: to, games: games });
    });
    return list;
  }

  function summarize(save, agg, period, teamGames) {
    var n = agg.lines.length, tot = { sec: 0, pts: 0, fg: 0, fga: 0, tp: 0, tpa: 0, ft: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, pm: 0 }, gs = 0;
    agg.lines.forEach(function (x) { Object.keys(tot).forEach(function (k) { tot[k] += x.line[k] || 0; }); x.gmsc = gameScore(x.line); gs += x.gmsc; });
    var st = stints(save, agg, period, teamGames), teamGp = 0, w = 0, l = 0;
    st.forEach(function (s) {
      teamGp += s.games.length;
      s.games.forEach(function (g) {
        var home = g.homeId === s.teamId, mine = home ? g.homeScore : g.awayScore, theirs = home ? g.awayScore : g.homeScore;
        if (mine > theirs) w++; else l++;
      });
    });
    teamGp = Math.max(teamGp, n);
    var last = agg.lines.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; })[0];
    var tsa = tot.fga + 0.44 * tot.fta;
    return {
      pid: agg.pid, teamId: last ? last.teamId : null, gp: n, teamGp: teamGp, w: w, l: l,
      mpg: n ? tot.sec / 60 / n : 0, pts: n ? tot.pts / n : 0, reb: n ? (tot.orb + tot.drb) / n : 0, ast: n ? tot.ast / n : 0,
      stl: n ? tot.stl / n : 0, blk: n ? tot.blk / n : 0, tov: n ? tot.tov / n : 0, stocks: n ? (tot.stl + tot.blk) / n : 0,
      ts: tsa > 0 ? tot.pts / (2 * tsa) : null, fgPct: tot.fga ? tot.fg / tot.fga : null, tpPct: tot.tpa ? tot.tp / tot.tpa : null, ftPct: tot.fta ? tot.ft / tot.fta : null,
      fgaPg: n ? tot.fga / n : 0, gmsc: n ? gs / n : 0, pm: n ? tot.pm / n : 0, team: w + l ? w / (w + l) : null,
      lines: agg.lines
    };
  }

  function poolStats(rows, keys) {
    var st = {};
    keys.forEach(function (k) {
      var v = rows.map(function (r) { return r[k]; }).filter(function (x) { return x != null && isFinite(x); });
      var mean = v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : 0;
      var sd = v.length > 1 ? Math.sqrt(v.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / (v.length - 1)) : 1;
      st[k] = { mean: mean, sd: sd > 1e-9 ? sd : 1 };
    });
    return st;
  }

  function conferenceOf(save, teamId) {
    var t = teamById(save, teamId), confs = (save.league && save.league.conferences) || [];
    var c = t ? confs.filter(function (x) { return x.id === t.conference; })[0] : null;
    return c ? { id: c.id, name: c.name } : null;
  }
  function byConference(save) {
    var confs = (save.league && save.league.conferences) || [];
    return settings(save).scope === 'conference' && confs.length > 1;
  }

  /**
   * Rank every eligible player for one award in one period.
   * -> { groups: [{ conferenceId, conferenceName, ranked: [row], winner: row | null }], pool, rows (every player who played) }
   */
  var collectCache = { key: null, val: null };
  function evaluate(save, Y, period, type) {
    var ck = save.id + '|' + Y + '|' + period.key + '|' + save.calendar.currentDate;
    if (collectCache.key !== ck) collectCache = { key: ck, val: collect(save, period) };
    var set = settings(save), data = collectCache.val, rows = [];
    Object.keys(data.players).forEach(function (pid) {
      var a = data.players[pid];
      if (!a.lines.length) return;
      rows.push(summarize(save, a, period, data.teamGames));
    });
    var keys = ['pts', 'reb', 'ast', 'stocks', 'tov', 'ts', 'gmsc', 'pm', 'team'];
    var pool = rows.filter(function (r) { return r.mpg >= CONFIG.pool.mpg; });
    var st = poolStats(pool.length >= 10 ? pool : rows, keys);
    function z(k, v) { return v == null || !isFinite(v) ? 0 : (v - st[k].mean) / st[k].sd; }
    var W = CONFIG.weights[type], shrink = CONFIG.shrink[KIND[type]];
    var Aw = deps().Aw;
    var eligible = rows.filter(function (r) {
      if (!r.teamId) return false;
      if (type === 'POTW') { if (r.gp < set.weekGames) return false; }
      else if (r.gp < Math.max(1, Math.ceil(set.minShare * r.teamGp - 1e-9))) return false;
      if (type === 'ROTM' && !(Aw && Aw.isRookie && Aw.isRookie(save, r.pid, Y))) return false;
      return true;
    });
    eligible.forEach(function (r) {
      var vol = Math.min(1, r.fgaPg / CONFIG.volumeFga);
      var s = W.pts * z('pts', r.pts) + W.reb * z('reb', r.reb) + W.ast * z('ast', r.ast) + W.stocks * z('stocks', r.stocks) - W.tov * z('tov', r.tov) +
        W.ts * z('ts', r.ts) * vol + W.gmsc * z('gmsc', r.gmsc) + W.pm * z('pm', r.pm);
      var avail = r.teamGp ? Math.min(1, r.gp / r.teamGp) : 1;
      r.score = s * (r.gp / (r.gp + shrink)) * (0.7 + 0.3 * avail) + W.team * z('team', r.team);
      var c = conferenceOf(save, r.teamId);
      r.conferenceId = c ? c.id : null; r.conferenceName = c ? c.name : null;
    });
    eligible.sort(function (a, b) { return b.score - a.score || b.gmsc - a.gmsc || b.pts - a.pts || (a.pid < b.pid ? -1 : 1); });
    var groups;
    if (byConference(save)) {
      groups = save.league.conferences.map(function (c) {
        var ranked = eligible.filter(function (r) { return r.conferenceId === c.id; });
        return { conferenceId: c.id, conferenceName: c.name, ranked: ranked, winner: ranked[0] || null };
      });
    } else groups = [{ conferenceId: null, conferenceName: null, ranked: eligible, winner: eligible[0] || null }];
    return { groups: groups, pool: pool.length, rows: rows };
  }

  /* --- announcing ---------------------------------------------------------------------------- */

  function round(v, d) { if (v == null) return null; var m = Math.pow(10, d); return Math.round(v * m) / m; }
  function honorId(Y, type, period, confId) { return 'hon-' + Y + '-' + type + '-' + period.key + '-' + (confId || 'league'); }
  function find(save, id) { var it = ensure(save).items; for (var i = 0; i < it.length; i++) if (it[i].id === id) return it[i]; return null; }

  function makeHonor(save, Y, type, period, group, date) {
    var r = group.winner, p = anyPlayer(save, r.pid), t = teamById(save, r.teamId);
    var ident = deps().S.identity ? deps().S.identity(save, Y, r.teamId) : null;
    var notable = r.lines.slice().sort(function (a, b) { return b.gmsc - a.gmsc || (a.date < b.date ? -1 : 1); }).slice(0, CONFIG.notable).map(function (x) {
      var l = x.line;
      return { gameId: x.gameId, date: x.date, opp: x.opp, oppId: x.oppId, home: x.home, win: x.win, pts: l.pts, reb: l.orb + l.drb, ast: l.ast, stl: l.stl, blk: l.blk, fg: l.fg, fga: l.fga, tp: l.tp, gmsc: round(x.gmsc, 1) };
    });
    return {
      id: honorId(Y, type, period, group.conferenceId), type: type, playerId: r.pid, playerName: nameOf(p),
      teamId: r.teamId, teamAbbr: ident ? ident.abbreviation : (t ? t.abbreviation : null), teamName: ident ? ident.fullName : (t ? t.fullName : null),
      conferenceId: group.conferenceId, conferenceName: group.conferenceName, seasonYear: Y, periodKey: period.key, label: period.label,
      start: period.start, end: period.end, announced: date,
      stats: { gp: r.gp, teamGp: r.teamGp, w: r.w, l: r.l, mpg: round(r.mpg, 1), pts: round(r.pts, 1), reb: round(r.reb, 1), ast: round(r.ast, 1), stl: round(r.stl, 1), blk: round(r.blk, 1),
        tov: round(r.tov, 1), ts: round(r.ts, 3), fgPct: round(r.fgPct, 3), tpPct: round(r.tpPct, 3), ftPct: round(r.ftPct, 3), gmsc: round(r.gmsc, 1), pm: round(r.pm, 1) },
      notable: notable
    };
  }

  function headline(h) {
    return h.playerName + ' named ' + (h.conferenceName ? h.conferenceName + ' ' : '') + LABELS[h.type] + '.';
  }

  function publish(save, h) {
    var N = deps().News;
    if (!N || !save.news) return;
    N.record(save, { type: 'honor', key: h.id, date: h.announced, seasonYear: h.seasonYear, importance: settings(save).ticker ? 2 : 1, data: { honor: h, ticker: settings(save).ticker } });
  }

  // Decide one period for one award (once). -> honors added
  function decide(save, Y, period, type, date) {
    var h = ensure(save), rec = h.seasons[Y] = h.seasons[Y] || { done: {} };
    var key = period.key + '|' + type;
    if (rec.done[key]) return [];
    var res = evaluate(save, Y, period, type), added = [];
    res.groups.forEach(function (g) {
      if (!g.winner) return;
      var id = honorId(Y, type, period, g.conferenceId);
      if (find(save, id)) return;
      var hon = makeHonor(save, Y, type, period, g, date);
      h.items.push(hon);
      added.push(hon);
    });
    rec.done[key] = date;
    added.forEach(function (x) { publish(save, x); });
    return added;
  }

  function ready(save, period) {
    var S = deps().S;
    return period.games.every(function (gid) { var g = S.get(save, gid); return !g || FINAL.indexOf(g.status) !== -1; });
  }

  /** Announce every award period of the current season that has ended (called daily with the new date). */
  function process(save, date) {
    if (!save.honors || !save.calendar) return [];
    var Y = save.calendar.seasonYear, set = settings(save), h = save.honors, added = [];
    date = date || save.calendar.currentDate;
    ['week', 'month'].forEach(function (kind) {
      var types = TYPES.filter(function (t) { return KIND[t] === kind && set.enabled[t]; });
      if (!types.length) return;
      var rec = h.seasons[Y] && h.seasons[Y].done;
      periods(save, Y, kind).forEach(function (p) {
        if (!(date > p.end)) return;
        if (h.since && p.end < h.since) return;                 // ended before the save tracked honors
        if (rec && types.every(function (t) { return rec[p.key + '|' + t]; })) return;
        if (!ready(save, p)) return;
        types.forEach(function (t) { added = added.concat(decide(save, Y, p, t, Sn().addDays(p.end, 1))); });
        rec = h.seasons[Y] && h.seasons[Y].done;
      });
    });
    return added;
  }

  /** Explicit request only: decide the current season's periods that ended before honors were tracked. */
  function backfill(save, Y) {
    ensure(save);
    Y = Y == null ? save.calendar.seasonYear : Y;
    var set = settings(save), date = save.calendar.currentDate, added = [];
    ['week', 'month'].forEach(function (kind) {
      var types = TYPES.filter(function (t) { return KIND[t] === kind && set.enabled[t]; });
      periods(save, Y, kind).forEach(function (p) {
        if (!(date > p.end) || !ready(save, p)) return;
        types.forEach(function (t) { added = added.concat(decide(save, Y, p, t, Sn().addDays(p.end, 1))); });
      });
    });
    return added;
  }
  /** Periods of season Y that ended before tracking began and were never decided (for the backfill offer). */
  function missed(save, Y) {
    var h = save.honors;
    if (!h || !h.since) return 0;
    Y = Y == null ? save.calendar.seasonYear : Y;
    var rec = (h.seasons[Y] && h.seasons[Y].done) || {}, n = 0, date = save.calendar.currentDate;
    ['week', 'month'].forEach(function (kind) {
      periods(save, Y, kind).forEach(function (p) {
        if (p.end < h.since && date > p.end && TYPES.some(function (t) { return KIND[t] === kind && !rec[p.key + '|' + t]; })) n++;
      });
    });
    return n;
  }

  /* --- reading ------------------------------------------------------------------------------- */

  function sortNewest(a, b) { return a.end < b.end ? 1 : a.end > b.end ? -1 : a.type < b.type ? -1 : a.type > b.type ? 1 : String(a.conferenceName || '') < String(b.conferenceName || '') ? -1 : 1; }
  /** filter: { seasonYear, type, conferenceId, periodKey, playerId, teamId } -> honors, newest first */
  function list(save, f) {
    f = f || {};
    return ((save.honors && save.honors.items) || []).filter(function (x) {
      return (f.seasonYear == null || x.seasonYear === f.seasonYear) && (!f.type || x.type === f.type) && (!f.conferenceId || x.conferenceId === f.conferenceId) &&
        (!f.periodKey || x.periodKey === f.periodKey) && (!f.playerId || x.playerId === f.playerId) && (!f.teamId || x.teamId === f.teamId);
    }).sort(sortNewest);
  }
  function forPlayer(save, pid) { return list(save, { playerId: pid }); }
  function counts(save, pid) {
    var c = { POTW: 0, POTM: 0, ROTM: 0 };
    forPlayer(save, pid).forEach(function (x) { c[x.type]++; });
    return c;
  }
  function seasons(save) {
    var ys = {};
    ((save.honors && save.honors.items) || []).forEach(function (x) { ys[x.seasonYear] = 1; });
    if (save.calendar) ys[save.calendar.seasonYear] = 1;
    return Object.keys(ys).map(Number).sort(function (a, b) { return b - a; });
  }
  function label(type) { return LABELS[type] || type; }
  function countLabel(type, n) { return n + '× ' + LABELS[type]; }

  return {
    VERSION: VERSION, TYPES: TYPES, LABELS: LABELS, KIND: KIND, CONFIG: CONFIG, DEFAULT_SETTINGS: DEFAULT_SETTINGS, SCOPES: SCOPES, SHARES: SHARES,
    ensure: ensure, isValid: isValid, settings: settings, validateSettings: validateSettings, setSettings: setSettings,
    periods: periods, evaluate: evaluate, process: process, backfill: backfill, missed: missed,
    list: list, forPlayer: forPlayer, counts: counts, seasons: seasons, label: label, countLabel: countLabel, headline: headline, byConference: byConference
  };
});
