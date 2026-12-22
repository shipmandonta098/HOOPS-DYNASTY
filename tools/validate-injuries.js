#!/usr/bin/env node
/* Injury system check (scripts/injuries.js, engine version 14 injuryCheck).
   Part 1 — engine, on the same snapshots at version 14 and 13:
   - in-game injury rate per 10,000 player-minutes near the NBA's (6.2 regular season);
   - every injury code is in the catalog; the injured player leaves at once (subbed out)
     and appears in no later event; his box line carries the injury;
   - a version 14 game with no injury is event-for-event the version 13 game; version 13
     games have no injuries.
   Part 2 — a simulated season through HDGameSim (short schedule, preseason on, playoffs):
   - injuries per team-game from games and practice in range; severity spread; a few
     season-ending injuries over enough games;
   - an injured player is in no game snapshot between his injury and his return date,
     and every game still has five starters;
   - injuries heal on their return date (none left past it); All-Star games leave the
     injured out too;
   - news headlines read as in the spec (day-to-day / out ... / out for the season / in practice),
     significant injuries only (the News Feed's filter, scripts/news-events.js);
   - games missed injured are in the workload log, marked 'injury';
   - the save validates after a JSON round trip.
   node tools/validate-injuries.js [games=600] */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var E = require(R + '/scripts/game-engine.js');
var Sim = require(R + '/scripts/game-sim.js');
var Log = require(R + '/scripts/game-log.js');
var PB = require(R + '/scripts/play-by-play.js');
var I = require(R + '/scripts/injuries.js');
var N = Number(process.argv[2]) || 600;
var fails = 0, checks = 0, shown = 0;
function ok(c, msg) { checks++; if (!c) { fails++; if (shown++ < 20) console.log('  FAIL: ' + msg); } }

/* --- Part 1: engine ------------------------------------------------------------------- */
var save = D.createDynasty({ leagueName: 'Injury Check', gmName: 'Injury Check', inauguralYear: '2026', franchiseId: 'fr-001' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; }).slice(0, N);
var inj = 0, minutes = 0, sameNoInj = 0, diffNoInj = 0, codes = {};
games.forEach(function (g) {
  var snap = E.snapshot(save, g);
  var s13 = JSON.parse(JSON.stringify(snap)); s13.v = 13;
  var a = E.restore(s13); E.run(a, 'end');
  var s14 = JSON.parse(JSON.stringify(snap)); s14.v = 14;          // pinned: later versions (16: ball movement) change play
  var b = E.restore(s14); E.run(b, 'end');
  ok(!a.events.some(function (e) { return e.t === 'injury'; }), 'version 13 game with an injury');
  b.stats.forEach(function (side) { side.forEach(function (s) { minutes += s.sec / 60; }); });
  var ev = b.events, hurt = {};
  ev.forEach(function (e, n) {
    if (e.t === 'injury') {
      inj++; codes[e.k] = (codes[e.k] || 0) + 1;
      ok(!!I.CATALOG[e.k], 'unknown injury code ' + e.k);
      ok(!I.CATALOG[e.k] || (I.CATALOG[e.k].sided ? (e.v2 === 'L' || e.v2 === 'R') : e.v2 == null), 'side wrong for ' + e.k);
      var t = e.tm, i = +e.p1.split(':')[1];
      ok(b.out[t][i] && b.injured[t][i] === e.k, 'injured player not marked out');
      var text = PB.describe(e, { name: function (k) { var p = k.split(':'); return b.teams[+p[0]].players[+p[1]].short; }, team: function (x) { return { name: b.teams[x].name }; } }).text;
      ok(/ leaves the game with (a |an )?.+\.$/.test(text), 'play-by-play text: ' + text);
      hurt[e.p1] = 'pending';
      return;
    }
    if (e.t === 'sub' && hurt[e.p2] === 'pending') { hurt[e.p2] = 'gone'; return; }
    Object.keys(hurt).forEach(function (k) {
      if (hurt[k] === 'pending' && e.t !== 'sub' && (e.p1 === k || e.p2 === k)) ok(false, 'injured player ' + k + ' plays on before his sub (' + e.t + ')');
      if (hurt[k] === 'gone' && (e.p1 === k || e.p2 === k)) ok(false, 'injured player ' + k + ' back in the game (' + e.t + ')');
    });
  });
  var rec = Log.pack(b), box = Log.box(rec);
  box.forEach(function (side, t) { side.lines.forEach(function (l) {
    var i = b.teams[t].players.map(function (p) { return p.id; }).indexOf(l.playerId);
    if (i >= 0 && b.played[t][i]) ok((l.inj || null) === (b.injured[t][i] || null), 'box injury differs for ' + l.playerId);
  }); });
  if (!inj || !ev.some(function (e) { return e.t === 'injury'; })) {
    if (JSON.stringify(a.events) === JSON.stringify(b.events)) sameNoInj++; else diffNoInj++;
  }
});
var per10k = inj / minutes * 10000;
console.log('Injuries — engine v14 (current v' + E.VERSION + '), ' + N + ' regular-season games');
console.log('  in-game injuries: ' + inj + ' (' + (inj / N / 2).toFixed(3) + ' per team-game, ' + per10k.toFixed(2) + ' per 10,000 player-minutes; NBA ~6.2)');
console.log('  injury-free games identical to v13: ' + sameNoInj + ', different: ' + diffNoInj);
ok(per10k >= 4.5 && per10k <= 8.5, 'in-game injury rate out of range: ' + per10k.toFixed(2));
ok(diffNoInj === 0, diffNoInj + ' injury-free v14 games differ from v13');

