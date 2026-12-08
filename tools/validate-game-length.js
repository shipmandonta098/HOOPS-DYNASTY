#!/usr/bin/env node
/* Game length checks (League Rules → Game Length; HDDynasty.gameLength).
   - default dynasties play 12-minute quarters and 5-minute overtime;
   - custom quarter (1–12) and overtime (1–5) lengths drive the engine clock:
     every period starts at the configured length, each team plays exactly
     5 × (regulation + overtime) minutes, no one plays more than the game,
     possessions and scoring scale with the length (Simulate, period-by-period
     runs as in Watch Live / Skip to End of Period, and Simulate to End agree);
   - rotation pools are 5 × 4 × quarter; coach recommendations and validation follow;
   - in-game changes: immediate before the season, need confirmation in season,
     never touch a game in progress or finished; saved rotations rescale and
     are flagged for review;
   - save migration (24 → 25) and league presets carry the settings.
   node tools/validate-game-length.js */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var Ro = require(R + '/scripts/rotations.js');
var PR = require(R + '/scripts/presets.js');
var Sim = require(R + '/scripts/game-sim.js');

var checks = 0, fails = [];
function ok(c, msg) { checks++; if (!c) fails.push(msg); }
function dynasty(rules) {
  return D.createDynasty({ leagueName: 'Length League', gmName: 'Length GM', inauguralYear: '2026', franchiseId: 'fr-001', rules: Object.assign({}, D.DEFAULT_RULES, rules || {}) }, F);
}
function regular(save) { return save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }); }

// play games; per team: minutes == 5 × (4q + OT × ot), periods start at the configured length
function play(save, n, mode) {
  var gl = D.gameLength(save.league.rules), out = { games: 0, poss: 0, pts: 0, ot: 0 };
  regular(save).slice(0, n).forEach(function (g) {
    var st = E.create(save, g);
    ok(st.rules.periodSec === gl.quarter * 60, g.id + ': periodSec ' + st.rules.periodSec + ' != ' + gl.quarter * 60);
    ok(st.rules.otSec === gl.overtime * 60, g.id + ': otSec ' + st.rules.otSec + ' != ' + gl.overtime * 60);
    if (mode === 'periods') {
      // Watch Live: Skip to End of Period, repeatedly; each new period starts full
      for (var guard = 0; !st.done && guard < 40; guard++) {
        if (st.between) E.step(st);          // the next period starts (as Watch Live's jumpTo does)
        E.run(st, 'period');
      }
    } else E.run(st, 'end');
    ok(st.done, g.id + ': game did not finish');
    var ots = Math.max(0, st.period - 4);
    var expect = 5 * (4 * gl.quarter + ots * gl.overtime) * 60;
    [0, 1].forEach(function (t) {
      var sec = st.stats[t].reduce(function (s, x) { return s + x.sec; }, 0);
      // a period ends once the clock reaches 0.05 s (engine step), so up to 0.05 s per player per period goes unplayed
      ok(sec <= expect + 0.01 && expect - sec <= 0.05 * 5 * st.period + 0.01, g.id + ' team ' + t + ': ' + (sec - expect).toFixed(3) + ' s off ' + expect / 60 + ' min');
      st.stats[t].forEach(function (x, i) { ok(x.sec <= (4 * gl.quarter + ots * gl.overtime) * 60 + 0.01, g.id + ' player ' + t + ':' + i + ' played more than the game'); });
    });
    // every period starts at its configured length
    var starts = st.events.filter(function (e) { return e.t === 'periodStart' || e.t === 'otStart'; });
    st.events.forEach(function (e, k) {
      if (k && st.events[k - 1].p !== e.p && e.c != null) ok(e.c <= (e.p > 4 ? gl.overtime : gl.quarter) * 600 + 1e-6, g.id + ': period ' + e.p + ' clock ' + e.c + ' above its length');
    });
    void starts;
    out.games++; out.ot += ots;
    out.pts += st.score[0] + st.score[1];
    out.poss += st.events.filter(function (e) { return e.t === 'shot' && e.r === 1 || e.t === 'tov' || e.t === 'reb' && e.k === 'defensive'; }).length;
  });
  return out;
}

// 1) defaults
var std = dynasty();
ok(std.league.rules.quarterMinutes === 12 && std.league.rules.overtimeMinutes === 5, 'new dynasty default is not 12 / 5');
ok(D.gameLength(std.league.rules).pool === 240, 'standard pool is not 240');
ok(D.gameLength({}).quarter === 12 && D.gameLength({ quarterMinutes: 0 }).quarter === 12, 'missing / invalid quarter length is not 12');
var a = play(std, 60, 'end');

