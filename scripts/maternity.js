/* ==========================================================================
   HOOPS DYNASTY — pregnancy and maternity leave (model: no DOM)
   Settings › Player Life Events (scripts/life-rules.js). Pregnancy is never an
   injury: it has its own store, its own availability statuses and its own
   news category, and stays off the injury report.

   Store: save.maternity = { version, events: [Event], last: ISO | null }
     last: the last date processed (process() runs once per calendar date;
           a reload or a second call never rolls again)
     Event = { id, playerId, teamId (at the announcement, null = free agent),
               announced, birth, n (her first, second … child),
               leave: { start, end, recovery } | null   (recovery = the start of
                       postpartum recovery, the last part of the leave),
               ready: ISO   the end of Returning to Competition (leave.end +
                       CONFIG.returnDays; no leave: the birth),
               terms: { protection (%), replacements, relief }   copied from
                       the settings at the announcement (a later change
                       never rewrites an active leave),
               born: bool, news: { key: true } }

   Who (eligible(save, p, date)): women (gender 'F') aged 18–40 on rosters
   and in free agency; never minors; no event already running; at least
   CONFIG.cooldownDays after the last one ended; at most CONFIG.maxEvents.
   There is no real-player roster in this game, so every player is fictional.

   When (process(save, date), called by HDGameSim.advanceDay for each new day,
   in every phase): every eligible player rolls once a day at the daily share
   of the Annual Pregnancy Rate, 1 − (1 − rate)^(1/365.25), so a year adds up
   to the rate and events spread across the calendar. One stream per date
   ('maternity:<seed>:<date>', players in id order); the event's timeline has
   its own stream ('maternity-ev:<seed>:<player>:<date>').

   Timeline (calendar days, so it can span phases and seasons):
     announced        the public announcement (status Expecting — Available)
     birth            announced + 150–200 days
     leave.start      birth − 30–75 days (never before the announcement, never
                      more than leave length − recovery before the birth)
     leave.recovery   leave.end − recovery (Postpartum Recovery)
     leave.end        leave.start + leave length (Min–Max setting): cleared
                      to return (Returning to Competition)
     ready            leave.end + CONFIG.returnDays: fully back
   With Maternity Leave off there is no leave: she stays available, and the
   birth is still recorded.

   Statuses (status(save, p, date)): 'expecting' Expecting — Available,
   'leave' Maternity Leave and 'recovery' Postpartum Recovery (both
   unavailable: HDInjuries.isOut / gameRoster leave her out of games and
   rotations, and she never fills in), 'returning' Returning to Competition
   (available; her energy is capped at a ceiling that rises from
   CONFIG.returnEnergy to 100 over the window, and the staff's recommended
   minutes are capped at a share of the game rising from CONFIG.returnMinutes).
   Ratings, potential, contract, trade value and morale are never touched.

   Contracts (the terms copied at the announcement):
     protection   HDContracts.accrueTo pays this share of each paycheck that
                  falls during the leave (100%: everything; the rest is withheld,
                  y.withheld, never earned)
     relief       HDContracts.teamPayroll leaves her cap hit out of the current
                  season's cap payroll while she is unavailable (opts.gross:
                  the luxury tax and minimum payroll still use the full payroll)
     replacements HDFreeAgency.hardshipStatus: each player on leave qualifies
                  her team for one temporary (hardship) roster spot on her own;
                  the approval ends when she returns (its 10-day deals run out)
   Births (scripts/family.js recordBirth): the child is a family record (birth
   date, parent), not a player; a draft class may later claim it.

   News (category 'personal', one story per key, publicly announced events
   only, nothing medical):
     'maternity-announce:<id>'  'maternity-leave:<id>'  'maternity-cleared:<id>'
     'maternity-return:<id>'    (her first game after the leave: a season debut
                                 when the leave began before the season's first
                                 game, else her return)
     'maternity-replacement:<event>:<team>'  the first temporary replacement a
                                 team signs while a teammate is on leave
                                 (replacementSigned; later 10-day deals for the
                                 same leave are in the transaction log)
   Commissioner Mode: trigger (a pregnancy announced today, outside the daily
   roll), startLeave (an expecting player's leave begins today) and endLeave
   (cleared to return today, once the birth has happened).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      R: require('./random.js'), Season: require('./season.js'), Rules: require('./life-rules.js'), Identity: require('./player-identity.js'),
      Family: function () { return require('./family.js'); }, NE: function () { return require('./news-events.js'); }
    } : {
      R: root.HDRandom, Season: root.HDSeason, Rules: root.HDLifeRules, Identity: root.HDPlayerIdentity,
      Family: function () { return root.HDFamily; }, NE: function () { return root.HDNewsEvents; }
    };
  });
  if (node) module.exports = api;
  else root.HDMaternity = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var CONFIG = {
    ageMin: 18, ageMax: 40,
    maxEvents: 4,
    cooldownDays: 365,          // after one ends (ready), before another can start
    birthAfter: [150, 200],     // days from the announcement to the birth
    preBirth: [30, 75],         // leave days before the birth
    returnDays: 28,             // Returning to Competition
    returnEnergy: 80,           // energy ceiling on the return day (→ 100 at the end of the window)
    returnMinutes: [0.5, 0.75]  // recommended minutes at most, as a share of the game (start → end of the window)
  };
  var STAGES = Object.freeze({
    expecting: 'Expecting — Available', leave: 'Maternity Leave', recovery: 'Postpartum Recovery', returning: 'Returning to Competition'
  });
  var ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];

  function D() { return deps(); }
  function cmp(a, b) { return D().Season.compareDates(a, b); }
  function add(d, n) { return D().Season.addDays(d, n); }

  /* --- store ---------------------------------------------------------------- */

  function ensure(save) {
    if (!save.maternity || typeof save.maternity !== 'object') save.maternity = { version: VERSION, events: [], last: null };
    var m = save.maternity;
    if (!Array.isArray(m.events)) m.events = [];
    if (m.last === undefined) m.last = null;
    m.version = VERSION;
    return m;
  }
  function events(save) { return save && save.maternity && Array.isArray(save.maternity.events) ? save.maternity.events : []; }
  function isValid(m) {
    if (m == null) return true;
    var S = D().Season;
    if (typeof m !== 'object' || !Array.isArray(m.events) || !(m.last === null || S.isValidDate(m.last))) return false;
    return m.events.every(function (e) {
      return e && typeof e.id === 'string' && typeof e.playerId === 'string' && S.isValidDate(e.announced) && S.isValidDate(e.birth) && S.isValidDate(e.ready) &&
        (e.leave === null || (e.leave && S.isValidDate(e.leave.start) && S.isValidDate(e.leave.end) && S.isValidDate(e.leave.recovery))) &&
        e.terms && typeof e.terms === 'object' && e.news && typeof e.news === 'object';
    });
  }
  // events by player (rebuilt when the list changes)
  var CACHE = typeof WeakMap === 'function' ? new WeakMap() : null;
  function byPlayer(save) {
    var ev = events(save), c = CACHE && CACHE.get(save);
    if (c && c.list === ev && c.n === ev.length) return c.map;
    var map = {};
    ev.forEach(function (e) { (map[e.playerId] = map[e.playerId] || []).push(e); });
    if (CACHE) CACHE.set(save, { list: ev, n: ev.length, map: map });
    return map;
  }
  function eventsOf(save, pid) { return (byPlayer(save)[pid] || []).slice(); }

  function rules(save) { return D().Rules.normalize(save && save.league && save.league.rules); }

  /* --- status ------------------------------------------------------------------- */

  function stageOn(e, date) {
    if (e.cancelled && cmp(date, e.cancelled) >= 0) return null;     // the player passed away (scripts/deaths.js)
    if (cmp(date, e.announced) < 0 || cmp(date, e.ready) >= 0) return null;
    if (!e.leave) return cmp(date, e.birth) < 0 ? 'expecting' : null;
    if (cmp(date, e.leave.start) < 0) return 'expecting';
    if (cmp(date, e.leave.recovery) < 0) return 'leave';
    if (cmp(date, e.leave.end) < 0) return 'recovery';
    return 'returning';
  }
  function today(save) { return save.calendar.currentDate; }

  /**
   * -> null | { stage, label, out, event, returnDate (leave end: cleared to return),
   *             ready (fully back), daysLeft (to returnDate, while out), restriction (0..1 share of a game, returning) }
   */
  function status(save, p, date) {
    if (!p || !save || !save.maternity) return null;
    var list = byPlayer(save)[p.id];
    if (!list) return null;
    date = date || today(save);
    for (var i = list.length - 1; i >= 0; i--) {
      var e = list[i], st = stageOn(e, date);
      if (!st) continue;
      var out = st === 'leave' || st === 'recovery';
      var o = { stage: st, label: STAGES[st], out: out, event: e, returnDate: e.leave ? e.leave.end : null, ready: e.ready,
        daysLeft: out ? D().Season.daysBetween(date, e.leave.end) : null, restriction: null };
      if (st === 'returning') {
        var f = Math.max(0, Math.min(1, D().Season.daysBetween(e.leave.end, date) / CONFIG.returnDays));
        o.restriction = CONFIG.returnMinutes[0] + (CONFIG.returnMinutes[1] - CONFIG.returnMinutes[0]) * f;
        o.energyCap = Math.round(CONFIG.returnEnergy + (100 - CONFIG.returnEnergy) * f);
      }
      return o;
    }
    return null;
  }
  /** Unavailable for games (Maternity Leave or Postpartum Recovery). */
  function isOut(save, p, date) { var s = status(save, p, date); return !!(s && s.out); }
  /** The most minutes the staff should plan for a returning player (null: no restriction). */
  function minutesCap(save, p, game, date) { var s = status(save, p, date); return s && s.restriction != null ? Math.round(game * s.restriction) : null; }

  /** Share (0..1) of a paycheck paid on `date` (salary protection during the leave). */
  function payShare(save, pid, date) {
    if (!save.maternity) return 1;
    var s = status(save, { id: pid }, date);
    return s && s.out ? Math.max(0, Math.min(1, (s.event.terms.protection == null ? 100 : s.event.terms.protection) / 100)) : 1;
  }
  /** Her cap hit leaves the cap payroll today (relief on, unavailable). */
  function capRelief(save, pid, date) {
    if (!save.maternity) return false;
    var s = status(save, { id: pid }, date);
    return !!(s && s.out && s.event.terms.relief);
  }
  /** Players on this roster who are on leave and qualify their team for a temporary replacement. */
  function replacementIds(save, teamId, date) {
    if (!save.maternity) return [];
    return (save.players || []).filter(function (p) {
      if (p.teamId !== teamId) return false;
      var s = status(save, p, date);
      return s && s.out && s.event.terms.replacements;
    }).map(function (p) { return p.id; });
  }
  /** Everyone on a team with a maternity status today -> [{ player, status }] (leave first). */
  function teamStatuses(save, teamId, date) {
    var order = { leave: 0, recovery: 1, expecting: 2, returning: 3 };
    return (save.players || []).filter(function (p) { return p.teamId === teamId; })
      .map(function (p) { return { player: p, status: status(save, p, date) }; })
      .filter(function (x) { return x.status; })
      .sort(function (a, b) { return order[a.status.stage] - order[b.status.stage] || (a.player.id < b.player.id ? -1 : 1); });
  }

  /* --- events ------------------------------------------------------------------- */

  function ageOn(p, date) { return p && p.birthDate ? D().Season.ageOn(p.birthDate, date) : null; }
  function eligible(save, p, date) {
    if (!p || p.gender !== 'F' || p.retired) return false;
    var a = ageOn(p, date);
    if (a == null || a < CONFIG.ageMin || a > CONFIG.ageMax) return false;
    var list = byPlayer(save)[p.id] || [];
    if (list.length >= CONFIG.maxEvents) return false;
    var last = list[list.length - 1];
    return !last || cmp(date, add(last.ready, CONFIG.cooldownDays)) >= 0;
  }
  function between(rng, lo, hi) { return lo + Math.floor(rng.next() * (hi - lo + 1)); }

  function create(save, p, date, R) {
    var seed = D().R.seedOf(save) || 'maternity', rng = D().R.rng('maternity-ev:' + seed + ':' + p.id + ':' + date);
    var birth = add(date, between(rng, CONFIG.birthAfter[0], CONFIG.birthAfter[1]));
    var L = between(rng, R.lifeLeaveMin, R.lifeLeaveMax), Rc = between(rng, R.lifeRecoveryMin, Math.min(R.lifeRecoveryMax, L));
    var pre = between(rng, CONFIG.preBirth[0], CONFIG.preBirth[1]);
    var leave = null, ready = birth;
    if (R.lifeMaternityLeave === 'on') {
      pre = Math.max(0, Math.min(pre, L - Rc, D().Season.daysBetween(date, birth)));
      var start = add(birth, -pre), end = add(start, L);
      leave = { start: start, end: end, recovery: add(end, -Rc) };
      ready = add(end, CONFIG.returnDays);
    }
    var e = { id: 'mat-' + p.id + '-' + date, playerId: p.id, teamId: p.teamId || null, announced: date, birth: birth,
      n: (byPlayer(save)[p.id] || []).length + 1, leave: leave, ready: ready,
      terms: { protection: R.lifeSalaryProtection, replacements: R.lifeReplacements === 'on', relief: R.lifeCapRelief === 'on' },
      born: false, news: {} };
    ensure(save).events.push(e);
    return e;
  }

  /**
   * One calendar day: stage changes of running events (births, news, the return
   * conditioning), then the day's new events. Once per date. -> { date, created: [Event] }
   */
  function process(save, date) {
    var out = { date: date, created: [] };
    if (!save || !save.calendar || !date) return out;
    var m = save.maternity;
    if (m && m.last && cmp(date, m.last) <= 0) return out;
    var R = rules(save), on = R.lifePregnancy === 'on' && R.lifePregnancyRate > 0;
    if (!m && !on) return out;                       // never used: no store
    m = ensure(save);
    m.last = date;
    m.events.forEach(function (e) { advance(save, e, date); });
    if (!on) return out;
    var q = D().Rules.daily(R.lifePregnancyRate / 100);
    var seed = D().R.seedOf(save) || 'maternity', rng = D().R.rng('maternity:' + seed + ':' + date);
    [].concat(save.players || [], save.freeAgents || []).filter(function (p) { return p.gender === 'F'; })
      .sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; })
      .forEach(function (p) {
        if (!eligible(save, p, date)) return;
        if (rng.next() >= q) return;
        var e = create(save, p, date, R);
        out.created.push(e);
        announce(save, e, p);
      });
    return out;
  }

  /* --- Commissioner Mode (scripts/commissioner.js) ------------------------------------- */

  /** A pregnancy announced today for a woman on a roster or in free agency with no event running (age and cooldown aside). */
  function trigger(save, p, date) {
    date = date || today(save);
    if (!p || p.gender !== 'F' || p.retired) return { ok: false, error: 'Only active women players can announce a pregnancy.' };
    if (status(save, p, date)) return { ok: false, error: 'A pregnancy is already in progress.' };
    var m = ensure(save), e = create(save, p, date, rules(save));
    if (!m.last) m.last = date;            // today is processed: the timeline starts tomorrow
    announce(save, e, p);
    return { ok: true, event: e };
  }
  /** Maternity leave starts today for an expecting player (the cleared date stays). */
  function startLeave(save, p, date) {
    date = date || today(save);
    var s = status(save, p, date);
    if (!s || s.stage !== 'expecting' || !s.event.leave) return { ok: false, error: s && s.stage === 'expecting' ? 'Maternity Leave is off in this league.' : 'Only an expecting player can begin leave.' };
    var e = s.event;
    e.leave.start = date;
    e.news.leave = true;
    leaveNews(save, e, p);
    return { ok: true, event: e };
  }
  /** Cleared to return today (Returning to Competition follows as usual). */
  function endLeave(save, p, date) {
    date = date || today(save);
    var s = status(save, p, date);
    if (!s || !s.out) return { ok: false, error: 'Not on leave.' };
    var e = s.event;
    if (!e.born) return { ok: false, error: 'The birth hasn’t happened yet (expected ' + D().Season.formatDate(e.birth) + ').' };
    e.leave.end = date;
    if (cmp(e.leave.recovery, date) > 0) e.leave.recovery = date;
    e.ready = add(date, CONFIG.returnDays);
    e.news.cleared = true;
    clearedNews(save, e, p);
    return { ok: true, event: e };
  }

  function findPlayer(save, id) {
    return (save.players || []).filter(function (p) { return p.id === id; })[0] || (save.freeAgents || []).filter(function (p) { return p.id === id; })[0] ||
      (save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0] || null;
  }
  function advance(save, e, date) {
    if (e.cancelled) return;
    if (cmp(date, e.ready) >= 0 && e.born && (!e.leave || e.news.cleared)) return;
    var p = findPlayer(save, e.playerId);
    if (!e.born && cmp(date, e.birth) >= 0) {
      e.born = true;
      var F = D().Family();
      if (F && F.recordBirth) F.recordBirth(save, e.playerId, e.birth);
    }
    if (!e.leave || !p) return;
    if (!e.news.leave && cmp(date, e.leave.start) >= 0) { e.news.leave = true; leaveNews(save, e, p); }
    if (!e.news.cleared && cmp(date, e.leave.end) >= 0) { e.news.cleared = true; clearedNews(save, e, p); }
    // Returning to Competition: energy rises back through the window (the nightly recovery does the rest)
    var s = status(save, p, date);
    if (s && s.stage === 'returning' && p.condition && typeof p.condition.energy === 'number' && p.condition.energy > s.energyCap) p.condition.energy = s.energyCap;
  }

  /* --- news ------------------------------------------------------------------------ */

  function full(p) { return D().Identity.fullName(p); }
  function team(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function role(p) { var x = p && p.position; return x === 'PG' || x === 'SG' ? 'guard' : x === 'SF' || x === 'PF' ? 'forward' : x === 'C' ? 'center' : 'player'; }
  function who(save, p) {
    var t = p.teamId ? team(save, p.teamId) : null;
    return t ? t.fullName + ' ' + role(p) + ' ' + full(p) : 'Free agent ' + full(p);
  }
  function importance(save, p) { return p.teamId && p.teamId === save.userTeamId ? 3 : p.teamId ? 2 : 1; }
  function story(save, key, s, date) { var NE = D().NE(); return NE && NE.story && save.news ? NE.story(save, key, s, { date: date }) : null; }
  // "March 2032"
  function month(d) { var x = D().Season.parseDate(d); return x ? D().Season.MONTHS[x.month - 1] + ' ' + x.year : '—'; }
  function seasonEnd(save) {
    var Y = save.calendar.seasonYear, s = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    return s && s.games && s.games.length ? s.games.reduce(function (a, g) { return !a || g.date > a ? g.date : a; }, null) : null;
  }
  function seasonStart(save, Y) {
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    return s && s.games && s.games.length ? s.games.reduce(function (a, g) { return !a || g.date < a ? g.date : a; }, null) : null;
  }

  function announce(save, e, p) {
    var nth = ORD[e.n - 1] || 'next';
    story(save, 'maternity-announce:' + e.id, { category: 'personal', importance: importance(save, p), teamIds: p.teamId ? [p.teamId] : [], playerIds: [p.id],
      headline: who(save, p) + ' announces she is expecting her ' + nth + ' child.',
      body: e.leave ? 'Congratulations to ' + full(p) + '. She remains available for now; updates on her availability will follow.'
        : 'Congratulations to ' + full(p) + '.' }, e.announced);
  }
  function leaveNews(save, e, p) {
    var end = seasonEnd(save), rest = end && cmp(e.leave.end, end) > 0 && save.calendar.phase !== 'offseason';
    story(save, 'maternity-leave:' + e.id, { category: 'personal', importance: importance(save, p), teamIds: p.teamId ? [p.teamId] : [], playerIds: [p.id],
      headline: full(p) + ' will take maternity leave and is expected to ' + (rest ? 'miss the remainder of the season.' : 'return around ' + month(e.leave.end) + '.'),
      body: full(p) + ' begins maternity leave' + (p.teamId ? ' from the ' + team(save, p.teamId).fullName : '') + '. Her expected return is around ' + month(e.leave.end) + '.' }, e.leave.start);
  }
  function clearedNews(save, e, p) {
    story(save, 'maternity-cleared:' + e.id, { category: 'personal', importance: importance(save, p), teamIds: p.teamId ? [p.teamId] : [], playerIds: [p.id],
      headline: full(p) + ' has been cleared to return to basketball activities.',
      body: full(p) + ' is back from maternity leave and will work her way back to full game conditioning.' }, e.leave.end);
  }
  /** After a recorded game: a player's first game since her leave (lines: [away, home] box lines). */
  function afterGame(save, g, lines) {
    if (!save.maternity || !g || g.phase === 'preseason' || !lines) return;
    lines.forEach(function (arr) {
      arr.forEach(function (l) {
        if (!(l.mp > 0)) return;
        var list = byPlayer(save)[l.playerId];
        if (!list) return;
        list.forEach(function (e) {
          if (!e.leave || e.news.returned || cmp(g.date, e.leave.end) < 0) return;
          e.news.returned = true;
          var p = findPlayer(save, e.playerId);
          if (!p) return;
          var start = seasonStart(save, g.seasonYear || save.calendar.seasonYear), debut = start && cmp(e.leave.start, start) < 0;
          story(save, 'maternity-return:' + e.id, { category: 'personal', importance: importance(save, p), teamIds: [g.awayId, g.homeId], playerIds: [p.id], gameId: g.id,
            headline: full(p) + (debut ? ' makes her season debut following maternity leave.' : ' returns to action following maternity leave.'),
            body: full(p) + ' played ' + Math.round(l.mp) + ' minutes in her first game since her leave.' }, g.date);
        });
      });
    });
  }
  /** A hardship 10-day deal signed while a teammate is on leave: a temporary replacement. */
  function replacementSigned(save, teamId, p, contractId, date) {
    var ids = replacementIds(save, teamId, date).filter(function (id) { return id !== p.id; });
    if (!ids.length || !p) return null;
    var t = team(save, teamId), lead = byPlayer(save)[ids[0]].slice(-1)[0];
    var names = ids.map(function (id) { var x = findPlayer(save, id); return x ? full(x) : 'a teammate'; });
    var list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
    // one story per leave and team (later 10-day deals for the same leave are in the transaction log)
    return story(save, 'maternity-replacement:' + lead.id + ':' + teamId, { category: 'signing', importance: teamId === save.userTeamId ? 3 : 1, teamIds: [teamId], playerIds: [p.id].concat(ids),
      headline: 'The ' + (t ? t.fullName : 'team') + ' sign ' + full(p) + ' to a temporary replacement contract.',
      body: full(p) + ' joins on a hardship 10-day contract while ' + list + (ids.length > 1 ? ' are' : ' is') + ' on maternity leave.' }, date);
  }

  /** Long-run expectation: events per year among n eligible players at the current rate. */
  function expectedPerYear(save, n) { var R = rules(save); return R.lifePregnancy === 'on' ? n * R.lifePregnancyRate / 100 : 0; }
  function eligibleCount(save, date) {
    date = date || today(save);
    return [].concat(save.players || [], save.freeAgents || []).filter(function (p) { return eligible(save, p, date); }).length;
  }

  return { VERSION: VERSION, CONFIG: CONFIG, STAGES: STAGES, ensure: ensure, isValid: isValid, events: events, eventsOf: eventsOf,
    status: status, isOut: isOut, minutesCap: minutesCap, payShare: payShare, capRelief: capRelief, replacementIds: replacementIds,
    teamStatuses: teamStatuses, eligible: eligible, process: process, afterGame: afterGame, replacementSigned: replacementSigned,
    expectedPerYear: expectedPerYear, eligibleCount: eligibleCount, trigger: trigger, startLeave: startLeave, endLeave: endLeave };
});
