#!/usr/bin/env node
/* Dev tool: free agency (scripts/free-agency.js).
     · the initial pool: size (about 2 per team), overall bands (normally 75 at
       most, 76–80 rare, never above 80), varied between dynasties, a valid save
     · status from the contracts (UFA; RFA only for an expired rookie deal,
       rights to the former team), demands inside the rule minimum / maximum
     · signing rules: roster spot (or a release), cap room, the minimum exception
       (minimum salary, 2 years at most), RFA rights; rejections and the cool-off
     · a signing: roster, contract, payroll, transaction log, news; the released
       player becomes a free agent; the save stays valid and survives
       export / import and the migration from schema 26
     · upcoming free agents: expiring deals and pending options, all real contracts
     · a full season and the offseason: options, expiring deals, CPU re-signings,
       rosters refilled to the roster size, no player in two places
     node tools/validate-free-agency.js [dynasties=12] */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var K = require('../scripts/contracts.js');
var FA = require('../scripts/free-agency.js');
var Rules = require('../data/contract-rules.js');

var N = Number(process.argv[2]) || 12;
var fails = 0;
function ok(c, m) { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; }
function mk(i) { return D.createDynasty({ leagueName: 'Free Agency League ' + i, gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-00' + (1 + i % 9) }, F); }
function valid(s) { var v = D.validateDynasty(s); if (!v.valid) console.log('       ', JSON.stringify(v.errors).slice(0, 300)); return v.valid; }

/* --- the initial pool ------------------------------------------------------------- */
console.log('Initial pool (' + N + ' dynasties)');
var all = [], tops = 0, firstIds = {}, sameNames = 0, saves = [];
for (var i = 0; i < N; i++) {
  var s = mk(i); saves.push(s);
  var pool = s.freeAgents;
  if (i === 0) ok(pool.length === Math.round(s.teams.length * FA.CONFIG.poolPerTeam), 'pool size ' + pool.length + ' for ' + s.teams.length + ' teams');
  ok(valid(s) && pool.every(function (p) { return p.teamId === null && p.fa && p.fa.source === 'initial'; }), 'dynasty ' + i + ': valid save, ' + pool.length + ' unsigned players');
  if (pool.some(function (p) { return p.overall > 75; })) tops++;
  var names = pool.map(function (p) { return p.firstName + ' ' + p.lastName; }).join();
  if (i === 0) firstIds = names; else if (names === firstIds) sameNames++;
  all = all.concat(pool.map(function (p) { return p.overall; }));
  ok(!pool.some(function (p) { return s.players.some(function (q) { return q.id === p.id; }); }), 'dynasty ' + i + ': free-agent ids don’t collide with rostered players');
}
function share(lo, hi) { return all.filter(function (v) { return v >= lo && v <= hi; }).length / all.length; }
var bands = FA.CONFIG.bands.map(function (b) { return b[0] + '–' + b[1] + ' ' + (100 * share(b[0], b[1])).toFixed(1) + '% (target ' + b[2] + '%)'; });
console.log('       ' + bands.join(' · '));
ok(Math.max.apply(null, all) <= 80 && Math.min.apply(null, all) >= 40, 'every overall 40–80 (max ' + Math.max.apply(null, all) + ')');
ok(share(76, 80) <= 0.04, '76+ is rare (' + (100 * share(76, 80)).toFixed(1) + '%)');
ok(share(75, 75) <= 0.03, 'exactly 75 is uncommon (' + (100 * share(75, 75)).toFixed(1) + '%)');
ok(share(50, 69) >= 0.6 && share(50, 69) <= 0.9, 'the bulk sits at 50–69 (' + (100 * share(50, 69)).toFixed(0) + '%)');
ok(tops < N || N < 4, 'a 76+ player isn’t guaranteed (' + tops + ' of ' + N + ' pools have one)');
ok(sameNames === 0, 'every dynasty gets a different pool');

/* --- status and demands ------------------------------------------------------------ */
console.log('Status and demands');
var s0 = saves[0], user = s0.userTeamId;
var rows = FA.available(s0, user);
ok(rows.every(function (r) { return r.status.type === 'UFA' && r.status.rightsTeamId === null; }), 'generated free agents are unrestricted');
ok(rows.every(function (r) { return r.demand.salary >= r.demand.minimum && r.demand.salary <= r.demand.maximum && r.demand.years >= 1 && r.demand.years <= 5; }), 'asking salary within the rule minimum / maximum, 1–5 years');
var distinct = {}, paid = rows.filter(function (r) { return !r.demand.isMinimum; });
paid.forEach(function (r) { distinct[r.demand.salary] = true; });
ok(paid.length >= 5 && Object.keys(distinct).length >= paid.length * 0.8, 'demands vary (' + Object.keys(distinct).length + ' different asks among ' + paid.length + ' above the minimum; ' +
  (rows.length - paid.length) + ' ask for the minimum, like most of the league’s rostered players under 65)');
var hi = rows.slice().sort(function (a, b) { return b.player.overall - a.player.overall; });
ok(hi[0].demand.salary > hi[hi.length - 1].demand.salary, 'better players ask for more');
ok(JSON.stringify(FA.demand(s0, hi[0].player)) === JSON.stringify(FA.demand(s0, hi[0].player)), 'a demand is stable (seeded)');
ok(rows.every(function (r) { return r.line === null; }), 'no stats for players who never played (shown as —)');

/* --- signing rules ---------------------------------------------------------------- */
console.log('Signing rules');
var ov = FA.overview(s0, user);
ok(ov.rosterCount === s0.league.rules.rosterSize && ov.spots === 0 && ov.cap === (s0.finances.config.salaryCap) && ov.minContract === Rules.minimumFor(0, ov.cap), 'overview: full roster, cap, limits from the rules');
var target = hi[0];
ok(FA.canSign(s0, user, target.player.id, target.demand.salary, target.demand.years).reason === 'roster-full', 'full roster: can’t sign without a release');
var mine = s0.players.filter(function (p) { return p.teamId === user; }).sort(function (a, b) { return a.overall - b.overall; });
var cut = mine[0].id;
var withCut = FA.canSign(s0, user, target.player.id, target.demand.salary, target.demand.years, { releaseId: cut });
ok(withCut.ok || withCut.reason === 'over-cap', 'releasing a player opens the spot (' + (withCut.exception || withCut.reason) + ')');
var minP = rows.filter(function (r) { return r.player.experience === 0; })[0] || rows[0];
var mn = Rules.minimumFor(minP.player.experience, ov.cap);
ok(FA.canSign(s0, user, minP.player.id, mn - 10000, 1, { releaseId: cut }).reason === 'below-minimum', 'below the minimum is refused');
ok(FA.canSign(s0, user, minP.player.id, mn, 6, { releaseId: cut }).reason === 'years', 'more than 5 years is refused');
// over the cap: an over-cap team gets the minimum exception only
var over = s0.teams.filter(function (t) { var o = FA.overview(s0, t.id); return o.capSpace < 0; })[0];
if (over) {
  var cutO = s0.players.filter(function (p) { return p.teamId === over.id; }).sort(function (a, b) { return a.overall - b.overall; })[0].id;
  ok(FA.canSign(s0, over.id, minP.player.id, mn + 2e6, 2, { releaseId: cutO }).reason === 'over-cap', 'over the cap: above the minimum is refused');
  ok(FA.canSign(s0, over.id, minP.player.id, mn, 2, { releaseId: cutO }).exception === 'minimum', 'over the cap: the minimum exception (2 years)');
  ok(FA.canSign(s0, over.id, minP.player.id, mn, 3, { releaseId: cutO }).reason === 'over-cap', 'the minimum exception stops at 2 years');
  ok(FA.affordable(s0, over.id, minP.player, { salary: mn, years: 1, minimum: mn }), '"you can afford" counts the minimum exception and ignores roster space');
} else ok(false, 'no over-cap team to test with');

/* --- negotiation ------------------------------------------------------------------- */
console.log('Negotiation');
var s1 = JSON.parse(JSON.stringify(s0));
// the team with the most cap room, so the offer is judged by the player, not refused by the cap
var rich = s1.teams.slice().sort(function (a, b) { return FA.overview(s1, b.id).capSpace - FA.overview(s1, a.id).capSpace; })[0].id;
var richCut = s1.players.filter(function (p) { return p.teamId === rich; }).sort(function (a, b) { return a.overall - b.overall; })[0].id;
var cheap = FA.available(s1, rich).filter(function (r) { return !r.demand.isMinimum; }).sort(function (a, b) { return b.player.overall - a.player.overall; })[0];
var lowball = Math.max(cheap.demand.minimum, Math.round(cheap.demand.salary * 0.5 / 10000) * 10000);
var r1 = FA.offer(s1, rich, cheap.player.id, { salary: lowball, years: cheap.demand.years, releaseId: richCut });
ok(!r1.accepted && r1.reason === 'rejected' && r1.note === 'far', 'half the asking price is turned down (' + r1.note + ')');
FA.offer(s1, rich, cheap.player.id, { salary: lowball, years: cheap.demand.years, releaseId: richCut });
var r3 = FA.offer(s1, rich, cheap.player.id, { salary: lowball, years: cheap.demand.years, releaseId: richCut });
ok(!r3.accepted && r3.until, 'after ' + FA.CONFIG.maxRejections + ' rejections he stops talking until ' + r3.until);
ok(FA.canSign(s1, rich, cheap.player.id, cheap.demand.salary, cheap.demand.years, { releaseId: richCut }).reason === 'cooldown', 'cool-off blocks new offers');
ok(s1.players.length === s0.players.length && s1.freeAgents.length === s0.freeAgents.length, 'rejections change no rosters');

var s2 = JSON.parse(JSON.stringify(s0));
var pick = FA.available(s2, user).filter(function (r) {
  var o = FA.overview(s2, user);
  return r.demand.salary * 1.15 <= o.capSpace + 1e6 || r.demand.isMinimum;
}).sort(function (a, b) { return b.player.overall - a.player.overall; })[0];
var payroll0 = K.teamPayroll(s2, user), news0 = s2.news.items.length, tx0 = s2.transactions.items.length;
var offerSal = pick.demand.isMinimum ? pick.demand.minimum : Math.min(pick.demand.maximum, Math.round(pick.demand.salary * 1.15 / 10000) * 10000);
var res = FA.offer(s2, user, pick.player.id, { salary: offerSal, years: pick.demand.years, releaseId: cut });
ok(res.accepted, 'a generous offer is accepted (' + (res.reason || 'signed') + ')');
if (res.accepted) {
  var signed = s2.players.filter(function (p) { return p.id === pick.player.id; })[0];
  ok(signed && signed.teamId === user && !signed.fa && !s2.freeAgents.some(function (p) { return p.id === pick.player.id; }), 'signed: on the roster, out of the pool');
  var c = K.activeContract(s2, pick.player.id);
  ok(c && c.teamId === user && c.years.length === pick.demand.years && c.years[0].salary === offerSal, 'contract: ' + pick.demand.years + ' years from ' + offerSal);
  ok(s2.players.filter(function (p) { return p.teamId === user; }).length === ov.rosterMax, 'roster still at the maximum (one released, one signed)');
  var gone = s2.freeAgents.filter(function (p) { return p.id === cut; })[0];
  ok(gone && gone.fa.source === 'waived' && gone.fa.fromTeamId === user && FA.status(s2, gone).type === 'UFA', 'the released player is an unrestricted free agent');
  ok(K.teamPayroll(s2, user) > payroll0 - 1, 'payroll includes the new deal (' + payroll0 + ' → ' + K.teamPayroll(s2, user) + ')');
  var txs = s2.transactions.items.slice(tx0);
  ok(txs.some(function (t) { return t.type === 'signed-free-agent'; }) && txs.some(function (t) { return t.type === 'waived'; }), 'transaction log: waived + signed-free-agent (' + txs.map(function (t) { return t.type; }).join(', ') + ')');
  ok(s2.news.items.length > news0, 'news reports the signing');
  ok(valid(s2), 'the save is valid after the signing');
  var back = D.parseExport(JSON.stringify(D.exportPayload(s2)));
  var imported = back.dynasty || back;
  ok(valid(D.migrate(imported)) && D.migrate(imported).freeAgents.length === s2.freeAgents.length, 'export → import keeps the pool and stays valid');
}

/* --- migration ---------------------------------------------------------------------- */
var old = JSON.parse(JSON.stringify(saves[1]));
delete old.freeAgents; delete old.freeAgency; old.schemaVersion = 26;
var mig = D.migrate(old);
ok(mig.freeAgents.length === saves[1].freeAgents.length && valid(mig), 'a schema-26 save gets its pool on load (' + mig.freeAgents.length + ')');
ok(JSON.stringify(D.migrate(mig).freeAgents) === JSON.stringify(mig.freeAgents), 'loading again doesn’t regenerate the pool');

/* --- upcoming ------------------------------------------------------------------------ */
console.log('Upcoming');
var up = FA.upcoming(s0), kinds = {};
up.forEach(function (u) { kinds[u.kind] = (kinds[u.kind] || 0) + 1; });
console.log('       ' + JSON.stringify(kinds) + ', RFA ' + up.filter(function (u) { return u.type === 'RFA'; }).length);
ok(up.length > 0 && up.every(function (u) { return u.player.teamId && K.activeContract(s0, u.player.id) === u.contract; }), 'every upcoming free agent is under a real contract');
ok(up.every(function (u) { return u.kind === 'expiring' ? u.endSeason === s0.calendar.seasonYear : u.optionSalary > 0 && u.conditional; }), 'options are conditional and carry the option salary');
ok(up.every(function (u) { return u.type === Rules.freeAgencyStatus(u.contract); }), 'projected UFA / RFA from the contract');

/* --- a season and the offseason -------------------------------------------------------- */
console.log('Season and offseason (simulating a full season…)');
var t0 = Date.now();
var sv = mk(42), Y = sv.calendar.seasonYear, size = sv.league.rules.rosterSize;
var expiring = FA.upcoming(sv).filter(function (u) { return u.kind === 'expiring'; });
G.advanceTo(sv, G.milestones(sv).filter(function (m) { return m.key === 'freeAgency'; })[0].date);
var roll = G.startNextSeason(sv);
console.log('       ' + ((Date.now() - t0) / 1000).toFixed(0) + 's · ' + JSON.stringify(roll.freeAgency));
ok(roll.started && sv.calendar.seasonYear === Y + 1, 'rolled over to the next season');
ok(valid(sv), 'the save is valid after the offseason');
var counts = {}; sv.players.forEach(function (p) { counts[p.teamId] = (counts[p.teamId] || 0) + 1; });
ok(sv.teams.every(function (t) { return counts[t.id] === size || t.id === sv.userTeamId; }), 'CPU rosters refilled to ' + size);
ok(sv.players.every(function (p) { return K.activeContract(sv, p.id); }), 'every rostered player is under contract');
var ids = {}, dup = 0;
sv.players.concat(sv.freeAgents, sv.retiredPlayers || []).forEach(function (p) { if (ids[p.id]) dup++; ids[p.id] = true; });
ok(dup === 0, 'no player is in two places (roster / pool / retired)');
ok(expiring.every(function (u) { return ids[u.player.id]; }), 'every expiring player is accounted for');
var fromRosters = sv.freeAgents.filter(function (p) { return p.fa.source === 'expired'; });
ok(fromRosters.length > 0 && roll.freeAgency.released > 0, fromRosters.length + ' players reached free agency from expiring contracts');
var rfa = sv.freeAgents.filter(function (p) { return FA.status(sv, p).type === 'RFA'; });
ok(rfa.every(function (p) { var st = FA.status(sv, p), c = K.latestContract(sv, p.id); return c.type === 'rookie-scale' && st.rightsTeamId === c.teamId; }), rfa.length + ' RFAs, all from rookie-scale deals, rights to the former team');
if (rfa.length) {
  var other = sv.teams.filter(function (t) { return t.id !== FA.status(sv, rfa[0]).rightsTeamId; })[0];
  ok(FA.canSign(sv, other.id, rfa[0].id, 2e6, 2).reason === 'rfa-rights', 'another team can’t sign an RFA');
}
ok(sv.freeAgents.length >= Math.round(sv.teams.length * FA.CONFIG.poolFloorPerTeam), 'the pool stays at least ' + FA.CONFIG.poolFloorPerTeam + ' per team (' + sv.freeAgents.length + ')');
var natural = sv.freeAgents.filter(function (p) { return p.fa.source === 'expired'; }).map(function (p) { return p.overall; });
console.log('       best natural free agent: ' + (natural.length ? Math.max.apply(null, natural) : '—') + ' OVR (no cap on players who reach free agency)');

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nAll free-agency checks passed.');
process.exit(fails ? 1 : 0);
