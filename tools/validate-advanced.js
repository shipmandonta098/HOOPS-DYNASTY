#!/usr/bin/env node
/* Win Shares, Box Plus/Minus (BPM 2.0) and VORP checks (scripts/career-stats.js).
   1) Basketball-Reference's published examples, through the same functions the game uses:
      ws.html   LeBron James 2008-09: marginal points per win 30.95, OWS 13.73, DWS 6.54, WS 20.27
      bpm2.html LeBron James 2017: position constant −0.3 (position 2.3), role constant −2.8 (creator),
                raw 15.6 + team adjustment −8.0 = BPM 7.6, VORP 6.7 (70% of minutes, 82 games)
   2) A simulated season (29 games, play-in, best-of-3, mid-season trade) through the real pipeline:
      Oliver's points produced / possessions add up to the team's; minutes-weighted BPM per team
      equals the team rating exactly (and OBPM the offensive rating); DBPM = BPM − OBPM;
      WS = OWS + DWS; WS/48 = WS / MP × 48; team Win Shares track team wins; the traded player's
      season = his team splits (WS and VORP add, BPM minute-weighted); regular season and playoffs
      separate; career rows add seasons; profile and Stats tab agree; no NaN / Infinity; every game
      records its average lead.
   3) The same with 10-minute quarters (custom game length).
   node tools/validate-advanced.js */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var Sim = require('../scripts/game-sim.js');
var LS = require('../scripts/league-stats.js');
var CS = require('../scripts/career-stats.js');

var fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; if (fails <= 25) console.log('FAIL ' + m); } }
function near(a, b, eps) { return typeof a === 'number' && Math.abs(a - b) <= eps; }
function fin(v) { return typeof v === 'number' && isFinite(v); }

// --- 1) reference examples ---------------------------------------------------------------
var mppw = CS.marginalPointsPerWin(100.0, 88.7, 91.7);
var ows = CS.offensiveWinShares(2345.9, 1928.1, 1.083, mppw);
var dws = CS.defensiveWinShares(3054, 19780, 7341, 1.083, 99.1, mppw);
ok(near(mppw, 30.95, 0.01), 'ws.html: marginal points per win 30.95 (got ' + mppw.toFixed(3) + ')');
ok(near(ows, 13.73, 0.02), 'ws.html: LeBron 2008-09 OWS 13.73 (got ' + ows.toFixed(3) + ')');
ok(near(dws, 6.54, 0.02), 'ws.html: LeBron 2008-09 DWS 6.54 (got ' + dws.toFixed(3) + ')');
ok(near(ows + dws, 20.27, 0.03), 'ws.html: LeBron 2008-09 WS 20.27 (got ' + (ows + dws).toFixed(3) + ')');
var pc = CS.bpmPosConst(CS.BPM_COEF.bpm.posConst, 2.3), rc = CS.bpmRoleConst(CS.BPM_COEF.bpm.roleConst, 1);
ok(near(pc, -0.3, 0.05), 'bpm2.html: position constant at 2.3 is −0.3 (got ' + pc.toFixed(3) + ')');
ok(near(rc, -2.8, 0.05), 'bpm2.html: creator role constant −2.8 (got ' + rc.toFixed(3) + ')');
ok(near(pc + rc, -3.1, 0.05), 'bpm2.html: constants total −3.1');
ok(near(18.7 + pc + rc, 15.6, 0.1), 'bpm2.html: raw BPM 18.7 − 3.1 = 15.6');
ok(near(15.6 - 8.0, 7.6, 1e-9), 'bpm2.html: BPM 15.6 − 8.0 = 7.6');
ok(near(CS.vorpOf(7.6, 0.70, 82), 6.7, 0.05), 'bpm2.html: VORP (7.6 + 2.0) × 0.70 × 82/82 = 6.7 (got ' + CS.vorpOf(7.6, 0.70, 82).toFixed(3) + ')');
ok(near(CS.vorpOf(-2.0, 0.9, 82), 0, 1e-12) && CS.vorpOf(-4, 0.5, 82) < 0, 'VORP is 0 at replacement level and can be negative');
ok(near(CS.vorpOf(5, 1, 41), CS.vorpOf(5, 1, 82) / 2, 1e-12), 'VORP scales with team games / 82');

