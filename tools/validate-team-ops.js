#!/usr/bin/env node
/* Validates HDTeamOps (scripts/team-ops.js) and its effects on the simulation, with the real league:
     A setup: schema, a Lead Scout and Head Trainer on every team (staggered contracts), budgets
       (user Standard, CPU from owner spending), candidate pool, valid save
     B effects: better staff and budgets → lower injury risk, shorter absences, better recovery,
       sharper draft reads; the league-average factors stay ≈ 1 (calibrated rates kept)
     C engine version 15: the snapshot carries each team's medical factor; version 14 replays
       unchanged; a version-15 game with factor 1 plays out exactly like version 14; a high factor
       means more in-game injuries
     D injuries: practice injuries follow the medical factor; days out scale with recovery
       (season-ending injuries untouched)
     E energy: overnight recovery follows the facilities budget
     F draft: fixed seeded reads, POT ≥ OVR, error spread as configured, CPU picks by their own
       read, the Big Board ranked by the user's read, true ratings kept on the player
     G moves: hire / fire (payout booked as a staff expense) / extend, owner cap on budgets,
       only the difference from Standard booked, log
     H new season: expiries, CPU teams staffed, budget cut to the cap, pool bounded, staff age
     I save / load: JSON round trip, migration from 42, determinism
   Usage: node tools/validate-team-ops.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var fakeUUID = function () { return 'ops-check-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: fakeUUID }, configurable: true, writable: true }); } catch (e) { /* keep the real one */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var E = require('../scripts/game-engine.js');
