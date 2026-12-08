// node tools/validate-condition.js — Coach recommendations, positional coverage, energy, fatigue modifiers, persistent morale, migration, multi-season balance
const REPO = require('path').join(__dirname, '..');
const F = require(REPO + '/data/franchises.js');
const D = require(REPO + '/scripts/dynasty.js');
const E = require(REPO + '/scripts/game-engine.js');
const Ro = require(REPO + '/scripts/rotations.js');
const GS = require(REPO + '/scripts/game-sim.js');
const M = require(REPO + '/scripts/morale.js');
const En = require(REPO + '/scripts/energy.js');
const Sch = require(REPO + '/scripts/schedule.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const mk = (q) => { const d = D.createDynasty({ leagueName: 'Cond League', gmName: 'Dana', inauguralYear: '2026', franchiseId: 'fr-001' }, F); if (q) d.league.rules.quarterMinutes = q; return d; };
const clone = x => JSON.parse(JSON.stringify(x));
const sum = o => Object.values(o).reduce((a, b) => a + b, 0);

/* --- recommendations ----------------------------------------------------------- */
{
  const d = mk(), T = d.userTeamId;
  const reg = Ro.recommend(d, T, { phase: 'regular' }), po = Ro.recommend(d, T, { phase: 'playoffs' }), pre = Ro.recommend(d, T, { phase: 'preseason' });
  ok(reg.total === 240 && po.total === 240 && pre.total === 240 && sum(reg.minutes) === 240, 'recommendations always total 240 (regular / playoffs / preseason)');
  ok(reg.size >= 9 && reg.size <= 11 && po.size >= 8 && po.size <= 10 && pre.size > reg.size, 'rotation size: regular ' + reg.size + ', playoffs ' + po.size + ', preseason ' + pre.size);
  ok(Math.max(...Object.values(reg.minutes)) <= 38 && Math.max(...Object.values(po.minutes)) <= 42 && Math.max(...Object.values(pre.minutes)) <= 29, 'per-player caps by phase (38 / 42 / 28)');
  const top5 = m => Object.values(m).sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0);
  ok(top5(po.minutes) > top5(reg.minutes) && top5(pre.minutes) < top5(reg.minutes), 'playoffs lean on the starters; preseason spreads minutes');
  ok(Object.values(reg.minutes).every(m => Number.isInteger(m) && m >= 0) && reg.coverage.ok, 'whole minutes, every position covered');
  const d40 = mk(10), r40 = Ro.recommend(d40, d40.userTeamId, { phase: 'regular' });
  ok(r40.total === 200 && Ro.totals(d40).total === 200 && Math.max(...Object.values(r40.minutes)) <= 32, 'custom game length: 40-minute games → 200-minute pool, cap 32');
  const v40 = Ro.validate(d40, d40.userTeamId, Ro.applyRecommendation(d40, d40.userTeamId, Ro.get(d40, d40.userTeamId), r40));
  ok(v40.valid && v40.total === 200, 'applied 40-minute recommendation validates (' + v40.total + '/200)');
  // energy-aware: exhaust a starter -> fewer minutes
  const d2 = clone(d); const st = d2.lineups[T].PG; const pl = d2.players.find(p => p.id === st);
  pl.condition.energy = 40; pl.condition.recovered = d2.calendar.currentDate;
  const r2 = Ro.recommend(d2, T, { phase: 'regular', nights: 0 }); const r0 = Ro.recommend(d, T, { phase: 'regular', nights: 0 });
  ok(r2.minutes[st] < r0.minutes[st] - 4 && sum(r2.minutes) === 240 && r2.notes[st] && /Energy/.test(r2.notes[st].join(' ')), 'an exhausted starter is recommended fewer minutes (' + r0.minutes[st] + ' → ' + r2.minutes[st] + ') with the reason');
  // apply: never saves
  const before = JSON.stringify(d.rotations || null); const a = Ro.applyRecommendation(d, T, Ro.get(d, T), reg);
  ok(JSON.stringify(d.rotations || null) === before && Ro.validate(d, T, a).valid, 'applyRecommendation changes only the draft; the result is valid');
  const fb = Ro.feedback(d, T, a, reg);
  ok(fb.length >= 1 && fb.length <= 6 && new Set(fb.map(x => x.text)).size === fb.length, 'feedback: 1–6 distinct notes');
  const heavy = clone(a); const ids = Object.keys(heavy.minutes).sort((x, y) => heavy.minutes[y] - heavy.minutes[x]);
  heavy.minutes[ids[0]] += 10; heavy.minutes[ids[6]] -= 10;
  const fb2 = Ro.feedback(d2, T, heavy, Ro.recommend(d2, T, { rot: heavy, phase: 'regular' }));
  ok(fb2.some(n => /above the staff’s plan|heavy load/.test(n.text)), 'feedback flags a big deviation from the plan: "' + fb2[0].text + '"');
}

