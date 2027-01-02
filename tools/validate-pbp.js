#!/usr/bin/env node
/* Dev tool: play-by-play commentary (engine version 4). Checks that every
   possession reads coherently and that commentary never changes the game:
     · every action is by the player holding the ball; passes go between
       teammates on the floor; the shooter / turnover is by the holder
     · a made shot's assist is the last pass; kick-outs only come out of the paint
     · the bring-up fits what came before: never "walks it up" after an outlet,
       a steal or a defensive rebound; no set play (screen, isolation, post-up,
       reset, shot-clock violation) after a transition push
     · clocks never run backwards; the shot clock never goes negative
     · deflections (version 6): a deflected pass never arrives (the passer still
       has it), a loose ball goes to whoever came up with it, a steal after a
       deflection goes to the deflector, and the box score's DEFL adds up
     · matchups (version 8): who guards whom is rebuilt from the events (lineup slots,
       subs, screens + switches, reset on a change of possession, a timeout or a new
       period) and every named defender (iso / post / drive / switch) and the shot's
       defender must match it; a reaction must fit the shot that follows (a contest,
       a cut-off drive or a recovery before a miss; separation or a beaten defender
       before a make; from version 23 it follows the shot's contest level instead: a
       contest / cut-off drive on a contested shot, q 2+, separation / a beaten
       defender on a wide-open one, q 0) and name that shot's defender
     · post-rebound decisions (version 25): a prb row hands the ball to who has it next (p2, or the
       rebounder) and keeps the ball live; a held ball's jump ball gives it to the player tipped to; a failed hit-ahead stays with the rebounder
     · version 4 plays exactly the version-3 game (same stats events and box)
       (games are played at the current version; the v4/v3 pair from the same snapshot)
     node tools/validate-pbp.js [games=200] */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');

