#!/usr/bin/env node
/* Player Comparisons (scripts/player-compare.js, HDPlayerCompare). Checks:
   - every pool resolves: active, free agent, retired (through HDRetirement.retire); unknown ids don't;
     search filters (name with accents folded, status, team, position, age) and never offers the other side;
   - a season sample is exactly the Stats section's row (HDLeagueStats.table) in every mode; a career is
     cumulative totals ÷ games from the career stints (not an average of season averages); last-N games are
     the kept box scores, recounted here independently; missing samples are null, never zero;
   - stats a sample can't support are null (career per 100, +/-, on-court ratings; last-N team-context rates);
   - advantage polarity: lower-is-better (TOV, TOV%, DefRtg), neutral volume / role / age / salary;
     displayed ties read as ties;
   - strengths and weaknesses respect the role (no center is marked down for playmaking, no guard for
     interior defense or rebounding); written observations never declare a better player overall;
   - retired players carry no potential and say their ratings are at retirement;
   - nothing reads or writes the save beyond looking: the save is unchanged after every call.
   node tools/validate-player-compare.js [days=30] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var G = require(R + '/scripts/game-sim.js');
var Season = require(R + '/scripts/season.js');
var LS = require(R + '/scripts/league-stats.js');
var CS = require(R + '/scripts/career-stats.js');
var Log = require(R + '/scripts/game-log.js');
var Ret = require(R + '/scripts/retirement.js');
var PC = require(R + '/scripts/player-compare.js');
var DAYS = Number(process.argv[2]) || 30;

var fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  ok   ' : '  FAIL ') + msg); if (!c) fails++; }
function near(a, b) { return a == null && b == null || (a != null && b != null && Math.abs(a - b) < 1e-9); }

var save = D.createDynasty({ leagueName: 'Compare Check', gmName: 'Compare Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'player-compare-1' }, F, new Date('2026-01-01T00:00:00Z'));
var Y = save.calendar.seasonYear;
var first = save.schedule.seasons[Y].games.filter(function (g) { return g.phase === 'regular'; })[0].date;
G.advanceTo(save, Season.addDays(first, DAYS));
// one retirement, through the real path (a free agent, so no roster changes)
var leaver = save.freeAgents.slice().sort(function (a, b) { return b.age - a.age; })[0];
Ret.retire(save, leaver, save.calendar.currentDate, { seasonYear: Y });
var before = JSON.stringify(save);

var active = save.players.filter(function (p) { return p.teamId; }).sort(function (a, b) { return b.overall - a.overall; });
var star = active[0], other = active.filter(function (p) { return p.position === 'C' && p.id !== star.id; })[0];
var fa = save.freeAgents[0];

/* --- players ----------------------------------------------------------------------- */
ok(PC.find(save, star.id).status === 'active' && PC.find(save, fa.id).status === 'free-agent' && PC.find(save, leaver.id).status === 'retired', 'active players, free agents and retired players all resolve by id');
ok(PC.find(save, 'nobody') === null && PC.header(save, 'nobody') === null, 'an unknown id resolves to nothing');
var all = PC.search(save, { limit: 9999 });
ok(all.total === save.players.length + save.freeAgents.length + save.retiredPlayers.length, 'search covers every pool (' + all.total + ' players)');
ok(!PC.search(save, { exclude: star.id, limit: 9999 }).rows.some(function (r) { return r.id === star.id; }), 'the other side’s player is never offered');
ok(PC.search(save, { status: 'retired', limit: 9999 }).rows.every(function (r) { return r.status === 'retired'; }) && PC.search(save, { status: 'retired' }).total === save.retiredPlayers.length, 'the status filter keeps one pool');
var pos = PC.search(save, { position: 'PG', limit: 9999 }).rows, team = PC.search(save, { teamId: star.teamId, status: 'active', limit: 9999 }).rows;
ok(pos.length && pos.every(function (r) { return r.position === 'PG'; }) && team.length === save.players.filter(function (p) { return p.teamId === star.teamId; }).length, 'position and team filters');
var ages = PC.search(save, { minAge: 25, maxAge: 28, limit: 9999 }).rows;
ok(ages.length && ages.every(function (r) { return r.age >= 25 && r.age <= 28; }), 'the age range filter');
var nm = star.lastName.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
ok(PC.search(save, { q: nm }).rows.some(function (r) { return r.id === star.id; }), 'name search ignores case and accents');

