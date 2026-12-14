/* ==========================================================================
   HOOPS DYNASTY — player energy (physical readiness) and recovery
   player.condition = {
     energy 0–100, morale 0–100 (scripts/morale.js), expect {…} (morale.js),
     log: [{ g, d, m (minutes), s (started), o (OT periods), why, e0, e1 }]   // last 10 games
     lastPlayed: ISO, recovered: ISO (last night of recovery applied),
     moraleLog: [...], complaintAt, tradeRequestAt               // morale.js
   }
   Energy only ever changes in two places, both idempotent:
     afterGame(save, state)   the engine's end-of-game energies (once per game id)
     recover(save, date)      one night of recovery (once per calendar date)
   In-game drain lives in the engine (version 3), which reads the starting
   energy from the game snapshot and turns it into temporary *effective*
   attributes. Stored attributes are never changed.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDEnergy = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* All balancing in one place (checked by tools/validate-condition.js) */
  var CONFIG = {
    START: 100,
    LOG: 10,                        // games kept per player for workload / morale
    // Overnight recovery: a share of the missing energy comes back each night
    recovery: {
      base: 0.34,                   // share of the deficit recovered per night
      stamina: [0.85, 1.15],        // stamina 0 → ×0.85 … 100 → ×1.15
      ageFrom: 28, agePerYear: 0.018, ageFloor: 0.72,
      durability: [0.92, 1.06],
      heavyLoadMpg: 36, heavyLoad: 0.9,   // last 5 games above this: slower
      travelMiles: 1500, travel: 0.88     // flying far before the next game
    },
    // Temporary attribute penalty (fraction) by energy, for a fully sensitive attribute
    curve: [[100, 0], [95, 0], [85, 0.01], [70, 0.03], [55, 0.07], [35, 0.12], [0, 0.2]],   // 70–84: 1–3%, 55–69: 3–7%, 35–54: 7–12%, <35: 12–20%
    // How sensitive each attribute is to fatigue (0 = never affected)
    sensitivity: {
      speed: 1, agility: 1, vertical: 1, strength: 0.8, dunk: 0.9, layups: 0.85,
      threePoint: 0.6, midRange: 0.6, ballHandling: 0.7, lowPost: 0.7,
      perimeterDefense: 0.9, interiorDefense: 0.8, steal: 0.8, blocks: 0.9,
      offensiveRebounding: 0.9, defensiveRebounding: 0.8,
      pass: 0.35, freeThrow: 0.3, stamina: 0, durability: 0
    }
  };
  var TIERS = [[95, 'fresh', 'Fresh'], [85, 'rested', 'Rested'], [70, 'slight', 'Slightly fatigued'], [55, 'fatigued', 'Fatigued'], [35, 'exhausted', 'Exhausted'], [0, 'severe', 'Severely exhausted']];

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function tier(e) { for (var i = 0; i < TIERS.length; i++) if (e >= TIERS[i][0]) return { id: TIERS[i][1], label: TIERS[i][2] }; return { id: 'severe', label: 'Severely exhausted' }; }

  /** Penalty fraction (0–0.2) at this energy for a fully sensitive attribute: smooth (piecewise-linear). */
  function penalty(e) {
    var c = CONFIG.curve; e = clamp(e, 0, 100);
    for (var i = 1; i < c.length; i++) if (e >= c[i][0]) { var a = c[i - 1], b = c[i]; return b[1] + (a[1] - b[1]) * (e - b[0]) / (a[0] - b[0]); }
    return c[c.length - 1][1];
  }
  /** Effective (fatigue-adjusted) value of one attribute. */
  function effective(base, key, e) { var s = CONFIG.sensitivity[key]; return s ? base * (1 - penalty(e) * s) : base; }
  /** -> { key: { base, effective, delta } } for a player's attributes at his current energy */
  function effectiveAttributes(p) {
    var e = energyOf(p), out = {};
    Object.keys(p.attributes || {}).forEach(function (k) {
      var b = p.attributes[k], v = Math.round(effective(b, k, e));
      out[k] = { base: b, effective: v, delta: v - b };
    });
    return out;
  }

  function cond(p) {
    if (!p.condition || typeof p.condition !== 'object') p.condition = { energy: CONFIG.START, morale: null, log: [], lastPlayed: null, recovered: null };
    var c = p.condition;
    if (typeof c.energy !== 'number') c.energy = CONFIG.START;
    if (!Array.isArray(c.log)) c.log = [];
    return c;
  }
  function energyOf(p) { return p && p.condition && typeof p.condition.energy === 'number' ? p.condition.energy : CONFIG.START; }

  /** Every player gets a condition record (new dynasty / migration). Never resets one that exists. */
  function ensure(save) { (save.players || []).forEach(cond); return save; }

  /** Minutes per game over the last n logged games. */
  function recentMpg(p, n) { var l = cond(p).log.slice(-(n || 5)); return l.length ? l.reduce(function (s, x) { return s + x.m; }, 0) / l.length : null; }

  /**
   * After a game (engine version 3): store each participant's end-of-game
   * energy and log the workload. Idempotent per game id.
   * ctx: { gameId, date, players: [{ id, minutes, started, e0, e1, why }] }
   */
  function afterGame(save, ctx) {
    var byId = {}; save.players.forEach(function (p) { byId[p.id] = p; });
    ctx.players.forEach(function (x) {
      var p = byId[x.id]; if (!p) return;
      var c = cond(p);
      if (c.log.some(function (l) { return l.g === ctx.gameId; })) return;           // never twice
      c.log.push({ g: ctx.gameId, d: ctx.date, m: Math.round(x.minutes * 10) / 10, s: x.started ? 1 : 0, o: x.ot || ctx.ot || 0, why: x.why || null, e0: Math.round(x.e0), e1: Math.round(x.e1) });
      if (c.log.length > CONFIG.LOG) c.log.splice(0, c.log.length - CONFIG.LOG);
      if (x.minutes > 0) { c.energy = Math.round(clamp(x.e1, 0, 100) * 10) / 10; c.lastPlayed = ctx.date; }
    });
  }

  /** One night's recovery multiplier for a player (stamina, age, durability, workload, travel). */
  function recoveryRate(p, opts) {
    var R = CONFIG.recovery, a = p.attributes || {}, k = R.base;
    var st = typeof a.stamina === 'number' ? a.stamina : 60, du = typeof a.durability === 'number' ? a.durability : 60;
    k *= R.stamina[0] + (R.stamina[1] - R.stamina[0]) * st / 100;
    k *= R.durability[0] + (R.durability[1] - R.durability[0]) * du / 100;
    if (p.age > R.ageFrom) k *= Math.max(R.ageFloor, 1 - (p.age - R.ageFrom) * R.agePerYear);
    var mpg = recentMpg(p, 5);
    if (mpg != null && mpg > R.heavyLoadMpg) k *= R.heavyLoad;
    if (opts && opts.travel) k *= R.travel;
    return k;
  }
  /**
   * One night of recovery for every player (calendar progression). Idempotent
   * per date. travelFor(teamId) -> true when the team flies far before its next game.
   */
  function teamOps() { return typeof module === 'object' && module.exports ? require('./team-ops.js') : (typeof self !== 'undefined' ? self.HDTeamOps : null); }
  function recover(save, date, travelFor) {
    var T = save.teamOps ? teamOps() : null, fac = {};    // facilities budget (scripts/team-ops.js)
    (save.players || []).forEach(function (p) {
      var c = cond(p);
      if (c.recovered && c.recovered >= date) return;
      var deficit = 100 - c.energy;
      var f = 1;
      if (T && p.teamId) f = fac[p.teamId] != null ? fac[p.teamId] : (fac[p.teamId] = T.energyFactor(save, p.teamId));
      if (deficit > 0.05) c.energy = Math.round(Math.min(100, c.energy + deficit * Math.min(1, recoveryRate(p, { travel: travelFor ? travelFor(p.teamId) : false }) * f)) * 10) / 10;
      else c.energy = 100;
      c.recovered = date;
    });
  }
  /** Energy expected after n nights (planning only; never stored). */
  function projected(p, nights) { var e = energyOf(p), k = recoveryRate(p); for (var i = 0; i < nights; i++) e += (100 - e) * k; return Math.round(e); }

  /** Inputs for a future injury system (nothing here causes injuries). */
  function injuryRiskFactors(p) {
    var c = cond(p), l = c.log.slice(-5), heavy = l.filter(function (x) { return x.m >= 36; }).length;
    return { energy: c.energy, recentMpg: recentMpg(p, 5), consecutiveHeavy: heavy, age: p.age, durability: (p.attributes || {}).durability };
  }

  function isValid(p) {
    var c = p.condition;
    return c === undefined || (c && typeof c === 'object' && typeof c.energy === 'number' && c.energy >= 0 && c.energy <= 100 && Array.isArray(c.log));
  }

  return { CONFIG: CONFIG, TIERS: TIERS, tier: tier, penalty: penalty, effective: effective, effectiveAttributes: effectiveAttributes,
    ensure: ensure, cond: cond, energyOf: energyOf, recentMpg: recentMpg, afterGame: afterGame, recover: recover, recoveryRate: recoveryRate,
    projected: projected, injuryRiskFactors: injuryRiskFactors, isValid: isValid };
});
