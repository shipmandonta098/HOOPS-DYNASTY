#!/usr/bin/env node
/* Dev tool: possession development (engine version 4) — ball continuity, shooter =
   ball holder, assist attribution, shot quality, timing and pacing, plus
   old-version replay identity.
     node tools/validate-possessions.js [games=200] */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');

var N = Number(process.argv[2]) || 200;
var save = D.createDynasty({ leagueName: 'Flow League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);

var OFF_BALL = { screen: 1, cut: 1, roll: 1, pop: 1 };            // offensive events by players without the ball
var BALL = { adv: 1, pass: 1, drive: 1, post: 1, move: 1, iso: 1, pnr: 1, reset: 1 };
var problems = [], c = { poss: 0, passes: 0, ev: 0, shots: 0, ast: 0, astCatch: 0, q: {}, qMake: {}, qN: {}, passK: {}, types: {}, possSec: 0, possN: 0, tov: 0, tovPass: 0, defl: 0, stl: 0, games: 0, sec: [] };
var CUR = null, dumped = 0;
function prob(g, e, m) {
  if (problems.length < 40) problems.push(g + ' #' + e.s + ' ' + e.t + ': ' + m); else problems.length++;
  if (process.env.DEBUG && dumped++ < 4) { console.log('--- ' + m); CUR.events.filter(function (x) { return x.pos === e.pos; }).forEach(function (x) { console.log(JSON.stringify(x)); }); }
}
var t0 = Date.now();
var pl = {};                                            // per player (by id): touches, passes made, shots, catch-and-shoot shots
function P(st, k) { var a = k.split(':'), p = st.teams[a[0]].players[a[1]]; return pl[p.id] || (pl[p.id] = { ten: p.ten, touch: 0, pass: 0, fga: 0, cas: 0, own: 0 }); }
games.forEach(function (g) {
  var st = E.create(save, g); E.run(st, 'end'); c.games++; CUR = st;
  var hold = null, pos = null, lastPass = null, sinceCatch = [], posStart = null, posTeam = null;
  st.events.forEach(function (e, n) {
    c.ev++; c.types[e.t] = (c.types[e.t] || 0) + 1;
    if (e.pos !== pos) {
      if (posStart && posStart.p === e.p) { c.possSec += (posStart.c - e.c) / 10; c.possN++; }
      pos = e.pos; hold = null; lastPass = null; sinceCatch = []; posStart = e; c.poss++;
    }
    var off = e.tm === st.poss || true;
    // a "touch" = each time a player comes to hold the ball (catch, inbound, or starting the possession with it)
    if (e.t === 'inbound' || e.t === 'pass') P(st, e.p2).touch++;
    else if (BALL[e.t] && !hold || e.t === 'reb') P(st, e.p1).touch++;
    if (e.t === 'pass') P(st, e.p1).pass++;
    if (e.t === 'shot' && !/heave|putback|tip/.test(e.st)) { var ps = P(st, e.p1); ps.fga++; if (sinceCatch.length === 1 && sinceCatch[0].from) ps.cas++; }
    if (e.t === 'inbound') { hold = e.p2; lastPass = null; sinceCatch = []; }
    else if (e.t === 'pass') {
      c.passes++; c.passK[e.k] = (c.passK[e.k] || 0) + 1;
      if (hold && e.p1 !== hold) prob(g.id, e, 'pass by ' + e.p1 + ' but ball is with ' + hold);
      if (e.p1 === e.p2) prob(g.id, e, 'pass to himself');
      if (e.p1.split(':')[0] !== String(e.tm) || e.p2.split(':')[0] !== String(e.tm)) prob(g.id, e, 'pass across teams');
      if (e.k === 'kickout' && lastPass && !/drive|post|reb|double|help/.test(lastPass)) prob(g.id, e, 'kick-out not from inside (' + lastPass + ')');
      hold = e.p2; lastPass = 'pass'; sinceCatch = [{ from: e.p1 }];
    } else if (BALL[e.t]) {
      if (hold && e.p1 !== hold && e.t !== 'reset') prob(g.id, e, e.t + ' by ' + e.p1 + ' without the ball (' + hold + ')');
      if (!hold) hold = e.p1;
      lastPass = e.t; sinceCatch.push(e.t + (e.k ? ':' + e.k : ''));
    } else if (e.t === 'help' || e.t === 'double') lastPass = e.t;
    else if (e.t === 'reb') { hold = e.p1; lastPass = 'reb'; sinceCatch = []; }
    else if (e.t === 'foul' || e.t === 'timeout') hold = null;     // dead ball: the next touch is an inbound
    else if (e.t === 'deflect') c.defl++;
    else if (e.t === 'steal') c.stl++;
    else if (e.t === 'tov') { c.tov++; if (e.k === 'bad pass') c.tovPass++; if (e.p1 && hold && e.p1 !== hold && e.k !== 'offensive foul') prob(g.id, e, 'turnover by ' + e.p1 + ' without the ball (' + hold + ')'); }
    else if (e.t === 'shot' || e.t === 'shotFouled') {
      if (/heave/.test(e.st)) { hold = null; return; }
      if (hold && e.p1 !== hold) prob(g.id, e, 'shot by ' + e.p1 + ' but ball is with ' + hold);
      if (e.t === 'shot') {
        c.shots++;
        if (e.q) { c.qN[e.q] = (c.qN[e.q] || 0) + 1; c.qMake[e.q] = (c.qMake[e.q] || 0) + e.r; }
        if (e.p2) {
          c.ast++;
          var from = sinceCatch[0] && sinceCatch[0].from;
          if (from !== e.p2) prob(g.id, e, 'assist to ' + e.p2 + ' but the last pass came from ' + from);
          var acts = sinceCatch.slice(1).map(function (x) { return x.split(':')[0]; });
          if (acts.some(function (a) { return a === 'iso' || a === 'move'; }) || acts.filter(function (a) { return a === 'drive'; }).length > 1 || sinceCatch.slice(1).indexOf('post:backdown') !== -1) prob(g.id, e, 'assisted after creating: ' + sinceCatch.join(','));
          if (e.p2 === e.p1) prob(g.id, e, 'assisted himself');
        }
        if (/catch-and-shoot|off-screen/.test(e.st) && sinceCatch.length === 0) prob(g.id, e, 'catch-and-shoot without a catch');
      }
      hold = null;
    }
    if (e.c < 0 || e.sc < 0) prob(g.id, e, 'negative clock');
    if (n && st.events[n - 1].p === e.p && st.events[n - 1].c < e.c) prob(g.id, e, 'clock went up');
  });
});
var ms = (Date.now() - t0) / games.length;
function pct(a, b) { return (a / b * 100).toFixed(1) + '%'; }
console.log('Games ' + c.games + ' (' + ms.toFixed(1) + ' ms/game)   events/game ' + (c.ev / c.games).toFixed(0) + '   passes/game ' + (c.passes / c.games).toFixed(0) + ' (' + (c.passes / c.poss).toFixed(2) + ' per possession)');
console.log('Avg possession ' + (c.possSec / c.possN).toFixed(1) + ' s   turnovers/team ' + (c.tov / c.games / 2).toFixed(1) + ' (bad pass ' + pct(c.tovPass, c.tov) + ')   deflections/game ' + (c.defl / c.games).toFixed(1) + '   steals/team ' + (c.stl / c.games / 2).toFixed(1));
console.log('Assisted FGs ' + (c.ast / c.games / 2).toFixed(1) + ' per team');
console.log('Shot quality:  ' + ['wo', 'o', 'lc', 'hc'].map(function (q) { return q + ' ' + pct(c.qN[q] || 0, c.shots) + ' of FGA (FG ' + pct(c.qMake[q] || 0, c.qN[q] || 1) + ')'; }).join('   '));
console.log('Pass types: ' + Object.keys(c.passK).sort(function (a, b) { return c.passK[b] - c.passK[a]; }).map(function (k) { return k + ' ' + (c.passK[k] / c.games).toFixed(1); }).join(', '));
console.log('Event types / game: ' + Object.keys(c.types).sort(function (a, b) { return c.types[b] - c.types[a]; }).map(function (k) { return k + ' ' + (c.types[k] / c.games).toFixed(1); }).join(', '));

// tendencies: pass-first players move the ball, shot-first players look for their own shot, spot-up shooters score off the catch
function bucket(key, pick) {
  var xs = Object.keys(pl).map(function (id) { return pl[id]; }).filter(function (x) { return x.touch >= 150; });
  xs.sort(function (a, b) { return (a.ten[key] || 50) - (b.ten[key] || 50); });
  var q = Math.floor(xs.length / 4), lo = xs.slice(0, q), hi = xs.slice(-q);
  function m(arr) { return arr.reduce(function (s, x) { return s + pick(x); }, 0) / arr.length; }
  return [m(lo), m(hi)];
}
var pf = bucket('passFirst', function (x) { return x.pass / x.touch; });
var sf = bucket('passFirst', function (x) { return x.fga / x.touch; });
var cs = bucket('catchShoot', function (x) { return x.cas / Math.max(1, x.fga); });
console.log('Pass-first (top vs bottom quarter): passes per touch ' + pf[1].toFixed(2) + ' vs ' + pf[0].toFixed(2) + ',  shots per touch ' + sf[1].toFixed(2) + ' vs ' + sf[0].toFixed(2));
console.log('Catch-and-shoot tendency (top vs bottom quarter): share of shots straight off the catch ' + (cs[1] * 100).toFixed(0) + '% vs ' + (cs[0] * 100).toFixed(0) + '%');
if (!(pf[1] > pf[0] && sf[1] < sf[0])) problems.push('pass-first players do not pass more / shoot less than shot-first players');
if (!(cs[1] > cs[0])) problems.push('catch-and-shoot players do not score off the catch more');

// quality must be ordered: wide open > open > lightly > heavily contested
var qo = ['wo', 'o', 'lc', 'hc'].map(function (q) { return (c.qMake[q] || 0) / (c.qN[q] || 1); });
if (!(qo[0] > qo[1] && qo[1] > qo[2] && qo[2] > qo[3])) problems.push('shot quality make rates are not ordered: ' + qo.map(function (x) { return x.toFixed(3); }).join(' '));

// replay identity: an older (version 3) snapshot replays without any version-4 events
var g0 = games[0];
var snap = E.snapshot(save, g0); snap.v = 3;
var a = E.restore(JSON.parse(JSON.stringify(snap))); E.run(a, 'end');
var b = E.restore(JSON.parse(JSON.stringify(snap))); while (!b.done) { E.step(b); b = JSON.parse(JSON.stringify(b)); }
if (JSON.stringify(a.events) !== JSON.stringify(b.events)) problems.push('version 3 replay is not deterministic');
if (a.events.some(function (e) { return e.t === 'pass' || e.q; })) problems.push('version 3 replay produced version-4 events');
// instant vs. step-by-step (with JSON round trips) on version 4
var x1 = E.create(save, g0); E.run(x1, 'end');
var x2 = E.create(save, g0); while (!x2.done) { E.step(x2); x2 = JSON.parse(JSON.stringify(x2)); }
if (JSON.stringify(x1.events) !== JSON.stringify(x2.events)) problems.push('version 4: instant and step-by-step differ');
console.log(problems.length ? 'PROBLEMS (' + problems.length + '):\n  ' + problems.slice(0, 40).join('\n  ') : 'Possession checks: all passed');
process.exitCode = problems.length ? 1 : 0;
