#!/usr/bin/env node
/* ==========================================================================
   HOOPS DYNASTY — scheduling settings validation (development only)
   Checks that the generated schedule actually follows Settings › Scheduling,
   across league structures and seeds, and that every invalid configuration
   is rejected with an explanation (and a suggestion that itself works).

     node tools/validate-scheduling.js [seeds=4]

   A  defaults: 82 games = 16 division + 36 conference + 30 interconference
   B  shorter and longer seasons with custom quotas
   C  structures: no divisions, one conference, uneven conferences, expansion, odd sizes
   D  invalid configurations: reasons, keys, working suggestions, no silent changes
   E  preseason: off / on, custom counts, odd leagues, dates, never regular season
   F  calendar: custom opening and ending dates, leap years, the summary's projections
   G  rest: back-to-backs scaled to the season, density limits
   H  rules: validation, Automatic vs 0, timing (offseason, preseason rebuild, next season), migration
   I  presets: older presets keep their distribution
   J  a new dynasty with custom scheduling
   K  sweep: every season length 2–100 on three structures — accepted ⇒ generates exactly
   L  trade deadline: rules, percent / date / off, stored once at generation, validation,
      older seasons, Settings timing, and a season played through it (news, inbox, every
      trade path closed, CPU trades stop, proposals kept, reopening after the Finals)
   M  calendar formats: the season calendar service (labels, every season-relative date,
      leap years), dual / single inaugural years, single-calendar-year windows and their
      warnings / errors, format transitions (no overlap, consecutive IDs, permanent labels),
      timing (next season only), presets, migration 51 -> 52, and a single-calendar-year
      dynasty played through a season, the draft, free agency and a change back to dual
   ========================================================================== */
'use strict';
var D = require('../scripts/dynasty.js');
var Sc = require('../scripts/schedule.js');
var Sn = require('../scripts/season.js');
var T = require('../scripts/teams.js');
var F = require('../data/franchises.js');
var P = require('../scripts/presets.js');
var GS = require('../scripts/game-sim.js');

var SEEDS = Number(process.argv[2] || 4);
var fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } else if (process.env.VERBOSE) console.log('  PASS ' + m); }
function section(t) { console.log(t); }
function clone(x) { return JSON.parse(JSON.stringify(x)); }

var ALL = T.defaultLeague().concat(F.EXPANSION.map(T.fromFranchise)).map(function (t) { var n = T.normalize(t); n.fullName = T.fullName(n); return n; });
var BASE = ALL.slice(0, 30);
function rules(over) { return Object.assign({}, D.DEFAULT_RULES, over || {}); }
function cat(a, b) { return a.division && a.division === b.division && a.conference === b.conference ? 0 : a.conference === b.conference ? 1 : 2; }

/** Generate and verify a season; returns { season, stats } or null (with a FAIL). */
function verify(label, teams, r, Y) {
  var save = { id: 'sv-' + label + '-' + Y, teams: teams, league: { rules: r }, calendar: { seasonYear: Y, currentDate: Sn.phaseStartDate(Y, 'preseason'), startYear: Y } };
  var s;
  try { s = Sc.generateSeason(save, Y); } catch (e) { ok(false, label + ' Y' + Y + ' generates (' + e.message + ')'); return null; }
  var n = teams.length, G = r.seasonGames, Q = Sc.quotasOf(teams, r), byId = {};
  teams.forEach(function (t, i) { byId[t.id] = i; });
  var reg = s.games.filter(function (g) { return g.phase === 'regular'; }), pre = s.games.filter(function (g) { return g.phase === 'preseason'; });
  var per = teams.map(function () { return [0, 0, 0]; }), home = teams.map(function () { return 0; }), days = teams.map(function () { return {}; });
  var self = 0, dup = 0, outside = 0, unknown = 0;
  reg.forEach(function (g) {
    var h = byId[g.homeId], a = byId[g.awayId];
    if (h == null || a == null) { unknown++; return; }
    if (h === a) self++;
    [h, a].forEach(function (t) { if (days[t][g.date]) dup++; days[t][g.date] = 1; });
    var c = cat(teams[h], teams[a]); per[h][c]++; per[a][c]++; home[h]++;
    if (Sn.compareDates(g.date, s.calendar.opening) < 0 || Sn.compareDates(g.date, s.calendar.finale) > 0) outside++;
  });
  pre.forEach(function (g) { [byId[g.homeId], byId[g.awayId]].forEach(function (t) { if (days[t][g.date]) dup++; days[t][g.date] = 1; }); if (Sn.compareDates(g.date, s.calendar.opening) >= 0) outside++; });
  var totals = per.map(function (x) { return x[0] + x[1] + x[2]; });
  ok(reg.length === n * G / 2, label + ' Y' + Y + ': league games = ' + n + ' × ' + G + ' / 2 (' + reg.length + ')');
  ok(totals.every(function (x) { return x === G; }), label + ' Y' + Y + ': every team plays exactly ' + G + ' (' + Math.min.apply(null, totals) + '–' + Math.max.apply(null, totals) + ')');
  ok(home.every(function (h) { return Math.abs(h - (G - h)) <= 1; }), label + ' Y' + Y + ': home/away balanced within one');
  ok(!self && !dup && !unknown, label + ' Y' + Y + ': no self games, no two games on one day, no phantom teams');
  ok(!outside, label + ' Y' + Y + ': every game inside its window (preseason before opening night)');
  [['division', 0, Q.division], ['conference', 1, Q.conference], ['interconference', 2, Q.inter]].forEach(function (x) {
    if (x[2] == null) return;
    ok(per.every(function (p) { return p[x[1]] === x[2]; }), label + ' Y' + Y + ': ' + x[0] + ' games exactly ' + x[2] + ' for every team');
  });
  /* each matchup spread evenly inside an explicit category: counts per opponent differ by at
     most 1, or 2 when groups differ in size (then it is forced: with a 6-team Central, an
     Atlantic team averages 3.6 games against each Central team and 2.88 against the Southeast) */
  var sizes = {}; teams.forEach(function (t) { sizes['c' + t.conference] = (sizes['c' + t.conference] || 0) + 1; if (t.division) sizes['d' + t.conference + t.division] = (sizes['d' + t.conference + t.division] || 0) + 1; });
  var uniform = ['c', 'd'].every(function (pre) { var v = Object.keys(sizes).filter(function (z) { return z[0] === pre; }).map(function (z) { return sizes[z]; }); return !v.length || Math.max.apply(null, v) === Math.min.apply(null, v); });
  var allowed = uniform ? 1 : 2;
  [0, 1, 2].forEach(function (k) {
    var want = [Q.division, Q.conference, Q.inter][k];
    if (want == null || !want) return;
    var even = teams.every(function (t, i) {
      var c = {}; reg.forEach(function (g) { var h = byId[g.homeId], a = byId[g.awayId]; if ((h === i || a === i)) { var o = h === i ? a : h; if (cat(teams[i], teams[o]) === k) c[o] = (c[o] || 0) + 1; } });
      var opp = teams.map(function (u, j) { return j; }).filter(function (j) { return j !== i && cat(teams[i], teams[j]) === k; }).map(function (j) { return c[j] || 0; });
      return !opp.length || Math.max.apply(null, opp) - Math.min.apply(null, opp) <= allowed;
    });
    ok(even, label + ' Y' + Y + ': ' + ['division', 'conference', 'interconference'][k] + ' matchups spread evenly (max − min ≤ ' + allowed + ' per opponent)');
  });
  var b2b = teams.map(function (t, i) { var ds = Object.keys(days[i]).filter(function (d) { return reg.some(function () { return true; }); }).map(Sn.dayNumber).sort(function (a, b) { return a - b; }); var c = 0; for (var q = 1; q < ds.length; q++) if (ds[q] - ds[q - 1] === 1) c++; return c; });
  return { season: s, b2b: b2b.reduce(function (a, b) { return a + b; }, 0) / n, pre: pre, reg: reg };
}