/* --- header / biography ------------------------------------------------------------- */
var hR = PC.header(save, leaver.id), hS = PC.header(save, star.id);
ok(hR.potential === null && /at retirement/.test(hR.ratingsNote) && hR.overall === leaver.overall, 'a retired player shows final ratings, no potential, labelled at retirement');
ok(hS.potential === star.potential && hS.team && hS.team.id === star.teamId && hS.teamIsCurrent, 'an active player’s header: team, OVR and POT');
var bio = PC.biography(save, star.id);
ok(bio.every(function (r) { return r.value === null || (typeof r.value === 'string' && r.value.indexOf('undefined') === -1 && r.value.indexOf('NaN') === -1); }), 'biography rows are text or null (shown —), never undefined');
ok(bio.filter(function (r) { return r.id === 'hometown' || r.id === 'position2'; }).every(function (r) { return r.value === null; }), 'hometown and secondary position (not recorded) stay unavailable');

/* --- statistics --------------------------------------------------------------------- */
var s = PC.stats(save, star.id, { period: 'season', season: Y, comp: 'regular' });
var same = ['perGame', 'totals', 'per36', 'per100'].every(function (m) {
  var row = LS.table(save, { view: 'players', category: 'traditional', mode: m, year: Y, type: 'regular' }).rows.filter(function (r) { return r.id === star.id; })[0];
  return Object.keys(row.v).every(function (k) { return k === 'efg' || near(row.v[k], s.modes[m][k]) || row.v[k] === s.modes[m][k]; });
});
ok(same, 'a season sample is the Stats section’s row in every mode (per game, totals, per 36, per 100)');
var adv = LS.table(save, { view: 'players', category: 'advanced', mode: 'perGame', year: Y, type: 'regular' }).rows.filter(function (r) { return r.id === star.id; })[0];
ok(['per', 'ts', 'usg', 'ws', 'bpm', 'offRtg', 'defRtg'].every(function (k) { return near(adv.v[k], s.modes.advanced[k]); }), 'advanced values are the Stats section’s');
ok(s.games === s.modes.totals.gp && s.games > 0 && near(s.minutes, s.modes.totals.min), 'the sample states its games and minutes');

var stints = save.careerStats.players[star.id].filter(function (x) { return x.competition === 'regular' && x.g > 0; });
var c = PC.stats(save, star.id, { period: 'career', comp: 'regular' });
var g = stints.reduce(function (a, x) { return a + x.g; }, 0), pts = stints.reduce(function (a, x) { return a + CS.line(save.careerStats, [x]).totals.pts; }, 0);
ok(c.games === g && near(c.modes.totals.pts, pts) && near(c.modes.perGame.pts, pts / g), 'a career is cumulative totals ÷ games from the stints (' + g + ' games)');
ok(c.modes.perGame.pm === null && Object.keys(c.modes.per100).length === 0 && c.modes.advanced.offRtg === null && c.modes.advanced.defRtg === null, 'career per 100, +/- and on-court ratings are unavailable, not zero');
var pi = PC.stats(save, star.id, { period: 'career', comp: 'play-in' });
ok(pi.games === 0 && /Play-In/.test(pi.note), 'career Play-In says it isn’t kept separately');

var l5 = PC.stats(save, star.id, { period: 'last5', comp: 'regular' });
var recs = Object.keys(save.gameLog.games).map(function (k) { return save.gameLog.games[k]; }).filter(function (r) { return r.box && r.phase === 'regular'; })
  .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id < b.id ? -1 : 1); });
