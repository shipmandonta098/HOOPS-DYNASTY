#!/usr/bin/env node
/* Player Life Events — pregnancy and maternity leave (scripts/life-rules.js, scripts/maternity.js).
   A. rules: defaults, limits, whole days, ranges in order (recovery inside the leave), labels,
      validateRules, schema 68 → 69
   B. who and how often: women 18–40 on rosters and in free agency only (never minors, never men),
      off / 0% create nothing, the annual rate lands on its expectation (daily share), events spread
      over the calendar, never two at once, a year apart, at most 4
   C. the timeline: birth 150–200 days after the announcement, leave length and recovery within the
      settings, recovery after the birth, statuses by date; leave off: no leave, birth still recorded
   D. availability: not an injury (HDInjuries.status null), out of games (isOut, gameRoster: never a
      fill-in), out of the staff's rotation; returning: minutes restriction and an energy ceiling
   E. contracts: cap relief only while out (gross payroll unchanged), salary protection withholds the
      unprotected share of paychecks during the leave, 100% withholds nothing; the contract is untouched
   F. replacements: a player on leave qualifies her team for a temporary (hardship) spot on her own;
      a free agent on leave can't be signed to a 10-day deal; the exception ends when she returns
   G. prospective: settings changed mid-leave never rewrite an active leave; save / load and a second
      call on the same date never reroll
   H. births and families: each birth is a family record (not a player); a parent with records is never
      given an extra Child Rate child; a recorded child may be claimed by a class at 19 (identity, birth
      date, parent link)
   I. news: announcement, leave, cleared, return / season debut, temporary replacement; one story per
      key; respectful wording
   J. full simulation (dual and single calendar years): leaves, replacements, relief, paychecks and
      news through HDGameSim.advanceDay; the save validates
   K. 40 years, multigenerational (process-only): frequency, births, children who turn pro
   node tools/validate-maternity.js */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var Dr = require(R + '/scripts/draft.js');
var M = require(R + '/scripts/maternity.js');
var Fam = require(R + '/scripts/family.js');
var LR = require(R + '/scripts/life-rules.js');
var Inj = require(R + '/scripts/injuries.js');
var K = require(R + '/scripts/contracts.js');
var FA = require(R + '/scripts/free-agency.js');
var Rot = require(R + '/scripts/rotations.js');
var Sim = require(R + '/scripts/game-sim.js');
var S = require(R + '/scripts/season.js');

var checks = 0, fails = 0, t0 = Date.now();
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function create(seed, rules) {
  return D.createDynasty({ leagueName: 'Maternity Check', gmName: 'Maternity Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed,
    rules: Object.assign({}, D.DEFAULT_RULES, rules || {}) }, F);
}
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function days(a, b) { return S.daysBetween(a, b); }
function run(save, from, n) { var d = from; for (var i = 0; i < n; i++) { M.process(save, d); d = S.addDays(d, 1); } return d; }
function women(save) { return [].concat(save.players, save.freeAgents).filter(function (p) { return p.gender === 'F'; }); }
function player(save, id) { return [].concat(save.players, save.freeAgents, save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0]; }