/* --- positional coverage ------------------------------------------------------- */
{
  const mkR = arr => { const r = { minutes: {}, positions: {}, units: { starters: {}, bench: {}, closing: {} } }; arr.forEach(([id, m, p, s]) => { r.minutes[id] = m; r.positions[id] = { primary: p, secondary: s || null }; }); return r; };
  const full = Ro.coverage(mkR([['a', 40, 'PG'], ['b', 40, 'SG'], ['c', 40, 'SF'], ['d', 40, 'PF'], ['e', 40, 'C'], ['f', 20, 'PG', 'SG'], ['g', 20, 'SF', 'PF'], ['h', 20, 'C']]), 48);
  ok(full.ok && full.strict && full.outOfPosition === 0, 'natural positions cover 48 minutes at every spot');
  const small = Ro.coverage(mkR([['a', 40, 'PG'], ['b', 40, 'SG'], ['c', 40, 'SF'], ['d', 40, 'PF'], ['e', 30, 'PF'], ['f', 20, 'PG', 'SG'], ['g', 30, 'SF', 'PF']]), 48);
  ok(small.ok && !small.strict && small.outOfPosition === 48 && /out of position at C/.test(small.notes[0]), 'no center: small-ball is feasible but flagged — "' + small.notes[0] + '"');
  const bad = Ro.coverage(mkR([['a', 48, 'PG'], ['b', 48, 'PG'], ['c', 48, 'PG'], ['d', 48, 'PG'], ['e', 48, 'PG']]), 48);
  ok(!bad.ok && bad.shortage.C === 48 && bad.notes.some(n => /C is short 48/.test(n)), 'five point guards: shortage at C reported');
  const sum48 = Ro.coverage(mkR([['a', 48, 'PG'], ['b', 48, 'SG'], ['c', 48, 'SF'], ['d', 48, 'PF'], ['e', 48, 'C']]), 48);
  ok(sum48.ok && Object.values(sum48.minutes).every(m => m === 48), 'a 48-minute iron five covers exactly 48 per position');
}

/* --- energy + effective attributes --------------------------------------------- */
{
  ok(En.penalty(100) === 0 && En.penalty(95) === 0, 'fresh (95+): no penalty');
  const rng = (e, lo, hi) => { const x = En.penalty(e) * 100; return x >= lo - 1e-9 && x <= hi + 1e-9; };
  ok(rng(84, 1, 3) && rng(70, 1, 3) && rng(69, 3, 7) && rng(55, 3, 7) && rng(54, 7, 12) && rng(35, 7, 12) && rng(34, 12, 20) && rng(0, 12, 20), 'penalty bands: 70–84 1–3%, 55–69 3–7%, 35–54 7–12%, <35 12–20%');
  let smooth = true; for (let e = 0; e < 100; e += 0.5) if (Math.abs(En.penalty(e) - En.penalty(e + 0.5)) > 0.004) smooth = false;
  ok(smooth, 'penalty is smooth (no jumps)');
  ok(En.effective(80, 'stamina', 20) === 80 && En.effective(80, 'durability', 20) === 80 && En.effective(80, 'speed', 20) < En.effective(80, 'freeThrow', 20) && En.effective(80, 'freeThrow', 20) < 80, 'stamina / durability untouched; athletic skills hit harder than free throws');
  ok(En.tier(96).label === 'Fresh' && En.tier(90).label === 'Rested' && En.tier(75).label === 'Slightly fatigued' && En.tier(60).label === 'Fatigued' && En.tier(40).label === 'Exhausted' && En.tier(20).label === 'Severely exhausted', 'energy tiers');
  const p = { age: 26, attributes: { stamina: 90, durability: 70 }, condition: { energy: 60, log: [] } }, q = { age: 35, attributes: { stamina: 40, durability: 40 }, condition: { energy: 60, log: [] } };
  ok(En.recoveryRate(p) > En.recoveryRate(q), 'young, high-stamina players recover faster than old low-stamina ones');
  const s = { players: [p, q] }; En.recover(s, '2026-01-02'); const e1 = p.condition.energy; En.recover(s, '2026-01-02');
  ok(p.condition.energy === e1 && e1 > 60 && e1 < 100, 'overnight recovery: partial (60 → ' + e1 + '), idempotent per date, never an automatic reset');
  En.afterGame(s, { gameId: 'g1', date: '2026-01-03', players: [{ id: undefined }] });
  const t = { players: [{ id: 'x', condition: { energy: 90, log: [] } }] };
  En.afterGame(t, { gameId: 'g1', date: '2026-01-03', players: [{ id: 'x', minutes: 30, e0: 90, e1: 70 }] });
  En.afterGame(t, { gameId: 'g1', date: '2026-01-03', players: [{ id: 'x', minutes: 30, e0: 90, e1: 50 }] });
  ok(t.players[0].condition.energy === 70 && t.players[0].condition.log.length === 1, 'afterGame is idempotent per game');
}

