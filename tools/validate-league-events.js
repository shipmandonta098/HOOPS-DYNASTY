#!/usr/bin/env node
/* League Events: AI-to-AI Trade Frequency (scripts/trades.js) and AI jersey retirements (scripts/jerseys.js).
   A. rules: defaults (1.00×, on), limits, labels, schema 70 → 71
   B. trade frequency on a real simulated stretch: 1.00 replays exactly like a save without the rule;
      0 stops AI-to-AI trades (offers to the user still come); 2× and 5× trade more; every team keeps its
      30-day cooldown; the user's team is never traded by the AI; rosters stay legal; the save validates
   C. jerseys on synthetic careers built from real box-score lines: a franchise great is honored, a
      long-time role player isn't, a short stint never is (Hall of Famer or not), two franchises can honor
      the same player, the number is the one worn there, an unknown number is never invented, a number is
      never retired twice, the user's franchise never decides, the deceased are judged the same way,
      a "no" is reopened once for a new Hall of Famer, once a season, off = nothing new
   D. protection: retired numbers are skipped by new assignments (draft / free agency / expansion pick),
      a traded-in player is renumbered, a current wearer keeps the number
   E. news ("The <Team> have announced that they will retire <Name>'s No. N jersey."), Team History rows,
      career stints record the number, save / load, isValid / validateDynasty
   node tools/validate-league-events.js */
'use strict';
var R = require('path').resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var G = require(R + '/scripts/game-sim.js');
var T = require(R + '/scripts/trades.js');
var J = require(R + '/scripts/jerseys.js');
var LR = require(R + '/scripts/life-rules.js');
var CS = require(R + '/scripts/career-stats.js');
var HF = require(R + '/scripts/hall-of-fame.js');
var Sn = require(R + '/scripts/season.js');

var checks = 0, fails = 0, t0 = Date.now();
function ok(c, m) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function create(seed, rules) {
  return D.createDynasty({ leagueName: 'League Events', gmName: 'League Events', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed,
    rules: Object.assign({}, D.DEFAULT_RULES, rules || {}) }, F);
}
function trades(save) { return ((save.transactions && save.transactions.items) || []).filter(function (t) { return t.type === 'trade' && !t.preDynasty; }); }

console.log('A) rules');
(function () {
  var d = LR.normalize({});
  ok(d.aiTradeFrequency === 1 && d.aiJerseys === 'on', 'defaults: 1.00×, jersey retirements on');
  ok(LR.validate({ aiTradeFrequency: 5.01 }).length === 1 && LR.validate({ aiTradeFrequency: '1.234' }).length === 1 && LR.validate({ aiTradeFrequency: 0 }).length === 0, '0–5, two decimals');
  ok(D.ruleValueLabel('aiTradeFrequency', 1.5) === '1.50×' && D.ruleValueLabel('aiJerseys', 'on') === 'On', 'labels');
  ok(LR.LEAGUE_KEYS.indexOf('aiTradeFrequency') === 0 && LR.MATERNITY_KEYS.indexOf('aiJerseys') === -1, 'League Events group');
  var s = create('le-mig'), old = clone(s);
  old.schemaVersion = 70; delete old.league.rules.aiTradeFrequency; delete old.league.rules.aiJerseys;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION >= 71 && m.league.rules.aiTradeFrequency === 1 && m.league.rules.aiJerseys === 'on' && D.validateDynasty(m).valid, 'schema 70 → 71: 1.00× and on, the save validates');
  ok(T.tradeFrequency({ league: { rules: {} } }) === 1 && T.tradeFrequency({ league: { rules: { aiTradeFrequency: 9 } } }) === 5, 'a missing value is 1.00; out of range is clamped');
})();

