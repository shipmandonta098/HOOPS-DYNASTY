#!/usr/bin/env node
/* Dev tool: the box-and-one (engine version 32, scripts/box-and-one.js, HDCoaches.boxAndOne).
     A  the rules: the coach's habit (a few coaches go to it often, most rarely; stable; a zone coach leans to
        it); who gets boxed (only a scorer who stands out: a balanced five never is); how much (more the more
        the star stands out, the hotter the star is, the worse the other four shoot; in stretches); the chaser
        is the best on-ball stopper; the thinned zone is looser against shooters
     B  the games: bx1 rows go on and off in order for each defense and read as text naming the defense, the
        chaser and the star; a box-and-one trip's shots carry bx (not zn) and come only while it's on; the
        chaser guards the star; the star is contested harder; the
        coaches who have it in the playbook use it far more; it stays rare
     C  what it does (both teams box whenever a star stands out, against never; per eligible trip): the star
        shoots and scores far less, the other four pick it up, and the net is a change-up, not a lockdown
     D  replay: version 31 games have no box-and-one; instant and step-by-step agree at version 32
     E  league totals: the same games at version 31 and 32
     node tools/validate-box-and-one.js [games=600]   (~2 min) */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var C = require('../scripts/coaches.js');
var B1 = require('../scripts/box-and-one.js');
var PBP = require('../scripts/play-by-play.js');

