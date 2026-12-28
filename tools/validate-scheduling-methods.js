#!/usr/bin/env node
/* ==========================================================================
   HOOPS DYNASTY — Scheduling Method validation (development only)
   Settings › Scheduling › Scheduling Method (HDSchedule.methodOf):
   Conference-Based (the long-standing system, unchanged), Balanced League
   and Custom (with Automatically Adjust Scheduling Quotas).

     node tools/validate-scheduling-methods.js

   A  rules: defaults, options, validation, timing, migration 76 -> 77, presets
   B  conference-based is unchanged (same schedules with and without the setting)
   C  balanced: 12–18 teams × 44 games, uneven conferences, no conferences or divisions,
      every schedule fully checked (games, reciprocity, spread, home/away, duplicates,
      conflicts, dates, the All-Star break, the trade deadline, conferences kept)
   D  balanced: extra matchups rotate from season to season
   E  odd season length: the extra home game alternates between seasons
   F  impossible: 15 teams × 43 games is refused with the nearest valid lengths
   G  custom: uneven conferences adjusted (on) or explained (off); a 31-team league
   H  expansion 15 -> 16 under Balanced League: earlier seasons untouched
   I  the distribution preview
   J  a balanced 15-team dynasty played through its regular season into the playoffs
   K  a division too big for its conference: refused with the reason in milliseconds, not minutes
   ========================================================================== */
'use strict';
var R = require('path').join(__dirname, '..');
var D = require(R + '/scripts/dynasty.js');
var Sc = require(R + '/scripts/schedule.js');
var Sn = require(R + '/scripts/season.js');
var T = require(R + '/scripts/teams.js');
var F = require(R + '/data/franchises.js');
var P = require(R + '/scripts/presets.js');

var t0 = Date.now(), fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function rules(over) { return Object.assign({}, D.DEFAULT_RULES, over || {}); }

var ALL = T.defaultLeague().concat(F.EXPANSION.map(T.fromFranchise)).map(function (t) { var n = T.normalize(t); n.fullName = T.fullName(n); return n; });
// n teams, `east` of them in the East (the rest West); divisions kept or removed; one conference ('league')
function league(n, east, keepDivisions, oneConference) {
  return ALL.slice(0, n).map(function (t, i) {
    var c = Object.assign({}, t);
    c.conference = oneConference ? 'league' : (i < east ? 'east' : 'west');
    if (!keepDivisions) c.division = null;
    return c;
  });
}
function saveFor(id, teams, r, Y) { return { id: id, teams: teams, league: { rules: r }, calendar: { seasonYear: Y, currentDate: Sn.phaseStartDate(Y, 'preseason'), startYear: Y } }; }

