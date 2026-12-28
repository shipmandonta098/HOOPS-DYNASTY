/* ==========================================================================
   HOOPS DYNASTY — league expansion (model: no DOM)
   New franchises joining an existing dynasty: creating and customizing them,
   league approval (the user's decision, never a random one), the league's
   expansion rules, the expansion timeline and its permanent record.
   Teams, players, contracts, the draft, the schedule and news stay with their
   own modules; this one only decides who is coming, when, and under which
   rules.

   Stored in the save:
     save.expansion = { version, nextId,
       franchises: [Franchise],          in creation order (canceled ones kept, marked)
       drafts: { [S]: Draft },            each expansion offseason (S = the inaugural season)
       realign: { [S]: { divisions: { teamId: divisionId }, by: 'suggested'|'user', date, applied?, moves? } },
                                          a planned realignment for season S (applied at the rollover into S)
       history: [{ season, date, franchiseIds, selections, shortfall }] }   completed expansion drafts
     Franchise = {
       id,                 permanent franchise id 'xp-<n>' (also its team id once it joins)
       source,             expansion-catalog id it started from, or null (custom)
       team,               HDTeams editable team: city, name, abbreviation, division (→ conference),
                           population (→ market size), arenaName, arenaCapacity, logo, secondaryLogo,
                           colors{primary,secondary,tertiary}
       region,             state, province or country ('' when not given)
       inaugural,          start year of its first season (2027 = 2027–28)
       status,             'draft' (being set up) | 'approved' (incoming) | 'canceled' | 'joined'
       created, approved, canceled,      in-game dates (null until they happen)
       joined,             the day it joined the league (the expansion draft's day)
       announced,          the approval announcement has been shown
       userControl         the user takes control of it on its expansion-draft day (setControl)
     }
     Draft = { season, status: 'protection' | 'ready' | 'in-progress' | 'complete',
       finalsEnd, opened (protection period), date (expansion draft), frozen, started, completed,
       rules: { protect, maxLoss, picks, order, rookie },       the league rules when it opened (frozen)
       teams: [franchise id],             selection order of round 1 (seeded coin)
       lists: { teamId: { ids: [playerId], confirmed, by: 'cpu'|'suggested'|'user', date, auto? } },
         (only a 'human' team (HDControl) gets an open 'suggested' list; a delegated user
         team's list is made by its staff, and its expansion picks by the AI)
       pool: [{ playerId, teamId }] | null,                  exposed players, fixed on draft day
       order: [franchise id] | null,      every selection's team (alternate or snake)
       selections: [{ overall, round, pick, teamId, playerId, fromTeamId, name, position, age, ovr, pot,
                      salary, years, contractId, date, auto }],
       losses: { teamId: n }, shortfall,
       control: { franchiseId, from, date } | null }   the user taking over a new franchise (date: the switch)

   The expansion offseason (process, daily from HDGameSim.advanceDay; completeForRollover):
     · protection opens the day after the Finals: CPU lists are submitted at once (suggest);
       the user gets the same suggestion to edit and confirm (setProtected / confirmProtected).
       Trades are frozen (tradeFreeze → HDTrades.tradeWindow) until the expansion draft ends.
     · draft day (CONFIG.protectionDays later, always before rookie draft night): lists freeze
       (an unconfirmed user list is used as it stands), the new franchises join the league
       (HDDynasty.addTeam: conference, division, owner, standings, coaches, finances, picks, staff)
       and the pool and order are fixed. The draft starts by hand (start) and is simulated pick by
       pick (simNext / simRemaining); advancing past its day holds the rest automatically.
     · a selection moves the player and his contract unchanged (salary, years, options,
       guarantees, rights; c.teamId), keeps his original draft record, logs an 'expansion-draft'
       transaction and a news story (key expansion-pick:S:n); no team loses more than maxLoss.
       If the exposed players run out, the shortfall is recorded and reported, never filled.
     · then the lottery (HDDraft: blocksLottery / lotteryDay), with the new franchises outside it
       and placed by expansionRookie (rookieSlot), the rookie draft, free agency (CPU rosters
       refill to the roster size) and the new season (HDGameSim.startNextSeason processes a
       pending expansion first).
   Franchise control (setControl, until the protection period opens): the user stays (CPU GMs make
   the selections) or takes over one incoming franchise. Then the team being left gets its staff's
   protected list (the user never exposes players to their own new team), and on draft day, once the
   new teams join, HDGMOffice.takeExpansion moves the user (a CPU GM runs the old team; career
   history, reviews and standing are kept) and the user makes that franchise's selections.

   League structure (structure / suggestRealignment / setRealignment / applyRealignment):
     · season S's league = today's teams + the franchises joining by then, with the planned moves;
       checks: HDSchedule.validateConfig (an odd number of teams can't play an odd season length;
       the season must fit the calendar), each conference large enough for the playoff format, no
       empty division (in a conference that uses divisions), and a warning when conferences (or divisions within one) are more than a
       team apart. League Rules refuse an odd season length for an odd (projected) league, and
       HDGameSim.startNextSeason holds the rollover while a blocking issue remains (seasonBlockers).
     · the suggestion evens conferences, then divisions, on top of the planned moves; the team
       that moves is the one whose home (HDGeo) is nearest the receiving group.
     · a team's place is a slot: its division id, or 'none:<conference>' for a team with no division
       (slotOf / placement). A conference whose teams have no divisions gets no division checks or
       moves, and a team moved into it has no division either.
     · the plan takes effect at the rollover into S, before S's schedule is generated; completed
       seasons keep their own alignment (each season's schedule stores its teams' conference and
       division). Between seasons a single team can still move in Team Management.

   CPU decisions (no Math.random; seeded streams per save):
     · protection (keepScore): current ability, upside weighed by age, decline after 29, the
       contract (an overpaid deal can be exposed; an expiring one matters less for a veteran,
       hardly for a young core player) and the team's direction (HDTrades.direction:
       rebuilding teams keep youth, contenders their rotation), with a little positional balance.
     · selection (pickScore): ability and age-weighted upside, contract value and length,
       positions still empty on the new roster, the payroll against the cap, and ±1 of noise.

   Timeline (inaugural season S, expansion year S, the summer before it):
     the regular season and playoffs of season S−1 finish → the protection
     period opens the day after the Finals → existing franchises finalize their
     protected lists → the expansion draft (CONFIG.protectionDays later) → the
     draft lottery (moved after the expansion draft in an expansion year) →
     the rookie draft → free agency → season S. Ordinary years keep the
     ordinary calendar. A franchise can be approved for season S only while the
     lottery of draft S hasn't been held (earliestInaugural).

   League rules (save.league.rules, HDDynasty.validateRules; Settings → League Rules):
     expansionProtect  players each existing franchise may protect (default 8)
     expansionMaxLoss  players any one franchise can lose in an expansion draft (default 1)
     expansionPicks    expansion-draft selections per new franchise (default 12)
     expansionOrder    'alternate' | 'snake' between several new franchises
     expansionRookie   rookie-draft placement of a new franchise's first pick in its first
                       draft: 'after-lottery' (right after the drawn picks, default) |
                       'first-non-lottery' (after every lottery team) | 'last'
     expansionPerYear  franchises that can join in one offseason (default 2)
   The league never grows past HDTeams.LIMITS.maxTeams.

   Eligibility (eligible): a player on an existing roster under an active
   contract with that team. The expansion draft comes before the offseason, and
   the game resolves options, expirations, re-signing (Bird) rights and
   restricted free agency at the rollover for whichever team holds the
   contract, so a selected player's expiring deal, pending option or
   restricted rights move with him. Excluded: 10-day contracts (no rights to
   transfer), players on waivers or unsigned, prospects, retired players
   (none of them are on a roster). feasibility() checks that the rules can
   produce every required selection.

     HDExpansion.ensure(save) / isValid(store)
     HDExpansion.rules(save)                       -> the expansion rules in force
     HDExpansion.create(save, { source? })         -> { ok, franchise, errors }   (status 'draft')
     HDExpansion.update(save, id, team, details)   -> { ok, errors, changed }      details: { region, inaugural }
     HDExpansion.approve(save, id)                 -> { ok, errors, announcement }
     HDExpansion.cancel(save, id)                  -> { ok, removed | canceled }
     HDExpansion.markAnnounced(save, id)
     HDExpansion.announcement(save, id)            -> the pop-up's facts
     HDExpansion.overview(save)                    -> counts, incoming franchises, status, timeline
     HDExpansion.timeline(save, S)                 -> what has happened / is scheduled for season S's expansion
     HDExpansion.earliestInaugural(save) / inauguralOptions(save)
     HDExpansion.eligible(save, player, S) / feasibility(save, S, extra)
     HDExpansion.locked(save, franchise)           -> true once processing has begun
     HDExpansion.process(save, date) / completeForRollover(save)
     HDExpansion.draftOf(save, S) / draftView(save, S) / processingSeason(save)
     HDExpansion.suggest(save, teamId, S, n) / setProtected(save, ids) / confirmProtected(save)
     HDExpansion.protectionTable(save) / protectionWarnings(save)
     HDExpansion.start(save) / current(save, S) / available(save, S) / select(save, playerId, opts)
     HDExpansion.simNext(save, opts) / simRemaining(save, opts) / finish(save, S)
     HDExpansion.joiningIds(save, D) / blocksLottery(save, D) / lotteryDay(save, D) / rookieSlot(...)
     HDExpansion.tradeFreeze(save)
     HDExpansion.setControl(save, id, on) / controlView(save, S)
     HDExpansion.projectedTeams(save, S, withPlan) / structure(save, S) / seasonBlockers(save, S) / realignSeasons(save)
     HDExpansion.suggestRealignment(save, S) / setRealignment(save, S, divisions|null, by) / applyRealignment(save, S)
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      Teams: require('./teams.js'), F: require('../data/franchises.js'), Season: require('./season.js'),
      Contracts: require('./contracts.js'), News: require('./news.js'), R: require('./random.js'), Dynasty: require('./dynasty.js'),
      Trades: require('./trades.js'), Tx: require('./transactions.js'), Roster: require('./roster.js'), Morale: require('./morale.js'),
      Rotations: require('./rotations.js'), Identity: require('./player-identity.js'), GMO: require('./gm-office.js'), Schedule: require('./schedule.js'),
      Geo: require('../data/geo.js')
    } : {
      Teams: root.HDTeams, F: root.HDFranchises, Season: root.HDSeason, Contracts: root.HDContracts, News: root.HDNews, R: root.HDRandom,
      Dynasty: root.HDDynasty, Trades: root.HDTrades, Tx: root.HDTransactions, Roster: root.HDRoster, Morale: root.HDMorale,
      Rotations: root.HDRotations, Identity: root.HDPlayerIdentity, GMO: root.HDGMOffice, Schedule: root.HDSchedule, Geo: root.HDGeo
    };
  });
  if (node) module.exports = api;
  else root.HDExpansion = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var CONFIG = {
    protectionDays: 3,            // the protection period: Finals end + 1 … expansion draft
    inauguralChoices: 5,          // seasons offered for the inaugural season
    regionMax: 40
  };
  // League-rule defaults (HDDynasty.DEFAULT_RULES carries the same values; RULE_OPTIONS the ranges)
  var DEFAULTS = { expansionProtect: 8, expansionMaxLoss: 1, expansionPicks: 12, expansionOrder: 'alternate', expansionRookie: 'after-lottery', expansionPerYear: 2 };
  var OPTIONS = {
    expansionProtect: { min: 4, max: 13 },
    expansionMaxLoss: { min: 1, max: 3 },
    expansionPicks: { min: 6, max: 15 },
    expansionOrder: {
      'alternate': { label: 'Alternating', detail: 'New franchises take turns in the same order every round.' },
      'snake': { label: 'Snake', detail: 'The order reverses every round.' }
    },
    expansionRookie: {
      'after-lottery': { label: 'After the lottery picks', detail: 'A new franchise picks right after the drawn lottery selections, outside the weighted lottery.' },
      'first-non-lottery': { label: 'After all lottery teams', detail: 'A new franchise picks after every lottery team and before the playoff teams.' },
      'last': { label: 'Last in each round', detail: 'A new franchise picks after every existing team.' }
    },
    expansionPerYear: { min: 1, max: 4 }
  };

  function cmp(a, b) { return deps().Season.compareDates(a, b); }
  function today(save) { return save.calendar.currentDate; }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function label(Y) { return deps().Season.label(Y); }

  /* --- store ------------------------------------------------------------------------------------ */

  function ensure(save) {
    var x = save.expansion;
    if (!x || typeof x !== 'object') x = save.expansion = {};
    if (x.version !== VERSION) x.version = VERSION;
    if (!Number.isInteger(x.nextId) || x.nextId < 1) x.nextId = 1;
    if (!Array.isArray(x.franchises)) x.franchises = [];
    if (!Array.isArray(x.history)) x.history = [];
    if (!x.drafts || typeof x.drafts !== 'object' || Array.isArray(x.drafts)) x.drafts = {};
    if (!x.realign || typeof x.realign !== 'object' || Array.isArray(x.realign)) x.realign = {};
    return x;
  }
  var STATUSES = ['draft', 'approved', 'canceled', 'joined'];
  var DRAFT_STATUSES = ['protection', 'ready', 'in-progress', 'complete'];
  function isValid(x) {
    if (!x || typeof x !== 'object' || !Array.isArray(x.franchises) || !Array.isArray(x.history) || !Number.isInteger(x.nextId)) return false;
    if (x.drafts != null && (typeof x.drafts !== 'object' || Object.keys(x.drafts).some(function (k) {
      var d = x.drafts[k];
      return !d || DRAFT_STATUSES.indexOf(d.status) === -1 || !Array.isArray(d.teams) || !Array.isArray(d.selections) || !d.lists || typeof d.lists !== 'object';
    }))) return false;
    if (x.realign != null && (typeof x.realign !== 'object' || Object.keys(x.realign).some(function (k) { var a = x.realign[k]; return !a || !a.divisions || typeof a.divisions !== 'object'; }))) return false;
    var ids = {};
    return x.franchises.every(function (f) {
      if (!f || typeof f.id !== 'string' || ids[f.id] || STATUSES.indexOf(f.status) === -1 || !Number.isInteger(f.inaugural) || !f.team || typeof f.team !== 'object') return false;
      ids[f.id] = true;
      return true;
    });
  }
  function store(save) { return ensure(save); }
  function byId(save, id) { return store(save).franchises.filter(function (f) { return f.id === id; })[0] || null; }
  function active(save) { return store(save).franchises.filter(function (f) { return f.status === 'draft' || f.status === 'approved'; }); }
  function incoming(save) { return store(save).franchises.filter(function (f) { return f.status === 'approved'; }); }

  /* --- rules ------------------------------------------------------------------------------------ */

  function rules(save) {
    var r = (save.league && save.league.rules) || {}, out = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      var v = r[k], o = OPTIONS[k];
      if (o.min != null) out[k] = Number.isInteger(v) && v >= o.min && v <= o.max ? v : DEFAULTS[k];
      else out[k] = Object.prototype.hasOwnProperty.call(o, v) ? v : DEFAULTS[k];
    });
    return out;
  }

  /* --- the calendar ----------------------------------------------------------------------------- */

  // The season Y's postseason has a champion: the Finals are over (the date of the deciding game)
  function finalsEnd(save, Y) {
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    if (!s || !s.postseason || !s.postseason.champion) return null;
    var last = null;
    s.games.forEach(function (g) { if (g.phase !== 'regular' && g.phase !== 'preseason' && g.status === 'final' && (!last || cmp(g.date, last) > 0)) last = g.date; });
    return last;
  }
  // Has the lottery of the draft held in the summer before season S been drawn?
  function lotteryHeld(save, S) {
    var y = save.draft && save.draft.years && save.draft.years[S];
    return !!(y && (y.lottery || y.status === 'in-progress' || y.status === 'complete'));
  }
  /** The first inaugural season a franchise approved today can have. */
  function earliestInaugural(save) {
    var Y = save.calendar.seasonYear;
    return lotteryHeld(save, Y + 1) || store(save).drafts[Y + 1] ? Y + 2 : Y + 1;
  }
  function inauguralOptions(save) {
    var e = earliestInaugural(save), out = [];
    for (var i = 0; i < CONFIG.inauguralChoices; i++) out.push(e + i);
    return out;
  }

  /**
   * The expansion of season S (its inaugural season): who joins, and the dates that are
   * known. Before season S−1's Finals end, the protection period and the expansion draft
   * are only described relative to them (no date is invented).
   */
  function timeline(save, S) {
    var Sn = deps().Season, prev = S - 1, dr = store(save).drafts[S], end = dr ? dr.finalsEnd : finalsEnd(save, prev);
    var opens = dr ? dr.opened : end ? Sn.addDays(end, 1) : null;
    var draftDate = dr ? dr.date : opens ? draftDay(save, S, opens) : null;
    return {
      season: S, label: label(S), expansionYear: S,
      franchises: dr ? dr.teams.map(function (id) { return byId(save, id); }).filter(Boolean) : incoming(save).filter(function (f) { return f.inaugural === S; }),
      finalsEnd: end, protectionOpens: opens, expansionDraft: draftDate, status: dr ? dr.status : null,
      when: end ? null : 'after the ' + S + ' Finals'
    };
  }
  // The expansion draft: CONFIG.protectionDays after the protection period opens, and always
  // before the rookie draft's night (the lottery and the rookie draft follow it)
  function draftDay(save, S, opens) {
    var Sn = deps().Season, d = Sn.addDays(opens, CONFIG.protectionDays), night = deps().Trades.draftDate(S);
    if (cmp(d, night) >= 0) d = Sn.addDays(night, -1);
    return cmp(d, opens) < 0 ? opens : d;
  }

  /* --- eligibility and feasibility ------------------------------------------------------------- */

  /** Can this player's contract be exposed in the expansion draft before season S? */
  function eligible(save, p, S) {
    if (!p || !p.teamId || p.retired) return false;
    var K = deps().Contracts, c = K.activeContract(save, p.id);
    if (!c || c.term || c.teamId !== p.teamId) return false;              // no contract, a 10-day deal, or not his team's
    if (p.fa && p.fa.waivers) return false;                                 // on waivers (not a roster player)
    void S;
    return true;
  }
  /**
   * Can the rules produce every selection the incoming franchises need?
   * Supply per existing team = min(max loss, eligible players beyond the protected ones),
   * from today's rosters (the projection before the protection period).
   * @param extra  franchises to count in addition to the approved ones (e.g. one being approved)
   */
  function feasibility(save, S, extra) {
    var r = rules(save), joining = timeline(save, S).franchises.concat(extra || []);
    var need = joining.length * r.expansionPicks, supply = 0, perTeam = {};
    existingTeams(save, S).forEach(function (t) {
      var n = save.players.filter(function (p) { return p.teamId === t.id && eligible(save, p, S); }).length;
      var open = Math.max(0, n - r.expansionProtect);
      perTeam[t.id] = { eligible: n, exposed: open, canLose: Math.min(r.expansionMaxLoss, open) };
      supply += perTeam[t.id].canLose;
    });
    return { ok: need <= supply, need: need, supply: supply, franchises: joining.length, perTeam: perTeam, rules: r };
  }

  /* --- creating and editing --------------------------------------------------------------------- */

  // Every team the new one must not duplicate: the league's teams, then the other active franchises
  function otherTeams(save, exceptId) {
    var T = deps().Teams;
    var league = save.teams.map(function (t) {
      return T.normalize({ id: t.id, franchiseId: t.franchiseId, city: t.city, name: t.name, abbreviation: t.abbreviation, division: t.division,
        population: t.population, arenaName: t.arena ? t.arena.name : '', arenaCapacity: t.arena ? t.arena.capacity : 0, logo: t.logo,
        secondaryLogo: t.secondaryLogo || null, colors: t.colors });
    });
    return league.concat(active(save).filter(function (f) { return f.id !== exceptId; }).map(function (f) { return f.team; }));
  }
  function nextId(save) {
    var x = store(save), used = {};
    save.teams.forEach(function (t) { used[t.id] = true; });
    x.franchises.forEach(function (f) { used[f.id] = true; });
    var id;
    do { id = 'xp-' + x.nextId++; } while (used[id]);
    return id;
  }
  // Name collisions the team validator doesn't cover: the same full name, or the same nickname in the league
  function duplicateErrors(team, others) {
    var T = deps().Teams, e = {};
    var full = T.fullName(team).toLowerCase(), nick = String(team.name).trim().toLowerCase();
    others.forEach(function (o) {
      if (T.fullName(o).toLowerCase() === full) e.name = 'The ' + T.fullName(o) + ' already exist.';
      else if (!e.name && String(o.name).trim().toLowerCase() === nick) e.name = 'The league already has a team called the ' + o.name + '.';
    });
    return e;
  }
  function validate(save, f) {
    var T = deps().Teams, others = otherTeams(save, f.id);
    var errors = T.validateTeam(f.team, others);
    var dup = duplicateErrors(f.team, others);
    Object.keys(dup).forEach(function (k) { if (!errors[k]) errors[k] = dup[k]; });
    if (typeof f.region !== 'string' || f.region.length > CONFIG.regionMax) errors.region = 'State, province or country: at most ' + CONFIG.regionMax + ' characters.';
    if (inauguralOptions(save).indexOf(f.inaugural) === -1 && !(f.status === 'approved' && f.inaugural >= earliestInaugural(save))) errors.inaugural = 'Choose an inaugural season from ' + label(earliestInaugural(save)) + ' on.';
    return errors;
  }

  /**
   * Start a new franchise (status 'draft'): from an expansion-catalog franchise the league
   * doesn't have yet, or a blank custom team.
   */
  function create(save, opts) {
    opts = opts || {};
    var T = deps().Teams, others = otherTeams(save, null), team;
    if (opts.source) {
      var c = T.expansionTeam(opts.source, others);
      if (!c) return { ok: false, errors: { source: 'That franchise isn’t available.' } };
      team = c.team;
    } else {
      // a league with no divisions: the new team has none either (smaller conference)
      var flat = !T.usesDivisions(others), F0 = deps().F;
      var conf = flat ? F0.CONFERENCES.map(function (c) { return { id: c.id, n: others.filter(function (t) { return t.conference === c.id; }).length }; }).sort(function (a, b) { return a.n - b.n; })[0].id : null;
      team = opts.division !== undefined || !flat ? T.newCustomTeam(opts.division === undefined ? 'atlantic' : opts.division, opts.conference) : T.newCustomTeam(null, conf);
      team.abbreviation = T.suggestAbbreviation(team.city, others, team.id);
    }
    var id = nextId(save);
    team.franchiseId = opts.source || id;
    team.id = id;
    var f = { id: id, source: opts.source || null, team: T.normalize(team), region: '', inaugural: earliestInaugural(save), status: 'draft',
      created: today(save), approved: null, canceled: null, announced: false };
    store(save).franchises.push(f);
    return { ok: true, franchise: f, errors: validate(save, f) };
  }

  /** The editing window: until the franchise's protection period opens (PR2 processing). */
  function locked(save, f) {
    if (!f || f.status === 'joined' || f.status === 'canceled') return true;
    if (f.status !== 'approved') return false;
    if (store(save).drafts[f.inaugural]) return true;
    var t = timeline(save, f.inaugural);
    return !!(t.protectionOpens && cmp(today(save), t.protectionOpens) >= 0);
  }

  /**
   * Edit a franchise (draft or approved, before processing begins).
   * @param team     an HDTeams editable team (the form's values)
   * @param details  { region, inaugural }
   */
  function update(save, id, team, details) {
    var f = byId(save, id);
    if (!f) return { ok: false, errors: { id: 'Unknown franchise.' } };
    if (locked(save, f)) return { ok: false, errors: { id: 'The ' + f.team.city + ' expansion is already being processed and can’t be changed.' } };
    var T = deps().Teams, next = clone(f);
    if (team) { next.team = T.normalize(Object.assign({}, team, { id: f.id, franchiseId: f.team.franchiseId })); }
    if (details && details.region != null) next.region = String(details.region).trim();
    if (details && details.inaugural != null) next.inaugural = Number(details.inaugural);
    var errors = validate(save, next);
    if (f.status === 'approved' && next.inaugural !== f.inaugural) {
      var lim = perYearLeft(save, next.inaugural, f.id);
      if (lim < 1) errors.inaugural = 'The league already has ' + rules(save).expansionPerYear + ' franchise' + (rules(save).expansionPerYear === 1 ? '' : 's') + ' joining in ' + label(next.inaugural) + '.';
    }
    if (Object.keys(errors).length) return { ok: false, errors: errors };
    var changed = ['team', 'region', 'inaugural'].filter(function (k) { return JSON.stringify(f[k]) !== JSON.stringify(next[k]); });
    f.team = next.team; f.region = next.region; f.inaugural = next.inaugural;
    return { ok: true, errors: {}, changed: changed };
  }

  function perYearLeft(save, S, exceptId) {
    return rules(save).expansionPerYear - incoming(save).filter(function (f) { return f.inaugural === S && f.id !== exceptId; }).length;
  }
  function projectedSize(save, S) {
    var n = save.teams.length;
    incoming(save).forEach(function (f) { if (S == null || f.inaugural <= S) n++; });
    return n;
  }

  /**
   * League approval (the user's decision). Checks the franchise, the league's limits and the
   * expansion rules, then registers it as an incoming expansion team and publishes the news.
   */
  function approve(save, id) {
    var f = byId(save, id);
    if (!f || f.status !== 'draft') return { ok: false, errors: { id: f ? 'The ' + deps().Teams.fullName(f.team) + ' are already ' + f.status + '.' : 'Unknown franchise.' } };
    var errors = validate(save, f), r = rules(save), T = deps().Teams;
    if (perYearLeft(save, f.inaugural) < 1) errors.inaugural = 'The league allows ' + r.expansionPerYear + ' new franchise' + (r.expansionPerYear === 1 ? '' : 's') + ' per offseason (League Rules), and ' + label(f.inaugural) + ' is full.';
    if (projectedSize(save) + 1 > T.LIMITS.maxTeams) errors.id = 'The league can’t grow past ' + T.LIMITS.maxTeams + ' teams.';
    var fz = feasibility(save, f.inaugural, [f]);
    if (!errors.inaugural && !fz.ok) errors.rules = 'The expansion rules can’t produce ' + fz.need + ' expansion-draft selections: today’s rosters expose ' + fz.supply + ' (' + r.expansionProtect + ' protected, at most ' + r.expansionMaxLoss + ' lost per team). Adjust them in League Rules.';
    if (Object.keys(errors).length) return { ok: false, errors: errors };
    f.status = 'approved';
    f.approved = today(save);
    var a = announcement(save, id);
    // not a refusal (a second franchise can even the league out): the season's schedule check
    var warnings = structure(save, f.inaugural).issues.filter(function (i) { return i.kind === 'schedule'; }).map(function (i) { return i.text; });
    var N = deps().News;
    if (N) N.record(save, { type: 'story', key: 'expansion-approved:' + f.id, importance: 4, data: {
      category: 'franchise', importance: 4, teamIds: [], playerIds: [],
      headline: a.headline, body: a.body,
      details: [a.city + (f.region ? ', ' + f.region : '') + ' · ' + a.conference + ' · ' + a.division, 'Arena: ' + f.team.arenaName + ' (' + Number(f.team.arenaCapacity).toLocaleString('en-US') + ' seats)',
        'Inaugural season: ' + a.inauguralLabel, 'League size: ' + a.sizeFrom + ' → ' + a.sizeTo + ' teams']
    } });
    return { ok: true, errors: {}, announcement: a, warnings: warnings };
  }

  /** Withdraw a franchise: a draft is deleted, an approved one is canceled (kept on record, with news). */
  function cancel(save, id) {
    var f = byId(save, id), x = store(save);
    if (!f || f.status === 'joined' || f.status === 'canceled') return { ok: false, reason: 'not-cancelable' };
    if (locked(save, f)) return { ok: false, reason: 'processing' };
    if (f.status === 'draft') { x.franchises.splice(x.franchises.indexOf(f), 1); return { ok: true, removed: true }; }
    f.status = 'canceled';
    f.canceled = today(save);
    var N = deps().News, name = deps().Teams.fullName(f.team);
    if (N) N.record(save, { type: 'story', key: 'expansion-canceled:' + f.id, importance: 3, data: {
      category: 'franchise', importance: 3, teamIds: [], playerIds: [],
      headline: 'The ' + save.league.name + ' withdraws its approval of the ' + name + '.',
      body: 'The ' + name + ' will not join the league in ' + label(f.inaugural) + '.'
    } });
    return { ok: true, canceled: true };
  }

  function markAnnounced(save, id) { var f = byId(save, id); if (f) f.announced = true; return f; }

  /** The approval announcement's facts (from the franchise and the league as they are now). */
  function announcement(save, id) {
    var f = byId(save, id);
    if (!f) return null;
    var Fr = deps().F, T = deps().Teams, conf = Fr.conference(f.team.conference), div = Fr.division(f.team.division);
    var name = T.fullName(f.team), from = save.teams.length + incoming(save).filter(function (o) { return o.id !== f.id && o.inaugural < f.inaugural; }).length;
    var to = projectedSize(save, f.inaugural) + (f.status === 'approved' ? 0 : 1);
    var seasonLabel = label(f.inaugural);
    return {
      id: f.id, name: name, city: f.team.city, region: f.region, nickname: f.team.name, abbreviation: f.team.abbreviation,
      logo: f.team.logo, colors: f.team.colors, conference: conf ? conf.name : f.team.conference, division: div ? div.name : f.team.division,
      inaugural: f.inaugural, inauguralLabel: seasonLabel, sizeFrom: from, sizeTo: to,
      headline: 'The ' + name + ' are joining the ' + save.league.name + '.',
      body: 'The league has officially approved the addition of the ' + name + '. ' + f.team.city + ' will begin competition during the ' + seasonLabel + ' season in the ' + (conf ? conf.name : 'league') + ', growing the league to ' + to + ' teams.'
    };
  }

  /* --- protection lists ------------------------------------------------------------------------- */

  function draftOf(save, S) { return store(save).drafts[S] || null; }
  function teamById(save, id) { return save.teams.filter(function (t) { return t.id === id; })[0] || null; }
  function playerById(save, id) { return save.players.filter(function (p) { return p.id === id; })[0] || null; }
  function roster(save, teamId) { return save.players.filter(function (p) { return p.teamId === teamId; }); }
  function nameOf(p) { return deps().Identity.fullName(p); }
  // The league's existing franchises in the expansion of season S (the new ones never expose players)
  function existingTeams(save, S) {
    var dr = store(save).drafts[S], skip = {};
    store(save).franchises.forEach(function (f) { if (f.status === 'joined' && (!dr || dr.teams.indexOf(f.id) !== -1 || f.inaugural === S)) skip[f.id] = true; });
    return save.teams.filter(function (t) { return !skip[t.id]; });
  }
  // A player's salary and remaining years from season S on (the season the new franchises play)
  function terms(save, p, S) {
    var K = deps().Contracts, c = K.activeContract(save, p.id), y = c && K.yearFor(c, S);
    return { contract: c, salary: y ? y.salary : 0, years: c ? K.yearsRemaining(c, S) : 0, option: y ? y.option : null };
  }
  // Percentile ranks of overall and next-season salary among a set of players (for contract value)
  function percentiles(save, list, S) {
    var ovr = list.map(function (p) { return p.overall; }).sort(function (a, b) { return a - b; });
    var sal = list.map(function (p) { return terms(save, p, S).salary; }).sort(function (a, b) { return a - b; });
    function pct(arr, v) { var n = 0; while (n < arr.length && arr[n] < v) n++; return arr.length > 1 ? n / (arr.length - 1) : 0.5; }
    return function (p) { return { ovr: pct(ovr, p.overall), sal: pct(sal, terms(save, p, S).salary) }; };
  }
  var DIR_WEIGHTS = {
    contending: { now: 1.1, upside: 0.6, age: 0.7 },
    rebuilding: { now: 0.85, upside: 1.6, age: 1.6 },
    middle: { now: 1, upside: 1, age: 1 }
  };
  /**
   * How much a team wants to keep a player (CPU protection). Not just OVR: current ability,
   * upside (weighed by age), age decline, the contract (an expiring deal is worth less, an
   * overpaid one can be left exposed) and the team's direction (a rebuilding team keeps youth,
   * a contender keeps its rotation).
   */
  function keepScore(save, p, S, dir, pct) {
    var w = DIR_WEIGHTS[dir] || DIR_WEIGHTS.middle, t = terms(save, p, S), age = p.age || 25, q = pct(p);
    var upside = Math.max(0, (p.potential || p.overall) - p.overall) * (age <= 22 ? 0.6 : age <= 25 ? 0.4 : age <= 27 ? 0.15 : 0);
    var decline = age >= 30 ? (age - 29) * 1.2 : 0;
    // an expiring deal: a young core player is kept (his rights let the team re-sign him); a veteran's matters less
    var contract = t.years === 0 ? (age <= 28 ? -1.5 : -6) : (t.years === 1 ? -1.5 : 0) - Math.max(0, q.sal - q.ovr) * 8 + Math.max(0, q.ovr - q.sal) * 3;
    return p.overall * w.now + upside * w.upside - decline * w.age + contract;
  }
  /**
   * The CPU's protected list for a team (also the suggestion offered to the user):
   * the best keepScore first, with a little positional balance (a fourth player at one position
   * gives way to a comparable player elsewhere). -> [playerId]
   */
  function suggest(save, teamId, S, n) {
    var d = deps(), dir = 'middle';
    try { dir = d.Trades.direction(save, teamId); } catch (e) { dir = 'middle'; }
    var pool = roster(save, teamId).filter(function (p) { return eligible(save, p, S); });
    var pct = percentiles(save, save.players.filter(function (p) { return p.teamId && eligible(save, p, S); }), S);
    var scored = pool.map(function (p) { return { p: p, v: keepScore(save, p, S, dir, pct) }; });
    var out = [], byPos = {};
    while (out.length < n && scored.length) {
      scored.sort(function (a, b) { return (b.v - (byPos[b.p.position] >= 3 ? 3 : 0)) - (a.v - (byPos[a.p.position] >= 3 ? 3 : 0)) || (a.p.id < b.p.id ? -1 : 1); });
      var x = scored.shift();
      out.push(x.p.id); byPos[x.p.position] = (byPos[x.p.position] || 0) + 1;
    }
    return out;
  }

  /** The user's protected list during the protection period. ids: up to the rule's number. -> { ok, errors } */
  function setProtected(save, ids) {
    var S = processingSeason(save), dr = S && draftOf(save, S), user = save.userTeamId;
    if (!dr || dr.status !== 'protection') return { ok: false, reason: 'closed', message: 'Protected lists can only be changed during the protection period.' };
    var L = dr.lists[user];
    if (!L) return { ok: false, reason: 'not-participating', message: 'Your team doesn’t take part in this expansion draft.' };
    if (L.confirmed) return { ok: false, reason: 'confirmed', message: 'Your protected list is confirmed and frozen.' };
    var uniq = [];
    (ids || []).forEach(function (id) { if (uniq.indexOf(id) === -1) uniq.push(id); });
    var bad = uniq.filter(function (id) { var p = playerById(save, id); return !p || p.teamId !== user || !eligible(save, p, S); });
    if (bad.length) return { ok: false, reason: 'ineligible', message: 'Only players under contract with your team can be protected.' };
    if (uniq.length > dr.rules.protect) return { ok: false, reason: 'too-many', message: 'You can protect at most ' + dr.rules.protect + ' players.' };
    L.ids = uniq; L.by = 'user'; L.date = today(save);
    return { ok: true };
  }
  /** Freezes the user's list (no more changes). */
  function confirmProtected(save) {
    var S = processingSeason(save), dr = S && draftOf(save, S), L = dr && dr.lists[save.userTeamId];
    if (!dr || dr.status !== 'protection' || !L) return { ok: false, reason: 'closed' };
    if (L.confirmed) return { ok: false, reason: 'confirmed' };
    L.ids = L.ids.filter(function (id) { var p = playerById(save, id); return p && p.teamId === save.userTeamId && eligible(save, p, S); });
    L.confirmed = true; L.date = today(save);
    return { ok: true };
  }
  /** Warnings about the user's list: unused slots, exposed stars / untouchables, who the CPU would take. */
  function protectionWarnings(save) {
    var S = processingSeason(save), dr = S && draftOf(save, S), user = save.userTeamId, L = dr && dr.lists[user];
    if (!L) return [];
    var out = [], prot = {};
    L.ids.forEach(function (id) { prot[id] = true; });
    var exposed = roster(save, user).filter(function (p) { return eligible(save, p, S) && !prot[p.id]; }).sort(function (a, b) { return b.overall - a.overall; });
    var free = dr.rules.protect - L.ids.length;
    if (free > 0 && exposed.length) out.push({ kind: 'slots', text: free + ' protection slot' + (free === 1 ? '' : 's') + ' unused.' });
    var unt = (save.trades && save.trades.untouchable) || [];
    exposed.filter(function (p) { return unt.indexOf(p.id) !== -1; }).forEach(function (p) { out.push({ kind: 'untouchable', playerId: p.id, text: nameOf(p) + ' is on your Untouchables list but isn’t protected here (the two lists are separate).' }); });
    var top = roster(save, user).filter(function (p) { return eligible(save, p, S); }).sort(function (a, b) { return b.overall - a.overall; }).slice(0, 3);
    top.forEach(function (p) { if (!prot[p.id]) out.push({ kind: 'star', playerId: p.id, text: nameOf(p) + ' (' + p.overall + ' OVR), one of your three best players, is exposed.' }); });
    if (exposed.length) out.push({ kind: 'risk', playerId: exposed[0].id, text: 'You can lose at most ' + dr.rules.maxLoss + ' player' + (dr.rules.maxLoss === 1 ? '' : 's') + '. Your best exposed player is ' + nameOf(exposed[0]) + ' (' + exposed[0].overall + ' OVR).' });
    return out;
  }
  /** The user's team in the protection screen: every player with eligibility and protection. */
  function protectionTable(save) {
    var S = processingSeason(save) || earliestUpcoming(save), user = save.userTeamId, dr = S && draftOf(save, S), L = dr && dr.lists[user];
    var prot = {};
    var ids = L ? L.ids : S ? suggest(save, user, S, rules(save).expansionProtect) : [];
    ids.forEach(function (id) { prot[id] = true; });
    var rows = roster(save, user).map(function (p) {
      var ok = S ? eligible(save, p, S) : false, t = S ? terms(save, p, S) : { salary: 0, years: 0 };
      var K = deps().Contracts, c = K.activeContract(save, p.id);
      var why = ok ? null : !c ? 'No contract' : c.term ? '10-day contract' : p.fa && p.fa.waivers ? 'On waivers' : 'Not eligible';
      return { id: p.id, name: nameOf(p), position: p.position, age: p.age, ovr: p.overall, pot: p.potential, salary: t.salary, years: t.years,
        eligible: ok, reason: why, protected: !!prot[p.id] };
    }).sort(function (a, b) { return b.ovr - a.ovr; });
    return { season: S, rows: rows, count: ids.length, limit: dr ? dr.rules.protect : rules(save).expansionProtect,
      confirmed: !!(L && L.confirmed), open: !!(dr && dr.status === 'protection' && L && !L.confirmed), suggested: !L || L.by === 'suggested',
      status: dr ? dr.status : null, participating: !!L || !dr };
  }

  /* --- the expansion offseason ------------------------------------------------------------------ */

  // The season whose expansion is being processed (protection period opened, draft not complete), or null
  function processingSeason(save) {
    var d = store(save).drafts, out = null;
    Object.keys(d).forEach(function (k) { if (d[k].status !== 'complete' && out == null) out = Number(k); });
    return out;
  }
  function earliestUpcoming(save) {
    var list = incoming(save).map(function (f) { return f.inaugural; }).sort(function (a, b) { return a - b; });
    return list.length ? list[0] : null;
  }
  // A seeded random stream for one purpose (never Math.random: replays stay identical)
  function rng(save, key) { return deps().R.rng('expansion:' + deps().R.seedOf(save) + ':' + key); }

  /** Opens the protection period of season S's expansion (the day after the Finals). */
  function openProtection(save, S, date) {
    var x = store(save), t = timeline(save, S), r = rules(save);
    if (x.drafts[S]) return x.drafts[S];
    var opened = t.protectionOpens || date;
    var teams = t.franchises.map(function (f) { return f.id; });
    var coin = rng(save, 'order:' + S);
    teams = coin.shuffle(teams.slice());
    var dr = x.drafts[S] = { season: S, status: 'protection', finalsEnd: t.finalsEnd, opened: opened, date: t.expansionDraft || draftDay(save, S, opened),
      rules: { protect: r.expansionProtect, maxLoss: r.expansionMaxLoss, picks: r.expansionPicks, order: r.expansionOrder, rookie: r.expansionRookie },
      teams: teams, lists: {}, pool: null, order: null, selections: [], losses: {}, started: null, completed: null, shortfall: 0 };
    // the user taking over a new franchise: dropped if the GM has just been fired (the job offers decide)
    var take = controlFor(save, S, teams);
    if (take && deps().GMO && deps().GMO.blocked(save)) { take.userControl = false; take = null; }
    if (take) dr.control = { franchiseId: take.id, from: save.userTeamId, date: null };
    existingTeams(save, S).forEach(function (tm) {
      var ids = suggest(save, tm.id, S, dr.rules.protect);
      // the team the user is leaving gets its list from its staff (the user can't expose players to themselves)
      dr.lists[tm.id] = Ctl().human(save, tm.id) && !take ? { ids: ids, confirmed: false, by: 'suggested', date: null } : { ids: ids, confirmed: true, by: 'cpu', date: opened };
    });
    var names = teams.map(function (id) { return deps().Teams.fullName(byId(save, id).team); });
    news(save, 'expansion-protection:' + S, 3, 'The expansion protection period is open.',
      'Every ' + save.league.name + ' franchise may protect ' + dr.rules.protect + ' players before the expansion draft on ' + deps().Season.formatDate(dr.date, 'medium') + '. ' +
      joinAnd(names) + (names.length === 1 ? ' makes ' : ' make ') + dr.rules.picks + ' selections' + (names.length === 1 ? '' : ' each') + '; no team can lose more than ' + dr.rules.maxLoss + '.', []);
    return dr;
  }

  /**
   * Draft day: lists freeze (an unconfirmed user list keeps its current players, filling empty
   * slots with the suggestion), the new franchises join the league (HDDynasty.addTeam) and the
   * pool of exposed players and the selection order are fixed.
   */
  function freeze(save, S, date) {
    var dr = draftOf(save, S), d = deps();
    if (!dr || dr.status !== 'protection') return dr;
    var user = dr.lists[save.userTeamId];
    if (user && !user.confirmed) {
      var keep = user.ids.filter(function (id) { var p = playerById(save, id); return p && p.teamId === save.userTeamId && eligible(save, p, S); });
      if (user.by === 'suggested') keep = suggest(save, save.userTeamId, S, dr.rules.protect);
      user.ids = keep; user.confirmed = true; user.auto = true; user.date = date;
    }
    // the new franchises join
    dr.teams.forEach(function (id) {
      var f = byId(save, id);
      if (!f || teamById(save, id)) return;
      var team = clone(f.team); team.id = f.id;
      d.Dynasty.addTeam(save, team, { joined: date });
      f.status = 'joined'; f.joined = date;
    });
    // the user takes over a new franchise: a CPU GM runs the old team from today (HDGMOffice.takeExpansion)
    if (dr.control && !dr.control.date && teamById(save, dr.control.franchiseId)) {
      var moved = d.GMO ? d.GMO.takeExpansion(save, dr.control.franchiseId) : { ok: false };
      if (moved.ok) dr.control.date = date;
      else { dr.control = null; dr.teams.forEach(function (id) { var f = byId(save, id); if (f) f.userControl = false; }); }
    }
    // the exposed players (lists apply to the players still on each team)
    var pool = [];
    existingTeams(save, S).forEach(function (tm) {
      var L = dr.lists[tm.id] || { ids: [] };
      roster(save, tm.id).forEach(function (p) { if (eligible(save, p, S) && L.ids.indexOf(p.id) === -1) pool.push({ playerId: p.id, teamId: tm.id }); });
    });
    dr.pool = pool;
    dr.order = [];
    for (var r = 0; r < dr.rules.picks; r++) (dr.rules.order === 'snake' && r % 2 ? dr.teams.slice().reverse() : dr.teams).forEach(function (id) { dr.order.push(id); });
    dr.status = 'ready';
    dr.frozen = date;
    news(save, 'expansion-lists:' + S, 2, 'Protected lists are in: ' + pool.length + ' players exposed to the expansion draft.',
      'Teams have finalized their protected lists. ' + pool.length + ' players are available to ' + joinAnd(dr.teams.map(function (id) { return teamById(save, id).fullName; })) + '.', []);
    return dr;
  }

  /** Who can be taken now: exposed, still on that team, and the team is under its loss limit. */
  function available(save, S) {
    var dr = draftOf(save, S);
    if (!dr || !dr.pool) return [];
    var taken = {};
    dr.selections.forEach(function (x) { taken[x.playerId] = true; });
    return dr.pool.filter(function (e) {
      var p = playerById(save, e.playerId);
      return p && !taken[e.playerId] && p.teamId === e.teamId && eligible(save, p, S) && (dr.losses[e.teamId] || 0) < dr.rules.maxLoss;
    }).map(function (e) { return playerById(save, e.playerId); });
  }
  function Ctl() { return typeof HDControl !== 'undefined' ? HDControl : require('./control.js'); }
  /** The selection on the clock. -> { index, overall, round, pick, teamId, user } | null */
  function current(save, S) {
    var dr = draftOf(save, S);
    if (!dr || dr.status !== 'in-progress') return null;
    var i = dr.selections.length;
    if (i >= dr.order.length) return null;
    var n = dr.teams.length;
    return { index: i, overall: i + 1, round: Math.floor(i / n) + 1, pick: i % n + 1, teamId: dr.order[i], user: Ctl().human(save, dr.order[i]) };
  }

  /**
   * CPU expansion strategy: build a roster, not a list of names. Current ability and upside
   * (weighed by age), a contract that fits (cheap, productive years are worth more; an overpaid
   * veteran or an expiring deal less), positions still empty on the new roster, a payroll that
   * stays under the cap, and a little seeded noise (teams don't all agree).
   */
  function pickScore(save, S, teamId, p, r) {
    var t = terms(save, p, S), age = p.age || 25, cap = (save.finances && save.finances.config && save.finances.config.salaryCap) || save.league.rules.salaryCap;
    var mine = roster(save, teamId), atPos = mine.filter(function (q) { return q.position === p.position; }).length;
    var upside = Math.max(0, (p.potential || p.overall) - p.overall) * (age <= 22 ? 0.55 : age <= 25 ? 0.35 : age <= 27 ? 0.1 : 0);
    var decline = age >= 30 ? (age - 29) * 1.5 : 0;
    var contract = (t.years === 0 ? -7 : t.years === 1 ? -2 : 0) - Math.max(0, t.salary / cap - p.overall / 400) * 20;
    var need = atPos === 0 ? 3 : atPos === 1 ? 1 : atPos >= 3 ? -3 : 0;
    var payroll = mine.reduce(function (s, q) { return s + terms(save, q, S).salary; }, 0);
    var over = Math.max(0, payroll + t.salary - cap) / cap * 25;
    return p.overall + upside - decline + contract + need - over + (r ? r.next() * 2 - 1 : 0);
  }
  function autoChoice(save, S) {
    var cur = current(save, S);
    if (!cur) return null;
    var r = rng(save, 'pick:' + S + ':' + cur.overall), best = null;
    available(save, S).forEach(function (p) { var v = pickScore(save, S, cur.teamId, p, r); if (!best || v > best.v || (v === best.v && p.id < best.p.id)) best = { p: p, v: v }; });
    return best ? best.p : null;
  }

  /** Starts the expansion draft on its day (the lists are frozen first). -> { ok, reason? } */
  function start(save) {
    var S = processingSeason(save), dr = S && draftOf(save, S);
    if (!dr) return { ok: false, reason: 'none' };
    if (dr.status === 'protection') {
      if (cmp(today(save), dr.date) < 0) return { ok: false, reason: 'before-date', message: 'The expansion draft is on ' + deps().Season.formatDate(dr.date, 'medium') + '.' };
      freeze(save, S, today(save));
    }
    if (dr.status !== 'ready') return { ok: false, reason: dr.status };
    dr.status = 'in-progress'; dr.started = today(save);
    if (!available(save, S).length) finish(save, S);
    return { ok: true };
  }

  /**
   * Makes the current selection: the player and his contract (salary, years, options,
   * guarantees, Bird and restricted rights) move to the new franchise; his original draft
   * record stays. playerId: the user's choice when the user's team is on the clock, or a CPU
   * choice (opts.auto). -> { ok, reason?, selection }
   */
  function select(save, playerId, opts) {
    opts = opts || {};
    var d = deps(), S = processingSeason(save), dr = S && draftOf(save, S), cur = S && current(save, S);
    if (!cur) return { ok: false, reason: 'not-in-progress' };
    if (cur.user && !opts.auto && !opts.user) return { ok: false, reason: 'user-pick' };
    if (!cur.user && !opts.auto) return { ok: false, reason: 'not-your-pick' };      // a CPU franchise picks for itself
    var p = playerById(save, playerId);
    if (!p || !available(save, S).some(function (q) { return q.id === playerId; })) return { ok: false, reason: 'unavailable' };
    var from = p.teamId, to = cur.teamId, date = opts.date || today(save), t = terms(save, p, S), fromTeam = teamById(save, from), toTeam = teamById(save, to);
    // the player and his contract
    p.teamId = to;
    p.jerseyNumber = freeJersey(save, to, p.jerseyNumber, p.id);
    if (t.contract) t.contract.teamId = to;
    var sel = { overall: cur.overall, round: cur.round, pick: cur.pick, teamId: to, playerId: p.id, fromTeamId: from, name: nameOf(p), position: p.position,
      age: p.age, ovr: p.overall, pot: p.potential, salary: t.salary, years: t.years, contractId: t.contract ? t.contract.id : null, date: date, auto: !!opts.auto && cur.user };
    dr.selections.push(sel);
    dr.losses[from] = (dr.losses[from] || 0) + 1;
    // the old team: lineup, rotation, the user's trade designations
    if (save.lineups) {
      var left = roster(save, from);
      if (!save.lineups[from] || !d.Roster.validateLineup(save.lineups[from], left)) save.lineups[from] = d.Roster.bestLineup(left);
      var mine = roster(save, to);                                      // the new team has a lineup from its fifth player on
      if (mine.length >= 5 && (!save.lineups[to] || !d.Roster.validateLineup(save.lineups[to], mine))) save.lineups[to] = d.Roster.bestLineup(mine);
    }
    if (d.Morale && save.morale) d.Morale.ensure(save);                 // a selected captain: both teams get a valid one
    if (save.rotations && save.rotations[from] && d.Rotations && !d.Rotations.validate(save, from, d.Rotations.get(save, from)).valid) d.Rotations.reset(save, from);
    if (save.trades) {
      if (save.trades.block) save.trades.block.players = (save.trades.block.players || []).filter(function (id) { return id !== p.id; });
      save.trades.untouchable = (save.trades.untouchable || []).filter(function (id) { return id !== p.id; });
    }
    var names = {}; names[to] = toTeam.fullName; names[from] = fromTeam ? fromTeam.fullName : from;
    d.Tx.log(save, { type: 'expansion-draft', key: 'expansion-draft:' + S + ':' + p.id, date: date, playerIds: [p.id], fromTeamIds: [from], toTeamIds: [to],
      contractIds: sel.contractId ? [sel.contractId] : [], teamNames: names,
      money: t.salary ? { salary: t.salary, years: t.years } : null, meta: { season: S, overall: cur.overall, round: cur.round, pick: cur.pick } });
    news(save, 'expansion-pick:' + S + ':' + cur.overall, p.overall >= 70 || from === save.userTeamId ? 3 : 2,
      'The ' + toTeam.name + ' select ' + sel.name + ' from the ' + (fromTeam ? fromTeam.name : 'league') + '.',
      'With pick ' + cur.overall + ' of the expansion draft, the ' + toTeam.fullName + ' take ' + sel.name + ' (' + p.position + ', ' + p.overall + ' OVR' + (p.age ? ', age ' + p.age : '') + ') from the ' + (fromTeam ? fromTeam.fullName : 'league') + '.',
      [to, from], [p.id]);
    if (dr.selections.length >= dr.order.length || !available(save, S).length) finish(save, S);
    return { ok: true, selection: sel };
  }
  function freeJersey(save, teamId, n, pid) {
    var taken = {};
    roster(save, teamId).forEach(function (q) { if (q.id !== pid) taken[q.jerseyNumber] = true; });
    var Jy = typeof HDJerseys !== 'undefined' ? HDJerseys : typeof module === 'object' && module.exports ? require('./jerseys.js') : null;  // eslint-disable-line no-undef
    if (Jy) return Jy.pick(save, teamId, n, taken);              // never a number the franchise retired
    if (!taken[n]) return n;
    for (var j = 0; j < 100; j++) if (!taken[j]) return j;
    return n;
  }
  /** Simulates the next selection (stops when the user is on the clock unless includeUser). */
  function simNext(save, opts) {
    opts = opts || {};
    var S = processingSeason(save), cur = S && current(save, S);
    if (!cur) return { ok: false, stopped: 'done' };
    if (cur.user && !opts.includeUser) return { ok: false, stopped: 'user' };
    var p = autoChoice(save, S);
    if (!p) { finish(save, S); return { ok: false, stopped: 'done' }; }
    return select(save, p.id, { auto: true, date: opts.date });
  }
  function simRemaining(save, opts) {
    var made = 0, r;
    while ((r = simNext(save, opts)).ok) made++;
    return { made: made, stopped: r.stopped };
  }

  /** Ends the draft: lineups and ratings for the new teams, the permanent record, news. */
  function finish(save, S) {
    var d = deps(), dr = draftOf(save, S);
    if (!dr || dr.status === 'complete') return { ok: false };
    var date = dr.selections.length ? dr.selections[dr.selections.length - 1].date : today(save);
    dr.status = 'complete'; dr.completed = date;
    dr.shortfall = dr.order.length - dr.selections.length;
    dr.teams.forEach(function (id) {
      var list = roster(save, id), t = teamById(save, id);
      if (save.lineups && list.length >= 5) save.lineups[id] = d.Roster.bestLineup(list);
      if (t && list.length) t.overall = d.Roster.teamOverall(list);
    });
    if (d.Morale) { d.Morale.ensure(save); if (d.Morale.ensureState) d.Morale.ensureState(save); }
    store(save).history.push({ season: S, date: date, franchiseIds: dr.teams.slice(), selections: dr.selections.length, shortfall: dr.shortfall });
    dr.teams.forEach(function (id) {
      var t = teamById(save, id), mine = dr.selections.filter(function (x) { return x.teamId === id; }).sort(function (a, b) { return b.ovr - a.ovr; });
      var made = mine.length, need = dr.rules.picks;
      news(save, 'expansion-complete:' + S + ':' + id, 3, 'The ' + t.fullName + ' complete their expansion draft.',
        'The ' + t.fullName + ' made ' + made + ' selection' + (made === 1 ? '' : 's') + (made < need ? ' (' + (need - made) + ' short of ' + need + ': the exposed players ran out; free agency fills the roster)' : '') +
        (mine.length ? ', led by ' + mine.slice(0, 3).map(function (x) { return x.name + ' (' + x.ovr + ')'; }).join(', ') : '') + '. The draft lottery and the rookie draft follow.', [id], mine.slice(0, 3).map(function (x) { return x.playerId; }));
    });
    return { ok: true };
  }

  /**
   * Daily (HDGameSim.advanceDay, after the date moved, before the draft): the protection period
   * opens the day after the Finals before an expansion season, the lists freeze and the new
   * franchises join on draft day, and a draft left unheld past its day is completed automatically.
   */
  function process(save, date) {
    ensure(save);
    if (save.calendar.phase !== 'offseason') return;
    var S = save.calendar.seasonYear + 1, dr = draftOf(save, S);
    if (!dr) {
      if (!incoming(save).some(function (f) { return f.inaugural === S; })) return;
      var t = timeline(save, S);
      if (!t.protectionOpens || cmp(date, t.protectionOpens) < 0) return;
      dr = openProtection(save, S, date);
    }
    if (dr.status === 'protection' && cmp(date, dr.date) >= 0) freeze(save, S, dr.date);
    if ((dr.status === 'ready' || dr.status === 'in-progress') && cmp(date, dr.date) > 0) runAll(save, S, dr.date);
  }
  function runAll(save, S, date) {
    var dr = draftOf(save, S);
    if (dr.status === 'protection') freeze(save, S, date);
    if (dr.status === 'ready') { dr.status = 'in-progress'; dr.started = date; }
    if (dr.status === 'in-progress') simRemaining(save, { includeUser: true, date: date });
    if (dr.status !== 'complete') finish(save, S);
  }
  /** Before the season rollover: an expansion still pending for next season is processed now. */
  function completeForRollover(save) {
    ensure(save);
    var S = save.calendar.seasonYear + 1, dr = draftOf(save, S);
    if (!dr && !incoming(save).some(function (f) { return f.inaugural === S; })) return { ran: false };
    if (dr && dr.status === 'complete') return { ran: false };
    if (!dr) dr = openProtection(save, S, today(save));
    runAll(save, S, cmp(today(save), dr.date) < 0 ? today(save) : dr.date);
    return { ran: true };
  }

  /* --- franchise control ----------------------------------------------------------------------- */

  // The incoming franchise of season S the user will run (at most one), or null
  function controlFor(save, S, ids) {
    var list = ids ? ids.map(function (id) { return byId(save, id); }) : incoming(save).filter(function (f) { return f.inaugural === S; });
    return list.filter(function (f) { return f && f.userControl; })[0] || null;
  }
  /**
   * The user's choice for an incoming franchise's season: run it (on = true; the user leaves the
   * current team on expansion-draft day and makes its selections) or stay (on = false; its CPU
   * GM drafts). Open until the protection period opens. -> { ok, reason, message }
   */
  function setControl(save, id, on) {
    var f = byId(save, id);
    if (!f || f.status !== 'approved') return { ok: false, reason: 'not-approved', message: 'Only an approved franchise can be taken over.' };
    if (locked(save, f)) return { ok: false, reason: 'processing', message: 'The ' + f.team.city + ' expansion is already being processed: the choice is final.' };
    if (on && deps().GMO && deps().GMO.blocked(save)) return { ok: false, reason: 'fired', message: 'Accept a job in the GM Office first.' };
    incoming(save).forEach(function (o) { if (o.userControl && (o.id === id || on)) o.userControl = false; });
    if (on) f.userControl = true;
    return { ok: true };
  }
  /** Who the user runs from each upcoming expansion season on. */
  function controlView(save, S) {
    var dr = draftOf(save, S), f = dr ? (dr.control ? byId(save, dr.control.franchiseId) : null) : controlFor(save, S);
    return { season: S, franchise: f, from: dr && dr.control ? dr.control.from : save.userTeamId, moved: !!(dr && dr.control && dr.control.date),
      open: !dr && incoming(save).some(function (o) { return o.inaugural === S && !locked(save, o); }) };
  }

  /* --- league structure: realignment and the schedule ------------------------------------------- */

  // The rules season S will be played under (scheduled changes included)
  function rulesFor(save, S) { return S > save.calendar.seasonYear ? deps().Dynasty.nextSeasonRules(save) : save.league.rules; }
  // The league of season S: today's teams and the franchises joining by then (plan: season S's realignment applied)
  function projectedTeams(save, S, plan) {
    var G = deps().Geo, out = save.teams.map(function (t) {
      return { id: t.id, city: t.city, fullName: t.fullName, abbreviation: t.abbreviation, logo: t.logo, colors: t.colors, conference: t.conference, division: t.division, incoming: false };
    });
    incoming(save).forEach(function (f) {
      if (f.inaugural <= S && !teamById(save, f.id)) out.push({ id: f.id, city: f.team.city, fullName: deps().Teams.fullName(f.team), abbreviation: f.team.abbreviation, logo: f.team.logo,
        colors: f.team.colors, conference: f.team.conference, division: f.team.division, incoming: true });
    });
    var map = plan ? planOf(save, S) : null;
    out.forEach(function (t) {
      t.current = slotOf(t);
      var p = map && map[t.id] ? placement(map[t.id]) : null;
      if (p) { t.division = p.division; t.conference = p.conference; }
      t.slot = slotOf(t);
      t.geo = G.forTeam({ city: t.city, division: t.division, conference: t.conference });
    });
    return out;
  }
  function divisionById(id) { return deps().F.DIVISIONS.filter(function (d) { return d.id === id; })[0] || null; }
  // A team's place: its division id, or 'none:<conference>' (no division)
  function slotOf(t) { return t.division || 'none:' + t.conference; }
  // slot -> { division, conference } (null when unknown)
  function placement(v) {
    var d = divisionById(v);
    if (d) return { division: d.id, conference: d.conference };
    var m = /^none:(.+)$/.exec(String(v || ''));
    return m && deps().F.conference(m[1]) ? { division: null, conference: m[1] } : null;
  }
  function slotName(v) { var p = placement(v); return !p ? '—' : p.division ? divisionById(p.division).name : 'No division (' + deps().F.conference(p.conference).name + ')'; }
  function planOf(save, S) { var a = store(save).realign[S]; return a && !a.applied ? a.divisions : null; }
  // Teams per conference the playoff format(s) in force need
  function playoffNeed(save, S) {
    var Dy = deps().Dynasty;
    return Math.max(Dy.playoffTeamsPerConference(save.league.rules), Dy.playoffTeamsPerConference(rulesFor(save, S)), deps().Teams.LIMITS.minPerConference);
  }

  /**
   * Season S's league structure with the planned realignment: conference and division sizes,
   * and what stands in the way of its schedule. issues: [{ kind, severity: 'block' | 'warn', text }]
   *   'schedule'   HDSchedule.validateConfig fails (an odd number of teams with an odd season length,
   *                a season that doesn't fit the calendar, or quotas the league can't meet): a League Rules scheduling
   *                setting has to change (the message names it: season length, quotas, Scheduling Method)
   *   'conference' a conference below the playoff format's size
   *   'empty'      a division without a team
   *   'balance'    conferences, or divisions within one, more than one team apart (a realignment is suggested)
   */
  function structure(save, S) {
    var F = deps().F, teams = projectedTeams(save, S, true), r = rulesFor(save, S), issues = [];
    var confs = F.CONFERENCES.map(function (c) {
      var divs = F.DIVISIONS.filter(function (d) { return d.conference === c.id; }).map(function (d) {
        return { id: d.id, name: d.name, shortName: d.shortName, teams: teams.filter(function (t) { return t.division === d.id; }) };
      });
      // a conference that uses no divisions (none of its teams has one) has no division checks
      var used = teams.some(function (t) { return t.conference === c.id && t.division; });
      return { id: c.id, name: c.name, shortName: c.shortName, size: teams.filter(function (t) { return t.conference === c.id; }).length, divisions: used ? divs : [],
        noDivision: teams.filter(function (t) { return t.conference === c.id && !t.division; }) };
    });
    deps().Schedule.validateConfig(teams, r).forEach(function (text) { issues.push({ kind: 'schedule', severity: 'block', text: text }); });
    var need = playoffNeed(save, S);
    confs.forEach(function (c) {
      if (c.size < need) issues.push({ kind: 'conference', severity: 'block', text: 'The ' + c.name + ' would have ' + c.size + ' teams; the playoff format needs ' + need + '.' });
      c.divisions.forEach(function (d) { if (!d.teams.length) issues.push({ kind: 'empty', severity: 'block', text: 'The ' + d.name + ' would have no teams.' }); });
    });
    var sizes = confs.map(function (c) { return c.size; });
    if (Math.max.apply(null, sizes) - Math.min.apply(null, sizes) > 1) issues.push({ kind: 'balance', severity: 'warn', text: 'The conferences would be uneven (' + confs.map(function (c) { return c.shortName + ' ' + c.size; }).join(', ') + ').' });
    confs.forEach(function (c) {
      var ds = c.divisions.map(function (d) { return d.teams.length; });
      if (ds.length && Math.max.apply(null, ds) - Math.min.apply(null, ds) > 1) issues.push({ kind: 'balance', severity: 'warn', text: 'The ' + c.name + '’s divisions would be uneven (' + c.divisions.map(function (d) { return d.shortName + ' ' + d.teams.length; }).join(', ') + ').' });
    });
    var a = store(save).realign[S];
    return { season: S, label: label(S), teams: teams.length, seasonGames: Number(r.seasonGames), conferences: confs, issues: issues,
      blocked: issues.some(function (i) { return i.severity === 'block'; }), plan: a ? { by: a.by, date: a.date, applied: a.applied || null, moves: moves(save, S) } : null,
      editable: !(a && a.applied) && S > save.calendar.seasonYear };
  }
  // The planned moves of season S: [{ teamId, fullName, from, to }]
  function moves(save, S) {
    var a = store(save).realign[S];
    if (!a) return [];
    if (a.applied) return (a.moves || []).slice();
    return projectedTeams(save, S, true).filter(function (t) { return t.slot !== t.current; }).map(function (t) { return { teamId: t.id, fullName: t.fullName, from: t.current, to: t.slot }; });
  }

  /**
   * A balanced alignment for season S with as few moves as possible, on top of the moves already
   * planned: conferences within one team of each other first, then each conference's divisions;
   * the team that moves is the one whose home is nearest the receiving group (HDGeo).
   * -> { teamId: divisionId } (every move from today's alignment, the planned ones included)
   */
  function suggestRealignment(save, S) {
    var F = deps().F, G = deps().Geo, teams = projectedTeams(save, S, true), out = {};
    teams.forEach(function (t) { if (t.slot !== t.current) out[t.id] = t.slot; });
    function centre(list, div) {
      if (!list.length) return G.forTeam({ city: '', division: (placement(div) || {}).division, conference: (placement(div) || {}).conference });
      return { lat: list.reduce(function (s, t) { return s + t.geo.lat; }, 0) / list.length, lon: list.reduce(function (s, t) { return s + t.geo.lon; }, 0) / list.length };
    }
    function move(t, slot) { var p = placement(slot); t.division = p.division; t.conference = p.conference; t.slot = slot; out[t.id] = slot; }
    function usesDivisions(c) { return teams.some(function (t) { return t.conference === c && t.division; }); }
    function pick(cands, toC, fromC) {
      return cands.map(function (t) { return { t: t, v: G.miles(t.geo, toC) - G.miles(t.geo, fromC) }; })
        .sort(function (a, b) { return a.v - b.v || (a.t.id < b.t.id ? -1 : 1); })[0].t;
    }
    function smallest(divs) { return divs.slice().sort(function (a, b) { return teams.filter(function (t) { return t.division === a.id; }).length - teams.filter(function (t) { return t.division === b.id; }).length || (a.id < b.id ? -1 : 1); })[0]; }
    for (var guard = 0; guard < 60; guard++) {
      var cs = F.CONFERENCES.map(function (c) { return { c: c, list: teams.filter(function (t) { return t.conference === c.id; }) }; }).sort(function (a, b) { return b.list.length - a.list.length; });
      if (cs[0].list.length - cs[cs.length - 1].list.length <= 1) break;
      var big = cs[0], small = cs[cs.length - 1];
      var to = usesDivisions(small.c.id) ? smallest(F.DIVISIONS.filter(function (d) { return d.conference === small.c.id; })).id : 'none:' + small.c.id;
      move(pick(big.list, centre(small.list), centre(big.list)), to);
    }
    F.CONFERENCES.forEach(function (c) {
      if (!usesDivisions(c.id)) return;
      var divs = F.DIVISIONS.filter(function (d) { return d.conference === c.id; });
      for (var g2 = 0; g2 < 60; g2++) {
        var ds = divs.map(function (d) { return { d: d, list: teams.filter(function (t) { return t.division === d.id; }) }; }).sort(function (a, b) { return b.list.length - a.list.length || (a.d.id < b.d.id ? -1 : 1); });
        var hi = ds[0], lo = ds[ds.length - 1];
        if (hi.list.length - lo.list.length <= 1) break;
        move(pick(hi.list, centre(lo.list, lo.d.id), centre(hi.list, hi.d.id)), lo.d.id);
      }
    });
    teams.forEach(function (t) { if (out[t.id] && out[t.id] === t.current) delete out[t.id]; });
    return out;
  }

  /**
   * Plan season S's realignment (applied at the rollover into S, before its schedule is made).
   * divisions: { teamId: divisionId } for the teams that move (null clears the plan).
   * Only between approval and the rollover; past seasons never change. -> { ok, errors }
   */
  function setRealignment(save, S, divisions, by) {
    var x = store(save);
    if (!(S > save.calendar.seasonYear)) return { ok: false, errors: { plan: 'A realignment can only be planned for a coming season.' } };
    if (x.realign[S] && x.realign[S].applied) return { ok: false, errors: { plan: 'The ' + label(S) + ' realignment has already taken effect.' } };
    if (!divisions) { delete x.realign[S]; return { ok: true, errors: {} }; }
    var ids = {}, clean = {};
    projectedTeams(save, S, false).forEach(function (t) { ids[t.id] = t; });
    var bad = Object.keys(divisions).filter(function (id) { return !ids[id] || !placement(divisions[id]); });
    if (bad.length) return { ok: false, errors: { plan: 'Unknown team or division in the realignment.' } };
    Object.keys(divisions).forEach(function (id) { if (divisions[id] !== ids[id].slot) clean[id] = divisions[id]; });
    var prev = x.realign[S];
    x.realign[S] = { divisions: clean, by: by === 'suggested' ? 'suggested' : 'user', date: today(save) };
    var st = structure(save, S), hard = st.issues.filter(function (i) { return i.kind === 'conference' || i.kind === 'empty'; });
    if (hard.length) { if (prev) x.realign[S] = prev; else delete x.realign[S]; return { ok: false, errors: { plan: hard[0].text } }; }
    if (!Object.keys(clean).length) delete x.realign[S];
    return { ok: true, errors: {} };
  }

  /**
   * The rollover into season S (HDGameSim.startNextSeason, before the schedule is generated):
   * the planned realignment takes effect. Earlier seasons keep their own snapshot of each
   * team's conference and division (HDSchedule season teams), so history doesn't change.
   */
  function applyRealignment(save, S) {
    var x = store(save), a = x.realign[S];
    if (!a || a.applied) return { applied: false };
    var list = moves(save, S), done = [];
    list.forEach(function (m) {
      var t = teamById(save, m.teamId), d = placement(m.to);
      if (!t || !d) return;
      t.division = d.division; t.conference = d.conference; done.push(m);
    });
    save.league.conferences.forEach(function (c) { c.teamIds = save.teams.filter(function (t) { return t.conference === c.id; }).map(function (t) { return t.id; }); });
    if (save.league.divisions) save.league.divisions = deps().Dynasty.divisionsFor(save.teams);
    a.applied = today(save); a.moves = done;
    if (done.length) news(save, 'expansion-realign:' + S, 3, 'The ' + save.league.name + ' realigns for ' + label(S) + '.',
      done.map(function (m) { var d = placement(m.to), cn = deps().F.conference(d.conference).name; return 'The ' + m.fullName + (d.division ? ' move to the ' + divisionById(d.division).name + ' (' + cn + ').' : ' play with no division in the ' + cn + '.'); }).join(' '),
      done.map(function (m) { return m.teamId; }));
    return { applied: true, moves: done };
  }
  /** Coming seasons with a new franchise joining (or joined and not yet begun): the ones a realignment can be planned for. */
  function realignSeasons(save) {
    var Y = save.calendar.seasonYear, out = [];
    incoming(save).forEach(function (f) { if (f.inaugural > Y && out.indexOf(f.inaugural) === -1) out.push(f.inaugural); });
    Object.keys(store(save).drafts).map(Number).forEach(function (S) { if (S > Y && out.indexOf(S) === -1) out.push(S); });
    return out.sort(function (a, b) { return a - b; });
  }
  /** What stops the rollover into season S (expansion seasons only): the blocking structure issues. */
  function seasonBlockers(save, S) {
    var x = store(save);
    if (!x.drafts[S] && !incoming(save).some(function (f) { return f.inaugural === S; }) && !x.realign[S]) return [];
    return structure(save, S).issues.filter(function (i) { return i.severity === 'block'; });
  }

  /* --- the rookie draft and the lottery (scripts/draft.js) --------------------------------------- */

  /** New franchises in draft D's order (they joined for season D), in expansion-draft order. */
  function joiningIds(save, D) {
    var dr = draftOf(save, D);
    return dr && dr.status !== 'protection' ? dr.teams.filter(function (id) { return !!teamById(save, id); }) : [];
  }
  /** Is draft D's lottery waiting for an expansion draft? */
  function blocksLottery(save, D) {
    var dr = draftOf(save, D);
    if (dr) return dr.status !== 'complete';
    return incoming(save).some(function (f) { return f.inaugural === D; });
  }
  /** The day draft D's lottery is held in an expansion year (the expansion draft's), else null. */
  function lotteryDay(save, D) {
    var dr = draftOf(save, D);
    if (dr) return dr.status === 'complete' ? dr.completed : dr.date;
    return null;
  }
  /** Where the new franchises pick in round 1 of the rookie draft: index after this many existing teams. */
  function rookieSlot(save, D, lotteryTeams, drawn) {
    var dr = draftOf(save, D), mode = dr ? dr.rules.rookie : rules(save).expansionRookie;
    return mode === 'last' ? Infinity : mode === 'first-non-lottery' ? lotteryTeams : Math.min(drawn, lotteryTeams);
  }
  /** Trades are frozen from the protection period to the end of the expansion draft. */
  function tradeFreeze(save) {
    var S = processingSeason(save);
    return S ? { frozen: true, season: S, detail: 'Trades are frozen until the expansion draft is complete.' } : null;
  }

  function news(save, key, importance, headline, body, teamIds, playerIds) {
    var N = deps().News;
    if (!N) return;
    N.record(save, { type: 'story', key: key, importance: importance, data: { category: 'franchise', importance: importance, teamIds: teamIds || [], playerIds: playerIds || [], headline: headline, body: body } });
  }
  function joinAnd(list) { return list.length <= 1 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }

  /** One expansion season's record for the screens (draft, results, history). */
  function draftView(save, S) {
    var dr = draftOf(save, S);
    if (!dr) return null;
    return { season: S, label: label(S), status: dr.status, opened: dr.opened, date: dr.date, started: dr.started, completed: dr.completed, rules: dr.rules,
      teams: dr.teams.map(function (id) { var f = byId(save, id); return { id: id, team: teamById(save, id), franchise: f, name: f ? deps().Teams.fullName(f.team) : id }; }),
      order: dr.order, selections: dr.selections, losses: dr.losses, shortfall: dr.shortfall, current: current(save, S),
      lists: Object.keys(dr.lists).map(function (tid) { var t = teamById(save, tid); return { teamId: tid, team: t, count: dr.lists[tid].ids.length, confirmed: dr.lists[tid].confirmed, by: dr.lists[tid].by, ids: dr.status === 'protection' && tid !== save.userTeamId ? null : dr.lists[tid].ids }; }),
      pool: dr.pool ? dr.pool.length : null };
  }

  /* --- overview --------------------------------------------------------------------------------- */

  function status(save) {
    var list = incoming(save), P = processingSeason(save);
    if (P != null) { var dr = draftOf(save, P); return { key: 'processing', text: (dr.status === 'protection' ? 'Protection period for ' : 'Expansion draft for ') + label(P), season: P }; }
    if (!list.length) return { key: 'none', text: 'No expansion planned' };
    var S = list.map(function (f) { return f.inaugural; }).sort(function (a, b) { return a - b; })[0], t = timeline(save, S);
    if (t.protectionOpens && cmp(today(save), t.protectionOpens) >= 0) return { key: 'processing', text: 'Expansion under way for ' + t.label, season: S };
    return { key: 'approved', text: 'Expansion approved for ' + t.label, season: S };
  }
  function overview(save) {
    var x = store(save), list = incoming(save).slice().sort(function (a, b) { return a.inaugural - b.inaugural; });
    var seasons = []; list.forEach(function (f) { if (seasons.indexOf(f.inaugural) === -1) seasons.push(f.inaugural); });
    var next = seasons.length ? timeline(save, seasons[0]) : null;
    return {
      teams: save.teams.length, approved: list.length, drafts: x.franchises.filter(function (f) { return f.status === 'draft'; }).length,
      projected: projectedSize(save), status: status(save), next: next,
      seasons: seasons.map(function (S) { return { season: S, label: label(S), size: projectedSize(save, S), franchises: list.filter(function (f) { return f.inaugural === S; }), timeline: timeline(save, S) }; }),
      rules: rules(save), maxTeams: deps().Teams.LIMITS.maxTeams, earliest: earliestInaugural(save), history: x.history.slice(),
      processing: processingSeason(save) != null ? draftView(save, processingSeason(save)) : null
    };
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, DEFAULTS: DEFAULTS, OPTIONS: OPTIONS,
    ensure: ensure, isValid: isValid, byId: byId, active: active, incoming: incoming, rules: rules,
    earliestInaugural: earliestInaugural, inauguralOptions: inauguralOptions, timeline: timeline, finalsEnd: finalsEnd,
    eligible: eligible, feasibility: feasibility, validate: validate, otherTeams: otherTeams,
    create: create, update: update, approve: approve, cancel: cancel, locked: locked,
    markAnnounced: markAnnounced, announcement: announcement, overview: overview, projectedSize: projectedSize,
    draftOf: draftOf, draftView: draftView, processingSeason: processingSeason, suggest: suggest, keepScore: keepScore, pickScore: pickScore,
    setProtected: setProtected, confirmProtected: confirmProtected, protectionWarnings: protectionWarnings, protectionTable: protectionTable,
    openProtection: openProtection, freeze: freeze, available: available, current: current, start: start, select: select,
    simNext: simNext, simRemaining: simRemaining, finish: finish, process: process, completeForRollover: completeForRollover,
    joiningIds: joiningIds, blocksLottery: blocksLottery, lotteryDay: lotteryDay, rookieSlot: rookieSlot, tradeFreeze: tradeFreeze, existingTeams: existingTeams,
    setControl: setControl, controlView: controlView, projectedTeams: projectedTeams, slotOf: slotOf, slotName: slotName, structure: structure, suggestRealignment: suggestRealignment,
    setRealignment: setRealignment, applyRealignment: applyRealignment, seasonBlockers: seasonBlockers, realignSeasons: realignSeasons
  };
});
