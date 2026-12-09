/* ==========================================================================
   HOOPS DYNASTY — free agency (model, no DOM)

     save.freeAgents = [ Player ]          unsigned players (teamId null), the pool
     save.freeAgency = { version, seed, initialized, talks: { 'playerId|teamId': { seasonYear, rejections, until } } }

   A free agent is an ordinary player record that lives in save.freeAgents
   instead of save.players (like save.retiredPlayers), so every system that
   reads rosters keeps seeing only rostered players. Moving between the two
   lists never copies a player. p.fa = { since, fromTeamId, fromTeamName, source }
   says where they came from ('initial' | 'supplemental' | 'expired' | 'waived').

   Status comes from the contract record (scripts/contracts.js), never at
   random: a player whose rookie-scale deal expired at the latest rollover
   is a Restricted Free Agent and his former team holds the matching rights
   for that offseason and season (offer sheets aren't implemented, so only
   that team can sign him). Everyone else, including the generated pool and
   waived players, is Unrestricted.

   Initial pool (ensure): about 2 per team, generated with the league's own
   player pipeline (ratings, identity, bio, draft history, personality,
   mental, tendencies). Overall bands are CONFIG.bands: normally 75 at most,
   76–80 rare, never above 80. They apply only to generated players; a
   player who reaches free agency from a roster keeps his ratings.

   Demands (demand): asking salary and years from overall, potential, age,
   experience, recent stats (PER), previous salary, the league cap and the
   time of year (unsigned players lower their price as the season goes on),
   clamped to the rule minimum / maximum for the player's experience.
   Stable for a player within a season (seeded), different between players.

   Signing (canSign / evaluate / offer): a team needs a roster spot and either
   cap room, the minimum-salary exception (up to 2 years at the minimum) or
   Bird rights (re-signing its own player whose contract expired). The player
   accepts when the offer clears a private floor near his asking price, moved
   by the team's record, his personality, the staff's recruiting and how far
   the years are from his request; each rejection raises it, and after
   CONFIG.maxRejections he stops talking to that team for a week.

   Offseason (offseason, from HDGameSim.startNextSeason): player and team
   options for the new season are decided, contracts expire, CPU teams
   re-sign or let players go, old unsigned players may retire, CPU teams
   refill to the roster size from the pool, and only if the pool falls under
   CONFIG.poolFloorPerTeam per team is it topped up with generated players.
   The user's expiring players are re-signed as before (there's no
   offseason window to negotiate in yet) and the user's options exercised.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    if (node) return {
      R: require('./random.js'), Season: require('./season.js'), Rules: require('../data/contract-rules.js'), Contracts: require('./contracts.js'),
      Roster: require('./roster.js'), Ratings: require('./player-ratings.js'), Portraits: require('./portraits.js'), Identity: require('./player-identity.js'),
      Bio: require('./player-bio.js'), Career: require('./player-career.js'), Morale: require('./morale.js'), Mental: require('./player-mental.js'),
      Tendencies: require('./player-tendencies.js'), CareerStats: require('./career-stats.js'), Tx: require('./transactions.js'), Schedule: require('./schedule.js'),
      Staff: require('./coaching-staff.js')
    };
    return {
      R: root.HDRandom, Season: root.HDSeason, Rules: root.HDContractRules, Contracts: root.HDContracts, Roster: root.HDRoster, Ratings: root.HDPlayerRatings,
      Portraits: root.HDPortraits, Identity: root.HDPlayerIdentity, Bio: root.HDPlayerBio, Career: root.HDPlayerCareer, Morale: root.HDMorale,
      Mental: root.HDPlayerMental, Tendencies: root.HDTendencies, CareerStats: root.HDCareerStats, Tx: root.HDTransactions, Schedule: root.HDSchedule,
      Staff: root.HDStaff
    };
  });
  if (node) module.exports = api;
  else root.HDFreeAgency = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var CONFIG = {
    poolPerTeam: 2,                 // initial pool: 60 for 30 teams
    poolFloorPerTeam: 1,            // offseason top-up only below this (30 for 30 teams)
    maxYears: 5,
    minimumMaxYears: 2,             // minimum-salary exception
    maxRejections: 3,
    cooldownDays: 7,
    // [min, max, weight %]; the 70–75 band leans low (75 is uncommon)
    bands: [[76, 80, 1], [70, 75, 9], [65, 69, 20], [60, 64, 30], [50, 59, 30], [40, 49, 10]],
    within: { 70: [24, 22, 19, 16, 12, 7], 76: [40, 27, 17, 10, 6] }
  };
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  var HEIGHTS = { PG: [72, 77], SG: [75, 79], SF: [78, 81], PF: [80, 83], C: [82, 86] };
  var JERSEYS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 35, 40, 41, 42, 43, 44, 45, 50, 51, 55, 77, 88];

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function round10k(v) { return Math.round(v / 10000) * 10000; }

  /* --- store -------------------------------------------------------------------- */

  function store(save) {
    if (!Array.isArray(save.freeAgents)) save.freeAgents = [];
    if (!save.freeAgency || typeof save.freeAgency !== 'object') save.freeAgency = { version: VERSION, seed: save.id, initialized: false, talks: {} };
    if (!save.freeAgency.talks) save.freeAgency.talks = {};
    if (!save.freeAgency.seed) save.freeAgency.seed = save.id;
    return save.freeAgency;
  }
  function seed(save) { return store(save).seed; }
  function pool(save) { return save.freeAgents || []; }
  function inPool(save, id) { return pool(save).filter(function (p) { return p.id === id; })[0] || null; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function roster(save, teamId) { return (save.players || []).filter(function (p) { return p.teamId === teamId; }); }
  function cap(save) { return (save.finances && save.finances.config && save.finances.config.salaryCap) || save.league.rules.salaryCap; }
  function tax(save) { return (save.finances && save.finances.config && save.finances.config.luxuryTax) || save.league.rules.luxuryTax; }
  function rosterMax(save) { return save.league.rules.rosterSize; }

  /* --- generation ----------------------------------------------------------------- */

  function weighted(rng, list, w) {
    var total = list.reduce(function (s, x, i) { return s + w(x, i); }, 0), x = rng.next() * total;
    for (var i = 0; i < list.length; i++) { x -= w(list[i], i); if (x <= 0) return list[i]; }
    return list[list.length - 1];
  }
  function targetOverall(rng) {
    var band = weighted(rng, CONFIG.bands, function (b) { return b[2]; });
    var span = []; for (var v = band[0]; v <= band[1]; v++) span.push(v);
    var w = CONFIG.within[band[0]];
    return { value: w ? weighted(rng, span, function (x, i) { return w[i]; }) : rng.pick(span), ceiling: band[0] >= 76 ? 80 : 75 };
  }
  // Young prospects, players in their prime and declining veterans
  function ageFor(rng, target) {
    var x = rng.next();
    if (target < 50) return x < 0.6 ? rng.int(19, 22) : rng.int(33, 37);
    if (target >= 70) return x < 0.15 ? rng.int(22, 25) : x < 0.7 ? rng.int(26, 30) : rng.int(31, 34);
    return x < 0.38 ? rng.int(19, 23) : x < 0.7 ? rng.int(24, 30) : rng.int(31, 37);
  }
  function usedIds(save) {
    var ids = {};
    (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || []).forEach(function (p) { ids[p.id] = true; });
    return ids;
  }

  /**
   * `count` new unsigned players through the league's player pipeline.
   * tag: 'initial' | 'supplemental' (part of their ids and seeds).
   */
  function generate(save, count, tag) {
    var d = deps(), Y = save.calendar.seasonYear, sd = seed(save);
    var ids = usedIds(save), list = [];
    var mode = save.league.rules.playerGender || 'male';
    var used = {};
    (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || []).forEach(function (p) { if (p.firstName) used[d.Identity.fold(d.Identity.fullName(p))] = true; });
    for (var i = 0, n = 0; list.length < count && n < count * 3; n++) {
      var id = 'pl-fa' + Y + (tag === 'initial' ? '' : 's') + '-' + String(n + 1).padStart(3, '0');
      if (ids[id]) continue;
      var rng = d.R.rng('fa-gen:' + sd + ':' + id);
      var t = targetOverall(rng), age = ageFor(rng, t.value), pos = rng.pick(POSITIONS);
      var gender = mode !== 'male' ? d.Ratings.genderFor(rng, mode) : 'M';
      var heightIn = gender === 'F' ? d.Ratings.heightFor(rng, pos, 'F') : rng.int(HEIGHTS[pos][0], HEIGHTS[pos][1]);
      // Overall is computed from the attributes, so aim again (lower) when it lands above the band's ceiling
      var aim = t.value, rated = null;
      for (var k = 0; k < 10; k++) {
        rated = d.Ratings.generatePlayer(rng, { position: pos, age: age, heightIn: heightIn, targetOverall: aim, gender: gender });
        if (rated.overall > t.ceiling) aim -= Math.max(1, rated.overall - t.ceiling);
        else if (rated.overall < 40) aim += 40 - rated.overall;
        else break;
      }
      if (rated.overall > t.ceiling || rated.overall < 40) continue;            // never outside the bands
      var p = {
        id: id, teamId: null, gender: gender, position: pos, age: age, overall: rated.overall, potential: rated.potential,
        archetype: rated.archetype, archetypeSecondary: rated.archetypeSecondary, attributes: rated.attributes,
        jerseyNumber: rng.pick(JERSEYS), heightIn: heightIn, portrait: d.Portraits.generate(id + ':fa', { female: gender === 'F' })
      };
      var who = d.Identity.generateIdentity(p, sd + ':fa', { used: used });
      Object.keys(who).forEach(function (key) { p[key] = who[key]; });
      used[d.Identity.fold(d.Identity.fullName(p))] = true;
      ids[id] = true;
      list.push(p); i++;
    }
    d.Bio.addBios(list, sd + ':fa', Y);
    // Rookies who were never drafted; everyone else gets a real draft history (free slots only)
    list.forEach(function (p) { if (!p.experience) p.draft = { year: Y, undrafted: true }; });
    d.Career.addCareers({ id: sd + ':fa', calendar: save.calendar, teams: save.teams, players: (save.players || []).concat(save.freeAgents || [], list) });
    // undrafted rookies skip the career pass (they already have a draft record): never played, no known relatives
    list.forEach(function (p) { if (p.debut === undefined) p.debut = null; if (!Array.isArray(p.relatives)) p.relatives = []; });
    d.Morale.addPersonalities(list, sd);
    d.Mental.addMissing(list, sd);
    d.Tendencies.addMissing(list, sd);
    d.Tx.addDraftHistory(Object.assign({}, save, { players: list }));     // same log (shared object), these players only
    list.forEach(function (p) { p.fa = { since: save.calendar.currentDate, fromTeamId: null, fromTeamName: null, source: tag }; });
    return list;
  }

  /** Initial pool, once per dynasty (new dynasties and the migration). Existing players and contracts are never touched. */
  function ensure(save) {
    var fa = store(save);
    if (fa.initialized) return save;
    var count = Math.round((save.teams || []).length * CONFIG.poolPerTeam);
    save.freeAgents = save.freeAgents.concat(generate(save, count, 'initial'));
    fa.initialized = save.calendar.currentDate;
    return save;
  }

  /* --- status, stats, demands ------------------------------------------------------- */

  /** { type: 'UFA'|'RFA', rightsTeamId } from the player's contract record */
  function status(save, p) {
    var c = deps().Contracts.latestContract(save, p.id);
    if (c && c.status === 'expired' && c.type === 'rookie-scale' && c.endSeason + 1 === save.calendar.seasonYear && teamById(save, c.teamId))
      return { type: 'RFA', rightsTeamId: c.teamId };
    return { type: 'UFA', rightsTeamId: null };
  }

  /**
   * Current-season regular-season line, else the most recent one the player has.
   * -> { seasonYear, label, current, g, mpg, ppg, rpg, apg, per } | null (no recorded games)
   */
  function statLine(save, p) {
    var CS = deps().CareerStats;
    if (!save.careerStats) return null;
    var rows = CS.playerRows(save, p.id, 'regular').rows.filter(function (r) { return r.kind === 'season' || r.kind === 'combined'; });
    if (!rows.length) return null;
    var cur = rows.filter(function (r) { return r.seasonYear === save.calendar.seasonYear; })[0];
    var row = cur || rows.reduce(function (a, r) { return r.seasonYear > a.seasonYear ? r : a; });
    var l = row.line;
    if (!l.totals.g) return null;
    return { seasonYear: row.seasonYear, label: row.label, current: !!cur, g: l.totals.g, mpg: l.perGame.mp, ppg: l.perGame.pts, rpg: l.perGame.trb, apg: l.perGame.ast, per: l.advanced.per };
  }

  // Unsigned players lower their price as the season goes on (preseason 100% -> 80% by the trade deadline)
  function marketFactor(save) {
    var d = deps(), ph = save.calendar.phase;
    if (ph === 'preseason') return 1;
    var s = d.Schedule.season(save, save.calendar.seasonYear);
    if (!s || !s.calendar) return 1;
    var open = s.calendar.opening, dl = d.Schedule.keyDates(s).deadline;
    if (!open || !dl || d.Season.compareDates(save.calendar.currentDate, open) < 0) return 1;
    var f = clamp(d.Season.daysBetween(open, save.calendar.currentDate) / Math.max(1, d.Season.daysBetween(open, dl)), 0, 1);
    return 1 - 0.2 * f;
  }

  /**
   * What the player asks for. -> { salary, years, minimum, maximum, isMinimum, role }
   * (a request, not a contract: nothing is stored)
   */
  function demand(save, p, line) {
    var d = deps(), C = cap(save), Y = save.calendar.seasonYear;
    var exp = Number.isInteger(p.experience) ? p.experience : 0;
    var min = d.Rules.minimumFor(exp, C), max = d.Rules.maximumFor(exp, C);
    var r = d.R.rng('fa-ask:' + seed(save) + ':' + p.id + ':' + Y);
    var youth = p.age <= 22 ? 0.35 : p.age <= 25 ? 0.2 : 0;
    var eff = p.overall + youth * Math.max(0, (p.potential || p.overall) - p.overall) - Math.max(0, p.age - 31) * 0.8;
    line = line === undefined ? statLine(save, p) : line;
    if (line && line.mpg >= 10 && line.per != null) eff += clamp((line.per - 15) * 0.25, -2.5, 2.5);
    var base = C * d.Contracts.marketShare(eff) * Math.exp(r.normal() * 0.1);
    var prev = d.Contracts.latestContract(save, p.id);
    if (prev && prev.status !== 'active') {
      var live = prev.years.filter(function (y) { return y.optionStatus !== 'declined'; });
      if (live.length && base > 0) base = 0.8 * base + 0.2 * live[live.length - 1].salary;
    }
    base *= marketFactor(save);
    var salary = clamp(round10k(base), min, max);
    var isMinimum = salary <= min;
    var years = isMinimum ? r.int(1, 2) : p.age <= 24 ? r.int(2, 4) : p.age <= 29 ? r.int(3, 4) : p.age <= 32 ? r.int(2, 3) : r.int(1, 2);
    return { salary: salary, years: years, minimum: min, maximum: max, isMinimum: isMinimum };
  }

  /* --- team context --------------------------------------------------------------------- */

  /** The Free Agents header: roster, payroll and the contract limits (league rules + finances) */
  function overview(save, teamId) {
    var d = deps(), C = cap(save);
    var count = roster(save, teamId).length, payroll = d.Contracts.teamPayroll(save, teamId);
    return {
      rosterCount: count, rosterMax: rosterMax(save), spots: Math.max(0, rosterMax(save) - count),
      payroll: payroll, cap: C, capSpace: payroll == null ? null : C - payroll, tax: tax(save),
      minContract: d.Rules.minimumFor(0, C), maxContract: d.Rules.maximumFor(99, C)
    };
  }

  function birdRights(save, teamId, p) {
    var c = deps().Contracts.latestContract(save, p.id);
    return !!(c && c.status === 'expired' && c.teamId === teamId);
  }

  // Cap change if `releaseId` is waived now: his cap hit leaves, the money still guaranteed stays as dead cap
  function releaseDelta(save, releaseId) {
    var d = deps(), c = d.Contracts.activeContract(save, releaseId);
    if (!c) return 0;
    var y = d.Contracts.yearFor(c, save.calendar.seasonYear);
    return y ? d.Contracts.guaranteedFor(y) - y.capHit : 0;
  }

  /**
   * Can `teamId` sign this free agent at these terms? -> { ok, reason, exception, room }
   * opts: { releaseId (waived first), line (cached statLine), ignoreRoster }
   * reasons: 'not-available' | 'rfa-rights' | 'roster-full' | 'below-minimum' | 'above-maximum' | 'years' | 'over-cap' | 'cooldown'
   * exception: 'cap-space' | 'minimum' | 'bird-rights'
   */
  function canSign(save, teamId, playerId, salary, years, opts) {
    opts = opts || {};
    var p = inPool(save, playerId);
    if (!p) return { ok: false, reason: 'not-available' };
    var st = status(save, p);
    if (st.type === 'RFA' && st.rightsTeamId !== teamId) return { ok: false, reason: 'rfa-rights', rightsTeamId: st.rightsTeamId };
    var talk = store(save).talks[playerId + '|' + teamId];
    if (talk && talk.until && deps().Season.compareDates(save.calendar.currentDate, talk.until) < 0) return { ok: false, reason: 'cooldown', until: talk.until };
    var release = opts.releaseId && roster(save, teamId).some(function (q) { return q.id === opts.releaseId; }) ? opts.releaseId : null;
    if (!opts.ignoreRoster && roster(save, teamId).length - (release ? 1 : 0) >= rosterMax(save)) return { ok: false, reason: 'roster-full' };
    var dm = demand(save, p, opts.line);
    if (!(salary >= dm.minimum)) return { ok: false, reason: 'below-minimum', minimum: dm.minimum };
    if (salary > dm.maximum) return { ok: false, reason: 'above-maximum', maximum: dm.maximum };
    if (!(years >= 1 && years <= CONFIG.maxYears)) return { ok: false, reason: 'years' };
    var payroll = (deps().Contracts.teamPayroll(save, teamId) || 0) + (release ? releaseDelta(save, release) : 0);
    var room = cap(save) - payroll;
    if (salary <= room) return { ok: true, exception: 'cap-space', room: room };
    if (birdRights(save, teamId, p)) return { ok: true, exception: 'bird-rights', room: room };
    if (salary <= dm.minimum && years <= CONFIG.minimumMaxYears) return { ok: true, exception: 'minimum', room: room };
    return { ok: false, reason: 'over-cap', room: room };
  }

  /**
   * At the player's asking terms (the "players you can afford" filter): cap room,
   * the minimum exception or Bird rights. Roster space isn't counted (a player can
   * be released to make room).
   */
  function affordable(save, teamId, p, dm) {
    dm = dm || demand(save, p);
    return canSign(save, teamId, p.id, dm.salary, dm.years, { ignoreRoster: true }).ok;
  }

  // Record for the player's view of a team: win share this season (0.5 until 10 games)
  function appeal(save, teamId) {
    var s = save.standings && save.standings[teamId];
    var g = s ? s.wins + s.losses : 0;
    return g >= 10 ? s.wins / g : 0.5;
  }

  /**
   * Would the player accept? Deterministic for the same offer on the same
   * day; never shown to the user. -> { accepted, floor, note }
   */
  function evaluate(save, teamId, p, salary, years, dm) {
    var d = deps(), Y = save.calendar.seasonYear;
    dm = dm || demand(save, p);
    var r = d.R.rng('fa-will:' + seed(save) + ':' + p.id + ':' + Y);
    var f = 0.88 + r.next() * 0.12;                                       // how hard he holds out (0.88–1.00 of his ask)
    var lean = (0.5 - appeal(save, teamId)) * 0.12;                       // a losing team must pay more, a winner less
    var per = p.personality;
    if (per === 'competitor') lean *= 2;
    var adj = lean + (per === 'spotlight' ? 0.03 : per === 'easygoing' ? -0.03 : per === 'volatile' ? 0.02 : 0);
    if (d.Staff && d.Staff.recruitingBoost) { try { adj -= d.Staff.recruitingBoost(save, teamId) * 0.003; } catch (e) { /* no staff */ } }
    if (birdRights(save, teamId, p)) adj -= 0.03;                          // familiarity with his old team
    var talk = store(save).talks[p.id + '|' + teamId];
    if (talk && talk.seasonYear === Y) adj += 0.02 * talk.rejections;
    var gap = Math.abs(years - dm.years);
    var floor = dm.salary * (f + adj) * (1 + (dm.isMinimum ? 0.01 : 0.03) * gap);
    floor = Math.max(dm.minimum, floor);
    var accepted = salary >= floor - 1;
    var note = accepted ? null : salary < dm.salary * 0.9 ? 'far' : gap >= 2 ? 'years' : 'close';
    return { accepted: accepted, floor: floor, note: note };
  }

  /* --- moving players --------------------------------------------------------------------- */

  function freeJersey(save, teamId, n) {
    var taken = {}; roster(save, teamId).forEach(function (q) { taken[q.jerseyNumber] = true; });
    if (!taken[n]) return n;
    for (var i = 0; i < JERSEYS.length; i++) if (!taken[JERSEYS[i]]) return JERSEYS[i];
    for (var j = 0; j < 100; j++) if (!taken[j]) return j;
    return n;
  }
  function fixLineup(save, teamId, force) {
    var R = deps().Roster, list = roster(save, teamId);
    if (!save.lineups) return;
    if (force || !R.validateLineup(save.lineups[teamId], list)) save.lineups[teamId] = R.bestLineup(list);
  }
  function ensureSeasonStats(save, p) {
    var s = save.stats && save.stats.season;
    if (!s || !s.players || s.players[p.id]) return;
    var any = s.players[Object.keys(s.players)[0]];
    var z = {}; Object.keys(any || {}).forEach(function (k) { z[k] = 0; });
    s.players[p.id] = z;
  }

  /** Into the pool (contract already ended or waived). */
  function toPool(save, p, source, date) {
    var from = p.teamId, team = teamById(save, from);
    save.players = save.players.filter(function (q) { return q.id !== p.id; });
    p.teamId = null;
    // morale events are about a rostered player's situation; they go with the roster spot
    if (save.morale && Array.isArray(save.morale.events)) save.morale.events = save.morale.events.filter(function (e) { return e.playerId !== p.id; });
    p.fa = { since: date, fromTeamId: from || null, fromTeamName: team ? team.fullName : null, source: source };
    store(save);
    save.freeAgents.push(p);
    if (from && save.lineups && save.lineups[from] && Object.keys(save.lineups[from]).some(function (k) { return save.lineups[from][k] === p.id; })) fixLineup(save, from, true);
    return p;
  }

  /**
   * Signs the player (terms already checked): the same record moves onto the
   * roster, a contract is created and logged ('signed-free-agent' / 're-signed').
   */
  function sign(save, teamId, playerId, salary, years, opts) {
    opts = opts || {};
    var d = deps(), Y = opts.startSeason || save.calendar.seasonYear, date = opts.date || save.calendar.currentDate;
    var p = inPool(save, playerId);
    if (!p) return null;
    var sched = salaries(save, p, salary, years), type = sched.type;
    save.freeAgents = save.freeAgents.filter(function (q) { return q.id !== playerId; });
    p.teamId = teamId;
    p.jerseyNumber = freeJersey(save, teamId, p.jerseyNumber);
    delete p.fa;
    save.players.push(p);                                   // on the roster before the log (news reads it)
    var c = d.Contracts.sign(save, playerId, sched.salaries, { teamId: teamId, date: date, startSeason: Y, type: type, txType: 'signed-free-agent',
      eventKey: opts.eventKey || 'fa-signing:' + Y + ':' + playerId + ':' + teamId });
    if (!c) {                                               // couldn't sign: back to the pool unchanged
      save.players = save.players.filter(function (q) { return q.id !== playerId; });
      p.teamId = null; save.freeAgents.push(p);
      return null;
    }
    ensureSeasonStats(save, p);
    delete store(save).talks[playerId + '|' + teamId];
    if (!opts.batch) { fixLineup(save, teamId, false); if (save.morale) d.Morale.ensure(save); }
    return c;
  }

  /** Waives a rostered player (guaranteed money stays on the cap) and he becomes an unrestricted free agent. */
  function release(save, teamId, playerId, opts) {
    opts = opts || {};
    var d = deps(), date = opts.date || save.calendar.currentDate;
    var p = roster(save, teamId).filter(function (q) { return q.id === playerId; })[0];
    if (!p) return { released: false, reason: 'not-on-roster' };
    if (roster(save, teamId).length <= 5) return { released: false, reason: 'roster-size' };
    var c = d.Contracts.activeContract(save, playerId);
    if (c) d.Contracts.waive(save, c.id, date);
    toPool(save, p, 'waived', date);
    if (save.morale) d.Morale.ensure(save);
    return { released: true };
  }

  /**
   * The season-by-season salaries a deal at `salary` x `years` pays (minimum deals
   * follow the minimum scale, others get the annual raise). -> { type, salaries, total }
   */
  function salaries(save, p, salary, years) {
    var d = deps(), C = cap(save), exp = Number.isInteger(p.experience) ? p.experience : 0;
    var min = d.Rules.minimumFor(exp, C), max = d.Rules.maximumFor(exp, C);
    var type = salary <= min ? 'minimum' : salary >= max ? 'maximum' : 'veteran', list = [];
    for (var i = 0; i < years; i++) list.push(type === 'minimum' ? d.Rules.minimumFor(exp + i, C) : Math.round(salary * Math.pow(1 + d.Rules.RAISE, i)));
    return { type: type, salaries: list, total: list.reduce(function (a, b) { return a + b; }, 0) };
  }

  /**
   * The user's offer. -> { accepted, reason?, note?, contract?, until? }
   * offer: { salary, years, releaseId? }
   */
  function offer(save, teamId, playerId, terms) {
    var d = deps(), Y = save.calendar.seasonYear;
    var p = inPool(save, playerId);
    var chk = canSign(save, teamId, playerId, terms.salary, terms.years, { releaseId: terms.releaseId });
    if (!chk.ok) return { accepted: false, reason: chk.reason, until: chk.until, minimum: chk.minimum, maximum: chk.maximum };
    var dm = demand(save, p);
    var ev = evaluate(save, teamId, p, terms.salary, terms.years, dm);
    var key = playerId + '|' + teamId, talks = store(save).talks;
    if (!ev.accepted) {
      var t = talks[key] && talks[key].seasonYear === Y ? talks[key] : { seasonYear: Y, rejections: 0, until: null };
      t.rejections++;
      if (t.rejections >= CONFIG.maxRejections) { t.until = d.Season.addDays(save.calendar.currentDate, CONFIG.cooldownDays); t.rejections = 0; }
      talks[key] = t;
      return { accepted: false, reason: 'rejected', note: ev.note, until: t.until };
    }
    if (terms.releaseId && roster(save, teamId).length >= rosterMax(save)) {
      var rel = release(save, teamId, terms.releaseId);
      if (!rel.released) return { accepted: false, reason: rel.reason };
    }
    var c = sign(save, teamId, playerId, terms.salary, terms.years);
    return c ? { accepted: true, contract: c } : { accepted: false, reason: 'not-available' };
  }

  /* --- lists for the tab -------------------------------------------------------------------- */

  /** Every free agent with what the table shows. */
  function available(save, teamId) {
    return pool(save).map(function (p) {
      var line = statLine(save, p), dm = demand(save, p, line), st = status(save, p);
      var chk = canSign(save, teamId, p.id, dm.salary, dm.years, { line: line });
      var money = chk.reason === 'roster-full' ? canSign(save, teamId, p.id, dm.salary, dm.years, { line: line, ignoreRoster: true }) : chk;
      return { player: p, status: st, line: line, demand: dm, affordable: money.ok, check: chk,
        fromTeamId: p.fa && p.fa.fromTeamId || null, fromTeamName: p.fa && p.fa.fromTeamName || null };
    });
  }

  /**
   * The next free-agency class (summer after this season), from the contracts:
   * kind 'expiring' (last live season is this one), 'player-option' / 'team-option'
   * (a pending option on next season: a POTENTIAL free agent). type: projected UFA / RFA;
   * conditional: options pending, or an RFA (rights depend on his team).
   */
  function upcoming(save) {
    var d = deps(), Y = save.calendar.seasonYear, out = [];
    (save.players || []).forEach(function (p) {
      var c = d.Contracts.activeContract(save, p.id);
      if (!c) return;
      var live = c.years.filter(function (y) { return y.optionStatus !== 'declined'; });
      if (!live.length) return;
      var last = live[live.length - 1].seasonYear, next = d.Contracts.yearFor(c, Y + 1);
      var kind = null;
      if (last === Y) kind = 'expiring';
      else if (next && next.option && next.optionStatus === 'pending' && last === Y + 1) kind = next.option === 'player' ? 'player-option' : 'team-option';
      if (!kind) return;
      var now = d.Contracts.yearFor(c, Y);
      var type = d.Rules.freeAgencyStatus(c);
      out.push({ player: p, contract: c, kind: kind, type: type, conditional: kind !== 'expiring' || type === 'RFA',
        salary: now ? now.salary : null, endSeason: kind === 'expiring' ? Y : Y + 1, faYear: Y + 1, optionSalary: next && kind !== 'expiring' ? next.salary : null,
        line: statLine(save, p) });
    });
    return out;
  }

  /* --- offseason (season rollover) --------------------------------------------------------- */

  function rankOn(save, teamId, p) {
    var list = roster(save, teamId).map(function (q) { return q.overall; }).sort(function (a, b) { return b - a; });
    return list.indexOf(p.overall) + 1;
  }

  // Options for the new season: players decide theirs, CPU teams theirs; the user's team options are exercised
  function decideOptions(save, Y, date) {
    var d = deps(), out = { exercised: 0, declined: 0 };
    (save.players || []).forEach(function (p) {
      var c = d.Contracts.activeContract(save, p.id);
      if (!c) return;
      c.years.forEach(function (y) {
        if (!y.option || y.optionStatus !== 'pending' || y.seasonYear > Y) return;
        var dm = demand(save, p, null), go;
        if (y.option === 'player') go = !(dm.salary > y.salary * 1.1 && p.age <= 31);
        else if (c.teamId === save.userTeamId) go = true;
        else go = y.salary <= Math.max(dm.salary * 1.25, dm.minimum) || rankOn(save, c.teamId, p) <= 8;
        if (go) { d.Contracts.exerciseOption(save, c.id, y.seasonYear, date); out.exercised++; }
        else { d.Contracts.declineOption(save, c.id, y.seasonYear, date); out.declined++; }
      });
    });
    return out;
  }

  /**
   * Runs at the season rollover, after the calendar moved to season Y and
   * players aged, before the new season's stats. Replaces the old
   * "everyone re-signs" stand-in for CPU teams.
   */
  function offseason(save, Y, date) {
    var d = deps(), sd = seed(save), C = cap(save);
    store(save);
    var out = { options: null, resigned: 0, released: 0, signed: 0, retired: 0, generated: 0 };
    var before = pool(save).slice(), changed = {};
    out.options = decideOptions(save, Y, date);
    d.Contracts.onNewSeason(save, Y, date);
    // Expired deals
    save.players.slice().forEach(function (p) {
      if (!p.teamId || d.Contracts.activeContract(save, p.id)) return;
      if (p.teamId === save.userTeamId) {
        // the user's players: re-signed with his team at market value (unchanged behavior)
        var yrs = p.age <= 27 ? 3 : p.age <= 31 ? 2 : 1;
        var base = Math.max(1200000, Math.round(d.Contracts.marketShare(p.overall) * C));
        var sal = []; for (var i = 0; i < yrs; i++) sal.push(Math.round(base * Math.pow(1.05, i)));
        if (d.Contracts.sign(save, p.id, sal, { teamId: p.teamId, date: date, startSeason: Y, type: 'veteran', eventKey: 're-sign:' + Y + ':' + p.id })) out.resigned++;
        return;
      }
      var r = d.R.rng('fa-keep:' + sd + ':' + Y + ':' + p.id);
      var rank = rankOn(save, p.teamId, p), rfa = d.Rules.freeAgencyStatus(d.Contracts.latestContract(save, p.id)) === 'RFA';
      var keep = rank <= 5 ? 0.85 : rank <= 8 ? 0.7 : rank <= 11 ? 0.45 : 0.2;
      if (rfa) keep = Math.max(keep, p.potential >= 70 ? 0.9 : 0.6);
      if (p.age >= 33) keep *= 0.7;
      var dm = demand(save, p, null);
      if ((d.Contracts.teamPayroll(save, p.teamId) || 0) + dm.salary > tax(save)) keep *= 0.6;
      if (r.chance(keep)) {
        var s2 = salaries(save, p, dm.salary, dm.years);
        if (d.Contracts.sign(save, p.id, s2.salaries, { teamId: p.teamId, date: date, startSeason: Y, type: s2.type, eventKey: 're-sign:' + Y + ':' + p.id })) out.resigned++;
      } else { changed[p.teamId] = true; toPool(save, p, 'expired', date); out.released++; }
    });
    // A summer older (pool players who were already unsigned; rostered players aged with the league)
    before.forEach(function (p) { if (p.birthDate && d.Season.ageOn) p.age = d.Season.ageOn(p.birthDate, save.calendar.currentDate); else p.age++; });
    // Old unsigned players may retire
    pool(save).slice().forEach(function (p) {
      var r = d.R.rng('fa-retire:' + sd + ':' + Y + ':' + p.id);
      var unsignedYears = p.fa && p.fa.since ? Y - d.Season.parseDate(p.fa.since).year : 0;
      var pr = p.age >= 36 ? 0.7 : p.age >= 34 && p.overall < 62 ? 0.5 : p.age >= 31 && p.overall < 50 ? 0.4 : unsignedYears >= 2 && p.overall < 55 ? 0.5 : 0;
      if (!pr || !r.chance(pr)) return;
      d.Contracts.retire(save, p.id, date);
      save.freeAgents = save.freeAgents.filter(function (q) { return q.id !== p.id; });
      var arch = JSON.parse(JSON.stringify(p)); arch.retiredDate = date; arch.retired = true;
      (save.retiredPlayers = save.retiredPlayers || []).push(arch);
      out.retired++;
    });
    // Controlled top-up: only below the floor
    var floor = Math.round(save.teams.length * CONFIG.poolFloorPerTeam);
    if (pool(save).length < floor) { var add = generate(save, floor - pool(save).length, 'supplemental'); save.freeAgents = save.freeAgents.concat(add); out.generated += add.length; }
    // CPU teams refill to the roster size: best player they can sign at his ask (cap room) or at the minimum
    var order = d.R.rng('fa-order:' + sd + ':' + Y).shuffle(save.teams.filter(function (t) { return t.id !== save.userTeamId; }).map(function (t) { return t.id; }));
    for (var round = 0; round < rosterMax(save); round++) {
      order.forEach(function (tid) {
        if (roster(save, tid).length >= rosterMax(save)) return;
        var best = null;
        pool(save).forEach(function (p) {
          var dm = demand(save, p, null), st = status(save, p);
          if (st.type === 'RFA' && st.rightsTeamId !== tid) return;
          var room = C - (d.Contracts.teamPayroll(save, tid) || 0);
          var terms = dm.salary <= room ? { salary: dm.salary, years: dm.years } : dm.salary <= dm.minimum * 1.15 ? { salary: dm.minimum, years: Math.min(dm.years, CONFIG.minimumMaxYears) } : null;
          if (!terms) return;
          var value = p.overall + (p.age <= 23 ? 0.3 * (p.potential - p.overall) : 0);
          if (!best || value > best.value) best = { p: p, terms: terms, value: value };
        });
        if (!best) return;
        if (sign(save, tid, best.p.id, best.terms.salary, best.terms.years, { date: date, startSeason: Y, batch: true, eventKey: 'fa-signing:' + Y + ':' + best.p.id + ':' + tid })) { out.signed++; changed[tid] = true; }
      });
    }
    // A team the pool couldn't fill gets generated players at the minimum (never below the roster size)
    order.forEach(function (tid) {
      var need = rosterMax(save) - roster(save, tid).length;
      if (need <= 0) return;
      var add = generate(save, need, 'supplemental');
      save.freeAgents = save.freeAgents.concat(add); out.generated += add.length;
      add.forEach(function (p) { var m = d.Rules.minimumFor(p.experience || 0, C); if (sign(save, tid, p.id, m, 1, { date: date, startSeason: Y, batch: true })) { out.signed++; changed[tid] = true; } });
    });
    save.teams.forEach(function (t) { fixLineup(save, t.id, t.id !== save.userTeamId && !!changed[t.id]); });
    if (save.morale) d.Morale.ensure(save);
    // RFA rights and talks from last season are over
    store(save).talks = {};
    return out;
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, ensure: ensure, generate: generate, status: status, statLine: statLine, demand: demand,
    overview: overview, canSign: canSign, affordable: affordable, evaluate: evaluate, offer: offer, salaries: salaries, sign: sign, release: release,
    available: available, upcoming: upcoming, decideOptions: decideOptions, offseason: offseason, marketFactor: marketFactor
  };
});
