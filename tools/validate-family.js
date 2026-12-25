#!/usr/bin/env node
/* Player Life Events — basketball families (scripts/life-rules.js, scripts/family.js).
   A. rules: defaults, limits, two decimals, validateRules / changeRules, labels, timing
   B. generation over 40 draft classes per league (men's, women's and mixed; dual and single calendar
      years): every link is believable — parent 18+ at the birth (mothers ≤ 45, fathers ≤ 55), siblings
      within 8 years, children of one parent and full siblings born 300+ days apart or twins (same day),
      the family surname (women's forms where a tradition has them), the same nationality; no self links,
      duplicates or cycles; names stay unique; derived families list each person once
   C. ability is never inherited: assign() changes identity only (ratings, potential, position, height)
   D. rates: 0 creates nothing; the default 2% lands near its expectation; once per pass (no reroll),
      deterministic by seed, identical after save / load
   E. news: prospect, drafted (the same-franchise claim checked against the stored draft record),
      siblings as opponents (one story per pair), parent and child in one game, two generations in the
      Hall of Fame
   F. schema 67 → 68: defaults, legacy in-league sibling pairs become links, the save validates
   node tools/validate-family.js */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var Dr = require(R + '/scripts/draft.js');
var Fam = require(R + '/scripts/family.js');
var LR = require(R + '/scripts/life-rules.js');
var I = require(R + '/scripts/player-identity.js');
var S = require(R + '/scripts/season.js');
var HOF = require(R + '/scripts/hall-of-fame.js');

var checks = 0, fails = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function create(seed, rules) {
  return D.createDynasty({ leagueName: 'Family Check', gmName: 'Family Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed,
    rules: Object.assign({}, D.DEFAULT_RULES, rules || {}) }, F);
}
// Run `years` draft classes: each class then joins the retired archive (it has "played"), so later
// classes can be their siblings and, decades on, their children.
function decades(save, years) {
  var start = save.calendar.seasonYear;
  for (var k = 1; k <= years; k++) {
    save.draft.prospects.forEach(function (p) { delete p.prospect; p.experience = 1; p.retired = true; save.retiredPlayers.push(p); });
    save.draft.prospects = [];
    save.calendar.seasonYear = start + k;
    save.calendar.currentDate = S.isoDate(start + k, 11, 1);
    Dr.ensure(save);
  }
  return save;
}
function all(save) { return [].concat(save.players, save.freeAgents, save.draft.prospects, save.retiredPlayers || []); }
function byId(save) { var o = {}; all(save).forEach(function (p) { o[p.id] = p; }); return o; }
function yrs(a, b) { return (Date.parse(b.birthDate) - Date.parse(a.birthDate)) / (365.2425 * 864e5); }
function days(a, b) { return Math.abs(Date.parse(b.birthDate) - Date.parse(a.birthDate)) / 864e5; }