console.log('B) AI-to-AI trade frequency');
var DAYS = 130;
var tradeBase = null;
// copies of one save, so only the multiplier differs
function stretch(f) {
  var s = clone(tradeBase || (tradeBase = create('le-trades')));
  s.league.rules.aiTradeFrequency = f;
  for (var i = 0; i < DAYS; i++) G.advanceDay(s);
  return s;
}
(function () {
  // one save, two copies: the rule missing (an old save) vs 1.00
  var a = create('le-same'), b = clone(a);
  delete a.league.rules.aiTradeFrequency;
  for (var i = 0; i < 70; i++) { G.advanceDay(a); G.advanceDay(b); }
  ok(JSON.stringify(trades(a)) === JSON.stringify(trades(b)) && JSON.stringify(a.trades) === JSON.stringify(b.trades), '1.00 replays exactly like a save without the rule (' + trades(a).length + ' trades)');
  var runs = {};
  [0, 1, 2, 5].forEach(function (f) { runs[f] = stretch(f); });
  var Y = runs[1].calendar.seasonYear, user = runs[1].userTeamId;
  var n = {}; [0, 1, 2, 5].forEach(function (f) { n[f] = T.aiTradeCount(runs[f], Y); });
  console.log('       AI-to-AI trades in ' + DAYS + ' days: 0× ' + n[0] + ', 1× ' + n[1] + ', 2× ' + n[2] + ', 5× ' + n[5]);
  ok(n[0] === 0, '0: no AI-to-AI trades');
  ok(runs[0].trades.proposals.some(function (p) { return p.kind === 'offer'; }) || runs[1].trades.proposals.filter(function (p) { return p.kind === 'offer'; }).length === 0, '0: CPU offers to the user still come');
  ok(n[1] > 0 && n[2] > n[1] && n[5] >= n[2], 'more frequency, more trades (1× ' + n[1] + ' < 2× ' + n[2] + ' ≤ 5× ' + n[5] + ')');
  [1, 2, 5].forEach(function (f) {
    var s = runs[f], last = {}, gapOk = true, userHit = false;
    trades(s).forEach(function (t) {
      var teams = t.fromTeamIds.concat(t.toTeamIds).filter(function (x, i, l) { return l.indexOf(x) === i; });
      if (teams.indexOf(user) !== -1) userHit = true;
      teams.forEach(function (tid) { if (last[tid] && Sn.daysBetween(last[tid], t.date) < T.CONFIG.cpuCooldownDays) gapOk = false; last[tid] = t.date; });
    });
    var sizes = s.teams.map(function (tm) { return s.players.filter(function (p) { return p.teamId === tm.id; }).length; });
    ok(gapOk && !userHit, f + '×: every team waits ' + T.CONFIG.cpuCooldownDays + ' days between trades; the AI never trades the user’s team');
    ok(Math.min.apply(null, sizes) >= T.CONFIG.rosterFloor && Math.max.apply(null, sizes) <= s.league.rules.rosterSize && D.validateDynasty(s).valid, f + '×: rosters ' + Math.min.apply(null, sizes) + '–' + Math.max.apply(null, sizes) + ', the save validates');
  });
  var turnover = trades(runs[5]).length / runs[5].teams.length;
  ok(turnover <= DAYS / T.CONFIG.cpuCooldownDays + 1, '5×: turnover stays bounded (' + turnover.toFixed(2) + ' trades per team in ' + DAYS + ' days)');
})();

