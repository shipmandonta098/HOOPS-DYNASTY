#!/usr/bin/env node
/* Validates the long-term draft (spec: scripts/draft.js and scripts/draft-rules.js headers).
     A natural class variation (Normal quality, 60 classes): classes differ in depth and stars;
       some have several elite ceilings, some none; no generational prospect guaranteed
     B rookie contract terms: rookieTerms shape, validation, migration 57 -> 58, summary row
     C a dynasty with custom terms (3 seasons, 1 team option, 1-season later-round deals) plays
       SEASONS seasons through real rollovers: every draft-night contract has the configured
       shape, lottery 'fall' stories match the lottery, and league talent neither inflates
       nor drains (rostered top-150 mean and 80+ count stay in band)
   Usage: node tools/validate-draft-longterm.js [seed] [seasons]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
var SEASONS = Number(process.argv[3]) || 8;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'dl-check-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var S = require('../scripts/schedule.js');
var R = require('../scripts/draft-rules.js');
var PR = require('../scripts/player-ratings.js');
var CS = require('../scripts/career-stats.js');
var K = require('../scripts/contracts.js');

var fails = 0, checks = 0, t0 = Date.now();
function ok(c, m) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function mean(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : 0; }
function r1(x) { return Math.round(x * 10) / 10; }

/* --- A natural variation ------------------------------------------------------------------------ */
console.log('A) natural class variation (Normal quality)');
(function () {
  var tops = [], elite = [], gen = 0;
  for (var i = 0; i < 60; i++) {
    var c = PR.generateDraftClass('dl-var-' + SEED + ':' + i, { size: 90 });
    var pots = c.map(function (p) { return p.potential; }).sort(function (a, b) { return b - a; });
    tops.push(mean(pots.slice(0, 10))); elite.push(pots.filter(function (x) { return x >= 80; }).length);
    if (pots[0] >= 85) gen++;
  }
  var lo = Math.min.apply(null, tops), hi = Math.max.apply(null, tops);
  ok(hi - lo >= 4, 'top-10 potential differs class to class (' + r1(lo) + '–' + r1(hi) + ')');
  ok(Math.max.apply(null, elite) >= 3 && Math.min.apply(null, elite) === 0, 'some classes have several 80+ ceilings (max ' + Math.max.apply(null, elite) + '), some none');
  ok(gen < 60, 'no generational (85+) prospect guaranteed: ' + gen + ' of 60 classes have one');
  ok(new Set(tops.map(r1)).size >= 30, 'distributions aren’t repeated (' + new Set(tops.map(r1)).size + ' distinct top-10 means)');
})();

/* --- B terms model ------------------------------------------------------------------------------ */
console.log('B) rookie contract terms');
(function () {
  var t = R.rookieTerms({});
  ok(t.years === 4 && t.optionSeasons.join() === '3,4' && t.laterYears === 2 && t.raises.join() === '1,1.05,1.05,1.1', 'defaults are the classic deal (4 seasons, options 3–4, 2-season later rounds)');
  var u = R.rookieTerms({ rookieYears: 5, rookieOptionYears: 1, laterRoundYears: 3 });
  ok(u.years === 5 && u.optionSeasons.join() === '5' && u.raises.length === 5 && u.laterYears === 3, 'custom: 5 seasons, option in 5, 3-season later rounds');
  var rules = function (x) { return Object.assign({}, D.DEFAULT_RULES, x); };
  ok(!D.validateRules(rules({ rookieYears: 6 })).valid && !D.validateRules(rules({ laterRoundYears: 0 })).valid, 'out-of-range lengths rejected');
  ok(/first season is always guaranteed/.test(D.validateRules(rules({ rookieYears: 2, rookieOptionYears: 2 })).errors.rookieOptionYears || ''), 'options can’t cover the whole deal');
  ok(D.RULE_TIMING.rookieYears === 'anytime', 'changes apply to the next signings');
  var base = D.createDynasty({ leagueName: 'LT', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'dl-' + SEED }, F);
  var old = clone(base); ['rookieYears', 'rookieOptionYears', 'laterRoundYears'].forEach(function (k) { delete old.league.rules[k]; }); old.schemaVersion = 57;
  var m = D.migrate(old);
  ok(D.SCHEMA_VERSION >= 58 && m.schemaVersion === D.SCHEMA_VERSION && m.league.rules.rookieYears === 4 && m.league.rules.rookieOptionYears === 2 && m.league.rules.laterRoundYears === 2 && D.validateDynasty(m).valid, 'migration 57 -> 58 fills the defaults');
  var row = R.summary(rules({ rookieYears: 3, rookieOptionYears: 1, laterRoundYears: 1 }), { teams: base.teams }).filter(function (r) { return r.key === 'terms'; })[0];
  ok(row && /3 seasons \(team option in season 3\)/.test(row.value) && /1-season minimum/.test(row.value), 'summary row: ' + (row && row.value));
  ok(!R.summary(rules({ rookieScale: 'off' }), { teams: base.teams }).some(function (r) { return r.key === 'terms'; }), 'no terms row with the scale off');
})();