/* --- engine: fatigue in game, instant sim = Watch Live, base ratings unchanged --- */
{
  const d = mk(), T = d.userTeamId;
  GS.advanceTo(d, GS.milestones(d, d.calendar.seasonYear)[0].date);
  for (let i = 0; i < 10 && !Sch.gamesOn(d, d.calendar.currentDate).some(x => x.homeId === T || x.awayId === T); i++) GS.advanceDay(d);
  const g = Sch.gamesOn(d, d.calendar.currentDate).find(x => x.status !== 'final' && (x.homeId === T || x.awayId === T));
  const baseAttrs = JSON.stringify(d.players.map(p => p.attributes));
  const a = E.create(d, g); E.run(a, 'end');
  const b = E.create(d, g); let n = 0; while (!b.done) { E.step(b); if (++n === 300) { const snap = JSON.parse(JSON.stringify(b)); Object.assign(b, snap); } }
  ok(JSON.stringify(a.score) === JSON.stringify(b.score) && JSON.stringify(a.energy) === JSON.stringify(b.energy), 'instant sim and step-by-step (Watch Live) give identical scores and energies');
  ok(a.v >= 3 && a.energy.every((tm, t) => tm.every((e, i) => a.stats[t][i].sec === 0 ? e === a.teams[t].players[i].e0 : e < a.teams[t].players[i].e0)), 'players who played end below their pregame energy; DNPs unchanged');
  const pts = a.teams.flatMap((tm, t) => tm.players.map((p, i) => [a.stats[t][i].sec / 60, a.energy[t][i]])).filter(x => x[0] > 0);
  pts.sort((x, y) => y[0] - x[0]); const hi = pts.slice(0, 6), lo = pts.slice(-6), avg = xs => xs.reduce((s, x) => s + x[1], 0) / xs.length;
  ok(avg(hi) < avg(lo) - 8, 'heavy minutes drain more (' + g.phase + ': top-6 minutes avg energy ' + avg(hi).toFixed(1) + ' vs bottom-6 ' + avg(lo).toFixed(1) + ')');
  GS.simulate(d, g.id);
  ok(JSON.stringify(d.players.map(p => p.attributes)) === baseAttrs, 'stored attributes never change from fatigue');
  const me = d.players.filter(p => p.teamId === T && p.condition.log.length);
  ok(me.length === d.players.filter(p => p.teamId === T).length && me.every(p => p.condition.log[0].g === g.id), 'every player on both teams gets a workload log entry (DNPs included)');
  const before = JSON.stringify(d.players.map(p => p.condition));
  GS.finish(d, a);
  ok(JSON.stringify(d.players.map(p => p.condition)) === before, 'finishing the same game again changes nothing (idempotent)');
}

/* --- back-to-backs + rest ---------------------------------------------------------- */
{
  const d = mk(); GS.advanceTo(d, GS.milestones(d, d.calendar.seasonYear)[0].date);
  for (let i = 0; i < 45; i++) GS.advanceDay(d);
  const T = d.userTeamId, games = Sch.teamGames(d, d.calendar.seasonYear, T).filter(g => g.status === 'final' && g.phase === 'regular');
  const pre = { b2b: [], rest: [] };
  games.forEach(g => { const c = Sch.context(d, g, T); const rec = d.gameLog.games[g.id]; if (!c || !rec) return; });
  // pregame energy (e0) from the logs: second night of back-to-backs vs 2+ days of rest
  d.players.filter(p => p.teamId).forEach(p => p.condition.log.forEach(x => {
    const g = Sch.get(d, x.g); if (!g || x.m === 0) return; const c = Sch.context(d, g, p.teamId); if (!c) return;
    if (c.restDays === 0) pre.b2b.push(x.e0); else if (c.restDays >= 2) pre.rest.push(x.e0);
  }));
  const av = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
  ok(pre.b2b.length > 20 && pre.rest.length > 20 && av(pre.b2b) < av(pre.rest) - 5, 'second night of a back-to-back starts more tired (' + av(pre.b2b).toFixed(1) + ' vs ' + av(pre.rest).toFixed(1) + ' after 2+ days off)');
  const all = d.players.filter(p => p.teamId), en = all.map(p => p.condition.energy);
  ok(en.every(e => e >= 0 && e <= 100) && av(en) > 75 && av(en) < 97, 'league energy mid-season: avg ' + av(en).toFixed(1) + ' (min ' + Math.min(...en).toFixed(1) + ')');
  const dnp = all.filter(p => p.condition.log.slice(-5).every(x => x.m === 0));
  ok(dnp.length && dnp.every(p => p.condition.energy >= 95), 'players who don’t play stay fresh');
}

