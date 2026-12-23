/* ==========================================================================
   HOOPS DYNASTY — reputation: the user GM's relationships with player agents
   and with the CPU general managers (GM Office PR3). No DOM.
   Only the user's own moves count: CPU teams' dealings aren't tracked.

   Stored in save.reputation:
     { version,
       agents: { [agentId]: { trust (0–100), events: [Event] } },        HDFreeAgency agents
       gms:    { [teamId]:  { rel (0–100),   events: [Event] } },        HDTrades CPU general managers
       keys:   { [key]: date },                                          once-only guards (pruned)
       log:    [ Event & { who: 'agent'|'gm', id } ] }                   newest last
     Event = { date, kind, delta, text, playerId?, teamId? }
   Missing entries read as the baseline (agents CONFIG.agentBase, GMs CONFIG.gmBase).

   AGENT TRUST (per agent; every client of that agent feels it)
     hurt:  a lowball offer (rejected, salary under CONFIG.lowball of what he'd take) to a free
            agent or for an extension; releasing a client under contract; releasing one whose
            season isn't fully guaranteed within CONFIG.vestWindow days of its guarantee date
            ("cut before the guarantee deadline", the larger hit); a buyout; trading a client
            within CONFIG.flipDays of signing him.
     help:  signing a client (free agent or offer sheet), extending one.
     effect: the agent's clients ask the user's team for more or less — HDFreeAgency.evaluate
            adds askAdjust(trust) to what a client will take: (CONFIG.agentBase − trust) ×
            CONFIG.askPerPoint (trust 0 → +9%, base 60 → 0, 100 → −6%). Free-agent offers,
            offer sheets and extensions alike.
            Hostile (trust under CONFIG.hostileBelow): the agent refuses to negotiate with the
            user's team at all (refuses(): HDFreeAgency canSign / shortCheck / extensionCheck /
            convertCheck answer 'agent-refuses'); buyouts stay open. Only the new-season drift
            brings the agent back (24 → about 35 a season later).
   GM RELATIONS (per CPU team)
     hurt:  a lowball trade proposal (rejected with a value gap over CONFIG.lowballGap).
     help:  completing a trade with them.
     effect: the margin that GM needs to accept the user's proposals
            (HDTrades.threshold: + (CONFIG.gmBase − rel) × CONFIG.marginPerPoint), and how often
            they call with offers (HDTrades.userOffer: weight × callWeight(rel)).
   Each new season everything drifts CONFIG.drift of the way back to the baseline.
   GM reputation (summary) = the average trust / relation across every agent and CPU GM; it's a
   readout, nothing reads it.

     HDReputation.ensure(save) / isValid(store)
     HDReputation.agentTrust(save, agentId)   gmRelation(save, teamId)
     HDReputation.askAdjust(save, player)     refuses(save, teamId, player)     gmMargin(save, teamId)   callWeight(save, teamId)
     HDReputation.record(save, who, id, kind, extra)      (the hooks below call it)
     HDReputation.onOffer / onSigned / onExtended / onRelease / onBuyout / onTraded / onProposal / onTrade
     HDReputation.overview(save) -> { score, label, agents: [...], gms: [...], log }
     HDReputation.onNewSeason(save)
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? { Season: require('./season.js') } : { Season: root.HDSeason };
  });
  if (node) module.exports = api;
  else root.HDReputation = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';
  // the person's own pronouns (scripts/personnel.js; they/them when no gender is on record)
  function Pers() { return typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js'); }  // eslint-disable-line no-undef

  var cachedDeps = null;
  function deps() { return cachedDeps || (cachedDeps = depsFn()); }
  function FA() { return typeof module === 'object' && module.exports ? require('./free-agency.js') : (typeof self !== 'undefined' ? self.HDFreeAgency : null); }
  function TR() { return typeof module === 'object' && module.exports ? require('./trades.js') : (typeof self !== 'undefined' ? self.HDTrades : null); }

  var VERSION = 1;
  var CONFIG = {
    agentBase: 60, gmBase: 50,
    hostileBelow: 25,                 // under this an agent won't negotiate with the user's team (the 'Hostile' label)
    askPerPoint: 0.0015,              // ask change per trust point below the base
    marginPerPoint: 0.00012,          // trade margin per relation point below the base (pro margin is 0.004 + 0.04·value)
    callWeight: [0.5, 1.5],           // offer-call weight at relation 0 and 100
    lowball: 0.85,                    // an offer under 85% of what he'd take is a lowball
    lowballGap: 0.02,                 // a rejected proposal this far short in trade value is a lowball
    vestWindow: 30,                   // days before a guarantee date that a cut stings most
    flipDays: 45,                     // trading a client this soon after signing him
    drift: 0.3,                       // share of the way back to the base each new season
    events: 8, logKeep: 80,
    deltas: {
      lowball: -2, release: -3, 'release-guarantee': -7, buyout: -1, flip: -4,
      signed: 2, extended: 3,
      'trade-lowball': -3, trade: 5
    }
  };
  var KIND_TEXT = {
    lowball: 'Lowball offer to {p}', release: 'Released {p}', 'release-guarantee': 'Cut {p} before {his} guarantee date', buyout: 'Bought out {p}',
    flip: 'Traded {p} weeks after signing {him}', signed: 'Signed {p}', extended: 'Extended {p}',
    'trade-lowball': 'Lowball trade proposal', trade: 'Completed a trade'
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function today(save) { return save.calendar.currentDate; }
  function Y(save) { return save.calendar.seasonYear; }
  function nm(p) { return p ? p.firstName + ' ' + p.lastName : 'a player'; }

  function ensure(save) {
    if (!save.reputation || typeof save.reputation !== 'object') save.reputation = { version: VERSION, agents: {}, gms: {}, keys: {}, log: [], season: Y(save) };
    var s = save.reputation;
    s.agents = s.agents || {}; s.gms = s.gms || {}; s.keys = s.keys || {}; s.log = s.log || [];
    if (s.season == null) s.season = Y(save);
    return s;
  }
  function isValid(s) {
    if (!s || typeof s !== 'object' || s.version !== VERSION || !s.agents || !s.gms || !s.keys || !Array.isArray(s.log)) return false;
    function okRec(r, k) { return r && typeof r[k] === 'number' && r[k] >= 0 && r[k] <= 100 && Array.isArray(r.events); }
    return Object.keys(s.agents).every(function (id) { return okRec(s.agents[id], 'trust'); }) && Object.keys(s.gms).every(function (id) { return okRec(s.gms[id], 'rel'); });
  }

  function agentTrust(save, agentId) { var s = save.reputation, r = s && s.agents[agentId]; return r ? r.trust : CONFIG.agentBase; }
  function gmRelation(save, teamId) { var s = save.reputation, r = s && s.gms[teamId]; return r ? r.rel : CONFIG.gmBase; }
  function agentIdOf(save, p) { var F = FA(); return p && F && F.agentFor && save.freeAgency ? F.agentFor(save, p).id : (p && p.agentId) || null; }

  /** The change in what a player will take from the user's team (a fraction: 0.03 = asks 3% more). */
  function askAdjust(save, p) {
    if (!save.reputation || !p) return 0;
    var id = agentIdOf(save, p);
    return id ? (CONFIG.agentBase - agentTrust(save, id)) * CONFIG.askPerPoint : 0;
  }
  /** True when the player's agent won't negotiate with this team (the user's, at Hostile trust). */
  function refuses(save, teamId, p) {
    if (!save.reputation || !p || teamId !== save.userTeamId) return false;
    var id = agentIdOf(save, p);
    return !!id && agentTrust(save, id) < CONFIG.hostileBelow;
  }
  function gmMargin(save, teamId) { return save.reputation ? (CONFIG.gmBase - gmRelation(save, teamId)) * CONFIG.marginPerPoint : 0; }
  function callWeight(save, teamId) { var w = CONFIG.callWeight; return save.reputation ? w[0] + (w[1] - w[0]) * gmRelation(save, teamId) / 100 : 1; }

  function label(v) { return v >= 80 ? 'Excellent' : v >= 65 ? 'Good' : v >= 45 ? 'Neutral' : v >= CONFIG.hostileBelow ? 'Strained' : 'Hostile'; }

  /**
   * Records one event. who: 'agent' | 'gm'; id: agentId | teamId. extra: { player, key, text }.
   * A key makes the event once-only. -> the event or null
   */
  function record(save, who, id, kind, extra) {
    if (!save.reputation || !id) return null;
    extra = extra || {};
    var s = save.reputation;
    if (extra.key) { if (s.keys[extra.key]) return null; s.keys[extra.key] = today(save); }
    var delta = CONFIG.deltas[kind] || 0, map = who === 'agent' ? s.agents : s.gms, field = who === 'agent' ? 'trust' : 'rel';
    var r = map[id] || (map[id] = { events: [] });
    if (typeof r[field] !== 'number') r[field] = who === 'agent' ? CONFIG.agentBase : CONFIG.gmBase;
    r[field] = clamp(Math.round((r[field] + delta) * 10) / 10, 0, 100);
    var ev = { date: today(save), kind: kind, delta: delta, text: extra.text || Pers().fill((KIND_TEXT[kind] || kind).replace('{p}', nm(extra.player)), extra.player) };
    if (extra.player) ev.playerId = extra.player.id;
    r.events.push(ev);
    if (r.events.length > CONFIG.events) r.events.splice(0, r.events.length - CONFIG.events);
    s.log.push(Object.assign({ who: who, id: id }, ev));
    if (s.log.length > CONFIG.logKeep) s.log.splice(0, s.log.length - CONFIG.logKeep);
    return ev;
  }
  function userTeam(save, teamId) { return !!save.reputation && teamId === save.userTeamId; }
  function agentEvent(save, p, kind, key) { var id = agentIdOf(save, p); return id ? record(save, 'agent', id, kind, { player: p, key: key }) : null; }

  /* --- hooks (HDFreeAgency, HDTrades) --------------------------------------------------------- */

  // a rejected offer: a lowball when the salary is well under what he'd take (once per player a day)
  function onOffer(save, teamId, p, salary, floor) {
    if (!userTeam(save, teamId) || !(floor > 0) || salary >= floor * CONFIG.lowball) return null;
    return agentEvent(save, p, 'lowball', 'lowball:' + p.id + ':' + today(save));
  }
  function onSigned(save, teamId, p) { return userTeam(save, teamId) ? agentEvent(save, p, 'signed') : null; }
  function onExtended(save, teamId, p) { return userTeam(save, teamId) ? agentEvent(save, p, 'extended') : null; }
  // a release under contract; c = his contract before the waive (the current season decides the guarantee)
  function onRelease(save, teamId, p, c) {
    if (!userTeam(save, teamId) || !c) return null;
    var S = deps().Season, y = (c.years || []).filter(function (x) { return x.seasonYear === Y(save); })[0];
    var pre = y && y.guarantee !== 'full' && y.guaranteeDate && S.compareDates(today(save), y.guaranteeDate) < 0 && S.daysBetween(today(save), y.guaranteeDate) <= CONFIG.vestWindow;
    return agentEvent(save, p, pre ? 'release-guarantee' : 'release');
  }
  function onBuyout(save, teamId, p) { return userTeam(save, teamId) ? agentEvent(save, p, 'buyout') : null; }
  // the user trades away a player he signed less than flipDays ago
  function onTraded(save, fromTeamId, p, c) {
    if (!userTeam(save, fromTeamId) || !c || !c.signedDate || c.signingTeamId !== fromTeamId) return null;
    if (deps().Season.daysBetween(c.signedDate, today(save)) > CONFIG.flipDays) return null;
    return agentEvent(save, p, 'flip');
  }
  // the user's proposal was rejected `gap` short in trade value (once per team a day)
  function onProposal(save, cpuId, accepted, gap) {
    if (!save.reputation || accepted || !(gap > CONFIG.lowballGap)) return null;
    return record(save, 'gm', cpuId, 'trade-lowball', { key: 'tlow:' + cpuId + ':' + today(save) });
  }
  function onTrade(save, teamA, teamB) {
    if (!save.reputation) return null;
    var other = teamA === save.userTeamId ? teamB : teamB === save.userTeamId ? teamA : null;
    return other ? record(save, 'gm', other, 'trade') : null;
  }

  /* --- reading ------------------------------------------------------------------------------- */

  function overview(save) {
    var s = ensure(save), F = FA(), T = TR();
    var agents = F && save.freeAgency ? F.agents(save) : [];
    var clients = {};
    (save.players || []).forEach(function (p) { if (p.teamId === save.userTeamId) { var id = agentIdOf(save, p); if (id) (clients[id] = clients[id] || []).push(p); } });
    var ag = agents.map(function (a) {
      var r = s.agents[a.id], t = r ? r.trust : CONFIG.agentBase;
      return { id: a.id, name: a.name, trust: t, label: label(t), refuses: t < CONFIG.hostileBelow, ask: (CONFIG.agentBase - t) * CONFIG.askPerPoint, clients: clients[a.id] || [], events: r ? r.events.slice() : [] };
    });
    var gms = (save.teams || []).filter(function (t) { return t.id !== save.userTeamId; }).map(function (t) {
      var r = s.gms[t.id], v = r ? r.rel : CONFIG.gmBase, g = T && T.gmOf ? T.gmOf(save, t.id) : null;
      return { teamId: t.id, team: t, name: g ? g.name : '—', rel: v, label: label(v), margin: (CONFIG.gmBase - v) * CONFIG.marginPerPoint, events: r ? r.events.slice() : [] };
    });
    var all = ag.map(function (a) { return a.trust; }).concat(gms.map(function (g) { return g.rel; }));
    var score = all.length ? Math.round(all.reduce(function (x, v) { return x + v; }, 0) / all.length) : null;
    return { score: score, label: score == null ? '—' : label(score), agents: ag, gms: gms, log: s.log.slice().reverse() };
  }

  function onNewSeason(save) {
    var s = ensure(save);
    if (s.season === Y(save)) return s;
    s.season = Y(save);
    Object.keys(s.agents).forEach(function (id) { var r = s.agents[id]; r.trust = Math.round((r.trust + (CONFIG.agentBase - r.trust) * CONFIG.drift) * 10) / 10; });
    Object.keys(s.gms).forEach(function (id) { var r = s.gms[id]; r.rel = Math.round((r.rel + (CONFIG.gmBase - r.rel) * CONFIG.drift) * 10) / 10; });
    s.keys = {};
    return s;
  }

  return { VERSION: VERSION, CONFIG: CONFIG, ensure: ensure, isValid: isValid, agentTrust: agentTrust, gmRelation: gmRelation, label: label,
    askAdjust: askAdjust, refuses: refuses, gmMargin: gmMargin, callWeight: callWeight, record: record,
    onOffer: onOffer, onSigned: onSigned, onExtended: onExtended, onRelease: onRelease, onBuyout: onBuyout, onTraded: onTraded,
    onProposal: onProposal, onTrade: onTrade, overview: overview, onNewSeason: onNewSeason };
});
