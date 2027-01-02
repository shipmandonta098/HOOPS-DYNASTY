#!/usr/bin/env node
/* Dev tool: the foul game after a defensive rebound (engine version 26, scripts/foul-game.js).
     A  the rules: the trigger window (last period or overtime, a 1–8 lead, 1–10 against an aggressive
        fouling coach, under 35 s, the intentional-foul rule on); the foul decision (down 1–3 with the shot
        clock off: nearly always, surer against a poor free-throw shooter; with the shot clock on: mostly
        straight up; down 4+: by the clock and the coach); the advance timeout (up 1–2, under 10 s, a timeout
        left); keep / pitch / leak / caught move the right way; the clock ticks
     B  in games: every foul-game prb row is inside the window; a wrap-up or pitch is followed by the take
        foul on the player with the ball 0.6–2.2 s (wrap) or 1.5–3.5 s (pitch) later, unless the period
        ended first; a pitch goes to a better free-throw shooter; the bonus follows the NBA (5th team foul,
        4th in overtime, 2nd in the last two minutes): two shots by the fouled player, else a side inbound
        by the rebounding team with a full 24 (or the period runs out first); a breakaway is a clear-path foul (two shots) or an
        uncontested fast-break layup at the rim assisted by the rebounder; an advance timeout is called by
        the rebounding team, up 1–2 under 10 s; a straight-up decision means no take foul that live possession (a dead ball and an inbound reopen it);
        no version-25 free-throw safety any more
     C  replay: version 25 games have no foul-game rows and play as before; overtime's bonus stays at the
        5th team foul through version 25; instant and step-by-step agree
     D  league totals: the same games at version 25 and 26 (only the last half minute of close games changes)
     node tools/validate-foul-game.js [games=800]   (~1 min) */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var FG = require('../scripts/foul-game.js');

var N = Number(process.argv[2]) || 800, t0 = Date.now();
var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }

/* --- A ------------------------------------------------------------------------------------- */
console.log('A) the rules');
var T = function (o) { return FG.trigger(Object.assign({ period: 4, periods: 4, clock: 20, lead: 2, aggr: 50, intentional: true }, o)); };
ok(T({}) && T({ period: 5 }) && T({ lead: 8 }) && T({ clock: 34.9 }), 'on: the 4th or overtime, up 1–8, under 35 s');
ok(!T({ period: 3 }) && !T({ lead: 0 }) && !T({ lead: -2 }) && !T({ lead: 9 }) && !T({ clock: 35 }) && !T({ intentional: false }), 'off: an earlier period, tied or trailing, up 9+, 35 s or more, the rule off');
ok(T({ lead: 10, aggr: 75 }) && !T({ lead: 11, aggr: 95 }) && !T({ lead: 10, aggr: 60 }), 'a 9–10 lead only against an aggressive fouling coach (70+)');
var P = function (o) { return FG.foulChance(Object.assign({ clock: 18, lead: 2, aggr: 50, ft: 75 }, o)); };
ok(P({}) > 0.85 && P({ clock: 30 }) < 0.3, 'down 1–3: foul once the shot clock is off (' + P({}).toFixed(2) + '), mostly straight up while it’s on (' + P({ clock: 30 }).toFixed(2) + ')');
ok(P({ ft: 50 }) > P({ ft: 75 }) && P({ ft: 75 }) > P({ ft: 92 }), 'a poor free-throw shooter gets fouled more surely (' + P({ ft: 50 }).toFixed(2) + ' / ' + P({ ft: 75 }).toFixed(2) + ' / ' + P({ ft: 92 }).toFixed(2) + ')');
ok(P({ clock: 30, aggr: 90 }) > P({ clock: 30, aggr: 10 }) + 0.15, 'with the shot clock on, a coach who extends games fouls more');
ok(P({ lead: 6, clock: 4 }) === 0 && P({ lead: 2, clock: 0.8 }) === 0 && P({ lead: 2, clock: 3 }) > 0.8, 'too late to matter: no foul under 5 s down 4+, under 1 s down 1–3');
ok(P({ lead: 6 }) > 0.9 && P({ lead: 6, clock: 33, aggr: 90 }) > 0.6 && P({ lead: 6, clock: 33, aggr: 10 }) === 0.02, 'down 4+: foul inside 24 s; earlier only as aggressiveness widens the window');
var A = function (o) { return FG.advance(Object.assign({ clock: 7, lead: 2, timeouts: 2, advanced: false, pressure: 0.5, foul: false }, o)); };
ok(A({}) > 0 && A({ foul: true }) > A({}) && A({ pressure: 1 }) > A({ pressure: 0 }), 'the advance timeout: up 1–2 under 10 s, likelier with the foul coming or heavy pressure');
ok(A({ lead: 3 }) === 0 && A({ clock: 10 }) === 0 && A({ timeouts: 0 }) === 0 && A({ advanced: true }) === 0, '…never up 3+, at 10 s or more, without a timeout, or twice');
ok(FG.keep(85, 88) && !FG.keep(60, 88) && FG.keep(60, 88, 1.2), 'keep: as good from the line as the best (within 4), or under 1.5 s left');
var Q = function (o) { return FG.pitch(Object.assign({ iq: 60, pass: 60, ft: 70, hustle: 60, clock: 18, glued: false }, o)); };
ok(Q({ iq: 85, pass: 80 }) > Q({}) && Q({}) > Q({ iq: 40, pass: 40 }), 'smart, passing bigs get the pitch away; low-IQ bigs get grabbed');
ok(Q({ hustle: 85 }) < Q({}) && Q({ glued: true }) < Q({}) - 0.15 && Q({ ft: 50 }) < Q({}) && Q({ clock: 3 }) < Q({ clock: 22 }), 'a hustling defender, a traffic board, a hunted poor shooter and the urgency of the clock close the window');
ok(FG.leak({ pass: 80, iq: 80, edge: 0, crash: 80 }) === 0 && FG.leak({ pass: 80, iq: 80, edge: 15, crash: 80 }) > FG.leak({ pass: 50, iq: 50, edge: 5, crash: 30 }) && FG.leak({ pass: 99, iq: 99, edge: 60, crash: 100 }) <= 0.06, 'a breakaway needs a teammate behind the defense, and stays rare (≤ 6%)');
ok(FG.caught({ chaser: 85, runner: 70 }) > FG.caught({ chaser: 70, runner: 85 }), 'a fast chaser gets there to foul');
ok(FG.TICK.wrap[0] === 0.6 && FG.TICK.wrap[1] === 2.2 && FG.TICK.pitch[0] === 1.5 && FG.TICK.pitch[1] === 3.5 && FG.TICK.leak[1] === 4 && FG.TICK.timeout[1] === 1.5, 'clock ticks: wrap 0.6–2.2, pitch 1.5–3.5, breakaway 2–4, timeout 0.5–1.5');

