#!/usr/bin/env node
/* Validates HDHallOfFame (scripts/hall-of-fame.js) on a real simulated season (29 games,
   real engine), plus a synthetic history: that season's records copied back over earlier
   seasons, so test careers can be built from real box-score lines.
     A rules: defaults, validation, old saves (no Hall of Fame rules) report no changes
     B eligibility: the waiting period, both timings, active players, members
     C evaluation: archetypes rank sensibly; Rookie of the Year alone isn't a Hall of Famer;
       a deep reserve on a champion gets a sliver of the credit a cornerstone gets;
       evaluation changes nothing in the save
     D ceremony: multi-player classes, empty classes, once a year, no duplicates, the
       standard matters, disabled, seeded (same class twice), news, the announcement queue
     E timing: 'after-finals' runs in advanceDay's offseason; the default runs at the
       rollover (HDGameSim.startNextSeason) and a young league posts no story
     F franchise members, isValid, validateDynasty, JSON round trip, performance
   Usage: node tools/validate-hall-of-fame.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'hf-check-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var CS = require('../scripts/career-stats.js');
var RP = require('../scripts/retired-players.js');
var Sn = require('../scripts/season.js');
var HF = require('../scripts/hall-of-fame.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function json(x) { return JSON.stringify(x); }
function clone(x) { return JSON.parse(JSON.stringify(x)); }

var t0 = Date.now();
var rules = Object.assign({}, D.DEFAULT_RULES, { seasonGames: 29, divisionGames: 'auto', conferenceGames: 'auto', playoffFormat: 'play-in', seriesLength: 3, preseasonGames: 0 });
var save = D.createDynasty({ leagueName: 'Hall League', gmName: 'Hall GM', inauguralYear: '2026', franchiseId: 'fr-001', rules: rules }, F);
var Y = save.calendar.seasonYear, days = 0;
while (!G.seasonComplete(save) && days < 400) { G.advanceDay(save); days++; }
console.log('Season ' + Y + ' simulated in ' + days + ' days (' + Math.round((Date.now() - t0) / 1000) + ' s); ' + (save.retiredPlayers || []).length + ' retired');

/* --- A rules --------------------------------------------------------------------- */
console.log('A. rules');
var S = HF.settings(save);
ok(S.enabled && S.wait === 3 && S.standard === 'standard' && S.timing === 'after-free-agency', 'defaults: on, 3 years, standard, after free agency');
var v = D.validateRules(Object.assign({}, D.DEFAULT_RULES, { hofWait: 9 }));
ok(!v.valid && v.errors.hofWait, 'a waiting period outside 1–5 is rejected');
v = D.validateRules(Object.assign({}, D.DEFAULT_RULES, { hofStandard: 'never' }));
ok(!v.valid && v.errors.hofStandard, 'an unknown standard is rejected');
var oldRules = clone(save.league.rules);
['hofEnabled', 'hofWait', 'hofStandard', 'hofTiming'].forEach(function (k) { delete oldRules[k]; });
v = D.validateRules(oldRules);
ok(v.valid && v.values.hofWait === 3 && v.values.hofEnabled === 'on', 'an old save’s rules default the Hall of Fame keys');
var oldSave = clone(save); oldSave.league.rules = oldRules; delete oldSave.hallOfFame;
ok(HF.settings(oldSave).wait === 3 && HF.isValid(undefined) && D.validateDynasty(oldSave).valid, 'an old save without Hall of Fame data loads');
var ch = D.changeRules(clone(oldSave), clone(oldSave.league.rules));
ok(ch && !(ch.applied || []).length && !(ch.scheduled || []).length, 'an old save reports no rule changes when nothing changed');
ok(['hofEnabled', 'hofWait', 'hofStandard', 'hofTiming'].every(function (k) { return D.RULE_TIMING[k] === 'anytime' && D.RULE_LABELS[k]; }), 'the rules apply any time and have labels');
ok(D.ruleValueLabel('hofWait', 2) === '2 years', 'rule value label');