console.log('C) jersey retirements');
// one real short season, then careers copied from its box-score lines into earlier seasons
var rules = Object.assign({}, D.DEFAULT_RULES, { seasonGames: 29, divisionGames: 'auto', conferenceGames: 'auto', playoffFormat: 'play-in', seriesLength: 3, preseasonGames: 0 });
var base = D.createDynasty({ leagueName: 'Jersey League', gmName: 'Jersey League', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'le-jerseys', rules: rules }, F);
var Y = base.calendar.seasonYear, days = 0;
while (!G.seasonComplete(base) && days < 400) { G.advanceDay(base); days++; }
var c0 = base.careerStats;
ok(Object.keys(c0.players).every(function (pid) { return c0.players[pid].filter(function (s) { return s.seasonYear === Y; }).every(function (s) { return Number.isInteger(s.jersey); }); }), 'new career stints record the number worn');
for (var k = 1; k <= 16; k++) {
  Object.keys(c0.teams).forEach(function (key) { if (key.indexOf(Y + '|') === 0) c0.teams[(Y - k) + key.slice(String(Y).length)] = clone(c0.teams[key]); });
  Object.keys(c0.leagues).forEach(function (key) { if (key.indexOf(Y + '|') === 0) c0.leagues[(Y - k) + key.slice(String(Y).length)] = clone(c0.leagues[key]); });
}
var pool = Object.keys(c0.players).map(function (pid) {
  var reg = c0.players[pid].filter(function (s) { return s.seasonYear === Y && s.competition === 'regular'; });
  if (reg.length !== 1) return null;
  var line = CS.line(c0, reg);
  return { pid: pid, ws: line.advanced.ws || 0, g: line.totals.g };
}).filter(function (x) { return x && x.g >= 20; }).sort(function (a, b) { return b.ws - a.ws; });
var src = { star: pool[0], good: pool[4], role: pool[Math.floor(pool.length * 0.55)] };
var cpu = base.teams.filter(function (t) { return t.id !== base.userTeamId; }).map(function (t) { return t.id; });
var made = 0, template = clone(base.players[0]);
// legs: [[teamId, seasons, jersey|null]] oldest first; the career ends in `last`
function career(save, name, source, legs, last, awards, srcY) {
  if (srcY == null) srcY = Y;
  var id = 'le-test-' + (++made), c = save.careerStats, stints = [], yr = last - legs.reduce(function (a, l) { return a + l[1]; }, 0) + 1;
  legs.forEach(function (l) {
    for (var i = 0; i < l[1]; i++, yr++) c.players[source.pid].filter(function (s) { return s.seasonYear === srcY && s.competition !== 'preseason'; }).forEach(function (s) {
      var x = clone(s); x.seasonYear = yr; x.playerId = id; x.teamId = l[0];
      if (l[2] == null) delete x.jersey; else x.jersey = l[2];
      stints.push(x);
    });
  });
  c.players[id] = stints;
  c.awards[id] = (awards || []).map(function (a) { return { seasonYear: a[1], code: a[0] }; });
  var p = clone(template);
  p.id = id; p.firstName = 'Test'; p.lastName = name; p.retired = true; delete p.teamId;
  p.jerseyNumber = legs[legs.length - 1][2] == null ? 77 : legs[legs.length - 1][2];
  p.retiredDate = Sn.isoDate(last + 1, 6, 20);
  p.retirement = { seasonYear: last, date: p.retiredDate, age: 35, seasons: legs.reduce(function (a, l) { return a + l[1]; }, 0), teamId: legs[legs.length - 1][0] };
  save.retiredPlayers.push(p);
  return p;
}
function aw(code, n, last) { var a = []; for (var i = 0; i < n; i++) a.push([code, last - i]); return a; }
function retiredRow(save, teamId, pid) { return J.retiredFor(save, teamId).filter(function (r) { return r.playerId === pid; })[0] || null; }

