/* ==========================================================================
   HOOPS DYNASTY — Broadcast play-by-play (Play-by-Play Style: Broadcast)
   A presentation layer over HDPlayByPlay.describe. It reads the same stored
   engine events, derives every line (nothing is stored) and never touches the
   engine, its random stream, the score or the box score: Standard and
   Broadcast show the same game, and a game reads the same live and later.

     HDBroadcast.rows(events, i, ctx) -> [{ text, kind, scoring, score: [a, h], lead?, team?, miss? }]
       (lead: a result's reaction, the start of its text, for styling)
       the feed rows for event i. kind: 'attempt' (the shot or free throw
       going up; score before it), 'result' (the reaction, then the official
       statistical line), 'line' (every other event). team: the shooting team when it isn't
       the event's own (the attempt row before a shooting foul).
     HDBroadcast.attemptAt(events, i) -> true when event i opens with an attempt row
       (Watch Live shows that row, pauses, then the result).
     HDBroadcast.STYLES / style(save) -> 'broadcast' | 'standard' (save.display.pbpStyle)
     ctx: HDPlayByPlay ctx (name, full, team, regPeriods) + person(key) -> player (pronouns)

   One field goal attempt is one engine 'shot' event: its attempt row and its
   result row are two views of it (one FGA, one score change, one assist at
   most, credited only when the engine credited it). The attempt row reads only
   what was known before the ball left the hand: shot type, zone, distance,
   spot (x / y), defender, transition, shot clock, game clock and score — never
   the make, the assist, a block or a foul. A shooting foul on a missed shot
   (the 'foul' event, then 'shotFouled') puts the attempt row before the foul.
   Nothing is invented: "wide open" only on a shot the engine left wide open
   (engine version 23: the shot's contest level q, 0 wide open … 3 heavily
   contested, decided before the shot; older games have none and never read
   "wide open"), "heavily contested" only at q 3, "way downtown" only from 28
   feet, a fadeaway / step-back / pull-up only when the engine chose that shot,
   "well defended" only on a contested look (q 2+ when the shot has q), a pass
   "to a wide-open" teammate only when the engine marked it (o: 1), a block
   names the blocker the engine recorded. Engine version 24: a pass out of a real double-team or trap (help /
   cover events) says so; an inside shot a help defender came over to contest (hd) can name that helper on
   the attempt and as the one who altered a miss; a make at q 3 may read as through the contest; a
   chase-down block (block k 'chase') reads as one.

   Clutch (the final regulation period or an overtime, last 24 seconds, the
   shooting team tied or behind and the shot able to tie or lead): "for the
   lead…", "for the tie…", "with the game on the line…". A game-winner is only
   ever a basket at 0.0 of such a period that puts the team ahead (nothing can
   follow it); a miss at 0.0 while behind ends the game, while tied it means
   overtime. Live and finished games read alike because only earlier events
   are consulted, plus what the engine emits in the same play (one step): the
   block after a blocked shot, the fouled shot after a shooting foul.

   Wording: weighted picks seeded by the event's sequence number (ordinary
   reactions common, the loud ones rare), never the same line as the previous
   attempt or reaction of the same kind. Pronouns come from the player's
   stored gender (HDPersonnel; they / them when none).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./play-by-play.js') : root.HDPlayByPlay, function () { return node ? require('./personnel.js') : root.HDPersonnel; });
  if (node) module.exports = api;
  else root.HDBroadcast = api;
})(typeof self !== 'undefined' ? self : this, function (PBP, Personnel) {
  'use strict';

  var STYLES = { standard: { label: 'Standard', detail: 'Traditional statistical play-by-play: one line per play.' },
    broadcast: { label: 'Broadcast', detail: 'Each shot goes up before the result is revealed, with contextual commentary and reactions.' } };
  function style(save) { var s = save && save.display && save.display.pbpStyle; return s === 'standard' ? 'standard' : 'broadcast'; }

  /* --- seeded, weighted picks --------------------------------------------------------- */
  function hash(a, b, c) {
    var h = 2166136261 >>> 0;
    [a, b, c].forEach(function (x) { var s = String(x == null ? '' : x); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } h ^= 0x9e; h = Math.imul(h, 16777619) >>> 0; });
    return h >>> 0;
  }
  // list: [[text, weight], …] or [text, …]; avoid: a text not to repeat (the previous line of this kind)
  function wpick(list, seed, avoid) {
    var items = list.map(function (x) { return Array.isArray(x) ? x : [x, 1]; });
    var pool = avoid != null && items.length > 1 ? items.filter(function (x) { return x[0] !== avoid; }) : items;
    var total = pool.reduce(function (s, x) { return s + x[1]; }, 0), r = (seed % 100000) / 100000 * total;
    for (var i = 0; i < pool.length; i++) { r -= pool[i][1]; if (r < 0) return pool[i][0]; }
    return pool[pool.length - 1][0];
  }

  /* --- the libraries ({a} shooter, {d} defender, {spot} where on the floor) ----------------- */
  var ATTEMPT = {
    'corner three-pointer': ['{a} takes the corner three…', '{a} fires from the corner…', '{a} lets it fly from the corner…'],
    'deep three-pointer': ['{a} from way downtown…', '{a} launches from deep…', '{a} lets it fly from well beyond the arc…'],
    'catch-and-shoot three-pointer': ['{a} catches and fires from {spot}…', '{a} lets it fly…', '{a} takes the three…', '{a} gets the catch and lets it go from three…'],
    'stepback three-pointer': ['{a} steps back for three…', '{a} creates space with a step-back three…'],
    'pull-up three-pointer': ['{a} pulls up from beyond the arc…', '{a} pulls up for three…', '{a} pulls up from {spot}…'],
    'contested three-pointer': ['{a} rises for a contested three…', '{a} launches a three over {d}…', '{a} forces up a three over {d}…'],
    'three-point jump shot': ['{a} launches from deep…', '{a} takes the three…', '{a} lets it fly…', '{a} fires from {spot}…'],
    'pull-up jump shot': ['{a} pulls up for the jumper…', '{a} stops and pops…', '{a} pulls up from {spot}…'],
    'catch-and-shoot jumper': ['{a} catches and shoots…', '{a} rises for the jumper…', '{a} gets the catch and lets it go…'],
    'fadeaway jumper': ['{a} fades away…', '{a} fades away from {spot}…'],
    'stepback jumper': ['{a} creates space with a step-back…', '{a} steps back for the jumper…'],
    'turnaround jump shot': ['{a} turns and fires…', '{a} turns over the shoulder for the jumper…'],
    'off-screen jumper': ['{a} curls off the screen and fires…', '{a} comes off the screen and lets it go…'],
    'running jumper': ['{a} lets it go on the move…', '{a} goes up with the running jumper…'],
    'contested jump shot': ['{a} elevates over {d}…', '{a} rises for a contested jumper…'],
    'jump shot': ['{a} rises for the jumper…', '{a} puts up the jumper…', '{a} lets it go from {spot}…'],
    'driving floater': ['{a} floats one over {d}…', '{a} goes up with the floater…', '{a} tries the floater…'],
    'post hook': ['{a} goes to the hook shot…', '{a} turns for the hook…', '{a} spins into the hook…'],
    'hook shot': ['{a} goes to the hook shot…', '{a} lofts the hook…'],
    'driving layup': ['{a} attacks the rim…', '{a} drives in for the layup…', '{a} goes up strong…'],
    'layup': ['{a} goes up for the layup…', '{a} lays it up…'],
    'reverse layup': ['{a} attempts a reverse layup…', '{a} goes under for the reverse…'],
    'finger roll layup': ['{a} goes up for the finger roll…'],
    'driving dunk': ['{a} rises for the dunk…', '{a} attacks the rim for the slam…'],
    'standing dunk': ['{a} goes up for the dunk…', '{a} rises up to throw it down…'],
    'alley-oop dunk': ['{a} goes up for the alley-oop…', '{a} skies for the lob…'],
    'alley-oop layup': ['{a} catches the lob and goes up…'],
    'fast-break dunk': ['{a} takes off for the dunk on the break…', '{a} goes up for the slam in transition…'],
    'fast-break layup': ['{a} goes up in transition…', '{a} attacks the rim on the break…'],
    'putback dunk': ['{a} goes up for the putback slam…', '{a} rises for the putback…'],
    'putback layup': ['{a} puts it back up…'],
    'tip shot': ['{a} tries to tip it in…'],
    'half-court heave': ['{a} heaves it from half-court…'],
    'full-court heave': ['{a} lets it go from the other end of the floor…']
  };
  // engine version 23: by the contest level (q 0 wide open, q 3 heavily contested)
  var WIDE_OPEN = { three: ['{a}, wide open from {spot}…', '{a} has all day from three…', '{a} wide open for three…'],
    jumper: ['{a}, wide open from {spot}…', '{a} has room for the jumper…'],
    close: ['{a} with room in the lane…'], layup: ['{a} with a clear path to the rim…', '{a} all alone at the rim…'],
    dunk: ['{a} all alone for the dunk…', '{a} with a clear path to the rim…'] };
  var HEAVY = { three: ['{a} launches a heavily contested three over {d}…', '{a} forces up a three with {d} in the face…'],
    jumper: ['{a} rises over {d}, heavily contested…', '{a} forces up a jumper over {d}…'],
    close: ['{a} goes up into traffic…'], layup: ['{a} goes up into a crowd…', '{a} challenges {d} at the rim…'],
    dunk: ['{a} tries to dunk over {d}…'] };
  var TRANSITION3 = ['{a} pulls up in transition…', '{a} pulls up for three on the break…'];
  var LATE_CLOCK = ['{a} with the shot clock winding down…', '{a} beats the shot clock…'];
  var CLUTCH = { lead: ['{a} for the lead…'], leadLate: ['{a} with the game on the line…', '{a} for the lead…'], tie: ['{a} for the tie…'],
    win: ['{a} for the win…', '{a} gets it off before the buzzer…'], tieBuzzer: ['{a} to tie it at the buzzer…'] };

  var MAKE = {
    three: [['It’s good!', 4], ['Splash!', 2], ['Nothing but net!', 2], ['Buries the three!', 2], ['{He} knock{s} it down!', 2], ['{He} drill{s} it!', 1.5],
      ['Rattles in!', 1], ['Bottom!', 1], ['Gets the friendly bounce!', 0.6], ['Off the glass and in!', 0.25]],
    jumper: [['It’s good!', 4], ['Nothing but net!', 2], ['{He} knock{s} it down!', 2], ['{He} drill{s} it!', 1.5], ['Money!', 1], ['Gets the bounce!', 0.8], ['Rattles in!', 0.8]],
    close: [['It’s good!', 3], ['Count it!', 2], ['Drops it in!', 2], ['Soft touch — and in!', 1]],
    layup: [['Count it!', 3], ['Off the glass and in!', 2], ['Lays it in!', 2], ['Finishes at the rim!', 2], ['Kisses it off the glass!', 1]],
    dunk: [['Throws it down!', 3], ['Slams it home!', 2], ['Flushes it!', 1.5], ['What a finish!', 0.5]],
    heave: [['It’s good! Unbelievable!', 1]]
  };
  var MISS = {
    three: [['No good!', 4], ['Off the mark!', 2], ['In and out!', 1.5], ['Off the back iron!', 1.5], ['Off the front rim!', 1.5], ['Too strong!', 1], ['Comes up short!', 1], ['Can’t get it to fall!', 1.5], ['Airball!', 0.15]],
    jumper: [['No good!', 4], ['Off the mark!', 2], ['In and out!', 1.5], ['Off the back iron!', 1.5], ['Off the front rim!', 1.5], ['Too strong!', 1], ['Comes up short!', 1], ['Can’t get it to fall!', 1.5]],
    close: [['No good!', 3], ['Rolls off!', 2], ['Off the rim!', 2], ['Can’t get it to drop!', 1.5]],
    layup: [['Can’t finish!', 3], ['Rolls off!', 2], ['No good!', 2], ['Off the rim!', 2]],
    dunk: [['Rims out!', 2], ['Can’t throw it down!', 2], ['Off the back of the rim!', 1.5]],
    heave: [['No good.', 3], ['Not close.', 1]]
  };
  var WELL_DEFENDED = ['Well defended!', 1.5];
  var BLOCKED = [['Denied!', 3], ['Rejected!', 2], ['Swatted!', 1.5], ['Get that out of here!', 0.5]];
  var AND_ONE = [['And one!', 3], ['And one — through the contact!', 2], ['Plus the foul!', 1]];
  var FOULED = [['Whistle!', 2], ['Fouled on the way up!', 1.5], ['Contact — and the whistle!', 1]];
  var CLUTCH_MAKE = { three: [['BANG!', 3], ['{He} deliver{s}!', 2], ['Clutch!', 2], ['Unbelievable!', 1]],
    other: [['{He} deliver{s}!', 2], ['{He} come{s} through in the clutch!', 2], ['Clutch!', 2], ['Big bucket!', 1.5]] };
  var CLUTCH_MISS = [['No good!', 3], ['Can’t get it to fall!', 2], ['Off the mark!', 2]];
  var BUZZER = [['At the buzzer!', 1]];
  var WINNER = [['At the buzzer! {He} win{s} it!', 2], ['At the buzzer! Unbelievable!', 1.5], ['BANG! At the buzzer!', 1]];
  var FT_MAKE = [['It’s good!', 4], ['Good.', 2], ['Swish.', 1.5], ['Knocks it down.', 1]];
  var FT_MISS = [['No good!', 3], ['Off the back rim!', 2], ['Off the front rim!', 2], ['Rims out!', 1], ['Rolls off!', 1]];
  var ORD = ['', 'first', 'second', 'third'], NUM = ['', 'one', 'two', 'three'];
  // passes (version 4 kinds) with a few more ways to say each; {a} passer, {b} receiver
  var PASS = {
    open: ['{a} finds {b} wide open.', '{a} hits a wide-open {b}.'], kickopen: ['{a} kicks it out to a wide-open {b}.', '{a} kicks it out to {b}, wide open.'],
    pass: ['{a} passes to {b}.', '{a} gets it to {b}.', '{a} moves it to {b}.'], back: ['{a} passes back to {b}.', '{a} gives it back to {b}.'],
    swing: ['{a} swings it to {b}.', '{a} swings the ball to {b}.', '{a} moves the ball along to {b}.'], outlet: ['{a} outlets to {b}.', '{a} fires the outlet to {b}.'],
    ahead: ['{a} throws it ahead to {b}.', '{a} hits {b} with the ahead pass.'], kickout: ['{a} kicks it out to {b}.', '{a} kicks to {b} on the perimeter.'],
    entry: ['{a} feeds {b} in the post.', '{a} dumps it inside to {b}.'], find: ['{a} finds {b}.', '{a} spots {b}.'],
    roll: ['{a} finds {b} rolling to the basket.', '{a} hits the roll man, {b}.'], cut: ['{a} finds {b} cutting to the basket.', '{a} hits {b} on the cut.'],
    lob: ['{a} throws the lob to {b}.', '{a} lobs it up for {b}.'],
    late: ['{a} gets it to {b} to beat the shot clock.', '{a} swings it to {b} with the clock running down: make something happen.'],   // version 35: the late-clock swing
    double: ['{a} passes out of the double-team to {b}.', '{a} beats the double-team with a pass to {b}.'],
    trapClean: ['{a} splits the trap with a pass to {b}.', '{a} passes out of the trap to {b}.', '{a} stays calm and finds {b} out of the trap.'],
    trap: ['{a} just gets it out of the trap to {b}.', '{a} throws it out of the trap to {b}.']
  };
  // engine version 24: a help defender came over to contest (shot hd); {h} = the helper
  var HELP_ATT = { layup: ['{a} goes up — {h} comes over to challenge…', '{a} attacks the rim as {h} rotates over…'],
    dunk: ['{a} rises — {h} meets the dunk at the rim…', '{a} goes up as {h} comes from the weak side…'],
    close: ['{a} puts it up over the help from {h}…', '{a} goes up with {h} coming over…'] };
  var ALTERED = [['Altered by {h}!', 2], ['{h} alters it!', 1.5], ['{h} forces a tough finish — no good!', 1]];
  var THROUGH = { three: [['Over the outstretched hand — it’s good!', 1.5], ['Tough shot — it goes!', 1.5]],
    jumper: [['Over the contest — it’s good!', 1.5], ['Tough shot — it goes!', 1.5]], close: [['Through the contest!', 1.5]],
    layup: [['Finishes through the contact!', 1.2], ['Tough finish — count it!', 1.5]], dunk: [['Throws it down over the help!', 1]] };
  var CHASE = [['Chase-down block!', 3], ['Erased from behind!', 1.5], ['Hunted down from behind!', 1]];

  /* --- helpers ---------------------------------------------------------------------------------- */
  function fill(text, ctx, e) {
    var n = function (k) { return k ? ctx.name(k) : ''; };
    var person = ctx.person ? ctx.person(e.p1) : null, P = Personnel();
    var out = text.replace('{a}', n(e.p1)).replace('{d}', e.df ? n(e.df) : 'the defense').replace(/\{h\}/g, e.hd ? n(e.hd) : 'the help').replace('{spot}', spot(e));
    return P && P.fill ? P.fill(out, person) : out.replace(/\{He\}/g, 'They').replace(/\{s\}/g, '');
  }
  // where on the floor (shot x / y, feet from the rim; x across, y toward half court)
  function spot(e) {
    var x = Math.abs(e.x || 0), y = e.y || 0;
    if (e.z === 'three' || e.z === 'deep3') return x < 8 ? 'the top of the key' : 'the wing';
    if (e.z === 'corner3') return 'the corner';
    if (x >= 12 && y <= 8) return 'the baseline';
    if (x >= 5 && x <= 11 && y >= 9) return 'the elbow';
    if (x < 5 && y >= 12) return 'the free-throw line';
    return 'the wing';
  }
  function shotValue(e) { return e.t === 'ft' ? 1 : (e.pts != null && e.r ? e.pts : /three|heave/.test(e.st || '') || /three|corner3|deep3/.test(e.z || '') ? 3 : 2); }
  function family(e) {
    var s = e.st || '';
    if (/heave/.test(s)) return 'heave';
    if (/dunk/.test(s)) return 'dunk';
    if (/layup|tip shot/.test(s)) return 'layup';
    if (/three/.test(s) || /three|corner3|deep3/.test(e.z || '')) return 'three';
    if (/floater|hook/.test(s) || e.z === 'close') return 'close';
    return 'jumper';
  }
  function before(events, i) { var p = events[i - 1]; return p ? [p.a || 0, p.h || 0] : [0, 0]; }
  function margin(e, sc) { return e.tm === 0 ? sc[0] - sc[1] : sc[1] - sc[0]; }
  // what happened earlier in this possession (same pos), most recent first
  function possession(events, i) {
    var e = events[i], out = { transition: /fast-break/.test(e.st || ''), contested: e.q != null ? e.q >= 2 : /contested/.test(e.st || ''), lastPass: null };
    for (var j = i - 1; j >= 0 && j > i - 14; j--) {
      var x = events[j];
      if (x.pos !== e.pos || x.t === 'shot' || x.t === 'ft') break;
      if (x.t === 'adv' && x.k === 'push') out.transition = true;
      if (x.t === 'drive' && x.k === 'transition') out.transition = true;
      if (e.q == null && x.t === 'react' && x.k === 'contest' && x.p2 === e.p1) out.contested = true;
      if (x.t === 'pass' && !out.lastPass) out.lastPass = x;
    }
    return out;
  }
  // clutch situation for a shot (or free throw) by e.tm worth v points, from the score before it
  function clutch(e, sc, ctx) {
    var reg = ctx.regPeriods || 4, m = margin(e, sc), v = shotValue(e), after = m + v;
    if (!(e.p >= reg && e.c <= 240 && m <= 0 && after >= 0)) return null;
    return { m: m, after: after, buzzer: e.c === 0 };
  }

  /* --- attempts ----------------------------------------------------------------------------------- */
  function shotAttempt(events, i, ctx, avoid) {
    var e = events[i], seed = hash(e.s, e.pos, 'att'), sc = before(events, i), cl = clutch(e, sc, ctx), ps = possession(events, i);
    var list;
    if (cl) list = cl.buzzer ? (cl.after > 0 ? CLUTCH.win : CLUTCH.tieBuzzer) : cl.after === 0 ? CLUTCH.tie : cl.m === 0 && e.c <= 100 ? CLUTCH.leadLate : CLUTCH.lead;
    else {
      list = ATTEMPT[e.st] || null;
      if (e.st === 'deep three-pointer' && (e.d || 0) < 28) list = ATTEMPT['three-point jump shot'];
      if (/pull-up three/.test(e.st || '') && ps.transition) list = TRANSITION3;
      if (!list) list = shotValue(e) === 3 ? ['{a} takes the three…', '{a} fires from beyond the arc…'] : ['{a} puts up a shot…', '{a} goes up…'];
      var fm = family(e);
      if (e.q === 0 && WIDE_OPEN[fm] && !/putback|tip|fast-break/.test(e.st || '') && hash(e.s, 'q') % 3 !== 0) list = WIDE_OPEN[fm];   // version 23
      else if (e.q === 3 && HEAVY[fm] && !/putback|tip/.test(e.st || '') && hash(e.s, 'q') % 2 === 0) list = HEAVY[fm];
      if (e.hd && HELP_ATT[fm] && hash(e.s, 'hd') % 3 !== 0) list = HELP_ATT[fm];                                     // version 24
      if (!e.df) { var nd = list.filter(function (t) { return t.indexOf('{d}') === -1; }); if (nd.length) list = nd; else list = ['{a} goes up…']; }
      if (!e.df) list = list.filter(function (t) { return t.indexOf('{d}') === -1; });
      if (!list.length) list = ['{a} goes up…'];
      if (e.sc != null && e.sc <= 2 && e.c > 30 && !/putback|tip|heave|fast-break/.test(e.st || '') && hash(e.s, 'sc') % 3 === 0) list = LATE_CLOCK;
    }
    return fill(wpick(list, seed, avoid), ctx, e);
  }
  function ftAttempt(events, i, ctx) {
    var e = events[i], parts = String(e.k || '1/1').split(' '), nm = parts[0].split('/'), k = Number(nm[0]), of = Number(nm[1]), tag = parts[1] || '';
    var sc = before(events, i), cl = clutch(e, sc, ctx), last = k === of;
    var t;
    if (tag === 'technical') t = '{a} steps up for the technical free throw.';
    else if (tag === 'and-one') t = '{a} at the line to complete the three-point play.';
    else if (cl && last && tag === '') t = cl.after === 0 ? '{a} at the line, a chance to tie it…' : '{a} at the line for the lead…';
    else if (of === 1) t = '{a} at the line for one.';
    else if (k === 1) t = '{a} at the line for the first of ' + NUM[of] + '.';
    else if (last) t = hash(e.s, 'ft') % 2 ? '{a} takes the ' + (of === 2 ? 'second' : 'final') + ' free throw.' : '{a} with the ' + ORD[k] + ' of ' + NUM[of] + '.';
    else t = '{a} at the line for the ' + ORD[k] + ' of ' + NUM[of] + '.';
    return fill(t, ctx, e);
  }

  /* --- results ------------------------------------------------------------------------------------ */
  function shotReaction(events, i, ctx, avoid) {
    var e = events[i], seed = hash(e.s, e.pos, 'res'), sc = before(events, i), reg = ctx.regPeriods || 4, m = margin(e, sc), fam = family(e);
    var cl = clutch(e, sc, ctx), ps = possession(events, i);
    if (e.r) {
      var after = m + (e.pts || shotValue(e));
      if (e.c === 0 && e.p >= reg && m <= 0 && after > 0) return { text: wpick(WINNER, seed), buzzer: true };
      if (e.c === 0) return { text: wpick(BUZZER, seed), buzzer: true };
      if (e.k === 'and-one') return { text: wpick(AND_ONE, seed, avoid) };
      if (cl) return { text: wpick(fam === 'three' ? CLUTCH_MAKE.three : CLUTCH_MAKE.other, seed, avoid) };
      if (e.q === 3 && THROUGH[fam] && hash(e.s, 'thr') % 2 === 0) return { text: wpick(THROUGH[fam], seed, avoid) };   // version 24: made through a heavy contest
      return { text: wpick(MAKE[fam], seed, avoid) };
    }
    if (e.k === 'blocked') { var bx = events[i + 1]; return { text: wpick(bx && bx.t === 'block' && bx.k === 'chase' ? CHASE : BLOCKED, seed, avoid) }; }
    if (e.c === 0 && e.p >= reg && m < 0 && m + shotValue(e) >= 0) return { text: 'No good! The game is over!' };   // only a shot that could have tied or won
    if (e.c === 0 && e.p >= reg && m === 0) return { text: 'No good! We’re headed to overtime!' };
    if (cl) return { text: wpick(CLUTCH_MISS, seed, avoid) };
    var list = MISS[fam].slice();
    if (ps.contested && (fam === 'three' || fam === 'jumper' || fam === 'close')) list.push(WELL_DEFENDED);
    if (e.hd && (fam === 'layup' || fam === 'dunk' || fam === 'close') && hash(e.s, 'alt') % 2 === 0) list = ALTERED;   // version 24: the helper altered it
    return { text: wpick(list, seed, avoid) };
  }
  function blockerOf(events, i) {
    var nx = events[i + 1];
    return nx && nx.t === 'block' && nx.tm !== events[i].tm ? nx.p1 : null;
  }
  function official(events, i, ctx) { return PBP.describe(events[i], ctx).text; }
  function shotResult(events, i, ctx, avoid) {
    var e = events[i], txt = official(events, i, ctx), re = shotReaction(events, i, ctx, avoid);
    if (re.buzzer) { txt = txt.replace(/ — at the buzzer!$/, ''); if (!/[.!]$/.test(txt)) txt += '.'; }
    if (e.k === 'and-one') txt = txt.replace(/ And one!$/, '');
    if (e.k === 'blocked') { var b = blockerOf(events, i); if (b) txt = txt.replace(/ \(blocked\)\.$/, ' (blocked by ' + ctx.name(b) + ').'); }
    var lead = fill(re.text, ctx, e);
    return { text: lead + ' ' + txt, lead: lead, reaction: re.text };
  }
  function ftResult(events, i, ctx, avoid) {
    var e = events[i], seed = hash(e.s, e.pos, 'ftr'), r = e.im ? 'They want the rebound!' : wpick(e.r ? FT_MAKE : FT_MISS, seed, avoid);   // version 28: the intentional miss
    return { text: r + ' ' + official(events, i, ctx), lead: r, reaction: r };
  }

  /* --- the foul before a missed, fouled shot -------------------------------------------------------- */
  // event i is a shooting foul whose shot ('shotFouled', same shooter) follows within the same play -> its index
  function fouledShotAfter(events, i) {
    var e = events[i];
    if (!e || e.t !== 'foul' || e.k !== 'shooting' || !e.p2) return -1;
    for (var j = i + 1; j < events.length && j <= i + 8; j++) {
      var x = events[j];
      if (x.t === 'shotFouled') return x.p1 === e.p2 ? j : -1;
      if (x.t === 'shot' || x.t === 'ft' || x.t === 'periodEnd') return -1;
    }
    return -1;
  }

  function attemptAt(events, i) {
    var e = events[i];
    return !!e && (e.t === 'shot' || e.t === 'ft' || fouledShotAfter(events, i) !== -1);
  }
  // the previous attempt / reaction text of the same kind (not to repeat it)
  function previous(events, i, ctx, kind) {
    for (var j = i - 1; j >= 0 && j > i - 60; j--) {
      var x = events[j];
      if (kind === 'ft' && x.t === 'ft') return { att: ftAttempt(events, j, ctx), res: ftResult(events, j, ctx).reaction };
      if (kind === 'shot' && x.t === 'shot') return { att: shotAttempt(events, j, ctx), res: shotReaction(events, j, ctx).text };
    }
    return { att: null, res: null };
  }

  function passLine(events, i, ctx) {
    var e = events[i], list = PASS[e.k] || PASS.pass, n = function (k) { return k ? ctx.name(k) : ''; };
    if (e.o === 1 && (e.k === 'kickout' || e.k === 'find' || e.k === 'pass' || e.k === 'swing' || e.k === 'back')) list = e.k === 'kickout' ? PASS.kickopen : PASS.open;   // version 23
    for (var j = i - 1; j >= 0 && j > i - 4 && events[j].pos === e.pos; j--) {
      var x = events[j];
      if ((x.t === 'react' && x.k === 'double' && x.p1 === e.p1) || (x.t === 'help' && x.k === 'double' && x.p2 === e.p1)) { list = PASS.double; break; }   // version 24: a real double-team
      if (x.t === 'cover' && x.k === 'trap' && x.p2 === e.p1) { list = x.r ? PASS.trapClean : PASS.trap; break; }                                   // version 24: out of the trap
    }
    return wpick(list, hash(e.s, e.pos, 'pass')).replace('{a}', n(e.p1)).replace('{b}', n(e.p2));
  }

  /** The feed rows for event i. */
  function rows(events, i, ctx) {
    var e = events[i], sc = before(events, i), after = [e.a || 0, e.h || 0], d = PBP.describe(e, ctx);
    if (e.t === 'shot') {
      var pv = previous(events, i, ctx, 'shot'), res = shotResult(events, i, ctx, pv.res);
      return [{ text: shotAttempt(events, i, ctx, pv.att), kind: 'attempt', scoring: false, score: sc },
        { text: res.text, lead: res.lead, kind: 'result', scoring: !!e.r, score: after, miss: !e.r }];
    }
    if (e.t === 'ft') {
      var pf = previous(events, i, ctx, 'ft'), fr = ftResult(events, i, ctx, pf.res);
      return [{ text: ftAttempt(events, i, ctx), kind: 'attempt', scoring: false, score: sc },
        { text: fr.text, lead: fr.lead, kind: 'result', scoring: !!e.r, score: after, miss: !e.r }];
    }
    var j = fouledShotAfter(events, i);
    if (j !== -1) return [{ text: shotAttempt(events, j, ctx, previous(events, j, ctx, 'shot').att), kind: 'attempt', scoring: false, score: sc, team: events[j].tm },
      { text: d.text, kind: 'line', scoring: false, score: after }];
    if (e.t === 'shotFouled') { var fl = fill(wpick(FOULED, hash(e.s, e.pos, 'fl')), ctx, e); return [{ text: fl + ' ' + d.text, lead: fl, kind: 'result', scoring: false, score: after }]; }
    if (e.t === 'pass' && !e.df) return [{ text: passLine(events, i, ctx), kind: 'line', scoring: false, score: after }];
    return [{ text: d.text, kind: 'line', scoring: d.scoring, score: after }];
  }

  return { STYLES: STYLES, style: style, rows: rows, attemptAt: attemptAt, spot: spot };
});
