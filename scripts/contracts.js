/* ==========================================================================
   HOOPS DYNASTY — player contracts (the single source of salary data)
   Everything that needs money for a player — the profile's Finances
   section, the roster, team payroll / cap / tax, and future trades, free
   agency and negotiation — reads from save.contracts:

     save.contracts = {
       version: 1,
       contracts:    { [contractId]: Contract },
       byPlayer:     { [playerId]: [contractId, ...] }    oldest first
       earnings:     { [playerId]: [ { seasonYear, teamId, teamName, amount, kind } ] }
     }

     Contract = {
       id, playerId, type, status,                  // 'active' | 'expired' | 'waived' | 'bought-out' | 'terminated' | 'retired' (endReason 'deceased': endForDeath)
       signingTeamId, signingTeamName,              // franchise that signed it (name as of signing)
       teamId,                                      // franchise currently responsible
       signedDate,                                  // in-game ISO date, or null when unknown (before the league)
       startSeason, endSeason,                      // season START years (2025 = 2025–26)
       preDynasty,                                  // on file when the league began
       years: [ Year ],                             // one per season
       clauses: { tradeBonusPct, noTrade, incentives: [], signingBonus },
       extensions: [ { date, fromSeason, toSeason, total } ],
       dead: [ { seasonYear, teamId, amount } ],    // waived / bought-out money on a team's cap
       term                                         // 10-day deals only: { kind: '10-day' | 'hardship', start, end,
                                                    //   days, games, number, ended?, endReason? } (see data/contract-rules.js)
     }
     Year = {
       seasonYear, salary, capHit,                  // integers (whole dollars); salary != cap hit != guaranteed
       guarantee: 'full' | 'partial' | 'none',      // guarantee status (stored separately from options)
       guaranteedAmount,                            // the guaranteed part when 'partial'
       guaranteeDate,                               // ISO: a 'none' / 'partial' year becomes full after this date
       option: null | 'player' | 'team',            // option status (separate from guarantee)
       optionStatus: null | 'pending' | 'exercised' | 'declined',
       optionDeadline,                              // ISO
       extension,                                   // true for years added by an extension
       paid, paydays                                // earned so far this season, paychecks processed
     }

   Guarantees: a season's guarantee ('full' / 'partial' / 'none') is set per
   season at signing (sign opts.guarantee) and vests in full on its
   guaranteeDate while the deal is active (vestGuarantees, daily from
   HDDynasty.advanceDate; logged 'guarantee-activated'); once full it stays
   full. A season signed after its guarantee date is guaranteed at signing.
   The cap hit is the full salary whatever the guarantee. Released (waive):
   the team owes, and carries as dead money, the larger of the guaranteed
   amount and what he had EARNED to the release date (earnedTo: the season's
   salary × days of the regular season elapsed, never less than paychecks
   already paid), so a non-guaranteed player still gets what he earned.

   10-day contracts (term): one season, the prorated minimum as both salary
   and cap hit, paid day by day over the term (accrueTo) instead of on the
   semi-monthly paydays. endTerm closes one (expiry, or early for a standard
   contract: then salary and cap hit become what he earned); an expired
   10-day deal still counts on that season's payroll.

   Rules live in data/contract-rules.js. Salaries are whole dollars.
   Contract HISTORY is not stored here: every contract event is a record in
   the league's single transaction log (scripts/transactions.js); Contract
   History shows its financial records.

   History is never invented: a dynasty starts with every player's CURRENT
   contract (generated once from league rules, with past signing dates
   only as far back as the deal itself), and salary EARNINGS are recorded
   only for paychecks actually processed in the dynasty. Projected,
   unexercised or future money never counts as earnings.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(
    node ? require('./random.js') : root.HDRandom,
    node ? require('./season.js') : root.HDSeason,
    node ? require('../data/contract-rules.js') : root.HDContractRules,
    node ? require('./transactions.js') : root.HDTransactions
  );
  if (node) module.exports = api;
  else root.HDContracts = api;
})(typeof self !== 'undefined' ? self : this, function (R, Season, Rules, Tx) {
  'use strict';
  // the league's Financial Rules (scripts/financial-rules.js), looked up when used
  function FinRules() { return typeof module === 'object' && module.exports ? require('./financial-rules.js') : self.HDFinancialRules; }
  // maternity leave (scripts/maternity.js): salary protection and cap relief, looked up when used
  function Maternity(save) { return save && save.maternity ? (typeof module === 'object' && module.exports ? require('./maternity.js') : self.HDMaternity) : null; }

  var STORE_VERSION = 2;          // v2: history moved to the transaction log
  var STATUSES = ['active', 'expired', 'waived', 'bought-out', 'terminated', 'retired'];

  /* --- small helpers -------------------------------------------------------- */

  function cmp(a, b) { return Season.compareDates(a, b); }
  function iso(y, m, d) { return Season.isoDate(y, m, d); }
  function cap(save) {
    var c = save.finances && save.finances.config && save.finances.config.salaryCap;
    return typeof c === 'number' && c > 0 ? c : ((save.league && save.league.rules && save.league.rules.salaryCap) || 141000000);
  }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function teamName(save, id) { var t = teamById(save, id); return t ? t.fullName : null; }
  function playerById(save, id) { return (save.players || []).filter(function (p) { return p.id === id; })[0] || null; }

  // Twelve semi-monthly paydays for the season starting in `startYear`
  // the 15th and last day of six in-season months (November–April; single calendar year: May–October)
  function paydays(startYear) { return Season.dates(startYear).paydays.slice(); }
  // a contract season's option deadline: June 29 before it begins (single calendar year: November 29)
  function optionDeadlineFor(seasonYear) { return Season.dates(seasonYear - 1).options; }

  /* --- store ---------------------------------------------------------------- */

  function emptyStore() { return { version: STORE_VERSION, contracts: {}, byPlayer: {}, earnings: {} }; }
  function store(save) { if (!save.contracts) save.contracts = emptyStore(); return save.contracts; }

  function contractsOf(save, playerId) {
    var s = save.contracts;
    if (!s) return [];
    return (s.byPlayer[playerId] || []).map(function (id) { return s.contracts[id]; }).filter(Boolean);
  }
  function activeContract(save, playerId) {
    var list = contractsOf(save, playerId).filter(function (c) { return c.status === 'active'; });
    return list.length ? list[list.length - 1] : null;
  }
  function latestContract(save, playerId) {
    var list = contractsOf(save, playerId);
    return list.length ? list[list.length - 1] : null;
  }

  function addContract(save, c) {
    var s = store(save);
    if (s.contracts[c.id]) return s.contracts[c.id];          // never duplicate
    s.contracts[c.id] = c;
    (s.byPlayer[c.playerId] = s.byPlayer[c.playerId] || []).push(c.id);
    return c;
  }

  /* --- transaction log (scripts/transactions.js) ------------------------------- */

  // Terms of a contract for a transaction record. `years` limits it to some
  // seasons (e.g. the extension years only).
  function terms(c, years) {
    years = (years || c.years).filter(function (y) { return y.optionStatus !== 'declined'; });
    var total = years.reduce(function (s, y) { return s + y.salary; }, 0);
    return {
      total: total,
      years: years.length,
      guaranteed: years.reduce(function (s, y) { return s + guaranteedFor(y); }, 0),
      aav: years.length ? Math.round(total / years.length) : 0,
      contractType: c.type,
      options: years.filter(function (y) { return y.option; }).map(function (y) { return { seasonYear: y.seasonYear, option: y.option }; }),
      firstSeason: years.length ? years[0].seasonYear : c.startSeason,
      lastSeason: years.length ? years[years.length - 1].seasonYear : c.endSeason,
      term: c.term ? { kind: c.term.kind, start: c.term.start, end: c.term.end, number: c.term.number || null } : undefined
    };
  }
  function record(save, entry) {
    var c = entry.contract;
    return Tx.log(save, {
      type: entry.type,
      key: entry.key,
      date: entry.date || null,
      seasonYear: entry.seasonYear,
      playerIds: [entry.playerId || (c && c.playerId)],
      fromTeamIds: entry.from ? [entry.from] : [],
      toTeamIds: entry.to ? [entry.to] : [],
      teamNames: entry.teamNames,
      contractIds: c ? [c.id] : [],
      money: entry.money || null,
      meta: entry.meta || {},
      preDynasty: !!entry.preDynasty
    });
  }

  /* --- contract math --------------------------------------------------------- */

  function isLive(y) { return y.optionStatus !== 'declined'; }
  function liveYears(c) { return c.years.filter(isLive); }

  // Money the player is guaranteed for one season (as the contract stands)
  function guaranteedFor(y) {
    if (!isLive(y)) return 0;
    if (y.option === 'team' && y.optionStatus === 'pending') return 0;      // team can still walk away
    if (y.guarantee === 'none') return 0;
    if (y.guarantee === 'partial') return Math.min(y.salary, y.guaranteedAmount || 0);
    return y.salary;                                                         // full (a pending PLAYER option is the player's call)
  }

  // Regular-season dates of a season (opening night, finale) from the schedule, or null
  function seasonBounds(save, seasonYear) {
    var ss = save.schedule && save.schedule.seasons && save.schedule.seasons[seasonYear];
    var cal = ss && ss.calendar;
    return cal && cal.opening && cal.finale ? { opening: cal.opening, finale: cal.finale, days: Season.daysBetween(cal.opening, cal.finale) + 1 } : null;
  }
  function dayFraction(from, to, date) {
    var total = Season.daysBetween(from, to) + 1;
    return total > 0 ? Math.max(0, Math.min(1, (Season.daysBetween(from, date) + 1) / total)) : 1;
  }
  /**
   * What the player has earned for season `y` by `date`: a 10-day deal by the days of
   * its term, other deals by the days of the regular season elapsed (from the signing date for a deal signed mid-season); never less than
   * the paychecks already paid. Nothing is earned before the season starts.
   */
  // a deal signed during its first season starts earning on the signing date
  function midSeasonStart(c, y, from) {
    return !c.preDynasty && c.signedDate && c.startSeason === y.seasonYear && cmp(c.signedDate, from) > 0 ? c.signedDate : from;
  }
  function earnedTo(save, c, y, date) {
    var paid = y.paid || 0;
    if (!isLive(y)) return paid;
    if (c.term) return Math.max(paid, Math.round(y.salary * dayFraction(c.term.start, c.term.end, date)));
    var b = seasonBounds(save, y.seasonYear);
    if (!b) return paid;
    var start = midSeasonStart(c, y, b.opening);
    if (cmp(date, start) < 0 || cmp(start, b.finale) > 0) return paid;
    return Math.max(paid, Math.round(y.salary * dayFraction(start, b.finale, date)));
  }
  /**
   * Sets one season's guarantee. g: { kind: 'full'|'partial'|'none', pct (partial: share
   * of the salary, 0.1–0.9) }. The season vests on its league guarantee date; signed after
   * that date it is guaranteed now.
   */
  function applyGuarantee(y, g, date) {
    var kind = g && Rules.GUARANTEE_KINDS.indexOf(g.kind) !== -1 ? g.kind : 'full';
    y.guaranteeDate = null; y.guaranteedAmount = null; y.guarantee = 'full';
    if (kind === 'full') return y;
    var due = Rules.guaranteeDate(y.seasonYear);
    if (date && cmp(date, due) >= 0) return y;                      // past the deadline: guaranteed at signing
    y.guarantee = kind;
    y.guaranteeDate = due;
    if (kind === 'partial') {
      var R = Rules.PARTIAL_RANGE, pct = Math.max(R.min, Math.min(R.max, Number(g.pct) || 0.5));
      y.guaranteedAmount = Math.round(y.salary * pct);
    }
    return y;
  }
  /** The seasons a new deal would have (for previews: the negotiation's financial summary). */
  function previewYears(salaries, opts) {
    opts = opts || {};
    return salaries.map(function (amt, i) {
      var y = makeYear(opts.startSeason + i, Math.round(amt));
      var o = opts.options && opts.options[i];
      if (o) { y.option = o; y.optionStatus = 'pending'; y.optionDeadline = optionDeadlineFor(y.seasonYear); }
      return applyGuarantee(y, opts.guarantee, opts.date);
    });
  }
  /** One season's guarantee designation: 'G' | 'PG' | 'NG'. */
  function guaranteeCode(y) { return y.guarantee === 'none' ? 'NG' : y.guarantee === 'partial' ? 'PG' : 'G'; }
  // One designation for a contract in a season: 10D / H10D for a 10-day deal, else the
  // season's guarantee (G / PG / NG; a declined or missing season reads from the first live one)
  function designation(c, seasonYear) {
    if (!c) return null;
    if (c.term) return c.term.kind === 'hardship' ? 'H10D' : '10D';
    var y = yearFor(c, seasonYear);
    if (!y || !isLive(y)) y = liveYears(c)[0];
    return y ? guaranteeCode(y) : null;
  }

  function totalValue(c) { return liveYears(c).reduce(function (s, y) { return s + y.salary; }, 0); }
  function guaranteedValue(c) { return c.years.reduce(function (s, y) { return s + guaranteedFor(y); }, 0); }
  function remainingGuaranteed(c, seasonYear) {
    if (c.status !== 'active') return 0;
    return c.years.reduce(function (s, y) {
      return y.seasonYear < seasonYear ? s : s + Math.max(0, guaranteedFor(y) - (y.paid || 0));
    }, 0);
  }
  function aav(c) { var live = liveYears(c); return live.length ? Math.round(totalValue(c) / live.length) : 0; }
  function yearFor(c, seasonYear) { return c.years.filter(function (y) { return y.seasonYear === seasonYear; })[0] || null; }
  function yearsRemaining(c, seasonYear) { return liveYears(c).filter(function (y) { return y.seasonYear >= seasonYear; }).length; }
  function lastLive(c) { var live = liveYears(c); return live.length ? live[live.length - 1].seasonYear : c.startSeason; }

  /**
   * Free agency outlook for a contract. A player becomes a free agent the
   * summer after the last live season (start year + 1). Pending options make
   * that conditional: { year, status, conditional: [{ year, option, ifDeclined }] }
   */
  function freeAgency(c) {
    var end = lastLive(c);
    var cond = c.years.filter(function (y) { return y.option && y.optionStatus === 'pending'; }).map(function (y) {
      return { seasonYear: y.seasonYear, option: y.option, year: y.seasonYear, deadline: y.optionDeadline };
    });
    return { year: end + 1, status: Rules.freeAgencyStatus(c), conditional: cond };
  }

  /* --- generation (opening day of a new dynasty, or the v15 migration) ----- */

  // Market salary (share of cap) for a player's overall at signing
  var CURVE = [[55, 0], [60, 0.0082], [65, 0.016], [70, 0.042], [75, 0.085], [80, 0.15], [85, 0.24], [90, 0.33], [94, 0.40]];
  function marketShare(ovr) {
    if (ovr <= CURVE[0][0]) return 0;
    for (var i = 1; i < CURVE.length; i++) {
      if (ovr <= CURVE[i][0]) {
        var a = CURVE[i - 1], b = CURVE[i];
        return a[1] + (b[1] - a[1]) * (ovr - a[0]) / (b[0] - a[0]);
      }
    }
    return CURVE[CURVE.length - 1][1];
  }
  // Rough yearly overall change by age, to estimate a player's level when
  // a multi-year deal was signed (the deal reflects THAT player, not today's)
  function yearlyChange(age) { return age < 24 ? 3 : age < 27 ? 1.5 : age < 30 ? 0 : -1.5; }

  function makeYear(seasonYear, salary) {
    return {
      seasonYear: seasonYear, salary: salary, capHit: salary,
      guarantee: 'full', guaranteedAmount: null, guaranteeDate: null,
      option: null, optionStatus: null, optionDeadline: null,
      extension: false, paid: 0, paydays: 0
    };
  }

  // The current contract of one player at the start of the dynasty
  function generateFor(save, p, ctx) {
    var r = R.rng('contract:' + R.seedOf(save) + ':' + p.id);
    var S = ctx.seasonYear, C = ctx.cap, start = ctx.startDate;
    var exp = Number.isInteger(p.experience) ? p.experience : 0;
    var dr = p.draft || { year: S - exp, undrafted: true };
    var firstRound = !dr.undrafted && dr.round === 1;
    var c = {
      id: 'ctr-' + p.id + '-1', playerId: p.id, type: null, status: 'active',
      signingTeamId: p.teamId, signingTeamName: teamName(save, p.teamId), teamId: p.teamId,
      signedDate: null, startSeason: S, endSeason: S, preDynasty: true, years: [],
      clauses: { tradeBonusPct: null, noTrade: false, incentives: [], signingBonus: null },
      extensions: [], dead: []
    };

    if (firstRound && exp <= Rules.ROOKIE.YEARS - 1) {
      // Rookie scale, signed with the drafting franchise the summer of the draft
      c.type = 'rookie-scale';
      c.startSeason = dr.year;
      c.signedDate = Season.dates(dr.year - 1).rookieSigned;
      if (dr.teamId && teamById(save, dr.teamId)) { c.signingTeamId = dr.teamId; c.signingTeamName = dr.teamName || teamName(save, dr.teamId); }
      var base = Rules.rookieScale(dr.pick, C), sal = base;
      for (var i = 0; i < Rules.ROOKIE.YEARS; i++) {
        sal = i === 0 ? base : Math.round(sal * Rules.ROOKIE.RAISES[i]);
        var y = makeYear(dr.year + i, sal);
        if (Rules.ROOKIE.TEAM_OPTION_YEARS.indexOf(i + 1) !== -1) {
          y.option = 'team'; y.optionStatus = 'pending';
          y.optionDeadline = Season.dates(y.seasonYear - 1).optionDecideAhead;     // decided a year ahead
        }
        c.years.push(y);
      }
    } else if (exp === 0) {
      // Second-round / undrafted rookie: two-year minimum, second year non-guaranteed
      c.type = 'minimum';
      c.signedDate = Season.addDays(Season.dates(S - 1).freeAgency, 15);
      c.years.push(makeYear(S, Rules.minimumFor(0, C, save.league.rules)));
      var y2 = makeYear(S + 1, Rules.minimumFor(1, C, save.league.rules));
      if (FinRules().guaranteeAllowed(save.league.rules, 'none')) { y2.guarantee = 'none'; y2.guaranteeDate = Season.dates(S + 1).guarantee; }
      c.years.push(y2);
    } else {
      // Veteran deal signed `k` seasons ago (never before the player's career,
      // and for first-round picks, never during the rookie-scale years)
      var age = p.age;
      var L = age <= 26 ? r.int(3, 5) : age <= 30 ? r.int(2, 4) : age <= 33 ? r.int(1, 3) : r.int(1, 2);
      L = Math.min(L, FinRules().maxYears(save.league.rules, true));            // the league's maximum length (Financial Rules)
      var maxK = Math.min(L - 1, firstRound ? exp - Rules.ROOKIE.YEARS : exp);
      var k = maxK > 0 ? r.int(0, maxK) : 0;
      var ovrAtSign = p.overall, ageAtSign = age;
      for (var j = 0; j < k; j++) { ageAtSign -= 1; ovrAtSign -= yearlyChange(ageAtSign); }
      var expAtSign = exp - k;
      var minS = Rules.minimumFor(expAtSign, C, save.league.rules), maxS = Rules.maximumFor(expAtSign, C, save.league.rules);
      var market = C * marketShare(ovrAtSign) * Math.exp(r.normal() * 0.12);
      var first = Math.round(market);
      var startSeason = S - k;
      if (first >= maxS) { c.type = 'maximum'; first = maxS; }
      else if (first <= minS) {
        c.type = 'minimum'; first = minS;
        L = Math.min(L, k + r.int(1, 2));                       // minimum deals are short
      } else c.type = 'veteran';
      c.startSeason = startSeason;
      c.signedDate = Season.addDays(Season.dates(startSeason - 1).freeAgency, r.int(6, 28));
      for (var n = 0; n < L; n++) {
        var amount = c.type === 'minimum' ? Rules.minimumFor(expAtSign + n, C, save.league.rules) : Math.round(first * Math.pow(1 + Rules.raiseOf(save.league.rules), n));
        c.years.push(makeYear(startSeason + n, amount));
      }
      var last = c.years[c.years.length - 1];
      if (c.years.length >= 2 && c.type !== 'minimum') {
        // (the same draws whatever the rules; a structure the league doesn't allow is left off)
        var FRr = save.league.rules, FRm = FinRules();
        if (r.chance(ovrAtSign >= 85 ? 0.35 : 0.12)) { if (FRm.optionAllowed(FRr, 'player')) { last.option = 'player'; last.optionStatus = 'pending'; last.optionDeadline = optionDeadlineFor(last.seasonYear); } }
        else if (r.chance(ovrAtSign < 75 ? 0.12 : 0.04)) { if (FRm.optionAllowed(FRr, 'team')) { last.option = 'team'; last.optionStatus = 'pending'; last.optionDeadline = optionDeadlineFor(last.seasonYear); } }
        else if (ovrAtSign < 70 && r.chance(0.4)) {
          var gk = r.chance(0.5) ? 'partial' : 'none';
          if (FRm.guaranteeAllowed(FRr, gk)) {
            last.guarantee = gk;
            if (gk === 'partial') last.guaranteedAmount = Math.round(last.salary * 0.5);
            last.guaranteeDate = Season.dates(last.seasonYear).guarantee;
          }
        }
      }
      if (ovrAtSign >= 82 && c.type !== 'minimum' && r.chance(0.25)) c.clauses.tradeBonusPct = 15;
      c._gen = { expAtSign: expAtSign, first: first, market: market };       // for team balancing; removed after
      // A deal signed elsewhere and since traded: the signing franchise is unknown
      // to the league's records, so the current team is shown as responsible only.
    }

    c.endSeason = c.years[c.years.length - 1].seasonYear;
    // Decisions whose deadline passed before the league began: the player is
    // still under this contract, so they were exercised / guarantees vested.
    c.years.forEach(function (y) {
      if (y.option && y.optionStatus === 'pending' && cmp(y.optionDeadline, start) < 0) { y.optionStatus = 'exercised'; y.decidedBeforeDynasty = true; }
      if (y.guaranteeDate && y.guarantee !== 'full' && cmp(y.guaranteeDate, start) < 0) { y.guarantee = 'full'; y.guaranteedAmount = null; y.decidedBeforeDynasty = true; }
    });
    return c;
  }

  /**
   * Team payrolls land in a realistic band (cap floor 90% of the cap to a
   * little over the tax line; under a hard cap, at most 97% of the cap): veteran /
   * max deals on each team are scaled together, still clamped to each player's
   * minimum and maximum (within [0.5x, 1.8x] of market; a hard cap lets a deal fall
   * to the rule minimum, so every team starts under it).
   * Then a hard band (no random draws, so the same league is generated otherwise): a team
   * still above the luxury tax line (no cap and no tax: 120% of the cap; a hard cap: 97% of
   * it) or below the minimum payroll (Financial Rules, when on) is scaled again with its
   * veteran deals free to move from the rule minimum up to 3x market (never past the rule maximum).
   * Rookie-scale and minimum deals never move, so a roster made of them can stay below the minimum.
   */
  function balanceTeams(save, list, ctx) {
    var C = ctx.cap;
    var tax = (save.finances && save.finances.config && save.finances.config.luxuryTax) || C * 1.215;
    var FR = FinRules(), hard = !!(FR && FR.capType(save.league.rules) === 'hard');
    var band = payrollBand(save, C, tax, hard);
    var byTeam = {};
    list.forEach(function (c) { (byTeam[c.teamId] = byTeam[c.teamId] || []).push(c); });
    Object.keys(byTeam).forEach(function (teamId) {
      var team = byTeam[teamId];
      function payroll() { return team.reduce(function (sum, c) { var y = yearFor(c, ctx.seasonYear); return sum + (y ? y.salary : 0); }, 0); }
      // Each veteran deal may move within [0.5x, 1.8x] of what the player's
      // level was worth at signing (and always within the rule minimum /
      // maximum); wide: from the minimum to 3x market.
      function bounds(c, wide) {
        var g = c._gen;
        var minS = Rules.minimumFor(g.expAtSign, C, save.league.rules), maxS = Rules.maximumFor(g.expAtSign, C, save.league.rules);
        if (wide) return [minS, Math.max(minS, Math.min(maxS, g.market * 3)), minS, maxS];
        // a hard cap: a deal may drop as far as the rule minimum so every team fits under it
        return [hard ? minS : Math.max(minS, Math.min(maxS, g.market * 0.5)), Math.max(minS, Math.min(maxS, g.market * 1.8)), minS, maxS];
      }
      function scale(target, wide, passes) {
        for (var pass = 0; pass < passes; pass++) {
          var raw = payroll();
          if (Math.abs(raw - target) < C * 0.01) break;
          var up = raw < target;
          var scalable = team.filter(function (c) {
            if (!c._gen) return false;
            var b = bounds(c, wide);
            return up ? c._gen.first < b[1] : c._gen.first > b[0];
          });
          var base = scalable.reduce(function (sum, c) { return sum + yearFor(c, ctx.seasonYear).salary; }, 0);
          if (!base) break;
          var f = Math.max(hard || wide ? 0.05 : 0.5, Math.min(wide ? 5 : 1.8, 1 + (target - raw) / base));
          scalable.forEach(function (c) {
            var g = c._gen, b = bounds(c, wide);
            var first = Math.round(Math.max(b[0], Math.min(b[1], g.first * f)));
            g.first = first;
            c.type = first >= b[3] ? 'maximum' : first <= b[2] ? 'minimum' : 'veteran';
            c.years.forEach(function (y, n) {
              y.salary = c.type === 'minimum' ? Rules.minimumFor(g.expAtSign + n, C, save.league.rules) : Math.round(first * Math.pow(1 + Rules.raiseOf(save.league.rules), n));
              y.capHit = y.salary;
              if (y.guarantee === 'partial') y.guaranteedAmount = Math.round(y.salary * 0.5);
            });
          });
        }
      }
      var raw0 = payroll();
      var target = Math.max(0.88 * C, Math.min(1.06 * tax, 1.1 * C + (raw0 - 1.1 * C) * 0.35));
      // a hard cap (Financial Rules): every team starts under it, with a little room
      if (hard) target = Math.min(target, 0.97 * C);
      scale(target, false, hard ? 16 : 8);
      // the hard band: aim a little inside it
      var now = payroll();
      if (now > band.hi) scale(band.hi - C * 0.02, true, 12);
      else if (band.lo != null && now < band.lo) scale(Math.min(band.hi, band.lo + C * 0.02), true, 12);
    });
  }
  // the band every generated payroll must land in: { lo (null: no minimum payroll), hi }
  function payrollBand(save, C, tax, hard) {
    var R = FinRules() ? FinRules().read(save.league.rules) : null;
    var lo = R && R.minPayrollEnabled === 'on' ? Math.min(R.minPayroll, C) : null;
    var hi = hard ? 0.97 * C : R && R.taxEnabled === 'off' ? (R.capType === 'none' ? 1.2 * C : Math.max(C, 1.06 * C)) : tax;
    if (lo != null && lo > hi) lo = hi;
    return { lo: lo, hi: hi };
  }

  /**
   * Gives every player a contract, once. Safe to call repeatedly: players
   * who already have contract records are never regenerated or overwritten.
   */
  function generateLeague(save) {
    var s = store(save);
    var ctx = { seasonYear: save.calendar.seasonYear, cap: cap(save), startDate: save.calendar.currentDate };
    var fresh = (save.players || []).filter(function (p) { return !(s.byPlayer[p.id] || []).length; })
      .map(function (p) { return generateFor(save, p, ctx); });
    balanceTeams(save, fresh, ctx);
    fresh.forEach(function (gen) {
      delete gen._gen;
      var c = addContract(save, gen);
      var p = playerById(save, c.playerId) || { id: c.playerId };
      var dr = p.draft || {};
      var names = {}; names[c.signingTeamId] = c.signingTeamName;
      var firstDeal = Number.isInteger(dr.year) && c.startSeason === dr.year;
      var original = c.years.filter(function (y) { return !y.decidedBeforeDynasty || !y.option || y.optionStatus !== 'declined'; });
      record(save, {
        type: c.type === 'rookie-scale' ? 'signed-rookie-scale' : (dr.undrafted && firstDeal ? 'signed-undrafted' : 'signed'),
        key: 'signing:' + c.id, contract: c, to: c.signingTeamId, teamNames: names, date: c.signedDate, preDynasty: true,
        money: terms(c, original), meta: { first: firstDeal && !dr.undrafted && c.type !== 'rookie-scale' }
      });
      c.years.forEach(function (y) {
        if (y.decidedBeforeDynasty && y.option) record(save, {
          type: y.option === 'team' ? 'team-option-exercised' : 'player-option-exercised', key: 'option:' + c.id + ':' + y.seasonYear,
          contract: c, to: c.signingTeamId, teamNames: names, date: y.optionDeadline, preDynasty: true,
          money: { salary: y.salary }, meta: { optionSeason: y.seasonYear }
        });
      });
      if (c.signingTeamId !== c.teamId) record(save, {
        type: 'acquired', key: 'acquired:' + c.id + ':pre', contract: c, from: c.signingTeamId, to: c.teamId, teamNames: names,
        date: null, seasonYear: null, preDynasty: true
      });
    });
    return save;
  }

  /* --- earnings (accrual) ---------------------------------------------------- */

  function addEarning(save, playerId, seasonYear, teamId, amount, kind) {
    if (!amount) return;
    var s = store(save);
    var list = s.earnings[playerId] = s.earnings[playerId] || [];
    var name = teamName(save, teamId);
    var row = list.filter(function (e) { return e.seasonYear === seasonYear && e.teamId === teamId && e.kind === kind; })[0];
    if (row) row.amount += amount;
    else list.push({ seasonYear: seasonYear, teamId: teamId, teamName: name, amount: amount, kind: kind });
  }

  // Money owed for a season year (what paychecks pay out)
  function payableFor(c, y) {
    if (!isLive(y)) return 0;
    if (c.status === 'active') return y.salary;
    if (c.status === 'waived' || c.status === 'bought-out') return y.payable || 0;
    return y.paid || 0;   // terminated / retired / expired: nothing more
  }

  /**
   * Processes every payday up to and including `date` (idempotent: each
   * season year remembers how many paychecks it has paid). Paychecks go to
   * the franchise responsible on that date, so trades split earnings.
   */
  function accrueTo(save, date) {
    var s = save.contracts;
    if (!s) return save;
    syncTeams(save, date);
    Object.keys(s.contracts).forEach(function (id) {
      var c = s.contracts[id];
      c.years.forEach(function (y) {
        // Seasons before the league began were paid outside its records: never invented
        if (y.seasonYear < save.calendar.startYear) return;
        if (c.term) { accrueTerm(save, c, y, date); return; }
        var days = paydays(y.seasonYear);
        var due = days.filter(function (d) { return cmp(d, date) <= 0; }).length;
        if (due <= (y.paydays || 0)) return;
        var total = payableFor(c, y);
        // signed mid-season: no back pay for paychecks before the signing; the season's
        // money is spread over the paydays left (same total)
        var from = midSeasonStart(c, y, days[0]);
        var skip = Math.min(Rules.PAYDAYS - 1, days.filter(function (d) { return cmp(d, from) < 0; }).length);
        if (due <= skip) return;
        var target = Math.round(total * (due - skip) / (Rules.PAYDAYS - skip));
        // salary protection (scripts/maternity.js): a paycheck on a day of maternity leave pays its share;
        // the rest is withheld (never earned)
        var M = c.status === 'active' ? Maternity(save) : null;
        if (M) for (var k = Math.max(skip, y.paydays || 0); k < due; k++) {
          var share = M.payShare(save, c.playerId, days[k]);
          if (share < 1) y.withheld = (y.withheld || 0) + Math.round(total / (Rules.PAYDAYS - skip) * (1 - share));
        }
        var pay = Math.max(0, target - (y.withheld || 0) - (y.paid || 0));
        var payer = c.status === 'active' ? c.teamId : (c.waivedBy || c.teamId);
        // a waived / bought-out deal's paychecks are dead money for the team that pays them
        addEarning(save, c.playerId, y.seasonYear, payer, pay, c.status === 'active' ? 'salary' : 'dead');
        y.paid = (y.paid || 0) + pay;
        y.paydays = due;
      });
    });
    return save;
  }

  // A 10-day deal is paid by the day over its term (all of it once it has ended)
  function accrueTerm(save, c, y, date) {
    var end = c.term.ended || c.term.end;
    if (cmp(date, c.term.start) < 0) return;
    var target = cmp(date, end) >= 0 ? y.salary : Math.round(y.salary * dayFraction(c.term.start, end, date));
    var pay = Math.max(0, target - (y.paid || 0));
    if (!pay) return;
    addEarning(save, c.playerId, y.seasonYear, c.teamId, pay, 'salary');
    y.paid = (y.paid || 0) + pay;
  }

  /* --- operations (record history; never duplicate) --------------------------- */

  function findYear(c, seasonYear) { var y = yearFor(c, seasonYear); if (!y) throw new Error('No ' + seasonYear + ' season on contract ' + c.id); return y; }
  function get(save, contractId) { var c = save.contracts && save.contracts.contracts[contractId]; if (!c) throw new Error('Unknown contract ' + contractId); return c; }

  function exerciseOption(save, contractId, seasonYear, date) {
    var c = get(save, contractId), y = findYear(c, seasonYear);
    if (!y.option || y.optionStatus !== 'pending') return false;
    y.optionStatus = 'exercised';             // keeps its PO / TO designation
    record(save, { type: y.option === 'team' ? 'team-option-exercised' : 'player-option-exercised', key: 'option:' + c.id + ':' + seasonYear,
      contract: c, to: c.teamId, date: date, money: { salary: y.salary }, meta: { optionSeason: seasonYear } });
    return true;
  }

  function declineOption(save, contractId, seasonYear, date) {
    var c = get(save, contractId), y = findYear(c, seasonYear);
    if (!y.option || y.optionStatus !== 'pending') return false;
    // Declining ends the deal before that season: later years go with it
    c.years.forEach(function (o) { if (o.seasonYear >= seasonYear) o.optionStatus = 'declined'; });
    c.endSeason = lastLive(c);
    record(save, { type: y.option === 'team' ? 'team-option-declined' : 'player-option-declined', key: 'option:' + c.id + ':' + seasonYear,
      contract: c, to: c.teamId, date: date, money: { salary: y.salary },
      meta: { optionSeason: seasonYear, faStatus: Rules.freeAgencyStatus(c), faYear: c.endSeason + 1 } });
    return true;
  }

  // A non- or partially-guaranteed season vests in full (guarantee date passed)
  function activateGuarantee(save, contractId, seasonYear, date) {
    var c = get(save, contractId), y = findYear(c, seasonYear);
    if (y.guarantee === 'full' || !isLive(y)) return false;
    y.guarantee = 'full'; y.guaranteedAmount = null;
    record(save, { type: 'guarantee-activated', key: 'guarantee:' + c.id + ':' + seasonYear, contract: c, to: c.teamId, date: date,
      money: { salary: y.salary }, meta: { optionSeason: seasonYear } });
    return true;
  }

  /**
   * Trade: the acquiring franchise takes over the remaining obligations.
   * Signing date, signing franchise and the year structure are preserved;
   * this is not a new signing. A trade bonus (if any) is paid by the
   * trading team and charged to the acquiring team's cap over the
   * remaining guaranteed seasons.
   */
  // opts.tradeId: part of a logged trade (the trade record covers it)
  function transfer(save, playerId, toTeamId, date, opts) {
    var c = activeContract(save, playerId);
    if (!c || c.teamId === toTeamId) return false;
    var from = c.teamId;
    var season = save.calendar.seasonYear;
    var bonus = 0;
    if (c.clauses.tradeBonusPct) {
      var remaining = c.years.filter(function (y) { return y.seasonYear >= season; });
      var owed = remaining.reduce(function (s, y) { return s + Math.max(0, guaranteedFor(y) - (y.paid || 0)); }, 0);
      bonus = Math.round(owed * c.clauses.tradeBonusPct / 100);
      var spread = remaining.filter(function (y) { return guaranteedFor(y) > 0; });
      if (bonus && spread.length) {
        var each = Math.floor(bonus / spread.length);
        spread.forEach(function (y, i) { y.capHit += i === spread.length - 1 ? bonus - each * (spread.length - 1) : each; });
        addEarning(save, playerId, season, from, bonus, 'trade-bonus');
      }
    }
    c.teamId = toTeamId;
    if (!(opts && opts.tradeId)) record(save, { type: 'acquired', key: 'acquired:' + c.id + ':' + date + ':' + toTeamId, contract: c,
      from: from, to: toTeamId, date: date, money: { remainingGuaranteed: remainingGuaranteed(c, season), tradeBonus: bonus || null } });
    return { from: from, bonus: bonus, contractId: c.id };
  }

  // Keeps contracts in line with rosters if another system moved a player
  function syncTeams(save, date) {
    (save.players || []).forEach(function (p) {
      var c = activeContract(save, p.id);
      if (c && c.teamId !== p.teamId) transfer(save, p.id, p.teamId, date || save.calendar.currentDate);
    });
  }

  /**
   * Extension: adds seasons after the current end. years: [salary, ...]
   * opts: { date, options: { [index]: 'player'|'team' }, guarantee: { kind, pct } (the added seasons) }
   */
  function extend(save, contractId, salaries, opts) {
    opts = opts || {};
    var c = get(save, contractId);
    if (c.status !== 'active' || !salaries.length) return false;
    var from = c.endSeason + 1;
    salaries.forEach(function (amount, i) {
      var y = makeYear(from + i, Math.round(amount));
      y.extension = true;
      var opt = opts.options && opts.options[i];
      if (opt) { y.option = opt; y.optionStatus = 'pending'; y.optionDeadline = optionDeadlineFor(y.seasonYear); }
      if (opts.guarantee) applyGuarantee(y, opts.guarantee, opts.date || save.calendar.currentDate);
      c.years.push(y);
    });
    c.endSeason = c.years[c.years.length - 1].seasonYear;
    var total = salaries.reduce(function (s, v) { return s + Math.round(v); }, 0);
    c.extensions.push({ date: opts.date || save.calendar.currentDate, fromSeason: from, toSeason: c.endSeason, total: total });
    record(save, { type: 'extension', key: 'extension:' + c.id + ':' + from, contract: c, to: c.teamId, date: opts.date || save.calendar.currentDate,
      money: terms(c, c.years.filter(function (y) { return y.seasonYear >= from; })) });
    return true;
  }

  /**
   * Guarantee dates up to `date`: every active deal's non- or partially-guaranteed
   * season whose guarantee date has arrived vests in full (logged once). -> count
   */
  function vestGuarantees(save, date) {
    var s = save.contracts, n = 0;
    if (!s) return 0;
    Object.keys(s.contracts).forEach(function (id) {
      var c = s.contracts[id];
      if (c.status !== 'active') return;
      c.years.forEach(function (y) {
        if (y.guarantee !== 'full' && y.guaranteeDate && isLive(y) && cmp(y.guaranteeDate, date) <= 0 && activateGuarantee(save, c.id, y.seasonYear, y.guaranteeDate)) n++;
      });
    });
    return n;
  }

  /**
   * What releasing this deal on `date` costs: per season the larger of the guaranteed
   * money and what he had earned by then (earnedTo). -> { owed (still to pay), dead (cap) }
   */
  function releaseCost(save, c, date) {
    var season = save.calendar.seasonYear, owed = 0, dead = 0;
    c.years.forEach(function (y) {
      if (y.seasonYear < season || !isLive(y)) return;
      var earned = y.seasonYear === season ? earnedTo(save, c, y, date) : 0;
      var keep = Math.max(guaranteedFor(y), earned);
      owed += Math.max(0, keep - (y.paid || 0)); dead += keep;
    });
    return { owed: owed, dead: dead };
  }

  // Waived: guaranteed money (and anything already earned) stays on the waiving team's cap
  // as dead money; non-guaranteed money not yet earned is gone
  function waive(save, contractId, date, opts) {
    var c = get(save, contractId);
    if (c.status !== 'active') return false;
    var season = save.calendar.seasonYear;
    date = date || save.calendar.currentDate;
    var buyout = opts && typeof opts.buyout === 'number' ? Math.round(opts.buyout) : null;
    var owed = remainingGuaranteed(c, season);
    var scale = buyout == null || owed === 0 ? 1 : Math.min(1, buyout / owed);
    c.status = buyout == null ? 'waived' : 'bought-out';
    c.waivedBy = c.teamId;
    if (c.term) { c.term.ended = date; c.term.endReason = 'waived'; }
    c.years.forEach(function (y) {
      if (y.seasonYear < season) return;
      var earned = y.seasonYear === season ? earnedTo(save, c, y, date) : (y.paid || 0);
      var g = Math.max(0, guaranteedFor(y) - earned);
      y.payable = earned + Math.round(g * scale);
      var deadAmt = Math.round(g * scale) + earned;
      if (deadAmt > 0) c.dead.push({ seasonYear: y.seasonYear, teamId: c.teamId, amount: deadAmt });
    });
    record(save, { type: buyout == null ? 'waived' : 'buyout', key: 'waived:' + c.id, contract: c, from: c.teamId, date: date,
      money: { amount: buyout == null ? owed : buyout } });
    return true;
  }

  function terminate(save, contractId, date, reason) {
    var c = get(save, contractId);
    if (c.status !== 'active') return false;
    if (reason === 'retired') { store(save).retired = store(save).retired || {}; store(save).retired[c.playerId] = date; }
    c.status = reason === 'retired' ? 'retired' : 'terminated';
    record(save, { type: reason === 'retired' ? 'retired' : 'terminated', key: (reason === 'retired' ? 'retired:' + c.playerId : 'terminated:' + c.id),
      contract: c, from: c.teamId, date: date, meta: reason === 'retired' ? { forfeited: remainingGuaranteed(c, save.calendar.seasonYear) } : {} });
    return true;
  }
  /** A player passed away (scripts/deaths.js): the active deal ends on that date. Salary earned through
   *  then was paid on its paydays; nothing further is owed or counted on the cap. Not a retirement. */
  function endForDeath(save, playerId, date) {
    var c = activeContract(save, playerId), p = playerById(save, playerId);
    if (c) {
      c.status = 'terminated'; c.endReason = 'deceased';
      record(save, { type: 'passed-away', key: 'passed-away:' + playerId, contract: c, from: c.teamId, date: date, meta: { unpaid: remainingGuaranteed(c, save.calendar.seasonYear) } });
      return true;
    }
    record(save, { type: 'passed-away', key: 'passed-away:' + playerId, playerId: playerId, from: p ? p.teamId : null, date: date });
    return true;
  }
  function retire(save, playerId, date) {
    var c = activeContract(save, playerId);
    if (c) return terminate(save, c.id, date, 'retired');
    var p = playerById(save, playerId);
    record(save, { type: 'retired', key: 'retired:' + playerId, playerId: playerId, from: p ? p.teamId : null, date: date });
    store(save).retired = store(save).retired || {};
    store(save).retired[playerId] = date;
    return true;
  }

  // New league season: deals whose last live season has ended expire
  function onNewSeason(save, seasonYear, date) {
    var s = save.contracts;
    if (!s) return save;
    Object.keys(s.contracts).forEach(function (id) {
      var c = s.contracts[id];
      if (c.status === 'active' && lastLive(c) < seasonYear) {
        c.status = 'expired';
        record(save, { type: 'expired', key: 'expired:' + c.id, contract: c, from: c.teamId, date: date || Season.dates(seasonYear - 1).offseason,
          meta: { faStatus: Rules.freeAgencyStatus(c) } });
      }
    });
    return save;
  }

  /**
   * A new contract (free agency / re-signing). The player must not be under
   * contract. salaries: [amount per season from opts.startSeason]
   * opts: { teamId, date, type ('veteran'|'minimum'|'maximum'|'10-day'|'hardship-10-day'), startSeason, options: { [i]: 'player'|'team' }, eventKey,
   *         guarantee: { kind: 'full'|'partial'|'none', pct } (every season; see applyGuarantee),
   *         term: { kind, start, end, days, games, number } (10-day deals: one season),
   *         txType (log type for a player with no earlier contract, e.g. 'signed-free-agent'; default 'signed'),
   *         forceTxType (log type whatever the history, e.g. 'offer-sheet-matched'), meta, teamNames (extra names for the log) }
   */
  function sign(save, playerId, salaries, opts) {
    opts = opts || {};
    if (activeContract(save, playerId) || !salaries.length || !opts.teamId) return null;
    var prev = latestContract(save, playerId);
    var n = contractsOf(save, playerId).length + 1;
    var startSeason = opts.startSeason || save.calendar.seasonYear;
    var date = opts.date || save.calendar.currentDate;
    var c = {
      id: 'ctr-' + playerId + '-' + n, playerId: playerId, type: opts.type || 'veteran', status: 'active',
      signingTeamId: opts.teamId, signingTeamName: teamName(save, opts.teamId), teamId: opts.teamId,
      signedDate: date, startSeason: startSeason, endSeason: startSeason + salaries.length - 1, preDynasty: false,
      years: previewYears(salaries, { startSeason: startSeason, options: opts.options, guarantee: opts.term ? null : opts.guarantee, date: date }),
      clauses: { tradeBonusPct: null, noTrade: false, incentives: [], signingBonus: null }, extensions: [], dead: []
    };
    if (opts.term) c.term = { kind: opts.term.kind, start: opts.term.start, end: opts.term.end, days: opts.term.days, games: opts.term.games, number: opts.term.number || null };
    addContract(save, c);
    record(save, {
      type: opts.forceTxType || (!prev ? (opts.txType || 'signed') : prev.teamId === opts.teamId || prev.waivedBy === opts.teamId ? 're-signed' : 'signed-free-agent'),
      key: opts.eventKey || 'signing:' + c.id, contract: c, to: opts.teamId, from: prev ? prev.teamId : null, date: date, money: terms(c),
      meta: opts.meta, teamNames: opts.teamNames
    });
    return c;
  }

  // Waiver claim: the claiming team takes over the contract as it stands (a bought-out
  // contract too: the claim voids the buyout and the waiving team's dead money from now on)
  function claim(save, contractId, teamId, date) {
    var c = get(save, contractId);
    if ((c.status !== 'waived' && c.status !== 'bought-out') || !teamId || teamId === c.waivedBy) return false;
    var season = save.calendar.seasonYear;
    var from = c.waivedBy;
    c.dead = c.dead.filter(function (d) { return d.seasonYear < season; });
    c.years.forEach(function (y) { delete y.payable; });
    c.status = 'active';
    c.teamId = teamId;
    delete c.waivedBy;
    record(save, { type: 'claimed', key: 'claimed:' + c.id + ':' + date, contract: c, from: from, to: teamId, date: date, money: terms(c, c.years.filter(function (y) { return y.seasonYear >= season; })) });
    return true;
  }

  /**
   * Ends a 10-day deal: 'expired' at the end of its term (logged '10-day-expired'), or
   * 'converted' early for a standard contract with the same team (salary and cap hit
   * become what he earned; the new deal's signing is the log entry).
   */
  function endTerm(save, contractId, date, reason) {
    var c = get(save, contractId);
    if (c.status !== 'active' || !c.term) return false;
    var y = c.years[0];
    if (reason === 'converted') {
      var earned = earnedTo(save, c, y, date);
      y.salary = earned; y.capHit = earned;
    }
    c.status = 'expired';
    c.term.ended = date; c.term.endReason = reason === 'converted' ? 'converted' : 'expired';
    if (reason !== 'converted') {
      record(save, { type: '10-day-expired', key: '10-day-expired:' + c.id, contract: c, from: c.teamId, date: date,
        money: { total: y.salary }, meta: { kind: c.term.kind, number: c.term.number || null, start: c.term.start } });
    }
    return true;
  }

  /* --- league queries --------------------------------------------------------- */

  // Cap charges for a team in a season: active contracts + dead money. Maternity cap relief
  // (scripts/maternity.js): a player on leave today with relief in her terms is left out of the
  // current season's cap payroll; opts.gross keeps her in (the luxury tax and minimum payroll).
  function teamPayroll(save, teamId, seasonYear, opts) {
    var s = save.contracts;
    if (!s) return null;
    var season = seasonYear == null ? save.calendar.seasonYear : seasonYear;
    var total = 0, M = !(opts && opts.gross) && season === save.calendar.seasonYear ? Maternity(save) : null;
    Object.keys(s.contracts).forEach(function (id) {
      var c = s.contracts[id];
      if ((c.status === 'active' || (c.term && c.status === 'expired')) && c.teamId === teamId) {
        var y = yearFor(c, season);
        if (y && isLive(y) && !(M && c.status === 'active' && M.capRelief(save, c.playerId, save.calendar.currentDate))) total += y.capHit;
      }
      (c.dead || []).forEach(function (d) { if (d.teamId === teamId && d.seasonYear === season) total += d.amount; });
    });
    return total;
  }

  // The team's payroll this season by designation: non-guaranteed / partially guaranteed
  // money still at risk, and 10-day deals (count and cap charge). Cap hits are never reduced.
  function payrollMix(save, teamId, seasonYear) {
    var s = save.contracts, out = { unguaranteed: 0, nonGuaranteedCount: 0, partialCount: 0, tenDay: 0, tenDayCount: 0, hardshipCount: 0 };
    if (!s) return out;
    var season = seasonYear == null ? save.calendar.seasonYear : seasonYear;
    Object.keys(s.contracts).forEach(function (id) {
      var c = s.contracts[id];
      if (c.teamId !== teamId || c.status !== 'active') return;
      var y = yearFor(c, season);
      if (!y || !isLive(y)) return;
      if (c.term) { out.tenDay += y.capHit; out.tenDayCount++; if (c.term.kind === 'hardship') out.hardshipCount++; return; }
      if (y.guarantee === 'none') out.nonGuaranteedCount++;
      else if (y.guarantee === 'partial') out.partialCount++;
      else return;
      out.unguaranteed += Math.max(0, y.salary - guaranteedFor(y));
    });
    return out;
  }

  function careerEarnings(save, playerId) {
    var list = (save.contracts && save.contracts.earnings[playerId]) || [];
    return list.reduce(function (s, e) { return s + e.amount; }, 0);
  }

  /**
   * Salary table rows for the profile. Earnings come only from processed
   * paychecks; the current season's contract salary and cap hit are shown
   * alongside but never added to career earnings.
   * -> { rows: [{ seasonYear, teamId, teamName, salary, capHit, earned, split, combined, inProgress }], career, incomplete }
   */
  function salaryRows(save, playerId) {
    var earnings = (save.contracts && save.contracts.earnings[playerId]) || [];
    var seasons = {};
    earnings.forEach(function (e) { (seasons[e.seasonYear] = seasons[e.seasonYear] || []).push(e); });
    var current = save.calendar.seasonYear;
    var active = activeContract(save, playerId);
    if (active && yearFor(active, current) && !seasons[current]) seasons[current] = [];
    var contractSalary = function (season) {
      var hit = null, sal = null;
      contractsOf(save, playerId).forEach(function (c) {
        var y = yearFor(c, season);
        if (y && isLive(y)) { sal = (sal || 0) + y.salary; hit = (hit || 0) + y.capHit; }
      });
      return { salary: sal, capHit: hit };
    };
    var rows = [];
    Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; }).forEach(function (season) {
      var list = seasons[season];
      var byTeam = {}, order = [];
      list.forEach(function (e) {
        if (!byTeam[e.teamId]) { byTeam[e.teamId] = { teamId: e.teamId, teamName: e.teamName, earned: 0 }; order.push(e.teamId); }
        byTeam[e.teamId].earned += e.amount;
      });
      var money = contractSalary(season);
      var inProgress = season === current;
      var earned = list.reduce(function (s, e) { return s + e.amount; }, 0);
      if (order.length > 1) {
        rows.push({ seasonYear: season, combined: true, teams: order.length, salary: money.salary, capHit: money.capHit, earned: earned, inProgress: inProgress });
        order.forEach(function (id) { rows.push({ seasonYear: season, split: true, teamId: id, teamName: byTeam[id].teamName, salary: null, capHit: null, earned: byTeam[id].earned, inProgress: inProgress }); });
      } else {
        var tid = order[0] || (active ? active.teamId : null);
        rows.push({ seasonYear: season, teamId: tid, teamName: order[0] ? byTeam[order[0]].teamName : teamName(save, tid),
          salary: money.salary, capHit: money.capHit, earned: earned, inProgress: inProgress });
      }
    });
    var p = playerById(save, playerId);
    var startYear = save.calendar.startYear;
    var firstSeason = p ? save.calendar.seasonYear - (p.experience || 0) : startYear;
    return { rows: rows, career: careerEarnings(save, playerId), incomplete: firstSeason < startYear };
  }

  // 'under-contract' | 'UFA' | 'RFA' | 'unsigned-rookie' | 'retired'
  function playerStatus(save, playerId) {
    var s = save.contracts;
    if (s && s.retired && s.retired[playerId]) return 'retired';
    var c = latestContract(save, playerId);
    if (!c) return 'unsigned-rookie';
    if (c.status === 'active') return 'under-contract';
    if (c.status === 'retired') return 'retired';
    return Rules.freeAgencyStatus(c);
  }

  // Contract History: the financial records of the transaction log, newest first
  function history(save, playerId) {
    return Tx.forPlayer(save, playerId, { financial: true, newestFirst: true });
  }

  /* --- lifecycle -------------------------------------------------------------- */

  /**
   * Store v1 (save format 15) kept its own contract history list. Each entry
   * becomes a record in the transaction log, keyed exactly as new events
   * are, then the list is dropped (one source). Idempotent.
   */
  function upgradeStore(save) {
    var s = save.contracts;
    if (!s || !Array.isArray(s.transactions)) return save;
    var lastTeam = {};
    var FIN = { 'team-option-exercised': 1, 'player-option-exercised': 1, 'team-option-declined': 1, 'player-option-declined': 1 };
    s.transactions.forEach(function (t) {
      var c = s.contracts[t.contractId] || null;
      var names = {}; if (t.teamId && t.teamName) names[t.teamId] = t.teamName;
      var base = { contract: c, playerId: t.playerId, date: t.date, seasonYear: t.seasonYear, teamNames: names, preDynasty: !!t.preDynasty };
      var y = c && t.seasonYear != null ? yearFor(c, t.seasonYear) : null;
      var k = t.kind;
      if (k === 'signed' || k === 'rookie-scale') {
        var p = playerById(save, t.playerId) || {}, dr = p.draft || {};
        var firstDeal = c && Number.isInteger(dr.year) && c.startSeason === dr.year;
        record(save, Object.assign(base, { type: k === 'rookie-scale' ? 'signed-rookie-scale' : (dr.undrafted && firstDeal ? 'signed-undrafted' : 'signed'),
          key: 'signing:' + t.contractId, to: t.teamId, money: c ? terms(c, c.years.filter(function (x) { return !x.extension; })) : null,
          meta: { first: !!firstDeal && !dr.undrafted && k !== 'rookie-scale' } }));
        if (c) lastTeam[c.id] = t.teamId;
      } else if (FIN[k] || k === 'guarantee-activated') {
        record(save, Object.assign(base, { type: k, key: (k === 'guarantee-activated' ? 'guarantee:' : 'option:') + t.contractId + ':' + t.seasonYear,
          to: t.teamId, money: { salary: y ? y.salary : t.amount }, meta: { optionSeason: t.seasonYear, faStatus: c ? Rules.freeAgencyStatus(c) : 'UFA' } }));
      } else if (k === 'acquired-trade') {
        var from = c ? (lastTeam[c.id] || c.signingTeamId) : null;
        record(save, Object.assign(base, { type: 'acquired', key: 'acquired:' + t.contractId + ':' + (t.date ? t.date + ':' + t.teamId : 'pre'), from: from, to: t.teamId }));
        if (c) lastTeam[c.id] = t.teamId;
      } else if (k === 'extension') {
        record(save, Object.assign(base, { type: 'extension', key: 'extension:' + t.contractId + ':' + t.seasonYear, to: t.teamId,
          money: c ? terms(c, c.years.filter(function (x) { return x.seasonYear >= t.seasonYear; })) : { total: t.amount } }));
      } else if (k === 'waived' || k === 'buyout') {
        record(save, Object.assign(base, { type: k, key: 'waived:' + t.contractId, from: t.teamId, money: { amount: t.amount } }));
      } else if (k === 'retired') {
        record(save, Object.assign(base, { type: 'retired', key: 'retired:' + t.playerId, from: t.teamId }));
      } else if (k === 'terminated') {
        record(save, Object.assign(base, { type: 'terminated', key: 'terminated:' + t.contractId, from: t.teamId }));
      } else if (k === 'expired') {
        record(save, Object.assign(base, { type: 'expired', key: 'expired:' + t.contractId, from: t.teamId, meta: { faStatus: c ? Rules.freeAgencyStatus(c) : 'UFA' } }));
      }
    });
    delete s.transactions;
    s.version = STORE_VERSION;
    return save;
  }

  /** Creates the store and generates every missing contract (once). */
  function ensure(save) {
    if (!save.contracts) { save.contracts = emptyStore(); generateLeague(save); }
    return save;
  }

  function isInt(v) { return Number.isInteger(v) && v >= 0 && v <= 2e9; }
  function isValid(save) {
    var s = save.contracts;
    if (s === undefined) return true;
    if (!s || typeof s !== 'object' || !s.contracts || !s.byPlayer || !s.earnings) return false;
    var ok = Object.keys(s.contracts).every(function (id) {
      var c = s.contracts[id];
      return c && c.id === id && typeof c.playerId === 'string' && STATUSES.indexOf(c.status) !== -1 && Rules.TYPES[c.type] &&
        Number.isInteger(c.startSeason) && Number.isInteger(c.endSeason) && Array.isArray(c.years) && c.years.length > 0 && c.years.length <= 15 &&
        c.years.every(function (y) {
          return Number.isInteger(y.seasonYear) && isInt(y.salary) && isInt(y.capHit) && ['full', 'partial', 'none'].indexOf(y.guarantee) !== -1 &&
            (y.option === null || y.option === 'player' || y.option === 'team') &&
            (y.optionStatus === null || ['pending', 'exercised', 'declined'].indexOf(y.optionStatus) !== -1) && isInt(y.paid || 0);
        }) && (c.term === undefined || (c.term && (c.term.kind === '10-day' || c.term.kind === 'hardship') && Season.isValidDate(c.term.start) && Season.isValidDate(c.term.end)));
    });
    if (!ok) return false;
    // byPlayer only references existing contracts, no duplicates
    var seen = {};
    return Object.keys(s.byPlayer).every(function (pid) {
      return Array.isArray(s.byPlayer[pid]) && s.byPlayer[pid].every(function (id) {
        if (seen[id] || !s.contracts[id] || s.contracts[id].playerId !== pid) return false;
        seen[id] = true; return true;
      });
    }) && Object.keys(s.earnings).every(function (pid) {
      return Array.isArray(s.earnings[pid]) && s.earnings[pid].every(function (e) { return e && Number.isInteger(e.seasonYear) && isInt(e.amount); });
    });
  }

  return {
    STORE_VERSION: STORE_VERSION,
    paydays: paydays, addEarning: addEarning,
    ensure: ensure,
    upgradeStore: upgradeStore,
    generateLeague: generateLeague,
    marketShare: marketShare,
    contractsOf: contractsOf,
    activeContract: activeContract,
    latestContract: latestContract,
    yearFor: yearFor,
    guaranteedFor: guaranteedFor,
    totalValue: totalValue,
    guaranteedValue: guaranteedValue,
    remainingGuaranteed: remainingGuaranteed,
    aav: aav,
    yearsRemaining: yearsRemaining,
    freeAgency: freeAgency,
    accrueTo: accrueTo,
    exerciseOption: exerciseOption,
    declineOption: declineOption,
    activateGuarantee: activateGuarantee,
    vestGuarantees: vestGuarantees,
    applyGuarantee: applyGuarantee,
    previewYears: previewYears,
    guaranteeCode: guaranteeCode,
    designation: designation,
    payrollMix: payrollMix,
    earnedTo: earnedTo,
    releaseCost: releaseCost,
    seasonBounds: seasonBounds,
    endTerm: endTerm,
    transfer: transfer,
    syncTeams: syncTeams,
    extend: extend,
    sign: sign,
    claim: claim,
    terms: terms,
    waive: waive,
    terminate: terminate,
    retire: retire, endForDeath: endForDeath,
    onNewSeason: onNewSeason,
    teamPayroll: teamPayroll,
    careerEarnings: careerEarnings,
    salaryRows: salaryRows,
    playerStatus: playerStatus,
    history: history,
    isValid: isValid
  };
});
