#!/usr/bin/env node
/* League Events — tragic death events and memorials (scripts/deaths.js, scripts/life-rules.js).
   A. rules: defaults (off, 0.02%), limits, labels, validateRules, schema 69 → 70
   B. off / 0%: nothing rolled and no store; the eligible population and the estimate
   C. frequency: the annual rate lands on its expectation (daily shares); spread over the calendar;
      each group on its own (players / retired / coaches / owners); prospects, minors and retired players
      past 75 are never eligible; nobody dies twice
   D. an active player: Deceased, archived (never deleted), off the roster and the trade block, the
      contract ends ('passed-away', no 'retired' transaction), cap payroll drops, no pay after, career
      stats and family links kept, can't be signed or traded, Hall of Fame eligible after the wait
      (never automatically a member), an active pregnancy ends
   E. a coach: the best assistant becomes interim head coach; CPU teams name a permanent head coach and
      refill the staff after the season; the user's team decides; an assistant's spot
   F. an owner: a successor keeps the franchise's objectives and the GM's standing; the late owner's
      record is kept
   G. memorials: announcement, tributes (current team; franchises with 3+ recorded seasons or a title),
      a moment of silence at the team's next home game; one story per key; respectful wording
   H. the memorial notification: significant events only, shown once
   I. prospective, save / load, no rerolls, a date processed once
   J. full simulation (dual and single calendar years): nobody plays after passing away, CPU rosters
      stay legal, the save validates
   K. 40 years (process only, with retirements and new classes): frequency, retired ages, records
   node tools/validate-deaths.js */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var Dr = require(R + '/scripts/draft.js');
var X = require(R + '/scripts/deaths.js');
var LR = require(R + '/scripts/life-rules.js');
var K = require(R + '/scripts/contracts.js');
var T = require(R + '/scripts/trades.js');
var C = require(R + '/scripts/coaches.js');
var St = require(R + '/scripts/coaching-staff.js');
var HOF = require(R + '/scripts/hall-of-fame.js');
var Fam = require(R + '/scripts/family.js');
var M = require(R + '/scripts/maternity.js');
var RT = require(R + '/scripts/retirement.js');
var Sim = require(R + '/scripts/game-sim.js');
var S = require(R + '/scripts/season.js');

var checks = 0, fails = 0, t0 = Date.now();
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function create(seed, rules) {
  return D.createDynasty({ leagueName: 'Memorial Check', gmName: 'Memorial Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: seed,
    rules: Object.assign({}, D.DEFAULT_RULES, rules || {}) }, F);
}
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function run(save, from, n) { var d = from; for (var i = 0; i < n; i++) { X.process(save, d); d = S.addDays(d, 1); } return d; }
function txs(save, type) { var t = save.transactions; var items = t ? (Array.isArray(t.items) ? t.items : Object.keys(t.items || {}).map(function (k) { return t.items[k]; })) : []; return items.filter(function (x) { return x.type === type; }); }
function news(save, re) { return save.news.items.filter(function (n) { return re.test(n.eventKey || ''); }); }
// a few retired players for the eligible pool (the real retirement path, at the start of the league)
function retireSome(save, n) {
  var list = save.players.slice().sort(function (a, b) { return b.age - a.age; }).slice(0, n);
  list.forEach(function (p) { RT.retire(save, p, save.calendar.currentDate, { seasonYear: save.calendar.seasonYear }); });
}

console.log('A) rules');
(function () {
  var d = LR.normalize({});
  ok(d.deathEvents === 'off' && d.deathRate === 0.02 && d.deathPlayers === 'on' && d.deathRetired === 'on' && d.deathCoaches === 'on' && d.deathOwners === 'on', 'defaults: off, 0.02% a year, every group eligible');
  ok(LR.validate({ deathRate: 5.01 }).length === 1 && LR.validate({ deathRate: 0.015 }).length === 1 && LR.validate({ deathRate: 0.05 }).length === 0, 'rate: 0–5%, two decimals');
  ok(LR.validate({ deathOwners: 'maybe' })[0].key === 'deathOwners', 'groups are on / off');
  ok(D.ruleValueLabel('deathRate', 0.02) === '0.02%' && D.ruleValueLabel('deathEvents', 'off') === 'Off', 'labels');
  var v = D.validateRules(Object.assign({}, D.DEFAULT_RULES, { deathEvents: 'on', deathRate: '0.5', deathCoaches: 'off' }));
  ok(v.valid && v.values.deathEvents === 'on' && v.values.deathRate === 0.5 && v.values.deathCoaches === 'off', 'validateRules keeps the values');
  ok(LR.MATERNITY_KEYS.indexOf('deathRate') === -1 && LR.DEATH_KEYS.length === 6, 'death keys are their own group (League Events)');
  var s = create('dth-mig', {}), old = clone(s);
  old.schemaVersion = 69; LR.DEATH_KEYS.forEach(function (k) { delete old.league.rules[k]; }); delete old.deaths;
  var m = D.migrate(old);
  ok(m.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION === 70 && LR.DEATH_KEYS.every(function (k) { return m.league.rules[k] === LR.DEFAULTS[k]; }) && D.validateDynasty(m).valid,
    'schema 69 → 70: defaults (off), the save validates');
})();

