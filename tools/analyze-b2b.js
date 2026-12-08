#!/usr/bin/env node
/* Back-to-back distribution report for generated schedules.
   Creates N new dynasties (each generates its own first season) and measures
   every franchise's regular-season back-to-backs:
     - first back-to-back: game number and days after opening night
     - opening week: share of teams with a back-to-back in the first 7 days
       (and in their first two games)
     - total per team (82 games): mean, range, share inside 13–16
     - per month: share of team-months with none / with 3+
     - spacing between sets (days): mean, coefficient of variation, share under 4 days,
       two sets within 10 days, longest gap without one
     - identical patterns: team pairs (same season) with the same back-to-back days
   node tools/analyze-b2b.js [dynasties=50] [--json]                                           */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var Season = require('../scripts/season.js');

var N = Number(process.argv[2]) || 50, asJson = process.argv.indexOf('--json') !== -1;

function stats(arr) {
  var n = arr.length, m = arr.reduce(function (a, b) { return a + b; }, 0) / n;
  var sd = Math.sqrt(arr.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / n);
  var s = arr.slice().sort(function (a, b) { return a - b; });
  return { mean: m, sd: sd, min: s[0], p10: s[Math.floor(n * 0.1)], median: s[Math.floor(n / 2)], p90: s[Math.floor(n * 0.9)], max: s[n - 1] };
}
function pct(x) { return (100 * x).toFixed(1) + '%'; }

var firstGame = [], firstDay = [], totals = [], openWeek = 0, firstTwo = 0, teamsSeen = 0;
var monthNone = 0, monthFew = 0, monthMany = 0, teamMonths = 0, monthSpread = [], gaps = [], cvs = [], shortGap = 0, twoIn10 = 0, longest = [];
var win14 = [], dupPairs = 0, pairsSeen = 0, firstNov = 0, threeConsec = 0;
var firstByDynasty = [];

for (var k = 0; k < N; k++) {
  var save = D.createDynasty({ leagueName: 'B2B League', gmName: 'B2B GM', inauguralYear: String(2026 + (k % 5)), franchiseId: 'fr-001' }, F);
  var Y = save.calendar.seasonYear, s = save.schedule.seasons[Y];
  var reg = s.games.filter(function (g) { return g.phase === 'regular'; });
  var opening = reg.map(function (g) { return g.date; }).sort()[0];
  var patterns = [], firsts = [];
  Object.keys(s.teams).forEach(function (t) {
    var days = reg.filter(function (g) { return g.homeId === t || g.awayId === t; }).map(function (g) { return Season.daysBetween(opening, g.date); }).sort(function (a, b) { return a - b; });
    var b2b = [];                                     // day index of each second night
    for (var i = 1; i < days.length; i++) {
      if (days[i] - days[i - 1] === 1) b2b.push({ day: days[i], game: i + 1 });
      if (i >= 2 && days[i] - days[i - 2] === 2) threeConsec++;
    }
    teamsSeen++;
    totals.push(b2b.length);
    if (b2b.length) {
      firstGame.push(b2b[0].game); firstDay.push(b2b[0].day); firsts.push(b2b[0].day);
      if (b2b[0].day <= 6) openWeek++;
      if (b2b[0].game === 2) firstTwo++;
      var fd = Season.addDays(opening, b2b[0].day);
      if (Number(fd.slice(5, 7)) >= 11 || Number(fd.slice(5, 7)) <= 6) firstNov++;
    }
    // months
    var byMonth = {};
    days.forEach(function (d) { var m = Season.addDays(opening, d).slice(0, 7); if (!(m in byMonth)) byMonth[m] = 0; });
    b2b.forEach(function (x) { byMonth[Season.addDays(opening, x.day).slice(0, 7)]++; });
    var full = [];
    Object.keys(byMonth).forEach(function (m) {
      var gamesIn = days.filter(function (d) { return Season.addDays(opening, d).slice(0, 7) === m; }).length;
      if (gamesIn < 8) return;                         // partial months (opening / closing) don't count
      teamMonths++; full.push(byMonth[m]);
      if (byMonth[m] === 0) monthNone++; if (byMonth[m] <= 1) monthFew++; if (byMonth[m] >= 3) monthMany++;
    });
    if (full.length) monthSpread.push(Math.max.apply(null, full) - Math.min.apply(null, full));
    // spacing
    var g2 = [];
    for (var j = 1; j < b2b.length; j++) { var gap = b2b[j].day - b2b[j - 1].day; g2.push(gap); gaps.push(gap); if (gap < 4) shortGap++; if (gap <= 10) twoIn10++; }
    if (g2.length > 2) { var st = stats(g2); cvs.push(st.sd / st.mean); }
    if (b2b.length) longest.push(Math.max.apply(null, g2.concat([b2b[0].day])));
    var w14 = 0; b2b.forEach(function (x) { w14 = Math.max(w14, b2b.filter(function (y) { return y.day >= x.day && y.day - x.day < 14; }).length); }); win14.push(w14);
    patterns.push(b2b.map(function (x) { return x.day; }).join(','));
  });
  for (var a = 0; a < patterns.length; a++) for (var b = a + 1; b < patterns.length; b++) { pairsSeen++; if (patterns[a] === patterns[b]) dupPairs++; }
  firstByDynasty.push(firsts.slice(0, 5).join('/'));
}

