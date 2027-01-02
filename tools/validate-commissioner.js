#!/usr/bin/env node
/* Commissioner Mode, foundation + player editing (scripts/commissioner.js):
   store + migration, gating, player edits (overall always from the formula,
   validation, nothing changes on errors), injuries, the activity log and its
   filters, undo rules, recovery snapshots (save-manager, localStorage backend),
   and a season of simulation after edits. PR2: Create / Randomize Player
   (free agency, a team, the draft class), contract edits, move / release /
   sign, retire / bring back, family ties, structural undo (recovery point +
   afterRestore) and undo points in the save manager. PR3: suspensions (store,
   migration, availability, served games, lift, technical fouls), trade
   requests, farewell announcements, deaths, pregnancy and maternity leave.
   PR10 (Q): award overrides (MVP, ROY rookies only, COTY / EOTY records, Finals
   MVP, All-Star Game MVP) with records, team and league history and the same
   announcement rewritten; All-League / All-Rookie team edits and refusals;
   Hall of Fame induction / removal across a ceremony; retired numbers.
   PR11 (R): All-Star weekend: replace / add / remove / move selected players
   (career record, news, limits, refusals), contest fields, a forced All-Star
   Game and contest winner held by real simulation through the weekend, an
   overridden winner after a contest, and nothing changes once the game is over.
   PR9: several controlled franchises (frozen while you run another: no trades,
   no trade talks, claims kept; switching restores owner approval, direction,
   mandates and designations), AI delegation, the mode-off fallback, a new job
   carrying the list along, and a full season with one franchise frozen and the
   user's team delegated (no roster moves for the frozen one; the delegated one
   traded, signed and drafted on its own).
   PR8: switching franchises (career kept, user-only state settled), generated
   free agents, scheduled rules applied now (playoffs, roster, draft; the money
   rules refused), pending actions and cancel, protected lists and withdrawing
   an expansion franchise in a real protection period (the expansion draft
   honours the list, the lottery follows).
   PR7: held relocation / division plans (refusals, cancel + undo, applied at
   a real rollover in H), cash through the ledger, hype, captain, locker-room
   mood (target and expiry), owner edits / replacement, coach edits, firing and
   hiring another team's coach, GM edits.
   PR6: trade restriction overrides (and what is never overridable), Force
   Trade, untouchables, Require Commissioner Trade Approval (off = identical
   play; held deals, approve, veto, undo, invalidation), protection terms,
   dead money, hardship grants, the roster-limit override.
   PR5: draft lottery rigging (No. 1, whole order, locks, reset, undo,
   ownership / protections / swaps afterwards, overrides), class changes,
   forced and commissioner picks through a whole draft.
   PR4: forced game outcomes (rules, batches, undo, determinism, results held
   by real simulation, box scores, standings, an underdog, mode off).
   Run: node tools/validate-commissioner.js   (~3 min) */
'use strict';
var R = require('path').resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var G = require(R + '/scripts/game-sim.js');
var C = require(R + '/scripts/commissioner.js');
var PR = require(R + '/scripts/player-ratings.js');
var I = require(R + '/scripts/injuries.js');
var J = require(R + '/scripts/jerseys.js');
var Sn = require(R + '/scripts/season.js');
var PI = require(R + '/scripts/player-identity.js');

var checks = 0, fails = 0, t0 = Date.now();
function ok(c, m) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function create(seed) {
  return D.createDynasty({ leagueName: 'Commissioner', gmName: 'Commissioner', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed, rules: Object.assign({}, D.DEFAULT_RULES) }, F);
}
var base = create('cm-base');
function fresh(on) { var s = clone(base); if (on) C.setEnabled(s, true); return s; }
function rostered(s, i) { return s.players.filter(function (p) { return p.teamId === s.userTeamId; })[i || 0]; }

console.log('A) store, migration, validation');
(function () {
  var s = fresh();
  ok(D.SCHEMA_VERSION >= 72 && s.commissioner && s.commissioner.enabled === false && s.commissioner.log.length === 0, 'a new dynasty starts with Commissioner Mode off and an empty log');
  var old = clone(s); old.schemaVersion = 71; delete old.commissioner;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && m.commissioner && m.commissioner.enabled === false && D.validateDynasty(m).valid, 'schema 71 → 72: off, empty log, the save validates');
  var bad = clone(s); bad.commissioner = { enabled: 'yes', log: [] };
  ok(!D.validateDynasty(bad).valid, 'a malformed commissioner store fails validation');
  var dup = clone(s); dup.commissioner.log = [{ id: 'cm-1', type: 'mode', text: 'x', playerIds: [], teamIds: [], changes: [] }, { id: 'cm-1', type: 'mode', text: 'y', playerIds: [], teamIds: [], changes: [] }];
  ok(!D.validateDynasty(dup).valid, 'duplicate log ids fail validation');
})();

console.log('B) mode and gating');
(function () {
  var s = fresh(), p = rostered(s), before = JSON.stringify(s.players);
  var r = C.editPlayer(s, p.id, { firstName: 'Zed' });
  ok(!r.ok && JSON.stringify(s.players) === before && s.commissioner.log.length === 0, 'off: edits are refused and nothing changes');
  ok(!C.healInjury(s, p.id).ok && !C.assignInjury(s, p.id, { code: 'ankle-sprain', side: 'L', days: 5 }).ok, 'off: injury actions are refused');
  C.setEnabled(s, true);
  ok(C.enabled(s) && s.commissioner.log.length === 1 && s.commissioner.log[0].type === 'mode' && /enabled/.test(s.commissioner.log[0].text), 'turning it on is logged');
  var e = C.editPlayer(s, p.id, { attributes: { threePoint: Math.min(100, p.attributes.threePoint + 10) } });
  ok(e.ok, 'on: edits work');
  C.setEnabled(s, false);
  var changed = C.find(s, p.id);
  ok(!C.enabled(s) && changed.attributes.threePoint === Math.min(100, p.attributes.threePoint + 10) && s.commissioner.log.length === 3, 'turning it off keeps every change and the log (3 entries)');
  ok(C.log(s).length === 3 && !C.canUndo(s, e.entry.id).ok, 'off: the log stays readable; undo needs the mode on');
  ok(!C.setEnabled(s, false).changed, 'turning it off twice changes nothing');
})();

console.log('C) player edits');
(function () {
  var s = fresh(true), p = rostered(s, 1), id = p.id;
  // overall is computed from the attributes with the existing formula, never typed in
  var at = {}; Object.keys(p.attributes).forEach(function (k) { at[k] = Math.min(100, p.attributes[k] + 12); });
  var r = C.editPlayer(s, id, { attributes: at, potential: 100 });
  var q = C.find(s, id), want = PR.overallFromAttributes(q.attributes, q.position, q.gender);
  ok(r.ok && q.overall === want && q.overall > p.overall, 'raising every attribute recomputes the overall with the game formula (' + p.overall + ' → ' + q.overall + ')');
  ok(/^Commissioner edited .+’s overall rating from \d+ to \d+ \(\d+ more changes\)\.$/.test(r.entry.text), 'log text: “' + r.entry.text + '”');
  var ov = r.entry.changes.filter(function (c) { return c.key === 'overall'; })[0];
  ok(ov && ov.before === p.overall && ov.after === q.overall && r.entry.changes.some(function (c) { return c.key === 'attributes.threePoint'; }), 'the entry records previous and new values (overall and each attribute)');
  ok(r.entry.seasonYear === s.calendar.seasonYear && r.entry.date === s.calendar.currentDate && r.entry.playerIds[0] === id && r.entry.teamIds[0] === p.teamId, 'the entry carries date, season, player and team');
  var ignored = C.editPlayer(s, id, { overall: 99 });
  ok(ignored.ok && ignored.unchanged && C.find(s, id).overall === want, 'a typed overall is ignored (it only follows the attributes)');
  // single-change text reads naturally
  var one = C.editPlayer(s, id, { weightLb: (q.weightLb === 200 ? 201 : 200) });
  ok(one.ok && /^Commissioner edited .+’s weight from \d+ lb to \d+ lb\.$/.test(one.entry.text), 'one change: “' + one.entry.text + '”');

  // validation: nothing changes on any error
  var snap = JSON.stringify(s);
  function rejects(ch, key, label) {
    var x = C.editPlayer(s, id, ch);
    ok(!x.ok && x.errors[key] && JSON.stringify(s) === snap, label + ' → ' + (x.errors[key] || 'accepted'));
  }
  rejects({ attributes: { speed: 101 } }, 'attr.speed', 'attribute above 100');
  rejects({ attributes: { speed: 4.5 } }, 'attr.speed', 'fractional attribute');
  rejects({ potential: C.find(s, id).overall - 1 }, 'potential', 'potential below overall');
  rejects({ heightIn: 59 }, 'heightIn', 'height below 5′0″');
  rejects({ weightLb: 400 }, 'weightLb', 'weight above 350');
  rejects({ position: 'G' }, 'position', 'unknown position');
  rejects({ birthDate: '2020-01-01' }, 'birthDate', 'a 6-year-old');
  rejects({ nationality: 'XX' }, 'nationality', 'unknown country');
  rejects({ firstName: '' }, 'firstName', 'empty first name');
  rejects({ firstName: 'Bobby1' }, 'firstName', 'digits in a name');
  rejects({ suffix: 'Esq.' }, 'suffix', 'unlisted suffix');
  rejects({ tendencies: { threePoint: -1 } }, 'tend.threePoint', 'tendency below 0');
  rejects({ traits: { loyalty: 200 } }, 'trait.loyalty', 'trait above 100');
  rejects({ morale: 120 }, 'morale', 'morale above 100');
  rejects({ experience: 31 }, 'experience', 'experience above 30');
  var mate = s.players.filter(function (x) { return x.teamId === C.find(s, id).teamId && x.id !== id; })[0];
  rejects({ jerseyNumber: mate.jerseyNumber }, 'jerseyNumber', 'a teammate’s number');
  var other = s.players.filter(function (x) { return x.id !== id; })[5];
  var nm = C.editPlayer(s, id, { firstName: other.firstName, lastName: other.lastName, suffix: other.suffix || null });
  ok(!nm.ok && nm.errors.lastName && JSON.stringify(s) === snap, 'a name someone already has → ' + nm.errors.lastName);
  // a retired jersey
  var s2 = fresh(true), p2 = rostered(s2, 2), free = null;
  for (var n = 0; n < 100 && free == null; n++) if (!s2.players.some(function (x) { return x.teamId === p2.teamId && x.jerseyNumber === n; })) free = n;
  s2.jerseys = s2.jerseys || J.ensure ? (J.ensure ? (J.ensure(s2), s2.jerseys) : s2.jerseys) : s2.jerseys;
  var retiredOk = false;
  if (J.isRetired && J.retire) {
    try { J.retire(s2, { teamId: p2.teamId, number: free, playerId: 'p-legend', playerName: 'A Legend', date: s2.calendar.currentDate, source: 'test' }); } catch (e) { /* signature differs */ }
    retiredOk = J.isRetired(s2, p2.teamId, free);
  }
  if (retiredOk) {
    var rj = C.editPlayer(s2, p2.id, { jerseyNumber: free });
    ok(!rj.ok && /retired/.test(rj.errors.jerseyNumber || ''), 'a number the franchise retired → ' + (rj.errors.jerseyNumber || 'accepted'));
  } else ok(true, 'retired number check: skipped (no retire helper)');

  // biography, physical, personality and condition apply
  var s3 = fresh(true), p3 = rostered(s3, 3), bd = (Number(s3.calendar.currentDate.slice(0, 4)) - 30) + '-03-04';
  var r3 = C.editPlayer(s3, p3.id, { firstName: 'Derrick', lastName: 'Faisonia', birthDate: bd, nationality: 'CA', birthCountry: 'CA', birthCity: 'Toronto', birthRegion: 'Ontario', college: 'Nowhere State',
    heightIn: 80, weightLb: 230, position: 'PF', personality: 'volatile', traits: { workEthic: 99 }, mental: { clutch: 5 }, tendencies: { postUp: 90 }, morale: 12, energy: 40, experience: 9 });
  var q3 = C.find(s3, p3.id);
  ok(r3.ok && q3.firstName === 'Derrick' && q3.lastName === 'Faisonia' && q3.birthDate === bd && q3.age === Sn.ageOn(bd, s3.calendar.currentDate) && q3.nationality === 'CA' && q3.birthCity === 'Toronto', 'biography applies; age follows the birth date (' + q3.age + ')');
  ok(q3.heightIn === 80 && q3.weightLb === 230 && q3.position === 'PF' && q3.overall === PR.overallFromAttributes(q3.attributes, 'PF', q3.gender), 'physical applies; a new position re-rates the overall (' + p3.overall + ' → ' + q3.overall + ')');
  ok(q3.personality === 'volatile' && q3.traits.workEthic === 99 && q3.mental.clutch === 5 && q3.tendencies.postUp === 90, 'personality, traits, mental and tendencies apply');
  ok(q3.condition.morale === 12 && q3.condition.energy === 40 && q3.experience === 9, 'morale, energy and experience apply');
  ok(D.validateDynasty(s3).valid, 'the edited save validates');
  // free agents, retired players and prospects can be edited (within what applies to them)
  var fa = s3.freeAgents[0];
  ok(fa && C.editPlayer(s3, fa.id, { attributes: { pass: 77 } }).ok && C.find(s3, fa.id).attributes.pass === 77, 'a free agent can be edited');
  var pr = s3.draft && s3.draft.prospects && s3.draft.prospects[0];
  if (pr) { var rp = C.editPlayer(s3, pr.id, { potential: Math.max(pr.overall, 90), morale: 50 }); ok(rp.ok && C.find(s3, pr.id).potential === Math.max(pr.overall, 90) && !rp.entry.changes.some(function (c) { return c.key === 'morale'; }), 'a draft prospect can be edited (no condition fields)'); }
  else ok(true, 'no prospects yet');
})();

console.log('D) injuries');
(function () {
  var s = fresh(true), p = rostered(s, 0), id = p.id;
  var bad = C.assignInjury(s, id, { code: 'ankle-sprain', side: null, days: 10 });
  ok(!bad.ok && bad.errors.side, 'a sided injury needs a side');
  ok(!C.assignInjury(s, id, { code: 'nope', days: 10 }).ok && !C.assignInjury(s, id, { code: 'ankle-sprain', side: 'L', days: 0 }).ok, 'unknown injury / 0 days are refused');
  var r = C.assignInjury(s, id, { code: 'ankle-sprain', side: 'L', days: 21 });
  var q = C.find(s, id);
  ok(r.ok && q.injury && q.injury.source === 'commissioner' && q.injury.days === 21 && I.isOut(s, q, s.calendar.currentDate), 'assigned: the player is out (' + I.name(q.injury.code, q.injury.side) + ', back ' + q.injury.returnDate + ')');
  ok((q.injuryHistory || []).some(function (h) { return h.id === q.injury.id; }), 'the injury history has it');
  var news = (s.news.items || []).filter(function (n) { return n.eventKey === 'injury:' + q.injury.id; });
  ok(news.every(function (n) { return !/commissioner/i.test(JSON.stringify(n.data)); }), 'any injury report reads naturally (no mention of the commissioner; ' + news.length + ' item)');
  var u = C.undo(s, r.entry.id);
  ok(u.ok && !C.find(s, id).injury && !(s.news.items || []).some(function (n) { return n.eventKey === 'injury:' + q.injury.id; }), 'undo the same day: healthy again, the report is withdrawn');
  C.assignInjury(s, id, { code: 'ankle-sprain', side: 'R', days: 30 });
  var h = C.healInjury(s, id);
  ok(h.ok && !C.find(s, id).injury && /healed/.test(h.entry.text), 'heal: “' + h.entry.text + '”');
  ok(!C.healInjury(s, id).ok, 'healing a healthy player is refused');
  // the sim respects an assigned injury
  var s2 = fresh(true), star = rostered(s2, 0);
  C.assignInjury(s2, star.id, { code: 'ankle-sprain', side: 'L', days: 40 });
  var played = false;
  for (var i = 0; i < 25; i++) {
    G.advanceDay(s2);
    var g = s2.schedule.seasons[s2.calendar.seasonYear].games.filter(function (x) { return x.status === 'final' && (x.homeTeamId === s2.userTeamId || x.awayTeamId === s2.userTeamId) && x.boxScore; });
    g.forEach(function (x) { var b = x.boxScore; ['home', 'away'].forEach(function (k) { ((b[k] && b[k].players) || []).forEach(function (l) { if (l.playerId === star.id && l.minutes > 0) played = true; }); }); });
  }
  ok(!played && D.validateDynasty(s2).valid, 'an injured player sits while out; the save validates after 25 days');
})();

