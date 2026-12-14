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
       history: [Record] }               completed expansions (written when a franchise joins)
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
       announced           the approval announcement has been shown
     }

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
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      Teams: require('./teams.js'), F: require('../data/franchises.js'), Season: require('./season.js'),
      Contracts: require('./contracts.js'), News: require('./news.js')
    } : {
      Teams: root.HDTeams, F: root.HDFranchises, Season: root.HDSeason, Contracts: root.HDContracts, News: root.HDNews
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
    return x;
  }
  var STATUSES = ['draft', 'approved', 'canceled', 'joined'];
  function isValid(x) {
    if (!x || typeof x !== 'object' || !Array.isArray(x.franchises) || !Array.isArray(x.history) || !Number.isInteger(x.nextId)) return false;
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
    return lotteryHeld(save, Y + 1) ? Y + 2 : Y + 1;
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
    var Sn = deps().Season, prev = S - 1, end = finalsEnd(save, prev);
    var opens = end ? Sn.addDays(end, 1) : null;
    var draftDate = opens ? Sn.addDays(opens, CONFIG.protectionDays) : null;
    return {
      season: S, label: label(S), expansionYear: S,
      franchises: incoming(save).filter(function (f) { return f.inaugural === S; }),
      finalsEnd: end, protectionOpens: opens, expansionDraft: draftDate,
      when: end ? null : 'after the ' + S + ' Finals'
    };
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
    save.teams.forEach(function (t) {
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
      team = T.newCustomTeam(opts.division || 'atlantic');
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
    var N = deps().News;
    if (N) N.record(save, { type: 'story', key: 'expansion-approved:' + f.id, importance: 4, data: {
      category: 'franchise', importance: 4, teamIds: [], playerIds: [],
      headline: a.headline, body: a.body,
      details: [a.city + (f.region ? ', ' + f.region : '') + ' · ' + a.conference + ' · ' + a.division, 'Arena: ' + f.team.arenaName + ' (' + Number(f.team.arenaCapacity).toLocaleString('en-US') + ' seats)',
        'Inaugural season: ' + a.inauguralLabel, 'League size: ' + a.sizeFrom + ' → ' + a.sizeTo + ' teams']
    } });
    return { ok: true, errors: {}, announcement: a };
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

  /* --- overview --------------------------------------------------------------------------------- */

  function status(save) {
    var list = incoming(save);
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
      rules: rules(save), maxTeams: deps().Teams.LIMITS.maxTeams, earliest: earliestInaugural(save), history: x.history.slice()
    };
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, DEFAULTS: DEFAULTS, OPTIONS: OPTIONS,
    ensure: ensure, isValid: isValid, byId: byId, active: active, incoming: incoming, rules: rules,
    earliestInaugural: earliestInaugural, inauguralOptions: inauguralOptions, timeline: timeline, finalsEnd: finalsEnd,
    eligible: eligible, feasibility: feasibility, validate: validate, otherTeams: otherTeams,
    create: create, update: update, approve: approve, cancel: cancel, locked: locked,
    markAnnounced: markAnnounced, announcement: announcement, overview: overview, projectedSize: projectedSize
  };
});