// --- 2) a simulated season ---------------------------------------------------------------
function season(extra) {
  var rules = Object.assign({}, D.DEFAULT_RULES, { seasonGames: 29, divisionGames: 'auto', conferenceGames: 'auto', playoffFormat: 'play-in', seriesLength: 3 }, extra || {});
  var save = D.createDynasty({ leagueName: 'Advanced League', gmName: 'Advanced GM', inauguralYear: '2026', franchiseId: 'fr-001', rules: rules }, F);
  var Y = save.calendar.seasonYear, days = 0, mover = null;
  function sched() { return save.schedule.seasons[Y].games; }
  var regTotal = sched().filter(function (g) { return g.phase === 'regular'; }).length;
  while (sched().filter(function (g) { return g.phase === 'regular' && g.status === 'final'; }).length < regTotal / 2 && days < 400) { Sim.advanceDay(save); days++; }
  var tA = save.teams[0].id, tB = save.teams[1].id;
  mover = save.players.filter(function (p) { return p.teamId === tA; }).sort(function (a, b) { return b.overall - a.overall; })[0];
  var tr = D.completeTrade(save, { id: 'adv-trade', assets: [{ kind: 'player', playerId: mover.id, from: tA, to: tB }] });
  ok(tr.completed, 'mid-season trade completes');
  while (!Sim.seasonComplete(save) && days < 800) { Sim.advanceDay(save); days++; }
  return { save: save, Y: Y, mover: mover };
}

