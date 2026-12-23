/* ==========================================================================
   HOOPS DYNASTY — Team History: one franchise's season (the Season Overview model;
   no DOM, nothing stored, nothing invented)

     HDTeamSeason.overview(save, teamId, Y)   -> season facts (record, standings, ranks, coaches with
                                                 their records, GM, owner, projection, arena, attendance,
                                                 result, last / next game) and prev / next season
     HDTeamSeason.roster(save, teamId, Y)     -> [ RosterRow ]   everyone rostered or appearing that season
     HDTeamSeason.playerStats(save, teamId, Y, type, table)   type: HDLeagueStats season type,
                                                 table: 'perGame' | 'totals' | 'per36' | 'advanced'
     HDTeamSeason.gameHighs(save, teamId, Y, comp)            comp: HDGameHighs competition
     HDTeamSeason.teamStats(save, teamId, Y, type, category)  category: 'traditional' | 'advanced' | 'opponent'
     HDTeamSeason.schedule(save, teamId, Y)   -> [ games ] with running record
     HDTeamSeason.postseason(save, teamId, Y) -> { seed, playIn: [Series], series: [Series] }
     HDTeamSeason.transactions(save, teamId, Y) -> [ { tx, text } ]
     HDTeamSeason.finances(save, teamId, Y)   -> the season's finance record (HDFranchiseFinance) | null
     HDTeamSeason.stints(save)                -> { [playerId]: { [teamId]: [ { from, to } ] } }

   SOURCES — each number has one owner:
     standings, finishes, PPG                  HDStandings · SRS / expected W–L HDSRS
     pace, ratings, team and player tables     HDLeagueStats.table (per-team splits: a traded
                                               player's lines with this franchise only)
     league leaders                            HDCareerStats.leagueLeaders (marked only for a player
                                               who spent the whole season with this franchise, since
                                               otherwise the split shown isn't the leading number)
     game highs                                HDGameHighs (a high counts here when one of the games
                                               that produced it was played for this franchise; in a game
                                               between two of his teams, his stint dates decide)
     games, series                             save.schedule.seasons[Y] · attendance: game.attendance
                                               (recorded by HDFranchiseFinance; earlier games: —)
     finances                                  save.finances.teams[id].seasons[Y]
     transactions                              save.transactions (HDTransactions.describe)
     preseason projection                      save.awards.seasons[Y].expected (fixed before the season)
     arena                                     the season's team snapshot (schedule), else — (the
                                               current season falls back to today's arena)

   ROSTER — who belonged to the franchise that season:
     stints are rebuilt from the transaction log (arrivals: signings, trades, claims, the draft;
     departures: trades, waivers, buyouts, expiries, retirement; an arrival elsewhere ends any open
     stint; a re-signing or option reopens a stint ended by a same-day expiry). A player's first stint starts with the league when his first real transaction shows
     he was already there (a waiver, expiry, option or trade away from it); pre-league records are
     not used. Rostered = a stint overlapping the season's game days, or any game played for the
     franchise that season. Ratings come from the season's roster snapshot (HDDynasty.rosterFor
     archive); the current season uses today's player; otherwise "—".
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    if (node) {
      return { TH: require('./team-history.js'), Standings: require('./standings.js'), SRS: require('./srs.js'), LS: require('./league-stats.js'),
        CS: require('./career-stats.js'), GH: require('./game-highs.js'), Playoffs: require('./playoffs.js'), Season: require('./season.js'),
        Coaches: require('./coaches.js'), TX: require('./transactions.js'), Identity: require('./player-identity.js') };
    }
    return { TH: root.HDTeamHistory, Standings: root.HDStandings, SRS: root.HDSRS, LS: root.HDLeagueStats, CS: root.HDCareerStats, GH: root.HDGameHighs,
      Playoffs: root.HDPlayoffs, Season: root.HDSeason, Coaches: root.HDCoaches, TX: root.HDTransactions, Identity: root.HDPlayerIdentity };
  });
  if (node) module.exports = api;
  else root.HDTeamSeason = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';

  var cachedDeps = null;
  function deps() { return cachedDeps || (cachedDeps = depsFn()); }

  function seasonOf(save, Y) { var s = save.schedule && save.schedule.seasons; return s ? s[Y] || null : null; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function label(Y) { return deps().Season.label(Y); }
  function isFinal(g) { return g.status === 'final' && typeof g.homeScore === 'number'; }
  function byDate(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || '') < (b.time || '') ? -1 : (a.time || '') > (b.time || '') ? 1 : 0; }

  function windowOf(s) {
    var a = null, b = null;
    (s.games || []).forEach(function (g) {
      if (!g.date || (g.status !== 'final' && g.status !== 'scheduled' && g.status !== 'in-progress')) return;
      if (!a || g.date < a) a = g.date; if (!b || g.date > b) b = g.date;
    });
    return { start: a, end: b };
  }
  function overlaps(from, to, w) { return (from == null || !w.end || from < w.end) && (to == null || !w.start || to > w.start); }

  // Rank of `id` among values (1 = best); ties share; null values unranked
  function rankOf(values, id, better) {
    var v = values[id];
    if (v == null) return null;
    var r = 1;
    Object.keys(values).forEach(function (k) { var x = values[k]; if (x != null && (better === 'low' ? x < v : x > v)) r++; });
    return r;
  }

  /* --- league values for a season (ranks) --------------------------------------------- */

  function leagueValues(save, Y) {
    var D = deps(), st = D.Standings.compute(save, Y), srs = D.SRS.compute(save, Y), out = {};
    var ts = {};
    try { D.LS.table(save, { view: 'teams', category: 'advanced', mode: 'perGame', year: Y, type: 'regular' }).rows.forEach(function (r) { ts[r.id] = r.v; }); } catch (e) { /* none */ }
    Object.keys(st.teams).forEach(function (id) {
      var r = st.teams[id], gp = r.w + r.l, a = ts[id] || {}, x = srs.teams[id] || {};
      out[id] = { pct: gp ? r.w / gp : null, ppg: gp ? r.pf / gp : null, oppPpg: gp ? r.pa / gp : null, mov: gp ? (r.pf - r.pa) / gp : null,
        srs: x.srs == null ? null : x.srs, pace: a.pace == null ? null : a.pace, offRtg: a.offRtg == null ? null : a.offRtg,
        defRtg: a.defRtg == null ? null : a.defRtg, netRtg: a.netRtg == null ? null : a.netRtg };
    });
    return out;
  }
  var BETTER = { pct: 'high', ppg: 'high', oppPpg: 'low', mov: 'high', srs: 'high', pace: 'high', offRtg: 'high', defRtg: 'low', netRtg: 'high' };

  /* --- coaches with their record in the season ------------------------------------------ */

  function coachStints(save, teamId, w) {
    var C = deps().Coaches, items = save.coaches && save.coaches.items || {}, out = [];
    Object.keys(items).forEach(function (id) {
      var c = items[id];
      (c.career || []).forEach(function (st) {
        if (st.teamId !== teamId || !/Head Coach/.test(st.role || '') || !overlaps(st.from, st.to, w)) return;
        out.push({ id: c.id, name: C && C.fullName ? C.fullName(c) : [c.firstName, c.lastName].join(' '), interim: /Interim/.test(st.role), from: st.from, to: st.to });
      });
    });
    return out.sort(function (a, b) { return (a.from || '') < (b.from || '') ? -1 : (a.from || '') > (b.from || '') ? 1 : 0; });
  }
  // A coach is credited with the games played from the day he took over until the day he left
  // (a change happens before that day's games are played)
  function coachRecords(save, teamId, Y, stints) {
    var games = (seasonOf(save, Y).games || []).filter(function (g) { return isFinal(g) && (g.homeId === teamId || g.awayId === teamId); });
    return stints.map(function (c) {
      var r = { w: 0, l: 0, pw: 0, pl: 0 };
      games.forEach(function (g) {
        if ((c.from && g.date < c.from) || (c.to && g.date >= c.to)) return;
        var won = (g.homeId === teamId) === (g.homeScore > g.awayScore);
        if (g.phase === 'regular') { if (won) r.w++; else r.l++; }
        else if (g.phase === 'playoffs' || g.phase === 'finals') { if (won) r.pw++; else r.pl++; }
      });
      return Object.assign({}, c, r);
    });
  }

  function gameRow(save, teamId, g) {
    var home = g.homeId === teamId, opp = home ? g.awayId : g.homeId, s = seasonOf(save, g.seasonYear);
    var final = isFinal(g), us = home ? g.homeScore : g.awayScore, them = home ? g.awayScore : g.homeScore;
    return { id: g.id, date: g.date, phase: g.phase, home: home, neutral: !!g.neutral, opponentId: opp, opponent: s.teams[opp] || null,
      final: final, status: g.status, us: final ? us : null, them: final ? them : null, won: final ? us > them : null, ot: g.ot || 0,
      attendance: typeof g.attendance === 'number' ? g.attendance : null, seriesId: g.seriesId || null, gameNumber: g.gameNumber || null };
  }

  /* --- season overview ------------------------------------------------------------------- */

  function overview(save, teamId, Y) {
    var D = deps(), s = seasonOf(save, Y);
    if (!s || !s.teams || !s.teams[teamId]) return null;
    var row = D.TH.seasonRow(save, teamId, Y), years = D.TH.seasonYears(save, teamId), i = years.indexOf(Y);
    var st = D.Standings.compute(save, Y), lv = leagueValues(save, Y), mine = lv[teamId] || {};
    var ranks = {};
    Object.keys(BETTER).forEach(function (k) { var vals = {}; Object.keys(lv).forEach(function (id) { vals[id] = lv[id][k]; }); ranks[k] = rankOf(vals, teamId, BETTER[k]); });
    var w = windowOf(s), current = Y === save.calendar.seasonYear;
    var t = teamById(save, teamId), snap = s.teams[teamId];
    var arena = snap.arena || (current && t && t.arena && t.arena.name ? { name: t.arena.name, capacity: t.arena.capacity || null } : null);
    var owner = (save.owners || []).filter(function (o) { return o.teamId === teamId; })[0];
    var aw = save.awards && save.awards.seasons && save.awards.seasons[Y], proj = aw && aw.expected && aw.expected[teamId];
    var fin = finances(save, teamId, Y), att = attendance(save, teamId, Y);
    var games = (s.games || []).filter(function (g) { return g.homeId === teamId || g.awayId === teamId; }).slice().sort(byDate);
    var last = null, next = null;
    if (current) {
      games.forEach(function (g) { if (isFinal(g)) last = g; });
      next = games.filter(function (g) { return g.status === 'scheduled' || g.status === 'in-progress'; })[0] || null;
    }
    return {
      seasonYear: Y, label: label(Y), identity: snap, current: current, row: row,
      prev: i > 0 ? years[i - 1] : null, next: i >= 0 && i < years.length - 1 ? years[i + 1] : null,
      teams: Object.keys(st.teams).length, values: mine, ranks: ranks,
      leagueRank: ranks.pct,
      coaches: coachRecords(save, teamId, Y, coachStints(save, teamId, w)),
      gms: row.gms, owner: owner ? { name: owner.name, title: owner.title || null } : null,
      projection: proj ? { wins: proj.wins, winPct: proj.winPct, from: aw.expectedFrom || null } : null,
      arena: arena, attendance: att, finance: fin, result: row.result,
      lastGame: last ? gameRow(save, teamId, last) : null, nextGame: next ? gameRow(save, teamId, next) : null
    };
  }

  function finances(save, teamId, Y) {
    var t = save.finances && save.finances.teams && save.finances.teams[teamId];
    return t && t.seasons && t.seasons[Y] ? t.seasons[Y] : null;
  }
  // Regular-season home attendance: total, average and the league rank by average
  function attendance(save, teamId, Y) {
    var teams = save.finances && save.finances.teams || {}, avg = {};
    Object.keys(teams).forEach(function (id) { var r = teams[id].seasons && teams[id].seasons[Y]; avg[id] = r && r.homeGames ? r.attendance / r.homeGames : null; });
    var r = finances(save, teamId, Y);
    if (!r || !r.homeGames) return null;
    return { total: r.attendance, games: r.homeGames, average: r.attendance / r.homeGames, rank: rankOf(avg, teamId, 'high'),
      teams: Object.keys(avg).filter(function (k) { return avg[k] != null; }).length, partial: !r.closed };
  }

  /* --- roster ------------------------------------------------------------------------------ */

  var STAY = { 're-signed': 1, 'guarantee-activated': 1, 'team-option-exercised': 1, 'player-option-exercised': 1, 'team-option-declined': 1, 'player-option-declined': 1 };
  var stintCache = { key: null, value: null };
  function stints(save) {
    var items = save.transactions && save.transactions.items || [];
    var key = save.id + ':' + items.length + ':' + (items.length ? items[items.length - 1].id : '');
    if (stintCache.key === key) return stintCache.value;
    var list = items.filter(function (t) { return !t.preDynasty && t.date; }).slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.seq || 0) - (b.seq || 0);
    });
    var out = {}, seen = {};
    function open(m, tid, from) { var L = m[tid] = m[tid] || []; if (!(L.length && L[L.length - 1].to === undefined)) L.push({ from: from, to: undefined }); }
    function close(m, tid, date) { var L = m[tid]; if (L && L.length && L[L.length - 1].to === undefined) L[L.length - 1].to = date; }
    function closeAll(m, date, except) { Object.keys(m).forEach(function (tid) { if (tid !== except) close(m, tid, date); }); }
    list.forEach(function (t) {
      var moves = (t.type === 'trade' && Array.isArray(t.assets)) ? t.assets.filter(function (a) { return a.kind === 'player'; }) : null;
      t.playerIds.forEach(function (pid) {
        var m = out[pid] = out[pid] || {};
        var mv = moves ? moves.filter(function (a) { return a.playerId === pid; })[0] : null;
        var from = mv ? [mv.from] : (t.fromTeamIds || []), to = mv ? [mv.to] : (t.toTeamIds || []);
        if (!seen[pid]) {                       // was he already with a team when the league began?
          seen[pid] = true;
          var startTeam = from.length ? from[0] : STAY[t.type] && to.length ? to[0] : null;
          if (startTeam) open(m, startTeam, null);
        }
        if (STAY[t.type]) { to.forEach(function (tid) { closeAll(m, t.date, tid); open(m, tid, t.date); }); return; }   // reopens after a same-day expiry
        from.forEach(function (tid) { close(m, tid, t.date); });
        if (t.type === 'retired') closeAll(m, t.date, null);
        to.forEach(function (tid) { closeAll(m, t.date, tid); open(m, tid, t.date); });
      });
    });
    // Players with no transactions: on their current team since the league began
    (save.players || []).forEach(function (p) { if (!out[p.id] && p.teamId) { out[p.id] = {}; open(out[p.id], p.teamId, null); } });
    Object.keys(out).forEach(function (pid) { Object.keys(out[pid]).forEach(function (tid) { out[pid][tid].forEach(function (x) { if (x.to === undefined) x.to = null; }); }); });
    stintCache = { key: key, value: out };
    return out;
  }

  function findPlayer(save, pid) {
    var pools = [save.players, save.freeAgents, save.retiredPlayers];
    for (var i = 0; i < pools.length; i++) { var p = (pools[i] || []).filter(function (x) { return x.id === pid; })[0]; if (p) return p; }
    return null;
  }

  function roster(save, teamId, Y) {
    var D = deps(), s = seasonOf(save, Y);
    if (!s) return [];
    var w = windowOf(s), current = Y === save.calendar.seasonYear, st = stints(save), ids = {};
    Object.keys(st).forEach(function (pid) {
      var L = st[pid][teamId];
      if (L && L.some(function (x) { return overlaps(x.from, x.to, w); })) ids[pid] = { stints: L.filter(function (x) { return overlaps(x.from, x.to, w); }) };
    });
    // Games played for the franchise that season, by competition (career stats)
    var cs = save.careerStats && save.careerStats.players || {}, gp = {};
    Object.keys(cs).forEach(function (pid) {
      cs[pid].forEach(function (x) {
        if (x.seasonYear !== Y || x.teamId !== teamId || !(x.g > 0)) return;
        var g = gp[pid] = gp[pid] || { regular: 0, playoffs: 0, preseason: 0, total: 0, gs: 0, mp: 0 };
        g[x.competition] = (g[x.competition] || 0) + x.g; if (x.competition !== 'preseason') { g.total += x.g; g.gs += x.gs || 0; g.mp += x.mp || 0; }
        if (!ids[pid]) ids[pid] = { stints: [] };
      });
    });
    var snap = (save.rosterHistory || []).filter(function (h) { return h.seasonYear === Y; })[0];
    var snapById = {};
    if (snap) snap.players.forEach(function (p) { snapById[p.id] = p; });
    var I = D.Identity;
    return Object.keys(ids).map(function (pid) {
      var sp = snapById[pid], live = findPlayer(save, pid), p = current ? live : (sp || live);
      if (!p) return null;
      var ratings = current && live ? 'current' : sp ? 'snapshot' : null;
      var L = ids[pid].stints, joined = L.some(function (x) { return x.from && w.start && x.from > w.start; });
      var left = !L.some(function (x) { return x.to == null || !w.end || x.to >= w.end; }) && L.length > 0;
      var g = gp[pid] || null;
      return {
        id: pid, name: I && I.fullName ? I.fullName(p) : [p.firstName, p.lastName].join(' '), player: p, portrait: p.portrait || null,
        jersey: (current ? live && live.teamId === teamId : sp && sp.teamId === teamId) ? (p.jerseyNumber == null ? null : p.jerseyNumber) : null,
        position: p.position || null, age: ratings ? p.age : null, heightIn: p.heightIn || null, weightLb: p.weightLb || null,
        nationality: p.nationality || null, college: p.college || null, pathway: p.pathway || null,
        experience: ratings ? (p.experience == null ? null : p.experience) : null,
        overall: ratings ? p.overall : null, potential: ratings ? p.potential : null, ratingSource: ratings,
        games: g ? g.total : 0, starts: g ? g.gs : 0, regular: g ? g.regular || 0 : 0, postseason: g ? g.playoffs || 0 : 0,
        played: !!(g && g.total > 0), joined: joined, left: left, retired: !!(save.retiredPlayers || []).some(function (x) { return x.id === pid; })
      };
    }).filter(Boolean).sort(function (a, b) { return (b.games - a.games) || (b.starts - a.starts) || a.name.localeCompare(b.name); });
  }

  /* --- player statistics ---------------------------------------------------------------- */

  // HDLeagueStats column → HDCareerStats.leagueLeaders key, by table
  var LEAD = {
    perGame: { pts: 'pg.pts', reb: 'pg.trb', ast: 'pg.ast', stl: 'pg.stl', blk: 'pg.blk', fgm: 'pg.fg', fga: 'pg.fga', tpm: 'pg.tp', tpa: 'pg.tpa', ftm: 'pg.ft', fta: 'pg.fta', oreb: 'pg.orb', dreb: 'pg.drb', min: 'pg.mp' },
    totals: { pts: 'tot.pts', reb: 'tot.trb', ast: 'tot.ast', stl: 'tot.stl', blk: 'tot.blk', fgm: 'tot.fg', fga: 'tot.fga', tpm: 'tot.tp', tpa: 'tot.tpa', ftm: 'tot.ft', fta: 'tot.fta', oreb: 'tot.orb', dreb: 'tot.drb', min: 'tot.mp' },
    pct: { fgPct: 'pct.fg', tpPct: 'pct.tp', ftPct: 'pct.ft', twoPct: 'pct.twoP' },
    advanced: { per: 'adv.per', ts: 'adv.ts', efg: 'pct.efg', orebPct: 'adv.orbPct', drebPct: 'adv.drbPct', rebPct: 'adv.trbPct', astPct: 'adv.astPct', stlPct: 'adv.stlPct',
      blkPct: 'adv.blkPct', usg: 'adv.usgPct', ows: 'adv.ows', dws: 'adv.dws', ws: 'adv.ws', ws48: 'adv.ws48', obpm: 'adv.obpm', dbpm: 'adv.dbpm', bpm: 'adv.bpm', vorp: 'adv.vorp' }
  };
  var TABLES = { perGame: ['traditional', 'perGame'], totals: ['traditional', 'totals'], per36: ['traditional', 'per36'], advanced: ['advanced', 'totals'] };

  function playerStats(save, teamId, Y, type, table) {
    var D = deps(), spec = TABLES[table] || TABLES.perGame;
    var res = D.LS.table(save, { view: 'players', category: spec[0], mode: spec[1], year: Y, type: type, team: teamId, sort: { key: table === 'advanced' ? 'min' : 'min', dir: 'desc' } });
    var comp = type === 'regular' ? 'regular' : type === 'playoffs' ? 'playoffs' : null;
    var leaders = comp ? D.CS.leagueLeaders(save, Y, comp) : {};
    var map = Object.assign({}, table === 'perGame' ? LEAD.perGame : table === 'totals' ? LEAD.totals : {}, table === 'advanced' ? LEAD.advanced : LEAD.pct);
    // Whole season with this franchise only (in this competition), else the split isn't the leading number
    var cs = save.careerStats && save.careerStats.players || {}, csComp = type === 'play-in' ? 'playoffs' : type;
    res.rows.forEach(function (r) {
      var lines = (cs[r.id] || []).filter(function (x) { return x.seasonYear === Y && x.competition === csComp && x.g > 0; });
      var only = lines.length > 0 && lines.every(function (x) { return x.teamId === teamId; });
      r.leads = {};
      if (!only) return;
      Object.keys(map).forEach(function (col) { var k = map[col]; if (leaders[k] && leaders[k].indexOf(r.id) !== -1) r.leads[col] = true; });
    });
    return res;
  }

  function gameHighs(save, teamId, Y, comp) {
    var D = deps(), GH = D.GH, store = save.gameHighs && save.gameHighs.players || {}, s = seasonOf(save, Y), out = [];
    var gamesById = {};
    if (s) s.games.forEach(function (g) { gamesById[g.id] = g; });
    var key = Y + '|' + comp, I = D.Identity;
    Object.keys(store).forEach(function (pid) {
      var rec = store[pid][key];
      if (!rec || (rec.t || []).indexOf(teamId) === -1) return;
      var others = (rec.t || []).filter(function (x) { return x !== teamId; }), mine = (stints(save)[pid] || {})[teamId] || [];
      var cells = {}, any = false;
      GH.STATS.forEach(function (st) {
        var h = rec.h && rec.h[st[0]];
        if (!h) { cells[st[0]] = null; return; }
        var ids = h.slice(2).map(function (x) { return x.charAt(0) === 'g' && x.indexOf('-') !== -1 ? x : 'g' + Y + '-' + x; });
        // a game of this franchise that isn't against one of his other teams that season
        var here = ids.filter(function (id) {
          var g = gamesById[id];
          if (!g || (g.homeId !== teamId && g.awayId !== teamId)) return false;
          if (others.indexOf(g.homeId) === -1 && others.indexOf(g.awayId) === -1) return true;
          // against one of his other teams that season: the date decides which side he was on
          return mine.some(function (x) { return (x.from == null || x.from <= g.date) && (x.to == null || g.date < x.to); });
        });
        cells[st[0]] = others.length && !here.length ? { value: null, other: true } : { value: h[0], count: h[1], gameIds: here.length ? here : ids };
        any = true;
      });
      if (!any) return;
      var p = findPlayer(save, pid);
      out.push({ id: pid, name: p ? (I && I.fullName ? I.fullName(p) : [p.firstName, p.lastName].join(' ')) : 'Unknown player', games: rec.g || 0, traded: others.length > 0, cells: cells });
    });
    return out.sort(function (a, b) { return ((b.cells.pts && b.cells.pts.value) || 0) - ((a.cells.pts && a.cells.pts.value) || 0) || a.name.localeCompare(b.name); });
  }

  /* --- team statistics ------------------------------------------------------------------ */

  // Weighted league averages: percentages by their attempts, ratings by possessions, the rest by games
  var WEIGHT = { fgPct: 'fga', tpPct: 'tpa', twoPct: 'twoPa', ftPct: 'fta', oppFgPct: 'oppFga', oppTpPct: 'oppTpa', oppTwoPct: 'oppTwoPa', oppFtPct: 'oppFta', winPct: 'gp' };
  function teamStats(save, teamId, Y, type, category) {
    var D = deps(), mode = 'perGame';
    var res = D.LS.table(save, { view: 'teams', category: category, mode: mode, year: Y, type: type });
    var tot = category === 'advanced' ? null : D.LS.table(save, { view: 'teams', category: category, mode: 'totals', year: Y, type: type });
    var totById = {}; if (tot) tot.rows.forEach(function (r) { totById[r.id] = r.v; });
    var mine = res.rows.filter(function (r) { return r.id === teamId; })[0] || null;
    var ranks = {}, league = {}, cols = res.columns;
    cols.forEach(function (c) {
      var vals = {}; res.rows.forEach(function (r) { vals[r.id] = typeof r.v[c.id] === 'number' ? r.v[c.id] : null; });
      if (mine && c.better) ranks[c.id] = rankOf(vals, teamId, c.better === 'low' ? 'low' : 'high');
      // league average
      var num = 0, den = 0;
      res.rows.forEach(function (r) {
        var v = r.v[c.id]; if (typeof v !== 'number') return;
        var wk = WEIGHT[c.id], wt = wk ? (totById[r.id] ? totById[r.id][wk] : null) : (c.id === 'offRtg' || c.id === 'defRtg' || c.id === 'netRtg' ? r.v.poss : r.v.gp);
        if (wk === 'gp') wt = r.v.gp;
        if (!(wt > 0)) return;
        num += v * wt; den += wt;
      });
      league[c.id] = den > 0 && c.fmt !== 'int' && c.id !== 'gp' && c.id !== 'w' && c.id !== 'l' ? num / den : null;
    });
    return { columns: cols, team: mine, ranks: ranks, league: league, teams: res.rows.length };
  }

  /* --- schedule, postseason, transactions -------------------------------------------------- */

  function schedule(save, teamId, Y) {
    var s = seasonOf(save, Y);
    if (!s) return [];
    var rec = { regular: [0, 0], post: [0, 0] };
    return (s.games || []).filter(function (g) { return (g.homeId === teamId || g.awayId === teamId) && g.status !== 'canceled'; })
      .slice().sort(byDate).map(function (g) {
        var r = gameRow(save, teamId, g), k = g.phase === 'regular' ? 'regular' : g.phase === 'preseason' ? null : 'post';
        if (r.final && k) { rec[k][r.won ? 0 : 1]++; r.record = rec[k][0] + '–' + rec[k][1]; } else r.record = null;
        return r;
      });
  }

  function postseason(save, teamId, Y) {
    var s = seasonOf(save, Y), D = deps();
    if (!s) return { seed: null, playIn: [], series: [] };
    var pf = (typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js')).ofSeason(s);
    var names = D.Playoffs.roundNames(pf.rounds - 1, pf.split), seed = null;
    var conf = pf.split ? s.teams[teamId] && s.teams[teamId].conference : 'league';
    if (s.postseason && s.postseason.seeds && conf && s.postseason.seeds[conf]) { var i = s.postseason.seeds[conf].indexOf(teamId); seed = i === -1 ? null : i + 1; }
    var games = {}; (s.games || []).forEach(function (g) { if (g.seriesId) (games[g.seriesId] = games[g.seriesId] || []).push(g); });
    var all = (s.series || []).filter(function (x) { return x.topId === teamId || x.bottomId === teamId; }).map(function (x) {
      var top = x.topId === teamId, opp = top ? x.bottomId : x.topId;
      return { id: x.id, round: x.round, name: x.round === 'play-in' ? 'Play-In: ' + x.name : x.round === 'finals' ? names[names.length - 1] : names[x.round - 1] || 'Round ' + x.round,
        seed: top ? x.topSeed : x.bottomSeed, opponentId: opp, opponent: s.teams[opp] || null, oppSeed: top ? x.bottomSeed : x.topSeed,
        w: x.wins[teamId] || 0, l: x.wins[opp] || 0, winnerId: x.winnerId, won: x.winnerId ? x.winnerId === teamId : null, length: x.length,
        games: (games[x.id] || []).filter(function (g) { return g.status !== 'canceled'; }).slice().sort(byDate).map(function (g) { return gameRow(save, teamId, g); }) };
    });
    var order = function (a, b) { return (a.games[0] ? a.games[0].date : '') < (b.games[0] ? b.games[0].date : '') ? -1 : 1; };
    return { seed: seed, playIn: all.filter(function (x) { return x.round === 'play-in'; }).sort(order), series: all.filter(function (x) { return x.round !== 'play-in'; }).sort(order) };
  }

  function transactions(save, teamId, Y) {
    var TX = deps().TX, items = save.transactions && save.transactions.items || [];
    return items.filter(function (t) { return t.seasonYear === Y && ((t.toTeamIds || []).indexOf(teamId) !== -1 || (t.fromTeamIds || []).indexOf(teamId) !== -1); })
      .slice().sort(function (a, b) { return (a.date || '') < (b.date || '') ? -1 : (a.date || '') > (b.date || '') ? 1 : (a.seq || 0) - (b.seq || 0); })
      .map(function (t) { return { tx: t, segments: TX.describe(save, t, t.playerIds[0]) }; });
  }

  return { coachStints: coachStints, coachRecords: coachRecords, windowOf: windowOf, overview: overview, roster: roster, playerStats: playerStats, gameHighs: gameHighs, teamStats: teamStats, schedule: schedule,
    postseason: postseason, transactions: transactions, finances: finances, attendance: attendance, stints: stints, TABLES: TABLES };
});
