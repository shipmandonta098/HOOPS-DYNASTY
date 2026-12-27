/* ==========================================================================
   HOOPS DYNASTY — defensive actions (rules; engine version 24)
   Pure functions, no engine state, no DOM, no random numbers. The engine
   (defensePass() in scripts/game-engine.js) walks a possession's actions in
   order (the passes, drives, screens, isolations and post-ups the play-by-play
   shows), asks these rules for the odds, draws from its seeded main stream and
   applies the effects. Every defensive action is a decision with consequences:

     coverage()   how the defense plays a ball screen: fight over, go under, drop,
                  hedge or trap (a switch is decided first, scripts/matchups.js), by
                  the coach's scheme, the handler's shooting and threat, the
                  screener's defender's mobility and the shot clock
     navigate()   does the defender get through the screen (recover) or get beaten
     escape()     a trapped handler's pass out of the double-team: clean or messy
     duel()       on-ball defense on an isolation / drive: beaten, contained (or
                  pressured into giving it up), else nothing worth a word
     helpChance() / doubleChance()   help on a drive, a double-team in the post: by
                  the scheme, the duel, the scorer's threat tonight, the helper
     rotation()   after help, the next defender rotating / closing out in time
     denial() / backdoor()   off-ball: denying a pass, getting beaten backdoor
     getBack()    transition defense: getting back to stop the break
     stealKind()  what kind of steal it was (from the action the defense took it on)

   Effects are shifts of the shot-quality latent score (scripts/shot-quality.js;
   positive = tighter) for the player who ends up shooting, deflection-chance
   multipliers on the actions that follow, and bounds on the contest level
   (contained → not wide open; beaten → not heavily contested).

   Inputs are plain numbers (0–100 fatigue-adjusted ratings, inches, energy 0–100):
     def  { pd, id, speed, agility, strength, steal, blocks, aware, energy, pressure, gamble, helpBlock, height }
     off  { bh, speed, agility, strength, three, mid, lowPost, pass, iq, creation (0–1), energy, height }
   aware = (Defensive Consistency + Basketball IQ) / 2.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDDefense = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = {
    // ball-screen coverage weights by scheme (scripts/shot-quality.js SCHEMES keys)
    cover: {
      balanced:  { over: 3, under: 1.2, drop: 2.2, hedge: 1.5, trap: 0.9 },
      paint:     { over: 1.5, under: 2, drop: 4, hedge: 0.6, trap: 0.5 },
      perimeter: { over: 4, under: 0.5, drop: 1, hedge: 2.2, trap: 1.2 },
      help:      { over: 2.2, under: 0.8, drop: 1.2, hedge: 2.6, trap: 2.6 },
      home:      { over: 3.5, under: 0.8, drop: 2.4, hedge: 0.8, trap: 0.4 },
      switch:    { over: 3, under: 1, drop: 1, hedge: 1.5, trap: 0.8 }
    },
    // navigating a screen: base (logit) by coverage
    nav: { over: 0.45, under: 1.4, drop: 0.7, hedge: 0.55, chase: 0.35 },
    // latent shot-quality shifts for the handler's own shot (jumper / drive) and the screener's (roll), by result
    effect: {
      over:  { 1: { jump: 0.15, drive: 0.1, roll: 0 }, 0: { jump: -0.4, drive: -0.45, roll: 0 } },
      under: { 1: { jump: -0.25, drive: 0.3, roll: 0 }, 0: { jump: -0.6, drive: 0.1, roll: 0 } },
      drop:  { 1: { jump: -0.15, drive: 0.4, roll: 0.1 }, 0: { jump: -0.35, drive: -0.45, roll: -0.3 } },
      hedge: { 1: { jump: 0.3, drive: 0.2, roll: -0.1 }, 0: { jump: -0.1, drive: -0.2, roll: -0.55 } },
      chase: { 1: { jump: 0.3, drive: 0.15, roll: 0 }, 0: { jump: -0.55, drive: -0.35, roll: 0 } }
    },
    trap: { clean: { shooter: -0.55, roller: -0.3, defl: 1.4 }, messy: { shooter: -0.2, roller: -0.1, defl: 3 } },
    duel: { scale: 8, beat: 1.1, contain: 0.7, pressure: 0.4,
      effect: { beaten: -0.5, separation: -0.45, contain: 0.4, cutoff: 0.4, pressure: 0.4 }, pressureDefl: 1.6, pressureFrom: 58 },
    help: { base: { balanced: 0.4, paint: 0.55, perimeter: 0.3, help: 0.65, home: 0.2, switch: 0.35 },
      beaten: 1.6, contain: 0.45, min: 0.03, max: 0.92,
      onShot: 0.45, rimQ: 0.3, noHelp: -0.2, other: -0.1 },
    double: { base: { balanced: 0.16, paint: 0.28, perimeter: 0.1, help: 0.32, home: 0.06, switch: 0.1 },
      size: 1.5, min: 0.01, max: 0.7, onShot: 0.7 },
    rot: { base: 0.55, aware: 0.6, speed: 0.4, energy: 0.35, comm: 0.25, pass: 0.5, space: 0.3 },
    deny: { base: 0.035, scheme: { balanced: 1, paint: 0.75, perimeter: 1.3, help: 0.85, home: 1.4, switch: 1 },
      defl: 1.8, shift: 0.15, backdoor: 0.22, backdoorShift: -0.6 },
    back: { base: 0.1, speed: 0.6, aware: 0.4, energy: 0.35, steal: 0.6, pusher: 0.4, shift: { 1: 0.55, 0: -0.3 }, brk: { 1: 0.3, 0: 1.5 }, block: 3 },
    helpBlock: 2.5,              // the helper's weight in the block credit after coming over
    helpOrb: 1.12                // help left a man unboxed: the offensive-rebound chance on that shot
  };

  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : d === undefined ? 60 : d; }
  function sig(x) { return 1 / (1 + Math.exp(-x)); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lat(p) { return (n(p.speed) + n(p.agility)) / 2; }

  /**
   * Ball-screen coverage weights (switch excluded: decided first).
   * c: { scheme, three (handler's Three-Point), threat (≈1 = an ordinary option; usage and tonight's scoring),
   *      mobility (the screener's defender: (speed + agility) / 2), lateClock, canTrap (the handler gives it up next) }
   */
  function coverage(c) {
    var w = Object.assign({}, CONFIG.cover[c.scheme] || CONFIG.cover.balanced), th = n(c.three), mob = n(c.mobility);
    if (th < 58) { w.under *= 2.5; w.over *= 0.7; } else if (th >= 78) { w.under *= 0.25; w.over *= 1.3; w.hedge *= 1.3; }
    if (mob < 50) { w.drop *= 1.8; w.hedge *= 0.5; w.trap *= 0.5; } else if (mob > 70) { w.hedge *= 1.4; w.trap *= 1.3; }
    w.trap *= clamp(0.4 + n(c.threat, 1), 0.4, 2.5);
    if (c.lateClock) w.trap *= 0.3;
    if (!c.canTrap) w.trap = 0;
    return w;
  }

  /** Chance the defender gets through / stays attached on a screen. kind: over | under | drop | hedge | chase.
      def: the defender who plays it (the big's defender for drop / hedge), scr: the screener, h: the handler / cutter. */
  function navigate(kind, def, scr, h) {
    var a = (n(def.aware, 53) - 53) / 9, e = (n(def.energy, 85) - 85) / 15, x = CONFIG.nav[kind] == null ? 0.4 : CONFIG.nav[kind];
    if (kind === 'drop') x += 0.8 * (n(def.id) - 62) / 14 + 0.5 * (lat(def) - 58) / 14 + 0.3 * a + 0.3 * e - 0.5 * ((n(h.mid) + n(h.bh)) / 2 - 62) / 14;
    else if (kind === 'hedge') x += 0.8 * (lat(def) - 58) / 14 + 0.4 * a + 0.3 * e - 0.4 * (n(h.bh) - 62) / 14;
    else x += 0.9 * (n(def.pd) - 62) / 14 + 0.5 * (lat(def) - 62) / 14 + 0.25 * (n(def.strength) - 60) / 15 + 0.3 * a + 0.3 * e -
      0.35 * (n(scr.strength) - 62) / 14 - 0.45 * ((n(h.bh) + n(h.speed)) / 2 - 62) / 14;
    return sig(x);
  }

  /** A trapped handler passes out cleanly: Pass, IQ and height against the two trappers. */
  function escape(h, t1, t2) {
    var tr = ((n(t1.steal) + n(t1.pd)) / 2 + (n(t2.steal) + n(t2.pd)) / 2) / 2;
    return sig(0.3 + 0.9 * (n(h.pass) - 62) / 14 + 0.5 * (n(h.iq, 55) - 55) / 15 + 0.2 * (n(h.height, 77) - 77) / 3 - 0.6 * (tr - 62) / 14);
  }

  /** On-ball duel (isolation / drive): { beaten, contain } chances. */
  function duel(o, d) {
    var D = CONFIG.duel;
    var off = 0.3 * n(o.bh) + 0.3 * n(o.speed) + 0.15 * n(o.agility) + 0.1 * n(o.strength) + 0.15 * (40 + 40 * n(o.creation, 0.4));
    var def = 0.4 * n(d.pd) + 0.3 * lat(d) + 0.1 * n(d.strength) + 0.2 * (n(d.aware, 53) + 9);
    var x = (off - def) / D.scale;
    var b = sig(x - D.beat), c = sig(-x - D.contain + D.pressure * (n(d.pressure, 50) - 50) / 25);
    var s = b + c; if (s > 0.95) { b *= 0.95 / s; c *= 0.95 / s; }
    return { beaten: b, contain: c };
  }

  /** Help on a drive. c: { scheme, duel ('beaten' | 'contain' | null), threat, helper (def view) } */
  function helpChance(c) {
    var H = CONFIG.help, p = (H.base[c.scheme] == null ? H.base.balanced : H.base[c.scheme]);
    if (c.duel === 'beaten' || c.duel === 'separation') p *= H.beaten; else if (c.duel === 'contain' || c.duel === 'cutoff' || c.duel === 'pressure') p *= H.contain;
    p *= Math.pow(clamp(n(c.threat, 1), 0.4, 2.5), 0.6) * (0.7 + n(c.helper && c.helper.helpBlock, 50) / 170) * (0.85 + n(c.helper && c.helper.aware, 53) / 350);
    return clamp(p, H.min, H.max);
  }
  /** A double-team on a post-up. c: { scheme, post (the post player's (Low Post + Strength) / 2), size (a size mismatch), threat } */
  function doubleChance(c) {
    var X = CONFIG.double, p = (X.base[c.scheme] == null ? X.base.balanced : X.base[c.scheme]);
    p *= Math.exp(0.5 * (n(c.post) - 62) / 14) * (c.size ? X.size : 1) * Math.pow(clamp(n(c.threat, 1), 0.4, 2.5), 0.8);
    return clamp(p, X.min, X.max);
  }
  /** Rim helper weight (drive) / doubler weight (post: off the worst shooter). man: the offensive player the helper leaves. */
  function helperWeight(def, man, post) {
    if (post) return Math.pow(Math.max(5, 110 - n(man.three)), 2) * (n(def.steal) + n(def.pd)) / 120;
    return Math.pow((0.5 * n(def.id) + 0.3 * n(def.blocks) + 0.2 * n(def.helpBlock, 50)) / 60, 3) * (1.4 - n(man.three) / 100);
  }

  /** After help: the rotating defender closes out in time. r: rotator, u: { aware, energy, comm } of the five, o: { passing, spacing } */
  function rotation(r, u, o) {
    var R = CONFIG.rot;
    return sig(R.base + R.aware * (n(u.aware, 53) - 53) / 9 + R.speed * (lat(r) - 62) / 14 + R.energy * (n(u.energy, 85) - 85) / 15 +
      R.comm * (n(u.comm, 50) - 50) / 25 - R.pass * (n(o.passing, 1) - 1) / 0.25 - R.space * (n(o.spacing, 60) - 60) / 10);
  }

  /** Off-ball denial of a pass to the receiver this defender guards. */
  function denial(d, scheme) {
    var X = CONFIG.deny;
    return clamp(X.base * Math.exp(0.6 * ((n(d.pd) + n(d.steal)) / 2 - 62) / 14 + 0.4 * (n(d.gamble, 50) - 50) / 25 + 0.3 * (n(d.aware, 53) - 53) / 9) *
      (X.scheme[scheme] || 1), 0.01, 0.3);
  }
  /** A cut: the defender overplays and is beaten backdoor (gamblers more, aware defenders less). */
  function backdoor(d) {
    return clamp(CONFIG.deny.backdoor * Math.exp(0.5 * (n(d.gamble, 50) - 50) / 25 - 0.4 * (n(d.aware, 53) - 53) / 9), 0.03, 0.6);
  }

  /** Transition defense: the defense gets back. c: { speed (avg of its two fastest), aware, energy, steal (break off a steal), pusher (speed) } */
  function getBack(c) {
    var B = CONFIG.back;
    return sig(B.base + B.speed * (n(c.speed) - 62) / 14 + B.aware * (n(c.aware, 53) - 53) / 9 + B.energy * (n(c.energy, 85) - 85) / 15 -
      (c.steal ? B.steal : 0) - B.pusher * (n(c.pusher) - 62) / 14);
  }

  /** The kind of steal, from the action the defense took it on. act: deflections.js action key ('pass:entry', 'drive:', 'iso'…);
      strip: the thief is the ball handler's own man; trap: the pass out of a trap; scramble: won after a deflection. */
  function stealKind(act, o) {
    o = o || {};
    if (o.scramble) return 'loose';
    if (o.trap) return 'trap';
    var a = String(act || '');
    if (a === 'pass:entry') return 'entry';
    if (a === 'pass:lob') return 'lob';
    if (a === 'pass:outlet') return 'outlet';
    if (a === 'inbound') return 'inbound';
    if (/^pass:/.test(a)) return 'lane';
    if (/^drive:/.test(a)) return 'drive';
    if (a === 'post') return 'post';
    return o.strip ? 'strip' : 'pickpocket';
  }

  var KINDS = { cover: ['over', 'under', 'drop', 'hedge', 'trap', 'chase'], duel: ['beaten', 'separation', 'contain', 'cutoff', 'pressure'],
    help: ['help', 'double'], rot: ['closeout', 'rotate'], deny: ['deny', 'backdoor'], tdef: ['back', 'late'],
    steal: ['strip', 'pickpocket', 'lane', 'lob', 'entry', 'outlet', 'inbound', 'drive', 'post', 'trap', 'loose'] };

  return { VERSION: 1, CONFIG: CONFIG, KINDS: KINDS, coverage: coverage, navigate: navigate, escape: escape, duel: duel, helpChance: helpChance,
    doubleChance: doubleChance, helperWeight: helperWeight, rotation: rotation, denial: denial, backdoor: backdoor, getBack: getBack, stealKind: stealKind };
});
