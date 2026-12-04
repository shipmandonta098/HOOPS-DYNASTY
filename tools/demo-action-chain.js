// node tools/demo-action-chain.js [seed]
// Mock possessions for the Scripted Action Chain (scripts/action-chain.js):
// the clock ticks down across the intermediate rows, then each interrupt is shown.
const AC = require('../scripts/action-chain.js');

const P = (id, short, r = {}) => Object.assign({ id, short }, r);
const teams = [
  { id: 'BKN', lineup: {
    PG: P('bkn1', 'X. Huang', { pass: 82 }), SG: P('bkn2', 'B. Rahmani', { pass: 70, shoot: 78 }),
    SF: P('bkn3', 'S. Nikolić', { shoot: 80 }), PF: P('bkn4', 'K. Osei'), C: P('bkn5', 'J. Witherspoon', { screen: 60 }) } },
  { id: 'MIA', lineup: {
    PG: P('mia1', 'D. Barksdale', { steal: 75 }), SG: P('mia2', 'T. Fontaine', { steal: 60 }),
    SF: P('mia3', 'R. Okafor'), PF: P('mia4', 'L. Moreau'), C: P('mia5', 'M. Lattimore') } }
];

const seed = Number(process.argv[2]) || 7;
const game = AC.createGame(teams, { seed });
const line = r => console.log(`${String(r.event_id).padStart(2)}  ${r.game_clock.padStart(5)} | ${r.team_id} | ${r.description.padEnd(78)} | ${r.score}${r.is_scoring_play ? '  ★' : ''}`);

// tip-off row from the existing engine, then the chain takes over
line(AC.emit(game, 720, 0, 'Jump ball: J. Witherspoon vs. M. Lattimore — X. Huang gains possession.'));

const show = (title, off, opts) => {
  const start = AC.parseClock(game.rows[game.rows.length - 1].game_clock);
  console.log(`\n-- ${title} --`);
  const res = AC.runPossession(game, off, start, opts);
  res.rows.forEach(line);
  console.log(`   (${res.play}: ${res.result}, ${start - res.clock}s used)`);
};

show('Pick-and-roll, made basket with the assist', 0, { play: 'pickAndRoll', force: 'make' });
show('Flare screen three, missed', 1, { play: 'flareThree', force: 'miss' });
show('High-low post entry, bad pass + steal (two rows, same clock)', 0, { play: 'highLow', force: 'steal' });
show('Transition push, illegal screen? (no screen step — runs normally)', 1, { play: 'transition' });
show('Pick-and-roll, illegal screen ends it', 0, { play: 'pickAndRoll', force: 'offensiveFoul' });
show('Random play, random outcome', 1, {});

// sanity: every chain stays inside one shot clock and the clock never goes up
const g2 = AC.createGame(teams, { seed: 99 }); let clock = 720, bad = 0, n = 0; const out = {};
for (let i = 0; i < 2000 && clock > 0; i++) {
  AC.emit(g2, clock, i % 2, 'Inbound.');
  const r = AC.runPossession(g2, i % 2, clock); n++;
  if (clock - r.clock > AC.CONFIG.shotClock - 1 || r.rows.some((x, k) => k && AC.parseClock(x.game_clock) > AC.parseClock(r.rows[k - 1].game_clock))) bad++;
  out[r.result] = (out[r.result] || 0) + 1; clock = r.clock;
  if (clock <= 0) clock = 720;
}
console.log(`\n${n} random possessions: ${JSON.stringify(out)}; shot-clock / clock-order violations: ${bad}`);
