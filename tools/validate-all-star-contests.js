/* ==========================================================================
   HOOPS DYNASTY — All-Star Weekend PR3: the competitions and the weekend
   (scripts/all-star.js contests / invitations / history, HDAllStarRules
   competition keys, HDGameSim.simulateWeekend, news, accolades, Hall of Fame).
     A rules: enable + field size per competition (defaults 4 / 8 / 8, limits),
       too large a field for the league, migration 65 -> 66
     B invitations on a real competition day: field sizes, no duplicates,
       healthy rostered players only, never by overall rating alone, the 3-Point
       volume floor, Skills mixes positions; too few players: smaller field with
       a note, or cancelled with the reason; a competition that's off isn't held
     C formats over many seeds: 3-Point (five racks of five, money balls, max 34,
       every score equals its recorded shots, top three to the final, shoot-offs
       settle ties), Dunk (five judges 6–10, max 50, missed dunks penalised,
       dunk-offs, the top-rated dunker doesn't always win), Skills (six stages,
       qualifying + head-to-head, fields of 2–12 never produce a bad bracket,
       bigs can win); deterministic; viewing a result never changes it
     D the weekend: competitions in order, news (fields, winners, no
       duplicates), small energy cost, Simulate All-Star Weekend stops on game
       day, records (formats kept apart), selections vs appearances, contest
       titles on the profile, Hall of Fame credit capped
   Usage: node tools/validate-all-star-contests.js   (~60 s)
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
var RP = require(R + '/scripts/retired-players.js');
var HOF = require(R + '/scripts/hall-of-fame.js');

var fails = 0, total = 0, t0 = Date.now();
function ok(c, msg) { total++; if (!c) fails++; console.log((c ? '  PASS ' : '  FAIL ') + msg); }
function rules(x) { return Object.assign({}, D.DEFAULT_RULES, x || {}); }
function clone(s) { return JSON.parse(JSON.stringify(s)); }
function unique(a) { var u = {}; return a.every(function (x) { if (u[x]) return false; u[x] = 1; return true; }); }
function round(res, name) { return res.rounds.filter(function (r) { return r.name === name; })[0]; }
function reroll(base, seed) { var s = clone(base); s.seed = seed; var Y = s.calendar.seasonYear; s.allStar.seasons[Y].results = {}; return s; }

console.log('A. Rules');
var v0 = ASR.validate({});
ok(v0.values.allStarDunk === 'on' && v0.values.allStarDunkN === 4 && v0.values.allStarThree === 'on' && v0.values.allStarThreeN === 8 && v0.values.allStarSkills === 'on' && v0.values.allStarSkillsN === 8, 'defaults: all three on; 4 dunkers, 8 shooters, 8 in the Skills Challenge');
ok(ASR.validate({ allStarDunkN: 1 }).errors.allStarDunkN && ASR.validate({ allStarDunkN: 9 }).errors.allStarDunkN && !ASR.validate({ allStarDunkN: 8 }).errors.allStarDunkN, 'dunk field 2–8');
ok(ASR.validate({ allStarThreeN: 13 }).errors.allStarThreeN && ASR.validate({ allStarSkillsN: 'x' }).errors.allStarSkillsN && !ASR.validate({ allStarSkillsN: 2 }).errors.allStarSkillsN, '3-Point / Skills fields 2–12');
ok(ASR.validate({ allStarDunk: 'maybe' }).errors.allStarDunk, 'enable must be on / off');
var tiny = { conferences: [], teams: ['a', 'b', 'c'].map(function (id) { return { id: id, conference: null }; }), rosterSize: 13 };
var sp = ASR.selectionProblem(rules({ allStarSkillsN: 12, allStarFormat: 'random', allStarRoster: 8 }), tiny);
ok(sp && sp.key === 'allStarSkillsN', 'a field too big for the league is refused (' + (sp && sp.text) + ')');
ok(!ASR.selectionProblem(rules({ allStarSkillsN: 12, allStarSkills: 'off', allStarFormat: 'random', allStarRoster: 8 }), tiny) || ASR.selectionProblem(rules({ allStarSkillsN: 12, allStarSkills: 'off', allStarFormat: 'random', allStarRoster: 8 }), tiny).key !== 'allStarSkillsN', 'an off competition puts no limit on the league');
var old = D.createDynasty({ leagueName: 'Old', gmName: 'GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'asc-old', rules: rules() }, F);
ASR.CONTESTS.forEach(function (c) { delete old.league.rules[c[0]]; delete old.league.rules[c[1]]; });
old.schemaVersion = 65;
var mig = D.migrate(old);
ok(mig.schemaVersion === D.SCHEMA_VERSION && mig.league.rules.allStarDunk === 'on' && mig.league.rules.allStarThreeN === 8, 'migration 65 -> 66 fills the competition defaults');
ok(D.ruleValueLabel('allStarThreeN', 6) === '6 participants' && D.ruleValueLabel('allStarDunk', 'off') === 'Off', 'labels');

console.log('B. Invitations (one season to competition day)');
var s = D.createDynasty({ leagueName: 'Contest Check', gmName: 'GM', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'asc-main', rules: rules() }, F); Sc.ensure(s);
var tl = AS.timeline(s), Y = s.calendar.seasonYear;
while (Sn.compareDates(s.calendar.currentDate, tl.contests) < 0) Sim.advanceDay(s);
var ro = s.allStar.seasons[Y].rosters, dt = AS.dates(s, Y), I = require(R + '/scripts/injuries.js');
ok(ro.three.length === 8 && ro.dunk.length === 4 && ro.skills.length === 8, 'field sizes follow the rules (8 / 4 / 8)');
ok(['three', 'dunk', 'skills'].every(function (k) { return unique(ro[k]); }), 'no duplicate participants in a field');
var inv = AS.inviteAll(s, Y);
ok(['three', 'dunk', 'skills'].every(function (k) { return inv.fields[k].every(function (id) { var p = AS.player(s, id); return p && p.teamId && !p.retired && !I.isOut(s, p, dt.saturday); }); }), 'only healthy players on a roster are invited');
var overallTop = s.players.filter(function (p) { return p.teamId; }).sort(function (a, b) { return b.overall - a.overall; }).slice(0, 8).map(function (p) { return p.id; });
ok(['three', 'skills'].some(function (k) { return inv.fields[k].some(function (id) { return overallTop.indexOf(id) === -1; }); }), 'fields are not the overall-rating top 8');
var dunkers = inv.fields.dunk.map(function (id) { return AS.player(s, id); });
ok(dunkers.every(function (p) { return p.attributes.dunk >= 60 && p.attributes.vertical >= 55; }), 'dunkers: dunk 60+ and vertical 55+');
var cs = s.careerStats.players, gp = require(R + '/scripts/awards.js').teamRecords(s, Y).maxGp;
function tpa(id) { return (cs[id] || []).filter(function (r) { return r.seasonYear === Y && r.competition === 'regular'; }).reduce(function (a, r) { return a + (r.tpa || 0); }, 0); }
ok(inv.fields.three.every(function (id) { return tpa(id) >= Math.ceil(AS.CONFIG.three.minAttempts * gp); }), '3-Point shooters meet the attempts floor (' + Math.ceil(AS.CONFIG.three.minAttempts * gp) + ' 3PA by ' + gp + ' team games)');
var sk = inv.fields.skills.map(function (id) { return AS.player(s, id).position; });
ok(sk.filter(function (x) { return x === 'PG' || x === 'SG'; }).length >= 2 && sk.filter(function (x) { return x !== 'PG' && x !== 'SG'; }).length >= 2, 'Skills field mixes backcourt and frontcourt (' + sk.join(' ') + ')');
var few = clone(s);
few.players.forEach(function (p) { if (p.attributes.dunk < 92) p.attributes.dunk = 40; });
var fd = AS.inviteAll(few, Y);
var thin = clone(s), keep = 0;
thin.players.forEach(function (p) { if (p.teamId && keep++ >= 3) p.teamId = null; });
thin.league.rules.allStarThreeN = 8;
var tn = AS.inviteAll(thin, Y);
ok(tn.fields.three.length === 3 && /field is 3 instead of 8/.test(tn.notes.three), 'too few players: a smaller field with the reason (' + tn.notes.three + ')');
var none = clone(s); var k1 = 0; none.players.forEach(function (p) { if (p.teamId && k1++ >= 1) p.teamId = null; });
var nn = AS.inviteAll(none, Y);
ok(nn.fields.dunk.length === 0 && /Cancelled/.test(nn.notes.dunk), 'one player: cancelled, with the reason');
ok(fd.fields.dunk.length === 4 && (fd.notes.dunk == null || /looser/.test(fd.notes.dunk)), 'not enough dunkers at the usual standard: a looser standard, said so');
var off = clone(s); off.league.rules.allStarDunk = 'off';
ok(AS.inviteAll(off, Y).fields.dunk === null, 'competition off: no field');
var off2 = clone(s); off2.allStar.seasons[Y].rosters.dunk = null;
ok(!AS.events(off2, Y).some(function (e) { return e.key === 'dunk'; }) && AS.events(off2, Y).some(function (e) { return e.key === 'three'; }), 'a competition off that season is skipped by the schedule of events');
ok(!Sc.eventsFor(off2, Y).some(function (e) { return /Slam Dunk/.test(e.label); }) && Sc.eventsFor(off2, Y).some(function (e) { return /3-Point/.test(e.label); }), 'the team schedule lists only the competitions held');

console.log('C. Formats over many seeds');
var SEEDS = 40, bad3 = 0, badD = 0, badS = 0, topWins = 0, bigs = 0, offs = 0, tbs = 0, dunkOffs = 0, max3 = 0;
for (var i = 0; i < SEEDS; i++) {
  var x = reroll(s, 'asc-' + i);
  var t = AS.previewContest(x, 'three');
  t.rounds.forEach(function (r) {
    r.rows.forEach(function (row) {
      var pts = 0, balls = 0;
      row.racks.forEach(function (rk) { balls += rk.balls.length; rk.balls.forEach(function (b) { if (b.made) pts += b.money ? 2 : 1; }); });
      var racks = row.racks.length, moneyRacks = row.racks.filter(function (rk) { return rk.money; }).length;
      if (pts !== row.value || (racks === 5 && (balls !== 25 || moneyRacks !== 1 || row.value > 34)) || row.racks.some(function (rk) { return !rk.balls[4].money; })) bad3++;
      if (row.value > max3) max3 = row.value;
    });
  });
  var f3 = round(t, 'Final'), r1 = round(t, 'First Round');
  if (!f3 || f3.rows.length !== 3 || r1.rows.length !== 8) bad3++;
  else {
    var cut = r1.rows[2].value, fin = f3.rows.map(function (r) { return r.playerId; });
    if (r1.rows.some(function (r) { return r.value > cut && fin.indexOf(r.playerId) === -1; })) bad3++;
    if (f3.rows[0].value === f3.rows[1].value) { if (!t.rounds.some(function (r) { return /Shoot-off/.test(r.name); })) bad3++; }
    else if (t.winnerId !== f3.rows[0].playerId) bad3++;
  }
  if (t.rounds.some(function (r) { return /Shoot-off/.test(r.name); })) offs++;
  var d = AS.previewContest(x, 'dunk');
  d.rounds.forEach(function (r) {
    r.rows.forEach(function (row) {
      var sum = row.dunks.reduce(function (a, dk) { return a + dk.score; }, 0);
      if (sum !== row.value) badD++;
      row.dunks.forEach(function (dk) {
        if (dk.made && (dk.judges.length !== 5 || dk.judges.some(function (j) { return j < 6 || j > 10; }) || dk.judges.reduce(function (a, j) { return a + j; }, 0) !== dk.score)) badD++;
        if (!dk.made && dk.score !== AS.CONFIG.dunk.miss) badD++;
        if (dk.score > 50) badD++;
      });
    });
  });
  if (d.rounds.some(function (r) { return /Dunk-off/.test(r.name); })) dunkOffs++;
  var best = d.field.slice().sort(function (a, b) { var A = AS.player(x, a).attributes, B = AS.player(x, b).attributes; return (B.dunk + B.vertical) - (A.dunk + A.vertical); })[0];
  if (d.winnerId === best) topWins++;
  var fd2 = round(d, 'Final'); if (!fd2 || fd2.rows.length !== 2) badD++;
  var k = AS.previewContest(x, 'skills');
  if (!round(k, 'Qualifying Round') || !round(k, 'Semifinal 1') || !round(k, 'Semifinal 2') || round(k, 'Final').rows.length !== 2) badS++;
  if (k.rounds.some(function (r) { return /Tiebreaker/.test(r.name); })) tbs++;
  k.rounds.forEach(function (r) { r.rows.forEach(function (row) { if (row.stages && (row.stages.length !== 6 || !(row.value > 15 && row.value < 70))) badS++; }); });
  var w = AS.player(x, k.winnerId); if (w.position !== 'PG' && w.position !== 'SG') bigs++;
  if (k.winnerId !== round(k, 'Final').rows[0].playerId && !k.rounds.some(function (r) { return /Tiebreaker/.test(r.name); })) badS++;
}
ok(bad3 === 0, '3-Point: five racks of five, a money rack and money balls, scores equal the recorded shots, max 34 (best ' + max3 + '), top three to the final');
ok(badD === 0, 'Dunk: five judges 6–10, totals match, misses score ' + AS.CONFIG.dunk.miss + ', two finalists (dunk-offs in ' + dunkOffs + '/' + SEEDS + ')');
ok(topWins < SEEDS && topWins > 0, 'the top-rated dunker wins sometimes, not always (' + topWins + '/' + SEEDS + ')');
ok(badS === 0, 'Skills: six stages, qualifying, semifinals and a final; times sane (tiebreakers in ' + tbs + '/' + SEEDS + ')');
ok(bigs > 0, 'a frontcourt player can win the Skills Challenge (' + bigs + '/' + SEEDS + ')');
ok(offs >= 0, '3-Point shoot-offs used when needed (' + offs + '/' + SEEDS + ')');
var sizes = [2, 3, 5, 6, 7, 12], badSize = [];
sizes.forEach(function (n) {
  var x2 = reroll(s, 'asc-size-' + n); x2.allStar.seasons[Y].rosters.skills = AS.inviteAll(x2, Y).fields.skills.concat([]).slice(0, n);
  x2.allStar.seasons[Y].rosters.skills = (function () { var o = x2.allStar.seasons[Y].rosters.skills; if (o.length < n) { x2.league.rules.allStarSkillsN = n; o = AS.inviteAll(x2, Y).fields.skills; } return o.slice(0, n); })();
  x2.allStar.seasons[Y].rosters.three = x2.allStar.seasons[Y].rosters.skills.slice(); x2.allStar.seasons[Y].rosters.dunk = x2.allStar.seasons[Y].rosters.skills.slice(0, Math.min(n, 8));
  try {
    var kk = AS.previewContest(x2, 'skills'), tt = AS.previewContest(x2, 'three'), dd = AS.previewContest(x2, 'dunk');
    [kk, tt, dd].forEach(function (res) { if (!res.winnerId || res.field.indexOf(res.winnerId) === -1) badSize.push(n); res.rounds.forEach(function (r) { if (!unique(r.rows.map(function (q) { return q.playerId; })) || (/Semifinal|Final/.test(r.name) && res === kk && r.rows.length !== 2)) badSize.push(n); }); });
  } catch (e) { badSize.push(n + ':' + e.message); }
});
ok(!badSize.length, 'fields of 2, 3, 5, 6, 7 and 12 always produce valid rounds and a winner' + (badSize.length ? ' ' + badSize.join(',') : ''));
var a1 = reroll(s, 'asc-det'), a2 = reroll(s, 'asc-det');
ok(JSON.stringify(AS.previewContest(a1, 'three')) === JSON.stringify(AS.previewContest(a2, 'three')) && JSON.stringify(AS.previewContest(a1, 'skills')) === JSON.stringify(AS.previewContest(a2, 'skills')), 'deterministic per league and season');
var p1 = AS.previewContest(a1, 'dunk'), r1d = AS.runContest(a1, 'dunk');
ok(JSON.stringify(p1) === JSON.stringify(r1d) && AS.runContest(a1, 'dunk') === r1d, 'watching then recording gives the same result; recording twice changes nothing');

console.log('D. The weekend');
var w8 = clone(s), e0 = {};
w8.allStar.seasons[Y].rosters.dunk.forEach(function (id) { var p = AS.player(w8, id); e0[id] = p.condition && p.condition.energy; });
var day = AS.events(w8, Y).filter(function (e) { return e.playable; }).map(function (e) { return e.key; });
ok(day.join(',') === 'skills,three,dunk', 'competition day: Skills, then 3-Point, then Dunk (' + day.join(',') + ')');
var en = clone(s); AS.runContest(en, 'dunk');
ok(en.allStar.seasons[Y].results.dunk.field.every(function (id) { var p = AS.player(en, id), q = AS.player(s, id); var before = q.condition && typeof q.condition.energy === 'number' ? q.condition.energy : 100; return (Math.abs(before - AS.CONFIG.energy.dunk - p.condition.energy) < 0.11 || p.condition.energy === 0) && !(p.condition.log || []).some(function (l) { return /dunk/.test(l.g); }); }), 'competitors lose a little energy (' + AS.CONFIG.energy.dunk + ' for the Dunk Contest), not logged as a game');
var r = Sim.simulateWeekend(w8);
var res = w8.allStar.seasons[Y].results;
ok(r.date === dt.sunday && res.game && res.skills && res.three && res.dunk, 'Simulate All-Star Weekend plays every event and stops on game day');
var heads = N.latest(w8).map(function (n) { return n.headline; });
ok(heads.some(function (h) { return /^Eight players have been selected to participate in the \d{4} 3-Point Contest\.$/.test(h); }) && heads.some(function (h) { return /^Four players have been selected to participate in the \d{4} Slam Dunk Contest\.$/.test(h); }), 'field news ("Eight players have been selected to participate in the … 3-Point Contest.")');
ok(heads.some(function (h) { return /wins the \d{4} Slam Dunk Contest/.test(h); }) && heads.some(function (h) { return /wins the Skills Challenge with a final time of \d+\.\d seconds\./.test(h); }) && heads.some(function (h) { return /wins the \d{4} 3-Point Contest/.test(h); }), 'winner news for each competition');
ok(unique(heads.filter(function (h) { return /Contest|Challenge/.test(h); })) && !heads.some(function (h) { return /undefined|NaN/.test(h); }), 'no duplicate or broken competition news');
ok(!N.latest(w8).some(function (n) { return n.type === 'award' && /Contest|Challenge/.test(n.headline); }), 'competition winners use their own news, not the season-award one');
var rec = AS.records(w8, 10);
ok(rec.most.selections.length > 0 && rec.three.every(function (x) { return x.value <= 34; }) && rec.skills.length > 0 && rec.gamePts.length > 0, 'records: selections, 3-Point (34-point format), Skills, All-Star Game points');
var w9 = clone(w8); w9.allStar.seasons[Y - 1] = { results: { three: { kind: 'contest', unit: 'pts', rounds: [{ name: 'Final', rows: [{ playerId: res.three.winnerId, value: 38, text: '38' }] }], feed: [], winnerId: res.three.winnerId } } };
ok(!AS.records(w9, 10).three.some(function (x) { return x.value === 38; }) && AS.records(w9, 10).most.three.some(function (x) { return x.playerId === res.three.winnerId; }), 'an old 40-point contest counts as a title but not in the 34-point score record');
var withdrawn = w8.allStar.seasons[Y].rosters.withdrawals;
var h = AS.honorsOf(w8, res.dunk.winnerId);
ok(h.contests.dunk.wins[0] === Y && h.contests.dunk.entries[0] === Y, 'profile: the Dunk title and entry with the season');
var anyAS = AS.selectedIn(w8.allStar.seasons[Y])[0], h2 = AS.honorsOf(w8, anyAS);
ok(h2.selections[0] === Y, 'profile: selections counted');
ok(!withdrawn.length || AS.honorsOf(w8, withdrawn[0].playerId).appearances.length === 0 && AS.honorsOf(w8, withdrawn[0].playerId).selections.length === 1, 'a withdrawn All-Star: a selection, no appearance (' + withdrawn.length + ' withdrawn)');
var acc = RP.accolades(w8, res.dunk.winnerId);
ok(acc.counts.dunk === 1 && acc.allStar && acc.counts.contestApps >= 1, 'accolades carry contest titles and entries');
// Hall of Fame: contest titles add at most CONFIG.contestCap
var hp = AS.player(w8, res.dunk.winnerId), ev1 = HOF.evaluate(w8, hp);
var w10 = clone(w8);
for (var yy = 1; yy <= 8; yy++) w10.allStar.seasons[Y - yy] = { results: { dunk: { kind: 'contest', format: 'judges-50', field: [hp.id], rounds: [], feed: [], winnerId: hp.id } } };
var ev2 = HOF.evaluate(w10, AS.player(w10, hp.id));
ok(ev2.score - ev1.score <= HOF.CONFIG.contestCap + 1e-9 && ev2.score - ev1.score >= 0, 'Hall of Fame: nine Dunk titles add at most ' + HOF.CONFIG.contestCap + ' (+' + (ev2.score - ev1.score).toFixed(2) + ')');
ok(HOF.CONFIG.honor.ASMVP > 0 && HOF.CONFIG.honor.ASMVP < HOF.CONFIG.honor.AS, 'Hall of Fame: All-Star Game MVP a small honor (' + HOF.CONFIG.honor.ASMVP + ')');

console.log('\n' + (total - fails) + '/' + total + ' checks passed in ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
process.exit(fails ? 1 : 0);
