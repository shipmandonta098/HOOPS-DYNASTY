/* ==========================================================================
   HOOPS DYNASTY — late-game intentional fouls (decision + selection rules)
   Pure functions with no engine state, no DOM and no storage. The game engine
   (scripts/game-engine.js, version 5+) calls them at the START of each
   possession, before a ball handler is chosen, and carries out the foul
   itself: clock, events, team fouls, free throws, side inbound.

   Where this hooks into the possession state machine (game-engine.js):

     step()
       └─ possession()                       ← one offensive possession
            ├─ decide()   ── null ─────────▶ normal possession (handler, play, shot…)
            └─ decide()   ── { kind } ─────▶ intentional foul:
                 1. run 1.5–3.5 s (the inbound and wrap-up)
                      └─ clock reaches 0.0 → no foul; step() ends the period
                 2. pickTarget()  the player the offense gets the ball to
                 3. pickFouler()  the defender who commits it
                 4. flagrantChance() → Flagrant 1 / clear path (2 FTs + the ball)
                 5. offense in the bonus? → 2 free throws → afterFreeThrows()
                    not in the bonus     → foul to give: side inbound and
                                           possession() runs again, so decide()
                                           is asked again for the same team

   Every random draw goes through the `rand` function the engine passes in
   (the game's own seeded stream), so games stay deterministic and resumable.

   Inputs (plain numbers, so this file needs nothing from the engine):
     view = {
       period, periods,          current period; regulation periods (4)
       clock,                    game clock, seconds
       shotClock,                the possession's shot clock, seconds
       margin,                   defending team's score minus the offense's
       coach: { foul, up3 }      0–100: late-game foul aggressiveness and
                                 willingness to foul when up 3
                                 (HDCoaches.lateGame)
     }
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDIntentionalFoul = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* All tunable numbers in one place */
  var CONFIG = Object.freeze({
    trail: { min: 1, max: 10 },            // trailing by 1–10 points
    extendedFrom: 4,                       // trailing by 4+ may start fouling earlier…
    extendedMax: 35,                       // …up to 35 s left, by coach aggressiveness
    // chance to foul once inside the window: base + aggressiveness share
    pInWindow: [0.8, 0.2],                 // shot clock can run out the game: nearly always
    pExtended: [0.15, 0.75],               // earlier, for bigger deficits: a coach's call
    up3: { margin: 3, clock: 8, scale: 0.9 },
    wrapUp: [1.5, 3.5],                    // seconds for the inbound and the foul
    target: { guard: 2.2, wing: 1.2, big: 0.55, ftRef: 75, ftPow: 3 },
    fouler: { troubleShare: 0.05 },        // weight of a defender one foul from fouling out
    flagrant: { base: 0.01, span: 0.01 }   // 1–2% from discipline and IQ
  });

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function n(v, dflt) { return typeof v === 'number' && isFinite(v) ? v : dflt; }

  /**
   * The decision gate. -> null | { kind: 'trail' | 'up3', margin }
   * Asked once per possession for the defending team.
   */
  function decide(view, rand) {
    if (!view || view.period < view.periods) return null;            // 4th quarter and overtime only
    var aggr = clamp(n(view.coach && view.coach.foul, 50), 0, 100) / 100;
    var up3 = clamp(n(view.coach && view.coach.up3, 35), 0, 100) / 100;
    var C = CONFIG, m = view.margin, clock = view.clock;

    // Trailing: once the offense could run out the game on one shot clock, foul.
    // Bigger deficits can't wait that long: aggressive coaches start earlier.
    if (-m >= C.trail.min && -m <= C.trail.max) {
      var win = Math.min(24, view.shotClock);
      if (clock < win) return rand() < C.pInWindow[0] + C.pInWindow[1] * aggr ? { kind: 'trail', margin: m } : null;
      if (-m >= C.extendedFrom) {
        var ext = win + (C.extendedMax - 24) * aggr;
        if (clock < ext) return rand() < C.pExtended[0] + C.pExtended[1] * aggr ? { kind: 'trail', margin: m } : null;
      }
      return null;
    }
    // Up exactly 3 at the very end: foul before they can shoot the tying three
    if (m === C.up3.margin && clock < C.up3.clock) return rand() < up3 * C.up3.scale ? { kind: 'up3', margin: m } : null;
    return null;
  }

  /**
   * Who gets fouled: the offense gets the ball to its primary handlers and
   * keeps it away from poor free-throw shooters.
   * cands: [{ i, pos, usage, ft (0–100) }] -> i
   */
  function pickTarget(cands, rand) {
    var T = CONFIG.target;
    return weighted(cands, function (c) {
      var role = c.pos === 'PG' || c.pos === 'SG' ? T.guard : c.pos === 'SF' ? T.wing : T.big;
      return Math.max(0.01, c.usage) * role * Math.pow(clamp(n(c.ft, 70), 20, 100) / T.ftRef, T.ftPow);
    }, rand).i;
  }

  /**
   * Who commits it: anyone on the floor, but not a player one foul from
   * fouling out (nearly never), and the coach would rather use a role player.
   * cands: [{ i, pf, ovr }], limit = fouls to foul out -> i
   */
  function pickFouler(cands, limit, rand) {
    return weighted(cands, function (c) {
      var safe = c.pf < limit - 1 ? 1 : CONFIG.fouler.troubleShare;
      return safe * (1.4 - clamp(n(c.ovr, 70), 40, 99) / 100);
    }, rand).i;
  }

  /**
   * Chance the foul is called flagrant / clear path (1–2%): undisciplined,
   * low-IQ defenders are likelier to grab the wrong way.
   * def: { discipline, iq } (0–100)
   */
  function flagrantChance(def) {
    var reckless = ((100 - clamp(n(def.discipline, 55), 0, 100)) + (100 - clamp(n(def.iq, 55), 0, 100))) / 200;
    return CONFIG.flagrant.base + CONFIG.flagrant.span * reckless;
  }

  function weighted(items, wfn, rand) {
    var ws = items.map(wfn), tot = ws.reduce(function (a, b) { return a + b; }, 0), r = rand() * tot;
    for (var k = 0; k < items.length; k++) { r -= ws[k]; if (r <= 0) return items[k]; }
    return items[items.length - 1];
  }

  return { CONFIG: CONFIG, decide: decide, pickTarget: pickTarget, pickFouler: pickFouler, flagrantChance: flagrantChance };
});