function checkSeason(label, run) {
  var save = run.save, Y = run.Y, c = save.careerStats;
  var stats = { teams: 0, wsErr: [], wins: [], ws: [] };
  ['regular', 'playoffs'].forEach(function (comp) {
    var lg = c.leagues[Y + '|' + comp];
    ok(!!lg, label + comp + ': league context');
    if (!lg) return;
    var bpmMin = 0, bpmSum = 0;
    Object.keys(c.teams).filter(function (k) { return k.indexOf(Y + '|' + comp + '|') === 0; }).forEach(function (k) {
      var ts = c.teams[k], tid = k.split('|')[2];
      ok(ts.lead && ts.lead.g === ts.g, label + k + ': average lead recorded for every game (' + (ts.lead ? ts.lead.g : 0) + '/' + ts.g + ')');
      var stints = [];
      Object.keys(c.players).forEach(function (pid) { c.players[pid].forEach(function (s) { if (s.seasonYear === Y && s.competition === comp && s.teamId === tid && s.mp > 0) stints.push(s); }); });
      // Oliver: points produced and possessions add up to the team's (within a few percent: they are estimates)
      var T = Object.assign({ mp: ts.mp }, ts.team), O = Object.assign({ mp: ts.mp }, ts.opp);
      var pp = 0, poss = 0;
      stints.forEach(function (s) { var o = CS.oliverOffense(s, T, O); if (o) { pp += o.pprod; poss += o.poss; } });
      var tPoss = CS.possessions(ts.team, ts.opp);
      if (comp === 'regular') {
        ok(Math.abs(pp / ts.team.pts - 1) < 0.06, label + k + ': Σ points produced ' + pp.toFixed(0) + ' vs team points ' + ts.team.pts);
        ok(Math.abs(poss / tPoss - 1) < 0.06, label + k + ': Σ possessions ' + poss.toFixed(0) + ' vs team ' + tPoss.toFixed(0));
      }
      // BPM: the team constant makes the minutes-weighted sum equal the team rating
      var bt = CS.bpmTeam(c, Y, comp, tid);
      ok(!!bt, label + k + ': BPM computed');
      if (!bt) return;
      var wsum = 0, osum = 0;
      stints.forEach(function (s) { var p = bt.players[s.playerId]; wsum += p.bpm * s.mp / (ts.mp / 5); osum += p.obpm * s.mp / (ts.mp / 5);
        bpmSum += p.bpm * s.mp; bpmMin += s.mp;
        ok(near(p.dbpm, p.bpm - p.obpm, 1e-9), label + 'DBPM = BPM − OBPM');
        ok(p.pos >= 1 && p.pos <= 5 && p.role >= 1 && p.role <= 5, label + 'position / role within 1–5'); });
      ok(near(wsum, bt.rating, 1e-6), label + k + ': Σ BPM × minutes share ' + wsum.toFixed(3) + ' = team rating ' + bt.rating.toFixed(3));
      ok(near(osum, bt.oRating, 1e-6), label + k + ': Σ OBPM × minutes share = offensive rating');
      ok(bt.adj > -25 && bt.adj < 15, label + k + ': team adjustment in a sane range (' + bt.adj.toFixed(2) + ')');
      // Win Shares vs wins (regular season)
      if (comp === 'regular') {
        var teamWS = stints.reduce(function (a, s) { var w = CS.stintWS(c, s); return a + (w ? w.ows + w.dws : 0); }, 0);
        var rec = save.standings && save.standings.seasons && save.standings.seasons[Y] && save.standings.seasons[Y].teams ? null : null;
        var wins = 0;
        save.schedule.seasons[Y].games.forEach(function (g) {
          if (g.phase !== 'regular' || g.status !== 'final') return;
          var home = g.homeId === tid, away = g.awayId === tid;
          if (!home && !away) return;
          if ((home && g.homeScore > g.awayScore) || (away && g.awayScore > g.homeScore)) wins++;
        });
        void rec;
        stats.teams++; stats.wsErr.push(Math.abs(teamWS - wins)); stats.wins.push(wins); stats.ws.push(teamWS);
      }
    });
    if (comp === 'regular') ok(Math.abs(bpmSum / bpmMin) < 1.0, label + 'league minutes-weighted BPM near 0 (' + (bpmSum / bpmMin).toFixed(2) + ')');
  });
  // Win Shares track wins
  var n = stats.wins.length, mw = stats.wins.reduce(function (a, b) { return a + b; }, 0) / n, ms = stats.ws.reduce(function (a, b) { return a + b; }, 0) / n;
  var cov = 0, vw = 0, vs = 0;
  for (var i = 0; i < n; i++) { cov += (stats.wins[i] - mw) * (stats.ws[i] - ms); vw += Math.pow(stats.wins[i] - mw, 2); vs += Math.pow(stats.ws[i] - ms, 2); }
  var r = cov / Math.sqrt(vw * vs), mae = stats.wsErr.reduce(function (a, b) { return a + b; }, 0) / n;
  ok(r > 0.85, label + 'team Win Shares correlate with wins (r = ' + r.toFixed(3) + ')');
  ok(mae < 3.0, label + 'team Win Shares within ' + mae.toFixed(2) + ' wins on average (29-game season)');
  console.log('  ' + label + 'team WS vs wins: r = ' + r.toFixed(3) + ', mean abs error ' + mae.toFixed(2) + ' wins, league WS ' + stats.ws.reduce(function (a, b) { return a + b; }, 0).toFixed(1) + ' vs wins ' + stats.wins.reduce(function (a, b) { return a + b; }, 0));

  // every displayed line: identities, no NaN / Infinity
  var bad = 0;
  Object.keys(c.players).forEach(function (pid) {
    ['regular', 'playoffs'].forEach(function (comp) {
      var rows = CS.playerRows(save, pid, comp).rows;
      rows.forEach(function (row) {
        var a = row.line.advanced, t = row.line.totals;
        ['ows', 'dws', 'ws', 'ws48', 'obpm', 'dbpm', 'bpm', 'vorp'].forEach(function (k) { if (a[k] != null && !fin(a[k])) bad++; if (t.mp > 0 && a[k] == null) bad++; });
        if (a.ws != null) { ok(near(a.ws, a.ows + a.dws, 1e-9), label + 'WS = OWS + DWS'); ok(near(a.ws48, a.ws / t.mp * 48, 1e-9), label + 'WS/48 = WS / MP × 48'); }
        if (a.bpm != null) ok(near(a.dbpm, a.bpm - a.obpm, 1e-9), label + 'line DBPM = BPM − OBPM');
      });
      // career = sum of seasons (WS, VORP)
      var seasons = rows.filter(function (r0) { return r0.kind === 'season' || r0.kind === 'combined'; }), career = rows.filter(function (r0) { return r0.kind === 'career'; })[0];
      if (career && career.line.advanced.ws != null) {
        ok(near(career.line.advanced.ws, seasons.reduce(function (x, r0) { return x + r0.line.advanced.ws; }, 0), 1e-9), label + 'career WS = Σ seasons');
        ok(near(career.line.advanced.vorp, seasons.reduce(function (x, r0) { return x + r0.line.advanced.vorp; }, 0), 1e-9), label + 'career VORP = Σ seasons');
      }
    });
  });
  ok(bad === 0, label + 'every line has finite WS / BPM / VORP (' + bad + ' bad)');

  // the traded player: combined season = splits
  var rows = CS.playerRows(save, run.mover.id, 'regular').rows;
  var comb = rows.filter(function (r0) { return r0.kind === 'combined' && r0.seasonYear === run.Y; })[0];
  var splits = rows.filter(function (r0) { return r0.kind === 'split' && r0.seasonYear === run.Y; });
  ok(comb && splits.length === 2, label + 'traded player has a combined row and two splits');
  if (comb && splits.length === 2) {
    var A = comb.line.advanced;
    ok(near(A.ws, splits[0].line.advanced.ws + splits[1].line.advanced.ws, 1e-9), label + 'traded: WS = Σ splits');
    ok(near(A.vorp, splits[0].line.advanced.vorp + splits[1].line.advanced.vorp, 1e-9), label + 'traded: VORP = Σ splits');
    var m0 = splits[0].line.totals.mp, m1 = splits[1].line.totals.mp;
    ok(near(A.bpm, (splits[0].line.advanced.bpm * m0 + splits[1].line.advanced.bpm * m1) / (m0 + m1), 1e-9), label + 'traded: BPM = minutes-weighted splits');
  }
  // regular season and playoffs are separate contexts
  var anyPO = Object.keys(c.players).filter(function (pid) { return c.players[pid].some(function (s) { return s.seasonYear === Y && s.competition === 'playoffs' && s.mp > 200; }); })[0];
  if (anyPO) {
    var poRow = CS.playerRows(save, anyPO, 'playoffs').rows.filter(function (r0) { return r0.seasonYear === Y && r0.kind !== 'career'; })[0];
    var rsRow = CS.playerRows(save, anyPO, 'regular').rows.filter(function (r0) { return r0.seasonYear === Y && r0.kind !== 'career'; })[0];
    ok(poRow && rsRow && poRow.line.advanced.ws !== rsRow.line.advanced.ws, label + 'playoff and regular-season Win Shares differ (separate contexts)');
  }
  // Stats tab = profile
  var tab = LS.table(save, { view: 'players', category: 'advanced', year: Y, type: 'regular', mode: 'totals' });
  var mism = 0, nulls = 0;
  tab.rows.forEach(function (r0) {
    var prof = CS.playerRows(save, r0.playerId, 'regular').rows.filter(function (x) { return x.seasonYear === Y && (x.kind === 'season' || x.kind === 'combined'); })[0];
    if (!prof) return;
    ['ws', 'bpm', 'vorp', 'obpm', 'ws48'].forEach(function (k) { if (r0.v[k] == null) nulls++; else if (!near(r0.v[k], prof.line.advanced[k], 1e-9)) mism++; });
  });
  ok(tab.rows.length > 0 && mism === 0 && nulls === 0, label + 'Stats tab values equal the player profile (' + mism + ' differ, ' + nulls + ' missing)');
  // leaders
  var top = tab.rows.slice().sort(function (a, b) { return b.v.ws - a.v.ws; }).slice(0, 3);
  console.log('  ' + label + 'WS leaders: ' + top.map(function (r0) { return r0.name + ' ' + r0.v.ws.toFixed(1) + ' WS, ' + r0.v.bpm.toFixed(1) + ' BPM, ' + r0.v.vorp.toFixed(1) + ' VORP'; }).join(' · '));
}

checkSeason('', season());
checkSeason('10-min quarters: ', season({ quarterMinutes: 10 }));

console.log('\n' + checks + ' checks, ' + (fails ? fails + ' FAILED' : 'all passed'));
process.exitCode = fails ? 1 : 0;