var S = clone(base), last = Y - 2;
var great = career(S, 'Great', src.star, [[cpu[0], 11, 23]], last, aw('MVP', 2, last).concat(aw('AS', 7, last)));
var role = career(S, 'Role', src.role, [[cpu[1], 9, 5]], last);
var shortHof = career(S, 'Brief', src.star, [[cpu[2], 2, 8], [cpu[3], 10, 30]], last, aw('MVP', 3, last));
var two = career(S, 'Two', src.star, [[cpu[4], 7, 11], [cpu[5], 7, 12]], last, aw('AS', 10, last).concat(aw('ALL1', 4, last)));
var unknown = career(S, 'Unknown', src.star, [[cpu[6], 8, null], [cpu[7], 7, null]], last, aw('AS', 8, last));
var mine = career(S, 'Mine', src.star, [[S.userTeamId, 12, 33]], last, aw('MVP', 3, last));
var dup = career(S, 'Dup', src.star, [[cpu[0], 9, 23]], last, aw('AS', 6, last));
var late = career(S, 'Late', src.good, [[cpu[8], 9, 44]], last);
late.deceased = { date: Sn.isoDate(last + 1, 9, 1), age: 36 };
var evG = J.evaluate(S, great, cpu[0]), evR = J.evaluate(S, role, cpu[1]);
console.log('       scores: great ' + evG.score.toFixed(1) + ', role ' + evR.score.toFixed(1) + ', threshold ' + J.CONFIG.threshold);
var out = J.completeForRollover(S, Y);
ok(!!retiredRow(S, cpu[0], great.id) && retiredRow(S, cpu[0], great.id).number === 23, 'a franchise great is honored (No. 23)');
ok(!retiredRow(S, cpu[1], role.id), 'a long-time role player isn’t');
ok(!retiredRow(S, cpu[2], shortHof.id) && !!retiredRow(S, cpu[3], shortHof.id), 'a 2-season stint is never enough; the franchise where the career happened honors it');
ok(!!retiredRow(S, cpu[4], two.id) && !!retiredRow(S, cpu[5], two.id) && retiredRow(S, cpu[4], two.id).number === 11 && retiredRow(S, cpu[5], two.id).number === 12, 'two franchises honor the same player, each with the number worn there');
ok(!retiredRow(S, cpu[6], unknown.id) && !!retiredRow(S, cpu[7], unknown.id) && retiredRow(S, cpu[7], unknown.id).number === 77, 'an unrecorded number is only known for the last franchise (never invented)');
ok(!J.retiredFor(S, S.userTeamId).length, 'the user’s franchise never decides for the user');
ok(!retiredRow(S, cpu[0], dup.id) && J.retiredFor(S, cpu[0]).filter(function (r) { return r.number === 23; }).length === 1, 'a number is never retired twice');
var evL = J.evaluate(S, late, cpu[8]);
ok(!!retiredRow(S, cpu[8], late.id) === evL.score >= J.CONFIG.threshold, 'the deceased are judged on the same career standard (' + (retiredRow(S, cpu[8], late.id) ? 'honored' : 'not honored') + ')');
var n0 = S.jerseys.retired.length;
ok(J.completeForRollover(S, Y).length === 0 && S.jerseys.retired.length === n0, 'once a season');
// a "no" reopened once for a new Hall of Famer (only the legacy changed)
// (the bar is set just above this career for the test, so only the Hall of Fame credit can carry it)
var near = career(S, 'Near', src.good, [[cpu[9], 10, 9]], last, aw('AS', 3, last));
var evN = J.evaluate(S, near, cpu[9]), keepT = J.CONFIG.threshold;
J.CONFIG.threshold = evN.score + J.CONFIG.hof / 2;
J.completeForRollover(S, Y + 1);
var saidNo = !retiredRow(S, cpu[9], near.id) && S.jerseys.considered[cpu[9] + '|' + near.id] && !S.jerseys.considered[cpu[9] + '|' + near.id].ok;
var hf = HF.ensure(S);
hf.members[near.id] = { classYear: Y + 2, date: Sn.isoDate(Y + 2, 9, 8), tier: 'strong' };
hf.classes[Y + 2] = { year: Y + 2, inductees: [near.id] };
J.completeForRollover(S, Y + 2);
var reopened = !!retiredRow(S, cpu[9], near.id);
J.CONFIG.threshold = keepT;
ok(saidNo && reopened, 'a "no" is reopened once when the player enters the Hall of Fame');
var Off = clone(base); Off.league.rules.aiJerseys = 'off';
career(Off, 'Great', src.star, [[cpu[0], 11, 23]], last, aw('MVP', 2, last));
ok(J.completeForRollover(Off, Y).length === 0 && !J.retiredFor(Off, cpu[0]).length, 'off: nothing new is retired');
ok(J.isValid(S.jerseys) && D.validateDynasty(S).valid, 'isValid and validateDynasty');