var out = {
  dynasties: N, teams: teamsSeen,
  firstB2B: { game: stats(firstGame), daysAfterOpening: stats(firstDay), inOpeningWeek: openWeek / teamsSeen, inFirstTwoGames: firstTwo / teamsSeen, firstInNovemberOrLater: firstNov / teamsSeen },
  totalPerTeam: Object.assign(stats(totals), { within13to16: totals.filter(function (x) { return x >= 13 && x <= 16; }).length / totals.length }),
  months: { withNone: monthNone / teamMonths, withAtMost1: monthFew / teamMonths, with3plus: monthMany / teamMonths, busiestMinusQuietest: stats(monthSpread) },
  spacingDays: Object.assign(stats(gaps), { regularityCV: stats(cvs).mean, under4days: shortGap / gaps.length, twoWithin10daysPerTeam: twoIn10 / teamsSeen, longestGapMedian: stats(longest).median }),
  most14days: { dist: [1, 2, 3, 4, 5].map(function (k0) { return win14.filter(function (x) { return x === k0; }).length; }) },
  identicalPatterns: dupPairs + ' of ' + pairsSeen + ' team pairs',
  threeStraightDays: threeConsec,
  sampleFirstB2BDays: firstByDynasty.slice(0, 5)
};
if (asJson) { console.log(JSON.stringify(out)); process.exit(0); }
console.log('Back-to-backs across ' + N + ' new dynasties (' + teamsSeen + ' team schedules)');
console.log('  First back-to-back: game ' + out.firstB2B.game.median + ' median (range ' + out.firstB2B.game.min + '–' + out.firstB2B.game.max + '), day ' + out.firstB2B.daysAfterOpening.median + ' median (p10 ' + out.firstB2B.daysAfterOpening.p10 + ', p90 ' + out.firstB2B.daysAfterOpening.p90 + ')');
console.log('  In opening week: ' + pct(out.firstB2B.inOpeningWeek) + '   in first two games: ' + pct(out.firstB2B.inFirstTwoGames) + '   first one in November or later: ' + pct(out.firstB2B.firstInNovemberOrLater));
console.log('  Per team: mean ' + out.totalPerTeam.mean.toFixed(2) + ' (sd ' + out.totalPerTeam.sd.toFixed(2) + ', range ' + out.totalPerTeam.min + '–' + out.totalPerTeam.max + '), 13–16: ' + pct(out.totalPerTeam.within13to16));
console.log('  Months (full months): none ' + pct(out.months.withNone) + ', 0–1 ' + pct(out.months.withAtMost1) + ', 3+ ' + pct(out.months.with3plus) +
  '; a team\'s busiest minus quietest month: median ' + out.months.busiestMinusQuietest.median + ' (p90 ' + out.months.busiestMinusQuietest.p90 + ')');
console.log('  Spacing: mean ' + out.spacingDays.mean.toFixed(1) + ' days (median ' + out.spacingDays.median + ', p10 ' + out.spacingDays.p10 + ', p90 ' + out.spacingDays.p90 + ', max ' + out.spacingDays.max + '), regularity CV ' + out.spacingDays.regularityCV.toFixed(2) +
  ', under 4 days ' + pct(out.spacingDays.under4days) + ', two within 10 days ' + out.spacingDays.twoWithin10daysPerTeam.toFixed(2) + ' per team, longest gap median ' + out.spacingDays.longestGapMedian + ' days');
console.log('  Most back-to-backs in any 14 days per team (1 / 2 / 3 / 4 / 5): ' + out.most14days.dist.join(' / '));
console.log('  Identical back-to-back patterns: ' + out.identicalPatterns + '   three straight days: ' + out.threeStraightDays);
console.log('  First back-to-back days (first 5 teams) by dynasty: ' + out.sampleFirstB2BDays.join(' | '));