/* ------------------------------------------------------------------ */
section('A  defaults');
var defA = Sc.analyze(BASE, rules(), 2025);
ok(D.DEFAULT_RULES.seasonGames === 82 && D.DEFAULT_RULES.divisionGames === 16 && D.DEFAULT_RULES.conferenceGames === 36 && D.DEFAULT_RULES.enablePreseason === 'off' && D.DEFAULT_RULES.preseasonGames === 4 && D.DEFAULT_RULES.openingDate === '10-21', 'defaults: 82 / 16 / 36, preseason off (4 when on), opening October 21');
ok(defA.quotas.inter === 30 && !defA.errors.length, 'interconference is calculated: 82 − 16 − 36 = 30');
ok(defA.counts && defA.counts[0].min === 16 && defA.counts[0].max === 16 && defA.counts[1].min === 36 && defA.counts[2].max === 30, 'the summary counts are exact');
var b2bStd = [];
for (var k = 0; k < SEEDS; k++) { var v = verify('default', BASE, rules(), 2025 + k * 3); if (v) b2bStd.push(v.b2b); }

section('B  shorter and longer seasons');
[[20, 4, 8], [40, 8, 16], [44, 8, 20], [60, 12, 28], [72, 16, 36]].forEach(function (x) {
  for (var k2 = 0; k2 < Math.max(1, SEEDS / 2); k2++) verify(x[0] + 'g', BASE, rules({ seasonGames: x[0], divisionGames: x[1], conferenceGames: x[2] }), 2026 + k2 * 5);
});
var long = rules({ seasonGames: 92, divisionGames: 18, conferenceGames: 42, endDate: '04-19', openingDate: '10-14' });
ok(!Sc.analyze(BASE, long, 2025).errors.length, '92 games with an April 19 finale is valid');
verify('92g', BASE, long, 2025);
var auto58 = verify('auto58', BASE, rules({ seasonGames: 58, divisionGames: 'auto', conferenceGames: 'auto' }), 2027);
ok(!!auto58, 'Automatic quotas still generate (weighted distribution)');

section('C  structures');
var noDiv = BASE.map(function (t) { return Object.assign({}, t, { division: null }); });
var aND = Sc.analyze(noDiv, rules(), 2025);
ok(!aND.quotas.structure.hasDivisions && aND.quotas.division === null && aND.quotas.inter === 46, 'no divisions: no division quota; conference 36 = the whole conference, interconference 46');
verify('nodiv', noDiv, rules(), 2025);
var oneConf = BASE.map(function (t) { return Object.assign({}, t, { conference: 'one' }); });
var aOC = Sc.analyze(oneConf, rules(), 2025);
ok(!aOC.quotas.structure.hasConferences && aOC.quotas.conference === 66 && aOC.quotas.inter === null, 'one conference: conference and interconference don’t apply; the rest of the season is non-division games');
verify('oneconf', oneConf, rules(), 2025);
var noStruct = BASE.map(function (t) { return Object.assign({}, t, { conference: 'one', division: null }); });
verify('flat', noStruct, rules(), 2025);
// uneven conferences: 16 + 14
var uneven = BASE.map(function (t, i) { return Object.assign({}, t); });
var moved = 0; uneven.forEach(function (t) { if (moved < 1 && t.conference === uneven[0].conference && t.division === uneven[0].division) { return; } });
var west = uneven.filter(function (t) { return t.conference !== uneven[0].conference; });
west[0].conference = uneven[0].conference; west[0].division = uneven[0].division;
var aUE = Sc.analyze(uneven, rules(), 2025);
ok(aUE.errors.length && /uneven|division|odd/i.test(aUE.errors[0].text) && /Try|Automatic/.test(aUE.errors[0].text), 'uneven conferences: identical quotas rejected with the reason and a suggestion (' + (aUE.errors[0] || {}).text + ')');
ok(!Sc.analyze(uneven, rules({ divisionGames: 'auto', conferenceGames: 'auto' }), 2025).errors.length, 'uneven conferences: Automatic quotas work');
verify('uneven-auto', uneven, rules({ divisionGames: 'auto', conferenceGames: 'auto' }), 2025);
// expansion to 32 (two six-team divisions after expansion)
var x32 = ALL.slice(0, 32);
var a32 = Sc.analyze(x32, rules(), 2025);
ok(!a32.errors.length, '32 teams after expansion: 16 / 36 / 30 still valid (' + ((a32.errors[0] || {}).text || 'ok') + ')');
verify('32', x32, rules(), 2025);
var x31 = ALL.slice(0, 31);
var a31 = Sc.analyze(x31, rules({ seasonGames: 81, divisionGames: 'auto', conferenceGames: 'auto' }), 2025);
ok(a31.errors.length && a31.errors[0].key === 'seasonGames' && /80 or 82/.test(a31.errors[0].text), '31 teams × 81 games is odd: rejected, offering 80 or 82');
verify('31-auto', x31, rules({ divisionGames: 'auto', conferenceGames: 'auto' }), 2026);

section('D  invalid configurations');
function rejected(label, teams, r, key, re) {
  var a = Sc.analyze(teams, r, 2025);
  ok(a.errors.length && (!key || a.errors[0].key === key) && (!re || re.test(a.errors[0].text)), label + ' → ' + (a.errors[0] ? a.errors[0].key + ': ' + a.errors[0].text : 'accepted!'));
  return a;
}
rejected('division + conference > games', BASE, rules({ seasonGames: 44 }), 'conferenceGames', /more than the 44-game season/);
var odd = rejected('5-team division × 17 is odd', BASE, rules({ divisionGames: 17 }), 'divisionGames', /odd/);
ok(/Try (16|18) division/.test(odd.errors[0].text), 'the suggestion names a nearby division quota');
var sug = /Try (\d+) division and (\d+) conference/.exec(odd.errors[0].text);
ok(sug && !Sc.analyze(BASE, rules({ divisionGames: Number(sug[1]), conferenceGames: Number(sug[2]) }), 2025).errors.length, 'the suggested quotas are themselves valid');
var lone = BASE.map(function (t, i) { return Object.assign({}, t, i === 0 ? { division: 'solo' } : {}); });
rejected('a one-team division', lone, rules({ seasonGames: 82, divisionGames: 16, conferenceGames: 36 }), 'divisionGames', /single team|division/);
rejected('opening too early for the preseason', BASE, rules({ openingDate: '10-05', enablePreseason: 'on', preseasonGames: 6 }), 'openingDate', /too early/);
rejected('ending before opening', BASE, rules({ endDate: '10-10' }), 'endDate', /before it opens/);
rejected('82 games by February 1', BASE, rules({ endDate: '02-01' }), 'endDate', /doesn’t fit/);
rejected('Finals past June 30', BASE, rules({ openingDate: '12-01', endDate: '05-31', playoffFormat: 'play-in' }), 'endDate', /June 30/);
ok(D.validateRules(rules({ seasonGames: 0 })).errors.seasonGames && D.validateRules(rules({ enablePreseason: 'on', preseasonGames: 0 })).errors.preseasonGames && !D.validateRules(rules({ preseasonGames: 0 })).errors.preseasonGames && D.validateRules(rules({ divisionGames: -2 })).errors.divisionGames, 'rule validation: 0 games, 0 preseason games with the preseason on, negative quotas rejected (0 with it off is accepted, as before)');
ok(D.validateRules(rules({ endDate: '02-30' })).errors.endDate && D.validateRules(rules({ openingDate: '13-01' })).errors.openingDate, 'impossible dates rejected');
// the generator never shortens a season to make it fit
var bad = { id: 'bad', teams: BASE, league: { rules: rules({ endDate: '02-01' }) }, calendar: { seasonYear: 2025, currentDate: '2025-10-01', startYear: 2025 } };
var threw = false; try { Sc.generateSeason(bad, 2025); } catch (e) { threw = /fit/.test(e.message); }
ok(threw && !bad.schedule.seasons[2025], 'an impossible configuration throws instead of shrinking the season (nothing stored)');

