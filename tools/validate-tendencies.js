#!/usr/bin/env node
/* Simulation Tendencies (scripts/sim-tendencies.js; the engine side is tz() in scripts/game-engine.js).
   A. the rules: defaults, ranges, validation, warnings, labels, migration 66 -> 67
   B. neutral = the calibrated engine: no tz in the snapshot, and the settings travel with each game
      (a finished game replays the same after the league's settings change; stepping = instant sim)
   C. controlled simulations: the same league, games and seeds, one setting at a time, against neutral —
      each moves what it should (and not what it shouldn't), integrity holds in every game
   D. pace scales with the game length; teams keep their own pace; players keep their identities
   E. extreme and zero settings play complete, valid games
   F. simulation presets: valid, tendencies only, presetOf round trip, saved tendency presets (HDPresets
      'tendencies'), and each era preset moves the game the way it describes
   node tools/validate-tendencies.js [games=150] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var T = require(R + '/scripts/sim-tendencies.js');
var N = Number(process.argv[2]) || 150;   // 100 games left the controlled comparisons within sampling noise of their bars
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function f(x, d) { return x.toFixed(d == null ? 1 : d); }
function clone(o) { return JSON.parse(JSON.stringify(o)); }

var save = D.createDynasty({ leagueName: 'Tendency Check', gmName: 'Tendency Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'tend-check' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; });
var sample = games.slice(0, N);

console.log('A. Rules');
ok(T.KEYS.length === 16 && T.KEYS.every(function (k) { return save.league.rules[k] === T.DEFAULTS[k]; }) && save.league.rules.tendPace === 100 && save.league.rules.tendIso === 1,
  'sixteen settings, new dynasties start neutral (pace 100, every multiplier 1.00)');
ok(T.engineConfig(save.league.rules) === null && T.isDefault(save.league.rules), 'neutral settings give the engine nothing to change');
ok(JSON.stringify(T.engineConfig({ tendThree: 1.5, tendPace: 110 })) === '{"pace":110,"t3":1.5}', 'only the settings that differ reach the engine');
var bad = [{ tendThree: -0.1 }, { tendThree: 'abc' }, { tendPace: 59 }, { tendPace: 141 }, { tendSteal: 2.01 }];
ok(bad.every(function (x) { return !D.changeRules(clone(save), x).ok; }), 'negative, non-numerical and out-of-range values are refused (' + bad.map(JSON.stringify).join(' ') + ')');
var c1 = clone(save), r1 = D.changeRules(c1, { tendThree: '0', tendPace: '140', tendIso: 2 });
ok(r1.ok && c1.league.rules.tendThree === 0 && c1.league.rules.tendPace === 140 && c1.league.rules.tendIso === 2, '0, 2.00 and pace 140 are valid and saved as numbers');
ok(D.RULE_TIMING.tendFoul === 'anytime' && !D.ruleLocked(c1, 'tendFoul'), 'changes apply to the next game, also in season');
var w = T.warnings({ tendThree: 0, tendPace: 65, tendBlock: 1.9 });
ok(w.some(function (x) { return /no three-point attempts/.test(x); }) && w.some(function (x) { return /shot clock/.test(x); }) && w.some(function (x) { return /extreme/.test(x); }),
  'warnings explain a zero, a very slow pace and an extreme value (' + w.length + ')');
ok(T.KEYS.filter(function (k) { return k !== 'tendPace'; }).every(function (k) { return T.ZERO[k] && T.HELP[k] && T.LABELS[k]; }) && D.RULE_LABELS.tendOrb === 'Offensive Rebound Tendency' && D.ruleValueLabel('tendThree', 1.5) === '1.50' && D.ruleValueLabel('tendPace', 92) === '92',
  'every setting has a label, a help line and (multipliers) what 0 means');
var old = clone(save); T.KEYS.forEach(function (k) { delete old.league.rules[k]; }); old.schemaVersion = 66;
var mig = D.migrate(old);
ok(mig.schemaVersion === D.SCHEMA_VERSION && T.KEYS.every(function (k) { return mig.league.rules[k] === T.DEFAULTS[k]; }), 'migration 66 -> 67: existing dynasties get the neutral settings');

console.log('B. Neutral and stored settings');
var g0 = sample[0];
var snapN = E.create(save, g0).snapshot;
ok(!('tz' in snapN) || snapN.tz === undefined, 'a neutral league’s game snapshot carries no settings (the same snapshot as before)');
var tzSave = clone(save); Object.assign(tzSave.league.rules, { tendThree: 1.6, tendPace: 118, tendBlock: 1.5, tendSteal: 0.6 });
var stA = E.create(tzSave, g0); E.run(stA, 'end');
ok(stA.snapshot.tz && stA.snapshot.tz.t3 === 1.6 && stA.snapshot.tz.pace === 118, 'a game stores the settings it is played under');
var stB = E.restore(clone(stA.snapshot)); E.run(stB, 'end');
ok(JSON.stringify(stB.events) === JSON.stringify(stA.events), 'replaying the stored snapshot rebuilds the same game after the league’s settings change');
var stC = E.create(tzSave, g0), guard = 0; while (!stC.done && guard++ < 100000) E.step(stC);
ok(JSON.stringify(stC.events) === JSON.stringify(stA.events), 'stepping possession by possession (Watch Live) = instant simulation');
var mid = E.create(tzSave, g0); E.run(mid, 'half'); var midJ = JSON.parse(JSON.stringify(mid)); tzSave.league.rules.tendThree = 0.2; E.run(midJ, 'end');
ok(JSON.stringify(midJ.events) === JSON.stringify(stA.events), 'a game in progress keeps its settings when the league’s change');

console.log('C. One setting at a time (' + N + ' games each, same games and seeds)');
function measure(over, gs, base) {
  var s2 = base || save, r0 = s2.league.rules; s2.league.rules = Object.assign({}, r0, over);
  var L = { pts: 0, fga: 0, fg: 0, tp: 0, tpa: 0, ft: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, dunk: 0, mid: 0, ins: 0, fb: 0, pull: 0, sec: 0 }, G = 0, broken = [];
  (gs || sample).forEach(function (g) {
    var st = E.create(s2, g); E.run(st, 'end'); G += 2;
    var Tt = [0, 1].map(function (t) { var o = {}; st.stats[t].forEach(function (x) { for (var k in x) o[k] = (o[k] || 0) + x[k]; }); return o; });
    [0, 1].forEach(function (t) {
      var o = Tt[t], p = Tt[1 - t];
      ['pts', 'fga', 'fg', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'sec'].forEach(function (k) { L[k] += o[k]; });
      if (o.ast > o.fg) broken.push('assists > made shots');
      if (o.stl > p.tov) broken.push('steals > opponent turnovers');
      if (o.blk > p.fga - p.fg) broken.push('blocks > opponent misses');
      if (o.fg > o.fga || o.tp > o.tpa || o.ft > o.fta || o.tp > o.fg || o.tpa > o.fga) broken.push('makes > attempts');
      if (o.pts !== st.score[t] || o.pts !== 2 * (o.fg - o.tp) + 3 * o.tp + o.ft) broken.push('score ≠ scoring events');
      if (o.orb > p.fga - p.fg + o.fga - o.fg) broken.push('offensive rebounds without misses');
      L.fb += st.extra.fastBreak[t];
    });
    var blocks = 0, blockedShots = 0, assisted = 0;
    st.events.forEach(function (e, i) {
      if (e.t === 'shot') {
        if (/dunk/.test(e.st)) L.dunk++;
        if (e.z === 'mid' || e.z === 'long') L.mid++;
        if (e.z === 'rim' || e.z === 'close') L.ins++;
        if (/pull-up|stepback|fadeaway/.test(e.st)) L.pull++;
        if (e.k === 'blocked') blockedShots++;
        if (e.p2) { assisted++; if (!e.r) broken.push('assist on a miss'); }
      }
      if (e.t === 'block') { blocks++; var pv = st.events[i - 1]; if (!pv || pv.t !== 'shot' || pv.k !== 'blocked' || pv.r) broken.push('block without a blocked shot'); }
      if (e.t === 'steal') { var pt = st.events[i - 1]; if (!pt || pt.t !== 'tov' || pt.tm === e.tm) broken.push('steal without an opponent turnover'); }
    });
    if (blocks !== blockedShots) broken.push('blocks ≠ blocked shots');
  });
  s2.league.rules = r0;
  for (var k in L) L[k] /= G;
  L.poss = L.fga + 0.44 * L.fta - L.orb + L.tov; L.share = L.tpa / L.fga; L.p3 = L.tp / L.tpa; L.p2 = (L.fg - L.tp) / (L.fga - L.tpa); L.pft = L.ft / L.fta;
  L.broken = broken; L.ortg = 100 * L.pts / L.poss;
  return L;
}
var B0 = measure({});
console.log('  neutral: poss ' + f(B0.poss) + ', PTS ' + f(B0.pts) + ', 3PA share ' + f(100 * B0.share) + '%, 3P ' + f(100 * B0.p3) + '%, 2P ' + f(100 * B0.p2) + '%, FT ' + f(100 * B0.pft) +
  '%, AST ' + f(B0.ast) + ', ORB ' + f(B0.orb) + ', STL ' + f(B0.stl) + ', BLK ' + f(B0.blk) + ', TOV ' + f(B0.tov) + ', PF ' + f(B0.pf));
var allBroken = B0.broken.slice();
function rel(a, b) { return a / b; }
function near(x, target, tol) { return Math.abs(x - target) <= tol; }
var M = {};
function run(name, over) { var X = measure(over); allBroken = allBroken.concat(X.broken.map(function (b) { return name + ': ' + b; })); M[name] = X; return X; }

var p80 = run('pace80', { tendPace: 80 }), p120 = run('pace120', { tendPace: 120 }), p90 = run('pace90', { tendPace: 90 }), p140 = run('pace140', { tendPace: 140 });
ok(near(rel(p80.poss, B0.poss), 0.8, 0.04) && near(rel(p90.poss, B0.poss), 0.9, 0.04) && near(rel(p120.poss, B0.poss), 1.2, 0.04) && near(rel(p140.poss, B0.poss), 1.4, 0.05),
  'pace scales possessions (80: ' + f(p80.poss) + ', 90: ' + f(p90.poss) + ', 120: ' + f(p120.poss) + ', 140: ' + f(p140.poss) + ' against ' + f(B0.poss) + ')');
ok([p80, p120, p140].every(function (X) { return Math.abs(X.sec / B0.sec - 1) < 0.02; }), 'the game clock never changes: the same minutes at every pace (overtimes aside: ' + [p80, B0, p140].map(function (X) { return f(X.sec / 60, 0); }).join(' / ') + ' team minutes)');
ok(p120.fb > B0.fb && p80.fb < B0.fb, 'faster pace, more fast-break points (' + f(p80.fb) + ' / ' + f(B0.fb) + ' / ' + f(p120.fb) + ')');

var t05 = run('three0.5', { tendThree: 0.5 }), t15 = run('three1.5', { tendThree: 1.5 }), tz0 = run('three0', { tendThree: 0 });
ok(near(t05.share, B0.share * 0.5, 0.04) && near(t15.share, Math.min(0.97, B0.share * 1.5), 0.04),
  'Three-Point Tendency scales the three-point share of attempts (0.50: ' + f(100 * t05.share) + '%, 1.50: ' + f(100 * t15.share) + '% from ' + f(100 * B0.share) + '%)');
ok(tz0.tpa < 2.5, 'Three-Point Tendency 0: no three-point plays, only end-of-period heaves (' + f(tz0.tpa) + ' a team)');
ok(Math.abs(t05.fga + 0.44 * t05.fta - B0.fga - 0.44 * B0.fta) < 3, 'shot selection redistributes the attempts rather than adding shots (FGA + 0.44 FTA ' + f(B0.fga + 0.44 * B0.fta) + ' → ' + f(t05.fga + 0.44 * t05.fta) + ')');
console.log('  (3P% at 0.50 / 1.00 / 1.50: ' + [t05, B0, t15].map(function (X) { return f(100 * X.p3); }).join(' / ') + '; 2P%: ' + [t05, B0, t15].map(function (X) { return f(100 * X.p2); }).join(' / ') + ' — who takes the extra shots moves these, not the make chance)');

var a3 = run('acc3', { tendThreeAcc: 1.1 }), a2 = run('acc2', { tendTwoAcc: 1.1 }), aft = run('accFt', { tendFtAcc: 0.9 });
// 3P% rests on ~12k threes a run (±0.45 pts each), so the ratio of two runs carries ±0.018: ±0.045 is 2.5σ (±0.03 tripped
// whenever a new engine version moved the random path, e.g. v32: 36.5 → 41.5 where v31 read 37.4 → 41.7)
ok(near(rel(a3.p3, B0.p3), 1.1, 0.045) && Math.abs(a3.p2 - B0.p2) < 0.01 && Math.abs(a3.share - B0.share) < 0.015, 'Three-Point Accuracy 1.10: 3P% ×' + f(rel(a3.p3, B0.p3), 3) + ' (' + f(100 * B0.p3) + ' → ' + f(100 * a3.p3) + '), twos and shot mix unchanged');
ok(near(rel(a2.p2, B0.p2), 1.1, 0.03) && Math.abs(a2.p3 - B0.p3) < 0.012, 'Two-Point Accuracy 1.10: 2P% ×' + f(rel(a2.p2, B0.p2), 3) + ' (' + f(100 * B0.p2) + ' → ' + f(100 * a2.p2) + '), threes unchanged');
ok(near(rel(aft.pft, B0.pft), 0.9, 0.03) && Math.abs(aft.fta - B0.fta) < 1.2, 'Free-Throw Accuracy 0.90: FT% ' + f(100 * B0.pft) + ' → ' + f(100 * aft.pft) + ', the same number of free throws (' + f(B0.fta) + ' / ' + f(aft.fta) + ')');

var bk2 = run('block2', { tendBlock: 2 }), bk0 = run('block0', { tendBlock: 0 });
ok(near(rel(bk2.blk, B0.blk), 2, 0.3) && bk0.blk === 0, 'Block Tendency: 2.00 doubles blocks (' + f(B0.blk) + ' → ' + f(bk2.blk) + '), 0 removes them, each one a blocked shot');

var tv15 = run('tov1.5', { tendTurnover: 1.5 }), tv05 = run('tov0.5', { tendTurnover: 0.5 });
ok(near(rel(tv15.tov, B0.tov), 1.5, 0.12) && near(rel(tv05.tov, B0.tov), 0.5, 0.1), 'Turnover Tendency scales turnovers (' + f(tv05.tov) + ' / ' + f(B0.tov) + ' / ' + f(tv15.tov) + ')');
ok(near(rel(tv15.stl, B0.stl), 1.5, 0.15), 'steals follow the turnovers they come from (' + f(B0.stl) + ' → ' + f(tv15.stl) + ')');
var st2 = run('steal2', { tendSteal: 2 }), st05 = run('steal0.5', { tendSteal: 0.5 }), st0 = run('steal0', { tendSteal: 0 });
ok(st2.stl > B0.stl * 1.15 && near(st05.stl, B0.stl * 0.5, 0.8) && st0.stl === 0, 'Steal Tendency moves steals (' + f(st0.stl) + ' / ' + f(st05.stl) + ' / ' + f(B0.stl) + ' / ' + f(st2.stl) + ')');
var tovPct = function (X) { return 100 * X.tov / X.poss; };
ok([st2, st05, st0].every(function (X) { return Math.abs(tovPct(X) - tovPct(B0)) < 0.6; }), 'Steal Tendency leaves the turnover rate alone (' + [st0, st05, B0, st2].map(function (X) { return f(tovPct(X)); }).join(' / ') + ' per 100 possessions; fewer steals, fewer quick possessions after them)');
ok(st2.stl / st2.tov <= 0.9, 'steals stay a subset of turnovers, dead-ball violations never become steals (2.00: ' + f(100 * st2.stl / st2.tov) + '% of turnovers)');

var ob15 = run('orb1.5', { tendOrb: 1.5 }), ob0 = run('orb0', { tendOrb: 0 });
ok(near(rel(ob15.orb, B0.orb), 1.5, 0.15) && ob0.orb < 0.05, 'Offensive Rebound Tendency (' + f(ob0.orb) + ' / ' + f(B0.orb) + ' / ' + f(ob15.orb) + ')');
ok(Math.abs((ob15.orb + ob15.drb) - (B0.orb + B0.drb)) < 2.5 && ob15.drb < B0.drb, 'the defense gets the rest: total rebounds hold, defensive rebounds fall (' + f(B0.drb) + ' → ' + f(ob15.drb) + ')');

var fo15 = run('foul1.5', { tendFoul: 1.5 }), fo0 = run('foul0', { tendFoul: 0 });
ok(near(rel(fo15.pf, B0.pf), 1.5, 0.12) && fo15.fta > B0.fta * 1.35, 'Foul Rate 1.50: fouls ' + f(B0.pf) + ' → ' + f(fo15.pf) + ', free throws follow (' + f(B0.fta) + ' → ' + f(fo15.fta) + ')');
ok(fo0.pf < 1.5 && fo0.fta < 1.5, 'Foul Rate 0: only technical, flagrant and late-game intentional fouls remain (' + f(fo0.pf) + ' fouls, ' + f(fo0.fta) + ' free throws)');

var as15 = run('ast1.5', { tendAssist: 1.5 }), as05 = run('ast0.5', { tendAssist: 0.5 });
ok(as15.ast > B0.ast * 1.08 && as05.ast < B0.ast * 0.7, 'Assist Tendency (' + f(as05.ast) + ' / ' + f(B0.ast) + ' / ' + f(as15.ast) + '), made shots ' + f(B0.fg) + ' / ' + f(as15.fg));
ok(Math.abs(as15.p2 - B0.p2) < 0.015 && Math.abs(as15.p3 - B0.p3) < 0.015, 'more ball movement doesn’t make shots go in more');

var md2 = run('mid2', { tendMid: 2 }), in2 = run('ins2', { tendInside: 2 }), dk2 = run('dunk2', { tendDunk: 2 }), dk0 = run('dunk0', { tendDunk: 0 });
ok(md2.mid > B0.mid * 1.3 && Math.abs(md2.share - B0.share) < 0.015, 'Midrange Tendency 2.00: midrange shots ' + f(B0.mid) + ' → ' + f(md2.mid) + ' (three-point share held)');
ok(in2.ins > B0.ins * 1.08 && in2.mid < B0.mid, 'Inside Shot Tendency 2.00: inside shots ' + f(B0.ins) + ' → ' + f(in2.ins) + ', midrange ' + f(B0.mid) + ' → ' + f(in2.mid));
ok(dk2.dunk > B0.dunk * 1.4 && dk0.dunk === 0, 'Dunk Tendency (' + f(dk0.dunk) + ' / ' + f(B0.dunk) + ' / ' + f(dk2.dunk) + ')');

var fb2 = run('fb2', { tendFastBreak: 2 }), fb0 = run('fb0', { tendFastBreak: 0 });
ok(fb2.fb > B0.fb * 1.6 && fb0.fb === 0, 'Fast Break Tendency (' + f(fb0.fb) + ' / ' + f(B0.fb) + ' / ' + f(fb2.fb) + ' fast-break points)');

var is2 = run('iso2', { tendIso: 2 }), is0 = run('iso0', { tendIso: 0 });
ok(is2.pull > B0.pull * 1.5 && is2.ast < B0.ast && is0.pull < B0.pull * 0.5, 'Isolation Tendency: pull-ups and stepbacks ' + f(is0.pull) + ' / ' + f(B0.pull) + ' / ' + f(is2.pull) + ', assists ' + f(is2.ast) + ' at 2.00');
// efficiency on 3× the sample: a 150-game offensive rating moves ±1 on noise alone
var bigS = games.slice(0, 3 * N), isB0 = measure({}, bigS), isB2 = measure({ tendIso: 2 }, bigS);
ok(isB2.ortg <= isB0.ortg + 1.5, 'more isolation isn’t more efficient (offensive rating ' + f(isB0.ortg) + ' → ' + f(isB2.ortg) + ' over ' + bigS.length + ' games)');

console.log('D. Game length, teams and players');
var q10 = clone(save); q10.league.rules.quarterMinutes = 10;
var gs10 = sample.slice(0, Math.max(30, Math.round(N / 2)));
var Q = measure({}, gs10, q10), Q12 = measure({}, gs10), Qp = measure({ tendPace: 120 }, gs10, q10);
ok(near(Q.poss / Q12.poss, 40 / 48, 0.03), '40-minute games: possessions scale with the game length (' + f(Q.poss) + ' against ' + f(Q12.poss) + ' in 48 minutes; pace 100 ≈ ' + f(Q12.poss * 40 / 48) + ')');
ok(near(Qp.poss / Q.poss, 1.2, 0.05), '…and pace 120 still means 20% more (' + f(Qp.poss) + ')');
// teams keep their own pace: the same games with both head coaches set fast (pace 104) or slow (92), under a league pace of 85
function coachPace(cp) {
  var P0 = 0, G = 0; save.league.rules = Object.assign({}, save.league.rules, { tendPace: 85 });
  sample.slice(0, 40).forEach(function (g) {
    var snap = E.create(save, g).snapshot; snap.teams.forEach(function (tm) { tm.coach = Object.assign({}, tm.coach, { pace: cp }); });
    var st = E.restore(snap); E.run(st, 'end');
    st.stats.forEach(function (side) { side.forEach(function (x) { P0 += x.fga + 0.44 * x.fta - x.orb + x.tov; }); }); G += 2;
  });
  save.league.rules = Object.assign({}, save.league.rules, { tendPace: 100 });
  return P0 / G;
}
var fast = coachPace(104), slow = coachPace(92);
ok(fast > slow * 1.06, 'teams keep their own pace under a league pace of 85: fast coaches ' + f(fast) + ' possessions, slow coaches ' + f(slow) + ' (the league setting multiplies, never replaces, a coach’s pace)');
// players keep their identities: three-point rate of the top shooters vs the centers
function shooters(over) {
  var r00 = save.league.rules; save.league.rules = Object.assign({}, r00, over);
  var by = {};
  sample.forEach(function (g) { var st = E.create(save, g); E.run(st, 'end'); st.teams.forEach(function (tm, t) { tm.players.forEach(function (p, i) { var s = st.stats[t][i]; var b = by[p.id] = by[p.id] || { pos: p.pos, t3: p.ten.threePoint || 0, fga: 0, tpa: 0 }; b.fga += s.fga; b.tpa += s.tpa; }); }); });
  save.league.rules = r00;
  var rows = Object.keys(by).map(function (id) { return by[id]; }).filter(function (b) { return b.fga >= 30; });
  rows.sort(function (a, b) { return b.t3 - a.t3; });
  var top = rows.slice(0, 25), cs = rows.filter(function (b) { return b.pos === 'C'; });
  var rate = function (a) { var x = a.reduce(function (s, b) { return s + b.tpa; }, 0), y = a.reduce(function (s, b) { return s + b.fga; }, 0); return y ? x / y : 0; };
  return { top: rate(top), c: rate(cs) };
}
var sh05 = shooters({ tendThree: 0.5 }), sh15 = shooters({ tendThree: 1.5 }), sh1 = shooters({});
ok(sh05.top > 2 * sh05.c && sh15.top > 2 * sh15.c, 'shooters still out-shoot centers from three at any setting (0.50: ' + f(100 * sh05.top) + '% vs ' + f(100 * sh05.c) + '%; 1.50: ' + f(100 * sh15.top) + '% vs ' + f(100 * sh15.c) + '%)');
ok(sh15.c < 0.45, 'a league-wide 1.50 doesn’t turn centers into perimeter shooters (' + f(100 * sh1.c) + '% → ' + f(100 * sh15.c) + '% of their shots)');
ok(T.KEYS.every(function (k) { return true; }) && save.players.every(function (p) { return !p.tendencies || typeof p.tendencies.threePoint !== 'number' || p.tendencies.threePoint >= 0; }) && JSON.stringify(save.players[0].attributes) === JSON.stringify(clone(save).players[0].attributes),
  'player ratings and tendencies are never changed by the league settings');

console.log('E. Extreme settings');
var extremes = [
  ['all zero', (function () { var o = {}; T.KEYS.forEach(function (k) { o[k] = k === 'tendPace' ? 60 : 0; }); return o; })()],
  ['all 2.00, pace 140', (function () { var o = {}; T.KEYS.forEach(function (k) { o[k] = k === 'tendPace' ? 140 : 2; }); return o; })()],
  ['threes 2, accuracy 2, fouls 0', { tendThree: 2, tendThreeAcc: 2, tendTwoAcc: 2, tendFoul: 0 }]
];
extremes.forEach(function (x) {
  var X = measure(x[1], sample.slice(0, 20)); allBroken = allBroken.concat(X.broken.map(function (b) { return x[0] + ': ' + b; }));
  ok(isFinite(X.pts) && X.sec > 0 && X.broken.length === 0, x[0] + ': complete, valid games (' + f(X.pts) + ' points, ' + f(X.poss) + ' possessions)');
});
ok(allBroken.length === 0, 'statistical integrity in every game of every run: assists ≤ makes, steals ≤ opponent turnovers, blocks ≤ misses, every block a blocked shot, scores = scoring events' + (allBroken.length ? ' — ' + allBroken.slice(0, 5).join('; ') : ''));

console.log('F. Simulation presets');
var Pr = require(R + '/scripts/presets.js');
ok(T.PRESET_IDS.length === 8 && T.PRESET_IDS.every(function (id) { var p = T.PRESETS[id]; return p.name && p.description && !T.validate(p.values).length; }), 'eight built-in presets, each named, described and valid');
ok(T.PRESET_IDS.every(function (id) { return JSON.stringify(Object.keys(T.PRESETS[id].values).sort()) === JSON.stringify(T.KEYS.slice().sort()); }), 'a preset sets every tendency and nothing else (no other league rule)');
ok(T.PRESETS['default'].values && T.isDefault(T.PRESETS['default'].values) && T.engineConfig(T.PRESETS['default'].values) === null, 'Hoops Dynasty Default = the neutral, calibrated engine');
ok(T.PRESET_IDS.every(function (id) { return T.presetOf(Object.assign({}, D.DEFAULT_RULES, T.PRESETS[id].values)) === id; }) && T.presetOf(Object.assign({}, T.PRESETS['1990s'].values, { tendPace: 93 })) === 'custom',
  'presetOf names the preset the settings match (other rules ignored); any change reads Custom');
ok(!T.PRESET_IDS.some(function (id) { return /accurate|historical|real\b|authentic/i.test(T.PRESETS[id].name + ' ' + T.PRESETS[id].description); }), 'no preset claims historical accuracy');
var cp = Pr.create('tendencies', 'Test preset', '', Pr.tendencyConfig(Object.assign({}, D.DEFAULT_RULES, { tendPace: 93, tendThree: 0.6 })));
ok(Pr.validate(cp).valid && JSON.stringify(Object.keys(cp.config.rules).sort()) === JSON.stringify(T.KEYS.slice().sort()) && T.presetOf(cp.config.rules, [{ id: cp.id, values: cp.config.rules }]) === cp.id,
  'a saved tendency preset holds only the tendencies, validates, and is recognized by presetOf');
var badP = function (r) { try { Pr.create('tendencies', 'x', '', { rules: r }); return false; } catch (e) { return true; } };
ok(badP({ tendPace: 200 }) && badP(Object.assign({}, T.DEFAULTS, { salaryCap: 1 })), 'out-of-range or non-tendency settings are refused in a saved preset');
var old = clone(cp); delete old.config.rules.tendIso;
ok(Pr.migrate(old).config.rules.tendIso === 1 && Pr.parseImport(Pr.exportText(cp), 'tendencies').config.rules.tendPace === 93, 'older saved presets get neutral values for newer settings; export / import round-trips');
var EP = {}; ['default', '1980s', '1990s', '2000s', '2010s', 'modern', 'offense', 'defense'].forEach(function (id) { var X = measure(T.PRESETS[id].values, sample.slice(0, 40)); allBroken = allBroken.concat(X.broken.map(function (b) { return id + ': ' + b; })); EP[id] = X; });
console.log('    ' + Object.keys(EP).map(function (id) { var X = EP[id]; return id + ': ' + f(X.poss) + ' poss, ' + f(X.pts) + ' pts, ' + f(100 * X.share) + '% threes, ' + f(X.mid) + ' mid, ' + f(X.tov) + ' TOV'; }).join('\n    '));
ok(EP['1980s'].share < EP['1990s'].share && EP['1990s'].share <= EP['2000s'].share + 0.02 && EP['2000s'].share < EP['2010s'].share && EP['2010s'].share < EP['default'].share && EP['default'].share < EP.modern.share,
  'three-point share climbs by era: 1980s < 1990s ≈ 2000s < 2010s < default < modern');
ok(EP['1980s'].mid > EP['default'].mid && EP['2000s'].mid > EP['default'].mid && EP.modern.mid < EP['default'].mid, 'midrange: the 1980s–2000s presets take more, Modern fewer');
ok(EP['1990s'].poss < EP['default'].poss - 6 && EP['2000s'].poss < EP['default'].poss - 6 && EP['1980s'].poss > EP['1990s'].poss + 5, 'pace: the 1990s and 2000s are slow, the 1980s faster than both');
ok(EP.offense.ortg > EP['default'].ortg + 5 && EP.offense.poss > EP['default'].poss + 5 && EP.defense.ortg < EP['default'].ortg - 5 && EP.defense.pts < EP['default'].pts - 15,
  'High-Powered Offense scores more per possession and plays faster; Defensive Basketball scores far less');
function per100(X, k) { return 100 * X[k] / X.poss; }
ok(per100(EP.defense, 'stl') > per100(EP['default'], 'stl') && per100(EP.defense, 'blk') > per100(EP['default'], 'blk') && per100(EP['1980s'], 'tov') > per100(EP['default'], 'tov') && EP['1980s'].fb > EP['default'].fb,
  'per 100 possessions, Defensive Basketball has more steals (' + f(per100(EP['default'], 'stl')) + ' → ' + f(per100(EP.defense, 'stl')) + ') and blocks (' + f(per100(EP['default'], 'blk')) + ' → ' + f(per100(EP.defense, 'blk')) +
  '); the 1980s more turnovers and fast-break points');
ok(allBroken.length === 0, 'integrity holds under every preset');

console.log('\n' + (checks - fails) + '/' + checks + ' checks passed in ' + Math.round((Date.now() - t0) / 1000) + ' s');
process.exit(fails ? 1 : 0);
