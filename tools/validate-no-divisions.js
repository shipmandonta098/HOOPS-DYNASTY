#!/usr/bin/env node
/* ==========================================================================
   HOOPS DYNASTY — leagues without divisions (development only)
   New Dynasty › Customize League lets a team have No division in its
   conference (HDTeams: division null). A league can be all divisions,
   none, or a mix.

     node tools/validate-no-divisions.js

   A  HDTeams: validation, normalize, custom teams, catalog teams joining a league with no divisions
   B  a 30-team league with no divisions: created with the default rules, validated, 82 games
      (no division games), simulated through the regular season into the playoffs; standings,
      team history, the league directory and the save all without divisions
   C  a mixed league (East with divisions, West without): Conference-Based division quotas are
      refused with the reason; Balanced League and Custom schedule it
   D  expansion into a league with no divisions: the new team has none, no empty-division
      blocks, realignment moves between conferences without adding divisions
   E  Team Management and commissioner plans: a team moved to No division and back
   ========================================================================== */
'use strict';
var SEED = 7, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: function () { return 'nd-' + Math.floor(Math.random() * 1e9).toString(36); } }, configurable: true, writable: true }); } catch (e) { /* keep */ }
var R = require('path').join(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var T = require(R + '/scripts/teams.js');
var Sc = require(R + '/scripts/schedule.js');
var St = require(R + '/scripts/standings.js');
var Sim = require(R + '/scripts/game-sim.js');
var X = require(R + '/scripts/expansion.js');

var t0 = Date.now(), fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(clone(s)); return v.valid ? '' : v.errors.slice(0, 3).join('; '); }
function flat(list) { return list.map(function (t) { var x = T.copy(t); x.division = null; return x; }); }
function create(teams, rules, name) {
  return D.createDynasty({ leagueName: name || 'No Divisions', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: teams[0].id, seed: 'nodiv-' + (name || 'x'), teams: teams,
    rules: Object.assign({}, D.DEFAULT_RULES, rules || {}) }, F);
}

/* --- A ---------------------------------------------------------------------------------------- */
console.log('A) HDTeams');
(function () {
  var all = T.defaultLeague(), t = T.copy(all[0]);
  t.division = null;
  ok(!Object.keys(T.validateTeam(t, all)).length, 'a team with no division (East) is valid');
  var n = T.normalize(t);
  ok(n.division === null && n.conference === 'east', 'normalize keeps its conference: ' + n.conference);
  var w = T.normalize(Object.assign(T.copy(t), { conference: 'west' }));
  ok(w.division === null && w.conference === 'west', 'no division in the West keeps the West');
  var bad = Object.assign(T.copy(t), { conference: 'north' });
  ok(!!T.validateTeam(bad, all).division, 'no division with an unknown conference is refused: ' + T.validateTeam(bad, all).division);
  ok(!!T.validateTeam(Object.assign(T.copy(all[0]), { division: 'nowhere' }), all).division, 'an unknown division is still refused');
  ok(T.normalize(Object.assign(T.copy(all[0]), { division: '' })).division === null, 'an empty division reads as no division');
  var c = T.newCustomTeam(null, 'west');
  ok(c.division === null && c.conference === 'west', 'a custom team can start with no division (West)');
  ok(T.newCustomTeam('central').division === 'central' && T.newCustomTeam().division === F.DIVISIONS[0].id, 'custom teams with a division are unchanged');
  var league = flat(all);
  ok(T.validateLeague(league).valid, 'a 30-team league with no divisions validates');
  ok(!T.usesDivisions(league) && T.usesDivisions(all), 'usesDivisions: none vs the default league');
  var x = T.expansionTeam(F.EXPANSION[0].id, league);
  ok(x && x.team.division === null && x.team.conference === F.EXPANSION[0].conference && !Object.keys(x.errors).length, 'an expansion franchise added to that league has no division (keeps the ' + x.team.conference + ')');
  ok(T.expansionTeam(F.EXPANSION[0].id, all).team.division === F.EXPANSION[0].division, '…and keeps its division in the default league');
  var mixed = all.map(function (t0, i) { var y = T.copy(t0); if (t0.conference === 'west') y.division = null; return y; });
  ok(T.validateLeague(mixed).valid, 'a mixed league (East divisions, West none) validates');
  ok(!T.isCustomized(T.defaultLeague()) && T.isCustomized(league), 'isCustomized: removing divisions is a customization');
  var wd = T.withoutDivisions(T.defaultLeague());
  ok(wd.length === 30 && wd.every(function (t0, i) { return t0.division === null && t0.conference === all[i].conference; }) && T.validateLeague(wd).valid, 'withoutDivisions (Remove all divisions): 30 teams, none in a division, conferences kept, valid');
  ok(all.every(function (t0) { return !!t0.division; }), '…without changing the list it was given');
})();

