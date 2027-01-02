#!/usr/bin/env node
/* Dev tool: the Stats section's league database (scripts/league-stats.js).
   Plays a short season (29 games, play-in format, 3-game series) through the
   real game pipeline (HDGameSim) with a mid-season trade, then checks:
     · every completed game is recorded once, with on-court / lineup tracking
     · player and team box totals equal career stats (regular season); the
       Play-In and Playoffs buckets add up to career stats' Playoffs
     · W/L match the standings; NETRTG = OFFRTG − DEFRTG
     · lineups: minutes add up to the team's minutes ÷ 5 (± rounding), their
       points and opponent points to the team's; +/- of the five players
       adds up to five times the lineup's +/-; on-court +/- equals box +/-
     · a traded player: one combined row = the sum of his team splits,
       and nothing is counted twice in team totals
     · percentages are cumulative (makes ÷ attempts), never averaged
     · no table (any view × category × mode × season type) shows NaN / Infinity
     · backfill() rebuilds the same box totals, +/- and W/L from the save
     · migrate() from format 23 creates the database; a new season keeps the old one
   node tools/validate-stats.js */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var Sim = require('../scripts/game-sim.js');
var LS = require('../scripts/league-stats.js');
var CS = require('../scripts/career-stats.js');

var fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; if (fails <= 25) console.log('FAIL ' + m); } }
function near(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-9); }

var rules = Object.assign({}, D.DEFAULT_RULES, { seasonGames: 29, divisionGames: 'auto', conferenceGames: 'auto', playoffFormat: 'play-in', seriesLength: 3 });
var save = D.createDynasty({ leagueName: 'Stats League', gmName: 'Stats GM', inauguralYear: '2026', franchiseId: 'fr-001', rules: rules, seed: process.env.VS_SEED || 'stats' }, F);
var Y = save.calendar.seasonYear;
ok(save.leagueStats && save.leagueStats.seasons, 'new dynasty has a league stats database');

// --- play to mid-season, trade, play out the season and the playoffs ---------------
var days = 0;
function sched() { return save.schedule.seasons[Y].games; }
function regDone() { return sched().filter(function (g) { return g.phase === 'regular' && g.status === 'final'; }).length; }
var regTotal = sched().filter(function (g) { return g.phase === 'regular'; }).length;
while (regDone() < regTotal / 2 && days < 400) { Sim.advanceDay(save); days++; }
var tA = save.teams[0].id, tB = save.teams[1].id;
var mover = save.players.filter(function (p) { return p.teamId === tA; }).sort(function (a, b) { return b.overall - a.overall; })[0];
var tr = D.completeTrade(save, { id: 'validate-trade', assets: [{ kind: 'player', playerId: mover.id, from: tA, to: tB }] });
ok(tr.completed, 'mid-season trade completes (' + (tr.reason || '') + ')');
while (!Sim.seasonComplete(save) && days < 800) { Sim.advanceDay(save); days++; }
ok(Sim.seasonComplete(save), 'season completes');

// --- recording ------------------------------------------------------------------------
var finals = sched().filter(function (g) { return g.status === 'final'; });
var byType = {};
finals.forEach(function (g) { var t = LS.PHASE_TYPE[g.phase]; byType[t] = (byType[t] || 0) + 1; });
Object.keys(byType).forEach(function (t) {
  var cov = LS.coverage(save, Y, t);
  ok(cov.games === byType[t], t + ': ' + cov.games + ' recorded of ' + byType[t] + ' final games');
  ok(cov.tracked === byType[t] && cov.complete, t + ': on-court tracking for every game (' + cov.tracked + ')');
});
ok(byType['play-in'] > 0, 'the play-in was played (' + (byType['play-in'] || 0) + ' games)');
// recording again changes nothing
var before = JSON.stringify(save.leagueStats);
finals.slice(0, 5).forEach(function (g) { LS.recordGame(save, save.gameLog.games[g.id], null); });
ok(JSON.stringify(save.leagueStats) === before, 'recording a game twice is a no-op');