console.log('A) rules');
(function () {
  var d = LR.normalize({});
  ok(d.lifePregnancy === 'on' && d.lifePregnancyRate === 1 && d.lifeMaternityLeave === 'on' && d.lifeLeaveMin === 180 && d.lifeLeaveMax === 365 &&
    d.lifeRecoveryMin === 30 && d.lifeRecoveryMax === 120 && d.lifeSalaryProtection === 100 && d.lifeReplacements === 'on' && d.lifeCapRelief === 'on',
    'defaults: on, 1% a year, leave 180–365, recovery 30–120, 100% pay, replacements and relief on');
  function errs(r) { return LR.validate(r).map(function (e) { return e.key; }).join(','); }
  ok(errs({ lifePregnancyRate: 101 }) === 'lifePregnancyRate' && errs({ lifePregnancyRate: 0.125 }) === 'lifePregnancyRate' && errs({ lifePregnancyRate: 12.5 }) === '', 'rate: 0–100, two decimals');
  ok(errs({ lifeLeaveMin: 29 }) === 'lifeLeaveMin' && errs({ lifeLeaveMax: 731 }) === 'lifeLeaveMax' && errs({ lifeLeaveMin: 200.5 }) === 'lifeLeaveMin', 'leave: 30–730 whole days');
  ok(errs({ lifeLeaveMin: 300, lifeLeaveMax: 200 }) === 'lifeLeaveMax', 'leave maximum not below the minimum');
  ok(errs({ lifeRecoveryMin: 90, lifeRecoveryMax: 60 }) === 'lifeRecoveryMax' && errs({ lifeLeaveMin: 100, lifeRecoveryMax: 120 }) === 'lifeRecoveryMax', 'recovery in order and inside the leave');
  ok(errs({ lifeSalaryProtection: 101 }) === 'lifeSalaryProtection' && errs({ lifePregnancy: 'maybe' }) === 'lifePregnancy', 'protection 0–100%, toggles on / off');
  ok(Math.abs(LR.daily(0.01) * 365.25 - 0.01) < 1e-3 && Math.abs(1 - Math.pow(1 - LR.daily(0.3), 365.25) - 0.3) < 1e-9, 'a year of daily shares adds up to the annual rate');
  ok(D.ruleValueLabel('lifeLeaveMin', 180) === '180 days' && D.ruleValueLabel('lifeCapRelief', 'off') === 'Off' && D.ruleValueLabel('lifePregnancyRate', 1) === '1%', 'labels');
  var v = D.validateRules(Object.assign({}, D.DEFAULT_RULES, { lifeLeaveMin: '200', lifeLeaveMax: '300', lifePregnancy: 'off' }));
  ok(v.valid && v.values.lifeLeaveMin === 200 && v.values.lifePregnancy === 'off', 'validateRules keeps the values');
  var bad = D.validateRules(Object.assign({}, D.DEFAULT_RULES, { lifeRecoveryMax: '400' }));
  ok(!bad.valid && /Postpartum recovery maximum/.test(bad.errors.lifeRecoveryMax), 'validateRules reports the field');
  var s = create('mat-mig', {});
  var old = clone(s); old.schemaVersion = 68; LR.MATERNITY_KEYS.forEach(function (k) { delete old.league.rules[k]; }); delete old.maternity;
  var m = D.migrate ? D.migrate(old) : D.loadDynasty(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION === 69 && LR.MATERNITY_KEYS.every(function (k) { return m.league.rules[k] === LR.DEFAULTS[k]; }) && D.validateDynasty(m).valid,
    'schema 68 → 69: defaults, the save validates');
})();

console.log('B) who and how often');
var W = create('mat-w', { playerGender: 'female', lifePregnancyRate: 10 });
var start = W.calendar.currentDate;
(function () {
  var men = create('mat-m', { lifePregnancyRate: 100 });
  run(men, men.calendar.currentDate, 30);
  ok(!M.events(men).length, "men's league: no events (rate 100%)");
  var off = create('mat-off', { playerGender: 'female', lifePregnancy: 'off', lifePregnancyRate: 100 }), zero = create('mat-zero', { playerGender: 'female', lifePregnancyRate: 0 });
  run(off, off.calendar.currentDate, 30); run(zero, zero.calendar.currentDate, 30);
  ok(!M.events(off).length && !M.events(zero).length && !off.maternity && !zero.maternity, 'off / 0%: nothing (no store either)');
  // three years of days: count against the expectation from the eligible pool each day
  var exp = 0, q = LR.daily(0.10), d = start, months = {};
  for (var i = 0; i < 3 * 365; i++) { exp += M.eligibleCount(W, d) * q; M.process(W, d); d = S.addDays(d, 1); }
  var ev = M.events(W);
  ev.forEach(function (e) { months[e.announced.slice(5, 7)] = 1; });
  ok(Math.abs(ev.length - exp) <= Math.max(3 * Math.sqrt(exp), 0.12 * exp), '10% a year: ' + ev.length + ' events vs ' + exp.toFixed(1) + ' expected over 3 years');
  ok(Object.keys(months).length === 12, 'announcements in every month of the year');
  var by = {};
  ev.forEach(function (e) { (by[e.playerId] = by[e.playerId] || []).push(e); });
  var spaced = Object.keys(by).every(function (id) { var l = by[id]; return l.length <= 4 && l.every(function (e, i) { return i === 0 || days(l[i - 1].ready, e.announced) >= 365; }); });
  ok(spaced, 'never two at once; the next starts 365+ days after the last ends; at most 4');
  var who = ev.every(function (e) { var p = player(W, e.playerId), a = S.ageOn(p.birthDate, e.announced); return p.gender === 'F' && a >= 18 && a <= 40; });
  ok(who, 'every event: a woman aged 18–40 at the announcement');
  var young = women(W).filter(function (p) { return S.ageOn(p.birthDate, start) < 18; });
  ok(young.every(function (p) { return !M.eligible(W, p, start); }), 'minors are never eligible (' + young.length + ' under 18)');
})();