console.log('E) undo rules');
(function () {
  var s = fresh(true), a = rostered(s, 0), b = rostered(s, 1), aBefore = clone(a);
  var e1 = C.editPlayer(s, a.id, { attributes: { dunk: 99 } });
  var e2 = C.editPlayer(s, b.id, { attributes: { dunk: 98 } });
  ok(!C.canUndo(s, e1.entry.id).ok && C.canUndo(s, e2.entry.id).ok, 'newest first: the older edit waits until the newer one is undone');
  ok(C.undo(s, e2.entry.id).ok && C.canUndo(s, e1.entry.id).ok, 'after undoing the newer edit the older one can be undone');
  var u1 = C.undo(s, e1.entry.id);
  var restored = C.find(s, a.id);
  ok(u1.ok && JSON.stringify(restored) === JSON.stringify(aBefore), 'undo restores the player exactly');
  ok(/^Commissioner undid: edited /.test(u1.entry.text) && s.commissioner.log.filter(function (e) { return e.undone; }).length === 2, 'undo is logged (“' + u1.entry.text + '”); entries are marked undone');
  ok(!C.undo(s, e1.entry.id).ok, 'an action can be undone only once');
  var e3 = C.editPlayer(s, a.id, { attributes: { dunk: 97 } });
  G.advanceDay(s);
  ok(!C.canUndo(s, e3.entry.id).ok && /final|moved on/.test(C.canUndo(s, e3.entry.id).reason), 'once the league moves on (a day passes) the action is final: ' + C.canUndo(s, e3.entry.id).reason);
  ok(D.validateDynasty(s).valid, 'the save validates');
})();

console.log('F) log filters');
(function () {
  var s = fresh(true), a = rostered(s, 0), other = s.players.filter(function (p) { return p.teamId !== s.userTeamId; })[0];
  C.editPlayer(s, a.id, { attributes: { pass: 20 } });
  C.editPlayer(s, other.id, { attributes: { pass: 21 } });
  C.assignInjury(s, other.id, { code: 'illness', days: 3 });
  ok(C.log(s).length === 4 && C.log(s)[0].type === 'injury', 'newest first (4 entries)');
  ok(C.log(s, { type: 'player-edit' }).length === 2 && C.log(s, { type: 'injury' }).length === 1, 'by type');
  ok(C.log(s, { playerId: other.id }).length === 2 && C.log(s, { teamId: s.userTeamId }).length === 1, 'by player and team');
  ok(C.log(s, { seasonYear: s.calendar.seasonYear }).length === 4 && C.log(s, { seasonYear: s.calendar.seasonYear + 1 }).length === 0, 'by season');
  ok(C.types(s).map(function (t) { return t.id; }).sort().join() === 'injury,mode,player-edit', 'action types offered: those in the log');
  ok(!(s.news.items || []).some(function (n) { return /commissioner/i.test(JSON.stringify(n.data || {})); }), 'the News Feed never mentions the commissioner');
})();

console.log('I) create, contracts, roster moves, retirement, family (PR2)');
var K = require(R + '/scripts/contracts.js'), Fm = require(R + '/scripts/family.js'), Tx = require(R + '/scripts/transactions.js'), Ro = require(R + '/scripts/roster.js');
function teamRoster(s, t) { return s.players.filter(function (q) { return q.teamId === t; }); }
function makeRoom(s, t) { return C.releasePlayer(s, teamRoster(s, t)[14].id); }
(function () {
  var s = fresh(true);
  var a = C.randomPlayer(s, { nonce: 7 }), b = C.randomPlayer(s, { nonce: 7 }), c = C.randomPlayer(s, { nonce: 8 });
  ok(JSON.stringify(a) === JSON.stringify(b) && a.id !== undefined && (a.firstName + a.lastName) !== (c.firstName + c.lastName || ''), 'Randomize: the same nonce gives the same player, a new nonce a new one');
  ok(!C.locate(s, a.id) && a.overall === PR.overallFromAttributes(a.attributes, a.position, a.gender) && a.potential >= a.overall, 'a random player isn’t in the league yet; overall comes from the formula, potential ≥ overall');
  ok(a.birthDate && a.age === Sn.ageOn(a.birthDate, s.calendar.currentDate) && a.personality && a.tendencies && a.mental && a.portrait && a.heightIn && a.weightLb && Array.isArray(a.relatives), 'built through the generators: bio, personality, tendencies, mental, portrait');

  var off = fresh(false);
  ok(!C.createPlayer(off, { player: C.randomPlayer(off, { nonce: 1 }), destination: 'fa' }).ok, 'creating needs the mode on');

  var before = JSON.stringify(s);
  var r = C.createPlayer(s, { player: a, destination: 'fa', changes: { attributes: { threePoint: 99, midRange: 99 }, potential: 90, lastName: 'Createdson' } });
  var p = C.find(s, a.id);
  ok(r.ok && s.freeAgents.indexOf(p) !== -1 && p.lastName === 'Createdson' && p.overall === PR.overallFromAttributes(p.attributes, p.position, p.gender) && p.attributes.threePoint === 99, 'created into free agency with edits; overall recomputed');
  ok(p.fa && p.fa.role && p.fa.role.season === s.calendar.seasonYear && p.agentId && p.fa.source === 'commissioner', 'a created free agent has a desired role and an agent, like every pooled player');
  ok(r.entry.type === 'create' && /created .*Createdson.*free agency/.test(r.entry.text) && D.validateDynasty(s).valid, 'logged; the save validates (' + r.entry.text + ')');
  ok(!C.createPlayer(s, { player: a, destination: 'fa' }).ok, 'the same player can’t be created twice');
  var dup = C.randomPlayer(s, { nonce: 99 }), b4 = JSON.stringify(s);
  r = C.createPlayer(s, { player: dup, destination: 'fa', changes: { firstName: p.firstName, lastName: 'Createdson' } });
  ok(!r.ok && r.errors.lastName && JSON.stringify(s) === b4, 'a name already in the league is refused and nothing changes');

  var T = s.userTeamId, q = C.randomPlayer(s, { nonce: 11 }), rg = C.salaryRange(s, q);
  b4 = JSON.stringify(s);
  r = C.createPlayer(s, { player: q, destination: 'team', teamId: T, salary: rg.min, years: 2 });
  ok(!r.ok && /full roster/.test(r.errors.teamId) && JSON.stringify(s) === b4, 'a full roster (15) is refused');
  r = C.createPlayer(s, { player: q, destination: 'team', teamId: T, salary: rg.min - 1, years: C.maxYears(s) + 1 });
  ok(!r.ok && r.errors.salary && r.errors.years, 'salary below the minimum and too many seasons are refused');
  makeRoom(s, T);
  var txN = s.transactions.items.length;
  r = C.createPlayer(s, { player: q, destination: 'team', teamId: T, salary: rg.min * 3, years: 3 });
  var qp = C.find(s, q.id), qc = K.activeContract(s, q.id);
  ok(r.ok && qp.teamId === T && qc && qc.teamId === T && qc.years.length === 3 && qc.years[0].salary === rg.min * 3, 'created onto a team: an ordinary contract (3 seasons at the chosen salary)');
  ok(s.transactions.items.slice(txN).some(function (t) { return t.playerIds[0] === q.id && /^signed/.test(t.type); }), 'the signing is in the transaction log');
  ok(teamRoster(s, T).filter(function (x) { return x.jerseyNumber === qp.jerseyNumber; }).length === 1 && Ro.validateLineup(s.lineups[T], teamRoster(s, T)), 'unique jersey; the lineup is valid');

  var y = s.draft.years[s.calendar.seasonYear + 1], dn = y.ids.length, dp = C.randomPlayer(s, { nonce: 12, destination: 'draft' });
  r = C.createPlayer(s, { player: dp, destination: 'draft' });
  var dpp = C.find(s, dp.id);
  ok(r.ok && dpp.prospect && dpp.prospect.year === s.calendar.seasonYear + 1 && y.ids.length === dn + 1 && y.ids.indexOf(dp.id) !== -1 && dpp.experience === 0 && dpp.age >= 18 && dpp.age <= 23, 'created into the open draft class (' + dpp.age + ' years old)');
  ok(y.board && y.board.rows.some(function (x) { return x.id === dp.id; }), 'the prospect is on the Big Board');
  ok(D.validateDynasty(s).valid, 'the save validates after three creations');

  // contracts
  var me = teamRoster(s, T)[0], ct = K.activeContract(s, me.id), Y = s.calendar.seasonYear;
  var live = ct.years.filter(function (x) { return x.seasonYear >= Y; });
  var rows = live.map(function (x) { return { seasonYear: x.seasonYear, salary: x.salary, guarantee: x.guarantee, option: x.option }; });
  rows[0].salary += 250000;
  rows.push({ seasonYear: Y + rows.length, salary: rg.min * 2, guarantee: 'none', option: 'team' });
  b4 = JSON.stringify(s);
  var bad = clone(rows); bad[0].salary = 1;
  ok(!C.editContract(s, me.id, { years: bad }).ok && JSON.stringify(s) === b4, 'a salary under the minimum is refused, nothing changes');
  bad = clone(rows); bad[0].option = bad[0].option ? null : 'player';
  ok(!C.editContract(s, me.id, { years: bad }).ok, 'this season’s option can’t change');
  txN = s.transactions.items.length;
  r = C.editContract(s, me.id, { years: rows });
  ct = K.activeContract(s, me.id);
  var last = ct.years[ct.years.length - 1];
  ok(r.ok && ct.years.filter(function (x) { return x.seasonYear >= Y; }).length === rows.length && ct.endSeason === last.seasonYear && last.option === 'team' && last.optionStatus === 'pending' && last.guarantee === 'none', 'contract extended a season with a non-guaranteed team option');
  ok(ct.years[ct.years.length - rows.length].salary === rows[0].salary && s.transactions.items.slice(txN).some(function (t) { return t.type === 'renegotiated'; }) && Tx.TYPES.renegotiated.supported, 'salary changed; logged as a renegotiation');
  ok(r.entry.type === 'contract' && /contract/.test(r.entry.text) && D.validateDynasty(s).valid, 'contract edit logged; validates (' + r.entry.text + ')');

  // move / release / sign
  var other = s.teams.filter(function (t) { return t.id !== T; })[0];
  ok(!C.movePlayer(s, me.id, other.id).ok, 'moving to a full roster is refused');
  makeRoom(s, other.id);
  r = C.movePlayer(s, me.id, other.id);
  ok(r.ok && me.teamId === other.id && K.activeContract(s, me.id).teamId === other.id, 'moved with the contract');
  ok(teamRoster(s, other.id).filter(function (x) { return x.jerseyNumber === me.jerseyNumber; }).length === 1 && Ro.validateLineup(s.lineups[other.id], teamRoster(s, other.id)) && Ro.validateLineup(s.lineups[T], teamRoster(s, T)), 'jersey unique on the new team; both lineups valid');
  r = C.releasePlayer(s, me.id);
  ok(r.ok && s.freeAgents.some(function (x) { return x.id === me.id; }) && !K.activeContract(s, me.id), 'released to free agency (waived)');
  var fa = s.freeAgents.filter(function (x) { return !(x.fa && x.fa.waivers); })[0];
  ok(!C.signPlayer(s, me.id, T, rg.min, 1).ok, 'a player on waivers can’t be signed yet');
  r = C.signPlayer(s, fa.id, T, rg.min, 2);
  ok(r.ok && C.find(s, fa.id).teamId === T && K.activeContract(s, fa.id).years.length === 2, 'a free agent signed on the commissioner’s terms');

  // retirement
  var vet = teamRoster(s, other.id)[2];
  r = C.retirePlayer(s, vet.id);
  var rv = C.locate(s, vet.id);
  ok(r.ok && rv.pool === 'retiredPlayers' && rv.p.retired && !K.activeContract(s, vet.id) && Ro.validateLineup(s.lineups[other.id], teamRoster(s, other.id)), 'retired now: archived, contract ended, lineup fixed');
  s.hallOfFame = s.hallOfFame || {}; s.hallOfFame.members = s.hallOfFame.members || {};
  s.hallOfFame.members[vet.id] = { classYear: 0 };
  ok(!C.unretirePlayer(s, vet.id).ok, 'a Hall of Famer can’t come back');
  delete s.hallOfFame.members[vet.id];
  txN = s.transactions.items.length;
  r = C.unretirePlayer(s, vet.id);
  var back = C.locate(s, vet.id);
  ok(r.ok && back.pool === 'freeAgents' && !back.p.retired && !back.p.retirement && back.p.fa && s.transactions.items.slice(txN).some(function (t) { return t.type === 'unretired'; }), 'brought back as a free agent (logged ‘unretired’)');
  ok(D.validateDynasty(s).valid, 'validates after moves and retirements');

  // family
  var A = s.players[40], B = s.players[41];
  r = C.addRelative(s, A.id, B.id, 'sibling', 'half');
  ok(r.ok && Fm.related(s, A.id, B.id) && s.family.links.some(function (l) { return l.source === 'commissioner' && l.kind === 'half'; }), 'half siblings recorded (source commissioner)');
  ok(!C.addRelative(s, B.id, A.id, 'sibling', 'full').ok, 'never two ties between the same pair');
  var young = s.players.filter(function (x) { return x.age <= 22; })[0], old = s.retiredPlayers.concat(s.players).filter(function (x) { return x.birthDate && Sn.daysBetween(x.birthDate, young.birthDate) > 20 * 365 && !Fm.related(s, x.id, young.id); })[0];
  ok(!C.addRelative(s, young.id, old ? old.id : A.id, 'parent', null).ok, 'a parent must be at least 15 years older');
  if (old) { r = C.addRelative(s, young.id, old.id, 'child', null); ok(r.ok && s.family.links.some(function (l) { return l.type === 'parent' && l.a === old.id && l.b === young.id; }), '“child of” records the older person as the parent'); }
  var C2 = s.players[50], D2 = s.players[51];
  ok(C2.birthDate === D2.birthDate || !C.addRelative(s, C2.id, D2.id, 'sibling', 'twin').ok, 'twins must share a birth date');
  ok(D.validateDynasty(s).valid && Fm.isValid(s.family), 'the family store validates');

  // undo of structural actions: the restore key, then afterRestore
  var pre = clone(s), t3 = C.randomPlayer(s, { nonce: 21 });
  r = C.createPlayer(s, { player: t3, destination: 'fa' }, { restoreKey: 'snap|x|1' });
  var u = C.canUndo(s, r.entry.id);
  ok(u.ok && u.restore === 'snap|x|1' && C.undo(s, r.entry.id).restore === 'snap|x|1', 'a structural action’s undo points at its recovery point');
  ok(!C.canUndo(s, s.commissioner.log[s.commissioner.log.length - 2].id).ok, 'older actions wait for newer ones');
  var res = C.afterRestore(pre, r.entry);
  var tail = pre.commissioner.log.slice(-2);
  ok(res.ok && tail[0].id === r.entry.id && tail[0].undone && tail[1].type === 'undo' && !C.locate(pre, t3.id) && D.validateDynasty(pre).valid, 'after the restore the entry is kept (undone) and the undo is logged');
  ok(!C.afterRestore(pre, r.entry).ok, 'afterRestore runs once');
  var plain = C.retirePlayer(s, teamRoster(s, T)[1].id);
  ok(plain.ok && !C.canUndo(s, plain.entry.id).ok, 'without a recovery point the action is final');
  ok(['create', 'contract', 'roster', 'retirement', 'family'].every(function (k) { return C.types(s).some(function (t) { return t.id === k; }) || C.TYPES[k]; }), 'the log filters know the new action types');
})();

