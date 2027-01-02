#!/usr/bin/env node
/* Dev tool: the end-of-period clock, the 2-for-1 (engine version 27, scripts/two-for-one.js).
     A  the rules: the hunt window (28–40 s, a shot clock of 20+, not protecting a 4+ lead in the 4th or
        overtime, a trip that can get a shot off by 27 s), the release (28–31 s, never under 27), the
        defense's denial, the milk (the game clock at most 5.5 s over the shot clock; not trailing by 4+
        late, not on a fast break; 1.0–2.5 s left on the shot clock), the last trip's look by clock and
        court (pull-up · catch-and-shoot · tip under 0.3 s, the Trent Tucker rule · heave · no shot), the
        ball's flight on a late make
     B  in games: every hunt starts inside the window and its shot goes up with 27–31 s left; an aborted
        hunt never forces a shot before 27 s; every milk starts inside its window and shoots with 1–3 s on
        the shot clock; each last-trip look starts at its clock and is the right shot (a catch-and-shoot
        make is assisted); under 0.3 s only a tip or a lob is ever shot; a backcourt inbound under 0.3 s
        ends the period; the hunter gets the last trip most of the time, with a few seconds; an offensive
        rebound on the opponent's trip takes that away; a late make's flight runs off the clock (a timeout on that stoppage is stamped after it)
     C  replay: version 26 games have no clock rows and no flight on a late make; instant and step-by-step
        agree at version 27
     D  league totals: the same games at version 26 and 27
     node tools/validate-two-for-one.js [games=800]   (~1 min) */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var TF = require('../scripts/two-for-one.js');

var N = Number(process.argv[2]) || 800, t0 = Date.now();
var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function seq(vals) { var i = 0; return function () { return vals[i++ % vals.length]; }; }

/* --- A ------------------------------------------------------------------------------------- */
console.log('A) the rules');
var W = function (o) { return TF.window(Object.assign({ clock: 35, shotClock: 24, period: 2, periods: 4, lead: 0, bring: 4 }, o)); };
ok(W({}) === 31 && W({ clock: 40 }) === 31 && W({ clock: 32, bring: 2.5 }) === 29.5 && W({ clock: 28.5, bring: 1.5 }) === 27, 'the window: 28–40 s left, the release no later than 31 s or what the trip allows');
ok(W({ clock: 40.1 }) == null && W({ clock: 27.9 }) == null && W({ shotClock: 19 }) == null && W({ clock: 30, bring: 4 }) == null, '…off over 40 s, under 28 s, a shot clock under 20, or a trip that can’t shoot by 27 s');
ok(W({ period: 4, lead: 4 }) == null && W({ period: 5, lead: 6 }) == null && W({ period: 4, lead: 3 }) === 31 && W({ period: 2, lead: 10 }) === 31 && W({ period: 4, lead: -8 }) === 31, 'protecting a 4+ lead in the 4th or overtime burns clock instead; earlier periods and trailing teams still hunt');
var rels = [], H = function (o, r) { return TF.hunt(Object.assign({ clock: 35, shotClock: 24, period: 2, periods: 4, lead: 0, bring: 4, clutch: 50 }, o), r); };
for (var i = 0; i < 400; i++) { var rr = H({ clock: 28 + (i % 13) }, seq([0.1, (i % 17) / 17])); if (rr != null) rels.push(rr); }
ok(rels.length > 200 && rels.every(function (x) { return x >= 27 && x <= 31; }), 'the release: 28–31 s left (27 s at the latest), ' + rels.length + ' sampled');
ok(H({}, seq([0.99])) == null && H({ clutch: 100 }, seq([0.9])) != null && H({ clutch: 0 }, seq([0.7])) == null, 'a coach doesn’t always hunt it; a clutch coach more often');
ok(TF.deny({ pressure: 85, handle: 55 }) > TF.deny({ pressure: 50, handle: 62 }) && TF.deny({ pressure: 50, handle: 62 }) > TF.deny({ pressure: 30, handle: 85 }) && TF.deny({ pressure: 100, handle: 20 }) <= 0.35, 'the defense takes the early shot away more against pressure and a weak handle (at most 35%)');
ok(TF.stillOn(27) && !TF.stillOn(26.9), 'a denial that pushes the release under 27 s ends the 2-for-1');
var M = function (o, r) { return TF.milk(Object.assign({ clock: 27, shotClock: 24, period: 2, periods: 4, lead: 0, transition: false, clutch: 50 }, o), r || seq([0.1, 0.5])); };
var mv = M({});
ok(mv >= 1 && mv <= 2.5 && M({ clock: 29.5 }) != null && M({ clock: 29.6 }) == null && M({ clock: 24 }) == null, 'milk: the game clock 0–5.5 s over the shot clock, leave 1.0–2.5 s on it');
ok(M({ transition: true }) == null && M({ period: 4, lead: -4 }) == null && M({ period: 4, lead: -3 }) != null && M({ period: 2, lead: -10 }) != null, '…not on a fast break, not trailing by 4+ late (they need possessions)');
ok(M({ shotClock: 14, clock: 18 }) != null, 'after an offensive rebound (shot clock 14) the offense holds for the last shot itself');
var L = function (c, f) { return TF.last({ clock: c, shotClock: 24, front: f }); };
ok(L(5) === 'pullup' && L(3.5) === 'pullup' && L(5, true) === null && L(5.6) === null && L(5, false) === 'pullup', 'last trip 3.5–5.5 s: backcourt → fast dribble into a pull-up; frontcourt → an ordinary hold');
ok(L(3.4, true) === 'catch' && L(1, true) === 'catch' && L(3, false) === 'pullup' && L(2.4, false) === 'heave', '1.0–3.4 s: frontcourt → sideline catch-and-shoot; backcourt → the pull-up, under 2.5 s the heave');
ok(L(0.9, true) === 'catch' && L(0.3, true) === 'catch' && L(0.5, false) === 'heave', '0.3–0.9 s: frontcourt → catch-and-shoot only; backcourt → a catch-and-heave');
ok(L(0.29, true) === 'tip' && L(0.1, true) === 'tip' && L(0.2, false) === 'expire', 'under 0.3 s: a tip or lob only (the Trent Tucker rule); from the backcourt no legal shot');
ok(TF.last({ clock: 4, shotClock: 3, front: false }) === null, 'the last trip needs the shot clock off');
var fl = TF.flight(30, seq([0.5]));
ok(fl >= 0.6 && fl <= 1.6 && TF.flight(41, seq([0.5])) == null, 'a make in the last 40 s runs the ball’s flight (0.6–1.6 s)');

