/* ==========================================================================
   HOOPS DYNASTY — the foul game after a defensive rebound (engine version 26)
   Pure functions with no engine state, no DOM and no storage. The game engine
   (scripts/game-engine.js, postRebound) asks them right after a defensive
   rebound, once any strip or held-ball scramble is over, and carries out the
   result itself: clock, events, team fouls, free throws, the inbound.

   Late in the last period (or overtime), a defensive rebound by the LEADING team
   is not an ordinary rebound: the trailing team wants to foul before the clock
   runs. This gate replaces the normal post-rebound weights (and version 25's
   free-throw safety) whenever the trailing team is within reach:

     trigger()   4th quarter or overtime; the rebounding team leads by 1–8 (1–10 when
                 the trailing coach fouls aggressively: late.foul 70+); under 35 s; the
                 league's intentional-foul rule is on
     decide()    foul now, or play it straight up:
                   down 1–3, shot clock off (game clock under 24 s): foul nearly always,
                     more surely when the rebounder is a poor free-throw shooter
                   down 1–3, shot clock still on: mostly straight up for a stop, unless
                     the coach likes to extend the game
                   down 4+: inside 24 s foul; earlier (up to 35 s) by aggressiveness
                   too late to matter (under 1 s down 1–3, under 5 s down 4+): no foul
     advance()   up 1–2 under 10 s with a timeout left: the leading coach may call time to
                 advance the ball instead of risking the pressure or the foul in the backcourt
     keep()      the rebounder is about as good a free-throw shooter as anyone on the floor:
                 no need to get rid of it (or under 1.5 s there's no time to)
     leak()      a long outlet to a teammate already behind the scrambling defense
     caught()    the breakaway: a chasing defender gets there to foul (a clear-path foul:
                 two shots and the ball) or it is an uncontested layup
     pitch()     the hot-potato pass to the best free-throw shooter before the foul lands:
                 smart, passing bigs find the guard; a defender glued to the rebounder (a
                 traffic board, a poor free-throw shooter the defense hunts) and the urgency
                 of the clock close the window
     TICK        seconds off the clock for each branch (never the 6–8 s of a normal trip)

   Every random draw goes through the `rand` the engine passes in (the game's own
   seeded stream), so games stay deterministic and resumable.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDFoulGame = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    lead: { min: 1, max: 8, aggrMax: 10, aggrFrom: 70 },   // the rebounding team's margin; a 9–10 lead only vs an aggressive coach
    window: 35,                                            // seconds left
    shotClock: 24,                                         // under this the shot clock is off after the rebound
    close: 3,                                              // down 1–3: one possession
    hopeless: { close: 1, big: 5 },                        // under 1 s (down 1–3) / 5 s (down 4+) a foul can't change anything: no foul
    foul: {
      closeOff: [0.8, 0.2],        // down 1–3, shot clock off: base + aggressiveness share
      ftRef: 72, ftSpan: 120, ftMin: -0.1, ftMax: 0.12,   // …a poor free-throw shooter: foul him; a great one: maybe trust a stop
      closeOn: [0.05, 0.3],        // down 1–3, shot clock on: extend the game?
      bigOff: [0.9, 0.1],          // down 4+, shot clock off
      bigOn: [0.15, 0.75],         // down 4+, earlier: the window widens with aggressiveness (to 35 s)
      min: 0.02, max: 0.99
    },
    advance: { lead: [1, 2], clock: 10, base: 0.15, pressure: 0.35 },
    keepGap: 4,                    // the rebounder within 4 free-throw points of the best on the floor keeps it
    pitchClock: 1.5,               // under 1.5 s there's no time for a pitch: he keeps it
    leak: { base: 0.015, pass: 0.001, edge: 0.001, crash: 0.02, min: 0.003, max: 0.06 },
    caught: { base: 0.45, speed: 0.02, min: 0.15, max: 0.8 },
    pitch: { base: 0.6, iq: 0.006, pass: 0.005, hustle: 0.006, urgency: 0.15, glued: 0.2, hunted: 0.1, huntBelow: 60, min: 0.1, max: 0.9 }
  });
  var TICK = Object.freeze({ wrap: [0.6, 2.2], pitch: [1.5, 3.5], leak: [2, 4], timeout: [0.5, 1.5] });

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : (d == null ? 50 : d); }
  function aggr(v) { return clamp(n(v, 50), 0, 100) / 100; }

  /** Is this a foul-game rebound? v = { period, periods, clock, lead, aggr (trailing coach's late.foul), intentional } */
  function trigger(v) {
    var L = CONFIG.lead, max = n(v.aggr) >= L.aggrFrom ? L.aggrMax : L.max;
    return !!v.intentional && v.period >= v.periods && v.clock < CONFIG.window && v.lead >= L.min && v.lead <= max;
  }

  /** The foul chance. v = { clock, lead, aggr, ft (the rebounder's Free Throw) } */
  function foulChance(v) {
    var F = CONFIG.foul, a = aggr(v.aggr), off = v.clock < CONFIG.shotClock, p;
    if (v.clock < (v.lead <= CONFIG.close ? CONFIG.hopeless.close : CONFIG.hopeless.big)) return 0;
    if (v.lead <= CONFIG.close) {
      if (off) p = F.closeOff[0] + F.closeOff[1] * a + clamp((F.ftRef - n(v.ft, 70)) / F.ftSpan, F.ftMin, F.ftMax);
      else p = F.closeOn[0] + F.closeOn[1] * a;
    } else if (off) p = F.bigOff[0] + F.bigOff[1] * a;
    else p = v.clock < CONFIG.shotClock + (CONFIG.window - CONFIG.shotClock) * a ? F.bigOn[0] + F.bigOn[1] * a : 0;
    return clamp(p, F.min, F.max);
  }
  /** -> 'foul' | 'straight' */
  function decide(v, rand) { var p = foulChance(v); return p > 0 && rand() < p ? 'foul' : 'straight'; }

  /** The leading coach's advance timeout. v = { clock, lead, timeouts, advanced, pressure (0–1), foul (bool) } -> chance */
  function advance(v) {
    var A = CONFIG.advance;
    if (v.timeouts <= 0 || v.advanced || v.clock >= A.clock || v.lead < A.lead[0] || v.lead > A.lead[1]) return 0;
    return clamp(A.base + A.pressure * (v.foul ? 1 : clamp(n(v.pressure, 0), 0, 1)), 0, 0.9);
  }

  /** The rebounder keeps it: as good from the line as the best teammate on the floor. */
  function keep(rebFt, bestFt, clock) { return n(rebFt, 70) >= n(bestFt, 70) - CONFIG.keepGap || n(clock, 24) < CONFIG.pitchClock; }

  /** A long outlet behind the defense. v = { pass, iq, edge (the fastest teammate's speed over his man), crash (the trailing team's crashGlass) } */
  function leak(v) {
    var L = CONFIG.leak, e = n(v.edge, 0);
    if (e <= 0) return 0;
    return clamp(L.base + L.pass * ((n(v.pass) + n(v.iq)) / 2 - 60) + L.edge * e + L.crash * (n(v.crash) - 50) / 50, L.min, L.max);
  }
  /** The chasing defender gets there to foul (clear path). v = { chaser, runner } (speeds) */
  function caught(v) { var C = CONFIG.caught; return clamp(C.base + C.speed * (n(v.chaser) - n(v.runner)), C.min, C.max); }

  /**
   * The pitch gets away before the foul.
   * v = { iq, pass (the rebounder), ft (the rebounder's), hustle (the nearest defender: 0.5 Speed + 0.3 Steal + 0.2 onBallPressure),
   *       clock, glued (a traffic board or a chinned ball: the defender is already on him) }
   */
  function pitch(v) {
    var P = CONFIG.pitch, urgency = clamp((CONFIG.shotClock - n(v.clock, 24)) / CONFIG.shotClock, 0, 1);
    var p = P.base + P.iq * (n(v.iq) - 60) + P.pass * (n(v.pass) - 60) - P.hustle * (n(v.hustle) - 60) - P.urgency * urgency -
      (v.glued ? P.glued : 0) - (n(v.ft, 70) < P.huntBelow ? P.hunted : 0);
    return clamp(p, P.min, P.max);
  }

  return { CONFIG: CONFIG, TICK: TICK, trigger: trigger, foulChance: foulChance, decide: decide, advance: advance, keep: keep,
    leak: leak, caught: caught, pitch: pitch };
});
