#!/usr/bin/env node
/* Validates HDDraft (scripts/draft.js) end to end, with the real league:
     A class generation: size scaled to the league, permanent unique ids, never regenerated, full
       identities (domestic and international, college or club), rookies with no stats, not on rosters
     B talent distribution (many classes): most prospects below starter level, rare day-one players,
       rare elite ceilings, class strength varies, no guaranteed superstar
     C Big Board: ranked by evaluation (not OVR alone), unique ranks, NEW at reveal then steady,
       independent of pick ownership, unchanged when nothing changes
     D mock draft: both rounds, no duplicates, no roster change, cached (no churn), follows a pick trade
     E draft order: projected during the season, pick ids from the pick book, no duplicate assets
     F availability: locked in the season / playoffs / before the lottery / before draft night
     G lottery: odds tables, held once on its date, can't be skipped, official order afterwards
     H official draft: CPU picks (board + needs + noise, surprises), the user's turn is protected,
       user pick, unique selections, picks marked used, rookie contracts, transactions, news
     I results: undrafted prospects in the free-agent pool, history (draft-day facts kept apart)
     J rollover: an unheld draft is held automatically, rookies stay rookies, CPU rosters at the
       maximum, next class revealed, pick horizon moves on
     K save / load: JSON round trip, validateDynasty, migration from schema 36 (and a save already
       past draft night), determinism
   Usage: node tools/validate-draft.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var fakeUUID = function () { return 'draft-check-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: fakeUUID }, configurable: true, writable: true }); } catch (e) { /* keep the real one */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var DR = require('../scripts/draft.js');