var O = require('../scripts/team-ops.js');
var I = require('../scripts/injuries.js');
var EN = require('../scripts/energy.js');
var DR = require('../scripts/draft.js');
var FF = require('../scripts/franchise-finance.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(clone(s)); return v.valid ? '' : v.errors.join('; '); }
function r3(x) { return Math.round(x * 1000) / 1000; }
function avg(a) { return a.reduce(function (s, x) { return s + x; }, 0) / (a.length || 1); }
// set a team's staff quality and budgets directly (test helper)
function setTeam(s, tid, rating, level, trait) {
  var r = s.teamOps.teams[tid];
  O.CATEGORIES.forEach(function (c) { r.budget[c] = level; });
  O.ROLES.forEach(function (role) {
    var st = s.teamOps.staff[r[role]];
    if (rating == null) { if (st) { st.teamId = null; st.contract = null; } r[role] = null; return; }
    st.rating = rating; st.trait = trait && trait[role] || Object.keys(O.TRAITS[role])[0];
  });
}
function setAll(s, rating, level) { s.teams.forEach(function (t) { setTeam(s, t.id, rating, level, { scout: 'analytics', trainer: 'rehab' }); }); }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'Ops League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var Y = base.calendar.seasonYear, user = base.userTeamId;
console.log('League (seed ' + SEED + ') on ' + base.calendar.currentDate + ', season ' + Y);

console.log('A) setup');
(function () {
  var s = clone(base), st = s.teamOps;
  ok(s.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION >= 43 && O.isValid(st), 'schema ' + s.schemaVersion + ', teamOps valid');
  ok(s.teams.every(function (t) { var r = st.teams[t.id]; return r && st.staff[r.scout].teamId === t.id && st.staff[r.trainer].teamId === t.id; }), 'every team has a Lead Scout and Head Trainer');
  var ends = {};
  s.teams.forEach(function (t) { O.ROLES.forEach(function (role) { var c = st.staff[st.teams[t.id][role]].contract; ends[c.endSeason] = (ends[c.endSeason] || 0) + 1; }); });
  ok(Object.keys(ends).length >= 2, 'staggered contract expiries ' + JSON.stringify(ends));
  ok(O.CATEGORIES.every(function (c) { return st.teams[user].budget[c] === O.CONFIG.defaultLevel; }), 'user budgets at Standard');
  var cpuLv = s.teams.filter(function (t) { return t.id !== user; }).map(function (t) { return st.teams[t.id].budget.medical; });
  ok(new Set(cpuLv).size >= 2, 'CPU budgets vary with owner spending: ' + JSON.stringify(cpuLv.reduce(function (a, x) { a[x] = (a[x] || 0) + 1; return a; }, {})));
  ok(O.ROLES.every(function (r) { return O.candidates(s, r).length === O.CONFIG.poolSize; }), O.CONFIG.poolSize + ' candidates per role');
  var all = Object.keys(st.staff).map(function (id) { return st.staff[id]; });
  ok(all.every(function (x) { return x.rating >= 40 && x.rating <= 95 && x.salary > 0 && x.firstName && x.lastName && x.portrait; }), 'staff ratings 40–95, salaries, names, portraits');
  ok(!valid(s), 'new dynasty validates ' + valid(s));
})();
(function () {
  var s = clone(base), st = s.teamOps, bad = 0;
  s.teams.forEach(function (t) { O.ROLES.forEach(function (role) { var c = st.staff[st.teams[t.id][role]].contract; if (!(c.startSeason === Y && c.endSeason >= Y && c.endSeason <= Y + 2)) bad++; }); });
  ok(bad === 0, 'contracts of 1–3 seasons from ' + Y + ' (' + bad + ' bad)');
})();

console.log('B) effects');
(function () {
  var s = clone(base), ids = s.teams.map(function (t) { return t.id; });
  var la = { injuryRisk: avg(ids.map(function (id) { return O.effects(s, id).injuryRisk; })), recovery: avg(ids.map(function (id) { return O.effects(s, id).recovery; })), energy: avg(ids.map(function (id) { return O.effects(s, id).energy; })) };
  ok(Math.abs(la.injuryRisk - 1) < 0.04 && Math.abs(la.recovery - 1) < 0.04 && Math.abs(la.energy - 1) < 0.03, 'league-average factors ≈ 1: injury ' + r3(la.injuryRisk) + ', days out ' + r3(la.recovery) + ', energy ' + r3(la.energy));
  var a = ids[1], b = ids[2];
  setTeam(s, a, 90, 5, { scout: 'analytics', trainer: 'prevention' }); setTeam(s, b, null, 1);
  var ea = O.effects(s, a), eb = O.effects(s, b);
  ok(ea.injuryRisk < 0.9 && eb.injuryRisk > 1.1, 'injury risk elite ' + r3(ea.injuryRisk) + ' vs bare ' + r3(eb.injuryRisk));
  ok(ea.recovery < eb.recovery && ea.energy > eb.energy, 'days out ' + r3(ea.recovery) + ' < ' + r3(eb.recovery) + '; energy ' + r3(ea.energy) + ' > ' + r3(eb.energy));
  ok(ea.sdOvr < eb.sdOvr && ea.sdPot < eb.sdPot, 'draft read sd OVR ' + r3(ea.sdOvr) + ' < ' + r3(eb.sdOvr) + ', POT ' + r3(ea.sdPot) + ' < ' + r3(eb.sdPot));
  setTeam(s, a, 90, 5, { scout: 'analytics', trainer: 'rehab' });
  ok(O.effects(s, a).injuryRisk > ea.injuryRisk && O.effects(s, a).recovery < ea.recovery, 'traits: Prevention lowers risk, Rehab shortens absences');
  ok(O.injuryRisk({ teams: [] }, a) === 1 && O.energyFactor({}, a) === 1, 'no team operations → factor 1');
})();

console.log('C) engine version 15');
(function () {
  var s = clone(base), games = s.schedule.seasons[Y].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, 120);
  ok(E.VERSION >= 15, 'engine VERSION ' + E.VERSION + ' (15 or later)');
  var snap = E.snapshot(s, games[0]);
  ok(snap.v === E.VERSION && snap.teams.every(function (t) { return typeof t.med === 'number' && Math.abs(t.med - O.injuryRisk(s, t.id)) < 0.001; }), 'snapshot carries each team’s medical factor (' + snap.teams.map(function (t) { return t.med; }).join(', ') + ')');
  var same = 0, diff14 = 0, n = 0;
  games.slice(0, 40).forEach(function (g) {
    var sn = E.snapshot(s, g);
    var v14 = clone(sn); v14.v = 14; v14.teams.forEach(function (t) { t.med = 3; });          // version 14 ignores the factor
    var v14b = clone(sn); v14b.v = 14; delete v14b.teams[0].med; delete v14b.teams[1].med;
    var a = E.restore(v14); E.run(a, 'end'); var b = E.restore(v14b); E.run(b, 'end');
    if (JSON.stringify(a.events) !== JSON.stringify(b.events)) diff14++;
    var one = clone(sn); one.v = 15; one.teams.forEach(function (t) { t.med = 1; });   // pinned: version 16 changes play
    var c = E.restore(one); E.run(c, 'end');
    if (JSON.stringify(c.events) === JSON.stringify(b.events)) same++;
    n++;
  });
  ok(diff14 === 0, 'version 14 replays identically whatever the factor (' + n + ' games)');
  ok(same === n, 'version 15 with factor 1 = version 14, event for event (' + same + '/' + n + ')');
  var lo = 0, hi = 0;
  games.forEach(function (g) {
    var sn = E.snapshot(s, g);
    [[0.6, 'lo'], [2.2, 'hi']].forEach(function (k) {
      var x = clone(sn); x.teams.forEach(function (t) { t.med = k[0]; });
      var st = E.restore(x); E.run(st, 'end');
      var c = st.events.filter(function (e) { return e.t === 'injury'; }).length;
      if (k[1] === 'lo') lo += c; else hi += c;
    });
  });
  ok(hi > lo * 1.8, 'in-game injuries over ' + games.length + ' games: factor 0.6 → ' + lo + ', factor 2.2 → ' + hi);
})();

