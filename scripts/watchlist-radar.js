/* ==========================================================================
   HOOPS DYNASTY — Watch List radar (model: no DOM, no randomness)
   League Radar (automatic discovery), draft-pick and cap-space radar and
   rivalry / revenge matchups. Read-only: nothing here is stored except what
   HDWatchList keeps (watched picks, watched games, saved radar presets), and
   nothing hidden is shown (no CPU trade valuations, no hidden pick scores, no
   trade-request risk, no future results). Everything an opportunity says is an
   observation from public records, never a claim about what a CPU team will do.

   LEAGUE RADAR (scan) — one pass over the league, cached per day:
     type          what qualifies
     trade         a CPU player with a confirmed trade request, or HDWatchList's
                   "Potential Trade Opportunity" (rebuilding team + veteran or final
                   contract season; analysis)
     free-agent    a rostered CPU player whose contract ends this season (UFA or RFA
                   next offseason; options shown), and the current free-agent pool
     breakout      HDWatchIntel breakout signal
     regression    HDWatchIntel slump or regression-risk signal
     injury-return out now, back within CONFIG.returnDays (not season-ending)
     buyer / seller  HDWatchIntel outlook market read (teams, 10+ games)
     draft         this draft's lottery-projected first-round picks (HDDraft.order:
                   standings to date until the lottery, then the official order), and
                   first-round picks owned by a team other than the original one
     cap           a team with CONFIG.capShare of the cap free now, or projected room
                   next season (committed salary only: not guaranteed spending money)
     matchup       an upcoming game (next CONFIG.matchupDays) with a notable reason
     award         top 5 in an official award-race snapshot
     milestone     a career milestone within HDWatchIntel.CONFIG.milestoneGames games
   The user's own players and team are left out (they aren't opportunities).
   Filters (filter): position, age range, minimum OVR / POT, contract status, maximum
   salary, franchise, opportunity type. Presets: PRESETS (built in) and the user's own
   (HDWatchList.savePreset). Discovered entries are never added to the list
   automatically.

   PICKS (pickInfo / teamPicks): HDTrades' pick book (permanent ids
   'pick-<year>-r<round>-<originalTeamId>'): original and current owner, protection
   (HDTrades.protectionLabel: 'Unprotected', 'Top-5 protected', … and the outcome once
   resolved), swap rights (HDTrades.swapLabel, 'None' without one), status, ownership history. Projection — the current draft
   only, from HDDraft.order: 'projected' (standings to date), 'final' (lottery
   pending), 'official' (after the lottery) and 'complete'; a future draft is "Too early
   to project". A projected slot is never presented as a lottery result.

   CAP (capOutlook): HDContracts payroll this season and committed for next season,
   the cap (finance config), contracts ending this season, pending options (player /
   team, with deadlines), non-guaranteed money still at risk (payrollMix). Next season's
   room is committed salary only — options are listed separately, and cap holds and
   free-agent rights aren't modelled by the game, so the figure is a ceiling, not money
   to spend.

   MATCHUPS (reasons / matchups): for a scheduled game, every reason that is true from
   the records — same division; the two met in last season's playoffs; their last
   meeting had a clutch finish (the News Feed's own clutch story for that game, e.g. a
   buzzer-beater); their last meeting was decided by CONFIG.blowout+ points; a player on
   one side previously played for the other (career stints), first meeting since a trade
   between them when that's the case; a head coach facing a former team (coaching
   stints); the first meeting since the two teams traded with each other. No motive is
   assigned to anyone, and nothing changes the game.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      Season: require('./season.js'), W: require('./watchlist.js'), Intel: require('./watchlist-intel.js'), Trades: require('./trades.js'),
      Draft: require('./draft.js'), Contracts: require('./contracts.js'), Standings: require('./standings.js'), Injuries: require('./injuries.js')
    } : {
      Season: root.HDSeason, W: root.HDWatchList, Intel: root.HDWatchIntel, Trades: root.HDTrades, Draft: root.HDDraft,
      Contracts: root.HDContracts, Standings: root.HDStandings, Injuries: root.HDInjuries
    };
  });
  if (node) module.exports = api;
  else root.HDWatchRadar = api;
})(typeof self !== 'undefined' ? self : this, function (depsOf) {
  'use strict';

  var cache = null;
  function deps() { return cache || (cache = depsOf()); }

  var CONFIG = { returnDays: 7, capShare: 0.1, nextCapShare: 0.25, matchupDays: 7, upcomingDays: 14, blowout: 20, awardTop: 5 };
  var TYPES = [
    { id: 'trade', label: 'Trade Opportunities', kind: 'player' }, { id: 'free-agent', label: 'Upcoming Free Agents', kind: 'player' },
    { id: 'breakout', label: 'Breakout Players', kind: 'player' }, { id: 'regression', label: 'Regression Candidates', kind: 'player' },
    { id: 'injury-return', label: 'Injury Returns', kind: 'player' }, { id: 'buyer', label: 'Potential Buyers', kind: 'team' },
    { id: 'seller', label: 'Potential Sellers', kind: 'team' }, { id: 'draft', label: 'Draft Assets', kind: 'pick' },
    { id: 'cap', label: 'Cap Space', kind: 'team' }, { id: 'matchup', label: 'Upcoming Matchups', kind: 'game' },
    { id: 'award', label: 'Award Races', kind: 'player' }, { id: 'milestone', label: 'Statistical Milestones', kind: 'player' }
  ];
  var CONTRACT = [
    { id: 'ufa', label: 'Upcoming UFA' }, { id: 'rfa', label: 'Upcoming RFA' }, { id: 'option', label: 'Option pending' },
    { id: 'signed', label: 'Signed beyond this season' }, { id: 'free-agent', label: 'Free agent now' }
  ];
  var FILTER = { type: '', pos: '', ageMin: null, ageMax: null, ovrMin: null, potMin: null, contract: '', salaryMax: null, team: '' };
  var PRESETS = [
    { id: 'young-centers', name: 'Centers younger than 27', filters: { pos: 'C', ageMax: 26 } },
    { id: 'ovr75', name: 'Players rated 75+ OVR', filters: { ovrMin: 75 } },
    { id: 'ufa', name: 'Upcoming unrestricted free agents', filters: { contract: 'ufa' } },
    { id: 'under10', name: 'Earning under $10 million', filters: { salaryMax: 10000000 } },
    { id: 'young-pot', name: 'Young players with high potential', filters: { ageMax: 23, potMin: 75 } }
  ];

  function DRl() { return typeof module === 'object' && module.exports ? require('./draft-rules.js') : self.HDDraftRules; }   // round labels (scripts/draft-rules.js)
  function today(save) { return save.calendar.currentDate; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function abbr(save, id) { var t = teamById(save, id); return t ? t.abbreviation : '—'; }
  function city(save, id) { var t = teamById(save, id); return t ? (t.city || t.name) : 'Former team'; }
  function capOf(save) { return deps().W.capOf(save); }

  /* --- contract class of a player (filter + display) ------------------------------------------- */

  function contractClass(save, found) {
    var W = deps().W, Y = save.calendar.seasonYear;
    if (found.where === 'free-agent') return { id: 'free-agent', k: null };
    var k = W.contractOf(save, found.player.id);
    if (!k) return { id: null, k: null };
    if (k.options && k.options.length) return { id: 'option', k: k };
    if (k.faYear === Y + 1) return { id: k.faStatus === 'RFA' ? 'rfa' : 'ufa', k: k };
    return { id: 'signed', k: k };
  }

  /* --- picks ----------------------------------------------------------------------------------- */

  var orderCache = { save: null, key: null, rows: null, mode: null, label: null, year: null };
  function draftOrder(save) {
    var D = deps().Draft, key = today(save) + '|' + Object.keys((save.gameLog && save.gameLog.games) || {}).length;
    if (orderCache.save === save && orderCache.key === key) return orderCache;
    var o = null;
    try { o = D && save.draft ? D.order(save) : null; } catch (e) { o = null; }
    var byId = {};
    ((o && o.rows) || []).forEach(function (r) { byId[r.pickId] = r; });
    orderCache = { save: save, key: key, byId: byId, mode: o ? o.mode : 'none', label: o ? o.label : null, year: o ? o.year : null };
    return orderCache;
  }
  /** -> { id, pick, label, year, round, originalTeamId, ownerId, acquired, protection, swap, status, history,
   *       projection: { mode, overall, slot, lottery, seed, text, official } | null } | null */
  function pickInfo(save, id) {
    var T = deps().Trades, pk = T && save.draftPicks ? T.pickById(save, id) : null;
    if (!pk) return null;
    var o = draftOrder(save), r = o.byId[id], proj;
    if (pk.status === 'used') proj = { mode: 'used', text: 'Used in the ' + pk.year + ' draft', official: true };
    else if (pk.status === 'lapsed') proj = { mode: 'lapsed', text: 'Lapsed (no draft held)', official: true };
    else if (pk.year !== o.year || !r) proj = { mode: 'future', text: 'Too early to project', official: false };
    else {
      var official = o.mode === 'official' || o.mode === 'complete';
      proj = { mode: o.mode, overall: r.overall, slot: r.pick, lottery: !!r.lottery, seed: r.seed, official: official,
        text: (official ? 'Pick ' : 'Projected pick ') + r.overall + (pk.round === 1 && r.lottery ? (official ? ' (lottery result)' : ' · lottery') : '') +
          (o.mode === 'final' && r.lottery ? ' · lottery pending' : '') };
    }
    var name = abbr(save, pk.originalTeamId) + ' ' + pk.year + ' ' + DRl().roundShort(pk.round) + '-round pick' + (pk.ownerId !== pk.originalTeamId ? ' (owned by ' + abbr(save, pk.ownerId) + ')' : '');
    return { id: id, pick: pk, label: name, tradeLabel: T.pickLabel(save, pk), year: pk.year, round: pk.round, originalTeamId: pk.originalTeamId, ownerId: pk.ownerId,
      acquired: pk.ownerId !== pk.originalTeamId, protection: T.protectionLabel(pk), swap: (T.swapLabel && T.swapLabel(save, pk)) || 'None', status: pk.status,
      history: (pk.history || []).slice(), projection: proj, orderLabel: pk.year === o.year ? o.label : null };
  }
  /** Picks a team owns (active), soonest first. -> [pickInfo] */
  function teamPicks(save, tid) {
    var T = deps().Trades;
    if (!T || !save.draftPicks) return [];
    var book = T.picks(save);
    return Object.keys(book).filter(function (id) { var p = book[id]; return p.ownerId === tid && p.status === 'active'; })
      .map(function (id) { return pickInfo(save, id); })
      .sort(function (a, b) { return a.year - b.year || a.round - b.round || (a.originalTeamId < b.originalTeamId ? -1 : 1); });
  }
  /** One line for a pick, e.g. "Houston’s acquired 2027 first-round pick (from ATL) is projected 4th · lottery." */
  function pickSentence(save, info) {
    var owner = city(save, info.ownerId), round = DRl().roundWord(info.round);
    var s = owner + (info.acquired ? '’s acquired ' : '’s own ') + info.year + ' ' + round + ' pick' + (info.acquired ? ' (originally ' + abbr(save, info.originalTeamId) + ')' : '');
    var p = info.projection;
    if (p.mode === 'future') return s + ' — too early to project.';
    if (p.mode === 'used' || p.mode === 'lapsed') return s + ' — ' + p.text.toLowerCase() + '.';
    return s + (p.official ? ' is pick ' : ' is currently projected at pick ') + p.overall + (info.round === 1 && p.lottery ? (p.official ? ' after the lottery.' : ', in the lottery.') : '.');
  }

  /* --- cap -------------------------------------------------------------------------------------- */

  /** -> { cap, payroll, space, nextPayroll, nextSpace, expiring: [{id, name, salary}], expiringTotal,
   *       options: [{id, name, type, seasonYear, salary, deadline}], unguaranteed, tenDay } */
  function capOutlook(save, tid) {
    var K = deps().Contracts, W = deps().W, Y = save.calendar.seasonYear, cap = capOf(save);
    if (!K || !save.contracts) return null;
    var payroll = K.teamPayroll(save, tid, Y), next = K.teamPayroll(save, tid, Y + 1);
    var expiring = [], options = [];
    (save.players || []).filter(function (p) { return p.teamId === tid; }).forEach(function (p) {
      var c = K.activeContract(save, p.id);
      if (!c) return;
      var nm = W.fullName(p);
      (c.years || []).forEach(function (y) {
        if (y.option && y.optionStatus === 'pending') options.push({ id: p.id, name: nm, type: y.option, seasonYear: y.seasonYear, salary: y.salary, deadline: y.optionDeadline || null });
      });
      var k = W.contractOf(save, p.id);
      if (k && k.finalYear && !c.term) expiring.push({ id: p.id, name: nm, salary: k.salary, faStatus: k.faStatus });
    });
    expiring.sort(function (a, b) { return b.salary - a.salary; });
    options.sort(function (a, b) { return (a.deadline || '') < (b.deadline || '') ? -1 : 1; });
    var mix = K.payrollMix ? K.payrollMix(save, tid, Y) : null;
    return { cap: cap, payroll: payroll, space: cap != null && payroll != null ? cap - payroll : null, nextPayroll: next,
      nextSpace: cap != null && next != null ? cap - next : null, expiring: expiring,
      expiringTotal: expiring.reduce(function (s, x) { return s + (x.salary || 0); }, 0), options: options,
      unguaranteed: mix ? mix.unguaranteed : null, tenDay: mix ? mix.tenDayCount : null };
  }

  /* --- matchups --------------------------------------------------------------------------------- */

  function scheduleOf(save, Y) { var s = save.schedule && save.schedule.seasons && save.schedule.seasons[Y]; return (s && s.games) || []; }
  function pair(g, a, b) { return (g.homeId === a && g.awayId === b) || (g.homeId === b && g.awayId === a); }
  /** Context built once for many games. */
  function matchupContext(save) {
    var Y = save.calendar.seasonYear, St = deps().Standings, st = null;
    try { st = St && save.schedule ? St.compute(save, Y) : null; } catch (e) { st = null; }
    var finals = scheduleOf(save, Y - 1).concat(scheduleOf(save, Y)).filter(function (g) { return g.status === 'final'; });
    finals.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var clutch = {};
    ((save.news && save.news.items) || []).forEach(function (n) {
      var m = /^story:clutch:(.+)$/.exec(n.eventKey || '');
      if (m) clutch[m[1]] = n.headline;
    });
    var trades = ((save.transactions && save.transactions.items) || []).filter(function (t) { return t.type === 'trade' && !t.preDynasty; });
    return { Y: Y, standings: st, finals: finals, clutch: clutch, trades: trades };
  }
  function lastMeeting(ctx, a, b, before) {
    for (var i = ctx.finals.length - 1; i >= 0; i--) { var g = ctx.finals[i]; if (pair(g, a, b) && (!before || g.date < before)) return g; }
    return null;
  }
  function resultText(save, g) {
    if (!g) return null;
    var home = g.homeScore > g.awayScore;
    return deps().Season.formatDate(g.date) + ': ' + abbr(save, home ? g.homeId : g.awayId) + ' ' + Math.max(g.homeScore, g.awayScore) + ', ' +
      abbr(save, home ? g.awayId : g.homeId) + ' ' + Math.min(g.homeScore, g.awayScore) + (g.phase !== 'regular' && g.phase !== 'preseason' ? ' (playoffs)' : '');
  }
  function stintTeams(save, pid) {
    var list = (save.careerStats && save.careerStats.players && save.careerStats.players[pid]) || [], out = {};
    list.forEach(function (s) { if (s.teamId && (s.competition === 'regular' || s.competition === 'playoffs')) out[s.teamId] = true; });
    return out;
  }
  function headCoach(save, tid) {
    var c = save.coaches && save.coaches.byTeam && save.coaches.byTeam[tid];
    return c && save.coaches.items ? save.coaches.items[c] || null : null;
  }
  /** Every true reason a game is notable. players (optional): only these players are checked for "former team".
   *  -> [{ id, label, detail, playerId?, coachId? }] */
  function reasons(save, g, ctx, players) {
    ctx = ctx || matchupContext(save);
    var out = [], a = g.homeId, b = g.awayId, W = deps().W, S = deps().Season;
    var st = ctx.standings, ra = st && st.teams[a], rb = st && st.teams[b];
    if (ra && rb && ra.division && ra.division === rb.division) out.push({ id: 'division', label: 'Division rivalry', detail: 'Division opponents.' });
    var post = scheduleOf(save, ctx.Y - 1).filter(function (x) { return x.status === 'final' && x.phase !== 'regular' && x.phase !== 'preseason' && pair(x, a, b); });
    if (post.length) out.push({ id: 'playoff-rematch', label: 'Playoff rematch', detail: 'They met in the ' + (S.label ? S.label(ctx.Y - 1) : ctx.Y - 1) + ' playoffs (' + post.length + (post.length === 1 ? ' game' : ' games') + ').' });
    var last = lastMeeting(ctx, a, b, g.date);
    if (last && ctx.clutch[last.id]) {
      var buzzer = /buzzer/i.test(ctx.clutch[last.id]);
      out.push({ id: buzzer ? 'buzzer' : 'clutch', label: buzzer ? 'Previous buzzer-beater' : 'Previous clutch finish', detail: 'Last meeting: ' + ctx.clutch[last.id] });
    }
    if (last && Math.abs(last.homeScore - last.awayScore) >= CONFIG.blowout) {
      out.push({ id: 'blowout', label: 'Rematch after a blowout', detail: 'Last meeting was decided by ' + Math.abs(last.homeScore - last.awayScore) + ' points (' + resultText(save, last) + ').' });
    }
    var since = last ? last.date : null;
    var between = ctx.trades.filter(function (t) {
      var teams = t.fromTeamIds.concat(t.toTeamIds);
      return teams.indexOf(a) !== -1 && teams.indexOf(b) !== -1 && (!since || t.date > since) && t.date <= today(save);
    });
    if (between.length) out.push({ id: 'trade', label: 'First meeting since a trade', detail: 'First meeting since the two teams traded on ' + S.formatDate(between[between.length - 1].date) + '.' });
    // players facing a former team
    [[a, b], [b, a]].forEach(function (side) {
      (save.players || []).filter(function (p) { return p.teamId === side[0] && (!players || players[p.id]); }).forEach(function (p) {
        if (!stintTeams(save, p.id)[side[1]]) return;
        var traded = ctx.trades.filter(function (t) { return t.playerIds.indexOf(p.id) !== -1 && t.fromTeamIds.concat(t.toTeamIds).indexOf(side[1]) !== -1; }).pop();
        var first = traded && !ctx.finals.some(function (x) { return pair(x, a, b) && x.date > traded.date && x.date < g.date; });
        out.push({ id: 'former-player', playerId: p.id, label: 'Former team', detail: W.fullName(p) + ' faces a former team, ' + city(save, side[1]) +
          (first ? ', for the first time since being traded.' : '.') });
      });
      var coach = headCoach(save, side[0]);
      if (coach && (coach.career || []).some(function (c) { return c.teamId === side[1] && c.role === 'Head Coach' && c.to; })) {
        out.push({ id: 'former-coach', coachId: coach.id, label: 'Former coach', detail: (coach.firstName + ' ' + coach.lastName).trim() + ' coaches against a former team, ' + city(save, side[1]) + '.' });
      }
    });
    return out;
  }
  /**
   * Upcoming games worth watching. opts = { teams: {id: true}, players: {id: true}, days, all, games: {gameId: true} }
   * A game qualifies when it involves a watched team or a watched player's team (or is in opts.games);
   * opts.all = every game in the window that has a notable reason (other than a division game alone).
   * -> [{ game, reasons, watched, previous, involved: { teams: [ids], players: [ids] } }]
   */
  function matchups(save, opts) {
    opts = opts || {};
    var ctx = matchupContext(save), now = today(save), S = deps().Season, end = S.addDays(now, opts.days || CONFIG.upcomingDays);
    var teams = opts.teams || {}, players = opts.players || {}, manual = opts.games || {};
    var playerTeams = {};
    Object.keys(players).forEach(function (pid) { var p = (save.players || []).filter(function (x) { return x.id === pid; })[0]; if (p && p.teamId) (playerTeams[p.teamId] = playerTeams[p.teamId] || []).push(pid); });
    var out = [];
    scheduleOf(save, ctx.Y).forEach(function (g) {
      if (g.status !== 'scheduled' || g.date < now) return;
      var isManual = !!manual[g.id];
      if (!isManual && g.date > end) return;
      var inv = { teams: [g.homeId, g.awayId].filter(function (t) { return teams[t]; }), players: (playerTeams[g.homeId] || []).concat(playerTeams[g.awayId] || []) };
      if (!opts.all && !isManual && !inv.teams.length && !inv.players.length) return;
      var rs = reasons(save, g, ctx, opts.all ? null : players);
      if (opts.all && !isManual && !inv.teams.length && !rs.some(function (r) { return r.id !== 'division'; })) return;
      out.push({ game: g, reasons: rs, watched: isManual, previous: resultText(save, lastMeeting(ctx, g.homeId, g.awayId, g.date)), involved: inv });
    });
    out.sort(function (x, y) { return x.game.date < y.game.date ? -1 : x.game.date > y.game.date ? 1 : (x.game.id < y.game.id ? -1 : 1); });
    return out;
  }
  function gameById(save, id) {
    var Y = save.calendar.seasonYear;
    return scheduleOf(save, Y).filter(function (g) { return g.id === id; })[0] || scheduleOf(save, Y - 1).filter(function (g) { return g.id === id; })[0] || null;
  }

  /* --- League Radar ----------------------------------------------------------------------------- */

  var scanCache = { save: null, key: null, items: null };
  function scanKey(save) {
    return today(save) + '|' + Object.keys((save.gameLog && save.gameLog.games) || {}).length + '|' + (((save.transactions && save.transactions.items) || []).length) +
      '|' + (save.players || []).length + '|' + (save.freeAgents || []).length;
  }
  function playerItem(save, found, extra) {
    var W = deps().W, p = found.player, r = W.visibleRatings(save, found), cc = contractClass(save, found);
    return Object.assign({ kind: 'player', id: p.id, name: W.fullName(p), teamId: p.teamId || null, pos: p.position || null, age: p.age == null ? null : p.age,
      ovr: r.ovr, pot: r.pot, salary: cc.k ? cc.k.salary : null, contract: cc.id, faYear: cc.k ? cc.k.faYear : null, faStatus: cc.k ? cc.k.faStatus : null }, extra);
  }
  /** Every opportunity in the league today (cached). -> [Item]
   *  Item = { type, kind 'player'|'team'|'pick'|'game', id, headline, detail, … player / team fields } */
  function scan(save) {
    var key = scanKey(save);
    if (scanCache.save === save && scanCache.key === key) return scanCache.items;
    var d = deps(), W = d.W, I = d.Intel, T = d.Trades, Y = save.calendar.seasonYear, me = save.userTeamId, now = today(save);
    var items = [], C = null;
    try { C = T && save.trades ? T.context(save) : null; } catch (e) { C = null; }
    var idx = I.index(save, Y);
    var cpu = (save.players || []).filter(function (p) { return p.teamId && p.teamId !== me; });
    var awards = {};
    (I.awardRanksAll ? I.awardRanksAll(save, Y) : []).forEach(function (r) { (awards[r.id] = awards[r.id] || []).push(r); });
    cpu.forEach(function (p) {
      var found = { player: p, where: 'roster' };
      var base = null;
      function push(type, headline, detail) { base = base || playerItem(save, found); items.push(Object.assign({ type: type, headline: headline, detail: detail || '' }, base)); }
      var ts = W.tradeStatus(save, found, C);
      if (ts === 'request') push('trade', 'Confirmed trade request', 'Asked to be traded (on record).');
      else if (ts === 'opportunity') push('trade', 'Potential trade opportunity (analysis)', 'A veteran or final-season contract on an officially rebuilding team — not a confirmed availability.');
      var cc = contractClass(save, found);
      if (cc.id === 'ufa' || cc.id === 'rfa') push('free-agent', (cc.id === 'ufa' ? 'Unrestricted' : 'Restricted') + ' free agent in ' + (Y + 1), 'Contract ends this season.');
      else if (cc.id === 'option') push('free-agent', 'Option decision pending', 'The contract has a pending ' + cc.k.options.map(function (o) { return o.option; }).join(' / ') + ' option.');
      var games = idx[p.id] || [];
      if (games.length >= 10) {
        var tr = I.trends(save, p.id, idx, p.age);
        tr.signals.forEach(function (sg) {
          if (sg.id === 'breakout') push('breakout', 'Breakout', sg.detail);
          if (sg.id === 'slump' || sg.id === 'regression') push('regression', sg.label, sg.detail);
        });
        I.milestones(save, p.id, tr).filter(function (m) { return m.approaching; }).forEach(function (m) {
          push('milestone', m.next.toLocaleString('en-US') + ' career ' + m.label, m.remaining.toLocaleString('en-US') + ' to go (about ' + m.gamesAway + (m.gamesAway === 1 ? ' game' : ' games') + ' at the current pace).');
        });
      }
      if (p.injury && p.injury.returnDate && !p.injury.seasonEnding) {
        var days = d.Season.daysBetween(now, p.injury.returnDate);
        if (days >= 0 && days <= CONFIG.returnDays) {
          var inj = W.injuryOf(save, p);
          push('injury-return', 'Returning ' + (days <= 1 ? 'within a day' : 'in about ' + days + ' days'), (inj ? inj.text.charAt(0).toUpperCase() + inj.text.slice(1) + ' · ' : '') + 'expected back ' + d.Season.formatDate(p.injury.returnDate) + '.');
        }
      }
      (awards[p.id] || []).forEach(function (a) { if (a.rank <= CONFIG.awardTop) push('award', I.ordinal(a.rank) + ' in the ' + a.label + ' race', (a.final ? 'Final' : 'As of ' + d.Season.formatDate(a.date)) + ' official race update.'); });
    });
    (save.freeAgents || []).forEach(function (p) {
      var found = { player: p, where: 'free-agent' };
      items.push(Object.assign({ type: 'free-agent', headline: 'Free agent now', detail: 'Unsigned and available to any team.' }, playerItem(save, found)));
    });
    // teams
    var tctx = I.teamContext(save);
    (save.teams || []).forEach(function (t) {
      if (t.id === me) return;
      var o = I.outlook(save, t.id, tctx), cap = capOutlook(save, t.id), c = capOf(save);
      var base = { kind: 'team', id: t.id, name: W.teamName(save, t.id), teamId: t.id };
      if (o.market && (o.market.id === 'buyer' || o.market.id === 'seller')) items.push(Object.assign({ type: o.market.id, headline: o.market.label + ' (analysis)', detail: o.market.detail + (o.projection ? ' ' + o.projection.detail : '') }, base));
      if (cap && c) {
        if (cap.space != null && cap.space >= c * CONFIG.capShare) items.push(Object.assign({ type: 'cap', headline: 'Cap space now', detail: money(cap.space) + ' under the cap this season.', amount: cap.space }, base));
        else if (cap.nextSpace != null && cap.nextSpace >= c * CONFIG.nextCapShare) items.push(Object.assign({ type: 'cap', headline: 'Projected room next season', detail: money(cap.nextSpace) + ' of next season’s cap not yet committed (before options, cap holds and new signings — not guaranteed spending money).', amount: cap.nextSpace }, base));
      }
    });
    // picks
    if (T && save.draftPicks) {
      var book = T.picks(save), o2 = draftOrder(save);
      Object.keys(book).forEach(function (id) {
        var pk = book[id];
        if (pk.status !== 'active' || pk.round !== 1 || pk.ownerId === me) return;
        var info = pickInfo(save, id), lot = info.projection.lottery && info.year === o2.year;
        if (!lot && !info.acquired) return;
        items.push({ type: 'draft', kind: 'pick', id: id, teamId: pk.ownerId, teams: [pk.ownerId, pk.originalTeamId], name: info.label, headline: lot ? (info.projection.official ? 'Lottery pick (official)' : 'Lottery-projected pick') : 'Acquired first-round pick',
          detail: pickSentence(save, info), sortKey: info.projection.overall || 99 });
      });
    }
    // matchups
    matchups(save, { all: true, days: CONFIG.matchupDays }).forEach(function (m) {
      var rs = m.reasons.filter(function (r) { return r.id !== 'division'; });
      if (!rs.length) return;
      items.push({ type: 'matchup', kind: 'game', id: m.game.id, teamId: null, teams: [m.game.awayId, m.game.homeId], date: m.game.date,
        name: abbr(save, m.game.awayId) + ' at ' + abbr(save, m.game.homeId), headline: rs.map(function (r) { return r.label; }).join(' · '),
        detail: rs.map(function (r) { return r.detail; }).join(' '), previous: m.previous });
    });
    scanCache = { save: save, key: key, items: items };
    return items;
  }
  function money(v) { return v == null ? '—' : '$' + (Math.round(v / 100000) / 10).toFixed(1) + 'M'; }

  function num(v) { return v === '' || v == null || !isFinite(Number(v)) ? null : Number(v); }
  /** Cleans a filter object (unknown keys dropped, numbers parsed). */
  function cleanFilter(f) {
    f = f || {};
    var out = {};
    Object.keys(FILTER).forEach(function (k) {
      var v = f[k];
      if (k === 'ageMin' || k === 'ageMax' || k === 'ovrMin' || k === 'potMin' || k === 'salaryMax') out[k] = num(v);
      else out[k] = typeof v === 'string' ? v : '';
    });
    if (out.type && !TYPES.some(function (t) { return t.id === out.type; })) out.type = '';
    if (out.contract && !CONTRACT.some(function (c) { return c.id === out.contract; })) out.contract = '';
    return out;
  }
  function playerFilters(f) { return !!(f.pos || f.ageMin != null || f.ageMax != null || f.ovrMin != null || f.potMin != null || f.contract || f.salaryMax != null); }
  /** Items that satisfy every set filter. Player criteria apply to player items only; when any is set,
   *  team / pick / game items are left out (they can't satisfy a player criterion). */
  function filter(items, f) {
    f = cleanFilter(f);
    var pf = playerFilters(f);
    return items.filter(function (x) {
      if (f.type && x.type !== f.type) return false;
      if (f.team && x.teamId !== f.team && !(x.teams && x.teams.indexOf(f.team) !== -1)) return false;
      if (x.kind !== 'player') return !pf;
      if (f.pos && x.pos !== f.pos) return false;
      if (f.ageMin != null && (x.age == null || x.age < f.ageMin)) return false;
      if (f.ageMax != null && (x.age == null || x.age > f.ageMax)) return false;
      if (f.ovrMin != null && (x.ovr == null || x.ovr < f.ovrMin)) return false;
      if (f.potMin != null && (x.pot == null || x.pot < f.potMin)) return false;
      if (f.contract && x.contract !== f.contract) return false;
      if (f.salaryMax != null && (x.salary == null || x.salary > f.salaryMax)) return false;
      return true;
    });
  }
  /** Counts per type (after the non-type filters). */
  function counts(items, f) {
    var g = Object.assign({}, cleanFilter(f), { type: '' }), out = {};
    filter(items, g).forEach(function (x) { out[x.type] = (out[x.type] || 0) + 1; });
    return out;
  }

  return {
    CONFIG: CONFIG, TYPES: TYPES, CONTRACT: CONTRACT, FILTER: FILTER, PRESETS: PRESETS,
    scan: scan, filter: filter, counts: counts, cleanFilter: cleanFilter, contractClass: contractClass,
    pickInfo: pickInfo, teamPicks: teamPicks, pickSentence: pickSentence, draftOrder: draftOrder,
    capOutlook: capOutlook, reasons: reasons, matchups: matchups, matchupContext: matchupContext, gameById: gameById, resultText: resultText
  };
});
