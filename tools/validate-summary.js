#!/usr/bin/env node
/* Dev tool: the Watch Live Summary tab (scripts/game-summary.js). For each game:
     · period scores add up to the final score, match the engine's period scores,
       and get overtime columns only when overtime was played
     · lead changes, times tied and largest leads match the engine's own counts
     · leaders are each team's highest total (none when nobody has one)
     · counting-stat bars share one scale per row; percentage bars are the percentage
     · technicals / flagrants / ejections / foul-outs match the events and the box
     · injuries: one notable per engine 'injury' event
     · clutch plays, re-derived here from the scores: every go-ahead / tying basket or free
       throw in the last 2:00 of the 4th / OT is listed (and nothing else); exactly one
       game-winner when the winner took the lead for good in clutch time, by the winner,
       after which they never trailed or were tied; clutch blocks / steals only in the last
       0:24 of a one-possession game
     · live: at any playback position the summary only reflects the events shown
       (period scores add up to the scoreboard at that moment)
     · the stored record (HDGameLog) gives the same summary as the live engine
       state, so Simulate and Watch Live agree; a box-only game still has its
       period scores, lead changes, ties and largest leads
     node tools/validate-summary.js [games=300] */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var L = require('../scripts/game-log.js');
var S = require('../scripts/game-summary.js');