/* --- synthetic history --------------------------------------------------------------- */
var base = clone(save);
var c0 = base.careerStats;
var BACK = 16;
for (var k = 1; k <= BACK; k++) {
  Object.keys(c0.teams).forEach(function (key) { if (key.indexOf(Y + '|') === 0) c0.teams[(Y - k) + key.slice(String(Y).length)] = clone(c0.teams[key]); });
  Object.keys(c0.leagues).forEach(function (key) { if (key.indexOf(Y + '|') === 0) c0.leagues[(Y - k) + key.slice(String(Y).length)] = clone(c0.leagues[key]); });
}
// real players' regular seasons, ranked by Win Shares
var pool = Object.keys(c0.players).map(function (pid) {
  var reg = c0.players[pid].filter(function (s) { return s.seasonYear === Y && s.competition === 'regular'; });
  if (!reg.length) return null;
  var line = CS.line(c0, reg);
  return { pid: pid, ws: line.advanced.ws || 0, g: line.totals.g, mp: line.totals.mp, blk: line.totals.blk, stl: line.totals.stl, ast: line.totals.ast, pts: line.totals.pts };
}).filter(function (x) { return x && x.g >= 20; }).sort(function (a, b) { return b.ws - a.ws; });
var src = { star: pool[0], second: pool[3], solid: pool[Math.floor(pool.length * 0.25)], role: pool[Math.floor(pool.length * 0.6)], scrub: pool[pool.length - 1] };
var defender = pool.slice().sort(function (a, b) { return (b.blk + b.stl) - (a.blk + a.stl); })[0];
var template = base.retiredPlayers[0];
var made = 0;
// a retired test player with `n` seasons ending in `last`, copying a real player's season lines
function career(save, name, source, n, last, awards, retiredDate) {
  var id = 'hf-test-' + (++made), c = save.careerStats;
  var stints = [];
  for (var i = 0; i < n; i++) {
    var yr = last - i;
    c.players[source.pid].filter(function (s) { return s.seasonYear === Y && s.competition !== 'preseason'; }).forEach(function (s) {
      var x = clone(s); x.seasonYear = yr; x.playerId = id; stints.push(x);
    });
  }
  c.players[id] = stints;
  c.awards[id] = (awards || []).map(function (a) { return { seasonYear: a[1], code: a[0] }; });
  var p = clone(template);
  p.id = id; p.firstName = 'Test'; p.lastName = name; p.retired = true;
  p.retiredDate = retiredDate || Sn.isoDate(last + 1, 6, 20);
  p.retirement = Object.assign({}, p.retirement || {}, { seasonYear: last, date: p.retiredDate, age: 35, seasons: n, teamId: stints.length ? stints[0].teamId : null });
  p.debut = { date: Sn.isoDate(last - n + 1, 10, 25) };
  save.retiredPlayers.push(p);
  return p;
}
function mvps(n, last) { var a = []; for (var i = 0; i < n; i++) a.push(['MVP', last - i]); return a; }

/* --- B eligibility ------------------------------------------------------------------- */
console.log('B. eligibility');
var E = clone(base), last = Y - 4;     // retired June 20 of Y-3
var pE = career(E, 'Eligible', src.star, 12, last, mvps(3, last));
var Cfirst = last + 1 + 3;
ok(HF.firstEligibleClass(E, pE) === Cfirst, 'first eligible class = retirement year + 3 (' + Cfirst + ')');
ok(!HF.isEligible(E, pE, Cfirst - 1) && HF.isEligible(E, pE, Cfirst) && HF.isEligible(E, pE, Cfirst + 3), 'not before the waiting period; on every ballot after');
E.league.rules.hofWait = 1;
ok(HF.firstEligibleClass(E, pE) === last + 2, 'a 1-year wait makes the player eligible sooner');
E.league.rules.hofWait = 3;
var lateRet = career(E, 'Late', src.star, 10, last, null, Sn.isoDate(last + 1, 7, 15));
ok(HF.firstEligibleClass(E, lateRet) === Cfirst, 'retired in July: still eligible at the September ceremony');
E.league.rules.hofTiming = 'after-finals';
ok(HF.firstEligibleClass(E, lateRet) === Cfirst + 1 && HF.firstEligibleClass(E, pE) === Cfirst, 'after-finals timing: a July retirement waits a year longer (June 30 ceremony)');
E.league.rules.hofTiming = 'after-free-agency';
var active = E.players.filter(function (p) { return p.teamId; })[0];
ok(!HF.isEligible(E, active, 2100), 'active players are never eligible');
var retiring = E.players.filter(function (p) { return p.retirement && p.retirement.announced; })[0] || null;
ok(!retiring || !HF.candidates(E, 2100).some(function (ev) { return ev.id === retiring.id; }), 'a player who announced retirement but is still active is not a candidate');
ok(HF.candidates(E, Cfirst).some(function (ev) { return ev.id === pE.id; }) && !HF.candidates(E, Cfirst - 1).some(function (ev) { return ev.id === pE.id; }), 'candidates follow eligibility');

