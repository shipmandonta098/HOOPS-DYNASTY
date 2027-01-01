/* ==========================================================================
   HOOPS DYNASTY — the end-of-period clock: the 2-for-1 (engine version 27)
   Pure functions with no engine state, no DOM and no storage. The game engine
   (scripts/game-engine.js, possession()) asks them at the start of a possession
   in the last ~40 seconds of any period and carries out the answer itself:
   clock, events, the shot.

   The last ~40 seconds are a three-possession clock budget:

     1. hunt()   the team with the ball shoots early enough that the opponent's
                 24-second shot clock can't run out the period: release with 28–31 s
                 left (the shot's flight and the rebound or inbound take another
                 1–2 s), so they get it back with a few seconds left.
                 Eligible: 28–40 s left, a shot clock of 20+, and not protecting a
                 4+ point lead in the 4th or overtime (burning clock beats adding
                 possessions). A trip needs time to get into a shot (bring()): a
                 team that can't release by 27 s doesn't try.
                 deny(): the defense traps the ball or takes away the early pull-up.
                 If that pushes the release under 27 s the 2-for-1 is off and it's
                 an ordinary half-court possession (never a forced, rushed shot
                 after the window closes). The early shot is a quick pull-up three
                 or an early drive (PLAY), a little worse than a set look (PENALTY)
                 in exchange for the extra possession at the end.
     2. milk()   the opponent gets it back with 24.5–29.5 s left (the game clock
                 at most 5.5 s over the shot clock): hold it until 1.0–2.5 s remain
                 on the shot clock, so the last trip is a rushed one. Not when
                 trailing by 4+ in the 4th or overtime (they need possessions), and
                 not on a real fast break (take the layup). An offensive rebound
                 resets the shot clock to 14, over the time left: the offense then
                 holds for the last shot itself — the 2-for-1's last trip is gone
                 (the engine's ordinary rebounding decides that, no rule here).
     3. last()   the final trip, under 5.5 s with the shot clock off:
                   3.5–5.5 s, inbounded in the backcourt: a fast dribble across
                     half court into a pull-up jumper
                   1.0–3.4 s, inbounded in the frontcourt (a timeout advanced it, or
                     an offensive rebound / side out there): a sideline
                     catch-and-shoot action; from the backcourt under 2.5 s it's the
                     heave, 2.5–3.4 s still the pull-up
                   0.3–0.9 s, frontcourt: catch-and-shoot only, no dribble; from the
                     backcourt a catch-and-heave
                   under 0.3 s, frontcourt: a tip-in or a lob redirect only (the Trent
                     Tucker rule: under 0.3 s a player can't catch and shoot); from the
                     backcourt there's no legal shot — the period ends
                 -> 'pullup' | 'catch' | 'tip' | 'heave' | 'expire' | null (an
                    ordinary hold for the last shot)

   NBA clock rules behind the numbers: the game clock runs while the ball is in the
   air; it stops after a made basket in the last minute of quarters 1–3 and the last
   two of the 4th and overtime (FLIGHT: the engine now runs the ball's flight on a
   make in the last 40 s too, as it always did on a miss).

   Every random draw goes through the `rand` the engine passes in (the game's own
   seeded stream), so games stay deterministic and resumable.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDTwoForOne = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = Object.freeze({
    hunt: {
      from: 40, to: 28,                 // game clock at the start of the trip
      minShotClock: 20,
      protectLead: 4,                   // 4th / overtime: up 4+ burns clock instead
      release: [28, 31],                // aim to let it go with this much left
      floor: 27,                        // under this the opponent's shot clock eats the period
      bring: { transition: 1.5, live: 2.5, front: 1.5, dead: 4 },   // seconds a trip needs to get to a shot
      base: 0.8, clutch: 0.15,          // chance the coach hunts it: base + clutch × (coach clutch − 50) / 50
      deny: { base: 0.12, pressure: 0.004, handle: 0.004, min: 0.03, max: 0.35, delay: [2, 5] }
    },
    milk: { over: 5.5, leave: [1.0, 2.5], base: 0.85, clutch: 0.1, needFrom: 4 },
    last: { max: 5.5, pullup: 3.5, heave: 2.5, catch: 1.0, tucker: 0.3 },
    FLIGHT: { under: 40, range: [0.6, 1.6] }
  });
  // the early shot: play weights like early offense, leaning harder on the pull-up three and the drive
  var PLAY = Object.freeze({ three: 1.3, rim: 1.25, post: 0.4, mid: 0.75 });
  // make-chance penalties: the 2-for-1's early shot; the last trip's rushed looks
  var PENALTY = Object.freeze({ hunt: 0.015, pullup: 0.04, catch: 0.03, tip: 0.3 });

  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function n(x, d) { return typeof x === 'number' && isFinite(x) ? x : d; }
  function between(rand, a, b) { return a + (b - a) * rand(); }
  function lastPeriod(v) { return v.period >= v.periods; }

  /** Seconds the trip needs to get into a shot. v.entry: how the ball comes in; v.transition; v.front */
  function bring(v) {
    var B = CONFIG.hunt.bring;
    if (v.transition) return B.transition;
    if (v.front) return B.front;
    return v.entry === 'drb' || v.entry === 'steal' ? B.live : B.dead;
  }

  /**
   * Eligible for the 2-for-1 at all? v = { clock, shotClock, period, periods, lead (the offense's),
   * bring (bring()) } -> the latest release the trip can make (seconds left), or null
   */
  function window_(v) {
    var H = CONFIG.hunt;
    if (v.clock > H.from || v.clock < H.to || v.shotClock < H.minShotClock) return null;
    if (lastPeriod(v) && v.lead >= H.protectLead) return null;
    var latest = Math.min(H.release[1], v.clock - n(v.bring, H.bring.dead));
    return latest >= H.floor ? latest : null;
  }

  /** The coach goes for it? -> release time (seconds left) or null. v as window_ plus clutch (coach 0–100) */
  function hunt(v, rand) {
    var H = CONFIG.hunt, latest = window_(v);
    if (latest == null) return null;
    if (rand() >= clamp(H.base + H.clutch * (n(v.clutch, 50) - 50) / 50, 0, 1)) return null;
    return latest <= H.release[0] ? latest : between(rand, H.release[0], latest);
  }

  /** Chance the defense takes the early shot away. v = { pressure (defense onBallPressure avg), handle (handler Ball Handling) } */
  function deny(v) {
    var D = CONFIG.hunt.deny;
    return clamp(D.base + D.pressure * (n(v.pressure, 50) - 50) - D.handle * (n(v.handle, 62) - 62), D.min, D.max);
  }
  /** Seconds a denial costs. */
  function delay(rand) { var d = CONFIG.hunt.deny.delay; return between(rand, d[0], d[1]); }
  /** After a denial: still a 2-for-1? */
  function stillOn(release) { return release >= CONFIG.hunt.floor; }

  /**
   * Hold for the last shot? v = { clock, shotClock, period, periods, lead, transition, clutch }
   * -> seconds to leave on the shot clock, or null (play it normally)
   */
  function milk(v, rand) {
    var M = CONFIG.milk, over = v.clock - v.shotClock;
    if (!(over > 0 && over <= M.over) || v.transition) return null;
    if (lastPeriod(v) && v.lead <= -M.needFrom) return null;
    if (rand() >= clamp(M.base + M.clutch * (n(v.clutch, 50) - 50) / 50, 0, 1)) return null;
    return between(rand, M.leave[0], M.leave[1]);
  }

  /** The last trip's look. v = { clock, shotClock, front } */
  function last(v) {
    var L = CONFIG.last;
    if (v.clock > L.max || v.clock >= v.shotClock) return null;
    if (v.clock < L.tucker) return v.front ? 'tip' : 'expire';
    if (v.clock < L.catch) return v.front ? 'catch' : 'heave';
    if (v.clock < L.pullup) return v.front ? 'catch' : v.clock < L.heave ? 'heave' : 'pullup';
    return v.front ? null : 'pullup';
  }

  /** Seconds the ball is in the air on a make late in a period (null: not late). */
  function flight(clock, rand) {
    var F = CONFIG.FLIGHT;
    return clock <= F.under ? between(rand, F.range[0], F.range[1]) : null;
  }

  return { CONFIG: CONFIG, PLAY: PLAY, PENALTY: PENALTY, bring: bring, window: window_, hunt: hunt, deny: deny, delay: delay,
    stillOn: stillOn, milk: milk, last: last, flight: flight };
});