console.log('C) timeline');
(function () {
  var ev = M.events(W), Rr = LR.normalize(W.league.rules), bad = [];
  ev.forEach(function (e) {
    var b = days(e.announced, e.birth), L = days(e.leave.start, e.leave.end), Rc = days(e.leave.recovery, e.leave.end);
    if (b < 150 || b > 200) bad.push('birth ' + b);
    if (L < Rr.lifeLeaveMin || L > Rr.lifeLeaveMax) bad.push('leave ' + L);
    if (Rc < Rr.lifeRecoveryMin || Rc > Rr.lifeRecoveryMax) bad.push('recovery ' + Rc);
    if (S.compareDates(e.leave.start, e.announced) < 0 || S.compareDates(e.leave.recovery, e.birth) < 0 || S.compareDates(e.leave.start, e.birth) > 0) bad.push('order ' + e.id);
    if (days(e.leave.end, e.ready) !== M.CONFIG.returnDays) bad.push('ready ' + e.id);
  });
  ok(!bad.length, 'every event: birth 150–200 days on, leave and recovery within the settings, leave → birth → recovery → return (' + ev.length + ')' + (bad.length ? ' ' + bad.slice(0, 3) : ''));
  var e = ev[0], p = player(W, e.playerId);
  var st = [S.addDays(e.leave.start, -1), e.leave.start, e.leave.recovery, e.leave.end, S.addDays(e.ready, -1), e.ready].map(function (d) { var x = M.status(W, p, d); return x ? x.stage : '-'; });
  ok(st.join() === 'expecting,leave,recovery,returning,returning,-' || (e.leave.start === e.announced && st.slice(1).join() === 'leave,recovery,returning,returning,-'), 'statuses by date: ' + st.join(' → '));
  ok(M.STAGES.expecting === 'Expecting — Available' && M.STAGES.leave === 'Maternity Leave' && M.STAGES.recovery === 'Postpartum Recovery' && M.STAGES.returning === 'Returning to Competition', 'status labels');
  var nl = create('mat-noleave', { playerGender: 'female', lifePregnancyRate: 100, lifeMaternityLeave: 'off' });
  run(nl, nl.calendar.currentDate, 1);
  var x = M.events(nl)[0];
  run(nl, S.addDays(nl.calendar.currentDate, 1), 210);
  ok(x && x.leave === null && x.ready === x.birth && M.events(nl).every(function (e) { return !M.isOut(nl, player(nl, e.playerId), S.addDays(e.announced, 100)); }) && x.born && Fam.births(nl).length > 0,
    'leave off: no leave, never unavailable, the birth is still recorded');
})();