// 2) custom lengths
var results = { 12: a };
[[10, 5], [8, 3], [6, 2], [1, 1]].forEach(function (x) {
  var s = dynasty({ quarterMinutes: x[0], overtimeMinutes: x[1] });
  ok(D.gameLength(s.league.rules).regulation === 4 * x[0], x[0] + ': regulation length');
  results[x[0]] = play(s, 60, x[0] === 8 ? 'periods' : 'end');
  // rotations: pool and recommendations
  var T = Ro.totals(s);
  ok(T.total === 20 * x[0] && T.max === 4 * x[0], x[0] + ': rotation pool ' + T.total + ' / max ' + T.max);
  var team = s.userTeamId, rec = Ro.recommend(s, team);
  var sum = Object.keys(rec.minutes).reduce(function (q, k) { return q + rec.minutes[k]; }, 0);
  ok(sum === 20 * x[0], x[0] + ': coach recommendation sums to ' + sum + ', not ' + 20 * x[0]);
  ok(Object.keys(rec.minutes).every(function (k) { return rec.minutes[k] <= 4 * x[0]; }), x[0] + ': recommendation above the game length');
});
// production scales with length (same schedule, 60 games each): possessions and points per minute stay level
var perMin = function (r, q) { return r.pts / r.games / (4 * q); };
[10, 8, 6].forEach(function (q) {
  var ratio = perMin(results[q], q) / perMin(results[12], 12);
  ok(ratio > 0.85 && ratio < 1.15, q + '-minute quarters: points per minute ' + ratio.toFixed(2) + '× the standard');
  var pr = (results[q].poss / results[q].games) / (results[12].poss / results[12].games);
  ok(Math.abs(pr - q / 12) < 0.12, q + '-minute quarters: possessions ' + pr.toFixed(2) + '× (expected about ' + (q / 12).toFixed(2) + ')');
});

// 3) validation
var bad = D.validateRules(Object.assign({}, D.DEFAULT_RULES, { quarterMinutes: 13, overtimeMinutes: 0 }));
ok(!bad.valid && bad.errors.quarterMinutes && bad.errors.overtimeMinutes, 'out-of-range lengths accepted');
ok(D.validateRules(Object.assign({}, D.DEFAULT_RULES, { quarterMinutes: '7', overtimeMinutes: '4' })).valid, '7 / 4 rejected');

// 4) changing it in a dynasty
var s4 = dynasty();
var team4 = s4.userTeamId, rot = Ro.defaults ? null : null;
var rec4 = Ro.recommend(s4, team4);
// a saved rotation on the 240 pool
var draft = Ro.defaults(s4, team4);
var st4 = Ro.store(s4, team4, draft);
ok(st4.valid, 'could not store a rotation: ' + (st4.errors || []).join(' '));
if (!st4.valid) draft = null;
rec4 = { minutes: JSON.parse(JSON.stringify(s4.rotations ? s4.rotations[team4].minutes : {})) };
// preseason: applies at once, rotations rescale
var r1 = D.changeRules(s4, Object.assign({}, s4.league.rules, { quarterMinutes: 10 }));
ok(r1.ok && s4.league.rules.quarterMinutes === 10, 'preseason change did not apply');
if (draft) {
  var sr = s4.rotations[team4], tot = Object.keys(sr.minutes).reduce(function (q, k) { return q + sr.minutes[k]; }, 0);
  ok(tot === 200, 'rescaled rotation sums to ' + tot + ', not 200');
  ok(Object.keys(sr.minutes).every(function (k) { return sr.minutes[k] <= 40; }), 'rescaled rotation above 40 minutes');
  ok(sr.review && sr.review.from === 48 && sr.review.to === 40, 'rescaled rotation not flagged for review');
  ok(Ro.validate(s4, team4, sr).valid, 'rescaled rotation is invalid: ' + Ro.validate(s4, team4, sr).errors.join(' '));
  ok(!!Ro.forEngine(s4, team4), 'rescaled rotation not used by the engine');
  var again = JSON.parse(JSON.stringify(sr)); Ro.store(s4, team4, again);
  ok(!s4.rotations[team4].review, 'saving did not clear the review flag');
  // proportional: a 36-minute player becomes 30
  var big = Object.keys(rec4.minutes).filter(function (k) { return rec4.minutes[k] === 36; })[0];
  if (big) ok(Math.abs(sr.minutes[big] - 30) <= 1, '36 minutes rescaled to ' + sr.minutes[big] + ', not about 30');
}
// in season: needs confirmation; a game in progress and finished games keep their length
var guard = 0;
while (s4.calendar.phase !== 'regular-season' && guard++ < 60) Sim.advanceDay(s4);
for (var d = 0; d < 3; d++) Sim.advanceDay(s4);
ok(D.seasonInProgress(s4), 'could not reach the regular season');
var finished = Object.keys(s4.gameLog.games).map(function (id) { return s4.gameLog.games[id]; });
var live = regular(s4).filter(function (g) { return g.status !== 'final'; })[0];
var liveSt = E.create(s4, live); E.run(liveSt, 'half');
var r2 = D.changeRules(s4, Object.assign({}, s4.league.rules, { quarterMinutes: 8, overtimeMinutes: 3 }));
ok(!r2.ok && r2.needsConfirmation && s4.league.rules.quarterMinutes === 10, 'in-season change applied without confirmation');
var r3 = D.changeRules(s4, Object.assign({}, s4.league.rules, { quarterMinutes: 8, overtimeMinutes: 3 }), { confirmGameLength: true });
ok(r3.ok && s4.league.rules.quarterMinutes === 8 && s4.league.rules.overtimeMinutes === 3 && !r3.scheduled.length, 'confirmed in-season change did not apply now');
ok(liveSt.rules.periodSec === 600, 'the game in progress changed length');
E.run(liveSt, 'end');
var liveMin = liveSt.stats[0].reduce(function (q, x) { return q + x.sec; }, 0) / 60, liveOT = Math.max(0, liveSt.period - 4);
ok(Math.abs(liveMin - (200 + 25 * liveOT)) < 0.1, 'the game in progress did not finish at its own length (' + liveMin.toFixed(2) + ' team minutes)');
ok(finished.length > 0 && finished.every(function (rec) { return rec.rules && rec.rules.periodSec === 600; }), 'finished games lost their length');
var nextG = regular(s4).filter(function (g) { return g.status !== 'final' && g.id !== live.id; })[0];
ok(E.create(s4, nextG).rules.periodSec === 480, 'the next game does not use the new length');

