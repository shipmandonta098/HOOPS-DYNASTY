/* ==========================================================================
   HOOPS DYNASTY — shot quality: how open a shot is (engine version 23)
   Pure rules, no engine state, no DOM, no random numbers: the engine gathers
   the look, the five defenders on the floor and the offense, asks assess()
   for the odds, and draws from its own seeded stream.

     assess(look, off, def) -> { p: [wide open, open, contested, heavily contested],
                                 brk: chance of a defensive breakdown, kinds: { kind: weight } }
     makeEdge(group, q)     -> the make-chance change for that contest level
     blockFactor(q) / foulFactor(q)   contest level × block / shooting-foul chance
     SCHEMES                the coaches' defensive schemes (HDCoaches.defenseSystem picks one); 'zone' is a zone trip
                            (engine version 30, scripts/zone-defense.js), never a coach's identity
     LEVELS                 ['wide open', 'open', 'contested', 'heavily contested']
     tally(events)          one finished game's defensive tallies (opponent attempts / makes by shot
                            group and level, per team); summary(tally) the numbers the Stats section,
                            Team Comparisons and View Matchup show (game records keep the tally in
                            extra.sq; see scripts/game-log.js)

   Contest level q: 0 wide open, 1 open, 2 contested, 3 heavily contested. It comes
   from the interaction of the offense's execution with the defense on the floor,
   never from a team's overall rating:
     defense (def): the shot's own defender (fatigue-adjusted Perimeter or Interior
       Defense, by the look) and any mismatch the matchup creates; the five on the
       floor (unit perimeter and interior defense: lineup composition, so a strong
       starting five loses it when its stoppers sit); help at the rim (the best other
       rim protector: Interior Defense, Blocks and the help-contest tendency); awareness
       and rotations (Defensive Consistency and Basketball IQ of the five); fatigue
       (their energy); communication (the head coach's Defensive Scheme / IQ and the
       five's morale); the coach's scheme
     offense (off): the shooter's shot creation (self-made looks), the passers on the
       floor and the coach's ball movement (looks off a pass), spacing (the other four's
       Three-Point shooting: drives and the paint open up), the shooter's IQ, help drawn
       by a high-usage scorer inside
     the look: transition, a kick-out after the defense collapsed on a drive or post-up,
       coming off a screen (switched or not), catch-and-shoot, isolation / pull-up,
       forced against the play, the shot clock running out, putbacks, lobs
   One latent score x (higher = tighter defense) goes through an ordered logit with
   cut points per shot group. Before that, a breakdown may leave the shooter wide open:
   its chance rises with poor awareness, low energy, weak communication and a sharp
   offense, so bad defenses break down far more often, elite ones only now and then.

   No double counting: in version 23 the defense reaches the make chance ONLY through q
   (the old per-defender rating term, the coaches' offense / defense multiplier, and the
   transition / catch-and-shoot / late-clock / help-on-a-star adjustments are replaced
   by this). Blocks keep their rim-protector rating (who blocks it) and scale by q.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDShotQuality = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LEVELS = ['wide open', 'open', 'contested', 'heavily contested'];

  // Defensive schemes: contest shifts (+ tighter, − looser) by look, breakdown kinds made likelier, switching
  var SCHEMES = Object.freeze({
    balanced:  { name: 'Balanced', inside: 0, mid: 0, three: 0, drive: 0, kick: 0, catch: 0, screen: 0, iso: 0, switchMult: 1, brk: {} },
    paint:     { name: 'Protect the Paint', inside: 0.35, mid: 0, three: -0.22, drive: 0.2, kick: -0.15, catch: -0.05, screen: 0, iso: 0, switchMult: 0.9, brk: { closeout: 1.4 } },
    perimeter: { name: 'Protect the Perimeter', inside: -0.15, mid: 0.05, three: 0.3, drive: -0.25, kick: 0.1, catch: 0.1, screen: 0, iso: 0, switchMult: 1.1, brk: { drive: 1.5 } },
    help:      { name: 'Aggressive Help', inside: 0.1, mid: 0, three: -0.05, drive: 0.3, kick: -0.35, catch: -0.05, screen: 0, iso: 0.25, switchMult: 1, brk: { help: 1.8 } },
    home:      { name: 'Stay Home on Shooters', inside: -0.15, mid: 0, three: 0.15, drive: -0.3, kick: 0.25, catch: 0.3, screen: 0, iso: -0.1, switchMult: 1, brk: { drive: 1.4, help: 0.5 } },
    switch:    { name: 'Switch-Heavy', inside: 0, mid: 0, three: 0, drive: 0, kick: 0, catch: 0, screen: 0.35, iso: 0, switchMult: 1.7, brk: { screen: 0.4, switch: 1.3 }, mismatch: 1.3 },
    // engine version 30: a zone trip (scripts/zone-defense.js), never a coach's man identity. onBall scales the matched defender's
    // weight; vsSpace / vsPass open the perimeter looks further by the offense's spacing (Three Point, ref 60) and passing (ref 1)
    zone:      { name: 'Zone', inside: 0.42, mid: -0.18, three: -0.2, drive: 0.35, kick: -0.3, catch: -0.22, screen: 0.3, iso: 0.35, switchMult: 0, brk: { closeout: 1.5, help: 0.6 },
      mismatch: 0.35, onBall: 0.55, vsSpace: 0.4, vsPass: 0.18 }
  });

  var CONFIG = {
    base: { inside: 0.8, mid: 0.15, three: -0.3 },          // the latent score's start by shot group (tuned with the cut points)
    cuts: [-1.0, 0.5, 1.95],                              // ordered logit: q ≤ 0 / 1 / 2
    scale: { def: 0.5, off: 0.7, brk: 0.75 },                // team-level spread: keeps contest shares in a believable band
    def: { onBall: 0.42, unit: 0.36, help: 0.32, aware: 0.34, energy: 0.3, comm: 0.18, morale: 0.08 },
    off: { create: 0.75, pass: 0.5, move: 0.35, space: 0.3, iq: 0.15, coach: 0.15 },
    look: { transition: -1.1, kick: -0.65, offScreen: -0.3, switched: 0.15, catchShoot: -0.2, alley: -0.45, iso: 0.2, self: 0.2,
      forced: 0.6, lateClock: 0.55, putback: 0.55, post: 0.3, star: 1.4 },
    mismatch: { speed: -0.55, size: -0.5, skill: -0.4, tired: -0.45, elite: 0.45 },
    brk: { base: 0.034, aware: 0.85, energy: 0.6, comm: 0.4, exec: 0.55, min: 0.004, max: 0.25 },
    // make chance by contest level (added to the probability), per shot group
    edge: { inside: [0.1, 0.05, 0, -0.06], mid: [0.055, 0.015, -0.03, -0.08], three: [0.045, 0.005, -0.05, -0.09] },
    block: [0.27, 0.7, 1.07, 1.6],
    foul: [0.55, 0.86, 1.07, 1.4]
  };

  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function sig(x) { return 1 / (1 + Math.exp(-x)); }
  function group(zone) { return zone === 'rim' || zone === 'close' ? 'inside' : zone === 'mid' || zone === 'long' ? 'mid' : 'three'; }

  /**
   * look: { zone, type, transition, kick, offScreen, switched, catchShoot, alley, iso, self, forced, lateClock, putback, post, drive, star }
   *   (dx: engine version 24, the latent shift from the possession's defensive actions, + tighter; absent before)
   *   (star: usage share over 1.2 × the floor's average, inside only; 0 otherwise)
   * off:  { creation 0..1, iq, spacing (avg Three-Point of the other four), passing (≈0.6..1.5), move (0.1..0.95), coach (1–100) }
   * def:  { onBall (the matched defender's rating for this look), note (mismatch kind | null), unit (the five's avg for this look),
   *         rim (best rim protector among the other four, 0–100), aware (avg of Def. Consistency and IQ), energy (avg, 0–100),
   *         coach (Defensive Scheme / IQ 1–100), morale (avg, 0–100), scheme (key) }
   * -> { x, p: [4], brk, kinds }
   */
  function assess(look, off, def) {
    var C = CONFIG, g = group(look.zone), S = SCHEMES[def.scheme] || SCHEMES.balanced, W = C.def, O = C.off, L = C.look;
    // the defense: positive is tighter
    var D = W.onBall * (S.onBall != null ? S.onBall : 1) * (n(def.onBall, 60) - 62) / 14 + W.unit * (n(def.unit, 60) - 61) / 9 +
      (g === 'inside' || look.drive ? W.help * (n(def.rim, 60) - 64) / 12 : 0) +
      W.aware * (n(def.aware, 52) - 53) / 9 + W.energy * (n(def.energy, 85) - 85) / 15 +
      W.comm * (n(def.coach, 50) - 50) / 25 + W.morale * (n(def.morale, 60) - 60) / 20;
    if (def.note && C.mismatch[def.note] != null) D += C.mismatch[def.note] * (def.note !== 'elite' && S.mismatch ? S.mismatch : 1);
    // the offense: positive opens the floor
    var self = look.self || look.iso || (!look.catchShoot && !look.kick && !look.alley && !look.offScreen);
    var Of = (self ? O.create * (n(off.creation, 0.4) - 0.4) / 0.3 : O.pass * (n(off.passing, 1) - 1) / 0.25 + O.move * (n(off.move, 0.5) - 0.5) / 0.2) +
      (g === 'inside' || look.drive ? O.space * (n(off.spacing, 60) - 60) / 10 : 0) + O.iq * (n(off.iq, 55) - 55) / 15 + O.coach * (n(off.coach, 50) - 50) / 25;
    // the look
    var c = 0;
    if (look.transition) c += L.transition;
    if (look.kick) c += L.kick;
    if (look.offScreen) c += L.offScreen + (look.switched ? L.switched : 0);
    if (look.catchShoot) c += L.catchShoot;
    if (look.alley) c += L.alley;
    if (look.iso) c += L.iso;
    if (look.self) c += L.self;
    if (look.forced) c += L.forced;
    if (look.lateClock) c += L.lateClock;
    if (look.putback) c += L.putback;
    if (look.post) c += L.post;
    if (look.star) c += L.star * look.star;
    if (look.dx) c += look.dx;                       // engine version 24: the possession's defensive actions (scripts/defense-actions.js)
    // the scheme
    var sc = S[g] || 0;
    if (look.drive) sc += S.drive;
    if (look.kick) sc += S.kick;
    if (look.catchShoot) sc += S.catch;
    if (look.offScreen) sc += S.screen;
    if (look.iso) sc += S.iso;
    if (S.vsSpace && g === 'three') sc -= S.vsSpace * (n(off.spacing, 60) - 60) / 10;                 // version 30: a zone against shooters
    if (S.vsPass && (look.kick || look.catchShoot)) sc -= S.vsPass * (n(off.passing, 1) - 1) / 0.25;   // …and against ball movement
    var x = C.base[g] + C.scale.def * D - C.scale.off * Of + c + sc;
    var cum = C.cuts.map(function (k) { return sig(k - x); });
    var p = [cum[0], cum[1] - cum[0], cum[2] - cum[1], 1 - cum[2]];
    // breakdowns: a bad defense (awareness, energy, communication) against a sharp offense
    var B = C.brk;
    var weak = -(B.aware * (n(def.aware, 52) - 53) / 9 + B.energy * (n(def.energy, 85) - 85) / 15 + B.comm * ((n(def.coach, 50) - 50) / 25 + (n(def.morale, 60) - 60) / 40));
    var exec = B.exec * ((n(off.passing, 1) - 1) / 0.25 * 0.5 + (n(off.iq, 55) - 55) / 15 * 0.3 + (n(off.spacing, 60) - 60) / 10 * 0.2);
    var brk = look.putback || look.forced ? 0 : Math.min(B.max, Math.max(B.min, B.base * Math.exp(C.scale.brk * (weak + exec))));
    // what kind of breakdown fits this look
    var kinds = {};
    if (look.transition) kinds.transition = 3;
    else {
      if (look.offScreen) { kinds.screen = 2; if (look.switched) kinds.switch = 2; }
      if (look.kick) { kinds.help = 2.2; kinds.closeout = 1.5; }
      else if (look.catchShoot || (!self && g !== 'inside')) { kinds.assign = 1.5; kinds.closeout = 1.2; }
      if (look.drive || (self && g === 'inside')) kinds.drive = 2;
      if (!Object.keys(kinds).length) kinds.assign = 1;
    }
    Object.keys(kinds).forEach(function (k) { if (S.brk[k] != null) kinds[k] *= S.brk[k]; });
    return { x: x, p: p, brk: brk, kinds: kinds };
  }

  function makeEdge(zone, q) { var e = CONFIG.edge[group(zone)]; return q == null || !e ? 0 : e[q]; }
  function blockFactor(q) { return q == null ? 1 : CONFIG.block[q]; }
  function foulFactor(q) { return q == null ? 1 : CONFIG.foul[q]; }

  /* --- shot defense statistics (from the engine's events) -----------------------------------------
     A team's defensive tally is 24 counts: for each shot group (inside, mid, three) and contest level
     (0–3), the opponent's field-goal attempts and makes: index (g × 4 + q) × 2 (+1 for makes).
     Attempts are the box score's: every 'shot' event (made and-ones included); a shot missed while
     fouled isn't a field-goal attempt, and heaves carry no contest level, so neither is counted. */
  var GROUPS = ['inside', 'mid', 'three'];
  function slot(g, q) { return (GROUPS.indexOf(g) * 4 + q) * 2; }
  /** One finished game's tallies -> [allowed by team 0, allowed by team 1], or null when no shot had a level (before version 23). */
  function tally(events) {
    var out = [blank(), blank()], any = false;
    (events || []).forEach(function (e) {
      if (e.t !== 'shot' || e.q == null || (e.tm !== 0 && e.tm !== 1)) return;
      var i = slot(group(e.z), e.q), d = out[1 - e.tm];
      d[i]++; if (e.r) d[i + 1]++;
      any = true;
    });
    return any ? out : null;
  }
  function blank() { var a = []; for (var i = 0; i < 24; i++) a.push(0); return a; }
  function addTally(into, a) { for (var i = 0; i < 24; i++) into[i] += a[i] || 0; return into; }
  /**
   * A defensive tally summed over games -> { att[q], made[q] (all groups), fga, open3 (wide-open + open
   * threes), uncInside (wide-open rim / close attempts), byGroup{ inside|mid|three: { att[q], made[q] } } }.
   */
  function summary(a) {
    var r = { att: [0, 0, 0, 0], made: [0, 0, 0, 0], fga: 0, open3: 0, uncInside: 0, byGroup: {} };
    GROUPS.forEach(function (g) {
      var x = r.byGroup[g] = { att: [0, 0, 0, 0], made: [0, 0, 0, 0] };
      for (var q = 0; q < 4; q++) {
        var i = slot(g, q), n = a[i] || 0, m = a[i + 1] || 0;
        x.att[q] = n; x.made[q] = m; r.att[q] += n; r.made[q] += m; r.fga += n;
      }
    });
    r.open3 = r.byGroup.three.att[0] + r.byGroup.three.att[1];
    r.uncInside = r.byGroup.inside.att[0];
    return r;
  }

  return { VERSION: 1, CONFIG: CONFIG, LEVELS: LEVELS, SCHEMES: SCHEMES, assess: assess, group: group, makeEdge: makeEdge, blockFactor: blockFactor, foulFactor: foulFactor,
    GROUPS: GROUPS, tally: tally, blankTally: blank, addTally: addTally, summary: summary };
});
