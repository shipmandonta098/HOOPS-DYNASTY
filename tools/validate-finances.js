#!/usr/bin/env node
/* Dev tool: franchise finances (scripts/franchise-finance.js).
     · a new dynasty: every team gets cash by market, fan hype in range, a ticket
       price inside the range (the recommended one); the save is valid
     · pricing: a higher price never sells more seats; the recommended price earns
       at least as much (tickets + concessions) as the cheapest and dearest prices
     · games: attendance never above capacity, varies from game to game, ticket
       revenue = paid attendance × price, preseason games aren't booked, a game
       recorded twice is booked once, hype moves gradually (step cap)
     · paydays: player salaries booked = what the contracts actually paid; for every
       team cash = opening cash + revenue − expenses; attendance ranks 1..N
     · payroll status: floor / cap / tax differences, tax bill and flags agree
     · a full season and the rollover: tax booked = the tax bill on the final payroll,
       a frozen history row with that season's thresholds (unchanged by later rule
       edits), closing cash = next season's opening cash, season totals reset
     · save / load (JSON round trip) and the migration from schema 31 (earlier
       seasons shown as not tracked, nothing invented)
     node tools/validate-finances.js [franchise=3] */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var K = require('../scripts/contracts.js');
var Fin = require('../scripts/finance.js');
var FF = require('../scripts/franchise-finance.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; }
function sum(o) { return Object.keys(o).reduce(function (s, k) { return s + o[k]; }, 0); }
var save = D.createDynasty({ leagueName: 'Finance League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-00' + (Number(process.argv[2]) || 3) }, F);
var Y = save.calendar.seasonYear, rg = FF.ticketRange(save);

console.log('A new dynasty');
ok(D.validateDynasty(save).valid, 'valid save');
var T = save.finances.teams;
ok(save.teams.every(function (t) { return T[t.id] && FF.isValidTeam(T[t.id]); }), 'every team has a finance record');
ok(save.teams.every(function (t) { return T[t.id].cash === Math.round(FF.MODEL.openingCash[t.marketSize || 'medium'] * save.finances.config.salaryCap / FF.MODEL.baseCap); }), 'opening cash by market (scaled to the cap)');
ok(save.teams.every(function (t) { return T[t.id].hype >= 5 && T[t.id].hype <= 95; }), 'hype in range');
ok(save.teams.every(function (t) { var p = T[t.id].ticketPrice; return p >= rg.min && p <= rg.max && p === FF.recommendedPrice(save, t.id); }), 'prices in range ($' + rg.min + '–$' + rg.max + ')');
var hypes = save.teams.map(function (t) { return T[t.id].hype; });
console.log('     hype ' + Math.min.apply(null, hypes) + '–' + Math.max.apply(null, hypes));

console.log('Pricing');
var u = save.userTeamId, mono = true, prev = Infinity;
for (var p = rg.min; p <= rg.max; p += 5) { var a = FF.projection(save, u, p).attendance; if (a > prev) mono = false; prev = a; }
ok(mono, 'a higher price never sells more seats');
var revAt = function (p) { var x = FF.projection(save, u, p); return x.ticketRevenue + x.concessions; };
var rec = FF.recommendedPrice(save, u);
ok(revAt(rec) >= revAt(rg.min) && revAt(rec) >= revAt(rg.max), 'recommended $' + rec + ' beats the extremes');
ok(FF.projection(save, u, rg.max).attendance < FF.projection(save, u, rec).attendance, 'the top price empties seats');
var copy = JSON.parse(JSON.stringify(save));
ok(FF.setTicketPrice(copy, u, 99999) === rg.max && FF.setTicketPrice(copy, u, 1) === rg.min && FF.setTicketPrice(copy, u, 87.6) === 88, 'price clamped to the range, whole dollars');

console.log('Games and paydays');
var att = [], sold = 0, open = [], overCap = 0, gateOff = 0, steps = 0, bigStep = 0, pre = 0;
var orig = FF.recordGame;
FF.recordGame = function (sv, g) {
  var h0 = sv.finances.teams[g.homeId] ? sv.finances.teams[g.homeId].hype : null, price = h0 == null ? 0 : sv.finances.teams[g.homeId].ticketPrice;
  var r = orig.apply(this, arguments);
  if (g.phase === 'preseason' && r) pre++;
  if (!r) return r;
  att.push(r.attendance);
  if (r.attendance >= r.capacity) sold++; else open.push(r.attendance);
  if (r.attendance > r.capacity) overCap++;
  if (!r.playoffs && r.gate !== r.attendance * price) gateOff++;
  var d = Math.abs(sv.finances.teams[g.homeId].hype - h0); steps++; if (d > FF.MODEL.hype.maxStep + 1e-9) bigStep++;
  return r;
};
var days = 0;
while (days < 60) { G.advanceDay(save); days++; }
ok(att.length > 100, att.length + ' games booked in ' + days + ' days');
ok(overCap === 0, 'attendance never above capacity');
ok(sold < att.length * 0.9 && new Set(open).size > open.length * 0.9, 'attendance varies (' + Math.round(sold / att.length * 100) + '% sellouts; ' + new Set(open).size + ' distinct crowds in ' + open.length + ' other games)');
ok(gateOff === 0, 'ticket revenue = attendance × price for every game');
ok(pre === 0, 'preseason games not booked');
ok(bigStep === 0 && steps > 0, 'hype moves at most ' + FF.MODEL.hype.maxStep + ' a game');
ok(save.teams.some(function (t, i) { return Math.abs(save.finances.teams[t.id].hype - hypes[i]) > 2; }), 'hype has moved for some teams');
var done = save.schedule.seasons[Y].games.filter(function (g) { return g.status === 'final' && g.phase === 'regular'; })[0];
var cash0 = save.finances.teams[done.homeId].cash;
ok(FF.recordGame(save, done) === null && save.finances.teams[done.homeId].cash === cash0, 'a game recorded twice is booked once');
FF.recordGame = orig;

function ledgerChecks(label) {
  var bad = 0, salBad = 0, earned = {};
  Object.keys(save.contracts.earnings).forEach(function (pid) {
    save.contracts.earnings[pid].forEach(function (e) { if (e.seasonYear === save.calendar.seasonYear && e.kind !== 'dead') earned[e.teamId] = (earned[e.teamId] || 0) + e.amount; });
  });
  save.teams.forEach(function (t) {
    var s = save.finances.teams[t.id].seasons[save.calendar.seasonYear];
    if (Math.abs(s.openingCash + sum(s.revenue) - sum(s.expenses) - save.finances.teams[t.id].cash) > 1) bad++;
    if (Math.abs(s.expenses.salaries - (earned[t.id] || 0)) > 1) salBad++;
    if (s.revenue.tickets !== s.ticketRevenue) bad++;
  });
  ok(bad === 0, label + ': cash = opening + revenue − expenses, for every team');
  ok(salBad === 0, label + ': salaries booked = salaries the contracts paid');
}
ledgerChecks('mid-season');
var m = FF.summary(save, u);
ok(m.obligations.salaryRemaining > 0, 'salary still to come: ' + Fin.money(m.obligations.salaryRemaining));
var ranks = FF.attendanceRanks(save, Y), rv = Object.keys(ranks).map(function (k) { return ranks[k]; }).sort(function (a, b) { return a - b; });
ok(rv.length === save.teams.length && rv.every(function (r, i) { return r === i + 1; }), 'attendance ranks 1..' + rv.length);

console.log('Payroll status');
var allOk = save.teams.every(function (t) {
  var s = FF.payrollStatus(save, t.id), c = save.finances.config, pay = K.teamPayroll(save, t.id);
  return s.payroll === pay && s.salaryFloor === (typeof c.minPayroll === 'number' ? c.minPayroll : Math.round(c.salaryCap * 0.9)) && s.floorDiff === pay - s.salaryFloor && s.capSpace === c.salaryCap - pay &&
    s.taxDiff === pay - c.luxuryTax && s.taxBill === Fin.taxBill(pay, c) &&
    (s.flags.indexOf('below-floor') !== -1) === (pay < s.salaryFloor) && (s.flags.indexOf('over-cap') !== -1) === (pay > c.salaryCap) && (s.flags.indexOf('over-tax') !== -1) === (pay > c.luxuryTax);
});
ok(allOk, 'floor / cap / tax differences, tax bill and flags agree for every team');

console.log('A full season and the rollover');
while (save.calendar.phase !== 'offseason' && days < 400) { G.advanceDay(save); days++; }
ledgerChecks('season end');
var pays = {}; save.teams.forEach(function (t) { pays[t.id] = K.teamPayroll(save, t.id); });
var cashEnd = {}; save.teams.forEach(function (t) { cashEnd[t.id] = save.finances.teams[t.id].cash; });
G.startNextSeason(save);
var Y2 = save.calendar.seasonYear, taxOk = true, carry = true, reset = true;
save.teams.forEach(function (t) {
  var r = save.finances.teams[t.id], s = r.seasons[Y];
  if (!s.closed || s.taxPaid !== Fin.taxBill(s.payroll, save.finances.config) || s.expenses.tax !== s.taxPaid) taxOk = false;
  if (s.closingCash !== cashEnd[t.id] - s.taxPaid - (s.floorPenalty || 0) + (s.floorShare || 0) - (s.expenses.sharingOut || 0) + (s.revenue.sharingIn || 0) + (s.revenue.taxShare || 0) || (r.seasons[Y2] && r.seasons[Y2].openingCash !== s.closingCash)) carry = false;
  if (r.seasons[Y2] && (sum(r.seasons[Y2].revenue) !== 0 || r.seasons[Y2].homeGames !== 0)) reset = false;
});
ok(taxOk, 'luxury tax booked once, at the close, on the final payroll (' + save.teams.filter(function (t) { return save.finances.teams[t.id].seasons[Y].taxPaid > 0; }).length + ' taxpayers)');
ok(carry, 'closing cash carries into the next season');
ok(reset, 'season totals reset for the new season');
var h = FF.history(save, u), old = h.filter(function (r) { return r.seasonYear === Y; })[0];
ok(old && old.tracked && !old.current && old.wins + old.losses >= 80 && old.salaryCap === save.finances.config.salaryCap, 'history row for ' + Y + ': ' + (old ? old.wins + '–' + old.losses + ', ' + Fin.money(old.net) + ' net' : 'missing'));
save.finances.config.salaryCap += 5000000;
ok(FF.history(save, u).filter(function (r) { return r.seasonYear === Y; })[0].salaryCap === old.salaryCap, 'a later cap change leaves the frozen row alone');
save.finances.config.salaryCap -= 5000000;
var nets = save.teams.map(function (t) { var s = save.finances.teams[t.id].seasons[Y]; return sum(s.revenue) - sum(s.expenses); });
console.log('     season nets ' + Fin.money(Math.min.apply(null, nets)) + ' to ' + Fin.money(Math.max.apply(null, nets)) + '; hype after ' + save.teams.map(function (t) { return Math.round(save.finances.teams[t.id].hype); }).sort(function (a, b) { return a - b; }).join(' '));
ok(save.teams.every(function (t) { var s = save.finances.teams[t.id].seasons[Y]; return s.avgAttendance <= FF.capacity(save, t.id); }), 'season average attendance within capacity');

console.log('Save / load and migration');
var loaded = JSON.parse(JSON.stringify(save));
ok(D.validateDynasty(loaded).valid, 'valid after a JSON round trip');
ok(JSON.stringify(FF.summary(loaded, u)) === JSON.stringify(FF.summary(save, u)), 'summary unchanged by save / load');
var oldSave = JSON.parse(JSON.stringify(save));
delete oldSave.finances.teams; delete oldSave.finances.config.salaryFloorPct; delete oldSave.finances.config.tickets; oldSave.schemaVersion = 31;
var mig = D.migrate(oldSave);
ok(mig.schemaVersion === D.SCHEMA_VERSION && D.validateDynasty(mig).valid, 'schema 31 save migrates to ' + D.SCHEMA_VERSION + ' and validates');
var mh = FF.history(mig, mig.userTeamId);
ok(mh.some(function (r) { return r.seasonYear === Y && r.tracked === false; }) && mh.some(function (r) { return r.current; }), 'earlier season shown as not tracked; the current season is tracked from today');

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nAll finance checks passed');
process.exit(fails ? 1 : 0);
