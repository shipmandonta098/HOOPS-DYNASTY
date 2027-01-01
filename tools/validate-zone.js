#!/usr/bin/env node
/* Dev tool: zone defense (engine version 30, scripts/zone-defense.js, HDCoaches.zoneDefense).
     A  the rules: the coach's habit (about one coach in seven a zone coach, the rest rarely; every look;
        stable per coach); the trip chance (more against poor shooters, less late in a close game, in
        stretches, the long-run share equal to the rate); the play call and shot choice against it; the
        zone scheme in shot quality (inside tighter, the perimeter looser, looser still against shooters
        and passers) and in the screen / help / denial tables
     B  the games: zone only on half-court trips; no switches and no ball-pressure bleed on a zone trip;
        zdef rows alternate into the zone and back to man for each defense and read as text; zone coaches
        play far more of it; zone trips shoot more threes, get to the rim less and rebound more of their
        misses; forced zone holds poor shooters under man, and costs points against shooters instead
     C  replay: version 29 games have no zone; instant and step-by-step agree at version 30
     D  league totals: the same games at version 29 and 30
     node tools/validate-zone.js [games=500]   (~1 min) */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var C = require('../scripts/coaches.js');
var Z = require('../scripts/zone-defense.js');
var SQ = require('../scripts/shot-quality.js');
var DA = require('../scripts/defense-actions.js');
var DP = require('../scripts/defense-press.js');
var PBP = require('../scripts/play-by-play.js');

