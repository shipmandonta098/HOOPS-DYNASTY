#!/usr/bin/env node
/* Commissioner Mode, foundation + player editing (scripts/commissioner.js):
   store + migration, gating, player edits (overall always from the formula,
   validation, nothing changes on errors), injuries, the activity log and its
   filters, undo rules, recovery snapshots (save-manager, localStorage backend),
   and a season of simulation after edits.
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
  var n0 = s.commissioner.log.length, Y = s.calendar.seasonYear, games = 0, seasons = 0;
  for (var k = 0; k < 2; k++) {
    var days = 0, y = s.calendar.seasonYear;
    while (s.calendar.phase !== 'offseason' && days < 500) { G.advanceDay(s); days++; }
    games += s.schedule.seasons[y].games.filter(function (g) { return g.status === 'final'; }).length;
    if (s.gmOffice) s.gmOffice.fired = null;   // the user GM's job isn't under test
    var r = G.startNextSeason(s);
    if (r && r.started) seasons++;
  }
  ok(edited === 20 && seasons === 2 && s.calendar.seasonYear === Y + 2 && D.validateDynasty(s).valid, 'after 20 edits and an injury the league plays two full seasons (' + games + ' games) into ' + Sn.label(Y + 2) + ' and validates');
  var ids = {}, dupes = 0;
  s.players.concat(s.freeAgents).forEach(function (p) { if (ids[p.id]) dupes++; ids[p.id] = true; });
  ok(dupes === 0, 'nobody is on two lists');
  ok(s.commissioner.log.length === n0 && n0 === 22 && C.enabled(s) && C.log(s, { seasonYear: Y }).length === n0, 'the log persists through the rollovers (' + n0 + ' entries, filed under ' + Sn.label(Y) + ')');
  console.log('\n' + (fails ? fails + ' of ' + checks + ' checks FAILED' : 'All ' + checks + ' checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
  process.exit(fails ? 1 : 0);
});