var mine = [];
recs.forEach(function (r) { [0, 1].forEach(function (t) { Log.statLines(r, t).forEach(function (l) { if (l.playerId === star.id && l.mp > 0) mine.push(l); }); }); });
var last = mine.slice(-5), lp = last.reduce(function (a, l) { return a + 2 * (l.fg - l.tp) + 3 * l.tp + l.ft; }, 0), lr = last.reduce(function (a, l) { return a + l.orb + l.drb; }, 0);
ok(l5.games === 5 && near(l5.modes.totals.pts, lp) && near(l5.modes.totals.reb, lr) && near(l5.modes.perGame.pts, lp / 5), 'last 5 games recount the kept box scores (' + lp + ' points, ' + lr + ' rebounds)');
ok(l5.modes.advanced.per == null && l5.modes.advanced.usg == null && l5.modes.advanced.ws == null && l5.modes.advanced.ts != null && Object.keys(l5.modes.per100).length === 0, 'last-N: box-score rates only; team-context rates and per 100 unavailable');
var none = PC.stats(save, star.id, { period: 'season', season: Y, comp: 'playoffs' });
ok(none.games === 0 && Object.keys(none.modes.perGame).length === 0, 'a sample with no games has no values (never zeros)');
var lN = PC.stats(save, star.id, { period: 'last20', comp: 'preseason' });
ok(lN.games === 0 || lN.games <= 20, 'a short competition gives what it has');

/* --- advantages --------------------------------------------------------------------- */
function col(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }
ok(col(PC.TRAD, 'tov').better === 'low' && col(PC.ADV, 'tovPct').better === 'low' && col(PC.ADV, 'defRtg').better === 'low', 'turnovers, TOV% and DefRtg: lower is better');
ok(['gp', 'gs', 'min', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'twoPm', 'twoPa', 'pf'].every(function (k) { return col(PC.TRAD, k).better === null; }) && ['usg', 'tpar', 'min'].every(function (k) { return col(PC.ADV, k).better === null; }),
  'volume, minutes, fouls, usage and 3PA rate are never advantages');
ok(PC.edge(col(PC.TRAD, 'tov'), 2.1, 3.4) === 'a' && PC.edge(col(PC.TRAD, 'pts'), 20, 25) === 'b' && PC.edge(col(PC.TRAD, 'pts'), 20, 20) === 'tie', 'edge: low and high polarity, ties');
ok(PC.edge(col(PC.TRAD, 'pts'), null, 20) === null && PC.edge(col(PC.ADV, 'usg'), 30, 20) === null, 'edge: nothing when a value is missing or the stat is neutral');
var ov = PC.overview(save, star.id, other.id);
ok(['age', 'height', 'weight', 'salary', 'position', 'expires', 'cG'].every(function (k) { return col(ov.rows, k).better === null; }), 'overview: age, size, salary and contract are descriptions, not advantages');

/* --- analysis ----------------------------------------------------------------------- */
var bad = [];
active.forEach(function (p) {
  var pr = PC.profile(save, p.id);
  pr.weaknesses.forEach(function (w) { if ((PC.ROLE[p.position] || {})[w.id] === 0) bad.push(p.position + ' ' + w.id); });
});
ok(bad.length === 0, 'no weakness is claimed where the position doesn’t need the skill (' + active.length + ' players' + (bad.length ? ': ' + bad.slice(0, 5).join(', ') : '') + ')');
ok(active.some(function (p) { return PC.profile(save, p.id).strengths.length; }) && active.some(function (p) { return PC.profile(save, p.id).weaknesses.length; }), 'profiles find strengths and weaknesses');
var words = active.slice(0, 40).map(function (p, i) { var o = PC.observations(save, p.id, active[(i + 7) % active.length].id); return [o.summary].concat(o.style, o.notes).join(' '); }).join(' ');
ok(!/better overall|best player|is better than|superior/i.test(words), 'observations never declare one player better overall');
ok(PC.tendencies(save, star.id).groups.every(function (gr) { return gr.rows.every(function (r) { return !('better' in r); }); }), 'tendencies carry no better / worse');
var rt = PC.ratings(save, star.id);
ok(rt.groups.length === 7 && rt.groups[6].id === 'mental' && rt.groups.reduce(function (a, gr) { return a + gr.rows.length; }, 0) === 24, 'ratings: the six attribute groups and Mental (24 ratings)');

ok(JSON.stringify(save) === before, 'the save is unchanged after every call');
console.log('\n' + (checks - fails) + '/' + checks + ' checks passed');
process.exit(fails ? 1 : 0);
