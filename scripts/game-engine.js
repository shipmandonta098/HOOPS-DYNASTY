/* ==========================================================================
   HOOPS DYNASTY — game simulation engine (the one and only)
   A possession-based basketball engine that turns players' attributes
   (how well), tendencies (how often), mental ratings and the head coach
   into a stream of structured events. Instant simulation, Watch Live and
   resuming a saved game all step the SAME serializable state with the SAME
   seeded random stream, so presentation never changes outcomes.

     var st = HDEngine.create(save, gameId)   // pregame state (rosters frozen)
     HDEngine.step(st)                         // one possession (or period edge); appends events
     HDEngine.run(st, until)                   // 'end' | 'period' | 'half'
     HDEngine.box(st)                          // box score from the events' stats
   State is plain JSON (save it, reload it, keep stepping).

   Events (structured; text comes from HDPlayByPlay):
     { s seq, t type, p period, c clock(tenths), sc shotClock, pos possession,
       tm team (0 away / 1 home / -1), p1, p2 (player keys "t:i"), st shotType,
       z zone, d distance ft, x, y (ft from basket), r 1 make / 0 miss,
       pts, a away score, h home score, v / v2 cumulative stats, k kind }
   Version 5 intentional fouls (scripts/intentional-foul.js): foul events with
     k 'take' | 'take-up3' | 'flagrant 1' | 'clear path', r 1 = free throws follow
     (bonus) / 0 = a foul to give, d = the fouling team's margin (− trailing).
   Version 7 timeouts (scripts/timeouts.js): timeout { tm, v remaining, k 'advance' | 'save' |
     'run' | 'fatigue', p1 the player who called it (save), v2–d the run being stopped };
     foul k 'excessive timeout' (no personal or team foul) + ft '1/1 technical' for the opponent.
   Version 6 deflections (scripts/deflections.js): defl { tm defense, p1 deflector, p2 intended
     receiver / ball handler, k 'oob' | 'scramble' | 'steal' | 'recover', v DEFL, v2 1 = a pass };
     loose { tm the team that came up with it, p1 who, k 'offense' | 'defense' } after a scramble;
     a defense win is then a tov (bad pass / lost ball) + steal credited to the deflector.
   Version 8 matchups (scripts/matchups.js): switch { tm offense, p1 the defender who picks up
     p2, mm when it's a mismatch }; react { tm offense, p1 defender (help / double: the driver or
     post player), p2 offensive player, k 'contest' | 'recover' | 'walled' | 'separation' | 'beaten' |
     'forced' | 'help' | 'double' }; iso / post / drive gain df (defender) and mm ('elite' | 'tired' |
     'size' | 'speed' | 'skill'); shot / shotFouled gain df (the shot's defender).
   Version 23 team defense and shot quality (scripts/shot-quality.js): shot / shotFouled gain q (the
     contest level, decided before the shot: 0 wide open, 1 open, 2 contested, 3 heavily contested;
     none on heaves); brk { tm offense, p1 the defender at fault (or none), p2 the shooter left wide
     open, p3 the ball-handler the defense collapsed on (help), k 'screen' | 'switch' | 'help' |
     'closeout' | 'assign' | 'drive' | 'transition' } before the shot; the pass to the shooter gains
     o (1: it found the shooter wide open on the catch, 0: not); react follows q (contest / walled at 2+,
     separation / beaten at 0), never the result.
   Version 24 defensive actions (scripts/defense-actions.js), all tm = offense like switch / react:
     cover { p1 the defender who plays the ball screen (drop / hedge: the screener's defender), p2 the
       player screened for, p3 the other defender (drop / hedge: the ball handler's man; trap: the second
       trapper), k 'over' | 'under' | 'drop' | 'hedge' | 'trap' | 'chase' (off-ball screen), r 1 got through /
       escaped cleanly (trap), 0 beaten by the screen / a messy escape }
     duel { p1 defender, p2 ball handler, k 'beaten' | 'separation' | 'contain' | 'cutoff' | 'pressure' }
     help { p1 helper (or the doubler), p2 the driver / post player, p3 the driver's own defender, k 'help' | 'double' }
     rot { p1 the defender who rotates in time, p2 the shooter, k 'closeout' | 'rotate' }
     deny { p1 defender, p2 receiver, k 'deny' (before the pass) | 'backdoor' (beaten on the cut) }
     tdef { p1 the first defender back (none when late), k 'back' | 'late' }
     brk k 'rotate' (after help, nobody rotates: p1 the defender who should have);
     steal gains k (its kind: strip, pickpocket, lane, lob, entry, outlet, inbound, drive, post, trap, loose) and p2
       (the player who lost it, charged with the turnover);
     shot / shotFouled gain hd (the help defender who came over to contest); block gains k 'chase' (a
     chase-down in transition); an offensive foul that is a charge gains ch 1 (p2 drew it).
   Version 25 post-rebound decisions (scripts/post-rebound.js), right after a player's defensive rebound:
     prb { tm the rebounding team, p1 the rebounder, p2 the player who has the ball next (none: the
       rebounder keeps it), p3 the crasher who got a hand on it (contact), rt 'clean' | 'long' | 'traffic',
       k 'safety' | 'outlet' | 'ahead' | 'push' | 'hold' | 'timeout' | 'ft' | 'tie' | 'oob' | 'strip',
       r 1 = a fast break follows, 0 = a secondary break / early offense (outlet, push) or a failed
       hit-ahead (ahead: the turnover follows), cn 1 = chinned through contact first };
     then: tie → jumpBall (p1 / p2 the two players tied up); oob → defl k 'oob' (v2 2: off the rebound) by the crasher;
     strip → tov (lost ball) + steal k 'strip' and the crasher's shot at the rim; ahead r 0 → tov (bad
     pass) and maybe steal k 'outlet'; timeout → timeout k 'advance' (p1 the rebounder); screen k 'drag'
     in early offense after a push.
   Version 26 the foul game after a defensive rebound (scripts/foul-game.js): prb gains fg (1: the trailing
     team fouls, 0: it plays straight up and the normal branches follow) and k 'wrap' (fouled with the ball:
     pt = the teammate he looked for, if he tried the pitch) | 'pitch' (p2 the free-throw shooter he got it
     to) | 'leak' (p2 the teammate behind the defense: a clear-path foul or an uncontested fast-break layup
     follows) | 'timeout' (the advance timeout, up 1–2 under 10 s); then foul k 'take' on the player with the
     ball (two free throws in the bonus, else a side inbound with a full 24).
   Version 27 the end-of-period clock (scripts/two-for-one.js): clock (tm offense, p1 the ball handler or
     shooter, k 'hunt' (going for the 2-for-1) | 'abort' (the defense took the early shot away: an ordinary
     possession follows) | 'milk' (holding for the last shot) | 'pullup' | 'catch' | 'tip' (the last trip's
     look) | 'expire' (inbounded in the backcourt under 0.3 s: no legal shot, the period ends)), at the
     start of the possession; shot events of a late make stamp the release, the ball's flight follows.
   Version 28 fouling up 3 (scripts/foul-up3.js): foul k 'take-up3' as before; a foul that comes too late
     is a shooting foul on the three (foul k 'shooting' with u3 1, then shotFouled and three free throws,
     or an and-one make); ft im 1: the trailing team's last free throw missed on purpose. A missed free
     throw in the last 40 s of a period runs no flight: the clock starts when the rebound is touched.
   Version 29 defense that spends the clock (scripts/defense-press.js): press (tm offense, p1 the defender,
     p2 the ball handler, k 'bleed' (ball pressure on the bring-up) | 'reset' (the first action walled off)),
     in the play-by-play chain after the bring-up; the possession ran that much longer.
   Version 30 zone defense (scripts/zone-defense.js): zdef (tm offense, k '2-3' | '3-2' | '1-3-1' when the defense
     goes into its zone, 'man' when it comes out), at the start of the trip that changes; a shot
     / shotFouled on a zone trip carries zn 1.
   Version 31 full-court press (scripts/full-court-press.js): fcp (tm offense, p1 the defender on the ball or
     the trapper, p2 the handler, k 'trap' | 'eight' | 'beat' | 'slow') right after the backcourt inbound of a
     pressed trip; a trap's turnover is followed by steal k 'trap' (p2 the handler) when it's a steal; an 8-second
     call is a team tov k '8-second violation'.
   Version 32 box-and-one (scripts/box-and-one.js): bx1 (tm offense, k 'on' with p1 the chaser and p2 the star when the
     defense goes into it, or when it turns to a new star; k 'off', p1 / p2 null, when it drops it), at the start of the
     trip that changes (an on row again when the chaser changes: the old one went to the bench); a shot / shotFouled, and an
     iso / post / drive row that names its defender (df), on a box-and-one trip carries bx 1 (shots: not zn).
   Version 4 commentary events (no stats attached; tm = offense, p1 actor, p2 receiver):
     inbound · adv (walk | up | settle | push) · pass (pass | back | swing | outlet | ahead | kickout |
     entry | find | roll | cut | lob) · drive · screen (p2 = teammate screened for) ·
     use · post · iso · reset
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(
    function () { return node ? require('./player-tendencies.js') : root.HDTendencies; },
    function () { return node ? require('./coaches.js') : root.HDCoaches; },
    function () { return node ? require('./roster.js') : root.HDRoster; },
    function () { return node ? require('./schedule.js') : root.HDSchedule; },
    function () { return node ? require('./rotations.js') : root.HDRotations; },
    (function () { var E; return function () { return E || (E = node ? require('./energy.js') : root.HDEnergy); }; })(),
    function () { return node ? require('./intentional-foul.js') : root.HDIntentionalFoul; },
    function () { return node ? require('./deflections.js') : root.HDDeflections; },
    function () { return node ? require('./timeouts.js') : root.HDTimeouts; },
    function () { return node ? require('./matchups.js') : root.HDMatchups; },
    function () { return node ? require('./injuries.js') : root.HDInjuries; },
    function () { return node ? require('./shot-quality.js') : root.HDShotQuality; },
    function () { return node ? require('./defense-actions.js') : root.HDDefense; },
    function () { return node ? require('./post-rebound.js') : root.HDPostRebound; },
    function () { return node ? require('./foul-game.js') : root.HDFoulGame; },
    function () { return node ? require('./two-for-one.js') : root.HDTwoForOne; },
    function () { return node ? require('./foul-up3.js') : root.HDFoulUp3; },
    function () { return node ? require('./defense-press.js') : root.HDDefensePress; },
    function () { return node ? require('./zone-defense.js') : root.HDZoneDefense; },
    function () { return node ? require('./full-court-press.js') : root.HDFullCourtPress; },
    function () { return node ? require('./box-and-one.js') : root.HDBoxAndOne; },
    function () { return node ? require('./mismatch-hunt.js') : root.HDMismatchHunt; },
    function () { return node ? require('./late-clock.js') : root.HDLateClock; }
  );
  if (node) module.exports = api;
  else root.HDEngine = api;
})(typeof self !== 'undefined' ? self : this, function (Tend, Coaches, Roster, Sched, Rotations, Energy, Foul, Defl, Timeouts, Match, Injuries, SQ, DefA, PostReb, FoulG, TwoF, Up3, DPress, ZoneD, FCP, B1, MMH, LateC) {
  'use strict';

  // 2: two-stage possession pipeline (coach's system → player tendencies).
  // Games saved by version 1 keep replaying through the version-1 path.
  // 3: persistent energy (fatigue as temporary effective attributes, workload drain,
  //    partial bench recovery) and a small morale effect. Versions 1–2 replay unchanged.
  // 4: play-by-play commentary between the statistical events (bring-up, passes, drives,
  //    screens, post-ups, resets) narrating the possession the engine already simulates.
  //    It has its own random stream, so results are exactly those of version 3.
  // 5: late-game intentional fouls (scripts/intentional-foul.js).
  // 6: deflections (scripts/deflections.js): the passes, drives and dribbles the
  //    commentary narrates are real — each can be deflected before the possession's
  //    result stands (out of bounds, loose-ball scramble, steal, or the offense
  //    recovers). Deflections become the main source of steals, so the base
  //    turnover and steal rates are lower (P.v6). Versions 1–5 replay unchanged.
  // 7: timeouts (scripts/timeouts.js): NBA inventory (7; Q4 capped at 4, then 2 under
  //    3:00; 2 per overtime), legality, AI triggers (advance the ball, save a loose
  //    ball, stop a run, fatigue), excessive-timeout technical; a timeout resets the
  //    opponent's run and gives the ten on the floor +3–5 energy. Versions 1–6 replay unchanged.
  // 8: defensive matchups (scripts/matchups.js): who guards whom is tracked through the
  //    possession (st.ctx.mx); screens can be switched, and the switched defender guards
  //    the shot (make chance, shooting fouls, deflections). Iso / post / drive commentary
  //    names the defender and notes real mismatches; one defensive reaction may follow
  //    from the shot's actual result. Versions 1–7 replay unchanged.
  //  9 — assist attribution: an assist goes to a pass that created the shot, decided
  //    AFTER the shot type is known (it used to be a per-zone coin flip made before the
  //    shot type existed, so pull-ups and stepbacks could be assisted and catch-and-shoot
  //    shots unassisted). Self-created shots (pull-ups, stepbacks, fadeaways, contested
  //    late-clock shots, a forced play, putbacks, heaves, and a basket off the scorer's
  //    own steal or offensive rebound with no pass after it) are never assisted;
  //    catch-and-shoot, off-screen and alley-oop baskets always are; for everything else
  //    (drives, post shots, standard jumpers) whether the pass created the look depends on
  //    the play and the scorer (players who isolate create more of their own drives; a
  //    post-up after the entry is often his own work). Commentary for an assisted drive
  //    shows the pass creating it, never the scorer beating his man first. Versions 1–8
  //    replay unchanged (see creditedPasser).
  // 10: player and coach technical fouls. After a called personal foul the player
  //    whistled (or his coach) can draw a technical for arguing: likelier for a
  //    volatile temperament, low Discipline and an undisciplined head coach, and
  //    in close late games, blowouts the team is losing and the playoffs. A
  //    technical is one free throw for the opponent (best shooter on the floor),
  //    no personal or team foul; a second technical ejects the player (or coach).
  //    Versions 1–9 replay unchanged (see technicalCheck).
  // 11: double technicals. Some player technicals become a double technical with the
  //    opposing player in the play: both charged, no free throws. Version 10 never
  //    rolls for one, so its games replay unchanged.
  // 12: shot blocking by who is actually there (see blockers). Inside (rim / close) the
  //    shooter's defender and the help, led by the best rim protector on the floor, each
  //    contribute by their Blocks rating (steeply: an elite shot blocker dominates) and
  //    the block is credited by that contribution; on a jumper only the shooter's own
  //    defender can block it. Rates in P.v12. Versions 1–11 replay unchanged.
  // 13: more turnover types. The dead-ball share of turnover() (22%: traveling, out of
  //    bounds, double dribble, backcourt) now also covers step out of bounds, 3-second violations,
  //    carrying, offensive goaltending, 8 seconds (team), 5-second inbound and 5 seconds
  //    closely guarded (P.v13.kinds; total turnovers unchanged). 3 seconds and offensive
  //    goaltending fall on the bigs. A missed last free throw can end in an offensive
  //    lane violation. Versions 1–12 replay unchanged.
  // 14: in-game injuries (see injuryCheck). Between possessions every player on the
  //    floor may get hurt, by the seconds he just played, his fatigue and Durability, at
  //    NBA rates (P.v14). He leaves the game ('injury' event; st.out) and is subbed out;
  //    play resumes with a side inbound (shot clock at least 14).
  //    Drawn from their own stream (st.ir): a game with no injury plays exactly as
  //    version 13. Versions 1–13 replay unchanged.
  // 15: the team's medical staff (scripts/team-ops.js: Head Trainer and medical budget) scale
  //    each player's in-game injury risk by a per-team factor stored in the snapshot (t.med,
  //    about 0.75–1.2, league average ≈ 1). Same stream and draws as version 14; versions
  //    1–14 (no factor) replay unchanged.
  // 16: ball movement and steals (P.v16; balanced with tools/validate-sim.js against the
  //    NBA 2023–24 averages of ~26.7 assists and ~7.5 steals per team game). Whether a
  //    pass created a made basket now depends on who is finishing and who is passing:
  //    a rim finish by a player who can't create their own shot (low Ball Handling / drive /
  //    isolation: the roll man, the cutter, the big under the rim) comes off a pass far
  //    more often than a star handler's drive; corner threes are nearly always set up;
  //    a break that isn't the scorer's own steal or rebound is usually an ahead pass; a
  //    kick-out is usually caught and fired (catch-and-shoot, not a pull-up). How often
  //    depends on the passers on the floor (Pass, Basketball IQ, pass-first tendency),
  //    and the assist goes mostly to the playmakers (pick-and-roll handlers, drive-and-kick
  //    players). Self-created shots stay unassisted (same rules as version 9). Kick-outs
  //    favour the shooters on the floor. Steals: a bad pass or lost ball from the
  //    turnover roll is picked off or stripped (instead of going out of bounds) by the
  //    defense's pressure: the ball handler's man and the passing lanes, their Steal /
  //    Perimeter Defense ratings and gamble / on-ball pressure tendencies against the
  //    handler's Ball Handling and Pass; every steal is still the other side of a turnover.
  //    Versions 1–15 replay unchanged.
  // 17: garbage time (see garbageTime). A lead is out of reach on a curve of the regulation time
  //    left (about 25 with 12 minutes to go, 20 at 6:00, 17 at 3:00, 13 at 1:00; never earlier
  //    than 18 minutes from the end, never in overtime, a little later in the playoffs), shifted
  //    by each head coach's habit (HDCoaches.garbageTime). Once a coach empties his bench the
  //    starters stay out unless the lead falls well under that line (hysteresis). The user's own
  //    Rotations trigger (margin, minutes) keeps its meaning, with the same hysteresis.
  //    Versions 1–16 replay unchanged.
  // 18: guard production (P.v18). Point guards were the least-used starters (about 18.7% usage
  //    and 12.9 points against 22–23% for wings) because usage() cut a pass-first player's shots
  //    hard and nothing in the engine paid for Ball Handling or Speed on a shot. Now usage
  //    leans less on the pass-first tendency and adds the player's shot creation (creation():
  //    Ball Handling, drive, isolation), so a creator gets the ball whatever their position; the
  //    play call fits point guards to threes, drives and pull-ups better (P.v18.fit); a creator
  //    called to attack (rim / mid) passes it on less (resetCreate); a self-created look
  //    (pull-up, stepback, fadeaway, running jumper, driving layup / floater / dunk) gains or
  //    loses a little by Ball Handling (handleEdge), and a drive also by Speed; guards rebound
  //    a bit more of their team's share (team rebounding unchanged). Checked by
  //    tools/validate-guards.js. Versions 1–17 replay unchanged.
  // 19: center production (P.v19). Starting centers had become the least-used starters (about
  //    10.7 points on 8.4 shots, under half of their makes assisted) because the play call
  //    treated the big as an afterthought on rim plays and lobs almost never went to the
  //    players who catch them. Now the rim call looks for the roll / dive man (C and PF
  //    position fit), a handler's rim call can end at the rolling screener instead (rollMan:
  //    by the handler's pick-and-roll tendency, screeners first, bigs first; the handler gets
  //    the assist), point guards get a few more jumper calls back for the drives they give up,
  //    and a lob is thrown far more often to a big who can finish above the rim (by position,
  //    only for a player who can dunk). Checked by tools/validate-centers.js. Versions 1–18
  //    replay unchanged.
  // 20: star usage (P.v20). The best players couldn't take over: usage() weighed overall by
  //    ((60 + (ovr − 60) × talent) / 60)³, so a 95 got about 1.4 times the looks of a 75 and the
  //    league topped out near 30% usage (1–4 players a season at 30%+, the scoring leader at
  //    25–28 PPG; the NBA has about 10 and 30–34). Star guards, who don't pile up rebounds and
  //    blocks, never reached a 25 PER (tools/audit-positions.js). The exponent is now 5.5 (a 95
  //    gets about 1.9 times a 75's looks), and a player's weight is capped softly against the
  //    average of the five on the floor (over 1.6 × the average only 30% counts), so a star on a
  //    thin roster doesn't take half the shots. Role players lose a little. League totals and
  //    shooting are unchanged (the same plays, given to different players). Checked by
  //    tools/validate-usage.js. Versions 1–19 replay unchanged.
  // 21: shooting calibration (P.v21). The league shot too well: FG 49.4%, 3P 38.4% on about 31
  //    threes, TS about 59 (NBA 2023-25: about 47%, 36% on 35–38 threes, TS about 57.7), which lifted
  //    every star with it; and a high-usage interior scorer kept the clean looks a low-usage rim
  //    runner gets (95+ dunkers at 27–28 PPG on 69–70% twos, above anyone in NBA history). Now
  //    every make chance gives back a little (most from threes), the play call and the shot choice
  //    lean more to the three, shooting fouls come a little more often (about 21 free throws a
  //    team), the block chance rises 7% (fewer shots come inside, so blocks a game hold), and inside (rim / close) a scorer whose usage share is over 1.2 × the floor's
  //    average loses 0.07 per unit over it (help defense collapses on him); a low-usage rim runner
  //    keeps his efficiency. Also fixed: a player ejected before his free throws (a double technical
  //    with the fouler) no longer shoots them; his substitute does. Checked by tools/validate-shooting.js
  //    and tools/validate-technicals.js. Versions 1–20 replay unchanged.
  // 22: pace (P.v22). After version 21 the league shot like the NBA (TS about 57.6) but scored about
  //    111 a game against the NBA's ~114: it took about 2% fewer shots (FGA 87.6, FTA 20.9 against
  //    ~89 and ~21.7) on about 99 possessions (FGA + 0.44 FTA − ORB + TOV; NBA ~101.5), with
  //    turnovers a little low (12.6, NBA ~13.5–14). A half-court possession now runs 3% shorter
  //    (transition unchanged), so about 101.5 possessions: FGA about 89.5, FTA about 21.3, turnovers
  //    about 13.2, points about 114; shooting percentages unchanged. Checked by tools/validate-pace.js.
  //    Versions 1–21 replay unchanged.
  // 23: team defense and shot quality (scripts/shot-quality.js). Every shot gets a contest level q (0 wide
  //    open, 1 open, 2 contested, 3 heavily contested) drawn BEFORE it is resolved, from the offense's
  //    execution against the five defenders on the floor (shotQuality): the shot's defender and mismatch,
  //    the unit's perimeter / interior defense, help at the rim, awareness and rotations (Defensive
  //    Consistency, IQ), fatigue, communication (coach's Defensive Scheme / IQ, morale) and the coach's
  //    defensive scheme (HDCoaches.defenseSystem: Protect the Paint / Perimeter, Aggressive Help, Stay
  //    Home, Switch-Heavy, Balanced; switch-heavy defenses also switch more screens); against shot
  //    creation, the passers and ball movement, spacing, IQ and the look (transition, kick-out after
  //    help, off a screen, catch-and-shoot, isolation, forced, late clock, putback). A breakdown (missed
  //    assignment, late closeout, failed switch, screen miscommunication, over-help, uncontested drive,
  //    no transition defense) leaves the shooter wide open, far likelier against a poor defense; it is
  //    an event ('brk') before the shot. In the make chance the defense now acts ONLY through q (the
  //    defender-rating term, the coaches' multiplier, the transition / catch-and-shoot / late-clock /
  //    star-help adjustments are replaced); blocks and shooting fouls scale by q. The defensive reaction
  //    before the shot follows q, not the result (until 22 it read the make: a leak). Exhibition
  //    sides with no coach ratings (All-Star intensity) keep their offense / defense multipliers.
  //    Shot / shotFouled events carry q; the pass to the
  //    shooter carries o (1: wide open on the catch, 0: not). Calibrated to version 22's league shooting. Versions 1–22 replay
  //    unchanged.
  // League Simulation Tendencies (scripts/sim-tendencies.js; not a version: neutral settings draw the same numbers
  //    and leave the snapshot as it was): the snapshot stores the non-neutral settings as tz, and each one scales a
  //    probability the engine already computes, at one place — pace: half-court (and a little transition) possession
  //    length, TZ; t3 / ins / mid: the play call's shares (shapeShots); a3 / a2: the final make chance; ft: free-throw
  //    make chance; blk: block chance; tov: the pre-shot turnover roll, deflection chance, shot-clock and lane
  //    violations; stl: the steal-or-dead-ball split of a live turnover (steals stay a subset of turnovers); orb: the
  //    offensive share of each rebound; foul: shooting and non-shooting foul chances; ast: passing the ball on and
  //    whether the pass created the look; dnk: a capable dunker's dunk chance; fb: transition after a live rebound or
  //    steal (fastBreak, also by pace); iso: creators keep the ball and pull up more. Old snapshots have no tz.
  // 24: defensive actions (scripts/defense-actions.js; defensePass). The defense now makes decisions
  //    through the possession, in order, and each one changes it: ball screens are fought over, gone
  //    under, dropped, hedged or trapped (switches as at 23) by the scheme and the personnel, and the
  //    defender gets through or is beaten; a trapped handler escapes cleanly (an open 4-on-3) or not
  //    (the pass out is far likelier to be deflected); on an isolation or drive the defender is beaten,
  //    contains or pressures the handler; drives draw help and post-ups double-teams by the scheme, the
  //    duel and the scorer's threat tonight (usage, points); a kick-out is open only after real help, and
  //    then the next defender rotates in time or not; off the ball a defender denies a pass (deflection
  //    likelier) or is beaten backdoor; in transition the defense gets back or doesn't. The results feed
  //    the contest level (latent shifts and bounds), the deflection chance of the actions that follow,
  //    the block credit (the helper, the defender back in transition) and the offensive-rebound chance
  //    (help leaves a man unboxed). The ball handler's own defender adds to the pre-shot turnover chance,
  //    charges are drawn by the charge-taking defenders, and every steal records its kind. Calibrated to
  //    version 23's league totals (P.v24). Versions 1–23 replay unchanged.
  // 25: post-rebound decisions (scripts/post-rebound.js; postRebound). A player's defensive rebound no
  //    longer goes straight into "the next possession, maybe a break" (one roll on P.transition and the
  //    rebounder's Transition tendency). Right after the rebound the engine decides, in order: the board's
  //    type (clean, long, traffic: the missed shot's zone, a block, the crashers); contact (the crashers dig
  //    in: chinned, a held ball and a jump ball between the two, knocked out of bounds with the full shot
  //    clock, or stripped at the rim); the clock (under 5 s: an advance timeout when it's the last period,
  //    tied or trailing and a timeout is left, else a race up the floor; inside the opponent's
  //    intentional-foul window: the safety pass to the best free-throw shooter, whom the defense then
  //    fouls); then the three live transitions by the rebounder's skills, the board, the coach's pace and
  //    the crash: the safety handoff to the primary ball handler (half court), an outlet (a short swing:
  //    a secondary break, sometimes a real one; or a hit-ahead past midcourt: a fast break or a turnover)
  //    or grab-and-go (the rebounder pushes: a break, or early offense with a drag screen). Each branch
  //    uses its own clock tick, taken off the next possession's length; the player holding the ball is the
  //    possession's handler. Early offense is a shorter half-court possession with a play call leaning to
  //    the rim and the three (P.v25). Calibrated to version 24's league totals. Versions 1–24 replay unchanged.
  // 26: the foul game after a defensive rebound (scripts/foul-game.js). Late in the last period or
  //    overtime, when the rebounding team leads by 1–8 (1–10 against an aggressive fouling coach) with under
  //    35 s left, a dedicated gate replaces the post-rebound weights (and version 25's free-throw safety):
  //    the trailing team fouls or plays it straight up (down 1–3 with the shot clock still on: mostly
  //    straight up; a poor free-throw shooter who rebounds gets fouled more surely); the leading coach
  //    may call an advance timeout (up 1–2, under 10 s); a long outlet may find a teammate behind the
  //    scrambling defense (a clear-path foul if a chaser gets there, else an uncontested layup); else the
  //    rebounder keeps it (a good free-throw shooter) or tries the hot-potato pitch to the best one before
  //    the wrap-up. The foul lands 0.6–2.2 s after the rebound (1.5–3.5 s after a pitch): two shots in the
  //    bonus, else a foul to give: a side inbound with a full 24 (a backcourt foul) and the version-5 gate
  //    asks again. Overtime's bonus starts on the 4th team foul (NBA; through v25 the 5th). A straight-up
  //    decision holds for that possession (no version-5 foul at its start). Versions 1–25 replay unchanged.
  // 27: the end-of-period clock, the 2-for-1 (scripts/two-for-one.js). In the last 40 s of any period
  //    the team with the ball (28–40 s left, a shot clock of 20+, not protecting a 4+ lead in the 4th or
  //    overtime) hunts an early shot released with 28–31 s left: a quick pull-up three or early drive,
  //    slightly worse than a set look. A defense that takes it away past 27 s turns it back into an
  //    ordinary possession. The opponent, getting the ball back with 24.5–29.5 s, holds it until 1.0–2.5 s
  //    are left on its shot clock. The final trip under 5.5 s depends on the clock and where the ball is
  //    inbounded: a fast pull-up (3.5–5.5 s, backcourt), a sideline catch-and-shoot (1.0–3.4 s,
  //    frontcourt), catch-and-shoot only (0.3–0.9 s), a tip or lob only under 0.3 s (the Trent Tucker
  //    rule; from the backcourt no legal shot). A make in the last 40 s now runs the ball's flight
  //    (0.6–1.6 s), as a miss always did. Versions 1–26 replay unchanged.
  // 28: fouling up 3 (scripts/foul-up3.js). Up exactly 3 under 8 s in the 4th or overtime, the defense
  //    fouls before the tying three: always with a foul to give, in the bonus by the coach's up-3 habit
  //    and the offense's free-throw shooting; never once only a heave (under 1.5 s) or a frontcourt
  //    catch-and-shoot (under 3.5 s) is left. A foul that comes too late lands on a shooter rising into
  //    a three: three free throws or a four-point play. The trailing team misses its last free throw on
  //    purpose when making it can't tie and 4 s or less are left (offensive rebound ~14% by the two
  //    teams' rebounding). A missed free throw in the last 40 s of a period no longer runs 0.6–1.6 s of flight
  //    (the clock starts on the touch, NBA; earlier the old timing stays, as with v27's flight on makes). Versions 1–27 replay unchanged.
  // 29: defense that spends the clock, and box-outs on the release (scripts/defense-press.js). On a fresh
  //    half-court possession (not transition or early offense, not the last 40 s of a period) the handler's
  //    man may bleed the clock with ball pressure (1.5–3 s) and the first action may be contained into a
  //    reset (2.5–4 s, version 24's duel contain odds × the scheme): the trip runs that much longer before
  //    its shot is chosen, so a trip pushed against the shot clock becomes a late-clock shot. Half-court
  //    trips × 0.96 keep league possessions. Box-outs replace v24's flat ×1.12 after help: the helper at the
  //    rim, the defender who rotated and the one who closed out hard (a heavily contested jumper) lose
  //    defensive-rebound weight. v26's breakaway layup (nobody caught up) is never a shooting foul. Versions 1–28 replay unchanged.
  // 30: zone defense (scripts/zone-defense.js; the coach's habit from HDCoaches.zoneDefense, in the snapshot). Each fresh
  //    half-court trip may be played in zone (the coach's rate, more against poor shooters, less late in a close game, in
  //    stretches); a zone trip reads the 'zone' scheme wherever the man scheme is read (shot quality, switching, screen
  //    coverage, help, doubles, denial, v29's reset), has no v29 bleed, shifts the play call and shot choice to threes
  //    and mid-range, and its misses are rebounded by the offense more (× 1.12). Versions 1–29 replay unchanged.
  // 31: the full-court press (scripts/full-court-press.js; the coach's habit from HDCoaches.fullCourtPress, in the
  //    snapshot). A dead ball inbounded in the backcourt (after a make, a dead ball or a timeout; full shot clock, more
  //    than 24 s left) may be pressed: the coach's rate, a trailing team's last four minutes whatever its habit, not
  //    with a big lead, less on tired legs. The pressers (Steal, Speed, Agility, Perimeter Defense, pressure, energy)
  //    against the ball (handler and floor: Ball Handling, Pass, IQ) decide the ending: a trap (a backcourt turnover,
  //    mostly a steal that often runs the other way), an 8-second violation, the press broken (the trip plays as a
  //    transition possession) or a slowed bring-up (1.5–3.5 s more off the shot clock; no v29 bleed on top). Each pressed
  //    trip drains the pressing five; the half-court turnover chance × 0.975 keeps the league's rate. Versions 1–30 replay unchanged.
  // 32: the box-and-one (scripts/box-and-one.js; the coach's habit from HDCoaches.boxAndOne, in the snapshot). When one
  //    scorer on the floor stands out (threat: usage against the floor plus tonight's points, well over the next one's),
  //    a fresh half-court trip may be played box-and-one: the coach's rate, more the more the star stands out and the
  //    hotter the star is, more in a close game's last four minutes, in stretches. Four play the zone (a v30 zone trip:
  //    the 'zone' scheme, shot selection, no switches or bleed, the rebounding; their shots a little looser, more of
  //    them threes); the chaser (the best on-ball stopper on the floor, by weight) takes the star in man: the matchup
  //    moves, the star's shots are contested harder and the star gets the ball less in the play call and the shooter
  //    pick. The chaser pays a little extra drain. Versions 1–31 replay unchanged.
  // 33: hunting the mismatch (scripts/mismatch-hunt.js). On a fresh half-court trip against man-to-man the offense may
  //    call for the screen that would hand it a mismatch if switched (the ball handler's man onto a slower big, or a
  //    small defender onto a big in the post: HDMatchups.assess, the offensive player's IQ to read it), the more so the
  //    likelier the defense is to switch it; the screen takes 0.5–1.5 s, the defense switches it by the usual odds and
  //    may scram back. The play call then reads the switched matchups in force (any switch this possession) and may go
  //    straight at one: a post-up, a drive or a pull-up for the player who has it; that shot is contested a little less
  //    (the offense cleared out for it), the rest comes from the real defender's ratings. Versions 1–32 replay unchanged.
  // 34: the halftime reset (startPeriod). The starters open the 3rd quarter and overtime back in their own opening
  //    spots, so the defense lines up with the 1st quarter's matchups (a replacement for a starter who is out takes
  //    that starter's spot), and the break counts as rest: every stint on the floor restarts, so the starters get a
  //    real run instead of coming out at the first dead ball. No new random draws. Versions 1–33 replay unchanged.
  // 35: the late-clock scramble (scripts/late-clock.js). A half-court set that dies on the shot clock no longer ends in
  //    an ordinary play call: the ball handler keeps it or makes one quick swing to the best late-clock creator on the
  //    floor, and that player gets a shot up (a drive, a floater, a pull-up, or a bailout deep three), the make chance a
  //    little lower the poorer the creator — or doesn't, a shot-clock violation (from version 35 they come only from
  //    here, no longer as a flat rate). Rows: clock k 'late' (p1 the handler), pass k 'late' for the swing. Versions
  //    1–34 replay unchanged.
  var VERSION = 35;

  /* Tuning parameters (centralized; balanced with tools/validate-sim.js) */
  var P = {
    turnover: 0.125, stealShare: 0.64, nonShootingFoul: 0.075, shotClockViolation: 0.004,
    make: { rim: 0.555, close: 0.41, mid: 0.405, long: 0.385, corner3: 0.38, three: 0.355, deep3: 0.31, heave: 0.03 },
    foulOnShot: { rim: 0.24, close: 0.13, mid: 0.06, long: 0.05, corner3: 0.02, three: 0.02, deep3: 0.015, heave: 0.01 },
    block: { rim: 0.075, close: 0.06, mid: 0.025, long: 0.015, corner3: 0.012, three: 0.012, deep3: 0.008, heave: 0 },
    assisted: { rim: 0.62, close: 0.46, mid: 0.52, long: 0.62, corner3: 0.92, three: 0.84, deep3: 0.6, heave: 0 },
    orb: 0.26, teamRebound: 0.04, putback: 0.42, transition: 0.13,
    ft: { base: 0.405, scale: 0.0058 },                  // FT% = base + attr * scale (60 → .81, 90 → .97 capped)
    homeEdge: 0.016, b2bShot: 0.012,
    // version 3 (energy): drain per second on the floor, bench / break recovery, morale
    v3: { drain: 0.024, residual: 0.6,   // residual: share of the drain that stays until overnight recovery
       stamina: [1.4, 0.8], loadMax: 0.3, ageFrom: 30, agePerYear: 0.02, longStint: 480, longStintMult: 1.15,
      bench: 0.012, quarterBreak: 2, halftime: 6, timeout: 1, moraleShot: 0.006 }, talent: 0.5, leadEase: 0.003, fatigueDrain: 0.022, benchRecover: 0.05, foulRate: 1,
    // version 6: deflections take over most steals — the pre-shot turnover roll and its steal share drop
    v6: { turnover: 0.07, stealShare: 0.32 },
    // version 10: technical fouls, rolled after a called personal foul (per foul).
    // Tuned with tools/validate-technicals.js to about 0.3 technicals per team per game
    // (NBA 2024-25: 0.1–0.7 by team, mean ~0.3), about a fifth of them on coaches, and
    // rare two-technical ejections.
    // second: a player already holding one technical is more careful (and given more rope).
    // double (version 11): share of player technicals that are a double technical with the
    // player he fouled (or who drew the charge): both are charged, no free throws.
    // version 12: shot blocking. base: block chance for a league-average set of defenders
    // (norm = their contribution); rp: rim-protector curve (Blocks / 60) ^ exp, which decides
    // who gets the block; def: the shooter's own defender counts this much more than the help
    // inside; team: how far the block chance follows the group (strength ^ team), so an
    // elite blocker lifts a team's total without the swings his share of the credit has.
    v12: { base: { rim: 0.109, close: 0.083, mid: 0.029, long: 0.019, corner3: 0.014, three: 0.014, deep3: 0.01, heave: 0 },
      exp: 4.6, def: 1.6, insideNorm: 6.6, jumperNorm: 1.0, team: 0.25, dunk: 0.45, cap: 0.3,
      make: { rim: 1.035, close: 1.035 } },     // more blocks inside: unblocked shots there keep the same FG%
    // version 13: dead-ball turnovers, as shares of all turnover() calls (bad pass and lost
    // ball keep their 78%). who: 'use' = usage-weighted, 'big' = bigs, 'team' = team turnover.
    v13: { kinds: [
        ['traveling', 0.065, 'use'], ['step out of bounds', 0.035, 'use'], ['out of bounds', 0.03, 'use'],
        ['3-second violation', 0.025, 'big'], ['double dribble', 0.014, 'use'], ['backcourt violation', 0.014, 'use'],
        ['carrying', 0.01, 'use'], ['offensive goaltending', 0.01, 'big'], ['8-second violation', 0.008, 'team'],
        ['5-second inbound violation', 0.005, 'use'], ['5-second closely guarded violation', 0.004, 'use']],
      lane: 0.006 },                        // offensive lane violation, per missed last free throw
    // version 14: in-game injuries. rate: per player-second on the floor (NBA game-loss injuries:
    // 6.9 / 6.2 / 2.8 per 10,000 player-minutes in preseason / regular season / playoffs),
    // scaled by fatigue and Durability. kinds: [code (scripts/injuries.js), weight, sided]; kept
    // here, not read from the catalog, so a stored game always replays the same.
    v14: { rate: { preseason: 6.9 / 600000, regular: 6.2 / 600000, playoffs: 2.8 / 600000 },
      energyFrom: 70, energyPer: 40, durabilityMid: 78, durabilitySpan: 22, norm: 1.22,
      kinds: [['ankle-sprain', 3.0, 1], ['knee-soreness', 0.9, 1], ['knee-sprain', 0.6, 1], ['patellar-tendinitis', 0.3, 1],
        ['torn-meniscus', 0.1, 1], ['torn-acl', 0.05, 1], ['hamstring-strain', 0.9, 1], ['groin-strain', 0.6, 1],
        ['hip-flexor-strain', 0.4, 1], ['quad-contusion', 0.4, 1], ['calf-strain', 0.5, 1], ['achilles-soreness', 0.3, 1],
        ['torn-achilles', 0.035, 1], ['foot-sprain', 0.4, 1], ['plantar-fasciitis', 0.2, 1], ['foot-fracture', 0.07, 1],
        ['back-spasms', 0.7, 0], ['lower-back-strain', 0.4, 0], ['concussion', 0.35, 0], ['nasal-fracture', 0.1, 0],
        ['wrist-sprain', 0.4, 1], ['finger-sprain', 0.5, 1], ['hand-fracture', 0.1, 1], ['shoulder-sprain', 0.35, 1]] },
    v10: { tech: 0.0075, coachTech: 0.003, volCenter: 40, volSpan: 30, discSpan: 40, second: 0.6, double: 0.15,
      close: 1.7, blowout: 1.5, offensive: 1.4, playoffs: 1.25 },
    // version 7: timeouts save some loose balls the defense would have stolen — a little more of the rest are steals
    v7: { stealShare: 0.38 },
    // version 16: ball movement and steals (see the version note above)
    v16: {
      // share of half-court rim finishes made without a pass, from a non-creator to a star creator (creation 0–1)
      selfRim: [0.08, 0.58], selfClose: [0.25, 0.75], standing: 0.45,   // a standing dunk is mostly a dump-off / lob / roll
      corner3: 0.97, three: 0.9, deep3: 0.62, mid: 0.68, long: 0.75, transition: 0.75,
      kick: 0.9,                                // a made shot right after a kick-out / swing pass is assisted this often
      handler: 1.5,                             // the possession's ball handler (who brought it up and runs the action) weighs × (1 + this)
      pickExp: 4,                               // the assist goes to the passers: (Pass / 55) ^ this (ratings are compressed by P.talent)
      resetPass: 4,                             // a called player's chance to move the ball on scales with (Pass / league mean) ^ this
      kickCatch: [0.5, 0.45],                   // kick-out jumper caught and fired: base + catch-and-shoot tendency share
      passing: { pass: 62, exp: 0.6, pf: 38, pfSpan: 0.25, iq: 60, iqSpan: 0.1, min: 0.75, max: 1.2 },   // the passers on the floor (league means)
      kickShooter: 0.4,                          // after a kick, the next look leans to the better shooters (× this per 30 points of 3PT)
      steal: { base: 0.66, span: 0.012, min: 0.4, max: 0.85, strip: 3 }  // stealable turnover → steal; the handler's man on a lost ball
    },
    // version 18: guard production (see the version note above)
    v18: {
      usage: { base: 0.55, passFirst: 320, iso: 260, create: 0.35 },   // base + (100 − pass-first) / passFirst + iso / iso + create × creation()
      fit: { three: { PG: 1.35 }, rim: { PG: 1.3 }, post: {}, mid: { PG: 1.2 } },   // position fit overrides (PLAYBOOK.positionFit: PG 1.2 / 1.1 / 0.2 / 1.0)
      resetCreate: 0.7,                     // a rim / mid call: the target's reset weight × (1 − this × creation())
      handle: 0.002,                        // make-% per (compressed) point of Ball Handling over 62 on a self-created look
      drive: { handle: 0.6, speed: 0.4 },   // a drive's handle rating: this mix of Ball Handling and Speed
      reb: { C: 1.7, PF: 1.45, SF: 1, SG: 0.9, PG: 0.8 }   // rebound share weights by position (version 17: SG 0.75, PG 0.62)
    },
    // version 19: center production (see the version note above)
    v19: {
      // position fit overrides on top of version 18 (playbook rim: C 0.9, PF 1.0; version 18 PG three 1.35, mid 1.2): the roll man
      // takes some of the handler's rim calls, so point guards get a little more of the jumpers back
      fit: { three: { PG: 1.5 }, rim: { C: 1.3, PF: 1.15 }, post: {}, mid: { PG: 1.35 } },
      lob: { C: 3.5, PF: 2.5, SF: 1.2, SG: 0.8, PG: 0.5 },                 // lob share × this for a player who can dunk (ASSIST.lob; others unchanged)
      // roll man: a rim call ends at the rolling screener with base × handler's pick-and-roll tendency / 100
      // (scaled down when the floor's screeners add up to less than full); screener weight = ((100 − pnrHandler) / 100)² × pos × finishing / 60
      roll: { base: 0.25, full: 0.8, pos: { C: 1.5, PF: 1, SF: 0.4, SG: 0.15, PG: 0.1 } }
    },
    // version 20: star usage (see the version note above)
    v20: { usageExp: 5.5,   // usage() rating-curve exponent (versions 1–19: 3)
      cap: 1.6, capSoft: 0.3 },  // weight over cap × the floor's average counts only capSoft
    // version 21: shooting calibration (see the version note above)
    v21: { make: { rim: -0.012, close: -0.015, mid: -0.018, long: -0.018, corner3: -0.028, three: -0.028, deep3: -0.028, heave: 0 },   // added to the make chance
      three: 1.4,                  // the three's weight in the play call and the shot choice
      foul: 1.15,                  // shooting-foul rate
      block: 1.07,                 // block chance (fewer shots inside: keeps the league's blocks a game)
      attention: { from: 1.2, per: 0.07, zones: { rim: 1, close: 1 } } },
    // version 23: shot quality (scripts/shot-quality.js holds the contest model); make-chance base shift per zone
    // (balances the removed defender / coach / transition terms so the league shoots as at version 22)
    v23: { make: { rim: -0.005, close: -0.005, mid: 0.005, long: -0.005, corner3: 0.013, three: -0.001, deep3: -0.001, heave: 0 }, lateClock: 0.015, rhythm: 0.01 },  // help defense: inside make − per × (usage share over from)
    // version 22: pace (see the version note above)
    v22: { halfCourt: 0.97 },      // half-court possession length × this
    // version 24: defensive actions (see the version note above). base: latent contest shift per shot group (keeps the
    // league's contest mix at version 23's); tov: the pre-shot turnover chance × this (with the man's pressure term);
    // defl: deflection-chance multipliers apply, normed by this; charge: share of offensive fouls that are charges
    v24: { base: { inside: 0.04, mid: 0.08, three: -0.14 }, tov: 0.95, defl: 0.93, charge: 0.7 },
    // version 25 (post-rebound decisions): early offense's length (× (98 / pace)) and play call; the strip's shot
    // comes this fast; halfCourt: × a half-court possession's length (keeps the league's pace with early offense);
    // tov: × the pre-shot turnover chance (the hit-ahead and strip turnovers are new)
    v27: { halfCourt: 0.995 },   // version 27: the end-of-period clock holds the ball longer (milk, the last shot); league pace stays where v26 had it
    v25: { early: { dur: [6, 15], play: { three: 1.12, rim: 1.2, post: 0.55, mid: 0.9 } }, strip: [0.5, 1.5], halfCourt: 1.017, tov: 1.02 }
  };

  /* League Simulation Tendencies tuning (see tz()): pace scales a half-court possession's length by
     (100 / pace) ^ paceHalf and transition by ^ paceTrans (the fixed parts of a possession — the ball in the air,
     free throws, inbounds — don't scale, so the half-court part scales a little more than linearly); the fast-break
     chance follows the pace by ^ paceFb, times the Fast Break Tendency. */
  var TZ = { paceHalf: [1.6, 1.18], paceTrans: 0.5, paceFb: 0.5 };   // paceHalf: [slower than 100, faster]
  function fastBreak(st, p) {
    if (!tzOn(st, 'fb') && !tzOn(st, 'pace')) return p;
    return clamp(p * tz(st, 'fb') * Math.pow(tz(st, 'pace') / 100, TZ.paceFb), 0, 0.95);
  }

  /* --- Possession pipeline weights (version 2) ------------------------------------
     Stage 1 — Play creation (coach's Offensive System): the system rolls the
       possession's goal (three / rim / post / mid) and picks the target by
       usage × how well his position fits that play.
     Stage 2 — Play resolution (player tendencies): the target shoots, resets
       (passes out — the play is re-rolled for someone else), attacks for
       contact, or pulls up for a floater, by his own tendencies.
     Conflict: if the play clashes with the target's tendency for it, a
       Basketball IQ / Discipline check: pass → reset; fail → he forces his
       own best natural play with a spacing penalty.
     All numbers below are placeholders meant to be tuned. */
  var PLAYBOOK = {
    // Stage 1: how game situations bend the coach's play weights
    situation: {
      transition: { three: 1.25, rim: 2.2, post: 0.3, mid: 0.6 },
      lateClock:  { three: 1.3, rim: 0.8, post: 0.7, mid: 1.35 },
      afterKick:  { three: 1.6, rim: 0.7, post: 0.6, mid: 1.0 }      // the ball just got kicked out of a drive
    },
    // Stage 1: target choice = usage × position fit for the play
    positionFit: {
      three: { PG: 1.2, SG: 1.35, SF: 1.15, PF: 0.75, C: 0.35 },
      rim:   { PG: 1.1, SG: 1.0, SF: 1.1, PF: 1.0, C: 0.9 },
      post:  { PG: 0.2, SG: 0.3, SF: 0.7, PF: 1.4, C: 1.75 },
      mid:   { PG: 1.0, SG: 1.15, SF: 1.1, PF: 0.9, C: 0.6 }
    },
    clashBelow: 22,                 // tendency (0–100) for the play under which it "clashes" with the player
    iqCheck: { base: 0.4, iq: 0.012, discipline: 0.008, min: 0.1, max: 0.95 },  // chance he passes instead of forcing
    forcePenalty: 0.05,             // make-% lost when forcing his own play (broken spacing)
    systemLook: 0.02,               // make-% gained on a shot the system created for him (cleaner look)
    // Stage 2: resolution weights (multiplied by the player's tendencies)
    resolve: { shoot: 1.0, reset: 0.5, drawFoul: 0.16, floater: 0.55 },
    drawFoulBoost: 1.9,             // shooting-foul chance × this when attacking for contact
    drawFoulPenalty: 0.03,          // …at a small cost in make-%
    kickAssist: 0.85,               // a shot right after a reset is assisted this often (if it goes in)
    reset: { maxPerPossession: 2, seconds: [2, 4], minPeriodClock: 10 },   // no resets in a period's last 10 s
    durationScale: 1.0              // initial possession length × this (resets then spend more of the clock)
  };

  /* --- seeded RNG (state is a plain number: saved and restored exactly) -------- */
  function hashSeed(str) { var h = 2166136261 >>> 0; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
  function rand(st) {                                  // mulberry32
    st.rng = (st.rng + 0x6D2B79F5) >>> 0;
    var t = st.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function chance(st, p) { return rand(st) < p; }
  function between(st, a, b) { return a + rand(st) * (b - a); }
  function pickWeighted(st, items, wfn) {
    var tot = 0, ws = items.map(function (x) { var w = Math.max(0, wfn(x)); tot += w; return w; });
    if (tot <= 0) return items[0];
    var r = rand(st) * tot;
    for (var i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; }
    return items[items.length - 1];
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  /* League Simulation Tendencies (scripts/sim-tendencies.js), stored in the snapshot as st.tz (only the
     non-neutral ones). tz(st, k) is 1 (pace: 100) when unset, and every use below multiplies by it at
     ONE place, so a neutral league plays exactly the calibrated engine and draws the same numbers. */
  function tz(st, k) { var o = st.tz; return o && typeof o[k] === 'number' ? o[k] : k === 'pace' ? 100 : 1; }
  function tzOn(st, k) { return !!(st.tz && typeof st.tz[k] === 'number'); }
  // shape a play / zone call's weights: inside (rim, post or close) and midrange among the twos, then the
  // three's share of the whole call × its multiplier (the twos fill the rest). w = { three, rim, mid, post | close | long }
  function shapeShots(st, w, inside, mids) {
    if (!st.tz) return w;
    inside.forEach(function (k) { if (w[k] != null) w[k] *= tz(st, 'ins'); });
    mids.forEach(function (k) { if (w[k] != null) w[k] *= tz(st, 'mid'); });
    if (tzOn(st, 't3') || tzOn(st, 'ins') || tzOn(st, 'mid')) {
      var two = 0, all3 = w.three, base = 0;
      Object.keys(w).forEach(function (k) { if (k !== 'three' && k.charAt(0) !== '_') two += w[k]; });
      // the three's share before the two-point settings moved the twos (its own setting decides it)
      base = w.__base3 != null ? w.__base3 : all3 / (all3 + two || 1);
      var s3 = Math.min(0.97, base * tz(st, 't3'));
      w.three = two > 0 ? s3 / (1 - s3) * two : (s3 > 0 ? 1 : 0);
    }
    delete w.__base3;
    return w;
  }

  /* --- setup ---------------------------------------------------------------------- */

  function shortName(p) { return (p.firstName ? p.firstName.charAt(0) + '. ' : '') + p.lastName; }

  function teamSide(save, teamId, home) {
    var t = save.teams.filter(function (x) { return x.id === teamId; })[0];
    var players = save.players.filter(function (p) { return p.teamId === teamId; });
    var lu = (save.lineups || {})[teamId] || {};
    // injured players sit out; an injured starter's spot is filled for this game only (scripts/injuries.js)
    var gr = Injuries() ? Injuries().gameRoster(save, teamId) : null;
    if (gr && gr.out.length) { players = gr.players; lu = gr.starters; }
    var starterIds = ['PG', 'SG', 'SF', 'PF', 'C'].map(function (k) { return lu[k]; }).filter(Boolean);
    var coach = Coaches() && save.coaches ? Coaches().forTeam(save, teamId) : null;
    var mods = coach ? Coaches().gameModifiers(coach) : null;
    // rotation order: starters, then the bench as the coach ranks it
    var bench = players.filter(function (p) { return starterIds.indexOf(p.id) === -1; })
      .sort(function (a, b) { return (coach ? Coaches().minutesScore(coach, b) - Coaches().minutesScore(coach, a) : b.overall - a.overall) || a.id.localeCompare(b.id); });
    var order = starterIds.map(function (id) { return players.filter(function (p) { return p.id === id; })[0]; }).filter(Boolean).concat(bench);
    var rotation = coach ? Coaches().rotationSize(coach) : 9;
    var raw = [36, 34, 33, 32, 31, 26, 22, 18, 13, 9, 6].map(function (m, i) { return i < rotation ? m : i < rotation + 1 ? 4 : 0; });
    var rawSum = raw.reduce(function (x, y) { return x + y; }, 0);
    // the minute pool is 5 × the league's regulation length (240 for 12-minute quarters)
    var targets = raw.map(function (m) { return m * 5 * 4 * quarterMinutes(save.league.rules) / rawSum; });
    // A saved rotation (Rotations tab) replaces the coach's default: its minutes,
    // units, foul-trouble and garbage-time settings travel in the game snapshot
    var R = Rotations() ? Rotations().forEngine(save, teamId) : null, rot = null;
    // a saved rotation that counts on an injured player: his spot and minutes are covered from the
    // user's own rotation for this game (HDRotations.coverInjuries); only when the healthy roster
    // can't cover it does the staff's recommendation take over. Pregame setup: nothing here draws
    // on st.rng, and a finished game replays from its stored snapshot.
    if (R && gr && gr.out.length) R = Rotations().coverInjuries ? Rotations().coverInjuries(save, teamId, R, gr.out.map(function (p) { return p.id; })) : null;
    // No saved rotation: the coaching staff's recommendation for this game
    // (energy, back-to-backs, phase, game length) instead of a fixed preset
    if (!R && Rotations() && Rotations().recommend && starterIds.length === 5) {
      var rec = Rotations().recommend(save, teamId);
      var byId0 = {}; players.forEach(function (p) { byId0[p.id] = p; });
      order = starterIds.map(function (id) { return byId0[id]; }).filter(Boolean).concat(players.filter(function (p) { return starterIds.indexOf(p.id) === -1; })
        .sort(function (a, b) { return (rec.minutes[b.id] || 0) - (rec.minutes[a.id] || 0) || b.overall - a.overall || a.id.localeCompare(b.id); }));
      targets = order.map(function (p) { return rec.minutes[p.id] || 0; });
    }
    if (R) {
      var byId = {}; players.forEach(function (p) { byId[p.id] = p; });
      order = R.starters.map(function (id) { return byId[id]; }).concat(players.filter(function (p) { return R.starters.indexOf(p.id) === -1; })
        .sort(function (a, b) { return (R.minutes[b.id] || 0) - (R.minutes[a.id] || 0) || b.overall - a.overall || a.id.localeCompare(b.id); }));
      targets = order.map(function (p) { return R.minutes[p.id] || 0; });
      var ix = function (id) { return order.indexOf(byId[id]); };
      var sec = {};
      order.forEach(function (p, i) { var ps = R.positions[p.id]; if (ps && ps.secondary && ps.secondary !== p.position) sec[i] = ps.secondary; });
      rot = { bench: R.bench.map(ix), closing: R.closing.map(ix), foulShift: Rotations().foulShift(R.foulAggression),
        garbage: { on: R.garbage.enabled ? 1 : 0, margin: R.garbage.margin, sec: R.garbage.minutes * 60 }, sec: sec };
    }
    return {
      id: teamId, abbr: t.abbreviation, name: t.fullName, logo: t.logo, color: t.colors.primary, home: home, rot: rot,
      coach: (function () {
        var base = mods ? { pace: mods.possessionsPer48, off: mods.offensiveEfficiency, def: mods.defensiveEfficiency, tov: mods.turnoverRate } : { pace: 98, off: 1, def: 1, tov: 1 };
        var sys = Coaches() && Coaches().offenseSystem ? Coaches().offenseSystem(coach) : null;
        if (sys) { base.sys = sys.weights; base.move = sys.ballMovement; base.sysName = sys.name; }
        if (Coaches() && Coaches().lateGame) base.late = Coaches().lateGame(coach);   // { foul, up3 } (version 5)
        if (Coaches() && Coaches().garbageTime) base.gt = Coaches().garbageTime(coach).early;   // 1–100 (version 17)
        if (Coaches() && Coaches().timeoutAggression) base.to = Coaches().timeoutAggression(coach);   // { aggr, clutch } (version 7)
        if (mods && typeof mods.technicalFouls === 'number') base.tech = mods.technicalFouls;          // Discipline: 0.5..1.5 (version 10)
        if (coach && Coaches().defenseSystem) {                                                      // version 23: scheme and the two tactical ratings
          base.dsys = Coaches().defenseSystem(coach).key; base.datt = coach.attributes.defense; base.oatt = coach.attributes.offense;
        }
        if (coach && Coaches().zoneDefense) { var zd = Coaches().zoneDefense(coach); base.zone = { rate: zd.rate, kind: zd.kind }; }   // version 30
        if (coach && Coaches().fullCourtPress) base.fcp = { rate: Coaches().fullCourtPress(coach).rate };   // version 31
        if (coach && Coaches().boxAndOne) base.b1 = { rate: Coaches().boxAndOne(coach).rate };               // version 32

        return base;
      })(),
      players: order.map(function (p, i) {
        return {
          id: p.id, name: (p.firstName + ' ' + p.lastName), short: shortName(p), pos: p.position, ovr: p.overall,
          a: p.attributes, ten: p.tendencies || (Tend() ? Tend().generate(p, 'engine') : {}), m: p.mental || {}, tr: p.traits || {},
          starter: i < 5, target: (targets[i] || 0) * 60, h: p.heightIn, vol: p.traits && typeof p.traits.volatility === 'number' ? p.traits.volatility : null,
          cond: [p.condition && typeof p.condition.energy === 'number' ? p.condition.energy : 100, p.condition && typeof p.condition.morale === 'number' ? p.condition.morale : 60, p.age || 26]
        };
      })
    };
  }

  // version 6 adds deflections (defl); older games never counted them
  function emptyStats(v) {
    var s = { sec: 0, pts: 0, fg: 0, fga: 0, tp: 0, tpa: 0, ft: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, pm: 0 };
    if (v >= 6) s.defl = 0;
    if (v >= 10) s.tf = 0;        // technical fouls (not personal fouls)
    return s;
  }

  /**
   * Pregame state for a scheduled game. Rosters, lineups and ratings are
   * copied, so the game is self-contained and resumable.
   */
  /* Pregame snapshot: everything the engine reads, packed small. A game is
     fully determined by its snapshot, so a finished game's play-by-play can
     be rebuilt exactly by replaying it (see HDGameLog). */
  var ATTR_KEYS = ['agility', 'ballHandling', 'blocks', 'defensiveRebounding', 'dunk', 'durability', 'freeThrow', 'interiorDefense', 'layups', 'lowPost',
    'midRange', 'offensiveRebounding', 'pass', 'perimeterDefense', 'speed', 'stamina', 'steal', 'strength', 'threePoint', 'vertical'];
  var TEN_KEYS = ['threePoint', 'catchShoot', 'deepRange', 'drive', 'rimAttack', 'floater', 'midRange', 'postUp', 'flashyDunk', 'passFirst', 'driveKick',
    'pnrHandler', 'transition', 'riskyPass', 'iso', 'onBallPressure', 'gamble', 'helpBlock', 'chargeDraw', 'crashGlass', 'boxOut', 'clutch', 'foulCaution', 'hotHand'];
  var MENT_KEYS = ['iq', 'clutch', 'defConsistency', 'discipline'];
  function vals(o, keys) { return keys.map(function (k) { return o && typeof o[k] === 'number' ? o[k] : null; }); }
  function obj(arr, keys) { var o = {}; keys.forEach(function (k, i) { if (arr[i] != null) o[k] = arr[i]; }); return o; }

  // League game length (HDDynasty.gameLength is the authority: same ranges and defaults).
  // Every game snapshots its own periodSec / otSec, so a change never touches a game
  // already in progress or finished.
  function quarterMinutes(rules) { var q = Number(rules && rules.quarterMinutes); return q >= 1 && q <= 12 && q === Math.floor(q) ? q : 12; }
  function overtimeMinutes(rules) { var m = Number(rules && rules.overtimeMinutes); return m >= 1 && m <= 5 && m === Math.floor(m) ? m : 5; }

  // version 15: the team's medical factor (HDTeamOps), 1 when the save has no team operations
  function medFactor(save, teamId) {
    var T = typeof module === 'object' && module.exports ? require('./team-ops.js') : (typeof self !== 'undefined' ? self.HDTeamOps : null);
    var f = T && save.teamOps ? T.injuryRisk(save, teamId) : 1;
    return Math.round(f * 1000) / 1000;
  }
  // league Simulation Tendencies (scripts/sim-tendencies.js): null when all neutral, so the snapshot is as before
  function tendConfig(rules) {
    var T = typeof module === 'object' && module.exports ? require('./sim-tendencies.js') : (typeof self !== 'undefined' ? self.HDSimTendencies : null);
    return T ? T.engineConfig(rules) : null;
  }
  // A league game's starting RNG state; a salt gives another, equally natural stream (Commissioner Mode's forced outcomes)
  function gameSeed(save, game, salt) {
    return hashSeed('game:' + (save.seed != null && save.seed !== '' ? String(save.seed) : save.id) + ':' + game.id + ':' + (salt || ''));
  }
  function snapshot(save, game, opts) {
    opts = opts || {};
    var rules = save.league.rules || {};
    var qMin = quarterMinutes(rules);
    return {
      v: VERSION, tz: tendConfig(rules) || undefined, gameId: game.id, seasonYear: game.seasonYear, phase: game.phase, date: game.date,
      rng: gameSeed(save, game, opts.seedSalt),
      rules: { periods: 4, periodSec: qMin * 60, otSec: overtimeMinutes(rules) * 60, shotClock: Number(rules.shotClock) || 24, orbReset: 14, foulLimit: Number(rules.foulLimit) || 6, bonus: 5 },
      teams: [teamSide(save, game.awayId, false), teamSide(save, game.homeId, true)].map(function (t) {
        // second night of a back-to-back (no rest): the team starts a little tired
        var cx = Sched() && Sched().context && game.phase !== 'play-in' ? Sched().context(save, game, t.id) : null;
        return { id: t.id, abbr: t.abbr, name: t.name, logo: t.logo, color: t.color, home: t.home, coach: t.coach, rot: t.rot || undefined,
          tired: cx && cx.backToBack === 'second' ? 1 : 0, med: medFactor(save, t.id),
          players: t.players.map(function (p) {
            return packPlayer(p);
          }) };
      })
    };
  }

  function packPlayer(p) {
    // [11] height in inches (version 6: deflections; absent from older snapshots)
    // [12] temperament (traits.volatility, version 10: technical fouls; absent from older snapshots)
    return [p.id, p.name, p.short, p.pos, p.ovr, p.starter ? 1 : 0, Math.round(p.target), vals(p.a, ATTR_KEYS), vals(p.ten, TEN_KEYS), vals(p.m, MENT_KEYS), p.cond,
      typeof p.h === 'number' ? p.h : null, typeof p.vol === 'number' ? p.vol : null];
  }

  /**
   * Snapshot for a game between custom rosters (All-Star Weekend):
   *   spec = { id, seasonYear, phase, date, seed, rules: { quarterMinutes, foulLimit, … },
   *            teams: [{ id, abbr, name, logo, color, coach: { pace, off, def, tov },
   *                      players: [player…] (starters first), minutes: [per player] }] (away, home) }
   * Neutral floor; the same engine, replay and box score as league games.
   */
  function snapshotCustom(spec) {
    var R = spec.rules || {}, qMin = Number(R.quarterMinutes) || 12;
    return {
      v: VERSION, gameId: spec.id, seasonYear: spec.seasonYear, phase: spec.phase || 'exhibition', date: spec.date,
      rng: hashSeed('custom:' + spec.seed + ':' + spec.id),
      rules: { periods: 4, periodSec: qMin * 60, otSec: Number(R.otSeconds) || 300, shotClock: Number(R.shotClock) || 24, orbReset: 14, foulLimit: Number(R.foulLimit) || 6, bonus: 5, foulRate: Number(R.foulRate) || 1,
        intentional: R.intentionalFouls === false ? 0 : 1 },
      // All-Star injury risk (scripts/all-star-rules.js gameRules): a share of the regular-season in-game rate; absent or 0 = none
      asInj: Number(R.injuries) > 0 ? Number(R.injuries) : undefined,
      teams: spec.teams.map(function (t) {
        return { id: t.id, abbr: t.abbr, name: t.name, logo: t.logo, color: t.color, home: false, coach: t.coach || { pace: 98, off: 1, def: 1, tov: 1 }, tired: 0,
          players: t.players.map(function (p, i) {
            return packPlayer({ id: p.id, name: p.firstName + ' ' + p.lastName, short: shortName(p), pos: p.position, ovr: p.overall,
              a: p.attributes, ten: p.tendencies || (Tend() ? Tend().generate(p, 'engine') : {}), m: p.mental || {}, starter: i < 5, target: (t.minutes[i] || 0) * 60, h: p.heightIn,
              vol: p.traits && typeof p.traits.volatility === 'number' ? p.traits.volatility : null,
              cond: [p.condition && typeof p.condition.energy === 'number' ? p.condition.energy : 100, p.condition && typeof p.condition.morale === 'number' ? p.condition.morale : 60, p.age || 26] });
          }) };
      })
    };
  }

  /** Fresh pregame state from a snapshot (identical every time). */
  function restore(snap) {
    var teams = snap.teams.map(function (t) {
      return { id: t.id, abbr: t.abbr, name: t.name, logo: t.logo, color: t.color, home: t.home, coach: t.coach, tired: t.tired || 0, rot: t.rot || null,
        med: snap.v >= 15 && typeof t.med === 'number' && t.med > 0 ? t.med : 1,
        players: t.players.map(function (r) {
          var o = { id: r[0], name: r[1], short: r[2], pos: r[3], ovr: r[4], starter: !!r[5], target: r[6], a: obj(r[7], ATTR_KEYS), ten: obj(r[8], TEN_KEYS), m: obj(r[9], MENT_KEYS) };
          if (snap.v >= 3) { var c = r[10] || [100, 60, 26]; o.e0 = c[0]; o.mo = c[1]; o.age = c[2]; }
          if (typeof r[11] === 'number') o.h = r[11];
          if (typeof r[12] === 'number') o.vol = r[12];
          return o;
        }) };
    });
    if (snap.v >= 3) teams.forEach(function (t, ti) { t.players.forEach(function (p, pi) { p.ti = ti; p.pi = pi; }); });
    var R = snap.rules;
    return {
      v: snap.v, gameId: snap.gameId, seasonYear: snap.seasonYear, phase: snap.phase, date: snap.date, rng: snap.rng, asInj: snap.asInj || 0,
      tz: snap.tz ? JSON.parse(JSON.stringify(snap.tz)) : undefined,
      rules: { periods: R.periods, periodSec: R.periodSec, otSec: R.otSec, shotClock: R.shotClock, orbReset: R.orbReset, foulLimit: R.foulLimit, bonus: R.bonus, foulRate: R.foulRate || 1,
        intentional: R.intentional !== 0 },
      teams: teams,
      period: 0, clock: 0, shotClock: R.shotClock, poss: 0, arrow: 0, possId: 0, status: 'pregame', done: false,
      score: [0, 0], periodScores: [[], []], teamFouls: [0, 0], timeouts: [7, 7], lastTimeoutRun: [0, 0],
      on: [[0, 1, 2, 3, 4], [0, 1, 2, 3, 4]],
      energy: teams.map(function (t) { return t.players.map(function (p) { return snap.v >= 3 && typeof p.e0 === 'number' ? p.e0 : 100; }); }),
      resid: snap.v >= 3 ? teams.map(function (t) { return t.players.map(function () { return 0; }); }) : undefined,
      stats: teams.map(function (t) { return t.players.map(function () { return emptyStats(snap.v); }); }),
      played: teams.map(function (t) { return t.players.map(function (p, i) { return i < 5; }); }),
      out: teams.map(function (t) { return t.players.map(function () { return false; }); }),
      injured: snap.v >= 14 ? teams.map(function (t) { return t.players.map(function () { return null; }); }) : undefined,
      ir: snap.v >= 14 ? hashSeed('inj:' + snap.gameId + ':' + snap.rng) : undefined,
      coachTech: snap.v >= 10 ? [0, 0] : undefined,
      stint: teams.map(function (t) { return t.players.map(function () { return 0; }); }),
      extra: { paint: [0, 0], fastBreak: [0, 0], second: [0, 0], bench: [0, 0], offTO: [0, 0], largest: [0, 0], leadChanges: 0, ties: 0, teamReb: [0, 0], lastLeader: null },
      ctx: { transition: false, second: false, offTO: false, run: [0, 0] },
      events: [], seq: 0, runLog: snap.v >= 7 ? [] : undefined,
      nr: snap.v >= 4 ? hashSeed('pbp:' + snap.gameId + ':' + snap.rng) : undefined,
      snapshot: snap
    };
  }

  /** Pregame state for a scheduled game (rosters, lineups, ratings frozen). */
  function create(save, game, opts) { return restore(snapshot(save, game, opts)); }

  /* --- event helpers ----------------------------------------------------------------- */

  function key(t, i) { return t + ':' + i; }
  function plr(st, t, i) { return st.teams[t].players[i]; }
  function emit(st, e) {
    e.s = ++st.seq; e.p = st.period; e.c = Math.max(0, Math.round(st.clock * 10)); e.sc = Math.max(0, Math.round(st.shotClock));
    e.pos = st.possId; e.a = st.score[0]; e.h = st.score[1];
    st.events.push(e);
    return e;
  }

  function addPoints(st, t, pts, shooterIdx, flags) {
    st.score[t] += pts;
    var ps = st.periodScores[t];
    ps[st.period - 1] = (ps[st.period - 1] || 0) + pts;
    st.on[t].forEach(function (i) { st.stats[t][i].pm += pts; });
    st.on[1 - t].forEach(function (i) { st.stats[1 - t][i].pm -= pts; });
    var x = st.extra;
    if (flags.paint) x.paint[t] += pts;
    if (st.ctx.transition) x.fastBreak[t] += pts;
    if (st.ctx.second) x.second[t] += pts;
    if (st.ctx.offTO) x.offTO[t] += pts;
    if (!plr(st, t, shooterIdx).starter) x.bench[t] += pts;
    var diff = st.score[0] - st.score[1];
    if (diff > 0) x.largest[0] = Math.max(x.largest[0], diff); else if (diff < 0) x.largest[1] = Math.max(x.largest[1], -diff);
    var leader = diff > 0 ? 0 : diff < 0 ? 1 : null;
    if (leader === null) x.ties++;
    else if (x.lastLeader !== null && leader !== x.lastLeader) x.leadChanges++;
    if (leader !== null) x.lastLeader = leader;
    st.ctx.run[t] += pts; st.ctx.run[1 - t] = 0;
    if (st.v >= 7) { st.runLog.push([t, pts]); if (st.runLog.length > 30) st.runLog.shift(); }   // runs (timeouts)
  }

  /* --- ratings in context ---------------------------------------------------------------- */

  // Ratings are compressed toward the league middle by P.talent so huge rating gaps
  // produce NBA-like (not absurd) gaps in results
  // The state being stepped (set by step): version-3 attributes read the player's current energy
  var CUR = null;
  function attr(p, k) {
    var v = p.a && typeof p.a[k] === 'number' ? p.a[k] : 50;
    if (CUR && CUR.v >= 3 && p.ti != null && Energy()) v = Energy().effective(v, k, CUR.energy[p.ti][p.pi]);   // effective (fatigued) rating
    return 60 + (v - 60) * P.talent;
  }
  function ten(p, k) { return p.ten && typeof p.ten[k] === 'number' ? p.ten[k] : 50; }
  function ment(p, k) { return p.m && typeof p.m[k] === 'number' ? p.m[k] : 50; }
  // versions 1–2: a blanket fatigue multiplier; version 3 applies fatigue through effective attributes instead (never both)
  function fatigue(st, t, i) { return st.v >= 3 ? 1 : 0.93 + 0.07 * st.energy[t][i] / 100; }
  function clutchTime(st) { return st.period >= 4 && st.clock <= 300 && Math.abs(st.score[0] - st.score[1]) <= 6; }

  /* --- substitutions ------------------------------------------------------------------ */

  var GROUP = { PG: 'G', SG: 'G', SF: 'W', PF: 'B', C: 'B' };
  function elapsedFrac(st) {
    var total = st.rules.periods * st.rules.periodSec;
    var done = Math.min(st.period - 1, st.rules.periods) * st.rules.periodSec + (st.period <= st.rules.periods ? st.rules.periodSec - st.clock : 0);
    return clamp(done / total, 0, 1);
  }
  function foulTrouble(st, t, i) {
    var f = st.stats[t][i].pf, lim = st.rules.foulLimit, rot = st.teams[t].rot;
    var sh = rot ? rot.foulShift : 0;            // Rotations: conservative sits a foul earlier, aggressive up to two later
    if (st.period >= 4 && st.clock < 360) return sh >= 1 ? false : f >= lim - 1 && st.clock > 120;
    var allowed = { 1: lim - 4 + sh, 2: lim - 3 + sh, 3: lim - 2 + sh }[st.period];
    return allowed != null && f >= Math.min(allowed, lim - 1);
  }
  // Minutes-owed rotation: at a dead ball the coach brings in whoever is
  // most owed minutes (role target, energy, fouls, game situation), with
  // hysteresis so players get real stints instead of constant churn.
  function subScore(st, t, i, frac, sit) {
    var p = st.teams[t].players[i], s = st.stats[t][i];
    var owed = (p.target * Math.min(1, frac + 0.04) - s.sec) / 60;
    var sc = owed + (st.v >= 3 ? (st.energy[t][i] - 68) / 9 : (st.energy[t][i] - 80) / 6);   // v3 energy runs lower (residual fatigue): weigh it gentler
    if (foulTrouble(st, t, i)) sc -= 12;
    var rot = st.teams[t].rot;
    if (rot) {
      // the user's units: the closing lineup finishes close games; the second
      // unit is the preferred group when starters rest
      if (sit.crunch) sc += rot.closing.indexOf(i) !== -1 ? 30 : -30;
      else if (rot.bench.indexOf(i) !== -1 && !p.starter) sc += 2;
    } else if (sit.crunch) sc += (p.ovr - 70) / 2 + (p.starter ? 8 : 0);
    if (sit.garbage) sc += p.starter ? -30 : 6;
    return sc;
  }
  // version 17: is the game out of reach for team t's coach? (both coaches decide for themselves)
  // Out of reach: margin ≥ need, need = 8 + 5·√(minutes left of regulation, on a 48-minute scale)
  // shifted by his habit (early 100 → 6 sooner, 1 → 6 later) and +3 in the playoffs; only in the
  // last 18 minutes, never in overtime, never under a 12-point lead (FLOOR). The user's saved Rotations
  // trigger replaces the curve (margin, under this many minutes in the last quarter). Once on, it
  // stays on until the lead falls HOLD points under the line (never under FLOOR, or the user's margin
  // if smaller), so starters don't bounce back in for a garbage-time run.
  var GT = { from: 18, base: 8, slope: 5, coach: 6, playoffs: 3, hold: 8, floor: 12 };
  function garbageTime(st, t, margin) {
    if (!st.gt) st.gt = [false, false];
    var R = st.rules, team = st.teams[t], g = team.rot ? team.rot.garbage : null;
    if (st.period > R.periods) return (st.gt[t] = false);
    var need, live, floor = GT.floor;
    if (g) {
      if (!g.on) return (st.gt[t] = false);
      live = st.period === R.periods && st.clock < g.sec;
      need = g.margin;
      floor = Math.min(g.margin, GT.floor);
    } else {
      var left = (R.periods - st.period) * R.periodSec + st.clock;             // regulation seconds left
      var mins = left / (R.periods * R.periodSec) * 48;                         // on a 48-minute scale
      live = mins <= GT.from;
      var early = team.coach && typeof team.coach.gt === 'number' ? team.coach.gt : 50;
      need = GT.base + GT.slope * Math.sqrt(mins) - (early - 50) / 50 * GT.coach
        + (st.phase === 'playoffs' || st.phase === 'finals' || st.phase === 'play-in' ? GT.playoffs : 0);
      need = Math.max(GT.floor, need);
    }
    st.gt[t] = live && (margin >= need || (st.gt[t] && margin >= Math.max(floor, need - GT.hold)));
    return st.gt[t];
  }

  function substitutions(st, t, reason) {
    var team = st.teams[t];
    var frac = elapsedFrac(st);
    var margin = Math.abs(st.score[0] - st.score[1]);
    var g = team.rot ? team.rot.garbage : null;      // Rotations: the user's blowout trigger
    var sit = { garbage: st.v >= 17 ? garbageTime(st, t, margin)
        : g ? !!g.on && st.period >= st.rules.periods && st.clock < g.sec && margin >= g.margin : st.period >= st.rules.periods && st.clock < 360 && margin >= 18,
      crunch: st.period >= st.rules.periods && st.clock < 300 && margin <= 10 };
    var changed = false;
    for (var n = 0; n < 5; n++) {
      var bench = team.players.map(function (p, i) { return i; }).filter(function (i) {
        return st.on[t].indexOf(i) === -1 && !st.out[t][i] && (team.players[i].target > 0 || sit.garbage);
      });
      if (!bench.length) break;
      var worst = null, worstSc = Infinity;
      st.on[t].forEach(function (i, slot) {
        var stint = st.stats[t][i].sec - (st.stint[t][i] || 0);
        var must = st.out[t][i];
        var leavable = must || stint >= 180 || st.energy[t][i] < 45 || foulTrouble(st, t, i) || sit.garbage || sit.crunch;
        if (!leavable) return;
        var sc = must ? -1e9 : subScore(st, t, i, frac, sit);
        if (sc < worstSc) { worstSc = sc; worst = slot; }
      });
      if (worst === null) break;
      var cur = st.on[t][worst], grp = GROUP[team.players[cur].pos];
      var fits = function (i) { return GROUP[team.players[i].pos] === grp || (team.rot && team.rot.sec[i] && GROUP[team.rot.sec[i]] === grp); };
      var scored = bench.map(function (i) { return { i: i, sc: subScore(st, t, i, frac, sit) + (fits(i) ? 2.5 : 0) }; })
        .sort(function (x, y) { return y.sc - x.sc || x.i - y.i; });
      var best = scored[0];
      if (!st.out[t][cur] && best.sc - 2.5 < worstSc + 3) break;     // not worth a change
      st.on[t][worst] = best.i;
      st.played[t][best.i] = true;
      st.stint[t][best.i] = st.stats[t][best.i].sec;
      emit(st, { t: 'sub', tm: t, p1: key(t, best.i), p2: key(t, cur), k: st.v >= 17 && sit.garbage && !st.out[t][cur] ? 'garbage time' : reason || '' });
      if (st.v >= 21 && st.out[t][cur]) (st.subFor = st.subFor || [{}, {}])[t][cur] = best.i;
      changed = true;
    }
    return changed;
  }

  /* --- shots ------------------------------------------------------------------------- */

  // Zone, distance and court coordinates are generated BEFORE the shot is resolved
  function shotLocation(st, zone) {
    var ang, d, x, y;
    if (zone === 'corner3') { d = between(st, 22, 23.4); var side = chance(st, 0.5) ? 1 : -1; x = side * Math.min(d, 22 + rand(st) * 0.9); y = Math.sqrt(Math.max(0, d * d - x * x)); }
    else {
      d = zone === 'rim' ? between(st, 0.5, 3.2) : zone === 'close' ? between(st, 3.2, 10) : zone === 'mid' ? between(st, 10, 16) :
        zone === 'long' ? between(st, 16, 23.6) : zone === 'three' ? between(st, 23.8, 27.5) : zone === 'deep3' ? between(st, 28, 34) : between(st, 40, 82);
      // long twos stay inside the arc; above-the-break threes stay off the corners
      ang = (zone === 'long' ? between(st, -1.15, 1.15) : between(st, -1.25, 1.25));
      x = d * Math.sin(ang); y = d * Math.cos(ang);
    }
    var value = (Math.abs(x) >= 22 && y <= 9) || Math.sqrt(x * x + y * y) >= 23.75 ? 3 : 2;
    return { zone: zone, d: Math.max(1, Math.round(Math.sqrt(x * x + y * y))), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, value: value };
  }

  function chooseZone(st, t, sh, opts) {
    if (opts.heave) return 'heave';
    var prof = Tend() ? Tend().simProfile({ tendencies: sh.ten }) : { shots: { rim: 0.3, floater: 0.1, post: 0.1, mid: 0.2, three: 0.3 }, shotType: { deepThree: 0.05 } };
    var w = { rim: prof.shots.rim * (opts.transition ? 2.6 : 1) * (opts.putback ? 20 : 1), close: prof.shots.floater + prof.shots.post * 0.9,
      mid: prof.shots.mid * 0.55, long: prof.shots.mid * 0.45, three: prof.shots.three * 1.35 };
    if (opts.lateClock) { w.long *= 1.4; w.three *= 1.3; w.rim *= 0.7; }
    if (st.v >= 21) w.three *= P.v21.three;
    if (st.v >= 30 && st.ctx.zone && !opts.putback && !opts.transition && ZoneD()) ZoneD().shots(w);   // version 30: against a zone
    if (st.tz) { w.__base3 = w.three / (w.rim + w.close + w.mid + w.long + w.three); shapeShots(st, w, ['rim', 'close'], ['mid', 'long']); }
    var z = pickWeighted(st, Object.keys(w), function (k) { return w[k]; });
    if (z === 'three') {
      var corner = ten(sh, 'catchShoot') / 100 * 0.45;
      z = chance(st, prof.shotType.deepThree) ? 'deep3' : chance(st, corner) ? 'corner3' : 'three';
    }
    return z;
  }

  function shotType(st, sh, loc, ctx) {
    var z = loc.zone;
    if (z === 'heave') return loc.d >= 60 ? 'full-court heave' : 'half-court heave';
    if (z === 'rim') {
      var canDunk = attr(sh, 'dunk') >= 60 && attr(sh, 'vertical') >= 50;
      var dp = clamp((attr(sh, 'dunk') - 50) / 60 + ten(sh, 'flashyDunk') / 250, 0.05, 0.85);
      if (tzOn(st, 'dnk')) dp = clamp(dp * tz(st, 'dnk'), 0, 0.95);                // league dunk tendency (only players who can dunk)
      var dunk = canDunk && chance(st, dp);
      if (ctx.strip) return dunk ? 'standing dunk' : 'layup';                     // version 25: right under the rim after the strip
      if (ctx.leak) return dunk ? 'fast-break dunk' : 'fast-break layup';           // version 26: the breakaway
      if (ctx.putback) return dunk ? 'putback dunk' : chance(st, 0.3) ? 'tip shot' : 'putback layup';
      if (ctx.transition) return dunk ? 'fast-break dunk' : 'fast-break layup';
      if (ctx.alley && canDunk) return chance(st, tzOn(st, 'dnk') ? clamp(0.75 * tz(st, 'dnk'), 0, 0.95) : 0.75) ? 'alley-oop dunk' : 'alley-oop layup';
      if (dunk) return chance(st, ten(sh, 'drive') / 120) ? 'driving dunk' : 'standing dunk';
      var r = rand(st);
      return r < 0.45 ? 'driving layup' : r < 0.7 ? 'layup' : r < 0.85 ? 'reverse layup' : 'finger roll layup';
    }
    if (z === 'close') {
      if (ctx.style === 'floater') return 'driving floater';
      if (ctx.style === 'post') { var pr = rand(st); return pr < 0.45 ? 'post hook' : pr < 0.75 ? 'turnaround jump shot' : 'hook shot'; }
      if (ten(sh, 'postUp') > 40 && chance(st, ten(sh, 'postUp') / 120)) return chance(st, 0.5) ? 'post hook' : 'hook shot';
      if (chance(st, ten(sh, 'floater') / 100)) return 'driving floater';
      return loc.d >= 7 ? 'turnaround jump shot' : 'hook shot';
    }
    if (z === 'mid' || z === 'long') {
      // version 16: a kick-out is usually caught and fired
      if (ctx.kick && chance(st, P.v16.kickCatch[0] + P.v16.kickCatch[1] * ten(sh, 'catchShoot') / 100)) return 'catch-and-shoot jumper';
      var pull = 1 - ten(sh, 'catchShoot') / 100;
      var r2 = rand(st);
      // league isolation: more of the jumpers are pulled up off the dribble; ball movement: more caught off a pass
      var pullT = tzOn(st, 'iso') ? Math.min(0.6, pull * 0.55 * tz(st, 'iso')) : pull * 0.55, am = Math.min(1, tz(st, 'ast'));
      if (ctx.lateClock && chance(st, 0.4)) return chance(st, 0.5) ? 'fadeaway jumper' : 'contested jump shot';
      if (r2 < pullT) return 'pull-up jump shot';
      if (r2 < pullT + 0.12 && ten(sh, 'iso') > 45) return z === 'long' ? 'stepback jumper' : 'fadeaway jumper';
      if (r2 < 0.7) return z === 'mid' && sh.pos === 'C' ? 'turnaround jump shot' : chance(st, 0.5 * am) ? 'catch-and-shoot jumper' : 'jump shot';
      if (r2 < (am < 1 ? 0.7 + 0.12 * am : 0.82)) return 'off-screen jumper';
      return z === 'mid' ? 'running jumper' : 'jump shot';
    }
    if (z === 'corner3') return 'corner three-pointer';
    if (z === 'deep3') return 'deep three-pointer';
    if (ctx.kick && chance(st, P.v16.kickCatch[0] + P.v16.kickCatch[1] * ten(sh, 'catchShoot') / 100)) return 'catch-and-shoot three-pointer';   // version 16
    var r3 = rand(st);
    if (ctx.lateClock && chance(st, 0.3)) return 'contested three-pointer';
    if (r3 < ten(sh, 'catchShoot') / 140 * Math.min(1, tz(st, 'ast'))) return 'catch-and-shoot three-pointer';
    if (r3 < (tzOn(st, 'iso') ? clamp(1 - 0.32 * tz(st, 'iso'), 0.3, 0.98) : 0.68)) return 'three-point jump shot';
    if (ten(sh, 'iso') > 50 && r3 < 0.85) return 'stepback three-pointer';
    return 'pull-up three-pointer';
  }

  function makeChance(st, t, sh, shIdx, loc, type, ctx) {
    var z = loc.zone, base = P.make[z];
    var skill;
    if (z === 'rim') skill = /dunk/.test(type) ? (attr(sh, 'dunk') * 0.6 + attr(sh, 'strength') * 0.2 + attr(sh, 'vertical') * 0.2) : (attr(sh, 'layups') * 0.75 + attr(sh, 'agility') * 0.25);
    else if (z === 'close') skill = /hook|post/.test(type) ? attr(sh, 'lowPost') : /floater/.test(type) ? (attr(sh, 'layups') + attr(sh, 'midRange')) / 2 : attr(sh, 'midRange');
    else if (z === 'mid' || z === 'long') skill = attr(sh, 'midRange');
    else if (z === 'heave') skill = 50;
    else skill = attr(sh, 'threePoint');
    var p = base + (st.v >= 21 ? P.v21.make[z] || 0 : 0) + (skill - 62) * (z === 'rim' ? 0.0022 : z === 'heave' ? 0 : 0.0026);
    var d = 1 - t;
    if (st.v >= 23) {
      // version 23: the defense (its five, help, rotations, scheme, the coach) acts only through the contest level
      p += SQ().makeEdge(z, ctx.q) + P.v23.make[z];
      // a side with no coach ratings (an exhibition: All-Star intensity, scripts/all-star-rules.js) keeps its
      // offense / defense multipliers — a game setting, not a defensive rating
      var cT = st.teams[t].coach || {}, cD = st.teams[d].coach || {};
      if (cT.datt == null || cD.datt == null) p *= (cT.datt == null ? cT.off || 1 : 1) / (cD.datt == null ? cD.def || 1 : 1);
      if (ctx.lateClock) p -= P.v23.lateClock;          // rushed (its contest is in q)
      if (/stepback|fadeaway|running/.test(type)) p -= 0.03;   // harder shots in themselves
      if (/catch-and-shoot|off-screen/.test(type)) p += P.v23.rhythm;
    } else {
    // defense: the matching defender and the whole unit
    var defIdx = guard(st, t, shIdx);
    var dp = plr(st, d, defIdx);
    var perim = z === 'rim' || z === 'close' ? attr(dp, 'interiorDefense') : attr(dp, 'perimeterDefense');
    p -= (perim - 60) * 0.0011 + (ment(dp, 'defConsistency') - 50) * 0.0004;
    p *= st.teams[t].coach.off / st.teams[d].coach.def;
    p *= fatigue(st, t, shIdx) / fatigue(st, d, defIdx);
    if (ctx.transition) p += 0.04;
    if (ctx.lateClock) p -= 0.04;
    if (/stepback|fadeaway|contested|running/.test(type)) p -= 0.03;
    if (/catch-and-shoot|off-screen/.test(type)) p += 0.02;
    }
    if (/dunk/.test(type)) p += 0.14;
    if (ctx.penalty) p -= ctx.penalty;                 // forced against the system / attacking for contact
    if (st.v >= 21 && st.v < 23 && P.v21.attention.zones[z]) {      // version 21: the defense helps on a high-usage scorer inside (v23: in the contest)
      var A = P.v21.attention, share = usage(st, t, shIdx);
      if (share > A.from) p -= (share - A.from) * A.per;
    }
    if (/alley/.test(type)) p -= 0.04;
    if (st.v >= 18) p += handleEdge(sh, z, type, ctx);
    if (st.teams[t].home) p += P.homeEdge;
    if (st.teams[t].tired && st.v < 3) p -= P.b2bShot;  // v1–2: back-to-back penalty (v3: the players' actual energy instead)
    if (st.v >= 3 && typeof sh.mo === 'number') p += clamp((sh.mo - 60) / 40, -1.5, 1) * P.v3.moraleShot;   // morale: confidence, a small edge
    // game state: a comfortable lead eases off, a deficit sharpens focus
    p -= clamp(st.score[t] - st.score[d], -18, 18) * P.leadEase;
    if (clutchTime(st)) p += (ment(sh, 'clutch') - 55) * 0.0012;
    p += (ment(sh, 'iq') - 55) * 0.0005;
    return clamp(p, 0.01, 0.97);
  }

  // version 18: a self-created look gains (or loses) by the shooter's handle; a drive also by Speed
  var SELF18 = /pull-up|stepback|fadeaway|running jumper|driving/;
  function handleEdge(sh, z, type, ctx) {
    if (ctx.putback || ctx.transition || z === 'heave') return 0;
    var V = P.v18, drive = /driving/.test(type) || (z === 'rim' && !/standing|alley/.test(type));
    if (!drive && !SELF18.test(type)) return 0;
    var h = drive ? attr(sh, 'ballHandling') * V.drive.handle + attr(sh, 'speed') * V.drive.speed : attr(sh, 'ballHandling');
    return (h - 62) * V.handle;
  }

  // version 19: lobs go to the players who catch them (a big who can dunk)
  function lobFactor(st, sh) {
    if (st.v < 19 || !(attr(sh, 'dunk') >= 60 && attr(sh, 'vertical') >= 50)) return 1;
    return P.v19.lob[sh.pos] || 1;
  }

  function ftChance(sh) { return clamp(P.ft.base + attr(sh, 'freeThrow') * P.ft.scale, 0.35, 0.95); }

  /* --- free throws, rebounds, fouls ------------------------------------------------------- */

  function freeThrows(st, t, shIdx, n, label) {
    st.ctx.box = null; st.ctx.zoneReb = false;                                         // version 29: free-throw rebounds are lined up, not boxed out on a release
    // version 21: a player ejected before his free throws (a double technical with the fouler)
    // doesn't shoot them: the substitute who replaced him does (else the best shooter on the floor)
    if (st.v >= 21 && st.out[t][shIdx]) {
      var sub = st.subFor && st.subFor[t][shIdx];
      shIdx = sub != null && st.on[t].indexOf(sub) !== -1 ? sub : st.on[t].filter(function (i) { return i !== shIdx; })
        .sort(function (a, b) { return attr(plr(st, t, b), 'freeThrow') - attr(plr(st, t, a), 'freeThrow') || a - b; })[0];
    }
    var sh = plr(st, t, shIdx), s = st.stats[t][shIdx];
    var lastMissed = false;
    if (st.v >= 28) st.ctx.imiss = false;
    for (var k = 1; k <= n; k++) {
      // version 28: the last free throw missed on purpose (making it can't tie, no time to foul and get it back)
      if (st.v >= 28 && k === n && Up3() && Up3().miss({ period: st.period, periods: st.rules.periods, clock: st.clock, behind: st.score[1 - t] - st.score[t],
          live: !label || label === 'and-one' }, function () { return rand(st); })) {
        s.fta++;
        emit(st, { t: 'ft', tm: t, p1: key(t, shIdx), r: 0, pts: 0, k: k + '/' + n + (label ? ' ' + label : ''), v: s.pts, im: 1 });
        st.ctx.imiss = true; lastMissed = true;
        break;
      }
      var ftp = ftChance(sh) * (clutchTime(st) ? 1 + (ment(sh, 'clutch') - 55) / 600 : 1);
      if (tzOn(st, 'ft')) ftp = clamp(ftp * tz(st, 'ft'), 0, 0.99);                  // league free-throw accuracy
      var made = chance(st, ftp);
      s.fta++;
      if (made) { s.ft++; s.pts++; addPoints(st, t, 1, shIdx, {}); }
      emit(st, { t: 'ft', tm: t, p1: key(t, shIdx), r: made ? 1 : 0, pts: made ? 1 : 0, k: k + '/' + n + (label ? ' ' + label : ''), v: s.pts });
      lastMissed = !made;
    }
    return lastMissed;
  }

  function rebound(st, t, opt) {
    // t = shooting team. -> { team, idx | null (team rebound) }
    if (chance(st, P.teamRebound)) {
      var tt = chance(st, tzOn(st, 'orb') ? clamp(1 - 0.3 * tz(st, 'orb'), 0.05, 1) : 0.7) ? 1 - t : t;
      st.extra.teamReb[tt]++;
      emit(st, { t: 'teamReb', tm: tt, k: tt === t ? 'offensive' : 'defensive' });
      return { team: tt, idx: null };
    }
    var box = st.v >= 29 && st.ctx.box && !(opt && opt.imiss) ? st.ctx.box : null;   // version 29: defenders out of box-out position on this shot
    var zreb = st.v >= 30 && st.ctx.zoneReb && !(opt && opt.imiss);                    // version 30: a zone trip's miss: nobody had a man to box out
    st.ctx.box = null; st.ctx.zoneReb = false;
    function bw(side, i) { return box && side !== t && box[i] != null ? box[i] : 1; }
    function strength(side, offense) {
      return st.on[side].reduce(function (s, i) { var p = plr(st, side, i); return s + (offense ? attr(p, 'offensiveRebounding') * (0.6 + ten(p, 'crashGlass') / 120) : attr(p, 'defensiveRebounding') * (0.6 + ten(p, 'boxOut') / 120) * bw(side, i)); }, 0);
    }
    var o = strength(t, true), dd = strength(1 - t, false);
    var orbP = opt && opt.imiss ? Up3().orb(o, dd) : clamp(P.orb * Math.pow(o / dd, 1.4), 0.12, 0.4);   // version 28: an intentional miss
    if (st.v >= 24 && st.ctx.helpOrb) { orbP *= DefA().CONFIG.helpOrb; st.ctx.helpOrb = false; }   // version 24: the helper left a man unboxed
    if (zreb) orbP = clamp(orbP * ZoneD().CONFIG.orb, 0, 0.5);
    if (tzOn(st, 'orb')) orbP = clamp(orbP * tz(st, 'orb'), 0, 0.9);                // league offensive rebounding (the rest are defensive)
    var side = chance(st, orbP) ? t : 1 - t;
    var off = side === t;
    var POSW = st.v >= 18 ? P.v18.reb : { C: 1.7, PF: 1.45, SF: 1, SG: 0.75, PG: 0.62 };
    var idx = pickWeighted(st, st.on[side], function (i) {
      var p = plr(st, side, i);
      return POSW[p.pos] * Math.pow(attr(p, off ? 'offensiveRebounding' : 'defensiveRebounding') / 50, 2) * (0.5 + ten(p, off ? 'crashGlass' : 'boxOut') / 100) * (off ? 1 : bw(side, i));
    });
    var s = st.stats[side][idx];
    if (off) s.orb++; else s.drb++;
    emit(st, { t: 'reb', tm: side, p1: key(side, idx), k: off ? 'offensive' : 'defensive', v: s.orb + s.drb });
    return { team: side, idx: idx };
  }

  function personalFoul(st, d, defIdx, kind, fouledKey, extra) {
    var s = st.stats[d][defIdx];
    s.pf++;
    if (kind !== 'offensive' && kind !== 'technical') {
      st.teamFouls[d]++;
      // version 5: count the last two minutes of the period, so a team's 2nd foul in
      // that span puts the opponent in the bonus (inBonus). Earlier versions never counted.
      if (st.v >= 5 && st.clock <= 120) st.lastTwoFouls[d]++;
    }
    emit(st, Object.assign({ t: 'foul', tm: d, p1: key(d, defIdx), p2: fouledKey || null, k: kind, v: s.pf, v2: st.teamFouls[d] }, extra || {}));
    if (s.pf >= st.rules.foulLimit) {
      st.out[d][defIdx] = true;
      emit(st, { t: 'foulOut', tm: d, p1: key(d, defIdx), v: s.pf });
    }
    // version 10: arguing the call can draw a technical. A missed shot that was fouled
    // describes the shot first (shotFouled), so that caller resolves it afterwards.
    if (st.v >= 10) {
      var tq = technicalCheck(st, d, defIdx, kind, fouledKey);
      if (tq && st.ctx.deferTech) st.ctx.pendTech = tq; else if (tq) technical(st, tq);
    }
  }

  /* --- technical fouls (version 10) ----------------------------------------------------- */
  // Only fouls a player argues: the routine whistles. Intentional / take fouls, flagrant
  // and clear-path fouls (and technicals themselves) never roll.
  var TECH_KINDS = { shooting: 1, personal: 1, 'loose ball': 1, offensive: 1 };
  function techSituation(st, d, kind) {
    var V = P.v10, m = 1, margin = st.score[d] - st.score[1 - d];
    if (st.period >= st.rules.periods && st.clock <= 300 && Math.abs(margin) <= 6) m *= V.close;   // close and late (incl. overtime)
    else if (margin <= -15) m *= V.blowout;                                                          // frustration
    if (kind === 'offensive') m *= V.offensive;                                                      // a charge call gets argued
    if (st.phase === 'playoffs' || st.phase === 'finals' || st.phase === 'play-in') m *= V.playoffs;
    return m;
  }
  // -> { tm, idx [, dbl: idx of the other team's player] } (player), { tm, coach: true } or null.
  //    One roll for the player (then one for a double technical), one for the coach.
  function technicalCheck(st, d, idx, kind, fouledKey) {
    if (!TECH_KINDS[kind] || st.phase === 'all-star') return null;     // nobody argues in the All-Star games
    var V = P.v10, sit = techSituation(st, d, kind), p = plr(st, d, idx);
    if (!st.out[d][idx]) {
      var vol = typeof p.vol === 'number' ? p.vol : V.volCenter;
      var pr = V.tech * Math.exp((vol - V.volCenter) / V.volSpan) * Math.exp((55 - ment(p, 'discipline')) / V.discSpan) * sit;
      if (st.stats[d][idx].tf) pr *= V.second;
      if (chance(st, Math.min(0.35, pr))) {
        var fk = fouledKey ? String(fouledKey).split(':') : null, fi = fk && +fk[0] === 1 - d ? +fk[1] : null;
        if (st.v >= 11 && fi != null && !st.out[1 - d][fi] && chance(st, V.double)) return { tm: d, idx: idx, dbl: fi };
        return { tm: d, idx: idx };
      }
    }
    var c = st.teams[d].coach || {}, cm = typeof c.tech === 'number' ? c.tech : 1;
    if (st.coachTech[d] < 2 && chance(st, V.coachTech * cm * sit)) return { tm: d, coach: true };
    return null;
  }
  // The technical: count it, eject on the second, then one free throw for the opponent
  // (a double technical charges both players and nobody shoots).
  function playerTech(st, t, i, k) {
    var n = ++st.stats[t][i].tf;
    emit(st, { t: 'tech', tm: t, p1: key(t, i), k: k, v: n });
    if (n >= 2 && !st.out[t][i]) {
      st.out[t][i] = true;
      emit(st, { t: 'eject', tm: t, p1: key(t, i), k: 'player', v: n });
    }
  }
  function technical(st, tq) {
    var d = tq.tm, o = 1 - d, n;
    if (tq.dbl != null) { playerTech(st, d, tq.idx, 'double'); playerTech(st, o, tq.dbl, 'double'); return; }
    if (tq.coach) {
      n = ++st.coachTech[d];
      emit(st, { t: 'tech', tm: d, k: 'coach', v: n });
      if (n >= 2) emit(st, { t: 'eject', tm: d, k: 'coach', v: n });
    } else playerTech(st, d, tq.idx, 'player');
    var sh = st.on[o].slice().sort(function (a, b) { return attr(plr(st, o, b), 'freeThrow') - attr(plr(st, o, a), 'freeThrow') || a - b; })[0];
    freeThrows(st, o, sh, 1, 'technical');
  }
  // the team-foul count that puts the opponent in the bonus: version 26 follows the NBA in overtime (the 4th)
  function bonusLimit(st) { return st.v >= 26 && st.period > st.rules.periods ? 4 : st.rules.bonus; }
  function inBonus(st, d) { return st.teamFouls[d] >= bonusLimit(st) || (st.clock <= 120 && st.teamFouls[d] >= 2 && st.lastTwoFouls && st.lastTwoFouls[d] >= 2); }

  /* --- clock ----------------------------------------------------------------------------- */

  // Version 3: energy spent per second on the floor — stamina, workload (usage,
  // ball handling, on-ball defense), pace, age and long stints
  function drainRate(st, t, i) {
    var p = st.teams[t].players[i], V = P.v3;
    var stam = p.a && typeof p.a.stamina === 'number' ? p.a.stamina : 60;
    var r = V.drain * (V.stamina[0] - stam / 100 * V.stamina[1]);
    var load = (ten(p, 'iso') + ten(p, 'pnrHandler') + (100 - ten(p, 'passFirst')) + ten(p, 'onBallPressure')) / 400;   // 0..1
    r *= 1 + V.loadMax * (load - 0.4);
    r *= (st.teams[t].coach.pace || 98) / 98;
    if (p.age > V.ageFrom) r *= 1 + (p.age - V.ageFrom) * V.agePerYear;
    if (st.stats[t][i].sec - (st.stint[t][i] || 0) > V.longStint) r *= V.longStintMult;
    return r;
  }
  // version 3: how high rest can bring a player back during this game
  function cap3(st, t, i) { return Math.max(0, st.teams[t].players[i].e0 - st.resid[t][i]); }
  function run(st, sec) {
    sec = Math.max(0, Math.min(sec, st.clock));
    st.clock -= sec;
    st.shotClock -= sec;
    for (var t = 0; t < 2; t++) {
      st.teams[t].players.forEach(function (p, i) {
        if (st.on[t].indexOf(i) !== -1) {
          st.stats[t][i].sec += sec;
          if (st.v >= 3) { var dr = sec * drainRate(st, t, i); st.energy[t][i] = clamp(st.energy[t][i] - dr, 0, 100); st.resid[t][i] += dr * P.v3.residual; }
          else st.energy[t][i] = clamp(st.energy[t][i] - sec * P.fatigueDrain * (1.3 - attr(p, 'stamina') / 160), 0, 100);
        } else if (st.v >= 3) st.energy[t][i] = Math.min(Math.max(st.energy[t][i], cap3(st, t, i)), st.energy[t][i] + sec * P.v3.bench);   // bench: partial — never past pregame energy minus the game's residual fatigue
        else st.energy[t][i] = clamp(st.energy[t][i] + sec * P.benchRecover, 0, 100);
      });
    }
    return sec;
  }

  /* --- Possession commentary (version 4) ---------------------------------------------
     The simulation above already decides, inside each possession, who brings the ball
     up (the handler), the passes the play pipeline makes (resets, kick-outs), who sets
     up the shot (the assist passer) and the shot itself — but used to emit only the
     shot. Version 4 narrates that same possession as a short chain of actions between
     the statistical events: inbound / outlet / bring-up, passes between the players on
     the floor, drives, screens, post-ups, resets. Rules:
       · the ball goes from player to player: every action is by the player holding it,
         and the shooter (or the player who turns it over) is the one holding it last;
       · a made shot's assist is always the last pass in the chain; ordinary passes
         never earn one;
       · the chain fits the possession's real time: each action gets a game clock and a
         shot clock between the possession's start and the shot.
     Commentary draws from its OWN random stream (st.nr), so it can never change what
     happens: scores, stats and box scores are exactly what version 3 produces for the
     same game. */
  function nrand(st) {
    st.nr = (st.nr + 0x6D2B79F5) >>> 0;
    var t = st.nr;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  // relative time each action takes (scaled to the possession's real length)
  var NARRATE_TIME = { fcp: 3, inbound: 0.6, adv: 4.5, push: 2, pass: 2.2, drive: 2, screen: 1.4, use: 1.4, post: 2.5, iso: 2, reset: 3, switch: 0.5, react: 0.4, brk: 0.6,
    cover: 0.8, duel: 0.5, help: 0.5, rot: 0.4, deny: 0.5, tdef: 0.5, press: 2.5 };   // version 29: press (the clock it took)   // version 24: defensive actions share the possession's time
  // live-ball entries (the defense may not be set) vs. dead-ball ones (it is)
  var LIVE_ENTRY = { drb: 1, steal: 1 };

  // start of a possession: remember who has it and the clocks (version 4)
  function narrateStart(st, t, handler) {
    if (st.v < 4) return;
    st.pz = { t: t, H: handler, c0: st.clock, sc0: st.shotClock, entry: st.ctx.entry || { k: 'dead' }, trans: !!st.ctx.transition, early: !!st.ctx.early, resets: [] };
    st.ctx.entry = null;
    // version 6: what the clock touches, so a deflection can rewind the possession to that moment
    if (st.v >= 6) st.pz.save = { e: st.energy.map(function (a) { return a.slice(); }), r: st.resid.map(function (a) { return a.slice(); }),
      sec: st.stats.map(function (side) { return side.map(function (x) { return x.sec; }); }) };
  }

  // o.end: 'shot' { shooter, passer, type, zone, heave } | 'tov' { who, kind } | 'violation' |
  //        'foul' { holder, late } | 'offFoul' { who }
  // -> undefined: the possession goes on as simulated. Version 6 (a deflection):
  //    { end: r }      the possession stops at the deflection; the caller returns r
  //                    (null: the offense keeps the ball · 'change': the defense has it)
  //    { penalty: x }  the offense recovered: the shot that follows is x harder
  function narrate(st, o) {
    var z = st.pz;
    if (!z || st.v < 4) return;
    st.pz = null;
    var t = z.t, on = st.on[t], chain = [], hold = null, lastFrom = null, kick = false;
    function nr() { return nrand(st); }
    function P_(i) { return plr(st, t, i); }
    function inOn(i) { return i != null && on.indexOf(i) !== -1; }
    function isBig(i) { var pos = P_(i).pos; return pos === 'C' || pos === 'PF'; }
    function add(type, a, b, k) { chain.push({ t: type, tm: t, p1: key(t, a), p2: b != null ? key(t, b) : null, k: k || '' }); }
    function pass(to, k) {
      if (to === hold || hold == null) { hold = to; return; }
      if (kick) k = 'kickout';                                   // the ball comes back out of the paint / post
      else if (!k || k === 'pass') k = to === lastFrom ? 'back' : nr() < 0.3 ? 'swing' : 'pass';
      add('pass', hold, to, k);
      lastFrom = hold; hold = to; kick = false;
    }
    function mate(ex, wfn) {
      var m = on.filter(function (i) { return ex.indexOf(i) === -1; });
      if (!m.length) return null;
      var w = m.map(function (i) { return Math.max(0.01, wfn ? wfn(i) : 1); }), tot = w.reduce(function (a, b) { return a + b; }, 0), r = nr() * tot;
      for (var j = 0; j < m.length; j++) { r -= w[j]; if (r <= 0) return m[j]; }
      return m[m.length - 1];
    }
    function screener(ex) { return mate(ex, function (i) { return ({ C: 3, PF: 2.2, SF: 1, SG: 0.4, PG: 0.3 }[P_(i).pos] || 1) * (1.2 - ten(P_(i), 'pnrHandler') / 100); }); }
    function drive(i) { add('drive', i, null, nr() < 0.2 ? 'baseline' : ''); kick = true; }

    // 0) transition or half court? A transition possession whose shot needs a set offense
    //    (post-up, coming off a screen) or that dies on the shot clock is a break that
    //    fizzled: the bring-up says so, and the half-court actions follow. A real break
    //    has no time for screens, isolations or post entries.
    var T0 = o.end === 'shot' ? o.type || '' : '';
    var setPlay = o.end === 'violation' || (o.end === 'offFoul' && o.who !== z.H) ||
      (o.end === 'shot' && (/off-screen/.test(T0) || (o.zone === 'close' && /hook|turnaround|post/.test(T0))));
    var brk = z.trans && !setPlay;

    // 1) the ball comes in
    var H = inOn(z.H) ? z.H : on[0], en = z.entry, ei = inOn(en.i) ? en.i : null;
    if (en.k === 'orb' || en.k === 'loose') {                    // offensive rebound (no putback) / won a loose-ball scramble
      hold = ei != null ? ei : H;
      if (hold !== H) { kick = en.k === 'orb'; pass(H); } else if (nr() < 0.5) add('reset', H);
    } else if (en.k === 'side' || (o.late && !(st.v >= 5 && LIVE_ENTRY[en.k]))) {   // v5: a live ball fouled at once reads as the outlet below
      add('inbound', o.buzz && inOn(o.passer) && o.passer !== H ? o.passer : mate([H], function (i) { return isBig(i) ? 2 : 1; }), H, 'side'); hold = H;
    } else {
      var pr25 = st.v >= 25 && en.k === 'drb' && en.pr;                     // version 25: the prb event already told the outlet / handoff
      if (pr25) { hold = H; var handed = en.h !== en.i; }
      else if (en.k === 'drb' || en.k === 'steal' || en.k === 'tip') {
        hold = ei != null ? ei : H;
        handed = hold !== H;
        if (handed) pass(H, en.k === 'drb' ? 'outlet' : en.k === 'steal' && z.trans ? 'ahead' : 'pass');
      } else {
        add('inbound', o.buzz && inOn(o.passer) && o.passer !== H ? o.passer : mate([H], function (i) { return isBig(i) ? 2 : 1; }), H, en.k); hold = H;
        if (z.fcp) chain.push({ t: 'fcp', tm: t, p1: key(1 - t, z.fcp.d), p2: key(t, inOn(z.fcp.h) ? z.fcp.h : H), k: z.fcp.k });   // version 31: the press
      }
      // the bring-up follows what came before: push the break; after a rebound or a steal
      // without one, the ball is pushed and then pulled back (or simply brought up) —
      // never walked up; walking it up is for dead balls (made basket, timeout...)
      var adv = brk ? 'push' : (z.trans || LIVE_ENTRY[en.k]) ? (z.trans || handed || nr() < 0.6 ? 'settle' : 'up') : en.k === 'tip' ? 'up' : 'walk';
      if (pr25 && !brk) adv = z.early ? 'early' : z.trans ? 'settle' : 'up';      // version 25: early offense, a break that fizzled, or the handoff's bring-up
      var fcEnd = z.fcp && z.fcp.k !== 'beat';                                       // version 31: the press row already told the bring-up (or ended it)
      if ((!o.heave || o.buzz === 'pullup') && !(o.end === 'foul' && o.late) && !en.front && !fcEnd) add('adv', H, null, o.buzz === 'pullup' ? 'push' : adv);   // v27: the last trip's dribble up   // v7: inbounded in the frontcourt
      // version 25: grab-and-go into a matched-up defense: a big runs the drag screen for him
      if (pr25 && en.drag && z.early && o.end === 'shot' && !o.heave && !setPlay) { var dg = screener([H]); if (dg != null) { add('screen', dg, H, 'drag'); add('use', H); } }
    }

    // version 29: the defense spent the clock on the bring-up (possession() decided it)
    if (z.press && !brk) z.press.forEach(function (x) { if (inOn(x.h)) chain.push({ t: 'press', tm: t, p1: key(1 - t, x.d), p2: key(t, x.h), k: x.k }); });
    // version 33: the screen the offense called to hunt a switch (possession() decided it; matchupPass tells the switch)
    if (z.hunt && !brk && inOn(z.hunt.s) && inOn(z.hunt.b)) { if (hold !== z.hunt.b) pass(z.hunt.b); chain.push({ t: 'screen', tm: t, p1: key(t, z.hunt.s), p2: key(t, z.hunt.b), k: 'hunt', hx: 1 }); }
    // 2) the passes the play pipeline made on the way (the "resets")
    if (o.end === 'shot' && !o.heave) z.resets.forEach(function (rs) {
      if (!inOn(rs.i)) return;
      if (rs.play === 'post' && !kick) { pass(rs.i, 'entry'); add('post', rs.i); kick = true; return; }
      pass(rs.i);
      if (rs.play === 'rim' && !rs.clash) drive(rs.i);
      if (rs.clash && st.v >= 8) chain.push({ t: '_clash', i: rs.i });   // version 8: maybe "forced to give it up" (matchups pass)
    });

    // version 35: the set died on the shot clock — back to the handler, the scramble, maybe one quick swing
    var late34 = z.late && !brk && (o.end === 'shot' && !o.heave || o.end === 'violation') && inOn(z.late.b) && inOn(z.late.s) && (o.end !== 'shot' || o.shooter === z.late.s) ? z.late : null;
    if (late34) {
      if (!chain.some(function (e) { return e.t === 'pass'; })) { var w34 = mate([hold]); if (w34 != null) pass(w34); }   // the set going nowhere (when nothing showed it)
      if (hold !== late34.b) pass(late34.b);
      kick = false;
      add('clock', late34.b, null, 'late');
      if (late34.sw) pass(late34.s, 'late');
    }
    // 3) how it ends
    if (o.end === 'shot') {
      var S = o.shooter, A = inOn(o.passer) ? o.passer : null, T = o.type || '', zn = o.zone;
      var isPost = zn === 'close' && /hook|turnaround|post/.test(T), isDrive = /driving|floater|running/.test(T);
      var isRim = zn === 'rim', isTrans = /fast-break/.test(T) || brk;
      if (/off-screen/.test(T) && hold !== S && !kick) { var os = screener([hold, S]); if (os != null) add('screen', os, S); }
      if (o.heave) pass(S);
      else if (A != null) {
        // the assist: the last pass comes from the passer
        if (hold !== A) { if (hold === S && kick) kick = false; pass(A); }
        if (/alley/.test(T)) pass(S, 'lob');
        else if (isTrans) pass(S, 'ahead');
        else if (isRim && !isDrive) {
          if (isBig(S) && nr() < 0.55) { add('screen', S, A); add('use', A); kick = false; pass(S, 'roll'); }
          else { kick = false; pass(S, 'cut'); }
        } else if (isPost && st.v >= 9) { kick = false; pass(S, 'entry'); }    // version 9: the entry, then the quick finish (no back-down: that's his own work)
        else if (isPost) { kick = false; pass(S, 'entry'); add('post', S); }
        else if (isDrive && st.v >= 9) {
          // version 9: the pass made the drive. At the rim he catches it cutting (no drive of his own);
          // otherwise the passer collapses the defense and kicks it to him on the move
          if (isRim) { kick = false; pass(S, 'cut'); }
          else { if (hold === A && !kick) drive(A); pass(S); }
        }
        else if (isDrive) { pass(S); add('drive', S, null, ''); }
        else {
          var r = nr(), dk = ten(P_(A), 'driveKick') / 100;
          if (!kick && r < 0.25 + dk * 0.3) { drive(A); pass(S); }
          else if (r < 0.75) { var x = screener([A, S]); if (x != null && !kick) add('screen', x, S); pass(S, kick ? 'kickout' : 'find'); }
          else pass(S);
        }
      } else {
        // no assist: he makes it himself
        if (hold !== S) pass(S);
        if (isPost) add('post', S);
        else if (isTrans && isRim) add('drive', S, null, 'transition');
        else if (isTrans) { if (isDrive) add('drive', S, null, ''); }      // on the break: straight at it, no set play
        else if (isDrive || isRim) {
          if (nr() < ten(P_(S), 'pnrHandler') / 200) { var sc = screener([S]); if (sc != null) { add('screen', sc, S); add('use', S); } }
          else if (nr() < ten(P_(S), 'iso') / 150) add('iso', S);
          add('drive', S, null, '');
        } else if (!/catch-and-shoot|off-screen/.test(T)) {
          var r2 = nr();
          if (r2 < ten(P_(S), 'iso') / 160) add('iso', S);
          else if (r2 < 0.35 + ten(P_(S), 'pnrHandler') / 300) { var sc2 = screener([S]); if (sc2 != null) { add('screen', sc2, S); add('use', S); } }
        }
      }
    } else if (o.end === 'tov') {
      if (o.kind === 'bad pass') { if (hold !== o.who) pass(o.who); }
      else {
        if (hold !== o.who) pass(o.who);
        if (o.kind === 'lost ball' && !(z.fcp && z.fcp.k === 'trap') && nr() < 0.5) add('drive', o.who, null, '');   // v31: trapped, not driving
      }
    } else if (o.end === 'violation' && late34) {
      if (nr() < 0.5) add('drive', hold, null, '');                          // version 35: the scramble came up empty
    } else if (o.end === 'violation') {
      for (var n = 0; n < 2; n++) { var m2 = mate([hold]); if (m2 != null) pass(m2); }
      add('reset', hold);
    } else if (o.end === 'offFoul') {
      if (o.who !== hold && inOn(o.who)) add('screen', o.who, hold);          // illegal (moving) screen
      else add('drive', hold, null, '');
    } else if (o.end === 'foul' && !o.late) {
      if (hold !== o.holder && inOn(o.holder)) pass(o.holder);
      if (nr() < 0.4) add('drive', o.holder, null, '');
    }

    // HOOK (version 8): matchups — switches on screens, defenders and mismatches on one-on-one actions
    var mxAt = st.v >= 8 && Match() ? matchupPass(st, z, chain, o) : null;
    if (mxAt) chain = mxAt.chain, mxAt = mxAt.mx;
    else chain = chain.filter(function (e) { return e.t !== '_clash'; });
    // HOOK (version 24): defensive actions — screen coverage, on-ball duels, help and double-teams, rotations,
    // denial, transition defense — decided in order on the main stream; they shape the contest level below
    var dfs = st.v >= 24 && DefA() && mxAt && o.end === 'shot' && !o.heave ? defensePass(st, z, chain, mxAt, o, brk) : null;
    if (dfs) { chain = dfs.chain; mxAt = dfs.mx; }
    if (st.v >= 24) st.ctx.dv = dfs ? dfs.info : null;

    // 4) clocks: spread the actions over the possession's real time (the end event keeps the current clocks)
    if (!chain.length) return;
    if (z.bx) chain[0].bx = 1;                                                   // version 32: the trip's first row says the box-and-one is on
    var total = Math.max(0, z.c0 - st.clock), tail = o.end === 'shot' ? Math.min(total * 0.12, 0.4 + nr()) : Math.min(total * 0.1, 0.3);
    var w = chain.map(function (e) { return NARRATE_TIME[e.t === 'adv' && e.k === 'push' ? 'push' : e.t] || 2; });
    // HOOK (version 6): deflections. Every pass, inbound, drive and dribble move above is
    // checked in order before the shot (or the foul) stands; the first one deflected decides.
    var dx = st.v >= 6 && z.save && Defl() && ((o.end === 'shot' && !o.heave) || (o.end === 'foul' && !o.late)) ? findDeflection(st, t, chain, mxAt, dfs) : null;
    if (dx && mxAt && dx.outcome !== 'recover') st.ctx.mx = mxAt[dx.j];   // switches after the deflected action never happened (a recovered pass plays on)
    if (dx && dx.outcome !== 'recover') return deflected(st, z, chain, w, total - tail, dx);
    if (dx) {
      // the offense recovers: a bobbled catch costs a beat (never past the shot clock) and the shot is a little worse
      var RC = Defl().CONFIG.RECOVER;
      run(st, Math.max(0, Math.min(between(st, RC.seconds[0], RC.seconds[1]), st.shotClock - 0.3, st.clock - 0.3)));
      total = Math.max(0, z.c0 - st.clock);
      chain.splice(dx.j + 1, 0, deflEvent(st, t, dx)); w.splice(dx.j + 1, 0, 1.5);
    }
    // HOOK (version 23): shot quality, once the play's actions (and switches) are known and before any of
    // it shows: the pass that finds a wide-open shooter says so, a breakdown gets its line
    if (st.v >= 23 && o.end === 'shot' && o.quality) {
      var sk = key(t, o.shooter), lp = -1, nx2 = st.ctx.nx || { iso: {}, scr: {} };
      for (var jj = chain.length - 1; jj >= 0; jj--) if (chain[jj].t === 'pass' && chain[jj].p2 === sk) { lp = jj; break; }
      var lpe = lp >= 0 ? chain[lp] : null, pre = lp > 0 ? chain[lp - 1] : null;
      var info = { kick: !!lpe && (lpe.k === 'kickout' || (!!pre && (pre.t === 'drive' || pre.t === 'post' || (pre.t === 'react' && (pre.k === 'help' || pre.k === 'double'))))),
        offScreen: nx2.scr[o.shooter] != null, switched: nx2.scr[o.shooter] === 1, iso: !!nx2.iso[o.shooter] };
      if (dfs) { info.kick = dfs.info.kick; info.dv = dfs.info; }               // version 24: open off a kick-out only after real help
      var sq = o.quality(info);
      st.ctx.sq = sq;
      if (lpe) {                                                                 // the pass to the shooter: wide open on the catch or not
        var moved = chain.slice(lp + 1).some(function (x) { return x.p1 === sk && /^(drive|iso|post|use|reset)$/.test(x.t); });
        lpe.o = sq.q === 0 && !moved ? 1 : 0;
      }
      if (sq.brk) {
        var be = { t: 'brk', tm: t, p1: sq.brk.df != null ? key(1 - t, sq.brk.df) : null, p2: sk, k: sq.brk.k };
        var at2 = lpe && /help|closeout|assign|screen|switch|rotate/.test(sq.brk.k) ? lp : chain.length;   // before the pass that finds the shooter, else last
        if (sq.brk.k === 'help' && lpe) {
          be.p3 = lpe.p1;                                                            // the defense collapsed on the ball-handler
          if (pre && pre.t === 'react' && (pre.k === 'help' || pre.k === 'double')) { chain.splice(lp - 1, 1); w.splice(lp - 1, 1); at2 = lp - 1; }   // says it instead
        }
        chain.splice(at2, 0, be); w.splice(at2, 0, NARRATE_TIME.brk);
      }
    }
    var W = w.reduce(function (a, b) { return a + b; }, 0), acc = 0, cl = st.clock, sc = st.shotClock;
    chain.forEach(function (e, j) {
      acc += w[j];
      var el = (total - tail) * acc / W;
      st.clock = z.c0 - el; st.shotClock = Math.max(sc, z.sc0 - el);
      emit(st, e);
    });
    st.clock = cl; st.shotClock = sc;
    if (dx) return { penalty: Defl().CONFIG.RECOVER.shotPenalty };
  }

  /* --- Defensive matchups (version 8) ---------------------------------------------------
     Who guards whom: the defender in the same lineup slot, unless a switch changed it.
     st.ctx.mx maps an offensive slot to a defensive slot; it lasts until the ball changes
     hands (changePossession builds a new ctx), a timeout or the end of the period, and
     survives substitutions (a sub takes the same slot). Rules: scripts/matchups.js. */
  function guard(st, t, i) { return matchup(st, t, i, st.v >= 8 ? st.ctx.mx : null); }
  function eff(st, t, i, k) {
    var p = plr(st, t, i), v = p.a && typeof p.a[k] === 'number' ? p.a[k] : 50;
    return st.v >= 3 && Energy() ? Energy().effective(v, k, st.energy[t][i]) : v;     // the fatigue-adjusted rating (not compressed)
  }
  function offM(st, t, i) {
    var p = plr(st, t, i), o = { pos: p.pos, height: p.h, iq: ment(p, 'iq'), energy: st.energy[t][i] };
    ['speed', 'agility', 'strength', 'lowPost', 'threePoint', 'midRange', 'ballHandling', 'layups'].forEach(function (k) { o[k] = eff(st, t, i, k); });
    return o;
  }
  function defM(st, d, i) {
    var p = plr(st, d, i), o = { pos: p.pos, height: p.h, energy: st.energy[d][i] };
    ['speed', 'agility', 'strength', 'perimeterDefense', 'interiorDefense'].forEach(function (k) { o[k] = eff(st, d, i, k); });
    return o;
  }
  // Runs over narrate()'s chain in order: a screen may be switched (main stream — it changes
  // who guards the shot), one-on-one actions get their defender (df) and matchup note (mm),
  // a kick-out after a drive / post-up draws help, a clash reset against an elite defender
  // reads as forced. -> { chain (with switch / react events), mx: [matchups before each action] }
  function matchupPass(st, z, chain, o) {
    var M = Match(), t = z.t, d = 1 - t, out = [], at = [], mx = Object.assign({}, (z.hunt && z.hunt.pre) || st.ctx.mx || {});   // version 33: before the hunted switch
    var live = !(o.end === 'foul' && o.late) && !o.heave, brk = z.trans;
    function slot(k) { return st.on[t].indexOf(slotIdx(k)); }
    function def(i) { return matchup(st, t, i, mx); }
    function push(e) { out.push(e); at.push(Object.assign({}, mx)); }
    var pendingSwitch = null, nx = { iso: {}, scr: {} };      // for the shot's reaction: who went one-on-one, who used a screen (switched?)
    chain.forEach(function (e, j) {
      if (e.t === '_clash') {
        var cd = def(e.i), cn = cd != null ? M.assess(offM(st, t, e.i), defM(st, d, cd), 'iso') : null;
        if (cn && cn.kind === 'elite') push({ t: 'react', tm: t, p1: key(d, cd), p2: key(t, e.i), k: 'forced' });
        return;
      }
      if (e.t === 'pass' && e.k === 'kickout' && live && out.length) {
        var pv = out[out.length - 1];
        // version 24: help is a real decision (defensePass), not a line
        if (st.v < 24 && (pv.t === 'drive' || pv.t === 'post') && pv.p1 === e.p1 && nrand(st) < M.CONFIG.react.help) push({ t: 'react', tm: t, p1: e.p1, p2: null, k: pv.t === 'post' ? 'double' : 'help' });
      }
      push(e);
      if (!live) return;
      if ((e.t === 'iso' || e.t === 'post' || e.t === 'drive') && e.k !== 'transition' && !brk) {
        var i = slotIdx(e.p1), di = def(i);
        if (di == null) return;
        if (e.t !== 'post') nx.iso[i] = 1;
        var prev = out[out.length - 2];                         // a drive straight out of the iso: the defender was just named
        if (e.t === 'drive' && prev && prev.t === 'iso' && prev.p1 === e.p1 && prev.df === key(d, di)) return;
        var note = M.assess(offM(st, t, i), defM(st, d, di), e.t), nxt = chain[j + 1];
        // a drive-and-kick is about the pass: name the defender only when the matchup is worth a word
        if (e.t === 'drive' && !note && nxt && nxt.t === 'pass' && nxt.p1 === e.p1) return;
        e.df = key(d, di);
        if (st.v >= 32 && st.ctx.b1) e.bx = 1;                // version 32: a box-and-one trip (the chaser has the star)
        if (note) e.mm = note.kind;
      }
      if (e.t === 'screen' && o.end !== 'offFoul') {
        var S = slotIdx(e.p1), B = slotIdx(e.p2), sB = slot(e.p2), sS = slot(e.p1);
        if (sB === -1 || sS === -1) return;
        var dB = def(B), dS = def(S);
        nx.scr[B] = 0;
        if (e.hx) {                                                // version 33: the hunted screen, decided in possession()
          if (!z.hunt.sw) return;
        } else {
          var swP = M.switchChance(defM(st, d, dB), defM(st, d, dS));
          if (st.v >= 23 && SQ()) { var sch = SQ().SCHEMES[schemeOf(st, d)]; if (sch) swP = Math.min(0.95, swP * sch.switchMult); }   // version 23: the scheme
          if (!chance(st, swP)) return;
        }
        nx.scr[B] = 1;
        var tmp = mx[sB] != null ? mx[sB] : sB;
        mx[sB] = mx[sS] != null ? mx[sS] : sS; mx[sS] = tmp;
        var sw = { t: 'switch', tm: t, p1: key(d, dS), p2: key(t, B), k: '' };
        var sn = M.assess(offM(st, t, B), defM(st, d, dS), 'iso');
        if (sn && sn.kind !== 'elite') sw.mm = sn.kind;
        if (e.hx && z.hunt.scram) {                                // version 33: scrammed back before the offense can use it
          push(sw); nx.scr[B] = 0;
          var sc = { t: 'scram', tm: t, p1: key(d, dB), p2: key(t, B), p3: key(t, S), k: '' };
          mx[sB] = z.hunt.pre[sB] != null ? z.hunt.pre[sB] : sB; mx[sS] = z.hunt.pre[sS] != null ? z.hunt.pre[sS] : sS;
          push(sc); return;
        }
        // after the "comes off the screen" line, if there is one
        if (chain[j + 1] && chain[j + 1].t === 'use') { pendingSwitch = sw; return; }
        push(sw);
      }
      if (e.t === 'use' && pendingSwitch) { push(pendingSwitch); pendingSwitch = null; }
    });
    if (pendingSwitch) push(pendingSwitch);
    st.ctx.mx = mx; st.ctx.nx = nx;
    return { chain: out, mx: at };
  }

  /* --- Defensive actions (version 24; rules in scripts/defense-actions.js) -------------------
     Runs over narrate()'s chain after matchupPass (who guards whom before each action) and before
     the deflection checks and the shot's contest level, in the order the actions happen. Each
     decision is a main-stream draw and changes the possession; its event goes into the chain
     right after the action it answers. -> { chain, mx (matchups per action), dm (deflection
     multiplier per action), dt (1: the pass out of a trap), info } where info, for the shot:
     { dx (latent contest shift, + tighter), minQ, maxQ, kick (open off real help), rot (after help
     the rotation: 1 in time, 0 not), rotBy, help (help came this possession), hd (the helper who
     contests the shooter), tback (transition: 1 back, 0 late), back (the first defender back), duelS } */
  function dView(st, d, i) {
    var p = plr(st, d, i);
    return { pd: eff(st, d, i, 'perimeterDefense'), id: eff(st, d, i, 'interiorDefense'), speed: eff(st, d, i, 'speed'), agility: eff(st, d, i, 'agility'),
      strength: eff(st, d, i, 'strength'), steal: eff(st, d, i, 'steal'), blocks: eff(st, d, i, 'blocks'), aware: (ment(p, 'defConsistency') + ment(p, 'iq')) / 2,
      energy: st.energy[d][i], pressure: ten(p, 'onBallPressure'), gamble: ten(p, 'gamble'), helpBlock: ten(p, 'helpBlock'), height: p.h };
  }
  function oView(st, t, i) {
    var p = plr(st, t, i);
    return { bh: eff(st, t, i, 'ballHandling'), speed: eff(st, t, i, 'speed'), agility: eff(st, t, i, 'agility'), strength: eff(st, t, i, 'strength'),
      three: eff(st, t, i, 'threePoint'), mid: eff(st, t, i, 'midRange'), lowPost: eff(st, t, i, 'lowPost'), pass: eff(st, t, i, 'pass'), iq: ment(p, 'iq'),
      creation: creation(p), energy: st.energy[t][i], height: p.h };
  }
  // how much the defense has to worry about this scorer: usage against the floor (≈1) and tonight's points
  function threat(st, t, i) { return usage(st, t, i) + Math.max(0, st.stats[t][i].pts - 15) / 30; }
  // version 32: the chaser takes the star (b: { s, c }); the chaser's old man gets the star's old defender. Idempotent
  function boxSwap(st, t, b) {
    var mx = Object.assign({}, st.ctx.mx || {}), ss = st.on[t].indexOf(b.s), cs = st.on[1 - t].indexOf(b.c), old = mx[ss] != null ? mx[ss] : ss;
    if (ss === -1 || cs === -1 || old === cs) return;
    for (var o = 0; o < 5; o++) if (o !== ss && (mx[o] != null ? mx[o] : o) === cs) mx[o] = old;
    mx[ss] = cs; st.ctx.mx = mx;
  }
  // version 33: the switched matchups in force that are mismatches -> [{ i, kind: 'post' | 'perim' }] | null
  function mismatches(st, t) {
    var mx = st.ctx.mx, out = [];
    if (!mx) return null;
    for (var s = 0; s < 5; s++) {
      if (mx[s] == null || mx[s] === s) continue;
      var i = st.on[t][s], di = st.on[1 - t][mx[s]];
      var k = MMH().kindOf(Match().assess, offM(st, t, i), defM(st, 1 - t, di));
      if (k) out.push({ i: i, kind: k });
    }
    return out.length ? out : null;
  }
  // version 33: swap the defenders of offensive players a and b (a switch, or a scram back)
  function swapMx(mx, sa, sb) { var x = mx[sa] != null ? mx[sa] : sa; mx[sa] = mx[sb] != null ? mx[sb] : sb; mx[sb] = x; }
  // the defense's scheme on this trip: its coach's man scheme, or 'zone' on a version 30 zone trip
  function schemeOf(st, d) { return st.v >= 30 && st.ctx.zone ? 'zone' : (st.teams[d].coach || {}).dsys; }
  function defensePass(st, z, chain, mxAt, o, brk) {
    var DA = DefA(), C = DA.CONFIG, t = z.t, d = 1 - t, S = o.shooter, sk = key(t, S), five = st.on[d];
    var sys = schemeOf(st, d), scheme = SQ() && SQ().SCHEMES[sys] ? sys : 'balanced';
    var T = o.type || '', sDrive = o.zone === 'rim' || o.zone === 'close' || /driving|floater|running/.test(T);
    var out = [], at = [], dm = [], dt = [], hold = null, pend = {}, pendTrap = {}, denied = false, dueled = {}, lastAct = {}, lastBig = -1, pendCover = null;
    var info = { dx: 0, minQ: 0, maxQ: 3, kick: false, rot: undefined, rotBy: null, help: false, hd: null, tback: undefined, back: null, duelS: false };
    function push(e, mx, m, tr) { out.push(e); at.push(mx); dm.push(m || 1); dt.push(tr ? 1 : 0); }
    function def(i, mx) { return matchup(st, t, i, mx); }
    function shift(i, v) { if (i === S) info.dx += v; }
    function lat(v) { return (v.speed + v.agility) / 2; }
    function nextBy(j, k) { for (var x = j + 1; x < chain.length; x++) if (chain[x].p1 === k && /^(pass|drive|iso|post|reset)$/.test(chain[x].t)) return chain[x]; return null; }
    function manOf(i, mx) { for (var s = 0; s < 5; s++) if (def(st.on[t][s], mx) === i) return st.on[t][s]; return null; }
    function avg(fn) { return five.reduce(function (a, i) { return a + fn(i); }, 0) / five.length; }
    chain.forEach(function (e, j) {
      if ((e.t === 'iso' || e.t === 'drive') && e.k !== 'transition') lastAct[e.p1] = j;
      if ((e.t === 'drive' && e.k !== 'transition') || e.t === 'post') lastBig = j;
    });
    chain.forEach(function (e, j) {
      var mx = mxAt[j], m = 1, tr = false;
      // the ball handler's pending pressure / trap rides on the handler's next action
      if (e.p1 && pend[e.p1] && /^(pass|drive|iso|post|reset)$/.test(e.t)) { m = pend[e.p1]; tr = !!pendTrap[e.p1]; delete pend[e.p1]; delete pendTrap[e.p1]; }
      // off the ball: beaten backdoor on a cut, or the pass denied (one denial a possession)
      if (e.t === 'pass' && !brk && hold != null && e.tm === t) {
        var R = slotIdx(e.p2), dR = def(R, mx);
        if (dR != null && e.k === 'cut') {
          if (chance(st, DA.backdoor(dView(st, d, dR)))) { push({ t: 'deny', tm: t, p1: key(d, dR), p2: e.p2, k: 'backdoor' }, mx); shift(R, C.deny.backdoorShift); }
        } else if (dR != null && !denied && /^(pass|find|swing|back|entry)$/.test(e.k) && chance(st, DA.denial(dView(st, d, dR), scheme))) {
          denied = true; m *= C.deny.defl; shift(R, C.deny.shift);
          push({ t: 'deny', tm: t, p1: key(d, dR), p2: e.p2, k: 'deny' }, mx);
        }
      }
      push(e, mx, m, tr);
      if (e.t === 'inbound' || e.t === 'pass') hold = e.p2;
      else if (/^(adv|drive|iso|post|reset|use)$/.test(e.t)) hold = e.p1;
      if (pendCover && e.t === 'use') { push(pendCover, mx); pendCover = null; }
      // transition: does the defense get back?
      if (e.t === 'adv' && e.k === 'push' && brk) {
        var sp = five.map(function (i) { return eff(st, d, i, 'speed'); }).sort(function (a, b) { return b - a; });
        var back = chance(st, DA.getBack({ speed: (sp[0] + sp[1]) / 2, aware: avg(function (i) { return dView(st, d, i).aware; }), energy: avg(function (i) { return st.energy[d][i]; }),
          steal: z.entry && z.entry.k === 'steal', pusher: eff(st, t, slotIdx(e.p1), 'speed') }));
        info.tback = back ? 1 : 0; shift(S, C.back.shift[info.tback]);
        if (back) {
          var bd = five.reduce(function (b, i) { var v = eff(st, d, i, 'speed') + dView(st, d, i).aware / 2; return b == null || v > b.v ? { i: i, v: v } : b; }, null).i;
          info.back = bd;
          push({ t: 'tdef', tm: t, p1: key(d, bd), p2: null, k: 'back' }, mx);
        } else push({ t: 'tdef', tm: t, p1: null, p2: null, k: 'late' }, mx);
      }
      if (brk) return;
      // a screen: switched (matchupPass) or covered
      if (e.t === 'screen') {
        var B = slotIdx(e.p2), Sc = slotIdx(e.p1), sw = (chain[j + 1] && chain[j + 1].t === 'switch' && chain[j + 1].p2 === e.p2) || (chain[j + 2] && chain[j + 2].t === 'switch' && chain[j + 2].p2 === e.p2);
        var dB = def(B, mx), dS = def(Sc, mx);
        if (sw || dB == null || dS == null) return;
        var ov = oView(st, t, B), ev;
        if (e.p2 === hold) {                                         // on the ball: pick-and-roll
          var nb = nextBy(chain[j + 1] && chain[j + 1].t === 'use' ? j + 1 : j, e.p2);
          var w = DA.coverage({ scheme: scheme, three: ov.three, threat: threat(st, t, B), mobility: lat(dView(st, d, dS)), lateClock: st.shotClock <= 4, canTrap: !!nb && nb.t === 'pass' });
          var ks = Object.keys(w).filter(function (k) { return w[k] > 0; }), kind = ks[pickWeighted(st, ks.map(function (x, n) { return n; }), function (n) { return w[ks[n]]; })];
          if (kind === 'trap') {
            var esc = chance(st, DA.escape(ov, dView(st, d, dB), dView(st, d, dS))) ? 1 : 0, X = esc ? C.trap.clean : C.trap.messy;
            pend[e.p2] = X.defl; pendTrap[e.p2] = 1;
            if (S !== B) shift(S, X.shooter + (S === Sc ? X.roller : 0));
            ev = { t: 'cover', tm: t, p1: key(d, dB), p2: e.p2, p3: key(d, dS), k: 'trap', r: esc };
          } else {
            var actor = kind === 'drop' || kind === 'hedge' ? dS : dB;
            var r = chance(st, DA.navigate(kind, dView(st, d, actor), oView(st, t, Sc), ov)) ? 1 : 0, ef = C.effect[kind][r];
            if (S === B) shift(S, sDrive ? ef.drive : ef.jump);
            if (S === Sc) shift(S, ef.roll);
            ev = { t: 'cover', tm: t, p1: key(d, actor), p2: e.p2, p3: key(d, actor === dB ? dS : dB), k: kind, r: r };
          }
        } else if (B === S) {                                        // off the ball: chasing the shooter over the screen
          var rc = chance(st, DA.navigate('chase', dView(st, d, dB), oView(st, t, Sc), ov)) ? 1 : 0;
          shift(S, C.effect.chase[rc][sDrive ? 'drive' : 'jump']);
          ev = { t: 'cover', tm: t, p1: key(d, dB), p2: e.p2, p3: null, k: 'chase', r: rc };
        }
        if (ev) { if (chain[j + 1] && chain[j + 1].t === 'use' && chain[j + 1].p1 === e.p2) pendCover = ev; else push(ev, mx); }
        return;
      }
      // on the ball: the duel on the player's last isolation / drive
      if ((e.t === 'iso' || e.t === 'drive') && e.k !== 'transition' && lastAct[e.p1] === j) {
        var P_ = slotIdx(e.p1), dP = def(P_, mx);
        if (dP != null) {
          var dvw = dView(st, d, dP), pr = DA.duel(oView(st, t, P_), dvw), u = rand(st), res = u < pr.beaten ? 'beaten' : u < pr.beaten + pr.contain ? 'contain' : null;
          if (res) {
            var nx = nextBy(j, e.p1);
            if (res === 'beaten' && e.t === 'iso' && P_ === S && !sDrive && (!nx || nx.t !== 'drive')) res = 'separation';
            else if (res === 'contain' && e.k === 'baseline') res = 'cutoff';
            else if (res === 'contain' && nx && nx.t === 'pass' && dvw.pressure >= C.duel.pressureFrom) { res = 'pressure'; pend[e.p1] = (pend[e.p1] || 1) * C.duel.pressureDefl; }
            dueled[e.p1] = res;
            if (P_ === S) {
              info.duelS = true; shift(S, C.duel.effect[res]);
              if (res === 'beaten' || res === 'separation') info.maxQ = 2; else info.minQ = 1;
            }
            push({ t: 'duel', tm: t, p1: key(d, dP), p2: e.p1, k: res }, mx);
          }
        }
      }
      // help on the possession's last drive / double-team on its last post-up
      if (j === lastBig) {
        var Pb = slotIdx(e.p1), dPb = def(Pb, mx), post = e.t === 'post';
        if (dPb == null) return;
        var cands = five.filter(function (i) { return i !== dPb; }), mans = cands.map(function (i) { return manOf(i, mx); });
        var hk = pickWeighted(st, cands.map(function (x, n) { return n; }), function (n) { return mans[n] == null ? 0.01 : DA.helperWeight(dView(st, d, cands[n]), oView(st, t, mans[n]), post); });
        var h = cands[hk], hv = dView(st, d, h), obv = oView(st, t, Pb);
        var hp = post ? DA.doubleChance({ scheme: scheme, post: (obv.lowPost + obv.strength) / 2, size: e.mm === 'size', threat: threat(st, t, Pb) })
          : DA.helpChance({ scheme: scheme, duel: dueled[e.p1] || null, threat: threat(st, t, Pb), helper: hv });
        if (chance(st, hp)) {
          info.help = true;
          push({ t: 'help', tm: t, p1: key(d, h), p2: e.p1, p3: key(d, dPb), k: post ? 'double' : 'help' }, mx);
          if (Pb === S) {
            shift(S, post ? C.double.onShot : C.help.onShot + C.help.rimQ * ((0.5 * hv.id + 0.3 * hv.blocks + 0.2 * hv.helpBlock) - 64) / 12);
            if (sDrive) info.hd = h;
          } else if (mans[hk] === S) {
            // the ball goes to the man the helper left: the next defender rotates in time, or nobody does
            info.kick = true;
            var rotC = five.filter(function (i) { return i !== h && i !== dPb; });
            var rot = rotC.reduce(function (b, i) { var v = dView(st, d, i), s2 = v.aware + lat(v) / 2; return b == null || s2 > b.s ? { i: i, s: s2 } : b; }, null).i;
            var mates = st.on[t].filter(function (i) { return i !== S; });
            var ok = chance(st, DA.rotation(dView(st, d, rot), { aware: avg(function (i) { return dView(st, d, i).aware; }), energy: avg(function (i) { return st.energy[d][i]; }),
              comm: typeof (st.teams[d].coach || {}).datt === 'number' ? st.teams[d].coach.datt : 50 },
              { passing: passingFactor(st, t, mates), spacing: mates.reduce(function (a, i) { return a + eff(st, t, i, 'threePoint'); }, 0) / mates.length }));
            info.rot = ok ? 1 : 0; info.rotBy = rot;
          } else shift(S, C.help.other);
        } else if (Pb === S && sDrive && !post) shift(S, C.help.noHelp);
      }
    });
    if (pendCover) push(pendCover, mxAt[mxAt.length - 1]);
    if (info.rot === 1) push({ t: 'rot', tm: t, p1: key(d, info.rotBy), p2: sk, k: sDrive ? 'rotate' : 'closeout' }, at[at.length - 1]);
    return { chain: out, mx: at, dm: dm, dt: dt, info: info };
  }

  /* --- Deflections (version 6) -------------------------------------------------------
     The rules (odds, who gets a hand on it, outcome weights, the scramble) live in
     scripts/deflections.js; this runs them on the game state. narrate() has the
     possession's actions in order; findDeflection() checks each against the defense
     (main random stream — deflections change results). On a deflection, deflected()
     rewinds the clocks to that action, the actions after it never happen, and the
     outcome plays out:
       oob       side out to the offense, shot clock as it was
       scramble  loose ball: hustle check; the defense gets it → turnover + steal
       steal     turnover + steal, maybe a break the other way
       recover   (handled in narrate) the possession goes on, slower and worse */
  function slotIdx(k) { return +String(k).split(':')[1]; }
  function matchup(st, t, i, mx) { var s = st.on[t].indexOf(i); return s === -1 ? null : st.on[1 - t][mx && mx[s] != null ? mx[s] : s]; }
  function defView(st, d, i) {
    var p = plr(st, d, i);
    return { steal: attr(p, 'steal'), perimeterDefense: attr(p, 'perimeterDefense'), interiorDefense: attr(p, 'interiorDefense'), height: p.h,
      gamble: ten(p, 'gamble'), onBallPressure: ten(p, 'onBallPressure'), helpBlock: ten(p, 'helpBlock'), energy: st.energy[d][i] };
  }
  function offView(st, t, a, ball) {
    var p = plr(st, t, a);
    return { pass: attr(p, 'pass'), ballHandling: attr(p, 'ballHandling'), iq: ment(p, 'iq'), height: plr(st, t, ball).h, energy: st.energy[t][a] };
  }
  function hustleView(st, t, i, off) {
    var p = plr(st, t, i);
    return { onBallPressure: ten(p, 'onBallPressure'), crashGlass: ten(p, 'crashGlass'), chargeDraw: ten(p, 'chargeDraw'), speed: attr(p, 'speed'),
      rebound: attr(p, off ? 'offensiveRebounding' : 'defensiveRebounding'), height: p.h };
  }
  // -> null | { j (chain index), i (deflector), prim, pdef, from (passer / handler), ball (receiver / handler), pass, outcome }
  function findDeflection(st, t, chain, mxAt, dfs) {
    var D = Defl(), d = 1 - t;
    var scheme = { gamble: avgTen(st, d, 'gamble'), onBallPressure: avgTen(st, d, 'onBallPressure') };
    for (var j = 0; j < chain.length; j++) {
      var e = chain[j], rule = D.action(e);
      if (!rule) continue;
      var a = slotIdx(e.p1), b = e.p2 != null ? slotIdx(e.p2) : null;
      var pass = rule.skill === 'pass' && b != null, ball = pass ? b : a;
      var mxj = mxAt ? mxAt[j] : null;                                              // version 8: the matchups at that moment
      var prim = matchup(st, t, ball, mxj), pdef = pass ? matchup(st, t, a, mxj) : null;     // the receiver's / ball handler's man; the passer's man
      if (prim == null) continue;
      var pr = D.probability(rule, defView(st, d, prim), offView(st, t, a, ball), scheme) * tz(st, 'tov');   // league turnover tendency
      if (dfs) pr = Math.min(0.5, pr * dfs.dm[j] * P.v24.defl);                     // version 24: pressure, a trap, a denied pass
      if (!chance(st, pr)) continue;
      var thief = pickWeighted(st, st.on[d], function (i) { return D.defenderWeight(defView(st, d, i), i === prim ? 'receiver' : i === pdef ? 'passer' : 'help', rule); });
      return { j: j, i: thief, prim: prim, pdef: pdef, from: a, ball: ball, pass: pass, outcome: D.pickOutcome(function () { return rand(st); }),
        act: e.t === 'inbound' || e.t === 'iso' || e.t === 'post' ? e.t : e.t + ':' + (e.k || ''), trap: !!(dfs && dfs.dt[j]) };
    }
    return null;
  }
  // the deflection event (+1 DEFL); p2 = the intended receiver / the ball handler
  function deflEvent(st, t, dx) {
    var d = 1 - t, s = st.stats[d][dx.i];
    s.defl = (s.defl || 0) + 1;
    return { t: 'defl', tm: d, p1: key(d, dx.i), p2: key(t, dx.ball), k: dx.outcome, v: s.defl, v2: dx.pass ? 1 : 0 };
  }
  function deflected(st, z, chain, w, span, dx) {
    var t = z.t, d = 1 - t, D = Defl(), endClock = st.clock;
    // rewind to the start of the possession, then play the clock forward through the deflected action
    st.clock = z.c0; st.shotClock = z.sc0; st.energy = z.save.e; st.resid = z.save.r;
    st.stats.forEach(function (side, tt) { side.forEach(function (x, i) { x.sec = z.save.sec[tt][i]; }); });
    var W = w.reduce(function (a, b) { return a + b; }, 0), acc = 0, shown = 0;
    for (var k = 0; k <= dx.j; k++) {
      acc += w[k];
      run(st, Math.max(0, span * acc / W - (z.c0 - st.clock)));
      if (k < dx.j || !dx.pass) { emit(st, chain[k]); shown++; }   // a deflected pass never arrives: the defl event tells it
    }
    var de = deflEvent(st, t, dx);
    if (z.bx && !shown) de.bx = 1;                           // version 32: the trip's first row (the stamped one never showed)
    emit(st, de);
    var left = Math.max(0, st.clock - endClock);             // what the play had left to run
    if (dx.outcome === 'oob') {
      // knocked out of bounds: the offense inbounds from the side; the shot clock does not reset
      substitutions(st, t, 'dead ball'); substitutions(st, d, 'dead ball');
      st.ctx.keepShotClock = true; st.ctx.transition = false; st.ctx.entry = { k: 'side' }; st.ctx.resume = left;
      return { end: null };
    }
    if (dx.outcome === 'steal') return { end: deflectionSteal(st, t, dx, dx.i, 'steal') };
    // loose ball: the two nearest on each side dive for it
    var offs = [dx.ball, dx.from].filter(function (i, n, a) { return a.indexOf(i) === n; });
    var defs = [dx.i, dx.prim, dx.pdef].filter(function (i, n, a) { return i != null && a.indexOf(i) === n; }).slice(0, 2);
    var oS = offs.map(function (i) { return D.scrambleScore(hustleView(st, t, i, true)); });
    var dS = defs.map(function (i) { return D.scrambleScore(hustleView(st, d, i, false)); });
    var scr = run(st, Math.max(0, Math.min(between(st, 0.8, 2), st.shotClock - 0.3, st.clock)));
    var dWins = chance(st, D.scrambleDefense(oS, dS));
    // HOOK (version 7): the offense got there first but is falling out / getting tied up — a timeout saves it
    if (dWins && st.v >= 7 && Timeouts()) {
      timeoutCaps(st);                                         // the clock may have crossed 3:00 in the 4th during this play
      var mine = offs[oS.indexOf(Math.max.apply(null, oS))];
      var sv = Timeouts().decideSave(Object.assign(timeoutView(st, t), { hasBall: true, entry: 'loose' }), function () { return rand(st); });
      if (sv) {
        emit(st, { t: 'loose', tm: t, p1: key(t, mine), k: 'offense' });
        if (sv.excessive) return { end: excessiveTimeout(st, t, mine) };
        st.ctx.entry = { k: 'loose', i: mine };
        callTimeout(st, t, sv, mine);
        st.ctx.keepShotClock = true; st.ctx.resume = Math.max(0, left - scr);
        return { end: null };
      }
    }
    var side = dWins ? d : t, cands = dWins ? defs : offs, sc = dWins ? dS : oS;
    var who = cands[pickWeighted(st, cands.map(function (x, n) { return n; }), function (n) { return sc[n]; })];
    emit(st, { t: 'loose', tm: side, p1: key(side, who), k: dWins ? 'defense' : 'offense' });
    if (dWins) return { end: deflectionSteal(st, t, dx, who, 'scramble') };
    // the offense comes up with it: same possession, shot clock running
    st.ctx.keepShotClock = true; st.ctx.transition = false; st.ctx.entry = { k: 'loose', i: who }; st.ctx.resume = Math.max(0, left - scr);
    return { end: null };
  }
  // the defense has it: turnover on the passer / ball handler, steal to the deflector (NBA scoring)
  function deflectionSteal(st, t, dx, recoverer, kind) {
    var d = 1 - t, D = Defl(), who = dx.from;
    if (tzOn(st, 'stl') && tz(st, 'stl') < 1 && !chance(st, tz(st, 'stl'))) {
      // league steal tendency under 1: the ball is knocked off the offense out of bounds instead (a turnover, no steal)
      st.stats[t][who].tov++;
      emit(st, { t: 'tov', tm: t, p1: key(t, who), k: 'out of bounds', v: st.stats[t][who].tov });
      substitutions(st, t, 'dead ball'); substitutions(st, d, 'dead ball');
      return changePossession(st, t, { deadBall: true, offTO: true });
    }
    st.stats[t][who].tov++;
    emit(st, { t: 'tov', tm: t, p1: key(t, who), k: dx.pass ? 'bad pass' : 'lost ball', v: st.stats[t][who].tov });
    st.stats[d][dx.i].stl++;
    var se = emit(st, { t: 'steal', tm: d, p1: key(d, dx.i), v: st.stats[d][dx.i].stl });
    if (st.v >= 24) { se.k = DefA().stealKind(dx.act, { strip: !dx.pass && dx.i === dx.prim, trap: dx.trap, scramble: kind === 'scramble' }); se.p2 = key(t, who); }   // version 24: what kind, from whom
    var rp = plr(st, d, recoverer), speed = rp.a && typeof rp.a.speed === 'number' ? rp.a.speed : 50;
    return changePossession(st, t, { live: true, offTO: true, transition: chance(st, fastBreak(st, D.transitionChance(kind, speed))), entry: { k: 'steal', i: recoverer } });
  }

  /* --- one possession ------------------------------------------------------------------- */

  function startPeriod(st) {
    st.period++;
    var ot = st.period > st.rules.periods;
    st.clock = ot ? st.rules.otSec : st.rules.periodSec;
    st.shotClock = st.rules.shotClock;
    st.teamFouls = [0, 0]; st.lastTwoFouls = [0, 0];
    if (st.v >= 7 && Timeouts()) {               // the period's allowance: Q4 capped at 4, overtime resets to 2
      st.timeouts = st.timeouts.map(function (x) { return Timeouts().atPeriodStart(st.period, st.rules.periods, x); });
      st.runLog = [];
    }
    st.status = 'live';
    if (st.period === 1) emit(st, { t: 'gameStart', tm: -1 });
    var ps = { t: ot ? 'otStart' : 'periodStart', tm: -1 };
    emit(st, ps);
    // breaks restore energy; starters open the 1st and 3rd quarters and OT
    for (var t = 0; t < 2; t++) {
      var boost = st.period === 3 ? 30 : 14;
      if (st.v >= 3) {
        var br = st.period === 3 ? P.v3.halftime : P.v3.quarterBreak, pl = st.teams[t].players;
        st.energy[t] = st.energy[t].map(function (e, i) { return Math.min(Math.max(e, cap3(st, t, i)), e + br); });
      } else st.energy[t] = st.energy[t].map(function (e) { return clamp(e + boost, 0, 100); });
      if (st.period === 1 || st.period === 3 || ot) {
        var avail = st.teams[t].players.map(function (p, i) { return i; }).filter(function (i) { return !st.out[t][i]; });
        var starters = avail.filter(function (i) { return st.teams[t].players[i].starter; });
        var fill = avail.filter(function (i) { return starters.indexOf(i) === -1; }).sort(function (a, b) { return st.teams[t].players[b].ovr - st.teams[t].players[a].ovr; });
        var five = starters.concat(fill).slice(0, 5);
        if (st.period !== 1 && st.v >= 34) {
          // version 34: each starter back in his opening spot (the matchups of the 1st quarter), a
          // replacement in the spot of the starter he replaces; the break is rest, so every stint restarts
          var want = [], f = 0;
          for (var s = 0; s < 5; s++) want.push(!st.out[t][s] ? s : fill[f++]);
          want = want.filter(function (i) { return i != null; });
          var leaving = st.on[t].filter(function (i) { return want.indexOf(i) === -1; });
          want.filter(function (i) { return st.on[t].indexOf(i) === -1; }).forEach(function (inc, k) {
            st.played[t][inc] = true;
            if (leaving[k] != null) emit(st, { t: 'sub', tm: t, p1: key(t, inc), p2: key(t, leaving[k]), k: 'period' });
          });
          if (want.length === 5) st.on[t] = want;
          (ps.lu = ps.lu || [null, null])[t] = st.on[t].slice();   // the spots after the period's subs, for tools that track them
          st.on[t].forEach(function (i) { st.stint[t][i] = st.stats[t][i].sec; });
        } else if (st.period !== 1) {
          st.on[t].forEach(function (i, slot) { if (five.indexOf(i) === -1) { var inc = five.filter(function (x) { return st.on[t].indexOf(x) === -1; })[0]; if (inc != null) { st.on[t][slot] = inc; st.played[t][inc] = true; st.stint[t][inc] = st.stats[t][inc].sec; emit(st, { t: 'sub', tm: t, p1: key(t, inc), p2: key(t, i), k: 'period' }); } } });
        }
      }
    }
    if (st.period === 1) {
      // jump ball between the two tallest-playing bigs (centers)
      var c0 = st.on[0][4], c1 = st.on[1][4];
      var p0 = plr(st, 0, c0), p1 = plr(st, 1, c1);
      var win = chance(st, clamp(0.5 + (attr(p0, 'vertical') - attr(p1, 'vertical')) / 200, 0.25, 0.75)) ? 0 : 1;
      var tipTo = st.on[win][pickWeighted(st, [0, 1, 2], function () { return 1; })];
      emit(st, { t: 'jumpBall', tm: win, p1: key(0, c0), p2: key(1, c1), k: key(win, tipTo) });
      var tipEntry = { k: 'tip', i: tipTo };
      st.poss = win; st.arrow = 1 - win; st.tipWinner = win;
    } else if (!ot) st.poss = st.period === 4 ? st.tipWinner : 1 - st.tipWinner;
    else {
      var w2 = chance(st, 0.5) ? 0 : 1;
      emit(st, { t: 'jumpBall', tm: w2, p1: key(0, st.on[0][4]), p2: key(1, st.on[1][4]), k: key(w2, st.on[w2][1]) });
      st.poss = w2; tipEntry = { k: 'tip', i: st.on[w2][1] };
    }
    st.ctx = { transition: false, second: false, offTO: false, run: [0, 0] };
    if (st.v >= 4) st.ctx.entry = tipEntry || { k: 'start' };
  }

  function endPeriod(st) {
    emit(st, { t: 'periodEnd', tm: -1 });
    var regEnd = st.period >= st.rules.periods;
    if (regEnd && st.score[0] !== st.score[1]) {
      st.done = true; st.status = 'final';
      emit(st, { t: 'gameEnd', tm: -1, k: st.period > st.rules.periods ? (st.period - st.rules.periods) + 'OT' : '' });
      return;
    }
    st.status = st.period === 2 ? 'halftime' : regEnd ? 'end-regulation' : 'end-period';
    st.between = true;
  }

  // Ball handler / shooter selection: usage from overall + tendencies
  function usage(st, t, i) {
    if (st.v < 20) return rawUsage(st, t, i);
    // version 20: a steeper talent curve, then a soft ceiling on a player's weight against the floor's
    // average, so a star on a thin roster doesn't take half the shots (only ratios within the floor matter)
    var C = P.v20, raw = rawUsage(st, t, i), on = st.on[t], sum = 0;
    if (on.indexOf(i) === -1) return raw;
    for (var k = 0; k < on.length; k++) sum += on[k] === i ? raw : rawUsage(st, t, on[k]);
    var r = raw / (sum / on.length);
    return r > C.cap ? C.cap + (r - C.cap) * C.capSoft : r;
  }
  function rawUsage(st, t, i) {
    var p = plr(st, t, i), U = P.v18.usage;
    var style = st.v >= 18 ? U.base + (100 - ten(p, 'passFirst')) / U.passFirst + ten(p, 'iso') / U.iso + U.create * creation(p)   // version 18: creators get the ball
      : 0.45 + (100 - ten(p, 'passFirst')) / 160 + ten(p, 'iso') / 260;
    return Math.pow((60 + (p.ovr - 60) * P.talent) / 60, st.v >= 20 ? P.v20.usageExp : 3) * style * fatigue(st, t, i);
  }

  function possession(st) {
    var t = st.poss, d = 1 - t, offTeam = st.teams[t];
    st.possId++;
    st.shotClock = st.ctx.keepShotClock ? st.shotClock : st.rules.shotClock;
    var TF = st.v >= 27 ? TwoF() : null, E27 = st.ctx.entry || { k: 'dead' };
    st.ctx.keepShotClock = false;
    if (st.v >= 30) st.ctx.zone = false;                                              // version 30: decided below, per trip
    var resume = st.ctx.resume; st.ctx.resume = null;
    if (st.v >= 32 && st.ctx.b1) {
      // version 32: a box-and-one stays on through a resumed play or a second chance while the star is on the floor (the
      // chaser's slot still has the star: a sub who took it is the chaser now); any other trip decides again below
      var c32 = st.ctx.b1, cs0 = st.on[1 - t].indexOf(c32.c);
      if ((resume != null || st.ctx.second) && st.on[t].indexOf(c32.s) !== -1 && st.boxOn && st.boxOn[1 - t] === key(t, c32.s)) {
        var cslot = st.ctx.mx && st.ctx.mx[st.on[t].indexOf(c32.s)];
        if (cs0 === -1 && cslot != null) { c32.c = st.on[1 - t][cslot]; st.boxCh[1 - t] = key(1 - t, c32.c); }
        if (st.on[1 - t].indexOf(c32.c) === -1) st.ctx.b1 = null;                       // (no chaser to be found: decide again)
        else { boxSwap(st, t, c32); st.ctx.zone = true; st.ctx.b1keep = true; }        // a timeout re-matched the defense: the chaser takes the star again
      } else st.ctx.b1 = null;
    }
    var front = st.v >= 7 && st.ctx.entry && st.ctx.entry.front;   // version 7: advanced by a timeout — no bring-up   // version 6: the seconds the play had left when a deflection stopped it
    var pace = offTeam.coach.pace || 98;
    // version 25: after a defensive rebound, the post-rebound branch already used some clock (used), decided early
    // offense and who has the ball (holder); any other entry (a stoppage on the way) plays as before
    var ent25 = st.v >= 25 && st.ctx.entry && st.ctx.entry.k === 'drb' ? st.ctx.entry : null;
    var used = ent25 ? st.ctx.used || 0 : 0, early = !!(ent25 && st.ctx.early);
    var holder = ent25 && ent25.h != null && st.on[t].indexOf(ent25.h) !== -1 ? ent25.h : null;
    st.ctx.used = 0; st.ctx.early = early;
    // HOOK (version 5): the defense may foul on purpose before anything else happens
    if (st.v >= 5) { var fr = intentionalFoul(st, t); if (fr !== undefined) return fr; }
    // late game: trailing defense fouls on purpose (versions 1–4; version 5: intentionalFoul)
    var lateFoul = st.v < 5 && st.period >= st.rules.periods && st.clock <= 50 && st.clock > 2 && (st.score[d] - st.score[t]) <= -3 && (st.score[t] - st.score[d]) <= 9;
    // version 27: the last trip (under 5.5 s, shot clock off) — where the ball comes in decides the look
    var buzz = TF ? TF.last({ clock: st.clock, shotClock: st.shotClock, front: frontcourt(st, E27) }) : null, bz = null;
    if (buzz === 'catch' || buzz === 'tip') { bz = buzzPlayers(st, t, buzz, E27); holder = bz.shooter; }
    var handler = holder != null ? holder : st.on[t][pickWeighted(st, [0, 1, 2, 3, 4], function (s) { var p = plr(st, t, st.on[t][s]); return (ten(p, 'pnrHandler') + 20) * (p.pos === 'PG' ? 1.6 : 1); })];
    narrateStart(st, t, handler);
    var b32 = null;
    if (st.ctx.b1keep) { st.ctx.b1keep = false; if (st.pz) st.pz.bx = 1; }
    else if (st.v >= 32 && B1() && !buzz && !st.ctx.transition && !early && resume == null && !st.ctx.second && st.pz) {
      // version 32: the box-and-one (scripts/box-and-one.js) — a chaser on the one scorer who stands out, four in a zone
      st.boxOn = st.boxOn || [null, null];                                           // the star each defense is boxing (key) or null
      st.boxCh = st.boxCh || [null, null];                                           // …and its chaser (key): it stays on the star
      var bc32 = (st.teams[d].coach || {}).b1, was32 = st.boxOn[d];
      var star32 = B1().star(st.on[t].map(function (i) { return { i: i, threat: threat(st, t, i) }; }));
      var prev32 = !!(star32 && was32 === key(t, star32.i));
      if (star32 && bc32) {
        var close32 = st.period >= st.rules.periods && st.clock <= 240 && Math.abs(st.score[t] - st.score[d]) <= 6;
        var sp32 = st.on[t].filter(function (i) { return i !== star32.i; }).reduce(function (a, i) { return a + eff(st, t, i, 'threePoint'); }, 0) / 4;
        var w32 = B1().want({ rate: bc32.rate, gap: star32.gap, pts: st.stats[t][star32.i].pts, spacing: sp32, close: close32, prev: prev32 });
        if (w32 > 0 && chance(st, w32)) {
          var keep32 = prev32 && st.boxCh[d] ? st.on[d].filter(function (i) { return key(d, i) === st.boxCh[d]; })[0] : undefined;
          var ch32 = keep32 != null ? keep32 : st.on[d][pickWeighted(st, [0, 1, 2, 3, 4], function (sl) { var i = st.on[d][sl];
            return B1().chaser({ pd: eff(st, d, i, 'perimeterDefense'), speed: eff(st, d, i, 'speed'), agility: eff(st, d, i, 'agility') }); })];
          b32 = { c: ch32, s: star32.i, sp: sp32, fresh: !prev32 || keep32 == null };
        }
      }
      if (b32) {
        if (b32.fresh) emit(st, { t: 'bx1', tm: t, p1: key(d, b32.c), p2: key(t, b32.s), k: 'on' });   // at the start of the trip (a new star or chaser too)
        st.boxOn[d] = key(t, b32.s); st.boxCh[d] = key(d, b32.c);
        boxSwap(st, t, b32);
        var dr32 = B1().CONFIG.drain * drainRate(st, d, b32.c);
        st.energy[d][b32.c] = clamp(st.energy[d][b32.c] - dr32, 0, 100); st.resid[d][b32.c] += dr32 * P.v3.residual;
        st.ctx.b1 = b32; st.ctx.zone = true; st.pz.bx = 1;                           // the four play the zone (v30's own zone state is left as it was)
      } else if (was32) {
        emit(st, { t: 'bx1', tm: t, p1: null, p2: null, k: 'off' });
        st.boxOn[d] = null; st.boxCh[d] = null;
      }
    }
    if (st.v >= 30 && !b32) {
      // version 30: zone or man on this trip (scripts/zone-defense.js) — fresh half-court trips only
      var zc = (st.teams[d].coach || {}).zone;
      if (ZoneD() && zc && !buzz && !st.ctx.transition && !early && resume == null && !st.ctx.second && st.pz) {
        st.zoneOn = st.zoneOn || [0, 0];
        var lead30 = st.score[t] - st.score[d], late30 = st.period >= st.rules.periods && st.clock <= 120 && Math.abs(lead30) <= 6;
        var sp30 = st.on[t].reduce(function (a, i) { return a + eff(st, t, i, 'threePoint'); }, 0) / 5;
        var zn = chance(st, ZoneD().chance({ rate: zc.rate, spacing: sp30, late: late30, prev: !!st.zoneOn[d] }));
        if (zn !== !!st.zoneOn[d]) emit(st, { t: 'zdef', tm: t, p1: null, p2: null, k: zn ? zc.kind : 'man' });   // at the start of the trip
        st.zoneOn[d] = zn ? 1 : 0; st.ctx.zone = zn;
      }
    }
    var fc31 = null;
    if (st.v >= 31 && FCP() && !buzz && !st.ctx.transition && !early && resume == null && !front && !st.ctx.second && st.pz &&
        st.shotClock >= st.rules.shotClock - 0.5 && st.clock > 24 && (E27.k === 'made' || E27.k === 'dead' || E27.k === 'timeout')) {
      // version 31: the full-court press (scripts/full-court-press.js) — a dead ball inbounded in the backcourt
      var fr31 = (st.teams[d].coach || {}).fcp, en31 = st.on[d].reduce(function (a, i) { return a + st.energy[d][i]; }, 0) / 5;
      var w31 = FCP().want({ rate: fr31 ? fr31.rate : 0, lead: st.score[d] - st.score[t], lastPeriod: st.period >= st.rules.periods, clock: st.clock, energy: en31 });
      if (w31 > 0 && chance(st, w31)) {
        var avg31 = function (s, k) { return st.on[s].reduce(function (a, i) { return a + eff(st, s, i, k); }, 0) / 5; }, hp31 = plr(st, t, handler);
        var out31 = FCP().outcome({ steal: avg31(d, 'steal'), speed: avg31(d, 'speed'), agility: avg31(d, 'agility'), pd: avg31(d, 'perimeterDefense'), pressure: avgTen(st, d, 'onBallPressure'), energy: en31 },
          { bh: eff(st, t, handler, 'ballHandling'), pass: eff(st, t, handler, 'pass'), iq: ment(hp31, 'iq'), floorBh: avg31(t, 'ballHandling'), floorPass: avg31(t, 'pass') }, rand(st));
        if (out31 === 'beat' && tzOn(st, 'fb') && !chance(st, fastBreak(st, 1))) out31 = 'slow';   // the league's Fast Break Tendency: no break, no run-out
        var man31 = guard(st, t, handler);
        fc31 = { k: out31, d: man31 == null ? st.on[d][0] : man31, h: handler };
        st.on[d].forEach(function (i) { var dr = FCP().CONFIG.drain * drainRate(st, d, i); st.energy[d][i] = clamp(st.energy[d][i] - dr, 0, 100); st.resid[d][i] += dr * P.v3.residual; });
        st.pz.fcp = fc31;
        if (out31 === 'beat') { st.ctx.transition = true; st.pz.trans = true; }
      }
    }
    if (buzz === 'expire') {                                  // version 27: inbounded in the backcourt under 0.3 s — no legal shot
      emit(st, { t: 'clock', tm: t, p1: key(t, handler), k: 'expire' });
      st.pz = null; run(st, st.clock);
      return changePossession(st, t, { deadBall: true });
    }
    if (fc31 && (fc31.k === 'trap' || fc31.k === 'eight')) return pressTurnover(st, t, handler, fc31);   // version 31
    if (lateFoul) {
      run(st, between(st, 1.5, 4));
      narrate(st, { end: 'foul', holder: handler, late: true });
      var fouler = st.on[d][Math.floor(rand(st) * 5)];
      personalFoul(st, d, fouler, 'intentional', key(t, handler));
      substitutions(st, d, 'foul');
      var miss = freeThrows(st, t, handler, 2);
      return afterFreeThrows(st, t, miss);
    }
    // possession length (transition is quicker), never past the shot clock or period
    var dur = st.ctx.transition ? between(st, 3, 8) : early ? between(st, P.v25.early.dur[0], P.v25.early.dur[1]) * (98 / pace)
      : between(st, 7, 23) * (98 / pace) * (st.v >= 2 ? PLAYBOOK.durationScale : 1) * (st.v >= 22 ? P.v22.halfCourt : 1) * (st.v >= 25 ? P.v25.halfCourt : 1) * (st.v >= 27 ? P.v27.halfCourt : 1) * (st.v >= 29 ? DPress().HALF_COURT : 1);
    if (tzOn(st, 'pace')) dur *= Math.pow(100 / tz(st, 'pace'), st.ctx.transition ? TZ.paceTrans : TZ.paceHalf[tz(st, 'pace') < 100 ? 0 : 1]);   // league pace (the shot clock still caps it)
    if (used) dur = Math.max(st.ctx.transition ? 1.5 : 2, dur - used);             // version 25: the outlet / push / handoff already ran
    if (resume != null) dur = Math.max(1, resume + 0.5);
    if (front) dur = Math.max(2, dur - 4);   // the set picks up where it stopped (the clock stops on the dead ball), not from scratch
    var lateClock = false, heave = false, hunt = false;
    if (fc31 && fc31.k === 'slow') dur += FCP().secs('slow', rand(st));               // version 31: the press ate the bring-up
    // version 29: the defense spends the clock (scripts/defense-press.js) — on a fresh half-court trip only
    if (st.v >= 29 && DPress() && !fc31 && !st.ctx.transition && !early && resume == null && !front && !st.ctx.second && st.shotClock >= 20 && st.clock > 40 && st.pz) {
      var DPr = DPress(), mn29 = guard(st, t, handler), pr29 = [];
      if (mn29 != null) {
        var dp29 = plr(st, d, mn29), hp29 = plr(st, t, handler);
        if (!(st.v >= 30 && st.ctx.zone) && chance(st, DPr.bleed({ pd: eff(st, d, mn29, 'perimeterDefense'), steal: eff(st, d, mn29, 'steal'), speed: eff(st, d, mn29, 'speed'), agility: eff(st, d, mn29, 'agility'),
            pressure: ten(dp29, 'onBallPressure'), energy: st.energy[d][mn29], aware: (ment(dp29, 'defConsistency') + ment(dp29, 'iq')) / 2 },
            { bh: eff(st, t, handler, 'ballHandling'), speed: eff(st, t, handler, 'speed'), iq: ment(hp29, 'iq'), clutch: ment(hp29, 'clutch') }))) {
          dur += DPr.secs('bleed', rand(st)); pr29.push({ k: 'bleed', d: mn29, h: handler });
        }
        var sys29 = schemeOf(st, d), sch29 = SQ() && SQ().SCHEMES[sys29] ? sys29 : 'balanced';
        if (DefA() && chance(st, DPr.reset(DefA().duel(oView(st, t, handler), dView(st, d, mn29)).contain, sch29))) {
          dur += DPr.secs('reset', rand(st)); pr29.push({ k: 'reset', d: mn29, h: handler });
        }
      }
      if (pr29.length) st.pz.press = pr29;
    }
    // version 33: hunting the mismatch (scripts/mismatch-hunt.js) — a fresh half-court trip against man-to-man
    if (st.v >= 33 && MMH() && Match() && !fc31 && !st.ctx.transition && !early && resume == null && !front && !st.ctx.second && !st.ctx.zone &&
        st.shotClock >= 20 && st.clock > 40 && st.pz) {
      var sH = st.on[t].indexOf(handler), mx33 = st.ctx.mx || {}, dOf = function (sl) { return st.on[d][mx33[sl] != null ? mx33[sl] : sl]; };
      if (sH !== -1) {
        var dH = dOf(sH), pairs33 = [], sch33 = SQ() ? SQ().SCHEMES[schemeOf(st, d)] : null;
        st.on[t].forEach(function (i, sl) {
          if (sl === sH) return;
          var swp = Match().switchChance(defM(st, d, dH), defM(st, d, dOf(sl)));     // the usual odds (matchupPass)
          if (sch33) swp = Math.min(0.95, swp * sch33.switchMult);
          pairs33.push({ s: i, offH: offM(st, t, handler), offS: offM(st, t, i), defH: defM(st, d, dH), defS: defM(st, d, dOf(sl)), useH: usage(st, t, handler), useS: usage(st, t, i), sw: swp });
        });
        var cand33 = MMH().candidates(Match().assess, pairs33);
        var best33 = cand33.reduce(function (a, c) { return Math.max(a, c.sw); }, 0);
        if (cand33.length && chance(st, MMH().want({ oatt: offTeam.coach.oatt, iq: ment(plr(st, t, handler), 'iq'), sw: best33 }))) {
          var c33 = cand33[pickWeighted(st, cand33.map(function (x, k) { return k; }), function (k) { return cand33[k].value; })];
          var sS = st.on[t].indexOf(c33.s), dS33 = dOf(sS);
          var h33 = { s: c33.s, b: handler, sw: chance(st, c33.sw), scram: false, pre: Object.assign({}, mx33) };
          dur += between(st, MMH().CONFIG.SECS[0], MMH().CONFIG.SECS[1]);
          if (h33.sw) {
            var dc = st.teams[d].coach || {};
            h33.scram = chance(st, MMH().scram({ datt: dc.datt, aware: (ment(plr(st, d, dH), 'iq') + ment(plr(st, d, dS33), 'iq')) / 2 }));
            if (!h33.scram) { var nm = Object.assign({}, mx33); swapMx(nm, sH, sS); st.ctx.mx = nm; }
          }
          st.pz.hunt = h33;
        }
      }
    }
    var cap34 = false, milk34 = false;                                               // version 35: the set died on the shot clock
    if (dur >= st.shotClock - 1) { dur = st.shotClock - between(st, 0.3, 1.8); lateClock = true; cap34 = true; }
    if (TF) {
      // version 27: the end-of-period clock (scripts/two-for-one.js)
      var c27 = st.clock, lead27 = st.score[t] - st.score[d], clutch27 = offTeam.coach && offTeam.coach.to ? offTeam.coach.to.clutch : 50, R27 = function () { return rand(st); };
      var v27 = { clock: c27, shotClock: st.shotClock, period: st.period, periods: st.rules.periods, lead: lead27, clutch: clutch27, transition: !!st.ctx.transition };
      if (buzz === 'heave') { dur = c27; heave = true; lateClock = true; }
      else if (buzz) {
        lateClock = true;
        dur = buzz === 'pullup' ? c27 - between(st, 0.2, Math.max(0.2, Math.min(1, c27 - 2.3)))
          : buzz === 'tip' ? c27 * between(st, 0.3, 0.8)
          : c27 < 1 ? c27 * between(st, 0.55, 0.95) : c27 - between(st, 0.2, Math.max(0.2, Math.min(0.8, c27 - 0.5)));
        emit(st, { t: 'clock', tm: t, p1: key(t, handler), k: buzz });
      } else {
        v27.bring = TF.bring({ entry: E27.k, transition: v27.transition, front: !!E27.front });
        var rel = fc31 && fc31.k === 'beat' ? null : TF.hunt(v27, R27), leave;   // version 31: a broken press is already running
        if (rel != null) {
          var hp27 = plr(st, t, handler), dn = chance(st, TF.deny({ pressure: avgTen(st, d, 'onBallPressure'), handle: attr(hp27, 'ballHandling') }));
          if (dn) rel -= TF.delay(R27);
          if (!dn || TF.stillOn(rel)) { hunt = true; dur = c27 - rel; st.ctx.transition = false; if (st.pz) st.pz.trans = false; emit(st, { t: 'clock', tm: t, p1: key(t, handler), k: 'hunt' }); }
          else { dur = Math.max(dur, c27 - rel); emit(st, { t: 'clock', tm: t, p1: key(t, handler), k: 'abort' }); }
        } else if (!(fc31 && fc31.k === 'beat') && (leave = TF.milk(v27, R27)) != null) {
          dur = st.shotClock - leave; lateClock = true; milk34 = true;
          emit(st, { t: 'clock', tm: t, p1: key(t, handler), k: 'milk' });
        } else if (c27 <= 24 && c27 - dur < 1.5) {
          dur = Math.max(c27 * 0.6, c27 - between(st, 0.3, 2.5)); lateClock = true;
        }
      }
    } else if (st.clock <= 3) {
      // almost nothing left: a quick heave / catch-and-shoot at the buzzer
      dur = st.clock;
      // a new possession needs the length of the floor: from the backcourt it's a heave
      heave = st.clock < 2.5 && !st.ctx.second;
      lateClock = true;
    } else if (st.clock <= 24 && st.clock - dur < 1.5) {
      // last shot of the period: hold for it
      dur = Math.max(st.clock * 0.6, st.clock - between(st, 0.3, 2.5));
      lateClock = true;
    }
    // turnovers (before a shot): ball security vs. pressure
    var hp = plr(st, t, handler);
    var tovP = (st.v >= 6 ? P.v6.turnover : P.turnover) * offTeam.coach.tov * (1 + (60 - (attr(hp, 'ballHandling') + attr(hp, 'pass')) / 2) / 160) * (1 + (55 - ment(hp, 'iq')) / 300) *
      (1 + (avgTen(st, d, 'gamble') - 40) / 300 + (avgTen(st, d, 'onBallPressure') - 50) / 400);
    if (st.v >= 24) {                                                                  // version 24: the ball handler's own defender
      var mn = guard(st, t, handler);
      if (mn != null) tovP *= clamp(1 + 0.14 * ((eff(st, d, mn, 'perimeterDefense') + eff(st, d, mn, 'steal')) / 2 - 62) / 14 + 0.07 * (ten(plr(st, d, mn), 'onBallPressure') - 50) / 25, 0.7, 1.35) * P.v24.tov;
    }
    if (st.v >= 25) tovP *= P.v25.tov;                                                // version 25: the hit-ahead and strip turnovers are new
    if (st.v >= 31 && FCP()) tovP *= FCP().TOV;                                       // version 31: the press's turnovers are new
    if (tzOn(st, 'tov')) tovP *= tz(st, 'tov');                                       // league turnover tendency
    if (!heave && !buzz && chance(st, tovP)) {
      run(st, Math.min(dur * between(st, 0.3, 0.9), st.clock));
      return turnover(st, t, handler);
    }
    // version 35: the late-clock scramble (scripts/late-clock.js) — the set died on the shot clock
    var lc34 = null;
    if (st.v >= 35 && LateC() && cap34 && !milk34 && !heave && !buzz && !hunt && !st.ctx.transition && st.clock > st.shotClock + 1 && st.on[t].indexOf(handler) !== -1) {   // the shot clock, not the period's, is running out
      var LC = LateC(), lcv = function (i) { var p = plr(st, t, i); return LC.rating({ bh: eff(st, t, i, 'ballHandling'), mid: eff(st, t, i, 'midRange'), three: eff(st, t, i, 'threePoint'),
        speed: eff(st, t, i, 'speed'), clutch: ment(p, 'clutch'), iq: ment(p, 'iq') }); };
      var rH = lcv(handler), best34 = null, rB = -1;
      st.on[t].forEach(function (i) { if (i === handler) return; var r = lcv(i); if (r > rB) { rB = r; best34 = i; } });
      var sw34 = best34 != null && chance(st, LC.swing({ h: rH, best: rB, iq: ment(plr(st, t, handler), 'iq') }));
      var lcS = sw34 ? best34 : handler, lcR = sw34 ? rB : rH, lcD = guard(st, t, lcS);
      var left34 = st.shotClock - dur;
      lc34 = { s: lcS, b: handler, sw: sw34, r: lcR };
      if (st.pz) st.pz.late = lc34;
      if (chance(st, LC.violation({ rating: lcR, pressure: lcD != null ? eff(st, d, lcD, 'perimeterDefense') : 55, swung: sw34 }) * tz(st, 'tov'))) {
        run(st, st.shotClock);
        narrate(st, { end: 'violation', late: 1 });
        st.stats[t][lcS].tov++;
        emit(st, { t: 'tov', tm: t, p1: null, k: 'shot clock violation', v: null });
        return changePossession(st, t, { deadBall: true });
      }
      var lk = LC.looks({ rating: lcR, speed: eff(st, t, lcS, 'speed'), layups: eff(st, t, lcS, 'layups'), mid: eff(st, t, lcS, 'midRange'), three: eff(st, t, lcS, 'threePoint'), left: sw34 ? left34 : null, t3: tz(st, 't3') });   // the swing can eat the time
      lc34.look = pickWeighted(st, Object.keys(lk), function (k) { return lk[k]; });
    }
    // shot clock violation (rare; version 35: only the late-clock scramble's, above)
    if (st.v < 35 && !heave && !buzz && st.clock > st.shotClock && chance(st, P.shotClockViolation * tz(st, 'tov'))) {
      run(st, st.shotClock);
      narrate(st, { end: 'violation' });
      st.stats[t][handler].tov++;
      emit(st, { t: 'tov', tm: t, p1: null, k: 'shot clock violation', v: null });
      return changePossession(st, t, { deadBall: true });
    }
    // non-shooting foul on the floor
    if (!heave && !buzz && chance(st, P.nonShootingFoul * P.foulRate * (st.rules.foulRate || 1) * tz(st, 'foul'))) {
      run(st, dur * between(st, 0.2, 0.7));
      var df = st.on[d][Math.floor(rand(st) * 5)];
      var defP = plr(st, d, df);
      if (chance(st, 0.18 + (50 - ment(defP, 'discipline')) / 400)) {
        // offensive foul (charge) instead
        var offIdx = st.on[t][Math.floor(rand(st) * 5)], drew = df, chg = null;
        if (st.v >= 24) {
          // version 24: a charge (the handler runs into a defender who takes it: the charge-takers) or an illegal screen (a screener, on the handler's man)
          if (chance(st, P.v24.charge)) {
            offIdx = handler; chg = { ch: 1 };
            drew = st.on[d][pickWeighted(st, [0, 1, 2, 3, 4], function (sl) { var p = plr(st, d, st.on[d][sl]); return Math.pow(Math.max(5, ten(p, 'chargeDraw')) / 50, 2) * (0.6 + ment(p, 'iq') / 125); })];
          } else {
            var scr = st.on[t].filter(function (i) { return i !== handler; });
            offIdx = scr[pickWeighted(st, [0, 1, 2, 3], function (k2) { return bigWeight(st, t, scr[k2]); })];
            drew = guard(st, t, handler) != null ? guard(st, t, handler) : df;
          }
        }
        narrate(st, { end: 'offFoul', who: offIdx });
        personalFoul(st, t, offIdx, 'offensive', key(d, drew), chg);
        st.stats[t][offIdx].tov++;
        emit(st, { t: 'tov', tm: t, p1: key(t, offIdx), k: 'offensive foul', v: st.stats[t][offIdx].tov });
        substitutions(st, t, 'foul');
        return changePossession(st, t, { deadBall: true, offTO: true });
      }
      var kindNS = chance(st, 0.12) ? 'loose ball' : 'personal';
      var dfl = narrate(st, { end: 'foul', holder: handler });
      if (dfl && 'end' in dfl) return dfl.end;              // version 6: deflected before the foul
      personalFoul(st, d, df, kindNS, key(t, handler));
      substitutions(st, d, 'foul'); substitutions(st, t, 'dead ball');
      if (inBonus(st, d)) { var m2 = freeThrows(st, t, handler, 2); return afterFreeThrows(st, t, m2); }
      st.ctx.keepShotClock = true; st.shotClock = Math.max(st.shotClock, 14);
      st.ctx.transition = false; st.ctx.second = false;
      if (st.v >= 4) st.ctx.entry = { k: 'side' };
      return null;                                          // same team inbounds: possession continues
    }
    run(st, dur);
    if (buzz && !heave) return shoot(st, t, { lateClock: true, buzz: buzz, shooter: bz ? bz.shooter : handler, passer: bz ? bz.passer : null });
    return shoot(st, t, { lateClock: lateClock, heave: heave, hunt: hunt, late: lc34 });
  }

  /* --- The end-of-period clock (version 27; rules in scripts/two-for-one.js) --------------- */
  // the ball comes in past half court: a timeout advanced it, an offensive rebound, a loose ball the
  // offense kept, or a side out in the frontcourt (a stoppage that kept the shot clock under a full reset)
  function frontcourt(st, ent) {
    return !!(ent.front || ent.k === 'orb' || ent.k === 'loose' || (ent.k === 'side' && st.shotClock < st.rules.shotClock));
  }
  // the last trip's catch-and-shoot or tip: the shooter (a shooter off the catch / a big for the lob or
  // tip) and the passer (the offensive rebounder kicking it out, else the best passer inbounding it)
  function buzzPlayers(st, t, kind, ent) {
    var on = st.on[t], from = (ent.k === 'orb' || ent.k === 'loose') && on.indexOf(ent.i) !== -1 ? ent.i : null;   // the offensive rebounder / loose-ball winner kicks it out
    var pool = on.filter(function (i) { return i !== from; });
    var shooter = pool[pickWeighted(st, pool.map(function (x, j) { return j; }), function (j) {
      var p = plr(st, t, pool[j]);
      if (kind === 'tip') return Math.pow(attr(p, 'vertical') / 60, 2) * ({ C: 3, PF: 2, SF: 1 }[p.pos] || 0.4);
      return Math.pow(attr(p, 'threePoint') / 60, 3) * (0.5 + ten(p, 'catchShoot') / 100);
    })];
    var passer = from;
    if (passer == null) passer = on.filter(function (i) { return i !== shooter; }).sort(function (a, b) { return attr(plr(st, t, b), 'pass') - attr(plr(st, t, a), 'pass') || a - b; })[0];
    return { shooter: shooter, passer: passer };
  }
  // the last trip's look -> zone
  function buzzZone(st, t, sh, kind) {
    if (kind === 'tip') return 'rim';
    var d = 1 - t, need3 = st.period >= st.rules.periods && st.score[d] - st.score[t] === 3;
    if (need3) return 'three';
    var w = kind === 'catch' ? { three: Math.pow(attr(sh, 'threePoint') / 60, 2), corner3: 0.4 * Math.pow(attr(sh, 'threePoint') / 60, 2), long: 0.45 }
      : { three: Math.pow(attr(sh, 'threePoint') / 60, 2), long: 0.6 * Math.pow(attr(sh, 'midRange') / 60, 2), mid: 0.3 };
    return pickWeighted(st, Object.keys(w), function (k) { return w[k]; });
  }
  function buzzType(st, sh, zone, kind) {
    var three = zone === 'three' || zone === 'corner3' || zone === 'deep3';
    if (kind === 'tip') {
      var dunker = attr(sh, 'dunk') >= 60 && attr(sh, 'vertical') >= 50 && (!tzOn(st, 'dnk') || chance(st, clamp(tz(st, 'dnk'), 0, 1)));   // the league's Dunk tendency
      return dunker ? 'alley-oop dunk' : chance(st, 0.5) ? 'alley-oop layup' : 'tip shot';
    }
    if (kind === 'catch') return three ? 'catch-and-shoot three-pointer' : 'catch-and-shoot jumper';
    return three ? 'pull-up three-pointer' : 'pull-up jump shot';
  }

  /* --- late-game intentional fouls (version 5) -------------------------------------
     The rules (when to foul, whom, who fouls, flagrant odds) live in
     scripts/intentional-foul.js; this carries the foul out on the game state.
     Called by possession() for the offense t, before a handler is chosen.
       -> undefined  no foul: play the possession normally
          null       the offense keeps the ball (a foul to give, a flagrant, or the
                     clock ran out first) — step() calls possession() again, which
                     asks the gate again (or ends the period at 0.0)
          'change'   two free throws were taken; afterFreeThrows() moved the ball on */
  function intentionalFoul(st, t) {
    var d = 1 - t, F = Foul();
    if (!F || !st.rules.intentional) return undefined;
    if (st.v >= 26 && st.ctx.entry && st.ctx.entry.k === 'drb' && st.ctx.entry.fg === 0) return undefined;   // version 26: they chose to play it straight up
    var R = function () { return rand(st); };
    var margin = st.score[d] - st.score[t];
    var U = st.v >= 28 && margin === 3 ? Up3() : null, front28 = false;
    var call;
    if (U) {
      // version 28: fouling up 3 (scripts/foul-up3.js)
      front28 = frontcourt(st, st.ctx.entry || { k: 'dead' });
      var bon28 = st.teamFouls[d] + 1 >= bonusLimit(st) || (st.clock <= 120 && st.lastTwoFouls[d] + 1 >= 2);
      var uw = st.on[t].map(function (i) { return usage(st, t, i); }), us = uw.reduce(function (a, b) { return a + b; }, 0) || 1;
      var ft28 = st.on[t].reduce(function (a, i, k) { return a + attr(plr(st, t, i), 'freeThrow') * uw[k] / us; }, 0);
      var lg = st.teams[d].coach && st.teams[d].coach.late;
      call = U.decide({ period: st.period, periods: st.rules.periods, clock: st.clock, margin: margin, front: front28, bonus: bon28, ft: ft28,
        up3: lg ? lg.up3 : undefined }, R);
    } else call = F.decide({ period: st.period, periods: st.rules.periods, clock: st.clock, shotClock: st.shotClock, margin: margin,
      coach: st.teams[d].coach && st.teams[d].coach.late }, R);
    if (!call) return undefined;
    // the offense gets the ball to its handler (and away from poor free-throw shooters)
    var eh = st.v >= 25 && st.ctx.entry && st.ctx.entry.k === 'drb' ? st.ctx.entry.h : null;   // version 25: the defense fouls whoever has it
    var target = eh != null && st.on[t].indexOf(eh) !== -1 ? eh : F.pickTarget(st.on[t].map(function (i) {
      var p = plr(st, t, i); return { i: i, pos: p.pos, usage: usage(st, t, i), ft: attr(p, 'freeThrow') };
    }), R);
    narrateStart(st, t, target);
    var wrap = between(st, U ? U.CONFIG.wrap[0] : F.CONFIG.wrapUp[0], U ? U.CONFIG.wrap[1] : F.CONFIG.wrapUp[1]);
    run(st, U ? Math.min(wrap, st.clock * U.CONFIG.wrapShare) : wrap);   // inbound + wrap-up (version 28 up 3: the grab on the catch, before the clock is gone)
    if (st.clock <= 0.05) { st.pz = null; return null; }                  // they ran out the clock: period over
    if (U) {
      // version 28: the grab comes too late, the handler is already rising into a three
      var fl28 = F.pickFouler(st.on[d].map(function (i) { return { i: i, pf: st.stats[d][i].pf, ovr: plr(st, d, i).ovr }; }), st.rules.foulLimit, R);
      var hp28 = plr(st, t, target), fp28 = plr(st, d, fl28);
      if (chance(st, U.late({ front: front28, iq: ment(hp28, 'iq'), three: attr(hp28, 'threePoint'), discipline: ment(fp28, 'discipline'), fiq: ment(fp28, 'iq') })))
        return shoot(st, t, { lateClock: true, buzz: 'pullup', shooter: target, up3: fl28 });
    }
    narrate(st, { end: 'foul', holder: target, late: true });
    return takeFoul(st, t, target, call.kind === 'up3' ? 'take-up3' : 'take', margin);
  }
  // the foul itself (versions 5+; version 26's foul game too): who fouls, a flagrant / clear path, the bonus
  function takeFoul(st, t, target, kind, margin) {
    var d = 1 - t, F = Foul(), R = function () { return rand(st); };
    var fouler = F.pickFouler(st.on[d].map(function (i) { return { i: i, pf: st.stats[d][i].pf, ovr: plr(st, d, i).ovr }; }), st.rules.foulLimit, R);
    var fp = plr(st, d, fouler), tk = key(t, target);
    // edge case: the grab is ruled flagrant (or, on a break, a clear path): two shots and the ball
    if (chance(st, F.flagrantChance({ discipline: ment(fp, 'discipline'), iq: ment(fp, 'iq') }))) {
      var fk = st.ctx.transition ? 'clear path' : 'flagrant 1';
      personalFoul(st, d, fouler, fk, tk, { r: 1, d: margin });
      substitutions(st, d, 'foul');
      freeThrows(st, t, target, 2, fk === 'clear path' ? 'clear-path' : 'flagrant');
      return sideOut(st, t);
    }
    // bonus counts THIS foul: the 5th team foul, or the 2nd in the period's last two minutes
    var bonus = st.teamFouls[d] + 1 >= bonusLimit(st) || (st.clock <= 120 && st.lastTwoFouls[d] + 1 >= 2);
    personalFoul(st, d, fouler, kind, tk, { r: bonus ? 1 : 0, d: margin });
    substitutions(st, d, 'foul');
    if (bonus) return afterFreeThrows(st, t, freeThrows(st, t, target, 2));
    return sideOut(st, t);                                               // a foul to give
  }
  // same team inbounds from the side; shot clock at least 14 (as for any non-shooting foul)
  function sideOut(st, t) {
    substitutions(st, t, 'dead ball');
    st.ctx.keepShotClock = true; st.shotClock = Math.max(st.shotClock, 14);
    st.ctx.transition = false; st.ctx.second = false;
    st.ctx.entry = { k: 'side' };
    return null;
  }

  // version 13: who camps in the lane / goaltends: bigs
  function bigWeight(st, t, i) {
    var p = plr(st, t, i), POSW = { C: 2.2, PF: 1.6, SF: 0.7, SG: 0.3, PG: 0.2 };
    return (POSW[p.pos] || 1) * (typeof p.h === 'number' ? Math.pow(p.h / 80, 4) : 1);
  }

  function avgTen(st, t, k) { return st.on[t].reduce(function (s, i) { return s + ten(plr(st, t, i), k); }, 0) / 5; }

  // version 31: the press forces a turnover in the backcourt (a trap) or an 8-second violation
  function pressTurnover(st, t, handler, f) {
    var d = 1 - t, C = FCP().CONFIG, eight = f.k === 'eight';
    run(st, Math.min(FCP().secs(eight ? 'eightSecs' : 'trapSecs', rand(st)), st.clock - 0.1));
    var kind = eight ? '8-second violation' : chance(st, 0.55) ? 'bad pass' : 'lost ball', thief = null;
    var stP31 = tzOn(st, 'stl') ? clamp(C.steal * tz(st, 'stl'), 0, 0.98) : C.steal;   // the league's Steal Tendency: a steal or a dead ball, same turnover
    if (!eight && chance(st, stP31)) {
      thief = st.on[d][pickWeighted(st, [0, 1, 2, 3, 4], function (s) {
        var i = st.on[d][s], p = plr(st, d, i);
        return Math.pow(attr(p, 'steal') / 50, 2) * (0.6 + attr(p, 'speed') / 100) * (i === f.d ? 2 : 1);
      })];
      f.d = thief;                                                                   // the fcp row names the trapper
    }
    narrate(st, { end: 'tov', who: handler, kind: kind });
    st.stats[t][handler].tov++;
    if (eight) emit(st, { t: 'tov', tm: t, p1: null, k: kind, v: null });          // a team turnover (the box charges the handler)
    else emit(st, { t: 'tov', tm: t, p1: key(t, handler), k: kind, v: st.stats[t][handler].tov });
    if (thief != null) {
      st.stats[d][thief].stl++; st.stats[d][thief].defl++;
      emit(st, { t: 'steal', tm: d, p1: key(d, thief), v: st.stats[d][thief].stl, k: 'trap', p2: key(t, handler) });
      return changePossession(st, t, { live: true, offTO: true, transition: chance(st, fastBreak(st, 0.8)), entry: { k: 'steal', i: thief } });
    }
    substitutions(st, t, 'dead ball'); substitutions(st, d, 'dead ball');
    return changePossession(st, t, { deadBall: true, offTO: true });
  }

  function turnover(st, t, handler) {
    var d = 1 - t;
    var r = rand(st);
    var stealable = r < 0.78;
    var kind = r < 0.45 ? 'bad pass' : r < 0.78 ? 'lost ball' : r < 0.86 ? 'traveling' : r < 0.9 ? 'out of bounds' : r < 0.93 ? 'double dribble' : r < 0.95 ? 'backcourt violation' : 'out of bounds';
    var whoBy = 'use';
    if (st.v >= 13 && !stealable) {                      // version 13: the full list of dead-ball turnovers
      var acc = 0.78, row = P.v13.kinds[P.v13.kinds.length - 1];
      for (var q = 0; q < P.v13.kinds.length; q++) { acc += P.v13.kinds[q][1]; if (r < acc) { row = P.v13.kinds[q]; break; } }
      kind = row[0]; whoBy = row[2];
    }
    var who = kind === 'bad pass' || whoBy === 'team' ? handler
      : st.on[t][pickWeighted(st, [0, 1, 2, 3, 4], function (s) { return whoBy === 'big' ? bigWeight(st, t, st.on[t][s]) : usage(st, t, st.on[t][s]); })];
    narrate(st, { end: 'tov', who: who, kind: kind });
    if (whoBy === 'team') {
      st.stats[t][who].tov++;                                            // as for the shot clock: the box charges the handler,
      emit(st, { t: 'tov', tm: t, p1: null, k: kind, v: null });        // the play-by-play reads as a team turnover
    } else {
      st.stats[t][who].tov++;
      emit(st, { t: 'tov', tm: t, p1: key(t, who), k: kind, v: st.stats[t][who].tov });
    }
    if (st.v >= 16 && stealable) {
      // version 16: picked off / stripped (or thrown away out of bounds) by the defense's pressure
      var SV = P.v16.steal, man = guard(st, t, who), hp = plr(st, t, who), lost = kind === 'lost ball';
      var dScore = st.on[d].reduce(function (a, i) {
        var p = plr(st, d, i), w = i === man ? 2 : 1;
        return a + w * ((attr(p, 'steal') - 60) + 0.5 * (attr(p, lost ? 'perimeterDefense' : 'steal') - 60) + (ten(p, lost ? 'onBallPressure' : 'gamble') - 50) / 5);
      }, 0) / 6;
      var oScore = (attr(hp, lost ? 'ballHandling' : 'pass') - 60) + (ment(hp, 'iq') - 50) / 10;
      var stP = clamp(SV.base + SV.span * (dScore - oScore), SV.min, SV.max);
      if (tzOn(st, 'stl')) stP = clamp(stP * tz(st, 'stl'), 0, 0.98);                 // league steal tendency: steal or dead ball, same turnover
      if (chance(st, stP)) {
        var thief16 = st.on[d][pickWeighted(st, [0, 1, 2, 3, 4], function (s) {
          var p = plr(st, d, st.on[d][s]);
          return Math.pow(attr(p, 'steal') / 50, 2) * (0.5 + ten(p, lost ? 'onBallPressure' : 'gamble') / 80) * (st.on[d][s] === man ? (lost ? SV.strip : 1.5) : 1);
        })];
        st.stats[d][thief16].stl++; st.stats[d][thief16].defl++;
        var se16 = emit(st, { t: 'steal', tm: d, p1: key(d, thief16), v: st.stats[d][thief16].stl });
        if (st.v >= 24) { se16.k = lost ? (thief16 === man ? 'strip' : 'pickpocket') : 'lane'; se16.p2 = key(t, who); }   // version 24: what kind, from whom
        return changePossession(st, t, { live: true, offTO: true, transition: chance(st, fastBreak(st, 0.55)), entry: { k: 'steal', i: thief16 } });
      }
    } else if (stealable && chance(st, st.v >= 7 ? P.v7.stealShare : st.v >= 6 ? P.v6.stealShare : P.stealShare)) {
      var thief = st.on[d][pickWeighted(st, [0, 1, 2, 3, 4], function (s) { var p = plr(st, d, st.on[d][s]); return Math.pow(attr(p, 'steal') / 50, 2) * (0.5 + ten(p, 'gamble') / 80); })];
      st.stats[d][thief].stl++;
      if (st.v >= 6) st.stats[d][thief].defl++;            // a steal is a deflection too
      emit(st, { t: 'steal', tm: d, p1: key(d, thief), v: st.stats[d][thief].stl });
      return changePossession(st, t, { live: true, offTO: true, transition: chance(st, 0.55), entry: { k: 'steal', i: thief } });
    }
    substitutions(st, t, 'dead ball'); substitutions(st, d, 'dead ball');
    return changePossession(st, t, { deadBall: true, offTO: true });
  }

  /* --- Two-stage possession pipeline (version 2) ----------------------------------- */

  var PLAYS = ['three', 'rim', 'post', 'mid'];
  var SYS_DEFAULT = { three: 0.37, rim: 0.31, post: 0.11, mid: 0.21 };
  // How much a player WANTS this kind of play (his tendency for it, 0–100)
  function playFit(p, play) {
    if (play === 'three') return ten(p, 'threePoint');
    if (play === 'rim') return Math.max(ten(p, 'rimAttack'), ten(p, 'drive'));
    if (play === 'post') return ten(p, 'postUp');
    return ten(p, 'midRange');
  }
  function naturalPlay(p) { return PLAYS.slice().sort(function (a, b) { return playFit(p, b) - playFit(p, a); })[0]; }

  // version 19: on a rim call the handler may find the screener rolling to the basket instead.
  // How often: the handler's pick-and-roll tendency; who: the screeners on the floor (low
  // pick-and-roll handler tendency = screener), bigs first, by their finishing. -> index or null
  function rollMan(st, t, hIdx, h) {
    var V = P.v19.roll, mates = st.on[t].filter(function (i) { return i !== hIdx; });
    var w = mates.map(function (i) {
      var q = plr(st, t, i), scr = (100 - ten(q, 'pnrHandler')) / 100;
      return Math.pow(scr, 2) * (V.pos[q.pos] || 0) * Math.max(attr(q, 'layups'), attr(q, 'dunk')) / 60;
    });
    var tot = w.reduce(function (a, b) { return a + b; }, 0);
    if (!tot || !chance(st, V.base * ten(h, 'pnrHandler') / 100 * Math.min(1, tot / V.full))) return null;
    return mates[pickWeighted(st, [0, 1, 2, 3], function (k) { return w[k]; })];
  }

  // position fit for a play call: version 19, then version 18 overrides, then the playbook
  function positionFit(st, play, pos) {
    if (st.v >= 19 && P.v19.fit[play][pos] != null) return P.v19.fit[play][pos];
    if (st.v >= 18 && P.v18.fit[play][pos] != null) return P.v18.fit[play][pos];
    return PLAYBOOK.positionFit[play][pos];
  }

  // Stage 1 — the coach's system calls a play and a target
  function callPlay(st, t, ctx, exclude) {
    var coach = st.teams[t].coach, sys = coach.sys || SYS_DEFAULT, w = {};
    PLAYS.forEach(function (k) {
      w[k] = sys[k];
      if (ctx.transition) w[k] *= PLAYBOOK.situation.transition[k];
      if (ctx.lateClock) w[k] *= PLAYBOOK.situation.lateClock[k];
      if (ctx.afterKick) w[k] *= PLAYBOOK.situation.afterKick[k];
      if (ctx.early) w[k] *= P.v25.early.play[k];                                  // version 25: early offense attacks before the shell is set
      if (ctx.hunt) w[k] *= TwoF().PLAY[k];                                        // version 27: the 2-for-1's quick shot
    });
    if (st.v >= 21) w.three *= P.v21.three;     // version 21: more threes (NBA share)
    if (st.v >= 30 && st.ctx.zone && !ctx.transition && ZoneD()) ZoneD().plays(w);   // version 30: against a zone
    var b1p = st.v >= 32 && st.ctx.b1 && !ctx.transition ? st.ctx.b1 : null;        // version 32: the box-and-one
    if (b1p) w.three *= B1().CONFIG.sq.three;
    var mm33 = st.v >= 33 && MMH() && !ctx.transition && !st.ctx.zone ? mismatches(st, t) : null;   // version 33: attack the mismatch
    if (mm33) mm33 = mm33.filter(function (m) { return m.i !== exclude; });
    if (mm33 && mm33.length) {
      var m33 = mm33[pickWeighted(st, mm33.map(function (x, k) { return k; }), function (k) { return usage(st, t, mm33[k].i); })];
      if (chance(st, MMH().attack(ment(plr(st, t, m33.i), 'iq'))))
        return { play: m33.kind === 'post' ? 'post' : chance(st, MMH().CONFIG.DRIVE) ? 'rim' : 'mid', target: m33.i, mm: m33.kind };
    }
    if (st.tz) { w.__base3 = w.three / (w.three + w.rim + w.post + w.mid); shapeShots(st, w, ['rim', 'post'], ['mid']); }   // league shot selection
    var play = pickWeighted(st, PLAYS, function (k) { return w[k]; });
    var slots = [0, 1, 2, 3, 4].filter(function (sl) { return st.on[t][sl] !== exclude; });
    var target = st.on[t][pickWeighted(st, slots, function (sl) {
      var i = st.on[t][sl], w8 = usage(st, t, i) * (positionFit(st, play, plr(st, t, i).pos) || 1);
      if (b1p && i === b1p.s) w8 *= B1().CONFIG.usage;                              // version 32: the star is face-guarded
      if (tzOn(st, 'iso')) w8 *= Math.pow(Math.max(0.25, tz(st, 'iso')), creation(plr(st, t, i)) - 0.4);   // isolation: the creators get the call
      // version 16: a kick-out finds the shooters
      if (ctx.kicked && st.v >= 16 && (play === 'three' || play === 'mid')) w8 *= Math.pow(1 + P.v16.kickShooter * (attr(plr(st, t, i), play === 'three' ? 'threePoint' : 'midRange') - 60) / 30, 2);
      return w8;
    })];
    return { play: play, target: target };
  }

  // Stage 1 → 2, with resets: -> { shooter, zone, style, penalty, foulBoost, kickFrom, forced }
  function runPlay(st, t, ctx) {
    var resets = 0, exclude = null, kickFrom = null, afterKick = false;
    st.pb = st.pb || { plays: 0, resets: 0, clashes: 0, clashChecks: 0, clashPass: 0, forced: 0, drawFoul: 0, floater: 0 };
    for (;;) {
      var call = callPlay(st, t, { transition: ctx.transition, lateClock: ctx.lateClock, afterKick: afterKick, kicked: kickFrom != null, early: ctx.early && resets === 0, hunt: ctx.hunt && resets === 0 }, exclude);
      var p = plr(st, t, call.target), fit = playFit(p, call.play);
      var canReset = resets < PLAYBOOK.reset.maxPerPossession && st.shotClock > PLAYBOOK.reset.seconds[1] + 1 && st.clock > PLAYBOOK.reset.minPeriodClock && !ctx.transition && !ctx.hunt;   // version 27: the 2-for-1's quick shot doesn't reset
      st.pb.plays++;
      // Conflict: the call doesn't suit him -> Basketball IQ / Discipline check
      if (fit < PLAYBOOK.clashBelow) {
        st.pb.clashes++;
        var ic = PLAYBOOK.iqCheck;
        var smart = clamp(ic.base + (ment(p, 'iq') - 50) * ic.iq + (ment(p, 'discipline') - 50) * ic.discipline, ic.min, ic.max);
        if (canReset) st.pb.clashChecks++;                 // (no time / resets left: no choice but to force it)
        if (canReset && chance(st, smart)) {                 // pass: give it up, burn a few seconds, re-roll for someone else
          st.pb.clashPass++; resets++; st.pb.resets++;
          if (st.pz) st.pz.resets.push({ i: call.target, play: call.play, clash: true });
          spend(st, between(st, PLAYBOOK.reset.seconds[0], PLAYBOOK.reset.seconds[1]));
          exclude = call.target; kickFrom = call.target; afterKick = false;
          continue;
        }
        st.pb.forced++;                                      // fail: forces his own best play, spacing broken
        return finish(call.target, naturalPlay(p), 'shoot', PLAYBOOK.forcePenalty, true);
      }
      // Stage 2 — his tendencies decide how he resolves it
      var R = PLAYBOOK.resolve, opts = { shoot: R.shoot * (0.5 + fit / 100) };
      if (canReset) opts.reset = R.reset * (ten(p, 'passFirst') + ten(p, 'driveKick')) / 200 * (0.6 + (st.teams[t].coach.move == null ? 0.5 : st.teams[t].coach.move));
      if (canReset && st.v >= 16) opts.reset *= Math.pow(attr(p, 'pass') / P.v16.passing.pass, P.v16.resetPass);   // version 16: playmakers move it on
      if (canReset && st.v >= 18 && (call.play === 'rim' || call.play === 'mid')) opts.reset *= 1 - P.v18.resetCreate * creation(p);   // version 18: a creator called to attack keeps it
      if (canReset && st.tz) opts.reset *= tz(st, 'ast') * Math.pow(Math.max(0.25, tz(st, 'iso')), -(0.4 + 0.6 * creation(p)));   // league ball movement / isolation
      if (call.play === 'rim' || call.play === 'post') opts.drawFoul = R.drawFoul * ten(p, 'rimAttack') / 100 * attr(p, 'strength') / 60;
      if (call.play === 'rim') opts.floater = R.floater * ten(p, 'floater') / 100;
      var act = pickWeighted(st, Object.keys(opts), function (k) { return opts[k]; });
      if (act === 'reset') {
        resets++; st.pb.resets++;
        if (st.pz) st.pz.resets.push({ i: call.target, play: call.play, clash: false });
        spend(st, between(st, PLAYBOOK.reset.seconds[0], PLAYBOOK.reset.seconds[1]));
        exclude = call.target; kickFrom = call.target; afterKick = call.play === 'rim';
        continue;
      }
      if (st.v >= 19 && act === 'shoot' && call.play === 'rim' && !ctx.transition) {   // version 19: the handler hits the roll man
        var roller = rollMan(st, t, call.target, p);
        if (roller != null) { st.pb.roll = (st.pb.roll || 0) + 1; kickFrom = call.target; return finish(roller, 'rim', 'shoot', -PLAYBOOK.systemLook, false); }
      }
      return finish(call.target, call.play, act, -PLAYBOOK.systemLook, false);   // negative penalty = bonus
    }
    function finish(target, play, act, penalty, forced) {
      var p2 = plr(st, t, target), zone, style = null, boost = 1;
      if (play === 'three' && tzOn(st, 't3') && tz(st, 't3') === 0) play = 'mid';   // league three-point tendency 0: no threes, even a forced one
      if (act === 'drawFoul') { st.pb.drawFoul++; zone = 'rim'; boost = PLAYBOOK.drawFoulBoost; penalty += PLAYBOOK.drawFoulPenalty; }
      else if (act === 'floater') { st.pb.floater++; zone = 'close'; style = 'floater'; }
      else if (play === 'three') {
        var deep = Tend() ? Tend().simProfile({ tendencies: p2.ten }).shotType.deepThree : 0.05;
        zone = chance(st, deep) ? 'deep3' : chance(st, ten(p2, 'catchShoot') / 100 * 0.45) ? 'corner3' : 'three';
      } else if (play === 'rim') zone = 'rim';
      else if (play === 'post') { zone = 'close'; style = 'post'; }
      else zone = chance(st, ctx.lateClock ? 0.55 : 0.42) ? 'long' : 'mid';
      return { shooter: target, zone: zone, style: style, penalty: penalty, foulBoost: boost, kickFrom: kickFrom === target ? null : kickFrom, forced: forced };
    }
  }
  /* --- Assist attribution (version 9) --------------------------------------------------
     NBA scoring: an assist is a pass that leads directly to a made field goal, so the
     shot's own creation decides it, not who passed last. Shot types created off the
     dribble or by the scorer alone never take an assist; a catch-and-shoot / off-screen
     / alley-oop finish always came from a pass; other looks may come either way. */
  var ASSIST = {
    selfMade: /pull-up|stepback|fadeaway|contested|running jumper|putback|tip shot|heave/,
    fromPass: /catch-and-shoot|off-screen|alley-oop/,
    isoDrive: 0.6,      // drives: the share of a pure isolation scorer's (iso 100) drives he creates himself
    postUp: 0.6,        // a called post-up: how often the entry leads to the finish (vs. working his man over)
    lob: 0.08           // a lob is the play on this share of potentially assisted rim looks
  };
  // version 9: the teammate whose pass created this made shot, or null (self-created)
  function creditedPasser(st, t, shIdx, sh, zone, type, plan, ctx) {
    if (st.v >= 16) return creditedPasser16(st, t, shIdx, sh, zone, type, plan, ctx);
    if (ctx.putback || ctx.heave || zone === 'heave' || ASSIST.selfMade.test(type)) return null;
    var mates = st.on[t].filter(function (i) { return i !== shIdx; });
    var kick = plan && plan.kickFrom != null && mates.indexOf(plan.kickFrom) !== -1 ? plan.kickFrom : null;
    function pick() {
      if (kick != null) return kick;                         // the reset / kick-out pass found him
      return mates[pickWeighted(st, [0, 1, 2, 3], function (s) { var p = plr(st, t, mates[s]); return Math.pow(attr(p, 'pass') / 55, 2.2) * (0.4 + ten(p, 'passFirst') / 70); })];
    }
    if (ASSIST.fromPass.test(type)) return pick();          // he caught it and finished: the pass made the shot
    if (plan && plan.forced) return null;                    // forced his own play (isolation, spacing broken)
    // a basket off his own steal or his own offensive rebound, no pass after it
    var en = st.pz && st.pz.entry;
    if (en && en.i === shIdx && (en.k === 'steal' || en.k === 'orb' || en.k === 'loose') && kick == null) return null;
    var pc = kick != null ? PLAYBOOK.kickAssist : P.assisted[zone] * (0.75 + avgTen(st, t, 'passFirst') / 200);
    var drive = /driving|floater/.test(type) || (zone === 'rim' && !ctx.transition && !/standing|alley/.test(type));
    if (drive) pc *= 1 - ASSIST.isoDrive * ten(sh, 'iso') / 100;            // beat his man himself vs. the pass opened the lane
    else if (ctx.style === 'post') pc *= ASSIST.postUp;                     // extended post-up vs. a quick finish off the entry
    return chance(st, pc) ? pick() : null;
  }

  // version 16: how well a player creates their own shot (0 = only off a pass, 1 = a star creator)
  function creation(p) { return clamp(0.45 * (attr(p, 'ballHandling') - 55) / 20 + 0.3 * ten(p, 'drive') / 100 + 0.25 * ten(p, 'iso') / 100, 0, 1); }
  // version 16: the passers on the floor (Pass, Basketball IQ, pass-first tendency) scale how often a look comes off a pass
  function passingFactor(st, t, mates) {
    var G = P.v16.passing, n = mates.length || 1, pa = 0, pf = 0, iq = 0;
    mates.forEach(function (i) { var p = plr(st, t, i); pa += attr(p, 'pass'); pf += ten(p, 'passFirst'); iq += ment(p, 'iq'); });
    pa /= n; pf /= n; iq /= n;
    return clamp(Math.pow(pa / G.pass, G.exp) * (1 + G.pfSpan * (pf - G.pf) / 50) * (1 + G.iqSpan * (iq - G.iq) / 50), G.min, G.max);
  }
  // version 16: the teammate whose pass created this made shot, or null (self-created). Same
  // self-created rules as version 9; who is finishing and who is passing decide the rest.
  function creditedPasser16(st, t, shIdx, sh, zone, type, plan, ctx) {
    var V = P.v16;
    if (ctx.putback || ctx.heave || zone === 'heave' || ASSIST.selfMade.test(type)) return null;
    var mates = st.on[t].filter(function (i) { return i !== shIdx; });
    var kick = plan && plan.kickFrom != null && mates.indexOf(plan.kickFrom) !== -1 ? plan.kickFrom : null;
    var rimLook = zone === 'rim' || /driving|floater/.test(type), H = st.pz ? st.pz.H : null;
    function pick() {
      if (kick != null) return kick;                         // the kick-out / swing pass found the shooter
      // the playmakers: pick-and-roll handlers feed the rim, drive-and-kick players the shooters
      return mates[pickWeighted(st, [0, 1, 2, 3], function (s) {
        var p = plr(st, t, mates[s]);
        return Math.pow(attr(p, 'pass') / 55, V.pickExp) * (0.3 + ten(p, 'passFirst') / 80 + (rimLook ? ten(p, 'pnrHandler') : ten(p, 'driveKick')) / 100) * (0.8 + ment(p, 'iq') / 250) *
          (mates[s] === H ? 1 + V.handler : 1);
      })];
    }
    if (ASSIST.fromPass.test(type)) return pick();          // caught it and finished: the pass made the shot
    if (plan && plan.forced) return null;                    // forced the shooter's own play (isolation, spacing broken)
    var en = st.pz && st.pz.entry;                           // a basket off the scorer's own steal / offensive rebound, no pass after it
    if (en && en.i === shIdx && (en.k === 'steal' || en.k === 'orb' || en.k === 'loose') && kick == null) return null;
    var pc;
    if (kick != null) pc = V.kick;
    else {
      var f = passingFactor(st, t, mates), c = creation(sh);
      if (ctx.transition && zone === 'rim') pc = V.transition * f;                                     // the ahead / outlet pass
      else if (zone === 'rim') pc = (1 - (V.selfRim[0] + (V.selfRim[1] - V.selfRim[0]) * c) * (/standing/.test(type) ? V.standing : 1)) * f;
      else if (/driving|floater/.test(type)) pc = (1 - (V.selfClose[0] + (V.selfClose[1] - V.selfClose[0]) * c)) * f;
      else if (ctx.style === 'post') pc = P.assisted.close * ASSIST.postUp * f;                         // the entry, then a quick finish
      else if (zone === 'corner3') pc = V.corner3;
      else pc = (V[zone] != null ? V[zone] : P.assisted[zone]) * f;
    }
    if (tzOn(st, 'ast')) pc *= tz(st, 'ast');                                           // league assist tendency
    return chance(st, Math.min(0.98, pc)) ? pick() : null;
  }

  // time passes while the ball moves (never past the shot clock or the period)
  function spend(st, sec) { run(st, Math.max(0, Math.min(sec, st.shotClock - 1, st.clock - 0.5))); }

  /* --- Shot quality (version 23; rules in scripts/shot-quality.js) ----------------------
     The contest level of the shot about to go up, from the five defenders on the floor and the
     offense's execution. info (from narrate's chain, when there is one): { kick, offScreen,
     switched, iso }. Main random stream: one draw for a breakdown, one for the level.
     -> { q, brk: null | { k, df (defender at fault, slot) } } */
  var SQ_SELF = /pull-up|stepback|fadeaway|running jumper/;
  function shotQuality(st, t, shIdx, zone, type, ctx, plan, info) {
    if (zone === 'heave') return { q: null, brk: null };
    var M = SQ(), d = 1 - t, defIdx = guard(st, t, shIdx), sh = plr(st, t, shIdx), g = M.group(zone);
    info = info || {};
    var drive = /driving|floater|running/.test(type) || (zone === 'rim' && !ctx.transition && !ctx.putback && !/standing|alley/.test(type));
    var mates = st.on[t].filter(function (i) { return i !== shIdx; }), five = st.on[d];
    function avg(arr, fn) { return arr.reduce(function (a, i) { return a + fn(i); }, 0) / (arr.length || 1); }
    var perimLook = g !== 'inside' || drive;
    var onBall = defIdx == null ? 60 : drive ? 0.7 * eff(st, d, defIdx, 'perimeterDefense') + 0.3 * eff(st, d, defIdx, 'interiorDefense')
      : eff(st, d, defIdx, perimLook ? 'perimeterDefense' : 'interiorDefense');
    var note = defIdx != null && Match() ? Match().assess(offM(st, t, shIdx), defM(st, d, defIdx), g === 'inside' && !drive ? 'post' : drive ? 'drive' : 'jumper') : null;
    var unit = avg(five, function (i) { return drive ? (eff(st, d, i, 'perimeterDefense') + eff(st, d, i, 'interiorDefense')) / 2 : eff(st, d, i, perimLook ? 'perimeterDefense' : 'interiorDefense'); });
    var rim = five.filter(function (i) { return i !== defIdx; }).reduce(function (m, i) {
      return Math.max(m, eff(st, d, i, 'interiorDefense') * 0.5 + eff(st, d, i, 'blocks') * 0.3 + ten(plr(st, d, i), 'helpBlock') * 0.2);
    }, 0);
    var cd = st.teams[d].coach || {}, co = st.teams[t].coach || {};
    var def = { onBall: onBall, note: note ? note.kind : null, unit: unit, rim: rim,
      aware: avg(five, function (i) { var p = plr(st, d, i); return (ment(p, 'defConsistency') + ment(p, 'iq')) / 2; }),
      energy: avg(five, function (i) { return st.energy[d][i]; }),
      morale: avg(five, function (i) { var p = plr(st, d, i); return typeof p.mo === 'number' ? p.mo : 60; }),
      coach: typeof cd.datt === 'number' ? cd.datt : 50, scheme: schemeOf(st, d) || 'balanced' };
    var off = { creation: creation(sh), iq: ment(sh, 'iq'), spacing: avg(mates, function (i) { return eff(st, t, i, 'threePoint'); }),
      passing: passingFactor(st, t, mates), move: co.move == null ? 0.5 : co.move, coach: typeof co.oatt === 'number' ? co.oatt : 50 };
    var A = P.v21.attention, share = g === 'inside' ? usage(st, t, shIdx) : 0;
    var look = { zone: zone, type: type, transition: !!ctx.transition, kick: !!(info.kick || ctx.kick), offScreen: !!info.offScreen || /off-screen/.test(type),
      switched: !!info.switched, catchShoot: /catch-and-shoot/.test(type), alley: /alley/.test(type), iso: !!info.iso, self: SQ_SELF.test(type),
      forced: !!(plan && plan.forced), lateClock: !!ctx.lateClock, putback: !!ctx.putback, post: ctx.style === 'post' || (zone === 'close' && /hook|post|turnaround/.test(type)),
      drive: drive, star: share > A.from ? share - A.from : 0 };
    // version 24: the defensive actions of the possession (defensePass) — after help, a missed rotation leaves
    // the shooter wide open; otherwise they shift the contest and bound it (contained: at least a contest and no
    // breakdown; beaten: never a heavy contest; a closeout in time: at least a contest), and rule out the breakdowns
    // they contradict
    var dv = st.v >= 24 ? info.dv || null : null;
    if (dv && dv.rot === 0) return { q: 0, brk: { k: 'rotate', df: dv.rotBy } };
    if (st.v >= 24) look.dx = (dv ? dv.dx : 0) + (P.v24.base[g] || 0);
    if (st.v >= 32 && st.ctx.b1 && !ctx.transition && !ctx.putback) {                 // version 32: the box-and-one
      if (shIdx === st.ctx.b1.s) { def.scheme = cd.dsys && M.SCHEMES[cd.dsys] ? cd.dsys : 'balanced'; look.dx = (look.dx || 0) + B1().CONFIG.sq.chase; }   // the star: chased, in man
      else look.dx = (look.dx || 0) + B1().thin(st.ctx.b1.sp);                         // the four: a zone one short, worse against shooters
    }
    if (st.v >= 33 && MMH() && defIdx != null && !ctx.transition && !ctx.putback && !st.ctx.zone) {   // version 33: attacking a switched mismatch
      var sl33 = st.on[t].indexOf(shIdx), mxq = st.ctx.mx || {};
      if (sl33 !== -1 && mxq[sl33] != null && mxq[sl33] !== sl33) {
        var k33 = MMH().kindOf(Match().assess, offM(st, t, shIdx), defM(st, d, defIdx));
        if (k33 && (k33 === 'post' ? look.post : drive || look.self)) look.dx = (look.dx || 0) + MMH().CONFIG.EDGE[k33];
      }
    }
    var r = M.assess(look, off, def), brkP = r.brk;
    if (dv) {
      var k0 = Object.keys(r.kinds).reduce(function (a, k) { return a + r.kinds[k]; }, 0);
      if (dv.rot === 1) { delete r.kinds.help; delete r.kinds.closeout; }
      if (dv.tback === 1) delete r.kinds.transition;
      var k1 = Object.keys(r.kinds).reduce(function (a, k) { return a + r.kinds[k]; }, 0);
      brkP = k0 ? brkP * k1 / k0 : 0;
      if (dv.tback === 0) brkP = Math.min(0.5, brkP * DefA().CONFIG.back.brk[0]);
      if (dv.minQ >= 1 || dv.rot === 1) brkP = 0;                  // the shooter's own defender stayed in front, or the rotation got there: no breakdown
    }
    if (chance(st, brkP)) {
      var ks = Object.keys(r.kinds), k = ks[pickWeighted(st, ks.map(function (x, j) { return j; }), function (j) { return r.kinds[ks[j]]; })];
      return { q: 0, brk: { k: k, df: defIdx } };
    }
    var u = rand(st), q = 0, acc = r.p[0];
    while (q < 3 && u >= acc) { q++; acc += r.p[q]; }
    if (dv) q = Math.max(dv.rot === 1 ? Math.max(1, dv.minQ) : dv.minQ, Math.min(dv.maxQ, q));   // a closeout in time: never wide open
    return { q: q, brk: null };
  }

  function shoot(st, t, opts, putbackIdx) {
    var d = 1 - t;
    if (st.v >= 24) st.ctx.dv = null;                    // version 24: set by narrate's defensive actions for this shot only
    var ctx = { transition: st.ctx.transition, lateClock: opts.lateClock, putback: putbackIdx != null, heave: opts.heave,
      early: st.v >= 25 && !!st.ctx.early, strip: st.v >= 25 && !!st.ctx.strip };   // version 25: early offense; a strip's shot at the rim
    if (st.v >= 27) { ctx.buzz = opts.buzz || null; ctx.hunt = !!opts.hunt; if (ctx.buzz) ctx.transition = false; }
    if (st.v >= 28 && opts.up3 != null) ctx.up3 = opts.up3;
    var lc34 = st.v >= 35 && opts.late && opts.late.look && st.on[t].indexOf(opts.late.s) !== -1 ? opts.late : null;   // version 35: the late-clock scramble's shot
    if (lc34) ctx.late = lc34;                          // version 28: fouled rising into the three (the fouler)   // version 27: the last trip's look; the 2-for-1's early shot
    st.ctx.strip = false;
    var leakFrom = st.v >= 26 && st.ctx.leak != null ? st.ctx.leak : null;           // version 26: the breakaway off the foul game's long outlet
    st.ctx.leak = null; if (leakFrom != null) ctx.leak = true;
    // version 2: the two-stage pipeline picks the shooter and the look (putbacks and heaves skip it)
    var plan = st.v >= 2 && putbackIdx == null && !opts.heave && !ctx.buzz && !lc34 ? runPlay(st, t, ctx) : null;
    var shIdx = ctx.buzz ? opts.shooter : lc34 ? lc34.s : plan ? plan.shooter : putbackIdx != null ? putbackIdx : st.on[t][pickWeighted(st, [0, 1, 2, 3, 4], function (s) {
      return usage(st, t, st.on[t][s]) * (st.v >= 32 && st.ctx.b1 && !ctx.transition && st.on[t][s] === st.ctx.b1.s ? B1().CONFIG.usage : 1); })];   // version 32
    var sh = plr(st, t, shIdx);
    if (plan) { ctx.style = plan.style; ctx.penalty = plan.penalty; ctx.foulBoost = plan.foulBoost; ctx.forced = plan.forced; }
    if (ctx.hunt) ctx.penalty = (ctx.penalty || 0) + TwoF().PENALTY.hunt;
    if (ctx.buzz) ctx.penalty = (ctx.penalty || 0) + TwoF().PENALTY[ctx.buzz];
    if (lc34) ctx.penalty = (ctx.penalty || 0) + LateC().penalty(lc34.r);
    var zone = ctx.leak ? 'rim' : ctx.buzz ? buzzZone(st, t, sh, ctx.buzz) : lc34 ? LateC().ZONE[lc34.look] : plan ? plan.zone : chooseZone(st, t, sh, ctx);
    var loc = shotLocation(st, zone);
    var passer = null, type;
    if (st.v >= 9) {
      // version 9: the look first (a lob is a designed play), then whether a pass created it
      ctx.alley = zone === 'rim' && !ctx.putback && !ctx.heave && !ctx.buzz && !lc34 && !ctx.transition && !(plan && plan.forced) && chance(st, P.assisted.rim * ASSIST.lob * lobFactor(st, sh) * tz(st, 'ast'));
      if (st.v >= 16) ctx.kick = !!(plan && plan.kickFrom != null && plan.kickFrom !== shIdx && st.on[t].indexOf(plan.kickFrom) !== -1);
      type = ctx.buzz ? buzzType(st, sh, zone, ctx.buzz) : lc34 ? LateC().TYPE[lc34.look] : shotType(st, sh, loc, ctx);
      passer = ctx.buzz ? (ASSIST.fromPass.test(type) ? opts.passer : null) : lc34 ? null : creditedPasser(st, t, shIdx, sh, zone, type, plan, ctx);   // v34: the scramble's shot is self-created
      if (ctx.leak) passer = leakFrom;                                              // the long outlet set it up
    } else {
    // potential assist decided before the shot (passer exists)
    if (plan && plan.kickFrom != null && st.on[t].indexOf(plan.kickFrom) !== -1 && chance(st, PLAYBOOK.kickAssist)) {
      passer = plan.kickFrom;                                // the reset pass found him
    } else if (!ctx.putback && !ctx.heave && chance(st, P.assisted[zone] * (0.75 + avgTen(st, t, 'passFirst') / 200) * (plan && plan.forced ? 0.4 : 1))) {
      var mates = st.on[t].filter(function (i) { return i !== shIdx; });
      passer = mates[pickWeighted(st, [0, 1, 2, 3], function (s) { var p = plr(st, t, mates[s]); return Math.pow(attr(p, 'pass') / 55, 2.2) * (0.4 + ten(p, 'passFirst') / 70); })];
      ctx.alley = zone === 'rim' && chance(st, 0.08);
    }
    type = shotType(st, sh, loc, ctx);
    }
    var s = st.stats[t][shIdx];
    var value = loc.value;
    // version 9: what the play-by-play calls it. A jumper right off his own offensive rebound caught no
    // pass, so it isn't a catch-and-shoot / off-screen shot (the make chance still uses the engine's type)
    var shown = st.v >= 9 && ctx.putback && ASSIST.fromPass.test(type) ? (value === 3 ? 'three-point jump shot' : 'jump shot') : type;
    // commentary before the shot is resolved (it never reads the outcome); version 6 may
    // end the possession here on a deflection, or make the shot harder if the offense recovered
    st.ctx.sq = null;
    if (!ctx.putback) {
      var dfl = narrate(st, { end: 'shot', shooter: shIdx, passer: ctx.buzz ? opts.passer : passer, type: type, zone: zone, heave: opts.heave || !!ctx.buzz, buzz: ctx.buzz,
        quality: st.v >= 23 ? function (info) { return shotQuality(st, t, shIdx, zone, type, ctx, plan, info); } : null });
      if (dfl && 'end' in dfl) { st.ctx.sq = null; return dfl.end; }
      if (dfl) ctx.penalty = (ctx.penalty || 0) + dfl.penalty;
    }
    // version 23: the contest level (from narrate's hook, else here: putbacks, heaves, a play with no narration)
    var sq = null;
    if (st.v >= 23) {
      sq = ctx.leak ? { q: 0, brk: null } : st.ctx.sq || shotQuality(st, t, shIdx, zone, type, ctx, plan, null);   // version 26: nobody back
      if (!st.ctx.sq && sq.brk) emit(st, { t: 'brk', tm: t, p1: sq.brk.df != null ? key(d, sq.brk.df) : null, p2: key(t, shIdx), k: sq.brk.k });
      st.ctx.sq = null;
      ctx.q = sq.q;
      var dv = st.v >= 24 ? st.ctx.dv : null;
      if (st.v >= 24) st.ctx.helpOrb = st.v < 29 && !!(dv && dv.help);                  // (version 29: box-outs instead, below)
      // what the play-by-play calls it agrees with the contest
      if (sq.q != null && sq.q <= 1 && /^contested /.test(shown)) shown = value === 3 ? 'three-point jump shot' : 'jump shot';
      else if (sq.q === 3 && (shown === 'jump shot' || shown === 'three-point jump shot')) shown = value === 3 ? 'contested three-pointer' : 'contested jump shot';
    }
    // block?
    var bk = st.v >= 12 ? blockers(st, t, d, shIdx, zone) : null;
    if (bk && dv && (zone === 'rim' || zone === 'close')) {
      // version 24: the help defender who came over, the defender back in transition: the likelier blockers (the chance is the group's)
      bk.c = bk.c.map(function (w, sl) { var i = st.on[d][sl]; return w * (i === dv.hd ? DefA().CONFIG.helpBlock : 1) * (ctx.transition && i === dv.back ? DefA().CONFIG.back.block : 1); });
    }
    var blockP = bk ? Math.min(P.v12.cap, P.v12.base[zone] * bk.strength * (/dunk/.test(type) ? P.v12.dunk : 1) * (st.v >= 21 ? P.v21.block : 1))
      : P.block[zone] * avgBlock(st, d) * (/dunk/.test(type) ? 0.45 : 1);
    if (sq) blockP = Math.min(P.v12.cap * 1.5, blockP * SQ().blockFactor(sq.q));        // version 23: by the contest
    if (tzOn(st, 'blk')) blockP = clamp(blockP * tz(st, 'blk'), 0, 0.6);              // league block tendency
    var blocked = chance(st, blockP);
    var mc = makeChance(st, t, sh, shIdx, loc, type, ctx) * (bk && P.v12.make[zone] ? P.v12.make[zone] : 1);
    var acc = value === 3 ? 'a3' : 'a2';
    if (tzOn(st, acc)) mc = clamp(mc * tz(st, acc), 0, 0.99);                          // league shooting accuracy (after difficulty)
    if (ctx.up3 != null) { blocked = false; mc *= Up3().CONFIG.late.make; }            // version 28: grabbed on the way up
    var make = !blocked && chance(st, mc);
    // shooting foul (draw: strength, attacking style; fouler: discipline)
    var foulP = (P.foulOnShot[zone] || 0) * P.foulRate * (st.rules.foulRate || 1) * (0.75 + (attr(sh, 'strength') + ten(sh, 'rimAttack')) / 400) * (/dunk/.test(type) ? 1.2 : 1) * (ctx.foulBoost || 1) * (st.v >= 21 ? P.v21.foul : 1) * tz(st, 'foul');
    if (sq) foulP *= SQ().foulFactor(sq.q);                                             // version 23: contact comes with the contest
    var fouled = !blocked && chance(st, foulP);
    if (st.v >= 29 && ctx.leak) fouled = false;                                         // version 29: nobody caught the breakaway, so nobody fouls it (the draw stays)
    var defIdx = guard(st, t, shIdx);
    if (st.v >= 29 && DPress()) st.ctx.box = DPress().box(dv, zone === 'rim' || zone === 'close', sq && sq.q, defIdx);   // version 29: who is out of box-out position
    var bx32 = st.v >= 32 && st.ctx.b1 ? 1 : undefined;                                // version 32: a box-and-one trip's shot
    var zn30 = st.v >= 30 && st.ctx.zone && !bx32 ? 1 : undefined; st.ctx.zoneReb = !!(zn30 || bx32);   // version 30: a zone trip's shot
    var u3x = null;
    if (ctx.up3 != null) { fouled = true; defIdx = ctx.up3; u3x = { u3: 1 }; }         // version 28: the fouler who came too late
    // version 8: one defensive reaction that follows from what actually happened (before the shot line)
    if (sq) {
      // version 23: the defensive reaction follows the contest (decided before the shot), never the result
      // (version 24: not after the shooter's own duel or a helper's contest, which already said it)
      var rq = dv && (dv.duelS || dv.hd != null) ? null : quality23Reaction(st, t, shIdx, zone, type, sq, passer);
      if (rq) emit(st, { t: 'react', tm: t, p1: key(d, defIdx), p2: key(t, shIdx), k: rq });
    } else if (st.v >= 8 && Match() && !fouled && !ctx.putback && !opts.heave && !ctx.transition) {
      var nx = st.ctx.nx || { iso: {}, scr: {} }, jump = /mid|long|three|corner3|deep3/.test(zone), om = offM(st, t, shIdx), dm = defM(st, d, defIdx);
      var drv = /driving|floater|running/.test(type) || (zone === 'rim' && !!nx.iso[shIdx] && !/alley|putback|tip/.test(type));
      var note = Match().assess(om, dm, jump ? 'jumper' : drv ? 'drive' : 'post');
      var rk = Match().reaction({ made: make, blocked: blocked, jumper: jump, drive: drv, offScreen: nx.scr[shIdx] != null, switched: nx.scr[shIdx] === 1,
        iso: !!nx.iso[shIdx], type: type }, note, dm, function () { return nrand(st); });
      // version 9: a pass made this look, so no "he beat his man" / "he created separation" line
      if (st.v >= 9 && passer != null && make && (rk === 'beaten' || rk === 'separation')) rk = null;
      if (rk) emit(st, { t: 'react', tm: t, p1: key(d, defIdx), p2: key(t, shIdx), k: rk });
    }
    if (fouled && !make) {
      // missed while fouled: not a field goal attempt
      st.ctx.deferTech = true;
      personalFoul(st, d, defIdx, 'shooting', key(t, shIdx), u3x);
      st.ctx.deferTech = false;
      substitutions(st, d, 'foul');
      emit(st, { t: 'shotFouled', tm: t, p1: key(t, shIdx), st: shown, z: zone, d: loc.d, x: loc.x, y: loc.y, df: st.v >= 8 ? key(d, defIdx) : undefined, q: sq && sq.q != null ? sq.q : undefined, zn: zn30, bx: bx32,
        hd: dv && dv.hd != null ? key(d, dv.hd) : undefined });
      if (st.ctx.pendTech) { var ptq = st.ctx.pendTech; st.ctx.pendTech = null; technical(st, ptq); }
      var lastMiss = freeThrows(st, t, shIdx, value);
      return afterFreeThrows(st, t, lastMiss);
    }
    s.fga++; if (value === 3) s.tpa++;
    if (make) {
      s.fg++; if (value === 3) s.tp++; s.pts += value;
      var assistKey = null, astVal = null;
      if (passer != null) { st.stats[t][passer].ast++; assistKey = key(t, passer); astVal = st.stats[t][passer].ast; }
      addPoints(st, t, value, shIdx, { paint: loc.d <= 8 });
      emit(st, { t: 'shot', tm: t, p1: key(t, shIdx), p2: assistKey, st: shown, z: zone, d: loc.d, x: loc.x, y: loc.y, r: 1, pts: value, v: s.pts, v2: astVal, k: fouled ? 'and-one' : '', df: st.v >= 8 ? key(d, defIdx) : undefined, q: sq && sq.q != null ? sq.q : undefined, hd: dv && dv.hd != null ? key(d, dv.hd) : undefined, zn: zn30, bx: bx32 });
      if (st.v >= 27 && TwoF()) { var fl27 = TwoF().flight(st.clock, function () { return rand(st); }); if (fl27 != null) run(st, Math.min(st.clock, fl27)); }   // version 27: the ball in the air late in a period
      if (fouled) {
        personalFoul(st, d, defIdx, 'shooting', key(t, shIdx), u3x);
        substitutions(st, d, 'foul');
        var lm = freeThrows(st, t, shIdx, 1, 'and-one');
        return afterFreeThrows(st, t, lm);
      }
      return changePossession(st, t, { made: true });
    }
    emit(st, { t: 'shot', tm: t, p1: key(t, shIdx), st: shown, z: zone, d: loc.d, x: loc.x, y: loc.y, r: 0, pts: 0, v: s.pts, k: blocked ? 'blocked' : '', df: st.v >= 8 ? key(d, defIdx) : undefined, q: sq && sq.q != null ? sq.q : undefined, hd: dv && dv.hd != null ? key(d, dv.hd) : undefined, zn: zn30, bx: bx32 });
    if (blocked) {
      var blk = bk ? st.on[d][pickWeighted(st, [0, 1, 2, 3, 4], function (sl) { return bk.c[sl]; })]
        : st.on[d][pickWeighted(st, [0, 1, 2, 3, 4], function (sl) { var p = plr(st, d, st.on[d][sl]); return Math.pow(attr(p, 'blocks') / 50, 2.4) * (0.4 + ten(p, 'helpBlock') / 70); })];
      st.stats[d][blk].blk++;
      var be2 = emit(st, { t: 'block', tm: d, p1: key(d, blk), v: st.stats[d][blk].blk });
      if (dv && ctx.transition && blk === dv.back && dv.tback === 1) be2.k = 'chase';     // version 24: the defender who got back
    }
    return afterMiss(st, t, { zone: zone, blocked: blocked });
  }

  // version 23: a defensive reaction that follows the contest level (commentary stream: it never changes the game)
  function quality23Reaction(st, t, shIdx, zone, type, sq, passer) {
    if (sq.q == null || sq.brk || st.ctx.transition || /putback|tip|heave|alley/.test(type)) return null;
    var jump = /mid|long|three|corner3|deep3/.test(zone), drive = /driving|floater|running/.test(type), r = nrand(st);
    if (sq.q === 3) return jump ? 'contest' : drive ? 'walled' : 'contest';
    if (sq.q === 2) return r < 0.35 ? (jump || !drive ? 'contest' : 'walled') : null;
    if (sq.q === 0 && passer == null) return jump && SQ_SELF.test(type) ? (r < 0.6 ? 'separation' : null) : drive ? (r < 0.6 ? 'beaten' : null) : null;
    return null;
  }

  // version 12: each defender's share of a block on this shot -> { c: [per on-floor slot], strength }.
  // Rim protector value: (Blocks / 60) ^ exp (fatigue-adjusted), helped by the help-block tendency.
  // Inside: everyone, the shooter's defender counting def times as much; jumpers: his defender only.
  // strength is 1 for a league-average group, so P.v12.base sets the league rate.
  function blockers(st, t, d, shIdx, zone) {
    var V = P.v12, own = guard(st, t, shIdx), inside = zone === 'rim' || zone === 'close';
    var c = st.on[d].map(function (i) {
      var p = plr(st, d, i), rp = Math.pow(eff(st, d, i, 'blocks') / 60, V.exp);
      if (inside) return rp * (0.5 + ten(p, 'helpBlock') / 100) * (i === own ? V.def : 1);
      return i === own ? rp : 0;
    });
    var sum = c.reduce(function (a, b) { return a + b; }, 0);
    return { c: c, strength: Math.pow(sum / (inside ? V.insideNorm : V.jumperNorm), V.team) };
  }

  function avgBlock(st, d) { return st.on[d].reduce(function (s, i) { var p = plr(st, d, i); return s + Math.pow(attr(p, 'blocks') / 55, 1.5) * (0.5 + ten(p, 'helpBlock') / 100); }, 0) / 5; }

  // info (version 25): the missed shot { zone, blocked } — what kind of rebound it gives
  function afterMiss(st, t, info) {
    if (st.clock <= 0.05) return changePossession(st, t, { deadBall: true });
    var ftMiss = st.v >= 28 && info && info.zone === 'ft';
    var noFlight = ftMiss && st.clock < Up3().CONFIG.ftClock;
    if (!noFlight) run(st, Math.min(st.clock, between(st, 0.6, 1.6)));  // the ball in the air (version 28: a free throw late in a period runs none: the clock starts on the touch)
    if (st.clock <= 0.05) return changePossession(st, t, { deadBall: true });
    var rb = rebound(st, t, ftMiss && info.imiss ? { imiss: true } : null);
    if (rb.team === t) {
      // offensive rebound: shot clock resets to 14; maybe a putback
      st.ctx.second = true; st.ctx.transition = false;
      var need3 = ftMiss && info.imiss && st.score[1 - t] - st.score[t] >= 3;   // version 28: down 3 off the intentional miss: kick it out for the three
      if (rb.idx != null && !need3 && st.clock > 1 && chance(st, P.putback * (plr(st, t, rb.idx).pos === 'C' || plr(st, t, rb.idx).pos === 'PF' ? 1 : 0.55))) {
        run(st, between(st, 0.5, 2.5));
        st.shotClock = st.rules.orbReset;
        return shoot(st, t, {}, rb.idx);
      }
      st.ctx.keepShotClock = true; st.shotClock = st.rules.orbReset;
      if (st.v >= 4) st.ctx.entry = rb.idx == null ? { k: 'side' } : { k: 'orb', i: rb.idx };
      if (rb.idx == null) substitutions(st, t, 'dead ball');
      return null;                                              // same team keeps it
    }
    if (st.v >= 25 && rb.idx != null && PostReb()) return postRebound(st, t, rb.idx, info || {});   // version 25: what the rebounder does with it
    var push = st.teams[1 - t].players[rb.idx != null ? rb.idx : 0];
    var trans = rb.idx != null && chance(st, fastBreak(st, P.transition + ten(push, 'transition') / 500));
    return changePossession(st, t, { live: true, transition: trans, entry: rb.idx == null ? { k: 'dead' } : { k: 'drb', i: rb.idx } });
  }

  /* --- Post-rebound decisions (version 25; rules in scripts/post-rebound.js) ----------------
     Right after player ri of the other team (o) took the defensive rebound of team t's miss:
     contact first, then the clock, then the live transition. The 'prb' event follows the 'reb' row;
     its branch's clock tick runs at once (game and shot clock) and comes off the next possession's
     length (st.ctx.used). The next possession's ball handler is the player holding it (entry.h). */
  // the primary ball handler on the floor (ex: left out)
  function primaryHandler(st, t, ex) {
    var best = null, bv = -1;
    st.on[t].forEach(function (i) {
      if (i === ex) return;
      var p = plr(st, t, i), v = (eff(st, t, i, 'ballHandling') + ten(p, 'pnrHandler')) * (p.pos === 'PG' ? 1.25 : p.pos === 'SG' ? 1.1 : 1);
      if (v > bv) { bv = v; best = i; }
    });
    return best;
  }
  function postRebound(st, t, ri, info) {
    var PR = PostReb(), o = 1 - t, R = function () { return rand(st); };
    var rp = plr(st, o, ri), crash = avgTen(st, t, 'crashGlass'), lead = st.score[o] - st.score[t];
    var type = PR.reboundType({ zone: info.zone, blocked: !!info.blocked, crash: crash, big: rp.pos === 'C' || rp.pos === 'PF' }, R);
    // the crasher nearest the ball: Crash the Glass × Offensive Rebounding
    var cr = st.on[t][pickWeighted(st, [0, 1, 2, 3, 4], function (sl) { var p = plr(st, t, st.on[t][sl]); return Math.pow(Math.max(5, ten(p, 'crashGlass')) / 50, 1.5) * Math.pow(attr(p, 'offensiveRebounding') / 50, 1.5); })];
    var ct = PR.contact({ type: type, crash: crash, security: 0.6 * eff(st, o, ri, 'strength') + 0.4 * eff(st, o, ri, 'ballHandling'),
      pressure: 0.6 * eff(st, t, cr, 'steal') + 0.4 * ten(plr(st, t, cr), 'crashGlass') }, R);
    changePossession(st, t, { live: true, entry: { k: 'drb', i: ri } });          // the rebounding team has it: a full shot clock
    st.shotClock = st.rules.shotClock;
    var e = { t: 'prb', tm: o, p1: key(o, ri), rt: type };
    function tick(k) { return run(st, Math.min(st.clock, between(st, PR.TICK[k][0], PR.TICK[k][1]))); }
    function done(k, h, extra) {                                                  // the ball is in h's hands; the next possession plays out
      e.k = k; if (h !== ri) e.p2 = key(o, h);
      Object.keys(extra || {}).forEach(function (x) { if (x !== 'early' && x !== 'transition' && x !== 'drag') e[x] = extra[x]; });
      emit(st, e);
      var used = tick(k);
      st.ctx.keepShotClock = true; st.ctx.used = used;
      st.ctx.transition = !!(extra && extra.transition); st.ctx.early = !!(extra && extra.early);
      st.ctx.entry = { k: 'drb', i: ri, h: h, pr: k, drag: extra && extra.drag ? 1 : undefined };
      if (e.fg === 0) st.ctx.entry.fg = 0;                                          // version 26: they play this one straight up
      return 'change';
    }
    // 1) contact: the crashers dig in before he chins it
    if (ct === 'secure') { e.cn = 1; e.p3 = key(t, cr); type = e.rt = 'traffic'; }
    else if (ct) {
      e.k = ct; e.p3 = key(t, cr); emit(st, e); tick('contact');
      if (st.clock <= 0.05 && ct !== 'strip') return 'change';                    // the period ran out on the scramble
      if (ct !== 'strip') st.shotClock = st.rules.shotClock;                        // a held ball or a ball knocked out: nobody had it yet
      if (ct === 'tie') {
        // held ball: a jump ball between the two (NBA rule; no possession arrow)
        var jv = function (side, i) { var p = plr(st, side, i); return eff(st, side, i, 'vertical') + (typeof p.h === 'number' ? (p.h - 79) * 2.5 : 0) + eff(st, side, i, 'strength') / 4; };
        var win = chance(st, clamp(0.5 + (jv(o, ri) - jv(t, cr)) / 200, 0.25, 0.75)) ? o : t, jumper = win === o ? ri : cr;
        var tipTo = st.on[win].filter(function (i) { return i !== jumper; })[pickWeighted(st, [0, 1, 2, 3], function (k) { var pos = plr(st, win, st.on[win].filter(function (i) { return i !== jumper; })[k]).pos; return pos === 'PG' || pos === 'SG' ? 1.6 : 1; })];
        var j0 = o === 0 ? ri : cr, j1 = o === 1 ? ri : cr;
        emit(st, { t: 'jumpBall', tm: win, p1: key(0, j0), p2: key(1, j1), k: key(win, tipTo) });   // play resumes from the tip: no substitutions
        if (win === t) changePossession(st, o, {});                                 // the shooting team wins the tip: its ball again
        st.ctx.entry = { k: 'tip', i: tipTo };
        return 'change';
      }
      if (ct === 'oob') {
        // knocked out of bounds off the crasher: the rebounding team inbounds, the shot clock never started
        var ds = st.stats[t][cr]; ds.defl = (ds.defl || 0) + 1;
        emit(st, { t: 'defl', tm: t, p1: key(t, cr), p2: key(o, ri), k: 'oob', v: ds.defl, v2: 2 });   // v2 2: off a rebound
        substitutions(st, o, 'dead ball'); substitutions(st, t, 'dead ball');
        st.shotClock = st.rules.shotClock; st.ctx.keepShotClock = false; st.ctx.entry = { k: 'side' };
        return 'change';
      }
      // strip: turnover on the rebounder, the steal to the crasher, and his shot at the rim
      st.stats[o][ri].tov++;
      if (tzOn(st, 'stl') && tz(st, 'stl') < 1 && !chance(st, tz(st, 'stl'))) {
        // league steal tendency under 1: the ball is knocked off the rebounder out of bounds instead (the same turnover, no steal)
        emit(st, { t: 'tov', tm: o, p1: key(o, ri), k: 'out of bounds', v: st.stats[o][ri].tov });
        substitutions(st, o, 'dead ball'); substitutions(st, t, 'dead ball');
        changePossession(st, o, { deadBall: true, offTO: true });
        st.shotClock = st.rules.shotClock;
        return 'change';
      }
      emit(st, { t: 'tov', tm: o, p1: key(o, ri), k: 'lost ball', v: st.stats[o][ri].tov });
      st.stats[t][cr].stl++; st.stats[t][cr].defl = (st.stats[t][cr].defl || 0) + 1;   // a steal is a deflection too
      emit(st, { t: 'steal', tm: t, p1: key(t, cr), p2: key(o, ri), k: 'strip', v: st.stats[t][cr].stl });
      changePossession(st, o, { live: true, offTO: true, entry: { k: 'steal', i: cr } });
      st.possId++; st.shotClock = st.rules.shotClock; st.ctx.strip = true;
      run(st, Math.min(st.clock, between(st, P.v25.strip[0], P.v25.strip[1])));
      if (st.clock <= 0.05) { st.ctx.strip = false; return 'change'; }
      return shoot(st, t, {}, cr);
    }
    // 2) the clock
    if (st.v >= 7 && Timeouts()) timeoutCaps(st);
    // version 26: the foul game (the trailing team within reach late) overrides everything below
    if (st.v >= 26 && FoulG() && Foul()) { var fgr = foulGame(st, t, ri, cr, type, e, lead, crash); if (fgr !== undefined) return fgr; }
    var gate = PR.clockGate({ period: st.period, periods: st.rules.periods, clock: st.clock, lead: lead, timeouts: st.timeouts ? st.timeouts[o] : 0,
      advanced: false, intentional: !!(Foul() && st.rules.intentional) });
    if (gate === 'timeout' && Timeouts()) {
      e.k = 'timeout'; emit(st, e); tick('timeout');
      if (st.clock <= 0.05) return 'change';
      callTimeout(st, o, { reason: 'advance' }, ri);
      return 'change';
    }
    if (gate === 'hold' || gate === 'timeout') return done('hold', st.clock < 3 ? ri : primaryHandler(st, o, null));   // race it up (the rebounder heaves it himself)
    if (gate === 'ft' && st.v < 26) {                                            // version 26: the foul game decides instead
      var ftb = st.on[o].slice().sort(function (a, b) { return attr(plr(st, o, b), 'freeThrow') - attr(plr(st, o, a), 'freeThrow') || a - b; })[0];
      return done('ft', ftb);
    }
    // 3) the three live transitions
    var rv = { pos: rp.pos, pass: eff(st, o, ri, 'pass'), iq: ment(rp, 'iq'), handle: eff(st, o, ri, 'ballHandling'), speed: eff(st, o, ri, 'speed'),
      trans: ten(rp, 'transition'), risky: ten(rp, 'riskyPass') };
    var pace = st.teams[o].coach.pace || 98, fb = tzOn(st, 'fb') || tzOn(st, 'pace') ? tz(st, 'fb') * Math.pow(tz(st, 'pace') / 100, TZ.paceFb) : 1;
    var lateLead = st.period >= st.rules.periods && st.clock <= PR.CONFIG.lateLead.clock && lead > 0;
    var br = PR.choose(PR.weights({ rebounder: rv, type: type, pace: pace, crash: crash, lateLead: lateLead, fb: fb }), R);
    if (br === 'safety') return done('safety', primaryHandler(st, o, null));        // chin-and-dump (a handler who rebounds brings it up)
    if (br === 'push') {
      var sp = st.on[t].map(function (i) { return eff(st, t, i, 'speed'); }).sort(function (a, b) { return b - a; });
      var go = chance(st, fastBreak(st, PR.breakChance('push', { speed: rv.speed, handle: rv.handle, back: (sp[0] + sp[1]) / 2, crash: crash })));
      return done('push', ri, { r: go ? 1 : 0, transition: go, early: !go, drag: !go });
    }
    // outlet: the short swing to the sideline guard, or a hit-ahead to the teammate leaking out
    var g = primaryHandler(st, o, ri), run_ = null, edge = -Infinity;
    st.on[o].forEach(function (i) {
      if (i === ri) return;
      var dm = guard(st, o, i), x = eff(st, o, i, 'speed') - (dm != null ? eff(st, t, dm, 'speed') : 60);
      if (x > edge) { edge = x; run_ = i; }
    });
    if (run_ != null && chance(st, PR.aheadShare({ rebounder: rv, edge: edge, pace: pace, crash: crash, fb: fb }))) {
      var dm2 = guard(st, o, run_), recover = dm2 != null ? eff(st, t, dm2, 'speed') : 60, stl = dm2 != null ? eff(st, t, dm2, 'steal') : 50;
      var ok = chance(st, PR.aheadSuccess({ rebounder: rv, runnerSpeed: eff(st, o, run_, 'speed'), recoverSpeed: recover, steal: stl }));
      if (ok) return done('ahead', run_, { r: 1, transition: true });
      e.k = 'ahead'; e.p2 = key(o, run_); e.r = 0; emit(st, e); tick('ahead');
      st.stats[o][ri].tov++;
      emit(st, { t: 'tov', tm: o, p1: key(o, ri), k: 'bad pass', v: st.stats[o][ri].tov });
      var stolenP = PR.aheadStolen(stl);
      if (tzOn(st, 'stl')) stolenP = clamp(stolenP * tz(st, 'stl'), 0, 0.98);       // league steal tendency: picked off or thrown away, same turnover
      if (dm2 != null && chance(st, stolenP)) {
        st.stats[t][dm2].stl++; st.stats[t][dm2].defl = (st.stats[t][dm2].defl || 0) + 1;
        emit(st, { t: 'steal', tm: t, p1: key(t, dm2), p2: key(o, ri), k: 'outlet', v: st.stats[t][dm2].stl });
        return changePossession(st, o, { live: true, offTO: true, transition: chance(st, fastBreak(st, Defl() ? Defl().transitionChance('steal', eff(st, t, dm2, 'speed')) : 0.55)), entry: { k: 'steal', i: dm2 } });
      }
      substitutions(st, o, 'dead ball'); substitutions(st, t, 'dead ball');
      return changePossession(st, o, { deadBall: true, offTO: true });              // thrown away: out of bounds
    }
    var gb = chance(st, fastBreak(st, PR.breakChance('outlet', { speed: eff(st, o, g, 'speed'), pace: pace })));
    return done('outlet', g, { r: gb ? 1 : 0, transition: gb, early: !gb });
  }

  /* --- The foul game after a defensive rebound (version 26; rules in scripts/foul-game.js) ---
     t: the trailing (shooting) team, now defending; o: the rebounding team, now on offense (the
     possession has already changed). e: the prb row, not yet emitted.
       -> undefined  not a foul-game rebound, or they play it straight up (e.fg 0): the normal branches
          'change'   the period ran out, a timeout, or what the foul / shot returned
          null       a foul to give or a clear path: the rebounding team inbounds, possession() asks again */
  function foulGame(st, t, ri, cr, type, e, lead, crash) {
    var FG = FoulG(), o = 1 - t, R = function () { return rand(st); }, late = st.teams[t].coach && st.teams[t].coach.late;
    var aggr = late && typeof late.foul === 'number' ? late.foul : 50;
    if (!FG.trigger({ period: st.period, periods: st.rules.periods, clock: st.clock, lead: lead, aggr: aggr, intentional: !!st.rules.intentional })) return undefined;
    var rp = plr(st, o, ri), rft = attr(rp, 'freeThrow');
    var call = FG.decide({ clock: st.clock, lead: lead, aggr: aggr, ft: rft }, R);
    e.fg = call === 'foul' ? 1 : 0;
    function tick(k) { return run(st, Math.min(st.clock, between(st, FG.TICK[k][0], FG.TICK[k][1]))); }
    // the leading coach's advance timeout (the foul coming, or heavy ball pressure)
    var pressure = clamp((avgTen(st, t, 'onBallPressure') - 50) / 30, 0, 1);
    var toP = Timeouts() ? FG.advance({ clock: st.clock, lead: lead, timeouts: st.timeouts ? st.timeouts[o] : 0, advanced: !!st.ctx.advanced, pressure: pressure, foul: call === 'foul' }) : 0;
    if (toP > 0 && chance(st, toP)) {
      e.k = 'timeout'; emit(st, e); tick('timeout');
      if (st.clock <= 0.05) return 'change';
      callTimeout(st, o, { reason: 'advance' }, ri);
      return 'change';
    }
    if (call === 'straight') return undefined;
    // a long outlet to a teammate already behind the scrambling defense
    var run_ = null, edge = -Infinity;
    st.on[o].forEach(function (i) {
      if (i === ri) return;
      var dm = guard(st, o, i), x = eff(st, o, i, 'speed') - (dm != null ? eff(st, t, dm, 'speed') : 60);
      if (x > edge) { edge = x; run_ = i; }
    });
    var lk = run_ != null ? fastBreak(st, FG.leak({ pass: eff(st, o, ri, 'pass'), iq: ment(rp, 'iq'), edge: edge, crash: crash })) : 0;   // the league's Fast Break tendency
    if (lk > 0 && chance(st, lk)) {
      e.k = 'leak'; e.p2 = key(o, run_); emit(st, e); tick('leak');
      if (st.clock <= 0.05) return 'change';
      var chaser = st.on[t].slice().sort(function (a, b) { return eff(st, t, b, 'speed') - eff(st, t, a, 'speed') || a - b; })[0];
      if (chance(st, FG.caught({ chaser: eff(st, t, chaser, 'speed'), runner: eff(st, o, run_, 'speed') }))) {
        // a chaser gets there: a clear-path foul (two shots and the ball; the take-foul rule doesn't apply in the last two minutes)
        personalFoul(st, t, chaser, 'clear path', key(o, run_), { r: 1, d: -lead });
        substitutions(st, t, 'foul');
        freeThrows(st, o, run_, 2, 'clear-path');
        return sideOut(st, o);
      }
      st.ctx.transition = true; st.ctx.leak = ri;                                    // nobody catches up: an uncontested layup
      return shoot(st, o, {}, run_);
    }
    // keep it (a good free-throw shooter) or the hot-potato pitch to the best one before the wrap-up
    var best = st.on[o].filter(function (i) { return i !== ri; }).sort(function (a, b) { return attr(plr(st, o, b), 'freeThrow') - attr(plr(st, o, a), 'freeThrow') || a - b; })[0];
    var target = ri, k = 'wrap';
    if (best != null && !FG.keep(rft, attr(plr(st, o, best), 'freeThrow'), st.clock)) {
      var dp = plr(st, t, cr), hustle = 0.5 * eff(st, t, cr, 'speed') + 0.3 * eff(st, t, cr, 'steal') + 0.2 * ten(dp, 'onBallPressure');
      e.pt = key(o, best);                                                          // the player he looks for
      if (chance(st, FG.pitch({ iq: ment(rp, 'iq'), pass: eff(st, o, ri, 'pass'), ft: rft, hustle: hustle, clock: st.clock, glued: type === 'traffic' || !!e.cn }))) { target = best; k = 'pitch'; }
    }
    e.k = k; if (target !== ri) e.p2 = key(o, target);
    emit(st, e); tick(k);
    if (st.clock <= 0.05) return 'change';                                          // the period ran out before the foul landed
    st.ctx.transition = false; st.ctx.entry = { k: 'drb', i: ri, h: target, pr: k, fg: 1 };
    var res = takeFoul(st, o, target, 'take', -lead);
    if (res === null) st.shotClock = st.rules.shotClock;                            // a foul in the backcourt: a full 24 (NBA)
    return res;
  }

  function afterFreeThrows(st, t, lastMissed) {
    // version 13: an offensive player in the lane too early on the missed last free throw
    if (st.v >= 13 && lastMissed && st.clock > 0.05 && chance(st, P.v13.lane * tz(st, 'tov'))) {
      var lv = st.on[t][pickWeighted(st, [0, 1, 2, 3, 4], function (s) { return bigWeight(st, t, st.on[t][s]); })];
      st.stats[t][lv].tov++;
      emit(st, { t: 'tov', tm: t, p1: key(t, lv), k: 'lane violation', v: st.stats[t][lv].tov });
      substitutions(st, 0, 'free throws'); substitutions(st, 1, 'free throws');
      return changePossession(st, t, {});
    }
    var im28 = !!st.ctx.imiss; st.ctx.imiss = false;
    if (lastMissed && st.clock > 0.05) return afterMiss(st, t, { zone: 'ft', imiss: im28 });
    substitutions(st, 0, 'free throws'); substitutions(st, 1, 'free throws');
    return changePossession(st, t, { made: true });
  }

  function changePossession(st, t, o) {
    st.poss = 1 - t;
    st.ctx = { transition: !!o.transition, second: false, offTO: !!o.offTO, run: st.ctx.run, keepShotClock: false, inFrontcourt: false };
    if (st.v >= 4) st.ctx.entry = o.entry || (o.made ? { k: 'made' } : { k: 'dead' });   // how the ball comes in next (commentary)
    return 'change';
  }

  function maybeTimeout(st) {
    for (var t = 0; t < 2; t++) {
      var other = 1 - t;
      var late = st.period >= st.rules.periods && st.clock < 120 && Math.abs(st.score[0] - st.score[1]) <= 6 && st.timeouts[t] > 0 && st.poss === t && rand(st) < 0.12;
      if ((st.ctx.run[other] >= 9 && st.timeouts[t] > 0 && st.poss === t) || late) {
        st.timeouts[t]--;
        emit(st, { t: 'timeout', tm: t, v: st.timeouts[t] });
        st.ctx.run = [0, 0];
        if (st.v >= 4) st.ctx.entry = { k: 'timeout' };
        [t, other].forEach(function (tt) {
          var pl = st.teams[tt].players;
          st.energy[tt] = st.energy[tt].map(function (e, i) { return st.v >= 3 ? Math.min(Math.max(e, cap3(st, tt, i)), e + P.v3.timeout) : clamp(e + 4, 0, 100); });
        });
        substitutions(st, t, 'timeout'); substitutions(st, other, 'timeout');
        return true;
      }
    }
    return false;
  }

  /* --- Timeouts (version 7) ---------------------------------------------------------------
     The rules (inventory caps, legality, the AI coach's call) live in scripts/timeouts.js;
     this carries a timeout out on the game state. */
  function timeoutView(st, t) {
    var ent = st.ctx.entry || { k: 'dead' }, to = (st.teams[t].coach && st.teams[t].coach.to) || {};
    return { period: st.period, periods: st.rules.periods, clock: st.clock, margin: st.score[t] - st.score[1 - t], remaining: st.timeouts[t],
      hasBall: st.poss === t, entry: ent.k, from: ent.from, advanced: !!st.ctx.advanced, run: Timeouts().runOf(st.runLog, t),
      energy: st.on[t].reduce(function (a, i) { return a + st.energy[t][i]; }, 0) / 5, aggr: to.aggr, clutch: to.clutch };
  }
  // at a stoppage: apply the caps, then the team with the ball and then the other may call one
  function timeoutCheck(st) {
    var TO = Timeouts();
    if (!TO) return;
    timeoutCaps(st);
    var R = function () { return rand(st); };
    for (var k = 0; k < 2; k++) {
      var t = k === 0 ? st.poss : 1 - st.poss, call = TO.decide(timeoutView(st, t), R);
      if (!call) continue;
      if (call.excessive) { var ent = st.ctx.entry || {}; excessiveTimeout(st, t, st.on[t].indexOf(ent.i) !== -1 ? ent.i : st.on[t][0]); }
      else callTimeout(st, t, call, null);
      return;
    }
  }
  // the inventory caps for the current clock (Q4: 4, then 2 under 3:00; overtime: 2)
  function timeoutCaps(st) {
    if (Timeouts()) st.timeouts = st.timeouts.map(function (x) { return Timeouts().allowance(st.period, st.rules.periods, st.clock, x); });
  }
  // a granted timeout: -1, the opponent's run is over, +3–5 energy on the floor, subs, inbound after it
  function callTimeout(st, t, call, p1) {
    st.timeouts[t]--;
    var e = { t: 'timeout', tm: t, v: st.timeouts[t], k: call.reason };
    if (p1 != null) e.p1 = key(t, p1);
    if (call.run) { e.v2 = call.run.opp; e.d = call.run.own; }
    emit(st, e);
    st.runLog = []; st.ctx.run = [0, 0];
    if (st.v >= 8) st.ctx.mx = null;                       // the defense re-matches out of the timeout
    var boost = Timeouts().energyBoost(function () { return rand(st); });
    [0, 1].forEach(function (tt) {
      st.energy[tt] = st.energy[tt].map(function (en, i) {
        return Math.min(Math.max(en, cap3(st, tt, i)), en + (st.on[tt].indexOf(i) !== -1 ? boost : P.v3.timeout));
      });
    });
    var prev = st.ctx.entry || { k: 'dead' };
    st.ctx.entry = { k: 'timeout', from: prev.k === 'timeout' ? prev.from : prev.k };
    if (call.reason === 'advance' || prev.front) st.ctx.entry.front = 1;          // a second timeout on the stoppage keeps the frontcourt inbound
    if (call.reason === 'advance') st.ctx.advanced = true;
    st.ctx.transition = false;
    substitutions(st, t, 'timeout'); substitutions(st, 1 - t, 'timeout');
  }
  // excessive timeout (none left): technical foul — one free throw and the ball to the opponent
  function excessiveTimeout(st, t, caller) {
    var d = 1 - t;
    emit(st, { t: 'foul', tm: t, p1: key(t, caller), k: 'excessive timeout', v2: st.teamFouls[t] });
    var sh = st.on[d].slice().sort(function (a, b) { return attr(plr(st, d, b), 'freeThrow') - attr(plr(st, d, a), 'freeThrow') || a - b; })[0];
    st.ctx.transition = false; st.ctx.second = false; st.ctx.offTO = false;
    freeThrows(st, d, sh, 1, 'technical');
    var r = changePossession(st, t, { deadBall: true });
    st.ctx.entry = { k: 'side' };
    return r;
  }

  /* --- public stepping ------------------------------------------------------------------ */

  /** Advance the game by one possession (or a period boundary). -> events added */
  function step(st) {
    if (st.done) return 0;
    CUR = st;
    var before = st.events.length;
    if (st.period === 0 || st.between) {
      st.between = false;
      startPeriod(st);
      return st.events.length - before;
    }
    if (st.clock <= 0.05) { endPeriod(st); return st.events.length - before; }
    var guard = 0, r;
    do {
      // HOOK: timeouts. Version 7 asks at every stoppage before a possession (the ones the
      // same team keeps too); earlier versions once per step.
      if (st.v >= 7) timeoutCheck(st); else if (guard === 0) maybeTimeout(st);
      var clock0 = st.clock;
      r = possession(st); guard++;
      if (st.v >= 14) injuryCheck(st, clock0 - st.clock);      // HOOK: in-game injuries (own stream)
    } while (r === null && st.clock > 0.05 && guard < 6);
    if (st.v >= 7) timeoutCaps(st);
    if (st.clock <= 0.05) { st.clock = 0; endPeriod(st); }
    return st.events.length - before;
  }

  /* --- in-game injuries (version 14) ---------------------------------------------------
     Own random stream (st.ir), like the commentary's: a game without an injury plays out
     exactly as version 13 would. */
  function irand(st) {
    st.ir = (st.ir + 0x6D2B79F5) >>> 0;
    var t = st.ir;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function injuryCheck(st, sec) {
    if (!(sec > 0)) return;
    var V = P.v14, rate = V.rate[st.phase === 'preseason' ? 'preseason' : st.phase === 'regular' || st.phase === 'all-star' ? 'regular' : 'playoffs'];
    if (st.phase === 'all-star') { if (!st.asInj) return; rate *= st.asInj; }    // All-Star injury risk: off unless the snapshot asks
    if (!rate) return;
    var hurt = false;
    for (var t = 0; t < 2; t++) {
      st.on[t].slice().forEach(function (i) {
        if (st.out[t][i]) return;
        var p = plr(st, t, i), e = st.energy[t][i], dur = p.a && typeof p.a.durability === 'number' ? p.a.durability : V.durabilityMid;
        var risk = (1 + Math.max(0, V.energyFrom - e) / V.energyPer) * Math.exp((V.durabilityMid - dur) / V.durabilitySpan) / V.norm;
        if (st.v >= 15) risk *= st.teams[t].med;                     // the medical staff (version 15)
        if (irand(st) >= rate * sec * risk) return;
        var tot = V.kinds.reduce(function (a, k) { return a + k[1]; }, 0), r = irand(st) * tot, kind = V.kinds[V.kinds.length - 1];
        for (var n = 0; n < V.kinds.length; n++) { r -= V.kinds[n][1]; if (r <= 0) { kind = V.kinds[n]; break; } }
        var side = kind[2] ? (irand(st) < 0.5 ? 'L' : 'R') : undefined;
        st.out[t][i] = true;
        st.injured[t][i] = kind[0];
        emit(st, { t: 'injury', tm: t, p1: key(t, i), k: kind[0], v2: side });
        substitutions(st, t, 'dead ball');
        hurt = true;
      });
    }
    // play stopped for the injury: the team with the ball inbounds from the side (no fast break,
    // shot clock at least 14, as for any stoppage), whoever had it may have been subbed out
    if (hurt) {
      if (st.ctx.keepShotClock) st.shotClock = Math.max(st.shotClock, 14);
      st.ctx.transition = false;
      st.ctx.entry = { k: 'side' };
    }
  }

  /** Run to a point: 'end' (final), 'period' (end of the current period), 'half' (halftime). */
  function runUntil(st, until) {
    var startPeriodNo = st.period, guard = 0;
    while (!st.done && guard++ < 5000) {
      if (until === 'period' && st.between && st.period >= Math.max(1, startPeriodNo)) break;     // already at a period break
      if (until === 'half' && st.between && st.period >= 2) break;
      step(st);
      if (until === 'period' && st.between && st.period >= Math.max(1, startPeriodNo)) break;
      if (until === 'half' && st.between && st.period >= 2) break;
    }
    return st;
  }

  function statusLabel(st) {
    if (st.done) { var ot = st.period - st.rules.periods; return ot > 0 ? 'Final/' + (ot > 1 ? ot : '') + 'OT' : 'Final'; }
    if (st.period === 0) return 'Pregame';
    if (st.between) {
      if (st.status === 'halftime') return 'Halftime';
      if (st.status === 'end-regulation') return 'End of Regulation';
      return 'End of ' + ordinal(st.period) + (st.period > st.rules.periods ? ' OT' : ' Quarter');
    }
    return st.period > st.rules.periods ? (st.period - st.rules.periods > 1 ? (st.period - st.rules.periods) + 'OT' : 'Overtime') : 'Live';
  }
  function ordinal(n) { return n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'); }

  /** Box score from the state's stats (minutes from elapsed game-clock time). */
  function box(st) {
    return st.teams.map(function (team, t) {
      var lines = team.players.map(function (p, i) {
        var s = st.stats[t][i];
        return { playerId: p.id, name: p.name, short: p.short, pos: p.pos, starter: p.starter, played: st.played[t][i], dnp: !st.played[t][i],
          sec: Math.round(s.sec), min: s.sec / 60, pts: s.pts, fg: s.fg, fga: s.fga, tp: s.tp, tpa: s.tpa, ft: s.ft, fta: s.fta,
          orb: s.orb, drb: s.drb, reb: s.orb + s.drb, ast: s.ast, stl: s.stl, blk: s.blk, tov: s.tov, pf: s.pf, pm: s.pm, out: st.out[t][i],
          defl: s.defl != null ? s.defl : null, tf: s.tf != null ? s.tf : null, inj: st.injured ? st.injured[t][i] : null };
      });
      var tot = { pts: 0, fg: 0, fga: 0, tp: 0, tpa: 0, ft: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, sec: 0 };
      lines.forEach(function (l) { Object.keys(tot).forEach(function (k) { tot[k] += l[k]; }); });
      var x = st.extra;
      tot.reb = tot.orb + tot.drb; tot.teamReb = x.teamReb[t];
      tot.defl = st.v >= 6 ? lines.reduce(function (a, l) { return a + (l.defl || 0); }, 0) : null;   // version 6+
      tot.paint = x.paint[t]; tot.fastBreak = x.fastBreak[t]; tot.second = x.second[t]; tot.bench = x.bench[t]; tot.offTO = x.offTO[t];
      tot.largestLead = x.largest[t];
      tot.coachTech = st.coachTech ? st.coachTech[t] : null;     // version 10+
      return { teamId: team.id, abbr: team.abbr, name: team.name, lines: lines, totals: tot, periods: st.periodScores[t].map(function (v) { return v || 0; }) };
    });
  }

  return { VERSION: VERSION, PARAMS: P, PLAYBOOK: PLAYBOOK, create: create, snapshot: snapshot, snapshotCustom: snapshotCustom, restore: restore, step: step, run: runUntil, box: box, statusLabel: statusLabel, hashSeed: hashSeed, gameSeed: gameSeed };
});