console.log('B) off / 0% / population');
(function () {
  var off = create('dth-off', { deathRate: 5 }), zero = create('dth-zero', { deathEvents: 'on', deathRate: 0 });
  run(off, off.calendar.currentDate, 60); run(zero, zero.calendar.currentDate, 60);
  ok(!off.deaths && !X.events(off).length, 'off (the default), even at 5%: no events and no store');
  ok(!X.events(zero).length, 'on at 0%: no events');
  var s = create('dth-pop', { deathEvents: 'on' }), c = X.eligibleCounts(s);
  ok(c.player === s.players.length + s.freeAgents.length && c.owner === s.teams.length && c.coach > s.teams.length && c.total === c.player + c.retired + c.coach + c.owner,
    'eligible today: ' + c.player + ' players, ' + c.retired + ' retired, ' + c.coach + ' coaches, ' + c.owner + ' owners');
  var c2 = X.eligibleCounts(s, null, { deathPlayers: 'off', deathCoaches: 'off' });
  ok(c2.player === 0 && c2.coach === 0 && c2.owner === c.owner, 'the estimate follows the eligible groups');
  ok(Math.abs(X.expectedPerYear(0.02, c.total) - c.total * 0.0002) < 1e-12, 'expected per year = rate × population');
})();

console.log('C) frequency and eligibility');
var Q = create('dth-q', { deathEvents: 'on', deathRate: 5 });
retireSome(Q, 30);
(function () {
  var d = Q.calendar.currentDate, exp = 0, q = LR.daily(0.05), months = {};
  for (var i = 0; i < 2 * 365; i++) { exp += X.eligible(Q, d).length * q; X.process(Q, d); d = S.addDays(d, 1); }
  var ev = X.events(Q);
  ev.forEach(function (e) { months[e.date.slice(5, 7)] = 1; });
  ok(Math.abs(ev.length - exp) <= Math.max(3 * Math.sqrt(exp), 0.15 * exp), '5% a year: ' + ev.length + ' events vs ' + exp.toFixed(1) + ' expected over 2 years');
  ok(Object.keys(months).length >= 10, 'events across the calendar (' + Object.keys(months).length + ' months)');
  var kinds = {}; ev.forEach(function (e) { kinds[e.kind] = (kinds[e.kind] || 0) + 1; });
  ok(kinds.player > 0 && kinds.coach > 0 && kinds.owner > 0, 'players, coaches and owners all affected (' + JSON.stringify(kinds) + ')');
  var ids = {}, dup = false; ev.forEach(function (e) { var k = e.kind === 'retired' ? 'player' : e.kind; if (ids[k + e.personId]) dup = true; ids[k + e.personId] = 1; });
  ok(!dup, 'nobody dies twice');
  var ages = ev.filter(function (e) { return e.age != null; }).every(function (e) { return e.age >= 18 && (e.kind !== 'retired' || e.age <= 75); });
  ok(ages, 'ages: 18+, retired players at most 75');
  // groups one at a time
  ['deathPlayers', 'deathRetired', 'deathCoaches', 'deathOwners'].forEach(function (k) {
    var r = { deathEvents: 'on', deathRate: 5, deathPlayers: 'off', deathRetired: 'off', deathCoaches: 'off', deathOwners: 'off' }; r[k] = 'on';
    var s = create('dth-g-' + k, r); retireSome(s, 30);
    // 30 owners (or retired players) at 5% is 1.5 a year: four years so an empty run is improbable
    var years = k === 'deathRetired' || k === 'deathOwners' ? 4 : 1;
    run(s, s.calendar.currentDate, 365 * years);
    var want = { deathPlayers: 'player', deathRetired: 'retired', deathCoaches: 'coach', deathOwners: 'owner' }[k];
    var e2 = X.events(s);
    ok(e2.length > 0 && e2.every(function (e) { return e.kind === want; }), LR.LABELS[k] + ' only: ' + e2.length + ' events, all ' + want);
  });
  var s = create('dth-elig', { deathEvents: 'on' }), d0 = s.calendar.currentDate;
  var old = clone(s.players[0]); old.id = 'pl-old'; old.birthDate = S.addDays(d0, -76 * 366); old.retired = true; old.retiredDate = d0; s.retiredPlayers = (s.retiredPlayers || []).concat([old]);
  var kid = clone(s.players[1]); kid.id = 'pl-kid'; kid.birthDate = S.addDays(d0, -17 * 365); s.freeAgents.push(kid);
  var el = X.eligible(s, d0).map(function (x) { return x.id; });
  ok(el.indexOf('pl-old') === -1 && el.indexOf('pl-kid') === -1 && !(s.draft.prospects || []).some(function (p) { return el.indexOf(p.id) !== -1; }), 'never eligible: retired players past 75, minors, draft prospects');
})();

