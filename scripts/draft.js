/* ==========================================================================
   HOOPS DYNASTY — the draft (model: no DOM)
   Draft classes, the Big Board, the projected / official draft order, the
   lottery, the mock draft, the official draft and its permanent history.
   Players, contracts, pick ownership, the transaction log, free agency and
   news stay with their own modules: a selection signs through HDContracts,
   logs through HDTransactions, marks the HDTrades pick 'used'; undrafted
   prospects enter the HDFreeAgency pool.

   Calendar (season Y, draft year D = Y + 1, the season the rookies enter):
     class revealed when season Y starts (or when the save upgrades) ·
     lottery on the 2nd Monday of May of D (HDGameSim.milestones), once the
     regular season and play-in are over · draft night on the last Thursday
     of June of D, after the Finals · free agency at the rollover.
     In an expansion year (scripts/expansion.js) the lottery is held after the
     expansion draft instead (the day it ends), the new franchises stay out of
     it and pick where the expansionRookie rule puts them, in both rounds.
     Opening the Draft tab never starts anything. The draft starts by hand on
     draft night (Start Draft) and is simulated by hand; advancing past draft
     night, or to the next season, holds the rest of it automatically (your
     picks included: the same choice a CPU team would make).

   Stored in the save:
     save.draft = { version, seed,
       prospects: [Player],            the current class (prospect: { year } on each; not in save.players)
       years: { [D]: Year } }
     Year = { year, status: 'scheduled' | 'in-progress' | 'complete' | 'skipped',
       revealed (date), size, ids: [prospect id],              the class, in generation order
       board: { date, changed, rows: [{ id, rank, prev, score }] },   Big Board (prev = null: NEW)
       mock: { sig, date, picks: [MockPick] } | null,          last projection (recomputed only when its inputs change)
       lottery: null | { date, teams: [teamId] (pre-lottery order), weights, drawn: [teamId], order: [teamId], odds: {teamId: [p1..pk]} },
       order: null | [pickId],                                 the official order (fixed when the draft starts)
       selections: [Selection], undrafted: [playerId] }
     Selection = { overall, round, pick, pickId, teamId, originalTeamId, playerId, name, position, age,
                   ovr, pot, background, nationality, date, auto }      draft-day facts: never rewritten
   Every selected player also gets p.draft = { year, round, pick, overall, teamId, teamName }
   (the career record the profile already shows); undrafted prospects get
   { year, undrafted: true, boardRank }.

   Generation: HDPlayerRatings.generateDraftClass (the existing prospect
   distribution: class strength varies, most prospects far below starters,
   rare day-one players and rare elite ceilings) at HDDraftRules.classSize
   prospects (league rules draftClassSize / draftClassCustom), shifted by the
   draftQuality rule (seeded per class for Randomized; Normal leaves the
   distribution untouched) and aged draftMinAge..draftMaxAge, then the same identity, bio, portrait, personality,
   mental and tendency pipeline as every generated player. Ids are permanent
   ('pl-dr<D>-NNN'); the class is generated once and stored.

   Big Board: OVR, POT, age, size for the position, athleticism, versatility
   and best skills (evaluate), never pick ownership. Ratings don't change
   before the draft (there's no college season or development engine), so a
   prospect's rank only moves when an evaluation actually changes; a new
   class shows NEW for CONFIG.newDays.

   Draft order (rules: scripts/draft-rules.js): round 1 = lottery teams
   (lotteryEligibility: non-playoff teams with play-in losers, the bottom N
   records, or every team) then the rest, rounds 2..draftRounds = every team,
   all by record, worst first (ties: a seeded coin). During the season the
   order is a projection (record so far, weighed with roster strength early
   on). The lottery draws lotteryDraws picks with the lotteryFormat weights
   (Weighted: NBA-style, scaled to the number of lottery teams; Equal; Custom
   odds; Inverse / lottery off: no draw, worst record first); it can't be
   skipped and is never shown before it's held. With draftEnabled off the
   class still generates and enters free agency on draft night (release).
   Structural rules change only between drafts (HDDynasty RULE_TIMING
   'draft'). Owners come from the pick book (save.draftPicks): a pick traded
   on draft night is used by its new owner. Protected picks
   (scripts/pick-protections.js) resolve once per draft when the order turns
   official (settleProtections: after the lottery; with no lottery, once the
   field is set; at the latest when the draft starts): HDTrades.
   resolveProtections conveys each one or returns it to its original team and
   rolls the obligation forward, with a news story for each outcome. Pick
   swaps (HDTrades.resolveSwaps) resolve right after, at the same moment: the
   holder takes the earlier of the two picks; a story either way.

   CPU selections: the Big Board, the team's direction (HDTrades), needs by
   position, roster depth under contract, age and upside, plus seeded noise
   (reaches and slides happen). The mock uses the same model without noise.

   Commissioner Mode (scripts/commissioner.js; the draft never calls it, it reads its stores):
     save.commissioner.lottery = { year, locks: { position: teamId } } — runLottery
     keeps the locked positions and draws the other drawn spots as usual among the
     unlocked teams (positions after the draws follow the pre-lottery order);
     y.lottery.rigged marks it. Owners, protections and swaps resolve afterwards
     exactly as for a natural lottery.
     save.commissioner.draftForce = { pickId: playerId } — autoChoice takes that
     prospect for that pick if still available (else the usual choice).
     select(…, { commissioner: true }) lets the commissioner pick for whoever is on
     the clock; such picks for other teams carry sel.commissioner.
     addProspect / removeProspect / regenerateClass change the open class.

   Rookie contracts (data/contract-rules.js, as for rosters at creation):
   first round → 4-year rookie scale by slot, team options in years 3 and 4;
   second round → two-year minimum, second year non-guaranteed. CPU teams
   pushed over the roster maximum by their draftees release their least
   valuable players in free agency (HDFreeAgency.trimRosters, at the
   rollover); your roster is yours to set.
   A pick of a team that isn't 'human' (HDControl: a delegated user team, a
   frozen franchise) is made by the AI with that team's own scouts.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      R: require('./random.js'), Season: require('./season.js'), Ratings: require('./player-ratings.js'), Personnel: require('./personnel.js'), Portraits: require('./portraits.js'),
      Identity: require('./player-identity.js'), Bio: require('./player-bio.js'), Morale: require('./morale.js'), Mental: require('./player-mental.js'),
      Tendencies: require('./player-tendencies.js'), Contracts: require('./contracts.js'), Rules: require('../data/contract-rules.js'),
      Tx: require('./transactions.js'), FA: require('./free-agency.js'), Trades: require('./trades.js'), Schedule: require('./schedule.js'),
      Standings: require('./standings.js'), News: require('./news.js'), CareerStats: require('./career-stats.js'), Roster: require('./roster.js'),
      Expansion: require('./expansion.js'), DRules: require('./draft-rules.js'), FinRules: require('./financial-rules.js'), Prot: require('./pick-protections.js'),
      Family: require('./family.js')
    } : {
      R: root.HDRandom, Season: root.HDSeason, Ratings: root.HDPlayerRatings, Personnel: root.HDPersonnel, Portraits: root.HDPortraits, Identity: root.HDPlayerIdentity,
      Bio: root.HDPlayerBio, Morale: root.HDMorale, Mental: root.HDPlayerMental, Tendencies: root.HDTendencies, Contracts: root.HDContracts,
      Rules: root.HDContractRules, Tx: root.HDTransactions, FA: root.HDFreeAgency, Trades: root.HDTrades, Schedule: root.HDSchedule,
      Standings: root.HDStandings, News: root.HDNews, CareerStats: root.HDCareerStats, Roster: root.HDRoster, Expansion: root.HDExpansion,
      DRules: root.HDDraftRules, FinRules: root.HDFinancialRules, Prot: root.HDPickProtections, Family: root.HDFamily
    };
  });
  if (node) module.exports = api;
  else root.HDDraft = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var CONFIG = {
    // rounds, class size, lottery format / eligibility / draws: League Rules › Draft & Lottery (scripts/draft-rules.js)
    newDays: 14,                  // NEW on the Big Board this long after the class is revealed
    prior: 12,                    // projected order: games of roster-strength prior blended with the record
    cpuNoise: 2.4,                // official draft: sd of a CPU team's read on each prospect (board points)
    mockNewsDays: 14              // at most one mock-draft story in this many days
  };
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  var POS_WORD = { PG: 'point guard', SG: 'shooting guard', SF: 'small forward', PF: 'power forward', C: 'center' };
  var HEIGHT_MID = { M: { PG: 74.5, SG: 77, SF: 79.5, PF: 81.5, C: 84 }, F: { PG: 68.5, SG: 71, SF: 73, PF: 75, C: 77.5 } };
  var JERSEYS = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 35, 40, 41, 42, 43, 44, 45, 50, 51, 55, 77];

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function cmp(a, b) { return deps().Season.compareDates(a, b); }
  function today(save) { return save.calendar.currentDate; }
  function pad3(n) { return String(n).padStart(3, '0'); }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function roster(save, teamId) { return (save.players || []).filter(function (p) { return p.teamId === teamId; }); }
  function fullName(p) { return deps().Identity.fullName(p); }
  function nTeams(save) { return (save.teams || []).length; }
  // League Rules › Draft & Lottery (every key present: old saves read as the defaults)
  function rules(save) { return deps().DRules.read(save.league && save.league.rules); }
  function roundsOf(save) { return rules(save).draftRounds; }
  function draftOn(save) { return rules(save).draftEnabled === 'on'; }
  // A year with no draft (the rule is off): its class enters free agency on draft night
  function noDraft(y) { return !!(y && y.noDraft); }

  /* --- store ------------------------------------------------------------------------------------ */

  function store(save) {
    if (!save.draft || typeof save.draft !== 'object') save.draft = { version: VERSION, seed: null, prospects: [], years: {} };
    var s = save.draft;
    if (!s.seed) s.seed = String(deps().R.seedOf(save) || 'draft');
    if (!Array.isArray(s.prospects)) s.prospects = [];
    if (!s.years || typeof s.years !== 'object') s.years = {};
    s.version = VERSION;
    return s;
  }
  /** The draft held at the end of the current season (the season the rookies enter). */
  function currentYear(save) { return save.calendar.seasonYear + 1; }
  function yearRec(save, D) { return store(save).years[D == null ? currentYear(save) : D] || null; }
  function draftDate(D) { return deps().Trades.draftDate(D); }
  // 2nd Monday of May (single calendar year: of October) — HDSeason.dates, as HDGameSim.milestones
  function lotteryDate(D) { return deps().Season.dates(D - 1).lottery; }
  /* Expansion years (scripts/expansion.js): the lottery waits for the expansion draft, and the new
     franchises sit outside the lottery, placed by the expansionRookie rule. */
  function X(save) { var x = deps().Expansion; return x && save.expansion ? x : null; }
  function joining(save, D) { var x = X(save); return x ? x.joiningIds(save, D) : []; }
  function lotteryBlocked(save, D) { var x = X(save); return !!(x && x.blocksLottery(save, D)); }
  // The lottery's day: the expansion draft's in an expansion year (null until it's known), else the 2nd Monday of May
  function lotteryOn(save, D) { var x = X(save), day = x && (x.blocksLottery(save, D) || x.draftOf(save, D)) ? x.lotteryDay(save, D) : undefined; return day === undefined ? lotteryDate(D) : day; }
  // Inserts the new franchises into a round's order (after `L` lottery teams, `drawn` drawn picks)
  function placeExpansion(save, D, list, L, drawn) {
    var ids = joining(save, D);
    if (!ids.length) return list;
    var rest = list.filter(function (id) { return ids.indexOf(id) === -1; });
    var at = Math.min(X(save).rookieSlot(save, D, L, drawn), rest.length);
    return rest.slice(0, at).concat(ids, rest.slice(at));
  }

  function prospects(save) { return store(save).prospects; }
  function prospectById(save, id) { return prospects(save).filter(function (p) { return p.id === id; })[0] || null; }
  function anyPlayer(save, id) {
    var lists = [save.players || [], save.freeAgents || [], save.retiredPlayers || [], prospects(save)];
    for (var i = 0; i < lists.length; i++) for (var j = 0; j < lists[i].length; j++) if (lists[i][j].id === id) return lists[i][j];
    return null;
  }

  /**
   * Creates the class of the current draft once (idempotent). A save whose draft night has already
   * passed without a draft marks that year 'skipped' (its picks lapse, as before the draft existed).
   */
  function ensure(save) {
    var s = store(save), D = currentYear(save);
    if (!save.teams || !save.teams.length || !save.calendar) return s;
    if (!s.years[D]) {
      if (save.calendar.phase === 'offseason' && cmp(today(save), draftDate(D)) > 0) s.years[D] = { year: D, status: 'skipped', revealed: null, ids: [], selections: [], undrafted: [] };
      else generateClass(save, D);
    }
    return s;
  }

  /* --- generation -------------------------------------------------------------------------------- */

  function classSize(save) { return deps().DRules.classSize(save.league && save.league.rules, nTeams(save)); }
  function usedIds(save) {
    var ids = {};
    (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || [], prospects(save)).forEach(function (p) { ids[p.id] = true; });
    return ids;
  }

  // regen (Commissioner Mode's regenerated class, 1, 2, …): its own streams and ids; quiet: no news
  function generateClass(save, D, regen, quiet) {
    var d = deps(), s = store(save), seed = s.seed + (regen ? ':regen' + regen : ''), size = classSize(save);
    var share = d.Personnel.share(save.league && save.league.rules, 'players');     // the Players setting (scripts/personnel.js)
    var DRl = d.DRules, lr = save.league && save.league.rules, AW = (typeof HDRatingConfig !== 'undefined' ? HDRatingConfig : require('../data/rating-config.js')).DRAFT.AGE_WEIGHTS;   // eslint-disable-line no-undef
    // class quality (a 'random' level is drawn on its own stream) and ages: the standard class passes neither
    var level = DRl.qualityLevel(lr, d.R.rng('draft-quality:' + seed + ':' + D).next()), gen = { size: size, gender: share };
    if (level !== 'normal') gen.quality = DRl.QUALITY[level];
    if (!DRl.agesStandard(lr)) gen.ages = DRl.ageWeights(lr, AW);
    var rated = d.Ratings.generateDraftClass(seed + ':' + D, gen);
    var ids = usedIds(save), used = {}, list = [];
    (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || [], prospects(save)).forEach(function (p) { if (p.firstName) used[d.Identity.fold(fullName(p))] = true; });
    var jr = d.R.rng('draft-jersey:' + seed + ':' + D);
    rated.forEach(function (r, i) {
      var base = 'pl-dr' + D + (regen ? 'g' + regen : '') + '-' + pad3(i + 1), id = base, k = 1;
      while (ids[id]) id = base + '-' + (k++);
      var p = {
        id: id, teamId: null, gender: r.gender || 'M', position: r.position, age: r.age, overall: r.overall, potential: r.potential,
        archetype: r.archetype, archetypeSecondary: r.archetypeSecondary, attributes: r.attributes, jerseyNumber: jr.pick(JERSEYS),
        heightIn: r.heightIn, portrait: d.Portraits.generate(id + ':draft', { female: r.gender === 'F' })
      };
      var who = d.Identity.generateIdentity(p, seed + ':draft', { used: used });
      Object.keys(who).forEach(function (key) { p[key] = who[key]; });
      // entering the league now: the pathway ends at today's age (experience 0)
      if (p.pathway) {
        p.pathway.entryAge = p.age;
        if (p.pathway.type === 'ncaa') p.pathway.collegeYears = clamp(p.age - 18, 1, 5);
      }
      used[d.Identity.fold(fullName(p))] = true;
      ids[id] = true;
      list.push(p);
    });
    d.Bio.addBios(list, seed + ':draft', D);          // ages on opening day of the rookie season
    d.Morale.addPersonalities(list, seed + ':draft');
    d.Mental.addMissing(list, seed + ':draft');
    d.Tendencies.addMissing(list, seed + ':draft');
    list.forEach(function (p) { p.experience = 0; p.debut = null; p.relatives = []; p.prospect = { year: D }; });
    // Player Life Events (scripts/family.js): siblings / sons and daughters of players in the league's history, once per class
    if (d.Family) d.Family.assign(save, list, 'draft:' + D, today(save));
    // a new class replaces the previous one (that draft is complete: its players moved on)
    s.prospects = s.prospects.filter(function (p) { return p.prospect && p.prospect.year === D; }).concat(list);
    var y = s.years[D] = { year: D, status: 'scheduled', revealed: today(save), size: list.length, ids: list.map(function (p) { return p.id; }),
      board: null, mock: null, lottery: null, order: null, selections: [], undrafted: [], quality: level };
    // the rookie draft is off: the class is the year's incoming players, free agents on draft night
    if (!draftOn(save)) { y.status = 'skipped'; y.noDraft = true; }
    refreshBoard(save, D);
    if (quiet) return y;
    newsClass(save, y);
    if (d.Family) d.Family.prospectNews(save, list, { year: D, freeAgent: !draftOn(save) });
    return y;
  }

  /* --- Big Board ----------------------------------------------------------------------------------- */

  /**
   * One evaluation score (board points; higher is better). Ability, ceiling, age, size for the
   * position, athleticism, versatility and best skills. -> { score, parts }
   */
  function evaluate(p) {
    var a = p.attributes || {}, g = p.gender === 'F' ? 'F' : 'M';
    var mid = HEIGHT_MID[g][p.position] || HEIGHT_MID[g].SF;
    var size = clamp((p.heightIn - mid) * 0.6, -2.5, 2.5);
    var ath = ((a.speed || 50) + (a.agility || 50) + (a.vertical || 50) + (a.strength || 50)) / 4;
    var skills = deps().Ratings.SKILLS.map(function (k) { return a[k] || 0; }).sort(function (x, y) { return y - x; });
    var strong = skills.filter(function (v) { return v >= 70; }).length;
    var parts = {
      ability: 0.34 * p.overall,
      ceiling: 0.42 * p.potential,
      age: (21 - (p.age || 21)) * 1.1,
      size: size,
      athleticism: (ath - 60) * 0.06,
      versatility: Math.min(3, strong * 0.35) + (p.archetypeSecondary ? 0.5 : 0),
      skill: ((skills[0] + skills[1] + skills[2]) / 3 - 72) * 0.05
    };
    var score = Object.keys(parts).reduce(function (s, k) { return s + parts[k]; }, 0);
    return { score: Math.round(score * 100) / 100, parts: parts };
  }

  /**
   * A prospect as one team's scouts see it (scripts/team-ops.js): the same player with the
   * perceived overall and potential. Without team operations, the player itself.
   */
  function teamOps() { return typeof module === 'object' && module.exports ? require('./team-ops.js') : (typeof self !== 'undefined' ? self.HDTeamOps : null); }
  function view(save, teamId, p) {
    var T = teamOps();
    if (!p || !T || !save.teamOps || !teamId) return p;
    var s = T.scouted(save, teamId, p), v = Object.create(p);
    v.overall = s.overall; v.potential = s.potential;
    return v;
  }

  // Recomputes the board (ranked by the user's scouts); ranks move (prev kept) only when the order really changes. -> board
  function refreshBoard(save, D) {
    var y = yearRec(save, D);
    if (!y || !y.ids) return null;
    var rows = y.ids.map(function (id) { var p = anyPlayer(save, id); return p ? { id: id, score: evaluate(view(save, save.userTeamId, p)).score } : null; }).filter(Boolean);
    rows.sort(function (a, b) { return b.score - a.score || (a.id < b.id ? -1 : 1); });
    var old = {};
    if (y.board) y.board.rows.forEach(function (r) { old[r.id] = r; });
    var moved = false;
    rows = rows.map(function (r, i) {
      var o = old[r.id], rank = i + 1;
      if (!y.board) return { id: r.id, rank: rank, prev: null, score: r.score };
      if (!o) { moved = true; return { id: r.id, rank: rank, prev: null, score: r.score }; }
      if (o.rank !== rank) { moved = true; return { id: r.id, rank: rank, prev: o.rank, score: r.score }; }
      return { id: r.id, rank: rank, prev: o.prev, score: r.score };
    });
    if (!y.board) y.board = { date: today(save), changed: today(save), rows: rows };
    else if (moved) { newsRisers(save, y, rows); y.board = { date: today(save), changed: today(save), rows: rows }; }
    else y.board.date = today(save);
    return y.board;
  }

  /** Big Board rows with the prospects (available ones first by rank; drafted ones keep their rank). */
  function board(save, D) {
    var y = yearRec(save, D);
    if (!y || !y.board) return [];
    var taken = {};
    (y.selections || []).forEach(function (s) { taken[s.playerId] = s; });
    return y.board.rows.map(function (r) {
      var p = anyPlayer(save, r.id);
      return { id: r.id, rank: r.rank, prev: r.prev, score: r.score, player: p, selection: taken[r.id] || null,
        move: r.prev == null ? 'new' : r.prev > r.rank ? 'up' : r.prev < r.rank ? 'down' : 'same', delta: r.prev == null ? null : r.prev - r.rank };
    }).filter(function (r) { return r.player; });
  }
  function available(save, D) {
    return board(save, D).filter(function (r) { return !r.selection && r.player.prospect; });
  }

  /** Background label: college / program / club (never invented stats). */
  function background(p) {
    if (!p) return '—';
    var pw = p.pathway;
    if (p.college) return p.college;
    if (!pw) return '—';
    var N = deps().Identity, label = N.pathwayLabel(p);
    return label.replace(/^Professional club abroad · /, 'Pro club · ').replace(/^Professional club · /, 'Pro club · ').replace(/^Basketball academy · /, 'Academy · ');
  }

  /* --- draft order ---------------------------------------------------------------------------------- */

  function seasonRec(save) { return deps().Schedule.season(save, save.calendar.seasonYear); }
  function record(save, teamId) {
    var st = save.standings && save.standings[teamId];
    return st ? { w: st.wins || 0, l: st.losses || 0 } : { w: 0, l: 0 };
  }
  function coin(save, D, teamId) { return deps().R.hash(store(save).seed + ':order:' + D + ':' + teamId) / 4294967296; }

  // Roster strength rank 0..1 (top-8 overall), the projection's prior before many games are played
  function strengthPrior(save) {
    var rows = (save.teams || []).map(function (t) {
      var top = roster(save, t.id).map(function (p) { return p.overall; }).sort(function (a, b) { return b - a; }).slice(0, 8);
      return { id: t.id, v: top.length ? top.reduce(function (s, x) { return s + x; }, 0) / top.length : 0 };
    }).sort(function (a, b) { return a.v - b.v; });
    var out = {}, N = rows.length;
    rows.forEach(function (r, i) { out[r.id] = N > 1 ? 0.3 + 0.4 * i / (N - 1) : 0.5; });
    return out;
  }

  // Teams by record, worst first. projected: blend the record with roster strength early in the season.
  function byRecord(save, D, ids, projected) {
    var prior = projected ? strengthPrior(save) : null;
    return ids.map(function (id) {
      var r = record(save, id), g = r.w + r.l;
      var key = projected ? (r.w + CONFIG.prior * prior[id]) / (g + CONFIG.prior) : (g ? r.w / g : 0.5);
      return { id: id, key: key, coin: coin(save, D, id) };
    }).sort(function (a, b) { return a.key - b.key || a.coin - b.coin; }).map(function (x) { return x.id; });
  }

  /**
   * Who is in the playoffs. official: the postseason exists and every play-in is decided (the seeds
   * are final; teams with a first-round bye count); otherwise a provisional read of the standings
   * (each pool's playoff places: conference, or league-wide).
   * -> { official, ids: { teamId: true } }
   */
  function playoffTeams(save) {
    var d = deps(), s = seasonRec(save), out = {}, Y = save.calendar.seasonYear;
    if (!s) return { official: false, ids: out };
    var f = (typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js')).ofSeason(s), Q = Math.pow(2, f.split ? f.rounds - 1 : f.rounds) - (f.split ? f.byes / 2 : f.byes);
    var seeds = s.postseason && s.postseason.seeds;
    if (seeds && Object.keys(seeds).length && Object.keys(seeds).every(function (p) { return seeds[p].length <= Q; })) {
      Object.keys(seeds).forEach(function (p) { seeds[p].slice(0, Q).forEach(function (id) { out[id] = true; }); });
      return { official: true, ids: out };
    }
    var pools = [];
    if (!f.split) pools = ['league'];
    else Object.keys(s.teams || {}).forEach(function (id) { var c = s.teams[id].conference; if (pools.indexOf(c) === -1) pools.push(c); });
    pools.forEach(function (c) {
      var order = d.Standings && d.Standings.poolOrder ? d.Standings.poolOrder(save, Y, c) : [];
      order.slice(0, Q).forEach(function (id) { out[id] = true; });
    });
    return { official: false, ids: out };
  }

  // Drawing weights for L lottery teams (the rules' format: weighted, equal or custom odds)
  function lotteryWeights(L, save) { return deps().DRules.weights(save ? save.league.rules : null, L); }
  // P(team i gets pick k) for k = 1..draws, drawing without replacement by weight (HDDraftRules.oddsTable)
  function lotteryOdds(weights, draws) {
    var t = deps().DRules.oddsTable(weights, draws);
    return t.slots.map(function (row) { return row.slice(0, draws); });
  }
  function drawsFor(save, field) { return deps().DRules.draws(save.league.rules, field.teams.length, field.weights); }

  /** The lottery's state. -> { key: 'upcoming'|'awaiting'|'completed'|'disabled', label, date, detail } */
  function lotteryStatus(save, D) {
    D = D == null ? currentYear(save) : D;
    var y = yearRec(save, D), date = lotteryOn(save, D);
    if (y && y.lottery) return { key: 'completed', label: 'Completed', date: y.lottery.date, detail: 'Held ' + deps().Season.formatDate(y.lottery.date, 'medium') + '.' };
    if (y && (y.status === 'skipped' || y.status === 'complete')) return { key: 'disabled', label: 'Not held', date: null, detail: noDraft(y) ? 'The rookie draft is off this year (League Rules › Draft & Lottery).' : 'No lottery was held for this draft.' };
    // no lottery by rule: the order follows the standings (League Rules › Draft & Lottery)
    if (!deps().DRules.lotteryOn(save.league.rules)) return { key: 'off', label: 'No lottery', date: null, detail: 'No lottery: the draft order follows the regular-season standings, worst record first.' };
    if (lotteryBlocked(save, D)) return { key: 'upcoming', label: 'Upcoming', date: date, detail: 'Held after the expansion draft' + (date ? ' (' + deps().Season.formatDate(date, 'medium') + ')' : ', once the Finals end') + '.' };
    var fld = lotteryField(save, D);
    if (fld.official && fld.teams.length < 2) return { key: 'disabled', label: 'Disabled', date: null, detail: 'Fewer than two teams are eligible for the lottery: the order follows the standings.' };
    var ready = fld.official;
    if (cmp(today(save), date) >= 0 && ready) return { key: 'awaiting', label: 'Awaiting Results', date: date, detail: 'The lottery is held today.' };
    if (cmp(today(save), date) >= 0) return { key: 'upcoming', label: 'Upcoming', date: date, detail: 'Held once the regular season and play-in are complete.' };
    return { key: 'upcoming', label: 'Upcoming', date: date, detail: 'Scheduled for ' + deps().Season.formatDate(date, 'medium') + '.' };
  }

  /** Lottery teams in pre-lottery order with their weights (official once the playoff field is set). */
  /**
   * Lottery teams in pre-lottery order, the rest of round 1 (playoff), and the drawing weights.
   * Eligibility (League Rules): non-playoff teams (official once the playoff field is set), the
   * bottom N records or every franchise (official once the regular season is over). New franchises
   * in an expansion year stay out. Without a lottery the same field orders round 1 by record.
   */
  function lotteryField(save, D) {
    var r = rules(save), newIds = joining(save, D), done = regularDone(save);
    var ids = (save.teams || []).map(function (t) { return t.id; }).filter(function (id) { return newIds.indexOf(id) === -1; });
    var lot, rest, official;
    if (r.lotteryEligibility === 'non-playoff') {
      var po = playoffTeams(save), proj = !po.official && !done;
      lot = byRecord(save, D, ids.filter(function (id) { return !po.ids[id]; }), proj);
      rest = byRecord(save, D, ids.filter(function (id) { return po.ids[id]; }), proj);
      official = po.official;
    } else {
      var all = byRecord(save, D, ids, !done), n = r.lotteryEligibility === 'all' ? all.length : Math.min(r.lotteryBottom, all.length);
      lot = all.slice(0, n); rest = all.slice(n); official = done;
    }
    return { official: official, teams: lot, playoff: rest, weights: lotteryWeights(lot.length, save) };
  }
  function regularDone(save) {
    var s = seasonRec(save);
    return !!s && s.games.filter(function (g) { return g.phase === 'regular'; }).every(function (g) { return g.status === 'final' || g.status === 'canceled'; });
  }

  /** Holds the lottery (once). -> { ran, reason?, lottery } */
  function runLottery(save, opts) {
    opts = opts || {};
    var D = currentYear(save), y = yearRec(save, D);
    if (!y) return { ran: false, reason: 'no-class' };
    if (y.lottery) return { ran: false, reason: 'done', lottery: y.lottery };
    if (lotteryBlocked(save, D)) return { ran: false, reason: 'expansion' };
    var st = lotteryStatus(save, D);
    if (st.key === 'disabled' || st.key === 'off') return { ran: false, reason: st.key };
    if (!opts.force && st.key !== 'awaiting') return { ran: false, reason: 'not-yet' };
    var f = lotteryField(save, D);
    if (!f.official) return { ran: false, reason: 'field-not-set' };
    var r = deps().R.rng('draft-lottery:' + store(save).seed + ':' + D);
    var draws = drawsFor(save, f), left = f.teams.map(function (id, i) { return { id: id, w: f.weights[i] }; }), drawn = [];
    var locks = rigLocks(save, D, f), order;
    function drawOne() {
      var total = left.reduce(function (s, x) { return s + x.w; }, 0), x = r.next() * total, i = 0;
      for (; i < left.length - 1; i++) { x -= left[i].w; if (x <= 0 && left[i].w > 0) break; }
      while (!(left[i].w > 0) && i > 0) i--;              // a 0% team is never drawn (custom odds)
      var id = left[i].id; left.splice(i, 1);
      return id;
    }
    if (!locks) {
      for (var k = 0; k < draws; k++) drawn.push(drawOne());
      order = drawn.concat(f.teams.filter(function (id) { return drawn.indexOf(id) === -1; }));
    } else {
      // Commissioner Mode: locked positions are fixed; the other drawn spots are drawn as usual
      // among the unlocked teams, and the positions after the draws follow the pre-lottery order
      var lockedIds = Object.keys(locks).map(function (k) { return locks[k]; });
      left = left.filter(function (x) { return lockedIds.indexOf(x.id) === -1; });
      order = [];
      for (var q = 1; q <= f.teams.length; q++) {
        if (locks[q]) order.push(locks[q]);
        else if (q <= draws && left.length) order.push(drawOne());
        else { var nx = left.shift(); if (nx) order.push(nx.id); }
      }
      drawn = order.slice(0, draws);
    }
    var odds = {}, table = lotteryOdds(f.weights, draws);
    f.teams.forEach(function (id, i) { odds[id] = table[i].map(function (p) { return Math.round(p * 10000) / 10000; }); });
    y.lottery = { date: opts.date || today(save), teams: f.teams.slice(), weights: f.weights.slice(), drawn: drawn, order: order, odds: odds };
    if (locks) y.lottery.rigged = true;
    newsLottery(save, y);
    settleProtections(save, D, y.lottery.date);
    return { ran: true, lottery: y.lottery };
  }

  /**
   * Commissioner Mode's lottery locks for draft D (save.commissioner.lottery = { year, locks: { position: teamId } },
   * set through HDCommissioner.rigLottery), checked against the field: -> { position: teamId } | null.
   * Only positions 1..L of teams in the field, each team once; anything else is ignored.
   */
  function rigLocks(save, D, f) {
    var rg = save.commissioner && save.commissioner.lottery;
    if (!rg || rg.year !== D || !rg.locks) return null;
    var out = {}, seen = {}, n = 0;
    Object.keys(rg.locks).forEach(function (k) {
      var pos = Number(k), id = rg.locks[k];
      if (!(pos >= 1 && pos <= f.teams.length && pos === Math.floor(pos)) || f.teams.indexOf(id) === -1 || seen[id]) return;
      seen[id] = true; out[pos] = id; n++;
    });
    return n ? out : null;
  }

  /**
   * The draft order. mode: 'projected' (season under way: record so far + roster strength) ·
   * 'final' (the standings are final, the lottery is pending) · 'official' (after the lottery,
   * or when there's none) · 'complete'.
   * -> { year, mode, label, rows: [Row] }
   * Row = { overall, round, pick, pickId, originalTeamId, ownerId, record, lottery (bool), seed (pre-lottery spot),
   *         odds: [p1..pk] | null, jump (spots gained in the lottery), protection, status, selection }
   */
  function order(save, D) {
    D = D == null ? currentYear(save) : D;
    var d = deps(), y = yearRec(save, D), book = d.Trades.picks(save);
    if (!y || y.status === 'skipped') return { year: D, mode: 'none', label: 'No draft', rows: [] };
    var lot = lotteryStatus(save, D), field = lotteryField(save, D), r1, r2, mode;
    var newIds = joining(save, D), ids = (save.teams || []).map(function (t) { return t.id; }).filter(function (id) { return newIds.indexOf(id) === -1; });
    var done = regularDone(save);
    if (y.order) {
      mode = y.status === 'complete' ? 'complete' : 'official';
    } else if (y.lottery) mode = 'official';
    else if (lot.key === 'disabled') mode = 'official';
    else if (lot.key === 'off') mode = field.official ? 'official' : done ? 'final' : 'projected';     // no lottery: set once the field is
    else mode = field.official || done ? 'final' : 'projected';
    var seeds = {}, odds = {};
    field.teams.forEach(function (id, i) { seeds[id] = i + 1; });
    var nDraw = lot.key === 'off' ? 0 : drawsFor(save, field), oddsTable = nDraw ? lotteryOdds(field.weights, nDraw) : null;
    if (oddsTable) field.teams.forEach(function (id, i) { odds[id] = oddsTable[i]; });
    if (lot.key === 'off') seeds = {};                    // no lottery positions
    if (y.lottery) {
      seeds = {}; odds = y.lottery.odds;
      y.lottery.teams.forEach(function (id, i) { seeds[id] = i + 1; });
      r1 = y.lottery.order.concat(byRecord(save, D, ids.filter(function (id) { return y.lottery.order.indexOf(id) === -1; }), false));
    } else r1 = field.teams.concat(field.playoff);
    // later rounds: every team by record, worst first
    r2 = byRecord(save, D, ids, mode === 'projected');
    var drawnN = y.lottery ? y.lottery.drawn.length : nDraw;
    r1 = placeExpansion(save, D, r1, field.teams.length, drawnN);
    r2 = placeExpansion(save, D, r2, field.teams.length, drawnN);
    var slots = [];
    if (y.order) {
      slots = y.order.map(function (pid) { var pk = book[pid]; return pk ? { pickId: pid, round: pk.round, team: pk.originalTeamId } : null; }).filter(Boolean);
    } else {
      r1.forEach(function (id) { slots.push({ pickId: d.Trades.pickId(D, 1, id), round: 1, team: id }); });
      for (var rd = 2; rd <= roundsOf(save); rd++) r2.forEach(function (id) { slots.push({ pickId: d.Trades.pickId(D, rd, id), round: rd, team: id }); });
    }
    var bySel = {};
    (y.selections || []).forEach(function (s) { bySel[s.pickId] = s; });
    var onClock = y.status === 'in-progress' ? (y.selections || []).length : -1;
    var counts = {};
    var rows = slots.map(function (sl, i) {
      var pk = book[sl.pickId], n = counts[sl.round] = (counts[sl.round] || 0) + 1, lottery = sl.round === 1 && seeds[sl.team] != null;
      var sel = bySel[sl.pickId] || null;
      var status = sel ? 'Selected' : i === onClock ? 'On the clock' : mode === 'projected' ? 'Projected' : mode === 'final' ? (lottery ? 'Lottery pending' : 'Set') : 'Official';
      if (!pk) status = 'Unavailable';
      return { overall: i + 1, round: sl.round, pick: n, pickId: sl.pickId, originalTeamId: sl.team, ownerId: pk ? pk.ownerId : sl.team,
        record: record(save, sl.team), lottery: lottery, seed: lottery ? seeds[sl.team] : null, odds: lottery ? odds[sl.team] || null : null,
        jump: y.lottery && lottery ? seeds[sl.team] - n : null, protection: pk ? d.Trades.protectionLabel(pk) + (d.Trades.swapLabel(save, pk) ? ' · ' + d.Trades.swapLabel(save, pk) : '') : 'Unprotected', status: status, selection: sel,
        pickStatus: pk ? pk.status : null };
    });
    var label = { projected: 'Projected order (standings to date)', final: lot.key === 'off' ? 'Final standings · playoff field pending' : 'Final standings · lottery pending', official: 'Official order', complete: 'Final draft order' }[mode];
    return { year: D, mode: mode, label: label, rows: rows };
  }

  /** Official slot (1..N within its round) of a pick in the current draft, once known; else null. Cheap (trade valuation). */
  var SLOTS = typeof WeakMap === 'function' ? new WeakMap() : null;
  function slotOf(save, pick) {
    if (!pick || !save.draft || !save.draft.years) return null;
    var D = currentYear(save), y = save.draft.years[D];
    if (!y || pick.year !== D || !(y.lottery || y.order)) return null;
    var key = today(save) + '|' + (y.order ? y.order.join(',') : y.lottery.order.join(','));
    var c = SLOTS && SLOTS.get(save);
    if (!c || c.key !== key) {
      var map = {};
      if (y.order) {
        var n = {};
        y.order.forEach(function (id) { var m = /-r(\d+)-/.exec(id); if (m) map[id] = n[m[1]] = (n[m[1]] || 0) + 1; });
      } else {
        var newIds = joining(save, D), ids = (save.teams || []).map(function (t) { return t.id; }).filter(function (id) { return newIds.indexOf(id) === -1; });
        var r1 = y.lottery.order.concat(byRecord(save, D, ids.filter(function (id) { return y.lottery.order.indexOf(id) === -1; }), false));
        r1 = placeExpansion(save, D, r1, y.lottery.teams.length, y.lottery.drawn.length);
        r1.forEach(function (id, i) { map[deps().Trades.pickId(D, 1, id)] = i + 1; });
        var later = placeExpansion(save, D, byRecord(save, D, ids, false), y.lottery.teams.length, y.lottery.drawn.length);
        for (var rd = 2; rd <= roundsOf(save); rd++) later.forEach(function (id, i) { map[deps().Trades.pickId(D, rd, id)] = i + 1; });
      }
      c = { key: key, map: map };
      if (SLOTS) SLOTS.set(save, c);
    }
    return c.map[pick.id] || null;
  }

  /* --- team needs and choices ------------------------------------------------------------------------ */

  // Under contract next season, by position (top 10 by overall) -> { depth: {pos: n}, best: {pos: ovr}, avg }
  function teamNeeds(save, teamId, D, extra) {
    var K = deps().Contracts, list = roster(save, teamId).filter(function (p) {
      var c = K.activeContract(save, p.id);
      return c && c.endSeason >= D;
    }).concat(extra || []);
    var top = list.slice().sort(function (a, b) { return b.overall - a.overall; }).slice(0, 10);
    var depth = {}, best = {};
    POSITIONS.forEach(function (pos) { depth[pos] = 0; best[pos] = 0; });
    top.forEach(function (p) { depth[p.position]++; best[p.position] = Math.max(best[p.position], p.overall); });
    var top8 = top.slice(0, 8), avg = top8.length ? top8.reduce(function (s, p) { return s + p.overall; }, 0) / top8.length : 60;
    return { depth: depth, best: best, avg: avg, size: list.length };
  }
  function dirOf(save, teamId, C) {
    try { return deps().Trades.direction(save, teamId, C); } catch (e) { return 'middle'; }
  }

  // A team's value for a prospect (board score + fit). -> { value, need, why: [..] }
  function teamValue(save, teamId, p, base, needs, dir) {
    var v = base, why = [], needBonus = 0;
    var gap = p.potential - p.overall;
    if (dir === 'rebuilding') v += 0.12 * gap - Math.max(0, p.age - 20) * 0.5;
    else if (dir === 'contending') v += 0.1 * (p.overall - 55);
    if (needs.depth[p.position] === 0) needBonus = 2.6;
    else if (needs.depth[p.position] === 1) needBonus = 1.4;
    else if (needs.best[p.position] < needs.avg - 3) needBonus = 0.8;
    v += needBonus;
    return { value: v, need: needBonus };
  }

  function fitText(p, ctx) {
    var bits = [], gap = p.potential - p.overall;
    if (ctx.bpa) bits.push('Best player available on the board');
    if (ctx.need >= 1.4) bits.push('fills a need at ' + POS_WORD[p.position] + (ctx.depth === 0 ? ' (none under contract next season)' : ''));
    else if (ctx.need > 0) bits.push('upgrades the ' + POS_WORD[p.position] + ' spot');
    if (ctx.dir === 'rebuilding' && gap >= 14) bits.push('a high-upside piece for a rebuilding roster');
    else if (ctx.dir === 'contending' && p.overall >= 62) bits.push('ready to contribute for a contender');
    else if (gap >= 20 && p.age <= 20) bits.push('a raw, long-term project with a high ceiling');
    else if (p.age >= 22 && gap <= 8) bits.push('a polished contributor with a limited ceiling');
    if (!bits.length) bits.push('value at this slot');
    var s = bits.join('; ');
    return s.charAt(0).toUpperCase() + s.slice(1) + '.';
  }

  /**
   * The prospect a team takes from `avail` (board rows). noise: seeded per pick (official draft).
   * -> { row, value, fit }
   */
  function choose(save, teamId, avail, D, opts) {
    opts = opts || {};
    var C = opts.C || null, dir = opts.dir || dirOf(save, teamId, C);
    var needs = teamNeeds(save, teamId, D, opts.extra);
    var r = opts.noiseSeed ? deps().R.rng(opts.noiseSeed) : null;
    var best = null;
    var own = !Ctl().human(save, teamId) && save.teamOps;           // CPU teams (and the user's, delegated or frozen) judge by their own scouts
    avail.forEach(function (row, i) {
      var p = own ? view(save, teamId, row.player) : row.player, base = own ? evaluate(p).score : row.score;
      var tv = teamValue(save, teamId, p, base, needs, dir);
      var v = tv.value + (r ? r.normal() * CONFIG.cpuNoise : 0);
      if (!best || v > best.v) best = { row: row, v: v, need: tv.need, idx: i, p: p };
    });
    if (!best) return null;
    return { row: best.row, value: best.v, fit: fitText(best.p, { bpa: best.idx === 0, need: best.need, depth: needs.depth[best.row.player.position], dir: dir }) };
  }

  /* --- mock draft ------------------------------------------------------------------------------------ */

  function mockSig(save, D, ord) {
    var y = yearRec(save, D), parts = [ord.mode];
    ord.rows.forEach(function (r) { parts.push(r.pickId + '>' + r.ownerId + (r.selection ? '=' + r.selection.playerId : '')); });
    (save.teams || []).forEach(function (t) { parts.push(t.id + ':' + roster(save, t.id).map(function (p) { return p.id + '/' + p.position + '/' + p.overall; }).sort().join(',')); });
    if (y && y.board) parts.push(y.board.rows.map(function (r) { return r.id; }).join(','));
    return deps().R.hash(parts.join('|')).toString(36);
  }

  /**
   * Both rounds projected (never a selection or a roster change). Recomputed only when its inputs
   * change (order, owners, rosters, the board, selections made). -> { year, sig, date, mode, picks, changed }
   * MockPick = { overall, round, pick, pickId, teamId (owner), originalTeamId, playerId, fit, rank }
   */
  function mock(save, D) {
    D = D == null ? currentYear(save) : D;
    var y = yearRec(save, D);
    if (!y || y.status === 'skipped' || y.status === 'complete') return { year: D, sig: null, date: null, mode: 'none', picks: [] };
    var ord = order(save, D), sig = mockSig(save, D, ord);
    if (y.mock && y.mock.sig === sig) return Object.assign({ year: D, mode: ord.mode, changed: false }, y.mock);
    var avail = available(save, D), taken = {}, extra = {}, C = null;
    try { C = deps().Trades.context(save); } catch (e) { C = null; }
    var picks = [];
    ord.rows.forEach(function (r) {
      if (r.selection) { picks.push({ overall: r.overall, round: r.round, pick: r.pick, pickId: r.pickId, teamId: r.selection.teamId, originalTeamId: r.originalTeamId, playerId: r.selection.playerId, fit: 'Selected.', rank: null, made: true }); return; }
      var left = avail.filter(function (a) { return !taken[a.id]; });
      var c = choose(save, r.ownerId, left, D, { C: C, extra: extra[r.ownerId] });
      if (!c) return;
      taken[c.row.id] = true;
      (extra[r.ownerId] = extra[r.ownerId] || []).push(c.row.player);
      picks.push({ overall: r.overall, round: r.round, pick: r.pick, pickId: r.pickId, teamId: r.ownerId, originalTeamId: r.originalTeamId, playerId: c.row.id, fit: c.fit, rank: c.row.rank });
    });
    var prev = y.mock;
    y.mock = { sig: sig, date: today(save), picks: picks };
    return { year: D, sig: sig, date: y.mock.date, mode: ord.mode, picks: picks, changed: true, prev: prev };
  }

  /* --- the official draft ------------------------------------------------------------------------------ */

  /**
   * Can the draft start now? -> { canStart, key, message }
   * keys: 'none' | 'season' | 'playoffs' | 'lottery' | 'before-date' | 'ready' | 'in-progress' | 'complete' | 'skipped'
   */
  function status(save, D) {
    D = D == null ? currentYear(save) : D;
    var y = yearRec(save, D), S = deps().Season, ph = save.calendar.phase, dd = draftDate(D);
    if (!y) return { canStart: false, key: 'none', message: 'No draft class yet.' };
    if (y.status === 'skipped') return { canStart: false, key: 'skipped', message: noDraft(y) ? 'The rookie draft is off (League Rules › Draft & Lottery): this year’s ' + (y.ids || []).length + ' incoming players ' + (y.released ? 'entered free agency on ' + S.formatDate(y.released, 'medium') + '.' : 'enter free agency on draft night, ' + S.formatDate(dd, 'medium') + '.') : 'No draft was held this year: the save started after draft night.' };
    if (y.status === 'complete') return { canStart: false, key: 'complete', message: 'The ' + D + ' draft is complete.' };
    if (y.status === 'in-progress') return { canStart: false, key: 'in-progress', message: 'The draft is under way.' };
    if (ph === 'preseason' || ph === 'regular-season') return { canStart: false, key: 'season', message: 'Draft unavailable during the regular season. The draft opens on ' + S.formatDate(dd, 'medium') + ', after the lottery and the Finals.' };
    var lot = lotteryStatus(save, D);
    if (ph === 'playoffs') {
      if (lot.key !== 'completed' && lot.key !== 'disabled' && lot.key !== 'off') return { canStart: false, key: 'lottery', message: 'Waiting for the draft lottery (' + (lot.date ? S.formatDate(lot.date, 'medium') : 'after the play-in') + ') and the Finals.' };
      return { canStart: false, key: 'playoffs', message: 'Waiting for the Finals to finish. Draft night is ' + S.formatDate(dd, 'medium') + '.' };
    }
    if (lot.key !== 'completed' && lot.key !== 'disabled' && lot.key !== 'off') return { canStart: false, key: 'lottery', message: lotteryBlocked(save, D) ? 'Waiting for the expansion draft, then the draft lottery.' : 'Waiting for the draft lottery.' };
    if (cmp(today(save), dd) < 0) return { canStart: false, key: 'before-date', message: 'Draft night is ' + S.formatDate(dd, 'medium') + '. Advance to the Draft to begin.' };
    return { canStart: true, key: 'ready', message: 'Draft night: the ' + D + ' draft is ready to begin.' };
  }

  /** Starts the official draft (the order is fixed from here; owners are still read pick by pick). */
  function start(save) {
    var D = currentYear(save), y = yearRec(save, D), st = status(save, D);
    if (!st.canStart) return { ok: false, reason: st.key, message: st.message };
    settleProtections(save, D);
    var ord = order(save, D);
    y.order = ord.rows.filter(function (r) { return r.pickStatus === 'active'; }).map(function (r) { return r.pickId; });
    y.status = 'in-progress';
    y.selections = [];
    y.started = today(save);
    return { ok: true };
  }

  /** The pick on the clock. -> { index, overall, round, pick, pickId, ownerId, originalTeamId, user } | null */
  /**
   * Commissioner Mode (scripts/commissioner.js): a created player joins the upcoming class
   * while it's still open (scheduled, or a no-draft class not yet released). -> { ok, reason, year }
   */
  function addProspect(save, p) {
    var D = currentYear(save), y = yearRec(save, D);
    if (!y || !(y.status === 'scheduled' || (y.status === 'skipped' && y.noDraft && !y.released))) return { ok: false, reason: 'The ' + D + ' draft class isn’t open.' };
    p.teamId = null; p.experience = 0; p.debut = null; p.prospect = { year: D };
    if (!Array.isArray(p.relatives)) p.relatives = [];
    delete p.draft; delete p.fa; delete p.agentId;
    store(save).prospects.push(p);
    y.ids.push(p.id); y.size = y.ids.length;
    refreshBoard(save, D);
    return { ok: true, year: D };
  }

  // the class can still change: not drafted yet (a no-draft class until it's released)
  function classOpen(y) { return !!y && (y.status === 'scheduled' || y.status === 'in-progress' || (y.status === 'skipped' && y.noDraft && !y.released)); }
  // a prospect leaves the league's records: family links to it go, a birth it fulfilled waits again
  function forget(save, id) {
    var f = save.family;
    if (f && Array.isArray(f.links)) f.links = f.links.filter(function (l) { return l.a !== id && l.b !== id; });
    if (f && Array.isArray(f.births)) f.births.forEach(function (b) { if (b.childId === id) b.childId = null; });
  }
  /**
   * Commissioner Mode (scripts/commissioner.js): removes a prospect not yet drafted from the
   * current class (scheduled or under way). The record is deleted (never drafted, never signed). -> { ok, reason }
   */
  function removeProspect(save, id) {
    var D = currentYear(save), y = yearRec(save, D), p = prospectById(save, id);
    if (!classOpen(y)) return { ok: false, reason: 'The ' + D + ' draft class can’t change any more.' };
    if (!p || !p.prospect || p.prospect.year !== D) return { ok: false, reason: 'Not a prospect in the ' + D + ' class.' };
    store(save).prospects = prospects(save).filter(function (q) { return q.id !== id; });
    y.ids = y.ids.filter(function (x) { return x !== id; }); y.size = y.ids.length;
    forget(save, id);
    y.mock = null;
    refreshBoard(save, D);
    return { ok: true, year: D, player: p };
  }
  /**
   * Commissioner Mode: a new class for a draft that hasn't started (scheduled, or a no-draft class
   * not yet released). Every current prospect is removed (created ones too); the new class is
   * generated by the same pipeline on its own streams (ids 'pl-dr<D>g<n>-NNN') without news. The
   * lottery and settled protections / swaps stay. -> { ok, reason, year, removed: [id], gen }
   */
  function regenerateClass(save) {
    var D = currentYear(save), y = yearRec(save, D);
    if (!y || !(y.status === 'scheduled' || (y.status === 'skipped' && y.noDraft && !y.released))) return { ok: false, reason: y && y.status === 'in-progress' ? 'The draft has started: the class can’t be regenerated.' : 'The ' + D + ' draft class can’t be regenerated.' };
    var removed = prospects(save).filter(function (p) { return p.prospect && p.prospect.year === D; }).map(function (p) { return p.id; });
    removed.forEach(function (id) { forget(save, id); });
    store(save).prospects = prospects(save).filter(function (p) { return !(p.prospect && p.prospect.year === D); });
    var keep = { lottery: y.lottery, protectionsSettled: y.protectionsSettled, swapsSettled: y.swapsSettled }, gen = (y.regenerated || 0) + 1;
    var ny = generateClass(save, D, gen, true);
    Object.keys(keep).forEach(function (k) { if (keep[k] !== undefined) ny[k] = keep[k]; });
    ny.regenerated = gen;
    if (y.status === 'skipped') { ny.status = 'skipped'; ny.noDraft = true; }
    return { ok: true, year: D, removed: removed, gen: gen };
  }

  function Ctl() { return typeof HDControl !== 'undefined' ? HDControl : require('./control.js'); }
  function current(save) {
    var D = currentYear(save), y = yearRec(save, D);
    if (!y || y.status !== 'in-progress') return null;
    var i = y.selections.length;
    if (i >= y.order.length) return null;
    var pk = deps().Trades.pickById(save, y.order[i]);
    var n = y.order.slice(0, i + 1).filter(function (id) { var x = deps().Trades.pickById(save, id); return x && x.round === pk.round; }).length;
    return { index: i, overall: i + 1, round: pk.round, pick: n, pickId: pk.id, ownerId: pk.ownerId, originalTeamId: pk.originalTeamId, user: Ctl().human(save, pk.ownerId) };
  }
  /** Picks still to come for a team in the draft under way (or the whole order before it starts). */
  function upcomingFor(save, teamId) {
    var D = currentYear(save), y = yearRec(save, D);
    if (!y || y.status === 'complete' || y.status === 'skipped') return [];
    return order(save, D).rows.filter(function (r) { return !r.selection && r.ownerId === teamId && r.pickStatus === 'active'; });
  }

  function freeJersey(save, teamId, n) {
    var taken = {}; roster(save, teamId).forEach(function (q) { taken[q.jerseyNumber] = true; });
    var Jy = typeof HDJerseys !== 'undefined' ? HDJerseys : typeof module === 'object' && module.exports ? require('./jerseys.js') : null;  // eslint-disable-line no-undef
    if (Jy) return Jy.pick(save, teamId, n, taken, JERSEYS);     // never a number the franchise retired
    if (!taken[n]) return n;
    for (var i = 0; i < JERSEYS.length; i++) if (!taken[JERSEYS[i]]) return JERSEYS[i];
    for (var j = 0; j < 100; j++) if (!taken[j]) return j;
    return n;
  }
  function iso(y, m, d) { return deps().Season.isoDate(y, m, d); }

  /*
   * Rookie contract, signed on draft night (data/contract-rules.js). Rookie scale on: round 1 →
   * the scale by slot (scaled to the league's size: the last first-round pick earns the last scale
   * share in any league) for rookieYears seasons, team options on the last rookieOptionYears
   * (HDDraftRules.rookieTerms; default 4 seasons, options in 3 and 4); later rounds → a
   * laterRoundYears-season minimum (default 2), every season after the first non-guaranteed.
   * Contracts already signed never change. Rookie scale off: the market asking price
   * (HDFreeAgency.demand), any round, with the usual annual raise.
   */
  function signRookie(save, p, teamId, round, slot, D, date) {
    var d = deps(), K = d.Contracts, Rules = d.Rules, cap = (save.finances && save.finances.config && save.finances.config.salaryCap) || save.league.rules.salaryCap;
    var names = {}; var t = teamById(save, teamId); if (t) names[teamId] = t.fullName;
    if (rules(save).rookieScale === 'off') {
      var dm = d.FA.demand(save, p, null), yrs = [], amt = dm.salary;
      for (var k = 0; k < dm.years; k++) { yrs.push(Math.min(dm.maximum, amt)); amt = Math.round(amt * (1 + Rules.raiseOf(save.league.rules))); }
      return K.sign(save, p.id, yrs, { teamId: teamId, date: date, startSeason: D, type: dm.isMinimum ? 'minimum' : 'veteran',
        eventKey: 'draft-signing:' + D + ':' + p.id, teamNames: names });
    }
    if (round === 1) {
      var N = Math.max(2, nTeams(save)), scaled = N === 30 ? slot : 1 + (slot - 1) * 29 / (N - 1);
      var terms = d.DRules.rookieTerms(save.league.rules), base = Rules.rookieScale(scaled, cap), sal = base, list = [];
      for (var i = 0; i < terms.years; i++) { sal = i === 0 ? base : Math.round(sal * terms.raises[i]); list.push(sal); }
      var opts = {};
      terms.optionSeasons.forEach(function (n) { opts[n - 1] = 'team'; });
      var c = K.sign(save, p.id, list, { teamId: teamId, date: date, startSeason: D, type: 'rookie-scale', options: opts, forceTxType: 'signed-rookie-scale',
        eventKey: 'draft-signing:' + D + ':' + p.id, teamNames: names });
      // rookie-scale options are decided a year ahead (as for rookie deals at the league's creation)
      if (c) c.years.forEach(function (y) { if (y.option) y.optionDeadline = deps().Season.dates(y.seasonYear - 1).optionDecideAhead; });
      return c;
    }
    var later = d.DRules.rookieTerms(save.league.rules).laterYears, mins = [];
    for (var m = 0; m < later; m++) mins.push(Rules.minimumFor(m, cap, save.league.rules));
    var c2 = K.sign(save, p.id, mins, { teamId: teamId, date: date, startSeason: D, type: 'minimum',
      eventKey: 'draft-signing:' + D + ':' + p.id, teamNames: names });
    if (c2 && d.FinRules && d.FinRules.guaranteeAllowed(save.league.rules, 'none')) c2.years.slice(1).forEach(function (y) { y.guarantee = 'none'; y.guaranteedAmount = null; y.guaranteeDate = Rules.guaranteeDate(y.seasonYear); });
    return c2;
  }

  /**
   * Makes the current selection. playerId: the user's choice (only when the user is on the clock), or
   * a CPU team's (opts.auto). -> { ok, reason?, selection }
   */
  function select(save, playerId, opts) {
    opts = opts || {};
    var d = deps(), D = currentYear(save), y = yearRec(save, D), cur = current(save);
    if (!cur) return { ok: false, reason: 'not-in-progress' };
    if (cur.user && !opts.auto && !opts.user && !opts.commissioner) return { ok: false, reason: 'user-pick' };
    if (!cur.user && opts.user) return { ok: false, reason: 'not-your-pick' };
    var p = prospectById(save, playerId);
    if (!p || !p.prospect || p.prospect.year !== D || y.selections.some(function (s) { return s.playerId === playerId; })) return { ok: false, reason: 'unavailable' };
    var team = teamById(save, cur.ownerId);
    if (!team) return { ok: false, reason: 'no-team' };
    // dated draft night when it's held automatically (before the rollover, or after draft night passed)
    var date = y.heldOn || (cmp(today(save), draftDate(D)) >= 0 ? today(save) : draftDate(D));
    var age = p.birthDate && d.Season.ageOn ? d.Season.ageOn(p.birthDate, date) : p.age;
    var row = (y.board ? y.board.rows : []).filter(function (r) { return r.id === p.id; })[0];
    var sel = { overall: cur.overall, round: cur.round, pick: cur.pick, pickId: cur.pickId, teamId: cur.ownerId, originalTeamId: cur.originalTeamId,
      playerId: p.id, name: fullName(p), position: p.position, age: age, ovr: p.overall, pot: p.potential, background: background(p),
      nationality: p.nationality || null, rank: row ? row.rank : null, date: date, auto: !!opts.auto && cur.user, user: cur.user };
    if (opts.commissioner && !cur.user) sel.commissioner = true;       // a commissioner's choice for another team (manual or forced)
    // the player joins the league
    store(save).prospects = prospects(save).filter(function (q) { return q.id !== p.id; });
    delete p.prospect;
    p.teamId = cur.ownerId;
    p.jerseyNumber = freeJersey(save, cur.ownerId, p.jerseyNumber);
    p.draft = { year: D, round: cur.round, pick: cur.pick, overall: cur.overall, teamId: cur.ownerId, teamName: team.fullName };
    save.players.push(p);
    var pk = d.Trades.pickById(save, cur.pickId);
    if (pk) { pk.status = 'used'; pk.usedBy = p.id; }
    y.selections.push(sel);
    var names = {}; names[cur.ownerId] = team.fullName;
    if (cur.originalTeamId !== cur.ownerId) { var ot = teamById(save, cur.originalTeamId); if (ot) names[cur.originalTeamId] = ot.fullName; }
    d.Tx.log(save, { type: 'drafted', key: 'drafted:' + p.id, date: date, playerIds: [p.id], toTeamIds: [cur.ownerId], pickIds: [cur.pickId], teamNames: names,
      meta: { year: D, round: cur.round, pick: cur.pick, overall: cur.overall, originalTeamId: cur.originalTeamId } });
    signRookie(save, p, cur.ownerId, cur.round, cur.pick, D, date);
    if (save.morale && d.Morale.ensureState) d.Morale.ensureState(save);   // a starting morale on his new team
    newsPick(save, y, sel);
    if (d.Family) d.Family.drafted(save, p, sel);
    if (y.selections.length >= y.order.length) finish(save);
    return { ok: true, selection: sel };
  }

  // A CPU choice for whoever is on the clock (also the user's auto pick)
  function autoChoice(save) {
    var D = currentYear(save), cur = current(save);
    if (!cur) return null;
    // Commissioner Mode: a forced selection for this pick (save.commissioner.draftForce), if that prospect is still there
    var fp = save.commissioner && save.commissioner.draftForce && save.commissioner.draftForce[cur.pickId];
    if (fp && available(save, D).some(function (r) { return r.player.id === fp; })) return { row: { id: fp }, forced: true };
    return choose(save, cur.ownerId, available(save, D), D, { noiseSeed: 'draft-pick:' + store(save).seed + ':' + D + ':' + cur.overall });
  }

  /** Simulates the next pick (stops at the user's). -> { ok, stopped?: 'user'|'done', selection } */
  function simNext(save, opts) {
    opts = opts || {};
    var cur = current(save);
    if (!cur) return { ok: false, stopped: 'done' };
    if (cur.user && !opts.includeUser) return { ok: false, stopped: 'user' };
    var c = autoChoice(save);
    if (!c) { finish(save); return { ok: false, stopped: 'done' }; }
    return select(save, c.row.id, { auto: true, commissioner: !!c.forced });
  }
  /** Simulates until the user is on the clock (or the end). -> { made, stopped } */
  function simUntilUser(save) {
    var made = 0, r;
    while ((r = simNext(save)).ok) made++;
    return { made: made, stopped: r.stopped };
  }
  /** Simulates the rest of the draft; the user's picks too with includeUser. -> { made, stopped } */
  function simRemaining(save, opts) {
    var made = 0, r;
    while ((r = simNext(save, opts)).ok) made++;
    return { made: made, stopped: r.stopped };
  }

  /** Ends the draft: undrafted prospects enter free agency, the class is cleared, news. */
  function finish(save) {
    var d = deps(), D = currentYear(save), y = yearRec(save, D);
    if (!y || y.status === 'complete') return { ok: false };
    var date = y.selections.length ? y.selections[y.selections.length - 1].date : today(save);
    var rank = {}; (y.board ? y.board.rows : []).forEach(function (r) { rank[r.id] = r.rank; });
    var left = prospects(save).filter(function (p) { return p.prospect && p.prospect.year === D; });
    d.FA.ensure(save);
    left.forEach(function (p) {
      delete p.prospect;
      p.teamId = null;
      p.draft = { year: D, undrafted: true, boardRank: rank[p.id] || null };
      p.fa = { since: date, fromTeamId: null, fromTeamName: null, source: 'undrafted' };
      save.freeAgents.push(p);
    });
    y.undrafted = left.map(function (p) { return p.id; });
    store(save).prospects = prospects(save).filter(function (p) { return !(p.prospect && p.prospect.year === D) && left.indexOf(p) === -1; });
    d.FA.ensure(save);                                   // agents and desired roles for the new free agents
    // picks the class couldn't fill (more selections than prospects) lapse with the draft
    var book = save.draftPicks && save.draftPicks.picks;
    if (book) (y.order || []).forEach(function (id) { if (book[id] && book[id].status === 'active') book[id].status = 'lapsed'; });
    y.status = 'complete';
    y.completed = date;
    y.mock = null;                                       // projections are over; the selections are the record
    newsFinish(save, y);
    return { ok: true, undrafted: left.length };
  }

  /**
   * Before the season rollover: the lottery and the draft are held if they haven't been
   * (your picks included: the same choice a CPU team would make). -> { ran, made }
   */
  function completeForRollover(save) {
    var D = currentYear(save), y = yearRec(save, D);
    if (noDraft(y) && !y.released) { release(save, D); return { ran: false, made: 0, released: true }; }
    if (!y || y.status === 'complete' || y.status === 'skipped') return { ran: false, made: 0 };
    if (X(save)) X(save).completeForRollover(save);                  // an expansion draft comes first
    y.heldOn = draftDate(D);
    var lday = lotteryOn(save, D) || today(save);
    var lk = lotteryStatus(save, D).key;
    if (!y.lottery && lk !== 'disabled' && lk !== 'off') runLottery(save, { force: true, date: cmp(today(save), lday) > 0 ? lday : today(save) });
    settleProtections(save, D);
    if (y.status === 'scheduled') {
      y.order = order(save, D).rows.filter(function (r) { return r.pickStatus === 'active'; }).map(function (r) { return r.pickId; });
      y.status = 'in-progress'; y.selections = []; y.started = today(save);
    }
    var r = simRemaining(save, { includeUser: true });
    if (y.status !== 'complete') finish(save);
    delete y.heldOn;
    return { ran: true, made: r.made };
  }

  /**
   * No draft this year (League Rules › Draft & Lottery): the class enters free agency on draft night
   * as newly eligible players (p.draft = { year, undrafted: true, noDraft: true }), signed by
   * negotiation like any free agent.
   */
  function release(save, D) {
    var d = deps(), y = yearRec(save, D);
    if (!noDraft(y) || y.released) return { ok: false };
    var date = cmp(today(save), draftDate(D)) >= 0 ? (save.calendar.phase === 'offseason' ? draftDate(D) : today(save)) : today(save);
    if (cmp(date, today(save)) > 0) date = today(save);
    var rank = {}; (y.board ? y.board.rows : []).forEach(function (r) { rank[r.id] = r.rank; });
    var left = prospects(save).filter(function (p) { return p.prospect && p.prospect.year === D; });
    d.FA.ensure(save);
    left.forEach(function (p) {
      delete p.prospect;
      p.teamId = null;
      p.draft = { year: D, undrafted: true, noDraft: true, boardRank: rank[p.id] || null };
      p.fa = { since: date, fromTeamId: null, fromTeamName: null, source: 'undrafted' };
      save.freeAgents.push(p);
    });
    y.undrafted = left.map(function (p) { return p.id; });
    store(save).prospects = prospects(save).filter(function (p) { return left.indexOf(p) === -1; });
    d.FA.ensure(save);
    y.released = date;
    y.mock = null;
    if (left.length) story(save, 'draft-none:' + D, { category: 'draft-prospect', importance: 2, teamIds: [], playerIds: lead(save, y, 3).map(function (p) { return p.id; }),
      headline: left.length + ' newly eligible players enter free agency.',
      body: 'There is no rookie draft this year: the ' + D + ' class is free to sign with any team.' }, { date: date });
    return { ok: true, released: left.length };
  }

  /**
   * After a draft rule took effect (HDDynasty.applyRuleEffects): a year whose draft hasn't started
   * follows it. Turning the draft off keeps the revealed class (it enters free agency on draft
   * night instead); turning it back on before draft night restores the draft. Started, complete
   * and released drafts never change.
   */
  function onRulesChanged(save) {
    var D = currentYear(save), y = yearRec(save, D);
    if (!y || y.lottery || y.order) return;
    if (!draftOn(save) && y.status === 'scheduled') { y.status = 'skipped'; y.noDraft = true; y.mock = null; }
    else if (draftOn(save) && noDraft(y) && !y.released) { y.status = 'scheduled'; delete y.noDraft; }
  }

  /**
   * Pick protections (scripts/pick-protections.js) resolve once this draft's order is official: after
   * the lottery, or when the standings set it (no lottery). Once per draft; news for each outcome.
   */
  function settleProtections(save, D, date) {
    var y = yearRec(save, D);
    if (!y || (y.protectionsSettled && y.swapsSettled) || y.status === 'skipped' || y.status === 'complete') return [];
    var o = order(save, D);
    if (o.mode !== 'official') return [];
    date = date || today(save);
    var events = [];
    if (!y.protectionsSettled) {
      events = deps().Trades.resolveProtections(save, D, o.rows, date);
      y.protectionsSettled = date;
      events.forEach(function (ev) { newsProtection(save, D, ev, date); });
    }
    // swaps after protections (a swapped pick can't carry protection terms; the order of steps keeps owners consistent)
    var sw = deps().Trades.resolveSwaps(save, D, o.rows, date);
    y.swapsSettled = date;
    sw.forEach(function (ev) { newsSwap(save, D, ev, date); });
    return events.concat(sw);
  }
  function newsSwap(save, D, ev, date) {
    if (ev.type !== 'exercised' && ev.type !== 'kept') return;
    var rw = deps().DRules.roundWord(ev.favored.round), user = ev.holder === save.userTeamId || ev.grantor === save.userTeamId, x = ev.swap;
    if (ev.type === 'exercised') {
      story(save, 'draft-swap:' + x.id, { category: 'draft-pick', importance: user ? 3 : 2, teamIds: [ev.holder, ev.grantor], playerIds: [],
        headline: city(save, ev.holder) + ' exercise their swap right and move up to No. ' + x.result.subjectOverall + ' in the ' + D + ' draft.',
        body: 'The swap of ' + D + ' ' + rw + ' picks goes through: ' + city(save, ev.holder) + ' take No. ' + x.result.subjectOverall + ' and ' + city(save, ev.grantor) + ' receive No. ' + x.result.favoredOverall + '.' }, { date: date });
    } else {
      story(save, 'draft-swap:' + x.id, { category: 'draft-pick', importance: 1, teamIds: [ev.holder, ev.grantor], playerIds: [],
        headline: city(save, ev.holder) + ' keep their own ' + rw + ' pick: the swap with ' + city(save, ev.grantor) + ' goes unused.',
        body: city(save, ev.holder) + ' pick at No. ' + x.result.favoredOverall + ', ahead of ' + city(save, ev.grantor) + ' (No. ' + x.result.subjectOverall + '), so the swap right isn’t exercised.' }, { date: date });
    }
  }

  /** After the season rollover (free agency trimmed CPU rosters back to the maximum): the new class is revealed. */
  function onNewSeason(save) {
    ensure(save);
    return save;
  }
  /**
   * Daily (HDGameSim.advanceDay, after the date moved): the lottery on its day, NEW marks expire,
   * a mock story when the projection's top changes, and a draft left unheld past draft night is
   * completed. Own seeded streams: game results are untouched.
   */
  function process(save, date) {
    var D = currentYear(save), y = yearRec(save, D);
    if (!y) { ensure(save); return; }
    if (noDraft(y) && !y.released && save.calendar.phase === 'offseason' && cmp(date, draftDate(D)) >= 0) { release(save, D); return; }
    if (y.status === 'skipped' || y.status === 'complete') return;
    if (y.board && y.board.rows.some(function (r) { return r.prev == null; }) && y.revealed && deps().Season.daysBetween(y.revealed, date) >= CONFIG.newDays) {
      y.board.rows.forEach(function (r) { if (r.prev == null) r.prev = r.rank; });
    }
    // the lottery is held at the end of its day (or the first day after the play-in, if later)
    var lday = lotteryOn(save, D);
    var lkey = lotteryStatus(save, D).key;
    if (!y.lottery && lday && !lotteryBlocked(save, D) && cmp(date, lday) > 0 && lkey !== 'disabled' && lkey !== 'off' && lotteryField(save, D).official) runLottery(save, { force: true, date: cmp(deps().Season.addDays(date, -1), lday) > 0 ? deps().Season.addDays(date, -1) : lday });
    deps().Trades.sweepSwaps(save);
    if ((!y.protectionsSettled || !y.swapsSettled) && !y.lottery && (lkey === 'off' || lkey === 'disabled') && y.status === 'scheduled' && save.calendar.phase !== 'regular-season' && save.calendar.phase !== 'preseason') settleProtections(save, D);
    if (save.calendar.phase === 'offseason' && cmp(date, draftDate(D)) > 0 && y.status !== 'complete') completeForRollover(save);
    if (y.status === 'scheduled' && (save.calendar.phase === 'regular-season' || save.calendar.phase === 'playoffs')) newsMock(save, y, date);
  }

  /* --- history ---------------------------------------------------------------------------------------- */

  /** Years with draft records: this league's drafts, and earlier ones from the players' career backgrounds. */
  function historyYears(save) {
    var ys = {};
    Object.keys(store(save).years).forEach(function (k) { var y = store(save).years[k]; if (y.status === 'complete') ys[k] = true; });
    (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || []).forEach(function (p) { if (p.draft && !p.draft.undrafted && p.draft.year) ys[p.draft.year] = true; });
    return Object.keys(ys).map(Number).sort(function (a, b) { return b - a; });
  }

  /**
   * One draft's selections with each player's current situation. Draft-day facts come from the
   * stored selections (this league's drafts) or the career background (earlier drafts: no ratings
   * at the time were recorded, shown as unavailable).
   * -> { year, league: bool, rows: [{ overall, round, pick, teamId, teamName, playerId, name, position,
   *      ageAtDraft, ovrAtDraft, potAtDraft, current: { teamId, status, overall, potential } , career: { g, ppg, rpg, apg } | null }] }
   */
  function history(save, D) {
    var d = deps(), y = store(save).years[D], rows = [];
    function now(id) {
      var p = anyPlayer(save, id);
      if (!p) return { player: null, teamId: null, status: 'unknown', overall: null, potential: null };
      var st = p.retired ? 'retired' : p.teamId ? 'active' : 'free-agent';
      return { player: p, teamId: p.teamId || null, status: st, overall: p.overall, potential: p.potential };
    }
    function career(id) {
      if (!save.careerStats || !d.CareerStats) return null;
      var r = d.CareerStats.playerRows(save, id, 'regular').rows.filter(function (x) { return x.kind === 'career'; })[0];
      if (!r || !r.line || !r.line.totals || !r.line.totals.g) return null;
      return { g: r.line.totals.g, ppg: r.line.perGame.pts, rpg: r.line.perGame.trb, apg: r.line.perGame.ast };
    }
    if (y && y.status === 'complete') {
      y.selections.forEach(function (s) {
        var t = teamById(save, s.teamId);
        rows.push({ overall: s.overall, round: s.round, pick: s.pick, teamId: s.teamId, teamName: t ? t.fullName : '—', originalTeamId: s.originalTeamId,
          playerId: s.playerId, name: s.name, position: s.position, ageAtDraft: s.age, ovrAtDraft: s.ovr, potAtDraft: s.pot, background: s.background,
          current: now(s.playerId), career: career(s.playerId) });
      });
      return { year: D, league: true, rows: rows };
    }
    (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || []).forEach(function (p) {
      var dr = p.draft;
      if (!dr || dr.undrafted || dr.year !== D) return;
      rows.push({ overall: dr.overall, round: dr.round, pick: dr.pick, teamId: dr.teamId && teamById(save, dr.teamId) ? dr.teamId : null, teamName: dr.teamName || '—',
        playerId: p.id, name: fullName(p), position: p.position, ageAtDraft: null, ovrAtDraft: null, potAtDraft: null, background: background(p),
        current: now(p.id), career: career(p.id) });
    });
    rows.sort(function (a, b) { return a.overall - b.overall; });
    return { year: D, league: false, rows: rows };
  }

  /* --- overview ----------------------------------------------------------------------------------------- */

  function overview(save) {
    var D = currentYear(save), y = yearRec(save, D), lot = lotteryStatus(save, D), st = status(save, D);
    var mine = upcomingFor(save, save.userTeamId);
    return { year: D, lotteryDate: lotteryOn(save, D), draftDate: draftDate(D), prospects: y && y.status !== 'skipped' ? available(save, D).length : 0,
      classSize: y ? (y.ids || []).length : 0, rounds: roundsOf(save), myPicks: mine, lottery: lot, status: st, yearStatus: y ? y.status : 'none',
      noDraft: noDraft(y), quality: y && y.quality || null,
      made: y && y.selections ? y.selections.length : 0, total: y && y.order ? y.order.length : nTeams(save) * roundsOf(save) };
  }

  /* --- news ----------------------------------------------------------------------------------------------- */

  function story(save, key, s, opts) {
    var NE = typeof module === 'object' && module.exports ? require('./news-events.js') : (typeof self !== 'undefined' ? self.HDNewsEvents : null);
    if (!NE || !NE.story || !save.news) return null;
    return NE.story(save, key, s, opts);
  }
  function city(save, id) { var t = teamById(save, id); return t ? t.city : 'A team'; }
  function ord(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function lead(save, y, n) {
    return (y.board ? y.board.rows : []).slice(0, n).map(function (r) { return anyPlayer(save, r.id); }).filter(Boolean);
  }
  function newsClass(save, y) {
    var top = lead(save, y, 3);
    if (!top.length || !save.news) return;
    var intl = prospects(save).filter(function (p) { return p.prospect && p.prospect.year === y.year && p.nationality && p.nationality !== 'US'; }).length;
    var none = noDraft(y);
    story(save, 'draft-class:' + y.year, { category: 'draft-prospect', importance: 2, teamIds: [], playerIds: top.map(function (p) { return p.id; }),
      headline: none ? 'The ' + y.year + ' incoming class takes shape, led by ' + fullName(top[0]) + '.' : 'The ' + y.year + ' draft class takes shape, led by ' + fullName(top[0]) + '.',
      body: y.size + (none ? ' newly eligible players arrive in ' + y.year + ' (no draft: they enter free agency on draft night; ' : ' prospects are eligible for the ' + y.year + ' draft (') + intl + ' from outside the United States). The early board: ' +
        top.map(function (p, i) { return (i + 1) + '. ' + fullName(p) + ' (' + p.position + ', ' + background(p) + ')'; }).join('; ') + '.' });
    newsStrength(save, y);
  }
  /*
   * The class against this league's earlier classes (scouted POT of its top ten, as on the Big
   * Board), once there are at least three to compare: a story only for the deepest or thinnest
   * on record. Hidden development outcomes are never part of it.
   */
  function classStrength(save, y) {
    var pots = (y.board ? y.board.rows : []).slice(0, 10).map(function (r) { var p = anyPlayer(save, r.id); return p ? view(save, save.userTeamId, p).potential : null; }).filter(function (x) { return x != null; });
    return pots.length ? Math.round(pots.reduce(function (a, b) { return a + b; }, 0) / pots.length * 10) / 10 : null;
  }
  function newsStrength(save, y) {
    y.strength = classStrength(save, y);
    if (y.strength == null) return;
    var prev = Object.keys(store(save).years).map(function (k) { return store(save).years[k]; }).filter(function (o) { return o.year < y.year && o.strength != null; });
    if (prev.length < 3) return;
    var best = prev.every(function (o) { return y.strength > o.strength; }), worst = prev.every(function (o) { return y.strength < o.strength; });
    if (!best && !worst) return;
    story(save, 'draft-strength:' + y.year, { category: 'draft-prospect', importance: 2, teamIds: [], playerIds: lead(save, y, 3).map(function (p) { return p.id; }),
      headline: best ? 'Scouts call the ' + y.year + ' class the deepest in league history.' : 'Scouts see a thin ' + y.year + ' class.',
      body: 'The top ten prospects average ' + y.strength + ' potential on the scouting reports, ' + (best ? 'the highest' : 'the lowest') + ' of the league’s ' + (prev.length + 1) + ' classes so far. Prospects still develop at their own pace.' });
  }
  function newsRisers(save, y, rows) {
    var old = {}; y.board.rows.forEach(function (r) { old[r.id] = r.rank; });
    rows.forEach(function (r) {
      if (old[r.id] == null || r.rank > 30 || old[r.id] - r.rank < 5) return;
      var p = anyPlayer(save, r.id);
      if (!p) return;
      story(save, 'draft-riser:' + y.year + ':' + r.id + ':' + r.rank, { category: 'draft-prospect', importance: 1, teamIds: [], playerIds: [p.id],
        headline: fullName(p) + ' climbs to No. ' + r.rank + ' on the Big Board.', body: fullName(p) + ' (' + p.position + ', ' + background(p) + ') moved up from No. ' + old[r.id] + '.' });
    });
  }
  function newsMock(save, y, date) {
    var ord = order(save, y.year);
    if (ord.mode !== 'projected' && ord.mode !== 'final') return;
    var s = seasonRec(save), reg = s ? s.games.filter(function (g) { return g.phase === 'regular'; }) : [];
    if (!reg.length || reg.filter(function (g) { return g.status === 'final'; }).length < reg.length * 0.25) return;   // too early to read anything
    var m = mock(save, y.year), top = m.picks[0];
    if (!top) return;
    var last = y.mockNews;
    if (last && last.teamId === top.teamId && last.playerId === top.playerId) return;
    if (last && deps().Season.daysBetween(last.date, date) < CONFIG.mockNewsDays) return;
    var p = anyPlayer(save, top.playerId);
    y.mockNews = { date: date, teamId: top.teamId, playerId: top.playerId };
    if (!last || !p) return;                              // the first read is the baseline, not news
    story(save, 'draft-mock:' + y.year + ':' + date, { category: 'draft-prospect', importance: 1, teamIds: [top.teamId], playerIds: [p.id],
      headline: 'Mock draft update: ' + fullName(p) + ' now projected to go first to ' + city(save, top.teamId) + '.',
      body: 'A projection, not the lottery: ' + city(save, top.teamId) + ' hold the worst record-based spot as the standings stand on ' + deps().Season.formatDate(date, 'medium') + '.' }, { date: date });
  }
  function newsProtection(save, D, ev, date) {
    var P = deps().Prot, k = ev.pick, terms = P.short(ev.terms).toLowerCase(), orig = k.originalTeamId, rw = deps().DRules.roundWord(k.round);
    var user = orig === save.userTeamId || ev.holder === save.userTeamId;
    var who = city(save, orig) + '’s ' + terms + ' ' + rw + ' pick';
    if (ev.type === 'conveyed') {
      story(save, 'draft-protection:' + k.id, { category: 'draft-pick', importance: user ? 3 : 2, teamIds: [orig, ev.holder], playerIds: [],
        headline: who + ' will convey to ' + city(save, ev.holder) + '.',
        body: 'The pick landed at No. ' + ev.slot + (k.round > 1 ? ' of the ' + rw.replace('-round', ' round') : '') + ' (' + ev.overall + ' overall), outside its protection, so ' + city(save, ev.holder) + ' will make the selection in the ' + D + ' draft.' }, { date: date });
      return;
    }
    var then = ev.nextTerms === 'rolled' ? ' The obligation rolls to ' + city(save, orig) + '’s ' + (D + 1) + ' ' + rw + ' pick, ' + P.label(ev.next.protection).replace(/^./, function (c) { return c.toLowerCase(); }) + '.'
      : ev.nextTerms === 'unprotected' ? ' ' + city(save, ev.holder) + ' receive ' + city(save, orig) + '’s ' + (D + 1) + ' ' + rw + ' pick unprotected instead.'
      : ' The obligation ends: ' + city(save, ev.holder) + ' receive nothing further.';
    story(save, 'draft-protection:' + k.id, { category: 'draft-pick', importance: user ? 3 : 2, teamIds: [orig, ev.holder], playerIds: [],
      headline: city(save, orig) + ' keep their ' + terms + ' ' + rw + ' pick at No. ' + ev.overall + '.',
      body: 'The pick landed inside its protection (No. ' + ev.slot + (k.round > 1 ? ' of the round' : '') + '), so it stays with ' + city(save, orig) + ' instead of going to ' + city(save, ev.holder) + '.' + then }, { date: date });
  }
  function newsLottery(save, y) {
    var L = y.lottery, win = L.order[0], seed = L.teams.indexOf(win) + 1, user = win === save.userTeamId;
    story(save, 'draft-lottery:' + y.year, { category: 'draft-pick', importance: user ? 4 : 3, teamIds: [win], playerIds: [],
      headline: seed > 3 ? city(save, win) + ' jump from No. ' + seed + ' to win the ' + y.year + ' draft lottery.' : city(save, win) + ' win the ' + y.year + ' draft lottery.',
      body: 'Top picks: ' + L.order.slice(0, L.drawn.length).map(function (id, i) { return (i + 1) + '. ' + city(save, id) + ' (pre-lottery No. ' + (L.teams.indexOf(id) + 1) + ')'; }).join('; ') + '.',
      details: L.drawn.map(function (id, i) { return 'Pick ' + (i + 1) + ': ' + city(save, id) + ' · ' + (Math.round((L.odds[id] ? L.odds[id][0] : 0) * 1000) / 10) + '% odds at No. 1'; }) }, { date: L.date });
    // a surprise: a team outside the top 7 jumps into the drawn picks
    L.drawn.forEach(function (id, i) {
      var s = L.teams.indexOf(id) + 1;
      if (s < 8 || i === 0) return;
      story(save, 'draft-lottery-jump:' + y.year + ':' + id, { category: 'draft-pick', importance: id === save.userTeamId ? 3 : 2, teamIds: [id], playerIds: [],
        headline: 'Lottery luck: ' + city(save, id) + ' leap from No. ' + s + ' to No. ' + (i + 1) + '.', body: '' }, { date: L.date });
    });
    // bad luck: a team with top odds (pre-lottery inside the drawn picks) that falls two or more spots
    L.teams.forEach(function (id, j) {
      var s = j + 1, now = L.order.indexOf(id) + 1;
      if (s > L.drawn.length || now < s + 2) return;
      story(save, 'draft-lottery-fall:' + y.year + ':' + id, { category: 'draft-pick', importance: id === save.userTeamId ? 3 : 2, teamIds: [id], playerIds: [],
        headline: city(save, id) + ' fall to No. ' + now + ' in the ' + y.year + ' draft after the lottery.',
        body: city(save, id) + ' entered the lottery at No. ' + s + ' with ' + (Math.round((L.odds[id] ? L.odds[id][0] : 0) * 1000) / 10) + '% odds at the first pick.' }, { date: L.date });
    });
  }
  function newsPick(save, y, sel) {
    var user = sel.teamId === save.userTeamId;
    if (sel.overall !== 1 && !user) return;
    story(save, 'draft-pick:' + y.year + ':' + sel.overall, { category: 'draft-pick', importance: sel.overall === 1 ? (user ? 4 : 3) : 2, teamIds: [sel.teamId], playerIds: [sel.playerId],
      headline: sel.overall === 1 ? city(save, sel.teamId) + ' take ' + sel.name + ' first overall in the ' + y.year + ' draft.'
        : city(save, sel.teamId) + ' select ' + sel.name + ' with the ' + ord(sel.overall) + ' pick.',
      body: sel.name + ' (' + sel.position + ', ' + sel.background + ', age ' + sel.age + ') — ' + deps().DRules.roundWord(sel.round).replace('-round', '') + ' round, ' + ord(sel.pick) + ' pick' +
        (sel.originalTeamId !== sel.teamId ? ' (from ' + city(save, sel.originalTeamId) + ')' : '') + (sel.rank ? '. Big Board No. ' + sel.rank : '') + (sel.auto ? '. Picked automatically' : '') + '.' }, { date: sel.date });
  }
  function newsFinish(save, y) {
    var first = y.selections[0], steal = null;
    y.selections.forEach(function (s) { if (s.rank && s.overall - s.rank >= 15 && (!steal || s.overall - s.rank > steal.overall - steal.rank)) steal = s; });
    story(save, 'draft-done:' + y.year, { category: 'draft-pick', importance: 2, teamIds: first ? [first.teamId] : [], playerIds: first ? [first.playerId] : [],
      headline: 'The ' + y.year + ' draft is complete' + (first ? ': ' + first.name + ' went first to ' + city(save, first.teamId) : '') + '.',
      body: y.selections.length + ' players were drafted; ' + y.undrafted.length + ' undrafted prospects are free agents.' +
        (steal ? ' Biggest slide: ' + steal.name + ' (Big Board No. ' + steal.rank + ') went ' + ord(steal.overall) + ' to ' + city(save, steal.teamId) + '.' : '') }, { date: y.completed });
  }

  /* --- validation ----------------------------------------------------------------------------------------- */

  function isValid(save) {
    var s = save.draft;
    if (s === undefined) return true;
    if (!s || typeof s !== 'object' || !Array.isArray(s.prospects) || !s.years || typeof s.years !== 'object') return false;
    var seen = {};
    if (!s.prospects.every(function (p) { if (!p || typeof p.id !== 'string' || seen[p.id] || !p.prospect) return false; seen[p.id] = true; return true; })) return false;
    var players = {};
    (save.players || []).concat(save.freeAgents || []).forEach(function (p) { players[p.id] = true; });
    if (s.prospects.some(function (p) { return players[p.id]; })) return false;       // never in two places
    return Object.keys(s.years).every(function (k) {
      var y = s.years[k];
      if (!y || y.year !== Number(k) || ['scheduled', 'in-progress', 'complete', 'skipped'].indexOf(y.status) === -1 || !Array.isArray(y.selections)) return false;
      var ids = {};
      return y.selections.every(function (x) { if (!x || typeof x.playerId !== 'string' || ids[x.playerId] || !Number.isInteger(x.overall)) return false; ids[x.playerId] = true; return true; });
    });
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, POSITIONS: POSITIONS,
    ensure: ensure, currentYear: currentYear, yearRec: yearRec, draftDate: draftDate, lotteryDate: lotteryDate, classSize: classSize,
    prospects: prospects, prospectById: prospectById, evaluate: evaluate, view: view, refreshBoard: refreshBoard, board: board, available: available, background: background,
    playoffTeams: playoffTeams, lotteryWeights: lotteryWeights, lotteryOdds: lotteryOdds, lotteryStatus: lotteryStatus, lotteryField: lotteryField, runLottery: runLottery,
    order: order, slotOf: slotOf, teamNeeds: teamNeeds, choose: choose, mock: mock,
    status: status, start: start, current: current, upcomingFor: upcomingFor, select: select, autoChoice: autoChoice,
    simNext: simNext, simUntilUser: simUntilUser, simRemaining: simRemaining, finish: finish, completeForRollover: completeForRollover,
    onNewSeason: onNewSeason, onRulesChanged: onRulesChanged, release: release, addProspect: addProspect, removeProspect: removeProspect, regenerateClass: regenerateClass, classOpen: classOpen,
    drawsFor: drawsFor, rigLocks: rigLocks, process: process, historyYears: historyYears, history: history, overview: overview, isValid: isValid
  };
});
