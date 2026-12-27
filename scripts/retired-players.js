/* ==========================================================================
   HOOPS DYNASTY — retired players archive and career accolades (model: no DOM)

   Reads only what the league recorded; nothing is stored here and nothing is
   invented. Every retired player is in save.retiredPlayers (a copy of the
   player as he was on the day he retired, kept by HDRetirement.retire or the
   older HDDynasty.retirePlayer). Career numbers come from save.careerStats
   (the league's own records, which start with its first season); peak ratings
   from HDDevelopment.history (the archived end-of-season rosters).

   HONORS (honors(save, playerId) -> { code: [seasonYear] }, each season once):
     careerStats.awards (the season awards HDAwards records: MVP, DPOY, ROY,
       Sixth Man / Woman, MIP, and any other code that is ever recorded there)
     AS     an All-Star selection (save.allStar.seasons[Y].rosters.selections:
            starters, reserves, injury replacements and selected players who
            withdrew; older records: the east / west lists), played or not
     CHAMP  the season's champion (schedule postseason.champion): he played a
            playoff game for it, or was on its archived end-of-season roster
     All-League, All-Defensive and Finals MVP aren't selected by the game, so
     they count only if a record of them exists. Per-season All-Star and
     champion lookups are cached by dynasty id and season once settled.

   ARCHIVE ROW (row(save, p)):
     { id, name, sortName, portrait, position, nationality,
       draft { year, round, pick, overall, undrafted, teamName } | null,
       debutSeason      the season of his league debut (p.debut), else his first
                        recorded season; null if he never played in this league
       finalSeason      the last season he played a game here; null if none
       retiredDate, retiredSeason (the season the retirement belongs to: the
                        retirement record's season, else the season of the date)
       age              retirement age (the retirement record, else his age then)
       seasons          professional seasons (the retirement record, else the
                        larger of his experience and his recorded seasons)
       g, pts, trb, ast regular-season career totals recorded in this league
       recordedSince    first season with recorded games (null: none)
       awards { code: n } (honors), majors [text], championships
       lastTeamId, lastTeamName, teamIds (every franchise he played for here,
                        plus the last one)
       finalOvr, peakOvr }
     Rows are cached per save object and archive length (the archive only grows).

   FILTERS (filter(rows, f)): q (name / last team), season (retiredSeason),
     draftYear ('undrafted' | 'none' (no draft record) | a year), position,
     nationality, teamId (any franchise in teamIds). sort(rows, key, dir).
     options(save, rows) -> the values present for each filter.

   ACCOLADES (accolades(save, playerId)) for any player, active or retired:
     counts of championships, MVP, Finals MVP, DPOY, All-Star, All-League
     (by team), All-Defensive (by team), All-Rookie (by team), ROY, MIP, Sixth Man / Woman of the Year,
     and statistical titles: completed regular seasons in which he led the
     league (HDCareerStats.leagueLeaders, so the same qualification rules as
     the Stats tab) in points, rebounds, assists, steals or blocks per game.
     -> { counts, titles { key: [seasonYear] }, since, any }
     Stat titles per completed season are cached by dynasty id and season.

   API: row, rows, filter, sort, options, accolades, honors, championOf, allStarsOf, careerSpan, seasonOf,
        statTitles, MAJOR_ORDER, TITLE_STATS
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      Sn: require('./season.js'), CS: require('./career-stats.js'), Dev: require('./development.js'), Hon: require('./honors.js'), AS: require('./all-star.js')
    } : { Sn: root.HDSeason, CS: root.HDCareerStats, Dev: root.HDDevelopment, Hon: root.HDHonors, AS: root.HDAllStar };
  });
  if (node) module.exports = api;
  else root.HDRetiredPlayers = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';

  var cached = null;
  function deps() { return cached || (cached = depsFn()); }

  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  // "major awards" in the archive (championships have their own column)
  var MAJOR_ORDER = ['MVP', 'FMVP', 'DPOY', 'ALL1', 'ALL2', 'ALL3', 'AS', 'DEF1', 'DEF2'];
  var MAJOR_SHORT = { MVP: 'MVP', FMVP: 'Finals MVP', DPOY: 'DPOY', ALL1: 'All-League 1st', ALL2: 'All-League 2nd', ALL3: 'All-League 3rd',
    AS: 'All-Star', DEF1: 'All-Defensive 1st', DEF2: 'All-Defensive 2nd' };
  var TITLE_STATS = [['pg.pts', 'pts', 'Scoring title', 'Scoring titles'], ['pg.trb', 'trb', 'Rebounding title', 'Rebounding titles'],
    ['pg.ast', 'ast', 'Assists title', 'Assists titles'], ['pg.stl', 'stl', 'Steals title', 'Steals titles'], ['pg.blk', 'blk', 'Blocks title', 'Blocks titles']];

  function fullName(p) { return ((p.firstName || '') + ' ' + (p.lastName || '')).trim() || p.name || 'Player'; }
  function teamOf(save, id) { return id ? (save.teams || []).filter(function (t) { return t.id === id; })[0] || null : null; }

  // The season (ID) a date belongs to: July 1 → June 30, or the season's own calendar (HDSeason.seasonOfDate)
  function seasonOf(iso) { return iso ? deps().Sn.seasonOfDate(iso) : null; }

  function stints(save, pid) {
    return (save.careerStats && save.careerStats.players && save.careerStats.players[pid]) || [];
  }

  /** First and last seasons with a recorded game (regular season or playoffs). */
  function careerSpan(save, p) {
    var first = null, last = null;
    stints(save, p.id).forEach(function (s) {
      if (s.competition === 'preseason' || !(s.g > 0)) return;
      if (first == null || s.seasonYear < first) first = s.seasonYear;
      if (last == null || s.seasonYear > last) last = s.seasonYear;
    });
    var debut = p.debut && p.debut.date ? seasonOf(p.debut.date) : null;
    if (debut != null && (first == null || debut < first)) first = debut;
    return { first: first, last: last };
  }

  // The champion of season Y and everyone who counts as on that team (cached once decided)
  var champCache = {}, champSoft = { save: null, n: -1, map: {} };
  function championOf(save, Y) {
    var key = (save.id || '') + ':' + Y;
    if (champCache[key]) return champCache[key];
    // not archived yet: the champion and its playoff games are final once crowned, so keep the
    // answer for this save object until its roster archive changes
    var n = (save.rosterHistory || []).length;
    if (champSoft.save !== save || champSoft.n !== n) champSoft = { save: save, n: n, map: {} };
    if (champSoft.map[Y] !== undefined) return champSoft.map[Y];
    var sea = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    var team = sea && sea.postseason && sea.postseason.champion;
    if (!team) return (champSoft.map[Y] = null);
    var ids = {};
    var cs = (save.careerStats && save.careerStats.players) || {};
    Object.keys(cs).forEach(function (pid) {
      if (cs[pid].some(function (s) { return s.seasonYear === Y && s.competition === 'playoffs' && s.teamId === team && s.g > 0; })) ids[pid] = true;
    });
    var snap = (save.rosterHistory || []).filter(function (h) { return h.seasonYear === Y; })[0];
    if (snap) (snap.players || []).forEach(function (p) { if (p.teamId === team) ids[p.id] = true; });
    var out = { teamId: team, ids: ids };
    if (snap) champCache[key] = out;                 // final once the season's rosters are archived
    champSoft.map[Y] = out;
    return out;
  }
  var asCache = {};
  function allStarsOf(save, Y) {
    var key = (save.id || '') + ':' + Y;
    if (asCache[key]) return asCache[key];
    var rec = save.allStar && save.allStar.seasons && save.allStar.seasons[Y], r = rec && rec.rosters;
    if (!r) return null;
    var ids = {};
    // every selection counts (starters, reserves, injury replacements, and selected players who withdrew)
    if (Array.isArray(r.selections)) r.selections.forEach(function (x) { ids[x.playerId] = true; });
    else ['east', 'west'].forEach(function (c) { (Array.isArray(r[c]) ? r[c] : []).forEach(function (id) { ids[id] = true; }); });
    if (rec.results && rec.results.game) asCache[key] = ids;   // final once the game is played (replacements join until then)
    return ids;
  }
  // player id -> seasons on an archived end-of-season roster (rebuilt when the archive changes)
  var rosterIdx = { save: null, n: -1, map: null };
  function rosterSeasons(save) {
    var hist = save.rosterHistory || [];
    if (rosterIdx.save === save && rosterIdx.n === hist.length) return rosterIdx.map;
    var map = {};
    hist.forEach(function (h) { (h.players || []).forEach(function (p) { (map[p.id] || (map[p.id] = [])).push(h.seasonYear); }); });
    rosterIdx = { save: save, n: hist.length, map: map };
    return map;
  }
  function seasonsWithTeam(save, pid) {
    var ys = {};
    stints(save, pid).forEach(function (s) { if (s.competition !== 'preseason') ys[s.seasonYear] = true; });
    (rosterSeasons(save)[pid] || []).forEach(function (y) { ys[y] = true; });
    return Object.keys(ys).map(Number);
  }

  function honors(save, pid) {
    var out = {};
    function add(code, Y) { var l = out[code] || (out[code] = []); if (l.indexOf(Y) === -1) l.push(Y); }
    ((save.careerStats && save.careerStats.awards && save.careerStats.awards[pid]) || []).forEach(function (a) { add(a.code, a.seasonYear); });
    seasonsWithTeam(save, pid).forEach(function (Y) {
      var as = allStarsOf(save, Y); if (as && as[pid]) add('AS', Y);
      var ch = championOf(save, Y); if (ch && ch.ids[pid]) add('CHAMP', Y);
    });
    Object.keys(out).forEach(function (k) { out[k].sort(function (a, b) { return a - b; }); });
    return out;
  }

  function awardCounts(save, pid) {
    var h = honors(save, pid), out = {};
    Object.keys(h).forEach(function (k) { out[k] = h[k].length; });
    return out;
  }

  function majors(awards) {
    return MAJOR_ORDER.filter(function (k) { return awards[k]; }).map(function (k) { return (awards[k] > 1 ? awards[k] + '× ' : '') + MAJOR_SHORT[k]; });
  }

  function peakOvr(save, p) {
    var best = typeof p.overall === 'number' ? p.overall : null;
    var D = deps().Dev;
    if (D && D.history) D.history(save, p.id).forEach(function (h) { if (typeof h.ovr === 'number' && (best == null || h.ovr > best)) best = h.ovr; });
    return best;
  }

  function row(save, p) {
    var r = p.retirement || null, span = careerSpan(save, p), aw = awardCounts(save, p.id);
    var g = 0, pts = 0, trb = 0, ast = 0, since = null, seasons = {}, teamIds = [], lastStint = null;
    stints(save, p.id).forEach(function (s) {
      if (s.competition === 'regular') {
        g += s.g || 0; pts += s.pts || 0; trb += (s.orb || 0) + (s.drb || 0); ast += s.ast || 0;
        if (s.g > 0) { seasons[s.seasonYear] = true; if (since == null || s.seasonYear < since) since = s.seasonYear; }
      }
      if (s.competition !== 'preseason' && s.g > 0) {
        if (s.teamId && teamIds.indexOf(s.teamId) === -1) teamIds.push(s.teamId);
        if (!lastStint || s.seasonYear > lastStint.seasonYear || (s.seasonYear === lastStint.seasonYear && (s.firstDate || '') > (lastStint.firstDate || ''))) lastStint = s;
      }
    });
    var lastTeamId = (r && r.teamId) || p.teamId || (lastStint && lastStint.teamId) || null;
    var lastTeam = teamOf(save, lastTeamId);
    if (lastTeamId && teamIds.indexOf(lastTeamId) === -1) teamIds.push(lastTeamId);
    var exp = Number.isInteger(p.experience) ? p.experience : 0;
    var d = p.draft || null;
    return {
      id: p.id, name: fullName(p), sortName: (p.lastName || '') + ' ' + (p.firstName || ''), portrait: p.portrait || null,
      position: p.position || null, nationality: p.nationality || null,
      draft: d ? { year: d.year, round: d.undrafted ? null : d.round, pick: d.undrafted ? null : d.pick, overall: d.undrafted ? null : d.overall,
        undrafted: !!d.undrafted, teamName: d.teamName || null } : null,
      debutSeason: span.first, finalSeason: span.last,
      retiredDate: p.retiredDate || (r && r.date) || null,
      retiredSeason: r && Number.isInteger(r.seasonYear) ? r.seasonYear : seasonOf(p.retiredDate),
      age: r && typeof r.age === 'number' ? r.age : (typeof p.age === 'number' ? p.age : null),
      seasons: r && typeof r.seasons === 'number' ? r.seasons : Math.max(exp, Object.keys(seasons).length),
      g: g, pts: pts, trb: trb, ast: ast, recordedSince: since,
      awards: aw, majors: majors(aw), championships: aw.CHAMP || 0,
      lastTeamId: lastTeamId, lastTeamName: (r && r.teamName) || (lastTeam && lastTeam.fullName) || null,
      teamIds: teamIds,
      finalOvr: typeof p.overall === 'number' ? p.overall : null, peakOvr: peakOvr(save, p)
    };
  }

  var rowCache = { save: null, n: -1, rows: null };
  function rows(save) {
    var list = save.retiredPlayers || [];
    if (rowCache.save === save && rowCache.n === list.length) return rowCache.rows;
    var out = list.map(function (p) { return row(save, p); });
    rowCache = { save: save, n: list.length, rows: out };
    return out;
  }

  function filter(list, f) {
    f = f || {};
    var q = (f.q || '').trim().toLowerCase();
    return list.filter(function (r) {
      if (q && (r.name + ' ' + (r.lastTeamName || '')).toLowerCase().indexOf(q) === -1) return false;
      if (f.season !== '' && f.season != null && r.retiredSeason !== Number(f.season)) return false;
      if (f.draftYear) {
        if (f.draftYear === 'none') { if (r.draft) return false; }
        else if (f.draftYear === 'undrafted') { if (!r.draft || !r.draft.undrafted) return false; }
        else if (!r.draft || r.draft.undrafted || r.draft.year !== Number(f.draftYear)) return false;
      }
      if (f.position && r.position !== f.position) return false;
      if (f.nationality && r.nationality !== f.nationality) return false;
      if (f.teamId && r.teamIds.indexOf(f.teamId) === -1) return false;
      return true;
    });
  }

  function sortValue(r, key) {
    switch (key) {
      case 'name': return r.sortName;
      case 'pos': return r.position ? POSITIONS.indexOf(r.position) : null;
      case 'nat': return r.nationality;
      case 'draft': return r.draft ? (r.draft.undrafted ? r.draft.year * 1000 + 999 : r.draft.year * 1000 + (r.draft.overall || 998)) : null;
      case 'debut': return r.debutSeason;
      case 'final': return r.finalSeason;
      case 'retired': return r.retiredDate;
      case 'age': return r.age;
      case 'seasons': return r.seasons;
      case 'g': return r.g;
      case 'pts': return r.pts;
      case 'trb': return r.trb;
      case 'ast': return r.ast;
      case 'awards': return MAJOR_ORDER.reduce(function (s, k, i) { return s + (r.awards[k] || 0) * Math.pow(10, MAJOR_ORDER.length - i); }, 0) || null;
      case 'champ': return r.championships || null;
      case 'team': return r.lastTeamName;
    }
    return null;
  }

  // nulls ("—") always last; ties by retirement date (newest first), then name
  function sort(list, key, dir) {
    var sign = dir === 'asc' ? 1 : -1;
    return list.slice().sort(function (a, b) {
      var x = sortValue(a, key), y = sortValue(b, key);
      if (x == null && y != null) return 1;
      if (y == null && x != null) return -1;
      if (x != null && y != null && x !== y) return sign * (typeof x === 'string' ? x.localeCompare(y) : x - y);
      return String(b.retiredDate || '').localeCompare(String(a.retiredDate || '')) || a.sortName.localeCompare(b.sortName);
    });
  }

  function options(save, list) {
    function uniq(vals) { return vals.filter(function (v, i) { return v != null && vals.indexOf(v) === i; }); }
    var teams = {};
    list.forEach(function (r) { r.teamIds.forEach(function (id) { teams[id] = true; }); });
    return {
      seasons: uniq(list.map(function (r) { return r.retiredSeason; })).sort(function (a, b) { return b - a; }),
      draftYears: uniq(list.map(function (r) { return r.draft && !r.draft.undrafted ? r.draft.year : null; })).sort(function (a, b) { return b - a; }),
      undrafted: list.some(function (r) { return r.draft && r.draft.undrafted; }),
      noDraft: list.some(function (r) { return !r.draft; }),
      positions: POSITIONS.filter(function (pos) { return list.some(function (r) { return r.position === pos; }); }),
      nationalities: uniq(list.map(function (r) { return r.nationality; })).sort(),
      teams: (save.teams || []).filter(function (t) { return teams[t.id]; }).map(function (t) { return { id: t.id, name: t.fullName }; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); })
    };
  }

  /* --- accolades ---------------------------------------------------------------- */

  // A season's regular-season leaders are final once the regular season is over
  function seasonComplete(save, Y) {
    var cal = save.calendar || {};
    return Y < cal.seasonYear || (Y === cal.seasonYear && (cal.phase === 'playoffs' || cal.phase === 'offseason'));
  }

  var titleCache = {};
  function statTitles(save, Y) {
    var key = (save.id || '') + ':' + Y;
    if (titleCache[key]) return titleCache[key];
    var lead = deps().CS.leagueLeaders(save, Y, 'regular'), out = {};
    TITLE_STATS.forEach(function (t) { out[t[1]] = lead[t[0]] || []; });
    titleCache[key] = out;
    return out;
  }

  function accolades(save, pid) {
    var aw = awardCounts(save, pid), titles = {}, years = {};
    TITLE_STATS.forEach(function (t) { titles[t[1]] = []; });
    stints(save, pid).forEach(function (s) { if (s.competition === 'regular' && s.g > 0) years[s.seasonYear] = true; });
    var since = null;
    Object.keys(years).map(Number).sort(function (a, b) { return a - b; }).forEach(function (Y) {
      if (since == null) since = Y;
      if (!seasonComplete(save, Y)) return;
      var t = statTitles(save, Y);
      TITLE_STATS.forEach(function (x) { if (t[x[1]].indexOf(pid) !== -1) titles[x[1]].push(Y); });
    });
    var counts = {
      champ: aw.CHAMP || 0, mvp: aw.MVP || 0, fmvp: aw.FMVP || 0, dpoy: aw.DPOY || 0, as: aw.AS || 0,
      allLeague: (aw.ALL1 || 0) + (aw.ALL2 || 0) + (aw.ALL3 || 0), all1: aw.ALL1 || 0, all2: aw.ALL2 || 0, all3: aw.ALL3 || 0,
      allDef: (aw.DEF1 || 0) + (aw.DEF2 || 0), def1: aw.DEF1 || 0, def2: aw.DEF2 || 0,
      allRookie: (aw.ROOK1 || 0) + (aw.ROOK2 || 0), rook1: aw.ROOK1 || 0, rook2: aw.ROOK2 || 0,
      roy: aw.ROY || 0, mip: aw.MIP || 0, sixthMan: (aw.SMOY || 0) + (aw['6MOY'] || 0), sixthWoman: aw['6WOY'] || 0, sixthPlayer: aw['6POY'] || 0
    };
    // weekly and monthly honors (scripts/honors.js; every one counts, several a season)
    var hon = deps().Hon && save.honors ? deps().Hon.counts(save, pid) : { POTW: 0, POTM: 0, ROTM: 0 };
    counts.potw = hon.POTW; counts.potm = hon.POTM; counts.rotm = hon.ROTM;
    // All-Star Weekend (scripts/all-star.js honorsOf): starts and appearances apart from selections, the game's
    // MVP and the competitions (titles and entries); each with its seasons in allStar
    var AS = deps().AS, asr = AS && AS.honorsOf ? AS.honorsOf(save, pid) : null;
    counts.asmvp = aw.ASMVP || 0;
    counts.asStart = asr ? asr.starts.length : 0; counts.asApp = asr ? asr.appearances.length : 0;
    counts.dunk = asr ? asr.contests.dunk.wins.length : 0; counts.three = asr ? asr.contests.three.wins.length : 0; counts.skills = asr ? asr.contests.skills.wins.length : 0;
    counts.contestApps = asr ? asr.contests.dunk.entries.length + asr.contests.three.entries.length + asr.contests.skills.entries.length : 0;
    var any = Object.keys(counts).some(function (k) { return counts[k] > 0; }) || TITLE_STATS.some(function (t) { return titles[t[1]].length; });
    return { counts: counts, titles: titles, since: since, any: any, allStar: asr };
  }

  return {
    MAJOR_ORDER: MAJOR_ORDER, MAJOR_SHORT: MAJOR_SHORT, TITLE_STATS: TITLE_STATS, POSITIONS: POSITIONS,
    row: row, rows: rows, filter: filter, sort: sort, options: options,
    accolades: accolades, honors: honors, championOf: championOf, allStarsOf: allStarsOf, careerSpan: careerSpan, seasonOf: seasonOf, statTitles: statTitles, seasonComplete: seasonComplete
  };
});
