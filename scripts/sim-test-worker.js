/* ==========================================================================
   HOOPS DYNASTY — Test Simulation worker (scripts/sim-test.js launch()).
   Runs a prepared test job off the main thread so the interface never
   freezes. Loads only what the engine needs to play a game from a snapshot
   (no save, no storage, no DOM): it receives plain JSON and returns totals.
     in:  { type: 'run', job }
     out: { type: 'progress', done } … { type: 'done', acc } | { type: 'error', message }
   ========================================================================== */
/* global importScripts, HDSimTest */
'use strict';
importScripts('random.js', 'player-tendencies.js', 'energy.js', 'intentional-foul.js', 'deflections.js', 'timeouts.js', 'matchups.js',
  'sim-tendencies.js', 'post-rebound.js', 'foul-game.js', 'two-for-one.js', 'foul-up3.js', 'defense-press.js', 'zone-defense.js', 'full-court-press.js', 'box-and-one.js', 'mismatch-hunt.js', 'late-clock.js', 'game-engine.js', 'sim-test.js');

self.onmessage = function (e) {
  var m = e.data || {};
  if (m.type !== 'run') return;
  try {
    var job = m.job, acc = HDSimTest.newAcc(), total = job.games.length, step = Math.max(1, Math.min(25, Math.ceil(total / 40)));
    for (var i = 0; i < total; i += step) {
      HDSimTest.runRange(job, acc, i, Math.min(total, i + step));
      self.postMessage({ type: 'progress', done: Math.min(total, i + step) });
    }
    self.postMessage({ type: 'done', acc: acc });
  } catch (err) {
    self.postMessage({ type: 'error', message: (err && err.message) || 'The test failed.' });
  }
};
