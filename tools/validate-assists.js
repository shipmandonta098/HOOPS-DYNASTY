#!/usr/bin/env node
/* Assist attribution check (engine version 9; see creditedPasser in game-engine.js).
   Plays N regular-season games through HDEngine and checks, for every made basket:
   - self-created shot types (pull-up, stepback, fadeaway, contested, running jumper,
     putback, tip, heave) never carry an assist; catch-and-shoot / off-screen / alley-oop
     baskets always do;
   - no assist on a miss, on a free throw, or more than one per basket;
   - a basket off the scorer's own steal / offensive rebound with no pass to him after
     it is unassisted;
   - commentary: an assisted basket's last pass comes from the credited player, and
     between that pass and the shot the scorer doesn't drive, isolate, post up or reset,
     and no "beat his man" / "created separation" reaction is shown;
   - box score assists equal the assisted baskets, per player and team.
   Also prints assist rates for the old engine (v8) on the same games, for comparison.
   node tools/validate-assists.js [games=200] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var N = Number(process.argv[2]) || 200;

var save = D.createDynasty({ leagueName: 'Assist Check', gmName: 'Assist Check', inauguralYear: '2026', franchiseId: 'fr-001' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);

var SELF = /pull-up|stepback|fadeaway|contested|running jumper|putback|tip shot|heave/;
var FROM_PASS = /catch-and-shoot|off-screen|alley-oop/;
var fails = 0, checks = 0, failSamples = [];
function ok(c, msg) { checks++; if (!c) { fails++; failSamples.push(msg); } }

function play(version) {
  var c = { games: 0, fgm: 0, ast: 0, byType: {}, typeMade: {} };
  games.forEach(function (g) {
    var st = E.create(save, g);
    st.v = version;
    E.run(st, 'end');
    c.games++;
    var ev = st.events, box = [{}, {}], lastPass = null, after = [], entryBy = null, entryKind = null, passedSinceEntry = false;
    for (var n = 0; n < ev.length; n++) {
      var e = ev[n];
      if (e.t === 'pass' || e.t === 'inbound') { lastPass = e; after = []; passedSinceEntry = true; }
      else if (e.t === 'drive' || e.t === 'iso' || e.t === 'post' || e.t === 'reset' || e.t === 'react') after.push(e);
      if (e.t === 'steal') { entryBy = e.p1; entryKind = 'steal'; passedSinceEntry = false; }
      if (e.t === 'reb' && e.k === 'offensive') { entryBy = e.p1; entryKind = 'orb'; passedSinceEntry = false; }
      if (e.t === 'reb' && e.k === 'defensive' || e.t === 'shot' && e.r === 1 || e.t === 'tov') { if (!(e.t === 'reb' && e.k === 'offensive')) { entryBy = null; } }
      if (e.t !== 'shot') continue;
      if (e.r !== 1) { ok(e.p2 == null, 'assist on a missed shot (' + e.st + ')'); continue; }
      c.fgm++;
      var T = e.st || '';
      c.typeMade[T] = (c.typeMade[T] || 0) + 1;
      if (e.p2) {
        c.ast++; c.byType[T] = (c.byType[T] || 0) + 1;
        var k = e.p2; box[e.tm][k] = (box[e.tm][k] || 0) + 1;
        ok(e.p2 !== e.p1, 'self-assist');
        ok(e.p2.split(':')[0] === String(e.tm), 'assist from the other team');
      }
      if (version >= 9) {
        if (SELF.test(T)) ok(!e.p2, 'assisted self-created shot: ' + T);
        if (FROM_PASS.test(T)) ok(!!e.p2, 'unassisted pass-created shot: ' + T);
        if (entryBy === e.p1 && !passedSinceEntry && !FROM_PASS.test(T)) ok(!e.p2, 'assist after own ' + entryKind + ' with no pass: ' + T);
        if (e.p2) {
          ok(lastPass && lastPass.p1 === e.p2 && lastPass.p2 === e.p1, 'last pass is not from the credited player (' + T + ')');
          var bad = after.filter(function (x) {
            return (x.t !== 'react' && x.p1 === e.p1) || (x.t === 'react' && (x.k === 'beaten' || x.k === 'separation') && x.p2 === e.p1);
          });
          ok(!bad.length, 'assisted ' + T + ' but the scorer created it himself after the pass: ' + bad.map(function (x) { return x.t + (x.k ? ':' + x.k : ''); }).join(', '));
        }
      }
      if (e.t === 'shot') { lastPass = null; after = []; }
    }
    // box score assists == assisted baskets
    [0, 1].forEach(function (t) {
      st.stats[t].forEach(function (s, i) { ok(s.ast === (box[t][t + ':' + i] || 0), 'box assists differ for ' + t + ':' + i); });
    });
  });
  return c;
}

var old = play(8), neu = play(9);
function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : '—'; }
function row(lbl, c) {
  console.log('  ' + lbl + '  AST/team-game ' + (c.ast / (c.games * 2)).toFixed(1) + '   FGM ' + (c.fgm / (c.games * 2)).toFixed(1) + '   assisted ' + pct(c.ast, c.fgm));
}
console.log('Assist attribution · ' + games.length + ' games');
row('v8 (old)', old);
row('v9 (new)', neu);
console.log('\n  assisted share of made baskets by shot type (v8 → v9)');
Object.keys(neu.typeMade).sort(function (a, b) { return neu.typeMade[b] - neu.typeMade[a]; }).forEach(function (T) {
  console.log('    ' + (T + '                              ').slice(0, 30) + pct(old.byType[T] || 0, old.typeMade[T] || 0).padStart(7) + ' → ' + pct(neu.byType[T] || 0, neu.typeMade[T]).padStart(7) + '   (' + neu.typeMade[T] + ' made)');
});
console.log('\n' + checks + ' checks, ' + (fails ? fails + ' FAILED' : 'all passed'));
failSamples.forEach(function (m) { console.log('  - ' + m); });
process.exitCode = fails ? 1 : 0;
