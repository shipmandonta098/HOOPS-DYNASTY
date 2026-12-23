/* ==========================================================================
   HOOPS DYNASTY — personnel generation over simulated seasons (scripts/personnel.js)
   Usage: node tools/validate-personnel-seasons.js        (slow: about 3–5 minutes)

   A league set to players 75% women, coaches 40% women and owners 50% women plays three
   full seasons through every offseason (retirements, draft, free agency, the coaching
   pool's rollover). Checks:
     A) everyone generated after creation (draftees, undrafted rookies, free agents) lands
        near the Players setting; nothing falls back to male-only after the first season
     B) the coaching-candidate inflow (generated candidates plus former players who went
        into coaching) lands near the Coaches setting
     C) nobody who already existed changes: gender, name and portrait stay the same
     D) a mid-dynasty change (Players → Male) affects only people generated afterwards
     E) a Male Coaches setting keeps former women players out of coaching
   ========================================================================== */
'use strict';
var path = require('path');
var R = path.join(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var G = require(R + '/scripts/game-sim.js');
var Co = require(R + '/scripts/coaches.js');

var fails = 0, checks = 0, t0 = Date.now();
function ok(c, msg) { checks++; if (!c) { fails++; console.log('  FAIL ' + msg); } else console.log('  ok   ' + msg); }
function section(t) { console.log('\n' + t); }
function fem(list) { return list.filter(function (x) { return x.gender === 'F'; }).length; }
function share(list) { return list.length ? fem(list) / list.length : NaN; }
function pct(x) { return (100 * x).toFixed(1) + '%'; }
function coaches(s) { return Object.keys(s.coaches.items).map(function (k) { return s.coaches.items[k]; }); }
function everyone(s) { return s.players.concat(s.freeAgents || [], s.retiredPlayers || []); }
function playSeason(s) {
  var days = 0;
  while (s.calendar.phase !== 'offseason' && days < 500) { G.advanceDay(s); days++; }
  if (s.gmOffice) s.gmOffice.fired = null;   // the user GM's job isn't under test (as in validate-development.js)
  var r = G.startNextSeason(s);
  if (!(r && r.started)) console.log('  (season did not start: ' + JSON.stringify(r && r.reason) + ', phase ' + s.calendar.phase + ', after ' + days + ' days)');
  return r && r.started;
}

var rules = Object.assign({}, D.DEFAULT_RULES, { playerGender: 'custom', playerFemalePct: 75, coachGender: 'custom', coachFemalePct: 40, ownerGender: 'custom', ownerFemalePct: 50 });
var s = D.createDynasty({ leagueName: 'Personnel Seasons', gmName: 'Personnel Seasons', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'personnel-seasons', rules: rules }, F);

var startPeople = {}, startCoaches = {};
everyone(s).forEach(function (p) { startPeople[p.id] = { g: p.gender, n: p.firstName + ' ' + p.lastName, portrait: JSON.stringify(p.portrait) }; });
coaches(s).forEach(function (c) { startCoaches[c.id] = { g: c.gender, n: c.firstName + ' ' + c.lastName }; });
console.log('created: ' + s.players.filter(function (p) { return p.teamId; }).length + ' rostered players (' + pct(share(s.players.filter(function (p) { return p.teamId; }))) + ' women), owners ' + fem(s.owners) + '/' + s.owners.length + ' women');

var perSeason = [];
for (var k = 0; k < 3; k++) {
  var before = {};
  everyone(s).forEach(function (p) { before[p.id] = true; });
  var cBefore = {};
  coaches(s).forEach(function (c) { cBefore[c.id] = true; });
  var started = playSeason(s);
  var newPeople = everyone(s).filter(function (p) { return !before[p.id]; });
  var newCoaches = coaches(s).filter(function (c) { return !cBefore[c.id]; });
  perSeason.push({ year: s.calendar.seasonYear, started: started, people: newPeople, coaches: newCoaches });
  console.log('season ' + (k + 1) + ' → ' + s.calendar.seasonYear + ': started ' + started + ', ' + newPeople.length + ' new players (' + pct(share(newPeople)) + ' women), ' +
    newCoaches.length + ' new coaching candidates (' + newCoaches.filter(function (c) { return c.source === 'former-player'; }).length + ' former players; ' + pct(share(newCoaches)) + ' women) · ' + Math.round((Date.now() - t0) / 1000) + 's');
}

section('A) players generated after creation follow the Players setting (75% women)');
var allNew = [].concat.apply([], perSeason.map(function (x) { return x.people; }));
ok(perSeason.every(function (x) { return x.started; }), 'three seasons played through every offseason');
ok(allNew.length >= 150, allNew.length + ' players generated over three offseasons (draft classes, undrafted rookies, free agents)');
ok(Math.abs(share(allNew) - 0.75) <= 0.07, 'women among them: ' + pct(share(allNew)) + ' (target 75%, long-run)');
ok(perSeason.every(function (x) { return x.people.length && share(x.people) > 0.6; }), 'every offseason keeps generating women (no fallback to male-only): ' + perSeason.map(function (x) { return pct(share(x.people)); }).join(', '));
var drafted = allNew.filter(function (p) { return p.draft && p.draft.year; });
ok(drafted.length > 0 && Math.abs(share(drafted) - 0.75) <= 0.1, 'draft classes: ' + pct(share(drafted)) + ' women of ' + drafted.length);

section('B) the coaching-candidate inflow follows the Coaches setting (40% women)');
var inflow = [].concat.apply([], perSeason.map(function (x) { return x.coaches; }));
var former = inflow.filter(function (c) { return c.source === 'former-player'; }), gen = inflow.filter(function (c) { return c.source !== 'former-player'; });
ok(former.length > 0, former.length + ' former players went into coaching (' + pct(share(former)) + ' women: the player population, not the setting)');
ok(gen.length > 0, gen.length + ' generated candidates (' + pct(share(gen)) + ' women)');
ok(Math.abs(share(inflow) - 0.4) <= 0.12, 'the whole inflow: ' + pct(share(inflow)) + ' women of ' + inflow.length + ' (target 40%)');
ok(Co.available(s).filter(function (c) { return (c.role || 'head') === 'head'; }).length >= 8, 'the head-coach pool never runs dry');

section('C) nobody who already existed changed');
var changed = everyone(s).filter(function (p) { var o = startPeople[p.id]; return o && (o.g !== p.gender || o.n !== p.firstName + ' ' + p.lastName || o.portrait !== JSON.stringify(p.portrait)); });
var cChanged = coaches(s).filter(function (c) { var o = startCoaches[c.id]; return o && (o.g !== c.gender || o.n !== c.firstName + ' ' + c.lastName); });
ok(!changed.length, 'players: gender, name and portrait unchanged (' + Object.keys(startPeople).length + ' checked)' + (changed.length ? ' — ' + changed[0].id : ''));
ok(!cChanged.length, 'coaches: gender and name unchanged');

section('D) a mid-dynasty change affects only people generated afterwards');
var ch = D.changeRules(s, Object.assign({}, s.league.rules, { playerGender: 'male' }));
ok(ch.ok, 'Players → Male accepted (timing: anytime)');
var mark = {}, established = (s.draft.prospects || []).slice();   // the current class (scripts/draft.js), revealed at the last rollover
everyone(s).concat(s.draft.prospects || []).forEach(function (p) { mark[p.id] = p.gender; });
playSeason(s);
var drafted4 = everyone(s).filter(function (p) { return p.id in mark && established.some(function (e) { return e.id === p.id; }); });
var newClass = (s.draft.prospects || []).filter(function (p) { return !(p.id in mark); });
var newFA = everyone(s).filter(function (p) { return !(p.id in mark); });
ok(established.length > 0 && fem(drafted4) > 0, 'the draft class already revealed before the change is not regenerated: ' + fem(drafted4) + ' of its ' + drafted4.length + ' players are women');
ok(newClass.length > 0 && fem(newClass) === 0, 'the next class, generated after the change: ' + newClass.length + ' prospects, all men');
ok(fem(newFA) === 0, newFA.length + ' other players generated after the change (free agents): all men');
ok(everyone(s).filter(function (p) { return p.id in mark && mark[p.id] !== p.gender; }).length === 0, 'everyone generated before keeps their gender (' + fem(everyone(s).filter(function (p) { return p.id in mark; })) + ' women still in the league)');
ok(D.validateDynasty(s).valid, 'valid save after four seasons');

section('E) a Male Coaches setting keeps former women players out of coaching');
var probe = JSON.parse(JSON.stringify(s));
probe.league.rules.coachGender = 'male';
var woman = probe.players.filter(function (p) { return p.gender === 'F'; })[0];
var keen = Object.assign({}, woman, { id: woman.id + '-keen', traits: Object.assign({}, woman.traits, { leadership: 100, workEthic: 100, volatility: 0 }), mental: Object.assign({}, woman.mental, { iq: 100 }) });
ok(Co.considerCoaching(probe, keen, probe.calendar.currentDate) === null, 'a former woman player does not enter coaching under Male (a custom share would admit her)');

console.log('\n' + (checks - fails) + '/' + checks + ' checks passed in ' + Math.round((Date.now() - t0) / 1000) + 's' + (fails ? ' — ' + fails + ' FAILED' : ''));
process.exit(fails ? 1 : 0);
