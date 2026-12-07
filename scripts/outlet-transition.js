/* ==========================================================================
   HOOPS DYNASTY — outlet pass & transition logic (after a defensive rebound)
   STANDALONE: not loaded by index.html and not called by the game engine.
   A self-contained model of the first pass out of a defensive rebound:

     resolveOutletPass(rebounder, offense, defense, opts) -> result

   Step A  pass intent      SAFE release / HIT-AHEAD advance / HOME-RUN outlet
   Step B  pass outcome     success, or a turnover (steal or out of bounds)
   Step C  result + text    outcome, new ball handler, shot clock, next state,
                            play-by-play line

   INPUTS (attributes 0–100; a missing value counts as 50)
     rebounder  { name, position, passing, vision, basketball_iq, outlet_tendency }
     offense    { players: [5 × { name, position, speed, hands, passing? }],
                  pace (1–100), score_differential (+ = rebounding team leads),
                  time_remaining (seconds left in the game) }
                  — the rebounder must be one of offense.players
     defense    { players: [5 × { name, position, steal, speed }],
                  offensive_rebound_crash (0–5 players sent to the glass),
                  transition_defense_focus (1–100) }
     opts       { rand: () => [0, 1)   (default Math.random; pass a seeded one
                                        for reproducible games) }

   RESULT
     { outcome_type: 'SAFE' | 'HIT_AHEAD' | 'HOME_RUN' | 'TURNOVER',
       pass_intent:  'SAFE' | 'HIT_AHEAD' | 'HOME_RUN'     (what was attempted)
       ball_handler: the player who caught it, the defender who stole it, or
                     null when it went out of bounds
       shot_clock_remaining, next_state: 'HALF_COURT' | 'SEMI_TRANSITION' |
                     'FAST_BREAK_SHOT' | 'CHANGE_POSSESSION',
       play_by_play_text,
       turnover_kind:   null | 'steal' | 'out of bounds',
       efficiency_boost: null | { multiplier, seconds }    (SEMI_TRANSITION)
       fast_break_shot:  null | { shooter, shot_type, make_probability }
       weights: { SAFE, HIT_AHEAD, HOME_RUN }              (for tuning) }

   Matchups: each offensive player is guarded by the defender at the same
   position (or, failing that, at the same list index).

   Run `node scripts/outlet-transition.js` for the mock test at the bottom.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDOutletTransition = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* --- TUNING: every number the logic uses ---------------------------------- */

  var SHOT_CLOCK = 24;
  var LATE_GAME_SECONDS = 120;          // "late": the last two minutes

  // Step A — intent weights (relative; chosen in proportion)
  var SAFE = {
    BASE: 4.0,                          // the default: most outlets are the safe one
    LATE_LEAD_MULT: 3.0,                // protecting a late lead: just get it to the PG
    PACE_SPAN: 0.8,                     // pace 1 → ×1.8 … pace 100 → ×0.2
    IQ_OVER_PASS_MULT: 1.8,             // a smart rebounder who knows he can't pass long
    IQ_OVER_PASS_IQ: 70, IQ_OVER_PASS_PASSING: 55,
    TDF_SPAN: 0.8                       // transition defense focus 100 → ×1.8
  };
  var HIT = {
    BASE: 0.8,
    PACE_MIN: 0.4, PACE_SPAN: 1.2,      // pace 1 → ×0.41, 50 → ×1.0, 100 → ×1.6
    EDGE_PER: 25,                       // +1× per 25 points of speed over the matchup
    NO_EDGE_MULT: 0.25,                 // no wing beats his man: rarely tried
    VISION_REF: 60, VISION_POW: 1.5     // (vision / 60)^1.5: 40 → ×0.54, 80 → ×1.54
  };
  var HOME = {
    BASE: 0.15,                         // rare: a few per game at most
    EDGE_PER: 10,                       // +1× per 10 points the runner is ahead of the defense
    MIN_PASSING: 60,                    // needs this much passing to try it…
    RECKLESS_IQ: 30,                    // …unless his IQ is this low (he tries anyway)
    TDF_SPEED: 15,                      // transition focus 100 = the back defense plays 15 speed faster
    CRASH_EDGE: 2,                      // each crashing defender adds 2 to the runner's edge
    OPEN_FLOOR_EDGE: 25                 // nobody back at all
  };
  var TENDENCY_MIN = 0.5, TENDENCY_SPAN = 1.0;   // outlet_tendency 0 → ×0.5 … 100 → ×1.5 (hit-ahead and home run)

  // Step B — success probabilities
  var OUTCOME = {
    SAFE_SUCCESS: 0.99,
    HIT: { BASE: 0.90, PASSING: 0.0025, HANDS: 0.002, STEAL: 0.003, MIN: 0.65, MAX: 0.98 },
    HOME: { BASE: 0.60, PASSING: 0.01, PASSING_REF: 60, HANDS: 0.003, CRASH: 0.03, STEAL: 0.004, TDF: 0.003, MIN: 0.15, MAX: 0.92 },
    STEAL_SHARE_BASE: 0.5               // failed pass: stolen (vs. out of bounds), ± the defender's steal rating
  };
  // Shot clock left once the ball is caught (seconds used by the pass and advance)
  var CLOCK_USED = { SAFE: [2, 4], HIT_AHEAD: [1.5, 2.5], HOME_RUN: [1, 2] };
  var SEMI_BOOST = { multiplier: 1.06, seconds: 5 };
  var FAST_BREAK = { DUNK_SHARE: { C: 0.6, PF: 0.6, SF: 0.45, SG: 0.3, PG: 0.25 }, MAKE: { dunk: 0.92, layup: 0.78 } };

  /* --- helpers --------------------------------------------------------------- */

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function n(v) { return typeof v === 'number' && isFinite(v) ? v : 50; }
  function between(rand, a, b) { return a + rand() * (b - a); }
  function pick(list, rand) { return list[Math.floor(rand() * list.length)]; }
  function round1(v) { return Math.round(v * 10) / 10; }
  function isGuard(p) { return p.position === 'PG' || p.position === 'SG'; }
  function isWing(p) { return p.position === 'SG' || p.position === 'SF'; }
  function matchup(offense, defense, p) {
    var byPos = defense.players.filter(function (d) { return d.position === p.position; })[0];
    return byPos || defense.players[offense.players.indexOf(p)] || defense.players[0];
  }

  /* --- Step A: pass intent ---------------------------------------------------- */

  function intent(reb, offense, defense) {
    var mates = offense.players.filter(function (p) { return p !== reb; });
    var pace = clamp(n(offense.pace), 1, 100), tdf = clamp(n(defense.transition_defense_focus), 1, 100);
    var crash = clamp(Math.round(n(defense.offensive_rebound_crash === undefined ? 1 : defense.offensive_rebound_crash)), 0, 5);
    var tend = TENDENCY_MIN + TENDENCY_SPAN * n(reb.outlet_tendency) / 100;
    var iq = n(reb.basketball_iq), passing = n(reb.passing);

    // 1) SAFE: the point guard in the backcourt (the rebounder keeps it if he IS the PG)
    var safeTarget = reb.position === 'PG' ? reb
      : mates.filter(function (p) { return p.position === 'PG'; })[0] || mates.filter(isGuard)[0] || mates[0];
    var safe = SAFE.BASE
      * (offense.score_differential > 0 && n(offense.time_remaining) <= LATE_GAME_SECONDS ? SAFE.LATE_LEAD_MULT : 1)  // protect the lead
      * (1 + SAFE.PACE_SPAN * (50 - pace) / 50)                                                                      // slow teams walk it up
      * (iq >= SAFE.IQ_OVER_PASS_IQ && passing < SAFE.IQ_OVER_PASS_PASSING ? SAFE.IQ_OVER_PASS_MULT : 1)             // knows his limits
      * (1 + SAFE.TDF_SPAN * tdf / 100);                                                                               // defense already back

    // 2) HIT-AHEAD: the wing who beats his man up the floor by the most
    var wings = mates.filter(isWing), hitTarget = null, edge = -Infinity;
    wings.forEach(function (w) { var e = n(w.speed) - n(matchup(offense, defense, w).speed); if (e > edge) { edge = e; hitTarget = w; } });
    var hit = hitTarget ? HIT.BASE
      * (HIT.PACE_MIN + HIT.PACE_SPAN * pace / 100)                                  // fast offenses look ahead
      * (edge > 0 ? 1 + edge / HIT.EDGE_PER : HIT.NO_EDGE_MULT)                      // a wing outrunning his man
      * Math.pow(n(reb.vision) / HIT.VISION_REF, HIT.VISION_POW)                     // the rebounder has to see it
      * tend : 0;

    // 3) HOME RUN: a leak-out runner past every defender who stayed back.
    //    Crashing defenders are out of the play (the slowest crash first);
    //    a transition-minded defense gets back as if it were faster.
    var back = defense.players.slice().sort(function (a, b) { return n(b.speed) - n(a.speed); }).slice(0, 5 - crash);
    var backSpeed = back.length ? n(back[0].speed) + HOME.TDF_SPEED * tdf / 100 : null;
    var homeTarget = null, lead = -Infinity;
    mates.forEach(function (p) {
      var e = backSpeed === null ? HOME.OPEN_FLOOR_EDGE : n(p.speed) - backSpeed + HOME.CRASH_EDGE * crash;
      if (e > lead) { lead = e; homeTarget = p; }
    });
    var canThrow = passing >= HOME.MIN_PASSING || iq <= HOME.RECKLESS_IQ;          // reckless: low IQ throws it anyway
    var home = homeTarget && lead > 0 && canThrow ? HOME.BASE
      * (1 + lead / HOME.EDGE_PER)                                                   // how far ahead the runner is
      * (HIT.PACE_MIN + HIT.PACE_SPAN * pace / 100)
      * tend : 0;

    return {
      weights: { SAFE: safe, HIT_AHEAD: hit, HOME_RUN: home },
      targets: { SAFE: safeTarget, HIT_AHEAD: hitTarget, HOME_RUN: homeTarget },
      back: back, crash: crash, tdf: tdf, reckless: home > 0 && passing < HOME.MIN_PASSING
    };
  }

  /* --- Step B: pass outcome ----------------------------------------------------- */

  function outcome(choice, A, reb, offense, defense, rand) {
    var target = A.targets[choice], O = OUTCOME, passing = n(reb.passing);
    var stealer, p;
    if (choice === 'SAFE') {
      if (target === reb) return { ok: true };                                       // he brings it up himself
      stealer = matchup(offense, defense, target);
      p = O.SAFE_SUCCESS;
    } else if (choice === 'HIT_AHEAD') {
      stealer = matchup(offense, defense, target);
      p = clamp(O.HIT.BASE
        + O.HIT.PASSING * (passing - 50)                                             // a better passer threads it
        + O.HIT.HANDS * (n(target.hands) - 50)                                       // sure hands catch it on the run
        - O.HIT.STEAL * (n(stealer.steal) - 50), O.HIT.MIN, O.HIT.MAX);              // a ball-hawk jumps the lane
    } else {
      stealer = A.back[0] || null;                                                   // the deepest defender back
      p = clamp(O.HOME.BASE
        + O.HOME.PASSING * (passing - O.HOME.PASSING_REF)
        + O.HOME.HANDS * (n(target.hands) - 50)
        + O.HOME.CRASH * A.crash                                                     // fewer defenders back to deflect it
        - O.HOME.STEAL * (stealer ? n(stealer.steal) - 50 : -50)
        - O.HOME.TDF * (A.tdf - 50), O.HOME.MIN, O.HOME.MAX);                        // a set back line reads it
    }
    if (rand() < p) return { ok: true, p: p };
    // failed: picked off (more likely against a good thief) or thrown away
    var stolen = stealer && rand() < clamp(O.STEAL_SHARE_BASE + (n(stealer.steal) - 50) / 100, 0.2, 0.85);
    return { ok: false, p: p, kind: stolen ? 'steal' : 'out of bounds', stealer: stolen ? stealer : null };
  }

  /* --- Step C: play-by-play ---------------------------------------------------- */

  var TEXT = {
    SAFE: ['{r} hands it off to {t} to bring it up.', '{r} finds {t} in the backcourt to start the offense.', '{r} makes the safe outlet to {t}.'],
    SAFE_SELF: ['{r} grabs it and brings it up the floor.', '{r} secures the board and walks it up.'],
    SAFE_LATE: ['{r} gets it to {t}, and they’ll take their time.', '{r} outlets to {t}, who slows it down to protect the lead.'],
    HIT_AHEAD: ['{r} hits {t} ahead near half court — they’re running.', 'Quick outlet from {r}: {t} has a step on the defense.', '{r} looks ahead and finds {t} streaking up the wing.'],
    HOME_RUN: ['{r} airs it out — a touchdown pass to {t} for the easy two!', 'Full-court heave from {r}, right on the money to {t} behind the defense!', '{r} launches it the length of the floor; {t} is all alone.'],
    HOME_RUN_RECKLESS: ['{r} just throws it deep for {t} — and somehow it gets there!'],
    STEAL: { SAFE: ['{d} jumps the lazy outlet from {r} — stolen!'],
      HIT_AHEAD: ['{r} tries to hit {t} ahead, but {d} reads it and picks it off.', '{d} steps in front of {r}’s outlet for {t}. Steal!'],
      HOME_RUN: ['{r} goes long for {t}, but {d} was waiting back there. Intercepted!', '{d} picks off {r}’s home-run pass intended for {t}.'] },
    OUT: { SAFE: ['{r}’s outlet sails past {t} and out of bounds.'],
      HIT_AHEAD: ['{r}’s outlet for {t} is a step too far — out of bounds.', '{t} can’t handle {r}’s hit-ahead pass; it skips out of bounds.'],
      HOME_RUN: ['{r}’s home-run heave sails over {t}’s head and out of bounds.', '{r} launches it for {t}, but it lands in the second row. Turnover.'] }
  };
  function say(list, rand, r, t, d) {
    return pick(list, rand).replace(/\{r\}/g, r && r.name).replace(/\{t\}/g, t && t.name).replace(/\{d\}/g, d && d.name);
  }

  /* --- the function -------------------------------------------------------- */

  function resolveOutletPass(rebounder, offense, defense, opts) {
    var rand = (opts && opts.rand) || Math.random;
    if (offense.players.indexOf(rebounder) === -1) throw new Error('the rebounder must be one of offense.players');

    // Step A: choose the outlet, in proportion to the weights
    var A = intent(rebounder, offense, defense), W = A.weights;
    var total = W.SAFE + W.HIT_AHEAD + W.HOME_RUN, r = rand() * total;
    var choice = r < W.SAFE ? 'SAFE' : r < W.SAFE + W.HIT_AHEAD ? 'HIT_AHEAD' : 'HOME_RUN';
    var target = A.targets[choice];

    // Step B: does it get there?
    var B = outcome(choice, A, rebounder, offense, defense, rand);
    var res = { outcome_type: null, pass_intent: choice, ball_handler: null, shot_clock_remaining: null, next_state: null,
      play_by_play_text: '', turnover_kind: null, efficiency_boost: null, fast_break_shot: null, weights: W };

    if (!B.ok) {
      res.outcome_type = 'TURNOVER';
      res.turnover_kind = B.kind;
      res.ball_handler = B.stealer;                       // null when it went out of bounds
      res.shot_clock_remaining = SHOT_CLOCK;              // a new possession for the other team
      res.next_state = 'CHANGE_POSSESSION';
      res.play_by_play_text = say((B.kind === 'steal' ? TEXT.STEAL : TEXT.OUT)[choice], rand, rebounder, target, B.stealer);
      return res;
    }

    // Step C: success — the catch, the clock and what comes next
    res.outcome_type = choice;
    res.ball_handler = target;
    res.shot_clock_remaining = round1(SHOT_CLOCK - between(rand, CLOCK_USED[choice][0], CLOCK_USED[choice][1]));
    if (choice === 'SAFE') {
      res.next_state = 'HALF_COURT';
      var late = offense.score_differential > 0 && n(offense.time_remaining) <= LATE_GAME_SECONDS;
      res.play_by_play_text = say(target === rebounder ? TEXT.SAFE_SELF : late ? TEXT.SAFE_LATE : TEXT.SAFE, rand, rebounder, target);
    } else if (choice === 'HIT_AHEAD') {
      res.next_state = 'SEMI_TRANSITION';
      res.efficiency_boost = { multiplier: SEMI_BOOST.multiplier, seconds: SEMI_BOOST.seconds };
      res.play_by_play_text = say(TEXT.HIT_AHEAD, rand, rebounder, target);
    } else {
      res.next_state = 'FAST_BREAK_SHOT';
      var dunk = rand() < (FAST_BREAK.DUNK_SHARE[target.position] || 0.4);
      res.fast_break_shot = { shooter: target, shot_type: dunk ? 'dunk' : 'layup', make_probability: FAST_BREAK.MAKE[dunk ? 'dunk' : 'layup'] };
      res.play_by_play_text = say(A.reckless ? TEXT.HOME_RUN_RECKLESS : TEXT.HOME_RUN, rand, rebounder, target);
    }
    return res;
  }

  return {
    resolveOutletPass: resolveOutletPass,
    // exposed for tuning and tests
    intent: intent,
    CONFIG: { SHOT_CLOCK: SHOT_CLOCK, LATE_GAME_SECONDS: LATE_GAME_SECONDS, SAFE: SAFE, HIT: HIT, HOME: HOME, OUTCOME: OUTCOME, CLOCK_USED: CLOCK_USED, SEMI_BOOST: SEMI_BOOST, FAST_BREAK: FAST_BREAK }
  };
});