/* --- B ------------------------------------------------------------------------------------- */
console.log('B) in games');
var save = D.createDynasty({ leagueName: 'Clock League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: process.env.TF_SEED || 'clock' }, F);   // seeded (TF_SEED to try others)
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var bad = {}, c = { k: {}, huntShots: 0, back: [], got: 0, gotOrb: 0, orb: 0, flight: 0, tip: 0 };
function flag(k, m) { bad[k] = bad[k] || []; if (bad[k].length < 3) bad[k].push(m); else bad[k].n = (bad[k].n || 3) + 1; }
var SHOT = { shot: 1, shotFouled: 1 };
var snaps = [];
games.forEach(function (g) {
  var st = E.create(save, g); E.run(st, 'end'); snaps.push(st.snapshot);
  var ev = st.events, startC = {};
  // a possession starts when the one before it ended (its first commentary row is spread over the trip's real time)
  ev.forEach(function (e, j) { if (e.pos != null && startC[e.p + ':' + e.pos] == null) startC[e.p + ':' + e.pos] = j && ev[j - 1].p === e.p ? ev[j - 1].c : e.c; });
  ev.forEach(function (e, j) {
    var id = g.id + ' #' + e.s;
    // Trent Tucker: a possession that starts under 0.3 s shoots only a tip or a lob
    if (e.t === 'shot' && startC[e.p + ':' + e.pos] <= 2 && !/tip shot|alley-oop|putback/.test(e.st)) flag('a catch-and-shoot under 0.3 s (Trent Tucker)', id + ' ' + e.st);
    // a late make's flight
    if (e.t === 'shot' && e.r && e.k !== 'and-one' && e.c <= 399 && e.c >= 20) {
      // a timeout called on the stoppage is stamped when the ball went through (the next trip's rows are spread over its time)
      var nx = null; for (var q = j + 1; q < ev.length; q++) if (ev[q].t !== 'sub') { nx = ev[q]; break; }
      if (nx && nx.t === 'timeout' && nx.p === e.p) { c.flight++; if (nx.c > e.c - 5) flag('a late make with no flight off the clock', id + ' ' + e.c + '→' + nx.c); }
    }
    if (e.t !== 'clock') return;
    c.k[e.k] = (c.k[e.k] || 0) + 1;
    var rest = ev.slice(j + 1), same = rest.filter(function (x) { return x.pos === e.pos && x.p === e.p; });
    var shot = same.filter(function (x) { return SHOT[x.t] && x.tm === e.tm; })[0], broken = same.some(function (x) { return x.t === 'defl' || x.t === 'foul' || x.t === 'tov'; });
    var lead = e.tm === 0 ? e.a - e.h : e.h - e.a, secs = e.c / 10;
    if (e.k === 'hunt') {
      if (secs > 40 || secs < 28 || e.sc < 20 || (e.p >= 4 && lead >= 4)) flag('a hunt outside the window', id + ' c' + e.c + ' sc' + e.sc + ' lead ' + lead);
      if (shot && !broken) {
        c.huntShots++;
        if (shot.c < 269 || shot.c > 311) flag('a hunt shot outside 27–31 s', id + ' shot at ' + shot.c);
        // the payoff: the hunter's next trip this period, and how much time it has
        var later = rest.filter(function (x) { return x.p === e.p && x.pos != null && x.pos > e.pos; });
        var opp = later.filter(function (x) { return x.tm === 1 - e.tm && (SHOT[x.t] || x.t === 'tov' || x.t === 'clock'); })[0];
        var orb = later.some(function (x) { return x.t === 'reb' && x.k === 'offensive' && x.tm === 1 - e.tm && (!opp || x.pos === opp.pos); });
        var mine = later.filter(function (x) { return x.tm === e.tm && (SHOT[x.t] || x.t === 'tov' || x.t === 'clock') && (!opp || x.pos > opp.pos); })[0];
        if (orb) { c.orb++; if (mine) c.gotOrb++; }
        else if (mine) { c.got++; c.back.push(startC[e.p + ':' + mine.pos] / 10); }
      }
    }
    if (e.k === 'abort' && shot && !broken && shot.c > 270) flag('a forced shot after an aborted hunt', id + ' shot at ' + shot.c);
    if (e.k === 'milk') {
      var over = secs - e.sc;
      if (!(over > -0.6 && over <= 6) || (e.p >= 4 && lead <= -4)) flag('a milk outside its window', id + ' c' + e.c + ' sc' + e.sc + ' lead ' + lead);
      if (shot && !broken && shot.sc > 3) flag('a milked possession shooting early', id + ' sc ' + shot.sc);
    }
    if (e.k === 'pullup' && (e.c < 25 || e.c > 55 || (shot && !/pull-up/.test(shot.st)))) flag('a last-trip pull-up out of place', id + ' c' + e.c + ' ' + (shot && shot.st));
    if (e.k === 'catch' && (e.c < 3 || e.c > 35 || (shot && (!/catch-and-shoot/.test(shot.st) || (shot.t === 'shot' && shot.r && !shot.p2))))) flag('a last-trip catch-and-shoot out of place', id + ' c' + e.c + ' ' + (shot && shot.st));
    if (e.k === 'tip') { c.tip++; if (e.c > 3 || (shot && !/tip shot|alley-oop/.test(shot.st))) flag('a tip out of place', id + ' c' + e.c + ' ' + (shot && shot.st)); }
    if (e.k === 'expire') {
      var nxt = rest.filter(function (x) { return x.t !== 'sub'; })[0];
      if (e.c > 3 || !nxt || nxt.t !== 'periodEnd') flag('a backcourt inbound under 0.3 s that doesn’t end the period', id + ' c' + e.c + ' then ' + (nxt && nxt.t));
    }
  });
});
Object.keys(bad).forEach(function (k) { console.log('    ' + k + ': ' + bad[k].join(', ') + (bad[k].n ? ' (' + bad[k].n + ' in all)' : '')); });
var back = c.back.slice().sort(function (a, b) { return a - b; }), med = back.length ? back[back.length >> 1] : 0;
var got = c.got / Math.max(1, c.huntShots - c.orb), gotOrb = c.gotOrb / Math.max(1, c.orb);
console.log('    clock rows: ' + Object.keys(c.k).map(function (k) { return k + ' ' + c.k[k]; }).join(', ') + '; hunt shots ' + c.huntShots + ', the hunter got the last trip ' + (got * 100).toFixed(0) + '% (median ' + med.toFixed(1) + ' s left), after an opponent offensive rebound ' + (gotOrb * 100).toFixed(0) + '% (' + c.orb + ')');
ok(c.k.hunt > 300 && c.k.milk > 300 && c.k.abort > 10 && c.k.pullup > 100 && c.k.catch > 10 && c.k.expire > 5, 'a season’s worth of games has hunts, aborted hunts, milked possessions and every last-trip look');
['a hunt outside the window', 'a hunt shot outside 27–31 s', 'a forced shot after an aborted hunt', 'a milk outside its window', 'a milked possession shooting early',
  'a last-trip pull-up out of place', 'a last-trip catch-and-shoot out of place', 'a tip out of place', 'a backcourt inbound under 0.3 s that doesn’t end the period',
  'a catch-and-shoot under 0.3 s (Trent Tucker)', 'a late make with no flight off the clock'].forEach(function (k) { ok(!bad[k], 'no case of: ' + k); });
// the median sits near 6 s (5.7–6.1 across leagues at v35, 5.9 on main's v34), so the bar is 6.5: a last trip that short is still the point
ok(got > 0.5 && med >= 1.5 && med <= 6.5, 'the 2-for-1 pays: the hunter gets the last trip ' + (got * 100).toFixed(0) + '% of the time, with a median ' + med.toFixed(1) + ' s (1.5–6.5)');
ok(c.orb > 10 && gotOrb < got - 0.2, 'an offensive rebound on the opponent’s trip (shot clock 14) usually kills the last trip (' + (gotOrb * 100).toFixed(0) + '% vs ' + (got * 100).toFixed(0) + '%)');
ok(c.flight > 30, 'late makes followed by a timeout checked for flight: ' + c.flight);

/* --- C, D ---------------------------------------------------------------------------------- */
console.log('C) replay and D) league totals');
function play(v) {
  var T = { pts: 0, fga: 0, fta: 0, tov: 0 }, n = 0, rows = 0, flight = 0, late = 0;
  snaps.forEach(function (sn0) {
    var sn = JSON.parse(JSON.stringify(sn0)); sn.v = v; var st = E.restore(sn); E.run(st, 'end');
    E.box(st).forEach(function (s) { n++; Object.keys(T).forEach(function (k) { T[k] += s.totals[k]; }); });
    st.events.forEach(function (e, j) {
      if (e.t === 'clock') rows++;
      if (e.t === 'shot' && e.r && e.k !== 'and-one' && e.c <= 399 && e.c >= 20) { var nx = st.events[j + 1]; if (nx && nx.t === 'timeout' && nx.p === e.p) { late++; if (nx.c <= e.c - 5) flight++; } }
    });
  });
  Object.keys(T).forEach(function (k) { T[k] /= n; });
  return { T: T, rows: rows, flight: flight / Math.max(1, late) };
}
var a26 = play(26), a27 = play(27);
ok(a26.rows === 0 && a27.rows > 0, 'version 26 games have no clock rows');
ok(a26.flight === 0 && a27.flight > 0.95, 'the ball’s flight off the clock after a late make (a timeout on that stoppage): ' + (a26.flight * 100).toFixed(0) + '% at v26, ' + (a27.flight * 100).toFixed(0) + '% at v27');
var s1 = E.restore(JSON.parse(JSON.stringify(snaps[0]))); E.run(s1, 'end');
var s2 = E.restore(JSON.parse(JSON.stringify(snaps[0]))); while (!s2.done) { E.step(s2); s2 = JSON.parse(JSON.stringify(s2)); }
ok(JSON.stringify(s1.events) === JSON.stringify(s2.events), 'instant and step-by-step (saved and resumed) give the same game');
var TOL = { pts: 1.2, fga: 1.0, fta: 0.5, tov: 0.3 };
Object.keys(TOL).forEach(function (k) { ok(Math.abs(a27.T[k] - a26.T[k]) <= TOL[k], k + ' per team game: ' + a26.T[k].toFixed(2) + ' at v26, ' + a27.T[k].toFixed(2) + ' at v27 (within ' + TOL[k] + ')'); });

console.log((fails ? fails + ' of ' + total + ' check(s) FAILED' : 'All ' + total + ' end-of-period checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exitCode = fails ? 1 : 0;
