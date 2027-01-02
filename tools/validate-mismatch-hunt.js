#!/usr/bin/env node
/* Dev tool: hunting the mismatch (engine version 33, scripts/mismatch-hunt.js).
     A  the rules: which screens are worth hunting (a switch that puts a slow big on a quick handler, or a small
        defender on a big in the post; an offensive player under the IQ bar reads nothing, an elite defender is
        never a mismatch); the offense hunts more with a good offensive coach, a smart handler and a defense
        likely to switch; a good defensive coach and aware defenders scram more; the attack call; bounds
     B  the games: hunting screens come on fresh half-court trips against man-to-man (never in a zone or a
        box-and-one trip, never in transition); how often; a scram only undoes a hunted switch and names the
        defender who takes the player back; switching defenses get hunted more; every line reads as text
     C  what it does (the offense hunts whenever it can): after a switch the screen pair takes far more of the
        shots and posts up far more; attacking a mismatch pays (post-ups on a size mismatch, drives on a speed
        one, against the ordinary ones); at the real rate the trips it could hunt on are not worse for it
     D  replay: version 32 games have no hunting; instant and step-by-step agree at version 33
     E  league totals: the same games (twice as many) at version 32 and 33
     node tools/validate-mismatch-hunt.js [games=300]   (~3 min) */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var M = require('../scripts/mismatch-hunt.js');
var Match = require('../scripts/matchups.js');
var PBP = require('../scripts/play-by-play.js');

var N = Number(process.argv[2]) || 300, t0 = Date.now();
var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function f3(x) { return x.toFixed(3); }
function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : '—'; }
var WANT = M.want, SCRAM = M.scram;

/* --- A ------------------------------------------------------------------------------------- */
console.log('A) the rules');
function off(o) { return Object.assign({ pos: 'SF', height: 79, speed: 65, agility: 65, strength: 60, lowPost: 55, threePoint: 60, midRange: 60, ballHandling: 60, layups: 60, iq: 70, energy: 90 }, o); }
function def(o) { return Object.assign({ pos: 'SF', height: 79, speed: 65, agility: 65, strength: 60, perimeterDefense: 62, interiorDefense: 62, energy: 90 }, o); }
var quickPG = off({ pos: 'PG', height: 74, speed: 88, agility: 88 }), bigC = off({ pos: 'C', height: 84, strength: 82, lowPost: 80 });
var slowBigD = def({ pos: 'C', height: 84, speed: 52, agility: 52, perimeterDefense: 50, strength: 80, interiorDefense: 78 }), smallGD = def({ pos: 'PG', height: 74, strength: 50, interiorDefense: 45, speed: 82, agility: 82 });
var pair = function (o) { return Object.assign({ s: 4, offH: quickPG, offS: bigC, defH: smallGD, defS: slowBigD, useH: 1.3, useS: 1, sw: 0.3 }, o); };
var c1 = M.candidates(Match.assess, [pair({})]);
ok(c1.length === 1 && c1[0].h === 'perim' && c1[0].p === 'post', 'a guard–big screen: the switch puts the slow big on the quick handler and the small guard on the big in the post');
ok(Math.abs(c1[0].value - (1.3 + 1) * 0.3) < 1e-9, 'its value: both players’ usage × the switch chance');
ok(M.candidates(Match.assess, [pair({ offH: off({}), defS: def({}), offS: off({}), defH: def({}) })]).length === 0, 'two like matchups: nothing to hunt');
ok(M.candidates(Match.assess, [pair({ offH: off({ pos: 'PG', height: 74, speed: 88, agility: 88, iq: 40 }), offS: off({ pos: 'C', height: 84, strength: 82, lowPost: 80, iq: 40 }) })]).length === 0, 'an offense under the IQ bar reads no mismatch');
ok(M.candidates(Match.assess, [pair({ defS: def({ pos: 'C', height: 84, speed: 52, agility: 52, perimeterDefense: 92 }), offS: off({}) })]).length === 0, 'an elite defender is never a mismatch');
ok(M.kindOf(Match.assess, bigC, smallGD) === 'post' && M.kindOf(Match.assess, quickPG, slowBigD) === 'perim' && M.kindOf(Match.assess, off({}), def({})) === null, 'the attack read: a post one, a perimeter one, none');
var w0 = { oatt: 50, iq: 60, sw: 0.3 }, W = function (o) { return M.want(Object.assign({}, w0, o)); };
ok(W({ oatt: 80 }) > W({}) && W({}) > W({ oatt: 20 }), 'a good offensive coach hunts more (' + f3(W({ oatt: 20 })) + ' / ' + f3(W({})) + ' / ' + f3(W({ oatt: 80 })) + ')');
ok(W({ iq: 85 }) > W({}) && W({}) > W({ iq: 40 }), 'a smart handler hunts more');
ok(W({ sw: 0.6 }) > W({}) * 1.8 && W({ sw: 0.1 }) < W({}) / 2.5, 'a defense likely to switch is hunted far more (' + f3(W({ sw: 0.1 })) + ' at 10% → ' + f3(W({ sw: 0.6 })) + ' at 60%)');
ok(W({ oatt: 100, iq: 100, sw: 0.95 }) <= M.CONFIG.MAX, 'never more than ' + M.CONFIG.MAX);
var S0 = { datt: 50, aware: 55 }, Sc = function (o) { return M.scram(Object.assign({}, S0, o)); };
ok(Sc({ datt: 80 }) > Sc({}) && Sc({ aware: 75 }) > Sc({}) && Sc({ datt: 0, aware: 0 }) >= M.CONFIG.scram.min && Sc({ datt: 100, aware: 100 }) <= M.CONFIG.scram.max,
  'scrams: more with a good defensive coach and aware defenders, within bounds (' + f3(Sc({ datt: 30, aware: 45 })) + ' → ' + f3(Sc({ datt: 80, aware: 70 })) + ')');