console.log('D) injuries: practice and days out');
(function () {
  function practiceCount(level, rating) {
    var s = clone(base); setAll(s, rating, level); s.calendar.phase = 'regular-season';
    var n = 0, d = s.calendar.currentDate;
    for (var i = 0; i < 300; i++) {
      d = require('../scripts/season.js').addDays(d, 1);
      s.players.forEach(function (p) { p.injury = null; });
      n += I.practiceDay(s, d, {}).length;
    }
    return n;
  }
  var good = practiceCount(5, 95), bad = practiceCount(1, null);
  ok(bad > good * 1.3, 'practice injuries over 300 days: elite medical ' + good + ' vs none ' + bad);
  var s = clone(base), p = s.players.find(function (x) { return x.teamId === user; });
  var code = Object.keys(I.CATALOG).filter(function (k) { return !I.CATALOG[k].severe && I.CATALOG[k].days[1] >= 10; })[0];
  var sev = Object.keys(I.CATALOG).filter(function (k) { return I.CATALOG[k].severe; })[0];
  var game = { id: 'g-test', date: s.calendar.currentDate, teams: null };
  function daysWith(rating, level, k) {
    var c = clone(s), q = c.players.find(function (x) { return x.id === p.id; });
    setTeam(c, user, rating, level, { scout: 'analytics', trainer: 'rehab' });
    I.fromGame(c, game, [{ t: 'injury', k: k, pid: q.id }]);
    return q.injury ? q.injury.days : null;
  }
  var raw = daysWith(62, 3, code), dg = daysWith(95, 5, code), db = daysWith(null, 1, code);
  ok(dg != null && db != null && dg < db, code + ': days out elite ' + dg + ' vs none ' + db + ' (same roll)');
  var c2 = clone(s); setTeam(c2, user, 95, 5, { scout: 'analytics', trainer: 'rehab' });
  var raw2 = I.rollDays(code, require('../scripts/random.js').rng('inj:g-test:' + p.id + ':' + (s.seed != null ? s.seed : s.id)));
  ok(dg === Math.max(1, Math.round(raw2 * O.recoveryFactor(c2, user))), 'days = rolled ' + raw2 + ' × factor ' + r3(O.recoveryFactor(c2, user)));
  ok(!sev || daysWith(95, 5, sev) === daysWith(null, 1, sev), 'season-ending injuries are not shortened' + (sev ? ' (' + sev + ')' : ''));
  ok(raw != null, 'standard staff days ' + raw);
})();

