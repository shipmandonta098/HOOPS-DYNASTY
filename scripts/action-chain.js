/* ==========================================================================
   HOOPS DYNASTY — Scripted Action Chains (intermediate play-by-play rows)

   Turns one possession into a short broadcast-style sequence:

     12:00 | BKN | Jump ball: … — X. Huang gains possession.         | 0-0
     11:55 | BKN | X. Huang brings the ball up.                        | 0-0
     11:51 | BKN | J. Witherspoon sets a screen on D. Barksdale.      | 0-0
     11:49 | BKN | X. Huang passes to B. Rahmani.                     | 0-0
     11:46 | BKN | S. Nikolić makes 13-foot jump shot (2 PTS) — assist B. Rahmani (1 AST). | 2-0

   Each possession runs a play BLUEPRINT: steps of advance, screen, pass,
   lob, cut and shot. Every step takes time off the game clock and can be
   interrupted:
     screen      → illegal screen (offensive foul; the play stops)
     pass / lob  → bad pass and steal (two rows at the same clock)
   The last passer is tracked, so a made shot credits the assist.

   Log row schema (what this module emits):
     { event_id, game_clock: 'M:SS', team_id, description, score: 'A-B',
       is_scoring_play }

   This module is standalone: the main engine (scripts/game-engine.js)
   doesn't use it yet. All tuning lives in CONFIG and BLUEPRINTS. Randomness
   comes from an injectable seeded RNG, so a possession can be replayed.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDActionChain = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* --- tuning --------------------------------------------------------------- */
  var CONFIG = {
    shotClock: 24,
    illegalScreen: 0.035,       // per screen step
    stealOnPass: 0.045,         // per pass
    stealOnLob: 0.08,           // lobs are riskier
    // ratings (0–100) shift those odds when provided: pass vs. steal
    ratingSwing: 0.6            // ±60% at the extremes
  };

  // Shot profiles: distance range (ft), points, base make %
  var SHOTS = {
    'jump shot':      { dist: [10, 19], pts: 2, pct: 0.42 },
    'pull-up jumper': { dist: [12, 19], pts: 2, pct: 0.40 },
    'three-pointer':  { dist: [23, 27], pts: 3, pct: 0.36 },
    'hook shot':      { dist: [4, 9],   pts: 2, pct: 0.50 },
    'layup':          { dist: [1, 3],   pts: 2, pct: 0.60 },
    'dunk':           { dist: [1, 2],   pts: 2, pct: 0.88 },
    'alley-oop dunk': { dist: [1, 2],   pts: 2, pct: 0.80 }
  };

  /*
   * Blueprints. Roles are filled from the lineup:
   *   handler (PG), wing (SG), forward (SF), big (PF), center (C)
   * A target written 'def:<role>' means the defender guarding that role.
   * time: [min, max] seconds off the clock for that step.
   */
  var BLUEPRINTS = {
    pickAndRoll: {
      name: 'Pick-and-Roll',
      steps: [
        { action: 'advance', actor: 'handler', time: [3, 6], text: ['{actor} brings the ball up.', '{actor} walks it into the frontcourt.', '{actor} pushes it across half court.'] },
        { action: 'screen', actor: 'center', target: 'def:handler', time: [2, 4], text: ['{actor} sets a screen on {target}.', '{actor} comes up to set the pick on {target}.', '{actor} sets a high screen on {target}.'] },
        { action: 'cut', actor: 'center', time: [1, 2], text: ['{actor} rolls hard to the rim.', '{actor} dives down the lane.'] },
        { action: 'pass', actor: 'handler', target: 'center', time: [1, 2], text: ['{actor} hits {target} on the roll.', '{actor} bounces it to {target}.'] },
        { action: 'shot', actor: 'center', shots: ['layup', 'dunk', 'hook shot'], time: [1, 2] }
      ]
    },
    flareThree: {
      name: 'Flare Screen 3PT',
      steps: [
        { action: 'advance', actor: 'handler', time: [3, 5], text: ['{actor} brings the ball up.', '{actor} sizes up the defense up top.'] },
        { action: 'pass', actor: 'handler', target: 'forward', time: [2, 3], text: ['{actor} swings it to {target}.', '{actor} passes to {target}.'] },
        { action: 'screen', actor: 'big', target: 'def:wing', time: [2, 3], text: ['{actor} sets a flare screen on {target}.', '{actor} screens {target} away from the ball.'] },
        { action: 'cut', actor: 'wing', time: [1, 2], text: ['{actor} fades to the corner.', '{actor} drifts open on the wing.'] },
        { action: 'pass', actor: 'forward', target: 'wing', time: [1, 2], text: ['{actor} skips it to {target}.', '{actor} finds {target} for the look.'] },
        { action: 'shot', actor: 'wing', shots: ['three-pointer'], time: [1, 1] }
      ]
    },
    highLow: {
      name: 'High-Low Post Entry',
      steps: [
        { action: 'advance', actor: 'handler', time: [4, 6], text: ['{actor} brings the ball up.', '{actor} sets the offense.'] },
        { action: 'pass', actor: 'handler', target: 'big', time: [2, 3], text: ['{actor} feeds {target} at the elbow.', '{actor} passes to {target} up high.'] },
        { action: 'cut', actor: 'center', time: [2, 3], text: ['{actor} seals deep on the block.', '{actor} posts up deep.'] },
        { action: 'lob', actor: 'big', target: 'center', time: [1, 2], text: ['{actor} drops it in to {target}.', '{actor} lobs it over the top to {target}.'] },
        { action: 'shot', actor: 'center', shots: ['hook shot', 'layup', 'jump shot'], time: [2, 4] }
      ]
    },
    transition: {
      name: 'Transition Push',
      steps: [
        { action: 'advance', actor: 'handler', time: [2, 3], text: ['{actor} pushes the pace.', '{actor} races up the floor.'] },
        { action: 'cut', actor: 'forward', time: [1, 2], text: ['{actor} sprints the lane.', '{actor} fills the wing on the break.'] },
        { action: 'lob', actor: 'handler', target: 'forward', time: [1, 2], text: ['{actor} throws it ahead to {target}.', '{actor} lobs it up for {target}.'] },
        { action: 'shot', actor: 'forward', shots: ['layup', 'dunk', 'alley-oop dunk'], time: [0, 1] }
      ]
    }
  };

  var ROLE_POS = { handler: 'PG', wing: 'SG', forward: 'SF', big: 'PF', center: 'C' };

  /* --- helpers --------------------------------------------------------------- */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function between(rng, range) { return range[0] + Math.floor(rng() * (range[1] - range[0] + 1)); }
  function pick(rng, list) { return list[Math.floor(rng() * list.length)]; }
  function clockText(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
  function parseClock(s) { var m = /^(\d+):(\d{2})$/.exec(String(s)); if (!m) throw new Error('Bad game_clock: ' + s); return +m[1] * 60 + +m[2]; }
  function shortName(p) { return p.short || (p.first ? p.first.charAt(0) + '. ' + p.last : p.name); }
  function fill(tpl, vars) { return tpl.replace(/\{(\w+)\}/g, function (_, k) { return vars[k] != null ? vars[k] : ''; }); }
  // rating edge: 50 = neutral; returns a multiplier on an event's odds
  function edge(attack, defend) {
    if (attack == null || defend == null) return 1;
    return Math.max(1 - CONFIG.ratingSwing, Math.min(1 + CONFIG.ratingSwing, 1 + (defend - attack) / 100 * CONFIG.ratingSwing * 2));
  }

  /* --- game log: event ids, score, per-player and team counters ------------- */
  /**
   * teams: [{ id: 'BKN', lineup: { PG: player, SG, SF, PF, C } }, { id: 'MIA', … }]
   * player: { id, short: 'X. Huang' } plus optional ratings { pass, steal, shoot, screen }
   */
  function createGame(teams, opts) {
    opts = opts || {};
    return {
      teams: teams,
      rng: opts.rng || mulberry32(opts.seed || 1),
      rows: [],
      nextId: 1,
      score: [0, 0],
      stats: {},                         // playerId -> { pts, ast, to, stl, pf }
      teamFouls: [0, 0]
    };
  }
  function stat(game, p) { return game.stats[p.id] || (game.stats[p.id] = { pts: 0, ast: 0, to: 0, stl: 0, pf: 0 }); }
  function emit(game, sec, teamIdx, description, scoring) {
    var row = {
      event_id: game.nextId++,
      game_clock: clockText(sec),
      team_id: game.teams[teamIdx].id,
      description: description,
      score: game.score[0] + '-' + game.score[1],
      is_scoring_play: !!scoring
    };
    game.rows.push(row);
    return row;
  }

  /* --- one possession ---------------------------------------------------------- */
  /**
   * Runs one blueprint for team `off` starting at game clock `start`.
   * opts:
   *   play  — blueprint key (random if omitted)
   *   force — 'make' | 'miss' | 'steal' | 'offensiveFoul' (for demos and tests)
   * -> { rows, result: 'made' | 'missed' | 'turnover' | 'offensive-foul', clock (seconds left) }
   */
  function runPossession(game, off, start, opts) {
    opts = opts || {};
    var rng = game.rng, def = 1 - off;
    var key = opts.play || pick(rng, Object.keys(BLUEPRINTS));
    var bp = BLUEPRINTS[key];
    if (!bp) throw new Error('Unknown play: ' + key);
    var offense = game.teams[off].lineup, defense = game.teams[def].lineup;
    var who = function (role) {
      if (role.indexOf('def:') === 0) return defense[ROLE_POS[role.slice(4)]];
      return offense[ROLE_POS[role]];
    };
    var first = game.rows.length;

    // Plan the timing first, so the shot always comes before the shot clock
    // (or the game clock) runs out: a long draw gets compressed.
    var clock = typeof start === 'string' ? parseClock(start) : start;
    var times = bp.steps.map(function (s) { return between(rng, s.time); });
    var budget = Math.min(CONFIG.shotClock - 1, clock), total = times.reduce(function (a, b) { return a + b; }, 0);
    if (total > budget) {
      var k = budget / total;
      times = times.map(function (t) { return Math.floor(t * k); });
    }

    var lastPasser = null, result = null;
    for (var i = 0; i < bp.steps.length && !result; i++) {
      var step = bp.steps[i], actor = who(step.actor), target = step.target ? who(step.target) : null;
      clock = Math.max(0, clock - times[i]);
      var vars = { actor: shortName(actor), target: target ? shortName(target) : '' };

      if (step.action === 'screen') {
        var foulOdds = CONFIG.illegalScreen * edge(actor.screen, 50);
        if (opts.force === 'offensiveFoul' || (!opts.force && rng() < foulOdds)) {
          var s = stat(game, actor); s.pf++;
          game.teamFouls[off]++;
          emit(game, clock, off, shortName(actor) + ' offensive foul (' + s.pf + ' PF, team fouls ' + game.teamFouls[off] + ').');
          result = 'offensive-foul';
          break;
        }
        emit(game, clock, off, fill(pick(rng, step.text), vars));
        continue;
      }

      if (step.action === 'pass' || step.action === 'lob') {
        var defender = defense[ROLE_POS[step.target]] || who('def:' + step.target);
        var odds = (step.action === 'lob' ? CONFIG.stealOnLob : CONFIG.stealOnPass) * edge(actor.pass, defender.steal);
        if (opts.force === 'steal' || (!opts.force && rng() < odds)) {
          var a = stat(game, actor); a.to++;
          var d = stat(game, defender); d.stl++;
          emit(game, clock, off, shortName(actor) + ' bad pass turnover (' + a.to + ' TO).');
          emit(game, clock, def, shortName(defender) + ' steal (' + d.stl + ' STL).');
          result = 'turnover';
          break;
        }
        emit(game, clock, off, fill(pick(rng, step.text), vars));
        lastPasser = actor;
        continue;
      }

      if (step.action === 'shot') {
        var type = pick(rng, step.shots), prof = SHOTS[type];
        var dist = between(rng, prof.dist);
        var pct = prof.pct * (actor.shoot != null ? 0.8 + actor.shoot / 250 : 1);
        var made = opts.force === 'make' ? true : opts.force === 'miss' ? false : rng() < pct;
        if (made) {
          var sh = stat(game, actor); sh.pts += prof.pts;
          game.score[off] += prof.pts;
          var text = shortName(actor) + ' makes ' + dist + '-foot ' + type + ' (' + sh.pts + ' PTS)';
          if (lastPasser && lastPasser !== actor) {
            var ps = stat(game, lastPasser); ps.ast++;
            text += ' — assist ' + shortName(lastPasser) + ' (' + ps.ast + ' AST)';
          }
          emit(game, clock, off, text + '.', true);
          result = 'made';
        } else {
          emit(game, clock, off, shortName(actor) + ' misses ' + dist + '-foot ' + type + '.');
          result = 'missed';
        }
        break;
      }

      // advance / cut: narration only
      emit(game, clock, off, fill(pick(rng, step.text), vars));
    }

    return { play: bp.name, rows: game.rows.slice(first), result: result, clock: clock };
  }

  return {
    CONFIG: CONFIG, SHOTS: SHOTS, BLUEPRINTS: BLUEPRINTS, ROLE_POS: ROLE_POS,
    createGame: createGame, runPossession: runPossession, emit: emit,
    clockText: clockText, parseClock: parseClock, mulberry32: mulberry32
  };
});
