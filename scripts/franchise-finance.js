/* ==========================================================================
   HOOPS DYNASTY — franchise finances: fan hype, attendance, ticket pricing,
   revenue, expenses and cash (no DOM)

   Stored in save.finances (next to config, scripts/finance.js):
     config.salaryFloorPct          minimum payroll as a share of the cap (0.9; saves before schema 60)
     config.minPayroll              the season's minimum payroll in dollars (Financial Rules; replaces the share)
     config.minPayrollPenalty       'pay' | 'distribute' | 'warning' (closeSeason)
     config.revenueSharePct         0 (off; configs before schema 62) or 10–100: revenue sharing (closeSeason)
     config.taxDistribution         true: the luxury tax collected goes to the teams that paid none
     config.tickets { min, max }    the ticket slider's range (scaled to the cap)
     teams: { [teamId]: {
       cash          franchise cash (carries over between seasons)
       hype          fan hype 0–100 (persistent, moves gradually)
       legacy        long-term success, -10..+20 (playoffs, titles; decays each summer)
       ticketPrice   average ticket price (the user's choice; CPU teams use the recommended price)
       seasons: { [seasonYear]: Season }
     } }
     Season = {
       seasonYear, trackedFrom (first date tracked), openingCash, hypeStart, closed,
       revenue:  { tickets, merchandise, sponsorship, broadcast, concessions, playoffs, floorShare, sharingIn, taxShare },
       expenses: { salaries, dead, tax, staff, arena, travel, operations, floor, sharingOut },
       (sharingOut / sharingIn: revenue sharing; taxShare: luxury tax distribution; all booked at the close)
       (floor: the minimum payroll shortfall a team below it pays when the season closes, on the final
        payroll: 'pay' = a penalty; 'distribute' = paid to its rostered players under contract in equal
        whole-dollar shares, credited to their earnings as kind 'minimum-payroll'. floorShare only exists
        in seasons closed before schema 61, when 'distribute' shared the pot among the other teams.)
       homeGames, attendance, sellouts, capacityTotal, ticketRevenue, priceSum   (regular-season home games)
       playoffHomeGames, playoffAttendance,
       paydays   paydays already booked (HDContracts.paydays: 12 a season)
       booked    { salary, dead } contract earnings already booked as expenses
       games     { [gameId]: 1 } games already booked (dedup; dropped when the season closes)
       // filled when the season closes (startNextSeason), never recalculated:
       wins, losses, hype, avgAttendance, attendanceRank, avgPrice, closingCash, payroll,
       salaryFloor (null: no minimum payroll), salaryCap, luxuryTax, taxPaid, playoffs, champion,
       belowFloor, floorPenalty, floorMode ('pay' | 'distribute' | 'warning' | 'off'), floorPlayers (distribute: players paid),
       localRevenue (the base revenue sharing used), sharePct (0: no sharing), sharingNet (in − out), taxShare
     }

   Every amount is a booked transaction: revenue and expenses are added when
   they happen (a home game, a payday, the end of the season) and cash moves
   with them. Nothing is regenerated when the Finances tab opens.

   Formulas (MODEL; money scales with the salary cap, cap / $141M):
   - Fan hype: each completed game moves hype 5% of the way to a target
     (at most 1.2 points): market base (small 45 / medium 50 / large 55)
     + record (±35, full weight after 15 games) + last 10 (±6) + streaks
     (±6 from 4 in a row) + contention (top 2 / top 4 in the conference
     after 20 games) + star power (best player 76+ / 82+ / 88+, a second
     80+) + legacy + rebuilding (a losing team with a young, high-potential
     core) + rivals (this season vs Established rivals, ±1 a game over .500,
     within ±4: HDRivalries.hypeEdge). Season end: playoffs +3 (legacy +2), each series won legacy +1.5,
     a title +8 (legacy +6), missing the playoffs legacy -1; then legacy
     decays x0.8 and hype drifts 15% back toward the market base. A small
     market can reach 90+ with sustained success; a big one can sink.
   - Attendance share of capacity = 0.80 + hype + market + record + opponent
     hype and stars + the larger of division opponent (+0.03) and an active
     rivalry (+0.015 to +0.06 by class: HDRivalries.attendanceBoost; never both)
     + day of the week + home star (+0.35 in
     the playoffs), x (fair price / ticket price)^1.5, x seeded noise (±3.5%),
     (interest never below 25% before the price), capped at capacity.
     Fair price = $95 x hype x market.
   - Ticket revenue = paid attendance x ticket price (playoff games x1.6,
     booked as playoff revenue only, never also as ticket sales).
     Concessions = attendance x $24 x hype. Arena operations = $500K + $3 a fan.
   - Recommended price: the price that maximizes projected ticket +
     concessions revenue for an average home game.
   - Paydays (with contract paychecks): broadcasting (national $75M + local
     by market and hype), sponsorship and merchandise (market, hype, stars),
     front-office operations ($50M, which pays for Standard operational budgets: higher or lower
     levels add or save the difference, scripts/team-ops.js) and coaching and support staff
     salaries (coaches, the Lead Scout and the Head Trainer), each 1/12 a
     payday; player salaries and dead money exactly as the contracts pay them.
   - Luxury tax: the existing HDFinance.taxBill on the payroll, booked when
     the season closes (an estimate until then).
   - Revenue sharing (Financial Rules revenueSharing, at the close, after the tax): local revenue =
     tickets + concessions + merchandise + sponsorship + broadcasting − the national deal booked
     ($75M × scale × paydays / 12); not the playoff gate. Each team pays round(local × pct) (expense
     sharingOut); the pool is split equally (revenue sharingIn, the leftover dollars to the first
     teams in league order): zero-sum. Tax distribution: the season's luxury tax is split equally
     among the teams that paid none (revenue taxShare); nobody to give it to -> it leaves the league.
     sharingProjection(): the same on the books so far, for the Finances tab.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    if (node) return {
      R: require('./random.js'), Season: require('./season.js'), Finance: require('./finance.js'), Contracts: require('./contracts.js'),
      Schedule: require('./schedule.js'), Standings: require('./standings.js'), Rivalries: require('./rivalries.js'), FinRules: require('./financial-rules.js')
    };
    return { R: root.HDRandom, Season: root.HDSeason, Finance: root.HDFinance, Contracts: root.HDContracts, Schedule: root.HDSchedule, Standings: root.HDStandings, Rivalries: root.HDRivalries, FinRules: root.HDFinancialRules };
  });
  if (node) module.exports = api;
  else root.HDFranchiseFinance = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var MODEL = {
    baseCap: 141000000,
    salaryFloorPct: 0.9,
    tickets: { min: 20, max: 300 },                 // at the base cap; scaled
    hype: {
      base: { small: 45, medium: 50, large: 55 },
      step: 0.05, maxStep: 1.2,
      record: 70, recordGames: 15, last10: 1.2, streakFrom: 4, streakMax: 6,
      contention: [5, 3], star: [[88, 7], [82, 4], [76, 2]], secondStar: [80, 2], rebuild: 4,
      playoffs: 3, title: 8, legacy: { playoffs: 2, series: 1.5, title: 6, missed: -1, decay: 0.8, min: -10, max: 20 },
      offseasonDrift: 0.15
    },
    attendance: {
      base: 0.80, hype: 0.006, market: { small: -0.04, medium: 0, large: 0.04 }, record: 0.25, oppHype: 0.0015, oppStar: 0.03,
      rival: 0.03, weekday: [0.02, -0.03, -0.03, 0, 0, 0.05, 0.05], homeStar: 0.02, playoffs: 0.35,
      elasticity: 1.5, noise: 0.035, min: 0.25, fairPrice: 95, fairHype: 0.008, priceMarket: { small: 0.9, medium: 1, large: 1.15 }
    },
    playoffPrice: 1.6,
    concessions: 24,                                  // per fan, x (0.8 + hype / 250)
    arena: { perGame: 500000, perFan: 3 },
    travel: { perGame: 120000, perMile: 30 },
    annual: {
      national: 75000000,
      local: { small: 12000000, medium: 20000000, large: 35000000 },
      sponsorship: { small: 16000000, medium: 28000000, large: 45000000 },
      merchandise: { small: 7000000, medium: 11000000, large: 18000000 },
      operations: 50000000
    },
    openingCash: { small: 125000000, medium: 175000000, large: 250000000 },
    defaultCapacity: 18000
  };
  var REVENUE = ['tickets', 'concessions', 'playoffs', 'broadcast', 'sponsorship', 'merchandise', 'sharingIn', 'taxShare', 'floorShare', 'adjustIn'];
  var EXPENSES = ['salaries', 'dead', 'tax', 'floor', 'sharingOut', 'staff', 'arena', 'travel', 'operations', 'adjustOut'];
  // ledger lines shown only when they hold money (most teams never see them)
  var RARE = ['floorShare', 'floor', 'sharingIn', 'sharingOut', 'taxShare', 'adjustIn', 'adjustOut'];
  var LABELS = {
    tickets: 'Ticket sales', concessions: 'Concessions & arena', playoffs: 'Playoff gate', broadcast: 'Broadcasting', sponsorship: 'Sponsorship', merchandise: 'Merchandise',
    floorShare: 'Minimum payroll distribution', floor: 'Minimum payroll shortfall',
    sharingIn: 'Revenue sharing received', sharingOut: 'Revenue sharing paid', taxShare: 'Luxury tax distribution',
    adjustIn: 'League adjustments', adjustOut: 'League adjustments',
    salaries: 'Player salaries', dead: 'Dead money (waived players)', tax: 'Luxury tax', staff: 'Coaching & support staff', arena: 'Arena operations', travel: 'Travel', operations: 'Front office & operations'
  };
  var HYPE_TIERS = [[90, 'Extremely High'], [80, 'High'], [65, 'Strong'], [50, 'Moderate'], [35, 'Low'], [0, 'Very Low']];

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function r2(v) { return Math.round(v * 100) / 100; }
  function cfg(save) { return save.finances.config; }
  function scale(save) { return (cfg(save).salaryCap || MODEL.baseCap) / MODEL.baseCap; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function market(save, id) { var t = teamById(save, id); return t && MODEL.hype.base[t.marketSize] != null ? t.marketSize : 'medium'; }
  function capacity(save, id) { var t = teamById(save, id); return t && t.arena && t.arena.capacity > 0 ? t.arena.capacity : MODEL.defaultCapacity; }
  function roster(save, id) { return (save.players || []).filter(function (p) { return p.teamId === id; }); }
  function hypeLabel(v) { for (var i = 0; i < HYPE_TIERS.length; i++) if (v >= HYPE_TIERS[i][0]) return HYPE_TIERS[i][1]; return 'Very Low'; }
  // null when the league has no minimum payroll (Financial Rules minPayrollEnabled off)
  function salaryFloor(save) {
    var c = cfg(save);
    if (c.minPayrollEnabled === false) return null;
    if (typeof c.minPayroll === 'number') return c.minPayroll;
    return Math.round(c.salaryCap * (typeof c.salaryFloorPct === 'number' ? c.salaryFloorPct : MODEL.salaryFloorPct));
  }
  function floorPenaltyMode(save) { var c = cfg(save), m = c.minPayrollPenalty; return c.minPayrollEnabled === false ? 'off' : m === 'pay' || m === 'distribute' ? m : 'warning'; }
  function ticketRange(save) { var c = cfg(save).tickets || MODEL.tickets, k = scale(save); return { min: Math.round(c.min * k), max: Math.round(c.max * k) }; }

  function Ctl() { return typeof HDControl !== 'undefined' ? HDControl : require('./control.js'); }
  /* --- storage ------------------------------------------------------------------------ */

  function emptySeason(save, Y, team, date) {
    var o = { seasonYear: Y, trackedFrom: date, openingCash: team.cash, hypeStart: team.hype, closed: false, revenue: {}, expenses: {},
      homeGames: 0, attendance: 0, sellouts: 0, capacityTotal: 0, ticketRevenue: 0, priceSum: 0, playoffHomeGames: 0, playoffAttendance: 0,
      paydays: 0, booked: { salary: 0, dead: 0 }, games: {} };
    REVENUE.forEach(function (k) { o.revenue[k] = 0; });
    EXPENSES.forEach(function (k) { o.expenses[k] = 0; });
    return o;
  }
  function teamRec(save, id) { return save.finances.teams[id] || null; }
  // The season record (created on first use with the cash it opens with)
  function seasonRec(save, id, Y) {
    var t = teamRec(save, id);
    if (!t) return null;
    Y = Y || save.calendar.seasonYear;
    if (!t.seasons[Y]) {
      var s = t.seasons[Y] = emptySeason(save, Y, t, save.calendar.currentDate);
      // what was already paid or due before tracking began isn't booked again
      var e = earningsBy(save, Y)[id] || { salary: 0, dead: 0 };
      s.booked = { salary: e.salary, dead: e.dead };
      s.paydays = paydaysDue(Y, save.calendar.currentDate);
    }
    return t.seasons[Y];
  }
  function book(save, id, side, key, amount) {
    var s = seasonRec(save, id), t = teamRec(save, id);
    if (!s || !(amount > 0)) return;
    amount = Math.round(amount);
    s[side][key] = (s[side][key] || 0) + amount;
    t.cash += side === 'revenue' ? amount : -amount;
  }

  /**
   * Adds missing finance state (new dynasty, older save): config defaults and, for
   * each team, cash, hype, legacy and a ticket price. Never changes contracts,
   * ratings or results; the current season is tracked from today.
   */
  function ensure(save) {
    if (!save.finances || !save.finances.config) return save;
    var c = save.finances.config;
    if (typeof c.salaryFloorPct !== 'number') c.salaryFloorPct = MODEL.salaryFloorPct;
    if (!c.tickets) c.tickets = { min: MODEL.tickets.min, max: MODEL.tickets.max };
    if (!save.finances.teams || typeof save.finances.teams !== 'object') save.finances.teams = {};
    (save.teams || []).forEach(function (t) {
      if (save.finances.teams[t.id]) return;
      var m = market(save, t.id);
      var rec = save.finances.teams[t.id] = { cash: Math.round(MODEL.openingCash[m] * scale(save)), hype: 0, legacy: 0, ticketPrice: 0, seasons: {} };
      rec.hype = Math.round(clamp(hypeTarget(save, t.id), 5, 95) * 10) / 10;
      rec.ticketPrice = recommendedPrice(save, t.id);
      seasonRec(save, t.id);
    });
    return save;
  }

  /* --- fan hype ------------------------------------------------------------------------ */

  /** What the fans' mood is heading toward now. -> number (not clamped) and its parts. */
  function hypeParts(save, id) {
    var H = MODEL.hype, rec = teamRec(save, id), parts = {};
    parts.market = H.base[market(save, id)];
    var row = standingsRow(save, id), g = row ? row.w + row.l : 0;
    var wp = g ? row.w / g : 0.5, w = Math.min(1, g / H.recordGames);
    parts.record = (wp - 0.5) * H.record * w;
    parts.recent = row && g >= 10 && row.l10 ? (row.l10.w - 5) * H.last10 : 0;
    var st = row && row.streak, n = st && st.count >= H.streakFrom ? Math.min(H.streakMax, st.count - 2) : 0;
    parts.streak = !n ? 0 : st.type === 'W' ? n : -n;
    parts.contention = row && g >= 20 && row.confRank ? (row.confRank <= 2 ? H.contention[0] : row.confRank <= 4 ? H.contention[1] : 0) : 0;
    var ovr = roster(save, id).map(function (p) { return p.overall; }).sort(function (a, b) { return b - a; });
    parts.stars = 0;
    for (var i = 0; i < H.star.length; i++) if ((ovr[0] || 0) >= H.star[i][0]) { parts.stars = H.star[i][1]; break; }
    if ((ovr[1] || 0) >= H.secondStar[0]) parts.stars += H.secondStar[1];
    parts.legacy = rec ? rec.legacy || 0 : 0;
    var young = roster(save, id).filter(function (p) { return p.age <= 24; }).map(function (p) { return p.potential || p.overall; }).sort(function (a, b) { return b - a; }).slice(0, 3);
    parts.rebuild = g >= 10 && wp < 0.4 && young.length === 3 && young.reduce(function (a, b) { return a + b; }, 0) / 3 >= 75 ? H.rebuild : 0;
    // this season's results against Established rivals (scripts/rivalries.js; League Rules › Rivalry Attendance)
    var RV = deps().Rivalries;
    parts.rivals = RV && save.rivalries ? RV.hypeEdge(save, id) : 0;
    return parts;
  }
  function hypeTarget(save, id) { var p = hypeParts(save, id); return Object.keys(p).reduce(function (s, k) { return s + p[k]; }, 0); }
  function moveHype(save, id) {
    var t = teamRec(save, id);
    if (!t) return;
    var target = clamp(hypeTarget(save, id), 0, 100), H = MODEL.hype;
    t.hype = r2(clamp(t.hype + clamp((target - t.hype) * H.step, -H.maxStep, H.maxStep), 0, 100));
  }

  // Standings for the season (cached per call site via HDStandings' own cache)
  function standingsRow(save, id, Y) {
    var S = deps().Standings;
    if (!S || !save.schedule) return null;
    try { var st = S.compute(save, Y || save.calendar.seasonYear); return st && st.teams ? st.teams[id] || null : null; } catch (e) { return null; }
  }

  /* --- attendance and tickets ---------------------------------------------------------- */

  function fairPrice(save, id) {
    var A = MODEL.attendance, t = teamRec(save, id), h = t ? t.hype : 50;
    return A.fairPrice * scale(save) * (1 + (h - 50) * A.fairHype) * A.priceMarket[market(save, id)];
  }
  function bestPlayer(save, id) { return roster(save, id).reduce(function (m, p) { return Math.max(m, p.overall); }, 0); }

  /**
   * Demand for a home game as a share of capacity, before noise.
   * opts: { opponentId, date, playoffs, price } (no opponent: an average one, midweek)
   */
  function demandShare(save, homeId, opts) {
    var t = teamRec(save, homeId), price = opts.price || (t && t.ticketPrice) || fairPrice(save, homeId);
    return demandBase(save, homeId, opts) * priceFactor(save, homeId, price);
  }
  function priceFactor(save, homeId, price) { return Math.pow(fairPrice(save, homeId) / Math.max(1, price), MODEL.attendance.elasticity); }
  // Everything but the price (demand is judged on the regular-season price, also in the playoffs)
  function demandBase(save, homeId, opts) {
    var A = MODEL.attendance, t = teamRec(save, homeId), h = t ? t.hype : 50;
    var f = A.base + (h - 50) * A.hype + A.market[market(save, homeId)];
    var row = standingsRow(save, homeId), g = row ? row.w + row.l : 0;
    if (g) f += (row.w / g - 0.5) * A.record * Math.min(1, g / 10);
    if (opts.opponentId) {
      var o = teamRec(save, opts.opponentId);
      f += ((o ? o.hype : 50) - 50) * A.oppHype + (bestPlayer(save, opts.opponentId) >= 85 ? A.oppStar : 0);
      // a division opponent, or an active rivalry when its demand is larger (never both: scripts/rivalries.js)
      var a = teamById(save, homeId), b = teamById(save, opts.opponentId), RV = deps().Rivalries;
      var div = a && b && a.division && a.division === b.division ? A.rival : 0;
      f += Math.max(div, RV && save.rivalries ? RV.attendanceBoost(save, homeId, opts.opponentId) : 0);
    }
    if (opts.date) f += A.weekday[deps().Season.weekday(opts.date)] || 0;
    if (bestPlayer(save, homeId) >= 85) f += A.homeStar;
    if (opts.playoffs) f += A.playoffs;
    return Math.max(A.min, f);                       // a floor on interest, before the price: a bad team can't gouge
  }
  function seatsFor(save, homeId, share) { var cap = capacity(save, homeId); return Math.round(cap * clamp(share, 0, 1)); }
  function perFanConcessions(save, id) { var t = teamRec(save, id); return MODEL.concessions * scale(save) * (0.8 + (t ? t.hype : 50) / 250); }

  /** Estimate for an average future home game at `price` -> { attendance, share, ticketRevenue, concessions, capacity } */
  function projection(save, id, price) {
    price = price || teamRec(save, id).ticketPrice;
    var att = seatsFor(save, id, demandShare(save, id, { price: price })), cap = capacity(save, id);
    return { attendance: att, share: att / cap, capacity: cap, ticketRevenue: Math.round(att * price), concessions: Math.round(att * perFanConcessions(save, id)) };
  }
  /** The price that maximizes projected ticket + concessions revenue per home game (whole dollars). */
  function recommendedPrice(save, id) {
    var rg = ticketRange(save), best = rg.min, bestRev = -1, per = perFanConcessions(save, id), base = demandBase(save, id, {});
    for (var p = rg.min; p <= rg.max; p++) {
      var att = seatsFor(save, id, base * priceFactor(save, id, p)), rev = att * (p + per);
      if (rev > bestRev + 1) { bestRev = rev; best = p; }
    }
    return best;
  }
  /** The user's ticket price (whole dollars within the range); affects future home games only. */
  function setTicketPrice(save, id, price) {
    var t = teamRec(save, id), rg = ticketRange(save);
    if (!t || !isFinite(price)) return null;
    t.ticketPrice = clamp(Math.round(price), rg.min, rg.max);
    return t.ticketPrice;
  }

  /* --- game, payday and season events ------------------------------------------------- */

  /**
   * A completed game (HDGameSim.finish): attendance and gate for the home team, arena
   * costs, travel for the visitors, then both teams' hype. Regular season and playoffs
   * (preseason and neutral-site games aren't booked). Idempotent per game.
   */
  function recordGame(save, g) {
    if (!save.finances || !save.finances.teams || !g || g.neutral) return null;
    var playoffs = g.phase === 'playoffs' || g.phase === 'finals' || g.phase === 'play-in';
    if (g.phase !== 'regular' && !playoffs) return null;
    ensure(save);
    var home = seasonRec(save, g.homeId, g.seasonYear), away = seasonRec(save, g.awayId, g.seasonYear);
    if (!home || !away || home.games[g.id] || home.closed) return null;
    var k = scale(save), t = teamRec(save, g.homeId), price = t.ticketPrice;
    var share = demandShare(save, g.homeId, { opponentId: g.awayId, date: g.date, playoffs: playoffs, price: price });
    share *= 1 + deps().R.rng('fin-att:' + deps().R.seedOf(save) + ':' + g.id).normal() * MODEL.attendance.noise;
    var att = seatsFor(save, g.homeId, share), cap = capacity(save, g.homeId);
    var gate = playoffs ? Math.round(att * price * MODEL.playoffPrice) : Math.round(att * price);
    home.games[g.id] = 1;
    g.attendance = att;                       // the game's own record (Team History schedule); not read back here
    if (playoffs) { home.playoffHomeGames++; home.playoffAttendance += att; book(save, g.homeId, 'revenue', 'playoffs', gate); }
    else {
      home.homeGames++; home.attendance += att; home.capacityTotal += cap; home.priceSum += price; home.ticketRevenue += gate;
      if (att >= cap) home.sellouts++;
      book(save, g.homeId, 'revenue', 'tickets', gate);
    }
    book(save, g.homeId, 'revenue', 'concessions', att * perFanConcessions(save, g.homeId));
    book(save, g.homeId, 'expenses', 'arena', (MODEL.arena.perGame + MODEL.arena.perFan * att) * k);
    if (!away.games[g.id]) {
      away.games[g.id] = 1;
      var ctx = null;
      try { ctx = deps().Schedule.context ? deps().Schedule.context(save, g, g.awayId) : null; } catch (e) { ctx = null; }
      book(save, g.awayId, 'expenses', 'travel', (MODEL.travel.perGame + MODEL.travel.perMile * (ctx && ctx.travelMiles || 0)) * k);
    }
    moveHype(save, g.homeId); moveHype(save, g.awayId);
    return { attendance: att, capacity: cap, gate: gate, playoffs: playoffs };
  }

  function paydaysDue(Y, date) {
    var C = deps().Contracts;
    return C && C.paydays ? C.paydays(Y).filter(function (d) { return deps().Season.compareDates(d, date) <= 0; }).length : 0;
  }
  // Contract earnings by paying team for a season: { [teamId]: { salary, dead } }
  function earningsBy(save, Y) {
    var out = {}, E = save.contracts && save.contracts.earnings;
    if (!E) return out;
    Object.keys(E).forEach(function (pid) {
      E[pid].forEach(function (e) {
        if (e.seasonYear !== Y || e.kind === 'minimum-payroll') return;   // booked as the 'floor' expense when the season closes
        var o = out[e.teamId] = out[e.teamId] || { salary: 0, dead: 0 };
        o[e.kind === 'dead' ? 'dead' : 'salary'] += e.amount;
      });
    });
    return out;
  }
  function staffPayroll(save, id) {
    var C = save.coaches, items = C && C.items, total = 0;
    if (!items) return 0;
    (Array.isArray(items) ? items : Object.keys(items).map(function (k) { return items[k]; })).forEach(function (c) {
      if (c && c.teamId === id && c.contract && c.contract.salary > 0 && c.status !== 'retired') total += c.contract.salary;
    });
    return total;
  }
  // team operations (scripts/team-ops.js): the scout's and trainer's salaries, the operational budgets
  function TO() { return typeof module === 'object' && module.exports ? require('./team-ops.js') : (typeof self !== 'undefined' ? self.HDTeamOps : null); }
  function opsStaff(save, id) { var T = TO(); return T && save.teamOps ? T.staffPayroll(save, id) : 0; }
  // the operations figure already pays for Standard budgets: only the difference from Standard is booked
  function opsBudget(save, id) { var T = TO(); return T && save.teamOps ? T.budgetCost(save, id).total - T.standardBudgetCost(save) : 0; }
  /** A one-off expense (e.g. a fired staff member's remaining contract) in the current season's books. */
  // Commissioner Mode (scripts/commissioner.js): move a team's cash by `delta` through the season's
  // ledger ('League adjustments' lines), so opening cash + revenue − expenses still equals cash.
  function adjustCash(save, id, delta) {
    ensure(save);
    if (!teamRec(save, id) || !seasonRec(save, id) || !delta) return false;
    book(save, id, delta > 0 ? 'revenue' : 'expenses', delta > 0 ? 'adjustIn' : 'adjustOut', Math.abs(delta));
    return true;
  }
  function bookExpense(save, id, key, amount) { if (EXPENSES.indexOf(key) === -1) return false; ensure(save); book(save, id, 'expenses', key, amount); return true; }
  function annualRevenue(save, id) {
    var A = MODEL.annual, m = market(save, id), t = teamRec(save, id), h = t ? t.hype : 50, k = scale(save);
    var stars = roster(save, id).filter(function (p) { return p.overall >= 85; }).length;
    return {
      broadcast: (A.national + A.local[m] * (0.7 + h / 100 * 0.6)) * k,
      sponsorship: A.sponsorship[m] * (0.6 + h / 100 * 0.8) * k,
      merchandise: A.merchandise[m] * (0.4 + h / 100) * (1 + 0.15 * stars) * k
    };
  }

  /**
   * Paydays up to `date` (from HDDynasty.advanceDate, after contract paychecks):
   * broadcasting, sponsorship, merchandise, operations and staff (1/12 each), and the
   * player salaries / dead money the contracts actually paid. Idempotent.
   */
  function accrue(save, date) {
    if (!save.finances || !save.finances.config || !save.contracts) return save;
    ensure(save);
    var Y = save.calendar.seasonYear, due = paydaysDue(Y, date || save.calendar.currentDate), n = 12, earned = null;
    (save.teams || []).forEach(function (t) {
      var s = seasonRec(save, t.id, Y);
      if (!s || s.closed) return;
      if (due > s.paydays) {
        var ann = annualRevenue(save, t.id), k = scale(save);
        for (var i = s.paydays; i < due; i++) {
          book(save, t.id, 'revenue', 'broadcast', ann.broadcast / n);
          book(save, t.id, 'revenue', 'sponsorship', ann.sponsorship / n);
          book(save, t.id, 'revenue', 'merchandise', ann.merchandise / n);
          book(save, t.id, 'expenses', 'operations', Math.max(0, MODEL.annual.operations * k + opsBudget(save, t.id)) / n);
          book(save, t.id, 'expenses', 'staff', (staffPayroll(save, t.id) + opsStaff(save, t.id)) / n);
        }
        s.paydays = due;
        if (Ctl().ai(save, t.id)) teamRec(save, t.id).ticketPrice = recommendedPrice(save, t.id);   // CPU teams re-price (a frozen team keeps its price)
      }
      earned = earned || earningsBy(save, Y);
      var e = earned[t.id] || { salary: 0, dead: 0 };
      if (e.salary > s.booked.salary) { book(save, t.id, 'expenses', 'salaries', e.salary - s.booked.salary); s.booked.salary = e.salary; }
      if (e.dead > s.booked.dead) { book(save, t.id, 'expenses', 'dead', e.dead - s.booked.dead); s.booked.dead = e.dead; }
    });
    return save;
  }

  function sum(o) { return Object.keys(o).reduce(function (s, k) { return s + (o[k] || 0); }, 0); }
  function attendanceRanks(save, Y) {
    var rows = (save.teams || []).map(function (t) {
      var s = teamRec(save, t.id) && teamRec(save, t.id).seasons[Y];
      return { id: t.id, avg: s && s.homeGames ? s.attendance / s.homeGames : null };
    }).filter(function (r) { return r.avg != null; }).sort(function (a, b) { return b.avg - a.avg; });
    var out = {};
    rows.forEach(function (r, i) { out[r.id] = i + 1; });
    return out;
  }

  /**
   * Closes the season (HDGameSim.startNextSeason, before the calendar moves): remaining
   * paychecks, the luxury tax on the final payroll, playoff and title effects on hype
   * and legacy, then a frozen snapshot (record, attendance and rank, payroll and the
   * season's cap / floor / tax line, closing cash). Idempotent.
   */
  function closeSeason(save, date) {
    if (!save.finances || !save.finances.config) return save;
    ensure(save);
    var Y = save.calendar.seasonYear, d = deps();
    accrue(save, date || save.calendar.currentDate);
    var ranks = attendanceRanks(save, Y), sch = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    var seeds = sch && sch.postseason && sch.postseason.seeds ? Object.keys(sch.postseason.seeds).reduce(function (a, k) { return a.concat(sch.postseason.seeds[k] || []); }, []) : [];
    var champ = sch && sch.postseason ? sch.postseason.champion : null, H = MODEL.hype, L = H.legacy;
    // the minimum payroll, on the final payroll of every team still open
    var floor = salaryFloor(save), mode = floorPenaltyMode(save), charge = mode === 'pay' || mode === 'distribute';
    // the final payrolls and tax bills first: revenue sharing and the tax distribution need every team's
    var open = (save.teams || []).filter(function (t) { var s = seasonRec(save, t.id, Y); return s && !s.closed; }), pays = {}, taxes = {};
    open.forEach(function (t) {
      // the full payroll: maternity cap relief never reduces the tax or the minimum payroll (scripts/maternity.js)
      pays[t.id] = d.Contracts && save.contracts ? d.Contracts.teamPayroll(save, t.id, null, { gross: true }) : null;
      taxes[t.id] = pays[t.id] == null ? 0 : d.Finance.taxBill(pays[t.id], cfg(save));
    });
    var shares = sharingPlan(save, open.map(function (t) { return t.id; }), taxes, Y);
    open.forEach(function (t) {
      var s = seasonRec(save, t.id, Y), rec = teamRec(save, t.id);
      var payroll = pays[t.id], tax = taxes[t.id], sh = shares[t.id];
      book(save, t.id, 'expenses', 'tax', tax);
      book(save, t.id, 'expenses', 'sharingOut', sh.out);
      book(save, t.id, 'revenue', 'sharingIn', sh['in']);
      book(save, t.id, 'revenue', 'taxShare', sh.taxShare);
      var below = floor != null && payroll != null && payroll < floor, penalty = below && charge ? floor - payroll : 0, paidTo = 0;
      // 'distribute': the shortfall goes to the rostered players under contract, equal whole-dollar
      // shares (the leftover dollars to the first in roster order); nobody to pay -> a penalty
      if (penalty && mode === 'distribute' && d.Contracts && d.Contracts.addEarning) {
        var paid = roster(save, t.id).filter(function (p) { return d.Contracts.activeContract(save, p.id); });
        paid.forEach(function (p, i) { d.Contracts.addEarning(save, p.id, Y, t.id, Math.floor(penalty / paid.length) + (i < penalty % paid.length ? 1 : 0), 'minimum-payroll'); });
        paidTo = paid.length;
      }
      book(save, t.id, 'expenses', 'floor', penalty);
      var inPlayoffs = seeds.indexOf(t.id) !== -1;
      var won = sch && sch.series ? sch.series.filter(function (x) { return x.winnerId === t.id; }).length : 0;
      rec.legacy = clamp((rec.legacy || 0) + (inPlayoffs ? L.playoffs + won * L.series : L.missed) + (champ === t.id ? L.title : 0), L.min, L.max);
      if (inPlayoffs) rec.hype = clamp(rec.hype + H.playoffs, 0, 100);
      if (champ === t.id) rec.hype = clamp(rec.hype + H.title, 0, 100);
      var row = standingsRow(save, t.id, Y);
      Object.assign(s, {
        closed: true, wins: row ? row.w : null, losses: row ? row.l : null, hype: r2(rec.hype),
        avgAttendance: s.homeGames ? Math.round(s.attendance / s.homeGames) : null, attendanceRank: ranks[t.id] || null,
        avgPrice: s.homeGames ? Math.round(s.priceSum / s.homeGames) : null, closingCash: rec.cash, payroll: payroll,
        salaryFloor: floor, salaryCap: cfg(save).salaryCap, luxuryTax: cfg(save).luxuryTax, taxPaid: tax,
        belowFloor: below, floorPenalty: penalty, floorMode: mode, floorPlayers: paidTo,
        localRevenue: sh.local, sharePct: sh.pct, sharingNet: sh['in'] - sh.out, taxShare: sh.taxShare,
        playoffs: inPlayoffs, champion: champ === t.id
      });
      delete s.games;
      // the summer: legacy fades a little, hype drifts back toward the market's baseline
      rec.legacy = r2(rec.legacy * L.decay);
      rec.hype = r2(rec.hype + (H.base[market(save, t.id)] - rec.hype) * H.offseasonDrift);
    });
    return save;
  }

  /* --- revenue sharing ------------------------------------------------------------------------ */

  // local revenue on a season's books: everything but the national broadcast deal and the playoff gate
  function localRevenue(save, s) {
    var r = s.revenue || {}, national = Math.round(MODEL.annual.national * scale(save) * (s.paydays || 0) / 12);
    return Math.max(0, (r.tickets || 0) + (r.concessions || 0) + (r.merchandise || 0) + (r.sponsorship || 0) + Math.max(0, (r.broadcast || 0) - national));
  }
  // -> { [teamId]: { local, pct, out, in, taxShare } } for these teams on their current books (zero-sum)
  function sharingPlan(save, ids, taxes, Y) {
    var c = cfg(save), pct = c.revenueSharePct > 0 ? Math.min(100, c.revenueSharePct) : 0, out = {}, pool = 0;
    ids.forEach(function (id) {
      var s = seasonRec(save, id, Y), local = s ? localRevenue(save, s) : 0, pay = pct ? Math.round(local * pct / 100) : 0;
      out[id] = { local: local, pct: pct, out: pay, 'in': 0, taxShare: 0 };
      pool += pay;
    });
    function split(total, to, key) {
      if (!(total > 0) || !to.length) return;
      var each = Math.floor(total / to.length), extra = total - each * to.length;
      to.forEach(function (id, i) { out[id][key] += each + (i < extra ? 1 : 0); });
    }
    split(pool, ids, 'in');
    if (c.taxDistribution) {
      var taxTotal = ids.reduce(function (a, id) { return a + (taxes[id] || 0); }, 0);
      split(taxTotal, ids.filter(function (id) { return !(taxes[id] > 0); }), 'taxShare');
    }
    return out;
  }
  /** Revenue sharing and tax distribution if the season closed today (the books so far and today's payrolls). -> { local, pct, out, in, taxShare, net } | null */
  function sharingProjection(save, id) {
    ensure(save);
    var Y = save.calendar.seasonYear, d = deps(), c = cfg(save);
    if (!(c.revenueSharePct > 0) && !c.taxDistribution) return null;
    var ids = (save.teams || []).filter(function (t) { var s = seasonRec(save, t.id, Y); return s && !s.closed; }).map(function (t) { return t.id; });
    if (ids.indexOf(id) === -1) return null;
    var taxes = {};
    ids.forEach(function (t) { var p = d.Contracts && save.contracts ? d.Contracts.teamPayroll(save, t, null, { gross: true }) : null; taxes[t] = p == null ? 0 : d.Finance.taxBill(p, c); });
    var p = sharingPlan(save, ids, taxes, Y)[id];
    return Object.assign({ net: p['in'] + p.taxShare - p.out }, p);
  }

  /* --- views ---------------------------------------------------------------------------- */

  /**
   * Everything the Finances tab shows for a team and season (current season: live).
   * -> { seasonYear, wins, losses, revenue{}, expenses{}, totalRevenue, totalExpenses, net, cash,
   *      openingCash, hype, hypeLabel, hypeParts, attendance{ capacity, avg, rank, occupancy, total, sellouts, homeGames },
   *      tickets{ price, recommended, range, projection, revenue }, obligations{ salaryRemaining, taxEstimate, floorEstimate }, trackedFrom, partial }
   */
  function summary(save, id, Y) {
    ensure(save);
    Y = Y || save.calendar.seasonYear;
    var t = teamRec(save, id), s = t && (Y === save.calendar.seasonYear ? seasonRec(save, id, Y) : t.seasons[Y]);
    if (!s) return null;
    var row = s.closed ? { w: s.wins, l: s.losses } : standingsRow(save, id, Y), cap = capacity(save, id), C = deps().Contracts;
    var totalRevenue = sum(s.revenue), totalExpenses = sum(s.expenses);
    var payroll = C && save.contracts ? C.teamPayroll(save, id) : null;
    // salary still to be paid this season (contracts: payable less paid, for this team)
    var remaining = 0;
    if (!s.closed && save.contracts) {
      Object.keys(save.contracts.contracts).forEach(function (cid) {
        var c = save.contracts.contracts[cid], y = C.yearFor(c, Y);
        if (!y || y.optionStatus === 'declined') return;
        var payer = c.status === 'active' ? c.teamId : (c.status === 'waived' || c.status === 'bought-out') ? c.waivedBy : null;
        if (payer !== id) return;
        var owed = c.status === 'active' ? y.salary : (y.payable || 0);
        remaining += Math.max(0, owed - (y.paid || 0));
      });
    }
    var rg = ticketRange(save);
    return {
      seasonYear: Y, closed: !!s.closed, wins: row ? row.w : null, losses: row ? row.l : null,
      revenue: s.revenue, expenses: s.expenses, totalRevenue: totalRevenue, totalExpenses: totalExpenses, net: totalRevenue - totalExpenses,
      cash: s.closed ? s.closingCash : t.cash, openingCash: s.openingCash,
      hype: s.closed ? s.hype : t.hype, hypeLabel: hypeLabel(s.closed ? s.hype : t.hype), hypeStart: s.hypeStart, hypeParts: s.closed ? null : hypeParts(save, id), legacy: t.legacy,
      attendance: { capacity: cap, homeGames: s.homeGames, total: s.attendance, sellouts: s.sellouts,
        avg: s.homeGames ? Math.round(s.attendance / s.homeGames) : null, occupancy: s.capacityTotal ? s.attendance / s.capacityTotal : null,
        rank: s.closed ? s.attendanceRank : attendanceRanks(save, Y)[id] || null, teams: (save.teams || []).length,
        playoffHomeGames: s.playoffHomeGames, playoffAttendance: s.playoffAttendance },
      tickets: { price: t.ticketPrice, recommended: recommendedPrice(save, id), range: rg, projection: s.closed ? null : projection(save, id, t.ticketPrice),
        revenue: s.revenue.tickets, avgPrice: s.homeGames ? Math.round(s.priceSum / s.homeGames) : null },
      payroll: payroll,
      obligations: { salaryRemaining: s.closed ? 0 : remaining, taxEstimate: s.closed ? null : payroll == null ? null : deps().Finance.taxBill(payroll, cfg(save)),
        floorEstimate: s.closed || payroll == null ? null : floorPenaltyMode(save) === 'warning' || floorPenaltyMode(save) === 'off' ? 0 : Math.max(0, salaryFloor(save) - payroll) },
      trackedFrom: s.trackedFrom, partial: !!(s.trackedFrom && seasonStart(save, Y) && deps().Season.compareDates(s.trackedFrom, seasonStart(save, Y)) > 0)
    };
  }
  function seasonStart(save, Y) {
    var sch = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    var first = sch && sch.games ? sch.games.filter(function (g) { return g.phase === 'regular'; })[0] : null;
    return first ? first.date : null;
  }

  /**
   * Season-by-season history, newest first. Closed seasons are their frozen snapshot;
   * the current season is live; seasons the league played before finances were
   * tracked are rows with tracked: false (nothing invented).
   */
  function history(save, id) {
    ensure(save);
    var t = teamRec(save, id), cur = save.calendar.seasonYear, rows = [];
    var years = Object.keys(t.seasons).map(Number);
    var played = save.schedule && save.schedule.seasons ? Object.keys(save.schedule.seasons).map(Number) : [];
    played.forEach(function (y) { if (y <= cur && years.indexOf(y) === -1) rows.push({ seasonYear: y, tracked: false }); });
    years.forEach(function (y) {
      var s = t.seasons[y];
      if (s.closed) {
        rows.push({ seasonYear: y, tracked: true, current: false, wins: s.wins, losses: s.losses, hype: s.hype, avgAttendance: s.avgAttendance, attendanceRank: s.attendanceRank,
          avgPrice: s.avgPrice, ticketRevenue: s.revenue.tickets, revenue: sum(s.revenue), expenses: sum(s.expenses), net: sum(s.revenue) - sum(s.expenses),
          closingCash: s.closingCash, payroll: s.payroll, salaryFloor: s.salaryFloor, salaryCap: s.salaryCap, luxuryTax: s.luxuryTax, taxPaid: s.taxPaid, partial: false });
      } else {
        var m = summary(save, id, y);
        rows.push({ seasonYear: y, tracked: true, current: true, wins: m.wins, losses: m.losses, hype: m.hype, avgAttendance: m.attendance.avg, attendanceRank: m.attendance.rank,
          avgPrice: m.tickets.avgPrice, ticketRevenue: m.revenue.tickets, revenue: m.totalRevenue, expenses: m.totalExpenses, net: m.net, closingCash: m.cash,
          payroll: m.payroll, salaryFloor: salaryFloor(save), salaryCap: cfg(save).salaryCap, luxuryTax: cfg(save).luxuryTax, taxPaid: null, partial: m.partial });
      }
    });
    return rows.sort(function (a, b) { return b.seasonYear - a.seasonYear; });
  }

  /**
   * The league's salary cap by season, newest first: the recorded financial rules
   * (save.league.financeHistory, HDDynasty.recordFinanceSeason) where they exist, else what a
   * closed season's books kept (cap, threshold, minimum payroll; the rest unknown -> null).
   * -> [{ seasonYear, salaryCap, luxuryTax, minPayroll, capType, taxEnabled, growth: { from, to, rate, mode } | null,
   *       minSalary, maxSalary (first-year minimum for a newcomer, maximum for a 10+ season veteran; null when unknown),
   *       mode (the growth rule that season: 'none' | 'fixed' | 'random'; null when unknown),
   *       index (cumulative financial growth index: 1 in the league's first season, × to / from at every growth step),
   *       source: 'rules' | 'books' }]
   * The index counts the annual growth rule only (a cap the user set by hand isn't inflation). Nothing is
   * recalculated from today's settings: each season shows what it recorded.
   */
  function capHistory(save) {
    var H = (save.league && save.league.financeHistory) || {}, years = {}, out = [];
    Object.keys(H).forEach(function (y) { years[y] = true; });
    var books = {};
    (save.teams || []).forEach(function (t) {
      var r = save.finances && save.finances.teams && save.finances.teams[t.id];
      Object.keys((r && r.seasons) || {}).forEach(function (y) { var s = r.seasons[y]; if (s && s.closed && !books[y]) { books[y] = s; years[y] = true; } });
    });
    var FR = deps().FinRules, idx = 1;
    Object.keys(years).map(Number).sort(function (a, b) { return a - b; }).forEach(function (y) {
      var h = H[y], R = h && h.rules, b = books[y], g = h && h.growth || null;
      if (g && g.from > 0) idx *= g.to / g.from;
      if (R) out.push({ seasonYear: y, salaryCap: R.salaryCap, luxuryTax: R.luxuryTax, minPayroll: R.minPayrollEnabled === 'off' ? null : R.minPayroll,
        capType: R.capType, taxEnabled: R.taxEnabled !== 'off', minPayrollOn: R.minPayrollEnabled !== 'off', growth: g, source: 'rules',
        minSalary: FR ? FR.minimumFor(R, 0, R.salaryCap) : null, maxSalary: FR && R.maxSalaryMode !== 'none' ? FR.maximumFor(R, 10, R.salaryCap) : null,
        mode: R.capGrowthMode || null, index: idx });
      else if (b) out.push({ seasonYear: y, salaryCap: b.salaryCap != null ? b.salaryCap : null, luxuryTax: b.luxuryTax != null ? b.luxuryTax : null,
        minPayroll: b.salaryFloor != null ? b.salaryFloor : null, capType: null, taxEnabled: null, minPayrollOn: null, growth: g, source: 'books',
        minSalary: null, maxSalary: null, mode: g ? g.mode || null : null, index: idx });
    });
    return out.reverse();
  }

  /**
   * The inflation picture for the Settings screen: this season's and last season's official rates
   * (hundredths of a percent; null when the cap didn't move under the growth rule or nothing was
   * recorded) and the cumulative growth index since the league began.
   */
  function inflationStatus(save) {
    var rows = capHistory(save), Y = save.calendar.seasonYear;
    var cur = rows.filter(function (r) { return r.seasonYear === Y; })[0], prev = rows.filter(function (r) { return r.seasonYear === Y - 1; })[0];
    return { current: cur && cur.growth ? cur.growth.rate : null, previous: prev && prev.growth ? prev.growth.rate : null, index: rows.length ? rows[0].index : 1,
      seasons: rows.filter(function (r) { return r.growth; }).length };
  }

  /** Payroll position against the floor, cap and tax line (thresholds from the league config). */
  function payrollStatus(save, id) {
    var C = deps().Contracts, pay = C && save.contracts ? C.teamPayroll(save, id) : null, c = cfg(save), floor = salaryFloor(save);
    if (pay == null) return { payroll: null, salaryFloor: floor, salaryCap: c.salaryCap, luxuryTax: c.luxuryTax, flags: [] };
    // Financial Rules: no cap flag without a cap ('hard' marks a hard cap), no tax flag without a tax
    var flags = floor == null ? [] : [pay < floor ? 'below-floor' : 'above-floor'];
    if (c.capType !== 'none') flags.push(pay > c.salaryCap ? (c.capType === 'hard' ? 'over-hard-cap' : 'over-cap') : 'under-cap');
    if (pay > c.luxuryTax && c.taxEnabled !== false) flags.push('over-tax');
    return { payroll: pay, salaryFloor: floor, floorDiff: floor == null ? null : pay - floor, salaryCap: c.salaryCap, capSpace: c.salaryCap - pay, luxuryTax: c.luxuryTax,
      taxDiff: pay - c.luxuryTax, taxBill: deps().Finance.taxBill(pay, c), flags: flags };
  }

  /** Validation of a team's finance record (dynasty validation). */
  function isValidTeam(t) {
    return !!t && isFinite(t.cash) && typeof t.hype === 'number' && t.hype >= 0 && t.hype <= 100 && t.ticketPrice > 0 &&
      t.seasons && typeof t.seasons === 'object' && Object.keys(t.seasons).every(function (k) {
        var s = t.seasons[k];
        return s && s.revenue && s.expenses && Number.isInteger(s.homeGames) && s.homeGames >= 0 && isFinite(s.openingCash);
      });
  }

  return {
    adjustCash: adjustCash, MODEL: MODEL, LABELS: LABELS, REVENUE: REVENUE, EXPENSES: EXPENSES, RARE: RARE, floorPenaltyMode: floorPenaltyMode, HYPE_TIERS: HYPE_TIERS,
    ensure: ensure, capHistory: capHistory, inflationStatus: inflationStatus, sharingProjection: sharingProjection, localRevenue: localRevenue, hypeLabel: hypeLabel, hypeTarget: hypeTarget, hypeParts: hypeParts, salaryFloor: salaryFloor, ticketRange: ticketRange,
    capacity: capacity, demandShare: demandShare, projection: projection, recommendedPrice: recommendedPrice, setTicketPrice: setTicketPrice,
    recordGame: recordGame, accrue: accrue, closeSeason: closeSeason, attendanceRanks: attendanceRanks, summary: summary, history: history,
    payrollStatus: payrollStatus, isValidTeam: isValidTeam, bookExpense: bookExpense, staffPayroll: function (save, id) { return staffPayroll(save, id) + opsStaff(save, id); }
  };
});