console.log('E) energy');
(function () {
  function after(level) {
    var s = clone(base); setAll(s, 62, level);
    s.players.forEach(function (p) { EN.cond(p).energy = 50; EN.cond(p).recovered = null; });
    EN.recover(s, s.calendar.currentDate, null);
    return avg(s.players.filter(function (p) { return p.teamId; }).map(function (p) { return EN.cond(p).energy; }));
  }
  var e1 = after(1), e3 = after(3), e5 = after(5);
  ok(e5 > e3 && e3 > e1, 'overnight from 50: Minimal ' + e1.toFixed(2) + ' < Standard ' + e3.toFixed(2) + ' < Elite ' + e5.toFixed(2));
  var s = clone(base); s.players.forEach(function (p) { EN.cond(p).energy = 99.9; EN.cond(p).recovered = null; });
  setAll(s, 62, 5); EN.recover(s, s.calendar.currentDate, null);
  ok(s.players.every(function (p) { return EN.cond(p).energy <= 100; }), 'energy never above 100');
})();

console.log('F) draft reads');
(function () {
  var s = clone(base), ps = DR.prospects(s), cpu = s.teams.find(function (t) { return t.id !== user; }).id;
  ok(ps.length > 20, ps.length + ' prospects');
  var a = ps.map(function (p) { return O.scouted(s, cpu, p); }), b = ps.map(function (p) { return O.scouted(s, cpu, p); });
  ok(JSON.stringify(a) === JSON.stringify(b), 'reads are fixed (seeded per team and prospect)');
  ok(a.every(function (x) { return x.potential >= x.overall && x.overall >= 25 && x.potential <= 99; }), 'POT ≥ OVR, in range');
  ok(ps.some(function (p, i) { return a[i].overall !== O.scouted(s, user, p).overall; }), 'different teams read prospects differently');
  var e = O.effects(s, cpu), errs = ps.map(function (p, i) { return a[i].overall - p.overall; });
  var sd = Math.sqrt(avg(errs.map(function (x) { return x * x; })));
  ok(sd > e.sdOvr * 0.45 && sd < e.sdOvr * 1.8, 'OVR error spread ' + sd.toFixed(2) + ' vs configured ' + e.sdOvr.toFixed(2) + ' (intl ×' + O.CONFIG.effects.global + ' only with Global Network)');
  function mae(rating, level) {
    var c = clone(s); setTeam(c, cpu, rating, level, { scout: 'upside', trainer: 'rehab' });
    return avg(DR.prospects(c).map(function (p) { return Math.abs(O.scouted(c, cpu, p).overall - p.overall); }));
  }
  var good = mae(95, 5), bad = mae(null, 1);
  ok(good < bad, 'mean OVR miss: elite scouting ' + good.toFixed(2) + ' vs none ' + bad.toFixed(2));
  ok(ps.every(function (p) { var v = DR.view(s, cpu, p); return v.id === p.id && Object.getPrototypeOf(v) === p; }) && ps.every(function (p, i) { return p.overall !== undefined; }), 'the scouted view wraps the player; the player keeps the true ratings');
  // CPU teams pick by their own read
  var avail = DR.available(s), C = DR.choose(s, cpu, avail, DR.currentYear(s), {});
  var cNo = (function () { var c = clone(s); delete c.teamOps; return DR.choose(c, cpu, DR.available(c), DR.currentYear(c), {}); })();
  ok(C && C.row && cNo && cNo.row, 'CPU choice with reads ' + C.row.id + ', with true ratings ' + cNo.row.id);
  var differ = s.teams.filter(function (t) { return t.id !== user; }).filter(function (t) {
    var a1 = DR.choose(s, t.id, avail, DR.currentYear(s), {}).row.id, c = clone(s); delete c.teamOps;
    return a1 !== DR.choose(c, t.id, DR.available(c), DR.currentYear(c), {}).row.id;
  }).length;
  ok(differ > 0, differ + ' CPU teams would pick someone else on true ratings (they draft on their own read)');
  // the board is ranked by the user's read
  var bd = DR.board(s);
  ok(bd.every(function (r) { return Math.abs(r.score - DR.evaluate(DR.view(s, user, r.player)).score) < 0.01; }), 'Big Board scores = the user’s read');
  var c3 = clone(s); setTeam(c3, user, 95, 5, { scout: 'analytics', trainer: 'rehab' }); DR.refreshBoard(c3);
  ok(c3.draft.years[DR.currentYear(c3)].board.rows.some(function (r, i) { return r.id !== s.draft.years[DR.currentYear(s)].board.rows[i].id; }), 'a new scouting staff re-reads the board');
})();