function invariants(save, tag) {
  var ids = byId(save), L = save.family.links, gen = L.filter(function (l) { return l.source === 'generated'; });
  var bad = [];
  function no(c, why, l) { if (!c && bad.length < 5) bad.push(why + ' ' + (l ? l.id : '')); }
  var pairs = {};
  L.forEach(function (l) {
    var A = ids[l.a], B = ids[l.b];
    no(A && B, 'missing person', l); if (!A || !B) return;
    no(l.a !== l.b, 'self link', l);
    var key = [l.a, l.b].sort().join('|'); no(!pairs[key], 'duplicate pair', l); pairs[key] = true;
    if (l.source !== 'generated') return;
    no(A.nationality === B.nationality, 'nationality differs', l);
    no(Fam.surnameFor(A.nameOrigin, A.lastName, A.gender, B.gender) === B.lastName, 'surname', l);
    if (l.type === 'parent') {
      var g = yrs(A, B);
      no(g >= 18 && g <= (A.gender === 'F' ? 45 : 55), 'parent age ' + g.toFixed(1), l);
    } else {
      no(l.a < l.b, 'sibling order', l);
      no(Math.abs(yrs(A, B)) <= 8, 'sibling gap', l);
      if (l.kind === 'twin') no(A.birthDate === B.birthDate, 'twin birth', l);
      else if (l.kind === 'full') no(days(A, B) >= 300 || A.birthDate === B.birthDate, 'full sibling spacing', l);
    }
  });
  // children of one parent: 300+ days apart or same day
  var kids = {};
  L.forEach(function (l) { if (l.type === 'parent') (kids[l.a] = kids[l.a] || []).push(l.b); });
  Object.keys(kids).forEach(function (pa) {
    var c = kids[pa];
    for (var i = 0; i < c.length; i++) for (var j = i + 1; j < c.length; j++) {
      var x = ids[c[i]], y = ids[c[j]];
      if (x && y) no(x.birthDate === y.birthDate || days(x, y) >= 300, 'children spacing of ' + pa);
    }
  });
  // acyclic parent graph
  var seen = {}, cyc = false;
  function walk(id, path) { if (path[id]) { cyc = true; return; } if (seen[id]) return; seen[id] = true; path[id] = true; Fam.childrenOf(save, id).forEach(function (c) { walk(c, path); }); delete path[id]; }
  Object.keys(kids).forEach(function (id) { walk(id, {}); });
  no(!cyc, 'cycle');
  // unique names, families list each person once
  var names = {}, dupName = 0;
  all(save).forEach(function (p) { var k = I.fold(I.fullName(p)); if (names[k]) dupName++; names[k] = true; });
  var memBad = 0;
  Object.keys(ids).forEach(function (id) {
    if (!Fam.hasFamily(save, id)) return;
    var m = Fam.members(save, id), u = {};
    m.forEach(function (x) { if (u[x.id] || x.id === id) memBad++; u[x.id] = true; });
  });
  ok(!bad.length, tag + ': every generated link is believable (' + gen.length + ' links)' + (bad.length ? ' — ' + bad.join('; ') : ''));
  ok(dupName === 0, tag + ': full names stay unique (' + dupName + ' duplicates)');
  ok(memBad === 0, tag + ': derived families list each relative once, never the player');
  return gen;
}

/* --- A. rules ----------------------------------------------------------------------------- */
console.log('A. rules');
ok(D.DEFAULT_RULES.lifeSiblingRate === 2 && D.DEFAULT_RULES.lifeChildRate === 2, 'defaults: Sibling Rate 2%, Child Rate 2%');
ok(D.RULE_KEYS.indexOf('lifeSiblingRate') !== -1 && D.RULE_TIMING.lifeChildRate === 'anytime', 'rule keys and timing (anytime: applies to players generated from then on)');
var vr = D.validateRules(Object.assign({}, D.DEFAULT_RULES, { lifeSiblingRate: '12.5', lifeChildRate: '0' }));
ok(vr.valid && vr.values.lifeSiblingRate === 12.5 && vr.values.lifeChildRate === 0, 'decimals and 0 accepted');
ok(['abc', '-1', '100.01', '1.234'].every(function (x) { return !D.validateRules(Object.assign({}, D.DEFAULT_RULES, { lifeChildRate: x })).valid; }), 'non-numbers, negatives, >100 and 3 decimals rejected');
ok(D.ruleValueLabel('lifeSiblingRate', 2.5) === '2.5%' && D.RULE_LABELS.lifeChildRate === 'Child Rate', 'labels');
ok(LR.chance({ lifeSiblingRate: 50 }, 'lifeSiblingRate') === 0.5 && LR.expected({ lifeChildRate: 2 }, 'lifeChildRate', 90) === 1.8, 'probability units: % per new player');

