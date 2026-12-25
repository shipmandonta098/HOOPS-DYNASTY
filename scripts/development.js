/* ==========================================================================
   HOOPS DYNASTY — player development: offseason progression and regression
   (model: no DOM). Runs once per offseason from HDGameSim.startNextSeason,
   after the finished season's rosters are archived (rosterHistory keeps every
   season's ratings, so that is the rating history) and before players age and
   free agency starts (so re-signings and demands see the new ratings).

   League environment: the only statistics read are last season's regular-season
   games and minutes (playing time), never box-score production, so a league-wide
   change in the statistical environment (Simulation Tendencies) never reads as a
   change in ability (tools/validate-sim-test.js checks this).

   Who: rostered players and free agents with attributes. Not draft prospects,
   not this summer's draftees (their ratings were just set), not retired players.

   Randomness: its own seeded stream per player and season
   (HDRandom.rng('dev:<dynastyId>:<seasonYear>:<playerId>')), never the game
   engine's, so it changes no game and the same save develops the same way.

   For a player who was AGE a during the finished season (CONFIG holds every number):

   1. Growth — a share of the gap to potential, smaller with age (CONFIG.share):
        growth = (potential − overall) × share(a) × m × noise
      m = work ethic (HDPlayerMental.progressionModifiers trainingPoints, centred
          on 1) × the head coach (HDCoaches.progressionMultiplier: youth
          development under 24, the coach's specialty) × facilities (team-ops
          budget, ±CONFIG.facilities) × playing time (players under
          CONFIG.minutesAge: last regular season's MPG, ±CONFIG.minutes) × health
          (a season-ending injury or CONFIG.injuryDays+ days out: ×CONFIG.injuryGrowth)
      noise = log-normal (CONFIG.spread) plus ± CONFIG.noise points, so some
          players stall and a few take a leap; growth stays within
          CONFIG.minGrowth .. maxGrowth; a player at the ceiling (until
          wobbleUntil) still has a small up or down year (± CONFIG.wobble).
      Ceiling surprises (projections miss both ways): CONFIG.breakout a year for
          players up to breakoutAge (potential + breakoutGain) and
          HDRatingConfig.LATE_BLOOMER_CHANCE for ages 24–27 (+ bloomerGain),
          smaller near the top (HDRatingConfig.HEADROOM).
      Applied as a shift of every skill attribute (each with its own weight, so
          shapes drift a little), solved so the formula's overall lands on the
          target (fractions rounded by chance).
   2. Aging — HDRatingConfig.AGING curves, the start ages moved by the player's
      peak extension (work ethic, HDPlayerMental.peakExtensionYears, ±2):
        athletic (speed, agility, vertical) from ATHLETIC_FROM, durability from
        DURABILITY_FROM, stamina from STAMINA_FROM, at the configured yearly
        rates, growing CONFIG.accel per year past the start; skill craft (pass,
        free throw, mid-range) +SKILL_PER_YEAR from SKILL_FROM (while under
        CONFIG.craftUntil); and from CONFIG.erodeFrom every skill erodes
        CONFIG.erode a year (accelerating), which is where late-career decline
        comes from. Each yearly amount varies ×(1 ± CONFIG.agingSpread).
   3. Overall is recomputed by HDPlayerRatings.overallFromAttributes — never
      assigned. Potential: under 25 it is revised (± CONFIG.potSd, busts and
      risers); it never drops below the new overall; from CONFIG.potSettle on it
      settles to the overall (no more room to grow).
   News: the biggest leaps (CONFIG.news.leap+, at most leapMax) and declines of
   established players (from declineFrom, CONFIG.news.decline or worse, at most
   declineMax) on rosters are published as League News stories (Player
   Performances), once per player and season.
   Tendencies are not touched (they are generated once and never overwritten).

   Stored: player.development = { seasonYear, from: {ovr, pot}, to: {ovr, pot},
   changes: { attribute: delta }, raised: 'breakout' | 'bloomer' | null } (the
   last offseason only) and
   save.development = { version, done: { seasonYear: date } } so an offseason is
   applied once, whatever is reloaded.

   API
     HDDevelopment.offseason(save, seasonYear, date) -> { applied, players, report: [Row] }
     HDDevelopment.developPlayer(save, p, seasonYear, ctx) -> Row | null   (one player, in place)
     HDDevelopment.report(save, teamId)  -> [Row] the last offseason's changes for a team
     HDDevelopment.history(save, playerId) -> [{ seasonYear, ovr, pot, age, teamId }] from
                                             rosterHistory, then today
     Row = { id, name, teamId, age, from: {ovr, pot}, to: {ovr, pot}, delta, changes, raised }
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      R: require('./random.js'), C: require('../data/rating-config.js'), PR: require('./player-ratings.js'), A: require('./player-attributes.js'),
      PM: require('./player-mental.js'), Coaches: require('./coaches.js'), TeamOps: require('./team-ops.js'), News: require('./news.js'), Sn: require('./season.js')
    } : {
      R: root.HDRandom, C: root.HDRatingConfig, PR: root.HDPlayerRatings, A: root.HDPlayerAttributes,
      PM: root.HDPlayerMental, Coaches: root.HDCoaches, TeamOps: root.HDTeamOps, News: root.HDNews, Sn: root.HDSeason
    };
  });
  if (node) module.exports = api;
  else root.HDDevelopment = api;
})(typeof self !== 'undefined' ? self : this, function (depsOf) {
  'use strict';

  var cache = null;
  function deps() { return cache || (cache = depsOf()); }

  var VERSION = 1;
  var CONFIG = {
    // yearly share of the gap to potential, by age during the finished season
    share: { 18: 0.26, 19: 0.26, 20: 0.25, 21: 0.24, 22: 0.22, 23: 0.2, 24: 0.18, 25: 0.16, 26: 0.14, 27: 0.12, 28: 0.1 },
    shareOld: 0.08,
    trainingCentre: 1.06,          // trainingPoints of an average work ethic (60)
    facilities: 0.08,              // facilities budget 0..1 -> ×(1 − 0.08 .. 1 + 0.08)
    minutesAge: 25, minutes: [0.85, 1.15], minutesFull: 30,
    injuryDays: 60, injuryGrowth: 0.8,
    spread: 0.45, noise: 1.2, minGrowth: -2, maxGrowth: 12, wobble: 0.7, wobbleUntil: 30,
    attrWeightSd: 0.35, attrWeight: [0.3, 1.8],
    accel: 0.15,
    craftUntil: 33,
    erodeFrom: 31, erode: 0.8, erodeAccel: 0.3,
    agingSpread: 0.4,
    potSd: 1.6, potYoung: 25, potSettle: 29, potShortfall: 0.6,
    breakoutAge: 23, breakout: 0.12, breakoutGain: [4, 14],     // young players whose ceiling turns out higher than projected
    bloomer: [24, 27], bloomerGain: [3, 8],                      // late bloomers (HDRatingConfig.LATE_BLOOMER_CHANCE a year)
    news: { leap: 6, leapMax: 8, declineFrom: 78, decline: -4, declineMax: 5, star: 75 }   // offseason stories (rostered players)
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function today(save) { return save.calendar.currentDate; }
  function fullName(p) { return ((p.firstName || '') + ' ' + (p.lastName || '')).trim() || p.name || 'Player'; }
  function round2(v) { return Math.round(v * 100) / 100; }

  function ensure(save) {
    if (!save.development || typeof save.development !== 'object') save.development = { version: VERSION, done: {} };
    if (!save.development.done || typeof save.development.done !== 'object') save.development.done = {};
    return save.development;
  }
  function isValid(d) {
    if (d === undefined) return true;
    return !!d && typeof d === 'object' && !!d.done && typeof d.done === 'object' && !Array.isArray(d.done) &&
      Object.keys(d.done).every(function (k) { return /^\d{4}$/.test(k) && typeof d.done[k] === 'string'; });
  }

  function shareFor(a) { var s = CONFIG.share; return s[a] != null ? s[a] : a < 18 ? s[18] : CONFIG.shareOld; }
  // probabilistic rounding: 2.3 -> 2 (70%) or 3 (30%)
  function chanceRound(rng, v) { var f = Math.floor(v); return f + (rng.next() < v - f ? 1 : 0); }

  /* --- context -------------------------------------------------------------- */

  function seasonLine(save, pid, Y) {
    var list = (save.careerStats && save.careerStats.players && save.careerStats.players[pid]) || [];
    var g = 0, mp = 0;
    list.forEach(function (s) { if (s.seasonYear === Y && s.competition === 'regular') { g += s.g || 0; mp += s.mp || 0; } });
    return { g: g, mpg: g ? mp / g : 0 };
  }
  function badInjury(p, Y) {
    var Sn = deps().Sn, lo = Sn.windowStart(Y), hi = Sn.windowStart(Y + 1);
    return (p.injuryHistory || []).some(function (h) {
      if (!h || !h.date || h.date < lo || h.date >= hi) return false;
      return h.seasonEnding || (h.days || 0) >= CONFIG.injuryDays;
    });
  }
  function teamFactors(save, tid) {
    var d = deps(), coach = null, fac = 0.5;
    if (tid && d.Coaches && save.coaches) { try { coach = d.Coaches.forTeam(save, tid); } catch (e) { coach = null; } }
    if (tid && d.TeamOps && save.teamOps) { try { fac = d.TeamOps.effects(save, tid).facilities; } catch (e) { fac = 0.5; } }
    return { coach: coach, facilities: fac };
  }

  /* --- one player ------------------------------------------------------------ */

  /** Develops one player in place for the offseason after season Y. -> Row | null */
  function developPlayer(save, p, Y, ctx) {
    var d = deps(), C = d.C, A = d.A, PR = d.PR, G = C.AGING;
    if (!p || !p.attributes || typeof p.overall !== 'number') return null;
    var rng = d.R.rng('dev:' + d.R.seedOf(save) + ':' + Y + ':' + p.id);
    var a = p.age, gender = p.gender === 'F' ? 'F' : 'M';
    var tf = (ctx && ctx.teams && p.teamId && ctx.teams[p.teamId]) || teamFactors(save, p.teamId);
    var mods = d.PM && p.traits ? d.PM.progressionModifiers(p.traits) : { trainingPoints: CONFIG.trainingCentre, peakExtensionYears: 0 };
    var shift = mods.peakExtensionYears || 0;
    var from = { ovr: p.overall, pot: typeof p.potential === 'number' ? p.potential : p.overall };
    var before = {};
    Object.keys(p.attributes).forEach(function (k) { before[k] = p.attributes[k]; });

    // 1. growth toward potential
    var m = mods.trainingPoints / CONFIG.trainingCentre;
    if (tf.coach && d.Coaches.progressionMultiplier) m *= d.Coaches.progressionMultiplier(tf.coach, p);
    m *= 1 - CONFIG.facilities + 2 * CONFIG.facilities * tf.facilities;
    if (a < CONFIG.minutesAge) {
      var ln = seasonLine(save, p.id, Y), mn = CONFIG.minutes;
      m *= mn[0] + (mn[1] - mn[0]) * clamp(ln.mpg / CONFIG.minutesFull, 0, 1);
    }
    var hurt = badInjury(p, Y);
    if (hurt) m *= CONFIG.injuryGrowth;
    // the ceiling can turn out higher than projected (drafts miss both ways): a young breakout or a late bloomer
    var potBase = from.pot, raised = null;
    if (a <= CONFIG.breakoutAge && rng.chance(CONFIG.breakout)) raised = 'breakout';
    else if (a >= CONFIG.bloomer[0] && a <= CONFIG.bloomer[1] && rng.chance(C.LATE_BLOOMER_CHANCE)) raised = 'bloomer';
    if (raised) {
      var gain = raised === 'breakout' ? rng.int(CONFIG.breakoutGain[0], CONFIG.breakoutGain[1]) : rng.int(CONFIG.bloomerGain[0], CONFIG.bloomerGain[1]);
      potBase = Math.min(99, Math.max(potBase, from.ovr) + Math.round(gain * clamp((99 - from.ovr) / C.HEADROOM.SCALE, C.HEADROOM.MIN, C.HEADROOM.MAX)));
    }
    var gap = Math.max(0, potBase - from.ovr);
    var expected = gap * shareFor(a) * m;
    var growth = gap * shareFor(a) * m * Math.exp(rng.normal() * CONFIG.spread - CONFIG.spread * CONFIG.spread / 2) + (gap > 0 ? rng.normal() * CONFIG.noise * Math.min(1, gap / 4) : 0);
    if (gap === 0 && a <= CONFIG.wobbleUntil) growth = rng.normal() * CONFIG.wobble;   // at the ceiling: a small up or down year
    growth = clamp(growth, CONFIG.minGrowth, CONFIG.maxGrowth);
    var target = chanceRound(rng, from.ovr + growth);
    var skills = PR.SKILLS, attrs = p.attributes, cap = gender === 'F' && C.GENDER.F.DUNK_CAP ? C.GENDER.F.DUNK_CAP : null;
    var weights = {};
    skills.forEach(function (k) { weights[k] = clamp(1 + rng.normal() * CONFIG.attrWeightSd, CONFIG.attrWeight[0], CONFIG.attrWeight[1]); });
    function shifted(x) {
      var out = {};
      Object.keys(attrs).forEach(function (k) { out[k] = attrs[k]; });
      skills.forEach(function (k) {
        if (typeof attrs[k] !== 'number') return;
        var v = Math.round(clamp(attrs[k] + x * weights[k], C.ATTRIBUTE_MIN, C.ATTRIBUTE_MAX));
        out[k] = k === 'dunk' && cap ? Math.min(v, Math.max(cap, attrs[k])) : v;
      });
      return out;
    }
    var next = attrs;
    if (target !== from.ovr) {
      var lo = target > from.ovr ? 0 : -40, hi = target > from.ovr ? 40 : 0;
      for (var i = 0; i < 24; i++) {
        var mid = (lo + hi) / 2;
        if (PR.overallFromAttributes(shifted(mid), p.position, gender) < target) lo = mid; else hi = mid;
      }
      var cLo = shifted(lo), cHi = shifted(hi);
      next = Math.abs(PR.overallFromAttributes(cHi, p.position, gender) - target) <= Math.abs(PR.overallFromAttributes(cLo, p.position, gender) - target) ? cHi : cLo;
    } else next = shifted(0);

    // 2. aging
    var b = a + 1;   // the age being turned this summer
    function vary(x) { return x * (1 + (rng.next() * 2 - 1) * CONFIG.agingSpread); }
    function past(start) { return b - (start + shift); }
    function decline(keys, start, perYear) {
      var yrs = past(start);
      if (yrs <= 0) return;
      var amt = vary(perYear * (1 + (yrs - 1) * CONFIG.accel));
      keys.forEach(function (k) { if (typeof next[k] === 'number') next[k] = clamp(next[k] - chanceRound(rng, amt), C.ATTRIBUTE_MIN, C.ATTRIBUTE_MAX); });
    }
    decline(G.ATHLETIC, G.ATHLETIC_FROM, G.ATHLETIC_PER_YEAR + (hurt && a >= 28 ? 0.5 : 0));
    decline(['durability'], G.DURABILITY_FROM, G.DURABILITY_PER_YEAR);
    decline(['stamina'], G.STAMINA_FROM, G.STAMINA_PER_YEAR);
    if (b > G.SKILL_FROM && b < CONFIG.craftUntil + shift) {
      G.SKILL.forEach(function (k) { if (typeof next[k] === 'number') next[k] = clamp(next[k] + chanceRound(rng, vary(G.SKILL_PER_YEAR)), C.ATTRIBUTE_MIN, C.ATTRIBUTE_MAX); });
    }
    var ey = past(CONFIG.erodeFrom);
    if (ey > 0) {
      var er = CONFIG.erode * (1 + (ey - 1) * CONFIG.erodeAccel);
      skills.forEach(function (k) { if (typeof next[k] === 'number') next[k] = clamp(next[k] - chanceRound(rng, vary(er)), C.ATTRIBUTE_MIN, C.ATTRIBUTE_MAX); });
    }

    // 3. overall (formula) and potential
    var ovr = PR.overallFromAttributes(next, p.position, gender);
    var pot = potBase;
    if (b < CONFIG.potYoung) pot = Math.round(pot + rng.normal() * CONFIG.potSd - CONFIG.potShortfall * Math.max(0, expected - growth));
    if (b >= CONFIG.potSettle) pot = ovr;
    pot = clamp(Math.max(pot, ovr), 1, 99);
    var changes = {};
    Object.keys(next).forEach(function (k) { if (next[k] !== before[k]) changes[k] = next[k] - before[k]; });
    p.attributes = next;
    p.overall = ovr;
    p.potential = pot;
    p.development = { seasonYear: Y, from: from, to: { ovr: ovr, pot: pot }, changes: changes, raised: raised };
    return { id: p.id, name: fullName(p), teamId: p.teamId || null, age: a, from: from, to: { ovr: ovr, pot: pot }, delta: ovr - from.ovr, changes: changes, raised: raised };
  }

  /* --- the offseason --------------------------------------------------------- */

  function draftedThisSummer(p, Y) { return !!(p.draft && !p.draft.undrafted && p.draft.year > Y); }

  // League news for the biggest leaps and declines (rostered players). Keys are per
  // player and season, so a story is never published twice.
  function publish(save, Y, date, rows) {
    var N = deps().News, cfg = CONFIG.news;
    if (!N || !save.news) return;
    var teamName = {};
    (save.teams || []).forEach(function (t) { teamName[t.id] = t.fullName; });
    function story(r, kind) {
      var who = r.name + (teamName[r.teamId] ? ' (' + teamName[r.teamId] + ')' : '');
      var up = kind === 'leap';
      N.record(save, { type: 'story', key: 'development:' + Y + ':' + r.id, date: date, seasonYear: Y, data: {
        category: 'performance', importance: r.to.ovr >= cfg.star ? 2 : 1, teamIds: r.teamId ? [r.teamId] : [], playerIds: [r.id],
        headline: up ? who + ' makes a leap this offseason: overall ' + r.from.ovr + ' → ' + r.to.ovr + '.'
          : who + ' shows signs of decline: overall ' + r.from.ovr + ' → ' + r.to.ovr + '.',
        body: r.name + ', ' + (r.age + 1) + ', ' + (up ? 'improved' : 'slipped') + ' from ' + r.from.ovr + ' to ' + r.to.ovr + ' overall over the offseason' +
          (up ? (r.raised === 'breakout' ? ', a breakout that raised the ceiling to ' + r.to.pot + ' potential.' : ' (potential ' + r.to.pot + ').') : '.')
      } });
    }
    var rostered = rows.filter(function (r) { return r.teamId; });
    rostered.filter(function (r) { return r.delta >= cfg.leap; }).sort(function (a, b) { return b.delta - a.delta || b.to.ovr - a.to.ovr; })
      .slice(0, cfg.leapMax).forEach(function (r) { story(r, 'leap'); });
    rostered.filter(function (r) { return r.from.ovr >= cfg.declineFrom && r.delta <= cfg.decline; }).sort(function (a, b) { return a.delta - b.delta || b.from.ovr - a.from.ovr; })
      .slice(0, cfg.declineMax).forEach(function (r) { story(r, 'decline'); });
  }

  /** Develops everyone once for the offseason after season Y. */
  function offseason(save, Y, date) {
    var st = ensure(save);
    if (st.done[Y]) return { applied: false, players: 0, report: [] };
    var ctx = { teams: {} };
    (save.teams || []).forEach(function (t) { ctx.teams[t.id] = teamFactors(save, t.id); });
    var rows = [];
    (save.players || []).concat(save.freeAgents || []).forEach(function (p) {
      if (p.prospect || p.retired || draftedThisSummer(p, Y)) return;
      var r = developPlayer(save, p, Y, ctx);
      if (r) rows.push(r);
    });
    st.done[Y] = date || today(save);
    publish(save, Y, st.done[Y], rows);
    return { applied: true, players: rows.length, report: rows };
  }

  /** The last offseason's changes for a team's current players (largest moves first). */
  function report(save, tid) {
    var Y = save.calendar.seasonYear - 1;
    return (save.players || []).filter(function (p) { return p.teamId === tid && p.development && p.development.seasonYear === Y; })
      .map(function (p) { var dv = p.development; return { id: p.id, name: fullName(p), teamId: tid, age: p.age, from: dv.from, to: dv.to, delta: dv.to.ovr - dv.from.ovr, changes: dv.changes, raised: dv.raised || null }; })
      .sort(function (x, y) { return Math.abs(y.delta) - Math.abs(x.delta) || y.to.ovr - x.to.ovr; });
  }

  /** Season-by-season ratings from the archived rosters (end of each season), then today. */
  function history(save, pid) {
    var out = [];
    (save.rosterHistory || []).slice().sort(function (x, y) { return x.seasonYear - y.seasonYear; }).forEach(function (h) {
      var p = (h.players || []).filter(function (x) { return x.id === pid; })[0];
      if (p && typeof p.overall === 'number') out.push({ seasonYear: h.seasonYear, ovr: p.overall, pot: p.potential, age: p.age, teamId: p.teamId || null, point: 'season' });
    });
    var now = (save.players || []).concat(save.freeAgents || []).filter(function (x) { return x.id === pid; })[0];
    if (now && typeof now.overall === 'number') out.push({ seasonYear: save.calendar.seasonYear, ovr: now.overall, pot: now.potential, age: now.age, teamId: now.teamId || null, point: 'now' });
    return out;
  }

  return { VERSION: VERSION, CONFIG: CONFIG, ensure: ensure, isValid: isValid, offseason: offseason, developPlayer: developPlayer, report: report, history: history, shareFor: shareFor };
});
