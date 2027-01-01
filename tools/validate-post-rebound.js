#!/usr/bin/env node
/* Dev tool: post-rebound decisions (engine version 25, scripts/post-rebound.js).
     A  the rules: the weights follow the rebounder's skills, the board, the pace and a late lead;
        the clock gate; contact; the hit-ahead and break chances move the right way
     B  in games: every player's defensive rebound is followed at once by a prb row from the
        rebounding team, and each branch plays out as it says (held ball → jump ball between the
        two; knocked out → deflection off the rebound and a full shot clock; strip → turnover,
        steal and the crasher's shot at the rim; failed hit-ahead → bad pass; advance timeout →
        timeout under 5 s of the last period; hold → under 5 s (c is rounded to tenths); a scramble that runs out a period ends there; free-throw safety → late lead in
        the opponent's foul window, and an intentional foul goes to the player who has it; a
        break → the next bring-up is a push, early offense → 'early'); team rebounds have none
     C  personnel and coaching show: good passers outlet more, handlers with speed push more,
        rebounders weak at both hand it off most; fast-paced coaches run more; long boards come
        off jumpers, traffic boards off the rim
     D  calibration: the same games at version 24 and 25 give the same league totals (within
        tolerance); a version 24 game emits no prb rows; instant and step-by-step agree
     node tools/validate-post-rebound.js [games=500]   (~1 min) */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var PR = require('../scripts/post-rebound.js');

var N = Number(process.argv[2]) || 500, t0 = Date.now();
var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function share(w, k) { return w[k] / (w.safety + w.outlet + w.push); }

