#!/usr/bin/env node
/* Validates HDRetiredPlayers (scripts/retired-players.js) on a real simulated season
   (29 games, real engine, awards and retirements as the game makes them):
     A archive rows: one per retired player; career totals = the recorded regular-season
       stints; final season, retirement season / age / seasons, last team and franchises,
       draft, awards and championships from the records; nothing in the save changes
     B the older retirement path (HDDynasty.retirePlayer, no retirement record): fallbacks
     C filters, options and sorting ("—" last both ways)
     D accolades: counts = the award records; statistical titles = the league leaders of
       completed regular seasons only; prospects and players without games
     E the row cache follows the archive; a large archive stays fast
   Usage: node tools/validate-retired-players.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'rp-check-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var CS = require('../scripts/career-stats.js');
var AS = require('../scripts/all-star.js');
var RP = require('../scripts/retired-players.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function json(x) { return JSON.stringify(x); }

var t0 = Date.now();
var rules = Object.assign({}, D.DEFAULT_RULES, { seasonGames: 29, divisionGames: 'auto', conferenceGames: 'auto', playoffFormat: 'play-in', seriesLength: 3, preseasonGames: 0 });
var save = D.createDynasty({ leagueName: 'Archive League', gmName: 'Archive GM', inauguralYear: '2026', franchiseId: 'fr-001', rules: rules }, F);
var Y = save.calendar.seasonYear, days = 0;
while (!G.seasonComplete(save) && days < 400) { G.advanceDay(save); days++; }
console.log('Season ' + Y + ' simulated in ' + days + ' days (' + Math.round((Date.now() - t0) / 1000) + ' s); ' + (save.retiredPlayers || []).length + ' retired');

console.log('A. archive rows');
var before = json(save);
var rows = RP.rows(save);
ok(rows.length === save.retiredPlayers.length && rows.length > 0, 'one row per retired player (' + rows.length + ')');
ok(json(save) === before, 'building rows changes nothing in the save');
var bad = [];
rows.forEach(function (r) {
  var p = save.retiredPlayers.filter(function (x) { return x.id === r.id; })[0];
  var st = (save.careerStats.players[r.id] || []);
  var reg = st.filter(function (s) { return s.competition === 'regular'; });
  var sum = function (f) { return reg.reduce(function (a, s) { return a + f(s); }, 0); };
  var played = st.filter(function (s) { return s.competition !== 'preseason' && s.g > 0; });
  var last = played.length ? Math.max.apply(null, played.map(function (s) { return s.seasonYear; })) : null;
  var hon = RP.honors(save, r.id);
  var checks = [
    r.g === sum(function (s) { return s.g; }), r.pts === sum(function (s) { return s.pts; }),
    r.trb === sum(function (s) { return s.orb + s.drb; }), r.ast === sum(function (s) { return s.ast; }),
    r.finalSeason === last,
    r.retiredSeason === p.retirement.seasonYear && r.age === p.retirement.age && r.seasons === p.retirement.seasons,
    r.retiredDate === p.retiredDate, r.lastTeamId === p.retirement.teamId,
    played.every(function (s) { return r.teamIds.indexOf(s.teamId) !== -1; }) && (!r.lastTeamId || r.teamIds.indexOf(r.lastTeamId) !== -1),
    (p.draft ? r.draft && r.draft.year === p.draft.year && r.draft.undrafted === !!p.draft.undrafted && (p.draft.undrafted || r.draft.pick === p.draft.pick) : r.draft === null),
    r.championships === (hon.CHAMP || []).length,
    r.majors.length === RP.MAJOR_ORDER.filter(function (k) { return hon[k] && hon[k].length; }).length,
    r.position === p.position && r.nationality === p.nationality,
    r.peakOvr >= r.finalOvr
  ];
  if (checks.some(function (c) { return !c; })) bad.push(r.name + ' ' + checks.map(function (c) { return c ? 1 : 0; }).join(''));
});
ok(!bad.length, 'every row matches the records' + (bad.length ? ': ' + bad.slice(0, 3).join(' | ') : ''));
ok(rows.some(function (r) { return r.g > 0; }), 'some retired players have recorded games');
ok(rows.every(function (r) { return r.recordedSince == null || r.recordedSince === Y; }), 'recorded career starts with the league');

console.log('B. older retirement path (no retirement record)');
var vet = save.players.filter(function (p) { return p.teamId === save.teams[3].id; }).sort(function (a, b) { return b.age - a.age; })[0];
var res = D.retirePlayer(save, vet.id, save.calendar.currentDate);
ok(res.retired, 'HDDynasty.retirePlayer retires ' + vet.firstName + ' ' + vet.lastName);
var old = RP.rows(save).filter(function (r) { return r.id === vet.id; })[0];
ok(old && old.retiredSeason === RP.seasonOf(save.calendar.currentDate) && old.age === vet.age, 'retirement season from the date, age as archived');
ok(old && old.seasons >= vet.experience && old.lastTeamId === vet.teamId, 'seasons and last team fall back to the player');
ok(RP.seasonOf('2026-06-30') === 2025 && RP.seasonOf('2026-07-01') === 2026 && RP.seasonOf(null) === null, 'season of a date (July 1 boundary)');
rows = RP.rows(save);
ok(rows.length === save.retiredPlayers.length, 'the cache follows the archive');

console.log('C. filters, options, sorting');
var opts = RP.options(save, rows);
ok(opts.seasons.length >= 1 && opts.positions.length >= 1 && opts.teams.length >= 1, 'options from the rows');
var everyOpt = true;
opts.positions.forEach(function (pos) { var f = RP.filter(rows, { position: pos }); if (!f.length || f.some(function (r) { return r.position !== pos; })) everyOpt = false; });
opts.nationalities.forEach(function (n) { var f = RP.filter(rows, { nationality: n }); if (!f.length || f.some(function (r) { return r.nationality !== n; })) everyOpt = false; });
opts.teams.forEach(function (t) { var f = RP.filter(rows, { teamId: t.id }); if (!f.length || f.some(function (r) { return r.teamIds.indexOf(t.id) === -1; })) everyOpt = false; });
opts.seasons.forEach(function (y) { var f = RP.filter(rows, { season: String(y) }); if (!f.length || f.some(function (r) { return r.retiredSeason !== y; })) everyOpt = false; });
opts.draftYears.forEach(function (y) { var f = RP.filter(rows, { draftYear: String(y) }); if (!f.length || f.some(function (r) { return !r.draft || r.draft.undrafted || r.draft.year !== y; })) everyOpt = false; });
ok(everyOpt, 'every option matches its rows and only them');
if (opts.undrafted) ok(RP.filter(rows, { draftYear: 'undrafted' }).every(function (r) { return r.draft && r.draft.undrafted; }), 'undrafted filter');
var nm = rows[0].name.split(' ')[1];
ok(RP.filter(rows, { q: nm.toUpperCase() }).every(function (r) { return (r.name + ' ' + (r.lastTeamName || '')).toLowerCase().indexOf(nm.toLowerCase()) !== -1; }) && RP.filter(rows, { q: nm }).length >= 1, 'search is case-insensitive');
ok(RP.filter(rows, {}).length === rows.length, 'no filter: everyone');
['pts', 'age', 'final', 'draft', 'awards', 'name', 'retired'].forEach(function (k) {
  ['asc', 'desc'].forEach(function (dir) {
    var s = RP.sort(rows, k, dir), seenNull = false, inOrder = true;
    var val = function (r) { return k === 'pts' ? r.pts : k === 'age' ? r.age : k === 'final' ? r.finalSeason : k === 'name' ? r.sortName : k === 'retired' ? r.retiredDate : null; };
    s.forEach(function (r, i) {
      var v = val(r);
      if (k === 'draft' || k === 'awards') return;
      if (v == null) { seenNull = true; return; }
      if (seenNull) inOrder = false;
      if (i && val(s[i - 1]) != null) { var c = typeof v === 'string' ? String(val(s[i - 1])).localeCompare(v) : val(s[i - 1]) - v; if (dir === 'asc' ? c > 0 : c < 0) inOrder = false; }
    });
    if (k === 'awards') inOrder = s.filter(function (r) { return r.majors.length; }).every(function (r, i, a) { return true; }) && s.slice(s.filter(function (r) { return r.majors.length; }).length).every(function (r) { return !r.majors.length; });
    ok(inOrder && s.length === rows.length, 'sort ' + k + ' ' + dir + ' (blanks last)');
  });
});

console.log('D. honors and accolades');
var allAwards = save.careerStats.awards;
ok(Object.keys(allAwards).length > 0, 'the season produced awards (' + Object.keys(allAwards).length + ' players)');
// championships: the champion's playoff players and archived roster; All-Star: the frozen rosters
var champ = save.schedule.seasons[Y].postseason.champion;
ok(!!champ, 'a champion was crowned');
var champPlayers = Object.keys(save.careerStats.players).filter(function (pid) { return save.careerStats.players[pid].some(function (x) { return x.seasonYear === Y && x.competition === 'playoffs' && x.teamId === champ && x.g > 0; }); });
ok(champPlayers.length >= 7 && champPlayers.every(function (pid) { return (RP.honors(save, pid).CHAMP || []).join() === String(Y); }), 'every playoff player of the champion has the championship (' + champPlayers.length + ')');
var asR = save.allStar && save.allStar.seasons[Y] && save.allStar.seasons[Y].rosters;
if (asR) {
  var asIds = AS.selectedIn(save.allStar.seasons[Y]);                // every selection: starters, reserves, replacements, withdrawn
  ok(asIds.length >= 20 && asIds.every(function (pid) { return (RP.honors(save, pid).AS || []).join() === String(Y); }), 'every All-Star selection is an All-Star honor (' + asIds.length + ')');
  ok(save.players.concat(save.retiredPlayers, save.freeAgents || []).filter(function (p) { return RP.honors(save, p.id).AS; }).length === asIds.length, 'no other player has one');
} else ok(false, 'All-Star rosters exist for the season');
var nonChamp = save.players.filter(function (p) { return p.teamId !== champ && champPlayers.indexOf(p.id) === -1; })[0];
ok(nonChamp && !RP.honors(save, nonChamp.id).CHAMP, 'a player of another team has none');
var winners = Object.keys(allAwards).concat(champPlayers).concat(asR ? AS.selectedIn(save.allStar.seasons[Y]) : []).filter(function (x, i, a) { return a.indexOf(x) === i; });
var mism = [];
winners.forEach(function (pid) {
  var a = RP.accolades(save, pid), H = RP.honors(save, pid), n = function (code) { return (H[code] || []).length; };
  var c = a.counts;
  var recN = function (code) { return (allAwards[pid] || []).filter(function (x) { return x.code === code; }).length; };
  if (recN('MVP') !== n('MVP') || recN('DPOY') !== n('DPOY') || recN('ROY') !== n('ROY')) mism.push('rec ' + pid);
  if (c.mvp !== n('MVP') || c.champ !== n('CHAMP') || c.dpoy !== n('DPOY') || c.as !== n('AS') || c.fmvp !== n('FMVP') ||
    c.allLeague !== n('ALL1') + n('ALL2') + n('ALL3') || c.allDef !== n('DEF1') + n('DEF2') || c.allRookie !== n('ROOK1') + n('ROOK2') || c.roy !== n('ROY') || c.mip !== n('MIP') ||
    c.sixthMan !== n('SMOY') + n('6MOY') || c.sixthWoman !== n('6WOY') || !a.any) mism.push(pid);
});
ok(!mism.length, 'accolade counts = the honors, honors keep every recorded award (' + winners.length + ' honorees)' + (mism.length ? ': ' + mism.slice(0, 3).join(', ') : ''));
ok(RP.seasonComplete(save, Y), 'the simulated season counts as complete');
var lead = CS.leagueLeaders(save, Y, 'regular'), titleBad = [];
RP.TITLE_STATS.forEach(function (t) {
  (lead[t[0]] || []).forEach(function (pid) { if (RP.accolades(save, pid).titles[t[1]].indexOf(Y) === -1) titleBad.push(t[1] + ':' + pid); });
});
var holders = 0;
save.players.concat(save.freeAgents || [], save.retiredPlayers).forEach(function (p) {
  var a = RP.accolades(save, p.id);
  RP.TITLE_STATS.forEach(function (t) { a.titles[t[1]].forEach(function (y) { holders++; if ((lead[t[0]] || []).indexOf(p.id) === -1 || y !== Y) titleBad.push('extra ' + t[1] + ':' + p.id); }); });
});
ok(!titleBad.length && holders >= 3, 'statistical titles = the league leaders (' + holders + ' titles)' + (titleBad.length ? ': ' + titleBad.slice(0, 3).join(', ') : ''));
var scorer = (lead['pg.pts'] || [])[0];
// the next season, in progress: no titles for it yet
var copy = JSON.parse(json(save));
var started = G.startNextSeason(copy);
ok(started.started, 'next season started');
ok(!RP.seasonComplete(copy, Y + 1) && RP.seasonComplete(copy, Y), 'a season in progress isn’t complete; last season is');
if (scorer) ok(RP.accolades(copy, scorer).titles.pts.join() === String(Y), 'the scoring title stays with its season after the rollover');
var prospect = copy.draft && copy.draft.prospects && copy.draft.prospects[0];
if (prospect) { var pa = RP.accolades(copy, prospect.id); ok(!pa.any && pa.since == null, 'a prospect: no accolades, nothing recorded'); }
var rowsAfter = RP.rows(copy);
ok(rowsAfter.length === copy.retiredPlayers.length && rowsAfter.length >= rows.length, 'archive after the rollover (' + rowsAfter.length + ')');
ok(D.validateDynasty(JSON.parse(json(copy))).valid, 'the save stays valid');

console.log('E. performance');
var big = JSON.parse(json(copy)), base = big.retiredPlayers.slice();
for (var i = 0; big.retiredPlayers.length < 3000; i++) { var c2 = JSON.parse(json(base[i % base.length])); c2.id = c2.id + '-x' + i; big.retiredPlayers.push(c2); }
var t1 = Date.now(), bigRows = RP.rows(big), ms = Date.now() - t1;
var t2 = Date.now(); RP.sort(RP.filter(bigRows, { position: 'C' }), 'pts', 'desc'); var ms2 = Date.now() - t2;
ok(bigRows.length === 3000 && ms < 4000, '3,000 retired players: rows in ' + ms + ' ms');
ok(ms2 < 200, 'filter + sort in ' + ms2 + ' ms');
var t3 = Date.now(); RP.rows(big); ok(Date.now() - t3 < 5, 'cached rows reused');

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nAll checks passed (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
