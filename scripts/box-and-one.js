/* ==========================================================================
   HOOPS DYNASTY — the box-and-one (engine version 32)
   Pure functions, no engine state, no DOM, no random numbers: the engine asks
   these rules for the odds, draws from its seeded main stream and applies the
   result. How readily a coach goes to it is the coach's own habit
   (HDCoaches.boxAndOne: rate, derived from the coach's profile, never stored);
   this decides each trip and says what a box-and-one trip changes.

   Four defenders play a zone (a 2-2 box); the fifth, the chaser, face-guards the
   offense's one scorer wherever that player goes.

     star()     who the chaser takes: the offense's biggest threat on the floor
                (usage against the floor, plus tonight's points), and only when that
                player stands out: the threat over the next one on the floor (gap)
                at least GAP.from. A balanced five is never boxed.
     want()     the chance this fresh half-court trip is played box-and-one: the
                coach's rate × how far the star stands out (GAP: 0 at from, 1 at
                full), more as the star gets hot (HOT: points tonight), less the
                better the other four shoot (SPACING: their floor Three Point), ×
                CLOSE in a close game's last four minutes (the stop that matters);
                a defense already in it tends to stay in it (STAY: it comes in
                stretches of a few trips), one out of it enters with the chance that
                keeps the long-run share at the wanted one (as the zone, v30).
                Decided only on fresh half-court trips: not transition or early
                offense, not a second chance, not a resumed play; the star has to be
                on the floor. A box trip that resumes (a dead ball, a timeout) or
                gets a second chance stays boxed while the star and the chaser (or
                the sub in that slot) are on the floor.
     chaser()   who chases: the defense's best on-ball stopper on the floor
                (Perimeter Defense, Speed, Agility), by weight; the chaser stays on
                the star for the whole stretch, until subbed out.
     The box-and-one trip:
       the four   it is a zone trip (scripts/zone-defense.js: the 'zone' scheme,
                  shot selection, no switches, no bleed, the rebounding), with only
                  four in it: the others' shots are looser (thin(): SQ.thin, and
                  SQ.space more per 10 points of their floor Three Point over SQ.ref (55),
                  never tighter than a full zone;
                  + = tighter, the latent contest shift of scripts/shot-quality.js)
                  and more of them are threes
       the star   is guarded by the chaser (the matchup moves), in man (the coach's
                  own scheme, not the zone), face-guarded: the star's shots SQ.chase
                  tighter, and the star gets the ball less: the star's weight in the
                  play call and the shooter pick × USAGE
       the chaser runs: DRAIN seconds of the chaser's own energy drain per trip
     Commentary: a bx1 row when the defense goes into it (k 'on', p1 the chaser,
     p2 the star) or drops it (k 'off'), on the trip that changes.

   Inputs: rate (0..1, HDCoaches.boxAndOne), gap (the star's threat over the next
   one's), pts (the star's points tonight), spacing (the other four's floor Three
   Point, fatigue-adjusted), close (a close game's last four minutes), prev (the
   defense's last half-court trip was box-and-one).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDBoxAndOne = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    gap: { from: 1.5, full: 2.1 },             // the star's threat over the next one's: boxable from 1.5, fully at 2.1
    hot: { from: 18, per: 10, max: 2.5 },      // × 1 + (pts − 18) / 10 once the star has 18+, at most × 2.5
    close: 1.4,                                // a close game (within 6) in the last period's last four minutes
    spacing: { ref: 55, span: 12, min: 0.25, max: 1.6 },   // × clamp(1 + (ref − the other four's Three Point) / span): box the star whose teammates can't shoot
    stay: 0.75,                                // in it last trip: stays in it (~4 trips)
    max: 0.6,                                  // the share of trips, at most
    chaser: { pd: 0.6, speed: 0.2, agility: 0.2, exp: 6 },
    usage: 0.45,                               // the star's weight in the play call and the shooter pick
    sq: { chase: 0.9, thin: -0.35, ref: 55, space: -0.4, three: 1.08 },   // contest shifts (+ tighter): the star; the others (thin + space per 10 points of their Three Point over ref); their three-point play weight
    drain: 2.5                                 // seconds of the chaser's own drain, per trip
  });

  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /** threats: [{ i, threat }] for the five on the floor -> { i (the star), gap } | null (nobody stands out) */
  function star(threats) {
    if (!threats || threats.length < 2) return null;
    var s = threats.slice().sort(function (a, b) { return b.threat - a.threat || a.i - b.i; });
    var gap = s[0].threat / Math.max(0.01, s[1].threat);
    return gap >= CONFIG.gap.from ? { i: s[0].i, gap: gap } : null;
  }
  /** The share of trips the defense wants in it right now. c: { rate, gap, pts, close } */
  function share(c) {
    var G = CONFIG.gap, H = CONFIG.hot, g = n(c.gap, 0);
    if (g < G.from) return 0;
    var r = clamp(n(c.rate, 0), 0, 1) * clamp((g - G.from) / (G.full - G.from), 0.15, 1);
    r *= clamp(1 + (n(c.pts, 0) - H.from) / H.per, 1, H.max);
    if (c.close) r *= CONFIG.close;
    var S = CONFIG.spacing;
    r *= clamp(1 + (S.ref - n(c.spacing, S.ref)) / S.span, S.min, S.max);
    return clamp(r, 0, CONFIG.max);
  }
  /** The contest shift on the other four's shots (negative: looser), by their Three Point on the floor. */
  function thin(spacing) { var Q = CONFIG.sq; return Math.min(0, Q.thin + Q.space * (n(spacing, Q.ref) - Q.ref) / 10); }
  /** Chance this half-court trip is played box-and-one. c: { rate, gap, pts, close, prev } */
  function want(c) {
    var s = share(c), st = CONFIG.stay;
    if (s <= 0) return 0;
    if (c.prev) return Math.max(st, s);
    return clamp(s * (1 - st) / (1 - s), 0, 1);
  }
  /** The chaser's weight (the engine picks by weight). d: { pd, speed, agility } (fatigue-adjusted) */
  function chaser(d) {
    var C = CONFIG.chaser, v = C.pd * n(d.pd, 50) + C.speed * n(d.speed, 50) + C.agility * n(d.agility, 50);
    return Math.pow(Math.max(1, v) / 60, C.exp);
  }

  return { CONFIG: CONFIG, star: star, share: share, want: want, chaser: chaser, thin: thin };
});