/* --- C evaluation --------------------------------------------------------------------- */
console.log('C. evaluation');
var X = clone(base), L = Y - 6;
var arch = {
  legend: career(X, 'Legend', src.star, 14, L, mvps(3, L).concat([['DPOY', L - 5]])),
  star: career(X, 'Star', src.star, 12, L),
  second: career(X, 'SecondStar', src.second, 12, L),
  shortPeak: career(X, 'ShortPeak', src.star, 5, L, mvps(2, L)),
  defender: career(X, 'Defender', defender, 12, L, [['DPOY', L], ['DPOY', L - 1], ['DPOY', L - 3]]),
  longevity: career(X, 'Longevity', src.role, 17, L),
  solid: career(X, 'Solid', src.solid, 10, L),
  roy: career(X, 'RookieOnly', src.scrub, 4, L, [['ROY', L - 3]]),
  scrub: career(X, 'Scrub', src.scrub, 3, L)
};
var before = json(X);
var ev = {};
Object.keys(arch).forEach(function (k) { ev[k] = HF.evaluate(X, arch[k]); });
ok(json(X) === before, 'evaluation changes nothing in the save');
console.log('    scores: ' + Object.keys(ev).map(function (k) { return k + ' ' + ev[k].score.toFixed(0) + ' (' + ev[k].tier + ')'; }).join(', '));
ok(ev.legend.tier === 'exceptional', 'a 14-season MVP career is an Exceptional Candidate');
ok(ev.legend.score > ev.star.score && ev.star.score > ev.solid.score && ev.solid.score > ev.scrub.score, 'legend > star > solid starter > scrub');
ok(ev.shortPeak.score > ev.solid.score, 'a short MVP peak outranks a long solid career');
ok(ev.star.seasons === 12 && ev.star.peakSeason && ev.star.peakSeason.seasonYear >= L - 11, 'the peak season is one of the career’s');
ok(ev.defender.score > ev.solid.score && ev.defender.reasons.some(function (r) { return /Defensive Player of the Year/.test(r); }), 'a three-time DPOY defender stands out, with the reason given');
ok(['unlikely', 'borderline'].indexOf(ev.longevity.tier) !== -1, 'a 17-season role player is not a strong candidate (' + ev.longevity.tier + ')');
ok(ev.roy.score < HF.CONFIG.consider, 'Rookie of the Year alone isn’t worth considering');
ok(ev.legend.reasons.length > 0 && ev.legend.reasons.every(function (r) { return typeof r === 'string' && !/\d+\.\d/.test(r); }), 'reasons are qualitative (no scores shown)');
ok(!/ he | his | him /i.test(' ' + HF.summary(X, arch.legend, ev.legend) + ' '), 'the career summary uses neutral wording');
// championships: credit by playoff minutes
var champ = RP.championOf(base, Y);
if (champ) {
  var po = Object.keys(base.careerStats.players).map(function (pid) {
    var st = base.careerStats.players[pid].filter(function (s) { return s.seasonYear === Y && s.competition === 'playoffs' && s.teamId === champ.teamId; });
    return st.length ? { pid: pid, mp: st.reduce(function (a, s) { return a + s.mp; }, 0) } : null;
  }).filter(Boolean).sort(function (a, b) { return b.mp - a.mp; });
  var top = po[0], deep = po[po.length - 1];
  var cornerstone = HF.evaluate(base, { id: top.pid }), reserve = HF.evaluate(base, { id: deep.pid });
  ok(cornerstone.cornerstone === 1 && reserve.cornerstone === 0, 'the champion’s minutes leader is a cornerstone; its deepest reserve is not');
  ok((reserve.honors.CHAMP || []).length === 1 && reserve.reasons.some(function (r) { return /supporting role/.test(r); }), 'the reserve keeps the ring, as a supporting role');
} else ok(false, 'the season has a champion');

