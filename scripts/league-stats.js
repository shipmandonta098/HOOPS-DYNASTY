/* ==========================================================================
   HOOPS DYNASTY — league statistics database (Stats section model)
   League-wide player, team and five-man lineup statistics by season and
   season type, for the Stats section (scripts/stats-ui.js). No DOM.

   DATA (save.leagueStats)
     { version, seasons: { [seasonYear]: { [type]: Bucket } } }
     type: 'regular' | 'play-in' | 'playoffs' | 'preseason'
           (player profiles count the Play-In inside Playoffs; here it's separate)
     Bucket = {
       c:   career-stats-shaped box totals { games, players, teams, leagues, awards }
            recorded by HDCareerStats.recordGame, so every formula (shooting,
            PER, team-context rates, possessions) is the one player profiles use.
            Inside the 'play-in' bucket records carry competition 'playoffs'.
       pm:  { 'playerId|teamId': [games, plusMinus] }      box-score +/-
       wl:  { teamId: [wins, losses] }
       on:  { 'playerId|teamId': OnRec }   team / opponent production while the player is on the court
       lu:  { 'teamId|id,id,id,id,id': OnRec }   every five-man unit that actually played
       onGames: { teamId: games with on-court tracking }
       ex:  { games, paint, fastBreak }   both teams' points in the paint / fast-break points, summed
            over the games whose box score has them (schema 40; earlier games: from the box
            scores the game log still kept, so ex.games can be fewer than the bucket's games)
       sq:  { teamId: [games, ...24 counts] }   shot defense (schema 75): the opponent's field-goal
            attempts / makes by shot group and contest level (HDShotQuality.tally layout), from
            the game records' extra.sq (engine version 23+); games before it have none, so
            games here can be fewer than the team's games
       dt:  { p: { 'playerId|teamId': [games, seconds, ...counts] }, t: { teamId: [games, ...counts] } }
            defensive tracking (schema 76; counts in HDDefense.STAT_KEYS order: deflections, contests,
            shots defended and made, steals, charges drawn, blocks, help rotations, closeouts,
            breakdowns), from the game records' extra.dt (engine version 24+); a player's games and
            seconds are the tracked games' only
     }
     OnRec = [games, seconds, poss, oppPoss, ...team ON_COUNT, ...opponent ON_COUNT]
     ON_COUNT = fg fga tp tpa ft fta orb drb ast stl blk tov pf pts

   Every completed game is recorded once (bucket.c.games guards it), from
   HDGameSim.finish(): box totals from the stored box score, and on-court /
   lineup totals from the engine's events. The event replay is checked
   against the box score (every player's line, +/- and the final score);
   a game that doesn't reconcile records no on-court data (never wrong).

   Possessions: lineups and on-court splits count real possessions from the
   engine (a possession = the engine's possession id; an offensive rebound
   continues it). Teams use the Basketball-Reference estimate, as the GM
   Dashboard does. Team age = average player age weighted by minutes played.

   Earlier games (before this module existed) are filled in once by
   backfill(): box totals from career stats, the Play-In split from the
   stored postseason box scores, +/- from the box scores still in the game
   log, wins and losses from the schedule. On-court and lineup data only
   exist for games played since; coverage() says how many games have it.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? { cs: require('./career-stats.js'), log: require('./game-log.js'), season: require('./season.js'),
      schedule: require('./schedule.js'), identity: require('./player-identity.js'), sq: require('./shot-quality.js'), df: require('./defense-actions.js') }
      : { cs: root.HDCareerStats, log: root.HDGameLog, season: root.HDSeason, schedule: root.HDSchedule, identity: root.HDPlayerIdentity, sq: root.HDShotQuality, df: root.HDDefense };
  });
  if (node) module.exports = api;
  else root.HDLeagueStats = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var TYPES = ['regular', 'play-in', 'playoffs', 'preseason'];
  var TYPE_LABELS = { regular: 'Regular Season', 'play-in': 'Play-In', playoffs: 'Playoffs', preseason: 'Preseason' };
  var PHASE_TYPE = { preseason: 'preseason', regular: 'regular', 'play-in': 'play-in', playoffs: 'playoffs', finals: 'playoffs' };
  var ON_COUNT = ['fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pts'];
  var N = ON_COUNT.length;
  var THREE_ZONES = { corner3: 1, three: 1, deep3: 1, heave: 1 };
  var OFFENSE_EVENTS = { shot: 1, shotFouled: 1, tov: 1, adv: 1, pass: 1, inbound: 1, drive: 1, post: 1, iso: 1, reset: 1, screen: 1, use: 1 };
  var PF_FOULS_EXCLUDED = { 'excessive timeout': 1 };

  function csType(type) { return type === 'play-in' ? 'playoffs' : type; }    // competition inside the bucket's career-stats record

  /* --- storage ---------------------------------------------------------------- */

  function ensure(save) {
    if (!save.leagueStats || typeof save.leagueStats !== 'object' || typeof save.leagueStats.seasons !== 'object') {
      save.leagueStats = { version: VERSION, seasons: {} };
    }
    return save.leagueStats;
  }
  function bucket(save, year, type, create) {
    var L = ensure(save);
    var s = L.seasons[year];
    if (!s) { if (!create) return null; s = L.seasons[year] = {}; }
    var b = s[type];
    if (!b && create) b = s[type] = { c: { games: {}, players: {}, teams: {}, leagues: {}, awards: {} }, pm: {}, wl: {}, on: {}, lu: {}, onGames: {} };
    return b || null;
  }
  function newOn() { var r = [0, 0, 0, 0]; for (var i = 0; i < 2 * N; i++) r.push(0); return r; }
  function addOn(dst, src) { for (var i = 0; i < src.length; i++) dst[i] += src[i]; dst[1] = Math.round(dst[1] * 10) / 10; }   // seconds: tenths (the game clock)

  /* --- on-court tracking from engine events ---------------------------------- */

  /**
   * Replays a finished game's events. -> { ok, reason?, players: { 't:i': rec }, lineups: { 't|i,i,i,i,i': rec },
   *   box: { 't:i': individual counts }, sec: [team seconds] }   (rec in OnRec order, games = 1)
   */
  function trackEvents(st) {
    var ev = st && st.events;
    if (!Array.isArray(ev) || !ev.length || !st.teams || !st.stats) return { ok: false, reason: 'no events' };
    var on = [0, 1].map(function (t) {
      var ids = []; st.teams[t].players.forEach(function (p, i) { if (p.starter) ids.push(i); });
      return ids;
    });
    if (on[0].length !== 5 || on[1].length !== 5) return { ok: false, reason: 'starting lineups' };
    var players = {}, lineups = {}, indiv = {};
    function pRec(t, i) { var k = t + ':' + i; return players[k] || (players[k] = newOn()); }
    function luKey(t) { return t + '|' + on[t].slice().sort(function (a, b) { return a - b; }).join(','); }
    function luRec(t) { var k = luKey(t); return lineups[k] || (lineups[k] = newOn()); }
    function ind(k) { if (!indiv[k]) { indiv[k] = {}; ON_COUNT.forEach(function (f) { indiv[k][f] = 0; }); } return indiv[k]; }
    function credit(t, f, n) {          // a team-side stat while these ten are on the floor
      var j = ON_COUNT.indexOf(f);
      on[t].forEach(function (i) { pRec(t, i)[4 + j] += n; });
      on[1 - t].forEach(function (i) { pRec(1 - t, i)[4 + N + j] += n; });
      luRec(t)[4 + j] += n; luRec(1 - t)[4 + N + j] += n;
    }
    function both(f, t, k, n) { credit(t, f, n); if (k) ind(k)[f] += n; }
    var lastC = null, lastP = null, curPos = null, posTeam = null, lastOff = null, secT = [0, 0];
    [0, 1].forEach(function (t) { on[t].forEach(function (i) { pRec(t, i); }); luRec(t); });
    for (var n = 0; n < ev.length; n++) {
      var e = ev[n];
      if (e.t === 'periodStart' || e.t === 'otStart' || e.p !== lastP) { lastP = e.p; lastC = e.c; lastOff = null; }
      if (typeof e.c === 'number' && lastC != null && e.c < lastC) {
        var dt = (lastC - e.c) / 10;
        [0, 1].forEach(function (t) { on[t].forEach(function (i) { pRec(t, i)[1] += dt; }); luRec(t)[1] += dt; secT[t] += dt; });
        lastC = e.c;
      }
      // possessions: a new one starts when the other team gets the ball (or a period starts).
      // The engine's possession id also advances when the same team inbounds again
      // (a deflection out of bounds, an offensive rebound out of bounds): not a new possession.
      if (e.pos !== curPos) { curPos = e.pos; posTeam = null; }
      if (posTeam === null && OFFENSE_EVENTS[e.t] && (e.tm === 0 || e.tm === 1)) {
        posTeam = e.tm;
        if (posTeam !== lastOff) {
          on[posTeam].forEach(function (i) { pRec(posTeam, i)[2] += 1; });
          on[1 - posTeam].forEach(function (i) { pRec(1 - posTeam, i)[3] += 1; });
          luRec(posTeam)[2] += 1; luRec(1 - posTeam)[3] += 1;
        }
        lastOff = posTeam;
      }
      var t = e.tm;
      switch (e.t) {
        case 'sub': {
          var a = String(e.p1).split(':'), b = String(e.p2).split(':'), st0 = +a[0];
          var at = on[st0].indexOf(+b[1]);
          if (at === -1 || on[st0].indexOf(+a[1]) !== -1) return { ok: false, reason: 'substitution of a player not on the floor' };
          on[st0][at] = +a[1];
          pRec(st0, +a[1]); luRec(st0);
          break;
        }
        case 'shot': {
          var three = !!THREE_ZONES[e.z] || e.pts === 3;
          both('fga', t, e.p1, 1);
          if (three) both('tpa', t, e.p1, 1);
          if (e.r) {
            both('fg', t, e.p1, 1);
            if (three) both('tp', t, e.p1, 1);
            both('pts', t, e.p1, e.pts || 0);
            if (e.p2) both('ast', t, e.p2, 1);
          }
          break;
        }
        case 'ft': both('fta', t, e.p1, 1); if (e.r) { both('ft', t, e.p1, 1); both('pts', t, e.p1, e.pts || 1); } break;
        case 'reb': if (e.p1) both(e.k === 'offensive' ? 'orb' : 'drb', t, e.p1, 1); break;
        case 'tov': both('tov', t, e.p1 || null, 1); break;
        case 'steal': both('stl', t, e.p1, 1); break;
        case 'block': both('blk', t, e.p1, 1); break;
        case 'foul': if (e.p1 && !PF_FOULS_EXCLUDED[e.k]) both('pf', t, e.p1, 1); break;
      }
    }
    // every lineup / player that appeared counts one game
    Object.keys(players).forEach(function (k) { players[k][0] = 1; });
    Object.keys(lineups).forEach(function (k) { if (lineups[k][1] > 0 || lineups[k].slice(4).some(Boolean)) lineups[k][0] = 1; else delete lineups[k]; });
    return { ok: true, players: players, lineups: lineups, box: indiv, sec: secT };
  }

  // Does the replay agree with the engine's box score? (every line, +/-, minutes, score)
  function reconcile(st, tr) {
    if (!tr.ok) return tr.reason;
    for (var t = 0; t < 2; t++) {
      for (var i = 0; i < st.stats[t].length; i++) {
        var s = st.stats[t][i], k = t + ':' + i, b = tr.box[k] || {}, rec = tr.players[k];
        if (!st.played[t][i]) { if (rec && rec[1] > 0.05) return 'minutes for a DNP'; continue; }
        for (var j = 0; j < ON_COUNT.length; j++) {
          var f = ON_COUNT[j];
          // a shot-clock violation is logged with no player (the box charges the handler): checked per team below
          if (f === 'tov' ? (b.tov || 0) > (s.tov || 0) : (b[f] || 0) !== (s[f] || 0)) return k + ' ' + f;
        }
        if (!rec) return k + ' never on the floor';
        if (Math.abs(rec[1] - s.sec) > 0.6) return k + ' minutes';
        if (typeof s.pm === 'number' && rec[4 + 13] - rec[4 + N + 13] !== s.pm) return k + ' plus-minus';
      }
      var pts = 0, tov = 0, boxTov = 0;
      Object.keys(tr.lineups).forEach(function (lk) { if (lk.charAt(0) === String(t)) { pts += tr.lineups[lk][4 + 13]; tov += tr.lineups[lk][4 + 11]; } });
      st.stats[t].forEach(function (s2) { boxTov += s2.tov || 0; });
      if (pts !== st.score[t]) return 'team points';
      if (tov !== boxTov) return 'team turnovers';
    }
    return null;
  }

  /* --- recording ----------------------------------------------------------------- */

  function sideLines(rec, t) {
    var L = deps().log;
    var box = L.box(rec)[t].lines, lines = L.statLines(rec, t);
    return lines.map(function (l, i) { l.pm = box[i].pm; l.played = box[i].played; return l; });
  }

  // box totals + +/- + W/L of one stored game record
  function recordBox(save, b, rec, type, opts) {
    var CS = deps().cs;
    var fake = { careerStats: b.c, teams: save.teams, players: save.players, calendar: save.calendar };
    var sides = [sideLines(rec, 0), sideLines(rec, 1)];
    var res = CS.recordGame(fake, {
      id: rec.id, seasonYear: rec.seasonYear, competition: csType(type), date: rec.date, lead: opts && opts.lead,
      away: { teamId: rec.teams[0].id, players: sides[0] }, home: { teamId: rec.teams[1].id, players: sides[1] }
    });
    if (!res.recorded) return false;
    if (!opts || opts.pm !== false) {
      sides.forEach(function (lines, t) {
        lines.forEach(function (l) {
          // games count as career stats count them (minutes > 0); a few seconds on the floor still count for +/-
          if (!l.played || typeof l.pm !== 'number') return;
          var k = l.playerId + '|' + rec.teams[t].id, x = b.pm[k] || (b.pm[k] = [0, 0]);
          if (l.mp > 0) x[0] += 1;
          x[1] += l.pm;
        });
      });
    }
    if (!opts || opts.wl !== false) {
      [0, 1].forEach(function (t) {
        var x = b.wl[rec.teams[t].id] || (b.wl[rec.teams[t].id] = [0, 0]);
        if (rec.score[t] > rec.score[1 - t]) x[0] += 1; else if (rec.score[t] < rec.score[1 - t]) x[1] += 1;
      });
    }
    return true;
  }

  function recordOnCourt(b, st, tr) {
    [0, 1].forEach(function (t) {
      var tid = st.teams[t].id;
      b.onGames[tid] = (b.onGames[tid] || 0) + 1;
    });
    Object.keys(tr.players).forEach(function (k) {
      var a = k.split(':'), t = +a[0], p = st.teams[t].players[+a[1]];
      var key = p.id + '|' + st.teams[t].id;
      // a game played = the box score's rule (minutes > 0 at one decimal), as career stats count it: the
      // stored box rounds seconds to a tenth first (HDGameLog.pack), so 2.9999… seconds is 0.1 minutes there too
      var s = st.stats[t][+a[1]];
      tr.players[k][0] = st.played[t][+a[1]] && Math.round(Math.round(s.sec * 10) / 10 / 6) / 10 > 0 ? 1 : 0;
      addOn(b.on[key] || (b.on[key] = newOn()), tr.players[k]);
    });
    Object.keys(tr.lineups).forEach(function (k) {
      var a = k.split('|'), t = +a[0];
      var ids = a[1].split(',').map(function (i) { return st.teams[t].players[+i].id; }).sort();
      var key = st.teams[t].id + '|' + ids.join(',');
      addOn(b.lu[key] || (b.lu[key] = newOn()), tr.lineups[k]);
    });
  }

  /**
   * Record one finished game (HDGameSim.finish). Idempotent.
   * @param rec the stored game record (HDGameLog.pack) · st the finished engine state (events)
   * @returns { recorded, onCourt, reason? }
   */
  function recordGame(save, rec, st) {
    var type = PHASE_TYPE[rec.phase];
    if (!type || !rec || !rec.teams) return { recorded: false, reason: 'not a league game' };
    var b = bucket(save, rec.seasonYear, type, true);
    if (b.c.games[rec.id]) return { recorded: false, reason: 'already recorded' };
    if (!recordBox(save, b, rec, type, { lead: st ? CSmod().leadFromState(st) : null })) return { recorded: false, reason: 'invalid box score' };
    addExtra(b, rec);
    addShotDefense(b, rec);
    addDefense(b, rec);
    var tr = st ? trackEvents(st) : { ok: false, reason: 'no events' };
    var bad = tr.ok ? reconcile(st, tr) : tr.reason;
    if (!bad) recordOnCourt(b, st, tr);
    return { recorded: true, onCourt: !bad, reason: bad || undefined };
  }

  // points in the paint / fast-break points of one stored game (engine extras; none on old records)
  function addExtra(b, rec) {
    var x = rec && rec.extra;
    if (!x || !Array.isArray(x.paint) || !Array.isArray(x.fastBreak)) return false;
    var e = b.ex || (b.ex = { games: 0, paint: 0, fastBreak: 0 });
    e.games += 1; e.paint += (x.paint[0] || 0) + (x.paint[1] || 0); e.fastBreak += (x.fastBreak[0] || 0) + (x.fastBreak[1] || 0);
    return true;
  }
  // shot defense tallies of one stored game (engine version 23+; none on older records)
  function addShotDefense(b, rec) {
    var x = rec && rec.extra, SQ = deps().sq;
    if (!x || !Array.isArray(x.sq) || !SQ) return false;
    var m = b.sq || (b.sq = {});
    rec.teams.forEach(function (t, i) {
      var row = m[t.id] || (m[t.id] = [0].concat(SQ.blankTally()));
      row[0] += 1;
      for (var k = 0; k < 24; k++) row[k + 1] += x.sq[i][k] || 0;
    });
    return true;
  }
  /**
   * Once (schema 75): shot defense tallies for version 23+ games recorded before they were stored.
   * A game whose replay snapshot is still kept is replayed (verified against its box score) and
   * its record gains extra.sq; games without a snapshot stay untracked. -> games added
   */
  function backfillShotDefense(save) {
    var games = save.gameLog && save.gameLog.games || {}, SQ = deps().sq, L = deps().log, n = 0;
    if (!SQ || !L) return 0;
    Object.keys(games).forEach(function (id) {
      var rec = games[id];
      if (!rec || !(rec.v >= 23) || !rec.extra || rec.extra.sq || !rec.seed) return;
      var ev = L.events(rec), sq = ev ? SQ.tally(ev) : null;
      if (!sq) return;
      rec.extra.sq = sq;
      var type = PHASE_TYPE[rec.phase], b = type && bucket(save, rec.seasonYear, type, false);
      if (b && b.c.games[id] && addShotDefense(b, rec)) n++;
    });
    return n;
  }
  // defensive tracking of one stored game (engine version 24+; none on older records): per player
  // (games, seconds from the box score, counts) and per team
  function addDefense(b, rec) {
    var x = rec && rec.extra, DF = deps().df;
    if (!x || !x.dt || !Array.isArray(x.dt.t) || !DF) return false;
    var K = DF.STAT_KEYS.length, m = b.dt || (b.dt = { p: {}, t: {} });
    rec.teams.forEach(function (t, i) {
      var tr = m.t[t.id] || (m.t[t.id] = [0].concat(DF.STAT_KEYS.map(function () { return 0; })));
      tr[0] += 1;
      for (var k = 0; k < K; k++) tr[k + 1] += x.dt.t[i][k] || 0;
      t.players.forEach(function (pl, slot) {
        var box = rec.box[i] && rec.box[i][slot];
        if (!box) return;                                                      // did not play
        var key = pl[0] + '|' + t.id, pr = m.p[key] || (m.p[key] = [0, 0].concat(DF.STAT_KEYS.map(function () { return 0; })));
        var c = x.dt.p[i] && x.dt.p[i][slot];
        pr[0] += 1; pr[1] = Math.round((pr[1] + (box[0] || 0)) * 10) / 10;
        if (c) for (var j = 0; j < K; j++) pr[j + 2] += c[j] || 0;
      });
    });
    return true;
  }
  /**
   * Once (schema 76): defensive tracking for version 24+ games recorded before it was stored. A game
   * whose replay snapshot is still kept is replayed (verified against its box score) and its record
   * gains extra.dt; games without a snapshot stay untracked. -> games added
   */
  function backfillDefense(save) {
    var games = save.gameLog && save.gameLog.games || {}, DF = deps().df, L = deps().log, n = 0;
    if (!DF || !L) return 0;
    Object.keys(games).forEach(function (id) {
      var rec = games[id];
      if (!rec || !(rec.v >= 24) || !rec.extra || rec.extra.dt || !rec.seed) return;
      var ev = L.events(rec), dt = ev ? DF.tally(ev, rec.v) : null;
      if (!dt) return;
      rec.extra.dt = dt;
      var type = PHASE_TYPE[rec.phase], b = type && bucket(save, rec.seasonYear, type, false);
      if (b && b.c.games[id] && addDefense(b, rec)) n++;
    });
    return n;
  }
  /** Defensive tracking in a season type: { games (team games / 2), tracked (games with tracking) }. */
  function defenseCoverage(save, year, type) {
    var b = bucket(save, year, type, false);
    if (!b) return { games: 0, tracked: 0 };
    var g = 0, t = 0;
    Object.keys(b.c.teams).forEach(function (k) { g += b.c.teams[k].g; });
    Object.keys(b.dt && b.dt.t || {}).forEach(function (k) { t += b.dt.t[k][0]; });
    return { games: g / 2, tracked: t / 2 };
  }
  /**
   * A player's defensive tracking by season and team for a competition of the profile ('regular', 'playoffs'
   * = the Play-In and the playoffs, 'preseason') -> { [seasonYear]: { [teamId]: [games, seconds, ...counts] } }
   */
  function playerDefense(save, pid, comp) {
    var L = save.leagueStats, out = {}, types = comp === 'playoffs' ? ['play-in', 'playoffs'] : [comp || 'regular'];
    if (!L || !L.seasons) return out;
    Object.keys(L.seasons).forEach(function (y) {
      types.forEach(function (ty) {
        var b = L.seasons[y][ty], m = b && b.dt && b.dt.p;
        if (!m) return;
        Object.keys(m).forEach(function (key) {
          var i = key.indexOf('|'); if (key.slice(0, i) !== pid) return;
          var tid = key.slice(i + 1), dst = (out[y] = out[y] || {})[tid];
          if (!dst) { out[y][tid] = m[key].slice(); return; }
          for (var j = 0; j < dst.length; j++) dst[j] += m[key][j];
        });
      });
    });
    return out;
  }
  /**
   * Summed tracking rows ([games, seconds, ...counts]) -> { g, min, totals{ key: n }, perGame{ key: n }, fto, ftoPg,
   * dfgPct } (per game over the tracked games), or null without a tracked game.
   */
  function defenseLine(recs) {
    var DF = deps().df, sum = null;
    (recs || []).forEach(function (r) { if (!r) return; if (!sum) sum = r.slice(); else for (var j = 0; j < sum.length; j++) sum[j] += r[j]; });
    if (!sum || !(sum[0] > 0) || !DF) return null;
    var tot = DF.toObject(sum, 2), pg = {}, d = DF.derive(tot);
    DF.STAT_KEYS.forEach(function (k) { pg[k] = tot[k] / sum[0]; });
    return { g: sum[0], min: sum[1] / 60, totals: tot, perGame: pg, fto: d.fto, ftoPg: d.fto / sum[0], dfgPct: d.dfgPct };
  }
  /** Once (schema 40): paint / fast-break sums from the box scores the game log still keeps, for games already recorded. */
  function backfillExtra(save) {
    var L = save.leagueStats, games = save.gameLog && save.gameLog.games || {};
    if (!L || !L.seasons) return 0;
    var n = 0;
    Object.keys(L.seasons).forEach(function (y) { Object.keys(L.seasons[y]).forEach(function (t) { var b = L.seasons[y][t]; if (!b.ex) b.ex = { games: 0, paint: 0, fastBreak: 0 }; }); });
    Object.keys(games).forEach(function (id) {
      var rec = games[id], type = PHASE_TYPE[rec.phase], b = type && bucket(save, rec.seasonYear, type, false);
      if (b && b.c.games[id] && addExtra(b, rec)) n++;
    });
    return n;
  }

  /* --- backfill (games played before this module) -------------------------------- */

  function copy(o) { return JSON.parse(JSON.stringify(o)); }

  // Remove one game's box lines from a career-stats-shaped record (Play-In split)
  function subtractGame(c, rec, comp) {
    var CS = deps().cs, L = deps().log;
    var year = rec.seasonYear, lgKey = year + '|' + comp, lg = c.leagues[lgKey];
    var sides = [0, 1].map(function (t) {
      var lines = L.statLines(rec, t).map(function (l) {
        var o = { playerId: l.playerId, started: !!l.started, mp: l.mp };
        CS.COUNT.forEach(function (k) { if (k !== 'pts') o[k] = l[k] || 0; });
        o.pts = 2 * (o.fg - o.tp) + 3 * o.tp + o.ft;
        return o;
      });
      var tot = {}; CS.COUNT.forEach(function (k) { tot[k] = 0; }); tot.mp = 0;
      lines.forEach(function (l) { CS.COUNT.forEach(function (k) { tot[k] += l[k]; }); tot.mp += l.mp; });
      return { teamId: rec.teams[t].id, lines: lines, tot: tot };
    });
    sides.forEach(function (sd, t) {
      var o = sides[1 - t], ts = c.teams[year + '|' + comp + '|' + sd.teamId];
      if (ts) {
        ts.g -= 1; ts.mp -= sd.tot.mp;
        CS.COUNT.forEach(function (k) { ts.team[k] -= sd.tot[k]; ts.opp[k] -= o.tot[k]; });
        if (ts.g <= 0) delete c.teams[year + '|' + comp + '|' + sd.teamId];
      }
      if (lg) {
        lg.g -= 1; lg.mp -= sd.tot.mp; lg.poss -= CS.possessions(sd.tot, o.tot);
        CS.COUNT.forEach(function (k) { lg.totals[k] -= sd.tot[k]; });
      }
      sd.lines.forEach(function (l) {
        if (!(l.mp > 0)) return;
        var list = c.players[l.playerId] || [];
        var s = list.filter(function (x) { return x.seasonYear === year && x.competition === comp && x.teamId === sd.teamId; })[0];
        if (!s) return;
        s.g -= 1; if (l.started) s.gs -= 1; s.mp -= l.mp;
        CS.COUNT.forEach(function (k) { s[k] -= l[k]; });
        if (s.g <= 0) { list.splice(list.indexOf(s), 1); if (!list.length) delete c.players[l.playerId]; }
      });
    });
    if (lg && lg.g <= 0) delete c.leagues[lgKey];
    delete c.games[rec.id];
  }

  /**
   * One-time fill from the save's existing records (career stats, game log,
   * schedule). Safe to call again: it only runs while save.leagueStats is absent.
   */
  function backfill(save) {
    if (save.leagueStats && save.leagueStats.seasons) return false;
    var L = ensure(save), CS = deps().cs;
    var cs = save.careerStats;
    if (!cs || !cs.players) return true;
    var games = (save.gameLog && save.gameLog.games) || {};
    var sched = (save.schedule && save.schedule.seasons) || {};
    // which career games belong to which (year, type): from the schedule
    var gameType = {};
    Object.keys(sched).forEach(function (y) { (sched[y].games || []).forEach(function (g) { gameType[g.id] = { year: +y, type: PHASE_TYPE[g.phase] || 'regular', g: g }; }); });
    var years = {};
    Object.keys(cs.leagues || {}).forEach(function (k) { years[k.split('|')[0]] = true; });
    Object.keys(years).forEach(function (y) {
      ['regular', 'playoffs', 'preseason'].forEach(function (comp) {
        var lgKey = y + '|' + comp;
        if (!cs.leagues[lgKey]) return;
        var b = bucket(save, +y, comp, true);
        b.c.leagues[lgKey] = copy(cs.leagues[lgKey]);
        Object.keys(cs.teams).forEach(function (k) { if (k.indexOf(lgKey + '|') === 0) b.c.teams[k] = copy(cs.teams[k]); });
        Object.keys(cs.players).forEach(function (pid) {
          var ss = cs.players[pid].filter(function (s) { return String(s.seasonYear) === y && s.competition === comp; });
          if (ss.length) b.c.players[pid] = copy(ss);
        });
      });
    });
    Object.keys(cs.games || {}).forEach(function (id) {
      var info = gameType[id];
      if (!info) return;
      var b = bucket(save, info.year, info.type === 'play-in' ? 'playoffs' : info.type, true);
      b.c.games[id] = true;
    });
    // the Play-In, out of Playoffs (postseason box scores are kept for good)
    Object.keys(games).forEach(function (id) {
      var rec = games[id], info = gameType[id];
      if (!info || info.type !== 'play-in' || !cs.games[id]) return;
      var po = bucket(save, info.year, 'playoffs', true);
      subtractGame(po.c, rec, 'playoffs');
      recordBox(save, bucket(save, info.year, 'play-in', true), rec, 'play-in', { pm: false, wl: false });
    });
    // +/- from the box scores still in the game log
    Object.keys(games).forEach(function (id) {
      var rec = games[id], info = gameType[id];
      if (!info || !cs.games[id]) return;
      var b = bucket(save, info.year, info.type, true);
      [0, 1].forEach(function (t) {
        sideLines(rec, t).forEach(function (l) {
          // games count as career stats count them (minutes > 0); a few seconds on the floor still count for +/-
          if (!l.played || typeof l.pm !== 'number') return;
          var k = l.playerId + '|' + rec.teams[t].id, x = b.pm[k] || (b.pm[k] = [0, 0]);
          if (l.mp > 0) x[0] += 1;
          x[1] += l.pm;
        });
      });
    });
    // wins and losses from the schedule
    Object.keys(gameType).forEach(function (id) {
      var info = gameType[id], g = info.g;
      if (g.status !== 'final' || !cs.games[id] || typeof g.homeScore !== 'number') return;
      var b = bucket(save, info.year, info.type, true);
      [[g.awayId, g.awayScore, g.homeScore], [g.homeId, g.homeScore, g.awayScore]].forEach(function (x) {
        var w = b.wl[x[0]] || (b.wl[x[0]] = [0, 0]);
        if (x[1] > x[2]) w[0] += 1; else if (x[1] < x[2]) w[1] += 1;
      });
    });
    void L; void CS;
    return true;
  }

  /* --- reading ------------------------------------------------------------------- */

  function types(save, year) {
    var s = ensure(save).seasons[year] || {};
    return TYPES.filter(function (t) { return s[t] && Object.keys(s[t].c.games).length > 0; });
  }
  function years(save) {
    var y = Object.keys(ensure(save).seasons).map(Number);
    if (y.indexOf(save.calendar.seasonYear) === -1) y.push(save.calendar.seasonYear);
    return y.sort(function (a, b) { return b - a; });
  }
  // games recorded / games with on-court tracking for a season type
  function coverage(save, year, type) {
    var b = bucket(save, year, type, false);
    if (!b) return { games: 0, tracked: 0 };
    var games = Object.keys(b.c.games).length;
    var teamGames = 0; Object.keys(b.c.teams).forEach(function (k) { teamGames += b.c.teams[k].g; });
    var tracked = 0; Object.keys(b.onGames).forEach(function (k) { tracked += b.onGames[k]; });
    return { games: games, tracked: tracked / 2, complete: teamGames > 0 && tracked === teamGames };
  }

  /* --- tables (Stats section) -------------------------------------------------------
     table(save, query) -> { rows, columns, sort, qualifiedNote, coverage, empty }
     query = { view: 'players'|'teams'|'lineups', category: 'traditional'|'advanced'|'opponent'|'shotDefense' (teams only)|'defense' (players, teams),
               year, type, mode, sort: { key, dir }, team, conference, division, position,
               minGp, minMin, minPoss, search }
     Every value keeps full precision (null when it can't be calculated); the UI
     only rounds. Ranks follow the sorted column; ties share a rank.            */

  var MODES = { players: ['perGame', 'totals', 'per36', 'per100'], teams: ['perGame', 'totals', 'per100'], lineups: ['perGame', 'totals', 'per36', 'per100'] };
  var MODE_LABELS = { perGame: 'Per Game', totals: 'Totals', per36: 'Per 36 Minutes', per100: 'Per 100 Possessions' };
  var DEFAULT_SORT = { players: { key: 'pts', dir: 'desc' }, teams: { key: 'winPct', dir: 'desc' }, lineups: { key: 'min', dir: 'desc' } };

  // [id, label, title, format, better ('high' | 'low' | null = context-dependent volume)]
  function C(id, label, title, fmt, better) { return { id: id, label: label, title: title, fmt: fmt, better: better || null }; }
  var T_SHOOT = [
    C('fgm', 'FGM', 'Field goals made', 'n'), C('fga', 'FGA', 'Field goals attempted', 'n'), C('fgPct', 'FG%', 'Field goal percentage (makes ÷ attempts)', 'pct', 'high'),
    C('tpm', '3PM', 'Three-pointers made', 'n'), C('tpa', '3PA', 'Three-pointers attempted', 'n'), C('tpPct', '3P%', 'Three-point percentage', 'pct', 'high'),
    C('twoPm', '2PM', 'Two-pointers made', 'n'), C('twoPa', '2PA', 'Two-pointers attempted', 'n'), C('twoPct', '2P%', 'Two-point percentage', 'pct', 'high'),
    C('ftm', 'FTM', 'Free throws made', 'n'), C('fta', 'FTA', 'Free throws attempted', 'n'), C('ftPct', 'FT%', 'Free throw percentage', 'pct', 'high')
  ];
  function tBoard(tovBetter) {
    return [C('oreb', 'OREB', 'Offensive rebounds', 'n', 'high'), C('dreb', 'DREB', 'Defensive rebounds', 'n', 'high'), C('reb', 'REB', 'Total rebounds', 'n', 'high'),
      C('ast', 'AST', 'Assists', 'n', 'high'), C('stl', 'STL', 'Steals', 'n', 'high'), C('blk', 'BLK', 'Blocks', 'n', 'high'),
      C('tov', 'TOV', 'Turnovers', 'n', tovBetter), C('pf', 'PF', 'Personal fouls', 'n'), C('pm', '+/-', 'Plus-minus: points scored minus points allowed', 'signed', 'high')];
  }
  function oppCols(full) {
    var c = [C('oppPts', 'OPP PTS', 'Opponent points', 'n', 'low'), C('oppFgm', 'OPP FGM', 'Opponent field goals made', 'n'), C('oppFga', 'OPP FGA', 'Opponent field goals attempted', 'n'),
      C('oppFgPct', 'OPP FG%', 'Opponent field goal percentage', 'pct', 'low'), C('oppTpm', 'OPP 3PM', 'Opponent three-pointers made', 'n'), C('oppTpa', 'OPP 3PA', 'Opponent three-pointers attempted', 'n'),
      C('oppTpPct', 'OPP 3P%', 'Opponent three-point percentage', 'pct', 'low')];
    if (full) c = c.concat([C('oppTwoPm', 'OPP 2PM', 'Opponent two-pointers made', 'n'), C('oppTwoPa', 'OPP 2PA', 'Opponent two-pointers attempted', 'n'), C('oppTwoPct', 'OPP 2P%', 'Opponent two-point percentage', 'pct', 'low')]);
    if (full !== 'lineup') c = c.concat([C('oppFtm', 'OPP FTM', 'Opponent free throws made', 'n'), C('oppFta', 'OPP FTA', 'Opponent free throws attempted', 'n'), C('oppFtPct', 'OPP FT%', 'Opponent free throw percentage', 'pct')]);
    if (full === true) c = c.concat([C('oppOreb', 'OPP OREB', 'Opponent offensive rebounds', 'n', 'low'), C('oppDreb', 'OPP DREB', 'Opponent defensive rebounds', 'n')]);
    c = c.concat([C('oppReb', 'OPP REB', 'Opponent rebounds', 'n'), C('oppAst', 'OPP AST', 'Opponent assists', 'n', 'low'), C('oppStl', 'OPP STL', 'Opponent steals', 'n', 'low'),
      C('oppBlk', 'OPP BLK', 'Opponent blocks', 'n', 'low'), C('oppTov', 'OPP TOV', 'Opponent turnovers', 'n', 'high')]);
    if (full === true) c.push(C('oppPf', 'OPP PF', 'Opponent personal fouls', 'n'));
    return c;
  }
  var GP = C('gp', 'GP', 'Games played', 'int'), MIN = C('min', 'MIN', 'Minutes played', 'min');
  var RTG = [C('offRtg', 'OFFRTG', 'Offensive rating: points scored per 100 possessions', 'd1', 'high'),
    C('defRtg', 'DEFRTG', 'Defensive rating: points allowed per 100 possessions', 'd1', 'low'),
    C('netRtg', 'NETRTG', 'Net rating: offensive rating − defensive rating', 'signed1', 'high')];
  // W and L are counts (teams can have played different numbers of games): WIN% carries the highlight
  var WL = [GP, C('w', 'W', 'Wins', 'int'), C('l', 'L', 'Losses', 'int'), C('winPct', 'WIN%', 'Winning percentage', 'pct', 'high')];
  // defensive tracking (engine version 24+). Help rotations and closeouts follow the scheme as much as the
  // defenders (Stay Home helps less), and shots defended follow minutes: volume, not ranked better or worse.
  var DEF_COLS = [C('defl', 'DEFL', 'Deflections: passes and dribbles tipped, steals included (the box score’s DEFL)', 'n', 'high'),
    C('con', 'CONT', 'Contests: shots defended at a contested or heavily contested level, plus shots contested as the help defender', 'n', 'high'),
    C('sd', 'SD', 'Shots defended: field-goal attempts with this defender as the defender of record (heaves excluded)', 'n'),
    C('dfgPct', 'DFG%', 'Opponent field goal percentage on the shots defended', 'pct', 'low'),
    C('fto', 'FTO', 'Forced turnovers: steals + charges drawn (a turnover names no other defender)', 'n', 'high'),
    C('stl', 'STL', 'Steals', 'n', 'high'), C('blk', 'BLK', 'Blocks', 'n', 'high'), C('chg', 'CHG', 'Charges drawn', 'n', 'high'),
    C('help', 'HELP', 'Help rotations: came over on a drive or sent the double-team on a post-up', 'n'),
    C('clo', 'CLO', 'Closeouts: rotated to the shooter in time after the help', 'n'),
    C('brk', 'BRK', 'Breakdowns: defensive breakdowns charged (missed rotation or assignment, late closeout, lost on a screen…)', 'n', 'low')];
  var COLUMNS = {
    players: {
      traditional: [C('pos', 'POS', 'Position', 'text'), C('age', 'AGE', 'Age on February 1 of the season', 'int'), GP, C('gs', 'GS', 'Games started', 'int'), MIN,
        C('pts', 'PTS', 'Points', 'n', 'high')].concat(T_SHOOT, tBoard(null).slice(0, -1),
        [C('tf', 'TF', 'Technical fouls (counted since technical fouls were added to the game engine)', 'n')], tBoard(null).slice(-1)),
      advanced: [GP, MIN, C('per', 'PER', 'Player Efficiency Rating (league average 15)', 'd1', 'high')].concat(
        RTG.map(function (c) { return Object.assign({}, c, { title: c.title + ' while the player is on the court' }); }),
        [C('ts', 'TS%', 'True shooting percentage: PTS ÷ (2 × (FGA + 0.44 × FTA))', 'pct', 'high'), C('efg', 'eFG%', 'Effective field goal percentage: (FGM + 0.5 × 3PM) ÷ FGA', 'pct', 'high'),
          C('usg', 'USG%', 'Usage percentage: share of team plays used while on the court', 'd1'), C('astPct', 'AST%', 'Assist percentage: share of teammate field goals assisted while on the court', 'd1', 'high'),
          C('astTo', 'AST/TO', 'Assists per turnover', 'd2', 'high'), C('orebPct', 'OREB%', 'Offensive rebound percentage', 'd1', 'high'), C('drebPct', 'DREB%', 'Defensive rebound percentage', 'd1', 'high'),
          C('rebPct', 'REB%', 'Total rebound percentage', 'd1', 'high'), C('stlPct', 'STL%', 'Steal percentage: opponent possessions ending in this player’s steal', 'd1', 'high'),
          C('blkPct', 'BLK%', 'Block percentage: opponent two-point attempts blocked', 'd1', 'high'), C('tovPct', 'TOV%', 'Turnover percentage: turnovers per 100 plays', 'd1', 'low'),
          C('ows', 'OWS', 'Offensive Win Shares', 'd1', 'high'), C('dws', 'DWS', 'Defensive Win Shares', 'd1', 'high'), C('ws', 'WS', 'Win Shares', 'd1', 'high'),
          C('ws48', 'WS/48', 'Win Shares per 48 minutes', 'd3', 'high'), C('obpm', 'OBPM', 'Offensive Box Plus/Minus', 'signed1', 'high'), C('dbpm', 'DBPM', 'Defensive Box Plus/Minus', 'signed1', 'high'),
          C('bpm', 'BPM', 'Box Plus/Minus', 'signed1', 'high'), C('vorp', 'VORP', 'Value Over Replacement Player', 'd1', 'high')]),
      opponent: [C('gp', 'GP', 'Games with on-court tracking', 'int'), C('min', 'MIN', 'Minutes on the court (tracked games)', 'min')].concat(oppCols(false)),
      defense: [C('pos', 'POS', 'Position', 'text'), C('dtGp', 'TRK', 'Games with defensive tracking (played since the defensive actions were added)', 'int'),
        C('min', 'MIN', 'Minutes played in the tracked games', 'min')].concat(DEF_COLS)
    },
    teams: {
      traditional: WL.concat([C('age', 'AGE', 'Average age, weighted by minutes played', 'd1'), MIN, C('pts', 'PTS', 'Points', 'n', 'high')], T_SHOOT, tBoard('low')),
      advanced: WL.concat(RTG, [C('pace', 'PACE', 'Possessions per 48 minutes', 'd1'), C('poss', 'POSS', 'Possessions', 'n'),
        C('astPct', 'AST%', 'Assist percentage: share of field goals assisted', 'd1', 'high'), C('astTo', 'AST/TO', 'Assists per turnover', 'd2', 'high'),
        C('astRatio', 'AST Ratio', 'Assists per 100 plays: 100 × AST ÷ (FGA + 0.44 × FTA + AST + TOV)', 'd1', 'high'),
        C('orebPct', 'OREB%', 'Offensive rebound percentage', 'd1', 'high'), C('drebPct', 'DREB%', 'Defensive rebound percentage', 'd1', 'high'), C('rebPct', 'REB%', 'Total rebound percentage', 'd1', 'high'),
        C('tovPct', 'TOV%', 'Turnovers per 100 plays', 'd1', 'low'), C('efg', 'eFG%', 'Effective field goal percentage', 'pct', 'high'), C('ts', 'TS%', 'True shooting percentage', 'pct', 'high'),
        C('ftr', 'FTr', 'Free throw rate: FTA ÷ FGA', 'pct3'), C('tpar', '3PAr', 'Three-point attempt rate: 3PA ÷ FGA', 'pct3')]),
      opponent: WL.concat(oppCols(true)),
      // shot defense (engine version 23+): how open the opponent's attempts were. FG% by level isn't ranked:
      // at a given level the defense doesn't change the make chance, only how often each level happens.
      shotDefense: WL.concat([C('sqGp', 'TRK', 'Games with shot-quality tracking (played since the contest levels were added)', 'int'),
        C('sqWo', 'WO FGA', 'Wide-open field-goal attempts allowed', 'n', 'low'), C('sqOp', 'OPEN FGA', 'Open field-goal attempts allowed', 'n', 'low'),
        C('sqCt', 'CONT FGA', 'Contested field-goal attempts forced', 'n', 'high'), C('sqHc', 'HVY FGA', 'Heavily contested field-goal attempts forced', 'n', 'high'),
        C('sqOpenPct', 'OPEN%', 'Share of the opponent’s attempts that were wide open or open', 'pct', 'low'),
        C('sqFgWo', 'WO FG%', 'Opponent FG% on wide-open attempts', 'pct'), C('sqFgOp', 'OPEN FG%', 'Opponent FG% on open attempts', 'pct'),
        C('sqFgCt', 'CONT FG%', 'Opponent FG% on contested attempts', 'pct'), C('sqFgHc', 'HVY FG%', 'Opponent FG% on heavily contested attempts', 'pct'),
        C('sqOpen3', 'OPEN 3PA', 'Wide-open and open three-point attempts allowed', 'n', 'low'),
        C('sqUncIn', 'UNC INSIDE', 'Uncontested (wide-open) attempts at the rim and in close allowed', 'n', 'low')]),
      defense: WL.concat([C('dtGp', 'TRK', 'Games with defensive tracking (played since the defensive actions were added)', 'int')], DEF_COLS)
    },
    lineups: {
      traditional: [GP, C('min', 'MIN', 'Minutes the five played together', 'min'), C('pts', 'PTS', 'Points', 'n', 'high'),
        T_SHOOT[0], T_SHOOT[1], T_SHOOT[2], T_SHOOT[3], T_SHOOT[4], T_SHOOT[5], T_SHOOT[9], T_SHOOT[10], T_SHOOT[11]].concat(tBoard('low')),
      advanced: [GP, C('min', 'MIN', 'Minutes the five played together', 'min'), C('poss', 'POSS', 'Offensive possessions', 'n')].concat(RTG, [C('pace', 'PACE', 'Possessions per 48 minutes', 'd1'),
        C('astPct', 'AST%', 'Share of field goals assisted', 'd1', 'high'), C('astTo', 'AST/TO', 'Assists per turnover', 'd2', 'high'),
        C('orebPct', 'OREB%', 'Offensive rebound percentage', 'd1', 'high'), C('drebPct', 'DREB%', 'Defensive rebound percentage', 'd1', 'high'), C('rebPct', 'REB%', 'Total rebound percentage', 'd1', 'high'),
        C('tovPct', 'TOV%', 'Turnovers per 100 plays', 'd1', 'low'), C('efg', 'eFG%', 'Effective field goal percentage', 'pct', 'high'), C('ts', 'TS%', 'True shooting percentage', 'pct', 'high')]),
      opponent: [GP, C('min', 'MIN', 'Minutes the five played together', 'min')].concat(oppCols('lineup'))
    }
  };
  // Win Shares, Box Plus/Minus and VORP come from career-stats' line() like every other advanced value
  var ADVANCED_VALUE = ['ows', 'dws', 'ws', 'ws48', 'obpm', 'dbpm', 'bpm', 'vorp'];
  var UNAVAILABLE = {};
  function CSmod() { return deps().cs; }

  function dv(a, b) { return b > 0 && isFinite(a) ? a / b : null; }
  function onTotals(r) { var tm = {}, op = {}; ON_COUNT.forEach(function (f, j) { tm[f] = r[4 + j]; op[f] = r[4 + N + j]; }); return { g: r[0], sec: r[1], poss: r[2], oppPoss: r[3], tm: tm, op: op }; }
  function sumOn(recs) { var r = newOn(); recs.forEach(function (x) { if (x) addOn(r, x); }); return r; }

  // counting values + shooting splits for one side (box-score field names)
  function counts(v, t, scale, prefix) {
    function k(n) { return prefix ? prefix + n.charAt(0).toUpperCase() + n.slice(1) : n; }
    var sc = function (x) { return scale == null ? null : scale(x); };
    v[k('pts')] = sc(t.pts); v[k('fgm')] = sc(t.fg); v[k('fga')] = sc(t.fga); v[k('fgPct')] = dv(t.fg, t.fga);
    v[k('tpm')] = sc(t.tp); v[k('tpa')] = sc(t.tpa); v[k('tpPct')] = dv(t.tp, t.tpa);
    v[k('twoPm')] = sc(t.fg - t.tp); v[k('twoPa')] = sc(t.fga - t.tpa); v[k('twoPct')] = dv(t.fg - t.tp, t.fga - t.tpa);
    v[k('ftm')] = sc(t.ft); v[k('fta')] = sc(t.fta); v[k('ftPct')] = dv(t.ft, t.fta);
    v[k('oreb')] = sc(t.orb); v[k('dreb')] = sc(t.drb); v[k('reb')] = sc(t.orb + t.drb);
    v[k('ast')] = sc(t.ast); v[k('stl')] = sc(t.stl); v[k('blk')] = sc(t.blk); v[k('tov')] = sc(t.tov); v[k('pf')] = sc(t.pf);
  }
  function scaler(den) { return den > 0 ? function (x) { return x / den; } : null; }
  // shooting / possession rates of a unit (team or lineup) against its opponents
  function unitRates(v, T, O) {
    v.efg = dv(T.fg + 0.5 * T.tp, T.fga);
    v.ts = dv(T.pts, 2 * (T.fga + 0.44 * T.fta));
    v.astPct = T.fg > 0 ? 100 * T.ast / T.fg : null;
    v.astTo = dv(T.ast, T.tov);
    v.orebPct = (T.orb + O.drb) > 0 ? 100 * T.orb / (T.orb + O.drb) : null;
    v.drebPct = (T.drb + O.orb) > 0 ? 100 * T.drb / (T.drb + O.orb) : null;
    v.rebPct = (T.orb + T.drb + O.orb + O.drb) > 0 ? 100 * (T.orb + T.drb) / (T.orb + T.drb + O.orb + O.drb) : null;
    v.tovPct = (T.fga + 0.44 * T.fta + T.tov) > 0 ? 100 * T.tov / (T.fga + 0.44 * T.fta + T.tov) : null;
  }
  function ratings(v, pts, poss, oppPts, oppPoss) {
    v.offRtg = poss > 0 ? 100 * pts / poss : null;
    v.defRtg = oppPoss > 0 ? 100 * oppPts / oppPoss : null;
    v.netRtg = v.offRtg != null && v.defRtg != null ? v.offRtg - v.defRtg : null;
  }

  function teamInfo(save, year, tid) {
    var S = deps().schedule, idn = S && S.identity ? S.identity(save, year, tid) : null;
    var now = save.teams.filter(function (t) { return t.id === tid; })[0];
    idn = idn || now || { fullName: tid, abbreviation: '—' };
    return { id: tid, name: idn.fullName || '—', abbr: idn.abbreviation || '—', logo: idn.logo || null,
      conference: idn.conference || (now && now.conference) || null, division: idn.division || (now && now.division) || null, exists: !!now };
  }
  function playerOf(save, id) {
    return (save.players || []).filter(function (p) { return p.id === id; })[0] || (save.freeAgents || []).filter(function (p) { return p.id === id; })[0] || (save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0] || null;
  }
  function nameOf(p) { var I = deps().identity; return p ? (I && I.fullName ? I.fullName(p) : [p.firstName, p.lastName].join(' ')) : 'Unknown player'; }
  function fold(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  // Team age: average of player ages weighted by minutes played (season age, Feb 1)
  function teamAge(b, year, tid) {
    var w = 0, m = 0;
    Object.keys(b.c.players).forEach(function (pid) {
      b.c.players[pid].forEach(function (s) { if (s.teamId === tid && s.seasonYear === year && typeof s.age === 'number' && s.mp > 0) { w += s.age * s.mp; m += s.mp; } });
    });
    return m > 0 ? w / m : null;
  }
  function maxTeamGames(b) { var m = 0; Object.keys(b.c.teams).forEach(function (k) { m = Math.max(m, b.c.teams[k].g); }); return m; }

  function playerRowsOf(save, b, q) {
    var CS = deps().cs, year = q.year, comp = csType(q.type), mode = q.mode, rows = [];
    Object.keys(b.c.players).forEach(function (pid) {
      var all = b.c.players[pid].filter(function (s) { return s.seasonYear === year && s.competition === comp && s.g > 0; })
        .sort(function (x, y) { return String(x.firstDate).localeCompare(String(y.firstDate)); });
      var ss = q.team ? all.filter(function (s) { return s.teamId === q.team; }) : all;
      if (!ss.length) return;
      var L = CS.line(b.c, ss), t = L.totals, a = L.advanced, d = L.derived;
      var p = playerOf(save, pid);
      var teams = ss.map(function (s) { return teamInfo(save, year, s.teamId); });
      var pmRecs = ss.map(function (s) { return b.pm[pid + '|' + s.teamId] || [0, 0]; });
      var pmG = pmRecs.reduce(function (x, r) { return x + r[0]; }, 0), pmV = pmRecs.reduce(function (x, r) { return x + r[1]; }, 0);
      var on = onTotals(sumOn(ss.map(function (s) { return b.on[pid + '|' + s.teamId]; })));
      var onFull = on.g === t.g && on.g > 0;
      var v = { gp: t.g, gs: t.gs, age: ss[0].age, pos: ss[ss.length - 1].position || (p && p.position) || null };
      var row = { id: pid, kind: 'player', name: nameOf(p), playerId: pid, teams: teams, team: teams.length === 1 ? teams[0] : null, v: v,
        q: { g: t.g, mp: t.mp, fga: t.fga, tpa: t.tpa, fta: t.fta, twoPa: t.fga - t.tpa, poss: on.poss, onG: on.g, onMin: on.sec / 60 } };
      if (q.category === 'traditional') {
        var den = mode === 'perGame' ? t.g : mode === 'totals' ? 1 : mode === 'per36' ? t.mp / 36 : onFull ? on.poss / 100 : 0;
        counts(v, t, scaler(den));
        var sc = scaler(den); v.tf = sc ? sc(t.tf || 0) : null;
        v.min = mode === 'perGame' ? dv(t.mp, t.g) : t.mp;
        var pmFull = pmG === t.g;
        v.pm = mode === 'per100' ? (onFull && on.poss > 0 ? 100 * (on.tm.pts - on.op.pts) / on.poss : null)   // (a few seconds, no full possession: —)
          : !pmFull ? null : mode === 'perGame' ? pmV / t.g : mode === 'totals' ? pmV : dv(pmV * 36, t.mp);
      } else if (q.category === 'defense') {
        var dr = sumDt(ss.map(function (s) { return b.dt && b.dt.p[pid + '|' + s.teamId]; }));
        var dg = dr ? dr[0] : 0, dmin = dr ? dr[1] / 60 : 0;
        row.q = { g: dg, mp: dmin, sd: dr ? dr[4] : 0 };
        v.dtGp = dg; v.min = !dg ? null : mode === 'perGame' ? dmin / dg : dmin;
        // per 100: the opponent's possessions while on the court, when every tracked game has on-court data
        defenseValues(v, dr, !dg ? 0 : mode === 'perGame' ? dg : mode === 'totals' ? 1 : mode === 'per36' ? dmin / 36 : on.g === dg && on.oppPoss > 0 ? on.oppPoss / 100 : 0, 2);
      } else if (q.category === 'advanced') {
        v.min = mode === 'perGame' ? dv(t.mp, t.g) : t.mp;
        v.per = a.per; ratings(v, on.tm.pts, on.poss, on.op.pts, on.oppPoss);
        v.ts = a.ts; v.efg = d.efg; v.usg = a.usgPct; v.astPct = a.astPct; v.astTo = dv(t.ast, t.tov);
        v.orebPct = a.orbPct; v.drebPct = a.drbPct; v.rebPct = a.trbPct; v.stlPct = a.stlPct; v.blkPct = a.blkPct; v.tovPct = a.tovPct;
        ADVANCED_VALUE.forEach(function (k) { v[k] = a[k]; });
      } else {
        if (!on.g) return;
        v.gp = on.g; v.min = mode === 'perGame' ? on.sec / 60 / on.g : on.sec / 60;
        var od = mode === 'perGame' ? on.g : mode === 'totals' ? 1 : mode === 'per36' ? on.sec / 60 / 36 : on.oppPoss / 100;
        counts(v, on.op, scaler(od), 'opp');
      }
      rows.push(row);
    });
    return rows;
  }

  function teamRowsOf(save, b, q) {
    var CS = deps().cs, year = q.year, comp = csType(q.type), mode = q.mode, rows = [];
    var live = save.stats && save.stats.season;
    Object.keys(b.c.teams).forEach(function (key) {
      var parts = key.split('|'); if (+parts[0] !== year || parts[1] !== comp) return;
      var tid = parts[2], ts = b.c.teams[key], T = ts.team, O = ts.opp;
      var info = teamInfo(save, year, tid), wl = b.wl[tid] || [0, 0];
      // possessions: the Basketball-Reference estimate (the GM Dashboard's, game by game, when it has this season)
      var lt = q.type === 'regular' && live && live.seasonYear === year && live.teams && live.teams[tid];
      var poss = lt && lt.gp === ts.g ? lt.poss : CS.possessions(T, O), oppPoss = lt && lt.gp === ts.g ? lt.oppPoss : CS.possessions(O, T);
      var v = { gp: ts.g, w: wl[0], l: wl[1], winPct: dv(wl[0], wl[0] + wl[1]) };
      var row = { id: tid, kind: 'team', name: info.name, team: info, teams: [info], v: v, q: { g: ts.g } };
      if (q.category === 'traditional') {
        var den = mode === 'perGame' ? ts.g : mode === 'totals' ? 1 : poss / 100;
        counts(v, T, scaler(den));
        v.age = teamAge(b, year, tid);
        v.min = mode === 'perGame' ? dv(ts.mp, ts.g) : ts.mp;
        v.pm = mode === 'per100' ? (poss > 0 && oppPoss > 0 ? 100 * T.pts / poss - 100 * O.pts / oppPoss : null) : mode === 'perGame' ? dv(T.pts - O.pts, ts.g) : T.pts - O.pts;
      } else if (q.category === 'advanced') {
        ratings(v, T.pts, poss, O.pts, oppPoss);
        v.pace = ts.mp > 0 ? 48 * ((poss + oppPoss) / 2) / (ts.mp / 5) : null;
        v.poss = mode === 'perGame' ? dv(poss, ts.g) : poss;
        unitRates(v, T, O);
        v.astRatio = (T.fga + 0.44 * T.fta + T.ast + T.tov) > 0 ? 100 * T.ast / (T.fga + 0.44 * T.fta + T.ast + T.tov) : null;
        v.ftr = dv(T.fta, T.fga); v.tpar = dv(T.tpa, T.fga);
      } else if (q.category === 'shotDefense') {
        shotDefenseRow(v, row, b.sq && b.sq[tid], ts.g, oppPoss, mode);
      } else if (q.category === 'defense') {
        var tr = b.dt && b.dt.t[tid] || null, tg = tr ? tr[0] : 0;
        v.dtGp = tg; row.q.g = tg;
        defenseValues(v, tr, !tg ? 0 : mode === 'perGame' ? tg : mode === 'totals' ? 1 : ts.g > 0 ? oppPoss * (tg / ts.g) / 100 : 0, 1);
      } else {
        counts(v, O, scaler(mode === 'perGame' ? ts.g : mode === 'totals' ? 1 : oppPoss / 100), 'opp');
      }
      rows.push(row);
    });
    return rows;
  }

  // a team's shot defense: counts per tracked game, in total or per 100 opponent possessions (prorated
  // to the tracked games); FG% by level and the open share from the same games; null without tracking
  function shotDefenseRow(v, row, rec, games, oppPoss, mode) {
    var g = rec ? rec[0] : 0;
    v.sqGp = g; row.q.g = g;
    var S = g ? deps().sq.summary(rec.slice(1)) : null;
    var den = !g ? 0 : mode === 'perGame' ? g : mode === 'totals' ? 1 : games > 0 ? oppPoss * (g / games) / 100 : 0;
    function c(n) { return den > 0 ? n / den : null; }
    v.sqWo = S ? c(S.att[0]) : null; v.sqOp = S ? c(S.att[1]) : null; v.sqCt = S ? c(S.att[2]) : null; v.sqHc = S ? c(S.att[3]) : null;
    v.sqOpenPct = S ? dv(S.att[0] + S.att[1], S.fga) : null;
    v.sqFgWo = S ? dv(S.made[0], S.att[0]) : null; v.sqFgOp = S ? dv(S.made[1], S.att[1]) : null;
    v.sqFgCt = S ? dv(S.made[2], S.att[2]) : null; v.sqFgHc = S ? dv(S.made[3], S.att[3]) : null;
    v.sqOpen3 = S ? c(S.open3) : null; v.sqUncIn = S ? c(S.uncInside) : null;
  }
  function sumDt(recs) { var s = null; recs.forEach(function (r) { if (!r) return; if (!s) s = r.slice(); else for (var j = 0; j < s.length; j++) s[j] += r[j]; }); return s; }
  // the defense columns from a tracking row (counts from index `from`), scaled by den; null without tracking
  function defenseValues(v, rec, den, from) {
    var DF = deps().df, c = rec && DF ? DF.toObject(rec, from) : null, d = c ? DF.derive(c) : null;
    function sc(n) { return c && den > 0 ? n / den : null; }
    ['defl', 'con', 'sd', 'stl', 'blk', 'chg', 'help', 'clo', 'brk'].forEach(function (k) { v[k] = c ? sc(c[k]) : null; });
    v.fto = d ? sc(d.fto) : null; v.dfgPct = d ? d.dfgPct : null;
  }
  /** Shot-quality tracking in a season type: { games (team games / 2), tracked (games with contest levels) }. */
  function shotDefenseCoverage(save, year, type) {
    var b = bucket(save, year, type, false);
    if (!b) return { games: 0, tracked: 0 };
    var g = 0, t = 0;
    Object.keys(b.c.teams).forEach(function (k) { g += b.c.teams[k].g; });
    Object.keys(b.sq || {}).forEach(function (k) { t += b.sq[k][0]; });
    return { games: g / 2, tracked: t / 2 };
  }

  function lineupRowsOf(save, b, q) {
    var mode = q.mode, rows = [];
    Object.keys(b.lu).forEach(function (key) {
      var parts = key.split('|'), tid = parts[0], ids = parts[1].split(',');
      var r = onTotals(b.lu[key]), info = teamInfo(save, q.year, tid), min = r.sec / 60;
      var players = ids.map(function (id) { var p = playerOf(save, id); return { id: id, name: nameOf(p), last: p ? (p.lastName || nameOf(p)) : 'Unknown' }; });
      var v = { gp: r.g };
      var row = { id: key, kind: 'lineup', name: players.map(function (p) { return p.name; }).join(', '), players: players, team: info, teams: [info], v: v,
        q: { g: r.g, mp: min, poss: r.poss, oppPoss: r.oppPoss } };
      v.min = mode === 'perGame' ? dv(min, r.g) : min;
      if (q.category === 'traditional') {
        counts(v, r.tm, scaler(mode === 'perGame' ? r.g : mode === 'totals' ? 1 : mode === 'per36' ? min / 36 : r.poss / 100));
        var pm = r.tm.pts - r.op.pts;
        v.pm = mode === 'per100' ? (r.poss > 0 && r.oppPoss > 0 ? 100 * r.tm.pts / r.poss - 100 * r.op.pts / r.oppPoss : null)
          : mode === 'perGame' ? dv(pm, r.g) : mode === 'per36' ? dv(pm * 36, min) : pm;
      } else if (q.category === 'advanced') {
        v.poss = mode === 'perGame' ? dv(r.poss, r.g) : r.poss;
        ratings(v, r.tm.pts, r.poss, r.op.pts, r.oppPoss);
        v.pace = min > 0 ? 48 * ((r.poss + r.oppPoss) / 2) / min : null;
        unitRates(v, r.tm, r.op);
      } else {
        counts(v, r.op, scaler(mode === 'perGame' ? r.g : mode === 'totals' ? 1 : mode === 'per36' ? min / 36 : r.oppPoss / 100), 'opp');
      }
      rows.push(row);
    });
    return rows;
  }

  // Can this row be highlighted (enough of a sample) for this column?
  function qualifies(view, category, row, col, maxG) {
    var q = row.q;
    if (view === 'teams') return q.g >= Math.max(1, Math.ceil(0.5 * maxG));
    if (view === 'lineups') return (category === 'opponent' ? q.oppPoss : q.poss) >= 40;
    var g = category === 'opponent' ? q.onG : q.g, mpg = category === 'opponent' ? dv(q.onMin, q.onG) : dv(q.mp, q.g);
    if (!(g >= Math.max(1, Math.ceil(0.5 * maxG))) || !(mpg >= 12)) return false;
    if (col === 'fgPct' || col === 'efg' || col === 'ts') return q.fga >= 3 * q.g;
    if (col === 'tpPct') return q.tpa >= 1.5 * q.g;
    if (col === 'ftPct') return q.fta >= 1.5 * q.g;
    if (col === 'twoPct') return q.twoPa >= 2 * q.g;
    if (col === 'offRtg' || col === 'defRtg' || col === 'netRtg') return q.poss >= 200;
    if (col === 'dfgPct') return q.sd >= 5 * q.g;
    return true;
  }

  function table(save, query) {
    var q = Object.assign({ view: 'players', category: 'traditional', mode: 'perGame' }, query || {});
    if (MODES[q.view].indexOf(q.mode) === -1) q.mode = 'perGame';
    if (!COLUMNS[q.view][q.category]) q.category = 'traditional';         // shot defense: teams only; defense: players and teams
    var cols = COLUMNS[q.view][q.category];
    var sort = q.sort && cols.concat([C('name', '', '', 'text')]).some(function (c) { return c.id === q.sort.key; }) ? q.sort : DEFAULT_SORT[q.view];
    if (!cols.some(function (c) { return c.id === sort.key; })) sort = { key: q.view === 'teams' ? 'winPct' : q.category === 'defense' ? 'defl' : 'gp', dir: 'desc' };
    var b = bucket(save, q.year, q.type, false);
    var out = { rows: [], columns: cols, sort: sort, coverage: coverage(save, q.year, q.type), mode: q.mode, total: 0 };
    if (!b) return out;
    var rows = q.view === 'players' ? playerRowsOf(save, b, q) : q.view === 'teams' ? teamRowsOf(save, b, q) : lineupRowsOf(save, b, q);
    out.total = rows.length;
    // filters
    var needle = fold(q.search).trim();
    rows = rows.filter(function (r) {
      if (q.team && !r.teams.some(function (t) { return t.id === q.team; })) return false;
      if (q.conference && !r.teams.some(function (t) { return t.conference === q.conference; })) return false;
      if (q.division && !r.teams.some(function (t) { return t.division === q.division; })) return false;
      if (q.position && r.kind === 'player' && r.v.pos !== q.position) return false;
      if (q.minGp && !(r.q.g >= q.minGp)) return false;
      if (q.minMin && !((r.kind === 'player' ? r.q.mp : r.kind === 'lineup' ? r.q.mp : 0) >= q.minMin || r.kind === 'team')) return false;
      if (q.minPoss && r.kind === 'lineup' && !(r.q.poss >= q.minPoss)) return false;
      if (needle && fold(r.name + ' ' + r.teams.map(function (t) { return t.abbr + ' ' + t.name; }).join(' ')).indexOf(needle) === -1) return false;
      return true;
    });
    // sort (nulls last either way) and rank (ties share)
    var key = sort.key, sign = sort.dir === 'asc' ? 1 : -1;
    function val(r) { return key === 'name' ? r.name : r.v[key]; }
    rows.sort(function (x, y) {
      var a = val(x), c = val(y);
      if (a == null && c == null) return x.name.localeCompare(y.name);
      if (a == null) return 1; if (c == null) return -1;
      if (typeof a === 'string') return sign * a.localeCompare(c) || x.name.localeCompare(y.name);
      return sign * (a - c) || x.name.localeCompare(y.name);
    });
    rows.forEach(function (r, i) {
      var prev = rows[i - 1];
      r.rank = val(r) == null ? null : prev && prev.rank != null && val(prev) === val(r) ? prev.rank : i + 1;
    });
    // highlighting: percentile among qualified rows, by which direction is better
    var maxG = q.category === 'shotDefense' ? Object.keys(b.sq || {}).reduce(function (m, k) { return Math.max(m, b.sq[k][0]); }, 0)
      : q.category === 'defense' ? Object.keys(b.dt && b.dt.t || {}).reduce(function (m, k) { return Math.max(m, b.dt.t[k][0]); }, 0) : maxTeamGames(b);
    cols.forEach(function (c) {
      if (!c.better) return;
      var pool = rows.filter(function (r) { return r.v[c.id] != null && qualifies(q.view, q.category, r, c.id, maxG); });
      if (pool.length < 6) return;
      var vals = pool.map(function (r) { return r.v[c.id]; }).sort(function (a, z) { return a - z; });
      pool.forEach(function (r) {
        var x = r.v[c.id], below = 0, equal = 0;
        for (var i = 0; i < vals.length; i++) { if (vals[i] < x) below++; else if (vals[i] === x) equal++; }
        var pct = (below + 0.5 * equal) / vals.length;
        if (c.better === 'low') pct = 1 - pct;
        var tier = pct >= 0.9 ? 'elite' : pct >= 0.7 ? 'good' : pct <= 0.1 ? 'bad' : pct <= 0.25 ? 'poor' : null;
        if (tier) (r.hl || (r.hl = {}))[c.id] = tier;
      });
    });
    out.rows = rows;
    return out;
  }

  return {
    VERSION: VERSION, TYPES: TYPES, TYPE_LABELS: TYPE_LABELS, PHASE_TYPE: PHASE_TYPE, ON_COUNT: ON_COUNT,
    ensure: ensure, bucket: bucket, trackEvents: trackEvents, reconcile: reconcile,
    recordGame: recordGame, backfill: backfill, backfillExtra: backfillExtra, backfillShotDefense: backfillShotDefense, shotDefenseCoverage: shotDefenseCoverage,
    backfillDefense: backfillDefense, defenseCoverage: defenseCoverage, playerDefense: playerDefense, defenseLine: defenseLine, types: types, years: years, coverage: coverage, csType: csType,
    COLUMNS: COLUMNS, MODES: MODES, MODE_LABELS: MODE_LABELS, DEFAULT_SORT: DEFAULT_SORT, UNAVAILABLE: UNAVAILABLE,
    table: table, teamAge: teamAge
  };
});
