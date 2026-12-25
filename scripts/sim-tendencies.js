/* ==========================================================================
   HOOPS DYNASTY — Simulation Tendencies (model: no DOM, no save writes)
   League-wide environment settings behind Settings › Tendencies. Each one
   scales a probability the game engine (scripts/game-engine.js) already
   computes, at one place in the possession, so 1.00 (and pace 100) is the
   calibrated engine exactly. Nothing here touches a player's ratings or
   tendencies: they stay the base of every decision, the league setting is an
   environmental modifier on top.

   Rules (flat keys in save.league.rules, HDDynasty.DEFAULT_RULES; RULE_TIMING
   'anytime': the next game's pregame snapshot takes them, so a game in
   progress or finished never changes):
     tendPace       60..140 (100)  possessions per 48 minutes, as a scale of the
                                   engine's own (100 ≈ 101.5 by FGA + 0.44 FTA − ORB +
                                   TOV); half-court possessions run shorter / longer,
                                   transition a little; the game clock and shot clock
                                   never change, so below ~65 the shot clock is the floor
     multipliers 0.00..2.00 (1.00), two decimals:
     tendThree      three-point share of the play calls (share × m, the twos fill the rest)
     tendThreeAcc   make chance of a three (final probability × m)
     tendTwoAcc     make chance of a two (every two-point look, after its difficulty)
     tendFtAcc      free-throw make chance (never how many are awarded)
     tendBlock      block chance of each shot (blocks only happen on real shots)
     tendSteal      share of turnovers that are steals (total turnovers unchanged; only
                    live-ball turnovers can be steals, so it tops out — see below)
     tendTurnover   every turnover-producing chance: the pre-shot turnover roll,
                    deflections, shot-clock and lane violations
     tendOrb        offensive rebound chance of each miss (the rest are defensive)
     tendFoul       personal fouls: shooting, non-shooting and offensive (technical,
                    flagrant and late-game intentional fouls keep their own logic)
     tendAssist     ball movement: how often a player passes the ball on and how
                    often the pass creates the look (an assist is still only a pass
                    that led to a made basket)
     tendMid        midrange share of the two-point play calls
     tendInside     rim and post share of the two-point play calls
     tendDunk       chance a player who can dunk (dunk 60+, vertical 50+) dunks a rim look
     tendFastBreak  chance a live rebound or steal is pushed in transition
     tendIso        isolation: creators keep the ball (fewer passes on), the play goes to
                    them more, more pull-ups and stepbacks — no efficiency boost

   Turnovers and steals: tendTurnover scales how often a turnover happens
   (deflections included: each is an attempt at one); tendSteal then decides
   how many of those turnovers the defense takes cleanly. Below 1 a steal can
   become a dead ball (the ball knocked out of bounds off the offense), above
   1 a live turnover that would have gone out of bounds is picked off. The
   total is never counted twice, and dead-ball violations (traveling, three
   seconds…) are never steals, so steals stay a subset of turnovers.

   PRESETS / PRESET_IDS: the built-in simulation presets (era-inspired, below); presetOf(rules, custom)
   names the one the settings match ('custom' otherwise). Saved custom presets are HDPresets category
   'tendencies' (scripts/presets.js, stored by HDPresetStore apart from saves).

   engineConfig(rules) -> null (all neutral) | { pace, t3, a3, a2, ft, blk, stl, tov, orb,
     foul, ast, mid, ins, dnk, fb, iso } (only the non-neutral ones), stored in the
   game's snapshot (tz) so a finished game replays with the settings it was played under.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDSimTendencies = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // [rule key, engine key, group]
  var ROWS = [
    ['tendPace', 'pace', 'pace'],
    ['tendThree', 't3', 'shooting'], ['tendThreeAcc', 'a3', 'shooting'], ['tendTwoAcc', 'a2', 'shooting'], ['tendFtAcc', 'ft', 'shooting'],
    ['tendBlock', 'blk', 'defense'], ['tendSteal', 'stl', 'defense'], ['tendFoul', 'foul', 'defense'],
    ['tendTurnover', 'tov', 'possession'], ['tendOrb', 'orb', 'possession'], ['tendAssist', 'ast', 'possession'],
    ['tendMid', 'mid', 'advanced'], ['tendInside', 'ins', 'advanced'], ['tendDunk', 'dnk', 'advanced'], ['tendFastBreak', 'fb', 'advanced'], ['tendIso', 'iso', 'advanced']
  ];
  var KEYS = ROWS.map(function (r) { return r[0]; });
  var ENGINE = {}; ROWS.forEach(function (r) { ENGINE[r[0]] = r[1]; });
  var GROUP = {}; ROWS.forEach(function (r) { GROUP[r[0]] = r[2]; });
  var DEFAULTS = {}; KEYS.forEach(function (k) { DEFAULTS[k] = k === 'tendPace' ? 100 : 1; });
  var LIMITS = {}; KEYS.forEach(function (k) { LIMITS[k] = k === 'tendPace' ? [60, 140, 1] : [0, 2, 0.01]; });
  var LABELS = {
    tendPace: 'Pace', tendThree: 'Three-Point Tendency', tendThreeAcc: 'Three-Point Accuracy', tendTwoAcc: 'Two-Point Accuracy',
    tendFtAcc: 'Free-Throw Accuracy', tendBlock: 'Block Tendency', tendSteal: 'Steal Tendency', tendTurnover: 'Turnover Tendency',
    tendOrb: 'Offensive Rebound Tendency', tendFoul: 'Foul Rate', tendAssist: 'Assist Tendency', tendMid: 'Midrange Tendency',
    tendInside: 'Inside Shot Tendency', tendDunk: 'Dunk Tendency', tendFastBreak: 'Fast Break Tendency', tendIso: 'Isolation Tendency'
  };
  var HELP = {
    tendPace: 'Possessions per team per 48 minutes (scaled to your game length). Teams still differ by coach and roster.',
    tendThree: 'How often teams call for a three, against twos. Shooters still take most of them.',
    tendThreeAcc: 'Multiplies every three-point make chance, after rating, defense, fatigue and shot difficulty.',
    tendTwoAcc: 'Multiplies every two-point make chance: layups, dunks, floaters, post shots, jumpers.',
    tendFtAcc: 'Multiplies every free-throw make chance. How many free throws are awarded doesn’t change.',
    tendBlock: 'How often a shot is blocked. Rim protectors still get most of them.',
    tendSteal: 'How many turnovers are clean steals. The number of turnovers doesn’t change.',
    tendTurnover: 'How often possessions end in a turnover: bad passes, lost balls, deflections, violations.',
    tendOrb: 'How often the offense gets its own miss back. Every other miss is a defensive rebound.',
    tendFoul: 'How often personal fouls are called (shooting, non-shooting, offensive). Technicals and flagrants unchanged.',
    tendAssist: 'How much teams move the ball: more passes on and more baskets set up by a pass.',
    tendMid: 'How often teams call for midrange jumpers among their two-point plays.',
    tendInside: 'How often teams attack the rim and the post among their two-point plays.',
    tendDunk: 'How often players who can dunk finish with a dunk. Nobody else learns to dunk.',
    tendFastBreak: 'How often a defensive rebound or a steal is pushed in transition.',
    tendIso: 'How often creators go one-on-one: fewer passes, more pull-ups and stepbacks. Not more efficient.'
  };
  // what 0 means (multipliers)
  var ZERO = {
    tendThree: 'no three-point attempts', tendThreeAcc: 'no three ever goes in', tendTwoAcc: 'no two-point shot ever goes in',
    tendFtAcc: 'no free throw ever goes in', tendBlock: 'no blocked shots', tendSteal: 'no steals (every turnover is a dead ball)',
    tendTurnover: 'no turnovers except offensive fouls', tendOrb: 'no offensive rebounds', tendFoul: 'no personal fouls (and so no free throws, except technicals and late-game intentional fouls)',
    tendAssist: 'no ball movement: shots come off the dribble, assists become rare', tendMid: 'no midrange play calls', tendInside: 'no rim or post play calls',
    tendDunk: 'no dunks', tendFastBreak: 'no fast breaks', tendIso: 'as little isolation as the engine allows'
  };

  /* Simulation presets (Settings › Tendencies › Simulation Preset). Era-inspired, not calibrated to real
     league statistics: each moves the environment the way that era is generally remembered (pace, shot
     mix, efficiency, defensive events), measured against the engine in tools/validate-tendencies.js.
     A preset sets every tendency and nothing else (no cap, playoffs, personnel or league structure). */
  var PRESET_LIST = [
    ['default', 'Hoops Dynasty Default', 'The calibrated engine: today’s game, every setting neutral.', {}],
    ['1980s', '1980s-Inspired Basketball', 'Fast, physical and close to the rim: few threes, lots of transition, midrange and post play, more turnovers, offensive rebounds and fouls.',
      { tendPace: 99, tendThree: 0.15, tendThreeAcc: 0.85, tendMid: 1.6, tendInside: 1.2, tendFastBreak: 1.4, tendTurnover: 1.25, tendOrb: 1.3, tendFoul: 1.2, tendIso: 0.85, tendDunk: 0.9 }],
    ['1990s', '1990s-Inspired Basketball', 'Slower and grinding: threes are a specialty, offense runs through the midrange and the post, physical defense.',
      { tendPace: 91, tendThree: 0.45, tendThreeAcc: 0.97, tendTwoAcc: 0.97, tendMid: 1.5, tendInside: 1.1, tendFastBreak: 0.85, tendTurnover: 1.15, tendOrb: 1.2, tendFoul: 1.15, tendIso: 1.25, tendAssist: 1.12, tendBlock: 1.1 }],
    ['2000s', '2000s-Inspired Basketball', 'Slow and star-driven: isolation and midrange jumpers, a few more threes than the 1990s, lower efficiency.',
      { tendPace: 90, tendThree: 0.5, tendThreeAcc: 0.97, tendTwoAcc: 0.95, tendMid: 1.5, tendIso: 1.4, tendFastBreak: 0.85, tendTurnover: 1.05, tendOrb: 1.1, tendFoul: 1.15, tendAssist: 1.08 }],
    ['2010s', '2010s-Inspired Basketball', 'The pace picks up and the three takes over, the midrange starts to fade, ball movement returns.',
      { tendPace: 95, tendThree: 0.7, tendThreeAcc: 0.98, tendTwoAcc: 0.97, tendMid: 1.15, tendIso: 1.1 }],
    ['modern', 'Modern Basketball', 'Spacing and efficiency: more threes, fewer midrange jumpers, the ball moves, finishes at the rim.',
      { tendThree: 1.12, tendMid: 0.7, tendInside: 1.05, tendAssist: 1.05, tendTwoAcc: 1.01 }],
    ['offense', 'High-Powered Offense', 'Fast, efficient and wide open: better shooting, fewer blocks, steals and turnovers, plenty of fast breaks.',
      { tendPace: 112, tendThree: 1.2, tendThreeAcc: 1.08, tendTwoAcc: 1.06, tendFtAcc: 1.03, tendBlock: 0.8, tendSteal: 0.85, tendTurnover: 0.85, tendAssist: 1.15, tendFastBreak: 1.4, tendDunk: 1.2 }],
    ['defense', 'Defensive Basketball', 'Slow and hard-fought: tougher shooting, more blocks, steals and turnovers, few easy baskets.',
      { tendPace: 88, tendThreeAcc: 0.92, tendTwoAcc: 0.92, tendBlock: 1.3, tendSteal: 1.25, tendTurnover: 1.2, tendFoul: 1.1, tendFastBreak: 0.8, tendAssist: 0.95, tendOrb: 1.05 }]
  ];
  var PRESETS = {}; PRESET_LIST.forEach(function (p) { PRESETS[p[0]] = { id: p[0], name: p[1], description: p[2], values: Object.assign({}, DEFAULTS, p[3]) }; });
  var PRESET_IDS = PRESET_LIST.map(function (p) { return p[0]; });

  /** Every tendency of a configuration (other rules ignored). */
  function pick(rules) { var r = normalize(rules), o = {}; KEYS.forEach(function (k) { o[k] = r[k]; }); return o; }
  function same(a, b) { var x = normalize(a), y = normalize(b); return KEYS.every(function (k) { return x[k] === y[k]; }); }
  /** The built-in preset these settings match, or 'custom'. custom: [{ id, values }] saved presets checked too. */
  function presetOf(rules, custom) {
    for (var i = 0; i < PRESET_IDS.length; i++) if (same(rules, PRESETS[PRESET_IDS[i]].values)) return PRESET_IDS[i];
    var c = (custom || []).filter(function (p) { return same(rules, p.values); })[0];
    return c ? c.id : 'custom';
  }

  function num(v) { return typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; }
  function round(k, v) { var s = LIMITS[k][2]; return Math.round(v / s) * s; }

  /** Rules with every tendency a valid number (missing or bad → default). */
  function normalize(rules) {
    var o = {};
    KEYS.forEach(function (k) {
      var v = num(rules ? rules[k] : undefined);
      o[k] = isFinite(v) && v >= LIMITS[k][0] && v <= LIMITS[k][1] ? Number(round(k, v).toFixed(2)) : DEFAULTS[k];
    });
    return o;
  }

  /** -> [{ key, message }] for values that can't be used (negative, non-numbers, out of range). */
  function validate(rules) {
    var errs = [];
    KEYS.forEach(function (k) {
      if (!rules || rules[k] === undefined) return;
      var v = num(rules[k]), L = LIMITS[k];
      if (!isFinite(v)) errs.push({ key: k, message: LABELS[k] + ' must be a number.' });
      else if (v < 0) errs.push({ key: k, message: LABELS[k] + ' can’t be negative.' });
      else if (v < L[0] || v > L[1]) errs.push({ key: k, message: LABELS[k] + ' must be between ' + fmt(k, L[0]) + ' and ' + fmt(k, L[1]) + '.' });
    });
    return errs;
  }

  /** -> [string] warnings for valid but unrealistic settings (never blocks saving). */
  function warnings(rules) {
    var r = normalize(rules), w = [];
    KEYS.forEach(function (k) {
      if (k === 'tendPace') { if (r[k] <= 70) w.push('Pace ' + r[k] + ': below about 65 the 24-second shot clock is the limit, so nearly every possession goes deep into the clock.'); else if (r[k] >= 130) w.push('Pace ' + r[k] + ' is far faster than any real league.'); return; }
      if (r[k] === 0) w.push(LABELS[k] + ' 0: ' + ZERO[k] + '.');
      else if (r[k] >= 1.75 || r[k] <= 0.25) w.push(LABELS[k] + ' ' + fmt(k, r[k]) + ' is an extreme setting.');
    });
    if (r.tendThreeAcc >= 1.4 && r.tendThree >= 1.4) w.push('More threes and much better three-point shooting together will produce very high scoring.');
    if (r.tendTwoAcc <= 0.6 && r.tendThreeAcc <= 0.6) w.push('Very poor shooting everywhere will produce very low scoring.');
    if (r.tendSteal > 1.5 && r.tendTurnover < 1) w.push('Steals are a share of turnovers: with fewer turnovers, a high Steal Tendency can’t add many steals.');
    if (r.tendFoul === 0 && r.tendFtAcc !== 1) w.push('With no fouls there are almost no free throws, so Free-Throw Accuracy has little effect.');
    return w;
  }

  function fmt(k, v) { return k === 'tendPace' ? String(Math.round(v)) : Number(v).toFixed(2); }
  function valueLabel(k, v) { return fmt(k, num(v)); }
  function isDefault(rules) { var r = normalize(rules); return KEYS.every(function (k) { return r[k] === DEFAULTS[k]; }); }

  /** The engine's settings for a game: null when everything is neutral (the snapshot then stays as before). */
  function engineConfig(rules) {
    var r = normalize(rules), o = null;
    KEYS.forEach(function (k) { if (r[k] !== DEFAULTS[k]) { o = o || {}; o[ENGINE[k]] = r[k]; } });
    return o;
  }

  return {
    KEYS: KEYS, ROWS: ROWS, ENGINE: ENGINE, GROUP: GROUP, DEFAULTS: DEFAULTS, LIMITS: LIMITS, LABELS: LABELS, HELP: HELP, ZERO: ZERO,
    PRESETS: PRESETS, PRESET_IDS: PRESET_IDS, pick: pick, same: same, presetOf: presetOf,
    normalize: normalize, validate: validate, warnings: warnings, valueLabel: valueLabel, isDefault: isDefault, engineConfig: engineConfig, fmt: fmt
  };
});
