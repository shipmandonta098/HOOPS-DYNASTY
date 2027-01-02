#!/usr/bin/env node
/* Player profile Game Highs check (scripts/game-highs.js).
   Simulates a short season (preseason on, play-in, best-of-3, a mid-season trade)
   and part of the next one through the real pipeline (HDGameSim), then checks the
   stored highs against a brute-force pass over every stored box score:
   - each category is the best single game of that season and competition, with the
     right tie count and only ids of games that produced it; games played = games
     with minutes (no DNPs);
   - regular season, playoffs, play-in and preseason never mix;
   - the Career row is the best single game across seasons (never a sum or average)
     and its games are the total; a traded player's season shows 2TM without
     double counting;
   - league leaders are the league's best single game, only bold once verified, and
     "so far" while the season's games remain;
   - overtime games count; recording a game twice changes nothing;
   - backfill and the schema 25 -> 26 migration rebuild the same store; pruned box
     scores make the profile say the highs may be incomplete;
   - the save still validates after a JSON round trip.
   node tools/validate-game-highs.js */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var Sim = require('../scripts/game-sim.js');
var Log = require('../scripts/game-log.js');
var GH = require('../scripts/game-highs.js');
var fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; if (fails <= 25) console.log('FAIL ' + m); } }
function clone(x) { return JSON.parse(JSON.stringify(x)); }

var rules = Object.assign({}, D.DEFAULT_RULES, { seasonGames: 29, divisionGames: 'auto', conferenceGames: 'auto', playoffFormat: 'play-in', seriesLength: 3, enablePreseason: 'on', preseasonGames: 2 });
var save = D.createDynasty({ leagueName: 'Highs League', gmName: 'Highs GM', inauguralYear: '2026', franchiseId: 'fr-001', rules: rules, seed: process.env.GH_SEED || 'highs' }, F);   // seeded: a random league now and then trades a player who then has no season row
var Y = save.calendar.seasonYear, days = 0;
function sched(y) { return save.schedule.seasons[y].games; }
var regTotal = sched(Y).filter(function (g) { return g.phase === 'regular'; }).length;
while (sched(Y).filter(function (g) { return g.phase === 'regular' && g.status === 'final'; }).length < regTotal / 2 && days < 400) { Sim.advanceDay(save); days++; }
var tA = save.teams[0].id, tB = save.teams[1].id;
var mover = save.players.filter(function (p) { return p.teamId === tA; }).sort(function (a, b) { return b.overall - a.overall; })[0];
ok(D.completeTrade(save, { id: 'gh-trade', assets: [{ kind: 'player', playerId: mover.id, from: tA, to: tB }] }).completed, 'mid-season trade completes');
while (!Sim.seasonComplete(save) && days < 800) { Sim.advanceDay(save); days++; }
ok(Sim.seasonComplete(save), 'first season completes');
var started = Sim.startNextSeason(save);
ok(started && started.started, 'next season starts');
var Y2 = save.calendar.seasonYear;
for (var i = 0; i < 40 && days < 1400; i++) { Sim.advanceDay(save); days++; }
ok(sched(Y2).some(function (g) { return g.status === 'final' && g.phase === 'regular'; }), 'second-season regular games played');