console.log('D) an active player');
var A = create('dth-a', { deathEvents: 'on', playerGender: 'female', lifePregnancyRate: 100 });
var A0 = A.calendar.currentDate;
(function () {
  var team = A.teams.filter(function (t) { return t.id !== A.userTeamId; })[0].id;
  var p = A.players.filter(function (q) { return q.teamId === team && K.activeContract(A, q.id); }).sort(function (a, b) { return b.overall - a.overall; })[0];
  M.process(A, A0);                                   // she is expecting (every eligible player announces at 100%)
  var mev = M.eventsOf(A, p.id)[0];
  var d = S.addDays(A0, 3), c = K.activeContract(A, p.id), Y = A.calendar.seasonYear, hit = K.yearFor(c, Y).capHit;
  A.calendar.currentDate = d;
  var before = K.teamPayroll(A, team), fam0 = JSON.stringify(A.family.links.filter(function (l) { return l.a === p.id || l.b === p.id; }));
  A.trades.block.players.push(p.id);
  var cs0 = JSON.stringify((A.careerStats.players || {})[p.id] || []);
  var e = X.die(A, 'player', p.id, d);
  var arch = A.retiredPlayers.filter(function (q) { return q.id === p.id; })[0];
  ok(e && arch && arch.deceased && arch.deceased.date === d && arch.retirement.deceased && X.isDeceased(A, p.id), 'status Deceased: archived with the date, never deleted');
  ok(!A.players.concat(A.freeAgents).some(function (q) { return q.id === p.id; }) && A.trades.block.players.indexOf(p.id) === -1, 'off the roster, the pool and the trade block');
  ok(!Object.keys(A.lineups[team] || {}).some(function (k) { return A.lineups[team][k] === p.id; }), 'out of the lineup');
  var c2 = K.contractsOf(A, p.id).slice(-1)[0];
  ok(c2.status === 'terminated' && c2.endReason === 'deceased' && !K.activeContract(A, p.id), 'the contract ends (terminated, reason deceased)');
  ok(txs(A, 'passed-away').some(function (t) { return t.playerIds[0] === p.id; }) && !txs(A, 'retired').some(function (t) { return t.playerIds[0] === p.id; }), 'a passed-away transaction, never a retirement');
  ok(before - K.teamPayroll(A, team) === hit, 'the cap payroll drops by the cap hit');
  var paid0 = K.yearFor(c2, Y).paid || 0; K.accrueTo(A, S.addDays(d, 200));
  ok((K.yearFor(c2, Y).paid || 0) === paid0, 'nothing paid after the date');
  ok(JSON.stringify(((A.careerStats.players || {})[p.id]) || []) === cs0, 'career statistics untouched');
  ok(JSON.stringify(A.family.links.filter(function (l) { return l.a === p.id || l.b === p.id; })) === fam0, 'family links kept');
  var deal = { teams: [team, A.userTeamId], assets: [{ kind: 'player', playerId: p.id, from: team, to: A.userTeamId }] };
  var tv = T.validate(A, deal);
  ok(!tv.ok || (tv.errors || []).length, 'can’t be traded');
  ok(!A.freeAgents.some(function (q) { return q.id === p.id; }), 'can’t be signed (never in the pool)');
  var first = HOF.firstEligibleClass(A, arch);
  ok(first != null && !HOF.isMember(A, p.id) && HOF.isEligible(A, arch, first) && !HOF.isEligible(A, arch, first - 1), 'Hall of Fame: eligible after the usual wait, never automatic (class ' + first + ')');
  ok(!mev || (mev.cancelled === d && M.status(A, arch, S.addDays(d, 1)) === null), 'an active pregnancy ends');
  ok(D.validateDynasty(A).valid, 'the save validates');
})();

