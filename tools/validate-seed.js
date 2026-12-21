#!/usr/bin/env node
/* League seeds (HDDynasty.createDynasty setup.seed, HDRandom.seedOf).
   Every random draw for a league (players, coaches, staff, schedule, contracts, the game
   engine, development, the draft, free agency, retirement...) comes from seedOf(save):
   save.seed, else the save id. Checks:
   - the same seed and setup build the same league (only the save id, the news ids made
     from it and timing metadata differ), and simulate the same games;
   - a different seed builds a different league; without a seed the league is random and
     save.seed defaults to the save id (so play is exactly as before);
   - the seed is stored, trimmed, capped, survives export / load, and the save validates;
   - an older save without save.seed draws from its id exactly as before.
   node tools/validate-seed.js [days=30] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var G = require(R + '/scripts/game-sim.js');
var Rnd = require(R + '/scripts/random.js');
var Season = require(R + '/scripts/season.js');
var DAYS = Number(process.argv[2]) || 30;

var fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  ok   ' : '  FAIL ') + msg); if (!c) fails++; }
var NOW = new Date('2026-01-01T00:00:00Z');
function make(seed, extra) {
  return D.createDynasty(Object.assign({ leagueName: 'Seed Check', gmName: 'Seed Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed }, extra || {}), F, NOW);
}
// the parts that are identity or timing, not content: the save id, ids hashed from it, generation time, wall-clock stamps
function norm(s) {
  return JSON.stringify(s).split(s.id).join('ID').replace(/"news-[a-z0-9]+"/g, '"N"').replace(/"generationMs":\d+/g, '"generationMs":0')
    .replace(/"archivedAt":"[^"]*"/g, '"archivedAt":""');
}
function firstDiff(a, b) {
  var out = null;
  (function walk(x, y, p) {
    if (out || JSON.stringify(x) === JSON.stringify(y)) return;
    if (x && y && typeof x === 'object' && typeof y === 'object') { new Set(Object.keys(x).concat(Object.keys(y))).forEach(function (k) { walk(x[k], y[k], p + '.' + k); }); }
    else out = p + ': ' + JSON.stringify(x) + ' vs ' + JSON.stringify(y);
  })(JSON.parse(a), JSON.parse(b), '');
  return out;
}
var names = function (s) { return s.players.slice(0, 20).map(function (p) { return p.firstName + ' ' + p.lastName + ' ' + p.overall; }).join(', '); };

/* --- creation ------------------------------------------------------------------------- */
var a = make('balance-1'), b = make('balance-1'), c = make('balance-2');
ok(a.id !== b.id, 'two leagues from one seed still get their own save ids');
ok(a.seed === 'balance-1' && b.seed === 'balance-1', 'the seed is stored on the save');
var na = norm(a), nb = norm(b);
ok(na === nb, 'the same seed builds the same league: ' + a.players.length + ' players, ' + (a.coaches ? 'coaches, ' : '') + 'schedule, contracts' + (na === nb ? '' : ' (first difference ' + firstDiff(na, nb) + ')'));
ok(names(a) !== names(c), 'a different seed builds a different league');
var r1 = make(), r2 = make();
ok(r1.seed === r1.id && r2.seed === r2.id, 'without a seed, save.seed is the save id');
ok(names(r1) !== names(r2), 'without a seed every league is different (random, as before)');
ok(make('  balance-1  ').seed === 'balance-1' && names(make('  balance-1  ')) === names(a), 'the seed is trimmed');
ok(make('x'.repeat(200)).seed.length === 64, 'the seed is capped at 64 characters');
ok(make(42).seed === '42' && make('').seed !== '', 'a number works as a seed; an empty one means random');
var setupB = make('balance-1', { franchiseId: 'fr-002' });
ok(setupB.userTeamId === 'fr-002' && names(setupB) === names(a), 'the seed decides the players whichever team you manage');

/* --- the save ------------------------------------------------------------------------- */
ok(D.validateDynasty(a).valid, 'a seeded save validates');
var back = D.migrate(JSON.parse(JSON.stringify(D.exportPayload(a).dynasty)));
ok(back.seed === 'balance-1' && D.validateDynasty(back).valid, 'the seed survives export / load');

/* --- older saves ---------------------------------------------------------------------- */
var old = JSON.parse(JSON.stringify(r1)); delete old.seed;
ok(Rnd.seedOf(old) === old.id && Rnd.seedOf(r1) === r1.id, 'a save without a seed draws from its id (older saves unchanged)');
var game = r1.schedule.seasons[r1.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; })[0];
ok(E.snapshot(old, game).rng === E.snapshot(r1, game).rng, 'the game engine seeds an older save’s games exactly as before');

/* --- simulation ----------------------------------------------------------------------- */
var start = a.schedule.seasons[a.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; })[0].date;
var to = Season.addDays(start, DAYS);
G.advanceTo(a, to); G.advanceTo(b, to); G.advanceTo(c, to);
var played = a.schedule.seasons[a.calendar.seasonYear].games.filter(function (g) { return g.status === 'final'; });
var sa = norm(a), sb = norm(b);
ok(played.length > 50 && sa === sb, 'the same seed plays the same ' + played.length + ' games, box scores, injuries and moves' + (sa === sb ? '' : ' (first difference ' + firstDiff(sa, sb) + ')'));
var scores = function (s) { return s.schedule.seasons[s.calendar.seasonYear].games.filter(function (g) { return g.status === 'final'; }).map(function (g) { return g.homeScore + '-' + g.awayScore; }).join(); };
ok(scores(a) !== scores(c), 'a different seed plays different games');

console.log('\n' + checks + ' checks, ' + fails + ' failures');
process.exit(fails ? 1 : 0);