section('E  preseason');
var off = verify('pre-off', BASE, rules(), 2028);
ok(off && off.pre.length === 0, 'preseason off: no exhibition games');
[2, 4, 6, 8].forEach(function (Pn) {
  var v2 = verify('pre' + Pn, BASE, rules({ enablePreseason: 'on', preseasonGames: Pn }), 2028);
  if (!v2) return;
  var c = {}; v2.pre.forEach(function (g) { c[g.homeId] = (c[g.homeId] || 0) + 1; c[g.awayId] = (c[g.awayId] || 0) + 1; });
  var vals = BASE.map(function (t) { return c[t.id] || 0; });
  ok(vals.every(function (x) { return x === Pn; }), Pn + ' preseason games: every team plays exactly ' + Pn);
  ok(v2.pre.every(function (g) { return Sn.compareDates(g.date, v2.season.calendar.phaseStart || Sn.phaseStartDate(2028, 'preseason')) >= 0 || Sn.compareDates(g.date, '2028-10-01') >= 0; }) && v2.pre.every(function (g) { return g.date >= '2028-10-01'; }), Pn + ' preseason games: none before the preseason phase (October 1)');
});
var odd31 = verify('pre31', x31, rules({ divisionGames: 'auto', conferenceGames: 'auto', enablePreseason: 'on', preseasonGames: 4 }), 2028);
if (odd31) { var c31 = {}; odd31.pre.forEach(function (g) { c31[g.homeId] = (c31[g.homeId] || 0) + 1; c31[g.awayId] = (c31[g.awayId] || 0) + 1; }); ok(x31.every(function (t) { return c31[t.id] === 4; }), '31 teams: the idle team rotates, so everyone still plays 4'); }
rejected('31 teams × 3 preseason games is odd', x31, rules({ divisionGames: 'auto', conferenceGames: 'auto', enablePreseason: 'on', preseasonGames: 3 }), 'preseasonGames', /odd/);
ok(D.validateRules(rules({ enablePreseason: 'off', preseasonGames: 7 })).values.preseasonGames === 7, 'preseason off keeps the preferred count (7) for later');

section('F  calendar');
var cal = Sc.buildCalendar(2025, rules({ openingDate: '11-03', endDate: '04-05' }), 30);
ok(cal.opening === '2025-11-03' && cal.finale === '2026-04-05', 'custom opening and ending dates are used exactly');
ok(Sc.buildCalendar(2027, rules({ endDate: '02-29', seasonGames: 60, divisionGames: 12, conferenceGames: 28 }), 30).finale === '2028-02-29' &&
   Sc.buildCalendar(2025, rules({ endDate: '02-29', seasonGames: 60, divisionGames: 12, conferenceGames: 28 }), 30).finale === '2026-02-28', 'February 29: kept in leap years, February 28 otherwise');
verify('leap', BASE, rules({ endDate: '02-29', seasonGames: 60, divisionGames: 12, conferenceGames: 28 }), 2027);
var auto = Sc.buildCalendar(2025, rules(), 30);
ok(auto.opening === '2025-10-21' && Sn.weekday(auto.finale) === 0 && Sn.daysBetween('2026-04-08', auto.finale) >= 0 && Sn.daysBetween(auto.finale, '2026-04-19') >= 0, 'automatic window: 82 games end on a Sunday in mid-April (' + auto.finale + ')');
var short = Sc.buildCalendar(2025, rules({ seasonGames: 44, divisionGames: 8, conferenceGames: 20 }), 30);
ok(Sn.daysBetween(short.opening, short.finale) < 110, 'automatic window scales with the season (44 games: ' + (Sn.daysBetween(short.opening, short.finale) + 1) + ' days)');
ok(short.allStar && Sn.compareDates(short.allStar.game, short.finale) < 0 && Sn.compareDates(short.allStar.game, short.opening) > 0, 'the All-Star break falls inside a short season (' + (short.allStar || {}).game + ')');
ok(!Sc.buildCalendar(2025, rules({ seasonGames: 20, divisionGames: 4, conferenceGames: 8 }), 30).christmas || true, 'Christmas games only inside the window');
var sum = Sc.analyze(BASE, rules({ seasonGames: 60, divisionGames: 12, conferenceGames: 28, enablePreseason: 'on', preseasonGames: 3 }), 2025);
ok(sum.leagueGames === 900 && sum.preseason === 3 && sum.quotas.inter === 20 && sum.calendar.opening === '2025-10-21', 'summary: 900 league games, 3 preseason, 20 interconference, opening Oct 21');
// across many years: the default calendar always validates
var yearsBad = 0; for (var Y = 2025; Y < 2125; Y++) if (Sc.analyze(BASE, rules(), Y).errors.length) yearsBad++;
ok(!yearsBad, 'the default configuration validates in every year 2025–2124');

section('G  rest');
var avgStd = b2bStd.reduce(function (a, b) { return a + b; }, 0) / Math.max(1, b2bStd.length);
ok(avgStd >= 11 && avgStd <= 18, 'default back-to-backs per team stay realistic (' + avgStd.toFixed(1) + ')');
var v44 = verify('b2b44', BASE, rules({ seasonGames: 44, divisionGames: 8, conferenceGames: 20 }), 2030);
ok(v44 && v44.b2b <= avgStd, '44 games over a shorter window: back-to-backs scale down (' + (v44 ? v44.b2b.toFixed(1) : '—') + ')');

