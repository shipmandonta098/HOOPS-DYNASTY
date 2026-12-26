/* ==========================================================================
   HOOPS DYNASTY — free agency (model, no DOM)

     save.freeAgents = [ Player ]          unsigned players (teamId null), the pool
     save.freeAgency = { version, seed, initialized, talks: { 'playerId|teamId': { seasonYear, rejections, until } },
                         agents: [ { id, name } ] }     fixed per dynasty; player.agentId points into it

   A free agent is an ordinary player record that lives in save.freeAgents
   instead of save.players (like save.retiredPlayers), so every system that
   reads rosters keeps seeing only rostered players. Moving between the two
   lists never copies a player. p.fa = { since, fromTeamId, fromTeamName, source }
   says where they came from ('initial' | 'supplemental' | 'expired' | 'waived').

   Who decides a team's roster is HDControl's call (scripts/control.js): every
   CPU branch (signings, claims, matched sheets, 10-day and hardship use, team
   options, re-signing, trims, refills) runs for 'ai' teams, which includes the
   user's team while Commissioner Mode delegates it. A 'frozen' franchise (one the
   user controls but isn't running) is treated like the user's: no CPU moves, the
   user's claims stand, its sheets go unmatched, expiring deals reach free agency
   with Bird rights, and the roster floor is filled with minimum deals.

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

   Roles (desiredRole / roleReaction / roleFit): each free agent wants one of
   ROLE_LADDER (the morale ROLE_CATALOG ids), stored as p.fa.role for the
   season, from his league standing, last season's minutes and starts, age,
   potential, experience, personality and loyalty (seeded variation).

   Signing (canSign / evaluate / offer): a team needs a roster spot and either
   cap room, the minimum-salary exception (up to 2 years at the minimum) or
   Bird rights (re-signing its own player whose contract expired). The player
   weighs salary, years and the offered role together: a private floor near
   his asking price (team record, personality, staff recruiting, Bird rights,
   earlier refusals), raised by a years mismatch and a smaller role, lowered by
   a bigger one; a role far below his wish is refused at any price. A refusal
   comes with its main reason; after CONFIG.maxRejections he stops talking to
   that team for a week. The agreed role is stored as player.promise
   { role, teamId, contractId, date, until } and scripts/morale.js holds the
   team to it through the playing-time factor.

   Options (optionProblem / optionReaction): a player or team option on the
   final season of a 2+ year deal above the minimum (salaries() gives the
   structure, e.g. '3+1 PO', committed / optional / guaranteed money and the
   free-agency year). A player option lowers his floor, a team option raises
   it (by leverage, age, upside, personality; seeded per player) and a few
   players with leverage refuse any team option. The contract module stores
   the option (Year.option / optionStatus), so every screen reads it from there.

   Agents (agentFor): every player has a fictional agent for his career; the
   agent speaks for him in negotiation (third person, seeded variants of the
   LINES templates). A refusal names the main reason and, when a single change
   would get it done, the agent's counter. No agency simulation.

   Waivers (release / processWaivers): a released player under contract
   (p.fa.waivers = { clears, contractId, claims }) can't be signed for
   CONFIG.waiverDays. Then, worst record first, the first team with a valid
   claim (roster spot; cap room or a minimum-level salary) takes over the
   contract (HDContracts.claim); the user claims from the Waivers tab, CPU
   teams claim fair-priced players who'd make their top 12 (a full roster
   cuts a clearly worse, cheap player first). Otherwise he clears into the
   pool and the dead money stays. Daily from HDGameSim.advanceDay and at the
   rollover, on their own seeded streams.

   Buyouts (buyoutTerms / buyout): the user offers part of the guaranteed
   money still owed; the agent's floor is that money less what the player
   expects elsewhere (more willing when he wants out, firmer after refusals),
   and he names his number on a refusal. The buyout is dead money; the player
   goes through waivers.

   Offer sheets (canSign -> sheet, offer / tender, processSheets): another
   team's restricted free agent can only be signed to an offer sheet (cap
   room or the minimum, no options). He weighs it like any offer; once he
   signs, p.fa.sheet holds the terms and the offering team's roster spot and
   cap room are held (sheetLoad). His team has CONFIG.sheetDays to match: a
   CPU team decides in context (cpuMatches: rotation rank, youth and upside,
   price against his value, the tax, roster room; seeded), the user from the
   Offer Sheets tab (respondSheet; unanswered = not matched). Matched: he
   stays on the sheet's terms ('offer-sheet-matched'); otherwise he joins the
   offering team ('offer-sheet-signed'), with its role promise. CPU teams
   make sheets too (cpuTender, offseason refill and in season, cap room only):
   decided at once between CPU teams, left to the user for his players.
   Pending sheets settle at the rollover.

   In-season CPU moves (cpuMoves, daily during the regular season from
   HDGameSim.advanceDay, own seeded streams): a CPU team with an open roster
   spot fills it with the best free agent it can pay (cap room, or the
   minimum); a full team occasionally swaps its worst cheap player for one at
   least 4 OVR better who'd make its top 12; after the trade deadline a
   losing team may buy out a veteran outside its core, who then goes through
   waivers and onto the market. Same signing rules as the offseason refill.

   Offseason (offseason, from HDGameSim.startNextSeason): pending waivers are
   settled first; player and team
   options for the new season are decided in context (decideOptions: market
   value against the option salary, age, rotation rank, upside, tax, team
   record), contracts expire, CPU teams re-sign or let players go (deal
   structure from cpuStructure, checked against the player's evaluate), CPU teams
   refill to the roster size from the pool (retirements, free agents included, are
   decided earlier, at the season's end: scripts/retirement.js), and only if the pool falls under
   CONFIG.poolFloorPerTeam per team is it topped up with generated players.
   The user's expiring players who weren't extended reach free agency (his
   team keeps their Bird rights there); the user's team options are
   exercised; his roster is topped up to CONFIG.userRosterFloor with 1-year
   minimum deals if expirations left it short.

   FINANCIAL RULES (HDFinancialRules.capFit, through fit()): every signing, claim, 10-day deal,
   conversion, extension, offer sheet and sheet match passes the league's cap test. Soft cap:
   cap room, Bird rights (own players, if on) or the minimum exception (if on); offer sheets
   need cap room. Hard cap: the payroll after the deal must fit under the cap, no exceptions
   (an extension is tested on next season's payroll). No cap: no limit. CPU teams pick only
   terms the rules allow (cpuPayable) and, with no cap, spend at a player's ask up to the tax
   line (cpuLine). Exempt so a roster stays playable: the user's CONFIG.userRosterFloor top-up
   and generated minimum players up to CONFIG.hardCapRosterFloor.

   CPU MONEY (cpuMoney): a CPU team's spending also follows its cash and its owner's spending
   trait (save.owners[].traits.spending, 0–100). 'red' (cash below $0): it adds no salary above
   the minimum (free agents, in-season signings and offer sheets go through cpuLine, which drops
   to its current payroll), and re-signs an expiring player above the minimum only if he's one of
   its top three (keep chance ×0.25 otherwise). 'tight' (cash below cap × (1 − spending/100): a
   frugal owner tightens sooner): no re-signing into the luxury tax (keep chance ×0.25 instead of
   ×0.6). Payroll then comes down as contracts end. The seeded draws are unchanged (the same
   streams, only the thresholds move). Not done: CPU salary-dump trades.

   Extensions (expiring / extensionCheck / extensionOffer): during a
   contract's final season the user negotiates with his own player in the
   same dialog: the deal starts next season (HDContracts.extend), Bird rights
   (no roster check; the cap rules above apply), his demand moved by morale (HDMorale
   contractOutlook: a home discount when happy, more when not; an unhappy
   player may refuse to talk and test free agency). Same decision, refusals,
   counter and role promise as a free-agent offer.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    if (node) return {
      R: require('./random.js'), Season: require('./season.js'), Rules: require('../data/contract-rules.js'), FinRules: require('./financial-rules.js'), Contracts: require('./contracts.js'),
      Roster: require('./roster.js'), Ratings: require('./player-ratings.js'), Personnel: require('./personnel.js'), Portraits: require('./portraits.js'), Identity: require('./player-identity.js'),
      Bio: require('./player-bio.js'), Career: require('./player-career.js'), Morale: require('./morale.js'), Mental: require('./player-mental.js'),
      Tendencies: require('./player-tendencies.js'), CareerStats: require('./career-stats.js'), Tx: require('./transactions.js'), Schedule: require('./schedule.js'),
      Staff: require('./coaching-staff.js'), News: require('./news.js'), Maternity: require('./maternity.js')
    };
    return {
      R: root.HDRandom, Season: root.HDSeason, Rules: root.HDContractRules, FinRules: root.HDFinancialRules, Contracts: root.HDContracts, Roster: root.HDRoster, Ratings: root.HDPlayerRatings, Personnel: root.HDPersonnel,
      Portraits: root.HDPortraits, Identity: root.HDPlayerIdentity, Bio: root.HDPlayerBio, Career: root.HDPlayerCareer, Morale: root.HDMorale,
      Mental: root.HDPlayerMental, Tendencies: root.HDTendencies, CareerStats: root.HDCareerStats, Tx: root.HDTransactions, Schedule: root.HDSchedule,
      Staff: root.HDStaff, News: root.HDNews, Maternity: root.HDMaternity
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
    maxRejections: 4,
    cooldownDays: 7,
    waiverDays: 2,                  // a released player under contract can be claimed for this long
    userRosterFloor: 8,
    hardCapRosterFloor: 13,         // under a hard cap, generated minimum players fill a CPU roster only as far as the cap allows, but always to this             // at the rollover the user's roster is topped up to this with 1-year minimum deals
    // in-season CPU moves (cpuMoves): daily chance a team with an open spot fills it, daily chance a
    // full team looks for an upgrade; buyouts happen once per eligible player, at this chance, on a
    // seeded day within buyoutWindow days after the trade deadline
    cpuFillRate: 0.35,
    cpuLookRate: 0.04,
    buyoutChance: 0.3,
    buyoutWindow: 21,
    cpuBuyoutsPerTeam: 2,
    sheetDays: 2,                   // the rights team's window to match an offer sheet
    // [min, max, weight %]; the 70–75 band leans low (75 is uncommon)
    bands: [[76, 80, 1], [70, 75, 9], [65, 69, 20], [60, 64, 30], [50, 59, 30], [40, 49, 10]],
    within: { 70: [24, 22, 19, 16, 12, 7], 76: [40, 27, 17, 10, 6] }
  };
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  var HEIGHTS = { PG: [72, 77], SG: [75, 79], SF: [78, 81], PF: [80, 83], C: [82, 86] };
  var JERSEYS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 35, 40, 41, 42, 43, 44, 45, 50, 51, 55, 77, 88];

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  // the user GM's standing with agents (scripts/reputation.js); null when not loaded
  function Rep() { return typeof module === 'object' && module.exports ? require('./reputation.js') : (typeof self !== 'undefined' ? self.HDReputation : null); }
  function round10k(v) { return Math.round(v / 10000) * 10000; }

  /* --- store -------------------------------------------------------------------- */

  function store(save) {
    if (!Array.isArray(save.freeAgents)) save.freeAgents = [];
    if (!save.freeAgency || typeof save.freeAgency !== 'object') save.freeAgency = { version: VERSION, seed: deps().R.seedOf(save), initialized: false, talks: {} };
    if (!save.freeAgency.talks) save.freeAgency.talks = {};
    if (!save.freeAgency.seed) save.freeAgency.seed = deps().R.seedOf(save);
    return save.freeAgency;
  }
  function seed(save) { return store(save).seed; }
  function pool(save) { return save.freeAgents || []; }
  function inPool(save, id) { return pool(save).filter(function (p) { return p.id === id; })[0] || null; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function roster(save, teamId) { return (save.players || []).filter(function (p) { return p.teamId === teamId; }); }
  function cap(save) { return (save.finances && save.finances.config && save.finances.config.salaryCap) || save.league.rules.salaryCap; }
  function tax(save) { return (save.finances && save.finances.config && save.finances.config.luxuryTax) || save.league.rules.luxuryTax; }
  // Financial Rules cap test (HDFinancialRules.capFit: cap type, Bird rights and minimum exceptions)
  function fit(save, payroll, salary, opts) { return deps().FinRules.capFit(save.league.rules, cap(save), payroll, salary, opts); }
  // How far a CPU team spends on free agents at their ask: the cap; with no cap, the tax line
  // (or 20% over the salary reference when there's no tax)
  function cpuLine(save, teamId) {
    var R = deps().FinRules.read(save.league.rules);
    var line = R.capType !== 'none' ? cap(save) : R.taxEnabled === 'on' ? tax(save) : Math.round(cap(save) * 1.2);
    // a CPU team in the red adds no salary above the minimum (CPU MONEY)
    if (teamId && cpuMoney(save, teamId) === 'red') line = Math.min(line, deps().Contracts.teamPayroll(save, teamId) || 0);
    return line;
  }
  // CPU MONEY: 'ok' | 'tight' | 'red' from the franchise's cash and its owner's spending trait (the user's team: 'ok')
  function cpuMoney(save, teamId) {
    if (!teamId || Ctl().held(save, teamId)) return 'ok';
    var f = save.finances && save.finances.teams && save.finances.teams[teamId];
    if (!f || !isFinite(f.cash)) return 'ok';
    if (f.cash < 0) return 'red';
    var o = (save.owners || []).filter(function (x) { return x.teamId === teamId; })[0];
    var sp = o && o.traits && typeof o.traits.spending === 'number' ? o.traits.spending : 50;
    return f.cash < cap(save) * (1 - Math.max(0, Math.min(100, sp)) / 100) ? 'tight' : 'ok';
  }
  // The terms a CPU team can pay a free agent: his ask within its spending line, or the minimum
  // (not on an offer sheet) when he asks for about that; null if the cap rules allow neither
  function cpuPayable(save, payroll, dm, sheet, teamId) {
    if (dm.salary <= cpuLine(save, teamId) - payroll && fit(save, payroll, dm.salary, {}).ok) return { salary: dm.salary, years: dm.years };
    if (!sheet && dm.salary <= dm.minimum * 1.15 && fit(save, payroll, dm.minimum, { minimum: true }).ok) return { salary: dm.minimum, years: Math.min(dm.years, minimumYears(save)) };
    return null;
  }
  // Can the rights team keep its restricted free agent on the sheet's terms? (Bird rights; a hard cap needs room)
  function matchFits(save, rightsId, s) { return fit(save, (deps().Contracts.teamPayroll(save, rightsId) || 0) + sheetLoad(save, rightsId).salary, s.salary, { own: true }).ok; }
  function rosterMax(save) { return save.league.rules.rosterSize; }
  // Financial Rules (scripts/financial-rules.js): contract length, guarantee and option limits
  function yearLimit(save, own) { return deps().FinRules.maxYears(save.league.rules, own); }
  function minimumYears(save) { return Math.min(CONFIG.minimumMaxYears, yearLimit(save, false)); }
  /** Why this guarantee can't go on a new deal (null: allowed). */
  function guaranteeProblem(save, g) {
    var kind = g && (g.kind === 'partial' || g.kind === 'none') ? g.kind : 'full';
    return deps().FinRules.guaranteeAllowed(save.league.rules, kind) ? null : 'guarantee-off';
  }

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
    var share = d.Personnel.share(save.league.rules, 'players');     // the Players setting (scripts/personnel.js)
    // the league's first pool is generated at once: exactly round(count × share) women (HDPersonnel.assign)
    var exact = tag === 'initial' ? d.Personnel.assign(count, share, d.R.rng('fa-genders:' + sd + ':' + Y)) : null;
    var used = {};
    (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || []).forEach(function (p) { if (p.firstName) used[d.Identity.fold(d.Identity.fullName(p))] = true; });
    for (var i = 0, n = 0; list.length < count && n < count * 3; n++) {
      var id = 'pl-fa' + Y + (tag === 'initial' ? '' : 's') + '-' + String(n + 1).padStart(3, '0');
      if (ids[id]) continue;
      var rng = d.R.rng('fa-gen:' + sd + ':' + id);
      var t = targetOverall(rng), age = ageFor(rng, t.value), pos = rng.pick(POSITIONS);
      var gender = exact ? exact[list.length] : d.Ratings.genderFor(rng, share);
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
    // Player Life Events (scripts/family.js): once per generated group
    var Fam = typeof module === 'object' && module.exports ? require('./family.js') : self.HDFamily;
    if (Fam && list.length) { Fam.assign(save, list, 'fa:' + sd + ':' + list[0].id, save.calendar.currentDate); Fam.prospectNews(save, list, { freeAgent: true }); }
    d.Morale.addPersonalities(list, sd);
    d.Mental.addMissing(list, sd);
    d.Tendencies.addMissing(list, sd);
    d.Tx.addDraftHistory(Object.assign({}, save, { players: list }));     // same log (shared object), these players only
    list.forEach(function (p) { p.fa = { since: save.calendar.currentDate, fromTeamId: null, fromTeamName: null, source: tag }; storeRole(save, p); assignAgent(save, p); });
    return list;
  }

  /** Initial pool, once per dynasty (new dynasties and the migration). Existing players and contracts are never touched. */
  function ensure(save) {
    var fa = store(save);
    // desired roles for a pool made before roles existed (schema 27)
    save.freeAgents.forEach(function (p) { if (p.fa && !(p.fa.role && p.fa.role.season === save.calendar.seasonYear)) storeRole(save, p); });
    // every player has an agent for his career (pool and rosters, schema 28 and earlier)
    agents(save);
    (save.players || []).concat(save.freeAgents).forEach(function (p) { assignAgent(save, p); });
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
    return { seasonYear: row.seasonYear, label: row.label, current: !!cur, g: l.totals.g, gs: l.totals.gs || 0, mpg: l.perGame.mp, ppg: l.perGame.pts, rpg: l.perGame.trb, apg: l.perGame.ast, per: l.advanced.per };
  }

  // Unsigned players lower their price as the season goes on (preseason 100% -> 80% by the trade deadline)
  function marketFactor(save) {
    var d = deps(), ph = save.calendar.phase;
    if (ph === 'preseason') return 1;
    var s = d.Schedule.season(save, save.calendar.seasonYear);
    if (!s || !s.calendar) return 1;
    var open = s.calendar.opening, dl = d.Schedule.keyDates(s).marketDeadline;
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
    var min = d.Rules.minimumFor(exp, C, save.league.rules), max = d.Rules.maximumFor(exp, C, save.league.rules);
    var r = d.R.rng('fa-ask:' + seed(save) + ':' + p.id + ':' + Y);
    var youth = p.age <= 22 ? 0.35 : p.age <= 25 ? 0.2 : 0;
    var eff = p.overall + youth * Math.max(0, (p.potential || p.overall) - p.overall) - Math.max(0, p.age - 31) * 0.8;
    line = line === undefined ? statLine(save, p) : line;
    if (line && line.mpg >= 10 && line.per != null) eff += clamp((line.per - 15) * 0.25, -2.5, 2.5);
    var base = C * d.Contracts.marketShare(eff) * Math.exp(r.normal() * 0.1);
    var prev = d.Contracts.latestContract(save, p.id);
    if (prev && prev.status !== 'active') {
      var live = prev.years.filter(function (y) { return y.optionStatus !== 'declined'; });
      // his last salary anchors a little, in today's money: scaled by the cap then -> now (inflation, or a cap the
      // league changed), from the season's recorded rules; no record -> as paid
      var ly = live.length ? live[live.length - 1] : null, H = save.league.financeHistory, hr = ly && H && H[ly.seasonYear] && H[ly.seasonYear].rules;
      if (ly && base > 0) base = 0.8 * base + 0.2 * ly.salary * (hr && hr.salaryCap > 0 ? C / hr.salaryCap : 1);
    }
    base *= marketFactor(save);
    var salary = clamp(round10k(base), min, max);
    var isMinimum = salary <= min;
    var years = isMinimum ? r.int(1, 2) : p.age <= 24 ? r.int(2, 4) : p.age <= 29 ? r.int(3, 4) : p.age <= 32 ? r.int(2, 3) : r.int(1, 2);
    years = Math.min(years, yearLimit(save, false));                             // the league's maximum length
    return { salary: salary, years: years, minimum: min, maximum: max, isMinimum: isMinimum };
  }

  /* --- roles (desired, offered, promised) -------------------------------------------------- */
  // Ids and minutes ranges are the morale system's ROLE_CATALOG (scripts/morale.js);
  // the ladder orders the six roles a free agent can ask for or be offered.
  var ROLE_LADDER = ['reserve', 'prospect', 'rotation', 'sixth', 'starter', 'franchise'];
  function roleInfo(id) { var r = deps().Morale.ROLE_CATALOG.filter(function (x) { return x.id === id; })[0]; return r || null; }
  function roleLabel(id) { var r = roleInfo(id); return r ? r.label : id; }

  /**
   * The role he wants, from his standing in the league (how many rostered players
   * are better, per team), last season's minutes and starts, age, potential,
   * experience, personality and loyalty, with a little seeded variation so
   * similar players don't all want the same thing. Not stored (see desiredRole).
   */
  function computeRole(save, p) {
    var d = deps(), Y = save.calendar.seasonYear;
    var r = d.R.rng('fa-role:' + seed(save) + ':' + p.id + ':' + Y);
    var teams = Math.max(1, (save.teams || []).length);
    var slot = (save.players || []).filter(function (q) { return q.overall > p.overall; }).length / teams;   // ~ depth-chart spot on an average team
    var line = statLine(save, p), exp = Number.isInteger(p.experience) ? p.experience : 0, tr = p.traits || {};
    if (line && line.g >= 10) {
      slot -= line.mpg >= 30 ? 1.5 : line.mpg >= 24 ? 0.7 : line.mpg < 12 ? -0.8 : 0;
      if (line.gs / line.g >= 0.6) slot -= 1;
    }
    var per = p.personality;
    slot -= per === 'spotlight' ? 1.2 : per === 'volatile' ? 0.5 : 0;
    if ((per === 'professional' || per === 'easygoing') && p.age >= 31) slot += 1.2;
    if (typeof tr.loyalty === 'number') slot -= (50 - tr.loyalty) / 100;         // less loyal: thinks he's owed more
    if (p.age >= 34) slot += 1;                                                  // late career: knows where he stands
    if (exp >= 8 && p.age < 34) slot -= 0.3;
    slot += r.normal() * 0.9;
    if (slot < 0.7 && p.overall >= 78) return 'franchise';
    if (slot < 5) return 'starter';
    if (p.age <= 22 && (p.potential || p.overall) - p.overall >= 8 && p.overall < 72) return 'prospect';
    if (slot < 6.5) return 'sixth';
    if (slot < 10) return 'rotation';
    return 'reserve';
  }
  /** Desired role id, stored on p.fa.role for the season (set when he enters the pool and each summer). */
  function desiredRole(save, p) {
    var f = p.fa && p.fa.role;
    return f && f.season === save.calendar.seasonYear && ROLE_LADDER.indexOf(f.id) !== -1 ? f.id : computeRole(save, p);
  }
  function storeRole(save, p) { if (p.fa) p.fa.role = { id: computeRole(save, p), season: save.calendar.seasonYear }; }

  // How much a smaller role bothers him (personality, age, a seeded personal streak): ~0.4 easy .. ~1.6 proud
  function roleFlex(save, p) {
    var d = deps(), P = d.Morale.PERSONALITIES[p.personality] || d.Morale.PERSONALITIES.professional;
    var r = d.R.rng('fa-flex:' + seed(save) + ':' + p.id);
    return P.role * (p.age >= 31 ? 0.75 : p.age <= 23 ? 1.1 : 1) * (0.8 + r.next() * 0.4);
  }

  /**
   * How he feels about the offered role. -> { desired, offered, gap, severity,
   * level: 'meets'|'open'|'reluctant'|'no', label, text, premium }
   * premium: the share added to (negative: taken off) the salary he needs.
   */
  function roleReaction(save, p, offered) {
    var want = desiredRole(save, p), D = ROLE_LADDER.indexOf(want), O = ROLE_LADDER.indexOf(offered);
    if (O === -1) O = D;
    var gap = D - O, sev = gap > 0 ? gap * roleFlex(save, p) : 0;
    var starterish = want === 'starter' || want === 'franchise';
    var out = { desired: want, offered: ROLE_LADDER[O], gap: gap, severity: sev };
    if (gap <= 0) return Object.assign(out, { level: 'meets', label: 'Meets expectations', premium: -0.025 * Math.min(2, -gap),
      text: gap < 0 ? 'A bigger role than I expected. I like that.' : 'This role meets my expectations.' });
    if (p.age >= 31 && sev <= 1.1) return Object.assign(out, { level: 'open', label: 'Open to negotiation', premium: 0.03 * sev,
      text: 'I’m comfortable taking a smaller role at this stage of my career.' });
    if (sev < 0.9) return Object.assign(out, { level: 'open', label: 'Open to negotiation', premium: 0.04 * sev,
      text: 'I’d prefer to be ' + (want === 'franchise' ? 'the franchise player' : 'a ' + roleLabel(want).toLowerCase()) + ', but I’m willing to consider this role.' });
    if (sev < 1.9) return Object.assign(out, { level: 'reluctant', label: 'Reluctant', premium: 0.07 * sev,
      text: starterish ? 'I’m looking for a starting role.' : want === 'prospect' ? 'I need real minutes to develop.' : 'I’m looking for more consistent playing time.' });
    return Object.assign(out, { level: 'no', label: 'Not interested', premium: 0.12 * sev,
      text: offered === 'reserve' || offered === 'prospect' ? 'I’m not interested in a limited bench role.' : 'I don’t believe I’ll receive enough playing time here.' });
  }

  // Active promises on a team (players signed with a role)
  function promises(save, teamId, exceptId) {
    var Y = save.calendar.seasonYear;
    return roster(save, teamId).filter(function (q) { return q.id !== exceptId && q.promise && q.promise.teamId === teamId && q.promise.until >= Y; });
  }

  /**
   * Can the team honor this role? -> { warnings: [text], blocked } (advice only;
   * nothing is prohibited). blocked: an established starter or a crowded rotation
   * makes the promise hard to believe, which the player weighs too.
   */
  function roleFit(save, teamId, p, offered, releaseId) {
    var list = roster(save, teamId).filter(function (q) { return q.id !== releaseId; });
    var lineup = (save.lineups || {})[teamId] || {};
    var out = { warnings: [], blocked: false };
    var ahead = list.filter(function (q) { return q.overall > p.overall; }).length;
    var who = function (q) { return q.firstName + ' ' + q.lastName + ' (' + q.overall + ' OVR)'; };
    if (offered === 'starter' || offered === 'franchise') {
      var cur = list.filter(function (q) { return q.id === lineup[p.position]; })[0];
      if (cur && cur.overall >= p.overall) { out.warnings.push('You already have an established starting ' + p.position + ': ' + who(cur) + '.'); out.blocked = cur.overall >= p.overall + 3; }
      else if (cur) out.warnings.push('This signing may require adjustments to your starting lineup.');
      var promised = promises(save, teamId, releaseId).filter(function (q) { return q.promise.role === 'starter' || q.promise.role === 'franchise'; });
      if (promised.length >= 5) { out.warnings.push('You’ve already promised starting roles to ' + promised.length + ' players.'); out.blocked = true; }
    }
    if (offered === 'franchise') {
      var star = list.filter(function (q) { return q.overall >= p.overall + 2 || (q.promise && q.promise.role === 'franchise' && q.promise.until >= save.calendar.seasonYear); })[0];
      if (star) { out.warnings.push(who(star) + ' is already the face of your franchise.'); out.blocked = true; }
    }
    if (offered === 'sixth' && ahead >= 7 || offered === 'rotation' && ahead >= 9) {
      out.warnings.push('Your current rotation has limited available minutes: ' + ahead + ' players rate higher.');
      out.blocked = ahead >= (offered === 'sixth' ? 9 : 11);
    }
    if (offered === 'prospect' && ahead >= 13) out.warnings.push('There are few development minutes left on this roster.');
    return out;
  }

/* --- contract options ------------------------------------------------------------------- */

  // Negotiating leverage 0..1: what he can get elsewhere (ask as a share of the cap) and the role he expects
  function leverage(save, p, dm) {
    dm = dm || demand(save, p, null);
    return clamp(dm.salary / cap(save) / 0.25, 0, 1) * 0.6 + ROLE_LADDER.indexOf(desiredRole(save, p)) / 5 * 0.4;
  }

  /**
   * How he values an option on the final season. -> { option, level, premium, refuse }
   * premium: share added to (negative: taken off) the salary he needs.
   * Player option: control over his future, worth more with leverage, upside and youth.
   * Team option: less security, costlier for veterans and players with leverage; a few won't
   * sign one at all. Seeded per player, so the same player always feels the same way.
   */
  function optionReaction(save, p, option, dm) {
    if (option !== 'player' && option !== 'team') return { option: null, level: 'none', premium: 0, refuse: false };
    var r = deps().R.rng('fa-opt:' + seed(save) + ':' + p.id), lev = leverage(save, p, dm);
    var upside = p.age <= 27 && (p.potential || p.overall) - p.overall >= 4;
    var a = r.next(), b = r.next();
    if (option === 'player') {
      var v = 0.02 + 0.04 * lev + (upside ? 0.02 : 0) + (p.age >= 32 ? 0.01 : 0) + a * 0.02;
      return { option: 'player', level: 'likes', premium: -v, refuse: false };
    }
    var prospect = p.age <= 23 && lev < 0.35;
    var cost = 0.03 + (p.age >= 30 ? 0.04 : p.age >= 27 ? 0.02 : 0.01) + 0.06 * lev + a * 0.03 - (prospect ? 0.02 : 0);
    if (p.personality === 'easygoing' || p.personality === 'professional') cost -= 0.01;
    var refuse = lev >= 0.55 && b < 0.45;
    return { option: 'team', level: refuse ? 'refuses' : cost < 0.055 ? 'tolerates' : cost < 0.09 ? 'hesitant' : 'opposed', premium: Math.max(0.01, cost), refuse: refuse };
  }

  /* --- salary guarantees ---------------------------------------------------------------------- */

  /** Normalized guarantee terms: { kind: 'full'|'partial'|'none', pct } (pct only for partial). */
  function guaranteeTerms(g) {
    var kind = g && (g.kind === 'partial' || g.kind === 'none') ? g.kind : 'full';
    var R = deps().Rules.PARTIAL_RANGE;
    return kind === 'partial' ? { kind: kind, pct: clamp(Number(g.pct) || 0.5, R.min, R.max) } : { kind: kind, pct: kind === 'none' ? 0 : 1 };
  }
  /**
   * How he values the guarantee. -> { kind, share, level, premium, refuse }
   * share: the part of the deal's money guaranteed (seasons signed after their guarantee
   * date are guaranteed anyway). premium: share added to the salary he needs, (1 − share)
   * × his sensitivity: players with leverage (market demand and the role he expects) want
   * security; fringe players, prospects and veterans with a thin market are more flexible.
   * A player with real leverage may refuse a mostly unguaranteed deal outright.
   * Seeded per player, so the same player always reacts the same way.
   */
  function guaranteeReaction(save, p, g, dm, years) {
    var gt = guaranteeTerms(g), d = deps();
    if (gt.kind === 'full') return { kind: 'full', share: 1, level: 'secure', premium: 0, refuse: false };
    var date = save.calendar.currentDate, Y = g && g.startSeason || save.calendar.seasonYear, n = Math.max(1, years || 1), secured = 0;
    for (var i = 0; i < n; i++) secured += d.Season.compareDates(date, d.Rules.guaranteeDate(Y + i)) >= 0 ? 1 : gt.pct;
    var share = secured / n;
    if (share >= 0.999) return { kind: gt.kind, share: 1, level: 'secure', premium: 0, refuse: false };
    var r = d.R.rng('fa-gtd:' + seed(save) + ':' + p.id), lev = leverage(save, p, dm), a = r.next(), b = r.next();
    var flex = 0;
    if (p.age <= 23 && lev < 0.35) flex += 0.03;                         // a prospect wants a foot in the door
    if (p.age >= 32 && lev < 0.35) flex += 0.03;                         // a veteran with a thin market
    if (dm.isMinimum || dm.salary <= dm.minimum * 1.15) flex += 0.03;     // fringe: the minimum is his market
    if (p.personality === 'easygoing' || p.personality === 'professional') flex += 0.01;
    var sens = Math.max(0.01, 0.04 + 0.30 * lev + a * 0.04 - flex);
    var premium = (1 - share) * sens;
    var refuse = lev >= 0.5 && share < 0.5 && b < 0.4 + (lev - 0.5);
    return { kind: gt.kind, share: share, premium: premium, refuse: refuse,
      level: refuse ? 'refuses' : premium < 0.025 ? 'tolerates' : premium < 0.07 ? 'hesitant' : 'opposed' };
  }

  /* --- agents ------------------------------------------------------------------------------- */
  // A fixed set of fictional agents per dynasty (save.freeAgency.agents); a player keeps his
  // agent for his career (player.agentId). No agency simulation: a name and a voice.
  var AGENT_FIRST = ['Michael', 'Dana', 'Victor', 'Elena', 'Marcus', 'Priya', 'Graham', 'Natalie', 'Omar', 'Rachel', 'Desmond', 'Claire',
    'Anthony', 'Simone', 'Russell', 'Monica', 'Jerome', 'Hannah', 'Felix', 'Tamara', 'Gordon', 'Leah', 'Isaac', 'Vanessa'];
  var AGENT_LAST = ['Harrington', 'Whitaker', 'Castellano', 'Brennan', 'Okafor', 'Lindqvist', 'Marchetti', 'Ashford', 'Delacroix', 'Kessler',
    'Pemberton', 'Vasquez', 'Holloway', 'Nakamura', 'Fairbanks', 'Sorensen', 'Abernathy', 'Rutherford', 'Mbeki', 'Calloway', 'Prescott', 'Galloway'];
  function agents(save) {
    var fa = store(save);
    if (Array.isArray(fa.agents) && fa.agents.length) return fa.agents;
    var r = deps().R.rng('fa-agents:' + seed(save)), used = {}, list = [];
    while (list.length < 28) {
      var name = r.pick(AGENT_FIRST) + ' ' + r.pick(AGENT_LAST);
      if (used[name]) continue;
      used[name] = true;
      list.push({ id: 'ag-' + (list.length + 1), name: name });
    }
    fa.agents = list;
    return list;
  }
  // The same agent every time for a player (a few agents carry big client lists)
  function agentIndex(save, p) {
    var r = deps().R.rng('fa-agent:' + seed(save) + ':' + p.id), n = agents(save).length;
    return Math.min(n - 1, Math.floor(Math.pow(r.next(), 1.6) * n));
  }
  /** -> { id, name } (stored on the player once assigned; never regenerated) */
  function agentFor(save, p) {
    var list = agents(save);
    var a = p.agentId && list.filter(function (x) { return x.id === p.agentId; })[0];
    return a || list[agentIndex(save, p)];
  }
  function assignAgent(save, p) { if (!p.agentId) p.agentId = agentFor(save, p).id; }

  /* --- the agent's voice ------------------------------------------------------------------- */
  var ROLE_ASK = {
    franchise: ['the chance to be the face of a franchise', 'a franchise-player role'],
    starter: ['an opportunity to start', 'a place in the starting lineup'],
    sixth: ['a featured role off the bench', 'a first-off-the-bench role with real minutes'],
    rotation: ['a consistent rotation role', 'steady minutes in the rotation'],
    prospect: ['real development minutes', 'an environment where {he} can develop'],
    reserve: ['a spot on a competitive roster', 'a chance to contribute where needed']
  };
  var LINES = {
    'salary': ['We appreciate the offer, but the financial terms are below what my client is looking for.',
      'The number isn’t there yet. My client expects to be paid in line with the market.',
      'Respectfully, that salary doesn’t reflect what {name} brings to a roster.'],
    'years-short': ['My client is looking for greater long-term security.',
      'We need more term on this deal. {He} want{s} to know where {he} stand{s} for the next few years.',
      'The length is the sticking point. My client isn’t looking for a short-term arrangement.'],
    'years-long': ['My client would prefer a shorter commitment and the flexibility to revisit the market.',
      'That’s more term than we’re looking for at this stage.'],
    'role-starter': ['My client believes {he} deserve{s} a starting role. {RoleOffered} isn’t something we’re prepared to accept.',
      'We’re looking for a starting role. That’s a priority for my client.'],
    'role-minutes': ['My client is looking for more consistent playing time than this role offers.',
      'We don’t see enough minutes in this role for my client.'],
    'role-prospect': ['My client needs real minutes to develop. This role doesn’t give {him} that.'],
    'fit': ['We have concerns about whether my client would get the playing time you’re describing on this roster.',
      'Looking at your depth chart, we don’t believe the minutes are there for my client.'],
    'team-option': ['We’re hesitant to give the organization control over the final year without additional financial security.',
      'The team option is a concern. My client wants that final season guaranteed.'],
    'team-option-refuse': ['My client won’t sign a contract with a team option. That’s non-negotiable for us.'],
    'terms': ['The contract terms aren’t what my client is looking for.',
      'We’re not far apart on any one point, but the overall package doesn’t work for us yet.'],
    'final': ['Unfortunately, these terms do not meet my client’s expectations. We’ll have to decline.',
      'We’ve gone back and forth enough for now. We’ll be exploring other options.'],
    'market': ['My client intends to test free agency this summer. We’re not discussing an extension right now.',
      'Respectfully, my client wants to see what’s out there. We’ll revisit this in free agency.'],
    'buyout-far': ['That’s not a serious number. My client is owed that money and intends to collect it.',
      'We’re a long way apart. My client isn’t walking away from that much guaranteed money.'],
    'buyout-close': ['We’re close. My client is open to moving on, but not at that figure.',
      'My client would like a fresh start, but that number is a little light.'],
    'sheet-signed': ['My client has signed the offer sheet. Now it’s up to {his} team whether they match.',
      'We have an agreement on the sheet. We’ll see whether {his} current team wants to keep {him} at this price.'],
    'buyout-accepted': ['We have an agreement. My client appreciates the organization letting {him} move on.',
      'That works for us. Thank you for handling this professionally.'],
    'guarantee': ['We’re comfortable with the salary, but we’d like a larger portion of the contract guaranteed.',
      'My client is looking for greater financial security. We’d need to reconsider the guarantee provisions.'],
    'guarantee-refuse': ['My client won’t sign without a meaningful guarantee. That’s non-negotiable for us.'],
    'ten-day-refuse': ['My client is looking for a standard contract. A 10-day deal isn’t something we’ll consider.',
      'Respectfully, my client has a market for a full contract. We’re not interested in a 10-day.'],
    'accepted': ['My client is satisfied with the terms. We’re prepared to finalize the agreement.',
      'We have a deal. My client is excited to get started.',
      'These terms work for us. Let’s get it signed.']
  };
  function pick(save, p, kind, salt) {
    var list = LINES[kind] || LINES.terms;
    return list[deps().R.rng('fa-line:' + seed(save) + ':' + p.id + ':' + kind + ':' + (salt || '')).int(0, list.length - 1)];
  }
  function voice(p, text, extra) {
    // the player's own pronouns (scripts/personnel.js: they/them when none is on record)
    return deps().Personnel.fill(text.replace(/\{name\}/g, p.firstName + ' ' + p.lastName).replace(/\{RoleOffered\}/g, extra && extra.roleOffered || 'This role'), p);
  }
  /** The agent's opening position: years and role. */
  function agentOpening(save, p) {
    var dm = demand(save, p, null), role = desiredRole(save, p);
    var asks = ROLE_ASK[role], r = deps().R.rng('fa-open:' + seed(save) + ':' + p.id);
    var yrs = ['one', 'two', 'three', 'four', 'five'][dm.years - 1] || String(dm.years);
    return voice(p, r.pick(['My client is seeking a ' + yrs + '-year commitment and ' + r.pick(asks) + '.',
      'We’re looking for ' + yrs + ' year' + (dm.years > 1 ? 's' : '') + ' and ' + r.pick(asks) + ' for my client.']));
  }
  /** What the agent says about the offered role (live, while the offer is drafted). */
  function agentRoleLine(save, p, rr) {
    var Pn = deps().Personnel;
    if (rr.level === 'meets') return rr.gap < 0 ? 'That’s a bigger role than we expected. My client will appreciate the opportunity.' : 'That role works for my client.';
    if (rr.text.indexOf('this stage of my career') !== -1) return 'At this stage of ' + Pn.pronoun(p, 'possessive') + ' career, my client is comfortable with a smaller role.';
    if (rr.level === 'open') return 'My client would prefer ' + (rr.desired === 'franchise' ? 'to be the focal point' : 'a ' + roleLabel(rr.desired).toLowerCase() + ' role') + ', but we’re open to discussing it.';
    var starterish = rr.desired === 'starter' || rr.desired === 'franchise';
    if (rr.level === 'reluctant') return starterish ? 'My client sees ' + Pn.pronoun(p, 'reflexive') + ' as a starter. We’d need to be convinced.' : rr.desired === 'prospect' ? 'My client needs real minutes to develop.' : 'My client is looking for more consistent playing time.';
    return voice(p, starterish ? LINES['role-starter'][0] : 'A ' + roleLabel(rr.offered).toLowerCase() + ' role isn’t something we’re prepared to accept.', { roleOffered: 'A ' + roleLabel(rr.offered).toLowerCase() + ' position' });
  }
  /** What the agent says about the option (live). */
  function agentOptionLine(save, p, orx) {
    var Pn = deps().Personnel;
    if (!orx || !orx.option) return null;
    if (orx.option === 'player') return 'The player option is appealing to my client. Having control over ' + Pn.pronoun(p, 'possessive') + ' future is important to ' + Pn.pronoun(p, 'object') + '.';
    if (orx.refuse) return voice(p, LINES['team-option-refuse'][0]);
    if (orx.level === 'tolerates') return 'We can work with a team option if the rest of the terms are right.';
    if (orx.level === 'hesitant') return LINES['team-option'][0];
    return 'A team option takes away my client’s security. It would take a significantly better offer.';
  }

  /** What the agent says about the guarantee (live). */
  function agentGuaranteeLine(save, p, grx) {
    if (!grx || grx.level === 'secure') return 'My client appreciates the financial security provided by this offer.';
    if (grx.refuse) return LINES['guarantee-refuse'][0];
    if (grx.level === 'tolerates') return grx.kind === 'none' ? 'My client understands it’s a non-guaranteed deal and is prepared to earn the spot.'
      : 'We can live with a partial guarantee if the rest of the terms are right.';
    return grx.kind === 'partial' ? LINES.guarantee[0] : LINES.guarantee[1];
  }

  /* --- team context --------------------------------------------------------------------- */

  /** The Free Agents header: roster, payroll and the contract limits (league rules + finances) */
  function overview(save, teamId) {
    var d = deps(), C = cap(save);
    var count = roster(save, teamId).length, payroll = d.Contracts.teamPayroll(save, teamId), held = sheetLoad(save, teamId);
    // spots and cap space exclude what pending offer sheets hold (heldSpots / heldSalary)
    return {
      rosterCount: count, rosterMax: rosterMax(save), spots: Math.max(0, rosterMax(save) - count - held.count),
      payroll: payroll, cap: C, capSpace: payroll == null ? null : C - payroll - held.salary, tax: tax(save),
      heldSpots: held.count, heldSalary: held.salary,
      minContract: d.Rules.minimumFor(0, C, save.league.rules), maxContract: d.Rules.maximumFor(99, C, save.league.rules)
    };
  }

  /** Longest contract this team may offer him (mode 'extend' | 'convert' | standard). */
  function contractYearLimit(save, teamId, playerId, mode) {
    if (mode === 'extend') return yearLimit(save, true);
    if (mode === 'convert') return yearLimit(save, false);
    var p = inPool(save, playerId), st = p && status(save, p);
    return yearLimit(save, !!(p && !(st.type === 'RFA' && st.rightsTeamId !== teamId) && birdRights(save, teamId, p)));
  }
  function birdRights(save, teamId, p) {
    var c = deps().Contracts.latestContract(save, p.id);
    return !!(c && c.status === 'expired' && c.teamId === teamId && !c.term);   // no Bird rights from a 10-day deal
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
   * opts: { releaseId (waived first), line (cached statLine), ignoreRoster, option ('player'|'team') }
   * reasons: 'not-available' | 'on-waivers' | 'sheet-pending' | 'roster-full' | 'below-minimum' | 'above-maximum' | 'years' | 'over-cap' | 'hard-cap' | 'cooldown' | 'sheet-option'
   * exception: 'cap-space' | 'minimum' | 'bird-rights' | 'no-cap'   (HDFinancialRules.capFit)
   * sheet: true for another team's restricted free agent: the deal is an offer sheet his
   * team can match (cap room or the minimum only, no options; rightsTeamId says who decides).
   * Roster spots and cap room tied up in the team's own pending offer sheets count as used.
   */
  function canSign(save, teamId, playerId, salary, years, opts) {
    opts = opts || {};
    var p = inPool(save, playerId);
    if (!p) return { ok: false, reason: 'not-available' };
    if (onWaivers(p)) return { ok: false, reason: 'on-waivers', clears: p.fa.waivers.clears };
    if (sheetOf(p)) return { ok: false, reason: 'sheet-pending', decides: p.fa.sheet.decides, sheetTeamId: p.fa.sheet.teamId };
    var st = status(save, p), sheet = st.type === 'RFA' && st.rightsTeamId !== teamId;
    var held = sheetLoad(save, teamId);
    var talk = store(save).talks[playerId + '|' + teamId];
    if (talk && talk.until && deps().Season.compareDates(save.calendar.currentDate, talk.until) < 0) return { ok: false, reason: 'cooldown', until: talk.until };
    if (Rep() && Rep().refuses(save, teamId, p)) return { ok: false, reason: 'agent-refuses' };              // a hostile agent (scripts/reputation.js)
    var release = opts.releaseId && roster(save, teamId).some(function (q) { return q.id === opts.releaseId; }) ? opts.releaseId : null;
    if (!opts.ignoreRoster && roster(save, teamId).length + held.count - (release ? 1 : 0) >= rosterMax(save)) return { ok: false, reason: 'roster-full' };
    var dm = demand(save, p, opts.line);
    if (!(salary >= dm.minimum)) return { ok: false, reason: 'below-minimum', minimum: dm.minimum };
    if (salary > dm.maximum) return { ok: false, reason: 'above-maximum', maximum: dm.maximum };
    var ownRights = !sheet && birdRights(save, teamId, p);
    if (!(years >= 1 && years <= yearLimit(save, ownRights))) return { ok: false, reason: 'years', maxYears: yearLimit(save, ownRights) };
    if (sheet && opts.option) return { ok: false, reason: 'sheet-option' };
    var op = optionProblem(save, p, salary, years, opts.option);
    if (op) return { ok: false, reason: op };
    var payroll = (deps().Contracts.teamPayroll(save, teamId) || 0) + held.salary + (release ? releaseDelta(save, release) : 0);
    var extra = sheet ? { sheet: true, rightsTeamId: st.rightsTeamId } : {};
    // an offer sheet needs cap room (no exceptions), whatever the cap type
    var f = fit(save, payroll, salary, sheet ? {} : { own: ownRights, minimum: salary <= dm.minimum && years <= minimumYears(save) });
    if (f.ok && sheet && f.exception !== 'cap-space' && f.exception !== 'no-cap') f = { ok: false, reason: 'over-cap', room: f.room };
    if (f.ok) return Object.assign({ ok: true, exception: f.exception, room: f.room }, extra);
    return Object.assign({ ok: false, reason: f.reason, room: f.room }, extra);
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
   * Would the player accept? Salary, years and role together, deterministic for
   * the same offer on the same day; the floor is never shown to the user.
   * -> { accepted, floor, reason: 'salary'|'years-short'|'years-long'|'role'|'fit'|'terms', message, role }
   *
   * floor = his private price (0.88–1.00 of the ask, moved by the team's record,
   * personality, staff recruiting, Bird rights and earlier refusals)
   *   × (1 + years mismatch, weighted per player: shorter than he wants hurts more)
   *   × (1 + role premium: a smaller role costs more, a bigger one a little less)
   *   × (1 + 4% when the promise looks hard to keep on this roster)
   *   × (1 + guarantee premium: less of the money guaranteed costs more, see guaranteeReaction)
   * A role far below what he wants ('no' with a large gap) is refused at any price.
   */
  function evaluate(save, teamId, p, salary, years, dm, role, releaseId, option, guarantee) {
    var d = deps(), Y = save.calendar.seasonYear;
    dm = dm || demand(save, p);
    var r = d.R.rng('fa-will:' + seed(save) + ':' + p.id + ':' + Y);
    var f = 0.88 + r.next() * 0.12;                                       // how hard he holds out (0.88–1.00 of his ask)
    var yw = 0.02 + r.next() * 0.05;                                      // how much the length matters to him
    var lean = (0.5 - appeal(save, teamId)) * 0.12;                       // a losing team must pay more, a winner less
    var per = p.personality;
    if (per === 'competitor') lean *= 2;
    var adj = lean + (per === 'spotlight' ? 0.03 : per === 'easygoing' ? -0.03 : per === 'volatile' ? 0.02 : 0);
    if (d.Staff && d.Staff.recruitingBoost) { try { adj -= d.Staff.recruitingBoost(save, teamId) * 0.003; } catch (e) { /* no staff */ } }
    if (birdRights(save, teamId, p)) adj -= 0.03;                          // familiarity with his old team
    var talk = store(save).talks[p.id + '|' + teamId];
    if (talk && talk.seasonYear === Y) adj += 0.02 * talk.rejections;
    if (teamId === save.userTeamId && Rep() && save.reputation) adj += Rep().askAdjust(save, p);   // his agent's trust in the user GM
    var base = Math.max(dm.minimum, dm.salary * (f + adj));
    // years he can count on (a team option year isn't his) and years he's bound to (a player option year isn't)
    var opt = option === 'player' || option === 'team' ? option : null;
    var secure = opt === 'team' ? years - 1 : years, bound = opt === 'player' ? years - 1 : years;
    var diff = secure < dm.years ? secure - dm.years : bound > dm.years ? bound - dm.years : 0;
    var yp = dm.isMinimum ? 0.01 * Math.abs(diff) : diff < 0 ? yw * 1.3 * -diff * (opt === 'team' ? 0.5 : 1) : yw * 0.6 * diff;
    var orx = optionReaction(save, p, opt, dm);
    var rr = roleReaction(save, p, role || desiredRole(save, p));
    var fit = roleFit(save, teamId, p, rr.offered, releaseId);
    var fp = fit.blocked && rr.gap >= 0 && rr.offered !== 'reserve' ? 0.04 : 0;
    var grx = guaranteeReaction(save, p, guarantee, dm, years);
    var floor = Math.max(dm.minimum, base * (1 + yp) * (1 + rr.premium) * (1 + fp) * (1 + orx.premium)) * (1 + grx.premium);
    var refuse = rr.level === 'no' && rr.severity >= 2.6;
    var accepted = !refuse && !orx.refuse && !grx.refuse && salary >= floor - 1;
    var out = { accepted: accepted, floor: floor, role: rr, option: orx, guarantee: grx, reason: null, message: null };
    if (accepted) { out.message = voice(p, pick(save, p, 'accepted', salary + ':' + years)); return out; }
    // the factor that weighed most on the decision
    var parts = [
      { k: 'salary', v: Math.max(0, base - salary) },
      { k: diff < 0 ? 'years-short' : 'years-long', v: base * yp },
      { k: 'role', v: refuse ? Infinity : base * Math.max(0, rr.premium) },
      { k: 'fit', v: base * fp },
      { k: 'team-option', v: orx.refuse ? Infinity : opt === 'team' ? base * orx.premium : 0 },
      { k: 'guarantee', v: grx.refuse ? Infinity : base * grx.premium }
    ].sort(function (x, y) { return y.v - x.v; });
    var top = parts[0].v > 0 ? parts[0].k : 'terms';
    if (top !== 'role' && top !== 'team-option' && top !== 'guarantee' && parts[1].v > 0 && parts[1].v >= parts[0].v * 0.85) top = 'terms';   // no single reason stands out
    if (refuse && orx.refuse) top = 'role';
    if (opt === 'team' && !refuse && !orx.refuse && salary >= floor / (1 + orx.premium) - 1) top = 'team-option';   // the option alone sinks it
    if (grx.kind !== 'full' && !refuse && !orx.refuse && (grx.refuse || salary >= floor / (1 + grx.premium) - 1)) top = 'guarantee';   // the guarantee alone sinks it
    out.reason = top;
    var salt = salary + ':' + years + ':' + (role || '') + ':' + (opt || '') + ':' + grx.kind;
    var kind = top === 'role' ? (rr.desired === 'starter' || rr.desired === 'franchise' ? 'role-starter' : rr.desired === 'prospect' ? 'role-prospect' : 'role-minutes')
      : top === 'team-option' ? (orx.refuse ? 'team-option-refuse' : 'team-option') : top === 'guarantee' ? null : top;
    if (top === 'guarantee') { out.message = agentGuaranteeLine(save, p, grx); return out; }
    out.message = voice(p, pick(save, p, kind, salt), { roleOffered: 'A ' + roleLabel(rr.offered).toLowerCase() + ' position' });
    return out;
  }

  /* --- moving players --------------------------------------------------------------------- */

  function freeJersey(save, teamId, n) {
    var taken = {}; roster(save, teamId).forEach(function (q) { taken[q.jerseyNumber] = true; });
    var Jy = typeof HDJerseys !== 'undefined' ? HDJerseys : typeof module === 'object' && module.exports ? require('./jerseys.js') : null;  // eslint-disable-line no-undef
    if (Jy) return Jy.pick(save, teamId, n, taken, JERSEYS);     // never a number the franchise retired
    if (!taken[n]) return n;
    for (var i = 0; i < JERSEYS.length; i++) if (!taken[JERSEYS[i]]) return JERSEYS[i];
    for (var j = 0; j < 100; j++) if (!taken[j]) return j;
    return n;
  }
  // who decides a team's roster (HDControl: the user, the AI, or nobody while a controlled franchise is frozen)
  function Ctl() { return typeof HDControl !== 'undefined' ? HDControl : require('./control.js'); }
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
    delete p.promise;
    storeRole(save, p);
    assignAgent(save, p);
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
    var sched = salaries(save, p, salary, years, opts.option), type = sched.type;
    var options = sched.option ? {} : null;
    if (options) options[years - 1] = sched.option;
    save.freeAgents = save.freeAgents.filter(function (q) { return q.id !== playerId; });
    p.teamId = teamId;
    p.jerseyNumber = freeJersey(save, teamId, p.jerseyNumber);
    delete p.fa;
    save.players.push(p);                                   // on the roster before the log (news reads it)
    var c = d.Contracts.sign(save, playerId, sched.salaries, { teamId: teamId, date: date, startSeason: Y, type: type, txType: 'signed-free-agent', options: options, guarantee: opts.guarantee ? guaranteeTerms(opts.guarantee) : null,
      eventKey: opts.eventKey || 'fa-signing:' + Y + ':' + playerId + ':' + teamId, forceTxType: opts.forceTxType, meta: opts.meta, teamNames: opts.teamNames });
    if (!c) {                                               // couldn't sign: back to the pool unchanged
      save.players = save.players.filter(function (q) { return q.id !== playerId; });
      p.teamId = null; save.freeAgents.push(p);
      return null;
    }
    ensureSeasonStats(save, p);
    // The agreed role is a promise for the life of the deal: morale holds the team to it (scripts/morale.js)
    if (opts.role && ROLE_LADDER.indexOf(opts.role) !== -1) {
      p.promise = { role: opts.role, teamId: teamId, contractId: c.id, date: date, until: c.years[c.years.length - 1].seasonYear };
    } else delete p.promise;
    if (p.condition) delete p.condition.expect;             // a new team and role: expectations are worked out again
    delete store(save).talks[playerId + '|' + teamId];
    if (!opts.batch) { fixLineup(save, teamId, false); if (save.morale) d.Morale.ensureState(save); }
    return c;
  }

  /**
   * Waives a rostered player (guaranteed money stays on the cap as dead money; with
   * opts.buyout, only the agreed amount). A player under contract goes on waivers for
   * CONFIG.waiverDays: other teams can claim him and take over the contract; if nobody
   * does he clears and becomes an unrestricted free agent.
   */
  function release(save, teamId, playerId, opts) {
    opts = opts || {};
    var d = deps(), date = opts.date || save.calendar.currentDate;
    var p = roster(save, teamId).filter(function (q) { return q.id === playerId; })[0];
    if (!p) return { released: false, reason: 'not-on-roster' };
    if (roster(save, teamId).length <= 5) return { released: false, reason: 'roster-size' };
    var c = d.Contracts.activeContract(save, playerId);
    var bought = c && typeof opts.buyout === 'number';
    if (c && Rep()) { if (bought) Rep().onBuyout(save, teamId, p); else Rep().onRelease(save, teamId, p, c); }   // agent trust (the user's team only)
    if (c) d.Contracts.waive(save, c.id, date, bought ? { buyout: opts.buyout } : null);
    toPool(save, p, bought ? 'bought-out' : 'waived', date);
    if (c) p.fa.waivers = { clears: d.Season.addDays(date, CONFIG.waiverDays), contractId: c.id, claims: [] };
    if (save.morale) d.Morale.ensure(save);
    return { released: true, waivers: !!c };
  }

  /* --- waivers ------------------------------------------------------------------------------ */

  function onWaivers(p) { return !!(p && p.fa && p.fa.waivers); }
  /** Players on waivers now, soonest to clear first. */
  function waiverList(save) {
    return pool(save).filter(onWaivers).sort(function (a, b) { return deps().Season.compareDates(a.fa.waivers.clears, b.fa.waivers.clears); });
  }
  // What a claim costs this season: the contract's current-season salary
  function waiverSalary(save, p) {
    var d = deps();
    var k = save.contracts && save.contracts.contracts && save.contracts.contracts[p.fa.waivers.contractId];
    var y = k && d.Contracts.yearFor(k, save.calendar.seasonYear);
    return { contract: k || null, salary: y ? y.salary : 0 };
  }
  /** Can this team claim him? -> { ok, reason, salary, contract } (roster spot; cap room or a minimum salary) */
  function claimCheck(save, teamId, p, opts) {
    if (!onWaivers(p)) return { ok: false, reason: 'not-on-waivers' };
    if (p.fa.fromTeamId === teamId) return { ok: false, reason: 'own-player' };
    var w = waiverSalary(save, p);
    if (!w.contract) return { ok: false, reason: 'not-on-waivers' };
    var held = sheetLoad(save, teamId);
    if (!(opts && opts.ignoreRoster) && roster(save, teamId).length + held.count >= rosterMax(save)) return { ok: false, reason: 'roster-full', salary: w.salary, contract: w.contract };
    var payroll = (deps().Contracts.teamPayroll(save, teamId) || 0) + held.salary;
    var min = deps().Rules.minimumFor(p.experience || 0, cap(save), save.league.rules);
    var f = fit(save, payroll, w.salary, { minimum: w.salary <= min });
    if (!f.ok) return { ok: false, reason: f.reason, salary: w.salary, contract: w.contract, room: f.room };
    return { ok: true, salary: w.salary, contract: w.contract, room: f.room };
  }
  /** The user's claim (resolved when he clears; priority goes to the worst record). */
  function placeClaim(save, teamId, playerId, on) {
    var p = inPool(save, playerId);
    if (!onWaivers(p)) return { ok: false, reason: 'not-on-waivers' };
    var claims = p.fa.waivers.claims;
    if (on === false) { p.fa.waivers.claims = claims.filter(function (t) { return t !== teamId; }); return { ok: true }; }
    var chk = claimCheck(save, teamId, p);
    if (!chk.ok) return chk;
    if (claims.indexOf(teamId) === -1) claims.push(teamId);
    return { ok: true };
  }
  // Waiver priority: worst record first (team strength before 10 games), ties seeded
  function waiverOrder(save) {
    var R = deps().Roster, sd = seed(save), Y = save.calendar.seasonYear;
    return save.teams.map(function (t) {
      var s = save.standings && save.standings[t.id], g = s ? s.wins + s.losses : 0;
      var str = g >= 10 ? s.wins / g : R.teamOverall(roster(save, t.id)) / 100;
      return { id: t.id, v: str + deps().R.rng('fa-wo:' + sd + ':' + Y + ':' + t.id).next() * 1e-6 };
    }).sort(function (a, b) { return a.v - b.v; }).map(function (x) { return x.id; });
  }
  // A CPU team claims a player who'd be in its top 12 on a contract worth his money
  function cpuWantsClaim(save, teamId, p, salary, date) {
    var dm = demand(save, p, null);
    if (salary > Math.max(dm.salary * 1.15, dm.minimum)) return false;
    var list = roster(save, teamId).map(function (q) { return q.overall; }).sort(function (a, b) { return b - a; });
    if (list.length >= 12 && p.overall <= list[11]) return false;
    return deps().R.rng('fa-claim:' + seed(save) + ':' + p.id + ':' + teamId + ':' + date).chance(0.7);
  }
  // The CPU's cut to make room for a claim: its worst player, at least 4 OVR below him,
  // with little guaranteed money left
  function cheapCut(save, teamId, p) {
    var d = deps(), min = d.Rules.minimumFor(0, cap(save), save.league.rules);
    var worst = roster(save, teamId).slice().sort(function (a, b) { return a.overall - b.overall; })[0];
    if (!worst || worst.overall > p.overall - 4) return null;
    var c = d.Contracts.activeContract(save, worst.id);
    return !c || d.Contracts.remainingGuaranteed(c, save.calendar.seasonYear) <= min * 2 ? worst : null;
  }

  /**
   * Waivers that cleared by `date` (all of them with force): the first team in priority
   * order with a valid claim gets him and his contract; otherwise he's a free agent.
   * Runs every day (HDGameSim.advanceDay) and at the rollover. Seeded, separate streams.
   */
  function processWaivers(save, date, force) {
    var d = deps(), out = { claimed: [], cleared: [] };
    if (!Array.isArray(save.freeAgents)) return out;
    var due = waiverList(save).filter(function (p) { return force || d.Season.compareDates(p.fa.waivers.clears, date || save.calendar.currentDate) <= 0; });
    if (!due.length) return out;
    var order = waiverOrder(save);
    due.forEach(function (p) {
      var w = p.fa.waivers, when = force ? save.calendar.currentDate : w.clears, winner = null;
      var cut = null;
      for (var i = 0; i < order.length && !winner; i++) {
        var tid = order[i], user = Ctl().held(save, tid);        // the user's claims only (a frozen team claims no one else)
        var chk = claimCheck(save, tid, p, { ignoreRoster: !user });
        if (!chk.ok) continue;
        if (user) { if (w.claims.indexOf(tid) !== -1) winner = tid; continue; }
        // a full CPU roster makes room only by cutting a clearly worse player who's cheap to let go
        var full = roster(save, tid).length >= rosterMax(save), drop = full ? cheapCut(save, tid, p) : null;
        if (full && !drop) continue;
        if (cpuWantsClaim(save, tid, p, chk.salary, w.clears)) { winner = tid; cut = drop; }
      }
      if (winner && cut) release(save, winner, cut.id, { date: when });
      if (winner && d.Contracts.claim(save, w.contractId, winner, when)) {
        save.freeAgents = save.freeAgents.filter(function (q) { return q.id !== p.id; });
        p.teamId = winner;
        p.jerseyNumber = freeJersey(save, winner, p.jerseyNumber);
        delete p.fa; delete p.promise;
        if (p.condition) delete p.condition.expect;
        save.players.push(p);
        ensureSeasonStats(save, p);
        fixLineup(save, winner, false);
        out.claimed.push({ playerId: p.id, teamId: winner });
      } else {
        delete p.fa.waivers;
        out.cleared.push(p.id);
      }
    });
    if (out.claimed.length && save.morale) d.Morale.ensureState(save);   // new arrivals get a starting morale
    return out;
  }

  /* --- offer sheets (restricted free agents) ------------------------------------------------ */

  function sheetOf(p) { return p && p.fa && p.fa.sheet || null; }
  /** Roster spots and cap room a team has tied up in offer sheets waiting on a decision. */
  function sheetLoad(save, teamId) {
    var out = { count: 0, salary: 0 };
    pool(save).forEach(function (p) { var s = sheetOf(p); if (s && s.teamId === teamId) { out.count++; out.salary += s.salary; } });
    return out;
  }
  /** Pending offer sheets, soonest decision first; with teamId, those that team made or must decide on. */
  function sheets(save, teamId) {
    return pool(save).filter(function (p) {
      var s = sheetOf(p);
      return s && (!teamId || s.teamId === teamId || status(save, p).rightsTeamId === teamId);
    }).map(function (p) {
      var s = p.fa.sheet;
      return { player: p, sheet: s, teamId: s.teamId, rightsTeamId: status(save, p).rightsTeamId, years: salaries(save, p, s.salary, s.years, null) };
    }).sort(function (a, b) { return deps().Season.compareDates(a.sheet.decides, b.sheet.decides); });
  }
  /** Offer sheets on the user's restricted free agents still waiting for his decision. */
  function sheetDecisions(save) {
    return sheets(save, save.userTeamId).filter(function (r) { return r.rightsTeamId === save.userTeamId; });
  }
  // He signs the sheet: the offering team's spot and money are held until his team decides
  function tender(save, teamId, p, salary, years, role, date) {
    date = date || save.calendar.currentDate;
    p.fa.sheet = { teamId: teamId, salary: salary, years: years, role: role || null, date: date, decides: deps().Season.addDays(date, CONFIG.sheetDays) };
    return p.fa.sheet;
  }

  /**
   * Would a CPU team match? It keeps a player it values: a rotation player (top 8 on its
   * roster), youth and upside, at a price near what he's worth; an overpay, the luxury
   * tax or an aging player push it to let him go. Seeded per player and season.
   */
  function cpuMatches(save, rightsId, p, s) {
    var d = deps(), dm = demand(save, p, null), r = d.R.rng('fa-match:' + seed(save) + ':' + save.calendar.seasonYear + ':' + p.id);
    var list = roster(save, rightsId).map(function (q) { return q.overall; }).concat([p.overall]).sort(function (a, b) { return b - a; });
    var rank = list.indexOf(p.overall) + 1, price = s.salary / Math.max(1, dm.salary);
    var v = rank <= 3 ? 0.9 : rank <= 5 ? 0.6 : rank <= 8 ? 0.3 : -0.2;
    if (p.age <= 24 && (p.potential || p.overall) - p.overall >= 6) v += 0.3;
    v -= Math.max(0, price - 1) * 2;                                         // the sheet pays more than he's worth
    if ((d.Contracts.teamPayroll(save, rightsId) || 0) + s.salary > tax(save)) v -= 0.4;
    if (roster(save, rightsId).length >= rosterMax(save) && !cheapCut(save, rightsId, p)) v = -1;   // no room to keep him
    return v + (r.next() - 0.5) * 0.4 > 0.25;
  }

  // The decision: matched -> he stays on the sheet's terms (Bird rights); not matched -> he joins the offering team
  function settleSheet(save, p, match, date) {
    var d = deps(), s = p.fa.sheet, rightsId = status(save, p).rightsTeamId, Y = save.calendar.seasonYear;
    delete p.fa.sheet;
    if (!rightsId) match = false;
    if (match && !matchFits(save, rightsId, s)) match = false;
    var names = {}; [s.teamId, rightsId].forEach(function (id) { var t = teamById(save, id); if (t) names[id] = t.fullName; });
    if (match) {
      if (roster(save, rightsId).length >= rosterMax(save)) {
        var cut = Ctl().held(save, rightsId) ? null : cheapCut(save, rightsId, p);
        if (cut) release(save, rightsId, cut.id, { date: date }); else match = false;
      }
    }
    var to = match ? rightsId : s.teamId;
    var c = sign(save, to, p.id, s.salary, s.years, { date: date, role: match ? null : s.role, batch: true,
      forceTxType: match ? 'offer-sheet-matched' : 'offer-sheet-signed', teamNames: names,
      meta: match ? { sheetTeamId: s.teamId } : { rightsTeamId: rightsId }, eventKey: 'offer-sheet:' + Y + ':' + p.id + ':' + s.teamId });
    if (c) fixLineup(save, to, Ctl().ai(save, to));
    return { playerId: p.id, teamId: to, matched: !!(match && c), sheetTeamId: s.teamId, rightsTeamId: rightsId, signed: !!c };
  }

  /**
   * The user's answer to an offer sheet on one of his restricted free agents.
   * -> { ok, reason?, result? } (matching needs a roster spot)
   */
  function respondSheet(save, playerId, match) {
    var p = inPool(save, playerId), s = sheetOf(p);
    if (!s || status(save, p).rightsTeamId !== save.userTeamId) return { ok: false, reason: 'no-sheet' };
    if (match && roster(save, save.userTeamId).length + sheetLoad(save, save.userTeamId).count >= rosterMax(save)) return { ok: false, reason: 'roster-full' };
    if (match && !matchFits(save, save.userTeamId, s)) return { ok: false, reason: deps().FinRules.capType(save.league.rules) === 'hard' ? 'hard-cap' : 'over-cap' };
    var res = settleSheet(save, p, !!match, save.calendar.currentDate);
    if (save.morale) deps().Morale.ensureState(save);
    return { ok: res.signed, result: res, reason: res.signed ? null : 'not-available' };
  }

  /**
   * Offer sheets whose window ended by `date` (all of them with force): a CPU rights team
   * decides (cpuMatches); the user's undecided ones aren't matched, and he joins the
   * offering team. Daily from HDGameSim.advanceDay and at the rollover.
   */
  function processSheets(save, date, force) {
    var d = deps(), out = { matched: [], signed: [] };
    if (!Array.isArray(save.freeAgents)) return out;
    date = date || save.calendar.currentDate;
    sheets(save).filter(function (r) { return force || d.Season.compareDates(r.sheet.decides, date) <= 0; }).forEach(function (r) {
      var rid = r.rightsTeamId, match = rid && Ctl().ai(save, rid) ? cpuMatches(save, rid, r.player, r.sheet) : false;   // a frozen team never matches
      var res = settleSheet(save, r.player, match, force ? save.calendar.currentDate : r.sheet.decides);
      (res.matched ? out.matched : out.signed).push(res);
    });
    if ((out.matched.length || out.signed.length) && save.morale) d.Morale.ensureState(save);
    return out;
  }

  // A CPU team's sheet: decided at once when another CPU team holds the rights, left to the
  // user (CONFIG.sheetDays) when it's his player
  function cpuTender(save, teamId, p, salary, years, date) {
    var rid = status(save, p).rightsTeamId;
    tender(save, teamId, p, salary, years, null, date);
    if (Ctl().human(save, rid)) return { pending: true, playerId: p.id, teamId: teamId };
    return settleSheet(save, p, Ctl().ai(save, rid) ? cpuMatches(save, rid, p, p.fa.sheet) : false, date);
  }

  /* --- buyouts ------------------------------------------------------------------------------ */

  /**
   * What a buyout is about: the guaranteed money still owed. -> { ok, reason, owed, contract }
   * (nothing guaranteed left: a plain release costs nothing more)
   */
  function buyoutTerms(save, teamId, playerId) {
    var d = deps(), p = roster(save, teamId).filter(function (q) { return q.id === playerId; })[0];
    if (!p) return { ok: false, reason: 'not-on-roster' };
    if (roster(save, teamId).length <= 5) return { ok: false, reason: 'roster-size' };
    var c = d.Contracts.activeContract(save, playerId);
    var owed = c ? d.Contracts.remainingGuaranteed(c, save.calendar.seasonYear) : 0;
    if (!c || owed <= 0) return { ok: false, reason: 'nothing-owed', owed: 0, contract: c || null };
    var talk = store(save).talks['buyout:' + playerId + '|' + teamId];
    if (talk && talk.until && d.Season.compareDates(save.calendar.currentDate, talk.until) < 0) return { ok: false, reason: 'cooldown', until: talk.until, owed: owed, contract: c };
    return { ok: true, owed: owed, contract: c, player: p };
  }
  // The least he'd take: the guaranteed money, less what he expects to earn elsewhere
  // (more for a player the market wants), more willing when he wants out (an older
  // player on a losing team, an unhappy one), firmer after each refusal. Seeded.
  function buyoutFloor(save, teamId, p, owed) {
    var dm = demand(save, p, null), r = deps().R.rng('fa-buyout:' + seed(save) + ':' + p.id + ':' + save.calendar.seasonYear);
    var elsewhere = dm.isMinimum ? dm.minimum * 0.4 : Math.min(dm.salary, owed) * (p.overall >= 65 ? 0.6 : 0.4);
    var give = elsewhere * (0.3 + r.next() * 0.3);
    if (p.age >= 30 && appeal(save, teamId) < 0.45) give += owed * 0.05;
    var mood = p.condition && typeof p.condition.morale === 'number' ? p.condition.morale : 50;
    if (mood < 35) give += owed * 0.05;
    var talk = store(save).talks['buyout:' + p.id + '|' + teamId];
    if (talk && talk.seasonYear === save.calendar.seasonYear) give -= owed * 0.02 * talk.rejections;
    return Math.round(owed - clamp(give, 0, owed * 0.4));
  }
  /**
   * The user's buyout offer: `amount` of the guaranteed money still owed is paid (as
   * dead money) and he's released, through waivers. The agent answers. Refusals count
   * like contract talks (CONFIG.maxRejections, then CONFIG.cooldownDays).
   * -> { accepted, reason, message, until }
   */
  function buyout(save, teamId, playerId, amount) {
    var d = deps(), bt = buyoutTerms(save, teamId, playerId);
    if (!bt.ok) return { accepted: false, reason: bt.reason, until: bt.until || null };
    amount = Math.round(amount);
    if (!(amount > 0 && amount <= bt.owed)) return { accepted: false, reason: 'amount' };
    var p = bt.player, floor = buyoutFloor(save, teamId, p, bt.owed);
    if (amount < floor) {
      var key = 'buyout:' + playerId + '|' + teamId, talks = store(save).talks, Y = save.calendar.seasonYear;
      var t = talks[key] && talks[key].seasonYear === Y ? talks[key] : { seasonYear: Y, rejections: 0, until: null };
      t.rejections++;
      if (t.rejections >= CONFIG.maxRejections) { t.until = d.Season.addDays(save.calendar.currentDate, CONFIG.cooldownDays); t.rejections = 0; }
      talks[key] = t;
      var gap = (floor - amount) / bt.owed;
      // the agent names his number (the next refusal firms it up)
      var ask = Math.min(bt.owed, Math.ceil(buyoutFloor(save, teamId, p, bt.owed) / 100000) * 100000);
      var msg = voice(p, pick(save, p, t.until ? 'final' : gap > 0.12 ? 'buyout-far' : 'buyout-close', amount));
      if (!t.until) msg += ' We’d need $' + (ask / 1e6).toFixed(1) + 'M to get this done.';
      return { accepted: false, reason: 'rejected', until: t.until, counter: t.until ? null : ask, message: msg };
    }
    var res = release(save, teamId, playerId, { buyout: amount });
    if (!res.released) return { accepted: false, reason: res.reason };
    delete store(save).talks['buyout:' + playerId + '|' + teamId];
    return { accepted: true, message: voice(p, pick(save, p, 'buyout-accepted', amount)), owed: bt.owed, amount: amount };
  }

  /* --- in-season CPU moves ------------------------------------------------------------------ */

  // The free agent a CPU team would sign now, at terms it can pay (cap room at his ask, or the
  // minimum when he asks for about that), as in the offseason refill. -> { p, terms, value, dm, room } | null
  function cpuTarget(save, teamId, minOverall, noSheets) {
    var d = deps(), payroll = (d.Contracts.teamPayroll(save, teamId) || 0) + sheetLoad(save, teamId).salary, room = cpuLine(save, teamId) - payroll, best = null;
    var a = appeal(save, teamId), win = a >= 0.55, rebuild = a < 0.45;
    pool(save).forEach(function (p) {
      if (onWaivers(p) || sheetOf(p) || p.overall < minOverall) return;
      if (cutThisSeason(save, teamId, p)) return;   // no cutting and re-signing (even after a stint elsewhere)
      var st = status(save, p), sheet = st.type === 'RFA' && st.rightsTeamId !== teamId;
      if (sheet && noSheets) return;
      var talk = store(save).talks[p.id + '|' + teamId];
      if (talk && talk.until && d.Season.compareDates(save.calendar.currentDate, talk.until) < 0) return;
      var dm = demand(save, p, null);
      // another team's RFA only with cap room, on an offer sheet his team can match
      var terms = cpuPayable(save, payroll, dm, sheet, teamId);
      if (!terms) return;
      // a winning team wants help now; the rest also weigh upside, and a losing one passes on veterans
      var value = p.overall + (!win && p.age <= 23 ? 0.3 * ((p.potential || p.overall) - p.overall) : 0) - (rebuild ? Math.max(0, p.age - 28) : 0);
      if (!best || value > best.value) best = { p: p, terms: terms, value: value, dm: dm, room: room, sheet: sheet };
    });
    return best;
  }

  // A rebuilding CPU team buys out a veteran who isn't part of its core, late in a losing
  // season (the deadline has passed and no trade came); once per player and season, seeded.
  function cpuBuyoutDue(save, teamId, p, date, deadline) {
    var d = deps(), Y = save.calendar.seasonYear, s = save.standings && save.standings[teamId];
    if (!s || s.wins + s.losses < 20 || appeal(save, teamId) >= 0.45) return null;
    if (p.age < 29 || p.overall < 55 || rankOn(save, teamId, p) <= 6) return null;
    var c = d.Contracts.activeContract(save, p.id);
    if (!c) return null;
    var owed = d.Contracts.remainingGuaranteed(c, Y);
    if (!(owed > 0) || c.years.some(function (y) { return y.seasonYear > Y + 1 && y.optionStatus !== 'declined'; })) return null;
    var r = d.R.rng('fa-cpubuy:' + seed(save) + ':' + Y + ':' + p.id);
    if (!r.chance(CONFIG.buyoutChance)) return null;
    if (d.Season.compareDates(d.Season.addDays(deadline, 1 + r.int(0, CONFIG.buyoutWindow - 1)), date) !== 0) return null;
    return { owed: owed };
  }

  // Did this team waive or buy him out this season? (his latest p.fa can name a later team: a 10-day elsewhere)
  var cutCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function cutThisSeason(save, teamId, p) {
    if (p.fa && p.fa.fromTeamId === teamId && (p.fa.source === 'waived' || p.fa.source === 'bought-out')) return true;
    var items = save.transactions && save.transactions.items || [], Y = save.calendar.seasonYear;
    var c = cutCache && cutCache.get(items);
    if (!c || c.n !== items.length || c.Y !== Y) {
      c = { n: items.length, Y: Y, set: {} };
      items.forEach(function (x) {
        if ((x.type === 'waived' || x.type === 'buyout') && x.seasonYear === Y) (x.playerIds || []).forEach(function (id) { (x.fromTeamIds || []).forEach(function (t) { c.set[id + '|' + t] = true; }); });
      });
      if (cutCache) cutCache.set(items, c);
    }
    return !!c.set[p.id + '|' + teamId];
  }

  function buyoutsThisSeason(save, teamId) {
    var Y = save.calendar.seasonYear, items = save.transactions && save.transactions.items || [];
    return items.filter(function (x) { return x.type === 'buyout' && x.seasonYear === Y && (x.fromTeamIds || []).indexOf(teamId) !== -1; }).length;
  }

  /**
   * CPU teams' moves during the regular season, once a day (HDGameSim.advanceDay, after
   * waivers; own seeded streams per team and day, so game results are untouched):
   * - a team with an open roster spot fills it with the best free agent it can pay;
   * - a full team sometimes swaps its worst, cheap player (cheapCut) for a free agent
   *   at least 4 OVR better who'd make its top 12; the cut goes on waivers;
   * - after the trade deadline, a losing team may buy out a veteran outside its core
   *   (at his floor, at most CONFIG.cpuBuyoutsPerTeam a season; he goes through waivers
   *   and onto the market for contenders, never back to the team that cut him);
   * - another team's restricted free agent is pursued with an offer sheet (cap room only;
   *   cpuTender: a CPU rights team decides at once, the user within CONFIG.sheetDays).
   * Signings and releases go through sign / release (contracts, transactions, morale).
   * -> { signed: [{ playerId, teamId, released }], buyouts: [{ playerId, teamId, amount }], sheets: [settled or { pending }] }
   */
  function cpuMoves(save, date) {
    var d = deps(), out = { signed: [], buyouts: [], sheets: [] };
    if (!Array.isArray(save.freeAgents) || save.calendar.phase !== 'regular-season') return out;
    date = date || save.calendar.currentDate;
    var sd = seed(save), Y = save.calendar.seasonYear, max = rosterMax(save);
    var s = d.Schedule.season(save, Y), deadline = s && s.calendar ? d.Schedule.keyDates(s).marketDeadline : null;
    save.teams.forEach(function (t) {
      var tid = t.id;
      if (Ctl().held(save, tid)) return;
      var r = d.R.rng('fa-cpu:' + sd + ':' + tid + ':' + date);
      if (deadline && d.Season.compareDates(date, deadline) > 0 && roster(save, tid).length > 12 && buyoutsThisSeason(save, tid) < CONFIG.cpuBuyoutsPerTeam) {
        var bp = roster(save, tid).filter(function (p) { return !!cpuBuyoutDue(save, tid, p, date, deadline); })[0];
        if (bp) {
          var owed = d.Contracts.remainingGuaranteed(d.Contracts.activeContract(save, bp.id), Y);
          var amount = Math.min(owed, Math.ceil(buyoutFloor(save, tid, bp, owed) / 10000) * 10000);
          if (release(save, tid, bp.id, { buyout: amount, date: date }).released) out.buyouts.push({ playerId: bp.id, teamId: tid, amount: amount });
        }
      }
      var list = roster(save, tid), cut = null, best;
      if (list.length + sheetLoad(save, tid).count < max) {
        if (!r.chance(CONFIG.cpuFillRate)) return;
        best = cpuTarget(save, tid, 0);
        if (best && best.sheet) {                            // another team's RFA: an offer sheet
          var ts = cpuTender(save, tid, best.p, best.terms.salary, best.terms.years, date);
          out.sheets.push(ts);
          return;
        }
        // From the 10-day window on, a fringe pickup (he'd rank outside the top 10) comes on a
        // 10-day deal: a temporary vacancy, a look at unsigned talent, a short-handed position first
        if (d.Season.compareDates(date, d.Rules.tenDayOpens(Y)) >= 0 && (!best || list.filter(function (q) { return q.overall > best.p.overall; }).length >= 10)) {
          var tgt = cpuShortTarget(save, tid, '10-day'), sc = tgt && shortCheck(save, tid, tgt.id, '10-day');
          if (sc && sc.ok && signShort(save, tid, tgt.id, sc, { batch: true })) { fixLineup(save, tid, true); out.signed.push({ playerId: tgt.id, teamId: tid, released: null, kind: '10-day' }); return; }
        }
      } else if (list.length < max) {
        return;                                              // the open spot is held for a pending offer sheet
      } else {
        if (!r.chance(CONFIG.cpuLookRate)) return;
        var worst = list.slice().sort(function (a, b) { return a.overall - b.overall; })[0];
        var top = list.map(function (q) { return q.overall; }).sort(function (a, b) { return b - a; });
        best = cpuTarget(save, tid, Math.max(worst.overall + 4, (top[11] || 0) + 1), true);
        cut = best && cheapCut(save, tid, best.p);
        if (!cut) return;
      }
      if (!best) return;
      if (cut && !release(save, tid, cut.id, { date: date }).released) return;
      var pay2 = d.Contracts.teamPayroll(save, tid) || 0, room = cpuLine(save, tid) - pay2;
      var isMin = best.terms.salary <= best.dm.minimum;
      var terms = (best.terms.salary <= room || isMin) && fit(save, pay2, best.terms.salary, { minimum: isMin }).ok ? best.terms : null;
      if (!terms) return;                                    // the cut's dead money ate the room
      var ct = cpuTerms(save, tid, best.p, best.dm, terms, Math.max(0, room - terms.salary));
      if (sign(save, tid, best.p.id, ct.salary, ct.years, { option: ct.option, guarantee: ct.guarantee, date: date, batch: true, eventKey: 'fa-signing:' + Y + ':' + best.p.id + ':' + tid })) {
        fixLineup(save, tid, true);
        out.signed.push({ playerId: best.p.id, teamId: tid, released: cut ? cut.id : null });
      }
    });
    if ((out.signed.length || out.buyouts.length || out.sheets.length) && save.morale) d.Morale.ensureState(save);
    return out;
  }

  /**
   * The season-by-season salaries a deal at `salary` x `years` pays (minimum deals
   * follow the minimum scale, others get the annual raise), with an optional
   * player / team option on the final season.
   * -> { type, salaries, total (maximum value), option, committed (non-option seasons),
   *      optional (the option season), guaranteed (HDContracts rule: a pending team
   *      option isn't guaranteed, a player option is), faYear, faYearIfDeclined, structure }
   */
  function salaries(save, p, salary, years, option, guarantee, startSeason) {
    var d = deps(), C = cap(save), exp = Number.isInteger(p.experience) ? p.experience : 0, Y = startSeason || save.calendar.seasonYear;
    var min = d.Rules.minimumFor(exp, C, save.league.rules), max = d.Rules.maximumFor(exp, C, save.league.rules);
    var type = salary <= min ? 'minimum' : salary >= max ? 'maximum' : 'veteran', list = [];
    for (var i = 0; i < years; i++) list.push(type === 'minimum' ? d.Rules.minimumFor(exp + i, C, save.league.rules) : Math.round(salary * Math.pow(1 + d.Rules.raiseOf(save.league.rules), i)));
    var total = list.reduce(function (a, b) { return a + b; }, 0);
    var opt = option === 'player' || option === 'team' ? option : null;
    var optional = opt ? list[list.length - 1] : 0;
    // per-season guarantees exactly as the contract would store them (HDContracts.previewYears)
    var opts = {}; if (opt) opts[years - 1] = opt;
    var yearsOut = d.Contracts.previewYears(list, { startSeason: Y, options: opts, guarantee: guaranteeTerms(guarantee), date: save.calendar.currentDate });
    var gtd = 0, secured = 0, unsecured = 0;
    yearsOut.forEach(function (y, i) {
      var g = d.Contracts.guaranteedFor(y);
      gtd += g;
      if (opt && i === years - 1) return;                                  // the option season is conditional money
      secured += g; unsecured += y.salary - g;
    });
    var deadline = yearsOut.filter(function (y) { return y.guarantee !== 'full' && y.guaranteeDate; })[0];
    var lastSeason = Y + years - 1;
    return { type: type, salaries: list, total: total, option: opt, committed: total - optional, optional: optional,
      guaranteed: gtd, secured: secured, unsecured: unsecured, conditional: optional, years: yearsOut,
      guarantee: guaranteeTerms(guarantee), capHit: list[0], guaranteeDeadline: deadline ? deadline.guaranteeDate : null,
      expires: d.Season.dates(lastSeason).freeAgency, expiresIfDeclined: opt ? d.Season.dates(lastSeason - 1).freeAgency : null,
      faYear: Y + years, faYearIfDeclined: opt ? Y + years - 1 : null,
      structure: opt ? (years - 1) + '+1 ' + (opt === 'player' ? 'PO' : 'TO') : years + (years === 1 ? ' year' : ' years') };
  }
  /** Why an option can't go on this deal (null: allowed). The option is always the final season. */
  function optionProblem(save, p, salary, years, option) {
    if (!option) return null;
    if (option !== 'player' && option !== 'team') return 'option-invalid';
    if (!deps().FinRules.optionAllowed(save.league.rules, option)) return 'option-off';      // Financial Rules
    if (years < 2) return 'option-length';                                       // needs at least one committed season
    var dm = demand(save, p, null);
    if (salary <= dm.minimum) return 'option-minimum';                           // minimum deals are standard contracts
    return null;
  }

  /**
   * The agent's counteroffer: single changes that would get it done (tried against the
   * same decision, after this refusal raised his price), at most two, never a promise
   * the cap or the rules wouldn't allow. -> text | null
   */
  function counter(save, teamId, p, terms, role, opt, dm, legal) {
    var fixes = [], gt = guaranteeTerms(terms.guarantee);
    legal = legal || function (sal, yrs, op) { return canSign(save, teamId, p.id, sal, yrs, { releaseId: terms.releaseId, option: op }).ok; };
    function works(sal, yrs, rl, op, g) {
      if (!legal(sal, yrs, op)) return false;
      return evaluate(save, teamId, p, sal, yrs, dm, rl, terms.releaseId, op, g || gt).accepted;
    }
    if (gt.kind !== 'full' && works(terms.salary, terms.years, role, opt, { kind: 'full' })) fixes.push(gt.kind === 'none' ? 'guarantee the contract' : 'guarantee more of the contract');
    if (opt === 'team' && works(terms.salary, terms.years, role, null)) fixes.push('remove the team option');
    var up = Math.min(dm.maximum, Math.round(terms.salary * 1.08 / 10000) * 10000);
    if (up > terms.salary && works(up, terms.years, role, opt)) fixes.push('increase the annual salary');
    var want = desiredRole(save, p);
    if (role !== want && ROLE_LADDER.indexOf(role) < ROLE_LADDER.indexOf(want) && works(terms.salary, terms.years, want, opt)) fixes.push('offer a bigger role');
    if (terms.years !== dm.years && works(terms.salary, dm.years, role, opt && dm.years >= 2 ? opt : null)) fixes.push(dm.years > terms.years ? 'add a guaranteed season' : 'shorten the deal');
    if (!opt && fixes.length < 2 && works(terms.salary, terms.years, role, 'player')) fixes.push('include a player option');
    if (!fixes.length) return null;
    var f = fixes.slice(0, 2);
    return 'If you’re willing to ' + f.join(' or ') + ', I believe we can reach an agreement.';
  }

  /**
   * The user's offer. -> { accepted, reason?, why?, message?, contract?, role?, until? }
   * offer: { salary, years, role?, option?, releaseId? } (role: offered role id, default his desired one;
   * option: 'player' | 'team' on the final season, or none).
   * Checked first (roster, cap, limits); the release only happens once he has said yes.
   * Another team's restricted free agent signs an offer sheet instead (-> { accepted, sheet: true,
   * rightsTeamId, decides }): his team has CONFIG.sheetDays to match (processSheets).
   */
  function offer(save, teamId, playerId, terms) {
    var d = deps(), Y = save.calendar.seasonYear;
    var p = inPool(save, playerId);
    var opt = terms.option === 'player' || terms.option === 'team' ? terms.option : null;
    var chk = canSign(save, teamId, playerId, terms.salary, terms.years, { releaseId: terms.releaseId, option: opt });
    if (!chk.ok) return { accepted: false, reason: chk.reason, until: chk.until, minimum: chk.minimum, maximum: chk.maximum };
    if (!chk.sheet && guaranteeProblem(save, terms.guarantee)) return { accepted: false, reason: 'guarantee-off' };
    var dm = demand(save, p);
    var role = ROLE_LADDER.indexOf(terms.role) !== -1 ? terms.role : desiredRole(save, p);
    var gt = chk.sheet ? guaranteeTerms(null) : guaranteeTerms(terms.guarantee);   // an offer sheet is a guaranteed deal
    var ev = evaluate(save, teamId, p, terms.salary, terms.years, dm, role, terms.releaseId, opt, gt);
    var key = playerId + '|' + teamId, talks = store(save).talks;
    if (!ev.accepted) {
      if (Rep()) Rep().onOffer(save, teamId, p, terms.salary, ev.floor);
      var t = talks[key] && talks[key].seasonYear === Y ? talks[key] : { seasonYear: Y, rejections: 0, until: null };
      t.rejections++;
      if (t.rejections >= CONFIG.maxRejections) { t.until = d.Season.addDays(save.calendar.currentDate, CONFIG.cooldownDays); t.rejections = 0; }
      talks[key] = t;
      if (t.until) return { accepted: false, reason: 'rejected', why: ev.reason, message: voice(p, pick(save, p, 'final', terms.salary)), until: t.until };
      var fix = counter(save, teamId, p, Object.assign({}, terms, { guarantee: gt }), role, opt, dm);
      return { accepted: false, reason: 'rejected', why: ev.reason, message: ev.message + (fix ? ' ' + fix : ''), counter: fix, until: null };
    }
    if (terms.releaseId && roster(save, teamId).length >= rosterMax(save)) {
      var rel = release(save, teamId, terms.releaseId);
      if (!rel.released) return { accepted: false, reason: rel.reason };
    }
    if (chk.sheet) {                                        // another team's RFA: he signs the sheet, his team may match
      tender(save, teamId, p, terms.salary, terms.years, role);
      delete talks[key];
      if (Rep()) Rep().onSigned(save, teamId, p);
      return { accepted: true, sheet: true, rightsTeamId: chk.rightsTeamId, decides: p.fa.sheet.decides, role: role,
        message: voice(p, pick(save, p, 'sheet-signed', terms.salary)) };
    }
    var c = sign(save, teamId, playerId, terms.salary, terms.years, { role: role, option: opt, guarantee: gt });
    if (c && Rep()) Rep().onSigned(save, teamId, p);
    return c ? { accepted: true, contract: c, role: role, message: ev.message } : { accepted: false, reason: 'not-available' };
  }

  /* --- extensions: re-signing your own expiring players ---------------------------------------- */

  // The contract ends this season (no live season after it, no pending option on the next one)
  function expiringContract(save, p) {
    var d = deps(), c = d.Contracts.activeContract(save, p.id), Y = save.calendar.seasonYear;
    if (!c || c.teamId !== p.teamId || c.term) return null;          // 10-day deals convert instead (convertOffer)
    var live = c.years.filter(function (y) { return y.optionStatus !== 'declined'; });
    return live.length && live[live.length - 1].seasonYear === Y ? c : null;
  }
  /**
   * What he wants to stay: his market demand moved by morale (HDMorale.contractOutlook:
   * a happy player gives a home discount, an unhappy one asks more), and whether he'll
   * talk at all (an unhappy player who'd rather test free agency won't; seeded).
   * -> { demand, outlook, willing }
   */
  function extensionDemand(save, p, line) {
    var d = deps(), dm = demand(save, p, line);
    var mood = p.condition && typeof p.condition.morale === 'number' ? p.condition.morale : null;
    var out = d.Morale.contractOutlook ? d.Morale.contractOutlook(mood == null ? 60 : mood, p.personality, p.traits) : { askingPriceFactor: 1, freeAgencyLeaveRisk: 0, summary: '' };
    var salary = clamp(round10k(dm.salary * out.askingPriceFactor), dm.minimum, dm.maximum);
    var r = d.R.rng('fa-ext:' + seed(save) + ':' + p.id + ':' + save.calendar.seasonYear);
    var willing = !(mood != null && mood < 35 && r.next() < out.freeAgencyLeaveRisk);
    return { demand: Object.assign({}, dm, { salary: salary, isMinimum: salary <= dm.minimum }), outlook: out, willing: willing };
  }
  /** The team's players whose contracts end this season, with what the Re-sign tab shows. */
  function expiring(save, teamId) {
    var Y = save.calendar.seasonYear;
    return roster(save, teamId).filter(function (p) { return expiringContract(save, p); }).map(function (p) {
      var c = expiringContract(save, p), line = statLine(save, p), ex = extensionDemand(save, p, line), y = deps().Contracts.yearFor(c, Y);
      return { player: p, contract: c, salary: y ? y.salary : null, line: line, demand: ex.demand, outlook: ex.outlook, willing: ex.willing,
        role: desiredRole(save, p), type: deps().Rules.freeAgencyStatus(c), check: extensionCheck(save, teamId, p.id, ex.demand.salary, ex.demand.years) };
    });
  }
  /**
   * Can this extension be offered? Your own player (Bird rights under a soft cap; a hard cap,
   * or Bird rights turned off, needs room under the cap on next season's payroll),
   * contract ending this season, legal salary / years / option, talks not on hold.
   * -> { ok, reason, until }
   */
  function extensionCheck(save, teamId, playerId, salary, years, opts) {
    opts = opts || {};
    var p = roster(save, teamId).filter(function (q) { return q.id === playerId; })[0];
    if (!p) return { ok: false, reason: 'not-on-roster' };
    if (!expiringContract(save, p)) return { ok: false, reason: 'not-expiring' };
    var talk = store(save).talks[playerId + '|' + teamId];
    if (talk && talk.until && deps().Season.compareDates(save.calendar.currentDate, talk.until) < 0) return { ok: false, reason: 'cooldown', until: talk.until };
    if (Rep() && Rep().refuses(save, teamId, p)) return { ok: false, reason: 'agent-refuses' };              // a hostile agent (scripts/reputation.js)
    var dm = demand(save, p, opts.line);
    if (!(salary >= dm.minimum)) return { ok: false, reason: 'below-minimum', minimum: dm.minimum };
    if (salary > dm.maximum) return { ok: false, reason: 'above-maximum', maximum: dm.maximum };
    if (!(years >= 1 && years <= yearLimit(save, true))) return { ok: false, reason: 'years', maxYears: yearLimit(save, true) };
    var op = optionProblem(save, p, salary, years, opts.option);
    if (op) return { ok: false, reason: op };
    // next season's payroll (his expiring deal is off it) against the cap rules: Bird rights, or room
    var f = fit(save, deps().Contracts.teamPayroll(save, teamId, save.calendar.seasonYear + 1) || 0, salary, { own: true });
    return f.ok ? { ok: true, exception: f.exception } : { ok: false, reason: f.reason, room: f.room };
  }
  /** The year-by-year schedule of an extension (it starts next season). */
  function extensionSalaries(save, p, salary, years, option, guarantee) {
    var sch = salaries(save, p, salary, years, option, guarantee, save.calendar.seasonYear + 1);
    return Object.assign({}, sch, { startSeason: save.calendar.seasonYear + 1 });
  }
  /**
   * The user's extension offer: { salary, years, role?, option? } for the seasons after
   * this one. Same decision as a free-agent offer (salary, years, role, option, refusals,
   * the agent's counter), on his morale-adjusted demand; an unwilling player won't talk.
   * Accepted: HDContracts.extend (logged as an extension), the role is promised.
   * -> { accepted, reason, why, message, counter, until, contract }
   */
  function extensionOffer(save, teamId, playerId, terms) {
    var d = deps(), Y = save.calendar.seasonYear;
    var opt = terms.option === 'player' || terms.option === 'team' ? terms.option : null;
    var chk = extensionCheck(save, teamId, playerId, terms.salary, terms.years, { option: opt });
    if (!chk.ok) return { accepted: false, reason: chk.reason, until: chk.until || null };
    var p = roster(save, teamId).filter(function (q) { return q.id === playerId; })[0];
    var ex = extensionDemand(save, p, null);
    if (!ex.willing) return { accepted: false, reason: 'rejected', why: 'market', message: voice(p, pick(save, p, 'market', Y)) };
    var role = ROLE_LADDER.indexOf(terms.role) !== -1 ? terms.role : desiredRole(save, p);
    if (guaranteeProblem(save, terms.guarantee)) return { accepted: false, reason: 'guarantee-off' };
    var gtx = guaranteeTerms(terms.guarantee);
    var ev = evaluate(save, teamId, p, terms.salary, terms.years, ex.demand, role, p.id, opt, Object.assign({ startSeason: Y + 1 }, gtx));   // p.id: he isn't competing with himself for the role
    var key = playerId + '|' + teamId, talks = store(save).talks;
    if (!ev.accepted) {
      if (Rep()) Rep().onOffer(save, teamId, p, terms.salary, ev.floor);
      var t = talks[key] && talks[key].seasonYear === Y ? talks[key] : { seasonYear: Y, rejections: 0, until: null };
      t.rejections++;
      if (t.rejections >= CONFIG.maxRejections) { t.until = d.Season.addDays(save.calendar.currentDate, CONFIG.cooldownDays); t.rejections = 0; }
      talks[key] = t;
      if (t.until) return { accepted: false, reason: 'rejected', why: ev.reason, message: voice(p, pick(save, p, 'final', terms.salary)), until: t.until };
      var fix = counter(save, teamId, p, Object.assign({}, terms, { releaseId: p.id, guarantee: gtx }), role, opt, ex.demand,
        function (sal, yrs, op) { return extensionCheck(save, teamId, playerId, sal, yrs, { option: op }).ok; });
      return { accepted: false, reason: 'rejected', why: ev.reason, message: ev.message + (fix ? ' ' + fix : ''), counter: fix, until: null };
    }
    var c = expiringContract(save, p), sch = extensionSalaries(save, p, terms.salary, terms.years, opt);
    var options = sch.option ? {} : null;
    if (options) options[terms.years - 1] = sch.option;
    if (!d.Contracts.extend(save, c.id, sch.salaries, { options: options, guarantee: gtx })) return { accepted: false, reason: 'not-expiring' };
    p.promise = { role: role, teamId: teamId, contractId: c.id, date: save.calendar.currentDate, until: c.endSeason };
    if (p.condition) delete p.condition.expect;
    delete talks[key];
    if (Rep()) Rep().onExtended(save, teamId, p);
    return { accepted: true, contract: c, role: role, message: ev.message };
  }

  /* --- 10-day contracts, hardship exceptions, converting to a standard deal ------------------ */

  function seasonGames(save, teamId) {
    var d = deps();
    return d.Schedule.teamGames(save, save.calendar.seasonYear, teamId).filter(function (g) { return g.phase === 'regular'; })
      .sort(function (a, b) { return d.Season.compareDates(a.date, b.date); });
  }
  // Completed regular-season games of a team from `from` on
  function gamesPlayedSince(save, teamId, from) {
    var d = deps();
    return seasonGames(save, teamId).filter(function (g) { return g.status === 'final' && d.Season.compareDates(g.date, from) >= 0; }).length;
  }
  /** Standard 10-day deals this player has signed with this team this season. */
  function tenDayCount(save, teamId, playerId) {
    var Y = save.calendar.seasonYear;
    return deps().Contracts.contractsOf(save, playerId).filter(function (c) { return c.type === '10-day' && c.signingTeamId === teamId && c.startSeason === Y; }).length;
  }
  /**
   * The term of a 10-day deal signed today: 10 calendar days or 3 team games, whichever
   * ends later. A standard deal that would run past the regular season (or can't reach
   * 3 games before it ends) isn't allowed; a hardship deal is cut short at the finale.
   * -> { start, end, days, games, gamesIn, shortened, seasonDays, intoPostseason } | null (no regular season)
   */
  function termFor(save, teamId, kind, date) {
    var d = deps(), T = d.Rules.tenDayTerms(save.league.rules), b = d.Contracts.seasonBounds(save, save.calendar.seasonYear);
    date = date || save.calendar.currentDate;
    if (!b) return null;
    var left = seasonGames(save, teamId).filter(function (g) { return g.status !== 'final' && d.Season.compareDates(g.date, date) >= 0; });
    var byDays = d.Season.addDays(date, T.days - 1), third = left[T.games - 1] ? left[T.games - 1].date : null;
    var end = third && d.Season.compareDates(third, byDays) > 0 ? third : byDays;
    var into = !third || d.Season.compareDates(end, b.finale) > 0, shortened = false;
    if (into && kind === 'hardship') { end = d.Season.compareDates(end, b.finale) > 0 ? b.finale : end; shortened = true; into = false; }
    var gamesIn = left.filter(function (g) { return d.Season.compareDates(g.date, end) <= 0; }).length;
    return { start: date, end: end, days: d.Season.daysBetween(date, end) + 1, games: shortened ? Math.min(T.games, gamesIn) : T.games, gamesIn: gamesIn,
      shortened: shortened, seasonDays: b.days, intoPostseason: into };
  }

  /* hardship: reads the injury records of scripts/injuries.js (player.injury = { code,
     date, returnDate, ... }: injuries and illness only; rest, fatigue and coach's decisions
     leave no record). Games missed = the team's completed games after the injury date; the
     expected absence = days to returnDate. A save can switch it off (save.injuries.tracked
     === false), and it is unavailable where no injury records are kept. */
  function injuriesTracked(save) { return !(save.injuries && save.injuries.tracked === false); }
  function hardshipRules(save) {
    var r = save.league.rules || {}, H = deps().Rules.HARDSHIP;
    function v(k, def) { return Number.isInteger(r[k]) ? r[k] : def; }
    var fr = deps().FinRules ? deps().FinRules.hardship(r) : { on: true, maxSpots: H.maxSpots };
    // hardship needs 10-day contracts (the extra spots are for hardship 10-day deals)
    return { on: fr.on && deps().Rules.tenDayTerms(r).on, players: v('hardshipPlayers', H.players), games: v('hardshipGames', H.games), days: v('hardshipDays', H.days), maxSpots: fr.maxSpots };
  }
  // consecutive team games he has missed: completed games after the injury date up to `date`
  function gamesMissed(save, teamId, inj, date) {
    var d = deps();
    return seasonGames(save, teamId).filter(function (g) {
      return g.status === 'final' && d.Season.compareDates(g.date, inj.date) > 0 && d.Season.compareDates(g.date, date) <= 0;
    }).length;
  }
  // Qualifying absences only: injuries and illnesses, not rest, fatigue, day-to-day knocks or DNPs
  function qualifyingOut(save, teamId, date) {
    var d = deps(), R = hardshipRules(save);
    return roster(save, teamId).filter(function (p) {
      var i = p.injury;
      if (!i || typeof i.code !== 'string' || !d.Season.isValidDate(i.date) || !d.Season.isValidDate(i.returnDate)) return false;
      return gamesMissed(save, teamId, i, date) >= R.games && d.Season.daysBetween(date, i.returnDate) >= R.days;
    });
  }
  function hardshipStore(save) { if (!save.hardship) save.hardship = { version: 1, teams: {} }; return save.hardship; }
  function activeApproval(save, teamId) {
    var list = save.hardship && save.hardship.teams[teamId] || [];
    return list.filter(function (a) { return !a.ended; })[0] || null;
  }
  function hardshipDeals(save, teamId) {
    var d = deps();
    return roster(save, teamId).filter(function (p) { var c = d.Contracts.activeContract(save, p.id); return c && c.term && c.term.kind === 'hardship'; });
  }
  /**
   * -> { available, reason?, qualifies, out: [playerIds], needed, eligibleSpots, approval, spots, used }
   * spots: extra roster spots the active approval allows; used: hardship deals on the roster.
   */
  // Players on maternity leave whose terms allow a temporary replacement (scripts/maternity.js): each one
  // qualifies her team for one temporary spot on her own, whatever the injury count
  function maternityOut(save, teamId, date) { var M = deps().Maternity; return M && save.maternity ? M.replacementIds(save, teamId, date) : []; }
  function hardshipStatus(save, teamId, date) {
    date = date || save.calendar.currentDate;
    var appr = activeApproval(save, teamId), used = hardshipDeals(save, teamId).length, R = hardshipRules(save), mat = maternityOut(save, teamId, date);
    if (!R.on) return { available: false, reason: 'hardship-off', qualifies: false, out: [], needed: R.players, eligibleSpots: 0, approval: appr, spots: 0, used: used, maternity: [] };
    if (!injuriesTracked(save) && !mat.length && !(appr && appr.commissioner)) return { available: false, reason: 'no-injury-data', qualifies: false, out: [], needed: R.players, eligibleSpots: 0, approval: appr, spots: 0, used: used, maternity: [] };
    var out = injuriesTracked(save) ? qualifyingOut(save, teamId, date) : [], hurt = out.length >= R.players;
    var spots = Math.min(R.maxSpots, (hurt ? out.length - R.players + 1 : 0) + mat.length);
    return { available: true, qualifies: hurt || mat.length > 0, out: out.map(function (p) { return p.id; }).concat(mat), needed: R.players,
      eligibleSpots: spots, approval: appr, spots: appr ? appr.spots : 0, used: used, maternity: mat };
  }
  function notice(save, teamId, key, headline, playerId, date) {
    var d = deps();
    if (teamId !== save.userTeamId || !d.News) return;
    d.News.record(save, { type: 'contract-notice', key: key, date: date || save.calendar.currentDate, data: { teamId: teamId, playerId: playerId || null, headline: headline } });
  }
  function pname(p) { return p ? p.firstName + ' ' + p.lastName : 'A player'; }
  /** Asks the league for a hardship exception. -> { approved, reason?, approval?, spots? } */
  function requestHardship(save, teamId, date) {
    var d = deps(), hs = hardshipStatus(save, teamId, date);
    date = date || save.calendar.currentDate;
    if (!hs.available) return { approved: false, reason: hs.reason };
    if (save.calendar.phase !== 'regular-season') return { approved: false, reason: 'phase' };
    if (!hs.qualifies) return { approved: false, reason: 'not-qualified', out: hs.out.length, needed: hs.needed };
    if (hs.approval) { hs.approval.spots = Math.max(hs.approval.spots, hs.eligibleSpots); hs.approval.players = hs.out; if (hs.maternity.length) hs.approval.maternity = hs.maternity.slice(); return { approved: true, approval: hs.approval, spots: hs.approval.spots }; }
    var list = hardshipStore(save).teams[teamId] = hardshipStore(save).teams[teamId] || [];
    var a = { id: 'hs-' + teamId + '-' + date, date: date, seasonYear: save.calendar.seasonYear, players: hs.out, spots: hs.eligibleSpots, signings: [], ended: null };
    if (hs.maternity.length) a.maternity = hs.maternity.slice();          // a temporary replacement for maternity leave
    list.push(a);
    d.Tx.log(save, { type: 'hardship-approved', key: 'hardship:' + a.id, date: date, toTeamIds: [teamId], meta: { spots: a.spots, players: a.players, maternity: a.maternity || [] } });
    notice(save, teamId, 'hardship-approved:' + a.id, (a.maternity ? 'Temporary roster exception approved (maternity leave)' : 'Hardship exception approved') + ': +' + a.spots + ' temporary roster spot' + (a.spots > 1 ? 's' : '') + ' for hardship 10-day signings.', null, date);
    return { approved: true, approval: a, spots: a.spots };
  }
  // Daily: an approval ends once the team no longer qualifies (players back); its hardship
  // deals run to the end of their term (no one is released automatically). A commissioner's
  // grant ({ commissioner: true, until }) holds its spots through `until` (regular season only),
  // then ends unless the team qualifies on its own.
  function processHardship(save, date) {
    if (!save.hardship) return;
    Object.keys(save.hardship.teams).forEach(function (tid) {
      var a = activeApproval(save, tid);
      if (!a) return;
      // granted by the commissioner (scripts/commissioner.js): its spots hold until its own end date
      if (a.commissioner && save.calendar.phase === 'regular-season' && deps().Season.compareDates(date, a.until) <= 0) return;
      var hs = hardshipStatus(save, tid, date);
      if (hs.qualifies && save.calendar.phase === 'regular-season') { a.spots = Math.max(hs.eligibleSpots, 1); a.players = hs.out; if (hs.maternity.length) a.maternity = hs.maternity.slice(); return; }
      a.ended = date;
      deps().Tx.log(save, { type: 'hardship-ended', key: 'hardship-ended:' + a.id, date: date, toTeamIds: [tid], meta: { spots: a.spots } });
      notice(save, tid, 'hardship-ended:' + a.id, 'Hardship exception ended' + (hs.used ? ': current hardship 10-day deals run to the end of their term.' : '.'), null, date);
    });
  }

  /**
   * Can `teamId` sign this free agent to a 10-day ('10-day') or hardship 10-day
   * ('hardship') deal today? -> { ok, reason, kind, term, total, capHit, prior, number, opens, limit }
   * reasons: 'not-available' | 'on-waivers' | 'sheet-pending' | 'rfa' | 'cooldown' | 'phase' | 'too-early' |
   * 'ten-day-limit' | 'into-postseason' | 'roster-full' | 'no-injury-data' | 'no-hardship' | 'hardship-full' | 'on-leave'
   * The money is always the prorated minimum: under a soft cap the minimum exception needs no
   * room; a hard cap (or the exception turned off) needs room for it ('hard-cap' / 'over-cap').
   */
  function shortCheck(save, teamId, playerId, kind, opts) {
    opts = opts || {};
    var d = deps(), Y = save.calendar.seasonYear, date = save.calendar.currentDate, T = d.Rules.tenDayTerms(save.league.rules);
    kind = kind === 'hardship' ? 'hardship' : '10-day';
    if (!T.on) return { ok: false, reason: 'ten-day-off' };                    // Financial Rules: 10-day contracts off
    var p = inPool(save, playerId);
    if (!p) return { ok: false, reason: 'not-available' };
    if (onWaivers(p)) return { ok: false, reason: 'on-waivers' };
    if (sheetOf(p)) return { ok: false, reason: 'sheet-pending' };
    // a 10-day deal is for immediate help: not for a player on maternity leave (scripts/maternity.js)
    if (d.Maternity && save.maternity && d.Maternity.isOut(save, p, date)) return { ok: false, reason: 'on-leave' };
    var st = status(save, p);
    if (st.type === 'RFA' && st.rightsTeamId !== teamId) return { ok: false, reason: 'rfa' };
    var talk = store(save).talks[playerId + '|' + teamId];
    if (talk && talk.until && d.Season.compareDates(date, talk.until) < 0) return { ok: false, reason: 'cooldown', until: talk.until };
    if (Rep() && Rep().refuses(save, teamId, p)) return { ok: false, reason: 'agent-refuses' };              // a hostile agent (scripts/reputation.js)
    if (save.calendar.phase !== 'regular-season') return { ok: false, reason: 'phase' };
    var opens = d.Rules.tenDayOpens(Y), prior = tenDayCount(save, teamId, playerId);
    if (T.anyTime && d.Contracts.seasonBounds(save, Y)) opens = d.Contracts.seasonBounds(save, Y).opening;
    if (kind === '10-day' && !T.anyTime && d.Season.compareDates(date, opens) < 0) return { ok: false, reason: 'too-early', opens: opens };
    if (kind === '10-day' && prior >= T.maxPerTeam) return { ok: false, reason: 'ten-day-limit', prior: prior, limit: T.maxPerTeam };
    var term = termFor(save, teamId, kind, date);
    if (!term) return { ok: false, reason: 'phase' };
    if (term.intoPostseason) return { ok: false, reason: 'into-postseason', term: term };
    var count = roster(save, teamId).length + sheetLoad(save, teamId).count, limit = rosterMax(save);
    if (kind === 'hardship') {
      var hs = hardshipStatus(save, teamId, date);
      if (!hs.available) return { ok: false, reason: hs.reason || 'no-injury-data' };
      if (!hs.approval) return { ok: false, reason: 'no-hardship', qualifies: hs.qualifies, out: hs.out.length, needed: hs.needed };
      limit += hs.spots;
      if (count >= limit) return { ok: false, reason: 'hardship-full', limit: limit };
    } else {
      var release = opts.releaseId && roster(save, teamId).some(function (q) { return q.id === opts.releaseId; });
      if (count - (release ? 1 : 0) >= limit) return { ok: false, reason: 'roster-full' };
    }
    var exp = Number.isInteger(p.experience) ? p.experience : 0;
    var total = d.Rules.proratedMinimum(exp, cap(save), term.days, term.seasonDays, save.league.rules);
    // Financial Rules: the minimum exception (soft cap) or room for the prorated amount (hard cap, or the exception off)
    var f = fit(save, (d.Contracts.teamPayroll(save, teamId) || 0) + sheetLoad(save, teamId).salary, total, { minimum: true });
    if (!f.ok) return { ok: false, reason: f.reason, room: f.room, total: total };
    return { ok: true, kind: kind, term: term, total: total, capHit: total, prior: prior, number: kind === '10-day' ? prior + 1 : null,
      minimum: d.Rules.minimumFor(exp, cap(save), save.league.rules), exception: f.exception, limit: limit, opens: opens };
  }

  /**
   * Would he take a 10-day? A player with a market for a real contract says no. Leverage
   * (market demand and expected role) against a seeded threshold, raised when he has been
   * unsigned a while, is young or a veteran, or knows the team; hardship calls get a
   * little more goodwill. -> { willing, line }
   */
  function shortReaction(save, teamId, p, kind) {
    var d = deps(), dm = demand(save, p, null), lev = leverage(save, p, dm);
    var r = d.R.rng('fa-10d:' + seed(save) + ':' + p.id + ':' + save.calendar.seasonYear);
    var t = 0.30 + r.next() * 0.15 + (kind === 'hardship' ? 0.08 : 0);
    if (p.fa && p.fa.since && d.Season.daysBetween(p.fa.since, save.calendar.currentDate) >= 30) t += 0.05;
    if (p.age >= 32) t += 0.04;
    if (p.age <= 22) t += 0.03;
    if (p.personality === 'spotlight') t -= 0.05;
    if (tenDayCount(save, teamId, p.id)) t += 0.05;
    var willing = lev < t;
    return { willing: willing, line: !willing ? voice(p, pick(save, p, 'ten-day-refuse', kind)) : kind === 'hardship'
      ? 'My client is available to provide immediate assistance while your roster is short-handed.'
      : 'My client would prefer a longer commitment, but we’re willing to consider a short-term opportunity.' };
  }

  /** Signs a 10-day deal (checks done): pool -> roster, contract with its term, logged. */
  function signShort(save, teamId, playerId, chk, opts) {
    opts = opts || {};
    var d = deps(), Y = save.calendar.seasonYear, date = save.calendar.currentDate;
    var p = inPool(save, playerId);
    if (!p) return null;
    save.freeAgents = save.freeAgents.filter(function (q) { return q.id !== playerId; });
    p.teamId = teamId;
    p.jerseyNumber = freeJersey(save, teamId, p.jerseyNumber);
    var fa = p.fa;
    delete p.fa;
    save.players.push(p);
    var hard = chk.kind === 'hardship';
    var c = d.Contracts.sign(save, playerId, [chk.total], { teamId: teamId, date: date, startSeason: Y, type: hard ? 'hardship-10-day' : '10-day',
      term: { kind: chk.kind, start: chk.term.start, end: chk.term.end, days: chk.term.days, games: chk.term.games, number: chk.number },
      forceTxType: hard ? 'signed-hardship-10-day' : 'signed-10-day', meta: { kind: chk.kind, number: chk.number },
      eventKey: 'ten-day:' + Y + ':' + playerId + ':' + teamId + ':' + date });
    if (!c) { save.players = save.players.filter(function (q) { return q.id !== playerId; }); p.teamId = null; p.fa = fa; save.freeAgents.push(p); return null; }
    ensureSeasonStats(save, p);
    delete p.promise;                                       // no role promise on a 10-day deal
    if (p.condition) delete p.condition.expect;
    delete store(save).talks[playerId + '|' + teamId];
    if (hard) {
      var a = activeApproval(save, teamId); if (a) a.signings.push(c.id);
      // signed while a teammate is on maternity leave: a temporary replacement (scripts/maternity.js)
      if (d.Maternity && save.maternity) d.Maternity.replacementSigned(save, teamId, p, c.id, date);
    }
    if (!opts.batch) { fixLineup(save, teamId, false); if (save.morale) d.Morale.ensureState(save); }
    return c;
  }

  /**
   * The user's 10-day offer: { kind: '10-day'|'hardship', releaseId? }. No salary or length to
   * negotiate (prorated minimum, fixed term): he says yes or no. -> { accepted, reason, message, contract }
   */
  function shortOffer(save, teamId, playerId, terms) {
    var d = deps(), Y = save.calendar.seasonYear, kind = terms && terms.kind === 'hardship' ? 'hardship' : '10-day';
    var chk = shortCheck(save, teamId, playerId, kind, { releaseId: terms && terms.releaseId });
    if (!chk.ok) return { accepted: false, reason: chk.reason, until: chk.until };
    var p = inPool(save, playerId), rx = shortReaction(save, teamId, p, kind);
    var key = playerId + '|' + teamId, talks = store(save).talks;
    if (!rx.willing) {
      var t = talks[key] && talks[key].seasonYear === Y ? talks[key] : { seasonYear: Y, rejections: 0, until: null };
      t.rejections++;
      if (t.rejections >= CONFIG.maxRejections) { t.until = d.Season.addDays(save.calendar.currentDate, CONFIG.cooldownDays); t.rejections = 0; }
      talks[key] = t;
      return { accepted: false, reason: 'rejected', why: 'ten-day', message: rx.line, until: t.until };
    }
    if (kind === '10-day' && terms.releaseId && roster(save, teamId).length >= rosterMax(save)) {
      var rel = release(save, teamId, terms.releaseId);
      if (!rel.released) return { accepted: false, reason: rel.reason };
    }
    var c = signShort(save, teamId, playerId, chk);
    return c ? { accepted: true, contract: c, kind: kind, message: rx.line + ' ' + voice(p, pick(save, p, 'accepted', '10d')) } : { accepted: false, reason: 'not-available' };
  }

  /** Your players on 10-day deals. -> [{ player, contract, kind, number, start, end, daysLeft, played, games, prior }] */
  function shortTerm(save, teamId) {
    var d = deps(), date = save.calendar.currentDate;
    return roster(save, teamId).map(function (p) {
      var c = d.Contracts.activeContract(save, p.id);
      if (!c || !c.term) return null;
      return { player: p, contract: c, kind: c.term.kind, number: c.term.number, start: c.term.start, end: c.term.end,
        daysLeft: Math.max(0, d.Season.daysBetween(date, c.term.end) + 1), played: gamesPlayedSince(save, teamId, c.term.start), games: c.term.games,
        prior: tenDayCount(save, teamId, p.id), salary: c.years[0].salary, line: statLine(save, p), demand: demand(save, p, null) };
    }).filter(Boolean);
  }

  /**
   * A standard contract for your own player on a 10-day deal (before it ends): starts this
   * season; the 10-day deal ends now and counts only what he has earned. Cap room or the
   * minimum exception (no Bird rights from a 10-day deal); a hardship player needs a
   * standard roster spot. -> { ok, reason, exception, room }
   */
  function convertCheck(save, teamId, playerId, salary, years, opts) {
    opts = opts || {};
    var d = deps(), p = roster(save, teamId).filter(function (q) { return q.id === playerId; })[0];
    var c = p && d.Contracts.activeContract(save, playerId);
    if (!c || !c.term || c.teamId !== teamId) return { ok: false, reason: 'not-ten-day' };
    if (Rep() && Rep().refuses(save, teamId, p)) return { ok: false, reason: 'agent-refuses' };              // a hostile agent (scripts/reputation.js)
    var dm = demand(save, p, opts.line);
    if (!(salary >= dm.minimum)) return { ok: false, reason: 'below-minimum', minimum: dm.minimum };
    if (salary > dm.maximum) return { ok: false, reason: 'above-maximum', maximum: dm.maximum };
    if (!(years >= 1 && years <= yearLimit(save, false))) return { ok: false, reason: 'years', maxYears: yearLimit(save, false) };
    var op = optionProblem(save, p, salary, years, opts.option);
    if (op) return { ok: false, reason: op };
    if (c.term.kind === 'hardship' && roster(save, teamId).length - hardshipDeals(save, teamId).length + 1 > rosterMax(save)) return { ok: false, reason: 'roster-full' };
    var y = c.years[0];
    var payroll = (d.Contracts.teamPayroll(save, teamId) || 0) - y.capHit + d.Contracts.earnedTo(save, c, y, save.calendar.currentDate) + sheetLoad(save, teamId).salary;
    var f = fit(save, payroll, salary, { minimum: salary <= dm.minimum && years <= minimumYears(save) });
    return f.ok ? { ok: true, exception: f.exception, room: f.room } : { ok: false, reason: f.reason, room: f.room };
  }
  /** The offer for convertCheck: { salary, years, role?, option?, guarantee? } -> like offer() */
  function convertOffer(save, teamId, playerId, terms) {
    var d = deps(), Y = save.calendar.seasonYear, date = save.calendar.currentDate;
    var opt = terms.option === 'player' || terms.option === 'team' ? terms.option : null;
    var chk = convertCheck(save, teamId, playerId, terms.salary, terms.years, { option: opt });
    if (!chk.ok) return { accepted: false, reason: chk.reason };
    if (guaranteeProblem(save, terms.guarantee)) return { accepted: false, reason: 'guarantee-off' };
    var p = roster(save, teamId).filter(function (q) { return q.id === playerId; })[0], dm = demand(save, p);
    var role = ROLE_LADDER.indexOf(terms.role) !== -1 ? terms.role : desiredRole(save, p), gt = guaranteeTerms(terms.guarantee);
    var ev = evaluate(save, teamId, p, terms.salary, terms.years, dm, role, p.id, opt, gt);
    var key = playerId + '|' + teamId, talks = store(save).talks;
    if (!ev.accepted) {
      var t = talks[key] && talks[key].seasonYear === Y ? talks[key] : { seasonYear: Y, rejections: 0, until: null };
      t.rejections++;
      if (t.rejections >= CONFIG.maxRejections) { t.until = d.Season.addDays(date, CONFIG.cooldownDays); t.rejections = 0; }
      talks[key] = t;
      if (t.until) return { accepted: false, reason: 'rejected', why: ev.reason, message: voice(p, pick(save, p, 'final', terms.salary)), until: t.until };
      var fix = counter(save, teamId, p, Object.assign({}, terms, { releaseId: p.id, guarantee: gt }), role, opt, dm,
        function (sal, yrs, op) { return convertCheck(save, teamId, playerId, sal, yrs, { option: op }).ok; });
      return { accepted: false, reason: 'rejected', why: ev.reason, message: ev.message + (fix ? ' ' + fix : ''), counter: fix, until: null };
    }
    var old = d.Contracts.activeContract(save, playerId);
    d.Contracts.endTerm(save, old.id, date, 'converted');
    var sch = salaries(save, p, terms.salary, terms.years, opt, gt), options = sch.option ? {} : null;
    if (options) options[terms.years - 1] = sch.option;
    var c = d.Contracts.sign(save, playerId, sch.salaries, { teamId: teamId, date: date, startSeason: Y, type: sch.type, options: options, guarantee: gt,
      forceTxType: 'converted-10-day', eventKey: 'convert:' + old.id });
    p.promise = { role: role, teamId: teamId, contractId: c.id, date: date, until: c.endSeason };
    if (p.condition) delete p.condition.expect;
    delete talks[key];
    return { accepted: true, contract: c, role: role, message: ev.message };
  }

  // Positions grouped for the CPU's short-handed check
  var POS_GROUP = { PG: 'G', SG: 'G', SF: 'F', PF: 'F', C: 'C' }, GROUP_NEED = { G: 4, F: 4, C: 2 };
  function shortGroup(save, teamId) {
    var n = { G: 0, F: 0, C: 0 };
    roster(save, teamId).forEach(function (p) { n[POS_GROUP[p.position] || 'F']++; });
    return Object.keys(n).filter(function (g) { return n[g] < GROUP_NEED[g]; }).sort(function (a, b) { return n[a] / GROUP_NEED[a] - n[b] / GROUP_NEED[b]; })[0] || null;
  }
  // The CPU's 10-day target: the best willing free agent, a position it is short at first
  function cpuShortTarget(save, teamId, kind) {
    var need = shortGroup(save, teamId), best = null;
    pool(save).forEach(function (p) {
      if (onWaivers(p) || sheetOf(p)) return;
      if (cutThisSeason(save, teamId, p)) return;   // no cutting and re-signing (even after a stint elsewhere)
      if (!shortCheck(save, teamId, p.id, kind).ok || !shortReaction(save, teamId, p, kind).willing) return;
      var v = p.overall + (need && POS_GROUP[p.position] === need ? 4 : 0) + (p.age <= 23 ? 0.2 * Math.max(0, (p.potential || p.overall) - p.overall) : 0);
      if (!best || v > best.v) best = { p: p, v: v };
    });
    return best && best.p;
  }
  // After a CPU team's 10-day deal ends: a second 10-day, a standard deal (the rest of the
  // season, often with a non-guaranteed next season), or let him go. Seeded per player.
  function cpuAfterTenDay(save, teamId, p, c, date, out) {
    var d = deps(), r = d.R.rng('fa-cpu10:' + seed(save) + ':' + teamId + ':' + p.id + ':' + (c.term.number || 'h'));
    var ahead = roster(save, teamId).filter(function (q) { return q.overall > p.overall; }).length;
    var useful = ahead < 12, a = r.next();
    if (c.term.kind === '10-day' && (c.term.number || 1) < d.Rules.tenDayTerms(save.league.rules).maxPerTeam && a < (useful ? 0.6 : 0.3)) {
      var chk = shortCheck(save, teamId, p.id, '10-day');
      if (chk.ok && shortReaction(save, teamId, p, '10-day').willing && signShort(save, teamId, p.id, chk, { batch: true })) { out.signed.push({ playerId: p.id, teamId: teamId, kind: '10-day' }); return; }
    }
    if (!useful || r.next() >= 0.5 || roster(save, teamId).length >= rosterMax(save)) return;
    var dm = demand(save, p, null), years = p.age <= 27 && r.next() < 0.6 ? 2 : 1;
    var gt = years === 2 ? { kind: 'none', pct: 0 } : { kind: 'full', pct: 1 };     // this season is past its guarantee date
    if (!canSign(save, teamId, p.id, dm.minimum, years).ok) return;
    if (!evaluate(save, teamId, p, dm.minimum, years, dm, null, null, null, gt).accepted) return;
    if (sign(save, teamId, p.id, dm.minimum, years, { guarantee: gt, date: date, batch: true, eventKey: 'fa-signing:' + save.calendar.seasonYear + ':' + p.id + ':' + teamId + ':after10' }))
      out.signed.push({ playerId: p.id, teamId: teamId, kind: 'standard' });
  }

  /**
   * Daily (HDGameSim.advanceDay, before the CPU's moves; own seeded streams): hardship
   * approvals re-checked; 10-day deals whose term is over (the 10 days have passed and the
   * team has played its games, or the regular season is over) end and the player returns
   * to the pool (stats, history and transactions stay); CPU teams decide on theirs; notices
   * for the user (a deal ending tomorrow, second 10-day eligibility, the limit, guarantee
   * dates within a week, hardship approved / ended). opts.force ends every 10-day deal
   * (the rollover). -> { expired: [{ playerId, teamId }], signed: [...] }
   */
  function processShortTerm(save, date, opts) {
    var d = deps(), out = { expired: [], signed: [] };
    if (!save.contracts || !Array.isArray(save.freeAgents)) return out;
    date = date || save.calendar.currentDate;
    var force = !!(opts && opts.force), T = d.Rules.tenDayTerms(save.league.rules), all = save.contracts.contracts;
    processHardship(save, date);
    Object.keys(all).map(function (id) { return all[id]; }).filter(function (c) { return c.status === 'active' && c.term; }).forEach(function (c) {
      var b = d.Contracts.seasonBounds(save, c.years[0].seasonYear);
      var over = force || (b && d.Season.compareDates(date, b.finale) > 0) ||
        (d.Season.compareDates(date, c.term.end) > 0 && gamesPlayedSince(save, c.teamId, c.term.start) >= c.term.games);
      var p = roster(save, c.teamId).filter(function (q) { return q.id === c.playerId; })[0];
      if (!over) {
        if (p && d.Season.daysBetween(date, c.term.end) <= 1)
          notice(save, c.teamId, 'ten-day-ending:' + c.id, pname(p) + '’s ' + (c.term.kind === 'hardship' ? 'hardship ' : '') + '10-day contract ends ' + d.Season.formatDate(c.term.end, 'medium') + '. Offer a standard contract from Free Agents → Re-sign to keep ' + deps().Personnel.pronoun(p, 'object') + '.', p.id, date);
        return;
      }
      d.Contracts.endTerm(save, c.id, date, 'expired');
      if (!p) return;
      var tid = c.teamId;
      toPool(save, p, '10-day', date);
      p.fa.tenDay = { teamId: tid, kind: c.term.kind, number: c.term.number || null };
      out.expired.push({ playerId: p.id, teamId: tid });
      if (c.term.kind === 'hardship') notice(save, tid, 'ten-day-over:' + c.id, pname(p) + '’s hardship 10-day contract has ended; ' + deps().Personnel.pronoun(p, 'subject') + ' ' + deps().Personnel.verb(p, 'is', 'are') + ' a free agent.', p.id, date);
      else if ((c.term.number || 1) < T.maxPerTeam) notice(save, tid, 'ten-day-over:' + c.id, pname(p) + '’s 10-day contract has ended. ' + deps().Personnel.pronoun(p, 'subject', { cap: true }) + ' ' + deps().Personnel.verb(p, 'is', 'are') + ' eligible for a second 10-day contract or a standard contract.', p.id, date);
      else notice(save, tid, 'ten-day-over:' + c.id, pname(p) + ' has played the maximum of ' + T.maxPerTeam + ' 10-day contracts with your team. Only a standard contract can keep ' + deps().Personnel.pronoun(p, 'object') + '.', p.id, date);
      if (Ctl().ai(save, tid) && !force && save.calendar.phase === 'regular-season') cpuAfterTenDay(save, tid, p, c, date, out);
    });
    // CPU hardship use: only with a real qualifying injury situation (you are told when you qualify)
    // (or a player on maternity leave whose terms allow a temporary replacement)
    if (!force && (injuriesTracked(save) || save.maternity) && save.calendar.phase === 'regular-season') {
      save.teams.forEach(function (t) {
        if (Ctl().frozen(save, t.id)) return;
        if (Ctl().human(save, t.id)) {
          var mineHs = hardshipStatus(save, t.id, date);
          if (mineHs.qualifies && !mineHs.approval) notice(save, t.id, 'hardship-eligible:' + save.calendar.seasonYear + ':' + mineHs.out.slice().sort().join(','),
            mineHs.maternity.length && mineHs.out.length === mineHs.maternity.length
              ? 'Your team qualifies for a temporary roster exception while ' + mineHs.maternity.length + (mineHs.maternity.length > 1 ? ' players are' : ' player is') + ' on maternity leave. Request it from a free agent’s negotiation.'
              : 'Your team qualifies for a hardship exception: ' + mineHs.out.length + ' players are out' + (mineHs.maternity.length ? ' (injuries, illness or maternity leave)' : ' with injuries or illness') + '. Request it from a free agent’s negotiation.', null, date);
          return;
        }
        var hs = hardshipStatus(save, t.id, date);
        if (!hs.qualifies) return;
        if (!hs.approval && !requestHardship(save, t.id, date).approved) return;
        var target = cpuShortTarget(save, t.id, 'hardship'), chk = target && shortCheck(save, t.id, target.id, 'hardship');
        if (chk && chk.ok && signShort(save, t.id, target.id, chk, { batch: true })) out.signed.push({ playerId: target.id, teamId: t.id, kind: 'hardship' });
      });
    }
    // guarantee dates coming up on your contracts (within a week)
    Object.keys(all).forEach(function (id) {
      var c = all[id];
      if (c.status !== 'active' || c.teamId !== save.userTeamId) return;
      c.years.forEach(function (y) {
        if (y.guarantee === 'full' || !y.guaranteeDate || y.optionStatus === 'declined') return;
        var left = d.Season.daysBetween(date, y.guaranteeDate);
        if (left < 0 || left > 7) return;
        var p = (save.players || []).filter(function (q) { return q.id === c.playerId; })[0];
        notice(save, c.teamId, 'gtd-soon:' + c.id + ':' + y.seasonYear, pname(p) + '’s ' + d.Season.label(y.seasonYear) + ' salary (' + (y.guarantee === 'partial' ? 'partially guaranteed' : 'non-guaranteed') +
          ') becomes fully guaranteed on ' + d.Season.formatDate(y.guaranteeDate, 'medium') + '. Release ' + deps().Personnel.pronoun(p, 'object') + ' before then to avoid the rest of it.', c.playerId, date);
      });
    });
    if ((out.expired.length || out.signed.length) && save.morale) d.Morale.ensure(save);
    if (out.expired.length || out.signed.length) save.teams.forEach(function (t) { if (!Ctl().human(save, t.id)) fixLineup(save, t.id, false); });
    return out;
  }

  /* --- lists for the tab -------------------------------------------------------------------- */

  /** Every free agent with what the table shows. */
  function available(save, teamId) {
    return pool(save).filter(function (p) { return !onWaivers(p); }).map(function (p) {
      var line = statLine(save, p), dm = demand(save, p, line), st = status(save, p);
      var chk = canSign(save, teamId, p.id, dm.salary, dm.years, { line: line });
      var money = chk.reason === 'roster-full' ? canSign(save, teamId, p.id, dm.salary, dm.years, { line: line, ignoreRoster: true }) : chk;
      return { player: p, status: st, line: line, demand: dm, role: desiredRole(save, p), affordable: money.ok, check: chk, tenDays: tenDayCount(save, teamId, p.id),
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
      if (!c || c.term) return;                                        // 10-day deals end in season, not at the summer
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

  /**
   * Options for the new season, decided in context (seeded per contract year, so a
   * replay decides the same way).
   * Player option: he opts out when the market would pay him clearly more than the
   * option year (young players and competitors stuck on a losing team lean out; older
   * players value the guaranteed money). Team option (CPU teams): kept when he's worth
   * the money or matters to the rotation, with upside counting for young players; aging,
   * overpaid or tax-straining players get declined. The user's team options are exercised
   * (there is no decision screen for them yet).
   */
  function decideOptions(save, Y, date) {
    var d = deps(), sd = seed(save), out = { exercised: 0, declined: 0 };
    (save.players || []).forEach(function (p) {
      var c = d.Contracts.activeContract(save, p.id);
      if (!c) return;
      c.years.forEach(function (y) {
        if (!y.option || y.optionStatus !== 'pending' || y.seasonYear > Y) return;
        var go = optionDecision(save, c, y, p, sd);
        if (go) { d.Contracts.exerciseOption(save, c.id, y.seasonYear, date); out.exercised++; }
        else { d.Contracts.declineOption(save, c.id, y.seasonYear, date); out.declined++; }
      });
    });
    return out;
  }

  // true = exercise
  function optionDecision(save, c, y, p, sd) {
    var dm = demand(save, p, null), r = deps().R.rng('fa-optdec:' + sd + ':' + c.id + ':' + y.seasonYear);
    var market = dm.salary / Math.max(1, y.salary), noise = (r.next() - 0.5) * 0.3;
    if (y.option === 'player') {
      var lean = (market - 1) * 3 + (p.age <= 26 ? 0.25 : p.age <= 29 ? 0.1 : p.age >= 33 ? -0.6 : -0.25);
      if (p.personality === 'competitor' && appeal(save, c.teamId) < 0.4 && p.overall >= 65) lean += 0.2;
      return lean + noise <= 0.35;                                       // opts out only with a clear gain
    }
    if (Ctl().held(save, c.teamId)) return true;                     // the user's (and a frozen team's) options are kept
    var rank = rankOn(save, c.teamId, p);
    var keep = (market - 1) * 2.5 + (rank <= 5 ? 0.5 : rank <= 8 ? 0.25 : rank <= 11 ? 0 : -0.3);
    if (p.age <= 24 && (p.potential || p.overall) - p.overall >= 6) keep += 0.3;
    if (p.age >= 33) keep -= 0.25;
    if ((deps().Contracts.teamPayroll(save, c.teamId) || 0) > tax(save)) keep -= 0.2;
    return keep + noise > 0;
  }

  /**
   * The structure a CPU team offers: selective, never random, mostly standard.
   * Player option: only to win a player with leverage (a sought-after free agent).
   * Team option: uncertain prospects, aging veterans, short-term depth, teams near the tax.
   * Never on minimum or near-minimum deals, never on 1-year deals. -> 'player' | 'team' | null
   */
  function cpuStructure(save, teamId, p, dm, terms) {
    if (terms.years < 2 || terms.salary <= dm.minimum * 1.15) return null;
    var FR = deps().FinRules, R0 = save.league.rules;
    var r = deps().R.rng('fa-cpuopt:' + seed(save) + ':' + save.calendar.seasonYear + ':' + teamId + ':' + p.id);
    var lev = leverage(save, p, dm), a = r.next();
    if (lev >= 0.6) return a < 0.35 && FR.optionAllowed(R0, 'player') ? 'player' : null;
    var list = roster(save, teamId).filter(function (q) { return q.id !== p.id; }).map(function (q) { return q.overall; }).sort(function (x, z) { return z - x; });
    var why = 0;
    if (p.age <= 23 && (p.potential || p.overall) - p.overall >= 6) why++;
    if (p.age >= 31) why++;
    if (list.length >= 9 && p.overall < list[8]) why++;
    if ((deps().Contracts.teamPayroll(save, teamId) || 0) + terms.salary > tax(save) * 0.95) why++;
    return why && a < 0.2 + 0.12 * why && FR.optionAllowed(R0, 'team') ? 'team' : null;
  }

  /**
   * The guarantee a CPU team offers. Fully guaranteed for anyone with real leverage or a
   * place in its top 8; a partial or no guarantee is considered for a fringe player (would
   * rank outside its top 10), a raw prospect, an unproven player (≤1 season), a veteran with
   * a thin market (33+) or a player well past his peak (regression risk), more likely the
   * more of those apply; seeded per team and player. -> { kind, pct }
   */
  function cpuGuarantee(save, teamId, p, dm, terms) {
    var lev = leverage(save, p, dm);
    if (lev >= 0.45) return { kind: 'full', pct: 1 };
    var ahead = roster(save, teamId).filter(function (q) { return q.id !== p.id && q.overall > p.overall; }).length;
    if (ahead < 8) return { kind: 'full', pct: 1 };
    var why = 0;
    if (ahead >= 10) why++;                                                      // fringe / uncertain roster fit
    if (p.age <= 22 && (p.potential || p.overall) - p.overall >= 5 && lev < 0.35) why++;   // developmental prospect
    if ((p.experience || 0) <= 1) why++;                                         // unproven
    if (p.age >= 33 && lev < 0.35) why++;                                        // aging, thin market
    if (p.age >= 31 && (p.potential || p.overall) < p.overall) why++;            // regression concern
    if (!why) return { kind: 'full', pct: 1 };
    var r = deps().R.rng('fa-cpugtd:' + seed(save) + ':' + save.calendar.seasonYear + ':' + teamId + ':' + p.id), a = r.next();
    if (a >= 0.3 + 0.15 * why) return { kind: 'full', pct: 1 };
    return terms.salary <= dm.minimum * 1.15 && r.next() < 0.6 ? { kind: 'none', pct: 0 } : { kind: 'partial', pct: [0.25, 0.5, 0.75][r.int(0, 2)] };
  }

  // A CPU offer through the player's own decision: the structure stays only if he'd sign it
  // (a team option he balks at is paid for within the cap room, or dropped; a guarantee he
  // balks at is raised to 50%, then to a full guarantee).
  function cpuTerms(save, teamId, p, dm, terms, room) {
    var base = cpuOptionTerms(save, teamId, p, dm, terms, room);
    var gt = cpuGuarantee(save, teamId, p, dm, terms), tries = gt.kind === 'full' ? [] : gt.kind === 'none' ? [gt, { kind: 'partial', pct: 0.5 }] : [gt];
    tries = tries.filter(function (g) { return !guaranteeProblem(save, g); });   // only guarantee types the league allows
    for (var i = 0; i < tries.length; i++) {
      if (evaluate(save, teamId, p, base.salary, base.years, dm, null, null, base.option, tries[i]).accepted) return Object.assign(base, { guarantee: tries[i] });
    }
    return Object.assign(base, { guarantee: { kind: 'full', pct: 1 } });
  }
  function cpuOptionTerms(save, teamId, p, dm, terms, room) {
    var opt = cpuStructure(save, teamId, p, dm, terms);
    if (!opt) return { salary: terms.salary, years: terms.years, option: null };
    var ev = evaluate(save, teamId, p, terms.salary, terms.years, dm, null, null, opt);
    if (ev.accepted) return { salary: terms.salary, years: terms.years, option: opt };
    var need = Math.ceil(ev.floor / 10000) * 10000;
    if (!ev.option.refuse && need <= dm.maximum && need - terms.salary <= room) return { salary: need, years: terms.years, option: opt };
    return { salary: terms.salary, years: terms.years, option: null };
  }

  /**
   * Runs at the season rollover, after the calendar moved to season Y and
   * players aged, before the new season's stats. Replaces the old
   * "everyone re-signs" stand-in for CPU teams.
   */
  /** CPU teams over the roster maximum release their least valuable players. -> [playerId] */
  function trimRosters(save, Y, date) {
    var d = deps(), max = rosterMax(save), out = [];
    (save.teams || []).forEach(function (t) {
      if (Ctl().held(save, t.id)) return;
      var guard = 0;
      while (roster(save, t.id).length > max && guard++ < 10) {
        var list = roster(save, t.id).map(function (p) {
          var c = d.Contracts.activeContract(save, p.id), owed = c ? d.Contracts.remainingGuaranteed(c, Y) : 0;
          return { p: p, v: p.overall + (p.age <= 23 ? 0.3 * (p.potential - p.overall) : 0) - owed / 5e6 * 0.5 };
        }).sort(function (a, b) { return a.v - b.v; });
        if (!release(save, t.id, list[0].p.id, { date: date }).released) break;
        out.push(list[0].p.id);
      }
    });
    return out;
  }

  function offseason(save, Y, date) {
    var d = deps(), sd = seed(save), C = cap(save);
    store(save);
    var out = { options: null, resigned: 0, released: 0, signed: 0, retired: 0, generated: 0, waivers: processWaivers(save, null, true), sheets: processSheets(save, null, true),
      shortTerm: processShortTerm(save, date, { force: true }) };   // any 10-day deal still open ends with the season
    var before = pool(save).slice(), changed = {};
    out.options = decideOptions(save, Y, date);
    d.Contracts.onNewSeason(save, Y, date);
    // Expired deals
    save.players.slice().forEach(function (p) {
      if (!p.teamId || d.Contracts.activeContract(save, p.id)) return;
      if (Ctl().held(save, p.teamId)) {
        // the user's players (and a frozen team's) who weren't extended reach free agency; his team keeps their Bird
        // rights there (and RFA rights for a rookie-scale deal), so he can still sign them over the cap
        toPool(save, p, 'expired', date); out.released++; out.userExpired = (out.userExpired || 0) + 1;
        return;
      }
      var r = d.R.rng('fa-keep:' + sd + ':' + Y + ':' + p.id);
      var rank = rankOn(save, p.teamId, p), rfa = d.Rules.freeAgencyStatus(d.Contracts.latestContract(save, p.id)) === 'RFA';
      var keep = rank <= 5 ? 0.85 : rank <= 8 ? 0.7 : rank <= 11 ? 0.45 : 0.2;
      if (rfa) keep = Math.max(keep, p.potential >= 70 ? 0.9 : 0.6);
      if (p.age >= 33) keep *= 0.7;
      var dm = demand(save, p, null);
      // CPU MONEY: a team in the red keeps only its top three above the minimum; a tight one won't pay into the tax
      var money = cpuMoney(save, p.teamId), aboveMin = dm.salary > dm.minimum * 1.15;
      if ((d.Contracts.teamPayroll(save, p.teamId) || 0) + dm.salary > tax(save)) keep *= money === 'ok' ? 0.6 : 0.25;
      if (money === 'red' && aboveMin && rank > 3) keep *= 0.25;
      // the cap rules must allow it (Bird rights, or room under a hard cap): otherwise he walks
      if (r.chance(keep) && fit(save, d.Contracts.teamPayroll(save, p.teamId) || 0, dm.salary, { own: true }).ok) {
        var ct = cpuTerms(save, p.teamId, p, dm, { salary: dm.salary, years: dm.years }, Math.max(0, tax(save) - (d.Contracts.teamPayroll(save, p.teamId) || 0) - dm.salary));
        var s2 = salaries(save, p, ct.salary, ct.years, ct.option), o2 = null;
        if (s2.option) { o2 = {}; o2[ct.years - 1] = s2.option; }
        if (d.Contracts.sign(save, p.id, s2.salaries, { teamId: p.teamId, date: date, startSeason: Y, type: s2.type, options: o2, guarantee: ct.guarantee, eventKey: 're-sign:' + Y + ':' + p.id })) out.resigned++;
      } else { changed[p.teamId] = true; toPool(save, p, 'expired', date); out.released++; }
    });
    // A summer older (pool players who were already unsigned; rostered players aged with the league)
    before.forEach(function (p) { if (p.birthDate && d.Season.ageOn) p.age = d.Season.ageOn(p.birthDate, save.calendar.currentDate); else p.age++; });
    // Retirement is decided at the season's end (scripts/retirement.js), free agents included
    // A draft class can push a CPU roster over the maximum: the least valuable players (cheapest
    // guarantees first) are released, and those waivers settle at once (summer moves, before the refill)
    var cut = trimRosters(save, Y, date);
    if (cut.length) out.trimmed = cut;
    function settleWaivers() {
      for (var wr = 0; wr < 5 && waiverList(save).length; wr++) {        // a claim can cut someone in turn
        var w2 = processWaivers(save, null, true);
        out.waivers.claimed = out.waivers.claimed.concat(w2.claimed); out.waivers.cleared = out.waivers.cleared.concat(w2.cleared);
      }
    }
    settleWaivers();
    // Controlled top-up: only below the floor
    var floor = Math.round(save.teams.length * CONFIG.poolFloorPerTeam);
    if (pool(save).length < floor) { var add = generate(save, floor - pool(save).length, 'supplemental'); save.freeAgents = save.freeAgents.concat(add); out.generated += add.length; }
    // CPU teams refill to the roster size: best player they can sign at his ask (cap room) or at the minimum
    var order = d.R.rng('fa-order:' + sd + ':' + Y).shuffle(save.teams.filter(function (t) { return Ctl().ai(save, t.id); }).map(function (t) { return t.id; }));
    for (var round = 0; round < rosterMax(save); round++) {
      order.forEach(function (tid) {
        var held = sheetLoad(save, tid);
        if (roster(save, tid).length + held.count >= rosterMax(save)) return;
        var best = null;
        pool(save).forEach(function (p) {
          if (sheetOf(p)) return;
          var dm = demand(save, p, null), st = status(save, p), sheet = st.type === 'RFA' && st.rightsTeamId !== tid;
          var pay = (d.Contracts.teamPayroll(save, tid) || 0) + held.salary, room = cpuLine(save, tid) - pay;
          // another team's RFA: an offer sheet, with cap room only
          var terms = cpuPayable(save, pay, dm, sheet, tid);
          if (!terms) return;
          var value = p.overall + (p.age <= 23 ? 0.3 * (p.potential - p.overall) : 0);
          if (!best || value > best.value) best = { p: p, terms: terms, value: value, dm: dm, room: room, sheet: sheet };
        });
        if (!best) return;
        if (best.sheet) {
          var ts = cpuTender(save, tid, best.p, best.terms.salary, best.terms.years, date);
          (out.sheetsTendered = out.sheetsTendered || []).push(ts);
          if (ts.signed) { out.signed++; changed[ts.teamId] = true; }
          return;
        }
        var ct = cpuTerms(save, tid, best.p, best.dm, best.terms, Math.max(0, best.room - best.terms.salary));
        if (sign(save, tid, best.p.id, ct.salary, ct.years, { option: ct.option, guarantee: ct.guarantee, date: date, startSeason: Y, batch: true, eventKey: 'fa-signing:' + Y + ':' + best.p.id + ':' + tid })) { out.signed++; changed[tid] = true; }
      });
    }
    // a CPU team matching an offer sheet on a full roster cuts someone (settleSheet): those waivers settle now too
    settleWaivers();
    // The user's roster never starts a season short-handed: below the floor (expiring deals
    // nobody extended), the best available players are signed to 1-year minimum deals
    // (a frozen franchise too: the user controls it, its GM signs no one else)
    out.userSigned = [];
    save.teams.filter(function (t) { return Ctl().held(save, t.id); }).map(function (t) { return t.id; }).forEach(function (uid) {
    while (uid && roster(save, uid).length < CONFIG.userRosterFloor) {
      var pickP = pool(save).filter(function (p) { var st = status(save, p); return !onWaivers(p) && !sheetOf(p) && (st.type !== 'RFA' || st.rightsTeamId === uid); })
        .sort(function (a, b) { return b.overall - a.overall; })[0];
      if (!pickP) { var gen = generate(save, 1, 'supplemental'); save.freeAgents = save.freeAgents.concat(gen); out.generated += gen.length; pickP = gen[0]; }
      var mn = d.Rules.minimumFor(pickP.experience || 0, C, save.league.rules);
      if (!sign(save, uid, pickP.id, mn, 1, { date: date, startSeason: Y, batch: true, eventKey: 'fa-floor:' + Y + ':' + pickP.id })) break;
      if (uid === save.userTeamId) out.userSigned.push(pickP.id);
      changed[uid] = true;
    }
    });
    // A team the pool couldn't fill gets generated players at the minimum (never below the roster size)
    order.forEach(function (tid) {
      var need = rosterMax(save) - roster(save, tid).length - sheetLoad(save, tid).count;
      if (need <= 0) return;
      var add = generate(save, need, 'supplemental');
      save.freeAgents = save.freeAgents.concat(add); out.generated += add.length;
      add.forEach(function (p) {
        var m = d.Rules.minimumFor(p.experience || 0, C, save.league.rules);
        // a hard cap: only what fits, except to keep CONFIG.hardCapRosterFloor players (a playable roster)
        if (roster(save, tid).length >= CONFIG.hardCapRosterFloor && !fit(save, (d.Contracts.teamPayroll(save, tid) || 0) + sheetLoad(save, tid).salary, m, { minimum: true }).ok) return;
        if (sign(save, tid, p.id, m, 1, { date: date, startSeason: Y, batch: true })) { out.signed++; changed[tid] = true; }
      });
    });
    save.teams.forEach(function (t) { fixLineup(save, t.id, Ctl().ai(save, t.id) && !!changed[t.id]); });
    if (save.morale) d.Morale.ensure(save);
    // RFA rights and talks from last season are over; promises end with the deal they came with
    store(save).talks = {};
    save.players.forEach(function (p) { if (p.promise && (p.promise.until < Y || p.promise.teamId !== p.teamId)) delete p.promise; });
    // what each unsigned player wants this season (rosters are set now)
    pool(save).forEach(function (p) { storeRole(save, p); });
    return out;
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, ensure: ensure, generate: generate, status: status, statLine: statLine, demand: demand,
    overview: overview, canSign: canSign, affordable: affordable, evaluate: evaluate, offer: offer, salaries: salaries, sign: sign, release: release, trimRosters: trimRosters,
    available: available, upcoming: upcoming, ROLE_LADDER: ROLE_LADDER, roleLabel: roleLabel, desiredRole: desiredRole,
    cpuMoney: cpuMoney, cpuLine: cpuLine, roleReaction: roleReaction, roleFit: roleFit, expiring: expiring, extensionCheck: extensionCheck, extensionOffer: extensionOffer,
    extensionSalaries: extensionSalaries, extensionDemand: extensionDemand, optionProblem: optionProblem, guaranteeProblem: guaranteeProblem, contractYearLimit: contractYearLimit, optionReaction: optionReaction, leverage: leverage,
    agentFor: agentFor, agents: agents, agentOpening: agentOpening, agentRoleLine: agentRoleLine, agentOptionLine: agentOptionLine, cpuStructure: cpuStructure,
    waiverList: waiverList, claimCheck: claimCheck, placeClaim: placeClaim, waiverOrder: waiverOrder, processWaivers: processWaivers,
    guaranteeTerms: guaranteeTerms, guaranteeReaction: guaranteeReaction, agentGuaranteeLine: agentGuaranteeLine, cpuGuarantee: cpuGuarantee,
    termFor: termFor, tenDayCount: tenDayCount, shortCheck: shortCheck, shortReaction: shortReaction, shortOffer: shortOffer, signShort: signShort,
    shortTerm: shortTerm, convertCheck: convertCheck, convertOffer: convertOffer, processShortTerm: processShortTerm,
    injuriesTracked: injuriesTracked, hardshipRules: hardshipRules, seasonGames: seasonGames, gamesMissed: gamesMissed, hardshipStatus: hardshipStatus, requestHardship: requestHardship,
    buyoutTerms: buyoutTerms, buyout: buyout, cpuMoves: cpuMoves, sheets: sheets, sheetDecisions: sheetDecisions, respondSheet: respondSheet, processSheets: processSheets, cpuMatches: cpuMatches, sheetLoad: sheetLoad, decideOptions: decideOptions, offseason: offseason, marketFactor: marketFactor
  };
});