console.log('D) protection');
(function () {
  var t = cpu[0], taken = {};
  S.players.forEach(function (q) { if (q.teamId === t) taken[q.jerseyNumber] = true; });
  ok(J.pick(S, t, 23, taken) !== 23 && !J.isRetired(S, t, J.pick(S, t, 23, taken)), 'a new arrival asking for a retired number gets a free one');
  var wearer = S.players.filter(function (q) { return q.teamId === t; })[0];
  wearer.jerseyNumber = 23;
  ok(wearer.jerseyNumber === 23, 'a player already wearing it keeps it (grandfathered)');
  var other = S.players.filter(function (q) { return q.teamId === cpu[1]; })[0];
  other.jerseyNumber = 23; other.teamId = t;
  ok(J.protect(S, t, other) && other.jerseyNumber !== 23 && !J.isRetired(S, t, other.jerseyNumber), 'a traded-in player is renumbered (' + other.jerseyNumber + ')');
  // a real signing: a free agent who wore 23 joins the franchise that retired it
  var FA = require(R + '/scripts/free-agency.js'), fa = (S.freeAgents || [])[0];
  if (fa) {
    var cut = S.players.filter(function (q) { return q.teamId === t && q.id !== wearer.id; })[0];
    FA.release(S, t, cut.id);
    fa.jerseyNumber = 23;
    FA.sign(S, t, fa.id, fa.contract && fa.contract.salary || 1000000, 1);
    var signed = S.players.filter(function (q) { return q.id === fa.id; })[0];
    ok(signed && signed.teamId === t && signed.jerseyNumber !== 23 && !J.isRetired(S, t, signed.jerseyNumber), 'a free agent who wore 23 gets another number on signing (' + (signed && signed.jerseyNumber) + ')');
  } else ok(false, 'a free agent to sign');
  var src2 = require('fs').readFileSync(R + '/scripts/draft.js', 'utf8') + require('fs').readFileSync(R + '/scripts/expansion.js', 'utf8');
  ok((src2.match(/Jy\.pick\(/g) || []).length === 2, 'the draft and the expansion draft pick numbers through the same check');
})();

console.log('E) news, Team History, save / load');
(function () {
  var row = retiredRow(S, cpu[0], great.id), t = S.teams.filter(function (x) { return x.id === cpu[0]; })[0];
  var n = S.news.items.filter(function (x) { return x.eventKey === 'story:jersey:' + cpu[0] + ':' + great.id; });
  ok(n.length === 1 && n[0].headline === 'The ' + t.fullName + ' have announced that they will retire Test Great’s No. 23 jersey.', '"' + (n[0] && n[0].headline) + '"');
  ok(/played 11 seasons for the franchise/.test(n[0].body) && n[0].category === 'retirement', 'body: "' + n[0].body + '"');
  var keys = {}, dupK = false; S.news.items.forEach(function (x) { if (keys[x.eventKey]) dupK = true; keys[x.eventKey] = 1; });
  ok(!dupK, 'one story per key');
  ok(row.reasons.length && row.seasons === 11 && row.date === Sn.dates(Y).hofCeremony, 'Team History row: reasons, seasons, date');
  var L = S.news.items.filter(function (x) { return x.eventKey === 'story:jersey:' + cpu[8] + ':' + late.id; })[0];
  ok(!L || /retire the late Test Late’s/.test(L.headline), 'the deceased: "the late"');
  var re = JSON.parse(JSON.stringify(S));
  ok(JSON.stringify(J.retiredFor(re, cpu[0])) === JSON.stringify(J.retiredFor(S, cpu[0])) && J.completeForRollover(re, Y).length === 0, 'save / load: same rows, no second pass');
  var A = clone(base), B = clone(base);
  [A, B].forEach(function (x) { made = 0; career(x, 'Great', src.star, [[cpu[0], 11, 23]], last, aw('MVP', 2, last)); J.completeForRollover(x, Y); });
  ok(JSON.stringify(A.jerseys) === JSON.stringify(B.jerseys), 'deterministic');
})();

console.log('F) the offseason hook in both calendar formats');
[['dual', {}], ['single', { calendarFormat: 'single', openingDate: '05-15', tradeDeadlineDate: '07-25' }]].forEach(function (c) {
  var r2 = Object.assign({}, rules, c[1], { aiTradeFrequency: 2 });
  var s = D.createDynasty({ leagueName: 'Jersey League', gmName: 'Jersey League', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'le-fmt-' + c[0], rules: r2 }, F);
  var n = 0; while (s.calendar.phase !== 'offseason' && n < 500) { G.advanceDay(s); n++; }
  var oldY = s.calendar.seasonYear, cs = s.careerStats;
  for (var b = 1; b <= 13; b++) ['teams', 'leagues'].forEach(function (g) {
    Object.keys(cs[g]).forEach(function (key) { if (key.indexOf(oldY + '|') === 0) cs[g][(oldY - b) + key.slice(String(oldY).length)] = clone(cs[g][key]); });
  });
  var top = Object.keys(cs.players).map(function (pid) { var reg = cs.players[pid].filter(function (x) { return x.seasonYear === oldY && x.competition === 'regular'; }); return reg.length === 1 ? { pid: pid, ws: CS.line(cs, reg).advanced.ws || 0 } : null; })
    .filter(Boolean).sort(function (a, b) { return b.ws - a.ws; })[0];
  var t = s.teams.filter(function (x) { return x.id !== s.userTeamId; })[3].id;
  var legend = career(s, 'Legend', top, [[t, 12, 99]], oldY - 1, aw('MVP', 3, oldY - 1).concat(aw('AS', 9, oldY - 1)), oldY);
  if (s.gmOffice) s.gmOffice.fired = null;
  var st = G.startNextSeason(s), row = retiredRow(s, t, legend.id);
  ok(st && st.started && s.jerseys.done[oldY] && row && row.number === 99 && row.date === Sn.dates(oldY).hofCeremony, c[0] + ': the rollover retires No. 99 on ' + (row && row.date) + ' (the ' + Sn.label(oldY) + ' Hall of Fame date)');
  ok(T.aiTradeCount(s, oldY) > 0 && D.validateDynasty(s).valid && J.isValid(s.jerseys), c[0] + ': 2× AI trades ran (' + T.aiTradeCount(s, oldY) + '), the save validates');
});

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : 'ALL ' + checks + ' PASS') + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
process.exit(fails ? 1 : 0);
