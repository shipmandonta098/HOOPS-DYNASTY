/* ==========================================================================
   HOOPS DYNASTY — the full-court press (engine version 31)
   Pure functions, no engine state, no DOM, no random numbers: the engine asks
   these rules for the odds, draws from its seeded main stream and applies the
   result. How often a coach presses is the coach's own habit
   (HDCoaches.fullCourtPress: rate, derived from the coach, never stored); this
   decides each trip and what the press does.

     want()     the share of dead-ball trips pressed: the coach's rate; a team
                trailing by 5–20 in the last period's last four minutes presses
                whatever its habit (more as the clock runs down); a big lead
                stops it (ahead by 15+: × 0.2); tired legs slow it (the pressing
                floor's average energy under 60: down to × 0.5 at 40).
                Only a dead ball inbounded in the backcourt (after a make, a dead
                ball or a timeout, not a frontcourt inbound), with a full shot
                clock and more than 24 s left in the period (the end-of-period
                clock, the foul game and the last shot run there).
     outcome()  how the pressed trip ends, from the pressers (Steal, quickness:
                Speed and Agility, Perimeter Defense, the on-ball pressure
                tendency, energy) against the ball (the handler's Ball Handling,
                Pass and IQ, the floor's Ball Handling and Pass):
                  trap   a trap forces a turnover in the backcourt (mostly a steal,
                         which often becomes a layup the other way)
                  eight  they can't get it across: an 8-second violation
                  beat   the press is broken: numbers going the other way, the trip
                         plays as a transition possession
                  slow   they get it across, but the bring-up ate 3–6 s of the shot
                         clock (a trip pushed against it becomes a late-clock shot)
     drain      the press costs the pressing five: each defender on the floor
                loses DRAIN seconds' worth of their own energy drain
     TOV        the regular (half-court) turnover chance × this keeps the league's
                turnovers per 100 possessions at version 30's: the press's traps and
                8-second calls are taken back from the trips that weren't pressed
     Commentary: an fcp row after the inbound (k the outcome; p1 the defender on
     the ball, the trapper on a trap, p2 the handler); a trap's steal k 'trap'.

   Inputs (0–100 fatigue-adjusted ratings; energy 0–100):
     def { steal, speed, agility, pd, pressure, energy }   the pressing floor's averages
     off { bh, pass, iq, floorBh, floorPass }              the handler, the floor's averages
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDFullCourtPress = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    desperate: { from: 5, to: 20, window: 240, min: 0.35, max: 0.75 },   // trailing by 5–20, last 4:00: 0.35 → 0.75 at 0:24
    lead: { at: 15, mult: 0.2 },                                          // ahead by 15+
    legs: { at: 60, floor: 40, min: 0.5 },                                // the floor's average energy
    span: 12,
    trap: { base: -3.1, x: 1.05, pressure: 0.35, energy: 0.3, min: 0.015, max: 0.2 },
    eight: { base: -4.7, x: 0.6, min: 0.003, max: 0.03 },
    beat: { base: -0.8, x: 0.9, min: 0.1, max: 0.55 },
    steal: 0.72,                                                          // a trap's turnover is a steal
    slow: [1.5, 3.5], trapSecs: [2, 5], eightSecs: [8, 8.5],
    drain: 6                                                              // seconds of the defender's own drain, per pressed trip
  });
  var TOV = 0.975;   // the half-court turnover chance × this keeps the league's turnover rate at version 30's (the press adds its own)

  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d === undefined ? 60 : d; }
  function sig(x) { return 1 / (1 + Math.exp(-x)); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /**
   * The share of this kind of trip pressed.
   * c { rate, lead (the pressing team's), lastPeriod, clock (s left), energy (the pressing floor's average) }
   */
  function want(c) {
    var D = CONFIG.desperate, r = n(c.rate, 0.02), lead = n(c.lead, 0);
    if (c.lastPeriod && -lead >= D.from && -lead <= D.to && n(c.clock, 720) <= D.window) {
      var k = clamp((D.window - n(c.clock, 720)) / (D.window - 24), 0, 1);
      r = Math.max(r, D.min + (D.max - D.min) * k);
    } else if (lead >= CONFIG.lead.at) r *= CONFIG.lead.mult;
    var L = CONFIG.legs, e = n(c.energy, 85);
    if (e < L.at) r *= clamp(1 - (1 - L.min) * (L.at - e) / (L.at - L.floor), L.min, 1);
    return clamp(r, 0, 0.9);
  }

  /** The pressers' edge over the ball, in spans (0 = even). */
  function edge(def, off) {
    var d = 0.35 * n(def.steal) + 0.35 * (n(def.speed) + n(def.agility)) / 2 + 0.3 * n(def.pd);
    var o = 0.35 * n(off.bh) + 0.15 * n(off.pass) + 0.1 * n(off.iq, 55) + 0.25 * n(off.floorBh) + 0.15 * n(off.floorPass);
    return (d - o) / CONFIG.span;
  }

  /** The odds of each ending -> { trap, eight, beat } (slow is the rest). */
  function odds(def, off) {
    var x = edge(def, off), T = CONFIG.trap, E = CONFIG.eight, B = CONFIG.beat;
    var trap = clamp(sig(T.base + T.x * x + T.pressure * (n(def.pressure, 50) - 50) / 25 + T.energy * (n(def.energy, 85) - 85) / 15), T.min, T.max);
    var eight = clamp(sig(E.base + E.x * x), E.min, E.max);
    var beat = clamp(sig(B.base - B.x * x + 0.2 * (n(off.floorPass) - 60) / CONFIG.span), B.min, B.max);
    return { trap: trap, eight: eight, beat: beat };
  }

  /** The ending for a draw u in [0, 1). */
  function outcome(def, off, u) {
    var o = odds(def, off);
    if (u < o.trap) return 'trap';
    if (u < o.trap + o.eight) return 'eight';
    var rest = (u - o.trap - o.eight) / (1 - o.trap - o.eight);
    return rest < o.beat ? 'beat' : 'slow';
  }

  /** Seconds: kind 'slow' | 'trapSecs' | 'eightSecs', u in [0, 1). */
  function secs(kind, u) { var r = CONFIG[kind]; return r[0] + (r[1] - r[0]) * u; }

  return { CONFIG: CONFIG, TOV: TOV, want: want, edge: edge, odds: odds, outcome: outcome, secs: secs };
});