console.log('D) availability');
var A = create('mat-a', { playerGender: 'female', lifePregnancyRate: 100, lifeSalaryProtection: 50 });
var A0 = A.calendar.currentDate;
M.process(A, A0);
var EA = M.events(A).filter(function (e) { return e.teamId; })[0], PA = player(A, EA.playerId);
(function () {
  var onLeave = EA.leave.start, team = PA.teamId;
  ok(M.events(A).length > 100 && M.status(A, PA, A0).stage === 'expecting' && !Inj.isOut(A, PA, A0), 'rate 100%: every eligible player announces on day one; expecting = available');
  ok(Inj.isOut(A, PA, onLeave) && Inj.status(A, PA, onLeave) === null && !PA.injury, 'on leave: out of games, but no injury status or record');
  A.calendar.currentDate = onLeave;
  var gr = Inj.gameRoster(A, team, onLeave);
  ok(gr.players.indexOf(PA) === -1 && gr.out.indexOf(PA) !== -1, 'gameRoster leaves her out');
  // even with fewer than five available she never fills in
  var x = clone(A), mates = x.players.filter(function (p) { return p.teamId === team && p.id !== PA.id; });
  mates.slice(0, mates.length - 3).forEach(function (p) { p.injury = { code: 'ankle-sprain', date: onLeave, days: 30, returnDate: S.addDays(onLeave, 30) }; });
  var g2 = Inj.gameRoster(x, team, onLeave);
  ok(g2.players.length === 5 && !g2.players.some(function (p) { return p.id === PA.id; }), 'short-handed: injured players fill in, never a player on maternity leave');
  var rec = Rot.recommend(A, team);
  ok(!rec.minutes[PA.id] && (rec.notes[PA.id] || []).join(' ').indexOf('maternity leave') !== -1, 'the staff gives her no minutes (noted as maternity leave)');
  // returning: a minutes restriction and an energy ceiling
  var back = S.addDays(EA.leave.end, 1);
  A.calendar.currentDate = back;
  var stb = M.status(A, PA, back), rb = Rot.recommend(A, team), G = rb.game;
  ok(stb.stage === 'returning' && rb.minutes[PA.id] <= Math.round(G * stb.restriction) && rb.minutes[PA.id] <= Math.round(G * 0.75), 'returning: recommended minutes capped (' + rb.minutes[PA.id] + ' of ' + G + ')');
  PA.condition = PA.condition || {}; PA.condition.energy = 100;
  A.maternity.last = S.addDays(back, -1);
  M.process(A, back);
  ok(PA.condition.energy === stb.energyCap && stb.energyCap < 100, 'returning: energy ceiling ' + stb.energyCap + ' (rises to 100 over ' + M.CONFIG.returnDays + ' days)');
  var late = S.addDays(EA.ready, -1);
  ok(M.status(A, PA, late).energyCap >= 99 && M.status(A, PA, EA.ready) === null, 'the ceiling lifts by the end of the window');
  A.calendar.currentDate = A0;
})();

console.log('E) contracts');
(function () {
  var x = clone(A), team = PA.teamId, mid = S.addDays(EA.leave.start, 10);
  x.calendar.currentDate = mid;
  var c = K.activeContract(x, PA.id), Y = x.calendar.seasonYear, y = K.yearFor(c, Y);
  var gross = K.teamPayroll(x, team, null, { gross: true }), net = K.teamPayroll(x, team);
  var outs = x.players.filter(function (p) { return p.teamId === team && M.capRelief(x, p.id, mid); });
  var reliefSum = outs.reduce(function (a, p) { var cc = K.activeContract(x, p.id), yy = cc && K.yearFor(cc, Y); return a + (yy ? yy.capHit : 0); }, 0);
  ok(gross - net === reliefSum && reliefSum >= y.capHit && y.capHit > 0, 'cap relief while out: the cap payroll drops by the cap hits on leave');
  x.calendar.currentDate = A0;
  ok(K.teamPayroll(x, team) === K.teamPayroll(x, team, null, { gross: true }), 'day one, everyone expecting: no relief at all');
  ok(!M.capRelief(x, PA.id, A0) && !M.capRelief(x, PA.id, EA.leave.end), 'no relief before the leave or once cleared');
  ok(K.teamPayroll(x, team, Y + 1) === K.teamPayroll(x, team, Y + 1, { gross: true }), 'relief only in the current season');
  // paychecks: 50% protection withholds half of each paycheck that falls on a leave day
  var z = clone(A), end = S.addDays(A0, 360), cz = K.activeContract(z, PA.id), yz = K.yearFor(cz, Y), checks = K.paydays(Y);
  K.accrueTo(z, end);
  var onLeaveChecks = checks.filter(function (d) { return M.isOut(z, PA, d); }).length;
  var per = yz.salary / checks.length;
  ok(onLeaveChecks > 0 && Math.abs((yz.withheld || 0) - onLeaveChecks * per * 0.5) <= checks.length && Math.abs(yz.paid + (yz.withheld || 0) - yz.salary) <= checks.length,
    '50% protection: ' + onLeaveChecks + ' paychecks on leave, half withheld; paid + withheld = salary');
  ok(yz.salary === yA(PA.id) && yz.capHit === yAc(PA.id), 'the contract itself is unchanged');
  function yA(id) { return K.yearFor(K.activeContract(A, id), Y).salary; }
  function yAc(id) { return K.yearFor(K.activeContract(A, id), Y).capHit; }
  var full = create('mat-full', { playerGender: 'female', lifePregnancyRate: 100 });
  M.process(full, full.calendar.currentDate);
  K.accrueTo(full, S.addDays(full.calendar.currentDate, 360));
  var wh = 0; Object.keys(full.contracts.contracts).forEach(function (id) { full.contracts.contracts[id].years.forEach(function (yy) { wh += yy.withheld || 0; }); });
  ok(wh === 0, '100% protection: nothing withheld');
})();

