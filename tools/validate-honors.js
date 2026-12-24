#!/usr/bin/env node
/* Validates HDHonors (scripts/honors.js): Player of the Week, Player of the Month, Rookie of the Month.
     A periods: weeks run Monday–Sunday inside the regular season, short opening/closing stretches merge,
       months are calendar months (small edge months merge), every regular-season game is in exactly one
       week and one month, no gaps or overlaps
     B a full season through advanceDay: every period × award × conference announced once, the day after
       it ends, during the regular season only; ids unique; one news story (Awards) per honor
     C period stats only: a winner's numbers equal independent sums of the period's box-score lines;
       the winner is the top of the ranking; eligibility holds (POTW games, monthly participation,
       ROTM rookies only); no positional terms in the score
     D a traded player: games added across both teams once, the team games counted per stint, the honor
       goes to the last team
     E structure: league-wide when the rule says so or the league has one conference; conference names are
       read from the league (a renamed conference is used from then on; stored honors keep the old name);
       a type turned off gives nothing; a period nobody qualifies for gives no honor
     F persistence: processing again, reloading (JSON round trip) and re-running never duplicate or change
       an honor; the same league gives the same winners; import validation accepts the store
     G existing saves: a schema-47 save migrates with no invented past winners; backfill decides the
       earlier periods once, on request
     H ticker: honors are importance 2 (ticker) by default, kept out of the ticker when the rule is off
     I careers: Career Accolades count every honor (several a season); counts survive a trade and
       retirement; franchise lists credit the team at the time; the Hall of Fame adds a small, capped
       weight (no more than CONFIG.periodicCap) on top of the season awards
   Usage: node tools/validate-honors.js [seed]
*/
'use strict';
var SEED = Number(process.argv[2]) || 1, seedState = SEED;
Math.random = function () { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var S = require('../scripts/schedule.js');
var Sn = require('../scripts/season.js');
var Log = require('../scripts/game-log.js');
var Aw = require('../scripts/awards.js');
var T = require('../scripts/trades.js');
var N = require('../scripts/news.js');
var H = require('../scripts/honors.js');
var RP = require('../scripts/retired-players.js');
var HOF = require('../scripts/hall-of-fame.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) fails++; }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
// advance until the first week's honors are out
function toFirstWeek(x) { var wk = H.periods(x, x.calendar.seasonYear, 'week')[0]; while (x.calendar.currentDate <= wk.end) G.advanceDay(x); }
function near(a, b, e) { return a == null && b == null || Math.abs(a - b) <= (e || 0.051); }

var t0 = Date.now();
var base = D.createDynasty({ leagueName: 'Honors League', gmName: 'Val', inauguralYear: '2026', franchiseId: 'fr-004', seed: 'honors-' + SEED }, F);   // a fixed seed: the default is the save id, which has the clock in it
var Y = base.calendar.seasonYear;
var regular = S.games(base, Y).filter(function (g) { return g.phase === 'regular'; });

console.log('A) periods');
(function () {
  var W = H.periods(base, Y, 'week'), M = H.periods(base, Y, 'month');
  var first = regular.reduce(function (a, g) { return g.date < a ? g.date : a; }, '9999'), last = regular.reduce(function (a, g) { return g.date > a ? g.date : a; }, '');
  ok(W.length >= 20 && M.length >= 5, W.length + ' weeks, ' + M.length + ' months');
  ok(W[0].start === first && W[W.length - 1].end === last && M[0].start === first && M[M.length - 1].end === last, 'periods span opening night to the last regular-season day');
  var mid = W.slice(1, -1);
  var asb = S.season(base, Y).calendar.allStar;
  function hasBreak(p) { return asb && !(p.end < asb.start || p.start > asb.end); }
  ok(mid.every(function (p) { return Sn.weekday(p.start) === 1 && Sn.weekday(p.end) === 0 && (Sn.daysBetween(p.start, p.end) === 6 || (hasBreak(p) && Sn.daysBetween(p.start, p.end) === 13)); }),
    'inner weeks are Monday–Sunday (a week the All-Star break leaves with under 4 game days joins the next' + (mid.some(function (p) { return Sn.daysBetween(p.start, p.end) === 13; }) ? ': ' + mid.filter(function (p) { return Sn.daysBetween(p.start, p.end) === 13; })[0].label : '') + ')');
  ok(Sn.weekday(W[0].end) === 0 && Sn.daysBetween(W[0].start, W[0].end) + 1 >= H.CONFIG.minDays, 'opening week ends on a Sunday and is at least ' + H.CONFIG.minDays + ' days');
  ok(Sn.daysBetween(W[W.length - 1].start, W[W.length - 1].end) + 1 >= H.CONFIG.minDays, 'closing week is at least ' + H.CONFIG.minDays + ' days');
  function cover(list) {
    var seen = {};
    list.forEach(function (p) { p.games.forEach(function (id) { seen[id] = (seen[id] || 0) + 1; }); });
    var contiguous = list.every(function (p, i) { return i === 0 || p.start > list[i - 1].end; });
    return regular.every(function (g) { return seen[g.id] === 1; }) && Object.keys(seen).length === regular.length && contiguous;
  }
  ok(cover(W), 'every regular-season game is in exactly one week, weeks in order without overlap');
  ok(cover(M), 'every regular-season game is in exactly one month');
  ok(M.every(function (p) { var a = Sn.parseDate(p.start), b = Sn.parseDate(p.end); return (a.day === 1 || p.start === first) && (b.day === Sn.daysInMonth(b.year, b.month) || p.end === last); }), 'months follow calendar months');
  ok(M.every(function (p) { return /^[A-Z][a-z]+(–[A-Z][a-z]+)? \d{4}$/.test(p.label); }) && /^Week of /.test(W[3].label), 'labels: "' + M[0].label + '", "' + W[3].label + '"');
  // merging: a 3-day opening and a 2-day finish
  var s2 = clone(base), g2 = S.games(s2, Y).filter(function (g) { return g.phase === 'regular'; });
  var monday = W[2].start;                    // move every game before week 3 to the Friday–Sunday before it, the last week's to Mon–Tue
  var th = Sn.addDays(monday, -3);        // Friday–Sunday
  g2.forEach(function (g, i) { if (g.date < monday) g.date = Sn.addDays(th, i % 3); });
  var lastMon = W[W.length - 1].start;
  g2.forEach(function (g) { if (g.date >= lastMon) g.date = Sn.addDays(lastMon, g.id.length % 2); });
  var W2 = H.periods(s2, Y, 'week');
  ok(W2[0].start === th && W2[0].end === Sn.addDays(monday, 6), 'a 3-day opening joins the next full week (' + W2[0].start + ' – ' + W2[0].end + ')');
  ok(W2[W2.length - 1].end === Sn.addDays(lastMon, 1) && W2[W2.length - 1].start === W[W.length - 2].start, 'a 2-day finish joins the previous week');
})();

console.log('B) a full season through advanceDay (with a trade mid-week)');
var s = clone(base), trade = null, weekly = H.periods(s, Y, 'week');
var tradeDay = Sn.addDays(weekly[4].start, 2);     // a Wednesday
var newsBefore = (s.news.items || []).length, phases = {};
(function () {
  var n = 0;
  while (s.calendar.phase !== 'playoffs' && n < 260) {
    if (s.calendar.currentDate === tradeDay && !trade) {
      var C = T.context(s), teams = s.teams.filter(function (t) { return t.id !== s.userTeamId; });
      function top(tid) { return s.players.filter(function (p) { return p.teamId === tid; }).sort(function (a, b) { return b.overall - a.overall; }); }
      outer: for (var i = 0; i < teams.length; i++) for (var j = i + 1; j < teams.length; j++) {
        var A = top(teams[i].id), B = top(teams[j].id);
        for (var a = 0; a < 3; a++) for (var b = 0; b < 3; b++) {
          var deal = T.makeDeal(teams[i].id, teams[j].id, [{ kind: 'player', id: A[a].id }], [{ kind: 'player', id: B[b].id }]);
          if (T.validate(s, deal, C).ok) { var r = T.execute(s, deal, { source: 'test' }); if (r.completed) { trade = { pid: A[a].id, from: teams[i].id, to: teams[j].id, date: s.calendar.currentDate }; break outer; } }
        }
      }
    }
    var before = s.honors.items.length;
    G.advanceDay(s); n++;
    if (s.honors.items.length > before) phases[s.calendar.phase] = (phases[s.calendar.phase] || 0) + 1;
  }
  console.log('    ' + n + ' days in ' + Math.round((Date.now() - t0) / 1000) + ' s; trade: ' + (trade ? trade.pid + ' ' + trade.from + ' → ' + trade.to + ' on ' + trade.date : 'none'));
  var W = H.periods(s, Y, 'week'), M = H.periods(s, Y, 'month'), confs = s.league.conferences.length;
  var items = s.honors.items, by = {};
  items.forEach(function (h) { by[h.type] = (by[h.type] || 0) + 1; });
  ok(by.POTW === W.length * confs, 'Player of the Week: ' + by.POTW + ' (' + W.length + ' weeks × ' + confs + ' conferences)');
  ok(by.POTM === M.length * confs, 'Player of the Month: ' + by.POTM + ' (' + M.length + ' months × ' + confs + ')');
  ok(by.ROTM >= M.length && by.ROTM <= M.length * confs, 'Rookie of the Month: ' + by.ROTM);
  var ids = items.map(function (h) { return h.id; });
  ok(new Set(ids).size === ids.length, 'honor ids unique');
  ok(items.every(function (h) { return h.announced === Sn.addDays(h.end, 1); }), 'each announced the day after its period ends');
  ok(Object.keys(phases).every(function (p) { return p === 'regular-season' || p === 'playoffs'; }) && items.every(function (h) { return h.end <= regular.reduce(function (a, g) { return g.date > a ? g.date : a; }, ''); }), 'regular season only (announced in: ' + Object.keys(phases).join(', ') + ')');
  var stories = s.news.items.filter(function (x) { return x.honorId; });
  ok(stories.length === items.length && stories.every(function (x) { return x.category === 'award' && x.feed === 'awards'; }), 'one Awards news story per honor (' + stories.length + ')');
  ok(stories.every(function (x) { var h = items.filter(function (i) { return i.id === x.honorId; })[0]; return h && x.headline === H.headline(h) && x.date === h.announced; }), 'headline "' + stories[0].headline + '"');
  ok(stories.every(function (x) { return !/[“”"]/.test(x.body + (x.details || []).join('')); }), 'articles have no quotes');
  ok(items.every(function (h) { return h.conferenceName === (s.league.conferences.filter(function (c) { return c.id === h.conferenceId; })[0] || {}).name; }), 'conference names from the league (' + s.league.conferences.map(function (c) { return c.name; }).join(', ') + ')');
  ok(D.validateDynasty(s).valid, 'the save validates');
})();

console.log('C) period stats only, eligibility');
(function () {
  var items = s.honors.items, W = H.periods(s, Y, 'week'), M = H.periods(s, Y, 'month');
  var bad = [];
  items.forEach(function (h) {
    var p = (h.type === 'POTW' ? W : M).filter(function (x) { return x.key === h.periodKey; })[0];
    var pts = 0, reb = 0, ast = 0, gp = 0, fga = 0, fta = 0;
    p.games.forEach(function (gid) {
      var rec = Log.get(s, gid); if (!rec) return;
      Log.box(rec).forEach(function (side) { side.lines.forEach(function (l) { if (l.playerId === h.playerId && l.played && l.sec > 0) { gp++; pts += l.pts; reb += l.reb; ast += l.ast; fga += l.fga; fta += l.fta; } }); });
    });
    var ts = fga + 0.44 * fta ? pts / (2 * (fga + 0.44 * fta)) : null;
    if (gp !== h.stats.gp || !near(pts / gp, h.stats.pts) || !near(reb / gp, h.stats.reb) || !near(ast / gp, h.stats.ast) || !near(ts, h.stats.ts, 0.0006)) bad.push(h.id);
  });
  ok(!bad.length, 'every honor’s GP, PPG, RPG, APG, TS% equal box-score sums over the period (' + items.length + ' checked) ' + bad.slice(0, 3).join(' '));
  var set = H.settings(s);
  ok(items.filter(function (h) { return h.type === 'POTW'; }).every(function (h) { return h.stats.gp >= set.weekGames; }), 'Player of the Week: at least ' + set.weekGames + ' games');
  ok(items.filter(function (h) { return h.type !== 'POTW'; }).every(function (h) { return h.stats.gp >= Math.ceil(set.minShare * h.stats.teamGp - 1e-9); }), 'monthly: at least ' + Math.round(set.minShare * 100) + '% of the team’s games');
  ok(items.filter(function (h) { return h.type === 'ROTM'; }).every(function (h) { return Aw.isRookie(s, h.playerId, Y); }), 'Rookie of the Month: first-year players only');
  // the winner tops the ranking; the season-average leader isn't automatically it
  var p = W[6], ev = H.evaluate(s, Y, p, 'POTW');
  ok(ev.groups.every(function (g) { var h = H.list(s, { periodKey: p.key, type: 'POTW', conferenceId: g.conferenceId })[0]; return h && g.winner && h.playerId === g.winner.pid; }), 'the stored winner is the top of the period ranking');
  ok(ev.groups.every(function (g) { return g.ranked.every(function (r, i) { return i === 0 || g.ranked[i - 1].score >= r.score; }); }), 'rankings ordered by score');
  ok(Object.keys(H.CONFIG.weights.POTW).every(function (k) { return ['pts', 'reb', 'ast', 'stocks', 'tov', 'ts', 'gmsc', 'pm', 'team'].indexOf(k) !== -1; }), 'no position terms in the weights');
  ok(H.CONFIG.weights.ROTM.team < H.CONFIG.weights.POTM.team, 'team success weighs less for Rookie of the Month');
  // a non-qualifier: someone with one game in a week is never ranked
  var one = ev.rows.filter(function (r) { return r.gp === 1; })[0];
  ok(!one || ev.groups.every(function (g) { return g.ranked.indexOf(one) === -1; }), 'one-game players are not eligible for Player of the Week');
  // positions (information: the season awards have the same pattern)
  var pos = {}, all = s.players.concat(s.freeAgents || []);
  items.forEach(function (h) { var pl = all.filter(function (x) { return x.id === h.playerId; })[0]; var k = pl ? pl.position : '?'; pos[k] = (pos[k] || 0) + 1; });
  console.log('    winners by position: ' + JSON.stringify(pos));
})();

console.log('D) a traded player');
(function () {
  if (!trade) { ok(false, 'no trade could be made for the test'); return; }
  var W = H.periods(s, Y, 'week'), p = W.filter(function (x) { return trade.date >= x.start && trade.date <= x.end; })[0];
  var ev = H.evaluate(s, Y, p, 'POTW'), row = ev.rows.filter(function (r) { return r.pid === trade.pid; })[0];
  var games = S.games(s, Y).filter(function (g) { return g.phase === 'regular' && g.status === 'final' && g.date >= p.start && g.date <= p.end; });
  var aG = games.filter(function (g) { return (g.homeId === trade.from || g.awayId === trade.from) && g.date < trade.date; });
  var bG = games.filter(function (g) { return (g.homeId === trade.to || g.awayId === trade.to) && g.date >= trade.date; });
  var played = 0, seen = {};
  games.forEach(function (g) { var rec = Log.get(s, g.id); if (!rec) return; Log.box(rec).forEach(function (side) { side.lines.forEach(function (l) { if (l.playerId === trade.pid && l.played && l.sec > 0 && !seen[g.id]) { seen[g.id] = 1; played++; } }); }); });
  if (!row) { ok(played === 0, 'the traded player did not play that week (nothing to aggregate)'); return; }
  ok(row.gp === played, 'games added across both teams once (' + row.gp + ')');
  ok(row.teamGp === Math.max(aG.length + bG.length, row.gp), 'team games per stint: ' + aG.length + ' before + ' + bG.length + ' after = ' + row.teamGp);
  var lines = row.lines.map(function (x) { return x.teamId; });
  ok(row.teamId === (lines.indexOf(trade.to) !== -1 ? trade.to : trade.from), 'represents the last team played for (' + row.teamId + ')');
  var mm = H.periods(s, Y, 'month').filter(function (x) { return trade.date >= x.start && trade.date <= x.end; })[0];
  var mrow = H.evaluate(s, Y, mm, 'POTM').rows.filter(function (r) { return r.pid === trade.pid; })[0];
  ok(!mrow || mrow.gp <= mrow.teamGp, 'month: participation counted against both stints (' + (mrow ? mrow.gp + '/' + mrow.teamGp : '—') + ')');
})();

console.log('E) structure and rules');
(function () {
  var W = H.periods(s, Y, 'week'), p = W[5];
  var a = clone(s); a.honors.settings.scope = 'league';
  var ev = H.evaluate(a, Y, p, 'POTW');
  ok(ev.groups.length === 1 && ev.groups[0].conferenceId === null, 'league-wide when the rule says so');
  var b = clone(s); b.league.conferences = [{ id: b.league.conferences[0].id, name: 'Only', teamIds: b.teams.map(function (t) { return t.id; }) }];
  b.teams.forEach(function (t) { t.conference = b.league.conferences[0].id; });
  ok(H.evaluate(b, Y, p, 'POTW').groups.length === 1 && !H.byConference(b), 'a one-conference league gets league-wide honors');
  var c = clone(base), i; c.league.conferences[0].name = 'Atlantic Union';
  toFirstWeek(c);
  var renamed = c.honors.items.filter(function (h) { return h.conferenceId === c.league.conferences[0].id; });
  ok(renamed.length >= 1 && renamed.every(function (h) { return h.conferenceName === 'Atlantic Union'; }) && c.news.items.some(function (n) { return /Atlantic Union Player of the Week/.test(n.headline); }), 'conference names read dynamically ("Atlantic Union Player of the Week")');
  c.league.conferences[0].name = 'Renamed Again';
  ok(renamed.every(function (h) { return h.conferenceName === 'Atlantic Union'; }), 'stored honors keep the name they were given');
  var d = clone(base); d.honors.settings.enabled.ROTM = false; d.honors.settings.enabled.POTW = false;
  var m0 = H.periods(d, Y, 'month')[0]; while (d.calendar.currentDate <= m0.end) G.advanceDay(d);
  ok(d.honors.items.length > 0 && d.honors.items.every(function (h) { return h.type === 'POTM'; }), 'turned-off honors are not given (' + d.honors.items.length + ' POTM only)');
  var e = clone(base); e.honors.settings.weekGames = 4;
  var fw = H.periods(e, Y, 'week')[0];
  toFirstWeek(e);
  var maxG = 0, counts = {}; fw.games.forEach(function (id) { var g = S.get(e, id); [g.homeId, g.awayId].forEach(function (t) { counts[t] = (counts[t] || 0) + 1; maxG = Math.max(maxG, counts[t]); }); });
  var got = e.honors.items.filter(function (h) { return h.periodKey === fw.key; });
  ok(maxG < 4 ? got.length === 0 && e.honors.seasons[Y].done[fw.key + '|POTW'] : got.every(function (h) { return h.stats.gp >= 4; }), 'nobody eligible -> no honor, period still closed (opening week max ' + maxG + ' games)');
})();

console.log('F) persistence');
(function () {
  var before = JSON.stringify(s.honors.items);
  H.process(s, s.calendar.currentDate); H.process(s, Sn.addDays(s.calendar.currentDate, 3));
  ok(JSON.stringify(s.honors.items) === before, 'processing again adds and changes nothing');
  var r = JSON.parse(JSON.stringify(s));
  r.honors.seasons = clone(r.honors.seasons);
  G.advanceDay(r); H.process(r, r.calendar.currentDate);
  ok(JSON.stringify(r.honors.items) === before, 'after a reload (JSON round trip) nothing is duplicated');
  var ids = r.news.items.map(function (n) { return n.id; });
  ok(new Set(ids).size === ids.length, 'no duplicate news stories');
  // same league, same winners: replay a copy of the base 40 days
  var x = clone(base), y = clone(base);
  seedState = 7; for (var i = 0; i < 40; i++) G.advanceDay(x);
  seedState = 7; for (i = 0; i < 40; i++) G.advanceDay(y);
  ok(x.honors.items.length > 4 && JSON.stringify(x.honors.items) === JSON.stringify(y.honors.items), 'the same league gives the same honors (' + x.honors.items.length + ')');
  ok(D.validateDynasty(r).valid, 'import validation accepts the store');
  var broken = clone(r); broken.honors.items = 'x';
  ok(!D.validateDynasty(broken).valid, 'and rejects a broken one');
})();

console.log('G) existing saves');
(function () {
  var x = clone(base);
  for (var i = 0; i < 40; i++) G.advanceDay(x);
  delete x.honors; x.schemaVersion = 47;
  x.news.items = x.news.items.filter(function (n) { return !n.honorId; });
  var m = D.migrate(x);
  ok(m.schemaVersion === D.SCHEMA_VERSION && m.honors && m.honors.since === m.calendar.currentDate && m.honors.items.length === 0, 'schema 47 -> ' + D.SCHEMA_VERSION + ': tracking starts ' + m.honors.since + ', no past winners');
  var miss = H.missed(m, Y);
  ok(miss > 0, miss + ' earlier periods reported as undecided');
  for (i = 0; i < 8; i++) G.advanceDay(m);
  var early = m.honors.items.filter(function (h) { return h.end < m.honors.since; });
  ok(early.length === 0 && m.honors.items.length > 0, 'playing on announces new periods only (' + m.honors.items.length + ')');
  var added = H.backfill(m, Y);
  ok(added.length > 0 && added.every(function (h) { return h.end < m.honors.since; }), 'backfill (on request) decides the earlier periods (' + added.length + ')');
  ok(H.backfill(m, Y).length === 0 && H.missed(m, Y) === 0, 'backfill again: nothing more');
  var ids = m.honors.items.map(function (h) { return h.id; });
  ok(new Set(ids).size === ids.length, 'no duplicates after backfill');
})();

console.log('H) ticker');
(function () {
  var stories = s.news.items.filter(function (n) { return n.honorId; });
  ok(stories.every(function (n) { return n.importance === 2 && n.ticker !== false; }), 'honor stories reach the ticker by default');
  var x = clone(base); x.honors.settings.ticker = false;
  toFirstWeek(x);
  var hs = x.news.items.filter(function (n) { return n.honorId; });
  var tick = N.tickerItems(x, 50).map(function (t) { return t.id; });
  ok(hs.length > 0 && hs.every(function (n) { return n.ticker === false && tick.indexOf(n.id) === -1; }), 'with ticker announcements off: in the feed, not the ticker');
  var y = clone(base); toFirstWeek(y);
  var t2 = N.tickerItems(y, 15);
  ok(t2.some(function (t) { return / named .* Player of the Week\./.test(t.headline); }) && new Set(t2.map(function (t) { return t.id; })).size === t2.length, 'ticker shows the headline once');
})();

console.log('I) careers, franchises, Hall of Fame');
(function () {
  var x = clone(s), items = x.honors.items;
  var by = {}; items.forEach(function (h) { by[h.playerId] = (by[h.playerId] || 0) + 1; });
  var top = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; })[0];
  var c = H.counts(x, top), acc = RP.accolades(x, top).counts;
  ok(acc.potw === c.POTW && acc.potm === c.POTM && acc.rotm === c.ROTM && c.POTW + c.POTM + c.ROTM === by[top], 'Career Accolades count every honor (' + c.POTW + '× POTW, ' + c.POTM + '× POTM, ' + c.ROTM + '× ROTM)');
  ok(c.POTW > 1 || Object.keys(by).some(function (k) { return H.counts(x, k).POTW > 1; }), 'several in one season are all counted (no per-season dedupe)');
  var teams = {}; H.forPlayer(x, top).forEach(function (h) { teams[h.teamId] = 1; });
  ok(Object.keys(teams).every(function (t) { return H.list(x, { teamId: t }).filter(function (h) { return h.playerId === top; }).length === H.forPlayer(x, top).filter(function (h) { return h.teamId === t; }).length; }), 'franchise lists credit the team at the time');
  // a trade, then retirement: nothing changes
  var pl = x.players.filter(function (p) { return p.id === top; })[0], before = JSON.stringify(H.forPlayer(x, top));
  pl.teamId = x.teams.filter(function (t) { return t.id !== pl.teamId; })[0].id;
  ok(JSON.stringify(H.forPlayer(x, top)) === before, 'a later trade changes no stored honor');
  x.players = x.players.filter(function (p) { return p.id !== top; }); pl.teamId = null; pl.retired = true;
  x.retiredPlayers = (x.retiredPlayers || []).concat([pl]);
  ok(JSON.stringify(H.forPlayer(x, top)) === before && RP.accolades(x, top).counts.potw === c.POTW, 'kept through retirement');
  var ev = HOF.evaluate(x, pl), expect = Math.min(HOF.CONFIG.periodicCap, c.POTW * HOF.CONFIG.periodic.POTW + c.POTM * HOF.CONFIG.periodic.POTM + c.ROTM * HOF.CONFIG.periodic.ROTM);
  ok(near(ev.periodic, expect, 1e-9) && ev.periodic <= HOF.CONFIG.periodicCap, 'Hall of Fame: ' + ev.periodic.toFixed(2) + ' points from honors (cap ' + HOF.CONFIG.periodicCap + ')');
  var y = clone(x); y.honors.items = [];
  var ev0 = HOF.evaluate(y, pl);
  ok(near(ev.score - ev0.score, ev.periodic, 1e-9), 'and nothing else in the score changes (' + ev0.score.toFixed(1) + ' -> ' + ev.score.toFixed(1) + ')');
  ok(HOF.CONFIG.periodicCap < HOF.CONFIG.honor.ALL1 && HOF.CONFIG.periodic.POTM < HOF.CONFIG.honor.AS, 'modest: the whole cap is below one All-League First Team, a monthly honor below an All-Star selection');
})();

console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASS (' + Math.round((Date.now() - t0) / 1000) + ' s)');
process.exit(fails ? 1 : 0);