var N = Number(process.argv[2]) || 500, t0 = Date.now();
var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : '—'; }
function league(seed) { return D.createDynasty({ leagueName: 'Zone League', gmName: 'Zone GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed }, F); }

/* --- A ------------------------------------------------------------------------------------- */
console.log('A) the rules');
var zs = [], leagues = ['za', 'zb', 'zc', 'zd', 'ze', 'zf'].map(league);
leagues.forEach(function (s) { s.teams.forEach(function (t) { var c = C.forTeam(s, t.id); if (c) zs.push({ c: c, z: C.zoneDefense(c) }); }); });
var often = zs.filter(function (x) { return x.z.label === 'Often'; }).length, avgR = zs.reduce(function (a, x) { return a + x.z.rate; }, 0) / zs.length;
ok(often / zs.length > 0.08 && often / zs.length < 0.25, 'zone coaches: ' + pct(often, zs.length) + ' of ' + zs.length + ' head coaches play it often');
ok(avgR > 0.03 && avgR < 0.12, 'the average habit: zone on ' + pct(avgR, 1) + ' of half-court trips at baseline');
ok(['2-3', '3-2', '1-3-1'].every(function (k) { return zs.some(function (x) { return x.z.kind === k; }); }) && zs.filter(function (x) { return x.z.kind === '2-3'; }).length > zs.length / 3, 'every look appears, the 2-3 most');
ok(zs.every(function (x) { var y = C.zoneDefense(JSON.parse(JSON.stringify(x.c))); return y.rate === x.z.rate && y.kind === x.z.kind; }), 'stable per coach (derived, never stored)');
var c0 = zs[0].c, post = C.zoneDefense(Object.assign({}, c0, { specialty: 'post' })), perim = C.zoneDefense(Object.assign({}, c0, { specialty: 'defense' }));
ok(post.rate > perim.rate, 'a Bigs specialty leans to it, a Perimeter Defense specialty away (' + post.rate + ' vs ' + perim.rate + ')');
var base = { rate: 0.1, spacing: 60, late: false };
ok(Z.share(Object.assign({}, base, { spacing: 48 })) > Z.share(base) && Z.share(Object.assign({}, base, { spacing: 75 })) < Z.share(base), 'more against a floor of poor shooters, less against shooters');
ok(Z.share(Object.assign({}, base, { late: true })) < Z.share(base), 'less in a close game’s last two minutes');
ok(Z.chance(Object.assign({}, base, { prev: true })) > 0.6 && Z.chance(Object.assign({}, base, { prev: false })) < 0.1, 'in stretches: stays in zone ' + pct(Z.chance(Object.assign({}, base, { prev: true })), 1) + ', goes into it ' + pct(Z.chance(Object.assign({}, base, { prev: false })), 1));
[0.02, 0.1, 0.3].forEach(function (r) {
  var b = { rate: r, spacing: 60 }, inZ = false, k = 0, n = 200000, x = 12345;
  for (var i = 0; i < n; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; var u = x / 4294967296; inZ = u < Z.chance(Object.assign({}, b, { prev: inZ })); if (inZ) k++; }
  ok(Math.abs(k / n - Z.share(b)) < 0.01, 'the long-run share matches the rate (' + r + '): ' + pct(k, n));
});
var wp = Z.plays({ three: 1, rim: 1, post: 1, mid: 1 }), ws = Z.shots({ rim: 1, close: 1, mid: 1, long: 1, three: 1 });
ok(wp.three > 1 && wp.mid > 1 && wp.rim < 1 && wp.post < 1 && ws.three > 1 && ws.rim < 1, 'against it: more threes and mid-range, fewer drives and post-ups');
var off = { creation: 0.4, iq: 55, spacing: 60, passing: 1, move: 0.5, coach: 50 }, dfn = { onBall: 62, unit: 61, rim: 64, aware: 53, energy: 85, coach: 50, morale: 60 };
function x(look, o, scheme) { return SQ.assess(look, Object.assign({}, off, o || {}), Object.assign({}, dfn, { scheme: scheme })).x; }
ok(x({ zone: 'rim', drive: true }, null, 'zone') > x({ zone: 'rim', drive: true }, null, 'balanced'), 'shot quality: drives at the rim contested harder in zone');
ok(x({ zone: 'three', catchShoot: true }, null, 'zone') < x({ zone: 'three', catchShoot: true }, null, 'balanced'), '…catch-and-shoot threes looser');
var gapLo = x({ zone: 'three', catchShoot: true }, { spacing: 48 }, 'zone') - x({ zone: 'three', catchShoot: true }, { spacing: 48 }, 'balanced'),
  gapHi = x({ zone: 'three', catchShoot: true }, { spacing: 78 }, 'zone') - x({ zone: 'three', catchShoot: true }, { spacing: 78 }, 'balanced');
ok(gapHi < gapLo, '…and looser still against a floor of shooters (' + gapLo.toFixed(2) + ' → ' + gapHi.toFixed(2) + ')');
ok(x({ zone: 'three', kick: true }, { passing: 1.4 }, 'zone') < x({ zone: 'three', kick: true }, { passing: 1 }, 'zone') - 0.2, '…and against ball movement');
var oz = SQ.assess({ zone: 'mid', self: true }, off, Object.assign({}, dfn, { onBall: 85, scheme: 'zone' })).x - SQ.assess({ zone: 'mid', self: true }, off, Object.assign({}, dfn, { onBall: 62, scheme: 'zone' })).x,
  om = SQ.assess({ zone: 'mid', self: true }, off, Object.assign({}, dfn, { onBall: 85, scheme: 'balanced' })).x - SQ.assess({ zone: 'mid', self: true }, off, Object.assign({}, dfn, { onBall: 62, scheme: 'balanced' })).x;
ok(oz < om && oz > 0, 'the matched defender matters less in zone');
var cz = DA.coverage({ scheme: 'zone', three: 70, threat: 1, mobility: 60, canTrap: true });
ok(cz.drop > cz.over + cz.under + cz.hedge + cz.trap, 'screens: the zone drops');
ok(DA.CONFIG.help.base.zone > DA.CONFIG.help.base.balanced && DA.CONFIG.double.base.zone > DA.CONFIG.double.base.balanced && DA.CONFIG.deny.scheme.zone < 0.5, 'more help and doubles, few denials');
ok(SQ.SCHEMES.zone.switchMult === 0 && DP.CONFIG.reset.share.zone > DP.CONFIG.reset.share.balanced, 'no switching; more resets (the ball swings)');

/* --- B ------------------------------------------------------------------------------------- */
console.log('B) the games');
var save = leagues[0];
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var naming = { name: function (k) { return 'P' + k; }, team: function (t) { return { name: 'Team' + t, abbr: 'T' + t }; } };
function play(g, v, tweak) { var st = E.create(save, g); st.v = v; if (tweak) tweak(st); E.run(st, 'end'); return st; }
function grp() { return { n: 0, pts: 0, p3: 0, rim: 0, miss: 0, orb: 0 }; }
var b = { z: grp(), m: grp(), zTrans: 0, zSwitch: 0, zBleed: 0, rows: 0, badSeq: 0, badText: [], rate: { often: [0, 0], rarely: [0, 0] } };
games.forEach(function (g) {
  var st = play(g, 30), ev = st.events, zpos = {}, state = [0, 0];
  ev.forEach(function (e) { if (e.zn) zpos[e.pos] = 1; });
  ev.forEach(function (e, j) {
    if (e.t === 'zdef') {
      b.rows++; var dd = 1 - e.tm, into = e.k !== 'man';
      if (into === !!state[dd]) b.badSeq++; state[dd] = into ? 1 : 0;
      var tx = PBP.describe(e, naming).text; if (!tx || /\{|undefined/.test(tx) || tx.indexOf('Team' + dd) === -1) b.badText.push(tx);
    }
    if (zpos[e.pos] && e.t === 'switch') b.zSwitch++;
    if (zpos[e.pos] && e.t === 'press' && e.k === 'bleed') b.zBleed++;
    if (e.t === 'shot' && e.zn && /fast-break/.test(e.st || '')) b.zTrans++;
    if (e.t === 'shot' && !/putback|tip|heave|fast-break|alley/.test(e.st || '')) {
      var G = e.zn ? b.z : b.m; G.n++; if (e.r) G.pts += e.pts; if (/three/.test(e.st)) G.p3++; if (e.z === 'rim') G.rim++;
      if (!e.r && e.k !== 'blocked' && ev[j + 1] && ev[j + 1].t === 'reb') { G.miss++; if (ev[j + 1].tm === e.tm) G.orb++; }
      var dc = st.teams[1 - e.tm].coach, zr = dc && dc.zone ? dc.zone.rate : 0, R = zr >= 0.15 ? b.rate.often : zr < 0.05 ? b.rate.rarely : null;
      if (R) { R[1]++; if (e.zn) R[0]++; }
    }
  });
});
ok(b.z.n > 20 * games.length * 0.1, 'zone trips: ' + pct(b.z.n, b.z.n + b.m.n) + ' of half-court shots, ' + (b.rows / games.length).toFixed(1) + ' zone / man changes a game');
ok(b.zTrans === 0, 'never on a fast break (' + b.zTrans + ')');
ok(b.zSwitch === 0, 'no switches on a zone trip (' + b.zSwitch + ')');
ok(b.zBleed === 0, 'no ball-pressure bleed on a zone trip (' + b.zBleed + ')');
ok(b.badSeq === 0, 'each defense goes into its zone, then back to man, in turn (' + b.badSeq + ' out of order)');
ok(b.badText.length === 0, 'every zdef row reads as a line naming the defense (' + b.badText.length + ' broken' + (b.badText[0] ? ': ' + b.badText[0] : '') + ')');
ok(b.rate.often[0] / b.rate.often[1] > 3 * b.rate.rarely[0] / b.rate.rarely[1], 'zone coaches play it far more: ' + pct(b.rate.often[0], b.rate.often[1]) + ' of shots against them vs ' + pct(b.rate.rarely[0], b.rate.rarely[1]));
ok(b.z.p3 / b.z.n > b.m.p3 / b.m.n + 0.02, 'more threes against a zone: ' + pct(b.z.p3, b.z.n) + ' of shots vs ' + pct(b.m.p3, b.m.n));
ok(b.z.rim / b.z.n < b.m.rim / b.m.n, 'fewer shots at the rim: ' + pct(b.z.rim, b.z.n) + ' vs ' + pct(b.m.rim, b.m.n));
ok(b.z.orb / b.z.miss > b.m.orb / b.m.miss, 'more offensive rebounds off its misses: ' + pct(b.z.orb, b.z.miss) + ' vs ' + pct(b.m.orb, b.m.miss));
// forced: both coaches in zone half the time, or never, against poor shooters and against shooters
function force(rate, three) {
  return function (st) {
    st.teams.forEach(function (T) { T.coach.zone = { rate: rate, kind: '2-3' }; T.players.forEach(function (p) { p.a = Object.assign({}, p.a, { threePoint: three }); }); });
  };
}
function ppg(rate, three) {   // whole-game points: the zone's rebounds, putbacks and free throws count too
  var pts = 0, gs = games.slice(0, 300); gs.forEach(function (g) { var st = play(g, 30, force(rate, three)); pts += st.score[0] + st.score[1]; });
  return pts / gs.length;
}
var lowZ = ppg(0.5, 42), lowM = ppg(0, 42), hiZ = ppg(0.5, 82), hiM = ppg(0, 82);
ok(lowZ < lowM, 'forced zone (half the half-court trips) against poor shooters (Three Point 42) holds them under man: ' + lowZ.toFixed(1) + ' points a game vs ' + lowM.toFixed(1));
ok((hiZ - hiM) - (lowZ - lowM) > 1, '…against shooters (Three Point 82) it costs instead: ' + hiZ.toFixed(1) + ' vs ' + hiM.toFixed(1) + ' (a swing of ' + ((hiZ - hiM) - (lowZ - lowM)).toFixed(1) + ' points a game)');

/* --- C ------------------------------------------------------------------------------------- */
console.log('C) replay');
var v29 = 0; games.slice(0, 150).forEach(function (g) { if (play(g, 29).events.some(function (e) { return e.t === 'zdef' || e.zn; })) v29++; });
ok(v29 === 0, 'version 29 games have no zone (' + v29 + ')');
var sa = play(games[7], 30), sb = E.create(save, games[7]); sb.v = 30; while (!sb.done) { E.step(sb); sb = JSON.parse(JSON.stringify(sb)); }
ok(JSON.stringify(sa.events) === JSON.stringify(sb.events) && sa.score.join() === sb.score.join(), 'instant and step-by-step (save/restore every step) agree at version 30');

/* --- D ------------------------------------------------------------------------------------- */
console.log('D) league totals');
function tot(v) {
  var a = { pts: 0, fga: 0, tov: 0, orb: 0, drb: 0, p3: 0 };
  games.forEach(function (g) { var st = play(g, v); a.pts += st.score[0] + st.score[1]; st.events.forEach(function (e) { if (e.t === 'shot') { a.fga++; if (/three/.test(e.st)) a.p3++; } else if (e.t === 'tov') a.tov++; else if (e.t === 'reb') { if (e.k === 'offensive') a.orb++; else a.drb++; } }); });
  var n = games.length; Object.keys(a).forEach(function (k) { a[k] /= n; }); a.orbp = 100 * a.orb / (a.orb + a.drb); return a;
}
var T9 = tot(29), T0 = tot(30);
ok(Math.abs(T0.pts - T9.pts) < 2.5 && Math.abs(T0.fga - T9.fga) < 2 && Math.abs(T0.tov - T9.tov) < 1 && Math.abs(T0.orbp - T9.orbp) < 1 && Math.abs(T0.p3 - T9.p3) < 2.5,
  'per game v29 → v30: points ' + T9.pts.toFixed(1) + ' → ' + T0.pts.toFixed(1) + ', FGA ' + T9.fga.toFixed(1) + ' → ' + T0.fga.toFixed(1) + ', 3PA ' + T9.p3.toFixed(1) + ' → ' + T0.p3.toFixed(1) +
  ', TOV ' + T9.tov.toFixed(1) + ' → ' + T0.tov.toFixed(1) + ', ORB% ' + T9.orbp.toFixed(1) + ' → ' + T0.orbp.toFixed(1));

console.log(fails ? fails + ' of ' + total + ' zone checks FAILED (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)' : 'All ' + total + ' zone checks passed (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
