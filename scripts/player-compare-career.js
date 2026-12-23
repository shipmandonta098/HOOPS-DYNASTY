/* ==========================================================================
   HOOPS DYNASTY — Player Comparisons: careers (model: no DOM, no randomness, nothing stored)
   The Achievements, Career, Contracts, Game Highs, Head-to-Head and rating-history
   parts of Player Comparisons (scripts/player-compare.js holds the rest). Read-only:
   every value comes from a record the game already keeps; nothing is estimated.

   SOURCES
     achievements   HDRetiredPlayers.honors (awards, All-Star, championships) and
                    accolades (stat titles), HDHonors items (weekly / monthly honors),
                    HDHallOfFame.member; franchises and seasons from the career stints
     career         HDCareerStats.line over the stints, regular season and postseason
                    apart (cumulative totals, never averaged season averages; the
                    postseason line includes Play-In games, as player profiles count
                    them). Playoff and Finals appearances: seasons the player played
                    postseason games for a team that was in a playoff series (Play-In
                    series don't count) / in the Finals. Championships: championOf.
                    Peak overall: HDDevelopment.history (season-end snapshots) and
                    today. Best seasons: the highest PER among seasons with 40% of the
                    team's games. Earnings: HDContracts.careerEarnings (paychecks
                    processed in this league). Milestones: career regular-season totals.
     contracts      HDContracts (status, active or latest contract, years, guarantees,
                    options, remaining guaranteed, free agency, clauses). A salary is a
                    description, never an advantage.
     game highs     HDGameHighs.playerTable: each category's best single game, with the
                    game ids, per season or career, per competition
     head-to-head   HDPlayerCompare.boxIndex: kept box scores (current and previous season
                    league-wide; the user's games and the postseason for good) in which both
                    played, on opposite teams. Box scores say they shared the floor, never
                    that they guarded each other.
     rating history HDDevelopment.history: real season-end snapshots only, then today
     progression    per regular season: HDCareerStats.line over that season's stints
                    (age on Feb 1, as career stats count it) with the season-end rating
                    snapshot (today's for a season still in progress); no snapshot, no rating
     era context    per regular season: the league's pace, TS% and offensive rating
                    (HDLeagueTrends, every recorded game), the player's TS% and TS+
                    (100 × TS% ÷ league TS%), points per 100 possessions from the Stats
                    section's on-court tracking (null where a season wasn't tracked).
                    Nothing is pace- or era-"adjusted" by estimate.

   API (all read-only):
     achievements(save, id) / career(save, id) / contract(save, id)
     highs(save, id, { period, season, comp }) / headToHead(save, a, b) / ratingHistory(save, id)
     progression(save, id) / era(save, id)
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDPlayerCompareCareer = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var node = typeof module === 'object' && module.exports;
  var G = typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : {};
  function dep(name, path) { try { return node ? require(path) : G[name]; } catch (e) { return null; } }
  var cache = null;
  function deps() {
    return cache || (cache = {
      PC: dep('HDPlayerCompare', './player-compare.js'), Season: dep('HDSeason', './season.js'), CS: dep('HDCareerStats', './career-stats.js'),
      Ret: dep('HDRetiredPlayers', './retired-players.js'), Hon: dep('HDHonors', './honors.js'), HOF: dep('HDHallOfFame', './hall-of-fame.js'),
      Dev: dep('HDDevelopment', './development.js'), K: dep('HDContracts', './contracts.js'), GH: dep('HDGameHighs', './game-highs.js'),
      LT: dep('HDLeagueTrends', './league-trends.js')
    });
  }
  function label(Y) { return deps().Season.label(Y); }
  function stintsOf(save, id) { return ((save.careerStats && save.careerStats.players && save.careerStats.players[id]) || []).slice(); }
  function dv(a, b) { return b > 0 ? a / b : null; }
  function teamName(save, id) { var t = (save.teams || []).filter(function (x) { return x.id === id; })[0]; return t ? t.fullName : null; }
  function teamAbbr(save, id) { var t = (save.teams || []).filter(function (x) { return x.id === id; })[0]; return t ? t.abbreviation : null; }

  /* --- achievements ------------------------------------------------------------------ */

  // [code(s), label, gold accent]
  var AWARD_ROWS = [
    [['CHAMP'], 'Championships', true], [['FMVP'], 'Finals MVP', true], [['MVP'], 'Most Valuable Player', true],
    [['DPOY'], 'Defensive Player of the Year', false], [['ROY'], 'Rookie of the Year', false], [['MIP'], 'Most Improved Player', false],
    [['SMOY', '6MOY'], 'Sixth Man of the Year', false], [['6WOY'], 'Sixth Woman of the Year', false], [['6POY'], 'Sixth Player of the Year', false],
    [['ALL1'], 'All-League First Team', false], [['ALL2'], 'All-League Second Team', false], [['ALL3'], 'All-League Third Team', false],
    [['DEF1'], 'All-Defensive First Team', false], [['DEF2'], 'All-Defensive Second Team', false], [['AS'], 'All-Star', false]
  ];
  var TITLE_LABELS = { pts: 'Scoring titles', trb: 'Rebounding titles', ast: 'Assists titles', stl: 'Steals titles', blk: 'Blocks titles' };

  /**
   * -> { rows: [{ id, label, gold, count, years: [season labels] }] (every category, count 0 included),
   *      hof: { classYear, label } | null, franchises: [{ teamId, name, abbr, seasons: [labels], from, to }], since }
   */
  function achievements(save, id) {
    var R = deps().Ret, Hon = deps().Hon;
    var h = R ? R.honors(save, id) : {}, rows = [];
    AWARD_ROWS.forEach(function (r) {
      var ys = [];
      r[0].forEach(function (c) { (h[c] || []).forEach(function (y) { if (ys.indexOf(y) === -1) ys.push(y); }); });
      ys.sort(function (a, b) { return a - b; });
      rows.push({ id: r[0][0], label: r[1], gold: r[2], count: ys.length, years: ys.map(label) });
    });
    var acc = R ? R.accolades(save, id) : null;
    Object.keys(TITLE_LABELS).forEach(function (k) {
      var ys = acc ? acc.titles[k] || [] : [];
      rows.push({ id: 'title-' + k, label: TITLE_LABELS[k], gold: false, count: ys.length, years: ys.map(label) });
    });
    if (Hon && save.honors) {
      ['POTW', 'POTM', 'ROTM'].forEach(function (t) {
        var items = Hon.list(save, { playerId: id, type: t }), by = {};
        items.forEach(function (x) { by[x.seasonYear] = (by[x.seasonYear] || 0) + 1; });
        rows.push({ id: t, label: Hon.LABELS && Hon.LABELS[t] ? Hon.LABELS[t] : t, gold: false, count: items.length,
          years: Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).map(function (y) { return label(y) + (by[y] > 1 ? ' (' + by[y] + ')' : ''); }) });
      });
    }
    var m = deps().HOF ? deps().HOF.member(save, id) : null;
    // franchises in order, with the seasons played for each (regular season or postseason games)
    var fr = {}, order = [];
    stintsOf(save, id).filter(function (s) { return s.competition !== 'preseason' && s.g > 0; })
      .sort(function (a, b) { return a.seasonYear - b.seasonYear || String(a.firstDate).localeCompare(String(b.firstDate)); })
      .forEach(function (s) {
        if (!fr[s.teamId]) { fr[s.teamId] = []; order.push(s.teamId); }
        if (fr[s.teamId].indexOf(s.seasonYear) === -1) fr[s.teamId].push(s.seasonYear);
      });
    return {
      rows: rows,
      hof: m ? { classYear: m.classYear, label: 'Hall of Fame, class of ' + m.classYear } : null,
      franchises: order.map(function (t) {
        var ys = fr[t].sort(function (a, b) { return a - b; });
        return { teamId: t, name: teamName(save, t) || (stintsOf(save, id).filter(function (s) { return s.teamId === t; })[0] || {}).teamAbbr || '—',
          abbr: teamAbbr(save, t), seasons: ys.map(label), from: label(ys[0]), to: label(ys[ys.length - 1]) };
      }),
      since: acc ? acc.since : null
    };
  }

  /* --- career -------------------------------------------------------------------------- */

  var MILESTONES = [
    ['pts', 'points', [5000, 10000, 15000, 20000, 25000, 30000, 35000, 40000]],
    ['trb', 'rebounds', [2500, 5000, 7500, 10000, 12500, 15000]],
    ['ast', 'assists', [2500, 5000, 7500, 10000, 12500]],
    ['stl', 'steals', [500, 1000, 1500, 2000]],
    ['blk', 'blocks', [500, 1000, 1500, 2000, 2500]],
    ['tp', 'three-pointers', [500, 1000, 1500, 2000, 2500, 3000]],
    ['g', 'games', [500, 750, 1000, 1250, 1500]]
  ];
  function lineOf(save, stints) {
    if (!stints.length) return null;
    var L = deps().CS.line(save.careerStats, stints), t = L.totals, trb = t.orb + t.drb;
    return {
      g: t.g, gs: t.gs, mp: t.mp, pts: t.pts, trb: trb, ast: t.ast, stl: t.stl, blk: t.blk, tov: t.tov, tp: t.tp,
      ppg: dv(t.pts, t.g), rpg: dv(trb, t.g), apg: dv(t.ast, t.g), spg: dv(t.stl, t.g), bpg: dv(t.blk, t.g), mpg: dv(t.mp, t.g),
      fgPct: dv(t.fg, t.fga), tpPct: dv(t.tp, t.tpa), ftPct: dv(t.ft, t.fta), ts: dv(t.pts, 2 * (t.fga + 0.44 * t.fta)),
      per: L.advanced.per, ws: L.advanced.ws, ws48: L.advanced.ws48, bpm: L.advanced.bpm, vorp: L.advanced.vorp
    };
  }
  function teamRegularGames(save, Y, teamId) {
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    return s ? s.games.filter(function (g) { return g.phase === 'regular' && g.status === 'final' && (g.homeId === teamId || g.awayId === teamId); }).length : 0;
  }
  function peakOvr(save, p) {
    var best = null, at = null;
    (deps().Dev ? deps().Dev.history(save, p.id) : []).forEach(function (h) { if (typeof h.ovr === 'number' && (best == null || h.ovr > best)) { best = h.ovr; at = h.point === 'now' ? 'now' : label(h.seasonYear); } });
    if (typeof p.overall === 'number' && (best == null || p.overall > best)) { best = p.overall; at = p.retired ? 'at retirement' : 'now'; }
    return { value: best, when: at };
  }

  /**
   * -> { regular: line | null, postseason: line | null, seasons, franchises, playoffs, finals, championships,
   *      peak: { value, when }, best: [{ seasonYear, label, teams, g, ppg, rpg, apg, per, ws }], earnings, milestones: [text], since }
   */
  function career(save, id) {
    var PC = deps().PC, x = PC.find(save, id);
    if (!x) return null;
    var all = stintsOf(save, id);
    var reg = all.filter(function (s) { return s.competition === 'regular' && s.g > 0; }), post = all.filter(function (s) { return s.competition === 'playoffs' && s.g > 0; });
    var regular = lineOf(save, reg), postseason = lineOf(save, post);
    var seasonYears = []; reg.forEach(function (s) { if (seasonYears.indexOf(s.seasonYear) === -1) seasonYears.push(s.seasonYear); });
    var teams = []; all.forEach(function (s) { if (s.competition !== 'preseason' && s.g > 0 && teams.indexOf(s.teamId) === -1) teams.push(s.teamId); });
    // playoff / Finals appearances from the season's series (Play-In series aren't the playoffs)
    var playoffs = [], finals = [];
    post.forEach(function (s) {
      var sea = save.schedule && save.schedule.seasons && save.schedule.seasons[s.seasonYear];
      var series = (sea && sea.series) || [], inIt = function (r) { return r.topId === s.teamId || r.bottomId === s.teamId; };
      if (series.some(function (r) { return r.round !== 'play-in' && inIt(r); }) && playoffs.indexOf(s.seasonYear) === -1) playoffs.push(s.seasonYear);
      if (series.some(function (r) { return r.round === 'finals' && inIt(r); }) && finals.indexOf(s.seasonYear) === -1) finals.push(s.seasonYear);
    });
    var champs = (deps().Ret ? deps().Ret.honors(save, id).CHAMP : null) || [];
    // best seasons: PER among seasons with 40% of the teams' games
    var best = seasonYears.map(function (Y) {
      var st = reg.filter(function (s) { return s.seasonYear === Y; }), l = lineOf(save, st);
      var tg = Math.max.apply(null, st.map(function (s) { return teamRegularGames(save, Y, s.teamId); }).concat([0]));
      return { seasonYear: Y, label: label(Y), teams: st.map(function (s) { return s.teamAbbr || teamAbbr(save, s.teamId); }).filter(Boolean).join(' / '), g: l.g,
        ppg: l.ppg, rpg: l.rpg, apg: l.apg, ts: l.ts, per: l.per, ws: l.ws, qualified: tg > 0 && l.g >= 0.4 * tg };
    }).filter(function (b) { return b.qualified && b.per != null; }).sort(function (a, b) { return b.per - a.per || a.seasonYear - b.seasonYear; }).slice(0, 3);
    var milestones = [];
    if (regular) MILESTONES.forEach(function (m) {
      var v = regular[m[0]], hit = m[2].filter(function (t) { return v >= t; }).pop();
      if (hit) milestones.push({ stat: m[0], value: hit, text: hit.toLocaleString() + ' ' + m[1], total: v });
    });
    var K = deps().K;
    return {
      regular: regular, postseason: postseason, seasons: seasonYears.length, franchises: teams.length,
      playoffs: playoffs.length, playoffYears: playoffs.sort().map(label), finals: finals.length, finalsYears: finals.sort().map(label),
      championships: champs.length, championshipYears: champs.map(label),
      peak: peakOvr(save, x.player), best: best,
      earnings: K && save.contracts ? K.careerEarnings(save, id) : null,
      milestones: milestones,
      since: seasonYears.length ? label(Math.min.apply(null, seasonYears)) : null
    };
  }

  /* --- contracts ----------------------------------------------------------------------- */

  var TYPE_LABELS = { 'rookie-scale': 'Rookie scale', minimum: 'Minimum', maximum: 'Maximum', veteran: 'Veteran', extension: 'Extension' };
  var STATUS_LABELS = { 'under-contract': 'Under contract', UFA: 'Unrestricted free agent', RFA: 'Restricted free agent', 'unsigned-rookie': 'Unsigned', retired: 'Retired' };
  var GUARANTEE = { full: 'Guaranteed', partial: 'Partially guaranteed', none: 'Non-guaranteed' };

  /**
   * -> { status, statusLabel, current: bool (an active deal), contract: { type, team, signed, start, end, years: [{ label, salary, capHit, guarantee, option }],
   *      total, aav, remaining (seasons from this one), remainingGuaranteed, salary (this season), capHit, freeAgency: { year, status }, noTrade, tradeBonusPct, tenDay } | null,
   *      earnings }
   */
  function contract(save, id) {
    var K = deps().K, Y = save.calendar.seasonYear;
    if (!K || !save.contracts) return { status: null, statusLabel: null, current: false, contract: null, earnings: null };
    var st = K.playerStatus(save, id), c = K.activeContract(save, id) || K.latestContract(save, id), active = !!K.activeContract(save, id);
    var out = { status: st, statusLabel: STATUS_LABELS[st] || st, current: active, contract: null, earnings: K.careerEarnings(save, id) };
    if (!c) return out;
    var yr = K.yearFor(c, Y), fa = K.freeAgency(c);
    out.contract = {
      type: c.term ? (c.term.kind === 'hardship' ? '10-day (hardship)' : '10-day') : TYPE_LABELS[c.type] || (c.type ? c.type : null),
      team: c.signingTeamName || teamName(save, c.teamId) || null, teamId: c.teamId || c.signingTeamId || null,
      signed: c.signedDate ? deps().Season.formatDate(c.signedDate) : null,
      start: label(c.startSeason), end: label(c.endSeason),
      years: c.years.map(function (y) {
        return { seasonYear: y.seasonYear, label: label(y.seasonYear), salary: y.salary, capHit: y.capHit, guarantee: GUARANTEE[y.guarantee] || null,
          option: y.option ? (y.option === 'player' ? 'Player option' : 'Team option') + (y.optionStatus && y.optionStatus !== 'pending' ? ' (' + y.optionStatus + ')' : '') : null,
          past: y.seasonYear < Y };
      }),
      total: K.totalValue(c), aav: K.aav(c),
      remaining: active ? K.yearsRemaining(c, Y) : 0, remainingGuaranteed: active ? K.remainingGuaranteed(c, Y) : 0,
      salary: active && yr ? yr.salary : null, capHit: active && yr ? yr.capHit : null,
      freeAgency: active ? { year: label(fa.year), status: fa.status } : null,
      noTrade: !!(c.clauses && c.clauses.noTrade), tradeBonusPct: c.clauses && c.clauses.tradeBonusPct ? c.clauses.tradeBonusPct : 0,
      status: c.status
    };
    return out;
  }

  /* --- game highs ---------------------------------------------------------------------- */

  // Higher is better for production; volume, turnovers and fouls are records, not advantages
  var HIGH_BETTER = { mp: null, fg: 'high', fga: null, tp: 'high', tpa: null, two: 'high', twoa: null, ft: 'high', fta: null, orb: 'high', drb: 'high', trb: 'high',
    ast: 'high', stl: 'high', blk: 'high', tov: null, pf: null, pts: 'high', pm: 'high' };
  var COMP_OF = { regular: 'regular', playoffs: 'playoffs', 'play-in': 'playin', preseason: 'preseason' };
  /**
   * f = { period: 'season' | anything else (career), season, comp }
   * -> { label, games, cells: { stat: { v, n, ids } | null }, incomplete: [season labels], stats: [{ id, label, title, better }] }
   */
  function highs(save, id, f) {
    var GH = deps().GH, x = deps().PC.find(save, id);
    f = f || {};
    var comp = COMP_OF[f.comp] || 'regular';
    var stats = (GH ? GH.STATS : []).map(function (s) { return { id: s[0], label: s[1], title: s[2], better: HIGH_BETTER[s[0]] || null }; });
    if (!GH || !x || !save.gameHighs) return { label: '—', games: 0, cells: {}, incomplete: [], stats: stats };
    var t = GH.playerTable(save, x.player, comp);
    var compLabel = GH.COMP_LABELS[comp];
    if (f.period === 'season') {
      var row = t.rows.filter(function (r) { return r.seasonYear === f.season; })[0];
      return { label: label(f.season) + ' · ' + compLabel, games: row ? row.g : 0, cells: row ? row.cells : {}, incomplete: t.incomplete.filter(function (l) { return l === label(f.season); }), stats: stats };
    }
    return { label: 'Career · ' + compLabel, games: t.career ? t.career.g : 0, cells: t.career ? t.career.cells : {}, incomplete: t.incomplete, stats: stats };
  }

  /* --- head-to-head -------------------------------------------------------------------- */

  var TYPE_LABEL = { regular: 'Regular Season', playoffs: 'Playoffs', 'play-in': 'Play-In', preseason: 'Preseason' };
  function sumLine(list) {
    var t = { g: list.length, mp: 0, pts: 0, trb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fg: 0, fga: 0, tp: 0, tpa: 0, ft: 0, fta: 0 };
    list.forEach(function (g) { t.mp += g.mp; t.pts += g.pts; t.trb += g.orb + g.drb; ['ast', 'stl', 'blk', 'tov', 'fg', 'fga', 'tp', 'tpa', 'ft', 'fta'].forEach(function (k) { t[k] += g[k]; }); });
    return { g: t.g, mpg: dv(t.mp, t.g), ppg: dv(t.pts, t.g), rpg: dv(t.trb, t.g), apg: dv(t.ast, t.g), spg: dv(t.stl, t.g), bpg: dv(t.blk, t.g), tpg: dv(t.tov, t.g),
      fgPct: dv(t.fg, t.fga), tpPct: dv(t.tp, t.tpa), ts: dv(t.pts, 2 * (t.fga + 0.44 * t.fta)) };
  }
  /**
   * Games both played on opposite teams (kept box scores only).
   * -> { games: [{ id, date, dateLabel, seasonLabel, type, typeLabel, teamA, teamB, scoreA, scoreB, winner: 'a'|'b', a: {mp, pts, trb, ast}, b: {...} }] (newest first),
   *      count, record: { a, b } (wins for each player's team), lines: { a, b } (per game in those games), byType: { type: count }, together, coverage }
   */
  function headToHead(save, aId, bId) {
    var idx = deps().PC.boxIndex(save), A = idx[aId] || [], B = idx[bId] || [];
    var byB = {}; B.forEach(function (g) { byB[g.id] = g; });
    var games = [], ga = [], gb = [], rec = { a: 0, b: 0 }, together = 0, byType = {};
    A.forEach(function (g) {
      var o = byB[g.id];
      if (!o) return;
      if (o.teamId === g.teamId) { together++; return; }
      var r = save.gameLog.games[g.id], ta = r.teams[0].id === g.teamId ? 0 : 1;
      var sa = r.score[ta], sb = r.score[1 - ta], w = sa > sb ? 'a' : 'b';
      rec[w]++; ga.push(g); gb.push(o); byType[g.type] = (byType[g.type] || 0) + 1;
      games.push({ id: g.id, date: g.date, dateLabel: deps().Season.formatDate(g.date), seasonLabel: label(g.seasonYear), type: g.type, typeLabel: TYPE_LABEL[g.type] || g.type,
        teamA: teamAbbr(save, g.teamId) || r.teams[ta].abbr, teamB: teamAbbr(save, o.teamId) || r.teams[1 - ta].abbr, scoreA: sa, scoreB: sb, ot: r.ot || 0, winner: w,
        a: { mp: g.mp, pts: g.pts, trb: g.orb + g.drb, ast: g.ast, started: g.started }, b: { mp: o.mp, pts: o.pts, trb: o.orb + o.drb, ast: o.ast, started: o.started } });
    });
    games.reverse();
    return { games: games, count: games.length, record: rec, lines: { a: ga.length ? sumLine(ga) : null, b: gb.length ? sumLine(gb) : null }, byType: byType, together: together,
      coverage: 'Box scores are kept for the current and previous season league-wide, and for good for your team’s games and the postseason; older meetings aren’t on record.' };
  }

  /* --- rating history ------------------------------------------------------------------ */

  /** -> [{ seasonYear, label (season or "Today"), ovr, pot, age, teamAbbr }] oldest first: real snapshots only */
  function ratingHistory(save, id) {
    var D = deps().Dev, x = deps().PC.find(save, id);
    if (!D || !x) return [];
    var out = D.history(save, id).map(function (h) {
      return { seasonYear: h.seasonYear, label: h.point === 'now' ? 'Today' : 'End of ' + label(h.seasonYear), point: h.point, ovr: h.ovr, pot: h.pot, age: h.age, teamAbbr: teamAbbr(save, h.teamId) };
    });
    return out;
  }

  /* --- progression and era context ---------------------------------------------------- */

  var PROGRESS_STATS = [
    { id: 'ovr', label: 'Overall', fmt: 'rating' }, { id: 'ppg', label: 'Points per game', fmt: 'd1' }, { id: 'rpg', label: 'Rebounds per game', fmt: 'd1' },
    { id: 'apg', label: 'Assists per game', fmt: 'd1' }, { id: 'ts', label: 'TS%', fmt: 'pct' }, { id: 'per', label: 'PER', fmt: 'd1' }, { id: 'ws', label: 'Win Shares', fmt: 'd1' },
    { id: 'mpg', label: 'Minutes per game', fmt: 'd1' }
  ];
  /** -> [{ seasonYear, label, age, teams, g, mpg, ppg, rpg, apg, ts, per, ws, ovr, pot }] oldest first (regular seasons with games) */
  function progression(save, id) {
    var x = deps().PC.find(save, id);
    if (!x) return [];
    var reg = stintsOf(save, id).filter(function (s) { return s.competition === 'regular' && s.g > 0; });
    var hist = deps().Dev ? deps().Dev.history(save, id) : [], snap = {};
    hist.forEach(function (h) { if (h.point === 'season' || !snap[h.seasonYear]) snap[h.seasonYear] = h; });
    var ys = []; reg.forEach(function (s) { if (ys.indexOf(s.seasonYear) === -1) ys.push(s.seasonYear); });
    return ys.sort(function (a, b) { return a - b; }).map(function (Y) {
      var st = reg.filter(function (s) { return s.seasonYear === Y; }), l = lineOf(save, st), h = snap[Y];
      // a 'now' point only stands for the season in progress
      if (h && h.point === 'now' && Y !== save.calendar.seasonYear) h = null;
      return { seasonYear: Y, label: label(Y), age: st[0].age != null ? st[0].age : null, teams: st.map(function (s) { return s.teamAbbr || teamAbbr(save, s.teamId); }).filter(Boolean).join(' / '),
        g: l.g, mpg: l.mpg, ppg: l.ppg, rpg: l.rpg, apg: l.apg, ts: l.ts, per: l.per, ws: l.ws, ovr: h ? h.ovr : null, pot: h ? h.pot : null, ratingPoint: h ? h.point : null };
    });
  }
  /** -> [{ seasonYear, label, age, g, leaguePace, leagueTs, leagueOrtg, ts, tsPlus, pts100 }] oldest first */
  function era(save, id) {
    var LT = deps().LT, PC = deps().PC, lg = {};
    if (LT) LT.seasons(save, 'regular').forEach(function (r) { lg[r.seasonYear] = r.values.perGame; });
    return progression(save, id).map(function (r) {
      var L = lg[r.seasonYear] || {}, row = PC.seasonRow ? PC.seasonRow(save, id, r.seasonYear, 'regular', 'traditional', 'per100') : null;
      return { seasonYear: r.seasonYear, label: r.label, age: r.age, teams: r.teams, g: r.g, leaguePace: L.pace != null ? L.pace : null, leagueTs: L.ts != null ? L.ts : null,
        leagueOrtg: L.ortg != null ? L.ortg : null, ts: r.ts, tsPlus: r.ts != null && L.ts ? 100 * r.ts / L.ts : null,
        pts100: row && row.v && row.v.pts != null ? row.v.pts : null };
    });
  }

  return { PROGRESS_STATS: PROGRESS_STATS, progression: progression, era: era, AWARD_ROWS: AWARD_ROWS, MILESTONES: MILESTONES, TYPE_LABELS: TYPE_LABELS, HIGH_BETTER: HIGH_BETTER,
    achievements: achievements, career: career, contract: contract, highs: highs, headToHead: headToHead, ratingHistory: ratingHistory };
});
