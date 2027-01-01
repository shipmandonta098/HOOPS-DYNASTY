#!/usr/bin/env node
/* Dev tool: defense that spends the clock, and box-outs on the release (engine version 29,
   scripts/defense-press.js).
     A  the rules: the ball-pressure bleed rises with the defender (Perimeter Defense, Steal, quickness, the
        pressure tendency, legs, awareness) and falls with the handler (Ball Handling, Speed, IQ, Clutch),
        inside its bounds; a bleed takes 1.5–3 s and a reset 2.5–4 s; the reset share follows the scheme;
        box-outs: the helper at the rim, the rotating defender, the hard closeout on a heavily contested jumper
     B  the games: press rows only on half-court trips that started with more than 40 s left and a fresh
        shot clock, after the bring-up, the defender on the defense and the handler on the offense, read as
        text; pressed trips shoot later in the clock, more often late, and worse; a lockdown defense (every
        defender's pressure, Perimeter Defense and Steal up) bleeds and resets more, and its opponents shoot
        later; after help at the rim the helper takes fewer of the defensive boards and the offense gets more
     C  replay: version 28 games have no press rows; instant and step-by-step agree at version 29
     D  league totals: the same games at version 28 and 29
     node tools/validate-defense-clock.js [games=500]   (~1 min) */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var PBP = require('../scripts/play-by-play.js');
var X = require('../scripts/defense-press.js');

var N = Number(process.argv[2]) || 500, t0 = Date.now();
var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : '—'; }
function avg(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : NaN; }

/* --- A ------------------------------------------------------------------------------------- */
console.log('A) the rules');
var dBase = { pd: 62, steal: 62, speed: 62, agility: 62, pressure: 50, energy: 85, aware: 53 }, oBase = { bh: 62, speed: 62, iq: 55, clutch: 55 };
function b(dd, oo) { return X.bleed(Object.assign({}, dBase, dd || {}), Object.assign({}, oBase, oo || {})); }
var b0 = b();
ok(b0 > 0.05 && b0 < 0.2, 'an average matchup bleeds the clock on ' + pct(b0, 1) + ' of half-court trips');
ok(b({ pd: 85 }) > b0 && b({ steal: 85 }) > b0 && b({ speed: 85, agility: 85 }) > b0 && b({ pressure: 90 }) > b0 && b({ aware: 75 }) > b0, 'more with the defender’s Perimeter Defense, Steal, quickness, pressure tendency and awareness');
ok(b({ energy: 40 }) < b0, 'less on tired legs');
ok(b(null, { bh: 85 }) < b0 && b(null, { speed: 85 }) < b0 && b(null, { iq: 80 }) < b0 && b(null, { clutch: 80 }) < b0, 'less against the handler’s Ball Handling, Speed, IQ and Clutch');
var lo = b({ pd: 0, steal: 0, speed: 0, agility: 0, pressure: 0, energy: 0, aware: 0 }, { bh: 100, speed: 100, iq: 100, clutch: 100 }), hi = b({ pd: 100, steal: 100, speed: 100, agility: 100, pressure: 100, energy: 100, aware: 100 }, { bh: 0, speed: 0, iq: 0, clutch: 0 });
ok(lo === X.CONFIG.bleed.min && hi === X.CONFIG.bleed.max, 'bounded ' + lo + '–' + hi);
ok(X.secs('bleed', 0) === 1.5 && X.secs('bleed', 0.9999) < 3 && X.secs('reset', 0) === 2.5 && X.secs('reset', 0.9999) < 4, 'a bleed takes 1.5–3 s, a reset 2.5–4 s');
ok(X.reset(0.4, 'home') > X.reset(0.4, 'paint') && X.reset(0.4, 'nonsense') === X.reset(0.4, 'balanced') && X.reset(0.6, 'balanced') > X.reset(0.3, 'balanced') && X.reset(5, 'home') === X.CONFIG.reset.max,
  'the reset chance follows the duel’s contain odds and the scheme (home / switch most, paint / help least), capped');
var bx = X.box({ hd: 2, rot: 1, rotBy: 3 }, true, 3, 4);
ok(bx[2] === X.CONFIG.box.help && bx[3] === X.CONFIG.box.help && bx[4] == null, 'at the rim: the helper and the rotating defender are out of position; no closeout penalty on a drive');
var bj = X.box({ hd: null, rot: 1, rotBy: 3 }, false, 3, 4);
ok(bj[3] === X.CONFIG.box.rotate && bj[4] === X.CONFIG.box.closeout, 'on a heavily contested jumper: the rotation and the hard closeout');
ok(Object.keys(X.box({ hd: null, rot: 0, rotBy: 3 }, false, 2, 4)).length === 0 && Object.keys(X.box(null, false, 1, 4)).length === 0, 'nobody out of position otherwise');
ok(X.box({ hd: 4, rot: 0 }, false, 3, 4)[4] === X.CONFIG.box.help, 'one defender with two reasons keeps the bigger penalty');

