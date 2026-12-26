/* ==========================================================================
   HOOPS DYNASTY — trades (model: no DOM)
   Draft-pick ownership, trade valuation, legality, the CPU general managers'
   decisions and dialogue, incoming proposals, the Trade Finder, CPU-to-CPU
   trades and trade execution. Players, contracts, payroll, the transaction
   log, morale and news stay with their own modules: a completed trade goes
   through HDDynasty.completeTrade (contracts transfer, one transaction record,
   news), so nothing here duplicates them.

   HDControl (scripts/control.js): CPU-to-CPU trades and offers to the user run
   for 'ai' teams, so a delegated user team trades like any CPU team (its
   untouchables still respected) and gets no calls; a frozen franchise neither
   trades nor talks (submit refuses with 'frozen', the Trade Finder skips it).

   Stored in the save:
     save.draftPicks = { version, picks: { [id]: Pick } }
       Pick = { id: 'pick-<year>-r<round>-<originalTeamId>' (permanent), year (draft year),
                round, originalTeamId, ownerId, protection: null, status: 'active' | 'lapsed' | 'used',
                history: [ { date, from, to, tradeId } ] }
       Every team gets a pick in each of the league's draftRounds rounds for
       the next `tradePickYears` drafts (league rules, default 2 rounds × 7);
       none while the draft is off, and picks are never removed. With
       pickTrading off no pick can be traded (issue 'picks-off'); a pending
       change that turns the draft off or drops a round makes the affected
       picks untradable ('draft-off' / 'round-off'). The Stepien Rule check
       follows the stepienRule rule. The current season's
       draft is held in late June (HDGameSim.milestones). The draft
       (scripts/draft.js) reads ownerId pick by pick and sets 'used'; a draft's
       picks stay tradable until it's held. A draft that was never held (a save
       that began after draft night) leaves its picks 'lapsed'. Once the
       lottery sets the order, a current pick is valued at its official slot.
       Protections (scripts/pick-protections.js; rule pickProtections): a
       team trading its own unprotected pick can attach protection terms
       (Asset.protection); they travel with the pick and are cleared if the
       original team gets it back. An open obligation encumbers the later picks
       its rollover may claim (issue 'encumbered'). resolveProtections (called
       by the draft once the order is official) conveys the pick or returns it
       to its original team and rolls the obligation forward; each pick keeps
       its outcome in pick.resolution. Stepien checks every conveyance
       scenario.
       Pick swaps (rule pickSwaps; deal.swaps = [{ from, to, favored, subject }]):
       `to` gets the right to exchange the pick it holds (favored) for `from`'s
       pick of the same draft and round (subject). Stored in save.draftPicks.
       swaps; the right follows whoever owns the favored pick, the obligation
       whoever owns the subject pick, both stay tradable. A pick is in one
       active swap at most, never with protection terms (or a pick a rollover
       may claim), never once its draft order is official. resolveSwaps (after
       resolveProtections) exchanges the owners when the subject pick lands
       earlier ('exercised'), else 'kept'; gone or same-owner picks: 'void'.
       A swap never changes how many picks a team has, so Stepien counts are
       unaffected. CPU GMs value swaps (swapValue) but never propose them.
     save.trades = { version, seed,
       block: { players: [id], picks: [id], preference, position },   the user's trading block
       untouchable: [playerId],                                       the user's protected players
       proposals: [ Proposal ],                                       incoming offers and CPU counteroffers
       gms: { teamId: { name, lean, aggression, stubborn } },         CPU general managers (fixed per dynasty)
       teams: { teamId: { dir, since, checked, userOffer, cpuTrade } },  direction and cooldowns
       declined: [ { sig, date } ], talks: { 'teamId|date': n }, seq }
       Proposal = { id, teamId, gm, date, expires, kind: 'offer' | 'counter', status: 'pending' |
         'accepted' | 'declined' | 'expired' | 'invalid' | 'countered', give: [Asset], get: [Asset],
         message, resolved?, note? }      give = what the user sends, get = what the user receives
       Asset = { kind: 'player' | 'pick', id, protection? }   (protection: terms the original team attaches)
     Completed trades are transaction records (type 'trade', key 'trade:<id>').

   Trade window (window): open in the preseason, the regular season through the
   trade deadline (HDSchedule.keyDates: the season's stored deadline, set by
   League Rules › Trade Deadline) and after the Finals; closed from the day after
   the deadline until a champion is crowned. With no deadline (rule off) trading
   stays open all regular season and is still closed in the playoffs. Every path —
   legality (window-closed), submit, Trade Finder, CPU offers and CPU-to-CPU
   trades — goes through tradeWindow; stored proposals are kept.

   Legality (validate), from the league rules and the contracts:
     · roster: no team over the roster maximum (unless it isn't growing) or under
       CONFIG.rosterFloor (8, the game's roster floor)
     · salary (Financial Rules, capProblem; cap hits of the current season, next season
       once the Finals are over):
         soft cap with matching on: a team over the cap after the trade may take back at
         most tradeMatchPct (125% by default) of the salary it sends out plus 0.07% of the
         cap (~$100K); under the cap after the trade, anything fits
         hard cap: no team may end over the cap unless its payroll went down
         no cap, or matching off: no salary rule
     · contracts: no-trade clauses; 10-day contracts can't be traded; a player
       signed as a free agent can't be traded for CONFIG.signedWaitDays (90) days;
       after the Finals, deals ending that season can't be traded
     · picks: owned, not lapsed, within the horizon, not claimed by an open
       protection; new protections only by the original team, valid terms, and
       every later pick a rollover may claim still the original team's; no team
       may be left without a first-round pick in two consecutive future drafts
       in any conveyance scenario (Stepien rule)
     · the trade window
   Commissioner Mode (scripts/commissioner.js): validate / execute take opts.override =
   { window, salary, roster, contracts, picks } to lift those restriction groups (OVERRIDES);
   ownership, duplicates, protections and swaps always apply, and HDDynasty.completeTrade
   re-checks ownership. With Require Commissioner Trade Approval on, cpuTrade puts an agreed
   CPU-to-CPU deal in save.commissioner.trades (status pending) instead of executing it;
   process re-checks held deals daily (window excepted) and marks broken ones invalid.
   Not implemented (no game mechanic): aprons and hard caps, trade exceptions,
   aggregation limits, cash in trades, sign-and-trades, pick swaps.

   Valuation (hidden; never shown): value is measured in shares of the salary cap
   per season. A player's value to a team, for each season he's under contract (up
   to 5): his projected ability (overall + age curve toward potential, last season's
   production) as tv(ovr) = 0.15 × e^((ovr − 80) / 8.5) (in line with
   HDContracts.marketShare up to the mid 80s), scaled by his place in the team's
   rotation (never below 60%: a good player keeps resale value on a deep bench),
   positional fit, injuries (current and history) and the rest of the current
   season, weighted by the team's direction (win-now vs future), minus his salary
   discounted the same way (non-guaranteed seasons cost only the guaranteed part if
   he'd be cut; options are exercised the way the holder would), plus a little for
   Bird / RFA control after the deal, plus an upside tail for players 24 and under
   (a shrunk ceiling the five-season window can't see). A pick is worth the expected
   value of its slot from the original team's projected finish (uncertain, more so
   further out), weighted by the team's direction. Luxury tax added by a trade costs
   a fraction of the bill (contenders mind it least); relief never counts for more
   than the salary shed.
   Team direction: win-now 0–1 from roster strength and record (ranked in the
   league), roster age and the GM's own lean; contending ≥ 0.62, rebuilding ≤ 0.38.
   Stars (CONFIG.star; the same at every difficulty and for CPU-to-CPU trades):
     · elite(p) 0..1: where his overall sits between the league's 30th-best and the
       best, nudged by production (PER). Everyone outside the top ~30 is 0.
     · premium: his ability value × (1 + 0.45 × elite^1.5), in anyone's hands, so one
       star is worth more than his overall alone suggests.
     · retention (his own team only, when he'd leave): × (1 + elite × reasons), reasons
       summing about −0.35..+1.3: youth, being the team's best player and his
       production, years left and the odds he re-signs, morale and a formal trade
       request, the team's direction (contenders keep stars, rebuilders sell older
       ones) and tax pressure. Never below ×0.8: a requested star keeps real value.
       Nothing is absolute; an extraordinary return can still clear it.
     · consolidation: when a star leaves, the best incoming asset counts in full and
       each other one weighs 0.45..1 by its value against 45% of the star's talent
       value (before salary), so a pile of rotation players doesn't add up to a star
       while premium young players and valuable picks keep their worth.
     · CPU-to-CPU, for a star only: a full seller may send back one or two cheap
       end-of-bench players so a 2-for-1 or 3-for-1 fits its roster (never the user's
       players; the user adds a throw-in in the builder).
   Draft picks are valued one by one (original team's projected finish, year,
   uncertainty): a projected lottery pick is worth several late firsts.
   A CPU accepts when its gain plus the GM's mood that day clears a margin set by
   difficulty (and the GM). The Trade Finder applies the same mood, so a deal it
   finds is accepted that day; it looks for deals both sides can live with and
   doesn't throw in sweeteners the CPU doesn't need to.
   Frequency (process): CPU offers to the user and CPU-to-CPU talks are daily
   chances (CONFIG.userOfferRate / cpuTradeRate) raised in the offseason, near the
   deadline and for block items; most talks find nothing. Fresh leagues: 2–6 offers
   to the user and 5–10 CPU-to-CPU trades before the deadline.
   AI-to-AI Trade Frequency (league rule aiTradeFrequency, 0–5, default 1.00; Settings ›
   League Events) scales the daily chance of CPU-to-CPU talks: p = base × f, where base is
   the calibrated chance above (so 1.00 draws exactly as before and old games replay).
   Above 1, the expected talks a day (base × f) are spread over up to CONFIG.maxCpuTalks
   talks. 0 = no AI-to-AI trades (the draw still happens, so other streams don't shift).
   It never changes valuation, acceptance margins, legality, salary matching, protections,
   the deadline, the star-trade rules or cooldowns: each team still trades at most once per
   CONFIG.cpuCooldownDays, which caps roster turnover at any setting.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      R: require('./random.js'), Season: require('./season.js'), Contracts: require('./contracts.js'), Rules: require('../data/contract-rules.js'),
      FA: require('./free-agency.js'), Schedule: require('./schedule.js'), Roster: require('./roster.js'), Rotations: require('./rotations.js'),
      Morale: require('./morale.js'), Finance: require('./finance.js'), FinRules: require('./financial-rules.js'), Injuries: require('./injuries.js'), Dynasty: require('./dynasty.js'),
      Draft: require('./draft.js'), DRules: require('./draft-rules.js'), Prot: require('./pick-protections.js'),
      GMO: require('./gm-office.js')
    } : {
      R: root.HDRandom, Season: root.HDSeason, Contracts: root.HDContracts, Rules: root.HDContractRules, FA: root.HDFreeAgency,
      Schedule: root.HDSchedule, Roster: root.HDRoster, Rotations: root.HDRotations, Morale: root.HDMorale, Finance: root.HDFinance, FinRules: root.HDFinancialRules,
      Injuries: root.HDInjuries, Dynasty: root.HDDynasty, Draft: root.HDDraft, DRules: root.HDDraftRules, Prot: root.HDPickProtections, GMO: root.HDGMOffice
    };
  });
  if (node) module.exports = api;
  else root.HDTrades = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  // the person's own pronouns (scripts/personnel.js; they/them when no gender is on record)
  function Jy() { return typeof HDJerseys !== 'undefined' ? HDJerseys : typeof module === 'object' && module.exports ? require('./jerseys.js') : null; }  // eslint-disable-line no-undef
  function Pers() { return typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js'); }  // eslint-disable-line no-undef

  var VERSION = 1;
  var CONFIG = {
    pickYears: { min: 3, max: 7, standard: 7 },   // league rule tradePickYears: future drafts whose picks can be traded
    rosterFloor: 8,
    cpuRosterFloor: 13,                            // CPU teams don't trade themselves (or you) below this
    match: { pct: 1.25, padShare: 0.0007 },
    signedWaitDays: 90,
    proposalDays: 5,
    counterDays: 3,
    maxPending: 3,
    teamCooldownDays: 21,
    cpuCooldownDays: 30,
    repeatDays: 60,
    talksPerDay: 6,
    userOfferRate: 0.25,                           // daily chance a CPU GM looks for an offer to the user, before multipliers
    cpuTradeRate: 0.5,                             // daily chance two CPU GMs talk, before multipliers (most talks find nothing)
    maxCpuTalks: 3,                                // AI-to-AI Trade Frequency above 1: at most this many CPU talks a day
    directionDays: 7,                              // directions are re-read weekly
    keepResolved: 40,
    // [absolute, relative to what the CPU gives up] gain a CPU needs, by difficulty (against you)
    margin: { 'rookie': [-0.008, -0.03], 'pro': [0.004, 0.04], 'all-star': [0.008, 0.08], 'hall-of-fame': [0.015, 0.13] },
    cpuMargin: [0.002, 0.02],                      // between CPU teams
    // Stars (see the header's "Stars"): the same for every difficulty and for CPU-to-CPU trades.
    star: {
      rank: 30,                 // the league's top ~30 players can be stars; elite 0..1 from rank 30's overall to the best
      span: 4,                  // at least this many overall points from rank 30's overall to elite 1
      premium: 0.45,            // ability value × (1 + premium × elite^1.5), to whoever holds him
      perAdj: 0.1,              // production nudges elite by up to ± this much
      retain: { min: 0.8, cap: 1.3 },   // his own team: value × (1 + elite × reasons), never below min ×
      consolidate: { from: 0.15, full: 0.45, floor: 0.45 }   // a star leaving: other incoming pieces weigh
    }                                                        // floor..1 by their value vs full × the star's
  };
  var PREFERENCES = [
    { id: 'best', label: 'Best Available Offer' }, { id: 'win-now', label: 'Win-Now Talent' }, { id: 'young', label: 'Young Players' },
    { id: 'picks', label: 'Draft Picks' }, { id: 'salary', label: 'Salary Relief' }, { id: 'position', label: 'Positional Need' }
  ];
  var FINDER_PREFS = [
    { id: 'any', label: 'Any Return' }, { id: 'players', label: 'Players' }, { id: 'picks', label: 'Draft Picks' }, { id: 'young', label: 'Young Talent' },
    { id: 'win-now', label: 'Immediate Contributors' }, { id: 'salary', label: 'Salary Relief' }, { id: 'position', label: 'Specific Position' }
  ];
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  var POS_WORD = { PG: 'point guard', SG: 'shooting guard', SF: 'small forward', PF: 'power forward', C: 'center' };
  var ISSUES = {
    'window-closed': 'Trading is closed until the Finals are over.',
    'teams': 'A trade needs two different teams.',
    'frozen': 'You control that franchise too: switch to it in Settings › Commissioner Mode, or use Force Trade.',
    'empty': 'Add at least one player or pick.',
    'duplicate': 'An asset is listed twice.',
    'not-on-team': 'is no longer on that roster.',
    'no-contract': 'has no contract on file.',
    'ten-day': 'is on a 10-day contract (10-day contracts can’t be traded).',
    'no-trade': 'has a no-trade clause.',
    'recently-signed': 'signed as a free agent recently and can’t be traded yet.',
    'expiring': 'is in the final season of a contract (it expires before next season).',
    'not-owned': 'is no longer owned by that team.',
    'lapsed': 'is from a draft that has already passed.',
    'beyond-horizon': 'is beyond the league’s trading horizon for future picks.',
    'roster-full': 'would go over the roster maximum.',
    'roster-min': 'would drop below the roster minimum.',
    'salary-match': 'is over the cap after the trade and would take back more than 125% of the salary it sends out (plus $100K).',
    'hard-cap': 'would go over the hard cap: under a hard cap a trade can’t take a payroll over the cap (or raise one already over it).',
    'stepien': 'would be left without a first-round pick in two consecutive future drafts.',
    'picks-off': 'can’t be traded: draft pick trading is off (League Rules › Draft & Lottery).',
    'draft-off': 'can’t be traded: the rookie draft is off (League Rules › Draft & Lottery).',
    'round-off': 'can’t be traded: the draft no longer has that round (League Rules › Draft & Lottery).',
    'encumbered': 'can’t be traded: a protected pick’s rollover may still claim it.',
    'protections-off': 'can’t be protected: pick protections are off (League Rules › Draft & Lottery).',
    'protection-owner': 'can only be protected by its original team, when it first trades it (protections can’t be changed later).',
    'protection-invalid': 'has protection terms the game doesn’t support.',
    'protection-claims': 'can’t carry those rollover terms: a later pick they would claim is already traded or committed.',
    'swaps-off': 'Pick swaps are off (League Rules › Draft & Lottery): no new swap rights can be agreed.',
    'swap-invalid': 'A pick swap needs two different active picks from the same draft and round, one held by each team after the trade.',
    'swap-conflict': 'is already part of a pick swap (a pick can be in one swap at a time).',
    'swap-protected': 'carries (or may be claimed by) protection terms, so it can’t be part of a pick swap.',
    'swap-settled': 'is from a draft whose order is already official: it’s too late to swap it.',
    'swap-moving': 'is part of a pick swap; it can be traded on, but not in the same deal that creates the swap.'
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  // the user GM's relations with the CPU general managers (scripts/reputation.js)
  function Rep() { return typeof module === 'object' && module.exports ? require('./reputation.js') : (typeof self !== 'undefined' ? self.HDReputation : null); }
  function uniq(list) { return list.filter(function (v, i) { return v != null && list.indexOf(v) === i; }); }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function playerById(save, id) { return (save.players || []).filter(function (p) { return p.id === id; })[0] || null; }
  function roster(save, teamId) { return (save.players || []).filter(function (p) { return p.teamId === teamId; }); }
  function cap(save) { return (save.finances && save.finances.config && save.finances.config.salaryCap) || save.league.rules.salaryCap; }
  function taxLine(save) { return (save.finances && save.finances.config && save.finances.config.luxuryTax) || save.league.rules.luxuryTax; }
  function today(save) { return save.calendar.currentDate; }
  function cmp(a, b) { return deps().Season.compareDates(a, b); }
  function name(p) { return p ? p.firstName + ' ' + p.lastName : 'A player'; }
  function cityOf(t) { return t ? t.city + ' ' + t.name : 'another team'; }

  /* --- store ------------------------------------------------------------------------------------ */

  function store(save) {
    if (!save.trades || typeof save.trades !== 'object') save.trades = { version: VERSION };
    var s = save.trades;
    if (!s.seed) s.seed = deps().R.seedOf(save);
    if (!s.block || typeof s.block !== 'object') s.block = { players: [], picks: [], preference: 'best', position: null };
    if (!Array.isArray(s.block.players)) s.block.players = [];
    if (!Array.isArray(s.block.picks)) s.block.picks = [];
    if (!s.block.preference) s.block.preference = 'best';
    if (!Array.isArray(s.untouchable)) s.untouchable = [];
    if (!Array.isArray(s.proposals)) s.proposals = [];
    if (!s.gms || typeof s.gms !== 'object') s.gms = {};
    if (!s.teams || typeof s.teams !== 'object') s.teams = {};
    if (!Array.isArray(s.declined)) s.declined = [];
    if (!s.talks || typeof s.talks !== 'object') s.talks = {};
    if (!Number.isInteger(s.seq)) s.seq = 0;
    return s;
  }
  function pickStore(save) {
    if (!save.draftPicks || typeof save.draftPicks !== 'object') save.draftPicks = { version: VERSION, picks: {} };
    if (!save.draftPicks.picks) save.draftPicks.picks = {};
    if (!save.draftPicks.swaps || typeof save.draftPicks.swaps !== 'object') save.draftPicks.swaps = {};
    return save.draftPicks;
  }
  function nextId(save, prefix) {
    var s = store(save);
    s.seq++;
    return prefix + '-' + deps().R.hash(s.seed + ':' + prefix + ':' + s.seq + ':' + today(save)).toString(36) + '-' + s.seq;
  }

  // League Rules › Draft & Lottery (scripts/draft-rules.js); next season's when a change is scheduled,
  // so a pick the new rules would drop can't be traded meanwhile
  function draftRules(save) {
    var D = deps().DRules, now = D.read(save.league && save.league.rules), p = save.league && save.league.pendingRules && save.league.pendingRules.values;
    if (!p) return now;
    var nx = D.read(Object.assign({}, save.league.rules, p));
    return Object.assign({}, now, { draftEnabled: now.draftEnabled === 'off' || nx.draftEnabled === 'off' ? 'off' : 'on', draftRounds: Math.min(now.draftRounds, nx.draftRounds) });
  }
  // Future drafts whose picks can be traded (league rule)
  function pickYears(save) {
    var v = save.league && save.league.rules && save.league.rules.tradePickYears;
    return Number.isInteger(v) && v >= CONFIG.pickYears.min && v <= CONFIG.pickYears.max ? v : CONFIG.pickYears.standard;
  }
  // The draft of season Y (draft year Y + 1) is held on the last Thursday of June of Y + 1
  // (single calendar year: the last Thursday of November) — HDSeason.dates, as HDGameSim.milestones
  function draftDate(year) { return deps().Season.dates(year - 1).draft; }
  // First draft still ahead: the current season's until it's held (scripts/draft.js; a save
  // without a draft record: until its date passes)
  function nextDraft(save) {
    var D = save.calendar.seasonYear + 1, y = save.draft && save.draft.years && save.draft.years[D];
    if (y) return y.status === 'complete' || y.status === 'skipped' ? D + 1 : D;
    return cmp(today(save), draftDate(D)) > 0 ? D + 1 : D;
  }
  function draftYears(save) {
    var first = nextDraft(save), n = pickYears(save), out = [];
    for (var i = 0; i < n; i++) out.push(first + i);
    return out;
  }
  function pickId(year, round, teamId) { return 'pick-' + year + '-r' + round + '-' + teamId; }

  // Creates missing picks for the horizon (every round of the rules; none while the draft is off) and
  // lapses picks of drafts that have passed. Idempotent; existing picks are never removed.
  function ensurePicks(save) {
    var ps = pickStore(save), first = nextDraft(save), R = deps().DRules.read(save.league && save.league.rules);
    Object.keys(ps.picks).forEach(function (id) {
      var p = ps.picks[id];
      if (p.status === 'active' && p.year < first) p.status = 'lapsed';
    });
    if (R.draftEnabled !== 'on') return ps;
    draftYears(save).forEach(function (y) {
      (save.teams || []).forEach(function (t) {
        for (var r = 1; r <= R.draftRounds; r++) {
          var id = pickId(y, r, t.id);
          if (!ps.picks[id]) ps.picks[id] = { id: id, year: y, round: r, originalTeamId: t.id, ownerId: t.id, protection: null, status: 'active', history: [] };
        }
      });
    });
    return ps;
  }

  var GM_FIRST = ['Adrian', 'Beth', 'Calvin', 'Diane', 'Everett', 'Fiona', 'Grant', 'Helena', 'Irving', 'Joanna', 'Kendrick', 'Lorraine', 'Malcolm',
    'Nadia', 'Oliver', 'Patricia', 'Quentin', 'Renee', 'Stanley', 'Teresa', 'Ulysses', 'Valerie', 'Wesley', 'Yvonne', 'Bernard', 'Celeste', 'Dominic', 'Erica'];
  var GM_LAST = ['Albright', 'Bancroft', 'Carrington', 'Donnelly', 'Ellison', 'Fitzgerald', 'Garland', 'Hawthorne', 'Ingram', 'Jennings', 'Kimura', 'Langford',
    'Mercer', 'Novak', 'Oduya', 'Pruitt', 'Quinlan', 'Radcliffe', 'Stratton', 'Thibodeaux', 'Underwood', 'Valdez', 'Wexler', 'Yarbrough', 'Zeller', 'Ashworth'];
  // A fictional general manager per CPU team (fixed per dynasty): a name and a style
  function ensureGMs(save) {
    var s = store(save), used = {};
    Object.keys(s.gms).forEach(function (id) { used[s.gms[id].name] = true; });
    (save.teams || []).forEach(function (t) {
      if (t.id === save.userTeamId || s.gms[t.id]) return;
      var r = deps().R.rng('trade-gm:' + s.seed + ':' + t.id), nm, guard = 0;
      do { nm = r.pick(GM_FIRST) + ' ' + r.pick(GM_LAST); } while (used[nm] && guard++ < 50);
      used[nm] = true;
      s.gms[t.id] = { name: nm, lean: Math.round((r.next() - 0.5) * 24) / 100, aggression: Math.round((0.6 + r.next() * 0.8) * 100) / 100, stubborn: Math.round(r.next() * 200) / 10000 };
    });
    return s.gms;
  }
  function Ctl() { return typeof HDControl !== 'undefined' ? HDControl : require('./control.js'); }
  function gmOf(save, teamId) {
    if (teamId === save.userTeamId) return { name: save.gm && save.gm.name || 'You', lean: 0, aggression: 1, stubborn: 0, user: true };
    return ensureGMs(save)[teamId] || { name: 'The general manager', lean: 0, aggression: 1, stubborn: 0 };
  }

  function ensure(save) {
    store(save);
    if (save.teams && save.calendar) { ensurePicks(save); ensureGMs(save); }
    return save.trades;
  }

  /* --- calendar ----------------------------------------------------------------------------------- */

  function deadlineOf(save) {
    var d = deps(), s = d.Schedule.season(save, save.calendar.seasonYear);
    return s && s.calendar ? d.Schedule.keyDates(s).deadline : null;
  }
  /** -> { open, reason, deadline, label, detail } */
  function tradeWindow(save) {
    var ph = save.calendar.phase, dl = deadlineOf(save), t = today(save);
    var passed = !!(dl && cmp(t, dl) > 0);
    if (ph === 'playoffs') return { open: false, reason: 'playoffs', deadline: dl, deadlinePassed: true, label: 'Closed', detail: 'Trading reopens after the Finals.' };
    if (ph === 'regular-season' && passed) return { open: false, reason: 'deadline', deadline: dl, deadlinePassed: true, label: 'Closed', detail: 'The trade deadline passed on ' + deps().Season.formatDate(dl, 'medium') + '. Trading reopens after the Finals.' };
    var xf = typeof module === 'object' && module.exports ? require('./expansion.js') : (typeof self !== 'undefined' ? self.HDExpansion : null);
    var fz = xf && save.expansion ? xf.tradeFreeze(save) : null;      // expansion: lists are frozen until the expansion draft ends
    if (fz) return { open: false, reason: 'expansion', deadline: dl, deadlinePassed: passed, label: 'Frozen', detail: fz.detail };
    if (ph === 'offseason') return { open: true, reason: 'offseason', deadline: dl, deadlinePassed: passed, label: 'Open (offseason)', detail: 'Offseason trading is open until next season’s deadline.' };
    return { open: true, reason: 'open', deadline: dl, deadlinePassed: false, label: 'Open', detail: dl ? 'Trades are allowed through the deadline, ' + deps().Season.formatDate(dl, 'medium') + '.' : 'No trade deadline this season: trades are allowed until the playoffs begin.' };
  }

  /* --- context and team profiles ------------------------------------------------------------------- */

  function context(save) {
    var d = deps(), Sn = d.Season, Y = save.calendar.seasonYear, ph = save.calendar.phase, t = today(save);
    var s = d.Schedule.season(save, Y), c = s && s.calendar;
    var f0 = 1, daysLeft = 170, prog = 0;
    if (ph === 'regular-season' && c) {
      var total = Math.max(1, Sn.daysBetween(c.opening, c.finale));
      daysLeft = Math.max(0, Sn.daysBetween(t, c.finale));
      f0 = clamp(daysLeft / total, 0.05, 1);
    } else if (ph === 'playoffs') { f0 = 0.05; daysLeft = 0; }
    if (s && ph !== 'offseason') {
      var reg = s.games.filter(function (g) { return g.phase === 'regular'; });
      prog = reg.length ? reg.filter(function (g) { return g.status === 'final'; }).length / reg.length : 0;
    }
    var C = { save: save, cap: cap(save), tax: taxLine(save), baseYear: ph === 'offseason' ? Y + 1 : Y, offseason: ph === 'offseason',
      f0: f0, daysLeft: daysLeft, prog: prog, nextDraft: nextDraft(save), years: pickYears(save), draft: draftRules(save), rosterMax: save.league.rules.rosterSize,
      difficulty: save.league.rules.difficulty || 'pro', lines: {}, vals: {} };
    // Financial Rules: cap type and salary matching (null: no matching)
    C.capType = d.FinRules ? d.FinRules.capType(save.league.rules) : 'soft';
    C.match = d.FinRules ? d.FinRules.tradeMatch(save.league.rules) : CONFIG.match.pct;
    // the cap growth a manager can plan on (fixed rate, or randomized inflation's average; never a draw not
    // yet made): a salary k seasons out is weighed against the cap expected then, so a long deal looks
    // cheaper as the cap grows and dearer under deflation. The offseason's next season hasn't grown yet.
    // Prudent: half of a projected rise (a projection isn't a promise, and the luxury tax still bites if it
    // doesn't come), all of a projected fall. Planning on the full rise put 13 of 30 teams in the tax by
    // season three at 4% growth (8 without growth awareness): validate-financial-seasons.js.
    var xr = d.FinRules && d.FinRules.expectedRate ? d.FinRules.expectedRate(save.league.rules) : 0;
    C.capGrowth = 1 + (xr > 0 ? xr / 2 : xr) / 10000;
    C.capAt = function (k) { return C.cap * Math.pow(C.capGrowth, k + (C.offseason ? 1 : 0)); };
    C.finCfg = Object.assign({}, d.Finance.DEFAULT_CONFIG || {}, save.finances && save.finances.config || {}, { salaryCap: C.cap, luxuryTax: C.tax });
    if (!C.finCfg.taxRates) C.finCfg.taxRates = [1.5, 1.75, 2.5, 3.25];
    if (!C.finCfg.taxBracketSize) C.finCfg.taxBracketSize = 5000000;
    C.lg = leagueProfile(save, C);
    var ovrs = (save.players || []).filter(function (p) { return p.teamId; }).map(function (p) { return p.overall; }).sort(function (a, b) { return b - a; });
    C.elite = { top: ovrs[0] || 99, thr: ovrs[Math.min(ovrs.length - 1, CONFIG.star.rank - 1)] || 90, cache: {} };
    return C;
  }

  function top8(list) { return list.slice().sort(function (a, b) { return b.overall - a.overall; }).slice(0, 8); }
  function mean(list, f) { return list.length ? list.reduce(function (s, x) { return s + f(x); }, 0) / list.length : 0; }

  function leagueProfile(save, C) {
    var teams = save.teams || [], N = teams.length, byId = {}, GMO = deps().GMO;
    var rows = teams.map(function (t) {
      var r = roster(save, t.id), tp = top8(r), st = save.standings && save.standings[t.id], g = st ? st.wins + st.losses : 0;
      return { id: t.id, strength: mean(tp, function (p) { return p.overall; }), age: mean(tp, function (p) { return p.age; }), g: g, pct: g ? st.wins / g : 0.5 };
    });
    function ranks(key) {
      var sorted = rows.slice().sort(function (a, b) { return a[key] - b[key]; });
      var out = {}; sorted.forEach(function (x, i) { out[x.id] = N > 1 ? i / (N - 1) : 0.5; });
      return out;
    }
    var sR = ranks('strength'), pR = ranks('pct');
    rows.forEach(function (x) {
      var wr = clamp(x.g / 40, 0, 0.7);
      x.score = (1 - wr) * sR[x.id] + wr * pR[x.id];
      var gm = gmOf(save, x.id);
      var agePush = x.age >= 29 ? 0.08 : x.age <= 25 ? -0.08 : 0;
      x.wn = clamp(x.score * 1.25 - 0.12 + (gm.lean || 0) + agePush, 0, 1);
      x.dir = x.wn >= 0.62 ? 'contending' : x.wn <= 0.38 ? 'rebuilding' : 'middle';
      var lean = GMO && GMO.tradeLean ? GMO.tradeLean(save, x.id) : null;   // the user's declared direction (GM Office)
      if (lean) { x.wn = lean.wn; x.dir = lean.dir; }
      byId[x.id] = x;
    });
    return { N: N, byId: byId };
  }
  function direction(save, teamId, C) { C = C || context(save); var x = C.lg.byId[teamId]; return x ? x.dir : 'middle'; }

  // Positions where a team's best player is clearly below its top-8 average
  function needsOf(list) {
    var avg = mean(top8(list), function (p) { return p.overall; });
    return POSITIONS.filter(function (pos) {
      var best = list.filter(function (p) { return p.position === pos; }).reduce(function (m, p) { return Math.max(m, p.overall); }, 0);
      return best < avg - 3;
    });
  }
  function teamCtx(save, teamId, C, list) {
    var x = C.lg.byId[teamId] || { wn: 0.5, dir: 'middle' };
    var sorted = list.slice().sort(function (a, b) { return b.overall - a.overall; });
    var rank = {}; sorted.forEach(function (p, i) { rank[p.id] = i; });
    return { id: teamId, wn: x.wn, dir: x.dir, roster: list, rank: rank, sorted: sorted, needs: needsOf(list) };
  }

  /* --- valuation (hidden) ------------------------------------------------------------------------- */

  function tv(ovr) { return 0.15 * Math.exp((ovr - 80) / 8.5); }

  /* Stars. elite(p) 0..1: where his overall sits between the league's 30th-best and the best, nudged by
     his production (PER). Elite players carry a premium in anyone's hands (premium), cost their own team
     more to give up depending on his situation (retention), and a star can't be bought with a pile of
     lesser pieces (consolidation, in evaluate). */
  function elite(save, p, C) {
    var E = C.elite;
    if (!E) return 0;
    if (E.cache[p.id] != null) return E.cache[p.id];
    var S = CONFIG.star, x = (p.overall - E.thr) / Math.max(S.span, E.top - E.thr);
    if (x > -0.1) {
      var ln = line(save, p, C);
      if (ln && ln.mpg >= 15 && ln.per != null) x += clamp((ln.per - 20) / 50, -S.perAdj, S.perAdj);
    }
    return (E.cache[p.id] = clamp(x, 0, 1));
  }
  // Value lost to consolidation when a star (elite e, talent value before salary starValue) leaves for these incoming values
  function consolidation(ins, e, starValue) {
    var K = CONFIG.star.consolidate, lost = 0;
    if (!(e >= K.from) || ins.length < 2 || !(starValue > 0)) return 0;
    var sorted = ins.filter(function (v) { return v > 0; }).sort(function (a, b) { return b - a; });
    for (var i = 1; i < sorted.length; i++) lost += sorted[i] * (1 - (K.floor + (1 - K.floor) * Math.min(1, sorted[i] / (K.full * starValue))));
    return lost;
  }
  function premium(save, p, C) { var e = elite(save, p, C); return 1 + CONFIG.star.premium * Math.pow(e, 1.5); }
  /**
   * How much more a star is worth to the team that has him than his trade value: × (1 + elite × reasons).
   * Reasons (sum, about −0.35..+1.3): youth, his importance and production, years left and the odds he
   * re-signs, morale and a trade request, the team's direction (contenders keep stars; rebuilders sell
   * older ones) and tax pressure. Never below CONFIG.star.retain.min, so a requested star keeps real value.
   * -> { mult, e, reasons: { key: amount } }
   */
  function retention(save, p, tp, C) {
    var e = elite(save, p, C), R = { };
    if (e <= 0) return { mult: 1, e: 0, reasons: R };
    var d = deps(), age = p.age, dir = tp.dir;
    R.age = age <= 24 ? 0.35 : age <= 27 ? 0.25 : age <= 30 ? 0.1 : age <= 32 ? -0.05 : -0.2;
    if (dir === 'rebuilding') R.age += age >= 29 ? -0.25 : age <= 25 ? 0.1 : 0;
    var rank = tp.rank[p.id] != null ? tp.rank[p.id] : 9;
    R.role = rank === 0 ? 0.2 : rank === 1 ? 0.1 : 0;
    var ln = line(save, p, C);
    if (ln && ln.mpg >= 15 && ln.per != null) R.role += clamp((ln.per - 20) / 40, -0.1, 0.1);
    var c = d.Contracts.activeContract(save, p.id), left = 0;
    if (c) for (var k = 1; k <= 5; k++) { var y = d.Contracts.yearFor(c, C.baseYear + k); if (!y || y.optionStatus === 'declined') break; if (y.option === 'player' && y.optionStatus === 'pending') { left += 0.5; break; } left++; }
    var m = p.condition && typeof p.condition.morale === 'number' ? p.condition.morale : 60;
    var out = d.Morale && d.Morale.contractOutlook ? d.Morale.contractOutlook(m, p.personality, p.traits) : { resignWillingness: 0.6 };
    R.contract = left >= 3 ? 0.2 : left >= 2 ? 0.1 : left >= 1 ? 0 : -0.25;
    if (left < 1.5 && out.resignWillingness < 0.4) R.contract -= 0.2;                           // likely gone in free agency
    var asked = p.condition && p.condition.tradeRequestAt && p.condition.tradeRequestAt >= d.Season.windowStart(save.calendar.seasonYear - (C.offseason ? 0 : 1));
    R.morale = asked ? -0.6 : m < 30 ? -0.3 : m < 45 ? -0.15 : m >= 70 ? 0.05 : 0;
    R.direction = dir === 'contending' ? 0.35 : dir === 'middle' ? 0.1 : -0.15;
    var sal = salaryOf(save, p, C.baseYear), pay = d.Contracts.teamPayroll(save, tp.id, C.baseYear) || 0;
    R.money = dir !== 'contending' && pay > C.tax && sal > 0.25 * C.cap ? -0.08 : 0;
    var sum = 0; Object.keys(R).forEach(function (k) { sum += R[k]; });
    sum = clamp(sum, -0.35, CONFIG.star.retain.cap);
    return { mult: Math.max(CONFIG.star.retain.min, 1 + e * sum), e: e, reasons: R };
  }
  function growth(age) { return age <= 20 ? 3.5 : age <= 22 ? 2.5 : age <= 24 ? 1.5 : age <= 26 ? 0.7 : age <= 29 ? 0 : age <= 31 ? -1 : age <= 33 ? -2 : -3; }
  var USE = [1, 1, 1, 1, 1, 0.9, 0.85, 0.8, 0.65, 0.6, 0.45, 0.4, 0.3, 0.25, 0.2, 0.15, 0.15];
  var W_NOW = [1, 0.7, 0.45, 0.3, 0.2], W_LATER = [0.55, 0.8, 0.9, 0.85, 0.75];

  function line(save, p, C) {
    if (!(p.id in C.lines)) { try { C.lines[p.id] = deps().FA.statLine(save, p); } catch (e) { C.lines[p.id] = null; } }
    return C.lines[p.id];
  }
  function salaryOf(save, p, year) {
    var K = deps().Contracts, c = K.activeContract(save, p.id), y = c && K.yearFor(c, year);
    return y && y.optionStatus !== 'declined' ? y.capHit : 0;
  }

  /**
   * Value of a player to a team (tp: teamCtx with the roster he'd be on).
   * -> { net, now, future, cost } (cap shares; never shown)
   */
  function playerValue(save, p, tp, C) {
    var d = deps(), K = d.Contracts, cp = C.cap, c = K.activeContract(save, p.id);
    var rank = tp.rank[p.id] != null ? tp.rank[p.id] : tp.roster.length;
    var use0 = USE[Math.min(USE.length - 1, rank)];
    var ln = line(save, p, C), adj = ln && ln.mpg >= 15 && ln.per != null ? clamp((ln.per - 15) * 0.25, -2.5, 2.5) : 0;
    var fit = 1;
    var better = tp.roster.filter(function (q) { return q.id !== p.id && q.position === p.position && q.overall >= p.overall + 2 && tp.rank[q.id] < 8; }).length;
    if (better >= 2) fit = 0.85; else if (tp.needs.indexOf(p.position) !== -1 && rank < 8) fit = 1.12;
    var inj = d.Injuries && d.Injuries.status ? d.Injuries.status(save, p) : null;
    var hist = (p.injuryHistory || []).filter(function (j) { return j.days >= 20 && j.date && Number(String(j.date).slice(0, 4)) >= save.calendar.seasonYear - 2; }).length;
    var histF = Math.max(0.8, 1 - 0.04 * hist);
    var wn = tp.wn, costMult = 0.8 + 0.4 * (1 - wn);
    var o = p.overall, pot = Math.max(p.potential || o, o), age = p.age;
    var prem = premium(save, p, C);                                                     // stars: scarce in anyone's hands
    var out = { net: 0, now: 0, future: 0, cost: 0 };
    for (var k = 0; k < 5; k++) {
      if (k > 0) { var g = growth(age + k - 1); o = g > 0 ? Math.min(pot, o + g) : o + g; }
      var year = C.baseYear + k, f = k === 0 ? C.f0 : 1;
      var vf = k === 0 ? Math.min(1, C.f0 + (C.f0 < 1 ? wn * 0.25 : 0)) : 1;
      if (inj && k === 0) vf *= inj.seasonEnding ? 0 : Math.max(0, 1 - inj.daysLeft / Math.max(1, C.daysLeft || 170));
      if (inj && k === 1 && inj.daysLeft > (C.daysLeft || 0) + 150) vf *= 0.5;
      var use = k === 0 ? use0 : 0.5 * use0 + 0.4;
      var w = wn * W_NOW[k] + (1 - wn) * W_LATER[k];
      var raw = tv(o + (k === 0 ? adj : adj * 0.5)) * histF * vf * prem;
      // a good player keeps resale value even buried on a deep bench
      var val = Math.max(raw * use * (k === 0 ? fit : 1), raw * 0.6);
      var y = c && K.yearFor(c, year);
      if (y && y.optionStatus === 'declined') y = null;
      if (!y) {
        // after the contract: restricted free agency keeps him (match rights), Bird rights a little
        if (c && k > 0) {
          var mkt = K.marketShare(o);
          var ctl = c.type === 'rookie-scale' ? 0.6 : 0.15;
          out.future += ctl * Math.max(0, val - mkt) * w;
          out.net += ctl * Math.max(0, val - mkt) * w;
        }
        break;
      }
      var cpk = C.capGrowth === 1 ? cp : C.capAt(k);
      var sal = y.salary / cpk * f;
      if (y.option === 'team' && y.optionStatus === 'pending' && val < sal) break;              // the team would decline it
      if (y.option === 'player' && y.optionStatus === 'pending' && K.marketShare(o) > sal * 1.05) break;  // he'd opt out
      var cost = sal * w * costMult;                                                             // money is discounted like the talent
      if (y.guarantee !== 'full' && val < sal) {
        var gtd = K.guaranteedFor(y) / cpk * f;
        if (gtd < sal) { cost = gtd * w * costMult; val = 0; }                            // he'd be waived
      }
      if (k === 0) out.now += val * w; else out.future += val * w;
      out.cost += cost;
      out.net += val * w - cost;
    }
    // the prime a five-year window can't see: young players with real upside (ceilings aren't certain)
    if (age <= 24 && pot > p.overall) {
      var ceil = pot - (pot - p.overall) * 0.3, ctl = c && (c.type === 'rookie-scale' || c.years.length - 1 >= 3) ? 1 : 0.6;
      var tail = 0.6 * Math.max(0, tv(ceil) - K.marketShare(ceil) * 0.5) * ctl * (1 - 0.4 * wn) * histF;
      out.future += tail; out.net += tail;
    }
    return out;
  }

  function slotValue(slot, round, N) {
    var x = (slot - 1) * 30 / Math.max(1, N);
    return round === 1 ? 0.2 * Math.exp(-x / 6.5) + 0.025 : 0.012 * Math.exp(-x / 15) + 0.004;
  }
  // Slot distribution for a pick: from the original team's standing, less certain further out
  function slotDist(save, pick, C) {
    var N = C.lg.N, x = C.lg.byId[pick.originalTeamId], pct = x ? x.score : 0.5, k = Math.max(0, pick.year - C.nextDraft);
    var center, sd, slot = k === 0 && deps().Draft ? deps().Draft.slotOf(save, pick) : null;
    if (slot) { center = slot; sd = 0.35; }                                   // the official order is set (after the lottery)
    else if (k === 0 && !C.offseason) { center = 1 + (N - 1) * pct; sd = N * (0.3 - 0.2 * C.prog); }
    else { var pk = 0.5 + (pct - 0.5) * Math.pow(0.55, k + (C.offseason ? 1 : 0)); center = 1 + (N - 1) * pk; sd = N * Math.min(0.6, 0.32 + 0.08 * k); }
    if (!slot) sd = Math.max(1.2, sd);
    var w = [], sum = 0;
    for (var s = 1; s <= N; s++) { var z = (s - center) / sd, v = Math.exp(-0.5 * z * z); w.push(v); sum += v; }
    return { center: center, sd: sd, k: k, slot: slot, weights: w.map(function (v) { return v / sum; }) };
  }
  function lotteryTeamsN(save, C) {
    if (C.lotteryN == null) C.lotteryN = deps().DRules.lotteryOn(save.league.rules) ? deps().DRules.eligibleCount(save.league.rules, save.teams) : 0;
    return C.lotteryN;
  }
  // spec: protection terms (the pick's own, or ones being attached); a protected slot isn't conveyed,
  // and its rollover is worth the next draft's pick on the remaining terms
  function pickValue(save, pick, tp, C, spec) {
    var P = deps().Prot, terms = P.normalize(spec !== undefined ? spec : pick.protection);
    var dist = slotDist(save, pick, C), N = C.lg.N, e = 0, kept = 0, lim = terms ? (terms.kind === 'lottery' ? (pick.round === 1 ? lotteryTeamsN(save, C) : 0) : terms.n) : 0;
    dist.weights.forEach(function (w, i) { if (i < lim) kept += w; else e += w * slotValue(i + 1, pick.round, N); });
    var v = e * (0.65 * tp.wn + 1.25 * (1 - tp.wn)) * Math.pow(0.95, dist.k);
    if (terms && kept > 0 && (terms.carry > 0 || terms.final === 'unprotected')) {
      var next = { year: pick.year + 1, round: pick.round, originalTeamId: pick.originalTeamId, protection: null };
      v += kept * pickValue(save, next, tp, C, terms.carry > 0 ? Object.assign({}, terms, { carry: terms.carry - 1 }) : null);
    }
    return v;
  }
  /** Display projection: the next draft only. -> { range: [lo, hi] | null, text } */
  function projection(save, pick, C) {
    C = C || context(save);
    if (pick.status !== 'active') return { range: null, text: '—' };
    var dist = slotDist(save, pick, C), N = C.lg.N;
    if (dist.slot) { var at = Math.round(dist.center) + (pick.round - 1) * N; return { range: [at, at], text: 'Pick ' + at + ' (official)' }; }
    if (dist.k > 0 || C.offseason) return { range: null, text: 'Too early to project' };
    var spread = Math.max(2, Math.round(dist.sd * 0.6)), off = (pick.round - 1) * N;
    var lo = clamp(Math.round(dist.center) - spread, 1, N) + off, hi = clamp(Math.round(dist.center) + spread, 1, N) + off;
    return { range: [lo, hi], text: 'Picks ' + lo + '–' + hi };
  }

  /* --- assets --------------------------------------------------------------------------------------- */

  function picks(save) { return pickStore(save).picks; }
  function pickById(save, id) { return picks(save)[id] || null; }
  function roundWord(r) { return deps().DRules.roundWord(r); }
  function pickLabel(save, pick, opts) {
    var t = teamById(save, pick.originalTeamId), own = opts && opts.ownerId ? opts.ownerId === pick.originalTeamId : pick.ownerId === pick.originalTeamId;
    return pick.year + ' ' + deps().DRules.roundShort(pick.round) + ' round' + (own ? '' : ' (' + (t ? t.abbreviation : 'former team') + ')');
  }
  function pickPhrase(save, pick, from) {
    var t = teamById(save, pick.originalTeamId);
    return (pick.originalTeamId === from ? 'a ' : 'the ' + (t ? t.city : 'former team') + ' ') + pick.year + ' ' + roundWord(pick.round) + ' pick';
  }
  /** "Top-5 protected" (short; lists) / the full terms with the rollover. */
  function protectionLabel(pick) {
    var P = deps().Prot, r = pick && pick.resolution;
    if (r && r.terms) return P.short(r.terms) + (r.result === 'conveyed' ? ' · conveyed' : ' · kept by the original team');
    return P.short(pick && pick.protection);
  }
  function protectionTerms(pick) { return deps().Prot.label(pick && pick.protection); }

  /* --- protections: open obligations, claims and resolution ------------------------------------------- */

  /**
   * Open protection obligations (a protected pick held by another team), with a deal's changes applied:
   * -> [{ pickId, year, round, orig, holder, spec, claims: [year] }]
   */
  function obligations(save, assets, C) {
    var P = deps().Prot, book = picks(save), over = {};
    if (!assets && C && C.obl) return C.obl;
    (assets || []).forEach(function (a) { if (a.kind === 'pick') over[a.id] = a; });
    var out = [];
    Object.keys(book).forEach(function (id) {
      var k = book[id];
      if (k.status !== 'active') return;
      var owner = over[id] ? over[id].to : k.ownerId, spec = P.normalize(over[id] && over[id].protection ? over[id].protection : k.protection);
      if (!spec || owner === k.originalTeamId) return;
      out.push({ pickId: id, year: k.year, round: k.round, orig: k.originalTeamId, holder: owner, spec: spec, claims: P.claimYears(k.year, spec) });
    });
    if (!assets && C) C.obl = out;
    return out;
  }
  /** The obligation that may claim this pick (one of its original team's later picks), or null. */
  function claimOn(pick, obl) {
    for (var i = 0; i < obl.length; i++) {
      var o = obl[i];
      if (o.orig === pick.originalTeamId && o.round === pick.round && o.pickId !== pick.id && o.claims.indexOf(pick.year) !== -1) return o;
    }
    return null;
  }

  /**
   * The draft's order is official (scripts/draft.js): every protected pick of year D held by another
   * team conveys, or returns to its original team with the obligation rolled forward.
   * rows: HDDraft.order rows ({ pickId, round, pick (slot within the round), overall, lottery }).
   * -> [{ type: 'conveyed' | 'kept' , pick, holder, slot, overall, next?: pick, nextTerms?: 'rolled' | 'unprotected' | 'ended' | 'unavailable' }]
   */
  function resolveProtections(save, D, rows, date) {
    var P = deps().Prot, book = picks(save), events = [];
    date = date || today(save);
    (rows || []).forEach(function (row) {
      var k = book[row.pickId];
      if (!k || k.year !== D || k.status !== 'active' || k.resolution || !P.normalize(k.protection) || k.ownerId === k.originalTeamId) return;
      var spec = P.normalize(k.protection), holder = k.ownerId;
      if (!P.covers(spec, row.pick, row.lottery)) {
        k.resolution = { result: 'conveyed', slot: row.pick, overall: row.overall, date: date, holder: holder, terms: spec };
        k.protection = null;                         // settled: the pick trades on (draft night) as an ordinary pick
        events.push({ type: 'conveyed', pick: k, terms: spec, holder: holder, slot: row.pick, overall: row.overall });
        return;
      }
      k.ownerId = k.originalTeamId;
      k.history.push({ date: date, from: holder, to: k.originalTeamId, reason: 'protected' });
      var ev = { type: 'kept', pick: k, terms: spec, holder: holder, slot: row.pick, overall: row.overall, nextTerms: 'ended' };
      if (spec.carry > 0 || spec.final === 'unprotected') {
        var next = book[pickId(D + 1, k.round, k.originalTeamId)];
        if (next && next.status === 'active' && next.ownerId === k.originalTeamId) {
          next.ownerId = holder;
          next.protection = spec.carry > 0 ? { kind: spec.kind, n: spec.n, carry: spec.carry - 1, final: spec.final, rolledFrom: k.id } : null;
          next.history.push({ date: date, from: k.originalTeamId, to: holder, reason: spec.carry > 0 ? 'protection-rollover' : 'protection-conveys-unprotected' });
          ev.next = next; ev.nextTerms = spec.carry > 0 ? 'rolled' : 'unprotected';
        } else ev.nextTerms = 'unavailable';       // no later pick to claim (the draft is off): the obligation ends
      }
      k.resolution = { result: 'kept', slot: row.pick, overall: row.overall, date: date, holder: holder, terms: spec, next: ev.next ? ev.next.id : null, nextTerms: ev.nextTerms };
      k.protection = null;
      events.push(ev);
    });
    return events;
  }

  /* --- pick swaps ------------------------------------------------------------------------------------- */
  // Swap = { id, year, round, favored: pickId, subject: pickId, created, tradeId, status: 'active' | 'exercised' |
  //   'kept' (not better, not used) | 'void', result? }. Whoever owns `favored` holds the right; whoever owns
  //   `subject` owes it. Both picks stay tradable and the swap follows them. A pick is in one active swap at most.

  function swapBook(save) { return pickStore(save).swaps; }
  function swapList(save, filter) {
    var b = swapBook(save);
    return Object.keys(b).map(function (id) { return b[id]; }).filter(function (x) { return x && (!filter || filter(x)); });
  }
  /** The active swap a pick belongs to, or null. */
  function swapOf(save, id) {
    var b = swapBook(save);
    for (var k in b) if (b[k] && b[k].status === 'active' && (b[k].favored === id || b[k].subject === id)) return b[k];
    return null;
  }
  // a swap or any of its sides resolved for that pick (newest first)
  function swapHistoryOf(save, id) {
    return swapList(save, function (x) { return x.favored === id || x.subject === id; }).sort(function (a, b) { return cmp(b.created || '', a.created || ''); })[0] || null;
  }
  function abbrOf(save, id) { var t = teamById(save, id); return t ? t.abbreviation : '—'; }
  /** The swap terms on a pick, from that pick's point of view ('' when none). */
  function swapLabel(save, pick) {
    var x = pick && (swapOf(save, pick.id) || swapHistoryOf(save, pick.id));
    if (!x) return '';
    var book = picks(save), mine = x.favored === pick.id, other = book[mine ? x.subject : x.favored];
    var ot = other ? abbrOf(save, other.originalTeamId) + '’s pick' : 'another pick';
    if (x.status === 'active') return mine ? 'Swap right over ' + ot : 'Subject to a swap with ' + ot;
    if (x.status === 'exercised') return 'Swapped with ' + ot;
    if (x.status === 'kept') return 'Swap with ' + ot + ' not used';
    return 'Swap with ' + ot + ' void';
  }
  /** Plain words for a swap in a deal: "The Boston Ironsides may swap BOS’s 2027 1st round pick for CHA’s" ("You" when viewer holds it). */
  function swapPhrase(save, sw, viewer) {
    var book = picks(save), f = book[sw.favored], j = book[sw.subject];
    if (!f || !j) return 'A pick swap';
    return (viewer && viewer === sw.to ? 'You' : 'The ' + cityOf(teamById(save, sw.to))) + ' may swap ' + abbrOf(save, f.originalTeamId) + '’s ' + f.year + ' ' + roundShort(f.round) + ' round pick for ' + abbrOf(save, j.originalTeamId) + '’s';
  }
  function roundShort(r) { return deps().DRules.roundShort(r); }

  /** Problems with the swaps a deal would create. -> [{ code, text, teamId?, assetId? }] */
  function swapErrors(save, deal, C) {
    var out = [], sws = deal.swaps || [], book = picks(save), P = deps().Prot, teams = deal.teams || [], moving = {}, used = {};
    if (!sws.length) return out;
    (deal.assets || []).forEach(function (a) { if (a.kind === 'pick') moving[a.id] = a; });
    var R = C.draft || draftRules(save);
    if (R.pickSwaps !== 'on') { out.push({ code: 'swaps-off', text: ISSUES['swaps-off'] }); return out; }
    var obl = obligations(save, deal.assets || []);
    sws.forEach(function (sw) {
      var f = book[sw.favored], j = book[sw.subject];
      var bad = function (code, k, tid) { out.push({ code: code, text: issueText(save, code, k ? pickLabel(save, k) : null), teamId: tid || sw.from, assetId: k ? k.id : null }); };
      if (!f || !j || f.id === j.id || f.year !== j.year || f.round !== j.round || teams.indexOf(sw.from) === -1 || teams.indexOf(sw.to) === -1 || sw.from === sw.to) {
        out.push({ code: 'swap-invalid', text: ISSUES['swap-invalid'] }); return;
      }
      // held by the right teams once the deal's own pick moves are applied
      var ownF = moving[f.id] ? moving[f.id].to : f.ownerId, ownJ = moving[j.id] ? moving[j.id].to : j.ownerId;
      if (ownF !== sw.to || ownJ !== sw.from) { out.push({ code: 'swap-invalid', text: ISSUES['swap-invalid'] }); return; }
      [f, j].forEach(function (k) {
        if (used[k.id] || swapOf(save, k.id)) return bad('swap-conflict', k);
        used[k.id] = true;
        if (moving[k.id]) return bad('swap-moving', k);
        var iss = pickIssue(save, k, k.ownerId, C);
        if (iss && iss !== 'encumbered') return bad(iss, k, k.ownerId);
        if (P.normalize(k.protection) || iss === 'encumbered' || claimOn(k, obl)) return bad('swap-protected', k);
        if (settledYear(save, k.year)) return bad('swap-settled', k);
      });
    });
    return out;
  }
  function settledYear(save, Y) {
    var dr = save.draft && save.draft.years && save.draft.years[Y];
    return !!(dr && (dr.swapsSettled || dr.status === 'complete' || dr.status === 'in-progress' || dr.order));
  }

  /** Expected value of a swap right to its holder (the grantor loses the same). */
  function swapValue(save, sw, tp, C) {
    var book = picks(save), f = book[sw.favored], j = book[sw.subject];
    if (!f || !j) return 0;
    var df = slotDist(save, f, C), dj = slotDist(save, j, C), N = C.lg.N, e = 0;
    df.weights.forEach(function (wf, a) {
      if (!wf) return;
      var vf = slotValue(a + 1, f.round, N);
      dj.weights.forEach(function (wj, b) { if (wj && b < a) e += wf * wj * (slotValue(b + 1, j.round, N) - vf); });
    });
    // two picks can't land in the same slot: independence overstates slightly, fine for a valuation
    return e * (0.65 * tp.wn + 1.25 * (1 - tp.wn)) * Math.pow(0.95, Math.max(df.k, dj.k));
  }

  /**
   * The draft's order is official: each active swap of year D is exercised when the subject pick
   * lands ahead of the favored one (the two picks exchange owners), else it stays unused. A swap whose
   * picks are gone or held by the same team is void. Creation order; a pick is in one swap at most,
   * so no pick can go to two teams. rows: HDDraft.order rows. -> [{ type, swap, holder, grantor, favored, subject }]
   */
  function resolveSwaps(save, D, rows, date) {
    var book = picks(save), at = {}, events = [];
    date = date || today(save);
    (rows || []).forEach(function (r) { at[r.pickId] = r.overall; });
    swapList(save, function (x) { return x.status === 'active' && x.year === D; }).sort(function (a, b) { return cmp(a.created || '', b.created || '') || (a.id < b.id ? -1 : 1); }).forEach(function (x) {
      var f = book[x.favored], j = book[x.subject];
      if (!f || !j || f.status !== 'active' || j.status !== 'active' || at[f.id] == null || at[j.id] == null) { x.status = 'void'; x.result = { date: date, reason: 'unavailable' }; events.push({ type: 'void', swap: x }); return; }
      var holder = f.ownerId, grantor = j.ownerId;
      if (holder === grantor) { x.status = 'void'; x.result = { date: date, reason: 'same-owner', holder: holder }; events.push({ type: 'void', swap: x }); return; }
      var res = { date: date, holder: holder, grantor: grantor, favoredOverall: at[f.id], subjectOverall: at[j.id] };
      if (at[j.id] < at[f.id]) {
        f.ownerId = grantor; j.ownerId = holder;
        f.history.push({ date: date, from: holder, to: grantor, reason: 'swap', swapId: x.id });
        j.history.push({ date: date, from: grantor, to: holder, reason: 'swap', swapId: x.id });
        x.status = 'exercised';
      } else x.status = 'kept';
      x.result = res;
      events.push({ type: x.status, swap: x, holder: holder, grantor: grantor, favored: f, subject: j });
    });
    return events;
  }
  /** Swaps whose draft has passed without a resolution, or whose picks lapsed, are void. */
  function sweepSwaps(save) {
    var book = picks(save), first = nextDraft(save);
    swapList(save, function (x) { return x.status === 'active'; }).forEach(function (x) {
      var f = book[x.favored], j = book[x.subject];
      if (!f || !j || f.status === 'lapsed' || j.status === 'lapsed' || x.year < first) { x.status = 'void'; x.result = { date: today(save), reason: 'lapsed' }; }
    });
  }

  function playerIssue(save, p, teamId, C) {
    var d = deps(), K = d.Contracts;
    if (!p || p.teamId !== teamId) return 'not-on-team';
    var c = K.activeContract(save, p.id);
    if (!c) return 'no-contract';
    if (c.term) return 'ten-day';
    if (c.clauses && c.clauses.noTrade) return 'no-trade';
    var live = c.years.filter(function (y) { return y.optionStatus !== 'declined'; });
    if (C.offseason && (!live.length || live[live.length - 1].seasonYear < C.baseYear)) return 'expiring';
    if (!c.preDynasty && c.signedDate && d.Season.daysBetween(c.signedDate, today(save)) < CONFIG.signedWaitDays) return 'recently-signed';
    return null;
  }
  function tradableFrom(save, p) {
    var c = deps().Contracts.activeContract(save, p.id);
    return c && c.signedDate ? deps().Season.addDays(c.signedDate, CONFIG.signedWaitDays) : null;
  }
  // Every trade path (builder, Trade Finder, CPU offers, CPU-to-CPU, execution) reads picks through here
  function pickIssue(save, pick, teamId, C) {
    if (!pick || pick.ownerId !== teamId) return 'not-owned';
    if (pick.status !== 'active' || pick.year < C.nextDraft) return 'lapsed';
    var R = C.draft || draftRules(save);
    if (R.draftEnabled !== 'on') return 'draft-off';
    if (R.pickTrading !== 'on') return 'picks-off';
    if (pick.round > R.draftRounds) return 'round-off';
    if (pick.year > C.nextDraft + C.years - 1) return 'beyond-horizon';
    if (pick.ownerId === pick.originalTeamId && claimOn(pick, obligations(save, null, C))) return 'encumbered';
    return null;
  }
  function assetIssue(save, a, teamId, C) {
    return a.kind === 'player' ? playerIssue(save, playerById(save, a.id), teamId, C) : a.kind === 'pick' ? pickIssue(save, pickById(save, a.id), teamId, C) : 'not-owned';
  }
  function assetName(save, a, from) {
    if (a.kind === 'player') { var p = playerById(save, a.id); return p ? name(p) : 'A player'; }
    var k = pickById(save, a.id); return k ? pickLabel(save, k, { ownerId: from }) : 'A pick';
  }

  /** Tradable assets a team holds now. -> { players: [{ player, issue }], picks: [{ pick, issue }] } */
  function assetsOf(save, teamId, C) {
    C = C || context(save);
    var players = roster(save, teamId).sort(function (a, b) { return b.overall - a.overall; }).map(function (p) { return { player: p, issue: playerIssue(save, p, teamId, C) }; });
    var list = Object.keys(picks(save)).map(function (id) { return picks(save)[id]; })
      .filter(function (k) { return k.ownerId === teamId && k.status === 'active' && k.year >= C.nextDraft; })
      .sort(function (a, b) { return a.year - b.year || a.round - b.round || (a.originalTeamId === teamId ? -1 : 1); })
      .map(function (k) { return { pick: k, issue: pickIssue(save, k, teamId, C) }; });
    return { players: players, picks: list };
  }

  /* --- legality ------------------------------------------------------------------------------------- */

  function issueText(save, code, subject, text) {
    if (text) return text;
    var base = ISSUES[code] || 'This trade isn’t allowed.';
    return subject ? subject + ' ' + base : base;
  }

  /**
   * deal = { teams: [a, b], assets: [{ kind, id, from, to }] }
   * -> { ok, errors: [{ code, text, teamId?, assetId? }], teams: { id: { salaryIn, salaryOut, payrollBefore, payrollAfter,
   *      cap, capSpaceAfter, tax, taxBefore, taxAfter, rosterBefore, rosterAfter, rosterMax, overCap } } }
   */
  /**
   * Restrictions Commissioner Mode may lift (opts.override = { window, salary, roster, contracts, picks }).
   * Ownership, duplicates, the two teams, protections and swaps are never overridable.
   */
  var OVERRIDES = {
    window: ['window-closed'],
    salary: ['salary-match', 'hard-cap'],
    roster: ['roster-full', 'roster-min'],
    contracts: ['ten-day', 'no-trade', 'recently-signed', 'expiring'],
    picks: ['stepien', 'beyond-horizon', 'encumbered']
  };
  function overridden(code, ov) {
    return !!ov && Object.keys(OVERRIDES).some(function (k) { return ov[k] && OVERRIDES[k].indexOf(code) !== -1; });
  }
  function validate(save, deal, C, opts) {
    C = C || context(save);
    var d = deps(), errors = [], lifted = [], W = tradeWindow(save), teams = (deal && deal.teams) || [], ov = opts && opts.override;
    function err(code, text, extra) { (overridden(code, ov) ? lifted : errors).push(Object.assign({ code: code, text: text }, extra || {})); }
    if (!W.open) err('window-closed', W.detail);
    if (teams.length !== 2 || teams[0] === teams[1] || !teamById(save, teams[0]) || !teamById(save, teams[1])) { err('teams', ISSUES.teams); return { ok: false, errors: errors, teams: {} }; }
    var assets = (deal.assets || []).filter(function (a) { return a && (a.kind === 'player' || a.kind === 'pick'); });
    if (!assets.length && !(deal.swaps && deal.swaps.length)) err('empty', ISSUES.empty);
    var seen = {};
    assets.forEach(function (a) {
      if (seen[a.kind + a.id]) err('duplicate', ISSUES.duplicate);
      seen[a.kind + a.id] = true;
      if (teams.indexOf(a.from) === -1 || teams.indexOf(a.to) === -1 || a.from === a.to) { err('teams', ISSUES.teams); return; }
      var code = assetIssue(save, a, a.from, C);
      if (code) {
        var subject = assetName(save, a, a.from);
        var text = issueText(save, code, subject);
        if (code === 'recently-signed') { var p = playerById(save, a.id), when = p && tradableFrom(save, p); if (when) text = subject + ' signed recently and can’t be traded until ' + d.Season.formatDate(when, 'long') + '.'; }
        err(code, text, { teamId: a.from, assetId: a.id });
      }
    });
    protectionErrors(save, assets, C).forEach(function (e) { err(e.code, issueText(save, e.code, e.subject, e.text), { teamId: e.teamId, assetId: e.assetId }); });
    swapErrors(save, deal, C).forEach(function (e) { err(e.code, e.text, { teamId: e.teamId, assetId: e.assetId }); });
    var summary = {};
    teams.forEach(function (tid) {
      var out = assets.filter(function (a) { return a.from === tid; }), inn = assets.filter(function (a) { return a.to === tid; });
      var sal = function (list) { return list.filter(function (a) { return a.kind === 'player'; }).reduce(function (s, a) { var p = playerById(save, a.id); return s + (p ? salaryOf(save, p, C.baseYear) : 0); }, 0); };
      var salaryOut = sal(out), salaryIn = sal(inn);
      var before = d.Contracts.teamPayroll(save, tid, C.baseYear) || 0, after = before - salaryOut + salaryIn;
      var rb = roster(save, tid).length, ra = rb - out.filter(function (a) { return a.kind === 'player'; }).length + inn.filter(function (a) { return a.kind === 'player'; }).length;
      summary[tid] = { salaryIn: salaryIn, salaryOut: salaryOut, payrollBefore: before, payrollAfter: after, cap: C.cap, capSpaceAfter: C.cap - after,
        tax: C.tax, taxBefore: d.Finance.taxBill(before, C.finCfg), taxAfter: d.Finance.taxBill(after, C.finCfg), rosterBefore: rb, rosterAfter: ra, rosterMax: C.rosterMax, overCap: after > C.cap };
      var nm = cityOf(teamById(save, tid));
      if (ra > C.rosterMax && ra > rb) err('roster-full', 'The ' + nm + ' ' + ISSUES['roster-full'], { teamId: tid });
      if (ra < CONFIG.rosterFloor && ra < rb) err('roster-min', 'The ' + nm + ' ' + ISSUES['roster-min'] + ' (' + CONFIG.rosterFloor + ')', { teamId: tid });
      var cp = capProblem(C, before, after, salaryIn, salaryOut);
      if (cp) err(cp, 'The ' + nm + ' ' + (cp === 'salary-match' ? matchText(C) : ISSUES[cp]), { teamId: tid });
      if (stepien(save, tid, assets, C)) err('stepien', 'The ' + nm + ' ' + ISSUES.stepien, { teamId: tid });
    });
    return { ok: !errors.length, errors: errors, teams: summary, overridden: lifted };
  }
  // New protection terms in a deal: who may attach them, valid terms, and the later picks a rollover
  // could claim (still the original team's, uncommitted, not moving in this deal). Also: a pick this
  // deal's new terms would claim can't be traded in the same deal. -> [{ code, teamId, assetId, subject, text? }]
  function protectionErrors(save, assets, C) {
    var P = deps().Prot, out = [], book = picks(save), moving = {};
    assets.forEach(function (a) { if (a.kind === 'pick') moving[a.id] = a; });
    var current = obligations(save, null, C);
    assets.forEach(function (a) {
      if (a.kind !== 'pick' || a.protection == null) return;
      var k = book[a.id];
      if (!k) return;
      var subject = assetName(save, a, a.from), e = function (code, text) { out.push({ code: code, teamId: a.from, assetId: a.id, subject: subject, text: text }); };
      if ((C.draft || draftRules(save)).pickProtections !== 'on') return e('protections-off');
      if (k.originalTeamId !== a.from || k.ownerId !== a.from || P.normalize(k.protection)) return e('protection-owner');
      if (swapOf(save, k.id)) return e('swap-protected', subject + ' is part of a pick swap, so it can’t be protected.');
      var bad = P.validate(a.protection, { round: k.round, teams: (save.teams || []).length });
      if (bad) return e('protection-invalid', subject + ': ' + bad);
      var spec = P.normalize(a.protection);
      if (spec.kind === 'lottery' && !deps().DRules.lotteryOn(save.league.rules)) return e('protection-invalid', subject + ': lottery protection needs a draft lottery (League Rules › Draft & Lottery).');
      var blocked = P.claimYears(k.year, spec).some(function (y) {
        var kk = book[pickId(y, k.round, k.originalTeamId)];
        return kk && (kk.status !== 'active' || kk.ownerId !== k.originalTeamId || moving[kk.id] || claimOn(kk, current));
      });
      if (blocked) e('protection-claims');
    });
    var after = obligations(save, assets);
    assets.forEach(function (a) {
      var k = a.kind === 'pick' && book[a.id];
      if (!k || a.from !== k.originalTeamId || claimOn(k, current)) return;      // already reported by pickIssue
      if (claimOn(k, after)) out.push({ code: 'encumbered', teamId: a.from, assetId: a.id, subject: assetName(save, a, a.from) });
    });
    return out;
  }

  /**
   * First-round picks per future draft for a team, in every conveyance scenario of the protections that
   * involve it (an open obligation conveys in its own draft, in one of its rollover drafts, or not at all).
   * -> [{ year: count }] (one map per scenario; a single map when no protection is involved)
   */
  function firstsByYear(save, tid, assets, C) {
    var P = deps().Prot, book = picks(save), years = {}, over = {};
    for (var i = 0; i < C.years; i++) years[C.nextDraft + i] = 0;
    (assets || []).forEach(function (a) { if (a.kind === 'pick') over[a.id] = a; });
    var obl = obligations(save, assets || []).filter(function (o) { return o.round === 1; }), inObl = {};
    obl.forEach(function (o) { inObl[o.pickId] = true; o.claims.forEach(function (y) { inObl[pickId(y, 1, o.orig)] = true; }); });
    Object.keys(book).forEach(function (id) {
      var k = book[id];
      if (k.round !== 1 || k.status !== 'active' || !(k.year in years) || inObl[id]) return;
      if ((over[id] ? over[id].to : k.ownerId) === tid) years[k.year]++;
    });
    var mine = obl.filter(function (o) { return o.orig === tid || o.holder === tid; });
    // obligations of other teams that touch none of tid's picks don't change its count
    var combos = mine.reduce(function (n, o) { return n * P.outcomes(o.year, o.spec).length; }, 1), out = [];
    if (combos > 512) {           // too many to list: the worst case (tid keeps none of the conditional picks)
      var w = Object.assign({}, years);
      return [w];
    }
    (function rec(idx, acc) {
      if (idx === mine.length) { out.push(acc); return; }
      var o = mine[idx];
      P.outcomes(o.year, o.spec).forEach(function (c) {
        var y2 = Object.assign({}, acc);
        [o.year].concat(o.claims).forEach(function (y) {
          if (!(y in y2)) return;
          var owner = y === c ? o.holder : o.orig;
          if (y !== o.year && !book[pickId(y, 1, o.orig)]) return;           // a later pick that doesn't exist (yet)
          if (owner === tid) y2[y]++;
        });
        rec(idx + 1, y2);
      });
    })(0, years);
    return out;
  }
  function worstCase(maps) {
    var w = {};
    maps.forEach(function (m) { Object.keys(m).forEach(function (y) { w[y] = w[y] == null ? m[y] : Math.min(w[y], m[y]); }); });
    return w;
  }
  function stepienBad(years) {
    var ys = Object.keys(years).map(Number).sort(function (a, b) { return a - b; });
    for (var i = 1; i < ys.length; i++) if (!years[ys[i]] && !years[ys[i - 1]]) return true;
    return false;
  }
  // Only a trade that creates (or adds to) the gap is blocked
  // Bad if any conveyance scenario leaves a gap; only a trade that creates (or widens) it is blocked
  function stepien(save, tid, assets, C) {
    if ((C.draft || draftRules(save)).stepienRule === 'off') return false;      // League Rules › Draft & Lottery
    if (!assets.some(function (a) { return a.kind === 'pick' && a.from === tid; })) return false;
    var after = firstsByYear(save, tid, assets, C);
    if (!after.some(stepienBad)) return false;
    var before = firstsByYear(save, tid, [], C);
    if (!before.some(stepienBad)) return true;
    var wa = worstCase(after), wb = worstCase(before);
    return Object.keys(wa).some(function (y) { return wa[y] < wb[y]; });
  }

  /* --- evaluation (CPU side) ---------------------------------------------------------------------------- */

  function rosterAfter(save, tid, assets) {
    var outIds = assets.filter(function (a) { return a.kind === 'player' && a.from === tid; }).map(function (a) { return a.id; });
    var inn = assets.filter(function (a) { return a.kind === 'player' && a.to === tid; }).map(function (a) { return playerById(save, a.id); }).filter(Boolean);
    return roster(save, tid).filter(function (p) { return outIds.indexOf(p.id) === -1; }).concat(inn);
  }
  function assetValue(save, a, tp, C) {
    if (a.kind === 'player') { var p = playerById(save, a.id); return p ? playerValue(save, p, tp, C) : { net: 0, now: 0, future: 0, cost: 0 }; }
    var k = pickById(save, a.id), v = k ? pickValue(save, k, tp, C, a.protection ? a.protection : undefined) : 0;
    return { net: v, now: 0, future: v, cost: 0, pick: v };
  }

  /**
   * How a deal looks to one team. -> { delta, vin, vout, tax, inNow, outNow, inCost, picksIn, inAge, salaryIn, salaryOut, top }
   * (internal: never shown)
   */
  function evaluate(save, deal, tid, C) {
    C = C || context(save);
    var d = deps(), assets = deal.assets;
    var before = teamCtx(save, tid, C, roster(save, tid)), after = teamCtx(save, tid, C, rosterAfter(save, tid, assets));
    var r = { delta: 0, vin: 0, vout: 0, tax: 0, inNow: 0, outNow: 0, inCost: 0, picksIn: 0, inAges: [], salaryIn: 0, salaryOut: 0, top: null, topValue: -1, dir: before.dir, wn: before.wn,
      star: null, starValue: 0, consolidation: 0 };
    var ins = [];
    assets.forEach(function (a) {
      if (a.to === tid) {
        var v = assetValue(save, a, after, C);
        ins.push(v.net);
        r.vin += v.net; r.inNow += v.now; r.inCost += v.cost; if (a.kind === 'pick') r.picksIn += v.net;
        if (a.kind === 'player') { var p = playerById(save, a.id); if (p) { r.inAges.push(p.age); r.salaryIn += salaryOf(save, p, C.baseYear); } }
      } else if (a.from === tid) {
        var w = assetValue(save, a, before, C);
        if (a.kind === 'player' && w.net > 0) {
          var sp = playerById(save, a.id), ret = sp ? retention(save, sp, before, C) : null;
          if (ret && ret.e > 0) {
            if (ret.e > (r.star ? r.star.e : 0)) { r.star = { id: a.id, e: ret.e, mult: ret.mult, reasons: ret.reasons }; r.starValue = w.net + w.cost; }   // his talent, before salary
            w = Object.assign({}, w, { net: w.net * ret.mult, now: w.now * ret.mult });       // what losing him costs this team
          }
        }
        r.vout += w.net; r.outNow += w.now;
        if (w.net + w.cost > r.topValue) { r.topValue = w.net + w.cost; r.top = a; }
        if (a.kind === 'player') { var q = playerById(save, a.id); if (q) r.salaryOut += salaryOf(save, q, C.baseYear); }
      }
    });
    (deal.swaps || []).forEach(function (sw) {
      if (sw.to === tid) { var v = swapValue(save, sw, after, C); r.vin += v; r.picksIn += v; ins.push(v); }
      else if (sw.from === tid) r.vout += swapValue(save, sw, before, C);
    });
    // A star leaving: the return can't be a pile of lesser pieces. The best incoming asset counts in full;
    // the others weigh floor..1 by their value against `full` × the star's, so premium young players and
    // valuable picks keep their worth while depth pieces add little (roster spots, replacement level).
    if (r.star) { r.consolidation = consolidation(ins, r.star.e, r.starValue); r.vin -= r.consolidation; }
    var payroll = d.Contracts.teamPayroll(save, tid, C.baseYear) || 0;
    var dTax = d.Finance.taxBill(payroll - r.salaryOut + r.salaryIn, C.finCfg) - d.Finance.taxBill(payroll, C.finCfg);
    // Tax matters, but contenders live with it: a fraction of the bill, and relief never counts for more than the salary shed
    r.tax = dTax / C.cap * C.f0 * (0.3 + 0.4 * (1 - before.wn));
    if (r.tax < 0) r.tax = Math.max(r.tax, -Math.max(0, r.salaryOut - r.salaryIn) / C.cap * C.f0);
    r.delta = r.vin - r.vout - r.tax;
    return r;
  }
  function threshold(save, tid, vout, againstUser, C) {
    var m = againstUser ? (CONFIG.margin[C.difficulty] || CONFIG.margin.pro) : CONFIG.cpuMargin;
    var gm = gmOf(save, tid);
    var rel = againstUser && Rep() && save.reputation ? Rep().gmMargin(save, tid) : 0;          // a GM who trusts you needs less
    return m[0] + m[1] * Math.max(0, vout) + (gm.stubborn || 0) + rel;
  }
  // A little day-to-day noise so the same offer isn't judged to the decimal forever
  function noise(save, tid) { var r = deps().R.rng('trade-mood:' + store(save).seed + ':' + tid + ':' + today(save)); return (r.next() - 0.5) * 0.006; }

  function positionPhrase(p) {
    var word = POS_WORD[p.position] || 'player';
    return (p.age >= 28 ? 'an experienced ' : p.age <= 23 ? 'a young ' : 'a ') + word;
  }
  function rejectReason(save, ev, tid, deal) {
    var C = { cap: cap(save) };
    var avgAge = ev.inAges.length ? ev.inAges.reduce(function (s, a) { return s + a; }, 0) / ev.inAges.length : null;
    if (ev.dir === 'rebuilding' && avgAge != null && avgAge >= 28 && ev.picksIn < 0.02) return 'young';
    if (ev.dir === 'contending' && ev.inNow < ev.outNow * 0.6) return 'now';
    if ((ev.salaryIn - ev.salaryOut) / C.cap > 0.03 && ev.inCost > Math.max(0.01, ev.vin + ev.inCost) * 0.6) return 'money';
    return 'value';
  }
  var LINES = {
    young: 'We’d be more interested in acquiring younger talent or future draft capital.',
    now: 'We’re looking for players who can help us compete immediately.',
    money: 'Taking on that contract would limit our financial flexibility moving forward.',
    talks: 'We’ve gone back and forth enough for today. Let’s pick this up another time.',
    illegal: 'We can’t make that work under the league rules.',
    accept: 'We’re comfortable with these terms and are prepared to finalize the trade.',
    acceptRevised: 'We’re comfortable with the revised terms and are prepared to finalize the trade.',
    acceptOwn: 'We still like this deal. Let’s finalize it.',
    changed: 'Circumstances have changed on our end, so we’re going to pass on this one.'
  };
  function valueLine(save, ev) {
    if (ev.top && ev.top.kind === 'player') return 'We don’t believe the proposed return reflects the player’s value to our organization.';
    if (ev.top && ev.top.kind === 'pick') return 'We don’t believe the proposed return reflects the value of that pick to our organization.';
    return 'We don’t believe the proposed return reflects what we’d be giving up.';
  }

  /**
   * The CPU general manager's answer to a deal. -> { accept, reason, message, ev }
   * opts: { revised: true (a counteroffer), own: true (its own proposal) }
   */
  function decide(save, deal, cpuId, opts, C) {
    C = C || context(save);
    opts = opts || {};
    var check = validate(save, deal, C);
    if (!check.ok) return { accept: false, reason: 'illegal', message: LINES.illegal, errors: check.errors };
    var other = deal.teams[0] === cpuId ? deal.teams[1] : deal.teams[0];
    var ev = evaluate(save, deal, cpuId, C);
    var need = threshold(save, cpuId, ev.vout, other === save.userTeamId, C);
    if (ev.delta + noise(save, cpuId) >= need) return { accept: true, reason: 'accept', message: opts.own ? LINES.acceptOwn : opts.revised ? LINES.acceptRevised : LINES.accept, ev: ev };
    if (opts.own) return { accept: false, reason: 'changed', message: LINES.changed, ev: ev };
    var why = rejectReason(save, ev, cpuId, deal);
    return { accept: false, reason: why, message: why === 'value' ? valueLine(save, ev) : LINES[why], ev: ev, gap: need - ev.delta };
  }

  /* --- package search ---------------------------------------------------------------------------------- */

  function sig(teamId, give, get, swaps) {
    var ids = function (l) { return l.map(function (a) { return a.kind + ':' + a.id + (a.protection ? ':' + deps().Prot.presetOf(a.protection) + '-' + deps().Prot.carryOf(a.protection) + (a.protection.n ? '-' + a.protection.n : '') : ''); }).sort().join(','); };
    return teamId + '|' + ids(give) + '|' + ids(get) + (swaps && swaps.length ? '|' + swaps.map(function (x) { return x.favored + '>' + x.subject; }).sort().join(',') : '');
  }
  // swaps: [{ from, to, favored, subject }] (the right goes from -> to)
  function makeDeal(a, b, fromA, fromB, swaps) {
    var mk = function (x, from, to) { var o = { kind: x.kind, id: x.id, from: from, to: to }; if (x.protection) o.protection = x.protection; return o; };
    var d = { teams: [a, b], assets: fromA.map(function (x) { return mk(x, a, b); })
      .concat(fromB.map(function (x) { return mk(x, b, a); })) };
    if (swaps && swaps.length) d.swaps = swaps.map(function (x) { return { from: x.from, to: x.to, favored: x.favored, subject: x.subject }; });
    return d;
  }
  function combos(n, k) {
    var out = [];
    (function rec(start, acc) {
      if (acc.length) out.push(acc.slice());
      if (acc.length === k) return;
      for (var i = start; i < n; i++) { acc.push(i); rec(i + 1, acc); acc.pop(); }
    })(0, []);
    return out;
  }
  function tradableAssets(save, tid, C, excludeIds, opts) {
    opts = opts || {};
    var s = store(save), A = assetsOf(save, tid, C), out = [];
    A.players.forEach(function (x) {
      if (x.issue || excludeIds[x.player.id]) return;
      if (tid === save.userTeamId && s.untouchable.indexOf(x.player.id) !== -1) return;
      out.push({ kind: 'player', id: x.player.id, player: x.player });
    });
    if (!opts.noPicks) A.picks.forEach(function (x) { if (!x.issue && !excludeIds[x.pick.id]) out.push({ kind: 'pick', id: x.pick.id, pick: x.pick }); });
    return out;
  }
  // The cap rule a team's side of a trade breaks, or null. Soft cap: over the cap afterwards, it may
  // take back at most C.match × what it sends (+ a pad); hard cap: no payroll over the cap after a
  // trade unless it went down; no cap or matching off: nothing.
  function capProblem(C, before, after, salaryIn, salaryOut) {
    if (C.capType === 'hard') return after > C.cap && after > before ? 'hard-cap' : null;
    if (C.match == null) return null;
    return after > C.cap && salaryIn > salaryOut * C.match + C.cap * CONFIG.match.padShare ? 'salary-match' : null;
  }
  function matchText(C) {
    var pad = Math.round(C.cap * CONFIG.match.padShare / 1000) * 1000;
    return 'is over the cap after the trade and would take back more than ' + Math.round((C.match || CONFIG.match.pct) * 100) + '% of the salary it sends out (plus $' + Math.round(pad / 1000) + 'K).';
  }
  function salaryFor(save, a, C) { return a.kind === 'player' ? salaryOf(save, a.player || playerById(save, a.id), C.baseYear) : 0; }
  function quickLegal(save, C, seller, buyer, target, pkg, info) {
    // rosters and salary matching from cached sums (Stepien and the rest: in validate)
    var pIn = pkg.filter(function (a) { return a.kind === 'player'; }).length, tIn = target.filter(function (a) { return a.kind === 'player'; }).length;
    var sOut = info.targetSalary, bOut = pkg.reduce(function (s, a) { return s + a.salary; }, 0);
    var sAfter = info.sellerPay - sOut + bOut, bAfter = info.buyerPay - bOut + sOut;
    var sRoster = info.sellerRoster - tIn + pIn, bRoster = info.buyerRoster - pIn + tIn;
    if (sRoster > C.rosterMax && sRoster > info.sellerRoster) return false;
    if (bRoster > C.rosterMax && bRoster > info.buyerRoster) return false;
    var floorS = info.sellerUser ? CONFIG.rosterFloor : CONFIG.cpuRosterFloor, floorB = CONFIG.cpuRosterFloor;
    if (sRoster < Math.min(floorS, info.sellerRoster) || bRoster < Math.min(floorB, info.buyerRoster)) return false;
    if (capProblem(C, info.sellerPay, sAfter, bOut, sOut)) return false;
    if (capProblem(C, info.buyerPay, bAfter, sOut, bOut)) return false;
    return true;
  }

  /**
   * The buyer's best package for `target` (the seller's assets). Every candidate keeps both
   * sides legal; the exact check (validate + evaluate) confirms the best few.
   * opts: { mode: 'finder' (seller = user) | 'offer' (buyer CPU proposes to the user) | 'cpu' (both CPU),
   *         pref, position, allowEmpty, maxSize }
   * -> { pkg: [assets], deal, evBuyer, evSeller } | null
   */
  function searchPackage(save, C, seller, buyer, target, opts) {
    var d = deps(), excl = {};
    target.forEach(function (a) { excl[a.id] = true; });
    var cands = tradableAssets(save, buyer, C, excl);
    var sellerUser = opts.mode !== 'cpu' && seller === save.userTeamId;     // a delegated user team trades like any CPU team
    var bBefore = teamCtx(save, buyer, C, roster(save, buyer)), sBefore = teamCtx(save, seller, C, roster(save, seller));
    // seller's view of each candidate (as if added) and the buyer's cost of giving it
    var sAdd = function (p) { return teamCtx(save, seller, C, roster(save, seller).filter(function (q) { return !target.some(function (t) { return t.id === q.id; }); }).concat([p])); };
    cands.forEach(function (a) {
      a.salary = salaryFor(save, a, C);
      a.vb = assetValue(save, a, bBefore, C).net;
      if (a.kind === 'player' && a.vb > 0) a.vb *= retention(save, a.player, bBefore, C).mult;   // the buyer giving up its own star
      a.vs = a.kind === 'player' ? playerValue(save, a.player, sAdd(a.player), C).net : pickValue(save, a.pick, sBefore, C);
    });
    var bAfterRoster = roster(save, buyer).concat(target.filter(function (t) { return t.kind === 'player'; }).map(function (t) { return playerById(save, t.id); }).filter(Boolean));
    var bWith = teamCtx(save, buyer, C, bAfterRoster);
    var tb = 0, ts = 0, tSal = 0, tStar = null;
    target.forEach(function (a) {
      tb += assetValue(save, a, bWith, C).net;
      var sv = assetValue(save, a, sBefore, C).net, tp = a.kind === 'player' ? playerById(save, a.id) : null;
      var rt = tp && sv > 0 ? retention(save, tp, sBefore, C) : null;
      if (rt && rt.e > 0 && (!tStar || rt.e > tStar.e)) { var tv0 = assetValue(save, a, sBefore, C); tStar = { e: rt.e, value: tv0.net + tv0.cost }; }
      ts += rt ? sv * rt.mult : sv;
      tSal += a.kind === 'player' ? salaryOf(save, playerById(save, a.id), C.baseYear) : 0;
    });
    var info = { sellerPay: d.Contracts.teamPayroll(save, seller, C.baseYear) || 0, buyerPay: d.Contracts.teamPayroll(save, buyer, C.baseYear) || 0,
      sellerRoster: roster(save, seller).length, buyerRoster: roster(save, buyer).length, targetSalary: tSal, sellerUser: sellerUser };
    var thrB = threshold(save, buyer, 0, sellerUser, C), thrS = sellerUser ? 0 : threshold(save, seller, ts, false, C);
    // CPU-to-CPU, for a star: a full seller can send back cheap end-of-bench players so a 2-for-1 or 3-for-1
    // fits its roster (the way real teams make room); never the user's players (mode 'cpu' only)
    var throws = [];
    if (opts.mode === 'cpu' && tStar && tStar.e >= CONFIG.star.consolidate.from) {     // only for a star (other trades unchanged)
      throws = tradableAssets(save, seller, C, excl, { noPicks: true }).filter(function (a) {
        return (sBefore.rank[a.id] == null || sBefore.rank[a.id] >= 10) && salaryFor(save, a, C) <= 0.06 * C.cap;
      }).map(function (a) {
        a.salary = salaryFor(save, a, C);
        a.vs = assetValue(save, a, sBefore, C).net; a.vb = assetValue(save, a, bWith, C).net;
        return a;
      }).sort(function (a, b) { return a.vs - b.vs; }).slice(0, 2);
    }
    // keep the most relevant candidates: positive-sum ones first, plus salary filler
    cands.sort(function (a, b) { return (b.vs - b.vb) - (a.vs - a.vb); });
    var keep = cands.slice(0, 12);
    // salary matching: the players whose pay sits nearest the target's (alone or as a pair), plus the biggest contracts
    var mid = tSal / ((1 + (C.match || CONFIG.match.pct)) / 2);
    cands.filter(function (a) { return a.kind === 'player'; }).sort(function (a, b) { return Math.abs(a.salary - mid) - Math.abs(b.salary - mid); }).slice(0, 3)
      .concat(cands.filter(function (a) { return a.kind === 'player'; }).sort(function (a, b) { return Math.abs(a.salary - mid / 2) - Math.abs(b.salary - mid / 2); }).slice(0, 2))
      .concat(cands.slice().sort(function (a, b) { return b.salary - a.salary; }).slice(0, 2))
      .forEach(function (a) { if (keep.indexOf(a) === -1) keep.push(a); });
    var pref = opts.pref || 'any', uUser = sellerUser ? sBefore : null;
    var list = combos(keep.length, opts.maxSize || 3).map(function (ix) { return ix.map(function (i) { return keep[i]; }); });
    if (opts.allowEmpty) list.push([]);
    var scored = [];
    list.forEach(function (pkg) {
      var tgt = target, inf = info, xb = 0, xs = 0;
      var over = info.sellerRoster - target.filter(function (a) { return a.kind === 'player'; }).length + pkg.filter(function (a) { return a.kind === 'player'; }).length - C.rosterMax;
      if (over > 0 && throws.length >= over && over > Math.max(0, info.sellerRoster - C.rosterMax)) {
        var add = throws.slice(0, over);
        tgt = target.concat(add.map(function (a) { return { kind: a.kind, id: a.id }; }));
        inf = Object.assign({}, info, { targetSalary: info.targetSalary + add.reduce(function (s, a) { return s + a.salary; }, 0) });
        xb = add.reduce(function (s, a) { return s + a.vb; }, 0); xs = add.reduce(function (s, a) { return s + a.vs; }, 0);
      }
      if (!quickLegal(save, C, seller, buyer, tgt, pkg, inf)) return;
      if (!prefOk(save, pkg, pref, opts.position, C, sellerUser ? seller : null, info)) return;
      var dB = tb + xb - pkg.reduce(function (s, a) { return s + a.vb; }, 0);
      var dS = pkg.reduce(function (s, a) { return s + a.vs; }, 0) - ts - xs;
      if (tStar) dS -= consolidation(pkg.map(function (a) { return a.vs; }), tStar.e, tStar.value);
      var needB = thrB + CONFIG.cpuMargin[1] * Math.max(0, pkg.reduce(function (s, a) { return s + a.vb; }, 0));
      if (dB < needB - 0.002) return;
      var score;
      // finder: deals both sides can live with; the CPU doesn't throw in sweeteners it doesn't need to
      if (opts.mode === 'finder') { if (dS < -Math.max(0.02, 0.6 * Math.abs(ts))) return; score = Math.min(dS, dB - needB) + 0.25 * dS + prefBonus(save, pkg, pref, C, info); }
      else if (opts.mode === 'offer') { if (dS < -0.1 * Math.abs(ts) - 0.005) return; score = dB + prefBonus(save, pkg, pref, C, info) * 0.5; }
      else { if (dS < thrS) return; score = Math.min(dB - needB, dS - thrS); }
      scored.push({ pkg: pkg, tgt: tgt, score: score });
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    for (var i = 0; i < Math.min(6, scored.length); i++) {
      var pkg = scored[i].pkg;
      var deal = makeDeal(seller, buyer, scored[i].tgt, pkg);
      var v = validate(save, deal, C);
      if (!v.ok) continue;
      var eb = evaluate(save, deal, buyer, C);
      if (eb.delta + noise(save, buyer) < threshold(save, buyer, eb.vout, sellerUser, C)) continue;   // the same answer decide() gives today
      var es = evaluate(save, deal, seller, C);
      if (opts.mode === 'cpu' && es.delta + noise(save, seller) < threshold(save, seller, es.vout, false, C)) continue;
      return { pkg: pkg, deal: deal, evBuyer: eb, evSeller: es, check: v, throwIns: scored[i].tgt.slice(target.length) };
    }
    return null;
  }
  function youngPlayer(a) { return a.kind === 'player' && a.player && a.player.age <= 24; }
  function prefOk(save, pkg, pref, position, C, userId, info) {
    var hasPlayer = pkg.some(function (a) { return a.kind === 'player'; }), hasPick = pkg.some(function (a) { return a.kind === 'pick'; });
    switch (pref) {
      case 'players': return hasPlayer;
      case 'picks': return hasPick;
      case 'young': return pkg.some(youngPlayer);
      case 'win-now': {
        if (!userId) return hasPlayer;
        var eighth = roster(save, userId).map(function (p) { return p.overall; }).sort(function (a, b) { return b - a; })[7] || 0;
        return pkg.some(function (a) { return a.kind === 'player' && a.player.overall >= eighth; });
      }
      case 'salary': return pkg.reduce(function (s, a) { return s + a.salary; }, 0) < info.targetSalary;
      case 'position': return !position || pkg.some(function (a) { return a.kind === 'player' && a.player.position === position; });
      default: return true;
    }
  }
  function prefBonus(save, pkg, pref, C, info) {
    switch (pref) {
      case 'picks': return pkg.filter(function (a) { return a.kind === 'pick'; }).reduce(function (s, a) { return s + a.vs * 0.5; }, 0);
      case 'young': return pkg.filter(youngPlayer).reduce(function (s, a) { return s + Math.max(0, (a.player.potential || 0) - a.player.overall) * 0.002; }, 0);
      case 'win-now': return pkg.filter(function (a) { return a.kind === 'player'; }).reduce(function (s, a) { return s + tv(a.player.overall) * 0.3; }, 0);
      case 'salary': return 3 * (info.targetSalary - pkg.reduce(function (s, a) { return s + a.salary; }, 0)) / C.cap;
      default: return 0;
    }
  }

  /* --- explanations (facts only) -------------------------------------------------------------------- */

  function money(v) { var m = Math.abs(v) / 1e6; return (v < 0 ? '−' : '') + '$' + (m >= 10 ? m.toFixed(1) : m.toFixed(2)).replace(/\.?0+$/, '') + 'M'; }
  function receives(deal, tid) { return deal.assets.filter(function (a) { return a.to === tid; }); }
  function sends(deal, tid) { return deal.assets.filter(function (a) { return a.from === tid; }); }
  function why(save, deal, tid, C, check) {
    var lines = [], got = receives(deal, tid), sent = sends(deal, tid), x = C.lg.byId[tid] || { dir: 'middle' };
    var list = rosterAfter(save, tid, deal.assets), tp = teamCtx(save, tid, C, list), before = teamCtx(save, tid, C, roster(save, tid));
    var players = got.filter(function (a) { return a.kind === 'player'; }).map(function (a) { return playerById(save, a.id); }).filter(Boolean).sort(function (a, b) { return b.overall - a.overall; });
    var young = players.filter(function (p) { return p.age <= 24; });
    var gotPicks = got.filter(function (a) { return a.kind === 'pick'; }).map(function (a) { return pickById(save, a.id); }).filter(Boolean);
    var user = tid === save.userTeamId;
    if (players.length) {
      var p = players[0], r = tp.rank[p.id];
      var role = r < 5 ? 'starter-level ' : r < 8 ? 'rotation ' : '';
      if (!user && x.dir === 'contending' && r < 8) lines.push('Contending: adds ' + name(p) + ' as an immediate ' + role + (POS_WORD[p.position] || 'player') + '.');
      else if (!user && x.dir === 'rebuilding' && young.length) lines.push('Rebuilding: adds young talent (' + name(young[0]) + ', ' + young[0].age + ').');
      else lines.push((user ? 'You add ' : 'Adds ') + name(p) + ' (' + p.position + ', ' + p.overall + ' OVR, age ' + p.age + ')' + (role ? ', a ' + role.trim() + ' player' : '') + '.');
      if (before.needs.indexOf(p.position) !== -1) lines.push('Fills a need at ' + p.position + '.');
    }
    if (gotPicks.length) lines.push((user ? 'You add ' : 'Adds ') + (gotPicks.length === 1 ? 'a ' + gotPicks[0].year + ' ' + roundWord(gotPicks[0].round) + ' pick' : gotPicks.length + ' draft picks') + '.');
    var s = check && check.teams[tid];
    if (s) {
      var diff = s.salaryOut - s.salaryIn;
      if (diff > C.cap * 0.01) lines.push((user ? 'Saves you ' : 'Saves ') + money(diff) + ' in salary ' + (C.offseason ? 'next season' : 'this season') + '.');
      else if (-diff > C.cap * 0.01) lines.push('Adds ' + money(-diff) + ' to ' + (user ? 'your ' : '') + 'payroll.');
      if (s.payrollBefore > s.tax && s.payrollAfter <= s.tax) lines.push('Gets ' + (user ? 'you ' : '') + 'under the luxury tax.');
      if (s.payrollBefore <= s.tax && s.payrollAfter > s.tax) lines.push('Moves ' + (user ? 'you ' : '') + 'over the luxury tax.');
    }
    if (!user && !lines.length && sent.length) lines.push('Moves on from ' + sent.map(function (a) { return assetName(save, a, tid); }).join(' and ') + '.');
    return lines.slice(0, 3);
  }

  /* --- Trade Finder --------------------------------------------------------------------------------- */

  /**
   * Offers for the user's assets. opts: { assets: [{ kind, id }], pref, position, teamId }
   * -> { offers: [{ teamId, gm, give, get, deal, check, why: { them, you } }], reason? }
   */
  function find(save, opts) {
    var C = context(save), user = save.userTeamId, W = tradeWindow(save);
    if (!W.open) return { offers: [], reason: W.detail };
    var target = (opts.assets || []).map(function (a) { return { kind: a.kind, id: a.id }; });
    if (!target.length) return { offers: [], reason: 'Select at least one player or pick to offer.' };
    var bad = target.filter(function (a) { return assetIssue(save, a, user, C) || (a.kind === 'player' && store(save).untouchable.indexOf(a.id) !== -1); });
    if (bad.length) return { offers: [], reason: assetName(save, bad[0], user) + ' can’t be offered right now.' };
    var teams = (save.teams || []).filter(function (t) { return t.id !== user && !Ctl().frozen(save, t.id) && (!opts.teamId || t.id === opts.teamId); });
    var offers = [];
    teams.forEach(function (t) {
      var res = searchPackage(save, C, user, t.id, target, { mode: 'finder', pref: opts.pref || 'any', position: opts.position, allowEmpty: opts.pref === 'salary' });
      if (!res) return;
      offers.push({ teamId: t.id, gm: gmOf(save, t.id).name, give: target, get: res.pkg.map(function (a) { return { kind: a.kind, id: a.id }; }),
        deal: res.deal, check: res.check, score: res.evSeller.delta, why: { them: why(save, res.deal, t.id, C, res.check), you: why(save, res.deal, user, C, res.check) } });
    });
    offers.sort(function (a, b) { return b.score - a.score; });
    offers.forEach(function (o) { delete o.score; });
    return { offers: offers.slice(0, 10) };
  }

  /* --- user negotiation ----------------------------------------------------------------------------- */

  function talkKey(teamId, date) { return teamId + '|' + date; }
  function talksLeft(save, teamId) { var s = store(save); return CONFIG.talksPerDay - (s.talks[talkKey(teamId, today(save))] || 0); }
  function countTalk(save, teamId) {
    var s = store(save), k = talkKey(teamId, today(save));
    Object.keys(s.talks).forEach(function (x) { if (x.split('|')[1] !== today(save)) delete s.talks[x]; });
    s.talks[k] = (s.talks[k] || 0) + 1;
  }

  // What the CPU would need added (or kept) to say yes
  function counterFor(save, deal, cpuId, res, C) {
    var user = save.userTeamId, s = store(save), inDeal = {};
    deal.assets.forEach(function (a) { inDeal[a.id] = true; });
    var options = [];
    var mine = tradableAssets(save, user, C, inDeal).filter(function (a) { return a.kind === 'pick' || s.untouchable.indexOf(a.id) === -1; });
    var uCtx = teamCtx(save, user, C, roster(save, user));
    mine.forEach(function (a) {
      var nd = { teams: deal.teams, assets: deal.assets.concat([{ kind: a.kind, id: a.id, from: user, to: cpuId }]), swaps: deal.swaps };
      options.push({ deal: nd, add: a, cost: assetValue(save, a, uCtx, C).net });
    });
    var theirs = sends(deal, cpuId);
    if (theirs.length > 1 || (theirs.length && sends(deal, user).length)) theirs.forEach(function (a) {
      var nd = { teams: deal.teams, assets: deal.assets.filter(function (x) { return !(x.id === a.id && x.from === cpuId); }), swaps: deal.swaps };
      if (nd.assets.length) options.push({ deal: nd, remove: a, cost: assetValue(save, a, uCtx, C).net });
    });
    // cheapest for the user first; the CPU's direction decides ties toward picks or players
    var dir = direction(save, cpuId, C);
    options.sort(function (a, b) {
      var tilt = function (o) { return o.add ? (dir === 'rebuilding' ? (o.add.kind === 'pick' ? -0.005 : 0) : dir === 'contending' ? (o.add.kind === 'player' ? -0.005 : 0) : 0) : 0; };
      return (a.cost + tilt(a)) - (b.cost + tilt(b));
    });
    for (var i = 0; i < options.length && i < 24; i++) {
      var o = options[i];
      if (!validate(save, o.deal, C).ok) continue;
      var dd = decide(save, o.deal, cpuId, { revised: true }, C);
      if (!dd.accept) continue;
      var text = o.add ? 'We would consider moving forward if you included ' + (o.add.kind === 'pick' ? 'your ' + pickById(save, o.add.id).year + ' ' + roundWord(pickById(save, o.add.id).round) + ' pick' : name(playerById(save, o.add.id))) + '.'
        : 'We could do it if ' + assetName(save, o.remove, cpuId) + ' stayed with us.';
      return { deal: o.deal, message: text };
    }
    return null;
  }

  function addProposal(save, teamId, give, get, kind, message, days, swaps) {
    var s = store(save), Sn = deps().Season;
    var p = { id: nextId(save, 'tp'), teamId: teamId, gm: gmOf(save, teamId).name, date: today(save), expires: Sn.addDays(today(save), days || CONFIG.proposalDays),
      kind: kind, status: 'pending', give: give, get: get, message: message };
    if (swaps && swaps.length) p.swaps = swaps.map(function (x) { return { from: x.from, to: x.to, favored: x.favored, subject: x.subject }; });
    s.proposals.push(p);
    return p;
  }
  function toAssets(list) { return list.map(function (a) { var x = { kind: a.kind, id: a.id }; if (a.protection) x.protection = deps().Prot.normalize(a.protection); return x; }); }

  /**
   * The user proposes a deal (Trade Finder, manual construction or a counteroffer).
   * -> { ok, accepted, message, errors?, counter?: Proposal, deal }
   * Nothing is executed: an accepted deal is completed with execute() after the user confirms.
   */
  function submit(save, deal, opts) {
    opts = opts || {};
    var C = context(save), user = save.userTeamId, cpuId = deal.teams[0] === user ? deal.teams[1] : deal.teams[0];
    if (deal.teams.indexOf(user) === -1 || !teamById(save, cpuId)) return { ok: false, accepted: false, message: ISSUES.teams, errors: [{ code: 'teams', text: ISSUES.teams }] };
    if (Ctl().frozen(save, cpuId)) return { ok: false, accepted: false, message: ISSUES.frozen, errors: [{ code: 'frozen', text: ISSUES.frozen }] };
    var s = store(save);
    var prot = deal.assets.filter(function (a) { return a.kind === 'player' && a.from === user && s.untouchable.indexOf(a.id) !== -1; });
    if (prot.length) return { ok: false, accepted: false, message: name(playerById(save, prot[0].id)) + ' is untouchable. Remove the protection first.', errors: [{ code: 'untouchable', text: 'Remove untouchable status first.' }] };
    var v = validate(save, deal, C);
    if (!v.ok) return { ok: false, accepted: false, message: LINES.illegal, errors: v.errors, check: v };
    if (talksLeft(save, cpuId) <= 0) return { ok: true, accepted: false, message: LINES.talks, reason: 'talks', check: v };
    countTalk(save, cpuId);
    var res = decide(save, deal, cpuId, { revised: !!opts.revised }, C);
    if (Rep()) Rep().onProposal(save, cpuId, res.accept, res.gap);
    if (res.accept) return { ok: true, accepted: true, message: res.message, deal: deal, check: v };
    var counter = counterFor(save, deal, cpuId, res, C);
    var out = { ok: true, accepted: false, message: res.message, reason: res.reason, check: v };
    if (counter) {
      var give = toAssets(sends(counter.deal, user)), get = toAssets(receives(counter.deal, user));
      // one standing counteroffer per team
      s.proposals.forEach(function (p) { if (p.teamId === cpuId && p.kind === 'counter' && p.status === 'pending') { p.status = 'countered'; p.resolved = today(save); } });
      out.counter = addProposal(save, cpuId, give, get, 'counter', res.message + ' ' + counter.message, CONFIG.counterDays, counter.deal.swaps);
    }
    if (opts.fromProposalId) {
      var src = s.proposals.filter(function (p) { return p.id === opts.fromProposalId; })[0];
      if (src && src.status === 'pending' && src.kind === 'offer') { src.status = 'countered'; src.resolved = today(save); }
    }
    return out;
  }

  function proposalDeal(save, p) { return makeDeal(save.userTeamId, p.teamId, p.give, p.get, p.swaps); }
  /** -> { actionable, reason } (expired, already answered, or no longer valid) */
  function proposalState(save, p, C) {
    if (p.status !== 'pending') return { actionable: false, reason: p.status };
    if (cmp(today(save), p.expires) > 0) return { actionable: false, reason: 'expired' };
    var v = validate(save, proposalDeal(save, p), C);
    if (!v.ok) return { actionable: false, reason: 'invalid', errors: v.errors, check: v };
    return { actionable: true, check: v };
  }
  function proposals(save, opts) {
    var s = store(save), C = context(save);
    return s.proposals.slice().sort(function (a, b) { return cmp(b.date, a.date) || (b.id > a.id ? 1 : -1); }).map(function (p) {
      return { proposal: p, state: proposalState(save, p, C), deal: proposalDeal(save, p) };
    }).filter(function (x) { return !opts || !opts.pending || x.state.actionable; });
  }

  /**
   * Answer a stored proposal. action: 'accept' | 'decline'
   * -> { ok, completed?, message, transaction?, errors? }
   */
  function respond(save, proposalId, action) {
    var s = store(save), p = s.proposals.filter(function (x) { return x.id === proposalId; })[0];
    if (!p) return { ok: false, message: 'That proposal no longer exists.' };
    var C = context(save), st = proposalState(save, p, C);
    if (!st.actionable) {
      if (p.status === 'pending') { p.status = st.reason === 'expired' ? 'expired' : 'invalid'; p.resolved = today(save); }
      return { ok: false, message: st.reason === 'expired' ? 'This proposal has expired.' : 'This proposal is no longer valid.', errors: st.errors };
    }
    if (action === 'decline') {
      p.status = 'declined'; p.resolved = today(save);
      s.declined.push({ sig: sig(p.teamId, p.give, p.get, p.swaps), date: today(save) });
      s.declined = s.declined.slice(-80);
      return { ok: true, message: 'You declined the offer from the ' + cityOf(teamById(save, p.teamId)) + '.' };
    }
    var deal = proposalDeal(save, p);
    var dd = decide(save, deal, p.teamId, { own: true }, C);
    if (!dd.accept) { p.status = 'invalid'; p.resolved = today(save); return { ok: false, message: dd.message, errors: dd.errors }; }
    var r = execute(save, deal, { source: p.kind === 'counter' ? 'counter' : 'proposal' });
    if (!r.completed) return { ok: false, message: r.message || 'The trade couldn’t be completed.', errors: r.errors };
    p.status = 'accepted'; p.resolved = today(save); p.txId = r.transaction && r.transaction.id;
    return { ok: true, completed: true, message: 'Trade completed with the ' + cityOf(teamById(save, p.teamId)) + '.', transaction: r.transaction, rotationsReset: r.rotationsReset };
  }

  /* --- execution ----------------------------------------------------------------------------------- */

  /**
   * Completes a validated two-team trade atomically (everything is checked before anything moves).
   * -> { completed, transaction?, reason?, message?, errors?, rotationsReset: [teamId] }
   */
  function execute(save, deal, opts) {
    opts = opts || {};
    var d = deps(), C = context(save);
    var v = validate(save, deal, C, opts.override ? { override: opts.override } : null);
    if (!v.ok) return { completed: false, reason: 'invalid', message: v.errors[0].text, errors: v.errors };
    var id = opts.id || nextId(save, 'tr');
    // headline player first (news and the transaction text lead with him)
    var assets = deal.assets.slice().sort(function (a, b) {
      if (a.kind !== b.kind) return a.kind === 'player' ? -1 : 1;
      if (a.kind === 'player') return playerById(save, b.id).overall - playerById(save, a.id).overall;
      var pa = pickById(save, a.id), pb = pickById(save, b.id); return pa.year - pb.year || pa.round - pb.round;
    }).map(function (a) {
      if (a.kind === 'player') return { kind: 'player', playerId: a.id, from: a.from, to: a.to };
      var k = pickById(save, a.id);
      var terms = deps().Prot.normalize(a.protection || k.protection);
      return { kind: 'pick', id: k.id, year: k.year, round: k.round, originalTeamId: k.originalTeamId, from: a.from, to: a.to,
        protection: terms && a.to !== k.originalTeamId ? deps().Prot.short(terms) : null, terms: a.protection ? deps().Prot.normalize(a.protection) : null };
    });
    (deal.swaps || []).forEach(function (sw) {
      var f = pickById(save, sw.favored);
      assets.push({ kind: 'pick', swap: true, year: f.year, round: f.round, originalTeamId: sw.from, from: sw.from, to: sw.to });
    });
    var traded = assets.filter(function (a) { return a.kind === 'player'; }).map(function (a) { return { p: playerById(save, a.playerId), to: a.to, from: a.from, c: d.Contracts.activeContract(save, a.playerId) }; });
    var r = d.Dynasty.completeTrade(save, { id: id, assets: assets, date: today(save), source: opts.source || null });
    if (!r.completed) return { completed: false, reason: r.reason, message: 'The trade couldn’t be completed (' + r.reason + ').' };
    // newly agreed protection terms go on the picks (they travel with them from now on)
    assets.forEach(function (a) {
      var k = a.kind === 'pick' && a.terms && pickById(save, a.id);
      if (k && k.ownerId !== k.originalTeamId) k.protection = Object.assign({}, a.terms, { agreed: today(save), tradeId: id });
    });
    (deal.swaps || []).forEach(function (sw, i) {
      var f = pickById(save, sw.favored), sid = 'swap-' + id + '-' + (i + 1);
      swapBook(save)[sid] = { id: sid, year: f.year, round: f.round, favored: sw.favored, subject: sw.subject, created: today(save), tradeId: id, status: 'active',
        holder0: sw.to, grantor0: sw.from };
    });
    if (Jy()) traded.forEach(function (x) { Jy().protect(save, x.to, x.p); });   // never a number the new franchise retired (scripts/jerseys.js)
    if (Rep()) { Rep().onTrade(save, deal.teams[0], deal.teams[1]); traded.forEach(function (x) { Rep().onTraded(save, x.from, x.p, x.c); }); }   // relations and agent trust
    // the user's designations follow his roster
    var s = store(save), user = save.userTeamId;
    s.block.players = s.block.players.filter(function (pid) { var p = playerById(save, pid); return p && p.teamId === user; });
    s.untouchable = s.untouchable.filter(function (pid) { var p = playerById(save, pid); return p && p.teamId === user; });
    s.block.picks = s.block.picks.filter(function (kid) { var k = pickById(save, kid); return k && k.ownerId === user; });
    // rotations that no longer add up go back to the coach's default
    var reset = [];
    deal.teams.forEach(function (tid) {
      if (save.rotations && save.rotations[tid] && d.Rotations) {
        var rot = d.Rotations.get(save, tid);
        if (!d.Rotations.validate(save, tid, rot).valid) { d.Rotations.reset(save, tid); reset.push(tid); }
      }
    });
    // morale: the traded players react (a requested trade is welcome)
    if (d.Morale && d.Morale.recordEvent) traded.forEach(function (x) {
      var p = x.p, c = p.condition || {}, requested = !!(c.tradeRequestAt && cmp(c.tradeRequestAt, d.Season.windowStart(save.calendar.seasonYear)) >= 0);
      var calm = ['leader', 'professional', 'easygoing'].indexOf(p.personality) !== -1;
      var contender = direction(save, x.to, C) === 'contending';
      var delta = requested ? 6 : (calm ? -2 : -4) + (contender && p.personality === 'competitor' ? 3 : 0);
      d.Morale.recordEvent(save, { id: 'trade:' + id + ':' + p.id, playerId: p.id, teamId: x.to, kind: 'roster', delta: delta,
        reason: requested ? Pers().fill('Got the trade {he} asked for.', p) : 'Adjusting after being traded.', date: today(save), expires: d.Season.addDays(today(save), 30) });
    });
    if (d.Morale && d.Morale.ensureState) d.Morale.ensureState(save);
    // proposals that used these assets can't go ahead any more
    s.proposals.forEach(function (p) {
      if (p.status !== 'pending') return;
      if (!validate(save, proposalDeal(save, p), C).ok) { p.status = 'invalid'; p.resolved = today(save); }
    });
    deal.teams.forEach(function (tid) { if (tid !== user) { var t = s.teams[tid] || (s.teams[tid] = {}); t.cpuTrade = today(save); } });
    trim(save);
    return { completed: true, transaction: r.transaction, rotationsReset: reset, id: id };
  }
  function trim(save) {
    var s = store(save), done = s.proposals.filter(function (p) { return p.status !== 'pending'; });
    if (done.length > CONFIG.keepResolved) {
      var drop = done.slice(0, done.length - CONFIG.keepResolved).map(function (p) { return p.id; });
      s.proposals = s.proposals.filter(function (p) { return drop.indexOf(p.id) === -1; });
    }
  }

  /* --- the user's designations ------------------------------------------------------------------------ */

  /**
   * status: 'block' | 'untouchable' | null. A player can't be both: setting one clears the other.
   * Protecting a player withdraws pending offers that ask for him. Picks can only go on the block. -> { ok, status, cleared? }
   */
  function setStatus(save, asset, status) {
    var s = store(save), user = save.userTeamId;
    if (asset.kind === 'player') {
      var p = playerById(save, asset.id);
      if (!p || p.teamId !== user) return { ok: false };
      var wasU = s.untouchable.indexOf(p.id) !== -1, wasB = s.block.players.indexOf(p.id) !== -1;
      s.untouchable = s.untouchable.filter(function (x) { return x !== p.id; });
      s.block.players = s.block.players.filter(function (x) { return x !== p.id; });
      if (status === 'block') s.block.players.push(p.id);
      if (status === 'untouchable') {
        s.untouchable.push(p.id);
        // offers asking for him are withdrawn: he's no longer available
        s.proposals.forEach(function (q) {
          if (q.status === 'pending' && q.give.some(function (a) { return a.kind === 'player' && a.id === p.id; })) { q.status = 'invalid'; q.resolved = today(save); q.note = 'untouchable'; }
        });
      }
      return { ok: true, status: status || null, cleared: status === 'block' && wasU ? 'untouchable' : status === 'untouchable' && wasB ? 'block' : null };
    }
    var k = pickById(save, asset.id);
    if (!k || k.ownerId !== user || status === 'untouchable') return { ok: false };
    s.block.picks = s.block.picks.filter(function (x) { return x !== k.id; });
    if (status === 'block') s.block.picks.push(k.id);
    return { ok: true, status: status || null };
  }
  function statusOf(save, asset) {
    var s = store(save);
    if (asset.kind === 'player') return s.untouchable.indexOf(asset.id) !== -1 ? 'untouchable' : s.block.players.indexOf(asset.id) !== -1 ? 'block' : null;
    return s.block.picks.indexOf(asset.id) !== -1 ? 'block' : null;
  }
  function setPreference(save, pref, position) {
    var s = store(save);
    if (!PREFERENCES.some(function (p) { return p.id === pref; })) return false;
    s.block.preference = pref;
    s.block.position = pref === 'position' && POSITIONS.indexOf(position) !== -1 ? position : null;
    return true;
  }

  /* --- daily processing: CPU offers and CPU-to-CPU trades -------------------------------------------- */

  function weightedPick(r, list, w) {
    var total = list.reduce(function (s, x) { return s + w(x); }, 0);
    if (total <= 0) return null;
    var x = r.next() * total;
    for (var i = 0; i < list.length; i++) { x -= w(list[i]); if (x <= 0) return list[i]; }
    return list[list.length - 1];
  }
  function recentlyChanged(save, tid, date) { var t = store(save).teams[tid]; return !!(t && t.since && deps().Season.daysBetween(t.since, date) <= 30); }
  /** AI-to-AI Trade Frequency (league rule, Settings › League Events): 0–5, default 1. */
  function tradeFrequency(save) {
    var v = save.league && save.league.rules ? save.league.rules.aiTradeFrequency : undefined;
    v = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : 1;
    return isFinite(v) ? Math.max(0, Math.min(5, v)) : 1;
  }
  function activity(save, date) {
    var d = deps(), ph = save.calendar.phase, dl = deadlineOf(save), m = 1;
    if (ph === 'offseason' || ph === 'preseason') m *= 1.6;
    if (ph === 'regular-season' && dl) { var left = d.Season.daysBetween(date, dl); if (left >= 0 && left <= 14) m *= 2.2; }
    return m;
  }
  function updateDirections(save, date, C) {
    var s = store(save), Sn = deps().Season;
    (save.teams || []).forEach(function (t) {
      var x = s.teams[t.id] || (s.teams[t.id] = {});
      if (x.checked && Sn.daysBetween(x.checked, date) < CONFIG.directionDays) return;
      var dir = C.lg.byId[t.id] ? C.lg.byId[t.id].dir : 'middle';
      if (x.dir && x.dir !== dir) x.since = date;
      x.dir = dir; x.checked = date;
    });
  }
  function openingLine(save, cpuId, target, fromBlock) {
    var a = target[0];
    if (a.kind === 'player') {
      var p = playerById(save, a.id);
      if (fromBlock) return 'We noticed ' + name(p) + ' is available. Would you consider this package?';
      return 'We’re interested in adding ' + positionPhrase(p) + ' to our rotation. Would you consider this package?';
    }
    return fromBlock ? 'We noticed that pick is available. Would you consider this package?' : 'We’d like to add some draft capital. Would you consider this package?';
  }

  function userOffer(save, date, C, r) {
    var s = store(save), user = save.userTeamId, Sn = deps().Season;
    var pending = s.proposals.filter(function (p) { return p.status === 'pending' && p.kind === 'offer'; }).length;
    if (pending >= CONFIG.maxPending) return null;
    var teams = (save.teams || []).filter(function (t) {
      if (!Ctl().ai(save, t.id)) return false;
      var x = s.teams[t.id];
      return !(x && x.userOffer && Sn.daysBetween(x.userOffer, date) < CONFIG.teamCooldownDays);
    });
    var cpu = weightedPick(r, teams, function (t) { var g = gmOf(save, t.id); return g.aggression * (recentlyChanged(save, t.id, date) ? 2 : 1) * (Rep() && save.reputation ? Rep().callWeight(save, t.id) : 1); });
    if (!cpu) return null;
    var mine = tradableAssets(save, user, C, {});
    if (!mine.length) return null;
    var cCtx = teamCtx(save, cpu.id, C, roster(save, cpu.id)), uCtx = teamCtx(save, user, C, roster(save, user));
    var scored = mine.map(function (a) {
      var vIn = a.kind === 'player' ? playerValue(save, a.player, teamCtx(save, cpu.id, C, roster(save, cpu.id).concat([a.player])), C).net : pickValue(save, a.pick, cCtx, C);
      var vOut = assetValue(save, a, uCtx, C).net;
      var onBlock = statusOf(save, a) === 'block';
      return { a: a, gain: vIn - vOut + (onBlock ? 0.02 : 0), vIn: vIn, block: onBlock };
    }).filter(function (x) { return x.vIn > 0.01; }).sort(function (a, b) { return b.gain - a.gain; }).slice(0, 4);
    // try a few of his targets (the block and the best fits first) before giving up for the day
    var order = [], pool = scored.slice();
    while (pool.length && order.length < 3) {
      var x = weightedPick(r, pool, function (y) { return (y.block ? 4 : 1) * Math.max(0.001, y.gain + 0.03); });
      order.push(x); pool.splice(pool.indexOf(x), 1);
    }
    order.sort(function (a, b) { return (b.gain > 0) - (a.gain > 0); });
    var pref = s.block.preference || 'best', res = null, pickT = null, target = null;
    var map = { 'best': 'any', 'win-now': 'win-now', 'young': 'young', 'picks': 'picks', 'salary': 'salary', 'position': 'position' };
    for (var i = 0; i < order.length && !res; i++) {
      pickT = order[i]; target = [{ kind: pickT.a.kind, id: pickT.a.id }];
      res = searchPackage(save, C, user, cpu.id, target, { mode: 'offer', pref: pickT.block ? map[pref] : 'any', position: s.block.position });
    }
    if (!res) return null;
    var get = toAssets(res.pkg), signature = sig(cpu.id, target, get);
    if (s.declined.some(function (x) { return x.sig === signature && Sn.daysBetween(x.date, date) < CONFIG.repeatDays; })) return null;
    if (s.proposals.some(function (p) { return p.status === 'pending' && sig(p.teamId, p.give, p.get, p.swaps) === signature; })) return null;
    var t = s.teams[cpu.id] || (s.teams[cpu.id] = {});
    t.userOffer = date;
    return addProposal(save, cpu.id, target, get, 'offer', openingLine(save, cpu.id, target, pickT.block));
  }

  function cpuTrade(save, date, C, r) {
    var s = store(save), user = save.userTeamId, Sn = deps().Season;
    var teams = (save.teams || []).filter(function (t) {
      if (!Ctl().ai(save, t.id)) return false;                 // a delegated user team trades; a frozen one doesn't
      var x = s.teams[t.id];
      return !(x && x.cpuTrade && Sn.daysBetween(x.cpuTrade, date) < CONFIG.cpuCooldownDays);
    });
    var buyer = weightedPick(r, teams, function (t) { var g = gmOf(save, t.id); return g.aggression * (recentlyChanged(save, t.id, date) ? 2 : 1) * (needsOf(roster(save, t.id)).length ? 1.3 : 1); });
    if (!buyer) return null;
    var sellers = r.shuffle(teams.filter(function (t) { return t.id !== buyer.id; })).slice(0, 6);
    var bCtx = teamCtx(save, buyer.id, C, roster(save, buyer.id));
    for (var i = 0; i < sellers.length; i++) {
      var seller = sellers[i], sCtx = teamCtx(save, seller.id, C, roster(save, seller.id));
      var cands = tradableAssets(save, seller.id, C, {}).map(function (a) {
        var vIn = a.kind === 'player' ? playerValue(save, a.player, teamCtx(save, buyer.id, C, roster(save, buyer.id).concat([a.player])), C).net : pickValue(save, a.pick, bCtx, C);
        return { a: a, gain: vIn - assetValue(save, a, sCtx, C).net, vIn: vIn };
      }).filter(function (x) { return x.vIn > 0.015 && x.gain > 0.01; }).sort(function (a, b) { return b.gain - a.gain; }).slice(0, 2);
      for (var j = 0; j < cands.length; j++) {
        var target = [{ kind: cands[j].a.kind, id: cands[j].a.id }];
        var res = searchPackage(save, C, seller.id, buyer.id, target, { mode: 'cpu', maxSize: 3 });
        if (!res) continue;
        if (reviewOn(save)) return queueForReview(save, res.deal, date);
        var done = execute(save, res.deal, { source: 'cpu' });
        if (done.completed) return done;
      }
    }
    return null;
  }

  /* --- Commissioner Mode: AI-to-AI trades held for approval ---------------------------------------- */
  // Require Commissioner Trade Approval (save.commissioner.tradeApproval, only while the mode is on):
  // a CPU-to-CPU deal the two GMs agreed goes into save.commissioner.trades instead of executing.
  // Both teams start their usual cooldown, so the queue doesn't fill with the same pair.
  function reviewOn(save) { var c = save.commissioner; return !!(c && c.enabled && c.tradeApproval); }
  function queueForReview(save, deal, date) {
    var c = save.commissioner, q = c.trades = Array.isArray(c.trades) ? c.trades : [], s = store(save);
    var item = { id: nextId(save, 'rv'), date: date, teams: deal.teams.slice(), assets: deal.assets.map(function (a) { var o = { kind: a.kind, id: a.id, from: a.from, to: a.to }; if (a.protection) o.protection = a.protection; return o; }),
      swaps: (deal.swaps || []).map(function (x) { return Object.assign({}, x); }), status: 'pending' };
    q.push(item);
    deal.teams.forEach(function (tid) { var t = s.teams[tid] || (s.teams[tid] = {}); t.cpuTrade = date; });
    return { completed: false, queued: true, item: item };
  }
  function reviewDeal(item) { return { teams: item.teams.slice(), assets: item.assets.map(function (a) { return Object.assign({}, a); }), swaps: (item.swaps || []).map(function (x) { return Object.assign({}, x); }) }; }
  // a held deal was legal on the day it was agreed: the trade window doesn't bar approving it later
  function reviewCheck(save, item, C) { return validate(save, reviewDeal(item), C, { override: { window: true } }); }
  function reviewQueue(save) {
    var c = save.commissioner, q = c && Array.isArray(c.trades) ? c.trades : [];
    if (!q.length) return;
    var C = null;
    q.forEach(function (it) {
      if (it.status !== 'pending') return;
      if (!reviewCheck(save, it, C || (C = context(save))).ok) { it.status = 'invalid'; it.resolved = today(save); }
    });
    var done = q.filter(function (it) { return it.status !== 'pending'; });
    if (done.length > CONFIG.keepResolved) { var drop = done.slice(0, done.length - CONFIG.keepResolved); c.trades = q.filter(function (it) { return drop.indexOf(it) === -1; }); }
  }

  /**
   * Daily (HDGameSim.advanceDay, own seeded stream): expire and revalidate proposals, re-read
   * team directions weekly, and maybe a CPU offer to the user and a CPU-to-CPU trade.
   * -> { offer: Proposal | null, trade: result | null, trades?: [result] (extra talks above 1.00) }
   */
  function process(save, date) {
    if (!save.teams || !save.calendar) return { offer: null, trade: null };
    ensure(save);
    date = date || today(save);
    var s = store(save), W = tradeWindow(save), C = null;
    s.proposals.forEach(function (p) {
      if (p.status !== 'pending') return;
      if (cmp(date, p.expires) > 0) { p.status = 'expired'; p.resolved = date; }
    });
    var out = { offer: null, trade: null };
    reviewQueue(save);
    if (!W.open) return out;
    var r = deps().R.rng('trade-day:' + s.seed + ':' + date);
    var m = activity(save, date);
    var blockBoost = s.block.players.length || s.block.picks.length ? 1.5 : 1;
    var wantOffer = r.chance(Math.min(0.6, CONFIG.userOfferRate * m * blockBoost));
    var f = tradeFrequency(save), base = Math.min(0.8, CONFIG.cpuTradeRate * m);
    var wantTrade = r.chance(f <= 1 ? base * f : Math.min(0.95, base * f));
    var extraTalks = 0;                            // only above 1.00, so the standard pace draws exactly as before
    if (f > 1) { var left = base * f - Math.min(0.95, base * f); for (var x = 1; x < CONFIG.maxCpuTalks && left > 0; x++) { if (r.chance(Math.min(0.95, left))) extraTalks++; left -= 0.95; } }
    var weekly = Object.keys(s.teams).length === 0 || (save.teams || []).some(function (t) { var x = s.teams[t.id]; return !x || !x.checked || deps().Season.daysBetween(x.checked, date) >= CONFIG.directionDays; });
    if (weekly || wantOffer || wantTrade) { C = context(save); updateDirections(save, date, C); }
    if (wantOffer && Ctl().human(save, save.userTeamId)) out.offer = userOffer(save, date, C, r);   // no calls while it's delegated
    if (wantTrade) { out.trade = cpuTrade(save, date, C, r); }
    if (extraTalks) { C = context(save); if (!wantTrade && !weekly && !wantOffer) updateDirections(save, date, C); }
    for (var e = 0; e < extraTalks; e++) {
      var more = cpuTrade(save, date, C, r);
      if (more) { (out.trades = out.trades || []).push(more); C = context(save); }
    }
    s.proposals.forEach(function (p) {
      if (p.status === 'pending' && !validate(save, proposalDeal(save, p), C || (C = context(save))).ok) { p.status = 'invalid'; p.resolved = date; }
    });
    trim(save);
    return out;
  }

  /** At the season rollover: lapse the old draft, add the new horizon year, close old proposals. */
  function onNewSeason(save) {
    ensure(save);
    store(save).proposals.forEach(function (p) { if (p.status === 'pending') { p.status = 'expired'; p.resolved = today(save); } });
    return save;
  }

  /* --- read helpers for the UI ---------------------------------------------------------------------- */

  /** -> { pending, block, untouchable, capSpace, payroll, cap, deadline, window } */
  function overview(save) {
    var s = store(save), d = deps(), C = context(save), user = save.userTeamId;
    var pay = d.Contracts.teamPayroll(save, user, C.baseYear);
    return { pending: proposals(save, { pending: true }).length, block: s.block.players.length + s.block.picks.length, untouchable: s.untouchable.length,
      payroll: pay, cap: C.cap, capSpace: pay == null ? null : C.cap - pay, tax: C.tax, baseYear: C.baseYear, deadline: deadlineOf(save), window: tradeWindow(save),
      roster: roster(save, user).length, rosterMax: C.rosterMax };
  }
  /** The user's picks: owned (original and acquired) and outgoing obligations. */
  function pickBook(save) {
    var C = context(save), user = save.userTeamId, all = Object.keys(picks(save)).map(function (id) { return picks(save)[id]; });
    var row = function (k) { return { pick: k, issue: pickIssue(save, k, k.ownerId, C), projection: projection(save, k, C) }; };
    var sortBy = function (a, b) { return a.pick.year - b.pick.year || a.pick.round - b.pick.round; };
    return {
      owned: all.filter(function (k) { return k.ownerId === user && k.status === 'active'; }).map(row).sort(sortBy),
      outgoing: all.filter(function (k) { return k.status === 'active' && k.ownerId !== user && (k.originalTeamId === user || k.history.some(function (h) { return h.from === user; })); }).map(row).sort(sortBy),
      horizon: C.years, nextDraft: C.nextDraft
    };
  }
  /** Completed trades (newest first) from the transaction log. */
  function history(save, opts) {
    var items = ((save.transactions && save.transactions.items) || []).filter(function (t) { return t.type === 'trade' && !t.preDynasty; });
    if (opts && opts.teamId) items = items.filter(function (t) { return t.fromTeamIds.concat(t.toTeamIds).indexOf(opts.teamId) !== -1; });
    return items.slice().sort(function (a, b) { return cmp(b.date || '', a.date || '') || b.seq - a.seq; }).slice(0, (opts && opts.limit) || 30);
  }

  /** Completed AI-to-AI trades (neither side the user's team) in season Y: the Settings estimate. */
  function aiTradeCount(save, Y) {
    var user = save.userTeamId;
    return ((save.transactions && save.transactions.items) || []).filter(function (t) {
      return t.type === 'trade' && !t.preDynasty && t.seasonYear === Y && t.fromTeamIds.concat(t.toTeamIds).indexOf(user) === -1;
    }).length;
  }

  function isValid(save) {
    var s = save.trades, k = save.draftPicks;
    if (s !== undefined) {
      if (!s || typeof s !== 'object' || !s.block || !Array.isArray(s.block.players) || !Array.isArray(s.block.picks) || !Array.isArray(s.untouchable) || !Array.isArray(s.proposals)) return false;
      if (s.untouchable.some(function (id) { return s.block.players.indexOf(id) !== -1; })) return false;
      if (!s.proposals.every(function (p) { return p && typeof p.id === 'string' && typeof p.teamId === 'string' && Array.isArray(p.give) && Array.isArray(p.get) && typeof p.status === 'string'; })) return false;
    }
    if (k !== undefined) {
      if (!k || typeof k !== 'object' || !k.picks || typeof k.picks !== 'object') return false;
      if (!Object.keys(k.picks).every(function (id) { var p = k.picks[id]; return p && p.id === id && Number.isInteger(p.year) && Number.isInteger(p.round) && p.round >= 1 && typeof p.originalTeamId === 'string' && typeof p.ownerId === 'string' && Array.isArray(p.history); })) return false;
    }
    return true;
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, PREFERENCES: PREFERENCES, FINDER_PREFS: FINDER_PREFS, POSITIONS: POSITIONS, POS_WORD: POS_WORD, ISSUES: ISSUES,
    ensure: ensure, ensurePicks: ensurePicks, pickYears: pickYears, draftDate: draftDate, nextDraft: nextDraft, draftYears: draftYears, pickId: pickId,
    gmOf: gmOf, tradeWindow: tradeWindow, deadlineOf: deadlineOf, context: context, direction: direction, playerValue: playerValue, teamCtx: teamCtx,
    picks: picks, pickById: pickById, pickLabel: pickLabel, pickPhrase: pickPhrase, protectionLabel: protectionLabel, protectionTerms: protectionTerms, projection: projection,
    obligations: obligations, claimOn: claimOn, resolveProtections: resolveProtections, pickValue: pickValue,
    swaps: swapList, swapOf: swapOf, swapLabel: swapLabel, swapPhrase: swapPhrase, swapValue: swapValue, resolveSwaps: resolveSwaps, sweepSwaps: sweepSwaps,
    swapSettled: settledYear,
    assetsOf: assetsOf, playerIssue: playerIssue, pickIssue: pickIssue, assetName: assetName, tradableFrom: tradableFrom, salaryOf: salaryOf,
    validate: validate, decide: decide, evaluate: evaluate, find: find, elite: elite, retention: retention,
    searchPackage: searchPackage,    submit: submit, respond: respond, execute: execute,   // searchPackage: internal (tools/validate-star-trades.js)
    proposals: proposals, proposalState: proposalState, proposalDeal: proposalDeal, makeDeal: makeDeal, why: why,
    setStatus: setStatus, statusOf: statusOf, setPreference: setPreference, talksLeft: talksLeft,
    OVERRIDES: OVERRIDES, reviewOn: reviewOn, reviewDeal: reviewDeal, reviewCheck: reviewCheck,
    process: process, tradeFrequency: tradeFrequency, aiTradeCount: aiTradeCount, onNewSeason: onNewSeason, overview: overview, pickBook: pickBook, history: history, isValid: isValid
  };
});