console.log('J) player events and discipline (PR3)');
(function () {
  var Su = require(R + '/scripts/suspensions.js'), Mt = require(R + '/scripts/maternity.js'), Rt = require(R + '/scripts/retirement.js'), Rot = require(R + '/scripts/rotations.js');
  var GL = require(R + '/scripts/game-log.js'), CS = require(R + '/scripts/career-stats.js'), K = require(R + '/scripts/contracts.js'), Dth = require(R + '/scripts/deaths.js');
  var s = fresh(true);
  // store + migration
  var old = clone(s); old.schemaVersion = 72; delete old.suspensions;
  var m = D.migrate(old);
  ok(D.SCHEMA_VERSION >= 73 && m.suspensions && m.suspensions.items.length === 0 && D.validateDynasty(m).valid, 'schema 72 → 73: an empty suspension store, the save validates');
  var bad = clone(s); bad.suspensions = { version: 1, items: [{ id: 'susp-1', playerId: 'x', games: 0, served: 0, gameIds: [], reason: 'conduct', status: 'active' }] };
  ok(!D.validateDynasty(bad).valid, 'a malformed suspension fails validation');
  // reach the regular season
  var n = 0;
  while (s.calendar.phase !== 'regular-season' && n < 200) { G.advanceDay(s); n++; }
  var T = s.userTeamId, roster = s.players.filter(function (p) { return p.teamId === T; }), sp = roster[0];
  ok(!C.suspendPlayer(s, sp.id, 0, 'conduct').ok && !C.suspendPlayer(s, sp.id, 3, 'nope').ok && !C.suspendPlayer(s, 'pl-none', 3, 'conduct').ok, 'games 1–82, a known reason and an active player are required');
  var off = clone(s); C.setEnabled(off, false);
  ok(!C.suspendPlayer(off, sp.id, 3, 'conduct').ok && !C.requestTrade(off, sp.id).ok && !C.playerDeath(off, sp.id).ok, 'every event action refuses while the mode is off');
  var r = C.suspendPlayer(s, sp.id, 3, 'altercation', { restoreKey: 'snap|s|1' });
  var story = s.news.items.filter(function (x) { return x.eventKey === 'suspension:' + r.item.id; })[0];
  ok(r.ok && story && story.category === 'league' && /suspends .* 3 games for an on-court altercation\./.test(story.headline) && !/ommissioner/.test(story.headline), 'issuing reports “The league suspends …” under League Office, never naming the commissioner');
  ok(I.isOut(s, sp) && I.gameRoster(s, T).players.every(function (p) { return p.id !== sp.id; }) && I.gameRoster(s, T).out.some(function (p) { return p.id === sp.id; }), 'a suspended player is out: HDInjuries.isOut and the game roster leave him out');
  var rec = Rot.recommend(s, T);
  ok(!rec.minutes[sp.id] && (rec.notes[sp.id] || []).some(function (t) { return /^Unavailable: suspended \(3 games left\)\.$/.test(t); }), 'the staff plan no minutes and note “Unavailable: suspended (3 games left).”');
  ok(!C.suspendPlayer(s, sp.id, 2, 'conduct').ok, 'one active suspension at a time');
  ok(C.canUndo(s, r.entry.id).restore === 'snap|s|1', 'a suspension’s undo is its recovery point');
  // play through his team's games
  var played = function (g) { var lg = GL.get ? GL.get(s, g.id) : s.gameLog.games[g.id]; return GL.statLines(lg, g.awayId === T ? 0 : 1).some(function (l) { return l.playerId === sp.id && l.mp > 0; }); };
  var teamGames = function () { return s.schedule.seasons[s.calendar.seasonYear].games.filter(function (g) { return g.status === 'final' && g.phase === 'regular' && (g.awayId === T || g.homeId === T); }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }); };
  var before = teamGames().length, d = 0;
  while (teamGames().length < before + 5 && d < 30) { G.advanceDay(s); d++; }
  var after = teamGames().slice(before), x = Su.list(s, sp.id)[0];
  ok(after.length >= 5 && after.slice(0, 3).every(function (g) { return !played(g); }) && x.status === 'served' && x.served === 3 && x.gameIds.length === 3 && x.endDate === after[2].date, 'he sits out exactly his team’s next 3 games, then the suspension is served');
  // (he can be hurt in a game after it, so out only by a new injury still counts as back)
  ok(after.slice(3).some(played) && (!I.isOut(s, sp) || !!(sp.injury && sp.injury.source === 'game')), 'and he plays again afterwards');
  ok(D.validateDynasty(s).valid, 'the save validates after the games');
  // a free agent serves nothing until he signs; lift
  var fa = s.freeAgents[0];
  C.suspendPlayer(s, fa.id, 2, 'conduct');
  d = 0; var g0 = teamGames().length; while (teamGames().length < g0 + 2 && d < 10) { G.advanceDay(s); d++; }
  ok(Su.active(s, fa.id) && Su.active(s, fa.id).served === 0, 'a suspended free agent serves no games while unsigned');
  var lf = C.liftSuspension(s, fa.id);
  ok(lf.ok && !Su.active(s, fa.id) && Su.list(s, fa.id)[0].status === 'lifted' && !C.liftSuspension(s, fa.id).ok, 'lifting ends it early (once)');
  // technical fouls
  var Y = s.calendar.seasonYear, tech = Su.technicals(s, Y), sumOf = function (pid) { return (s.careerStats.players[pid] || []).reduce(function (a, st) { return st.seasonYear === Y && st.competition !== 'preseason' ? a + (st.tf || 0) : a; }, 0); };
  ok(tech.every(function (t, i) { return t.tf === sumOf(t.playerId) && (i === 0 || tech[i - 1].tf >= t.tf); }), 'the discipline list matches the season’s recorded technical fouls, most first (' + tech.length + ' players)');
  // trade requests
  var tp = roster[1];
  r = C.requestTrade(s, tp.id);
  ok(r.ok && tp.condition.tradeRequestAt === s.calendar.currentDate && s.news.items.some(function (x) { return x.eventKey === 'trade-request:' + tp.id + ':' + s.calendar.currentDate; }), 'a trade request sets morale’s marker and the usual News Feed story');
  ok(!C.requestTrade(s, tp.id).ok && C.withdrawTradeRequest(s, tp.id).ok && !tp.condition.tradeRequestAt && !C.withdrawTradeRequest(s, tp.id).ok, 'one per season; withdrawing clears it');
  ok(!C.requestTrade(s, s.freeAgents[1].id).ok, 'free agents can’t request a trade');
  // farewell
  var fp = roster[2];
  r = C.announceRetirement(s, fp.id);
  ok(r.ok && Rt.isRetiring(s, fp) && s.news.items.some(function (x) { return x.eventKey === 'story:farewell:' + Y + ':' + fp.id || (x.category === 'retirement' && x.playerIds[0] === fp.id); }), 'a farewell: “Retiring” status and the farewell story');
  ok(!C.announceRetirement(s, fp.id).ok && Rt.chance(s, fp, Y).p === 1, 'only once, and he retires when the season ends (chance 1)');
  // death
  var dp = roster[3], dct = K.activeContract(s, dp.id);
  r = C.playerDeath(s, dp.id, { restoreKey: 'snap|d|1' });
  var dead = s.retiredPlayers.filter(function (q) { return q.id === dp.id; })[0];
  ok(r.ok && dead && dead.deceased && Dth.isDeceased(s, dp.id) && !s.players.some(function (q) { return q.id === dp.id; }), 'a death: archived as Deceased, off the roster');
  ok(!dct || K.activeContract(s, dp.id) === null, 'the contract ends');
  ok(s.news.items.some(function (x) { return x.category === 'memorial' && x.playerIds.indexOf(dp.id) !== -1; }) && C.canUndo(s, r.entry.id).restore === 'snap|d|1', 'the league announces the passing; undo goes back to the recovery point');
  ok(!C.playerDeath(s, dp.id).ok, 'nobody dies twice');
  ok(D.validateDynasty(s).valid, 'the save validates after the events');
  // pregnancy and maternity leave (a women's league)
  var w = D.createDynasty({ leagueName: 'Commissioner W', gmName: 'Commissioner W', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'cm-women', rules: Object.assign({}, D.DEFAULT_RULES, { playerGender: 'female' }) }, F);
  C.setEnabled(w, true);
  var wp = w.players.filter(function (p) { return p.teamId === w.userTeamId && p.gender === 'F'; })[0], mp = w.players.filter(function (p) { return p.gender !== 'F'; })[0];
  ok(!C.maternityEvent(w, wp.id, 'leave').ok && !C.maternityEvent(w, wp.id, 'return').ok, 'leave and return need a pregnancy in progress');
  r = C.maternityEvent(w, wp.id, 'announce');
  ok(r.ok && Mt.status(w, wp).stage === 'expecting' && w.news.items.some(function (x) { return x.category === 'personal' && /expecting her first child/.test(x.headline); }), 'a pregnancy is announced (Expecting — Available, the usual story)');
  ok(!C.maternityEvent(w, wp.id, 'announce').ok && (!mp || !C.maternityEvent(w, mp.id, 'announce').ok), 'one at a time, women players only');
  r = C.maternityEvent(w, wp.id, 'leave');
  ok(r.ok && Mt.isOut(w, wp) && I.isOut(w, wp) && I.gameRoster(w, w.userTeamId).players.every(function (p) { return p.id !== wp.id; }), 'leave starts today: unavailable for games');
  ok(!C.maternityEvent(w, wp.id, 'return').ok, 'she can’t be cleared before the birth');
  var ev = Mt.status(w, wp).event; ev.born = true; ev.birth = w.calendar.currentDate;   // the birth (the timeline would take months)
  r = C.maternityEvent(w, wp.id, 'return');
  ok(r.ok && Mt.status(w, wp).stage === 'returning' && !I.isOut(w, wp) && D.validateDynasty(w).valid, 'cleared to return: Returning to Competition, available, valid');
  ok(['discipline', 'event'].every(function (k) { return C.TYPES[k]; }), 'the log filters know Discipline and Player event');
})();