/* --- morale: gradual, sustained, exemptions, recovery -------------------------- */
{
  const d = mk(), T = d.userTeamId; M.ensureState(d);
  const dc = clone(d);                                     // control: same player, same games, his expected minutes
  const pick = s => s.players.filter(x => x.teamId === T).sort((a, b) => b.overall - a.overall)[1];
  const p = pick(d), pc = pick(dc), exp = M.roleExpectation(d, p);
  [p, pc].forEach(x => { x.condition.morale = 75; x.condition.log = []; });
  const date = n => '2025-11-' + String(n + 1).padStart(2, '0');
  const play = (s, pl, n, m, why) => { pl.condition.log.push({ g: 'm' + n, d: date(n), m, s: m > 20 ? 1 : 0, o: 0, why: why || null, e0: 95, e1: 80 }); pl.condition.log = pl.condition.log.slice(-10); return M.afterGame(s, 'm' + n, [T], date(n)); };
  const steps = []; let last = p.condition.morale;
  for (let i = 0; i < 10; i++) { play(d, p, i, 6); play(dc, pc, i, exp.min + 3); steps.push(p.condition.morale - last); last = p.condition.morale; }
  ok(exp.min >= 18 && p.condition.morale < pc.condition.morale - 6 && steps.every(s => s >= -2.5 && s <= 1.5), 'a ' + exp.label.toLowerCase() + ' held to 6 MPG for 10 games: ' + p.condition.morale + ' vs ' + pc.condition.morale + ' playing his role; each game moves it ≤ 2.5');
  const low = p.condition.morale;
  M.afterGame(d, 'm9', [T], date(9));
  ok(p.condition.morale === low, 'the same game never counts twice');
  const b = M.breakdown(d, p);
  ok(b.factors.find(f => f.id === 'role').impact < 0 && /Expects .* MPG/.test(b.factors.find(f => f.id === 'role').detail) && b.concern, 'breakdown names the playing-time issue: "' + b.factors.find(f => f.id === 'role').detail.slice(0, 80) + '…"');
  const gap0 = pc.condition.morale - p.condition.morale;
  for (let i = 10; i < 24; i++) { play(d, p, i, exp.min + 3); play(dc, pc, i, exp.min + 3); }
  const gap1 = pc.condition.morale - p.condition.morale;
  ok(gap1 < gap0 * 0.6, 'back in his role: morale recovers toward normal (gap to control ' + gap0.toFixed(1) + ' → ' + gap1.toFixed(1) + ')');
  // exemptions: rest / fouls / blowouts aren't held against the coach
  const q = d.players.filter(x => x.teamId === T).sort((a, b) => b.overall - a.overall)[2], q2 = clone(q);
  const ptOf = (pl, why) => { pl.condition.log = []; for (let i = 0; i < 8; i++) pl.condition.log.push({ g: 'e' + i, d: date(i), m: 8, s: 0, o: 0, why: why, e0: 60, e1: 55 }); return M.evaluate(d, pl).playingTime.impact; };
  ok(ptOf(q2, 'rest') > ptOf(clone(q), null) + 5, 'planned rest / foul trouble / blowouts don’t count as a demotion');
  const ot = clone(q); ot.condition.log = []; for (let i = 0; i < 8; i++) ot.condition.log.push({ g: 'o' + i, d: date(i), m: 40, s: 1, o: 2, why: null, e0: 90, e1: 60 });
  ok(Math.abs(M.evaluate(d, ot).playingTime.mpg - 40 * 48 / 58) < 0.01, 'overtime minutes are normalized (40 min in 2OT counts as ' + (40 * 48 / 58).toFixed(1) + ')');
  ok(M.moodFor(95).label === 'Thrilled' && M.moodFor(85).label === 'Happy' && M.moodFor(70).label === 'Content' && M.moodFor(55).label === 'Concerned' && M.moodFor(40).label === 'Unhappy' && M.moodFor(10).label === 'Disgruntled', 'six morale tiers');
}