/* --- D ceremony ------------------------------------------------------------------------ */
console.log('D. ceremony');
var C1 = L + 1 + 3;
var cands = HF.candidates(X, C1);
ok(cands.length >= 3 && cands.every(function (c, i) { return !i || cands[i - 1].score >= c.score; }), cands.length + ' candidates for the Class of ' + C1 + ', best first');
var X2 = clone(X), X0 = clone(X);
var r1 = HF.ceremony(X, C1, HF.ceremonyDate(X, C1));
var r2 = HF.ceremony(X2, C1, HF.ceremonyDate(X2, C1));
ok(r1.ran && r1.inductees.indexOf(arch.legend.id) !== -1, 'the legend is inducted on the first ballot');
ok(r1.inductees.length >= 2, 'a class can hold several players (' + r1.inductees.length + ')');
ok(r1.inductees.indexOf(arch.roy.id) === -1 && r1.inductees.indexOf(arch.scrub.id) === -1 && r1.inductees.indexOf(arch.longevity.id) === -1, 'the Rookie of the Year, the scrub and the long role player are not');
ok(json(r1) === json(r2), 'the same class twice (seeded)');
var h = X.hallOfFame;
ok(h.classes[C1] && h.classes[C1].inductees.length === r1.inductees.length && h.classes[C1].considered === cands.length && !h.classes[C1].seen, 'the class is recorded, unseen');
ok(r1.inductees.every(function (id) { return h.members[id].classYear === C1 && h.ballot[id] === C1; }), 'members carry their class');
var again = HF.ceremony(X, C1, HF.ceremonyDate(X, C1));
ok(!again.ran && again.reason === 'done', 'once a year');
var r3 = HF.ceremony(X, C1 + 1, HF.ceremonyDate(X, C1 + 1));
ok(r3.ran && r3.inductees.every(function (id) { return r1.inductees.indexOf(id) === -1; }), 'members are never inducted twice');
ok(!HF.candidates(X, C1 + 2).some(function (c) { return h.members[c.id]; }), 'members leave the ballot');
var stories = (X.news && X.news.items || []).filter(function (n) { return /^story:hof/.test(n.eventKey); });
ok(stories.some(function (n) { return n.eventKey === 'story:hof-class:' + C1; }) && r1.inductees.every(function (id) { return stories.some(function (n) { return n.eventKey === 'story:hof:' + C1 + ':' + id; }); }), 'news: the class and every inductee');
ok(HF.pendingClass(X) === null || HF.pendingClass(X).year === C1 + 1, 'the announcement queue shows the newest class only');
HF.markSeen(X, C1 + 1); HF.markSeen(X, C1);
ok(HF.pendingClass(X) === null, 'seen classes aren’t shown again');
// standards
var strict = clone(X0); strict.league.rules.hofStandard = 'strict';
var lenient = clone(X0); lenient.league.rules.hofStandard = 'lenient';
var rs = HF.ceremony(strict, C1, HF.ceremonyDate(strict, C1)), rl = HF.ceremony(lenient, C1, HF.ceremonyDate(lenient, C1));
ok(rs.inductees.length <= r2.inductees.length && r2.inductees.length <= rl.inductees.length, 'strict <= standard <= lenient (' + rs.inductees.length + ' / ' + r2.inductees.length + ' / ' + rl.inductees.length + ')');
// an empty class
var weak = clone(base), WL = Y - 6;
career(weak, 'WeakA', src.solid, 8, WL); career(weak, 'WeakB', src.role, 10, WL);
var rw = HF.ceremony(weak, WL + 4, HF.ceremonyDate(weak, WL + 4));
ok(rw.ran && rw.inductees.length === 0 && weak.hallOfFame.classes[WL + 4].inductees.length === 0, 'a class can be empty');
var wn = (weak.news && weak.news.items || []).filter(function (n) { return n.eventKey === 'story:hof-class:' + (WL + 4); })[0];
ok(rw.considered === 0 ? !wn : !!(wn && /No players inducted/.test(wn.headline)), 'an empty class: a story only when someone was on the ballot');
ok(HF.pendingClass(weak) === null, 'an empty class has no announcement');
// disabled
var off = clone(X0); off.league.rules.hofEnabled = 'off';
ok(!HF.ceremony(off, C1, HF.ceremonyDate(off, C1)).ran && HF.nextCeremony(off) === null && HF.completeForRollover(off, C1 - 1) === null, 'off: no ceremonies');