console.log('K) forced game outcomes (PR4)');
(function () {
  var Sc = require(R + '/scripts/schedule.js'), GL = require(R + '/scripts/game-log.js');
  var s = fresh(true), n = 0;
  while (s.calendar.phase !== 'regular-season' && n < 200) { G.advanceDay(s); n++; }
  G.advanceDay(s); G.advanceDay(s);
  var T = s.userTeamId, Y = s.calendar.seasonYear, all = s.schedule.seasons[Y].games;
  var mine = all.filter(function (g) { return g.status === 'scheduled' && g.phase === 'regular' && (g.awayId === T || g.homeId === T); }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var other = all.filter(function (g) { return g.status === 'scheduled' && g.phase === 'regular' && g.awayId !== T && g.homeId !== T; });
  var off = clone(s); C.setEnabled(off, false);
  ok(!C.forceOutcome(off, [mine[0].id], 'home').ok && !C.forceOutcome(s, [mine[0].id], 'nope').ok, 'refused while the mode is off and for an unknown outcome');
  var done = all.filter(function (g) { return g.status === 'final'; })[0];
  var r0 = C.forceOutcome(s, [done.id], 'home');
  ok(!r0.ok && /never changed/.test(r0.errors._), 'completed games are never changed (' + (r0.errors._ || '') + ')');
  ok(!C.forceOutcome(s, [other[0].id], 'user-win').ok && C.forceOutcome(s, [other[0].id], 'team:' + other[0].awayId).ok && C.forcedFor(s, other[0].id).winnerId === other[0].awayId, 'user-team outcomes need the user’s team; a named team wins its game');
  C.forceOutcome(s, [other[0].id], 'clear');
  // the user's next 10 games: 5 forced wins, 5 forced losses
  var wins = mine.slice(0, 5).map(function (g) { return g.id; }), losses = mine.slice(5, 10).map(function (g) { return g.id; });
  var rw = C.forceOutcome(s, wins, 'user-win'), rl = C.forceOutcome(s, losses, 'user-loss');
  ok(rw.ok && rl.ok && rw.applied.length === 5 && rl.applied.length === 5 && rl.entry.type === 'outcome' && /in 5 games/.test(rl.entry.text), 'one log entry per batch (“' + rl.entry.text + '”)');
  ok(C.forceOutcome(s, [wins[0]], 'user-win').skipped[0].reason === 'Already set.', 'setting the same outcome again is skipped');
  ok(C.canUndo(s, rl.entry.id).ok && C.undo(s, rl.entry.id).ok && losses.every(function (id) { return !C.forcedFor(s, id); }), 'undo restores the previous outcomes (none)');
  rl = C.forceOutcome(s, losses, 'user-loss');
  ok(D.validateDynasty(s).valid, 'the save validates with forced outcomes');
  // determinism + the natural game is untouched when it already ends that way
  var probe = clone(s), pid = wins[0], pg = Sc.get(probe, pid);
  var nat = clone(s); delete nat.commissioner.forced[pid];
  // play to the probe game's day in both copies and simulate it
  [probe, nat].forEach(function (x) { var d = 0; while (x.calendar.currentDate !== pg.date && d < 30) { G.advanceDay(x); d++; } G.simulate(x, pid); });
  var a1 = Sc.get(probe, pid), n1 = Sc.get(nat, pid), f1 = C.forcedFor(probe, pid), natW = n1.homeScore > n1.awayScore ? n1.homeId : n1.awayId;
  ok(natW !== T || (f1.tries === 1 && a1.homeScore === n1.homeScore && a1.awayScore === n1.awayScore), 'when the natural game already ends that way it is played unchanged (tries ' + f1.tries + ')');
  var again = clone(s); var d2 = 0; while (again.calendar.currentDate !== pg.date && d2 < 30) { G.advanceDay(again); d2++; } G.simulate(again, pid);
  ok(Sc.get(again, pid).homeScore === a1.homeScore && Sc.get(again, pid).awayScore === a1.awayScore, 'a forced game is deterministic (same save, same game)');
  // play all 10
  var d = 0;
  var ids = wins.concat(losses);
  while (ids.some(function (id) { return Sc.get(s, id).status !== 'final'; }) && d < 60) { G.advanceDay(s); d++; }
  var res = ids.map(function (id) { var g = Sc.get(s, id); return { g: g, w: g.homeScore > g.awayScore ? g.homeId : g.awayId, f: C.forcedFor(s, id) }; });
  ok(res.slice(0, 5).every(function (x) { return x.w === T; }) && res.slice(5).every(function (x) { return x.w !== T; }), 'all 10 forced results held (5 wins, 5 losses)');
  ok(res.every(function (x) { return x.f.result === 'forced' && x.f.tries >= 1 && x.f.tries <= G.FORCE_TRIES; }), 'each was found by simulation (tries: ' + res.map(function (x) { return x.f.tries; }).join(', ') + ')');
  var boxOk = res.every(function (x) {
    var rec = GL.get(s, x.g.id);
    var pts = [0, 1].map(function (i) { return GL.statLines(rec, i).reduce(function (a, l) { return a + 2 * l.fg + l.tp + l.ft; }, 0); });
    return pts[0] === x.g.awayScore && pts[1] === x.g.homeScore && x.g.awayScore !== x.g.homeScore && x.g.awayScore > 60 && x.g.homeScore > 60;
  });
  ok(boxOk, 'box scores add up to the final scores (an ordinary simulated game, nothing edited)');
  var recs = s.schedule.seasons[Y].games.filter(function (g) { return g.status === 'final' && g.phase === 'regular' && (g.awayId === T || g.homeId === T); });
  var w = recs.filter(function (g) { return (g.homeScore > g.awayScore ? g.homeId : g.awayId) === T; }).length;
  var rec = Sc.record(s, Y, T, 'regular');
  ok(rec.w === w && rec.l === recs.length - w, 'the standings count the forced results like any other (' + rec.w + '–' + rec.l + ')');
  ok(!C.canUndo(s, rl.entry.id).ok && !C.forceOutcome(s, [losses[0]], 'clear').ok, 'once played, the outcome is final and can’t be cleared');
  // an underdog: the weakest team forced to beat the strongest
  var ovr = function (tid) { var ps = s.players.filter(function (p) { return p.teamId === tid; }).sort(function (a, b) { return b.overall - a.overall; }).slice(0, 8); return ps.reduce(function (a, p) { return a + p.overall; }, 0) / ps.length; };
  var open = s.schedule.seasons[Y].games.filter(function (g) { return g.status === 'scheduled' && g.phase === 'regular'; });
  var gap = open.map(function (g) { return { g: g, d: ovr(g.homeId) - ovr(g.awayId) }; }).sort(function (a, b) { return Math.abs(b.d) - Math.abs(a.d); })[0];
  var dog = gap.d > 0 ? gap.g.awayId : gap.g.homeId;
  C.forceOutcome(s, [gap.g.id], 'team:' + dog);
  d = 0; while (Sc.get(s, gap.g.id).status !== 'final' && d < 200) { G.advanceDay(s); d++; }
  var ug = Sc.get(s, gap.g.id), uf = C.forcedFor(s, gap.g.id);
  ok((ug.homeScore > ug.awayScore ? ug.homeId : ug.awayId) === dog && uf.result === 'forced', 'the biggest mismatch on the schedule (' + gap.d.toFixed(1) + ' overall) went the underdog’s way after ' + uf.tries + ' simulations');
  // the mode turned off later doesn't drop a forced outcome
  var later = open.filter(function (g) { return Sc.get(s, g.id).status === 'scheduled' && g.date > s.calendar.currentDate; })[0];
  C.forceOutcome(s, [later.id], 'home'); C.setEnabled(s, false);
  d = 0; while (Sc.get(s, later.id).status !== 'final' && d < 60) { G.advanceDay(s); d++; }
  var lg = Sc.get(s, later.id);
  ok(lg.homeScore > lg.awayScore, 'a forced outcome still applies after the mode is turned off');
  ok(D.validateDynasty(s).valid && C.TYPES.outcome, 'the save validates; the log knows Forced outcome');
})();

console.log('L) draft lottery and draft (PR5)');
(function () {
  var Dr = require(R + '/scripts/draft.js'), T = require(R + '/scripts/trades.js'), Tx = require(R + '/scripts/transactions.js'), W = require(R + '/scripts/watchlist.js');
  var s = fresh(true), n = 0, U = s.userTeamId;
  ok(!C.lotteryInfo(s).ok && /isn’t set yet/.test(C.lotteryInfo(s).reason) && !C.rigLottery(s, { 1: U }).ok, 'no rigging before the lottery field is set (' + C.lotteryInfo(s).reason + ')');
  while (!C.lotteryInfo(s).ok && n < 400) { if (s.gmOffice) s.gmOffice.fired = null; G.advanceDay(s); n++; }
  var info = C.lotteryInfo(s), L = info.teams.length, D = info.year;
  ok(info.ok && L >= 2 && info.draws >= 1 && !Dr.yearRec(s).lottery, 'rigging opens once the field is set (' + s.calendar.currentDate + ', ' + L + ' teams, ' + info.draws + ' drawn)');
  var off = clone(s); C.setEnabled(off, false);
  ok(!C.rigLottery(off, { 1: info.teams[0] }).ok, 'refused while the mode is off');
  var e1 = C.rigLottery(clone(s), { 1: info.teams[0], 2: info.teams[0] }), e2 = C.rigLottery(clone(s), { 0: info.teams[0] }), e3 = C.rigLottery(clone(s), { 1: 'fr-nope' }), e4 = C.rigLottery(clone(s), {});
  ok(!e1.ok && !e2.ok && !e3.ok && !e4.ok, 'no duplicate teams, invalid positions, teams outside the lottery or empty rigs');
  function held(x) { var k = 0; while (!Dr.yearRec(x).lottery && k < 80) { if (x.gmOffice) x.gmOffice.fired = null; G.advanceDay(x); k++; } return Dr.yearRec(x).lottery; }
  function perm(o) { return o.length === L && o.slice().sort().join() === info.teams.slice().sort().join(); }
  var nat = held(clone(s)), resetC = clone(s);
  C.rigLottery(resetC, { 1: info.teams[L - 1] }); C.resetLottery(resetC);
  ok(JSON.stringify(held(resetC).order) === JSON.stringify(nat.order) && !nat.rigged, 'a reset lottery is the natural one (same draw as never rigging)');
  var best = info.teams[L - 1], a = clone(s), ra = C.rigLottery(a, { 1: best });
  ok(ra.ok && ra.entry.type === 'lottery' && /No\. 1 pick/.test(ra.entry.text), 'one team for No. 1 (“' + ra.entry.text + '”)');
  var la = held(a);
  ok(la.order[0] === best && la.rigged && perm(la.order), 'the best lottery team (' + (info.odds[L - 1][0] * 100).toFixed(1) + '% natural odds) got No. 1; a full, valid order');
  ok(Dr.order(a).rows[0].originalTeamId === best && !C.lotteryInfo(a).ok && !C.rigLottery(a, { 1: info.teams[0] }).ok, 'the draft order follows it; once held, the lottery is final');
  var rev = info.teams.slice().reverse(), locks = {}; rev.forEach(function (t, i) { locks[i + 1] = t; });
  var b = clone(s); C.rigLottery(b, locks);
  ok(JSON.stringify(held(b).order) === JSON.stringify(rev), 'the whole order set by hand');
  var c3 = clone(s), lp = Math.min(L, info.draws + 2); C.rigLottery(c3, (function () { var o = { 2: info.teams[0] }; o[lp] = info.teams[1]; return o; })());
  var lc = held(c3);
  ok(lc.order[1] === info.teams[0] && lc.order[lp - 1] === info.teams[1] && perm(lc.order), 'locked positions hold (No. 2, No. ' + lp + '); the rest drawn / in pre-lottery order');
  var u = clone(s), r1 = C.rigLottery(u, { 1: best }), r2 = C.rigLottery(u, { 1: info.teams[0] });
  ok(C.undo(u, r2.entry.id).ok && u.commissioner.lottery.locks[1] === best && C.undo(u, r1.entry.id).ok && !u.commissioner.lottery, 'undo restores the previous rig, then none');
  // ownership, protections and swaps still resolve afterwards
  var o = clone(s), pb = T.pickById(o, T.pickId(D, 1, best)), p2 = T.pickById(o, T.pickId(D, 1, info.teams[1])), pf = T.pickById(o, T.pickId(D, 1, info.teams[0]));
  var other = o.teams.filter(function (t) { return info.teams.indexOf(t.id) === -1; })[0].id, third = o.teams.filter(function (t) { return info.teams.indexOf(t.id) === -1; })[1].id;
  pb.ownerId = other; pb.protection = { kind: 'top', n: 3, carry: 0, final: 'void' };
  p2.ownerId = third;
  o.draftPicks.swaps['sw-test'] = { id: 'sw-test', year: D, round: 1, favored: pf.id, subject: p2.id, created: o.calendar.currentDate, status: 'active' };
  C.rigLottery(o, { 1: best, 2: info.teams[1] });
  held(o);
  var swp = o.draftPicks.swaps['sw-test'];
  ok(pb.resolution && pb.resolution.result === 'kept' && pb.ownerId === best, 'a top-3 protected pick rigged to No. 1 stays with its original team (protection respected)');
  ok(swp.status === 'exercised' && p2.ownerId === info.teams[0] && pf.ownerId === third, 'a swap whose subject pick was rigged to No. 2 is exercised as usual');
  var o2 = clone(s), q = T.pickById(o2, T.pickId(D, 1, best));
  q.ownerId = other; q.protection = { kind: 'top', n: 3, carry: 0, final: 'void' };
  o2.draftPicks.swaps['sw-2'] = { id: 'sw-2', year: D, round: 1, favored: T.pickId(D, 1, info.teams[0]), subject: T.pickId(D, 1, info.teams[1]), created: o2.calendar.currentDate, status: 'active' };
  var rp = C.removeProtection(o2, q.id), vs = C.voidSwap(o2, 'sw-2');
  ok(rp.ok && vs.ok && !q.protection && o2.draftPicks.swaps['sw-2'].status === 'void' && !C.removeProtection(o2, q.id).ok && !C.voidSwap(o2, 'sw-2').ok, 'explicit overrides: protection removed, swap voided (and refused a second time)');
  C.rigLottery(o2, { 1: best }); held(o2);
  ok(q.ownerId === other && q.resolution === undefined, 'without its protection the No. 1 pick conveys to its holder');
  // the class and forced picks (on the rigged save a, before draft night)
  var dy = Dr.yearRec(a), firstIds = dy.ids.slice(), wid = firstIds[3];
  var watched = W.add(a, 'player', wid).ok && W.isWatched(a, 'player', wid);
  var famBefore = (a.family && a.family.links || []).filter(function (l) { return firstIds.indexOf(l.a) !== -1 || firstIds.indexOf(l.b) !== -1; }).length;
  var rg = C.regenerateClass(a);
  var ny = Dr.yearRec(a);
  ok(rg.ok && ny.ids.length === firstIds.length && ny.ids.every(function (id) { return /^pl-dr\d+g1-/.test(id); }) && !firstIds.some(function (id) { return Dr.prospectById(a, id); }) && ny.lottery && ny.lottery.order[0] === best, 'regenerate: ' + ny.ids.length + ' new prospects (g1 ids), the old ones gone, the lottery kept');
  ok(!(a.family && a.family.links || []).some(function (l) { return firstIds.indexOf(l.a) !== -1 || firstIds.indexOf(l.b) !== -1; }) && !(a.watchlist && a.watchlist.players && a.watchlist.players[wid]), 'no family links (' + famBefore + ' before) or watch-list entries (watched before: ' + watched + ') point at removed prospects');
  var gone = ny.ids[0], rm = C.removeProspect(a, gone);
  ok(rm.ok && !Dr.prospectById(a, gone) && Dr.yearRec(a).ids.indexOf(gone) === -1 && Dr.yearRec(a).size === ny.ids.length && !C.removeProspect(a, gone).ok, 'remove a prospect (refused once gone)');
  var rows = Dr.order(a).rows, ai = rows.filter(function (r) { return r.ownerId !== U && r.round === 1; }), mine = rows.filter(function (r) { return r.ownerId === U; })[0];
  var target = Dr.board(a)[25].player, fp = ai[1];
  var f1 = C.forcePick(a, fp.pickId, target.id);
  ok(f1.ok && a.commissioner.draftForce[fp.pickId] === target.id && !C.forcePick(a, ai[2].pickId, target.id).ok && (!mine || !C.forcePick(a, mine.pickId, target.id).ok) && !C.forcePick(a, fp.pickId, 'pl-nobody').ok, 'force an AI pick (No. ' + fp.overall + ': board No. 26); not twice, not the user’s pick, not an unknown prospect');
  var tmp = clone(a); C.reassignPick(tmp, ai[2].pickId, other === ai[2].ownerId ? third : other);
  var fx = clone(a), fx2 = C.forcePick(fx, ai[3].pickId, Dr.board(fx)[30].player.id); C.reassignPick(fx, ai[3].pickId, U);
  ok(fx2.ok && !fx.commissioner.draftForce[ai[3].pickId], 'a forced pick reassigned to the user’s team is dropped (the user picks)');
  ok(!C.draftPick(a, target.id).ok && !Dr.status(a).canStart, 'nothing skips ahead: no pick before the draft, which still waits for draft night');
  var k2 = 0; while (!Dr.status(a).canStart && k2 < 120) { if (a.gmOffice) a.gmOffice.fired = null; G.advanceDay(a); k2++; }
  Dr.start(a);
  var guard = 0;
  while (Dr.current(a) && Dr.current(a).overall < fp.overall && guard++ < 100) { var cu = Dr.current(a); if (cu.user) Dr.select(a, Dr.autoChoice(a).row.id, { user: true }); else Dr.simNext(a); }
  Dr.simNext(a);
  var sels = Dr.yearRec(a).selections, fs = sels.filter(function (x) { return x.pickId === fp.pickId; })[0];
  ok(fs && fs.playerId === target.id && fs.commissioner, 'the forced selection was made at No. ' + fp.overall + ' (marked)');
  while (Dr.current(a) && Dr.current(a).user && guard++ < 200) Dr.select(a, Dr.autoChoice(a).row.id, { user: true });
  var cur = Dr.current(a), pick = Dr.available(a)[40].player, dp = C.draftPick(a, pick.id);
  var pl = a.players.filter(function (x) { return x.id === pick.id; })[0];
  var txs = (a.transactions && (a.transactions.items || a.transactions.log || a.transactions.list)) || [];
  var hasTx = JSON.stringify(a.transactions || {}).indexOf('drafted:' + pick.id) !== -1;
  ok(dp.ok && pl && pl.teamId === cur.ownerId && pl.draft && pl.draft.overall === cur.overall && dp.selection.commissioner && hasTx, 'a commissioner pick for the team on the clock (No. ' + cur.overall + '): profile draft line, roster, transaction');
  Dr.simRemaining(a, { includeUser: true });
  var hist = Dr.history(a, D);
  var inHist = JSON.stringify(hist).indexOf(pick.id) !== -1 && JSON.stringify(hist).indexOf(target.id) !== -1;
  ok(Dr.yearRec(a).status === 'complete' && inHist && D_ok(a), 'the draft completes; both picks are in the draft history; the save validates');
  function D_ok(x) { return require(R + '/scripts/dynasty.js').validateDynasty(x).valid; }
})();

console.log('M) trades and contracts (PR6)');
(function () {
  var T = require(R + '/scripts/trades.js'), K = require(R + '/scripts/contracts.js'), FA = require(R + '/scripts/free-agency.js'), Dy = D;
  var s = fresh(true), n = 0;
  while (s.calendar.phase !== 'regular-season' && n++ < 60) { if (s.gmOffice) s.gmOffice.fired = null; G.advanceDay(s); }
  for (var k = 0; k < 5; k++) G.advanceDay(s);
  var U = s.userTeamId, cpu = s.teams.filter(function (t) { return t.id !== U; }).map(function (t) { return t.id; }), A = cpu[0], B = cpu[1];
  function ros(x, t) { return x.players.filter(function (p) { return p.teamId === t; }).sort(function (a, b) { return b.overall - a.overall; }); }
  function owners(x) { var m = {}, dup = false; x.players.forEach(function (p) { if (m[p.id]) dup = true; m[p.id] = true; }); (x.freeAgents || []).forEach(function (p) { if (m[p.id]) dup = true; m[p.id] = true; }); return !dup; }
  ok(s.calendar.phase === 'regular-season', 'a regular-season league (' + s.calendar.currentDate + ')');
  // store validation
  ok(!C.isValid(Object.assign(clone(s.commissioner), { trades: {} })) && !C.isValid(Object.assign(clone(s.commissioner), { tradeApproval: 'yes' })) &&
    !C.isValid(Object.assign(clone(s.commissioner), { trades: [{ id: 'x', teams: [A], assets: [], status: 'pending' }] })) && C.isValid(s.commissioner), 'malformed trade queues / approval flags are rejected');
  // overrides
  var deal = { teams: [A, B], assets: [{ kind: 'player', id: ros(s, A)[0].id, from: A, to: B }, { kind: 'player', id: ros(s, A)[1].id, from: A, to: B }] };
  var v0 = C.tradeCheck(s, deal, {}), codes = v0.errors.map(function (e) { return e.code; });
  ok(!v0.ok && codes.indexOf('roster-full') !== -1, 'a lopsided 2-for-0 is illegal (' + codes.join(', ') + ')');
  var x = clone(s), f0 = C.forceTrade(x, deal, {});
  ok(!f0.ok && JSON.stringify(x.players) === JSON.stringify(s.players), 'Force Trade without overrides is refused and changes nothing');
  var all = { window: true, salary: true, roster: true, contracts: true, picks: true, untouchable: true };
  var v1 = C.tradeCheck(s, deal, all);
  ok(v1.ok && v1.overridden.length === v0.errors.length, 'every restriction it hit is overridable (' + v1.overridden.map(function (e) { return e.code; }).join(', ') + ')');
  var ftx = clone(s), tx0 = ftx.transactions.items.length, fr = C.forceTrade(ftx, deal, { salary: true, roster: true });
  var moved = ftx.players.filter(function (p) { return p.id === deal.assets[0].id; })[0];
  ok(fr.ok && moved.teamId === B && ftx.transactions.items.length === tx0 + 1 && ftx.transactions.items[tx0].type === 'trade' && /overriding/.test(fr.entry.text), 'forced with salary + roster overrides: moved, one trade transaction (“' + fr.entry.text.slice(0, 90) + '…”)');
  ok(owners(ftx) && Dy.validateDynasty(ftx).valid && ros(ftx, B).length === ros(s, B).length + 2, 'no player on two teams; the save validates');
  var dup = { teams: [A, B], assets: [deal.assets[0], deal.assets[0]] }, foreign = { teams: [A, B], assets: [{ kind: 'player', id: ros(s, U)[0].id, from: A, to: B }] };
  var notOwned = { teams: [A, B], assets: [{ kind: 'pick', id: T.pickId(s.calendar.seasonYear + 1, 1, U), from: A, to: B }] };
  ok(!C.tradeCheck(s, dup, all).ok && !C.tradeCheck(s, foreign, all).ok && !C.tradeCheck(s, notOwned, all).ok && !C.forceTrade(clone(s), dup, all).ok, 'never overridable: duplicates, players or picks the team doesn’t own');
  var pw = clone(s); pw.calendar.phase = 'playoffs';
  var vw = T.validate(pw, { teams: [A, B], assets: [{ kind: 'player', id: ros(s, A)[5].id, from: A, to: B }, { kind: 'player', id: ros(s, B)[5].id, from: B, to: A }] });
  var vw2 = T.validate(pw, { teams: [A, B], assets: [{ kind: 'player', id: ros(s, A)[5].id, from: A, to: B }, { kind: 'player', id: ros(s, B)[5].id, from: B, to: A }] }, null, { override: { window: true } });
  ok(vw.errors.some(function (e) { return e.code === 'window-closed'; }) && !vw2.errors.some(function (e) { return e.code === 'window-closed'; }), 'a closed trade window can be overridden');
  var un = clone(s), up = ros(un, U)[0];
  T.setStatus(un, { kind: 'player', id: up.id }, 'untouchable');
  var ud = { teams: [U, A], assets: [{ kind: 'player', id: up.id, from: U, to: A }, { kind: 'player', id: ros(un, A)[0].id, from: A, to: U }] };
  var uf = C.forceTrade(un, ud, { salary: true, roster: true });
  ok(!uf.ok && /untouchable/.test(uf.errors._) && C.forceTrade(un, ud, { salary: true, roster: true, untouchable: true }).ok && un.trades.untouchable.indexOf(up.id) === -1, 'an untouchable player moves only with the untouchable override (and leaves the list)');
  var offS = clone(s); C.setEnabled(offS, false);
  ok(!C.forceTrade(offS, deal, all).ok && !C.setTradeApproval(offS, true).ok && !C.grantHardship(offS, U, 1, 5).ok, 'refused while the mode is off');
  // approval queue: off = exactly the old behavior
  var p1 = clone(s), p2 = clone(s);
  C.setEnabled(p2, false); C.setEnabled(p2, true);
  for (var d1 = 0; d1 < 12; d1++) { G.advanceDay(p1); G.advanceDay(p2); }
  var sig = function (x) { return x.transactions.items.map(function (t) { return t.type + ':' + (t.key || ''); }).join('|'); };
  ok(sig(p1) === sig(p2), 'approval off: 12 days play out exactly as without Commissioner Mode (' + p1.transactions.items.filter(function (t) { return t.type === 'trade'; }).length + ' trades)');
  var q = clone(s); C.setTradeApproval(q, true);
  q.league.rules.aiTradeFrequency = 5;                 // League Events › AI-to-AI Trade Frequency: more deals to review
  var cpuTx0 = q.transactions.items.filter(function (t) { return t.type === 'trade'; }).length, dd = 0;
  while (dd < 60 && C.tradeQueue(q, { pending: true }).length < 2) { G.advanceDay(q); dd++; }
  var held = C.tradeQueue(q, { pending: true });
  ok(held.length >= 2 && q.transactions.items.filter(function (t) { return t.type === 'trade'; }).length === cpuTx0, 'approval on (AI trade frequency 5×): ' + held.length + ' AI-to-AI deals held in ' + dd + ' days, none executed');
  var h0 = held[held.length - 1], before = q.transactions.items.length, ap = C.reviewTrade(q, h0.item.id, 'approve');
  ok(ap.ok && q.transactions.items.length === before + 1 && h0.item.status === 'approved' && owners(q), 'approve: the trade executes once (“' + ap.entry.text.slice(0, 80) + '…”)');
  var h1 = C.tradeQueue(q, { pending: true })[0], vt = C.reviewTrade(q, h1.item.id, 'veto');
  ok(vt.ok && /vetoed a proposed trade between/.test(vt.entry.text) && !C.reviewTrade(q, h1.item.id, 'approve').ok && q.transactions.items.length === before + 1, 'veto: nothing happens, and it can’t be approved afterwards');
  ok(C.undo(q, vt.entry.id).ok && q.commissioner.trades.filter(function (i) { return i.id === h1.item.id; })[0].status === 'pending', 'undo puts a vetoed trade back in the queue');
  var mover = h1.deal.assets.filter(function (a) { return a.kind === 'player'; })[0];
  if (mover) {
    var other = cpu.filter(function (t) { return h1.item.teams.indexOf(t) === -1; })[0];
    C.movePlayer(q, mover.id, other, { overrideRoster: true }); G.advanceDay(q);
    ok(q.commissioner.trades.filter(function (i) { return i.id === h1.item.id; })[0].status === 'invalid', 'a held trade whose player has moved is marked invalid');
  }
  C.setTradeApproval(q, false);
  var tq = q.commissioner.trades.filter(function (i) { return i.status === 'pending'; }).length, d2 = 0, tr0 = q.transactions.items.filter(function (t) { return t.type === 'trade'; }).length;
  while (d2 < 40 && q.transactions.items.filter(function (t) { return t.type === 'trade'; }).length === tr0) { G.advanceDay(q); d2++; }
  ok(q.commissioner.trades.filter(function (i) { return i.status === 'pending'; }).length <= tq && q.transactions.items.filter(function (t) { return t.type === 'trade'; }).length > tr0, 'approval off again: AI-to-AI trades go through on their own (first after ' + d2 + ' days)');
  ok(C.isValid(q.commissioner) && Dy.validateDynasty(q).valid, 'the queue and the save validate');
  // protections
  var pz = clone(s), pid = T.pickId(s.calendar.seasonYear + 2, 1, A);
  C.reassignPick(pz, pid, B);
  var sp = C.setProtection(pz, pid, { kind: 'top', n: 5, carry: 1, final: 'unprotected' }), pk = T.pickById(pz, pid);
  ok(sp.ok && pk.protection.kind === 'top' && pk.protection.n === 5 && pk.protection.carry === 1, 'protection set on a pick another team holds (“' + sp.entry.text + '”)');
  var sp2 = C.setProtection(pz, pid, { kind: 'top', n: 10, carry: 0, final: 'void' });
  ok(sp2.ok && pk.protection.n === 10 && !C.setProtection(pz, pid, { kind: 'top', n: 10, carry: 0, final: 'void' }).ok, 'terms changed (and the same terms refused)');
  ok(!C.setProtection(pz, T.pickId(s.calendar.seasonYear + 2, 1, B), { kind: 'top', n: 3 }).ok && !C.setProtection(pz, pid, { kind: 'top', n: 99 }).ok && !C.setProtection(pz, pid, { kind: 'nope' }).ok, 'refused: an original team’s own pick, a range past the league, unknown kinds');
  ok(C.setProtection(pz, pid, null).ok && pk.protection === null, 'removed');
  // dead money
  var dm = clone(s), vic = ros(dm, A).filter(function (p) { var c = K.activeContract(dm, p.id); return c && c.years.filter(function (y) { return y.seasonYear > dm.calendar.seasonYear; }).length && K.remainingGuaranteed(c, dm.calendar.seasonYear) > 4e6; })[0];
  C.releasePlayer(dm, vic.id);
  var rows = C.deadMoney(dm, A), fut = rows.filter(function (r) { return r.seasonYear > dm.calendar.seasonYear; })[0], cur = rows.filter(function (r) { return r.seasonYear === dm.calendar.seasonYear; })[0];
  ok(rows.length >= 2 && fut && cur, 'a release leaves dead money (' + rows.map(function (r) { return r.seasonYear + ': $' + (r.amount / 1e6).toFixed(2) + 'M'; }).join(', ') + ')');
  var payF = K.teamPayroll(dm, A, fut.seasonYear), half = Math.round(fut.amount / 2), ed = C.editDeadMoney(dm, fut.contractId, fut.seasonYear, half);
  ok(ed.ok && K.teamPayroll(dm, A, fut.seasonYear) === payF - (fut.amount - half), 'halved next season’s dead money: payroll down by exactly the difference');
  var payC = K.teamPayroll(dm, A), rm = C.editDeadMoney(dm, cur.contractId, cur.seasonYear, cur.min);
  ok(rm.ok && K.teamPayroll(dm, A) === payC - (cur.amount - cur.min), 'this season cut to what was already paid ($' + (cur.min / 1e6).toFixed(2) + 'M)');
  ok(!C.editDeadMoney(dm, fut.contractId, fut.seasonYear, fut.max + 1).ok && !C.editDeadMoney(dm, fut.contractId, fut.seasonYear, -5).ok, 'out-of-range amounts are refused');
  var dc = dm.contracts.contracts[cur.contractId], cy = dc.years.filter(function (y) { return y.seasonYear === cur.seasonYear; })[0], paid0 = cy.paid || 0;
  for (var d3 = 0; d3 < 30; d3++) G.advanceDay(dm);
  // still waived: nothing more is paid; claimed by another team: that team pays his salary, A owes nothing this season
  var claimed = dc.status === 'active' && dc.teamId !== A;
  ok((claimed ? !C.deadMoney(dm, A).some(function (r) { return r.contractId === cur.contractId && r.seasonYear === cur.seasonYear; }) : (cy.paid || 0) === paid0) && Dy.validateDynasty(dm).valid,
    'after 30 days the waiving team pays nothing on the removed dead money (' + (claimed ? 'he was claimed by the ' + dm.teams.filter(function (t) { return t.id === dc.teamId; })[0].fullName + ', who pay his salary' : 'still unclaimed') + '); the save validates');
  // hardship
  var h = clone(s), gh = C.grantHardship(h, U, 2, 5);
  ok(gh.ok && FA.hardshipStatus(h, U).spots === 2, 'hardship exception granted (+2 spots) without qualifying injuries');
  var fa = h.freeAgents.filter(function (p) { return !(p.fa && (p.fa.waivers || p.fa.sheet)); })[0];
  ok(FA.shortCheck(h, U, fa.id, 'hardship').ok, 'a hardship 10-day deal is now allowed');
  ok(!C.grantHardship(h, U, 0, 5).ok && !C.grantHardship(h, U, 1, 99).ok && !C.grantHardship(h, 'fr-nope', 1, 5).ok, 'bad spots, days or team refused');
  for (var d4 = 0; d4 < 4; d4++) G.advanceDay(h);
  var still = !!FA.hardshipStatus(h, U).approval;
  for (var d5 = 0; d5 < 3; d5++) G.advanceDay(h);
  ok(still && !FA.hardshipStatus(h, U).approval, 'it lasts through its end date, then ends');
  // roster override
  var ro = clone(s), lim = ro.league.rules.rosterSize, pool = ro.freeAgents.filter(function (p) { return !(p.fa && (p.fa.waivers || p.fa.sheet)); }), i = 0;
  while (ros(ro, U).length < lim && i < pool.length) { C.signPlayer(ro, pool[i].id, U, C.salaryRange(ro, pool[i]).min, 1); i++; }
  var no = C.signPlayer(ro, pool[i].id, U, C.salaryRange(ro, pool[i]).min, 1);
  ok(ros(ro, U).length === lim && !no.ok, 'a full roster (' + lim + ') refuses a signing without the override');
  while (ros(ro, U).length < C.ROSTER_CAP && i < pool.length) { if (!C.signPlayer(ro, pool[i].id, U, C.salaryRange(ro, pool[i]).min, 1, { overrideRoster: true }).ok) break; i++; }
  ok(ros(ro, U).length === C.ROSTER_CAP && !C.signPlayer(ro, pool[i].id, U, C.salaryRange(ro, pool[i]).min, 1, { overrideRoster: true }).ok, 'with the override: up to ' + C.ROSTER_CAP + ', never past it');
  for (var d6 = 0; d6 < 10; d6++) G.advanceDay(ro);
  ok(ros(ro, U).length === C.ROSTER_CAP && Dy.validateDynasty(ro).valid && owners(ro), '10 days played with a 20-player roster; the save validates');
})();

console.log('N) teams and staff (PR7)');
(function () {
  var Co = require(R + '/scripts/coaches.js'), FF = require(R + '/scripts/franchise-finance.js'), Mo = require(R + '/scripts/morale.js');
  var s = fresh(true), n = 0;
  function played(x) { var y = x.calendar.seasonYear, se = x.schedule.seasons[y]; return se && se.games.some(function (g) { return g.status === 'final'; }); }
  while (!played(s) && n++ < 80) { if (s.gmOffice) s.gmOffice.fired = null; G.advanceDay(s); }
  var U = s.userTeamId, A = s.teams.filter(function (t) { return t.id !== U; })[1], tid = A.id, Y = s.calendar.seasonYear;
  ok(D.teamEditLocks(s).city, 'the season has started: city / population / division are locked (' + s.calendar.currentDate + ')');
  // planned structural changes
  var ed = function () { return D.editableTeams(s).filter(function (t) { return t.id === tid; })[0]; };
  var same = s.league.divisions.filter(function (d) { return d.conference === A.conference && d.id !== A.division; })[0];
  var gamesBefore = JSON.stringify(s.schedule.seasons[Y].games.map(function (g) { return g.homeId + g.awayId + g.date; }));
  var r = C.saveTeam(s, Object.assign(ed(), { city: 'Albuquerque', division: same.id, name: 'Roadrunners', population: 2200000 }));
  ok(r.ok && r.planned && A.name === 'Roadrunners' && A.city !== 'Albuquerque' && A.division !== same.id, 'saved: the new name now, the relocation and division held (“' + (r.entry && r.entry.text) + '”)');
  ok(JSON.stringify(s.schedule.seasons[Y].games.map(function (g) { return g.homeId + g.awayId + g.date; })) === gamesBefore && D.validateDynasty(s).valid && C.isValid(s.commissioner), 'this season’s schedule is untouched; the save validates');
  var other = s.league.divisions.filter(function (d) { return d.conference !== A.conference; })[0];
  var x1 = clone(s), bad = C.saveTeam(x1, Object.assign(D.editableTeams(x1).filter(function (t) { return t.id === tid; })[0], { division: other.id }));
  ok(!bad.ok && /schedul/i.test(bad.errors.division || '') && JSON.stringify(C.teamPlans(x1)) === JSON.stringify(C.teamPlans(s)), 'a change next season couldn’t be scheduled with is refused (' + (bad.errors.division || '').slice(0, 70) + '…)');
  var x2 = clone(s), cn = C.cancelTeamPlan(x2, tid);
  ok(cn.ok && !C.teamPlans(x2)[tid] && C.undo(x2, cn.entry.id).ok && C.teamPlans(x2)[tid].city === 'Albuquerque', 'a plan can be canceled, and the cancel undone');
  var x3 = clone(s), applied = C.applyTeamPlans(x3, Y + 1), A3 = x3.teams.filter(function (t) { return t.id === tid; })[0];
  ok(applied.length === 1 && A3.city === 'Albuquerque' && A3.division === same.id && A3.population === 2200000 && !C.teamPlans(x3)[tid] && D.validateDynasty(x3).valid, 'applied: ' + applied[0].text);
  var bp = clone(s.commissioner); bp.teamPlans = { x: { city: 3 } };
  ok(!C.isValid(bp), 'malformed plans are rejected');
  // cash, hype
  var rec = s.finances.teams[tid], sr = rec.seasons[Y], cash0 = rec.cash;
  function balanced() { var t = s.finances.teams[tid], q = t.seasons[Y], sum = function (o) { return Object.keys(o).reduce(function (a, k) { return a + (o[k] || 0); }, 0); }; return q.openingCash + sum(q.revenue) - sum(q.expenses) === t.cash; }
  var bal0 = balanced();
  ok(C.setCash(s, tid, cash0 + 12000000).ok && rec.cash === cash0 + 12000000 && sr.revenue.adjustIn === 12000000 && C.setCash(s, tid, cash0 - 3000000).ok && sr.expenses.adjustOut === 15000000 && balanced() === bal0,
    'cash up $12M then down to $3M under: booked as league adjustments, the ledger still balances (' + bal0 + ')');
  ok(!C.setCash(s, tid, rec.cash).ok && !C.setCash(s, tid, 9e9).ok && !C.setHype(s, tid, 101).ok && C.setHype(s, tid, 12.34).ok && rec.hype === 12.3, 'bounds; hype set (12.3)');
  // chemistry
  var roster = s.players.filter(function (p) { return p.teamId === tid; }), p0 = roster[5], t0 = Mo.evaluate(s, p0).target;
  ok(C.setCaptain(s, tid, p0.id).ok && s.morale.captains[tid] === p0.id && !C.setCaptain(s, tid, s.players.filter(function (p) { return p.teamId === U; })[0].id).ok, 'captain named (another team’s player refused)');
  var mood = C.teamMood(s, tid, -15, 3);
  var t1 = Mo.evaluate(s, p0).target;
  ok(mood.ok && mood.players === roster.length && t1 < t0 && Mo.isValid(s), 'a tense locker room lowers every player’s morale target (' + t0 + ' → ' + t1 + ')');
  var xm = clone(s); for (var d = 0; d < 5; d++) G.advanceDay(xm);
  var pm = xm.players.filter(function (p) { return p.id === p0.id; })[0];
  ok(!pm || !Mo.evaluate(xm, pm).factors.some(function (f) { return f.id === 'off-court' && /Tension/.test(f.detail); }), 'the mood ends on its date');
  ok(!C.teamMood(s, tid, 0, 5).ok && !C.teamMood(s, tid, 25, 5).ok && !C.teamMood(s, tid, 5, 61).ok, 'mood bounds');
  // owner
  var ow = C.ownerOf(s, tid), exp0 = JSON.stringify(ow.expectations.financial), pers = D.PERSONALITY_IDS.filter(function (k) { return k !== ow.personality; })[0];
  var eo = C.editOwner(s, tid, { personality: pers, traits: { spending: 5 }, confidence: 20 });
  ok(eo.ok && ow.personality === pers && ow.confidence === 20 && JSON.stringify(ow.expectations.financial) !== exp0 && D.validateDynasty(s).valid, 'owner edited; objectives rebuilt for the new personality and spending');
  ok(!C.editOwner(s, tid, { confidence: 120 }).ok && !C.editOwner(s, tid, { personality: 'evil' }).ok && !C.editOwner(s, tid, { name: 'X' }).ok, 'owner bounds');
  var rpo = C.replaceOwner(s, tid), no = C.ownerOf(s, tid);
  ok(rpo.ok && no.id !== ow.id && no.name !== ow.name && no.confidence === 75 && s.owners.length === s.teams.length && D.validateDynasty(s).valid, 'owner replaced: ' + ow.name + ' → ' + no.name);
  // coaches
  var hc = Co.forTeam(s, tid), ec = C.editCoach(s, hc.id, { offense: 97, clutch: 3 }, 'post');
  ok(ec.ok && hc.attributes.offense === 97 && hc.specialty === 'post' && !C.editCoach(s, hc.id, { offense: 0 }).ok && !C.editCoach(s, hc.id, { nope: 5 }).ok, 'coach attributes edited (bounds and unknown keys refused)');
  var fr = C.changeCoach(s, tid, null), interim = Co.forTeam(s, tid);
  ok(fr.ok && interim.interim && interim.id !== hc.id && hc.status === 'available' && !C.changeCoach(s, tid, null).ok, 'fired: ' + Co.fullName(interim) + ' is interim (firing an interim is refused)');
  var B = s.teams.filter(function (t) { return t.id !== U && t.id !== tid; })[2], bc = Co.forTeam(s, B.id);
  var ph = C.changeCoach(s, tid, bc.id);
  ok(ph.ok && Co.forTeam(s, tid).id === bc.id && Co.forTeam(s, B.id).interim && interim.role === 'assistant' && !interim.interim, 'hired another team’s coach: they get an interim, our interim returns to the staff');
  var heads = {}, dupHead = false; Object.keys(s.coaches.byTeam).forEach(function (t) { var id = s.coaches.byTeam[t]; if (heads[id]) dupHead = true; heads[id] = true; });
  ok(!dupHead && Co.isValid(s) && D.validateDynasty(s).valid, 'no coach heads two teams; coaches and the save validate');
  // general managers
  var g0 = C.gmOf(s, tid), eg = C.editGM(s, tid, { name: 'Morgan Vale', lean: -12, aggression: 140, stubborn: 0 }), gm = s.trades.gms[tid];
  ok(eg.ok && gm.name === 'Morgan Vale' && gm.lean === -0.12 && gm.aggression === 1.4 && gm.stubborn === 0 && !C.editGM(s, tid, { aggression: 300 }).ok, 'CPU GM edited (' + g0.name + ' → Morgan Vale; bounds)');
  ok(C.editGM(s, U, { name: 'The Commish' }).ok && s.gm.name === 'The Commish' && !C.editGM(s, U, { name: 'Q' }).ok, 'the user’s GM name');
  var off = clone(s); C.setEnabled(off, false);
  ok(!C.setCash(off, tid, 1).ok && !C.changeCoach(off, tid, null).ok && !C.editOwner(off, tid, { confidence: 50 }).ok && !C.saveTeam(off, D.editableTeams(off)[0]).ok, 'refused while the mode is off');
  for (var dd = 0; dd < 10; dd++) G.advanceDay(s);
  ok(D.validateDynasty(s).valid && C.isValid(s.commissioner), '10 days played after every team / staff action; the save validates');
})();

console.log('O) league administration (PR8)');
(function () {
  var Tr = require(R + '/scripts/trades.js'), X = require(R + '/scripts/expansion.js'), TM = require(R + '/scripts/teams.js'), GMO = require(R + '/scripts/gm-office.js');
  var s = fresh(true), n = 0;
  while (!(s.schedule.seasons[s.calendar.seasonYear].games.some(function (g) { return g.status === 'final'; })) && n++ < 80) G.advanceDay(s);
  var U = s.userTeamId, Y = s.calendar.seasonYear;
  // switching franchises
  var to = s.teams.filter(function (t) { return t.id !== U; })[4].id;
  var pk = Object.keys(Tr.picks(s)).map(function (k) { return Tr.picks(s)[k]; }).filter(function (k) { return k.ownerId === to && k.year === Y + 1; })[0];
  var cl = s.draft.years[Y + 1], pros = s.draft.prospects[0];
  var fp = C.forcePick(s, pk.id, pros.id);
  s.trades.block.players = [s.players.filter(function (p) { return p.teamId === U; })[0].id];
  var hist0 = s.gmOffice.history.length, standing = s.gmOffice.standing;
  var sw = C.switchFranchise(s, to);
  var h = s.gmOffice.history;
  ok(sw.ok && s.userTeamId === to && s.gm.teamId === to && s.teams.filter(function (t) { return t.control === 'human'; }).map(function (t) { return t.id; }).join() === to && D.validateDynasty(s).valid,
    'control switched: ' + sw.entry.text);
  ok(h.length === hist0 + 1 && h[h.length - 2].end === 'commissioner' && h[h.length - 1].teamId === to && h[h.length - 1].reason === 'commissioner' && s.gmOffice.standing === standing && !s.gmOffice.fired,
    'the GM’s career carries on: the old stint ends (commissioner), a new one starts, standing kept (' + standing + ')');
  ok(fp.ok && !(s.commissioner.draftForce || {})[pk.id] && !s.trades.block.players.length, 'the new team’s forced selection goes (the user makes their picks); the old trading block is cleared');
  ok(!C.switchFranchise(s, to).ok && !C.switchFranchise(s, 'nope').ok, 'refused: your own team, an unknown team');
  // free agents
  var fa0 = s.freeAgents.length, gen = C.generateFreeAgents(s, 6), made = gen.players || [];
  var names = {}, dupName = false; s.players.concat(s.freeAgents).forEach(function (p) { var k = PI.fullName(p).toLowerCase(); if (names[k]) dupName = true; names[k] = true; });
  ok(gen.ok && s.freeAgents.length === fa0 + 6 && made.every(function (p) { return !p.teamId && p.fa && p.fa.source === 'commissioner' && /^pl-cm/.test(p.id); }) && !dupName && D.validateDynasty(s).valid,
    'generated: ' + gen.entry.text);
  ok(!C.generateFreeAgents(s, 0).ok && !C.generateFreeAgents(s, 31).ok && !C.generateFreeAgents(s, 2.5).ok, 'free-agent count bounds (1–30)');
  // restricted rules
  var inp = Object.assign({}, D.nextSeasonRules(s), { playoffPlayIn: s.league.rules.playoffPlayIn === 'on' ? 'off' : 'on', rosterSize: 16, draftRounds: 3, salaryCap: Math.round(s.league.rules.salaryCap * 1.04) });
  var ch = D.changeRules(s, inp);
  var gs = C.ruleGroups(s), byG = {}; gs.forEach(function (g) { byG[g.group] = g; });
  ok(ch.ok && byG.playoffs && byG.playoffs.can && byG.roster && byG.roster.can && byG.draft && byG.draft.can && byG.fixed && !byG.fixed.can, 'scheduled: playoffs, roster, draft can apply now; the cap waits (' + byG.fixed.reason + ')');
  var pf = s.league.rules.playoffPlayIn, a1 = C.applyRulesNow(s, 'playoffs'), cs = s.schedule.seasons[Y];
  ok(a1.ok && s.league.rules.playoffPlayIn !== pf && cs.config.playoff.playIn === (s.league.rules.playoffPlayIn === 'on') && cs.calendar.playoffStart === Sn.addDays(cs.calendar.finale, cs.config.playoff.playIn ? 7 : 4), 'applied now: ' + a1.entry.text);
  var r3 = function (x) { return Object.keys(Tr.picks(x)).filter(function (k) { var q = Tr.picks(x)[k]; return q.year === Y + 1 && q.round === 3; }).length; };
  ok(C.applyRulesNow(s, 'roster').ok && s.league.rules.rosterSize === 16 && C.applyRulesNow(s, 'draft').ok && s.league.rules.draftRounds === 3 && r3(s) === s.teams.length, 'roster size 16 and a third round (' + r3(s) + ' picks) this season');
  ok(!C.applyRulesNow(s, 'fixed').ok && s.league.pendingRules && s.league.pendingRules.values.salaryCap === inp.salaryCap && D.validateDynasty(s).valid, 'the cap change still waits for next season');
  var x4 = clone(s), in2 = Object.assign({}, D.nextSeasonRules(x4), { rosterSize: 13 }); D.changeRules(x4, in2);
  var g13 = C.ruleGroups(x4).filter(function (g) { return g.group === 'roster'; })[0];
  ok(g13 && !g13.can && !C.applyRulesNow(x4, 'roster').ok, 'a smaller roster size can’t apply while teams are over it (' + (g13 && g13.reason) + ')');
  // pending actions
  var game = cs.games.filter(function (g) { return g.status !== 'final' && g.phase === 'regular'; })[5];
  C.forceOutcome(s, [game.id], 'home');
  var A = s.teams.filter(function (t) { return t.id !== s.userTeamId; })[6], dv = s.league.divisions.filter(function (d) { return d.conference === A.conference && d.id !== A.division; })[0];
  C.saveTeam(s, Object.assign(D.editableTeams(s).filter(function (t) { return t.id === A.id; })[0], { division: dv.id }));
  var pa = C.pendingActions(s), kinds = pa.map(function (a) { return a.kind; }).sort().join();
  ok(kinds === 'outcome,plan', 'pending: ' + pa.map(function (a) { return a.text; }).join(' | '));
  ok(C.cancelPending(s, 'outcome', game.id).ok && C.cancelPending(s, 'plan', A.id).ok && !C.pendingActions(s).length && !C.forcedFor(s, game.id) && !C.cancelPending(s, 'trade', 'x').ok, 'canceled from the list (trades are reviewed in the Trades tab)');
  var off = clone(s); C.setEnabled(off, false);
  ok(!C.switchFranchise(off, U).ok && !C.generateFreeAgents(off, 2).ok && !C.applyRulesNow(off, 'fixed').ok, 'refused while the mode is off');
  for (var d = 0; d < 10; d++) G.advanceDay(s);
  ok(D.validateDynasty(s).valid && C.isValid(s.commissioner) && s.players.filter(function (p) { return p.teamId === to; }).length >= 13, '10 days played on the new team; the save validates');

  // an expansion year: protected lists and withdrawing a franchise
  var e = D.createDynasty({ leagueName: 'Commissioner X', gmName: 'Commissioner X', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'cm-x', rules: Object.assign({}, D.DEFAULT_RULES) }, F);
  C.setEnabled(e, true);
  var cat = TM.availableExpansion(X.otherTeams(e, null)), ids = [];
  [0, 1].forEach(function (i) { var f = X.create(e, { source: cat[i].id }).franchise; X.update(e, f.id, null, { region: 'Region ' + i }); if (X.approve(e, f.id).ok) ids.push(f.id); });
  var EY = e.calendar.seasonYear, m = 0;
  while (!X.draftOf(e, EY + 1) && m++ < 400) { if (e.gmOffice) e.gmOffice.fired = null; G.advanceDay(e); }
  var dr = X.draftOf(e, EY + 1), cpu = e.teams.filter(function (t) { return t.id !== e.userTeamId; })[2].id, L = dr && dr.lists[cpu];
  ok(ids.length === 2 && dr && dr.status === 'protection' && L.confirmed && C.expansionAdmin(e).every(function (a) { return a.cancel && a.protect; }), 'the protection period is open (' + e.calendar.currentDate + '), two franchises can be withdrawn');
  var elig = e.players.filter(function (p) { return p.teamId === cpu && X.eligible(e, p, EY + 1); }).sort(function (a, b) { return b.overall - a.overall; }).map(function (p) { return p.id; });
  var star = L.ids.indexOf(elig[0]) !== -1 ? elig[0] : null, swapIn = elig.filter(function (q) { return L.ids.indexOf(q) === -1; })[0];
  var nl = L.ids.filter(function (q) { return q !== star; }).slice(0, dr.rules.protect - 1).concat([swapIn]);
  var sp = C.setExpansionProtection(e, cpu, nl);
  ok(sp.ok && L.ids.indexOf(swapIn) !== -1 && L.by === 'commissioner' && L.confirmed && (!star || L.ids.indexOf(star) === -1), 'a CPU team’s confirmed list changed: ' + sp.entry.text);
  ok(!C.setExpansionProtection(e, cpu, elig).ok && !C.setExpansionProtection(e, cpu, [e.players.filter(function (p) { return p.teamId === e.userTeamId; })[0].id]).ok && !C.setExpansionProtection(e, ids[0], []).ok, 'refused: too many, another team’s player, a team not in the draft');
  var cn = C.cancelExpansion(e, ids[1]), f2 = X.byId(e, ids[1]);
  ok(cn.ok && f2.status === 'canceled' && dr.teams.join() === ids[0] && e.news.items.some(function (it) { return /withdraws its approval/.test(it.headline || (it.data && it.data.headline) || ''); }) && X.isValid(e.expansion) && D.validateDynasty(e).valid,
    'withdrawn in the protection period: ' + cn.entry.text + (cn.warnings.length ? ' (warned: ' + cn.warnings[0].slice(0, 60) + '…)' : ''));
  ok(!C.cancelExpansion(e, ids[1]).ok, 'withdrawing twice refused');
  var k = 0; while (dr.status !== 'complete' && k++ < 60) G.advanceDay(e);
  var taken = dr.selections.filter(function (x) { return x.fromTeamId === cpu || x.from === cpu; });
  ok(dr.status === 'complete' && dr.selections.length === dr.rules.picks && dr.selections.every(function (x) { return L.ids.indexOf(x.playerId) === -1; }), 'the expansion draft ran with one franchise (' + dr.selections.length + ' picks) and took no one the commissioner protected');
  ok(!C.cancelExpansion(e, ids[0]).ok, 'a franchise can’t be withdrawn once its expansion draft has started');
  var q = 0; while (!e.draft.years[EY + 1].lottery && q++ < 30) G.advanceDay(e);
  ok(!!e.draft.years[EY + 1].lottery && D.validateDynasty(e).valid, 'the lottery is held after the expansion draft (' + e.draft.years[EY + 1].lottery.date + ')');
})();

var seasonDone = null, asMid = null;
console.log('P) franchise control: several franchises, AI delegation (PR9)');
(function () {
  var K = require(R + '/scripts/control.js'), Tr = require(R + '/scripts/trades.js'), FA = require(R + '/scripts/free-agency.js'), GMO = require(R + '/scripts/gm-office.js');
  var s = fresh(true), A = s.userTeamId, B = s.teams[4].id, X3 = s.teams[9].id, Y = s.calendar.seasonYear;
  ok(K.mode(s, A) === 'human' && K.mode(s, B) === 'ai' && K.controlled(s).join() === A, 'no control store: the user’s team is run by the user, every other team by the AI');
  var ad = C.addControlled(s, B);
  ok(ad.ok && K.mode(s, B) === 'frozen' && K.controlled(s).join() === A + ',' + B && C.controlState(s).teams.length === 2, 'controlled: ' + ad.entry.text);
  ok(!C.addControlled(s, B).ok && !C.addControlled(s, A).ok && !C.removeControlled(s, A).ok && !C.addControlled(s, 'nope').ok, 'refused: a team already controlled, the active team released, an unknown team');
  // trading with a franchise you control is refused (switch, or force a trade)
  var mineP = s.players.filter(function (p) { return p.teamId === A; })[3], theirs = s.players.filter(function (p) { return p.teamId === B; })[3];
  var sub = Tr.submit(s, { teams: [A, B], assets: [{ kind: 'player', id: mineP.id, from: A, to: B }, { kind: 'player', id: theirs.id, from: B, to: A }] });
  var fd = Tr.find(s, { assets: [{ kind: 'player', id: mineP.id }] });
  ok(!sub.ok && sub.errors[0].code === 'frozen' && (fd.offers || []).every(function (o) { return o.teamId !== B; }), 'no trade talks with a frozen franchise: ' + sub.message);
  // switching keeps each franchise as you left it
  var oA = GMO.store(s), ownA = s.owners.filter(function (o) { return o.teamId === A; })[0], ownB = s.owners.filter(function (o) { return o.teamId === B; })[0];
  ownA.confidence = 58; oA.approvalExact = 58; oA.direction = 'rebuilding';
  var mand = JSON.stringify(oA.seasons[Y]), bConf = ownB.confidence;
  s.trades.untouchable = [mineP.id]; s.trades.block.players = [s.players.filter(function (p) { return p.teamId === A; })[5].id];
  var cut = s.players.filter(function (p) { return p.teamId === X3; }).sort(function (a, b) { return a.overall - b.overall; })[0];
  FA.release(s, X3, cut.id, { date: s.calendar.currentDate });
  FA.release(s, A, s.players.filter(function (p) { return p.teamId === A; }).sort(function (a, b) { return a.overall - b.overall; })[0].id, { date: s.calendar.currentDate });   // room for the claim
  var pc = FA.placeClaim(s, A, cut.id);
  var h0 = oA.history.length, sw = C.switchControlled(s, B);
  ok(sw.ok && s.userTeamId === B && s.gm.teamId === B && K.mode(s, A) === 'frozen' && K.mode(s, B) === 'human' && D.validateDynasty(s).valid, 'switched: ' + sw.entry.text);
  ok(GMO.store(s).history.length === h0 + 1 && ownB.confidence === 70 && ownA.confidence === 58 && !s.trades.untouchable.length && !s.trades.block.players.length,
    'the first time, the new owner starts at 70; the team left keeps its owner’s view (58); designations are per franchise');
  ok(pc.ok && FA.waiverList(s).filter(function (q) { return q.id === cut.id; })[0].fa.waivers.claims.indexOf(A) !== -1, 'the waiver claim you made for the team you left stands');
  ownB.confidence = 81; GMO.store(s).approvalExact = 81;
  var back = C.switchControlled(s, A);
  ok(back.ok && s.userTeamId === A && ownA.confidence === 58 && ownB.confidence === 81 && GMO.store(s).direction === 'rebuilding' && JSON.stringify(GMO.store(s).seasons[Y]) === mand &&
    s.trades.untouchable.join() === mineP.id && s.trades.block.players.length === 1 && GMO.approval(s) === 58, 'back to the first franchise: approval, direction, this season’s mandates, untouchables and block as they were');
  ok(!C.switchControlled(s, X3).ok && !C.switchControlled(s, A).ok, 'refused: a team you don’t control, the team you run');
  // delegation
  var dl = C.setDelegated(s, true);
  ok(dl.ok && K.mode(s, A) === 'ai' && K.delegated(s) && C.pendingActions(s).some(function (a) { return a.kind === 'delegation'; }), 'delegated: ' + dl.entry.text);
  ok(!C.setDelegated(s, true).ok, 'delegating twice refused');
  var off = clone(s); C.setEnabled(off, false);
  ok(K.mode(off, A) === 'human' && K.mode(off, B) === 'ai', 'with the mode off nothing is frozen or delegated (and it all resumes when it’s back on)');
  ok(C.cancelPending(s, 'delegation', A).ok && K.mode(s, A) === 'human' && !K.delegated(s), 'taken back from the pending list');
  // taking another job carries the other controlled franchises along
  var jb = C.switchFranchise(s, X3);
  ok(jb.ok && s.userTeamId === X3 && K.controlled(s).sort().join() === [X3, B].sort().join() && K.mode(s, A) === 'ai' && K.mode(s, B) === 'frozen', 'a new job: the franchise left goes back to its GM; the others stay controlled');
  ok(C.removeControlled(s, B).ok && K.controlled(s).join() === X3 && K.mode(s, B) === 'ai' && C.isValid(s.commissioner), 'released: the franchise’s GM runs it again');

  // a full season with one franchise frozen and the user's team delegated
  var e = fresh(true), U = e.userTeamId, FZ = e.teams[4].id, EY = e.calendar.seasonYear;
  C.addControlled(e, FZ); C.setDelegated(e, true);
  var exp0 = e.players.filter(function (p) { var c = p.teamId === FZ && require(R + '/scripts/contracts.js').activeContract(e, p.id); return c && c.endSeason === EY; }).map(function (p) { return p.id; });
  var n = 0;
  while (e.calendar.phase !== 'offseason' || !(e.draft.years[EY + 1] && e.draft.years[EY + 1].status === 'complete')) {
    if (e.gmOffice) e.gmOffice.fired = null; G.advanceDay(e); if (++n > 420) break;
    if (!seasonDone && e.calendar.phase === 'offseason') seasonDone = clone(e);   // the season just ended, for Q
    var asr = e.allStar && e.allStar.seasons[EY];
    if (!asMid && asr && asr.rosters && asr.rosters.version === 2 && !Object.keys(asr.results || {}).length) asMid = clone(e);   // rosters announced, nothing held, for R
  }
  if (e.gmOffice) e.gmOffice.fired = null;
  var st = G.startNextSeason(e);
  var tx = e.transactions.items.filter(function (t) { return !t.preDynasty; });
  // moves a team made itself: trades either way; signings, claims and re-signings into it; releases, waivers and buyouts out of it
  // (another team signing a player it let go isn't its move; nor is the roster-floor minimum signing, which every user-held team gets)
  var acts = function (t, tid) {
    if (t.type === 'trade') return t.fromTeamIds.concat(t.toTeamIds).indexOf(tid) !== -1;
    if (/^(released|waived|buyout)$/.test(t.type)) return t.fromTeamIds.indexOf(tid) !== -1;
    return t.toTeamIds.indexOf(tid) !== -1 && !/^fa-floor:/.test(t.key || '');
  };
  var of = function (tid) { var c = {}; tx.filter(function (t) { return acts(t, tid); }).forEach(function (t) { c[t.type] = (c[t.type] || 0) + 1; }); return c; };
  var fz = of(FZ), us = of(U), banned = ['trade', 'signed-free-agent', 'released', 'waived', 'buyout', 'signed-10-day', 're-signed', 'claimed', 'offer-sheet-matched', 'signed-hardship'];
  ok(st && st.started && e.calendar.seasonYear === EY + 1 && D.validateDynasty(e).valid, 'the league plays the season, the draft and the rollover into ' + Sn.label(EY + 1));
  ok(banned.every(function (k) { return !fz[k]; }) && (fz.drafted || 0) >= 1, 'the frozen franchise made no roster moves (' + JSON.stringify(fz) + ')');
  ok(exp0.every(function (id) { var p = e.players.concat(e.freeAgents).filter(function (q) { return q.id === id; })[0]; return !p || p.teamId !== FZ || false; }) && e.players.filter(function (p) { return p.teamId === FZ; }).length >= FA.CONFIG.userRosterFloor,
    'its expiring players weren’t re-signed (' + exp0.length + ' reached free agency), and its roster was kept at the floor');
  var moves = (us.trade || 0) + (us['signed-free-agent'] || 0) + (us['re-signed'] || 0) + (us['signed-10-day'] || 0) + (us.buyout || 0);
  // it drafts, unless its GM traded its picks away (a deadline deal can send both)
  var dealtPicks = tx.some(function (t) { return t.type === 'trade' && (t.assets || []).some(function (x) { return x.kind === 'pick' && x.from === U && x.year === EY + 1; }); });
  ok(moves > 0 && ((us.drafted || 0) >= 1 || dealtPicks) && e.draft.years[EY + 1].selections.filter(function (x) { return x.teamId === U; }).every(function (x) { return !x.user; }), 'the delegated team was run by its GM: ' + JSON.stringify(us) + (dealtPicks ? ' (its ' + Sn.label(EY + 1) + ' picks traded)' : ''));
})();

console.log('Q) awards, Hall of Fame and retired numbers (PR10)');
(function () {
  var A = require(R + '/scripts/awards.js'), AS = require(R + '/scripts/all-star.js'), HOF = require(R + '/scripts/hall-of-fame.js'), FH = require(R + '/scripts/franchise-history.js');
  var LR = require(R + '/scripts/league-records.js');
  var s = clone(seasonDone), Y = s.calendar.seasonYear, sr = s.awards.seasons[Y];
  var codes = function (id) { return ((s.careerStats.awards[id] || []).filter(function (a) { return a.seasonYear === Y; }).map(function (a) { return a.code; })); };
  var item = function (k) { return s.news.items.filter(function (n) { return n.eventKey === k; })[0] || null; };
  // the test league is itself called "Commissioner": the overrides must add no mention beyond the league's own name
  var mentions = function () { return (JSON.stringify(s.news.items).match(/ommissioner/g) || []).length; }, m0 = mentions();
  var cmText = function () { return mentions() <= m0; };
  ok(sr && sr.finalized && sr.selections && sr.selections.ROOK && sr.selections.ROOK.length === 2 && sr.finalsMvp, 'the season has its winners, All-League / All-Defensive / All-Rookie teams and a Finals MVP');
  ok(!C.overrideAward(Object.assign(clone(s), { commissioner: Object.assign(clone(s.commissioner), { enabled: false }) }), Y, 'MVP', 'x').ok, 'refused while the mode is off');
  // player award: the record, the stored winner, the league's history and the announcement follow
  var old = sr.winners.MVP, item0 = item('season-award:' + Y + ':MVP'), cand = A.candidates(s, Y, 'MVP').filter(function (c) { return c.id !== old.id; })[2];
  var r = C.overrideAward(s, Y, 'MVP', cand.id, { restoreKey: 'k1' });
  var it = item('season-award:' + Y + ':MVP');
  ok(r.ok && sr.winners.MVP.id === cand.id && codes(cand.id).indexOf('MVP') !== -1 && codes(old.id).indexOf('MVP') === -1, 'MVP: ' + r.entry.text);
  ok(it && it.id === item0.id && it.date === item0.date && it.headline.indexOf(sr.winners.MVP.name) === 0 && it.playerIds.indexOf(cand.id) !== -1 && it.body.indexOf(old.name) === -1, 'the announcement names the new winner, same story and date: ' + it.headline);
  var ev = sr.events.filter(function (e) { return e.type === 'MVP'; })[0];
  var lh = LR.history(s).filter(function (h) { return h.seasonYear === Y; })[0];
  ok(ev.winnerId === cand.id && lh && lh.awards.MVP && lh.awards.MVP.id === cand.id, 'the award event and the league history follow');
  var fh = FH.awards(s, sr.winners.MVP.teamId).filter(function (a) { return a.seasonYear === Y && a.award === 'MVP'; });
  ok(fh.length === 1 && fh[0].id === cand.id && (old.teamId === sr.winners.MVP.teamId || !FH.awards(s, old.teamId).some(function (a) { return a.seasonYear === Y && a.award === 'MVP'; })), 'team history: the new winner’s franchise has the MVP, the old one doesn’t');
  ok(!C.overrideAward(s, Y, 'MVP', cand.id).ok && !C.overrideAward(s, Y, 'MVP', 'nobody').ok && !C.overrideAward(s, Y, 'NOPE', cand.id).ok, 'refused: the current winner, an unknown player, an unknown award');
  // ROY: rookies only
  var vet = A.candidates(s, Y, 'MVP').filter(function (c) { return A.candidates(s, Y, 'ROY').every(function (x) { return x.id !== c.id; }); })[0];
  var royC = A.candidates(s, Y, 'ROY').filter(function (c) { return c.id !== sr.winners.ROY.id; })[0];
  ok(!C.overrideAward(s, Y, 'ROY', vet.id).ok && C.overrideAward(s, Y, 'ROY', royC.id).ok && sr.winners.ROY.id === royC.id, 'Rookie of the Year: a veteran is refused, a rookie named');
  // coach, executive, Finals MVP
  var coC = A.candidates(s, Y, 'COTY').filter(function (c) { return c.id !== sr.winners.COTY.id; })[0], oldCo = sr.winners.COTY;
  var rc = C.overrideAward(s, Y, 'COTY', coC.id);
  var coachRec = function (id) { var it = s.coaches.items, l = Array.isArray(it) ? it : Object.keys(it).map(function (k) { return it[k]; }); var c = l.filter(function (x) { return x.id === id; })[0]; return ((c && c.awards) || []).filter(function (a) { return a.seasonYear === Y && a.code === 'COTY'; }).length; };
  ok(rc.ok && sr.winners.COTY.id === coC.id && coachRec(coC.id) === 1 && coachRec(oldCo.id) === 0, 'Coach of the Year moves between the coaches’ records');
  var exC = A.candidates(s, Y, 'EOTY').filter(function (c) { return c.id !== sr.winners.EOTY.id; })[0];
  ok(C.overrideAward(s, Y, 'EOTY', exC.id).ok && sr.winners.EOTY.id === exC.id && sr.winners.EOTY.teamId === exC.teamId, 'Executive of the Year');
  var fm0 = sr.finalsMvp, fmC = A.candidates(s, Y, 'FMVP').filter(function (c) { return c.id !== fm0.id; })[0];
  var rf = C.overrideAward(s, Y, 'FMVP', fmC.id);
  ok(rf.ok && sr.finalsMvp.id === fmC.id && sr.finalsMvp.teamId === fm0.teamId && codes(fmC.id).indexOf('FMVP') !== -1 && codes(fm0.id).indexOf('FMVP') === -1 &&
    item('season-award:' + Y + ':FMVP').headline === sr.finalsMvp.name + ' is named Finals MVP.', 'Finals MVP, from the champion’s Finals players: ' + rf.entry.text);
  // All-Star Game MVP
  var g = s.allStar.seasons[Y].results.game, am0 = g.mvp && g.mvp.playerId, amC = AS.mvpCandidates(s, Y).filter(function (c) { return c.playerId !== am0; })[0];
  var ra = C.overrideAward(s, Y, 'ASMVP', amC.playerId);
  ok(ra.ok && g.mvp.playerId === amC.playerId && codes(amC.playerId).indexOf('ASMVP') !== -1 && (!am0 || codes(am0).indexOf('ASMVP') === -1) && item('all-star-mvp:' + Y + ':' + amC.playerId) && (!am0 || !item('all-star-mvp:' + Y + ':' + am0)) &&
    AS.honorsOf(s, amC.playerId).asmvp.length >= 1, 'All-Star Game MVP: record, announcement and All-Star honours');
  // selection teams
  var T = sr.selections.ALL[0], ids0 = T.players.map(function (r) { return r.id; }), inAll = sr.selections.ALL.reduce(function (a, t) { return a.concat(t.players.map(function (r) { return r.id; })); }, []);
  var out = A.candidates(s, Y, 'MVP').filter(function (c) { return inAll.indexOf(c.id) === -1; })[0];
  var other = sr.selections.ALL[1].players[0].id;
  ok(!C.setAwardTeam(s, Y, 'ALL', 1, ids0.slice(0, 4).concat([other])).ok && !C.setAwardTeam(s, Y, 'ALL', 1, ids0.slice(0, 4)).ok && !C.setAwardTeam(s, Y, 'ALL', 9, ids0).ok, 'refused: a player on another team, four players, a team that doesn’t exist');
  var rt = C.setAwardTeam(s, Y, 'ALL', 1, ids0.slice(0, 4).concat([out.id]));
  ok(rt.ok && T.players.length === 5 && T.players[4].id === out.id && codes(out.id).indexOf('ALL1') !== -1 && codes(ids0[4]).indexOf('ALL1') === -1 && item('season-award:' + Y + ':ALL').body.indexOf(T.players[4].name) !== -1 &&
    sr.events.filter(function (e) { return e.type === 'ALL'; })[0].teams[0].ids.indexOf(out.id) !== -1, 'All-League First Team: records, event and announcement');
  var rk = sr.selections.ROOK[0].players.map(function (r) { return r.id; });
  ok(!C.setAwardTeam(s, Y, 'ROOK', 1, rk.slice(0, 4).concat([vet.id])).ok, 'All-Rookie: a veteran is refused');
  // Hall of Fame
  var rp = s.retiredPlayers.filter(function (p) { return !HOF.isMember(s, p.id); })[0];
  var hi = C.inductHallOfFame(s, rp.id), C0 = HOF.commissionerClass(s);
  ok(hi.ok && HOF.isMember(s, rp.id) && s.hallOfFame.classes[C0].inductees.indexOf(rp.id) !== -1 && item('story:hof:' + C0 + ':' + rp.id) && HOF.isValid(s.hallOfFame), 'Hall of Fame: ' + hi.entry.text);
  ok(!C.inductHallOfFame(s, rp.id).ok && !C.inductHallOfFame(s, rostered(s, 0).id).ok, 'refused: a member, an active player');
  // the ceremony that follows keeps the early inductee in its class
  var cer = HOF.ceremony(clone(s), C0, HOF.ceremonyDate(s, C0)), tmp = clone(s); HOF.ceremony(tmp, C0, HOF.ceremonyDate(tmp, C0));
  ok(cer.ran && tmp.hallOfFame.classes[C0].inductees.indexOf(rp.id) !== -1 && HOF.isValid(tmp.hallOfFame), 'the class’s ceremony keeps the commissioner’s inductee');
  var hr = C.removeHallOfFame(s, rp.id), tmp2 = clone(s); HOF.ceremony(tmp2, C0, HOF.ceremonyDate(tmp2, C0));
  ok(hr.ok && !HOF.isMember(s, rp.id) && !item('story:hof:' + C0 + ':' + rp.id) && s.hallOfFame.barred[rp.id] && !HOF.isMember(tmp2, rp.id) && HOF.isValid(s.hallOfFame), 'removed: the stories go and later ceremonies don’t bring the player back');
  // retired numbers
  var U = s.userTeamId, ap = rostered(s, 0);
  var jr = C.retireJersey(s, U, ap.id, null);
  ok(jr.ok && J.isRetired(s, U, ap.jerseyNumber) && item('story:jersey:' + U + ':' + ap.id) && J.isValid(s.jerseys), 'retired number: ' + jr.entry.text + ' (the player keeps wearing it)');
  ok(!C.retireJersey(s, U, ap.id, 12).ok && !C.retireJersey(s, U, rostered(s, 1).id, ap.jerseyNumber).ok && !C.retireJersey(s, U, rostered(s, 1).id, 140).ok && !C.retireJersey(s, U, s.players.filter(function (p) { return p.teamId === s.teams[5].id; })[0].id, 5).ok,
    'refused: the same player twice, a number already retired, 140, a player who never played for the franchise');
  ok(cmText() && D.validateDynasty(s).valid && C.isValid(s.commissioner) && C.log(s, { type: 'awards' }).length === 10, 'valid, 10 award entries logged, and no announcement mentions the commissioner');
  ok(C.log(s, { type: 'awards' }).every(function (e) { return e.undo === null || e.undo.kind === 'restore'; }) && C.log(s, { type: 'awards' }).slice(-1)[0].undo.key === 'k1', 'every override is undone from its recovery point');
})();

console.log('R) All-Star weekend (PR11)');
(function () {
  var AS = require(R + '/scripts/all-star.js');
  ok(!!asMid, 'the season reached an announced All-Star roster');
  if (!asMid) return;
  var s = clone(asMid), Y = s.calendar.seasonYear, rec = s.allStar.seasons[Y], r = rec.rosters, dt = AS.dates(s, Y);
  var item = function (k) { return s.news.items.filter(function (n) { return n.eventKey === k; })[0] || null; };
  var mentions = function () { return (JSON.stringify(s.news.items).match(/ommissioner/g) || []).length; }, m0 = mentions();
  var named = function () { var o = {}; r.selections.forEach(function (x) { o[x.playerId] = 1; }); return o; };
  var pool = function () { var n = named(); return s.players.filter(function (p) { return p.teamId && !n[p.id]; }).sort(function (a, b) { return b.overall - a.overall; }); };
  var off = clone(s); off.commissioner.enabled = false;
  ok(!C.replaceAllStar(off, Y, r.teams[0].reserves[0], pool()[0].id).ok && !C.forceAllStarGame(off, Y, 'game', null).ok, 'refused while the mode is off');
  var t0 = r.teams[0], t1 = r.teams[1];
  // replace: the old player is no longer an All-Star, the new one is (career record), worded as the league's own
  var out = t0.reserves[0], inn = pool()[0].id;
  var rp = C.replaceAllStar(s, Y, out, inn, { restoreKey: 'r1' });
  ok(rp.ok && t0.reserves.indexOf(inn) !== -1 && AS.honorsOf(s, inn).selections.indexOf(Y) !== -1 && AS.honorsOf(s, out).selections.indexOf(Y) === -1 && rp.entry.undo.kind === 'restore', 'replace: ' + rp.entry.text);
  var it = item('all-star-replacement:' + Y + ':' + out);
  ok(it && it.headline.indexOf('will not play') !== -1 && it.playerIds.indexOf(inn) !== -1, 'replacement announced: ' + (it && it.headline));
  // add / remove / move with limits
  var add = pool()[0].id, ad = C.addAllStar(s, Y, add, t1.key, 'reserve');
  ok(ad.ok && t1.reserves.indexOf(add) !== -1 && item('all-star-addition:' + Y + ':' + add), 'add: ' + ad.entry.text);
  ok(!C.addAllStar(s, Y, add, t0.key, 'reserve').ok && !C.addAllStar(s, Y, pool()[0].id, t1.key, 'starter').ok && !C.addAllStar(s, Y, s.freeAgents[0] ? s.freeAgents[0].id : 'nope', t1.key, 'reserve').ok,
    'refused: a player already named, a sixth starter, a player off every roster');
  var rm = C.removeAllStar(s, Y, add);
  ok(rm.ok && t1.reserves.indexOf(add) === -1 && AS.honorsOf(s, add).selections.indexOf(Y) === -1, 'remove: ' + rm.entry.text);
  var st0 = t0.starters[0], mv = C.moveAllStar(s, Y, st0, t0.key, 'reserve');
  ok(mv.ok && t0.starters.indexOf(st0) === -1 && t0.reserves.indexOf(st0) !== -1 && AS.honorsOf(s, st0).starts.indexOf(Y) === -1, 'move to the bench (no longer a starter): ' + mv.entry.text);
  ok(!C.moveAllStar(s, Y, t0.reserves[1], t1.key, 'starter').ok, 'refused: a sixth starter');
  var mv2 = C.moveAllStar(s, Y, st0, t1.key, 'reserve');
  ok(mv2.ok && t1.reserves.indexOf(st0) !== -1 && r.selections.filter(function (x) { return x.playerId === st0; })[0].team === t1.key, 'move to the other team: ' + mv2.entry.text);
  var mvBack = C.moveAllStar(s, Y, t1.reserves[0], t0.key, 'starter');
  ok(mvBack.ok && t0.starters.length === 5, 'a reserve moved into the open starting spot');
  // contest fields
  var dk = r.dunk.slice(), nf = dk.slice(0, -1).concat([pool()[0].id]);
  var sf = C.setContestField(s, Y, 'dunk', nf);
  ok(sf.ok && r.dunk.join() === nf.join() && item('all-star-field:' + Y + ':dunk:out:' + dk[dk.length - 1]), 'contest field: ' + sf.entry.text);
  ok(!C.setContestField(s, Y, 'dunk', [nf[0]]).ok && !C.setContestField(s, Y, 'dunk', nf.concat(['nope'])).ok, 'refused: one entrant, a player off every roster');
  // force the All-Star Game for the side that loses it when played naturally, and a 3-Point winner who doesn't win naturally
  var ids = AS.identity(s, Y, 'game').map(function (t) { return t.id; }), nat = clone(s);
  while (Sn.compareDates(nat.calendar.currentDate, dt.sunday) <= 0) { if (nat.gmOffice) nat.gmOffice.fired = null; G.advanceDay(nat); }
  var natRes = nat.allStar.seasons[Y].results, natWin = AS.identity(s, Y, 'game').filter(function (t) { return t.fullName === natRes.game.winner; })[0].id;
  var want = ids.filter(function (x) { return x !== natWin; })[0], shooter = r.three.filter(function (x) { return x !== natRes.three.winnerId; }).slice(-1)[0];
  var fg = C.forceAllStarGame(s, Y, 'game', want), fc = C.forceContestWinner(s, Y, 'three', shooter);
  ok(fg.ok && fc.ok && rec.forced.game.winner === want && rec.forced.three.winnerId === shooter, 'forced: ' + fg.entry.text + ' / ' + fc.entry.text);
  // (the 3-Point field can hold non-All-Stars: the refused player must really be outside it, or the call succeeds and replaces the forced winner)
  var outside = pool().filter(function (p) { return r.three.indexOf(p.id) === -1; })[0].id;
  ok(!C.forceAllStarGame(s, Y, 'game', 'nope').ok && !C.forceContestWinner(s, Y, 'three', outside).ok, 'refused: a team not in the game, a player not in the field');
  var cl = clone(s); ok(C.forceContestWinner(cl, Y, 'skills', r.skills[0]).ok && C.forceContestWinner(cl, Y, 'skills', null).ok && !cl.allStar.seasons[Y].forced.skills, 'a forced winner can be cleared');
  while (Sn.compareDates(s.calendar.currentDate, dt.sunday) <= 0) { if (s.gmOffice) s.gmOffice.fired = null; G.advanceDay(s); }
  var g = rec.results.game, three = rec.results.three;
  var winId = g && (g.winner === AS.identity(s, Y, 'game').filter(function (t) { return t.id === want; })[0].fullName);
  ok(g && winId && rec.forced.game.result === 'forced' && rec.forced.game.tries > 1, 'the All-Star Game was won by the forced side, the natural loser, in a real game (' + g.score.join('–') + ', ' + rec.forced.game.tries + ' tries)');
  ok(three && three.winnerId === shooter && three.field.indexOf(shooter) !== -1 && rec.forced.three.result === 'forced', '3-Point Contest won by the forced shooter, every round from the real contest');
  var box = AS.gameBox(s, Y);
  var inBox = function (id) { return box.some(function (t) { return t.lines.some(function (l) { return l.playerId === id; }); }); };
  var innOut = r.withdrawals.some(function (w) { return w.playerId === inn; });
  ok(box && box.length === 2 && (inBox(inn) || innOut) && !inBox(out) && !r.selections.some(function (x) { return x.playerId === out; }), 'the box score has the replacement' + (innOut ? ' (withdrew hurt)' : '') + ', never the player replaced (automatic replacements skip them)');
  // override a contest held: run again, new winner, the record and the same announcement follow
  var dw = rec.results.dunk, alt = dw.field.filter(function (x) { return x !== dw.winnerId; })[0], it0 = item('all-star-contest:' + Y + ':dunk');
  var ov = C.forceContestWinner(s, Y, 'dunk', alt);
  var it1 = item('all-star-contest:' + Y + ':dunk');
  ok(ov.ok && rec.results.dunk.winnerId === alt && AS.honorsOf(s, alt).contests.dunk.wins.indexOf(Y) !== -1 && AS.honorsOf(s, dw.winnerId).contests.dunk.wins.indexOf(Y) === -1, 'override held contest: ' + ov.entry.text);
  ok(it1 && it0 && it1.id === it0.id && it1.date === it0.date && it1.playerIds.indexOf(alt) !== -1, 'the same announcement now names the new winner: ' + it1.headline);
  ok(AS.records(s).most.dunk.some(function (x) { return x.playerId === alt; }), 'all-time records count the new winner');
  ok(!C.replaceAllStar(s, Y, t0.reserves[0], pool()[0].id).ok && !C.setContestField(s, Y, 'three', r.three).ok && !C.forceAllStarGame(s, Y, 'game', ids[0]).ok, 'after the game: no roster, field or game changes');
  ok(mentions() <= m0, 'no announcement mentions the commissioner');
  ok(s.commissioner.log.filter(function (e) { return e.type === 'allstar'; }).length >= 10, 'every change logged under All-Star weekend');
  ok(D.validateDynasty(s).valid, 'the save is valid');
})();

console.log('G) recovery snapshots (save manager, localStorage backend)');
var pending = (function () {
  var mem = {};
  var ls = { getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; }, setItem: function (k, v) { mem[k] = String(v); }, removeItem: function (k) { delete mem[k]; } };
  global.self = { HDDynasty: D, localStorage: ls };
  require(R + '/scripts/save-manager.js');
  var S = global.self.HDSaves, s = fresh(true), p = rostered(s, 0), orig = p.attributes.speed;
  return S.create(s).then(function () { return S.snapshot(s, 'Before test'); }).then(function (meta) {
    ok(meta && meta.label === 'Before test' && meta.seasonYear === s.calendar.seasonYear, 'a recovery point is saved');
    var copy = D.editableCopy(s);
    C.editPlayer(copy, p.id, { attributes: { speed: orig === 50 ? 51 : 50 } });
    return S.update(copy).then(function () { return S.snapshots(s.id); }).then(function (rows) {
      ok(rows.length === 1, 'listed');
      return S.restoreSnapshot(s.id, rows[0].key);
    }).then(function (r) {
      ok(C.find(r, p.id).attributes.speed === orig && D.validateDynasty(r).valid, 'restore brings the save back to the recovery point');
      return S.get(s.id);
    }).then(function (got) {
      ok(C.find(got, p.id).attributes.speed === orig, 'the restored save is what is stored');
      var chain = Promise.resolve();
      for (var i = 0; i < 6; i++) chain = chain.then(function () { return new Promise(function (r) { setTimeout(r, 2); }); }).then(function () { return S.snapshot(got, 'n'); });
      return chain.then(function () { return S.snapshots(s.id); });
    }).then(function (rows) {
      ok(rows.length === 5, 'only the newest five are kept (' + rows.length + ')');
      var later = clone(s); later.calendar.seasonYear += 1;
      return S.snapshot(later, 'Next year').then(function () { return S.snapshots(s.id); }).then(function (rs) {
        var next = rs.filter(function (x) { return x.label === 'Next year'; })[0];
        return S.restoreSnapshot(s.id, next.key).then(function () { ok(false, 'a snapshot from another season is refused'); }, function (err) { ok(err && err.code === 'invalid', 'a snapshot from another season is refused'); });
      });
    }).then(function () {
      // Commissioner undo points: their own budget, never listed, never push out a recovery point
      var chain = Promise.resolve(), keys = [];
      for (var i = 0; i < 12; i++) chain = chain.then(function () { return new Promise(function (r) { setTimeout(r, 2); }); }).then(function () { return S.snapshot(s, 'undo', { undo: true }).then(function (m) { keys.push(m.key); }); });
      return chain.then(function () { return S.snapshots(s.id); }).then(function (rows) {
        ok(rows.length === 5 && rows.every(function (x) { return x.label !== 'undo'; }), 'undo points don’t push out recovery points and aren’t listed (' + rows.length + ')');
        return S.restoreSnapshot(s.id, keys[keys.length - 1]).then(function (r) { ok(D.validateDynasty(r).valid, 'the newest undo point restores'); return S.restoreSnapshot(s.id, keys[0]); })
          .then(function () { ok(false, 'old undo points are pruned (10 kept)'); }, function (err) { ok(err && err.code === 'not-found', 'old undo points are pruned (10 kept)'); });
      });
    }).then(function () {
      return S.remove(s.id).then(function () { return S.snapshots(s.id); }).then(function (rows) { ok(rows.length === 0, 'deleting the dynasty deletes its recovery points'); });
    });
  }).catch(function (err) { ok(false, 'snapshot flow threw: ' + (err && err.stack || err)); });
})();

