/* ==========================================================================
   HOOPS DYNASTY — League tab model (league-wide overview, team directory, calendar,
   leaders preview). No DOM; nothing stored here (official Power Rankings live in
   scripts/power-rankings.js). Every number comes from the module that owns it:

     standings, records, last 10, streak    HDStandings
     SRS                                    HDSRS
     strength of schedule                   HDSOS (played games)
     team ratings, pace, league averages    HDLeagueStats.table (teams; totals summed, so
                                            averages are league totals ÷ games / possessions)
     leaders                                HDCareerStats.leaderboard (the league-leader
                                            qualification: games, shot and minutes minimums
                                            scaled to games played)
     injuries                               HDInjuries.status
     payroll, cap space, hype, attendance   HDFranchiseFinance
     owners, coaches, GMs                   save.owners, save.coaches, save.trades.gms / save.gm
     dates                                  the season calendar (HDSchedule), HDGameSim.milestones,
                                            HDContractRules (10-day, guarantee dates), contract
                                            option deadline (June 29), free agency (June 30)

     HDLeague.header(save)          -> { name, seasonYear, seasonLabel, date, phase }
     HDLeague.overview(save)        -> counts, games, averages, champion
     HDLeague.LEADER_CATS           [ { id, label, pg, tot, fmt, statsCol, category } ]
     HDLeague.leaders(save, catId, mode, n)  -> { seasonYear, rows: [ { id, name, teamId, position, portrait, value, rank } ] }
     HDLeague.teams(save)           -> [ team directory rows ]
     HDLeague.calendar(save)        -> { events: [ { key, label, date, state, days, major } ], next }
     HDLeague.recentTransactions(save, n) -> [ significant completed transactions, newest first ]
     HDLeague.championships(save)   -> { teamId: count } (completed Finals only)
     HDLeague.powerTable(save)      -> { week, previous, rows } official Power Rankings (HDPowerRankings.current)
                                       with live record, last 10, streak, ratings, SOS and team overall
     HDLeague.injuryReport(save)    -> { date, tracked, rows, hardship: { teamId: status }, rules }
                                       every injured player today (rostered and free agents) from
                                       player.injury and HDInjuries.status (the only statuses the injury
                                       system has: Day-to-Day, Out, Out for the season); games missed =
                                       HDFreeAgency.gamesMissed (the hardship rule's own count); hardship
                                       eligibility / approval = HDFreeAgency.hardshipStatus
     HDLeague.transactionLog(save, q) -> { rows, total, seasons, types } completed transactions, newest
                                       first: save.transactions (records reconstructed when the league
                                       began are left out) plus head-coach changes from the coaches'
                                       dated career stints and the user's GM changes (gmOffice.history);
                                       q = { season, teamId, type (category or type id), from, to }
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    if (node) {
      return { PR: require('./power-rankings.js'), Standings: require('./standings.js'), SRS: require('./srs.js'), SOS: require('./sos.js'), LS: require('./league-stats.js'), CS: require('./career-stats.js'),
        Injuries: require('./injuries.js'), FF: require('./franchise-finance.js'), Dynasty: require('./dynasty.js'), Season: require('./season.js'),
        Schedule: require('./schedule.js'), Sim: require('./game-sim.js'), Rules: require('../data/contract-rules.js'), Identity: require('./player-identity.js'),
        Coaches: require('./coaches.js'), Roster: require('./roster.js'), FA: require('./free-agency.js'), TX: require('./transactions.js') };
    }
    return { PR: root.HDPowerRankings, Standings: root.HDStandings, SRS: root.HDSRS, SOS: root.HDSOS, LS: root.HDLeagueStats, CS: root.HDCareerStats, Injuries: root.HDInjuries,
      FF: root.HDFranchiseFinance, Dynasty: root.HDDynasty, Season: root.HDSeason, Schedule: root.HDSchedule, Sim: root.HDGameSim, Rules: root.HDContractRules,
      Identity: root.HDPlayerIdentity, Coaches: root.HDCoaches, Roster: root.HDRoster, FA: root.HDFreeAgency, TX: root.HDTransactions };
  });
  if (node) module.exports = api;
  else root.HDLeague = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';

  var cachedDeps = null;
  function deps() { return cachedDeps || (cachedDeps = depsFn()); }

  function seasonOf(save, Y) { var s = save.schedule && save.schedule.seasons; return s ? s[Y] || null : null; }
  function years(save) { return Object.keys(save.schedule && save.schedule.seasons || {}).map(Number).sort(function (a, b) { return a - b; }); }
  function regular(s) { return (s && s.games || []).filter(function (g) { return g.phase === 'regular' && g.status !== 'canceled'; }); }
  function nameOf(p) { var I = deps().Identity; return p ? (I && I.fullName ? I.fullName(p) : [p.firstName, p.lastName].join(' ')) : 'Unknown player'; }
  function findPlayer(save, pid) {
    var pools = [save.players, save.freeAgents, save.retiredPlayers];
    for (var i = 0; i < pools.length; i++) { var p = (pools[i] || []).filter(function (x) { return x.id === pid; })[0]; if (p) return p; }
    return null;
  }

  function header(save) {
    return { name: save.league && save.league.name || 'League', seasonYear: save.calendar.seasonYear, seasonLabel: save.calendar.seasonLabel,
      date: save.calendar.currentDate, phase: deps().Dynasty.phaseLabel(save.calendar.phase) };
  }

  // Champions: only completed Finals (a season's champion is set when its Finals end)
  function championships(save) {
    var out = {};
    years(save).forEach(function (Y) { var s = seasonOf(save, Y), c = s.postseason && s.postseason.champion; if (c) out[c] = (out[c] || 0) + 1; });
    return out;
  }

  // League per-team-game averages from summed team totals (never an average of team percentages)
  function averages(save, Y) {
    var LS = deps().LS, tr, adv;
    try {
      tr = LS.table(save, { view: 'teams', category: 'traditional', mode: 'totals', year: Y, type: 'regular' }).rows;
      adv = LS.table(save, { view: 'teams', category: 'advanced', mode: 'totals', year: Y, type: 'regular' }).rows;
    } catch (e) { return null; }
    var g = 0, pts = 0, poss = 0, paceW = 0, paceN = 0;
    tr.forEach(function (r) { g += r.v.gp || 0; pts += r.v.pts || 0; });
    adv.forEach(function (r) { poss += r.v.poss || 0; if (r.v.pace != null && r.v.gp) { paceW += r.v.pace * r.v.gp; paceN += r.v.gp; } });
    if (!g) return null;
    return { ppg: pts / g, pace: paceN ? paceW / paceN : null, offRtg: poss > 0 ? 100 * pts / poss : null, teamGames: g };
  }

  function overview(save) {
    var D = deps(), Y = save.calendar.seasonYear, s = seasonOf(save, Y), reg = regular(s);
    var done = reg.filter(function (g) { return g.status === 'final'; }).length;
    var injured = (save.players || []).filter(function (p) { return p.teamId && D.Injuries.status(save, p); });
    var champ = null;
    years(save).slice().reverse().some(function (y) { var c = seasonOf(save, y).postseason; if (c && c.champion) { champ = { teamId: c.champion, seasonYear: y, identity: seasonOf(save, y).teams[c.champion] || null }; return true; } return false; });
    return {
      seasonYear: Y, franchises: (save.teams || []).length,
      rostered: (save.players || []).filter(function (p) { return p.teamId; }).length,
      freeAgents: (save.freeAgents || []).length,
      injured: injured.length, injuredOut: injured.filter(function (p) { var st = D.Injuries.status(save, p); return st && !st.dayToDay; }).length,
      gamesPlayed: done, gamesRemaining: reg.length - done, gamesTotal: reg.length,
      averages: averages(save, Y), champion: champ
    };
  }

  /* --- leaders ---------------------------------------------------------------------------- */

  // pg / tot: HDCareerStats leader keys; statsCol: the Stats section column; category: its table
  var LEADER_CATS = [
    { id: 'pts', label: 'Points', pg: 'pg.pts', tot: 'tot.pts', fmt: 'n', statsCol: 'pts', category: 'traditional' },
    { id: 'reb', label: 'Rebounds', pg: 'pg.trb', tot: 'tot.trb', fmt: 'n', statsCol: 'reb', category: 'traditional' },
    { id: 'ast', label: 'Assists', pg: 'pg.ast', tot: 'tot.ast', fmt: 'n', statsCol: 'ast', category: 'traditional' },
    { id: 'stl', label: 'Steals', pg: 'pg.stl', tot: 'tot.stl', fmt: 'n', statsCol: 'stl', category: 'traditional' },
    { id: 'blk', label: 'Blocks', pg: 'pg.blk', tot: 'tot.blk', fmt: 'n', statsCol: 'blk', category: 'traditional' },
    { id: 'tpm', label: 'Three-pointers made', pg: 'pg.tp', tot: 'tot.tp', fmt: 'n', statsCol: 'tpm', category: 'traditional' },
    { id: 'fgPct', label: 'Field goal %', pg: 'pct.fg', tot: null, fmt: 'pct', statsCol: 'fgPct', category: 'traditional' },
    { id: 'tpPct', label: 'Three-point %', pg: 'pct.tp', tot: null, fmt: 'pct', statsCol: 'tpPct', category: 'traditional' },
    { id: 'ftPct', label: 'Free throw %', pg: 'pct.ft', tot: null, fmt: 'pct', statsCol: 'ftPct', category: 'traditional' },
    { id: 'min', label: 'Minutes', pg: 'pg.mp', tot: 'tot.mp', fmt: 'n', statsCol: 'min', category: 'traditional' },
    { id: 'per', label: 'Player Efficiency Rating', pg: 'adv.per', tot: null, fmt: 'd1', statsCol: 'per', category: 'advanced' },
    { id: 'ws', label: 'Win Shares', pg: null, tot: 'adv.ws', fmt: 'd1', statsCol: 'ws', category: 'advanced' },
    { id: 'bpm', label: 'Box Plus/Minus', pg: 'adv.bpm', tot: null, fmt: 'signed1', statsCol: 'bpm', category: 'advanced' },
    { id: 'vorp', label: 'VORP', pg: null, tot: 'adv.vorp', fmt: 'd1', statsCol: 'vorp', category: 'advanced' }
  ];

  // The season the leaders are for: the current one once it has regular-season games, else the last one that did
  function leaderSeason(save) {
    var c = save.careerStats && save.careerStats.teams || {}, ys = {};
    Object.keys(c).forEach(function (k) { var p = k.split('|'); if (p[1] === 'regular' && c[k].g > 0) ys[p[0]] = 1; });
    var list = Object.keys(ys).map(Number).sort(function (a, b) { return b - a; });
    return list.length ? (ys[save.calendar.seasonYear] ? save.calendar.seasonYear : list[0]) : null;
  }

  function leaders(save, catId, mode, n) {
    var D = deps(), cat = LEADER_CATS.filter(function (c) { return c.id === catId; })[0] || LEADER_CATS[0];
    var key = mode === 'totals' ? (cat.tot || cat.pg) : (cat.pg || cat.tot), Y = leaderSeason(save);
    if (Y == null) return { seasonYear: null, category: cat, mode: key === cat.tot ? 'totals' : 'perGame', rows: [] };
    var board = D.CS.leaderboard(save, Y, 'regular', key, n || 5), cs = save.careerStats.players;
    return {
      seasonYear: Y, category: cat, key: key, mode: key === cat.tot ? 'totals' : 'perGame',
      rows: board.map(function (x) {
        var p = findPlayer(save, x.pid), lines = (cs[x.pid] || []).filter(function (l) { return l.seasonYear === Y && l.competition === 'regular' && l.g > 0; });
        var teams = lines.map(function (l) { return l.teamId; }).filter(function (t, i, a) { return t && a.indexOf(t) === i; });
        return { id: x.pid, name: nameOf(p), player: p, portrait: p ? p.portrait : null, position: p ? p.position : null,
          teamIds: teams, teamId: teams[teams.length - 1] || null, value: x.v, rank: x.rank };
      })
    };
  }

  /* --- team directory ----------------------------------------------------------------------- */

  function coachName(save, teamId) {
    var C = save.coaches, id = C && C.byTeam ? C.byTeam[teamId] : null, c = id && C.items ? C.items[id] : null;
    return c ? { id: c.id, name: deps().Coaches.fullName(c) } : null;
  }
  function gmName(save, teamId) {
    if (save.userTeamId === teamId && save.gm && save.gm.name) return { name: save.gm.name, user: true };
    var g = save.trades && save.trades.gms && save.trades.gms[teamId];
    return g && g.name ? { name: g.name, user: false } : null;
  }

  function teams(save) {
    var D = deps(), Y = save.calendar.seasonYear, st = D.Standings.compute(save, Y), champs = championships(save);
    var divs = {}, confs = {};
    ((save.league && save.league.divisions) || []).forEach(function (d) { divs[d.id] = d.name; });
    ((save.league && save.league.conferences) || []).forEach(function (c) { confs[c.id] = c.name; });
    return (save.teams || []).map(function (t) {
      var r = st.teams[t.id] || { w: 0, l: 0 }, roster = (save.players || []).filter(function (p) { return p.teamId === t.id; });
      var ages = roster.map(function (p) { return p.age; }).filter(function (a) { return typeof a === 'number'; });
      var owner = (save.owners || []).filter(function (o) { return o.teamId === t.id; })[0];
      var pay = save.finances ? D.FF.payrollStatus(save, t.id) : null;
      var fin = save.finances && save.finances.teams && save.finances.teams[t.id], fs = fin && fin.seasons && fin.seasons[Y];
      return {
        id: t.id, team: t, fullName: t.fullName, city: t.city, conference: t.conference, conferenceName: confs[t.conference] || t.conference,
        division: t.division || null, divisionName: divs[t.division] || t.division || null, marketSize: t.marketSize || null,
        arena: t.arena ? t.arena.name : null, capacity: t.arena ? t.arena.capacity : null,
        owner: owner ? owner.name : null, gm: gmName(save, t.id), coach: coachName(save, t.id),
        w: r.w, l: r.l, pct: r.w + r.l ? r.w / (r.w + r.l) : null, overall: D.Dynasty.teamOverall(t),
        avgAge: ages.length ? ages.reduce(function (a, b) { return a + b; }, 0) / ages.length : null, rosterSize: roster.length,
        payroll: pay ? pay.payroll : null, capSpace: pay && pay.payroll != null ? pay.capSpace : null,
        hype: fin && typeof fin.hype === 'number' ? fin.hype : null,
        avgAttendance: fs && fs.homeGames ? fs.attendance / fs.homeGames : null,
        championships: champs[t.id] || 0, user: t.id === save.userTeamId
      };
    });
  }

  /* --- calendar ------------------------------------------------------------------------------ */

  function calendar(save) {
    var D = deps(), Y = save.calendar.seasonYear, s = seasonOf(save, Y), today = save.calendar.currentDate;
    if (!s || !s.calendar) return { events: [], next: null };
    var c = s.calendar, cfg = s.config || {}, k = D.Schedule.keyDates(s), ms = {};
    D.Sim.milestones(save, Y).forEach(function (m) { ms[m.key] = m.date; });
    var finals = (s.games || []).filter(function (g) { return g.phase === 'finals' && g.status !== 'canceled'; }).map(function (g) { return g.date; }).sort()[0] || null;
    var pi = (typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js')).ofSeason(s).playIn;
    var DRl = typeof HDDraftRules !== 'undefined' ? HDDraftRules : require('./draft-rules.js'), lr = save.league && save.league.rules;   // eslint-disable-line no-undef
    var hasDraft = !!(save.draft) && DRl.read(lr).draftEnabled === 'on', hasLottery = hasDraft && DRl.lotteryOn(lr), noDraft = !!(save.draft) && !hasDraft;
    var list = [
      cfg.preseasonGames > 0 ? { key: 'preseason', label: 'Preseason opens', date: c.preseasonStart } : null,
      { key: 'opening', label: 'Regular season opens', date: c.opening, major: true },
      { key: 'tenDay', label: '10-day contracts can be signed', date: D.Rules.tenDayOpens(Y) },
      { key: 'guarantee', label: 'Contract guarantee date', date: D.Rules.guaranteeDate(Y) },
      k.allStarFriday ? { key: 'allStar', label: 'All-Star Weekend', date: k.allStarFriday, major: true } : null,
      k.deadline ? { key: 'deadline', label: 'Trade deadline', date: k.deadline, major: true } : null,
      { key: 'finale', label: 'Regular season ends', date: c.finale, major: true },
      { key: 'awards', label: 'Season awards decided (after the last regular-season game)', date: c.finale },
      pi ? { key: 'playIn', label: 'Play-In Tournament', date: c.playInStart, major: true } : null,
      { key: 'playoffs', label: 'Playoffs begin', date: c.playoffStart, major: true },
      { key: 'finals', label: 'League Finals', date: finals, major: true, note: finals ? null : 'Set when the conference finals end' },
      'protection' in ms ? { key: 'protection', label: 'Expansion protection period opens', date: ms.protection, major: true } : null,
      'expansionDraft' in ms ? { key: 'expansionDraft', label: 'Expansion draft', date: ms.expansionDraft, major: true } : null,
      hasLottery ? { key: 'lottery', label: 'Draft lottery', date: ms.lottery || null, note: ms.lottery ? null : 'After the expansion draft' } : null,
      hasDraft ? { key: 'draft', label: 'Draft', date: ms.draft, major: true } : null,
      noDraft ? { key: 'draft', label: 'No draft: incoming players enter free agency', date: D.Season.dates(Y).draft } : null,
      { key: 'options', label: 'Player and team option deadline', date: D.Season.dates(Y).options },
      { key: 'freeAgency', label: 'Free agency opens · the next season can begin', date: ms.freeAgency || D.Season.dates(Y).freeAgency, major: true }
    ].filter(Boolean);
    list.forEach(function (e) {
      e.state = !e.date ? 'tbd' : e.date < today ? 'past' : e.date === today ? 'today' : 'upcoming';
      e.days = e.date ? D.Season.daysBetween(today, e.date) : null;
    });
    // an event without a date yet (the Finals) keeps its place after the one before it
    list.forEach(function (e, i) { e.sortKey = e.date || ((list[i - 1] && (list[i - 1].sortKey || list[i - 1].date)) || '') + '~'; });
    list.sort(function (a, b) { return a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0; });
    list.forEach(function (e) { delete e.sortKey; });
    var next = list.filter(function (e) { return e.major && (e.state === 'upcoming' || e.state === 'today'); })[0] || null;
    if (next) next.next = true;
    return { events: list, next: next };
  }

  /* --- transactions preview --------------------------------------------------------------- */

  // Significant = every trade, plus signings, extensions, waivers and buyouts of players rated 70+
  var SIGNIFICANT_TYPES = { trade: 1, 'signed-free-agent': 1, signed: 1, 're-signed': 1, 'offer-sheet-signed': 1, waived: 1, buyout: 1, claimed: 1 };
  var SIGNIFICANT_OVR = 70;
  function recentTransactions(save, n) {
    var items = save.transactions && save.transactions.items || [];
    return items.filter(function (t) {
      if (t.preDynasty || !t.date || !SIGNIFICANT_TYPES[t.type]) return false;
      if (t.type === 'trade') return true;
      var p = findPlayer(save, t.playerIds[0]);
      return p && p.overall >= SIGNIFICANT_OVR;
    }).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.seq || 0) - (a.seq || 0); }).slice(0, n || 6);
  }

  function powerTable(save) {
    var D = deps(), Y = save.calendar.seasonYear, cur = D.PR.current(save, Y);
    if (!cur) return null;
    var st = D.Standings.compute(save, Y), sos = D.SOS.compute(save, Y), adv = {};
    try { D.LS.table(save, { view: 'teams', category: 'advanced', mode: 'perGame', year: Y, type: 'regular' }).rows.forEach(function (r) { adv[r.id] = r.v; }); } catch (e) { /* none yet */ }
    var s = seasonOf(save, Y);
    return { week: cur.week, previous: cur.previous, seasonYear: Y, provisionalSos: sos.provisional, rows: cur.rows.map(function (r) {
      var t = (save.teams || []).filter(function (x) { return x.id === r.teamId; })[0], x = st.teams[r.teamId] || { w: 0, l: 0 }, a = adv[r.teamId] || {};
      var so = sos.teams[r.teamId] && sos.teams[r.teamId].played;
      return Object.assign({}, r, { team: t || null, identity: s.teams[r.teamId] || null, conference: t ? t.conference : null,
        w: x.w, l: x.l, pct: x.w + x.l ? x.w / (x.w + x.l) : null, l10: x.l10 || null, streak: x.streak || null,
        offRtg: a.offRtg == null ? null : a.offRtg, defRtg: a.defRtg == null ? null : a.defRtg, netRtg: a.netRtg == null ? null : a.netRtg,
        sos: so && so.value != null ? so.value : null, sosRank: so ? so.rank : null, overall: t ? D.Dynasty.teamOverall(t) : null });
    }) };
  }

  /* --- injury report --------------------------------------------------------------------------- */

  var DURATIONS = [
    { id: 'week', label: 'Up to a week', max: 7 }, { id: 'month', label: '1–4 weeks', max: 28 },
    { id: 'months', label: '1–3 months', max: 90 }, { id: 'long', label: 'More than 3 months', max: Infinity }
  ];
  function durationOf(days) { for (var i = 0; i < DURATIONS.length; i++) if (days <= DURATIONS[i].max) return DURATIONS[i].id; return 'long'; }
  function injuryReport(save) {
    var D = deps(), date = save.calendar.currentDate, tracked = D.FA.injuriesTracked(save), rows = [];
    var teamsById = {}; (save.teams || []).forEach(function (t) { teamsById[t.id] = t; });
    if (tracked) {
      (save.players || []).concat(save.freeAgents || []).forEach(function (p) {
        var st = D.Injuries.status(save, p, date), inj = p.injury;
        if (!st || !inj) return;
        var t = p.teamId ? teamsById[p.teamId] : null;
        var severity = st.seasonEnding ? 'season' : st.dayToDay ? 'dtd' : 'out';
        rows.push({ id: p.id, player: p, name: nameOf(p), teamId: t ? t.id : null, conference: t ? t.conference : null, position: p.position || null,
          overall: typeof p.overall === 'number' ? p.overall : null, injury: D.Injuries.name(inj.code, inj.side), source: inj.source || null,
          date: inj.date || null, returnDate: inj.returnDate || null, daysLeft: st.daysLeft,
          gamesMissed: t && inj.date ? D.FA.gamesMissed(save, t.id, inj, date) : null,
          severity: severity, status: severity === 'season' ? 'Out for season' : severity === 'dtd' ? 'Day-to-Day' : 'Out',
          estimate: st.label, duration: durationOf(st.daysLeft) });
      });
    }
    rows.sort(function (a, b) { return (b.overall || 0) - (a.overall || 0) || (a.name < b.name ? -1 : 1); });
    var hardship = {};
    if (tracked) (save.teams || []).forEach(function (t) {
      var h = D.FA.hardshipStatus(save, t.id, date);
      hardship[t.id] = { state: h.approval ? 'approved' : h.qualifies ? 'eligible' : null, qualifying: h.out.length, needed: h.needed,
        eligibleSpots: h.eligibleSpots, spots: h.spots, used: h.used, approvedOn: h.approval ? h.approval.date || null : null };
    });
    return { date: date, tracked: tracked, rows: rows, hardship: hardship, rules: D.FA.hardshipRules(save), DURATIONS: DURATIONS };
  }

  /* --- transactions log --------------------------------------------------------------------------- */

  var STAFF_TYPES = { 'coach-hired': 'Head Coach Hired', 'coach-interim': 'Interim Head Coach Named', 'coach-departed': 'Head Coach Departed',
    'gm-hired': 'General Manager Hired', 'gm-departed': 'General Manager Dismissed' };
  function nmap(id, name) { var o = {}; o[id] = name; return o; }
  function seasonFor(save, date) { return date ? deps().TX.seasonOf(date) : null; }
  function staffRows(save) {
    var C = deps().Coaches, rows = [], items = save.coaches && save.coaches.items || {};
    Object.keys(items).forEach(function (id) {
      var c = items[id];
      (c.career || []).forEach(function (st) {
        if (!st.teamId || !/Head Coach/.test(st.role || '')) return;
        var interim = /Interim/.test(st.role), name = C.fullName(c);
        if (st.from) rows.push({ kind: 'staff', id: 'coach:' + id + ':' + st.teamId + ':' + st.from, date: st.from, type: interim ? 'coach-interim' : 'coach-hired',
          teamIds: [st.teamId], teamNames: nmap(st.teamId, st.teamName), person: { coachId: id, name: name }, playerIds: [] });
        if (st.to) rows.push({ kind: 'staff', id: 'coach-out:' + id + ':' + st.teamId + ':' + st.to, date: st.to, type: 'coach-departed',
          teamIds: [st.teamId], teamNames: nmap(st.teamId, st.teamName), person: { coachId: id, name: name, interim: interim }, playerIds: [] });
      });
    });
    var g = save.gmOffice, h = g && Array.isArray(g.history) ? g.history : [], gm = save.gm && save.gm.name || 'You';
    h.forEach(function (x, i) {
      var t = (save.teams || []).filter(function (q) { return q.id === x.teamId; })[0], nm = {}; nm[x.teamId] = t ? t.fullName : 'a former franchise';
      if (i > 0 && x.from) rows.push({ kind: 'staff', id: 'gm:' + x.teamId + ':' + x.from, date: x.from, type: 'gm-hired', teamIds: [x.teamId], teamNames: nm, person: { name: gm, user: true }, playerIds: [] });
      if (x.to) rows.push({ kind: 'staff', id: 'gm-out:' + x.teamId + ':' + x.to, date: x.to, type: 'gm-departed', teamIds: [x.teamId], teamNames: nm,
        person: { name: gm, user: true, reason: x.end || null }, playerIds: [] });
    });
    rows.forEach(function (r) { r.seasonYear = seasonFor(save, r.date); r.typeLabel = STAFF_TYPES[r.type]; r.category = 'staff'; r.seq = 0; });
    return rows;
  }
  function transactionLog(save, q) {
    q = q || {};
    var TX = deps().TX, items = save.transactions && save.transactions.items || [];
    var all = items.filter(function (t) { return !t.preDynasty && TX.TYPES[t.type] && t.date; }).map(function (t) {
      return { kind: 'tx', id: t.id, date: t.date, seasonYear: t.seasonYear != null ? t.seasonYear : seasonFor(save, t.date), type: t.type,
        typeLabel: TX.TYPES[t.type].label, category: TX.TYPES[t.type].category, teamIds: (t.fromTeamIds || []).concat(t.toTeamIds || []).filter(function (v, i, a) { return v && a.indexOf(v) === i; }),
        playerIds: t.playerIds || [], seq: t.seq || 0, tx: t };
    }).concat(staffRows(save));
    var seasons = {}, types = {};
    all.forEach(function (r) { if (r.seasonYear != null) seasons[r.seasonYear] = true; types[r.type] = r.typeLabel; });
    var rows = all.filter(function (r) {
      if (q.season != null && q.season !== 'all' && r.seasonYear !== +q.season) return false;
      if (q.teamId && r.teamIds.indexOf(q.teamId) === -1) return false;
      if (q.type && q.type !== 'all' && r.type !== q.type && r.category !== q.type) return false;
      if (q.from && r.date < q.from) return false;
      if (q.to && r.date > q.to) return false;
      return true;
    }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.seq || 0) - (a.seq || 0); });
    return { rows: rows, total: all.length, seasons: Object.keys(seasons).map(Number).sort(function (a, b) { return b - a; }), types: types,
      categories: TX.CATEGORIES.filter(function (c) { return c.id !== 'all'; }).concat([{ id: 'staff', label: 'Coaches & GMs' }]) };
  }

  return { injuryReport: injuryReport, transactionLog: transactionLog, DURATIONS: DURATIONS, STAFF_TYPES: STAFF_TYPES,
    header: header, overview: overview, averages: averages, LEADER_CATS: LEADER_CATS, leaders: leaders, leaderSeason: leaderSeason,
    teams: teams, calendar: calendar, recentTransactions: recentTransactions, championships: championships, powerTable: powerTable, SIGNIFICANT_OVR: SIGNIFICANT_OVR };
});
