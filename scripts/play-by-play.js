/* ==========================================================================
   HOOPS DYNASTY — play-by-play text
   Turns structured engine events into feed lines. Text is derived, never
   stored: the same events render live and in historical games.
     HDPlayByPlay.describe(e, ctx) -> { text, scoring, team }   (team: side(e))
     HDPlayByPlay.side(e)         -> the team a line is about (badge, team filter)
       ctx.name(key) -> player short name, ctx.full(key) -> full name (optional; technicals), ctx.team(t) -> { abbr, name }
     HDPlayByPlay.categories(e)   -> filter categories
     HDPlayByPlay.clock(tenths)   -> "7:42" / "24.6"
     HDPlayByPlay.rivalryNote(events, i, ctx) -> '' or a rivalry line appended to event i
       (ctx.rivalry: the tip-off rivalry; only real events: a double technical between
       player rivals, the home crowd on a late go-ahead basket in a Heated rivalry)
   Commentary events (engine version 4: inbound, adv, pass, drive, screen, use,
   post, iso, reset) read from the PHRASES table; the wording is picked from the
   event's sequence number, so a line always reads the same. Version 6
   deflections (defl, loose) read from DEFL / LOOSE the same way, version 8
   matchups (iso / post / drive with a defender, switch, react) from VERSUS /
   SWITCH / REACT. Every timeout reads "{team} calls timeout (N remaining)."
   whatever the reason the event records. Version 23 (team defense and shot
   quality): a defensive breakdown (brk: {d} the defender at fault, {o} the
   shooter left open, {a} the ball-handler the defense collapsed on, p3) reads from BREAKDOWN; the pass to the
   shooter carries o (1: wide open on the catch, 0: not), so a pass line says
   "open" only when the shooter was — older events have no o and read as before.
   Version 24 (defensive actions): cover / duel / help / rot / deny / tdef read from COVER / DUEL /
   HELP / ROT / DENY / TDEF ({d} the defender acting, {o} the offensive player, {p} the second
   defender); they are the defense's lines (side). A steal with a kind (k) reads from STEAL and
   names the player who lost it (p2); a chase-down block (k 'chase') says so; a charge (foul ch 1)
   names who drew it; a missed rotation after help is BREAKDOWN.rotate.
   Version 30 (zone defense): zdef k '2-3' | '3-2' | '1-3-1' | 'man' reads from ZDEF ({team} the defense
   going into its zone or back to man); a defense line (side).
   Version 31 (the full-court press): fcp k 'trap' | 'eight' | 'beat' | 'slow' reads from FCP ({team} the
   defense, {d} the defender on the ball or the trapper, {o} the handler); a defense line (side). A
   trap's steal is STEAL.trap.
   Version 32 (the box-and-one): bx1 k 'on' | 'off' reads from BX1 ({team} the defense, {d} the chaser,
   {o} the star); a defense line (side).
   Version 34 (the late-clock scramble): clock k 'late' reads from CLOCK ({a} the ball handler, {team}
   the offense) when the set dies on the shot clock; pass k 'late' is the one quick swing to a creator.
   Version 33 (hunting the mismatch): screen k 'hunt' is the screen called to force a switch; scram
   ({team} the defense, {d} the defender who takes {o} back) the switch undone; a defense line (side).
   Version 29 (defense that spends the clock): press k 'bleed' | 'reset' reads from PRESS ({d} the
   handler's defender, {o} the handler); a defense line (side).
   Version 28 (fouling up 3): a foul with u3 (the foul came too late, on a shooter rising into the three);
   ft im 1 (the last free throw missed on purpose).
   Version 27 (the end-of-period clock): clock k 'hunt' | 'abort' | 'milk' | 'pullup' | 'catch' | 'tip' |
   'expire' reads from CLOCK (the 2-for-1, holding for the last shot, the last trip's look).
   Version 26 (the foul game): prb k 'wrap' (the rebounder keeps it or, with pt, looks for pt and is
   grabbed first), 'pitch' (to p2 before the foul), 'leak' (the long outlet behind the defense); the foul
   row that follows is an ordinary take foul or a clear path.
   Version 25 (post-rebound decisions): prb reads from PRB by its branch (k) and, for outlets and
   pushes, whether a break followed (r): {a} the rebounder, {b} who has the ball next (p2), {c} the
   crasher (p3); a board chinned through contact (cn 1) opens with CHIN. adv 'early' is early offense,
   screen 'drag' the drag screen in it.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDPlayByPlay = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FILTERS = [['all', 'All Plays'], ['scoring', 'Scoring Plays'], ['missed', 'Missed Shots'], ['rebounds', 'Rebounds'], ['assists', 'Assists'],
    ['defensive', 'Steals & Blocks'], ['turnovers', 'Turnovers'], ['fouls', 'Fouls'], ['subs', 'Substitutions'], ['timeouts', 'Timeouts']];

  // {a} = the player acting, {b} = the teammate (receiver / player screened for)
  var PHRASES = {
    inbound: ['{b} receives the inbound pass.', '{a} inbounds to {b}.'],
    // push: a real break · settle: a live ball (rebound, steal) or a break that fizzled ·
    // up: a neutral bring-up · walk: a dead ball (made basket, timeout), the defense set
    adv: { up: ['{a} brings the ball up the floor.', '{a} brings it up.'],
      walk: ['{a} brings the ball up the floor.', '{a} brings it up.', '{a} walks it up the floor.'],
      push: ['{a} pushes the ball up the floor.', '{a} pushes it in transition.', '{a} pushes the pace.', '{a} advances the ball in transition.'],
      settle: ['{a} pushes it ahead, then slows down and sets up the offense.', '{a} looks to run, but pulls it back as the defense gets set.',
        '{a} pushes the pace, but the defense is back.', '{a} brings it up and sets up the offense.'],
      early: ['{a} attacks early, before the defense is set.', '{a} pushes it into early offense.', '{a} keeps the pressure on in early offense.'] },   // version 25
    pass: { pass: ['{a} passes to {b}.', '{a} passes to {b}.', '{a} gets it to {b}.'], back: ['{a} passes back to {b}.', '{a} gives it back to {b}.'],
      swing: ['{a} swings it to {b}.'], outlet: ['{a} outlets to {b}.'], ahead: ['{a} throws it ahead to {b}.'],
      kickout: ['{a} kicks it out to {b}.'], entry: ['{a} feeds {b} in the post.', '{a} dumps it into the post to {b}.'],
      find: ['{a} finds {b}.', '{a} finds {b} open.'], roll: ['{a} finds {b} rolling to the basket.'], cut: ['{a} finds {b} cutting to the basket.'],
      lob: ['{a} throws the lob to {b}.'],
      late: ['{a} gets it to {b} to beat the shot clock.', '{a} swings it to {b} with the shot clock winding down.', 'One quick swing from {a}: {b} has to make something happen.'] },   // version 34
    drive: { '': ['{a} drives toward the basket.', '{a} drives into the lane.', '{a} attacks the basket.'], baseline: ['{a} drives baseline.'],
      transition: ['{a} races to the basket.'] },
    screen: { '': ['{a} sets a screen for {b}.'], drag: ['{a} sets a drag screen for {b}.', '{a} runs up to set a drag screen for {b}.'],
      hunt: ['{b} calls {a} up for a screen, hunting the switch.', '{a} comes up to screen for {b} — they want the switch.', '{b} waves {a} over: looking for a mismatch.'] },
    use: ['{a} comes off the screen.', '{a} uses the screen.'],
    post: ['{a} posts up.', '{a} sets up in the post.'],
    iso: ['{a} isolates.', '{a} goes one-on-one.'],
    reset: ['{a} resets the offense.']
  };
  // Late-game intentional fouls (engine version 5). {d} = defender who fouls, {o} = player
  // fouled, {team} = the fouling team, {m} = how far it trails. Keyed by kind, then
  // bonus (r 1: two shots follow) or a foul to give (r 0: side out).
  var TAKE = {
    take: {
      1: ['{d} fouls {o} on purpose to stop the clock — two shots.', '{d} grabs {o} right away; {team} wants the clock stopped. Two free throws.',
        'Down {m}, {team} has to foul: {d} wraps up {o}, who heads to the line for two.', '{d} sends {o} to the line with an intentional foul.'],
      0: ['{d} gives a foul on {o} — {team} had one to give. Side out.', '{d} uses a foul to give on {o}; no free throws, ball out on the side.',
        '{team} burns a foul to give: {d} reaches in on {o}. Inbound from the side.']
    },
    'take-up3': {
      1: ['Up 3, {team} won’t allow a tying three: {d} fouls {o} for two shots.', '{d} fouls {o} with {team} up 3 — two free throws, no look at a three.'],
      0: ['Up 3, {team} fouls before the shot: {d} on {o}. A foul to give, so it’s a side out.', '{d} takes the foul on {o} with {team} up 3 — not in the bonus, side out.']
    },
    'flagrant 1': ['{d} is called for a Flagrant 1 on {o}: two shots and the ball.', 'The officials upgrade it: Flagrant 1 on {d} for the grab on {o}. Two shots and possession.'],
    'clear path': ['{d} commits a clear path foul on {o}: two shots and possession.', 'Clear path foul on {d} — {o} gets two shots, and the offense keeps the ball.']
  };
  function takeFoul(e, n, team) {
    var p = TAKE[e.k];
    if (!p) return null;
    var list = Array.isArray(p) ? p : p[e.r ? 1 : 0];
    return list[((e.s || 0) * 7 + (e.pos || 0)) % list.length].replace('{d}', n(e.p1)).replace('{o}', n(e.p2))
      .replace('{team}', team(e.tm)).replace('{m}', e.d != null ? String(Math.abs(e.d)) : '') +
      ' (' + e.v + ' PF, team fouls ' + e.v2 + ').';
  }

  // Deflections (engine version 6). {d} = the defender who got a hand on it, {o} = the intended
  // receiver (a pass, v2 1) or the ball handler. Keyed by outcome, then pass / dribble.
  var DEFL = {
    oob: { pass: ['{d} deflects the pass intended for {o} out of bounds.', '{d} tips the pass meant for {o} out of bounds — the offense keeps it.',
        '{d} gets a fingertip on the pass to {o}; it sails out of bounds.'],
      drib: ['{d} pokes the ball away from {o} and out of bounds.', '{d} swipes at {o}’s dribble and knocks it out of bounds.'],
      reb: ['{d} knocks the ball out of {o}’s hands and out of bounds.', '{d} gets a hand on it as {o} comes down with it; out of bounds, still their ball.'] },   // version 25 (v2 2): off a rebound
    scramble: { pass: ['{d} tips the pass to {o} — loose ball!', '{d} deflects the pass meant for {o}, and the ball is on the floor!'],
      drib: ['{d} pokes it away from {o} — loose ball!', '{d} gets a hand in on {o}; the ball squirts free!'] },
    steal: { pass: ['{d} jumps the passing lane and deflects the pass to {o}.', '{d} reads it and gets a hand on the pass to {o}.'],
      drib: ['{d} strips {o}.', '{d} rips the ball away from {o}.'] },
    recover: { pass: ['{d} tips the pass, but {o} hangs on to it.', '{d} gets a fingertip on it; {o} bobbles the catch but recovers.'],
      drib: ['{d} pokes at it; {o} fumbles the ball but keeps the dribble alive.', '{d} knocks it loose for a moment, but {o} gathers it back.'] }
  };
  var LOOSE = {
    offense: ['{p} dives on the floor and saves the possession.', '{p} wins the scramble — the offense keeps it.', '{p} comes up with the loose ball for the offense.'],
    defense: ['{p} wins the race to the loose ball.', '{p} dives on it and comes up with the ball.', '{p} scoops up the loose ball.']
  };
  // Timeouts: one line, no reasoning. The event still records why (k), who called it on a
  // save (p1) and the run being stopped (v2–d); only the text leaves it out.
  function timeoutText(e, n, team) {
    return team(e.tm) + ' calls timeout (' + e.v + ' remaining).';
  }

  function pick(list, e) { return list[((e.s || 0) * 7 + (e.pos || 0)) % list.length]; }
  function deflection(e, n) {
    var p = DEFL[e.k];
    if (!p) return n(e.p1) + ' deflection (' + e.v + ' DEFL).';
    var x = pick(p[e.v2 === 2 && p.reb ? 'reb' : e.v2 ? 'pass' : 'drib'], e).replace('{d}', n(e.p1)).replace('{o}', n(e.p2));
    return /\.$/.test(x) ? x.slice(0, -1) + ' (' + e.v + ' DEFL).' : x + ' (' + e.v + ' DEFL)';
  }

  // Defensive matchups (engine version 8). {a} = the offensive player, {d} = the defender
  // (e.df); keyed by the matchup note (e.mm: speed | size | skill | tired | elite, '' = an
  // ordinary matchup). Only real mismatches read as one.
  var VERSUS = {
    iso: { '': ['{a} isolates against {d}.', '{a} goes one-on-one with {d}.', '{a} sizes up {d}.'],
      speed: ['{a} attacks the mismatch against {d}.', '{a} gets the slower {d} on an island.'],
      skill: ['{a} goes right at {d}.', '{a} targets {d} on the perimeter.'],
      tired: ['{a} goes at a tired {d}.', '{a} isolates against a tiring {d}.'],
      elite: ['{a} challenges {d} one-on-one.', '{a} takes on {d} one-on-one.'] },
    post: { '': ['{a} backs down {d} in the post.', '{a} posts up {d}.'],
      size: ['{a} backs down the smaller {d} in the post.', '{a} takes {d} into the post — a size mismatch.'],
      skill: ['{a} goes to work on {d} in the post.'],
      tired: ['{a} backs down a tired {d}.'],
      elite: ['{a} posts up against {d}, a tough cover.'] },
    drive: { '': ['{a} drives on {d}.', '{a} attacks {d} off the dribble.', '{a} drives past {d} into the lane.'],
      baseline: ['{a} drives baseline on {d}.'],
      speed: ['{a} attacks the slower {d} off the dribble.', '{a} uses the quickness edge on {d}.'],
      skill: ['{a} attacks {d} off the dribble.'],
      tired: ['{a} drives on a tired {d}.'],
      elite: ['{a} tries to get by {d}.'] }
  };
  // {d} = defender, {o} = the offensive player; help / double: {a} = the player who drew it
  var REACT = {
    contest: ['{d} contests {o}’s jumper.', '{d} gets a hand up on {o}.'],
    beaten: ['{d} struggles to stay in front of {o}.', '{o} gets a step on {d}.'],
    walled: ['{d} cuts off {o}’s driving lane.', '{d} stays in front of {o}.'],
    separation: ['{o} creates separation from {d}.', '{o} shakes {d} for the jumper.'],
    recover: ['{d} fights through the screen and recovers.'],
    forced: ['{d} forces {o} to give up the ball.', '{d} takes away the look; {o} gives it up.'],
    help: ['{a} draws help defense.', '{a} draws the help.'],
    double: ['{a} draws a double team.']
  };
  // the switch: {team} = the defense, {d} = the defender who picks up {o}
  var SCRAM = ['{team} scrams out of it: {d} takes {o} back.', '{team} won\u2019t live with it — {d} scrams back onto {o}.', 'Quick scram by {team}: {d} is back on {o}.'];   // version 33
  var SWITCH = { '': ['{team} switches the screen: {d} picks up {o}.', 'The defense switches — {d} now guards {o}.'],
    mm: ['{team} switches the screen, leaving {d} on {o} — a mismatch.', '{team} switches: {d} is stuck on {o}.'] };

  // engine version 23: defensive breakdowns. {d} = the defender at fault (may be absent), {o} = the shooter left open
  var BREAKDOWN = {
    screen: ['{o} loses the defender following a defensive miscommunication on the screen.', 'Miscommunication on the screen — {o} slips free.'],
    switch: ['The switch breaks down and {o} is left alone.', 'Nobody takes {o} on the switch.'],
    help: ['The defense collapses on {a}.', 'Everybody helps on {a} — the defense sucks into the lane.'],
    closeout: ['{d} is late on the closeout.', '{d} can’t close out in time on {o}.'],
    assign: ['A missed assignment leaves {o} uncovered.', 'Nobody picks up {o}.'],
    drive: ['No help comes — {o} has a clear lane.', '{o} blows by {d} and the lane is wide open.'],
    transition: ['Nobody gets back on defense — {o} is all alone.', 'The defense doesn’t get back, and {o} is all alone.']
  };
  BREAKDOWN.rotate = ['Nobody rotates to {o}.', '{d} is slow to rotate — {o} is wide open.', 'The defense is slow to rotate, and {o} is left alone.'];   // version 24

  // engine version 24: defensive actions. {d} = the defender acting, {o} = the offensive player, {p} = the second defender (p3)
  var COVER = {
    over: { 1: ['{d} fights over the screen and stays with {o}.', '{d} gets over the top of the screen.', '{d} fights through the screen.'],
      0: ['{d} gets caught on the screen — {o} turns the corner.', 'The screen catches {d}, and {o} has a step.'] },
    under: { 1: ['{d} goes under the screen.', '{d} ducks under the screen, daring {o} to shoot.'],
      0: ['{d} goes under and gets hung up — {o} has room.', '{d} ducks under, but the screener holds and {o} has space.'] },
    drop: { 1: ['{d} drops back to protect the paint.', '{d} sits back in drop coverage.'],
      0: ['{d} is caught between in drop coverage, and {o} gets downhill.', '{d} drops too deep, and {o} has an angle.'] },
    hedge: { 1: ['{d} hedges hard and pushes {o} out.', '{d} shows hard on {o} and recovers.'],
      0: ['{d} hedges on {o} but is slow to recover to the roll man.', '{d} shows on {o} and can’t get back.'] },
    trap: { 1: ['{d} and {p} trap {o} off the screen.', 'The defense traps {o} — {d} and {p} jump the ball handler.'],
      0: ['{o} is trapped by {d} and {p}!', '{d} and {p} trap {o}, who is in trouble.'] },
    chase: { 1: ['{d} chases {o} over the screen.', '{d} stays attached to {o} through the screen.', '{d} navigates the screen and stays with {o}.'],
      0: ['{d} gets lost on the screen.', '{d} trails {o} around the screen.', 'The screen frees {o} from {d}.'] }
  };
  var DUEL = {
    beaten: ['{o} blows past {d}.', '{o} gets a step on {d}.', '{d} can’t stay in front of {o}.', '{o} beats {d} off the dribble.'],
    separation: ['{o} creates separation from {d}.', '{o} shakes {d}.', '{o} gets {d} off balance.'],
    contain: ['{d} stays in front of {o}.', '{d} guards {o} tightly.', '{d} denies the driving lane.', '{d} keeps {o} in front.', '{d} forces {o} away from the basket.'],
    cutoff: ['{d} cuts off the baseline.', '{d} beats {o} to the spot on the baseline.'],
    pressure: ['{d} pressures {o}.', '{d} forces {o} to pick up the dribble.', '{d} turns {o} back with the pressure.', '{o} struggles to create separation from {d}.']
  };
  var HELP = {
    help: ['{d} comes over to help on {o}.', '{d} steps into the driving lane.', '{d} rotates over to protect the rim.', 'The defense collapses on {o}.', '{o} draws help from {d}.'],
    double: ['{d} comes over with the double-team on {o}.', '{o} draws a double-team in the post from {d}.', 'The defense sends {d} to double {o}.']
  };
  var ROT = { closeout: ['{d} closes out on {o}.', '{d} rotates over to contest {o}.', '{d} flies out at {o}.'], rotate: ['{d} rotates over to {o}.', '{d} recovers to {o}.'] };
  var DENY = {
    deny: ['{d} denies the pass to {o}.', '{d} stays attached to {o}.', '{d} anticipates the pass to {o}.', '{d} closes off the passing lane to {o}.'],
    backdoor: ['{d} loses {o} on the backdoor cut.', '{o} beats {d} backdoor.', '{d} overplays, and {o} goes backdoor.']
  };
  var TDEF = {
    back: ['{d} hustles back on defense.', '{d} gets back to protect the basket.', '{d} sprints back to slow the break.', '{d} races back in transition.'],
    late: ['The defense fails to get back in time.', 'The defense is slow getting back.', 'Nobody is back for the defense.',
      'The defense is caught behind the play.', 'The break catches the defense outnumbered.']
  };
  var ZDEF = {   // version 30: {team} = the defense; {look} = the zone
    zone: ['{team} switches to a {look} zone.', '{team} drops back into a {look} zone.', '{team} shows a {look} zone.', 'A {look} zone from {team} this time down.'],
    man: ['{team} goes back to man-to-man.', '{team} is back in man.', '{team} comes out of the zone and matches up.']
  };
  var FCP = {   // version 31: {team} = the pressing defense, {d} = the defender on the ball / the trapper, {o} = the handler
    trap: ['{team} picks up full court, and {d} traps {o} in the backcourt…', '{team} springs the press; {o} gets trapped by {d} along the sideline…',
      'Full-court pressure from {team}: {d} and a teammate corner {o} in the backcourt…'],
    eight: ['{team} presses full court, and {o} can’t shake {d} in the backcourt…', '{team}’s press has {o} pinned in the backcourt by {d}, the count running…'],
    beat: ['{team} presses full court, but {o} breaks it, and the numbers go the other way!', '{o} splits the {team} press, and they’re off!',
      'The {team} press is broken: {o} beats {d} up the floor with a man advantage!'],
    slow: ['{team} picks up full court; {o} gets it across, but the press ate the clock.', '{d} and the {team} press make {o} work just to get over half court.',
      '{team} presses; {o} finally gets it across with the shot clock running.']
  };
  var BX1 = {   // version 32: {team} = the defense, {d} = the chaser, {o} = the star
    on: ['{team} goes to a box-and-one, with {d} face-guarding {o}.', '{team} shows a box-and-one: {d} chases {o} everywhere, four in a box behind.',
      'Junk defense from {team}: {d} stays attached to {o}, the other four in a zone.', '{d} is told to take {o} out of the game; {team} goes box-and-one.'],
    off: ['{team} drops the box-and-one.', '{team} gets out of the box-and-one.', 'No more box-and-one from {team}.']
  };
  var PRESS = {   // version 29
    bleed: ['{d} picks up {o} early and makes every dribble a fight.', '{d} hounds {o} up the floor, eating the clock.',
      '{d} turns {o} twice in the backcourt.', '{o} needs time to get it across against {d}.'],
    reset: ['{d} walls off {o}, and they have to reset.', '{d} cuts off {o}’s first look; the offense swings it back out.',
      'Nothing there for {o} against {d}. Reset.', '{d} takes away the first option; {o} pulls it back out.']
  };
  // steals by kind (version 24): {d} = the player credited with the steal, {o} = the player charged with the turnover
  var STEAL = {
    strip: ['{d} strips {o}!', '{d} rips it away from {o}!', '{d} knocks the ball loose from {o} and takes it.'],
    pickpocket: ['{d} pokes the ball away from {o}!', '{d} sneaks in and picks {o}’s pocket!'],
    lane: ['{d} jumps the passing lane!', '{d} reads the pass and picks it off!', '{d} intercepts the pass!'],
    lob: ['{d} intercepts the lob!', '{d} picks off the lob pass!'],
    entry: ['{d} picks off the entry pass!', '{d} anticipates the entry pass and steals it!'],
    outlet: ['{d} intercepts the outlet pass!', '{d} steals the outlet!'],
    inbound: ['{d} steals the inbound pass!', '{d} picks off the inbound!'],
    drive: ['{d} strips {o} on the drive!', '{d} knocks it away from {o} on the way to the basket!'],
    post: ['{d} strips {o} in the post!', '{d} swipes it from {o} down low!'],
    trap: ['The trap works — {d} comes up with the steal!', '{d} steals it out of the double-team!'],
    loose: ['{d} comes up with the steal.', '{d} gets the steal.']
  };
  // Post-rebound decisions (engine version 25). {a} = the rebounder, {b} = who has the ball next, {c} = the crasher.
  // b / self: a receiver or the rebounder keeps it; 1 / 0: a break follows or not (ahead 0: the pass doesn't get there).
  var PRB = {
    safety: { b: ['{a} chins it and hands it off to {b}.', '{a} secures it, pivots away from the traffic and flips it to {b}.', '{a} gives it up to {b} to bring it up.'],
      self: ['{a} secures the board and brings it up.', '{a} grabs it and brings it up the floor.'] },
    outlet: { 1: ['{a} swings the outlet to {b} on the sideline, and the break is on.', '{a} outlets to {b} on the wing, and they’re off.'],
      0: ['{a} hits {b} with a quick outlet on the sideline.', '{a} swings it out to {b} to start the secondary break.'] },
    ahead: { 1: ['{a} spots {b} leaking out and throws it ahead past midcourt.', '{a} fires a hit-ahead pass to {b} streaking up the floor.', 'Long outlet from {a}: {b} has a step on the defense.'],
      0: ['{a} looks for {b} streaking ahead…', '{a} tries to hit {b} ahead past midcourt…'] },
    push: { 1: ['{a} grabs it and goes, attacking the middle before the defense sets.', '{a} skips the outlet and pushes the break.', 'Grab-and-go: {a} takes off up the floor.'],
      0: ['{a} grabs it and pushes, but the defense is matched up.', 'Grab-and-go from {a}, but the defense gets back.'] },
    hold: { b: ['{a} gets it to {b}, who races up the floor with time running out.'], self: ['{a} grabs it and races up the floor with time running out.'] },
    timeout: ['{a} secures the rebound and signals for time.'],
    ft: { b: ['{a} gets it to {b}, the best free-throw shooter on the floor for the team.'], self: ['{a} secures it and keeps it, the best free-throw shooter on the floor for the team.'] },
    tie: ['{c} ties up {a}: held ball.', '{a} and {c} both have their hands on it: held ball.'],
    oob: ['{a} comes down with it in a crowd.'],
    strip: ['{a} comes down with it in traffic, and {c} is right there.'],
    // version 26: the foul game
    wrap: { kept: ['{a} secures it and keeps it, waiting for the foul.', '{a} grabs the board and clutches it as the defense comes to foul.'],
      tried: ['{a} looks for {t}, but gets wrapped up before the pass.', '{a} holds it too low looking for {t} and gets grabbed.'] },
    pitch: ['{a} flips it to {b} before the foul lands.', 'Hot potato: {a} gets it to {b} just ahead of the foul.'],
    leak: ['{a} hits {b} leaking out behind the scrambling defense!', 'Long outlet from {a}: {b} is all alone behind the defense!']
  };
  var CHIN = ['{c} digs in, but {a} chins it.', '{a} chins the ball as {c} reaches in.'];
  // The end-of-period clock (engine version 27). {a} = the ball handler (the shooter on the last trip's catch / tip), {team} = the offense.
  var CLOCK = {
    hunt: ['{team} pushes it early, hunting the 2-for-1.', '{a} brings it up in a hurry: {team} wants two shots to one.', '{team} looks for a quick one to get the ball back at the end.'],
    abort: ['{team} wants the 2-for-1, but the defense takes the early shot away: back into the half court.', '{a} looks for the quick shot, but the defense is there; no 2-for-1.'],
    milk: ['{team} holds it, running the shot clock down so the other end gets as little time as possible.', '{a} walks it up: {team} will take the last shot of the period.', '{team} milks the clock.'],
    pullup: ['{a} races it across half court with the seconds ticking away…', '{a} takes it coast to coast with time running out…'],
    catch: ['{team} inbounds in the frontcourt, looking for {a} on the catch-and-shoot…', 'One quick look for {team}: get it to {a} and let it fly…'],
    tip: ['Not enough time to catch and shoot: {team} lobs it toward the rim for {a}…', 'Only time for a tip: {team} throws it up for {a}…'],
    expire: ['{team} inbounds in the backcourt with no time for a shot, and the clock runs out.', 'Too little time left for {team} to get a shot off from the backcourt.'],
    // version 34: the set died on the shot clock ({a} the ball handler)
    late: ['The set goes nowhere, and the shot clock is winding down on {team}…', '{team} can’t find anything; {a} has the ball with the shot clock running out…',
      'Nothing there for {team}: the shot clock is under five, and {a} has it…']
  };
  function fcpLine(e, n, team) {   // version 31
    var list = FCP[e.k] || FCP.slow;
    return list[mix(e) % list.length].replace(/\{team\}/g, team(1 - e.tm)).replace(/\{d\}/g, n(e.p1)).replace(/\{o\}/g, n(e.p2));
  }
  function boxLine(e, n, team) {   // version 32
    var list = e.k === 'off' ? BX1.off : BX1.on;
    return list[mix(e) % list.length].replace(/\{team\}/g, team(1 - e.tm)).replace(/\{d\}/g, n(e.p1)).replace(/\{o\}/g, n(e.p2));
  }
  function zoneLine(e, team) {   // version 30
    var man = e.k === 'man', list = man ? ZDEF.man : ZDEF.zone;
    return list[mix(e) % list.length].replace(/\{team\}/g, team(1 - e.tm)).replace(/\{look\}/g, e.k || '2-3');
  }
  function clockLine(e, n, team) { var list = CLOCK[e.k] || CLOCK.milk; return list[mix(e) % list.length].replace(/\{a\}/g, n(e.p1)).replace(/\{team\}/g, team(e.tm)); }
  function postRebound(e, n) {
    var p = PRB[e.k];
    if (!p) return n(e.p1) + ' secures the rebound.';
    var list = Array.isArray(p) ? p : p.kept ? p[e.pt ? 'tried' : 'kept'] : p.b ? p[e.p2 ? 'b' : 'self'] : p[e.r ? 1 : 0];
    var sub = function (x) { return x.replace(/\{a\}/g, n(e.p1)).replace(/\{b\}/g, n(e.p2)).replace(/\{c\}/g, n(e.p3)).replace(/\{t\}/g, n(e.pt)); };
    var x = sub(list[mix(e) % list.length]);
    return e.cn && e.p3 ? sub(CHIN[mix(e) % CHIN.length]) + ' ' + x : x;
  }

  // a mixed hash of the event's sequence number: nearby events (two screens in one possession) land on unrelated lines
  function mix(e) { var h = ((e.s || 0) + 0x9e37 * ((e.pos || 0) + 1)) >>> 0; h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0; h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0; return (h ^ (h >>> 16)) >>> 0; }
  function defLine(table, e, n) {
    var list = Array.isArray(table) ? table : table[e.k] || null;
    if (list && !Array.isArray(list)) list = list[e.r ? 1 : 0];
    if (!list) return null;
    if (!e.p1) list = list.filter(function (x) { return x.indexOf('{d}') === -1; });
    if (!e.p2) list = list.filter(function (x) { return x.indexOf('{o}') === -1; });
    if (!e.p3) list = list.filter(function (x) { return x.indexOf('{p}') === -1; });
    if (!list.length) return null;
    return list[mix(e) % list.length].replace('{d}', n(e.p1)).replace('{o}', n(e.p2)).replace('{p}', n(e.p3));
  }
  function withCount(x, v, tag) { return /[.!]$/.test(x) ? x.slice(0, -1) + (x.slice(-1) === '!' ? '! (' : ' (') + v + ' ' + tag + ').' : x + ' (' + v + ' ' + tag + ').'; }

  var OPEN_PASS = ['{a} finds {b} wide open.', '{a} hits {b}, wide open.'];
  var KICK_OPEN = ['{a} kicks it out to a wide-open {b}.', '{a} kicks it out to {b}, wide open.'];
  function breakdown(e, n) {
    var list = BREAKDOWN[e.k] || BREAKDOWN.assign;
    if (!e.p1) list = list.filter(function (x) { return x.indexOf('{d}') === -1; });          // nobody at fault named
    if (!e.p3) list = list.filter(function (x) { return x.indexOf('{a}') === -1; });
    if (!list.length) list = BREAKDOWN.assign;
    return pick(list, e).replace('{d}', n(e.p1)).replace('{o}', n(e.p2)).replace('{a}', n(e.p3));
  }

  function commentary(e, n) {
    var p = PHRASES[e.t];
    if (e.t === 'pass' && e.o === 1) {                                     // version 23: wide open on the catch
      var ol = e.k === 'kickout' ? KICK_OPEN : e.k === 'lob' || e.k === 'roll' || e.k === 'cut' || e.k === 'entry' || e.k === 'outlet' || e.k === 'ahead' ? null : OPEN_PASS;
      if (ol) return ol[((e.s || 0) * 7 + (e.pos || 0)) % ol.length].replace('{a}', n(e.p1)).replace('{b}', n(e.p2));
    }
    if (e.df && VERSUS[e.t]) {
      var vs = VERSUS[e.t], kind = e.mm || (e.t === 'drive' && e.k === 'baseline' ? 'baseline' : '');
      return pick(vs[kind] || vs[''], e).replace('{a}', n(e.p1)).replace('{d}', n(e.df));
    }
    if (!p) return null;
    var list = Array.isArray(p) ? p : p[e.k] || p[''] || p[Object.keys(p)[0]];
    if (e.t === 'pass' && e.o === 0) list = list.filter(function (x) { return !/\bopen\b/.test(x); });   // version 23: not open
    return list[((e.s || 0) * 7 + (e.pos || 0)) % list.length].replace('{a}', n(e.p1)).replace('{b}', n(e.p2));
  }

  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function periodName(p, regPeriods) {
    regPeriods = regPeriods || 4;
    if (p <= regPeriods) return ordinal(p) + ' Quarter';
    var ot = p - regPeriods;
    return ot === 1 ? 'Overtime' : ordinal(ot) + ' Overtime';
  }
  function periodShort(p, regPeriods) {
    regPeriods = regPeriods || 4;
    if (p <= regPeriods) return 'Q' + p;
    var ot = p - regPeriods;
    return ot === 1 ? 'OT' : ot + 'OT';
  }
  function clock(tenths) {
    var t = Math.max(0, Math.round(tenths || 0));
    if (t < 600) return (Math.floor(t / 10)) + '.' + (t % 10);
    var sec = Math.floor(t / 10), m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function categories(e) {
    switch (e.t) {
      case 'shot': return (e.r ? ['scoring'] : ['missed']).concat(e.r && e.p2 ? ['assists'] : []);
      case 'ft': return e.r ? ['scoring'] : ['missed'];
      case 'reb': case 'teamReb': return ['rebounds'];
      case 'steal': case 'block': case 'defl': return ['defensive'];
      case 'tov': return ['turnovers'];
      case 'foul': case 'foulOut': case 'shotFouled': case 'tech': case 'eject': return ['fouls'];
      case 'sub': return ['subs'];
      case 'timeout': return ['timeouts'];
      default: return [];
    }
  }
  function isScoring(e) { return (e.t === 'shot' || e.t === 'ft') && e.r === 1; }

  // compact distance on field goal attempts ("25' three-point jump shot"); layups, dunks and tip shots read without one
  function shotText(e) {
    return (e.d != null && !/layup|dunk|tip shot/.test(e.st) ? e.d + "' " : '') + e.st;
  }

  function injuryText(code, side) {
    var I = typeof module === 'object' && module.exports ? require('./injuries.js') : (typeof self !== 'undefined' ? self.HDInjuries : null);
    return I ? I.describe(code, side) : 'an injury';
  }

  function describe(e, ctx) {
    var n = function (k) { return k ? ctx.name(k) : ''; };
    var full = function (k) { return k ? (ctx.full || ctx.name)(k) : ''; };      // full player name where the view provides it
    var team = function (t) { var x = ctx.team(t); return x ? x.name : ''; };
    var reg = ctx.regPeriods || 4;
    var text;
    switch (e.t) {
      case 'gameStart': text = 'Opening tip.'; break;
      case 'periodStart': case 'otStart': text = 'Start of the ' + periodName(e.p, reg) + '.'; break;
      case 'jumpBall': text = 'Jump ball: ' + n(e.p1) + ' vs. ' + n(e.p2) + (e.k ? ' — ' + n(e.k) + ' gains possession.' : '.'); break;
      case 'shot':
        if (e.r) {
          text = n(e.p1) + ' makes ' + shotText(e) + ' (' + e.v + ' PTS).' + (e.p2 ? ' Assist: ' + n(e.p2) + ' (' + e.v2 + ' AST).' : '') + (e.k === 'and-one' ? ' And one!' : '');
          if (e.c === 0) text = text.replace(/\.$/, '') + ' — at the buzzer!';
        } else text = n(e.p1) + ' misses ' + shotText(e) + (e.k === 'blocked' ? ' (blocked).' : '.');
        break;
      case 'shotFouled': text = n(e.p1) + ' is fouled on a ' + shotText(e) + '.'; break;
      case 'ft':
        var parts = String(e.k || '1/1').split(' ');
        var nm = parts[0].split('/');
        if (e.im) { text = n(e.p1) + ' misses free throw ' + nm[0] + ' of ' + nm[1] + ' on purpose, hard off the rim.'; break; }   // version 28
        text = n(e.p1) + (e.r ? ' makes' : ' misses') + ' free throw ' + nm[0] + ' of ' + nm[1] + (parts[1] === 'and-one' ? ' (and-one)' : parts[1] === 'flagrant' ? ' (flagrant)' : parts[1] === 'clear-path' ? ' (clear path)' : parts[1] === 'technical' ? ' (technical)' : '') + (e.r ? ' (' + e.v + ' PTS).' : '.');
        break;
      case 'reb': text = n(e.p1) + ' ' + e.k + ' rebound (' + e.v + ' REB).'; break;
      case 'teamReb': text = team(e.tm) + ' team rebound.'; break;
      case 'tov':
        if (!e.p1) text = team(e.tm) + ': ' + e.k + ' (team turnover).';
        else text = n(e.p1) + ' ' + e.k + ' turnover (' + e.v + ' TO).';
        break;
      case 'steal': { var sl = e.k && STEAL[e.k] ? defLine(STEAL, e, n) : null; text = sl ? withCount(sl, e.v, 'STL') : n(e.p1) + ' steal (' + e.v + ' STL).'; break; }
      case 'block': text = e.k === 'chase' ? 'Chase-down block by ' + n(e.p1) + '! (' + e.v + ' BLK)' : n(e.p1) + ' block (' + e.v + ' BLK).'; break;
      case 'cover': text = defLine(COVER, e, n) || n(e.p1) + ' defends the screen.'; break;
      case 'duel': text = defLine(DUEL, e, n) || n(e.p1) + ' guards ' + n(e.p2) + '.'; break;
      case 'help': text = defLine(HELP, e, n) || n(e.p1) + ' helps.'; break;
      case 'rot': text = defLine(ROT, e, n) || n(e.p1) + ' rotates.'; break;
      case 'deny': text = defLine(DENY, e, n) || n(e.p1) + ' denies the pass.'; break;
      case 'tdef': text = defLine(TDEF, e, n) || 'The defense gets back.'; break;
      case 'press': text = defLine(PRESS, e, n) || 'The defense makes them work.'; break;   // version 29
      case 'prb': text = postRebound(e, n); break;                       // version 25
      case 'clock': text = clockLine(e, n, team); break;                 // version 27
      case 'zdef': text = zoneLine(e, team); break;                      // version 30
      case 'fcp': text = fcpLine(e, n, team); break;                     // version 31
      case 'bx1': text = boxLine(e, n, team); break;                     // version 32
      case 'scram': text = pick(SCRAM, e).replace('{team}', team(1 - e.tm)).replace('{d}', n(e.p1)).replace('{o}', n(e.p2)); break;   // version 33
      case 'defl': text = deflection(e, n); break;
      case 'brk': text = breakdown(e, n); break;
      case 'react': text = pick(REACT[e.k] || REACT.contest, e).replace('{a}', n(e.p1)).replace('{d}', n(e.p1)).replace('{o}', n(e.p2)); break;
      case 'switch': text = pick(SWITCH[e.mm ? 'mm' : ''], e).replace('{team}', team(1 - e.tm)).replace('{d}', n(e.p1)).replace('{o}', n(e.p2)); break;
      case 'loose': text = pick(LOOSE[e.k] || LOOSE.offense, e).replace('{p}', n(e.p1)); break;
      case 'foul':
        if ((text = takeFoul(e, n, team))) break;
        if (e.u3) { text = n(e.p1) + ' is late with the foul: ' + n(e.p2) + ' was already rising into the three (' + e.v + ' PF, team fouls ' + e.v2 + ').'; break; }   // version 28
        if (e.k === 'excessive timeout') { text = n(e.p1) + ' calls timeout with none left: technical foul on ' + team(e.tm) + ' (excessive timeout).'; break; }
        text = n(e.p1) + ' ' + (e.k === 'loose ball' ? 'loose ball' : e.k) + ' foul' + (e.p2 && e.k !== 'offensive' ? ' on ' + n(e.p2) : '') + (e.ch && e.p2 ? ', charge drawn by ' + n(e.p2) : '') +
          ' (' + e.v + ' PF' + (e.k !== 'offensive' && e.k !== 'technical' ? ', team fouls ' + e.v2 : '') + ').';
        break;
      case 'foulOut': text = n(e.p1) + ' has fouled out (' + e.v + ' PF).'; break;
      // engine version 10: a player or head coach argues the call; a double technical charges a player on each side
      case 'tech':
        var tc = ' (' + e.v + (e.v === 1 ? ' Tech)' : ' Techs)');
        text = e.k === 'coach' ? team(e.tm) + ' Head Coach Technical Foul' + tc
          : full(e.p1) + (e.k === 'double' ? ' Double Technical Foul' + tc : ' Technical Foul' + tc + ' (Unsportsmanlike Conduct)');
        break;
      case 'eject':
        text = e.k === 'coach' ? team(e.tm) + ' Head Coach Ejected (2 Techs)' : full(e.p1) + ' Ejected (2 Techs)';
        break;
      // engine version 14: "S. Curry leaves the game with a right ankle sprain."
      case 'injury': text = n(e.p1) + ' leaves the game with ' + injuryText(e.k, e.v2) + '.'; break;
      case 'sub': text = 'Substitution: ' + n(e.p1) + ' in for ' + n(e.p2) + '.'; break;
      case 'timeout': text = timeoutText(e, n, team); break;
      case 'periodEnd':
        text = e.p >= reg && e.a === e.h ? 'End of ' + (e.p === reg ? 'Regulation' : 'the ' + periodName(e.p, reg)) + ' — tied at ' + e.a + '.' : 'End of the ' + periodName(e.p, reg) + '.';
        break;
      case 'gameEnd': text = 'Final' + (e.k ? '/' + e.k : '') + '.'; break;
      default: text = commentary(e, n) || e.t;
    }
    return { text: text, scoring: isScoring(e), team: side(e) };
  }

  var DEF_TYPES = { cover: 1, duel: 1, help: 1, rot: 1, deny: 1, tdef: 1, press: 1, zdef: 1, fcp: 1, bx1: 1, scram: 1 };
  /** The team a line is about (its badge and team filter): the possession team, except a
      switch or a defensive reaction (version 8), which is the defender's team. */
  function side(e) {
    if ((e.t === 'switch' || e.t === 'react') && e.p1) return +String(e.p1).split(':')[0];
    if (DEF_TYPES[e.t]) return 1 - e.tm;                                   // version 24: defensive actions are the defense's lines
    return e.tm;
  }

  /**
   * Rivalry context for event i (engine events of one game), or ''. Only real events:
   *   · the second half of a double technical between two player rivals:
   *     "{A} and {B} exchange words — the latest chapter in their rivalry."
   *   · the home team's go-ahead basket in the final minute of the fourth quarter or an
   *     overtime of a Heated or Historic franchise rivalry game (at most once a period):
   *     "The crowd erupts."
   * ctx.rivalry = { c: class id, pairs: [[key, key]] } — the rivalry as it stood at tip-off
   * (HDRivalries.gameContext, kept with the game record), so a line always reads the same.
   */
  // a made home basket in the final minute of the fourth quarter or overtime that puts the home team ahead
  function goAhead(events, i, ctx) {
    var e = events[i], prev = events[i - 1];
    return !!(e && prev && e.t === 'shot' && e.r && e.tm === 1 && e.p >= (ctx.regPeriods || 4) && e.c <= 600 && e.h > e.a && prev.h <= prev.a);
  }
  function rivalryNote(events, i, ctx) {
    var rv = ctx && ctx.rivalry, e = events[i];
    if (!rv || !e) return '';
    if (e.t === 'tech' && e.k === 'double' && i > 0) {
      var p = events[i - 1].t === 'eject' && i > 1 ? events[i - 2] : events[i - 1];     // the first player's second tech ejects him first
      if (p.t === 'tech' && p.k === 'double' && p.tm !== e.tm && (rv.pairs || []).some(function (x) { return (x[0] === p.p1 && x[1] === e.p1) || (x[1] === p.p1 && x[0] === e.p1); })) {
        var f = ctx.full || ctx.name;
        return f(p.p1) + ' and ' + f(e.p1) + ' exchange words — the latest chapter in their rivalry.';
      }
      return '';
    }
    if ((rv.c === 'heated' || rv.c === 'historic') && goAhead(events, i, ctx)) {
      for (var j = i - 1; j >= 0 && events[j].p === e.p; j--) if (goAhead(events, j, ctx)) return '';   // once a period
      return 'The crowd erupts.';
    }
    return '';
  }

  return { FILTERS: FILTERS, describe: describe, rivalryNote: rivalryNote, side: side, categories: categories, isScoring: isScoring, clock: clock, periodName: periodName, periodShort: periodShort, ordinal: ordinal };
});