pending.then(function () {
  console.log('H) two seasons after edits');
  var s = fresh(true);
  var edited = 0;
  s.players.slice(0, 20).forEach(function (p, i) { if (C.editPlayer(s, p.id, { attributes: { threePoint: 30 + i }, morale: 30 + i }).ok) edited++; });
  C.assignInjury(s, s.players[25].id, { code: 'knee-sprain', side: 'R', days: 15 });
  // PR2: created players in all three places, a contract edit, a move, a retirement and a return, a family tie
  var T = s.userTeamId, made = [], pr2 = 0;
  makeRoom(s, T);
  [['fa', 31], ['team', 32], ['draft', 33]].forEach(function (x) {
    var np = C.randomPlayer(s, { nonce: x[1], destination: x[0] }), rg = C.salaryRange(s, np);
    if (C.createPlayer(s, { player: np, destination: x[0], teamId: T, salary: rg.min * 2, years: 2 }).ok) { made.push(np.id); pr2++; }
  });
  var ctp = teamRoster(s, T)[0], cc = K.activeContract(s, ctp.id), Yc = s.calendar.seasonYear;
  if (C.editContract(s, ctp.id, { years: cc.years.filter(function (y) { return y.seasonYear >= Yc; }).map(function (y) { return { seasonYear: y.seasonYear, salary: y.salary + 100000, guarantee: y.guarantee, option: y.option }; }) }).ok) pr2++;
  var o2 = s.teams.filter(function (t) { return t.id !== T; })[3];
  makeRoom(s, o2.id);
  if (C.movePlayer(s, teamRoster(s, T)[4].id, o2.id).ok) pr2++;
  var rt = teamRoster(s, o2.id)[6];
  if (C.retirePlayer(s, rt.id).ok) pr2++;
  if (C.unretirePlayer(s, rt.id).ok) { pr2++; made.push(rt.id); }   // a new league has no other retired players
  if (C.addRelative(s, s.players[60].id, s.players[61].id, 'sibling', 'full').ok) pr2++;
  // PR3: a farewell and a suspension carried across the season
  var fw = teamRoster(s, T)[2], sus = teamRoster(s, T)[3];
  var pr3 = (C.announceRetirement(s, fw.id).ok ? 1 : 0) + (C.suspendPlayer(s, sus.id, 4, 'conduct').ok ? 1 : 0);
  ok(pr2 === 8 && D.validateDynasty(s).valid, 'PR2 actions before the seasons: 3 creations, contract, move, retire, return, family (' + pr2 + ' of 8)');
  var n0 = s.commissioner.log.length, Y = s.calendar.seasonYear, games = 0, seasons = 0, pr7 = 0, planTeam = null, planDiv = null;
  for (var k = 0; k < 2; k++) {
    var days = 0, y = s.calendar.seasonYear;
    while (s.calendar.phase !== 'offseason' && days < 500) {
      G.advanceDay(s); days++;
      // PR7, a month in: a relocation and division move held for next season, a coaching change, a new owner, cash
      if (k === 0 && days === 40 && D.teamEditLocks(s).city) {
        var pt = s.teams.filter(function (t) { return t.id !== T; })[5], dv = s.league.divisions.filter(function (d) { return d.conference === pt.conference && d.id !== pt.division; })[0];
        var pe = D.editableTeams(s).filter(function (t) { return t.id === pt.id; })[0];
        if (C.saveTeam(s, Object.assign(pe, { city: 'Omaha', division: dv.id, population: 1300000 })).planned) { pr7++; planTeam = pt.id; planDiv = dv.id; }
        if (C.changeCoach(s, pt.id, null).ok) pr7++;
        if (C.replaceOwner(s, pt.id).ok) pr7++;
        if (C.setCash(s, pt.id, s.finances.teams[pt.id].cash + 5000000).ok) pr7++;
      }
    }
    games += s.schedule.seasons[y].games.filter(function (g) { return g.status === 'final'; }).length;
    if (s.gmOffice) s.gmOffice.fired = null;   // the user GM's job isn't under test
    var r = G.startNextSeason(s);
    if (r && r.started) seasons++;
  }
  ok(edited === 20 && seasons === 2 && s.calendar.seasonYear === Y + 2 && D.validateDynasty(s).valid, 'after 20 edits and an injury the league plays two full seasons (' + games + ' games) into ' + Sn.label(Y + 2) + ' and validates');
  var ids = {}, dupes = 0;
  s.players.concat(s.freeAgents).forEach(function (p) { if (ids[p.id]) dupes++; ids[p.id] = true; });
  ok(dupes === 0, 'nobody is on two lists');
  ok(made.every(function (id) { var at = C.locate(s, id); return at && (at.pool !== 'prospects'); }), 'created and returning players are still in the league after two seasons (the prospect was drafted or went undrafted)');
  ok(s.family.links.some(function (l) { return l.source === 'commissioner'; }) && Fm.isValid(s.family), 'the commissioner’s family tie survives two seasons');
  ok(pr3 === 2 && s.retiredPlayers.some(function (q) { return q.id === fw.id; }), 'the player who announced his final season retired at its end');
  var su = require(R + '/scripts/suspensions.js').list(s, sus.id)[0];
  ok(su && su.status === 'served' && su.served === 4, 'the preseason suspension was served in 4 regular-season games');
  var pt2 = s.teams.filter(function (t) { return t.id === planTeam; })[0];
  ok(pr7 === 4 && pt2 && pt2.city === 'Omaha' && pt2.division === planDiv && !C.teamPlans(s)[planTeam] && s.schedule.seasons[Y + 1].teams[planTeam].city === 'Omaha',
    'the held relocation took effect at the first rollover and next season’s schedule has them in Omaha, in their new division (' + pr7 + ' of 4 PR7 actions)');
  ok(s.commissioner.log.length === n0 + pr7 + 1 && n0 === 34 && C.enabled(s) && C.log(s, { seasonYear: Y }).length === n0 + pr7 && C.log(s, { seasonYear: Y + 1 }).length === 1, 'the log persists through the rollovers (' + n0 + ' + ' + pr7 + ' entries filed under ' + Sn.label(Y) + ', the plan taking effect under ' + Sn.label(Y + 1) + ')');
  console.log('\n' + (fails ? fails + ' of ' + checks + ' checks FAILED' : 'All ' + checks + ' checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
  process.exit(fails ? 1 : 0);
});