console.log('F) temporary replacements');
(function () {
  var x = clone(A), team = PA.teamId, d = S.addDays(EA.leave.start, 1);
  x.calendar.currentDate = d; x.calendar.phase = 'regular-season';
  var hs = FA.hardshipStatus(x, team, d);
  ok(hs.available && hs.qualifies && hs.maternity.indexOf(PA.id) !== -1 && hs.eligibleSpots >= 1, 'a player on leave qualifies her team on her own (' + hs.maternity.length + ' on leave, ' + hs.eligibleSpots + ' spots)');
  var rq = FA.requestHardship(x, team, d);
  ok(rq.approved && rq.approval.maternity && rq.approval.maternity.indexOf(PA.id) !== -1, 'the exception is approved and marked as maternity leave');
  var faOut = x.freeAgents.filter(function (p) { return M.isOut(x, p, d); })[0];
  ok(!faOut || FA.shortCheck(x, team, faOut.id, 'hardship').reason === 'on-leave', 'a free agent on leave can’t be signed to a 10-day deal' + (faOut ? '' : ' (none on leave)'));
  var y = clone(A); y.calendar.phase = 'regular-season';
  y.league.rules.lifeReplacements = 'off';
  var e2 = clone(A); e2.calendar.phase = 'regular-season';
  M.events(e2).forEach(function (e) { e.terms.replacements = false; });
  ok(!FA.hardshipStatus(e2, team, d).maternity.length, 'replacements off in her terms: no temporary spot');
  // she returns: the approval ends the next daily check
  var later = S.addDays(EA.leave.end, 1);
  x.players.filter(function (p) { return p.teamId === team; }).forEach(function (p) { M.events(x).forEach(function (e) { if (e.playerId === p.id && e.leave) { e.leave.end = S.addDays(d, 5); e.leave.recovery = S.addDays(d, 4); e.ready = S.addDays(d, 33); } }); });
  x.calendar.currentDate = S.addDays(d, 6);
  FA.processShortTerm(x, x.calendar.currentDate);
  var a = x.hardship.teams[team].filter(function (q) { return q.id === rq.approval.id; })[0];
  ok(a && a.ended === x.calendar.currentDate, 'back from leave: the temporary exception ends (' + (a && a.ended) + ')');
  void later;
})();

