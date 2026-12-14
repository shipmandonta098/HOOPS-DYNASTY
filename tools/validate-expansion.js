#!/usr/bin/env node
/* Validates HDExpansion (scripts/expansion.js), the PR1 part: franchises, approval, rules.
     A setup: schema, empty store, default expansion rules, overview 'none', valid save
     B create: catalog and custom franchises, unique ids, catalog entries taken are no longer offered,
       duplicate names / nicknames / abbreviations rejected (against the league and other franchises)
     C approve: status, news (once, importance 4), announcement facts, per-offseason limit,
       feasibility (rules that can't produce the selections are rejected, not overridden),
       editing (details, inaugural move into a full season rejected), cancel (draft deleted,
       approved kept as canceled + news), rules validation (ranges, picks ≤ roster size)
     D calendar: the timeline has no dates before the Finals; after them the protection period
       opens the next day and the draft is CONFIG.protectionDays later; edits / cancel / expansion
       rule changes are refused once the protection period opens; after the lottery the earliest
       inaugural season moves a year out
     E save / load: validateDynasty, migration from 44 (store + default rules), bad store rejected
   Usage: node tools/validate-expansion.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var fakeUUID = function () { return 'xp-check-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: fakeUUID }, configurable: true, writable: true }); } catch (e) { /* keep the real one */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var X = require('../scripts/expansion.js');