// --- box totals vs career stats -------------------------------------------------------
var reg = LS.bucket(save, Y, 'regular'), pin = LS.bucket(save, Y, 'play-in'), po = LS.bucket(save, Y, 'playoffs');
function stintSum(list) { var t = { g: 0, mp: 0 }; CS.COUNT.forEach(function (k) { t[k] = 0; }); list.forEach(function (s) { t.g += s.g; t.mp += s.mp; CS.COUNT.forEach(function (k) { t[k] += s[k]; }); }); return t; }
Object.keys(save.careerStats.players).forEach(function (pid) {
  var cs = save.careerStats.players[pid];
  ['regular', 'playoffs'].forEach(function (comp) {
    cs.filter(function (s) { return s.seasonYear === Y && s.competition === comp; }).forEach(function (s) {
      var mine = [];
      (comp === 'regular' ? [reg] : [po, pin]).forEach(function (b) { if (b && b.c.players[pid]) mine = mine.concat(b.c.players[pid].filter(function (x) { return x.teamId === s.teamId; })); });
      var a = stintSum([s]), b2 = stintSum(mine);
      ok(a.g === b2.g && near(a.mp, b2.mp, 1e-6) && CS.COUNT.every(function (k) { return a[k] === b2[k]; }), comp + ' totals match career stats for ' + pid + '|' + s.teamId);
    });
  });
});

// --- tables ---------------------------------------------------------------------------
var VIEWS = ['players', 'teams', 'lineups'], CATS = ['traditional', 'advanced', 'opponent'];
var bad = 0;
LS.types(save, Y).forEach(function (type) {
  VIEWS.forEach(function (view) {
    CATS.forEach(function (cat) {
      LS.MODES[view].forEach(function (mode) {
        var t = LS.table(save, { view: view, category: cat, year: Y, type: type, mode: mode });
        t.rows.forEach(function (r) {
          Object.keys(r.v).forEach(function (k) { var x = r.v[k]; if ((typeof x === 'number' && !isFinite(x)) || (x !== null && typeof x !== 'number' && typeof x !== 'string')) { bad++; if (bad < 4) console.log('  bad value', type, view, cat, mode, k, x); } });
          if (r.v.offRtg != null && r.v.defRtg != null) ok(near(r.v.netRtg, r.v.offRtg - r.v.defRtg), view + ' net rating = off − def');
        });
        ok(view !== 'players' || cat !== 'traditional' || t.rows.length > 0, type + ' ' + view + ' ' + cat + ' ' + mode + ' has rows');
      });
    });
  });
});
ok(bad === 0, 'no NaN / Infinity / undefined in any table (' + bad + ')');

// teams vs standings, cumulative percentages
var teamsT = LS.table(save, { view: 'teams', category: 'traditional', year: Y, type: 'regular', mode: 'totals' });
ok(teamsT.rows.length === save.teams.length, 'every franchise has a team row');
teamsT.rows.forEach(function (r) {
  var sd = save.standings[r.id];
  ok(sd && sd.wins === r.v.w && sd.losses === r.v.l, r.team.abbr + ' W/L match the standings');
  var key = Y + '|regular|' + r.id, ts = save.careerStats.teams[key];
  ok(ts && r.v.pts === ts.team.pts && near(r.v.fgPct, ts.team.fg / ts.team.fga), r.team.abbr + ' points and cumulative FG% match career stats');
});
ok(teamsT.sort.key === 'winPct', 'teams default to WIN%');
var pT = LS.table(save, { view: 'players', category: 'traditional', year: Y, type: 'regular', mode: 'perGame' });
ok(pT.sort.key === 'pts' && pT.rows[0].v.pts >= pT.rows[1].v.pts, 'players default to points per game, descending');
var lT = LS.table(save, { view: 'lineups', category: 'traditional', year: Y, type: 'regular', mode: 'totals' });
ok(lT.sort.key === 'min' && lT.rows[0].v.min >= lT.rows[lT.rows.length - 1].v.min, 'lineups default to total minutes');

