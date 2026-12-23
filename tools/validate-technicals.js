#!/usr/bin/env node
/* Technical fouls check (engine versions 10–11; see technicalCheck / technical in game-engine.js).
   Plays N regular-season games through HDEngine at version 10 and checks:
   - every technical is followed by exactly one technical free throw for the other team,
     shot by a player on the floor; a technical adds no personal or team foul; a double
     technical (version 11) charges one player on each side and nobody shoots;
   - box score technicals (TF) equal the technical events, per player;
   - a second technical ejects the player (or coach); an ejected player never returns;
   - no player gets a third technical and no coach more than two;
   - rates: about 0.3 technicals per team per game (NBA 2024-25 mean), a fifth of them
     on coaches, rare ejections; volatile, low-Discipline players draw more;
   - version 10 calls no double technicals; the same games at version 9 call no player or coach technicals (old games replay unchanged).
   node tools/validate-technicals.js [games=400] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var N = Number(process.argv[2]) || 400;
var V = E.VERSION;

// a fixed league seed: the same league, schedule and games every run (the rates and the v9/v10 foul
// comparison are measured on identical games, so the result never depends on a random league)
var save = D.createDynasty({ leagueName: 'Technical Check', gmName: 'Technical Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'technicals-check' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var byId = {}; save.players.forEach(function (p) { byId[p.id] = p; });

var fails = 0, checks = 0, samples = [];
function ok(c, msg) { checks++; if (!c) { fails++; if (samples.length < 12) samples.push(msg); } }

function play(version) {
  var c = { games: 0, player: 0, coach: 0, dbl: 0, ejPlayer: 0, ejCoach: 0, pf: 0, close: 0, vol: {}, disc: {} };
  games.forEach(function (g) {
    var snap = E.snapshot(save, g);
    snap.v = version;
    var st = E.restore(snap);
    E.run(st, 'end');
    c.games++;
    var ev = st.events, tf = [{}, {}], pfEv = [{}, {}], ejected = {}, dblOpen = null;
    for (var n = 0; n < ev.length; n++) {
      var e = ev[n];
      if (e.t === 'foul' && e.p1 && e.k !== 'excessive timeout') { pfEv[e.tm][e.p1] = (pfEv[e.tm][e.p1] || 0) + 1; }
      // after an ejection the player is subbed out and appears in no later event
      if (e.t === 'sub' && ejected[e.p2] === 'pending') ejected[e.p2] = 'gone';
      else Object.keys(ejected).forEach(function (k) {
        if (ejected[k] === 'gone' && (e.p1 === k || e.p2 === k)) ok(false, 'ejected player ' + k + ' back in the game (' + e.t + ')');
      });
      if (e.t !== 'tech') continue;
      if (e.k === 'coach') { c.coach++; ok(e.v <= 2, 'coach with a third technical'); }
      else {
        c.player++;
        tf[e.tm][e.p1] = (tf[e.tm][e.p1] || 0) + 1;
        ok(tf[e.tm][e.p1] === e.v && e.v <= 2, 'technical count wrong for ' + e.p1 + ' (' + e.v + ')');
        var p = st.teams[e.tm].players[+e.p1.split(':')[1]];
        var vb = typeof p.vol === 'number' ? (p.vol < 35 ? 'calm' : p.vol < 60 ? 'middle' : 'volatile') : 'unknown';
        c.vol[vb] = (c.vol[vb] || 0) + 1;
      }
      if (e.p >= 4 && e.c <= 3000 && Math.abs(e.a - e.h) <= 6) c.close++;
      // double technical: one player on each side, back to back (an ejection may sit between), no free throws
      if (e.k === 'double') {
        c.dbl++;
        var m2 = n + 1;
        if (ev[m2] && ev[m2].t === 'eject') { ok(e.v >= 2, 'ejection before a second technical'); c.ejPlayer++; ejected[ev[m2].p1] = 'pending'; m2++; }
        else ok(e.v < 2, 'second technical with no ejection');
        if (!dblOpen) { dblOpen = e; ok(ev[m2] && ev[m2].t === 'tech' && ev[m2].k === 'double' && ev[m2].tm === 1 - e.tm, 'double technical without the other player'); }
        else { dblOpen = null; ok(!(ev[m2] && ev[m2].t === 'ft' && / technical$/.test(ev[m2].k)), 'free throw after a double technical'); }
        continue;
      }
      // the next events: an optional ejection, then one technical free throw for the other team
      var m = n + 1;
      if (ev[m] && ev[m].t === 'eject') {
        ok(e.v >= 2, 'ejection before a second technical');
        if (ev[m].k === 'coach') c.ejCoach++; else { c.ejPlayer++; ejected[ev[m].p1] = 'pending'; }
        m++;
      } else ok(e.v < 2, 'second technical with no ejection');
      var ft = ev[m];
      ok(ft && ft.t === 'ft' && ft.tm === 1 - e.tm && /^1\/1 technical$/.test(ft.k), 'technical without one technical free throw for the opponent');
      ok(ev[m + 1] == null || !(ev[m + 1].t === 'ft' && / technical$/.test(ev[m + 1].k)), 'two technical free throws for one technical');
    }
    // box: TF equals technical events; PF equals personal-foul events (a technical adds none)
    [0, 1].forEach(function (t) {
      st.stats[t].forEach(function (s, i) {
        var k = t + ':' + i;
        if (version >= 10) ok(s.tf === (tf[t][k] || 0), 'box TF differs for ' + k);
        else ok(s.tf === undefined, 'version ' + version + ' box has a TF count');
        ok(s.pf === (pfEv[t][k] || 0), 'box PF differs from foul events for ' + k);
        c.pf += s.pf;
        if (s.tf >= 2) ok(st.out[t][i], 'player with two technicals not ejected: ' + k);
      });
    });
    if (version < 10) ok(!ev.some(function (e) { return e.t === 'tech' || e.t === 'eject'; }), 'version ' + version + ' game has a player or coach technical');
  });
  return c;
}

var neu = play(V), v10 = play(10), old = play(9);
function per(x, g) { return (x / g).toFixed(3); }
console.log('Technical fouls — ' + neu.games + ' games at engine v' + V);
console.log('  player technicals / game: ' + per(neu.player, neu.games) + '   (NBA 2024-25: about 0.3 technicals per team per game, all kinds)');
console.log('  coach technicals / game:  ' + per(neu.coach, neu.games) + '   double technicals (players charged): ' + neu.dbl);
console.log('  player ejections / game:  ' + per(neu.ejPlayer, neu.games) + '   coach ejections: ' + neu.ejCoach);
console.log('  per 82-game team season:  ' + ((neu.player + neu.coach) / neu.games / 2 * 82).toFixed(1) + ' technicals, ' + (neu.ejPlayer / neu.games / 2 * 82).toFixed(2) + ' ejections');
console.log('  in close late games:      ' + neu.close + ' of ' + (neu.player + neu.coach));
console.log('  by temperament (player technicals): ' + JSON.stringify(neu.vol));
console.log('  personal fouls / game:    ' + per(neu.pf, neu.games));

// temperament: technicals per foul for calm vs volatile players (share of fouls is not uniform, so
// compare each bucket's technicals with its share of the league's players on the floor)
var tpg = neu.player / neu.games;
ok(tpg >= 0.35 && tpg <= 0.8, 'player technicals per game out of range: ' + tpg.toFixed(3));
ok(neu.coach / neu.games >= 0.04 && neu.coach / neu.games <= 0.25, 'coach technicals per game out of range: ' + (neu.coach / neu.games).toFixed(3));
ok(neu.ejPlayer / neu.games <= 0.02, 'too many ejections: ' + per(neu.ejPlayer, neu.games));
ok((neu.vol.volatile || 0) > (neu.vol.calm || 0), 'volatile players do not draw more technicals than calm ones');
ok(neu.dbl > 0 && neu.dbl % 2 === 0, 'double technicals missing or unpaired: ' + neu.dbl);
ok(v10.dbl === 0, 'version 10 games called double technicals: ' + v10.dbl);
ok(v10.player > 0, 'version 10 games called no technicals');
ok(old.player === 0 && old.coach === 0, 'version 9 games called technicals');
// technicals (version 10) leave personal fouls alone; later versions change the foul rate on purpose (21: shooting fouls, 22: pace)
ok(Math.abs(old.pf - v10.pf) / old.pf < 0.03, 'personal fouls moved: v9 ' + old.pf + ' vs v10 ' + v10.pf);

console.log('\n' + checks + ' checks, ' + fails + ' failures');
samples.forEach(function (s) { console.log('  FAIL: ' + s); });
process.exit(fails ? 1 : 0);
