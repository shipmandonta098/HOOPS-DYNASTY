/* ==========================================================================
   HOOPS DYNASTY — personnel generation validator (scripts/personnel.js)
   Usage: node tools/validate-personnel.js

     A) the model: settings, shares, validation, exact assignment, estimates, pronouns
     B) league creation across configurations: exact initial counts of players,
        free agents, head coaches, assistants and owners (30 teams: 10% -> 27/3,
        50% -> 15/15), categories independent of each other
     C) long-run generation over many seeds: draft classes, free agents, later
        coach hires and expansion owners land near the configured share
     D) no gender effects beyond names, portraits and player height: overall and
        potential distributions, elite players of every gender, coach quality,
        owner personality and traits per franchise
     E) changes apply to newly generated people only; old saves migrate (v53 -> v54)
     F) the Sixth award's name follows the rosters; presets carry the settings
   ========================================================================== */
'use strict';
var path = require('path');
var R = path.join(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var P = require(R + '/scripts/personnel.js');
var Ratings = require(R + '/scripts/player-ratings.js');
var Rand = require(R + '/scripts/random.js');
var FA = require(R + '/scripts/free-agency.js');
var Co = require(R + '/scripts/coaches.js');
var Aw = require(R + '/scripts/awards.js');
var Pre = require(R + '/scripts/presets.js');
var Own = require(R + '/data/owners.js');

var fails = 0, checks = 0;
function ok(c, msg) { checks++; if (!c) { fails++; console.log('  FAIL ' + msg); } else console.log('  ok   ' + msg); }
function section(t) { console.log('\n' + t); }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function make(rules, seed) {
  return D.createDynasty({ leagueName: 'Personnel Check', gmName: 'Personnel Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed || 'personnel', rules: Object.assign({}, D.DEFAULT_RULES, rules || {}) }, F);
}
function fem(list) { return list.filter(function (x) { return x.gender === 'F'; }).length; }
function rostered(s) { return s.players.filter(function (p) { return p.teamId; }); }
function coachesOf(s, role) { return Object.keys(s.coaches.items).map(function (k) { return s.coaches.items[k]; }).filter(function (c) { return c.status === 'employed' && c.role === role; }); }
function mean(a) { return a.reduce(function (x, y) { return x + y; }, 0) / (a.length || 1); }
function custom(cat, pct) { var o = {}; o[P.KEYS[cat].mode] = 'custom'; o[P.KEYS[cat].pct] = pct; return o; }

/* --- A) model ------------------------------------------------------------------------------- */
section('A) model');
ok(P.share(D.DEFAULT_RULES, 'players') === 0 && P.share(D.DEFAULT_RULES, 'coaches') === 0.1 && P.share(D.DEFAULT_RULES, 'owners') === 0.15, 'defaults: players male, coaches 90/10, owners 85/15');
ok(P.share({ playerGender: 'mixed' }, 'players') === 0.5, 'an old mixed player setting reads as 50%');
ok(P.share({ coachGender: 'female', coachFemalePct: 20 }, 'coaches') === 1 && P.share({ coachGender: 'male', coachFemalePct: 20 }, 'coaches') === 0, 'Male / Female ignore the stored custom share');
var r1 = Rand.rng('a');
ok(fem(P.assign(30, 0.5, r1).map(function (g) { return { gender: g }; })) === 15 && fem(P.assign(30, 0.1, r1).map(function (g) { return { gender: g }; })) === 3, '30 at 50% -> 15 women, at 10% -> 3');
ok(P.assign(30, 0.15, r1).filter(function (g) { return g === 'F'; }).length === 5 && P.assign(450, 0.37, r1).filter(function (g) { return g === 'F'; }).length === 167, 'round(n × share): 30 at 15% -> 5, 450 at 37% -> 167');
var probe = Rand.rng('probe'), before = Rand.rng('probe').next();
P.genderFor(probe, 0); P.genderFor(probe, 1);
ok(probe.next() === before, 'a share of 0 or 1 draws nothing from the random stream');
ok(P.estimate(30, 0.1).male === 27 && P.estimate(30, 0.1).female === 3, 'estimate: 27 / 3');
var vb = D.validateRules(Object.assign({}, D.DEFAULT_RULES, { playerGender: 'custom', playerFemalePct: 101 }));
ok(!vb.valid && vb.errors.playerFemalePct, 'over 100% rejected');
ok(D.validateRules(Object.assign({}, D.DEFAULT_RULES, { coachFemalePct: -5 })).errors.coachFemalePct, 'negative rejected');
ok(D.validateRules(Object.assign({}, D.DEFAULT_RULES, { ownerFemalePct: '12.5' })).errors.ownerFemalePct, 'fractions rejected (steps of 1%)');
ok(D.validateRules(Object.assign({}, D.DEFAULT_RULES, { ownerGender: 'robot' })).errors.ownerGender, 'unknown mode rejected');
ok(D.validateRules(Object.assign({}, D.DEFAULT_RULES, { playerGender: 'custom', playerFemalePct: '0' })).valid && D.validateRules(Object.assign({}, D.DEFAULT_RULES, { playerFemalePct: 100 })).valid, '0 and 100 accepted');
ok(P.pronoun({ gender: 'F' }, 'subject') === 'she' && P.pronoun({ gender: 'M' }, 'possessive') === 'his' && P.pronoun({ gender: null }, 'object') === 'them' && P.pronoun({}, 'subject', { cap: true }) === 'They', 'pronouns from the record; none on record -> they');
ok(P.verb({ gender: 'F' }, 'is', 'are') === 'is' && P.verb({}, 'is', 'are') === 'are', 'verb agreement');
ok(D.rulesSummary(Object.assign({}, D.DEFAULT_RULES)).coaches === '90% men, 10% women' && D.rulesSummary(D.DEFAULT_RULES).players === 'Male', 'summary text');

/* --- B) league creation ---------------------------------------------------------------------- */
section('B) league creation: exact initial counts');
var CONFIGS = [
  ['all male', { playerGender: 'male', coachGender: 'male', ownerGender: 'male' }, [0, 0, 0]],
  ['all female', { playerGender: 'female', coachGender: 'female', ownerGender: 'female' }, [1, 1, 1]],
  ['custom 50/50 everywhere', Object.assign(custom('players', 50), custom('coaches', 50), custom('owners', 50)), [0.5, 0.5, 0.5]],
  ['defaults (male players, 90/10 coaches, 85/15 owners)', {}, [0, 0.1, 0.15]],
  ['female players, male coaches', { playerGender: 'female', coachGender: 'male', ownerGender: 'male' }, [1, 0, 0]],
  ['male players, female coaches', { playerGender: 'male', coachGender: 'female' }, [0, 1, 0.15]],
  ['mixed players 30%, coaches 25%, owners 40%', Object.assign(custom('players', 30), custom('coaches', 25), custom('owners', 40)), [0.3, 0.25, 0.4]],
  ['female players with male owners', { playerGender: 'female', ownerGender: 'male' }, [1, 0.1, 0]]
];
var leagues = {};
CONFIGS.forEach(function (c, i) {
  var s = make(c[1], 'pc-' + i), sh = c[2], n = s.teams.length;
  leagues[c[0]] = s;
  var pl = rostered(s), hc = coachesOf(s, 'head'), as = coachesOf(s, 'assistant');
  var want = function (count, share) { return Math.round(count * share); };
  ok(fem(pl) === want(pl.length, sh[0]) && fem(s.freeAgents) === want(s.freeAgents.length, sh[0]), c[0] + ': players ' + fem(pl) + '/' + pl.length + ', free agents ' + fem(s.freeAgents) + '/' + s.freeAgents.length);
  ok(fem(hc) === want(n, sh[1]) && fem(as) === want(as.length, sh[1]), c[0] + ': head coaches ' + fem(hc) + '/' + hc.length + ', assistants ' + fem(as) + '/' + as.length);
  ok(fem(s.owners) === want(n, sh[2]) && s.owners.every(function (o) { return o.gender === 'M' || o.gender === 'F'; }), c[0] + ': owners ' + fem(s.owners) + '/' + s.owners.length);
  ok(D.validateDynasty(s).valid, c[0] + ': valid save');
});
var d0 = leagues['defaults (male players, 90/10 coaches, 85/15 owners)'];
ok(rostered(d0).length === 450 && fem(coachesOf(d0, 'head')) === 3 && fem(d0.owners) === 5, '30 teams at 10% -> 27 / 3 head coaches; owners at 15% -> 25 / 5');
// women's places among franchises: not by market or quality (the draw is random; catalog women kept first)
var keptAll = d0.owners.every(function (o) { var c = Own.byFranchise(o.franchiseId); return c && (o.gender !== c.gender || o.name === c.name); });
ok(keptAll, 'a catalog owner is kept whenever the assigned gender matches');
var seats = {};
['o1', 'o2', 'o3', 'o4', 'o5', 'o6'].forEach(function (sd) { make({}, sd).owners.forEach(function (o) { if (o.gender === 'F') seats[o.franchiseId] = true; }); });
ok(Object.keys(seats).length > 5, 'which franchises get women owners varies by league (' + Object.keys(seats).length + ' different franchises over 6 leagues)');
// women owners aren't concentrated in the franchises whose catalog owner is a woman
var catF = {}, hitsCat = 0, womenSeats = 0;
d0.teams.forEach(function (t) { var c = Own.byFranchise(t.franchiseId); if (c && c.gender === 'F') catF[t.id] = true; });
for (var oi = 0; oi < 12; oi++) make(custom('owners', 50), 'own-' + oi).owners.forEach(function (o) { if (o.gender === 'F') { womenSeats++; if (catF[o.teamId]) hitsCat++; } });
var catShare = Object.keys(catF).length / d0.teams.length;
ok(Math.abs(hitsCat / womenSeats - catShare) < 0.12, 'owners at 50%: ' + (100 * hitsCat / womenSeats).toFixed(1) + '% of women owners sit at catalog-woman franchises, about their ' + (100 * catShare).toFixed(1) + '% share of the league (random, not concentrated)');
var mixed = leagues['custom 50/50 everywhere'], perTeam = {};
rostered(mixed).forEach(function (p) { perTeam[p.teamId] = (perTeam[p.teamId] || 0) + (p.gender === 'F' ? 1 : 0); });
var vals = Object.keys(perTeam).map(function (k) { return perTeam[k]; });
ok(Math.min.apply(null, vals) < Math.max.apply(null, vals), 'mixed rosters: women are spread at random, not one fixed count per team (' + Math.min.apply(null, vals) + '–' + Math.max.apply(null, vals) + ' per team)');
// men's leagues keep their exact random sequence (ratings, ids, positions)
var a = make({}, 'seq'), b = make({ coachGender: 'male', ownerGender: 'male' }, 'seq');
ok(JSON.stringify(a.players.map(function (p) { return [p.id, p.overall, p.position, p.heightIn]; })) === JSON.stringify(b.players.map(function (p) { return [p.id, p.overall, p.position, p.heightIn]; })), 'player generation is independent of the coach and owner settings');

/* --- C) long-run generation ------------------------------------------------------------------ */
section('C) long-run generation');
var tot = 0, w = 0;
for (var k = 0; k < 40; k++) { var cls = Ratings.generateDraftClass('dc-' + k, { size: 60, gender: 0.3 }); tot += cls.length; w += fem(cls); }
ok(Math.abs(w / tot - 0.3) < 0.03, 'draft classes at 30%: ' + (100 * w / tot).toFixed(1) + '% women over ' + tot + ' prospects');
ok(fem(Ratings.generateDraftClass('dc-m', { size: 60, gender: 0 })) === 0 && fem(Ratings.generateDraftClass('dc-f', { size: 60, gender: 1 })) === 60, 'draft classes: all male / all female');
var fs = make(custom('players', 40), 'fa-long');
var gen = FA.generate(fs, 400, 'later');
ok(Math.abs(fem(gen) / gen.length - 0.4) < 0.06, 'later free agents at 40%: ' + (100 * fem(gen) / gen.length).toFixed(1) + '% of ' + gen.length);
var cs = make(custom('coaches', 35), 'coach-long'), hires = [];
for (var h = 0; h < 400; h++) hires.push(Co.newCoachRecord(cs, 'later-' + h, { used: {} }));
ok(Math.abs(fem(hires) / hires.length - 0.35) < 0.06, 'later coach candidates at 35%: ' + (100 * fem(hires) / hires.length).toFixed(1) + '% of 400');
// balance: generated candidates next to an inflow nobody generated (former players entering coaching)
var rb = Rand.rng('bal'), addF = 0;
for (var bi = 0; bi < 400; bi++) addF += P.balance(0, 5, 0.1, rb).F;
ok(Math.abs(addF / 400 - 5 * 0.1 / 0.9) < 0.08, 'balance: 5 men at 10% -> ' + (addF / 400).toFixed(2) + ' women a season on average (expected 0.56)');
ok(P.balance(8, 0, 0.4, rb).M === 12 && P.balance(8, 0, 0.4, rb, 6).M === 6 && P.balance(3, 3, 0.5, rb).F === 0 && P.balance(4, 0, 1, rb).M === 0 && P.balance(0, 0, 0.3, rb).F === 0, 'balance: 8 women at 40% -> 12 men (cap 6); already balanced, pure shares or no inflow -> none');
// the coaching pool's rollover: former players' inflow balanced and the pool topped up from the Coaches setting
var St = require(R + '/scripts/coaching-staff.js');
var cp = make(Object.assign(custom('players', 100), custom('coaches', 40)), 'pool-roll');
var keen = function (p) { return Object.assign({}, p, { traits: Object.assign({}, p.traits, { leadership: 100, workEthic: 100, volatility: 0 }), mental: Object.assign({}, p.mental, { iq: 100 }) }); };
var entered = 0;
cp.players.filter(function (p) { return p.teamId; }).slice(0, 40).forEach(function (p) { if (Co.considerCoaching(cp, keen(p), cp.calendar.currentDate)) entered++; });
var made = St.onNewSeason(cp, cp.calendar.seasonYear + 1).map(function (id) { return cp.coaches.items[id]; });
var mHeads = made.filter(function (c) { return c.role === 'head'; });
ok(entered > 10 && fem(mHeads) === 0 && mHeads.length >= Math.min(6, Math.floor(entered * 0.6 / 0.4)), 'women\'s league, coaches 40%: ' + entered + ' former women players entered coaching -> ' + mHeads.length + ' generated men candidates (capped at 6)');
var poolHeads = Co.available(cp).filter(function (c) { return (c.role || 'head') === 'head'; }), poolAsst = Co.available(cp).filter(function (c) { return c.role === 'assistant'; });
ok(poolHeads.length >= St.POOL.head && poolAsst.length >= St.POOL.assistant, 'the pool holds at least ' + St.POOL.head + ' head-coach and ' + St.POOL.assistant + ' assistant candidates');
ok(St.onNewSeason(cp, cp.calendar.seasonYear + 1).length === 0, 'a second rollover with no new entrants and a full pool generates nobody');
var cm = make(Object.assign(custom('players', 100), { coachGender: 'male' }), 'pool-male');
ok(cm.players.filter(function (p) { return p.teamId; }).slice(0, 40).every(function (p) { return Co.considerCoaching(cm, keen(p), cm.calendar.currentDate) === null; }), 'Coaches: Male -> former women players do not enter coaching');
var noG = keen(cp.players[0]); delete noG.gender; noG.id = 'nog';
var cg = Co.considerCoaching(cp, noG, cp.calendar.currentDate);
ok(!cg || cg.gender === null, 'a former player with no gender on record keeps none as a coach (never guessed)');
// expansion owners follow the Owners setting
var ex = make({ ownerGender: 'female' }, 'exp');
var t = Object.assign({}, ex.teams[0], { id: 'tm-x1', franchiseId: 'fr-x1', city: 'Testville', name: 'Testers', fullName: 'Testville Testers', abbreviation: 'TST' });
D.addTeam(ex, t, { joined: ex.calendar.currentDate });
var eo = ex.owners.filter(function (o) { return o.teamId === 'tm-x1'; })[0];
ok(eo && eo.gender === 'F' && eo.name && !/Ownership Group/.test(eo.name), 'expansion owner in an all-female setting: ' + (eo && eo.name + ', ' + eo.title));
var exm = make({ ownerGender: 'male' }, 'exp2');
D.addTeam(exm, Object.assign({}, t), { joined: exm.calendar.currentDate });
ok(exm.owners.filter(function (o) { return o.teamId === 'tm-x1'; })[0].gender === 'M', 'expansion owner in an all-male setting: male');
function ownerErrors(s) { return D.validateDynasty(s).errors.filter(function (e) { return /owner/i.test(e); }); }
ok(!ownerErrors(ex).length && !ownerErrors(exm).length, 'expansion owner records are valid');

/* --- D) no gender effects -------------------------------------------------------------------- */
section('D) no gender effects beyond names, portraits and player height');
var men = [], women = [];
['g1', 'g2', 'g3', 'g4'].forEach(function (sd) { rostered(make(custom('players', 50), sd)).forEach(function (p) { (p.gender === 'F' ? women : men).push(p); }); });
var mo = mean(men.map(function (p) { return p.overall; })), wo = mean(women.map(function (p) { return p.overall; }));
var mp = mean(men.map(function (p) { return p.potential; })), wp = mean(women.map(function (p) { return p.potential; }));
ok(Math.abs(mo - wo) < 2.5, 'mixed leagues: mean overall men ' + mo.toFixed(1) + ' / women ' + wo.toFixed(1) + ' (same scale)');
ok(Math.abs(mp - wp) < 2.5, 'mean potential men ' + mp.toFixed(1) + ' / women ' + wp.toFixed(1));
var top = function (l) { return Math.max.apply(null, l.map(function (p) { return p.overall; })); };
ok(top(women) >= 80 && top(men) >= 80, 'elite players of every gender (best: men ' + top(men) + ', women ' + top(women) + ')');
ok(mean(men.map(function (p) { return p.heightIn; })) > mean(women.map(function (p) { return p.heightIn; })), 'height baseline differs by gender (men ' + mean(men.map(function (p) { return p.heightIn; })).toFixed(1) + '", women ' + mean(women.map(function (p) { return p.heightIn; })).toFixed(1) + '")');
var hM = men.map(function (p) { return p.heightIn; }), hW = women.map(function (p) { return p.heightIn; });
ok(Math.max.apply(null, hW) > Math.min.apply(null, hM), 'heights overlap (tallest woman ' + Math.max.apply(null, hW) + '", shortest man ' + Math.min.apply(null, hM) + '")');
var cm = hires.filter(function (c) { return c.gender === 'M'; }), cw = hires.filter(function (c) { return c.gender === 'F'; });
var qual = function (c) { return Co.overall(c); };
ok(Math.abs(mean(cm.map(qual)) - mean(cw.map(qual))) < 3, 'coach quality men ' + mean(cm.map(qual)).toFixed(1) + ' / women ' + mean(cw.map(qual)).toFixed(1));
var fl = leagues['all female'], ml = leagues['all male'];
var same = fl.owners.every(function (o) { var m = ml.owners.filter(function (x) { return x.franchiseId === o.franchiseId; })[0]; return m && m.personality === o.personality && JSON.stringify(m.traits) === JSON.stringify(o.traits); });
ok(same, 'owner personality and traits come from the franchise, not gender (all-female vs all-male owners)');
ok(fl.owners.every(function (o) { return !/Chairman/.test(o.title); }) && ml.owners.every(function (o) { return !/Chairwoman/.test(o.title); }), 'owner titles match the owner (Chairman / Chairwoman)');
ok(fl.owners.every(function (o) { return [4, 5, 7, 8, 9, 10].indexOf(o.portrait.hair) !== -1; }), 'women owners have women’s portrait styles');

/* --- E) changes and migration ---------------------------------------------------------------- */
section('E) changes apply to newly generated people; migration');
var cg = make({}, 'change'), snapshot = JSON.stringify([cg.players.map(function (p) { return p.gender; }), cg.owners.map(function (o) { return o.gender + o.name; })]);
var res = D.changeRules(cg, Object.assign({}, cg.league.rules, { playerGender: 'female', ownerGender: 'female', coachGender: 'female' }));
ok(res.ok && cg.league.rules.playerGender === 'female' && res.applied.length >= 3, 'personnel changes apply immediately (' + res.applied.map(function (x) { return x.key; }).join(', ') + ')');
ok(JSON.stringify([cg.players.map(function (p) { return p.gender; }), cg.owners.map(function (o) { return o.gender + o.name; })]) === snapshot, 'existing players and owners unchanged');
ok(fem(FA.generate(cg, 20, 'later')) === 20 && Co.newCoachRecord(cg, 'after-change', { used: {} }).gender === 'F', 'newly generated players and coaches follow the new setting');
ok(D.ruleLocked(Object.assign(clone(cg), { calendar: Object.assign({}, cg.calendar, { phase: 'regular-season' }) }), 'playerGender') === false, 'personnel settings can change during the season');
ok(P.NOTICE === 'Changes to gender distribution apply to newly generated personnel. Existing players, coaches and owners will remain unchanged.', 'the notice text');
function legacy(s, mode) {
  var o = clone(s); o.schemaVersion = 53; o.league.rules.playerGender = mode;
  ['playerFemalePct', 'coachGender', 'coachFemalePct', 'ownerGender', 'ownerFemalePct'].forEach(function (k) { delete o.league.rules[k]; });
  o.owners.forEach(function (x) { delete x.gender; });
  return o;
}
var base = make({}, 'legacy');
var mM = D.migrate(legacy(base, 'male')), mF = D.migrate(legacy(base, 'female')), mX = D.migrate(legacy(base, 'mixed'));
ok(mM.schemaVersion === D.SCHEMA_VERSION && mM.league.rules.playerGender === 'male' && mM.league.rules.coachGender === 'male' && mM.league.rules.ownerGender === 'custom' && mM.league.rules.ownerFemalePct === 15, 'v53 men’s league: male players and coaches (as before), owners default');
ok(mF.league.rules.playerGender === 'female' && mF.league.rules.coachGender === 'custom' && mF.league.rules.coachFemalePct === 65, 'v53 women’s league: coaches keep 65% women');
ok(mX.league.rules.playerGender === 'custom' && mX.league.rules.playerFemalePct === 50 && mX.league.rules.coachFemalePct === 50, 'v53 mixed league: custom 50% players and coaches');
ok(mM.owners.every(function (o) { var c = Own.OWNERS.filter(function (x) { return x.id === o.id; })[0]; return c && c.name === o.name ? o.gender === c.gender : o.gender === null; }), 'owners on record get their catalog gender (others: none)');
var grp = legacy(base, 'male'); grp.owners[0].name = 'Somewhere Ownership Group';
ok(D.migrate(grp).owners[0].gender === null, 'an owner not in the catalog (ownership group) gets none: they/them');
ok(JSON.stringify(mM.players.map(function (p) { return p.gender; })) === JSON.stringify(base.players.map(function (p) { return p.gender; })), 'players keep their gender');
ok(D.validateDynasty(mM).valid && D.validateDynasty(mF).valid && D.validateDynasty(mX).valid, 'migrated saves are valid');

/* --- F) awards and presets ------------------------------------------------------------------- */
section('F) Sixth award name; presets');
ok(Aw.label(leagues['all male'], 'SMOY') === 'Sixth Man of the Year' && Aw.label(leagues['all female'], 'SMOY') === 'Sixth Woman of the Year' && Aw.label(mixed, 'SMOY') === 'Sixth Player of the Year', 'Sixth Man / Sixth Woman / Sixth Player');
ok(Aw.code(mixed, 'SMOY') === '6POY', 'mixed code 6POY');
ok(Aw.label(cg, 'SMOY') === 'Sixth Man of the Year', 'a league switched to female generation keeps Sixth Man while its rosters are all men');
var pr = Pre.create('league', 'Mixed staff', '', { setup: {}, excluded: ['leagueName', 'gmName', 'inauguralYear'], rules: D.validateRules(Object.assign({}, D.DEFAULT_RULES, custom('players', 30), { coachGender: 'female', ownerFemalePct: 40 })).values });
var back = D.validateRules(Pre.migrate(pr).config.rules).values;
ok(back.playerGender === 'custom' && back.playerFemalePct === 30 && back.coachGender === 'female' && back.ownerFemalePct === 40 && back.seasonGames === D.DEFAULT_RULES.seasonGames, 'a league preset saves and loads every personnel setting');
var old = clone(pr); old.config.rules = clone(D.DEFAULT_RULES); old.config.rules.playerGender = 'mixed';
['playerFemalePct', 'coachGender', 'coachFemalePct', 'ownerGender', 'ownerFemalePct'].forEach(function (k2) { delete old.config.rules[k2]; });
var oldBack = D.validateRules(Pre.migrate(old).config.rules).values;
ok(oldBack.playerGender === 'custom' && oldBack.playerFemalePct === 50 && oldBack.coachGender === 'custom' && oldBack.coachFemalePct === 10, 'an older preset: mixed -> custom 50%, coaches and owners get the defaults');

console.log(fails ? '\n' + fails + ' of ' + checks + ' check(s) FAILED' : '\nAll ' + checks + ' personnel checks passed');
process.exit(fails ? 1 : 0);
