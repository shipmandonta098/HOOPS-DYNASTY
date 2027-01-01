#!/usr/bin/env node
/* Shot blocking check (engine version 12; see blockers() in game-engine.js).
   Plays N regular-season games at the current engine version and at version 11 on the
   same snapshots, and checks:
   - every block is on a missed shot marked 'blocked', by a defender on the floor; on a
     jumper the blocker is the shooter's own defender (the shot's df);
   - league rate in the NBA range (2024-25: teams 3.8–6.0 blocks a game, most 4.3–5.5)
     and teams spread out with their rim protectors;
   - rim protectors stand out: the top shot blocker's share of his team's blocks, a 2+
     blocks-a-game leader, centers well ahead of guards, some 5+ block games;
   - scoring unchanged by the block change: version 12 against version 11 (points, FG%,
     inside FG%; later versions move scoring on purpose), and version 11 games have the old rates.
   node tools/validate-blocks.js [games=1230] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var N = Number(process.argv[2]) || 1230;

var save = D.createDynasty({ leagueName: 'Block Check', gmName: 'Block Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: process.env.BLK_SEED || 'blocks' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var fails = 0, checks = 0;
function ok(c, msg) { checks++; if (!c) { fails++; console.log('  FAIL: ' + msg); } }
var JUMP = /mid|long|three|corner3|deep3/;

function play(version) {
  var c = { g: 0, blk: 0, pts: 0, fg: 0, fga: 0, ia: 0, im: 0, team: {}, pl: {}, big: 0, bad: 0 };
  games.forEach(function (g) {
    var snap = E.snapshot(save, g); snap.v = version;
    var st = E.restore(snap); E.run(st, 'end'); c.g++;
    var ev = st.events;
    for (var n = 0; n < ev.length; n++) {
      var e = ev[n];
      if (e.t === 'shot' && (e.z === 'rim' || e.z === 'close')) { c.ia++; if (e.r) c.im++; }
      if (e.t !== 'block') continue;
      var sh = ev[n - 1];
      if (!(sh && sh.t === 'shot' && !sh.r && sh.k === 'blocked' && sh.tm === 1 - e.tm)) { c.bad++; continue; }
      if (version >= 12 && JUMP.test(sh.z) && sh.df && sh.df !== e.p1) c.bad++;      // a jumper: only his own defender
    }
    st.stats.forEach(function (side, t) {
      var id = st.teams[t].id, tm = c.team[id] || (c.team[id] = { g: 0, blk: 0 });
      tm.g++;
      side.forEach(function (s, i) {
        var p = st.teams[t].players[i];
        c.blk += s.blk; c.pts += s.pts; c.fg += s.fg; c.fga += s.fga; tm.blk += s.blk;
        var q = c.pl[p.id] || (c.pl[p.id] = { tm: id, pos: p.pos, blk: 0, g: 0 });
        q.blk += s.blk; if (s.sec > 0) q.g++;
        if (s.blk >= 5) c.big++;
      });
    });
  });
  var tb = Object.keys(c.team).map(function (k) { return c.team[k].blk / c.team[k].g; }).sort(function (a, b) { return a - b; });
  var pl = Object.keys(c.pl).map(function (k) { return c.pl[k]; }).filter(function (q) { return q.g >= Math.max(5, c.g / 15 * 0.5); });
  var share = Object.keys(c.team).map(function (id) {
    var top = pl.filter(function (q) { return q.tm === id; }).sort(function (a, b) { return b.blk - a.blk; })[0];
    return top ? top.blk / c.team[id].blk : 0;
  }).sort(function (a, b) { return a - b; });
  function posAvg(re) { var a = pl.filter(function (q) { return re.test(q.pos); }); return a.reduce(function (s, q) { return s + q.blk / q.g; }, 0) / a.length; }
  return {
    perTeam: c.blk / c.g / 2, lo: tb[0], hi: tb[tb.length - 1], pts: c.pts / c.g / 2, fgp: c.fg / c.fga, inside: c.im / c.ia, big: c.big, bad: c.bad,
    leader: Math.max.apply(null, pl.map(function (q) { return q.blk / q.g; })), share: share[Math.floor(share.length / 2)],
    c: posAvg(/^C$/), g: posAvg(/G$/)
  };
}

// the block rates are checked at the current version; "scoring unchanged" isolates the block change
// itself (v12 vs v11): later versions move scoring on purpose (v18 guards, v19 centers)
var neu = play(E.VERSION), old = play(11), b12 = E.VERSION === 12 ? neu : play(12);
function line(v, x) {
  return 'v' + v + ': ' + x.perTeam.toFixed(2) + ' blocks per team game (teams ' + x.lo.toFixed(1) + '–' + x.hi.toFixed(1) + '), leader ' + x.leader.toFixed(2) +
    ' a game, top blocker ' + Math.round(x.share * 100) + '% of his team\'s, C ' + x.c.toFixed(2) + ' / G ' + x.g.toFixed(2) + ' a game, 5+ block games ' + x.big +
    ', ' + x.pts.toFixed(1) + ' pts, FG ' + (x.fgp * 100).toFixed(1) + '%, inside ' + (x.inside * 100).toFixed(1) + '%';
}
console.log('Shot blocking — ' + N + ' games');
console.log('  ' + line(E.VERSION, neu));
if (b12 !== neu) console.log('  ' + line(12, b12));
console.log('  ' + line(11, old));

ok(neu.bad === 0, neu.bad + ' blocks not on a blocked miss by the right defender');
ok(neu.perTeam >= 4.4 && neu.perTeam <= 5.6, 'blocks per team game out of the NBA range: ' + neu.perTeam.toFixed(2));
if (N >= 600) {
  // the top team's season rate is a one-season sample (~±0.3 a game): 7.5, not 7.0, so a rng-stream change alone can't trip it
  ok(neu.lo >= 3.0 && neu.hi <= 7.5 && neu.hi - neu.lo >= 1.2, 'team spread off: ' + neu.lo.toFixed(2) + '–' + neu.hi.toFixed(2));
  ok(neu.leader >= 1.9, 'no rim protector at 1.9+ blocks a game: ' + neu.leader.toFixed(2));
  ok(neu.share >= 0.24, 'top blocker share too low: ' + neu.share.toFixed(2));
  ok(neu.big >= 20, 'too few 5+ block games: ' + neu.big);
}
ok(neu.c >= 2.5 * neu.g, 'centers not well ahead of guards: C ' + neu.c.toFixed(2) + ' G ' + neu.g.toFixed(2));
ok(Math.abs(b12.pts - old.pts) <= 1.0, 'blocks moved scoring: v12 ' + b12.pts.toFixed(1) + ' vs v11 ' + old.pts.toFixed(1));
ok(Math.abs(b12.fgp - old.fgp) <= 0.006 && Math.abs(b12.inside - old.inside) <= 0.01, 'blocks moved shooting (v12 vs v11)');
ok(old.perTeam < 4.3 && old.bad === 0, 'version 11 rates changed: ' + old.perTeam.toFixed(2));

console.log('\n' + checks + ' checks, ' + fails + ' failures');
process.exit(fails ? 1 : 0);
