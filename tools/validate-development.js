#!/usr/bin/env node
/* Validates HDDevelopment (scripts/development.js), offseason progression and regression:
     A one offseason on the real league: applied once (guard), prospects / this summer's draftees /
       retired players untouched, news for the biggest leaps / declines, overall always the formula, POT ≥ OVR, POT = OVR from potSettle,
       player.development stored, report() / history(), deterministic, no Math.random used,
       tendencies untouched, valid save
     B age curves (many seeded copies of real players): young players with room grow, prime players
       hold, veterans decline and decline faster with age, athletic attributes go first
     C modifiers: work ethic, head coach, facilities, playing time and a long injury move growth
       the right way
     D potential: busts and risers under potYoung, breakouts raise the ceiling, it never drops
       below the overall
     E rollovers: real HDGameSim.startNextSeason (fake scores and minutes), development applied
       once per season, rating history grows, the league keeps its stars, valid save
   Usage: node tools/validate-development.js [seed] [seasons]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
var SEASONS = Number(process.argv[3]) || 3;
var randomCalls = 0;
Math.random = function () { randomCalls++; seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var fakeUUID = function () { return 'dev-check-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: fakeUUID }, configurable: true, writable: true }); } catch (e) { /* keep the real one */ }
var F = require('../data/franchises.js');
var C = require('../data/rating-config.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var S = require('../scripts/schedule.js');
var PR = require('../scripts/player-ratings.js');
var DV = require('../scripts/development.js');
var CS = require('../scripts/career-stats.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(clone(s)); return v.valid ? '' : v.errors.join('; '); }
function mean(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : 0; }
function r2(x) { return Math.round(x * 100) / 100; }
function formulaOk(p) { return p.overall === PR.overallFromAttributes(p.attributes, p.position, p.gender === 'F' ? 'F' : 'M'); }
var NEUTRAL = { teams: {} };   // ctx with no team: no coach, average facilities

var base = D.createDynasty({ leagueName: 'Dev League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var Y0 = base.calendar.seasonYear;

/* --- A ------------------------------------------------------------------------ */
console.log('A one offseason');
(function () {
  var s = clone(base);
  var all = s.players.concat(s.freeAgents || []);
  var pros = all[0], draftee = all[1], gone = all[2];
  pros.prospect = true;
  draftee.draft = Object.assign({}, draftee.draft, { year: Y0 + 1, undrafted: false });
  gone.retired = true;
  var keep = { pros: clone(pros), draftee: clone(draftee), gone: clone(gone) };
  var tend = {}; all.forEach(function (p) { if (p.tendencies) tend[p.id] = JSON.stringify(p.tendencies); });
  var before = {}; all.forEach(function (p) { before[p.id] = { ovr: p.overall, pot: p.potential, age: p.age }; });
  var calls = randomCalls;
  var res = DV.offseason(s, Y0, s.calendar.currentDate);
  ok(randomCalls === calls, 'no Math.random calls (own seeded streams), got ' + (randomCalls - calls));
  ok(res.applied && res.players === all.length - 3, 'applied to every eligible player (' + res.players + ' of ' + all.length + ')');
  ok(s.development && s.development.done[Y0] === s.calendar.currentDate, 'season marked done');
  var stories = (s.news && s.news.items || []).filter(function (n) { return /^story:development:/.test(n.eventKey); });
  var cfgN = DV.CONFIG.news;
  ok(stories.length > 0 && stories.length <= cfgN.leapMax + cfgN.declineMax && stories.every(function (n) { return n.feed === 'performances' && n.playerIds.length === 1 && n.seasonYear === Y0; }),
    'news for the biggest leaps and declines (' + stories.length + '), Player Performances');
  ok(stories.every(function (n) { var p = all.filter(function (x) { return x.id === n.playerIds[0]; })[0]; return p && p.teamId && /→ \d+\.$/.test(n.headline) && n.headline.indexOf(String(p.overall)) !== -1; }),
    'stories are about rostered players and quote the real new overall');
  console.log('    e.g. ' + (stories[0] ? stories[0].headline : '—'));
  var again = DV.offseason(s, Y0, s.calendar.currentDate);
  ok(!again.applied && again.players === 0, 'a second call is a no-op');
  ok((s.news.items || []).filter(function (n) { return /^story:development:/.test(n.eventKey); }).length === stories.length, 'no duplicate stories');
  ok(JSON.stringify(pros) === JSON.stringify(keep.pros) && JSON.stringify(draftee) === JSON.stringify(keep.draftee) && JSON.stringify(gone) === JSON.stringify(keep.gone),
    'prospect, this summer\'s draftee and retired player untouched');
  var dev = all.filter(function (p) { return p.development; });
  ok(dev.every(formulaOk), 'every overall equals the formula');
  ok(dev.every(function (p) { return p.potential >= p.overall && p.potential <= 99; }), 'POT ≥ OVR (and ≤ 99)');
  ok(dev.filter(function (p) { return p.age + 1 >= DV.CONFIG.potSettle; }).every(function (p) { return p.potential === p.overall; }), 'POT = OVR from age ' + DV.CONFIG.potSettle);
  ok(dev.every(function (p) {
    var d = p.development, b = before[p.id];
    return d.seasonYear === Y0 && d.from.ovr === b.ovr && d.to.ovr === p.overall && d.to.pot === p.potential && typeof d.changes === 'object';
  }), 'player.development records from / to / changes');
  ok(dev.every(function (p) { return Object.keys(p.development.changes).every(function (k) { return typeof p.attributes[k] === 'number' && p.attributes[k] >= C.ATTRIBUTE_MIN && p.attributes[k] <= C.ATTRIBUTE_MAX; }); }),
    'attributes stay within ' + C.ATTRIBUTE_MIN + '–' + C.ATTRIBUTE_MAX);
  ok(all.every(function (p) { return !tend[p.id] || JSON.stringify(p.tendencies) === tend[p.id]; }), 'tendencies untouched');
  ok(all.every(function (p) { return p.age === before[p.id].age; }), 'does not age players (the rollover does)');
  var deltas = dev.map(function (p) { return p.overall - before[p.id].ovr; });
  console.log('    OVR change: mean ' + r2(mean(deltas)) + ', up ' + deltas.filter(function (d) { return d > 0; }).length + ', down ' + deltas.filter(function (d) { return d < 0; }).length);
  ok(deltas.some(function (d) { return d > 0; }) && deltas.some(function (d) { return d < 0; }), 'some players improve, some decline');
  var tid = s.userTeamId || s.teams[0].id;
  // report() reads the current season, so look one year ahead
  var s2 = clone(s); s2.calendar.seasonYear = Y0 + 1;
  var rep = DV.report(s2, tid);
  ok(rep.length === s2.players.filter(function (p) { return p.teamId === tid && p.development; }).length && rep.every(function (r) { return r.teamId === tid && r.delta === r.to.ovr - r.from.ovr; }), 'report() lists the team\'s changes (' + rep.length + ')');
  ok(rep.every(function (r, i) { return i === 0 || Math.abs(rep[i - 1].delta) >= Math.abs(r.delta); }), 'report() sorted by size of change');
  var s3 = clone(base);
  DV.offseason(s3, Y0, s3.calendar.currentDate);
  var s4 = clone(base);
  DV.offseason(s4, Y0, s4.calendar.currentDate);
  ok(JSON.stringify(s3.players) === JSON.stringify(s4.players) && JSON.stringify(s3.freeAgents) === JSON.stringify(s4.freeAgents), 'deterministic: same save, same development');
  var vs = clone(s);   // undo the planted test flags before validating
  vs.players.concat(vs.freeAgents || []).forEach(function (p) {
    if (p.id === keep.pros.id) delete p.prospect;
    if (p.id === keep.gone.id) delete p.retired;
    if (p.id === keep.draftee.id) p.draft = clone(base.players.concat(base.freeAgents || []).filter(function (x) { return x.id === p.id; })[0].draft);
  });
  ok(!valid(vs), 'valid save ' + valid(vs));
  var bad = clone(s); bad.development.done = { 'x': 1 };
  ok(!!valid(bad), 'a malformed development record is rejected');
  ok(DV.isValid(undefined), 'older saves without development are valid');
})();

/* --- B ------------------------------------------------------------------------ */
// copies of real players at a given age and gap, each with its own id (own rng stream)
var pool = base.players.filter(function (p) { return p.attributes && p.overall >= 55 && p.overall <= 80; });
function cohort(age, gap, n, tweak) {
  var s = clone(base), out = [];
  for (var i = 0; i < n; i++) {
    var p = clone(pool[i % pool.length]);
    p.id = 'c-' + age + '-' + gap + '-' + i; p.age = age; p.teamId = null;
    p.potential = Math.min(99, p.overall + gap);
    p.traits = Object.assign({}, p.traits || {}, { workEthic: 60 });
    if (tweak) tweak(p, s);
    var o = p.overall, attrs = clone(p.attributes);
    DV.developPlayer(s, p, Y0, (tweak && tweak.ctx) || NEUTRAL);
    out.push({ d: p.overall - o, p: p, before: attrs });
  }
  return out;
}
function md(c) { return r2(mean(c.map(function (x) { return x.d; }))); }

console.log('B age curves');
(function () {
  var c19 = md(cohort(19, 15, 300)), c22 = md(cohort(22, 10, 300)), c27 = md(cohort(27, 0, 300)), c31 = md(cohort(31, 0, 300)),
    c34 = md(cohort(34, 0, 300)), c37 = md(cohort(37, 0, 300));
  console.log('    mean OVR change by age: 19 +15 gap ' + c19 + ', 22 +10 gap ' + c22 + ', 27 ' + c27 + ', 31 ' + c31 + ', 34 ' + c34 + ', 37 ' + c37);
  ok(c19 >= 2.5 && c19 <= 6, 'a 19-year-old 15 under potential grows ~2.5–6 a year (' + c19 + ')');
  ok(c22 >= 1.5 && c22 <= 4, 'a 22-year-old 10 under potential grows ~1.5–4 (' + c22 + ')');
  ok(Math.abs(c27) <= 1, 'a 27-year-old at potential holds (' + c27 + ')');
  ok(c31 < 0 && c31 > -2.5, 'a 31-year-old starts to slip (' + c31 + ')');
  ok(c34 < c31 && c34 > -5, 'a 34-year-old declines more (' + c34 + ')');
  ok(c37 < c34, 'a 37-year-old declines faster still (' + c37 + ')');
  var vets = cohort(33, 0, 200);
  var ath = mean(vets.map(function (x) { return mean(C.AGING.ATHLETIC.map(function (k) { return x.p.attributes[k] - x.before[k]; })); }));
  var sk = mean(vets.map(function (x) { return mean(['pass', 'freeThrow'].map(function (k) { return x.p.attributes[k] - x.before[k]; })); }));
  ok(ath < -1 && ath < sk, 'athletic attributes go first at 33 (athletic ' + r2(ath) + ', passing / free throws ' + r2(sk) + ')');
  var spread = cohort(20, 12, 300).map(function (x) { return x.d; });
  ok(Math.max.apply(null, spread) - Math.min.apply(null, spread) >= 6, 'outcomes spread (range ' + Math.min.apply(null, spread) + '..' + Math.max.apply(null, spread) + ')');
  ok(spread.every(function (d) { return d >= DV.CONFIG.minGrowth - 1 && d <= DV.CONFIG.maxGrowth + 1; }), 'one year stays within minGrowth..maxGrowth');
})();

/* --- C ------------------------------------------------------------------------ */
console.log('C modifiers');
(function () {
  function work(w) { return function (p) { p.traits.workEthic = w; }; }
  var lazy = md(cohort(20, 12, 400, work(20))), grinder = md(cohort(20, 12, 400, work(95)));
  ok(grinder > lazy + 0.6, 'work ethic: 95 grows more than 20 (' + grinder + ' vs ' + lazy + ')');
  var vLazy = md(cohort(32, 0, 400, work(20))), vGrind = md(cohort(32, 0, 400, work(95)));
  ok(vGrind > vLazy, 'work ethic delays decline at 32 (' + vGrind + ' vs ' + vLazy + ')');
  function withTeam(coachYouth, fac) {
    var t = function (p) { p.teamId = 'T'; };
    t.ctx = { teams: { T: { coach: coachYouth == null ? null : { attributes: { youth: coachYouth, skills: 0 }, specialty: 'none' }, facilities: fac } } };
    return t;
  }
  var badCoach = md(cohort(20, 12, 400, withTeam(0, 0.5))), goodCoach = md(cohort(20, 12, 400, withTeam(100, 0.5)));
  ok(goodCoach > badCoach + 0.5, 'youth-development coach: 100 vs 0 (' + goodCoach + ' vs ' + badCoach + ')');
  var poor = md(cohort(20, 12, 400, withTeam(null, 0))), rich = md(cohort(20, 12, 400, withTeam(null, 1)));
  ok(rich > poor, 'facilities: top budget vs bottom (' + rich + ' vs ' + poor + ')');
  function minutes(mpg) {
    return function (p, s) {
      s.careerStats = s.careerStats || {}; s.careerStats.players = s.careerStats.players || {};
      s.careerStats.players[p.id] = [{ seasonYear: Y0, competition: 'regular', g: 70, mp: 70 * mpg }];
    };
  }
  var bench = md(cohort(20, 12, 400, minutes(2))), starter = md(cohort(20, 12, 400, minutes(34)));
  ok(starter > bench, 'playing time: 34 MPG vs 2 MPG (' + starter + ' vs ' + bench + ')');
  var hurt = md(cohort(20, 12, 400, function (p) { p.injuryHistory = [{ date: Y0 + '-12-01', days: 120, seasonEnding: true }]; }));
  var healthy = md(cohort(20, 12, 400));
  ok(hurt < healthy, 'a season-ending injury slows growth (' + hurt + ' vs ' + healthy + ')');
})();

/* --- D ------------------------------------------------------------------------ */
console.log('D potential');
(function () {
  var kids = cohort(20, 10, 500);
  var potD = kids.map(function (x) { return x.p.potential - (x.p.development.from.pot); });
  ok(potD.some(function (d) { return d < 0; }) && potD.some(function (d) { return d > 0; }), 'young players\' potential is revised both ways');
  var br = kids.filter(function (x) { return x.p.development.raised === 'breakout'; });
  ok(br.length > 500 * DV.CONFIG.breakout * 0.5 && br.length < 500 * DV.CONFIG.breakout * 1.6, 'breakouts at about the configured rate (' + br.length + ' of 500)');
  ok(mean(br.map(function (x) { return x.d; })) > mean(kids.filter(function (x) { return !x.p.development.raised; }).map(function (x) { return x.d; })), 'breakouts grow more');
  var mid = cohort(26, 4, 300);
  ok(mid.every(function (x) { return x.p.potential >= x.p.overall; }), 'potential never below overall');
  var old = cohort(29, 6, 100);
  ok(old.every(function (x) { return x.p.potential === x.p.overall; }), 'potential settles to overall from ' + DV.CONFIG.potSettle);
})();

/* --- E ------------------------------------------------------------------------ */
console.log('E rollovers (' + SEASONS + ' seasons)');
(function () {
  var s = clone(base), x = 12345 + SEED;
  function rnd() { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }
  function top(n) { return s.players.filter(function (p) { return p.teamId; }).filter(function (p) { return p.overall >= n; }).length; }
  var ge80 = [top(80)], allOk = true;
  for (var k = 0; k < SEASONS; k++) {
    var Y = s.calendar.seasonYear, guard = 0;
    while (guard++ < 20000) {
      var g = S.season(s, Y).games.filter(function (g) { return g.status === 'scheduled'; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })[0];
      if (!g) { G.updatePhase(s); if (!S.season(s, Y).games.some(function (g) { return g.status === 'scheduled'; })) break; continue; }
      var h = 95 + Math.floor(rnd() * 30), a = 95 + Math.floor(rnd() * 30); if (a === h) h++;
      S.recordResult(s, g.id, { awayScore: a, homeScore: h });
    }
    CS.ensure(s);
    s.teams.forEach(function (tm) {
      s.players.filter(function (p) { return p.teamId === tm.id; }).sort(function (a, b) { return b.overall - a.overall; }).forEach(function (p, i) {
        var mpg = [34, 33, 32, 30, 28, 24, 20, 16, 12, 8, 5, 3, 2, 1, 1][i] || 0;
        var line = { playerId: p.id, seasonYear: Y, competition: 'regular', g: mpg ? 75 : 0, gs: 0, mp: 75 * mpg };
        CS.COUNT.forEach(function (c) { line[c] = 0; });
        (s.careerStats.players[p.id] = s.careerStats.players[p.id] || []).push(line);
      });
    });
    if (s.gmOffice) s.gmOffice.fired = null;
    var st = G.startNextSeason(s);
    if (!st.started) { ok(false, 'season ' + Y + ' rolled over: ' + JSON.stringify(st).slice(0, 200)); allOk = false; break; }
    ok(st.development && st.development.applied && st.development.players > 300, Y + ': development applied (' + (st.development && st.development.players) + ' players)');
    ok(s.development.done[Y] && Object.keys(s.development.done).length === k + 1, Y + ': marked done once');
    var devd = s.players.concat(s.freeAgents || []).filter(function (p) { return p.development && p.development.seasonYear === Y; });
    ok(devd.length > 300 && devd.every(formulaOk) && devd.every(function (p) { return p.potential >= p.overall; }), Y + ': overalls from the formula, POT ≥ OVR');
    ge80.push(top(80));
  }
  if (!allOk) return;
  console.log('    rostered 80+ by season: ' + ge80.join(' → '));
  ok(ge80[ge80.length - 1] >= ge80[0] * 0.75, 'the league keeps its stars (80+: ' + ge80[0] + ' → ' + ge80[ge80.length - 1] + ')');
  var vet = s.players.filter(function (p) { return p.teamId; }).sort(function (a, b) { return b.overall - a.overall; })[0];
  var hist = DV.history(s, vet.id);
  ok(hist.length >= 2 && hist[hist.length - 1].point === 'now' && hist[hist.length - 1].ovr === vet.overall, 'history(): seasons from the roster archive, then today (' + hist.length + ' points)');
  var tid = s.userTeamId || s.teams[0].id;
  ok(DV.report(s, tid).length > 0, 'report() for the user\'s team after the rollover');
  ok(!valid(s), 'valid save after ' + SEASONS + ' rollovers ' + valid(s));
  var rt = JSON.parse(JSON.stringify(s));
  ok(JSON.stringify(rt.development) === JSON.stringify(s.development), 'save round trip keeps the record');
})();

console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASS');
process.exit(fails ? 1 : 0);
