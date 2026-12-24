/* ==========================================================================
   HOOPS DYNASTY — All-Star Weekend settings, PR1 (scripts/all-star-rules.js,
   HDSchedule's All-Star placement, HDAllStar host cities, HDDynasty rules).
     A rules: defaults, validation (percent, date, break length, host), labels
     B placement: share of the season (50 / 65 / 70; the league's games before the
       break track the target), fixed dates (inside / outside the season), break
       length and event days, no regular-season game inside any break, short
       seasons have none, longer breaks lengthen the automatic window, single
       calendar year, custom opening / ending dates, off = no break, no events
     C hosts: rotating covers every city before any repeats, random skips the
       last three, manual (and its fallback), two-team cities host as one city,
       expansion cities join, stored with the schedule, announced once
     D dynasty: migration 63 -> 64 (existing leagues keep their 7-day break; a
       host for a weekend still ahead), changeRules timing (preseason rebuild,
       host-only keeps the games, in season waits for next season), presets
     E a real season through its weekend: every event on its configured day,
       no games during the break
   Usage: node tools/validate-all-star-rules.js   (~40 s)
   ========================================================================== */
'use strict';
var R = require('path').join(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var ASR = require(R + '/scripts/all-star-rules.js');
var Sc = require(R + '/scripts/schedule.js');
var Sn = require(R + '/scripts/season.js');
var AS = require(R + '/scripts/all-star.js');
var N = require(R + '/scripts/news.js');
var T = require(R + '/scripts/teams.js');
var Sim = require(R + '/scripts/game-sim.js');

var fails = 0, total = 0, t0 = Date.now();
function ok(c, msg) { total++; if (!c) fails++; console.log((c ? '  PASS ' : '  FAIL ') + msg); }
function rules(x) { return Object.assign({}, D.DEFAULT_RULES, x || {}); }
function make(seed, r) {
  return D.createDynasty({ leagueName: 'All-Star Check', gmName: 'All-Star GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'asr-' + seed, rules: rules(r) }, F);
}
function season(s) { Sc.ensure(s); return Sc.season(s); }
function inBreak(s0) { var a = s0.calendar.allStar; return a ? s0.games.filter(function (g) { return g.phase === 'regular' && Sn.compareDates(g.date, a.start) >= 0 && Sn.compareDates(g.date, a.end) <= 0; }).length : 0; }
function hostNews(s) { return N.latest(s).filter(function (n) { return /All-Star (Weekend|festivities)/.test(n.headline); }); }
var BASE = T.defaultLeague();

/* --- A rules ------------------------------------------------------------------------------- */
console.log('A) rules');
(function () {
  var d = D.DEFAULT_RULES;
  ok(d.allStarBreak === 'on' && d.allStarTiming === 'percent' && d.allStarPct === 65 && d.allStarBreakDays === 5 && d.allStarHost === 'rotating' && d.allStarHostTeam === '',
    'defaults: on, 65% of the season, 5-day break, rotating host');
  ok(D.validateRules(rules()).valid, 'the defaults validate');
  var bad = D.validateRules(rules({ allStarPct: 90, allStarBreakDays: 1, allStarDate: '02-30', allStarTiming: 'soon', allStarHost: 'manual' })).errors;
  ok(bad.allStarPct && bad.allStarBreakDays && bad.allStarDate && bad.allStarTiming && bad.allStarHostTeam, 'refused: 90%, a 1-day break, February 30, an unknown method, manual host without a city');
  ok(D.validateRules(rules({ allStarPct: '62.5' })).errors.allStarPct && D.validateRules(rules({ allStarPct: '70%' })).values.allStarPct === 70, 'whole percentages only; "70%" reads as 70');
  ok(!D.validateRules(rules({ allStarBreak: 'off', allStarHost: 'manual' })).errors.allStarHostTeam, 'with All-Star Weekend off the host city isn’t required');
  ok(ASR.hostProblem(rules({ allStarHost: 'manual', allStarHostTeam: 'nope' }), BASE) && !ASR.hostProblem(rules({ allStarHost: 'manual', allStarHostTeam: BASE[3].id }), BASE), 'a manual host must be one of the league’s franchises');
  var L5 = ASR.layout(5), L2 = ASR.layout(2), L7 = ASR.layout(7);
  ok(L5.rising === 1 && L5.contests === 2 && L5.game === 3, '5-day break: rest · Rising Stars · competitions · All-Star Game · rest');
  ok(L2.contests === 0 && L2.game === 1 && L2.rising === 0, '2-day break: competitions (and Rising Stars) on day 1, the game on day 2');
  ok(L7.game < 6 && L7.game >= 3, '7-day break: rest days before and after the game');
  ok(D.RULE_TIMING.allStarPct === 'schedule' && D.RULE_TIMING.allStarHost === 'schedule' && D.RULE_LABELS.allStarBreakDays, 'scheduling timing and labels');
})();

/* --- B placement --------------------------------------------------------------------------------- */
console.log('B) placement');
(function () {
  [50, 65, 70].forEach(function (pct) {
    var s0 = season(make('p' + pct, { allStarPct: pct })), a = s0.calendar.allStar, share = a.gamesBefore / a.gamesTotal * 100;
    ok(a && a.mode === 'percent' && a.pct === pct && Math.abs(share - pct) <= 2.5 && inBreak(s0) === 0,
      pct + '%: break ' + a.start + ' – ' + a.end + ', ' + share.toFixed(1) + '% of the league’s games before it (target ' + pct + '%), none during it');
  });
  var a82 = season(make('g82')).calendar.allStar, per = a82.gamesBefore * 2 / 30;
  ok(Math.abs(per - 53.3) <= 2, '65% of 82 games: ' + per.toFixed(1) + ' games per team before the break (target 53.3; about one game high, as the break follows game days)');
  var sd = season(make('date', { allStarTiming: 'date', allStarDate: '01-20', allStarBreakDays: 7 })), ad = sd.calendar.allStar;
  ok(ad.mode === 'date' && ad.game.slice(5) === '01-20' && ad.days === 7 && Sn.daysBetween(ad.start, ad.end) === 6 && inBreak(sd) === 0, 'fixed date January 20, 7 days: game on the date, ' + ad.start + ' – ' + ad.end + ', no games in it');
  ok(Sc.keyDates(sd).allStarGame === ad.game && Sc.keyDates(sd).allStarSaturday === ad.contests && Sc.keyDates(sd).allStarFriday === ad.rising, 'key dates follow the stored event days');
  var an = Sc.analyze(BASE, rules({ allStarTiming: 'date', allStarDate: '07-04' }), 2025);
  ok(an.errors.some(function (e) { return e.key === 'allStarDate' && /inside the regular season/.test(e.text); }), 'a date outside the regular season is refused, with the dates that fit');
  var an2 = Sc.analyze(BASE, rules({ allStarTiming: 'date', allStarDate: '10-22' }), 2025);
  ok(an2.errors.some(function (e) { return e.key === 'allStarDate'; }), 'a break that would start before opening night is refused');
  var long = Sc.analyze(BASE, rules({ seasonGames: 20, divisionGames: 'auto', conferenceGames: 'auto', endDate: '12-10', allStarBreakDays: 14 }), 2025);
  ok(long.errors.some(function (e) { return e.key === 'allStarBreakDays'; }), 'a 14-day break in a 51-day season is refused (more than a quarter of it)');
  var w5 = Sc.analyze(BASE, rules(), 2025).calendar, w14 = Sc.analyze(BASE, rules({ allStarBreakDays: 14 }), 2025).calendar;
  ok(Sn.daysBetween(w5.finale, w14.finale) >= 5 && w14.allStar.days === 14, 'a 14-day break adds its extra week to the automatic window (finale ' + w5.finale + ' → ' + w14.finale + ')');
  var sh = Sc.analyze(BASE, rules({ seasonGames: 10, divisionGames: 'auto', conferenceGames: 'auto' }), 2025);
  ok(!sh.calendar.allStar && sh.warnings.some(function (w) { return /too short for an All-Star Weekend/.test(w); }), 'a season under 42 days has no break, with a warning');
  var off = season(make('off', { allStarBreak: 'off' }));
  ok(!off.calendar.allStar && !Object.keys(off.calendar.off).some(function (k) { return off.calendar.off[k] === 'All-Star Break'; }) && Sc.eventsFor(make('off2', { allStarBreak: 'off' }), 2025).every(function (e) { return !/all-star/.test(e.type); }),
    'off: no break reserved, no All-Star events');
  var soff = make('off3', { allStarBreak: 'off' }); Sc.ensure(soff);
  ok(!AS.dates(soff) && AS.events(soff).length === 0 && !AS.host(soff), 'off: no dates, events or host');
  var single = Sc.analyze(BASE, rules({ calendarFormat: 'single', seasonGames: 40, divisionGames: 'auto', conferenceGames: 'auto', openingDate: '05-15', tradeDeadlineDate: '07-25' }), 2025);
  var sa = single.calendar.allStar;
  ok(!single.errors.length && sa && sa.start.slice(0, 4) === '2026' && Sn.compareDates(sa.start, single.calendar.opening) > 0 && Sn.compareDates(sa.end, single.calendar.finale) < 0, 'single calendar year: the break inside its season (' + sa.start + ')');
  var custom = Sc.analyze(BASE, rules({ openingDate: '11-15', endDate: '04-20' }), 2025), ca = custom.calendar;
  var frac = Sn.daysBetween(ca.opening, ca.allStar.start) / (Sn.daysBetween(ca.opening, ca.finale) + 1);
  ok(!custom.errors.some(function (e) { return /allStar/.test(e.key); }) && Math.abs(frac - 0.64) < 0.04, 'custom opening / ending dates: the break follows the season (' + ca.allStar.start + ', ' + Math.round(frac * 100) + '% of its days)');
  var ext = Sc.analyze(BASE, rules({ seasonGames: 100, divisionGames: 'auto', conferenceGames: 'auto' }), 2025);
  ok(!ext.errors.some(function (e) { return /allStar/.test(e.key); }) && ext.calendar.allStar && Sn.compareDates(ext.calendar.allStar.start, ext.calendar.opening) > 0, 'an extended 100-game season keeps its break (' + (ext.calendar.allStar || {}).start + ')');
})();

/* --- C hosts ---------------------------------------------------------------------------------------- */
console.log('C) host cities');
(function () {
  var cities = {}; BASE.forEach(function (t) { cities[t.city] = 1; });
  var nC = Object.keys(cities).length, hist = [], r = rules();
  for (var y = 2025; y < 2025 + nC * 2; y++) { var h = ASR.chooseHost(r, BASE, hist, 'seed', y); hist.push({ seasonYear: y, city: h.city, teamId: h.teamId }); }
  var first = hist.slice(0, nC).map(function (h) { return h.city; }), second = hist.slice(nC).map(function (h) { return h.city; });
  ok(new Set(first).size === nC && new Set(second).size === nC, 'rotating: all ' + nC + ' cities host once before any city hosts twice (two teams in one city host as one)');
  ok(JSON.stringify(first) === JSON.stringify(second), 'rotating: the second lap keeps the same order');
  var hr = [];
  for (y = 2025; y < 2065; y++) { var h2 = ASR.chooseHost(rules({ allStarHost: 'random' }), BASE, hr, 'seed', y); hr.push({ seasonYear: y, city: h2.city }); }
  ok(!hr.some(function (h, i) { return hr.slice(Math.max(0, i - 3), i).some(function (p) { return p.city === h.city; }); }) && new Set(hr.map(function (h) { return h.city; })).size > nC / 2,
    'random: never a city from the last three years, ' + new Set(hr.map(function (h) { return h.city; })).size + ' different cities in 40 years');
  var m = ASR.chooseHost(rules({ allStarHost: 'manual', allStarHostTeam: BASE[5].id }), BASE, hist, 'seed', 2090);
  ok(m.teamId === BASE[5].id && m.mode === 'manual' && m.arena, 'manual: the chosen city and its arena (' + m.city + ', ' + m.arena + ')');
  var fb = ASR.chooseHost(rules({ allStarHost: 'manual', allStarHostTeam: 'gone' }), BASE, hist, 'seed', 2090);
  ok(fb.mode === 'rotating' && fb.fallback, 'manual with a franchise no longer in the league: rotating, marked as a fallback');
  var plus = BASE.concat([{ id: 'exp-1', city: 'Seattle', name: 'Expansion', arena: { name: 'Sound Arena' } }]);
  var hx = ASR.chooseHost(r, plus, hist, 'seed', 2025 + nC * 2);
  ok(hx.city === 'Seattle' && hx.arena === 'Sound Arena', 'an expansion city that has never hosted is next in the rotation');
  var s = make('host'); Sc.ensure(s);
  var hh = AS.host(s), news = hostNews(s);
  ok(hh && hh.city && hh.arena && hh.chosenOn && news.length === 1 && news[0].headline.indexOf(hh.city) !== -1 && /20\d\d All-Star/.test(news[0].headline),
    'stored with the schedule and announced: "' + (news[0] || {}).headline + '"');
  AS.assignHost(s, s.calendar.seasonYear); AS.assignHost(s, s.calendar.seasonYear);
  ok(hostNews(s).length === 1 && AS.host(s).teamId === hh.teamId, 'asking again keeps the host and announces nothing new');
})();

/* --- D dynasty ------------------------------------------------------------------------------------ */
console.log('D) dynasty');
(function () {
  var s = make('mig'); Sc.ensure(s);
  s.schemaVersion = 63; ASR.NEW_KEYS.forEach(function (k) { delete s.league.rules[k]; }); delete s.allStar;
  var c = Sc.season(s).calendar; c.allStar = { start: c.allStar.start, end: c.allStar.end, game: c.allStar.game };
  var m = D.migrate(s);
  ok(m.schemaVersion === D.SCHEMA_VERSION && m.league.rules.allStarBreakDays === 7 && m.league.rules.allStarPct === 65 && m.league.rules.allStarHost === 'rotating', 'migration: existing leagues keep the 7-day break; other settings default');
  ok(AS.host(m) && D.validateDynasty(m).valid, 'migration: the current season’s weekend (still ahead) gets a host; the save validates');
  var k = Sc.keyDates(Sc.season(m));
  ok(k.allStarFriday === Sn.addDays(k.allStarGame, -2) && k.allStarSaturday === Sn.addDays(k.allStarGame, -1), 'an older season’s calendar keeps its Friday / Saturday event days');
  // preseason: a break change rebuilds the schedule
  var p = make('chg'); Sc.ensure(p);
  var res = D.changeRules(p, rules({ allStarPct: 50 }));
  ok(res.ok && res.regenerated && Sc.season(p).calendar.allStar.pct === 50 && inBreak(Sc.season(p)) === 0, 'preseason, nothing played: a timing change rebuilds the schedule');
  var gamesBefore = JSON.stringify(Sc.season(p).games.map(function (g) { return g.date + g.homeId; }));
  var r2 = D.changeRules(p, rules({ allStarPct: 50, allStarHost: 'manual', allStarHostTeam: p.teams[7].id }));
  ok(r2.ok && !r2.regenerated && AS.host(p).teamId === p.teams[7].id && JSON.stringify(Sc.season(p).games.map(function (g) { return g.date + g.homeId; })) === gamesBefore,
    'a host-only change keeps every game and picks the new host');
  ok(hostNews(p).some(function (n) { return /moves from/.test(n.headline); }), 'a changed host is announced as a move');
  var r3 = D.changeRules(p, rules({ allStarHost: 'manual', allStarHostTeam: 'nope' }));
  ok(!r3.ok && r3.errors.allStarHostTeam, 'a manual host outside the league is refused');
  // in season: waits for next season
  var q = make('season'); Sc.ensure(q); q.calendar.phase = 'regular-season';
  var r4 = D.changeRules(q, rules({ allStarBreakDays: 9 }));
  ok(r4.ok && r4.scheduled.some(function (x) { return x.key === 'allStarBreakDays'; }) && q.league.rules.allStarBreakDays === 5 && Sc.season(q).calendar.allStar.days === 5, 'in season: a break change is scheduled for next season; this season’s break stays');
  var r5 = D.changeRules(q, rules({ allStarBreak: 'off' }));
  ok(r5.ok && q.league.rules.allStarBreak === 'on' && D.nextSeasonRules(q).allStarBreak === 'off', 'turning All-Star Weekend off in season applies next season');
  var P = require(R + '/scripts/presets.js');
  var lc = P.leagueConfig({ leagueName: 'x' }, rules({ allStarPct: 70, allStarBreakDays: 6, allStarHost: 'random' }));
  ok(lc.rules && lc.rules.allStarPct === 70 && lc.rules.allStarBreakDays === 6 && lc.rules.allStarHost === 'random', 'Save as Preset keeps the All-Star settings');
})();

/* --- E a real season through the weekend ------------------------------------------------------------ */
console.log('E) a season through its weekend');
(function () {
  var s = make('play', { seasonGames: 20, divisionGames: 'auto', conferenceGames: 'auto', allStarPct: 40, allStarBreakDays: 4 }); Sc.ensure(s);
  var a = Sc.season(s).calendar.allStar, played = {}, n = 0, onDay = {};
  while (Sn.compareDates(s.calendar.currentDate, a.end) <= 0 && n++ < 200) {
    var today = s.calendar.currentDate;
    Sim.advanceDay(s);
    AS.events(s).forEach(function (e) { if (e.done && !played[e.key]) { played[e.key] = true; onDay[e.key] = e.date; } });
    void today;
  }
  var ev = AS.events(s);
  ok(ev.length === 5 && ev.every(function (e) { return e.done; }), 'all five events played (' + ev.map(function (e) { return e.key; }).join(', ') + ')');
  ok(onDay.rising === a.rising && onDay.skills === a.contests && onDay.three === a.contests && onDay.dunk === a.contests && onDay.game === a.game, 'each on its configured day (Rising Stars ' + a.rising + ', competitions ' + a.contests + ', game ' + a.game + ')');
  ok(Sc.season(s).games.filter(function (g) { return g.phase === 'regular' && g.status === 'final' && Sn.compareDates(g.date, a.start) >= 0 && Sn.compareDates(g.date, a.end) <= 0; }).length === 0, 'no regular-season game was played during the break');
  ok(D.validateDynasty(s).valid, 'the save validates afterwards');
})();

console.log((fails ? fails + ' of ' + total + ' check(s) FAILED' : 'All ' + total + ' All-Star settings checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