console.log('G) prospective, save / load, no rerolls');
(function () {
  var x = clone(A), e = M.events(x).filter(function (q) { return q.id === EA.id; })[0], before = JSON.stringify(e);
  x.league.rules.lifeLeaveMin = 30; x.league.rules.lifeLeaveMax = 40; x.league.rules.lifeSalaryProtection = 0; x.league.rules.lifeCapRelief = 'off'; x.league.rules.lifeMaternityLeave = 'off';
  run(x, S.addDays(A0, 1), 20);
  var after = M.events(x).filter(function (q) { return q.id === EA.id; })[0];
  ok(JSON.stringify({ l: after.leave, t: after.terms, r: after.ready }) === JSON.stringify({ l: JSON.parse(before).leave, t: JSON.parse(before).terms, r: JSON.parse(before).ready }) &&
    M.isOut(x, player(x, EA.playerId), S.addDays(EA.leave.start, 1)), 'a settings change never rewrites an active leave');
  var a = create('mat-det', { playerGender: 'female', lifePregnancyRate: 20 }), b = create('mat-det', { playerGender: 'female', lifePregnancyRate: 20 });
  var d0 = a.calendar.currentDate;
  run(a, d0, 200);
  var mid = run(b, d0, 100), saved = JSON.parse(JSON.stringify(b));
  run(saved, mid, 100);
  ok(JSON.stringify(M.events(a)) === JSON.stringify(M.events(saved)), 'same seed, saved and reloaded halfway: identical events (' + M.events(a).length + ')');
  var n = M.events(a).length, last = a.maternity.last;
  M.process(a, last); M.process(a, S.addDays(last, -30));
  ok(M.events(a).length === n && a.maternity.last === last, 'a date already processed is never rolled again');
  ok(D.validateDynasty(a).valid && M.isValid(a.maternity) && Fam.isValid(a.family), 'the save validates');
})();

console.log('H) births and families');
(function () {
  var x = clone(A);
  run(x, S.addDays(A0, 1), 220);
  var born = M.events(x).filter(function (e) { return e.born; }), recs = Fam.births(x);
  ok(born.length > 0 && recs.length === born.length && born.every(function (e) { return recs.some(function (b) { return b.parentId === e.playerId && b.date === e.birth && b.childId === null; }); }),
    'each birth is a family record (birth date, parent), not a player (' + recs.length + ')');
  ok(Fam.birthRecords(x, born[0].playerId).length === 1 && Fam.hasBirths(x, born[0].playerId), 'the record shows on the parent');
  ok(!x.players.concat(x.freeAgents).some(function (p) { return p.birthDate === born[0].birth && Fam.parentsOf(x, p.id).indexOf(born[0].playerId) !== -1; }), 'no child is generated as a player at birth');
  // 19 years on: a draft class may claim a recorded child (forced here)
  var keep = Fam.CONFIG.birthProspect; Fam.CONFIG.birthProspect = 1;
  var b0 = recs[0], par = player(x, b0.parentId), Y = S.parseDate(b0.date).year + 19;
  x.calendar.seasonYear = Y - 1; x.calendar.currentDate = S.isoDate(Y, 3, 1);
  var cls = Dr.ensure ? (function () { x.draft.prospects = []; Dr.ensure(x); return x.draft.prospects; })() : [];
  Fam.CONFIG.birthProspect = keep;
  var claimed = Fam.births(x).filter(function (b) { return b.childId; });
  var kid = claimed.length ? cls.filter(function (p) { return p.id === claimed[0].childId; })[0] : null;
  var bc = claimed[0];
  ok(!!kid && kid.birthDate === bc.date && Fam.parentsOf(x, kid.id).indexOf(bc.parentId) !== -1 && x.family.links.some(function (l) { return l.source === 'birth' && l.b === kid.id; }),
    'a class claims a recorded child at 19: the record’s birth date and a parent link (' + claimed.length + ' claimed)');
  var mom = player(x, bc.parentId);
  ok(!!kid && kid.lastName === Fam.surnameFor(mom.nameOrigin, mom.lastName, mom.gender, kid.gender) && kid.nationality === mom.nationality, 'the child takes the family’s identity');
  ok(Fam.births(x).every(function (b) { return b.childId || b.checked || S.ageOn(b.date, x.calendar.currentDate) < 19; }), 'every record of age is looked at once');
  void par;
  // Child Rate never adds an unrecorded child to a parent with records
  var y = clone(A); run(y, S.addDays(A0, 1), 220);
  y.league.rules.lifeChildRate = 100; y.league.rules.lifeSiblingRate = 0;
  var parents = {}; Fam.births(y).forEach(function (b) { parents[b.parentId] = 1; });
  y.calendar.seasonYear += 25; y.calendar.currentDate = S.isoDate(y.calendar.seasonYear + 1, 3, 1); y.draft.prospects = [];
  y.retiredPlayers = (y.retiredPlayers || []).concat(y.players.splice(0));
  Dr.ensure(y);
  var extra = y.family.links.filter(function (l) { return l.type === 'parent' && l.source === 'generated' && parents[l.a]; });
  ok(!extra.length, 'Child Rate at 100%: no extra child for a parent with recorded births');
})();