/* --- B / D. long dynasties ------------------------------------------------------------------- */
console.log('B. 40 draft classes per league');
var t0 = Date.now();
var men = decades(create('fam-men', { lifeSiblingRate: 25, lifeChildRate: 25 }), 40);
var gm = invariants(men, "men's league, 25%/25%");
ok(gm.some(function (l) { return l.type === 'parent'; }) && gm.some(function (l) { return l.kind === 'twin'; }) && gm.some(function (l) { return l.kind === 'half'; }),
  'parents, twins, full and half siblings all occur');
// grandparents: a generated child whose parent is also a generated child
var grand = gm.filter(function (l) { return l.type === 'parent' && Fam.parentsOf(men, l.a).length; });
ok(grand.length > 0, 'multigenerational families form over 40 years (' + grand.length + ' grandparent lines)');
var gl = grand[0] && Fam.members(men, grand[0].b).filter(function (m) { return m.rel === 'grandparent'; });
ok(gl && gl.length === 1 && /^Grand(father|mother|parent)$/.test(gl[0].relation), 'grandparents are derived and labeled');

var women = decades(create('fam-women', { playerGender: 'female', lifeSiblingRate: 25, lifeChildRate: 25 }), 25);
var gw = invariants(women, "women's league");
var wl = gw.map(function (l) { return Fam.members(women, l.b).filter(function (m) { return m.id === l.a; })[0]; }).filter(Boolean);
ok(wl.length && wl.every(function (m) { return /^(Sister|Half-sister|Twin sister|Mother)$/.test(m.relation); }), "women's relations: sister, half-sister, twin sister, mother");
var slav = all(women).filter(function (p) { return Fam.hasFamily(women, p.id) && /(ska|cka|ova|ová)$/.test(p.lastName); });
console.log('    (women\'s surname forms among relatives: ' + slav.length + ')');

var mixed = decades(create('fam-mixed', { playerGender: 'custom', playerFemalePct: 50, lifeSiblingRate: 25, lifeChildRate: 25 }), 25);
var gx = invariants(mixed, 'mixed league');
var mx = byId(mixed);
ok(gx.some(function (l) { return mx[l.a].gender !== mx[l.b].gender; }), 'mixed leagues pair brothers with sisters and mothers with sons');

var single = decades(create('fam-single', { calendarFormat: 'single', seasonGames: 40, divisionGames: 'auto', conferenceGames: 'auto', openingDate: '05-15', tradeDeadlineDate: '07-25', lifeSiblingRate: 25, lifeChildRate: 25 }), 15);
invariants(single, 'single calendar year');
console.log('    (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');

/* --- C. ability is never inherited ---------------------------------------------------------- */
console.log('C. identity only');
var c = create('fam-ability', { lifeSiblingRate: 0, lifeChildRate: 0 });
decades(c, 3);
var cls = c.draft.prospects.slice();
var before = JSON.stringify(cls.map(function (p) { return [p.overall, p.potential, p.position, p.heightIn, p.weightLb, p.archetype, p.attributes, p.tendencies]; }));
var names0 = cls.map(function (p) { return I.fullName(p); }).join('|');
c.league.rules.lifeSiblingRate = 100; c.league.rules.lifeChildRate = 100;
var out = Fam.assign(c, cls, 'test:ability', c.calendar.currentDate);
var after = JSON.stringify(cls.map(function (p) { return [p.overall, p.potential, p.position, p.heightIn, p.weightLb, p.archetype, p.attributes, p.tendencies]; }));
ok(out.siblings + out.children > 0 && names0 !== cls.map(function (p) { return I.fullName(p); }).join('|'), 'at 100% the class takes family identities (' + out.siblings + ' siblings, ' + out.children + ' children)');
ok(before === after, 'ratings, potential, position, height, weight, archetype, attributes and tendencies unchanged');