/** Every check a valid schedule needs. Returns { season, pair: {min,max}, matrix } or null. */
function verify(label, save, Y) {
  var teams = save.teams, r = save.league.rules, n = teams.length, G = Number(r.seasonGames), s;
  try { s = Sc.generateSeason(save, Y); } catch (e) { ok(false, label + ': generates (' + e.message + ')'); return null; }
  var idx = {}; teams.forEach(function (t, i) { idx[t.id] = i; });
  var reg = s.games.filter(function (g) { return g.phase === 'regular'; });
  var per = teams.map(function () { return 0; }), home = per.slice(), m = teams.map(function () { return teams.map(function () { return 0; }); });
  var seenId = {}, dupId = 0, days = teams.map(function () { return {}; }), clash = 0, self = 0, outside = 0, offDay = 0, phantom = 0;
  var cal = s.calendar;
  s.games.forEach(function (g) { if (seenId[g.id]) dupId++; seenId[g.id] = true; });
  reg.forEach(function (g) {
    var h = idx[g.homeId], a = idx[g.awayId];
    if (h == null || a == null) { phantom++; return; }
    if (h === a) self++;
    [h, a].forEach(function (t) { if (days[t][g.date]) clash++; days[t][g.date] = true; per[t]++; });
    home[h]++; m[h][a]++; m[a][h]++;
    if (Sn.compareDates(g.date, cal.opening) < 0 || Sn.compareDates(g.date, cal.finale) > 0) outside++;
    if (cal.off && cal.off[g.date]) offDay++;
  });
  ok(reg.length === n * G / 2, label + ': ' + reg.length + ' league games (' + n + ' × ' + G + ' / 2)');
  ok(per.every(function (x) { return x === G; }), label + ': every team plays exactly ' + G + ' games');
  // reciprocity: one game list, so A's count against B is B's count against A — checked from each side's own schedule
  var recip = true;
  teams.forEach(function (t, i) {
    var mine = {}; reg.forEach(function (g) { if (g.homeId === t.id) mine[g.awayId] = (mine[g.awayId] || 0) + 1; else if (g.awayId === t.id) mine[g.homeId] = (mine[g.homeId] || 0) + 1; });
    teams.forEach(function (u, j) { if (i !== j && (mine[u.id] || 0) !== m[j][i]) recip = false; });
  });
  ok(recip, label + ': matchups are reciprocal (A plays B as often as B plays A)');
  var lo = G % 2 ? (G - 1) / 2 : G / 2, hi = G % 2 ? (G + 1) / 2 : G / 2;
  ok(home.every(function (h) { return h >= lo && h <= hi; }), label + ': home/away ' + (lo === hi ? lo + '–' + lo : lo + '–' + hi + ' or ' + hi + '–' + lo) + ' for every team');
  ok(!dupId && !self && !clash && !phantom, label + ': no duplicate games, no self games, no team twice on one day');
  ok(!outside && !offDay, label + ': every game between opening night and the finale, none on an off day (All-Star break, holidays)');
  var dl = s.calendar.tradeDeadline;
  ok(r.tradeDeadline === 'off' ? dl == null : (dl && Sn.compareDates(dl, Sn.addDays(cal.opening, -1)) >= 0 && Sn.compareDates(dl, cal.finale) <= 0), label + ': trade deadline inside the season (' + dl + ')');
  ok(Object.keys(s.teams).every(function (id) { var t = teams[idx[id]]; return t && s.teams[id].conference === t.conference && (s.teams[id].division || null) === (t.division || null); }), label + ': conferences and divisions kept on the season (standings, playoffs, awards)');
  var pairs = [];
  for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) pairs.push(m[i][j]);
  return { season: s, pair: { min: Math.min.apply(null, pairs), max: Math.max.apply(null, pairs) }, matrix: m, home: home };
}
function specialPairs(m) {
  var tally = {}, n = m.length;
  for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) tally[m[i][j]] = (tally[m[i][j]] || 0) + 1;
  var maj = Object.keys(tally).sort(function (a, b) { return tally[b] - tally[a]; })[0], out = {};
  for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) if (String(m[i][j]) !== maj) out[i + '-' + j] = true;
  return out;
}

