#!/usr/bin/env node
/* ==========================================================================
   HOOPS DYNASTY — schedule validation utility (development only)
   Generates many regular-season schedules with the real generator and
   reports mandatory-constraint results and optimization targets.

     node tools/validate-schedule.js [count=100] [--games=82] [--teams=30]
       [--b2b=standard] [--calendar=standard] [--density=modern] [--travel=on]

   Mandatory (any failure exits 1): games per team, home/away, exact NBA
   distribution for the standard league, no self games, no same-day games,
   density limits, unique ids. Targets are reported, never hidden.
   ========================================================================== */
'use strict';
var Sc = require('../scripts/schedule.js');
var Sn = require('../scripts/season.js');
var T = require('../scripts/teams.js');
var F = require('../data/franchises.js');
var Geo = require('../data/geo.js');

var args = process.argv.slice(2);
var COUNT = Number(args.filter(function (a) { return /^\d+$/.test(a); })[0] || 100);
function opt(name, def) { var a = args.filter(function (x) { return x.indexOf('--' + name + '=') === 0; })[0]; return a ? a.split('=')[1] : def; }
var rules = {
  seasonGames: Number(opt('games', 82)), playoffFormat: 'play-in', seriesLength: 7, enablePreseason: 'on', preseasonGames: 4, scheduleFormat: opt('format', 'nba'),
  backToBacks: opt('b2b', 'standard'), seasonCalendar: opt('calendar', 'standard'), allStarBreak: opt('asb', 'on'), holidayGames: 'on',
  travelOptimization: opt('travel', 'on'), densityRules: opt('density', 'modern')
};
var teamCount = Number(opt('teams', 30));
var base = T.defaultLeague().concat(F.EXPANSION.map(T.fromFranchise)).slice(0, teamCount).map(function (t) {
  var n = T.normalize(t); n.fullName = T.fullName(n); return n;
});

function stats(list) {
  var s = list.slice().sort(function (a, b) { return a - b; });
  var sum = s.reduce(function (a, b) { return a + b; }, 0);
  return { min: s[0], max: s[s.length - 1], avg: Math.round(sum / s.length * 100) / 100, p10: s[Math.floor(s.length * 0.1)], p90: s[Math.floor(s.length * 0.9)] };
}

var failures = [], times = [], attempts = [];
var b2b = [], restHist = {}, homeStand = [], roadTrip = [], travel = [], adv = [], dis = [], opening = [], finale = [], perDay = [];
var b2bTravel = [], longB2B = 0, threeInFour = 0, fourInSix = 0, extended = 0, spread = [];
var monthsHome = [];