/* --- A ------------------------------------------------------------------------------------- */
console.log('A) the rules');
var ARCH = {
  plodder: { pos: 'C', pass: 50, iq: 55, handle: 35, speed: 40, trans: 30, risky: 40 },
  runner: { pos: 'C', pass: 55, iq: 55, handle: 50, speed: 76, trans: 75, risky: 50 },
  passer: { pos: 'C', pass: 92, iq: 90, handle: 70, speed: 45, trans: 50, risky: 50 },
  wing: { pos: 'SF', pass: 78, iq: 75, handle: 80, speed: 80, trans: 70, risky: 50 },
  guard: { pos: 'PG', pass: 80, iq: 72, handle: 86, speed: 86, trans: 60, risky: 50 }
};
function W(a, o) { return PR.weights(Object.assign({ rebounder: ARCH[a], type: 'clean', pace: 96, crash: 50 }, o || {})); }
ok(share(W('plodder'), 'safety') > 0.7 && share(W('plodder'), 'push') < 0.03, 'a plodding center hands it off (safety ' + (share(W('plodder'), 'safety') * 100).toFixed(0) + '%) and almost never pushes');
ok(share(W('runner'), 'push') > 4 * share(W('plodder'), 'push'), 'a rim-running big pushes far more than a plodding one (' + (share(W('runner'), 'push') * 100).toFixed(0) + '% vs ' + (share(W('plodder'), 'push') * 100).toFixed(1) + '%)');
ok(share(W('passer'), 'outlet') > share(W('runner'), 'outlet') + 0.1, 'a passing center outlets more (' + (share(W('passer'), 'outlet') * 100).toFixed(0) + '%)');
ok(share(W('guard'), 'push') > share(W('guard'), 'safety') && share(W('wing'), 'push') > 0.25, 'guards and point-forwards grab and go');
ok(Object.keys(ARCH).every(function (a) { return share(W(a, { type: 'traffic' }), 'safety') > share(W(a), 'safety') + 0.15; }), 'a traffic board favours the handoff for everyone');
ok(Object.keys(ARCH).every(function (a) { return share(W(a, { type: 'long' }), 'push') > share(W(a), 'push'); }), 'a long board gives more pushes');
ok(share(W('wing', { pace: 104 }), 'safety') < share(W('wing', { pace: 88 }), 'safety') - 0.2, 'an up-tempo coach runs more, a slow one walks it up');
ok(share(W('guard', { lateLead: true }), 'safety') > share(W('guard'), 'safety') + 0.2, 'protecting a late lead: safety first');
ok(share(W('wing', { crash: 90 }), 'outlet') > share(W('wing', { crash: 10 }), 'outlet'), 'a team that crashes hard leaves fewer back (more outlets)');
var G = function (o) { return PR.clockGate(Object.assign({ period: 4, periods: 4, clock: 60, lead: 0, timeouts: 2, advanced: false, intentional: true }, o)); };
ok(G({ clock: 4, lead: -2 }) === 'timeout' && G({ clock: 4, lead: 0 }) === 'timeout', 'under 5 s, last period, tied or trailing with a timeout: advance timeout');
ok(G({ clock: 4, lead: 3 }) === 'hold' && G({ clock: 4, lead: -2, timeouts: 0 }) === 'hold' && G({ clock: 4, lead: -12 }) === 'hold' && G({ period: 2, clock: 4, lead: -2 }) === 'hold', '…otherwise (leading, none left, down big, an earlier period) race it up');
ok(G({ clock: 20, lead: 2 }) === 'ft' && G({ clock: 30, lead: 6 }) === 'ft', 'inside the opponent’s foul window: the free-throw safety');
ok(G({ clock: 30, lead: 2 }) === null && G({ clock: 20, lead: 12 }) === null && G({ clock: 20, lead: 2, intentional: false }) === null && G({ clock: 20, lead: -2 }) === null && G({ period: 3, clock: 20, lead: 2 }) === null, '…and not outside it');
function rng(s) { return function () { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function contactRate(o, n) { var r = rng(7), c = { any: 0 }; for (var i = 0; i < n; i++) { var x = PR.contact(Object.assign({ type: 'traffic', crash: 50, security: 60, pressure: 60 }, o), r); if (x) { c.any++; c[x] = (c[x] || 0) + 1; } } return c; }
var cC = contactRate({ type: 'clean' }, 20000), cT = contactRate({}, 20000), cP = contactRate({ pressure: 85 }, 20000), cS = contactRate({ security: 85 }, 20000), cX = contactRate({ crash: 90 }, 20000);
ok(cC.any < cT.any / 8, 'contact is rare on a clean board (' + (cC.any / 200).toFixed(2) + '% vs ' + (cT.any / 200).toFixed(1) + '% in traffic)');
ok(cP.any > cT.any && cS.any < cT.any && cX.any > cT.any, 'more contact against strong, quick-handed crashers and an aggressive crash; less for a strong, secure rebounder');
ok((cP.secure || 0) / cP.any < (cS.secure || 0) / cS.any, 'a secure rebounder chins more of the contact');
ok(['tie', 'oob', 'strip'].every(function (k) { return cT[k] > 0; }), 'held balls, balls knocked out and strips all happen');
var rv = { pos: 'C', pass: 70, iq: 65, handle: 55, speed: 50, trans: 50, risky: 50 }, weak = { pos: 'C', pass: 45, iq: 50 };
ok(PR.aheadSuccess({ rebounder: rv, runnerSpeed: 85, recoverSpeed: 70, steal: 50 }) > PR.aheadSuccess({ rebounder: weak, runnerSpeed: 85, recoverSpeed: 70, steal: 50 }) &&
  PR.aheadSuccess({ rebounder: rv, runnerSpeed: 85, recoverSpeed: 70, steal: 50 }) > PR.aheadSuccess({ rebounder: rv, runnerSpeed: 70, recoverSpeed: 85, steal: 50 }) &&
  PR.aheadSuccess({ rebounder: rv, runnerSpeed: 85, recoverSpeed: 70, steal: 50 }) > PR.aheadSuccess({ rebounder: rv, runnerSpeed: 85, recoverSpeed: 70, steal: 85 }), 'the hit-ahead gets there more for a passer, a runner ahead of his man and a poor thief in the lane');
ok(PR.aheadShare({ rebounder: rv, edge: 15, pace: 96, crash: 50 }) > PR.aheadShare({ rebounder: rv, edge: -5, pace: 96, crash: 50 }) * 2, 'the hit-ahead needs a teammate beating his man up the floor');
ok(PR.breakChance('push', { speed: 85, handle: 80, back: 65, crash: 50 }) > PR.breakChance('push', { speed: 60, handle: 50, back: 80, crash: 50 }) + 0.2, 'a fast handler against a slow defense gets the break; a fast defense matches up');

/* --- B, C ---------------------------------------------------------------------------------- */
console.log('B) in games');
var save = D.createDynasty({ leagueName: 'Post-Rebound League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: process.env.PRB_SEED || 'post-rebound' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var bad = {}, c = { drb: 0, prb: 0, teamDrb: 0, k: {}, rt: {} }, per = {}, team = {}, byZone = {}, follow = { brk: [0, 0], early: [0, 0], ftFoul: [0, 0], settle: 0 };
function flag(k, m) { bad[k] = bad[k] || []; if (bad[k].length < 3) bad[k].push(m); else bad[k].n = (bad[k].n || 3) + 1; }
var snaps = [];
games.forEach(function (g) {
  var st = E.create(save, g); E.run(st, 'end'); snaps.push(st.snapshot);
  var ev = st.events, P = function (k) { var a = k.split(':'); return st.teams[+a[0]].players[+a[1]]; };
  ev.forEach(function (e, j) {
    if (e.t === 'shot' && !e.r) { var nx = ev.slice(j + 1, j + 4).filter(function (x) { return x.t === 'prb'; })[0]; if (nx) { var zz = /three|corner|deep/.test(e.z) ? 'three' : e.z === 'rim' ? 'rim' : 'other'; byZone[zz] = byZone[zz] || {}; byZone[zz][nx.rt] = (byZone[zz][nx.rt] || 0) + 1; } }
    if (e.t === 'teamReb' && e.k === 'defensive') { c.teamDrb++; if (ev[j + 1] && ev[j + 1].t === 'prb') flag('team rebound followed by prb', g.id + ' #' + e.s); }
    if (e.t === 'reb' && e.k === 'defensive') {
      c.drb++;
      var n = ev[j + 1];
      if (!n || n.t !== 'prb' || n.p1 !== e.p1 || n.tm !== e.tm) flag('defensive rebound without its prb right after', g.id + ' #' + e.s + ' next ' + (n && n.t));
    }
    if (e.t !== 'prb') return;
    c.prb++; c.k[e.k] = (c.k[e.k] || 0) + 1; c.rt[e.rt] = (c.rt[e.rt] || 0) + 1;
    var tmOf = function (k) { return +k.split(':')[0]; }, nxt = ev[j + 1] || {}, rest = ev.slice(j + 1);
    if (e.p2 && tmOf(e.p2) !== e.tm) flag('p2 on the other team', g.id + ' #' + e.s);
    if (e.p3 && tmOf(e.p3) === e.tm) flag('the crasher on the rebounding team', g.id + ' #' + e.s);
    if (e.sc !== 24) flag('prb not at a full shot clock', g.id + ' #' + e.s + ' sc ' + e.sc);
    // per rebounder (personnel) and per team (coach pace)
    var who = e.p1 + '@' + g.homeId + g.awayId, pl = P(e.p1);
    var id = pl.id; per[id] = per[id] || { p: pl, n: 0, k: {} }; per[id].n++; per[id].k[e.k] = (per[id].k[e.k] || 0) + 1; void who;
    var tid = st.teams[e.tm].id; team[tid] = team[tid] || { pace: st.teams[e.tm].coach.pace || 98, n: 0, run: 0 }; team[tid].n++;
    if (e.k === 'outlet' || e.k === 'ahead' || e.k === 'push') team[tid].run++;
    // the branch plays out as it says
    if (e.k === 'tie') {
      if (nxt.t !== 'jumpBall' && nxt.t !== 'periodEnd') flag('held ball without a jump ball', g.id + ' #' + e.s);
      else if (nxt.t === 'jumpBall' && [nxt.p1, nxt.p2].sort().join() !== [e.p1, e.p3].sort().join()) flag('jump ball not between the two players tied up', g.id + ' #' + e.s);
    }
    if (e.k === 'oob') {
      if (nxt.t !== 'periodEnd' && (nxt.t !== 'defl' || nxt.k !== 'oob' || nxt.v2 !== 2 || nxt.p1 !== e.p3 || nxt.sc !== 24)) flag('knocked out without the deflection off the rebound at a full shot clock', g.id + ' #' + e.s);
      var nn = rest.filter(function (x) { return x.t === 'shot' || x.t === 'tov' || x.t === 'shotFouled' || (x.t === 'foul' && x.tm !== e.tm); })[0];
      if (nn && nn.p === e.p && nn.tm !== e.tm && nn.t !== 'foul') flag('knocked out but the other team had the next possession', g.id + ' #' + e.s);
    }
    if (e.k === 'strip') {
      var tv = rest[0], sl = rest[1], sh = sl && rest.filter(function (x) { return (x.t === 'shot' || x.t === 'shotFouled') && x.pos === sl.pos; })[0];
      if (!tv || tv.t !== 'tov' || tv.p1 !== e.p1 || !sl || sl.t !== 'steal' || sl.p1 !== e.p3 || sl.k !== 'strip') flag('strip without the turnover and the steal', g.id + ' #' + e.s);
      if (sh && (sh.p1 !== e.p3 || sh.z !== 'rim' || sh.p2)) flag('the strip’s shot is not the crasher’s, unassisted, at the rim', g.id + ' #' + e.s + ' ' + (sh && sh.p1) + ' ' + (sh && sh.z));
    }
    if (e.k === 'ahead' && !e.r && (nxt.t !== 'tov' || nxt.p1 !== e.p1 || nxt.k !== 'bad pass')) flag('a failed hit-ahead without the bad pass', g.id + ' #' + e.s);
    if (e.k === 'timeout' && e.fg == null && !(e.c <= 50 && e.p >= 4 && rest.some(function (x, q) { return q < 2 && x.t === 'timeout' && x.k === 'advance' && x.tm === e.tm && x.p1 === e.p1; }) || e.c - 6 <= 0)) flag('advance timeout not called (under 5 s, by the rebounder)', g.id + ' #' + e.s);
    if (e.k === 'hold' && e.c > 50) flag('hold with 5 s or more left', g.id + ' #' + e.s + ' c ' + e.c);
    if (e.k === 'ft') {
      var lead = e.tm === 0 ? e.a - e.h : e.h - e.a;
      if (e.p < 4 || lead < 1 || lead > 10) flag('free-throw safety outside a late lead', g.id + ' #' + e.s);
      var fo = rest.filter(function (x) { return x.t === 'foul' || x.t === 'shot' || x.t === 'tov'; })[0];
      var dead = fo && rest.slice(0, rest.indexOf(fo)).some(function (x) { return x.t === 'inbound'; });   // a dead ball in between: the inbound decides who has it
      if (fo && fo.t === 'foul' && /^take/.test(fo.k) && !dead) { follow.ftFoul[1]++; if (fo.p2 === (e.p2 || e.p1)) follow.ftFoul[0]++; }
    }
    if ((e.k === 'outlet' || e.k === 'push' || (e.k === 'ahead' && e.r)) && e.r != null) {
      var adv = rest.filter(function (x) { return x.t === 'adv' || x.t === 'shot' || x.t === 'tov' || x.t === 'foul' || x.t === 'defl' || x.t === 'periodEnd'; })[0];
      if (adv && adv.t === 'adv') { var f = e.r ? follow.brk : follow.early; f[1]++; if (adv.k === (e.r ? 'push' : 'early')) f[0]++; else if (e.r && adv.k === 'settle') follow.settle++; }
    }
  });
});
Object.keys(bad).forEach(function (k) { console.log('    ' + k + ': ' + bad[k].join(', ') + (bad[k].n ? ' (' + bad[k].n + ' in all)' : '')); });
ok(c.drb > 0 && c.prb === c.drb && !bad['defensive rebound without its prb right after'], 'every player’s defensive rebound is followed by its prb row (' + c.prb + ' of ' + c.drb + '), none after the ' + c.teamDrb + ' team rebounds');
ok(!bad['p2 on the other team'] && !bad['the crasher on the rebounding team'] && !bad['prb not at a full shot clock'], 'who is who, and the full shot clock at the rebound');
['held ball without a jump ball', 'jump ball not between the two players tied up', 'knocked out without the deflection off the rebound at a full shot clock', 'knocked out but the other team had the next possession',
  'strip without the turnover and the steal', 'the strip’s shot is not the crasher’s, unassisted, at the rim', 'a failed hit-ahead without the bad pass', 'advance timeout not called (under 5 s, by the rebounder)',
  'hold with 5 s or more left', 'free-throw safety outside a late lead'].forEach(function (k) { ok(!bad[k], 'no case of: ' + k); });
ok(follow.ftFoul[1] === 0 || follow.ftFoul[0] === follow.ftFoul[1], 'the intentional foul after a free-throw safety goes to the player who has it (' + follow.ftFoul[0] + '/' + follow.ftFoul[1] + ')');
ok(follow.brk[1] > 50 && (follow.brk[0] + follow.settle) / follow.brk[1] > 0.97 && follow.brk[0] / follow.brk[1] > 0.9, 'a break (r 1) is pushed up the floor (' + follow.brk[0] + '/' + follow.brk[1] + '), or fizzles as the defense gets back (' + follow.settle + ')');
ok(follow.early[1] > 50 && follow.early[0] / follow.early[1] > 0.97, 'early offense (r 0) reads as early offense (' + follow.early[0] + '/' + follow.early[1] + ')');
var pk = function (k) { return ((c.k[k] || 0) / c.prb * 100).toFixed(1) + '%'; };
console.log('    branches: safety ' + pk('safety') + ' · outlet ' + pk('outlet') + ' · ahead ' + pk('ahead') + ' · push ' + pk('push') + ' · hold ' + pk('hold') + ' · ft ' + pk('ft') + ' · timeout ' + pk('timeout') + ' · tie ' + pk('tie') + ' · oob ' + pk('oob') + ' · strip ' + pk('strip'));
console.log('    boards: ' + Object.keys(c.rt).map(function (k) { return k + ' ' + (c.rt[k] / c.prb * 100).toFixed(1) + '%'; }).join(' · '));
ok(share({ safety: c.k.safety, outlet: (c.k.outlet || 0) + (c.k.ahead || 0), push: c.k.push || 0 }, 'safety') > 0.45, 'the safety handoff is the most common live branch');
ok(['outlet', 'ahead', 'push', 'tie', 'oob', 'strip', 'hold'].every(function (k) { return c.k[k] > 0; }), 'every branch happens in a season’s worth of games');

console.log('C) personnel and coaching');
var reb = Object.keys(per).map(function (k) { return per[k]; }).filter(function (x) { return x.n >= 40; });
function stat(list, k) { var n = 0, s = 0; list.forEach(function (x) { n += x.n; s += x.k[k] || 0; }); return n ? s / n : 0; }
function quart(list, f) { var s = list.slice().sort(function (a, b) { return f(a) - f(b); }), q = Math.floor(s.length / 4); return { lo: s.slice(0, q), hi: s.slice(s.length - q) }; }
var A = function (p, k) { return p.a && typeof p.a[k] === 'number' ? p.a[k] : 50; }, M = function (p, k) { return p.m && typeof p.m[k] === 'number' ? p.m[k] : 50; };
var qp = quart(reb, function (x) { return A(x.p, 'pass') + M(x.p, 'iq'); });
var outl = function (l) { return stat(l, 'outlet') + stat(l, 'ahead'); };
ok(outl(qp.hi) > outl(qp.lo) * 1.25, 'the best passers outlet more (' + (outl(qp.hi) * 100).toFixed(1) + '% vs ' + (outl(qp.lo) * 100).toFixed(1) + '% for the worst; ' + reb.length + ' rebounders with 40+ boards)');
var qh = quart(reb, function (x) { return Math.sqrt(A(x.p, 'ballHandling') * A(x.p, 'speed')); });
ok(stat(qh.hi, 'push') > stat(qh.lo, 'push') * 3, 'handlers with speed grab and go (' + (stat(qh.hi, 'push') * 100).toFixed(1) + '% vs ' + (stat(qh.lo, 'push') * 100).toFixed(1) + '%)');
var qb = quart(reb, function (x) { return -Math.max((A(x.p, 'pass') + M(x.p, 'iq')) / 2, Math.sqrt(A(x.p, 'ballHandling') * A(x.p, 'speed'))); });
ok(stat(qb.hi, 'safety') > stat(qb.lo, 'safety') + 0.2, 'rebounders weak at both hand it off most (' + (stat(qb.hi, 'safety') * 100).toFixed(0) + '% vs ' + (stat(qb.lo, 'safety') * 100).toFixed(0) + '%)');
var tl = Object.keys(team).map(function (k) { return team[k]; }).sort(function (a, b) { return a.pace - b.pace; }), third = Math.floor(tl.length / 3);
var runRate = function (l) { var n = 0, r = 0; l.forEach(function (x) { n += x.n; r += x.run; }); return r / n; };
ok(tl[tl.length - 1].pace > tl[0].pace && runRate(tl.slice(-third)) > runRate(tl.slice(0, third)), 'fast-paced coaches run more off the glass (' + (runRate(tl.slice(-third)) * 100).toFixed(1) + '% outlets and pushes vs ' + (runRate(tl.slice(0, third)) * 100).toFixed(1) + '%)');
var zs = function (z, k) { var o = byZone[z] || {}, s = 0; Object.keys(o).forEach(function (x) { s += o[x]; }); return s ? (o[k] || 0) / s : 0; };
ok(zs('three', 'long') > zs('rim', 'long') * 3 && zs('rim', 'traffic') > zs('three', 'traffic'), 'long boards come off threes (' + (zs('three', 'long') * 100).toFixed(0) + '% vs ' + (zs('rim', 'long') * 100).toFixed(0) + '% at the rim), traffic boards off the rim');

/* --- D ------------------------------------------------------------------------------------- */
console.log('D) calibration and replay');
function totals(v) {
  var T = { pts: 0, poss: 0, tov: 0, stl: 0, fastBreak: 0, fga: 0, ast: 0 }, n = 0, prb = 0;
  snaps.forEach(function (sn0) {
    var sn = JSON.parse(JSON.stringify(sn0)); sn.v = v; var st = E.restore(sn); E.run(st, 'end');
    E.box(st).forEach(function (s) { n++; Object.keys(T).forEach(function (k) { if (k !== 'poss') T[k] += s.totals[k]; }); T.poss += s.totals.fga + 0.44 * s.totals.fta - s.totals.orb + s.totals.tov; });
    prb += st.events.filter(function (e) { return e.t === 'prb'; }).length;
  });
  Object.keys(T).forEach(function (k) { T[k] /= n; });
  T.prb = prb; return T;
}
var a24 = totals(24), a25 = totals(25), TOL = { pts: 2, poss: 1.5, tov: 0.7, stl: 0.6, fastBreak: 1.5, fga: 1.5, ast: 1 };
Object.keys(TOL).forEach(function (k) {
  ok(Math.abs(a25[k] - a24[k]) <= TOL[k], k + ' per team game: ' + a24[k].toFixed(2) + ' at v24, ' + a25[k].toFixed(2) + ' at v25 (within ' + TOL[k] + ')');
});
ok(a24.prb === 0, 'version 24 games have no post-rebound rows');
var s1 = E.restore(JSON.parse(JSON.stringify(snaps[0]))); E.run(s1, 'end');
var s2 = E.restore(JSON.parse(JSON.stringify(snaps[0]))); while (!s2.done) { E.step(s2); s2 = JSON.parse(JSON.stringify(s2)); }
ok(JSON.stringify(s1.events) === JSON.stringify(s2.events), 'instant and step-by-step (saved and resumed) give the same game');

console.log((fails ? fails + ' of ' + total + ' check(s) FAILED' : 'All ' + total + ' post-rebound checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exitCode = fails ? 1 : 0;
