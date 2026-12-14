/* ==========================================================================
   HOOPS DYNASTY — Power Rankings (League tab). No DOM.

   A ranking of every franchise by how good it is playing, not by its record:

     score = w · observed + (1 − w) · prior + absences
       observed = 0.55 · z(SRS) + 0.30 · z(win%) + 0.15 · z(last-10 margin)
       prior    = z(preseason projection win%)  (HDAwards expected; else z(team overall))
       w        = games / (games + CONFIG.priorGames)   early-season samples lean on the prior
       absences = CONFIG.absencePerOvr × (team overall without its injured players − with them)
     z(x) = (x − league mean) / league standard deviation (0 when everyone is equal)

   Why these terms and no others (no double counting): SRS already IS the average point
   differential adjusted for strength of schedule, and the net rating is the same margin per
   100 possessions, so the margin, net / offensive / defensive rating and strength of schedule
   are shown in the table but enter the score once, through SRS (before 5 games, when SRS has
   no value, the raw average margin stands in). Win% keeps close-game results in; the last-10
   margin is the recent-form term; absences count only players out more than day-to-day.

   OFFICIAL RANKINGS (persisted: save.powerRankings, schema 39)
     { version, seasons: { [Y]: { weeks: [ { week, date, final, ranks: { teamId: rank },
                                                 scores: { teamId: score } } ] } } }
     process(save, date) runs every morning (HDGameSim.advanceDay): week 1 is published on the
     morning of opening night (projection only), then one every 7 days while regular-season games
     remain, and a final one the morning after the last regular-season game. Nothing else
     publishes, so reopening the screen or reloading the save never changes them. Movement = rank
     change against the previous official week. Older seasons keep only their final week.

     HDPowerRankings.compute(save, Y?)      -> live { teamId: { score, parts } } (not official)
     HDPowerRankings.ensure(save)            store; publishes now if the season is under way
     HDPowerRankings.process(save, date)     the daily step above
     HDPowerRankings.current(save, Y?)       -> { week, previous, rows: [ { teamId, rank, move, score } ] } | null
     HDPowerRankings.isValid(save)
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    if (node) {
      return { Standings: require('./standings.js'), SRS: require('./srs.js'), Season: require('./season.js'), Roster: require('./roster.js'),
        Injuries: require('./injuries.js'), Dynasty: require('./dynasty.js') };
    }
    return { Standings: root.HDStandings, SRS: root.HDSRS, Season: root.HDSeason, Roster: root.HDRoster, Injuries: root.HDInjuries, Dynasty: root.HDDynasty };
  });
  if (node) module.exports = api;
  else root.HDPowerRankings = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';

  var cachedDeps = null;
  function deps() { return cachedDeps || (cachedDeps = depsFn()); }

  var VERSION = 1;
  var CONFIG = {
    weights: { srs: 0.55, winPct: 0.30, recent: 0.15 },
    priorGames: 8,           // games at which the season's own results and the preseason prior weigh the same
    recentGames: 10,
    absencePerOvr: 0.12,     // score per point of team overall lost to injuries
    cadenceDays: 7
  };

  function seasonOf(save, Y) { var s = save.schedule && save.schedule.seasons; return s ? s[Y] || null : null; }
  function regular(s) { return (s.games || []).filter(function (g) { return g.phase === 'regular' && g.status !== 'canceled'; }); }
  function isFinal(g) { return g.status === 'final' && typeof g.homeScore === 'number'; }

  function zmap(vals) {
    var ids = Object.keys(vals).filter(function (k) { return vals[k] != null && isFinite(vals[k]); });
    var out = {};
    if (!ids.length) return out;
    var mean = ids.reduce(function (a, k) { return a + vals[k]; }, 0) / ids.length;
    var sd = Math.sqrt(ids.reduce(function (a, k) { return a + Math.pow(vals[k] - mean, 2); }, 0) / ids.length);
    ids.forEach(function (k) { out[k] = sd > 1e-9 ? (vals[k] - mean) / sd : 0; });
    return out;
  }

  // Average margin over each team's last N final regular-season games
  function recentMargins(s, n) {
    var games = regular(s).filter(isFinal).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || '') < (b.time || '') ? -1 : 1; });
    var per = {};
    games.forEach(function (g) {
      (per[g.homeId] = per[g.homeId] || []).push(g.homeScore - g.awayScore);
      (per[g.awayId] = per[g.awayId] || []).push(g.awayScore - g.homeScore);
    });
    var out = {};
    Object.keys(per).forEach(function (id) { var L = per[id].slice(-n); out[id] = L.reduce(function (a, x) { return a + x; }, 0) / L.length; });
    return out;
  }

  // Team overall lost to players out (more than day-to-day) on a date
  function absenceLoss(save, teamId, date) {
    var D = deps(), roster = (save.players || []).filter(function (p) { return p.teamId === teamId; });
    if (!roster.length || !D.Injuries) return 0;
    var healthy = roster.filter(function (p) { var st = D.Injuries.status(save, p, date); return !(st && !st.dayToDay); });
    if (healthy.length === roster.length) return 0;
    return D.Roster.teamOverall(healthy) - D.Roster.teamOverall(roster);
  }

  function compute(save, Y, date) {
    var D = deps();
    Y = Y == null ? save.calendar.seasonYear : Y;
    date = date || save.calendar.currentDate;
    var s = seasonOf(save, Y);
    if (!s || !s.teams) return {};
    var ids = Object.keys(s.teams), st = D.Standings.compute(save, Y), srs = D.SRS.compute(save, Y), recent = recentMargins(s, CONFIG.recentGames);
    var aw = save.awards && save.awards.seasons && save.awards.seasons[Y], exp = aw && aw.expected;
    var raw = { srs: {}, winPct: {}, recent: {}, prior: {} }, gp = {};
    ids.forEach(function (id) {
      var r = st.teams[id] || { w: 0, l: 0, pf: 0, pa: 0 }, n = r.w + r.l, x = srs.teams[id];
      gp[id] = n;
      raw.srs[id] = n ? (x && x.srs != null ? x.srs : (r.pf - r.pa) / n) : null;
      raw.winPct[id] = n ? r.w / n : null;
      raw.recent[id] = recent[id] == null ? null : recent[id];
      var t = (save.teams || []).filter(function (q) { return q.id === id; })[0];
      raw.prior[id] = exp && exp[id] && exp[id].winPct != null ? exp[id].winPct : t ? D.Dynasty.teamOverall(t) : null;
    });
    var z = { srs: zmap(raw.srs), winPct: zmap(raw.winPct), recent: zmap(raw.recent), prior: zmap(raw.prior) };
    var out = {}, W = CONFIG.weights;
    ids.forEach(function (id) {
      var w = gp[id] / (gp[id] + CONFIG.priorGames);
      var obs = gp[id] ? W.srs * (z.srs[id] || 0) + W.winPct * (z.winPct[id] || 0) + W.recent * (z.recent[id] || 0) : 0;
      var loss = Y === save.calendar.seasonYear ? absenceLoss(save, id, date) : 0;
      var score = w * obs + (1 - w) * (z.prior[id] || 0) + CONFIG.absencePerOvr * loss;
      out[id] = { score: score, parts: { games: gp[id], observedWeight: w, observed: obs, prior: z.prior[id] || 0, absenceOvr: loss,
        srs: raw.srs[id], winPct: raw.winPct[id], recent: raw.recent[id] } };
    });
    return out;
  }

  function rankOf(scores, st) {
    var ids = Object.keys(scores).sort(function (a, b) {
      var d = scores[b].score - scores[a].score;
      if (Math.abs(d) > 1e-9) return d;
      var ra = st.teams[a] || { w: 0, l: 0 }, rb = st.teams[b] || { w: 0, l: 0 };
      var pa = ra.w + ra.l ? ra.w / (ra.w + ra.l) : 0, pb = rb.w + rb.l ? rb.w / (rb.w + rb.l) : 0;
      return pb - pa || (a < b ? -1 : 1);
    });
    var ranks = {};
    ids.forEach(function (id, i) { ranks[id] = i + 1; });
    return ranks;
  }

  function store(save) {
    if (!save.powerRankings || typeof save.powerRankings !== 'object') save.powerRankings = { version: VERSION, seasons: {} };
    if (!save.powerRankings.seasons) save.powerRankings.seasons = {};
    return save.powerRankings;
  }

  function publish(save, Y, date, final) {
    var D = deps(), scores = compute(save, Y, date), st = D.Standings.compute(save, Y), ranks = rankOf(scores, st);
    var S = store(save), rec = S.seasons[Y] = S.seasons[Y] || { weeks: [] };
    var round = {};
    Object.keys(scores).forEach(function (id) { round[id] = Math.round(scores[id].score * 1000) / 1000; });
    rec.weeks.push({ week: rec.weeks.length + 1, date: date, final: !!final, ranks: ranks, scores: round });
    return rec.weeks[rec.weeks.length - 1];
  }

  // Older seasons: the final week only (dynasties of hundreds of seasons stay small)
  function prune(save) {
    var S = store(save), cur = save.calendar.seasonYear;
    Object.keys(S.seasons).forEach(function (k) { var w = S.seasons[k].weeks; if (Number(k) < cur && w.length > 1) S.seasons[k].weeks = w.slice(-1); });
  }

  function process(save, date) {
    if (!save.schedule || !save.calendar) return null;
    var D = deps(), Y = save.calendar.seasonYear, s = seasonOf(save, Y);
    store(save); prune(save);
    if (!s || !s.calendar || !s.calendar.opening || date < s.calendar.opening) return null;
    var rec = store(save).seasons[Y], last = rec && rec.weeks.length ? rec.weeks[rec.weeks.length - 1] : null;
    if (last && last.final) return null;
    var reg = regular(s), done = reg.length > 0 && reg.every(function (g) { return g.status === 'final'; });
    if (done) return publish(save, Y, date, true);
    if (!last || D.Season.daysBetween(last.date, date) >= CONFIG.cadenceDays) return publish(save, Y, date, false);
    return null;
  }

  function ensure(save) {
    store(save);
    if (save.calendar && save.calendar.currentDate) process(save, save.calendar.currentDate);
    return save.powerRankings;
  }

  function current(save, Y) {
    Y = Y == null ? save.calendar.seasonYear : Y;
    var rec = save.powerRankings && save.powerRankings.seasons && save.powerRankings.seasons[Y];
    if (!rec || !rec.weeks.length) return null;
    var wk = rec.weeks[rec.weeks.length - 1], prev = rec.weeks.length > 1 ? rec.weeks[rec.weeks.length - 2] : null;
    var rows = Object.keys(wk.ranks).map(function (id) {
      var p = prev && prev.ranks[id];
      return { teamId: id, rank: wk.ranks[id], move: p ? p - wk.ranks[id] : null, score: wk.scores[id] };
    }).sort(function (a, b) { return a.rank - b.rank; });
    return { week: wk, previous: prev, rows: rows };
  }

  function isValid(save) {
    var p = save.powerRankings;
    if (p === undefined) return true;
    return !!p && typeof p === 'object' && p.seasons && typeof p.seasons === 'object' && Object.keys(p.seasons).every(function (k) {
      var r = p.seasons[k];
      return r && Array.isArray(r.weeks) && r.weeks.every(function (w) { return w && typeof w.date === 'string' && w.ranks && typeof w.ranks === 'object'; });
    });
  }

  return { VERSION: VERSION, CONFIG: CONFIG, compute: compute, ensure: ensure, process: process, current: current, isValid: isValid };
});