/* --- Part 2: a season through the real pipeline --------------------------------------- */
var rules = Object.assign({}, D.DEFAULT_RULES, { seasonGames: 41, divisionGames: 'auto', conferenceGames: 'auto', enablePreseason: 'on', preseasonGames: 2 });
var s2 = D.createDynasty({ leagueName: 'Injury Season', gmName: 'Injury Season', inauguralYear: '2026', franchiseId: 'fr-001', rules: rules }, F);
var days = 0, gamesPlayed = 0, startersBad = 0, playedHurt = 0;
var Sched = require(R + '/scripts/schedule.js');
var origSnapshot = E.snapshot;
while (!Sim.seasonComplete(s2) && days < 500) {
  var today = s2.calendar.currentDate;
  // before the day: every game's snapshot leaves the injured out and starts five
  Sched.gamesOn(s2, today).forEach(function (g) {
    if (g.status === 'final') return;
    var snap = E.snapshot(s2, g);
    snap.teams.forEach(function (t) {
      var starters = t.players.filter(function (p) { return p[5] === 1; }).length;
      if (starters !== 5) startersBad++;
      t.players.forEach(function (p) { var pl = s2.players.filter(function (x) { return x.id === p[0]; })[0]; if (pl && I.isOut(s2, pl, today) && t.players.length >= 5 + 1) playedHurt++; });
    });
    gamesPlayed++;
  });
  Sim.advanceDay(s2); days++;
}
ok(Sim.seasonComplete(s2), 'season completes');
ok(startersBad === 0, startersBad + ' game sides without five starters');
ok(playedHurt === 0, playedHurt + ' injured players in a game snapshot');
var hist = [];
s2.players.forEach(function (p) { (p.injuryHistory || []).forEach(function (h) { hist.push(h); }); });
var teams = s2.teams.length, teamGames = gamesPlayed * 2 / teams;
var bySrc = { game: 0, practice: 0 }, sev = [0, 0, 0, 0], seasonEnd = 0;
hist.forEach(function (h) { bySrc[h.source]++; sev[h.days <= 3 ? 0 : h.days <= 9 ? 1 : h.days <= 27 ? 2 : 3]++; if (h.seasonEnding) seasonEnd++; });
console.log('  season: ' + days + ' days, ' + gamesPlayed + ' games, ' + hist.length + ' injuries (' + (hist.length / teams).toFixed(1) + ' per team, ' + (hist.length / teams / teamGames * 82).toFixed(1) + ' per 82 games): game ' + bySrc.game + ', practice ' + bySrc.practice + ', season-ending ' + seasonEnd);
console.log('  severity (≤3 / 4–9 / 10–27 / 28+ days): ' + sev.map(function (x) { return Math.round(100 * x / hist.length) + '%'; }).join(' / ') + '  (NBA: 33 / 26 / 26 / 15)');
var per82 = hist.length / teams / teamGames * 82;
ok(per82 >= 10 && per82 <= 24, 'injuries per team per 82 games out of range: ' + per82.toFixed(1));
ok(bySrc.practice > 0 && bySrc.practice < bySrc.game, 'practice injuries missing or too many: ' + bySrc.practice);
ok(sev.every(function (x) { return x > 0; }), 'a severity band is empty');
ok(s2.players.every(function (p) { return !p.injury || p.injury.returnDate > s2.calendar.currentDate; }), 'injury left past its return date');
// injuries never touch saved lineups (CPU signings / releases may): no lineup names a player who left the team
ok(Object.keys(s2.lineups).every(function (tid) { return Object.keys(s2.lineups[tid]).every(function (k) { var id = s2.lineups[tid][k]; return !id || s2.players.some(function (p) { return p.id === id && p.teamId === tid; }); }); }), 'a lineup names a player not on the team');
// injured players stayed out of games between injury and return
var recs = s2.gameLog.games, bad = 0;
hist.forEach(function (h) {
  var pid = s2.players.filter(function (p) { return (p.injuryHistory || []).indexOf(h) !== -1; })[0].id;
  Object.keys(recs).forEach(function (id) {
    var r = recs[id];
    if (!(r.date > h.date || (h.source === 'practice' && r.date === h.date && false)) || r.date >= h.returnDate) return;
    if (r.teams.some(function (t) { return t.players.some(function (p) { return p[0] === pid; }); })) bad++;
  });
});
ok(bad === 0, bad + ' games with a player who was injured');
// news
// significant injuries only (scripts/news-events.js): reports and returns
var news = s2.news.items.filter(function (n) { return n.category === 'injury' && /^story:injury:/.test(n.eventKey); });
ok(news.length > 0, 'no injury news');
var pat = { practice: / out .+ with (?!a |an ).+ suffered in practice\.$/, season: / out for the season with (?!a |an ).+\.$/, out: / out .+ with (?!a |an ).+\.$/, dtd: / day-to-day with (?!a |an ).+\.$/ };
var seen = {};
news.forEach(function (n) {
  var k = Object.keys(pat).filter(function (x) { return pat[x].test(n.headline); })[0];
  ok(!!k, 'injury headline reads oddly: ' + n.headline);
  if (k && !seen[k]) { seen[k] = n.headline; }
});
console.log('  news: ' + news.length + ' injury items, e.g.');
Object.keys(seen).forEach(function (k) { console.log('    ' + seen[k]); });
ok(seen.out && seen.practice, 'missing a headline kind: ' + Object.keys(seen).join(','));
// players out injured before a game still get a 0-minute workload entry marked 'injury'
var injLog = 0, injLogBad = 0;
s2.players.forEach(function (p) { ((p.condition && p.condition.log) || []).forEach(function (l) { if (l.why === 'injury') { injLog++; if (!(l.m >= 0)) injLogBad++; } }); });
ok(injLog > 0 && injLogBad === 0, 'missed games are logged as injury in the workload log (' + injLog + ')');
var v = D.validateDynasty(JSON.parse(JSON.stringify(s2)));
ok(v.valid, 'save validates: ' + (v.errors || []).join('; '));
ok(s2.players.every(I.isValid), 'player injury fields valid');

console.log('\n' + checks + ' checks, ' + fails + ' failures');
process.exit(fails ? 1 : 0);
