#!/usr/bin/env node
/* Validates HDReputation (scripts/reputation.js) with the real league, free agency and trades:
     A setup: schema, empty store at the baselines, valid save
     B agent trust: lowball offers (once a day per player; fair offers don't count), releases,
       cuts before a guarantee date (the larger hit), buyouts, signings, extensions, trading a
       new signing; only the user's team counts (CPU releases / signings don't)
     C effects on asks: a client's floor with the user's team follows his agent's trust; other
       teams and other agents unaffected; trust 60 = no change
     D GM relations: lowball proposals (once a day per team), completed trades; the margin a GM
       needs for the user's deals follows the relation; CPU-to-CPU deals unaffected; call weight
     E new season: drift toward the baseline, keys cleared, once per season
     G overview, save / load, migration from 43, determinism (no random draws)
     F hostile agents: under CONFIG.hostileBelow the agent refuses the user's team (offers,
       extensions, 10-day checks; reason 'agent-refuses'); CPU teams and other agents unaffected;
       buyouts stay open; the next season's drift reopens talks
   Usage: node tools/validate-reputation.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var fakeUUID = function () { return 'rep-check-' + SEED + '-' + Math.floor(Math.random() * 1e9).toString(36); };
try { Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: fakeUUID }, configurable: true, writable: true }); } catch (e) { /* keep the real one */ }
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var FA = require('../scripts/free-agency.js');
var T = require('../scripts/trades.js');
var K = require('../scripts/contracts.js');
var S = require('../scripts/season.js');
var RP = require('../scripts/reputation.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function valid(s) { var v = D.validateDynasty(clone(s)); return v.valid ? '' : v.errors.join('; '); }
function roster(s, tid) { return s.players.filter(function (p) { return p.teamId === tid; }); }
function agentOf(s, p) { return FA.agentFor(s, p).id; }
function lastKind(s) { var l = s.reputation.log; return l.length ? l[l.length - 1].kind : null; }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'Rep League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var user = base.userTeamId, Y = base.calendar.seasonYear;
var cpu = base.teams.find(function (t) { return t.id !== user; }).id;
console.log('League (seed ' + SEED + ') on ' + base.calendar.currentDate);
// a free agent the user can actually sign (a roster spot opened first)
function withSpot(s) { var w = roster(s, user).sort(function (a, b) { return a.overall - b.overall; })[0]; FA.release(s, user, w.id); s.reputation = clone(base.reputation); return s; }   // the release isn't under test here
function bestFA(s) { return s.freeAgents.slice().sort(function (a, b) { return b.overall - a.overall; })[0]; }

console.log('A) setup');
(function () {
  var s = clone(base);
  ok(s.schemaVersion === D.SCHEMA_VERSION && D.SCHEMA_VERSION >= 44 && RP.isValid(s.reputation), 'schema ' + s.schemaVersion + ', reputation valid');
  ok(!Object.keys(s.reputation.agents).length && !Object.keys(s.reputation.gms).length && !s.reputation.log.length, 'empty store');
  var p = roster(s, user)[0];
  ok(RP.agentTrust(s, agentOf(s, p)) === RP.CONFIG.agentBase && RP.gmRelation(s, cpu) === RP.CONFIG.gmBase && RP.askAdjust(s, p) === 0 && RP.gmMargin(s, cpu) === 0 && RP.callWeight(s, cpu) === 1, 'baselines: trust 60, relation 50, no effect');
  ok(!valid(s), 'new dynasty validates ' + valid(s));
})();

console.log('B) agent trust');
(function () {
  // lowball
  var s = withSpot(clone(base)), p = bestFA(s), ag = agentOf(s, p), dm = FA.demand(s, p);
  var r = FA.offer(s, user, p.id, { salary: Math.max(dm.minimum, Math.round(dm.salary * 0.5 / 10000) * 10000), years: dm.years });
  ok(!r.accepted && r.reason === 'rejected' && RP.agentTrust(s, ag) === 60 + RP.CONFIG.deltas.lowball && lastKind(s) === 'lowball', 'lowball offer: trust ' + RP.agentTrust(s, ag));
  FA.offer(s, user, p.id, { salary: Math.max(dm.minimum, Math.round(dm.salary * 0.5 / 10000) * 10000), years: dm.years });
  ok(RP.agentTrust(s, ag) === 60 + RP.CONFIG.deltas.lowball, 'a second lowball the same day doesn’t count twice');
  var s2 = withSpot(clone(base)), p2 = bestFA(s2), dm2 = FA.demand(s2, p2), fl = FA.evaluate(s2, user, p2, dm2.salary, dm2.years, dm2).floor;
  FA.offer(s2, user, p2.id, { salary: Math.round(fl * 0.95 / 10000) * 10000, years: dm2.years });
  ok(!s2.reputation.log.length, 'an offer just under his number isn’t a lowball');
  // signing
  var s3 = withSpot(clone(base)), p3 = bestFA(s3), dm3 = FA.demand(s3, p3);
  var r3 = FA.offer(s3, user, p3.id, { salary: Math.min(dm3.maximum, Math.round(dm3.salary * 1.25 / 10000) * 10000), years: dm3.years });
  ok(r3.accepted && RP.agentTrust(s3, agentOf(s3, p3)) === 60 + RP.CONFIG.deltas.signed && lastKind(s3) === 'signed', 'signing a client: +' + RP.CONFIG.deltas.signed + (r3.accepted ? '' : ' (offer ' + r3.reason + ')'));
  // trading him straight away: flip
  if (r3.accepted) {
    var signed = s3.players.find(function (x) { return x.id === p3.id; }), c3 = K.activeContract(s3, p3.id), before = RP.agentTrust(s3, agentOf(s3, p3));
    ok(RP.onTraded(s3, user, signed, c3) && RP.agentTrust(s3, agentOf(s3, p3)) === before + RP.CONFIG.deltas.flip, 'trading him weeks after signing: ' + RP.CONFIG.deltas.flip);
    var c4 = clone(c3); c4.signedDate = S.addDays(s3.calendar.currentDate, -(RP.CONFIG.flipDays + 1));
    ok(RP.onTraded(s3, user, signed, c4) === null, 'after ' + RP.CONFIG.flipDays + ' days it’s ordinary business');
  }
  // release; release before a guarantee date
  var s4 = clone(base), q = roster(s4, user).sort(function (a, b) { return a.overall - b.overall; })[0], ag4 = agentOf(s4, q);
  FA.release(s4, user, q.id);
  ok(RP.agentTrust(s4, ag4) === 60 + RP.CONFIG.deltas.release && lastKind(s4) === 'release', 'release under contract: ' + RP.CONFIG.deltas.release);
  var s5 = clone(base), q5 = roster(s5, user).sort(function (a, b) { return a.overall - b.overall; })[0], c5 = K.activeContract(s5, q5.id);
  var y5 = c5.years.find(function (y) { return y.seasonYear === Y; }); y5.guarantee = 'none'; y5.guaranteeDate = S.addDays(s5.calendar.currentDate, 10);
  FA.release(s5, user, q5.id);
  ok(lastKind(s5) === 'release-guarantee' && RP.agentTrust(s5, agentOf(s5, q5)) === 60 + RP.CONFIG.deltas['release-guarantee'], 'cut 10 days before his guarantee date: ' + RP.CONFIG.deltas['release-guarantee']);
  var s6 = clone(base), q6 = roster(s6, user).sort(function (a, b) { return a.overall - b.overall; })[0], y6 = K.activeContract(s6, q6.id).years.find(function (y) { return y.seasonYear === Y; });
  y6.guarantee = 'none'; y6.guaranteeDate = S.addDays(s6.calendar.currentDate, 90);
  FA.release(s6, user, q6.id);
  ok(lastKind(s6) === 'release', 'a cut 90 days before the date is an ordinary release');
  // buyout
  var s7 = clone(base), q7 = roster(s7, user).sort(function (a, b) { return b.age - a.age; })[0], bt = FA.buyoutTerms(s7, user, q7.id);
  if (bt.ok) {
    var b7 = FA.buyout(s7, user, q7.id, bt.owed);
    ok(b7.accepted && lastKind(s7) === 'buyout' && s7.reputation.log.length === 1, 'buyout: ' + RP.CONFIG.deltas.buyout + ' (and not also a release)');
  } else ok(true, 'buyout not available on this roster (' + bt.reason + ')');
  // CPU moves don't count
  var s8 = clone(base), cq = roster(s8, cpu).sort(function (a, b) { return a.overall - b.overall; })[0];
  FA.release(s8, cpu, cq.id);
  ok(!s8.reputation.log.length, 'a CPU team’s release isn’t tracked');
  // extension
  var s9 = clone(base), ex = FA.expiring(s9, user).filter(function (x) { return x.willing && x.check && x.check.ok; })[0];
  if (ex) {
    var e9 = FA.extensionOffer(s9, user, ex.player.id, { salary: Math.min(ex.demand.maximum, Math.round(ex.demand.salary * 1.3 / 10000) * 10000), years: ex.demand.years, role: ex.role });
    ok(e9.accepted && lastKind(s9) === 'extended' && RP.agentTrust(s9, agentOf(s9, ex.player)) === 60 + RP.CONFIG.deltas.extended, 'extension: +' + RP.CONFIG.deltas.extended + (e9.accepted ? '' : ' (' + e9.reason + ')'));
  } else ok(true, 'no extension candidate on this roster');
  ok(!valid(s4) && !valid(s5), 'saves validate');
})();

console.log('C) effects on asks');
(function () {
  var s = withSpot(clone(base)), p = bestFA(s), ag = agentOf(s, p), dm = FA.demand(s, p);
  var f0 = FA.evaluate(s, user, p, dm.salary, dm.years, dm).floor, fc = FA.evaluate(s, cpu, p, dm.salary, dm.years, dm).floor;
  s.reputation.agents[ag] = { trust: 0, events: [] };
  var f1 = FA.evaluate(s, user, p, dm.salary, dm.years, dm).floor;
  s.reputation.agents[ag].trust = 100;
  var f2 = FA.evaluate(s, user, p, dm.salary, dm.years, dm).floor;
  ok(f1 > f0 && f2 < f0, 'floor with the user: trust 0 ' + Math.round(f1) + ' > trust 60 ' + Math.round(f0) + ' > trust 100 ' + Math.round(f2));
  ok(Math.abs(RP.askAdjust(s, p) - (60 - 100) * RP.CONFIG.askPerPoint) < 1e-9, 'ask adjust at trust 100 = ' + RP.askAdjust(s, p));
  ok(FA.evaluate(s, cpu, p, dm.salary, dm.years, dm).floor === fc, 'other teams unaffected');
  var other = s.freeAgents.find(function (x) { return agentOf(s, x) !== ag; });
  ok(!other || RP.askAdjust(s, other) === 0, 'other agents’ clients unaffected');
})();

console.log('D) GM relations');
(function () {
  var s = clone(base), C = T.context(s);
  var mine = roster(s, user).sort(function (a, b) { return a.overall - b.overall; }), theirs = roster(s, cpu).sort(function (a, b) { return b.overall - a.overall; });
  var junk = { teams: [user, cpu], assets: [{ kind: 'player', id: mine[0].id, from: user, to: cpu }, { kind: 'player', id: theirs[0].id, from: cpu, to: user }] };
  var res = T.submit(s, junk);
  ok(res.ok && !res.accepted && RP.gmRelation(s, cpu) === 50 + RP.CONFIG.deltas['trade-lowball'], 'lowball proposal: relation ' + RP.gmRelation(s, cpu) + ' (' + res.reason + ')');
  T.submit(s, junk);
  ok(RP.gmRelation(s, cpu) === 50 + RP.CONFIG.deltas['trade-lowball'], 'once per team a day');
  // the margin follows the relation
  var d0 = T.decide(s, junk, cpu, {}, C), s2 = clone(base);
  s2.reputation.gms[cpu] = { rel: 0, events: [] }; var dLo = T.decide(s2, junk, cpu, {}, T.context(s2));
  s2.reputation.gms[cpu].rel = 100; var dHi = T.decide(s2, junk, cpu, {}, T.context(s2));
  ok(dLo.gap > dHi.gap && Math.abs((dLo.gap - dHi.gap) - 100 * RP.CONFIG.marginPerPoint) < 1e-6, 'gap at relation 0 ' + dLo.gap.toFixed(4) + ' > at 100 ' + dHi.gap.toFixed(4));
  var other = s2.teams.find(function (t) { return t.id !== user && t.id !== cpu; }).id;
  var cpuDeal = { teams: [other, cpu], assets: [{ kind: 'player', id: roster(s2, other)[0].id, from: other, to: cpu }, { kind: 'player', id: theirs[0].id, from: cpu, to: other }] };
  var e1 = T.decide(s2, cpuDeal, cpu, {}, T.context(s2)); s2.reputation.gms[cpu].rel = 0; var e2 = T.decide(s2, cpuDeal, cpu, {}, T.context(s2));
  ok(e1.accept === e2.accept && e1.gap === e2.gap, 'CPU-to-CPU deals unaffected');
  ok(RP.callWeight(s2, cpu) === RP.CONFIG.callWeight[0] && (s2.reputation.gms[cpu].rel = 100, RP.callWeight(s2, cpu) === RP.CONFIG.callWeight[1]), 'offer-call weight ' + RP.CONFIG.callWeight.join(' → '));
  // a completed trade (one the CPU accepts: it gets the better player)
  var s3 = clone(base), done = null;
  s3.teams.filter(function (t) { return t.id !== user; }).some(function (t) {
    var give = roster(s3, user).sort(function (a, b) { return b.overall - a.overall; }), get = roster(s3, t.id).sort(function (a, b) { return a.overall - b.overall; });
    for (var i = 0; i < 4 && !done; i++) for (var j = 0; j < 4 && !done; j++) {
      var deal = { teams: [user, t.id], assets: [{ kind: 'player', id: give[i].id, from: user, to: t.id }, { kind: 'player', id: get[j].id, from: t.id, to: user }] };
      if (T.validate(s3, deal, T.context(s3)).ok && T.decide(s3, deal, t.id, {}, T.context(s3)).accept) { var ex = T.execute(s3, deal); if (ex.completed) done = t.id; }
    }
    return !!done;
  });
  ok(done && RP.gmRelation(s3, done) === 50 + RP.CONFIG.deltas.trade && lastKind(s3) === 'trade', 'completed trade: +' + RP.CONFIG.deltas.trade + ' with ' + done);
  ok(!valid(s3), 'save after the trade validates ' + valid(s3));
})();

console.log('E) new season');
var rolled;
(function () {
  var s = clone(base), p = roster(s, user)[0], ag = agentOf(s, p);
  s.reputation.agents[ag] = { trust: 20, events: [] }; s.reputation.gms[cpu] = { rel: 90, events: [] }; s.reputation.keys.x = s.calendar.currentDate;
  var fa = G.milestones(s).find(function (m) { return m.key === 'freeAgency'; });
  G.advanceTo(s, fa.date);
  var roll = G.startNextSeason(s);
  ok(roll.started && s.reputation.season === Y + 1, 'next season started');
  ok(s.reputation.agents[ag].trust === Math.round((20 + 40 * RP.CONFIG.drift) * 10) / 10 && s.reputation.gms[cpu].rel === Math.round((90 - 40 * RP.CONFIG.drift) * 10) / 10, 'drift: trust 20 → ' + s.reputation.agents[ag].trust + ', relation 90 → ' + s.reputation.gms[cpu].rel);
  ok(!s.reputation.keys.x, 'once-only keys cleared');
  var t = s.reputation.agents[ag].trust; RP.onNewSeason(s);
  ok(s.reputation.agents[ag].trust === t, 'drift runs once per season');
  ok(!valid(s), 'rolled-over save validates ' + valid(s));
  rolled = s;
})();

console.log('F) hostile agents refuse to negotiate');
(function () {
  var s = withSpot(clone(base)), p = bestFA(s), ag = agentOf(s, p), dm = FA.demand(s, p);
  ok(!RP.refuses(s, user, p) && FA.canSign(s, user, p.id, dm.salary, dm.years).reason !== 'agent-refuses', 'trust 60: talks open');
  s.reputation.agents[ag] = { trust: RP.CONFIG.hostileBelow, events: [] };
  ok(!RP.refuses(s, user, p) && RP.label(RP.CONFIG.hostileBelow) === 'Strained', 'trust ' + RP.CONFIG.hostileBelow + ' (Strained): still talks');
  s.reputation.agents[ag].trust = RP.CONFIG.hostileBelow - 0.1;
  ok(RP.refuses(s, user, p) && RP.label(s.reputation.agents[ag].trust) === 'Hostile', 'under ' + RP.CONFIG.hostileBelow + ' (Hostile): refuses');
  var c = FA.canSign(s, user, p.id, dm.maximum, dm.years);
  ok(!c.ok && c.reason === 'agent-refuses', 'free-agent offer check: ' + c.reason);
  var before = JSON.stringify(s.reputation), r = FA.offer(s, user, p.id, { salary: dm.maximum, years: dm.years });
  ok(!r.accepted && p.teamId !== user && JSON.stringify(s.reputation) === before, 'max offer refused (' + (r.reason || '?') + '), and no trust change for asking');
  var av = FA.available(s, user).find(function (x) { return x.player.id === p.id; });
  ok(av && av.check.reason === 'agent-refuses', 'free-agent list marks him: ' + (av && av.check.reason));
  var sh = FA.shortCheck(s, user, p.id, '10-day');
  ok(!sh.ok && sh.reason === 'agent-refuses', '10-day check: ' + sh.reason);
  ok(FA.canSign(s, cpu, p.id, dm.salary, dm.years).reason !== 'agent-refuses' && !RP.refuses(s, cpu, p), 'CPU teams still deal with him');
  var other = s.freeAgents.find(function (x) { return agentOf(s, x) !== ag; });
  ok(!other || !RP.refuses(s, user, other), 'other agents’ clients unaffected');
  // extension of a hostile agent's client on the user's roster
  var s2 = clone(base), ex = FA.expiring(s2, user).filter(function (x) { return x.willing && x.check && x.check.ok; })[0];
  if (ex) {
    s2.reputation.agents[agentOf(s2, ex.player)] = { trust: 10, events: [] };
    var ec = FA.extensionCheck(s2, user, ex.player.id, ex.demand.maximum, ex.demand.years);
    var eo = FA.extensionOffer(s2, user, ex.player.id, { salary: ex.demand.maximum, years: ex.demand.years, role: ex.role });
    ok(!ec.ok && ec.reason === 'agent-refuses' && !eo.accepted, 'extension refused (' + ec.reason + ' / ' + eo.reason + ')');
  } else ok(true, 'no extension candidate on this roster');
  // buyouts stay open: they get the client paid and out
  var s3 = clone(base), q = roster(s3, user).sort(function (a, b) { return b.age - a.age; })[0];
  s3.reputation.agents[agentOf(s3, q)] = { trust: 10, events: [] };
  var bt = FA.buyoutTerms(s3, user, q.id);
  ok(bt.reason !== 'agent-refuses', 'buyout terms still offered (' + (bt.ok === false ? bt.reason : 'ok') + ')');
  ok(!valid(s), 'save validates');
  // the next season's drift reopens talks (E left this agent at 20 → drifted)
  var rs = clone(rolled), drifted = Math.round((20 + (RP.CONFIG.agentBase - 20) * RP.CONFIG.drift) * 10) / 10;
  var aid = Object.keys(rs.reputation.agents).find(function (k) { return rs.reputation.agents[k].trust === drifted; });
  var rp = aid && rs.players.concat(rs.freeAgents || []).find(function (x) { return agentOf(rs, x) === aid; });
  ok(!!rp && drifted >= RP.CONFIG.hostileBelow && !RP.refuses(rs, user, rp), 'trust 20 drifts to ' + drifted + ' next season: talks reopen');
  ok(RP.overview(s).agents.find(function (a) { return a.id === ag; }).refuses === true, 'overview flags the agent');
})();

console.log('G) overview, save / load');
(function () {
  var s = clone(rolled), ov = RP.overview(s);
  ok(ov.agents.length === FA.agents(s).length && ov.gms.length === s.teams.length - 1 && typeof ov.score === 'number', 'overview: ' + ov.agents.length + ' agents, ' + ov.gms.length + ' GMs, reputation ' + ov.score + ' (' + ov.label + ')');
  var all = ov.agents.map(function (a) { return a.trust; }).concat(ov.gms.map(function (g) { return g.rel; }));
  ok(ov.score === Math.round(all.reduce(function (a, b) { return a + b; }, 0) / all.length), 'reputation = the average relationship');
  ok(ov.agents.filter(function (a) { return a.clients.length; }).reduce(function (n, a) { return n + a.clients.length; }, 0) === roster(s, s.userTeamId).length, 'every player on your roster listed under his agent');
  ok(JSON.stringify(clone(s).reputation) === JSON.stringify(s.reputation) && !valid(s), 'JSON round trip');
  var m = clone(base); delete m.reputation; m.schemaVersion = 43;
  var mm = D.migrate(m);
  ok(mm.schemaVersion === D.SCHEMA_VERSION && RP.isValid(mm.reputation) && !valid(mm), 'migrated from 43');
  var bad = clone(base); bad.reputation.gms[cpu] = { rel: 140, events: [] };
  ok(!!valid(bad), 'out-of-range relation rejected');
  var a = clone(base), b = clone(base), pa = roster(a, user)[0];
  FA.release(a, user, pa.id); FA.release(b, user, pa.id);
  ok(JSON.stringify(a.reputation) === JSON.stringify(b.reputation), 'deterministic (no random draws)');
})();

console.log((fails ? fails + ' FAILED' : 'ALL PASS') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
process.exit(fails ? 1 : 0);