var T = require('../scripts/trades.js');
var K = require('../scripts/contracts.js');
var PR = require('../scripts/player-ratings.js');
var Sn = require('../scripts/season.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function roster(s, tid) { return s.players.filter(function (p) { return p.teamId === tid; }); }
function rosterSig(s) { return s.players.map(function (p) { return p.id + ':' + p.teamId; }).sort().join(','); }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'Draft League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var Y = base.calendar.seasonYear, DY = Y + 1, user = base.userTeamId, N = base.teams.length;
console.log('League (seed ' + SEED + ') on ' + base.calendar.currentDate + ', draft ' + DY);

console.log('A) class generation');
(function () {
  var s = clone(base), y = DR.yearRec(s), pros = DR.prospects(s);
  ok(y && y.status === 'scheduled' && pros.length === DR.classSize(s) && pros.length >= N * 2 + 10, 'class of ' + pros.length + ' for ' + N + ' teams × 2 rounds');
  var ids = pros.map(function (p) { return p.id; });
  ok(new Set(ids).size === ids.length && ids.every(function (id) { return /^pl-dr\d+-\d{3}/.test(id); }), 'permanent unique ids');
  var league = {}; s.players.concat(s.freeAgents).forEach(function (p) { league[p.id] = 1; });
  ok(!ids.some(function (id) { return league[id]; }), 'prospects are not on rosters or in free agency');
  ok(pros.every(function (p) { return p.firstName && p.lastName && p.nationality && p.birthDate && p.weightLb && p.heightIn && p.portrait && p.attributes && p.tendencies && p.pathway && p.experience === 0 && p.prospect.year === DY; }),
    'full identities: name, nationality, birth date, size, portrait, attributes, tendencies, pathway; experience 0');
  var intl = pros.filter(function (p) { return p.nationality !== 'US'; }).length, coll = pros.filter(function (p) { return p.college; }).length;
  ok(intl >= 5 && intl < pros.length * 0.6 && coll > pros.length * 0.3, 'domestic and international (' + intl + ' international, ' + coll + ' from college)');
  ok(pros.every(function (p) { return p.overall === PR.overallFromAttributes(p.attributes, p.position, p.gender); }), 'overall computed from attributes');
  var again = clone(s); DR.ensure(again); DR.ensure(again);
  ok(JSON.stringify(again.draft) === JSON.stringify(s.draft), 'ensure() never regenerates the class');
  ok(!s.careerStats || !Object.keys(s.careerStats.players || {}).some(function (id) { return ids.indexOf(id) !== -1; }), 'no stats invented for prospects');
})();

console.log('B) talent distribution (200 classes of 90)');
(function () {
  var cls = [], NC = 200;
  for (var i = 0; i < NC; i++) cls.push(PR.generateDraftClass('dist-' + SEED + '-' + i, { size: 90 }));
  var all = [].concat.apply([], cls), starters = 75;
  var below = all.filter(function (p) { return p.overall < starters; }).length / all.length;
  var ready = cls.map(function (c) { return c.filter(function (p) { return p.overall >= starters; }).length; });
  var elite = cls.map(function (c) { return c.filter(function (p) { return p.potential >= 95; }).length; });
  var tops = cls.map(function (c) { return Math.max.apply(null, c.map(function (p) { return p.overall; })); });
  var means = cls.map(function (c) { return c.reduce(function (s, p) { return s + p.overall; }, 0) / c.length; });
  function avg(a) { return a.reduce(function (s, x) { return s + x; }, 0) / a.length; }
  ok(below >= 0.97, (below * 100).toFixed(1) + '% of prospects enter below starter level (' + starters + ' OVR)');
  ok(avg(ready) <= 1.5, 'starter-level rookies are uncommon: ' + avg(ready).toFixed(2) + ' per class');
  ok(elite.filter(function (x) { return !x; }).length / NC >= 0.5 && avg(elite) <= 0.6, '95+ ceilings are rare: ' + avg(elite).toFixed(2) + ' per class, ' + Math.round(100 * elite.filter(function (x) { return !x; }).length / NC) + '% of classes have none');
  ok(Math.max.apply(null, means) - Math.min.apply(null, means) >= 3, 'class strength varies (mean OVR ' + Math.min.apply(null, means).toFixed(1) + '–' + Math.max.apply(null, means).toFixed(1) + ')');
  ok(Math.min.apply(null, tops) < 72, 'some classes have no day-one player (weakest top prospect ' + Math.min.apply(null, tops) + ')');
  var raw = all.filter(function (p) { return p.age <= 19 && p.potential - p.overall >= 18; }).length, polished = all.filter(function (p) { return p.age >= 22 && p.potential - p.overall <= 6; }).length;
  ok(raw > 0 && polished > 0, 'raw high-upside (' + raw + ') and polished low-ceiling (' + polished + ') prospects both exist');
})();

console.log('C) Big Board');
(function () {
  var s = clone(base), b = DR.board(s);
  ok(b.length === DR.prospects(s).length && b.every(function (r, i) { return r.rank === i + 1; }), 'unique ranks 1..' + b.length);
  ok(b.every(function (r, i) { return !i || b[i - 1].score >= r.score; }), 'ranked by evaluation score');
  var byOvr = b.slice().sort(function (x, y) { return y.player.overall - x.player.overall; });
  ok(byOvr.slice(0, 10).map(function (r) { return r.id; }).join() !== b.slice(0, 10).map(function (r) { return r.id; }).join(), 'not by OVR alone (potential, age, size, athleticism and versatility count)');
  ok(b.every(function (r) { return r.move === 'new'; }), 'NEW at reveal');
  var before = JSON.stringify(s.draft.years[DY].board.rows);
  var pk = T.pickById(s, T.pickId(DY, 1, s.teams[5].id)); pk.ownerId = s.teams[9].id;
  DR.refreshBoard(s, DY);
  ok(JSON.stringify(s.draft.years[DY].board.rows) === before, 'independent of pick ownership; unchanged when evaluations don’t change');
  var later = Sn.addDays(s.draft.years[DY].revealed, DR.CONFIG.newDays + 1);
  DR.process(s, later);
  ok(DR.board(s).every(function (r) { return r.move === 'same'; }), 'NEW clears after ' + DR.CONFIG.newDays + ' days; steady (dash) without changes');
  var top = DR.board(s)[5].player; top.potential = 99; DR.refreshBoard(s, DY);
  var moved = DR.board(s).filter(function (r) { return r.id === top.id; })[0];
  ok(moved.move === 'up' && moved.delta > 0, 'a real evaluation change moves the prospect (up ' + moved.delta + ')');
})();

console.log('D) mock draft');
(function () {
  var s = clone(base), before = rosterSig(s), m = DR.mock(s);
  ok(m.picks.length === N * 2, 'both rounds: ' + m.picks.length + ' picks');
  ok(new Set(m.picks.map(function (x) { return x.playerId; })).size === m.picks.length, 'no prospect projected twice');
  ok(rosterSig(s) === before && DR.prospects(s).length === DR.classSize(s), 'no roster change, nobody drafted');
  ok(m.picks.every(function (x) { return x.fit && x.fit.length > 5; }), 'every pick has a fit explanation');
  var m2 = DR.mock(s);
  ok(m2.changed === false && m2.sig === m.sig, 'unchanged inputs: cached, no churn');
  var first = m.picks[0], other = s.teams.filter(function (t) { return t.id !== first.teamId; })[3].id;
  T.pickById(s, first.pickId).ownerId = other;
  var m3 = DR.mock(s);
  ok(m3.changed && m3.picks[0].teamId === other, 'a traded pick: the new owner makes the projected pick');
})();

console.log('E) draft order (projected)');
var mid = clone(base);
G.advanceTo(mid, Y + '-12-15');
(function () {
  var s = mid, o = DR.order(s);
  ok(o.mode === 'projected' && o.rows.length === N * 2, 'projected during the season (' + o.rows.length + ' picks)');
  ok(new Set(o.rows.map(function (r) { return r.pickId; })).size === o.rows.length && o.rows.every(function (r) { return T.pickById(s, r.pickId); }), 'every slot is a pick-book pick, none twice');
  var r1 = o.rows.filter(function (r) { return r.round === 1; }), lot = r1.filter(function (r) { return r.lottery; });
  ok(lot.length > 0 && r1.slice(0, lot.length).every(function (r) { return r.lottery; }), 'lottery teams first (' + lot.length + ')');
  var sum1 = lot.reduce(function (a, r) { return a + r.odds[0]; }, 0);
  ok(Math.abs(sum1 - 1) < 1e-6, 'No. 1 odds sum to 100%');
  ok(o.rows.every(function (r) { return r.protection === 'Unprotected'; }), 'protections from the pick book (Unprotected)');
})();

console.log('F) availability');
(function () {
  var s = clone(mid), st = DR.status(s);
  ok(!st.canStart && st.key === 'season' && /regular season/.test(st.message), 'locked in the season: ' + st.message);
  ok(!DR.start(s).ok && DR.yearRec(s).status === 'scheduled', 'start refused');
  ok(DR.select(s, DR.prospects(s)[0].id, { user: true }).reason === 'not-in-progress', 'no selection outside the draft');
  ok(DR.lotteryStatus(s).key === 'upcoming' && !DR.runLottery(s).ran, 'the lottery can’t be held early');
})();

console.log('   (simulating to the lottery…)');
var ly = clone(mid);
G.advanceTo(ly, DR.lotteryDate(DY));
console.log('G) lottery');
(function () {
  var s = ly, st = DR.lotteryStatus(s);
  ok(s.calendar.phase === 'playoffs' && st.key === 'awaiting', 'lottery day: ' + st.label);
  ok(DR.status(s).key === 'lottery' && !DR.status(s).canStart, 'draft locked: ' + DR.status(s).message);
  var w = DR.lotteryWeights(14), tab = DR.lotteryOdds(w, 4);
  ok([0, 1, 2, 3].every(function (k) { return Math.abs(tab.reduce(function (a, r) { return a + r[k]; }, 0) - 1) < 1e-9; }) && Math.abs(tab[0][0] - 0.14) < 1e-9, '14-team odds: 14% at No. 1, each pick sums to 100%');
  var a = clone(s); G.advanceDay(a);
  var L = DR.yearRec(a).lottery;
  ok(L && L.date === DR.lotteryDate(DY) && L.drawn.length === Math.min(4, L.teams.length), 'held at the end of lottery day (' + L.drawn.length + ' drawn)');
  ok(new Set(L.order).size === L.teams.length && L.order.slice(L.drawn.length).every(function (id, i, arr) { return !i || L.teams.indexOf(arr[i - 1]) < L.teams.indexOf(id); }), 'the rest keep their record order');
  ok(!DR.runLottery(a, { force: true }).ran, 'held once');
  var o = DR.order(a);
  ok(o.mode === 'official' && o.rows[0].originalTeamId === L.order[0], 'official order after the lottery');
  var news = a.news.items.filter(function (n) { return n.eventKey.indexOf('story:draft-lottery:') === 0; });
  ok(news.length === 1, 'lottery story: ' + (news[0] && news[0].headline));
  var b2 = clone(s); G.advanceDay(b2);
  ok(JSON.stringify(DR.yearRec(b2).lottery) === JSON.stringify(L), 'deterministic draw');
  var pk = T.pickById(a, o.rows[2].pickId);
  ok(T.projection(a, pk).text === 'Pick 3 (official)', 'trades value / show a current pick at its official slot');
  ly = a;
})();

console.log('   (simulating to draft night…)');
var night = clone(ly);
G.advanceTo(night, DR.draftDate(DY));
console.log('H) official draft');
var done;
(function () {
  var s = clone(night);
  ok(s.calendar.phase === 'offseason' && DR.status(s).canStart, 'draft night after the Finals: ' + DR.status(s).message);
  var mineBefore = DR.upcomingFor(s, user).length;
  ok(DR.start(s).ok && DR.yearRec(s).status === 'in-progress', 'started by hand');
  ok(!DR.start(s).ok, 'started once');
  var guard = 0;
  while (DR.current(s) && !DR.current(s).user && guard++ < 200) DR.simNext(s);
  var cur = DR.current(s);
  ok(cur && cur.user, 'Simulate Until My Pick stops at the user (pick ' + (cur && cur.overall) + ')');
  ok(DR.simNext(s).stopped === 'user' && DR.current(s).overall === cur.overall, 'the CPU never picks for the user');
  var taken = DR.yearRec(s).selections[0];
  ok(!taken || DR.select(s, taken.playerId, { user: true }).reason === 'unavailable', 'a drafted prospect is unavailable');
  var choice = DR.available(s)[0].id;
  var r = DR.select(s, choice, { user: true });
  ok(r.ok && r.selection.teamId === user, 'user selection: ' + r.selection.name + ' (' + r.selection.overall + ')');
  var p = s.players.filter(function (x) { return x.id === choice; })[0];
  var c = K.activeContract(s, choice);
  ok(p && p.teamId === user && !p.prospect && p.draft.year === DY && p.draft.overall === cur.overall, 'joins the roster with his draft record');
  ok(c && (cur.round === 1 ? c.type === 'rookie-scale' && c.years.length === 4 && c.years[2].option === 'team' : c.type === 'minimum' && c.years[1].guarantee === 'none') && c.startSeason === DY, 'rookie contract by round (' + c.type + ')');
  DR.simRemaining(s, { includeUser: true });
  var y = DR.yearRec(s);
  ok(y.status === 'complete' && y.selections.length === y.order.length, 'complete: ' + y.selections.length + ' picks');
  ok(new Set(y.selections.map(function (x) { return x.playerId; })).size === y.selections.length, 'no prospect drafted twice');
  ok(y.order.every(function (id) { return T.pickById(s, id).status === 'used'; }), 'every pick marked used in the pick book');
  ok(y.selections.every(function (x) { return x.teamId === T.pickById(s, x.pickId).ownerId; }), 'each pick used by its owner');
  var ranks = y.selections.slice(0, 15).map(function (x) { return x.rank; });
  ok(ranks.some(function (rk, i) { return rk !== i + 1; }) && ranks.slice(0, 5).every(function (rk) { return rk <= 25; }), 'CPU picks follow the board with surprises (' + ranks.join(',') + ')');
  var tx = s.transactions.items.filter(function (t) { return t.type === 'drafted' && t.meta && t.meta.year === DY; });
  ok(tx.length === y.selections.length, 'one drafted transaction per pick');
  var stories = s.news.items.filter(function (n) { return /story:draft-(pick|done):/.test(n.eventKey); });
  ok(stories.some(function (n) { return /first overall/.test(n.headline); }) && stories.some(function (n) { return /draft is complete/.test(n.headline); }), 'news: No. 1 pick and recap');
  ok(!s.news.items.some(function (n) { return /^story:tx:draft-signing:/.test(n.eventKey); }), 'no duplicate signing stories for rookies');
  var a = clone(night), b2 = clone(night);
  DR.start(a); DR.simRemaining(a, { includeUser: true }); DR.start(b2); DR.simRemaining(b2, { includeUser: true });
  ok(JSON.stringify(DR.yearRec(a).selections) === JSON.stringify(DR.yearRec(b2).selections), 'deterministic');
  done = s;
})();

console.log('I) results and history');
(function () {
  var s = done, y = DR.yearRec(s), und = s.freeAgents.filter(function (p) { return p.draft && p.draft.undrafted && p.draft.year === DY; });
  ok(und.length === y.undrafted.length && und.length === DR.classSize(s) - y.selections.length && und.every(function (p) { return p.fa && p.fa.source === 'undrafted' && !p.prospect; }), und.length + ' undrafted prospects in the free-agent pool');
  var was = {}; DR.prospects(night).forEach(function (p) { was[p.id] = p; });
  ok(und.every(function (p) { return was[p.id] && was[p.id].overall === p.overall && was[p.id].potential === p.potential; }), 'pool entries keep their own ratings (no initial-pool caps); lowest ' + Math.min.apply(null, und.map(function (p) { return p.overall; })) + ' OVR');
  ok(DR.prospects(s).length === 0, 'the class is cleared');
  var h = DR.history(s, DY);
  ok(h.league && h.rows.length === y.selections.length && h.rows.every(function (r, i) { return r.overall === i + 1 && r.ovrAtDraft != null && r.potAtDraft != null; }), 'history: every pick with draft-day OVR / POT');
  var p = s.players.filter(function (x) { return x.id === h.rows[0].playerId; })[0];
  p.overall += 5;
  var h2 = DR.history(s, DY);
  ok(h2.rows[0].ovrAtDraft === h.rows[0].ovrAtDraft && h2.rows[0].current.overall === p.overall, 'draft-day ratings stay; current ratings shown apart');
  p.overall -= 5;
  ok(DR.historyYears(s)[0] === DY && DR.historyYears(s).length > 1, 'history years: this draft and earlier ones (' + DR.historyYears(s).slice(0, 3).join(', ') + '…)');
  var pre = DR.history(s, DY - 1);
  ok(!pre.league && pre.rows.every(function (r) { return r.ovrAtDraft == null; }), 'earlier drafts: no draft-day ratings invented');
  ok(D.validateDynasty(clone(s)).valid, 'save valid after the draft');
})();

console.log('J) rollover');
(function () {
  var s = clone(night), mine = DR.upcomingFor(s, user).length;
  var r = G.startNextSeason(s);
  var y = s.draft.years[DY];
  ok(r.started && r.draft && r.draft.ran && y.status === 'complete', 'an unheld draft is held at the rollover (' + y.selections.length + ' picks, your ' + mine + ' included)');
  ok(y.selections.every(function (x) { return x.date === DR.draftDate(DY); }), 'dated draft night');
  var rookies = s.players.filter(function (p) { return p.draft && p.draft.year === DY; });
  ok(rookies.length && rookies.every(function (p) { return p.experience === 0; }), 'draftees are rookies (experience 0)');
  var hist = s.rosterHistory[s.rosterHistory.length - 1];
  ok(!hist.players.some(function (p) { return p.draft && p.draft.year === DY && !p.draft.undrafted; }), 'not archived with last season’s rosters');
  ok(s.teams.filter(function (t) { return t.id !== user; }).every(function (t) { return roster(s, t.id).length <= s.league.rules.rosterSize; }), 'CPU rosters at or below the maximum');
  var ny = DR.yearRec(s);
  ok(ny && ny.year === DY + 1 && ny.status === 'scheduled' && DR.prospects(s).length === DR.classSize(s), 'next class revealed (' + (DY + 1) + ')');
  ok(T.nextDraft(s) === DY + 1 && !Object.keys(T.picks(s)).some(function (id) { var k = T.picks(s)[id]; return k.year === DY && k.status === 'active'; }), 'pick horizon moves on; no active pick left for the held draft');
  ok(D.validateDynasty(clone(s)).valid, 'save valid after the rollover');
  // advancing past draft night holds it too
  var a = clone(night); G.advanceDay(a);
  ok(DR.yearRec(a).status === 'complete' && DR.yearRec(a).selections[0].date === DR.draftDate(DY), 'advancing past draft night holds the draft (dated draft night)');
})();

console.log('K) save / load, migration');
(function () {
  var s = clone(done), r = JSON.parse(JSON.stringify(s));
  ok(D.validateDynasty(r).valid && DR.isValid(r) && JSON.stringify(r.draft) === JSON.stringify(s.draft), 'JSON round trip valid; draft data intact');
  var old = clone(base); delete old.draft; old.schemaVersion = 36;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && DR.yearRec(m).status === 'scheduled' && DR.prospects(m).length === DR.classSize(m), 'migration 36 → ' + D.SCHEMA_VERSION + ' reveals the class');
  ok(JSON.stringify(m.players) === JSON.stringify(old.players), 'existing players untouched');
  var late = clone(night); G.advanceDay(late);
  var late2 = clone(late); delete late2.draft; late2.schemaVersion = 36;
  var m2 = D.migrate(late2);
  ok(DR.yearRec(m2).status === 'skipped' && T.nextDraft(m2) === DY + 1, 'a save already past draft night: that draft wasn’t held (picks lapse as before)');
  var bad = clone(done); bad.draft.prospects.push(clone(bad.players[0])); bad.draft.prospects[bad.draft.prospects.length - 1].prospect = { year: DY + 1 };
  ok(!DR.isValid(bad), 'a player in two places is rejected');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
process.exit(fails ? 1 : 0);