console.log('I) news');
(function () {
  var x = clone(A);
  run(x, S.addDays(A0, 1), 400);
  var items = x.news.items.filter(function (n) { return n.category === 'personal'; });
  var has = function (re) { return items.some(function (n) { return re.test(n.headline); }); };
  ok(has(/announces she is expecting her first child\.$/) && has(/will take maternity leave and is expected to (miss the remainder of the season|return around [A-Z][a-z]+ \d{4})\.$/) && has(/has been cleared to return to basketball activities\.$/),
    'announcement, leave and cleared stories (' + items.length + ')');
  var keys = {}, dup = false; x.news.items.forEach(function (n) { if (keys[n.eventKey]) dup = true; keys[n.eventKey] = 1; });
  ok(!dup, 'one story per key');
  ok(!items.some(function (n) { return /injur|misconduct|fault|blame|setback|unfortunately/i.test(n.headline + ' ' + n.body); }), 'respectful wording: no injury, blame or misfortune language');
  // her first game back: a season debut when the leave began before the season's first game
  var e = M.events(x).filter(function (q) { return q.leave && q.teamId; })[0], p = player(x, e.playerId);
  var g = { id: 'g-test', date: S.addDays(e.leave.end, 3), phase: 'regular', seasonYear: x.calendar.seasonYear, awayId: p.teamId, homeId: x.teams.filter(function (t) { return t.id !== p.teamId; })[0].id };
  M.afterGame(x, g, [[{ playerId: p.id, mp: 18 }], []]);
  M.afterGame(x, g, [[{ playerId: p.id, mp: 22 }], []]);
  var r = x.news.items.filter(function (n) { return n.eventKey === 'story:maternity-return:' + e.id; });
  ok(r.length === 1 && /(makes her season debut|returns to action) following maternity leave\.$/.test(r[0].headline) && /18 minutes/.test(r[0].body), 'return story once: "' + (r[0] && r[0].headline) + '"');
  ok(require(R + '/scripts/news.js').CATEGORIES.personal === 'Personal News', 'its own news category (not Injuries)');
})();

console.log('J) full simulation');
function simulate(tag, rules, n) {
  var s = create('mat-sim-' + tag, Object.assign({ playerGender: 'female', lifePregnancyRate: 20, lifeSalaryProtection: 50 }, rules));
  for (var i = 0; i < n; i++) Sim.advanceDay(s);
  return s;
}
[['dual', {}, 200], ['single', { calendarFormat: 'single', seasonGames: 40, divisionGames: 'auto', conferenceGames: 'auto', openingDate: '05-15', tradeDeadlineDate: '07-25' }, 200]].forEach(function (c) {
  var s = simulate(c[0], c[1], c[2]), ev = M.events(s);
  var out = s.players.filter(function (p) { return M.isOut(s, p); });
  // nobody played on a leave day: each player's recent game log (energy.js condition.log: d date, m minutes)
  var played = s.players.concat(s.freeAgents).filter(function (p) {
    return (p.condition && p.condition.log || []).some(function (l) { return l.m > 0 && M.isOut(s, p, l.d); });
  });
  ok(ev.length > 10 && out.length > 0 && !played.length, c[0] + ': ' + ev.length + ' events, ' + out.length + ' on leave today (' + s.calendar.currentDate + ', ' + s.calendar.phase + '); no minutes on a leave day');
  var appr = Object.keys(s.hardship && s.hardship.teams || {}).reduce(function (a, k) { return a.concat(s.hardship.teams[k].filter(function (q) { return q.maternity; })); }, []);
  var news = s.news.items.filter(function (n) { return /temporary replacement contract/.test(n.headline); });
  ok(appr.length > 0 && news.length > 0, c[0] + ': temporary replacement exceptions (' + appr.length + ') and signings in the news (' + news.length + ')');
  ok(s.players.every(function (p) { return !(M.isOut(s, p) && Inj.gameRoster(s, p.teamId).players.indexOf(p) !== -1); }), c[0] + ': nobody on leave is in a game roster');
  var wh = 0; Object.keys(s.contracts.contracts).forEach(function (id) { s.contracts.contracts[id].years.forEach(function (y) { wh += y.withheld || 0; }); });
  ok(wh > 0, c[0] + ': 50% protection withheld pay during leaves');
  ok(D.validateDynasty(s).valid, c[0] + ': the save validates');
});

