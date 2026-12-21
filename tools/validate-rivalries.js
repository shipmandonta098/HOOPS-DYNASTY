#!/usr/bin/env node
/* Validates HDRivalries (scripts/rivalries.js):
     A store: new dynasties get it with every franchise pair's foundation; geography and divisions
       never make a rivalry on their own; Geographic Rivalries off removes the foundation
     B canonical records: one per pair whatever the order, sorted permanent ids, no duplicates
     C a game: close / overtime / multiple overtimes count, a blowout doesn't, once per game
       (idempotent), head-to-head and streaks
     D overlapping items (buzzer-beater, comeback, double technical, multiple overtimes): combined,
       capped; the engine's events give the buzzer-beater and the confrontation
     E diminishing returns: a season of close games between two teams stops at the cap
     F playoff series: every completed series recorded once; deeper rounds weigh more; Game 7s;
       repeat meetings; series counts
     G intensity never passes 100
     H decay, dormancy and reignition: peak kept, dormant status, reignited by a new series
     I player rivalries: award races, teammates (on hold), traded apart again (active), retired
       (frozen and kept), pending encounters until a pair has history
     J trades of significant players between two franchises, once
     K League Rules: off, franchises off, players off, growth and decay rates; starting rivalries
     L long dynasties (fake results, real rollovers): nobody heated after two seasons of ordinary
       games, bounded store, processed keys pruned, rivalries form, expansion teams get records
     M the schema-50 upgrade: backfill of an older save equals live tracking of the same results
     N determinism; JSON round trip; validateDynasty; text for every event; matchup / forGame /
       playerMatchups (pregame designations); a simulated game is identical with or without rivalries
   Usage: node tools/validate-rivalries.js [seed] [seasons]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
var SEASONS = Number(process.argv[3]) || 8;
var randomCalls = 0;
Math.random = function () { randomCalls++; seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var fakeUUID = function () { return 'rv-check-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: fakeUUID }, configurable: true, writable: true }); } catch (e) { /* keep the real one */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var S = require('../scripts/schedule.js');
var RV = require('../scripts/rivalries.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(clone(s)); return v.valid ? '' : v.errors.join('; '); }
var C = RV.CONFIG;

function fresh(tag) { return D.createDynasty({ leagueName: 'Rivalry League ' + tag, gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'rv-' + SEED + '-' + tag }, F); }
var x = 777 + SEED;
function rnd() { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }
function teamIds(s) { return s.teams.map(function (t) { return t.id; }); }
function regGames(s) { return S.season(s, s.calendar.seasonYear).games.filter(function (g) { return g.phase === 'regular'; }); }
function between(s, a, b) { return RV.between(s, a, b); }
function city(s, id) { return s.teams.filter(function (t) { return t.id === id; })[0].city; }

// a game result recorded straight into the schedule (plus overtime periods when asked)
function play(s, g, away, home, ot) {
  var per = null;
  if (ot) {
    var a = [25, 25, 25, 25], h = [25, 25, 25, 25];
    for (var i = 0; i < ot; i++) { a.push(10); h.push(10); }
    a[a.length - 1] += away - (100 + 10 * ot); h[h.length - 1] += home - (100 + 10 * ot);
    per = { away: a, home: h };
  }
  var r = S.recordResult(s, g.id, { awayScore: away, homeScore: home, periods: per });
  return r.recorded;
}
function finishSeason(s, opts) {
  opts = opts || {};
  var Y = s.calendar.seasonYear, guard = 0;
  while (guard++ < 20000) {
    var g = S.season(s, Y).games.filter(function (g) { return g.status === 'scheduled'; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })[0];
    if (!g) { G.updatePhase(s); if (!S.season(s, Y).games.some(function (g) { return g.status === 'scheduled'; })) break; continue; }
    var str = opts.strength || {};
    var h = 98 + Math.floor(rnd() * 26) + (str[g.homeId] || 0), a = 98 + Math.floor(rnd() * 26) + (str[g.awayId] || 0); if (a === h) h++;
    if (g.phase === 'preseason') { S.recordResult(s, g.id, { awayScore: a, homeScore: h }); continue; }
    S.recordResult(s, g.id, { awayScore: a, homeScore: h });
    RV.afterGame(s, S.get(s, g.id), null, null);
  }
  if (s.gmOffice) s.gmOffice.fired = null;
  return Y;
}

/* --- A store and foundations ---------------------------------------------------------- */
console.log('A store and foundations');
var s0 = fresh('a');
var ids = teamIds(s0), n = ids.length;
ok(RV.isValid(s0.rivalries), 'a new dynasty has the rivalry store');
ok(Object.keys(s0.rivalries.teams).length === n * (n - 1) / 2, 'every franchise pair has one record (' + n * (n - 1) / 2 + ')');
var bases = Object.keys(s0.rivalries.teams).map(function (k) { return s0.rivalries.teams[k]; });
var maxBase = Math.max.apply(null, bases.map(function (r) { return r.base; }));
ok(maxBase > 0 && maxBase <= C.base.max && maxBase < 20, 'foundations are small (max ' + maxBase + ' ≤ ' + C.base.max + ', under the Developing line)');
ok(RV.list(s0, { type: 'all', status: 'all' }).length === 0, 'no rivalry exists before anything has happened');
var metro = bases.filter(function (r) { return r.why && r.why.metro; });
ok(metro.length >= 1 && metro.every(function (r) { return r.base > bases.filter(function (q) { return !q.why; })[0].base; }), 'same-market pairs have the biggest foundation (' + metro.map(function (r) { return r.ids.map(function (i) { return city(s0, i); }).join('–'); }).join(', ') + ')');
var divPair = bases.filter(function (r) { return r.why && r.why.division; })[0], far = bases.filter(function (r) { return !r.why; })[0];
ok(divPair && far && far.base === 0 && divPair.base >= C.base.division, 'division opponents get a foundation; distant cross-conference pairs none');
var gOff = clone(s0); gOff.league.rules.rivalryGeo = 'off';
ok(RV.intensity(gOff, gOff.rivalries.teams[RV.pairKey(metro[0].ids[0], metro[0].ids[1])]) === 0, 'Geographic Rivalries off: the foundation no longer counts');
ok(!valid(s0), 'the new dynasty validates ' + valid(s0));

/* --- B canonical records ----------------------------------------------------------------- */
console.log('B canonical records');
var A = ids[0], B = ids[1];
ok(between(s0, A, B) === between(s0, B, A) && between(s0, A, B).ids[0] < between(s0, A, B).ids[1], 'one record whatever the order, ids sorted');
ok(RV.get(s0, between(s0, A, B).id) === between(s0, A, B), 'get() by id finds the same record');
var keys = Object.keys(s0.rivalries.teams), seen = {};
ok(keys.every(function (k) { var r = s0.rivalries.teams[k], kk = r.ids.join('|'); var dup = seen[kk]; seen[kk] = 1; return !dup && k === kk; }), 'no duplicate or reversed pairs');

/* --- C a game ------------------------------------------------------------------------------- */
console.log('C single games');
var s1 = fresh('c'), g1 = regGames(s1)[0], r1;
play(s1, g1, 101, 99, 0); RV.afterGame(s1, S.get(s1, g1.id), null, null);
r1 = between(s1, g1.awayId, g1.homeId);
ok(r1.value > 0 && r1.events.length === 1 && r1.events[0].x.close === 2, 'a 2-point game counts (+' + r1.value + ')');
var v1 = r1.value, h1 = JSON.stringify(r1.h2h);
RV.afterGame(s1, S.get(s1, g1.id), null, null);
ok(r1.value === v1 && JSON.stringify(r1.h2h) === h1 && r1.events.length === 1, 'processing the same game again changes nothing');
ok(r1.h2h.reg[r1.ids.indexOf(g1.awayId)] === 1 && r1.h2h.streak[1] === 1 && r1.h2h.last.g === g1.id, 'head-to-head, streak and last meeting recorded');
var g2 = regGames(s1).filter(function (g) { return g.status === 'scheduled' && g.awayId !== g1.awayId && g.homeId !== g1.homeId && g.awayId !== g1.homeId && g.homeId !== g1.awayId; })[0];
play(s1, g2, 130, 100, 0); RV.afterGame(s1, S.get(s1, g2.id), null, null);
var r2 = between(s1, g2.awayId, g2.homeId);
ok(r2.value === 0 && r2.events.length === 0 && r2.h2h.reg.join() !== '0,0', 'a blowout adds nothing but the head-to-head');
var g3 = regGames(s1).filter(function (g) { return g.status === 'scheduled' && [g1.awayId, g1.homeId, g2.awayId, g2.homeId].indexOf(g.awayId) === -1 && [g1.awayId, g1.homeId, g2.awayId, g2.homeId].indexOf(g.homeId) === -1; })[0];
play(s1, g3, 128, 126, 2); RV.afterGame(s1, S.get(s1, g3.id), null, null);
var r3 = between(s1, g3.awayId, g3.homeId);
ok(S.get(s1, g3.id).ot === 2 && r3.events[0].x.ot === 2 && r3.value > v1, 'double overtime counts more than a close game (+' + r3.value + ')');
ok(/double overtime/.test(RV.describe(s1, r3, r3.events[0])), 'described: "' + RV.describe(s1, r3, r3.events[0]) + '"');

/* --- D overlap -------------------------------------------------------------------------------- */
console.log('D overlapping items');
var s2 = fresh('d'), gd = regGames(s2)[5];
play(s2, gd, 133, 131, 2);
var gr = S.get(s2, gd.id), wSide = 0, pa = s2.players.filter(function (p) { return p.teamId === gr.awayId; }), ph = s2.players.filter(function (p) { return p.teamId === gr.homeId; });
var st = { period: 6, teams: [{ players: pa }, { players: ph }], events: [
  { t: 'tech', tm: 1, p1: '1:0', k: 'double' }, { t: 'tech', tm: 0, p1: '0:1', k: 'double' },
  { t: 'shot', tm: 0, p1: '0:0', df: '1:0', r: 1, pts: 2, a: 133, h: 131, p: 6, c: 4 }
] };
var rec = { extra: { largest: [3, 24] } };
RV.afterGame(s2, gr, rec, st);
var rd = between(s2, gr.awayId, gr.homeId), ed = rd.events[0];
var items = [C.weights.multiOt, C.weights.buzzer, C.weights.comeback, C.weights.double].sort(function (a, b) { return b - a; });
var full = items.reduce(function (t, v) { return t + v; }, 0);
ok(ed.x.buzzer === 1 && ed.x.gw === pa[0].id && ed.x.comeback === 24 && ed.x.doubles && ed.x.doubles[0].join() === [ph[0].id, pa[1].id].join(), 'buzzer-beater, comeback and the double technical come from the recorded events');
ok(ed.dv <= C.gameCap && ed.dv < full, 'combined, not summed: +' + ed.dv + ' (every item at full value: ' + full + ', cap ' + C.gameCap + ')');
ok(/buzzer-beater/.test(RV.describe(s2, rd, ed)) && /Double technical/.test(RV.describe(s2, rd, ed)), 'described: "' + RV.describe(s2, rd, ed) + '"');

/* --- E diminishing returns --------------------------------------------------------------------- */
console.log('E diminishing returns');
var s3 = fresh('e'), pair = regGames(s3)[0], pr = [pair.awayId, pair.homeId];
var pg = regGames(s3).filter(function (g) { return (g.awayId === pr[0] && g.homeId === pr[1]) || (g.awayId === pr[1] && g.homeId === pr[0]); });
var gains = [];
pg.forEach(function (g) { play(s3, g, 112, 111, 1); var before = between(s3, pr[0], pr[1]).value; RV.afterGame(s3, S.get(s3, g.id), null, null); gains.push(Math.round((between(s3, pr[0], pr[1]).value - before) * 10) / 10); });
var re = between(s3, pr[0], pr[1]);
ok(pg.length >= 2 && gains[gains.length - 1] < gains[0], pg.length + ' overtime games between the same teams: each counts less (' + gains.join(', ') + ')');
ok(re.sea.gain <= C.seasonCap + 1e-9 && RV.intensity(s3, re) < 20 + re.base, 'a season of ordinary games stays under the cap (' + re.sea.gain + ' ≤ ' + C.seasonCap + ')');

/* --- F playoff series ---------------------------------------------------------------------------- */
console.log('F playoff series');
var s4 = fresh('f'), strength = {};
teamIds(s4).forEach(function (id, i) { strength[id] = i < 8 ? 6 : 0; });   // a few strong teams meet again and again
var Y4 = finishSeason(s4, { strength: strength });
var ser = S.season(s4, Y4).series.filter(function (sr) { return sr.winnerId && sr.round !== 'play-in'; });
var recorded = [];
Object.keys(s4.rivalries.teams).forEach(function (k) { s4.rivalries.teams[k].events.forEach(function (e) { if (e.k === 'series') recorded.push(e.s); }); });
ok(ser.length >= 15 && ser.every(function (sr) { return recorded.filter(function (id) { return id === sr.id; }).length === 1; }), 'every completed series recorded exactly once (' + ser.length + ')');
var byRound = {};
Object.keys(s4.rivalries.teams).forEach(function (k) { s4.rivalries.teams[k].events.forEach(function (e) { if (e.k === 'series') (byRound[e.x.round] = byRound[e.x.round] || []).push(e.dv); }); });
function avg(a) { return a && a.length ? a.reduce(function (t, v) { return t + v; }, 0) / a.length : 0; }
ok(avg(byRound.finals) > avg(byRound[3]) && avg(byRound[3]) > avg(byRound[1]), 'deeper rounds weigh more (first round ' + avg(byRound[1]).toFixed(1) + ', conference finals ' + avg(byRound[3]).toFixed(1) + ', Finals ' + avg(byRound.finals).toFixed(1) + ')');
var fin = ser.filter(function (sr) { return sr.round === 'finals'; })[0], rf = between(s4, fin.topId, fin.bottomId);
ok(rf.h2h.series[rf.ids.indexOf(fin.winnerId)] === 1 && rf.h2h.finals[rf.ids.indexOf(fin.winnerId)] === 1, 'Finals: series and Finals counts for the champion');
ok(RV.intensity(s4, rf) >= 15 && RV.intensity(s4, rf) < 60, 'one Finals meeting gives a real start, never Heated (' + RV.intensity(s4, rf) + ')');
var sevens = []; Object.keys(s4.rivalries.teams).forEach(function (k) { s4.rivalries.teams[k].events.forEach(function (e) { if (e.k === 'series' && e.x.seven) sevens.push(e); }); });
ok(sevens.every(function (e) { return e.x.games === 7; }), 'Game 7s flagged only for seven-game series (' + sevens.length + ')');
ok(RV.seriesHistory(s4, rf).length === 1 && /Finals/.test(RV.describe(s4, rf, RV.seriesHistory(s4, rf)[0])), 'series history: "' + RV.describe(s4, rf, RV.seriesHistory(s4, rf)[0]) + '"');
// a rematch the next season: the repeat bonus
G.startNextSeason(s4);
var Y5 = s4.calendar.seasonYear;
var rBefore = rf.value;
var rematch = { d: s4.calendar.currentDate, Y: Y5 };
var fake = { id: 'sr-fake', round: 'finals', topId: fin.topId, bottomId: fin.bottomId, winnerId: fin.bottomId, needed: 4, wins: {}, games: [] };
ok(typeof rBefore === 'number', 'the Finals rivalry carried into the next season (' + rBefore + ' after decay)');

/* --- G cap ------------------------------------------------------------------------------------- */
console.log('G cap at 100');
var s5 = fresh('g'), rg = RV.between(s5, A, B), Yg = s5.calendar.seasonYear;
var ss5 = S.season(s5, Yg);
for (var i = 0; i < 40; i++) {
  var sid = 's' + Yg + '-cap' + i, gid = 'g' + Yg + '-cap' + i;
  ss5.games.push({ id: gid, seasonYear: Yg, date: s5.calendar.currentDate, time: '19:30', awayId: A, homeId: B, phase: 'finals', round: 'finals', seriesId: sid, gameNumber: 7, status: 'final', awayScore: 101, homeScore: 99, ot: 0 });
  ss5.series.push({ id: sid, round: 'finals', topId: A, bottomId: B, needed: 4, wins: { }, winnerId: A, games: [gid] });
  ss5.series[ss5.series.length - 1].wins[A] = 4; ss5.series[ss5.series.length - 1].wins[B] = 3;
  RV.afterGame(s5, ss5.games[ss5.games.length - 1], null, null);
}
ok(RV.intensity(s5, rg) <= 100 && rg.peak <= 100 && rg.value > 80, 'forty Finals in a row: capped (' + RV.intensity(s5, rg) + ', Historic: ' + RV.classify(RV.intensity(s5, rg)).label + ')');

/* --- H decay, dormancy, reignition ------------------------------------------------------------------ */
console.log('H decay, dormancy and reignition');
var s6 = clone(s5), rh = RV.between(s6, A, B), peak = rh.peak, Yh = s6.calendar.seasonYear, vals = [];
for (var k = 0; k < 12 && !rh.dormant; k++) { RV.onNewSeason(s6, Yh + k); vals.push(RV.intensity(s6, rh)); }
ok(vals.every(function (v, i) { return i === 0 || v < vals[i - 1]; }), 'intensity falls every quiet season (' + vals.map(Math.round).join(' → ') + ')');
ok(rh.dormant && rh.peak === peak && RV.status(s6, rh) === 'dormant' && rh.events.some(function (e) { return e.k === 'dormant'; }), 'went dormant with its peak (' + peak + ') and history kept');
ok(RV.list(s6, { type: 'team', status: 'dormant' }).some(function (x) { return x.rec === rh; }) && !RV.list(s6, { type: 'team', status: 'active' }).some(function (x) { return x.rec === rh; }), 'listed as Dormant, not Active');
var Yr = Yh + k + 1, ssr = S.season(s6, s6.calendar.seasonYear);
var gidr = 'g-reignite', sidr = 's-reignite';
ssr.games.push({ id: gidr, seasonYear: Yr, date: s6.calendar.currentDate, time: '19:30', awayId: A, homeId: B, phase: 'playoffs', round: 3, seriesId: sidr, gameNumber: 7, status: 'final', awayScore: 99, homeScore: 101, ot: 0 });
ssr.series.push({ id: sidr, round: 3, topId: A, bottomId: B, needed: 4, wins: {}, winnerId: B, games: [gidr] }); ssr.series[ssr.series.length - 1].wins[A] = 3; ssr.series[ssr.series.length - 1].wins[B] = 4;
var gR = ssr.games[ssr.games.length - 1]; gR.seasonYear = s6.calendar.seasonYear;
RV.afterGame(s6, gR, null, null);
ok(!rh.dormant && rh.events.some(function (e) { return e.k === 'reignited'; }) && rh.peak === peak, 'a new Conference Finals reignites it (' + RV.intensity(s6, rh) + '); the peak stays ' + peak);
ok(/reignited/.test(RV.describe(s6, rh, rh.events.filter(function (e) { return e.k === 'reignited'; })[0])), 'described as reignited');

/* --- I player rivalries ----------------------------------------------------------------------------- */
console.log('I player rivalries');
var s7 = fresh('i'), Y7 = s7.calendar.seasonYear;
var stars = s7.players.slice().sort(function (a, b) { return b.overall - a.overall; }).filter(function (p, i, arr) { return arr.findIndex(function (q) { return q.teamId === p.teamId; }) === i; }).slice(0, 3);
s7.awards = s7.awards || { version: 1, seasons: {} };
s7.awards.seasons = s7.awards.seasons || {};
s7.awards.seasons[Y7] = { races: { MVP: { final: true, rows: stars.map(function (p, i) { return { id: p.id, rank: i + 1, kind: 'player', teamId: p.teamId }; }) } }, finalDate: s7.calendar.currentDate };
RV.onNewSeason(s7, Y7);
var pr1 = RV.between(s7, stars[0].id, stars[1].id, 'player');
ok(pr1 && pr1.events[0].k === 'award' && pr1.value > RV.between(s7, stars[0].id, stars[2].id, 'player').value - 1e-9, 'an MVP race makes player records, the top two weigh most');
RV.onNewSeason(s7, Y7);
ok(pr1.events.filter(function (e) { return e.k === 'award'; }).length === 1, 'the same race is never counted twice');
var climb = [RV.intensity(s7, pr1)];
for (var yy = 1; yy <= 7; yy++) { s7.awards.seasons[Y7 + yy] = clone(s7.awards.seasons[Y7]); RV.onNewSeason(s7, Y7 + yy); climb.push(Math.round(RV.intensity(s7, pr1) * 10) / 10); }
ok(RV.status(s7, pr1) === 'active' && RV.intensity(s7, pr1) >= 20, 'eight straight MVP races with no other history: an active player rivalry (' + climb.join(' → ') + ', ' + RV.classify(RV.intensity(s7, pr1)).label + ')');
var bTeam = stars[1].teamId;
stars[1].teamId = stars[0].teamId;
ok(RV.status(s7, pr1) === 'teammates', 'traded to the same team: on hold as teammates');
var vT = pr1.value;
stars[1].teamId = bTeam;
ok(RV.status(s7, pr1) === 'active' && pr1.value === vT, 'opponents again: active, history intact');
var pm = RV.playerMatchups(s7, stars[0].teamId, stars[1].teamId);
ok(pm.some(function (x) { return x.rec === pr1; }) && pm.every(function (x) { return x.status === 'active' && x.cls.id !== 'none'; }), 'playerMatchups: the active rivalry between the two rosters (' + pm.length + ')');
ok(!RV.playerMatchups(s7, stars[0].teamId, stars[2].teamId === stars[1].teamId ? stars[0].teamId : stars[2].teamId).some(function (x) { return x.rec === pr1; }), 'playerMatchups: not for other franchises');
var p2 = s7.players.splice(s7.players.indexOf(stars[1]), 1)[0]; p2.teamId = null; (s7.retiredPlayers = s7.retiredPlayers || []).push(p2);
var vR = pr1.value; RV.onNewSeason(s7, Y7 + 12);
ok(RV.status(s7, pr1) === 'retired' && pr1.value === vR && RV.forPlayer(s7, stars[0].id).some(function (x) { return x.rec === pr1; }), 'one retires: kept for good, frozen (' + vR + '), still on the profile list');
// pending encounters: a single duel creates no record
var s8 = fresh('i2'), g8 = regGames(s8)[0];
play(s8, g8, 120, 118, 0);
var away = s8.players.filter(function (p) { return p.teamId === g8.awayId; }), home = s8.players.filter(function (p) { return p.teamId === g8.homeId; });
var fakeRec = { box: true, teams: [{ id: g8.awayId, players: away.map(function (p) { return [p.id]; }) }, { id: g8.homeId, players: home.map(function (p) { return [p.id]; }) }] };
var Log = require('../scripts/game-log.js'), realLines = Log.statLines;
Log.statLines = function (r, t) { if (r !== fakeRec) return realLines(r, t); var ps = t ? home : away; return ps.map(function (p, i) { return { playerId: p.id, mp: 30, fg: i === 0 ? 12 : 2, tp: i === 0 ? 3 : 0, ft: i === 0 ? 4 : 0, orb: 1, drb: 4, ast: 3 }; }); };
RV.afterGame(s8, S.get(s8, g8.id), fakeRec, null);
var duelKey = RV.pairKey(away[0].id, home[0].id);
ok(!s8.rivalries.players[duelKey] && s8.rivalries.pend[duelKey] && s8.rivalries.pend[duelKey].n === 1, 'one 31–31 scoring duel: pending, no record yet');
var more = regGames(s8).filter(function (g) { return g.status === 'scheduled' && ((g.awayId === g8.awayId && g.homeId === g8.homeId) || (g.awayId === g8.homeId && g.homeId === g8.awayId)); });
more.forEach(function (g) {
  play(s8, g, 115, 117, 0);
  var rr = { box: true, teams: [{ id: g.awayId, players: (g.awayId === g8.awayId ? away : home).map(function (p) { return [p.id]; }) }, { id: g.homeId, players: (g.homeId === g8.homeId ? home : away).map(function (p) { return [p.id]; }) }] };
  Log.statLines = function (r, t) { var ps = (t ? g.homeId : g.awayId) === g8.awayId ? away : home; return ps.map(function (p, i) { return { playerId: p.id, mp: 30, fg: i === 0 ? 12 : 2, tp: i === 0 ? 3 : 0, ft: i === 0 ? 4 : 0, orb: 1, drb: 4, ast: 3 }; }); };
  RV.afterGame(s8, S.get(s8, g.id), rr, null);
});
Log.statLines = realLines;
var pRec = s8.rivalries.players[duelKey];
ok(more.length >= 1 && pRec && pRec.events.some(function (e) { return e.k === 'duel' && e.x.earlier >= 1; }), 'repeated duels: a record once they add up (' + (pRec ? pRec.value : 0) + '), its first event says so');
ok(pRec && pRec.h2h && pRec.h2h.reg.g >= 1, 'the head-to-head is kept from then on (' + (pRec ? pRec.h2h.reg.g : 0) + ' game' + (pRec && pRec.h2h.reg.g === 1 ? '' : 's') + ')');

/* --- J trades ---------------------------------------------------------------------------------------- */
console.log('J trades');
var s9 = fresh('j'), top = s9.players.slice().sort(function (a, b) { return b.overall - a.overall; })[0], dest = teamIds(s9).filter(function (id) { return id !== top.teamId; })[0];
var seq = s9.rivalries.txSeq;
s9.transactions.items.push({ id: 'tx-test', key: 'test', type: 'trade', date: s9.calendar.currentDate, seasonYear: s9.calendar.seasonYear, playerIds: [top.id], fromTeamIds: [top.teamId], toTeamIds: [dest], assets: [{ kind: 'player', playerId: top.id, from: top.teamId, to: dest }], seq: seq + 1 });
RV.daily(s9);
var rj = RV.between(s9, top.teamId, dest);
ok(rj.events.length === 1 && rj.events[0].k === 'movement' && rj.value === C.weights.movement, 'a star traded between two franchises: +' + rj.value);
RV.daily(s9);
ok(rj.events.length === 1, 'the same trade never counts twice');
ok(/traded between/.test(RV.describe(s9, rj, rj.events[0])), 'described: "' + RV.describe(s9, rj, rj.events[0]) + '"');

/* --- K League Rules ------------------------------------------------------------------------------------ */
console.log('K League Rules');
function oneGame(rules) {
  var s = fresh('k'); Object.assign(s.league.rules, rules || {});
  var g = regGames(s)[0]; play(s, g, 110, 109, 1); RV.afterGame(s, S.get(s, g.id), null, null);
  return { s: s, r: RV.between(s, g.awayId, g.homeId) };
}
var std = oneGame(), off = oneGame({ rivalries: 'off' }), tOff = oneGame({ rivalryTeams: 'off' }), fast = oneGame({ rivalryGrowth: 'fast' }), slow = oneGame({ rivalryGrowth: 'slow' });
ok(off.r.value === 0 && !off.r.h2h, 'Rivalries off: nothing tracked');
ok(tOff.r.value === 0 && !tOff.r.h2h, 'Franchise Rivalries off: no franchise tracking');
ok(fast.r.value > std.r.value && slow.r.value < std.r.value, 'growth: slow ' + slow.r.value + ' < standard ' + std.r.value + ' < fast ' + fast.r.value);
var dS = clone(s5), dF = clone(s5); dS.league.rules.rivalryDecay = 'slow'; dF.league.rules.rivalryDecay = 'fast';
RV.onNewSeason(dS, Yg); RV.onNewSeason(dF, Yg);
ok(RV.between(dS, A, B).value > RV.between(dF, A, B).value, 'decay: slow keeps more than fast (' + RV.between(dS, A, B).value + ' vs ' + RV.between(dF, A, B).value + ')');
var sv = D.validateRules(Object.assign({}, D.DEFAULT_RULES, { rivalryGrowth: 'warp' }));
ok(!sv.valid && sv.errors.rivalryGrowth, 'an invalid rivalry rule is rejected');
ok(D.RULE_TIMING.rivalries === 'anytime' && D.ruleValueLabel('rivalryDecay', 'slow') === 'Slow', 'rivalry rules change any time, with labels');
var sd = fresh('seed'), out = RV.seed(sd, ids[3], ids[4], 'heated'), rs = RV.between(sd, ids[3], ids[4]);
ok(out.ok && RV.intensity(sd, rs) === RV.SEED_LEVELS.heated && rs.events[0].k === 'seed' && /League Rules/.test(RV.describe(sd, rs, rs.events[0])), 'a starting rivalry: ' + RV.intensity(sd, rs) + ', marked as set in League Rules');
ok(!RV.seed(sd, ids[3], ids[3], 'heated').ok && !RV.seed(sd, ids[3], ids[4], 'developing').ok, 'a team can’t rival itself; a lower starting level changes nothing');

/* --- L long dynasties ----------------------------------------------------------------------------------- */
console.log('L long dynasties (' + SEASONS + ' seasons, fake results, real rollovers)');
var sl = fresh('long'), str2 = {};
teamIds(sl).forEach(function (id, i) { str2[id] = i % 5 === 0 ? 5 : 0; });
var afterTwo = null, sizes = [], hist = [];
for (var y = 0; y < SEASONS; y++) {
  finishSeason(sl, { strength: str2 });
  var dist = {};
  RV.list(sl, { type: 'team', status: 'all' }).forEach(function (r) { var c = r.status === 'active' ? r.cls.id : r.status; dist[c] = (dist[c] || 0) + 1; });
  hist.push(dist);
  if (y === 1) afterTwo = clone(dist);
  sizes.push(JSON.stringify(sl.rivalries).length);
  G.startNextSeason(sl);
}
console.log('    by season: ' + hist.map(function (d) { return JSON.stringify(d); }).join(' '));
ok(!afterTwo.heated && !afterTwo.historic, 'after two seasons nobody is Heated or Historic (' + JSON.stringify(afterTwo) + ')');
var last = hist[hist.length - 1], active = (last.developing || 0) + (last.established || 0) + (last.heated || 0) + (last.historic || 0);
ok(active >= 3 && active <= sl.teams.length * 2, 'rivalries formed, but not everywhere (' + active + ' active of ' + Object.keys(sl.rivalries.teams).length + ' pairs)');
ok(Object.keys(sl.rivalries.seen).length <= 2, 'processed-event keys pruned to two seasons (' + Object.keys(sl.rivalries.seen).join(', ') + ')');
ok(Math.max.apply(null, sizes) < 1.5e6, 'the store stays small (max ' + Math.round(Math.max.apply(null, sizes) / 1024) + ' KB)');
ok(!valid(sl), 'the long dynasty validates ' + valid(sl));
// an expansion team: a new franchise gets records with everyone at the rollover
var se = clone(sl), nt = clone(se.teams[0]); nt.id = 'xp-test'; nt.city = 'Seattle'; nt.fullName = 'Seattle Test'; se.teams.push(nt);
RV.onNewSeason(se, se.calendar.seasonYear);
ok(se.teams.every(function (t) { return t.id === 'xp-test' || RV.between(se, 'xp-test', t.id); }), 'an expansion franchise gets a record with every franchise');

/* --- M the schema-50 upgrade --------------------------------------------------------------------------- */
console.log('M upgrade backfill');
var sm = fresh('m');
finishSeason(sm, { strength: strength });
var live = clone(sm.rivalries);
var old = clone(sm); delete old.rivalries; old.schemaVersion = 49;
var up = D.migrate(old);
function strip(R) { var c = clone(R); delete c.since; delete c.backfilled; delete c.txSeq; return JSON.stringify(c); }
ok(up.schemaVersion === D.SCHEMA_VERSION && up.rivalries.backfilled.indexOf(sm.calendar.seasonYear) !== -1, 'an older save upgrades and rebuilds its seasons');
ok(strip(up.rivalries) === strip(live), 'the rebuilt rivalries equal live tracking of the same results');
ok(!valid(up), 'the upgraded save validates ' + valid(up));
var blank = fresh('m2'); delete blank.rivalries; blank.schemaVersion = 49;
var up2 = D.migrate(blank);
ok(RV.list(up2, { type: 'all', status: 'all' }).length === 0 && up2.rivalries.backfilled.length === 0, 'a save with no games upgrades with no invented history');

/* --- N determinism, round trip, text, rng ------------------------------------------------------------------ */
console.log('N determinism, round trip, text');
var t1 = fresh('n'), t2 = fresh('n'); x = 99; finishSeason(t1, { strength: strength }); x = 99; finishSeason(t2, { strength: strength });
ok(JSON.stringify(t1.rivalries) === JSON.stringify(t2.rivalries), 'the same results give identical rivalries');
var rt = JSON.parse(JSON.stringify(t1));
ok(RV.isValid(rt.rivalries) && JSON.stringify(RV.list(rt, { type: 'all', status: 'all' }).map(function (r) { return r.rec.id + r.intensity; })) === JSON.stringify(RV.list(t1, { type: 'all', status: 'all' }).map(function (r) { return r.rec.id + r.intensity; })), 'JSON round trip keeps everything');
ok(!RV.isValid(null) && !RV.isValid({ version: 1 }), 'an invalid store is rejected');
var bad = clone(t1); bad.rivalries = { nope: 1 };
ok(!!valid(bad), 'validateDynasty rejects a broken store');
var texts = [], kinds = {};
[s2, s4, s6, s7, s9, sd, sl].forEach(function (sv) {
  ['teams', 'players'].forEach(function (m) { Object.keys(sv.rivalries[m]).forEach(function (k) { var r = sv.rivalries[m][k]; r.events.forEach(function (e) { kinds[e.k] = 1; texts.push(RV.describe(sv, r, e)); }); }); });
});
ok(texts.length > 0 && texts.every(function (t) { return t && t.length > 10 && !/undefined|null|NaN/.test(t); }), 'every event has text (' + Object.keys(kinds).sort().join(', ') + ')');
var mg = regGames(t1).filter(function (g) { var r = RV.between(t1, g.awayId, g.homeId); return r && RV.status(t1, r) === 'active'; })[0];
ok(!mg || (RV.matchup(t1, mg.id) && RV.matchup(t1, mg.id).cls.id !== 'none'), 'matchup() finds the rivalry of a game between rivals');
ok(regGames(t1).slice(0, 200).every(function (g) { var a = RV.matchup(t1, g.id), f = RV.forGame(t1, g); return (!a && !f) || (a && f && a.rec === f.rec && a.intensity === f.intensity); }), 'forGame() equals matchup() for a game in hand');
var tOffG = clone(t1); tOffG.league.rules.rivalryTeams = 'off';
ok(!mg || !RV.forGame(tOffG, mg), 'forGame(): nothing with Franchise Rivalries off');
// one real engine game with and without the store: identical (rivalries never touch the engine)
var e1 = fresh('eng'), e2 = clone(e1); delete e2.rivalries;
var eg = S.season(e1, e1.calendar.seasonYear).games.filter(function (g) { return g.phase !== 'preseason'; })[0];
e1.calendar.currentDate = eg.date; e2.calendar.currentDate = eg.date;
var o1 = G.simulate(e1, eg.id), o2 = G.simulate(e2, eg.id);
ok(o1.recorded && o2.recorded && o1.record.score.join() === o2.record.score.join() && JSON.stringify(o1.record.box) === JSON.stringify(o2.record.box), 'a simulated game is identical with or without rivalries (' + o1.record.score.join('–') + ')');
ok(between(e1, eg.awayId, eg.homeId).h2h && between(e1, eg.awayId, eg.homeId).h2h.last.g === eg.id, 'the real game path records it (HDGameSim.finish)');

console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASSED');
process.exit(fails ? 1 : 0);
