/* ==========================================================================
   HOOPS DYNASTY — post-rebound decisions (engine version 25)
   Pure rules with no engine state, no DOM and no storage. Right after a
   defensive rebound by a player (not a team rebound), the game engine
   (scripts/game-engine.js, afterMiss) asks these, in order, what happens
   with the ball before the next possession is played:

     1. reboundType()  how the board came down: 'clean' (uncontested), 'long'
                       (a long bounce, the rebounder already moving) or
                       'traffic' (a contested board among the crashers)
     2. contact()      the crashers dig in before the rebounder chins it:
                       null (no contact) | 'secure' (chins it through the
                       contact) | 'tie' (held ball: a jump ball) | 'oob'
                       (knocked out of bounds: the rebounding team inbounds,
                       full shot clock) | 'strip' (stolen at the rim)
     3. clockGate()    the clock decides: null | 'timeout' (under 5 s of the
                       last period or overtime, tied or trailing by up to 8,
                       a timeout left: advance the ball) | 'hold' (under 5 s:
                       race it up for the last shot or the heave) | 'ft'
                       (the opponent is in its intentional-foul window: get
                       the ball to the best free-throw shooter)
     4. weights() → choose()  the three live transitions:
          safety  chin-and-dump to the primary ball handler a few feet away
                  (a guard who rebounds just brings it up): half court
          outlet  a pass out: a short swing to the sideline guard (a
                  secondary break or a real one, breakChance('outlet'), or
                  a hit-ahead past midcourt to a teammate leaking out
                  (aheadShare(); aheadSuccess(): a fast break, or a turnover)
          push    grab-and-go: the rebounder attacks the middle himself; a
                  real break unless the defense is matched up
                  (breakChance('push')), then early offense (a drag screen
                  or an early pull-up)
       weighted by the rebounder's skills (Pass and Basketball IQ for the
       outlet, Ball Handling and Speed for the push; low in both pushes the
       weight back onto the safety handoff), his Transition tendency, the
       rebound type (a clean or long board gives time to outlet or push; a
       traffic board favours the handoff), the coach's pace, how hard the
       other team crashed the glass and protecting a late lead.

   TICK[k] is the game-clock (and shot-clock) time each branch uses, in
   seconds: the engine runs it right after the rebound and takes it off the
   next possession's length. Every random draw goes through the `rand`
   function the engine passes in (the game's own seeded stream).

   Views (plain numbers; missing ratings count as 50):
     rebounder { pos, pass, iq, handle, speed, trans (Transition tendency),
                 risky (Risky Pass tendency) }
     pace      the offense's coach pace in possessions per 48 (88–104)
     crash     the shooting team's average Crash the Glass tendency on the floor
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDPostRebound = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    // 1) rebound type: long-bounce share by the missed shot's zone; traffic share inside / outside
    long: { rim: 0.07, close: 0.1, mid: 0.22, long: 0.32, corner3: 0.4, three: 0.42, deep3: 0.48, heave: 0.5, ft: 0.04 },   // ft: a missed last free throw
    traffic: { inside: 0.42, jumper: 0.26, blocked: 0.55, crashExp: 0.8, big: 1.15 },
    // 2) contact: chance by rebound type, × crash pressure and the security edge; then the outcome
    contact: { clean: 0.004, long: 0.03, traffic: 0.075, crashExp: 1.2, edgeSpan: 25, max: 0.3,
      secure: { base: 0.5, span: 100, min: 0.25, max: 0.8 }, tie: 0.4, oob: 0.35 },          // the rest of a lost one: strip
    // 3) clock: under `clock` seconds; the intentional-foul window (scripts/intentional-foul.js: trailing 1–10)
    gate: { clock: 5, trailMax: 8, foul: { min: 1, max: 10, extendedFrom: 4, window: 24, extended: 35 } },
    // 4) live transitions: base weights (safety by position), skill curves, situation multipliers
    base: { safety: { C: 3.2, PF: 2.8, SF: 2.0, SG: 1.6, PG: 1.5 }, outlet: 1.3, push: 0.55 },
    skill: { ref: 60, passExp: 1.6, handleExp: 2.4, speedExp: 1.8, lowBelow: 55, lowSpan: 20 },
    trans: { min: 0.6, span: 1 / 125 },                       // Transition tendency 0 → ×0.6 … 100 → ×1.4 (outlet and push)
    type: { clean: { outlet: 1.2, push: 1.15, safety: 1 }, long: { outlet: 1.3, push: 1.7, safety: 0.9 }, traffic: { outlet: 0.45, push: 0.3, safety: 1.4 } },
    pace: { mid: 96, span: 16, min: 0.5, max: 1.5 },          // 88 → ×0.5 … 104 → ×1.5 on outlet / push; safety ÷ it
    crash: { span: 150 },                                     // a team crashing hard leaves fewer back
    lateLead: { clock: 120, safety: 3 },
    // the outlet's hit-ahead share and success; break chances
    ahead: { base: 0.14, edgePer: 25, noEdge: 0.3, risky: 1 / 200, min: 0.03, max: 0.7,
      ok: { base: 0.87, pass: 0.003, iq: 0.002, recover: 0.004, steal: 0.003, min: 0.65, max: 0.96 }, stealShare: 0.5 },
    brk: { outlet: { base: 0.33, speed: 0.006, min: 0.1, max: 0.55 },
      push: { base: 0.53, speed: 0.008, handle: 0.005, back: 0.007, crash: 0.1, min: 0.15, max: 0.85 } },
    // seconds each branch uses
    tick: { safety: [1, 3], outlet: [1, 2], ahead: [1, 2], push: [2, 4], hold: [0.3, 1], timeout: [0, 0.6], ft: [1, 2], contact: [1, 2] }
  });
  var TICK = CONFIG.tick;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function n(v) { return typeof v === 'number' && isFinite(v) ? v : 50; }

  /** 'clean' | 'long' | 'traffic'. v = { zone, blocked, crash, big } */
  function reboundType(v, rand) {
    var C = CONFIG, z = v.zone || 'mid';
    if (!v.blocked && rand() < (C.long[z] != null ? C.long[z] : 0.2)) return 'long';
    var tr = v.blocked ? C.traffic.blocked : z === 'rim' || z === 'close' || z === 'ft' ? C.traffic.inside : C.traffic.jumper;
    tr *= Math.pow(clamp(n(v.crash), 5, 100) / 50, C.traffic.crashExp) * (v.big ? C.traffic.big : 1);
    return rand() < clamp(tr, 0.02, 0.85) ? 'traffic' : 'clean';
  }

  /**
   * Do the crashers get a hand on it? -> null | 'secure' | 'tie' | 'oob' | 'strip'
   * v = { type, crash, security (rebounder: 0.6 Strength + 0.4 Ball Handling), pressure (crasher: 0.6 Steal + 0.4 Crash the Glass) }
   */
  function contact(v, rand) {
    var C = CONFIG.contact, edge = n(v.pressure) - n(v.security);
    var p = (C[v.type] || C.clean) * Math.pow(clamp(n(v.crash), 5, 100) / 50, C.crashExp) * Math.exp(edge / C.edgeSpan);
    if (rand() >= clamp(p, 0, C.max)) return null;
    if (rand() < clamp(C.secure.base - edge / C.secure.span, C.secure.min, C.secure.max)) return 'secure';
    var r = rand();
    return r < C.tie ? 'tie' : r < C.tie + C.oob ? 'oob' : 'strip';
  }

  /**
   * The clock overrides the normal choice. -> null | 'timeout' | 'hold' | 'ft'
   * v = { period, periods, clock, lead (the rebounding team's margin), timeouts, advanced, intentional (rule on) }
   */
  function clockGate(v) {
    var G = CONFIG.gate, last = v.period >= v.periods, F = G.foul;
    if (v.clock < G.clock) return last && v.lead <= 0 && v.lead >= -G.trailMax && v.timeouts > 0 && !v.advanced ? 'timeout' : 'hold';
    if (last && v.intentional && v.lead >= F.min && v.lead <= F.max && v.clock <= (v.lead >= F.extendedFrom ? F.extended : F.window)) return 'ft';
    return null;
  }

  function paceFactor(pace) { var P = CONFIG.pace; return clamp(1 + (n(pace === undefined ? P.mid : pace) - P.mid) / P.span, P.min, P.max); }
  function passSkill(r) { return (n(r.pass) + n(r.iq)) / 2; }
  function pushSkill(r) { return Math.sqrt(n(r.handle) * n(r.speed)); }

  /**
   * Relative weights of the three live transitions.
   * v = { rebounder, type, pace, crash, lateLead, fb (league Fast Break tendency, 1 = neutral) }
   */
  function weights(v) {
    var C = CONFIG, r = v.rebounder, K = C.skill, T = C.type[v.type] || C.type.clean;
    var pf = paceFactor(v.pace), tr = C.trans.min + n(r.trans) * C.trans.span, crash = 1 + (n(v.crash) - 50) / C.crash.span;
    var fb = v.fb == null ? 1 : v.fb;
    var outlet = C.base.outlet * Math.pow(passSkill(r) / K.ref, K.passExp) * tr * T.outlet * pf * crash * fb;
    var push = C.base.push * Math.pow(n(r.handle) / K.ref, K.handleExp) * Math.pow(n(r.speed) / K.ref, K.speedExp) * tr * T.push * pf * crash * fb;
    var low = Math.max(passSkill(r), pushSkill(r));
    var safety = (C.base.safety[r.pos] || 2) * T.safety / pf * (low < K.lowBelow ? 1 + (K.lowBelow - low) / K.lowSpan : 1) * (v.lateLead ? C.lateLead.safety : 1);
    return { safety: safety, outlet: outlet, push: push };
  }
  function choose(w, rand) {
    var tot = w.safety + w.outlet + w.push, x = rand() * tot;
    return x < w.safety ? 'safety' : x < w.safety + w.outlet ? 'outlet' : 'push';
  }

  /**
   * The share of outlets thrown ahead past midcourt (the rest: the short swing).
   * v = { rebounder, edge (the runner's speed over his defender's), pace, crash, fb }
   */
  function aheadShare(v) {
    var A = CONFIG.ahead, r = v.rebounder, e = n(v.edge === undefined ? 0 : v.edge);
    var s = A.base * Math.pow(passSkill(r) / CONFIG.skill.ref, 1.5) * (e > 0 ? 1 + e / A.edgePer : A.noEdge) * paceFactor(v.pace) *
      (1 + (n(v.crash) - 50) / CONFIG.crash.span) * (1 + (n(r.risky) - 50) * A.risky) * (v.fb == null ? 1 : v.fb);
    return clamp(s, A.min, A.max);
  }
  /** Does the hit-ahead pass get there? v = { rebounder, runnerSpeed, recoverSpeed, steal (the defender in the lane) } */
  function aheadSuccess(v) {
    var O = CONFIG.ahead.ok, r = v.rebounder;
    return clamp(O.base + O.pass * (n(r.pass) - 60) + O.iq * (n(r.iq) - 60) - O.recover * (n(v.recoverSpeed) - n(v.runnerSpeed)) - O.steal * (n(v.steal) - 50), O.min, O.max);
  }
  /** A failed hit-ahead: picked off (vs. thrown away), by the defender's Steal rating. */
  function aheadStolen(steal) { return clamp(CONFIG.ahead.stealShare + (n(steal) - 50) / 100, 0.2, 0.85); }

  /**
   * The chance a branch becomes a real break (else: a secondary break / early offense).
   *   'outlet' v = { speed (the receiver), pace }
   *   'push'   v = { speed, handle (the rebounder), back (the defense's two fastest, average speed), crash }
   */
  function breakChance(kind, v) {
    var B = CONFIG.brk[kind];
    if (kind === 'outlet') return clamp(B.base * paceFactor(v.pace) * (1 + B.speed * (n(v.speed) - 70)), B.min, B.max);
    return clamp(B.base + B.speed * (n(v.speed) - 65) + B.handle * (n(v.handle) - 60) - B.back * (n(v.back) - 70) + B.crash * (n(v.crash) - 50) / 50, B.min, B.max);
  }

  return { CONFIG: CONFIG, TICK: TICK, reboundType: reboundType, contact: contact, clockGate: clockGate, weights: weights, choose: choose,
    aheadShare: aheadShare, aheadSuccess: aheadSuccess, aheadStolen: aheadStolen, breakChance: breakChance, paceFactor: paceFactor };
});
