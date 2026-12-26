/* ==========================================================================
   HOOPS DYNASTY — game simulation service (dynasty integration)
   The single path from a scheduled game to a recorded result:
     HDEngine (possessions + events) -> HDGameLog (box score + play-by-play)
     -> HDSchedule.recordResult (score, standings, series) -> career stats
     -> league stats (Stats section: on-court and lineups) -> news. Instant simulation, Watch Live and day advancement all finish
   games through finish(), which is atomic and idempotent: a game that is
   already final is never simulated or recorded again.

     HDGameSim.canPlay(save, game)          -> { ok, reason }
     HDGameSim.start(save, gameId)          -> engine state (new or resumed)
     HDGameSim.finish(save, state, opts)    -> result
     HDGameSim.simulate(save, gameId, opts) -> result (instant)
     HDGameSim.simulateDay(save)            -> the rest of today's games
     HDGameSim.advanceDay(save)             -> finish today, move to tomorrow
     HDGameSim.simulateUntil(save, gameId)  -> advance until that game's date
     HDGameSim.FORCE_TRIES                  streams tried for a Commissioner Mode forced outcome (start)
     HDGameSim.simulateWeekend(save)        -> during All-Star Weekend: every event left, day by day
                                               through the All-Star Game (the calendar stops on game day)
   start() records the matchup as it stood at tip-off (scripts/matchup-snapshots.js), read-only.
   finish() keeps the rivalry at tip-off with the game record (rec.rivalry) and publishes rivalry
   stories (HDRivalries.stories); advanceDay adds the day's rivalry previews.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      engine: require('./game-engine.js'), log: require('./game-log.js'), schedule: require('./schedule.js'),
      season: require('./season.js'), dynasty: require('./dynasty.js'), news: require('./news.js'),
      contracts: require('./contracts.js'), stats: require('./stats.js'), morale: require('./morale.js'), allStar: require('./all-star.js'), standings: require('./standings.js'), energy: require('./energy.js'), leagueStats: require('./league-stats.js'),
      careerStats: require('./career-stats.js'), gameHighs: require('./game-highs.js'), injuries: require('./injuries.js'), suspensions: require('./suspensions.js'), commissioner: require('./commissioner.js'), freeAgency: require('./free-agency.js'),
      franchiseFinance: require('./franchise-finance.js'), awards: require('./awards.js'), newsEvents: require('./news-events.js'), trades: require('./trades.js'),
      draft: require('./draft.js'), expansion: require('./expansion.js'), snapshots: require('./matchup-snapshots.js'), honors: require('./honors.js'),
      gmOffice: require('./gm-office.js'), powerRankings: require('./power-rankings.js'), leagueRecords: require('./league-records.js'), teamOps: require('./team-ops.js'), reputation: require('./reputation.js'), watchlist: require('./watchlist.js'), rivalries: require('./rivalries.js'), development: require('./development.js'), retirement: require('./retirement.js'), hallOfFame: require('./hall-of-fame.js'), staff: require('./coaching-staff.js'), maternity: require('./maternity.js'), deaths: require('./deaths.js'), jerseys: require('./jerseys.js')
    } : { engine: root.HDEngine, log: root.HDGameLog, schedule: root.HDSchedule, season: root.HDSeason, dynasty: root.HDDynasty, news: root.HDNews,
      contracts: root.HDContracts, stats: root.HDStats, morale: root.HDMorale, allStar: root.HDAllStar, standings: root.HDStandings, energy: root.HDEnergy, leagueStats: root.HDLeagueStats, careerStats: root.HDCareerStats, gameHighs: root.HDGameHighs, injuries: root.HDInjuries, suspensions: root.HDSuspensions, commissioner: root.HDCommissioner, freeAgency: root.HDFreeAgency, franchiseFinance: root.HDFranchiseFinance, awards: root.HDAwards, newsEvents: root.HDNewsEvents, trades: root.HDTrades, draft: root.HDDraft, expansion: root.HDExpansion, snapshots: root.HDMatchupSnapshots, honors: root.HDHonors, gmOffice: root.HDGMOffice, powerRankings: root.HDPowerRankings, leagueRecords: root.HDLeagueRecords, teamOps: root.HDTeamOps, reputation: root.HDReputation, watchlist: root.HDWatchList, rivalries: root.HDRivalries, development: root.HDDevelopment, retirement: root.HDRetirement, hallOfFame: root.HDHallOfFame, staff: root.HDStaff, maternity: root.HDMaternity, deaths: root.HDDeaths, jerseys: root.HDJerseys };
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
      var forced = d.commissioner && save.commissioner && save.commissioner.forced ? d.commissioner.forcedFor(save, g.id) : null;
      st = forced ? forcedStart(save, g, forced) : d.engine.create(save, g);
      // the matchup as it stood at tip-off (scripts/matchup-snapshots.js; read-only, no randomness)
      if (d.snapshots && save.pregameSnapshots) d.snapshots.capture(save, g, st);
    }
    return st;
  }

  /**
   * A game with a Commissioner Mode forced outcome: the same tip-off snapshot played from the natural
   * stream, then salted streams (HDEngine.gameSeed), until one ends with the forced winner; the game
   * is then played for real from that stream (nothing is edited afterwards). Scratch runs never touch
   * the save. After FORCE_TRIES streams without one it is played naturally.
   */
  var FORCE_TRIES = 600;
  function forcedStart(save, g, f) {
    var E = deps().engine, base = JSON.stringify(E.snapshot(save, g)), want = f.winnerId === g.awayId ? 0 : 1;
    var from = function (salt) { var sn = JSON.parse(base); sn.rng = E.gameSeed(save, g, salt); return E.restore(sn); };
    for (var k = 0; k < FORCE_TRIES; k++) {
      var salt = k ? 'cm' + k : '', t = from(salt);
      E.run(t, 'end');
      if (t.score[want] > t.score[1 - want]) { f.salt = salt; f.tries = k + 1; f.result = 'forced'; return from(salt); }
    }
    f.salt = ''; f.tries = FORCE_TRIES; f.result = 'natural';
    return from('');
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
    // the rivalry as it stood at tip-off, kept with the record so its play-by-play reads the same later
    if (d.rivalries && save.rivalries && d.rivalries.gameContext) { var rvc = d.rivalries.gameContext(save, g); if (rvc) rec.rivalry = rvc; }
    d.log.store(save, rec);
    d.dynasty.recordGame(save, {
      id: g.id, seasonYear: g.seasonYear, competition: COMPETITION[g.phase] || 'regular', date: g.date,
      lead: d.careerStats && d.careerStats.leadFromState ? d.careerStats.leadFromState(st) : null,   // BPM's average lead
      away: { teamId: g.awayId, players: d.log.statLines(rec, 0) },
      home: { teamId: g.homeId, players: d.log.statLines(rec, 1) }
    });
    // Stats section: league box totals by season type, on-court and lineup splits (scripts/league-stats.js)
    if (d.leagueStats) d.leagueStats.recordGame(save, rec, st);
    // News Feed: career / league bests as they stood before this game (scripts/news-events.js)
    var pre = d.newsEvents ? d.newsEvents.beforeGame(save, rec) : null;
    // Player profile Game Highs: best single game per category (scripts/game-highs.js)
    if (d.gameHighs) d.gameHighs.recordGame(save, rec);
    // League Records: the record book's best single games (scripts/league-records.js)
    if (d.leagueRecords && save.leagueRecords) d.leagueRecords.recordGame(save, rec);
    // Finances: attendance, gate, arena and travel costs, fan hype (scripts/franchise-finance.js; idempotent)
    if (d.franchiseFinance && save.finances) d.franchiseFinance.recordGame(save, g);
    // Award races: a new snapshot once the date's regular-season games are all final (scripts/awards.js)
    if (d.awards && g.phase === 'regular') d.awards.update(save, g.date);
    publishNews(save, g, rec);
    // Rivalries: close games, overtimes, comebacks, buzzer-beaters, confrontations, series (scripts/rivalries.js)
    if (d.rivalries && save.rivalries) publishRivalries(save, d.rivalries.stories(save, d.rivalries.afterGame(save, g, rec, st)));
    // News Feed: clutch plays, performances, milestones, comebacks, series (scripts/news-events.js)
    if (d.newsEvents) d.newsEvents.afterGame(save, g, rec, st, pre);
    // Injuries from the game (engine v14 'injury' events; scripts/injuries.js)
    if (d.injuries && st.v >= 14) d.injuries.fromGame(save, { id: g.id, date: g.date, teams: st.teams }, st.events);
    // Suspensions: a game served for every suspended player on either team (scripts/suspensions.js)
    if (d.suspensions && save.suspensions) d.suspensions.afterGame(save, g);
    updateCondition(save, g, st);
    updatePhase(save);
    // News Feed: standings stories once every game on this date is final
    if (d.newsEvents && d.schedule.gamesOn(save, g.date).every(function (x) { return x.status === 'final' || x.status === 'canceled'; })) d.newsEvents.afterDay(save, g.date);
    if (opts.manual && d.standings) d.standings.syncLegacy(save);      // batch days sync once (advanceDay)
    return { recorded: true, game: g, record: rec };
  }

  /**
   * Energy + morale after a final (engine v3 only: older replays keep their
   * original effects). Each player's reduced minutes get a reason so morale
   * doesn't blame the coach for rest, fouls, ejections or a blowout.
   */
  function updateCondition(save, g, st) {
    var d = deps();
    if (!(st.v >= 3) || !d.energy) return;
    var reg = st.rules.periods, ot = Math.max(0, st.period - reg), margin = Math.abs(st.score[0] - st.score[1]);
    var players = [];
    st.teams.forEach(function (team, t) {
      if (!team || !team.players) return;
      team.players.forEach(function (p, i) {
        var s = st.stats[t][i], why = null;
        if (st.injured && st.injured[t][i]) why = 'injury';
        else if (st.out[t][i]) why = s.pf >= st.rules.foulLimit ? 'fouls' : 'ejection';
        else if (s.pf >= st.rules.foulLimit - 1) why = 'fouls';
        else if (typeof p.e0 === 'number' && p.e0 < 70) why = 'rest';
        else if (margin >= 20) why = 'blowout';
        players.push({ id: p.id, minutes: s.sec / 60, started: !!p.starter && !!st.played[t][i], e0: typeof p.e0 === 'number' ? p.e0 : 100, e1: st.energy[t][i], why: why, ot: ot });
      });
    });
    // engine v14: players out injured before the game aren't in it; they still get a 0-minute
    // entry marked 'injury' (morale doesn't count it against the coach)
    if (st.v >= 14) {
      var inGame = {}; players.forEach(function (x) { inGame[x.id] = 1; });
      save.players.forEach(function (p) {
        if (inGame[p.id] || (p.teamId !== g.awayId && p.teamId !== g.homeId)) return;
        var e = p.condition && typeof p.condition.energy === 'number' ? p.condition.energy : 100;
        players.push({ id: p.id, minutes: 0, started: false, e0: e, e1: e, why: 'injury', ot: ot });
      });
    }
    d.energy.afterGame(save, { gameId: g.id, date: g.date, ot: ot, players: players });
    if (d.morale && d.morale.afterGame && save.teams.some(function (t) { return t.id === g.homeId; })) {
      var issues = d.morale.afterGame(save, g.id, [g.awayId, g.homeId].filter(function (id) { return save.teams.some(function (t) { return t.id === id; }); }), g.date);
      if (d.news && issues.length) issues.forEach(function (x) {
        if (x.kind === 'trade-request') d.news.record(save, { type: 'trade-request', key: x.playerId + ':' + g.date, data: { playerId: x.playerId } });
      });
    }
  }

  function simulate(save, gameId, opts) {
    var st = start(save, gameId);
    deps().engine.run(st, 'end');
    return finish(save, st, opts);
  }

  /** Simulate the rest of today's games (in-progress ones are finished). */
  function simulateDay(save) {
    var d = deps(), out = [];
    if (d.allStar) { d.allStar.announceIfDue(save); d.allStar.simulateDay(save); }   // All-Star Weekend: rosters, then events left today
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
    d.season.bind(save);
    // a fired GM must accept a new job before the calendar moves (HDGMOffice)
    if (d.gmOffice && d.gmOffice.blocked(save)) return { played: 0, date: today(save), blocked: true };
    var played = simulateDay(save);
    var next = d.season.addDays(today(save), 1);
    // practice injuries and illness for teams that didn't play today; injuries that have healed by tomorrow
    if (d.injuries) {
      var busy = {};
      d.schedule.gamesOn(save, today(save)).forEach(function (g) { busy[g.awayId] = 1; busy[g.homeId] = 1; });
      d.injuries.practiceDay(save, today(save), busy);
      d.injuries.heal(save, next);
    }
    if (d.standings) d.standings.syncLegacy(save);
    if (d.energy) d.energy.recover(save, today(save), travelFor(save, next));   // tonight's rest
    d.dynasty.advanceDate(save, next);
    // pregnancy and maternity leave (scripts/maternity.js, own seeded streams; once per date): leaves that begin
    // or end today, then the day's announcements — before the hardship checks below see who is out
    if (d.maternity) d.maternity.process(save, next);
    // tragic death events (scripts/deaths.js; off by default, own seeded stream, once per date): before the
    // day's games, so nobody who passed away plays; CPU coaching follow-ups and moments of silence too
    if (d.deaths) d.deaths.process(save, next);
    if (d.rivalries && save.rivalries) {                                // trades between franchises; today's rivalry previews (scripts/rivalries.js)
      publishRivalries(save, d.rivalries.stories(save, d.rivalries.daily(save)));
      publishRivalries(save, d.rivalries.previews(save, next));
    }
    // waivers that cleared overnight (own seeded streams: game results are untouched)
    // offer sheets whose matching window ended, and CPU teams' signings, swaps, buyouts
    // and offer sheets during the regular season (same)
    // 10-day deals that ended, hardship checks, contract notices (before the CPU's moves: spots open up)
    if (d.freeAgency && save.freeAgents) { d.freeAgency.processWaivers(save, next); d.freeAgency.processSheets(save, next); d.freeAgency.processShortTerm(save, next); d.freeAgency.cpuMoves(save, next); }
    updatePhase(save);
    // retirements (scripts/retirement.js, own seeded streams): the season-end decisions the day the Finals
    // end — before expansion protection, the expansion draft, the draft and free agency — and unsigned
    // free agents once in season
    if (d.retirement) d.retirement.process(save, next);
    // the Hall of Fame ceremony, when the league holds it right after the Finals (scripts/hall-of-fame.js)
    if (d.hallOfFame) d.hallOfFame.process(save, next);
    // expansion (own seeded streams): the protection period after the Finals, the expansion draft
    // (before the lottery in an expansion year)
    if (d.expansion && save.expansion) d.expansion.process(save, next);
    // the draft (own seeded streams): the lottery on its day, a draft left unheld past draft night is completed
    if (d.draft && save.draft) d.draft.process(save, next);
    // trades (own seeded stream): proposals expire, CPU offers to you, CPU-to-CPU trades
    if (d.trades && save.trades) d.trades.process(save, next);
    // News Feed: the trade deadline countdown (a week out, the day before, passed; scripts/news-events.js)
    if (d.newsEvents && save.news) d.newsEvents.deadlineNews(save, next);
    // the GM Office: owner approval after your games, Hot Seat warnings, the season review (no randomness)
    if (d.gmOffice && save.gmOffice) d.gmOffice.process(save, next);
    // Power Rankings: the official week (opening night, every 7 days, the final one; no randomness)
    if (d.powerRankings && save.powerRankings) d.powerRankings.process(save, next);
    // weekly and monthly honors: every period that has ended, in order (scripts/honors.js; no randomness)
    if (d.honors && save.honors) d.honors.process(save, next);
    // preseason expectations (award races) follow roster moves until opening night
    if (d.awards && save.calendar.phase !== 'playoffs' && save.calendar.phase !== 'offseason') d.awards.snapshotExpectation(save);
    // the Watch List: alerts about today's transactions and watched players' injuries, requests, contracts (no randomness)
    if (d.watchlist && save.watchlist) d.watchlist.process(save, next);
    d.log.prune(save, next);
    if (d.snapshots) d.snapshots.prune(save);
    return { played: played.length, date: next };
  }

  /** -> fn(teamId): true when the team flies far tonight to play tomorrow (back-to-back travel). */
  function travelFor(save, nextDate) {
    var d = deps(), far = {};
    if (!d.schedule.context) return function () { return false; };
    d.schedule.gamesOn(save, nextDate).forEach(function (g) {
      [g.awayId, g.homeId].forEach(function (id) {
        var c = d.schedule.context(save, g, id);
        if (c && c.restDays === 0 && c.travelMiles >= d.energy.CONFIG.recovery.travelMiles) far[id] = true;
      });
    });
    return function (teamId) { return !!far[teamId]; };
  }

  /** Advance day by day until a game's date (its earlier games are simulated). */
  function simulateUntil(save, gameId) {
    var d = deps(), g = d.schedule.get(save, gameId);
    if (!canSimulateUntil(save, g)) return { advanced: 0, reason: g ? g.status : 'not-found' };
    var days = 0, played = 0;
    while (d.season.compareDates(today(save), g.date) < 0 && days < 400) { var a = advanceDay(save); if (a.blocked) break; played += a.played; days++; }
    // the game's own date is now current: it and that day's other games are left to play
    return { advanced: days, played: played, date: today(save) };
  }

  /** All-Star Weekend's remaining events, day by day (only between the weekend's first day and the game). */
  function simulateWeekend(save) {
    var d = deps(), dt = d.allStar && d.allStar.dates(save);
    if (!dt || d.season.compareDates(today(save), dt.friday) < 0 || d.season.compareDates(today(save), dt.sunday) > 0) return { days: 0, reason: 'not-weekend' };
    var days = 0;
    while (d.season.compareDates(today(save), dt.sunday) < 0 && days < 20) { var a = advanceDay(save); if (a.blocked) return { days: days, blocked: true }; days++; }
    simulateDay(save);                                      // the All-Star Game's day: its events, and the calendar stays here
    return { days: days, date: today(save) };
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
      // the regular season is over: final award results before any playoff game (scripts/awards.js)
      if (d.awards) d.awards.finalize(save);
      d.schedule.generatePostseason(save, Y);
      cal.phase = 'playoffs';
    }
    if (cal.phase === 'playoffs' && s.postseason && s.postseason.champion) {
      cal.phase = 'offseason';
      if (d.news) d.news.record(save, { type: 'championship', key: String(Y), data: { teamId: s.postseason.champion, seasonYear: Y } });
      if (d.awards && d.awards.finalsMvp) d.awards.finalsMvp(save, Y);      // Finals MVP from the Finals box scores
    }
  }

  /* --- milestones ("Advance to …") ---------------------------------------------------- */

  // nth weekday (0 = Sunday) of a month; n = -1 for the last one
  function nthWeekday(y, m, wd, n) {
    var Sn = deps().season;
    if (n > 0) { var first = Sn.isoDate(y, m, 1); return Sn.addDays(first, ((wd - Sn.weekday(first)) + 7) % 7 + (n - 1) * 7); }
    var last = Sn.isoDate(y, m, Sn.daysInMonth(y, m));
    return Sn.addDays(last, -(((Sn.weekday(last) - wd) + 7) % 7));
  }

  /**
   * Dates of the season's milestones (NBA-inspired):
   *   regular      opening night
   *   deadline     the season's trade deadline (HDSchedule.keyDates; absent when the league has none)
   *   allStar      All-Star Weekend (Friday)
   *   playoffs     first postseason day (play-in if enabled)
   *   lottery      draft lottery (HDSeason.dates: 2nd Monday of May; single calendar year: of October)
   *   draft        last Thursday of June (single calendar year: last Thursday of November)
   *   freeAgency   June 30 (single calendar year: November 30): free agency opens
   * -> [{ key, label, date }] in calendar order
   */
  function milestones(save, seasonYear) {
    var d = deps(), Y = seasonYear == null ? save.calendar.seasonYear : seasonYear;
    var s = d.schedule.season(save, Y), c = s && s.calendar;
    if (!c) return [];
    var k = d.schedule.keyDates(s);                       // same dates the Schedule shows
    var list = [
      { key: 'regular', label: 'Regular Season', date: c.opening },
      k.deadline ? { key: 'deadline', label: 'Trade Deadline', date: k.deadline } : null,
      k.allStarFriday ? { key: 'allStar', label: 'All-Star Weekend', date: k.allStarFriday } : null,
      { key: 'playoffs', label: 'Playoffs', date: (typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js')).ofSeason(s).playIn ? c.playInStart : c.playoffStart },
      expansionMilestones(save, Y, 'protection'),
      expansionMilestones(save, Y, 'expansionDraft'),
      draftRule(save, 'lottery') ? lotteryMilestone(save, Y) : null,
      draftRule(save, 'draft') ? { key: 'draft', label: 'Draft', date: d.season.dates(Y).draft } : null,
      { key: 'freeAgency', label: 'Free Agency', date: d.season.dates(Y).freeAgency }
    ].filter(Boolean);
    return list;
  }

  // In an expansion year the protection period and the expansion draft come after the Finals and the
  // lottery after the expansion draft (scripts/expansion.js); their dates are known once the Finals end.
  function expansionMilestones(save, Y, key) {
    var X = deps().expansion;
    if (!X || !save.expansion || !X.blocksLottery(save, Y + 1) && !X.draftOf(save, Y + 1)) return null;
    var t = X.timeline(save, Y + 1);
    if (key === 'protection') return t.protectionOpens ? { key: 'protection', label: 'Expansion Protection', date: t.protectionOpens } : null;
    return t.expansionDraft ? { key: 'expansionDraft', label: 'Expansion Draft', date: t.expansionDraft } : null;
  }
  // League Rules › Draft & Lottery: no lottery milestone without a lottery, no draft milestone without a draft
  function draftRule(save, what) {
    var DR = typeof module === 'object' && module.exports ? require('./draft-rules.js') : self.HDDraftRules, r = save.league && save.league.rules;
    if (!DR) return true;
    return what === 'lottery' ? DR.lotteryOn(r) : DR.read(r).draftEnabled === 'on';
  }
  function lotteryMilestone(save, Y) {
    var X = deps().expansion;
    if (X && save.expansion && (X.blocksLottery(save, Y + 1) || X.draftOf(save, Y + 1))) {
      var day = X.lotteryDay(save, Y + 1);
      return day ? { key: 'lottery', label: 'Draft Lottery', date: day } : null;
    }
    return { key: 'lottery', label: 'Draft Lottery', date: deps().season.dates(Y).lottery };
  }

  /** Same day next month (clamped to the month's length). */
  function addMonth(iso) {
    var Sn = deps().season, p = Sn.parseDate(iso);
    var y = p.month === 12 ? p.year + 1 : p.year, m = p.month === 12 ? 1 : p.month + 1;
    return Sn.isoDate(y, m, Math.min(p.day, Sn.daysInMonth(y, m)));
  }

  /** Every game of the season played (Finals included)? */
  function seasonComplete(save) {
    var s = deps().schedule.season(save, save.calendar.seasonYear);
    return !!(s && s.postseason && s.postseason.champion && s.games.every(function (g) { return PLAYABLE.indexOf(g.status) === -1; }));
  }

  /** Advance day by day until a date (that day's games are left to play). */
  function advanceTo(save, date, opts) {
    opts = opts || {};
    var Sn = deps().season, days = 0, played = 0;
    while (Sn.compareDates(today(save), date) < 0 && days < (opts.maxDays || 400)) { var a = advanceDay(save); if (a.blocked) break; played += a.played; days++; }
    return { days: days, played: played, date: today(save) };
  }

  /**
   * Season rollover: the lottery and the draft are held if they haven't been
   * (HDDraft.completeForRollover), archive rosters, move to the next season's
   * preseason, age players, run the offseason free agency (HDFreeAgency.offseason:
   * options, expirations, re-signings, signings from the pool), CPU rosters
   * trimmed to the maximum and the next draft class revealed (HDDraft.onNewSeason),
   * reset standings and season totals, apply scheduled rule changes and generate
   * the new schedule. Only once the season is complete. The next season's permanent
   * calendar entry (HDSeason: its format, from the rules in force next season, placed
   * after this one by infoAfter) is stored before the calendar moves.
   */
  function startNextSeason(save) {
    var d = deps(), Sn = d.season;
    if (!seasonComplete(save)) return { started: false, reason: 'season-in-progress' };
    if (d.gmOffice && save.gmOffice) {
      d.gmOffice.process(save, save.calendar.currentDate);          // the season review, if it hasn't run yet
      if (d.gmOffice.blocked(save)) return { started: false, reason: 'gm-fired' };
    }
    // an expansion season whose league can't be scheduled (e.g. an odd number of teams with an odd
    // season length): nothing changes until the league structure is fixed (Expansion → Realignment)
    if (d.expansion && save.expansion) {
      var blockers = d.expansion.seasonBlockers(save, save.calendar.seasonYear + 1);
      if (blockers.length) return { started: false, reason: 'expansion-structure', issues: blockers };
    }
    if (d.awards && d.awards.finalsMvp) d.awards.finalsMvp(save, save.calendar.seasonYear);   // a season that skipped it (older saves)
    Sn.bind(save);
    var oldYear = save.calendar.seasonYear, faDate = Sn.dates(oldYear).freeAgency;
    // close the season's books first: last paychecks, luxury tax, playoff / title hype, frozen history
    if (d.franchiseFinance && save.finances) d.franchiseFinance.closeSeason(save, save.calendar.currentDate);
    // retirements, if the season-end decisions haven't run yet (before the expansion and the draft)
    var retirement = d.retirement ? d.retirement.completeForRollover(save, save.calendar.seasonYear, save.calendar.currentDate) : null;
    if (d.expansion && save.expansion) d.expansion.completeForRollover(save);  // an expansion still pending: protection, the expansion draft
    var draft = d.draft && save.draft ? d.draft.completeForRollover(save) : null;      // rookies join for next season (not archived with this one)
    d.dynasty.archiveRosters(save);
    // player development (scripts/development.js): growth and aging once per offseason, after the
    // season's ratings are archived and before free agency, so re-signings see the new ratings
    var development = d.development ? d.development.offseason(save, oldYear, faDate) : null;
    // the next season's permanent calendar entry: the format it will be played in (a scheduled change
    // applies now), placed so it never overlaps this one (scripts/season.js infoAfter)
    var nextFormat = (d.dynasty.nextSeasonRules ? d.dynasty.nextSeasonRules(save) : save.league.rules).calendarFormat;
    var nextInfo = (save.league.calendars && save.league.calendars[oldYear + 1]) || Sn.infoAfter(Sn.info(oldYear), oldYear + 1, nextFormat);
    (save.league.calendars = save.league.calendars || {})[oldYear + 1] = nextInfo;
    Sn.bind(save);
    var nc = Sn.nextCalendar(save.calendar, nextInfo), Y = nc.seasonYear;
    save.calendar = nc;
    if (d.expansion && save.expansion) d.expansion.applyRealignment(save, Y);      // a planned realignment, before the schedule is made
    if (d.commissioner && save.commissioner) d.commissioner.applyTeamPlans(save, Y);   // commissioner relocations / realignment held for the offseason
    save.players.forEach(function (p) {
      p.age = p.birthDate && Sn.ageOn ? Sn.ageOn(p.birthDate, nc.currentDate) : p.age + 1;
      if (Number.isInteger(p.experience) && p.teamId && !(p.draft && p.draft.year >= Y)) p.experience += 1;   // this summer's draftees are rookies
    });
    // the new season's salary cap (annual growth, scripts/financial-rules.js), before free agency so
    // the summer's signings are made under it; contracts already signed don't change
    var capGrowth = d.dynasty.applyCapGrowth ? d.dynasty.applyCapGrowth(save, Y) : null;
    var resigned = 0, freeAgency = null;
    if (save.contracts && d.contracts) {
      // Free agency (scripts/free-agency.js): options, expirations, CPU re-signings and
      // signings from the pool; the user's unextended players reach free agency
      freeAgency = d.freeAgency.offseason(save, Y, faDate);
      resigned = freeAgency.resigned;
    }
    Object.keys(save.standings || {}).forEach(function (id) { save.standings[id] = { wins: 0, losses: 0, streak: { type: null, count: 0 }, conferenceRank: null }; });
    if (d.stats) save.stats.season = d.stats.initSeason(Y, save.teams, save.players);
    if (save.finances) save.finances.seasonYear = Y;
    d.dynasty.applyPendingRules(save);
    if (d.dynasty.recordFinanceSeason) d.dynasty.recordFinanceSeason(save, Y);   // the money rules this season is played under
    if (d.morale && d.morale.ensure) d.morale.ensure(save);
    if (d.energy) save.players.forEach(function (p) { var c = d.energy.cond(p); c.energy = 100; c.log = []; c.recovered = null; delete c.expect; c.low = 0; });  // a summer of rest
    if (d.morale && d.morale.ensureState) d.morale.ensureState(save);
    d.schedule.ensure(save);
    if (save.contracts && d.contracts.accrueTo) d.contracts.accrueTo(save, nc.currentDate);
    if (d.awards) d.awards.snapshotExpectation(save, Y);              // the new season's preseason expectations
    if (d.draft && save.draft) d.draft.onNewSeason(save);              // the next class is revealed (free agency trimmed CPU rosters)
    if (d.trades) d.trades.onNewSeason(save);                         // a new horizon year
    if (d.gmOffice && save.gmOffice) d.gmOffice.onNewSeason(save);    // the new season's mandates
    if (d.teamOps && save.teamOps) d.teamOps.onNewSeason(save);       // staff contracts and budgets
    if (d.staff && save.coaches) d.staff.onNewSeason(save, Y);         // new coaching candidates from the Coaches setting (scripts/personnel.js)
    if (d.reputation && save.reputation) d.reputation.onNewSeason(save);   // relationships drift back toward neutral
    if (d.rivalries && save.rivalries) {                                // award races, decay, dormancy
      publishRivalries(save, d.rivalries.stories(save, d.rivalries.daily(save).concat(d.rivalries.onNewSeason(save, oldYear))));
    }
    var farewells = d.retirement ? d.retirement.announce(save, Y, nc.currentDate) : [];   // prominent veterans' final seasons
    // the Hall of Fame induction ceremony of this offseason: after the draft and free agency (or the one
    // that should have run after the Finals); once per class year
    var hof = d.hallOfFame ? d.hallOfFame.completeForRollover(save, oldYear) : null;
    // CPU franchises retire their greats' numbers (scripts/jerseys.js), after the ceremony so a new member counts
    if (d.jerseys) d.jerseys.completeForRollover(save, oldYear);
    return { started: true, retirement: { retired: retirement && retirement.retired ? retirement.retired.length : 0, farewells: farewells.length },
      hallOfFame: hof && hof.ran ? { classYear: d.hallOfFame.classYearOf(oldYear), inductees: hof.inductees.length } : null, seasonYear: Y, capGrowth: capGrowth, resigned: resigned, freeAgency: freeAgency, draft: draft, development: development ? { applied: development.applied, players: development.players } : null };
  }

  /* --- news ------------------------------------------------------------------------ */

  function publishNews(save, g, rec) {
    var News = deps().news;
    if (!News || g.phase === 'preseason') return;
    var awayWon = rec.score[0] > rec.score[1];
    var winnerId = awayWon ? g.awayId : g.homeId, loserId = awayWon ? g.homeId : g.awayId;
    var mine = g.awayId === save.userTeamId || g.homeId === save.userTeamId;
    if (mine) News.record(save, { type: 'game-result', key: g.id, importance: 1, data: { winnerId: winnerId, loserId: loserId, winnerScore: Math.max.apply(null, rec.score), loserScore: Math.min.apply(null, rec.score), streak: 0 } });
  }

  // Rivalry stories (HDRivalries.stories / previews: real events and scheduled games only; once each)
  function publishRivalries(save, list) {
    var News = deps().news;
    if (!News || !list) return;
    list.forEach(function (st) { News.record(save, { type: 'story', key: 'rivalry:' + st.key, date: st.date, data: st }); });
  }

  return { COMPETITION: COMPETITION, milestones: milestones, addMonth: addMonth, seasonComplete: seasonComplete, advanceTo: advanceTo, startNextSeason: startNextSeason,
    FORCE_TRIES: FORCE_TRIES, canPlay: canPlay, canSimulateUntil: canSimulateUntil, start: start, suspend: suspend, finish: finish,
    simulate: simulate, simulateDay: simulateDay, advanceDay: advanceDay, simulateUntil: simulateUntil, simulateWeekend: simulateWeekend, earlierUnplayed: earlierUnplayed, updatePhase: updatePhase };
});