var N = Number(process.argv[2]) || 300;
var save = D.createDynasty({ leagueName: 'Summary League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var problems = [], c = { games: 0, ot: 0, tech: 0, flag: 0, eject: 0, foulOut: 0, live: 0, injury: 0, clutch: 0, winners: 0, stops: 0 }, samples = {};
function prob(g, m) { if (problems.length < 30) problems.push(g + ': ' + m); else problems.length++; }
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function strip(s) {   // what the UI shows, without line objects (names differ between state and record)
  var o = JSON.parse(JSON.stringify(s, function (k, v) { return k === 'line' ? undefined : v; }));
  delete o.fromEvents; return o;
}

games.forEach(function (g) {
  var st = E.create(save, g); E.run(st, 'end'); c.games++;
  var reg = st.rules.periods, box = E.box(st);
  var names = function (k) { var p = k.split(':'); return st.teams[+p[0]].players[+p[1]].short; };
  var abbr = function (t) { return st.teams[t].abbr; };
  var sum = S.build({ events: st.events, box: box, regPeriods: reg, version: st.v, name: names, abbr: abbr });

  // period scores
  [0, 1].forEach(function (t) {
    var tot = sum.periods[t].reduce(function (a, v) { return a + (v || 0); }, 0);
    if (tot !== st.score[t]) prob(g.id, 'periods add to ' + tot + ', score ' + st.score[t]);
    // the engine never opens a period entry for a side that scores nothing in it (a scoreless overtime), so pad with 0
    var eng = sum.periods[t].map(function (v, k) { return st.periodScores[t][k] || 0; });
    if (st.periodScores[t].length > sum.periods[t].length || !eq(sum.periods[t], eng)) prob(g.id, 'period scores differ from the engine');
  });
  if (!eq(sum.score, st.score)) prob(g.id, 'score');
  var ot = st.period - reg;
  if (sum.labels.length !== reg + ot || sum.info.ot !== ot) prob(g.id, 'overtime columns ' + sum.labels.join(','));
  if (ot > 0) { c.ot++; if (!samples.ot || ot > samples.ot.ot) samples.ot = { ot: ot, labels: sum.labels.join(' '), periods: sum.periods.map(function (r) { return r.join(' '); }) }; }
  // game information
  var x = st.extra;
  if (sum.info.leadChanges !== x.leadChanges || sum.info.ties !== x.ties || !eq(sum.info.largest, x.largest))
    prob(g.id, 'info ' + JSON.stringify(sum.info) + ' vs engine lc ' + x.leadChanges + ' ties ' + x.ties + ' largest ' + x.largest);
  // leaders
  S.CATS.forEach(function (cat) {
    box.forEach(function (side, t) {
      var max = Math.max.apply(null, side.lines.map(function (l) { return l[cat[0]] || 0; }));
      var ld = sum.leaders[cat[0]][t];
      if (max === 0 ? ld !== null : !ld || ld.value !== max) prob(g.id, cat[1] + ' leader');
      if (ld) {
        var tied = side.lines.filter(function (l) { return l[cat[0]] === max; }).length - 1;
        if (ld.tied !== tied) prob(g.id, cat[1] + ' tie count');
        if (side.lines.findIndex(function (l) { return l[cat[0]] === max; }) !== ld.index) prob(g.id, cat[1] + ' tie break');
      }
    });
  });
  // comparison bars
  sum.compare.forEach(function (r) {
    if (r.kind === 'pct') r.values.forEach(function (v) { if (v.value != null && Math.abs(v.bar * 100 - v.value) > 1e-9) prob(g.id, r.key + ' pct bar'); });
    else {
      var m = Math.max(r.values[0].value, r.values[1].value);
      r.values.forEach(function (v) { if (m && Math.abs(v.bar - v.value / m) > 1e-9) prob(g.id, r.key + ' bar scale'); });
    }
  });
  // discipline
  var tf = 0, ej = 0;
  box.forEach(function (s) { s.lines.forEach(function (l) { tf += l.tf || 0; if (l.tf >= 2) ej++; }); tf += s.totals.coachTech || 0; if (s.totals.coachTech >= 2) ej++; });
  var excessive = st.events.filter(function (e) { return e.t === 'foul' && e.k === 'excessive timeout'; }).length;
  if (sum.info.technicals !== tf + excessive) prob(g.id, 'technicals ' + sum.info.technicals + ' vs box ' + tf + ' + ' + excessive);
  if (sum.info.ejections !== ej) prob(g.id, 'ejections ' + sum.info.ejections + ' vs box ' + ej);
  var fo = st.events.filter(function (e) { return e.t === 'foulOut'; }).length, fl = st.events.filter(function (e) { return e.t === 'foul' && e.k === 'flagrant 1'; }).length;
  if (sum.info.flagrants !== fl) prob(g.id, 'flagrants');
  var kinds = function (k) { return sum.notable.filter(function (n) { return n.kind === k; }); };
  if (kinds('discipline').length !== sum.info.technicals + sum.info.flagrants + sum.info.ejections + fo) prob(g.id, 'notable count');
  if (sum.notable.some(function (n, i) { return i && n.seq < sum.notable[i - 1].seq; })) prob(g.id, 'notables out of game order');
  // injuries
  var inj = st.events.filter(function (e) { return e.t === 'injury'; });
  if (!eq(kinds('injury').map(function (n) { return n.seq; }), inj.map(function (e) { return e.s; }))) prob(g.id, 'injury notables');
  kinds('injury').forEach(function (n) { if (!/ leaves the game with .+\.$/.test(n.text) || / an injury\.$/.test(n.text)) prob(g.id, 'injury text ' + n.text); });
  c.injury += inj.length;
  // clutch scoring, from the raw scores
  var W = S.CLUTCH.window, pa = 0, ph = 0, want = [];
  st.events.forEach(function (e) {
    if (typeof e.a !== 'number' || (e.a === pa && e.h === ph)) return;
    if (e.p >= reg && e.c <= W && (e.t === 'shot' || e.t === 'ft') && e.r === 1) {
      var b = e.tm === 0 ? pa - ph : ph - pa, a = e.tm === 0 ? e.a - e.h : e.h - e.a;
      if (b <= 0 && a > 0) want.push(e.s + ':go'); else if (b < 0 && a === 0) want.push(e.s + ':tie');
    }
    pa = e.a; ph = e.h;
  });
  var scoring = kinds('clutch').filter(function (n) { return !/^Clutch /.test(n.type); });
  if (!eq(scoring.map(function (n) { return n.seq + ':' + (n.type === 'Game-tying' ? 'tie' : 'go'); }), want)) prob(g.id, 'clutch scoring ' + JSON.stringify(scoring.map(function (n) { return n.seq + n.type; })) + ' vs ' + want);
  var gws = scoring.filter(function (n) { return n.type === 'Game-winner'; });
  // the play after which the winner never trailed or was tied
  var w = st.score[0] > st.score[1] ? 0 : 1, lastNotAhead = -1;
  st.events.forEach(function (e, i) { if (typeof e.a === 'number' && (w === 0 ? e.a <= e.h : e.h <= e.a)) lastNotAhead = i; });
  var decider = st.events[lastNotAhead + 1];
  var expectGW = decider && want.indexOf(decider.s + ':go') >= 0 && decider.tm === w;
  if (gws.length !== (expectGW ? 1 : 0) || (expectGW && (gws[0].seq !== decider.s || gws[0].team !== w || !/game-winning/.test(gws[0].text)))) prob(g.id, 'game-winner ' + JSON.stringify(gws) + ' expected ' + (expectGW ? decider.s : 'none'));
  c.clutch += scoring.length; c.winners += gws.length;
  kinds('clutch').filter(function (n) { return /^Clutch /.test(n.type); }).forEach(function (n) {
    var e = st.events.filter(function (x) { return x.s === n.seq; })[0], i = st.events.indexOf(e), prev = null;
    for (var k = i - 1; k >= 0 && !prev; k--) if (typeof st.events[k].a === 'number') prev = st.events[k];
    var m = prev ? Math.abs(prev.a - prev.h) : 0;
    if (!e || (e.t !== 'block' && e.t !== 'steal') || e.p < reg || e.c > S.CLUTCH.stopWindow || m > S.CLUTCH.stopMargin || e.tm !== n.team) prob(g.id, 'clutch stop ' + JSON.stringify(n));
    c.stops++;
  });
  c.tech += sum.info.technicals; c.flag += fl; c.eject += ej; c.foulOut += fo;
  sum.notable.forEach(function (n) {
    if (!/^(Q\d|\d*OT)$/.test(n.label) || !/^\d+(:\d\d|\.\d)$/.test(n.clock) || !n.text) prob(g.id, 'notable ' + JSON.stringify(n));
    if (!samples[n.type]) samples[n.type] = n.label + ' · ' + n.clock + ' — ' + n.text;
  });
  // live: a few playback positions
  [0, 1, Math.floor(st.events.length / 3), Math.floor(st.events.length * 0.77), st.events.length - 1].forEach(function (k) {
    var part = S.build({ events: st.events, upto: k, box: box, regPeriods: reg, version: st.v, name: names, abbr: abbr });
    var lastE = st.events[k - 1], score = lastE ? [lastE.a, lastE.h] : [0, 0];
    [0, 1].forEach(function (t) {
      if (part.periods[t].reduce(function (a, v) { return a + (v || 0); }, 0) !== score[t]) prob(g.id, 'live periods at ' + k);
    });
    var shown = st.events.slice(0, k);
    var future = part.notable.filter(function (n) { return !shown.some(function (e) { return e.s === n.seq; }); });
    if (future.length) prob(g.id, 'live shows a future event at ' + k);
    var started = lastE ? lastE.p : 0;
    part.periods[0].forEach(function (v, i) { if ((i < started) !== (v !== null)) prob(g.id, 'live dash for period ' + (i + 1) + ' at ' + k); });
    c.live++;
  });
  // stored record = same summary (Simulate vs Watch Live; history from the Schedule)
  var rec = JSON.parse(JSON.stringify(L.pack(st)));
  var rbox = L.box(rec), rev = L.events(rec);
  if (!rev) prob(g.id, 'record replay failed');
  else {
    var fromRec = S.build({ events: rev, box: rbox, regPeriods: rec.rules.periods, version: rec.v, name: names, abbr: abbr });
    if (!eq(strip(fromRec), strip(sum))) prob(g.id, 'record summary differs from the live one');
  }
  var boxOnly = S.build({ events: null, box: rbox, regPeriods: rec.rules.periods, version: rec.v, extra: rec.extra });
  if (!eq(boxOnly.periods, sum.periods) || !eq(boxOnly.score, sum.score) || boxOnly.info.leadChanges !== sum.info.leadChanges ||
    boxOnly.info.ties !== sum.info.ties || !eq(boxOnly.info.largest, sum.info.largest) || boxOnly.info.ot !== sum.info.ot ||
    boxOnly.info.ejections !== sum.info.ejections || boxOnly.info.flagrants !== null) prob(g.id, 'box-only summary');
});

// no stats yet: no leaders, dashes, zeros
var st0 = E.create(save, games[0]);
var empty = S.build({ events: st0.events, box: E.box(st0), regPeriods: st0.rules.periods, version: st0.v });
if (empty.periods[0].some(function (v) { return v !== null; }) || S.CATS.some(function (c2) { return empty.leaders[c2[0]][0] || empty.leaders[c2[0]][1]; }) ||
  empty.info.leadChanges !== 0 || empty.info.ties !== 0 || empty.notable.length) problems.push('pregame summary isn’t empty');

console.log('Games: ' + c.games + ' (' + c.ot + ' with overtime) · live positions checked: ' + c.live);
console.log('Technicals ' + c.tech + ' · flagrants ' + c.flag + ' · ejections ' + c.eject + ' · foul-outs ' + c.foulOut);
console.log('Injuries ' + c.injury + ' · clutch go-ahead / tying plays ' + c.clutch + ' · game-winners ' + c.winners + ' · clutch stops ' + c.stops);
if (!c.injury || !c.clutch || !c.winners || !c.stops) problems.push('no injuries / clutch plays / game-winners / stops across ' + c.games + ' games: nothing was checked');
Object.keys(samples).forEach(function (k) { console.log('  ' + k + ': ' + (typeof samples[k] === 'string' ? samples[k] : JSON.stringify(samples[k]))); });
if (problems.length) { console.log('Summary checks: ' + problems.length + ' problem(s)'); problems.slice(0, 30).forEach(function (p) { console.log('  ' + p); }); process.exit(1); }
console.log('Summary checks: all passed');