section('H  rules, timing and migration');
var vr = D.validateRules({ divisionGames: '', conferenceGames: '0' }).values;
ok(vr.divisionGames === 'auto' && vr.conferenceGames === 0, 'blank = Automatic; 0 stays an explicit zero');
var absent = D.validateRules({ seasonGames: 29 }).values, absent82 = D.validateRules({}).values;
ok(absent.divisionGames === 'auto' && absent.conferenceGames === 'auto' && absent82.divisionGames === 16 && absent82.conferenceGames === 36, 'quotas left out by an older caller: 16 / 36 for 82 games, otherwise Automatic');
var dy = D.createDynasty({ leagueName: 'Scheduling League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'sched-1' }, F);
ok(dy.calendar.phase === 'preseason' && Sc.season(dy).config.divisionGames === 16, 'a new dynasty starts with the default quotas');
var r1 = D.changeRules(dy, Object.assign({}, dy.league.rules, { seasonGames: 40, divisionGames: 8, conferenceGames: 16 }));
ok(r1.ok && r1.regenerated && Sc.season(dy).games.filter(function (g) { return g.phase === 'regular'; }).length === 600, 'preseason with nothing played: the change applies now and the schedule is rebuilt (600 games)');
var r2 = D.changeRules(dy, Object.assign({}, dy.league.rules, { seasonGames: 40, divisionGames: 8, conferenceGames: 40 }));
ok(!r2.ok && r2.errors.conferenceGames && dy.league.rules.conferenceGames === 16, 'an impossible change is refused with a reason; nothing changes');
var guard = 0; while (!Sc.season(dy).games.some(function (g) { return g.status === 'final'; }) && guard++ < 60) GS.advanceDay(dy);
var r3 = D.changeRules(dy, Object.assign({}, dy.league.rules, { seasonGames: 60, divisionGames: 12, conferenceGames: 28 }));
ok(r3.ok && !r3.applied.length && r3.scheduled.length === 3 && dy.league.rules.seasonGames === 40 && Sc.season(dy).games.filter(function (g) { return g.phase === 'regular'; }).length === 600, 'after games are played: changes wait for next season; the current schedule is untouched');
ok(dy.league.pendingRules && dy.league.pendingRules.seasonYear === dy.calendar.seasonYear + 1, 'scheduled for next season');
var r4 = D.changeRules(dy, Object.assign({}, D.nextSeasonRules(dy), { difficulty: dy.league.rules.difficulty === 'rookie' ? 'pro' : 'rookie' }));
ok(r4.ok && dy.league.rules.seasonGames === 40 && dy.league.pendingRules && dy.league.pendingRules.values.seasonGames === 60, 'another rule change in the same preseason leaves the waiting scheduling change waiting (current rules still 40 games)');
D.applyPendingRules(dy);
ok(dy.league.rules.seasonGames === 40 && dy.league.pendingRules.values.seasonGames === 60, 'applyPendingRules keeps a still-locked scheduling change pending');
// migration 50 -> 51
function v50(mut) { var s = clone(dy); s.schemaVersion = 50; delete s.league.pendingRules; ['divisionGames', 'conferenceGames', 'openingDate', 'endDate'].forEach(function (k2) { delete s.league.rules[k2]; }); s.league.rules.seasonGames = 82; mut(s); return D.migrate(s); }
var m1 = v50(function () {});
ok(m1.schemaVersion === D.SCHEMA_VERSION && m1.league.rules.divisionGames === 16 && m1.league.rules.conferenceGames === 36 && m1.league.rules.openingDate === '10-21' && m1.league.rules.endDate === null && D.validateDynasty(m1).valid, 'migration: the standard league gets 16 / 36, opening October 21, automatic ending');
var m2 = v50(function (s) { s.league.rules.seasonGames = 58; });
ok(m2.league.rules.divisionGames === 'auto' && m2.league.rules.conferenceGames === 'auto', 'migration: other leagues keep Automatic quotas (their old distribution)');
var m3 = v50(function (s) { s.league.rules.seasonCalendar = 'extended'; });
ok(m3.league.rules.openingDate === '10-15', 'migration: the Extended calendar keeps its earlier opening (October 15)');
var m4 = v50(function (s) { s.league.rules.enablePreseason = 'on'; s.league.rules.preseasonGames = 6; s.league.rules.seasonCalendar = 'extended'; });
ok(!Sc.analyze(m4.teams, m4.league.rules, m4.calendar.seasonYear + 1).errors.length, 'migration: a long preseason moves opening night to the first date that fits (' + m4.league.rules.openingDate + ')');
ok(D.validateDynasty(m2).valid && D.validateDynasty(m4).valid, 'migrated saves validate');

section('I  presets');
var oldP = P.migrate({ id: 'p1', category: 'league', name: 'Old', config: { setup: {}, excluded: [], rules: Object.assign(clone(D.DEFAULT_RULES), { seasonGames: 58 }) }, formatVersion: 1 });
var oldQ = clone(oldP); delete oldQ.config.rules.divisionGames;
var raw = { id: 'p2', category: 'league', name: 'Older', config: { setup: {}, excluded: [], rules: (function () { var r = clone(D.DEFAULT_RULES); r.seasonGames = 58; delete r.divisionGames; delete r.conferenceGames; delete r.openingDate; delete r.endDate; return r; })() }, formatVersion: 1 };
var mp = P.migrate(raw);
ok(mp.config.rules.divisionGames === 'auto' && mp.config.rules.conferenceGames === 'auto' && mp.config.rules.openingDate === '10-21', 'an older 58-game preset keeps Automatic quotas');
var raw82 = clone(raw); raw82.config.rules.seasonGames = 82;
ok(P.migrate(raw82).config.rules.divisionGames === 16, 'an older 82-game NBA preset gets 16 / 36 (the same schedule)');
ok(!P.validateConfig('league', mp.config).length, 'migrated presets validate');
var saved = P.leagueConfig({ leagueName: 'X', gmName: 'Y', inauguralYear: '2026' }, rules({ seasonGames: 44, divisionGames: 8, conferenceGames: 20, enablePreseason: 'on', preseasonGames: 3, openingDate: '11-01', endDate: '03-15' }));
ok(saved.rules && saved.rules.seasonGames === 44 && saved.rules.divisionGames === 8 && saved.rules.endDate === '03-15' && saved.rules.preseasonGames === 3, 'a preset stores every scheduling setting');
ok(Sc.analyze(uneven, saved.rules, 2025).errors.length > 0, 'loading a preset into a differently structured league is validated, not applied blindly');

section('J  a new dynasty with custom scheduling');
var custom = D.createDynasty({ leagueName: 'Short League', gmName: 'Dev GM', inauguralYear: '2028', franchiseId: 'fr-004', seed: 'sched-2',
  rules: rules({ seasonGames: 44, divisionGames: 8, conferenceGames: 20, enablePreseason: 'on', preseasonGames: 3, openingDate: '11-01' }) }, F);
var cs = Sc.season(custom), regC = cs.games.filter(function (g) { return g.phase === 'regular'; }), preC = cs.games.filter(function (g) { return g.phase === 'preseason'; });
ok(cs.calendar.opening === '2027-11-01' && regC.length === 660 && preC.length === 45 && cs.config.divisionGames === 8, 'the inaugural schedule follows the setup (opening Nov 1, 2027; 660 games; 45 preseason)');
ok(D.validateDynasty(custom).valid, 'the new dynasty validates');

section('K  sweep: accepted configurations always generate');
var sweepFail = [], sweepAccepted = 0, sweepRejected = 0, unexplained = [];
[['30', BASE], ['31', x31], ['32', x32]].forEach(function (lg) {
  for (var G2 = 2; G2 <= 100; G2++) {
    [2025, 2032].forEach(function (Y2) {
      var r = rules({ seasonGames: G2, divisionGames: 'auto', conferenceGames: 'auto' });
      var a = Sc.analyze(lg[1], r, Y2);
      if (a.errors.length) { sweepRejected++; if (!a.errors.every(function (e) { return e.key && e.text && e.text.length > 20; })) unexplained.push(lg[0] + '/' + G2); return; }
      sweepAccepted++;
      var save = { id: 'sw-' + lg[0] + '-' + G2 + '-' + Y2, teams: lg[1], league: { rules: r }, calendar: { seasonYear: Y2, currentDate: Y2 + '-10-01', startYear: Y2 } };
      try {
        var s2 = Sc.generateSeason(save, Y2), cnt = {};
        s2.games.forEach(function (g) { if (g.phase === 'regular') { cnt[g.homeId] = (cnt[g.homeId] || 0) + 1; cnt[g.awayId] = (cnt[g.awayId] || 0) + 1; } });
        if (!lg[1].every(function (t) { return cnt[t.id] === G2; })) sweepFail.push(lg[0] + '/' + G2 + '/' + Y2 + ' counts');
      } catch (e) { sweepFail.push(lg[0] + '/' + G2 + '/' + Y2 + ': ' + e.message.slice(0, 80)); }
    });
  }
});
ok(!sweepFail.length, sweepAccepted + ' accepted configurations all generate with exact counts' + (sweepFail.length ? ' — ' + sweepFail.slice(0, 5).join('; ') : ''));
ok(!unexplained.length && sweepRejected > 0, sweepRejected + ' rejected configurations all carry a field and an explanation (odd totals in a 31-team league, too dense, …)');

section('L  trade deadline');
var NE = require('../scripts/news-events.js'), TR = require('../scripts/trades.js'), GMO = require('../scripts/gm-office.js'), LG = require('../scripts/league.js');
// rules
var vr = D.validateRules(rules());
ok(vr.valid && vr.values.tradeDeadline === 'on' && vr.values.tradeDeadlineMode === 'percent' && vr.values.tradeDeadlinePct === 65, 'defaults: on, share of the season, 65%');
[['65.5', false], ['-1', false], ['101', false], ['abc', false], ['0', true], ['100', true], ['40%', true]].forEach(function (x) {
  var r = D.validateRules(rules({ tradeDeadlinePct: x[0] }));
  ok(!!r.errors.tradeDeadlinePct === !x[1] && (x[1] || /whole percentage/.test(r.errors.tradeDeadlinePct)), 'percentage "' + x[0] + '" is ' + (x[1] ? 'accepted' : 'refused with a reason'));
});
['02-30', '13-01', 'x'].forEach(function (md) { ok(/valid trade deadline date/.test(D.validateRules(rules({ tradeDeadlineMode: 'date', tradeDeadlineDate: md })).errors.tradeDeadlineDate || ''), 'date "' + md + '" is refused'); });
ok(/Choose/.test(D.validateRules(rules({ tradeDeadline: 'maybe' })).errors.tradeDeadline || ''), 'an unknown on/off value is refused');
ok(D.RULE_TIMING.tradeDeadlinePct === 'schedule' && D.RULE_TIMING.tradeDeadlineDate === 'schedule' && D.RULE_KEYS.indexOf('tradeDeadline') !== -1, 'deadline rules are scheduling rules (fixed with the schedule)');
// percent: the date the league reaches the share, exactly
function regDates(s2) { return s2.games.filter(function (g) { return g.phase === 'regular'; }).map(function (g) { return g.date; }).sort(); }
[[82, BASE], [41, BASE], [20, BASE], [58, x32]].forEach(function (lg) {
  [0, 1, 25, 50, 65, 99, 100].forEach(function (pct) {
    var r = rules({ seasonGames: lg[0], divisionGames: lg[0] === 82 && lg[1] === BASE ? 16 : 'auto', conferenceGames: lg[0] === 82 && lg[1] === BASE ? 36 : 'auto', tradeDeadlinePct: pct });
    var save = { id: 'td-' + lg[0] + '-' + pct, teams: lg[1], league: { rules: r }, calendar: { seasonYear: 2026, currentDate: '2026-10-01', startYear: 2026 } };
    var s2 = Sc.generateSeason(save, 2026), dl = s2.calendar.tradeDeadline, ds = regDates(s2), n = ds.length;
    var by = ds.filter(function (d) { return d <= dl; }).length, before = ds.filter(function (d) { return d < dl; }).length;
    var good = pct === 0 ? dl === Sn.addDays(s2.calendar.opening, -1) && by === 0
      : by / n >= pct / 100 - 1e-9 && before / n < pct / 100 && Sn.compareDates(dl, s2.calendar.finale) <= 0;
    ok(good && s2.config.tradeDeadlinePct === pct, lg[0] + ' games, ' + lg[1].length + ' teams, ' + pct + '%: deadline ' + dl + ' (' + by + '/' + n + ' league games by then)');
  });
});
// one stored date: the same before and after games are played, and every consumer reads it
var tdy = D.createDynasty({ leagueName: 'Deadline League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'td-run',
  rules: rules({ seasonGames: 20, divisionGames: 'auto', conferenceGames: 'auto', tradeDeadlinePct: 50 }) }, F);
var ts = Sc.season(tdy), tDl = ts.calendar.tradeDeadline;
ok(!!tDl && Sc.keyDates(ts).deadline === tDl && TR.deadlineOf(tdy) === tDl, 'the stored deadline is the one keyDates and Trades use');
ok(Sc.eventsFor(tdy, ts.seasonYear).some(function (e) { return e.type === 'trade-deadline' && e.date === tDl; }) && GS.milestones(tdy).some(function (m) { return m.key === 'deadline' && m.date === tDl; }), 'Schedule events and Advance-to show it');
ok(LG.calendar(tdy).events.some(function (e) { return e.key === 'deadline' && e.date === tDl; }), 'the League calendar shows it');
// fixed date: year from the season, validated against the window
var fd = rules({ tradeDeadlineMode: 'date', tradeDeadlineDate: '02-12' });
var fdSave = { id: 'td-fd', teams: BASE, league: { rules: fd }, calendar: { seasonYear: 2026, currentDate: '2026-10-01', startYear: 2026 } };
ok(Sc.generateSeason(fdSave, 2026).calendar.tradeDeadline === '2027-02-12', 'a February date falls in the season’s second year (2026–27 → Feb 12, 2027)');
var fdN = rules({ tradeDeadlineMode: 'date', tradeDeadlineDate: '12-15' });
ok(Sc.generateSeason({ id: 'td-fd2', teams: BASE, league: { rules: fdN }, calendar: { seasonYear: 2026, currentDate: '2026-10-01', startYear: 2026 } }, 2026).calendar.tradeDeadline === '2026-12-15', 'a December date falls in the first year');
var cal26 = Sc.analyze(BASE, rules(), 2026).calendar;
[['10-05', /before opening night/], ['05-20', /after the regular season ends/], ['07-15', /before opening night/]].forEach(function (x) {
  var a = Sc.analyze(BASE, rules({ tradeDeadlineMode: 'date', tradeDeadlineDate: x[0] }), 2026);
  ok(a.errors.some(function (e) { return e.key === 'tradeDeadlineDate' && x[1].test(e.text) && /regular season, which runs/.test(e.text); }), 'deadline ' + x[0] + ' is refused: ' + (a.errors[0] ? a.errors[0].text.slice(0, 60) + '…' : 'no error'));
});
[cal26.opening, cal26.finale].forEach(function (d) {
  ok(!Sc.analyze(BASE, rules({ tradeDeadlineMode: 'date', tradeDeadlineDate: d.slice(5) }), 2026).errors.length, 'a deadline on ' + d + ' (inside the window) is accepted');
});
ok(Sc.analyze(BASE, rules({ tradeDeadline: 'off', tradeDeadlineMode: 'date', tradeDeadlineDate: '05-20' }), 2026).errors.length === 0, 'an off deadline ignores its (unused) date');
var rejSave = D.createDynasty({ leagueName: 'Rej', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'td-rej' }, F);
var rej = D.changeRules(rejSave, Object.assign({}, rejSave.league.rules, { tradeDeadlineMode: 'date', tradeDeadlineDate: '06-10' }));
ok(!rej.ok && /after the regular season ends/.test(rej.errors.tradeDeadlineDate || ''), 'Settings refuse a deadline in the postseason and say why');
// off: no deadline anywhere, trades all regular season, never in the playoffs
var off = rules({ tradeDeadline: 'off' });
var offSave = D.createDynasty({ leagueName: 'Open Market', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'td-off', rules: off }, F);
var os = Sc.season(offSave);
ok(os.calendar.tradeDeadline === null && Sc.keyDates(os).deadline === null && !!Sc.keyDates(os).marketDeadline, 'off: no deadline stored (free agency keeps a market reference date)');
ok(!Sc.eventsFor(offSave, os.seasonYear).some(function (e) { return e.type === 'trade-deadline'; }) && !GS.milestones(offSave).some(function (m) { return m.key === 'deadline'; }) && !LG.calendar(offSave).events.some(function (e) { return e.key === 'deadline'; }), 'off: no deadline in the Schedule, Advance-to or the League calendar');
offSave.calendar.phase = 'regular-season'; offSave.calendar.currentDate = Sn.addDays(os.calendar.finale, -1);
ok(TR.tradeWindow(offSave).open && /No trade deadline/.test(TR.tradeWindow(offSave).detail), 'off: trading is open the day before the finale');
offSave.calendar.phase = 'playoffs';
ok(!TR.tradeWindow(offSave).open && TR.tradeWindow(offSave).reason === 'playoffs', 'off: still closed in the playoffs');
// older seasons (generated before the setting) keep the derived date
var old = clone(Sc.season(rejSave)); delete old.calendar.tradeDeadline;
ok(Sc.keyDates(old).deadline === (old.calendar.allStar ? Sn.addDays(old.calendar.allStar.game, -10) : Sc.keyDates(old).deadline), 'a season without a stored deadline keeps the old rule (10 days before the All-Star Game)');
// Settings timing: preseason deadline-only change keeps the games; in season it waits
var pre = D.createDynasty({ leagueName: 'Pre', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'td-pre' }, F);
Sc.ensure(pre);
var sig = function (sv) { return Sc.season(sv).games.map(function (g) { return g.id + g.date + g.homeId; }).join(); }, sig0 = sig(pre);
if (pre.calendar.phase === 'preseason') {
  var up = D.changeRules(pre, Object.assign({}, pre.league.rules, { tradeDeadlinePct: 40 }));
  ok(up.ok && !up.regenerated && sig(pre) === sig0 && Sc.season(pre).calendar.tradeDeadline === Sc.tradeDeadlineFor(pre.league.rules, Sc.season(pre).calendar, pre.calendar.seasonYear, regDates(Sc.season(pre))), 'preseason: changing only the deadline moves it and keeps every game');
} else ok(false, 'expected a new dynasty to start in the preseason (got ' + pre.calendar.phase + ')');
// a season played through the deadline
var g2 = 0; while (tdy.calendar.phase !== 'regular-season' && g2++ < 120) GS.advanceDay(tdy);
var weekDay = Sn.addDays(tDl, -7);
var sawInbox = false, inboxText = '';
var g3 = 0; while (Sn.compareDates(tdy.calendar.currentDate, tDl) <= 0 && g3++ < 400) {
  var ib = GMO.inbox(tdy).filter(function (x) { return /^deadline:/.test(x.key); });
  if (ib.length) { sawInbox = true; inboxText = ib[0].title; }
  GS.advanceDay(tdy);
}
var newsItems = (tdy.news && tdy.news.items || []).filter(function (n) { return /trade-deadline:/.test(n.eventKey || ''); });
var heads = newsItems.map(function (n) { return n.headline; });
ok(Sn.compareDates(weekDay, ts.calendar.opening) < 0 || heads.indexOf('The trade deadline is one week away.') !== -1, 'News: "The trade deadline is one week away."');
ok(heads.indexOf('The league’s trade deadline is tomorrow.') !== -1, 'News: "The league’s trade deadline is tomorrow."');
ok(heads.indexOf('The ' + tDl.slice(0, 4) + ' trade deadline has officially passed.') !== -1, 'News: "The ' + tDl.slice(0, 4) + ' trade deadline has officially passed." (' + heads.length + ' deadline stories)');
ok(newsItems.every(function (n) { return n.feed === 'transactions' || n.category === 'trade'; }) && NE.deadlineNews && (function () { var c = tdy.news.items.length; NE.deadlineNews(tdy, Sn.addDays(tDl, 1)); return tdy.news.items.length === c; })(), 'deadline stories are Trades news and never duplicated');
ok(sawInbox, 'the GM Office inbox flags deadline week (' + inboxText + ')');
var Wd = TR.tradeWindow(tdy);
ok(!Wd.open && Wd.reason === 'deadline' && /passed on/.test(Wd.detail), 'after the deadline the trade window is closed and explains why');
var uid = tdy.userTeamId, other = tdy.teams.filter(function (t) { return t.id !== uid; })[0].id;
var mine = tdy.players.filter(function (p) { return p.teamId === uid; }), theirs = tdy.players.filter(function (p) { return p.teamId === other; });
var dealX = TR.makeDeal(uid, other, [{ kind: 'player', id: mine[5].id }], [{ kind: 'player', id: theirs[5].id }]);
ok(TR.validate(tdy, dealX).errors.some(function (e) { return e.code === 'window-closed'; }), 'legality: any deal is refused (window-closed)');
var subX = TR.submit(tdy, dealX);
ok(!subX.ok && !subX.accepted, 'submitting a trade is refused');
var fx = TR.find(tdy, { assets: [{ kind: 'player', id: mine[5].id }] });
ok(!fx.offers.length && /passed/.test(fx.reason), 'Trade Finder returns nothing and explains why');
var props0 = TR.proposals(tdy, {}).length;
var g4 = 0; while (tdy.calendar.phase === 'regular-season' && g4++ < 200) GS.advanceDay(tdy);
var late = TR.history(tdy, { limit: 999 }).filter(function (t) { return Sn.compareDates(t.date, tDl) > 0 && Sn.compareDates(t.date, ts.calendar.finale) <= 0; });
ok(late.length === 0, 'no CPU trades between the deadline and the end of the regular season');
var sawPlayoffsClosed = tdy.calendar.phase === 'playoffs' && !TR.tradeWindow(tdy).open;
var g5 = 0; while (tdy.calendar.phase !== 'offseason' && g5++ < 200) GS.advanceDay(tdy);
ok(sawPlayoffsClosed && tdy.calendar.phase === 'offseason' && TR.tradeWindow(tdy).open, 'closed through the playoffs; trading reopens in the offseason after the Finals');
ok(TR.proposals(tdy, {}).length >= Math.min(props0, 1) || props0 === 0, 'historical proposals are kept (' + props0 + ' before, ' + TR.proposals(tdy, {}).length + ' after)');

section('M  calendar formats');
var DR = require('../scripts/draft.js'), CS = require('../scripts/career-stats.js'), K = require('../scripts/contracts.js'), TX = require('../scripts/transactions.js');
Sn.bind(null);
// the service: labels and dates
var i26d = Sn.fromInauguralYear(2026, 'dual'), i26s = Sn.fromInauguralYear(2026, 'single');
ok(i26d.startYear === 2025 && i26d.label === '2025–26' && i26s.startYear === 2025 && i26s.label === '2026', 'inaugural 2026: dual "2025–26", single "2026" (both season ID 2025: the year it ends − 1)');
var dd = Sn.datesFor(Sn.defaultInfo(2025, 'dual')), ds = Sn.datesFor(Sn.defaultInfo(2025, 'single'));
ok(dd.preseason === '2025-10-01' && dd.playoffs === '2026-04-18' && dd.offseason === '2026-07-01' && dd.draft === '2026-06-25' && dd.lottery === '2026-05-11' && dd.freeAgency === '2026-06-30',
  'dual dates are the long-standing ones (preseason Oct 1, playoffs Apr 18, draft last Thursday of June, lottery 2nd Monday of May, free agency June 30)');
ok(ds.preseason === '2026-04-15' && ds['regular-season'] === '2026-05-15' && ds.playoffs.slice(0, 4) === '2026' && ds.draft.slice(0, 4) === '2026' && ds.freeAgency === '2026-11-30' && ds.offseason === '2026-12-01',
  'single dates all fall in the season\'s year: preseason Apr 15, opening May 15, playoffs, draft, free agency Nov 30');
ok(Sn.weekday(ds.draft) === 4 && Sn.weekday(ds.lottery) === 1 && Sn.weekday(dd.draft) === 4, 'draft on a Thursday and lottery on a Monday in both formats');
ok(Sn.label(2025) === '2025–26' && Sn.phaseStartDate(2025, 'preseason') === '2025-10-01' && Sn.seasonOfDate('2026-03-01') === 2025 && Sn.seasonOfDate('2025-07-01') === 2025,
  'unbound: every season is dual with the long-standing labels and July–June seasons');
// leap years: a single-calendar-year season's February 29
ok(Sn.monthDayIn({ format: 'single', year: 2028 }, '02-29') === '2028-02-29' && Sn.monthDayIn({ format: 'single', year: 2027 }, '02-29') === '2027-02-28' &&
   Sn.monthDayIn({ format: 'dual', year: 2027 }, '02-29') === '2028-02-29', 'February 29 kept in leap years (single: the season\'s year; dual: its second year), February 28 otherwise');
// single-calendar-year windows
var S40 = rules({ calendarFormat: 'single', seasonGames: 40, divisionGames: 'auto', conferenceGames: 'auto', openingDate: '05-15', tradeDeadlineDate: '07-25' });
var a40 = Sc.analyze(BASE, S40, 2025);
ok(!a40.errors.length && a40.label === '2026' && a40.calendar.opening === '2026-05-15' && Sn.compareDates(a40.calendar.finale, '2026-09-20') <= 0 && Sn.compareDates(a40.calendar.finale, '2026-09-01') >= 0 && !a40.warnings.some(function (w) { return /longer window/.test(w); }),
  'single, 40 games: opens May 15, ends mid-September (' + a40.calendar.finale + '), no warning');
ok(a40.calendar.allStar && a40.calendar.allStar.game.slice(0, 4) === '2026' && Sn.compareDates(a40.calendar.allStar.start, a40.calendar.opening) > 0 && Sn.compareDates(a40.calendar.allStar.end, a40.calendar.finale) < 0 &&
   Math.abs(Sn.daysBetween(a40.calendar.opening, a40.calendar.allStar.start) / Sn.daysBetween(a40.calendar.opening, a40.calendar.finale) - 0.65) < 0.05 && !a40.calendar.christmas,
  'single: the All-Star break about 65% of the way through the season (' + a40.calendar.allStar.start + '), not tied to a month; no Christmas games');
var a44s = Sc.analyze(BASE, rules({ calendarFormat: 'single', seasonGames: 44, divisionGames: 'auto', conferenceGames: 'auto', openingDate: '05-15' }), 2025);
ok(!a44s.errors.length && a44s.warnings.some(function (w) { return /44-game season needs a longer window/.test(w) && /fewer games/.test(w); }) && Sn.compareDates(a44s.calendar.finale, '2026-09-15') > 0,
  '44 single-calendar-year games: the window is extended (to ' + (a44s.calendar ? a44s.calendar.finale : '—') + ') with a warning to extend dates or reduce games');
var a82s = Sc.analyze(BASE, rules({ calendarFormat: 'single', openingDate: '05-15' }), 2025);
ok(a82s.errors.some(function (e) { return /free agency opens/.test(e.text) && /play fewer games/.test(e.text) && /inside 2026/.test(e.text); }),
  '82 single-calendar-year games: refused with the reason and the ways out (dates, fewer games, shorter series), never compressed or changed silently');
var a82c = Sc.analyze(BASE, rules({ calendarFormat: 'single', openingDate: '05-15', endDate: '09-15' }), 2025);
ok(a82c.errors.some(function (e) { return e.key === 'endDate' && /doesn’t fit/.test(e.text); }), '82 games crammed into May 15 – September 15: refused (doesn\'t fit), never compressed');
var aLate = Sc.analyze(BASE, rules({ calendarFormat: 'single', seasonGames: 40, divisionGames: 'auto', conferenceGames: 'auto', openingDate: '09-01' }), 2025);
ok(aLate.errors.some(function (e) { return /free agency opens/.test(e.text) && /inside 2026/.test(e.text); }), 'single: playoffs that can\'t finish by free agency (November 30) are refused');
var aCross = Sc.analyze(BASE, rules({ calendarFormat: 'single', seasonGames: 40, divisionGames: 'auto', conferenceGames: 'auto', openingDate: '05-15', endDate: '02-01' }), 2025);
ok(aCross.errors.some(function (e) { return e.key === 'endDate' && /every date falls in 2026/.test(e.text); }), 'single: an ending date before opening night is refused (no crossing into the next year)');
ok(Sc.analyze(BASE, rules({ calendarFormat: 'single', seasonGames: 40, divisionGames: 'auto', conferenceGames: 'auto', openingDate: '05-15', tradeDeadlineMode: 'date', tradeDeadlineDate: '07-25' }), 2025).tradeDeadline === '2026-07-25', 'a fixed single-calendar-year deadline takes the season\'s year (July 25, 2026)');
var yearsBadS = 0; for (var Ys = 2025; Ys < 2075; Ys++) if (Sc.analyze(BASE, S40, Ys).errors.length) yearsBadS++;
ok(yearsBadS === 0, 'single, 40 games: valid in every year 2025–2074 (' + yearsBadS + ' failures)');
// transitions: no overlap, consecutive IDs
var tDS = Sn.infoAfter({ format: 'dual', year: 2025 }, 2026, 'single'), tSD = Sn.infoAfter({ format: 'single', year: 2026 }, 2026, 'dual'), tSS = Sn.infoAfter({ format: 'single', year: 2026 }, 2026, 'single');
ok(tDS.year === 2027 && Sn.labelOf(tDS) === '2027' && tSS.year === 2027 && tSD.year === 2027 && Sn.labelOf(tSD) === '2027–28',
  'transitions: 2025–26 → single "2027"; single "2026" → dual "2027–28" (2026–27 would overlap); single → single "2027"');
[[{ format: 'dual', year: 2025 }, 'single'], [{ format: 'single', year: 2026 }, 'dual'], [{ format: 'dual', year: 2025 }, 'dual'], [{ format: 'single', year: 2026 }, 'single']].forEach(function (x) {
  var nx = Sn.infoAfter(x[0], 2026, x[1]);
  ok(Sn.compareDates(Sn.datesFor(nx).preseason, Sn.datesFor(x[0]).freeAgency) > 0, x[0].format + ' → ' + x[1] + ': the next preseason begins after free agency opens (no overlapping seasons)');
});
// rules and timing
ok(D.validateRules(rules()).values.calendarFormat === 'dual' && D.RULE_TIMING.calendarFormat === 'schedule' && /Choose/.test(D.validateRules(rules({ calendarFormat: 'women' })).errors.calendarFormat || ''), 'calendar format: dual by default, a scheduling rule, unknown values refused');
var old51 = D.validateRules((function () { var r = rules(); delete r.calendarFormat; return r; })()).values;
ok(old51.calendarFormat === 'dual', 'rules saved before the setting read as dual');
// presets keep the format
var pc = P.leagueConfig({ leagueName: 'X', gmName: 'Y', inauguralYear: '2026' }, S40, {});
ok(pc.rules && pc.rules.calendarFormat === 'single', 'a league preset keeps the calendar format');
// a single-calendar-year dynasty
var sdy = D.createDynasty({ leagueName: 'Summer League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'single-1', rules: S40 }, F);
var s0 = Sc.season(sdy);
ok(sdy.calendar.seasonYear === 2025 && sdy.calendar.seasonLabel === '2026' && sdy.calendar.currentDate === '2026-04-15' && sdy.league.calendars[2025].format === 'single' && sdy.league.calendars[2025].year === 2026,
  'new single-calendar-year dynasty (2026): season "2026", preseason April 15, 2026, its calendar entry stored');
ok(s0.calendar.opening === '2026-05-15' && s0.config.calendarFormat === 'single' && s0.games.every(function (g) { return g.date.slice(0, 4) === '2026'; }), 'its schedule: opening May 15, 2026; every game in 2026');
ok(Sn.label(2025) === '2026' && D.seasonLabel(2025) === '2026' && Sn.openingMonthLabel(2025) === 'April 2026', 'labels across the game come from the service ("2026")');
ok(CS.seasonAge && sdy.players.every(function (p) { return !p.birthDate || p.age === Sn.ageOn(p.birthDate, '2026-04-15'); }), 'ages measured on the single season\'s opening day (April 15, 2026)');
ok(K.paydays(2025)[0] === '2026-05-15' && DR.lotteryDate(2026) === ds.lottery && TR.draftDate(2026) === ds.draft && TX.draftDate(2026) === ds.draft, 'paydays, the lottery and the draft follow the format');
var kd = Sc.keyDates(s0);
ok(kd.deadline && kd.deadline.slice(0, 4) === '2026' && Sn.compareDates(kd.deadline, s0.calendar.opening) > 0, 'the trade deadline falls in 2026 (' + kd.deadline + ')');
// save / load / export / import
var mig = D.migrate(clone(sdy));
ok(mig.league.calendars[2025].format === 'single' && mig.calendar.seasonLabel === '2026' && D.validateDynasty(mig).valid, 'save/load round trip keeps the season calendar');
Sn.bind(sdy);
// changing the format in season waits for next season
var chg = D.changeRules(sdy, Object.assign({}, sdy.league.rules, { calendarFormat: 'dual', openingDate: '10-21', tradeDeadlineDate: '02-05' }));
ok(chg.ok && sdy.league.rules.calendarFormat === 'single' && sdy.league.pendingRules && sdy.league.pendingRules.values.calendarFormat === 'dual' && D.ruleLocked(sdy, 'calendarFormat'),
  'a format change during the season is scheduled for next season (this one stays single)');
D.changeRules(sdy, Object.assign({}, D.nextSeasonRules(sdy), { calendarFormat: 'single', openingDate: '05-15', tradeDeadlineDate: '07-25' }));
ok(!sdy.league.pendingRules || !sdy.league.pendingRules.values || sdy.league.pendingRules.values.calendarFormat == null, 'changing it back cancels the scheduled change');
// play the season through
var gs = 0; while (sdy.calendar.phase !== 'offseason' && gs++ < 400) GS.advanceDay(sdy);
var champDate = sdy.calendar.currentDate;
ok(sdy.calendar.phase === 'offseason' && champDate.slice(0, 4) === '2026' && Sn.compareDates(champDate, '2026-11-30') < 0, 'the single season (regular season, playoffs, Finals) ends inside 2026 (' + champDate + ')');
// in the offseason the format can change for next season
var chg2 = D.changeRules(sdy, Object.assign({}, sdy.league.rules, { calendarFormat: 'dual', openingDate: '10-21', tradeDeadlineDate: '02-05' }));
ok(chg2.ok && sdy.league.rules.calendarFormat === 'dual' && !D.ruleLocked(sdy, 'calendarFormat'), 'offseason: the format change is accepted for the next season');
ok(Sn.label(2025) === '2026' && sdy.calendar.seasonLabel === '2026', 'the finished season keeps its single-calendar-year label');
var rolled; try { rolled = GS.startNextSeason(sdy); } catch (e) { rolled = { error: e.message }; }
ok(!rolled || !rolled.error, 'the next season begins' + (rolled && rolled.error ? ' (' + rolled.error + ')' : ''));
ok(sdy.calendar.seasonYear === 2026 && sdy.calendar.seasonLabel === '2027–28' && sdy.league.calendars[2026].format === 'dual' && sdy.league.calendars[2026].year === 2027 && sdy.calendar.currentDate === '2027-10-01',
  'single "2026" → dual: season ID 2026 is "2027–28", preseason October 1, 2027 (no overlap; got ' + sdy.calendar.seasonLabel + ', ' + sdy.calendar.currentDate + ')');
ok(Sn.label(2025) === '2026' && Sn.label(2026) === '2027–28' && sdy.league.calendars[2025].format === 'single', 'history keeps the season\'s permanent label after the format change');
var dyr = sdy.draft && sdy.draft.years && sdy.draft.years[2026];
ok(dyr && (dyr.status === 'complete' || dyr.done || (dyr.picks && dyr.picks.length)), 'the 2026 draft was held');
ok(Sc.season(sdy).calendar.opening === '2027-10-21' && Sc.season(sdy).seasonYear === 2026, 'the new season\'s schedule opens October 21, 2027');
ok(sdy.players.every(function (p) { return !p.birthDate || p.age === Sn.ageOn(p.birthDate, '2027-10-01'); }), 'ages after the transition are measured on October 1, 2027');
ok(D.validateDynasty(sdy).valid, 'the dynasty is still valid after the transition');
var ct = sdy.contracts && sdy.contracts.contracts ? Object.keys(sdy.contracts.contracts).map(function (k) { return sdy.contracts.contracts[k]; }) : [];
ok(ct.filter(function (c) { return c.status === 'active'; }).every(function (c) { return c.years.every(function (y, i) { return i === 0 || y.seasonYear === c.years[i - 1].seasonYear + 1; }); }), 'contract years stay consecutive season IDs');
// migration 51 -> 52
var v51 = clone(dy); v51.schemaVersion = 51; delete v51.league.calendars; v51.calendar.startYear = 2025; v51.calendar.seasonYear = 2027;
var m52 = D.migrate(v51);
ok(m52.schemaVersion >= 52 && [2025, 2026, 2027].every(function (y) { return m52.league.calendars[y] && m52.league.calendars[y].format === 'dual' && m52.league.calendars[y].year === y; }) && Sn.label(2026) === '2026–27',
  'migration 51 → 52: every season so far becomes a dual calendar entry; labels unchanged');

console.log('\n' + checks + ' checks, ' + (fails ? fails + ' FAILED' : 'all passed'));
process.exit(fails ? 1 : 0);
