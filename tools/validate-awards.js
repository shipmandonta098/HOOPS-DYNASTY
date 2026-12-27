#!/usr/bin/env node
/* Dev tool: season awards (scripts/awards.js).
     A) An 82-game men's league, a full season and part of the next:
        · races: at most 10 per award, no duplicates, only eligible candidates
          (provisional during the season, the season's requirements at the end),
          snapshots after completed game days, movement = previous rank − new rank,
          NEW for entries, both rising and falling seen, an update is once per date
          (reading the tab / calling again changes nothing)
        · rookies: first professional season (age is no factor; earlier league games
          disqualify); Sixth Man: more games off the bench than starts
        · MIP: off in the inaugural season ("begins next season"), ranked in the
          second season against last season's line, never rookies
        · COTY: preseason expectation, tenure attribution after a coaching change;
          EOTY: no preference for the user's team
        · finalization when the last regular-season game ends: winners, awards on the
          player / coach / GM records, events, news; idempotent; playoffs change nothing
        · history kept into the next season; save / load; the 32 → 33 migration
        · All-Defensive Teams from the position-adjusted DPOY ranking; the DPOY race stays league-wide
        · All-Rookie Teams: the final ROY top 10, two teams of five
     B) A 29-game women's league: requirements scale, "Sixth Woman of the Year" / 6WOY;
        a mixed league: "Sixth Player of the Year" / 6POY.
     node tools/validate-awards.js */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var A = require('../scripts/awards.js');
