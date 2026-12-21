/* ==========================================================================
   HOOPS DYNASTY — Watch List (model: no DOM)
   The user's private scouting list: players, teams (and, later, picks) the
   front office is following, the reasons why (categories, custom labels,
   notes), what they looked like when added, and a feed of alerts about real
   events that touch them. Purely informational: nothing here changes a
   player, a team, a trade decision or a simulation.

   Stored in the save:
     save.watchlist = { version,
       players: { [playerId]: Entry },   keyed by permanent ids: a trade, signing,
       teams:   { [teamId]: Entry },     release, draft or retirement never drops one
       picks:   { [pickId]: Entry },     draft picks by permanent asset id (HDTrades' pick book)
       games:   { [gameId]: { id, added, note } },  matchups the user marked to watch
       radar:   { presets: [{ id, name, filters }] },  saved League Radar filters (HDWatchRadar)
       labels:  [string],                the user's custom labels (shared by players and teams)
       alerts:  [Alert],                 newest last, capped at CONFIG.maxAlerts
       nextAlert,                        alert id counter
       txSeq,                            the last transaction (seq) already read
       seen:    { [playerId]: State },   last observed state of each watched player
       intel:   { [id]: IntelState },    what the analysis alerts last saw (players; 'team:<id>' for teams)
       cool:    { [key]: date },         alert cooldowns (CONFIG.cooldown days per kind)
       prefs:   { frequency } }          notification frequency (FREQUENCIES)
     Entry = { id, added (in-game date), seasonYear, categories: [id], labels: [string],
               note, notedAt, muted, archived (retirement date) | null,
               snap,                     what the player / team / pick looked like when added
                                         (written once, never regenerated)
               history: [Snap] }         a snapshot each CONFIG.history.every days while watched
                                         (actual values at the time; thinned past CONFIG.history.max)
     Alert = { id 'wa-<n>', key (dedupe), date (in-game), seasonYear, kind 'player'|'team',
               entityId, category, importance 1-3, headline, detail, read }
                                         (alerts from before importance existed count as 2)
     State = { injury (injury id | null), request (trade-request date | null),
               finalYear (season of a final-year alert | null), eligible (bool | null), teamId }

   Alerts (process, daily from HDGameSim.advanceDay) come only from things that happened:
     · the transaction log (HDTransactions, read from txSeq on): trades, signings, re-signings,
       options, extensions, releases, waivers, claims, buyouts, the draft, expansion
       selections, retirement, entering coaching. Text: HDTransactions.describe.
     · a watched player's own record: a new injury (HDInjuries: the injury, the trainer's
       estimate, the return date), clearance to return, a new trade request (the same
       record HDMorale writes; low morale alone is never called a request), the start of a
       contract's final season, and the end of the waiting period after a signing (HDTrades).
     · the analysis in HDWatchIntel, only when it changes (see that module for the methods):
       hot / cold streaks, breakout, slump, regression risk, role changes (starting lineup,
       minutes), career milestones reached (the news thresholds), a place in an official
       award-race snapshot (#1, entering the top 5), mood dropping to Unhappy, a role
       complaint (the user's own players only: CPU complaints are private), and a CPU
       team's official strategy changing. Signals start quiet: the first look at a player
       records the current state without alerting. Repeats wait out CONFIG.cooldown.
     · watched picks: a trade moving one (the transaction's pickIds), entering or leaving the
       projected lottery (standings to date, labelled projected), the official order after the
       lottery (labelled official), and its use on draft night (the selection).
     · watched games: the final result once played.
     · rivalries (HDRivalries): a watched team's or player's rivalry reaching a new class
       (Established and up), reigniting, or a head-to-head streak milestone; today's game
       against an Established (or hotter) rival or a playoff rematch; a watched player's team
       facing his Established player rival. Developing rivalries never alert.
   Notification frequency (prefs.frequency) decides which alerts are delivered (counted in
   the badge and shown by default); the rest are held, never deleted:
     'all' every alert at once · 'significant' importance 2+ · 'daily' the morning after ·
     'weekly' the next Monday digest · 'muted' none (the feed still lists them on request).
   Muted entries keep their place but produce no alerts. Nothing is invented: a field the
   game doesn't track is shown as "—" by the UI.

   Trade status (tradeStatus), from the user's point of view:
     'request'     Confirmed Trade Request   (the player asked; HDMorale record)
     'block'       Confirmed Trade Block     (on the USER's trading block; CPU teams don't keep one)
     'untouchable' Untouchable               (the user's own list)
     'ineligible'  Trade Ineligible          (HDTrades.playerIssue: no-trade clause, 10-day deal,
                                              recently signed, expiring in the offseason, no contract)
     'opportunity' Potential Trade Opportunity  analysis only (never a claim that the team is
                                              shopping him): a team whose official direction (HDTrades)
                                              is rebuilding, and a veteran (28+) or a contract in its
                                              final season
     'unavailable' Not Actively Available
     'free-agent' / 'prospect' / 'retired'    not on a roster
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      Season: require('./season.js'), Tx: require('./transactions.js'), Contracts: require('./contracts.js'),
      Injuries: require('./injuries.js'), Trades: require('./trades.js'), CareerStats: require('./career-stats.js'),
      Standings: require('./standings.js'), Power: require('./power-rankings.js'), Roster: require('./roster.js'),
      Morale: require('./morale.js'), Draft: require('./draft.js'), LS: require('./league-stats.js'), Intel: require('./watchlist-intel.js'),
      Radar: require('./watchlist-radar.js'), Rivalries: require('./rivalries.js')
    } : {
      Season: root.HDSeason, Tx: root.HDTransactions, Contracts: root.HDContracts, Injuries: root.HDInjuries,
      Trades: root.HDTrades, CareerStats: root.HDCareerStats, Standings: root.HDStandings, Power: root.HDPowerRankings,
      Roster: root.HDRoster, Morale: root.HDMorale, Draft: root.HDDraft, LS: root.HDLeagueStats, Intel: root.HDWatchIntel, Radar: root.HDWatchRadar,
      Rivalries: root.HDRivalries
    };
  });
  if (node) module.exports = api;
  else root.HDWatchList = api;
})(typeof self !== 'undefined' ? self : this, function (depsOf) {
  'use strict';

  var VERSION = 1;
  var CONFIG = { maxAlerts: 500, maxNote: 1000, maxLabel: 24, maxLabels: 40,
    cooldown: { streak: 21, trend: 30, role: 14, award: 14, mood: 21, direction: 21, pick: 7 },
    history: { every: 7, max: 60 }, maxGames: 200, maxPresets: 20, maxPresetName: 40 };
  var FREQUENCIES = [
    { id: 'all', label: 'All alerts' }, { id: 'significant', label: 'Significant only' }, { id: 'daily', label: 'Daily digest' },
    { id: 'weekly', label: 'Weekly digest' }, { id: 'muted', label: 'Muted' }
  ];
  var FREQ_IDS = FREQUENCIES.map(function (f) { return f.id; });
  var IMPORTANCE = [{ id: 1, label: 'Minor' }, { id: 2, label: 'Notable' }, { id: 3, label: 'Major' }];
  var cache = null;
  function deps() { return cache || (cache = depsOf()); }

  var PLAYER_CATEGORIES = [
    { id: 'general', label: 'General Interest' },
    { id: 'trade-target', label: 'Trade Target' },
    { id: 'contract', label: 'Contract Watch' },
    { id: 'upcoming-fa', label: 'Upcoming Free Agent' },
    { id: 'breakout', label: 'Breakout Candidate' },
    { id: 'regression', label: 'Regression Watch' },
    { id: 'injury', label: 'Injury Watch' },
    { id: 'draft-prospect', label: 'Draft Prospect' },
    { id: 'hot', label: 'Hot Streak' },
    { id: 'cold', label: 'Cold Streak' },
    { id: 'award', label: 'Award Watch' },
    { id: 'milestone', label: 'Milestone Watch' }
  ];
  var TEAM_CATEGORIES = [
    { id: 'contender', label: 'Championship Contender' },
    { id: 'buyer', label: 'Potential Buyer' },
    { id: 'seller', label: 'Potential Seller' },
    { id: 'rebuilding', label: 'Rebuilding Team' },
    { id: 'fringe', label: 'Fringe Playoff Team' },
    { id: 'rival', label: 'Division Rival' },
    { id: 'partner', label: 'Trade Partner' },
    { id: 'picks', label: 'Draft Pick Watch' },
    { id: 'opponent', label: 'Upcoming Opponent' },
    { id: 'financial', label: 'Financial Watch' }
  ];
  var ALERT_CATEGORIES = [
    { id: 'all', label: 'All' },
    { id: 'trade', label: 'Trades' },
    { id: 'contract', label: 'Contracts & Free Agency' },
    { id: 'injury', label: 'Injuries' },
    { id: 'roster', label: 'Roster Moves' },
    { id: 'morale', label: 'Morale & Trade Requests' },
    { id: 'performance', label: 'Performance & Role' },
    { id: 'milestone', label: 'Milestones & Awards' },
    { id: 'outlook', label: 'Team Strategy' },
    { id: 'pick', label: 'Draft Picks' },
    { id: 'matchup', label: 'Watched Games' },
    { id: 'rivalry', label: 'Rivalries' },
    { id: 'draft', label: 'Draft' },
    { id: 'retirement', label: 'Retirement' }
  ];
  var TRADE_STATUS = {
    'request': 'Confirmed Trade Request', 'block': 'Confirmed Trade Block', 'untouchable': 'Untouchable',
    'ineligible': 'Trade Ineligible', 'opportunity': 'Potential Trade Opportunity', 'unavailable': 'Not Actively Available',
    'free-agent': 'Free Agent', 'prospect': 'Draft Prospect', 'retired': 'Retired', 'own': 'Your Roster'
  };
  // transaction category -> alert category
  var TX_ALERT = { 'trades': 'trade', 'contracts': 'contract', 'free-agency': 'contract', 'roster': 'roster', 'draft': 'draft', 'retirement': 'retirement' };

  function catIds(list) { return list.map(function (c) { return c.id; }); }
  var PCAT = catIds(PLAYER_CATEGORIES), TCAT = catIds(TEAM_CATEGORIES);

  /* --- store ------------------------------------------------------------------ */

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function maxSeq(save) {
    return ((save.transactions && save.transactions.items) || []).reduce(function (m, t) { return Math.max(m, t.seq || 0); }, 0);
  }
  function ensure(save) {
    var w = save.watchlist;
    if (!isObj(w)) w = save.watchlist = {};
    if (w.version !== VERSION) w.version = VERSION;
    if (!isObj(w.players)) w.players = {};
    if (!isObj(w.teams)) w.teams = {};
    if (!isObj(w.picks)) w.picks = {};
    if (!isObj(w.games)) w.games = {};
    if (!isObj(w.radar)) w.radar = {};
    if (!Array.isArray(w.radar.presets)) w.radar.presets = [];
    if (!Array.isArray(w.labels)) w.labels = [];
    if (!Array.isArray(w.alerts)) w.alerts = [];
    if (!Number.isInteger(w.nextAlert) || w.nextAlert < 1) w.nextAlert = 1;
    if (!Number.isInteger(w.txSeq) || w.txSeq < 0) w.txSeq = maxSeq(save);   // history before the list existed isn't news
    if (!isObj(w.seen)) w.seen = {};
    if (!isObj(w.intel)) w.intel = {};
    if (!isObj(w.cool)) w.cool = {};
    if (!isObj(w.prefs)) w.prefs = {};
    if (FREQ_IDS.indexOf(w.prefs.frequency) === -1) w.prefs.frequency = 'all';
    return w;
  }
  function validEntry(e, cats) {
    return isObj(e) && typeof e.id === 'string' && typeof e.added === 'string' && Array.isArray(e.categories) &&
      e.categories.every(function (c) { return cats.indexOf(c) !== -1; }) && Array.isArray(e.labels) && typeof e.note === 'string';
  }
  function isValid(w) {
    if (!isObj(w) || !isObj(w.players) || !isObj(w.teams) || !Array.isArray(w.labels) || !Array.isArray(w.alerts) || !isObj(w.seen)) return false;
    if (!Number.isInteger(w.nextAlert) || !Number.isInteger(w.txSeq)) return false;
    if (w.prefs !== undefined && (!isObj(w.prefs) || FREQ_IDS.indexOf(w.prefs.frequency) === -1)) return false;
    if ((w.intel !== undefined && !isObj(w.intel)) || (w.cool !== undefined && !isObj(w.cool))) return false;
    if (w.picks !== undefined && (!isObj(w.picks) || !Object.keys(w.picks).every(function (k) { return validEntry(w.picks[k], []) && w.picks[k].id === k; }))) return false;
    if (w.games !== undefined && (!isObj(w.games) || !Object.keys(w.games).every(function (k) { return isObj(w.games[k]) && w.games[k].id === k && typeof w.games[k].added === 'string'; }))) return false;
    if (w.radar !== undefined && (!isObj(w.radar) || !Array.isArray(w.radar.presets) || !w.radar.presets.every(function (x) { return isObj(x) && typeof x.id === 'string' && typeof x.name === 'string' && isObj(x.filters); }))) return false;
    var allE = [w.players, w.teams, w.picks || {}];
    if (!allE.every(function (b) { return Object.keys(b).every(function (k) { return b[k].history === undefined || Array.isArray(b[k].history); }); })) return false;
    if (!Object.keys(w.players).every(function (k) { return validEntry(w.players[k], PCAT) && w.players[k].id === k; })) return false;
    if (!Object.keys(w.teams).every(function (k) { return validEntry(w.teams[k], TCAT) && w.teams[k].id === k; })) return false;
    return w.alerts.every(function (a) { return isObj(a) && typeof a.id === 'string' && typeof a.key === 'string' && ['player', 'team', 'pick', 'game'].indexOf(a.kind) !== -1 && typeof a.headline === 'string'; });
  }

  /* --- lookups ---------------------------------------------------------------- */

  function today(save) { return save.calendar.currentDate; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  /** -> { player, where: 'roster'|'free-agent'|'prospect'|'retired' } | null */
  function findPlayer(save, id) {
    var lists = [['roster', save.players], ['free-agent', save.freeAgents], ['prospect', save.draft && save.draft.prospects], ['retired', save.retiredPlayers]];
    for (var i = 0; i < lists.length; i++) {
      var p = (lists[i][1] || []).filter(function (q) { return q.id === id; })[0];
      if (p) return { player: p, where: lists[i][0] === 'roster' && !p.teamId ? 'free-agent' : lists[i][0] };
    }
    return null;
  }
  function fullName(p) { return p ? ((p.firstName || '') + ' ' + (p.lastName || '')).trim() : ''; }
  function teamName(save, id) { var t = teamById(save, id); return t ? (t.fullName || ((t.city || '') + ' ' + (t.name || '')).trim()) : ''; }

  /* --- facts (all from the authoritative modules) ----------------------------- */

  // Ratings the user is allowed to see: a prospect through the user's scouts (HDDraft.view)
  function visibleRatings(save, found) {
    var p = found.player;
    if (found.where === 'prospect') {
      var D = deps().Draft, v = D && D.view ? D.view(save, save.userTeamId, p) : null;
      return v ? { ovr: v.overall, pot: v.potential, scouted: true } : { ovr: null, pot: null, scouted: true };
    }
    return { ovr: typeof p.overall === 'number' ? p.overall : null, pot: typeof p.potential === 'number' ? p.potential : null, scouted: false };
  }
  function seasonLine(save, pid, Y) {
    var CS = deps().CareerStats;
    if (!CS || !save.careerStats) return null;
    var rows = CS.playerRows(save, pid, 'regular').rows || [];
    rows = rows.filter(function (x) { return x.seasonYear === Y && (x.kind === 'season' || x.kind === 'combined'); });
    var r = rows.filter(function (x) { return x.kind === 'combined'; })[0] || rows[0];   // traded: the season's combined line
    return r ? r.line : null;
  }
  function statsOf(save, pid, Y) {
    var l = seasonLine(save, pid, Y);
    if (!l || !l.totals.g) return { gp: 0, mpg: null, ppg: null, rpg: null, apg: null, ts: null, per: null, bpm: null, usg: null };
    var g = l.perGame, a = l.advanced || {};
    return { gp: l.totals.g, mpg: g.mp, ppg: g.pts, rpg: g.trb, apg: g.ast, ts: a.ts == null ? null : a.ts, per: a.per == null ? null : a.per,
      bpm: a.bpm == null ? null : a.bpm, usg: a.usgPct == null ? null : a.usgPct };
  }
  function lastLiveYear(c) {
    var live = (c.years || []).filter(function (y) { return y.optionStatus !== 'declined'; });
    return live.length ? live[live.length - 1].seasonYear : null;
  }
  function contractOf(save, pid) {
    var K = deps().Contracts, Y = save.calendar.seasonYear;
    if (!K || !save.contracts) return null;
    var c = K.activeContract(save, pid);
    if (!c) return null;
    var yr = K.yearFor(c, Y) || c.years[0], fa = K.freeAgency(c), last = lastLiveYear(c);
    return { id: c.id, salary: yr ? yr.salary : null, lastSeason: last, faYear: fa.year, faStatus: fa.status,
      options: fa.conditional, finalYear: last === Y, tenDay: !!c.term };
  }
  function moraleOf(save, p) {
    var M = deps().Morale;
    if (!M || !save.morale || !p.teamId) return null;
    try { var ev = M.evaluate(save, p); return { value: ev.value, mood: ev.mood && ev.mood.label }; } catch (e) { return null; }
  }
  function injuryOf(save, p) {
    var I = deps().Injuries, inj = p.injury;
    if (!I || !inj) return null;
    var st = I.status(save, p);
    if (!st) return null;
    return { id: inj.id || null, text: I.name(inj.code, inj.side), phrase: I.describe(inj.code, inj.side), returnDate: inj.returnDate, seasonEnding: !!st.seasonEnding,
      estimate: I.estimate(Math.max(1, deps().Season.daysBetween(today(save), inj.returnDate))) };
  }
  function requestActive(save, p) {
    var c = p.condition || {}, S = deps().Season;
    return !!(c.tradeRequestAt && c.tradeRequestAt >= S.isoDate(save.calendar.seasonYear, 7, 1));
  }
  function tradeStatus(save, found, C0) {
    if (!found) return 'unavailable';
    var p = found.player, T = deps().Trades;
    if (found.where === 'retired') return 'retired';
    if (found.where === 'prospect') return 'prospect';
    if (found.where === 'free-agent') return 'free-agent';
    if (requestActive(save, p)) return 'request';
    if (!T || !save.trades) return p.teamId === save.userTeamId ? 'own' : 'unavailable';
    if (p.teamId === save.userTeamId) {
      var st = T.statusOf(save, { kind: 'player', id: p.id });
      return st === 'block' ? 'block' : st === 'untouchable' ? 'untouchable' : 'own';
    }
    var C = C0 || T.context(save), issue = T.playerIssue(save, p, p.teamId, C);
    if (issue && issue !== 'not-on-team') return 'ineligible';
    var dir = T.direction(save, p.teamId, C), k = contractOf(save, p.id);
    if (dir === 'rebuilding' && ((p.age || 0) >= 28 || (k && k.finalYear))) return 'opportunity';
    return 'unavailable';
  }
  function tradeIssue(save, p, C) {
    var T = deps().Trades;
    if (!T || !save.trades || !p.teamId) return null;
    var issue = T.playerIssue(save, p, p.teamId, C || T.context(save));
    return issue && issue !== 'not-on-team' ? { code: issue, text: T.ISSUES[issue] || issue, until: issue === 'recently-signed' ? T.tradableFrom(save, p) : null } : null;
  }

  /** Everything the Players table shows for one watched player (current, never stored). */
  function playerRow(save, pid) {
    var w = ensure(save), e = w.players[pid], found = findPlayer(save, pid), Y = save.calendar.seasonYear;
    if (!found) return { id: pid, entry: e, missing: true, name: (e && e.snap && e.snap.name) || 'Unknown player' };
    var p = found.player, r = visibleRatings(save, found), k = found.where === 'roster' ? contractOf(save, pid) : null;
    var t = p.teamId ? teamById(save, p.teamId) : null;
    var status = tradeStatus(save, found);
    return {
      id: pid, entry: e, player: p, where: found.where, name: fullName(p), position: p.position || null, age: p.age == null ? null : p.age,
      teamId: p.teamId || null, teamAbbr: t ? t.abbreviation : null, ovr: r.ovr, pot: r.pot, scouted: r.scouted,
      stats: found.where === 'prospect' ? null : statsOf(save, pid, Y), contract: k,
      morale: found.where === 'roster' ? moraleOf(save, p) : null, injury: found.where === 'roster' ? injuryOf(save, p) : null,
      tradeStatus: status, tradeLabel: TRADE_STATUS[status], issue: status === 'ineligible' ? tradeIssue(save, p) : null,
      requestDate: status === 'request' ? p.condition.tradeRequestAt : null,
      latest: latestAlert(save, 'player', pid)
    };
  }
  function standingsOf(save, Y) {
    var S = deps().Standings;
    try { return S && save.schedule ? S.compute(save, Y) : null; } catch (e) { return null; }
  }
  function powerOf(save) { var P = deps().Power; try { return P && save.powerRankings ? P.current(save) : null; } catch (e) { return null; } }
  function payrollOf(save, tid) { var K = deps().Contracts; return K && save.contracts ? K.teamPayroll(save, tid, save.calendar.seasonYear) : null; }
  function capOf(save) {
    var c = save.finances && save.finances.config && save.finances.config.salaryCap;
    return typeof c === 'number' && c > 0 ? c : ((save.league && save.league.rules && save.league.rules.salaryCap) || null);
  }
  // Team ratings for the season (HDLeagueStats: pace, offensive / defensive / net rating). -> { teamId: v }
  function ratingsOf(save, Y) {
    var LS = deps().LS, out = {};
    if (!LS || !LS.table || !save.leagueStats) return out;
    try { LS.table(save, { view: 'teams', category: 'advanced', mode: 'perGame', year: Y == null ? save.calendar.seasonYear : Y, type: 'regular' }).rows.forEach(function (r) { out[r.id] = r.v; }); } catch (e) { /* no games yet: — */ }
    return out;
  }
  var DIR_LABEL = { contending: 'Contending', rebuilding: 'Rebuilding', middle: 'Middle of the pack' };
  /** Everything the Teams table shows for one watched team. ctx (optional) = { standings, power, ratings } computed once. */
  function teamRow(save, tid, ctx) {
    var w = ensure(save), e = w.teams[tid], t = teamById(save, tid), Y = save.calendar.seasonYear;
    if (!t) return { id: tid, entry: e, missing: true, name: (e && e.snap && e.snap.name) || 'Former team' };
    ctx = ctx || {};
    var st = ctx.standings === undefined ? standingsOf(save, Y) : ctx.standings, s = st && st.teams[tid];
    var pw = ctx.power === undefined ? powerOf(save) : ctx.power, pr = pw && pw.rows.filter(function (x) { return x.teamId === tid; })[0];
    var roster = (save.players || []).filter(function (p) { return p.teamId === tid; });
    var payroll = payrollOf(save, tid), cap = capOf(save), T = deps().Trades;
    var rt = (ctx.ratings === undefined ? ratingsOf(save, Y) : ctx.ratings)[tid] || {};
    function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
    var dir = T && save.trades ? T.direction(save, tid) : null;
    return {
      id: tid, entry: e, team: t, name: teamName(save, tid), abbr: t.abbreviation, user: tid === save.userTeamId,
      w: s ? s.w : null, l: s ? s.l : null, confRank: s ? s.confRank : null, conference: s ? s.conference : null,
      l10: s && s.l10 ? s.l10.w + '-' + s.l10.l : null, streak: s && s.streak && s.streak.type ? s.streak.type + s.streak.count : null,
      power: pr ? pr.rank : null, pace: num(rt.pace), ortg: num(rt.offRtg), drtg: num(rt.defRtg), net: num(rt.netRtg), ovr: roster.length ? deps().Roster.teamOverall(roster) : null,
      payroll: payroll, capSpace: payroll == null || cap == null ? null : cap - payroll,
      direction: tid === save.userTeamId ? null : dir, directionLabel: tid === save.userTeamId ? null : (DIR_LABEL[dir] || null),
      latest: latestAlert(save, 'team', tid)
    };
  }

  /* --- snapshots (written once, when added) ------------------------------------ */

  function playerSnap(save, pid) {
    var row = playerRow(save, pid);
    if (row.missing) return null;
    var s = row.stats || {};
    return { date: today(save), seasonYear: save.calendar.seasonYear, name: row.name, where: row.where, teamId: row.teamId, teamAbbr: row.teamAbbr,
      age: row.age, ovr: row.ovr, pot: row.pot, salary: row.contract ? row.contract.salary : null,
      faYear: row.contract ? row.contract.faYear : null, faStatus: row.contract ? row.contract.faStatus : null,
      morale: row.morale ? row.morale.value : null, gp: s.gp == null ? null : s.gp, ppg: s.ppg == null ? null : s.ppg,
      rpg: s.rpg == null ? null : s.rpg, apg: s.apg == null ? null : s.apg, tradeStatus: row.tradeStatus };
  }
  function teamSnap(save, tid) {
    var row = teamRow(save, tid);
    if (row.missing) return null;
    return { date: today(save), seasonYear: save.calendar.seasonYear, name: row.name, abbr: row.abbr, w: row.w, l: row.l,
      confRank: row.confRank, ovr: row.ovr, payroll: row.payroll, power: row.power, direction: row.direction };
  }
  function pickSnap(save, id) {
    var R = deps().Radar, info = R ? R.pickInfo(save, id) : null;
    if (!info) return null;
    var pr = info.projection;
    return { date: today(save), seasonYear: save.calendar.seasonYear, label: info.label, ownerId: info.ownerId, status: info.status,
      projection: pr.text, overall: pr.overall == null ? null : pr.overall, lottery: pr.lottery == null ? null : pr.lottery, official: !!pr.official };
  }
  function snapOf(save, kind, id) { return kind === 'player' ? playerSnap(save, id) : kind === 'team' ? teamSnap(save, id) : kind === 'pick' ? pickSnap(save, id) : null; }
  // "When added" vs now. -> [{ key, label, then, now }] (values raw; the UI formats them)
  var P_COMPARE = [['teamAbbr', 'Team'], ['age', 'Age'], ['ovr', 'Overall'], ['pot', 'Potential'], ['salary', 'Salary'], ['morale', 'Morale'],
    ['ppg', 'PPG'], ['rpg', 'RPG'], ['apg', 'APG'], ['tradeStatus', 'Trade status']];
  var T_COMPARE = [['record', 'Record'], ['confRank', 'Conference rank'], ['ovr', 'Team overall'], ['power', 'Power rank'], ['payroll', 'Payroll'], ['direction', 'Direction']];
  var K_COMPARE = [['ownerId', 'Owner'], ['projection', 'Projection'], ['status', 'Status']];
  function compare(save, kind, id) {
    var w = ensure(save), e = (bucket(w, kind) || {})[id];
    if (!e || !e.snap) return [];
    if (kind === 'pick') {
      var nk = pickSnap(save, id);
      if (!nk) return [];
      return K_COMPARE.map(function (c) { return { key: c[0], label: c[1], then: e.snap[c[0]] == null ? null : e.snap[c[0]], now: nk[c[0]] == null ? null : nk[c[0]] }; });
    }
    if (kind === 'player') {
      var r = playerRow(save, id);
      if (r.missing) return [];
      var s = r.stats || {};
      var now = { teamAbbr: r.teamAbbr, age: r.age, ovr: r.ovr, pot: r.pot, salary: r.contract ? r.contract.salary : null, morale: r.morale ? r.morale.value : null,
        ppg: s.ppg, rpg: s.rpg, apg: s.apg, tradeStatus: r.tradeStatus };
      return P_COMPARE.map(function (c) { return { key: c[0], label: c[1], then: e.snap[c[0]] == null ? null : e.snap[c[0]], now: now[c[0]] == null ? null : now[c[0]] }; });
    }
    var t = teamRow(save, id);
    if (t.missing) return [];
    var rec = function (o) { return o.w == null ? null : o.w + '-' + o.l; };
    var nowT = { record: rec(t), confRank: t.confRank, ovr: t.ovr, power: t.power, payroll: t.payroll, direction: t.direction };
    var thenT = Object.assign({ record: rec(e.snap) }, e.snap);
    return T_COMPARE.map(function (c) { return { key: c[0], label: c[1], then: thenT[c[0]] == null ? null : thenT[c[0]], now: nowT[c[0]] == null ? null : nowT[c[0]] }; });
  }

  /* --- editing ---------------------------------------------------------------- */

  function bucket(w, kind) { return kind === 'team' ? w.teams : kind === 'player' ? w.players : kind === 'pick' ? (w.picks || (w.picks = {})) : null; }
  function isWatched(save, kind, id) { var w = save.watchlist, b = w && bucket(w, kind); return !!(b && b[id]); }
  // C (optional): HDTrades.context, built once per pass
  function observe(save, pid, C) {
    var f = findPlayer(save, pid), p = f && f.player;
    if (!p) return null;
    var k = f.where === 'roster' ? contractOf(save, pid) : null, inj = f.where === 'roster' ? injuryOf(save, p) : null;
    var issue = f.where === 'roster' ? tradeIssue(save, p, C) : null;
    return { injury: inj ? (inj.id || inj.returnDate) : null, request: requestActive(save, p) ? p.condition.tradeRequestAt : null,
      finalYear: k && k.finalYear ? save.calendar.seasonYear : null, eligible: f.where === 'roster' ? !issue || issue.code !== 'recently-signed' : null,
      teamId: p.teamId || null, where: f.where };
  }
  /** Adds a player or team. -> { ok, reason } */
  function add(save, kind, id, categories) {
    var w = ensure(save), b = bucket(w, kind);
    if (!b) return { ok: false, reason: 'kind' };
    if (b[id]) return { ok: true, already: true };
    if (kind === 'player' && !findPlayer(save, id)) return { ok: false, reason: 'not-found' };
    if (kind === 'team' && !teamById(save, id)) return { ok: false, reason: 'not-found' };
    if (kind === 'pick' && !(deps().Radar && deps().Radar.pickInfo(save, id))) return { ok: false, reason: 'not-found' };
    var cats = (categories || []).filter(function (c) { return (kind === 'player' ? PCAT : kind === 'team' ? TCAT : []).indexOf(c) !== -1; });
    if (!cats.length && kind === 'player') cats = [findPlayer(save, id).where === 'prospect' ? 'draft-prospect' : 'general'];
    b[id] = { id: id, added: today(save), seasonYear: save.calendar.seasonYear, categories: cats, labels: [], note: '', notedAt: null, muted: false,
      archived: kind === 'player' && findPlayer(save, id).where === 'retired' ? today(save) : null, snap: null, history: [] };
    b[id].snap = snapOf(save, kind, id);
    if (kind === 'player') w.seen[id] = observe(save, id);
    return { ok: true };
  }
  function remove(save, kind, id) {
    var w = ensure(save), b = bucket(w, kind);
    if (!b || !b[id]) return false;
    delete b[id];
    if (kind === 'player') delete w.seen[id];
    if (kind === 'pick') delete w.intel['pick:' + id];
    return true;
  }
  /** Toggles the star. -> true when now watched */
  function toggle(save, kind, id) {
    if (isWatched(save, kind, id)) { remove(save, kind, id); return false; }
    return add(save, kind, id).ok;
  }
  function setCategories(save, kind, id, cats) {
    var w = ensure(save), e = (bucket(w, kind) || {})[id], all = kind === 'player' ? PCAT : kind === 'team' ? TCAT : [];
    if (!e) return false;
    e.categories = all.filter(function (c) { return (cats || []).indexOf(c) !== -1; });
    return true;
  }
  function toggleCategory(save, kind, id, cat) {
    var e = (bucket(ensure(save), kind) || {})[id];
    if (!e) return false;
    var on = e.categories.indexOf(cat) === -1;
    return setCategories(save, kind, id, on ? e.categories.concat([cat]) : e.categories.filter(function (c) { return c !== cat; }));
  }
  function cleanLabel(text) { return String(text || '').replace(/\s+/g, ' ').trim().slice(0, CONFIG.maxLabel); }
  /** Adds a custom label to an entry (creating it in the shared list). -> label | null */
  function addLabel(save, kind, id, text) {
    var w = ensure(save), e = (bucket(w, kind) || {})[id], label = cleanLabel(text);
    if (!e || !label) return null;
    var existing = w.labels.filter(function (l) { return l.toLowerCase() === label.toLowerCase(); })[0];
    if (!existing) { if (w.labels.length >= CONFIG.maxLabels) return null; w.labels.push(label); existing = label; }
    if (e.labels.indexOf(existing) === -1) e.labels.push(existing);
    return existing;
  }
  function removeLabel(save, kind, id, label) {
    var w = ensure(save), e = (bucket(w, kind) || {})[id];
    if (!e) return false;
    e.labels = e.labels.filter(function (l) { return l !== label; });
    // a label nothing uses any more leaves the shared list
    var used = [w.players, w.teams, w.picks].some(function (b) { return Object.keys(b).some(function (k) { return b[k].labels.indexOf(label) !== -1; }); });
    if (!used) w.labels = w.labels.filter(function (l) { return l !== label; });
    return true;
  }
  function setNote(save, kind, id, text) {
    var e = (bucket(ensure(save), kind) || {})[id];
    if (!e) return false;
    e.note = String(text || '').slice(0, CONFIG.maxNote);
    e.notedAt = e.note ? today(save) : null;
    return true;
  }
  function setMuted(save, kind, id, muted) {
    var e = (bucket(ensure(save), kind) || {})[id];
    if (!e) return false;
    e.muted = !!muted;
    return true;
  }

  /* --- alerts ----------------------------------------------------------------- */

  function seasonOfDate(save, date) { var Tx = deps().Tx; return Tx && Tx.seasonOf ? Tx.seasonOf(date) : save.calendar.seasonYear; }
  function push(save, a) {
    var w = ensure(save);
    if (w.alerts.some(function (x) { return x.key === a.key; })) return null;
    var alert = { id: 'wa-' + w.nextAlert++, key: a.key, date: a.date || today(save), seasonYear: seasonOfDate(save, a.date || today(save)),
      kind: a.kind, entityId: a.entityId, category: a.category, importance: a.importance || 2, headline: a.headline, detail: a.detail || '', read: false };
    w.alerts.push(alert);
    if (w.alerts.length > CONFIG.maxAlerts) w.alerts.splice(0, w.alerts.length - CONFIG.maxAlerts);
    return alert;
  }
  function latestAlert(save, kind, id) {
    var list = (save.watchlist && save.watchlist.alerts) || [];
    for (var i = list.length - 1; i >= 0; i--) if (list[i].kind === kind && list[i].entityId === id) return list[i];
    return null;
  }
  function live(w, kind, id) { var e = bucket(w, kind)[id]; return e && !e.muted ? e : null; }
  function playerNameIn(save, tx, pid) { var f = findPlayer(save, pid); return f ? fullName(f.player) : (tx.playerNames && tx.playerNames[pid]) || 'A player'; }

  function fromTransactions(save) {
    var w = ensure(save), Tx = deps().Tx, out = [];
    var items = (save.transactions && save.transactions.items) || [];
    var fresh = items.filter(function (t) { return (t.seq || 0) > w.txSeq && !t.preDynasty; });
    fresh.sort(function (a, b) { return a.seq - b.seq; });
    fresh.forEach(function (tx) {
      var type = Tx.TYPES[tx.type], cat = (type && TX_ALERT[type.category]) || 'roster', covered = {};
      var imp = cat === 'trade' || cat === 'retirement' ? 3 : 2;
      tx.playerIds.forEach(function (pid) {
        if (!live(w, 'player', pid)) return;
        var text = Tx.textOf(Tx.describe(save, tx, pid));
        var a = push(save, { key: 'tx:' + tx.id + ':' + pid, date: tx.date, kind: 'player', entityId: pid, category: cat, importance: imp,
          headline: playerNameIn(save, tx, pid) + ': ' + ((type && type.label) || 'Transaction'), detail: text });
        if (a) out.push(a);
        covered[pid] = true;
      });
      var teams = tx.fromTeamIds.concat(tx.toTeamIds).filter(function (id, i, arr) { return id && arr.indexOf(id) === i; });
      teams.forEach(function (tid) {
        if (!live(w, 'team', tid)) return;
        var pid = tx.playerIds[0];
        var text = pid ? playerNameIn(save, tx, pid) + ': ' + Tx.textOf(Tx.describe(save, tx, pid)) : ((type && type.label) || 'Transaction');
        var a = push(save, { key: 'tx:' + tx.id + ':' + tid, date: tx.date, kind: 'team', entityId: tid, category: cat, importance: imp,
          headline: (teamName(save, tid) || (tx.teamNames && tx.teamNames[tid]) || 'Team') + ': ' + ((type && type.label) || 'Transaction'), detail: text });
        if (a) out.push(a);
      });
      (tx.pickIds || []).forEach(function (kid) {
        if (!live(w, 'pick', kid)) return;
        var R = deps().Radar, info = R && R.pickInfo(save, kid), to = info ? info.ownerId : null;
        var a = push(save, { key: 'tx:' + tx.id + ':' + kid, date: tx.date, kind: 'pick', entityId: kid, category: 'pick', importance: 3,
          headline: (info ? info.label : kid) + ': Traded', detail: 'Now owned by the ' + (teamName(save, to) || 'new team') + '.' });
        if (a) out.push(a);
      });
      w.txSeq = Math.max(w.txSeq, tx.seq || 0);
    });
    return out;
  }
  function fmt(iso) { var S = deps().Season; return S && S.formatDate ? S.formatDate(iso, 'long') : iso; }
  function fromState(save, date) {
    var w = ensure(save), out = [], ids = Object.keys(w.players), T = deps().Trades;
    var C = ids.length && T && save.trades ? T.context(save) : null;
    ids.forEach(function (pid) {
      var e = w.players[pid], f = findPlayer(save, pid);
      if (f && f.where === 'retired' && !e.archived) e.archived = f.player.retiredDate || date;
      var now = observe(save, pid, C), was = w.seen[pid] || {};
      w.seen[pid] = now;
      if (!now || e.muted || e.archived) return;
      var p = f.player, nm = fullName(p);
      function add2(key, cat, headline, detail, imp) { var a = push(save, { key: key + ':' + pid, date: date, kind: 'player', entityId: pid, category: cat, importance: imp || 2, headline: nm + ': ' + headline, detail: detail }); if (a) out.push(a); }
      if (now.injury && now.injury !== was.injury) {
        var inj = injuryOf(save, p);
        add2('injury:' + now.injury, 'injury', 'Injured', 'Out with ' + inj.phrase + (inj.seasonEnding ? ' — expected to miss the rest of the season.' : ' — ' + inj.estimate + ' (expected back ' + fmt(inj.returnDate) + ').'), inj.seasonEnding || deps().Season.daysBetween(date, inj.returnDate) > 30 ? 3 : 2);
      } else if (!now.injury && was.injury && now.where === 'roster' && was.where === 'roster') {
        add2('healthy:' + was.injury, 'injury', 'Cleared to return', 'Back from injury and available to play.');
      }
      if (now.request && now.request !== was.request) add2('request:' + now.request, 'morale', 'Trade request', 'Asked to be traded on ' + fmt(now.request) + '.', 3);
      if (now.finalYear && now.finalYear !== was.finalYear && was.where) {
        var k = contractOf(save, pid);
        add2('final-year:' + now.finalYear, 'contract', 'Final contract season', 'Entering the last season of the contract' + (k && k.faStatus ? ' — ' + (k.faStatus === 'RFA' ? 'restricted' : 'unrestricted') + ' free agent in the ' + k.faYear + ' offseason.' : '.'), 1);
      }
      if (now.eligible === true && was.eligible === false && now.teamId === was.teamId) add2('tradable:' + date, 'trade', 'Now trade-eligible', 'The waiting period after signing has ended.', 1);
    });
    return out;
  }
  function cooled(w, key, date, days) {
    var last = w.cool[key];
    if (last && deps().Season.daysBetween(last, date) < days) return false;
    w.cool[key] = date;
    return true;
  }
  var SIGNAL_ALERT = {   // signal id -> [category, cooldown kind, importance]
    hot: ['performance', 'streak', 1], cold: ['performance', 'streak', 1], breakout: ['performance', 'trend', 2],
    slump: ['performance', 'trend', 2], regression: ['performance', 'trend', 1]
  };
  /** Analysis alerts (HDWatchIntel): only on a change, after the first look; with cooldowns. */
  function fromIntel(save, date) {
    var w = ensure(save), I = deps().Intel, out = [], CD = CONFIG.cooldown;
    if (!I) return out;
    var idx = null, Y = save.calendar.seasonYear;
    function emit(kind, id, key, cat, imp, headline, detail) {
      var a = push(save, { key: key, date: date, kind: kind, entityId: id, category: cat, importance: imp, headline: headline, detail: detail });
      if (a) out.push(a);
    }
    Object.keys(w.players).forEach(function (pid) {
      var e = w.players[pid], f = findPlayer(save, pid);
      if (!f || f.where !== 'roster' || e.archived) { delete w.intel[pid]; return; }
      var p = f.player, nm = fullName(p), st = w.intel[pid], first = !st;
      idx = idx || I.index(save, Y);
      var gp = (idx[pid] || []).length;
      var mood = I.morale(save, p), ms = I.reached(save, pid);
      var ranks = {}, awardDate = null;
      I.awardRanks(save, pid, Y).forEach(function (r) { ranks[r.award] = r.rank; awardDate = r.date; });
      var races = save.awards && save.awards.seasons && save.awards.seasons[Y] && save.awards.seasons[Y].races;
      var raceDate = races ? Object.keys(races).map(function (k) { return races[k].date; }).sort().pop() || null : null;
      if (first) st = w.intel[pid] = { y: Y, gp: -1, sig: {}, role: null, ms: ms, mood: mood && mood.mood ? mood.mood.id : null,
        complaint: mood ? mood.complaintAt : null, raceDate: raceDate, ranks: ranks };
      if (st.y !== Y) { st.y = Y; st.gp = 0; st.sig = {}; st.role = null; st.ranks = {}; st.raceDate = null; }
      var quiet = first || e.muted;
      // performance (only after a new game since the last look)
      if (gp !== st.gp) {
        var tr = I.trends(save, pid, idx, p.age), now = {};
        tr.signals.forEach(function (sg) {
          now[sg.id] = true;
          var m = SIGNAL_ALERT[sg.id];
          if (quiet || st.sig[sg.id] || !m || !cooled(w, sg.id + ':' + pid, date, CD[m[1]])) return;
          emit('player', pid, 'sig:' + sg.id + ':' + pid + ':' + date, m[0], m[2], nm + ': ' + sg.label, sg.detail);
        });
        st.sig = now;
        var r = I.role(save, pid, idx, p.teamId), ch = r && r.change;
        if (ch && ch !== st.role && !quiet && cooled(w, 'role:' + ch + ':' + pid, date, CD.role)) {
          emit('player', pid, 'role:' + ch + ':' + pid + ':' + date, 'performance', ch === 'starter' || ch === 'bench' ? 2 : 1, nm + ': ' + r.label, r.detail);
        }
        st.role = ch || null;
        st.gp = gp;
      }
      // milestones reached
      Object.keys(ms).forEach(function (k) {
        if (!quiet && ms[k] > (st.ms[k] || 0)) {
          var where = I.fullHistory(save, p) ? ' career ' : ' in the league: ';
          emit('player', pid, 'milestone:' + pid + ':' + k + ':' + ms[k], 'milestone', 2, nm + ': ' + ms[k].toLocaleString('en-US') + ' ' + MILESTONE_NAMES[k],
            'Reached ' + ms[k].toLocaleString('en-US') + where + MILESTONE_NAMES[k] + ' (regular season and playoffs' + (I.fullHistory(save, p) ? '' : ', games in this league only') + ').');
        }
      });
      st.ms = ms;
      // award races (a new official snapshot)
      if (raceDate && raceDate !== st.raceDate) {
        I.awardRanks(save, pid, Y).forEach(function (rk) {
          var prev = st.ranks[rk.award];
          if (quiet) return;
          if (rk.rank === 1 && prev !== 1 && cooled(w, 'award1:' + rk.award + ':' + pid, date, CD.award)) {
            emit('player', pid, 'award:' + rk.award + ':1:' + pid + ':' + rk.date, 'milestone', 3, nm + ': Leads the ' + rk.label + ' race', 'First in the ' + fmt(rk.date) + ' ' + rk.label + ' race update.');
          } else if (rk.rank <= 5 && rk.rank > 1 && (prev == null || prev > 5) && cooled(w, 'award5:' + rk.award + ':' + pid, date, CD.award)) {
            emit('player', pid, 'award:' + rk.award + ':5:' + pid + ':' + rk.date, 'milestone', 2, nm + ': Top 5 in the ' + rk.label + ' race', I.ordinal(rk.rank) + ' in the ' + fmt(rk.date) + ' ' + rk.label + ' race update.');
          }
        });
        st.ranks = ranks;
        st.raceDate = raceDate;
      }
      // morale (visible mood; complaints only for the user's own players)
      var moodId = mood && mood.mood ? mood.mood.id : null;
      if (!quiet && moodId === 'low' && st.mood && st.mood !== 'low' && cooled(w, 'mood:' + pid, date, CD.mood)) {
        emit('player', pid, 'mood:' + pid + ':' + date, 'morale', 2, nm + ': Unhappy', 'Morale fell to ' + mood.value + ' (' + mood.mood.label + ')' + (mood.concern ? ' — biggest concern: ' + mood.concern.label.toLowerCase() + '.' : '.'));
      }
      st.mood = moodId;
      var cmp = mood ? mood.complaintAt : null;
      if (!quiet && cmp && cmp !== st.complaint && p.teamId === save.userTeamId) {
        emit('player', pid, 'complaint:' + pid + ':' + cmp, 'morale', 2, nm + ': Complained about playing time', 'Raised the issue of playing time with the coaching staff on ' + fmt(cmp) + '.');
      }
      st.complaint = cmp;
    });
    // teams: the official CPU strategy changing
    var T = deps().Trades, C = null;
    Object.keys(w.teams).forEach(function (tid) {
      var e = w.teams[tid], key = 'team:' + tid;
      if (!T || !save.trades || tid === save.userTeamId || !teamById(save, tid)) return;
      C = C || T.context(save);
      var dir = T.direction(save, tid, C), st = w.intel[key];
      if (st && st.dir !== dir && !e.muted && cooled(w, 'dir:' + tid, date, CD.direction)) {
        emit('team', tid, 'dir:' + tid + ':' + date, 'outlook', 2, teamName(save, tid) + ': Now ' + DIR_LABEL[dir].toLowerCase(),
          'The front office’s official direction changed from ' + DIR_LABEL[st.dir].toLowerCase() + ' to ' + DIR_LABEL[dir].toLowerCase() + '.');
      }
      w.intel[key] = { dir: dir };
    });
    return out;
  }
  var MILESTONE_NAMES = { pts: 'points', trb: 'rebounds', ast: 'assists' };

  /** Daily (HDGameSim.advanceDay): new alerts from transactions, state changes and the analysis. -> [Alert] */
  function process(save, date) {
    if (!save.watchlist) return [];
    date = date || today(save);
    var a = fromTransactions(save);
    a = a.concat(fromState(save, date));
    a = a.concat(fromIntel(save, date));
    a = a.concat(fromPicks(save, date), fromGames(save, date), fromRivalries(save, date));
    snapshots(save, date);
    return a;
  }

  /* --- rivalries --------------------------------------------------------------- */

  // Rivalry developments for watched teams and players (scripts/rivalries.js records): a new
  // class (Established and up), a reignition and a head-to-head streak milestone since the entry
  // was added; today's games against an Established (or hotter) rival, a playoff rematch, and a
  // watched player's team facing his Established player rival. Developing rivalries stay quiet.
  function fromRivalries(save, date) {
    var w = ensure(save), RV = deps().Rivalries, S = deps().Season, out = [];
    if (!RV || !save.rivalries || !RV.settings(save).on) return out;
    var since = S.addDays(date, -3), RANK = { none: 0, developing: 1, established: 2, heated: 3, historic: 4 };
    function emit(a) { var x = push(save, a); if (x) out.push(x); }
    function events(kind, id, e, rows) {
      rows.forEach(function (row) {
        var r = row.rec, other = kind === 'team' ? teamName(save, row.opp) : (findPlayer(save, row.opp) ? fullName(findPlayer(save, row.opp).player) : 'a former player');
        r.events.forEach(function (ev) {
          if (ev.d < since || ev.d < e.added || ev.d > date) return;
          var lvl = ev.k === 'level' && RANK[ev.x.to] >= RANK.established, txt = RV.describe(save, r, ev), head = null, imp = 2;
          if (lvl) head = 'Rivalry with ' + other + ' is now ' + RV.classify(ev.x.v).label;
          else if (ev.k === 'reignited') { head = 'Rivalry with ' + other + ' reignited'; imp = 3; }
          else if (ev.k === 'streak') head = 'Head-to-head: ' + ev.x.n + ' straight ' + (ev.w === id ? 'wins over ' : 'losses to ') + other;
          if (!head) return;
          emit({ key: 'rv:' + kind + ':' + id + ':' + r.id + ':' + ev.k + ':' + (ev.k === 'level' ? ev.x.to + ':' : '') + (ev.g || ev.s || ev.d), date: ev.d, kind: kind, entityId: id,
            category: 'rivalry', importance: imp, headline: head, detail: txt });
        });
      });
    }
    var games = gamesOn(save, date);
    Object.keys(w.teams).forEach(function (id) {
      var e = live(w, 'team', id);
      if (!e || e.archived) return;
      events('team', id, e, RV.forTeam(save, id));
      games.forEach(function (g) {
        if (g.homeId !== id && g.awayId !== id) return;
        var fr = RV.forGame(save, g);
        if (!fr || fr.status !== 'active') return;
        var opp = g.homeId === id ? g.awayId : g.homeId, prior = RV.seriesHistory(save, fr.rec).length, post = g.phase !== 'regular' && g.phase !== 'preseason';
        if (post && prior) { if (RV.seriesOpener(save, g)) emit({ key: 'rv-game:' + id + ':' + g.id, date: date, kind: 'team', entityId: id, category: 'rivalry', importance: 2,
          headline: 'Playoff rematch with ' + teamName(save, opp) + ' today', detail: 'Their ' + ordinal(prior + 1) + ' postseason series; ' + (/^[AEIOU]/.test(fr.cls.label) ? 'an ' : 'a ') + fr.cls.label.toLowerCase() + ' rivalry (intensity ' + Math.round(fr.intensity) + ').' }); }
        else if (RANK[fr.cls.id] >= RANK.established && g.phase !== 'preseason') emit({ key: 'rv-game:' + id + ':' + g.id, date: date, kind: 'team', entityId: id, category: 'rivalry', importance: 1,
          headline: fr.cls.label + ' rivalry game today: ' + (g.homeId === id ? 'vs ' : 'at ') + teamName(save, opp), detail: 'Intensity ' + Math.round(fr.intensity) + ' (peak ' + Math.round(fr.rec.peak || 0) + ').' });
      });
    });
    Object.keys(w.players).forEach(function (id) {
      var e = live(w, 'player', id), f = findPlayer(save, id);
      if (!e || e.archived || !f) return;
      var rows = RV.forPlayer(save, id);
      events('player', id, e, rows);
      var tid = f.player.teamId;
      if (!tid) return;
      games.forEach(function (g) {
        if (g.phase === 'preseason' || (g.homeId !== tid && g.awayId !== tid)) return;
        var opp = g.homeId === tid ? g.awayId : g.homeId;
        rows.forEach(function (row) {
          var rp = findPlayer(save, row.opp);
          if (row.status !== 'active' || RANK[row.cls.id] < RANK.established || !rp || rp.player.teamId !== opp) return;
          emit({ key: 'rv-face:' + id + ':' + row.opp + ':' + g.id, date: date, kind: 'player', entityId: id, category: 'rivalry', importance: 1,
            headline: fullName(f.player) + ' faces ' + row.cls.label.toLowerCase() + ' rival ' + fullName(rp.player) + ' today',
            detail: (g.homeId === tid ? 'Home against ' : 'At ') + teamName(save, opp) + '. Rivalry intensity ' + Math.round(row.intensity) + '.' });
        });
      });
    });
    return out;
  }
  function gamesOn(save, date) {
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[save.calendar.seasonYear];
    return s ? (s.games || []).filter(function (g) { return g.date === date && g.status === 'scheduled'; }) : [];
  }
  function ordinal(n) { var x = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (x[(v - 20) % 10] || x[v] || x[0]); }

  /* --- picks, watched games, history ------------------------------------------- */

  function fromPicks(save, date) {
    var w = ensure(save), R = deps().Radar, out = [];
    if (!R) return out;
    Object.keys(w.picks).forEach(function (id) {
      var e = w.picks[id], info = R.pickInfo(save, id), key = 'pick:' + id;
      if (!info) return;
      var pr = info.projection, st = w.intel[key];
      var now = { mode: pr.mode, lottery: !!pr.lottery, overall: pr.overall == null ? null : pr.overall, status: info.status, year: info.year };
      w.intel[key] = now;
      if (!st || e.muted) return;
      function emit(k, imp, headline, detail) {
        var a = push(save, { key: 'pick:' + k + ':' + id, date: date, kind: 'pick', entityId: id, category: 'pick', importance: imp, headline: info.label + ': ' + headline, detail: detail });
        if (a) out.push(a);
      }
      if (now.status === 'used' && st.status !== 'used') {
        var y = save.draft && save.draft.years && save.draft.years[info.year], sel = y && (y.selections || []).filter(function (x) { return x.pickId === id; })[0];
        emit('used', 3, 'Used', sel ? 'Pick ' + sel.overall + ': ' + sel.name + ' (' + (sel.position || '—') + ') to the ' + (teamName(save, sel.teamId) || 'team') + '.' : 'Used in the ' + info.year + ' draft.');
        return;
      }
      if (pr.official && !(st.mode === 'official' || st.mode === 'complete')) {
        emit('official:' + info.year, 3, 'Official draft position', 'Pick ' + pr.overall + (pr.lottery ? ' after the lottery.' : ' in the official order.'));
        return;
      }
      if (!pr.official && st.mode === now.mode && st.lottery !== now.lottery && cooled(w, 'lot:' + id, date, CONFIG.cooldown.pick)) {
        emit((now.lottery ? 'in' : 'out') + ':' + date, 2, now.lottery ? 'Projected in the lottery' : 'Projected out of the lottery',
          'Projected at pick ' + now.overall + ' from the standings to date (a projection, not a lottery result).');
      }
    });
    return out;
  }
  function fromGames(save, date) {
    var w = ensure(save), R = deps().Radar, out = [];
    if (!R) return out;
    Object.keys(w.games).forEach(function (id) {
      var g = R.gameById(save, id);
      if (!g || g.status !== 'final') return;
      var a = push(save, { key: 'game:' + id, date: g.date, kind: 'game', entityId: id, category: 'matchup', importance: 2,
        headline: 'Watched game final: ' + teamName(save, g.awayId) + ' at ' + teamName(save, g.homeId), detail: R.resultText(save, g) + '.' });
      if (a) out.push(a);
    });
    return out;
  }
  function watchGame(save, id, on) {
    var w = ensure(save), R = deps().Radar, g = R && R.gameById(save, id);
    if (on === false) { if (!w.games[id]) return false; delete w.games[id]; return true; }
    if (!g || w.games[id] || Object.keys(w.games).length >= CONFIG.maxGames) return false;
    w.games[id] = { id: id, added: today(save), note: '' };
    return true;
  }
  function isGameWatched(save, id) { return !!(save.watchlist && save.watchlist.games && save.watchlist.games[id]); }
  /** Periodic snapshots: actual values today, never rewritten. */
  function snapshots(save, date, force) {
    var w = ensure(save), H = CONFIG.history, S = deps().Season;
    ['player', 'team', 'pick'].forEach(function (kind) {
      var b = bucket(w, kind);
      Object.keys(b).forEach(function (id) {
        var e = b[id];
        if (!Array.isArray(e.history)) e.history = [];
        if (kind === 'player' && e.archived && e.history.length && e.history[e.history.length - 1].date >= e.archived) return;
        var last = e.history[e.history.length - 1];
        if (!force && last && S.daysBetween(last.date, date) < H.every) return;
        if (!last && e.snap && S.daysBetween(e.snap.date, date) < H.every && !force) return;
        var snap = snapOf(save, kind, id);
        if (!snap) return;
        snap.date = date;
        e.history.push(snap);
        if (e.history.length > H.max) {
          var half = Math.floor(e.history.length / 2), old = e.history.slice(0, half).filter(function (x, i) { return i % 2 === 0; });
          e.history = old.concat(e.history.slice(half));
        }
      });
    });
  }
  /** History for the comparison view: when added, every stored snapshot, now. -> [Snap] (oldest first; the last is today, live) */
  function timeline(save, kind, id) {
    var e = (bucket(ensure(save), kind) || {})[id];
    if (!e) return [];
    var list = (e.snap ? [Object.assign({ point: 'added' }, e.snap)] : []).concat((e.history || []).map(function (x) { return Object.assign({ point: 'snapshot' }, x); }));
    var now = snapOf(save, kind, id);
    if (now && !(kind === 'player' && e.archived)) list.push(Object.assign({ point: 'now' }, now));
    return list;
  }

  /* --- League Radar presets ----------------------------------------------------- */

  function savePreset(save, name, filters) {
    var w = ensure(save), R = deps().Radar, nm = String(name || '').replace(/\s+/g, ' ').trim().slice(0, CONFIG.maxPresetName);
    if (!nm || !R || w.radar.presets.length >= CONFIG.maxPresets) return null;
    var f = R.cleanFilter(filters), clash = w.radar.presets.filter(function (x) { return x.name.toLowerCase() === nm.toLowerCase(); })[0];
    if (clash) { clash.filters = f; return clash; }
    var id = 'rp-' + (w.radar.presets.reduce(function (m, x) { var n = Number(String(x.id).slice(3)); return isFinite(n) ? Math.max(m, n) : m; }, 0) + 1);
    var p = { id: id, name: nm, filters: f };
    w.radar.presets.push(p);
    return p;
  }
  function removePreset(save, id) {
    var w = ensure(save), n = w.radar.presets.length;
    w.radar.presets = w.radar.presets.filter(function (x) { return x.id !== id; });
    return w.radar.presets.length < n;
  }

  /* --- notification frequency --------------------------------------------------- */

  function importanceOf(a) { return a.importance || 2; }
  /** When an alert is delivered under a frequency: its date, the next day, or the next Monday. */
  function deliveryDate(a, freq) {
    var S = deps().Season;
    if (freq === 'daily') return S.addDays(a.date, 1);
    if (freq === 'weekly') { var d = S.addDays(a.date, 1); while (S.weekday(d) !== 1) d = S.addDays(d, 1); return d; }
    return a.date;
  }
  function delivered(save, a, freq, now) {
    freq = freq || ensure(save).prefs.frequency;
    if (freq === 'muted') return false;
    if (freq === 'significant') return importanceOf(a) >= 2;
    return deliveryDate(a, freq) <= (now || today(save));
  }
  function setFrequency(save, freq) {
    if (FREQ_IDS.indexOf(freq) === -1) return false;
    ensure(save).prefs.frequency = freq;
    return true;
  }
  /** Held back by the frequency setting: { count, next (date of the next digest) | null } */
  function held(save) {
    var w = ensure(save), freq = w.prefs.frequency, now = today(save), next = null;
    var list = w.alerts.filter(function (a) { return !delivered(save, a, freq, now); });
    if (freq === 'daily' || freq === 'weekly') list.forEach(function (a) { var d = deliveryDate(a, freq); if (!next || d < next) next = d; });
    return { count: list.length, unread: list.filter(function (a) { return !a.read; }).length, next: next, frequency: freq };
  }

  function alerts(save, opts) {
    opts = opts || {};
    var w = ensure(save), now = today(save);
    return w.alerts.filter(function (a) {
      if (opts.category && opts.category !== 'all' && a.category !== opts.category) return false;
      if (opts.kind && a.kind !== opts.kind) return false;
      if (opts.unread && a.read) return false;
      if (opts.entityId && a.entityId !== opts.entityId) return false;
      if (opts.importance && importanceOf(a) < opts.importance) return false;
      if (opts.delivered && !delivered(save, a, null, now)) return false;
      return true;
    }).slice().reverse();
  }
  /** Unread alerts the frequency setting has delivered (the badge). */
  function unreadCount(save) {
    if (!save.watchlist) return 0;
    var w = ensure(save), now = today(save);
    return w.alerts.filter(function (a) { return !a.read && delivered(save, a, w.prefs.frequency, now); }).length;
  }
  function markRead(save, id, read) {
    var a = ensure(save).alerts.filter(function (x) { return x.id === id; })[0];
    if (!a) return false;
    a.read = read !== false;
    return true;
  }
  function markAllRead(save) { var n = 0; ensure(save).alerts.forEach(function (a) { if (!a.read) { a.read = true; n++; } }); return n; }
  function removeAlert(save, id) {
    var w = ensure(save), n = w.alerts.length;
    w.alerts = w.alerts.filter(function (a) { return a.id !== id; });
    return w.alerts.length < n;
  }

  /* --- overview --------------------------------------------------------------- */

  function overview(save) {
    var w = ensure(save), Y = save.calendar.seasonYear;
    var pids = Object.keys(w.players), active = pids.filter(function (id) { return !w.players[id].archived; });
    var upcoming = active.filter(function (id) {
      var e = w.players[id];
      if (e.categories.indexOf('upcoming-fa') !== -1) return true;
      var k = contractOf(save, id);
      return !!(k && k.faYear === Y + 1);
    });
    return {
      players: active.length, archived: pids.length - active.length, teams: Object.keys(w.teams).length, picks: Object.keys(w.picks).length, games: Object.keys(w.games).length, unread: unreadCount(save),
      tradeTargets: active.filter(function (id) { return w.players[id].categories.indexOf('trade-target') !== -1; }).length,
      upcomingFA: upcoming.length
    };
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, FREQUENCIES: FREQUENCIES, IMPORTANCE: IMPORTANCE, PLAYER_CATEGORIES: PLAYER_CATEGORIES, TEAM_CATEGORIES: TEAM_CATEGORIES, ALERT_CATEGORIES: ALERT_CATEGORIES,
    TRADE_STATUS: TRADE_STATUS,
    ensure: ensure, isValid: isValid, findPlayer: findPlayer, isWatched: isWatched, add: add, remove: remove, toggle: toggle,
    setCategories: setCategories, toggleCategory: toggleCategory, addLabel: addLabel, removeLabel: removeLabel, setNote: setNote, setMuted: setMuted,
    playerRow: playerRow, teamRow: teamRow, tradeStatus: tradeStatus, contractOf: contractOf, injuryOf: injuryOf, visibleRatings: visibleRatings,
    fullName: fullName, teamName: teamName, capOf: capOf, compare: compare, standingsOf: standingsOf, powerOf: powerOf, ratingsOf: ratingsOf,
    process: process, snapshots: snapshots, timeline: timeline, watchGame: watchGame, isGameWatched: isGameWatched,
    savePreset: savePreset, removePreset: removePreset, alerts: alerts, unreadCount: unreadCount, delivered: delivered, setFrequency: setFrequency, held: held, markRead: markRead, markAllRead: markAllRead, removeAlert: removeAlert,
    overview: overview
  };
});
