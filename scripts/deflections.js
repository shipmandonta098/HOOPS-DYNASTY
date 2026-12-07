/* ==========================================================================
   HOOPS DYNASTY — deflections (rules; engine version 6+)
   Pure functions, no engine state: the game engine asks these at each pass,
   inbound and dribble move of a possession (the actions the play-by-play
   shows), BEFORE the possession's result is final:

     possession() / shoot()
       └─ narrate()            builds the possession's actions (inbound, passes,
            │                  drives, isos, post-ups…), then for each one:
            ├─ pickDefender()  who gets a hand in (matchup, help, passing lane)
            ├─ probability()   deflection odds for that action
            └─ deflection? ──▶ the clock goes back to that moment, the rest of
                               the possession never happens, and the engine
                               resolves pickOutcome():
                 'oob'       out of bounds: offense inbounds, shot clock unchanged
                 'scramble'  loose ball: hustle check (scrambleScore) decides
                 'steal'     clean steal: turnover + steal, transition check
                 'recover'   the pass still gets there: extra clock and a
                             slightly worse shot (the possession goes on)

   Every deflection credits the defender +1 DEFL; a steal and a turnover only
   when the defense ends up with the ball. All random draws come from the
   engine's seeded stream (the `rand` passed in).

   Inputs are plain numbers (0–100 ratings, inches, energy 0–100):
     defender  { steal, perimeterDefense, interiorDefense, height, gamble,
                 onBallPressure, helpBlock, energy }
     offense   { pass, ballHandling, iq, height, energy }   (passer / ball handler)
     scheme    { gamble, onBallPressure }                  (defense's 5-man average)
   Derived stand-ins (the game has no such ratings): length = height edge over
   the offensive player; "badges" = the defender's gamble / on-ball pressure /
   help tendencies; scheme aggression = the unit's gamble and pressure (there
   is no press setting); hustle = on-ball pressure, crash-the-glass and
   charge-taking tendencies.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDDeflections = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* --- TUNING ------------------------------------------------------------------
     Base odds per action for an average defender vs. an average ball handler.
     lane: which defense rating applies ('perimeter' | 'interior');
     skill: what protects the ball ('pass' | 'handle'); badge: which defender
     tendency acts like a badge. Target: ~12–18 deflections per team per game. */
  var ACTIONS = Object.freeze({
    'pass:pass':     { base: 0.050, lane: 'perimeter', skill: 'pass', badge: 'gamble', label: 'pass' },
    'pass:find':     { base: 0.050, lane: 'perimeter', skill: 'pass', badge: 'gamble', label: 'pass' },
    'pass:back':     { base: 0.035, lane: 'perimeter', skill: 'pass', badge: 'gamble', label: 'pass' },
    'pass:swing':    { base: 0.065, lane: 'perimeter', skill: 'pass', badge: 'gamble', label: 'skip pass' },      // cross-court
    'pass:kickout':  { base: 0.060, lane: 'perimeter', skill: 'pass', badge: 'gamble', label: 'kick-out' },       // out of traffic
    'pass:outlet':   { base: 0.030, lane: 'perimeter', skill: 'pass', badge: 'gamble', label: 'outlet' },
    'pass:ahead':    { base: 0.070, lane: 'perimeter', skill: 'pass', badge: 'gamble', label: 'pass ahead' },     // long, in the open floor
    'pass:entry':    { base: 0.085, lane: 'interior', skill: 'pass', badge: 'helpBlock', label: 'entry pass' },   // fronted posts, digging guards
    'pass:roll':     { base: 0.065, lane: 'interior', skill: 'pass', badge: 'helpBlock', label: 'pocket pass' },
    'pass:cut':      { base: 0.065, lane: 'interior', skill: 'pass', badge: 'helpBlock', label: 'pass to the cutter' },
    'pass:lob':      { base: 0.080, lane: 'interior', skill: 'pass', badge: 'helpBlock', label: 'lob' },
    'inbound':       { base: 0.020, lane: 'perimeter', skill: 'pass', badge: 'gamble', label: 'inbound pass' },
    'drive:':        { base: 0.045, lane: 'interior', skill: 'handle', badge: 'onBallPressure', label: 'drive' },
    'drive:baseline':{ base: 0.040, lane: 'interior', skill: 'handle', badge: 'onBallPressure', label: 'baseline drive' },
    'drive:transition': { base: 0.025, lane: 'perimeter', skill: 'handle', badge: 'onBallPressure', label: 'drive' },
    'iso':           { base: 0.035, lane: 'perimeter', skill: 'handle', badge: 'onBallPressure', label: 'dribble' },
    'post':          { base: 0.040, lane: 'interior', skill: 'handle', badge: 'helpBlock', label: 'post-up' },
    'adv:walk':      { base: 0.006, lane: 'perimeter', skill: 'handle', badge: 'onBallPressure', label: 'dribble' },
    'adv:up':        { base: 0.006, lane: 'perimeter', skill: 'handle', badge: 'onBallPressure', label: 'dribble' },
    'adv:settle':    { base: 0.010, lane: 'perimeter', skill: 'handle', badge: 'onBallPressure', label: 'dribble' },
    'adv:push':      { base: 0.018, lane: 'perimeter', skill: 'handle', badge: 'onBallPressure', label: 'dribble' }
  });

  var CONFIG = Object.freeze({
    // Defender score (0–100 scale): how each rating counts
    DEF_W: { steal: 0.45, lane: 0.25, length: 0.15, badge: 0.15 },
    LENGTH_PER_INCH: 4,                 // each inch taller than the ball handler/receiver: +4 length
    // Offense score: protecting the ball
    OFF_W: { skill: 0.6, iq: 0.4 },
    DOUBLING: 25,                       // every 25 points of defender-over-offense edge doubles the odds
    SCHEME: [0.8, 0.4],                 // unit gamble/pressure 0 → ×0.8, 50 → ×1.0, 100 → ×1.2
    TIRED_FROM: 75,                     // energy below this: tired ball handlers cough it up more…
    TIRED_OFF: 1 / 100, TIRED_DEF: 1 / 150,   // …and tired defenders get fewer hands on it
    MIN: 0.001, MAX: 0.25,
    // Defender who gets the hand on it: [matchup of the receiver / ball handler, matchup of the passer, help]
    PICK: { receiver: 3, passer: 1.5, help: 1 },
    // What happens after the deflection (weights)
    OUTCOMES: { oob: 45, scramble: 30, steal: 20, recover: 5 },
    // Loose-ball scramble: hustle, speed, rebounding, height
    HUSTLE_W: { hustle: 0.4, speed: 0.3, rebound: 0.15, height: 0.15 },
    SCRAMBLE_POW: 2,                    // sharper than linear: the better hustler usually wins
    SECOND_MAN: 0.3,                    // the second player nearby counts 30%
    // A clean steal (or a defensive recovery) starts a break this often, by the thief's speed
    TRANSITION: { steal: [0.45, 0.25], scramble: [0.25, 0.2] },
    // The offense recovers: a bobbled catch
    RECOVER: { seconds: [1, 2], shotPenalty: 0.04 }
  });

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function n(v, d) { return typeof v === 'number' && isFinite(v) ? v : (d === undefined ? 50 : d); }

  /** The rules for a play-by-play action ({ t, k }) — null when it can't be deflected (screens…). */
  function action(e) {
    if (e.t === 'inbound') return ACTIONS.inbound;
    if (e.t === 'iso' || e.t === 'post') return ACTIONS[e.t];
    return ACTIONS[e.t + ':' + (e.k || '')] || null;
  }

  /** Deflection probability for one action. */
  function probability(rule, def, off, scheme) {
    var W = CONFIG.DEF_W, O = CONFIG.OFF_W;
    var length = clamp(50 + (n(def.height, 0) && n(off.height, 0) ? (def.height - off.height) * CONFIG.LENGTH_PER_INCH : 0), 0, 100);
    var D = W.steal * n(def.steal)                                                         // active hands
      + W.lane * n(rule.lane === 'interior' ? def.interiorDefense : def.perimeterDefense)  // position and footwork
      + W.length * length                                                                  // length to reach it
      + W.badge * n(def[rule.badge]);                                                      // gambler / pressure / help instincts
    var Off = O.skill * n(rule.skill === 'pass' ? off.pass : off.ballHandling)             // accuracy / handle
      + O.iq * n(off.iq);                                                                  // reads the defense
    var p = rule.base * Math.pow(2, (D - Off) / CONFIG.DOUBLING);
    var agg = (n(scheme && scheme.gamble) + n(scheme && scheme.onBallPressure)) / 2;
    p *= CONFIG.SCHEME[0] + CONFIG.SCHEME[1] * agg / 100;                                  // an aggressive unit jumps more lanes
    p *= 1 + Math.max(0, CONFIG.TIRED_FROM - n(off.energy, 100)) * CONFIG.TIRED_OFF;      // tired legs, loose handle
    p *= 1 - Math.max(0, CONFIG.TIRED_FROM - n(def.energy, 100)) * CONFIG.TIRED_DEF;      // tired defender, slower hands
    return clamp(p, CONFIG.MIN, CONFIG.MAX);
  }

  /** Weight of a defender being the one who gets a hand on it. role: 'receiver' | 'passer' | 'help' */
  function defenderWeight(def, role, rule) {
    return CONFIG.PICK[role] * Math.pow(n(def.steal) / 50, 2) * (0.5 + n(def[rule.badge]) / 100);
  }

  function pickOutcome(rand) {
    var o = CONFIG.OUTCOMES, keys = Object.keys(o), tot = keys.reduce(function (s, k) { return s + o[k]; }, 0), r = rand() * tot;
    for (var i = 0; i < keys.length; i++) { r -= o[keys[i]]; if (r < 0) return keys[i]; }
    return keys[keys.length - 1];
  }

  /** Loose-ball score. p: { onBallPressure, crashGlass, chargeDraw, speed, rebound, height } */
  function scrambleScore(p) {
    var W = CONFIG.HUSTLE_W, hustle = (n(p.onBallPressure) + n(p.crashGlass) + n(p.chargeDraw)) / 3;
    var h = clamp(50 + (n(p.height, 79) - 79) * 4, 0, 100);
    return Math.max(1, W.hustle * hustle + W.speed * n(p.speed) + W.rebound * n(p.rebound) + W.height * h);
  }
  /** Chance the defense wins the scramble: best player + a share of the second one nearby. */
  function scrambleDefense(offScores, defScores) {
    function side(s) { s = s.slice().sort(function (a, b) { return b - a; }); return s[0] + CONFIG.SECOND_MAN * (s[1] || 0); }
    var o = Math.pow(side(offScores), CONFIG.SCRAMBLE_POW), d = Math.pow(side(defScores), CONFIG.SCRAMBLE_POW);
    return d / (o + d);
  }

  function transitionChance(kind, speed) {
    var T = CONFIG.TRANSITION[kind] || CONFIG.TRANSITION.steal;
    return T[0] + T[1] * n(speed) / 100;
  }

  return { ACTIONS: ACTIONS, CONFIG: CONFIG, action: action, probability: probability, defenderWeight: defenderWeight,
    pickOutcome: pickOutcome, scrambleScore: scrambleScore, scrambleDefense: scrambleDefense, transitionChance: transitionChance };
});