var CS = require('../scripts/career-stats.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; }
function mk(name, fr, rules) { return D.createDynasty({ leagueName: name, gmName: 'Dev GM', inauguralYear: '2026', franchiseId: fr, rules: rules }, F); }
function json(o) { return JSON.stringify(o); }

console.log('A) 82-game league');
var save = mk('Award League', 'fr-004');
var Y = save.calendar.seasonYear, sr = save.awards.seasons[Y];
ok(D.validateDynasty(save).valid && !!sr && !!sr.expected && Object.keys(sr.expected).length === save.teams.length, 'new dynasty: award record and preseason expectations for every team');

var snaps = [], up = 0, down = 0, news = 0, moveOk = true, dupOk = true, sizeOk = true, eligOk = true, rookieOk = true, sixthOk = true, days = 0;
var upd = A.update;
A.update = function (sv, date) {
  var before = {};
  A.RACES.forEach(function (k) { var r = sv.awards.seasons[sv.calendar.seasonYear].races[k]; before[k] = r ? json(r.rows) : null; });
  var did = upd.apply(this, arguments);
  if (!did) return did;
  var s = sv.awards.seasons[sv.calendar.seasonYear];
  snaps.push(date);
  A.RACES.forEach(function (k) {
    var r = s.races[k]; if (!r) return;
    if (r.rows.length > 10) sizeOk = false;
    if (new Set(r.rows.map(function (x) { return x.id; })).size !== r.rows.length) dupOk = false;
    var prev = before[k] ? JSON.parse(before[k]) : null, pr = {};
    (prev || []).forEach(function (x) { pr[x.id] = x.rank; });
    r.rows.forEach(function (x) {
      var want = prev ? (pr[x.id] == null ? 'new' : pr[x.id] - x.rank) : null;
      if (x.move !== want) moveOk = false;
      if (typeof x.move === 'number') { if (x.move > 0) up++; if (x.move < 0) down++; }
      if (k === 'ROY' && !A.isRookie(sv, x.id, sv.calendar.seasonYear)) rookieOk = false;
      if (k === 'SMOY' && !(x.gs < 0.5 * x.gp)) sixthOk = false;
      if (k !== 'COTY' && !(x.mpg >= sv.awards.settings.mpg[k])) eligOk = false;
    });
  });
  return did;
};
while (save.calendar.phase !== 'playoffs' && days < 260) {
  G.advanceDay(save); days++;
  if (days === 45) {
    // the tab only reads: a second call for the same date changes nothing
    var s45 = json(save.awards.seasons[Y].races);
    ok(A.update(save, snaps[snaps.length - 1]) === false && json(save.awards.seasons[Y].races) === s45, 'update is once per date (reading changes nothing)');
    A.view(save, Y);
    ok(json(save.awards.seasons[Y].races) === s45, 'the Awards view never recalculates');
    var mvp = save.awards.seasons[Y].races.MVP.rows;
    console.log('     day 45 MVP: ' + mvp.slice(0, 5).map(function (r) { return r.rank + '. ' + r.name + ' (' + r.move + ')'; }).join(', '));
  }
}
A.update = upd;
sr = save.awards.seasons[Y];
ok(snaps.length > 100, snaps.length + ' snapshots, one per completed game day');
ok(sizeOk && dupOk, 'top 10 at most, no duplicate candidates');
ok(moveOk, 'movement = previous rank − new rank, NEW for entries');
ok(up > 0 && down > 0, 'rising (' + up + ') and falling (' + down + ') indicators');
ok(eligOk, 'every candidate meets the minutes requirement');
ok(rookieOk, 'Rookie of the Year: first-year players only');
ok(sixthOk, 'Sixth Man: fewer starts than games off the bench');
ok(sr.races.MIP && sr.races.MIP.rows.length === 0 && sr.races.MIP.off === 'inaugural', 'MIP off in the inaugural season');

console.log('Finalization');
ok(sr.finalized && save.calendar.phase === 'playoffs', 'final results when the regular season ended (' + sr.finalDate + ')');
var finalOk = A.PLAYER_AWARDS.every(function (k) {
  var r = sr.races[k];
  if (!r || !r.final) return false;
  return r.rows.every(function (x) { return x.gp >= r.req.games && x.mpg >= r.req.mpg; });
});
ok(finalOk, 'final rankings use the season’s requirements (stored with each race)');
var W = sr.winners;
['MVP', 'DPOY', 'SMOY', 'ROY', 'COTY', 'EOTY'].forEach(function (k) { if (!W[k]) ok(false, 'winner for ' + k); });
ok(W.MVP && (save.careerStats.awards[W.MVP.id] || []).some(function (a) { return a.code === 'MVP' && a.seasonYear === Y; }), 'MVP on the player’s record (profile Awards column)');
ok(W.SMOY && W.SMOY.code === '6MOY' && (save.careerStats.awards[W.SMOY.id] || []).some(function (a) { return a.code === '6MOY'; }), 'men’s league: 6MOY');
var coach = save.coaches.items[W.COTY.id];
ok(coach && (coach.awards || []).some(function (a) { return a.code === 'COTY' && a.seasonYear === Y; }), 'COTY on the coach’s record');
ok(sr.events.length >= 6 && sr.events.filter(function (e) { return A.ALL.indexOf(e.type) !== -1; }).every(function (e) { return e.id && e.seasonYear === Y && e.type && e.winnerId && e.teamId && e.date && e.rankings.length; }), 'structured award events (id, season, type, winner, franchise, date, stats, rankings)');
var heads = save.news.items.filter(function (n) { return n.eventKey && n.eventKey.indexOf('season-award:' + Y) === 0; });
ok(heads.length === sr.events.length, heads.length + ' League News headlines: ' + heads.map(function (n) { return n.headline; }).join(' | '));
console.log('     winners: ' + Object.keys(W).map(function (k) { return k + ' ' + (W[k].name || 'front office') + ' (' + W[k].record + ')'; }).join('; '));
var cotyRows = sr.races.COTY.rows, best = cotyRows.slice().sort(function (a, b) { return b.v.winPct - a.v.winPct; })[0];
console.log('     COTY: winner ' + W.COTY.record + ' (expected ' + W.COTY.v.expWins + '), best record in the top 10 ' + best.record);
var frozen = json(sr), awardsBefore = json(save.careerStats.awards);
ok(A.finalize(save) === false && json(save.awards.seasons[Y]) === frozen, 'finalize again: nothing changes (no duplicates)');
// EOTY: the user's team gets no preference
var ctx = A.playerContext(save, Y), order1 = A.rankExecutives(save, Y, ctx).map(function (r) { return r.teamId; }).join();
var other = save.teams.filter(function (t) { return t.id !== save.userTeamId; })[0].id, keep = save.userTeamId;
save.userTeamId = other;
var order2 = A.rankExecutives(save, Y, ctx).map(function (r) { return r.teamId; }).join();
save.userTeamId = keep;
ok(order1 === order2, 'Executive of the Year ranks the same whichever team the user runs');
var n0 = 0; while (save.calendar.phase !== 'offseason' && n0 < 120) { G.advanceDay(save); n0++; }
// the playoffs change no regular-season award (the Finals MVP is added, nothing else)
var afterPo = JSON.parse(json(save.awards.seasons[Y])), fm = afterPo.finalsMvp;
delete afterPo.finalsMvp; afterPo.events = afterPo.events.filter(function (e) { return e.type !== 'FMVP'; });
var awAfter = JSON.parse(json(save.careerStats.awards));
Object.keys(awAfter).forEach(function (pid) { awAfter[pid] = awAfter[pid].filter(function (a) { return a.code !== 'FMVP'; }); if (!awAfter[pid].length) delete awAfter[pid]; });
ok(json(afterPo) === frozen && json(awAfter) === awardsBefore, 'the playoffs change no regular-season award');

console.log('All-League, All-Defensive, Finals MVP');
var sel = sr.selections;
ok(sel && sel.ALL.length === 3 && sel.DEF.length === 2 && sel.ALL.concat(sel.DEF).every(function (t) { return t.players.length === 5; }), 'three All-League and two All-Defensive teams of five');
var mvpOrder = sr.races.MVP.rows.map(function (r) { return r.id; }), dpOrder = sr.races.DPOY.rows.map(function (r) { return r.id; });
ok(json(sel.ALL[0].players.concat(sel.ALL[1].players).map(function (r) { return r.id; })) === json(mvpOrder.slice(0, 10)), 'All-League First and Second Teams = the final MVP top 10, in order');
// All-Defensive: the DPOY score with blocks, defensive rebounds, DWS and DBPM measured half against the league and half
// within the position group (guards / forwards / centers); the DPOY race itself stays league-wide
var dctx = A.playerContext(save, Y), dLeague = A.rankPlayers(save, Y, 'DPOY', true, dctx), dPos = A.rankPlayers(save, Y, 'DPOY', true, dctx, true);
var defIds = sel.DEF[0].players.concat(sel.DEF[1].players).map(function (r) { return r.id; });
ok(json(dLeague.slice(0, dpOrder.length).map(function (r) { return r.id; })) === json(dpOrder), 'the DPOY race is the league-wide ranking (no positional blend)');
ok(json(defIds) === json(dPos.slice(0, 10).map(function (r) { return r.id; })), 'All-Defensive Teams = the top 10 of the position-adjusted DPOY ranking, in order');
var guards = function (list) { return list.filter(function (r) { return r.pos === 'PG' || r.pos === 'SG'; }).length; };
ok(guards(dPos.slice(0, 10)) >= guards(dLeague.slice(0, 10)), 'the positional blend never pushes guards out (' + guards(dLeague.slice(0, 10)) + ' → ' + guards(dPos.slice(0, 10)) + ' in the top 10)');
console.log('     All-Defensive positions: ' + dPos.slice(0, 10).map(function (r) { return r.pos; }).join(' ') + ' (league-only: ' + dLeague.slice(0, 10).map(function (r) { return r.pos; }).join(' ') + ')');
var allIds = sel.ALL.reduce(function (a, t) { return a.concat(t.players.map(function (r) { return r.id; })); }, []);
ok(allIds.length === 15 && allIds.filter(function (x, i) { return allIds.indexOf(x) === i; }).length === 15, 'no player on two All-League teams');
ok(sel.ALL.concat(sel.DEF).every(function (t) { return t.players.every(function (r) { return r.gp >= A.required(save, Y, t.code.indexOf('DEF') === 0 ? 'DPOY' : 'MVP') && r.mpg >= 20; }); }), 'every selection met the eligibility rules');
ok(sel.ALL.concat(sel.DEF).every(function (t) { return t.players.every(function (r) { return (save.careerStats.awards[r.id] || []).filter(function (a) { return a.seasonYear === Y && a.code === t.code; }).length === 1; }); }), 'ALL1–3 / DEF1–2 on the players’ records, once');
ok(['ALL', 'DEF'].every(function (k) { return save.news.items.some(function (n) { return n.eventKey === 'season-award:' + Y + ':' + k && /Teams are announced/.test(n.headline) && /First Team: /.test(n.body); }); }), 'news: the team announcements');
// All-Rookie: the top 10 of the final ROY ranking (rookies only), two teams of five, on the records and in the news
var royRank = A.rankPlayers(save, Y, 'ROY', true, A.playerContext(save, Y)), rk = sel.ROOK || [];
var rookIds = rk.reduce(function (a, t) { return a.concat(t.players.map(function (r) { return r.id; })); }, []);
ok(rk.length === Math.min(2, Math.ceil(royRank.length / 5)) && json(rookIds) === json(royRank.slice(0, 10).map(function (r) { return r.id; })), 'All-Rookie Teams = the final ROY top 10, in order (' + rookIds.length + ' players)');
ok(rk.every(function (t, i) { return t.code === ['ROOK1', 'ROOK2'][i] && t.players.every(function (r) { return (save.careerStats.awards[r.id] || []).filter(function (a) { return a.seasonYear === Y && a.code === t.code; }).length === 1; }); }), 'ROOK1 / ROOK2 on every record');
ok(!rk.length || save.news.items.some(function (n) { return n.eventKey === 'season-award:' + Y + ':ROOK' && /All-Rookie Teams are announced/.test(n.headline); }), 'news: All-Rookie Teams');
var champ = save.schedule.seasons[Y].postseason.champion;
var finalsGames = save.schedule.seasons[Y].games.filter(function (g) { return g.phase === 'finals' && g.status === 'final'; });
var Log = require('../scripts/game-log.js'), tot = {};
finalsGames.forEach(function (g) { Log.statLines(Log.get(save, g.id), g.homeId === champ ? 1 : 0).forEach(function (l) { if (l.mp > 0) tot[l.playerId] = (tot[l.playerId] || 0) + A.gameScore(l); }); });
var bestF = Object.keys(tot).sort(function (a, b) { return tot[b] - tot[a]; })[0];
ok(fm && fm.id === bestF && fm.teamId === champ && fm.gp >= 1 && fm.gp <= finalsGames.length, 'Finals MVP: the champion’s top Game Score over the Finals (' + (fm && fm.name) + ', ' + (fm && fm.v.pts) + ' PPG over ' + (fm && fm.gp) + ')');
ok((save.careerStats.awards[fm.id] || []).filter(function (a) { return a.seasonYear === Y && a.code === 'FMVP'; }).length === 1, 'FMVP on the record');
ok(save.news.items.some(function (n) { return n.eventKey === 'season-award:' + Y + ':FMVP' && /is named Finals MVP/.test(n.headline); }), 'news: Finals MVP');
var fmBefore = json(save.awards.seasons[Y]);
ok(json(A.finalsMvp(save, Y)) === json(fm) && json(save.awards.seasons[Y]) === fmBefore, 'Finals MVP is decided once');
var noFm = JSON.parse(json(save)); delete noFm.awards.seasons[Y].finalsMvp;
ok(A.finalsMvp(noFm, Y).id === fm.id, 'a season that skipped it gets the same Finals MVP later (rollover)');
var noSel = JSON.parse(json(save)); delete noSel.awards.seasons[Y].selections;
ok(A.isValid(noSel) && D.validateDynasty(noSel).valid, 'older seasons without selections stay valid');
var badSel = JSON.parse(json(save)); badSel.awards.seasons[Y].selections = { XYZ: [] };
ok(!A.isValid(badSel), 'unknown selection data is rejected');

console.log('Second season');
G.startNextSeason(save);
var Y2 = save.calendar.seasonYear;
ok(save.awards.seasons[Y].finalized && !!save.awards.seasons[Y2].expected, 'last season kept; new preseason expectations');
// coaching changes mid-season: fire after 10 games (an interim takes over), hire 15 days later
var team = save.teams[3].id, Staff = require('../scripts/coaching-staff.js'), C = require('../scripts/coaches.js'), d2 = 0;
function played() { return save.schedule.seasons[Y2].games.filter(function (g) { return g.phase === 'regular' && g.status === 'final' && (g.homeId === team || g.awayId === team); }).length; }
while (played() < 10 && d2 < 200) { G.advanceDay(save); d2++; }
var head = C.forTeam(save, team), pool = Object.keys(save.coaches.items).map(function (k) { return save.coaches.items[k]; }).filter(function (c) { return c.status === 'available'; });
Staff.terminate(save, head.id, save.calendar.currentDate);
for (var i = 0; i < 15; i++) G.advanceDay(save);
var hired = pool.length ? Staff.hireHead(save, team, pool[0].id, save.calendar.currentDate, 3) : null;
for (i = 0; i < 30; i++) G.advanceDay(save);
var ten = A.coachTenures(save, Y2).filter(function (t) { return t.teamId === team; }), teamGames = played();
ok(hired && hired.done && ten.length === 3 && ten.reduce(function (a, t) { return a + t.results.length; }, 0) === teamGames && ten.some(function (t) { return t.interim; }),
  'coaching changes: games split between the fired coach, the interim and the new hire (' + ten.map(function (t) { return t.results.length; }).join(' + ') + ' = ' + teamGames + ')');
var mip = save.awards.seasons[Y2].races.MIP;
ok(mip && mip.rows.length > 0 && !mip.off, 'MIP ranked in the second season (' + (mip ? mip.rows.length : 0) + ')');
ok(mip.rows.every(function (r) { return !A.isRookie(save, r.id, Y2) && r.v.dPts != null; }), 'MIP: no rookies, compared with last season');
console.log('     MIP: ' + mip.rows.slice(0, 4).map(function (r) { return r.name + ' PTS ' + r.v.pts + ' (' + r.v.dPts + '), BPM ' + r.v.bpm + ' (' + r.v.dBpm + '), MPG ' + r.v.dMpg; }).join('; '));
// rookie rules: age is no factor; earlier league games disqualify
var vet = save.players.filter(function (p) {
  return p.teamId && (save.careerStats.players[p.id] || []).some(function (st) { return st.seasonYear < Y2 && st.competition === 'regular' && st.g > 0; });
})[0];
var keepExp = vet.experience; vet.experience = 0;
ok(A.isRookie(save, vet.id, Y2) === false, 'a player with earlier league games is not a rookie, whatever their experience field says');
vet.experience = keepExp;
var fresh = JSON.parse(JSON.stringify(save.players[0])); fresh.id = 'p-test-rookie'; fresh.experience = 0; fresh.age = 31; save.players.push(fresh);
ok(A.isRookie(save, fresh.id, Y2) === true, 'a 31-year-old first-year professional is a rookie');
save.players.pop();
ok(A.years(save).indexOf(Y) !== -1 && A.years(save).indexOf(Y2) !== -1, 'season selector lists both seasons');

console.log('Save / load and migration');
var loaded = JSON.parse(JSON.stringify(save));
ok(D.validateDynasty(loaded).valid && json(loaded.awards) === json(save.awards), 'valid after a JSON round trip, awards unchanged');
var old = JSON.parse(JSON.stringify(save)); delete old.awards; old.schemaVersion = 32;
var mig = D.migrate(old);
ok(mig.schemaVersion === D.SCHEMA_VERSION && D.validateDynasty(mig).valid && mig.awards && mig.awards.seasons[Y2] && !mig.awards.seasons[Y2].expected && !mig.awards.seasons[Y],
  'schema 32 save migrates: settings and the current season, no invented history or expectation');

console.log('B) 29-game women’s league');
var w = mk('Short League', 'fr-002', { seasonGames: 29, playerGender: 'female' });
var Yw = w.calendar.seasonYear, dw = 0;
ok(A.required(w, Yw, 'MVP') === Math.ceil(65 * 29 / 82) && A.required(w, Yw, 'ROY') === Math.ceil(41 * 29 / 82), 'requirements scale: MVP ' + A.required(w, Yw, 'MVP') + ', ROY ' + A.required(w, Yw, 'ROY') + ' of 29 games');
ok(A.label(w, 'SMOY') === 'Sixth Woman of the Year' && A.shortLabel(w, 'SMOY') === '6WOY', 'Sixth Woman of the Year');
while (w.calendar.phase !== 'playoffs' && dw < 200) { G.advanceDay(w); dw++; }
var sw = w.awards.seasons[Yw];
ok(sw.finalized && sw.races.MVP.rows.length > 0 && sw.races.MVP.rows.every(function (r) { return r.gp >= A.required(w, Yw, 'MVP') && r.gp <= 29; }), 'final MVP race: everyone met the scaled requirement, regular-season games only');
ok(sw.winners.SMOY && sw.winners.SMOY.code === '6WOY' && (w.careerStats.awards[sw.winners.SMOY.id] || []).some(function (a) { return a.code === '6WOY'; }), '6WOY on the winner’s record');
ok(D.validateDynasty(w).valid, 'valid save');
var mixed = mk('Mixed League', 'fr-005', { seasonGames: 29, playerGender: 'mixed' });
ok(A.label(mixed, 'SMOY') === 'Sixth Player of the Year' && A.code(mixed, 'SMOY') === '6POY' && A.shortLabel(mixed, 'SMOY') === '6POY', 'mixed league: Sixth Player of the Year / 6POY');

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nAll award checks passed');
process.exit(fails ? 1 : 0);