// --- brute force over the stored box scores ---------------------------------------------
function brute(s) {
  var out = {}, lead = {};
  Object.keys(s.gameLog.games).forEach(function (id) {
    var rec = s.gameLog.games[id], comp = GH.COMP_OF_PHASE[rec.phase];
    if (!comp) return;
    var key = rec.seasonYear + '|' + comp;
    Log.box(rec).forEach(function (side, t) {
      side.lines.forEach(function (l) {
        var v = GH.values(l);
        if (!v) return;
        var p = out[l.playerId] || (out[l.playerId] = {});
        var r = p[key] || (p[key] = { g: 0, teams: {}, h: {} });
        r.g++; r.teams[rec.teams[t].id] = 1;
        GH.STATS.forEach(function (st) {
          var k = st[0], x = v[k], c = r.h[k];
          if (!c || x > c.v) r.h[k] = { v: x, ids: [id] }; else if (x === c.v) c.ids.push(id);
          var L = lead[key] || (lead[key] = {});
          if (L[k] == null || x > L[k]) L[k] = x;
        });
      });
    });
  });
  return { players: out, lead: lead };
}
function full(sid, key) { var y = key.split('|')[0]; return sid.charAt(0) === 'g' && sid.indexOf('-') !== -1 ? sid : 'g' + y + '-' + sid; }
function compare(s, label) {
  var b = brute(s), store = s.gameHighs, nPlayers = 0;
  Object.keys(b.players).forEach(function (pid) {
    nPlayers++;
    Object.keys(b.players[pid]).forEach(function (key) {
      var want = b.players[pid][key], got = store.players[pid] && store.players[pid][key];
      ok(!!got, label + ': missing ' + pid + ' ' + key);
      if (!got) return;
      ok(got.g === want.g, label + ': games ' + pid + ' ' + key + ' ' + got.g + ' vs ' + want.g);
      ok(got.t.length === Object.keys(want.teams).length && got.t.every(function (t) { return want.teams[t]; }), label + ': teams ' + pid + ' ' + key);
      GH.STATS.forEach(function (st) {
        var k = st[0], w = want.h[k], g = got.h[k];
        ok(g && g[0] === w.v && g[1] === w.ids.length, label + ': ' + k + ' ' + pid + ' ' + key + ' got ' + JSON.stringify(g && g.slice(0, 2)) + ' want ' + w.v + '×' + w.ids.length);
        if (!g) return;
        var ids = g.slice(2).map(function (x) { return full(x, key); });
        var keep = w.v > 0 || k === 'pm';
        ok(ids.length === (keep ? Math.min(w.ids.length, GH.MAX_IDS) : 0) && ids.every(function (x) { return w.ids.indexOf(x) !== -1; }), label + ': ids ' + k + ' ' + pid + ' ' + key);
      });
    });
  });
  Object.keys(b.lead).forEach(function (key) {
    GH.STATS.forEach(function (st) { ok(store.leagues[key] && store.leagues[key].lead[st[0]] === b.lead[key][st[0]], label + ': league best ' + st[0] + ' ' + key); });
  });
  return nPlayers;
}
var n = compare(save, 'live');
ok(n > 300, 'highs recorded for the league (' + n + ' players)');

// competitions never mix: every stored key's competition matches the phase of the games behind it
var comps = {};
Object.keys(save.gameHighs.leagues).forEach(function (k) { comps[k.split('|')[1]] = 1; });
['regular', 'playoffs', 'playin', 'preseason'].forEach(function (c) { ok(comps[c], 'competition recorded: ' + c); });
Object.keys(save.gameHighs.players).forEach(function (pid) {
  Object.keys(save.gameHighs.players[pid]).forEach(function (key) {
    var y = key.split('|')[0], comp = key.split('|')[1], h = save.gameHighs.players[pid][key].h;
    GH.STATS.forEach(function (st) {
      (h[st[0]] || []).slice(2).forEach(function (sid) {
        var rec = save.gameLog.games[full(sid, key)];
        ok(rec && GH.COMP_OF_PHASE[rec.phase] === comp && String(rec.seasonYear) === y, 'high ' + st[0] + ' of ' + key + ' comes from a ' + (rec && rec.phase) + ' game');
      });
    });
  });
});

// overtime games are included
var ot = Object.keys(save.gameLog.games).map(function (id) { return save.gameLog.games[id]; }).filter(function (r) { return r.periods[0].length > 4; });
ok(ot.length > 0, 'some games went to overtime (' + ot.length + ')');
ok(ot.every(function (r) { var c = GH.COMP_OF_PHASE[r.phase]; return !c || save.gameHighs.leagues[r.seasonYear + '|' + c].ids[r.id.replace('g' + r.seasonYear + '-', '')]; }), 'overtime games recorded');

// idempotent
var before = JSON.stringify(save.gameHighs), anyRec = save.gameLog.games[Object.keys(save.gameLog.games)[0]];
ok(!GH.recordGame(save, anyRec).recorded && JSON.stringify(save.gameHighs) === before, 'recording a game twice changes nothing');

