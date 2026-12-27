#!/usr/bin/env node
/* Turnover types check (engine version 13; see turnover() / P.v13 in game-engine.js).
   Plays N regular-season games at the current engine version and at version 12 on the
   same snapshots, and checks:
   - every turnover kind is one the engine knows, with play-by-play text; team turnovers
     (shot clock, 8 seconds) have no player, every other one has a player charged;
   - box score TOV = player turnover events, plus team turnovers charged to the handler;
   - each version 13 type shows up; 3-second violations, offensive goaltending and lane
     violations fall mostly on centers and power forwards;
   - only bad passes and lost balls are ever followed by a steal;
   - the turnover rate (per 100 possessions: later versions changed the pace, version 22 adds
     possessions) unchanged against version 12, and version 12 games
     have none of the new types.
   node tools/validate-turnovers.js [games=600] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var PB = require(R + '/scripts/play-by-play.js');
var N = Number(process.argv[2]) || 600;
var OLD = ['bad pass', 'lost ball', 'offensive foul', 'out of bounds', 'traveling', 'shot clock violation', 'double dribble', 'backcourt violation'];
var NEW = ['step out of bounds', '3-second violation', 'carrying', 'offensive goaltending', '8-second violation', '5-second inbound violation', '5-second closely guarded violation', 'lane violation'];
var TEAM = { 'shot clock violation': 1, '8-second violation': 1 };
var BIG = { '3-second violation': 1, 'offensive goaltending': 1, 'lane violation': 1 };

var save = D.createDynasty({ leagueName: 'Turnover Check', gmName: 'Turnover Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'turnover-check' }, F);   // a fixed seed: the default is the save id, which has the clock in it
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var fails = 0, checks = 0, shown = 0;
function ok(c, msg) { checks++; if (!c) { fails++; if (shown++ < 15) console.log('  FAIL: ' + msg); } }

function play(version) {
  var c = { g: 0, tov: 0, poss: 0, kinds: {}, big: {} };
  games.forEach(function (g) {
    var snap = E.snapshot(save, g); snap.v = version;
    var st = E.restore(snap); E.run(st, 'end'); c.g++;
    var ev = st.events, count = [{}, {}];
    var ctx = { name: function (k) { var p = k.split(':'); return st.teams[+p[0]].players[+p[1]].short; }, team: function (t) { return { name: st.teams[t].name }; } };
    ev.forEach(function (e, n) {
      if (e.t !== 'tov') return;
      c.tov++; c.kinds[e.k] = (c.kinds[e.k] || 0) + 1;
      ok(OLD.indexOf(e.k) !== -1 || (version >= 13 && NEW.indexOf(e.k) !== -1), 'unknown turnover kind at v' + version + ': ' + e.k);
      ok(TEAM[e.k] ? e.p1 == null : !!e.p1, e.k + (TEAM[e.k] ? ' charged to a player' : ' with no player'));
      var text = PB.describe(e, ctx).text;
      ok(text && text.indexOf(e.k) !== -1 && !/undefined/.test(text), 'play-by-play text for ' + e.k + ': ' + text);
      if (ev[n + 1] && ev[n + 1].t === 'steal') ok(e.k === 'bad pass' || e.k === 'lost ball', 'steal after a ' + e.k);
      if (e.p1) count[e.tm][e.p1] = (count[e.tm][e.p1] || 0) + 1;
      if (BIG[e.k]) { var p = st.teams[e.tm].players[+e.p1.split(':')[1]]; var b = c.big[e.k] || (c.big[e.k] = { big: 0, all: 0 }); b.all++; if (p.pos === 'C' || p.pos === 'PF') b.big++; }
    });
    // box TOV = player turnover events; a team turnover (shot clock, 8 seconds) is charged to the handler in the box
    var teamTov = [0, 0];
    ev.forEach(function (e) { if (e.t === 'tov' && !e.p1) teamTov[e.tm]++; });
    st.stats.forEach(function (side, t) {
      side.forEach(function (s) { c.poss += s.fga + 0.44 * s.fta - s.orb + s.tov; });
      var extra = 0;
      side.forEach(function (s, i) { var d = s.tov - (count[t][t + ':' + i] || 0); ok(d >= 0, 'box TOV below the events for ' + t + ':' + i); extra += d; });
      ok(extra === teamTov[t], 'team turnovers not charged in the box: ' + extra + ' vs ' + teamTov[t]);
    });
  });
  return c;
}

var neu = play(E.VERSION), old = play(12);
console.log('Turnover types — ' + N + ' games, v' + E.VERSION + ' vs v12');
Object.keys(neu.kinds).sort(function (a, b) { return neu.kinds[b] - neu.kinds[a]; }).forEach(function (k) {
  console.log('  ' + (k + '                                    ').slice(0, 36) + (neu.kinds[k] / neu.g / 2).toFixed(3) + ' per team game' + (old.kinds[k] ? '   (v12 ' + (old.kinds[k] / old.g / 2).toFixed(3) + ')' : ''));
});
var tn = neu.tov / neu.g / 2, to = old.tov / old.g / 2;
var pn = 100 * neu.tov / neu.poss, po = 100 * old.tov / old.poss;
console.log('  total ' + tn.toFixed(2) + ' per team game (v12 ' + to.toFixed(2) + '), ' + pn.toFixed(2) + ' per 100 possessions (v12 ' + po.toFixed(2) + ')');
NEW.forEach(function (k) { ok(neu.kinds[k] > 0, 'no ' + k + ' turnovers'); ok(!old.kinds[k], 'v12 game has a ' + k); });
Object.keys(BIG).forEach(function (k) { var b = neu.big[k]; ok(b && b.big / b.all >= 0.6, k + ' not mostly on bigs: ' + (b ? (b.big / b.all).toFixed(2) : 'none')); });
// per 100 possessions: later versions changed the pace (version 22: more possessions a game), not the turnover rate
ok(Math.abs(pn - po) <= 0.3, 'turnover rate moved: ' + pn.toFixed(2) + ' vs ' + po.toFixed(2) + ' per 100 possessions');
console.log('\n' + checks + ' checks, ' + fails + ' failures');
process.exit(fails ? 1 : 0);
