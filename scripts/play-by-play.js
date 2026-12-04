/* ==========================================================================
   HOOPS DYNASTY — play-by-play text
   Turns structured engine events into feed lines. Text is derived, never
   stored: the same events render live and in historical games.
     HDPlayByPlay.describe(e, ctx) -> { text, scoring, team }
       ctx.name(key) -> player short name, ctx.team(t) -> { abbr, name }
     HDPlayByPlay.categories(e)   -> filter categories
     HDPlayByPlay.level(e)        -> 1 compact (statistical events) · 2 standard
                                     (+ key actions) · 3 detailed (+ all ball movement)
     HDPlayByPlay.clock(tenths)   -> "7:42" / "24.6"
   Possession-development events (engine version 4: adv, inbound, pass, drive,
   screen, pnr, roll, pop, cut, post, move, iso, reset; defense: help, double,
   switch, closeout, pressure, deflect) are described from the TEMPLATES table;
   the variant is chosen from the event's sequence number, so a line reads the
   same every time it's shown.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDPlayByPlay = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FILTERS = [['all', 'All Plays'], ['scoring', 'Scoring Plays'], ['passing', 'Passing'], ['offense', 'Offensive Actions'], ['defense', 'Defensive Actions'],
    ['rebounds', 'Rebounds'], ['turnovers', 'Turnovers'], ['fouls', 'Fouls'], ['subs', 'Substitutions'],
    ['missed', 'Missed Shots'], ['assists', 'Assists'], ['defensive', 'Steals & Blocks'], ['timeouts', 'Timeouts']];
  var DETAILS = [['detailed', 'Detailed'], ['standard', 'Standard'], ['compact', 'Compact']];
  var DETAIL_LEVEL = { detailed: 3, standard: 2, compact: 1 };

  // {a} = actor, {b} = the other player (receiver / player guarded). Several phrasings per action.
  var TEMPLATES = {
    adv: { up: ['{a} brings the ball up the floor.', '{a} walks it up.', '{a} brings it across half court.', '{a} brings it up.'],
      push: ['{a} pushes the pace.', '{a} races up the floor.', '{a} pushes it in transition.'],
      press: ['{a} works the ball up against the pressure.', '{a} breaks the pressure and gets it across.'],
      slow: ['{a} brings it up slowly.', '{a} takes it up slowly, no rush.', '{a} walks it up, milking the clock.'] },
    inbound: { made: ['{a} inbounds to {b}.', '{a} takes it out and finds {b}.'], dead: ['{a} inbounds to {b}.', '{a} inbounds it to {b}.'],
      side: ['{a} inbounds from the sideline to {b}.', '{a} gets it in to {b} from the sideline.'],
      timeout: ['Out of the timeout, {a} inbounds to {b}.', '{a} inbounds to {b} out of the timeout.'],
      start: ['{a} inbounds to {b} to open the period.'] },
    pass: { standard: ['{a} passes to {b}.', '{a} finds {b}.', '{a} feeds {b}.'],
      swing: ['{a} swings it to {b}.', '{a} moves it to {b}.', '{a} swings the ball to {b}.'],
      entry: ['{a} feeds the post to {b}.', '{a} makes the entry pass to {b}.', '{a} dumps it into the post for {b}.'],
      outlet: ['{a} outlets to {b}.', '{a} hits {b} with the outlet.', '{a} outlets it to {b}.'],
      skip: ['{a} skips it cross-court to {b}.', '{a} throws the skip pass to {b}.'],
      kickout: ['{a} kicks it out to {b}.', '{a} kicks out to {b} on the perimeter.', '{a} kicks it back out to {b}.'],
      dump: ['{a} dumps it off to {b}.', '{a} drops it off to {b}.'],
      pnr: ['{a} hits {b} on the roll.', '{a} finds {b} rolling to the rim.'],
      pop: ['{a} finds {b} on the pop.', '{a} hits {b} popping out.'],
      bounce: ['{a} threads a bounce pass to {b}.', '{a} bounces it to {b}.'],
      handoff: ['{a} hands it off to {b}.', '{a} gives a dribble handoff to {b}.'],
      lob: ['{a} throws the lob to {b}.', '{a} lobs it up for {b}.'],
      ahead: ['{a} throws it ahead to {b}.', '{a} hits {b} streaking up the floor.'],
      extra: ['{a} makes the extra pass to {b}.', '{a} moves it on to {b}.'],
      cross: ['{a} whips it cross-court to {b}.'],
      back: ['{a} swings it back to {b}.', '{a} gives it back to {b}.', '{a} returns it to {b}.'] },
    drive: { baseline: ['{a} drives baseline.', '{a} attacks the baseline.'], middle: ['{a} drives middle.', '{a} attacks the middle.'],
      lane: ['{a} drives into the lane.', '{a} gets into the paint.', '{a} attacks the basket.'],
      closeout: ['{a} attacks the closeout.', '{a} puts it on the floor past the closeout.'],
      transition: ['{a} attacks the rim in transition.', '{a} goes straight at the basket.'] },
    screen: { ball: ['{a} sets a screen for {b}.', '{a} comes up to set the pick for {b}.'], down: ['{a} sets a down screen for {b}.'],
      away: ['{a} screens away for {b}.'], flare: ['{a} sets a flare screen for {b}.'] },
    pnr: { '': ['{a} comes off the screen.', '{a} uses the pick.', '{a} turns the corner off the screen.'], reject: ['{a} rejects the screen.', '{a} goes away from the pick.'] },
    roll: { '': ['{a} rolls to the rim.', '{a} dives to the basket.'] },
    pop: { '': ['{a} pops out.', '{a} pops to the perimeter.'] },
    cut: { basket: ['{a} cuts to the basket.', '{a} goes hard to the rim.'], backdoor: ['{a} cuts backdoor.', '{a} slips behind the defense.'],
      baseline: ['{a} cuts along the baseline.'], through: ['{a} cuts through the lane.', '{a} cuts across the lane.'],
      relocate: ['{a} relocates to the corner.', '{a} drifts to the wing.', '{a} relocates on the perimeter.'] },
    post: { up: ['{a} posts up.', '{a} sets up on the block.', '{a} goes to work in the post.'], seal: ['{a} seals deep in the post.', '{a} gets deep position.'],
      backdown: ['{a} backs down in the post.', '{a} backs it down.'] },
    move: { probe: ['{a} probes the defense.', '{a} surveys the floor.', '{a} looks for an opening.'], crossover: ['{a} with a crossover.', '{a} crosses over.'],
      hesitation: ['{a} with the hesitation dribble.'], between: ['{a} goes between the legs.'], behind: ['{a} goes behind the back.'],
      spin: ['{a} spins.', '{a} spins away from the defense.'], jab: ['{a} sizes it up with a jab step.'], late: ['{a} works against the shot clock.', '{a} has to create with the clock winding down.'] },
    iso: { '': ['{a} isolates.', '{a} clears out to go one-on-one.', '{a} calls for an isolation.'] },
    reset: { '': ['{a} resets the offense.', '{a} pulls it back out.'], orb: ['{a} pulls it back out after the offensive board.'] },
    help: { drive: ['{a} steps up to help on {b}.', '{a} collapses on {b}.', '{a} comes over to help on {b}.'], hedge: ['{a} hedges hard on {b}.', '{a} shows high on {b}.'],
      drop: ['{a} drops back on the pick-and-roll.', '{a} sags back into the lane.'], pnr: ['{a} shows on {b}.'], '': ['{a} helps on {b}.'] },
    double: { '': ['{a} brings the double team on {b}.', '{a} doubles {b}.'] },
    switch: { '': ['{a} switches onto {b}.', '{a} picks up {b} on the switch.'] },
    closeout: { hard: ['{a} closes out hard on {b}.', '{a} rushes out at {b}.'], wo: ['{b} is wide open — {a} can’t recover.', '{a} is caught in help — {b} is all alone.'],
      o: ['{a} is late closing out on {b}.', '{a} is a step slow to {b}.'], lc: ['{a} closes out on {b}.', '{a} gets out to {b}.'],
      hc: ['{a} flies out to contest {b}.', '{a} is right there on {b}.'] },
    pressure: { '': ['{a} picks up {b} full court.', '{a} pressures {b} up the floor.'] },
    deflect: { '': ['{a} gets a hand on it — {b} recovers.', '{a} tips the pass, but {b} hangs on.'], out: ['{a} gets a hand on the pass.'] }
  };
  var FLOW_TYPES = { adv: 1, inbound: 1, pass: 1, drive: 1, screen: 1, pnr: 1, roll: 1, pop: 1, cut: 1, post: 1, move: 1, iso: 1, reset: 1,
    help: 1, double: 1, switch: 1, closeout: 1, pressure: 1, deflect: 1 };
  // what Standard keeps: the actions that shape a possession (routine ball movement stays in Detailed)
  var KEY_PASS = { entry: 1, skip: 1, kickout: 1, dump: 1, pnr: 1, pop: 1, bounce: 1, lob: 1, ahead: 1, extra: 1, cross: 1 };
  function level(e) {
    if (!FLOW_TYPES[e.t]) return 1;
    switch (e.t) {
      case 'pass': return KEY_PASS[e.k] ? 2 : 3;
      case 'drive': case 'iso': case 'pnr': case 'roll': case 'pop': case 'double': case 'switch': case 'deflect': return 2;
      case 'post': return e.k === 'seal' ? 3 : 2;
      case 'cut': return e.k === 'basket' || e.k === 'backdoor' ? 2 : 3;
      case 'screen': return e.k === 'ball' ? 2 : 3;
      case 'help': return e.k === 'drive' ? 2 : 3;
      case 'closeout': return e.k === 'wo' ? 2 : 3;
      default: return 3;
    }
  }
  function vary(list, e) { return list[((e.s || 0) * 7 + (e.pos || 0) * 3) % list.length]; }
  var QUALITY = { wo: 'wide-open', o: 'open', lc: 'lightly contested', hc: 'heavily contested' };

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
      case 'shot': return (e.r ? ['scoring'] : ['missed']).concat(e.r && e.p2 ? ['assists', 'passing'] : []);
      case 'pass': case 'inbound': return ['passing'];
      case 'adv': case 'drive': case 'screen': case 'pnr': case 'roll': case 'pop': case 'cut': case 'post': case 'move': case 'iso': case 'reset': return ['offense'];
      case 'help': case 'double': case 'switch': case 'closeout': case 'pressure': case 'deflect': return ['defense'];
      case 'ft': return e.r ? ['scoring'] : ['missed'];
      case 'reb': case 'teamReb': return ['rebounds'];
      case 'steal': case 'block': return ['defensive', 'defense'];
      case 'tov': return ['turnovers'];
      case 'foul': case 'foulOut': case 'shotFouled': return ['fouls'];
      case 'sub': return ['subs'];
      case 'timeout': return ['timeouts'];
      default: return [];
    }
  }
  function isScoring(e) { return (e.t === 'shot' || e.t === 'ft') && e.r === 1; }

  // "25′ three-point jump shot" — every field goal shows the engine's distance (free throws never do);
  // version-4 shots lead with their quality ("wide-open 25′ …") unless the shot type already says it
  function shotText(e, compact) {
    var q = !compact && e.q && QUALITY[e.q] && !/contested/.test(e.st) ? QUALITY[e.q] + ' ' : '';
    return q + (e.d != null ? e.d + '′ ' : '') + e.st;
  }

  function describe(e, ctx) {
    var n = function (k) { return k ? ctx.name(k) : ''; };
    var compact = ctx.detail === 'compact';
    var team = function (t) { var x = ctx.team(t); return x ? x.name : ''; };
    var reg = ctx.regPeriods || 4;
    var text;
    switch (e.t) {
      case 'gameStart': text = 'Opening tip.'; break;
      case 'periodStart': case 'otStart': text = 'Start of the ' + periodName(e.p, reg) + '.'; break;
      case 'jumpBall': text = 'Jump ball: ' + n(e.p1) + ' vs. ' + n(e.p2) + (e.k ? ' — ' + n(e.k) + ' gains possession.' : '.'); break;
      case 'shot':
        if (e.r) {
          text = n(e.p1) + ' makes ' + shotText(e, compact) + ' (' + e.v + ' PTS)' + (e.p2 ? ' — assist ' + n(e.p2) + ' (' + e.v2 + ' AST)' : '') + (e.k === 'and-one' ? '. And one!' : '.');
          if (e.c === 0) text = text.replace(/\.$/, '') + ' — at the buzzer!';
        } else text = n(e.p1) + ' misses ' + shotText(e, compact) + (e.k === 'blocked' ? ' (blocked).' : '.');
        break;
      case 'shotFouled': text = n(e.p1) + ' is fouled on a ' + shotText(e, compact) + '.'; break;
      case 'ft':
        var parts = String(e.k || '1/1').split(' ');
        var nm = parts[0].split('/');
        text = n(e.p1) + (e.r ? ' makes' : ' misses') + ' free throw ' + nm[0] + ' of ' + nm[1] + (parts[1] === 'and-one' ? ' (and-one)' : '') + (e.r ? ' (' + e.v + ' PTS).' : '.');
        break;
      case 'reb': text = n(e.p1) + ' ' + e.k + ' rebound (' + e.v + ' REB).'; break;
      case 'teamReb': text = team(e.tm) + ' team rebound.'; break;
      case 'tov':
        if (!e.p1) text = team(e.tm) + ': ' + e.k + ' (team turnover).';
        else text = n(e.p1) + ' ' + e.k + ' turnover' + (e.k === 'bad pass' && e.p2 ? ' intended for ' + n(e.p2) : '') + ' (' + e.v + ' TO).';
        break;
      case 'steal': text = n(e.p1) + ' steal (' + e.v + ' STL).'; break;
      case 'block': text = n(e.p1) + ' block (' + e.v + ' BLK).'; break;
      case 'foul':
        text = n(e.p1) + ' ' + (e.k === 'loose ball' ? 'loose ball' : e.k) + ' foul' + (e.p2 && e.k !== 'offensive' ? ' on ' + n(e.p2) : '') +
          ' (' + e.v + ' PF' + (e.k !== 'offensive' && e.k !== 'technical' ? ', team fouls ' + e.v2 : '') + ').';
        break;
      case 'foulOut': text = n(e.p1) + ' has fouled out (' + e.v + ' PF).'; break;
      case 'sub': text = 'Substitution: ' + n(e.p1) + ' in for ' + n(e.p2) + '.'; break;
      case 'timeout': text = team(e.tm) + ' timeout (' + e.v + ' remaining).'; break;
      case 'periodEnd':
        text = e.p >= reg && e.a === e.h ? 'End of ' + (e.p === reg ? 'Regulation' : 'the ' + periodName(e.p, reg)) + ' — tied at ' + e.a + '.' : 'End of the ' + periodName(e.p, reg) + '.';
        break;
      case 'gameEnd': text = 'Final' + (e.k ? '/' + e.k : '') + '.'; break;
      default:
        var tpl = TEMPLATES[e.t];
        if (tpl) {
          var list = tpl[e.k || ''] || tpl[''] || tpl[Object.keys(tpl)[0]];
          text = vary(list, e).replace('{a}', n(e.p1)).replace('{b}', n(e.p2));
        } else text = e.t;
    }
    return { text: text, scoring: isScoring(e), team: e.tm, flow: !!FLOW_TYPES[e.t], level: level(e) };
  }

  return { FILTERS: FILTERS, DETAILS: DETAILS, DETAIL_LEVEL: DETAIL_LEVEL, TEMPLATES: TEMPLATES, level: level, describe: describe, categories: categories, isScoring: isScoring, clock: clock, periodName: periodName, periodShort: periodShort, ordinal: ordinal };
});
