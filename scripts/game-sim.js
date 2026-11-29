/* ==========================================================================
   HOOPS DYNASTY — game simulation service (dynasty integration)
   The single path from a scheduled game to a recorded result:
     HDEngine (possessions + events) -> HDGameLog (box score + play-by-play)
     -> HDSchedule.recordResult (score, standings, series) -> career stats
     -> news. Instant simulation, Watch Live and day advancement all finish
   games through finish(), which is atomic and idempotent: a game that is
   already final is never simulated or recorded again.

     HDGameSim.canPlay(save, game)          -> { ok, reason }
     HDGameSim.start(save, gameId)          -> engine state (new or resumed)
     HDGameSim.finish(save, state, opts)    -> result
     HDGameSim.simulate(save, gameId, opts) -> result (instant)
     HDGameSim.simulateDay(save)            -> the rest of today's games
     HDGameSim.advanceDay(save)             -> finish today, move to tomorrow
     HDGameSim.simulateUntil(save, gameId)  -> advance until that game's date
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      engine: require('./game-engine.js'), log: require('./game-log.js'), schedule: require('./schedule.js'),
      season: require('./season.js'), dynasty: require('./dynasty.js'), news: require('./news.js')
    } : { engine: root.HDEngine, log: root.HDGameLog, schedule: root.HDSchedule, season: root.HDSeason, dynasty: root.HDDynasty, news: root.HDNews };
  });
  if (node) module.exports = api;
  else root.HDGameSim = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var COMPETITION = { preseason: 'preseason', regular: 'regular', 'play-in': 'playoffs', playoffs: 'playoffs', finals: 'playoffs' };
  var PLAYABLE = ['scheduled', 'in-progress'];

  function today(save) { return save.calendar.currentDate; }

  /** Can this game be played now (Simulate / Watch Live)? */
  function canPlay(save, game) {
    if (!game) return { ok: false, reason: 'not-found' };
    if (game.status === 'final') return { ok: false, reason: 'final' };
    if (PLAYABLE.indexOf(game.status) === -1) return { ok: false, reason: game.status };
    var c = deps().season.compareDates(game.date, today(save));
    if (c > 0) return { ok: false, reason: 'future' };
    if (c < 0) return { ok: false, reason: 'past' };
    return { ok: true };
  }
  /** Can the dynasty be advanced up to this game's date ("Simulate Until Game")? */
  function canSimulateUntil(save, game) {
    return !!game && game.status === 'scheduled' && deps().season.compareDates(game.date, today(save)) > 0;
  }

  /** Engine state for a game: the saved in-progress game, or a fresh pregame. */
  function start(save, gameId) {
    var d = deps(), g = d.schedule.get(save, gameId);
    var check = canPlay(save, g);
    if (!check.ok) throw new Error('Game ' + gameId + ' can’t be played: ' + check.reason);
    var st = d.log.live(save, gameId);
    if (!st) {
      d.schedule.lockSpread(save, gameId, g.date);
      st = d.engine.create(save, g);
    }
    return st;
  }

  /** Persist an unfinished game so it can be resumed (score, clocks, lineups, RNG...). */
  function suspend(save, st) {
    var d = deps(), g = d.schedule.get(save, st.gameId);
    if (!g || g.status === 'final') return false;
    d.log.saveLive(save, st);
    if (st.period > 0) g.status = 'in-progress';
    return true;
  }

  /** Record a finished game everywhere (idempotent). */
  function finish(save, st, opts) {
    opts = opts || {};
    var d = deps(), g = d.schedule.get(save, st.gameId);
    if (!g) return { recorded: false, reason: 'not-found' };
    if (g.status === 'final' || (save.gameLog && save.gameLog.games[g.id])) return { recorded: false, reason: 'already-final' };
    if (!st.done) d.engine.run(st, 'end');
    var rec = d.log.pack(st, { spread: g.spread, manual: !!opts.manual });
    var res = d.schedule.recordResult(save, g.id, {
      awayScore: rec.score[0], homeScore: rec.score[1], periods: { away: rec.periods[0], home: rec.periods[1] },
      boxScoreRef: g.id, eventRef: g.id
    });
    if (!res.recorded) return res;
    d.log.store(save, rec);
    d.dynasty.recordGame(save, {
      id: g.id, seasonYear: g.seasonYear, competition: COMPETITION[g.phase] || 'regular', date: g.date,
      away: { teamId: g.awayId, players: d.log.statLines(rec, 0) },
      home: { teamId: g.homeId, players: d.log.statLines(rec, 1) }
    });
    publishNews(save, g, rec);
    updatePhase(save);
    return { recorded: true, game: g, record: rec };
  }

  function simulate(save, gameId, opts) {
    var st = start(save, gameId);
    deps().engine.run(st, 'end');
    return finish(save, st, opts);
  }

  /** Simulate the rest of today's games (in-progress ones are finished). */
  function simulateDay(save) {
    var d = deps(), out = [];
    d.schedule.gamesOn(save, today(save)).forEach(function (g) {
      if (PLAYABLE.indexOf(g.status) === -1) return;
      var r = simulate(save, g.id);
      if (r.recorded) out.push(r);
    });
    return out;
  }

  /** Finish today, then move to the next day (phases, contracts, pruning). */
  function advanceDay(save) {
    var d = deps();
    var played = simulateDay(save);
    var next = d.season.addDays(today(save), 1);
    d.dynasty.advanceDate(save, next);
    updatePhase(save);
    d.log.prune(save, next);
    return { played: played.length, date: next };
  }

  /** Advance day by day until a game's date (its earlier games are simulated). */
  function simulateUntil(save, gameId) {
    var d = deps(), g = d.schedule.get(save, gameId);
    if (!canSimulateUntil(save, g)) return { advanced: 0, reason: g ? g.status : 'not-found' };
    var days = 0, played = 0;
    while (d.season.compareDates(today(save), g.date) < 0 && days < 400) { played += advanceDay(save).played; days++; }
    // the game's own date is now current: it and that day's other games are left to play
    return { advanced: days, played: played, date: today(save) };
  }

  /** Is a game blocked because an earlier game (by tip-off) today is unplayed? (informational) */
  function earlierUnplayed(save, game) {
    var d = deps(), t = d.schedule.absoluteTime(game);
    return d.schedule.gamesOn(save, game.date).filter(function (x) {
      return x.id !== game.id && PLAYABLE.indexOf(x.status) !== -1 && d.schedule.absoluteTime(x) < t;
    });
  }

  /* --- phases ----------------------------------------------------------------------- */

  function updatePhase(save) {
    var d = deps(), cal = save.calendar, Y = cal.seasonYear;
    var s = d.schedule.season(save, Y);
    if (!s) return;
    if (cal.phase === 'preseason' && s.calendar && d.season.compareDates(cal.currentDate, s.calendar.opening) >= 0) cal.phase = 'regular-season';
    var regular = s.games.filter(function (g) { return g.phase === 'regular'; });
    if ((cal.phase === 'regular-season' || cal.phase === 'preseason') && regular.length && regular.every(function (g) { return g.status === 'final'; })) {
      d.schedule.generatePostseason(save, Y);
      cal.phase = 'playoffs';
    }
    if (cal.phase === 'playoffs' && s.postseason && s.postseason.champion) cal.phase = 'offseason';
  }

  /* --- news ------------------------------------------------------------------------ */

  function publishNews(save, g, rec) {
    var News = deps().news;
    if (!News || g.phase === 'preseason') return;
    var awayWon = rec.score[0] > rec.score[1];
    var winnerId = awayWon ? g.awayId : g.homeId, loserId = awayWon ? g.homeId : g.awayId;
    var mine = g.awayId === save.userTeamId || g.homeId === save.userTeamId;
    var streak = save.standings && save.standings[winnerId] && save.standings[winnerId].streak && g.phase === 'regular' ? save.standings[winnerId].streak.count : 0;
    if (mine || streak >= 8) {
      News.record(save, { type: 'game-result', key: g.id, data: { winnerId: winnerId, loserId: loserId, winnerScore: Math.max.apply(null, rec.score), loserScore: Math.min.apply(null, rec.score), streak: streak } });
    }
    // big individual nights
    rec.teams.forEach(function (team, t) {
      team.players.forEach(function (p, i) {
        var row = rec.box[t][i];
        if (!row) return;
        var pts = row[1], reb = row[8] + row[9], ast = row[10];
        var stat = pts >= (team.id === save.userTeamId ? 35 : 45) ? ['points', pts] : reb >= 22 ? ['rebounds', reb] : ast >= 17 ? ['assists', ast] : null;
        if (!stat || !save.players.some(function (x) { return x.id === p[0]; })) return;
        News.record(save, { type: 'performance', key: g.id + ':' + p[0], data: { playerId: p[0], stat: stat[0], value: stat[1], opponentId: rec.teams[1 - t].id, careerHigh: false } });
      });
    });
  }

  return { COMPETITION: COMPETITION, canPlay: canPlay, canSimulateUntil: canSimulateUntil, start: start, suspend: suspend, finish: finish,
    simulate: simulate, simulateDay: simulateDay, advanceDay: advanceDay, simulateUntil: simulateUntil, earlierUnplayed: earlierUnplayed, updatePhase: updatePhase };
});