var DR = require('../scripts/draft.js');
var Sn = require('../scripts/season.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(clone(s)); return v.valid ? '' : v.errors.join('; '); }
function news(s, re) { return s.news.items.filter(function (n) { return re.test(String(n.eventKey || '').replace(/^story:/, '')); }); }
var TM = require('../scripts/teams.js');
function catalog(s) { return TM.availableExpansion(X.otherTeams(s, null)).filter(function (c) { return !X.active(s).some(function (a) { return a.source === c.id; }); }); }
function rulesWith(s, o) { return Object.assign({}, s.league.rules, o); }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'Expansion League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var Y = base.calendar.seasonYear;
console.log('League (seed ' + SEED + ') on ' + base.calendar.currentDate + ', ' + base.teams.length + ' teams');

console.log('A) setup');
(function () {
  var s = clone(base);
  ok(s.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION >= 45 && X.isValid(s.expansion), 'schema ' + s.schemaVersion + ', store valid');
  ok(!s.expansion.franchises.length && !s.expansion.history.length, 'empty store');
  var r = X.rules(s);
  ok(r.expansionProtect === 8 && r.expansionMaxLoss === 1 && r.expansionPicks === 12 && r.expansionOrder === 'alternate' && r.expansionRookie === 'after-lottery' && r.expansionPerYear === 2, 'default rules ' + JSON.stringify(r));
  ok(Object.keys(X.DEFAULTS).every(function (k) { return s.league.rules[k] === X.DEFAULTS[k]; }), 'rules stored on the league');
  var o = X.overview(s);
  ok(o.status.key === 'none' && o.teams === 30 && o.projected === 30 && o.earliest === Y + 1, 'overview: none, 30 teams, earliest ' + o.earliest);
  ok(!valid(s), 'new dynasty validates ' + valid(s));
})();

var approvedSave;
console.log('B) create');
(function () {
  var s = clone(base), cat = catalog(s);
  ok(cat.length > 0, cat.length + ' catalog franchises not in the league');
  var a = X.create(s, { source: cat[0].id });
  ok(a.ok && a.franchise.id === 'xp-1' && a.franchise.status === 'draft' && a.franchise.team.franchiseId === cat[0].id && !Object.keys(a.errors).filter(function (k) { return k !== 'region'; }).length, 'catalog franchise ' + a.franchise.team.city + ' ' + a.franchise.team.name + ' (' + Object.keys(a.errors).join(',') + ')');
  ok(catalog(s).every(function (f) { return f.id !== cat[0].id; }), 'a taken catalog entry is no longer offered');
  var b = X.create(s, {});
  ok(b.ok && b.franchise.id === 'xp-2' && b.franchise.team.franchiseId === 'xp-2' && b.franchise.source === null, 'custom franchise xp-2');
  // duplicates: an existing team's full name, its nickname, its abbreviation, and another franchise's
  var t = s.teams[0], cust = b.franchise;
  var r1 = X.update(s, cust.id, Object.assign({}, cust.team, { city: t.city, name: t.name }), { region: 'X' });
  ok(!r1.ok && Object.keys(r1.errors).length, 'existing team’s name rejected: ' + JSON.stringify(r1.errors));
  var r2 = X.update(s, cust.id, Object.assign({}, cust.team, { city: 'Nowhere', name: t.name }), { region: 'X' });
  ok(!r2.ok, 'existing team’s nickname rejected');
  var r3 = X.update(s, cust.id, Object.assign({}, cust.team, { city: 'Nowhere', name: 'Novas', abbreviation: t.abbreviation }), { region: 'X' });
  ok(!r3.ok, 'existing abbreviation rejected');
  var r4 = X.update(s, cust.id, Object.assign({}, cust.team, { city: a.franchise.team.city, name: a.franchise.team.name }), { region: 'X' });
  ok(!r4.ok, 'another franchise’s name rejected');
  var r5 = X.update(s, cust.id, Object.assign({}, cust.team, { city: 'Halifax', name: 'Harbor', abbreviation: 'HLH', arenaName: 'Harbourfront Centre' }), { region: 'Nova Scotia' });
  if (!r5.ok) console.log('    ' + JSON.stringify(r5.errors));
  ok(r5.ok && cust.team.city === 'Halifax' && cust.region === 'Nova Scotia', 'valid edit saved (' + (r5.changed || []).join(',') + ')');
  var r6 = X.update(s, cust.id, null, { region: 'x'.repeat(X.CONFIG.regionMax + 1) });
  ok(!r6.ok && r6.errors.region, 'region length checked');
  var r7 = X.update(s, cust.id, null, { inaugural: Y });
  ok(!r7.ok && r7.errors.inaugural, 'a past / current inaugural season rejected');
  ok(!valid(s), 'save with drafts validates ' + valid(s));
})();

console.log('C) approve, edit, cancel, rules');
(function () {
  var s = clone(base), cat = catalog(s);
  var a = X.create(s, { source: cat[0].id }).franchise; X.update(s, a.id, null, { region: 'Region A' });
  var nBefore = s.news.items.length;
  var r = X.approve(s, a.id);
  ok(r.ok && a.status === 'approved' && a.approved === s.calendar.currentDate, 'approved on ' + a.approved);
  var n = news(s, /^expansion-approved:/);
  ok(n.length === 1 && n[0].importance === 4 && n[0].category === 'franchise' && s.news.items.length === nBefore + 1, 'one news story: ' + (n[0] && n[0].headline));
  ok(r.announcement.sizeFrom === 30 && r.announcement.sizeTo === 31 && r.announcement.inaugural === Y + 1 && /are joining the Expansion League\./.test(r.announcement.headline), 'announcement 30 → 31, ' + r.announcement.inauguralLabel);
  ok(!X.approve(s, a.id).ok && news(s, /^expansion-approved:/).length === 1, 'approving twice refused, no duplicate news');
  ok(!a.announced && X.markAnnounced(s, a.id).announced, 'announcement shown once (flag)');
  var b = X.create(s, { source: cat[1].id }).franchise; X.update(s, b.id, null, { region: 'Region B' });
  ok(X.approve(s, b.id).ok, 'second franchise for ' + (Y + 1) + ' approved');
  var c = X.create(s, { source: cat[2].id }).franchise; X.update(s, c.id, null, { region: 'Region C' });
  var rc = X.approve(s, c.id);
  ok(!rc.ok && rc.errors.inaugural, 'third for the same season refused (limit 2): ' + rc.errors.inaugural);
  X.update(s, c.id, null, { inaugural: Y + 2 });
  ok(X.approve(s, c.id).ok, 'third approved for ' + (Y + 2));
  var o = X.overview(s);
  ok(o.approved === 3 && o.projected === 33 && o.seasons.length === 2 && o.seasons[0].size === 32 && o.status.key === 'approved', 'overview: 3 incoming, 32 then 33');
  ok(X.announcement(s, c.id).sizeFrom === 32 && X.announcement(s, c.id).sizeTo === 33, 'later announcement counts earlier franchises');
  var mv = X.update(s, c.id, null, { inaugural: Y + 1 });
  ok(!mv.ok && mv.errors.inaugural && c.inaugural === Y + 2, 'moving into a full season refused');
  // cancel
  var d = X.create(s, {}).franchise;
  ok(X.cancel(s, d.id).removed && !X.byId(s, d.id), 'a draft is deleted');
  var cn = X.cancel(s, c.id);
  ok(cn.canceled && c.status === 'canceled' && news(s, /^expansion-canceled:/).length === 1 && X.overview(s).projected === 32, 'approved → canceled, news, projection back to 32');
  ok(!X.cancel(s, c.id).ok, 'cancel twice refused');
  ok(!valid(s), 'save validates ' + valid(s));
  approvedSave = s;
  // feasibility: rules that can't produce the selections
  var f = clone(base), e = X.create(f, { source: cat[0].id }).franchise; X.update(f, e.id, null, { region: 'R' });
  var ch = D.changeRules(f, rulesWith(f, { expansionProtect: 13, expansionPicks: 15 }));
  ok(ch.ok, 'rules changed to protect 13 / 15 picks ' + JSON.stringify(ch.errors));
  var fz = X.feasibility(f, e.inaugural, [e]);
  var ra = X.approve(f, e.id);
  ok(!fz.ok === !ra.ok && (fz.ok || (ra.errors.rules && e.status === 'draft')), 'feasibility ' + fz.supply + '/' + fz.need + ' → ' + (ra.ok ? 'approved' : ra.errors.rules));
  // rules validation
  ok(!D.changeRules(clone(base), rulesWith(base, { expansionProtect: 3 })).ok, 'protect below the range rejected');
  ok(!D.changeRules(clone(base), rulesWith(base, { expansionOrder: 'random' })).ok, 'unknown draft order rejected');
  ok(!D.changeRules(clone(base), rulesWith(base, { expansionPicks: base.league.rules.rosterSize + 1 })).ok || base.league.rules.rosterSize >= X.OPTIONS.expansionPicks.max, 'picks above the roster size rejected');
  ok(D.changeRules(clone(base), rulesWith(base, { expansionOrder: 'snake', expansionPerYear: 4 })).ok, 'snake order / 4 per year accepted');
})();

console.log('D) calendar');
(function () {
  var s = clone(approvedSave), f = X.incoming(s)[0];
  var t = X.timeline(s, f.inaugural);
  ok(!t.finalsEnd && !t.protectionOpens && !t.expansionDraft && t.when === 'after the ' + f.inaugural + ' Finals', 'before the Finals: no dates (' + t.when + ')');
  var DY = Y + 1;
  var pre = clone(s); G.advanceTo(pre, Sn.addDays(DR.lotteryDate(DY), -1));
  ok(X.earliestInaugural(pre) === Y + 1 && !X.locked(pre, X.byId(pre, f.id)), 'the day before the lottery: earliest ' + X.earliestInaugural(pre) + ', still editable');
  G.advanceTo(pre, DR.lotteryDate(DY)); G.advanceDay(pre);
  ok(X.earliestInaugural(pre) === Y + 2, 'after the lottery: earliest ' + X.earliestInaugural(pre));
  G.advanceTo(s, Sn.addDays(DR.draftDate(DY), -1));   // the lottery (May) is already past; the Finals end before the rookie draft
  t = X.timeline(s, f.inaugural);
  ok(!!t.finalsEnd && t.protectionOpens === Sn.addDays(t.finalsEnd, 1) && t.expansionDraft === Sn.addDays(t.protectionOpens, X.CONFIG.protectionDays), 'Finals ' + t.finalsEnd + ' → protection ' + t.protectionOpens + ' → draft ' + t.expansionDraft);
  ok(X.locked(s, f) && X.overview(s).status.key === 'processing', 'locked once the protection period opens');
  ok(!X.update(s, f.id, null, { region: 'Changed' }).ok && f.region !== 'Changed', 'edits refused');
  ok(X.cancel(s, f.id).reason === 'processing' && f.status === 'approved', 'cancel refused');
  var ch = D.changeRules(s, rulesWith(s, { expansionProtect: 9 }));
  ok(!ch.ok && ch.errors.expansionProtect, 'expansion rules frozen: ' + ch.errors.expansionProtect);
  ok(D.changeRules(s, rulesWith(s, {})).ok, 'other rule saves still work');
  var ny = X.create(s, {}).franchise;
  ok(ny.inaugural === Y + 2 && !X.locked(s, ny), 'a new franchise defaults to ' + ny.inaugural + ' and stays editable');
  X.cancel(s, ny.id);
  ok(X.inauguralOptions(s)[0] === Y + 2 && X.inauguralOptions(s).length === X.CONFIG.inauguralChoices, 'inaugural choices start at ' + (Y + 2));
  ok(!valid(s), 'save validates ' + valid(s));
})();

console.log('E) save / load, migration');
(function () {
  var s = clone(approvedSave);
  ok(!valid(JSON.parse(JSON.stringify(s))), 'round trip validates');
  var old = clone(base);
  delete old.expansion; Object.keys(X.DEFAULTS).forEach(function (k) { delete old.league.rules[k]; }); old.schemaVersion = 44;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && X.isValid(m.expansion) && !m.expansion.franchises.length, 'migration 44 → ' + m.schemaVersion + ': empty store');
  ok(Object.keys(X.DEFAULTS).every(function (k) { return m.league.rules[k] === X.DEFAULTS[k]; }), 'migration fills default rules');
  ok(!valid(m), 'migrated save validates ' + valid(m));
  var bad = clone(s); bad.expansion.franchises[0].status = 'bogus';
  ok(!!valid(bad), 'a bad franchise status is rejected');
  var bad2 = clone(s); bad2.expansion = { version: 1 };
  ok(!!valid(bad2), 'a malformed store is rejected');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
process.exit(fails ? 1 : 0);