console.log('E) coaches');
(function () {
  var s = create('dth-c', { deathEvents: 'on' }), d = s.calendar.currentDate;
  var cpu = s.teams.filter(function (t) { return t.id !== s.userTeamId; })[1].id, head = C.forTeam(s, cpu), cand = St.interimCandidate(s, cpu);
  var e = X.die(s, 'coach', head.id, d), now = C.forTeam(s, cpu);
  ok(head.status === 'deceased' && now.id === cand.id && now.interim && e.role === 'head coach', 'the best assistant is interim head coach');
  ok(e.followUp && e.followUp.due === S.addDays(S.dates(s.calendar.seasonYear).offseason, 14), 'CPU team: a permanent hire is due after the season (' + e.followUp.due + ')');
  var mine = C.forTeam(s, s.userTeamId), e2 = X.die(s, 'coach', mine.id, d);
  ok(!e2.followUp && C.forTeam(s, s.userTeamId).interim, 'the user’s team: an interim, and the user decides');
  var as = St.assistants(s, cpu)[0], e3 = X.die(s, 'coach', as.id, d);
  ok(e3.role === 'assistant coach' && St.assistants(s, cpu).length === 1, 'an assistant’s spot opens');
  var x = clone(s); x.deaths.last = S.addDays(e.followUp.due, -1); x.league.rules.deathEvents = 'off';
  X.process(x, e.followUp.due);
  ok(!C.forTeam(x, cpu).interim && St.assistants(x, cpu).length === St.ASSISTANTS_PER_TEAM, 'after the season: a permanent head coach and a full staff');
  ok(C.forTeam(x, s.userTeamId).interim, 'the user’s team is never changed for the user');
  ok(D.validateDynasty(s).valid && D.validateDynasty(x).valid && C.isValid(x) && St.isValid(x), 'saves validate (coaches too)');
})();

console.log('F) owners');
(function () {
  var s = create('dth-o', { deathEvents: 'on' }), d = s.calendar.currentDate;
  var o = s.owners.filter(function (x) { return x.teamId === s.userTeamId; })[0]; o.confidence = 61;
  var e = X.die(s, 'owner', o.id, d), n = s.owners.filter(function (x) { return x.teamId === s.userTeamId; })[0];
  ok(n.id !== o.id && n.name !== o.name && n.confidence === 61 && JSON.stringify(n.expectations) === JSON.stringify(o.expectations) && n.personality === o.personality,
    'a successor keeps the objectives, personality and the GM’s standing (' + o.name + ' → ' + n.name + ')');
  ok(e.owner && e.owner.name === o.name && n.succeeded && n.succeeded.ownerId === o.id && s.owners.length === s.teams.length, 'the late owner’s record is kept');
  var s2 = create('dth-o', { deathEvents: 'on' }), o2 = s2.owners.filter(function (x) { return x.teamId === s2.userTeamId; })[0];
  X.die(s2, 'owner', o2.id, d);
  ok(s2.owners.filter(function (x) { return x.teamId === s2.userTeamId; })[0].name === n.name, 'the successor is the same on every run (seeded)');
  ok(D.validateDynasty(s).valid, 'the save validates');
})();