/* --- C long-term dynasty ------------------------------------------------------------------------ */
console.log('C) ' + SEASONS + ' seasons with custom rookie terms');
(function () {
  var s = D.createDynasty({ leagueName: 'LT', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'dl-run-' + SEED,
    rules: Object.assign({}, D.DEFAULT_RULES, { rookieYears: 3, rookieOptionYears: 1, laterRoundYears: 1 }) }, F);
  var x = 777 + SEED;
  function rnd() { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }
  function talent() {
    var o = s.players.filter(function (p) { return p.teamId; }).map(function (p) { return p.overall; }).sort(function (a, b) { return b - a; });
    return { top: r1(mean(o.slice(0, 150))), stars: o.filter(function (v) { return v >= 80; }).length, n: o.length };
  }
  var hist = [talent()], shapeBad = [], signed = 0, falls = 0, fallBad = [];
  for (var k = 0; k < SEASONS; k++) {
    var Y = s.calendar.seasonYear, guard = 0;
    while (guard++ < 20000) {
      var g = S.season(s, Y).games.filter(function (q) { return q.status === 'scheduled'; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })[0];
      if (!g) { G.updatePhase(s); if (!S.season(s, Y).games.some(function (q) { return q.status === 'scheduled'; })) break; continue; }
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
    if (!st.started) { ok(false, 'season ' + Y + ' rolled over: ' + JSON.stringify(st).slice(0, 200)); return; }
    var Dy = Y + 1, yr = s.draft && s.draft.years && s.draft.years[Dy];
    // draft-night contracts
    s.players.concat(s.freeAgents || []).forEach(function (p) {
      if (!p.draft || p.draft.year !== Dy || p.draft.undrafted) return;
      // the draft-night deal: the first contract, signed by the drafting team for the rookie season
      var c = K.contractsOf(s, p.id)[0];
      if (!c || c.startSeason !== Dy || c.signingTeamId !== p.draft.teamId) return;
      signed++;
      var opt = c.years.filter(function (q) { return q.option === 'team'; }).map(function (q) { return q.seasonYear - Dy + 1; }).join();
      var good = p.draft.round === 1 ? c.type === 'rookie-scale' && c.years.length === 3 && opt === '3'
        : c.years.length === 1 && c.type === 'minimum';
      if (!good) shapeBad.push(p.id + ' r' + p.draft.round + ' ' + c.type + ' ' + c.years.length + 'y opt[' + opt + ']');
    });
    // lottery fall stories match the lottery
    var L = yr && yr.lottery;
    if (L) {
      var news = (s.news && s.news.items || []).filter(function (n) { return n.eventKey && n.eventKey.indexOf('story:draft-lottery-fall:' + Dy + ':') === 0; });
      var want = L.teams.filter(function (id, j) { return j + 1 <= L.drawn.length && L.order.indexOf(id) >= j + 2; });
      falls += news.length;
      if (news.length !== want.length || !news.every(function (n) { var id = n.eventKey.split(':').pop(); return want.indexOf(id) !== -1 && n.headline.indexOf('No. ' + (L.order.indexOf(id) + 1)) !== -1; })) fallBad.push(Dy + ': ' + news.length + ' vs ' + want.length);
    }
    hist.push(talent());
  }
  console.log('    rostered top-150 mean OVR: ' + hist.map(function (h) { return h.top; }).join(' → '));
  console.log('    rostered 80+: ' + hist.map(function (h) { return h.stars; }).join(' → '));
  ok(signed >= SEASONS * 40 && !shapeBad.length, signed + ' draft-night contracts follow the configured terms' + (shapeBad.length ? ' — bad: ' + shapeBad.slice(0, 4).join('; ') : ''));
  ok(!fallBad.length, 'lottery “fall” stories match every lottery (' + falls + ' stories)' + (fallBad.length ? ': ' + fallBad.join('; ') : ''));
  var first = hist[0], last = hist[hist.length - 1], tops = hist.map(function (h) { return h.top; });
  ok(Math.abs(last.top - first.top) <= 3 && Math.max.apply(null, tops) - Math.min.apply(null, tops) <= 4, 'no talent inflation or drain: top-150 mean ' + first.top + ' → ' + last.top);
  ok(last.stars >= first.stars * 0.6 && last.stars <= Math.max(first.stars * 1.6, first.stars + 8), 'stars stay in band: ' + first.stars + ' → ' + last.stars);
  ok(hist.every(function (h) { return h.n >= s.teams.length * 13; }), 'rosters stay full (' + hist.map(function (h) { return h.n; }).join(', ') + ')');
  var v = D.validateDynasty(clone(s));
  ok(v.valid, 'save valid after ' + SEASONS + ' seasons' + (v.valid ? '' : ': ' + v.errors.slice(0, 3).join('; ')));
})();

console.log('\n' + (checks - fails) + '/' + checks + ' checks passed (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
