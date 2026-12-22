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
     F–I (PR2) protection lists, the expansion draft, the lottery and rookie draft, automatic paths
     J (PR3) franchise control (stay / take over: the old team's list by its staff, the switch on
       draft day, user selections, GM history), realignment (suggested / manual plans, refusals,
       applied at the rollover before the schedule, past seasons untouched), the schedule check
       (odd teams × odd season length refused in League Rules and holding the rollover), and the
       new season's schedule (every team its full season, home and away split, no self-games)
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
var T = require('../scripts/trades.js');
var K = require('../scripts/contracts.js');
var Tx = require('../scripts/transactions.js');
var label = Sn.label;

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

console.log('D) calendar and lottery gating');
var atProtection;       // the approved save on the day the protection period opens (sections F–I)
var beforeProtection;   // the same save the day before (section J: the control choice is still open)
(function () {
  var s = clone(approvedSave), f = X.incoming(s)[0], DY = Y + 1;
  var t = X.timeline(s, f.inaugural);
  ok(!t.finalsEnd && !t.protectionOpens && !t.expansionDraft && t.when === 'after the ' + f.inaugural + ' Finals', 'before the Finals: no dates (' + t.when + ')');
  var ms = G.milestones(s).map(function (m) { return m.key; });
  ok(ms.indexOf('lottery') === -1 && ms.indexOf('expansionDraft') === -1, 'Advance-to menu: no invented lottery / expansion dates before the Finals');
  ok(DR.lotteryStatus(s, DY).key === 'upcoming' && /after the expansion draft/.test(DR.lotteryStatus(s, DY).detail), 'lottery status: ' + DR.lotteryStatus(s, DY).detail);
  // an ordinary year (no franchise for Y+1): the lottery in May moves the earliest inaugural season out
  var plain = clone(base); G.advanceTo(plain, DR.lotteryDate(DY)); G.advanceDay(plain);
  ok(!!plain.draft.years[DY].lottery && X.earliestInaugural(plain) === Y + 2, 'ordinary year: lottery held ' + (plain.draft.years[DY].lottery || {}).date + ', earliest inaugural ' + X.earliestInaugural(plain));
  // the expansion year: no lottery in May
  G.advanceTo(s, Sn.addDays(DR.lotteryDate(DY), 7));
  ok(!s.draft.years[DY].lottery, 'expansion year: no lottery in May');
  ok(X.earliestInaugural(s) === Y + 1 && !X.locked(s, f), 'until the protection period, ' + label(Y + 1) + ' stays open and the franchise editable');
  var n = 0; while (!X.draftOf(s, DY) && n++ < 90) { var snap = clone(s); G.advanceDay(s); if (X.draftOf(s, DY)) beforeProtection = snap; }
  var dr = X.draftOf(s, DY);
  t = X.timeline(s, DY);
  ok(!!dr && s.calendar.currentDate === t.protectionOpens && t.protectionOpens === Sn.addDays(t.finalsEnd, 1), 'protection opens the day after the Finals: ' + t.finalsEnd + ' → ' + t.protectionOpens);
  ok(t.expansionDraft === Sn.addDays(t.protectionOpens, X.CONFIG.protectionDays) && Sn.compareDates(t.expansionDraft, DR.draftDate(DY)) < 0, 'expansion draft ' + t.expansionDraft + ', before rookie draft night ' + DR.draftDate(DY));
  ms = G.milestones(s);
  var mk = {}; ms.forEach(function (m) { mk[m.key] = m.date; });
  ok(mk.protection === t.protectionOpens && mk.expansionDraft === t.expansionDraft && mk.lottery === t.expansionDraft, 'milestones: protection, expansion draft, lottery');
  ok(X.locked(s, f) && X.overview(s).status.key === 'processing', 'locked once the protection period opens');
  ok(!X.update(s, f.id, null, { region: 'Changed' }).ok && f.region !== 'Changed', 'edits refused');
  ok(X.cancel(s, f.id).reason === 'processing' && f.status === 'approved', 'cancel refused');
  var ch = D.changeRules(s, rulesWith(s, { expansionProtect: 9 }));
  ok(!ch.ok && ch.errors.expansionProtect, 'expansion rules frozen: ' + ch.errors.expansionProtect);
  ok(D.changeRules(s, rulesWith(s, {})).ok, 'other rule saves still work');
  ok(X.earliestInaugural(s) === Y + 2, 'a season being processed takes no more franchises (earliest ' + X.earliestInaugural(s) + ')');
  var ny = X.create(s, {}).franchise;
  ok(ny.inaugural === Y + 2 && !X.locked(s, ny), 'a new franchise defaults to ' + ny.inaugural + ' and stays editable');
  X.cancel(s, ny.id);
  ok(!T.tradeWindow(s).open && T.tradeWindow(s).reason === 'expansion', 'trades frozen: ' + T.tradeWindow(s).detail);
  ok(!valid(s), 'save validates ' + valid(s));
  atProtection = s;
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


function rosterOf(s, tid) { return s.players.filter(function (p) { return p.teamId === tid; }); }
var DY = Y + 1;

console.log('F) protection lists');
(function () {
  var s = clone(atProtection), dr = X.draftOf(s, DY), user = s.userTeamId;
  var teams = X.existingTeams(s, DY);
  ok(teams.length === 30 && teams.every(function (t) { return dr.lists[t.id]; }), 'every existing franchise has a list (' + Object.keys(dr.lists).length + ')');
  ok(teams.filter(function (t) { return t.id !== user; }).every(function (t) {
    var L = dr.lists[t.id];
    return L.confirmed && L.by === 'cpu' && L.ids.length === Math.min(8, rosterOf(s, t.id).filter(function (p) { return X.eligible(s, p, DY); }).length) &&
      L.ids.every(function (id) { var p = s.players.filter(function (q) { return q.id === id; })[0]; return p && p.teamId === t.id && X.eligible(s, p, DY); });
  }), 'CPU lists: 8 eligible players of their own, submitted');
  // CPU logic isn't just the top 8 by OVR
  var differs = teams.filter(function (t) {
    var top = rosterOf(s, t.id).filter(function (p) { return X.eligible(s, p, DY); }).sort(function (a, b) { return b.overall - a.overall; }).slice(0, 8).map(function (p) { return p.id; }).sort().join();
    return top !== dr.lists[t.id].ids.slice().sort().join();
  }).length;
  ok(differs > 0, differs + ' teams protect something other than their top 8 by OVR (age, upside, contract, direction)');
  var L = dr.lists[user];
  ok(!L.confirmed && L.by === 'suggested' && L.ids.length === 8, 'your list: a suggestion, not confirmed');
  var mine = rosterOf(s, user).filter(function (p) { return X.eligible(s, p, DY); });
  var other = s.players.filter(function (p) { return p.teamId && p.teamId !== user; })[0];
  ok(X.setProtected(s, mine.slice(0, 9).map(function (p) { return p.id; })).reason === 'too-many', 'more than 8 refused');
  ok(X.setProtected(s, [other.id]).reason === 'ineligible', 'another team’s player refused');
  ok(X.setProtected(s, mine.slice(0, 5).map(function (p) { return p.id; })).ok && L.ids.length === 5 && L.by === 'user', 'a list of 5 saved');
  var w = X.protectionWarnings(s);
  ok(w.some(function (x) { return x.kind === 'slots'; }) && w.some(function (x) { return x.kind === 'risk'; }), 'warnings: ' + w.map(function (x) { return x.kind; }).join(', '));
  var tb = X.protectionTable(s);
  ok(tb.count === 5 && tb.limit === 8 && tb.open && tb.rows.length === rosterOf(s, user).length, 'protection table 5 / 8, open');
  ok(X.confirmProtected(s).ok && L.confirmed && !X.setProtected(s, []).ok && X.confirmProtected(s).reason === 'confirmed', 'confirmed lists are frozen');
  ok(X.start(s).reason === 'before-date', 'the draft can’t start before its day');
  ok(!valid(s), 'save validates ' + valid(s));
})();

var completed;
console.log('G) the expansion draft');
(function () {
  var s = clone(atProtection), dr = X.draftOf(s, DY), user = s.userTeamId;
  X.setProtected(s, X.suggest(s, user, DY, 8)); X.confirmProtected(s);
  var before = { teams: s.teams.length, players: s.players.length };
  var snap = {}; s.players.forEach(function (p) { var c = K.activeContract(s, p.id); snap[p.id] = { draft: JSON.stringify(p.draft || null), c: c ? JSON.stringify(c.years) : null, cid: c ? c.id : null }; });
  G.advanceTo(s, dr.date);
  ok(dr.status === 'ready' && s.teams.length === before.teams + 2, 'draft day: lists frozen, ' + s.teams.length + ' teams');
  var ids = dr.teams;
  ok(ids.every(function (id) {
    var t = s.teams.filter(function (x) { return x.id === id; })[0], f = X.byId(s, id);
    return t && f.status === 'joined' && s.league.teamIds.indexOf(id) !== -1 && s.league.conferences.some(function (c) { return c.teamIds.indexOf(id) !== -1; }) &&
      s.league.divisions.some(function (d) { return d.teamIds.indexOf(id) !== -1; }) && s.owners.some(function (o) { return o.teamId === id; }) && s.standings[id] &&
      s.coaches.byTeam[id] && s.draftPicks.picks[T.pickId(DY, 1, id)] && s.teamOps.teams[id] && s.finances.teams[id];
  }), 'the new teams joined: conference, division, owner, standings, coach, picks, staff, finances');
  ok(dr.pool.length > 0 && dr.pool.every(function (e) { return dr.lists[e.teamId].ids.indexOf(e.playerId) === -1; }), dr.pool.length + ' players exposed, none protected');
  ok(!valid(s), 'save validates on draft day ' + valid(s));
  ok(X.start(s).ok && dr.status === 'in-progress', 'started');
  var c0 = X.current(s, DY);
  ok(c0 && c0.overall === 1 && c0.teamId === dr.order[0] && !c0.user, 'pick 1 on the clock: ' + c0.teamId);
  ok(X.select(s, dr.pool[0].playerId).reason === 'not-your-pick' && X.select(s, dr.pool[0].playerId, { user: true }).reason === 'not-your-pick' && !dr.selections.length, 'a CPU franchise’s pick can’t be made by hand');
  var r = X.simRemaining(s, { includeUser: true });
  ok(dr.status === 'complete' && dr.selections.length === 24 && dr.shortfall === 0, r.made + ' selections, complete');
  // order: alternate by default
  ok(dr.selections.every(function (x, i) { return x.teamId === dr.teams[i % 2]; }), 'alternating order');
  var lost = {}; dr.selections.forEach(function (x) { lost[x.fromTeamId] = (lost[x.fromTeamId] || 0) + 1; });
  ok(Object.keys(lost).every(function (k) { return lost[k] <= 1; }), 'no team loses more than 1');
  ok(!dr.selections.some(function (x) { return dr.lists[x.fromTeamId].ids.indexOf(x.playerId) !== -1; }), 'no protected player taken');
  ok(dr.selections.every(function (x) {
    var p = s.players.filter(function (q) { return q.id === x.playerId; })[0], c = K.activeContract(s, x.playerId);
    return p.teamId === x.teamId && c && c.teamId === x.teamId && c.id === snap[x.playerId].cid && JSON.stringify(c.years) === snap[x.playerId].c && JSON.stringify(p.draft || null) === snap[x.playerId].draft;
  }), 'players and contracts moved intact (salary, years, options, guarantees); original draft info kept');
  var tx = s.transactions.items.filter(function (t) { return t.type === 'expansion-draft'; });
  ok(tx.length === 24 && /expansion draft/.test(Tx.describe(s, tx[0]).map(function (x) { return x.text || ''; }).join('')), '24 transactions: "' + Tx.describe(s, tx[0]).map(function (x) { return x.text || (x.name || ''); }).join('') + '"');
  var nk = s.news.items.filter(function (n) { return /expansion-pick:/.test(n.eventKey); }).map(function (n) { return n.eventKey; });
  ok(nk.length === 24 && new Set(nk).size === 24, '24 selection stories, no duplicates');
  ok(ids.every(function (id) { return rosterOf(s, id).length === 12 && s.lineups[id] && Object.keys(s.lineups[id]).length === 5 && s.teams.filter(function (t) { return t.id === id; })[0].overall > 0; }), 'new rosters of 12 with lineups and ratings');
  ok(X.overview(s).history.length === 1 && X.overview(s).status.key === 'none', 'history recorded');
  ok(T.tradeWindow(s).open, 'trades reopen');
  ok(!valid(s), 'save validates ' + valid(s));
  // determinism: the same save, the same draft
  var s2 = clone(atProtection); X.setProtected(s2, X.suggest(s2, user, DY, 8)); X.confirmProtected(s2); G.advanceTo(s2, X.draftOf(s2, DY).date); X.start(s2); X.simRemaining(s2, { includeUser: true });
  ok(JSON.stringify(X.draftOf(s2, DY).selections.map(function (x) { return x.playerId; })) === JSON.stringify(dr.selections.map(function (x) { return x.playerId; })), 'deterministic (seeded)');
  completed = s;
})();

console.log('H) lottery, rookie draft placement, the new season');
(function () {
  var s = clone(completed), dr = X.draftOf(s, DY);
  ok(!s.draft.years[DY].lottery, 'no lottery before the expansion draft ended');
  G.advanceDay(s);
  var y = s.draft.years[DY];
  ok(!!y.lottery && y.lottery.date === dr.completed && y.lottery.teams.every(function (id) { return dr.teams.indexOf(id) === -1; }), 'lottery held ' + (y.lottery && y.lottery.date) + ' after the expansion draft, new teams outside it');
  var rows = DR.order(s, DY).rows, xr = rows.filter(function (r) { return dr.teams.indexOf(r.originalTeamId) !== -1; });
  var drawn = y.lottery.drawn.length;
  ok(xr.length === 4 && xr.filter(function (r) { return r.round === 1; }).map(function (r) { return r.pick; }).join() === [drawn + 1, drawn + 2].join(), 'after the lottery picks: round 1 picks ' + xr.filter(function (r) { return r.round === 1; }).map(function (r) { return r.pick; }).join(','));
  ok(rows.length === 64, '64 rookie picks');
  // the other placements
  ['first-non-lottery', 'last'].forEach(function (mode) {
    var c = clone(s); X.draftOf(c, DY).rules.rookie = mode;
    var r1 = DR.order(c, DY).rows.filter(function (r) { return r.round === 1; }), at = r1.map(function (r) { return r.originalTeamId; });
    var first = Math.min(at.indexOf(dr.teams[0]), at.indexOf(dr.teams[1])) + 1;
    ok(mode === 'last' ? first === 31 : first === y.lottery.teams.length + 1, mode + ': first new-team pick ' + first);
  });
  G.advanceTo(s, DR.draftDate(DY)); G.advanceDay(s);
  // the new teams' own four picks were all made (a new team may also have traded for another team's pick)
  ok(y.status === 'complete' && y.selections.filter(function (x) { return dr.teams.indexOf(x.originalTeamId) !== -1; }).length === 4, 'rookie draft: the new teams\' four picks were made');
  var res = G.startNextSeason(s);
  var sch = s.schedule.seasons[DY];
  ok(res.started && s.calendar.seasonYear === DY && dr.teams.every(function (id) {
    return sch.games.filter(function (g) { return g.phase === 'regular' && (g.homeId === id || g.awayId === id); }).length === s.league.rules.seasonGames && rosterOf(s, id).length >= 13;
  }), 'new season: full schedules and rosters for the new teams (' + dr.teams.map(function (id) { return rosterOf(s, id).length; }).join(', ') + ' players)');
  ok(s.teams.length === 32 && Object.keys(s.standings).length === 32, '32 teams, 32 standings rows');
  ok(!valid(s), 'save validates in the new season ' + valid(s));
  G.advanceTo(s, Sn.addDays(sch.calendar.opening, 10));
  ok(sch.games.some(function (g) { return g.status === 'final' && dr.teams.indexOf(g.homeId) !== -1; }), 'the new teams play their first games');
  ok(!valid(s), 'save validates after opening night ' + valid(s));
})();

console.log('I) automatic paths and shortfall');
(function () {
  // the user never confirms and advances past draft day: the list stands, the draft is held
  var s = clone(atProtection), dr = X.draftOf(s, DY);
  G.advanceTo(s, Sn.addDays(dr.date, 1));
  ok(dr.status === 'complete' && dr.lists[s.userTeamId].auto && dr.lists[s.userTeamId].confirmed, 'unconfirmed list used as it stood, draft held automatically');
  ok(!!s.draft.years[DY].lottery, 'the lottery follows the same day');
  // straight to the next season from the protection period
  var s2 = clone(atProtection);
  var r = G.startNextSeason(s2);
  ok(r.started && X.draftOf(s2, DY).status === 'complete' && s2.teams.length === 32 && !valid(s2), 'Advance to Next Season runs the expansion draft first ' + valid(s2));
  // rules that run out of players: the shortfall is reported, never filled silently
  var s3 = clone(atProtection), d3 = X.draftOf(s3, DY);
  d3.rules.protect = 14; d3.rules.picks = 15;   // beyond the rule range: forces the pool to run dry
  Object.keys(d3.lists).forEach(function (tid) { d3.lists[tid].ids = X.suggest(s3, tid, DY, 14); d3.lists[tid].confirmed = true; });
  G.advanceTo(s3, Sn.addDays(d3.date, 1));
  var made = d3.selections.length;
  ok(d3.status === 'complete' && d3.shortfall === d3.order.length - made && made <= d3.pool.length, 'shortfall reported: ' + made + ' of ' + d3.order.length + ' (' + d3.shortfall + ' short)');
  ok(!d3.shortfall || s3.news.items.some(function (n) { return /short of 15/.test(n.body || ''); }), 'the shortfall is in the news');
  ok(d3.shortfall > 0, 'this setup actually runs short (' + d3.shortfall + ')');
  // snake order
  var s4 = clone(atProtection), d4 = X.draftOf(s4, DY); d4.rules.order = 'snake';
  G.advanceTo(s4, Sn.addDays(d4.date, 1));
  ok(d4.selections.slice(0, 4).map(function (x) { return x.teamId; }).join() === [d4.teams[0], d4.teams[1], d4.teams[1], d4.teams[0]].join(), 'snake order: A B B A');
})();

console.log('J) franchise control, realignment, the schedule');
(function () {
  var DY = Y + 1, s = clone(approvedSave), fs = X.incoming(s);
  ok(X.setControl(s, fs[0].id, true).ok && X.controlView(s, DY).franchise.id === fs[0].id, 'take control of the ' + fs[0].team.city + ' franchise (choice stored)');
  X.setControl(s, fs[1].id, true);
  ok(!fs[0].userControl && fs[1].userControl, 'one franchise at a time');
  X.setControl(s, fs[1].id, false);
  ok(!X.controlView(s, DY).franchise, 'stay with the current team');
  var dft = X.create(s, {}).franchise;
  ok(X.setControl(s, dft.id, true).reason === 'not-approved', 'an unapproved franchise can’t be taken over');
  X.cancel(s, dft.id);
  // realignment
  var st = X.structure(s, DY);
  ok(st.teams === 32 && !st.blocked && st.seasonGames === 82, 'structure for ' + label(DY) + ': ' + st.teams + ' teams, ' + st.conferences.map(function (c) { return c.shortName + ' ' + c.size; }).join(', '));
  fs.forEach(function (f) { var tm = clone(f.team); tm.division = 'atlantic'; X.update(s, f.id, tm, null); });
  st = X.structure(s, DY);
  // uneven conferences can't give every team the same explicit interconference quota (17 × 30 ≠ 15 × 30):
  // the season is blocked with the fix, and nothing is changed by itself
  ok(st.issues.filter(function (i) { return i.kind === 'balance'; }).length === 2 && st.blocked && st.issues.some(function (i) { return i.kind === 'schedule' && /Automatic/.test(i.text); }) && s.league.rules.conferenceGames === 36,
    'both new teams in the Atlantic, explicit 16 / 36: blocked with the fix — ' + st.issues.map(function (i) { return i.text; }).join(' '));
  var sAuto = clone(s); sAuto.league.rules.divisionGames = sAuto.league.rules.conferenceGames = 'auto';
  var stA = X.structure(sAuto, DY);
  ok(stA.issues.filter(function (i) { return i.kind === 'balance'; }).length === 2 && !stA.blocked, 'with Automatic quotas: only the balance warnings');
  var sug = X.suggestRealignment(s, DY);
  ok(X.setRealignment(s, DY, sug, 'suggested').ok && !X.structure(s, DY).issues.length, 'suggested realignment balances it: ' + X.structure(s, DY).plan.moves.map(function (m) { return m.fullName + ' ' + m.from + '→' + m.to; }).join(', '));
  ok(!X.setRealignment(s, Y, sug).ok, 'no realignment of the current season');
  var empty = {}; X.projectedTeams(s, DY, true).forEach(function (t) { if (t.division === 'pacific') empty[t.id] = 'northwest'; });
  var before = JSON.stringify(s.expansion.realign[DY]);
  var bad = X.setRealignment(s, DY, Object.assign({}, sug, empty), 'user');
  ok(!bad.ok && /Pacific Division would have no teams/.test(bad.errors.plan) && JSON.stringify(s.expansion.realign[DY]) === before, 'emptying a division refused, plan kept');
  ok(!valid(s), 'save validates with a plan ' + valid(s));
  // the schedule: an odd league can't play an odd season length
  var o = clone(approvedSave); X.cancel(o, X.incoming(o)[1].id);
  var ch = D.changeRules(o, rulesWith(o, { seasonGames: 41, divisionGames: 'auto', conferenceGames: 'auto' }));
  ok(!ch.ok && /31 teams/.test(ch.errors.seasonGames || ''), 'League Rules: ' + ch.errors.seasonGames);
  ok(D.changeRules(clone(approvedSave), rulesWith(approvedSave, { seasonGames: 41, divisionGames: 'auto', conferenceGames: 'auto' })).ok, '32 teams can play 41 games');
  o.league.rules.seasonGames = 41; o.league.rules.divisionGames = o.league.rules.conferenceGames = 'auto';
  ok(X.structure(o, DY).blocked && X.seasonBlockers(o, DY)[0].kind === 'schedule', 'structure check blocks: ' + X.seasonBlockers(o, DY)[0].text);
  var hold = clone(atProtection);
  hold.expansion.franchises.push(Object.assign(clone(X.incoming(hold)[0]), { id: 'xp-99', status: 'approved', userControl: false }));
  hold.league.rules.seasonGames = 41; hold.league.rules.divisionGames = hold.league.rules.conferenceGames = 'auto';
  var r0 = G.startNextSeason(hold);
  ok(!r0.started && r0.reason === 'expansion-structure' && hold.calendar.seasonYear === Y && X.draftOf(hold, DY).status === 'protection', 'the rollover waits (' + (r0.issues && r0.issues[0].text) + '), nothing changed');
  // taking over a new franchise through its expansion draft
  var t = clone(beforeProtection), f0 = X.incoming(t)[0], old = t.userTeamId;
  ok(X.setControl(t, f0.id, true).ok, 'the choice is open the day before the protection period');
  G.advanceDay(t);
  var dr = X.draftOf(t, DY);
  ok(dr && dr.control && dr.control.franchiseId === f0.id && dr.lists[old].by === 'cpu' && dr.lists[old].confirmed, 'protection: the team being left gets its staff’s list');
  ok(X.setControl(t, f0.id, false).reason === 'processing' && X.setProtected(t, []).reason === 'confirmed', 'the choice and that list are final');
  G.advanceTo(t, dr.date);
  var humans = t.teams.filter(function (x) { return x.control === 'human'; }).map(function (x) { return x.id; });
  var h = t.gmOffice.history;
  ok(t.userTeamId === f0.id && humans.join() === f0.id && t.gmOffice.contract.teamId === f0.id && h[h.length - 2].teamId === old && h[h.length - 2].end === 'expansion' && h[h.length - 1].reason === 'expansion',
    'draft day: the user runs the ' + f0.team.name + ', a CPU GM the old team; GM history kept (' + h.length + ' jobs)');
  ok(news(t, /^gm-expansion:/).length === 1 && !valid(t), 'news story, save validates ' + valid(t));
  X.start(t);
  var mid = '', n = 0, cur;
  while ((cur = X.current(t, DY)) && !cur.user && n++ < 5) X.simNext(t);
  var best0 = X.available(t, DY)[0];
  ok(X.simNext(t).stopped === 'user' && X.select(t, best0.id, {}).reason === 'user-pick', 'on the clock: the simulation stops and only the user picks');
  while ((cur = X.current(t, DY)) && n++ < 40) {
    if (cur.user) X.select(t, X.available(t, DY).sort(function (a, b) { return b.overall - a.overall; })[0].id, { user: true });
    else X.simNext(t);
    if (!mid) mid = valid(t);
  }
  var mine = dr.selections.filter(function (x) { return x.teamId === f0.id; });
  ok(dr.status === 'complete' && mine.length === 12 && mine.every(function (x) { return !x.auto; }), 'the user made all 12 selections');
  ok(!mid && !valid(t), 'every step of the draft validates ' + mid + valid(t));
  // the rollover: realignment first, then the new schedule
  var mover = t.teams.filter(function (x) { return x.division === 'atlantic' && x.id !== old; })[0];
  ok(X.setRealignment(t, DY, { [mover.id]: 'central' }, 'user').ok, 'plan: ' + mover.fullName + ' to the Central');
  var r = G.startNextSeason(t), sc = t.schedule.seasons[DY], prev = t.schedule.seasons[Y];
  ok(r.started && t.calendar.seasonYear === DY && t.userTeamId === f0.id, 'new season started with the user on the ' + f0.team.name);
  ok(mover.division === 'central' && sc.teams[mover.id].division === 'central' && prev.teams[mover.id].division === 'atlantic' && t.league.divisions.filter(function (d) { return d.id === 'central'; })[0].teamIds.indexOf(mover.id) !== -1,
    'realignment applied before the schedule; ' + label(Y) + ' keeps its alignment');
  ok(news(t, /^expansion-realign:/).length === 1, 'realignment news');
  var g = {}, home = {}, self = 0;
  sc.games.filter(function (x) { return x.phase === 'regular'; }).forEach(function (x) { if (x.homeId === x.awayId) self++; g[x.homeId] = (g[x.homeId] || 0) + 1; g[x.awayId] = (g[x.awayId] || 0) + 1; home[x.homeId] = (home[x.homeId] || 0) + 1; });
  var ids = Object.keys(g);
  ok(ids.length === 32 && ids.every(function (id) { return g[id] === 82 && home[id] === 41; }) && !self, 'schedule: 32 teams, 82 games each, 41 at home, no self-games');
  ok(!valid(t), 'save validates ' + valid(t));
  // an odd league: 31 teams play their full season
  var odd = clone(approvedSave); X.cancel(odd, X.incoming(odd)[1].id);
  var teams31 = X.projectedTeams(odd, DY, true);
  var SchM = require('../scripts/schedule.js');
  var e31 = SchM.validateConfig(teams31, odd.league.rules);
  ok(e31.length === 1 && /uneven/.test(e31[0]) && /Automatic/.test(e31[0]), '31 teams with explicit 16 / 36: refused with the fix (' + e31[0] + ')');
  ok(SchM.validateConfig(teams31, Object.assign({}, odd.league.rules, { divisionGames: 'auto', conferenceGames: 'auto' })).length === 0, '31 teams × 82 games with Automatic quotas is a valid configuration');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
process.exit(fails ? 1 : 0);