console.log('G) moves and money');
(function () {
  var s = clone(base), me0 = O.of(s, user), sc = me0.scout;
  var cands = O.candidates(s, 'scout'), pick = cands[0];
  var hr = O.hire(s, pick.id);
  ok(hr.ok && O.of(s, user).scout.id === pick.id && hr.replaced.id === sc.id && hr.owed > 0, 'hire replaces ' + sc.name + ' (paid out ' + hr.owed + ')');
  ok(s.teamOps.staff[sc.id].teamId === null && O.candidates(s, 'scout').every(function (x) { return x.id !== pick.id; }), 'old scout released; hired candidate leaves the pool');
  ok(!O.hire(s, pick.id).ok && !O.hire(s, sc.id).ok, 'cannot hire a hired or non-candidate');
  var fin0 = clone(s.finances), fr = O.fire(s, 'trainer');
  ok(fr.ok && O.of(s, user).trainer === null && fr.owed > 0, 'fire trainer, paid ' + fr.owed);
  ok(!O.fire(s, 'trainer').ok, 'firing a vacant job refused');
  ok(JSON.stringify(s.finances) !== JSON.stringify(fin0), 'payout booked in franchise finance');
  ok(O.effects(s, user).injuryRisk > O.effects(base, user).injuryRisk, 'vacant trainer raises injury risk');
  // extend only in the final season
  var s2 = clone(base), role = O.ROLES.find(function (r) { return O.canExtend(s2, user, r); }) || 'scout';
  var hs = s2.teamOps.staff[s2.teamOps.teams[user][role]];
  hs.contract.endSeason = Y + 1;
  ok(!O.extend(s2, role).ok, 'extension refused before the final season');
  hs.contract.endSeason = Y; var sal = hs.salary, ex = O.extend(s2, role);
  ok(ex.ok && hs.contract.endSeason === Y + O.CONFIG.extendYears && hs.salary > sal, 'extended to ' + hs.contract.endSeason + ', salary ' + sal + ' → ' + hs.salary);
  // budget cap from approval
  var s3 = clone(base), own = s3.owners.find(function (o) { return o.teamId === user; });
  own.confidence = 40; ok(O.cap(s3, user) === 3 && !O.setBudget(s3, 'medical', 4).ok && O.setBudget(s3, 'medical', 4).reason === 'owner-cap', 'approval 40 → cap Standard, High refused');
  own.confidence = 60; ok(O.cap(s3, user) === 4 && O.setBudget(s3, 'medical', 4).ok && !O.setBudget(s3, 'medical', 5).ok, 'approval 60 → High allowed, Elite refused');
  own.confidence = 80; ok(O.setBudget(s3, 'medical', 5).ok && s3.teamOps.teams[user].budget.medical === 5, 'approval 80 → Elite');
  own.confidence = 20; ok(O.setBudget(s3, 'medical', 4).ok && O.setBudget(s3, 'medical', 1).ok, 'cuts are always allowed (cap ' + O.cap(s3, user) + ')');
  ok(!O.setBudget(s3, 'medical', 6).ok && !O.setBudget(s3, 'parking', 2).ok, 'invalid level / category refused');
  ok(s3.teamOps.log.filter(function (x) { return x.teamId === user; }).length >= 3, 'moves logged');
  // money: Standard budgets cost nothing extra; Elite books the difference
  function opsBooked(level) {
    var c = clone(base); O.CATEGORIES.forEach(function (k) { c.teamOps.teams[user].budget[k] = level; });
    var d = require('../scripts/season.js').addDays(c.calendar.currentDate, 70);
    G.advanceTo(c, d);
    var L = FF.summary(c, user);
    return L;
  }
  var st = opsBooked(3), el = opsBooked(5);
  var opsSt = st.expenses ? st.expenses.operations : null, opsEl = el.expenses ? el.expenses.operations : null;
  ok(opsSt != null && opsEl != null && opsEl > opsSt, 'operations expense after 70 days: Standard ' + Math.round(opsSt) + ' < Elite ' + Math.round(opsEl));
  ok(O.budgetCost(base, user).total === O.standardBudgetCost(base), 'Standard budget = the cost already in the operations figure (' + O.standardBudgetCost(base) + ')');
})();

