/* ==========================================================================
   HOOPS DYNASTY — All-Star Weekend PR2: selection and the All-Star Game
   (scripts/all-star.js selection, HDAllStarRules game keys, HDDynasty).
     A rules: game / team keys (defaults, limits, labels), the roster against
       the league, By Conference only with exactly two conferences big enough,
       Game Rules by default and the overrides, injury risk off by default
     B one real season to the announcement: the timeline (voting opens, first
       returns, announcement before the weekend), live voting before the
       announcement saves nothing, the vote (fans 50 / players 25 / media 25 of
       the three ranks; ranks only, never vote counts), starters by vote with a
       playable five, reserves by the coaches' (performance) vote, every pick a
       different player, sample-size rules, performance over the overall rating
     C formats (same save, today's numbers): By Conference (only that
       conference's players, dynamic names), Team Captains (the top two
       vote-getters captain, "Team <last name>"), Balanced (close on
       performance), Random (seeded, a playable five); fallback when the
       conferences can't be used; coaches (best record, conference / league,
       not in consecutive years when prevented); determinism
     D withdrawals: a selected player out on game day withdraws (still an
       All-Star), the replacement joins, a starter's spot goes to a reserve, the
       news names both; old rosters upgrade; accolades count every selection
     E the game: Game Rules length (and an override), balanced minutes, MVP
       (Game Score + a winner's share, recorded as ASMVP, news), MVP off,
       injury risk only when on, season stats untouched, energy logged, news
   Usage: node tools/validate-all-star-selection.js   (~60 s)
   ========================================================================== */