/* --- MOCK TEST: `node scripts/outlet-transition.js` ------------------------------ */
if (typeof module === 'object' && typeof require === 'function' && require.main === module) (function () {
  'use strict';
  var OT = module.exports;
  function seeded(s) { return function () { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function P(name, position, o) { return Object.assign({ name: name, position: position }, o); }

  function teams() {
    var offense = { pace: 70, score_differential: -4, time_remaining: 900, players: [
      P('Marcus Hale', 'PG', { speed: 82, hands: 75, passing: 80 }),
      P('Devin Ortiz', 'SG', { speed: 88, hands: 70 }),
      P('Luka Brandt', 'SF', { speed: 76, hands: 72 }),
      P('Theo Mensah', 'PF', { speed: 60, hands: 64 }),
      P('Andre Kowalski', 'C', { speed: 48, hands: 66, passing: 72, vision: 74, basketball_iq: 70, outlet_tendency: 65 })
    ] };
    var defense = { offensive_rebound_crash: 2, transition_defense_focus: 50, players: [
      P('Rico Vance', 'PG', { steal: 70, speed: 80 }),
      P('Sam Okafor', 'SG', { steal: 60, speed: 74 }),
      P('Jalen Price', 'SF', { steal: 55, speed: 72 }),
      P('Owen Reyes', 'PF', { steal: 45, speed: 58 }),
      P('Victor Lindqvist', 'C', { steal: 40, speed: 45 })
    ] };
    return { offense: offense, defense: defense, reb: offense.players[4] };
  }
  var scenarios = [
    ['Neutral: skilled passing center, fast team, average defense', function () {}],
    ['Protecting a late lead, slow pace, defense sprints back', function (x) { x.offense.score_differential = 3; x.offense.time_remaining = 45; x.offense.pace = 25; x.defense.transition_defense_focus = 90; x.defense.offensive_rebound_crash = 0; }],
    ['Reckless low-IQ center vs. a defense crashing 4 to the glass', function (x) { Object.assign(x.reb, { passing: 35, vision: 40, basketball_iq: 22, outlet_tendency: 90 }); x.defense.offensive_rebound_crash = 4; x.defense.transition_defense_focus = 20; }],
    ['Smart but poor-passing center, ball-hawking defense', function (x) { Object.assign(x.reb, { passing: 40, vision: 50, basketball_iq: 85, outlet_tendency: 30 }); x.defense.players.forEach(function (d) { d.steal += 25; }); }]
  ];

  var fails = 0;
  function check(c, m) { if (!c) { fails++; console.log('  FAIL ' + m); } }
  scenarios.forEach(function (sc, k) {
    var x = teams(); sc[1](x);
    console.log('\n== ' + sc[0]);
    var rand = seeded(1000 + k);
    for (var i = 0; i < 4; i++) {
      var res = OT.resolveOutletPass(x.reb, x.offense, x.defense, { rand: rand });
      console.log('  ' + res.outcome_type.padEnd(9) + ' → ' + res.next_state.padEnd(17) + ' shot clock ' + String(res.shot_clock_remaining).padStart(4) + '  | ' + res.play_by_play_text);
      check(['SAFE', 'HIT_AHEAD', 'HOME_RUN', 'TURNOVER'].indexOf(res.outcome_type) !== -1, 'outcome_type');
      check(res.outcome_type === 'TURNOVER' ? res.next_state === 'CHANGE_POSSESSION' && (res.ball_handler === null || x.defense.players.indexOf(res.ball_handler) !== -1)
        : x.offense.players.indexOf(res.ball_handler) !== -1, 'ball handler is on the right team');
      check(res.outcome_type !== 'SAFE' || (res.shot_clock_remaining >= 20 && res.shot_clock_remaining <= 22), 'safe release leaves 20–22 on the shot clock');
      check(/\S/.test(res.play_by_play_text) && !/\{|undefined/.test(res.play_by_play_text), 'play-by-play text is filled in');
    }
    // distribution over many outlets
    var N = 20000, tally = { SAFE: 0, HIT_AHEAD: 0, HOME_RUN: 0 }, tov = { SAFE: 0, HIT_AHEAD: 0, HOME_RUN: 0 }, r2 = seeded(77 + k);
    for (var j = 0; j < N; j++) { var o = OT.resolveOutletPass(x.reb, x.offense, x.defense, { rand: r2 }); tally[o.pass_intent]++; if (o.outcome_type === 'TURNOVER') tov[o.pass_intent]++; }
    console.log('  over ' + N + ' outlets: ' + Object.keys(tally).map(function (q) {
      return q + ' ' + (tally[q] / N * 100).toFixed(1) + '% (turnovers ' + (tally[q] ? (tov[q] / tally[q] * 100).toFixed(1) : '0.0') + '%)';
    }).join(' · '));
    if (k === 0) check(tally.SAFE > tally.HIT_AHEAD && tally.HOME_RUN / N < 0.1, 'neutral: the safe outlet is the most common, home runs are rare');
    if (k === 1) check(tally.SAFE / N > 0.85, 'a late lead with a slow pace is almost all safe outlets');
    if (k === 2) check(tally.HOME_RUN > 0 && tov.HOME_RUN / tally.HOME_RUN > 0.4, 'the reckless center throws home-run passes and turns many over');
    if (k === 3) check(tally.HOME_RUN === 0, 'a smart, poor passer never tries the home run');
  });
  console.log(fails ? '\n' + fails + ' CHECK(S) FAILED' : '\nAll mock checks passed');
  process.exitCode = fails ? 1 : 0;
})();