// 5) migration 24 -> 25
var old = JSON.parse(JSON.stringify(std)); old.schemaVersion = 24; delete old.league.rules.quarterMinutes; delete old.league.rules.overtimeMinutes;
var m = D.migrate(old);
ok(m.league.rules.quarterMinutes === 12 && m.league.rules.overtimeMinutes === 5, 'migration: missing length not 12 / 5');
var old10 = JSON.parse(JSON.stringify(std)); old10.schemaVersion = 24; old10.league.rules.quarterMinutes = 10; delete old10.league.rules.overtimeMinutes;
var m10 = D.migrate(old10);
ok(m10.league.rules.quarterMinutes === 10 && m10.league.rules.overtimeMinutes === 5, 'migration: chosen 10-minute quarters not kept');
ok(D.validateDynasty(m).valid, 'migrated save invalid: ' + JSON.stringify(D.validateDynasty(m).errors));

// 6) presets
var cfg = PR.leagueConfig({ leagueName: 'Preset League', gmName: 'Preset GM', inauguralYear: '2026' }, Object.assign({}, D.DEFAULT_RULES, { quarterMinutes: 8, overtimeMinutes: 3 }));
ok(cfg.rules && cfg.rules.quarterMinutes === 8 && cfg.rules.overtimeMinutes === 3, 'preset lost the game length');
ok(PR.validateConfig('league', cfg).length === 0, 'preset with a custom length is invalid: ' + PR.validateConfig('league', cfg).join(' '));
var oldPreset = { id: 'x', category: 'league', name: 'Old', formatVersion: 1, config: { setup: {}, excluded: [], rules: Object.assign({}, D.DEFAULT_RULES, { quarterMinutes: 10 }) } };
delete oldPreset.config.rules.overtimeMinutes;
var mp = PR.migrate(oldPreset);
ok(mp.config.rules.quarterMinutes === 10 && mp.config.rules.overtimeMinutes === 5, 'older preset: length not kept / overtime not 5');

function avg(r, q) { return 'pts/game ' + (r.pts / r.games / 2).toFixed(1) + '  OT games ' + r.ot; }
console.log('Game length · 60 games per length');
[12, 10, 8, 6, 1].forEach(function (q) { console.log('  ' + (q + '-min quarters').padEnd(16) + avg(results[q], q)); });
console.log('\n' + checks + ' checks, ' + (fails.length ? fails.length + ' FAILED' : 'all passed'));
fails.slice(0, 15).forEach(function (f) { console.log('  - ' + f); });
process.exitCode = fails.length ? 1 : 0;
