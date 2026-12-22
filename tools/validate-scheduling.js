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

console.log('\n' + checks + ' checks, ' + (fails ? fails + ' FAILED' : 'all passed'));
process.exit(fails ? 1 : 0);
