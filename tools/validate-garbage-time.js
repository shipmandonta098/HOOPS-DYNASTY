#!/usr/bin/env node
/* Garbage time check (engine version 17; see garbageTime() in game-engine.js and
   HDCoaches.garbageTime). Plays N regular-season games at version 17 and at version 16
   on the same snapshots (pinned to 17: later engine versions change who shoots, and so the
   results), and checks:
   - blowouts: in games with a 20+ lead under 6:00 of the 4th that end 22+ apart, the starters
     are on the bench at the final buzzer; up 25+ after three quarters, starters barely play the 4th;
   - close games are untouched: starters' 4th-quarter minutes within 10 points after three
     quarters match version 16, and no 'garbage time' sub happens while the game is within 12;
   - never in overtime;
   - no bouncing: once a team empties its bench, no starter comes back in the last 5:00 while
     it still leads (or trails) by 15+ (earlier, a real run can bring them back);
   - coaches differ: the same blowouts with an early coach empty the bench sooner than with
     one who rides his starters;
   - the user's Rotations trigger rules his team: off keeps the starters in; a 40-point
     margin doesn't fire on a 25-point lead;
   - scoring and results unchanged, and version 16 games have no 'garbage time' subs.
   node tools/validate-garbage-time.js [games=500] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var Co = require(R + '/scripts/coaches.js');
var GT_V = 17;   // the garbage-time version: later engines change shot selection, so results are compared at 17
var N = Number(process.argv[2]) || 500;
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : NaN; }

var save = D.createDynasty({ leagueName: 'Garbage Time', gmName: 'Garbage Time', inauguralYear: '2026', franchiseId: 'fr-001' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);

// 4th-quarter seconds per player (replaying the lineups through sub events) and the lead entering the 4th
function q4(st) {
  var P = st.rules.periods, ev = st.events, cur = [[], []], sec = [{}, {}], last = null, lead = null;
  st.teams.forEach(function (tm, t) { tm.players.forEach(function (p, i) { if (p.starter) cur[t].push(i); }); });
  function credit(to) { if (last && last.p === P) { var dt = (last.c - to) / 10; for (var t = 0; t < 2; t++) cur[t].forEach(function (i) { sec[t][i] = (sec[t][i] || 0) + dt; }); } }
  ev.forEach(function (e) {
    if (!last || e.p !== last.p) { credit(0); last = { p: e.p, c: st.rules.periodSec * 10 }; if (e.p === P && lead == null) lead = Math.abs(e.a - e.h); }
    if (e.t === 'sub') { credit(e.c); last.c = e.c; var t = e.tm, a = +e.p1.split(':')[1], b = +e.p2.split(':')[1], k = cur[t].indexOf(b); if (k !== -1) cur[t][k] = a; }
  });
  credit(0);
  var m = [], s = 0, n = 0;
  st.teams.forEach(function (tm, t) { tm.players.forEach(function (p, i) { if (p.starter) { s += (sec[t][i] || 0) / 60; n++; } }); });
  return { lead: lead, starterMin: n ? s / n : 0 };
}

function play(version, tweak) {
  var o = { n: 0, pts: 0, big: 0, left: [], leftFinal: [], q25: [], close: [], ot: 0, otGarbage: 0, closeGarbage: 0, bounce: 0, gtSubs: 0, firstGt: [], wins: [] };
  games.forEach(function (g) {
    var snap = E.snapshot(save, g); snap.v = version;
    if (tweak) tweak(snap);
    var st = E.restore(snap); E.run(st, 'end'); o.n++;
    var P = st.rules.periods, ev = st.events;
    st.stats.forEach(function (side) { side.forEach(function (s) { o.pts += s.pts; }); });
    o.wins.push(st.score[1] > st.score[0] ? 1 : 0);
    var hit = null;
    ev.forEach(function (e) { if (!hit && e.p >= P && e.c <= 3600 && Math.abs(e.a - e.h) >= 20) hit = e; });
    if (hit && Math.abs(st.score[0] - st.score[1]) >= 22 && st.period === P) o.leftFinal.push(st.on.reduce(function (c, lu, t) { return c + lu.filter(function (i) { return st.teams[t].players[i].starter; }).length; }, 0));
    if (hit) {
      o.big++;
      var c = 0; st.on.forEach(function (lu, t) { lu.forEach(function (i) { if (st.teams[t].players[i].starter) c++; }); });
      o.left.push(c);
    }
    var q = q4(st);
    if (q.lead != null && q.lead >= 25) o.q25.push(q.starterMin);
    if (q.lead != null && q.lead <= 10) o.close.push(q.starterMin);
    if (st.period > P) o.ot++;
    var gone = [false, false], firstSet = false, outKeys = {};
    ev.forEach(function (e) {
      if (e.t === 'foulOut' || e.t === 'injury' || e.t === 'eject') outKeys[e.p1] = 1;
      if (e.t !== 'sub') return;
      var t = e.tm, inn = st.teams[t].players[+e.p1.split(':')[1]], margin = Math.abs(e.a - e.h);
      if (e.k === 'garbage time') {
        o.gtSubs++;
        if (e.p > P) o.otGarbage++;
        if (margin < 12) o.closeGarbage++;
        if (!gone[t]) { gone[t] = true; if (!firstSet) { o.firstGt.push((P - e.p) * st.rules.periodSec + e.c / 10); firstSet = true; } }
      } else if (gone[t] && inn.starter && margin >= 15 && e.p === P && e.c <= 3000 && !outKeys[e.p2]) o.bounce++;   // last 5:00; forced subs (a reserve fouled out / hurt) excepted
    });
  });
  return o;
}

var neu = play(GT_V), old = play(16);
console.log('Garbage time — ' + N + ' games, v' + GT_V + ' vs v16');
console.log('  starters left at the buzzer in 20+ point games (of 10): v' + GT_V + ' ' + avg(neu.left).toFixed(2) + ', v16 ' + avg(old.left).toFixed(2) + ' (' + neu.big + ' games)');
console.log('  starters\' 4th-quarter minutes up 25+ after three: v' + GT_V + ' ' + avg(neu.q25).toFixed(1) + ', v16 ' + avg(old.q25).toFixed(1) + '; within 10: v' + GT_V + ' ' + avg(neu.close).toFixed(1) + ', v16 ' + avg(old.close).toFixed(1));
ok(neu.leftFinal.length > 20 && avg(neu.leftFinal) <= 0.3, 'blowouts end with the starters on the bench (' + avg(neu.leftFinal).toFixed(2) + ' of 10 at the buzzer in games won by 22+, v16 ' + avg(old.leftFinal).toFixed(2) + ')');
ok(neu.q25.length > 5 && avg(neu.q25) <= 2.5, 'up 25+ after three quarters, starters barely play the 4th');
ok(Math.abs(avg(neu.close) - avg(old.close)) <= 0.5, 'close games: starters\' 4th-quarter minutes unchanged');
ok(neu.closeGarbage === 0, 'no garbage-time sub while the game is within 12 (' + neu.closeGarbage + ')');
ok(neu.otGarbage === 0, 'never in overtime (' + neu.ot + ' overtime games)');
ok(neu.bounce <= Math.max(1, N / 250), 'starters don\'t bounce back in during the last 5:00 while the margin is still 15+ (' + neu.bounce + '; at most one in 250 games, for a bench worn out with nobody left)');
ok(old.gtSubs === 0, 'version 16 games have no garbage-time subs');
ok(Math.abs(neu.pts - old.pts) / old.pts < 0.01, 'scoring unchanged (' + (neu.pts / neu.n / 2).toFixed(1) + ' vs ' + (old.pts / old.n / 2).toFixed(1) + ' a team)');
var flips = neu.wins.filter(function (w, i) { return w !== old.wins[i]; }).length;
ok(flips / N < 0.03, 'results unchanged where the game was decided (' + flips + ' of ' + N + ' winners differ)');

console.log('Coaches differ');
var early = play(GT_V, function (s) { s.teams.forEach(function (t) { t.coach.gt = 100; }); });
var late = play(GT_V, function (s) { s.teams.forEach(function (t) { t.coach.gt = 1; }); });
console.log('  first garbage-time sub, seconds before the end of regulation: early coaches ' + avg(early.firstGt).toFixed(0) + ', ride-the-starters coaches ' + avg(late.firstGt).toFixed(0));
ok(avg(early.firstGt) > avg(late.firstGt) + 30 && early.gtSubs > late.gtSubs, 'an early coach empties his bench sooner and more often');
var lab = {};
save.teams.forEach(function (t) { var g = Co.garbageTime(Co.forTeam(save, t.id)); lab[g.label] = (lab[g.label] || 0) + 1; });
ok(Object.keys(lab).length >= 3, 'the league\'s head coaches have different habits (' + Object.keys(lab).map(function (k) { return lab[k] + ' ' + k.toLowerCase(); }).join(', ') + ')');

console.log('The user\'s Rotations trigger');
function withRot(g) { return function (s) { s.teams.forEach(function (t) { t.rot = { closing: [], bench: [], sec: {}, garbage: g }; }); }; }
var off = play(GT_V, withRot({ on: 0, margin: 20, sec: 300 }));
ok(off.gtSubs === 0 && avg(off.left) >= 4, 'trigger off: the starters play it out (' + avg(off.left).toFixed(1) + ' of 10 at the buzzer)');
var wide = play(GT_V, withRot({ on: 1, margin: 40, sec: 300 }));
ok(avg(wide.left) > 3 && wide.gtSubs < neu.gtSubs / 3, 'a 40-point margin doesn\'t fire on a 20-point lead');
var usual = play(GT_V, withRot({ on: 1, margin: 20, sec: 300 }));
ok(avg(usual.leftFinal) <= 0.3 && usual.bounce === 0, '20 points under 5:00: starters out, and they stay out (' + avg(usual.leftFinal).toFixed(2) + ' of 10 at the buzzer in games won by 22+)');

console.log('\n' + checks + ' checks, ' + fails + ' failures (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
process.exit(fails ? 1 : 0);