/* --- E timing -------------------------------------------------------------------------- */
console.log('E. timing');
var af = clone(X0); af.league.rules.hofTiming = 'after-finals';
af.calendar.phase = 'offseason';
var pr = HF.process(af, af.calendar.currentDate);
ok(pr && pr.ran && af.hallOfFame.classes[HF.classYearOf(af.calendar.seasonYear)], 'after-finals: the ceremony runs in the offseason');
var dflt = clone(X2); dflt.calendar.phase = 'offseason';
ok(HF.process(dflt, dflt.calendar.currentDate) === null, 'default timing: nothing in advanceDay');
var regs = clone(X2); regs.league.rules.hofTiming = 'after-finals'; regs.calendar.phase = 'regular-season';
ok(HF.process(regs, regs.calendar.currentDate) === null, 'nothing during the season');
var nc = HF.nextCeremony(save);
ok(nc && nc.classYear === Y + 1 && nc.date === Sn.isoDate(Y + 1, 9, 8), 'the next ceremony: Class of ' + (Y + 1) + ', September 8');
var roll = clone(save);
var res = G.startNextSeason(roll);
ok(res.started && res.hallOfFame && res.hallOfFame.classYear === Y + 1 && res.hallOfFame.inductees === 0, 'the rollover holds the (empty) ceremony');
ok(roll.hallOfFame.done[Y + 1] && !(roll.news && roll.news.items || []).some(function (n) { return /^story:hof/.test(n.eventKey); }), 'a young league: no Hall of Fame story');
ok(HF.nextCeremony(roll).classYear === Y + 2, 'then the next class is the following year');
ok(D.validateDynasty(roll).valid, 'the rolled save is valid');

/* --- F franchise members, validity, performance ----------------------------------------- */
console.log('F. franchise members, validity, performance');
var legendTeam = X.careerStats.players[arch.legend.id][0].teamId;
var fm = HF.franchiseMembers(X, legendTeam).filter(function (m) { return m.id === arch.legend.id; })[0];
var legReg = X.careerStats.players[arch.legend.id].filter(function (s) { return s.teamId === legendTeam && s.competition === 'regular'; });
ok(fm && fm.g === legReg.reduce(function (a, s) { return a + s.g; }, 0) && fm.pts === legReg.reduce(function (a, s) { return a + s.pts; }, 0), 'franchise members: only games with the franchise');
ok(fm && fm.awards.MVP === 3, 'awards from seasons spent mostly with the franchise');
var other = X.teams.filter(function (t) { return t.id !== legendTeam; })[0].id;
ok(!HF.franchiseMembers(X, other).some(function (m) { return m.id === arch.legend.id && m.g > 0 && fm.g === m.g; }), 'another franchise doesn’t get those totals');
ok(HF.isValid(X.hallOfFame) && D.validateDynasty(X).valid, 'isValid and validateDynasty');
var bad = clone(X.hallOfFame); bad.members['ghost'] = { classYear: C1 };
ok(!HF.isValid(bad) && !HF.isValid([]) && !HF.isValid({ classes: { 2030: { year: 2031, inductees: [] } } }), 'broken Hall of Fame data is rejected');
var rt = JSON.parse(JSON.stringify(X));
ok(json(HF.candidates(rt, C1 + 2).map(function (c) { return c.id; })) === json(HF.candidates(X, C1 + 2).map(function (c) { return c.id; })), 'JSON round trip keeps the ballot');
var big = clone(base);
var tpl = big.retiredPlayers[0];
for (var i = 0; i < 3000; i++) { var q = clone(tpl); q.id = 'bulk-' + i; q.retiredDate = Sn.isoDate(Y - 10, 6, 20); big.retiredPlayers.push(q); }
var tp = Date.now(); var many = HF.candidates(big, Y + 1); var ms = Date.now() - tp;
ok(ms < 3000, 'a 3,000-player archive is evaluated in ' + ms + ' ms');

console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASS');
process.exit(fails ? 1 : 0);