var N = Number(process.argv[2]) || 200;
var save = D.createDynasty({ leagueName: 'Commentary League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var NAR = { inbound: 1, adv: 1, pass: 1, drive: 1, screen: 1, use: 1, post: 1, iso: 1, reset: 1 };
var HOLDER = { adv: 1, pass: 1, drive: 1, use: 1, post: 1, iso: 1, reset: 1 };   // actions only the ball handler makes
var problems = [], c = { games: 0, ev: 0, nar: 0, pass: 0, poss: 0, types: {}, sameAsV3: 0 };
function prob(g, e, m) { if (problems.length < 30) problems.push(g + ' #' + e.s + ' ' + e.t + ': ' + m); else problems.length++; }

games.forEach(function (g) {
  var st = E.create(save, g); E.run(st, 'end'); c.games++;
  var on = [[0, 1, 2, 3, 4], [0, 1, 2, 3, 4]], pendLu = null, hold = null, lastPasser = null, lastAct = null, pos = null, live = false, pushed = false;
  var defl = null, deflCount = [0, 0];
  var mx = {}, offT = null, lastScreen = null, pendingReact = null, lastFoul = null;
  var pendBox = null;
  function boxSlots(O) { var B = boxed[1 - O]; if (!B) return null; var ss = slotOf(B.s), cs = on[1 - O].indexOf(+B.c.split(':')[1]); return ss === -1 || cs === -1 ? null : { off: O, ss: ss, cs: cs }; }
  var boxed = [null, null];   // version 32: the box-and-one each defense is in ({ s star, c chaser }), from its bx1 rows
  function slotOf(k) { var a = k.split(':'); return on[a[0]].indexOf(+a[1]); }
  function guardOf(k) { var t = +k.split(':')[0], s0 = slotOf(k); return (1 - t) + ':' + on[1 - t][mx[s0] != null ? mx[s0] : s0]; }
  function onCourt(k) { var a = k.split(':'); return on[a[0]].indexOf(+a[1]) !== -1; }
  st.events.forEach(function (e, n) {
    c.ev++; if (NAR[e.t]) { c.nar++; c.types[e.t + (e.k ? ':' + e.k : '')] = (c.types[e.t + (e.k ? ':' + e.k : '')] || 0) + 1; }
    if (e.pos !== pos) { pos = e.pos; c.poss++; pushed = false; defl = null; }
    if (e.t === 'adv') {
      if (e.k === 'walk' && live) prob(g.id, e, 'walks it up right after a live ball (' + lastAct + ')');
      pushed = e.k === 'push';
    }
    if (pushed && /^(screen|iso|post|reset)$/.test(e.t)) prob(g.id, e, 'set play right after a transition push');
    if (pushed && e.t === 'tov' && /shot clock/.test(e.k)) prob(g.id, e, 'shot-clock violation after a transition push');
    if (e.t === 'steal' || (e.t === 'reb' && e.k === 'defensive') || (e.t === 'pass' && /outlet|ahead/.test(e.k)) || (e.t === 'prb' && /^(safety|outlet|ahead|push|hold|ft)$/.test(e.k))) live = true;
    else if (e.t !== 'sub' && e.t !== 'adv' && !(e.t === 'pass' && live)) live = false;
    // version 34: the period start's spots (starters back in their opening spots), in force after the period's subs
    if ((e.t === 'periodStart' || e.t === 'otStart') && e.lu) pendLu = e.lu;
    else if (pendLu && e.t !== 'sub') { [0, 1].forEach(function (t) { if (pendLu[t]) on[t] = pendLu[t].slice(); }); pendLu = null; }
    if (e.t === 'sub') {
      var a = e.p1.split(':'), b = e.p2.split(':'); on[a[0]][on[a[0]].indexOf(+b[1])] = +a[1];
      if (boxed[a[0]] && boxed[a[0]].c === e.p2) boxed[a[0]].c = e.p1;   // version 32: the sub who takes the chaser's slot is the chaser now
      return;
    }
    if (st.v >= 8) {
      if (e.t === 'timeout' || e.t === 'periodStart' || e.t === 'otStart') { mx = {}; offT = null; }
      if ((NAR[e.t] || /^(shot|shotFouled|ft|tov|reb)$/.test(e.t)) && e.tm !== offT && e.tm >= 0) { if (offT !== null) mx = {}; offT = e.tm; }
      if (e.t === 'screen') lastScreen = e;
      // version 32: a box-and-one trip (the bx1 on row, the trip's first row and its df rows carry bx) swaps the matchup at
      // its start: the chaser takes the star, the chaser's old man gets the star's old defender. By slots (a sub takes the
      // slot), applied once that offense's matchups are live (a defl row is the defense's), and only once
      if (e.t === 'bx1') { boxed[1 - e.tm] = e.k === 'on' ? { s: e.p2, c: e.p1 } : null; if (e.k === 'on') pendBox = boxSlots(e.tm); }
      else if (e.bx && !pendBox) pendBox = boxSlots(e.t === 'defl' ? 1 - e.tm : e.tm);
      if (pendBox && e.t !== 'bx1' && e.tm === pendBox.off && offT === pendBox.off) {
        var P = pendBox, old = mx[P.ss] != null ? mx[P.ss] : P.ss; pendBox = null;
        if (old !== P.cs) { for (var o = 0; o < 5; o++) if (o !== P.ss && (mx[o] != null ? mx[o] : o) === P.cs) mx[o] = old; mx[P.ss] = P.cs; }
      }
      if (e.t === 'scram') {                                      // version 33: the hunted switch undone — the two defenders swap back
        if (!lastScreen || lastScreen.k !== 'hunt' || lastScreen.p2 !== e.p2 || lastScreen.p1 !== e.p3) prob(g.id, e, 'scram without its hunting screen for ' + e.p2);
        else { var qa = slotOf(e.p2), qb = slotOf(e.p3), qt = mx[qa] != null ? mx[qa] : qa; mx[qa] = mx[qb] != null ? mx[qb] : qb; mx[qb] = qt; }
        if (guardOf(e.p2) !== e.p1) prob(g.id, e, 'scram names ' + e.p1 + ' but ' + guardOf(e.p2) + ' takes ' + e.p2);
      }
      if (e.t === 'switch') {
        c.switches = (c.switches || 0) + 1;
        if (!lastScreen || lastScreen.p2 !== e.p2) prob(g.id, e, 'switch without a screen for ' + e.p2);
        else { var sB = slotOf(e.p2), sS = slotOf(lastScreen.p1), tmp = mx[sB] != null ? mx[sB] : sB; mx[sB] = mx[sS] != null ? mx[sS] : sS; mx[sS] = tmp; }
        if (guardOf(e.p2) !== e.p1) prob(g.id, e, 'switch names ' + e.p1 + ' but ' + guardOf(e.p2) + ' picked up ' + e.p2);
      }
      if (e.t === 'foul') lastFoul = e;
      if (e.t === 'shotFouled' && (!lastFoul || lastFoul.p1 !== e.df)) prob(g.id, e, 'fouled shot names ' + e.df + ' but ' + (lastFoul && lastFoul.p1) + ' fouled');
      var u3n = st.events[n + 1];                                 // version 28: fouled rising into the three — the shot names the late fouler
      if (e.df && e.t !== 'switch' && e.t !== 'shotFouled' && !(e.t === 'shot' && u3n && u3n.t === 'foul' && u3n.u3 && u3n.p1 === e.df) && guardOf(e.p1) !== e.df) prob(g.id, e, e.t + ' by ' + e.p1 + ' names defender ' + e.df + ' but ' + guardOf(e.p1) + ' guards him');
      if (e.t === 'react' && /^(contest|recover|walled|beaten|separation)$/.test(e.k)) pendingReact = e;
      if ((e.t === 'shot' || e.t === 'shotFouled') && pendingReact) {
        var rx = pendingReact; pendingReact = null; c.reacts = (c.reacts || 0) + 1;
        var miss = e.t === 'shot' && !e.r, made = e.t === 'shot' && e.r;
        if (e.p1 !== rx.p2 || e.df !== rx.p1) prob(g.id, e, 'reaction ' + rx.k + ' names ' + rx.p1 + ' on ' + rx.p2 + ' but the shot is ' + e.p1 + ' guarded by ' + e.df);
        if (e.q != null) {                                  // version 23: the reaction follows the contest level, not the result
          if (/^(contest|recover|walled)$/.test(rx.k) && e.q < 2) prob(g.id, e, rx.k + ' before a shot that was not contested (q ' + e.q + ')');
          if (/^(beaten|separation)$/.test(rx.k) && e.q !== 0) prob(g.id, e, rx.k + ' before a shot that was not wide open (q ' + e.q + ')');
        } else {
        if (/^(contest|recover|walled)$/.test(rx.k) && !miss) prob(g.id, e, rx.k + ' before a make');
        if (/^(beaten|separation)$/.test(rx.k) && !made) prob(g.id, e, rx.k + ' before a miss');
        }
      }
      if (e.t === 'tov' || e.t === 'defl') pendingReact = null;
    }
    if (NAR[e.t]) {
      [e.p1, e.p2].forEach(function (k) { if (k && !onCourt(k)) prob(g.id, e, k + ' is not on the floor'); if (k && +k.split(':')[0] !== e.tm) prob(g.id, e, k + ' is on the other team'); });
      if (HOLDER[e.t] && hold && e.p1 !== hold) prob(g.id, e, e.p1 + ' acts without the ball (' + hold + ' has it)');
    }
    if (e.t === 'injury') { hold = null; lastPasser = null; }    // engine v14: play stops for the injury; the ball comes back in from the side
    if (e.t === 'inbound') { hold = e.p2; lastPasser = e.p1; lastAct = 'inbound'; }
    else if (e.t === 'pass') {
      c.pass++;
      if (e.p1 === e.p2) prob(g.id, e, 'passes to himself');
      if (e.k === 'kickout' && !/drive|post|reb/.test(lastAct)) prob(g.id, e, 'kick-out not from inside (after ' + lastAct + ')');
      hold = e.p2; lastPasser = e.p1; lastAct = 'pass';
    } else if (NAR[e.t]) { if (e.t !== 'screen') { if (!hold) hold = e.p1; lastAct = e.t; } }
    else if (e.t === 'reb') { hold = e.p1; lastPasser = null; lastAct = 'reb'; }
    else if (e.t === 'prb') { if (e.p2 && +e.p2.split(':')[0] !== e.tm) prob(g.id, e, 'post-rebound pass to the other team'); var miss = e.k === 'ahead' && !e.r; hold = miss ? e.p1 : e.p2 || e.p1; lastPasser = e.p2 && !miss ? e.p1 : null; lastAct = 'prb'; }   // version 25 (a failed hit-ahead never arrives)
    else if (e.t === 'jumpBall' && e.k) { hold = e.k; lastPasser = null; }
    else if (e.t === 'defl') {
      c.defl = (c.defl || 0) + 1; c['defl:' + e.k] = (c['defl:' + e.k] || 0) + 1; deflCount[e.tm]++; defl = e;
      if (e.k === 'oob') { hold = null; lastPasser = null; }
      if (e.k !== 'recover') lastAct = 'defl';
    } else if (e.t === 'loose') {
      if (!defl || defl.k !== 'scramble') prob(g.id, e, 'loose ball without a deflection');
      if (e.k === 'offense') { hold = e.p1; lastPasser = null; lastAct = 'loose'; }
    } else if (e.t === 'steal') {
      if (defl && defl.k !== 'oob' && defl.k !== 'recover' && e.p1 !== defl.p1) prob(g.id, e, 'steal by ' + e.p1 + ' after ' + defl.p1 + '’s deflection');
      if (!(defl && (defl.k === 'steal' || defl.k === 'scramble'))) deflCount[e.tm]++;   // a steal without a deflection event still counts one
    }
    else if (e.t === 'shot' || e.t === 'shotFouled') {
      if (!/heave/.test(e.st) && hold && e.p1 !== hold) prob(g.id, e, 'shot by ' + e.p1 + ' but ' + hold + ' has the ball');
      if (e.t === 'shot' && e.p2 && e.p2 !== lastPasser) prob(g.id, e, 'assist to ' + e.p2 + ' but the last pass came from ' + lastPasser);
      if (e.t === 'shot' && e.d == null) prob(g.id, e, 'field goal without a distance in the data');
      hold = null; lastPasser = null;
    } else if (e.t === 'tov') {
      if (e.p1 && hold && e.p1 !== hold && e.k !== 'offensive foul') prob(g.id, e, 'turnover by ' + e.p1 + ' but ' + hold + ' has the ball');
      hold = null;
    } else if (e.t === 'foul' || e.t === 'timeout' || e.t === 'periodEnd') { hold = null; lastPasser = null; }
    var prev = st.events[n - 1];
    if (prev && prev.p === e.p && prev.c < e.c) prob(g.id, e, 'game clock went up');
    if (e.sc < 0 || e.c < 0) prob(g.id, e, 'negative clock');
  });
  if (st.v >= 6) E.box(st).forEach(function (b, t) { if (b.totals.defl !== deflCount[t]) problems.push(g.id + ': box DEFL ' + b.totals.defl + ' vs. ' + deflCount[t] + ' in the play-by-play (team ' + t + ')'); });
  // commentary never changes the game: the same snapshot played as version 4 (commentary)
  // and version 3 (none) gives the same stats events and box score. Version 5+ changes
  // late-game play (intentional fouls), so the comparison is made one layer down.
  var s4 = JSON.parse(JSON.stringify(st.snapshot)); s4.v = 4;
  var snap = JSON.parse(JSON.stringify(st.snapshot)); snap.v = 3;
  var v4 = E.restore(s4); E.run(v4, 'end');
  var v3 = E.restore(snap); E.run(v3, 'end');
  function stats(evs) { return JSON.stringify(evs.filter(function (e) { return !NAR[e.t]; }).map(function (e) { var x = Object.assign({}, e); delete x.s; return x; })); }
  if (stats(v3.events) === stats(v4.events) && JSON.stringify(E.box(v3)) === JSON.stringify(E.box(v4))) c.sameAsV3++;
  else problems.push(g.id + ': version 4 result differs from version 3');
});
// instant vs. step by step (with JSON round trips, as Watch Live saves and resumes)
var g0 = games[0], x1 = E.create(save, g0); E.run(x1, 'end');
var x2 = E.create(save, g0); while (!x2.done) { E.step(x2); x2 = JSON.parse(JSON.stringify(x2)); }
if (JSON.stringify(x1.events) !== JSON.stringify(x2.events)) problems.push('instant and step-by-step differ');

console.log('Games ' + c.games + '   events/game ' + (c.ev / c.games).toFixed(0) + ' (commentary ' + (c.nar / c.games).toFixed(0) + ', ' + (c.nar / c.poss).toFixed(1) + ' per possession; passes ' + (c.pass / c.games).toFixed(0) + ')');
console.log('Same result as version 3: ' + c.sameAsV3 + '/' + c.games);
if (c.switches != null) console.log('Matchups: ' + (c.switches / c.games / 2).toFixed(1) + ' switches and ' + ((c.reacts || 0) / c.games / 2).toFixed(1) + ' shot reactions per team-game, all checked');
if (c.defl) console.log('Deflection events per team-game (box DEFL also counts every other steal): ' + (c.defl / c.games / 2).toFixed(1) + ' (' + ['oob', 'scramble', 'steal', 'recover'].map(function (k) { return k + ' ' + Math.round((c['defl:' + k] || 0) / c.defl * 100) + '%'; }).join(', ') + ')');
console.log('Commentary per game: ' + Object.keys(c.types).sort(function (a, b) { return c.types[b] - c.types[a]; }).map(function (k) { return k + ' ' + (c.types[k] / c.games).toFixed(1); }).join(', '));
console.log(problems.length ? 'PROBLEMS (' + problems.length + '):\n  ' + problems.slice(0, 30).join('\n  ') : 'Play-by-play checks: all passed');
process.exitCode = problems.length ? 1 : 0;
