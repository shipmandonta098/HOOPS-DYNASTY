#!/usr/bin/env node
/* Validates HDTeamCompare (scripts/team-compare.js) with a real league:
     A any two teams: every team against the user's team and the reverse; values 0–100, ranks 1…N,
       swapping A and B mirrors the result; the default pair is the user's team and its next opponent
     B scopes: each team value is the minutes × role weighted mean (rotation), the starters' mean
       (starting five) or the whole roster's (full roster), checked by an independent computation;
       minutes matter in the rotation scope only
     C positional weighting: a center's ball handling counts less than the point guard's; a center who
       runs pick-and-roll counts more than one who doesn't; skills without a role weigh by minutes only
     D game-ready: an injured star leaves the lineup, the minutes still add up (none above the game
       length), the starters are healthy; fatigue lowers physical ratings, never mental ones; baseline
       ignores both
     E league context: strengths are top 20% and ≥ 0.75 SD, weaknesses bottom 20% and ≤ −0.75 SD; a
       team made into great shooters gets the strength and a matchup edge
     F roster construction: starting / bench overall, depth, injuries, 80+ count, positional depth
     G no side effects: the save is byte-identical afterwards and no random numbers are drawn
     H custom league size (teams removed) and game length (10-minute quarters)
     I cache: reused for the same state, recomputed after a roster move or a new day
     J mid-season: projected matchups carry real season lines after games are played
   Usage: node tools/validate-team-compare.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var R = require('../scripts/rotations.js');
var E = require('../scripts/energy.js');
var TC = require('../scripts/team-compare.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function roster(s, tid) { return s.players.filter(function (p) { return p.teamId === tid; }); }
function near(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-6); }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'Compare League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var user = base.userTeamId, N = base.teams.length;
console.log('League (seed ' + SEED + ') on ' + base.calendar.currentDate + ', ' + N + ' teams');

console.log('A) any two teams');
(function () {
  var s = clone(base), bad = [], mirror = true;
  s.teams.forEach(function (t) {
    if (t.id === user) return;
    var c = TC.compare(s, user, t.id, {}), r = TC.compare(s, t.id, user, {});
    c.categories.forEach(function (cat, i) {
      [cat].concat(cat.attributes).forEach(function (x) {
        if (!(x.a >= 0 && x.a <= 100 && x.b >= 0 && x.b <= 100)) bad.push(t.id + ' ' + x.label + ' value');
        if (!(x.rankA >= 1 && x.rankA <= N && x.rankB >= 1 && x.rankB <= N)) bad.push(t.id + ' ' + x.label + ' rank');
      });
      if (r.categories[i].a !== cat.b || r.categories[i].b !== cat.a || r.categories[i].rankA !== cat.rankB) mirror = false;
    });
    if (r.matchups.some(function (m, i) { return (m.a && m.a.id) !== (c.matchups[i].b && c.matchups[i].b.id); })) mirror = false;
  });
  ok(!bad.length, 'every pair: values 0–100, ranks 1…' + N + ' ' + bad.slice(0, 3).join('; '));
  ok(mirror, 'swapping A and B mirrors values, ranks and the starting matchups');
  var pair = TC.defaultPair(s), next = TC.nextOpponent(s, user);
  ok(pair.a === user && next && pair.b === next.teamId && pair.b !== user, 'default pair: your team vs your next opponent (' + pair.b + ')');
  ok(TC.compare(s, user, 'fr-none', {}) === null, 'an unknown team gives no comparison');
  var c = TC.compare(s, user, pair.b, {});
  ok(c.categories.map(function (x) { return x.id; }).join() === 'inside,outside,playmaking,defense,rebounding,athleticism,mental', 'categories: the attribute groups plus Mental');
  ok(c.categories.filter(function (x) { return x.id === 'defense'; })[0].attributes.some(function (a) { return a.key === 'defConsistency'; }), 'Defensive Consistency sits under Defense');
  var h = c.a;
  ok(h.overall === require('../scripts/roster.js').teamOverall(roster(s, user)) && h.rosterSize === roster(s, user).length && h.coach && h.conference && h.division, 'header: live team overall, roster size, coach, conference and division');
})();

// independent computation of one team value
function expected(s, teamId, key, scope) {
  var lu = TC.lineup(s, teamId, 'baseline'), list = [];
  if (scope === 'starters') TC.POSITIONS.forEach(function (k) { list.push({ p: lu.players.filter(function (p) { return p.id === lu.starters[k]; })[0], w: 1 }); });
  else if (scope === 'roster') lu.players.forEach(function (p) { list.push({ p: p, w: 1 }); });
  else lu.players.forEach(function (p) { if (lu.minutes[p.id] > 0) list.push({ p: p, w: lu.minutes[p.id] }); });
  var sw = 0, sv = 0;
  list.forEach(function (x) { var w = x.w * TC.roleWeight(x.p, key, lu.positions[x.p.id]); var v = x.p.attributes[key] != null ? x.p.attributes[key] : x.p.mental[key]; sw += w; sv += w * v; });
  return sv / sw;
}

console.log('B) scopes and minute weighting');
(function () {
  var s = clone(base), tid = s.teams[3].id, bad = [];
  ['rotation', 'starters', 'roster'].forEach(function (sc) {
    var prof = TC.profile(s, tid, sc, 'baseline');
    ['threePoint', 'ballHandling', 'blocks', 'speed', 'iq', 'defConsistency'].forEach(function (k) { if (!near(prof.attrs[k], expected(s, tid, k, sc))) bad.push(sc + ' ' + k); });
  });
  ok(!bad.length, 'team values match the weighted means for all three scopes ' + bad.join(','));
  var lu = TC.lineup(s, tid, 'baseline'), G = R.gameMinutes(s);
  var total = Object.keys(lu.minutes).reduce(function (a, k) { return a + lu.minutes[k]; }, 0);
  ok(near(total, 5 * G, 0.5), 'the effective rotation uses the whole ' + 5 * G + '-minute pool');
  // move minutes from the starters to the worst player: rotation values change, roster and starters values don't
  var rot = R.get(s, tid), worst = roster(s, tid).sort(function (a, b) { return a.overall - b.overall; })[0];
  var before = { r: TC.profile(s, tid, 'rotation', 'baseline').categories.inside, f: TC.profile(s, tid, 'roster', 'baseline').categories.inside };
  var moved = 0;
  TC.POSITIONS.forEach(function (k) { var id = rot.units.starters[k]; if (id && id !== worst.id && moved < 30) { var m = Math.min(6, rot.minutes[id]); rot.minutes[id] -= m; moved += m; } });
  rot.minutes[worst.id] = (rot.minutes[worst.id] || 0) + moved;
  s.rotations = s.rotations || {}; s.rotations[tid] = rot;
  var valid = R.validate(s, tid, rot).valid;
  var after = { r: TC.profile(s, tid, 'rotation', 'baseline').categories.inside, f: TC.profile(s, tid, 'roster', 'baseline').categories.inside };
  ok(valid && !near(after.r, before.r, 1e-3) && near(after.f, before.f), 'a saved rotation\'s minutes move the rotation values (' + before.r.toFixed(2) + ' → ' + after.r.toFixed(2) + ') but not the full roster\'s');
})();

console.log('C) positional weighting');
(function () {
  var s = clone(base), p = clone(roster(s, user)[0]);
  p.tendencies = Object.assign({}, p.tendencies, { pnrHandler: 50, passFirst: 50, driveKick: 50, helpBlock: 50, onBallPressure: 50 });
  var pg = TC.roleWeight(p, 'ballHandling', 'PG'), c = TC.roleWeight(p, 'ballHandling', 'C');
  ok(c < pg * 0.6, 'ball handling: a center weighs ' + c.toFixed(2) + ' vs the point guard\'s ' + pg.toFixed(2));
  ok(TC.roleWeight(p, 'blocks', 'C') > TC.roleWeight(p, 'blocks', 'PG') * 1.5, 'rim protection: the center weighs more than the point guard');
  var hub = clone(p); hub.tendencies.pnrHandler = 100; hub.tendencies.passFirst = 100; hub.tendencies.driveKick = 100;
  var cHub = TC.roleWeight(hub, 'ballHandling', 'C');
  ok(cHub > c + 0.15 && cHub > 0.6, 'a center who runs pick-and-roll counts too (' + cHub.toFixed(2) + '): unconventional players aren\'t excluded');
  ok(['freeThrow', 'speed', 'stamina', 'iq', 'clutch'].every(function (k) { return TC.roleWeight(p, k, 'C') === 1 && TC.roleWeight(p, k, 'PG') === 1; }), 'free throws, athleticism and mental ratings weigh by minutes only');
  // zeroing the starting center's handle hurts the team far less than zeroing the point guard's
  var lu = TC.lineup(s, user, 'baseline'), base0 = TC.profile(s, user, 'rotation', 'baseline').attrs.ballHandling;
  function drop(id) { var x = clone(s); x.players.filter(function (q) { return q.id === id; })[0].attributes.ballHandling = 0; return base0 - TC.profile(x, user, 'rotation', 'baseline').attrs.ballHandling; }
  var dC = drop(lu.starters.C), dPG = drop(lu.starters.PG);
  ok(dC < dPG * 0.6, 'the center\'s ball handling barely moves the team (−' + dC.toFixed(1) + ') next to the point guard\'s (−' + dPG.toFixed(1) + ')');
})();

console.log('D) game-ready');
(function () {
  var s = clone(base), lu0 = TC.lineup(s, user, 'baseline'), G = R.gameMinutes(s);
  var star = lu0.players.filter(function (p) { return p.id === lu0.starters.PG; })[0];
  star.injury = { code: Object.keys(require('../scripts/injuries.js').CATALOG || { sprain: 1 })[0] || 'sprain', side: null, returnDate: '2099-01-01', seasonEnding: false };
  var lu = TC.lineup(s, user, 'ready');
  var total = Object.keys(lu.minutes).reduce(function (a, k) { return a + lu.minutes[k]; }, 0);
  ok(lu.out.some(function (p) { return p.id === star.id; }) && !lu.players.some(function (p) { return p.id === star.id; }), 'the injured starter is out of the game-ready lineup');
  ok(near(total, 5 * G, 0.5) && Object.keys(lu.minutes).every(function (k) { return lu.minutes[k] <= G + 1e-9; }), 'minutes still add up to ' + 5 * G + ' (' + total.toFixed(1) + '), none above ' + G);
  ok(TC.POSITIONS.every(function (k) { return lu.starters[k] && lu.starters[k] !== star.id; }), 'five healthy starters');
  var b1 = TC.profile(s, user, 'rotation', 'baseline'), b0 = TC.profile(clone(base), user, 'rotation', 'baseline');
  ok(near(b1.attrs.speed, b0.attrs.speed), 'baseline ignores the injury');
  var c = TC.compare(s, user, s.teams.filter(function (t) { return t.id !== user; })[0].id, { mode: 'ready' });
  ok(c.lineups.a.out.indexOf(star.id) !== -1 && c.construction.a.injured >= 1, 'the comparison lists the player as out');
  var tired = clone(base); roster(tired, user).forEach(function (p) { E.ensure(tired); p.condition.energy = 45; });
  var fresh = TC.profile(clone(base), user, 'rotation', 'ready'), worn = TC.profile(tired, user, 'rotation', 'ready'), wornBase = TC.profile(tired, user, 'rotation', 'baseline');
  ok(worn.attrs.speed < fresh.attrs.speed - 2 && near(worn.attrs.iq, fresh.attrs.iq) && near(worn.attrs.stamina, fresh.attrs.stamina), 'fatigue lowers speed (' + fresh.attrs.speed.toFixed(1) + ' → ' + worn.attrs.speed.toFixed(1) + '), not IQ or stamina');
  ok(near(wornBase.attrs.speed, fresh.attrs.speed), 'baseline ignores fatigue');
  ok(roster(tired, user).every(function (p) { var q = base.players.filter(function (x) { return x.id === p.id; })[0]; return JSON.stringify(p.attributes) === JSON.stringify(q.attributes); }), 'stored attributes untouched');
})();

console.log('E) league context, strengths and edges');
(function () {
  var s = clone(base), L = TC.league(s, 'rotation', 'baseline'), top = Math.ceil(N * TC.CONFIG.strengthShare), bad = [];
  s.teams.forEach(function (t) {
    var c = TC.compare(s, t.id, t.id === user ? s.teams[1].id : user, {});
    c.strengths.a.strengths.forEach(function (x) { if (!(x.rank <= top && x.z >= 0.75)) bad.push(t.id + ' ' + x.label); });
    c.strengths.a.weaknesses.forEach(function (x) { if (!(x.rank >= N - top + 1 && x.z <= -0.75)) bad.push(t.id + ' ' + x.label); });
    if (c.strengths.a.strengths.length > 4 || c.strengths.a.weaknesses.length > 4) bad.push(t.id + ' too many');
  });
  ok(!bad.length, 'every listed strength / weakness meets the rank and SD rule, at most four ' + bad.slice(0, 3).join('; '));
  var ranks = s.teams.map(function (t) { return L.dist.categories.outside.ranks[t.id]; }).sort(function (a, b) { return a - b; });
  ok(ranks[0] === 1 && ranks[ranks.length - 1] <= N, 'ranks start at 1 for the best team');
  var other = s.teams.filter(function (t) { return t.id !== user; })[5].id;
  roster(s, other).forEach(function (p) { p.attributes.threePoint = 97; p.attributes.midRange = 95; p.attributes.freeThrow = 95; });
  var c = TC.compare(s, other, user, {});
  ok(c.strengths.a.strengths.some(function (x) { return x.key === 'outside'; }), 'a team of great shooters gets Outside Scoring as a strength');
  ok(c.advantages.some(function (x) { return x.teamId === other && x.id === 'outside'; }), 'and an outside-shooting edge in the matchup');
})();

console.log('F) roster construction');
(function () {
  var s = clone(base), c = TC.compare(s, user, s.teams[1].id, {}), k = c.construction.a, lu = TC.lineup(s, user, 'baseline'), G = R.gameMinutes(s);
  var st = TC.POSITIONS.map(function (x) { return s.players.filter(function (p) { return p.id === lu.starters[x]; })[0].overall; });
  ok(near(k.startingOverall, st.reduce(function (a, b) { return a + b; }, 0) / 5), 'starting overall = the starters\' mean');
  var bench = lu.players.filter(function (p) { return TC.POSITIONS.every(function (x) { return lu.starters[x] !== p.id; }) && lu.minutes[p.id] > 0; });
  var bw = bench.reduce(function (a, p) { return a + lu.minutes[p.id]; }, 0), bv = bench.reduce(function (a, p) { return a + lu.minutes[p.id] * p.overall; }, 0) / bw;
  ok(near(k.benchOverall, bv) && near(k.benchMinutes, bw), 'bench overall = the reserves\' minutes-weighted overall (' + bv.toFixed(1) + ' over ' + bw + ' min)');
  ok(k.rotationDepth === lu.players.filter(function (p) { return lu.minutes[p.id] >= G * 10 / 48; }).length && k.count80 === roster(s, user).filter(function (p) { return p.overall >= 80; }).length, 'rotation depth and 80+ count');
  ok(TC.POSITIONS.every(function (x) { return k.depth[x].count >= 0; }) && TC.POSITIONS.reduce(function (a, x) { return a + k.depth[x].count; }, 0) === lu.players.length, 'positional depth covers every player once');
  ok(k.height > 70 && k.height < 90 && k.age > 18 && k.age < 40 && k.energy > 0, 'size, age and energy are sensible');
})();

console.log('G) no side effects');
(function () {
  var s = clone(base), before = JSON.stringify(s), rnd = Math.random, drew = 0;
  Math.random = function () { drew++; return rnd(); };
  TC.clearCache();
  ['rotation', 'starters', 'roster'].forEach(function (sc) { ['baseline', 'ready'].forEach(function (m) { s.teams.forEach(function (t) { TC.compare(s, user, t.id === user ? s.teams[1].id : t.id, { scope: sc, mode: m }); }); }); });
  Math.random = rnd;
  ok(JSON.stringify(s) === before, 'the save is byte-identical after every comparison');
  ok(drew === 0, 'no random numbers drawn (' + drew + ')');
})();

console.log('H) league size and game length');
(function () {
  var s = clone(base), keep = s.teams.slice(0, 20).map(function (t) { return t.id; });
  if (keep.indexOf(user) === -1) keep[0] = user;
  s.teams = s.teams.filter(function (t) { return keep.indexOf(t.id) !== -1; });
  var c = TC.compare(s, user, keep.filter(function (x) { return x !== user; })[0], {});
  ok(c.teams === 20 && c.categories.every(function (x) { return x.rankA <= 20 && x.rankB <= 20; }), '20-team league: ranks out of 20');
  var g = clone(base); g.league.rules.quarterMinutes = 10;
  var lu = TC.lineup(g, user, 'baseline'), total = Object.keys(lu.minutes).reduce(function (a, k) { return a + lu.minutes[k]; }, 0);
  ok(lu.G === 40 && near(total, 200, 0.5) && Object.keys(lu.minutes).every(function (k) { return lu.minutes[k] <= 40; }), '40-minute games: a 200-minute pool, nobody above 40');
  var cg = TC.compare(g, user, g.teams[1].id, { mode: 'ready' });
  ok(cg.gameLength === 40 && cg.construction.a.rotationDepth === lu.players.filter(function (p) { return lu.minutes[p.id] >= 40 * 10 / 48; }).length, 'rotation depth threshold scales with the game length');
})();

console.log('I) cache');
(function () {
  var s = clone(base);
  var L1 = TC.league(s, 'rotation', 'baseline'), L2 = TC.league(s, 'rotation', 'baseline');
  ok(L1 === L2, 'same state: the cached league is reused');
  var p = roster(s, user)[0], dest = s.teams.filter(function (t) { return t.id !== user; })[0].id; p.teamId = dest;
  var L3 = TC.league(s, 'rotation', 'baseline');
  ok(L3 !== L1 && L3.profiles[dest].construction.rosterSize === roster(s, dest).length, 'a roster move recomputes');
  s.calendar.currentDate = '2099-01-01';
  ok(TC.league(s, 'rotation', 'baseline') !== L3, 'a new day recomputes');
})();

console.log('J) mid-season');
(function () {
  var s = clone(base);
  var played = function () { return require('../scripts/schedule.js').record(s, s.calendar.seasonYear, user, 'regular'); };
  for (var i = 0; i < 120 && played().w + played().l < 10; i++) G.advanceDay(s);
  var pair = TC.defaultPair(s), c = TC.compare(s, pair.a, pair.b, {});
  var lines = c.matchups.filter(function (m) { return m.a && m.a.season && m.a.season.g > 0; }).length;
  ok(lines >= 4, 'starters carry this season\'s lines after ten games (' + lines + ' of 5)');
  ok(c.a.record.w + c.a.record.l > 0, 'record from the schedule (' + c.a.record.w + '–' + c.a.record.l + ')');
  ok(c.matchups.every(function (m) { return !m.a || !m.a.season || (m.a.season.pts >= 0 && m.a.season.g <= 82); }), 'season lines are well-formed');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
process.exit(fails ? 1 : 0);