/* --- D. rates, once, determinism, save / load ------------------------------------------------ */
console.log('D. rates and persistence');
var zero = decades(create('fam-zero', { lifeSiblingRate: 0, lifeChildRate: 0 }), 10);
ok(zero.family.links.every(function (l) { return l.source === 'legacy'; }), '0% creates no families in 10 classes');
var def = decades(create('fam-default'), 40);
var dl = def.family.links.filter(function (l) { return l.source === 'generated'; });
var classes = Object.keys(def.draft.years).length, size = Dr.classSize(def);
var sibs = dl.filter(function (l) { return l.type === 'sibling'; }).length, par = dl.filter(function (l) { return l.type === 'parent'; }).length;
console.log('    default 2%: ' + classes + ' classes of ~' + size + ', ' + sibs + ' sibling links, ' + par + ' parent links (upper bounds ~' + Math.round(0.02 * size * classes) + ' each)');
ok(sibs > 0 && sibs <= 0.02 * size * classes * 2.2 && par <= 0.02 * size * classes * 1.6, 'default rates stay rare (near or below 2% per new player)');
var y = def.calendar.seasonYear + 1, n0 = def.family.links.length;
var again = Fam.assign(def, def.draft.prospects, 'draft:' + y);
ok(!again.ran && def.family.links.length === n0, 'a pass already evaluated never rolls again');
var twin = decades(create('fam-men', { lifeSiblingRate: 25, lifeChildRate: 25 }), 40);
ok(JSON.stringify(twin.family.links) === JSON.stringify(men.family.links), 'deterministic: the same seed builds the same families');
var loaded = D.migrate(JSON.parse(JSON.stringify(men)));
Dr.ensure(loaded);
ok(JSON.stringify(loaded.family.links) === JSON.stringify(men.family.links) && D.validateDynasty(loaded).valid, 'save / load: identical families, valid save, no reroll');
ok(!Fam.isValid({ links: [{ id: 'x', type: 'sibling', a: 'p', b: 'p', kind: 'full' }], done: {} }) && Fam.isValid(undefined), 'store validation rejects self links');

/* --- E. news -------------------------------------------------------------------------------- */
console.log('E. news');
function stories(save, re) { return save.news.items.filter(function (n) { return re.test(n.eventKey); }); }
var ns = create('fam-news', { lifeSiblingRate: 60, lifeChildRate: 0 });
delete ns.draft.years[ns.calendar.seasonYear + 1]; ns.draft.prospects = []; ns.family.done = {};
Dr.ensure(ns);
var pros = stories(ns, /^story:family-prospect:/);
ok(pros.length > 0 && pros.every(function (n) { return n.playerIds.length === 2 && / (brother|sister|half-brother|half-sister|twin brother|twin sister|son|daughter|sibling) of /.test(n.headline); }),
  'prospect stories name the tie (' + pros.length + ')' + (pros[0] ? ': “' + pros[0].headline + '”' : ''));