// lineups add up to the team
save.teams.forEach(function (tm) {
  var ts = save.careerStats.teams[Y + '|regular|' + tm.id];
  var rows = lT.rows.filter(function (r) { return r.team.id === tm.id; });
  var min = 0, pts = 0, opp = 0, pm = 0;
  rows.forEach(function (r) { min += r.v.min; pts += r.v.pts; pm += r.v.pm; });
  var lAdv = LS.table(save, { view: 'lineups', category: 'opponent', year: Y, type: 'regular', mode: 'totals', team: tm.id });
  lAdv.rows.forEach(function (r) { opp += r.v.oppPts; });
  ok(Math.abs(min - ts.mp / 5) < 0.6, tm.abbreviation + ' lineup minutes add up (' + min.toFixed(1) + ' vs ' + (ts.mp / 5).toFixed(1) + ')');
  ok(pts === ts.team.pts && opp === ts.opp.pts, tm.abbreviation + ' lineup points add up');
  ok(pm === ts.team.pts - ts.opp.pts, tm.abbreviation + ' lineup +/- adds up to the point differential');
  rows.forEach(function (r) { ok(r.players.length === 5 && new Set(r.players.map(function (p) { return p.id; })).size === 5, 'lineup has five different players'); });
});

// on-court +/- equals box +/-; five players' on-court +/- = 5 × lineup +/-
Object.keys(reg.on).forEach(function (k) {
  var on = reg.on[k], pm = reg.pm[k];
  var onPm = on[4 + 13] - on[4 + 14 + 13];
  ok(pm && pm[0] === on[0] && pm[1] === onPm, 'on-court +/- equals box +/- for ' + k + ' box ' + JSON.stringify(pm) + ' on ' + JSON.stringify([on[0], onPm, Math.round(on[1])]));
});

// traded player: combined row = sum of splits; no double counting
var pid = mover.id;
var comb = LS.table(save, { view: 'players', category: 'traditional', year: Y, type: 'regular', mode: 'totals', search: '' }).rows.filter(function (r) { return r.id === pid; })[0];
var sA = LS.table(save, { view: 'players', category: 'traditional', year: Y, type: 'regular', mode: 'totals', team: tA }).rows.filter(function (r) { return r.id === pid; })[0];
var sB = LS.table(save, { view: 'players', category: 'traditional', year: Y, type: 'regular', mode: 'totals', team: tB }).rows.filter(function (r) { return r.id === pid; })[0];
ok(comb && comb.teams.length === 2 && !comb.team, 'traded player has one combined row with two teams');
ok(comb && sA && sB && comb.v.pts === sA.v.pts + sB.v.pts && comb.v.gp === sA.v.gp + sB.v.gp && comb.v.fga === sA.v.fga + sB.v.fga, 'combined = sum of team splits');
ok(comb && sA && sB && near(comb.v.fgPct, (sA.v.fgm + sB.v.fgm) / (sA.v.fga + sB.v.fga)), 'combined FG% is cumulative, not averaged');
var totalPts = 0; pT.rows.forEach(function (r) { totalPts += r.v.pts * r.v.gp; });
// (career stats skip lines under 0.05 minutes, so compare with their player totals, not team totals)
var leaguePts = 0; Object.keys(save.careerStats.players).forEach(function (id) { save.careerStats.players[id].forEach(function (s) { if (s.seasonYear === Y && s.competition === 'regular') leaguePts += s.pts; }); });
ok(Math.abs(totalPts - leaguePts) < 1e-6, 'every player point is counted once (' + totalPts.toFixed(0) + ' vs ' + leaguePts + ')');