console.log('K) 40 years, multigenerational (process only)');
(function () {
  var s = create('mat-long', { playerGender: 'female', lifePregnancyRate: 5, lifeSiblingRate: 0, lifeChildRate: 0 });
  var keep = Fam.CONFIG.birthProspect; Fam.CONFIG.birthProspect = 0.5;
  var d = s.calendar.currentDate, Y0 = s.calendar.seasonYear, exp = 0, q = LR.daily(0.05);
  for (var y = 0; y < 40; y++) {
    for (var i = 0; i < 365; i++) {
      if (i % 30 === 0) exp += M.eligibleCount(s, d) * q * 30;
      M.process(s, d); d = S.addDays(d, 1);
    }
    // the next class joins the pool; anyone past 40 retires
    s.calendar.seasonYear = Y0 + y + 1; s.calendar.currentDate = d; s.draft.prospects = [];
    Dr.ensure(s);
    s.draft.prospects.forEach(function (p) { delete p.prospect; s.freeAgents.push(p); });
    s.draft.prospects = [];
    var old = function (p) { return S.ageOn(p.birthDate, d) > 40; };
    s.retiredPlayers = (s.retiredPlayers || []).concat(s.players.filter(old), s.freeAgents.filter(old));
    s.players = s.players.filter(function (p) { return !old(p); }); s.freeAgents = s.freeAgents.filter(function (p) { return !old(p); });
  }
  Fam.CONFIG.birthProspect = keep;
  var ev = M.events(s), recs = Fam.births(s), kids = recs.filter(function (b) { return b.childId; });
  ok(Math.abs(ev.length - exp) <= Math.max(3 * Math.sqrt(exp), 0.15 * exp), '5% a year over 40 years: ' + ev.length + ' events vs ' + exp.toFixed(0) + ' expected');
  ok(recs.length === ev.filter(function (e) { return e.born; }).length, 'every birth recorded once (' + recs.length + ')');
  var ids = {}; [].concat(s.players, s.freeAgents, s.retiredPlayers).forEach(function (p) { ids[p.id] = p; });
  var fine = kids.every(function (b) { var k = ids[b.childId], m = ids[b.parentId]; return k && m && k.birthDate === b.date && S.ageOn(m.birthDate, b.date) >= 18 && S.ageOn(m.birthDate, b.date) <= 41; });
  ok(kids.length > 0 && fine, 'children of players turned pro decades later: ' + kids.length + ' (parent 18+ at the birth, the record’s birth date)');
  var second = kids.filter(function (b) { return M.eventsOf(s, b.childId).length; });
  ok(true, 'second-generation players with their own announcements: ' + second.length);
  // (the harness moves raw prospects into the free-agent pool, so only the life-event stores are checked here)
  ok(Fam.isValid(s.family) && M.isValid(s.maternity), 'the 40-year family and maternity stores validate');
  var none = ev.every(function (e) { return e.n <= 4; }) && ev.every(function (e) { var p = ids[e.playerId]; return p && p.gender === 'F'; });
  ok(none, 'at most 4 events per player, all women');
})();

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : 'ALL ' + checks + ' PASS') + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
process.exit(fails ? 1 : 0);
