#!/usr/bin/env node
/* Dev tool: the News Feed (scripts/news.js, scripts/news-events.js).
     A) A full season and its playoffs, simulated day by day:
        · every story is valid, unique (id and event key), dated, in a known category and
          feed, and points at real records (players, teams, final games, transactions)
        · generated as events happen: game stories carry the game's date and id
        · clutch: synthetic endings (buzzer-beater, late game-winner, a go-ahead with two
          minutes left, a blowout basket, an overtime-forcing three, a game-saving block),
          and every real clutch story names a player of the team the play favoured
        · injuries: reports only for significant injuries (no unreported day-to-day knocks
          around the league), each tied to a real injury record; returns only for reported
          injuries, after missing games
        · transactions: a free-agent signing and a three-team trade are announced from the
          transaction record (terms, teams, ids); small CPU moves are not
        · awards: race stories never announce a winner and never while preliminary;
          official winners once the regular season ends (MVP Breaking)
        · playoffs: berths for every postseason team, first-round matchups, every series
          result, one championship (Breaking); nothing in the play-in format without one
        · views and categories (My Team, feeds, season, search); the ticker (significant
          recent stories first, Breaking only when fresh, every item a stored story)
        · history: stories never rewritten as the season moves on
        · duplicates: reprocessing games and days, a save / load and re-running the hooks
          add nothing; a finished game can't be finished again
     node tools/validate-news.js */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var G = require('../scripts/game-sim.js');
var N = require('../scripts/news.js');
var NE = require('../scripts/news-events.js');
var Sc = require('../scripts/schedule.js');
var Season = require('../scripts/season.js');
var Tx = require('../scripts/transactions.js');
var FA = require('../scripts/free-agency.js');
var Log = require('../scripts/game-log.js');

var fails = 0;
function ok(c, m) { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; }
function clone(o) { return JSON.parse(JSON.stringify(o)); }

