/* ==========================================================================
   HOOPS DYNASTY — Player Comparisons (model: no DOM, no randomness, nothing stored)
   Any two players side by side, by permanent player id. Read-only analysis of
   records the game already keeps; nothing here changes the save or gameplay.

   PLAYERS (find / search)
     active      save.players (on a roster)
     free agent  save.freeAgents
     retired     save.retiredPlayers (as they were the day they retired);
                 Hall of Fame inductees are retired players HDHallOfFame lists
     prospect    save.draft.prospects (the current class, undrafted). Their overall
                 and potential are always the user's scouts' read (HDDraft.view,
                 HDTeamOps), in search results too, never the true values; attributes
                 show as the player profile shows them. Prospects have no games.

   SOURCES (reused, never recomputed differently)
     header / biography   the player record (identity, bio, career, draft, debut),
                          HDRetiredPlayers.row (retirement, career span, teams),
                          HDInjuries.status, HDContracts
     statistics           a season: HDLeagueStats.table (the Stats section's rows:
                          per game / totals / per 36 / per 100 possessions, +/-,
                          on-court ratings, advanced); a career: HDCareerStats.line
                          over the player's stints (cumulative totals ÷ games or
                          minutes, never an average of season averages); last 5 /
                          10 / 20 games: the box scores HDGameLog keeps (current
                          and previous season league-wide, older seasons for the
                          user's games and the postseason); same age: the career
                          stints of the season(s) the player was that age (age on
                          Feb 1, as career stats count it), summed like a career;
                          a date range: the kept box scores between two dates
     ratings / tendencies the stored attributes, mental attributes and tendencies
     accomplishments      HDRetiredPlayers.honors (official award records only)

   Statistics a sample can't support are null (shown "—"), never estimated:
   per 100 possessions, +/- and on-court ratings exist per season only (the
   on-court tracking); team-context rates (PER, usage, rebound / assist / steal /
   block %, Win Shares, BPM, VORP) need season context, so last-N samples have
   only the box-score rates (TS%, eFG%, 3PAr, FTr, TOV%, AST/TO).
   Career playoff totals include Play-In games (as player profiles count them);
   a single season keeps Play-In separate (as the Stats section does).

   ANALYSIS (profile / observations)
     Skill areas are averages of the player's own attributes. Each is read
     against the league average for his position (active players) and how much
     the position relies on it (ROLE): a center's ball handling is never a
     weakness, a point guard's is. Statistical standouts are league percentiles
     among qualified players in the season shown. Tendencies describe style
     (how often), never quality. Nothing declares one player better overall.

   HDPlayerCompare.find(save, id) / search(save, filters) / header(save, id)
     overview(save, a, b) / biography(save, id) / seasons(save, id)
     stats(save, id, { period, season, age, from, to, comp }) / ages(save, id) / ratings(save, id) / tendencies(save, id)
     profile(save, id) / observations(save, a, b) / edge(col, va, vb)
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDPlayerCompare = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // the person's own pronouns (scripts/personnel.js; they/them when no gender is on record)
  function Pers() { return typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js'); }  // eslint-disable-line no-undef

  var node = typeof module === 'object' && module.exports;
  var G = typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : {};
  function dep(name, path) { try { return node ? require(path) : G[name]; } catch (e) { return null; } }
  var cache = null;
  function deps() {
    return cache || (cache = {
      Season: dep('HDSeason', './season.js'), CS: dep('HDCareerStats', './career-stats.js'), LS: dep('HDLeagueStats', './league-stats.js'),
      Attr: dep('HDPlayerAttributes', './player-attributes.js'), Mental: dep('HDPlayerMental', './player-mental.js'), Tend: dep('HDTendencies', './player-tendencies.js'),
      Ident: dep('HDPlayerIdentity', './player-identity.js'), Career: dep('HDPlayerCareer', './player-career.js'), Nat: dep('HDPlayerBio', './player-bio.js'),
      Roster: dep('HDRoster', './roster.js'), Ratings: dep('HDPlayerRatings', './player-ratings.js'), Retired: dep('HDRetiredPlayers', './retired-players.js'),
      HOF: dep('HDHallOfFame', './hall-of-fame.js'), Inj: dep('HDInjuries', './injuries.js'), K: dep('HDContracts', './contracts.js'), Log: dep('HDGameLog', './game-log.js'),
      Draft: dep('HDDraft', './draft.js')
    });
  }

  var STATUS_LABELS = { active: 'Active', 'free-agent': 'Free Agent', retired: 'Retired', hof: 'Hall of Fame', prospect: 'Draft Prospect' };
  var PERIODS = [{ id: 'season', label: 'Season' }, { id: 'career', label: 'Career' }, { id: 'age', label: 'Same Age' }, { id: 'last5', label: 'Last 5 Games', n: 5 },
    { id: 'last10', label: 'Last 10 Games', n: 10 }, { id: 'last20', label: 'Last 20 Games', n: 20 }, { id: 'range', label: 'Date Range' }];
  var COMPS = [{ id: 'regular', label: 'Regular Season' }, { id: 'playoffs', label: 'Playoffs' }, { id: 'play-in', label: 'Play-In' }, { id: 'preseason', label: 'Preseason' }];
  var MODES = [{ id: 'perGame', label: 'Per Game' }, { id: 'totals', label: 'Totals' }, { id: 'per36', label: 'Per 36 Minutes' },
    { id: 'per100', label: 'Per 100 Possessions' }, { id: 'advanced', label: 'Advanced' }];

  // [id, label, title, format, better: 'high' | 'low' | null (volume, role or context: never highlighted)]
  function C(id, label, title, fmt, better) { return { id: id, label: label, title: title, fmt: fmt, better: better || null }; }
  // Titles follow the Stats section (HDLeagueStats.COLUMNS); turnovers read lower-is-better here
  var TRAD = [C('gp', 'GP', 'Games played', 'int'), C('gs', 'GS', 'Games started', 'int'), C('min', 'MIN', 'Minutes played', 'min'),
    C('pts', 'PTS', 'Points', 'n', 'high'), C('fgm', 'FGM', 'Field goals made', 'n'), C('fga', 'FGA', 'Field goals attempted', 'n'),
    C('fgPct', 'FG%', 'Field goal percentage (makes ÷ attempts)', 'pct', 'high'), C('tpm', '3PM', 'Three-pointers made', 'n'), C('tpa', '3PA', 'Three-pointers attempted', 'n'),
    C('tpPct', '3P%', 'Three-point percentage', 'pct', 'high'), C('twoPm', '2PM', 'Two-pointers made', 'n'), C('twoPa', '2PA', 'Two-pointers attempted', 'n'),
    C('twoPct', '2P%', 'Two-point percentage', 'pct', 'high'), C('efg', 'eFG%', 'Effective field goal percentage: (FGM + 0.5 × 3PM) ÷ FGA', 'pct', 'high'),
    C('ftm', 'FTM', 'Free throws made', 'n'), C('fta', 'FTA', 'Free throws attempted', 'n'), C('ftPct', 'FT%', 'Free throw percentage', 'pct', 'high'),
    C('oreb', 'OREB', 'Offensive rebounds', 'n', 'high'), C('dreb', 'DREB', 'Defensive rebounds', 'n', 'high'), C('reb', 'REB', 'Total rebounds', 'n', 'high'),
    C('ast', 'AST', 'Assists', 'n', 'high'), C('stl', 'STL', 'Steals', 'n', 'high'), C('blk', 'BLK', 'Blocks', 'n', 'high'),
    C('tov', 'TOV', 'Turnovers (lower is better)', 'n', 'low'), C('pf', 'PF', 'Personal fouls', 'n'),
    C('pm', '+/-', 'Plus-minus: points scored minus points allowed while on the court', 'signed', 'high')];
  var ADV = [C('gp', 'GP', 'Games played', 'int'), C('min', 'MIN', 'Minutes played', 'min'),
    C('per', 'PER', 'Player Efficiency Rating (league average 15)', 'd1', 'high'),
    C('ts', 'TS%', 'True shooting percentage: PTS ÷ (2 × (FGA + 0.44 × FTA))', 'pct', 'high'),
    C('efg', 'eFG%', 'Effective field goal percentage: (FGM + 0.5 × 3PM) ÷ FGA', 'pct', 'high'),
    C('tpar', '3PAr', 'Three-point attempt rate: 3PA ÷ FGA (style, not quality)', 'pct3'),
    C('ftr', 'FTr', 'Free throw rate: FTA ÷ FGA', 'pct3', 'high'),
    C('orebPct', 'OREB%', 'Offensive rebound percentage', 'd1', 'high'), C('drebPct', 'DREB%', 'Defensive rebound percentage', 'd1', 'high'),
    C('rebPct', 'REB%', 'Total rebound percentage', 'd1', 'high'), C('astPct', 'AST%', 'Assist percentage: share of teammate field goals assisted while on the court', 'd1', 'high'),
    C('stlPct', 'STL%', 'Steal percentage: opponent possessions ending in this player’s steal', 'd1', 'high'),
    C('blkPct', 'BLK%', 'Block percentage: opponent two-point attempts blocked', 'd1', 'high'),
    C('tovPct', 'TOV%', 'Turnover percentage: turnovers per 100 plays (lower is better)', 'd1', 'low'),
    C('usg', 'USG%', 'Usage percentage: share of team plays used while on the court (role, not quality)', 'd1'),
    C('astTo', 'AST/TO', 'Assists per turnover', 'd2', 'high'),
    C('offRtg', 'OFFRTG', 'Offensive rating: team points scored per 100 possessions while the player is on the court', 'd1', 'high'),
    C('defRtg', 'DEFRTG', 'Defensive rating: points allowed per 100 possessions while the player is on the court (lower is better)', 'd1', 'low'),
    C('ows', 'OWS', 'Offensive Win Shares', 'd1', 'high'), C('dws', 'DWS', 'Defensive Win Shares', 'd1', 'high'), C('ws', 'WS', 'Win Shares', 'd1', 'high'),
    C('ws48', 'WS/48', 'Win Shares per 48 minutes', 'd3', 'high'), C('obpm', 'OBPM', 'Offensive Box Plus/Minus', 'signed1', 'high'),
    C('dbpm', 'DBPM', 'Defensive Box Plus/Minus', 'signed1', 'high'), C('bpm', 'BPM', 'Box Plus/Minus', 'signed1', 'high'),
    C('vorp', 'VORP', 'Value Over Replacement Player', 'd1', 'high')];

  function dv(a, b) { return b > 0 && isFinite(a) ? a / b : null; }
  function fold(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function nameOf(p) { var I = deps().Ident; return p ? (I && I.fullName ? I.fullName(p) : [p.firstName, p.lastName].filter(Boolean).join(' ')) : 'Unknown player'; }
  function teamById(save, id) { return id ? (save.teams || []).filter(function (t) { return t.id === id; })[0] || null : null; }
  function teamInfo(save, id) {
    var t = teamById(save, id);
    return t ? { id: t.id, name: t.fullName, abbr: t.abbreviation, logo: t.logo || null, colors: t.colors || null } : null;
  }

  /* --- players ------------------------------------------------------------------ */

  function lastStintTeam(save, id) {
    var ss = (save.careerStats && save.careerStats.players && save.careerStats.players[id]) || [];
    var last = ss.slice().sort(function (a, b) { return a.seasonYear - b.seasonYear || String(a.firstDate).localeCompare(String(b.firstDate)); }).pop();
    return last ? last.teamId : null;
  }
  /** -> { player, status: active | free-agent | retired, hof, teamId (current), lastTeamId (current or most recent) } | null */
  function find(save, id) {
    if (!id) return null;
    var p = (save.players || []).filter(function (x) { return x.id === id; })[0];
    if (p) return { player: p, status: 'active', hof: false, teamId: p.teamId, lastTeamId: p.teamId };
    p = (save.freeAgents || []).filter(function (x) { return x.id === id; })[0];
    if (p) {
      var lc = deps().K && deps().K.latestContract ? deps().K.latestContract(save, id) : null;
      return { player: p, status: 'free-agent', hof: false, teamId: null, lastTeamId: lastStintTeam(save, id) || (lc && lc.teamId) || null };
    }
    p = (save.retiredPlayers || []).filter(function (x) { return x.id === id; })[0];
    if (p) {
      var row = deps().Retired ? deps().Retired.row(save, p) : null;
      return { player: p, status: 'retired', hof: !!(deps().HOF && deps().HOF.isMember(save, id)), teamId: null,
        lastTeamId: (row && row.lastTeamId) || lastStintTeam(save, id), row: row };
    }
    p = ((save.draft && save.draft.prospects) || []).filter(function (x) { return x.id === id; })[0];
    if (p) return { player: p, status: 'prospect', hof: false, teamId: null, lastTeamId: null, scouted: scoutedOf(save, p) };
    return null;
  }
  // A prospect's overall / potential as the user's scouts see them (never the true values)
  function scoutedOf(save, p) {
    var D = deps().Draft, v = D && D.view ? D.view(save, save.userTeamId, p) : p;
    return { overall: typeof v.overall === 'number' ? v.overall : null, potential: typeof v.potential === 'number' ? v.potential : null, fogged: !!save.teamOps };
  }
  function ageToday(save, p) {
    var S = deps().Season;
    return p.birthDate && S && S.ageOn ? S.ageOn(p.birthDate, save.calendar.currentDate) : (typeof p.age === 'number' ? p.age : null);
  }

  /**
   * Players to pick from. filters { q, teamId, position, status: all|active|free-agent|retired|hof|prospect, minAge, maxAge, exclude, limit }
   * (a prospect's overall is the user's scouts' read)
   * -> { rows: [{ id, name, status, hof, teamId, team, position, age, overall }], total }
   * teamId matches the current team, else the most recent one (free agents, retired players).
   */
  function search(save, f) {
    f = f || {};
    var needle = fold(f.q).trim(), out = [];
    function add(p, status) {
      if (!p || p.id === f.exclude) return;
      var hof = status === 'retired' && !!(deps().HOF && deps().HOF.isMember(save, p.id));
      if (f.status && f.status !== 'all' && !(f.status === status || (f.status === 'hof' && hof))) return;
      if (f.position && p.position !== f.position) return;
      var age = ageToday(save, p);
      if (f.minAge != null && !(age >= f.minAge)) return;
      if (f.maxAge != null && !(age <= f.maxAge)) return;
      var tid = status === 'active' ? p.teamId : status === 'prospect' ? null : lastStintTeam(save, p.id);
      if (f.teamId && tid !== f.teamId) return;
      var name = nameOf(p);
      if (needle && fold(name).indexOf(needle) === -1) return;
      var t = teamById(save, tid);
      var ovr = status === 'prospect' ? scoutedOf(save, p).overall : p.overall;
      out.push({ id: p.id, name: name, status: status, hof: hof, teamId: tid, team: t ? t.abbreviation : null, position: p.position, age: age, overall: ovr,
        starts: needle && fold(name).indexOf(needle) === 0 });
    }
    (save.players || []).forEach(function (p) { add(p, 'active'); });
    (save.freeAgents || []).forEach(function (p) { add(p, 'free-agent'); });
    (save.retiredPlayers || []).forEach(function (p) { add(p, 'retired'); });
    ((save.draft && save.draft.prospects) || []).forEach(function (p) { add(p, 'prospect'); });
    out.sort(function (a, b) { return (b.starts ? 1 : 0) - (a.starts ? 1 : 0) || (b.overall || 0) - (a.overall || 0) || a.name.localeCompare(b.name); });
    var total = out.length;
    return { rows: out.slice(0, f.limit || 50), total: total };
  }

  /* --- header ------------------------------------------------------------------ */

  function header(save, id) {
    var x = find(save, id);
    if (!x) return null;
    var p = x.player, R = deps().Roster, inj = null;
    if (x.status !== 'retired' && deps().Inj) {
      var st = deps().Inj.status(save, p);
      if (st) inj = { label: st.text + ' · ' + st.label, out: true, dayToDay: !!st.dayToDay, seasonEnding: !!st.seasonEnding };
    }
    var retAge = x.row && x.row.age != null ? x.row.age : null;
    return {
      id: p.id, name: nameOf(p), portrait: p.portrait || null, status: x.hof ? 'hof' : x.status, statusLabel: x.hof ? 'Hall of Fame' : STATUS_LABELS[x.status],
      retired: x.status === 'retired', hof: x.hof, freeAgent: x.status === 'free-agent',
      team: teamInfo(save, x.lastTeamId), teamIsCurrent: x.status === 'active',
      jersey: p.jerseyNumber != null ? p.jerseyNumber : null, position: p.position || null,
      positionName: p.position && R && R.POSITION_NAMES ? R.POSITION_NAMES[p.position] : null, secondary: null,
      age: ageToday(save, p), retiredAge: retAge,
      overall: x.scouted ? x.scouted.overall : typeof p.overall === 'number' ? p.overall : null,
      // a retired player's potential no longer means anything: the ratings are frozen at retirement
      potential: x.status === 'retired' ? null : x.scouted ? x.scouted.potential : (typeof p.potential === 'number' ? p.potential : null),
      prospect: x.status === 'prospect', draftYear: x.status === 'prospect' && p.prospect ? p.prospect.year : null,
      ratingsNote: x.status === 'retired' ? 'Ratings at retirement' + (x.row && x.row.retiredSeason != null ? ' (' + deps().Season.label(x.row.retiredSeason) + ')' : '')
        : x.scouted && x.scouted.fogged ? 'Overall and potential are your scouts’ read' : null,
      injury: inj
    };
  }

  /* --- biography ----------------------------------------------------------------- */

  function heightLabel(i) { if (i == null) return null; var f = Math.floor(i / 12); return f + '′ ' + (i - f * 12) + '″'; }
  function bioRow(id, label, value) { return { id: id, label: label, value: value == null || value === '' ? null : value }; }
  /** Recorded franchises in order of first appearance (careerStats stints), most recent last */
  function franchises(save, id) {
    var ss = ((save.careerStats && save.careerStats.players && save.careerStats.players[id]) || []).slice()
      .sort(function (a, b) { return a.seasonYear - b.seasonYear || String(a.firstDate).localeCompare(String(b.firstDate)); });
    var out = [];
    ss.forEach(function (s) { if (out.indexOf(s.teamId) === -1) out.push(s.teamId); });
    return out;
  }
  /** -> [{ id, label, value (string | null = "—") }] from the stored records; nothing generated */
  function biography(save, id) {
    var x = find(save, id);
    if (!x) return [];
    var p = x.player, S = deps().Season, N = deps().Nat, I = deps().Ident, R = deps().Roster, row = x.row;
    var dr = p.draft || null, tm = teamInfo(save, x.teamId);
    var teams = franchises(save, id), cur = x.teamId;
    var prev = teams.filter(function (t) { return t !== cur; }).map(function (t) { var i = teamInfo(save, t); return i ? i.name : null; }).filter(Boolean);
    var debut = p.debut ? S.formatDate(p.debut.date) + ' · ' + p.debut.teamName + ' vs. ' + p.debut.opponentName : null;
    var exp = row ? row.seasons : p.experience;
    var span = row && row.debutSeason != null ? S.label(row.debutSeason) + ' to ' + (row.finalSeason != null ? S.label(row.finalSeason) : '—') : null;
    if (!span && p.debut && p.debut.date) {
      // the season of the debut (seasons open in the fall): career stats only reach back to the league's first season
      span = S.label(S.seasonOfDate(p.debut.date)) + ' to ' + (x.status === 'active' ? 'present' : x.status === 'free-agent' && teams.length ? S.label(Math.max.apply(null, (save.careerStats.players[id] || []).map(function (s) { return s.seasonYear; }))) : '—');
    }
    if (!span && teams.length) {
      var ss = (save.careerStats.players[id] || []).map(function (s) { return s.seasonYear; });
      span = S.label(Math.min.apply(null, ss)) + ' to ' + (x.status === 'active' ? 'present' : S.label(Math.max.apply(null, ss)));
    }
    return [
      bioRow('name', 'Full name', nameOf(p)),
      bioRow('born', 'Date of birth', p.birthDate ? S.formatDate(p.birthDate) : null),
      bioRow('age', 'Age', ageToday(save, p) != null ? String(ageToday(save, p)) : null),
      bioRow('height', 'Height', heightLabel(p.heightIn)),
      bioRow('weight', 'Weight', p.weightLb ? p.weightLb + ' lb' : null),
      bioRow('position', 'Primary position', p.position ? (R && R.POSITION_NAMES ? R.POSITION_NAMES[p.position] + ' (' + p.position + ')' : p.position) : null),
      bioRow('position2', 'Secondary position', null),
      bioRow('birthplace', 'Birthplace', I && I.birthplaceLabel ? (I.birthplaceLabel(p) === '—' ? null : I.birthplaceLabel(p)) : null),
      bioRow('hometown', 'Hometown', null),
      bioRow('nationality', 'Nationality', p.nationality && N ? N.countryName(p.nationality) + (p.secondaryNationality ? ' (also ' + N.countryName(p.secondaryNationality) + ')' : '') : null),
      bioRow('college', 'College', p.college || null),
      bioRow('development', 'Development program', I && I.pathwayLabel ? (I.pathwayLabel(p) === '—' ? null : I.pathwayLabel(p)) : null),
      bioRow('draftYear', 'Draft year', dr ? String(dr.year) : null),
      bioRow('draftRound', 'Draft round', dr ? (dr.undrafted ? 'Undrafted' : String(dr.round)) : null),
      bioRow('draftPick', 'Draft selection', dr ? (dr.undrafted ? 'Undrafted' : 'Pick ' + dr.pick + (dr.overall ? ' (' + dr.overall + ' overall)' : '')) : null),
      bioRow('draftTeam', 'Drafted by', dr && !dr.undrafted ? dr.teamName || null : null),
      bioRow('debut', 'Professional debut', debut),
      bioRow('experience', 'Years of experience', exp == null ? null : exp === 0 ? 'Rookie' : exp + (exp === 1 ? ' season' : ' seasons')),
      bioRow('team', 'Current franchise', x.status === 'retired' ? 'Retired' : x.status === 'free-agent' ? 'Free agent' : tm ? tm.name : null),
      bioRow('previous', 'Previous franchises', prev.length ? prev.join(', ') : null),
      bioRow('retired', 'Retirement date', x.status === 'retired' && (p.retiredDate || (row && row.retiredDate)) ? S.formatDate(p.retiredDate || row.retiredDate) : null),
      bioRow('retiredAge', 'Retirement age', x.status === 'retired' && row && row.age != null ? String(row.age) : null),
      bioRow('span', 'Career span', span)
    ];
  }

  /* --- statistics --------------------------------------------------------------- */

  /** Seasons with recorded games (any competition), newest first */
  function seasons(save, id) {
    var ys = [];
    ((save.careerStats && save.careerStats.players && save.careerStats.players[id]) || []).forEach(function (s) { if (ys.indexOf(s.seasonYear) === -1) ys.push(s.seasonYear); });
    return ys.sort(function (a, b) { return b - a; });
  }

  // One season's league table, memoised by the bucket's game count (rows for the whole league are
  // built once and shared by both players and every mode switch)
  var tableMemo = {};
  function seasonRow(save, id, year, type, category, mode) {
    var LS = deps().LS, b = LS.bucket(save, year, type, false);
    if (!b) return null;
    var key = [save.id, year, type, category, mode].join('|'), n = Object.keys(b.c.games).length;
    var m = tableMemo[key];
    if (!m || m.n !== n || m.save !== save) {
      var byId = {};
      LS.table(save, { view: 'players', category: category, mode: mode, year: year, type: type }).rows.forEach(function (r) { byId[r.id] = r; });
      m = tableMemo[key] = { n: n, save: save, byId: byId };
    }
    return m.byId[id] || null;
  }

  // Map a career-stats line (totals) to the comparison's keys for one mode
  function fromTotals(t, mode, extra) {
    var v = { gp: t.g, gs: t.gs != null ? t.gs : null }, den = mode === 'perGame' ? t.g : mode === 'totals' ? 1 : mode === 'per36' ? t.mp / 36 : 0;
    var sc = function (x) { return den > 0 ? x / den : null; };
    v.min = mode === 'perGame' ? dv(t.mp, t.g) : t.mp;
    v.pts = sc(t.pts); v.fgm = sc(t.fg); v.fga = sc(t.fga); v.fgPct = dv(t.fg, t.fga);
    v.tpm = sc(t.tp); v.tpa = sc(t.tpa); v.tpPct = dv(t.tp, t.tpa);
    v.twoPm = sc(t.fg - t.tp); v.twoPa = sc(t.fga - t.tpa); v.twoPct = dv(t.fg - t.tp, t.fga - t.tpa);
    v.efg = dv(t.fg + 0.5 * t.tp, t.fga);
    v.ftm = sc(t.ft); v.fta = sc(t.fta); v.ftPct = dv(t.ft, t.fta);
    v.oreb = sc(t.orb); v.dreb = sc(t.drb); v.reb = sc(t.orb + t.drb);
    v.ast = sc(t.ast); v.stl = sc(t.stl); v.blk = sc(t.blk); v.tov = sc(t.tov); v.pf = sc(t.pf);
    v.pm = null;
    v.ts = dv(t.pts, 2 * (t.fga + 0.44 * t.fta)); v.tpar = dv(t.tpa, t.fga); v.ftr = dv(t.fta, t.fga);
    v.tovPct = dv(100 * t.tov, t.fga + 0.44 * t.fta + t.tov); v.astTo = dv(t.ast, t.tov);
    return Object.assign(v, extra || {});
  }

  // Box-score index: every kept game a player appeared in, by competition, oldest first (cached by game count)
  var boxMemo = { games: null, n: -1, data: null };
  var BOX_KEYS = ['fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf'];
  function boxIndex(save) {
    var games = (save.gameLog && save.gameLog.games) || {}, ids = Object.keys(games);
    if (boxMemo.games === games && boxMemo.n === ids.length) return boxMemo.data;
    var Log = deps().Log, LS = deps().LS, out = {};
    ids.map(function (id) { return games[id]; }).filter(function (r) { return r && r.box; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id < b.id ? -1 : 1); })
      .forEach(function (r) {
        var type = LS.PHASE_TYPE[r.phase] || r.phase;
        [0, 1].forEach(function (t) {
          Log.statLines(r, t).forEach(function (l) {
            if (!(l.mp > 0)) return;
            var g = { id: r.id, date: r.date, seasonYear: r.seasonYear, type: type, teamId: r.teams[t].id, oppId: r.teams[1 - t].id, started: !!l.started, mp: l.mp };
            BOX_KEYS.forEach(function (k) { g[k] = l[k] || 0; });
            g.pts = 2 * (g.fg - g.tp) + 3 * g.tp + g.ft;
            (out[l.playerId] || (out[l.playerId] = [])).push(g);
          });
        });
      });
    boxMemo = { games: games, n: ids.length, data: out };
    return out;
  }

  /**
   * One player's sample. f = { period: season|career|last5|last10|last20, season (year), comp: regular|playoffs|play-in|preseason }
   * -> { label, games, minutes, note, unavailable: [keys] | 'all', modes: { perGame, totals, per36, per100, advanced: {key: v} } }
   * games / minutes say what the sample contains; no games -> games 0 and every value null.
   */
  function stats(save, id, f) {
    f = Object.assign({ period: 'season', comp: 'regular' }, f || {});
    var S = deps().Season, CS = deps().CS, comp = f.comp, out = { label: '', games: 0, minutes: 0, note: null, modes: {} };
    var compLabel = (COMPS.filter(function (c) { return c.id === comp; })[0] || COMPS[0]).label;
    var empty = function () { MODES.forEach(function (m) { out.modes[m.id] = {}; }); return out; };
    if (f.period === 'season') {
      var Y = f.season != null ? f.season : save.calendar.seasonYear;
      out.label = S.label(Y) + ' · ' + compLabel;
      var tot = seasonRow(save, id, Y, comp, 'traditional', 'totals');
      if (!tot) return empty();
      ['perGame', 'totals', 'per36', 'per100'].forEach(function (m) { var r = seasonRow(save, id, Y, comp, 'traditional', m); out.modes[m] = r ? Object.assign({}, r.v) : {}; });
      var adv = seasonRow(save, id, Y, comp, 'advanced', 'perGame');
      var tv = tot.v;
      out.modes.advanced = Object.assign({}, adv ? adv.v : {}, { tpar: dv(tv.tpa, tv.fga), ftr: dv(tv.fta, tv.fga) });
      ['perGame', 'totals', 'per36', 'per100'].forEach(function (m) { out.modes[m].efg = out.modes.advanced.efg != null ? out.modes.advanced.efg : dv(tv.fgm + 0.5 * tv.tpm, tv.fga); });
      out.games = tv.gp; out.minutes = tv.min;
      if (out.modes.per100.pts == null && out.games) out.note = 'Per 100 possessions and on-court ratings need every game of the sample tracked on the court.';
      return out;
    }
    if (f.period === 'career') {
      out.label = 'Career · ' + compLabel;
      if (comp === 'play-in') { out.note = 'Play-In games are kept per season (career playoff totals include them).'; return empty(); }
      var stints = ((save.careerStats.players || {})[id] || []).filter(function (s) { return s.competition === comp && s.g > 0; });
      if (!stints.length) return empty();
      var L = CS.line(save.careerStats, stints), a = L.advanced, t = L.totals;
      var advExtra = { per: a.per, orebPct: a.orbPct, drebPct: a.drbPct, rebPct: a.trbPct, astPct: a.astPct, stlPct: a.stlPct, blkPct: a.blkPct, usg: a.usgPct,
        ows: a.ows, dws: a.dws, ws: a.ws, ws48: a.ws48, obpm: a.obpm, dbpm: a.dbpm, bpm: a.bpm, vorp: a.vorp, offRtg: null, defRtg: null };
      ['perGame', 'totals', 'per36'].forEach(function (m) { out.modes[m] = fromTotals(t, m); });
      out.modes.per100 = {};
      out.modes.advanced = fromTotals(t, 'perGame', advExtra);
      out.games = t.g; out.minutes = t.mp;
      out.note = 'Career covers games played in this league. Career per 100 possessions, +/- and on-court ratings aren’t kept (they’re tracked season by season).' + (comp === 'playoffs' ? ' Playoff totals include Play-In games.' : '');
      return out;
    }
    if (f.period === 'age') {
      var age = Number(f.age);
      out.label = 'Age ' + (isFinite(age) ? age : '—') + ' · ' + compLabel;
      if (comp === 'play-in') { out.note = 'Play-In games are kept per season; pick a single season to see them.'; return empty(); }
      var at = ((save.careerStats && save.careerStats.players && save.careerStats.players[id]) || []).filter(function (s) { return s.competition === comp && s.g > 0 && s.age === age; });
      if (!at.length) { out.note = 'No games at age ' + age + ' in this competition.'; return empty(); }
      var La = CS.line(save.careerStats, at), aa = La.advanced, ta = La.totals;
      var ys = []; at.forEach(function (s) { if (ys.indexOf(s.seasonYear) === -1) ys.push(s.seasonYear); });
      out.label = 'Age ' + age + ' (' + ys.sort().map(S.label).join(', ') + ') · ' + compLabel;
      ['perGame', 'totals', 'per36'].forEach(function (m) { out.modes[m] = fromTotals(ta, m); });
      out.modes.per100 = {};
      out.modes.advanced = fromTotals(ta, 'perGame', { per: aa.per, orebPct: aa.orbPct, drebPct: aa.drbPct, rebPct: aa.trbPct, astPct: aa.astPct, stlPct: aa.stlPct, blkPct: aa.blkPct, usg: aa.usgPct,
        ows: aa.ows, dws: aa.dws, ws: aa.ws, ws48: aa.ws48, obpm: aa.obpm, dbpm: aa.dbpm, bpm: aa.bpm, vorp: aa.vorp, offRtg: null, defRtg: null });
      out.games = ta.g; out.minutes = ta.mp;
      out.note = 'The season(s) the player was ' + age + ' on February 1, as career statistics count age. Per 100 possessions, +/- and on-court ratings are per season only (pick the season to see them).';
      return out;
    }
    if (f.period === 'range') {
      var from = f.from || null, to = f.to || null;
      out.label = (from ? S.formatDate(from) : 'Start') + ' to ' + (to ? S.formatDate(to) : 'today') + ' · ' + compLabel;
      if (from && to && from > to) { out.note = 'The start date is after the end date.'; return empty(); }
      var inR = (boxIndex(save)[id] || []).filter(function (g) { return g.type === comp && (!from || g.date >= from) && (!to || g.date <= to); });
      if (!inR.length) { out.note = 'No kept box scores in this range (box scores are kept for the current and previous season league-wide, and for good for your team’s games and the postseason).'; return empty(); }
      var TR = { g: inR.length, gs: 0, mp: 0, pts: 0 };
      BOX_KEYS.forEach(function (k) { TR[k] = 0; });
      inR.forEach(function (g) { TR.mp += g.mp; TR.pts += g.pts; if (g.started) TR.gs++; BOX_KEYS.forEach(function (k) { TR[k] += g[k]; }); });
      ['perGame', 'totals', 'per36'].forEach(function (m) { out.modes[m] = fromTotals(TR, m); });
      out.modes.per100 = {};
      out.modes.advanced = fromTotals(TR, 'perGame');
      out.games = TR.g; out.minutes = TR.mp; out.from = inR[0].date; out.to = inR[inR.length - 1].date;
      out.note = 'Kept box scores in the range only (current and previous season league-wide; your team’s games and the postseason for good). Team-context rates and per 100 possessions need a full season’s context.';
      return out;
    }
    var per = PERIODS.filter(function (p) { return p.id === f.period; })[0];
    if (per && per.n) {
      var list = (boxIndex(save)[id] || []).filter(function (g) { return g.type === comp; });
      var take = list.slice(-per.n);
      out.label = per.label + ' · ' + compLabel;
      if (!take.length) { out.note = 'No kept box scores in this competition (box scores are kept for the current and previous season).'; return empty(); }
      var T = { g: take.length, gs: 0, mp: 0, pts: 0 };
      BOX_KEYS.forEach(function (k) { T[k] = 0; });
      take.forEach(function (g) { T.mp += g.mp; T.pts += g.pts; if (g.started) T.gs++; BOX_KEYS.forEach(function (k) { T[k] += g[k]; }); });
      ['perGame', 'totals', 'per36'].forEach(function (m) { out.modes[m] = fromTotals(T, m); });
      out.modes.per100 = {};
      out.modes.advanced = fromTotals(T, 'perGame');
      out.games = T.g; out.minutes = T.mp;
      out.from = take[0].date; out.to = take[take.length - 1].date;
      out.note = (take.length < per.n ? 'Only ' + take.length + ' kept game' + (take.length === 1 ? '' : 's') + ' in this competition. ' : '') +
        'Team-context rates (PER, usage, rebound %, Win Shares, BPM) and per 100 possessions need a full season’s context.';
      return out;
    }
    return empty();
  }

  /** Ages with career games (age on Feb 1 of the season, as career stats count it), youngest first */
  function ages(save, id) {
    var out = [];
    ((save.careerStats && save.careerStats.players && save.careerStats.players[id]) || []).forEach(function (s) { if (s.g > 0 && typeof s.age === 'number' && out.indexOf(s.age) === -1) out.push(s.age); });
    return out.sort(function (a, b) { return a - b; });
  }

  /* --- ratings and tendencies ---------------------------------------------------- */

  /** -> { overall, potential, groups: [{ id, label, rows: [{ key, label, value }] }] } (attribute groups as the profile shows them, then Mental) */
  function ratings(save, id) {
    var x = find(save, id);
    if (!x) return null;
    var p = x.player, A = deps().Attr, M = deps().Mental;
    var groups = A.GROUPS.map(function (g) {
      return { id: g.id, label: g.label, rows: A.ATTRIBUTES.filter(function (a) { return a.group === g.id; }).map(function (a) {
        var v = p.attributes ? p.attributes[a.key] : null; return { key: a.key, label: a.label, value: typeof v === 'number' ? v : null };
      }) };
    });
    groups.push({ id: 'mental', label: 'Mental', rows: M.MENTAL.map(function (m) { var v = p.mental ? p.mental[m.key] : null; return { key: m.key, label: m.label, value: typeof v === 'number' ? v : null, title: m.summary }; }) });
    var h = header(save, id);
    return { overall: h.overall, potential: h.potential, note: h.ratingsNote, groups: groups };
  }
  /** -> { groups: [{ id, label, rows: [{ key, label, desc, value, text, ends }] }] }: frequency, never quality */
  function tendencies(save, id) {
    var x = find(save, id), TD = deps().Tend;
    if (!x) return null;
    var t = x.player.tendencies || {};
    return { groups: TD.GROUPS.map(function (g) {
      return { id: g.id, label: g.label, rows: TD.TENDENCIES.filter(function (k) { return k.group === g.id; }).map(function (k) {
        var v = typeof t[k.key] === 'number' ? t[k.key] : null;
        return { key: k.key, label: k.label, desc: k.desc, value: v, text: v == null ? null : TD.label(k.key, v), ends: k.ends || null };
      }) };
    }) };
  }

  /* --- analysis --------------------------------------------------------------------- */

  // Skill areas: averages of the player's own attributes
  var AREAS = [
    { id: 'inside', label: 'interior scoring', strong: 'Finishes inside', weak: 'Limited finisher inside', keys: ['dunk', 'layups', 'lowPost'] },
    { id: 'outside', label: 'outside shooting', strong: 'Shoots it from outside', weak: 'Shaky outside shooter', keys: ['threePoint', 'midRange', 'freeThrow'] },
    { id: 'playmaking', label: 'playmaking', strong: 'Creates for others', weak: 'Limited ball handler and passer', keys: ['ballHandling', 'pass'] },
    { id: 'perimeterD', label: 'perimeter defense', strong: 'Defends the perimeter', weak: 'Struggles defending the perimeter', keys: ['perimeterDefense', 'steal'] },
    { id: 'interiorD', label: 'interior defense', strong: 'Protects the paint', weak: 'Little rim protection', keys: ['interiorDefense', 'blocks'] },
    { id: 'rebounding', label: 'rebounding', strong: 'Rebounds well', weak: 'Weak rebounder', keys: ['offensiveRebounding', 'defensiveRebounding'] },
    { id: 'athleticism', label: 'athleticism', strong: 'Explosive athlete', weak: 'Below-average athlete', keys: ['speed', 'agility', 'vertical', 'strength'] }
  ];
  // How much each position relies on an area (1 core, 0.5 part of the job, 0 not expected): a weakness
  // is only claimed where the role needs the skill
  var ROLE = {
    PG: { inside: 0.5, outside: 1, playmaking: 1, perimeterD: 1, interiorD: 0, rebounding: 0, athleticism: 0.5 },
    SG: { inside: 0.5, outside: 1, playmaking: 0.5, perimeterD: 1, interiorD: 0, rebounding: 0, athleticism: 0.5 },
    SF: { inside: 0.5, outside: 1, playmaking: 0.5, perimeterD: 1, interiorD: 0.5, rebounding: 0.5, athleticism: 0.5 },
    PF: { inside: 1, outside: 0.5, playmaking: 0, perimeterD: 0.5, interiorD: 1, rebounding: 1, athleticism: 0.5 },
    C: { inside: 1, outside: 0, playmaking: 0, perimeterD: 0, interiorD: 1, rebounding: 1, athleticism: 0.5 }
  };
  function areaValues(p) {
    var out = {};
    AREAS.forEach(function (a) {
      var vs = a.keys.map(function (k) { return p.attributes ? p.attributes[k] : null; }).filter(function (v) { return typeof v === 'number'; });
      out[a.id] = vs.length === a.keys.length ? vs.reduce(function (s, v) { return s + v; }, 0) / vs.length : null;
    });
    return out;
  }
  var posMemo = { players: null, n: -1, data: null };
  function positionAverages(save) {
    var list = save.players || [];
    if (posMemo.players === list && posMemo.n === list.length) return posMemo.data;
    var sum = {}, cnt = {};
    list.forEach(function (p) {
      if (!p.teamId || !ROLE[p.position]) return;
      var a = areaValues(p);
      sum[p.position] = sum[p.position] || {}; cnt[p.position] = (cnt[p.position] || 0) + 1;
      AREAS.forEach(function (x) { if (a[x.id] != null) sum[p.position][x.id] = (sum[p.position][x.id] || 0) + a[x.id]; });
    });
    var out = {};
    Object.keys(sum).forEach(function (pos) { out[pos] = {}; AREAS.forEach(function (x) { out[pos][x.id] = sum[pos][x.id] / cnt[pos]; }); });
    posMemo = { players: list, n: list.length, data: out };
    return out;
  }

  // League percentile of a per-game stat among qualified players of a season (regular season)
  var STAT_STANDOUTS = [
    { key: 'pts', mode: 'perGame', label: 'scorer', unit: 'PPG' }, { key: 'reb', mode: 'perGame', label: 'rebounder', unit: 'RPG' },
    { key: 'ast', mode: 'perGame', label: 'passer', unit: 'APG' }, { key: 'stl', mode: 'perGame', label: 'ball thief', unit: 'SPG' },
    { key: 'blk', mode: 'perGame', label: 'shot blocker', unit: 'BPG' }
  ];
  var qualMemo = {};
  function qualified(save, year) {
    var LS = deps().LS, b = LS.bucket(save, year, 'regular', false);
    if (!b) return null;
    var key = save.id + '|' + year, n = Object.keys(b.c.games).length;
    if (qualMemo[key] && qualMemo[key].n === n && qualMemo[key].save === save) return qualMemo[key].rows;
    var rows = LS.table(save, { view: 'players', category: 'traditional', mode: 'perGame', year: year, type: 'regular' }).rows;
    var maxG = rows.reduce(function (m, r) { return Math.max(m, r.v.gp || 0); }, 0);
    var q = rows.filter(function (r) { return r.v.gp >= Math.max(5, 0.4 * maxG) && r.v.min >= 15; });
    qualMemo[key] = { n: n, save: save, rows: q };
    return q;
  }
  function percentile(rows, id, key) {
    var mine = rows.filter(function (r) { return r.id === id; })[0];
    if (!mine || mine.v[key] == null || rows.length < 20) return null;
    var below = rows.filter(function (r) { return r.v[key] != null && r.v[key] < mine.v[key]; }).length;
    var rank = rows.filter(function (r) { return r.v[key] != null && r.v[key] > mine.v[key]; }).length + 1;
    return { pct: below / rows.length, rank: rank, value: mine.v[key], of: rows.length };
  }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function statYear(save, id) {
    // the season the analysis reads: this season once he has qualified games, else his most recent one
    var ys = seasons(save, id);
    for (var i = 0; i < ys.length; i++) { var q = qualified(save, ys[i]); if (q && q.some(function (r) { return r.id === id; })) return ys[i]; }
    return null;
  }

  /**
   * -> { areas: {id: value}, positionAvg, strengths: [{ text, source: 'ratings'|'stats' }], weaknesses: [...], statSeason }
   * Different players get different counts; an area the position doesn't rely on is never a weakness.
   */
  function profile(save, id) {
    var x = find(save, id);
    if (!x) return null;
    var p = x.player, av = areaValues(p), pa = positionAverages(save)[p.position] || {}, role = ROLE[p.position] || {};
    var strengths = [], weaknesses = [];
    AREAS.forEach(function (a) {
      var v = av[a.id], base = pa[a.id];
      if (v == null || base == null) return;
      if (v >= 70 && v >= base + 6) strengths.push({ id: a.id, text: (v >= 85 ? 'Elite: ' : '') + a.strong + ' (' + Math.round(v) + ' vs ' + Math.round(base) + ' for a ' + p.position + ')', source: 'ratings', weight: v - base });
      else if ((role[a.id] || 0) >= 0.5 && v <= base - 6 && v < 65) weaknesses.push({ id: a.id, text: a.weak + ' (' + Math.round(v) + ' vs ' + Math.round(base) + ' for a ' + p.position + ')', source: 'ratings', weight: base - v });
    });
    var Y = statYear(save, id);
    if (Y != null) {
      var rows = qualified(save, Y);
      STAT_STANDOUTS.forEach(function (s) {
        var pr = percentile(rows, id, s.key);
        if (pr && pr.pct >= 0.9) strengths.push({ id: 'stat-' + s.key, text: 'Top-10% ' + s.label + ' (' + pr.value.toFixed(1) + ' ' + s.unit + ', ' + ordinal(pr.rank) + ' of ' + pr.of + ' qualified, ' + deps().Season.label(Y) + ')', source: 'stats', weight: 20 });
      });
      var me = seasonRow(save, id, Y, 'regular', 'advanced', 'perGame'), tr = seasonRow(save, id, Y, 'regular', 'traditional', 'perGame');
      if (me && tr && tr.v.fga >= 8) {
        var tsRows = rows.map(function (r) { var a2 = seasonRow(save, r.id, Y, 'regular', 'advanced', 'perGame'); return a2 && r.v.fga >= 8 ? { id: r.id, v: { ts: a2.v.ts } } : null; }).filter(Boolean);
        var tp = percentile(tsRows, id, 'ts');
        if (tp && tp.pct >= 0.85) strengths.push({ id: 'stat-ts', text: 'Efficient volume scorer (' + (tp.value * 100).toFixed(1) + ' TS% on ' + tr.v.fga.toFixed(1) + ' FGA, ' + ordinal(tp.rank) + ' of ' + tp.of + ')', source: 'stats', weight: 15 });
        else if (tp && tp.pct <= 0.15) weaknesses.push({ id: 'stat-ts', text: 'Inefficient shooting for ' + Pers().pronoun(p, 'possessive') + ' volume (' + (tp.value * 100).toFixed(1) + ' TS% on ' + tr.v.fga.toFixed(1) + ' FGA)', source: 'stats', weight: 15 });
      }
    }
    strengths.sort(function (a, b) { return b.weight - a.weight; });
    weaknesses.sort(function (a, b) { return b.weight - a.weight; });
    return { areas: av, positionAvg: pa, strengths: strengths.slice(0, 5), weaknesses: weaknesses.slice(0, 4), statSeason: Y };
  }

  // Style from tendencies: what each does more often (a difference, never an advantage)
  var STYLE = [
    { key: 'threePoint', more: 'looks for the three more often' }, { key: 'drive', more: 'attacks off the dribble more' },
    { key: 'postUp', more: 'posts up more' }, { key: 'iso', more: 'isolates more' }, { key: 'passFirst', more: 'is more pass-first' },
    { key: 'pnrHandler', more: 'runs more pick-and-roll' }, { key: 'transition', more: 'runs the floor more' },
    { key: 'onBallPressure', more: 'pressures the ball more' }, { key: 'gamble', more: 'gambles for steals more' },
    { key: 'helpBlock', more: 'helps at the rim more' }, { key: 'crashGlass', more: 'crashes the glass more' }
  ];

  /**
   * Written comparison. -> { summary (one sentence), advantages: { a: [area labels], b: [...] }, style: [text], notes: [text] }
   * Areas count when the gap is 5+ points; overall rating never decides it.
   */
  function observations(save, aId, bId) {
    var A = find(save, aId), B = find(save, bId);
    if (!A || !B) return null;
    var na = nameOf(A.player), nb = nameOf(B.player), va = areaValues(A.player), vb = areaValues(B.player);
    var advA = [], advB = [];
    AREAS.forEach(function (x) {
      if (va[x.id] == null || vb[x.id] == null) return;
      var d = va[x.id] - vb[x.id];
      if (d >= 5) advA.push({ label: x.label, gap: d }); else if (d <= -5) advB.push({ label: x.label, gap: -d });
    });
    advA.sort(function (a, b) { return b.gap - a.gap; }); advB.sort(function (a, b) { return b.gap - a.gap; });
    function list(xs) { xs = xs.slice(0, 3).map(function (x) { return x.label; }); return xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]; }
    var summary;
    if (advA.length && advB.length) summary = na + ' has the edge in ' + list(advA) + ', while ' + nb + ' is stronger in ' + list(advB) + '.';
    else if (advA.length) summary = na + ' rates higher in ' + list(advA) + '; elsewhere their skills are close.';
    else if (advB.length) summary = nb + ' rates higher in ' + list(advB) + '; elsewhere their skills are close.';
    else summary = 'Their skill profiles are close: no area separates them by 5 or more points.';
    var ta = A.player.tendencies || {}, tb = B.player.tendencies || {}, style = [];
    STYLE.forEach(function (s) {
      var a = ta[s.key], b = tb[s.key];
      if (typeof a !== 'number' || typeof b !== 'number' || Math.abs(a - b) < 15) return;
      style.push((a > b ? na : nb) + ' ' + s.more + ' (' + Math.max(a, b) + ' vs ' + Math.min(a, b) + ').');
    });
    var notes = [];
    if (A.status === 'retired' || B.status === 'retired') notes.push('Retired players are shown with their ratings at retirement, which may be below their peak.');
    var pa = A.player.position, pb = B.player.position;
    if (pa && pb && pa !== pb) notes.push('They play different positions (' + pa + ' and ' + pb + '), so some gaps reflect role rather than quality.');
    return { summary: summary, advantages: { a: advA.map(function (x) { return x.label; }), b: advB.map(function (x) { return x.label; }) }, style: style.slice(0, 4), notes: notes };
  }

  /* --- overview ------------------------------------------------------------------- */

  function contractInfo(save, id, x) {
    var K = deps().K, Y = save.calendar.seasonYear, S = deps().Season;
    if (x.status === 'retired') return { salary: null, expires: null, label: 'Retired' };
    var c = K && K.activeContract ? K.activeContract(save, id) : null;
    if (!c) return { salary: null, expires: null, label: x.status === 'free-agent' ? 'Free agent' : null };
    var yr = K.yearFor(c, Y) || c.years[0];
    var live = c.years.filter(function (y) { return y.optionStatus !== 'declined'; });
    var last = live[live.length - 1];
    return { salary: yr ? yr.salary : null, expires: last ? S.label(last.seasonYear) : null, label: null };
  }
  function accomplishments(save, id) {
    var R = deps().Retired;
    if (!R) return { counts: {}, majors: [] };
    var h = R.honors(save, id) || {}, counts = {};
    Object.keys(h).forEach(function (k) { counts[k] = (h[k] || []).length; });
    var majors = [];
    if (counts.CHAMP) majors.push(counts.CHAMP + '× Champion');
    R.MAJOR_ORDER.forEach(function (k) { if (counts[k]) majors.push(counts[k] + '× ' + R.MAJOR_SHORT[k]); });
    var OTHER = { ROY: 'Rookie of the Year', SMOY: 'Sixth Man of the Year', '6MOY': 'Sixth Man of the Year', '6WOY': 'Sixth Woman of the Year', '6POY': 'Sixth Player of the Year', MIP: 'Most Improved' };
    Object.keys(OTHER).forEach(function (k) { if (counts[k]) majors.push(counts[k] + '× ' + OTHER[k]); });
    return { counts: counts, majors: majors };
  }

  /**
   * Both players' summary rows. -> { rows: [{ id, label, title, fmt, better, a, b }], production: {...}, majors, strengths, observations }
   * Production: the latest season with games (regular season) and the career.
   */
  function overview(save, aId, bId) {
    var A = find(save, aId), B = find(save, bId);
    if (!A || !B) return null;
    function side(x, id) {
      var h = header(save, id), p = x.player, Y = seasons(save, id)[0];
      var seasonS = Y != null ? stats(save, id, { period: 'season', season: Y, comp: 'regular' }) : null;
      var career = stats(save, id, { period: 'career', comp: 'regular' });
      var ci = contractInfo(save, id, x);
      return { h: h, p: p, Y: Y, season: seasonS, career: career, contract: ci, acc: accomplishments(save, id), profile: profile(save, id) };
    }
    var a = side(A, aId), b = side(B, bId);
    function r(id, label, title, fmt, better, fa, fb) { return { id: id, label: label, title: title, fmt: fmt, better: better || null, a: fa, b: fb }; }
    function sv(s, mode, key) { return s && s.games ? s.modes[mode][key] : null; }
    var rows = [
      r('overall', 'Overall', 'Overall rating (a retired player’s at retirement)', 'rating', 'high', a.h.overall, b.h.overall),
      r('potential', 'Potential', 'Potential rating (none for retired players)', 'rating', 'high', a.h.potential, b.h.potential),
      r('age', 'Age', 'Age today', 'int', null, a.h.age, b.h.age),
      r('position', 'Position', 'Primary position', 'text', null, a.h.position, b.h.position),
      r('height', 'Height', 'Height', 'height', null, a.p.heightIn, b.p.heightIn),
      r('weight', 'Weight', 'Weight in pounds', 'lb', null, a.p.weightLb, b.p.weightLb),
      r('sPts', 'PPG', 'Points per game in the latest season with games (regular season)', 'n', 'high', sv(a.season, 'perGame', 'pts'), sv(b.season, 'perGame', 'pts')),
      r('sReb', 'RPG', 'Rebounds per game, latest season', 'n', 'high', sv(a.season, 'perGame', 'reb'), sv(b.season, 'perGame', 'reb')),
      r('sAst', 'APG', 'Assists per game, latest season', 'n', 'high', sv(a.season, 'perGame', 'ast'), sv(b.season, 'perGame', 'ast')),
      r('sTs', 'TS%', 'True shooting percentage, latest season', 'pct', 'high', sv(a.season, 'advanced', 'ts'), sv(b.season, 'advanced', 'ts')),
      r('sPer', 'PER', 'Player Efficiency Rating, latest season', 'd1', 'high', sv(a.season, 'advanced', 'per'), sv(b.season, 'advanced', 'per')),
      r('cG', 'Career GP', 'Career regular-season games recorded in this league', 'int', null, a.career.games || null, b.career.games || null),
      r('cPts', 'Career PPG', 'Career points per game (career totals ÷ games)', 'n', 'high', sv(a.career, 'perGame', 'pts'), sv(b.career, 'perGame', 'pts')),
      r('cReb', 'Career RPG', 'Career rebounds per game', 'n', 'high', sv(a.career, 'perGame', 'reb'), sv(b.career, 'perGame', 'reb')),
      r('cAst', 'Career APG', 'Career assists per game', 'n', 'high', sv(a.career, 'perGame', 'ast'), sv(b.career, 'perGame', 'ast')),
      r('cTs', 'Career TS%', 'Career true shooting percentage', 'pct', 'high', sv(a.career, 'advanced', 'ts'), sv(b.career, 'advanced', 'ts')),
      r('salary', 'Salary', 'This season’s salary (a description, not an advantage)', 'money', null, a.contract.salary, b.contract.salary),
      r('expires', 'Contract through', 'The last season of the current contract', 'text', null, a.contract.expires || a.contract.label, b.contract.expires || b.contract.label)
    ];
    return {
      rows: rows,
      seasons: { a: a.Y, b: b.Y },
      majors: { a: a.acc.majors, b: b.acc.majors },
      profiles: { a: a.profile, b: b.profile },
      observations: observations(save, aId, bId)
    };
  }

  /**
   * Which side a value favors. col.better 'high' | 'low'; anything else (volume, role, age, salary,
   * tendencies...) is a difference, not an advantage. -> 'a' | 'b' | 'tie' | null (not comparable)
   * Compare displayed (rounded) values so a tie on screen reads as a tie.
   */
  function edge(col, va, vb) {
    if (!col || !col.better || va == null || vb == null || isNaN(va) || isNaN(vb)) return null;
    if (va === vb) return 'tie';
    return (col.better === 'high') === (va > vb) ? 'a' : 'b';
  }

  return {
    ages: ages, STATUS_LABELS: STATUS_LABELS, PERIODS: PERIODS, COMPS: COMPS, MODES: MODES, TRAD: TRAD, ADV: ADV, AREAS: AREAS, ROLE: ROLE,
    find: find, search: search, header: header, biography: biography, seasons: seasons, stats: stats,
    ratings: ratings, tendencies: tendencies, profile: profile, observations: observations, overview: overview, edge: edge,
    accomplishments: accomplishments, boxIndex: boxIndex, seasonRow: seasonRow, nameOf: nameOf, teamInfo: teamInfo
  };
});
