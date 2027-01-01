/* ==========================================================================
   HOOPS DYNASTY — fouling up 3 at the end of a game (engine version 28)
   Pure functions with no engine state, no DOM and no storage. The game engine
   (scripts/game-engine.js) asks them and carries out the result itself.

   Leading by 3 in the last seconds of the 4th quarter or overtime, the defense
   can foul before the offense gets a tying three off: the offense gets two free
   throws at best (down 1 if it makes both) instead of a shot at overtime. The
   trailing team answers with the intentional miss. Through version 27 the v5
   gate (scripts/intentional-foul.js) fouled whenever the offense had the ball
   with under 8 s left, by the coach's up-3 habit alone, and the fouled team
   shot both free throws to make them.

     decide()   at the start of the trailing team's possession (intentionalFoul()):
                  up exactly 3, 4th quarter or overtime, under 8 s left
                  too late to foul: under 1.5 s from the backcourt (only a heave
                    is left, and a foul on the heave is three free throws), under
                    3.5 s on a frontcourt inbound (the catch-and-shoot comes too
                    fast to foul before the shot)
                  a foul to give (not yet in the bonus): foul nearly always; it
                    costs nothing and burns clock
                  in the bonus: the coach's up-3 habit (HDCoaches.lateGame up3),
                    more readily against poor free-throw shooters
     wrap       the inbound and the grab take 0.8–3 s, at most 70% of the time left
                  (v5's 1.5–3.5 s ran out the clock on a foul with 2–3 s to go)
     late()     the foul comes too late: the handler is already rising into a
                  three (a smart shooter hunts the contact; a disciplined, smart
                  fouler grabs early). It is a shooting foul on a three: three
                  free throws, or the four-point play if the shot still drops
                  (its make chance × late.make). A frontcourt catch is quicker.
     miss()     the trailing team's last free throw late in the game: when making
                  it can't tie (down 2 or 3 before it) and there are 4 s or less
                  left (too little to foul and get the ball back), the shooter
                  misses on purpose, hard off the rim. Only a live last free
                  throw (not a technical, flagrant or clear-path trip, where the
                  team keeps the ball).
     orb()      the offensive rebound chance of an intentional miss: the defense
                  holds the inside lane spots. About 12% of missed free throws
                  are rebounded by the offense in the NBA; an aimed miss does a
                  little better, by the two teams' rebounding.
     ftClock    in the last 40 s of any period a missed free throw runs no flight:
                  the game clock starts when the rebound is touched (NBA). Earlier in
                  a period the engine keeps its old timing, as with version 27's
                  flight on late makes, so league totals stay put.

   Every random draw goes through the `rand` function the engine passes in (the
   game's own seeded stream), so games stay deterministic and resumable.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDFoulUp3 = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    margin: 3,
    window: 8,                                   // seconds left: the offense's last possession
    floor: { back: 1.5, front: 3.5 },            // too late to foul before the shot
    wrap: [0.8, 3], wrapShare: 0.7,              // the inbound and the grab: on the catch, never most of the time left
    give: 0.95,                                  // a foul to give
    bonus: { scale: 0.9, ftRef: 76, ftSpan: 100, ftMax: 0.15, min: 0.02, max: 0.95 },
    late: { base: 0.05, front: 0.05, iq: 0.001, shot: 0.001, fouler: 0.0015, min: 0.02, max: 0.18, make: 0.35 },
    miss: { clock: 4, need: [2, 3], p: 0.92 },
    orb: { base: 0.14, pow: 1.4, min: 0.06, max: 0.25 },
    ftClock: 40                                  // under this, a missed free throw runs no flight (the clock starts on the touch)
  });

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }

  /** The foul chance (0 = don't). v = { period, periods, clock, margin (the defense's lead), front, bonus, ft (the offense's free-throw level), up3 (coach 0–100) } */
  function chance(v) {
    var C = CONFIG, B = C.bonus;
    if (!v || v.period < v.periods || v.margin !== C.margin || !(v.clock < C.window)) return 0;
    if (v.clock < (v.front ? C.floor.front : C.floor.back)) return 0;
    if (!v.bonus) return C.give;
    var p = clamp(n(v.up3, 35), 0, 100) / 100 * B.scale + clamp((B.ftRef - n(v.ft, 75)) / B.ftSpan, -B.ftMax, B.ftMax);
    return clamp(p, B.min, B.max);
  }
  /** -> null | { kind: 'up3', margin } */
  function decide(v, rand) {
    var p = chance(v);
    return p > 0 && rand() < p ? { kind: 'up3', margin: v.margin } : null;
  }

  /** Chance the foul lands on a shooter already rising. v = { front, iq, three (the handler's), discipline, fiq (the fouler's) } */
  function late(v) {
    var L = CONFIG.late;
    var p = L.base + (v.front ? L.front : 0) + (n(v.iq, 55) - 55) * L.iq + (n(v.three, 60) - 60) * L.shot
      - ((n(v.discipline, 55) + n(v.fiq, 55)) / 2 - 55) * L.fouler;
    return clamp(p, L.min, L.max);
  }

  /** Miss the last free throw on purpose? v = { period, periods, clock, behind (points behind before this free throw), live } */
  function miss(v, rand) {
    var M = CONFIG.miss;
    if (!v || !v.live || v.period < v.periods || v.clock > M.clock || v.clock <= 0.05) return false;
    if (v.behind < M.need[0] || v.behind > M.need[1]) return false;
    return rand() < M.p;
  }

  /** Offensive rebound chance of an intentional miss. off, def = the two teams' rebounding strength */
  function orb(off, def) {
    var O = CONFIG.orb;
    return clamp(O.base * Math.pow(n(off, 1) / Math.max(1e-6, n(def, 1)), O.pow), O.min, O.max);
  }

  return { CONFIG: CONFIG, chance: chance, decide: decide, late: late, miss: miss, orb: orb };
});