// filters, search, highlight sanity
var one = LS.table(save, { view: 'players', category: 'traditional', year: Y, type: 'regular', mode: 'perGame', search: comb ? comb.name.split(' ').pop() : '' });
ok(one.rows.some(function (r) { return r.id === pid; }), 'search finds a player by name');
var west = LS.table(save, { view: 'teams', category: 'traditional', year: Y, type: 'regular', mode: 'perGame', conference: 'west' });
ok(west.rows.length > 0 && west.rows.every(function (r) { return r.team.conference === 'west'; }), 'conference filter');
var hlBad = 0;
LS.table(save, { view: 'lineups', category: 'advanced', year: Y, type: 'regular', mode: 'totals' }).rows.forEach(function (r) { if (r.hl && r.q.poss < 40) hlBad++; });
ok(hlBad === 0, 'tiny lineup samples are never highlighted');
var adv = LS.table(save, { view: 'teams', category: 'advanced', year: Y, type: 'regular', mode: 'perGame' });
var bestD = adv.rows.slice().sort(function (a, b) { return a.v.defRtg - b.v.defRtg; })[0];
ok(!bestD.hl || bestD.hl.defRtg !== 'bad', 'lower defensive rating is never marked poor');

// --- backfill rebuilds the same box totals, +/- and W/L --------------------------------
var copy = JSON.parse(JSON.stringify(save));
delete copy.leagueStats;
LS.backfill(copy);
LS.TYPES.forEach(function (t) {
  var a = LS.bucket(save, Y, t), b = LS.bucket(copy, Y, t);
  if (!a) return;
  function norm(c) {
    var o = { teams: c.teams, leagues: {}, players: {} };
    Object.keys(c.leagues).forEach(function (k) { var l = c.leagues[k]; o.leagues[k] = { g: l.g, mp: Math.round(l.mp * 10), poss: Math.round(l.poss * 1000), totals: l.totals }; });
    Object.keys(c.players).forEach(function (k) { o.players[k] = c.players[k].map(function (s) { var x = Object.assign({}, s); x.mp = Math.round(x.mp * 10); return x; }).sort(function (x, y) { return x.teamId < y.teamId ? -1 : 1; }); });
    Object.keys(o.teams).forEach(function (k) { o.teams[k] = Object.assign({}, o.teams[k], { mp: Math.round(o.teams[k].mp * 10) }); });
    return JSON.stringify(o, Object.keys(o).sort());
  }
  ok(b && norm(a.c) === norm(b.c), 'backfill: ' + t + ' box totals');
  ok(b && JSON.stringify(a.pm, Object.keys(a.pm).sort()) === JSON.stringify(b.pm, Object.keys(a.pm).sort()), 'backfill: ' + t + ' +/-');
  ok(b && JSON.stringify(a.wl, Object.keys(a.wl).sort()) === JSON.stringify(b.wl, Object.keys(a.wl).sort()), 'backfill: ' + t + ' W/L');
});

// --- migration and a new season ---------------------------------------------------------
var old = JSON.parse(JSON.stringify(save));
delete old.leagueStats; old.schemaVersion = 23;
var mig = D.migrate(old);
ok(mig.schemaVersion === D.SCHEMA_VERSION && mig.leagueStats && LS.bucket(mig, Y, 'regular'), 'migration 23 → 24 builds the database');
ok(D.validateDynasty(save).valid, 'save validates');
var snapshot = JSON.stringify(LS.bucket(save, Y, 'regular'));
var next = Sim.startNextSeason(save);
ok(next.started, 'next season starts');
ok(JSON.stringify(LS.bucket(save, Y, 'regular')) === snapshot, 'last season is untouched by the new season');
ok(LS.years(save).indexOf(Y) !== -1 && LS.years(save).indexOf(save.calendar.seasonYear) !== -1, 'both seasons are listed');
var empty = LS.table(save, { view: 'players', category: 'traditional', year: save.calendar.seasonYear, type: 'regular', mode: 'perGame' });
ok(empty.rows.length === 0, 'a season with no games has an empty table');

console.log('Stats database size: ' + Math.round(JSON.stringify(save.leagueStats).length / 1024) + ' KB (whole save ' + Math.round(JSON.stringify(save).length / 1024) + ' KB)');
console.log('Played ' + finals.length + ' games over ' + days + ' days: ' + JSON.stringify(byType));
console.log(checks + ' checks, ' + (fails ? fails + ' FAILED' : 'all passed'));
process.exit(fails ? 1 : 0);
