/* ==========================================================================
   HOOPS DYNASTY — the late-clock scramble (rules; engine version 34)
   Pure functions, no engine state, no DOM. When a half-court set dies on the
   shot clock, the play call is over: someone has to get a shot up before the
   24-second violation.

     when          a half-court trip whose set runs into the shot clock (the
                   engine's late-clock trip: not transition, not the end-of-period
                   clock — holding for the last shot, the 2-for-1, the last trip's
                   look — and not a heave). The scramble starts with START seconds
                   on the shot clock; the shot goes up with what is left.
     rating()      how well a player gets a shot off late: ball handling, the
                   better of Mid-Range and Three Point, Speed, Clutch and
                   Basketball IQ (ratings 0–100; about 55–60 for a typical
                   player, 75+ for a real late-clock creator).
     swing()       the ball handler keeps it, or makes one quick swing to the
                   best late-clock creator on the floor when that player is
                   clearly better (GAP): more the smarter the handler, at most
                   SWING.max. The swing costs SWING.secs.
     violation()   the scramble fails to get a shot off in time: less the better
                   the player with the ball, more against on-ball pressure (the
                   defender's Perimeter Defense) and when the swing ate the time.
                   From version 34 shot-clock violations come only from here.
     look()        the shot it gets: a drive (Speed, Layups), a floater, a pull-up
                   three or a pull-up jumper (by the shooter's Three Point and
                   Mid-Range), or a bailout deep three (more for a poor creator,
                   always with under BAIL seconds left). The league's Three-Point
                   Tendency scales the threes (at 0: none, the bailout a long two).
     penalty()     the make chance it costs on top of the usual late-clock
                   penalty: less the better the creator (a real creator's late
                   shot is close to an ordinary one; a poor one's is a bad shot).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDLateClock = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    START: [3.5, 6],                                        // the shot clock when the set dies
    rating: { bh: 0.35, shoot: 0.25, speed: 0.15, clutch: 0.15, iq: 0.1 },
    GAP: 6,                                                 // a creator this much better gets the swing
    SWING: { base: 0.5, iq: 0.5, max: 0.8, secs: 1 },
    viol: { base: 0.04, at: 70, rating: 12, pressure: 0.6, swing: 1.4, min: 0.01, max: 0.3 },
    BAIL: 0.8,                                              // seconds left: nothing but a bailout
    look: { drive: 0.45, floater: 0.3, pull: 1.1, bail: 0.15, at: 70 },
    pen: { base: 0.04, at: 70, per: 0.0015, max: 0.09 }
  });
  var ZONE = { drive: 'rim', floater: 'close', pull3: 'three', pull2: 'long', bail: 'deep3' };
  var TYPE = { drive: 'driving layup', floater: 'driving floater', pull3: 'pull-up three-pointer', pull2: 'pull-up jump shot', bail: 'deep three-pointer' };

  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  /** The late-clock rating. v: { bh, mid, three, speed, clutch, iq } (0–100) */
  function rating(v) {
    var R = CONFIG.rating;
    return R.bh * n(v.bh, 55) + R.shoot * Math.max(n(v.mid, 55), n(v.three, 55)) + R.speed * n(v.speed, 55) + R.clutch * n(v.clutch, 50) + R.iq * n(v.iq, 60);
  }
  /** Chance of the one quick swing. c: { h (the handler's rating), best (the best teammate's), iq (the handler's) } */
  function swing(c) {
    var S = CONFIG.SWING;
    if (n(c.best, 0) - n(c.h, 0) < CONFIG.GAP) return 0;
    return clamp(S.base * (1 + S.iq * (n(c.iq, 60) - 60) / 40), 0, S.max);
  }
  /** Chance the scramble gets no shot off. c: { rating (who has it), pressure (the defender's Perimeter Defense), swung } */
  function violation(c) {
    var V = CONFIG.viol;
    return clamp(V.base * Math.exp(-(n(c.rating, V.at) - V.at) / V.rating) * (1 + V.pressure * (n(c.pressure, 55) - 55) / 20) * (c.swung ? V.swing : 1), V.min, V.max);
  }
  /** Weights of the looks. v: { rating, speed, layups, mid, three, left (seconds), t3 (the league's Three-Point Tendency, 1) }
      -> { drive, floater, pull3, pull2, bail } */
  function looks(v) {
    var L = CONFIG.look, t3 = Math.max(0, n(v.t3, 1));
    if (n(v.left, 2) < CONFIG.BAIL) return t3 > 0 ? { drive: 0, floater: 0, pull3: 0, pull2: 0, bail: 1 } : { drive: 0, floater: 0, pull3: 0, pull2: 1, bail: 0 };   // no threes: a long two
    var three = n(v.three, 55), mid = n(v.mid, 55), pull = L.pull * Math.pow(Math.max(three, mid) / 60, 2), s3 = Math.pow(three / 60, 3), s2 = Math.pow(mid / 60, 3);
    return {
      drive: L.drive * Math.pow((n(v.speed, 55) + n(v.layups, 55)) / 120, 2),
      floater: L.floater,
      pull3: pull * s3 / (s3 + s2) * t3,
      pull2: pull * s2 / (s3 + s2),
      bail: L.bail * clamp(1 + (L.at - n(v.rating, L.at)) / 10, 0.1, 3) * t3
    };
  }
  /** The make chance lost on top of the usual late-clock penalty. */
  function penalty(r) { var P = CONFIG.pen; return clamp(P.base - P.per * (n(r, P.at) - P.at), 0, P.max); }

  return { VERSION: 1, CONFIG: CONFIG, ZONE: ZONE, TYPE: TYPE, rating: rating, swing: swing, violation: violation, looks: looks, penalty: penalty };
});