/* --- B ------------------------------------------------------------------------------------- */
console.log('B) the games');
var save = D.createDynasty({ leagueName: 'DC', gmName: 'DC', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'dclock' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var naming = { name: function (k) { return 'P' + k; }, team: function (t) { return 'T' + t; } };
function play(g, v, tweak) { var st = E.create(save, g); st.v = v; if (tweak) tweak(st); E.run(st, 'end'); return st; }
function scan(ev, c) {
  var posStart = {}, press = null;
  ev.forEach(function (e, j) {
    if (posStart[e.pos] == null) posStart[e.pos] = j;
    if (e.t === 'press') {
      c.press++; c[e.k]++;
      var pushed = false, adv = false, sameP = true;
      for (var u = j - 1; u >= posStart[e.pos]; u--) { if (ev[u].t === 'adv') { adv = true; if (ev[u].k === 'push' || ev[u].k === 'early') pushed = true; } if (ev[u].p !== e.p) sameP = false; }
      var inb = false; for (var w = j - 1; w >= posStart[e.pos]; w--) if (ev[w].t === 'inbound' || ev[w].t === 'pass' && ev[w].k === 'outlet') inb = true;
      if (pushed || !(adv || inb) || !sameP) c.badOrder.push(e.s);
      var prevE = ev[posStart[e.pos] - 1];   // the trip began when the last one ended (its own first row comes after the inbound / the outlet)
      if (!prevE || prevE.c / 10 < 40) c.badClock.push(e.s);
      if (String(e.p1).split(':')[0] === String(e.tm) || String(e.p2).split(':')[0] !== String(e.tm)) c.badSide.push(e.s);
      var tx = PBP.describe(e, naming).text;
      if (!tx || /\{|undefined|null/.test(tx) || tx.indexOf('P' + e.p1) === -1 || tx.indexOf('P' + e.p2) === -1) c.badText.push(tx);
      press = e.pos;
    }
    if (e.t === 'shot' && !/putback|tip|heave/.test(e.st || '')) {
      var L = press === e.pos ? c.pr : c.un;
      L.sc.push(e.sc); L.n++; if (e.r) L.m++; if (e.sc <= 4) L.late++;
    }
    if (e.t === 'shot' && e.r === 0 && e.hd) c.hdShot[e.s] = e;
    if ((e.t === 'reb' || e.t === 'teamReb') && ev[j - 1] && ev[j - 1].t === 'shot' && ev[j - 1].r === 0) {
      var sh = ev[j - 1], L2 = sh.hd ? c.help : c.noHelp;
      L2.n++; if (e.tm === sh.tm) L2.orb++;
      if (sh.hd && e.tm !== sh.tm) { c.help.drb++; if (e.p1 === sh.hd) c.help.byHelper++; }
    }
  });
}
function fresh() { return { press: 0, bleed: 0, reset: 0, badOrder: [], badClock: [], badSide: [], badText: [], pr: { sc: [], n: 0, m: 0, late: 0 }, un: { sc: [], n: 0, m: 0, late: 0 }, hdShot: {}, help: { n: 0, orb: 0, drb: 0, byHelper: 0 }, noHelp: { n: 0, orb: 0 } }; }
var c = fresh(), c8 = fresh();
games.forEach(function (g) { scan(play(g, 29).events, c); scan(play(g, 28).events, c8); });
ok(c.press > 20 * games.length, 'press rows: ' + (c.bleed / games.length).toFixed(1) + ' bleeds and ' + (c.reset / games.length).toFixed(1) + ' resets a game');
ok(c.badOrder.length === 0, 'always after the bring-up (or the inbound / outlet), never on a pushed break or early offense (' + c.badOrder.length + ' wrong)');
ok(c.badClock.length === 0, 'only on trips that began with more than 40 s left in the period (' + c.badClock.length + ' wrong)');
ok(c.badSide.length === 0, 'the defender is on the defense, the handler on the offense (' + c.badSide.length + ' wrong)');
ok(c.badText.length === 0, 'every press row reads as a line naming both players (' + c.badText.length + ' broken' + (c.badText[0] ? ': ' + c.badText[0] : '') + ')');
var scP = avg(c.pr.sc), scU = avg(c.un.sc);
ok(scU - scP > 2, 'pressed trips shoot later: ' + scP.toFixed(1) + ' s on the shot clock vs ' + scU.toFixed(1) + ' s');
ok(c.pr.late / c.pr.n > c.un.late / c.un.n + 0.08, 'more late-clock shots (4 s or less): ' + pct(c.pr.late, c.pr.n) + ' vs ' + pct(c.un.late, c.un.n));
ok(c.pr.m / c.pr.n < c.un.m / c.un.n, 'and worse ones: ' + pct(c.pr.m, c.pr.n) + ' vs ' + pct(c.un.m, c.un.n) + ' from the field');
// a lockdown defense vs a soft one: every player's pressure, Perimeter Defense and Steal
function tweak(level) {
  return function (st) { st.teams.forEach(function (T) { T.players.forEach(function (p) { p.ten = Object.assign({}, p.ten, { onBallPressure: level ? 90 : 10 }); p.a = Object.assign({}, p.a, { perimeterDefense: level ? 85 : 40, steal: level ? 85 : 40 }); }); }); };
}
var gL = games.slice(0, Math.min(150, games.length)), L = fresh(), S = fresh();
gL.forEach(function (g) { scan(play(g, 29, tweak(1)).events, L); scan(play(g, 29, tweak(0)).events, S); });
ok(L.bleed > S.bleed * 1.8, 'a lockdown defense bleeds the clock far more often: ' + (L.bleed / gL.length).toFixed(1) + ' vs ' + (S.bleed / gL.length).toFixed(1) + ' a game');
ok(L.reset > S.reset, '…and forces more resets: ' + (L.reset / gL.length).toFixed(1) + ' vs ' + (S.reset / gL.length).toFixed(1));
var aL = avg(L.pr.sc.concat(L.un.sc)), aS = avg(S.pr.sc.concat(S.un.sc));
ok(aL < aS, '…and the offense shoots later in the clock: ' + aL.toFixed(2) + ' s vs ' + aS.toFixed(2) + ' s');
ok(c.help.n > 200 && c.help.orb / c.help.n > c.noHelp.orb / c.noHelp.n, 'after help at the rim the offense rebounds more of its misses: ' + pct(c.help.orb, c.help.n) + ' vs ' + pct(c.noHelp.orb, c.noHelp.n) + ' otherwise');
ok(c.help.byHelper / c.help.drb < c8.help.byHelper / c8.help.drb, 'the helper takes fewer of those defensive boards than at version 28: ' + pct(c.help.byHelper, c.help.drb) + ' vs ' + pct(c8.help.byHelper, c8.help.drb));

/* --- C ------------------------------------------------------------------------------------- */
console.log('C) replay');
ok(c8.press === 0, 'version 28 games have no press rows (' + c8.press + ')');
var sa = play(games[5], 29);
var sb = E.create(save, games[5]); sb.v = 29; while (!sb.done) { E.step(sb); sb = JSON.parse(JSON.stringify(sb)); }
ok(JSON.stringify(sa.events) === JSON.stringify(sb.events) && sa.score.join() === sb.score.join(), 'instant and step-by-step (save/restore every step) agree at version 29');

/* --- D ------------------------------------------------------------------------------------- */
console.log('D) league totals');
function tot(v) {
  var a = { pts: 0, fga: 0, fta: 0, tov: 0, orb: 0, drb: 0 };
  games.forEach(function (g) { var st = play(g, v); a.pts += st.score[0] + st.score[1]; st.events.forEach(function (e) { if (e.t === 'shot') a.fga++; else if (e.t === 'ft') a.fta++; else if (e.t === 'tov') a.tov++; else if (e.t === 'reb') { if (e.k === 'offensive') a.orb++; else a.drb++; } }); });
  var n = games.length; Object.keys(a).forEach(function (k) { a[k] /= n; }); a.orbp = 100 * a.orb / (a.orb + a.drb); return a;
}
var T8 = tot(28), T9 = tot(29);
ok(Math.abs(T9.pts - T8.pts) < 2.5 && Math.abs(T9.fga - T8.fga) < 2 && Math.abs(T9.tov - T8.tov) < 1 && Math.abs(T9.orbp - T8.orbp) < 1,
  'per game v28 → v29: points ' + T8.pts.toFixed(1) + ' → ' + T9.pts.toFixed(1) + ', FGA ' + T8.fga.toFixed(1) + ' → ' + T9.fga.toFixed(1) + ', TOV ' + T8.tov.toFixed(1) + ' → ' + T9.tov.toFixed(1) +
  ', ORB% ' + T8.orbp.toFixed(1) + ' → ' + T9.orbp.toFixed(1));

console.log(fails ? fails + ' of ' + total + ' defense-clock checks FAILED (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)' : 'All ' + total + ' defense-clock checks passed (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