/* --- B ---------------------------------------------------------------------------------------- */
console.log('B) a 30-team league with no divisions');
var flatSave;
(function () {
  var teams = flat(T.defaultLeague()), s;
  ok(Sc.validateConfig(teams, D.DEFAULT_RULES, 2025).length === 0, 'the default rules schedule it (New Dynasty check): ' + JSON.stringify(Sc.validateConfig(teams, D.DEFAULT_RULES, 2025)));
  try { s = create(teams, {}, 'Flat 30'); } catch (e) { ok(false, 'created (' + e.message + ')'); return; }
  ok(!valid(s), 'created and validates ' + valid(s));
  ok(s.teams.every(function (t) { return t.division === null; }) && s.league.divisions.every(function (d) { return !d.teamIds.length; }), 'every team has no division; no division has teams');
  var Y = s.calendar.seasonYear, se = Sc.season(s, Y), reg = se.games.filter(function (g) { return g.phase === 'regular'; });
  var per = {}; s.teams.forEach(function (t) { per[t.id] = { g: 0, h: 0, conf: 0 }; });
  var conf = {}; s.teams.forEach(function (t) { conf[t.id] = t.conference; });
  reg.forEach(function (g) { per[g.homeId].g++; per[g.homeId].h++; per[g.awayId].g++; if (conf[g.homeId] === conf[g.awayId]) { per[g.homeId].conf++; per[g.awayId].conf++; } });
  var ids = Object.keys(per);
  ok(reg.length === 1230 && ids.every(function (k) { return per[k].g === 82 && per[k].h === 41; }), '1230 games: every team 82, 41 at home');
  ok(ids.every(function (k) { return per[k].conf === 36; }), 'conference quota (36) met with the whole conference as the pool: ' + ids.map(function (k) { return per[k].conf; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join('/'));
  var sum = Sc.analyze(s.teams, s.league.rules, Y);
  ok(sum && !sum.errors.length, 'the schedule summary has no errors');
  var guard = 0, t1 = Date.now();
  while (Sc.season(s, Y).games.some(function (g) { return g.phase === 'regular' && g.status !== 'final'; }) && guard++ < 400) Sim.advanceDay(s);
  reg = Sc.season(s, Y).games.filter(function (g) { return g.phase === 'regular'; });
  ok(reg.every(function (g) { return g.status === 'final'; }), 'the regular season is played (' + ((Date.now() - t1) / 1000).toFixed(0) + 's)');
  var st = St.compute(s, Y), rows = Object.keys(st.teams).map(function (k) { return st.teams[k]; });
  ok(st.divisions.length === 0 && rows.every(function (r0) { return r0.division === null && r0.w + r0.l === 82 && r0.div.w + r0.div.l === 0; }), 'standings: no divisions, no division records, 82 games each');
  ok(rows.every(function (r0) { return r0.clinch !== 'y'; }), 'no “clinched division” marks');
  ok(st.conferences.length === 2 && st.conferences.every(function (c) { return c.order.length === 15; }), 'conference standings: 15 + 15');
  guard = 0;
  while (!(Sc.season(s, Y).series || []).length && guard++ < 30) Sim.advanceDay(s);
  ok((Sc.season(s, Y).series || []).length > 0, 'the playoffs begin (' + (Sc.season(s, Y).series || []).length + ' series)');
  var TH = require(R + '/scripts/team-history.js'), L = require(R + '/scripts/league.js');
  var hr = s.teams.map(function (t) { return TH.seasonRow(s, t.id, Y); });
  ok(hr.every(function (h) { return h && h.gp === 82 && !h.divRank; }), 'team history: 82 games, no division finish');
  ok(s.teams.every(function (t) { var h = TH.overview(s, t.id).header; return h && h.divisionName === null && h.divTitles === 0; }), 'team history overview: no division name, no division titles');
  ok(L.teams(s).every(function (r0) { return r0.division === null && r0.divisionName === null; }), 'League › Teams: division “—” for every team');
  ok(!s.news.items.some(function (n) { return /clinch the .*division|Division title/i.test(n.headline || ''); }), 'no division-title news');
  ok(!valid(s), 'the save validates after the season ' + valid(s));
  flatSave = s;
})();

/* --- C ---------------------------------------------------------------------------------------- */
console.log('C) a mixed league: East with divisions, West without');
(function () {
  var teams = T.defaultLeague().map(function (t) { var y = T.copy(t); if (t.conference === 'west') y.division = null; return T.normalize(y); });
  var errs = Sc.validateConfig(teams, D.DEFAULT_RULES, 2025);
  ok(errs.length > 0 && errs.some(function (e) { return /no division/.test(e); }), 'Conference-Based with division quotas is refused: ' + errs[0]);
  ok(Sc.validateConfig(teams, Object.assign({}, D.DEFAULT_RULES, { schedulingMethod: 'balanced' }), 2025).length === 0, 'Balanced League schedules it');
  ok(Sc.validateConfig(teams, Object.assign({}, D.DEFAULT_RULES, { divisionGames: 'auto', conferenceGames: 'auto' }), 2025).length === 0, 'Automatic quotas schedule it');
  var s;
  try { s = create(teams, { schedulingMethod: 'balanced' }, 'Mixed'); } catch (e) { ok(false, 'created (' + e.message + ')'); return; }
  ok(!valid(s), 'a mixed Balanced League dynasty is created and validates ' + valid(s));
  var st = St.compute(s, s.calendar.seasonYear);
  ok(st.divisions.length === 3 && st.divisions.every(function (d) { return d.order.length === 5; }), 'standings: the three East divisions only');
  ok(s.league.divisions.filter(function (d) { return d.teamIds.length; }).length === 3, 'league divisions: 3 with teams');
})();

/* --- D ---------------------------------------------------------------------------------------- */
console.log('D) expansion into a league with no divisions');
(function () {
  var s = create(flat(T.defaultLeague()), {}, 'Flat Expansion');
  var cat = T.availableExpansion(X.otherTeams(s, null));
  var a = X.create(s, { source: cat[0].id }).franchise;
  ok(a && a.team.division === null, 'a catalog expansion franchise has no division');
  var b = X.create(s, {}).franchise;
  ok(b && b.team.division === null && F.conference(b.team.conference), 'a custom expansion franchise has no division (' + b.team.conference + ')');
  X.update(s, a.id, null, { region: 'Region A' });
  var r = X.approve(s, a.id);
  ok(r.ok, 'approved ' + JSON.stringify(r.errors || {}));
  var S = a.inaugural, st = X.structure(s, S);
  ok(!st.issues.some(function (i) { return i.kind === 'empty'; }), 'no “division would have no teams” blocks: ' + st.issues.map(function (i) { return i.text; }).join(' | '));
  ok(st.conferences.every(function (c) { return !c.divisions.length; }), 'structure: neither conference uses divisions');
  var conf = a.team.conference, other = conf === 'east' ? 'west' : 'east';
  var sug = X.suggestRealignment(s, S);
  ok(Object.keys(sug).every(function (id) { return /^none:/.test(sug[id]); }), 'the suggested realignment adds no divisions: ' + JSON.stringify(sug));
  var mover = s.teams.filter(function (t) { return t.conference === conf; })[0];
  var plan = {}; plan[mover.id] = 'none:' + other;
  var set = X.setRealignment(s, S, plan, 'user');
  ok(set.ok, 'a team can be planned into the other conference with no division ' + JSON.stringify(set.errors));
  var mv = X.structure(s, S).plan.moves;
  ok(mv.length === 1 && mv[0].to === 'none:' + other && X.slotName(mv[0].to) === 'No division (' + F.conference(other).name + ')', 'the planned move reads “' + (mv[0] && X.slotName(mv[0].to)) + '”');
  var ap = X.applyRealignment(s, S);
  var moved = s.teams.filter(function (t) { return t.id === mover.id; })[0];
  ok(ap.applied && moved.conference === other && moved.division === null, 'applied: the team plays in the ' + other + ' with no division');
  ok(s.news.items.some(function (n) { return /play with no division/.test(n.body || ''); }), 'the realignment news reads “play with no division”');
  ok(!valid(s), 'the save validates ' + valid(s));
  // a league with divisions still gets the usual checks
  var d = create(T.defaultLeague(), {}, 'Divisions');
  ok(X.structure(d, d.calendar.seasonYear + 1).conferences.every(function (c) { return c.divisions.length === 3; }), 'a league with divisions keeps its division checks');
})();

/* --- E ---------------------------------------------------------------------------------------- */
console.log('E) Team Management and commissioner plans');
(function () {
  var q = create(T.defaultLeague(), {}, 'Strict'), qt = q.teams[3];
  var qr = D.updateTeam(q, Object.assign(T.copy(D.editableTeams(q).filter(function (x) { return x.id === qt.id; })[0]), { division: null }));
  ok(!qr.ok && /no division/.test(qr.errors.division || '') && qt.division !== null, 'with explicit division quotas the move is refused on the Division field: ' + qr.errors.division);
  var s = create(T.defaultLeague(), { schedulingMethod: 'balanced' }, 'Edit');
  var t = s.teams[3], ed = D.editableTeams(s).filter(function (x) { return x.id === t.id; })[0];
  var r = D.updateTeam(s, Object.assign(T.copy(ed), { division: null }));
  ok(r.ok && t.division === null && t.conference === ed.conference && r.changed.indexOf('division') !== -1, 'a team moves to No division (keeps the ' + t.conference + ')');
  ok(s.league.divisions.filter(function (d) { return d.id === ed.division; })[0].teamIds.indexOf(t.id) === -1, 'its old division no longer lists it');
  ok(!valid(s), 'the save validates ' + valid(s));
  var w = t.conference === 'east' ? 'west' : 'east';
  var r2 = D.updateTeam(s, Object.assign(T.copy(D.editableTeams(s).filter(function (x) { return x.id === t.id; })[0]), { division: null, conference: w }));
  ok(r2.ok && t.conference === w && t.division === null, 'and to No division in the other conference');
  var r3 = D.updateTeam(s, Object.assign(T.copy(D.editableTeams(s).filter(function (x) { return x.id === t.id; })[0]), { division: ed.division }));
  ok(r3.ok && t.division === ed.division && t.conference === ed.conference, 'and back into its division');
  var C = require(R + '/scripts/commissioner.js');
  ok(C.isValid({ enabled: true, log: [], teamPlans: { x: { city: 'A', population: 1000000, division: null, conference: 'west', date: '2026-10-01' } } }), 'a commissioner plan with no division is a valid store entry');
})();

console.log((fails ? fails + ' of ' + total + ' check(s) FAILED' : 'All ' + total + ' no-division checks passed') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
