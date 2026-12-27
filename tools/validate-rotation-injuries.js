#!/usr/bin/env node
/* Saved rotations and injuries (HDRotations.coverInjuries; game-engine.js teamSide).
   A saved rotation that counts on an injured player used to be dropped for the whole
   game in favour of the staff's recommendation, so a benched player could suddenly play
   30+ minutes. Now each hole is covered from the user's own rotation. Checks:
   A. the model: a starter out -> his bench-unit counterpart starts and plays the starter's
      minutes instead of his own (not both), leaves the second unit, and his old minutes go
      back to the reserves already in the rotation;
      the minute pool stays whole, nobody passes the game length, the injured player gets
      nothing, a capped reserve keeps his cap, 0-minute players stay out; reserves and the
      closing unit are refilled; several injuries at once; deterministic, input untouched;
      null when the healthy roster can't cover the game; no-op without injured players.
   B. the engine: the game snapshot plays the covered rotation (not the recommendation).
   C. a stretch of games with a starter out: the benched player stays on short minutes,
      the backup starts, and the injured starter is back in his own slot once healthy
      (judged on games where he is the only rotation player out; the league is seeded so
      every run plays the same games: SEED=... to try another league).
   node tools/validate-rotation-injuries.js */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var G = require(R + '/scripts/game-sim.js');
var Ro = require(R + '/scripts/rotations.js');
var Season = require(R + '/scripts/season.js');

var fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  ok   ' : '  FAIL ') + msg); if (!c) fails++; }
var POS = Ro.POSITIONS;

