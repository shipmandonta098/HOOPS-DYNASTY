/* ==========================================================================
   HOOPS DYNASTY — injuries
   Players get hurt in two places:
     · in games: the engine (version 14) decides who goes down and with what
       (P.v14 in game-engine.js, its own random stream); HDGameSim.finish then
       calls fromGame() to turn each 'injury' event into an injury here;
     · in practice: practiceDay() rolls, on a date a team has no game during
       the preseason, regular season and playoffs, for practice injuries and
       illness (seeded per dynasty, date and team: game results are untouched).
   An injury lasts a number of calendar days rolled from its type (seeded per
   game or date and player); heal() clears it on its return date.
     player.injury = { id, code, side ('L'|'R'|null), source ('game'|'practice'|'commissioner'),
                       date, returnDate, days, gameId?, seasonEnding }
     player.injuryHistory = [ same, newest last ]          (last HISTORY kept)
   An injured player is unavailable until returnDate: the game snapshot leaves
   him out (gameRoster) and an injured starter is replaced for that game only.
   isOut / gameRoster also leave out players on maternity leave
   (scripts/maternity.js) and suspended players (scripts/suspensions.js):
   neither is an injury or has an injury record, and neither ever fills in.
   Rates follow published NBA injury data (see CONFIG); checked by
   tools/validate-injuries.js.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./random.js') : root.HDRandom, node ? require('./season.js') : root.HDSeason);
  if (node) module.exports = api;
  else root.HDInjuries = api;
})(typeof self !== 'undefined' ? self : this, function (R, Season) {
  'use strict';

  /* Injury types. text: how it reads after "with" ({s} = left / right); days: [min, median, max]
     calendar days out; game / practice: relative frequency in each setting (illness only off the
     court). Severe types (torn ACL / Achilles) always outlast the season. Body-part shares follow
     NBA injury and illness incidence (ankle, knee, groin/hip/thigh, illness the most common). */
  var CATALOG = {
    'ankle-sprain':      { text: 'a {s} ankle sprain',         part: 'ankle',    sided: true,  days: [1, 8, 60],     game: 3.0, practice: 1.0 },
    'knee-soreness':     { text: '{s} knee soreness',          part: 'knee',     sided: true,  days: [1, 3, 10],     game: 0.9, practice: 0.6 },
    'knee-sprain':       { text: 'a {s} knee sprain',          part: 'knee',     sided: true,  days: [7, 24, 70],    game: 0.6, practice: 0.2 },
    'patellar-tendinitis': { text: '{s} patellar tendinitis',  part: 'knee',     sided: true,  days: [2, 6, 21],     game: 0.3, practice: 0.4 },
    'torn-meniscus':     { text: 'a torn {s} meniscus',        part: 'knee',     sided: true,  days: [28, 45, 90],   game: 0.1, practice: 0.05 },
    'torn-acl':          { text: 'a torn {s} ACL',             part: 'knee',     sided: true,  days: [240, 300, 380], game: 0.05, practice: 0.02, severe: true },
    'hamstring-strain':  { text: 'a {s} hamstring strain',     part: 'thigh',    sided: true,  days: [3, 14, 60],    game: 0.9, practice: 0.5 },
    'groin-strain':      { text: 'a {s} groin strain',         part: 'groin',    sided: true,  days: [3, 11, 45],     game: 0.6, practice: 0.3 },
    'hip-flexor-strain': { text: 'a {s} hip flexor strain',    part: 'hip',      sided: true,  days: [2, 8, 30],     game: 0.4, practice: 0.2 },
    'quad-contusion':    { text: 'a {s} quad contusion',       part: 'thigh',    sided: true,  days: [1, 3, 10],     game: 0.4, practice: 0.1 },
    'calf-strain':       { text: 'a {s} calf strain',          part: 'calf',     sided: true,  days: [4, 16, 60],    game: 0.5, practice: 0.3 },
    'achilles-soreness': { text: '{s} Achilles soreness',      part: 'achilles', sided: true,  days: [2, 6, 25],     game: 0.3, practice: 0.3 },
    'torn-achilles':     { text: 'a torn {s} Achilles',        part: 'achilles', sided: true,  days: [270, 330, 400], game: 0.035, practice: 0.01, severe: true },
    'foot-sprain':       { text: 'a {s} foot sprain',          part: 'foot',     sided: true,  days: [3, 12, 60],    game: 0.4, practice: 0.2 },
    'plantar-fasciitis': { text: '{s} plantar fasciitis',      part: 'foot',     sided: true,  days: [5, 14, 45],    game: 0.2, practice: 0.3 },
    'foot-fracture':     { text: 'a {s} foot fracture',        part: 'foot',     sided: true,  days: [40, 60, 120],  game: 0.07, practice: 0.05 },
    'back-spasms':       { text: 'back spasms',                part: 'back',     sided: false, days: [1, 4, 15],     game: 0.7, practice: 0.6 },
    'lower-back-strain': { text: 'a lower back strain',        part: 'back',     sided: false, days: [3, 10, 40],     game: 0.4, practice: 0.3 },
    'concussion':        { text: 'a concussion',               part: 'head',     sided: false, days: [4, 9, 30],     game: 0.35, practice: 0.05 },
    'nasal-fracture':    { text: 'a nasal fracture',           part: 'face',     sided: false, days: [1, 5, 14],     game: 0.1, practice: 0 },
    'wrist-sprain':      { text: 'a {s} wrist sprain',         part: 'wrist',    sided: true,  days: [1, 6, 21],     game: 0.4, practice: 0.1 },
    'finger-sprain':     { text: 'a {s} finger sprain',        part: 'hand',     sided: true,  days: [1, 3, 12],     game: 0.5, practice: 0.2 },
    'hand-fracture':     { text: 'a {s} hand fracture',        part: 'hand',     sided: true,  days: [25, 40, 60],   game: 0.1, practice: 0.03 },
    'shoulder-sprain':   { text: 'a {s} shoulder sprain',      part: 'shoulder', sided: true,  days: [3, 12, 50],    game: 0.35, practice: 0.1 },
    'illness':           { text: 'an illness',                 part: 'illness',  sided: false, days: [1, 2, 7],      game: 0,    practice: 2.4 }
  };

  var CONFIG = {
    HISTORY: 20,
    DAY_TO_DAY: 3,                 // out this many days or fewer: day-to-day
    // Practice and off-court: per healthy rostered player, per day without a game. NBA time-loss
    // injury and illness incidence is ~17.8 per 1,000 player-games, ~14 of them from games;
    // the rest (~4, about 3–4 per team-season) are spread over a team's off days here
    // (training camp, the season, the playoffs).
    practiceRate: 0.0011,
    practicePhases: { preseason: true, 'regular-season': true, playoffs: true },
    // risk: fatigue, durability (falls with age), age
    risk: { energyFrom: 70, energyPer: 40, durabilityMid: 78, durabilitySpan: 22, ageFrom: 30, agePer: 0.04 }
  };

  function codes() { return Object.keys(CATALOG); }
  function side(s) { return s === 'L' ? 'left' : s === 'R' ? 'right' : ''; }
  /** "a right ankle sprain", "a torn left ACL", "an illness" */
  function describe(code, s) {
    var c = CATALOG[code];
    if (!c) return 'an injury';
    return c.text.replace('{s} ', side(s) ? side(s) + ' ' : '').replace('{s}', side(s));
  }
  /** "right ankle sprain", "torn left ACL" (no article) */
  function name(code, s) { return describe(code, s).replace(/^(a|an) /, ''); }

  function risk(p) {
    var K = CONFIG.risk, c = p.condition || {}, e = typeof c.energy === 'number' ? c.energy : 100;
    var dur = p.attributes && typeof p.attributes.durability === 'number' ? p.attributes.durability : K.durabilityMid;
    return (1 + Math.max(0, K.energyFrom - e) / K.energyPer) * Math.exp((K.durabilityMid - dur) / K.durabilitySpan) * (1 + Math.max(0, (p.age || 25) - K.ageFrom) * K.agePer);
  }

  // Days out: log-normal around the median, inside [min, max]
  function rollDays(code, rng) {
    var d = CATALOG[code].days, u1 = Math.max(1e-9, rng.next()), u2 = rng.next();
    var z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    var lo = Math.log(d[0]), mid = Math.log(d[1]), hi = Math.log(d[2]);
    var x = mid + z * (z < 0 ? (mid - lo) / 2 : (hi - mid) / 2);
    return Math.max(d[0], Math.min(d[2], Math.round(Math.exp(x))));
  }
  function pickCode(rng, setting) {
    var list = codes().filter(function (k) { return CATALOG[k][setting] > 0; });
    var tot = list.reduce(function (a, k) { return a + CATALOG[k][setting]; }, 0), r = rng.next() * tot;
    for (var i = 0; i < list.length; i++) { r -= CATALOG[list[i]][setting]; if (r <= 0) return list[i]; }
    return list[list.length - 1];
  }

  function seedOf(save) { return R.seedOf(save); }
  function team(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }

  /** The last day of the season in progress (the last scheduled game, or an estimate before the postseason exists). */
  function seasonEnd(save) {
    var Y = save.calendar.seasonYear, s = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    if (!s) return null;
    var last = s.games.reduce(function (a, g) { return !a || g.date > a ? g.date : a; }, null);
    var cal = s.calendar || {};
    var est = cal.playoffStart ? Season.addDays(cal.playoffStart, 62) : last;
    return last && est && last > est ? last : est || last;
  }

  /** Status on a date -> null (healthy) or { out, dayToDay, seasonEnding, daysLeft, text, label } */
  function status(save, p, date) {
    var inj = p && p.injury;
    date = date || save.calendar.currentDate;
    if (!inj || !inj.returnDate || inj.returnDate <= date) return null;
    var left = Season.daysBetween ? Season.daysBetween(date, inj.returnDate) : Math.round((Date.parse(inj.returnDate) - Date.parse(date)) / 864e5);
    var end = seasonEnd(save);
    var seasonEnding = !!(inj.seasonEnding || (end && inj.returnDate > end && save.calendar.phase !== 'offseason'));
    var est = seasonEnding ? 'out for the season' : left <= CONFIG.DAY_TO_DAY ? 'day-to-day' : estimate(left);
    return { out: true, dayToDay: left <= CONFIG.DAY_TO_DAY && !seasonEnding, seasonEnding: seasonEnding, daysLeft: left,
      text: describe(inj.code, inj.side), label: est, code: inj.code, side: inj.side, returnDate: inj.returnDate };
  }
  // "out about a week", "out 2–3 weeks", "out 2–3 months"
  function estimate(days) {
    if (days <= 9) return 'out about a week';
    var unit = days <= 60 ? 7 : 30, lo = Math.max(1, Math.floor(days / unit)), hi = Math.ceil(days / unit);
    if (hi <= lo) hi = lo + 1;
    return 'out ' + lo + '–' + hi + (unit === 7 ? ' weeks' : ' months');
  }
  // Maternity leave (scripts/maternity.js) also keeps a player out of games, but it is not an injury:
  // status() and the injury report never show it.
  function maternity() { return typeof module === 'object' && module.exports ? require('./maternity.js') : (typeof self !== 'undefined' ? self.HDMaternity : null); }
  function onLeave(save, p, date) { var M = save && save.maternity ? maternity() : null; return !!(M && M.isOut(save, p, date)); }
  function suspensions() { return typeof module === 'object' && module.exports ? require('./suspensions.js') : (typeof self !== 'undefined' ? self.HDSuspensions : null); }
  function suspended(save, p) { var S = save && save.suspensions ? suspensions() : null; return !!(S && S.isOut(save, p)); }
  function isOut(save, p, date) { return !!status(save, p, date) || onLeave(save, p, date) || suspended(save, p); }

  /* --- creating injuries ------------------------------------------------------------- */

  // team operations (scripts/team-ops.js): the Head Trainer and medical budget scale practice risk and days out
  function teamOps() { return typeof module === 'object' && module.exports ? require('./team-ops.js') : (typeof self !== 'undefined' ? self.HDTeamOps : null); }
  function daysFor(save, p, code, days) {
    var T = teamOps();
    if (!T || !save.teamOps || CATALOG[code].severe) return days;
    return Math.max(1, Math.round(days * T.recoveryFactor(save, p.teamId)));
  }
  function newsEvents() { return typeof module === 'object' && module.exports ? require('./news-events.js') : (typeof self !== 'undefined' ? self.HDNewsEvents : null); }

  function add(save, p, inj) {
    var end = seasonEnd(save);
    inj.returnDate = Season.addDays(inj.date, inj.days);
    inj.seasonEnding = !!(CATALOG[inj.code].severe || (end && inj.returnDate > end));
    p.injury = inj;
    p.injuryHistory = (p.injuryHistory || []).concat([Object.assign({}, inj)]).slice(-CONFIG.HISTORY);
    // News Feed: significant injuries only (scripts/news-events.js decides and writes the report)
    var NE = newsEvents();
    if (NE && save.news) NE.injury(save, p, inj);
    return inj;
  }

  /** Injuries from a finished game's 'injury' events (engine v14). Idempotent per game. */
  function fromGame(save, game, events) {
    var out = [];
    (events || []).forEach(function (e) {
      if (e.t !== 'injury' || !CATALOG[e.k]) return;
      var tm = game.teams ? game.teams[e.tm] : null;
      var playerId = e.pid || (tm && tm.players && tm.players[+String(e.p1).split(':')[1]] ? tm.players[+String(e.p1).split(':')[1]].id : null);
      var p = (save.players || []).filter(function (x) { return x.id === playerId; })[0];
      if (!p) return;
      var id = 'inj:' + game.id + ':' + p.id;
      if (p.injury && p.injury.id === id) return;
      if ((p.injuryHistory || []).some(function (h) { return h.id === id; })) return;
      var rng = R.rng(id + ':' + seedOf(save));
      out.push(add(save, p, { id: id, code: e.k, side: e.v2 || null, source: 'game', date: game.date, days: daysFor(save, p, e.k, rollDays(e.k, rng)), gameId: game.id }));
    });
    return out;
  }

  /** Practice injuries and illness for every team without a game on this date (once per date). */
  function practiceDay(save, date, teamsPlaying) {
    if (!CONFIG.practicePhases[save.calendar.phase]) return [];
    var st = save.injuryLog || (save.injuryLog = {});
    if (st.practice && st.practice >= date) return [];
    st.practice = date;
    var playing = teamsPlaying || {}, out = [], T = teamOps();
    (save.teams || []).forEach(function (t) {
      if (playing[t.id]) return;
      var med = T && save.teamOps ? T.injuryRisk(save, t.id) : 1;
      var rng = R.rng('inj-practice:' + seedOf(save) + ':' + date + ':' + t.id);
      save.players.filter(function (p) { return p.teamId === t.id; }).sort(function (a, b) { return a.id < b.id ? -1 : 1; }).forEach(function (p) {
        var roll = rng.next();
        if (isOut(save, p, date) || roll >= CONFIG.practiceRate * risk(p) * med) return;
        var code = pickCode(rng, 'practice'), s = CATALOG[code].sided ? (rng.next() < 0.5 ? 'L' : 'R') : null;
        out.push(add(save, p, { id: 'inj:' + date + ':' + p.id, code: code, side: s, source: 'practice', date: date, days: daysFor(save, p, code, rollDays(code, rng)) }));
      });
    });
    return out;
  }

  /** Clear injuries whose return date has come (keeps them in the history). */
  function heal(save, date) {
    var healed = [];
    (save.players || []).forEach(function (p) {
      if (p.injury && p.injury.returnDate && p.injury.returnDate <= date) {
        var NE = newsEvents();
        if (NE && save.news) NE.recovered(save, p, p.injury, date);      // "returns after missing N games"
        healed.push(p.injury); delete p.injury;
      }
    });
    return healed;
  }

  /**
   * Who can play a game: healthy players (if fewer than five, the closest to returning
   * fill in) and five starters (an injured starter's spot goes to the best healthy
   * player at that position, for this game only).
   */
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  function gameRoster(save, teamId, date) {
    date = date || save.calendar.currentDate;
    var all = save.players.filter(function (p) { return p.teamId === teamId; });
    var healthy = all.filter(function (p) { return !isOut(save, p, date); });
    if (healthy.length < 5) {
      // the closest to returning from injury fill in; a player on maternity leave or suspended never does
      var hurt = all.filter(function (p) { return healthy.indexOf(p) === -1 && p.injury && !onLeave(save, p, date) && !suspended(save, p); }).sort(function (a, b) { return a.injury.returnDate < b.injury.returnDate ? -1 : 1; });
      healthy = healthy.concat(hurt.slice(0, 5 - healthy.length));
    }
    var ids = {}; healthy.forEach(function (p) { ids[p.id] = p; });
    var lu = (save.lineups || {})[teamId] || {}, used = {}, starters = {}, changed = [];
    POSITIONS.forEach(function (k) { if (lu[k] && ids[lu[k]]) { starters[k] = lu[k]; used[lu[k]] = 1; } });
    POSITIONS.forEach(function (k) {
      if (starters[k]) return;
      var pool = healthy.filter(function (p) { return !used[p.id]; });
      var pick = pool.filter(function (p) { return p.position === k; }).sort(function (a, b) { return b.overall - a.overall || (a.id < b.id ? -1 : 1); })[0]
        || pool.sort(function (a, b) { return b.overall - a.overall || (a.id < b.id ? -1 : 1); })[0];
      if (pick) { starters[k] = pick.id; used[pick.id] = 1; if (lu[k]) changed.push(k); }
    });
    return { players: healthy, out: all.filter(function (p) { return !ids[p.id]; }), starters: starters, changed: changed };
  }

  function isValid(p) {
    var i = p.injury;
    if (i !== undefined && !(i && typeof i === 'object' && typeof i.code === 'string' && typeof i.returnDate === 'string')) return false;
    return p.injuryHistory === undefined || Array.isArray(p.injuryHistory);
  }

  return { CATALOG: CATALOG, CONFIG: CONFIG, codes: codes, describe: describe, name: name, risk: risk, rollDays: rollDays, pickCode: pickCode,
    seasonEnd: seasonEnd, status: status, estimate: estimate, isOut: isOut, fromGame: fromGame, practiceDay: practiceDay, heal: heal, add: add,
    gameRoster: gameRoster, isValid: isValid };
});
