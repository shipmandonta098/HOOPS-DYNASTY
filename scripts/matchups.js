/* ==========================================================================
   HOOPS DYNASTY — defensive matchups (rules; engine version 8+)
   Pure functions, no engine state, no DOM. The engine keeps WHO guards whom:
   each defender guards the offensive player in the same lineup slot, unless a
   switch on a screen changed it (st.ctx.mx, kept until the ball changes hands,
   a timeout or the period ends). This file says:

     switchChance()  does the defense switch a screen? (by the two defenders' size groups)
     assess()        is this matchup worth a word: a mismatch the offense can attack,
                     or an elite defender? (null for an ordinary matchup)
     reaction()      a defensive reaction that follows from the play's REAL result
                     (made / missed, shot type, who guarded it) — or null

   Hook points (scripts/game-engine.js, version 8):
     narrate()  each screen asks switchChance() (main random stream: a switch changes
                who guards the shot) and adds a 'switch' event; iso / post / drive
                events carry the defender (df) and assess()'s note (mm); a kick-out
                after a drive reads "draws help"; a clash reset against an elite
                defender reads "forces … to give it up"
     shoot()    the shot's defender (make chance, shooting fouls) is the tracked one;
                after the make / block rolls, reaction() may add one line before the shot

   Inputs: plain ratings 0–100 already adjusted for fatigue, height in inches,
   energy 0–100, mental IQ:
     off { pos, height, speed, agility, strength, lowPost, threePoint, midRange, ballHandling, layups, iq, energy }
     def { pos, height, speed, agility, strength, perimeterDefense, interiorDefense, energy }
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDMatchups = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    // switching a screen: same size group usually, guard–big rarely
    switch: { same: 0.55, near: 0.3, far: 0.12 },
    // what counts as a mismatch (league p50 ≈ 62–64, p90 ≈ 80–85)
    quickGap: 20,                          // (speed + agility) / 2, offense over defense
    size: { inches: 4, powerGap: 12 },     // post: taller, and (strength + lowPost) / 2 over (strength + interiorDefense) / 2
    skill: { scorer: 82, poorDefender: 52 },
    tired: { below: 55, gap: 20 },         // defender energy, and how much fresher the offense is
    elite: 88,                             // relevant defensive rating (about the league's top 5%)
    recognize: 55,                         // offensive IQ to read and attack a mismatch
    // reactions (when eligible, how often they're said)
    react: { contest: 0.45, beaten: 0.6, walled: 0.6, separation: 0.5, recover: 0.5, help: 0.3 }
  });
  var GROUP = { PG: 'G', SG: 'G', SF: 'W', PF: 'B', C: 'B' }, RANK = { G: 0, W: 1, B: 2 };

  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d === undefined ? 50 : d; }
  function quick(p) { return (n(p.speed) + n(p.agility)) / 2; }
  function perimeter(action) { return action !== 'post'; }

  /** Chance the defense switches a screen between the defenders of the ball handler and the screener. */
  function switchChance(defBall, defScreener) {
    var g = Math.abs(RANK[GROUP[defBall.pos] || 'W'] - RANK[GROUP[defScreener.pos] || 'W']);
    return g === 0 ? CONFIG.switch.same : g === 1 ? CONFIG.switch.near : CONFIG.switch.far;
  }

  /**
   * The matchup on a one-on-one action. action: 'iso' | 'drive' | 'post' | 'jumper'
   * -> null (ordinary) | { kind: 'speed' | 'size' | 'skill' | 'tired' | 'elite' }
   * A mismatch is only "attacked" by an offensive player smart enough to read it;
   * otherwise it isn't called one. An elite defender is noted either way.
   */
  function assess(off, def, action) {
    var C = CONFIG, perim = perimeter(action);
    var dRating = perim ? n(def.perimeterDefense) : n(def.interiorDefense);
    if (dRating >= C.elite) return { kind: 'elite' };
    if (n(off.iq) < C.recognize) return null;
    if (n(def.energy, 100) < C.tired.below && n(off.energy, 100) - n(def.energy, 100) >= C.tired.gap) return { kind: 'tired' };
    if (!perim) {
      var power = (n(off.strength) + n(off.lowPost)) / 2 - (n(def.strength) + n(def.interiorDefense)) / 2;
      if (n(off.height, 0) - n(def.height, 0) >= C.size.inches && power >= C.size.powerGap) return { kind: 'size' };
      if (n(off.lowPost) >= C.skill.scorer && dRating <= C.skill.poorDefender) return { kind: 'skill' };
      return null;
    }
    if (quick(off) - quick(def) >= C.quickGap) return { kind: 'speed' };
    var score = action === 'jumper' ? Math.max(n(off.threePoint), n(off.midRange)) : action === 'drive' ? (n(off.ballHandling) + n(off.layups)) / 2
      : Math.max(n(off.ballHandling), n(off.threePoint), n(off.midRange));
    if (score >= C.skill.scorer && dRating <= C.skill.poorDefender) return { kind: 'skill' };
    return null;
  }

  /**
   * A defensive reaction that follows from what actually happened on the shot.
   * shot = { made, blocked, jumper, drive, offScreen, switched, iso, type }
   * note = assess() for the shot's matchup; def = the shot's defender
   * -> null | 'contest' | 'beaten' | 'walled' | 'separation' | 'recover'
   */
  function reaction(shot, note, def, rand) {
    var R = CONFIG.react, elite = note && note.kind === 'elite', attack = note && note.kind !== 'elite';
    if (shot.blocked) return null;                                         // the block says it
    if (shot.jumper) {
      if (!shot.made && (elite || /contested/.test(shot.type) || n(def.perimeterDefense) >= 75)) {
        if (shot.offScreen && !shot.switched && rand() < R.recover) return 'recover';
        return rand() < R.contest ? 'contest' : null;
      }
      if (shot.made && shot.iso && /stepback|fadeaway|pull-up/.test(shot.type)) return rand() < R.separation ? 'separation' : null;
      return null;
    }
    if (shot.drive) {
      if (shot.made && attack) return rand() < R.beaten ? 'beaten' : null;
      if (!shot.made && (elite || n(def.perimeterDefense) >= 78)) return rand() < R.walled ? 'walled' : null;
    }
    return null;
  }

  return { CONFIG: CONFIG, switchChance: switchChance, assess: assess, reaction: reaction };
});
