/* ==========================================================================
   HOOPS DYNASTY — All-Star Weekend
   Friday:   Rising Stars Challenge (Rookies vs. Sophomores)  — engine game
   Saturday: Skills Challenge · 3-Point Contest · Slam Dunk Contest
   Sunday:   All-Star Game (East vs. West)                     — engine game

   Rosters are chosen from this season's stats (when there are any) and
   ratings, then frozen. Games use the one game engine with exhibition
   settings (faster pace, lighter defense, no foul-outs); contests are
   simulated from the relevant ratings and tendencies. Nothing here counts
   toward career stats, standings or records.

   save.allStar = { version, seasons: { Y: { host, rosters, results: { key: result } } } }

   Host city (scripts/all-star-rules.js chooseHost): chosen when the season's
   schedule is generated (assignHost, called by HDSchedule.generateSeason),
   stored as host = { teamId, city, arena, mode, fallback?, chosenOn } and
   announced once in the news. Records made before host cities have none ("—").
   The event days come from the season's stored calendar (HDSchedule.keyDates):
   the weekend's internal day keys stay friday / saturday / sunday (Rising
   Stars / competitions / All-Star Game) whatever weekday they fall on.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? { engine: require('./game-engine.js'), log: require('./game-log.js'), schedule: require('./schedule.js'), season: require('./season.js'), news: require('./news.js'), rules: require('./all-star-rules.js') }
      : { engine: root.HDEngine, log: root.HDGameLog, schedule: root.HDSchedule, season: root.HDSeason, news: root.HDNews, rules: root.HDAllStarRules };
  });
  if (node) module.exports = api;
  else root.HDAllStar = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var EVENTS = [
    { key: 'rising', kind: 'game', day: 'friday', name: 'Rising Stars Challenge' },
    { key: 'skills', kind: 'contest', day: 'saturday', name: 'Skills Challenge' },
    { key: 'three', kind: 'contest', day: 'saturday', name: '3-Point Contest' },
    { key: 'dunk', kind: 'contest', day: 'saturday', name: 'Slam Dunk Contest' },
    { key: 'game', kind: 'game', day: 'sunday', name: 'All-Star Game' }
  ];
  // Exhibition feel: up-tempo, lighter defense, nobody fouls out
  var STYLE = {
    game: { coach: { pace: 122, off: 1.1, def: 0.9, tov: 0.8 }, rules: { foulLimit: 99, quarterMinutes: 12, foulRate: 0.35, intentionalFouls: false } },
    rising: { coach: { pace: 114, off: 1.06, def: 0.93, tov: 0.9 }, rules: { foulLimit: 99, quarterMinutes: 10, foulRate: 0.5, intentionalFouls: false } }
  };

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  // same rule as HDRandom.seedOf (this module keeps its own small generator)
  function seedOf(save) { return save.seed != null && save.seed !== '' ? String(save.seed) : save.id; }
  function rng(seed) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return function () { h = (h + 0x6D2B79F5) >>> 0; var t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function name(p) { return p.firstName + ' ' + p.lastName; }
  function a(p, k) { return p.attributes && typeof p.attributes[k] === 'number' ? p.attributes[k] : 50; }
  function tn(p, k) { return p.tendencies && typeof p.tendencies[k] === 'number' ? p.tendencies[k] : 50; }

  function store(save) {
    if (!save.allStar || typeof save.allStar.seasons !== 'object') save.allStar = { version: 1, seasons: {} };
    return save.allStar;
  }
  function seasonRec(save, Y) {
    var st = store(save);
    if (!st.seasons[Y]) st.seasons[Y] = { rosters: null, results: {} };
    return st.seasons[Y];
  }

  /* --- host city -------------------------------------------------------------------- */

  /** The season's host (null: none recorded). */
  function host(save, Y) {
    var st = save.allStar && save.allStar.seasons, rec = st && st[Y == null ? save.calendar.seasonYear : Y];
    return rec && rec.host ? rec.host : null;
  }
  function hostHistory(save) {
    var st = save.allStar && save.allStar.seasons, out = [];
    Object.keys(st || {}).forEach(function (y) { var h = st[y] && st[y].host; if (h) out.push({ seasonYear: Number(y), city: h.city, teamId: h.teamId }); });
    return out;
  }
  /**
   * Choose and announce the season's host (HDSchedule.generateSeason; Settings when only the host
   * rules changed). A host already chosen is kept unless the host rules now point elsewhere
   * (a regenerated preseason schedule keeps its host); `force` re-chooses.
   */
  function assignHost(save, Y, force) {
    var R = deps().rules, rules = save.league.rules, cur = host(save, Y), mode = R.normalize(rules).allStarHost;
    var pick = R.chooseHost(rules, save.teams, hostHistory(save).filter(function (h) { return h.seasonYear !== Y; }), seedOf(save), Y);
    if (!pick) return null;
    var keep = cur && !force && save.teams.some(function (t) { return t.id === cur.teamId; }) &&
      (mode === 'manual' ? cur.teamId === pick.teamId : cur.mode === mode);
    if (keep) return cur;
    pick.chosenOn = save.calendar.currentDate;
    seasonRec(save, Y).host = pick;
    var game = dates(save, Y), team = save.teams.filter(function (t) { return t.id === pick.teamId; })[0];
    if (deps().news && game) deps().news.record(save, { type: 'all-star-host', key: Y + ':' + pick.teamId, data: { seasonYear: Y, year: Number(game.sunday.slice(0, 4)), moved: cur && cur.city !== pick.city ? cur.city : null, city: pick.city, arena: pick.arena, teamId: pick.teamId, teamName: team ? team.fullName : null, game: game.sunday } });
    return pick;
  }

  /** Dates of the weekend (null when the league has no All-Star break). */
  function dates(save, Y) {
    var d = deps(), s = d.schedule.season(save, Y == null ? save.calendar.seasonYear : Y);
    if (!s || !s.calendar || !s.calendar.allStar) return null;
    var k = d.schedule.keyDates(s);
    return { friday: k.allStarFriday, saturday: k.allStarSaturday, sunday: k.allStarGame };
  }

  /** The weekend's events with their state. -> [{ key, kind, name, date, done, playable, result }] */
  function events(save, Y) {
    Y = Y == null ? save.calendar.seasonYear : Y;
    var dt = dates(save, Y);
    if (!dt) return [];
    var rec = store(save).seasons[Y], today = save.calendar.currentDate;
    return EVENTS.map(function (e) {
      var res = rec && rec.results[e.key];
      return { key: e.key, kind: e.kind, name: e.name, date: dt[e.day], done: !!res, result: res || null,
        playable: !res && dt[e.day] === today, inProgress: !res && e.kind === 'game' && !!deps().log.live(save, gameId(Y, e.key)) };
    });
  }
  function eventsOn(save, date) { return events(save, deps().schedule.seasonOfDate ? deps().schedule.seasonOfDate(date) : save.calendar.seasonYear).filter(function (e) { return e.date === date; }); }
  function gameId(Y, key) { return 'as' + Y + '-' + key; }

  /* --- selection ------------------------------------------------------------------ */

  // Season production (regular season so far) blended with the overall rating
  function score(save, p, Y) {
    var rows = save.careerStats && save.careerStats.players[p.id] ? save.careerStats.players[p.id].filter(function (r) { return r.seasonYear === Y && r.competition === 'regular'; }) : [];
    var g = 0, pts = 0, reb = 0, ast = 0, stl = 0, blk = 0;
    rows.forEach(function (r) { g += r.g; pts += r.pts; reb += (r.orb || 0) + (r.drb || 0); ast += r.ast; stl += r.stl; blk += r.blk; });
    var prod = g ? (pts + 0.6 * reb + 0.8 * ast + 1.2 * (stl + blk)) / g : 0;
    var w = Math.min(1, g / 30);                       // early in the season: mostly ratings
    var team = save.standings && save.standings[p.teamId], pct = team && team.wins + team.losses ? team.wins / (team.wins + team.losses) : 0.5;
    return (1 - w) * p.overall + w * (prod * 1.6 + p.overall * 0.45) + pct * 3;
  }
  var GUARD = { PG: 1, SG: 1 };
  // Injuries (scripts/injuries.js): a player out on the date sits it out; selection skips players out through the weekend
  function Inj() { return typeof module === 'object' && module.exports ? require('./injuries.js') : (typeof self !== 'undefined' ? self.HDInjuries : null); }
  function healthyOn(save, date) {
    var I = Inj();
    return function (p) { return !I || !date || !I.isOut(save, p, date); };
  }
  function pickConference(save, conf, Y) {
    var teams = {}; save.teams.forEach(function (t) { if (t.conference === conf) teams[t.id] = true; });
    var dt = dates(save, Y), ok = healthyOn(save, dt && dt.sunday);
    var pool = save.players.filter(function (p) { return teams[p.teamId] && ok(p); }).map(function (p) { return { p: p, s: score(save, p, Y) }; })
      .sort(function (x, y) { return y.s - x.s || x.p.id.localeCompare(y.p.id); });
    var guards = pool.filter(function (x) { return GUARD[x.p.position]; }), fronts = pool.filter(function (x) { return !GUARD[x.p.position]; });
    var starters = guards.slice(0, 2).concat(fronts.slice(0, 3));
    var rest = pool.filter(function (x) { return starters.indexOf(x) === -1; });
    var reserves = [];
    // at least two guards and three frontcourt players among the reserves
    rest.filter(function (x) { return GUARD[x.p.position]; }).slice(0, 2).forEach(function (x) { reserves.push(x); });
    rest.filter(function (x) { return !GUARD[x.p.position]; }).slice(0, 3).forEach(function (x) { reserves.push(x); });
    rest.forEach(function (x) { if (reserves.length < 7 && reserves.indexOf(x) === -1) reserves.push(x); });
    reserves.sort(function (x, y) { return y.s - x.s; });
    return starters.concat(reserves).map(function (x) { return x.p.id; });
  }
  function pickRising(save, Y) {
    var dt = dates(save, Y), ok = healthyOn(save, dt && dt.friday);
    var young = save.players.filter(function (p) { return p.teamId && Number.isInteger(p.experience) && p.experience <= 1 && ok(p); })
      .map(function (p) { return { p: p, s: score(save, p, Y) }; }).sort(function (x, y) { return y.s - x.s || x.p.id.localeCompare(y.p.id); });
    var rookies = young.filter(function (x) { return x.p.experience === 0; }).slice(0, 10);
    var sophs = young.filter(function (x) { return x.p.experience === 1; }).slice(0, 10);
    if (rookies.length >= 8 && sophs.length >= 8) return { format: 'rookies-sophomores', teams: [rookies, sophs].map(function (l) { return order(l.map(function (x) { return x.p; })); }) };
    // not enough of one class: the best young players, split evenly
    var best = save.players.filter(function (p) { return p.teamId && p.age <= 24 && ok(p); }).map(function (p) { return { p: p, s: score(save, p, Y) }; })
      .sort(function (x, y) { return y.s - x.s || x.p.id.localeCompare(y.p.id); }).slice(0, 20);
    var t1 = [], t2 = [];
    best.forEach(function (x, i) { ((i % 4 === 0 || i % 4 === 3) ? t1 : t2).push(x.p); });
    return { format: 'young-stars', teams: [order(t1), order(t2)] };
  }
  // starters: two guards and three frontcourt players when possible
  function order(list) {
    var g = list.filter(function (p) { return GUARD[p.position]; }), f = list.filter(function (p) { return !GUARD[p.position]; });
    var five = g.slice(0, 2).concat(f.slice(0, 3));
    list.forEach(function (p) { if (five.length < 5 && five.indexOf(p) === -1) five.push(p); });
    return five.concat(list.filter(function (p) { return five.indexOf(p) === -1; })).map(function (p) { return p.id; });
  }
  function pickContest(save, Y, key, n) {
    var f = {
      three: function (p) { return a(p, 'threePoint') * 0.8 + tn(p, 'threePoint') * 0.15 + tn(p, 'deepRange') * 0.05; },
      dunk: function (p) { return a(p, 'dunk') * 0.45 + a(p, 'vertical') * 0.35 + tn(p, 'flashyDunk') * 0.2; },
      skills: function (p) { return a(p, 'ballHandling') * 0.3 + a(p, 'pass') * 0.25 + a(p, 'speed') * 0.25 + a(p, 'threePoint') * 0.2; }
    }[key];
    var dt = dates(save, Y), ok = healthyOn(save, dt && dt.saturday);
    return save.players.filter(function (p) { return p.teamId && ok(p); }).map(function (p) { return { p: p, s: f(p) + p.overall * 0.1 }; })
      .sort(function (x, y) { return y.s - x.s || x.p.id.localeCompare(y.p.id); }).slice(0, n).map(function (x) { return x.p.id; });
  }

  /** Rosters and fields for the weekend (chosen once, then frozen). */
  function rosters(save, Y, opts) {
    Y = Y == null ? save.calendar.seasonYear : Y;
    var existing = store(save).seasons[Y];
    if (existing && existing.rosters) return existing.rosters;
    var rs = pickRising(save, Y);
    var out = {
      chosenOn: save.calendar.currentDate,
      east: pickConference(save, 'east', Y), west: pickConference(save, 'west', Y),
      rising: rs,
      three: pickContest(save, Y, 'three', 8), dunk: pickContest(save, Y, 'dunk', 4), skills: pickContest(save, Y, 'skills', 8)
    };
    if (opts && opts.peek) return out;                     // look without announcing
    seasonRec(save, Y).rosters = out;
    return out;
  }
  /** Announce (freeze) the rosters once the weekend is three weeks away. */
  function announceIfDue(save) {
    var dt = dates(save);
    if (!dt || deps().season.compareDates(save.calendar.currentDate, deps().season.addDays(dt.friday, -21)) < 0) return false;
    var rec = store(save).seasons[save.calendar.seasonYear];
    if (rec && rec.rosters) return false;
    rosters(save);
    return true;
  }
  function starLogo(color) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="' + color + '"/><path fill="#fff" d="M32 12l5.9 12 13.1 1.9-9.5 9.3 2.2 13.1L32 42.1 20.3 48.3l2.2-13.1L13 25.9 26.1 24z"/></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }
  function player(save, id) { return (save.players || []).filter(function (p) { return p.id === id; })[0] || (save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0] || null; }

  /* --- games -------------------------------------------------------------------- */

  var MIN = { 12: [27, 25, 24, 23, 22, 19, 18, 17, 17, 16, 16, 16], 10: [30, 28, 27, 26, 25, 22, 22, 20, 20, 20] };
  function teamsFor(save, Y, key) {
    var r = rosters(save, Y), dt = dates(save, Y), ok = healthyOn(save, dt && (key === 'game' ? dt.sunday : dt.friday));
    function mk(id, abbr, nm, ids, color) {
      var list = ids.map(function (x) { return player(save, x); }).filter(Boolean).filter(ok);   // hurt since the rosters were announced: sits out
      var raw = (MIN[list.length] || list.map(function (_, i) { return i < 5 ? 26 : 16; })).slice(0, list.length);
      var sum = raw.reduce(function (s, v) { return s + v; }, 0);
      return { id: id, abbr: abbr, name: nm, logo: starLogo(color), color: color, coach: STYLE[key].coach, players: list, minutes: raw.map(function (m) { return m * 240 / sum; }) };
    }
    if (key === 'game') return [mk('all-star-west', 'WEST', 'Western Conference All-Stars', r.west, '#2f6fd6'), mk('all-star-east', 'EAST', 'Eastern Conference All-Stars', r.east, '#d63a3a')];
    var labels = r.rising.format === 'rookies-sophomores' ? [['ROOK', 'Team Rookies'], ['SOPH', 'Team Sophomores']] : [['RSA', 'Rising Stars A'], ['RSB', 'Rising Stars B']];
    return [mk('rising-a', labels[0][0], labels[0][1], r.rising.teams[0], '#7b4dd6'), mk('rising-b', labels[1][0], labels[1][1], r.rising.teams[1], '#d68a2f')];
  }
  function identity(save, Y, key) {
    var t = teamsFor(save, Y, key);
    return t.map(function (x) { return { id: x.id, abbreviation: x.abbr, fullName: x.name, logo: x.logo, color: x.color }; });
  }
  function spec(save, Y, key) {
    var dt = dates(save, Y);
    return { id: gameId(Y, key), seasonYear: Y, phase: 'all-star', date: key === 'game' ? dt.sunday : dt.friday, seed: seedOf(save), rules: STYLE[key].rules, teams: teamsFor(save, Y, key) };
  }
  /** Engine state for an All-Star game (saved in-progress state, or a fresh tip). */
  function startGame(save, key) {
    var Y = save.calendar.seasonYear, ev = events(save, Y).filter(function (e) { return e.key === key; })[0];
    if (!ev || ev.kind !== 'game') throw new Error('Not an All-Star game');
    if (ev.done) throw new Error(ev.name + ' has already been played.');
    if (ev.date !== save.calendar.currentDate) throw new Error(ev.name + ' is played on ' + ev.date + '.');
    var live = deps().log.live(save, gameId(Y, key));
    if (live) return live;
    var E = deps().engine;
    return E.restore(E.snapshotCustom(spec(save, Y, key)));
  }
  function suspendGame(save, st) { deps().log.saveLive(save, st); }
  function finishGame(save, st) {
    var d = deps(), key = st.gameId.split('-').pop(), Y = st.seasonYear, rec = seasonRec(save, Y);
    if (rec.results[key]) return { recorded: false, reason: 'already-final' };
    if (!st.done) d.engine.run(st, 'end');
    var pack = d.log.pack(st, { manual: true });
    d.log.store(save, pack);
    var box = d.log.box(pack), win = st.score[0] > st.score[1] ? 0 : 1;
    var best = box[win].lines.filter(function (l) { return l.played; }).map(function (l) { return { l: l, v: l.pts + l.reb * 0.8 + l.ast + (l.stl + l.blk) * 1.2 }; })
      .sort(function (x, y) { return y.v - x.v; })[0];
    var mvp = best ? { playerId: best.l.playerId, line: best.l.pts + ' PTS, ' + best.l.reb + ' REB, ' + best.l.ast + ' AST' } : null;
    rec.results[key] = { kind: 'game', gameId: st.gameId, score: st.score.slice(), winner: box[win].name, mvp: mvp };
    if (mvp && d.news && player(save, mvp.playerId) && player(save, mvp.playerId).teamId) {
      d.news.record(save, { type: 'award', key: 'allstar:' + st.gameId + ':mvp', data: { playerId: mvp.playerId, award: (key === 'game' ? 'All-Star Game' : 'Rising Stars Challenge') + ' MVP (' + mvp.line + ')' } });
    }
    return { recorded: true, result: rec.results[key] };
  }

  /* --- contests ----------------------------------------------------------------- */
  // Each contest returns { kind: 'contest', rounds: [{ name, rows: [{ playerId, value, text }] }], feed: [{ text, round, playerId, value }], winnerId, unit }

  function threePoint(save, Y) {
    var r = rand(save, Y, 'three'), ids = rosters(save, Y).three, feed = [], rounds = [];
    function shoot(p, roundName) {
      var base = clamp(0.24 + (a(p, 'threePoint') - 50) * 0.012, 0.28, 0.74), total = 0, rackText = [];
      var moneyRack = Math.floor(r() * 5);
      for (var rack = 0; rack < 5; rack++) {
        var pts = 0, marks = '';
        for (var b = 0; b < 5; b++) {
          var money = rack === moneyRack || b === 4;
          var made = r() < base - (rack === 4 ? 0.03 : 0) + (b === 0 ? -0.02 : 0);
          if (made) pts += money ? 2 : 1;
          marks += made ? (money ? '●' : '○') : '·';
        }
        total += pts; rackText.push(marks);
        feed.push({ round: roundName, playerId: p.id, text: name(p) + ' — rack ' + (rack + 1) + (rack === moneyRack ? ' (money rack)' : '') + ': ' + marks + '  +' + pts + ' (' + total + ')', value: total });
        if (rack === 2) {
          var deep = 0;
          for (var dd = 0; dd < 2; dd++) if (r() < base - 0.14) deep += 3;
          total += deep;
          feed.push({ round: roundName, playerId: p.id, text: name(p) + ' — deep balls: ' + (deep ? '+' + deep : 'no good') + ' (' + total + ')', value: total });
        }
      }
      return total;
    }
    function round(list, nm) {
      var rows = list.map(function (p) { feed.push({ round: nm, playerId: p.id, text: name(p) + ' steps up.', value: null }); var v = shoot(p, nm); feed.push({ round: nm, playerId: p.id, text: name(p) + ' finishes with ' + v + ' points.', value: v, final: true }); return { playerId: p.id, value: v, text: v + ' pts' }; });
      rows.sort(function (x, y) { return y.value - x.value; });
      rounds.push({ name: nm, rows: rows });
      return rows;
    }
    var players = ids.map(function (id) { return player(save, id); }).filter(Boolean);
    var r1 = round(players, 'First Round');
    var finalists = r1.slice(0, 3).map(function (x) { return player(save, x.playerId); });
    var fin = round(finalists, 'Final');
    var shoot2 = 0;
    while (fin.length > 1 && fin[0].value === fin[1].value && shoot2++ < 5) {
      var tied = fin.filter(function (x) { return x.value === fin[0].value; }).map(function (x) { return player(save, x.playerId); });
      fin = round(tied, 'Shoot-off' + (shoot2 > 1 ? ' ' + shoot2 : ''));
    }
    feed.push({ round: 'Final', text: name(player(save, fin[0].playerId)) + ' wins the 3-Point Contest!', winner: true, playerId: fin[0].playerId });
    return { kind: 'contest', unit: 'pts', rounds: rounds, feed: feed, winnerId: fin[0].playerId };
  }

  var DUNKS = ['a between-the-legs slam', 'a 360 windmill', 'an off-the-backboard alley-oop', 'a reverse tomahawk', 'a double-pump reverse', 'a cradle dunk from the dotted line',
    'an elbow hang', 'a two-handed jam over a teammate', 'a behind-the-back finish', 'a 540 attempt', 'a lob off the side of the backboard', 'a free-throw-line take-off'];
  function dunk(save, Y) {
    var r = rand(save, Y, 'dunk'), ids = rosters(save, Y).dunk, feed = [], rounds = [];
    function attempt(p, nm, n) {
      var q = (a(p, 'dunk') * 0.45 + a(p, 'vertical') * 0.35 + tn(p, 'flashyDunk') * 0.2) / 100;
      var what = DUNKS[Math.floor(r() * DUNKS.length)], tries = 1;
      while (tries < 3 && r() > 0.55 + q * 0.4) tries++;
      var made = r() < 0.6 + q * 0.4 || tries < 3;
      var judges = [], score;
      for (var j = 0; j < 5; j++) judges.push(clamp(Math.round(6 + q * 3.2 + (r() - 0.35) * 2.6 - (tries - 1) * 0.6 - (made ? 0 : 2)), 6, 10));
      score = judges.reduce(function (s, v) { return s + v; }, 0);
      feed.push({ round: nm, playerId: p.id, text: name(p) + ' — dunk ' + n + ': ' + what + (tries > 1 ? ' (attempt ' + tries + ')' : '') + (made ? '' : ', missed') + '. Judges: ' + judges.join(' · ') + ' = ' + score + (score === 50 ? ' — a perfect 50!' : ''), value: score });
      return score;
    }
    function round(list, nm) {
      var rows = list.map(function (p) { var v = attempt(p, nm, 1) + attempt(p, nm, 2); feed.push({ round: nm, playerId: p.id, text: name(p) + ' totals ' + v + '.', value: v, final: true }); return { playerId: p.id, value: v, text: v + ' / 100' }; });
      rows.sort(function (x, y) { return y.value - x.value; });
      rounds.push({ name: nm, rows: rows });
      return rows;
    }
    var r1 = round(ids.map(function (id) { return player(save, id); }).filter(Boolean), 'First Round');
    var fin = round(r1.slice(0, 2).map(function (x) { return player(save, x.playerId); }), 'Final');
    var off = 0;
    while (fin[0].value === fin[1].value && off++ < 5) fin = round(fin.map(function (x) { return player(save, x.playerId); }), 'Dunk-off');
    feed.push({ round: 'Final', text: name(player(save, fin[0].playerId)) + ' wins the Slam Dunk Contest!', winner: true, playerId: fin[0].playerId });
    return { kind: 'contest', unit: 'pts', rounds: rounds, feed: feed, winnerId: fin[0].playerId };
  }

  function skills(save, Y) {
    var r = rand(save, Y, 'skills'), ids = rosters(save, Y).skills, feed = [], rounds = [];
    function run(p, nm) {
      var t = 46 - (a(p, 'ballHandling') + a(p, 'speed')) * 0.09 + (r() - 0.5) * 3, notes = [];
      var passMiss = 0; while (passMiss < 3 && r() > 0.5 + a(p, 'pass') / 200) passMiss++;
      if (passMiss) { t += passMiss * 1.6; notes.push(passMiss + ' missed pass' + (passMiss > 1 ? 'es' : '')); }
      if (r() > 0.6 + a(p, 'layups') / 250) { t += 1.8; notes.push('missed layup'); }
      var threes = 0; while (threes < 5 && r() > 0.2 + a(p, 'threePoint') / 120) threes++;
      t += threes * 1.4; notes.push(threes ? 'needed ' + (threes + 1) + ' tries from deep' : 'hit the three first try');
      t = Math.round(t * 10) / 10;
      feed.push({ round: nm, playerId: p.id, text: name(p) + ' runs the course: ' + t.toFixed(1) + 's (' + notes.join(', ') + ').', value: t, final: true });
      return t;
    }
    function round(list, nm) {
      var rows = list.map(function (p) { var v = run(p, nm); return { playerId: p.id, value: v, text: v.toFixed(1) + 's' }; });
      rows.sort(function (x, y) { return x.value - y.value; });
      rounds.push({ name: nm, rows: rows });
      return rows;
    }
    var r1 = round(ids.map(function (id) { return player(save, id); }).filter(Boolean), 'First Round');
    var sf = round(r1.slice(0, 4).map(function (x) { return player(save, x.playerId); }), 'Semifinal');
    var fin = round(sf.slice(0, 2).map(function (x) { return player(save, x.playerId); }), 'Final');
    feed.push({ round: 'Final', text: name(player(save, fin[0].playerId)) + ' wins the Skills Challenge!', winner: true, playerId: fin[0].playerId });
    return { kind: 'contest', unit: 's', lowWins: true, rounds: rounds, feed: feed, winnerId: fin[0].playerId };
  }
  function rand(save, Y, key) { return rng('allstar:' + seedOf(save) + ':' + Y + ':' + key); }

  var CONTESTS = { three: threePoint, dunk: dunk, skills: skills };
  /** Simulate a contest (deterministic) and record it. */
  function runContest(save, key) {
    var Y = save.calendar.seasonYear, rec = seasonRec(save, Y);
    if (rec.results[key]) return rec.results[key];
    var res = CONTESTS[key](save, Y);
    rec.results[key] = res;
    var ev = EVENTS.filter(function (e) { return e.key === key; })[0];
    var w = player(save, res.winnerId);
    if (deps().news && w && w.teamId) deps().news.record(save, { type: 'award', key: 'allstar:' + Y + ':' + key, data: { playerId: res.winnerId, award: 'the ' + Season().label(Y) + ' ' + ev.name + ' champion' } });
    return res;
  }
  /** Preview a contest without recording it (Watch Live plays it back, then records). */
  function previewContest(save, key) { return CONTESTS[key](save, save.calendar.seasonYear); }
  function Season() { return deps().season; }

  /** Simulate an event instantly. */
  function simulate(save, key) {
    var ev = events(save).filter(function (e) { return e.key === key; })[0];
    if (!ev) throw new Error('No All-Star event ' + key);
    if (ev.done) return ev.result;
    if (ev.date !== save.calendar.currentDate) throw new Error(ev.name + ' is played on ' + ev.date + '.');
    if (ev.kind === 'contest') return runContest(save, key);
    var st = startGame(save, key);
    deps().engine.run(st, 'end');
    return finishGame(save, st).result;
  }
  /** Advance Day: everything left on today's All-Star schedule. */
  function simulateDay(save) {
    var n = 0;
    events(save).forEach(function (e) { if (e.playable) { simulate(save, e.key); n++; } });
    return n;
  }

  return { EVENTS: EVENTS, STYLE: STYLE, host: host, assignHost: assignHost, hostHistory: hostHistory, announceIfDue: announceIfDue, dates: dates, events: events, eventsOn: eventsOn, gameId: gameId, rosters: rosters, identity: identity, teamsFor: teamsFor,
    startGame: startGame, suspendGame: suspendGame, finishGame: finishGame, previewContest: previewContest, runContest: runContest, simulate: simulate, simulateDay: simulateDay, player: player };
});