for (var k = 0; k < COUNT; k++) {
  var save = { id: 'validate-' + k, teams: base, league: { rules: rules }, calendar: { seasonYear: 2025 + (k % 12), currentDate: '2025-10-01', startYear: 2025 } };
  var Y = save.calendar.seasonYear;
  var t0 = Date.now(), season;
  try { season = Sc.generateSeason(save, Y); } catch (e) { failures.push('#' + k + ': ' + e.message); continue; }
  times.push(Date.now() - t0); attempts.push(season.config.attempts);
  var reg = season.games.filter(function (g) { return g.phase === 'regular'; });
  var ids = {};
  season.games.forEach(function (g) { if (ids[g.id]) failures.push('#' + k + ' duplicate id ' + g.id); ids[g.id] = 1; });
  if (teamCount === 30 && rules.seasonGames === 82 && reg.length !== 1230) failures.push('#' + k + ' has ' + reg.length + ' games');
  opening.push(reg.filter(function (g) { return g.date === season.calendar.opening; }).length);
  finale.push(reg.filter(function (g) { return g.date === season.calendar.finale; }).length);
  var byDate = {};
  reg.forEach(function (g) { byDate[g.date] = (byDate[g.date] || 0) + 1; });
  Object.keys(byDate).forEach(function (d) { perDay.push(byDate[d]); });
  base.forEach(function (t) {
    var list = reg.filter(function (g) { return g.homeId === t.id || g.awayId === t.id; });
    var home = list.filter(function (g) { return g.homeId === t.id; }).length;
    if (list.length !== rules.seasonGames) failures.push('#' + k + ' ' + t.fullName + ' plays ' + list.length);
    if (Math.abs(home - (list.length - home)) > 1) failures.push('#' + k + ' ' + t.fullName + ' home ' + home);
    if (list.some(function (g) { return g.homeId === g.awayId; })) failures.push('#' + k + ' self game');
    var o = Sc.overview(save, Y, t.id);
    if (season.config.structure === 'standard' && (o.division !== 16 || o.conference !== 52 || o.interconference !== 30)) failures.push('#' + k + ' ' + t.fullName + ' distribution ' + o.division + '/' + o.conference + '/' + o.interconference);
    b2b.push(o.backToBacks); homeStand.push(o.longestHomeStand); roadTrip.push(o.longestRoadTrip); travel.push(o.travelMiles);
    adv.push(o.restAdvantage); dis.push(o.restDisadvantage); spread.push(o.restAdvantage - o.restDisadvantage);
    if (o.longestHomeStand >= 6 || o.longestRoadTrip >= 6) extended++;
    var nums = list.map(function (g) { return Sn.dayNumber(g.date); });
    for (var i = 1; i < nums.length; i++) {
      var gap = nums[i] - nums[i - 1] - 1;
      if (gap > 7) gap = '8+';
      restHist[gap] = (restHist[gap] || 0) + 1;
      if (nums[i] === nums[i - 1]) failures.push('#' + k + ' two games one day');
      if (i >= 2 && nums[i] - nums[i - 2] === 2) failures.push('#' + k + ' ' + t.fullName + ' 3 straight days');
      if (i >= 2 && nums[i] - nums[i - 2] <= 3) threeInFour++;
      if (i >= 3 && nums[i] - nums[i - 3] <= 5) fourInSix++;
      if (nums[i] - nums[i - 1] === 1) {
        var m = Geo.miles(Geo.forTeam(base.filter(function (x) { return x.id === list[i - 1].homeId; })[0]), Geo.forTeam(base.filter(function (x) { return x.id === list[i].homeId; })[0]));
        b2bTravel.push(m); if (m > 1500) longB2B++;
      }
    }
    var dens = Sc.DENSITY[rules.densityRules];
    for (var a = 0; a < nums.length; a++) dens.windows.forEach(function (w) {
      var c = 0; for (var b = a; b < nums.length && nums[b] - nums[a] < w[0]; b++) c++;
      if (c > w[1]) failures.push('#' + k + ' ' + t.fullName + ' ' + c + ' games in ' + w[0] + ' days');
    });
    // home games spread across both halves of the season
    var half = list.length / 2;
    monthsHome.push(list.slice(0, half).filter(function (g) { return g.homeId === t.id; }).length);
  });
  if (process.stdout.isTTY) process.stdout.write('\r' + (k + 1) + '/' + COUNT);
}

console.log('\nRules: ' + JSON.stringify(rules) + ' · teams ' + teamCount);
console.log('Schedules generated: ' + times.length + '/' + COUNT);
console.log('Generation time (ms): ' + JSON.stringify(stats(times)) + ' · attempts ' + JSON.stringify(stats(attempts)));
console.log('MANDATORY failures: ' + failures.length);
failures.slice(0, 15).forEach(function (f) { console.log('  ' + f); });
console.log('Back-to-backs per team: ' + JSON.stringify(stats(b2b)) + '  (target ~13–16, league avg ~14–15 for standard)');
var totalRest = Object.keys(restHist).reduce(function (s, k2) { return s + restHist[k2]; }, 0);
console.log('Rest days between games: ' + Object.keys(restHist).sort().map(function (k2) { return k2 + ':' + (restHist[k2] / totalRest * 100).toFixed(1) + '%'; }).join(' '));
console.log('3-in-4 stretches/team: ' + (threeInFour / (times.length * teamCount)).toFixed(1) + ' · 4-in-6: ' + (fourInSix / (times.length * teamCount)).toFixed(1));
console.log('Longest home stand: ' + JSON.stringify(stats(homeStand)) + ' · longest road trip: ' + JSON.stringify(stats(roadTrip)) + ' · teams with a 6+ stretch: ' + (extended / (times.length * teamCount) * 100).toFixed(0) + '%');
console.log('Home games in first half of schedule: ' + JSON.stringify(stats(monthsHome)) + ' (of ~' + rules.seasonGames / 2 + ')');
console.log('Travel miles per team: ' + JSON.stringify(stats(travel)));
console.log('Back-to-back travel miles: ' + JSON.stringify(stats(b2bTravel.length ? b2bTravel : [0])) + ' · over 1,500 mi: ' + longB2B);
console.log('Rest advantage games: ' + JSON.stringify(stats(adv)) + ' · disadvantage: ' + JSON.stringify(stats(dis)) + ' · net: ' + JSON.stringify(stats(spread)));
console.log('Opening night games: ' + JSON.stringify(stats(opening)) + ' · final day games: ' + JSON.stringify(stats(finale)) + ' · games per game-day: ' + JSON.stringify(stats(perDay)));
process.exit(failures.length ? 1 : 0);