/* --- B ------------------------------------------------------------------------------------- */
console.log('B) in games');
var save = D.createDynasty({ leagueName: 'Foul Game League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: process.env.FG_SEED || 'foul-game' }, F);   // seeded (FG_SEED to try others)
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var bad = {}, c = { fg: 0, straight: 0, k: {}, bonus: 0, give: 0, ended: 0, ft25: 0, otTake: 0, leakShot: 0, leakFoul: 0 };
function flag(k, m) { bad[k] = bad[k] || []; if (bad[k].length < 3) bad[k].push(m); else bad[k].n = (bad[k].n || 3) + 1; }
var snaps = [];
games.forEach(function (g) {
  var st = E.create(save, g); E.run(st, 'end'); snaps.push(st.snapshot);
  var ev = st.events, ft = function (k) { var a = k.split(':'), p = st.teams[+a[0]].players[+a[1]]; return p.a && typeof p.a.freeThrow === 'number' ? p.a.freeThrow : 50; };
  // team fouls, as the engine counts them (foul rows carry v2 = the team's fouls this period)
  var last2 = {};
  ev.forEach(function (e, j) {
    if (e.t === 'periodStart' || e.t === 'otStart') last2 = {};
    if (e.t === 'foul' && e.c <= 1200 && e.k !== 'excessive timeout' && e.k !== 'offensive' && !/technical/.test(e.k)) last2[e.tm] = (last2[e.tm] || 0) + 1;
    if (e.t === 'foul' && /^take/.test(e.k) && e.p > 4) {
      c.otTake++;
      var lim = 4, want = e.v2 >= lim || (e.c <= 1200 && last2[e.tm] >= 2) ? 1 : 0;
      if ((e.r ? 1 : 0) !== want) flag('an overtime take foul’s bonus does not follow the 4th-foul rule', g.id + ' #' + e.s + ' v2 ' + e.v2);
    }
    if (e.t !== 'prb') return;
    if (e.k === 'ft') c.ft25++;
    if (e.fg == null) return;
    var lead = e.tm === 0 ? e.a - e.h : e.h - e.a, rest = ev.slice(j + 1), o = e.tm, t = 1 - o;
    if (e.p < 4 || e.c > 350 || lead < 1 || lead > 10) flag('a foul-game row outside the window', g.id + ' #' + e.s + ' Q' + e.p + ' c' + e.c + ' lead ' + lead);
    var nextPlay = rest.filter(function (x) { return x.t !== 'sub'; })[0] || {};
    if (e.fg === 0) {
      c.straight++;
      var endP = rest.findIndex(function (x) { return x.t === 'shot' || x.t === 'shotFouled' || x.t === 'tov' || x.t === 'periodEnd' || x.t === 'timeout' || x.t === 'inbound' || x.t === 'injury' || x.t === 'loose' || (x.t === 'foul' && !/^take/.test(x.k)); });   // a loose ball: the defense decides again
      if (rest.slice(0, endP < 0 ? rest.length : endP).some(function (x) { return x.t === 'foul' && /^take/.test(x.k); })) flag('a take foul after they chose to play it straight up', g.id + ' #' + e.s + ' ' + rest.slice(0, 8).map(function (x) { return x.t + ':' + (x.k || ''); }).join(' '));
      return;
    }
    c.fg++; c.k[e.k] = (c.k[e.k] || 0) + 1;
    if (e.k === 'wrap' || e.k === 'pitch') {
      var holder = e.p2 || e.p1;
      if (e.k === 'pitch' && !(ft(e.p2) > ft(e.p1))) flag('a pitch to a player no better from the line', g.id + ' #' + e.s);
      if (nextPlay.t === 'periodEnd') { c.ended++; return; }
      if (nextPlay.t !== 'foul' || !/^take/.test(nextPlay.k) && nextPlay.k !== 'flagrant 1' || nextPlay.tm !== t || nextPlay.p2 !== holder) { flag('the foul doesn’t land on the player with the ball', g.id + ' #' + e.s + ' next ' + nextPlay.t + ' ' + nextPlay.k); return; }
      var gap = (e.c - nextPlay.c) / 10, rng = FG.TICK[e.k];
      if (gap < rng[0] - 0.11 || gap > rng[1] + 0.11) flag('the foul lands outside the ' + e.k + ' window', g.id + ' #' + e.s + ' ' + gap.toFixed(1) + ' s');
      if (nextPlay.k === 'flagrant 1') return;
      var after = rest.slice(rest.indexOf(nextPlay) + 1).filter(function (x) { return x.t !== 'sub' && x.t !== 'foulOut'; });
      if (nextPlay.r) {
        c.bonus++;
        if (!(after[0] && after[0].t === 'ft' && after[0].p1 === holder && /\/2/.test(after[0].k))) flag('in the bonus without two shots by the fouled player', g.id + ' #' + e.s + ' ' + after.slice(0, 4).map(function (x) { return x.t + ':' + (x.k || '') + ':' + x.p1; }).join(' ') + ' holder ' + holder);
      } else {
        c.give++;
        var ib = after.filter(function (x) { return x.t === 'inbound' || x.t === 'timeout'; })[0];
        var inb = after.filter(function (x) { return x.t === 'inbound' || x.t === 'defl' && x.tm === t; })[0];   // (the inbound itself can be deflected away)
        var c27 = after[0] && after[0].t === 'clock' && after[0].tm === o ? after[0] : null;              // version 27: a clock call stamps the possession's start (the inbound comes later in a held possession)
        if (after[0] && after[0].t === 'periodEnd') {}                              // the next inbound and wrap-up ran out the clock
        else if (!inb || (inb.t === 'inbound' && inb.tm !== o)) flag('a foul to give without the rebounding team’s side inbound', g.id + ' #' + e.s + ' ' + after.slice(0, 5).map(function (x) { return x.t + ':' + (x.k || '') + ':' + x.tm; }).join(' '));
        else if (inb.t === 'inbound' && ib && ib.t === 'inbound' && (c27 || inb).sc < 20) flag('the shot clock after a backcourt foul to give is not a full 24', g.id + ' #' + e.s + ' sc ' + inb.sc + ' ' + after.slice(0, 5).map(function (x) { return x.t + ':' + (x.k || '') + ':' + x.tm + ':' + x.sc; }).join(' '));
      }
    }
    if (e.k === 'leak') {
      if (nextPlay.t === 'periodEnd') return;
      if (nextPlay.t === 'foul') {
        c.leakFoul++;
        if (nextPlay.k !== 'clear path' || nextPlay.p2 !== e.p2) flag('the breakaway foul is not a clear path on the runner', g.id + ' #' + e.s + ' ' + nextPlay.k + ' ' + nextPlay.p2 + ' vs ' + e.p2);
      } else {
        var sh = rest.filter(function (x) { return x.t === 'shot' || x.t === 'shotFouled'; })[0];
        c.leakShot++;
        if (!sh || sh.p1 !== e.p2 || sh.z !== 'rim' || (sh.t === 'shot' && sh.q !== 0) || (sh.t === 'shot' && sh.r && sh.p2 !== e.p1)) flag('the breakaway is not the runner’s uncontested layup, assisted by the rebounder', g.id + ' #' + e.s + ' ' + JSON.stringify(sh).slice(0, 90));
      }
    }
    if (e.k === 'timeout') {
      var to = rest.filter(function (x) { return x.t === 'timeout'; })[0];
      if (!(lead >= 1 && lead <= 2 && e.c < 100) || nextPlay.t !== 'timeout' && nextPlay.t !== 'periodEnd' || to && (to.tm !== o || to.k !== 'advance')) flag('an advance timeout out of place', g.id + ' #' + e.s);
    }
  });
});
Object.keys(bad).forEach(function (k) { console.log('    ' + k + ': ' + bad[k].join(', ') + (bad[k].n ? ' (' + bad[k].n + ' in all)' : '')); });
console.log('    foul-game rebounds ' + c.fg + ' (' + Object.keys(c.k).map(function (k) { return k + ' ' + c.k[k]; }).join(', ') + '), straight up ' + c.straight + '; bonus ' + c.bonus + ', to give ' + c.give + ', period over first ' + c.ended);
ok(c.fg > 60 && c.straight > 5, 'a season’s worth of games has foul-game rebounds and straight-up ones');
['a foul-game row outside the window', 'a take foul after they chose to play it straight up', 'a pitch to a player no better from the line', 'the foul doesn’t land on the player with the ball',
  'the foul lands outside the wrap window', 'the foul lands outside the pitch window', 'in the bonus without two shots by the fouled player', 'a foul to give without the rebounding team’s side inbound',
  'the shot clock after a backcourt foul to give is not a full 24', 'the breakaway foul is not a clear path on the runner', 'the breakaway is not the runner’s uncontested layup, assisted by the rebounder',
  'an advance timeout out of place', 'an overtime take foul’s bonus does not follow the 4th-foul rule'].forEach(function (k) { ok(!bad[k], 'no case of: ' + k); });
ok(c.k.wrap > 0 && c.k.pitch > 0 && c.bonus > 0 && c.give > 0, 'wrap-ups, pitches, two-shot fouls and fouls to give all happen');
ok(c.ft25 === 0, 'no version-25 free-throw safety rows at version 26');
ok((c.k.leak || 0) <= c.fg * 0.06, 'breakaways stay rare (' + (c.k.leak || 0) + ' of ' + c.fg + ')');

/* --- C, D ---------------------------------------------------------------------------------- */
console.log('C) replay and D) league totals');
function play(v) {
  var T = { pts: 0, fta: 0, pf: 0, tov: 0 }, n = 0, rows = 0, ot5 = 0, otBad = 0;
  snaps.forEach(function (sn0) {
    var sn = JSON.parse(JSON.stringify(sn0)); sn.v = v; var st = E.restore(sn); E.run(st, 'end');
    E.box(st).forEach(function (s) { n++; Object.keys(T).forEach(function (k) { T[k] += s.totals[k]; }); });
    st.events.forEach(function (e) {
      if (e.t === 'prb' && (e.fg != null || /^(wrap|pitch|leak)$/.test(e.k))) rows++;
      if (v === 25 && e.t === 'foul' && /^take/.test(e.k) && e.p > 4) { ot5++; if (e.v2 === 4 && e.r && e.c > 1200) otBad++; }
    });
  });
  Object.keys(T).forEach(function (k) { T[k] /= n; });
  return { T: T, rows: rows, ot5: ot5, otBad: otBad };
}
var a25 = play(25), a26 = play(26);
ok(a25.rows === 0, 'version 25 games have no foul-game rows');
ok(a25.otBad === 0, 'through version 25 overtime’s bonus is still the 5th team foul (' + a25.ot5 + ' overtime take fouls)');
var s1 = E.restore(JSON.parse(JSON.stringify(snaps[0]))); E.run(s1, 'end');
var s2 = E.restore(JSON.parse(JSON.stringify(snaps[0]))); while (!s2.done) { E.step(s2); s2 = JSON.parse(JSON.stringify(s2)); }
ok(JSON.stringify(s1.events) === JSON.stringify(s2.events), 'instant and step-by-step (saved and resumed) give the same game');
var TOL = { pts: 0.6, fta: 0.4, pf: 0.4, tov: 0.2 };
Object.keys(TOL).forEach(function (k) { ok(Math.abs(a26.T[k] - a25.T[k]) <= TOL[k], k + ' per team game: ' + a25.T[k].toFixed(2) + ' at v25, ' + a26.T[k].toFixed(2) + ' at v26 (within ' + TOL[k] + ')'); });

console.log((fails ? fails + ' of ' + total + ' check(s) FAILED' : 'All ' + total + ' foul-game checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exitCode = fails ? 1 : 0;
