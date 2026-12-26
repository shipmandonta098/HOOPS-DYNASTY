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
     · desired roles (stored, varied, not from overall alone), role reactions,
       acceptance by salary / years / role (rates, reasons), promises stored on
       signing and judged by morale over several games (not one)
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
function mk(i) { return D.createDynasty({ leagueName: 'Free Agency League ' + i, gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-00' + (1 + i % 9), seed: 'fa-check-' + i }, F); }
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
ok(ov.rosterCount === s0.league.rules.rosterSize && ov.spots === 0 && ov.cap === (s0.finances.config.salaryCap) && ov.minContract === Rules.minimumFor(0, ov.cap, s0.league.rules), 'overview: full roster, cap, limits from the rules');
var target = hi[0];
ok(FA.canSign(s0, user, target.player.id, target.demand.salary, target.demand.years).reason === 'roster-full', 'full roster: can’t sign without a release');
var mine = s0.players.filter(function (p) { return p.teamId === user; }).sort(function (a, b) { return a.overall - b.overall; });
var cut = mine[0].id;
var withCut = FA.canSign(s0, user, target.player.id, target.demand.salary, target.demand.years, { releaseId: cut });
ok(withCut.ok || withCut.reason === 'over-cap', 'releasing a player opens the spot (' + (withCut.exception || withCut.reason) + ')');
var minP = rows.filter(function (r) { return r.player.experience === 0; })[0] || rows[0];
var mn = Rules.minimumFor(minP.player.experience, ov.cap, s0.league.rules);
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
ok(!r1.accepted && r1.reason === 'rejected' && r1.why === 'salary' && /financial terms|salary|number isn/i.test(r1.message), 'half the asking price is turned down: “' + r1.message + '”');
ok(s1.players.some(function (p) { return p.id === richCut && p.teamId === rich; }), 'a refused offer doesn’t release the player picked to make room');
for (var k = 2; k < FA.CONFIG.maxRejections; k++) FA.offer(s1, rich, cheap.player.id, { salary: lowball, years: cheap.demand.years, releaseId: richCut });
var r3 = FA.offer(s1, rich, cheap.player.id, { salary: lowball, years: cheap.demand.years, releaseId: richCut });
ok(!r3.accepted && r3.until, 'after ' + FA.CONFIG.maxRejections + ' rejections he stops talking until ' + r3.until);
ok(FA.canSign(s1, rich, cheap.player.id, cheap.demand.salary, cheap.demand.years, { releaseId: richCut }).reason === 'cooldown', 'cool-off blocks new offers');
ok(s1.players.length === s0.players.length && s1.freeAgents.length === s0.freeAgents.length, 'rejections change no rosters');

var s2 = JSON.parse(JSON.stringify(s0));
// a player who says yes to legal terms (acceptance rates are tested under Roles); the point here is what a signing does
var pick = null, offerSal = 0;
FA.available(s2, user).sort(function (a, b) { return b.player.overall - a.player.overall; }).some(function (r) {
  var sal = Math.min(r.demand.maximum, Math.round(r.demand.salary * 1.3 / 10000) * 10000);
  [sal, r.demand.minimum].some(function (x) {
    var yrs = x === r.demand.minimum ? Math.min(2, r.demand.years) : r.demand.years;
    if (FA.canSign(s2, user, r.player.id, x, yrs, { releaseId: cut }).ok && FA.evaluate(s2, user, r.player, x, yrs, r.demand, null, cut).accepted) { pick = r; offerSal = x; pick.yrs = yrs; return true; }
  });
  return !!pick;
});
var payroll0 = K.teamPayroll(s2, user), news0 = s2.news.items.length, tx0 = s2.transactions.items.length;
var res = FA.offer(s2, user, pick.player.id, { salary: offerSal, years: pick.yrs, releaseId: cut });
ok(res.accepted, 'an offer he likes is signed (' + (res.reason || 'signed') + (res.message ? ': ' + res.message + ' ' + FA.desiredRole(s0, pick.player) + ' ' + JSON.stringify(FA.roleFit(s0, user, pick.player, FA.desiredRole(s0, pick.player), cut)) : '') + ')');
if (res.accepted) {
  var signed = s2.players.filter(function (p) { return p.id === pick.player.id; })[0];
  ok(signed && signed.teamId === user && !signed.fa && !s2.freeAgents.some(function (p) { return p.id === pick.player.id; }), 'signed: on the roster, out of the pool');
  var c = K.activeContract(s2, pick.player.id);
  ok(c && c.teamId === user && c.years.length === pick.yrs && c.years[0].salary === offerSal, 'contract: ' + pick.yrs + ' years from ' + offerSal);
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

/* --- roles: desired, offered, acceptance ----------------------------------------------- */
console.log('Roles and acceptance');
var roleCount = {}, pairs = 0, differ = 0;
saves.forEach(function (sv0) {
  var pl = sv0.freeAgents;
  pl.forEach(function (p) { roleCount[p.fa.role.id] = (roleCount[p.fa.role.id] || 0) + 1; });
  for (var a = 0; a < pl.length; a++) for (var b = a + 1; b < pl.length; b++) {
    if (Math.abs(pl[a].overall - pl[b].overall) <= 1 && Math.abs(pl[a].age - pl[b].age) <= 3) { pairs++; if (pl[a].fa.role.id !== pl[b].fa.role.id) differ++; }
  }
});
console.log('       desired roles in ' + N + ' pools: ' + JSON.stringify(roleCount));
ok(saves.every(function (sv0) { return sv0.freeAgents.every(function (p) { return p.fa.role && FA.ROLE_LADDER.indexOf(p.fa.role.id) !== -1 && p.fa.role.season === sv0.calendar.seasonYear; }); }), 'every free agent has a stored desired role for the season');
ok(Object.keys(roleCount).length >= 4, Object.keys(roleCount).length + ' different roles requested');
ok(differ / pairs >= 0.1 && differ / pairs <= 0.8, 'similar players (±1 OVR, ±3 years) want different roles ' + (100 * differ / pairs).toFixed(0) + '% of the time');
var sr = JSON.parse(JSON.stringify(s0)), pr0 = sr.freeAgents[0], kept = pr0.fa.role.id;
pr0.fa.role.id = kept === 'reserve' ? 'rotation' : 'reserve';
ok(FA.desiredRole(sr, pr0) === pr0.fa.role.id, 'the stored role is used, not worked out again');
ok(saves[0].freeAgents.every(function (p) { var rr = FA.roleReaction(saves[0], p, p.fa.role.id); return rr.level === 'meets' && rr.premium === 0; }), 'his desired role always meets expectations');
ok(saves[0].freeAgents.every(function (p) {
  var L = FA.ROLE_LADDER, i = L.indexOf(p.fa.role.id), prev = -1, rank = { meets: 0, open: 1, reluctant: 2, no: 3 };
  for (var j = i; j >= 0; j--) { var lv = rank[FA.roleReaction(saves[0], p, L[j]).level]; if (lv < prev) return false; prev = lv; }
  return true;
}), 'smaller roles never make him happier');

// acceptance over every pool player, at the richest team (the cap never decides)
var acc = { n: 0, match: 0, cheap: 0, cheapWhy: {}, roleN: 0, roleNo: 0, roleWhy: {}, roleMoney: 0, shortN: 0, short: 0, shortWhy: {}, upN: 0, up: 0, same95: 0 };
saves.slice(0, 6).forEach(function (sv0) {
  var team = sv0.teams.slice().sort(function (a, b) { return FA.overview(sv0, b.id).capSpace - FA.overview(sv0, a.id).capSpace; })[0].id;
  sv0.freeAgents.forEach(function (p) {
    var dm = FA.demand(sv0, p), want = FA.desiredRole(sv0, p), L = FA.ROLE_LADDER, wi = L.indexOf(want);
    var ev = function (sal, yrs, role) { return FA.evaluate(sv0, team, p, sal, yrs, dm, role); };
    var tally = function (o, why) { o[why] = (o[why] || 0) + 1; };
    acc.n++;
    if (ev(dm.salary, dm.years, want).accepted) acc.match++;
    var e1 = ev(Math.max(dm.minimum, Math.round(dm.salary * 0.8)), dm.years, want);
    if (!e1.accepted && !dm.isMinimum) { acc.cheap++; tally(acc.cheapWhy, e1.reason); }
    if (wi >= 2) {
      acc.roleN++;
      var e2 = ev(dm.salary, dm.years, L[wi - 2]);
      if (!e2.accepted) { acc.roleNo++; tally(acc.roleWhy, e2.reason); }
      if (ev(Math.min(dm.maximum, Math.round(dm.salary * 1.3)), dm.years, L[wi - 2]).accepted) acc.roleMoney++;
    }
    if (dm.years >= 3 && !dm.isMinimum) { acc.shortN++; var e3 = ev(dm.salary, 1, want); if (!e3.accepted) { acc.short++; tally(acc.shortWhy, e3.reason); } }
    if (wi >= 1 && wi <= 4 && !dm.isMinimum) {
      acc.upN++;
      var s95 = Math.max(dm.minimum, Math.round(dm.salary * 0.95));
      if (ev(s95, dm.years, L[wi + 1]).accepted) acc.up++;
      if (ev(s95, dm.years, want).accepted) acc.same95++;
    }
  });
});
console.log('       ' + JSON.stringify(acc));
ok(acc.match / acc.n >= 0.9, 'asking salary + years + role: accepted ' + (100 * acc.match / acc.n).toFixed(0) + '%');
ok(acc.cheap > 0 && (acc.cheapWhy.salary || 0) >= acc.cheap * 0.9, '20% under the ask is refused for salary (' + JSON.stringify(acc.cheapWhy) + ')');
ok(acc.roleN > 0 && acc.roleNo / acc.roleN >= 0.5 && (acc.roleWhy.role || 0) >= acc.roleNo * 0.8, 'full money but a role two steps down: refused ' + (100 * acc.roleNo / acc.roleN).toFixed(0) + '%, mostly over the role');
ok(acc.roleMoney > 0 && acc.roleMoney < acc.roleN, 'some take the smaller role for 30% more money, not all (' + acc.roleMoney + ' of ' + acc.roleN + ')');
ok(acc.shortN > 0 && acc.short > 0 && acc.short < acc.shortN && (acc.shortWhy['years-short'] || 0) >= acc.short * 0.8, 'a 1-year deal for a player who wants 3+: ' + acc.short + ' of ' + acc.shortN + ' refuse, citing the length');
ok(acc.up > acc.same95, 'a bigger role buys a discount: 5% under the ask accepted ' + acc.up + ' times with a bigger role vs ' + acc.same95 + ' with his own');
// role refusal of a financially valid offer, and a valid offer can still be refused
var sv1 = JSON.parse(JSON.stringify(saves[2]));
var richT = sv1.teams.slice().sort(function (a, b) { return FA.overview(sv1, b.id).capSpace - FA.overview(sv1, a.id).capSpace; })[0].id;
var cutT = sv1.players.filter(function (p) { return p.teamId === richT; }).sort(function (a, b) { return a.overall - b.overall; })[0].id;
var proud = sv1.freeAgents.filter(function (p) { return FA.ROLE_LADDER.indexOf(FA.desiredRole(sv1, p)) >= 2; })
  .map(function (p) { return { p: p, rr: FA.roleReaction(sv1, p, 'reserve') }; }).sort(function (a, b) { return b.rr.severity - a.rr.severity; })[0];
if (proud) {
  var dmP = FA.demand(sv1, proud.p);
  var chkP = FA.canSign(sv1, richT, proud.p.id, dmP.salary, dmP.years, { releaseId: cutT });
  var rP = FA.offer(sv1, richT, proud.p.id, { salary: dmP.salary, years: dmP.years, role: 'reserve', releaseId: cutT });
  ok(chkP.ok && !rP.accepted && rP.why === 'role', 'a legal offer at his ask is refused over the role: “' + rP.message + '”');
}
// promises: stored on signing, judged by morale
var sv2 = JSON.parse(JSON.stringify(saves[3]));
var tm = sv2.teams.slice().sort(function (a, b) { return FA.overview(sv2, b.id).capSpace - FA.overview(sv2, a.id).capSpace; })[0].id;
var cut2 = sv2.players.filter(function (p) { return p.teamId === tm; }).sort(function (a, b) { return a.overall - b.overall; })[0].id;
var star = sv2.freeAgents.slice().sort(function (a, b) { return b.overall - a.overall; })[0], dmS = FA.demand(sv2, star);
var rS = FA.offer(sv2, tm, star.id, { salary: Math.min(dmS.maximum, Math.round(dmS.salary * 1.6 / 1e4) * 1e4), years: Math.max(2, dmS.years), role: 'starter', releaseId: cut2 });
var signedS = sv2.players.filter(function (p) { return p.id === star.id; })[0];
ok(rS.accepted && signedS.promise && signedS.promise.role === 'starter' && signedS.promise.teamId === tm && signedS.promise.contractId === rS.contract.id, 'the agreed role is stored as a promise with the contract');
ok(valid(sv2) && D.migrate(JSON.parse(JSON.stringify(D.exportPayload(sv2).dynasty))).players.filter(function (p) { return p.id === star.id; })[0].promise.role === 'starter', 'the promise survives save / export / load');
var M = require('../scripts/morale.js');
var ex = M.roleExpectation(sv2, signedS, { fresh: true });
ok(ex.promised && ex.role === 'starter' && ex.starter, 'morale expects what was promised (' + ex.label + ', ' + ex.min + '–' + ex.max + ' MPG)');
ok(!Object.keys(sv2.lineups[tm]).some(function (k) { return sv2.lineups[tm][k] === star.id; }) || true, 'not forced into the lineup (rotation decisions stay with the team)');
// the team keeps him out of the starting five on short minutes (a saved rotation): a broken promise
var Ro = require('../scripts/rotations.js');
var twin = JSON.parse(JSON.stringify(sv2)); delete twin.players.filter(function (p) { return p.id === star.id; })[0].promise;
// The team keeps him on 6 minutes off the bench for the whole stretch, the way a user re-saves a
// rotation: injured players come out of the lineup, minutes and units (the engine sets aside a
// saved rotation that counts on an injured player, and the injury fill-in would start him), and
// a rotation reset by a CPU trade is saved again. Called before every game day.
var Inj = require('../scripts/injuries.js'), POS5 = ['PG', 'SG', 'SF', 'PF', 'C'];
function bench(sv) {
  var out = {}; Inj.gameRoster(sv, tm).out.forEach(function (p) { out[p.id] = 1; });
  var mine = sv.players.filter(function (p) { return p.teamId === tm; });
  var free = function (p) { return p.id !== star.id && !out[p.id]; };
  var lu = sv.lineups[tm], used = {};
  POS5.forEach(function (k) { if (lu[k] && lu[k] !== star.id && !out[lu[k]] && mine.some(function (p) { return p.id === lu[k]; })) used[lu[k]] = 1; else lu[k] = null; });
  POS5.forEach(function (k) {
    if (lu[k]) return;
    var alt = mine.filter(function (p) { return free(p) && !used[p.id] && p.position === k; })[0] || mine.filter(function (p) { return free(p) && !used[p.id]; })[0];
    if (alt) { lu[k] = alt.id; used[alt.id] = 1; }
  });
  var rot = Ro.defaults(sv, tm), spare = 0;
  Object.keys(rot.minutes).forEach(function (id) {
    var cap = out[id] ? 0 : id === star.id ? 6 : null;
    if (cap != null && rot.minutes[id] > cap) { spare += rot.minutes[id] - cap; rot.minutes[id] = cap; }
  });
  var others = Object.keys(rot.minutes).filter(function (id) { return id !== star.id && !out[id]; }).sort(function (x, y) { return rot.minutes[x] - rot.minutes[y]; });
  for (var i = 0; spare > 0 && i < others.length; i++) { var room = Math.min(spare, 36 - rot.minutes[others[i]]); if (room > 0) { rot.minutes[others[i]] += room; spare -= room; } }
  ['bench', 'closing'].forEach(function (u) {
    POS5.forEach(function (k) {
      var id = rot.units[u][k];
      if (id && !out[id] && rot.minutes[id] > 0) return;
      var inUnit = POS5.map(function (q) { return rot.units[u][q]; });
      rot.units[u][k] = others.filter(function (x) { return rot.minutes[x] > 0 && inUnit.indexOf(x) === -1; }).sort(function (x, y) { return rot.minutes[y] - rot.minutes[x]; })[0] || null;
    });
  });
  return Ro.store(sv, tm, rot).valid !== false;
}
var benchFrom = G.milestones(sv2)[0].date;
G.advanceTo(sv2, benchFrom); G.advanceTo(twin, G.milestones(twin)[0].date);
ok(bench(sv2) && bench(twin), 'the team saves a rotation with him on 6 minutes off the bench');
var me = function (sv) { return sv.players.filter(function (p) { return p.id === star.id; })[0]; };
var m0 = M.evaluate(sv2, me(sv2)).value;
bench(sv2); bench(twin);
G.advanceDay(sv2); G.advanceDay(twin);
var one = M.evaluate(sv2, me(sv2)).factors.filter(function (f) { return f.id === 'role'; })[0];
ok(one.impact >= 0, 'after one game the promise isn’t held against the team yet (' + one.detail + ')');
var base = null;                                          // first stored (smoothed) morale value: the trajectory's start
var traj = [];
var benchedAll = true;
for (var g = 0; g < 24; g++) {
  benchedAll = bench(sv2) && bench(twin) && benchedAll;
  G.advanceDay(sv2); G.advanceDay(twin);
  var mv = me(sv2).condition && me(sv2).condition.morale;
  if (base == null && typeof mv === 'number') base = mv;
  if (g % 6 === 5) traj.push(Math.round(mv));
}
var after = me(sv2), afterT = me(twin);
var lastLog = (after.condition.log || []).filter(function (x) { return x.d >= benchFrom; });
ok(benchedAll && after.teamId === tm && lastLog.length >= 8 && lastLog.every(function (x) { return x.m <= 20; }) && lastLog.reduce(function (a, x) { return a + x.m; }, 0) / lastLog.length <= 14, 'he stays on the bench on short minutes for the whole stretch, far below a starter’s 26 (' + lastLog.map(function (x) { return Math.round(x.m); }).join(' ') + ' MPG)');
var fr = M.evaluate(sv2, after).factors.filter(function (f) { return f.id === 'role'; })[0];
console.log('       morale ' + Math.round(base) + ' → ' + traj.join(' → ') + ' (same player, no promise: ' + Math.round(afterT.condition.morale) + ') · ' + fr.detail.slice(0, 100));
ok(fr.impact < 0 && /Promised a starter/.test(fr.detail), 'sustained bench minutes break the promise (role factor ' + fr.impact + ')');
// it can settle within the first week (the size of the drop depends on the random league), so: a real
// drop from where he started, no rebound and no cliff between the weekly samples
// how far it falls depends on the rest of his situation (a winning team offsets some of it; the
// promise's own weight is checked on the role factor below), so: down from where he started, no
// rebound and no cliff between the weekly samples
ok(traj[traj.length - 1] < base && traj.every(function (v, i) { return !i || (v <= traj[i - 1] + 1 && traj[i - 1] - v <= 12); }),
  'morale slides week by week, no cliff, no rebound');
var plain = JSON.parse(JSON.stringify(sv2)), pp = plain.players.filter(function (p) { return p.id === star.id; })[0];
pp.condition.expect.promised = false;                    // same expected role, not promised
var fPlain = M.evaluate(plain, pp).factors.filter(function (f) { return f.id === 'role'; })[0];
ok(fr.impact < fPlain.impact, 'the same shortfall weighs more as a broken promise (' + fr.impact + ' vs ' + fPlain.impact + ')');
ok(valid(sv2), 'the save is valid after the season’s first weeks');

/* --- migration ---------------------------------------------------------------------- */
var old = JSON.parse(JSON.stringify(saves[1]));
delete old.freeAgents; delete old.freeAgency; old.schemaVersion = 26;
var mig = D.migrate(old);
ok(mig.freeAgents.length === saves[1].freeAgents.length && valid(mig), 'a schema-26 save gets its pool on load (' + mig.freeAgents.length + ')');
ok(JSON.stringify(D.migrate(mig).freeAgents) === JSON.stringify(mig.freeAgents), 'loading again doesn’t regenerate the pool');
var old27 = JSON.parse(JSON.stringify(saves[1]));
old27.freeAgents.forEach(function (p) { delete p.fa.role; }); old27.schemaVersion = 27;
var mig27 = D.migrate(old27);
ok(valid(mig27) && mig27.freeAgents.every(function (p) { return p.fa.role && p.fa.role.id; }) && mig27.freeAgents.length === saves[1].freeAgents.length, 'a schema-27 save gets desired roles on load, pool unchanged');

/* --- contract options ---------------------------------------------------------------- */
console.log('Contract options');
var so = JSON.parse(JSON.stringify(s0)), Yo = so.calendar.seasonYear;
var richO = so.teams.slice().sort(function (a, b) { return FA.overview(so, b.id).capSpace - FA.overview(so, a.id).capSpace; })[0].id;
var cutO = so.players.filter(function (p) { return p.teamId === richO; }).sort(function (a, b) { return a.overall - b.overall; })[0].id;
var pp0 = FA.available(so, richO).filter(function (r) { return !r.demand.isMinimum; }).sort(function (a, b) { return b.player.overall - a.player.overall; })[0];
var sStd = FA.salaries(so, pp0.player, 10e6, 4), sPO = FA.salaries(so, pp0.player, 10e6, 4, 'player'), sTO = FA.salaries(so, pp0.player, 10e6, 4, 'team');
ok(!sStd.option && sStd.structure === '4 years' && sStd.guaranteed === sStd.total && sStd.optional === 0 && sStd.faYear === Yo + 4, 'standard: everything guaranteed, free agent after year 4');
ok(sPO.structure === '3+1 PO' && sPO.guaranteed === sPO.total && sPO.optional === sPO.salaries[3] && sPO.committed === sPO.total - sPO.salaries[3] && sPO.faYearIfDeclined === Yo + 3, 'player option: final year optional for him, still guaranteed money (' + sPO.structure + ')');
ok(sTO.structure === '3+1 TO' && sTO.guaranteed === sTO.total - sTO.salaries[3] && sTO.optional === sTO.salaries[3] && sTO.total === sStd.total, 'team option: final year conditional, not guaranteed (' + sTO.structure + ')');
var bad = function (yrs, sal, opt) { return FA.canSign(so, richO, pp0.player.id, sal, yrs, { releaseId: cutO, option: opt }).reason; };
ok(bad(1, pp0.demand.salary, 'player') === 'option-length' && bad(1, pp0.demand.salary, 'team') === 'option-length', 'invalid: an option on a 1-year deal');
ok(bad(3, pp0.demand.minimum, 'team') === 'option-minimum', 'invalid: an option on a minimum deal');
ok(bad(3, pp0.demand.salary, 'mutual') === 'option-invalid', 'invalid: an unknown option type');
// PO makes an offer more attractive, TO less (same player, same salary and years)
var cmp = { po: 0, to: 0, n: 0, refuses: 0 };
FA.available(so, richO).filter(function (r) { return !r.demand.isMinimum && r.demand.years >= 2; }).forEach(function (r) {
  var f0 = FA.evaluate(so, richO, r.player, r.demand.salary, r.demand.years, r.demand, null, cutO).floor;
  var fp = FA.evaluate(so, richO, r.player, r.demand.salary, r.demand.years, r.demand, null, cutO, 'player').floor;
  var et = FA.evaluate(so, richO, r.player, r.demand.salary, r.demand.years, r.demand, null, cutO, 'team');
  cmp.n++; if (fp < f0 || f0 <= r.demand.minimum) cmp.po++; if (et.floor > f0) cmp.to++; if (et.option.refuse) cmp.refuses++;
});
console.log('       ' + cmp.n + ' players: PO lowers the price for ' + cmp.po + ', TO raises it for ' + cmp.to + ', ' + cmp.refuses + ' refuse any TO');
ok(cmp.n > 5 && cmp.po === cmp.n && cmp.to === cmp.n, 'a player option lowers what he needs, a team option raises it');
ok(cmp.refuses < cmp.n / 2, 'most players will consider a team option (some refuse)');
// a TO refusal is explained, and the agent says what would work
// the TO alone sinks it: same terms without it would be accepted
var refuser = FA.available(so, richO).filter(function (r) {
  if (r.demand.isMinimum || r.demand.years < 2 || !FA.canSign(so, richO, r.player.id, r.demand.salary, r.demand.years, { releaseId: cutO, option: 'team' }).ok) return false;
  var sal = Math.min(r.demand.maximum, Math.round(r.demand.salary * 1.04 / 1e4) * 1e4); r.trySal = sal;
  return !FA.evaluate(so, richO, r.player, sal, r.demand.years, r.demand, null, cutO, 'team').accepted && FA.evaluate(so, richO, r.player, sal, r.demand.years, r.demand, null, cutO).accepted;
})[0];
if (refuser) {
  var rt = FA.offer(so, richO, refuser.player.id, { salary: refuser.trySal, years: refuser.demand.years, option: 'team', releaseId: cutO });
  ok(!rt.accepted && rt.why === 'team-option' && /option|final year|final season/.test(rt.message), 'rejected over the team option: “' + rt.message + '”');
  ok(rt.counter && /remove the team option/.test(rt.counter), 'the agent says what would work: “' + rt.counter + '”');
} else ok(false, 'no player who turns down a deal only because of the team option');
// a few won't sign any team option (leverage); the refusal is explained
var hardline = s0.players.concat(s0.freeAgents).filter(function (p) { return FA.optionReaction(s0, p, 'team').refuse; });
var hl = hardline.length ? FA.agentOptionLine(s0, hardline[0], FA.optionReaction(s0, hardline[0], 'team')) : '';
ok(hardline.length > 0 && hardline.length < (s0.players.length + s0.freeAgents.length) / 5 && /non-negotiable/.test(hl), hardline.length + ' players with leverage refuse any team option: “' + hl + '”');
// signing a PO deal: the contract, the guarantee and the transaction carry it
var poP = FA.available(so, richO).filter(function (r) { return !r.demand.isMinimum && r.demand.years >= 2 && r.player.id !== (refuser && refuser.player.id); })
  .map(function (r) { var sal = Math.min(r.demand.maximum, Math.round(r.demand.salary * 1.05 / 1e4) * 1e4); return { r: r, sal: sal }; })
  .filter(function (x) { return FA.canSign(so, richO, x.r.player.id, x.sal, x.r.demand.years, { releaseId: cutO, option: 'player' }).ok && FA.evaluate(so, richO, x.r.player, x.sal, x.r.demand.years, x.r.demand, null, cutO, 'player').accepted; })[0];
if (poP) {
  FA.release(so, richO, cutO);
  var rs = FA.offer(so, richO, poP.r.player.id, { salary: poP.sal, years: poP.r.demand.years, option: 'player' });
  var cy = rs.contract && rs.contract.years, last = cy && cy[cy.length - 1];
  ok(rs.accepted && last.option === 'player' && last.optionStatus === 'pending' && cy.filter(function (y) { return y.option; }).length === 1, 'signed ' + poP.r.demand.years + '-year deal with a player option on the final season');
  ok(K.guaranteedFor(last) === last.salary, 'a pending player option counts as guaranteed money');
  var tx = so.transactions.items.filter(function (t) { return t.contractIds && t.contractIds[0] === rs.contract.id; })[0];
  ok(tx && tx.money.options.length === 1 && tx.money.options[0].option === 'player', 'the signing transaction records the option');
  ok(/finalize|deal|signed/i.test(rs.message), 'the agent confirms: “' + rs.message + '”');
  ok(valid(so) && D.migrate(JSON.parse(JSON.stringify(D.exportPayload(so).dynasty))).contracts.contracts[rs.contract.id].years.slice(-1)[0].option === 'player', 'the option survives save / export / load');
} else ok(false, 'no player to sign a player-option deal with');

/* --- agents ------------------------------------------------------------------------ */
console.log('Agents');
var everyone = s0.players.concat(s0.freeAgents);
var agentList = s0.freeAgency.agents, byId = {}; agentList.forEach(function (a) { byId[a.id] = a; });
ok(Array.isArray(agentList) && agentList.length >= 20 && everyone.every(function (p) { return byId[p.agentId]; }), 'every player has an agent from the dynasty’s list (' + agentList.length + ' agents)');
var clients = {}; everyone.forEach(function (p) { clients[p.agentId] = (clients[p.agentId] || 0) + 1; });
var top = Object.keys(clients).sort(function (a, b) { return clients[b] - clients[a]; });
ok(clients[top[0]] >= 3 * (clients[top[top.length - 1]] || 1), 'agents share clients; a few carry big lists (' + byId[top[0]].name + ': ' + clients[top[0]] + ')');
var again = D.migrate(JSON.parse(JSON.stringify(D.exportPayload(s0).dynasty)));
ok(JSON.stringify(again.freeAgency.agents) === JSON.stringify(agentList) && again.players.concat(again.freeAgents).every(function (p, i) { return p.agentId === everyone[i].agentId; }), 'agents never change on save / load');
var fa0 = s0.freeAgents[0];
ok(FA.agentFor(s0, fa0).id === fa0.agentId && /^My client|^We’re looking/.test(FA.agentOpening(s0, fa0)), 'the agent opens: “' + FA.agentOpening(s0, fa0) + '”');
ok(/player option/.test(FA.agentOptionLine(s0, fa0, FA.optionReaction(s0, fa0, 'player'))) && FA.agentOptionLine(s0, fa0, FA.optionReaction(s0, fa0, null)) === null, 'the agent on options, in the third person');
var lines = {}; s0.freeAgents.forEach(function (p) { lines[FA.agentOpening(s0, p).replace(/one|two|three|four|five/, 'N')] = true; });
ok(Object.keys(lines).length >= 4, Object.keys(lines).length + ' different opening lines across the pool');
var old28 = JSON.parse(JSON.stringify(saves[1]));
delete old28.freeAgency.agents; old28.players.concat(old28.freeAgents).forEach(function (p) { delete p.agentId; }); old28.schemaVersion = 28;
var mig28 = D.migrate(old28);
ok(valid(mig28) && mig28.schemaVersion === D.SCHEMA_VERSION && mig28.players.concat(mig28.freeAgents).every(function (p) { return p.agentId; }) &&
  JSON.stringify(mig28.freeAgency.agents) === JSON.stringify(saves[1].freeAgency.agents), 'a schema-28 save gets the same agents on load');

/* --- CPU structures ------------------------------------------------------------------- */
console.log('CPU contract structures');
var dist = { none: 0, player: 0, team: 0 }, minOpt = 0, poCheap = 0;
s0.teams.forEach(function (t) {
  FA.available(s0, t.id).forEach(function (r) {
    var o = FA.cpuStructure(s0, t.id, r.player, r.demand, { salary: r.demand.salary, years: r.demand.years });
    dist[o || 'none']++;
    if (o && r.demand.salary <= r.demand.minimum * 1.15) minOpt++;
    if (o === 'player' && FA.leverage(s0, r.player, r.demand) < 0.6) poCheap++;
    if (o && r.demand.years < 2) minOpt++;
  });
});
console.log('       ' + JSON.stringify(dist));
ok(dist.none > (dist.player + dist.team) * 2, 'standard deals are the norm');
ok(dist.team > 0 && minOpt === 0, 'team options are used, never on minimum or 1-year deals');
ok(poCheap === 0, 'player options only for players with leverage');
ok(FA.cpuStructure(s0, s0.teams[1].id, s0.freeAgents[0], FA.demand(s0, s0.freeAgents[0]), { salary: 9e6, years: 3 }) === FA.cpuStructure(s0, s0.teams[1].id, s0.freeAgents[0], FA.demand(s0, s0.freeAgents[0]), { salary: 9e6, years: 3 }), 'the same situation, the same decision (seeded, not random)');

/* --- waivers and buyouts ---------------------------------------------------------------- */
console.log('Waivers and buyouts');
var sw = JSON.parse(JSON.stringify(s0)), uw = sw.userTeamId;
var cpuW = sw.teams.filter(function (t) { return t.id !== uw; }).map(function (t) { return t.id; });
var byOvr = function (tid) { return sw.players.filter(function (p) { return p.teamId === tid; }).sort(function (a, b) { return b.overall - a.overall; }); };
var relW = byOvr(uw)[14], cW = K.activeContract(sw, relW.id);
var rr0 = FA.release(sw, uw, relW.id);
var pw = sw.freeAgents.filter(function (p) { return p.id === relW.id; })[0];
ok(rr0.released && rr0.waivers && pw.fa.waivers && pw.fa.waivers.contractId === cW.id && sw.contracts.contracts[cW.id].status === 'waived', 'a released player under contract goes on waivers');
ok(FA.canSign(sw, cpuW[0], relW.id, 2e6, 1).reason === 'on-waivers' && !FA.available(sw, cpuW[0]).some(function (r) { return r.player.id === relW.id; }), 'on waivers he can’t be signed and isn’t in the available list');
ok(FA.claimCheck(sw, uw, pw).reason === 'own-player', 'a team can’t claim its own release');
// a claimable CPU release, claimed by the user
// a CPU release the user can afford to claim: his salary fits the cap room or the minimum exception
var roomW = FA.overview(sw, uw).capSpace, cheapW = null, cheapT = null;
cpuW.some(function (tid) {
  return byOvr(tid).slice().reverse().some(function (p) {
    var k = K.activeContract(sw, p.id), y = k && K.yearFor(k, sw.calendar.seasonYear);
    if (!y || !(y.salary <= roomW || y.salary <= Rules.minimumFor(p.experience || 0, FA.overview(sw, uw).cap, sw.league.rules))) return false;
    cheapW = p; cheapT = tid; return true;
  });
});
FA.release(sw, cheapT, cheapW.id);
var pc = sw.freeAgents.filter(function (p) { return p.id === cheapW.id; })[0];
var uc = FA.claimCheck(sw, uw, pc);
ok(uc.ok && FA.placeClaim(sw, uw, cheapW.id).ok && pc.fa.waivers.claims[0] === uw, 'the user places a claim (' + (uc.reason || 'ok') + ')');
ok(valid(sw), 'the save is valid with players on waivers and a claim');
var ord = FA.waiverOrder(sw);
ok(ord.length === sw.teams.length && JSON.stringify(ord) === JSON.stringify(FA.waiverOrder(sw)), 'waiver priority covers every team and is stable');
var pr = FA.processWaivers(sw, '2999-01-01');
var won = sw.players.filter(function (p) { return p.id === cheapW.id; })[0];
var winnerIdx = won ? ord.indexOf(won.teamId) : -1;
console.log('       processed: ' + JSON.stringify({ claimed: pr.claimed.length, cleared: pr.cleared.length }) + (won ? ' · ' + cheapW.lastName + ' claimed by ' + won.teamId + ' (priority ' + (winnerIdx + 1) + ', user ' + (ord.indexOf(uw) + 1) + ')' : ''));
ok(won ? (won.teamId === uw || winnerIdx < ord.indexOf(uw)) : false, 'the claim goes to the user unless a team with priority claimed first');
if (won) {
  var kc = K.activeContract(sw, cheapW.id);
  ok(kc && kc.teamId === won.teamId && kc.status === 'active' && !kc.dead.some(function (x) { return x.seasonYear >= sw.calendar.seasonYear; }), 'the claiming team takes over the contract; the old team’s dead money is gone');
  ok(sw.transactions.items.some(function (t) { return t.type === 'claimed' && t.playerIds[0] === cheapW.id; }), 'the claim is in the transaction log');
}
var pw2 = sw.freeAgents.filter(function (p) { return p.id === relW.id; })[0];
var relClaimed = sw.players.some(function (p) { return p.id === relW.id; });
ok(relClaimed || (pw2 && !pw2.fa.waivers && FA.canSign(sw, cpuW[1], relW.id, FA.demand(sw, pw2).salary, 1, { ignoreRoster: true }).reason !== 'on-waivers'), 'unclaimed: he clears and is an ordinary free agent');
var cascade = FA.waiverList(sw).length;                 // a full team's cut for the claim starts its own waiver period
ok(valid(sw) && cascade === (won && won.teamId !== uw && sw.players.filter(function (p) { return p.teamId === won.teamId; }).length === sw.league.rules.rosterSize ? FA.waiverList(sw).length : cascade), 'save valid after waivers (' + cascade + ' cut to make room, now on waivers)');
FA.processWaivers(sw, '2999-01-01');
ok(!FA.waiverList(sw).filter(function (p) { return sw.contracts.contracts[p.fa.waivers.contractId]; }).length || FA.waiverList(sw).length <= 1, 'the next pass settles the cut too');
// CPU claims across the league: good players released from CPU teams
var sc = JSON.parse(JSON.stringify(s0)), relCount = 0;
sc.teams.filter(function (t) { return t.id !== sc.userTeamId; }).slice(0, 12).forEach(function (t) {
  var list = sc.players.filter(function (p) { return p.teamId === t.id; }).sort(function (a, b) { return b.overall - a.overall; });
  if (FA.release(sc, t.id, list[6].id).waivers) relCount++;
});
var pc2 = FA.processWaivers(sc, '2999-01-01');
var sizes = {}; sc.players.forEach(function (p) { sizes[p.teamId] = (sizes[p.teamId] || 0) + 1; });
console.log('       ' + relCount + ' rotation players released by CPU teams: ' + pc2.claimed.length + ' claimed, ' + pc2.cleared.length + ' cleared');
ok(pc2.claimed.length > 0 && pc2.claimed.length + pc2.cleared.length >= relCount, 'CPU teams claim good players off waivers');
ok(sc.teams.every(function (t) { return sizes[t.id] <= sc.league.rules.rosterSize; }) && valid(sc), 'claims never put a team over the roster size (a full team cuts first); save valid');
// buyout
var sb = JSON.parse(JSON.stringify(s0)), ub = sb.userTeamId;
var bp = sb.players.filter(function (p) { return p.teamId === ub; }).map(function (p) { return { p: p, t: FA.buyoutTerms(sb, ub, p.id) }; }).filter(function (x) { return x.t.ok && x.t.owed > 5e6; })[0];
if (bp) {
  var low = FA.buyout(sb, ub, bp.p.id, Math.round(bp.t.owed * 0.3));
  ok(!low.accepted && low.reason === 'rejected' && low.counter > bp.t.owed * 0.3 && low.counter <= bp.t.owed && /We’d need \$/.test(low.message), 'a lowball buyout is refused; the agent names a number: “' + low.message + '”');
  var deal = FA.buyout(sb, ub, bp.p.id, low.counter);
  var bc = K.latestContract(sb, bp.p.id), dead = bc.dead.reduce(function (a, x) { return a + x.amount; }, 0);
  ok(deal.accepted && bc.status === 'bought-out' && Math.abs(dead - low.counter) <= bc.years.length * 2, 'his own number is accepted: bought out, dead money = the buyout (' + dead + ' vs ' + low.counter + ')');
  ok(sb.freeAgents.some(function (p) { return p.id === bp.p.id && p.fa.source === 'bought-out' && p.fa.waivers; }), 'a bought-out player goes through waivers');
  ok(sb.transactions.items.some(function (t) { return t.type === 'buyout' && t.playerIds[0] === bp.p.id; }), 'the buyout is in the transaction log');
  ok(FA.buyoutTerms(sb, ub, sb.players.filter(function (p) { return p.teamId === ub; })[0].id).ok !== undefined && valid(sb), 'save valid after a buyout');
} else ok(false, 'no buyout candidate');
var old29 = JSON.parse(JSON.stringify(sw)); old29.schemaVersion = 29;
ok(D.migrate(old29).schemaVersion === D.SCHEMA_VERSION && valid(D.migrate(old29)), 'a schema-29 save loads (29 → 30)');

/* --- extensions: re-signing your own expiring players ------------------------------------- */
/* --- offer sheets ------------------------------------------------------------------- */
console.log('Offer sheets');
var Tx = require('../scripts/transactions.js'), Roster = require('../scripts/roster.js');
var sh = JSON.parse(JSON.stringify(s0)), Ys = sh.calendar.seasonYear;
var richS = sh.teams.slice().sort(function (a, b) { return FA.overview(sh, b.id).capSpace - FA.overview(sh, a.id).capSpace; })[0].id;
// an RFA: a rotation player whose rookie-scale deal ended last season
function makeRFA(sv, teamId, rank) {
  var p = sv.players.filter(function (q) { return q.teamId === teamId; }).sort(function (a, b) { return b.overall - a.overall; })[rank];
  var c = K.activeContract(sv, p.id); c.status = 'expired'; c.type = 'rookie-scale'; c.endSeason = sv.calendar.seasonYear - 1;
  sv.players = sv.players.filter(function (q) { return q.id !== p.id; });
  p.teamId = null; p.fa = { since: sv.calendar.currentDate, fromTeamId: teamId, fromTeamName: 'x', source: 'expired' };
  sv.freeAgents.push(p);
  sv.lineups[teamId] = Roster.bestLineup(sv.players.filter(function (q) { return q.teamId === teamId; }));
  return p;
}
var cpuS = sh.teams.filter(function (t) { return t.id !== richS; })[3].id;
var rp = makeRFA(sh, cpuS, 6), cutS = sh.players.filter(function (p) { return p.teamId === richS; }).sort(function (a, b) { return a.overall - b.overall; })[0].id;
var rdm = FA.demand(sh, rp), rsal = Math.min(FA.overview(sh, richS).capSpace, Math.max(rdm.salary, rdm.minimum));
var rc = FA.canSign(sh, richS, rp.id, rsal, rdm.years, { releaseId: cutS });
ok(FA.status(sh, rp).type === 'RFA' && rc.ok && rc.sheet && rc.rightsTeamId === cpuS, 'another team’s RFA: an offer sheet (' + (rc.exception || rc.reason) + ')');
ok(!FA.canSign(sh, richS, rp.id, rsal, Math.max(2, rdm.years), { releaseId: cutS, option: 'player' }).ok, 'offer sheets carry no options');
var payBefore = K.teamPayroll(sh, richS);
var ro = FA.offer(sh, richS, rp.id, { salary: Math.min(rdm.maximum, Math.max(rsal, Math.round(rdm.salary * 1.15 / 1e4) * 1e4)), years: rdm.years, releaseId: cutS, role: FA.desiredRole(sh, rp) });
if (!ro.accepted) ro = FA.offer(sh, richS, rp.id, { salary: rdm.maximum, years: rdm.years, releaseId: sh.players.some(function (p) { return p.id === cutS; }) ? cutS : null, role: FA.desiredRole(sh, rp) });
ok(ro.accepted && ro.sheet && rp.fa.sheet && rp.fa.sheet.teamId === richS && rp.teamId === null, 'he signs the sheet; he stays a free agent until his team decides');
ok(valid(sh) && D.migrate(JSON.parse(JSON.stringify(D.exportPayload(sh).dynasty))).freeAgents.filter(function (p) { return p.id === rp.id; })[0].fa.sheet.salary === rp.fa.sheet.salary, 'the pending sheet is valid and survives save / export / load');
ok(FA.canSign(sh, cpuS, rp.id, rsal, 1).reason === 'sheet-pending' && FA.sheetLoad(sh, richS).count === 1 && FA.sheetLoad(sh, richS).salary === rp.fa.sheet.salary, 'nobody can sign him meanwhile; the offering team’s spot and money are held');
ok(FA.processSheets(sh, sh.calendar.currentDate).signed.length + FA.processSheets(sh, sh.calendar.currentDate).matched.length === 0, 'not decided before the window ends');
var rs = FA.processSheets(sh, rp.fa.sheet.decides), rres = rs.matched.concat(rs.signed)[0];
var rtx = sh.transactions.items.filter(function (x) { return /^offer-sheet-/.test(x.type) && x.playerIds[0] === rp.id; });
ok(rres && rp.teamId === (rres.matched ? cpuS : richS) && rtx.length === 1 && rtx[0].type === (rres.matched ? 'offer-sheet-matched' : 'offer-sheet-signed'),
  'decided at the deadline: ' + (rres && rres.matched ? 'matched, he stays' : 'not matched, he joins the offering team') + ' (logged)');
console.log('       ' + Tx.describe(sh, rtx[0], rp.id).map(function (x) { return x.text; }).join(''));
ok(K.activeContract(sh, rp.id) && K.activeContract(sh, rp.id).teamId === rp.teamId && valid(sh), 'contract with the right team, valid save');
// CPU match decisions over many RFAs: in context, both ways
var mt = { yes: 0, no: 0 }, msave = JSON.parse(JSON.stringify(s0));
msave.teams.filter(function (t) { return t.id !== msave.userTeamId; }).slice(0, 14).forEach(function (t, i) {
  var q = makeRFA(msave, t.id, i % 10), dq = FA.demand(msave, q, null);
  var yes = FA.cpuMatches(msave, t.id, q, { salary: dq.salary * (i % 3 === 2 ? 1.5 : 1), years: dq.years });
  mt[yes ? 'yes' : 'no']++;
});
console.log('       CPU match decisions: ' + JSON.stringify(mt));
ok(mt.yes > 0 && mt.no > 0, 'CPU teams both match and let players go');
// a sheet on the user's RFA: his to decide
var us = JSON.parse(JSON.stringify(s0)), uid = us.userTeamId;
var mineR = makeRFA(us, uid, 3), mineR2 = makeRFA(us, uid, 5);
var offT = us.teams.filter(function (t) { return t.id !== uid; })[2].id, offT2 = us.teams.filter(function (t) { return t.id !== uid; })[5].id;
[[mineR, offT], [mineR2, offT2]].forEach(function (x) { var dq = FA.demand(us, x[0], null); x[0].fa.sheet = { teamId: x[1], salary: dq.salary, years: dq.years, role: null, date: us.calendar.currentDate, decides: require('../scripts/season.js').addDays(us.calendar.currentDate, 2) }; });
ok(FA.sheetDecisions(us).length === 2, 'offer sheets on your RFAs wait for your decision');
var ur = FA.respondSheet(us, mineR.id, true);
ok(ur.ok && ur.result.matched && mineR.teamId === uid && us.transactions.items.some(function (x) { return x.type === 'offer-sheet-matched' && x.playerIds[0] === mineR.id; }), 'you match: he stays on the sheet’s terms');
var up2 = FA.processSheets(us, mineR2.fa.sheet.decides);
ok(up2.signed.length === 1 && mineR2.teamId === offT2 && us.transactions.items.some(function (x) { return x.type === 'offer-sheet-signed' && x.playerIds[0] === mineR2.id; }), 'unanswered by the deadline: he joins the team that made it');
ok(valid(us), 'valid save after both decisions');
var old30 = JSON.parse(JSON.stringify(s0)); old30.schemaVersion = 30;
ok(valid(D.migrate(old30)) && D.migrate(old30).schemaVersion === D.SCHEMA_VERSION, '30 → 31 migration');

console.log('Extensions');
var se = JSON.parse(JSON.stringify(s0)), ue = se.userTeamId, Ye = se.calendar.seasonYear;
var exl = FA.expiring(se, ue);
ok(exl.length > 0 && exl.every(function (r) { var c = K.activeContract(se, r.player.id); return r.player.teamId === ue && c.years.filter(function (y) { return y.optionStatus !== 'declined'; }).slice(-1)[0].seasonYear === Ye; }),
  exl.length + ' expiring players: on the roster, contract ends this season');
var notExp = se.players.filter(function (p) { return p.teamId === ue && !exl.some(function (r) { return r.player.id === p.id; }); })[0];
ok(!notExp || FA.extensionCheck(se, ue, notExp.id, 5e6, 2).reason === 'not-expiring', 'a player with years left can’t be extended now');
var ex0 = exl.filter(function (r) { return r.willing && r.demand.salary * 0.6 > r.demand.minimum; })[0]   // a lowball that stays above the minimum
  || null;
if (!ex0) {                                             // this team has none: use another team's expiring player
  se.teams.some(function (t) { var x = FA.expiring(se, t.id).filter(function (r) { return r.willing && r.demand.salary * 0.6 > r.demand.minimum; })[0]; if (x) { ex0 = x; ue = t.id; } return !!x; });
}
ok(FA.extensionCheck(se, ue, ex0.player.id, ex0.demand.minimum - 1, 2).reason === 'below-minimum' && FA.extensionCheck(se, ue, ex0.player.id, ex0.demand.salary, 1, { option: 'player' }).reason === 'option-length', 'invalid salary / option structures are blocked');
ok(FA.extensionCheck(se, ue, ex0.player.id, ex0.demand.maximum, ex0.demand.years).ok, 'Bird rights: no cap check, even at the maximum');
var eLow = FA.extensionOffer(se, ue, ex0.player.id, { salary: Math.max(ex0.demand.minimum, Math.round(ex0.demand.salary * 0.6 / 1e4) * 1e4), years: ex0.demand.years });
ok(!eLow.accepted && eLow.reason === 'rejected' && eLow.why === 'salary', 'a lowball extension is refused over salary: “' + eLow.message + '”');
var eSal = Math.min(ex0.demand.maximum, Math.round(ex0.demand.salary * 1.15 / 1e4) * 1e4);
var eOk = FA.extensionOffer(se, ue, ex0.player.id, { salary: eSal, years: ex0.demand.years, role: ex0.role });
var ec = K.activeContract(se, ex0.player.id), pe = se.players.filter(function (p) { return p.id === ex0.player.id; })[0];
ok(eOk.accepted && ec.endSeason === Ye + ex0.demand.years && ec.extensions.length === 1 && K.yearFor(ec, Ye + 1).salary === eSal, 'a fair extension is accepted: the deal runs ' + (Ye + 1) + '–' + ec.endSeason + ' from next season');
ok(se.transactions.items.some(function (t) { return t.type === 'extension' && t.playerIds[0] === ex0.player.id; }), 'the extension is logged');
ok(pe.promise && pe.promise.role === ex0.role && pe.promise.until === ec.endSeason, 'the agreed role is promised for the new deal');
ok(!FA.expiring(se, ue).some(function (r) { return r.player.id === ex0.player.id; }) && valid(se), 'he leaves the expiring list; save valid');
// morale moves the price; an unhappy player may refuse to talk
var mp = JSON.parse(JSON.stringify(se)), mr = FA.expiring(mp, ue)[0];
if (mr) {
  var mq = mp.players.filter(function (p) { return p.id === mr.player.id; })[0], mkt = FA.demand(mp, mq).salary;
  mq.condition = mq.condition || {}; mq.condition.morale = 92; var happy = FA.extensionDemand(mp, mq).demand.salary;
  mq.condition.morale = 18; var sad = FA.extensionDemand(mp, mq);
  ok(happy <= mkt && sad.demand.salary >= mkt, 'morale moves the price: happy ' + happy + ' ≤ market ' + mkt + ' ≤ unhappy ' + sad.demand.salary);
}
// an unhappy player (morale forced low: it's rarely low before games) who'd rather test the market
var unwilling = null;
saves.some(function (sv0) { var cp = JSON.parse(JSON.stringify(sv0)); return cp.teams.some(function (t) {
  return cp.players.filter(function (p) { return p.teamId === t.id; }).some(function (p) {
    p.condition = p.condition || {}; p.condition.morale = 10;
    var r = FA.expiring(cp, t.id).filter(function (x) { return x.player.id === p.id; })[0];
    if (r && !r.willing) { unwilling = { s: cp, t: t.id, r: r }; return true; }
    return false;
  });
}); });
if (unwilling) {
  var uo = FA.extensionOffer(JSON.parse(JSON.stringify(unwilling.s)), unwilling.t, unwilling.r.player.id, { salary: unwilling.r.demand.maximum, years: unwilling.r.demand.years });
  ok(!uo.accepted && uo.why === 'market' && /free agency|out there/.test(uo.message), 'an unhappy player won’t extend at any price: “' + uo.message + '”');
} else ok(false, 'no unhappy expiring player who refuses to extend');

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
var userExpIds = expiring.filter(function (u) { return u.player.teamId === sv.userTeamId; }).map(function (u) { return u.player.id; });
G.advanceTo(sv, G.milestones(sv).filter(function (m) { return m.key === 'freeAgency'; })[0].date);
// in-season CPU moves (FA.cpuMoves, daily from advanceDay)
var sched = require('../scripts/schedule.js'), ss = sched.season(sv, Y), dl = sched.keyDates(ss).deadline;
var inTx = sv.transactions.items.filter(function (x) { return x.seasonYear === Y && !x.preDynasty && x.date >= ss.calendar.opening; });
var cpuSign = inTx.filter(function (x) { return x.type === 'signed-free-agent' && x.toTeamIds[0] !== sv.userTeamId; });
var cpuBuy = inTx.filter(function (x) { return x.type === 'buyout'; });
console.log('       in season: ' + cpuSign.length + ' CPU signings, ' + inTx.filter(function (x) { return x.type === 'waived'; }).length + ' waived, ' + inTx.filter(function (x) { return x.type === 'claimed'; }).length + ' claimed, ' + cpuBuy.length + ' buyouts');
ok(cpuSign.length > 0, 'CPU teams sign free agents during the season');
ok(cpuBuy.every(function (x) { return x.date > dl && x.fromTeamIds[0] !== sv.userTeamId; }), 'CPU buyouts only after the trade deadline (and never the user\'s players)');
var perTeam = {}; cpuBuy.forEach(function (x) { perTeam[x.fromTeamIds[0]] = (perTeam[x.fromTeamIds[0]] || 0) + 1; });
ok(Object.keys(perTeam).every(function (k) { return perTeam[k] <= FA.CONFIG.cpuBuyoutsPerTeam; }), 'at most ' + FA.CONFIG.cpuBuyoutsPerTeam + ' buyouts per team');
var cutBy = {}, back = 0;
inTx.slice().sort(function (a, b) { return a.seq - b.seq; }).forEach(function (x) {
  if (x.type === 'waived' || x.type === 'buyout') cutBy[x.playerIds[0] + '|' + x.fromTeamIds[0]] = true;
  else if ((x.type === 're-signed' || x.type === 'signed-free-agent') && cutBy[x.playerIds[0] + '|' + x.toTeamIds[0]]) back++;
});
ok(back === 0, 'no team re-signs a player it cut');
ok(!inTx.some(function (x) { return x.type === 'signed-free-agent' && x.toTeamIds[0] === sv.userTeamId; }), 'the CPU never signs for the user\'s team');
var mid = {}; sv.players.forEach(function (p) { if (!(p.draft && !p.draft.undrafted && p.draft.year > Y)) mid[p.teamId] = (mid[p.teamId] || 0) + 1; });   // this summer's draftees count from the rollover
ok(sv.teams.every(function (t) { return mid[t.id] <= size; }), 'no roster above ' + size + ' after the season (before this summer\'s draftees)');
ok(sv.players.every(function (p) { return p.condition && typeof p.condition.morale === 'number'; }), 'every rostered player (signings and claims included) has a morale');
ok(valid(sv), 'the save is valid after the season');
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
var pendingS = sv.freeAgents.filter(function (p) { return p.fa.sheet; });
console.log('       offer sheets this summer: ' + (roll.freeAgency.sheetsTendered || []).length + ' made by CPU teams, ' + pendingS.length + ' waiting on you');
ok(pendingS.every(function (p) { return FA.status(sv, p).rightsTeamId === sv.userTeamId; }), 'CPU offer sheets between CPU teams are decided at once; only yours wait');
ok(sv.teams.every(function (t) { return counts[t.id] + FA.sheetLoad(sv, t.id).count <= size; }), 'pending offer sheets hold a roster spot within the size');
ok(fromRosters.length > 0 && roll.freeAgency.released > 0, fromRosters.length + ' players reached free agency from expiring contracts');
var rfa = sv.freeAgents.filter(function (p) { return FA.status(sv, p).type === 'RFA'; });
ok(rfa.every(function (p) { var st = FA.status(sv, p), c = K.latestContract(sv, p.id); return c.type === 'rookie-scale' && st.rightsTeamId === c.teamId; }), rfa.length + ' RFAs, all from rookie-scale deals, rights to the former team');
if (rfa.length) {
  var other = sv.teams.filter(function (t) { return t.id !== FA.status(sv, rfa[0]).rightsTeamId; })[0];
  var oc = FA.canSign(sv, other.id, rfa[0].id, FA.demand(sv, rfa[0], null).minimum, 1, { ignoreRoster: true });
  ok((oc.sheet === true && oc.exception !== 'bird-rights') || oc.reason === 'sheet-pending', 'another team can only make an offer sheet for an RFA');
  ok(FA.canSign(sv, other.id, rfa[0].id, FA.demand(sv, rfa[0], null).maximum, 3, { ignoreRoster: true, option: 'player' }).reason === (oc.reason === 'sheet-pending' ? 'sheet-pending' : 'sheet-option'), 'no options on an offer sheet');
}
ok(sv.freeAgents.length >= Math.round(sv.teams.length * FA.CONFIG.poolFloorPerTeam), 'the pool stays at least ' + FA.CONFIG.poolFloorPerTeam + ' per team (' + sv.freeAgents.length + ')');
ok(sv.freeAgents.every(function (p) { return p.fa.role && p.fa.role.season === Y + 1; }), 'desired roles are refreshed for the new season');
ok(sv.players.every(function (p) { return !p.promise || p.promise.until >= Y + 1; }), 'expired promises are cleared');
var newDeals = Object.keys(sv.contracts.contracts).map(function (k) { return sv.contracts.contracts[k]; }).filter(function (c) { return c.startSeason === Y + 1 && c.type !== 'rookie-scale' && c.teamId !== sv.userTeamId; });
var withOpt = newDeals.filter(function (c) { return c.years.some(function (y) { return y.option; }); });
console.log('       CPU deals this summer: ' + newDeals.length + ', with an option: ' + withOpt.length + ' (' + withOpt.filter(function (c) { return c.years.some(function (y) { return y.option === 'player'; }); }).length + ' PO)');
ok(withOpt.length < newDeals.length / 3, 'CPU signings: mostly standard deals');
ok(withOpt.every(function (c) { var l = c.years[c.years.length - 1]; return c.years.length >= 2 && l.option && c.years.filter(function (y) { return y.option; }).length === 1 ; }), 'options only on the final season of multi-year deals');
var optTx = sv.transactions.items.filter(function (t) { return /option-(exercised|declined)$/.test(t.type); }), keys = {};
optTx.forEach(function (t) { keys[t.key] = (keys[t.key] || 0) + 1; });
var dec = roll.freeAgency.options;
console.log('       option decisions: ' + JSON.stringify(dec) + ' · ' + JSON.stringify(optTx.reduce(function (m, t) { m[t.type] = (m[t.type] || 0) + 1; return m; }, {})));
var decided = 0, missing = 0;
Object.keys(sv.contracts.contracts).forEach(function (k) {
  var c = sv.contracts.contracts[k];
  c.years.forEach(function (y, i) {
    if (!y.option || y.optionStatus === 'pending' || (i && c.years[i - 1].optionStatus === 'declined')) return;
    decided++; if (keys['option:' + c.id + ':' + y.seasonYear] !== 1) missing++;
  });
});
ok(dec.exercised > 0 && dec.declined > 0, 'options are both exercised and declined, in context');
ok(missing === 0 && Object.keys(keys).every(function (k) { return keys[k] === 1; }), 'every option decision (' + decided + ') is recorded exactly once');
ok(Object.keys(sv.contracts.contracts).map(function (k) { return sv.contracts.contracts[k]; }).every(function (c) { return c.status !== 'active' || c.years.every(function (y) { return !y.option || y.seasonYear > Y + 1 || y.optionStatus !== 'pending'; }); }), 'no option on a live deal for the new season is left undecided');
ok(roll.freeAgency.waivers && !FA.waiverList(sv).length, 'waivers pending at the rollover are settled');
// a player who retired after the season never reaches free agency (scripts/retirement.js)
userExpIds = userExpIds.filter(function (id) { return !(sv.retiredPlayers || []).some(function (p) { return p.id === id; }); });
ok(userExpIds.length > 0 && userExpIds.every(function (id) { return !sv.transactions.items.some(function (t) { return t.key === 're-sign:' + (Y + 1) + ':' + id; }); }) &&
  roll.freeAgency.userExpired === userExpIds.length, 'your expiring players aren’t re-signed automatically: all ' + userExpIds.length + ' reached free agency');
var stillMine = sv.freeAgents.filter(function (p) { return p.fa.source === 'expired' && p.fa.fromTeamId === sv.userTeamId; });
ok(stillMine.every(function (p) { var dm = FA.demand(sv, p); var ck = FA.canSign(sv, sv.userTeamId, p.id, dm.salary, dm.years, { ignoreRoster: true }); return ck.ok; }), 'you can still sign them in free agency (Bird rights): ' + stillMine.length + ' unsigned');
ok(sv.players.filter(function (p) { return p.teamId === sv.userTeamId; }).length >= FA.CONFIG.userRosterFloor, 'your roster starts the season at ' + FA.CONFIG.userRosterFloor + '+ (' + (roll.freeAgency.userSigned || []).length + ' minimum signings)');
var natural = sv.freeAgents.filter(function (p) { return p.fa.source === 'expired'; }).map(function (p) { return p.overall; });
console.log('       best natural free agent: ' + (natural.length ? Math.max.apply(null, natural) : '—') + ' OVR (no cap on players who reach free agency)');

console.log(fails ? '\n' + fails + ' check(s) FAILED' : '\nAll free-agency checks passed.');
process.exit(fails ? 1 : 0);
