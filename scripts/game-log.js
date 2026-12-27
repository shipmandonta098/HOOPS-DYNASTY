/* ==========================================================================
   HOOPS DYNASTY — game log (played games: box scores + play-by-play)
   save.gameLog = { version, games: { gameId: record }, live: { gameId: engine state } }

   A record is the permanent result of one engine run, packed to keep saves
   small: box score lines are number arrays and events are arrays in a fixed
   field order with coded types. The same events drive the live feed, the
   historical play-by-play, the box score and the team stats.

   Play-by-play is stored as the game's pregame snapshot (~7 KB, versus
   ~40 KB of events): the engine is deterministic, so replaying the
   snapshot rebuilds the exact events. The replay is verified against the
   stored final score and box score; if a future engine version can't
   reproduce it, the play-by-play is reported unavailable (never wrong).

   Retention (sizes): every game keeps its box score; the replay snapshot
   is kept for the user's games, games the user simulated or watched, the
   postseason and the last few days league-wide. Older league games keep
   their box score only ("play-by-play unavailable").
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () { return node ? require('./game-engine.js') : root.HDEngine; },
    function () { return node ? require('./shot-quality.js') : root.HDShotQuality; },
    function () { return node ? require('./defense-actions.js') : root.HDDefense; });
  if (node) module.exports = api;
  else root.HDGameLog = api;
})(typeof self !== 'undefined' ? self : this, function (Engine, ShotQuality, Defense) {
  'use strict';

  var VERSION = 1;
  var RETAIN = { leagueDays: 3, seasons: 2 };

  var FIELDS = ['s', 't', 'p', 'c', 'sc', 'pos', 'tm', 'p1', 'p2', 'st', 'z', 'd', 'x', 'y', 'r', 'pts', 'a', 'h', 'v', 'v2', 'k', 'df', 'mm'];   // append only (df / mm: engine version 8)
  var TYPES = ['gameStart', 'periodStart', 'otStart', 'jumpBall', 'shot', 'shotFouled', 'ft', 'reb', 'teamReb', 'tov', 'steal', 'block',
    'foul', 'foulOut', 'sub', 'timeout', 'periodEnd', 'gameEnd', 'defl', 'loose', 'switch', 'react', 'tech', 'eject', 'injury'];   // append only (packed as indexes; tech / eject: engine version 10; injury: 14)
  var ZONES = ['rim', 'close', 'mid', 'long', 'corner3', 'three', 'deep3', 'heave'];
  var SHOTS = ['layup', 'driving layup', 'reverse layup', 'finger roll layup', 'tip shot', 'standing dunk', 'driving dunk', 'alley-oop dunk',
    'alley-oop layup', 'putback dunk', 'putback layup', 'fast-break dunk', 'fast-break layup', 'driving floater', 'hook shot', 'post hook',
    'turnaround jump shot', 'jump shot', 'pull-up jump shot', 'catch-and-shoot jumper', 'stepback jumper', 'fadeaway jumper', 'running jumper',
    'off-screen jumper', 'contested jump shot', 'three-point jump shot', 'catch-and-shoot three-pointer', 'pull-up three-pointer',
    'stepback three-pointer', 'contested three-pointer', 'corner three-pointer', 'deep three-pointer', 'half-court heave', 'full-court heave'];
  var BOX = ['sec', 'pts', 'fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pm'];

  function ensure(save) {
    if (!save.gameLog || typeof save.gameLog.games !== 'object') save.gameLog = { version: VERSION, games: {}, live: {} };
    if (!save.gameLog.live) save.gameLog.live = {};
    return save.gameLog;
  }

  /* --- packing ------------------------------------------------------------------- */

  function codeKey(k) { if (k == null) return null; var p = String(k).split(':'); return Number(p[0]) * 100 + Number(p[1]); }
  function decodeKey(n) { return n == null ? null : Math.floor(n / 100) + ':' + (n % 100); }
  function idx(list, v) { var i = list.indexOf(v); return i === -1 ? v : i; }      // unknown values stay as text

  function packEvent(e) {
    var row = FIELDS.map(function (f) {
      var v = e[f];
      if (v === undefined || v === '') return null;
      if (f === 't') return idx(TYPES, v);
      if (f === 'z') return idx(ZONES, v);
      if (f === 'st') return idx(SHOTS, v);
      if (f === 'p1' || f === 'p2') return codeKey(v);
      if (f === 'k' && typeof v === 'string' && v.indexOf(':') !== -1 && /^\d+:\d+$/.test(v)) return 'P' + codeKey(v);
      return v;
    });
    while (row.length && row[row.length - 1] === null) row.pop();
    return row;
  }
  function unpackEvent(row) {
    var e = {};
    FIELDS.forEach(function (f, i) {
      var v = row[i];
      if (v === undefined || v === null) return;
      if (f === 't') v = typeof v === 'number' ? TYPES[v] : v;
      else if (f === 'z') v = typeof v === 'number' ? ZONES[v] : v;
      else if (f === 'st') v = typeof v === 'number' ? SHOTS[v] : v;
      else if (f === 'p1' || f === 'p2') v = decodeKey(v);
      else if (f === 'k' && typeof v === 'string' && /^P\d+$/.test(v)) v = decodeKey(Number(v.slice(1)));
      e[f] = v;
    });
    return e;
  }

  /** Permanent record from a finished engine state. */
  function pack(st, opts) {
    opts = opts || {};
    var x = st.extra, SQ = ShotQuality(), sq = SQ && SQ.tally ? SQ.tally(st.events) : null, DF = Defense(), dt = DF && DF.tally ? DF.tally(st.events, st.v) : null;
    return {
      id: st.gameId, v: st.v, seasonYear: st.seasonYear, phase: st.phase, date: st.date,
      score: st.score.slice(), periods: st.periodScores.map(function (l) { return l.map(function (v) { return v || 0; }); }),
      ot: Math.max(0, st.period - st.rules.periods),
      rules: { periods: st.rules.periods, periodSec: st.rules.periodSec, otSec: st.rules.otSec, foulLimit: st.rules.foulLimit },
      teams: st.teams.map(function (t) {
        return { id: t.id, abbr: t.abbr, name: t.name, players: t.players.map(function (p) { return [p.id, p.short, p.pos, p.starter ? 1 : 0]; }) };
      }),
      box: st.stats.map(function (side, t) {
        // DNP lines are stored as null
        return side.map(function (s, i) { return st.played[t][i] ? BOX.map(function (k) { return k === 'sec' ? Math.round(s.sec * 10) / 10 : s[k]; }).concat([st.out[t][i] ? 1 : 0])
          .concat(s.defl != null ? [s.defl] : []).concat(s.tf != null ? [s.tf] : []).concat(st.injured ? [st.injured[t][i] || 0] : []) : null; });
        // [BOX.length + 1]: deflections (engine version 6+), [BOX.length + 2]: technicals (version 10+), [BOX.length + 3]: injury code or 0 (version 14+)
      }),
      extra: Object.assign({ paint: x.paint, fastBreak: x.fastBreak, second: x.second, bench: x.bench, offTO: x.offTO, largest: x.largest, leadChanges: x.leadChanges, ties: x.ties, teamReb: x.teamReb },
        st.coachTech ? { coachTech: st.coachTech.slice() } : {},         // coach technicals: engine version 10+
        sq ? { sq: sq } : {},                                            // shot defense tallies: engine version 23+ (scripts/shot-quality.js)
        dt ? { dt: dt } : {}),                                           // defensive tracking: engine version 24+ (scripts/defense-actions.js tally)
      manual: !!opts.manual,
      seed: st.snapshot || null
    };
  }

  /* --- reading -------------------------------------------------------------------- */

  function get(save, gameId) { var l = save.gameLog; return l && l.games[gameId] || null; }
  // Events of a finished game: replayed from its snapshot and verified
  var cache = { id: null, ev: null };
  function events(rec) {
    if (!rec) return null;
    if (rec.pbp) return rec.pbp.map(unpackEvent);
    if (!rec.seed || !Engine()) return null;
    if (cache.id === rec.id + ':' + rec.score.join('-')) return cache.ev;
    var E = Engine(), st = E.restore(JSON.parse(JSON.stringify(rec.seed)));
    E.run(st, 'end');
    if (st.score[0] !== rec.score[0] || st.score[1] !== rec.score[1] ||
      JSON.stringify(st.stats.map(function (side) { return side.map(function (x) { return x.pts; }); })) !== JSON.stringify(rec.box.map(function (side) { return side.map(function (r) { return r ? r[1] : 0; }); }))) return null;
    cache = { id: rec.id + ':' + rec.score.join('-'), ev: st.events };
    return st.events;
  }
  function hasPlayByPlay(save, gameId) { var r = get(save, gameId); return !!(r && (r.pbp || r.seed)); }

  /** Box score in the engine's box() shape (from a record). */
  function box(rec) {
    return rec.teams.map(function (team, t) {
      var lines = team.players.map(function (p, i) {
        var row = rec.box[t][i], l = { playerId: p[0], short: p[1], pos: p[2], starter: !!p[3], name: p[4] || p[1] };
        BOX.forEach(function (k, j) { l[k] = row ? row[j] : 0; });
        l.played = !!row; l.dnp = !row; l.out = !!(row && row[BOX.length]);
        l.defl = row && row.length > BOX.length + 1 ? row[BOX.length + 1] : null;     // older games: not counted
        l.tf = row && row.length > BOX.length + 2 ? row[BOX.length + 2] : null;       // technicals (engine version 10+); older games: not tracked
        l.inj = row && row.length > BOX.length + 3 && row[BOX.length + 3] ? row[BOX.length + 3] : null;   // left the game injured (engine version 14+)
        l.min = l.sec / 60; l.reb = l.orb + l.drb;
        return l;
      });
      return { teamId: team.id, abbr: team.abbr, name: team.name, lines: lines, totals: totals(lines, rec.extra, t), periods: rec.periods[t] };
    });
  }
  function totals(lines, x, t) {
    var tot = { pts: 0, fg: 0, fga: 0, tp: 0, tpa: 0, ft: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, sec: 0 };
    lines.forEach(function (l) { Object.keys(tot).forEach(function (k) { tot[k] += l[k]; }); });
    tot.reb = tot.orb + tot.drb;
    tot.defl = lines.some(function (l) { return l.defl != null; }) ? lines.reduce(function (a, l) { return a + (l.defl || 0); }, 0) : null;
    if (x) {
      tot.teamReb = x.teamReb[t]; tot.paint = x.paint[t]; tot.fastBreak = x.fastBreak[t]; tot.second = x.second[t];
      tot.bench = x.bench[t]; tot.offTO = x.offTO[t]; tot.largestLead = x.largest[t];
      tot.coachTech = x.coachTech ? x.coachTech[t] : null;
      tot.sqAllowed = x.sq ? x.sq[t] : null;                       // the opponent's attempts / makes by contest level (version 23+)
      tot.dt = x.dt ? x.dt.t[t] : null;                            // defensive tracking counts (HDDefense.STAT_KEYS; version 24+)
    }
    return tot;
  }

  /** Career-stats lines (D.recordGame format) from a record. */
  function statLines(rec, t) {
    return box(rec)[t].lines.map(function (l) {
      return { playerId: l.playerId, started: l.starter && l.played, mp: Math.round(l.sec / 6) / 10, fg: l.fg, fga: l.fga, tp: l.tp, tpa: l.tpa,
        ft: l.ft, fta: l.fta, orb: l.orb, drb: l.drb, ast: l.ast, stl: l.stl, blk: l.blk, tov: l.tov, pf: l.pf, tf: l.tf };
    });
  }

  /* --- storing -------------------------------------------------------------------- */

  function store(save, rec) {
    var l = ensure(save);
    if (l.games[rec.id]) return false;                       // never overwrite a result
    l.games[rec.id] = rec;
    delete l.live[rec.id];
    return true;
  }

  function saveLive(save, st) { ensure(save).live[st.gameId] = st; }
  function live(save, gameId) { var l = save.gameLog; return l && l.live[gameId] || null; }
  function clearLive(save, gameId) { if (save.gameLog) delete save.gameLog.live[gameId]; }

  // Drop old play-by-play (and very old league box scores) to keep saves small
  function prune(save, today) {
    var l = ensure(save);
    var user = save.userTeamId, year = save.calendar.seasonYear;
    var cutoff = today ? addDays(today, -RETAIN.leagueDays) : null;
    Object.keys(l.games).forEach(function (id) {
      var r = l.games[id];
      var mine = r.teams[0].id === user || r.teams[1].id === user;
      var post = r.phase !== 'regular' && r.phase !== 'preseason';
      if (r.seed && !mine && !r.manual && !post && cutoff && r.date < cutoff) r.seed = null;
      if (r.seed && r.seasonYear < year - 1) r.seed = null;
      if (!mine && !post && r.seasonYear <= year - RETAIN.seasons) delete l.games[id];
    });
  }
  function addDays(iso, n) {
    var p = iso.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
    return d.toISOString().slice(0, 10);
  }

  return { VERSION: VERSION, RETAIN: RETAIN, FIELDS: FIELDS, TYPES: TYPES, ZONES: ZONES, SHOTS: SHOTS,
    ensure: ensure, pack: pack, packEvent: packEvent, unpackEvent: unpackEvent, get: get, events: events, hasPlayByPlay: hasPlayByPlay,
    box: box, statLines: statLines, store: store, saveLive: saveLive, live: live, clearLive: clearLive, prune: prune };
});