// profile table: career row, leaders, traded player
var P = save.players.concat(save.freeAgents || [], save.retiredPlayers || []).filter(function (p) { return p.id === mover.id; })[0];   // his deal may have expired at the rollover
var tbl = GH.playerTable(save, P, 'regular');
var r1 = tbl.rows.filter(function (r) { return r.seasonYear === Y; })[0];
ok(r1 && r1.team === '2TM' && r1.teams.length === 2, 'traded player season shows 2TM (' + (r1 && r1.team) + ')');
var csG = save.careerStats.players[mover.id].filter(function (s) { return s.seasonYear === Y && s.competition === 'regular'; }).reduce(function (a, s) { return a + s.g; }, 0);
ok(r1 && r1.g === csG, 'traded player games match career stats without double counting (' + (r1 && r1.g) + ' vs ' + csG + ')');
var checked = 0;
save.players.concat(save.retiredPlayers || []).forEach(function (p) {
  ['regular', 'playoffs', 'playin', 'preseason'].forEach(function (comp) {
    var t = GH.playerTable(save, p, comp);
    if (!t.rows.length) return;
    checked++;
    ok(t.career.g === t.rows.reduce(function (a, r) { return a + r.g; }, 0), 'career games are the total');
    GH.STATS.forEach(function (st) {
      var k = st[0], vals = t.rows.map(function (r) { return r.cells[k] ? r.cells[k].v : null; }).filter(function (v) { return v != null; });
      ok(t.career.cells[k].v === Math.max.apply(null, vals), 'career ' + k + ' is the best single game');
      t.rows.forEach(function (r) {
        var c = r.cells[k], L = save.gameHighs.leagues[r.seasonYear + '|' + comp];
        var verified = GH.leagueVerified(save, r.seasonYear, comp);
        ok(!!c.lead === (verified && c.v === L.lead[k] && (c.v > 0 || k === 'pm')), 'league-leader flag ' + k);
      });
    });
    ok(t.incomplete.length === 0, 'no incomplete seasons while every box score is kept (' + p.id + ' ' + comp + ': ' + t.incomplete.join(',') + ')');
  });
});
ok(checked > 300, 'profile tables built (' + checked + ')');
ok(GH.leagueVerified(save, Y, 'regular') && GH.leagueVerified(save, Y, 'playoffs') && GH.leagueVerified(save, Y, 'preseason'), 'completed season leaders verified');
ok(!GH.leagueVerified(save, Y2, 'playoffs'), 'unplayed postseason never verified');
var bold = 0;
save.players.forEach(function (p) { GH.playerTable(save, p, 'regular').rows.forEach(function (r) { if (r.seasonYear === Y && r.cells.pts.lead) bold++; }); });
ok(bold >= 1, 'someone holds the league-best scoring game (' + bold + ')');
var soFar = { done: 0, open: 0, wrong: 0 };
save.players.forEach(function (p) { GH.playerTable(save, p, 'regular').rows.forEach(function (r) { GH.STATS.forEach(function (st) { var c = r.cells[st[0]];
  if (!c || !c.lead) return; if (r.seasonYear === Y) { soFar.done++; if (c.leadSoFar) soFar.wrong++; } else { soFar.open++; if (!c.leadSoFar) soFar.wrong++; } }); }); });
ok(soFar.done > 0 && soFar.open > 0 && soFar.wrong === 0, 'leaders of an unfinished season are marked "so far", a finished one not (' + JSON.stringify(soFar) + ')');
ok(GH.comps(save, P).join() === 'regular,playoffs,playin,preseason', 'all four competitions offered when enabled');

// backfill + migration rebuild the same store
var fresh = clone(save); delete fresh.gameHighs; GH.backfill(fresh); compare(fresh, 'backfill');
var mig = clone(save); delete mig.gameHighs; mig.schemaVersion = 25; mig = D.migrate(mig);
ok(mig.schemaVersion === D.SCHEMA_VERSION && mig.gameHighs, 'migration to schema ' + D.SCHEMA_VERSION + ' adds game highs');
compare(mig, 'migration');
var v = D.validateDynasty(clone(save));
ok(v.valid, 'save validates: ' + v.errors.join('; '));

// pruned box scores: the profile says the highs may be incomplete, leaders unverified
var pr = clone(save);
var regIds = Object.keys(pr.gameLog.games).filter(function (id) { return pr.gameLog.games[id].phase === 'regular' && pr.gameLog.games[id].seasonYear === Y; });
regIds.slice(0, 40).forEach(function (id) { delete pr.gameLog.games[id]; });
delete pr.gameHighs; GH.backfill(pr);
var hit = 0;
pr.players.forEach(function (p) { if (GH.playerTable(pr, p, 'regular').incomplete.indexOf(save.schedule.seasons[Y].games[0] && require('../scripts/season.js').label(Y)) !== -1) hit++; });
ok(hit > 50, 'players with pruned games are flagged incomplete (' + hit + ')');
ok(!GH.leagueVerified(pr, Y, 'regular'), 'leaders not verified once box scores are missing');

console.log('Game highs: ' + checks + ' checks, ' + fails + ' failures (' + days + ' days simulated)');
process.exit(fails ? 1 : 0);
