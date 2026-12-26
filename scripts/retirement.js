/* ==========================================================================
   HOOPS DYNASTY — player retirement (model: no DOM)

   Career status (careerStatus): 'prospect' (a draft prospect), 'active' (on a
   roster), 'free-agent' (in the pool), 'retiring' (announced: this season is the
   last; still active and playing), 'retired' (save.retiredPlayers).

   WHEN (persisted, so reloading or opening profiles never re-rolls anything):
     Season end — process(save, date) from HDGameSim.advanceDay, the day the
       Finals end (phase 'offseason'; not players still on waivers), BEFORE expansion protection, the
       expansion draft, the rookie draft and free agency (retired players are
       gone before any of them). The draft lottery is held in May, during the
       playoffs; it only reads team records, so no player decision depends on
       it. completeForRollover runs it at the rollover if it hasn't happened
       (leagues advanced without advanceDay). Once per season (done[Y]).
     In season — unsigned free agents only, once, from CONFIG.midseason (Feb 1)
       of the season year: only players unsigned since before opening night with
       a real reason (age, or unsigned for seasons), at a fraction of the
       season-end chance. Rostered players never retire mid-season.
     Farewell announcements — announce(save, S, date) at the rollover into
       season S (after development, free agency): prominent veterans may say S is
       their last season (p.retiring); they play on normally (nothing changes
       their ratings, minutes or games) and retire at S's season end. At most
       CONFIG.farewell.max a season.

   DECISION (chance(save, p, Y, ctx) -> { p, reasons }), seeded per player and
   season (HDRandom.rng('retire:<dynasty>:<Y>:<player>')), never the engine's:
     a logistic curve in age around a midpoint (CONFIG.age50) that moves with
       overall (better players last longer), last season's role (MPG), the last
       offseason's regression (HDDevelopment record), recurring serious injuries
       (injuryHistory), guaranteed money still owed (HDContracts: players don't
       walk away from it), time unsigned and market demand (free agents below
       the league's replacement level), career length, morale and work ethic.
     Young players: productive players under 30 essentially never retire
       (capped at CONFIG.youngCap); a free agent with no market (below the
       league's replacement level), unsigned for CONFIG.noMarket.years+ seasons
       (youngYears under youngAge), may retire from noMarket.age.
     Age alone never forces it: an 85+ veteran in a big role can play past 40.

   PROCESSING (retire): the contract ends through HDContracts.retire (the
   existing rule: remaining guaranteed money is forfeited and recorded on the
   'retired' transaction), the player leaves the roster / pool (lineup refilled,
   morale events dropped, a new captain if needed; off the trade block), may move into coaching (HDCoaches.considerCoaching,
   as before), and is archived — never deleted or regenerated — in
   save.retiredPlayers with retiredDate, retired: true and
     retirement = { seasonYear, date, age, teamId, teamName, seasons, announced,
                    midseason, reasons: [string] }
   teamId / teamName = the most recent franchise (a free agent's last team).

   REPORT: save.retirement.reports[Y] = { seasonYear, date, seen, rows: [Row] }
     Row = { id, name, age, teamId, teamName, seasons, since, recorded (seasons with
             games on record), g, pts, trb, ast, accomplishments: [string], prominent,
             announced, midseason, ovr, reasons }
     Career totals are the recorded regular-season lines (save.careerStats);
     `since` is the first recorded season, so a career that began before the
     dynasty says so instead of inventing earlier numbers. Accomplishments come
     only from recorded awards (championships included). Reports older than
     CONFIG.keepReports seasons keep only the count and the prominent ids.
     The UI shows a season's report once (markSeen).

   NEWS (HDNews 'story', category 'retirement', permanent ids in the keys):
     farewell announcements, prominent retirements (Major), notable ones, and a
     league summary per season. No duplicates (keys).

   API
     HDRetirement.careerStatus(save, playerOrId) -> status
     HDRetirement.chance(save, p, Y, ctx) -> { p, reasons }
     HDRetirement.process(save, date)            (daily, advanceDay)
     HDRetirement.completeForRollover(save, Y, date)
     HDRetirement.announce(save, S, date) -> [playerId]
     HDRetirement.announceOne(save, p, date) -> bool   (Commissioner Mode: one more farewell this season)
     HDRetirement.retire(save, p, date, info) -> archived player
     HDRetirement.career(save, p) -> { seasons, since, g, pts, trb, ast, awards: {code: n} }
     HDRetirement.pendingReport(save) -> report | null;  markSeen(save, Y)
     HDRetirement.ensure / isValid
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      R: require('./random.js'), Sn: require('./season.js'), Contracts: require('./contracts.js'), Coaches: require('./coaches.js'),
      Roster: require('./roster.js'), News: require('./news.js'), CS: require('./career-stats.js'), Transactions: require('./transactions.js'), Morale: require('./morale.js'),
      RP: require('./retired-players.js')
    } : {
      R: root.HDRandom, Sn: root.HDSeason, Contracts: root.HDContracts, Coaches: root.HDCoaches,
      Roster: root.HDRoster, News: root.HDNews, CS: root.HDCareerStats, Transactions: root.HDTransactions, Morale: root.HDMorale,
      RP: root.HDRetiredPlayers
    };
  });
  if (node) module.exports = api;
  else root.HDRetirement = api;
})(typeof self !== 'undefined' ? self : this, function (depsOf) {
  'use strict';

  var cache = null;
  function deps() { return cache || (cache = depsOf()); }

  var VERSION = 1;
  var CONFIG = {
    age50: 37.4, spread: 1.5,                 // 50% at age50 for a 70 OVR rotation player
    perOvr: 0.22,                             // years of career per OVR point above / below 70
    minutes: { big: 28, bigYears: 1, mid: 20, midYears: 0.5, low: 8, lowYears: -1 },
    freeAgent: -1.5, unsignedPerYear: -1.5,   // a free agent, and each full season unsigned
    regression: { big: -4, bigYears: -0.8, small: -2, smallYears: -0.3 },
    injuries: { days: 30, seasons: 3, recurring: 2, recurringYears: -1.5, seasonEndingYears: -0.7 },
    guaranteedYears: 1.2,                     // guaranteed money still owed past this season
    longevity: [[16, -0.7], [13, -0.3]],
    moraleLow: 35, moraleYears: -0.5,
    workEthic: 0.8,                           // ± years at work ethic 0 / 100
    youngAge: 30, youngCap: 0.003,            // a rostered player under 30 who still has a role
    noMarket: { age: 22, years: 1, youngAge: 26, youngYears: 2, base: 0.35, perYear: 0.2, below: 0 },
    midseason: { month: 2, day: 1, share: 0.4, age: 32 },
    farewell: { age: 33, min: 0.15, share: 0.6, max: 3 },
    prominent: { ovr: 84, awards: 4, points: 15000, seasons: 15, seasonsOvr: 76 },
    notable: { ovr: 68, seasons: 10 },
    keepReports: 3
  };
  var AWARD_WEIGHT = { MVP: 4, FMVP: 2, DPOY: 2, ALL1: 2, ALL2: 1.5, ALL3: 1, AS: 1, DEF1: 1, DEF2: 0.5, CHAMP: 1, ROY: 0.5, SMOY: 0.5, '6MOY': 0.5, '6WOY': 0.5, '6POY': 0.5, MIP: 0.5 };
  var AWARD_ORDER = ['MVP', 'FMVP', 'CHAMP', 'DPOY', 'ALL1', 'ALL2', 'ALL3', 'AS', 'DEF1', 'DEF2', 'ROY', 'SMOY', '6MOY', '6WOY', '6POY', 'MIP'];
  var AWARD_SHORT = { MVP: ['MVP', 'MVPs'], FMVP: ['Finals MVP', 'Finals MVPs'], CHAMP: ['championship', 'championships'], DPOY: ['Defensive Player of the Year', 'Defensive Player of the Year awards'],
    ALL1: ['All-League First Team', 'All-League First Team selections'], ALL2: ['All-League Second Team', 'All-League Second Team selections'], ALL3: ['All-League Third Team', 'All-League Third Team selections'],
    AS: ['All-Star selection', 'All-Star selections'], DEF1: ['All-Defensive First Team', 'All-Defensive First Team selections'], DEF2: ['All-Defensive Second Team', 'All-Defensive Second Team selections'],
    ROY: ['Rookie of the Year', 'Rookie of the Year awards'], SMOY: ['Sixth Man of the Year', 'Sixth Man of the Year awards'], '6MOY': ['Sixth Man of the Year', 'Sixth Man of the Year awards'],
    '6WOY': ['Sixth Woman of the Year', 'Sixth Woman of the Year awards'], '6POY': ['Sixth Player of the Year', 'Sixth Player of the Year awards'], MIP: ['Most Improved Player', 'Most Improved Player awards'] };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function fullName(p) { return ((p.firstName || '') + ' ' + (p.lastName || '')).trim() || p.name || 'Player'; }
  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function yearOf(iso) { var d = deps().Sn.parseDate(iso); return d ? d.year : null; }

  /* --- store ------------------------------------------------------------------ */

  function ensure(save) {
    var r = save.retirement;
    if (!r || typeof r !== 'object') r = save.retirement = { version: VERSION };
    ['done', 'midseason', 'announced', 'reports'].forEach(function (k) { if (!r[k] || typeof r[k] !== 'object' || Array.isArray(r[k])) r[k] = {}; });
    return r;
  }
  function isValid(r) {
    if (r === undefined) return true;
    if (!r || typeof r !== 'object') return false;
    var years = function (o, f) { return !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(function (k) { return /^\d{4,6}$/.test(k) && f(o[k]); }); };
    return years(r.done, function (v) { return typeof v === 'string'; }) && years(r.midseason, function (v) { return typeof v === 'string'; }) &&
      years(r.announced, function (v) { return Array.isArray(v) && v.every(function (id) { return typeof id === 'string'; }); }) &&
      years(r.reports, function (v) { return v && Number.isInteger(v.seasonYear) && typeof v.date === 'string' && (v.rows === undefined || Array.isArray(v.rows)); });
  }

  /* --- career facts (recorded only) ---------------------------------------------- */

  function career(save, p) {
    var cs = save.careerStats, lines = (cs && cs.players && cs.players[p.id]) || [], seasons = {};
    var out = { g: 0, pts: 0, trb: 0, ast: 0, since: null, recordedSeasons: 0, awards: {} };
    lines.forEach(function (s) {
      if (s.competition !== 'regular') return;
      out.g += s.g || 0; out.pts += s.pts || 0; out.trb += (s.orb || 0) + (s.drb || 0); out.ast += s.ast || 0;
      if (s.g > 0) seasons[s.seasonYear] = true;
      if (out.since == null || s.seasonYear < out.since) out.since = s.seasonYear;
    });
    out.recordedSeasons = Object.keys(seasons).length;
    // honors: the recorded awards plus All-Star selections and championships (HDRetiredPlayers.honors)
    var RP = deps().RP;
    if (RP && RP.honors) { var h = RP.honors(save, p.id); Object.keys(h).forEach(function (k) { out.awards[k] = h[k].length; }); }
    else ((cs && cs.awards && cs.awards[p.id]) || []).forEach(function (a) { out.awards[a.code] = (out.awards[a.code] || 0) + 1; });
    return out;
  }
  // Professional seasons: league experience before this season, plus this one if they were on a roster or played
  function seasonsPlayed(save, p, Y, c) {
    var exp = Number.isInteger(p.experience) ? p.experience : 0;
    var playedNow = !!p.teamId || (c && Object.keys(c).length && seasonLine(save, p.id, Y).g > 0);
    return Math.max(exp + (playedNow ? 1 : 0), c ? c.recordedSeasons : 0);
  }
  function awardScore(awards) { return Object.keys(awards).reduce(function (s, k) { return s + (AWARD_WEIGHT[k] || 0) * awards[k]; }, 0); }
  function accomplishments(awards) {
    return AWARD_ORDER.filter(function (k) { return awards[k]; }).map(function (k) {
      var n = awards[k], w = AWARD_SHORT[k] || [k, k];
      return n === 1 ? (k === 'CHAMP' ? 'League champion' : w[0]) : n + ' ' + w[1].replace(/^./, function (c) { return c; });
    });
  }
  function isProminent(save, p, Y, c) {
    var P = CONFIG.prominent, c2 = c || career(save, p), peak = Math.max(p.overall || 0, p.development && p.development.from ? p.development.from.ovr : 0);
    return peak >= P.ovr || awardScore(c2.awards) >= P.awards || c2.pts >= P.points || (seasonsPlayed(save, p, Y, c2) >= P.seasons && peak >= P.seasonsOvr);
  }

  /* --- context ------------------------------------------------------------------- */

  function seasonLine(save, pid, Y) {
    var list = (save.careerStats && save.careerStats.players && save.careerStats.players[pid]) || [];
    var g = 0, mp = 0;
    list.forEach(function (s) { if (s.seasonYear === Y && s.competition === 'regular') { g += s.g || 0; mp += s.mp || 0; } });
    return { g: g, mpg: g ? mp / g : 0 };
  }
  // the average 13th man: below it a free agent has little market
  function replacementLevel(save) {
    var lv = [];
    (save.teams || []).forEach(function (t) {
      var o = (save.players || []).filter(function (p) { return p.teamId === t.id; }).map(function (p) { return p.overall; }).sort(function (a, b) { return b - a; });
      if (o.length) lv.push(o[Math.min(12, o.length - 1)]);
    });
    return lv.length ? lv.reduce(function (a, b) { return a + b; }, 0) / lv.length : 50;
  }
  function context(save) { return { replacement: replacementLevel(save) }; }
  function unsignedYears(p, Y) {
    if (p.teamId || !p.fa || !p.fa.since) return 0;
    var y = yearOf(p.fa.since);                           // the summer they became a free agent
    return y == null ? 0 : Math.max(0, Y + 1 - y);         // full seasons unsigned by this season's end
  }
  function injuryLoad(p, Y) {
    var I = CONFIG.injuries, from = deps().Sn.windowStart(Y - I.seasons + 1), serious = 0, endedNow = false;
    (p.injuryHistory || []).forEach(function (h) {
      if (!h || !h.date || h.date < from) return;
      if (h.seasonEnding || (h.days || 0) >= I.days) serious++;
      if (h.seasonEnding && h.date >= deps().Sn.windowStart(Y)) endedNow = true;
    });
    return { serious: serious, endedNow: endedNow };
  }

  /* --- the decision ---------------------------------------------------------------- */

  function chance(save, p, Y, ctx) {
    var d = deps(), a = p.age, ovr = p.overall || 0, reasons = [];
    if (save.retirement && save.retirement.announced && (save.retirement.announced[Y] || []).indexOf(p.id) !== -1) return { p: 1, reasons: ['Announced this would be the final season'] };
    ctx = ctx || context(save);
    var mid = CONFIG.age50 + (ovr - 70) * CONFIG.perOvr;
    var M = CONFIG.minutes, line = seasonLine(save, p.id, Y);
    var unsigned = unsignedYears(p, Y);
    if (p.teamId) {
      if (line.g >= 10 && line.mpg >= M.big) mid += M.bigYears;
      else if (line.g >= 10 && line.mpg >= M.mid) mid += M.midYears;
      else if (line.g < 10 || line.mpg < M.low) { mid += M.lowYears; reasons.push('Limited playing time'); }
    } else {
      mid += CONFIG.freeAgent + CONFIG.unsignedPerYear * Math.min(3, unsigned);
      reasons.push(unsigned >= 1 ? 'Unsigned for ' + unsigned + (unsigned === 1 ? ' season' : ' seasons') : 'Without a contract');
    }
    var dv = p.development;
    if (dv && dv.seasonYear >= Y - 1 && dv.from && dv.to) {   // the latest offseason
      var drop = dv.to.ovr - dv.from.ovr, Rg = CONFIG.regression;
      if (drop <= Rg.big) { mid += Rg.bigYears; reasons.push('Declining (' + drop + ' OVR last offseason)'); }
      else if (drop <= Rg.small) mid += Rg.smallYears;
    }
    var inj = injuryLoad(p, Y), I = CONFIG.injuries;
    if (inj.serious >= I.recurring) { mid += I.recurringYears; reasons.push('Recurring serious injuries'); }
    if (inj.endedNow) { mid += I.seasonEndingYears; if (inj.serious < I.recurring) reasons.push('Season-ending injury'); }
    var owed = 0;
    if (d.Contracts && save.contracts) { var c = d.Contracts.activeContract(save, p.id); if (c) owed = d.Contracts.remainingGuaranteed(c, Y + 1); }
    if (owed > 0) mid += CONFIG.guaranteedYears;
    var seasons = seasonsPlayed(save, p, Y, null);
    for (var i = 0; i < CONFIG.longevity.length; i++) if (seasons >= CONFIG.longevity[i][0]) { mid += CONFIG.longevity[i][1]; reasons.push(seasons + ' professional seasons'); break; }
    if (p.condition && typeof p.condition.morale === 'number' && p.condition.morale < CONFIG.moraleLow) { mid += CONFIG.moraleYears; reasons.push('Unhappy'); }
    if (p.traits && typeof p.traits.workEthic === 'number') mid += (p.traits.workEthic - 50) / 50 * CONFIG.workEthic;
    var pr = 1 / (1 + Math.exp(-(a - mid) / CONFIG.spread));
    if (a >= 33) reasons.unshift('Age ' + a);
    // young players: a productive player under 30 essentially never walks away
    var NM = CONFIG.noMarket;
    var need = a < NM.youngAge ? NM.youngYears : NM.years;      // the young get another season to find a team
    var noMarket = !p.teamId && unsigned >= need && a >= NM.age && ovr < ctx.replacement - NM.below;
    if (noMarket) { pr = Math.max(pr, NM.base + NM.perYear * (unsigned - need)); reasons.push('Little interest on the market'); }
    else if (a < CONFIG.youngAge) pr = Math.min(pr, CONFIG.youngCap);
    return { p: clamp(pr, 0, 0.98), reasons: reasons.slice(0, 4), owed: owed };
  }

  /* --- processing ---------------------------------------------------------------- */

  function retire(save, p, date, info) {
    var d = deps(), Y = info && info.seasonYear != null ? info.seasonYear : save.calendar.seasonYear;
    var onRoster = (save.players || []).indexOf(p) !== -1;
    var teamId = p.teamId || (p.fa && p.fa.fromTeamId) || null, team = teamOf(save, teamId);
    var c = career(save, p), seasons = seasonsPlayed(save, p, Y, c);
    if (save.contracts && d.Contracts) d.Contracts.retire(save, p.id, date);
    var coach = d.Coaches && save.coaches ? d.Coaches.considerCoaching(save, p, date) : null;
    if (coach && d.Transactions) d.Transactions.log(save, { type: 'entered-coaching', key: 'coaching:' + p.id, date: date, playerIds: [p.id], meta: { coachId: coach.id } });
    if (onRoster) save.players = save.players.filter(function (q) { return q.id !== p.id; });
    else save.freeAgents = (save.freeAgents || []).filter(function (q) { return q.id !== p.id; });
    if (save.morale && Array.isArray(save.morale.events)) save.morale.events = save.morale.events.filter(function (e) { return e.playerId !== p.id; });
    var arch = JSON.parse(JSON.stringify(p));
    delete arch.retiring;
    arch.retiredDate = date;
    arch.retired = true;
    arch.retirement = { seasonYear: Y, date: date, age: p.age, teamId: teamId, teamName: team ? team.fullName : (p.fa && p.fa.fromTeamName) || null, seasons: seasons,
      announced: !!(info && info.announced), midseason: !!(info && info.midseason), reasons: (info && info.reasons) || [] };
    (save.retiredPlayers = save.retiredPlayers || []).push(arch);
    if (onRoster && p.teamId && save.lineups && save.lineups[p.teamId] && Object.keys(save.lineups[p.teamId]).some(function (k) { return save.lineups[p.teamId][k] === p.id; })) {
      save.lineups[p.teamId] = d.Roster.bestLineup(save.players.filter(function (q) { return q.teamId === p.teamId; }));
    }
    if (onRoster && save.morale && d.Morale) d.Morale.ensure(save);      // a retired captain is replaced
    if (save.trades && save.trades.block) {
      save.trades.block.players = save.trades.block.players.filter(function (id) { return id !== p.id; });
      save.trades.untouchable = save.trades.untouchable.filter(function (id) { return id !== p.id; });
    }
    return { player: arch, career: c, coach: coach };
  }

  function reportRow(save, arch, c, Y) {
    var r = arch.retirement;
    return { id: arch.id, name: fullName(arch), age: r.age, teamId: r.teamId, teamName: r.teamName, seasons: r.seasons, since: c.since, recorded: c.recordedSeasons,
      g: c.g, pts: c.pts, trb: c.trb, ast: c.ast, accomplishments: accomplishments(c.awards), prominent: isProminent(save, arch, Y, c), announced: r.announced, midseason: r.midseason,
      ovr: arch.overall, reasons: r.reasons };
  }
  function addToReport(save, Y, date, row) {
    var st = ensure(save), rep = st.reports[Y] || (st.reports[Y] = { seasonYear: Y, date: date, seen: false, rows: [] });
    if (!rep.rows) rep.rows = [];
    if (rep.rows.some(function (x) { return x.id === row.id; })) return;
    rep.rows.push(row);
    rep.date = date;
  }

  function story(save, key, date, Y, data) {
    var N = deps().News;
    if (!N || !save.news) return;
    N.record(save, { type: 'story', key: key, date: date, seasonYear: Y, data: data });
  }
  function seasonsText(n) { return n + (n === 1 ? ' professional season' : ' professional seasons'); }
  function retirementNews(save, row, Y, date) {
    var notable = row.prominent || row.ovr >= CONFIG.notable.ovr || row.seasons >= CONFIG.notable.seasons || row.announced;
    if (!notable) return;
    var body = row.name + ' retires at ' + row.age + ' after ' + seasonsText(row.seasons) + (row.teamName ? ', most recently with the ' + row.teamName : '') + '.';
    if (row.g) body += ' Recorded career' + (row.since != null ? ' (since ' + deps().Sn.label(row.since) + ')' : '') + ': ' + row.g + ' games, ' + row.pts + ' points, ' + row.trb + ' rebounds, ' + row.ast + ' assists.';
    if (row.accomplishments.length) body += ' ' + row.accomplishments.join(', ') + '.';
    story(save, 'retired:' + row.id, date, Y, {
      category: 'retirement', importance: row.prominent ? 3 : 2, teamIds: row.teamId ? [row.teamId] : [], playerIds: [row.id],
      headline: row.name + ' announces retirement after ' + row.seasons + (row.seasons === 1 ? ' season.' : ' seasons.'), body: body
    });
  }

  function runSeasonEnd(save, Y, date) {
    var st = ensure(save);
    if (st.done[Y]) return { ran: false, retired: [] };
    var ctx = context(save), out = [];
    // not a player still on waivers: the claim period decides where the player goes (decided next season)
    var list = (save.players || []).concat(save.freeAgents || []).filter(function (p) { return !p.prospect && !p.retired && typeof p.age === 'number' && !(p.fa && p.fa.waivers); });
    list.forEach(function (p) {
      var ch = chance(save, p, Y, ctx);
      var rng = deps().R.rng('retire:' + deps().R.seedOf(save) + ':' + Y + ':' + p.id);
      if (ch.p < 1 && !rng.chance(ch.p)) return;
      var announced = (st.announced[Y] || []).indexOf(p.id) !== -1;
      var res = retire(save, p, date, { seasonYear: Y, announced: announced, reasons: ch.reasons });
      var row = reportRow(save, res.player, res.career, Y);
      addToReport(save, Y, date, row);
      retirementNews(save, row, Y, date);
      out.push(row);
    });
    // fix any lineup left short (a team losing several players)
    (save.teams || []).forEach(function (t) {
      var lu = save.lineups && save.lineups[t.id], R = deps().Roster;
      var list2 = (save.players || []).filter(function (q) { return q.teamId === t.id; });
      if (lu && R.validateLineup && !R.validateLineup(lu, list2)) save.lineups[t.id] = R.bestLineup(list2);
    });
    st.done[Y] = date;
    var rep = st.reports[Y] || (st.reports[Y] = { seasonYear: Y, date: date, seen: false, rows: [] });
    rep.date = date;
    var all = rep.rows || [];
    if (all.length) {
      var top = all.slice().sort(function (a, b) { return (b.prominent - a.prominent) || (b.ovr - a.ovr); }).slice(0, 12);
      story(save, 'retirements:' + Y, date, Y, { category: 'retirement', importance: 1, teamIds: [], playerIds: top.map(function (r) { return r.id; }),
        headline: all.length + (all.length === 1 ? ' player retires' : ' players retire') + ' after the ' + deps().Sn.label(Y) + ' season.', body: '',
        details: top.map(function (r) { return r.name + ' (' + r.age + ', ' + seasonsText(r.seasons) + ')'; }) });
    }
    pruneReports(st, Y);
    return { ran: true, retired: out };
  }
  function pruneReports(st, Y) {
    Object.keys(st.reports).forEach(function (k) {
      var r = st.reports[k];
      if (Number(k) <= Y - CONFIG.keepReports && r.rows) {
        r.count = r.rows.length;
        r.prominentIds = r.rows.filter(function (x) { return x.prominent; }).map(function (x) { return x.id; });
        delete r.rows;
        r.seen = true;
      }
    });
  }

  function runMidseason(save, Y, date) {
    var st = ensure(save);
    if (st.midseason[Y]) return [];
    st.midseason[Y] = date;
    var ctx = context(save), out = [], M = CONFIG.midseason, opening = deps().Sn.dates(Y).ageDay;
    (save.freeAgents || []).slice().forEach(function (p) {
      if (p.prospect || typeof p.age !== 'number' || !p.fa || !p.fa.since || p.fa.since >= opening) return;   // unsigned since before the season
      if (p.fa.waivers) return;
      var uy = unsignedYears(p, Y);
      if (p.age < M.age && uy < 2) return;                          // a real reason: age, or seasons unsigned
      var ch = chance(save, p, Y, ctx);
      if (!deps().R.rng('retire-mid:' + deps().R.seedOf(save) + ':' + Y + ':' + p.id).chance(ch.p * M.share)) return;
      var res = retire(save, p, date, { seasonYear: Y, midseason: true, reasons: ch.reasons });
      var row = reportRow(save, res.player, res.career, Y);
      addToReport(save, Y, date, row);
      retirementNews(save, row, Y, date);
      out.push(row);
    });
    return out;
  }

  /** Daily (HDGameSim.advanceDay, after the phase update): the season-end evaluation and the in-season check. */
  function process(save, date) {
    var st = ensure(save), cal = save.calendar, Y = cal.seasonYear;
    if (cal.phase === 'offseason') { if (!st.done[Y]) return runSeasonEnd(save, Y, date); return null; }
    var when = deps().Sn.dates(Y).midseason;   // CONFIG.midseason (single calendar year: July 15)
    if (cal.phase === 'regular-season' && !st.midseason[Y] && deps().Sn.compareDates(date, when) >= 0) return { ran: true, retired: runMidseason(save, Y, date) };
    return null;
  }
  /** HDGameSim.startNextSeason, before the expansion and draft are completed: the season-end evaluation if it hasn't run. */
  function completeForRollover(save, Y, date) {
    var st = ensure(save);
    if (st.done[Y]) return { ran: false, retired: [] };
    return runSeasonEnd(save, Y, date);
  }

  /** The rollover into season S: prominent veterans may announce S as their final season. */
  function announce(save, S, date) {
    var st = ensure(save), F = CONFIG.farewell;
    if (st.announced[S]) return st.announced[S];
    var ctx = context(save), cands = [];
    (save.players || []).forEach(function (p) {
      if (!p.teamId || typeof p.age !== 'number' || p.age < F.age) return;
      var c = career(save, p);
      if (!isProminent(save, p, S, c)) return;
      // the chance of retiring after S, judged now: this season's age with last season's role and record
      var q = chance(save, p, S - 1, ctx).p;
      if (q < F.min) return;
      if (!deps().R.rng('farewell:' + deps().R.seedOf(save) + ':' + S + ':' + p.id).chance(q * F.share)) return;
      cands.push({ p: p, q: q });
    });
    cands.sort(function (a, b) { return b.q - a.q || (b.p.overall - a.p.overall); });
    var chosen = cands.slice(0, F.max);
    st.announced[S] = chosen.map(function (x) { return x.p.id; });
    chosen.forEach(function (x) { farewellNews(save, x.p, S, date); });
    return st.announced[S];
  }
  function farewellNews(save, p, S, date) {
    var t = teamOf(save, p.teamId);
    p.retiring = { seasonYear: S, date: date };
    story(save, 'farewell:' + S + ':' + p.id, date, S, { category: 'retirement', importance: 3, teamIds: p.teamId ? [p.teamId] : [], playerIds: [p.id],
      headline: fullName(p) + ' will retire at the conclusion of the season.',
      body: fullName(p) + (t ? ' of the ' + t.fullName : '') + ' says the ' + deps().Sn.label(S) + ' season will be the last of a ' + (seasonsPlayed(save, p, S, null)) + '-season career.' });
  }
  /** One more farewell this season (Commissioner Mode): a rostered player announces this is the last season. */
  function announceOne(save, p, date) {
    var st = ensure(save), S = save.calendar.seasonYear;
    if (!p || !p.teamId || isRetiring(save, p)) return false;
    st.announced[S] = (st.announced[S] || []).concat([p.id]);
    farewellNews(save, p, S, date);
    return true;
  }

  /* --- reading ----------------------------------------------------------------------- */

  function careerStatus(save, pOrId) {
    var id = typeof pOrId === 'string' ? pOrId : pOrId && pOrId.id;
    var find = function (list) { return (list || []).filter(function (x) { return x.id === id; })[0]; };
    var p = find(save.players) || find(save.freeAgents);
    if (p) {
      var st = save.retirement, S = save.calendar.seasonYear;
      if (p.retiring && p.retiring.seasonYear === S && st && (st.announced[S] || []).indexOf(p.id) !== -1) return 'retiring';
      if (p.prospect) return 'prospect';
      return p.teamId ? 'active' : 'free-agent';
    }
    if (find(save.retiredPlayers)) return 'retired';
    if (find(save.draft && save.draft.prospects)) return 'prospect';
    return null;
  }
  function isRetiring(save, p) { return !!p && careerStatus(save, p) === 'retiring'; }

  /** The newest season report the user hasn't seen (with rows), or null. */
  function pendingReport(save) {
    var st = save.retirement;
    if (!st || !st.reports) return null;
    var ks = Object.keys(st.reports).map(Number).sort(function (a, b) { return b - a; });
    for (var i = 0; i < ks.length; i++) {
      var r = st.reports[ks[i]];
      if (st.done[ks[i]] && !r.seen && r.rows && r.rows.length) return r;
    }
    return null;
  }
  function markSeen(save, Y) {
    var st = ensure(save);
    if (st.reports[Y]) st.reports[Y].seen = true;
    Object.keys(st.reports).forEach(function (k) { if (Number(k) < Y) st.reports[k].seen = true; });
    return save;
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, ensure: ensure, isValid: isValid,
    careerStatus: careerStatus, isRetiring: isRetiring, chance: chance, career: career, accomplishments: accomplishments, isProminent: isProminent,
    process: process, completeForRollover: completeForRollover, announce: announce, announceOne: announceOne, retire: retire,
    pendingReport: pendingReport, markSeen: markSeen, replacementLevel: replacementLevel
  };
});