var kid = ns.draft.prospects.filter(function (p) { return Fam.hasFamily(ns, p.id); })[0];
var rel = Fam.members(ns, kid.id)[0].person, tm = ns.teams[3];
rel.draft = { year: 2018, round: 1, pick: 5, overall: 5, teamId: tm.id, teamName: tm.fullName };
Fam.drafted(ns, kid, { overall: 12, teamId: tm.id, date: ns.calendar.currentDate });
Fam.drafted(ns, kid, { overall: 12, teamId: tm.id, date: ns.calendar.currentDate });
var dr = stories(ns, /^story:family-drafted:/);
ok(dr.length === 1 && /12th overall/.test(dr[0].headline) && /same franchise/.test(dr[0].body), 'drafted: one story, the same-franchise claim from the stored draft record');
var other = Object.assign({}, rel.draft, { teamId: ns.teams[4].id });
rel.draft = other;
var kid2 = ns.draft.prospects.filter(function (p) { return Fam.hasFamily(ns, p.id) && p.id !== kid.id; })[0];
if (kid2) { var r2 = Fam.members(ns, kid2.id)[0].person; r2.draft = { year: 2019, undrafted: true }; Fam.drafted(ns, kid2, { overall: 40, teamId: tm.id }); }
ok(!kid2 || !/same franchise/.test(stories(ns, /^story:family-drafted:/).filter(function (n) { return n.playerIds[0] === kid2.id; })[0].body), 'no same-franchise claim without a matching record');
// games: two linked players on opposite sides / same game
var A = ns.players[0], B = ns.players[20], P = ns.players[40], C2 = ns.players[41];
Fam.addLink(ns, 'sibling', A.id, B.id, 'full', null, 'generated');
Fam.addLink(ns, 'parent', P.id, C2.id, null, null, 'generated');
var g = { id: 'g-test', date: ns.calendar.currentDate, phase: 'regular', awayId: A.teamId, homeId: B.teamId };
var lines = [[{ playerId: A.id, mp: 30 }, { playerId: P.id, mp: 12 }], [{ playerId: B.id, mp: 28 }, { playerId: C2.id, mp: 5 }]];
Fam.afterGame(ns, g, {}, lines); Fam.afterGame(ns, Object.assign({}, g, { id: 'g-test2' }), {}, lines);
var meet = stories(ns, /^story:family-meet:/), same = stories(ns, /^story:family-game:/);
ok(meet.length === 1 && /for the first time/.test(meet[0].headline), 'siblings as opponents: one story per pair (“' + (meet[0] && meet[0].headline) + '”)');
ok(same.length === 1, 'parent and child in the same game: one story');
Fam.afterGame(ns, Object.assign({}, g, { id: 'g-pre', phase: 'preseason' }), {}, lines);
var ns2 = create('fam-news2'); Fam.addLink(ns2, 'sibling', ns2.players[0].id, ns2.players[20].id, 'full', null, 'generated');
Fam.afterGame(ns2, { id: 'g', date: ns2.calendar.currentDate, phase: 'regular', awayId: 'a', homeId: 'b' }, {}, [[{ playerId: ns2.players[0].id, mp: 0 }], [{ playerId: ns2.players[20].id, mp: 20 }]]);
ok(!stories(ns2, /^story:family-meet:/).length, 'no story when one of them didn\'t play');
HOF.ensure(ns);
ns.hallOfFame.members[P.id] = { classYear: 2040, date: '2040-08-01', tier: 'inducted' };
ns.hallOfFame.members[C2.id] = { classYear: 2060, date: '2060-08-01', tier: 'inducted' };
Fam.hallOfFame(ns, 2060, [C2.id], '2060-08-01');
var hf = stories(ns, /^story:family-hof:/);
ok(hf.length === 1 && /Two generations/.test(hf[0].headline), 'two generations in the Hall of Fame (verified membership of both)');

/* --- F. migration ------------------------------------------------------------------------------ */
console.log('F. schema 67 → 68');
var base = create('fam-migrate');
var old = JSON.parse(JSON.stringify(base));
old.schemaVersion = 67; delete old.family; delete old.league.rules.lifeSiblingRate; delete old.league.rules.lifeChildRate;
var legacyPairs = 0;
old.players.concat(old.freeAgents).forEach(function (p) { (p.relatives || []).forEach(function (r) { if (r.playerId && /^(Brother|Sister|Sibling)$/.test(r.relation)) legacyPairs++; }); });
var mg = D.migrate(old);
ok(mg.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION === 68 && mg.league.rules.lifeSiblingRate === 2 && mg.league.rules.lifeChildRate === 2, 'defaults filled, schema 68');
ok(mg.family.links.length === legacyPairs / 2 && mg.family.links.every(function (l) { return l.source === 'legacy' && l.kind === 'full'; }), 'legacy in-league sibling pairs become links (' + mg.family.links.length + ')');
ok(D.validateDynasty(mg).valid && D.validateDynasty(D.migrate(JSON.parse(JSON.stringify(mg)))).valid, 'migrated save validates; migrating again changes nothing');

console.log('\n' + (checks - fails) + '/' + checks + ' checks passed');
process.exit(fails ? 1 : 0);
