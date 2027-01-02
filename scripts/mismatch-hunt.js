/* ==========================================================================
   HOOPS DYNASTY — hunting the mismatch (rules; engine version 33)
   Pure functions, no engine state, no DOM. A switch hands the offense a
   matchup it picked; a smart offense goes after it.

     candidates()  on a fresh half-court trip, which screens would hand the
                   offense a mismatch if the defense switched them: the ball
                   handler (H) with each teammate (S). After a switch H faces S's
                   defender on the perimeter and S faces H's defender in the post;
                   each is read with HDMatchups.assess (the same read the
                   commentary uses: an offensive player under its IQ bar sees no
                   mismatch, an elite defender is never one). Value: the usage of
                   whoever gets the mismatch (both, if both do) × the chance the
                   defense switches that screen.
     want()        whether the offense calls for that screen: RATE, more with a
                   good offensive coach (the coach's Offense rating) and a smart
                   ball handler (IQ), and in proportion to the chance the defense
                   switches the screen (SWITCH: hunting a defense that won't
                   switch wastes the action), never more than MAX. Only fresh half-court
                   trips against man-to-man (not transition, early offense, a
                   second chance, a resumed play, a zone or a box-and-one, not
                   the last 40 s of a period) with 20+ s on the shot clock.
                   The hunting screen takes SECS off the shot clock. The defense
                   switches it or not by the usual odds (HDMatchups.switchChance
                   × the scheme's switch multiplier); not switched, it is an
                   ordinary ball screen (version 24 coverage).
     scram()       switched: the defense may scram, the two defenders swapping
                   back before the offense can attack (a good defensive coach,
                   aware defenders); the trip is then an ordinary one.
     targets read  any switched matchup (st.ctx.mx, kept through the possession:
                   a switch earlier in the trip, a resumed play, a second chance)
                   that is a mismatch: a 'post' one (size, skill or tired in the
                   post) or a 'perim' one (speed, skill, tired).
     attack()      with mismatches in force the play call first picks one (by the
                   usage of who has it) and goes straight at it with ATTACK
                   (more the smarter that player): a post-up for 'post', a drive
                   (DRIVE) or a pull-up for 'perim'; otherwise the usual call.
   edge          the shot attacking a switched mismatch in force (a post-up on a
                 'post' one; a drive or a self-created jumper on a 'perim' one) is
                 contested less: EDGE on the latent contest scale (the offense
                 cleared out for it). The switched defender is the real one, so
                 the on-ball duel, the double-team (version 24: more against a
                 size mismatch) and the make chance read the rest from the ratings.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDMismatchHunt = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    RATE: 0.1,                                  // a fresh trip with a mismatch to hunt: calls for the screen
    coach: 0.5,                                 // × (1 + coach × (Offense − 50) / 50)
    iq: 0.5,                                    // × (1 + iq × (handler IQ − 60) / 40)
    SWITCH: 0.3,                                // × (the chance the defense switches that screen / SWITCH): hunt switching defenses
    MAX: 0.55,
    SECS: [0.5, 1.5],                           // the hunting screen's seconds
    scram: { base: 0.22, coach: 0.5, aware: 0.5, min: 0.05, max: 0.6 },
    ATTACK: { base: 0.45, iq: 0.5, min: 0.2, max: 0.85 },   // the play call goes straight at it
    DRIVE: 0.6,                                 // a perimeter mismatch: a drive, else a pull-up
    EDGE: { post: -0.8, perim: -0.6 }           // the contest (latent, − looser) on a shot attacking it
  });
  var POST = { size: 1, skill: 1, tired: 1 }, PERIM = { speed: 1, skill: 1, tired: 1 };

  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  /** The mismatch kind of a matchup for the play call: 'post' | 'perim' | null. assess: HDMatchups.assess. */
  function kindOf(assess, off, def) {
    var p = assess(off, def, 'post');
    if (p && POST[p.kind]) return 'post';
    var q = assess(off, def, 'iso');
    if (q && PERIM[q.kind]) return 'perim';
    return null;
  }

  /**
   * The screens worth hunting. pairs: [{ s, offH, offS, defH, defS, useH, useS, sw }] (H's and S's
   * matchup views, their usage, the chance the defense switches it) -> [{ s, value, sw, h: 'perim'|null,
   * p: 'post'|null }] (value > 0 only): value = the usage of who gets the mismatch × the switch chance
   */
  function candidates(assess, pairs) {
    return pairs.map(function (c) {
      var hq = assess(c.offH, c.defS, 'iso'), sq = assess(c.offS, c.defH, 'post');
      var h = hq && PERIM[hq.kind] ? 'perim' : null, p = sq && POST[sq.kind] ? 'post' : null;
      return { s: c.s, value: ((h ? n(c.useH, 1) : 0) + (p ? n(c.useS, 1) : 0)) * n(c.sw, CONFIG.SWITCH), sw: n(c.sw, CONFIG.SWITCH), h: h, p: p };
    }).filter(function (c) { return c.value > 0; });
  }

  /** Chance the offense calls for the hunting screen. c: { oatt (coach Offense), iq (handler IQ), sw (the best screen's switch chance) } */
  function want(c) {
    var C = CONFIG;
    return clamp(C.RATE * (1 + C.coach * (n(c.oatt, 50) - 50) / 50) * (1 + C.iq * (n(c.iq, 60) - 60) / 40) * n(c.sw, C.SWITCH) / C.SWITCH, 0, C.MAX);
  }

  /** Chance a switch is scrammed back. c: { datt (coach Defense), aware (the two defenders' IQ, avg) } */
  function scram(c) {
    var S = CONFIG.scram;
    return clamp(S.base * (1 + S.coach * (n(c.datt, 50) - 50) / 50) * (1 + S.aware * (n(c.aware, 55) - 55) / 30), S.min, S.max);
  }

  /** Chance the play call goes straight at a mismatch, by the IQ of the player who has it. */
  function attack(iq) {
    var A = CONFIG.ATTACK;
    return clamp(A.base * (1 + A.iq * (n(iq, 60) - 60) / 40), A.min, A.max);
  }

  return { VERSION: 1, CONFIG: CONFIG, kindOf: kindOf, candidates: candidates, want: want, scram: scram, attack: attack };
});
