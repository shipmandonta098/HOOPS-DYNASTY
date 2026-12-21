#!/usr/bin/env node
/* Dev tool (not a validator): positional audit of production, PER and awards.
   Plays N full seasons of a new league with the current engine (or reads saved dynasties) and prints,
   per position (PG / SG / SF / PF / C) for qualified players (half the games, 20+ MPG):
   PER (mean and minutes-weighted), WS/48, BPM, usage, TS%, per-game lines, the PER tail
   (≥ 22, ≥ 25, 90th percentile, max), starters only, the positions of the season's PER /
   WS / BPM top 10s, the award winners, and the All-League and All-Defensive teams; then
   league usage and scoring leaders (the star ceiling).
   node tools/audit-positions.js [seasons=3]        (about a minute a season)
   node tools/audit-positions.js save1.json [save2.json …]   (every finalized season in each save) */
'use strict';
var fs = require('fs');
var R = require('path').resolve(__dirname, '..');
var CS = require(R + '/scripts/career-stats.js');
var POS = ['PG', 'SG', 'SF', 'PF', 'C'];

function saves() {
  var args = process.argv.slice(2);
  if (args.length && !/^\d+$/.test(args[0])) return args.map(function (f) { return JSON.parse(fs.readFileSync(f)); });
  var F = require(R + '/data/franchises.js'), D = require(R + '/scripts/dynasty.js'), G = require(R + '/scripts/game-sim.js');
  var n = Number(args[0]) || 3, t0 = Date.now();
  var s = D.createDynasty({ leagueName: 'Position Audit', gmName: 'Audit', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
  for (var y = 0; y < n; y++) {
    var guard = 0; while (!G.seasonComplete(s) && guard++ < 450) G.advanceDay(s);
    console.log('  season ' + s.calendar.seasonYear + ' played (' + Math.round((Date.now() - t0) / 1000) + ' s)');
    if (y < n - 1) G.startNextSeason(s);
  }
  return [s];
}

var Q = {}, top = { 'PER top 10': {}, 'WS top 10': {}, 'BPM top 10': {} }, AW = {}, SEL = {}, seasons = 0, ceil = [];
function bump(o, k, p) { o[k] = o[k] || {}; o[k][p] = (o[k][p] || 0) + 1; }
saves().forEach(function (s) {
  var c = s.careerStats, pos = {};
  [].concat(s.players || [], s.freeAgents || [], s.retiredPlayers || []).forEach(function (p) { if (p && p.id && !pos[p.id]) pos[p.id] = p.position; });
  Object.keys(s.awards.seasons).map(Number).sort().forEach(function (Y) {
    var sea = s.awards.seasons[Y];
    if (!sea.finalized) return;
    seasons++;
    var rows = [];
    Object.keys(c.players).forEach(function (pid) {
      var st = c.players[pid].filter(function (x) { return x.seasonYear === Y && x.competition === 'regular'; });
      if (!st.length || !pos[pid]) return;
      var L = CS.line(c, st), t = L.totals, a = L.advanced;
      rows.push({ pos: pos[pid], g: t.g, gs: t.gs, mp: t.mp, mpg: t.mp / t.g, per: a.per, ws: a.ws, ws48: a.ws48, bpm: a.bpm, usg: a.usgPct, ts: a.ts,
        ppg: t.pts / t.g, rpg: (t.orb + t.drb) / t.g, apg: t.ast / t.g });
    });
    var maxG = Math.max.apply(null, rows.map(function (r) { return r.g; }));
    var q = rows.filter(function (r) { return r.g >= maxG * 0.5 && r.mpg >= 20 && r.per != null; });
    q.forEach(function (r) { (Q[r.pos] = Q[r.pos] || []).push(r); });
    [['PER top 10', 'per'], ['WS top 10', 'ws'], ['BPM top 10', 'bpm']].forEach(function (x) {
      q.slice().sort(function (a, b) { return b[x[1]] - a[x[1]]; }).slice(0, 10).forEach(function (r) { top[x[0]][r.pos] = (top[x[0]][r.pos] || 0) + 1; });
    });
    var desc = function (k) { return q.map(function (r) { return r[k]; }).filter(function (v) { return v != null; }).sort(function (a, b) { return b - a; }); };
    var u = desc('usg'), p = desc('ppg');
    ceil.push(Y + ': top usage ' + u[0].toFixed(1) + '% (10th ' + u[9].toFixed(1) + '%, ' + u.filter(function (v) { return v >= 30; }).length + ' at 30%+), top scorer ' + p[0].toFixed(1) + ' PPG (10th ' + p[9].toFixed(1) + ')');
    Object.keys(sea.winners || {}).forEach(function (k) { var w = sea.winners[k]; if (pos[w.id]) bump(AW, k, pos[w.id]); });
    if (sea.finalsMvp && pos[sea.finalsMvp.id]) bump(AW, 'FMVP', pos[sea.finalsMvp.id]);
    var sel = sea.selections || {};
    (sel.ALL || []).forEach(function (T) { T.players.forEach(function (r) { bump(SEL, 'All-League', pos[r.id] || '?'); }); });
    (sel.DEF || []).forEach(function (T) { T.players.forEach(function (r) { bump(SEL, 'All-Defensive', pos[r.id] || '?'); }); });
  });
});

function mean(a, k) { var v = a.filter(function (r) { return r[k] != null; }); return v.length ? v.reduce(function (s, r) { return s + r[k]; }, 0) / v.length : NaN; }
function wmean(a, k) { var n = 0, d = 0; a.forEach(function (r) { if (r[k] != null) { n += r[k] * r.mp; d += r.mp; } }); return d ? n / d : NaN; }
function pad(x, n) { return String(x).padStart(n); }
console.log('\n' + seasons + ' season(s). Qualified players (half the games, 20+ MPG):');
console.log('pos     n    PER  PERmw  WS/48   BPM  USG%   TS%   PPG  RPG  APG   MPG | PER≥22 ≥25   p90   max');
POS.forEach(function (p) {
  var a = Q[p] || [], s = a.map(function (r) { return r.per; }).sort(function (x, y) { return x - y; });
  console.log(p.padEnd(4) + pad(a.length, 5) + pad(mean(a, 'per').toFixed(1), 7) + pad(wmean(a, 'per').toFixed(1), 7) + pad(mean(a, 'ws48').toFixed(3), 7) +
    pad(mean(a, 'bpm').toFixed(1), 6) + pad(mean(a, 'usg').toFixed(1), 6) + pad((100 * mean(a, 'ts')).toFixed(1), 6) + pad(mean(a, 'ppg').toFixed(1), 6) +
    pad(mean(a, 'rpg').toFixed(1), 5) + pad(mean(a, 'apg').toFixed(1), 5) + pad(mean(a, 'mpg').toFixed(1), 6) + ' |' +
    pad(s.filter(function (v) { return v >= 22; }).length, 7) + pad(s.filter(function (v) { return v >= 25; }).length, 4) +
    pad(s.length ? s[Math.floor(s.length * 0.9)].toFixed(1) : '—', 6) + pad(s.length ? s[s.length - 1].toFixed(1) : '—', 6));
});
console.log('Starters (75%+ starts):');
POS.forEach(function (p) {
  var a = (Q[p] || []).filter(function (r) { return r.gs >= 0.75 * r.g; });
  console.log(p.padEnd(4) + pad(a.length, 5) + '  PER ' + mean(a, 'per').toFixed(1) + '  WS/48 ' + mean(a, 'ws48').toFixed(3) + '  BPM ' + mean(a, 'bpm').toFixed(1) + '  USG ' + mean(a, 'usg').toFixed(1));
});
function line(o) { return POS.map(function (p) { return p + ' ' + (o[p] || 0); }).join('  ') + (o['?'] ? '  ? ' + o['?'] : ''); }
console.log('Positions:');
Object.keys(top).forEach(function (k) { console.log('  ' + k.padEnd(14) + line(top[k])); });
Object.keys(AW).forEach(function (k) { console.log('  ' + k.padEnd(14) + line(AW[k])); });
Object.keys(SEL).forEach(function (k) { console.log('  ' + k.padEnd(14) + line(SEL[k])); });
console.log('Star ceiling:'); ceil.forEach(function (x) { console.log('  ' + x); });
