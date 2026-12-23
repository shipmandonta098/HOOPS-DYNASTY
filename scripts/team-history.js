/* ==========================================================================
   HOOPS DYNASTY — Team History model (franchise history from the league's own
   records; no DOM, nothing stored, nothing invented)

     HDTeamHistory.franchises(save)            -> [ { id, fullName, abbreviation, logo, colors, user } ]
     HDTeamHistory.seasonYears(save, teamId)   -> [ Y ] ascending, every season the franchise played in
     HDTeamHistory.seasonRow(save, teamId, Y, memo?) -> SeasonRow
     HDTeamHistory.overview(save, teamId)      -> { team, header, championships: [Champ], rows: [SeasonRow] (newest first) }
     HDTeamHistory.playoffResult(save, teamId, Y) -> Result

   The franchise is its permanent team id (save.teams[].id): relocations and
   renames never break its history. Each season's name, city, logo, colors,
   conference and division are that season's own snapshot (save.schedule.seasons[Y].teams).

   SOURCES (all authoritative, nothing copied):
     record, conference / division finish, PPG / opp PPG   HDStandings.compute(save, Y)
     SRS, expected W–L                                     HDSRS.compute(save, Y)
     pace, offensive / defensive / net rating              HDLeagueStats.table (teams, advanced, regular season)
     postseason (series, champion, play-in)                save.schedule.seasons[Y].series / postseason
     head coaches                                          coach career stints (HDCoaches), by date
     general managers                                      the user's GM jobs (save.gmOffice.history), else the
                                                           team's CPU GM (save.trades.gms)

   SeasonRow = { seasonYear, label, league, identity, current, inProgress, gp, w, l, pct,
                 confRank, confSize, confName, divRank, divSize, divName, srs, srsProvisional,
                 expW, expL, pace, offRtg, defRtg, netRtg, ppg, oppPpg,
                 coaches: [{ id, name, interim }], gms: [{ name, user }], result: Result, playoffs, champion }
   Result = { key, label, round }   key: 'missed' | 'play-in' | 'lost' | 'finals' | 'champion' | 'in-progress' | 'none'
     A playoff appearance means playing in a playoff series (round 1 or later);
     the play-in alone is not one. Round names follow the season's format
     (HDPlayoffs.roundNames), so 8-team or 16-team leagues read correctly.
   header = { city, state, conferenceName, divisionName, marketSize, arena, capacity, firstSeason, lastSeason,
              seasons, w, l, pct, playoffW, playoffL, playInW, playInL, playoffApps, divTitles, confTitles, titles,
              names: [{ fullName, from, to }], locations: [{ city, from, to }] }   (earlier names / cities only)
     All-time records add up wins and losses (never average percentages);
     the season in progress counts its completed games. Division titles
     count only finished regular seasons. The league has no record of a
     franchise before its first season here, so history starts there.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    if (node) {
      return { Standings: require('./standings.js'), SRS: require('./srs.js'), LS: require('./league-stats.js'), Playoffs: require('./playoffs.js'),
        Season: require('./season.js'), Coaches: require('./coaches.js'), Geo: require('../data/geo.js') };
    }
    return { Standings: root.HDStandings, SRS: root.HDSRS, LS: root.HDLeagueStats, Playoffs: root.HDPlayoffs, Season: root.HDSeason,
      Coaches: root.HDCoaches, Geo: root.HDGeo };
  });
  if (node) module.exports = api;
  else root.HDTeamHistory = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';

  var cachedDeps = null;
  function deps() { return cachedDeps || (cachedDeps = depsFn()); }

  function seasonsOf(save) { return (save.schedule && save.schedule.seasons) || {}; }
  function seasonOf(save, Y) { return seasonsOf(save)[Y] || null; }
  function teamById(save, id) { return (save.teams || []).find(function (t) { return t.id === id; }) || null; }
  function label(Y) { var S = deps().Season; return S && S.label ? S.label(Y) : String(Y); }
  function pctOf(w, l) { return w + l ? w / (w + l) : null; }
  function isFinal(g) { return g.status === 'final' && typeof g.homeScore === 'number'; }

  /** Every season the franchise played in (it has a schedule snapshot), ascending. */
  function seasonYears(save, teamId) {
    var all = seasonsOf(save);
    return Object.keys(all).map(Number).filter(function (Y) { return all[Y] && all[Y].teams && all[Y].teams[teamId]; }).sort(function (a, b) { return a - b; });
  }

  function franchises(save) {
    return (save.teams || []).map(function (t) {
      return { id: t.id, fullName: t.fullName, abbreviation: t.abbreviation, logo: t.logo, colors: t.colors, user: t.id === save.userTeamId };
    }).sort(function (a, b) { return a.fullName.localeCompare(b.fullName); });
  }

  // First and last game dates of a season (any team): the window for coach / GM tenures
  function windowOf(s) {
    var a = null, b = null;
    (s.games || []).forEach(function (g) {
      if (!g.date || (g.status !== 'final' && g.status !== 'scheduled' && g.status !== 'in-progress')) return;   // not if-necessary / canceled games
      if (!a || g.date < a) a = g.date; if (!b || g.date > b) b = g.date;
    });
    return { start: a, end: b };
  }
  // A stint counts for a season when it covers part of it: it began before the season's last
  // game day and ended after its first (a job that starts the day of the last Finals game is next season's)
  function overlaps(from, to, w) { return (from == null || !w.end || from < w.end) && (to == null || !w.start || to > w.start); }

  function coachesFor(save, teamId, w) {
    var C = deps().Coaches, items = save.coaches && save.coaches.items ? save.coaches.items : {}, out = [];
    Object.keys(items).forEach(function (id) {
      var c = items[id];
      (c.career || []).forEach(function (st) {
        if (st.teamId !== teamId || !/Head Coach/.test(st.role || '') || !overlaps(st.from, st.to, w)) return;
        out.push({ id: c.id, name: C && C.fullName ? C.fullName(c) : [c.firstName, c.lastName].join(' '), interim: /Interim/.test(st.role), from: st.from });
      });
    });
    out.sort(function (a, b) { return (a.from || '') < (b.from || '') ? -1 : (a.from || '') > (b.from || '') ? 1 : 0; });
    var seen = {};
    return out.filter(function (c) { if (seen[c.id + c.interim]) return false; seen[c.id + c.interim] = true; return true; })
      .map(function (c) { return { id: c.id, name: c.name, interim: c.interim }; });
  }

  // The user's GM jobs. The first job began with the dynasty (saves from before
  // the GM Office recorded its start later), so its start is open-ended.
  function userJobs(save) {
    var g = save.gmOffice, h = g && Array.isArray(g.history) && g.history.length ? g.history : null;
    if (!h) return save.gm && save.gm.teamId ? [{ teamId: save.gm.teamId, from: null, to: null }] : [];
    return h.map(function (x, i) { return { teamId: x.teamId, from: i === 0 ? null : x.from, to: x.to || null }; });
  }
  function gmsFor(save, teamId, w) {
    var out = [], covered = false;
    userJobs(save).forEach(function (j) {
      if (j.teamId !== teamId || !overlaps(j.from, j.to, w)) return;
      if (!out.length) out.push({ name: (save.gm && save.gm.name) || 'You', user: true });
      if ((j.from == null || (w.start && j.from <= w.start)) && (j.to == null || (w.end && j.to >= w.end))) covered = true;
    });
    if (!covered) {
      var cpu = save.trades && save.trades.gms && save.trades.gms[teamId];
      if (cpu && cpu.name) out.push({ name: cpu.name, user: false });
    }
    return out;
  }

  function formatOf(s) { return (typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js')).ofSeason(s); }
  function roundsOf(s) { return formatOf(s).rounds - 1; }
  /**
   * A playoff appearance: a place in the bracket. A first-round bye counts (the team is in the
   * field without playing a first-round series); a play-in team counts only once it wins a place.
   */
  function madePlayoffs(s, teamId) {
    if ((s.series || []).some(function (x) { return x.round !== 'play-in' && (x.topId === teamId || x.bottomId === teamId); })) return true;
    var sd = s.postseason && s.postseason.seeds;
    if (!sd) return false;
    var f = formatOf(s), Q = Math.pow(2, f.split ? f.rounds - 1 : f.rounds) - (f.split ? f.byes / 2 : f.byes);
    // seeds lists hold the play-in teams too until the play-in is decided
    return Object.keys(sd).some(function (p) { return sd[p].length <= Q && sd[p].indexOf(teamId) !== -1; });
  }

  /** How the franchise's postseason went in season Y. */
  function playoffResult(save, teamId, Y) {
    var s = seasonOf(save, Y);
    if (!s || !s.teams || !s.teams[teamId]) return { key: 'none', label: '—', round: null };
    var names = deps().Playoffs.roundNames(roundsOf(s), formatOf(s).split);
    var mine = (s.series || []).filter(function (x) { return x.topId === teamId || x.bottomId === teamId; });
    var po = mine.filter(function (x) { return x.round !== 'play-in'; });
    var fin = po.filter(function (x) { return x.round === 'finals'; })[0];
    if (fin) {
      if (!fin.winnerId) return { key: 'in-progress', label: 'In Progress', round: 'finals' };
      return fin.winnerId === teamId ? { key: 'champion', label: 'League Champions', round: 'finals' } : { key: 'finals', label: 'Lost League Finals', round: 'finals' };
    }
    if (po.length) {
      var last = po.slice().sort(function (a, b) { return b.round - a.round; })[0];
      if (!last.winnerId || last.winnerId === teamId) return { key: 'in-progress', label: 'In Progress', round: last.round };
      return { key: 'lost', label: 'Lost ' + (names[last.round - 1] || 'Round ' + last.round), round: last.round };
    }
    var pin = mine.filter(function (x) { return x.round === 'play-in'; });
    if (pin.length) {
      var out = pin.some(function (x) { return x.winnerId && x.winnerId !== teamId && !/-PI78$/.test(x.id); });
      return out ? { key: 'play-in', label: 'Eliminated in Play-In', round: 'play-in' } : { key: 'in-progress', label: 'In Progress', round: 'play-in' };
    }
    // seeded but not yet playing: a first-round bye (or a series still to be made)
    var sd = s.postseason && s.postseason.seeds, inSeeds = sd && Object.keys(sd).some(function (p) { return sd[p].indexOf(teamId) !== -1; });
    if (inSeeds) return { key: 'in-progress', label: 'In Progress', round: null };
    if (s.postseason && s.postseason.generated) return { key: 'missed', label: 'Missed Playoffs', round: null };
    var st = deps().Standings.compute(save, Y), row = st.teams[teamId];
    if (row && (st.complete || (row.clinched && row.clinched.e))) return { key: 'missed', label: 'Missed Playoffs', round: null };
    return { key: 'in-progress', label: 'In Progress', round: null };
  }

  function teamStatsRows(save, Y) {
    var LS = deps().LS, out = {};
    if (!LS || !LS.table) return out;
    try {
      LS.table(save, { view: 'teams', category: 'advanced', mode: 'perGame', year: Y, type: 'regular' }).rows.forEach(function (r) { out[r.id] = r.v; });
    } catch (e) { /* no stats for this season: shown as — */ }
    return out;
  }

  function seasonRow(save, teamId, Y, memo) {
    memo = memo || {};
    var s = seasonOf(save, Y), D = deps();
    if (!s || !s.teams || !s.teams[teamId]) return null;
    var st = memo.st || D.Standings.compute(save, Y), row = st.teams[teamId] || null;
    var srs = memo.srs || D.SRS.compute(save, Y), sr = srs.teams[teamId] || {};
    var ts = (memo.ts || teamStatsRows(save, Y))[teamId] || {};
    var idn = s.teams[teamId], w = windowOf(s);
    var confs = st.conferences || [], divs = st.divisions || [];
    var conf = confs.filter(function (c) { return c.order.indexOf(teamId) !== -1; })[0];
    var div = divs.filter(function (d) { return d.order.indexOf(teamId) !== -1; })[0];
    var current = Y === save.calendar.seasonYear, result = playoffResult(save, teamId, Y);
    var gp = row ? row.w + row.l : 0;
    return {
      seasonYear: Y, label: label(Y), league: save.league && save.league.name || '—', identity: idn,
      current: current, inProgress: result.key === 'in-progress',
      gp: gp, w: row ? row.w : 0, l: row ? row.l : 0, pct: row ? pctOf(row.w, row.l) : null,
      confRank: conf ? conf.order.indexOf(teamId) + 1 : null, confSize: conf ? conf.order.length : null, confName: conf ? conf.name : null,
      divRank: div ? div.order.indexOf(teamId) + 1 : null, divSize: div ? div.order.length : null, divName: div ? div.name : null,
      srs: sr.srs == null ? null : sr.srs, srsProvisional: !!srs.provisional, mov: sr.mov == null ? null : sr.mov,
      expW: sr.expW == null ? null : sr.expW, expL: sr.expL == null ? null : sr.expL,
      pace: ts.pace == null ? null : ts.pace, offRtg: ts.offRtg == null ? null : ts.offRtg, defRtg: ts.defRtg == null ? null : ts.defRtg,
      netRtg: ts.netRtg == null ? null : ts.netRtg,
      ppg: gp && row ? row.pf / gp : null, oppPpg: gp && row ? row.pa / gp : null,
      coaches: coachesFor(save, teamId, w), gms: gmsFor(save, teamId, w),
      result: result, playoffs: madePlayoffs(s, teamId), split: formatOf(s).split,
      champion: result.key === 'champion', complete: !!st.complete
    };
  }

  function championships(save, teamId) {
    return seasonYears(save, teamId).filter(function (Y) { var s = seasonOf(save, Y); return s.postseason && s.postseason.champion === teamId; }).map(function (Y) {
      var s = seasonOf(save, Y), fin = (s.series || []).filter(function (x) { return x.round === 'finals' && x.winnerId === teamId; })[0];
      var opp = fin ? (fin.topId === teamId ? fin.bottomId : fin.topId) : null;
      return { seasonYear: Y, label: label(Y), opponentId: opp, opponent: opp && s.teams[opp] ? s.teams[opp] : null,
        score: fin ? fin.wins[teamId] + '–' + fin.wins[opp] : null, seriesId: fin ? fin.id : null, identity: s.teams[teamId] };
    }).reverse();
  }

  function spans(years, save, teamId, key) {
    var out = [];
    years.forEach(function (Y) {
      var v = seasonOf(save, Y).teams[teamId][key], last = out[out.length - 1];
      if (last && last.value === v) last.to = Y; else out.push({ value: v, from: Y, to: Y });
    });
    return out;
  }

  function overview(save, teamId) {
    var t = teamById(save, teamId), years = seasonYears(save, teamId), D = deps();
    var rows = years.map(function (Y) { return seasonRow(save, teamId, Y); }).filter(Boolean);
    var h = { w: 0, l: 0, playoffW: 0, playoffL: 0, playInW: 0, playInL: 0, playoffApps: 0, divTitles: 0, confTitles: 0, titles: 0 };
    rows.forEach(function (r) {
      h.w += r.w; h.l += r.l;
      if (r.playoffs) h.playoffApps++;
      if (r.complete && r.divRank === 1) h.divTitles++;
      // a conference title is reaching the Finals from a conference bracket (league-wide seasons have none)
      if (r.split && r.result.round === 'finals' && r.result.key !== 'in-progress') h.confTitles++;
      if (r.champion) h.titles++;
    });
    years.forEach(function (Y) {
      (seasonOf(save, Y).games || []).forEach(function (g) {
        if (!isFinal(g) || (g.homeId !== teamId && g.awayId !== teamId) || g.phase === 'regular' || g.phase === 'preseason') return;
        var won = (g.homeId === teamId ? g.homeScore - g.awayScore : g.awayScore - g.homeScore) > 0;
        if (g.phase === 'play-in') { if (won) h.playInW++; else h.playInL++; }
        else if (won) h.playoffW++; else h.playoffL++;
      });
    });
    h.pct = pctOf(h.w, h.l);
    h.seasons = years.length;
    h.firstSeason = years.length ? label(years[0]) : null;
    h.lastSeason = years.length ? label(years[years.length - 1]) : null;
    if (t) {
      var geo = D.Geo && D.Geo.forTeam ? D.Geo.forTeam(t) : null;
      var conf = (save.league.conferences || []).filter(function (c) { return c.id === t.conference; })[0];
      var div = (save.league.divisions || []).filter(function (d) { return d.id === t.division; })[0];
      h.city = t.city; h.state = geo && geo.state || null;
      h.conferenceName = conf ? conf.name : null; h.divisionName = div ? div.name : null;
      h.marketSize = t.marketSize || null; h.arena = t.arena ? t.arena.name : null; h.capacity = t.arena ? t.arena.capacity : null;
      h.names = spans(years, save, teamId, 'fullName').filter(function (x) { return x.value !== t.fullName; })
        .map(function (x) { return { fullName: x.value, from: label(x.from), to: label(x.to) }; });
      h.locations = spans(years, save, teamId, 'city').filter(function (x) { return x.value !== t.city; })
        .map(function (x) { return { city: x.value, from: label(x.from), to: label(x.to) }; });
    } else { h.names = []; h.locations = []; }
    return { team: t, header: h, championships: championships(save, teamId), rows: rows.reverse() };
  }

  return { userJobs: userJobs, gmsFor: gmsFor, windowOf: windowOf, franchises: franchises, seasonYears: seasonYears, seasonRow: seasonRow, overview: overview, playoffResult: playoffResult, championships: championships };
});
