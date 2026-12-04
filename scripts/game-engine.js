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
       pts, a away score, h home score, v / v2 cumulative stats, k kind,
       q shot quality wo/o/lc/hc (v4), lc late shot clock (v4) }
   Version 4 adds possession-development events (no stats attached):
     offense (tm = offense, p1 actor, p2 receiver / player screened for):
       adv up|push|press|slow · inbound made|dead|side|timeout|start · pass <type> ·
       drive · screen ball|down|away|flare · pnr · roll · pop · cut · post up|seal|backdown ·
       move <dribble move> · iso · reset
     defense (tm = defense, p1 defender, p2 offensive player):
       help drive|hedge|drop · double · switch · closeout hard|wo|o|lc|hc · pressure · deflect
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
    (function () { var E; return function () { return E || (E = node ? require('./energy.js') : root.HDEnergy); }; })()
  );
  if (node) module.exports = api;
  else root.HDEngine = api;
})(typeof self !== 'undefined' ? self : this, function (Tend, Coaches, Roster, Sched, Rotations, Energy) {
  'use strict';

  // 2: two-stage possession pipeline (coach's system → player tendencies).
  // Games saved by version 1 keep replaying through the version-1 path.
  // 3: persistent energy (fatigue as temporary effective attributes, workload drain,
  //    partial bench recovery) and a small morale effect. Versions 1–2 replay unchanged.
  // 4: possession development — the ball moves between real on-court players (bring-up,
  //    passes, screens, drives, cuts, post-ups, defensive reactions) on the clock, the
  //    shooter is always the player holding the ball, assists follow the pass that set
  //    up the shot, and every shot carries a quality (wide open … heavily contested).
  //    Versions 1–3 replay unchanged.
  var VERSION = 4;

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
      bench: 0.012, quarterBreak: 2, halftime: 6, timeout: 1, moraleShot: 0.006 }, talent: 0.5, leadEase: 0.003, fatigueDrain: 0.022, benchRecover: 0.05, foulRate: 1
  };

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

  /* --- Possession development (version 4) ---------------------------------------
     The two-stage pipeline above still decides WHO shoots and WHAT look the
     offense gets (so league-wide shot mix, usage and pace stay calibrated). Version
     4 then plays the possession out as a chain of actions with real players:
     entry (inbound / outlet / bring-up), ball movement, the reset passes the
     pipeline asked for, and the action that creates the shot — every action
     costs time from the same possession budget (no double counting). Times in
     seconds; risks and quality weights are placeholders tuned with
     tools/validate-possessions.js. */
  var FLOW = {
    time: { inbound: [0.4, 1.2], outlet: [0.6, 1.4], bringUp: [3, 7], push: [1.5, 3], pass: [1, 3], probe: [1, 3], move: [1, 3],
      drive: [1, 4], pnr: [2, 5], screen: [0.6, 1.6], roll: [0.4, 1.2], cut: [1, 2.5], post: [2, 4], backdown: [1.5, 3.5], reset: [2, 5],
      catchShoot: [0.5, 2], finish: [0.3, 1.2], react: [0, 0.4], relocate: [0.6, 1.6] },
    fillBelow: 0.72,        // add ball movement while the actions fill less than this share of the possession budget
    maxPasses: 8,           // no endless passing
    deflect: 0.035,         // per pass (× its risk): a defender gets a hand on it but the offense keeps it
    // pass difficulty by type (risk × the passer's passing / IQ / riskiness × the lane defender's hands and gambling)
    diff: { standard: 0.7, swing: 0.5, entry: 1.2, outlet: 0.6, skip: 1.6, kickout: 1.0, dump: 1.3, pnr: 1.3, bounce: 1.1, handoff: 0.4,
      lob: 1.8, ahead: 1.5, extra: 0.6, cross: 1.6, back: 0.5, inbound: 0.5, pop: 1.0 },
    riskNorm: 2.45, riskWeight: 0.45, tovScale: 1.0, paceScale: 0.99,    // turnover chance × (1 − w + w × chain risk / norm)
    // shot quality from the advantage the possession created
    quality: { wo: 1.25, o: 0.35, lc: -0.75 },          // advantage thresholds (else heavily contested)
    make: { wo: 0.07, o: 0.025, lc: -0.025, hc: -0.07 }, rimScale: 0.5, offset: 0.006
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

  /* --- setup ---------------------------------------------------------------------- */

  function shortName(p) { return (p.firstName ? p.firstName.charAt(0) + '. ' : '') + p.lastName; }

  function teamSide(save, teamId, home) {
    var t = save.teams.filter(function (x) { return x.id === teamId; })[0];
    var players = save.players.filter(function (p) { return p.teamId === teamId; });
    var lu = (save.lineups || {})[teamId] || {};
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
    var targets = raw.map(function (m) { return m * 240 / rawSum; });
    // A saved rotation (Rotations tab) replaces the coach's default: its minutes,
    // units, foul-trouble and garbage-time settings travel in the game snapshot
    var R = Rotations() ? Rotations().forEngine(save, teamId) : null, rot = null;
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
        return base;
      })(),
      players: order.map(function (p, i) {
        return {
          id: p.id, name: (p.firstName + ' ' + p.lastName), short: shortName(p), pos: p.position, ovr: p.overall,
          a: p.attributes, ten: p.tendencies || (Tend() ? Tend().generate(p, 'engine') : {}), m: p.mental || {}, tr: p.traits || {},
          starter: i < 5, target: (targets[i] || 0) * 60,
          cond: [p.condition && typeof p.condition.energy === 'number' ? p.condition.energy : 100, p.condition && typeof p.condition.morale === 'number' ? p.condition.morale : 60, p.age || 26]
        };
      })
    };
  }

  function emptyStats() { return { sec: 0, pts: 0, fg: 0, fga: 0, tp: 0, tpa: 0, ft: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, pm: 0 }; }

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

  function snapshot(save, game, opts) {
    opts = opts || {};
    var rules = save.league.rules || {};
    var qMin = Number(rules.quarterMinutes) || 12;
    return {
      v: VERSION, gameId: game.id, seasonYear: game.seasonYear, phase: game.phase, date: game.date,
      rng: hashSeed('game:' + save.id + ':' + game.id + ':' + (opts.seedSalt || '')),
      rules: { periods: 4, periodSec: qMin * 60, otSec: 300, shotClock: Number(rules.shotClock) || 24, orbReset: 14, foulLimit: Number(rules.foulLimit) || 6, bonus: 5 },
      teams: [teamSide(save, game.awayId, false), teamSide(save, game.homeId, true)].map(function (t) {
        // second night of a back-to-back (no rest): the team starts a little tired
        var cx = Sched() && Sched().context && game.phase !== 'play-in' ? Sched().context(save, game, t.id) : null;
        return { id: t.id, abbr: t.abbr, name: t.name, logo: t.logo, color: t.color, home: t.home, coach: t.coach, rot: t.rot || undefined,
          tired: cx && cx.backToBack === 'second' ? 1 : 0,
          players: t.players.map(function (p) {
            return [p.id, p.name, p.short, p.pos, p.ovr, p.starter ? 1 : 0, Math.round(p.target), vals(p.a, ATTR_KEYS), vals(p.ten, TEN_KEYS), vals(p.m, MENT_KEYS), p.cond];
          }) };
      })
    };
  }

  function packPlayer(p) {
    return [p.id, p.name, p.short, p.pos, p.ovr, p.starter ? 1 : 0, Math.round(p.target), vals(p.a, ATTR_KEYS), vals(p.ten, TEN_KEYS), vals(p.m, MENT_KEYS), p.cond];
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
      rules: { periods: 4, periodSec: qMin * 60, otSec: Number(R.otSeconds) || 300, shotClock: Number(R.shotClock) || 24, orbReset: 14, foulLimit: Number(R.foulLimit) || 6, bonus: 5, foulRate: Number(R.foulRate) || 1 },
      teams: spec.teams.map(function (t) {
        return { id: t.id, abbr: t.abbr, name: t.name, logo: t.logo, color: t.color, home: false, coach: t.coach || { pace: 98, off: 1, def: 1, tov: 1 }, tired: 0,
          players: t.players.map(function (p, i) {
            return packPlayer({ id: p.id, name: p.firstName + ' ' + p.lastName, short: shortName(p), pos: p.position, ovr: p.overall,
              a: p.attributes, ten: p.tendencies || (Tend() ? Tend().generate(p, 'engine') : {}), m: p.mental || {}, starter: i < 5, target: (t.minutes[i] || 0) * 60,
              cond: [p.condition && typeof p.condition.energy === 'number' ? p.condition.energy : 100, p.condition && typeof p.condition.morale === 'number' ? p.condition.morale : 60, p.age || 26] });
          }) };
      })
    };
  }

  /** Fresh pregame state from a snapshot (identical every time). */
  function restore(snap) {
    var teams = snap.teams.map(function (t) {
      return { id: t.id, abbr: t.abbr, name: t.name, logo: t.logo, color: t.color, home: t.home, coach: t.coach, tired: t.tired || 0, rot: t.rot || null,
        players: t.players.map(function (r) {
          var o = { id: r[0], name: r[1], short: r[2], pos: r[3], ovr: r[4], starter: !!r[5], target: r[6], a: obj(r[7], ATTR_KEYS), ten: obj(r[8], TEN_KEYS), m: obj(r[9], MENT_KEYS) };
          if (snap.v >= 3) { var c = r[10] || [100, 60, 26]; o.e0 = c[0]; o.mo = c[1]; o.age = c[2]; }
          return o;
        }) };
    });
    if (snap.v >= 3) teams.forEach(function (t, ti) { t.players.forEach(function (p, pi) { p.ti = ti; p.pi = pi; }); });
    var R = snap.rules;
    return {
      v: snap.v, gameId: snap.gameId, seasonYear: snap.seasonYear, phase: snap.phase, date: snap.date, rng: snap.rng,
      rules: { periods: R.periods, periodSec: R.periodSec, otSec: R.otSec, shotClock: R.shotClock, orbReset: R.orbReset, foulLimit: R.foulLimit, bonus: R.bonus, foulRate: R.foulRate || 1 },
      teams: teams,
      period: 0, clock: 0, shotClock: R.shotClock, poss: 0, arrow: 0, possId: 0, status: 'pregame', done: false,
      score: [0, 0], periodScores: [[], []], teamFouls: [0, 0], timeouts: [7, 7], lastTimeoutRun: [0, 0],
      on: [[0, 1, 2, 3, 4], [0, 1, 2, 3, 4]],
      energy: teams.map(function (t) { return t.players.map(function (p) { return snap.v >= 3 && typeof p.e0 === 'number' ? p.e0 : 100; }); }),
      resid: snap.v >= 3 ? teams.map(function (t) { return t.players.map(function () { return 0; }); }) : undefined,
      stats: teams.map(function (t) { return t.players.map(emptyStats); }),
      played: teams.map(function (t) { return t.players.map(function (p, i) { return i < 5; }); }),
      out: teams.map(function (t) { return t.players.map(function () { return false; }); }),
      stint: teams.map(function (t) { return t.players.map(function () { return 0; }); }),
      extra: { paint: [0, 0], fastBreak: [0, 0], second: [0, 0], bench: [0, 0], offTO: [0, 0], largest: [0, 0], leadChanges: 0, ties: 0, teamReb: [0, 0], lastLeader: null },
      ctx: { transition: false, second: false, offTO: false, run: [0, 0] },
      events: [], seq: 0,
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
  function substitutions(st, t, reason) {
    var team = st.teams[t];
    var frac = elapsedFrac(st);
    var margin = Math.abs(st.score[0] - st.score[1]);
    var g = team.rot ? team.rot.garbage : null;      // Rotations: the user's blowout trigger
    var sit = { garbage: g ? !!g.on && st.period >= st.rules.periods && st.clock < g.sec && margin >= g.margin : st.period >= st.rules.periods && st.clock < 360 && margin >= 18,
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
      emit(st, { t: 'sub', tm: t, p1: key(t, best.i), p2: key(t, cur), k: reason || '' });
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
      var dunk = canDunk && chance(st, clamp((attr(sh, 'dunk') - 50) / 60 + ten(sh, 'flashyDunk') / 250, 0.05, 0.85));
      if (ctx.putback) return dunk ? 'putback dunk' : chance(st, 0.3) ? 'tip shot' : 'putback layup';
      if (ctx.transition) return dunk ? 'fast-break dunk' : 'fast-break layup';
      if (ctx.alley && canDunk) return chance(st, 0.75) ? 'alley-oop dunk' : 'alley-oop layup';
      if (ctx.alley && ctx.v4) return 'alley-oop layup';
      if (ctx.v4 && (ctx.shape === 'cut' || ctx.shape === 'roll') && !dunk) return chance(st, 0.6) ? 'layup' : chance(st, 0.5) ? 'reverse layup' : 'finger roll layup';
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
    if (ctx.v4 && ctx.shape && (z === 'mid' || z === 'long' || z === 'three')) return jumperType(st, sh, z, ctx);
    if (z === 'mid' || z === 'long') {
      var pull = 1 - ten(sh, 'catchShoot') / 100;
      var r2 = rand(st);
      if (ctx.lateClock && chance(st, 0.4)) return chance(st, 0.5) ? 'fadeaway jumper' : 'contested jump shot';
      if (r2 < pull * 0.55) return 'pull-up jump shot';
      if (r2 < pull * 0.55 + 0.12 && ten(sh, 'iso') > 45) return z === 'long' ? 'stepback jumper' : 'fadeaway jumper';
      if (r2 < 0.7) return z === 'mid' && sh.pos === 'C' ? 'turnaround jump shot' : chance(st, 0.5) ? 'catch-and-shoot jumper' : 'jump shot';
      if (r2 < 0.82) return 'off-screen jumper';
      return z === 'mid' ? 'running jumper' : 'jump shot';
    }
    if (z === 'corner3') return 'corner three-pointer';
    if (z === 'deep3') return 'deep three-pointer';
    var r3 = rand(st);
    if (ctx.lateClock && chance(st, 0.3)) return 'contested three-pointer';
    if (r3 < ten(sh, 'catchShoot') / 140) return 'catch-and-shoot three-pointer';
    if (r3 < 0.68) return 'three-point jump shot';
    if (ten(sh, 'iso') > 50 && r3 < 0.85) return 'stepback three-pointer';
    return 'pull-up three-pointer';
  }

  // version 4: the jumper matches how the shooter got the ball (caught it vs. created it)
  function jumperType(st, sh, z, ctx) {
    var catchIt = ctx.shape === 'catch' || ctx.shape === 'trans', r = rand(st);
    if (z === 'three') {
      if (catchIt) return ctx.q === 'hc' && chance(st, 0.4) ? 'contested three-pointer' : r < 0.55 ? 'catch-and-shoot three-pointer' : 'three-point jump shot';
      if (ctx.lateClock && chance(st, 0.3)) return 'contested three-pointer';
      if (ctx.shape === 'drive') return r < 0.6 ? 'pull-up three-pointer' : 'three-point jump shot';
      return ten(sh, 'iso') > 50 && r < 0.4 ? 'stepback three-pointer' : r < 0.75 ? 'pull-up three-pointer' : 'three-point jump shot';
    }
    if (catchIt) return ctx.offScreen && r < 0.6 ? 'off-screen jumper' : r < 0.6 ? 'catch-and-shoot jumper' : 'jump shot';
    if (ctx.shape === 'post') return r < 0.6 ? 'turnaround jump shot' : 'fadeaway jumper';
    if (ctx.lateClock && chance(st, 0.4)) return chance(st, 0.5) ? 'fadeaway jumper' : 'contested jump shot';
    if (ctx.shape === 'drive') return r < 0.65 ? 'pull-up jump shot' : z === 'mid' ? 'running jumper' : 'jump shot';
    if (ten(sh, 'iso') > 45 && r < 0.25) return z === 'long' ? 'stepback jumper' : 'fadeaway jumper';
    return r < 0.7 ? 'pull-up jump shot' : z === 'mid' && sh.pos === 'C' ? 'turnaround jump shot' : 'jump shot';
  }

  function makeChance(st, t, sh, shIdx, loc, type, ctx) {
    var z = loc.zone, base = P.make[z];
    var skill;
    if (z === 'rim') skill = /dunk/.test(type) ? (attr(sh, 'dunk') * 0.6 + attr(sh, 'strength') * 0.2 + attr(sh, 'vertical') * 0.2) : (attr(sh, 'layups') * 0.75 + attr(sh, 'agility') * 0.25);
    else if (z === 'close') skill = /hook|post/.test(type) ? attr(sh, 'lowPost') : /floater/.test(type) ? (attr(sh, 'layups') + attr(sh, 'midRange')) / 2 : attr(sh, 'midRange');
    else if (z === 'mid' || z === 'long') skill = attr(sh, 'midRange');
    else if (z === 'heave') skill = 50;
    else skill = attr(sh, 'threePoint');
    var p = base + (skill - 62) * (z === 'rim' ? 0.0022 : z === 'heave' ? 0 : 0.0026);
    // defense: the matching defender and the whole unit
    var d = 1 - t, defIdx = st.on[d][st.on[t].indexOf(shIdx)];
    var dp = plr(st, d, defIdx);
    var perim = z === 'rim' || z === 'close' ? attr(dp, 'interiorDefense') : attr(dp, 'perimeterDefense');
    p -= (perim - 60) * 0.0011 + (ment(dp, 'defConsistency') - 50) * 0.0004;
    p *= st.teams[t].coach.off / st.teams[d].coach.def;
    p *= fatigue(st, t, shIdx) / fatigue(st, d, defIdx);
    if (ctx.transition) p += 0.04;
    if (ctx.lateClock) p -= 0.04;
    if (/stepback|fadeaway|contested|running/.test(type)) p -= 0.03;
    if (/catch-and-shoot|off-screen/.test(type)) p += 0.02;
    if (/dunk/.test(type)) p += 0.14;
    if (ctx.penalty) p -= ctx.penalty;                 // forced against the system / attacking for contact
    if (/alley/.test(type)) p -= 0.04;
    if (st.teams[t].home) p += P.homeEdge;
    if (st.teams[t].tired && st.v < 3) p -= P.b2bShot;  // v1–2: back-to-back penalty (v3: the players' actual energy instead)
    if (st.v >= 3 && typeof sh.mo === 'number') p += clamp((sh.mo - 60) / 40, -1.5, 1) * P.v3.moraleShot;   // morale: confidence, a small edge
    // game state: a comfortable lead eases off, a deficit sharpens focus
    p -= clamp(st.score[t] - st.score[d], -18, 18) * P.leadEase;
    if (clutchTime(st)) p += (ment(sh, 'clutch') - 55) * 0.0012;
    p += (ment(sh, 'iq') - 55) * 0.0005;
    if (ctx.v4 && ctx.q) p += FLOW.make[ctx.q] * (z === 'rim' || z === 'close' ? FLOW.rimScale : 1) + FLOW.offset;   // version 4: shot quality
    return clamp(p, 0.01, 0.97);
  }

  function ftChance(sh) { return clamp(P.ft.base + attr(sh, 'freeThrow') * P.ft.scale, 0.35, 0.95); }

  /* --- free throws, rebounds, fouls ------------------------------------------------------- */

  function freeThrows(st, t, shIdx, n, label) {
    var sh = plr(st, t, shIdx), s = st.stats[t][shIdx];
    var lastMissed = false;
    for (var k = 1; k <= n; k++) {
      var made = chance(st, ftChance(sh) * (clutchTime(st) ? 1 + (ment(sh, 'clutch') - 55) / 600 : 1));
      s.fta++;
      if (made) { s.ft++; s.pts++; addPoints(st, t, 1, shIdx, {}); }
      emit(st, { t: 'ft', tm: t, p1: key(t, shIdx), r: made ? 1 : 0, pts: made ? 1 : 0, k: k + '/' + n + (label ? ' ' + label : ''), v: s.pts });
      lastMissed = !made;
    }
    return lastMissed;
  }

  function rebound(st, t) {
    // t = shooting team. -> { team, idx | null (team rebound) }
    if (chance(st, P.teamRebound)) {
      var tt = chance(st, 0.7) ? 1 - t : t;
      st.extra.teamReb[tt]++;
      emit(st, { t: 'teamReb', tm: tt, k: tt === t ? 'offensive' : 'defensive' });
      return { team: tt, idx: null };
    }
    function strength(side, offense) {
      return st.on[side].reduce(function (s, i) { var p = plr(st, side, i); return s + (offense ? attr(p, 'offensiveRebounding') * (0.6 + ten(p, 'crashGlass') / 120) : attr(p, 'defensiveRebounding') * (0.6 + ten(p, 'boxOut') / 120)); }, 0);
    }
    var o = strength(t, true), dd = strength(1 - t, false);
    var orbP = clamp(P.orb * Math.pow(o / dd, 1.4), 0.12, 0.4);
    var side = chance(st, orbP) ? t : 1 - t;
    var off = side === t;
    var POSW = { C: 1.7, PF: 1.45, SF: 1, SG: 0.75, PG: 0.62 };
    var idx = pickWeighted(st, st.on[side], function (i) {
      var p = plr(st, side, i);
      return POSW[p.pos] * Math.pow(attr(p, off ? 'offensiveRebounding' : 'defensiveRebounding') / 50, 2) * (0.5 + ten(p, off ? 'crashGlass' : 'boxOut') / 100);
    });
    var s = st.stats[side][idx];
    if (off) s.orb++; else s.drb++;
    emit(st, { t: 'reb', tm: side, p1: key(side, idx), k: off ? 'offensive' : 'defensive', v: s.orb + s.drb });
    return { team: side, idx: idx };
  }

  function personalFoul(st, d, defIdx, kind, fouledKey) {
    var s = st.stats[d][defIdx];
    s.pf++;
    if (kind !== 'offensive' && kind !== 'technical') st.teamFouls[d]++;
    emit(st, { t: 'foul', tm: d, p1: key(d, defIdx), p2: fouledKey || null, k: kind, v: s.pf, v2: st.teamFouls[d] });
    if (s.pf >= st.rules.foulLimit) {
      st.out[d][defIdx] = true;
      emit(st, { t: 'foulOut', tm: d, p1: key(d, defIdx), v: s.pf });
    }
  }
  function inBonus(st, d) { return st.teamFouls[d] >= st.rules.bonus || (st.clock <= 120 && st.teamFouls[d] >= 2 && st.lastTwoFouls && st.lastTwoFouls[d] >= 2); }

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
    return onFloor(st, sec);
  }
  // minutes, energy drain and bench recovery for sec seconds of game time
  function onFloor(st, sec) {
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

  /* --- one possession ------------------------------------------------------------------- */

  function startPeriod(st) {
    st.period++;
    var ot = st.period > st.rules.periods;
    st.clock = ot ? st.rules.otSec : st.rules.periodSec;
    st.shotClock = st.rules.shotClock;
    st.teamFouls = [0, 0]; st.lastTwoFouls = [0, 0];
    st.status = 'live';
    if (st.period === 1) emit(st, { t: 'gameStart', tm: -1 });
    emit(st, { t: ot ? 'otStart' : 'periodStart', tm: -1 });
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
        if (st.period !== 1) {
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
    var p = plr(st, t, i);
    return Math.pow((60 + (p.ovr - 60) * P.talent) / 60, 3) * (0.45 + (100 - ten(p, 'passFirst')) / 160 + ten(p, 'iso') / 260) * fatigue(st, t, i);
  }

  function possession(st) {
    if (st.v >= 4) return possession4(st);
    var t = st.poss, d = 1 - t, offTeam = st.teams[t];
    st.possId++;
    st.shotClock = st.ctx.keepShotClock ? st.shotClock : st.rules.shotClock;
    st.ctx.keepShotClock = false;
    var pace = offTeam.coach.pace || 98;
    // late game: trailing defense fouls on purpose
    var lateFoul = st.period >= st.rules.periods && st.clock <= 50 && st.clock > 2 && (st.score[d] - st.score[t]) <= -3 && (st.score[t] - st.score[d]) <= 9;
    var handler = st.on[t][pickWeighted(st, [0, 1, 2, 3, 4], function (s) { var p = plr(st, t, st.on[t][s]); return (ten(p, 'pnrHandler') + 20) * (p.pos === 'PG' ? 1.6 : 1); })];
    if (lateFoul) {
      run(st, between(st, 1.5, 4));
      var fouler = st.on[d][Math.floor(rand(st) * 5)];
      personalFoul(st, d, fouler, 'intentional', key(t, handler));
      substitutions(st, d, 'foul');
      var miss = freeThrows(st, t, handler, 2);
      return afterFreeThrows(st, t, miss);
    }
    // possession length (transition is quicker), never past the shot clock or period
    var dur = st.ctx.transition ? between(st, 3, 8) : between(st, 7, 23) * (98 / pace) * (st.v >= 2 ? PLAYBOOK.durationScale : 1);
    var lateClock = false, heave = false;
    if (dur >= st.shotClock - 1) { dur = st.shotClock - between(st, 0.3, 1.8); lateClock = true; }
    if (st.clock <= 3) {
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
    var tovP = P.turnover * offTeam.coach.tov * (1 + (60 - (attr(hp, 'ballHandling') + attr(hp, 'pass')) / 2) / 160) * (1 + (55 - ment(hp, 'iq')) / 300) *
      (1 + (avgTen(st, d, 'gamble') - 40) / 300 + (avgTen(st, d, 'onBallPressure') - 50) / 400);
    if (!heave && chance(st, tovP)) {
      run(st, Math.min(dur * between(st, 0.3, 0.9), st.clock));
      return turnover(st, t, handler);
    }
    // shot clock violation (rare)
    if (!heave && st.clock > st.shotClock && chance(st, P.shotClockViolation)) {
      run(st, st.shotClock);
      st.stats[t][handler].tov++;
      emit(st, { t: 'tov', tm: t, p1: null, k: 'shot clock violation', v: null });
      return changePossession(st, t, { deadBall: true });
    }
    // non-shooting foul on the floor
    if (!heave && chance(st, P.nonShootingFoul * P.foulRate * (st.rules.foulRate || 1))) {
      run(st, dur * between(st, 0.2, 0.7));
      var df = st.on[d][Math.floor(rand(st) * 5)];
      var defP = plr(st, d, df);
      if (chance(st, 0.18 + (50 - ment(defP, 'discipline')) / 400)) {
        // offensive foul (charge) instead
        var offIdx = st.on[t][Math.floor(rand(st) * 5)];
        personalFoul(st, t, offIdx, 'offensive', key(d, df));
        st.stats[t][offIdx].tov++;
        emit(st, { t: 'tov', tm: t, p1: key(t, offIdx), k: 'offensive foul', v: st.stats[t][offIdx].tov });
        substitutions(st, t, 'foul');
        return changePossession(st, t, { deadBall: true, offTO: true });
      }
      personalFoul(st, d, df, chance(st, 0.12) ? 'loose ball' : 'personal', key(t, handler));
      substitutions(st, d, 'foul'); substitutions(st, t, 'dead ball');
      if (inBonus(st, d)) { var m2 = freeThrows(st, t, handler, 2); return afterFreeThrows(st, t, m2); }
      st.ctx.keepShotClock = true; st.shotClock = Math.max(st.shotClock, 14);
      st.ctx.transition = false; st.ctx.second = false;
      return null;                                          // same team inbounds: possession continues
    }
    run(st, dur);
    return shoot(st, t, { lateClock: lateClock, heave: heave });
  }

  function avgTen(st, t, k) { return st.on[t].reduce(function (s, i) { return s + ten(plr(st, t, i), k); }, 0) / 5; }

  function turnover(st, t, handler) {
    var d = 1 - t;
    var r = rand(st);
    var stealable = r < 0.78;
    var kind = r < 0.45 ? 'bad pass' : r < 0.78 ? 'lost ball' : r < 0.86 ? 'traveling' : r < 0.9 ? 'out of bounds' : r < 0.93 ? 'double dribble' : r < 0.95 ? 'backcourt violation' : 'out of bounds';
    var who = kind === 'bad pass' ? handler : st.on[t][pickWeighted(st, [0, 1, 2, 3, 4], function (s) { return usage(st, t, st.on[t][s]); })];
    st.stats[t][who].tov++;
    emit(st, { t: 'tov', tm: t, p1: key(t, who), k: kind, v: st.stats[t][who].tov });
    if (stealable && chance(st, P.stealShare)) {
      var thief = st.on[d][pickWeighted(st, [0, 1, 2, 3, 4], function (s) { var p = plr(st, d, st.on[d][s]); return Math.pow(attr(p, 'steal') / 50, 2) * (0.5 + ten(p, 'gamble') / 80); })];
      st.stats[d][thief].stl++;
      emit(st, { t: 'steal', tm: d, p1: key(d, thief), v: st.stats[d][thief].stl });
      return changePossession(st, t, { live: true, offTO: true, transition: chance(st, 0.55), entry: { k: 'steal', i: thief } });
    }
    substitutions(st, t, 'dead ball'); substitutions(st, d, 'dead ball');
    return changePossession(st, t, { deadBall: true, offTO: true });
  }

  /* --- Possession development (version 4) ------------------------------------------ */

  // One possession as a chain of steps. Each step costs time (sec, spent BEFORE its
  // event is emitted, so every event carries the right clocks) and may carry an event
  // and a risk (where a turnover can happen). Built from the plan of the two-stage
  // pipeline: who shoots, the look, and the resets on the way there.
  function develop(st, t, H, entry, plan, o) {
    var d = 1 - t, on = st.on[t], dn = st.on[d], plan0 = plan;
    plan = plan || { resets: [] };
    var steps = [], hold = H, passes = 0, where = 'back', pending = null, adv = 0, lastPass = null;
    var res = { steps: steps, shooter: null, passer: null, shape: null, q: null, alley: false, offScreen: false, plan: plan0, entryEnd: 0 };
    function P_(i) { return plr(st, t, i); }
    function dfd(i) { return dn[on.indexOf(i)]; }
    function K(i) { return key(t, i); }
    function DK(i) { return key(d, i); }
    function nominal(tk) { var r = FLOW.time[tk]; return between(st, r[0], r[1]); }
    function add(tk, e, risk, extra) {
      var s2 = { tk: tk, sec: tk ? nominal(tk) : 0, e: e || null, risk: risk || 0, hold: hold };
      if (extra) for (var x in extra) s2[x] = extra[x];
      steps.push(s2); return s2;
    }
    function off(t2, a, k, b) { return { t: t2, tm: t, p1: K(a), p2: b != null ? K(b) : null, k: k || '' }; }
    function defEv(t2, a, k, b) { return { t: t2, tm: d, p1: DK(a), p2: b != null ? K(b) : null, k: k || '' }; }
    function mates(ex) { return on.filter(function (i) { return ex.indexOf(i) === -1; }); }
    function bigW(i) { var p = P_(i); return ({ C: 3, PF: 2.2, SF: 1, SG: 0.45, PG: 0.3 }[p.pos] || 1) * (0.5 + (100 - ten(p, 'pnrHandler')) / 100); }
    function screener(ex) { var m = mates(ex); return m.length ? m[pickWeighted(st, m.map(function (x, j) { return j; }), function (j) { return bigW(m[j]); })] : null; }
    function isBig(i) { var pos = P_(i).pos; return pos === 'C' || pos === 'PF'; }
    function dribbleRisk(i, base) {
      var p = P_(i), dp = plr(st, d, dfd(i));
      return base * (1 + (60 - attr(p, 'ballHandling')) / 40) * (1 + (ten(dp, 'onBallPressure') - 50) / 150 + (attr(dp, 'steal') - 60) / 120);
    }
    function passRisk(a, r, k) {
      var pa = P_(a), lane = plr(st, d, dfd(r));
      var x = (FLOW.diff[k] || 1) * (1 + (ten(pa, 'riskyPass') - 45) / 110 + (60 - attr(pa, 'pass')) / 45 + (55 - ment(pa, 'iq')) / 120) *
        (1 + (attr(lane, 'steal') - 60) / 80 + (ten(lane, 'gamble') - 45) / 150);
      return Math.max(0.12, x);
    }
    // a pass from whoever holds the ball (a defensive reaction the previous action drew comes first)
    function pass(to, k, tk) {
      if (to === hold) return;
      if (pending) { flushHelp(to); }
      var r = passRisk(hold, to, k);
      add(tk || 'pass', off('pass', hold, k, to), r, { pass: true, from: hold, to: to });
      lastPass = { from: hold, k: k };
      hold = to; passes++;
      where = k === 'entry' ? 'post' : k === 'dump' || k === 'pnr' || k === 'lob' || k === 'bounce' ? 'paint' : 'perim';
      if (chance(st, FLOW.deflect * r)) add('react', defEv('deflect', dfd(to), '', to));
    }
    // help / double drawn by a drive or post-up: the defender who leaves the next receiver
    function flushHelp(to) {
      var pd = pending; pending = null;
      var helper = dfd(to);
      if (pd.k === 'double') add('react', defEv('double', helper, '', pd.i));
      else add('react', defEv('help', helper, pd.k, pd.i));
    }
    // how the ball gets from the holder to a teammate in the flow of the offense
    function moveTo(to, play) {
      if (to === hold) return;
      if (pending) return pass(to, where === 'post' ? 'kickout' : chance(st, 0.2) ? 'skip' : 'kickout');
      if (play === 'post' && (isBig(to) || ten(P_(to), 'postUp') > 45)) return pass(to, 'entry');
      var a = P_(hold), r = rand(st);
      if (isBig(hold) && !isBig(to) && r < 0.3) return pass(to, 'handoff');
      if (passes > 0 && where === 'perim' && r < 0.3) return pass(to, 'extra');
      if (r < 0.1 + ten(a, 'riskyPass') / 600) return pass(to, chance(st, 0.5) ? 'skip' : 'cross');
      return pass(to, r < 0.6 ? 'swing' : 'standard');
    }

    // 1) entry: how the ball comes in and gets up the floor
    var ek = entry && entry.k, ei = entry && entry.i != null && on.indexOf(entry.i) !== -1 ? entry.i : null;
    var trans = !!o.transition, defH = plr(st, d, dfd(H));
    if (ek === 'orb') {
      hold = ei != null ? ei : H; where = 'paint';
      if (hold !== H) pass(H, 'kickout', 'outlet');
      else add('reset', off('reset', H, 'orb'));
    } else if (ek === 'side' || ek === 'timeout' && st.clock < 120 || ek === 'made' && o.short || ek === 'dead' && o.short) {
      var ib = pickWeighted(st, mates([H]), function (i) { return bigW(i); });
      hold = ib; add('inbound', off('inbound', ib, ek === 'side' ? 'side' : ek, H), passRisk(ib, H, 'inbound') * 0.6); hold = H; where = 'perim';
    } else {
      if (ek === 'drb' || ek === 'steal' || ek === 'tip') {
        var from = ei != null ? ei : H;
        if (ek === 'steal' && trans && from !== H && chance(st, 0.45)) { H = from; }      // the thief takes it himself
        hold = from;
        if (from !== H) pass(H, trans ? 'ahead' : ek === 'tip' ? 'standard' : 'outlet', 'outlet');
      } else {
        var inb = pickWeighted(st, mates([H]), function (i) { return bigW(i); });
        hold = inb; add('inbound', off('inbound', inb, ek || 'dead', H), passRisk(inb, H, 'inbound') * 0.4); hold = H;
      }
      if (o.heave) { /* no time to bring it up */ }
      else if (trans) add('push', off('adv', H, 'push'), dribbleRisk(H, 0.25));
      else {
        var press = ten(defH, 'onBallPressure') > 62 && chance(st, (ten(defH, 'onBallPressure') - 55) / 90);
        if (press) add('react', defEv('pressure', dfd(H), '', H));
        add('bringUp', off('adv', H, press ? 'press' : st.clock < 30 || o.lateClock ? 'slow' : 'up'), dribbleRisk(H, press ? 0.55 : 0.2));
      }
      where = 'perim';
    }
    res.entryEnd = steps.length;
    if (o.heave) { res.shooter = hold; res.shape = 'create'; return finishDev(); }
    var fillAt = steps.length, holdAtFill = hold;

    // 2) the resets the pipeline asked for: each target gets the ball, does his thing, gives it up
    (plan.resets || []).forEach(function (rs) {
      var R = rs.i;
      if (on.indexOf(R) === -1) return;
      if (!rs.clash && rs.play !== 'post' && chance(st, 0.25)) {     // off-ball action to get him open
        var sc = screener([hold, R]);
        if (sc != null) add('screen', off('screen', sc, chance(st, 0.5) ? 'down' : 'away', R));
      }
      moveTo(R, rs.play);
      if (rs.clash) return;                                              // he doesn't force it: quick swing on
      if (rs.play === 'rim') { add('drive', off('drive', R, driveDir()), dribbleRisk(R, 1)); pending = { k: 'drive', i: R }; where = 'paint'; }
      else if (rs.play === 'post') {
        add('post', off('post', R, 'up', null), 0.6 * (1 + (60 - attr(P_(R), 'strength')) / 60));
        where = 'post';
        if (attr(P_(R), 'lowPost') >= 66 && chance(st, 0.35)) pending = { k: 'double', i: R };
      } else if (ten(P_(R), 'pnrHandler') > 55 && chance(st, 0.35)) {
        var sc2 = screener([R]);
        if (sc2 != null) { add('screen', off('screen', sc2, 'ball', R)); add('pnr', off('pnr', R, 'reject'), dribbleRisk(R, 0.6)); pending = { k: 'pnr', i: R }; }
      } else add('probe', off('move', R, 'probe'), dribbleRisk(R, 0.5));
    });
    if ((plan.resets || []).length >= 2 && chance(st, 0.5)) add('reset', off('reset', hold, ''));

    // 3) the action that creates the shot
    var S = plan.shooter, zone = plan.zone, sp = P_(S);
    if (on.indexOf(S) === -1) S = hold;
    res.shooter = S;
    var passer = null;
    if (plan.kickFrom != null && on.indexOf(plan.kickFrom) !== -1 && plan.kickFrom !== S && chance(st, PLAYBOOK.kickAssist)) passer = plan.kickFrom;
    // (version 4 tilt, mean ≈ 1: spot-up shooters get set up more, isolation scorers make their own)
    else if (chance(st, P.assisted[zone] * (0.75 + avgTen(st, t, 'passFirst') / 200) * (plan.forced ? 0.4 : 1) * clamp((0.75 + ten(sp, 'catchShoot') / 200) * (1.2 - ten(sp, 'iso') / 225), 0.65, 1.4))) {
      var ms = on.filter(function (i) { return i !== S; });
      passer = ms[pickWeighted(st, [0, 1, 2, 3], function (s2) { var p = P_(ms[s2]); return Math.pow(attr(p, 'pass') / 55, 2.2) * (0.4 + ten(p, 'passFirst') / 70); })];
    }
    var three = zone === 'three' || zone === 'corner3' || zone === 'deep3', jumper = three || zone === 'mid' || zone === 'long';
    if (passer != null) {
      // get it to the passer (a drive that draws help and kicks it to him is the classic extra-pass setup)
      if (hold !== passer) {
        if (hold !== S && !pending && three && chance(st, 0.3 * ten(P_(hold), 'driveKick') / 50)) {
          add('drive', off('drive', hold, driveDir()), dribbleRisk(hold, 1)); pending = { k: 'drive', i: hold }; where = 'paint';
          moveTo(passer); adv += 0.5;
          add('react', defEv('closeout', dfd(passer), 'hard', passer));
          pass(S, 'extra'); adv += 0.9; res.shape = 'catch';
        } else moveTo(passer, zone === 'close' && plan.style === 'post' ? 'post' : null);
      }
      if (!res.shape) assisted(passer, S);
    } else {
      if (hold !== S) moveTo(S, plan.style === 'post' ? 'post' : null);
      else if (pending) flushHelp(S);
      created(S);
    }
    return finishDev();

    function driveDir() { var r = rand(st); return r < 0.35 ? 'baseline' : r < 0.7 ? 'middle' : 'lane'; }

    // the passer sets the shooter up: the pass is the assist if it goes in
    function assisted(A, S2) {
      var ap = P_(A);
      if (trans) { pass(S2, 'ahead'); res.shape = 'trans'; adv += 1.6; return; }
      if (zone === 'rim') {
        var canDunk = attr(sp, 'dunk') >= 60 && attr(sp, 'vertical') >= 50;
        if (canDunk && chance(st, 0.08)) { add('cut', off('cut', S2, 'basket')); pass(S2, 'lob'); res.alley = true; res.shape = 'cut'; adv += 1.1; return; }
        var w = { pnr: isBig(S2) ? (ten(ap, 'pnrHandler') + 10) / 50 * (1.2 - ten(sp, 'pnrHandler') / 100) : 0.1, cut: 0.7, dump: (ten(ap, 'driveKick') + 20) / 70, drive: ten(sp, 'drive') / 70 };
        var c = pickWeighted(st, Object.keys(w), function (k2) { return w[k2]; });
        if (c === 'pnr') { pnr(A, S2, 'roll'); pass(S2, chance(st, 0.6) ? 'pnr' : 'bounce'); res.shape = 'roll'; adv += 1.0; }
        else if (c === 'cut') { add('cut', off('cut', S2, ten(plr(st, d, dfd(S2)), 'onBallPressure') > 60 || chance(st, 0.4) ? 'backdoor' : 'baseline')); pass(S2, 'bounce'); res.shape = 'cut'; adv += 1.2; }
        else if (c === 'dump') { add('drive', off('drive', A, driveDir()), dribbleRisk(A, 1)); pending = { k: 'drive', i: A }; pass(S2, 'dump'); res.shape = 'roll'; adv += 0.9; }
        else { pass(S2, 'swing'); closeout(S2, 'hard'); add('drive', off('drive', S2, 'closeout'), dribbleRisk(S2, 0.8)); res.shape = 'drive'; adv += 0.5; }
        return;
      }
      if (zone === 'close') {
        if (plan.style === 'post' || ten(sp, 'postUp') > 55) { pass(S2, 'entry'); add('post', off('post', S2, 'seal')); res.shape = 'post'; adv += 0.3; return; }
        if (plan.style === 'floater') { pass(S2, 'swing'); add('drive', off('drive', S2, 'closeout'), dribbleRisk(S2, 0.8)); res.shape = 'drive'; adv += 0.4; return; }
        add('drive', off('drive', A, driveDir()), dribbleRisk(A, 1)); pending = { k: 'drive', i: A }; pass(S2, 'dump'); res.shape = 'roll'; adv += 0.6; return;
      }
      // jumpers
      var w2 = { kick: (ten(ap, 'driveKick') + 10) / 50, swing: 0.6, screen: 0.5, skip: three ? 0.25 : 0.05,
        pop: isBig(S2) && (three ? ten(sp, 'threePoint') >= 45 : ten(sp, 'midRange') >= 50) ? 0.6 : 0, handoff: isBig(A) ? 0.4 : 0.05 };
      var c2 = pickWeighted(st, Object.keys(w2), function (k2) { return w2[k2]; });
      if (c2 === 'kick') { add('drive', off('drive', A, driveDir()), dribbleRisk(A, 1)); pending = { k: 'drive', i: A }; pass(S2, chance(st, 0.2) ? 'skip' : 'kickout'); adv += 1.2; }
      else if (c2 === 'pop') { pnr(A, S2, 'pop'); pass(S2, 'pop'); adv += 0.8; }
      else if (c2 === 'screen') { var sc = screener([A, S2]); if (sc != null) add('screen', off('screen', sc, three && chance(st, 0.4) ? 'flare' : 'down', S2)); pass(S2, 'standard'); res.offScreen = true; adv += 0.7; }
      else if (c2 === 'skip') { pass(S2, 'skip'); adv += 1.0; }
      else if (c2 === 'handoff') { pass(S2, 'handoff'); adv += 0.5; }
      else { pass(S2, 'swing'); adv += 0.35; }
      res.shape = 'catch';
      if (!three && c2 === 'swing' && chance(st, 0.3)) { closeout(S2, 'hard'); add('drive', off('drive', S2, 'closeout'), dribbleRisk(S2, 0.6)); res.shape = 'drive'; }
    }
    // the shooter makes it himself (no assist)
    function created(S2) {
      res.shape = 'create';
      if (plan.forced) adv -= 1.0;
      var handle = (attr(sp, 'ballHandling') - 60) / 50;
      if (trans) { add('drive', off('drive', S2, 'transition'), dribbleRisk(S2, 0.6)); adv += zone === 'rim' ? 1.3 : 0.2; res.shape = zone === 'rim' ? 'drive' : 'create'; return; }
      if (zone === 'close' && (plan.style === 'post' || (isBig(S2) && plan.style !== 'floater'))) {
        add('post', off('post', S2, 'up'), 0.6); add('backdown', off('post', S2, 'backdown', null), 0.5 * (1 + (60 - attr(sp, 'strength')) / 60));
        res.shape = 'post'; adv += -0.4 + (attr(sp, 'lowPost') - 60) / 50; return;
      }
      if (zone === 'mid' && sp.pos === 'C' && chance(st, 0.5)) { add('post', off('post', S2, 'up'), 0.6); res.shape = 'post'; adv += -0.3 + (attr(sp, 'lowPost') - 60) / 50; return; }
      var w = { pnr: (ten(sp, 'pnrHandler') + 5) / 60, iso: ten(sp, 'iso') / 60, move: 0.5, drive: zone === 'rim' || zone === 'close' ? ten(sp, 'drive') / 60 : 0.15 };
      var c = pickWeighted(st, Object.keys(w), function (k2) { return w[k2]; });
      if (c === 'pnr') { var sc = screener([S2]); if (sc != null) { pnr(S2, sc, null); adv += 0.4; } }
      else if (c === 'iso') { add('react', off('iso', S2, '', null)); res.iso = true; adv -= 0.3; if (chance(st, 0.7)) add('move', off('move', S2, moveKind()), dribbleRisk(S2, 0.8)); }
      else if (c === 'move' || o.lateClock) add('move', off('move', S2, o.lateClock && chance(st, 0.5) ? 'late' : moveKind()), dribbleRisk(S2, 0.8));
      if (zone === 'rim' || zone === 'close') { add('drive', off('drive', S2, driveDir()), dribbleRisk(S2, 1)); res.shape = 'drive'; adv += 0.2; }
      adv += handle - 0.5;
    }
    function moveKind() { var r = rand(st); return r < 0.3 ? 'crossover' : r < 0.5 ? 'hesitation' : r < 0.65 ? 'between' : r < 0.8 ? 'behind' : r < 0.9 ? 'spin' : 'jab'; }
    // pick-and-roll / pop: big B screens for handler A, the defense reacts
    function pnr(A, B, finish) {
      if (hold !== A) moveTo(A);
      add('screen', off('screen', B, 'ball', A), 0.05);
      add('pnr', off('pnr', A, ''), dribbleRisk(A, 0.6));
      var dB = dfd(B), dA = dfd(A);
      var sw = chance(st, 0.32);
      if (sw) { add('react', defEv('switch', dB, '', A)); if (isBig(B) !== isBig(A)) adv += 0.6; }
      else add('react', defEv('help', dB, chance(st, 0.5) ? 'hedge' : 'drop', A));
      if (finish === 'roll') add('roll', off('roll', B, ''));
      else if (finish === 'pop') add('roll', off('pop', B, ''));
    }
    function closeout(S2, k) { add('react', defEv('closeout', dfd(S2), k, S2)); }

    // shot quality, the closeout that shows it, and the time to fit the possession budget
    function finishDev() {
      var S2 = res.shooter, sh2 = P_(S2), dp = plr(st, d, dfd(S2));
      if (!o.heave) {
        var z = plan ? plan.zone : 'three', jump = z !== 'rim' && z !== 'close';
        var dskill = jump ? (attr(dp, 'perimeterDefense') * 0.7 + attr(dp, 'agility') * 0.3) : attr(dp, 'interiorDefense');
        var a = adv - (dskill - 60) / 45 + (70 - st.energy[d][dfd(S2)]) / 90;
        if (o.lateClock) a -= 1.1;
        if (z === 'deep3') a -= 0.4;
        a += (rand(st) + rand(st) - 1) * 1.4;
        var Q = FLOW.quality;
        res.q = a >= Q.wo ? 'wo' : a >= Q.o ? 'o' : a >= Q.lc ? 'lc' : 'hc';
        if (jump && (res.shape === 'catch' || res.shape === 'trans')) add('react', defEv('closeout', dfd(S2), res.q, S2));
        // the shot itself: catch-and-shoot rhythm or the finish of the move
        add(res.shape === 'catch' || res.shape === 'trans' ? 'catchShoot' : 'finish', null);
      }
      // ball movement to fill a long possession (pass-first teams swing it more)
      var budget = o.budget, tot = steps.reduce(function (s2, x) { return s2 + x.sec; }, 0);
      var guard = 0, ins = [], hh = holdAtFill;
      while (!o.heave && !trans && tot + ins.reduce(function (s2, x) { return s2 + x.sec; }, 0) < budget * FLOW.fillBelow && guard++ < 6) {
        var hp = P_(hh), r = rand(st), pf = (ten(hp, 'passFirst') + avgTen(st, t, 'passFirst')) / 200;
        var mt = mates([hh, S2]);
        if (r < 0.5 * pf + 0.15 && passes < FLOW.maxPasses - 1 && mt.length) {
          var X = mt[Math.floor(rand(st) * mt.length)];
          var k1 = chance(st, 0.7) ? 'swing' : 'standard';
          ins.push({ tk: 'pass', sec: nominal('pass'), e: off('pass', hh, k1, X), risk: passRisk(hh, X, k1), pass: true, from: hh, to: X, hold: hh });
          ins.push({ tk: 'pass', sec: nominal('pass'), e: off('pass', X, chance(st, 0.3) && isBig(X) ? 'handoff' : 'back', hh), risk: passRisk(X, hh, 'back'), pass: true, from: X, to: hh, hold: X });
          passes += 2;
        } else if (r < 0.75) {
          ins.push({ tk: 'probe', sec: nominal('probe'), e: off('move', hh, chance(st, 0.6) ? 'probe' : moveKind()), risk: dribbleRisk(hh, 0.4), hold: hh });
        } else if (mt.length) {
          var Y = mt[Math.floor(rand(st) * mt.length)];
          ins.push(chance(st, 0.5) ? { tk: 'relocate', sec: nominal('relocate'), e: off('cut', Y, 'relocate'), risk: 0, hold: hh } :
            { tk: 'cut', sec: nominal('cut'), e: off('cut', Y, 'through'), risk: 0, hold: hh });
        } else break;
      }
      if (ins.length) Array.prototype.splice.apply(steps, [fillAt, 0].concat(ins));
      // fit the possession budget: inbounds, outlets and defensive reactions keep their own (short) time
      var fixed = 0, flex = 0;
      steps.forEach(function (x) { if (FIXED_TK[x.tk]) fixed += x.sec; else flex += x.sec; });
      var f = flex > 0 ? Math.max(0, budget - fixed) / flex : 1;
      if (budget < fixed) { var g2 = budget / fixed; steps.forEach(function (x) { x.sec *= FIXED_TK[x.tk] ? g2 : 0; }); }
      else steps.forEach(function (x) { if (!FIXED_TK[x.tk]) x.sec *= f; });
      res.passer = passer; res.passes = passes;
      res.risk = steps.reduce(function (s2, x) { return s2 + x.risk; }, 0);
      res.adv = adv;
      return res;
    }
  }

  var FIXED_TK = { inbound: 1, outlet: 1, react: 1 };
  // play steps [from, to) on the clock: each event gets its own clocks; the lineups
  // don't change inside a chain, so minutes and energy are booked once for the total
  function playSteps(st, steps, from, to) {
    var total = 0;
    for (var j = from; j < to; j++) {
      var x = steps[j];
      if (x.sec > 0) { var s2 = Math.max(0, Math.min(x.sec, st.clock - 0.05, st.clock)); st.clock -= s2; st.shotClock -= s2; total += s2; }
      if (x.e) emit(st, x.e);
    }
    if (total > 0) onFloor(st, total);
  }

  function possession4(st) {
    var t = st.poss, d = 1 - t, offTeam = st.teams[t];
    if (!st.ctx.keepShotClock) st.possId++;              // an offensive rebound or a side out continues the same possession
    st.shotClock = st.ctx.keepShotClock ? st.shotClock : st.rules.shotClock;
    st.ctx.keepShotClock = false;
    var entry = st.ctx.entry || { k: 'dead' };
    st.ctx.entry = null;
    var pace = offTeam.coach.pace || 98;
    var lateFoul = st.period >= st.rules.periods && st.clock <= 50 && st.clock > 2 && (st.score[d] - st.score[t]) <= -3 && (st.score[t] - st.score[d]) <= 9;
    var handler = st.on[t][pickWeighted(st, [0, 1, 2, 3, 4], function (s) { var p = plr(st, t, st.on[t][s]); return (ten(p, 'pnrHandler') + 20) * (p.pos === 'PG' ? 1.6 : 1); })];
    if (lateFoul) {
      // the trailing defense fouls as soon as the ball is inbounded
      var dv = develop(st, t, handler, entry, { resets: [] }, { heave: true, short: true, budget: between(st, 1.5, 4) });
      playSteps(st, dv.steps, 0, dv.steps.length);
      var fouler = st.on[d][Math.floor(rand(st) * 5)];
      personalFoul(st, d, fouler, 'intentional', key(t, dv.shooter));
      substitutions(st, d, 'foul');
      var miss = freeThrows(st, t, dv.shooter, 2);
      return afterFreeThrows(st, t, miss);
    }
    var dur = (st.ctx.transition ? between(st, 3, 8) : between(st, 7, 23) * (98 / pace) * PLAYBOOK.durationScale) * FLOW.paceScale;
    var lateClock = false, heave = false;
    if (dur >= st.shotClock - 1) { dur = st.shotClock - between(st, 0.3, 1.8); lateClock = true; }
    if (st.clock <= 3) {
      dur = st.clock;
      heave = st.clock < 2.5 && !st.ctx.second;
      lateClock = true;
    } else if (st.clock <= 24 && st.clock - dur < 1.5) {
      dur = Math.max(st.clock * 0.6, st.clock - between(st, 0.3, 2.5));
      lateClock = true;
    }
    var transition = !!st.ctx.transition;
    // Stage 1–2: who shoots and the look (planned on a virtual clock), then the chain that gets there
    var plan = heave ? null : runPlay(st, t, { transition: transition, lateClock: lateClock, vShot: st.shotClock - dur, vClock: st.clock - dur });
    var budget = Math.min(dur + (plan ? plan.resetSec : 0), st.clock);
    var dev = develop(st, t, handler, entry, plan, { transition: transition, lateClock: lateClock, heave: heave, budget: budget, short: st.clock < 24 });
    var steps = dev.steps, hold0 = dev.steps.length ? dev.steps[dev.steps.length - 1].hold : handler;
    // turnovers: ball security vs. pressure, and how risky this possession's passes and dribbles were
    var hp = plr(st, t, handler);
    var tovP = P.turnover * offTeam.coach.tov * (1 + (60 - (attr(hp, 'ballHandling') + attr(hp, 'pass')) / 2) / 160) * (1 + (55 - ment(hp, 'iq')) / 300) *
      (1 + (avgTen(st, d, 'gamble') - 40) / 300 + (avgTen(st, d, 'onBallPressure') - 50) / 400);
    tovP *= FLOW.tovScale * (1 - FLOW.riskWeight + FLOW.riskWeight * dev.risk / FLOW.riskNorm);
    if (!heave && chance(st, tovP)) return turnover4(st, t, dev);
    // shot clock violation (rare): the possession runs out of time
    if (!heave && st.clock > st.shotClock && chance(st, P.shotClockViolation)) {
      var tot = steps.reduce(function (s, x) { return s + x.sec; }, 0), f = tot > 0 ? (st.shotClock - 0.5) / tot : 1;
      steps.forEach(function (x) { x.sec *= f; });
      var lastShot = steps.length - 1;                     // (the shot never comes: drop the final closeout and shot)
      while (lastShot > 0 && (!steps[lastShot].e || steps[lastShot].e.t === 'closeout')) lastShot--;
      playSteps(st, steps, 0, lastShot + 1);
      run(st, st.shotClock);
      st.stats[t][dev.shooter].tov++;
      emit(st, { t: 'tov', tm: t, p1: null, k: 'shot clock violation', v: null });
      return changePossession(st, t, { deadBall: true });
    }
    // non-shooting foul somewhere in the possession
    if (!heave && chance(st, P.nonShootingFoul * P.foulRate * (st.rules.foulRate || 1))) {
      var cut = dev.entryEnd + Math.floor(rand(st) * Math.max(1, steps.length - 1 - dev.entryEnd));
      cut = Math.min(cut, steps.length - 1);
      playSteps(st, steps, 0, cut);
      var at = steps[cut], holder = at ? at.hold : hold0;
      if (st.on[t].indexOf(holder) === -1) holder = handler;
      run(st, Math.min(at ? at.sec * rand(st) : 1, Math.max(0, st.clock - 0.05)));
      var df = st.on[d][st.on[t].indexOf(holder)];
      if (chance(st, 0.3)) df = st.on[d][Math.floor(rand(st) * 5)];
      var defP = plr(st, d, df);
      if (chance(st, 0.18 + (50 - ment(defP, 'discipline')) / 400)) {
        // offensive foul: a moving screen when a screen was being set, else a charge by the ball handler
        var offIdx = at && at.e && at.e.t === 'screen' ? +at.e.p1.split(':')[1] : holder;
        var victim = at && at.e && at.e.t === 'screen' ? st.on[d][st.on[t].indexOf(at.hold)] : df;
        personalFoul(st, t, offIdx, 'offensive', key(d, victim));
        st.stats[t][offIdx].tov++;
        emit(st, { t: 'tov', tm: t, p1: key(t, offIdx), k: 'offensive foul', v: st.stats[t][offIdx].tov });
        substitutions(st, t, 'foul');
        return changePossession(st, t, { deadBall: true, offTO: true });
      }
      personalFoul(st, d, df, chance(st, 0.12) ? 'loose ball' : 'personal', key(t, holder));
      substitutions(st, d, 'foul'); substitutions(st, t, 'dead ball');
      if (inBonus(st, d)) { var m2 = freeThrows(st, t, holder, 2); return afterFreeThrows(st, t, m2); }
      st.ctx.keepShotClock = true; st.shotClock = Math.max(st.shotClock, 14);
      st.ctx.transition = false; st.ctx.second = false; st.ctx.entry = { k: 'side' };
      return null;
    }
    playSteps(st, steps, 0, steps.length);
    return shoot(st, t, { lateClock: lateClock, heave: heave, dev: dev });
  }

  // Version 4 turnover: it happens at a real step of the chain — a pass picked off or thrown
  // away by the passer, a dribble stripped or a violation by the player holding the ball
  function turnover4(st, t, dev) {
    var d = 1 - t, steps = dev.steps;
    var idxs = [], j;
    for (j = 0; j < steps.length; j++) if (steps[j].risk > 0) idxs.push(j);
    if (!idxs.length) idxs.push(0);
    var at = idxs[pickWeighted(st, idxs.map(function (x, n) { return n; }), function (n) { return steps[idxs[n]].risk; })];
    var x = steps[at];
    playSteps(st, steps, 0, at);
    run(st, Math.min(x.sec * between(st, 0.3, 1), Math.max(0, st.clock - 0.05)));
    var isPass = !!x.pass || (x.e && x.e.t === 'inbound');
    var who = isPass ? +x.e.p1.split(':')[1] : x.hold;
    if (st.on[t].indexOf(who) === -1) who = st.on[t][0];
    var kind, stealable, thief = null, r = rand(st);
    if (isPass) {
      var to = +x.e.p2.split(':')[1], lane = st.on[d][st.on[t].indexOf(to)];
      kind = 'bad pass'; stealable = true;
      var lp = plr(st, d, lane);
      if (chance(st, clamp(P.stealShare - 0.1 + (attr(lp, 'steal') - 60) / 150 + (ten(lp, 'gamble') - 45) / 250, 0.35, 0.9))) thief = chance(st, 0.75) ? lane : null;
      else { stealable = false; if (chance(st, 0.35)) emit(st, { t: 'deflect', tm: d, p1: key(d, lane), p2: key(t, to), k: 'out' }); }
    } else {
      var adv = x.e && x.e.t === 'adv';
      kind = r < 0.62 ? 'lost ball' : r < 0.8 ? 'traveling' : r < 0.9 ? 'out of bounds' : adv && r < 0.97 ? 'backcourt violation' : 'double dribble';
      if (x.e && x.e.t === 'post' && kind === 'double dribble') kind = 'traveling';
      stealable = kind === 'lost ball' && chance(st, P.stealShare);
      if (stealable) thief = chance(st, 0.6) ? st.on[d][st.on[t].indexOf(who)] : null;
    }
    st.stats[t][who].tov++;
    var te = { t: 'tov', tm: t, p1: key(t, who), k: kind, v: st.stats[t][who].tov };
    if (isPass && x.e.p2) te.p2 = x.e.p2;
    emit(st, te);
    if (stealable && (thief != null || isPass || kind === 'lost ball')) {
      if (thief == null) thief = st.on[d][pickWeighted(st, [0, 1, 2, 3, 4], function (s) { var p = plr(st, d, st.on[d][s]); return Math.pow(attr(p, 'steal') / 50, 2) * (0.5 + ten(p, 'gamble') / 80); })];
      st.stats[d][thief].stl++;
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

  // Stage 1 — the coach's system calls a play and a target
  function callPlay(st, t, ctx, exclude) {
    var coach = st.teams[t].coach, sys = coach.sys || SYS_DEFAULT, w = {};
    PLAYS.forEach(function (k) {
      w[k] = sys[k];
      if (ctx.transition) w[k] *= PLAYBOOK.situation.transition[k];
      if (ctx.lateClock) w[k] *= PLAYBOOK.situation.lateClock[k];
      if (ctx.afterKick) w[k] *= PLAYBOOK.situation.afterKick[k];
    });
    var play = pickWeighted(st, PLAYS, function (k) { return w[k]; });
    var slots = [0, 1, 2, 3, 4].filter(function (sl) { return st.on[t][sl] !== exclude; });
    var target = st.on[t][pickWeighted(st, slots, function (sl) { var i = st.on[t][sl]; return usage(st, t, i) * (PLAYBOOK.positionFit[play][plr(st, t, i).pos] || 1); })];
    return { play: play, target: target };
  }

  // Stage 1 → 2, with resets: -> { shooter, zone, style, penalty, foulBoost, kickFrom, forced }
  function runPlay(st, t, ctx) {
    var resets = 0, exclude = null, kickFrom = null, afterKick = false;
    // version 4: the play is planned BEFORE its time is spent (the action chain spends it), so resets run on a virtual clock
    var v4 = st.v >= 4, vsc = v4 ? ctx.vShot : 0, vcl = v4 ? ctx.vClock : 0, trace = [], traceSec = 0;
    function burn(sec, target, play, clash) {
      if (!v4) return spend(st, sec);
      var s2 = Math.max(0, Math.min(sec, vsc - 1, vcl - 0.5));
      vsc -= s2; vcl -= s2; traceSec += s2;
      trace.push({ i: target, play: play, clash: clash, sec: s2 });
    }
    st.pb = st.pb || { plays: 0, resets: 0, clashes: 0, clashChecks: 0, clashPass: 0, forced: 0, drawFoul: 0, floater: 0 };
    for (;;) {
      var call = callPlay(st, t, { transition: ctx.transition, lateClock: ctx.lateClock, afterKick: afterKick }, exclude);
      var p = plr(st, t, call.target), fit = playFit(p, call.play);
      var canReset = resets < PLAYBOOK.reset.maxPerPossession && (v4 ? vsc : st.shotClock) > PLAYBOOK.reset.seconds[1] + 1 && (v4 ? vcl : st.clock) > PLAYBOOK.reset.minPeriodClock && !ctx.transition;
      st.pb.plays++;
      // Conflict: the call doesn't suit him -> Basketball IQ / Discipline check
      if (fit < PLAYBOOK.clashBelow) {
        st.pb.clashes++;
        var ic = PLAYBOOK.iqCheck;
        var smart = clamp(ic.base + (ment(p, 'iq') - 50) * ic.iq + (ment(p, 'discipline') - 50) * ic.discipline, ic.min, ic.max);
        if (canReset) st.pb.clashChecks++;                 // (no time / resets left: no choice but to force it)
        if (canReset && chance(st, smart)) {                 // pass: give it up, burn a few seconds, re-roll for someone else
          st.pb.clashPass++; resets++; st.pb.resets++;
          burn(between(st, PLAYBOOK.reset.seconds[0], PLAYBOOK.reset.seconds[1]), call.target, call.play, true);
          exclude = call.target; kickFrom = call.target; afterKick = false;
          continue;
        }
        st.pb.forced++;                                      // fail: forces his own best play, spacing broken
        return finish(call.target, naturalPlay(p), 'shoot', PLAYBOOK.forcePenalty, true);
      }
      // Stage 2 — his tendencies decide how he resolves it
      var R = PLAYBOOK.resolve, opts = { shoot: R.shoot * (0.5 + fit / 100) };
      if (canReset) opts.reset = R.reset * (ten(p, 'passFirst') + ten(p, 'driveKick')) / 200 * (0.6 + (st.teams[t].coach.move == null ? 0.5 : st.teams[t].coach.move));
      if (call.play === 'rim' || call.play === 'post') opts.drawFoul = R.drawFoul * ten(p, 'rimAttack') / 100 * attr(p, 'strength') / 60;
      if (call.play === 'rim') opts.floater = R.floater * ten(p, 'floater') / 100;
      var act = pickWeighted(st, Object.keys(opts), function (k) { return opts[k]; });
      if (act === 'reset') {
        resets++; st.pb.resets++;
        burn(between(st, PLAYBOOK.reset.seconds[0], PLAYBOOK.reset.seconds[1]), call.target, call.play, false);
        exclude = call.target; kickFrom = call.target; afterKick = call.play === 'rim';
        continue;
      }
      return finish(call.target, call.play, act, -PLAYBOOK.systemLook, false);   // negative penalty = bonus
    }
    function finish(target, play, act, penalty, forced) {
      var p2 = plr(st, t, target), zone, style = null, boost = 1;
      if (act === 'drawFoul') { st.pb.drawFoul++; zone = 'rim'; boost = PLAYBOOK.drawFoulBoost; penalty += PLAYBOOK.drawFoulPenalty; }
      else if (act === 'floater') { st.pb.floater++; zone = 'close'; style = 'floater'; }
      else if (play === 'three') {
        var deep = Tend() ? Tend().simProfile({ tendencies: p2.ten }).shotType.deepThree : 0.05;
        zone = chance(st, deep) ? 'deep3' : chance(st, ten(p2, 'catchShoot') / 100 * 0.45) ? 'corner3' : 'three';
      } else if (play === 'rim') zone = 'rim';
      else if (play === 'post') { zone = 'close'; style = 'post'; }
      else zone = chance(st, ctx.lateClock ? 0.55 : 0.42) ? 'long' : 'mid';
      return { shooter: target, zone: zone, style: style, act: act, play: play, penalty: penalty, foulBoost: boost, kickFrom: kickFrom === target ? null : kickFrom, forced: forced, resets: trace, resetSec: traceSec };
    }
  }
  // time passes while the ball moves (never past the shot clock or the period)
  function spend(st, sec) { run(st, Math.max(0, Math.min(sec, st.shotClock - 1, st.clock - 0.5))); }

  function shoot(st, t, opts, putbackIdx) {
    var d = 1 - t;
    var ctx = { transition: st.ctx.transition, lateClock: opts.lateClock, putback: putbackIdx != null, heave: opts.heave };
    // version 4: the possession was already played out (opts.dev): the shooter is the player holding the ball
    var dev = opts.dev || null;
    if (st.v >= 4) ctx.v4 = true;
    // version 2: the two-stage pipeline picks the shooter and the look (putbacks and heaves skip it)
    var plan = dev ? dev.plan : st.v >= 2 && putbackIdx == null && !opts.heave ? runPlay(st, t, ctx) : null;
    var shIdx = dev ? dev.shooter : plan ? plan.shooter : putbackIdx != null ? putbackIdx : st.on[t][pickWeighted(st, [0, 1, 2, 3, 4], function (s) { return usage(st, t, st.on[t][s]); })];
    if (dev) { ctx.shape = dev.shape; ctx.q = dev.q; ctx.alley = dev.alley; ctx.offScreen = dev.offScreen; }
    else if (ctx.v4 && ctx.putback) { var pr4 = rand(st); ctx.q = pr4 < 0.2 ? 'o' : pr4 < 0.7 ? 'lc' : 'hc'; ctx.shape = 'putback'; }
    var sh = plr(st, t, shIdx);
    if (plan) { ctx.style = plan.style; ctx.penalty = plan.penalty; ctx.foulBoost = plan.foulBoost; ctx.forced = plan.forced; }
    var zone = plan ? plan.zone : chooseZone(st, t, sh, ctx);
    var loc = shotLocation(st, zone);
    // potential assist decided before the shot (passer exists)
    var passer = null;
    if (dev) passer = dev.passer;
    else if (plan && plan.kickFrom != null && st.on[t].indexOf(plan.kickFrom) !== -1 && chance(st, PLAYBOOK.kickAssist)) {
      passer = plan.kickFrom;                                // the reset pass found him
    } else if (!ctx.putback && !ctx.heave && chance(st, P.assisted[zone] * (0.75 + avgTen(st, t, 'passFirst') / 200) * (plan && plan.forced ? 0.4 : 1))) {
      var mates = st.on[t].filter(function (i) { return i !== shIdx; });
      passer = mates[pickWeighted(st, [0, 1, 2, 3], function (s) { var p = plr(st, t, mates[s]); return Math.pow(attr(p, 'pass') / 55, 2.2) * (0.4 + ten(p, 'passFirst') / 70); })];
      ctx.alley = zone === 'rim' && chance(st, 0.08);
    }
    var type = shotType(st, sh, loc, ctx);
    var s = st.stats[t][shIdx];
    var value = loc.value;
    // version 4: shot quality (and late-clock flag) travel on the shot event
    function q4(e) { if (ctx.v4) { if (ctx.q && zone !== 'heave') e.q = ctx.q; if (ctx.lateClock && !ctx.heave && st.shotClock <= 4) e.lc = 1; } return e; }
    // block?
    var blockP = P.block[zone] * avgBlock(st, d) * (/dunk/.test(type) ? 0.45 : 1);
    var blocked = chance(st, blockP);
    var make = !blocked && chance(st, makeChance(st, t, sh, shIdx, loc, type, ctx));
    // shooting foul (draw: strength, attacking style; fouler: discipline)
    var foulP = (P.foulOnShot[zone] || 0) * P.foulRate * (st.rules.foulRate || 1) * (0.75 + (attr(sh, 'strength') + ten(sh, 'rimAttack')) / 400) * (/dunk/.test(type) ? 1.2 : 1) * (ctx.foulBoost || 1);
    var fouled = !blocked && chance(st, foulP);
    var defIdx = st.on[d][st.on[t].indexOf(shIdx)];
    if (fouled && !make) {
      // missed while fouled: not a field goal attempt
      personalFoul(st, d, defIdx, 'shooting', key(t, shIdx));
      substitutions(st, d, 'foul');
      emit(st, q4({ t: 'shotFouled', tm: t, p1: key(t, shIdx), st: type, z: zone, d: loc.d, x: loc.x, y: loc.y }));
      var lastMiss = freeThrows(st, t, shIdx, value);
      return afterFreeThrows(st, t, lastMiss);
    }
    s.fga++; if (value === 3) s.tpa++;
    if (make) {
      s.fg++; if (value === 3) s.tp++; s.pts += value;
      var assistKey = null, astVal = null;
      if (passer != null) { st.stats[t][passer].ast++; assistKey = key(t, passer); astVal = st.stats[t][passer].ast; }
      addPoints(st, t, value, shIdx, { paint: loc.d <= 8 });
      emit(st, q4({ t: 'shot', tm: t, p1: key(t, shIdx), p2: assistKey, st: type, z: zone, d: loc.d, x: loc.x, y: loc.y, r: 1, pts: value, v: s.pts, v2: astVal, k: fouled ? 'and-one' : '' }));
      if (fouled) {
        personalFoul(st, d, defIdx, 'shooting', key(t, shIdx));
        substitutions(st, d, 'foul');
        var lm = freeThrows(st, t, shIdx, 1, 'and-one');
        return afterFreeThrows(st, t, lm);
      }
      return changePossession(st, t, { made: true });
    }
    emit(st, q4({ t: 'shot', tm: t, p1: key(t, shIdx), st: type, z: zone, d: loc.d, x: loc.x, y: loc.y, r: 0, pts: 0, v: s.pts, k: blocked ? 'blocked' : '' }));
    if (blocked) {
      var blk = st.on[d][pickWeighted(st, [0, 1, 2, 3, 4], function (sl) { var p = plr(st, d, st.on[d][sl]); return Math.pow(attr(p, 'blocks') / 50, 2.4) * (0.4 + ten(p, 'helpBlock') / 70); })];
      st.stats[d][blk].blk++;
      emit(st, { t: 'block', tm: d, p1: key(d, blk), v: st.stats[d][blk].blk });
    }
    return afterMiss(st, t);
  }

  function avgBlock(st, d) { return st.on[d].reduce(function (s, i) { var p = plr(st, d, i); return s + Math.pow(attr(p, 'blocks') / 55, 1.5) * (0.5 + ten(p, 'helpBlock') / 100); }, 0) / 5; }

  function afterMiss(st, t) {
    if (st.clock <= 0.05) return changePossession(st, t, { deadBall: true });
    run(st, Math.min(st.clock, between(st, 0.6, 1.6)));                 // the ball in the air
    if (st.clock <= 0.05) return changePossession(st, t, { deadBall: true });
    var rb = rebound(st, t);
    if (rb.team === t) {
      // offensive rebound: shot clock resets to 14; maybe a putback
      st.ctx.second = true; st.ctx.transition = false;
      if (rb.idx != null && st.clock > 1 && chance(st, P.putback * (plr(st, t, rb.idx).pos === 'C' || plr(st, t, rb.idx).pos === 'PF' ? 1 : 0.55))) {
        run(st, between(st, 0.5, 2.5));
        st.shotClock = st.rules.orbReset;
        return shoot(st, t, {}, rb.idx);
      }
      st.ctx.keepShotClock = true; st.shotClock = st.rules.orbReset;
      if (st.v >= 4) st.ctx.entry = rb.idx == null ? { k: 'side' } : { k: 'orb', i: rb.idx };
      if (rb.idx == null) substitutions(st, t, 'dead ball');
      return null;                                              // same team keeps it
    }
    var push = st.teams[1 - t].players[rb.idx != null ? rb.idx : 0];
    var trans = rb.idx != null && chance(st, P.transition + ten(push, 'transition') / 500);
    return changePossession(st, t, { live: true, transition: trans, entry: rb.idx == null ? { k: 'dead' } : { k: 'drb', i: rb.idx } });
  }

  function afterFreeThrows(st, t, lastMissed) {
    if (lastMissed && st.clock > 0.05) return afterMiss(st, t);
    substitutions(st, 0, 'free throws'); substitutions(st, 1, 'free throws');
    return changePossession(st, t, { made: true });
  }

  function changePossession(st, t, o) {
    st.poss = 1 - t;
    st.ctx = { transition: !!o.transition, second: false, offTO: !!o.offTO, run: st.ctx.run, keepShotClock: false, inFrontcourt: false };
    if (st.v >= 4) st.ctx.entry = o.entry || (o.made ? { k: 'made' } : { k: 'dead' });   // how the ball comes in next (version 4)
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
    maybeTimeout(st);
    var guard = 0, r;
    do { r = possession(st); guard++; } while (r === null && st.clock > 0.05 && guard < 6);
    if (st.clock <= 0.05) { st.clock = 0; endPeriod(st); }
    return st.events.length - before;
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
          orb: s.orb, drb: s.drb, reb: s.orb + s.drb, ast: s.ast, stl: s.stl, blk: s.blk, tov: s.tov, pf: s.pf, pm: s.pm, out: st.out[t][i] };
      });
      var tot = { pts: 0, fg: 0, fga: 0, tp: 0, tpa: 0, ft: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, sec: 0 };
      lines.forEach(function (l) { Object.keys(tot).forEach(function (k) { tot[k] += l[k]; }); });
      var x = st.extra;
      tot.reb = tot.orb + tot.drb; tot.teamReb = x.teamReb[t];
      tot.paint = x.paint[t]; tot.fastBreak = x.fastBreak[t]; tot.second = x.second[t]; tot.bench = x.bench[t]; tot.offTO = x.offTO[t];
      tot.largestLead = x.largest[t];
      return { teamId: team.id, abbr: team.abbr, name: team.name, lines: lines, totals: tot, periods: st.periodScores[t].map(function (v) { return v || 0; }) };
    });
  }

  return { VERSION: VERSION, PARAMS: P, PLAYBOOK: PLAYBOOK, FLOW: FLOW, create: create, snapshot: snapshot, snapshotCustom: snapshotCustom, restore: restore, step: step, run: runUntil, box: box, statusLabel: statusLabel, hashSeed: hashSeed };
});
