#!/usr/bin/env node
/* Test Simulation (scripts/sim-test.js, sim-test-worker.js) and the league-environment audit (§18–20).
   A. isolation: preparing and running a test never changes the save (every byte), uses its own seeds
   B. the test itself: deterministic, chunked = whole, neutral skips the second run, the comparison rows
      (all 17 statistics, differences and percentages), the noise warning, the worker's script list
   C. the test measures what a league would: a tested setting moves its statistic against the default
   D. awards across a change in environment: MIP puts last season on this season's scale (envShift)
   E. development reads only games and minutes: inflating every counting statistic changes no rating
   node tools/validate-sim-test.js */
'use strict';
var path = require('path'), fs = require('fs');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var ST = require(R + '/scripts/sim-test.js');
var T = require(R + '/scripts/sim-tendencies.js');
var AW = require(R + '/scripts/awards.js');
var DEV = require(R + '/scripts/development.js');
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function f(x, d) { return x.toFixed(d == null ? 1 : d); }

var save = D.createDynasty({ leagueName: 'Sim Test Check', gmName: 'Sim Test Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'sim-preview-check' }, F);
if (save.save) save = save.save;

console.log('A. Isolation');
var before = JSON.stringify(save);
var job = ST.prepare(save, Object.assign({}, T.PRESETS['1990s'].values), 40, 'v');
var acc = ST.runRange(job, ST.newAcc(), 0, 40);
ok(JSON.stringify(save) === before, 'preparing and running a test leaves the save byte-for-byte unchanged (date, standings, stats, injuries, condition, contracts, transactions, awards, records, seeds)');
ok(job.games.length === 40 && job.games.every(function (g) { return g[0] !== g[1] && job.away[g[0]] && job.home[g[1]]; }), 'every test game is between two different league teams, from their own pregame sides');
ok(Object.keys(job.away).every(function (k) { return job.away[k].tired === 0 && job.home[k].tired === 0; }), 'everyone is rested: the two runs differ only by the tendencies');
var real = (save.schedule && save.schedule.seasons) ? JSON.stringify(save.schedule) : '';
ok(!/simtest/.test(real) && !/simtest/.test(JSON.stringify(save)), 'no test game is ever written to the schedule, game log or anywhere in the save');

console.log('B. The test');
var again = ST.runRange(ST.prepare(save, T.PRESETS['1990s'].values, 40, 'v'), ST.newAcc(), 0, 40);
ok(JSON.stringify(again) === JSON.stringify(acc), 'same settings, size and seed: identical results');
var chunked = ST.runRange(job, ST.runRange(job, ST.runRange(job, ST.newAcc(), 0, 7), 7, 23), 23, 40);
ok(JSON.stringify(chunked) === JSON.stringify(acc), 'played in chunks (the worker / main-thread fallback) = played at once');
var other = ST.runRange(ST.prepare(save, T.PRESETS['1990s'].values, 40, 'w'), ST.newAcc(), 0, 40);
ok(JSON.stringify(other.custom) !== JSON.stringify(acc.custom), 'a new test (another seed) plays different games');
var nj = ST.prepare(save, {}, 10, 'v'), na = ST.runRange(nj, ST.newAcc(), 0, 10), ns = ST.summary(na);
ok(nj.tz === null && na.same && na.base.teamGames === 0 && ns.base === ns.custom, 'neutral settings: one run, the default column is the same games');
var sum = ST.summary(acc), rows = ST.compare(sum);
var want = ['pace', 'pts', 'ortg', 'fgp', 'p2', 'p3', 'ftp', 'fga', 'tpa', 'fta', 'ast', 'reb', 'orb', 'stl', 'blk', 'tov', 'pf'];
ok(JSON.stringify(rows.map(function (r) { return r.key; })) === JSON.stringify(want) && rows.every(function (r) { return r.label && r.custom != null && r.base != null; }),
  'the comparison has the 17 statistics of the spec, each with both values');
ok(rows.every(function (r) { return Math.abs(r.diff - (r.custom - r.base)) < 1e-9 && Math.abs(r.pct - (r.custom - r.base) / r.base) < 1e-9; }), 'differences and percentage changes are computed from the two averages');
var c = sum.custom;
ok(Math.abs(c.reb - (c.orb + c.drb)) < 1e-9 && Math.abs(c.ortg - 100 * c.pts / c.poss) < 1e-9 && c.p3 <= 1 && c.fgp <= 1 && c.pts > 60, 'averages are consistent (rebounds = offensive + defensive, rating = points per 100 possessions)');
ok(acc.custom.teamGames === 80 && Math.abs(acc.custom.sec / acc.custom.teamGames / 60 / 5 - 48) < 3, 'per team per game: 2 team-games a game, about 48 minutes each');
ok(/swing a lot/.test(ST.noise(10)) && /noise/.test(ST.noise(100)) && /large sample/.test(ST.noise(1000)), 'small samples carry a noise warning');
var wsrc = fs.readFileSync(R + '/scripts/sim-test-worker.js', 'utf8'), list = (/importScripts\(([^)]*)\)/.exec(wsrc) || [])[1] || '';
var files = (list.match(/'([^']+)'/g) || []).map(function (s) { return s.slice(1, -1); });
ok(files.length >= 8 && files.every(function (x) { return fs.existsSync(R + '/scripts/' + x); }) && files.indexOf('game-engine.js') !== -1 && files.indexOf('sim-test.js') === files.length - 1,
  'the worker loads the engine and its run-time modules, all present (' + files.length + ' scripts)');
var html = fs.readFileSync(R + '/index.html', 'utf8');
function at(src) { return html.indexOf('<script src="' + src + '"'); }
ok(at('scripts/sim-test.js') > at('scripts/game-engine.js') && at('scripts/sim-test.js') < at('scripts/tendencies-settings-ui.js') && at('scripts/game-engine.js') > 0, 'index.html loads sim-test.js after the engine, before the settings UI');
ok(ST.SIZES.join() === '10,100,500,1000', 'test sizes: 10, 100, 500, 1,000 games');

console.log('C. The test measures the settings');
function test(over, n) { var j = ST.prepare(save, over, n || 60, 'c'); return ST.summary(ST.runRange(j, ST.newAcc(), 0, j.games.length)); }
var P120 = test({ tendPace: 120 }), T05 = test({ tendThree: 0.5 }), S2 = test({ tendSteal: 2 }), F15 = test({ tendFoul: 1.5 });
ok(P120.custom.pace > P120.base.pace * 1.12, 'pace 120: test pace ' + f(P120.base.pace) + ' → ' + f(P120.custom.pace));
ok(T05.custom.tpa < T05.base.tpa * 0.65, 'three-point tendency 0.50: ' + f(T05.base.tpa) + ' → ' + f(T05.custom.tpa) + ' attempts');
ok(S2.custom.stl > S2.base.stl * 1.15 && Math.abs(S2.custom.tov / S2.base.tov - 1) < 0.08, 'steal tendency 2.00: steals ' + f(S2.base.stl) + ' → ' + f(S2.custom.stl) + ', turnovers steady (' + f(S2.base.tov) + ' → ' + f(S2.custom.tov) + ')');
ok(F15.custom.pf > F15.base.pf * 1.3 && F15.custom.fta > F15.base.fta * 1.3, 'foul rate 1.50: fouls ' + f(F15.base.pf) + ' → ' + f(F15.custom.pf) + ', free throws ' + f(F15.base.fta) + ' → ' + f(F15.custom.fta));
ok(P120.base.pace > 90 && P120.base.pace < 115 && Math.abs(P120.base.pts - T05.base.pts) < 1e-9, 'the default column is the same games for every test of a league (same seeds)');

console.log('D. Awards in a changed environment');
function lg(g, k) { return { g: g, mp: 0, poss: 0, totals: { fg: 40 * g * k, fga: 88 * g * k, tp: 12 * g * k, tpa: 34 * g * k, ft: 17 * g * k, fta: 22 * g * k, orb: 10 * g, drb: 34 * g, ast: 25 * g * k, stl: 8 * g, blk: 5 * g, tov: 13 * g, pf: 20 * g, pts: 114 * g * k } }; }
var es = clone(save); es.careerStats = es.careerStats || {}; es.careerStats.leagues = {}; var Y = es.calendar.seasonYear;
es.careerStats.leagues[(Y - 1) + '|regular'] = lg(1230, 1); es.careerStats.leagues[Y + '|regular'] = lg(600, 1);
var steady = AW.envShift(es, Y);
es.careerStats.leagues[Y + '|regular'] = lg(600, 1.2);
var up = AW.envShift(es, Y);
es.careerStats.leagues[Y + '|regular'] = lg(4, 1.2);
var early = AW.envShift(es, Y);
ok(Math.abs(steady.pts - 1) < 1e-9 && Math.abs(steady.ast - 1) < 1e-9 && Math.abs(steady.ts) < 1e-9, 'a steady league: last season is compared as it was (factors 1)');
ok(Math.abs(up.pts - 1.2) < 1e-9 && Math.abs(up.ast - 1.2) < 1e-9 && Math.abs(up.reb - 1) < 1e-9, 'a league scoring 20% more: last season’s points and assists count 20% higher before the change is measured');
ok(early.pts === 1 && early.ts === 0, 'too few games this season to tell: no adjustment');
var asrc = fs.readFileSync(R + '/scripts/awards.js', 'utf8');
ok(/z-score against the season's rotation pool/.test(asrc) && !/positionBonus|POSITION_BONUS/.test(asrc), 'awards score every statistic against that season’s league (z-scores); no position bonus');

console.log('E. Development reads games and minutes only');
var ds = clone(save), pl = ds.players.filter(function (p) { return p.attributes && p.teamId; }).slice(0, 40), Yd = ds.calendar.seasonYear;
ds.careerStats = ds.careerStats || {}; ds.careerStats.players = ds.careerStats.players || {};
pl.forEach(function (p, i) { ds.careerStats.players[p.id] = [{ seasonYear: Yd, competition: 'regular', teamId: p.teamId, g: 70, gs: 40, mp: 70 * (10 + (i % 25)), pts: 700 + 10 * i, fga: 600, fg: 280, ast: 150, orb: 40, drb: 200, stl: 50, blk: 20, tov: 90, pf: 150, tpa: 200, tp: 70, fta: 150, ft: 120 }]; });
var ds2 = clone(ds);
pl.forEach(function (p) { ds2.careerStats.players[p.id].forEach(function (s) { ['pts', 'fga', 'fg', 'ast', 'orb', 'drb', 'stl', 'blk', 'tov', 'pf', 'tpa', 'tp', 'fta', 'ft'].forEach(function (k) { s[k] = Math.round(s[k] * 1.5); }); }); });
var r1 = pl.map(function (p) { var q = ds.players.filter(function (x) { return x.id === p.id; })[0]; return JSON.stringify(DEV.developPlayer(ds, q, Yd, { teams: {} })); });
var r2 = pl.map(function (p) { var q = ds2.players.filter(function (x) { return x.id === p.id; })[0]; return JSON.stringify(DEV.developPlayer(ds2, q, Yd, { teams: {} })); });
ok(r1.every(function (x, i) { return x === r2[i]; }) && r1.some(function (x) { return x !== 'null'; }), 'the same development with every counting statistic 1.5× (a high-scoring league): identical ratings for ' + pl.length + ' players');

console.log('\n' + (checks - fails) + '/' + checks + ' checks passed in ' + Math.round((Date.now() - t0) / 1000) + ' s');
process.exit(fails ? 1 : 0);
