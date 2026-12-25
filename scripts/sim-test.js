/* ==========================================================================
   HOOPS DYNASTY — Test Simulation (Settings › Tendencies › Simulation Testing).
   Model only: no DOM. Previews the statistical effect of a set of Simulation
   Tendencies without advancing the dynasty.

   Isolation: the test never touches the save. prepare() reads it once to take
   each team's pregame side (roster, rotation, coach) through HDEngine.snapshot
   on synthetic games; the test games are then plain-JSON snapshots with their
   own seeds ('simtest:<salt>:<n>'), run by the same HDEngine as every real game
   (no separate statistical logic), and thrown away. The date, standings, stats,
   injuries, fatigue, morale, contracts, transactions, awards, records and the
   dynasty's random streams are never read for writing (the engine's random
   stream lives inside each game's own state). Every team rests (no
   back-to-backs) so the two runs differ only by the tendencies.

   Comparison: every test game is played twice from the same snapshot and seed,
   once with the tested tendencies and once neutral (the default environment),
   so the rosters, matchups and game rules are identical. When the tested
   settings are neutral the second run is skipped (it would be identical).

     prepare(save, rules, games, salt) -> job        (main thread: reads the save)
     runRange(job, acc, from, to) -> acc            (pure: plays games [from, to))
     newAcc() -> acc · summary(acc) -> { games, custom, base }   (per-team per-game averages)
     compare(summary) -> [{ key, label, custom, base, diff, pct, fmt }]
     noise(games) -> warning text (small samples)
     launch(job, { progress(done, total), done(summary), error(msg) }) -> { cancel() }
       a background worker (scripts/sim-test-worker.js) when the browser allows one, otherwise
       short chunks on the main thread between frames (file:// pages can't start workers)
   SIZES: 10, 100, 500, 1,000 games.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(
    function () { return node ? require('./game-engine.js') : root.HDEngine; },
    function () { return node ? require('./sim-tendencies.js') : root.HDSimTendencies; }
  );
  if (node) module.exports = api;
  else root.HDSimTest = api;
})(typeof self !== 'undefined' ? self : this, function (E, Z) {
  'use strict';

  var SIZES = [10, 100, 500, 1000];
  var COUNT = ['pts', 'fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'sec'];
  // [key, label, format: 'n' one decimal | 'p' percentage]
  var STATS = [
    ['pace', 'Pace (possessions per 48 minutes)', 'n'], ['pts', 'Points', 'n'], ['ortg', 'Offensive rating (points per 100 possessions)', 'n'],
    ['fgp', 'Field goal %', 'p'], ['p2', 'Two-point %', 'p'], ['p3', 'Three-point %', 'p'], ['ftp', 'Free-throw %', 'p'],
    ['fga', 'Field goal attempts', 'n'], ['tpa', 'Three-point attempts', 'n'], ['fta', 'Free-throw attempts', 'n'],
    ['ast', 'Assists', 'n'], ['reb', 'Rebounds', 'n'], ['orb', 'Offensive rebounds', 'n'], ['stl', 'Steals', 'n'], ['blk', 'Blocks', 'n'],
    ['tov', 'Turnovers', 'n'], ['pf', 'Personal fouls', 'n']
  ];

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /** A seeded pairing order of the league's teams (its own stream: never the dynasty's). */
  function pairings(ids, games, salt) {
    var s = E().hashSeed('simtest-pairs:' + salt);
    function rnd() { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
    var out = [];
    while (out.length < games) {
      var order = ids.slice();
      for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var x = order[i]; order[i] = order[j]; order[j] = x; }
      for (var k = 0; k + 1 < order.length && out.length < games; k += 2) out.push(rnd() < 0.5 ? [order[k], order[k + 1]] : [order[k + 1], order[k]]);
    }
    return out;
  }

  /**
   * The test job: each team's pregame side (as the away and the home team), the game list and the two
   * environments. Reads the save; changes nothing (the snapshots are copies).
   */
  function prepare(save, rules, games, salt) {
    var teams = (save.teams || []).map(function (t) { return t.id; }).sort();
    if (teams.length < 2) throw new Error('The league needs at least two teams.');
    salt = String(salt == null ? 'test' : salt);
    var Y = save.calendar && save.calendar.seasonYear, date = save.calendar && save.calendar.date;
    var away = {}, home = {}, base = null;
    teams.forEach(function (id, i) {
      var other = teams[(i + 1) % teams.length];
      var a = E().snapshot(save, { id: 'simtest-' + id + '-a', awayId: id, homeId: other, seasonYear: Y, phase: 'regular', date: date });
      var h = E().snapshot(save, { id: 'simtest-' + id + '-h', awayId: other, homeId: id, seasonYear: Y, phase: 'regular', date: date });
      away[id] = a.teams[0]; home[id] = h.teams[1];
      away[id].tired = 0; home[id].tired = 0;       // everyone rested: no back-to-backs in a test
      if (!base) base = a;
    });
    var r = Object.assign({}, save.league.rules || {}, Z().pick(rules || {}));
    return {
      v: base.v, rules: base.rules, seasonYear: Y, date: date, salt: salt,
      away: away, home: home, games: pairings(teams, Math.max(1, Math.floor(games)), salt),
      tz: Z().engineConfig(r) || null
    };
  }

  function newAcc() { return { games: 0, custom: zeros(), base: zeros(), same: false }; }
  function zeros() { var o = { teamGames: 0 }; COUNT.forEach(function (k) { o[k] = 0; }); return o; }

  function snapFor(job, i) {
    var g = job.games[i];
    return { v: job.v, gameId: 'simtest-' + job.salt + '-' + i, seasonYear: job.seasonYear, phase: 'regular', date: job.date,
      rng: E().hashSeed('simtest:' + job.salt + ':' + i), rules: job.rules, teams: [clone(job.away[g[0]]), clone(job.home[g[1]])] };
  }
  function play(snap, tz, into) {
    var s = clone(snap); if (tz) s.tz = clone(tz); else delete s.tz;
    var st = E().restore(s); E().run(st, 'end');
    [0, 1].forEach(function (t) {
      st.stats[t].forEach(function (x) { COUNT.forEach(function (k) { into[k] += x[k] || 0; }); });
      into.teamGames++;
    });
  }

  /** Play games [from, to) of the job into acc (both environments). Pure: same job, same totals. */
  function runRange(job, acc, from, to) {
    acc.same = !job.tz;
    for (var i = from; i < to && i < job.games.length; i++) {
      var snap = snapFor(job, i);
      play(snap, job.tz, acc.custom);
      if (job.tz) play(snap, null, acc.base);
      acc.games++;
    }
    return acc;
  }

  function averages(T) {
    var n = T.teamGames || 1, o = {};
    COUNT.forEach(function (k) { o[k] = T[k] / n; });
    var poss = o.fga + 0.44 * o.fta - o.orb + o.tov, min = o.sec / 60 / 5;
    o.poss = poss; o.reb = o.orb + o.drb;
    o.pace = min > 0 ? poss * 48 / min : null;
    o.ortg = poss > 0 ? 100 * o.pts / poss : null;
    o.fgp = o.fga > 0 ? o.fg / o.fga : null; o.p3 = o.tpa > 0 ? o.tp / o.tpa : null;
    o.p2 = o.fga - o.tpa > 0 ? (o.fg - o.tp) / (o.fga - o.tpa) : null; o.ftp = o.fta > 0 ? o.ft / o.fta : null;
    return o;
  }
  function summary(acc) {
    var c = averages(acc.custom);
    return { games: acc.games, custom: c, base: acc.same ? c : averages(acc.base), same: acc.same };
  }

  function compare(sum) {
    return STATS.map(function (s) {
      var c = sum.custom[s[0]], b = sum.base[s[0]];
      var ok = c != null && b != null && isFinite(c) && isFinite(b);
      return { key: s[0], label: s[1], fmt: s[2], custom: ok || c != null ? c : null, base: b != null ? b : null,
        diff: ok ? c - b : null, pct: ok && b !== 0 ? (c - b) / b : null };
    });
  }

  function noise(games) {
    if (games < 100) return 'Only ' + games + ' games: results this small swing a lot from test to test. Use 100 or more games before reading much into a difference.';
    if (games < 500) return games + ' games: averages are fairly stable, but differences of a few percent can still be noise. 500 or 1,000 games give steadier numbers.';
    return games + ' games: a large sample. Small differences (under about 1%) can still be noise.';
  }

  /* --- running in the background ------------------------------------------------- */

  function launch(job, h) {
    var total = job.games.length, cancelled = false, worker = null, acc = newAcc();
    function finish() { if (!cancelled && h.done) h.done(summary(acc)); }
    function onMain() {
      var i = 0, chunk = 4;
      (function next() {
        if (cancelled) return;
        var t0 = Date.now();
        while (i < total && Date.now() - t0 < 40) { runRange(job, acc, i, Math.min(total, i + chunk)); i = Math.min(total, i + chunk); }
        if (h.progress) h.progress(i, total);
        if (i >= total) finish(); else setTimeout(next, 0);
      })();
    }
    try {
      if (typeof Worker === 'undefined' || (typeof location !== 'undefined' && location.protocol === 'file:')) throw new Error('no worker');
      worker = new Worker('scripts/sim-test-worker.js');
      var started = false;
      worker.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === 'progress') { started = true; if (h.progress) h.progress(m.done, total); }
        else if (m.type === 'done') { acc = m.acc; worker.terminate(); worker = null; finish(); }
        else if (m.type === 'error') { worker.terminate(); worker = null; if (!started) { acc = newAcc(); onMain(); } else if (h.error) h.error(m.message); }
      };
      worker.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); if (worker) { worker.terminate(); worker = null; } if (!started && !cancelled) { acc = newAcc(); onMain(); } else if (h.error && !cancelled) h.error('The test stopped unexpectedly.'); };
      worker.postMessage({ type: 'run', job: job });
    } catch (err) { worker = null; onMain(); }
    return { cancel: function () { cancelled = true; if (worker) { worker.terminate(); worker = null; } } };
  }

  return { SIZES: SIZES, STATS: STATS, prepare: prepare, newAcc: newAcc, runRange: runRange, summary: summary, compare: compare, noise: noise, launch: launch, pairings: pairings };
});