'use strict';
var R = require('path').join(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var ASR = require(R + '/scripts/all-star-rules.js');
var Sc = require(R + '/scripts/schedule.js');
var Sn = require(R + '/scripts/season.js');
var AS = require(R + '/scripts/all-star.js');
var N = require(R + '/scripts/news.js');
var Sim = require(R + '/scripts/game-sim.js');
var E = require(R + '/scripts/game-engine.js');
var Aw = require(R + '/scripts/awards.js');
var RP = require(R + '/scripts/retired-players.js');

var fails = 0, total = 0, t0 = Date.now();
function ok(c, msg) { total++; if (!c) fails++; console.log((c ? '  PASS ' : '  FAIL ') + msg); }
function rules(x) { return Object.assign({}, D.DEFAULT_RULES, x || {}); }
function make(seed, r) { var s = D.createDynasty({ leagueName: 'All-Star Check', gmName: 'All-Star GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'ass-' + seed, rules: rules(r) }, F); Sc.ensure(s); return s; }
function clone(s) { return JSON.parse(JSON.stringify(s)); }
function ids(t) { return t.starters.concat(t.reserves); }
function grp(s, id) { var p = AS.player(s, id); return p && (p.position === 'PG' || p.position === 'SG') ? 'back' : 'front'; }
function allIds(g) { var o = []; g.teams.forEach(function (t) { o = o.concat(ids(t)); }); return o; }
function unique(a) { var u = {}; return a.every(function (x) { if (u[x]) return false; u[x] = 1; return true; }); }

console.log('A. Rules');
var v0 = ASR.validate({});
ok(v0.values.allStarRoster === 12 && v0.values.allStarFormat === 'conference' && v0.values.allStarCoachRepeat === 'prevent' && v0.values.allStarMvp === 'on' &&
  v0.values.allStarInjuryRisk === 'off' && v0.values.allStarQuarter === 'league' && v0.values.allStarOvertime === 'league' && v0.values.allStarDefense === 'relaxed', 'defaults: 12 players, By Conference, no consecutive coaches, MVP on, injuries off, Game Rules length, relaxed');
ok(ASR.validate({ allStarRoster: 7 }).errors.allStarRoster && ASR.validate({ allStarRoster: 16 }).errors.allStarRoster && !ASR.validate({ allStarRoster: 15 }).errors.allStarRoster, 'roster 8–15');
ok(ASR.validate({ allStarQuarter: 13 }).errors.allStarQuarter && !ASR.validate({ allStarQuarter: 10 }).errors.allStarQuarter && ASR.validate({ allStarOvertime: 6 }).errors.allStarOvertime, 'quarter 1–12, overtime 1–5 or the Game Rules');
ok(ASR.validate({ allStarFormat: 'gender' }).errors.allStarFormat && ASR.validate({ allStarDefense: 'x' }).errors.allStarDefense, 'unknown format / intensity rejected (no gender split)');
var two = [{ id: 'a', name: 'North Conference', teamIds: ['1', '2', '3', '4'] }, { id: 'b', name: 'South Conference', teamIds: ['5', '6', '7', '8'] }];
var tms8 = ['1', '2', '3', '4', '5', '6', '7', '8'].map(function (id) { return { id: id, conference: Number(id) <= 4 ? 'a' : 'b' }; });
ok(ASR.conferenceUnavailable(rules(), { conferences: two, teams: tms8, rosterSize: 13 }) === null, 'two conferences of 4 teams: By Conference available');
ok(/exactly two/.test(ASR.conferenceUnavailable(rules(), { conferences: two.concat([{ id: 'c', name: 'C', teamIds: [] }]), teams: tms8, rosterSize: 13 })), 'three conferences: unavailable, explained');
ok(/exactly two/.test(ASR.conferenceUnavailable(rules(), { conferences: [], teams: tms8, rosterSize: 13 })), 'no conferences: unavailable');
var tiny = [{ id: 'a', name: 'North Conference', teamIds: ['1'] }, { id: 'b', name: 'South Conference', teamIds: ['2', '3', '4', '5', '6', '7', '8'] }];
ok(/North Conference/.test(ASR.conferenceUnavailable(rules(), { conferences: tiny, teams: tms8, rosterSize: 13 })), 'a one-team conference can’t supply 12 All-Stars');
var sp = ASR.selectionProblem(rules({ allStarFormat: 'conference' }), { conferences: tiny, teams: tms8, rosterSize: 13 });
ok(sp && sp.key === 'allStarFormat' && /Team Captains/.test(sp.text), 'selectionProblem: By Conference refused with the alternatives');
ok(!ASR.selectionProblem(rules({ allStarFormat: 'balanced' }), { conferences: tiny, teams: tms8, rosterSize: 13 }), 'league-wide formats fine there');
var sp2 = ASR.selectionProblem(rules({ allStarRoster: 15, allStarFormat: 'random' }), { conferences: [], teams: tms8.slice(0, 4), rosterSize: 13 });
ok(sp2 && sp2.key === 'allStarRoster', 'roster too big for a 4-team league refused');
var g0 = ASR.gameRules(rules({ quarterMinutes: 10, overtimeMinutes: 4 }));
ok(g0.quarterMinutes === 10 && g0.otSeconds === 240 && g0.injuries === 0 && g0.foulLimit === 99, 'Game Rules length by default (10 / 4), nobody fouls out, injuries off');
var g1 = ASR.gameRules(rules({ quarterMinutes: 10, allStarQuarter: 12, allStarOvertime: 3, allStarDefense: 'competitive', allStarInjuryRisk: 'on' }));
ok(g1.quarterMinutes === 12 && g1.otSeconds === 180 && g1.injuries === ASR.INJURY_SHARE && g1.injuries < 1 && g1.coach.pace < ASR.STYLES.relaxed.coach.pace, 'overrides: 12-minute quarters, 3-minute OT, competitive slower and tougher, reduced injury rate');
ok(!Object.keys(D.validateRules(rules({ allStarFormat: 'captains', allStarRoster: 10 })).errors).length, 'HDDynasty.validateRules accepts the game keys');

console.log('B. A season to the announcement');
var s = make('main'), Y = s.calendar.seasonYear, tl = AS.timeline(s, Y);
ok(tl && Sn.compareDates(tl.votingOpens, tl.announce) < 0 && Sn.compareDates(tl.announce, tl.rising) < 0 && tl.returns && Sn.compareDates(tl.returns, tl.announce) < 0, 'timeline: voting opens → first returns → announcement → weekend');
ok(AS.voting(s, Y).status === 'upcoming', 'before voting opens: upcoming, no results');
var openSeen = false, live = null;
while (Sn.compareDates(s.calendar.currentDate, tl.announce) < 0) {
  if (!live && Sn.compareDates(s.calendar.currentDate, tl.returns) >= 0) { live = AS.voting(s, Y); ok(live.status === 'open' && live.pools.length === 2 && !(s.allStar.seasons[Y] && s.allStar.seasons[Y].rosters), 'live voting results before the announcement; rosters not finalized'); }
  Sim.advanceDay(s);
  if (!openSeen && N.latest(s).some(function (n) { return n.headline === 'All-Star voting is officially underway.'; })) openSeen = true;
}
ok(openSeen, 'news: "All-Star voting is officially underway."');
var lead = N.latest(s).filter(function (n) { return /leads the .* in All-Star fan voting\./.test(n.headline); });
ok(lead.length === 2 && /Eastern Conference|Western Conference/.test(lead[0].headline), 'news: each conference’s fan-vote leader (' + (lead[0] ? lead[0].headline : '—') + ')');
var before = clone(s);                                  // the morning of the announcement
Sim.advanceDay(s);
var ro = s.allStar.seasons[Y].rosters;
ok(ro && ro.version === 2 && ro.chosenOn === tl.announce && ro.format === 'conference', 'rosters announced on the announcement date (v2, By Conference)');
ok(ro.teams.length === 2 && ro.teams.every(function (t) { return t.starters.length + t.reserves.length === 12; }) && unique(allIds(ro).concat(ro.withdrawals.map(function (w) { return w.playerId; }))), 'two 12-player teams, every selection a different player');
var pools = ro.votes.pools;
ok(pools.length === 2 && pools.every(function (p) { return p.rows.every(function (r) { return Math.abs(r.score - (0.5 * r.fanRank + 0.25 * r.playerRank + 0.25 * r.mediaRank)) < 0.006 && r.votes === undefined; }); }), 'vote score = 50% fans + 25% players + 25% media ranks; no vote counts stored');
var origStarters = ro.selections.filter(function (x) { return x.role === 'starter'; });
ok(origStarters.length === 10, '10 original starters');
// the starters are the top vote-getters (two backcourt + three frontcourt per conference)
var topOk = pools.every(function (pl) {
  var st = origStarters.filter(function (x) { return x.team === pl.key; }).map(function (x) { return x.playerId; });
  var back = pl.rows.filter(function (r) { return grp(s, r.id) === 'back'; }).slice(0, 2).map(function (r) { return r.id; });
  var front = pl.rows.filter(function (r) { return grp(s, r.id) === 'front'; }).slice(0, 3).map(function (r) { return r.id; });
  return back.concat(front).every(function (id) { return st.indexOf(id) !== -1; });
});
ok(topOk, 'starters: the top two backcourt and top three frontcourt vote-getters in each conference');
ok(ro.teams.every(function (t) { var b = t.starters.filter(function (id) { return grp(s, id) === 'back'; }).length; return b >= 1 && t.starters.length - b >= 2; }), 'every starting five playable (guards and frontcourt)');
var tc = {}; s.teams.forEach(function (t) { tc[t.id] = t.conference; });
ok(ro.selections.every(function (x) { return x.role === 'replacement' || tc[x.teamId] === x.team; }), 'By Conference: each team only from its conference');
ok(ro.teams.map(function (t) { return t.name; }).join('|') === s.league.conferences.map(function (c) { return c.name + ' All-Stars'; }).join('|'), 'team names from the league’s conference names (' + ro.teams.map(function (t) { return t.name; }).join(', ') + ')');
var perf = AS.performance(before, Y), byP = {}; perf.rows.forEach(function (r) { byP[r.id] = r; });
var minG = Math.ceil(AS.CONFIG.sample.games * perf.maxGp);
ok(ro.selections.filter(function (x) { return x.role !== 'replacement'; }).every(function (x) { var r = byP[x.playerId]; return r && r.g >= minG && r.mpg >= AS.CONFIG.sample.mpg; }), 'every selection meets the sample size (' + minG + '+ games of ' + perf.maxGp + ', ' + AS.CONFIG.sample.mpg + '+ mpg)');
var sel = {}; ro.selections.forEach(function (x) { sel[x.playerId] = 1; });
var selP = perf.rows.filter(function (r) { return sel[r.id]; }), unP = perf.rows.filter(function (r) { return !sel[r.id] && r.g >= minG; });
function avg(a, f) { return a.reduce(function (x, r) { return x + f(r); }, 0) / Math.max(1, a.length); }
ok(avg(selP, function (r) { return r.perf; }) > avg(unP, function (r) { return r.perf; }) + 1, 'All-Stars far outperform the rest');
// performance beats the rating: ranked by overall, some top-24 players stay home, and those chosen outplay them
var byOvr = s.players.filter(function (p) { return p.teamId; }).sort(function (a, b) { return b.overall - a.overall; }).slice(0, 24);
var snubbed = byOvr.filter(function (p) { return !sel[p.id] && byP[p.id]; });
ok(snubbed.length > 0, 'not just the 24 highest-rated players (' + snubbed.length + ' of them left out on performance)');
// reserves follow the coaches' vote (performance + a little team success), by conference and position group
var resOk = ro.teams.every(function (t) {
  var res = ro.selections.filter(function (x) { return x.team === t.key && x.role === 'reserve'; }).map(function (x) { return byP[x.playerId]; });
  var left = perf.rows.filter(function (r) { return !sel[r.id] && tc[r.teamId] === t.conference && r.g >= minG && r.mpg >= AS.CONFIG.sample.mpg; });
  var I = require(R + '/scripts/injuries.js'), dt = AS.dates(before, Y);
  left = left.filter(function (r) { return !I.isOut(before, AS.player(before, r.id), dt.sunday); });
  var cv = function (r) { return r.perf + AS.CONFIG.coachesTeam * r.teamZ; };
  var worst = Math.min.apply(null, res.map(cv)), best = Math.max.apply(null, left.map(cv).concat([-99]));
  return best <= worst + 1.2;                       // position quotas can pass over a slightly better player
});
ok(resOk, 'reserves chosen by the coaches’ vote (nobody far better left out)');
ok(N.latest(s).some(function (n) { return /^Starters named for the \d{4} Eastern Conference All-Stars: /.test(n.headline); }) && N.latest(s).some(function (n) { return /^All-Star reserves named for the /.test(n.headline); }), 'news: starters and reserves announced');
ok(ro.teams.every(function (t) { return t.coach && t.coach.coachId; }), 'a coach for each team');
var C = require(R + '/scripts/coaches.js'), recs = Aw.teamRecords(before, Y);
var coachOk = ro.teams.every(function (t) {
  var best = before.teams.filter(function (x) { return x.conference === t.conference; }).sort(function (a, b) { return recs.teams[b.id].winPct - recs.teams[a.id].winPct || recs.teams[b.id].w - recs.teams[a.id].w || a.id.localeCompare(b.id); })[0];
  return t.coach.teamId === best.id && t.coach.coachId === C.forTeam(before, best.id).id;
});
ok(coachOk, 'coaches: the head coach of the best record in each conference (' + ro.teams.map(function (t) { return t.coach.name + ' ' + t.coach.record; }).join(', ') + ')');
ok(AS.voting(s, Y).status === 'final', 'after the announcement: the frozen final vote');

console.log('C. Formats');
function choose(r) { var c = clone(before); Object.assign(c.league.rules, r); return { s: c, g: AS.chooseGame(c, Y) }; }
var cap = choose({ allStarFormat: 'captains' }), lp = cap.g.board[0].rows;
ok(cap.g.format === 'captains' && cap.g.board.length === 1, 'Team Captains: one league-wide vote');
ok(cap.g.teams[0].captainId === lp[0].id && cap.g.teams[1].captainId === lp[1].id, 'captains: the top two vote-getters');
ok(cap.g.teams.every(function (t) { return t.name === 'Team ' + AS.player(cap.s, t.captainId).lastName || t.name === 'Team ' + AS.player(cap.s, t.captainId).firstName + ' ' + AS.player(cap.s, t.captainId).lastName; }), 'named "Team <captain>" (' + cap.g.teams.map(function (t) { return t.name; }).join(' vs. ') + ')');
ok(cap.g.teams.every(function (t) { return t.starters.length === 5 && t.reserves.length === 7 && t.starters[0] === t.captainId; }) && unique(allIds(cap.g)), 'captains: 5 + 7 each, captain starts, no duplicates');
ok(cap.g.teams.every(function (t) { var b = t.starters.filter(function (id) { return grp(cap.s, id) === 'back'; }).length; return b >= 1 && b <= 3; }), 'captains draft by position (each five has 1–3 guards)');
var bal = choose({ allStarFormat: 'balanced' }), bp = AS.performance(bal.s, Y), bm = {}; bp.rows.forEach(function (r) { bm[r.id] = r.perf; });
var sums = bal.g.teams.map(function (t) { return ids(t).reduce(function (a, id) { return a + (bm[id] || 0); }, 0); });
ok(bal.g.teams.every(function (t) { return t.starters.length === 5 && t.reserves.length === 7; }) && unique(allIds(bal.g)) && Math.abs(sums[0] - sums[1]) < 0.6, 'Balanced: 5 + 7 each, performance totals within 0.6 (' + sums.map(function (x) { return x.toFixed(2); }).join(' / ') + ')');
ok(bal.g.teams.map(function (t) { return t.name; }).join() === 'Team Red,Team Blue', 'Balanced teams named Team Red / Team Blue');
var rnd = choose({ allStarFormat: 'random' }), rnd2 = choose({ allStarFormat: 'random' });
ok(JSON.stringify(rnd.g.teams) === JSON.stringify(rnd2.g.teams), 'Random: seeded (the same save picks the same teams)');
ok(rnd.g.teams.every(function (t) { var b = t.starters.filter(function (id) { return grp(rnd.s, id) === 'back'; }).length; return t.starters.length === 5 && b >= 1 && 5 - b >= 2; }) && unique(allIds(rnd.g)), 'Random: a playable five each, no duplicates');
var sameSel = allIds(rnd.g).slice().sort().join() === allIds(bal.g).slice().sort().join();
ok(sameSel, 'league-wide formats pick the same 24 on merit; only the split differs');
var r12 = choose({ allStarFormat: 'balanced', allStarRoster: 10 });
ok(r12.g.teams.every(function (t) { return t.starters.length === 5 && t.reserves.length === 5; }), 'roster size 10: 5 starters + 5 reserves');
var fb = clone(before); fb.league.conferences = fb.league.conferences.concat([{ id: 'third', name: 'Third Conference', teamIds: [] }]);
var fg = AS.chooseGame(fb, Y);
ok(fg.format === 'balanced' && /exactly two/.test(fg.note || ''), 'conferences unusable at selection time: league-wide Balanced, with the reason recorded');
ok(JSON.stringify(AS.chooseGame(clone(before), Y).teams) === JSON.stringify(AS.chooseGame(clone(before), Y).teams), 'selection is deterministic');
// coaches can't repeat in consecutive years when prevented
var rp = clone(before); rp.allStar.seasons[Y - 1] = { results: {}, rosters: { version: 2, teams: ro.teams.map(function (t) { return { key: t.key, coach: t.coach, starters: [], reserves: [] }; }), selections: [] } };
var rg = AS.chooseGame(rp, Y);
ok(rg.teams.every(function (t, i) { return t.coach && t.coach.coachId !== ro.teams[i].coach.coachId; }), 'no consecutive-year coaches: last year’s coaches passed over');
Object.assign(rp.league.rules, { allStarCoachRepeat: 'allow' });
ok(AS.chooseGame(rp, Y).teams.every(function (t, i) { return t.coach.coachId === ro.teams[i].coach.coachId; }), 'repeats allowed: the best records coach again');
var lc = choose({ allStarFormat: 'captains' }).g.teams;
var top2 = before.teams.slice().sort(function (a, b) { return recs.teams[b.id].winPct - recs.teams[a.id].winPct || recs.teams[b.id].w - recs.teams[a.id].w || a.id.localeCompare(b.id); }).slice(0, 2).map(function (t) { return t.id; });
ok(lc.map(function (t) { return t.coach.teamId; }).join() === top2.join(), 'league-wide formats: the two best records coach');

console.log('D. Withdrawals and history');
var w = clone(s), wr = w.allStar.seasons[Y].rosters, tm = wr.teams[0], victim = tm.starters[1], dt = AS.dates(w, Y);
var vp = AS.player(w, victim); vp.injury = { code: 'ankle-sprain', side: 'left', date: w.calendar.currentDate, returnDate: Sn.addDays(dt.sunday, 5) };
var nW = wr.withdrawals.length, nS = wr.selections.length;
AS.checkWithdrawals(w, Y);
var wd = wr.withdrawals[nW];
ok(wd && wd.playerId === victim && wd.reason === 'injury' && ids(tm).indexOf(victim) === -1, 'an injured starter withdraws and leaves the team');
ok(tm.starters.length === 5 && tm.starters.indexOf(wd.promotedId) !== -1, 'a reserve moves into the starting five');
ok(wd.replacementId && tm.reserves.indexOf(wd.replacementId) !== -1 && wr.selections.length === nS + 1 && wr.selections[nS].role === 'replacement' && wr.selections[nS].for === victim, 'a replacement is named and joins the reserves');
ok(AS.selectedIn(w.allStar.seasons[Y]).indexOf(victim) !== -1 && AS.selectedIn(w.allStar.seasons[Y]).indexOf(wd.replacementId) !== -1, 'both keep the All-Star selection (history)');
var rn = N.latest(w).filter(function (n) { return n.playerIds && n.playerIds[0] === victim && /will miss the All-Star Game due to injury\. .+ has been named as (his|her|their) replacement\./.test(n.headline); });
ok(rn.length === 1, 'news: "' + (rn[0] ? rn[0].headline : '—') + '"');
AS.checkWithdrawals(w, Y);
ok(wr.withdrawals.length === nW + 1, 'withdrawals are processed once');
var old = { chosenOn: '2026-01-01', east: ro.teams[0].starters.concat(ro.teams[0].reserves), west: ro.teams[1].starters.concat(ro.teams[1].reserves), rising: ro.rising, three: [], dunk: [], skills: [] };
var up = AS.upgradeRosters(s, clone(old), Y);
ok(up.version === 2 && up.teams.length === 2 && up.teams[0].starters.length === 5 && up.selections.length === 24 && !up.east, 'older east / west rosters upgrade (first five start)');
ok(AS.selectedIn({ rosters: old }).length === 24 && AS.selectedIn({ rosters: up }).length === 24, 'selections read from both shapes');
var hs = clone(w); var asOf = RP.allStarsOf ? RP.allStarsOf(hs, Y) : null;
ok(!asOf || (asOf[victim] && asOf[wd.replacementId]), 'accolades: withdrawn and replacement both count as All-Stars');
var mig = clone(s); mig.allStar.seasons[Y].rosters = clone(old); mig.schemaVersion = 64;
var mres = D.migrate(mig), mr = ((mres && mres.allStar) ? mres : mig).allStar.seasons[Y].rosters; ok(mr.version === 2 && mr.selections.length === 24, 'migration 64 → 65 upgrades stored rosters');

console.log('E. The game');
var g = clone(s);
while (g.calendar.currentDate < AS.dates(g, Y).sunday) Sim.advanceDay(g);
var csBefore = JSON.stringify(g.careerStats.players);
var st = AS.startGame(g, 'game');
ok(st.rules.periodSec === 60 * (g.league.rules.quarterMinutes || 12) && !st.asInj, 'Game Rules length; injury risk off by default');
var mins = AS.teamsFor(g, Y, 'game').map(function (t) { return t.minutes.reduce(function (a, b) { return a + b; }, 0); });
ok(mins.every(function (m) { return Math.abs(m - 20 * st.rules.periodSec / 60) < 0.01; }), 'playing time sums to the regulation minutes');
var tf = AS.teamsFor(g, Y, 'game')[0];
ok(Math.max.apply(null, tf.minutes) / Math.min.apply(null, tf.minutes) < 1.6, 'balanced minutes (starters a little more)');
E.run(st, 'end');
var res = AS.finishGame(g, st).result;
ok(res && res.score[0] !== res.score[1] && res.winner, 'a result with a winner (' + res.winner + ' ' + Math.max.apply(null, res.score) + '–' + Math.min.apply(null, res.score) + ')');
var GL = require(R + '/scripts/game-log.js'), box = GL.box(GL.get(g, st.gameId));
var win = st.score[0] > st.score[1] ? 0 : 1, best = null;
box.forEach(function (bt, t) { bt.lines.forEach(function (l) { if (!l.played) return; var v = Aw.gameScore(l) + (t === win ? AS.CONFIG.mvpWinBonus : 0); if (!best || v > best.v) best = { v: v, id: l.playerId }; }); });
ok(res.mvp && res.mvp.playerId === best.id, 'MVP: best Game Score with the winning-team share');
ok((g.careerStats.awards[res.mvp.playerId] || []).some(function (a) { return a.code === 'ASMVP' && a.seasonYear === Y; }), 'MVP recorded on the career (ASMVP)');
ok(N.latest(g).some(function (n) { return /has been named the \d{4} All-Star Game MVP after recording \d+ points, \d+ rebounds and \d+ assists\./.test(n.headline); }), 'news: MVP honors');
ok(N.latest(g).some(function (n) { return /^The .+ All-Stars defeat the .+ All-Stars \d+–\d+\.$/.test(n.headline); }), 'news: the result');
ok(JSON.stringify(g.careerStats.players) === csBefore, 'season and career stats untouched by the All-Star Game');
var ep = g.players.filter(function (p) { return p.condition && p.condition.log && p.condition.log.some(function (l) { return l.g === st.gameId; }); });
ok(ep.length >= 16, 'fatigue from actual participation logged (' + ep.length + ' players)');
var heads = N.latest(g).map(function (n) { return n.headline; });
ok(unique(heads.filter(function (h) { return /All-Star/.test(h); })), 'no duplicate All-Star news');
var g2 = clone(s);
Object.assign(g2.league.rules, { allStarMvp: 'off', allStarInjuryRisk: 'on', allStarQuarter: 10 });
while (g2.calendar.currentDate < AS.dates(g2, Y).sunday) Sim.advanceDay(g2);
var st2 = AS.startGame(g2, 'game');
ok(st2.rules.periodSec === 600 && st2.asInj === ASR.INJURY_SHARE, 'override: 10-minute quarters; injury risk on at a reduced rate');
E.run(st2, 'end');
var r2 = AS.finishGame(g2, st2).result;
ok(r2.mvp === null && !N.latest(g2).some(function (n) { return /All-Star Game MVP/.test(n.headline); }), 'MVP off: no MVP, no MVP news');
ok(AS.finishGame(g2, st2).recorded === false, 'a game is recorded once');

console.log('\n' + (total - fails) + '/' + total + ' checks passed in ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
process.exit(fails ? 1 : 0);