var save = D.createDynasty({ leagueName: 'News League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
var Y = save.calendar.seasonYear;

// capture a few games' engine states for the clutch and reprocessing checks
var captured = [], origAfter = NE.afterGame;
NE.afterGame = function (s, g, rec, st, pre) {
  if (captured.length < 400) captured.push({ g: g, rec: rec, st: st, pre: pre });
  return origAfter.apply(this, arguments);
};

console.log('A) a season, day by day');
var t0 = Date.now(), days = 0, snapshot = null, midKeys = null;
while (!(Sc.season(save, Y).postseason && Sc.season(save, Y).postseason.champion) && days < 420) {
  G.advanceDay(save); days++;
  if (save.calendar.currentDate === (Y + 1) + '-01-15') { snapshot = clone(save.news.items); midKeys = N.query(save, { seasonYear: Y }).map(function (n) { return n.id; }); }
}
NE.afterGame = origAfter;
console.log('  ' + days + ' days in ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
var items = save.news.items.filter(function (n) { return n.dynastyId === save.id && n.seasonYear === Y; });
var byCat = {}, byImp = {};
items.forEach(function (n) { byCat[n.category] = (byCat[n.category] || 0) + 1; byImp[n.importance] = (byImp[n.importance] || 0) + 1; });
console.log('  ' + items.length + ' stories ' + JSON.stringify(byCat) + ' importance ' + JSON.stringify(byImp));

// --- integrity -----------------------------------------------------------------------------
var ids = {}, keys = {}, bad = [];
function playerExists(id) { return [save.players, save.freeAgents || [], save.retiredPlayers || [], (save.draft && save.draft.prospects) || []].some(function (l) { return l.some(function (p) { return p.id === id; }); }); }
function teamExists(id) { return save.teams.some(function (t) { return t.id === id; }); }
save.news.items.forEach(function (n) {
  if (!N.isValid(n)) bad.push('invalid ' + n.id);
  if (ids[n.id]) bad.push('duplicate id ' + n.id); ids[n.id] = 1;
  if (keys[n.eventKey]) bad.push('duplicate key ' + n.eventKey); keys[n.eventKey] = 1;
  if (!N.CATEGORIES[n.category]) bad.push('category ' + n.category);
  if (!(n.importance >= 1 && n.importance <= 4)) bad.push('importance ' + n.id);
  (n.playerIds || []).forEach(function (id) { if (!playerExists(id)) bad.push('player ' + id + ' in ' + n.eventKey); });
  (n.teamIds || []).forEach(function (id) { if (!teamExists(id)) bad.push('team ' + id + ' in ' + n.eventKey); });
  if (n.gameId) { var g = Sc.get(save, n.gameId); if (!g || g.status !== 'final') bad.push('game ' + n.gameId); else if (g.date !== n.date) bad.push('game date ' + n.eventKey); }
  if (n.txId && !save.transactions.items.some(function (t) { return t.id === n.txId; })) bad.push('tx ' + n.txId);
  if (/undefined|NaN|null|\[object/.test(n.headline + n.body + (n.details || []).join(' '))) bad.push('text ' + n.headline);
});
ok(bad.length === 0, 'stories valid, unique, referencing real records' + (bad.length ? ': ' + bad.slice(0, 5).join('; ') : ''));
['clutch', 'injury', 'performance', 'team-milestone', 'playoffs', 'championship', 'award'].forEach(function (c) { ok(byCat[c] > 0, 'category ' + c + ': ' + (byCat[c] || 0)); });
ok(items.filter(function (n) { return N.feedOf(n) === 'draft'; }).every(function (n) { return /^story:(draft-|family-(prospect|drafted):)/.test(n.eventKey); }), 'draft stories come only from the draft system (and its family hooks, scripts/family.js)');
ok(items.length < 1500, 'feed not flooded: ' + items.length + ' stories for ' + Sc.games(save, Y).filter(function (g) { return g.status === 'final'; }).length + ' games');

// --- clutch: synthetic endings --------------------------------------------------------------
console.log('B) clutch detection');
var base = captured.filter(function (c) { return c.g.phase === 'regular'; })[0];
function synth(id, events, score, period) {
  var s = clone(save);
  s.news.items = [];
  var rec = clone(base.rec); rec.score = score;
  var st = { v: base.st.v, events: events, period: period || 4, rules: { periods: 4 }, teams: base.rec.teams.map(function (t) { return { players: t.players.map(function (r) { return { id: r[0] }; }) }; }), extra: { largest: [4, 4] } };
  var g = Object.assign({}, base.g, { id: id, seriesId: null });
  NE.afterGame(s, g, rec, st, { players: {} });
  return s.news.items.filter(function (n) { return n.category === 'clutch'; })[0] || null;
}
function shot(tm, c, pts, a, h, extra) { return Object.assign({ t: 'shot', tm: tm, p1: tm + ':0', p: 4, c: c, r: 1, pts: pts, a: a, h: h, z: pts === 3 ? 'three' : 'mid', d: pts === 3 ? 26 : 15, st: pts === 3 ? 'pull-up three-pointer' : 'fadeaway jumper' }, extra || {}); }
var home0 = base.rec.teams[1].players[0][0];
var bz = synth('syn-buzzer', [shot(1, 300, 2, 98, 99), shot(0, 150, 2, 100, 99), shot(1, 8, 2, 100, 101)], [100, 101]);
ok(bz && /beats the buzzer/.test(bz.headline) && bz.playerIds[0] === home0 && bz.importance === 3, 'buzzer-beater: ' + (bz && bz.headline));
ok(bz && /0\.8 seconds/.test(bz.body) && /99–100 deficit into a 101–100/.test(bz.body), 'clock and score before / after in the story');
var gw = synth('syn-winner', [shot(0, 400, 2, 100, 99), shot(1, 180, 3, 100, 102), shot(1, 60, 2, 100, 104)], [100, 104]);
ok(gw && /game-winning three/.test(gw.headline) && /18 seconds/.test(gw.headline), 'late game-winner (go-ahead it never gave back): ' + (gw && gw.headline));
var early = synth('syn-early', [shot(1, 1200, 2, 90, 92), shot(1, 600, 2, 90, 94), shot(0, 100, 2, 92, 94)], [92, 94]);
ok(!early, 'a go-ahead basket two minutes out is not a game-winner story');
var blow = synth('syn-blowout', [shot(1, 5, 2, 100, 122)], [100, 122]);
ok(!blow, 'a late basket in a blowout is not clutch');
var lead = synth('syn-goahead-lost', [shot(1, 150, 2, 100, 101), shot(0, 20, 2, 102, 101)], [102, 101]);
ok(lead && lead.playerIds[0] === base.rec.teams[0].players[0][0], 'the game-winner is only confirmed by the final result (the later go-ahead, by the winner)');
var tie = synth('syn-ot', [shot(1, 300, 2, 97, 97), shot(0, 4, 3, 100, 100), Object.assign(shot(0, 100, 2, 102, 100), { p: 5 }), Object.assign(shot(1, 50, 2, 102, 102), { p: 5 }), Object.assign(shot(0, 30, 2, 104, 102), { p: 5 })], [104, 102], 5);
ok(tie && (/forces overtime/.test(tie.headline) || /game-winning/.test(tie.headline)), 'overtime: ' + (tie && tie.headline));
var tieOnly = synth('syn-ot2', [shot(0, 4, 3, 100, 100), Object.assign(shot(1, 250, 2, 100, 102), { p: 5 }), Object.assign(shot(1, 200, 2, 100, 104), { p: 5 }), Object.assign(shot(1, 100, 2, 100, 106), { p: 5 })], [100, 106], 5);
ok(tieOnly && /forces overtime with 26-foot three-pointer/.test(tieOnly.headline) && / won 106–100 in overtime/.test(tieOnly.body), 'forced overtime (lost in OT): ' + (tieOnly && tieOnly.headline));
var blk = synth('syn-block', [shot(1, 400, 2, 99, 100), shot(1, 200, 2, 99, 102), shot(0, 30, 0, 99, 102, { r: 0, k: 'blocked', z: 'three' }), { t: 'block', tm: 1, p1: '1:2', p: 4, c: 30, a: 99, h: 102 }], [99, 102]);
ok(blk && /block seals/.test(blk.headline), 'game-saving block: ' + (blk && blk.headline));
// real clutch stories: the player belongs to the side the play favoured
var wrong = items.filter(function (n) {
  if (n.category !== 'clutch' || !/game-winning|beats the buzzer|block seals|steal secures|free throws lift/.test(n.headline)) return false;
  var g = Sc.get(save, n.gameId), rec = Log.get(save, n.gameId), winner = g.homeScore > g.awayScore ? 1 : 0;
  return !rec.teams[winner].players.some(function (r) { return r[0] === n.playerIds[0]; });
});
ok(wrong.length === 0, 'every real game-winner / block / steal story names a player of the winning team (' + wrong.length + ' wrong)');
ok(items.filter(function (n) { return n.category === 'clutch'; }).every(function (n) { return n.gameId && n.importance <= 3; }), 'clutch stories link their game and are never Breaking');

// --- injuries --------------------------------------------------------------------------------
console.log('C) injuries');
var injStories = items.filter(function (n) { return n.category === 'injury' && /^story:injury:/.test(n.eventKey); });
var history = {};
save.players.concat(save.freeAgents || [], save.retiredPlayers || []).forEach(function (p) { (p.injuryHistory || []).concat(p.injury ? [p.injury] : []).forEach(function (j) { history[j.id] = { p: p, j: j }; }); });
var all = Object.keys(history).filter(function (k) { return history[k].j.date >= Season.phaseStartDate(Y, 'preseason'); });
var orphan = injStories.filter(function (n) { return !history[n.eventKey.slice('story:injury:'.length)]; });
ok(injStories.length > 0 && orphan.length === 0, injStories.length + ' injury reports, each tied to an injury record (' + orphan.length + ' orphans)');
ok(injStories.length < all.length * 0.6, 'only significant injuries reported: ' + injStories.length + ' of ' + all.length);
var dtd = injStories.filter(function (n) { var h = history[n.eventKey.slice('story:injury:'.length)]; return h.j.days <= 3 && n.teamIds.indexOf(save.userTeamId) === -1; });
ok(dtd.length === 0, 'no day-to-day reports for other teams (' + dtd.length + ')');
ok(injStories.every(function (n) { var j = history[n.eventKey.slice('story:injury:'.length)].j; return n.date === j.date && (j.seasonEnding ? /for the season/.test(n.headline) : true); }), 'reports dated on the injury; season-ending ones say so');
var returns = items.filter(function (n) { return /^story:injury-return:/.test(n.eventKey); });
ok(returns.length > 0 && returns.every(function (n) { return keys['story:injury:' + n.eventKey.slice('story:injury-return:'.length)] && /returns after missing \w+ games/.test(n.headline); }), returns.length + ' returns, all from reported injuries, after missing games');
ok(items.filter(function (n) { return n.category === 'injury' && n.importance === 4; }).every(function (n) { return /for the season/.test(n.headline); }), 'Breaking injuries are season-ending only');

// --- transactions ----------------------------------------------------------------------------
console.log('D) transactions');
var s2 = clone(save);
var fa = s2.freeAgents.filter(function (p) { return !p.fa || !p.fa.waivers; }).sort(function (a, b) { return b.overall - a.overall; })[0];
var before = s2.news.items.length;
var signed = FA.sign(s2, s2.userTeamId, fa.id, 9000000, 2, {});
var tx = s2.transactions.items.filter(function (t) { return t.playerIds[0] === fa.id && /signed/.test(t.type); }).pop();
var st2 = tx && s2.news.items.filter(function (n) { return n.txId === tx.id; })[0];
ok(signed && st2 && st2.feed === 'transactions' && st2.playerIds[0] === fa.id && st2.teamIds.indexOf(s2.userTeamId) !== -1, 'user free-agent signing announced: ' + (st2 && st2.headline));
ok(st2 && st2.details.some(function (d) { return /^Contract: 2 years/.test(d); }), 'signing story carries the contract terms: ' + (st2 && st2.details.join(' / ')));
var star = s2.players.slice().sort(function (a, b) { return b.overall - a.overall; })[0];
var tA = star.teamId, others = s2.teams.filter(function (t) { return t.id !== tA; }), tB = others[0].id, tC = others[1].id;
var mate = s2.players.filter(function (p) { return p.teamId === tB; })[0];
Tx.log(s2, { type: 'trade', key: 'trade:validate', date: s2.calendar.currentDate, assets: [
  { kind: 'player', playerId: star.id, from: tA, to: tB }, { kind: 'player', playerId: mate.id, from: tB, to: tC }] });
var tr = s2.news.items.filter(function (n) { return n.eventKey === 'story:tx:trade:validate'; })[0];
ok(tr && tr.importance === 4 && /three-team trade/.test(tr.headline) && tr.teamIds.length === 3, 'superstar three-team trade: ' + (tr && tr.headline) + ' (importance ' + (tr && tr.importance) + ')');
var small = save.transactions.items.filter(function (t) { return !t.preDynasty && t.seasonYear === Y && (t.type === 'waived' || t.type === 'claimed'); });
var told = small.filter(function (t) { return keys['story:tx:' + t.key]; });
ok(told.length < small.length || small.length === 0, 'minor CPU waivers / claims mostly not announced (' + told.length + ' of ' + small.length + ')');

// --- awards -----------------------------------------------------------------------------------
console.log('E) awards');
var races = items.filter(function (n) { return /^story:race:/.test(n.eventKey); });
var winners = items.filter(function (n) { return /^season-award:/.test(n.eventKey); });
ok(races.every(function (n) { return /overtakes|moves back atop/.test(n.headline) && !/named|wins/.test(n.headline) && /projections/.test(n.body); }), races.length + ' race stories, none announcing a winner');
var sr = save.awards.seasons[Y];
ok(races.every(function (n) { return Season.compareDates(n.date, sr.finalDate) < 0; }), 'race stories only before the results are final');
ok(!races.some(function (n) { return /Most Improved/.test(n.headline); }), 'no MIP race in the inaugural season (MIP off)');
var regWinners = winners.filter(function (n) { return !/:FMVP$/.test(n.eventKey); });
ok(regWinners.length >= 5 && regWinners.every(function (n) { return n.date === sr.finalDate; }), regWinners.length + ' official winners and team selections, dated when the season ended');
ok(winners.filter(function (n) { return /:FMVP$/.test(n.eventKey); }).every(function (n) { return sr.finalsMvp && n.date === sr.finalsMvp.date && Season.compareDates(n.date, sr.finalDate) > 0; }), 'the Finals MVP story is dated at the Finals');
var mvp = winners.filter(function (n) { return n.eventKey === 'season-award:' + Y + ':MVP'; })[0];
ok(mvp && mvp.importance === 4 && mvp.body.indexOf(sr.winners.MVP.name) === 0, 'MVP Breaking: ' + (mvp && mvp.headline));

// --- playoffs ----------------------------------------------------------------------------------
console.log('F) playoffs');
var ps = Sc.season(save, Y), series = ps.series.filter(function (x) { return x.winnerId; });
var bracketTeams = {};
ps.series.filter(function (x) { return x.round === 1; }).forEach(function (x) { bracketTeams[x.topId] = 1; bracketTeams[x.bottomId] = 1; });
var berth = Object.keys(bracketTeams).filter(function (id) { return keys['story:clinch:' + Y + ':x:' + id] || keys['story:clinch:' + Y + ':z:' + id]; });
ok(berth.length === Object.keys(bracketTeams).length, 'clinched berth for every playoff team (' + berth.length + '/' + Object.keys(bracketTeams).length + ')');
var elim = items.filter(function (n) { return /^story:clinch:\d+:e:/.test(n.eventKey); });
ok(elim.every(function (n) { return !bracketTeams[n.teamIds[0]]; }), elim.length + ' eliminations, none of them playoff teams');
ok(elim.every(function (n) { var t = n.teamIds[0]; var e = keys['story:clinch:' + Y + ':x:' + t]; return !e; }), 'no team both clinched and eliminated');
ok(ps.series.filter(function (x) { return x.round === 1; }).every(function (x) { return keys['story:matchup:' + x.id]; }), 'first-round matchups announced');
ok(series.filter(function (x) { return x.round !== 'finals'; }).every(function (x) { return keys['story:series:' + x.id]; }), 'every completed series reported (' + series.length + ')');
var champ = save.news.items.filter(function (n) { return n.eventKey === 'championship:' + Y; });
ok(champ.length === 1 && champ[0].importance === 4 && champ[0].teamIds[0] === ps.postseason.champion && champ[0].body, 'one championship story, Breaking: ' + (champ[0] && champ[0].body));
ok(!items.some(function (n) { return n.feed === 'playoffs' && /play-in/.test(n.headline); }), 'no play-in stories in a format without a play-in');
var seriesStories = items.filter(function (n) { return /^story:series:/.test(n.eventKey); });
ok(seriesStories.every(function (n) { var x = ps.series.filter(function (y) { return 'story:series:' + y.id === n.eventKey; })[0]; return x && n.teamIds[0] === x.winnerId && n.gameId === x.games.filter(function (id) { return Sc.get(save, id).status === 'final'; }).pop(); }), 'series stories name the winner and link the clinching game');

// --- views, ticker -----------------------------------------------------------------------------
console.log('G) views and the ticker');
var mine = N.query(save, { view: 'mine', seasonYear: Y });
ok(mine.length > 0 && mine.every(function (n) { return n.teamIds.indexOf(save.userTeamId) !== -1; }), 'My Team: ' + mine.length + ' stories, all about the user team');
Object.keys(N.FEEDS).forEach(function (f) {
  var q = N.query(save, { feed: f, seasonYear: Y });
  if (!q.every(function (n) { return N.feedOf(n) === f; })) ok(false, 'feed ' + f);
});
ok(true, 'category filters return only their category');
var srch = N.query(save, { search: champ[0].teamName.split(' ').pop().toLowerCase(), seasonYear: Y });
ok(srch.length > 0 && srch.length < items.length, 'search narrows the list (' + srch.length + ')');
var q = N.query(save, { seasonYear: Y });
ok(q.every(function (n, i) { return i === 0 || Season.compareDates(q[i - 1].date, n.date) >= 0; }), 'newest first');
var tick = N.tickerItems(save, 15);
ok(tick.length === 15 && tick.every(function (t) { return ids[t.id]; }), 'ticker items are stored stories');
var byId = {}; save.news.items.forEach(function (n) { byId[n.id] = n; });
ok(tick.every(function (t) { return !t.breaking || (byId[t.id].importance === 4 && Season.daysBetween(byId[t.id].date, save.calendar.currentDate) <= 3); }), 'Breaking only while fresh');
var recentBig = save.news.items.filter(function (n) { return n.importance >= 3 && Season.daysBetween(n.date, save.calendar.currentDate) <= 14; }).length;
ok(byId[tick[0].id].importance >= 3 || recentBig === 0, 'ticker leads with a significant recent story: ' + tick[0].headline);
var later = clone(save); later.calendar.currentDate = Season.addDays(save.calendar.currentDate, 30);
ok(!N.tickerItems(later, 15).some(function (t) { return t.breaking; }), 'no outdated Breaking a month later');

// --- history, duplicates, save / load ------------------------------------------------------------
console.log('H) history and duplicates');
var changed = snapshot.filter(function (o) { var n = byId[o.id]; return !n || n.headline !== o.headline || n.body !== o.body || JSON.stringify(n.details) !== JSON.stringify(o.details); });
ok(snapshot.length > 0 && changed.length === 0, snapshot.length + ' stories from mid-January unchanged at season’s end');
ok(midKeys.every(function (id) { return byId[id]; }), 'nothing dropped');
var count = save.news.items.length;
captured.slice(0, 120).forEach(function (c) { NE.afterGame(save, c.g, c.rec, c.st, c.pre); });
Sc.games(save, Y).filter(function (g) { return g.status === 'final'; }).map(function (g) { return g.date; }).filter(function (d, i, a) { return a.indexOf(d) === i; }).forEach(function (d) { NE.afterDay(save, d); });
ok(save.news.items.length === count, 'reprocessing 120 games and every game day adds nothing (' + save.news.items.length + ' = ' + count + ')');
var last = Sc.games(save, Y).filter(function (g) { return g.status === 'final'; }).pop();
ok(G.finish(save, { gameId: last.id, done: true }).reason === 'already-final', 'a final game can’t be finished again');
var loaded = D.migrate ? D.migrate(clone(save)) : clone(save);
ok(D.validateDynasty(loaded).valid, 'save / load: valid');
NE.afterDay(loaded, last.date);
captured.slice(-20).forEach(function (c) { NE.afterGame(loaded, c.g, c.rec, c.st, c.pre); });
ok(loaded.news.items.length === count && JSON.stringify(loaded.news.items) === JSON.stringify(save.news.items), 'loaded save: hooks re-run add nothing, stories identical');
var other = D.createDynasty({ leagueName: 'Other League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-004' }, F);
ok(other.news.items.every(function (n) { return n.dynastyId === other.id; }) && !other.news.items.some(function (n) { return ids[n.id]; }), 'each dynasty keeps its own history');

console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASS');
process.exit(fails ? 1 : 0);
