/* ==========================================================================
   HOOPS DYNASTY — game highs (a player's best single game, by season)
   The player profile's Game Highs table. Every value is one real game's box
   score line (scripts/game-log.js): each category is tracked on its own, so a
   season's 42 points and 12 assists can come from different games. Nothing is
   estimated from averages, totals or ratings.

   League box scores are pruned after two seasons (game-log.js RETAIN), so the
   highs are kept here as games finish, with the game ids that produced them:
     save.gameHighs = {
       version: 1,
       players: { playerId: { 'season|comp': { t: [teamId…], g, h: { stat: [value, count, id…] } } } },
       leagues: { 'season|comp': { ids: { idSuffix: 1 }, lead: { stat: value } } }
     }
   comp: 'regular' | 'playoffs' (playoffs + finals) | 'playin' | 'preseason'. Each
   competition is separate: preseason and postseason games never touch the
   regular-season highs. count = games that matched the high; up to MAX_IDS of
   their ids are kept (stored without the 'g<season>-' prefix; none for a high of 0,
   which links to no game). g counts games
   played (minutes > 0, as career stats do); a DNP never counts.
   leagues[…].lead is the league's best single game per category, and ids the
   games it has seen: a leader is only "verified" once every final game of that
   season and competition has been recorded (see leagueVerified); while games of it
   remain it is the leader so far (leadSoFar).

   recordGame(save, rec) runs from HDGameSim.finish for every completed game
   (Simulate, Watch Live, Simulate to End, Advance Day); backfill(save) fills
   the store once from the box scores a save still keeps (schema 26).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./game-log.js') : root.HDGameLog, node ? require('./season.js') : root.HDSeason);
  if (node) module.exports = api;
  else root.HDGameHighs = api;
})(typeof self !== 'undefined' ? self : this, function (Log, Season) {
  'use strict';

  var VERSION = 1;
  var MAX_IDS = 10;
  // [key, label, title]
  var STATS = [
    ['mp', 'MP', 'Minutes Played'], ['fg', 'FG', 'Field Goals Made'], ['fga', 'FGA', 'Field Goals Attempted'],
    ['tp', '3P', 'Three-Pointers Made'], ['tpa', '3PA', 'Three-Pointers Attempted'],
    ['two', '2P', 'Two-Pointers Made'], ['twoa', '2PA', 'Two-Pointers Attempted'],
    ['ft', 'FT', 'Free Throws Made'], ['fta', 'FTA', 'Free Throws Attempted'],
    ['orb', 'ORB', 'Offensive Rebounds'], ['drb', 'DRB', 'Defensive Rebounds'], ['trb', 'TRB', 'Total Rebounds'],
    ['ast', 'AST', 'Assists'], ['stl', 'STL', 'Steals'], ['blk', 'BLK', 'Blocks'], ['tov', 'TOV', 'Turnovers'],
    ['pf', 'PF', 'Personal Fouls'], ['pts', 'PTS', 'Points'], ['pm', '+/-', 'Plus/Minus']
  ];
  var KEYS = STATS.map(function (s) { return s[0]; });
  var COMPS = ['regular', 'playoffs', 'playin', 'preseason'];
  var COMP_LABELS = { regular: 'Regular Season', playoffs: 'Playoffs', playin: 'Play-In', preseason: 'Preseason' };
  var COMP_OF_PHASE = { regular: 'regular', playoffs: 'playoffs', finals: 'playoffs', 'play-in': 'playin', preseason: 'preseason' };

  function ensure(save) {
    if (!save.gameHighs || typeof save.gameHighs !== 'object') save.gameHighs = { version: VERSION, players: {}, leagues: {} };
    var h = save.gameHighs;
    if (!h.players || typeof h.players !== 'object') h.players = {};
    if (!h.leagues || typeof h.leagues !== 'object') h.leagues = {};
    return h;
  }

  function prefix(year) { return 'g' + year + '-'; }
  function shortId(id, year) { var p = prefix(year); return id.indexOf(p) === 0 ? id.slice(p.length) : id; }
  function fullId(s, year) { return s.charAt(0) === 'g' && s.indexOf('-') !== -1 ? s : prefix(year) + s; }

  // One box score line -> the values tracked (null for a DNP)
  function values(l) {
    var mp = Math.round((l.sec || 0) / 6) / 10;                 // minutes as career stats record them
    if (!l.played || !(mp > 0)) return null;
    return { mp: mp, fg: l.fg, fga: l.fga, tp: l.tp, tpa: l.tpa, two: l.fg - l.tp, twoa: l.fga - l.tpa, ft: l.ft, fta: l.fta,
      orb: l.orb, drb: l.drb, trb: l.orb + l.drb, ast: l.ast, stl: l.stl, blk: l.blk, tov: l.tov, pf: l.pf,
      pts: 2 * (l.fg - l.tp) + 3 * l.tp + l.ft, pm: l.pm };
  }
  function better(cur, v) { return cur == null || v > cur[0] ? 1 : v === cur[0] ? 0 : -1; }

  /**
   * Record one completed game (a game-log record). Idempotent per game id.
   * @returns { recorded: bool, reason? }
   */
  function recordGame(save, rec) {
    if (!rec || typeof rec.id !== 'string' || !Number.isInteger(rec.seasonYear)) return { recorded: false, reason: 'missing game' };
    var comp = COMP_OF_PHASE[rec.phase];
    if (!comp) return { recorded: false, reason: 'not tracked' };      // All-Star and other exhibitions
    var h = ensure(save), year = rec.seasonYear, key = year + '|' + comp, sid = shortId(rec.id, year);
    var lg = h.leagues[key] || (h.leagues[key] = { ids: {}, lead: {} });
    if (lg.ids[sid]) return { recorded: false, reason: 'already recorded' };
    var sides;
    try { sides = Log.box(rec); } catch (e) { return { recorded: false, reason: 'no box score' }; }
    sides.forEach(function (side, t) {
      var teamId = rec.teams[t].id;
      side.lines.forEach(function (l) {
        var v = values(l);
        if (!v || !l.playerId) return;
        var pl = h.players[l.playerId] || (h.players[l.playerId] = {});
        var s = pl[key] || (pl[key] = { t: [], g: 0, h: {} });
        if (s.t.indexOf(teamId) === -1) s.t.push(teamId);
        s.g += 1;
        KEYS.forEach(function (k) {
          var x = v[k];
          if (typeof x !== 'number' || !isFinite(x)) return;
          var cur = s.h[k], b = better(cur, x), keep = x > 0 || k === 'pm';   // a high of 0 links to no game
          if (b === 1) s.h[k] = keep ? [x, 1, sid] : [x, 1];
          else if (b === 0) { cur[1] += 1; if (keep && cur.length - 2 < MAX_IDS) cur.push(sid); }
          if (lg.lead[k] == null || x > lg.lead[k]) lg.lead[k] = x;
        });
      });
    });
    lg.ids[sid] = 1;
    return { recorded: true };
  }

  // Fill the store from every box score the save still keeps (oldest first)
  function backfill(save) {
    var games = save.gameLog && save.gameLog.games ? save.gameLog.games : {};
    ensure(save);
    Object.keys(games).map(function (id) { return games[id]; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1; })
      .forEach(function (rec) { recordGame(save, rec); });
    return save.gameHighs;
  }

  // Final games of a season and competition in the schedule
  function finalGames(save, year, comp) {
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[year];
    if (!s) return null;
    return s.games.filter(function (g) { return g.status === 'final' && COMP_OF_PHASE[g.phase] === comp; }).length;
  }
  // Games of that competition still to be played (the leader can still change)
  function seasonOpen(save, year, comp) {
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[year];
    return !!s && s.games.some(function (g) { return COMP_OF_PHASE[g.phase] === comp && g.status !== 'final' && g.status !== 'canceled'; });
  }
  // The league's best game is only known once every final game was recorded here
  function leagueVerified(save, year, comp) {
    var lg = save.gameHighs && save.gameHighs.leagues[year + '|' + comp];
    var n = finalGames(save, year, comp);
    return !!lg && n != null && n > 0 && Object.keys(lg.ids).length === n;
  }

  function age(save, player, year) {
    var list = save.careerStats && save.careerStats.players && save.careerStats.players[player.id] || [];
    var st = list.filter(function (s) { return s.seasonYear === year && s.age != null; })[0];
    if (st) return st.age;
    return player.birthDate && Season.ageOn ? Season.ageOn(player.birthDate, Season.isoDate(year + 1, 2, 1)) : null;
  }
  function teamAbbr(save, player, year, teamId) {
    var list = save.careerStats && save.careerStats.players && save.careerStats.players[player.id] || [];
    var st = list.filter(function (s) { return s.seasonYear === year && s.teamId === teamId; })[0];
    if (st && st.teamAbbr) return st.teamAbbr;
    var t = (save.teams || []).filter(function (x) { return x.id === teamId; })[0];
    return t ? t.abbreviation : '—';
  }
  function cell(stat, year) { return stat ? { v: stat[0], n: stat[1], ids: stat.slice(2).map(function (s) { return fullId(s, year); }) } : null; }

  // Career-stats games for a season (career stats file play-in games under playoffs)
  function csGames(save, pid, year, comp) {
    var list = save.careerStats && save.careerStats.players && save.careerStats.players[pid] || [];
    var c = comp === 'playin' ? 'playoffs' : comp;
    return list.filter(function (s) { return s.seasonYear === year && s.competition === c; }).reduce(function (a, s) { return a + s.g; }, 0);
  }

  /**
   * The profile table: one row per season and a Career row.
   * -> { comp, rows: [{ seasonYear, label, team, teams: [{ id, abbr }], age, g, cells: { stat: { v, n, ids, lead, leadSoFar } } }],
   *      career: { g, cells } | null, incomplete: [seasonLabel…], comps: [comp…] }
   */
  function playerTable(save, player, comp) {
    var store = save.gameHighs && save.gameHighs.players[player.id] || {};
    var years = Object.keys(store).filter(function (k) { return k.split('|')[1] === comp; })
      .map(function (k) { return Number(k.split('|')[0]); }).sort(function (a, b) { return a - b; });
    var verified = {};
    var rows = years.map(function (y) {
      var s = store[y + '|' + comp], lead = save.gameHighs.leagues[y + '|' + comp];
      verified[y] = leagueVerified(save, y, comp);
      var soFar = verified[y] && seasonOpen(save, y, comp);
      var cells = {};
      KEYS.forEach(function (k) {
        var c = cell(s.h[k], y);
        if (c) { c.lead = verified[y] && lead && lead.lead[k] === c.v && (c.v > 0 || k === 'pm'); c.leadSoFar = !!(c.lead && soFar); }
        cells[k] = c;
      });
      var teams = s.t.map(function (id) { return { id: id, abbr: teamAbbr(save, player, y, id) }; });
      return { seasonYear: y, label: Season.label(y), team: teams.length > 1 ? teams.length + 'TM' : (teams[0] ? teams[0].abbr : '—'),
        teams: teams, age: age(save, player, y), g: s.g, cells: cells };
    });
    var career = null;
    if (rows.length) {
      career = { g: rows.reduce(function (a, r) { return a + r.g; }, 0), cells: {} };
      KEYS.forEach(function (k) {
        var best = null;
        rows.forEach(function (r) {
          var c = r.cells[k];
          if (!c) return;
          if (!best || c.v > best.v) best = { v: c.v, n: c.n, ids: c.ids.slice() };
          else if (c.v === best.v) { best.n += c.n; best.ids = best.ids.concat(c.ids).slice(0, MAX_IDS); }
        });
        career.cells[k] = best;
      });
    }
    // seasons with games in career stats that have no stored box score here
    var csYears = {};
    ((save.careerStats && save.careerStats.players && save.careerStats.players[player.id]) || []).forEach(function (s) {
      if (s.competition === (comp === 'playin' ? 'playoffs' : comp)) csYears[s.seasonYear] = 1;
    });
    var incomplete = Object.keys(csYears).map(Number).sort(function (a, b) { return a - b; }).filter(function (y) {
      var have = store[y + '|' + comp] ? store[y + '|' + comp].g : 0;
      if (comp === 'playoffs' || comp === 'playin') {
        var other = store[y + '|' + (comp === 'playoffs' ? 'playin' : 'playoffs')];
        return have + (other ? other.g : 0) < csGames(save, player.id, y, comp);
      }
      return have < csGames(save, player.id, y, comp);
    }).map(function (y) { return Season.label(y); });
    return { comp: comp, rows: rows, career: career, incomplete: incomplete, comps: comps(save, player) };
  }

  // Competitions to offer: Regular Season and Playoffs always; Play-In / Preseason when
  // the league plays them or the player has games in them
  function comps(save, player) {
    var store = save.gameHighs && save.gameHighs.players[player.id] || {};
    var has = function (c) { return Object.keys(store).some(function (k) { return k.split('|')[1] === c; }); };
    var rules = save.league && save.league.rules || {};
    return COMPS.filter(function (c) {
      if (c === 'playin') return rules.playoffFormat === 'play-in' || has(c);
      if (c === 'preseason') return rules.enablePreseason === 'on' || has(c);
      return true;
    });
  }

  // A game's facts for a tooltip, from the schedule (kept for every season)
  function gameInfo(save, gameId) {
    var y = Number(String(gameId).slice(1, 5));
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[y];
    var g = s ? s.games.filter(function (x) { return x.id === gameId; })[0] : null;
    if (!g) return null;
    return { id: g.id, date: g.date, awayId: g.awayId, homeId: g.homeId, awayScore: g.awayScore, homeScore: g.homeScore,
      ot: g.ot || 0, boxScore: !!(save.gameLog && save.gameLog.games && save.gameLog.games[g.id]) };
  }

  return { VERSION: VERSION, MAX_IDS: MAX_IDS, STATS: STATS, COMPS: COMPS, COMP_LABELS: COMP_LABELS, COMP_OF_PHASE: COMP_OF_PHASE,
    ensure: ensure, values: values, recordGame: recordGame, backfill: backfill, leagueVerified: leagueVerified, seasonOpen: seasonOpen,
    playerTable: playerTable, comps: comps, gameInfo: gameInfo };
});