var save = D.createDynasty({ leagueName: 'Rotation Injuries', gmName: 'Rotation Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: process.env.SEED || 'rotation-injuries-1' }, F);   // seeded: the same league every run
var tm = save.userTeamId, T = Ro.totals(save);
var mine = function (sv) { return sv.players.filter(function (p) { return p.teamId === tm; }); };
var byId = function (sv, id) { return sv.players.filter(function (p) { return p.id === id; })[0]; };
function injure(sv, id, days) {
  byId(sv, id).injury = { code: 'ankle-sprain', side: 'left', date: sv.calendar.currentDate, returnDate: Season.addDays(sv.calendar.currentDate, days) };
}
function sum(m) { return Object.keys(m).reduce(function (a, id) { return a + (m[id] || 0); }, 0); }

// A user rotation: the coach's default, with the best reserve ("the benched one") held to 6 minutes
var base = Ro.defaults(save, tm);
var starters0 = POS.map(function (k) { return base.units.starters[k]; });
var reserves = Object.keys(base.minutes).filter(function (id) { return starters0.indexOf(id) === -1 && base.minutes[id] > 0; })
  .sort(function (a, b) { return base.minutes[b] - base.minutes[a]; });
var benched = reserves[0], spare = base.minutes[benched] - 6;
base.minutes[benched] = 6;
var others = Object.keys(base.minutes).filter(function (id) { return id !== benched && base.minutes[id] > 0; }).sort(function (a, b) { return base.minutes[a] - base.minutes[b]; });
for (var i = 0; spare > 0 && i < others.length; i++) { var room = Math.min(spare, T.max - 12 - base.minutes[others[i]]); if (room > 0) { base.minutes[others[i]] += room; spare -= room; } }
var stored = Ro.store(save, tm, base);
ok(stored.valid !== false, 'a saved rotation with the best reserve held to 6 minutes (' + (byId(save, benched).firstName + ' ' + byId(save, benched).lastName) + ')');
var Rsaved = Ro.forEngine(save, tm);
var zeroIds = Object.keys(Rsaved.minutes).filter(function (id) { return !Rsaved.minutes[id]; });

/* --- A. the model --------------------------------------------------------------------- */
// the injured starter: SF unless his second-unit counterpart is the benched reserve (then the first spot where he isn't)
var k0 = Rsaved.bench[POS.indexOf('SF')] !== benched ? 'SF' : POS.filter(function (k, i) { return Rsaved.bench[i] !== benched; })[0];
var sIdx = POS.indexOf(k0), starterOut = Rsaved.starters[sIdx], backup = Rsaved.bench[sIdx];
var before = JSON.stringify(Rsaved);
var cov = Ro.coverInjuries(save, tm, Rsaved, [starterOut]);
ok(JSON.stringify(Rsaved) === before, 'the saved rotation itself is untouched');
ok(!!cov, 'a starter out: the rotation is covered, not dropped');
if (cov) {
  ok(cov.starters[sIdx] === (backup !== benched ? backup : cov.starters[sIdx]) && cov.starters.indexOf(starterOut) === -1, 'his bench-unit counterpart starts at ' + k0);
  ok(cov.minutes[starterOut] === 0 && sum(cov.minutes) === T.total, 'the injured starter gets no minutes; the pool stays ' + T.total);
  ok(Object.keys(cov.minutes).every(function (id) { return cov.minutes[id] >= 0 && cov.minutes[id] <= T.max && Number.isInteger(cov.minutes[id]); }), 'whole minutes, nobody past the game length (' + T.max + ')');
  var gain = cov.minutes[cov.starters[sIdx]] - Rsaved.minutes[cov.starters[sIdx]];
  ok(gain > 0 && gain <= Rsaved.minutes[starterOut], 'his replacement takes his minutes (+' + gain + ' of ' + Rsaved.minutes[starterOut] + ')');
  var up = cov.starters[sIdx], had = Rsaved.minutes[up] || 0;
  ok(cov.minutes[up] === Math.max(had, Rsaved.minutes[starterOut]), 'he plays the starter’s minutes instead of his own, not both (' + had + ' -> ' + cov.minutes[up] + ', starter had ' + Rsaved.minutes[starterOut] + ')');
  ok(cov.bench.indexOf(up) === -1 || Rsaved.bench.indexOf(up) === -1, 'the player moving up leaves the second unit; someone already in the rotation takes his place');
  ok(Object.keys(cov.minutes).every(function (id) { return id === up || id === starterOut || cov.minutes[id] >= (Rsaved.minutes[id] || 0); }) &&
    Object.keys(cov.minutes).filter(function (id) { return id !== up && id !== starterOut; }).every(function (id) { return cov.minutes[id] - (Rsaved.minutes[id] || 0) <= Math.min(had, Rsaved.minutes[starterOut]); }),
    'his old minutes go back to the reserves (at his spot first), nobody loses minutes');
  if (cov.starters[sIdx] !== benched) ok(cov.minutes[benched] === 6 || cov.minutes[benched] <= 6 + Math.ceil(Rsaved.minutes[starterOut] * 0.25), 'the benched reserve keeps (about) his 6 minutes: ' + cov.minutes[benched]);
  ok(zeroIds.every(function (id) { return !cov.minutes[id]; }), 'players saved at 0 minutes stay out (' + zeroIds.length + ')');
  ok(['starters', 'bench', 'closing'].every(function (u) { return cov[u].length === 5 && new Set(cov[u]).size === 5 && cov[u].indexOf(starterOut) === -1 && cov[u].every(function (id) { return cov.minutes[id] > 0; }); }),
    'every unit has five different healthy players with minutes');
  ok(Rsaved.closing.indexOf(starterOut) === -1 || cov.closing[Rsaved.closing.indexOf(starterOut)] === cov.starters[sIdx], 'the closing unit uses the new starter in his spot');
  var cov2 = Ro.coverInjuries(save, tm, Rsaved, [starterOut]);
  ok(JSON.stringify(cov2) === JSON.stringify(cov), 'deterministic: the same game, the same cover');
}
// a reserve out (in the second unit)
var resOut = Rsaved.bench.filter(function (id) { return starters0.indexOf(id) === -1 && id !== benched; })[0];
var covR = resOut ? Ro.coverInjuries(save, tm, Rsaved, [resOut]) : null;
ok(!!covR && covR.bench.indexOf(resOut) === -1 && covR.bench.every(function (id) { return covR.minutes[id] > 0; }) && sum(covR.minutes) === T.total &&
  JSON.stringify(covR.starters) === JSON.stringify(Rsaved.starters), 'a reserve out: the second unit is refilled, the starters unchanged');
// several at once: two starters and a reserve
var multi = [Rsaved.starters[0], Rsaved.starters[4], resOut].filter(Boolean);
var covM = Ro.coverInjuries(save, tm, Rsaved, multi);
ok(!!covM && multi.every(function (id) { return !covM.minutes[id] && ['starters', 'bench', 'closing'].every(function (u) { return covM[u].indexOf(id) === -1; }); }) && sum(covM.minutes) === T.total,
  'three out at once: all covered, the pool whole');
ok(Ro.coverInjuries(save, tm, Rsaved, []) === Rsaved && Ro.coverInjuries(save, tm, Rsaved, [zeroIds[0] || 'nobody']) === Rsaved, 'nobody in the rotation out: unchanged');
var allButFour = mine(save).slice(4).map(function (p) { return p.id; });
ok(Ro.coverInjuries(save, tm, Rsaved, allButFour) === null, 'fewer than five healthy players: null (the staff takes over)');

/* --- B. the engine -------------------------------------------------------------------- */
var sv = JSON.parse(JSON.stringify(save));
var game = sv.schedule.seasons[sv.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular' && (g.homeId === tm || g.awayId === tm); })[0];
injure(sv, starterOut, 20);
var st = E.create(sv, game), side = st.teams.filter(function (t) { return t.id === tm; })[0];
var target = function (id) { var p = side.players.filter(function (q) { return q.id === id; })[0]; return p ? p.target / 60 : null; };
var startersSnap = side.players.filter(function (p) { return p.starter; }).map(function (p) { return p.id; });
ok(side.players.every(function (p) { return p.id !== starterOut; }), 'the injured starter isn’t in the game');
ok(cov && startersSnap.slice().sort().join() === cov.starters.slice().sort().join(), 'the engine starts the covered five');
ok(cov && Math.round(target(benched)) === cov.minutes[benched], 'the benched reserve’s minute target is the user’s (' + Math.round(target(benched)) + '), not the staff’s');
ok(!!side.rot, 'the saved rotation’s units and settings travel in the snapshot');

/* --- C. a stretch of games ------------------------------------------------------------ */
var sv3 = JSON.parse(JSON.stringify(save));
G.advanceTo(sv3, game.date);                               // opening night (the league starts in the preseason)
injure(sv3, starterOut, 16);
var from = sv3.calendar.currentDate, until = byId(sv3, starterOut).injury.returnDate;
G.advanceTo(sv3, until);
// judge only games where the injured starter is the only rotation player missing (more injuries, before or
// during the game, change the cover)
var otherOut = {};
mine(sv3).forEach(function (p) {
  if (p.id === starterOut || !(Rsaved.minutes[p.id] > 0)) return;
  // out before the game or hurt during it: the bench covers more minutes that night
  (p.condition.log || []).forEach(function (x) { if (x.why === 'injury') otherOut[x.g] = 1; });
});
var played = function (x) { return !otherOut[x.g] && !(x.why === 'injury' && !x.m); };
var log = (byId(sv3, benched).condition.log || []).filter(function (x) { return x.d >= from && x.d < until && played(x); });
var mpg = log.length ? log.reduce(function (a, x) { return a + x.m; }, 0) / log.length : null;
ok(log.length >= 3 && mpg <= 14 && log.every(function (x) { return x.m <= 20 && !x.s; }), 'with the starter out for ' + log.length + ' games the benched reserve stays on short minutes off the bench (' + log.map(function (x) { return Math.round(x.m); }).join(' ') + ')');
var bLog = (byId(sv3, cov ? cov.starters[sIdx] : backup).condition.log || []).filter(function (x) { return x.d >= from && x.d < until && played(x); });
ok(bLog.length >= 3 && bLog.every(function (x) { return x.s; }), 'the backup starts every one of those games');
ok(!!Ro.forEngine(sv3, tm) && sv3.rotations[tm].minutes[benched] === 6, 'the saved rotation is still the user’s, unchanged');
var nextG = sv3.schedule.seasons[sv3.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular' && (g.homeId === tm || g.awayId === tm) && g.date >= sv3.calendar.currentDate && g.status !== 'final'; })[0];
if (nextG && !Inj().isOut(sv3, byId(sv3, starterOut))) {
  var st3 = E.create(sv3, nextG), side3 = st3.teams.filter(function (t) { return t.id === tm; })[0];
  var hurtNow = mine(sv3).filter(function (p) { return Inj().isOut(sv3, p); }).length;
  ok(side3.players.some(function (p) { return p.id === starterOut && p.starter; }) || hurtNow > 0, 'healthy again, he’s back in his own starting spot');
}
function Inj() { return require(R + '/scripts/injuries.js'); }

console.log('\n' + checks + ' checks, ' + fails + ' failures');
process.exit(fails ? 1 : 0);
