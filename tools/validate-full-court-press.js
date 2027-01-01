#!/usr/bin/env node
/* Dev tool: the full-court press (engine version 31, scripts/full-court-press.js, HDCoaches.fullCourtPress).
     A  the rules: the coach's habit (about one coach in ten presses often, the rest rarely; stable; a fast
        pace leans to it); how much is pressed (the habit, a trailing team's last four minutes whatever its
        habit, not with a big lead, less on tired legs); the endings (traps and 8-second calls fall and broken
        presses rise as the ball handling improves)
     B  the games: only a dead ball inbounded in the backcourt, with a full shot clock and more than 24 s left;
        a trap ends the trip in a turnover (mostly the trapper's steal, k 'trap'), an 8-second call is a team
        turnover; a broken press plays as a transition trip; a slowed one has no bring-up row and no v29 bleed;
        pressing coaches press far more; trailing teams press late; every fcp row reads as text; pressing
        drains the pressing five
     C  what it's worth (one team presses 60% of its chances, the other never): it pays against sloppy ball
        handlers, is about even at the league's par, and costs against the best
     D  replay: version 30 games have no press; instant and step-by-step agree at version 31
     E  league totals: the same games at version 30 and 31
     node tools/validate-full-court-press.js [games=600]   (~2 min) */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var C = require('../scripts/coaches.js');
var FCP = require('../scripts/full-court-press.js');
var PBP = require('../scripts/play-by-play.js');