var N = Number(process.argv[2]) || 600, t0 = Date.now();
var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : '—'; }
function league(seed) { return D.createDynasty({ leagueName: 'Box League', gmName: 'Box GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed }, F); }

/* --- A ------------------------------------------------------------------------------------- */
console.log('A) the rules');
var save = league('ba'), cs = [];
save.teams.forEach(function (t) { var c = C.forTeam(save, t.id); if (c) cs.push({ c: c, b: C.boxAndOne(c) }); });
var often = cs.filter(function (x) { return x.b.label === 'Often'; }).length, rarely = cs.filter(function (x) { return x.b.label === 'Rarely'; }).length;
ok(often >= 1 && often / cs.length <= 0.2 && rarely / cs.length >= 0.7, 'the habit: ' + often + ' of ' + cs.length + ' head coaches go to it often, ' + rarely + ' rarely');
ok(cs.every(function (x) { return C.boxAndOne(JSON.parse(JSON.stringify(x.c))).rate === x.b.rate; }), 'stable per coach (derived, never stored)');
var many = [];
for (var k = 0; k < 600; k++) { var c0 = JSON.parse(JSON.stringify(cs[k % cs.length].c)); c0.id = 'coach-x' + k; many.push(c0); }
var z = many.filter(function (c) { return C.zoneDefense(c).rate >= 0.15; }), nz = many.filter(function (c) { return C.zoneDefense(c).rate < 0.15; });
function avgRate(list) { return list.reduce(function (a, c) { return a + C.boxAndOne(c).rate; }, 0) / list.length; }
ok(avgRate(z) > avgRate(nz), 'zone coaches lean to it (' + avgRate(z).toFixed(3) + ' vs ' + avgRate(nz).toFixed(3) + ')');
ok(B1.star([{ i: 0, threat: 1.1 }, { i: 1, threat: 1 }, { i: 2, threat: 0.95 }, { i: 3, threat: 0.9 }, { i: 4, threat: 0.9 }]) === null, 'a balanced five is never boxed');
var s1 = B1.star([{ i: 3, threat: 1.9 }, { i: 1, threat: 1 }, { i: 2, threat: 0.9 }, { i: 0, threat: 0.8 }, { i: 4, threat: 0.7 }]);
ok(s1 && s1.i === 3 && Math.abs(s1.gap - 1.9) < 1e-9, 'a scorer who stands out is (the star and the gap)');
var W = function (o) { return B1.share(Object.assign({ rate: 0.4, gap: 1.8, pts: 10, spacing: 60, close: false }, o)); };
ok(W({ gap: 1.4 }) === 0 && W({ gap: 1.6 }) < W({ gap: 2.2 }), 'more the more the star stands out (' + W({ gap: 1.6 }).toFixed(3) + ' → ' + W({ gap: 2.2 }).toFixed(3) + ')');
ok(W({ pts: 30 }) > W({ pts: 10 }) * 1.8, 'more as the star gets hot (' + W({ pts: 10 }).toFixed(3) + ' at 10 points → ' + W({ pts: 30 }).toFixed(3) + ' at 30)');
ok(W({ spacing: 50 }) > W({ spacing: 60 }) && W({ spacing: 60 }) > W({ spacing: 70 }), 'less the better the other four shoot (' + W({ spacing: 50 }).toFixed(3) + ' / ' + W({ spacing: 60 }).toFixed(3) + ' / ' + W({ spacing: 70 }).toFixed(3) + ')');
ok(W({ close: true }) > W({}), 'more in a close game’s last four minutes');
var wv = { rate: 0.4, gap: 1.8, pts: 10, spacing: 60 };
ok(B1.want(Object.assign({ prev: true }, wv)) > B1.want(wv) * 2 && B1.want(Object.assign({ prev: true }, wv)) >= B1.CONFIG.stay, 'in stretches: a defense in it stays in it');
var sh = W({}), inP = B1.want(wv), stP = B1.want(Object.assign({ prev: true }, wv));
ok(Math.abs(inP / (inP + 1 - stP) - sh) < 1e-9, 'the long-run share is the wanted one (' + sh.toFixed(3) + ')');
ok(B1.chaser({ pd: 80, speed: 70, agility: 70 }) > 5 * B1.chaser({ pd: 50, speed: 50, agility: 50 }), 'the chaser: the best on-ball stopper, by a wide margin');
ok(B1.thin(70) < B1.thin(60) && B1.thin(60) < 0 && B1.thin(50) <= 0 && B1.thin(40) <= 0, 'the zone one short is looser, the more so against shooters (' + B1.thin(50).toFixed(2) + ' / ' + B1.thin(60).toFixed(2) + ' / ' + B1.thin(70).toFixed(2) + ')');

/* --- B ------------------------------------------------------------------------------------- */
console.log('B) the games');
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var naming = { name: function (k) { return 'P' + k; }, team: function (t) { return { name: 'Team' + t, abbr: 'T' + t }; } };
function play(g, v, tweak) { var st = E.create(save, g); st.v = v; if (tweak) tweak(st); E.run(st, 'end'); return st; }
var b = { on: 0, off: 0, badSeq: 0, badNames: 0, text: [], bxShots: 0, zn: 0, outside: 0, df: [0, 0], share: [0, 0, 0, 0], q: [0, 0, 0, 0], often: [0, 0], rest: [0, 0], games: 0 };
games.forEach(function (g) {
  var st = play(g, 32), ev = st.events, box = [null, null], ch = [null, null], any = false;
  var tally = {};   // star key -> { bx, bxAll, man, manAll, qb, nb, qm, nm }
  [0, 1].forEach(function (d) { var r = st.teams[d].coach.b1, o = r && r.rate >= 0.2; (o ? b.often : b.rest)[1]++; });
  ev.forEach(function (e) {
    if (e.t === 'bx1') {
      var d = 1 - e.tm;
      if (e.k === 'on') {
        b.on++; any = true; (st.teams[d].coach.b1 && st.teams[d].coach.b1.rate >= 0.2 ? b.often : b.rest)[0]++;
        if (box[d] === e.p2 && ch[d] === e.p1) b.badSeq++;                       // on again: a new star or a new chaser
        if (!e.p1 || !e.p2 || e.p1.indexOf(d + ':') !== 0 || e.p2.indexOf(e.tm + ':') !== 0) b.badNames++;
        box[d] = e.p2; ch[d] = e.p1;
      } else { b.off++; if (!box[d]) b.badSeq++; box[d] = null; ch[d] = null; }
      var tx = PBP.describe(e, naming).text;
      if (!tx || /\{|undefined|null/.test(tx) || tx.indexOf('Team' + d) === -1 || (e.k === 'on' && (tx.indexOf('P' + e.p1) === -1 || tx.indexOf('P' + e.p2) === -1))) b.text.push(tx);
      return;
    }
    if (e.t !== 'shot' && e.t !== 'shotFouled') return;
    var dd = 1 - e.tm;
    if (e.bx) {
      b.bxShots++; if (e.zn) b.zn++; if (!box[dd]) b.outside++;
      if (e.t === 'shot' && e.p1 === box[dd] && e.df) { b.df[1]++; if (e.df === ch[dd]) b.df[0]++; }
    }
    if (e.t !== 'shot') return;
    // the star's share and contest: this game's boxed star(s), box trips against the rest of the game
    Object.keys(tally).concat(box[dd] && !tally[box[dd]] ? [box[dd]] : []).forEach(function (sk) { if (!tally[sk]) tally[sk] = { bx: 0, bxAll: 0, man: 0, manAll: 0, qb: 0, nb: 0, qm: 0, nm: 0 }; });
    Object.keys(tally).forEach(function (sk) {
      if (sk.charAt(0) !== String(e.tm)) return;
      var T = tally[sk], mine = e.p1 === sk;
      if (e.bx) { T.bxAll++; if (mine) { T.bx++; if (e.q != null) { T.qb += e.q; T.nb++; } } }
      else if (!e.zn && !/fast-break|putback|tip/.test(e.st || '')) { T.manAll++; if (mine) { T.man++; if (e.q != null) { T.qm += e.q; T.nm++; } } }
    });
  });
  if (any) b.games++;
  Object.keys(tally).forEach(function (sk) { var T = tally[sk]; if (!T.bxAll || !T.manAll) return; b.share[0] += T.bx; b.share[1] += T.bxAll; b.share[2] += T.man; b.share[3] += T.manAll; b.q[0] += T.qb; b.q[1] += T.nb; b.q[2] += T.qm; b.q[3] += T.nm; });
});
ok(b.badSeq === 0 && b.on > 0, 'bx1 rows go on and off in order for each defense (' + b.on + ' on, ' + b.off + ' off, ' + b.badSeq + ' out of order)');
ok(b.badNames === 0, 'an on row names the chaser (defense) and the star (offense) (' + b.badNames + ' wrong)');
ok(b.text.length === 0, 'every bx1 row reads as a line naming the defense, the chaser and the star (' + b.text.length + ' broken' + (b.text[0] ? ': ' + b.text[0] : '') + ')');
ok(b.zn === 0 && b.outside === 0 && b.bxShots > 0, 'a box-and-one trip’s shots carry bx, not zn, and come only while it’s on (' + b.bxShots + ' shots; ' + b.zn + ' with zn, ' + b.outside + ' outside)');
ok(b.df[1] > 20 && b.df[0] / b.df[1] >= 0.8, 'the chaser guards the star: ' + pct(b.df[0], b.df[1]) + ' of the star’s box-and-one shots');
var qB = b.q[0] / b.q[1], qM = b.q[2] / b.q[3];
ok(qB > qM + 0.1, 'the star is contested harder: contest level ' + qB.toFixed(2) + ' vs ' + qM.toFixed(2) + ' (0 wide open … 3 heavily contested)');
var rO = b.often[0] / b.often[1], rR = b.rest[0] / b.rest[1];
ok(rO > 4 * rR, 'coaches who have it in the playbook use it far more: ' + rO.toFixed(2) + ' stints a game vs ' + rR.toFixed(2));
ok(b.on / games.length > 0.1 && b.on / games.length < 1.5 && b.games / games.length < 0.5, 'it stays rare: ' + (b.on / games.length).toFixed(2) + ' stints a game, in ' + pct(b.games, games.length) + ' of games');

/* --- C ------------------------------------------------------------------------------------- */
console.log('C) what it does');
var lastI = null, star0 = B1.star;
B1.star = function (th) { var r = star0(th); lastI = r ? r.i : null; return r; };
function perTrip(rate) {
  var o = { n: 0, pts: 0, sPts: 0, sShots: 0, oPts: 0 };
  games.forEach(function (g) {
    var st = E.create(save, g); st.v = 32; st.teams.forEach(function (T) { T.coach.b1 = { rate: rate }; });
    while (!st.done) {
      var t = st.poss, s0 = st.score[t], e0 = st.events.length; lastI = null; E.step(st);
      if (lastI == null) continue;
      if (rate > 0 && !(st.boxOn && st.boxOn[1 - t])) continue;
      var sk = t + ':' + lastI, p = st.score[t] - s0, sp = 0;
      for (var j = e0; j < st.events.length; j++) { var e = st.events[j]; if (e.tm !== t || e.p1 !== sk) continue; if ((e.t === 'shot' || e.t === 'ft') && e.r) sp += e.pts; if (e.t === 'shot' || e.t === 'shotFouled') o.sShots++; }
      o.n++; o.pts += p; o.sPts += sp; o.oPts += p - sp;
    }
  });
  ['pts', 'sPts', 'sShots', 'oPts'].forEach(function (k) { o[k] /= o.n; });
  return o;
}
var m0 = perTrip(0), m1 = perTrip(1);
B1.star = star0;
ok(m1.sShots < m0.sShots * 0.8 && m1.sPts < m0.sPts * 0.75, 'the star shoots and scores far less: ' + m0.sShots.toFixed(3) + ' → ' + m1.sShots.toFixed(3) + ' shots, ' + m0.sPts.toFixed(3) + ' → ' + m1.sPts.toFixed(3) + ' points a trip (' + m1.n + ' box-and-one trips)');
ok(m1.oPts > m0.oPts + 0.05, 'the other four pick it up: ' + m0.oPts.toFixed(3) + ' → ' + m1.oPts.toFixed(3) + ' points a trip');
ok(Math.abs(m1.pts - m0.pts) < 0.06, 'a change-up, not a lockdown: ' + m0.pts.toFixed(3) + ' → ' + m1.pts.toFixed(3) + ' points a trip');

/* --- D ------------------------------------------------------------------------------------- */
console.log('D) replay');
var v31 = 0; games.slice(0, 150).forEach(function (g) { if (play(g, 31).events.some(function (e) { return e.t === 'bx1' || e.bx; })) v31++; });
ok(v31 === 0, 'version 31 games have no box-and-one (' + v31 + ')');
var gi = games.findIndex(function (g) { return play(g, 32).events.some(function (e) { return e.t === 'bx1'; }); });
var sa = play(games[gi], 32), sb = E.create(save, games[gi]); sb.v = 32; while (!sb.done) { E.step(sb); sb = JSON.parse(JSON.stringify(sb)); }
ok(JSON.stringify(sa.events) === JSON.stringify(sb.events) && sa.score.join() === sb.score.join(), 'instant and step-by-step (save/restore every step) agree at version 32, in a game with a box-and-one');

/* --- E ------------------------------------------------------------------------------------- */
console.log('E) league totals');
function tot(v) {
  var a = { pts: 0, fga: 0, p3: 0, tov: 0 };
  games.forEach(function (g) { var st = play(g, v); a.pts += st.score[0] + st.score[1]; st.events.forEach(function (e) { if (e.t === 'shot') { a.fga++; if (/three/.test(e.st || '')) a.p3++; } else if (e.t === 'tov') a.tov++; }); });
  Object.keys(a).forEach(function (k) { a[k] /= games.length; }); return a;
}
var T0 = tot(31), T1 = tot(32);
ok(Math.abs(T1.pts - T0.pts) < 2 && Math.abs(T1.fga - T0.fga) < 1.5 && Math.abs(T1.tov - T0.tov) < 0.6 && Math.abs(T1.p3 - T0.p3) < 1.5,
  'per game v31 → v32: points ' + T0.pts.toFixed(1) + ' → ' + T1.pts.toFixed(1) + ', FGA ' + T0.fga.toFixed(1) + ' → ' + T1.fga.toFixed(1) + ', 3PA ' + T0.p3.toFixed(1) + ' → ' + T1.p3.toFixed(1) + ', turnovers ' + T0.tov.toFixed(1) + ' → ' + T1.tov.toFixed(1));

console.log(fails ? fails + ' of ' + total + ' box-and-one checks FAILED (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)' : 'All ' + total + ' box-and-one checks passed (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
