/* ==========================================================================
   HOOPS DYNASTY — Franchise History extras for Team History: all-time leaders, franchise
   records, awards, and coaching / executive history. No DOM, nothing stored here.

     HDFranchiseHistory.leaders(save, teamId, book, stat, n)   -> { rows }      (HDLeagueRecords.careerRecords for the franchise)
     HDFranchiseHistory.records(save, teamId, book, kind, key, n) -> { rows, partial? }
                                     kind: 'game' | 'season' | 'team'  (HDLeagueRecords with teamId)
     HDFranchiseHistory.awards(save, teamId)    -> [ { seasonYear, award, label, kind, id, name, user } ] newest first
     HDFranchiseHistory.coaches(save, teamId)   -> [ CoachRow ] most recent first
     HDFranchiseHistory.executives(save, teamId) -> [ GMRow ] most recent first

   LEADERS and RECORDS reuse the League Records engine with the franchise filter: only what a
   player did for this franchise counts (career-stats stints are kept per team, so a player
   traded mid-season splits cleanly; 12,000 career points with 7,000 here count 7,000), single
   games are the franchise's own book (save.leagueRecords.teams), season qualification uses the
   league-leader minimums on the player's games with this franchise. Retired players stay in.
   Largest comeback isn't tracked by the box scores, so it isn't listed.

   AWARDS are the official winners frozen by HDAwards (save.awards.seasons[Y].winners), each
   with the franchise it recorded (winner.teamId): an award won elsewhere never counts here.
   All-Star rosters don't record a franchise, so they aren't franchise honors.

   COACHES and EXECUTIVES are credited game by game for their actual tenure (a change takes
   effect that day, as the Season Overview does, HDTeamSeason.coachRecords):
     CoachRow = { id, name, from, to, current, fromSeason, toSeason, seasons, w, l, pct,
                  playoffs (seasons with a playoff game coached), pw, pl, titles, coty }
     GMRow    = { key, name, user, fromSeason, toSeason, current, seasons, w, l, pct, playoffs, titles, eoty }
   A season counts when the tenure overlaps it (HDTeamHistory's rule). A championship goes to
   whoever was in charge for the Finals game that won it; Coach of the Year to the coach the award
   names; Executive of the Year to the user when the award says so, else to the franchise's CPU GM
   in charge on the day it was decided. CPU GMs are fixed per franchise (save.trades.gms); the
   user's jobs come from the GM Office (HDTeamHistory.userJobs).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? { LR: require('./league-records.js'), TH: require('./team-history.js'), TS: require('./team-season.js'), Season: require('./season.js'),
      Awards: require('./awards.js') }
      : { LR: root.HDLeagueRecords, TH: root.HDTeamHistory, TS: root.HDTeamSeason, Season: root.HDSeason, Awards: root.HDAwards };
  });
  if (node) module.exports = api;
  else root.HDFranchiseHistory = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';

  var cachedDeps = null;
  function deps() { return cachedDeps || (cachedDeps = depsFn()); }

  function seasonOf(save, Y) { var s = save.schedule && save.schedule.seasons; return s ? s[Y] || null : null; }
  function label(Y) { return deps().Season.label(Y); }
  function isFinal(g) { return g.status === 'final' && typeof g.homeScore === 'number'; }
  function pct(w, l) { return w + l ? w / (w + l) : null; }
  function isPlayoff(g) { return g.phase === 'playoffs' || g.phase === 'finals'; }
  function teamGames(save, teamId, Y) {
    return (seasonOf(save, Y).games || []).filter(function (g) { return isFinal(g) && (g.homeId === teamId || g.awayId === teamId); })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  // the game that won the title (the franchise's last Finals game), when it won one
  function titleGame(save, teamId, Y) {
    var s = seasonOf(save, Y);
    if (!s.postseason || s.postseason.champion !== teamId) return null;
    var fin = teamGames(save, teamId, Y).filter(function (g) { return g.phase === 'finals'; });
    return fin.length ? fin[fin.length - 1] : null;
  }
  function inTenure(date, from, to) { return (!from || date >= from) && (!to || date < to); }

  /* --- leaders and records (the League Records engine, filtered) ------------------------------ */

  function leaders(save, teamId, book, stat, n) { return deps().LR.careerRecords(save, book, stat, n || 10, teamId); }
  function records(save, teamId, book, kind, key, n) {
    var LR = deps().LR;
    if (kind === 'game') return LR.gameRecords(save, book, key, n || 10, teamId);
    if (kind === 'season') return LR.seasonRecords(save, book, key, n || 10, teamId);
    return LR.teamRecords(save, book, key, n || 10, teamId);
  }

  /* --- awards ---------------------------------------------------------------------------------- */

  function awards(save, teamId) {
    var Aw = deps().Awards, cols = deps().LR.AWARD_COLS, seasons = save.awards && save.awards.seasons || {}, out = [];
    Object.keys(seasons).map(Number).sort(function (a, b) { return b - a; }).forEach(function (Y) {
      var s = seasons[Y];
      if (!s || !s.finalized || !s.winners) return;
      cols.forEach(function (k) {
        var w = s.winners[k];
        if (!w || w.teamId !== teamId) return;
        out.push({ seasonYear: Y, award: k, label: w.label || Aw.label(save, k), kind: w.kind, id: w.id || null, name: w.name || null, user: !!w.user });
      });
    });
    return out;
  }
  function awardsOf(save, teamId, k) {
    var seasons = save.awards && save.awards.seasons || {}, out = [];
    Object.keys(seasons).forEach(function (Y) {
      var s = seasons[Y], w = s && s.finalized && s.winners && s.winners[k];
      if (w && w.teamId === teamId) out.push({ seasonYear: +Y, w: w, date: s.finalDate || null });
    });
    return out;
  }

  /* --- coaches ----------------------------------------------------------------------------------- */

  function coaches(save, teamId) {
    var D = deps(), by = {}, order = [];
    var coty = awardsOf(save, teamId, 'COTY');
    D.TH.seasonYears(save, teamId).forEach(function (Y) {
      var s = seasonOf(save, Y), stints = D.TS.coachStints(save, teamId, D.TS.windowOf(s));
      if (!stints.length) return;
      var recs = D.TS.coachRecords(save, teamId, Y, stints), tg = titleGame(save, teamId, Y), playedPO = {};
      recs.forEach(function (c) {
        var x = by[c.id];
        if (!x) { x = by[c.id] = { id: c.id, name: c.name, from: c.from || null, to: c.to || null, open: false, years: {}, w: 0, l: 0, pw: 0, pl: 0, playoffs: 0, titles: 0, coty: 0 }; order.push(c.id); }
        if (c.from && (!x.from || c.from < x.from)) x.from = c.from;
        if (!c.to) x.open = true; else if (!x.to || c.to > x.to) x.to = c.to;
        x.years[Y] = true;
        x.w += c.w; x.l += c.l; x.pw += c.pw; x.pl += c.pl;
        if (c.pw + c.pl > 0 && !playedPO[c.id]) { playedPO[c.id] = true; x.playoffs++; }
        if (tg && inTenure(tg.date, c.from, c.to)) x.titles++;
      });
    });
    coty.forEach(function (a) { if (by[a.w.id]) by[a.w.id].coty++; });
    return order.map(function (id) {
      var x = by[id], ys = Object.keys(x.years).map(Number).sort(function (a, b) { return a - b; });
      return { id: x.id, name: x.name, from: x.from, to: x.open ? null : x.to, current: x.open, fromSeason: label(ys[0]), toSeason: label(ys[ys.length - 1]),
        firstYear: ys[0], lastYear: ys[ys.length - 1], seasons: ys.length, w: x.w, l: x.l, pct: pct(x.w, x.l), playoffs: x.playoffs, pw: x.pw, pl: x.pl,
        titles: x.titles, coty: x.coty };
    }).sort(function (a, b) { return (b.current - a.current) || b.lastYear - a.lastYear || ((b.from || '') < (a.from || '') ? -1 : 1); });
  }

  /* --- general managers -------------------------------------------------------------------------- */

  function executives(save, teamId) {
    var D = deps(), jobs = D.TH.userJobs(save).filter(function (j) { return j.teamId === teamId; });
    var cpu = save.trades && save.trades.gms && save.trades.gms[teamId];
    var userName = (save.gm && save.gm.name) || 'You', by = {};
    function row(key) {
      return by[key] || (by[key] = { key: key, name: key === 'user' ? userName : cpu && cpu.name || null, user: key === 'user', years: {}, w: 0, l: 0, playoffs: 0, titles: 0, eoty: 0 });
    }
    function gmOn(date) { return jobs.some(function (j) { return inTenure(date, j.from, j.to); }) ? 'user' : 'cpu'; }
    D.TH.seasonYears(save, teamId).forEach(function (Y) {
      var s = seasonOf(save, Y);
      D.TH.gmsFor(save, teamId, D.TH.windowOf(s)).forEach(function (g) { row(g.user ? 'user' : 'cpu').years[Y] = true; });
      var po = {};
      teamGames(save, teamId, Y).forEach(function (g) {
        var x = row(gmOn(g.date)), won = (g.homeId === teamId) === (g.homeScore > g.awayScore);
        x.years[Y] = true;
        if (g.phase === 'regular') { if (won) x.w++; else x.l++; }
        else if (isPlayoff(g) && !po[x.key]) { po[x.key] = true; x.playoffs++; }
      });
      var tg = titleGame(save, teamId, Y);
      if (tg) row(gmOn(tg.date)).titles++;
    });
    awardsOf(save, teamId, 'EOTY').forEach(function (a) { row(a.w.user ? 'user' : a.date ? gmOn(a.date) : 'cpu').eoty++; });
    var curKey = save.userTeamId === teamId ? 'user' : 'cpu';
    return Object.keys(by).map(function (k) {
      var x = by[k], ys = Object.keys(x.years).map(Number).sort(function (a, b) { return a - b; });
      if (!ys.length) return null;
      return { key: k, name: x.name, user: x.user, fromSeason: label(ys[0]), toSeason: label(ys[ys.length - 1]), firstYear: ys[0], lastYear: ys[ys.length - 1],
        current: k === curKey, seasons: ys.length, w: x.w, l: x.l, pct: pct(x.w, x.l), playoffs: x.playoffs, titles: x.titles, eoty: x.eoty };
    }).filter(Boolean).sort(function (a, b) { return (b.current - a.current) || b.lastYear - a.lastYear; });
  }

  return { leaders: leaders, records: records, awards: awards, coaches: coaches, executives: executives };
});