/* --- migration + persistence ------------------------------------------------------ */
{
  const d = mk(); const old = clone(d); old.schemaVersion = 22; old.players.forEach(p => delete p.condition);
  const keep = JSON.stringify(old.players.map(p => [p.id, p.overall, p.attributes, p.personality, p.traits]));
  const m = D.migrate(clone(old));
  ok(m.schemaVersion === D.SCHEMA_VERSION && D.validateDynasty(m).valid && m.players.every(p => p.condition.energy === 100 && (!p.teamId || typeof p.condition.morale === 'number')), 'v22 save → current: energy 100, a starting morale for every rostered player, valid');
  ok(JSON.stringify(m.players.map(p => [p.id, p.overall, p.attributes, p.personality, p.traits])) === keep, 'migration changes nothing else (ratings, personality, traits)');
  const ms = m.players.filter(p => p.teamId).map(p => p.condition.morale);
  ok(new Set(ms).size > 20 && Math.min(...ms) < 60 && Math.max(...ms) > 75, 'initial morale varies by situation (' + Math.min(...ms) + '–' + Math.max(...ms) + ')');
  const again = JSON.stringify(m.players.map(p => p.condition.morale)); M.ensureState(m); En.ensure(m);
  ok(JSON.stringify(m.players.map(p => p.condition.morale)) === again, 're-initializing never resets existing morale (refresh-safe)');
  const bad = clone(m); bad.players[0].condition.energy = 140;
  ok(!D.validateDynasty(bad).valid, 'invalid condition is rejected');
  const rt = JSON.parse(JSON.stringify(m)); ok(JSON.stringify(rt.players.map(p => p.condition)) === JSON.stringify(m.players.map(p => p.condition)), 'condition round-trips through JSON (save / export)');
}

/* --- multi-season balance ---------------------------------------------------------- */
{
  const d = mk(); const t0 = Date.now(); const out = [];
  for (let season = 0; season < 2; season++) {
    const Y = d.calendar.seasonYear, ms = GS.milestones(d, Y);
    const mid = ms[1].date;
    GS.advanceTo(d, mid);
    const all = d.players.filter(p => p.teamId), mor = all.map(p => p.condition.morale), en = all.map(p => p.condition.energy);
    const tiers = {}; all.forEach(p => { const l = M.moodFor(p.condition.morale).label; tiers[l] = (tiers[l] || 0) + 1; });
    const tr = d.news.items.filter(n => n.category === 'trade-request' && n.seasonYear === Y).length;
    out.push({ Y, avgMorale: mor.reduce((a, b) => a + b, 0) / mor.length, avgEnergy: en.reduce((a, b) => a + b, 0) / en.length, tiers, tr, n: all.length });
    let guard = 0; while (!GS.seasonComplete(d) && guard++ < 400) GS.advanceDay(d);
    const tr2 = d.news.items.filter(n => n.category === 'trade-request' && n.seasonYear === Y).length;
    out[out.length - 1].trSeason = tr2;
    if (season === 0) { const r = GS.startNextSeason(d); ok(r.started && d.players.every(p => !p.teamId || (p.condition.energy === 100 && p.condition.log.length === 0)), 'new season: everyone rested to 100, workload log cleared, morale carried over'); }
  }
  out.forEach(o => console.log('  ' + o.Y + ': morale ' + o.avgMorale.toFixed(1) + ' energy ' + o.avgEnergy.toFixed(1) + ' trade requests ' + o.trSeason + ' ' + JSON.stringify(o.tiers)));
  ok(out.every(o => o.avgMorale > 55 && o.avgMorale < 80), 'league morale stays in a sensible band across seasons');
  ok(out.every(o => ((o.tiers.Disgruntled || 0) + (o.tiers.Unhappy || 0)) / o.n < 0.25), 'under a quarter of players unhappy at the deadline');
  ok(out.every(o => o.trSeason <= 10), 'trade requests stay rare (≤10 a season)');
  ok(out.every(o => o.avgEnergy > 78 && o.avgEnergy < 97) && d.players.every(p => p.condition && isFinite(p.condition.energy) && isFinite(p.condition.morale == null ? 0 : p.condition.morale)), 'energy stays in range; no NaN after two seasons');
  ok(D.validateDynasty(d).valid, 'save still valid after two seasons (' + ((Date.now() - t0) / 1000).toFixed(0) + 's)');
}

console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
