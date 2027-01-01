/* ==========================================================================
   HOOPS DYNASTY — defense that spends the offense's clock, and box-outs on the
   release (engine version 29)
   Pure functions, no engine state, no DOM, no random numbers: the engine asks
   these rules for the odds, draws from its seeded main stream and applies the
   result. Version 24 (scripts/defense-actions.js) decides the defensive actions
   inside the play-by-play chain, after the possession's clock has already run
   and the shot is picked, so they can change how open the shot is but never how
   long the trip takes. Version 29 adds what happens BEFORE that:

     bleed()    ball pressure on the bring-up (a half-court possession, not in
                transition, not an early-offense push, not a last-trip or clock-game
                possession): the handler's man picks him up and makes him work.
                Defender: Perimeter Defense, Steal, quickness (Speed, Agility), the
                on-ball pressure tendency and energy (the game has no hustle rating:
                pressure and legs stand in), his awareness (Defensive Consistency +
                IQ). Handler: Ball Handling, Speed, IQ and Clutch (composure).
                On a bleed the trip takes 1.5–3.0 s longer.
     reset()    the offense's first action is walled off and it has to reset: the
                version 24 duel's contain chance (the same odds the play-by-play's
                duel uses) × a share by the coach's scheme (a zone trip, version 30:
                0.5, the ball swings; no bleed on a zone trip: nobody picks up the handler). On a reset the trip
                takes 2.5–4.0 s longer.
                Both only lengthen the possession before its shot is chosen: a trip
                pushed up against the shot clock becomes a late-clock shot (the
                engine's existing shot-clock cap and late-clock look), so good
                pressure forces worse shots instead of only shaving make chances.
     box()      box-out positions when the shot goes up (replaces version 24's flat
                ×1.12 on the offensive-rebound chance after help): a helper who came
                over to contest at the rim, a defender who rotated over, and the
                shooter's defender on a hard closeout (a heavily contested jumper) are
                out of position: each one's defensive-rebound weight is scaled down,
                which lowers the team's rebounding strength in the offensive-rebound
                chance and that player's share of the defensive boards.
     HALF_COURT the half-court trip length × this keeps league possessions (and
                points) at version 28's: the time the bleeds and resets add is taken
                back from the trips that weren't pressured.

   Inputs (0–100 fatigue-adjusted ratings; energy 0–100):
     def { pd, steal, speed, agility, pressure, energy, aware }
     off { bh, speed, iq, clutch }
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDDefensePress = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    bleed: { base: -2.3, d: 0.75, off: 0.75, span: 14, pressure: 0.6, energy: 0.35, aware: 0.25, min: 0.02, max: 0.3, secs: [1.5, 3] },
    reset: { share: { balanced: 0.35, paint: 0.3, perimeter: 0.4, help: 0.3, home: 0.45, switch: 0.45, zone: 0.5 }, max: 0.35, secs: [2.5, 4] },
    box: { help: 0.45, rotate: 0.6, closeout: 0.75 }
  });
  var HALF_COURT = 0.95;

  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d === undefined ? 60 : d; }
  function sig(x) { return 1 / (1 + Math.exp(-x)); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /** Chance the ball pressure bleeds the clock. */
  function bleed(def, off) {
    var B = CONFIG.bleed;
    var d = (0.4 * n(def.pd) + 0.25 * n(def.steal) + 0.35 * (n(def.speed) + n(def.agility)) / 2 - 62) / B.span;
    var o = (0.5 * n(off.bh) + 0.2 * n(off.speed) + 0.15 * n(off.iq, 55) + 0.15 * n(off.clutch, 55) - 62) / B.span;
    var x = B.base + B.d * d - B.off * o + B.pressure * (n(def.pressure, 50) - 50) / 25 + B.energy * (n(def.energy, 85) - 85) / 15 + B.aware * (n(def.aware, 53) - 53) / 10;
    return clamp(sig(x), B.min, B.max);
  }

  /** Chance the first action is contained into a reset. contain = the version 24 duel's contain chance. */
  function reset(contain, scheme) {
    var R = CONFIG.reset, s = R.share[scheme] == null ? R.share.balanced : R.share[scheme];
    return clamp(n(contain, 0.3) * s, 0, R.max);
  }

  /** Seconds a bleed / reset adds: kind 'bleed' | 'reset', u in [0, 1). */
  function secs(kind, u) { var r = CONFIG[kind].secs; return r[0] + (r[1] - r[0]) * u; }

  /**
   * Defenders out of box-out position on this shot -> { defenderIndex: weight }.
   * info: version 24's defensive info for the shot { hd (the helper at the rim), rot, rotBy }; rim: a shot at the rim or
   * close; q: the contest level (3 = heavily contested); closer: the shooter's defender.
   */
  function box(info, rim, q, closer) {
    var B = CONFIG.box, out = {};
    function set(i, w) { if (i == null) return; out[i] = Math.min(out[i] == null ? 1 : out[i], w); }
    if (info && info.hd != null) set(info.hd, B.help);
    if (info && info.rot === 1 && info.rotBy != null) set(info.rotBy, rim ? B.help : B.rotate);
    if (!rim && q === 3) set(closer, B.closeout);
    return out;
  }

  return { CONFIG: CONFIG, HALF_COURT: HALF_COURT, bleed: bleed, reset: reset, secs: secs, box: box };
});
