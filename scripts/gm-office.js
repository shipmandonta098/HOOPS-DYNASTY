/* ==========================================================================
   HOOPS DYNASTY — the GM Office: owner approval, mandates, the GM's contract,
   firing and new jobs, the action inbox and the team direction (no DOM)

   Stored in save.gmOffice:
     { version, seed,
       contract: { teamId, startSeason, endSeason, signed },      the user's GM deal
       direction: 'auto' | 'contending' | 'rebuilding' | 'retooling',
       directionSince,                                             date of the last change
       standing,                                                   -25..+25: season reviews carried forward
       games: { teamId, n },                                       user games already counted in approval
       seasons: { [Y]: { teamId, mandates: [Mandate], baseline: { firsts }, reviewed, hotSeat } },
       reviews: [ { seasonYear, teamId, date, approval, mandates: [{ id, text, status }], outcome, delta } ],
       fired: null | { date, seasonYear, teamId, reason, offers: [teamId] },
       history: [ { teamId, from, to, reason } ],                  every GM job the user held
       dismissed: { [inboxKey]: date } }
     Mandate = { id, text, metric, source }   (status is read live, final at the review)

   Owner approval IS the owner's existing confidence (save.owners[].confidence,
   an integer 0–100, starts at 75): the GM Office moves it, nothing else does.
   The unrounded value lives in save.gmOffice.approvalExact (small per-game
   steps would vanish in the integer); the owner field is its rounding.

   MODEL (CONFIG holds every number)
   - After each completed game of the user's team, approval moves a capped
     step toward a target:
       base 55
       + record vs expectation (owner tier's target win %; the declared
         direction lowers it for a rebuild and raises it for a contender, and
         scales how much losing hurts), full weight after 20 games, ±30
       + last 10 games, ±6
       + payroll efficiency: a taxpayer with a losing record loses points
         (more with a cautious owner), a winner under the cap gains a few
       + live mandate status (met / on track +, at risk / failed −)
       + standing (season reviews, decaying)
     Patient owners move more slowly.
   - Hot Seat below 35, Ultimatum below 20 (a news story the first time
     each season).
   - Season review, once the champion is crowned: each mandate is met or
     failed (standing ±), the contract is renewed (3 more seasons) when
     approval is at least 50 in its final season, and the GM is fired when
     approval is below 25 or the expiring deal isn't renewed. A fired GM is
     offered 3 jobs (teams near the bottom, a worse reputation means worse
     teams) and keeps playing with the chosen team; the season can't be
     advanced until one is accepted.
   - Taking over an expansion franchise (HDExpansion, on its expansion-draft day, takeExpansion):
     the old job ends ('expansion'), a new deal starts with the new team, the new owner's approval
     starts at 70; standing, reviews and history carry over.
   - Commissioner Mode moving the user to another franchise (commissionerMove): as above ('commissioner'),
     with no news and no welcome; this season isn't reviewed against mandates the GM didn't set; a
     fired GM's pending job offers are dropped (the commissioner chose the job).
   - Commissioner Mode switching between franchises the user controls (controlMove): the stint ends
     ('commissioner') and a new one starts, but nothing is reset: the team left keeps its waiver
     claims and offer sheets, and returning to a franchise restores its GM contract, direction,
     this season's mandates and its owner's approval (officeState, kept by HDCommissioner). A
     franchise controlled for the first time starts like commissionerMove (approval 70).
   - Mandates: three per season, set when the season starts — a result goal
     from the owner's own objectives (or the direction's), a financial one
     (luxury tax, profit or attendance by the owner's spending), and one for
     the declared direction (contending: acquire a star rated 80+; rebuilding:
     young players' minutes or an extra first-round pick; retooling: a
     winning record or the play-in).
   - Direction: 'auto' lets HDTrades read the roster and record; a declared
     direction sets how the trade AI values the user's side (win-now 0.78 /
     0.5 / 0.2) and the owner's patience. It can change every 14 days.
   - Inbox: derived from stored records (pending trade offers, offer sheets to
     match, agents' demands for expiring deals, playing-time complaints and
     trade requests, the coach's roster-fit concerns, owner warnings); items
     can be dismissed. Nothing is invented.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    if (node) {
      return {
        R: require('./random.js'), Season: require('./season.js'), Standings: require('./standings.js'), Schedule: require('./schedule.js'),
        Contracts: require('./contracts.js'), Trades: require('./trades.js'), FA: require('./free-agency.js'), Morale: require('./morale.js'),
        Ownership: require('./ownership.js'), Coaches: require('./coaches.js'), FF: require('./franchise-finance.js'), Identity: require('./player-identity.js'), Personnel: require('./personnel.js')
      };
    }
    return {
      R: root.HDRandom, Season: root.HDSeason, Standings: root.HDStandings, Schedule: root.HDSchedule, Contracts: root.HDContracts,
      Trades: root.HDTrades, FA: root.HDFreeAgency, Morale: root.HDMorale, Ownership: root.HDOwnership, Coaches: root.HDCoaches,
      FF: root.HDFranchiseFinance, Identity: root.HDPlayerIdentity, Personnel: root.HDPersonnel
    };
  });
  if (node) module.exports = api;
  else root.HDGMOffice = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';

  var VERSION = 1;
  var CONFIG = Object.freeze({
    contractYears: 4,          // the first GM deal: this season and three more
    renewYears: 3,
    renewAt: 50,               // approval needed to be renewed in the deal's final season
    fireBelow: 25,             // approval at the season review below which the GM is fired
    hotSeat: 35, ultimatum: 20,
    base: 55,
    record: { scale: 120, max: 30, fullAt: 20 },
    last10: 1.2,
    payroll: { taxLoser: 8, capWinner: 4 },
    mandate: { met: 3, onTrack: 2, atRisk: -2, failed: -5 },
    review: { met: 4, failed: -6, decay: 0.5, max: 25 },
    step: { rate: [0.12, 0.06], max: 1.5 },      // per game: impatient owner → patient owner
    direction: {
      contending: { wn: 0.78, expect: 0.03, weight: 1.25, label: 'Contending' },
      retooling: { wn: 0.5, expect: 0, weight: 1, label: 'Retooling' },
      rebuilding: { wn: 0.2, expect: -0.1, weight: 0.6, label: 'Rebuilding' }
    },
    directionDays: 14,
    offers: 3,
    star: 80, young: 24, youngShare: 0.35,
    complaintDays: 30
  });
  var DIRECTIONS = ['auto', 'contending', 'retooling', 'rebuilding'];

  function deps() { return depsFn(); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function round1(v) { return Math.round(v * 10) / 10; }
  function today(save) { return save.calendar.currentDate; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function ownerOf(save, teamId) { return (save.owners || []).filter(function (o) { return o.teamId === teamId; })[0] || null; }
  function roster(save, teamId) { return (save.players || []).filter(function (p) { return p.teamId === teamId; }); }
  function seasonRec(save, Y) { return save.schedule && save.schedule.seasons && save.schedule.seasons[Y == null ? save.calendar.seasonYear : Y] || null; }
  function rules(save) { return save.league && save.league.rules || {}; }
  function fullName(p) { var I = deps().Identity; return I && I.fullName ? I.fullName(p) : p.firstName + ' ' + p.lastName; }
  function story(save, key, s) {
    var NE = typeof module === 'object' && module.exports ? require('./news-events.js') : (typeof self !== 'undefined' ? self.HDNewsEvents : null);
    if (!NE || !NE.story || !save.news) return null;
    return NE.story(save, key, s);
  }

  /* --- store ------------------------------------------------------------------ */

  function store(save) {
    var g = save.gmOffice;
    if (!g || typeof g !== 'object') g = save.gmOffice = {};
    if (!g.version) g.version = VERSION;
    if (!g.seed) g.seed = String(deps().R.seedOf(save) || 'gm') + ':gm';
    if (DIRECTIONS.indexOf(g.direction) === -1) g.direction = 'auto';
    if (typeof g.standing !== 'number') g.standing = 0;
    if (!g.seasons || typeof g.seasons !== 'object') g.seasons = {};
    if (!Array.isArray(g.reviews)) g.reviews = [];
    if (!Array.isArray(g.history)) g.history = [];
    if (!g.dismissed || typeof g.dismissed !== 'object') g.dismissed = {};
    if (g.fired === undefined) g.fired = null;
    return g;
  }

  /** Creates the store, the GM contract and this season's mandates (idempotent). */
  function ensure(save) {
    if (!save || !Array.isArray(save.teams) || !save.calendar || !save.userTeamId) return save;
    var g = store(save), Y = save.calendar.seasonYear;
    if (!g.contract || g.contract.teamId !== save.userTeamId && !g.fired) {
      var start = g.contract ? Y : (save.calendar.startYear || Y);
      g.contract = { teamId: save.userTeamId, startSeason: start, endSeason: Math.max(Y, start + CONFIG.contractYears - 1), signed: today(save) };
      if (!g.history.length) g.history.push({ teamId: save.userTeamId, from: today(save), to: null, reason: 'hired' });
    }
    if (!g.games || g.games.teamId !== save.userTeamId) g.games = { teamId: save.userTeamId, n: userGamesFinal(save) };
    seasonState(save, Y);
    return save;
  }

  function seasonState(save, Y) {
    var g = store(save);
    var s = g.seasons[Y];
    if (!s || s.teamId !== save.userTeamId && !s.reviewed) {
      s = g.seasons[Y] = { teamId: save.userTeamId, from: today(save), mandates: buildMandates(save), baseline: { firsts: extraFirsts(save) }, reviewed: false, hotSeat: null };
    }
    return s;
  }

  /* --- record helpers ----------------------------------------------------------- */

  function standingRow(save, teamId) {
    var d = deps(), st = d.Standings && d.Standings.compute ? d.Standings.compute(save) : null;
    var row = st && st.teams[teamId];
    var raw = save.standings && save.standings[teamId] || { wins: 0, losses: 0 };
    return { w: row ? row.w : raw.wins, l: row ? row.l : raw.losses, remaining: row ? row.remaining : 0, confRank: row ? row.confRank : null,
      seedStatus: row ? row.seedStatus : null, poolRank: row ? row.poolRank : null, complete: !!(st && st.complete), perConf: st ? st.format.perConf : 8, conference: row ? row.conference : null, standings: st };
  }
  function confPosition(st, teamId) {
    if (!st || !st.standings) return null;
    var c = st.standings.conferences.filter(function (x) { return x.order.indexOf(teamId) !== -1; })[0];
    if (!c) return null;
    // provisional standings are alphabetical: order by winning percentage instead
    var rows = st.standings.teams, order = c.order.slice().sort(function (a, b) {
      var ra = rows[a], rb = rows[b], pa = ra.w + ra.l ? ra.w / (ra.w + ra.l) : 0.5, pb = rb.w + rb.l ? rb.w / (rb.w + rb.l) : 0.5;
      return st.standings.provisional ? pb - pa : 0;
    });
    return order.indexOf(teamId) + 1;
  }
  function last10(save, teamId) {
    var s = seasonRec(save);
    if (!s) return { w: 0, l: 0 };
    var games = s.games.filter(function (g) { return g.phase === 'regular' && g.status === 'final' && (g.homeId === teamId || g.awayId === teamId); }).slice(-10);
    var w = games.filter(function (g) { return (g.homeId === teamId) === (g.homeScore > g.awayScore); }).length;
    return { w: w, l: games.length - w };
  }
  function userGamesFinal(save) {
    var s = seasonRec(save), id = save.userTeamId;
    if (!s) return 0;
    return s.games.filter(function (g) { return g.status === 'final' && g.phase !== 'preseason' && (g.homeId === id || g.awayId === id); }).length;
  }
  function payrollOf(save, teamId) { return deps().Contracts.teamPayroll(save, teamId) || 0; }
  function capOf(save) { return save.finances && save.finances.config ? save.finances.config.salaryCap : 0; }
  function taxOf(save) { return save.finances && save.finances.config ? save.finances.config.luxuryTax : 0; }
  function seasonComplete(save) { var s = seasonRec(save); return !!(s && s.postseason && s.postseason.champion); }
  function reachedFinals(save, teamId) {
    var s = seasonRec(save);
    return !!(s && (s.series || []).some(function (x) { return x.round === 'finals' && (x.topId === teamId || x.bottomId === teamId); }));
  }
  function wonSeries(save, teamId) {
    var s = seasonRec(save);
    return !!(s && (s.series || []).some(function (x) { return x.round !== 'play-in' && x.winnerId === teamId; }));
  }
  // The playoff field once it's set (every play-in decided): its seeds, first-round byes included
  function playoffField(save) {
    var s = seasonRec(save), sd = s && s.postseason && s.postseason.seeds;
    if (!sd || !Object.keys(sd).length) return null;
    var f = (typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js')).ofSeason(s), Q = Math.pow(2, f.split ? f.rounds - 1 : f.rounds) - (f.split ? f.byes / 2 : f.byes), ids = {};
    if (Object.keys(sd).some(function (p) { return sd[p].length > Q; })) return null;
    Object.keys(sd).forEach(function (p) { sd[p].slice(0, Q).forEach(function (id) { ids[id] = true; }); });
    return ids;
  }
  function inPlayoffs(save, teamId) {
    var ids = playoffField(save);
    return !!(ids && ids[teamId]);
  }
  function eliminated(save, teamId) {
    var s = seasonRec(save);
    if (!s) return false;
    if (s.postseason && s.postseason.champion) return true;
    var lost = (s.series || []).some(function (x) { return x.round !== 'play-in' && x.winnerId && x.winnerId !== teamId && (x.topId === teamId || x.bottomId === teamId); });
    var r1 = !!playoffField(save);          // the field is set (byes included)
    return lost || (r1 && !inPlayoffs(save, teamId));
  }
  function extraFirsts(save) {
    var T = deps().Trades;
    if (!T || !T.picks || !save.draftPicks) return 0;
    var book = T.picks(save), uid = save.userTeamId;
    return Object.keys(book).filter(function (k) { var p = book[k]; return p.round === 1 && p.ownerId === uid && p.originalTeamId !== uid && p.status !== 'used' && p.status !== 'lapsed'; }).length;
  }

  /* --- mandates ------------------------------------------------------------------ */

  function effectiveDirection(save) {
    var g = store(save);
    if (g.direction !== 'auto') return g.direction;
    var T = deps().Trades, dir = 'middle';
    try { dir = T.direction(save, save.userTeamId); } catch (e) { dir = 'middle'; }
    return dir === 'contending' ? 'contending' : dir === 'rebuilding' ? 'rebuilding' : 'retooling';
  }

  function buildMandates(save) {
    var owner = ownerOf(save, save.userTeamId);
    var exp = owner && owner.expectations || {}, out = [], used = {};
    function add(m) { if (m && !used[m.metric.type] && out.length < 3) { used[m.metric.type] = true; out.push(m); } }
    var seasonGames = rules(save).seasonGames || 82;
    var dir = effectiveDirection(save);
    // 1. a result goal from the owner's own season objectives
    var measurable = (exp.season || []).filter(function (o) { return o.metric && ['wins', 'win-pct', 'playoffs', 'conference-seed', 'playoff-round'].indexOf(o.metric.type) !== -1; });
    if (measurable.length) add({ id: 'result', text: measurable[0].text, metric: Object.assign({}, measurable[0].metric), source: 'owner' });
    else if (dir === 'rebuilding') add({ id: 'young', text: 'Give young players (' + CONFIG.young + ' and under) at least ' + Math.round(CONFIG.youngShare * 100) + '% of the minutes.', metric: { type: 'young-minutes', min: CONFIG.youngShare }, source: 'direction' });
    else add({ id: 'result', text: 'Win at least ' + Math.round(seasonGames * 0.45) + ' games.', metric: { type: 'wins', min: Math.round(seasonGames * 0.45) }, source: 'owner' });
    // 2. a financial goal by the owner's spending
    var fin = (exp.financial || []).filter(function (o) { return o.metric; });
    var taxM = fin.filter(function (o) { return o.metric.type === 'tax-allowed'; })[0], profitM = fin.filter(function (o) { return o.metric.type === 'profit'; })[0];
    if (profitM) add({ id: 'profit', text: 'Turn a profit this season.', metric: { type: 'profit', min: 0 }, source: 'owner' });
    else if (taxM && taxM.metric.value !== true) add({ id: 'tax', text: 'Stay under the luxury tax.', metric: { type: 'under-tax' }, source: 'owner' });
    else add({ id: 'attendance', text: 'Fill the arena: average at least 90% of capacity at home.', metric: { type: 'attendance', min: 0.9 }, source: 'owner' });
    // 3. the direction's goal
    if (dir === 'contending') add({ id: 'star', text: 'Acquire a star (a player rated ' + CONFIG.star + '+ OVR).', metric: { type: 'acquire-star', min: CONFIG.star }, source: 'direction' });
    else if (dir === 'rebuilding') {
      add({ id: 'young', text: 'Give young players (' + CONFIG.young + ' and under) at least ' + Math.round(CONFIG.youngShare * 100) + '% of the minutes.', metric: { type: 'young-minutes', min: CONFIG.youngShare }, source: 'direction' });
      add({ id: 'first', text: 'Add another team’s first-round pick.', metric: { type: 'extra-first' }, source: 'direction' });
    } else {
      add({ id: 'winning', text: 'Finish with a winning record.', metric: { type: 'win-pct', min: 0.5 }, source: 'direction' });
      add({ id: 'playin', text: 'Reach at least the play-in.', metric: { type: 'conference-seed', max: 10 }, source: 'direction' });
    }
    if (out.length < 3) add({ id: 'winning', text: 'Finish with a winning record.', metric: { type: 'win-pct', min: 0.5 }, source: 'owner' });
    return out;
  }

  /**
   * Live status of a mandate. -> { status: 'met' | 'failed' | 'on-track' | 'at-risk' | 'pending', detail }
   * final: the season is over (the review), so 'on-track' / 'at-risk' resolve to met / failed.
   */
  function mandateStatus(save, m, final) {
    var d = deps(), uid = save.userTeamId, mt = m.metric, row = standingRow(save, uid), g = row.w + row.l;
    var pct = g ? row.w / g : 0, done = row.complete || final;
    function res(ok, detail, pending) { return { status: ok === true ? 'met' : ok === false ? (done ? 'failed' : 'at-risk') : (pending ? 'pending' : 'on-track'), detail: detail }; }
    switch (mt.type) {
      case 'wins': {
        var pace = g ? Math.round(row.w + row.remaining * pct) : null;
        if (row.w >= mt.min) return res(true, row.w + ' wins (goal ' + mt.min + ').');
        if (done || row.w + row.remaining < mt.min) return { status: done ? 'failed' : 'failed', detail: row.w + ' wins; ' + mt.min + ' is out of reach.' };
        return { status: !g ? 'pending' : pace >= mt.min ? 'on-track' : 'at-risk', detail: row.w + '–' + row.l + (pace != null ? ', on pace for ' + pace + ' wins' : '') + ' (goal ' + mt.min + ').' };
      }
      case 'win-pct': {
        var need = Math.ceil(mt.min * (g + row.remaining));
        if (done) return { status: pct >= mt.min ? 'met' : 'failed', detail: row.w + '–' + row.l + '.' };
        if (row.w >= need && need > 0) return res(true, row.w + '–' + row.l + ': a winning record is locked in.');
        if (row.w + row.remaining < need) return { status: 'failed', detail: row.w + '–' + row.l + ': a winning record is out of reach.' };
        return { status: !g ? 'pending' : pct >= mt.min ? 'on-track' : 'at-risk', detail: row.w + '–' + row.l + '.' };
      }
      case 'conference-seed': {
        var pos = row.confRank || confPosition(row, uid);
        if (done) return { status: pos && pos <= mt.max ? 'met' : 'failed', detail: pos ? 'Finished ' + ordinal(pos) + ' in the conference (goal: top ' + mt.max + ').' : '—' };
        return { status: !g ? 'pending' : pos && pos <= mt.max ? 'on-track' : 'at-risk', detail: pos ? ordinal(pos) + ' in the conference now (goal: top ' + mt.max + ').' : 'No games yet.' };
      }
      case 'playoffs': {
        var r1 = !!playoffField(save);
        if (r1) return { status: inPlayoffs(save, uid) ? 'met' : 'failed', detail: inPlayoffs(save, uid) ? 'In the playoffs.' : 'Missed the playoffs.' };
        if (final) return { status: 'failed', detail: 'Missed the playoffs.' };
        // the playoff race is the pool's: the conference, or the league when seeding is league-wide
        var lw = row.standings && row.standings.format.split === false;
        var p2 = (lw ? row.poolRank : row.confRank) || confPosition(row, uid);
        return { status: !g ? 'pending' : p2 && p2 <= row.perConf ? 'on-track' : 'at-risk', detail: p2 ? ordinal(p2) + ' in the ' + (lw ? 'league' : 'conference') + ' now (top ' + row.perConf + ' make' + (row.standings && row.standings.format.playIn ? ' the postseason' : ' it') + ').' : 'No games yet.' };
      }
      case 'playoff-round': {
        // a first-round bye is an appearance, not a series win: any playoff series won counts
        var reach = mt.reach === 'finals' ? reachedFinals(save, uid) : wonSeries(save, uid);
        var label = mt.reach === 'finals' ? 'reach the Finals' : 'win a playoff series';
        if (reach) return { status: 'met', detail: 'Done: ' + label + '.' };
        if (final || eliminated(save, uid)) return { status: 'failed', detail: 'Eliminated before they could ' + label + '.' };
        var lw3 = row.standings && row.standings.format.split === false;
        var p3 = (lw3 ? row.poolRank : row.confRank) || confPosition(row, uid);
        return { status: !g ? 'pending' : p3 && p3 <= Math.max(2, Math.round(row.perConf / 2)) ? 'on-track' : 'at-risk', detail: p3 ? ordinal(p3) + ' in the ' + (lw3 ? 'league' : 'conference') + ' now.' : 'No games yet.' };
      }
      case 'under-tax': {
        var pay = payrollOf(save, uid), tax = taxOf(save);
        if (!tax) return { status: 'pending', detail: '—' };
        var ok = pay <= tax;
        return { status: ok ? (final ? 'met' : 'on-track') : (final ? 'failed' : 'at-risk'), detail: (ok ? 'Under' : 'Over') + ' the tax line by ' + money(Math.abs(tax - pay)) + '.' };
      }
      case 'profit': {
        var sm = d.FF && d.FF.summary ? safe(function () { return d.FF.summary(save, uid); }) : null;
        if (!sm) return { status: 'pending', detail: 'Unavailable.' };
        return { status: sm.net >= 0 ? (final ? 'met' : 'on-track') : (final ? 'failed' : 'at-risk'), detail: 'Net ' + (sm.net >= 0 ? '+' : '−') + money(Math.abs(sm.net)) + ' so far.' };
      }
      case 'attendance': {
        var sa = d.FF && d.FF.summary ? safe(function () { return d.FF.summary(save, uid); }) : null;
        var occ = sa && sa.attendance ? sa.attendance.occupancy : null;
        if (occ == null || !sa.attendance.homeGames) return { status: final ? 'failed' : 'pending', detail: 'No home games yet.' };
        return { status: occ >= mt.min ? (final ? 'met' : 'on-track') : (final ? 'failed' : 'at-risk'), detail: Math.round(occ * 100) + '% of capacity (goal ' + Math.round(mt.min * 100) + '%).' };
      }
      case 'acquire-star': {
        var star = acquiredStar(save, mt.min);
        if (star) return { status: 'met', detail: 'Acquired ' + fullName(star) + ' (' + star.overall + ' OVR).' };
        return { status: final ? 'failed' : 'pending', detail: 'No ' + mt.min + '+ player acquired this season yet.' };
      }
      case 'young-minutes': {
        var share = youngShare(save);
        if (share == null) return { status: final ? 'failed' : 'pending', detail: 'No minutes played yet.' };
        return { status: share >= mt.min ? (final ? 'met' : 'on-track') : (final ? 'failed' : 'at-risk'), detail: Math.round(share * 100) + '% of minutes to players ' + CONFIG.young + ' and under (goal ' + Math.round(mt.min * 100) + '%).' };
      }
      case 'extra-first': {
        var base = (store(save).seasons[save.calendar.seasonYear] || {}).baseline || { firsts: 0 };
        var now = extraFirsts(save);
        if (now > base.firsts) return { status: 'met', detail: 'Added another team’s first-round pick.' };
        return { status: final ? 'failed' : 'pending', detail: 'No new first-round pick yet.' };
      }
    }
    return { status: 'pending', detail: '—' };
  }
  function safe(f) { try { return f(); } catch (e) { return null; } }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function money(v) { var a = Math.abs(v); return '$' + (a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 1e3 ? Math.round(a / 1e3) + 'K' : Math.round(a)); }

  function acquiredStar(save, min) {
    var uid = save.userTeamId, Y = save.calendar.seasonYear, s = store(save).seasons[Y];
    var since = s && s.from || null;
    var tx = (save.transactions && save.transactions.items || []).filter(function (t) {
      return !t.preDynasty && t.seasonYear === Y && (t.toTeamIds || []).indexOf(uid) !== -1 && /^(trade|signed|signed-free-agent|claimed|signed-rookie-scale|signed-undrafted|drafted)/.test(t.type) && (!since || t.date >= since);
    });
    var ids = {}; tx.forEach(function (t) { (t.playerIds || []).forEach(function (id) { ids[id] = true; }); });
    return roster(save, uid).filter(function (p) { return ids[p.id] && p.overall >= min; }).sort(function (a, b) { return b.overall - a.overall; })[0] || null;
  }
  function youngShare(save) {
    var st = save.stats && save.stats.season && save.stats.season.players;
    if (!st) return null;
    var tot = 0, young = 0;
    roster(save, save.userTeamId).forEach(function (p) { var m = st[p.id] ? st[p.id].min || 0 : 0; tot += m; if (p.age <= CONFIG.young) young += m; });
    return tot > 0 ? young / tot : null;
  }

  /** This season's mandates with live status. */
  function mandates(save, final) {
    ensure(save);
    var s = store(save).seasons[save.calendar.seasonYear];
    return (s ? s.mandates : []).map(function (m) { return Object.assign({}, m, mandateStatus(save, m, final)); });
  }

  /* --- approval ------------------------------------------------------------------ */

  function expectedPct(save, owner, dir) {
    var O = deps().Ownership, tier = owner && owner.expectations && owner.expectations.tier;
    var base = O && O.TIERS && O.TIERS[tier] ? O.TIERS[tier].targetWins / 82 : 0.5;
    var d = CONFIG.direction[dir] || CONFIG.direction.retooling;
    return clamp(base + d.expect, 0.2, 0.8);
  }

  /** The target approval now and its parts. -> { target, parts: [{ label, value }] } */
  function target(save) {
    var g = store(save), uid = save.userTeamId, owner = ownerOf(save, uid), row = standingRow(save, uid);
    var dir = effectiveDirection(save), dc = CONFIG.direction[dir] || CONFIG.direction.retooling;
    var gp = row.w + row.l, pct = gp ? row.w / gp : 0, exp = expectedPct(save, owner, dir), parts = [];
    var w = clamp(gp / CONFIG.record.fullAt, 0, 1);
    var recordPts = gp ? clamp((pct - exp) * CONFIG.record.scale * dc.weight * w, -CONFIG.record.max, CONFIG.record.max) : 0;
    parts.push({ id: 'record', label: 'Record vs expectations (' + Math.round(exp * 100) + '% wins expected' + (dir !== 'retooling' ? ', ' + dc.label.toLowerCase() : '') + ')', value: round1(recordPts) });
    var l10 = last10(save, uid), formPts = l10.w + l10.l >= 5 ? clamp((l10.w - (l10.w + l10.l) / 2) * CONFIG.last10, -6, 6) : 0;
    parts.push({ id: 'form', label: 'Recent form (last ' + (l10.w + l10.l) + ': ' + l10.w + '–' + l10.l + ')', value: round1(formPts) });
    var pay = payrollOf(save, uid), cap = capOf(save), tax = taxOf(save), spend = owner && owner.traits ? owner.traits.spending : 50, payPts = 0;
    if (gp >= 10 && tax && pay > tax && pct < 0.5) payPts = -CONFIG.payroll.taxLoser * (1.5 - spend / 100);
    else if (gp >= 10 && cap && pay <= cap && pct >= 0.5) payPts = CONFIG.payroll.capWinner;
    parts.push({ id: 'payroll', label: 'Payroll efficiency', value: round1(payPts) });
    var mPts = 0;
    mandates(save).forEach(function (m) {
      mPts += m.status === 'met' ? CONFIG.mandate.met : m.status === 'on-track' ? CONFIG.mandate.onTrack : m.status === 'at-risk' ? CONFIG.mandate.atRisk : m.status === 'failed' ? CONFIG.mandate.failed : 0;
    });
    parts.push({ id: 'mandates', label: 'Owner mandates', value: round1(mPts) });
    parts.push({ id: 'standing', label: 'Past seasons', value: round1(g.standing) });
    var t = clamp(CONFIG.base + recordPts + formPts + payPts + mPts + g.standing, 0, 100);
    return { target: round1(t), parts: parts };
  }

  function approval(save) {
    var o = ownerOf(save, save.userTeamId), g = save.gmOffice;
    if (!o || typeof o.confidence !== 'number') return null;
    return g && typeof g.approvalExact === 'number' && Math.round(g.approvalExact) === o.confidence ? g.approvalExact : o.confidence;
  }
  function setApproval(save, o, v) {
    v = round1(clamp(v, 0, 100));
    store(save).approvalExact = v;
    o.confidence = Math.round(v);
    return v;
  }

  /** Job security from approval and the contract. */
  function security(save) {
    var a = approval(save), g = store(save), Y = save.calendar.seasonYear, left = g.contract ? Math.max(0, g.contract.endSeason - Y + 1) : null;
    var level = a == null ? null : a < CONFIG.ultimatum ? 'ultimatum' : a < CONFIG.hotSeat ? 'hot-seat' : a < CONFIG.renewAt ? 'uncertain' : a >= 75 ? 'secure' : 'stable';
    var label = { ultimatum: 'Ultimatum', 'hot-seat': 'Hot Seat', uncertain: 'Uncertain', stable: 'Stable', secure: 'Secure' }[level] || '—';
    var note = level === 'ultimatum' ? 'Approval is below ' + CONFIG.fireBelow + ': without a turnaround you will be fired at the end of the season.'
      : level === 'hot-seat' ? 'The owner is losing patience. Below ' + CONFIG.fireBelow + ' at the end of the season, you’re fired.'
      : left === 1 && a < CONFIG.renewAt ? 'This is the last season of your deal: you need ' + CONFIG.renewAt + '% approval to be renewed.'
      : left === 1 ? 'Final season of your deal; at this approval the owner would renew it.' : null;
    return { approval: a, level: level, label: label, note: note, yearsLeft: left, contract: g.contract };
  }

  // One capped step toward the target after each completed game of the user's team
  function stepApproval(save, date) {
    var o = ownerOf(save, save.userTeamId);
    if (!o) return;
    var t = target(save).target, pat = o.traits ? o.traits.patience : 50;
    var rate = CONFIG.step.rate[0] + (CONFIG.step.rate[1] - CONFIG.step.rate[0]) * clamp(pat / 100, 0, 1);
    var cur = approval(save); if (cur == null) cur = 75;
    var next = cur + clamp((t - cur) * rate, -CONFIG.step.max, CONFIG.step.max);
    var v = setApproval(save, o, next);
    var h = o.confidenceHistory = Array.isArray(o.confidenceHistory) ? o.confidenceHistory : [];
    var last = h[h.length - 1];
    if (!last || last.date !== date) h.push({ date: date, value: v });
    else last.value = v;
    if (h.length > 400) h.splice(0, h.length - 400);
  }

  function hotSeatNews(save, date) {
    var s = store(save).seasons[save.calendar.seasonYear], a = approval(save);
    if (!s || a == null) return;
    var level = a < CONFIG.ultimatum ? 'ultimatum' : a < CONFIG.hotSeat ? 'hot-seat' : null;
    if (!level || s.hotSeat === level || (s.hotSeat === 'ultimatum' && level === 'hot-seat')) return;
    s.hotSeat = level;
    var t = teamById(save, save.userTeamId), o = ownerOf(save, save.userTeamId), gm = save.gm && save.gm.name || 'The GM';
    story(save, 'gm-hotseat:' + save.calendar.seasonYear + ':' + save.userTeamId + ':' + level, {
      category: 'gm-change', importance: level === 'ultimatum' ? 3 : 2, teamIds: [save.userTeamId], playerIds: [],
      headline: level === 'ultimatum' ? gm + ' is on notice in ' + t.city + ': ' + (o ? o.name : 'ownership') + ' wants results now.' : gm + '’s seat is getting hot with the ' + t.fullName + '.',
      body: 'Owner approval has fallen to ' + Math.round(a) + '%. ' + (level === 'ultimatum' ? 'Below ' + CONFIG.fireBelow + '% at season’s end, the GM will be fired.' : 'The front office needs to turn things around.')
    });
  }

  /* --- daily ------------------------------------------------------------------------ */

  /** From HDGameSim.advanceDay (after the day's games): approval, warnings, the season review. */
  function process(save, date) {
    if (!save.gmOffice) ensure(save);
    var g = store(save);
    if (g.fired) return;
    ensure(save);
    var n = userGamesFinal(save);
    if (g.games.teamId === save.userTeamId && n > g.games.n) {
      for (var i = g.games.n; i < n; i++) stepApproval(save, date);
      g.games.n = n;
      hotSeatNews(save, date);
    } else if (n < g.games.n) g.games.n = n;
    var s = g.seasons[save.calendar.seasonYear];
    if (s && !s.reviewed && seasonComplete(save)) review(save, date);
  }

  /** The season review (once a champion is crowned). -> review record */
  function review(save, date) {
    var g = store(save), Y = save.calendar.seasonYear, s = seasonState(save, Y), uid = save.userTeamId, o = ownerOf(save, uid);
    if (s.reviewed) return null;
    var ms = mandates(save, true), delta = 0;
    var harsh = 1.2 - (o && o.traits ? o.traits.patience : 50) / 100 * 0.4;
    ms.forEach(function (m) { delta += m.status === 'met' ? CONFIG.review.met : m.status === 'failed' ? CONFIG.review.failed * harsh : 0; });
    g.standing = round1(clamp(g.standing * CONFIG.review.decay + delta, -CONFIG.review.max, CONFIG.review.max));
    if (o) setApproval(save, o, approval(save) + delta * 0.5);
    var a = approval(save), last = g.contract && g.contract.endSeason <= Y, outcome;
    if (a < CONFIG.fireBelow) outcome = 'fired';
    else if (last && a < CONFIG.renewAt) outcome = 'not-renewed';
    else if (last) outcome = 'renewed';
    else outcome = 'retained';
    var rec = { seasonYear: Y, teamId: uid, date: date, approval: a, mandates: ms.map(function (m) { return { id: m.id, text: m.text, status: m.status, detail: m.detail }; }), outcome: outcome, delta: round1(delta) };
    g.reviews.push(rec);
    s.reviewed = true;
    var t = teamById(save, uid), gm = save.gm && save.gm.name || 'The GM';
    if (outcome === 'renewed') {
      g.contract = { teamId: uid, startSeason: Y + 1, endSeason: Y + CONFIG.renewYears, signed: date };
      story(save, 'gm-renewed:' + Y + ':' + uid, { category: 'gm-change', importance: 2, teamIds: [uid], playerIds: [],
        headline: 'The ' + t.fullName + ' extend GM ' + gm + ' through ' + seasonLabel(save, Y + CONFIG.renewYears) + '.',
        body: (o ? o.name : 'Ownership') + ' rewarded the front office with a new ' + CONFIG.renewYears + '-season deal (owner approval ' + Math.round(a) + '%).' });
    } else if (outcome === 'fired' || outcome === 'not-renewed') {
      fire(save, date, outcome);
    }
    return rec;
  }
  function seasonLabel(save, Y) { var S = deps().Season; return S && S.label ? S.label(Y) : String(Y); }

  /* --- firing and new jobs ------------------------------------------------------------ */

  function fire(save, date, reason) {
    var g = store(save), uid = save.userTeamId, t = teamById(save, uid), o = ownerOf(save, uid), Y = save.calendar.seasonYear;
    var h = g.history[g.history.length - 1];
    if (h && h.teamId === uid && !h.to) { h.to = date; h.end = reason; }
    g.fired = { date: date, seasonYear: Y, teamId: uid, reason: reason, offers: jobOffers(save, uid) };
    var gm = save.gm && save.gm.name || 'The GM';
    story(save, 'gm-fired:' + Y + ':' + uid, { category: 'gm-change', importance: 3, teamIds: [uid], playerIds: [],
      headline: reason === 'not-renewed' ? 'The ' + t.fullName + ' won’t renew GM ' + gm + '’s contract.' : 'The ' + t.fullName + ' fire GM ' + gm + '.',
      body: (o ? o.name : 'Ownership') + ' made the change after the ' + seasonLabel(save, Y) + ' season (owner approval ' + Math.round(approval(save) || 0) + '%).' });
  }

  // Teams with an opening: the bottom of the league by record and roster, a seeded few;
  // a strong record of meeting mandates opens better jobs.
  function jobOffers(save, exceptId) {
    var g = store(save), r = deps().R.rng('gm-offers:' + g.seed + ':' + save.calendar.seasonYear + ':' + exceptId);
    var rows = save.teams.filter(function (t) { return t.id !== exceptId; }).map(function (t) {
      var st = save.standings && save.standings[t.id] || { wins: 0, losses: 0 }, gp = st.wins + st.losses;
      var top = roster(save, t.id).map(function (p) { return p.overall; }).sort(function (a, b) { return b - a; }).slice(0, 8);
      var str = top.length ? top.reduce(function (a, b) { return a + b; }, 0) / top.length : 0;
      return { id: t.id, score: (gp ? st.wins / gp : 0.5) * 0.6 + str / 100 * 0.4 + r.next() * 0.08 };
    }).sort(function (a, b) { return a.score - b.score; });
    var met = g.reviews.reduce(function (a, x) { return a + x.mandates.filter(function (m) { return m.status === 'met'; }).length; }, 0);
    var failed = g.reviews.reduce(function (a, x) { return a + x.mandates.filter(function (m) { return m.status === 'failed'; }).length; }, 0);
    var reach = clamp(0.35 + (met - failed) * 0.04, 0.25, 0.6);
    var pool = rows.slice(0, Math.max(CONFIG.offers, Math.round(rows.length * reach)));
    return r.shuffle(pool.map(function (x) { return x.id; })).slice(0, CONFIG.offers);
  }

  /** A job offer's card data. */
  function offerInfo(save, teamId) {
    var t = teamById(save, teamId), o = ownerOf(save, teamId), st = save.standings && save.standings[teamId] || { wins: 0, losses: 0 };
    var top = roster(save, teamId).slice().sort(function (a, b) { return b.overall - a.overall; });
    return { teamId: teamId, team: t, owner: o, wins: st.wins, losses: st.losses, best: top[0] || null, payroll: payrollOf(save, teamId),
      strength: top.length ? Math.round(top.slice(0, 8).reduce(function (a, p) { return a + p.overall; }, 0) / Math.min(8, top.length)) : null, years: CONFIG.renewYears };
  }

  /**
   * Take a job offer after being fired: the user now runs `teamId`. User-only state tied to the
   * old team is settled (trading block, untouchables, pending trade offers, offer sheets waiting on
   * the old team are decided as a CPU team would, waiver claims withdrawn). -> { ok, reason }
   */
  function acceptJob(save, teamId) {
    var g = store(save);
    if (!g.fired) return { ok: false, reason: 'not-fired' };
    if (g.fired.offers.indexOf(teamId) === -1) return { ok: false, reason: 'not-offered' };
    var old = save.userTeamId;
    moveTo(save, teamId, 'hired');
    g.fired = null;
    var t = teamById(save, teamId), gm = save.gm && save.gm.name || 'The GM';
    story(save, 'gm-hired:' + save.calendar.seasonYear + ':' + teamId, { category: 'gm-change', importance: 3, teamIds: [teamId], playerIds: [],
      headline: 'The ' + t.fullName + ' hire ' + gm + ' as general manager.',
      body: gm + ', formerly of the ' + (teamById(save, old) || {}).fullName + ', signs a ' + CONFIG.renewYears + '-season deal to run the front office.' });
    return { ok: true };
  }

  /**
   * Take over a new expansion franchise (HDExpansion, on its expansion-draft day): the user leaves
   * the current team (a CPU GM runs it from now on) and runs `teamId`. Career history, reviews and
   * standing are kept; user-only state tied to the old team is settled as in acceptJob. -> { ok, reason }
   */
  function takeExpansion(save, teamId) {
    var g = store(save), old = save.userTeamId;
    if (g.fired) return { ok: false, reason: 'fired' };
    if (!teamById(save, teamId) || teamId === old) return { ok: false, reason: 'invalid' };
    var h = g.history[g.history.length - 1];
    if (h && h.teamId === old && !h.to) { h.to = today(save); h.end = 'expansion'; }
    moveTo(save, teamId, 'expansion');
    var t = teamById(save, teamId), gm = save.gm && save.gm.name || 'The GM';
    story(save, 'gm-expansion:' + teamId, { category: 'gm-change', importance: 3, teamIds: [teamId, old], playerIds: [],
      headline: gm + ' leaves the ' + (teamById(save, old) || {}).fullName + ' to run the expansion ' + t.fullName + '.',
      body: gm + ' signs a ' + CONFIG.renewYears + '-season deal to build the ' + t.fullName + ' from their expansion draft on.' });
    return { ok: true };
  }

  // The user now runs `teamId` (a new GM deal, a fresh owner relationship); the old team's
  // user-only state is settled: trading block, untouchables and pending offers dropped, waiver
  // claims withdrawn, offer sheets it had to match decided as a CPU team would.
  function moveTo(save, teamId, reason, restore) {
    var ctl = reason === 'control';      // switching between franchises the user controls (Commissioner Mode)
    var g = store(save), d = deps(), old = save.userTeamId, date = today(save), Y = save.calendar.seasonYear;
    if (save.trades) {
      save.trades.block = { players: [], picks: [], preference: save.trades.block && save.trades.block.preference || null, position: null };
      save.trades.untouchable = [];
      (save.trades.proposals || []).forEach(function (p) { if (p.status === 'pending') { p.status = 'invalid'; p.note = 'GM change'; p.resolved = date; } });
    }
    if (!ctl) (save.freeAgents || []).forEach(function (p) { if (p.fa && p.fa.waivers && Array.isArray(p.fa.waivers.claims)) p.fa.waivers.claims = p.fa.waivers.claims.filter(function (x) { return x !== old; }); });
    save.userTeamId = teamId;
    if (save.gm) save.gm.teamId = teamId;
    save.teams.forEach(function (t) { t.control = t.id === teamId ? 'human' : 'cpu'; });
    if (!ctl && d.FA && d.FA.processSheets) safe(function () { d.FA.processSheets(save, null, true); });
    g.history.push({ teamId: teamId, from: date, to: null, reason: reason });
    g.contract = restore && restore.contract ? restore.contract : { teamId: teamId, startSeason: Y + 1, endSeason: Y + CONFIG.renewYears, signed: date };
    g.direction = restore && restore.direction || 'auto'; g.directionSince = restore && restore.directionSince || null;
    g.games = { teamId: teamId, n: userGamesFinal(save) };
    if (restore && restore.seasonYear === Y && restore.season) g.seasons[Y] = restore.season;
    else if (reason === 'hired' || reason === 'commissioner' || ctl) {
      if (reason === 'hired') g.standing = 0;
      g.seasons[Y] = { teamId: teamId, mandates: [], baseline: { firsts: extraFirsts(save) }, reviewed: true, hotSeat: null };
    }
    if (ctl && restore) return;                           // back to a franchise you control: its owner's view stands
    var oldOwner = ctl ? null : ownerOf(save, old);
    if (oldOwner) oldOwner.confidence = 75;                // a fresh start for whoever replaces you there
    var o = ownerOf(save, teamId);
    if (o) {
      setApproval(save, o, 70);
      o.confidenceHistory = [{ date: date, value: 70 }];
      if (!o.welcomeMessage && reason !== 'commissioner' && !ctl) o.welcomeMessage = reason === 'hired'
        ? 'Welcome to the organization, ' + (save.gm && save.gm.name || 'GM') + '. We know how your last job ended; we’re giving you a fresh start here. Show us a plan and results.'
        : 'Welcome to the organization, ' + (save.gm && save.gm.name || 'GM') + '. We’re starting from nothing: build us a team through the expansion draft and show us a plan.';
    }
  }

  /* --- direction ------------------------------------------------------------------------ */

  function directionState(save) {
    var g = store(save), d = deps(), next = null;
    if (g.directionSince && d.Season.addDays) next = d.Season.addDays(g.directionSince, CONFIG.directionDays);
    var locked = !!(next && next > today(save));
    return { value: g.direction, effective: effectiveDirection(save), since: g.directionSince || null, nextChange: locked ? next : null, locked: locked };
  }
  /** Declare a franchise direction ('auto' | 'contending' | 'retooling' | 'rebuilding'). -> { ok, reason } */
  function setDirection(save, value) {
    var g = store(save);
    if (DIRECTIONS.indexOf(value) === -1) return { ok: false, reason: 'invalid' };
    if (value === g.direction) return { ok: true, unchanged: true };
    var st = directionState(save);
    if (st.locked) return { ok: false, reason: 'cooldown', until: st.nextChange };
    g.direction = value; g.directionSince = today(save);
    return { ok: true };
  }
  /** HDTrades: the win-now value for the user's team when a direction is declared, else null. */
  function tradeLean(save, teamId) {
    var g = save && save.gmOffice;
    if (!g || g.fired || teamId !== save.userTeamId || !g.direction || g.direction === 'auto') return null;
    var dc = CONFIG.direction[g.direction];
    return dc ? { wn: dc.wn, dir: g.direction === 'retooling' ? 'middle' : g.direction } : null;
  }

  /* --- snapshots ------------------------------------------------------------------------ */

  /** Payroll, cap and tax status of the user's team. */
  function capSnapshot(save) {
    var uid = save.userTeamId, pay = payrollOf(save, uid), cap = capOf(save), tax = taxOf(save);
    var fc = (save.finances && save.finances.config) || {}, taxOn = fc.taxEnabled !== false, capOn = fc.capType !== 'none';
    var status = pay > tax && taxOn ? 'taxpayer' : pay > cap && capOn ? 'over-cap' : 'under-cap';
    return { payroll: pay, cap: cap, tax: tax, capSpace: cap - pay, taxRoom: tax - pay, status: status,
      label: { taxpayer: 'Taxpayer', 'over-cap': taxOn ? 'Over the cap · under the tax' : 'Over the cap', 'under-cap': capOn ? 'Under the cap' : 'No salary cap' }[status] };
  }
  /** The user's trading block players (for the carousel) and pending incoming offers. */
  function blockSnapshot(save) {
    var T = deps().Trades, s = save.trades;
    var players = s && s.block ? s.block.players.map(function (id) { return (save.players || []).filter(function (p) { return p.id === id; })[0]; }).filter(Boolean) : [];
    var pending = 0;
    if (T && save.trades) pending = safe(function () { return T.proposals(save, { pending: true }).length; }) || 0;
    var W = T && save.trades ? safe(function () { return T.tradeWindow(save); }) : null;
    return { players: players, picks: s && s.block ? s.block.picks.length : 0, pending: pending, window: W || null };
  }

  /* --- inbox ----------------------------------------------------------------------------- */

  var KINDS = Object.freeze({
    trade: 'Trade offers', contract: 'Contracts & agents', 'playing-time': 'Playing time', coach: 'Coach', owner: 'Owner'
  });

  /** Decisions waiting on the GM, newest first. -> [{ key, kind, date, title, text, section, level }] */
  function inbox(save, opts) {
    ensure(save);
    var d = deps(), uid = save.userTeamId, items = [], date = today(save), g = store(save);
    // trade offers
    if (d.Trades && save.trades) {
      (safe(function () { return d.Trades.proposals(save, { pending: true }); }) || []).forEach(function (x) {
        var p = x.proposal, t = teamById(save, p.teamId);
        items.push({ key: 'trade:' + p.id, kind: 'trade', date: p.date, level: 'action', section: 'trades',
          title: (p.kind === 'counter' ? 'Counteroffer' : 'Trade offer') + ' from the ' + (t ? t.fullName : 'a team'),
          text: (p.message || '') + (p.expires ? ' Expires ' + d.Season.formatDate(p.expires, 'medium') + '.' : '') });
      });
    }
    // the trade deadline: deadline week, through deadline day (no deadline → nothing)
    if (d.Trades && save.trades && save.calendar.phase === 'regular-season') {
      var W = safe(function () { return d.Trades.tradeWindow(save); });
      var left = W && W.open && W.deadline ? d.Season.daysBetween(date, W.deadline) : null;
      if (left != null && left >= 0 && left <= 7) {
        items.push({ key: 'deadline:' + save.calendar.seasonYear + ':' + (left === 0 ? 'day' : left === 1 ? 'eve' : 'week'), kind: 'trade', date: date, level: left <= 1 ? 'action' : 'warn', section: 'trades',
          title: left === 0 ? 'Trade deadline day' : left === 1 ? 'The trade deadline is tomorrow' : 'The trade deadline is ' + left + ' days away',
          text: 'Trades can be completed through ' + d.Season.formatDate(W.deadline, 'medium') + '. After that, no trades until the season is over.' });
      }
    }
    // offer sheets to match, agents' demands on expiring deals
    if (d.FA && save.freeAgency) {
      (save.freeAgents || []).forEach(function (p) {
        if (!p.fa || !p.fa.sheet) return;
        var st = safe(function () { return d.FA.status(save, p); });
        if (!st || st.rightsTeamId !== uid) return;
        var sheetTeam = teamById(save, p.fa.sheet.teamId);
        items.push({ key: 'sheet:' + p.id + ':' + p.fa.sheet.decides, kind: 'contract', date: p.fa.sheet.date || date, level: 'action', section: 'free-agents',
          title: 'Match or decline: ' + fullName(p) + '’s offer sheet', text: (sheetTeam ? 'The ' + sheetTeam.fullName : 'Another team') + ' signed ' + d.Personnel.pronoun(p, 'object') + ' to an offer sheet. Decide by ' + d.Season.formatDate(p.fa.sheet.decides, 'medium') + '.' });
      });
      {
        (safe(function () { return d.FA.upcoming(save); }) || []).filter(function (u) { return u.player.teamId === uid && u.kind === 'expiring'; }).slice(0, 6).forEach(function (u) {
          var dm = safe(function () { return d.FA.demand(save, u.player); });
          if (!dm) return;
          var agent = save.freeAgency.agents && save.freeAgency.agents.length ? safe(function () { return d.FA.agentFor(save, u.player); }) : null;
          items.push({ key: 'demand:' + u.player.id + ':' + save.calendar.seasonYear, kind: 'contract', date: date, level: 'info', section: 'free-agents',
            title: (agent && agent.name ? agent.name + ', agent for ' : 'The agent for ') + fullName(u.player) + ', wants a new deal',
            text: d.Personnel.pronoun(u.player, 'possessive', { cap: true }) + ' contract expires after this season (' + u.type + '). Asking about ' + money(dm.salary) + ' a year for ' + dm.years + ' year' + (dm.years === 1 ? '' : 's') + '.' });
        });
      }
    }
    // playing-time complaints and trade requests
    var cutoff = d.Season.addDays ? d.Season.addDays(date, -CONFIG.complaintDays) : null;
    ((save.morale && save.morale.complaints) || []).filter(function (c) { return c.teamId === uid && (!cutoff || c.date >= cutoff); }).forEach(function (c) {
      var p = (save.players || []).filter(function (x) { return x.id === c.playerId && x.teamId === uid; })[0];
      if (!p) return;
      items.push({ key: 'morale:' + c.kind + ':' + c.playerId + ':' + c.date, kind: 'playing-time', date: c.date, level: c.kind === 'trade-request' ? 'action' : 'warn', section: 'rotations',
        title: c.kind === 'trade-request' ? fullName(p) + ' has requested a trade' : fullName(p) + ' wants more minutes', text: fullName(p) + ' ' + c.text });
    });
    // the head coach on roster fit
    if (d.Morale && d.Morale.lockerRoomReport) {
      var rep = safe(function () { return d.Morale.lockerRoomReport(save, uid); });
      var coach = d.Coaches && d.Coaches.forTeam ? safe(function () { return d.Coaches.forTeam(save, uid); }) : null;
      var who = coach ? 'Coach ' + coach.lastName : 'Your coach';
      (rep ? rep.issues : []).filter(function (x) { return x.level !== 'ok'; }).forEach(function (x, i) {
        items.push({ key: 'coach:' + save.calendar.seasonYear + ':' + hash(x.text), kind: 'coach', date: date, level: x.level === 'risk' ? 'action' : 'warn', section: 'rotations',
          title: who + ' on the roster', text: x.text });
      });
    }
    // the owner
    var sec = security(save);
    if (sec.level === 'hot-seat' || sec.level === 'ultimatum') {
      items.push({ key: 'owner:' + sec.level + ':' + save.calendar.seasonYear, kind: 'owner', date: date, level: 'action', section: 'front-office', title: sec.level === 'ultimatum' ? 'Ultimatum from ownership' : 'You’re on the Hot Seat', text: sec.note });
    }
    mandates(save).filter(function (m) { return m.status === 'at-risk'; }).forEach(function (m) {
      items.push({ key: 'mandate:' + save.calendar.seasonYear + ':' + m.id, kind: 'owner', date: date, level: 'warn', section: 'front-office', title: 'Mandate at risk: ' + m.text, text: m.detail });
    });
    items.forEach(function (x) { x.dismissed = !!g.dismissed[x.key]; });
    var list = items.filter(function (x) { return (!opts || !opts.kind || x.kind === opts.kind) && (opts && opts.all || !x.dismissed); });
    return list.sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || (a.level === 'action' ? -1 : 0); });
  }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function dismiss(save, key) { store(save).dismissed[key] = today(save); var k = Object.keys(store(save).dismissed); if (k.length > 300) delete store(save).dismissed[k[0]]; }

  /* --- season hooks ------------------------------------------------------------------------ */

  /** HDGameSim.startNextSeason: new season state; dismissed items and old seasons pruned. */
  function onNewSeason(save) {
    var g = store(save), Y = save.calendar.seasonYear;
    if (g.fired) return save;          // the season can't start until a job is accepted (the shell asks first)
    g.games = { teamId: save.userTeamId, n: 0 };
    g.dismissed = {};
    Object.keys(g.seasons).forEach(function (k) { if (+k < Y - 5) delete g.seasons[k]; });
    seasonState(save, Y).from = today(save);
    return save;
  }

  /** True while a fired GM hasn't accepted a new job (the season can't advance). */
  /** Commissioner Mode (scripts/commissioner.js): the user runs `teamId` from today. -> { ok, reason } */
  function commissionerMove(save, teamId) {
    var g = store(save), old = save.userTeamId;
    if (!teamById(save, teamId) || teamId === old) return { ok: false, reason: 'invalid' };
    var h = g.history[g.history.length - 1];
    if (h && h.teamId === old && !h.to) { h.to = today(save); h.end = 'commissioner'; }
    g.fired = null;
    moveTo(save, teamId, 'commissioner');
    return { ok: true };
  }
  /**
   * Commissioner Mode, several franchises: the user moves to another franchise they control.
   * Their waiver claims and offer sheets stay with the team they leave; `restore` (from
   * officeState when they last left `teamId`) brings back its contract, direction, this
   * season's mandates and the owner's view. -> { ok, office } (office: the state left behind)
   */
  function controlMove(save, teamId, restore) {
    var g = store(save), old = save.userTeamId;
    if (!teamById(save, teamId) || teamId === old || g.fired) return { ok: false, reason: 'invalid' };
    var office = officeState(save);
    var h = g.history[g.history.length - 1];
    if (h && h.teamId === old && !h.to) { h.to = today(save); h.end = 'commissioner'; }
    moveTo(save, teamId, 'control', restore || null);
    return { ok: true, office: office };
  }
  function officeState(save) {
    var g = store(save), Y = save.calendar.seasonYear, cp = function (x) { return x == null ? null : JSON.parse(JSON.stringify(x)); };
    return { teamId: save.userTeamId, contract: cp(g.contract), direction: g.direction, directionSince: g.directionSince || null, seasonYear: Y, season: cp(g.seasons[Y]) };
  }
  function blocked(save) { return !!(save.gmOffice && save.gmOffice.fired); }

  function overview(save) {
    ensure(save);
    return { approval: approval(save), target: target(save), security: security(save), cap: capSnapshot(save), block: blockSnapshot(save),
      mandates: mandates(save), direction: directionState(save), fired: store(save).fired, reviews: store(save).reviews.slice(-5).reverse(),
      inboxCount: inbox(save).length };
  }

  function isValid(save) {
    var g = save.gmOffice;
    if (!g) return true;
    if (typeof g !== 'object' || DIRECTIONS.indexOf(g.direction) === -1 || typeof g.standing !== 'number') return false;
    if (g.contract && !(g.contract.endSeason >= g.contract.startSeason)) return false;
    if (g.fired && !(Array.isArray(g.fired.offers) && g.fired.offers.every(function (id) { return (save.teams || []).some(function (t) { return t.id === id; }); }))) return false;
    return Array.isArray(g.reviews) && typeof g.seasons === 'object';
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, DIRECTIONS: DIRECTIONS, KINDS: KINDS,
    ensure: ensure, store: store, process: process, review: review, onNewSeason: onNewSeason,
    approval: approval, target: target, security: security, mandates: mandates, mandateStatus: mandateStatus, buildMandates: buildMandates,
    jobOffers: jobOffers, offerInfo: offerInfo, acceptJob: acceptJob, takeExpansion: takeExpansion, commissionerMove: commissionerMove, controlMove: controlMove, officeState: officeState, fire: fire, blocked: blocked,
    directionState: directionState, setDirection: setDirection, effectiveDirection: effectiveDirection, tradeLean: tradeLean,
    capSnapshot: capSnapshot, blockSnapshot: blockSnapshot, inbox: inbox, dismiss: dismiss, overview: overview, isValid: isValid
  };
});
