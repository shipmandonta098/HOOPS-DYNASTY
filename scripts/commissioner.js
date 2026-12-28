/* ==========================================================================
   HOOPS DYNASTY — Commissioner Mode (model: no DOM)

   An optional administrative sandbox, saved per dynasty, off by default. It
   adds controls to existing screens; it is not a separate game mode.

   STORE  save.commissioner = {
            version, enabled,
            log: [entry], seq,            // every administrative action, oldest first
          }
          entry = { id 'cm-<n>', seq, date, seasonYear, type, text,
                    playerIds[], teamIds[], changes[{ key, label, before, after }],
                    undo: { kind, ... } | null, after: stamp, undone?: { date } }
   Disabling hides the controls and restores the normal restrictions; nothing
   already changed is reversed, and the log stays readable. Every mutating
   call refuses while the mode is off (callers are the commissioner UI only:
   no AI path calls this module, so CPU teams never gain these privileges).

   ACTIVITY LOG  text reads like "Commissioner edited Derrick Faison's overall
   rating from 70 to 82." Filters: season, action type, player, team. The
   public News Feed never mentions commissioner actions: anything the league
   reports (an injury, a recovery) reads as it naturally would.

   UNDO  only recent actions, newest first, and only while nothing has happened
   since: the stamp taken right after the action (date, completed games,
   transactions, log length) must still match the save. Once a game is played,
   a transaction recorded or the calendar moves, the action is final. Undo is
   itself logged ("Commissioner undid: ...") and needs the mode on.

   PLAYER EDITS  editPlayer(save, id, changes) for anyone in the current pool
   (rostered players, free agents, retired players, draft prospects):
     biography   firstName, lastName, suffix, gender, birthDate (age follows,
                 via HDSeason.ageOn), nationality, birthCity, birthRegion,
                 birthCountry, college
     physical    heightIn (60–96), weightLb (120–350), position, jerseyNumber
                 (0–99, unique on the team, never a number the franchise
                 retired unless the player already wears it)
     ratings     attributes (0–100 each), potential (≥ the new overall, ≤ 100);
                 overall is ALWAYS recomputed with the existing formula
                 (HDPlayerRatings.overallFromAttributes): never typed in
     tendencies  0–100 each
     personality personality type, traits, mental attributes (0–100)
     condition   morale, energy (0–100; both keep moving day to day as usual:
                 morale drifts toward what the player's situation warrants)
     career      experience (0–30 seasons)
   Names stay unique across the league's people. healInjury / assignInjury
   use the injury model's own record (HDInjuries.add path, source
   'commissioner'), so availability, lineups and the injury report follow.

   CREATE  randomPlayer(save, { nonce, destination }) builds a player through
   the league's own generators (ratings, portrait, identity, bio, career,
   personality, mental, tendencies; same nonce = same player); "Randomize" is
   a new nonce. createPlayer(save, { player, changes, destination 'fa' |
   'team' | 'draft', teamId, salary, years }) applies editPlayer-style changes
   and places the player: the free-agent pool (role + agent, like every pooled
   player), a team (an ordinary FA signing: contract, transaction, lineup) or
   the upcoming draft class while it's open (HDDraft.addProspect: Big Board).
   Ids 'pl-cm<season>-NNN'. No family ties or news are generated for them.

   CONTRACTS  editContract(save, id, { years: [{ seasonYear, salary, guarantee,
   option }] }) rewrites the active contract from this season on: salaries
   (league minimum for the player's experience … the cap), full / non-guaranteed,
   a new player/team option on the final season only, seasons added at the end
   or dropped (1 … the league's longest own-player deal). Earned pay and past
   seasons stay; logged as a 'renegotiated' transaction. 10-day deals: no.

   ROSTER  movePlayer (contract transfers, logged 'acquired'; jersey re-picked;
   lineups fixed), releasePlayer (the normal waive: waivers, dead money),
   signPlayer (a free agent on the commissioner's terms: no demand, cap or
   Bird-rights checks). Roster limits still hold (15 max, 5 min).
   RETIREMENT  retirePlayer (HDRetirement.retire: contract ends, archive,
   maybe coaching); unretirePlayer back to free agency (not Hall of Famers,
   the deceased, or anyone now coaching; logged 'unretired').
   FAMILY  addRelative(save, a, b, 'parent' | 'child' | 'sibling', kind):
   HDFamily.addLink, source 'commissioner'; a parent ≥ 15 years older,
   twins share a birth date, never two ties between the same pair.

   PLAYER EVENTS AND DISCIPLINE (each through its own model, so the sim,
   rosters, News Feed and ticker follow; the news never names the commissioner):
     suspendPlayer(save, id, games, reason) / liftSuspension(save, id)
                  HDSuspensions (served in the team's games; out like an injury)
     requestTrade / withdrawTradeRequest   morale's tradeRequestAt marker this
                  season + the usual 'trade-request' story
     announceRetirement   HDRetirement.announceOne: the farewell story; he
                  retires at the season's end like any announced player
     maternityEvent(save, id, 'announce' | 'leave' | 'return')   HDMaternity
                  trigger / startLeave / endLeave (women players only)
     playerDeath  HDDeaths.die (Deceased: archived, contract ended, memorials;
                  irreversible apart from undo, so the UI confirms twice)
   Injuries and recoveries are assignInjury / healInjury; retirement and family
   ties are retirePlayer / addRelative (above).

   FORCED OUTCOMES  forceOutcome(save, gameIds, 'home' | 'away' | 'user-win' |
   'user-loss' | 'team:<teamId>' (a playoff series' remaining games) | 'clear') on this season's upcoming league games (scheduled or
   if-necessary; never final, canceled or under way): save.commissioner.forced
   = { gameId: { winnerId, date, salt?, tries?, result? } }. The result is never
   edited after the fact: HDGameSim.start simulates the game from its tip-off
   snapshot with the natural stream first, then salted streams
   (HDEngine.gameSeed), and plays it for real from the first stream in which the
   forced side wins (result 'forced'), so the score, box score, substitutions,
   play-by-play and summary are an ordinary game that standings, stats, records,
   playoff seeding, awards and history record as usual. After
   HDGameSim.FORCE_TRIES streams (600) with no such game it is played naturally (result
   'natural'). Entries stay after the game (the indicator marks it); they still
   apply if the mode is turned off before the game. Undo restores the previous
   entries ('forced' undo) while the stamp holds.

   DRAFT LOTTERY AND DRAFT (the draft's order of phases is never skipped: the
   lottery is held on its day, the draft on draft night)
     lotteryInfo(save)   rigging is open once the field is set (regular season
                  and play-in over) until the lottery is held
     rigLottery(save, { position: teamId })   save.commissioner.lottery =
                  { year, locks }: HDDraft.runLottery keeps the locked positions
                  and draws the rest with the normal odds (one team = No. 1;
                  every position = the whole order). resetLottery clears it.
                  Pick owners, protections and swaps resolve afterwards exactly
                  as for a natural lottery. Undo: 'cstore'.
     reassignPick / removeProtection / voidSwap   the explicit overrides of
                  ownership and agreements (any active pick)
     forcePick(save, pickId, playerId | null)   save.commissioner.draftForce:
                  that AI pick takes that prospect when it's made (if still
                  there). draftPick(save, playerId): the pick on the clock, for
                  any team (sel.commissioner on other teams' picks)
     removeProspect / regenerateClass   HDDraft (family links and watch-list
                  entries of removed prospects go too). Editing prospects and
                  their ratings / potential: editPlayer; new prospects:
                  createPlayer with destination 'draft'.

   Teams and staff (PR7; Team Management):
     saveTeam(save, editableTeam)   Team Management's save: HDDynasty.updateTeam,
                  except that once the season's first game is played, city /
                  population / division changes are held in
                  save.commissioner.teamPlans[teamId] (checked now on a copy, with
                  next season's schedule config) and applied by applyTeamPlans(save,
                  Y) in HDGameSim.startNextSeason after the expansion realignment,
                  before the schedule is made; cancelTeamPlan
     setCash (the ledger's 'League adjustments' lines, HDFranchiseFinance.adjustCash),
                  setHype; setCaptain, teamMood (an off-court morale event for every
                  rostered player, MOOD ranges); editOwner (objectives rebuilt when the
                  personality or spending changes), replaceOwner (HDDynasty.successorOwner,
                  confidence back to the start); editCoach, changeCoach (fire: interim,
                  as a GM firing; hire: available, own staff, or another team's head
                  coach, who leaves an interim behind; HDStaff, with its news);
                  editGM (the user's name; a CPU GM's name and trade temperament)

   League administration (PR8; Settings › Commissioner Mode): switchFranchise
   (the GM Office job change, career kept), generateFreeAgents, regenerating
   the class and every future pick, expansionAdmin / cancelExpansion (until its
   expansion draft starts) / setExpansionProtection (any list, protection
   period), ruleGroups / applyRulesNow (draft, playoff and roster rules into the
   season under way while they still can), pendingActions / cancelPending.

   Franchise control (PR9; same block). save.commissioner.control = { teams,
   delegated, since, stash } and HDControl (scripts/control.js) decide who runs
   each team: the user ('human'), its CPU GM ('ai'), or nobody ('frozen': another
   franchise the user controls; no roster moves, kept playable). addControlled /
   removeControlled (not the one you run) / switchControlled (HDGMOffice.
   controlMove: nothing resets; each franchise's GM-office state, block and
   untouchables are stashed and restored) / setDelegated (the CPU GM runs your
   team, trades and the draft included, until you take it back; listed in
   pendingActions). handOver moves expansion protected lists and forced
   selections with the decisions. switchFranchise to a controlled team is a
   switch; to any other, the team you leave goes back to its GM and the others
   stay controlled. All of it works only while the mode is on.

   Structural actions (all of the above) touch several stores at once, so
   their undo is a recovery point the UI saves right before the action
   (HDSaves.snapshot(save, label, { undo: true }), passed as opts.restoreKey):
   canUndo answers { ok, restore: key }; after the restore, afterRestore(save,
   entry) re-adds the entry as undone and logs the undo. Without a key the
   action is final.

   API  enabled, ensure, setEnabled, editPlayer, healInjury, assignInjury,
        randomPlayer, createPlayer, editContract, movePlayer, releasePlayer,
        signPlayer, retirePlayer, unretirePlayer, addRelative, afterRestore,
        suspendPlayer, liftSuspension, requestTrade, withdrawTradeRequest,
        announceRetirement, maternityEvent, playerDeath, forceOutcome, forcedFor,
        canForce, FORCE_MODES,
        salaryRange, maxYears, previewNew, log(filter), types, canUndo, undo, find,
        isValid, TYPES, LIMITS,
        switchFranchise, GENERATE, generateFreeAgents, expansionAdmin,
        cancelExpansion, setExpansionProtection, ruleGroups, applyRulesNow,
        pendingActions, cancelPending,
        controlState, addControlled, removeControlled, switchControlled, setDelegated,
        overrideAward, setAwardTeam, inductHallOfFame, removeHallOfFame, retireJersey
        replaceAllStar, addAllStar, removeAllStar, moveAllStar, setContestField,
        forceAllStarGame, forceContestWinner

   Awards (PR10; structural, same recovery-point undo). overrideAward names a
   different winner for a decided award (HDAwards.setWinner: MVP, DPOY, Sixth
   Player, MIP, ROY, COTY, EOTY, FMVP; HDAllStar.setMvp: the All-Star Game MVP),
   setAwardTeam replaces one All-League / All-Defensive / All-Rookie team
   (HDAwards.setTeam); the career award lists, the stored winners (team and league
   history read them) and the announcements change with them, worded as the
   league's own. inductHallOfFame / removeHallOfFame override induction decisions
   (HDHallOfFame.induct / remove), retireJersey retires a number for any franchise
   (HDJerseys.retire). Each refuses while the mode is off.

   All-Star weekend (PR11; structural, same recovery-point undo; HDAllStar does the
   work). From the announcement until the game: replaceAllStar / addAllStar /
   removeAllStar / moveAllStar (team and starter / reserve); the selections are the
   career record (selections and starts), so profiles, records and the Hall of Fame
   follow. setContestField picks a Dunk / 3-Point / Skills field until it is held.
   forceAllStarGame forces the All-Star Game or Rising Stars winner (seeded
   variations of the real game, as forced league games). forceContestWinner forces a
   competition's winner before it is held or overrides it after (the contest is run
   again until that player wins; the result announcement is rewritten).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? function (n) { return require('./' + n + '.js'); } : null, root);
  if (node) module.exports = api;
  else root.HDCommissioner = api;
})(typeof self !== 'undefined' ? self : this, function (req, root) {
  'use strict';

  var VERSION = 1;
  var G = { season: 'HDSeason', 'player-ratings': 'HDPlayerRatings', 'player-attributes': 'HDPlayerAttributes', 'player-tendencies': 'HDTendencies',
    'player-mental': 'HDPlayerMental', morale: 'HDMorale', injuries: 'HDInjuries', jerseys: 'HDJerseys', roster: 'HDRoster', 'player-identity': 'HDPlayerIdentity',
    'free-agency': 'HDFreeAgency', contracts: 'HDContracts', transactions: 'HDTransactions', retirement: 'HDRetirement', family: 'HDFamily', draft: 'HDDraft',
    portraits: 'HDPortraits', 'player-bio': 'HDPlayerBio', 'player-career': 'HDPlayerCareer', random: 'HDRandom', personnel: 'HDPersonnel', 'financial-rules': 'HDFinancialRules',
    suspensions: 'HDSuspensions', maternity: 'HDMaternity', deaths: 'HDDeaths', news: 'HDNews', schedule: 'HDSchedule',
    trades: 'HDTrades', watchlist: 'HDWatchList', 'draft-rules': 'HDDraftRules', 'pick-protections': 'HDPickProtections',
    dynasty: 'HDDynasty', coaches: 'HDCoaches', 'coaching-staff': 'HDStaff', 'franchise-finance': 'HDFranchiseFinance', ownership: 'HDOwnership',
    'gm-office': 'HDGMOffice', expansion: 'HDExpansion', teams: 'HDTeams', awards: 'HDAwards', 'all-star': 'HDAllStar', 'hall-of-fame': 'HDHallOfFame' };
  var cache = {};
  function mod(n) {
    if (cache[n]) return cache[n];
    var m = req ? req(n) : root[G[n]];
    if (m) cache[n] = m;
    return m || null;
  }
  // nationalities live in data/
  function Nat() { return req ? require('../data/nationalities.js') : root.HDNationalities; }   // eslint-disable-line no-undef

  var TYPES = Object.freeze({
    mode: 'Commissioner Mode',
    'player-edit': 'Player edit',
    injury: 'Injury',
    create: 'Create player',
    contract: 'Contract',
    roster: 'Roster move',
    retirement: 'Retirement',
    family: 'Family',
    discipline: 'Discipline',
    event: 'Player event',
    outcome: 'Forced outcome',
    lottery: 'Draft lottery',
    draft: 'Draft',
    picks: 'Draft picks',
    trades: 'Trades',
    teams: 'Teams',
    staff: 'Staff',
    admin: 'League administration',
    awards: 'Awards',
    allstar: 'All-Star weekend',
    undo: 'Undo'
  });
  var LIMITS = Object.freeze({ heightIn: [60, 96], weightLb: [120, 350], rating: [0, 100], experience: [0, 30], jersey: [0, 99], age: [15, 50] });
  var SUFFIXES = [null, 'Jr.', 'Sr.', 'II', 'III', 'IV', 'V'];
  var LABELS = {
    firstName: 'first name', lastName: 'last name', suffix: 'suffix', gender: 'gender', birthDate: 'date of birth', nationality: 'nationality',
    birthCity: 'hometown', birthRegion: 'home state / region', birthCountry: 'home country', college: 'college / previous team',
    heightIn: 'height', weightLb: 'weight', position: 'position', jerseyNumber: 'jersey number', overall: 'overall rating', potential: 'potential',
    personality: 'personality', morale: 'morale', energy: 'energy', experience: 'years of experience'
  };

  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function isInt(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }
  function inRange(n, r) { return isInt(n) && n >= r[0] && n <= r[1]; }
  function enabled(save) { return !!(save && save.commissioner && save.commissioner.enabled); }
  function ensure(save) {
    var c = save.commissioner;
    if (!c || typeof c !== 'object') c = save.commissioner = {};
    if (c.version == null) c.version = VERSION;
    if (typeof c.enabled !== 'boolean') c.enabled = false;
    if (!Array.isArray(c.log)) c.log = [];
    if (!isInt(c.seq)) c.seq = c.log.length;
    return c;
  }
  function isForced(f) {
    if (f === undefined) return true;
    if (!f || typeof f !== 'object' || Array.isArray(f)) return false;
    return Object.keys(f).every(function (k) { var x = f[k]; return x && typeof x.winnerId === 'string' && typeof x.date === 'string'; });
  }
  function isValid(c) {
    if (c === undefined) return true;
    if (!c || typeof c !== 'object' || typeof c.enabled !== 'boolean' || !Array.isArray(c.log)) return false;
    var ids = {};
    return c.log.every(function (e) {
      if (!e || typeof e.id !== 'string' || ids[e.id] || typeof e.type !== 'string' || typeof e.text !== 'string') return false;
      ids[e.id] = true;
      return Array.isArray(e.playerIds) && Array.isArray(e.teamIds) && Array.isArray(e.changes);
    }) && isForced(c.forced) && isRig(c.lottery) && isDraftForce(c.draftForce) && isQueue(c.trades) && (c.tradeApproval === undefined || typeof c.tradeApproval === 'boolean') && isPlans(c.teamPlans) && isControl(c.control);
  }
  // franchise control (PR9): { teams: [teamId] unique, delegated: teamId | null, since, stash: { teamId: {...} } }
  function isControl(x) {
    if (x === undefined) return true;
    if (!x || typeof x !== 'object' || Array.isArray(x) || !Array.isArray(x.teams)) return false;
    var seen = {};
    if (!x.teams.every(function (id) { if (typeof id !== 'string' || seen[id]) return false; seen[id] = true; return true; })) return false;
    if (x.delegated != null && typeof x.delegated !== 'string') return false;
    return x.stash === undefined || (!!x.stash && typeof x.stash === 'object' && !Array.isArray(x.stash));
  }
  function Ctl() { return typeof HDControl !== 'undefined' ? HDControl : require('./control.js'); }
  // structural team changes held for the next season (teamPlans: { teamId: { city, population, division, conference, date } })
  function isPlans(p) {
    if (p === undefined) return true;
    if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
    return Object.keys(p).every(function (k) { var x = p[k]; return x && typeof x.city === 'string' && isInt(x.population) && (x.division === null || typeof x.division === 'string') && typeof x.conference === 'string' && typeof x.date === 'string'; });
  }
  // AI-to-AI trades held for approval (scripts/trades.js queueForReview)
  function isQueue(q) {
    if (q === undefined) return true;
    if (!Array.isArray(q)) return false;
    var ids = {};
    return q.every(function (it) {
      if (!it || typeof it.id !== 'string' || ids[it.id] || !Array.isArray(it.teams) || it.teams.length !== 2 || !Array.isArray(it.assets) || typeof it.status !== 'string') return false;
      ids[it.id] = true;
      return it.assets.every(function (a) { return a && (a.kind === 'player' || a.kind === 'pick') && typeof a.id === 'string'; });
    });
  }
  function isRig(r) {
    if (r == null) return true;
    if (typeof r !== 'object' || !isInt(r.year) || !r.locks || typeof r.locks !== 'object' || Array.isArray(r.locks)) return false;
    return Object.keys(r.locks).every(function (k) { return isInt(Number(k)) && Number(k) >= 1 && typeof r.locks[k] === 'string'; });
  }
  function isDraftForce(f) {
    if (f === undefined) return true;
    if (!f || typeof f !== 'object' || Array.isArray(f)) return false;
    return Object.keys(f).every(function (k) { return typeof f[k] === 'string'; });
  }

  /* --- people ------------------------------------------------------------ */
  var POOLS = ['players', 'freeAgents', 'retiredPlayers'];
  function pools(save) {
    var out = POOLS.map(function (k) { return { key: k, list: save[k] || [] }; });
    if (save.draft && Array.isArray(save.draft.prospects)) out.push({ key: 'prospects', list: save.draft.prospects });
    return out;
  }
  function locate(save, id) {
    var ps = pools(save);
    for (var i = 0; i < ps.length; i++) {
      for (var j = 0; j < ps[i].list.length; j++) if (ps[i].list[j].id === id) return { pool: ps[i].key, list: ps[i].list, index: j, p: ps[i].list[j] };
    }
    return null;
  }
  function find(save, id) { var l = locate(save, id); return l ? l.p : null; }
  function fullName(p) { var I = mod('player-identity'); return I && I.fullName ? I.fullName(p) : ((p.firstName || '') + ' ' + (p.lastName || '')).trim(); }
  function teamName(save, id) { var t = (save.teams || []).filter(function (x) { return x.id === id; })[0]; return t ? t.fullName : null; }

  /* --- log ----------------------------------------------------------------- */
  function completedGames(save) {
    var y = save.calendar.seasonYear, s = save.schedule && save.schedule.seasons && save.schedule.seasons[y];
    return s && Array.isArray(s.games) ? s.games.filter(function (g) { return g.status === 'final'; }).length : 0;
  }
  function stamp(save) {
    var c = ensure(save);
    return { date: save.calendar.currentDate, games: completedGames(save), tx: ((save.transactions && save.transactions.items) || []).length, log: c.log.length };
  }
  function sameStamp(a, b) { return !!a && !!b && a.date === b.date && a.games === b.games && a.tx === b.tx && a.log === b.log; }

  function record(save, e) {
    var c = ensure(save);
    c.seq += 1;
    var entry = {
      id: 'cm-' + c.seq, seq: c.seq, date: save.calendar.currentDate, seasonYear: save.calendar.seasonYear,
      type: e.type, text: e.text, playerIds: e.playerIds || [], teamIds: (e.teamIds || []).filter(Boolean),
      changes: e.changes || [], undo: e.undo || null
    };
    c.log.push(entry);
    entry.after = stamp(save);
    return entry;
  }

  function log(save, f) {
    f = f || {};
    var c = save.commissioner;
    return ((c && c.log) || []).filter(function (e) {
      if (f.seasonYear != null && f.seasonYear !== '' && e.seasonYear !== Number(f.seasonYear)) return false;
      if (f.type && e.type !== f.type) return false;
      if (f.playerId && e.playerIds.indexOf(f.playerId) === -1) return false;
      if (f.teamId && e.teamIds.indexOf(f.teamId) === -1) return false;
      return true;
    }).slice().reverse();
  }
  function types(save) {
    var seen = {};
    ((save.commissioner && save.commissioner.log) || []).forEach(function (e) { seen[e.type] = true; });
    return Object.keys(seen).map(function (k) { return { id: k, label: TYPES[k] || k }; });
  }

  /* --- mode ---------------------------------------------------------------- */
  function setEnabled(save, on) {
    var c = ensure(save);
    if (c.enabled === !!on) return { ok: true, changed: false };
    c.enabled = !!on;
    record(save, { type: 'mode', text: 'Commissioner Mode ' + (on ? 'enabled.' : 'disabled.'), changes: [{ key: 'enabled', label: 'Commissioner Mode', before: !on, after: !!on }] });
    return { ok: true, changed: true };
  }
  function refuse() { return { ok: false, errors: { _: 'Commissioner Mode is off.' } }; }

  /* --- player edits ---------------------------------------------------------- */
  function show(key, v) {
    if (v == null || v === '') return '—';
    if (key === 'heightIn') { var R = mod('roster'); return R && R.heightLabel ? R.heightLabel(v) : v + ' in'; }
    if (key === 'weightLb') return v + ' lb';
    if (key === 'gender') return v === 'F' ? 'female' : v === 'M' ? 'male' : String(v);
    if (key === 'birthDate') { var S = mod('season'); return S && S.formatDate ? S.formatDate(v, 'long') : v; }
    if (key === 'nationality' || key === 'birthCountry') { var N = Nat(); return N ? N.countryName(v) : v; }
    if (key === 'personality') { var M = mod('morale'); return M && M.PERSONALITIES[v] ? M.PERSONALITIES[v].label : v; }
    return String(v);
  }
  function text(s) { return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : s; }
  var NAME_RE = /^[\p{L}][\p{L}\p{M}'’.\- ]{0,29}$/u;

  /** Validate and apply changes to a copy of p. -> { errors, next, changes } */
  function prepare(save, p, ch, here) {
    var errors = {}, next = clone(p), changes = [];
    var PA = mod('player-attributes'), PT = mod('player-tendencies'), PM = mod('player-mental'), M = mod('morale'), PR = mod('player-ratings'), R = mod('roster');
    function set(key, v) { if (JSON.stringify(next[key]) !== JSON.stringify(v)) next[key] = v; }
    // biography
    ['firstName', 'lastName'].forEach(function (k) {
      if (ch[k] === undefined) return;
      var v = text(ch[k]);
      if (!v || !NAME_RE.test(v)) errors[k] = 'Use 1–30 letters (spaces, hyphens, apostrophes and periods allowed).';
      else set(k, v);
    });
    if (ch.suffix !== undefined) { var sf = ch.suffix || null; if (SUFFIXES.indexOf(sf) === -1) errors.suffix = 'Choose a listed suffix.'; else set('suffix', sf); }
    if (ch.gender !== undefined) { if (ch.gender !== 'M' && ch.gender !== 'F') errors.gender = 'Choose male or female.'; else set('gender', ch.gender); }
    if (ch.birthDate !== undefined) {
      var S = mod('season'), bd = ch.birthDate;
      var age = /^\d{4}-\d{2}-\d{2}$/.test(bd || '') && S.ageOn ? S.ageOn(bd, save.calendar.currentDate) : NaN;
      if (!isInt(age) || age < LIMITS.age[0] || age > LIMITS.age[1]) errors.birthDate = 'The player must be ' + LIMITS.age[0] + '–' + LIMITS.age[1] + ' years old today.';
      else { set('birthDate', bd); next.age = age; }
    }
    var N = Nat();
    ['nationality', 'birthCountry'].forEach(function (k) {
      if (ch[k] === undefined) return;
      if (!N || !N.isValidCode(ch[k])) errors[k] = 'Choose a country from the list.'; else set(k, ch[k]);
    });
    ['birthCity', 'birthRegion'].forEach(function (k) {
      if (ch[k] === undefined) return;
      var v = text(ch[k]);
      if (v && v.length > 40) errors[k] = 'Keep it to 40 characters.'; else set(k, v || null);
    });
    if (ch.college !== undefined) { var cv = text(ch.college); if (cv && cv.length > 60) errors.college = 'Keep it to 60 characters.'; else set('college', cv || null); }
    // physical
    if (ch.heightIn !== undefined) { if (!inRange(ch.heightIn, LIMITS.heightIn)) errors.heightIn = 'Height must be 5′0″–8′0″.'; else set('heightIn', ch.heightIn); }
    if (ch.weightLb !== undefined) { if (!inRange(ch.weightLb, LIMITS.weightLb)) errors.weightLb = 'Weight must be 120–350 lb.'; else set('weightLb', ch.weightLb); }
    if (ch.position !== undefined) { if (!R || R.POSITIONS.indexOf(ch.position) === -1) errors.position = 'Choose a position.'; else set('position', ch.position); }
    if (ch.jerseyNumber !== undefined && here === 'players') {
      var n = ch.jerseyNumber, J = mod('jerseys');
      if (!inRange(n, LIMITS.jersey)) errors.jerseyNumber = 'Jersey numbers are 0–99.';
      else if (n !== p.jerseyNumber && (save.players || []).some(function (q) { return q.teamId === p.teamId && q.id !== p.id && q.jerseyNumber === n; })) errors.jerseyNumber = 'A teammate already wears No. ' + n + '.';
      else if (n !== p.jerseyNumber && J && J.isRetired && J.isRetired(save, p.teamId, n)) errors.jerseyNumber = 'The franchise retired No. ' + n + '.';
      else set('jerseyNumber', n);
    }
    // ratings
    if (ch.attributes) {
      var at = Object.assign({}, next.attributes);
      (PA ? PA.KEYS : Object.keys(at)).forEach(function (k) {
        if (ch.attributes[k] === undefined) return;
        if (!inRange(ch.attributes[k], LIMITS.rating)) errors['attr.' + k] = 'Ratings are 0–100.'; else at[k] = ch.attributes[k];
      });
      next.attributes = at;
    }
    var newOverall = PR.overallFromAttributes(next.attributes, next.position, next.gender);
    if (newOverall != null) next.overall = newOverall;
    if (ch.potential !== undefined) {
      if (!inRange(ch.potential, LIMITS.rating)) errors.potential = 'Potential is 0–100.';
      else next.potential = ch.potential;
    }
    if (!errors.potential && next.potential < next.overall) errors.potential = 'Potential can’t be below the overall rating (' + next.overall + ').';
    if (ch.tendencies) {
      var td = Object.assign({}, next.tendencies);
      (PT ? PT.KEYS : Object.keys(td)).forEach(function (k) {
        if (ch.tendencies[k] === undefined) return;
        if (!inRange(ch.tendencies[k], LIMITS.rating)) errors['tend.' + k] = 'Tendencies are 0–100.'; else td[k] = ch.tendencies[k];
      });
      next.tendencies = td;
    }
    // personality
    if (ch.personality !== undefined) { if (!M || !M.PERSONALITIES[ch.personality]) errors.personality = 'Choose a personality.'; else set('personality', ch.personality); }
    [['traits', PM && PM.TRAIT_KEYS, 'trait.'], ['mental', PM && PM.MENTAL_KEYS, 'mental.']].forEach(function (g) {
      if (!ch[g[0]]) return;
      var o = Object.assign({}, next[g[0]]);
      (g[1] || Object.keys(o)).forEach(function (k) {
        if (ch[g[0]][k] === undefined) return;
        if (!inRange(ch[g[0]][k], LIMITS.rating)) errors[g[2] + k] = 'Use 0–100.'; else o[k] = ch[g[0]][k];
      });
      next[g[0]] = o;
    });
    // condition and career (rostered players and free agents)
    if (here === 'players' || here === 'freeAgents') {
      ['morale', 'energy'].forEach(function (k) {
        if (ch[k] === undefined) return;
        if (!inRange(ch[k], LIMITS.rating)) errors[k] = 'Use 0–100.';
        else { next.condition = Object.assign({}, next.condition); next.condition[k] = ch[k]; }
      });
      if (ch.experience !== undefined) { if (!inRange(ch.experience, LIMITS.experience)) errors.experience = 'Use 0–30 seasons.'; else set('experience', ch.experience); }
    }
    // names stay unique
    if (!errors.firstName && !errors.lastName && (next.firstName !== p.firstName || next.lastName !== p.lastName || next.suffix !== p.suffix)) {
      var nm = fullName(next).toLowerCase();
      var taken = pools(save).some(function (x) { return x.list.some(function (q) { return q.id !== p.id && fullName(q).toLowerCase() === nm; }); });
      if (taken) errors.lastName = 'Someone in the league already has that name.';
    }
    // the change list (what the log shows)
    ['firstName', 'lastName', 'suffix', 'gender', 'birthDate', 'nationality', 'birthCity', 'birthRegion', 'birthCountry', 'college', 'heightIn', 'weightLb', 'position', 'jerseyNumber', 'overall', 'potential', 'personality', 'experience'].forEach(function (k) {
      if (JSON.stringify(p[k]) !== JSON.stringify(next[k])) changes.push({ key: k, label: LABELS[k], before: p[k] == null ? null : p[k], after: next[k] == null ? null : next[k], shownBefore: show(k, p[k]), shownAfter: show(k, next[k]) });
    });
    [['attributes', PA && PA.ATTRIBUTES], ['tendencies', PT && PT.TENDENCIES], ['traits', PM && PM.TRAITS], ['mental', PM && PM.MENTAL]].forEach(function (g) {
      var a = p[g[0]] || {}, b = next[g[0]] || {}, defs = {};
      (g[1] || []).forEach(function (d) { defs[d.key] = d.label; });
      Object.keys(b).forEach(function (k) {
        if (a[k] !== b[k]) changes.push({ key: g[0] + '.' + k, label: (defs[k] || k).toLowerCase() + (g[0] === 'tendencies' ? ' tendency' : g[0] === 'attributes' ? ' rating' : ''), before: a[k], after: b[k], shownBefore: String(a[k]), shownAfter: String(b[k]) });
      });
    });
    ['morale', 'energy'].forEach(function (k) {
      var a = p.condition && p.condition[k], b = next.condition && next.condition[k];
      if (a !== b && b != null) changes.push({ key: k, label: LABELS[k], before: a == null ? null : a, after: b, shownBefore: a == null ? '—' : String(Math.round(a)), shownAfter: String(b) });
    });
    return { errors: errors, next: next, changes: changes };
  }

  function editText(name, changes) {
    var ov = changes.filter(function (c) { return c.key === 'overall'; })[0];
    var main = changes.length === 1 ? changes[0] : ov;
    var s = 'Commissioner edited ' + name + '’s ' + (main ? main.label + ' from ' + main.shownBefore + ' to ' + main.shownAfter : 'profile');
    var more = changes.length - (main ? 1 : 0);
    return s + (more > 0 ? ' (' + more + ' more ' + (more === 1 ? 'change' : 'changes') + ')' : '') + '.';
  }

  /** -> { ok, errors, entry, player } ; nothing changes on errors */
  function editPlayer(save, id, ch) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id);
    if (!at) return { ok: false, errors: { _: 'That player couldn’t be found.' } };
    var r = prepare(save, at.p, ch || {}, at.pool);
    if (Object.keys(r.errors).length) return { ok: false, errors: r.errors };
    if (!r.changes.length) return { ok: true, entry: null, player: at.p, unchanged: true };
    var before = clone(at.p);
    at.list[at.index] = r.next;
    var name = fullName(before);
    var entry = record(save, { type: 'player-edit', text: editText(name, r.changes), playerIds: [id], teamIds: [before.teamId], changes: r.changes,
      undo: { kind: 'player', pool: at.pool, id: id, before: before } });
    return { ok: true, entry: entry, player: r.next };
  }

  /* --- injuries ----------------------------------------------------------------- */
  function healInjury(save, id) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id);
    if (!at || at.pool !== 'players' && at.pool !== 'freeAgents') return { ok: false, errors: { _: 'Only active players and free agents can be healed.' } };
    var p = at.p;
    if (!p.injury) return { ok: false, errors: { _: fullName(p) + ' isn’t injured.' } };
    var before = clone(p), inj = p.injury, I = mod('injuries');
    // ends today: the injury history keeps the record with its real length
    var hist = (p.injuryHistory || []).filter(function (h) { return h.id === inj.id; })[0];
    if (hist) { hist.returnDate = save.calendar.currentDate; hist.days = Math.max(0, daysBetween(inj.date, save.calendar.currentDate)); }
    delete p.injury;
    var entry = record(save, { type: 'injury', text: 'Commissioner healed ' + fullName(p) + ' (' + (I ? I.name(inj.code, inj.side) : inj.code) + ').', playerIds: [id], teamIds: [p.teamId],
      changes: [{ key: 'injury', label: 'injury', before: inj.code, after: null, shownBefore: I ? I.name(inj.code, inj.side) : inj.code, shownAfter: 'healthy' }],
      undo: { kind: 'player', pool: at.pool, id: id, before: before } });
    return { ok: true, entry: entry };
  }
  function daysBetween(a, b) { var S = mod('season'); return S && S.daysBetween ? S.daysBetween(a, b) : 0; }

  /** spec { code, side ('L'|'R'|null), days (1–400) } */
  function assignInjury(save, id, spec) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id), I = mod('injuries');
    if (!at || at.pool !== 'players' && at.pool !== 'freeAgents') return { ok: false, errors: { _: 'Only active players and free agents can be injured.' } };
    spec = spec || {};
    var cat = I.CATALOG[spec.code], errors = {};
    if (!cat) errors.code = 'Choose an injury.';
    if (!inRange(spec.days, [1, 400])) errors.days = 'Use 1–400 days.';
    var side = cat && cat.sided ? (spec.side === 'L' || spec.side === 'R' ? spec.side : null) : null;
    if (cat && cat.sided && !side) errors.side = 'Choose left or right.';
    if (Object.keys(errors).length) return { ok: false, errors: errors };
    var p = at.p, before = clone(p), prior = p.injury;
    var inj = I.add(save, p, { id: 'inj:cm:' + save.calendar.currentDate + ':' + p.id + ':' + ensure(save).seq, code: spec.code, side: side, source: 'commissioner', date: save.calendar.currentDate, days: spec.days });
    var entry = record(save, { type: 'injury', text: 'Commissioner injured ' + fullName(p) + ' (' + I.name(inj.code, inj.side) + ', ' + spec.days + (spec.days === 1 ? ' day' : ' days') + ').',
      playerIds: [id], teamIds: [p.teamId],
      changes: [{ key: 'injury', label: 'injury', before: prior ? prior.code : null, after: inj.code, shownBefore: prior ? I.name(prior.code, prior.side) : 'healthy', shownAfter: I.name(inj.code, inj.side) + ' (out until ' + mod('season').formatDate(inj.returnDate, 'long') + ')' }],
      undo: { kind: 'player', pool: at.pool, id: id, before: before, newsKey: 'injury:' + inj.id } });
    return { ok: true, entry: entry, injury: inj };
  }

  /* --- PR2: create, contracts, roster moves, retirement, family --------------------------------------------- */
  // Structural actions change several stores at once (contracts, transactions, lineups, the draft class). Their
  // undo is the recovery point the UI saves right before the action (opts.restoreKey): restoring it is exact,
  // and canUndo still demands that nothing has happened since. Without a recovery point the action is final.
  function restoreUndo(opts) { return opts && opts.restoreKey ? { kind: 'restore', key: opts.restoreKey } : null; }
  function errs(o) { return { ok: false, errors: o }; }
  function people(save) { return pools(save).reduce(function (a, x) { return a.concat(x.list); }, []); }
  function cap(save) { return (save.finances && save.finances.config && save.finances.config.salaryCap) || save.league.rules.salaryCap; }
  function money(n) { return '$' + (Math.round(n / 10000) / 100).toFixed(2) + 'M'; }
  /** Salary bounds a commissioner may set: the league minimum for the player's experience up to the whole cap. */
  function salaryRange(save, p) {
    var FR = mod('financial-rules');
    return { min: FR.minimumFor(save.league.rules, (p && p.experience) || 0, cap(save)), max: Math.round(cap(save)) };
  }
  function maxYears(save) { return mod('financial-rules').maxYears(save.league.rules, true); }
  function rosterOf(save, teamId) { return (save.players || []).filter(function (q) { return q.teamId === teamId; }); }
  function checkTerms(save, p, salary, years, errors) {
    var r = salaryRange(save, p), my = maxYears(save);
    if (!isInt(salary) || salary < r.min || salary > r.max) errors.salary = 'Salary must be ' + money(r.min) + '–' + money(r.max) + '.';
    if (!isInt(years) || years < 1 || years > my) errors.years = 'Contracts run 1–' + my + ' seasons.';
  }
  // Commissioner roster override: past the league's roster size, up to ROSTER_CAP (the sim's own floor of 5 always holds)
  var ROSTER_CAP = 20;
  function rosterLimit(save, override) { var n = save.league.rules.rosterSize; return override ? Math.max(ROSTER_CAP, n) : n; }
  function checkTeam(save, teamId, errors, override) {
    if (!(save.teams || []).some(function (t) { return t.id === teamId; })) { errors.teamId = 'Choose a team.'; return; }
    var lim = rosterLimit(save, override);
    if (rosterOf(save, teamId).length >= lim) errors.teamId = override ? teamName(save, teamId) + ' already have ' + lim + ' players, the most a roster override allows.' : teamName(save, teamId) + ' already have a full roster (' + lim + '). Override the roster limit to go past it.';
  }
  var JERSEYS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 35, 40, 41, 42, 43, 44, 45, 50, 51, 55, 77, 88];

  /**
   * A new random player built through the league's generators (ratings, portrait, identity, bio, career,
   * personality, mental, tendencies), not yet in the league. opts { nonce, destination 'fa'|'team'|'draft' }.
   * The same nonce on the same save gives the same player.
   */
  function randomPlayer(save, opts) {
    opts = opts || {};
    var R = mod('random'), PR = mod('player-ratings'), Y = save.calendar.seasonYear, sd = R.seedOf(save);
    var nonce = opts.nonce != null ? String(opts.nonce) : '0', draft = opts.destination === 'draft';
    var rng = R.rng('cm-player:' + sd + ':' + Y + ':' + nonce), key = sd + ':cm:' + nonce;
    var ids = {}, used = {}, I = mod('player-identity');
    people(save).forEach(function (q) { ids[q.id] = true; if (q.firstName) used[I.fold(fullName(q))] = true; });
    var n = ensure(save).seq + 1, id;
    do { id = 'pl-cm' + Y + '-' + String(n++).padStart(3, '0'); } while (ids[id]);
    var share = mod('personnel').share(save.league.rules, 'players');
    var gender = PR.genderFor(rng, share), pos = rng.pick(mod('roster').POSITIONS);
    var age = draft ? rng.int(19, 22) : rng.int(21, 33), heightIn = PR.heightFor(rng, pos, gender);
    var rated = PR.generatePlayer(rng, { position: pos, age: age, heightIn: heightIn, targetOverall: draft ? rng.int(40, 58) : rng.int(45, 76), gender: gender });
    var p = { id: id, teamId: null, gender: gender, position: pos, age: age, overall: rated.overall, potential: rated.potential,
      archetype: rated.archetype, archetypeSecondary: rated.archetypeSecondary, attributes: rated.attributes,
      jerseyNumber: rng.pick(JERSEYS), heightIn: heightIn, portrait: mod('portraits').generate(id + ':cm:' + nonce, { female: gender === 'F' }) };
    var who = I.generateIdentity(p, key, { used: used });
    Object.keys(who).forEach(function (k) { p[k] = who[k]; });
    if (draft && p.pathway) { p.pathway.entryAge = p.age; if (p.pathway.type === 'ncaa') p.pathway.collegeYears = Math.max(1, Math.min(5, p.age - 18)); }
    mod('player-bio').addBios([p], key, draft ? Y + 1 : Y);
    if (draft) { p.experience = 0; p.debut = null; }
    else {
      if (!p.experience) p.draft = { year: Y, undrafted: true };
      mod('player-career').addCareers({ id: key, calendar: save.calendar, teams: save.teams, players: (save.players || []).concat(save.freeAgents || [], [p]) });
      if (p.debut === undefined) p.debut = null;
    }
    if (!Array.isArray(p.relatives)) p.relatives = [];
    mod('morale').addPersonalities([p], key);
    mod('player-mental').addMissing([p], key);
    mod('player-tendencies').addMissing([p], key);
    if (p.birthDate) p.age = mod('season').ageOn(p.birthDate, save.calendar.currentDate);
    return p;
  }

  function toFreeAgency(save, p, date) {
    p.fa = { since: date, fromTeamId: null, fromTeamName: null, source: 'commissioner' };
    (save.freeAgents = save.freeAgents || []).push(p);
    mod('transactions').addDraftHistory(Object.assign({}, save, { players: [p] }));
    mod('free-agency').ensure(save);                            // desired role and agent, as every pooled player
  }

  /**
   * spec { player (from randomPlayer), changes (as editPlayer), destination 'fa'|'team'|'draft',
   *        teamId, salary, years }  -> { ok, errors, entry, player }
   * A created player is an ordinary record: free agents get a role and an agent, a team signing is a normal
   * contract and transaction, a prospect joins the open draft class and its Big Board.
   */
  function createPlayer(save, spec, opts) {
    if (!enabled(save)) return refuse();
    spec = spec || {};
    var base = spec.player, dest = spec.destination, errors = {};
    if (!base || typeof base.id !== 'string' || base.id.indexOf('pl-cm') !== 0) return errs({ _: 'Randomize a player first.' });
    if (locate(save, base.id) || people(save).some(function (q) { return q.id === base.id; })) return errs({ _: 'That player is already in the league.' });
    if (['fa', 'team', 'draft'].indexOf(dest) === -1) errors.destination = 'Choose where the player goes.';
    var ch = Object.assign({}, spec.changes || {}), jersey = ch.jerseyNumber;
    delete ch.jerseyNumber;
    if (dest === 'draft') { delete ch.morale; delete ch.energy; delete ch.experience; }
    var r = prepare(save, base, ch, dest === 'draft' ? 'prospects' : 'freeAgents');
    Object.keys(r.errors).forEach(function (k) { errors[k] = r.errors[k]; });
    var p = r.next, nm = fullName(p).toLowerCase();
    if (!errors.lastName && people(save).some(function (q) { return fullName(q).toLowerCase() === nm; })) errors.lastName = 'Someone in the league already has that name.';
    if (jersey !== undefined && dest === 'team') { if (!inRange(jersey, LIMITS.jersey)) errors.jerseyNumber = 'Jersey numbers are 0–99.'; else p.jerseyNumber = jersey; }
    if (dest === 'team') { checkTeam(save, spec.teamId, errors, opts && opts.overrideRoster); checkTerms(save, p, spec.salary, spec.years, errors); }
    if (dest === 'draft') {
      var y = save.draft && save.draft.years && save.draft.years[save.calendar.seasonYear + 1];
      if (!y || !(y.status === 'scheduled' || (y.status === 'skipped' && y.noDraft && !y.released))) errors.destination = 'The ' + (save.calendar.seasonYear + 1) + ' draft class isn’t open.';
    }
    if (Object.keys(errors).length) return errs(errors);
    var date = save.calendar.currentDate, where;
    if (dest === 'draft') {
      var a = mod('draft').addProspect(save, p);
      if (!a.ok) return errs({ destination: a.reason });
      where = 'added to the ' + a.year + ' draft class';
    } else {
      toFreeAgency(save, p, date);
      where = 'added to free agency';
      if (dest === 'team') {
        var c = mod('free-agency').sign(save, spec.teamId, p.id, spec.salary, spec.years, { eventKey: 'cm-sign:' + p.id });
        if (!c) return errs({ _: 'The contract couldn’t be created.' });
        where = 'signed with the ' + teamName(save, spec.teamId) + ' (' + spec.years + ' yr, ' + money(spec.salary) + ')';
      }
    }
    var placed = find(save, p.id);
    var entry = record(save, { type: 'create', text: 'Commissioner created ' + fullName(placed) + ' (' + placed.position + ', ' + placed.overall + ' OVR), ' + where + '.',
      playerIds: [p.id], teamIds: [placed.teamId], changes: [{ key: 'created', label: 'player', before: null, after: p.id, shownBefore: '—', shownAfter: fullName(placed) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry, player: placed };
  }

  /**
   * Remaining seasons of the active contract. spec.years: [{ seasonYear, salary, guarantee 'full'|'none', option null|'player'|'team' }],
   * this season on, consecutive; add seasons at the end or drop future ones. Past seasons and pay already earned stay.
   */
  function editContract(save, id, spec, opts) {
    if (!enabled(save)) return refuse();
    var K = mod('contracts'), at = locate(save, id), errors = {};
    if (!at || at.pool !== 'players') return errs({ _: 'Only rostered players have a contract to edit.' });
    var c = K.activeContract(save, id), Y = save.calendar.seasonYear;
    if (!c) return errs({ _: 'No active contract.' });
    if (c.term) return errs({ _: '10-day contracts can’t be edited.' });
    var rows = (spec && spec.years) || [], my = maxYears(save), rg = salaryRange(save, at.p);
    if (!rows.length || rows.length > my) errors.years = 'Keep 1–' + my + ' seasons from this one on.';
    var had = {};
    c.years.forEach(function (y) { had[y.seasonYear] = y.option || null; });
    rows.forEach(function (row, i) {
      var changed = (row.option || null) !== (had[row.seasonYear] === undefined ? null : had[row.seasonYear]);
      if (row.seasonYear !== Y + i) errors.years = 'Seasons must run from this season on, one after another.';
      if (!isInt(row.salary) || row.salary < rg.min || row.salary > rg.max) errors['salary.' + i] = money(rg.min) + '–' + money(rg.max) + '.';
      if (['full', 'none', 'partial'].indexOf(row.guarantee) === -1) errors['guarantee.' + i] = 'Choose a guarantee.';
      if (row.option && row.option !== 'player' && row.option !== 'team') errors['option.' + i] = 'Choose an option.';
      if (row.option && changed && i !== rows.length - 1) errors['option.' + i] = 'Only the final season can carry a new option.';
      if (changed && i === 0) errors['option.' + i] = 'This season has started: its option can’t change.';
    });
    if (Object.keys(errors).length) return errs(errors);
    var before = clone(c), date = save.calendar.currentDate, old = {};
    c.years.forEach(function (y) { old[y.seasonYear] = y; });
    var past = c.years.filter(function (y) { return y.seasonYear < Y; });
    var next = rows.map(function (row) {
      var y = old[row.seasonYear];
      if (!y) {
        var o = row.option ? { 0: row.option } : null;
        return K.previewYears([row.salary], { startSeason: row.seasonYear, options: o, guarantee: { kind: row.guarantee === 'partial' ? 'none' : row.guarantee }, date: date })[0];
      }
      y = clone(y);
      y.capHit = row.salary + (y.capHit - y.salary);
      y.salary = row.salary;
      if (row.guarantee !== y.guarantee && row.guarantee !== 'partial') K.applyGuarantee(y, { kind: row.guarantee }, date);
      else if (y.guarantee === 'partial') y.guaranteedAmount = Math.min(y.guaranteedAmount || 0, y.salary);
      if ((row.option || null) !== (y.option || null)) {
        if (row.option) { var d0 = K.previewYears([row.salary], { startSeason: row.seasonYear, options: { 0: row.option } })[0]; y.option = row.option; y.optionStatus = 'pending'; y.optionDeadline = d0.optionDeadline; }
        else { y.option = null; y.optionStatus = null; y.optionDeadline = null; }
      }
      return y;
    });
    c.years = past.concat(next);
    c.endSeason = c.years[c.years.length - 1].seasonYear;
    var changes = [];
    var oldLive = before.years.filter(function (y) { return y.seasonYear >= Y; });
    if (oldLive.length !== next.length) changes.push({ key: 'length', label: 'contract length', before: oldLive.length, after: next.length, shownBefore: oldLive.length + ' seasons', shownAfter: next.length + ' seasons' });
    next.forEach(function (y) {
      var o = old[y.seasonYear], lab = mod('season').label(y.seasonYear);
      if (!o || o.salary !== y.salary) changes.push({ key: 'salary.' + y.seasonYear, label: lab + ' salary', before: o ? o.salary : null, after: y.salary, shownBefore: o ? money(o.salary) : '—', shownAfter: money(y.salary) });
      if (o && o.guarantee !== y.guarantee) changes.push({ key: 'guarantee.' + y.seasonYear, label: lab + ' guarantee', before: o.guarantee, after: y.guarantee, shownBefore: o.guarantee, shownAfter: y.guarantee });
      if (o && (o.option || null) !== (y.option || null)) changes.push({ key: 'option.' + y.seasonYear, label: lab + ' option', before: o.option || null, after: y.option || null, shownBefore: o.option || 'none', shownAfter: y.option || 'none' });
    });
    if (!changes.length) { save.contracts.contracts[c.id] = before; return { ok: true, unchanged: true }; }
    mod('transactions').log(save, { type: 'renegotiated', key: 'renegotiated:' + c.id + ':' + date + ':' + (ensure(save).seq + 1), date: date, playerIds: [id],
      fromTeamIds: [], toTeamIds: [c.teamId], contractIds: [c.id], money: K.terms(c) });
    var entry = record(save, { type: 'contract', text: 'Commissioner edited ' + fullName(at.p) + '’s contract: ' + changes[0].label + ' from ' + changes[0].shownBefore + ' to ' + changes[0].shownAfter + (changes.length > 1 ? ' (' + (changes.length - 1) + ' more change' + (changes.length > 2 ? 's' : '') + ')' : '') + '.', playerIds: [id], teamIds: [c.teamId], changes: changes, undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  function fixLineups(save, teamIds) {
    var Ro = mod('roster');
    teamIds.forEach(function (t) {
      if (!t || !save.lineups) return;
      var list = rosterOf(save, t);
      if (!Ro.validateLineup(save.lineups[t], list)) save.lineups[t] = Ro.bestLineup(list);
    });
  }
  function dropFromBlock(save, id) {
    if (!save.trades) return;
    if (save.trades.block && Array.isArray(save.trades.block.players)) save.trades.block.players = save.trades.block.players.filter(function (x) { return x !== id; });
    if (Array.isArray(save.trades.untouchable)) save.trades.untouchable = save.trades.untouchable.filter(function (x) { return x !== id; });
  }

  /** A rostered player to another team, contract and all (logged 'acquired', like any move of a contract). */
  function movePlayer(save, id, teamId, opts) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id), errors = {};
    if (!at || at.pool !== 'players') return errs({ _: 'Only rostered players can be moved to another team.' });
    var p = at.p, from = p.teamId;
    if (teamId === from) return errs({ teamId: fullName(p) + ' is already on that team.' });
    checkTeam(save, teamId, errors, opts && opts.overrideRoster);
    if (rosterOf(save, from).length <= 5) errors.teamId = teamName(save, from) + ' need at least 5 players.';
    if (Object.keys(errors).length) return errs(errors);
    var taken = {};
    rosterOf(save, teamId).forEach(function (q) { taken[q.jerseyNumber] = true; });
    p.teamId = teamId;
    p.jerseyNumber = mod('jerseys').pick(save, teamId, p.jerseyNumber, taken, JERSEYS);
    delete p.promise;
    if (p.condition) delete p.condition.expect;
    if (save.morale && Array.isArray(save.morale.events)) save.morale.events = save.morale.events.filter(function (e) { return e.playerId !== id; });
    mod('contracts').transfer(save, id, teamId, save.calendar.currentDate);
    dropFromBlock(save, id);
    fixLineups(save, [from, teamId]);
    if (save.morale) mod('morale').ensure(save);
    var entry = record(save, { type: 'roster', text: 'Commissioner moved ' + fullName(p) + ' from the ' + teamName(save, from) + ' to the ' + teamName(save, teamId) + '.',
      playerIds: [id], teamIds: [from, teamId], changes: [{ key: 'teamId', label: 'team', before: from, after: teamId, shownBefore: teamName(save, from), shownAfter: teamName(save, teamId) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /** Waives a rostered player (the normal release: waivers, dead money for guaranteed pay). */
  function releasePlayer(save, id, opts) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id);
    if (!at || at.pool !== 'players') return errs({ _: 'Only rostered players can be released.' });
    var from = at.p.teamId, r = mod('free-agency').release(save, from, id);
    if (!r.released) return errs({ _: r.reason === 'roster-size' ? teamName(save, from) + ' need at least 5 players.' : 'The release didn’t go through.' });
    var entry = record(save, { type: 'roster', text: 'Commissioner released ' + fullName(at.p) + ' from the ' + teamName(save, from) + (r.waivers ? ' (placed on waivers)' : '') + '.',
      playerIds: [id], teamIds: [from], changes: [{ key: 'teamId', label: 'team', before: from, after: null, shownBefore: teamName(save, from), shownAfter: 'free agency' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /** A free agent signs with a team on the commissioner's terms (demands, cap room and Bird rights don't apply). */
  function signPlayer(save, id, teamId, salary, years, opts) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id), errors = {};
    if (!at || at.pool !== 'freeAgents') return errs({ _: 'Only free agents can be signed.' });
    if (at.p.fa && at.p.fa.waivers) return errs({ _: fullName(at.p) + ' is on waivers until ' + mod('season').formatDate(at.p.fa.waivers.clears, 'long') + '.' });
    checkTeam(save, teamId, errors, opts && opts.overrideRoster);
    checkTerms(save, at.p, salary, years, errors);
    if (Object.keys(errors).length) return errs(errors);
    var c = mod('free-agency').sign(save, teamId, id, salary, years, { eventKey: 'cm-sign:' + id + ':' + save.calendar.currentDate });
    if (!c) return errs({ _: 'The contract couldn’t be created.' });
    var entry = record(save, { type: 'roster', text: 'Commissioner signed ' + fullName(at.p) + ' to the ' + teamName(save, teamId) + ' (' + years + ' yr, ' + money(salary) + ').',
      playerIds: [id], teamIds: [teamId], changes: [{ key: 'teamId', label: 'team', before: null, after: teamId, shownBefore: 'free agency', shownAfter: teamName(save, teamId) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /** Retires a rostered player or free agent now, through the retirement model (contract ends, archive, maybe coaching). */
  function retirePlayer(save, id, opts) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id);
    if (!at || (at.pool !== 'players' && at.pool !== 'freeAgents')) return errs({ _: 'Only active players and free agents can retire.' });
    var p = at.p, team = p.teamId;
    if (team && rosterOf(save, team).length <= 5) return errs({ _: teamName(save, team) + ' need at least 5 players.' });
    mod('retirement').retire(save, p, save.calendar.currentDate, { seasonYear: save.calendar.seasonYear, reasons: [] });
    var entry = record(save, { type: 'retirement', text: 'Commissioner retired ' + fullName(p) + '.', playerIds: [id], teamIds: [team],
      changes: [{ key: 'status', label: 'status', before: 'active', after: 'retired', shownBefore: team ? teamName(save, team) : 'free agent', shownAfter: 'retired' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /** Brings a retired player back as a free agent (not a Hall of Famer, not someone who passed away or now coaches). */
  function unretirePlayer(save, id, opts) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id);
    if (!at || at.pool !== 'retiredPlayers') return errs({ _: 'Only retired players can return.' });
    var p = at.p;
    if (p.deceased) return errs({ _: fullName(p) + ' has passed away.' });
    if (save.hallOfFame && save.hallOfFame.members && save.hallOfFame.members[id]) return errs({ _: fullName(p) + ' is in the Hall of Fame.' });
    var items = save.coaches && save.coaches.items, coach = items && Object.keys(items).some(function (k) { var x = items[k]; return x && x.asPlayer && x.asPlayer.playerId === id && x.status !== 'retired'; });
    if (coach) return errs({ _: fullName(p) + ' now coaches.' });
    var age = mod('season').ageOn(p.birthDate, save.calendar.currentDate);
    if (age > LIMITS.age[1]) return errs({ _: fullName(p) + ' is ' + age + '.' });
    var date = save.calendar.currentDate;
    save.retiredPlayers.splice(at.index, 1);
    delete p.retired; delete p.retiredDate; delete p.retirement; delete p.retiring;
    p.teamId = null; p.age = age;
    p.fa = { since: date, fromTeamId: null, fromTeamName: null, source: 'unretired' };
    (save.freeAgents = save.freeAgents || []).push(p);
    if (save.contracts && save.contracts.retired) delete save.contracts.retired[id];
    if (save.hallOfFame && save.hallOfFame.ballot) delete save.hallOfFame.ballot[id];
    mod('free-agency').ensure(save);
    mod('transactions').log(save, { type: 'unretired', key: 'unretired:' + id + ':' + date, date: date, playerIds: [id], fromTeamIds: [], toTeamIds: [] });
    var entry = record(save, { type: 'retirement', text: 'Commissioner brought ' + fullName(p) + ' out of retirement (free agent).', playerIds: [id], teamIds: [],
      changes: [{ key: 'status', label: 'status', before: 'retired', after: 'free agent', shownBefore: 'retired', shownAfter: 'free agent' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /** A family tie between two people in the league's history. type 'parent' (a = parent) or 'sibling' (kind full / half / twin). */
  function addRelative(save, a, b, type, kind, opts) {
    if (!enabled(save)) return refuse();
    var A = find(save, a), B = find(save, b), Fm = mod('family'), S = mod('season');
    if (!A || !B) return errs({ relative: 'Choose a player.' });
    if (a === b) return errs({ relative: 'Choose someone else.' });
    if (type !== 'parent' && type !== 'sibling' && type !== 'child') return errs({ type: 'Choose a relationship.' });
    if (type === 'child') { var t = A; A = B; B = t; type = 'parent'; }
    if (type === 'sibling' && ['full', 'half', 'twin'].indexOf(kind) === -1) return errs({ kind: 'Choose full, half or twin.' });
    if (Fm.related(save, A.id, B.id)) return errs({ relative: fullName(A) + ' and ' + fullName(B) + ' are already related.' });
    var gap = A.birthDate && B.birthDate ? S.daysBetween(A.birthDate, B.birthDate) / 365.25 : null;
    if (type === 'parent' && !(gap >= 15)) return errs({ relative: 'A parent must be at least 15 years older than the child.' });
    if (type === 'sibling' && kind === 'twin' && A.birthDate !== B.birthDate) return errs({ kind: 'Twins share a birth date.' });
    if (type === 'sibling' && gap != null && Math.abs(gap) > 25) return errs({ relative: 'Siblings more than 25 years apart aren’t believable.' });
    var l = Fm.addLink(save, type, A.id, B.id, type === 'sibling' ? kind : null, save.calendar.currentDate, 'commissioner');
    if (!l) return errs({ relative: 'That tie couldn’t be added.' });
    var what = type === 'parent' ? fullName(A) + ' as the parent of ' + fullName(B) : fullName(A) + ' and ' + fullName(B) + ' as ' + (kind === 'twin' ? 'twins' : kind + ' siblings');
    var entry = record(save, { type: 'family', text: 'Commissioner recorded ' + what + '.', playerIds: [A.id, B.id], teamIds: [A.teamId, B.teamId],
      changes: [{ key: 'family', label: 'family', before: null, after: l.id, shownBefore: '—', shownAfter: what }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /* --- player events and discipline -------------------------------------------------- */

  function rostered(save, id, what) {
    var at = locate(save, id);
    if (!at || at.pool !== 'players' || !at.p.teamId) return { error: errs({ _: 'Only rostered players can ' + what + '.' }) };
    return { p: at.p };
  }
  function eventEntry(save, type, text, p, key, before, after, opts) {
    return record(save, { type: type, text: text, playerIds: [p.id], teamIds: [p.teamId || null],
      changes: [{ key: key, label: key, before: before, after: after, shownBefore: before == null ? '—' : String(before), shownAfter: after == null ? '—' : String(after) }], undo: restoreUndo(opts) });
  }
  function seasonStart(save) { return mod('season').windowStart(save.calendar.seasonYear); }
  function hasRequest(p, since) { return !!(p.condition && p.condition.tradeRequestAt && p.condition.tradeRequestAt >= since); }

  /** A suspension of N team games (HDSuspensions.issue: news, availability). */
  function suspendPlayer(save, id, games, reason, opts) {
    if (!enabled(save)) return refuse();
    var S = mod('suspensions'), p = find(save, id);
    var r = S.issue(save, { playerId: id, games: games, reason: reason });
    if (!r.ok) return r;
    var entry = eventEntry(save, 'discipline', 'Commissioner suspended ' + fullName(p) + ' ' + games + (games === 1 ? ' game' : ' games') + ' (' + S.REASONS[reason].label.toLowerCase() + ').',
      p, 'suspension', null, games + (games === 1 ? ' game' : ' games'), opts);
    return { ok: true, entry: entry, item: r.item };
  }
  function liftSuspension(save, id, opts) {
    if (!enabled(save)) return refuse();
    var S = mod('suspensions'), x = S.active(save, id);
    if (!x) return errs({ _: 'No active suspension.' });
    var left = S.remaining(x), p = find(save, id);
    S.lift(save, x.id, save.calendar.currentDate);
    var entry = eventEntry(save, 'discipline', 'Commissioner lifted ' + fullName(p) + '’s suspension (' + left + (left === 1 ? ' game' : ' games') + ' left).', p, 'suspension', left + ' left', 'lifted', opts);
    return { ok: true, entry: entry };
  }

  /** A public trade request this season (morale's own marker: the trade AI, Watch List and profile follow), or its withdrawal. */
  function requestTrade(save, id, opts) {
    if (!enabled(save)) return refuse();
    var r = rostered(save, id, 'request a trade');
    if (r.error) return r.error;
    var p = r.p, date = save.calendar.currentDate;
    if (hasRequest(p, seasonStart(save))) return errs({ _: fullName(p) + ' has already requested a trade this season.' });
    p.condition = p.condition || {};
    p.condition.tradeRequestAt = date;
    var N = mod('news');
    if (N && save.news) N.record(save, { type: 'trade-request', key: p.id + ':' + date, date: date, data: { playerId: p.id } });
    return { ok: true, entry: eventEntry(save, 'event', 'Commissioner had ' + fullName(p) + ' request a trade.', p, 'trade request', 'none', 'requested', opts) };
  }
  function withdrawTradeRequest(save, id, opts) {
    if (!enabled(save)) return refuse();
    var p = find(save, id);
    if (!p || !hasRequest(p, seasonStart(save))) return errs({ _: 'No trade request this season.' });
    delete p.condition.tradeRequestAt;
    return { ok: true, entry: eventEntry(save, 'event', 'Commissioner withdrew ' + fullName(p) + '’s trade request.', p, 'trade request', 'requested', 'none', opts) };
  }

  /** A farewell announcement: this season is the last (the season-end retirement follows). */
  function announceRetirement(save, id, opts) {
    if (!enabled(save)) return refuse();
    var r = rostered(save, id, 'announce a retirement');
    if (r.error) return r.error;
    var Rt = mod('retirement');
    if (Rt.isRetiring(save, r.p)) return errs({ _: fullName(r.p) + ' has already announced this is the final season.' });
    Rt.announceOne(save, r.p, save.calendar.currentDate);
    return { ok: true, entry: eventEntry(save, 'event', 'Commissioner had ' + fullName(r.p) + ' announce retirement at the end of the season.', r.p, 'farewell', 'none', 'final season', opts) };
  }

  /** Pregnancy and maternity leave (HDMaternity: trigger, startLeave, endLeave). */
  function maternityEvent(save, id, action, opts) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id), M = mod('maternity');
    if (!at || (at.pool !== 'players' && at.pool !== 'freeAgents')) return errs({ _: 'Only active players and free agents.' });
    var fn = { announce: 'trigger', leave: 'startLeave', return: 'endLeave' }[action];
    if (!fn) return errs({ _: 'Unknown action.' });
    var r = M[fn](save, at.p, save.calendar.currentDate);
    if (!r.ok) return errs({ _: r.error });
    var text = { announce: 'had ' + fullName(at.p) + ' announce a pregnancy', leave: 'started ' + fullName(at.p) + '’s maternity leave', return: 'cleared ' + fullName(at.p) + ' to return from maternity leave' }[action];
    var shown = { announce: ['—', 'expecting'], leave: ['expecting', 'maternity leave'], return: ['maternity leave', 'returning'] }[action];
    return { ok: true, entry: eventEntry(save, 'event', 'Commissioner ' + text + '.', at.p, 'maternity', shown[0], shown[1], opts) };
  }

  /** A player's death (HDDeaths.die: archived as Deceased, contract ended, memorials). The UI confirms twice. */
  function playerDeath(save, id, opts) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id);
    if (!at || (at.pool !== 'players' && at.pool !== 'freeAgents')) return errs({ _: 'Only active players and free agents.' });
    var p = at.p, team = p.teamId;
    if (team && rosterOf(save, team).length <= 5) return errs({ _: teamName(save, team) + ' need at least 5 players.' });
    var ev = mod('deaths').die(save, 'player', id, save.calendar.currentDate);
    if (!ev) return errs({ _: 'That couldn’t be recorded.' });
    var entry = record(save, { type: 'event', text: 'Commissioner recorded the death of ' + fullName(p) + '.', playerIds: [id], teamIds: [team || null],
      changes: [{ key: 'status', label: 'status', before: 'active', after: 'deceased', shownBefore: team ? teamName(save, team) : 'free agent', shownAfter: 'deceased' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry, event: ev };
  }

  /* --- forced game outcomes ------------------------------------------------------------ */

  var FORCE_MODES = Object.freeze({ home: 'Force Home Team Win', away: 'Force Away Team Win', 'user-win': 'Force User Team Win', 'user-loss': 'Force User Team Loss', clear: 'Clear Forced Outcome' });
  var FORCE_PHASES = { preseason: true, regular: true, 'play-in': true, playoffs: true, finals: true };
  /** The forced outcome of a game (any season), or null. { winnerId, date, salt?, tries?, result? 'forced' | 'natural' } */
  function forcedFor(save, gameId) { var f = save && save.commissioner && save.commissioner.forced; return (f && f[gameId]) || null; }
  /** Can this game take a forced outcome? -> { ok, reason } */
  function canForce(save, g) {
    if (!g) return { ok: false, reason: 'Game not found.' };
    if (g.seasonYear !== save.calendar.seasonYear) return { ok: false, reason: 'Only this season’s games.' };
    if (!FORCE_PHASES[g.phase]) return { ok: false, reason: 'Not a league game.' };
    if (g.status === 'final') return { ok: false, reason: 'Already played: completed games are never changed.' };
    if (g.status === 'canceled') return { ok: false, reason: 'Canceled (never played).' };
    if (g.status === 'in-progress' || (save.gameLog && save.gameLog.live && save.gameLog.live[g.id])) return { ok: false, reason: 'Already under way.' };
    if (g.status !== 'scheduled' && g.status !== 'if-necessary') return { ok: false, reason: 'Not an upcoming game.' };
    return { ok: true };
  }
  function winnerFor(save, g, mode) {
    var u = save.userTeamId, mine = g.awayId === u || g.homeId === u;
    if (mode === 'home') return g.homeId;
    if (mode === 'away') return g.awayId;
    if (mode === 'user-win') return mine ? u : null;
    if (mode === 'user-loss') return mine ? (g.awayId === u ? g.homeId : g.awayId) : null;
    var t = /^team:(.+)$/.exec(mode || '');
    if (t) return t[1] === g.awayId || t[1] === g.homeId ? t[1] : null;
    return null;
  }
  /**
   * Sets (or clears) forced outcomes on upcoming games. -> { ok, applied: [gameId], skipped: [{ id, reason }], entry }
   * The game is still simulated in full by HDEngine: HDGameSim.start plays it from the first
   * natural random stream in which the forced side wins.
   */
  // 'every remaining game against the Y' when one opponent (a playoff series), else 'N games'
  function teamPhrase(save, tid, applied) {
    var opp = {};
    applied.forEach(function (id) { var g = mod('schedule').get(save, id); if (g) opp[g.awayId === tid ? g.homeId : g.awayId] = true; });
    var o = Object.keys(opp);
    return o.length === 1 ? 'every remaining game against the ' + teamName(save, o[0]) : 'these games';
  }
  function forceOutcome(save, gameIds, mode) {
    if (!enabled(save)) return refuse();
    var teamMode = /^team:(.+)$/.exec(mode || '');
    if (!FORCE_MODES[mode] && !(teamMode && (save.teams || []).some(function (t) { return t.id === teamMode[1]; }))) return errs({ mode: 'Choose an outcome.' });
    var S = mod('schedule'), c = ensure(save), applied = [], skipped = [], before = {}, teams = {}, texts = [];
    (gameIds || []).forEach(function (id) {
      var g = S.get(save, id), chk = canForce(save, g);
      if (!chk.ok) { skipped.push({ id: id, reason: chk.reason }); return; }
      var cur = forcedFor(save, id), w = mode === 'clear' ? null : winnerFor(save, g, mode);
      if (mode !== 'clear' && !w) { skipped.push({ id: id, reason: teamMode ? 'That team isn’t playing.' : 'Your team isn’t playing.' }); return; }
      if (mode === 'clear' ? !cur : cur && cur.winnerId === w) { skipped.push({ id: id, reason: mode === 'clear' ? 'No forced outcome.' : 'Already set.' }); return; }
      before[id] = cur ? clone(cur) : null;
      c.forced = c.forced || {};
      if (mode === 'clear') delete c.forced[id];
      else c.forced[id] = { winnerId: w, date: save.calendar.currentDate };
      applied.push(id); teams[g.awayId] = true; teams[g.homeId] = true;
      var lose = w === g.homeId ? g.awayId : g.homeId;
      texts.push(mode === 'clear' ? 'cleared the forced outcome of ' + abbrOf(save, g.awayId) + ' at ' + abbrOf(save, g.homeId) + ' (' + dateText(g.date) + ')'
        : 'forced the ' + teamName(save, w) + ' to beat the ' + teamName(save, lose) + ' (' + dateText(g.date) + ')');
    });
    if (!applied.length) return { ok: false, errors: { _: skipped.length === 1 ? skipped[0].reason : 'None of the selected games can take that outcome.' }, skipped: skipped };
    var text = applied.length === 1 ? 'Commissioner ' + texts[0] + '.'
      : 'Commissioner ' + (mode === 'clear' ? 'cleared forced outcomes in ' : teamMode ? 'forced the ' + teamName(save, teamMode[1]) + ' to win ' + teamPhrase(save, teamMode[1], applied) + ' (' : 'set “' + FORCE_MODES[mode].replace(/^Force /, '') + '” in ') + applied.length + (teamMode ? ' scheduled).' : ' games.');
    var entry = record(save, { type: 'outcome', text: text, playerIds: [], teamIds: Object.keys(teams),
      changes: applied.map(function (id) { var f = forcedFor(save, id); return { key: 'game:' + id, label: id, before: before[id] && before[id].winnerId, after: f ? f.winnerId : null,
        shownBefore: before[id] ? teamName(save, before[id].winnerId) + ' win' : 'natural', shownAfter: f ? teamName(save, f.winnerId) + ' win' : 'natural' }; }),
      undo: { kind: 'forced', before: before } });
    return { ok: true, applied: applied, skipped: skipped, entry: entry };
  }
  function abbrOf(save, id) { var t = (save.teams || []).filter(function (x) { return x.id === id; })[0]; return t ? t.abbreviation : id; }

  /* --- draft lottery and draft (PR5) ----------------------------------------------------------------- */

  // a store kept in save.commissioner (lottery, draftForce): its undo restores the previous value
  function storeUndo(key, before) { return { kind: 'cstore', key: key, before: before === undefined ? null : clone(before) }; }
  function pickName(save, pk) { return abbrOf(save, pk.originalTeamId) + '’s ' + pk.year + ' ' + mod('draft-rules').roundShort(pk.round) + ' round pick'; }
  function prospectName(p) { return p ? fullName(p) : 'a prospect'; }

  /**
   * Can the lottery be rigged now? Once the field is set (the regular season and play-in are over)
   * until the lottery is held. -> { ok, reason, year, teams (pre-lottery order), draws, odds: [[p1..pk]], locks }
   */
  function lotteryInfo(save) {
    var Dr = mod('draft'), D = Dr.currentYear(save), y = Dr.yearRec(save, D), c = save.commissioner || {};
    var out = { ok: false, year: D };
    if (!y) { out.reason = 'No draft class yet.'; return out; }
    if (y.lottery) { out.reason = 'The ' + D + ' lottery has been held: its results are final.'; return out; }
    if (y.status !== 'scheduled') { out.reason = 'There’s no lottery to rig for the ' + D + ' draft.'; return out; }
    var st = Dr.lotteryStatus(save, D);
    if (st.key === 'off' || st.key === 'disabled') { out.reason = st.detail; return out; }
    var f = Dr.lotteryField(save, D);
    if (!f.official || f.teams.length < 2) { out.reason = 'The lottery field isn’t set yet: rigging opens once the regular season and the play-in are over.'; return out; }
    var draws = Dr.drawsFor(save, f);
    out.ok = true; out.teams = f.teams.slice(); out.draws = draws; out.odds = Dr.lotteryOdds(f.weights, draws);
    out.locks = c.lottery && c.lottery.year === D ? clone(c.lottery.locks) : {};
    return out;
  }
  /**
   * Rigs the next lottery: locks = { position (1..lottery teams): teamId }. Locked positions are kept;
   * the rest are drawn with the normal odds when the lottery is held (positions after the draws
   * follow the pre-lottery order). Each team and position once. Replaces an earlier rig.
   */
  function rigLottery(save, locks) {
    if (!enabled(save)) return refuse();
    var info = lotteryInfo(save);
    if (!info.ok) return errs({ _: info.reason });
    var out = {}, seen = {}, keys = Object.keys(locks || {}).filter(function (k) { return locks[k]; });
    for (var i = 0; i < keys.length; i++) {
      var pos = Number(keys[i]), tid = locks[keys[i]];
      if (!isInt(pos) || pos < 1 || pos > info.teams.length) return errs({ _: 'Position ' + keys[i] + ' isn’t a lottery position (1–' + info.teams.length + ').' });
      if (info.teams.indexOf(tid) === -1) return errs({ _: (teamName(save, tid) || 'That team') + ' isn’t in the lottery.' });
      if (seen[tid]) return errs({ _: 'The ' + teamName(save, tid) + ' can only hold one lottery position.' });
      seen[tid] = true; out[pos] = tid;
    }
    var n = Object.keys(out).length;
    if (!n) return errs({ _: 'Choose a team for at least one position (or reset the lottery).' });
    var c = ensure(save), before = c.lottery && c.lottery.year === info.year ? c.lottery : null;
    if (before && JSON.stringify(before.locks) === JSON.stringify(out)) return errs({ _: 'The lottery is already set that way.' });
    c.lottery = { year: info.year, locks: out, date: save.calendar.currentDate };
    var all = n >= info.teams.length - 1, list = Object.keys(out).map(Number).sort(function (a, b) { return a - b; });
    var text = n === 1 && out[1] ? 'Commissioner rigged the ' + info.year + ' draft lottery: the ' + teamName(save, out[1]) + ' get the No. 1 pick.'
      : all ? 'Commissioner set the whole ' + info.year + ' lottery order (' + info.teams.length + ' teams; the ' + teamName(save, out[1] || info.teams[0]) + ' pick first).'
      : 'Commissioner locked ' + n + ' positions in the ' + info.year + ' draft lottery (' + list.slice(0, 3).map(function (k) { return 'No. ' + k + ': ' + abbrOf(save, out[k]); }).join(', ') + (n > 3 ? ', …' : '') + ').';
    var entry = record(save, { type: 'lottery', text: text, teamIds: list.map(function (k) { return out[k]; }),
      changes: list.map(function (k) { var b = before && before.locks[k]; return { key: 'lottery:' + k, label: 'No. ' + k, before: b || null, after: out[k], shownBefore: b ? teamName(save, b) : 'drawn', shownAfter: teamName(save, out[k]) }; }),
      undo: storeUndo('lottery', before) });
    return { ok: true, entry: entry, locks: out };
  }
  /** Back to the natural odds (before the lottery is held). */
  function resetLottery(save) {
    if (!enabled(save)) return refuse();
    var info = lotteryInfo(save), c = ensure(save);
    if (!info.ok) return errs({ _: info.reason });
    if (!c.lottery || c.lottery.year !== info.year) return errs({ _: 'The lottery already uses its natural odds.' });
    var before = c.lottery;
    c.lottery = null;
    var entry = record(save, { type: 'lottery', text: 'Commissioner reset the ' + info.year + ' draft lottery to its natural odds.', teamIds: Object.keys(before.locks).map(function (k) { return before.locks[k]; }),
      changes: [{ key: 'lottery', label: 'lottery', before: 'rigged', after: 'natural', shownBefore: Object.keys(before.locks).length + ' locked', shownAfter: 'natural odds' }], undo: storeUndo('lottery', before) });
    return { ok: true, entry: entry };
  }

  /* draft picks: explicit overrides of ownership and agreements */
  function livePick(save, pickId) {
    var pk = mod('trades').pickById(save, pickId);
    if (!pk) return { error: 'Pick not found.' };
    if (pk.status !== 'active') return { error: 'That pick has been ' + (pk.status === 'used' ? 'used' : 'lost') + '.' };
    return { pick: pk };
  }
  /** Gives a pick to another team (no trade, no Stepien check). Protection terms end if it returns to its original team. */
  function reassignPick(save, pickId, teamId, opts) {
    if (!enabled(save)) return refuse();
    var lp = livePick(save, pickId), pk = lp.pick;
    if (!pk) return errs({ _: lp.error });
    if (!teamName(save, teamId)) return errs({ teamId: 'Choose a team.' });
    if (pk.ownerId === teamId) return errs({ teamId: 'The ' + teamName(save, teamId) + ' already own it.' });
    var from = pk.ownerId, date = save.calendar.currentDate, dropped = false;
    pk.ownerId = teamId;
    if (teamId === pk.originalTeamId && pk.protection && !pk.resolution) { pk.protection = null; dropped = true; }
    if (!Array.isArray(pk.history)) pk.history = [];
    pk.history.push({ date: date, from: from, to: teamId, reason: 'commissioner' });
    // the user makes the user's own picks: a forced selection goes
    var cf = save.commissioner && save.commissioner.draftForce;
    if (teamId === save.userTeamId && cf && cf[pickId]) delete cf[pickId];
    // off the user's trading block when it leaves the user
    if (from === save.userTeamId && save.trades && save.trades.block && Array.isArray(save.trades.block.picks)) save.trades.block.picks = save.trades.block.picks.filter(function (x) { return x !== pickId; });
    var entry = record(save, { type: 'picks', text: 'Commissioner reassigned ' + pickName(save, pk) + ' from the ' + teamName(save, from) + ' to the ' + teamName(save, teamId) + (dropped ? ' (its protection ends)' : '') + '.',
      teamIds: [from, teamId], changes: [{ key: 'pick:' + pickId, label: pickName(save, pk), before: from, after: teamId, shownBefore: teamName(save, from), shownAfter: teamName(save, teamId) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  /** Lifts a pick's protection terms (before they resolve): the pick conveys wherever it lands. */
  function removeProtection(save, pickId, opts) {
    if (!enabled(save)) return refuse();
    var lp = livePick(save, pickId), pk = lp.pick;
    if (!pk) return errs({ _: lp.error });
    var P = mod('pick-protections');
    if (!P.normalize(pk.protection) || pk.resolution) return errs({ _: pk.resolution ? 'Its protection has already been resolved.' : 'That pick isn’t protected.' });
    var was = P.short(pk.protection);
    pk.protection = null;
    var entry = record(save, { type: 'picks', text: 'Commissioner removed the ' + was.toLowerCase() + ' terms from ' + pickName(save, pk) + ' (held by the ' + teamName(save, pk.ownerId) + ').',
      teamIds: [pk.ownerId, pk.originalTeamId], changes: [{ key: 'protection:' + pickId, label: pickName(save, pk), before: was, after: null, shownBefore: was, shownAfter: 'Unprotected' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  /** Cancels an active pick swap: both picks stay with their owners. */
  function voidSwap(save, swapId, opts) {
    if (!enabled(save)) return refuse();
    var T = mod('trades'), book = save.draftPicks && save.draftPicks.swaps, x = book && book[swapId];
    if (!x || x.status !== 'active') return errs({ _: 'No active swap to void.' });
    var f = T.pickById(save, x.favored), j = T.pickById(save, x.subject);
    x.status = 'void'; x.result = { date: save.calendar.currentDate, reason: 'commissioner' };
    var holder = f ? f.ownerId : null, grantor = j ? j.ownerId : null;
    var entry = record(save, { type: 'picks', text: 'Commissioner voided the ' + x.year + ' ' + mod('draft-rules').roundShort(x.round) + ' round pick swap between the ' + (teamName(save, holder) || 'holder') + ' and the ' + (teamName(save, grantor) || 'other team') + '.',
      teamIds: [holder, grantor], changes: [{ key: 'swap:' + swapId, label: 'pick swap', before: 'active', after: 'void', shownBefore: 'active', shownAfter: 'void' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /* the draft */
  function classPick(save, pickId) {
    var Dr = mod('draft'), D = Dr.currentYear(save), y = Dr.yearRec(save, D), lp = livePick(save, pickId), pk = lp.pick;
    if (!y || !(y.status === 'scheduled' || y.status === 'in-progress')) return { error: 'There’s no draft to set picks for.' };
    if (!pk) return { error: lp.error };
    if (pk.year !== D) return { error: 'Only picks in the ' + D + ' draft.' };
    return { pick: pk, year: D, rec: y };
  }
  /** Makes an AI team take a prospect with a pick of the current draft (applied when that pick is made automatically). playerId null clears. */
  function forcePick(save, pickId, playerId) {
    if (!enabled(save)) return refuse();
    var cp = classPick(save, pickId), pk = cp.pick, c = ensure(save);
    if (!pk) return errs({ _: cp.error });
    var map = c.draftForce || {}, before = clone(map), was = map[pickId] || null;
    if (!playerId) {
      if (!was) return errs({ _: 'No selection is forced for that pick.' });
      delete map[pickId];
    } else {
      if (Ctl().human(save, pk.ownerId)) return errs({ _: 'That’s your pick: make it yourself in the Draft Room.' });
      var p = mod('draft').prospectById(save, playerId);
      if (!p || !p.prospect || p.prospect.year !== cp.year) return errs({ _: 'Choose a prospect from the ' + cp.year + ' class.' });
      if (was === playerId) return errs({ _: 'Already set.' });
      var other = Object.keys(map).filter(function (k) { return k !== pickId && map[k] === playerId && (mod('trades').pickById(save, k) || {}).status === 'active'; })[0];
      if (other) return errs({ _: prospectName(p) + ' is already forced at ' + pickName(save, mod('trades').pickById(save, other)) + '.' });
      map[pickId] = playerId;
    }
    c.draftForce = map;
    var pp = playerId ? mod('draft').prospectById(save, playerId) : mod('draft').prospectById(save, was);
    var text = playerId ? 'Commissioner set the ' + teamName(save, pk.ownerId) + ' to select ' + prospectName(pp) + ' with ' + pickName(save, pk) + '.'
      : 'Commissioner cleared the forced selection (' + prospectName(pp) + ') for ' + pickName(save, pk) + '.';
    var entry = record(save, { type: 'draft', text: text, playerIds: [playerId || was], teamIds: [pk.ownerId],
      changes: [{ key: 'force:' + pickId, label: pickName(save, pk), before: was, after: playerId || null, shownBefore: was ? prospectName(mod('draft').prospectById(save, was)) : 'AI choice', shownAfter: playerId ? prospectName(pp) : 'AI choice' }],
      undo: storeUndo('draftForce', before) });
    return { ok: true, entry: entry };
  }
  /** The commissioner makes the pick on the clock (any team), recorded like any selection. */
  function draftPick(save, playerId, opts) {
    if (!enabled(save)) return refuse();
    var Dr = mod('draft'), cur = Dr.current(save);
    if (!cur) return errs({ _: 'No pick is on the clock.' });
    var p = Dr.prospectById(save, playerId), r = Dr.select(save, playerId, { commissioner: true });
    if (!r.ok) return errs({ _: r.reason === 'unavailable' ? 'That prospect isn’t available.' : 'The pick couldn’t be made (' + r.reason + ').' });
    var entry = record(save, { type: 'draft', text: 'Commissioner made the No. ' + cur.overall + ' pick for the ' + teamName(save, cur.ownerId) + ': ' + prospectName(p) + '.', playerIds: [playerId], teamIds: [cur.ownerId],
      changes: [{ key: 'pick:' + cur.pickId, label: 'No. ' + cur.overall, before: null, after: playerId, shownBefore: 'on the clock', shownAfter: prospectName(p) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry, selection: r.selection };
  }
  // a prospect is gone: off watch lists and forced picks
  function dropProspectRefs(save, ids) {
    var W = mod('watchlist'), c = save.commissioner;
    ids.forEach(function (id) { if (W && save.watchlist) W.remove(save, 'player', id); });
    if (c && c.draftForce) Object.keys(c.draftForce).forEach(function (k) { if (ids.indexOf(c.draftForce[k]) !== -1) delete c.draftForce[k]; });
  }
  /** Removes a prospect not yet drafted from the current class (the record is deleted). */
  function removeProspect(save, id, opts) {
    if (!enabled(save)) return refuse();
    var r = mod('draft').removeProspect(save, id);
    if (!r.ok) return errs({ _: r.reason });
    dropProspectRefs(save, [id]);
    var entry = record(save, { type: 'draft', text: 'Commissioner removed ' + prospectName(r.player) + ' from the ' + r.year + ' draft class.', playerIds: [id],
      changes: [{ key: 'class', label: r.year + ' class', before: id, after: null, shownBefore: prospectName(r.player), shownAfter: 'removed' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  /** A new class for a draft that hasn't started. */
  function regenerateClass(save, opts) {
    if (!enabled(save)) return refuse();
    var r = mod('draft').regenerateClass(save);
    if (!r.ok) return errs({ _: r.reason });
    dropProspectRefs(save, r.removed);
    var n = mod('draft').yearRec(save, r.year).ids.length;
    var entry = record(save, { type: 'draft', text: 'Commissioner regenerated the ' + r.year + ' draft class (' + n + ' new prospects replace ' + r.removed.length + ').',
      changes: [{ key: 'class', label: r.year + ' class', before: r.removed.length, after: n, shownBefore: r.removed.length + ' prospects', shownAfter: n + ' new prospects' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  function dateText(d) { var S = mod('season'); return S && S.formatDate ? S.formatDate(d, 'medium') : d; }

  /** After the UI restored an entry's recovery point: the restored save keeps the entry (marked undone) and the undo. */
  function afterRestore(save, e) {
    var c = ensure(save);
    if (c.log.some(function (x) { return x.id === e.id; })) return { ok: false };
    var copy = clone(e);
    copy.undone = { date: save.calendar.currentDate };
    c.log.push(copy);
    c.seq = Math.max(c.seq, e.seq);
    var entry = record(save, { type: 'undo', text: 'Commissioner undid: ' + e.text.replace(/^Commissioner /, '').replace(/\.$/, '') + '.', playerIds: e.playerIds, teamIds: e.teamIds, changes: [] });
    return { ok: true, entry: entry };
  }

  /* --- trades and free agency (PR6) --------------------------------------------------- */

  var OVERRIDE_WORDS = { window: 'the trade window', salary: 'salary rules', roster: 'roster limits', contracts: 'contract restrictions', picks: 'pick rules', untouchable: 'untouchable status' };
  function assetLabel(save, a) {
    if (a.kind === 'player') { var p = find(save, a.id); return p ? fullName(p) : 'a player'; }
    var pk = mod('trades').pickById(save, a.id);
    return pk ? pickName(save, pk) : 'a pick';
  }
  /** "X and Y to the CHI; Z to the BOS" */
  function dealText(save, deal) {
    return deal.teams.map(function (tid) {
      var got = deal.assets.filter(function (a) { return a.to === tid; }).map(function (a) { return assetLabel(save, a); });
      if (!got.length) return null;
      var list = got.length > 1 ? got.slice(0, -1).join(', ') + ' and ' + got[got.length - 1] : got[0];
      return list + ' to ' + abbrOf(save, tid);
    }).filter(Boolean).join('; ');
  }
  function cleanOverride(o) {
    var out = {};
    Object.keys(OVERRIDE_WORDS).forEach(function (k) { if (o && o[k]) out[k] = true; });
    return out;
  }
  function cleanDeal(deal) {
    var teams = deal && Array.isArray(deal.teams) ? deal.teams.slice(0, 2) : [];
    var assets = (deal && Array.isArray(deal.assets) ? deal.assets : []).filter(function (a) { return a && (a.kind === 'player' || a.kind === 'pick') && typeof a.id === 'string'; })
      .map(function (a) { return { kind: a.kind, id: a.id, from: a.from, to: a.to }; });
    return { teams: teams, assets: assets };
  }
  /**
   * A commissioner trade's legality with the chosen overrides (the Force Trade dialog's live check).
   * Acceptance is never asked: a forced trade ignores both teams' willingness. Restrictions are lifted
   * only group by group (override { window, salary, roster, contracts, picks, untouchable }); ownership,
   * duplicates, protections and swaps always hold. -> trades.validate's result (+ untouchable errors)
   */
  function tradeCheck(save, deal, override) {
    var T = mod('trades'), d = cleanDeal(deal), ov = cleanOverride(override);
    var v = T.validate(save, d, null, { override: ov });
    var user = save.userTeamId, unt = (save.trades && save.trades.untouchable) || [];
    d.assets.forEach(function (a) {
      if (a.kind !== 'player' || a.from !== user || unt.indexOf(a.id) === -1) return;
      var e = { code: 'untouchable', text: assetLabel(save, a) + ' is marked untouchable on your roster.', teamId: user, assetId: a.id };
      if (ov.untouchable) v.overridden.push(e); else { v.errors.push(e); v.ok = false; }
    });
    return v;
  }
  function liftedWords(v) {
    var groups = {}, T = mod('trades');
    (v.overridden || []).forEach(function (e) {
      if (e.code === 'untouchable') { groups.untouchable = true; return; }
      Object.keys(T.OVERRIDES).forEach(function (k) { if (T.OVERRIDES[k].indexOf(e.code) !== -1) groups[k] = true; });
    });
    return Object.keys(OVERRIDE_WORDS).filter(function (k) { return groups[k]; }).map(function (k) { return OVERRIDE_WORDS[k]; });
  }
  /** Executes a trade between any two teams as built: deal { teams: [a, b], assets: [{ kind, id, from, to }] }. */
  function forceTrade(save, deal, override, opts) {
    if (!enabled(save)) return refuse();
    var d = cleanDeal(deal), v = tradeCheck(save, d, override);
    if (!v.ok) return { ok: false, errors: { _: v.errors[0].text }, check: v };
    var moves = d.assets.map(function (a) { return { a: a, label: assetLabel(save, a) }; }), text = dealText(save, d);
    var r = mod('trades').execute(save, d, { source: 'commissioner', override: cleanOverride(override) });
    if (!r.completed) return errs({ _: r.message || 'The trade couldn’t be completed.' });
    var lifted = liftedWords(v);
    var entry = record(save, { type: 'trades', text: 'Commissioner forced a trade between the ' + teamName(save, d.teams[0]) + ' and the ' + teamName(save, d.teams[1]) + ': ' + text + (lifted.length ? ' (overriding ' + lifted.join(', ') + ')' : '') + '.',
      playerIds: d.assets.filter(function (a) { return a.kind === 'player'; }).map(function (a) { return a.id; }), teamIds: d.teams.slice(),
      changes: moves.map(function (m) { return { key: m.a.kind + ':' + m.a.id, label: m.label, before: m.a.from, after: m.a.to, shownBefore: teamName(save, m.a.from), shownAfter: teamName(save, m.a.to) }; }),
      undo: restoreUndo(opts) });
    return { ok: true, entry: entry, transaction: r.transaction };
  }

  /* Require Commissioner Trade Approval */
  function setTradeApproval(save, on) {
    if (!enabled(save)) return refuse();
    var c = ensure(save), was = !!c.tradeApproval;
    if (was === !!on) return errs({ _: 'Already ' + (on ? 'on' : 'off') + '.' });
    var undoRec = storeUndo('tradeApproval', c.tradeApproval);
    c.tradeApproval = !!on;
    var entry = record(save, { type: 'trades', text: on ? 'Commissioner turned on trade approval: AI-to-AI trades now wait for review.' : 'Commissioner turned off trade approval: AI-to-AI trades go through on their own again.',
      changes: [{ key: 'tradeApproval', label: 'trade approval', before: was, after: !!on, shownBefore: was ? 'on' : 'off', shownAfter: on ? 'on' : 'off' }], undo: undoRec });
    return { ok: true, entry: entry };
  }
  /** The approval queue, newest first: [{ item, deal, text, check }] (check: legality today, window excepted). */
  function tradeQueue(save, opts) {
    var T = mod('trades'), q = (save.commissioner && save.commissioner.trades) || [], C = null;
    return q.slice().reverse().filter(function (it) { return !(opts && opts.pending) || it.status === 'pending'; }).map(function (it) {
      var deal = T.reviewDeal(it);
      return { item: it, deal: deal, text: dealText(save, deal), check: it.status === 'pending' ? T.reviewCheck(save, it, C || (C = T.context(save))) : null };
    });
  }
  /** action 'approve' (the trade executes now) | 'veto' (it never happens; no news). */
  function reviewTrade(save, id, action, opts) {
    if (!enabled(save)) return refuse();
    var T = mod('trades'), c = ensure(save), q = c.trades || [], it = q.filter(function (x) { return x.id === id; })[0];
    if (!it || it.status !== 'pending') return errs({ _: 'That trade is no longer waiting for review.' });
    var deal = T.reviewDeal(it), text = dealText(save, deal), between = 'the ' + teamName(save, it.teams[0]) + ' and the ' + teamName(save, it.teams[1]), date = save.calendar.currentDate;
    var base = { playerIds: deal.assets.filter(function (a) { return a.kind === 'player'; }).map(function (a) { return a.id; }), teamIds: it.teams.slice() };
    if (action === 'veto') {
      var undoRec = storeUndo('trades', q);
      it.status = 'vetoed'; it.resolved = date;
      return { ok: true, entry: record(save, Object.assign(base, { type: 'trades', text: 'Commissioner vetoed a proposed trade between ' + between + ' (' + text + ').',
        changes: [{ key: 'review:' + id, label: 'proposed trade', before: 'pending', after: 'vetoed', shownBefore: 'pending', shownAfter: 'vetoed' }], undo: undoRec })) };
    }
    if (action !== 'approve') return errs({ _: 'Approve or veto.' });
    var v = T.reviewCheck(save, it);
    if (!v.ok) { it.status = 'invalid'; it.resolved = date; return errs({ _: 'This trade is no longer valid: ' + v.errors[0].text }); }
    var r = T.execute(save, deal, { source: 'cpu', override: { window: true } });
    if (!r.completed) return errs({ _: r.message || 'The trade couldn’t be completed.' });
    it.status = 'approved'; it.resolved = date; it.txId = r.transaction && r.transaction.id;
    return { ok: true, transaction: r.transaction, entry: record(save, Object.assign(base, { type: 'trades', text: 'Commissioner approved a trade between ' + between + ' (' + text + ').',
      changes: [{ key: 'review:' + id, label: 'proposed trade', before: 'pending', after: 'approved', shownBefore: 'pending', shownAfter: 'approved' }], undo: restoreUndo(opts) })) };
  }

  /** Sets (or replaces) the protection terms on a pick another team holds, before they resolve. spec null = remove. */
  function setProtection(save, pickId, spec, opts) {
    if (spec == null) return removeProtection(save, pickId, opts);
    if (!enabled(save)) return refuse();
    var lp = livePick(save, pickId), pk = lp.pick, P = mod('pick-protections'), T = mod('trades');
    if (!pk) return errs({ _: lp.error });
    if (pk.ownerId === pk.originalTeamId) return errs({ _: 'A pick its original team holds can’t carry protection.' });
    if (pk.resolution) return errs({ _: 'Its protection has already been resolved.' });
    if (T.swapOf(save, pickId)) return errs({ _: 'It’s part of a pick swap, so it can’t be protected.' });
    var y = mod('draft').yearRec(save, pk.year);
    if (y && (y.protectionsSettled || y.order)) return errs({ _: 'The ' + pk.year + ' draft order is official: protections have been settled.' });
    var bad = P.validate(spec, { round: pk.round, teams: (save.teams || []).length });
    if (bad) return errs({ _: bad });
    var norm = P.normalize(spec);
    if (norm.kind === 'lottery' && !mod('draft-rules').lotteryOn(save.league.rules)) return errs({ _: 'Lottery protection needs a draft lottery (League Rules › Draft & Lottery).' });
    var cur = P.normalize(pk.protection);
    if (cur && P.label(cur) === P.label(norm)) return errs({ _: 'Already set that way.' });
    var was = cur ? P.label(cur) : 'Unprotected', now = P.label(norm);
    pk.protection = Object.assign({}, norm, { agreed: save.calendar.currentDate, commissioner: true });
    var entry = record(save, { type: 'picks', text: 'Commissioner set ' + pickName(save, pk) + ' (held by the ' + teamName(save, pk.ownerId) + ') to ' + now.charAt(0).toLowerCase() + now.slice(1) + '.',
      teamIds: [pk.ownerId, pk.originalTeamId], changes: [{ key: 'protection:' + pickId, label: pickName(save, pk), before: was, after: now, shownBefore: was, shownAfter: now }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /* dead money (scripts/contracts.js: c.dead [{ seasonYear, teamId, amount }] is the cap charge; y.payable the cash owed) */
  function deadMoney(save, teamId) {
    var Y = save.calendar.seasonYear, all = (save.contracts && save.contracts.contracts) || {}, out = [];
    Object.keys(all).forEach(function (cid) {
      var c = all[cid];
      if (c.status !== 'waived' && c.status !== 'bought-out') return;
      (c.dead || []).forEach(function (d) {
        if (d.seasonYear < Y || (teamId && d.teamId !== teamId)) return;
        var y = (c.years || []).filter(function (x) { return x.seasonYear === d.seasonYear; })[0], p = find(save, c.playerId);
        out.push({ contractId: cid, playerId: c.playerId, name: p ? fullName(p) : '—', teamId: d.teamId, seasonYear: d.seasonYear, amount: d.amount,
          min: y ? (y.paid || 0) : 0, max: y ? Math.max(y.salary, d.amount) : d.amount, status: c.status });
      });
    });
    return out.sort(function (a, b) { return a.seasonYear - b.seasonYear || b.amount - a.amount; });
  }
  /** New dead-money amount for one season (cap charge and cash owed together): at least what was already paid, at most that season's salary; 0 removes it. */
  function editDeadMoney(save, contractId, seasonYear, amount, opts) {
    if (!enabled(save)) return refuse();
    var row = deadMoney(save).filter(function (x) { return x.contractId === contractId && x.seasonYear === seasonYear; })[0];
    if (!row) return errs({ _: 'No dead money for that season.' });
    if (!isInt(amount) || amount < row.min || amount > row.max) return errs({ amount: 'Between ' + money(row.min) + (row.min ? ' (already paid)' : '') + ' and ' + money(row.max) + '.' });
    if (amount === row.amount) return errs({ amount: 'That’s the current amount.' });
    var c = save.contracts.contracts[contractId], d = c.dead.filter(function (x) { return x.seasonYear === seasonYear && x.teamId === row.teamId; })[0];
    var y = c.years.filter(function (x) { return x.seasonYear === seasonYear; })[0];
    if (amount === 0) c.dead = c.dead.filter(function (x) { return x !== d; }); else d.amount = amount;
    if (y) y.payable = amount;
    var lab = mod('season').label(seasonYear);
    var entry = record(save, { type: 'contract', text: 'Commissioner ' + (amount === 0 ? 'removed the ' + lab + ' dead money the ' + teamName(save, row.teamId) + ' owe ' + row.name + ' (' + money(row.amount) + ')' : 'changed the ' + lab + ' dead money the ' + teamName(save, row.teamId) + ' owe ' + row.name + ' from ' + money(row.amount) + ' to ' + money(amount)) + '.',
      playerIds: [row.playerId], teamIds: [row.teamId], changes: [{ key: 'dead.' + contractId + '.' + seasonYear, label: lab + ' dead money', before: row.amount, after: amount, shownBefore: money(row.amount), shownAfter: money(amount) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /** Grants a hardship exception: `spots` extra roster spots for hardship 10-day deals through `days` days (regular season). */
  function grantHardship(save, teamId, spots, days, opts) {
    if (!enabled(save)) return refuse();
    var FA = mod('free-agency'), R = FA.hardshipRules(save), date = save.calendar.currentDate, errors = {};
    if (!R.on) return errs({ _: 'Hardship exceptions are off (League Rules › Financial Rules; they also need 10-day contracts).' });
    if (save.calendar.phase !== 'regular-season') return errs({ _: 'Hardship exceptions are for the regular season.' });
    if (!(save.teams || []).some(function (t) { return t.id === teamId; })) errors.teamId = 'Choose a team.';
    if (!isInt(spots) || spots < 1 || spots > R.maxSpots) errors.spots = '1–' + R.maxSpots + ' spots.';
    if (!isInt(days) || days < 1 || days > 60) errors.days = '1–60 days.';
    if (Object.keys(errors).length) return errs(errors);
    var until = mod('season').addDays(date, days), st = FA.hardshipStatus(save, teamId, date), a = st.approval;
    if (a) { a.spots = Math.max(a.spots, spots); a.commissioner = true; a.until = a.until && mod('season').compareDates(a.until, until) > 0 ? a.until : until; }
    else {
      var H = save.hardship = save.hardship || { version: 1, teams: {} }, list = H.teams[teamId] = H.teams[teamId] || [];
      a = { id: 'hs-' + teamId + '-' + date + '-cm', date: date, seasonYear: save.calendar.seasonYear, players: [], spots: spots, signings: [], ended: null, commissioner: true, until: until };
      list.push(a);
      mod('transactions').log(save, { type: 'hardship-approved', key: 'hardship:' + a.id, date: date, toTeamIds: [teamId], meta: { spots: a.spots, players: [], maternity: [] } });
    }
    var entry = record(save, { type: 'roster', text: 'Commissioner granted the ' + teamName(save, teamId) + ' a hardship exception: +' + a.spots + ' roster spot' + (a.spots > 1 ? 's' : '') + ' for hardship 10-day deals through ' + mod('season').formatDate(a.until, 'long') + '.',
      teamIds: [teamId], changes: [{ key: 'hardship.' + teamId, label: 'hardship spots', before: st.spots || 0, after: a.spots, shownBefore: String(st.spots || 0), shownAfter: String(a.spots) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry, approval: a };
  }

  /* --- teams and staff (PR7) ----------------------------------------------------------
     Identity (name, abbreviation, colors, logos, arena) is edited for any team in Team
     Management (HDDynasty.updateTeam), as before. Commissioner Mode adds: */
  // 'the Boston Ironsides’' / 'the Utah Jazz’s'
  function possessive(name) { return 'the ' + name + (/s$/.test(name) ? '’' : '’s'); }
  function capFirst(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function seasonLabelOf(Y) { var S = mod('season'); return S && S.label ? S.label(Y) : String(Y); }
  function editable(save, id) { return mod('dynasty').editableTeams(save).filter(function (t) { return t.id === id; })[0] || null; }
  var STRUCT = ['city', 'population', 'division'];   // HDDynasty TEAM_STRUCTURE_FIELDS (conference follows the division)

  function teamPlans(save) { return (save.commissioner && save.commissioner.teamPlans) || {}; }
  function divisionLabel(save, id) {
    var d = (save.league.divisions || []).filter(function (x) { return x.id === id; })[0];
    return d && d.name ? d.name : id;
  }
  function conferenceLabel(save, id) { var c = (save.league.conferences || []).filter(function (x) { return x.id === id; })[0]; return c && c.name ? c.name : id; }
  function planWords(save, before, plan) {
    var out = [];
    if (plan.city !== before.city) out.push('relocation to ' + plan.city);
    if (plan.division !== before.division) out.push((plan.division ? 'move to the ' + divisionLabel(save, plan.division) : 'play with no division') + (plan.conference !== before.conference ? ' (' + conferenceLabel(save, plan.conference) + ')' : ''));
    if (plan.population !== before.population) out.push('market population ' + before.population.toLocaleString('en-US') + ' → ' + plan.population.toLocaleString('en-US'));
    return out;
  }
  // next season's league with every held plan applied (and `extra`): schedule errors, or []
  function planScheduleErrors(save, extra) {
    var D = mod('dynasty'), Sc = mod('schedule'), x = clone(save), all = Object.assign({}, teamPlans(save), extra || {}), bad = null;
    Object.keys(all).forEach(function (tid) {
      if (bad) return;
      var cur = editable(x, tid); if (!cur) return;
      var r = D.updateTeam(x, Object.assign(cur, { city: all[tid].city, population: all[tid].population, division: all[tid].division, conference: all[tid].conference }), { ignoreLocks: true, noSchedule: true });
      if (!r.ok) bad = r.errors;
    });
    if (bad) return [bad[Object.keys(bad)[0]]];
    var rules = D.nextSeasonRules ? D.nextSeasonRules(x) : x.league.rules;
    return Sc && Sc.validateConfig ? Sc.validateConfig(x.teams, rules, x.calendar.seasonYear + 1) : [];
  }

  /**
   * Save a team from Team Management. Outside a season that has started this is HDDynasty.updateTeam.
   * Once it has started, city / population / division changes (they would invalidate the schedule) are
   * held for the next season (applyTeamPlans, at the rollover) and the rest saves now.
   * -> { ok, errors?, changed, regenerated, planned?, entry? }
   */
  function saveTeam(save, input, opts) {
    if (!enabled(save)) return refuse();
    var D = mod('dynasty'), before = editable(save, input && input.id);
    if (!before) return errs({ name: 'That team isn’t in this league.' });
    var locks = D.teamEditLocks(save), held = STRUCT.some(function (k) { return locks[k] && input[k] !== before[k]; });
    if (!held) return D.updateTeam(save, input);
    // validate the whole change on a scratch copy, as it will be next season
    var probe = clone(save), pr = D.updateTeam(probe, input, { ignoreLocks: true, noSchedule: true });
    if (!pr.ok) return { ok: false, errors: pr.errors, changed: [] };
    var nt = teamOf(probe, before.id);
    var plan = { city: nt.city, population: nt.population, division: nt.division, conference: nt.conference, date: save.calendar.currentDate };
    var extra = {}; extra[before.id] = plan;
    var se = planScheduleErrors(save, extra);
    if (se.length) return { ok: false, errors: { division: 'Next season couldn’t be scheduled with this change: ' + se[0] }, changed: [] };
    var now = Object.assign({}, input, { city: before.city, population: before.population, division: before.division, conference: before.conference });
    var res = D.updateTeam(save, now);
    if (!res.ok) return res;
    var c = ensure(save), prev = c.teamPlans && c.teamPlans[before.id];
    (c.teamPlans = c.teamPlans || {})[before.id] = plan;
    var words = planWords(save, before, plan), Y = save.calendar.seasonYear + 1;
    var entry = record(save, { type: 'teams', text: 'Commissioner scheduled ' + possessive(teamName(save, before.id)) + ' ' + words.join(', ') + ' for the ' + seasonLabelOf(Y) + ' season.',
      teamIds: [before.id], changes: STRUCT.filter(function (k) { return plan[k] !== before[k]; }).map(function (k) {
        return { key: 'plan.' + k, label: k === 'population' ? 'market population' : k, before: prev ? prev[k] : before[k], after: plan[k], shownBefore: String(before[k]), shownAfter: String(plan[k]) + ' (' + seasonLabelOf(Y) + ')' };
      }), undo: restoreUndo(opts) });
    return { ok: true, changed: res.changed, regenerated: false, planned: plan, entry: entry };
  }
  function cancelTeamPlan(save, teamId) {
    if (!enabled(save)) return refuse();
    var c = ensure(save), plan = c.teamPlans && c.teamPlans[teamId];
    if (!plan) return errs({ _: 'Nothing is planned for that team.' });
    var before = clone(c.teamPlans), cur = editable(save, teamId);
    delete c.teamPlans[teamId];
    if (!Object.keys(c.teamPlans).length) delete c.teamPlans;
    var entry = record(save, { type: 'teams', text: 'Commissioner canceled ' + possessive(teamName(save, teamId)) + ' planned ' + planWords(save, cur, plan).join(', ') + '.',
      teamIds: [teamId], changes: [{ key: 'plan', label: 'planned change', before: plan.city, after: null, shownBefore: plan.city, shownAfter: '—' }], undo: storeUndo('teamPlans', before) });
    return { ok: true, entry: entry };
  }
  /** At the season rollover (HDGameSim.startNextSeason, after the calendar moves, before the schedule). */
  function applyTeamPlans(save, Y) {
    var c = save.commissioner, plans = c && c.teamPlans;
    if (!plans || !Object.keys(plans).length) return [];
    var D = mod('dynasty'), out = [];
    Object.keys(plans).forEach(function (tid) {
      var plan = plans[tid], cur = editable(save, tid);
      if (!cur) return;
      var probe = clone(save), input = Object.assign({}, cur, { city: plan.city, population: plan.population, division: plan.division, conference: plan.conference });
      var r = D.updateTeam(probe, input, { ignoreLocks: true, noSchedule: true }), se = [];
      if (r.ok) { var Sc = mod('schedule'), rules = D.nextSeasonRules ? D.nextSeasonRules(probe) : probe.league.rules; se = Sc && Sc.validateConfig ? Sc.validateConfig(probe.teams, rules, Y) : []; }
      var words = planWords(save, cur, plan), was = teamName(save, tid);
      if (r.ok && !se.length) {
        D.updateTeam(save, input, { ignoreLocks: true, noSchedule: true });
        out.push(record(save, { type: 'teams', text: capFirst(possessive(was)) + ' planned ' + words.join(', ') + ' took effect for the ' + seasonLabelOf(Y) + ' season.', teamIds: [tid], changes: [] }));
      } else {
        out.push(record(save, { type: 'teams', text: capFirst(possessive(teamName(save, tid))) + ' planned ' + words.join(', ') + ' couldn’t take effect (' + (r.ok ? se[0] : r.errors[Object.keys(r.errors)[0]]) + ').', teamIds: [tid], changes: [] }));
      }
    });
    delete c.teamPlans;
    return out;
  }

  // cash: moved through the season ledger ('League adjustments'), so the books still balance
  function setCash(save, teamId, amount, opts) {
    if (!enabled(save)) return refuse();
    var FF = mod('franchise-finance'), rec = save.finances && save.finances.teams && save.finances.teams[teamId];
    if (!teamOf(save, teamId) || !rec) return errs({ _: 'That team has no finances on record.' });
    if (!isInt(amount) || amount < -2e9 || amount > 5e9) return errs({ cash: 'Enter an amount between −$2,000M and $5,000M.' });
    var before = rec.cash, delta = amount - before;
    if (!delta) return errs({ cash: 'Already that amount.' });
    if (!FF.adjustCash(save, teamId, delta)) return errs({ _: 'The ledger couldn’t record it.' });
    var entry = record(save, { type: 'teams', text: 'Commissioner changed ' + possessive(teamName(save, teamId)) + ' cash from ' + money(before) + ' to ' + money(amount) + '.',
      teamIds: [teamId], changes: [{ key: 'cash', label: 'cash', before: before, after: amount, shownBefore: money(before), shownAfter: money(amount) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  function setHype(save, teamId, value, opts) {
    if (!enabled(save)) return refuse();
    var rec = save.finances && save.finances.teams && save.finances.teams[teamId];
    if (!teamOf(save, teamId) || !rec) return errs({ _: 'That team has no finances on record.' });
    if (typeof value !== 'number' || !isFinite(value) || value < 0 || value > 100) return errs({ hype: '0–100.' });
    var v = Math.round(value * 10) / 10, before = rec.hype;
    if (v === before) return errs({ hype: 'Already that level.' });
    rec.hype = v;
    var entry = record(save, { type: 'teams', text: 'Commissioner changed ' + possessive(teamName(save, teamId)) + ' fan hype from ' + before + ' to ' + v + '.',
      teamIds: [teamId], changes: [{ key: 'hype', label: 'fan hype', before: before, after: v, shownBefore: String(before), shownAfter: String(v) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  // chemistry: the captain, and a locker-room mood every player on the roster feels (morale events)
  function setCaptain(save, teamId, playerId, opts) {
    if (!enabled(save)) return refuse();
    var M = mod('morale'); M.ensure(save);
    var p = (save.players || []).filter(function (x) { return x.id === playerId; })[0], prev = save.morale.captains[teamId];
    if (!p || p.teamId !== teamId) return errs({ captain: 'Choose a player on the team.' });
    if (prev === playerId) return errs({ captain: 'Already the captain.' });
    M.setCaptain(save, teamId, playerId);
    var old = prev ? find(save, prev) : null;
    var entry = record(save, { type: 'teams', text: 'Commissioner named ' + fullName(p) + ' captain of the ' + teamName(save, teamId) + (old ? ' (was ' + fullName(old) + ')' : '') + '.',
      playerIds: [playerId].concat(prev ? [prev] : []), teamIds: [teamId], changes: [{ key: 'captain', label: 'captain', before: prev || null, after: playerId, shownBefore: old ? fullName(old) : '—', shownAfter: fullName(p) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  var MOOD = { delta: [-20, 20], days: [1, 60] };
  function teamMood(save, teamId, delta, days, opts) {
    if (!enabled(save)) return refuse();
    var errors = {};
    if (!teamOf(save, teamId)) errors._ = 'Choose a team.';
    if (!isInt(delta) || !delta || delta < MOOD.delta[0] || delta > MOOD.delta[1]) errors.delta = MOOD.delta[0] + ' to +' + MOOD.delta[1] + ', not 0.';
    if (!isInt(days) || days < MOOD.days[0] || days > MOOD.days[1]) errors.days = MOOD.days[0] + '–' + MOOD.days[1] + ' days.';
    if (Object.keys(errors).length) return errs(errors);
    var M = mod('morale'), date = save.calendar.currentDate, until = mod('season').addDays(date, days), c = ensure(save);
    var roster = save.players.filter(function (p) { return p.teamId === teamId; });
    if (!roster.length) return errs({ _: 'The roster is empty.' });
    roster.forEach(function (p) {
      M.recordEvent(save, { id: 'cm-mood-' + (c.seq + 1) + '-' + p.id, playerId: p.id, teamId: teamId, kind: 'off-court', delta: delta, date: date, expires: until,
        reason: delta > 0 ? 'Upbeat mood in the locker room.' : 'Tension in the locker room.' });
    });
    var entry = record(save, { type: 'teams', text: 'Commissioner ' + (delta > 0 ? 'lifted' : 'soured') + ' ' + possessive(teamName(save, teamId)) + ' locker-room mood (' + (delta > 0 ? '+' : '') + delta + ' morale for ' + roster.length + ' players through ' + mod('season').formatDate(until, 'long') + ').',
      teamIds: [teamId], playerIds: roster.map(function (p) { return p.id; }), changes: [{ key: 'mood', label: 'locker-room mood', before: 0, after: delta, shownBefore: '0', shownAfter: (delta > 0 ? '+' : '') + delta }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry, players: roster.length };
  }

  // owners
  function ownerOf(save, teamId) { return (save.owners || []).filter(function (o) { return o.teamId === teamId; })[0] || null; }
  var OWNER_TRAITS = ['ambition', 'patience', 'spending'];
  function editOwner(save, teamId, f, opts) {
    if (!enabled(save)) return refuse();
    var D = mod('dynasty'), o = ownerOf(save, teamId), t = teamOf(save, teamId), errors = {};
    if (!o || !t) return errs({ _: 'That team has no owner on record.' });
    f = f || {};
    var name = f.name == null ? o.name : String(f.name).trim(), title = f.title == null ? o.title : String(f.title).trim();
    var pers = f.personality == null ? o.personality : f.personality, conf = f.confidence == null ? o.confidence : f.confidence;
    var traits = {}; OWNER_TRAITS.forEach(function (k) { traits[k] = f.traits && f.traits[k] != null ? f.traits[k] : o.traits[k]; });
    if (name.length < 2 || name.length > 80) errors.name = '2–80 characters.';
    if (title.length < 2 || title.length > 60) errors.title = '2–60 characters.';
    if (D.PERSONALITY_IDS.indexOf(pers) === -1) errors.personality = 'Choose a personality.';
    OWNER_TRAITS.forEach(function (k) { if (!inRange(traits[k], [0, 100])) errors[k] = '0–100.'; });
    if (!inRange(conf, [0, 100])) errors.confidence = '0–100.';
    if (Object.keys(errors).length) return errs(errors);
    var labels = { name: 'name', title: 'title', personality: 'personality', ambition: 'ambition', patience: 'patience', spending: 'spending', confidence: 'confidence in the GM' };
    var next = { name: name, title: title, personality: pers, ambition: traits.ambition, patience: traits.patience, spending: traits.spending, confidence: conf };
    var cur = { name: o.name, title: o.title, personality: o.personality, ambition: o.traits.ambition, patience: o.traits.patience, spending: o.traits.spending, confidence: o.confidence };
    var changes = Object.keys(next).filter(function (k) { return next[k] !== cur[k]; }).map(function (k) { return { key: 'owner.' + k, label: labels[k], before: cur[k], after: next[k], shownBefore: String(cur[k]), shownAfter: String(next[k]) }; });
    if (!changes.length) return errs({ _: 'No changes.' });
    var oldName = o.name, rebuild = pers !== o.personality || traits.spending !== o.traits.spending;
    o.name = name; o.title = title; o.personality = pers; o.traits = traits; o.confidence = conf;
    if (rebuild) o.expectations = D.ownerExpectations(save, t, o);   // objectives follow the personality and spending
    var entry = record(save, { type: 'teams', text: 'Commissioner edited ' + oldName + ' (' + teamName(save, teamId) + ' owner): ' + changes.map(function (x) { return x.label + ' ' + x.shownBefore + ' → ' + x.shownAfter; }).join(', ') + '.',
      teamIds: [teamId], changes: changes, undo: restoreUndo(opts) });
    return { ok: true, entry: entry, owner: o };
  }
  function replaceOwner(save, teamId, opts) {
    if (!enabled(save)) return refuse();
    var D = mod('dynasty'), o = ownerOf(save, teamId), t = teamOf(save, teamId), c = ensure(save);
    if (!o || !t) return errs({ _: 'That team has no owner on record.' });
    var next = D.successorOwner(save, t, o, save.calendar.currentDate + '-' + (c.seq + 1));   // a new owner who keeps the franchise's personality and objectives
    if (!next) return errs({ _: 'No new owner could be found.' });
    next.id = ('own-' + teamId + '-' + save.calendar.currentDate.replace(/-/g, '') + '-' + (c.seq + 1)).slice(0, 100);
    next.succeeded = { ownerId: o.id, name: o.name, date: save.calendar.currentDate };
    next.confidence = mod('ownership').INITIAL_CONFIDENCE;            // a new relationship with the GM
    save.owners = save.owners.map(function (x) { return x === o ? next : x; });
    var entry = record(save, { type: 'teams', text: 'Commissioner replaced ' + possessive(t.fullName) + ' owner: ' + o.name + ' → ' + next.name + '.',
      teamIds: [teamId], changes: [{ key: 'owner', label: 'owner', before: o.name, after: next.name, shownBefore: o.name, shownAfter: next.name }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry, owner: next };
  }

  // head coaches
  function editCoach(save, coachId, attrs, specialty, opts) {
    if (!enabled(save)) return refuse();
    var Co = mod('coaches'), c = Co.get(save, coachId), errors = {};
    if (!c || c.status === 'deceased') return errs({ _: 'That coach isn’t in the league.' });
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      if (Co.KEYS.indexOf(k) === -1) errors[k] = 'Unknown attribute.';
      else if (!inRange(attrs[k], [1, 100])) errors[k] = '1–100.';
    });
    if (specialty != null && !Co.SPECIALTIES[specialty]) errors.specialty = 'Choose a specialty.';
    if (Object.keys(errors).length) return errs(errors);
    var label = {}; Co.ATTRIBUTES.forEach(function (a) { label[a.key] = a.label; });
    var changes = Object.keys(attrs).filter(function (k) { return attrs[k] !== c.attributes[k]; }).map(function (k) { return { key: 'coach.' + k, label: label[k], before: c.attributes[k], after: attrs[k], shownBefore: String(c.attributes[k]), shownAfter: String(attrs[k]) }; });
    if (specialty != null && specialty !== c.specialty) changes.push({ key: 'coach.specialty', label: 'specialty', before: c.specialty || null, after: specialty, shownBefore: c.specialty || '—', shownAfter: specialty });
    if (!changes.length) return errs({ _: 'No changes.' });
    changes.forEach(function (x) { if (x.key === 'coach.specialty') c.specialty = specialty; else c.attributes[x.key.slice(6)] = x.after; });
    var entry = record(save, { type: 'staff', text: 'Commissioner edited coach ' + Co.fullName(c) + (c.teamId ? ' (' + teamName(save, c.teamId) + ')' : '') + ': ' + changes.map(function (x) { return x.label + ' ' + x.shownBefore + ' → ' + x.shownAfter; }).join(', ') + '.',
      teamIds: c.teamId ? [c.teamId] : [], changes: changes, undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  /**
   * Force a coaching change: coachId null fires the head coach (the best assistant is interim, as
   * when a GM fires one); otherwise that coach becomes head coach: an available coach, one of the
   * team's own staff, or a head coach hired away from another team (that team gets an interim).
   */
  function changeCoach(save, teamId, coachId, opts) {
    if (!enabled(save)) return refuse();
    var Co = mod('coaches'), St = mod('coaching-staff'), t = teamOf(save, teamId), date = save.calendar.currentDate;
    if (!t) return errs({ _: 'Choose a team.' });
    var cur = Co.forTeam(save, teamId), target = coachId ? Co.get(save, coachId) : null, poached = null;
    if (!coachId) {
      if (!cur) return errs({ _: 'The team has no head coach.' });
      if (cur.interim) return errs({ _: Co.fullName(cur) + ' is already the interim head coach. Hire a head coach instead.' });
      var fr = St.terminate(save, cur.id, date);
      if (!fr.done) return errs({ _: fr.reason === 'no-assistant' ? 'There’s no assistant to take over as interim head coach. Hire a head coach instead.' : 'The coach couldn’t be fired.' });
      var e1 = record(save, { type: 'staff', text: 'Commissioner fired ' + Co.fullName(cur) + ' as head coach of the ' + t.fullName + (fr.interim ? '; ' + Co.fullName(fr.interim) + ' is the interim head coach' : '') + '.',
        teamIds: [teamId], changes: [{ key: 'coach', label: 'head coach', before: cur.id, after: fr.interim ? fr.interim.id : null, shownBefore: Co.fullName(cur), shownAfter: fr.interim ? Co.fullName(fr.interim) + ' (interim)' : '—' }], undo: restoreUndo(opts) });
      return { ok: true, entry: e1 };
    }
    if (!target || target.status === 'deceased') return errs({ coach: 'Choose a coach.' });
    if (cur && cur.id === target.id && !cur.interim) return errs({ coach: Co.fullName(target) + ' is already the head coach.' });
    if (target.status === 'employed' && target.teamId !== teamId) {
      if (save.coaches.byTeam[target.teamId] !== target.id) return errs({ coach: 'Only another team’s head coach can be hired away.' });
      poached = target.teamId;
      var pr = St.terminate(save, target.id, date);
      if (!pr.done) return errs({ coach: 'The ' + teamName(save, poached) + ' have no assistant to take over.' });
    }
    if (cur && !cur.interim && cur.id !== target.id) {
      var tr = St.terminate(save, cur.id, date);
      if (!tr.done) return errs({ _: 'There’s no assistant to step in while the change is made, so the current coach can’t be let go.' });
    }
    var hr = St.hireHead(save, teamId, target.id, date, 3);
    if (!hr.done) return errs({ coach: 'That coach can’t be hired (' + hr.reason + ').' });
    var entry = record(save, { type: 'staff', text: 'Commissioner made ' + Co.fullName(target) + ' head coach of the ' + t.fullName + (cur && cur.id !== target.id ? ' (replacing ' + Co.fullName(cur) + ')' : '') + (poached ? ', hired away from the ' + teamName(save, poached) : '') + '.',
      teamIds: [teamId].concat(poached ? [poached] : []), changes: [{ key: 'coach', label: 'head coach', before: cur ? cur.id : null, after: target.id, shownBefore: cur ? Co.fullName(cur) : '—', shownAfter: Co.fullName(target) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  // general managers: the user's name; a CPU GM's name and trading temperament (scripts/trades.js gms)
  var GM_RANGES = { lean: [-12, 12], aggression: [60, 140], stubborn: [0, 200] };   // shown as whole numbers; stored lean/100, aggression/100, stubborn/10000
  function gmOf(save, teamId) {
    if (teamId === save.userTeamId) return { user: true, name: save.gm && save.gm.name };
    var g = save.trades && save.trades.gms && save.trades.gms[teamId];
    return g ? { user: false, name: g.name, lean: Math.round(g.lean * 100), aggression: Math.round(g.aggression * 100), stubborn: Math.round(g.stubborn * 10000) } : null;
  }
  function editGM(save, teamId, f, opts) {
    if (!enabled(save)) return refuse();
    var cur = gmOf(save, teamId), errors = {};
    if (!cur) return errs({ _: 'That team has no general manager on record.' });
    f = f || {};
    var next = { name: f.name == null ? cur.name : String(f.name).trim() };
    if (next.name.length < 2 || next.name.length > 60) errors.name = '2–60 characters.';
    if (!cur.user) Object.keys(GM_RANGES).forEach(function (k) { next[k] = f[k] == null ? cur[k] : f[k]; if (!inRange(next[k], GM_RANGES[k])) errors[k] = GM_RANGES[k][0] + ' to ' + GM_RANGES[k][1] + '.'; });
    if (Object.keys(errors).length) return errs(errors);
    var labels = { name: 'name', lean: 'trade lean', aggression: 'aggression', stubborn: 'stubbornness' };
    var changes = Object.keys(next).filter(function (k) { return next[k] !== cur[k]; }).map(function (k) { return { key: 'gm.' + k, label: labels[k], before: cur[k], after: next[k], shownBefore: String(cur[k]), shownAfter: String(next[k]) }; });
    if (!changes.length) return errs({ _: 'No changes.' });
    if (cur.user) save.gm.name = next.name;
    else { var g = save.trades.gms[teamId]; g.name = next.name; g.lean = next.lean / 100; g.aggression = next.aggression / 100; g.stubborn = next.stubborn / 10000; }
    var entry = record(save, { type: 'staff', text: 'Commissioner edited ' + cur.name + ' (' + teamName(save, teamId) + ' general manager): ' + changes.map(function (x) { return x.label + ' ' + x.shownBefore + ' → ' + x.shownAfter; }).join(', ') + '.',
      teamIds: [teamId], changes: changes, undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /* --- league administration (PR8) ----------------------------------------------------- */

  /** The user runs another franchise from today (HDGMOffice.commissionerMove: the career carries on). */
  function switchFranchise(save, teamId, opts) {
    if (!enabled(save)) return refuse();
    var from = save.userTeamId;
    if (!teamName(save, teamId)) return errs({ teamId: 'Choose a team.' });
    if (teamId === from) return errs({ teamId: 'You already run the ' + teamName(save, teamId) + '.' });
    if (Ctl().frozen(save, teamId)) return switchControlled(save, teamId, opts);      // a franchise you already control
    handOver(save, from, teamId, true);
    var r = mod('gm-office').commissionerMove(save, teamId);
    if (!r.ok) return errs({ teamId: 'The move couldn’t be made.' });
    var k = save.commissioner.control;
    if (k) {                                                   // the other franchises you control stay yours
      k.teams = k.teams.indexOf(from) !== -1 ? k.teams.map(function (id) { return id === from ? teamId : id; }) : [];
      if (k.teams.length < 2) k.teams = [];
      k.delegated = null; k.since = null;
      if (k.stash) delete k.stash[from];
    }
    var entry = record(save, { type: 'admin', text: 'Commissioner moved control from the ' + teamName(save, from) + ' to the ' + teamName(save, teamId) + '.',
      teamIds: [from, teamId], changes: [{ key: 'userTeam', label: 'your team', before: from, after: teamId, shownBefore: teamName(save, from), shownAfter: teamName(save, teamId) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  // The user's decisions pass from `from` to `to` (either may be null: the AI). In an expansion
  // protection period the list of the team the user leaves is finished by its staff (or, frozen,
  // kept as it stands), and a staff-made list of the team they take opens for them; forced
  // selections on the new team's picks go (the user makes them). `job`: a pending takeover of a
  // new franchise is dropped too (the commissioner chose the job).
  function handOver(save, from, to, job, keepFrom) {
    var X = mod('expansion'), x = save.expansion, date = save.calendar.currentDate;
    if (x && x.drafts) Object.keys(x.drafts).forEach(function (S) {
      var dr = x.drafts[S];
      if (job && dr.control && !dr.control.date) { dr.control = null; (x.franchises || []).forEach(function (f) { f.userControl = false; }); }
      if (dr.status !== 'protection') return;
      var old = from && dr.lists[from], mine = to && dr.lists[to];
      if (old && !old.confirmed) {
        if (keepFrom) old.ids = old.ids.filter(function (id) { var p = find(save, id); return p && p.teamId === from && X.eligible(save, p, Number(S)); });
        else { old.ids = X.suggest(save, from, Number(S), dr.rules.protect); old.by = 'cpu'; }
        old.confirmed = true; old.date = date;
      }
      if (mine && mine.by === 'cpu') { mine.confirmed = false; mine.by = 'suggested'; mine.date = null; }
    });
    if (job) (x && x.franchises || []).forEach(function (f) { if (f.status !== 'joined') f.userControl = false; });
    var cf = save.commissioner && save.commissioner.draftForce, T = mod('trades');
    if (to && cf) Object.keys(cf).forEach(function (pid) { var pk = T.pickById(save, pid); if (pk && pk.ownerId === to) delete cf[pid]; });
  }

  /* --- franchise control: several franchises, AI delegation (PR9) ---------------- */
  function control(save) {
    var c = ensure(save), k = c.control;
    if (!k || typeof k !== 'object') k = c.control = { teams: [], delegated: null, since: null, stash: {} };
    if (!Array.isArray(k.teams) || k.teams.indexOf(save.userTeamId) === -1) k.teams = [];     // stale after a job change
    if (k.delegated && k.delegated !== save.userTeamId) { k.delegated = null; k.since = null; }
    if (!k.stash || typeof k.stash !== 'object') k.stash = {};
    return k;
  }
  /** -> { active, teams: [{ teamId, name, active, mode }], delegated, since, others: [{ teamId, name }] } */
  function controlState(save) {
    var C = Ctl(), k = save.commissioner && save.commissioner.control, ids = C.controlled(save);
    return { active: save.userTeamId, delegated: C.delegated(save), since: C.delegated(save) && k ? k.since || null : null,
      teams: ids.map(function (id) { return { teamId: id, name: teamName(save, id), active: id === save.userTeamId, mode: C.mode(save, id) }; }),
      others: (save.teams || []).filter(function (t) { return ids.indexOf(t.id) === -1; }).map(function (t) { return { teamId: t.id, name: t.fullName }; }) };
  }
  /** Adds a franchise to the ones the user controls (its GM stops making roster moves while you run another). */
  function addControlled(save, teamId, opts) {
    if (!enabled(save)) return refuse();
    if (!teamName(save, teamId)) return errs({ teamId: 'Choose a team.' });
    var k = control(save);
    if (teamId === save.userTeamId || k.teams.indexOf(teamId) !== -1) return errs({ teamId: 'You already control the ' + teamName(save, teamId) + '.' });
    if (!k.teams.length) k.teams = [save.userTeamId];
    k.teams.push(teamId);
    var entry = record(save, { type: 'admin', text: 'Commissioner took control of the ' + teamName(save, teamId) + ' (with the ' + teamName(save, save.userTeamId) + ').',
      teamIds: [teamId], changes: [{ key: 'controlled', label: 'controlled franchises', before: k.teams.length - 1, after: k.teams.length, shownBefore: String(k.teams.length - 1), shownAfter: String(k.teams.length) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  /** Hands a controlled franchise (not the one you're running) back to its CPU GM. */
  function removeControlled(save, teamId, opts) {
    if (!enabled(save)) return refuse();
    var k = control(save);
    if (teamId === save.userTeamId) return errs({ teamId: 'Switch to another franchise before releasing this one.' });
    if (k.teams.indexOf(teamId) === -1) return errs({ teamId: 'You don’t control that team.' });
    k.teams = k.teams.filter(function (id) { return id !== teamId; });
    if (k.teams.length < 2) k.teams = [];
    delete k.stash[teamId];
    var entry = record(save, { type: 'admin', text: 'Commissioner returned the ' + teamName(save, teamId) + ' to their general manager.',
      teamIds: [teamId], changes: [{ key: 'controlled', label: 'controlled franchises', before: k.teams.length + 1, after: Math.max(1, k.teams.length), shownBefore: String(k.teams.length + 1), shownAfter: String(Math.max(1, k.teams.length)) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  /** Manage another franchise you control, from today. Nothing resets: each franchise keeps its own GM-office state and designations. */
  function switchControlled(save, teamId, opts) {
    if (!enabled(save)) return refuse();
    var k = control(save), from = save.userTeamId;
    if (k.teams.indexOf(teamId) === -1 || teamId === from) return errs({ teamId: 'Choose another franchise you control.' });
    var GMO = mod('gm-office');
    if (GMO.blocked(save)) return errs({ _: 'Accept a job offer in the GM Office first.' });
    var tr = save.trades, back = k.stash[teamId] || null;
    handOver(save, from, teamId, true, true);
    var left = { block: tr ? JSON.parse(JSON.stringify(tr.block || {})) : null, untouchable: tr ? (tr.untouchable || []).slice() : [] };
    var r = GMO.controlMove(save, teamId, back && back.office);
    if (!r.ok) return errs({ teamId: 'The switch couldn’t be made.' });
    left.office = r.office;
    k.stash[from] = left;
    delete k.stash[teamId];
    k.delegated = null; k.since = null;
    if (tr && back) {                                         // your block and untouchables there, as you left them
      var T = mod('trades'), mine = function (pid) { var p = find(save, pid); return p && p.teamId === teamId; };
      if (back.block) tr.block = { players: (back.block.players || []).filter(mine), picks: (back.block.picks || []).filter(function (id) { var pk = T.pickById(save, id); return pk && pk.ownerId === teamId; }),
        preference: back.block.preference || null, position: back.block.position || null };
      tr.untouchable = (back.untouchable || []).filter(mine);
    }
    var entry = record(save, { type: 'admin', text: 'Commissioner switched from the ' + teamName(save, from) + ' to the ' + teamName(save, teamId) + '.',
      teamIds: [from, teamId], changes: [{ key: 'userTeam', label: 'your team', before: from, after: teamId, shownBefore: teamName(save, from), shownAfter: teamName(save, teamId) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  /** Hands the management of the team you run to its CPU GM (on) or takes it back (off). */
  function setDelegated(save, on, opts) {
    if (!enabled(save)) return refuse();
    var k = control(save), tid = save.userTeamId, was = !!k.delegated;
    if (!!on === was) return errs({ _: on ? 'The AI already runs the ' + teamName(save, tid) + '.' : 'You’re already running the ' + teamName(save, tid) + '.' });
    if (on && mod('gm-office').blocked(save)) return errs({ _: 'Accept a job offer in the GM Office first.' });
    if (on) { handOver(save, tid, null, false); k.delegated = tid; k.since = save.calendar.currentDate; }
    else { k.delegated = null; k.since = null; handOver(save, null, tid, false); }
    var entry = record(save, { type: 'admin', text: on ? 'Commissioner handed the ' + teamName(save, tid) + '’s management to the AI.' : 'Commissioner took back the ' + teamName(save, tid) + '’s management from the AI.',
      teamIds: [tid], changes: [{ key: 'delegated', label: 'management', before: was, after: !!on, shownBefore: was ? 'AI' : 'You', shownAfter: on ? 'AI' : 'You' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /* --- All-Star weekend (PR11) ----------------------------------------------------- */
  function pn(save, id) { var p = id && find(save, id); return p ? fullName(p) : '—'; }
  function asTeamName(save, Y, key) { var r = mod('all-star').rosters(save, Y), t = r && r.teams && r.teams.filter(function (x) { return x.key === key; })[0]; return t ? t.name : key; }
  function asRecord(save, opts, text, ids, changes) {
    return record(save, { type: 'allstar', text: text, playerIds: ids.filter(function (x, i, a) { return x && a.indexOf(x) === i; }), changes: changes, undo: restoreUndo(opts) });
  }
  function asLabel(save, Y) { return String(mod('season').label(Y)); }
  function replaceAllStar(save, Y, outId, inId, opts) {
    if (!enabled(save)) return refuse();
    var r = mod('all-star').replaceStar(save, Y, outId, inId);
    if (!r.ok) return errs({ _: r.reason });
    return { ok: true, entry: asRecord(save, opts, 'Commissioner replaced ' + pn(save, outId) + ' with ' + pn(save, inId) + ' on the ' + r.team + ' (' + asLabel(save, Y) + ').', [outId, inId],
      [{ key: 'allstar:' + outId, label: 'All-Star', before: pn(save, outId), after: pn(save, inId) }]) };
  }
  function addAllStar(save, Y, id, teamKey, role, opts) {
    if (!enabled(save)) return refuse();
    var r = mod('all-star').addStar(save, Y, id, teamKey, role);
    if (!r.ok) return errs({ _: r.reason });
    return { ok: true, entry: asRecord(save, opts, 'Commissioner named ' + pn(save, id) + ' an All-Star ' + (role === 'starter' ? 'starter' : 'reserve') + ' for the ' + r.team + ' (' + asLabel(save, Y) + ').', [id],
      [{ key: 'allstar:' + id, label: 'All-Star', before: false, after: true, shownBefore: 'not selected', shownAfter: r.team }]) };
  }
  function removeAllStar(save, Y, id, opts) {
    if (!enabled(save)) return refuse();
    var r = mod('all-star').removeStar(save, Y, id);
    if (!r.ok) return errs({ _: r.reason });
    return { ok: true, entry: asRecord(save, opts, 'Commissioner removed ' + pn(save, id) + ' from the ' + r.team + ' (' + asLabel(save, Y) + ').', [id],
      [{ key: 'allstar:' + id, label: 'All-Star', before: true, after: false, shownBefore: r.team, shownAfter: 'not selected' }]) };
  }
  function moveAllStar(save, Y, id, teamKey, role, opts) {
    if (!enabled(save)) return refuse();
    var r = mod('all-star').moveStar(save, Y, id, teamKey, role);
    if (!r.ok) return errs({ _: r.reason });
    var was = r.from + (r.wasStarter ? ' (starter)' : ' (reserve)'), now = r.to + (r.starter ? ' (starter)' : ' (reserve)');
    return { ok: true, entry: asRecord(save, opts, 'Commissioner moved ' + pn(save, id) + ' to the ' + now + '.', [id], [{ key: 'allstar-team:' + id, label: 'All-Star team', before: was, after: now }]) };
  }
  function setContestField(save, Y, key, ids, opts) {
    if (!enabled(save)) return refuse();
    var AS = mod('all-star'), r = AS.setField(save, Y, key, ids);
    if (!r.ok) return errs({ _: r.reason });
    var names = function (l) { return l.map(function (x) { return pn(save, x); }).join(', '); };
    return { ok: true, entry: asRecord(save, opts, 'Commissioner set the ' + AS.CONTEST_NAMES[key] + ' field (' + asLabel(save, Y) + ').', r.before.concat(r.after),
      [{ key: 'field:' + key, label: AS.CONTEST_NAMES[key], before: names(r.before), after: names(r.after) }]) };
  }
  function forceAllStarGame(save, Y, key, teamId, opts) {
    if (!enabled(save)) return refuse();
    var AS = mod('all-star'), r = AS.forceGame(save, Y, key, teamId);
    if (!r.ok) return errs({ _: r.reason });
    var tn = function (id) { var t = id && AS.identity(save, Y, key).filter(function (x) { return x.id === id; })[0]; return t ? t.fullName : 'not forced'; };
    return { ok: true, entry: asRecord(save, opts, teamId ? 'Commissioner forced the ' + tn(teamId) + ' to win the ' + r.name + ' (' + asLabel(save, Y) + ').' : 'Commissioner cleared the forced ' + r.name + ' result.', [],
      [{ key: 'force:' + key, label: r.name + ' winner', before: tn(r.before), after: tn(teamId) }]) };
  }
  function forceContestWinner(save, Y, key, playerId, opts) {
    if (!enabled(save)) return refuse();
    var AS = mod('all-star'), r = AS.forceContest(save, Y, key, playerId);
    if (!r.ok) return errs({ _: r.reason });
    var nm = AS.CONTEST_NAMES[key], yr = ' (' + asLabel(save, Y) + ')', text = !playerId ? 'Commissioner cleared the forced ' + nm + ' winner' + yr + '.'
      : r.held ? 'Commissioner named ' + pn(save, playerId) + ' the ' + nm + ' winner' + yr + ' (was ' + pn(save, r.before) + ').'
      : 'Commissioner forced ' + pn(save, playerId) + ' to win the ' + nm + yr + '.';
    return { ok: true, entry: asRecord(save, opts, text, [r.before, r.after], [{ key: 'contest:' + key, label: nm + ' winner', before: r.before ? pn(save, r.before) : '—', after: r.after ? pn(save, r.after) : '—' }]) };
  }

  /* --- awards (PR10) ------------------------------------------------------------ */
  function awardWords(save, award) { return award === 'ASMVP' ? 'All-Star Game MVP' : award === 'FMVP' ? 'Finals MVP' : mod('awards').label(save, award); }
  /** A different winner for a decided award (award: an HDAwards key, 'FMVP' or 'ASMVP'). */
  function overrideAward(save, Y, award, id, opts) {
    if (!enabled(save)) return refuse();
    var r = award === 'ASMVP' ? mod('all-star').setMvp(save, Y, id) : (mod('awards').ALL.indexOf(award) !== -1 || award === 'FMVP') ? mod('awards').setWinner(save, Y, award, id) : { ok: false, reason: 'Unknown award.' };
    if (!r.ok) return errs({ _: r.reason });
    var S = mod('season'), words = awardWords(save, award);
    var nm = function (w) { if (!w) return '—'; if (award === 'ASMVP') { var p = find(save, w.playerId); return p ? fullName(p) : '—'; } return w.name || teamName(save, w.teamId) || '—'; };
    var ids = award === 'ASMVP' ? [r.before && r.before.playerId, r.after.playerId] : [r.before.kind === 'player' ? r.before.id : null, r.after.kind === 'player' ? r.after.id : null];
    var tms = award === 'ASMVP' ? [] : [r.before.teamId, r.after.teamId];
    var entry = record(save, { type: 'awards', text: 'Commissioner named ' + nm(r.after) + ' the ' + S.label(Y) + ' ' + words + ' (was ' + nm(r.before) + ').',
      playerIds: ids.filter(Boolean), teamIds: tms, changes: [{ key: 'award:' + award, label: words, before: nm(r.before), after: nm(r.after) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  /** One All-League / All-Defensive / All-Rookie team (key ALL | DEF | ROOK, team 1..n): five player ids. */
  function setAwardTeam(save, Y, key, team, ids, opts) {
    if (!enabled(save)) return refuse();
    var A = mod('awards'), r = A.setTeam(save, Y, key, team, ids);
    if (!r.ok) return errs({ _: r.reason });
    var names = function (l) { return l.map(function (x) { var p = find(save, x); return p ? fullName(p) : '—'; }).join(', '); };
    var label = A.SELECTIONS[key].label + ' ' + ['First', 'Second', 'Third'][team - 1] + ' Team';
    var entry = record(save, { type: 'awards', text: 'Commissioner set the ' + mod('season').label(Y) + ' ' + label + '.',
      playerIds: r.before.concat(r.after).filter(function (x, i, a) { return a.indexOf(x) === i; }),
      changes: [{ key: 'team:' + key + team, label: label, before: names(r.before), after: names(r.after) }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  function inductHallOfFame(save, id, opts) {
    if (!enabled(save)) return refuse();
    var r = mod('hall-of-fame').induct(save, id);
    if (!r.ok) return errs({ _: r.reason });
    var p = find(save, id), nm = p ? fullName(p) : '—';
    var entry = record(save, { type: 'awards', text: 'Commissioner inducted ' + nm + ' into the Hall of Fame (Class of ' + r.classYear + ').', playerIds: [id],
      changes: [{ key: 'hof', label: 'Hall of Fame', before: false, after: true, shownBefore: 'not a member', shownAfter: 'Class of ' + r.classYear }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  function removeHallOfFame(save, id, opts) {
    if (!enabled(save)) return refuse();
    var r = mod('hall-of-fame').remove(save, id);
    if (!r.ok) return errs({ _: r.reason });
    var entry = record(save, { type: 'awards', text: 'Commissioner removed ' + (r.name || '—') + ' from the Hall of Fame.', playerIds: [id],
      changes: [{ key: 'hof', label: 'Hall of Fame', before: true, after: false, shownBefore: 'Class of ' + r.before.classYear, shownAfter: 'not a member' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }
  /** number: 0–99, or null for the number worn most for the franchise. */
  function retireJersey(save, teamId, id, number, opts) {
    if (!enabled(save)) return refuse();
    if (number != null && number !== '' && !(isInt(Number(number)) && Number(number) >= 0 && Number(number) <= 99)) return errs({ number: 'Enter 0–99.' });
    var r = mod('jerseys').retire(save, teamId, id, number == null || number === '' ? null : Number(number));
    if (!r.ok) return errs({ _: r.reason });
    var entry = record(save, { type: 'awards', text: 'Commissioner retired ' + r.row.name + '’s No. ' + r.row.number + ' for the ' + teamName(save, teamId) + '.', playerIds: [id], teamIds: [teamId],
      changes: [{ key: 'jersey', label: 'retired number', before: null, after: r.row.number, shownBefore: '—', shownAfter: 'No. ' + r.row.number }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry, row: r.row };
  }

  var GENERATE = Object.freeze({ min: 1, max: 30 });
  /** `count` random free agents (as randomPlayer), in one entry. */
  function generateFreeAgents(save, count, opts) {
    if (!enabled(save)) return refuse();
    if (!isInt(count) || count < GENERATE.min || count > GENERATE.max) return errs({ count: 'Generate ' + GENERATE.min + '–' + GENERATE.max + ' players.' });
    var c = ensure(save), date = save.calendar.currentDate, made = [];
    for (var i = 0; i < count; i++) {
      var p = prepare(save, randomPlayer(save, { nonce: 'gen' + (c.seq + 1) + '-' + i, destination: 'fa' }), {}, 'freeAgents').next;
      toFreeAgency(save, p, date);
      made.push(find(save, p.id));
    }
    var best = made.slice().sort(function (a, b) { return b.overall - a.overall; })[0];
    var entry = record(save, { type: 'create', text: 'Commissioner generated ' + count + ' free agent' + (count === 1 ? '' : 's') + ' (best: ' + fullName(best) + ', ' + best.position + ', ' + best.overall + ' OVR).',
      playerIds: made.map(function (q) { return q.id; }), changes: [{ key: 'created', label: 'free agents', before: 0, after: count, shownBefore: '—', shownAfter: count + ' players' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry, players: made };
  }

  /** Expansion franchises still to join, with what the commissioner can do: [{ franchise, draft, cancel, protect }] */
  function expansionAdmin(save) {
    var x = save.expansion;
    if (!x) return [];
    return (x.franchises || []).filter(function (f) { return f.status === 'approved'; }).map(function (f) {
      var dr = x.drafts && x.drafts[f.inaugural];
      return { franchise: f, draft: dr || null, cancel: !dr || dr.status === 'protection', protect: !!(dr && dr.status === 'protection') };
    });
  }
  /** Withdraws an approved franchise until its expansion draft starts (the Expansion tab can until the protection period). */
  function cancelExpansion(save, id, opts) {
    if (!enabled(save)) return refuse();
    var X = mod('expansion'), x = save.expansion, f = x && X.byId(save, id);
    if (!f || f.status !== 'approved') return errs({ _: 'Only an approved franchise that hasn’t joined can be withdrawn.' });
    var S = f.inaugural, dr = x.drafts[S];
    if (dr && dr.status !== 'protection') return errs({ _: 'The ' + S + ' expansion draft has started: the franchise can’t be withdrawn.' });
    if (dr) {
      dr.teams = dr.teams.filter(function (t) { return t !== id; });
      if (dr.control && dr.control.franchiseId === id) dr.control = null;
      if (!dr.teams.length) delete x.drafts[S];
    }
    var a = x.realign && x.realign[S];
    if (a && !a.applied && a.divisions) { delete a.divisions[id]; if (!Object.keys(a.divisions).length) delete x.realign[S]; }
    var name = mod('teams').fullName(f.team);
    f.status = 'canceled'; f.canceled = save.calendar.currentDate; f.userControl = false;
    var N = mod('news');
    if (N) N.record(save, { type: 'story', key: 'expansion-canceled:' + f.id, importance: 3, data: {
      category: 'franchise', importance: 3, teamIds: [], playerIds: [],
      headline: 'The ' + save.league.name + ' withdraws its approval of the ' + name + '.',
      body: 'The ' + name + ' will not join the league in ' + seasonLabelOf(S) + '.' } });
    var warn = X.seasonBlockers(save, S).map(function (i) { return i.text; });
    var entry = record(save, { type: 'admin', text: 'Commissioner withdrew the ' + name + ' expansion franchise' + (dr ? ' during the protection period' : '') + '.',
      changes: [{ key: 'expansion:' + id, label: name, before: 'approved', after: 'canceled', shownBefore: 'Approved', shownAfter: 'Withdrawn' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry, warnings: warn };
  }
  /** Any team's protected list during the protection period (confirmed or not; it stays as it was). */
  function setExpansionProtection(save, teamId, ids, opts) {
    if (!enabled(save)) return refuse();
    var X = mod('expansion'), S = X.processingSeason(save), dr = S && X.draftOf(save, S), L = dr && dr.lists[teamId];
    if (!dr || dr.status !== 'protection') return errs({ _: 'Protected lists can only be changed during the protection period.' });
    if (!L) return errs({ teamId: (teamName(save, teamId) || 'That team') + ' doesn’t take part in this expansion draft.' });
    var uniq = [];
    (ids || []).forEach(function (pid) { if (uniq.indexOf(pid) === -1) uniq.push(pid); });
    var bad = uniq.filter(function (pid) { var q = find(save, pid); return !q || q.teamId !== teamId || !X.eligible(save, q, S); });
    if (bad.length) return errs({ ids: 'Only players under contract with the ' + teamName(save, teamId) + ' can be protected.' });
    if (uniq.length > dr.rules.protect) return errs({ ids: 'A team can protect at most ' + dr.rules.protect + ' players.' });
    var before = L.ids.slice(), added = uniq.filter(function (q) { return before.indexOf(q) === -1; }), dropped = before.filter(function (q) { return uniq.indexOf(q) === -1; });
    if (!added.length && !dropped.length) return errs({ _: 'No changes.' });
    L.ids = uniq; L.by = 'commissioner'; L.date = save.calendar.currentDate;
    var nm = function (pid) { return fullName(find(save, pid)); };
    var entry = record(save, { type: 'admin', text: 'Commissioner changed ' + possessive(teamName(save, teamId)) + ' protected list' + (added.length ? ': protected ' + added.map(nm).join(', ') : '') + (dropped.length ? (added.length ? '; exposed ' : ': exposed ') + dropped.map(nm).join(', ') : '') + '.',
      playerIds: added.concat(dropped), teamIds: [teamId], changes: [{ key: 'protect:' + teamId, label: 'protected list', before: before.length, after: uniq.length, shownBefore: before.length + ' players', shownAfter: uniq.length + ' players' }], undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /** Scheduled rule changes by group, and whether they can apply now (HDDynasty.pendingGroups). */
  function ruleGroups(save) { return mod('dynasty').pendingGroups(save); }
  function applyRulesNow(save, group, opts) {
    if (!enabled(save)) return refuse();
    var D = mod('dynasty'), r = D.applyPendingNow(save, group);
    if (!r.ok) return errs({ _: r.reason });
    var label = function (k, v) { return D.ruleValueLabel ? D.ruleValueLabel(k, v) : String(v); }, names = D.RULE_LABELS || {};
    var changes = r.applied.map(function (a) { return { key: 'rule:' + a.key, label: names[a.key] || a.key, before: a.from, after: a.to, shownBefore: label(a.key, a.from), shownAfter: label(a.key, a.to) }; });
    var entry = record(save, { type: 'admin', text: 'Commissioner applied scheduled rule changes this season: ' + changes.map(function (x) { return x.label + ' ' + x.shownBefore + ' → ' + x.shownAfter; }).join(', ') + '.',
      changes: changes, undo: restoreUndo(opts) });
    return { ok: true, entry: entry };
  }

  /**
   * What the commissioner has set up that hasn't happened yet: [{ kind, id, text, date? }]
   * kinds: outcome (a game not yet played), lottery, pick (a forced selection), trade (waiting for review), plan.
   */
  function pendingActions(save) {
    var c = save.commissioner, out = [];
    if (!c) return out;
    var S = mod('schedule');
    Object.keys(c.forced || {}).forEach(function (gid) {
      var g = S.get(save, gid), f = c.forced[gid];
      if (!g || g.status === 'final') return;
      var lose = f.winnerId === g.homeId ? g.awayId : g.homeId;
      out.push({ kind: 'outcome', id: gid, date: g.date, text: 'Forced outcome: the ' + teamName(save, f.winnerId) + ' beat the ' + teamName(save, lose) + ' (' + dateText(g.date) + ').' });
    });
    var info = lotteryInfo(save);
    if (c.lottery && info.ok && c.lottery.year === info.year) out.push({ kind: 'lottery', id: String(info.year), text: 'The ' + info.year + ' draft lottery is rigged.' });
    var T = mod('trades');
    Object.keys(c.draftForce || {}).forEach(function (pid) {
      var pk = T.pickById(save, pid), q = find(save, c.draftForce[pid]);
      if (pk && pk.status === 'active') out.push({ kind: 'pick', id: pid, text: pickName(save, pk) + ' will take ' + (q ? fullName(q) : 'a removed prospect') + '.' });
    });
    (c.trades || []).forEach(function (it) { if (it.status === 'pending') out.push({ kind: 'trade', id: it.id, text: 'Waiting for review: ' + dealText(save, mod('trades').reviewDeal(it)) }); });
    if (Ctl().delegated(save)) out.push({ kind: 'delegation', id: save.userTeamId, text: 'The AI is running the ' + teamName(save, save.userTeamId) + (c.control.since ? ' (since ' + dateText(c.control.since) + ')' : '') + '.' });
    Object.keys(c.teamPlans || {}).forEach(function (tid) {
      var t = teamOf(save, tid);
      if (t) out.push({ kind: 'plan', id: tid, text: capFirst(possessive(t.fullName)) + ' ' + planWords(save, t, c.teamPlans[tid]).join(', ') + ' (next season).' });
    });
    return out;
  }
  /** Cancels a pending action (trades are approved or vetoed in their review instead). */
  function cancelPending(save, kind, id, opts) {
    if (kind === 'outcome') return forceOutcome(save, [id], 'clear');
    if (kind === 'lottery') return resetLottery(save);
    if (kind === 'pick') return forcePick(save, id, null);
    if (kind === 'plan') return cancelTeamPlan(save, id, opts);
    if (kind === 'delegation') return setDelegated(save, false, opts);
    return errs({ _: 'That action can’t be canceled here.' });
  }

  /* --- undo ----------------------------------------------------------------------- */
  function canUndo(save, id) {
    var c = save.commissioner;
    if (!enabled(save)) return { ok: false, reason: 'Turn Commissioner Mode on to undo.' };
    var list = (c && c.log) || [], i = -1;
    for (var k = 0; k < list.length; k++) if (list[k].id === id) i = k;
    if (i === -1) return { ok: false, reason: 'Not found.' };
    var e = list[i];
    if (e.undone) return { ok: false, reason: 'Already undone.' };
    if (!e.undo) return { ok: false, reason: 'This action can’t be undone.' };
    // newest first: every later action that changed something must already be undone (undo entries themselves excepted)
    for (var j = i + 1; j < list.length; j++) if (list[j].type !== 'undo' && list[j].type !== 'mode' && !list[j].undone) return { ok: false, reason: 'Undo the newer actions first.' };
    var last = list[list.length - 1];
    var now = stamp(save);
    if (!last.after || last.after.date !== now.date || last.after.games !== now.games || last.after.tx !== now.tx) return { ok: false, reason: 'The league has moved on since (games, transactions or days): this action is final.' };
    if (last.after.log !== now.log) return { ok: false, reason: 'The log changed since.' };
    if (!sameStamp(last.after, now)) return { ok: false, reason: 'The league has moved on since.' };
    if (e.undo.kind === 'player' && !locate(save, e.undo.id)) return { ok: false, reason: 'The player is no longer in the league.' };
    return { ok: true, restore: e.undo.kind === 'restore' ? e.undo.key : null };
  }
  function undo(save, id) {
    var chk = canUndo(save, id);
    if (!chk.ok) return { ok: false, errors: { _: chk.reason } };
    var e = save.commissioner.log.filter(function (x) { return x.id === id; })[0], u = e.undo;
    if (u.kind === 'restore') return { ok: false, restore: u.key, entry: e, errors: { _: 'Restore the recovery point saved before this action.' } };
    if (u.kind === 'cstore') {
      var cs = ensure(save);
      if (u.before == null) delete cs[u.key]; else cs[u.key] = clone(u.before);
    }
    if (u.kind === 'forced') {
      var fc = ensure(save);
      fc.forced = fc.forced || {};
      Object.keys(u.before).forEach(function (gid) { if (u.before[gid]) fc.forced[gid] = clone(u.before[gid]); else delete fc.forced[gid]; });
    }
    if (u.kind === 'player') {
      var at = locate(save, u.id);
      at.list[at.index] = clone(u.before);
      // an assigned injury's report goes with it (same day, nothing has happened since)
      if (u.newsKey && save.news && Array.isArray(save.news.items)) save.news.items = save.news.items.filter(function (n) { return n.eventKey !== u.newsKey; });
    }
    e.undone = { date: save.calendar.currentDate };
    var entry = record(save, { type: 'undo', text: 'Commissioner undid: ' + e.text.replace(/^Commissioner /, '').replace(/\.$/, '') + '.', playerIds: e.playerIds, teamIds: e.teamIds, changes: [] });
    return { ok: true, entry: entry };
  }

  return {
    VERSION: VERSION, TYPES: TYPES, LIMITS: LIMITS, SUFFIXES: SUFFIXES,
    enabled: enabled, ensure: ensure, isValid: isValid, setEnabled: setEnabled,
    find: find, locate: locate, editPlayer: editPlayer, preview: function (save, id, ch) { var at = locate(save, id); return at ? prepare(save, at.p, ch || {}, at.pool) : null; },
    healInjury: healInjury, assignInjury: assignInjury,
    log: log, types: types, canUndo: canUndo, undo: undo, stamp: stamp,
    randomPlayer: randomPlayer, createPlayer: createPlayer, editContract: editContract, movePlayer: movePlayer, releasePlayer: releasePlayer,
    signPlayer: signPlayer, retirePlayer: retirePlayer, unretirePlayer: unretirePlayer, addRelative: addRelative, afterRestore: afterRestore,
    salaryRange: salaryRange, maxYears: maxYears,
    suspendPlayer: suspendPlayer, liftSuspension: liftSuspension, requestTrade: requestTrade, withdrawTradeRequest: withdrawTradeRequest,
    announceRetirement: announceRetirement, maternityEvent: maternityEvent, playerDeath: playerDeath,
    FORCE_MODES: FORCE_MODES, forceOutcome: forceOutcome, forcedFor: forcedFor, canForce: canForce,
    lotteryInfo: lotteryInfo, rigLottery: rigLottery, resetLottery: resetLottery, reassignPick: reassignPick, removeProtection: removeProtection, voidSwap: voidSwap,
    forcePick: forcePick, draftPick: draftPick, removeProspect: removeProspect, regenerateClass: regenerateClass,
    saveTeam: saveTeam, teamPlans: teamPlans, cancelTeamPlan: cancelTeamPlan, applyTeamPlans: applyTeamPlans, planWords: planWords, setCash: setCash, setHype: setHype,
    setCaptain: setCaptain, MOOD: MOOD, teamMood: teamMood, ownerOf: ownerOf, editOwner: editOwner, replaceOwner: replaceOwner, editCoach: editCoach, changeCoach: changeCoach,
    GM_RANGES: GM_RANGES, gmOf: gmOf, editGM: editGM,
    switchFranchise: switchFranchise, controlState: controlState, addControlled: addControlled, removeControlled: removeControlled, switchControlled: switchControlled, setDelegated: setDelegated,
    replaceAllStar: replaceAllStar, addAllStar: addAllStar, removeAllStar: removeAllStar, moveAllStar: moveAllStar, setContestField: setContestField, forceAllStarGame: forceAllStarGame, forceContestWinner: forceContestWinner,
    overrideAward: overrideAward, setAwardTeam: setAwardTeam, inductHallOfFame: inductHallOfFame, removeHallOfFame: removeHallOfFame, retireJersey: retireJersey, GENERATE: GENERATE, generateFreeAgents: generateFreeAgents, expansionAdmin: expansionAdmin, cancelExpansion: cancelExpansion,
    setExpansionProtection: setExpansionProtection, ruleGroups: ruleGroups, applyRulesNow: applyRulesNow, pendingActions: pendingActions, cancelPending: cancelPending,
    OVERRIDE_WORDS: OVERRIDE_WORDS, ROSTER_CAP: ROSTER_CAP, rosterLimit: rosterLimit, tradeCheck: tradeCheck, forceTrade: forceTrade, dealText: dealText,
    setTradeApproval: setTradeApproval, tradeQueue: tradeQueue, reviewTrade: reviewTrade, setProtection: setProtection,
    deadMoney: deadMoney, editDeadMoney: editDeadMoney, grantHardship: grantHardship,
    // Create Player's live preview: a randomPlayer record with editPlayer-style changes (nothing is saved)
    previewNew: function (save, p, ch, destination) { ch = Object.assign({}, ch || {}); delete ch.jerseyNumber; return prepare(save, p, ch, destination === 'draft' ? 'prospects' : 'freeAgents'); }
  };
});