ok(M.attack(85) > M.attack(60) && M.attack(0) >= M.CONFIG.ATTACK.min && M.attack(100) <= M.CONFIG.ATTACK.max, 'the attack call: more the smarter the player who has it, within bounds');

/* --- B ------------------------------------------------------------------------------------- */
console.log('B) the games');
var save = D.createDynasty({ leagueName: 'Hunt League', gmName: 'Hunt GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'mh' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var naming = { name: function (k) { return 'P' + k; }, team: function (t) { return { name: 'Team' + t, abbr: 'T' + t }; } };
function play(g, v) { var st = E.create(save, g); st.v = v; E.run(st, 'end'); return st; }
// per-trip view: events by possession, the trip's points, its hunt screen (if any)
function trips(st) {
  var by = {}, out = [], prev = 0;
  st.events.forEach(function (e) { if (e.pos != null) (by[e.pos] = by[e.pos] || []).push(e); });
  Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).forEach(function (p) {
    var ev = by[p], last = ev[ev.length - 1], tot = (last.a || 0) + (last.h || 0), hs = -1;
    for (var j = 0; j < ev.length; j++) if (ev[j].t === 'screen' && ev[j].k === 'hunt') { hs = j; break; }
    var sw = hs >= 0 && ev[hs + 1] && ev[hs + 1].t === 'switch', scr = sw && ev[hs + 2] && ev[hs + 2].t === 'scram';
    out.push({ pos: p, ev: ev, pts: tot - prev, hs: hs, sw: sw && !scr, scram: scr, first: ev[0] });
    prev = tot;
  });
  return out;
}
var b = { g: 0, hunt: 0, sw: 0, scram: 0, badWhere: 0, badScram: 0, text: [], vsSwitch: [0, 0], vsOther: [0, 0] };
games.forEach(function (g) {
  var st = play(g, 33); b.g++;
  trips(st).forEach(function (T) {
    var adv = T.ev.filter(function (e) { return e.t === 'adv' && (e.k === 'walk' || e.k === 'up' || e.k === 'settle'); })[0];
    var dsys = adv ? (st.teams[1 - adv.tm].coach || {}).dsys : null;
    if (adv) (dsys === 'switch' ? b.vsSwitch : b.vsOther)[0]++;
    T.ev.forEach(function (e, j) {
      if (e.t === 'scram') {
        var sc = T.ev[j - 2], sw = T.ev[j - 1];
        if (!(sc && sc.t === 'screen' && sc.k === 'hunt' && sw && sw.t === 'switch' && sc.p1 === e.p3 && sc.p2 === e.p2)) b.badScram++;
      }
      if ((e.t === 'screen' && e.k === 'hunt') || e.t === 'scram') { var tx = PBP.describe(e, naming).text; if (!tx || /\{|undefined|null/.test(tx) || (e.t === 'scram' && tx.indexOf('Team' + (1 - e.tm)) === -1)) b.text.push(tx); }
    });
    if (T.hs < 0) return;
    b.hunt++; if (T.sw) b.sw++; if (T.scram) b.scram++;
    if (adv) (dsys === 'switch' ? b.vsSwitch : b.vsOther)[1]++;
    var bad = T.ev.some(function (e) { return e.zn || e.bx || e.t === 'zdef' && e.k !== 'man' || (e.t === 'adv' && (e.k === 'push' || e.k === 'early')) || (e.t === 'drive' && e.k === 'transition'); });
    if (bad) b.badWhere++;
  });
});
ok(b.hunt / b.g >= 4 && b.hunt / b.g <= 20, 'hunting screens: ' + (b.hunt / b.g).toFixed(1) + ' a game; ' + (b.sw / b.g).toFixed(1) + ' get the switch, ' + (b.scram / b.g).toFixed(1) + ' are scrammed');
ok(b.scram > 0 && b.scram / (b.sw + b.scram) >= 0.1 && b.scram / (b.sw + b.scram) <= 0.5, 'a scram undoes ' + pct(b.scram, b.sw + b.scram) + ' of the hunted switches');
ok(b.badWhere === 0, 'only fresh half-court trips against man-to-man: never in a zone or box-and-one trip, in transition or early offense (' + b.badWhere + ')');
ok(b.badScram === 0, 'a scram only undoes a hunted switch, right after it (' + b.badScram + ')');
ok(b.text.length === 0, 'every hunting screen and scram reads as text (scrams as the defense’s line) (' + b.text.length + (b.text[0] ? ': ' + b.text[0] : '') + ')');
var rS = b.vsSwitch[1] / b.vsSwitch[0], rO = b.vsOther[1] / b.vsOther[0];
ok(b.vsSwitch[0] > 0 && rS > rO * 1.3, 'switch-heavy defenses get hunted more (' + pct(b.vsSwitch[1], b.vsSwitch[0]) + ' of half-court trips, against ' + pct(b.vsOther[1], b.vsOther[0]) + ')');

/* --- C ------------------------------------------------------------------------------------- */
console.log('C) what it does');
M.want = function () { return 1; }; M.scram = function () { return 0; };   // the offense hunts whenever it can, no scrams
var c = { sh: { sw: [0, 0], no: [0, 0] }, post: { sw: [0, 0], no: [0, 0] }, act: {} };
function act(k, pts) { var x = c.act[k] || (c.act[k] = [0, 0]); x[0]++; x[1] += pts; }
games.forEach(function (g) {
  trips(play(g, 33)).forEach(function (T) {
    var shot = null;
    for (var j = T.ev.length - 1; j >= 0; j--) if (T.ev[j].t === 'shot' || T.ev[j].t === 'shotFouled') { shot = T.ev[j]; break; }
    var sc0 = T.hs >= 0 ? T.ev[T.hs] : null;
    if (shot) {                                                // the shooter's own action just before the shot, and its matchup note
      for (var k = T.ev.indexOf(shot) - 1; k >= 0; k--) {
        var e = T.ev[k];
        if ((e.t === 'post' || e.t === 'iso' || e.t === 'drive') && e.p1 === shot.p1 && e.df) {
          if (!e.mm) act(e.t + ':none', T.pts);                // the ordinary action
          else if (T.sw && (shot.p1 === sc0.p1 || shot.p1 === sc0.p2)) act(e.t + ':' + e.mm, T.pts);   // attacking the hunted switch
          break;
        }
        if (e.t === 'pass' && e.p2 === shot.p1) break;
      }
    }
    if (T.hs < 0) return;
    var sc = T.ev[T.hs], kk = T.sw ? 'sw' : 'no';
    if (shot) { c.sh[kk][0]++; if (shot.p1 === sc.p1 || shot.p1 === sc.p2) c.sh[kk][1]++; }
    c.post[kk][0]++; if (T.ev.some(function (e) { return e.t === 'post' && (e.p1 === sc.p1 || e.p1 === sc.p2); })) c.post[kk][1]++;
  });
});
var shS = c.sh.sw[1] / c.sh.sw[0], shN = c.sh.no[1] / c.sh.no[0], poS = c.post.sw[1] / c.post.sw[0], poN = c.post.no[1] / c.post.no[0];
ok(shS > shN * 1.4, 'after a switch the screen pair takes ' + pct(c.sh.sw[1], c.sh.sw[0]) + ' of the shots (no switch: ' + pct(c.sh.no[1], c.sh.no[0]) + ')');
ok(poS > poN * 3, 'and posts up on ' + pct(c.post.sw[1], c.post.sw[0]) + ' of those trips (no switch: ' + pct(c.post.no[1], c.post.no[0]) + ')');
function ppp(k) { var x = c.act[k]; return x ? x[1] / x[0] : NaN; }
function cnt(k) { return c.act[k] ? c.act[k][0] : 0; }
ok(cnt('post:size') >= 300 && ppp('post:size') > ppp('post:none') + 0.08, 'a post-up on the hunted size mismatch pays: ' + f3(ppp('post:size')) + ' a trip (' + cnt('post:size') + ') against ' + f3(ppp('post:none')) + ' (' + cnt('post:none') + ')');
ok(cnt('drive:speed') >= 150 && ppp('drive:speed') > ppp('drive:none') + 0.04, 'a drive on the hunted speed mismatch pays: ' + f3(ppp('drive:speed')) + ' (' + cnt('drive:speed') + ') against ' + f3(ppp('drive:none')) + ' (' + cnt('drive:none') + ')');
// at the real rate, against never hunting: the trips it could hunt on (the offense was asked) are not worse for it
var cur = null, marks = [];
function eligible(mode) {
  M.scram = SCRAM; M.want = function (q) { marks.push(cur.events.length); return mode === 'real' ? WANT(q) : 0; };
  var el = [0, 0];
  games.forEach(function (g) {
    var st = E.create(save, g); cur = st; marks = []; E.run(st, 'end');
    var pts = {}; trips(st).forEach(function (T) { pts[T.pos] = T.pts; });
    var seen = {}; marks.forEach(function (ix) { var e = st.events[ix]; if (!e || e.pos == null || seen[e.pos]) return; seen[e.pos] = 1; el[0]++; el[1] += pts[e.pos] || 0; });
  });
  return el[1] / el[0];
}
var eN = eligible('never'), eR = eligible('real');
ok(eR >= eN - 0.01, 'trips it could hunt on, at the real rate: ' + f3(eR) + ' a trip, never hunting ' + f3(eN) + ' (not worse)');
M.want = WANT; M.scram = SCRAM;

/* --- D ------------------------------------------------------------------------------------- */
console.log('D) replay');
var v32 = 0; games.slice(0, 120).forEach(function (g) { if (play(g, 32).events.some(function (e) { return (e.t === 'screen' && e.k === 'hunt') || e.t === 'scram'; })) v32++; });
ok(v32 === 0, 'version 32 games have no hunting (' + v32 + ')');
var gi = games.findIndex(function (g) { return play(g, 33).events.some(function (e) { return e.t === 'scram'; }); });
var sa = play(games[gi], 33), sb = E.create(save, games[gi]); sb.v = 33; while (!sb.done) { E.step(sb); sb = JSON.parse(JSON.stringify(sb)); }
ok(JSON.stringify(sa.events) === JSON.stringify(sb.events) && sa.score.join() === sb.score.join(), 'instant and step-by-step (save/restore every step) agree at version 33, in a game with a scram');

/* --- E ------------------------------------------------------------------------------------- */
console.log('E) league totals');
var games2 = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, 2 * N);   // twice the games: the totals move by less than 300 games' noise
function tot(v) {
  var a = { pts: 0, fga: 0, p3: 0, tov: 0 };
  games2.forEach(function (g) { var st = play(g, v); a.pts += st.score[0] + st.score[1]; st.events.forEach(function (e) { if (e.t === 'shot') { a.fga++; if (/three/.test(e.st || '')) a.p3++; } else if (e.t === 'tov') a.tov++; }); });
  Object.keys(a).forEach(function (k) { a[k] /= games2.length; }); return a;
}
var T0 = tot(32), T1 = tot(33);
ok(Math.abs(T1.pts - T0.pts) < 2 && Math.abs(T1.fga - T0.fga) < 1.5 && Math.abs(T1.tov - T0.tov) < 0.6 && Math.abs(T1.p3 - T0.p3) < 1.5,
  'per game v32 → v33: points ' + T0.pts.toFixed(1) + ' → ' + T1.pts.toFixed(1) + ', FGA ' + T0.fga.toFixed(1) + ' → ' + T1.fga.toFixed(1) + ', 3PA ' + T0.p3.toFixed(1) + ' → ' + T1.p3.toFixed(1) + ', turnovers ' + T0.tov.toFixed(1) + ' → ' + T1.tov.toFixed(1));

console.log(fails ? fails + ' of ' + total + ' mismatch-hunting checks FAILED (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)' : 'All ' + total + ' mismatch-hunting checks passed (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