console.log('G) memorials');
(function () {
  var s = create('dth-m', { deathEvents: 'on' }), d0 = s.calendar.currentDate;
  // a retired player with 3 recorded seasons for one franchise and one for another
  var p = s.players.filter(function (q) { return q.teamId && q.teamId !== s.userTeamId; })[0], t1 = p.teamId, t2 = s.userTeamId;
  RT.retire(s, p, d0, { seasonYear: s.calendar.seasonYear });
  var Y = s.calendar.seasonYear;
  s.careerStats.players[p.id] = [Y - 3, Y - 2, Y - 1].map(function (y) { return { seasonYear: y, competition: 'regular', teamId: t1, g: 60 }; }).concat([{ seasonYear: Y, competition: 'regular', teamId: t2, g: 10 }]);
  var e = X.die(s, 'retired', p.id, d0);
  ok(e.tributes.length === 1 && e.tributes[0].teamId === t1 && e.tributes[0].seasons === 3, 'tributes: franchises with 3+ recorded seasons (not a short stint)');
  ok(news(s, new RegExp('^story:death:' + e.id + '$')).length === 1 && news(s, new RegExp('^story:death-tribute:' + e.id + ':')).length === 1, 'an announcement and a tribute story');
  var games = s.schedule.seasons[Y].games.filter(function (g) { return g.homeId === t1 && g.phase !== 'preseason' && g.date > d0; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  run(s, S.addDays(d0, 1), S.daysBetween(d0, games[0].date));
  var sil = news(s, new RegExp('^story:death-silence:' + e.id + ':' + t1));
  ok(sil.length === 1 && sil[0].date === games[0].date && e.tributes[0].silence === games[0].date && /will honor former franchise great .+ before tonight’s game\.$/.test(sil[0].headline),
    'a moment of silence the morning of the team’s next home game: "' + (sil[0] && sil[0].headline) + '"');
  run(s, S.addDays(games[0].date, 1), 30);
  ok(news(s, /^story:death-silence:/).length === 1, 'once');
  // an active player: their team's tribute
  var q = s.players.filter(function (x) { return x.teamId === s.userTeamId; })[0], e2 = X.die(s, 'player', q.id, S.addDays(d0, 40));
  ok(e2.tributes.some(function (tr) { return tr.teamId === s.userTeamId; }) && e2.significant, 'an active player: the team’s tribute; significant');
  var all = s.news.items.filter(function (n) { return n.category === 'memorial'; });
  ok(all.every(function (n) { return !/accident|crash|killed|suicide|overdose|illness|disease|cause|tragic|shocking|horrific|sudden/i.test(n.headline + ' ' + n.body); }), 'respectful wording: no circumstances or sensational words (' + all.length + ' stories)');
  ok(/^The basketball community mourns the passing of /.test(all[0].headline), 'announcement: "' + all[0].headline + '"');
  ok(require(R + '/scripts/news.js').CATEGORIES.memorial === 'In Memoriam', 'its own news category');
  var keys = {}, dup = false; s.news.items.forEach(function (n) { if (keys[n.eventKey]) dup = true; keys[n.eventKey] = 1; });
  ok(!dup, 'one story per key');
})();

console.log('H) the memorial notification');
(function () {
  var s = create('dth-n', { deathEvents: 'on' }), d = s.calendar.currentDate;
  var fa = s.freeAgents.filter(function (p) { return p.age >= 18; })[0];
  var e1 = X.die(s, 'player', fa.id, d);
  ok(!e1.significant && !X.pendingNotice(s).length, 'a free agent without major honors: news only, no notification');
  var o = s.owners[3], e2 = X.die(s, 'owner', o.id, d);
  ok(X.pendingNotice(s).length === 1 && X.pendingNotice(s)[0].id === e2.id, 'an owner: a notification');
  X.markSeen(s, [e2.id]);
  ok(!X.pendingNotice(s).length, 'shown once');
})();

console.log('I) prospective, save / load, no rerolls');
(function () {
  var a = create('dth-det', { deathEvents: 'on', deathRate: 5 }), b = create('dth-det', { deathEvents: 'on', deathRate: 5 }), d0 = a.calendar.currentDate;
  run(a, d0, 300);
  var mid = run(b, d0, 150), re = JSON.parse(JSON.stringify(b));
  run(re, mid, 150);
  ok(JSON.stringify(X.events(a)) === JSON.stringify(X.events(re)) && X.events(a).length > 0, 'same seed, saved and reloaded halfway: identical events (' + X.events(a).length + ')');
  var n = X.events(a).length, last = a.deaths.last;
  X.process(a, last); X.process(a, S.addDays(last, -40));
  ok(X.events(a).length === n, 'a date already processed is never rolled again');
  var e = X.events(a)[0], snap = JSON.stringify(e);
  a.league.rules.deathEvents = 'off'; a.league.rules.deathRate = 0;
  run(a, S.addDays(last, 1), 30);
  ok(X.events(a).length === n && JSON.stringify(X.events(a)[0]) === snap && X.isDeceased(a, e.kind === 'player' || e.kind === 'retired' ? e.personId : '') === (e.kind === 'player' || e.kind === 'retired'),
    'turning events off later never undoes a past event');
  ok(D.validateDynasty(a).valid && X.isValid(a.deaths), 'the save validates');
})();

console.log('J) full simulation');
function simulate(tag, rules, n) {
  var s = create('dth-sim-' + tag, Object.assign({ deathEvents: 'on', deathRate: 3 }, rules));
  for (var i = 0; i < n; i++) Sim.advanceDay(s);
  return s;
}
[['dual', {}, 220], ['single', { calendarFormat: 'single', seasonGames: 40, divisionGames: 'auto', conferenceGames: 'auto', openingDate: '05-15', tradeDeadlineDate: '07-25' }, 200]].forEach(function (c) {
  var s = simulate(c[0], c[1], c[2]), ev = X.events(s);
  var dead = s.retiredPlayers.filter(function (p) { return p.deceased; });
  var played = dead.filter(function (p) { return (p.condition && p.condition.log || []).some(function (l) { return l.m > 0 && l.d >= p.deceased.date; }); });
  ok(ev.length > 0 && !played.length && !s.players.concat(s.freeAgents).some(function (p) { return p.deceased; }), c[0] + ': ' + ev.length + ' events (' + dead.length + ' players); nobody played after passing away');
  var lineups = Object.keys(s.lineups || {}).every(function (t) { return Object.keys(s.lineups[t]).every(function (k) { return !dead.some(function (p) { return p.id === s.lineups[t][k]; }); }); });
  ok(lineups, c[0] + ': no lineup holds a player who passed away');
  ok(s.news.items.some(function (n) { return n.category === 'memorial'; }), c[0] + ': memorial news');
  ok(D.validateDynasty(s).valid, c[0] + ': the save validates');
});

console.log('K) 40 years (process only)');
(function () {
  var s = create('dth-long', { deathEvents: 'on', deathRate: 0.5 });
  var d = s.calendar.currentDate, Y0 = s.calendar.seasonYear, exp = 0, q = LR.daily(0.005);
  for (var y = 0; y < 40; y++) {
    for (var i = 0; i < 365; i++) {
      if (i % 30 === 0) exp += X.eligible(s, d).length * q * Math.min(30, 365 - i);
      X.process(s, d); d = S.addDays(d, 1);
    }
    s.calendar.seasonYear = Y0 + y + 1; s.calendar.currentDate = d; s.draft.prospects = [];
    Dr.ensure(s);
    s.draft.prospects.forEach(function (p) { delete p.prospect; s.freeAgents.push(p); });
    s.draft.prospects = [];
    s.players.concat(s.freeAgents).filter(function (p) { return S.ageOn(p.birthDate, d) > 36; }).forEach(function (p) { RT.retire(s, p, d, { seasonYear: s.calendar.seasonYear }); });
  }
  var ev = X.events(s), kinds = {};
  ev.forEach(function (e) { kinds[e.kind] = (kinds[e.kind] || 0) + 1; });
  ok(Math.abs(ev.length - exp) <= Math.max(3 * Math.sqrt(exp), 0.15 * exp), '0.5% a year over 40 years: ' + ev.length + ' events vs ' + exp.toFixed(0) + ' expected (' + JSON.stringify(kinds) + ')');
  ok(kinds.retired > 0 && ev.filter(function (e) { return e.kind === 'retired'; }).every(function (e) { return e.age <= 75; }), 'retired players: rare, never past 75');
  var dead = s.retiredPlayers.filter(function (p) { return p.deceased; });
  // (a coach who was a retired player is recorded on both records)
  ok(dead.length >= (kinds.player || 0) + (kinds.retired || 0), 'every player who passed away is on record (' + dead.length + ')');
  ok(X.isValid(s.deaths) && Fam.isValid(s.family) && C.isValid(s) && St.isValid(s), 'the 40-year stores validate');
})();

console.log((fails ? fails + ' of ' + checks + ' checks FAILED' : 'ALL ' + checks + ' PASS') + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
process.exit(fails ? 1 : 0);
