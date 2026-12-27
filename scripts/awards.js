/* ==========================================================================
   HOOPS DYNASTY — season awards (races, final results and history). No DOM.

   Awards: MVP, DPOY, Sixth Man / Sixth Woman / Sixth Player of the Year (id
   SMOY; named for who is on the rosters: all men, all women or mixed; the code
   on a player's record is 6MOY, 6WOY or 6POY; a past season keeps its winner's
   stored name and code), MIP, ROY, COTY (races of the top 10)
   and Executive of the Year (EOTY: decided once, at the end of the regular
   season; no running race).

   Everything comes from recorded REGULAR-SEASON games only:
     · players: the Stats database (save.leagueStats, the 'regular' bucket:
       no preseason, Play-In or playoffs) through HDCareerStats.line (PER,
       TS%, Win Shares, BPM / DBPM, VORP) and the on-court defensive rating;
       Most Improved compares with last season's regular-season line in
       save.careerStats, put on this season's scale first (envShift: league
       per-game ratios for points / rebounds / assists, the league TS% change),
       so a league-wide change in environment (Simulation Tendencies, game
       length) is not read as players improving or declining. Ratings, potential, popularity and market size are
       never inputs for player awards.
     · coaches: the head coach's tenure (coach.career stints with dates) and
       the team's results in those games (HDSchedule), against the preseason
       expectation (expectedWins, a roster-strength projection taken before
       opening night: the only place overall ratings are used) and last season.
     · executives: team improvement and expectation, the VORP of players
       the team brought in (signings, trades, claims, offer sheets) minus those
       it traded away, wins per payroll dollar and the season's net income
       (HDFranchiseFinance). There is no draft yet, so no draft factor. CPU
       teams have no named general manager: their award goes to the
       franchise's front office (no name is invented).

   Scoring: every statistic is a z-score against the season's rotation pool
   (CONFIG.pool), weighted per award (CONFIG.weights), shrunk for small samples
   (games / (games + CONFIG.shrink)); ties break on Win Shares, games, then id.
   Scores are never stored or shown.

   Eligibility (CONFIG / save.awards.settings, NBA-style defaults for 82 games,
   scaled to the season's length): MVP / DPOY 65 games and 20 MPG, MIP 65 games
   and 15 MPG plus 25 games last season, 6MOY 50 games, 12 MPG and fewer starts
   than half his games, ROY 41 games and 10 MPG (first professional season:
   experience 0 and no earlier league games), COTY half the team's games.
   During the season eligibility is provisional: a player who can still reach
   the games requirement stays in.

   STORAGE  save.awards = { version, settings, seasons: { [Y]: Season } }
     Season = { seasonYear, expected: { teamId: { wins, winPct } } | null, expectedFrom,
                races: { [award]: { date, final, rows: [Row] } }, finalized, finalDate,
                winners: { [award]: Winner }, events: [Event] }
     Row (stored at the snapshot, so history never changes): { id, rank, move:
       number | 'new', teamId, ...display values }
     Season.selections (optional; seasons finalized from this version on):
       { ALL: [Team × 3], DEF: [Team × 2] }, Team = { team: 1.., code: 'ALL1'.., players: [Row] }
     Season.finalsMvp (optional): a Winner (award 'FMVP') with Finals per-game values
   ALL-LEAGUE / ALL-DEFENSIVE TEAMS (selectTeams, at finalize): three All-League
     teams from the final MVP ranking and two All-Defensive teams from the final
     DPOY scoring with a positional blend (CONFIG.positional: blocks, defensive
     rebounds, DWS and DBPM scored half against the league and half within the
     player's group: guards PG/SG, forwards SF/PF, centers C; steals, on-court and
     team defence stay league-wide), with those awards' eligibility rules (games
     and minutes). The DPOY race and winner use the league-wide score only: bigs
     win DPOY, while the best defensive guards still make All-Defensive teams.
     Positionless (the NBA's rule since 2023–24): the First Team is ranks 1–5,
     the Second 6–10, the Third 11–15.
     Codes ALL1–ALL3 and DEF1–DEF2 go on the players' records; one news story each.
   FINALS MVP (finalsMvp, the day the champion is decided; the rollover catches a
     season that skipped it): the champion's player with the highest total Game
     Score (Hollinger) over the Finals games, from the stored box scores (ties:
     points, then games); code FMVP on the record, news story.
   Snapshots are taken once a date's regular-season games are all final
   (HDGameSim.finish); movement compares with the previous snapshot. Final
   results are frozen when the last regular-season game ends.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? { CS: require('./career-stats.js'), LS: require('./league-stats.js'), Season: require('./season.js'), Schedule: require('./schedule.js'),
      Identity: require('./player-identity.js'), Coaches: require('./coaches.js'), News: require('./news.js'), Contracts: require('./contracts.js'),
      FF: require('./franchise-finance.js'), Log: require('./game-log.js'), Personnel: require('./personnel.js') }
      : { CS: root.HDCareerStats, LS: root.HDLeagueStats, Season: root.HDSeason, Schedule: root.HDSchedule, Identity: root.HDPlayerIdentity,
        Coaches: root.HDCoaches, News: root.HDNews, Contracts: root.HDContracts, FF: root.HDFranchiseFinance, Log: root.HDGameLog, Personnel: root.HDPersonnel };
  });
  if (node) module.exports = api;
  else root.HDAwards = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var RACES = ['MVP', 'DPOY', 'SMOY', 'MIP', 'ROY', 'COTY'];
  var ALL = RACES.concat(['EOTY']);
  var PLAYER_AWARDS = ['MVP', 'DPOY', 'SMOY', 'MIP', 'ROY'];
  var LABELS = {
    MVP: 'Most Valuable Player', DPOY: 'Defensive Player of the Year', SMOY: 'Sixth Man of the Year', MIP: 'Most Improved Player',
    ROY: 'Rookie of the Year', COTY: 'Coach of the Year', EOTY: 'Executive of the Year'
  };

  var CONFIG = {
    pool: { gamesShare: 0.3, mpg: 12 },          // who sets the league averages (z-scores)
    shrink: 6,                                    // small samples: individual score × g / (g + shrink)
    volumeFga: 12,                                // efficiency counts fully from this many shots a game
    preliminaryShare: 0.2,                        // "preliminary" until teams have played this share of the season
    weights: {
      MVP:  { pts: 0.20, reb: 0.08, ast: 0.10, stocks: 0.05, ts: 0.10, per: 0.10, ws: 0.17, bpm: 0.15, team: 0.25 },
      DPOY: { stl: 0.14, blk: 0.14, drb: 0.10, dws: 0.20, dbpm: 0.20, onDef: 0.12, teamDef: 0.10, mpg: 0.05 },
      SMOY: { pts: 0.22, reb: 0.07, ast: 0.07, stocks: 0.04, ts: 0.10, per: 0.08, ws: 0.15, bpm: 0.15, mpg: 0.04, bench: 0.05, team: 0.12 },
      ROY:  { pts: 0.20, reb: 0.08, ast: 0.08, stocks: 0.07, ts: 0.08, per: 0.10, ws: 0.15, bpm: 0.14, avail: 0.05, team: 0.08 },
      // Most Improved: changes in per-game production, per-36 scoring, efficiency and impact rates
      // (rates weigh most, so more minutes alone don't win it), a bigger role, and today's level
      MIP:  { dPts: 0.12, dReb: 0.05, dAst: 0.05, dPts36: 0.08, dTs: 0.10, dPer: 0.15, dBpm: 0.20, dWs48: 0.10, dRole: 0.05, level: 0.10 },
      // Coach: results, results against the expectation, against last season, steadiness
      COTY: { winPct: 0.4, vsExpected: 1.6, vsLastSeason: 0.5, consistency: 0.15 },
      EOTY: { winPct: 0.8, vsLastSeason: 1.0, vsExpected: 1.2, acquisitions: 0.3, value: 0.2, finances: 0.1 }
    },
    // Preseason expectation from roster strength (top-8 overall, weighted): win% = 0.5 + slope × (strength − league mean)
    expectation: { weights: [1, 1, 1, 1, 1, 0.8, 0.6, 0.5], slope: 0.03, min: 0.1, max: 0.9 },
    // All-Defensive selection: blocks, defensive rebounds, DWS and DBPM (box-score defence that comes with
    // playing near the rim) score as a blend of the league z-score and the z-score within the player's
    // position group, so the best defensive guards make the teams; the DPOY race itself stays league-wide
    positional: { share: 0.5, minGroup: 8, keys: ['blk', 'drb', 'dws', 'dbpm'], groups: { G: ['PG', 'SG'], F: ['SF', 'PF'], C: ['C'] } },
    acquisitionVorp: 6                             // EOTY: this much VORP added (replacement-adjusted) = 1.0
  };

  var DEFAULT_SETTINGS = {
    enabled: { MVP: true, DPOY: true, SMOY: true, MIP: true, ROY: true, COTY: true, EOTY: true },
    games: { MVP: 65, DPOY: 65, SMOY: 50, MIP: 65, ROY: 41 },        // on an 82-game season; scaled
    mpg: { MVP: 20, DPOY: 20, SMOY: 12, MIP: 15, ROY: 10 },
    mipPrevGames: 25,
    sixthStartShare: 0.5,                                             // starts must be below this share of games
    mipInaugural: false,                                              // MIP in the league's first season
    cotyShare: 0.5                                                    // a coach needs this share of the team's games
  };
  var SIXTH_SHARES = [0.5, 0.33, 0.25, 0.1];

  /* --- small helpers ------------------------------------------------------------------- */

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function dv(a, b) { return b > 0 && isFinite(a) ? a / b : null; }
  function r1(v) { return v == null || !isFinite(v) ? null : Math.round(v * 10) / 10; }
  function r3(v) { return v == null || !isFinite(v) ? null : Math.round(v * 1000) / 1000; }
  function anyPlayer(save, id) {
    var lists = [save.players, save.freeAgents, save.retiredPlayers];
    for (var i = 0; i < lists.length; i++) { var l = lists[i] || []; for (var j = 0; j < l.length; j++) if (l[j].id === id) return l[j]; }
    return null;
  }
  function nameOf(p) { var I = deps().Identity; return p ? (I && I.fullName ? I.fullName(p) : p.firstName + ' ' + p.lastName) : 'Unknown player'; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function coachList(save) {
    var it = save.coaches && save.coaches.items;
    if (!it) return [];
    return Array.isArray(it) ? it : Object.keys(it).map(function (k) { return it[k]; });
  }
  // Who the league's players are now: 'male' (every rostered player a man), 'female' (every one a
  // woman) or 'mixed'. From the actual rosters, not the generation setting, so a league that changes the
  // setting keeps the right name until its rosters change. An empty league reads the setting.
  function gender(save) {
    var m = 0, f = 0;
    (save.players || []).forEach(function (p) { if (!p.teamId) return; if (p.gender === 'F') f++; else m++; });
    if (!m && !f) { var P = deps().Personnel, sh = P ? P.share(save.league && save.league.rules, 'players') : 0; return sh >= 1 ? 'female' : sh > 0 ? 'mixed' : 'male'; }
    return f && m ? 'mixed' : f ? 'female' : 'male';
  }
  /** The Sixth award's name: Sixth Man (men's league), Sixth Woman (women's), Sixth Player (mixed). */
  function sixthLabel(save) {
    var g = gender(save);
    return g === 'female' ? 'Sixth Woman of the Year' : g === 'mixed' ? 'Sixth Player of the Year' : 'Sixth Man of the Year';
  }
  // A finished season's winner keeps the name the award had then (winner.label); the second argument is unused
  function label(save, award) { return award === 'SMOY' ? sixthLabel(save) : LABELS[award]; }
  function code(save, award) {
    if (award !== 'SMOY') return award;
    var g = gender(save);
    return g === 'female' ? '6WOY' : g === 'mixed' ? '6POY' : '6MOY';
  }
  function shortLabel(save, award) {
    if (award !== 'SMOY') return award;
    return code(save, award);
  }

  /* --- storage ---------------------------------------------------------------------------- */

  function settings(save) { return save.awards.settings; }
  function ensure(save) {
    if (!save.awards || typeof save.awards !== 'object') save.awards = { version: VERSION, settings: copy(DEFAULT_SETTINGS), seasons: {} };
    var a = save.awards;
    if (!a.settings || typeof a.settings !== 'object') a.settings = copy(DEFAULT_SETTINGS);
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
      if (a.settings[k] == null) a.settings[k] = copy(DEFAULT_SETTINGS[k]);
      else if (typeof DEFAULT_SETTINGS[k] === 'object') Object.keys(DEFAULT_SETTINGS[k]).forEach(function (j) { if (a.settings[k][j] == null) a.settings[k][j] = DEFAULT_SETTINGS[k][j]; });
    });
    if (!a.seasons || typeof a.seasons !== 'object') a.seasons = {};
    if (save.calendar) seasonRec(save, save.calendar.seasonYear);
    return a;
  }
  function seasonRec(save, Y) {
    var s = save.awards.seasons;
    if (!s[Y]) s[Y] = { seasonYear: Y, expected: null, expectedFrom: null, races: {}, finalized: false, finalDate: null, winners: {}, events: [] };
    return s[Y];
  }

  /* --- season context ------------------------------------------------------------------------ */

  function regularGames(save, Y) {
    var sch = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    return sch && sch.games ? sch.games.filter(function (g) { return g.phase === 'regular'; }) : [];
  }
  /** Games per team this season (from the schedule; the rules as a fallback). */
  function seasonLength(save, Y) {
    var per = {};
    regularGames(save, Y).forEach(function (g) { per[g.homeId] = (per[g.homeId] || 0) + 1; per[g.awayId] = (per[g.awayId] || 0) + 1; });
    var m = 0; Object.keys(per).forEach(function (k) { m = Math.max(m, per[k]); });
    return m || (save.league && save.league.rules && save.league.rules.seasonGames) || 82;
  }
  function required(save, Y, award) { var g = settings(save).games[award] || 0; return Math.ceil(g * seasonLength(save, Y) / 82); }
  function teamRecords(save, Y) {
    var out = {}, played = 0;
    (save.teams || []).forEach(function (t) { out[t.id] = { w: 0, l: 0, gp: 0 }; });
    regularGames(save, Y).forEach(function (g) {
      if (g.status !== 'final') return;
      var homeWon = g.homeScore > g.awayScore;
      [[g.homeId, homeWon], [g.awayId, !homeWon]].forEach(function (x) {
        var r = out[x[0]] || (out[x[0]] = { w: 0, l: 0, gp: 0 });
        if (x[1]) r.w++; else r.l++;
        r.gp++;
      });
      played++;
    });
    var L = seasonLength(save, Y), maxGp = 0;
    Object.keys(out).forEach(function (k) { var r = out[k]; r.winPct = r.gp ? r.w / r.gp : null; r.remaining = Math.max(0, L - r.gp); maxGp = Math.max(maxGp, r.gp); });
    return { teams: out, played: played, maxGp: maxGp, length: L };
  }

  // One player's regular-season line (all his teams) and the season's derived values
  function playerContext(save, Y) {
    var d = deps(), b = d.LS.bucket(save, Y, 'regular', false);
    if (!b) return null;
    var rec = teamRecords(save, Y), out = [];
    var teamDef = {};
    Object.keys(b.c.teams).forEach(function (k) {
      var parts = k.split('|'); if (+parts[0] !== Y || parts[1] !== 'regular') return;
      var ts = b.c.teams[k], poss = d.CS.possessions(ts.opp, ts.team);
      teamDef[parts[2]] = poss > 0 ? 100 * ts.opp.pts / poss : null;
    });
    Object.keys(b.c.players).forEach(function (pid) {
      var ss = b.c.players[pid].filter(function (s) { return s.seasonYear === Y && s.competition === 'regular' && s.g > 0; })
        .sort(function (x, y) { return String(x.firstDate).localeCompare(String(y.firstDate)); });
      if (!ss.length) return;
      var L = d.CS.line(b.c, ss), t = L.totals, a = L.advanced, pg = L.perGame;
      var last = ss[ss.length - 1], tr = rec.teams[last.teamId] || { winPct: null, gp: 0, remaining: 0 };
      var onPts = 0, onPoss = 0;
      ss.forEach(function (s) { var r = b.on[pid + '|' + s.teamId]; if (r) { onPoss += r[3]; onPts += r[4 + d.LS.ON_COUNT.length + d.LS.ON_COUNT.indexOf('pts')]; } });
      // the team's win% over his stints, weighted by his games there
      var wSum = 0, wG = 0;
      ss.forEach(function (s) { var r = rec.teams[s.teamId]; if (r && r.winPct != null) { wSum += r.winPct * s.g; wG += s.g; } });
      out.push({
        id: pid, teamId: last.teamId, teamIds: ss.map(function (s) { return s.teamId; }), age: ss[0].age, pos: last.position,
        g: t.g, gs: t.gs, mp: t.mp, mpg: dv(t.mp, t.g),
        pts: pg.pts, reb: pg.trb, ast: pg.ast, stl: pg.stl, blk: pg.blk, drb: pg.drb, stocks: (pg.stl || 0) + (pg.blk || 0), fga: pg.fga,
        pts36: L.per36.pts, ts: a.ts, per: a.per, ws: a.ws, ws48: a.ws48, dws: a.dws, bpm: a.bpm, dbpm: a.dbpm, vorp: a.vorp,
        onDef: onPoss >= 200 ? 100 * onPts / onPoss : null,
        teamWinPct: wG ? wSum / wG : null, teamGp: tr.gp, teamRemaining: tr.remaining, teamDef: teamDef[last.teamId]
      });
    });
    return { rows: out, records: rec, bucket: b };
  }

  // League means and spreads over the rotation pool (z-scores)
  var METRICS = ['pts', 'reb', 'ast', 'stl', 'blk', 'drb', 'stocks', 'ts', 'per', 'ws', 'ws48', 'dws', 'bpm', 'dbpm', 'vorp', 'mpg', 'onDef', 'teamWinPct', 'teamDef', 'pts36'];
  function poolStats(ctx) {
    var maxGp = ctx.records.maxGp, pool = ctx.rows.filter(function (r) { return r.g >= Math.max(1, CONFIG.pool.gamesShare * maxGp) && r.mpg >= CONFIG.pool.mpg; });
    if (pool.length < 20) pool = ctx.rows.filter(function (r) { return r.mpg >= CONFIG.pool.mpg / 2; });
    var st = moments(pool, METRICS);
    // the same moments within each position group (guards, forwards, centers): the All-Defensive blend
    var P = CONFIG.positional;
    st.group = {};
    Object.keys(P.groups).forEach(function (g) {
      var sub = pool.filter(function (r) { return P.groups[g].indexOf(r.pos) !== -1; });
      st.group[g] = sub.length >= P.minGroup ? moments(sub, P.keys) : null;
    });
    return st;
  }
  function moments(pool, keys) {
    var st = {};
    keys.forEach(function (k) {
      var v = pool.map(function (r) { return r[k]; }).filter(function (x) { return x != null && isFinite(x); });
      var mean = v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : 0;
      var sd = v.length > 1 ? Math.sqrt(v.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / (v.length - 1)) : 1;
      st[k] = { mean: mean, sd: sd > 1e-9 ? sd : 1 };
    });
    return st;
  }
  function groupOf(pos) {
    var G = CONFIG.positional.groups;
    for (var g in G) if (G[g].indexOf(pos) !== -1) return g;
    return null;
  }
  // All-Defensive: a position-shaped statistic scores partly against the league and partly against the player's position group
  function zPos(st, z, r) {
    var P = CONFIG.positional, g = groupOf(r.pos), gs = g && st.group && st.group[g];
    return function (k, v) {
      var zl = z(k, v);
      if (!gs || !gs[k] || v == null || !isFinite(v)) return zl;
      return (1 - P.share) * zl + P.share * (v - gs[k].mean) / gs[k].sd;
    };
  }
  function zf(st) { return function (k, v) { return v == null || !isFinite(v) ? 0 : (v - st[k].mean) / st[k].sd; }; }
  function sdOf(st, k) { return st[k].sd; }

  /* --- eligibility ------------------------------------------------------------------------- */

  /** First professional season: no earlier league games and no experience before this season. */
  function isRookie(save, pid, Y) {
    var p = anyPlayer(save, pid);
    if (!p || p.experience !== 0) return false;
    var c = save.careerStats && save.careerStats.players && save.careerStats.players[pid];
    return !(c || []).some(function (s) { return s.seasonYear < Y && s.competition !== 'preseason' && s.g > 0; });
  }
  function prevLine(save, pid, Y) {
    var CS = deps().CS, c = save.careerStats;
    var ss = c && c.players && (c.players[pid] || []).filter(function (s) { return s.seasonYear === Y - 1 && s.competition === 'regular' && s.g > 0; });
    if (!ss || !ss.length) return null;
    var L = CS.line(c, ss), t = L.totals, a = L.advanced, pg = L.perGame;
    return { g: t.g, gs: t.gs, mpg: dv(t.mp, t.g), pts: pg.pts, reb: pg.trb, ast: pg.ast, pts36: L.per36.pts, ts: a.ts, per: a.per, bpm: a.bpm, ws48: a.ws48 };
  }
  /* Most Improved across a change in the league's environment (Simulation Tendencies, game length): last
     season's raw per-game numbers are put on this season's scale before the changes are measured, from the
     league's own totals (careerStats.leagues): points, rebounds and assists by the ratio of the league's
     per-game averages, TS% by the change in league TS%. PER, BPM and WS/48 are already league-relative.
     A steady league gives factors ≈ 1; a league that speeds up no longer makes every scorer look improved.
     Scoring only: the displayed changes stay the real numbers. */
  function envShift(save, Y) {
    var none = { pts: 1, reb: 1, ast: 1, ts: 0 };
    var b = deps().LS.bucket(save, Y, 'regular', false), C = save.careerStats && save.careerStats.leagues;
    var now = (b && b.c && b.c.leagues && b.c.leagues[Y + '|regular']) || (C && C[Y + '|regular']), was = C && C[(Y - 1) + '|regular'];
    if (!now || !was || !(now.g >= 10) || !(was.g >= 10)) return none;
    function pg(L, k) { var t = L.totals; return (k === 'reb' ? t.orb + t.drb : t[k]) / L.g; }
    function ts(L) { var t = L.totals, d = 2 * (t.fga + 0.44 * t.fta); return d > 0 ? t.pts / d : null; }
    function k(key) { var a = pg(now, key), c = pg(was, key); return a > 0 && c > 0 ? clamp(a / c, 0.5, 2) : 1; }
    var t1 = ts(now), t0 = ts(was);
    return { pts: k('pts'), reb: k('reb'), ast: k('ast'), ts: t1 != null && t0 != null ? t1 - t0 : 0 };
  }

  /** Most Improved: off in the league's first season (unless the setting allows it and there are stats to compare). */
  function mipStatus(save, Y) {
    if (!settings(save).enabled.MIP) return { on: false, reason: 'disabled' };
    var hasPrev = !!(save.careerStats && save.careerStats.leagues && save.careerStats.leagues[(Y - 1) + '|regular']);
    if (!hasPrev) return { on: false, reason: settings(save).mipInaugural ? 'no-history' : 'inaugural' };
    return { on: true };
  }

  // Can this player be in the race? final: the season's requirements; otherwise: can still meet them
  function rules(save, Y, award) {
    var S = settings(save);
    return { need: required(save, Y, award), mpg: S.mpg[award] || 0, share: S.sixthStartShare != null ? S.sixthStartShare : 0.5 };
  }
  function eligible(award, r, final, q) {
    if (!(r.mpg >= q.mpg)) return false;
    if (final) { if (r.g < q.need) return false; }
    else {
      if (r.g + r.teamRemaining < q.need) return false;                 // can no longer get there
      if (r.teamGp >= 4 && r.g < 0.5 * r.teamGp) return false;          // missing too much so far
    }
    if (award === 'SMOY' && !(r.gs < q.share * r.g)) return false;      // more games off the bench than starts (default)
    return true;
  }

  /* --- player award scores ------------------------------------------------------------------ */

  var none0 = { pts: 1, reb: 1, ast: 1, ts: 0 };
  function playerScore(award, r, z, ctx, positional) {
    var W = CONFIG.weights[award], vol = clamp((r.fga || 0) / CONFIG.volumeFga, 0, 1), shrink = r.g / (r.g + CONFIG.shrink);
    var avail = r.teamGp ? clamp(r.g / r.teamGp, 0, 1) : 1, s = 0;
    if (award === 'MVP') {
      s = W.pts * z('pts', r.pts) + W.reb * z('reb', r.reb) + W.ast * z('ast', r.ast) + W.stocks * z('stocks', r.stocks) + W.ts * z('ts', r.ts) * vol +
        W.per * z('per', r.per) + W.ws * z('ws', r.ws) + W.bpm * z('bpm', r.bpm);
      return s * shrink * (0.7 + 0.3 * avail) + W.team * z('teamWinPct', r.teamWinPct);
    }
    if (award === 'DPOY') {
      var zd = positional ? zPos(ctx.st, z, r) : z;
      s = W.stl * z('stl', r.stl) + W.blk * zd('blk', r.blk) + W.drb * zd('drb', r.drb) + W.dws * zd('dws', r.dws) + W.dbpm * zd('dbpm', r.dbpm) +
        W.onDef * -z('onDef', r.onDef) + W.mpg * z('mpg', r.mpg);
      return s * shrink * (0.7 + 0.3 * avail) + W.teamDef * -z('teamDef', r.teamDef);
    }
    if (award === 'SMOY') {
      s = W.pts * z('pts', r.pts) + W.reb * z('reb', r.reb) + W.ast * z('ast', r.ast) + W.stocks * z('stocks', r.stocks) + W.ts * z('ts', r.ts) * vol +
        W.per * z('per', r.per) + W.ws * z('ws', r.ws) + W.bpm * z('bpm', r.bpm) + W.mpg * z('mpg', r.mpg) + W.bench * (r.g ? (r.g - r.gs) / r.g : 0);
      return s * shrink + W.team * z('teamWinPct', r.teamWinPct);
    }
    if (award === 'ROY') {
      s = W.pts * z('pts', r.pts) + W.reb * z('reb', r.reb) + W.ast * z('ast', r.ast) + W.stocks * z('stocks', r.stocks) + W.ts * z('ts', r.ts) * vol +
        W.per * z('per', r.per) + W.ws * z('ws', r.ws) + W.bpm * z('bpm', r.bpm) + W.avail * avail;
      return s * shrink + W.team * z('teamWinPct', r.teamWinPct);
    }
    if (award === 'MIP') {
      var q0 = r.prev, e = ctx.env || none0, st = ctx.st, dz = function (k, cur, old) { return cur == null || old == null ? 0 : (cur - old) / sdOf(st, k); };
      var p = { g: q0.g, gs: q0.gs, pts: q0.pts * e.pts, reb: q0.reb * e.reb, ast: q0.ast * e.ast, pts36: q0.pts36 * e.pts, ts: q0.ts == null ? null : q0.ts + e.ts, per: q0.per, bpm: q0.bpm, ws48: q0.ws48 };
      var role = (r.g ? r.gs / r.g : 0) - (p.g ? p.gs / p.g : 0);
      s = W.dPts * dz('pts', r.pts, p.pts) + W.dReb * dz('reb', r.reb, p.reb) + W.dAst * dz('ast', r.ast, p.ast) + W.dPts36 * dz('pts36', r.pts36, p.pts36) +
        W.dTs * dz('ts', r.ts, p.ts) * vol + W.dPer * dz('per', r.per, p.per) + W.dBpm * dz('bpm', r.bpm, p.bpm) + W.dWs48 * dz('ws48', r.ws48, p.ws48) +
        W.dRole * clamp(role, -1, 1) + W.level * z('bpm', r.bpm);
      return s * shrink;
    }
    return 0;
  }

  // Ranked candidates (full list, best first) for a player award
  function rankPlayers(save, Y, award, final, ctx, positional) {
    ctx = ctx || playerContext(save, Y);
    if (!ctx) return [];
    var st = ctx.st || (ctx.st = poolStats(ctx)), z = zf(st), q = rules(save, Y, award);
    if (award === 'MIP' && !ctx.env) ctx.env = envShift(save, Y);
    var prevNeed = award === 'MIP' ? Math.ceil((settings(save).mipPrevGames || 0) * seasonLength(save, Y - 1) / 82) : 0;
    var list = ctx.rows.filter(function (r) {
      if (!eligible(award, r, final, q)) return false;
      if (r.rookie === undefined) r.rookie = isRookie(save, r.id, Y);
      if (award === 'ROY') return r.rookie;
      if (award === 'MIP') {
        if (r.rookie) return false;
        var p = r.prev !== undefined ? r.prev : (r.prev = prevLine(save, r.id, Y));
        return !!p && p.g >= prevNeed && p.mpg >= 8;
      }
      return true;
    });
    list.forEach(function (r) { r._s = playerScore(award, r, z, ctx, !!positional); });
    list.sort(function (a, b) { return b._s - a._s || (b.ws || 0) - (a.ws || 0) || b.g - a.g || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    return list;
  }

  function playerRow(save, Y, award, r, rank, ctx) {
    var p = anyPlayer(save, r.id), tr = ctx.records.teams[r.teamId] || {};
    var row = { id: r.id, rank: rank, kind: 'player', name: nameOf(p), gender: p ? p.gender || null : null, pos: r.pos, age: r.age, teamId: r.teamId,
      teams: r.teamIds.length > 1 ? r.teamIds.length : 1, record: tr.gp != null ? tr.w + '–' + tr.l : null, ovr: p ? p.overall : null,
      gp: r.g, gs: r.gs, mpg: r1(r.mpg) };
    var v = {};
    var put = function (keys) { keys.forEach(function (k) { v[k] = k === 'ts' ? r3(r[k]) : r1(r[k]); }); };
    if (award === 'MVP') put(['pts', 'reb', 'ast', 'stl', 'blk', 'ts', 'per', 'ws', 'bpm', 'vorp']);
    else if (award === 'DPOY') put(['stl', 'blk', 'drb', 'dws', 'dbpm', 'onDef', 'teamDef']);
    else if (award === 'SMOY') { put(['pts', 'reb', 'ast', 'ts', 'per', 'ws', 'bpm']); v.bench = r.g - r.gs; }
    else if (award === 'ROY') put(['pts', 'reb', 'ast', 'stl', 'blk', 'ts', 'per', 'ws', 'bpm']);
    else if (award === 'MIP') {
      put(['pts', 'reb', 'ast', 'ts', 'per', 'bpm']);
      var q = r.prev;
      v.dPts = r1(r.pts - q.pts); v.dReb = r1(r.reb - q.reb); v.dAst = r1(r.ast - q.ast); v.dTs = r.ts != null && q.ts != null ? r3(r.ts - q.ts) : null;
      v.dPer = r.per != null && q.per != null ? r1(r.per - q.per) : null; v.dBpm = r.bpm != null && q.bpm != null ? r1(r.bpm - q.bpm) : null;
      v.dMpg = r1(r.mpg - q.mpg);
    }
    row.v = v;
    return row;
  }

  /* --- expectations (coach and executive awards) ------------------------------------------------ */

  function strength(save, teamId) {
    var W = CONFIG.expectation.weights;
    var o = (save.players || []).filter(function (p) { return p.teamId === teamId; }).map(function (p) { return p.overall || 0; }).sort(function (a, b) { return b - a; });
    var s = 0, w = 0;
    W.forEach(function (x, i) { if (o[i] != null) { s += o[i] * x; w += x; } });
    return w ? s / w : null;
  }
  /** Expected win% for every team from today's rosters. -> { teamId: { winPct, wins } } */
  function projection(save, Y) {
    var E = CONFIG.expectation, L = seasonLength(save, Y), st = {}, vals = [];
    (save.teams || []).forEach(function (t) { var s = strength(save, t.id); if (s != null) { st[t.id] = s; vals.push(s); } });
    var mean = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : 0, out = {};
    Object.keys(st).forEach(function (id) { var wp = clamp(0.5 + E.slope * (st[id] - mean), E.min, E.max); out[id] = { winPct: Math.round(wp * 1000) / 1000, wins: Math.round(wp * L) }; });
    return out;
  }

  // Head-coach tenures this season with their regular-season results
  function coachTenures(save, Y) {
    var games = regularGames(save, Y).filter(function (g) { return g.status === 'final'; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    var C = deps().Season, out = [];
    coachList(save).forEach(function (c) {
      (c.career || []).forEach(function (st) {
        if (!/Head Coach/.test(st.role || '')) return;
        var mine = games.filter(function (g) {
          if (g.homeId !== st.teamId && g.awayId !== st.teamId) return false;
          if (st.from && C.compareDates(g.date, st.from) < 0) return false;
          if (st.to && C.compareDates(g.date, st.to) >= 0) return false;
          return true;
        });
        if (!mine.length) return;
        var res = mine.map(function (g) { return g.homeId === st.teamId ? g.homeScore > g.awayScore : g.awayScore > g.homeScore; });
        var prev = out.filter(function (x) { return x.coachId === c.id && x.teamId === st.teamId; })[0];
        if (prev) { prev.results = prev.results.concat(res); return; }
        out.push({ coachId: c.id, teamId: st.teamId, interim: /Interim/.test(st.role), results: res });
      });
    });
    return out;
  }
  // memo: { proj, prev } for one ranking pass
  function memoFor(save, Y) { return { proj: projection(save, Y), prev: regularGames(save, Y - 1).length ? teamRecords(save, Y - 1) : null }; }
  function prevRecord(memo, teamId) {
    var r = memo.prev && memo.prev.teams[teamId];
    return r && r.gp ? { w: r.w, l: r.l, winPct: r.winPct } : null;
  }
  function expectedFor(memo, teamId, sr) {
    var cur = memo.proj[teamId], pre = sr && sr.expected && sr.expected[teamId];
    if (pre && cur) return { winPct: (pre.winPct + cur.winPct) / 2, preseason: pre };        // roster changes during the season count half
    return { winPct: cur ? cur.winPct : 0.5, preseason: pre || null };
  }
  function consistency(results) {
    if (results.length < 20) return 0.5;
    var blocks = [];
    for (var i = 0; i + 10 <= results.length; i += 10) blocks.push(results.slice(i, i + 10).filter(Boolean).length / 10);
    var m = blocks.reduce(function (a, b) { return a + b; }, 0) / blocks.length;
    var sd = Math.sqrt(blocks.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / blocks.length);
    return clamp(1 - 2 * sd, 0, 1);
  }
  function rankCoaches(save, Y, final) {
    var sr = seasonRec(save, Y), rec = teamRecords(save, Y), W = CONFIG.weights.COTY, L = rec.length, memo = memoFor(save, Y);
    var list = coachTenures(save, Y).filter(function (t) {
      var tg = rec.teams[t.teamId] ? rec.teams[t.teamId].gp : 0, share = settings(save).cotyShare || 0.5;
      return t.results.length >= Math.max(1, share * (final ? L : tg));
    }).map(function (t) {
      var w = t.results.filter(Boolean).length, g = t.results.length, wp = w / g, sh = g / (g + 10);
      var ex = expectedFor(memo, t.teamId, sr), pv = prevRecord(memo, t.teamId);
      var adj = 0.5 + (wp - 0.5) * sh;                                         // small samples pull toward .500
      var score = W.winPct * (adj - 0.5) + W.vsExpected * (adj - ex.winPct) + (pv ? W.vsLastSeason * (adj - pv.winPct) : 0) + W.consistency * (consistency(t.results) - 0.5);
      return { t: t, w: w, l: g - w, wp: wp, ex: ex, prev: pv, _s: score };
    });
    list.sort(function (a, b) { return b._s - a._s || b.wp - a.wp || (a.t.coachId < b.t.coachId ? -1 : 1); });
    return list.map(function (x, i) {
      var c = coachList(save).filter(function (k) { return k.id === x.t.coachId; })[0], Co = deps().Coaches;
      var teamRec = rec.teams[x.t.teamId] || { w: 0, l: 0 };
      return { id: x.t.coachId, rank: i + 1, kind: 'coach', name: c ? (Co && Co.fullName ? Co.fullName(c) : c.firstName + ' ' + c.lastName) : 'Unknown coach',
        gender: c ? c.gender || null : null, interim: x.t.interim, teamId: x.t.teamId, record: x.w + '–' + x.l, teamRecord: teamRec.w + '–' + teamRec.l,
        v: { winPct: r3(x.wp), expWins: x.ex.preseason ? x.ex.preseason.wins : null, projWins: Math.round(x.wp * L),
          prevRecord: x.prev ? x.prev.w + '–' + x.prev.l : null, vsExp: x.ex.preseason ? Math.round(x.wp * L) - x.ex.preseason.wins : null } };
    });
  }

  /* --- snapshots ----------------------------------------------------------------------------- */

  function raceRows(save, Y, award, final, ctx) {
    if (award === 'COTY') return rankCoaches(save, Y, final).slice(0, 10);
    if (award === 'MIP' && !mipStatus(save, Y).on) return [];
    if (!ctx || !ctx.rows) return [];
    return rankPlayers(save, Y, award, final, ctx).slice(0, 10).map(function (r, i) { return playerRow(save, Y, award, r, i + 1, ctx); });
  }
  // The eligibility rules in force for a snapshot (history shows them, not today's settings)
  function reqFor(save, Y, k) {
    var S = settings(save);
    if (k === 'COTY') return { share: S.cotyShare };
    if (k === 'EOTY') return null;
    var o = { games: required(save, Y, k), mpg: S.mpg[k] || 0 };
    if (k === 'SMOY') o.share = S.sixthStartShare;
    if (k === 'MIP') o.prevGames = Math.ceil((S.mipPrevGames || 0) * seasonLength(save, Y - 1) / 82);
    return o;
  }
  function withMovement(rows, previous) {
    var before = {};
    (previous || []).forEach(function (r) { before[r.id] = r.rank; });
    rows.forEach(function (r) { r.move = before[r.id] == null ? (previous ? 'new' : null) : before[r.id] - r.rank; });
    return rows;
  }

  /** Preseason expectation: taken (and refreshed) until the season's first regular-season game. */
  function snapshotExpectation(save, Y) {
    ensure(save);
    Y = Y || save.calendar.seasonYear;
    var sr = seasonRec(save, Y), rec = teamRecords(save, Y);
    if (rec.played > 0 || !(save.teams || []).length) return false;
    sr.expected = projection(save, Y);
    sr.expectedFrom = save.calendar.currentDate;
    return true;
  }

  /**
   * After a date's regular-season games are all final (HDGameSim.finish): new rankings for
   * every enabled race, movement against the previous snapshot. Once per date; never after
   * the season's results are final. -> true when a snapshot was taken
   */
  function update(save, date) {
    ensure(save);
    var Y = save.calendar.seasonYear, sr = seasonRec(save, Y);
    if (sr.finalized) return false;
    var today = regularGames(save, Y).filter(function (g) { return g.date === date; });
    if (!today.length || !today.every(function (g) { return g.status === 'final' || g.status === 'canceled'; })) return false;
    if (RACES.some(function (k) { return sr.races[k] && sr.races[k].date === date; })) return false;
    var ctx = playerContext(save, Y), S = settings(save), tr = teamRecords(save, Y);
    var NE = typeof module === 'object' && module.exports ? require('./news-events.js') : (typeof self !== 'undefined' ? self.HDNewsEvents : null);
    // no race stories while the rankings are preliminary, nor on the final day (the result itself is announced)
    var settled = tr.maxGp >= CONFIG.preliminaryShare * tr.length && regularGames(save, Y).some(function (g) { return g.status !== 'final' && g.status !== 'canceled'; });
    RACES.forEach(function (k) {
      if (!S.enabled[k]) { delete sr.races[k]; return; }
      var prev = sr.races[k];
      sr.races[k] = { date: date, final: false, req: reqFor(save, Y, k), rows: withMovement(raceRows(save, Y, k, false, ctx), prev ? prev.rows : null) };
      if (k === 'MIP' && !mipStatus(save, Y).on) sr.races[k].off = mipStatus(save, Y).reason;
      // News Feed: a new leader in the race (a projection, never announced as the winner)
      var now = sr.races[k].rows;
      if (NE && save.news && settled && prev && !sr.races[k].off && !prev.off && now[0]) NE.awardRace(save, Y, k, prev.rows, now, date, { label: label(save, k) });
    });
    return true;
  }

  /* --- executive of the year ---------------------------------------------------------------- */

  var ACQ = { 'signed': 1, 'signed-free-agent': 1, 'signed-short-term': 1, 'signed-undrafted': 1, 'offer-sheet-signed': 1, 'claimed': 1, 'acquired': 1, 'trade': 1 };
  function seasonWsOf(ctx, pid, teamId) {
    var ss = (ctx.bucket.c.players[pid] || []).filter(function (s) { return s.competition === 'regular' && s.teamId === teamId && s.g > 0; });
    return ss.length ? deps().CS.line(ctx.bucket.c, ss).advanced.ws || 0 : 0;
  }
  function seasonVorp(ctx, pid, teamId) {
    var ss = (ctx.bucket.c.players[pid] || []).filter(function (s) { return s.competition === 'regular' && (!teamId || s.teamId === teamId) && s.g > 0; });
    if (!ss.length) return 0;
    var a = deps().CS.line(ctx.bucket.c, ss).advanced;
    return a.vorp || 0;
  }
  function rankExecutives(save, Y, ctx, all) {
    var W = CONFIG.weights.EOTY, sr = seasonRec(save, Y), rec = ctx.records, C = deps().Season, memo = memoFor(save, Y);
    var prevEnd = regularGames(save, Y - 1).reduce(function (m, g) { return !m || C.compareDates(g.date, m) > 0 ? g.date : m; }, null);
    var tx = (save.transactions && save.transactions.items || []).filter(function (t) {
      if (!ACQ[t.type] || t.preDynasty) return false;
      return prevEnd ? t.date && C.compareDates(t.date, prevEnd) > 0 : t.seasonYear === Y || (t.date && t.seasonYear == null);
    });
    var FF = deps().FF, K = deps().Contracts, money = [];
    var rows = (save.teams || []).map(function (t) {
      var r = rec.teams[t.id] || { winPct: 0.5, w: 0, l: 0 }, ex = expectedFor(memo, t.id, sr), pv = prevRecord(memo, t.id);
      var added = 0, lost = 0, moves = 0;
      tx.forEach(function (x) {
        if (x.type === 'trade' && Array.isArray(x.assets)) {
          x.assets.forEach(function (a) {
            if (a.kind !== 'player' || !a.playerId) return;
            if (a.to === t.id) { added += seasonVorp(ctx, a.playerId, t.id); moves++; }
            if (a.from === t.id) lost += seasonVorp(ctx, a.playerId, a.to);
          });
        } else if ((x.toTeamIds || []).indexOf(t.id) !== -1) {
          (x.playerIds || []).forEach(function (pid) { added += seasonVorp(ctx, pid, t.id); moves++; });
        }
      });
      var teamWs = ctx.rows.filter(function (p) { return p.teamIds.indexOf(t.id) !== -1; }).reduce(function (a, p) { return a + seasonWsOf(ctx, p.id, t.id); }, 0);
      var payroll = K && save.contracts ? K.teamPayroll(save, t.id) : null;
      var net = null;
      try { var fs = FF && save.finances && save.finances.teams ? FF.summary(save, t.id, Y) : null; net = fs ? fs.net : null; } catch (e) { net = null; }
      var per = payroll > 0 ? teamWs / (payroll / 1e7) : null;
      if (per != null) money.push(per);
      return { t: t, r: r, ex: ex, pv: pv, added: added, lost: lost, moves: moves, per: per, net: net, payroll: payroll };
    });
    var avgPer = money.length ? money.reduce(function (a, b) { return a + b; }, 0) / money.length : null;
    rows.forEach(function (x) {
      var wp = x.r.winPct == null ? 0.5 : x.r.winPct;
      x._s = W.winPct * (wp - 0.5) + (x.pv ? W.vsLastSeason * (wp - x.pv.winPct) : 0) + W.vsExpected * (wp - x.ex.winPct) +
        W.acquisitions * clamp((x.added - x.lost) / CONFIG.acquisitionVorp, -1, 1) + (avgPer && x.per != null ? W.value * clamp(x.per / avgPer - 1, -1, 1) : 0) +
        (x.net != null ? W.finances * clamp(x.net / 50e6, -1, 1) : 0);
    });
    rows.sort(function (a, b) { return b._s - a._s || (b.r.winPct || 0) - (a.r.winPct || 0) || (a.t.id < b.t.id ? -1 : 1); });
    return rows.slice(0, all ? rows.length : 10).map(function (x, i) {
      var user = x.t.id === save.userTeamId;
      return { id: user ? 'gm:' + save.id : 'fo:' + x.t.id, rank: i + 1, kind: 'executive', user: user, teamId: x.t.id,
        name: user ? save.gm.name : null, record: x.r.w + '–' + x.r.l,
        v: { winPct: r3(x.r.winPct), prevRecord: x.pv ? x.pv.w + '–' + x.pv.l : null, expWins: x.ex.preseason ? x.ex.preseason.wins : null,
          addedVorp: r1(x.added), lostVorp: r1(x.lost), payroll: x.payroll, net: x.net } };
    });
  }

  /* --- finalization ---------------------------------------------------------------------------- */

  function teamName(save, Y, id) { var idn = deps().Schedule.identity(save, Y, id); return idn ? idn.fullName : id; }
  function headline(save, Y, award, w) {
    var lab = label(save, award);
    if (w.kind === 'player') return w.name + (award === 'MVP' ? ' is named ' : ' wins ') + lab + '.';
    if (w.kind === 'coach') return 'The ' + teamName(save, Y, w.teamId) + (w.interim ? ' interim' : '') + ' head coach, ' + w.name + ', is named ' + lab + '.';
    return (w.name ? w.name + ' of the ' + teamName(save, Y, w.teamId) : 'The ' + teamName(save, Y, w.teamId) + ' front office') + ' wins ' + lab + '.';
  }

  /**
   * When every regular-season game is final: final rankings with the season's requirements,
   * winners, awards on player / coach / GM records, structured events and League News.
   * Idempotent (a finalized season is never recomputed).
   */
  function finalize(save) {
    ensure(save);
    var Y = save.calendar.seasonYear, sr = seasonRec(save, Y), games = regularGames(save, Y);
    if (sr.finalized || !games.length || !games.every(function (g) { return g.status === 'final' || g.status === 'canceled'; })) return false;
    var last = games.reduce(function (m, g) { return !m || String(g.date) > m ? g.date : m; }, null);
    var date = save.calendar.currentDate && String(save.calendar.currentDate) > last ? save.calendar.currentDate : last;
    var ctx = playerContext(save, Y), S = settings(save), CS = deps().CS, News = deps().News;
    ALL.forEach(function (k) {
      if (!S.enabled[k]) { delete sr.races[k]; return; }
      var rows = k === 'EOTY' ? (ctx ? rankExecutives(save, Y, ctx) : []) : raceRows(save, Y, k, true, ctx);
      var prev = sr.races[k];
      sr.races[k] = { date: date, final: true, req: reqFor(save, Y, k), rows: k === 'EOTY' ? rows : withMovement(rows, prev ? prev.rows : null) };
      if (k === 'MIP' && !mipStatus(save, Y).on) sr.races[k].off = mipStatus(save, Y).reason;
      var w = rows[0];
      if (!w) return;
      var cd = code(save, k);
      var winner = { award: k, code: cd, label: label(save, k), kind: w.kind, id: w.id, name: w.name, teamId: w.teamId, gender: w.gender || null,
        interim: !!w.interim, user: !!w.user, record: w.record, v: w.v, pos: w.pos || null, age: w.age != null ? w.age : null, gp: w.gp != null ? w.gp : null, mpg: w.mpg != null ? w.mpg : null };
      sr.winners[k] = winner;
      // records: the player's Awards column, the coach's and the GM's own lists
      if (w.kind === 'player') CS.addAward(save, w.id, Y, cd);
      if (w.kind === 'coach') {
        var c = coachList(save).filter(function (x) { return x.id === w.id; })[0];
        if (c) { c.awards = c.awards || []; if (!c.awards.some(function (a) { return a.seasonYear === Y && a.code === cd; })) c.awards.push({ seasonYear: Y, code: cd, teamId: w.teamId }); }
      }
      if (w.kind === 'executive' && w.user) {
        save.gm.awards = save.gm.awards || [];
        if (!save.gm.awards.some(function (a) { return a.seasonYear === Y && a.code === cd; })) save.gm.awards.push({ seasonYear: Y, code: cd, teamId: w.teamId });
      }
      var ev = { id: 'award:' + save.id + ':' + Y + ':' + k, seasonYear: Y, type: k, code: cd, winnerKind: w.kind, winnerId: w.id, teamId: w.teamId,
        date: date, stats: w.v, rankings: rows.map(function (r) { return { rank: r.rank, id: r.id, kind: r.kind, teamId: r.teamId }; }) };
      if (!sr.events.some(function (e) { return e.id === ev.id; })) sr.events.push(ev);
      if (News && News.record) {
        var second = rows[1], tm = (save.teams || []).filter(function (t) { return t.id === w.teamId; })[0];
        var who = function (r) {   // CPU front offices have no name: the team's front office
          if (r.name) return r.name;
          var t = (save.teams || []).filter(function (x) { return x.id === r.teamId; })[0];
          return t ? 'the ' + t.fullName + ' front office' : 'another front office';
        };
        News.record(save, { type: 'season-award', key: Y + ':' + k, date: date, seasonYear: Y,
          data: { headline: headline(save, Y, k, winner), teamId: w.teamId, playerId: w.kind === 'player' ? w.id : null, importance: k === 'MVP' ? 4 : 3,
            body: (w.name ? w.name + (tm ? ' (' + tm.fullName + ')' : '') : 'The ' + (tm ? tm.fullName : '') + ' front office') + ' finished first in the final ' + winner.label + ' rankings for the ' + deps().Season.label(Y) + ' season' +
              (second ? ', ahead of ' + who(second) + '.' : '.') } });
      }
    });
    selectTeams(save, Y, date, ctx);
    sr.finalized = true;
    sr.finalDate = date;
    return true;
  }

  /* --- All-League and All-Defensive teams --------------------------------------------------------- */

  var SELECTIONS = {
    ALL: { from: 'MVP', teams: 3, codes: ['ALL1', 'ALL2', 'ALL3'], label: 'All-League' },
    DEF: { from: 'DPOY', teams: 2, codes: ['DEF1', 'DEF2'], label: 'All-Defensive', positional: true },
    ROOK: { from: 'ROY', teams: 2, codes: ['ROOK1', 'ROOK2'], label: 'All-Rookie' }
  };
  // Positionless teams of five from a ranking (best first)
  function pickTeams(ranked, n) {
    var teams = [];
    for (var t = 0; t < n && t * 5 < ranked.length; t++) teams.push(ranked.slice(t * 5, t * 5 + 5));
    return teams;
  }
  function namesList(list) { return list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0] || ''; }
  /** The season's All-League and All-Defensive teams (at finalize; idempotent). */
  function selectTeams(save, Y, date, ctx) {
    ensure(save);
    var sr = seasonRec(save, Y);
    if (sr.selections) return sr.selections;
    ctx = ctx || playerContext(save, Y);
    if (!ctx) return null;
    var CS = deps().CS, News = deps().News, out = {};
    Object.keys(SELECTIONS).forEach(function (key) {
      var def = SELECTIONS[key], ranked = rankPlayers(save, Y, def.from, true, ctx, def.positional);
      var rankOf = {}; ranked.forEach(function (r, i) { rankOf[r.id] = i + 1; });
      out[key] = pickTeams(ranked, def.teams).map(function (team, i) {
        var players = team.map(function (r) { return playerRow(save, Y, def.from, r, rankOf[r.id], ctx); });
        players.forEach(function (row) { CS.addAward(save, row.id, Y, def.codes[i]); });
        return { team: i + 1, code: def.codes[i], players: players };
      });
      var teams = out[key];
      if (!teams.length) return;
      var ev = { id: 'award:' + save.id + ':' + Y + ':' + key, seasonYear: Y, type: key, code: key, date: date,
        teams: teams.map(function (t) { return { code: t.code, ids: t.players.map(function (r) { return r.id; }) }; }) };
      if (!sr.events.some(function (e) { return e.id === ev.id; })) sr.events.push(ev);
      if (News && News.record) {
        var ord = ['First', 'Second', 'Third'];
        News.record(save, { type: 'season-award', key: Y + ':' + key, date: date, seasonYear: Y, data: {
          headline: 'The ' + deps().Season.label(Y) + ' ' + def.label + ' Teams are announced.', importance: 3,
          teamId: teams[0].players[0] && teams[0].players[0].teamId, playerIds: teams[0].players.map(function (r) { return r.id; }),
          body: teams.map(function (t, i) { return ord[i] + ' Team: ' + namesList(t.players.map(function (r) { return r.name; })) + '.'; }).join(' ') } });
      }
    });
    sr.selections = out;
    return out;
  }

  /* --- Finals MVP ---------------------------------------------------------------------------------- */

  // Hollinger's Game Score for one box-score line
  function gameScore(l) {
    var pts = 2 * (l.fg - l.tp) + 3 * l.tp + l.ft;
    return pts + 0.4 * l.fg - 0.7 * l.fga - 0.4 * (l.fta - l.ft) + 0.7 * l.orb + 0.3 * l.drb + l.stl + 0.7 * l.ast + 0.7 * l.blk - 0.4 * l.pf - l.tov;
  }
  /** The Finals MVP of season Y, once the champion is decided (idempotent). */
  function finalsMvp(save, Y) {
    ensure(save);
    if (Y == null) Y = save.calendar.seasonYear;
    var d = deps(), sch = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    var champ = sch && sch.postseason && sch.postseason.champion;
    if (!champ) return null;
    var sr = seasonRec(save, Y);
    if (sr.finalsMvp) return sr.finalsMvp;
    var fl = finalsLines(save, Y), w = fl.list[0], last = fl.last;
    if (!w) return null;
    var mvp = finalsWinner(save, w, champ, last);
    sr.finalsMvp = mvp;
    d.CS.addAward(save, w.id, Y, 'FMVP');
    var ev = { id: 'award:' + save.id + ':' + Y + ':FMVP', seasonYear: Y, type: 'FMVP', code: 'FMVP', winnerKind: 'player', winnerId: w.id, teamId: champ, date: mvp.date, stats: mvp.v };
    if (!sr.events.some(function (e) { return e.id === ev.id; })) sr.events.push(ev);
    if (d.News && d.News.record) d.News.record(save, { type: 'season-award', key: Y + ':FMVP', date: mvp.date, seasonYear: Y, data: finalsNews(save, mvp, champ) });
    return mvp;
  }
  function finalsWinner(save, w, champ, last) {
    var p = anyPlayer(save, w.id), date = last || save.calendar.currentDate;
    return { award: 'FMVP', code: 'FMVP', label: 'Finals MVP', kind: 'player', id: w.id, name: nameOf(p), teamId: champ, gender: p ? p.gender || null : null,
      pos: p ? p.position : null, gp: w.g, mpg: r1(w.mp / w.g), date: date,
      v: { pts: r1(w.pts / w.g), reb: r1(w.trb / w.g), ast: r1(w.ast / w.g), stl: r1(w.stl / w.g), blk: r1(w.blk / w.g), fgPct: w.fga ? r3(w.fg / w.fga) : null, tpPct: w.tpa ? r3(w.tp / w.tpa) : null } };
  }
  function finalsNews(save, mvp, champ) {
    var tm = teamById(save, champ);
    return { headline: mvp.name + ' is named Finals MVP.', teamId: champ, playerId: mvp.id, importance: 4,
      body: mvp.name + (tm ? ' led the ' + tm.fullName : ' led the champions') + ' with ' + mvp.v.pts.toFixed(1) + ' points, ' + mvp.v.reb.toFixed(1) + ' rebounds and ' + mvp.v.ast.toFixed(1) +
        ' assists per game over ' + mvp.gp + (mvp.gp === 1 ? ' Finals game.' : ' Finals games.') };
  }
  /** The champion's players' Finals lines (stored box scores), best Game Score first. -> { champ, list, last } */
  function finalsLines(save, Y) {
    var d = deps(), sch = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    var champ = sch && sch.postseason && sch.postseason.champion;
    if (!champ) return { champ: null, list: [], last: null };
    var games = (sch.games || []).filter(function (g) { return g.phase === 'finals' && g.status === 'final' && (g.homeId === champ || g.awayId === champ); });
    var by = {}, last = null;
    games.forEach(function (g) {
      var rec = d.Log && d.Log.get(save, g.id);
      if (!rec) return;
      if (!last || String(g.date) > last) last = g.date;
      d.Log.statLines(rec, g.homeId === champ ? 1 : 0).forEach(function (l) {
        if (!(l.mp > 0)) return;
        var t = by[l.playerId] || (by[l.playerId] = { id: l.playerId, g: 0, gs: 0, mp: 0, pts: 0, trb: 0, ast: 0, stl: 0, blk: 0, fg: 0, fga: 0, tp: 0, tpa: 0 });
        t.g++; t.gs += gameScore(l); t.mp += l.mp; t.pts += 2 * (l.fg - l.tp) + 3 * l.tp + l.ft; t.trb += l.orb + l.drb; t.ast += l.ast; t.stl += l.stl; t.blk += l.blk;
        t.fg += l.fg; t.fga += l.fga; t.tp += l.tp; t.tpa += l.tpa;
      });
    });
    var list = Object.keys(by).map(function (k) { return by[k]; })
      .sort(function (a, b) { return b.gs - a.gs || b.pts - a.pts || b.g - a.g || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    return { champ: champ, list: list, last: last };
  }

  /* --- Commissioner Mode overrides (HDCommissioner is the only caller) --------------------------- */
  // An award already decided gets a different winner, a selection team different players: the
  // records (awards on player / coach / GM lists), the stored winner and event (so team and league
  // history follow) and the announcement are all rewritten as if it had always been so; nothing is
  // re-ranked and nothing names the commissioner.

  function rookieRow(save, Y, r) { if (r.rookie === undefined) r.rookie = isRookie(save, r.id, Y); return r.rookie; }
  function decided(sr, award) { return award === 'FMVP' ? sr && sr.finalsMvp : sr && sr.finalized && sr.winners && sr.winners[award]; }
  /** Who can be named. -> [{ id, kind, name, teamId, rank (in the final ranking) | null }] */
  function candidates(save, Y, award) {
    if (award === 'FMVP') return finalsLines(save, Y).list.map(function (w, i) { var p = anyPlayer(save, w.id); return { id: w.id, kind: 'player', name: nameOf(p), teamId: finalsLines(save, Y).champ, rank: i + 1, gp: w.g }; });
    if (award === 'COTY') return rankCoaches(save, Y, true).map(function (r) { return { id: r.id, kind: 'coach', name: r.name, teamId: r.teamId, rank: r.rank, row: r }; });
    var ctx = playerContext(save, Y);
    if (!ctx) return [];
    if (award === 'EOTY') return rankExecutives(save, Y, ctx, true).map(function (r) { return { id: r.id, kind: 'executive', name: r.name, teamId: r.teamId, rank: r.rank, row: r }; });
    var ranked = rankPlayers(save, Y, award, true, ctx), rankOf = {};
    ranked.forEach(function (r, i) { rankOf[r.id] = i + 1; });
    return ctx.rows.filter(function (r) { return award !== 'ROY' || rookieRow(save, Y, r); }).map(function (r) { return { id: r.id, kind: 'player', name: nameOf(anyPlayer(save, r.id)), teamId: r.teamId, rank: rankOf[r.id] || null, gp: r.g, ctx: r }; })
      .sort(function (a, b) { return (a.rank || 1e9) - (b.rank || 1e9) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
  }
  function takeCode(save, Y, w) {
    if (w.kind === 'player') deps().CS.removeAward(save, w.id, Y, w.code);
    if (w.kind === 'coach') coachList(save).forEach(function (c) { if (c.id === w.id && c.awards) c.awards = c.awards.filter(function (a) { return !(a.seasonYear === Y && a.code === w.code); }); });
    if (w.kind === 'executive' && w.user && save.gm && save.gm.awards) save.gm.awards = save.gm.awards.filter(function (a) { return !(a.seasonYear === Y && a.code === w.code); });
  }
  function giveCode(save, Y, w) {
    if (w.kind === 'player') deps().CS.addAward(save, w.id, Y, w.code);
    if (w.kind === 'coach') coachList(save).forEach(function (c) { if (c.id === w.id) { c.awards = c.awards || []; if (!c.awards.some(function (a) { return a.seasonYear === Y && a.code === w.code; })) c.awards.push({ seasonYear: Y, code: w.code, teamId: w.teamId }); } });
    if (w.kind === 'executive' && w.user && save.gm) { save.gm.awards = save.gm.awards || []; if (!save.gm.awards.some(function (a) { return a.seasonYear === Y && a.code === w.code; })) save.gm.awards.push({ seasonYear: Y, code: w.code, teamId: w.teamId }); }
  }
  function statLine(v) {
    if (!v || v.pts == null) return '';
    return ' averaging ' + v.pts.toFixed(1) + ' points, ' + (v.reb != null ? v.reb.toFixed(1) : '—') + ' rebounds and ' + (v.ast != null ? v.ast.toFixed(1) : '—') + ' assists';
  }
  /** Names a different winner for an award already decided (FMVP once the champion is known). -> { ok, reason, before, after } */
  function setWinner(save, Y, award, id) {
    ensure(save);
    var sr = save.awards.seasons[Y], old = decided(sr, award);
    if (!old) return { ok: false, reason: 'This award hasn’t been decided yet.' };
    if (old.id === id) return { ok: false, reason: old.name + ' already won it.' };
    var c = candidates(save, Y, award).filter(function (x) { return x.id === id; })[0];
    if (!c) return { ok: false, reason: 'That candidate can’t be named for this award.' };
    var w;
    if (award === 'FMVP') {
      var fl = finalsLines(save, Y);
      w = finalsWinner(save, fl.list.filter(function (x) { return x.id === id; })[0], fl.champ, fl.last);
      w.date = old.date;
    } else {
      var inRace = sr.races[award] && sr.races[award].rows.filter(function (r) { return r.id === id; })[0];
      var row = inRace || c.row || playerRow(save, Y, award, c.ctx, c.rank, playerContext(save, Y));
      w = { award: award, code: old.code, label: old.label, kind: row.kind || c.kind, id: id, name: row.name, teamId: row.teamId, gender: row.gender || null,
        interim: !!row.interim, user: !!row.user, record: row.record, v: row.v, pos: row.pos || null, age: row.age != null ? row.age : null, gp: row.gp != null ? row.gp : null, mpg: row.mpg != null ? row.mpg : null };
    }
    takeCode(save, Y, old); giveCode(save, Y, w);
    if (award === 'FMVP') sr.finalsMvp = w; else sr.winners[award] = w;
    sr.events.forEach(function (e) { if (e.type === award && e.seasonYear === Y) { e.winnerKind = w.kind; e.winnerId = w.id; e.teamId = w.teamId; e.stats = w.v; } });
    var News = deps().News;
    if (News && News.revise) {
      var tm = teamById(save, w.teamId);
      var data = award === 'FMVP' ? finalsNews(save, w, w.teamId) : { headline: headline(save, Y, award, w), teamId: w.teamId, playerId: w.kind === 'player' ? w.id : null, importance: award === 'MVP' ? 4 : 3,
        body: (w.name ? w.name + (tm ? ' (' + tm.fullName + ')' : '') : 'The ' + (tm ? tm.fullName : '') + ' front office') + ' is the ' + w.label + ' for the ' + deps().Season.label(Y) + ' season' + statLine(w.kind === 'player' ? w.v : null) + '.' };
      News.revise(save, { type: 'season-award', key: Y + ':' + award, data: data });
    }
    return { ok: true, before: old, after: w };
  }
  /** Replaces the players of one selection team (ALL / DEF / ROOK, team 1..n): five different players, none on another team of it. */
  function setTeam(save, Y, key, team, ids) {
    ensure(save);
    var sr = save.awards.seasons[Y], def = SELECTIONS[key], sel = sr && sr.selections && sr.selections[key], T = sel && sel[team - 1];
    if (!def || !T) return { ok: false, reason: 'That team hasn’t been selected.' };
    ids = (ids || []).filter(function (x, i, a) { return a.indexOf(x) === i; });
    if (ids.length > 5 || ids.length < Math.min(5, T.players.length) || !ids.length) return { ok: false, reason: 'Choose five different players.' };
    var others = {}; sel.forEach(function (t, i) { if (i !== team - 1) t.players.forEach(function (r) { others[r.id] = t.code; }); });
    var dup = ids.filter(function (x) { return others[x]; })[0];
    if (dup) return { ok: false, reason: nameOf(anyPlayer(save, dup)) + ' is already on another ' + def.label + ' team.' };
    var ctx = playerContext(save, Y), byId = {};
    (ctx ? ctx.rows : []).forEach(function (r) { byId[r.id] = r; });
    var bad = ids.filter(function (x) { return !byId[x] && !T.players.some(function (r) { return r.id === x; }); })[0];
    if (bad) return { ok: false, reason: 'Only players who played this season can be selected.' };
    if (key === 'ROOK' && ids.some(function (x) { return byId[x] && !rookieRow(save, Y, byId[x]); })) return { ok: false, reason: 'Only rookies can be named to an All-Rookie team.' };
    var ranked = ctx ? rankPlayers(save, Y, def.from, true, ctx, def.positional) : [], rankOf = {};
    ranked.forEach(function (r, i) { rankOf[r.id] = i + 1; });
    var before = T.players.map(function (r) { return r.id; }), CS = deps().CS;
    before.filter(function (x) { return ids.indexOf(x) === -1; }).forEach(function (x) { CS.removeAward(save, x, Y, T.code); });
    T.players = ids.map(function (x) { return T.players.filter(function (r) { return r.id === x; })[0] || playerRow(save, Y, def.from, byId[x], rankOf[x] || null, ctx); });
    ids.forEach(function (x) { CS.addAward(save, x, Y, T.code); });
    sr.events.forEach(function (e) { if (e.type === key && e.seasonYear === Y && Array.isArray(e.teams)) e.teams = sel.map(function (t) { return { code: t.code, ids: t.players.map(function (r) { return r.id; }) }; }); });
    var News = deps().News, ord = ['First', 'Second', 'Third'];
    if (News && News.revise) News.revise(save, { type: 'season-award', key: Y + ':' + key, data: {
      headline: 'The ' + deps().Season.label(Y) + ' ' + def.label + ' Teams are announced.', importance: 3,
      teamId: sel[0].players[0] && sel[0].players[0].teamId, playerIds: sel[0].players.map(function (r) { return r.id; }),
      body: sel.map(function (t, i) { return ord[i] + ' Team: ' + namesList(t.players.map(function (r) { return r.name; })) + '.'; }).join(' ') } });
    return { ok: true, before: before, after: ids.slice() };
  }

  /* --- settings ------------------------------------------------------------------------------- */

  /** Validated award settings (from the Award Settings form). -> { valid, errors, values } */
  function validateSettings(input) {
    var v = copy(DEFAULT_SETTINGS), errors = {};
    input = input || {};
    ALL.forEach(function (k) { if (input.enabled && input.enabled[k] != null) v.enabled[k] = !!input.enabled[k]; });
    PLAYER_AWARDS.forEach(function (k) {
      if (input.games && input.games[k] != null) { var g = Number(input.games[k]); if (!Number.isInteger(g) || g < 0 || g > 82) errors['games.' + k] = 'Enter 0–82 games.'; else v.games[k] = g; }
      if (input.mpg && input.mpg[k] != null) { var m = Number(input.mpg[k]); if (!isFinite(m) || m < 0 || m > 40) errors['mpg.' + k] = 'Enter 0–40 minutes.'; else v.mpg[k] = m; }
    });
    if (input.mipPrevGames != null) { var pg = Number(input.mipPrevGames); if (!Number.isInteger(pg) || pg < 0 || pg > 82) errors.mipPrevGames = 'Enter 0–82 games.'; else v.mipPrevGames = pg; }
    if (input.sixthStartShare != null) { var sh = Number(input.sixthStartShare); if (SIXTH_SHARES.indexOf(sh) === -1) errors.sixthStartShare = 'Choose a rule.'; else v.sixthStartShare = sh; }
    if (input.mipInaugural != null) v.mipInaugural = !!input.mipInaugural;
    if (input.cotyShare != null) { var cs = Number(input.cotyShare); if (!(cs > 0 && cs <= 1)) errors.cotyShare = 'Enter a share.'; else v.cotyShare = cs; }
    return { valid: !Object.keys(errors).length, errors: errors, values: v };
  }
  function setSettings(save, values) { ensure(save); save.awards.settings = copy(values); return save.awards.settings; }

  /* --- views ------------------------------------------------------------------------------------ */

  function years(save) {
    ensure(save);
    return Object.keys(save.awards.seasons).map(Number).sort(function (a, b) { return b - a; });
  }
  /** What the Awards tab shows for a season. */
  function view(save, Y) {
    ensure(save);
    var sr = save.awards.seasons[Y] || null, rec = teamRecords(save, Y), cur = Y === save.calendar.seasonYear;
    var req = {};
    PLAYER_AWARDS.forEach(function (k) { req[k] = { games: required(save, Y, k), mpg: settings(save).mpg[k] }; });
    return {
      seasonYear: Y, current: cur, season: sr, finalized: !!(sr && sr.finalized), settings: settings(save), requirements: req, length: rec.length,
      teamGames: rec.maxGp, preliminary: !(sr && sr.finalized) && rec.maxGp < CONFIG.preliminaryShare * rec.length,
      mip: cur ? mipStatus(save, Y) : { on: !!(sr && sr.races.MIP) }, sixthLabel: sixthLabel(save), sixthShort: shortLabel(save, 'SMOY')
    };
  }

  function isValid(save) {
    var a = save.awards;
    if (a === undefined) return true;
    if (!a || typeof a.settings !== 'object' || typeof a.seasons !== 'object') return false;
    return Object.keys(a.seasons).every(function (y) {
      var s = a.seasons[y];
      return s && s.seasonYear === Number(y) && typeof s.races === 'object' && Array.isArray(s.events) && typeof s.winners === 'object' &&
        Object.keys(s.races).every(function (k) { var r = s.races[k]; return ALL.indexOf(k) !== -1 && r && Array.isArray(r.rows) && r.rows.length <= 10; }) &&
        (s.selections === undefined || (s.selections && typeof s.selections === 'object' && Object.keys(s.selections).every(function (k) {
          return SELECTIONS[k] && Array.isArray(s.selections[k]) && s.selections[k].every(function (t) { return t && Array.isArray(t.players) && t.players.length <= 5; });
        }))) && (s.finalsMvp === undefined || (s.finalsMvp && typeof s.finalsMvp.id === 'string'));
    });
  }

  return {
    VERSION: VERSION, RACES: RACES, ALL: ALL, PLAYER_AWARDS: PLAYER_AWARDS, LABELS: LABELS, CONFIG: CONFIG, DEFAULT_SETTINGS: DEFAULT_SETTINGS, SIXTH_SHARES: SIXTH_SHARES,
    ensure: ensure, label: label, code: code, shortLabel: shortLabel, sixthLabel: sixthLabel, required: required, seasonLength: seasonLength,
    isRookie: isRookie, mipStatus: mipStatus, envShift: envShift, playerContext: playerContext, poolStats: poolStats, zScorer: zf, teamRecords: teamRecords, coachTenures: coachTenures, rankPlayers: rankPlayers, rankCoaches: rankCoaches, rankExecutives: rankExecutives,
    projection: projection, snapshotExpectation: snapshotExpectation, update: update, finalize: finalize,
    SELECTIONS: SELECTIONS, selectTeams: selectTeams, finalsMvp: finalsMvp, finalsLines: finalsLines, gameScore: gameScore,
    candidates: candidates, setWinner: setWinner, setTeam: setTeam,
    validateSettings: validateSettings, setSettings: setSettings, years: years, view: view, isValid: isValid
  };
});
