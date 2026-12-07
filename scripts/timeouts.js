/* ==========================================================================
   HOOPS DYNASTY — timeouts (rules; engine version 7+)
   Pure functions, no engine state, no DOM: the inventory rules, the legality
   check and the AI coach's decision. The game engine (scripts/game-engine.js)
   carries a timeout out — clock, events, energy, substitutions, inbound — and
   Watch Live uses allowance() to show the same remaining count.

   Where the engine asks (hook points):

     step()
       ├─ startPeriod()           allowance(): 7 per game · Q4 opens capped at 4 ·
       │                          each overtime resets to 2 (nothing carries over)
       ├─ timeoutCheck()          before EVERY possession, including the ones the same
       │   (= one stoppage)       team keeps (side outs, offensive rebounds, out-of-
       │                          bounds deflections). Ball status comes from how the
       │                          ball comes in (ctx.entry):
       │                            made basket ('made')  → advance · run · fatigue
       │                            defensive rebound     → advance · run   (live ball:
       │                            ('drb'), steal, orb      only the team with it)
       │                            dead ball (side out,  → run · fatigue (either team)
       │                            violation, timeout)
       │   └─ decide()            advance → run → fatigue (first one that fires);
       │                          under 3:00 of Q4 the cap of 2 applies first
       └─ possession()
            └─ deflected() scramble   save-possession check: the offense got to the
                 └─ decideSave()      loose ball first but is falling out of bounds /
                                      getting tied up — a timeout saves it

   A granted timeout (engine): −1 timeout · the opponent's run counter resets ·
   +3–5 energy for the ten players on the floor · substitution checks for both
   teams · the ball is inbounded after it (frontcourt when advanced, which also
   saves the bring-up time).
   No timeouts left: an AI coach doesn't call one — except, very rarely, a
   desperate blunder (excessive timeout): technical foul, one free throw and the
   ball to the opponent.

   Inputs (plain values):
     view = {
       period, periods,       current period; regulation periods (4)
       clock,                 game clock, seconds
       margin,                this team's score minus the opponent's
       remaining,             this team's timeouts left
       hasBall,               this team has possession (or will inbound it)
       entry,                 how the ball comes in: 'made' | 'drb' | 'steal' | 'orb' |
                              'loose' | 'side' | 'dead' | 'timeout' | 'start' | 'tip'
       from,                  after a timeout: the stoppage it was called on
       advanced,              the ball was already advanced on this stoppage
       run: { opp, own },     the opponent's current run (runOf()), or null
       energy,                average energy (0–100) of this team's five on the floor
       aggr,                  coach timeout aggression 1–100 (HDCoaches.timeoutAggression)
       clutch                 coach clutch rating 0–100 (blunder odds)
     }
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDTimeouts = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    // Inventory
    perGame: 7, q4Cap: 4, lateCap: 2, lateFrom: 180, perOT: 2,
    // Advance the ball: last 2:00 of Q4 / OT, tied or trailing by up to 8
    advance: { clock: 120, trailMax: 8, base: 0.55, aggr: 0.4, lastOneShare: 0.5, lastOneUnder: 30 },
    // Stop a run: [opponent points, own points at most]
    runs: [[8, 0], [10, 2]],
    run: { base: 0.3, aggr: 0.6, lateFrom: 360, lateScale: 0.35 },
    // Fatigue: a dead ball, the five on the floor tired, timeouts to spare
    fatigue: { below: 65, surplus: 3, base: 0.12, aggr: 0.2 },
    // Save the possession on a loose ball (the offense got there first, but is in trouble)
    save: { trouble: 0.35, base: 0.55, aggr: 0.4, earlyScale: 0.6 },
    // Excessive timeout: chance a coach (or player) calls one with none left in a
    // desperate spot. Lower clutch → likelier.
    blunder: { base: 0.0005, clutchSpan: 0.8 },     // ~0.57 such spots a game → about one every three seasons league-wide
    // Effects
    energy: [3, 5]
  });

  // ball status by how it comes in: dead (either team may call) or live (only the team with it)
  var DEAD = { made: 1, side: 1, dead: 1, timeout: 1, start: 1 };

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }

  /** Timeouts a team may still have: the period-start allowance and the caps. */
  function allowance(period, periods, clock, current) {
    var C = CONFIG;
    if (period > periods) return Math.min(current, C.perOT);
    if (period === periods) return Math.min(current, clock <= C.lateFrom ? C.lateCap : C.q4Cap);
    return current;
  }
  /** Timeouts at the start of a period (before the clock runs). */
  function atPeriodStart(period, periods, current) {
    if (period > periods) return CONFIG.perOT;            // overtime: 2, unused ones don't carry over
    return allowance(period, periods, Infinity, current);
  }

  /** Legality. -> { ok, reason } */
  function legal(view) {
    if (DEAD[view.entry]) return { ok: true, reason: view.entry === 'made' ? 'after a made basket' : 'dead ball' };
    if (view.hasBall) return { ok: true, reason: 'in possession' };
    return { ok: false, reason: 'live ball, no possession' };
  }

  /** The opponent's current run from a scoring log [[team, pts], …] (oldest first), from team t's side. -> { opp, own } | null */
  function runOf(log, t) {
    var opp = 0, own = 0, best = null;
    for (var i = (log || []).length - 1; i >= 0; i--) {
      if (log[i][0] === t) own += log[i][1]; else opp += log[i][1];
      for (var k = 0; k < CONFIG.runs.length; k++) {
        var R = CONFIG.runs[k];
        if (opp >= R[0] && own <= R[1] && (!best || opp > best.opp)) best = { opp: opp, own: own };
      }
      if (own > CONFIG.runs[CONFIG.runs.length - 1][1]) break;
    }
    return best;
  }

  function late(v) { return v.period >= v.periods; }
  function aggr(v) { return clamp(n(v.aggr, 50), 1, 100) / 100; }

  // Advance the ball: last 2:00, tied or trailing by up to 8, the ball in the backcourt
  // after a made basket or a defensive rebound, not already advanced on this stoppage
  function wantsAdvance(v) {
    var A = CONFIG.advance, e = v.entry === 'timeout' ? v.from : v.entry;
    return late(v) && v.clock <= A.clock && v.hasBall && !v.advanced && v.margin <= 0 && v.margin >= -A.trailMax && (e === 'made' || e === 'drb');
  }
  function blunder(v, rand) {
    var B = CONFIG.blunder;
    return rand() < B.base * (1 + B.clutchSpan * (50 - clamp(n(v.clutch, 50), 0, 100)) / 50);
  }

  /**
   * The AI coach's call at a stoppage. -> null | { reason: 'advance' | 'run' | 'fatigue',
   *   run?: { opp, own }, excessive?: true (no timeouts left: technical foul) }
   */
  function decide(v, rand) {
    var C = CONFIG, a = aggr(v);
    if (!legal(v).ok) return null;
    // 1) advance the ball
    if (wantsAdvance(v)) {
      if (v.remaining <= 0) return blunder(v, rand) ? { reason: 'advance', excessive: true } : null;
      var p = C.advance.base + C.advance.aggr * a;
      if (v.remaining === 1 && v.clock > C.advance.lastOneUnder) p *= C.advance.lastOneShare;   // the last one: save it for the final possessions
      if (rand() < p) return { reason: 'advance' };
    }
    if (v.remaining <= 0) return null;
    // 2) stop a run (the team on the wrong end; late in the 4th, keep the timeouts)
    var run = v.run;
    if (run) {
      var pr = C.run.base + C.run.aggr * a;
      if (late(v) && v.clock <= C.run.lateFrom) pr *= C.run.lateScale;
      if (rand() < pr) return { reason: 'run', run: run };
    }
    // 3) fatigue: dead ball only, tired five, timeouts to spare
    if (DEAD[v.entry] && v.energy < C.fatigue.below && v.remaining > C.fatigue.surplus &&
      rand() < C.fatigue.base + C.fatigue.aggr * a) return { reason: 'fatigue' };
    return null;
  }

  /**
   * Save the possession: asked when the defense would win a loose-ball scramble.
   * -> null (the defense gets it) | { reason: 'save' } | { reason: 'save', excessive: true }
   */
  function decideSave(v, rand) {
    var S = CONFIG.save;
    if (rand() >= S.trouble) return null;                 // the offense never really had it
    if (v.remaining <= 0) return blunder(v, rand) ? { reason: 'save', excessive: true } : null;
    var p = (S.base + S.aggr * aggr(v)) * (late(v) ? 1 : S.earlyScale);
    return rand() < p ? { reason: 'save' } : null;
  }

  /** Energy boost for the ten players on the floor. */
  function energyBoost(rand) { return CONFIG.energy[0] + rand() * (CONFIG.energy[1] - CONFIG.energy[0]); }

  return { CONFIG: CONFIG, DEAD: DEAD, allowance: allowance, atPeriodStart: atPeriodStart, legal: legal, runOf: runOf,
    decide: decide, decideSave: decideSave, energyBoost: energyBoost };
});