/* --- A ---------------------------------------------------------------------------------------- */
console.log('A) rules');
(function () {
  var O = D.RULE_OPTIONS;
  ok(D.DEFAULT_RULES.schedulingMethod === 'conference' && D.DEFAULT_RULES.autoAdjustQuotas === 'on', 'defaults: Conference-Based, automatic adjustment on');
  ok(Object.keys(O.schedulingMethod).join() === 'conference,balanced,custom' && O.schedulingMethod.balanced.label === 'Balanced League', 'options: Conference-Based, Balanced League, Custom');
  ok(O.schedulingMethod.balanced.detail === 'Distributes regular-season games as evenly as possible across all franchises, regardless of conference or division alignment. Recommended for leagues with uneven conferences or unconventional league structures.', 'Balanced League carries the description');
  ok(!D.validateRules(rules({ schedulingMethod: 'whatever' })).valid && D.validateRules(rules({ schedulingMethod: 'balanced' })).valid, 'validation: unknown methods refused');
  ok(D.validateRules(rules({ schedulingMethod: 'balanced', seasonGames: 44 })).valid, 'Balanced League ignores the (unused) 16 / 36 quotas in a 44-game season');
  ok(!D.validateRules(rules({ schedulingMethod: 'custom', seasonGames: 44 })).valid, 'Custom still refuses quotas above the season length');
  ok(D.RULE_KEYS.indexOf('schedulingMethod') >= 0 && D.RULE_KEYS.indexOf('autoAdjustQuotas') >= 0 && D.RULE_TIMING.schedulingMethod === 'schedule' && D.RULE_TIMING.autoAdjustQuotas === 'schedule', 'scheduling rules: apply now only while the schedule can be rebuilt, else next season');
  ok(D.ruleValueLabel('schedulingMethod', 'balanced') === 'Balanced League' && !!D.RULE_LABELS.schedulingMethod, 'labels for the change log');
  // migration 76 -> 77
  var s = D.createDynasty({ leagueName: 'Migration', gmName: 'Migration GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'm1' }, F);
  var old = clone(s); delete old.league.rules.schedulingMethod; delete old.league.rules.autoAdjustQuotas; old.schemaVersion = 76;
  var mig = D.migrate(old);
  ok(mig.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION === 77 && mig.league.rules.schedulingMethod === 'conference' && mig.league.rules.autoAdjustQuotas === 'on', 'migration 76 -> 77: existing dynasties are Conference-Based');
  ok(JSON.stringify(mig.schedule) === JSON.stringify(s.schedule), 'migration leaves the generated schedule untouched');
  // presets
  var lc = P.leagueConfig({ leagueName: 'x' }, rules({ schedulingMethod: 'balanced', autoAdjustQuotas: 'off' }));
  ok(lc.rules.schedulingMethod === 'balanced' && lc.rules.autoAdjustQuotas === 'off', 'Save as Preset keeps the method and adjustment');
  var oldPreset = P.migrate({ category: 'league', config: { rules: (function () { var r = rules(); delete r.schedulingMethod; delete r.autoAdjustQuotas; return r; })() } });
  ok(oldPreset.config.rules.schedulingMethod === 'conference' && oldPreset.config.rules.autoAdjustQuotas === 'on', 'older presets load as Conference-Based');
  // timing: in season the change waits for next season
  var q = D.createDynasty({ leagueName: 'Timing', gmName: 'Timing GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: 't1' }, F);
  Sc.ensure(q); q.calendar.phase = 'regular-season';
  var res = D.changeRules(q, rules({ schedulingMethod: 'balanced' }));
  ok(res.ok && q.league.rules.schedulingMethod === 'conference' && D.nextSeasonRules(q).schedulingMethod === 'balanced', 'changed mid-season: takes effect next season, the current schedule stays');
})();

/* --- B ---------------------------------------------------------------------------------------- */
console.log('B) conference-based unchanged');
(function () {
  var base = league(30, 15, true).map(function (t, i) { return Object.assign({}, ALL[i]); });
  [[{}, '82 / 16 / 36'], [{ seasonGames: 58, divisionGames: 'auto', conferenceGames: 'auto' }, '58 automatic'], [{ seasonGames: 60, divisionGames: 12, conferenceGames: 28 }, '60 / 12 / 28']].forEach(function (x) {
    var r1 = rules(x[0]); delete r1.schedulingMethod; delete r1.autoAdjustQuotas;
    var a = Sc.generateSeason(saveFor('b', base, r1, 2026), 2026), b = Sc.generateSeason(saveFor('b', base, rules(Object.assign({ schedulingMethod: 'conference' }, x[0])), 2026), 2026);
    ok(JSON.stringify(a.games) === JSON.stringify(b.games), 'conference-based ' + x[1] + ': identical schedule to a save without the setting');
  });
  var v = verify('30 teams × 82 conference-based', saveFor('b2', base, rules(), 2026), 2026);
  ok(v && v.season.config.structure === 'standard' && v.season.config.schedulingMethod === 'conference', '30 × 82 keeps the exact NBA matrix (16 / 36 / 30)');
  var cu = Sc.generateSeason(saveFor('b3', base, rules({ schedulingMethod: 'custom' }), 2026), 2026);
  ok(cu.config.structure === 'standard', 'Custom with 16 / 36 on the standard league: the same exact NBA matrix');
})();

/* --- C ---------------------------------------------------------------------------------------- */
console.log('C) balanced league');
(function () {
  [[12, 6], [13, 6], [14, 7], [15, 7], [16, 8], [18, 9]].forEach(function (x) {
    var n = x[0], r = rules({ schedulingMethod: 'balanced', seasonGames: 44 });
    var label = n + ' teams × 44 balanced' + (x[1] * 2 !== n ? ' (' + x[1] + ' / ' + (n - x[1]) + ' conferences)' : '');
    var v = verify(label, saveFor('c' + n, league(n, x[1], false), r, 2026), 2026);
    if (!v) return;
    var f = 44 / (n - 1);
    ok(v.pair.min === Math.floor(f) && v.pair.max === Math.ceil(f), label + ': every opponent ' + (v.pair.min === v.pair.max ? v.pair.min : v.pair.min + '–' + v.pair.max) + ' times (44 / ' + (n - 1) + ' = ' + f.toFixed(2) + ')');
    ok(v.season.config.schedulingMethod === 'balanced', label + ': the season records its method');
  });
  // the spec example: 15 teams, 44 games = 14 × 3 + 2 extra opponents
  var v15 = verify('15 × 44 example', saveFor('c15b', league(15, 7, false), rules({ schedulingMethod: 'balanced', seasonGames: 44 }), 2027), 2027);
  if (v15) {
    var shape = v15.matrix.every(function (row, i) { var c3 = 0, c4 = 0; row.forEach(function (x, j) { if (i !== j) { if (x === 3) c3++; else if (x === 4) c4++; } }); return c3 === 12 && c4 === 2; });
    ok(shape, '15 × 44: every team plays 12 opponents 3 times and 2 different opponents 4 times (14 × 3 + 2 = 44), 22 home / 22 away');
  }
  verify('15 × 44 balanced, no conferences or divisions', saveFor('c15n', league(15, 15, false, true), rules({ schedulingMethod: 'balanced', seasonGames: 44 }), 2026), 2026);
  verify('15 × 44 balanced, divisions kept (7 / 8)', saveFor('c15d', league(15, 7, true), rules({ schedulingMethod: 'balanced', seasonGames: 44 }), 2026), 2026);
  verify('30 × 82 balanced', saveFor('c30', league(30, 15, true).map(function (t, i) { return Object.assign({}, ALL[i]); }), rules({ schedulingMethod: 'balanced' }), 2026), 2026);
  verify('15 × 44 balanced, single-calendar-year', saveFor('c15s', league(15, 7, false), rules({ schedulingMethod: 'balanced', seasonGames: 44, calendarFormat: 'single', openingDate: '05-15', tradeDeadlineDate: '07-25' }), 2026), 2026);
  verify('15 × 44 balanced with a preseason', saveFor('c15p', league(15, 7, false), rules({ schedulingMethod: 'balanced', seasonGames: 44, enablePreseason: 'on', preseasonGames: 4 }), 2026), 2026);
})();

/* --- D ---------------------------------------------------------------------------------------- */
console.log('D) extra matchups rotate');
(function () {
  [[15, 44], [13, 44], [16, 44]].forEach(function (x) {
    var save = saveFor('d' + x[0], league(x[0], Math.floor(x[0] / 2), false), rules({ schedulingMethod: 'balanced', seasonGames: x[1] }), 2026);
    save.schedule = { version: 1, seasons: {} };
    var mats = [];
    for (var Y = 2026; Y <= 2029; Y++) { var s = Sc.generateSeason(save, Y); var m = Sc.previousOf(save, Y + 1, save.teams).c; mats.push(m); void s; }
    var repeats = [], counts = [];
    for (var k = 1; k < mats.length; k++) {
      var a = specialPairs(mats[k - 1]), b = specialPairs(mats[k]), rep = Object.keys(b).filter(function (p) { return a[p]; }).length;
      repeats.push(rep); counts.push(Object.keys(b).length);
    }
    ok(repeats.every(function (z) { return z === 0; }), x[0] + ' × ' + x[1] + ': no pair gets the odd matchup two seasons running (' + counts[0] + ' special pairs a season; repeats ' + repeats.join('/') + ')');
  });
})();

/* --- E ---------------------------------------------------------------------------------------- */
console.log('E) odd season length: the extra home game alternates');
(function () {
  var save = saveFor('e', league(14, 7, false), rules({ schedulingMethod: 'balanced', seasonGames: 43 }), 2026);
  save.schedule = { version: 1, seasons: {} };
  var homes = [];
  for (var Y = 2026; Y <= 2028; Y++) { Sc.generateSeason(save, Y); homes.push(Sc.previousOf(save, Y + 1, save.teams).home); }
  var flips = 0, cnt = 0;
  for (var k = 1; k < homes.length; k++) homes[k].forEach(function (h, i) { cnt++; if ((h === 22) !== (homes[k - 1][i] === 22)) flips++; });
  ok(homes.every(function (hs) { return hs.every(function (h) { return h === 21 || h === 22; }) && hs.filter(function (h) { return h === 22; }).length === 7; }), '14 × 43: 21 or 22 home games, half the league each season');
  ok(flips === cnt, '14 × 43: every team switches between 22 and 21 home games from one season to the next (' + flips + ' / ' + cnt + ')');
  var conf = saveFor('e2', league(30, 15, true).map(function (t, i) { return Object.assign({}, ALL[i]); }), rules({ seasonGames: 81, divisionGames: 'auto', conferenceGames: 'auto' }), 2026);
  conf.schedule = { version: 1, seasons: {} };
  Sc.generateSeason(conf, 2026); var h1 = Sc.previousOf(conf, 2027, conf.teams).home;
  Sc.generateSeason(conf, 2027); var h2 = Sc.previousOf(conf, 2028, conf.teams).home;
  var f2 = h1.filter(function (h, i) { return (h === 41) !== (h2[i] === 41); }).length;
  ok(f2 >= 26, 'conference-based 30 × 81 also alternates where the matchups allow (' + f2 + ' / 30 switch)');
})();

/* --- F ---------------------------------------------------------------------------------------- */
console.log('F) mathematically impossible');
(function () {
  var r = rules({ schedulingMethod: 'balanced', seasonGames: 43 }), teams = league(15, 7, false);
  var an = Sc.analyze(teams, r, 2026), e = an.errors[0];
  ok(e && e.key === 'seasonGames' && /15 × 43/.test(e.text) && /42 or 44/.test(e.text), '15 × 43 refused with the reason and the nearest valid lengths ("' + (e && e.text) + '")');
  var threw = false; try { Sc.generateSeason(saveFor('f', teams, r, 2026), 2026); } catch (x) { threw = true; }
  ok(threw && r.seasonGames === 43, 'generation refuses too, and the season length is never changed silently');
  ok(Sc.distribution(teams, r, 2026) === null, 'the preview shows nothing for an impossible schedule');
})();

/* --- G ---------------------------------------------------------------------------------------- */
console.log('G) custom with uneven conferences');
(function () {
  var teams = league(15, 7, false);
  var on = rules({ schedulingMethod: 'custom', seasonGames: 44, divisionGames: 'auto', conferenceGames: 20 });
  var an = Sc.analyze(teams, on, 2026);
  ok(!an.errors.length && an.warnings.some(function (w) { return /Adjusted for this league’s structure/.test(w) && /interconference games 21–24/.test(w) && /Every team still plays 44 games/.test(w); }), '7 / 8 conferences, 20 conference games, adjustment on: accepted, with the adjustment shown (' + an.warnings.join(' ') + ')');
  var v = verify('custom 15 × 44 adjusted', saveFor('g1', teams, on, 2026), 2026);
  if (v) {
    var inter = teams.map(function (t, i) { var c = 0; teams.forEach(function (u, j) { if (u.conference !== t.conference) c += v.matrix[i][j]; }); return c; });
    var east = inter.filter(function (x, i) { return teams[i].conference === 'east'; }), west = inter.filter(function (x, i) { return teams[i].conference === 'west'; });
    ok(east.every(function (x) { return x === 24; }) && west.every(function (x) { return x === 21; }), 'the smallest adjustment: the 7 East teams keep 24 interconference games, the 8 West teams get 21 (7 × 24 = 8 × 21)');
  }
  var off = rules({ schedulingMethod: 'custom', autoAdjustQuotas: 'off', seasonGames: 44, divisionGames: 'auto', conferenceGames: 20 });
  var a2 = Sc.analyze(teams, off, 2026);
  ok(a2.errors.length && /uneven \(7 and 8 teams\)/.test(a2.errors[0].text) && /Automatically Adjust Scheduling Quotas/.test(a2.errors[0].text), 'adjustment off: refused with the conflict explained and the ways out');
  var cb = Sc.analyze(teams, rules({ seasonGames: 44, divisionGames: 'auto', conferenceGames: 20 }), 2026);
  ok(cb.errors.length && /Balanced League/.test(cb.errors[0].text), 'conference-based: refused as before, now pointing to Balanced League / Custom');
  ok(Sc.analyze(teams, rules({ schedulingMethod: 'custom', seasonGames: 44, divisionGames: 'auto', conferenceGames: -2 }), 2026).errors.length, 'adjustment never accepts invalid numbers');
  // a 31-team league after expansion (15 East / 16 West, a 6-team Pacific)
  var L31 = ALL.slice(0, 30).map(function (t) { return Object.assign({}, t); }).concat([Object.assign({}, ALL[30], { conference: 'west', division: 'pacific' })]);
  var a31 = Sc.analyze(L31, rules({ schedulingMethod: 'custom' }), 2026);
  ok(!a31.errors.length && a31.warnings.some(function (w) { return /Adjusted/.test(w); }), '31 teams, 82 / 16 / 36 Custom: accepted with adjustments (' + a31.warnings.filter(function (w) { return /Adjusted/.test(w); })[0] + ')');
  verify('custom 31 × 82 adjusted', saveFor('g31', L31, rules({ schedulingMethod: 'custom' }), 2026), 2026);
  ok(!!Sc.analyze(L31, rules(), 2026).errors.length, 'the same league is refused by conference-based (exact quotas)');
})();

/* --- H ---------------------------------------------------------------------------------------- */
console.log('H) expansion 15 -> 16');
(function () {
  var save = saveFor('h', league(15, 7, false), rules({ schedulingMethod: 'balanced', seasonGames: 44 }), 2026);
  save.schedule = { version: 1, seasons: {} };
  Sc.generateSeason(save, 2026);
  var before = JSON.stringify(save.schedule.seasons[2026]);
  save.teams = save.teams.concat([Object.assign({}, ALL[15], { conference: 'east', division: null })]);
  var p = Sc.previousOf(save, 2027, save.teams);
  ok(p && p.c[15] === null && p.home[15] === null, 'the new franchise has no previous season (no rotation history)');
  var v = verify('16 × 44 after expansion', save, 2027);
  ok(v && v.season.config.teams === 16 && v.pair.min === 2 && v.pair.max === 3, 'the next season includes the new franchise with no quota changes (opponents 2–3 times)');
  ok(JSON.stringify(save.schedule.seasons[2026]) === before && save.schedule.seasons[2026].config.teams === 15, 'the 15-team season and its games are untouched');
})();

/* --- I ---------------------------------------------------------------------------------------- */
console.log('I) distribution preview');
(function () {
  var teams = league(15, 7, false), d = Sc.distribution(teams, rules({ schedulingMethod: 'balanced', seasonGames: 44 }), 2026);
  ok(d && d.teams === 15 && d.games === 44 && d.home.min === 22 && d.home.max === 22 && d.away.min === 22 && d.opponents.min === 14 && d.perOpponent.min === 3 && d.perOpponent.max === 4 && d.leagueGames === 330,
    'preview: 15 teams, 44 games, 22 home / 22 away, 14 opponents, 3–4 each, 330 league games');
  var row = d && d.rows[0];
  ok(row && row.opponents.length === 14 && row.opponents.every(function (o) { return o.games === o.home + o.away && o.conference; }) && row.home + row.away === 44, 'per-franchise breakdown: opponent, matchups, home, away, conference');
  var cd = Sc.distribution(league(30, 15, true).map(function (t, i) { return Object.assign({}, ALL[i]); }), rules(), 2026);
  ok(cd && cd.perOpponent.min === 2 && cd.perOpponent.max === 4 && cd.home.min === 41, 'conference-based preview: the NBA spread (2–4 per opponent)');
  var ad = Sc.distribution(teams, rules({ schedulingMethod: 'custom', seasonGames: 44, divisionGames: 'auto', conferenceGames: 20 }), 2026);
  ok(ad && ad.warnings.some(function (w) { return /Adjusted/.test(w); }), 'custom preview carries the adjustment warning shown before saving');
})();

/* --- J ---------------------------------------------------------------------------------------- */
console.log('J) a balanced 15-team dynasty played through the regular season');
(function () {
  var Sim = require(R + '/scripts/game-sim.js'), St = require(R + '/scripts/standings.js');
  var teams = league(15, 7, false).map(function (t) { var x = Object.assign({}, t); delete x.fullName; x.division = x.conference === 'east' ? 'atlantic' : 'pacific'; return x; });   // one division per conference
  var s;
  try {
    s = D.createDynasty({ leagueName: 'Balanced 15', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: teams[0].id, seed: 'bal-15', teams: teams,
      rules: rules({ schedulingMethod: 'balanced', seasonGames: 44, playoffRounds: 2, playoffSeries: '5,7' }) }, F);
  } catch (e) { ok(false, 'a 15-team balanced dynasty is created (' + e.message + ')'); return; }
  var se = Sc.season(s);
  ok(se && se.games.filter(function (g) { return g.phase === 'regular'; }).length === 330 && se.config.schedulingMethod === 'balanced', 'created: 330 regular-season games, Balanced League');
  ok(D.validateDynasty(s).valid, 'the new dynasty validates');
  var Y = s.calendar.seasonYear, guard = 0;
  while (Sc.season(s, Y).games.some(function (g) { return g.phase === 'regular' && g.status !== 'final'; }) && guard++ < 400) Sim.advanceDay(s);
  var reg = Sc.season(s, Y).games.filter(function (g) { return g.phase === 'regular'; });
  ok(reg.every(function (g) { return g.status === 'final' && g.homeScore !== g.awayScore; }), 'every regular-season game simulated (' + reg.length + ')');
  var st = St.compute(s, Y), rows = st && st.teams ? Object.keys(st.teams).map(function (k) { return st.teams[k]; }) : [];
  ok(rows.length === 15 && rows.every(function (r0) { return r0.w + r0.l === 44; }), 'standings: every team 44 games played');
  ok(st && st.conferences && st.conferences.length === 2 && st.conferences.some(function (c) { return c.order.length === 7; }) && st.conferences.some(function (c) { return c.order.length === 8; }), 'standings keep the 7 / 8 conferences');
  guard = 0;
  while (!(Sc.season(s, Y).series || []).length && guard++ < 20) Sim.advanceDay(s);
  var series = Sc.season(s, Y).series || [];
  ok(series.length > 0, 'the playoffs begin from the balanced standings (' + series.length + ' series)');
  var TH = require(R + '/scripts/team-history.js');
  var hr = s.teams.map(function (t) { return TH.seasonRow(s, t.id, Y); });
  ok(hr.every(function (h) { return h && h.gp === 44 && h.confSize === (h.identity.conference === 'east' ? 7 : 8); }), 'team history: every franchise’s season row shows 44 games and its 7- or 8-team conference finish');
  ok(D.validateDynasty(s).valid, 'the save validates after the season');
})();

/* --- K ---------------------------------------------------------------------------------------- */
console.log('K) an impossible division layout is explained quickly');
(function () {
  // 32 teams, the West in an 11-team and a 5-team division: 36 non-division conference games can't work
  var teams = ALL.slice(0, 32).map(function (t, i) { var x = Object.assign({}, t); if (x.conference === 'west') x.division = i % 3 ? 'northwest' : 'southwest'; return x; });
  var west = teams.filter(function (t) { return t.conference === 'west'; }), nw = west.filter(function (t) { return t.division === 'northwest'; }).length;
  var t1 = Date.now(), errs = Sc.validateConfig(teams, rules({}), 2025), ms = Date.now() - t1;
  ok(errs.length && /Northwest division has \d+ of its conference/.test(errs[0]), 'refused with the reason (' + nw + ' of ' + west.length + ' West teams in one division): ' + (errs[0] || '').slice(0, 120));
  ok(ms < 3000, 'in ' + ms + ' ms');
  ok(Sc.validateConfig(teams, rules({ schedulingMethod: 'balanced' }), 2025).length === 0, 'Balanced League schedules the same league');
})();

console.log((fails ? fails + ' of ' + total + ' check(s) FAILED' : 'All ' + total + ' scheduling-method checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
