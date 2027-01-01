/* ==========================================================================
   HOOPS DYNASTY — zone defense (engine version 30)
   Pure functions, no engine state, no DOM, no random numbers: the engine asks
   these rules for the odds, draws from its seeded main stream and applies the
   result. How often a coach plays zone is his own habit (HDCoaches.zoneDefense:
   rate and look, derived from who he is, never stored); this decides each trip
   and says what a zone trip changes.

     chance()   this half-court trip is played in zone: the coach's rate, more
                against a floor of poor shooters (the offense's average Three
                Point on the floor), less in a close game's last two minutes; a
                defense already in zone tends to stay in it (zone comes in
                stretches of a few trips; the entry odds keep the long-run share at
                the rate), one in man tends to stay in man. Only fresh half-court
                trips: not transition or early offense, not a second chance, not a
                resumed play.
     The zone trip, everywhere the coach's man scheme (scripts/shot-quality.js
     SCHEMES) is read, uses the 'zone' scheme instead:
       shot quality  packs the paint (inside and drives contested harder, iso and
                     screens worth less, mismatches mostly gone: nobody is hunted),
                     gives up the soft spots (mid-range: the high post, the short
                     corner) and the perimeter (threes, kick-outs, catch-and-shoot),
                     the more so against a floor of shooters (spacing) and passers
                     (passing); the individual on-ball defender matters less
       matchups      no switches (nobody is matched up to switch)
       screens       drop coverage, almost never a hedge or a trap; help comes more
                     and the post is doubled more; passes are not denied
       ball pressure no v29 bleed (nobody picks up the handler); the offense still
                     resets, more often (scripts/defense-press.js reset share 0.5): a zone
                     makes it swing the ball
     plays() / shots()  shot selection against it: more threes and mid-range, fewer
                drives to the rim and post-ups (the play call, and a shot picked without one)
     ORB        nobody has a man to box out: the offensive-rebound chance × 1.12
                on a zone trip's miss
     Commentary: a zdef row when a defense goes into its zone (k the look) or
     comes out of it (k 'man'), on the trip that changes.

   Inputs: rate (0..1, HDCoaches.zoneDefense), spacing (the offense's floor average
   Three Point, fatigue-adjusted), late (a close game's last two minutes), prev
   (the defense's last half-court trip was zone).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDZoneDefense = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    spacing: { ref: 60, span: 25, min: 0.5, max: 1.6 },   // rate × clamp(1 + (ref − spacing) / span)
    late: 0.35,                                            // a close game's last two minutes
    stay: 0.72,                                            // in zone last trip: stays in it (zone comes in stretches, ~3.6 trips)
    stayZone: 0.82,                                        // …for a zone coach (rate 0.15+: ~5.6 trips)
    max: 0.5,                                              // the share of trips in zone, at most
    plays: { three: 1.28, mid: 1.12, rim: 0.78, post: 0.8 },   // the play call against it (the post is doubled)
    shots: { three: 1.2, mid: 1.12, long: 1.05, rim: 0.82, close: 0.92 },   // a shot picked without a play
    orb: 1.12
  });
  var KINDS = ['2-3', '3-2', '1-3-1'];

  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /** The share of half-court trips this defense wants in zone right now. c: { rate, spacing, late } */
  function share(c) {
    var S = CONFIG.spacing, r = clamp(n(c.rate, 0.03), 0, 1);
    r *= clamp(1 + (S.ref - n(c.spacing, S.ref)) / S.span, S.min, S.max);
    if (c.late) r *= CONFIG.late;
    return clamp(r, 0, CONFIG.max);
  }
  /** Chance this half-court trip is played in zone. c: { rate, spacing, late, prev (last trip was zone) }.
      A two-state chain: from zone it stays with `stay`; from man it goes in with the chance that makes
      the long-run share of zone trips equal share(c) (in = share × (1 − stay) / (1 − share)). */
  function chance(c) {
    var s = share(c), st = n(c.rate, 0) >= 0.15 ? CONFIG.stayZone : CONFIG.stay;
    if (s <= 0) return 0;
    if (c.prev) return c.late ? st * CONFIG.late + (1 - CONFIG.late) * s : st;
    return clamp(s * (1 - st) / (1 - s), 0, 1);
  }

  function scale(w, m) { Object.keys(m).forEach(function (k) { if (typeof w[k] === 'number') w[k] *= m[k]; }); return w; }
  /** Play-call weights against a zone (three / rim / post / mid), scaled in place and returned. */
  function plays(w) { return scale(w, CONFIG.plays); }
  /** Shot-zone weights against a zone (a shot picked without a play), scaled in place and returned. */
  function shots(w) { return scale(w, CONFIG.shots); }

  return { CONFIG: CONFIG, KINDS: KINDS, share: share, chance: chance, plays: plays, shots: shots };
});