var N = Number(process.argv[2]) || 600, t0 = Date.now();
var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : '—'; }
function league(seed) { return D.createDynasty({ leagueName: 'Press League', gmName: 'Press GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed }, F); }

/* --- A ------------------------------------------------------------------------------------- */
console.log('A) the rules');
var cs = [], leagues = ['pa', 'pb', 'pc', 'pd', 'pe', 'pf'].map(league);
leagues.forEach(function (s) { s.teams.forEach(function (t) { var c = C.forTeam(s, t.id); if (c) cs.push({ c: c, f: C.fullCourtPress(c) }); }); });
var often = cs.filter(function (x) { return x.f.label === 'Often'; }).length, avg = cs.reduce(function (a, x) { return a + x.f.rate; }, 0) / cs.length;
ok(often / cs.length > 0.05 && often / cs.length < 0.2, 'pressing coaches: ' + pct(often, cs.length) + ' of ' + cs.length + ' head coaches press often');
ok(avg > 0.02 && avg < 0.1, 'the average habit: ' + pct(avg, 1) + ' of dead-ball chances');
ok(cs.every(function (x) { return C.fullCourtPress(JSON.parse(JSON.stringify(x.c))).rate === x.f.rate; }), 'stable per coach (derived, never stored)');
var c0 = cs[0].c, fast = C.fullCourtPress(Object.assign({}, c0, { attributes: Object.assign({}, c0.attributes, { pace: 90 }) })),
  slow = C.fullCourtPress(Object.assign({}, c0, { attributes: Object.assign({}, c0.attributes, { pace: 10 }) }));
ok(fast.rate > slow.rate, 'a fast pace leans to it (' + fast.rate + ' vs ' + slow.rate + ')');
var W = function (o) { return FCP.want(Object.assign({ rate: 0.02, lead: 0, lastPeriod: false, clock: 600, energy: 85 }, o)); };
ok(W({ lastPeriod: true, lead: -10, clock: 120 }) >= 0.35 && W({ lastPeriod: true, lead: -10, clock: 30 }) > W({ lastPeriod: true, lead: -10, clock: 200 }), 'trailing by 10 late: presses whatever the habit, more as the clock runs (' + W({ lastPeriod: true, lead: -10, clock: 200 }).toFixed(2) + ' → ' + W({ lastPeriod: true, lead: -10, clock: 30 }).toFixed(2) + ')');
ok(W({ lastPeriod: true, lead: -3, clock: 120 }) === W({}) && W({ lastPeriod: true, lead: -25, clock: 120 }) === W({}), '…but not down 3 (still a game) or 25 (over)');
ok(W({ rate: 0.4, lead: 18 }) < W({ rate: 0.4 }) * 0.5, 'a big lead stops it');
ok(W({ rate: 0.4, energy: 45 }) < W({ rate: 0.4 }) && W({ rate: 0.4, energy: 45 }) >= W({ rate: 0.4 }) * 0.5, 'tired legs: less');
var def = { steal: 60, speed: 62, agility: 62, pd: 60, pressure: 50, energy: 85 };
function od(s) { return FCP.odds(def, { bh: 66 + s, pass: 67 + s, iq: 55, floorBh: 66 + s, floorPass: 67 + s }); }
ok(od(-15).trap > od(0).trap && od(0).trap > od(11).trap && od(-15).eight > od(11).eight, 'traps and 8-second calls: ' + pct(od(-15).trap, 1) + ' vs sloppy handlers, ' + pct(od(0).trap, 1) + ' at par, ' + pct(od(11).trap, 1) + ' vs the best');
ok(od(-15).beat < od(0).beat && od(0).beat < od(11).beat, 'broken presses: ' + pct(od(-15).beat, 1) + ' → ' + pct(od(0).beat, 1) + ' → ' + pct(od(11).beat, 1));
var hi = FCP.odds(Object.assign({}, def, { steal: 80, speed: 80, agility: 80 }), { bh: 66, pass: 67, iq: 55, floorBh: 66, floorPass: 67 });
ok(hi.trap > od(0).trap && hi.beat < od(0).beat, 'quick, thieving pressers trap more and get broken less');
var seen = {}; for (var u = 0; u < 1; u += 0.001) seen[FCP.outcome(def, { bh: 50, pass: 50, iq: 50, floorBh: 50, floorPass: 50 }, u)] = 1;
ok(seen.trap && seen.eight && seen.beat && seen.slow, 'every ending is reachable');

/* --- B ------------------------------------------------------------------------------------- */
console.log('B) the games');
var save = leagues[0];
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var naming = { name: function (k) { return 'P' + k; }, team: function (t) { return { name: 'Team' + t, abbr: 'T' + t }; } };
function play(g, v, tweak) { var st = E.create(save, g); st.v = v; if (tweak) tweak(st); E.run(st, 'end'); return st; }
var b = { rows: 0, k: {}, badEntry: 0, late: 0, sc: 0, trapBad: 0, trapSteal: 0, trapN: 0, eightBad: 0, beatBad: 0, beatN: 0, slowAdv: 0, slowBleed: 0, text: [], often: [0, 0], rarely: [0, 0], desp: [0, 0] };
games.forEach(function (g) {
  var st = play(g, 31), ev = st.events;
  ev.forEach(function (e, j) {
    if (e.t !== 'fcp') return;
    b.rows++; b.k[e.k] = (b.k[e.k] || 0) + 1;
    // the trip's rows are spread over its time: the trip starts where the last one ended
    var before = ev.slice(0, j).filter(function (x) { return x.pos === e.pos; }), prev = before.filter(function (x) { return x.t === 'inbound'; }).pop();
    var start = ev.slice(0, j).filter(function (x) { return x.pos != null && x.pos < e.pos; }).pop(), c0 = start ? start.c : 7200;
    var rest = ev.slice(j + 1).filter(function (x) { return x.pos === e.pos; });
    if (!prev || !/^(made|dead|timeout)$/.test(prev.k) || before.some(function (x) { return x.t !== 'inbound' && x.t !== 'defl' && x.t !== 'clock' && x.t !== 'zdef' && x.t !== 'bx1'; })) b.badEntry++;   // zdef: v30 says the look at the start of the trip (press, then the zone)
    if (c0 <= 240) b.late++;
    var tx = PBP.describe(e, naming).text; if (!tx || /\{|undefined|null/.test(tx) || tx.indexOf('Team' + (1 - e.tm)) === -1 && tx.indexOf('P' + e.p1) === -1) b.text.push(tx);
    if (e.k === 'trap') {
      b.trapN++; var tv = rest[0];
      if (!tv || tv.t !== 'tov' || tv.p1 !== e.p2) b.trapBad++;
      var sl = rest[1]; if (sl && sl.t === 'steal') { b.trapSteal++; if (sl.k !== 'trap' || sl.p1 !== e.p1) b.trapBad++; }
    }
    if (e.k === 'eight' && (!rest[0] || rest[0].t !== 'tov' || rest[0].k !== '8-second violation' || rest[0].p1 != null || c0 - rest[0].c < 79)) b.eightBad++;
    if (e.k === 'beat') {
      var sh = rest.filter(function (x) { return x.t === 'shot' || x.t === 'shotFouled'; })[0];
      if (sh) { b.beatN++; var ad = rest.filter(function (x) { return x.t === 'adv'; })[0]; if (!ad || (ad.k !== 'push' && ad.k !== 'settle')) b.beatBad++; }   // settle: the break fizzled into a set play
    }
    if (e.k === 'slow') { if (rest.some(function (x) { return x.t === 'adv'; })) b.slowAdv++; if (rest.some(function (x) { return x.t === 'press' && x.k === 'bleed'; })) b.slowBleed++; }
  });
  // who presses: pressing coaches vs the rest, and trailing teams late
  var chances = {};
  ev.forEach(function (e, j) {
    if (e.t !== 'inbound' || !/^(made|dead|timeout)$/.test(e.k) || e.sc < 23 || e.c <= 240) return;
    var dt = 1 - e.tm, fr = st.teams[dt].coach.fcp, pressed = ev[j + 1] && ev[j + 1].t === 'fcp' && ev[j + 1].pos === e.pos;
    var R = fr && fr.rate >= 0.15 ? b.often : fr && fr.rate < 0.04 ? b.rarely : null;
    if (R && !(e.p >= 4 && e.c <= 2400)) { R[1]++; if (pressed) R[0]++; }
  });
});
ok(b.rows > games.length * 2, 'pressed trips: ' + (b.rows / games.length).toFixed(1) + ' a game ' + JSON.stringify(b.k));
ok(b.badEntry === 0, 'only after a dead ball inbounded in the backcourt (' + b.badEntry + ' otherwise)');
ok(b.late === 0, 'never in the last 24 s (' + b.late + ')');
ok(b.trapBad === 0 && b.trapSteal / b.trapN > 0.55, 'a trap is the handler’s turnover, mostly the trapper’s steal (k trap), nobody driving: ' + pct(b.trapSteal, b.trapN) + ' of ' + b.trapN + ' (' + b.trapBad + ' wrong)');
ok(b.eightBad === 0, 'an 8-second call is a team turnover after 8 s (' + b.eightBad + ' wrong of ' + (b.k.eight || 0) + ')');
ok(b.beatBad === 0, 'a broken press runs: ' + b.beatN + ' shots, each after a push (or a break that fizzled into a set play) (' + b.beatBad + ' walked up)');
ok(b.slowAdv === 0 && b.slowBleed === 0, 'a slowed bring-up: no second bring-up row, no v29 bleed (' + b.slowAdv + ', ' + b.slowBleed + ')');
ok(b.text.length === 0, 'every fcp row reads as a line (' + b.text.length + ' broken' + (b.text[0] ? ': ' + b.text[0] : '') + ')');
ok(b.often[0] / b.often[1] > 4 * b.rarely[0] / b.rarely[1], 'pressing coaches press far more: ' + pct(b.often[0], b.often[1]) + ' of their chances vs ' + pct(b.rarely[0], b.rarely[1]));
// trailing late: force a deficit and count
var desp = 0, calm = 0;
games.slice(0, 120).forEach(function (g) {
  var st = E.create(save, g); st.v = 31; st.teams.forEach(function (T) { T.coach.fcp = { rate: 0.005 }; });
  while (!st.done && !(st.period >= st.rules.periods && st.clock <= 230 && !st.between)) E.step(st);
  var ev0 = st.events.length, lead = st.score[0] - st.score[1];
  E.run(st, 'end');
  st.events.slice(ev0).forEach(function (e) { if (e.t === 'fcp' && e.c > 240) { var dl = e.tm === 0 ? -lead : lead; if (dl <= -5) desp++; else calm++; } });
});
ok(desp > calm, 'the last four minutes: presses come from the trailing team (' + desp + ' when down 5+ at 3:50 vs ' + calm + ' otherwise)');
// the press drains the pressing five
function legs(rate) { var e = 0; games.slice(0, 80).forEach(function (g) { var st = play(g, 31, function (s) { s.teams[1].coach.fcp = { rate: rate }; s.teams[0].coach.fcp = { rate: 0 }; }); e += st.resid[1].reduce(function (a, x) { return a + x; }, 0); }); return e / 80; }
var r6 = legs(0.6), r0 = legs(0);
ok(r6 > r0 * 1.02, 'pressing wears the pressing team down: residual fatigue ' + r0.toFixed(1) + ' → ' + r6.toFixed(1));

/* --- C ------------------------------------------------------------------------------------- */
console.log('C) what it’s worth');
function margin(shift) {
  var m = [0, 0];
  games.forEach(function (g) {
    [0.6, 0].forEach(function (rate, j) {
      var st = play(g, 31, function (s) {
        s.teams[1].coach.fcp = { rate: rate }; s.teams[0].coach.fcp = { rate: 0 };
        s.teams[0].players.forEach(function (p) { p.a = Object.assign({}, p.a, { ballHandling: Math.max(25, Math.min(99, p.a.ballHandling + shift)), pass: Math.max(25, Math.min(99, p.a.pass + shift)) }); });
      });
      m[j] += st.score[1] - st.score[0];
    });
  });
  return (m[0] - m[1]) / games.length;
}
var sloppy = margin(-15), par = margin(0), best = margin(11);
ok(sloppy > 1, 'against sloppy ball handlers (Ball Handling and Pass −15) the press pays: ' + (sloppy >= 0 ? '+' : '') + sloppy.toFixed(2) + ' points a game');
ok(Math.abs(par) < 1.5, '…about even at the league’s par: ' + (par >= 0 ? '+' : '') + par.toFixed(2));
ok(best < sloppy - 1.5 && best < 0.75, '…and no help against the best (+11): ' + (best >= 0 ? '+' : '') + best.toFixed(2));

/* --- D ------------------------------------------------------------------------------------- */
console.log('D) replay');
var v30 = 0; games.slice(0, 150).forEach(function (g) { if (play(g, 30).events.some(function (e) { return e.t === 'fcp'; })) v30++; });
ok(v30 === 0, 'version 30 games have no press (' + v30 + ')');
var gi = games.findIndex(function (g) { return play(g, 31).events.some(function (e) { return e.t === 'fcp'; }); });
var sa = play(games[gi], 31), sb = E.create(save, games[gi]); sb.v = 31; while (!sb.done) { E.step(sb); sb = JSON.parse(JSON.stringify(sb)); }
ok(JSON.stringify(sa.events) === JSON.stringify(sb.events) && sa.score.join() === sb.score.join(), 'instant and step-by-step (save/restore every step) agree at version 31, in a pressed game');

/* --- E ------------------------------------------------------------------------------------- */
console.log('E) league totals');
function tot(v) {
  var a = { pts: 0, fga: 0, tov: 0, stl: 0 };
  games.forEach(function (g) { var st = play(g, v); a.pts += st.score[0] + st.score[1]; st.events.forEach(function (e) { if (e.t === 'shot') a.fga++; else if (e.t === 'tov') a.tov++; else if (e.t === 'steal') a.stl++; }); });
  Object.keys(a).forEach(function (k) { a[k] /= games.length; }); return a;
}
var T0 = tot(30), T1 = tot(31);
ok(Math.abs(T1.pts - T0.pts) < 2.5 && Math.abs(T1.fga - T0.fga) < 2 && T1.tov - T0.tov < 1.2 && T1.tov >= T0.tov - 0.3,
  'per game v30 → v31: points ' + T0.pts.toFixed(1) + ' → ' + T1.pts.toFixed(1) + ', FGA ' + T0.fga.toFixed(1) + ' → ' + T1.fga.toFixed(1) + ', turnovers ' + T0.tov.toFixed(1) + ' → ' + T1.tov.toFixed(1) + ', steals ' + T0.stl.toFixed(1) + ' → ' + T1.stl.toFixed(1));

console.log(fails ? fails + ' of ' + total + ' full-court press checks FAILED (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)' : 'All ' + total + ' full-court press checks passed (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
