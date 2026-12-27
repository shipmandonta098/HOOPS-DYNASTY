/* ==========================================================================
   HOOPS DYNASTY — Hall of Fame (model: no DOM)

   Only retired players can be inducted, only from what this league recorded
   (careerStats, honors from HDRetiredPlayers.honors, the archived rosters).
   Seasons before the league began were never recorded, so they add nothing;
   no real-world members are imported.

   RULES (League Rules, HDDynasty: 'anytime' rules, defaulted for old saves):
     hofEnabled   'on' | 'off'     no ceremonies while off (members stay members)
     hofWait      1–5 years        waiting period after the official retirement
     hofStandard  'strict' | 'standard' | 'lenient'   the support needed (CONFIG.threshold)
     hofTiming    'after-free-agency' (default: the ceremony runs at the rollover,
                  after the draft and free agency, dated CONFIG.ceremony (Sept 8))
                  | 'after-finals' (the day the Finals end, after retirements)

   ELIGIBILITY for the class of year C (the ceremony's calendar year):
     in save.retiredPlayers (a player retiring after this season is still active),
     retiredDate + hofWait years <= the nominal ceremony date of C (Sept 8, or
     June 30 for 'after-finals'), not a member, and a career worth considering
     (score >= CONFIG.consider). Candidates stay on the ballot every year after.

   EVALUATION (evaluate(save, p) -> { score, tier, reasons[], ... }; the score is
     internal, never shown): every season is put on an 82-game basis (the league's
     schedule that season), so shorter seasons don't sink a career and Win Shares,
     which are measured against the league's own scoring and pace, carry the era:
       career value   regular-season Win Shares (per 82)          × CONFIG.w.career
       peak           best 5 seasons' Win Shares (per 82)          × w.peak
       sustained      seasons at CONFIG.goodSeason+ WS (per 82)    × w.sustained
       playoffs       playoff Win Shares                           × w.playoffs
       honors         weights per code (CONFIG.honor); a championship counts by
                      the player's share of the champion's playoff minutes (a deep
                      reserve gets a sliver); ROY / Sixth Man / MIP are tiny
       periodic       weekly / monthly honors (scripts/honors.js): CONFIG.periodic per
                      honor, capped at CONFIG.periodicCap (they overlap the season awards)
       contests       All-Star competition titles (scripts/all-star.js): CONFIG.contest each,
                      capped at CONFIG.contestCap, so they never decide a case; the All-Star
                      Game MVP (ASMVP) is a small honor weight
       titles         statistical titles (HDRetiredPlayers.accolades)
       records        top-10 / first in the league's career totals (points,
                      rebounds, assists, steals, blocks, Win Shares)
     Tiers (qualitative): Exceptional / Strong / Borderline / Unlikely Candidate.
     Reasons: plain-language lines from the same records (no numbers invented).

   CEREMONY (ceremony(save, C, date), once per class year: done[C]):
     every eligible candidate's support = score + ballot years × CONFIG.growth
     (capped) + seeded noise (HDRandom 'hof:<dynasty>:<C>:<player>'), inducted when
     it reaches the threshold. No quota: a class can have many players or none.
     Members: members[id] = { classYear, date, tier }. Classes: classes[C] =
     { year, date, inductees[], considered, seen }. ballot[id] = first eligible class.
     News: the class (or that nobody reached the standard) and every inductee (a player who passed away is inducted "posthumously": scripts/deaths.js; death itself never qualifies anyone);
     no story when nobody was on the ballot (a young league).

   COMMISSIONER MODE: induct(save, id) / remove(save, id) override the decisions (see the section);
     barred{id} keeps a removed member off later ballots.

   STORE save.hallOfFame = { version, done{C: date}, classes{C}, members{id}, ballot{id}, barred?{id} }
     (optional; ensure() defaults it; validateDynasty checks it with isValid).

   API: CONFIG, ensure, isValid, settings, isMember, member, classYearOf,
        ceremonyDate, firstEligibleClass, isEligible, evaluate, candidates,
        ceremony, process, completeForRollover, nextCeremony, pendingClass,
        markSeen, summary, franchiseMembers, TIERS
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      R: require('./random.js'), Sn: require('./season.js'), CS: require('./career-stats.js'), RP: require('./retired-players.js'), News: require('./news.js')
    } : { R: root.HDRandom, Sn: root.HDSeason, CS: root.HDCareerStats, RP: root.HDRetiredPlayers, News: root.HDNews };
  });
  if (node) module.exports = api;
  else root.HDHallOfFame = api;
})(typeof self !== 'undefined' ? self : this, function (depsOf) {
  'use strict';

  var cache = null;
  function deps() { return cache || (cache = depsOf()); }

  var VERSION = 1;
  var CONFIG = {
    defaults: { hofEnabled: 'on', hofWait: 3, hofStandard: 'standard', hofTiming: 'after-free-agency' },
    ceremony: { month: 9, day: 8 },                 // nominal date, 'after-free-agency'
    finalsNominal: { month: 6, day: 30 },           // nominal date, 'after-finals' (eligibility)
    threshold: { strict: 70, standard: 60, lenient: 50 },
    consider: 30,                                   // below: not a candidate at all
    tiers: [[90, 'exceptional'], [65, 'strong'], [45, 'borderline'], [0, 'unlikely']],
    growth: 1.5, growthYears: 10,                   // support grows a little each year on the ballot
    noise: 3,                                       // ± voting variance a year
    goodSeason: 8, greatSeason: 12,                 // Win Shares per 82 games
    w: { career: 0.35, peak: 0.25, sustained: 1.5, playoffs: 0.6 },
    // weekly and monthly honors (scripts/honors.js): small per honor and capped, since the same seasons
    // already earn MVP / All-League / All-Star credit
    periodic: { POTW: 0.15, POTM: 0.35, ROTM: 0.1 }, periodicCap: 3,
    honor: { MVP: 8, FMVP: 3, DPOY: 4, ALL1: 4, ALL2: 2.5, ALL3: 1.5, AS: 1.5, ASMVP: 0.75, DEF1: 1.5, DEF2: 0.75, ROY: 0.5, MIP: 0.5, SMOY: 0.5, '6MOY': 0.5, '6WOY': 0.5, '6POY': 0.5 },
    // All-Star competition titles (Slam Dunk, 3-Point, Skills): a token, capped, so they can never carry a case
    contest: 0.1, contestCap: 0.5,
    champ: 2.5, champShare: 0.6,                    // full credit at 60% of a starter's playoff minutes
    title: 1.5,
    record: { top10: 2, first: 4 },
    keepClasses: 1000
  };
  var TIERS = { exceptional: 'Exceptional Candidate', strong: 'Strong Candidate', borderline: 'Borderline Candidate', unlikely: 'Unlikely Candidate' };
  var RECORD_KEYS = [['pts', 'points'], ['trb', 'rebounds'], ['ast', 'assists'], ['stl', 'steals'], ['blk', 'blocks'], ['ws', 'Win Shares']];

  function fullName(p) { return ((p.firstName || '') + ' ' + (p.lastName || '')).trim() || p.name || 'Player'; }
  function ord(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function num(n) { return Number(n).toLocaleString('en-US'); }

  /* --- store and settings ---------------------------------------------------- */

  function ensure(save) {
    var h = save.hallOfFame;
    if (!h || typeof h !== 'object') h = save.hallOfFame = {};
    if (!h.version) h.version = VERSION;
    ['done', 'classes', 'members', 'ballot'].forEach(function (k) { if (!h[k] || typeof h[k] !== 'object' || Array.isArray(h[k])) h[k] = {}; });
    return h;
  }

  function isValid(h) {
    if (h === undefined) return true;
    if (!h || typeof h !== 'object' || Array.isArray(h)) return false;
    var ok = ['done', 'classes', 'members', 'ballot'].every(function (k) { return h[k] === undefined || (h[k] && typeof h[k] === 'object' && !Array.isArray(h[k])); });
    if (!ok) return false;
    var classes = h.classes || {}, members = h.members || {};
    return Object.keys(classes).every(function (k) {
      var c = classes[k];
      return c && Number.isInteger(c.year) && String(c.year) === k && Array.isArray(c.inductees) && c.inductees.every(function (id) { return typeof id === 'string' && members[id] && members[id].classYear === c.year; });
    }) && Object.keys(members).every(function (id) { var m = members[id]; return m && Number.isInteger(m.classYear) && classes[m.classYear] && classes[m.classYear].inductees.indexOf(id) !== -1; });
  }

  function settings(save) {
    var r = (save.league && save.league.rules) || {}, d = CONFIG.defaults;
    return {
      enabled: (r.hofEnabled || d.hofEnabled) === 'on',
      wait: Number.isInteger(r.hofWait) ? r.hofWait : d.hofWait,
      standard: CONFIG.threshold[r.hofStandard] != null ? r.hofStandard : d.hofStandard,
      timing: r.hofTiming === 'after-finals' ? 'after-finals' : d.hofTiming
    };
  }

  function isMember(save, id) { return !!(save.hallOfFame && save.hallOfFame.members && save.hallOfFame.members[id]); }
  function member(save, id) { return (save.hallOfFame && save.hallOfFame.members && save.hallOfFame.members[id]) || null; }

  /* --- dates and eligibility ---------------------------------------------------- */

  // The ceremony of class C: in the offseason of the season whose ceremony falls in calendar year C
  // (HDSeason.dates: CONFIG.ceremony / finalsNominal in a dual calendar year season; single calendar
  // year: December 15 / November 30). Normally season C − 1; after a change of calendar format a
  // calendar year can have no class.
  function seasonOfClass(C) {
    for (var Y = C - 1; Y >= C - 3; Y--) if (classYearOf(Y) === C) return Y;
    return C - 1;
  }
  function ceremonyDate(save, C) {
    return deps().Sn.dates(seasonOfClass(C))[settings(save).timing === 'after-finals' ? 'hofFinals' : 'hofCeremony'];
  }
  function addYears(iso, n) {
    var d = deps().Sn.parseDate(iso);
    if (!d) return null;
    var day = Math.min(d.day, d.month === 2 && d.day === 29 ? 28 : d.day);
    return deps().Sn.isoDate(d.year + n, d.month, day);
  }
  // The ceremony of a season's offseason: its class is the calendar year of the ceremony (season ID + 1
  // unless a calendar format change moved the season)
  function classYearOf(seasonYear) { return deps().Sn.parseDate(deps().Sn.dates(seasonYear).hofCeremony).year; }

  function firstEligibleClass(save, p) {
    if (!p || !p.retired || !p.retiredDate) return null;
    var when = addYears(p.retiredDate, settings(save).wait), Sn = deps().Sn;
    if (!when) return null;
    var C = Sn.parseDate(when).year;
    return Sn.compareDates(when, ceremonyDate(save, C)) <= 0 ? C : C + 1;
  }

  function isEligible(save, p, C) {
    var f = firstEligibleClass(save, p);
    return f != null && C >= f && !isMember(save, p.id);
  }

  /* --- evaluation ------------------------------------------------------------- */

  // the league's games per team in a season and competition (the longest schedule)
  function seasonGames(c, Y, comp) {
    var g = 0, pre = Y + '|' + comp + '|';
    Object.keys(c.teams).forEach(function (k) { if (k.indexOf(pre) === 0 && c.teams[k].g > g) g = c.teams[k].g; });
    return g;
  }

  // league career totals by player (regular season) and ranks, cached per save object and game count
  var rankCache = { save: null, n: -1, ranks: null };
  function careerRanks(save) {
    var CS = deps().CS, c = CS.ensure(save), n = Object.keys(c.games).length;
    if (rankCache.save === save && rankCache.n === n) return rankCache.ranks;
    var totals = {};
    Object.keys(c.players).forEach(function (pid) {
      var reg = c.players[pid].filter(function (s) { return s.competition === 'regular'; });
      if (!reg.length) return;
      var t = { pts: 0, trb: 0, ast: 0, stl: 0, blk: 0, ws: 0 };
      reg.forEach(function (s) { t.pts += s.pts; t.trb += s.orb + s.drb; t.ast += s.ast; t.stl += s.stl; t.blk += s.blk; });
      var ws = CS.line(c, reg).advanced.ws;
      t.ws = ws == null ? 0 : ws;
      totals[pid] = t;
    });
    var ranks = {};
    RECORD_KEYS.forEach(function (k) {
      var list = Object.keys(totals).filter(function (pid) { return totals[pid][k[0]] > 0; }).sort(function (a, b) { return totals[b][k[0]] - totals[a][k[0]]; });
      list.slice(0, 10).forEach(function (pid, i) { (ranks[pid] = ranks[pid] || {})[k[0]] = i + 1; });
    });
    rankCache = { save: save, n: n, ranks: ranks };
    return ranks;
  }

  function evaluate(save, p) {
    var d = deps(), CS = d.CS, c = CS.ensure(save), RP = d.RP, W = CONFIG.w;
    var stints = c.players[p.id] || [];
    var seasons = {};
    stints.forEach(function (s) {
      if (s.competition === 'preseason') return;
      var k = s.seasonYear;
      (seasons[k] = seasons[k] || { regular: [], playoffs: [] })[s.competition].push(s);
    });
    var years = Object.keys(seasons).map(Number).sort(function (a, b) { return a - b; });
    var per = [], careerWS = 0, playoffWS = 0;
    years.forEach(function (Y) {
      var reg = seasons[Y].regular, po = seasons[Y].playoffs;
      if (reg.length) {
        var g = seasonGames(c, Y, 'regular'), line = CS.line(c, reg), ws = line.advanced.ws || 0, scale = g ? 82 / g : 1;
        per.push({ seasonYear: Y, ws82: ws * scale, g: line.totals.g, ppg: line.perGame.pts, rpg: line.perGame.trb, apg: line.perGame.ast });
        careerWS += ws * scale;
      }
      if (po.length) { var pw = CS.line(c, po).advanced.ws; playoffWS += pw || 0; }
    });
    var best = per.slice().sort(function (a, b) { return b.ws82 - a.ws82; });
    var peak = best.slice(0, 5).reduce(function (s, x) { return s + Math.max(0, x.ws82); }, 0);
    var good = per.filter(function (x) { return x.ws82 >= CONFIG.goodSeason; }).length;
    var great = per.filter(function (x) { return x.ws82 >= CONFIG.greatSeason; }).length;
    var honors = RP.honors(save, p.id), acc = RP.accolades(save, p.id);
    var honorPts = 0;
    Object.keys(CONFIG.honor).forEach(function (k) { honorPts += (honors[k] || []).length * CONFIG.honor[k]; });
    // championships by contribution: the share of a starter's playoff minutes for the champion
    var champCredit = 0, cornerstone = 0;
    (honors.CHAMP || []).forEach(function (Y) {
      var ch = RP.championOf(save, Y), share = 0;
      if (ch) {
        var tm = c.teams[Y + '|playoffs|' + ch.teamId];
        var mine = stints.filter(function (s) { return s.seasonYear === Y && s.competition === 'playoffs' && s.teamId === ch.teamId; }).reduce(function (a, s) { return a + s.mp; }, 0);
        share = tm && tm.mp ? mine / (tm.mp / 5) : 0;
      }
      var credit = Math.max(0.1, Math.min(1, share / CONFIG.champShare));
      if (credit >= 0.9) cornerstone++;
      champCredit += CONFIG.champ * credit;
    });
    var periodic = Math.min(CONFIG.periodicCap, (acc.counts.potw || 0) * CONFIG.periodic.POTW + (acc.counts.potm || 0) * CONFIG.periodic.POTM + (acc.counts.rotm || 0) * CONFIG.periodic.ROTM);
    honorPts += periodic;
    honorPts += Math.min(CONFIG.contestCap, ((acc.counts.dunk || 0) + (acc.counts.three || 0) + (acc.counts.skills || 0)) * CONFIG.contest);
    var titles = 0;
    Object.keys(acc.titles).forEach(function (k) { titles += acc.titles[k].length; });
    var ranks = careerRanks(save)[p.id] || {}, recordPts = 0;
    Object.keys(ranks).forEach(function (k) { recordPts += ranks[k] === 1 ? CONFIG.record.first : CONFIG.record.top10; });
    var score = Math.max(0, careerWS) * W.career + peak * W.peak + good * W.sustained + Math.max(0, playoffWS) * W.playoffs +
      honorPts + champCredit + titles * CONFIG.title + recordPts;
    var tier = 'unlikely';
    for (var i = 0; i < CONFIG.tiers.length; i++) if (score >= CONFIG.tiers[i][0]) { tier = CONFIG.tiers[i][1]; break; }

    // qualitative reasons, strongest first
    var reasons = [], H = function (k) { return (honors[k] || []).length; };
    if (H('MVP')) reasons.push(plural(H('MVP'), 'Most Valuable Player award', 'Most Valuable Player awards'));
    if (H('FMVP')) reasons.push(plural(H('FMVP'), 'Finals MVP', 'Finals MVPs'));
    if (H('DPOY')) reasons.push(plural(H('DPOY'), 'Defensive Player of the Year award', 'Defensive Player of the Year awards'));
    if (great) reasons.push(great === 1 ? 'One season among the league’s very best' : great + ' seasons among the league’s very best');
    if (good >= 5) reasons.push('Sustained excellence: ' + good + ' seasons as a top player');
    if (H('AS')) reasons.push(plural(H('AS'), 'All-Star selection', 'All-Star selections'));
    if (H('ASMVP')) reasons.push(plural(H('ASMVP'), 'All-Star Game MVP', 'All-Star Game MVPs'));
    if (cornerstone) reasons.push(cornerstone === 1 ? 'A leading role on a championship team' : 'A leading role on ' + cornerstone + ' championship teams');
    else if (H('CHAMP')) reasons.push(plural(H('CHAMP'), 'championship', 'championships') + ' (a supporting role)');
    if (titles) reasons.push(plural(titles, 'statistical title', 'statistical titles'));
    if ((acc.counts.potw || 0) + (acc.counts.potm || 0) >= 5) reasons.push(plural((acc.counts.potw || 0) + (acc.counts.potm || 0), 'Player of the Week or Month honor', 'Player of the Week and Month honors'));
    RECORD_KEYS.forEach(function (k) { if (ranks[k[0]]) reasons.push(ord(ranks[k[0]]) + ' in the league’s career ' + k[1]); });
    if (playoffWS >= 10) reasons.push('A strong postseason record');
    if (per.length && per.length >= 14) reasons.push(plural(per.length, 'recorded season', 'recorded seasons') + ' of longevity');
    var since = years.length ? years[0] : null;
    var debut = p.debut && p.debut.date ? d.RP.seasonOf(p.debut.date) : null;
    var partial = debut != null && since != null && debut < since;
    if (!reasons.length) reasons.push(per.length ? 'A long-term rotation career without major honors' : 'No recorded games in this league');
    return {
      id: p.id, score: score, tier: tier, tierLabel: TIERS[tier], reasons: reasons, partial: partial, since: since,
      seasons: per.length, peakSeason: best[0] || null, honors: honors, ranks: ranks, titles: acc.titles,
      periodic: periodic, careerWS: careerWS, playoffWS: playoffWS, goodSeasons: good, greatSeasons: great, cornerstone: cornerstone
    };
  }

  /* --- candidates and the ceremony ------------------------------------------------ */

  // eligible, worth considering, not a member: for the class of year C
  function candidates(save, C) {
    var out = [];
    (save.retiredPlayers || []).forEach(function (p) {
      if (!isEligible(save, p, C) || (save.hallOfFame && save.hallOfFame.barred && save.hallOfFame.barred[p.id])) return;
      var ev = evaluate(save, p);
      if (ev.score < CONFIG.consider) return;
      var stored = save.hallOfFame && save.hallOfFame.ballot && save.hallOfFame.ballot[p.id];
      ev.firstEligible = stored || firstEligibleClass(save, p);    // the first ballot it was actually on, once recorded
      ev.player = p;
      out.push(ev);
    });
    return out.sort(function (a, b) { return b.score - a.score; });
  }

  function ceremony(save, C, date) {
    var h = ensure(save), S = settings(save);
    if (!S.enabled) return { ran: false, reason: 'disabled', inductees: [] };
    if (h.done[C]) return { ran: false, reason: 'done', inductees: [] };
    var list = candidates(save, C), need = CONFIG.threshold[S.standard], inducted = [];
    list.forEach(function (ev) {
      if (!h.ballot[ev.id]) h.ballot[ev.id] = C;
      var years = Math.min(CONFIG.growthYears, Math.max(0, C - h.ballot[ev.id]));
      var rng = deps().R.rng('hof:' + deps().R.seedOf(save) + ':' + C + ':' + ev.id).next;
      var support = ev.score + years * CONFIG.growth + (rng() * 2 - 1) * CONFIG.noise;
      if (support >= need) inducted.push(ev);
    });
    var prior = h.classes[C] ? h.classes[C].inductees.filter(function (id) { return h.members[id]; }) : [];   // inducted early by the commissioner
    h.classes[C] = { year: C, date: date, inductees: prior.concat(inducted.map(function (ev) { return ev.id; })), considered: list.length, seen: false };
    inducted.forEach(function (ev) { h.members[ev.id] = { classYear: C, date: date, tier: ev.tier, firstEligible: h.ballot[ev.id] }; });
    h.done[C] = date;
    if (list.length) news(save, C, date, inducted);           // nobody on the ballot: no story
    var Fam = typeof module === 'object' && module.exports ? require('./family.js') : (typeof self !== 'undefined' ? self.HDFamily : null);
    if (Fam && inducted.length) Fam.hallOfFame(save, C, inducted.map(function (ev) { return ev.id; }), date);   // two generations (scripts/family.js)
    return { ran: true, inductees: inducted.map(function (ev) { return ev.id; }), considered: list.length };
  }

  // the day the Finals end ('after-finals' timing), after the retirement decisions
  function process(save, date) {
    if (!save.calendar || save.calendar.phase !== 'offseason') return null;
    if (settings(save).timing !== 'after-finals' || !settings(save).enabled) return null;
    return ceremony(save, classYearOf(save.calendar.seasonYear), date);
  }
  // the rollover: the ceremony after free agency (default timing) or one that didn't happen
  function completeForRollover(save, oldYear) {
    if (!settings(save).enabled) return null;
    var C = classYearOf(oldYear);
    return ceremony(save, C, ceremonyDate(save, C));
  }

  function nextCeremony(save) {
    var S = settings(save);
    if (!S.enabled) return null;
    var Y = save.calendar.seasonYear, C = classYearOf(Y);
    var h = save.hallOfFame;
    if (h && h.done && h.done[C]) C++;
    return { classYear: C, date: ceremonyDate(save, C), timing: S.timing };
  }

  function pendingClass(save) {
    var h = save.hallOfFame;
    if (!h || !h.classes) return null;
    var ys = Object.keys(h.classes).map(Number).sort(function (a, b) { return b - a; });
    var c = ys.length ? h.classes[ys[0]] : null;
    return c && !c.seen && c.inductees.length ? c : null;
  }
  function markSeen(save, C) { var h = ensure(save); if (h.classes[C]) h.classes[C].seen = true; }

  /* --- text --------------------------------------------------------------------- */

  function retiredById(save, id) { return (save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0] || null; }

  // A concise career summary from the records (no quotes, no personality, nothing invented)
  function summary(save, p, ev) {
    ev = ev || evaluate(save, p);
    var RP = deps().RP, row = RP.row(save, p), Sn = deps().Sn, name = fullName(p);
    var POS = { PG: 'point guard', SG: 'shooting guard', SF: 'small forward', PF: 'power forward', C: 'center' }[p.position] || 'player';
    var span = row.debutSeason != null && row.finalSeason != null ? ' (' + Sn.label(row.debutSeason) + ' to ' + Sn.label(row.finalSeason) + ')' : '';
    var lead = 'Over ' + plural(row.seasons, 'professional season', 'professional seasons') + span + ', ' + name;
    var parts = [];
    if (row.g) parts.push(lead + ', a ' + POS + ', recorded ' + num(row.pts) + ' points, ' + num(row.trb) + ' rebounds and ' + num(row.ast) + ' assists in ' + num(row.g) + ' regular-season games in the league’s records.');
    else parts.push(lead + ' played no recorded games in this league.');
    var H = ev.honors, hon = [];
    [['MVP', 'Most Valuable Player award', 'Most Valuable Player awards'], ['FMVP', 'Finals MVP', 'Finals MVPs'], ['DPOY', 'Defensive Player of the Year award', 'Defensive Player of the Year awards'],
      ['AS', 'All-Star selection', 'All-Star selections'], ['CHAMP', 'championship', 'championships']].forEach(function (x) { var n = (H[x[0]] || []).length; if (n) hon.push(plural(n, x[1], x[2])); });
    if (hon.length) parts.push('Honors: ' + (hon.length > 1 ? hon.slice(0, -1).join(', ') + ' and ' + hon[hon.length - 1] : hon[0]) + '.');
    if (ev.peakSeason && ev.peakSeason.ppg != null) {
      var pk = ev.peakSeason;
      parts.push('Best season: ' + Sn.label(pk.seasonYear) + ', with ' + pk.ppg.toFixed(1) + ' points, ' + pk.rpg.toFixed(1) + ' rebounds and ' + pk.apg.toFixed(1) + ' assists per game.');
    }
    var rk = RECORD_KEYS.filter(function (k) { return ev.ranks[k[0]]; }).map(function (k) { return ord(ev.ranks[k[0]]) + ' in career ' + k[1]; });
    if (rk.length) parts.push('Ranks ' + (rk.length > 1 ? rk.slice(0, -1).join(', ') + ' and ' + rk[rk.length - 1] : rk[0]) + ' in league history.');
    if (ev.cornerstone) parts.push('A leading contributor on ' + (ev.cornerstone === 1 ? 'a championship team' : ev.cornerstone + ' championship teams') + '.');
    if (ev.partial) parts.push('Seasons before ' + Sn.label(ev.since) + ' predate the league’s records.');
    return parts.join(' ');
  }

  function news(save, C, date, inducted) {
    var N = deps().News;
    if (!N || !N.record) return;
    var names = inducted.map(function (ev) { return fullName(ev.player); });
    N.record(save, { type: 'story', key: 'hof-class:' + C, date: date, seasonYear: save.calendar.seasonYear, data: {
      category: 'award', importance: inducted.length ? 3 : 2, teamIds: [], playerIds: inducted.map(function (ev) { return ev.id; }),
      headline: inducted.length ? 'League announces Hall of Fame Class of ' + C + '.' : 'No players inducted into the Hall of Fame in ' + C + '.',
      body: inducted.length ? 'The Hall of Fame Class of ' + C + ': ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]) + '.'
        : 'No eligible candidate reached the Hall of Fame standard this year. Candidates remain under consideration.'
    } });
    inducted.forEach(function (ev) {
      var p = ev.player, lastTeam = p.retirement && p.retirement.teamId;
      N.record(save, { type: 'story', key: 'hof:' + C + ':' + p.id, date: date, seasonYear: save.calendar.seasonYear, data: {
        category: 'award', importance: ev.tier === 'exceptional' ? 3 : 2, teamIds: lastTeam ? [lastTeam] : [], playerIds: [p.id],
        headline: fullName(p) + (p.deceased ? ' inducted into the Hall of Fame posthumously.' : ' inducted into the Hall of Fame.'), body: summary(save, p, ev)
      } });
    });
  }

  /* --- Commissioner Mode (HDCommissioner is the only caller) ------------------------ */
  // Induction decisions overridden: a retired player is inducted now (into the class of the coming
  // ceremony, or the one just held) with the same announcement a ceremony makes, or a member is
  // removed: the stories about the induction go, the class story is rewritten, and the player is
  // kept off later ballots (barred[id]) so a ceremony doesn't undo the decision. Nothing names the commissioner.

  function commissionerClass(save) { return classYearOf(save.calendar.seasonYear); }
  /** -> { ok, reason, classYear } */
  function induct(save, id, date) {
    var h = ensure(save), p = retiredById(save, id);
    if (!p) return { ok: false, reason: 'Only retired players can be inducted.' };
    if (h.members[id]) return { ok: false, reason: fullName(p) + ' is already a member.' };
    date = date || save.calendar.currentDate;
    var C = commissionerClass(save), ev = evaluate(save, p);
    var c = h.classes[C] || (h.classes[C] = { year: C, date: date, inductees: [], considered: 0, seen: true });
    c.inductees.push(id);
    if (!h.ballot[id]) h.ballot[id] = C;
    h.members[id] = { classYear: C, date: date, tier: ev.tier, firstEligible: h.ballot[id] };
    if (h.barred) delete h.barred[id];
    var N = deps().News;
    if (N && N.record) {
      var lastTeam = p.retirement && p.retirement.teamId;
      N.record(save, { type: 'story', key: 'hof:' + C + ':' + id, date: date, seasonYear: save.calendar.seasonYear, data: {
        category: 'award', importance: ev.tier === 'exceptional' ? 3 : 2, teamIds: lastTeam ? [lastTeam] : [], playerIds: [id],
        headline: fullName(p) + (p.deceased ? ' inducted into the Hall of Fame posthumously.' : ' inducted into the Hall of Fame.'), body: summary(save, p, ev) } });
      reviseClass(save, C);
    }
    var Fam = typeof module === 'object' && module.exports ? require('./family.js') : (typeof self !== 'undefined' ? self.HDFamily : null);
    if (Fam && Fam.hallOfFame) Fam.hallOfFame(save, C, [id], date);
    return { ok: true, classYear: C };
  }
  /** -> { ok, reason, before: member } */
  function remove(save, id) {
    var h = ensure(save), m = h.members[id], p = retiredById(save, id);
    if (!m) return { ok: false, reason: 'That player isn’t a member.' };
    delete h.members[id];
    var c = h.classes[m.classYear];
    if (c) c.inductees = c.inductees.filter(function (x) { return x !== id; });
    (h.barred = h.barred || {})[id] = true;
    var N = deps().News;
    if (N && N.remove) { N.remove(save, 'story', 'hof:' + m.classYear + ':' + id); reviseClass(save, m.classYear); }
    return { ok: true, before: m, name: p ? fullName(p) : null };
  }
  function reviseClass(save, C) {
    var N = deps().News, c = save.hallOfFame.classes[C];
    if (!N || !N.revise || !c) return;
    var names = c.inductees.map(function (id) { var p = retiredById(save, id); return p ? fullName(p) : null; }).filter(Boolean);
    N.revise(save, { type: 'story', key: 'hof-class:' + C, data: {
      category: 'award', importance: names.length ? 3 : 2, teamIds: [], playerIds: c.inductees.slice(),
      headline: names.length ? 'League announces Hall of Fame Class of ' + C + '.' : 'No players inducted into the Hall of Fame in ' + C + '.',
      body: names.length ? 'The Hall of Fame Class of ' + C + ': ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]) + '.'
        : 'No eligible candidate reached the Hall of Fame standard this year. Candidates remain under consideration.' } });
  }

  /* --- franchises ------------------------------------------------------------------ */

  // Members who played for a franchise, with only what they did there
  function franchiseMembers(save, teamId) {
    var h = save.hallOfFame, CS = deps().CS, RP = deps().RP;
    if (!h || !h.members) return [];
    var c = CS.ensure(save);
    return Object.keys(h.members).map(function (id) {
      var p = retiredById(save, id);
      if (!p) return null;
      var st = (c.players[id] || []).filter(function (s) { return s.teamId === teamId && s.competition !== 'preseason'; });
      var reg = st.filter(function (s) { return s.competition === 'regular'; });
      if (!st.length) return null;
      var seasons = {};
      reg.forEach(function (s) { if (s.g > 0) seasons[s.seasonYear] = true; });
      var line = reg.length ? CS.line(c, reg) : null;
      // honors earned with the franchise: in a season the player spent mostly with it
      var main = {};
      (c.players[id] || []).filter(function (s) { return s.competition === 'regular'; }).forEach(function (s) {
        if (!main[s.seasonYear] || s.g > main[s.seasonYear].g) main[s.seasonYear] = { teamId: s.teamId, g: s.g };
      });
      var H = RP.honors(save, id), awards = {}, champs = 0;
      Object.keys(H).forEach(function (code) {
        H[code].forEach(function (Y) {
          if (code === 'CHAMP') { var ch = RP.championOf(save, Y); if (ch && ch.teamId === teamId) champs++; return; }
          if (main[Y] && main[Y].teamId === teamId) awards[code] = (awards[code] || 0) + 1;
        });
      });
      return { id: id, name: fullName(p), classYear: h.members[id].classYear, seasons: Object.keys(seasons).length,
        g: line ? line.totals.g : 0, pts: line ? line.totals.pts : 0, trb: line ? line.derived.trb : 0, ast: line ? line.totals.ast : 0,
        ppg: line ? line.perGame.pts : null, rpg: line ? line.perGame.trb : null, apg: line ? line.perGame.ast : null,
        championships: champs, awards: awards };
    }).filter(Boolean).sort(function (a, b) { return a.classYear - b.classYear || b.pts - a.pts; });
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, TIERS: TIERS, RECORD_KEYS: RECORD_KEYS,
    ensure: ensure, isValid: isValid, settings: settings, isMember: isMember, member: member,
    classYearOf: classYearOf, ceremonyDate: ceremonyDate, firstEligibleClass: firstEligibleClass, isEligible: isEligible,
    evaluate: evaluate, candidates: candidates, ceremony: ceremony, process: process, completeForRollover: completeForRollover,
    nextCeremony: nextCeremony, pendingClass: pendingClass, markSeen: markSeen, summary: summary, franchiseMembers: franchiseMembers,
    induct: induct, remove: remove, commissionerClass: commissionerClass
  };
});