console.log('H) new season');
var rolled = null;
(function () {
  var s = clone(base);
  var mine = O.of(s, user);
  s.teamOps.staff[mine.scout.id].contract.endSeason = Y;             // the user's scout expires this season
  s.owners.find(function (o) { return o.teamId === user; }).confidence = 80;
  O.setBudget(s, 'facilities', 5);
  var ages = {}; Object.keys(s.teamOps.staff).forEach(function (id) { ages[id] = s.teamOps.staff[id].age; });
  var fa = G.milestones(s).find(function (m) { return m.key === 'freeAgency'; });
  G.advanceTo(s, fa.date);
  s.owners.find(function (o) { return o.teamId === user; }).confidence = 40;
  var roll = G.startNextSeason(s);
  ok(roll.started && s.calendar.seasonYear === Y + 1, 'next season started');
  ok(O.of(s, user).scout === null && s.teamOps.log.some(function (x) { return /left when the contract ran out/.test(x.text); }), 'the user’s expired scout left (vacant until hired)');
  ok(s.teamOps.teams[user].budget.facilities === O.cap(s, user) && s.teamOps.log.some(function (x) { return /owner cut/.test(x.text); }), 'Elite facilities cut to the cap (' + O.LEVELS[O.cap(s, user) - 1] + ')');
  ok(s.teams.filter(function (t) { return t.id !== user; }).every(function (t) { var r = s.teamOps.teams[t.id]; return r.scout && r.trainer && s.teamOps.staff[r.scout].contract.endSeason >= Y + 1 && s.teamOps.staff[r.trainer].contract.endSeason >= Y + 1; }), 'every CPU team staffed with current contracts');
  ok(O.ROLES.every(function (r) { var n = s.teamOps.pool[r].length; return n >= O.CONFIG.poolSize && n <= O.CONFIG.poolMax; }), 'pool between ' + O.CONFIG.poolSize + ' and ' + O.CONFIG.poolMax);
  var aged = Object.keys(ages).filter(function (id) { return s.teamOps.staff[id]; });
  ok(aged.length && aged.every(function (id) { return s.teamOps.staff[id].age === ages[id] + 1; }), aged.length + ' staff a year older');
  ok(Object.keys(s.teamOps.staff).every(function (id) { var x = s.teamOps.staff[id]; return x.teamId || s.teamOps.pool[x.role].indexOf(id) !== -1; }), 'every stored staff member is employed or a candidate');
  var again = clone(s); O.onNewSeason(again);
  ok(Object.keys(again.teamOps.staff).every(function (id) { return !s.teamOps.staff[id] || again.teamOps.staff[id].age === s.teamOps.staff[id].age; }), 'aging runs once per season');
  ok(!valid(s), 'rolled-over save validates ' + valid(s));
  rolled = s;
})();

console.log('I) save / load');
(function () {
  var s = clone(rolled);
  ok(JSON.stringify(clone(s).teamOps) === JSON.stringify(s.teamOps) && !valid(s), 'JSON round trip');
  var m = clone(base); delete m.teamOps; m.schemaVersion = 42;
  var mm = D.migrate(m);
  ok(mm.schemaVersion === D.SCHEMA_VERSION && O.isValid(mm.teamOps) && !valid(mm), 'migrated from 42');
  var yr = DR.yearRec(mm);
  ok(!yr || !yr.board || yr.board.rows.every(function (r) { return Math.abs(r.score - DR.evaluate(DR.view(mm, mm.userTeamId, DR.prospectById(mm, r.id) || mm.players.find(function (p) { return p.id === r.id; }))).score) < 0.01; }), 'migrated Big Board ranked by the user’s read');
  var x = clone(base); delete x.teamOps; O.ensure(x); var y = clone(base); delete y.teamOps; O.ensure(y);
  ok(JSON.stringify(x.teamOps) === JSON.stringify(y.teamOps), 'generation is deterministic');
  var bad = clone(base); bad.teamOps.teams[user].budget.medical = 9;
  ok(!!valid(bad), 'invalid budget rejected');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
process.exit(fails ? 1 : 0);
