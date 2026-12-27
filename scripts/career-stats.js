/* ==========================================================================
   HOOPS DYNASTY — career statistics (recording + calculation engine)
   Basketball-Reference-style organisation and formulas. Shared by player
   profiles, and future team stats / league leaders screens.

   DATA (in the dynasty save, save.careerStats)
     games:    { gameId: true }                      processed games (no double counting)
     players:  { playerId: [stint] }                 one record per season x competition x team
       stint = { playerId, seasonYear, seasonLabel, age (on Feb 1 of the season's
                 final year), teamId, teamAbbr (as it was then), position,
                 competition: 'regular'|'playoffs'|'preseason', firstDate, jersey (the number
                 worn when the stint began; stints from before it was recorded have none),
                 g, gs, mp, fg, fga, tp, tpa, ft, fta, orb, drb, ast, stl, blk, tov, pf, pts }
     teams:    { 'season|comp|teamId': { g, mp, team{...}, opp{...},          advanced-stat context
                   lead?: { g, sec, sum } } }   score margin × seconds over the games that recorded it
                                                (BPM's average-lead adjustment; see leadFromState)
     leagues:  { 'season|comp': { g, mp, poss, totals{...} } }           league context (PER)
     awards:   { playerId: [{ seasonYear, code }] }
   Records are keyed by the permanent player id and franchise id, so they
   survive trades, relocations, retirement and season changes.

   The game simulation calls recordGame() after each completed game.
   Nothing here invents games or statistics.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./season.js') : root.HDSeason);
  if (node) module.exports = api;
  else root.HDCareerStats = api;
})(typeof self !== 'undefined' ? self : this, function (Season) {
  'use strict';

  var COUNT = ['fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pts'];
  var COMPETITIONS = ['regular', 'playoffs', 'preseason'];
  var COMP_LABELS = { regular: 'Regular Season', playoffs: 'Playoffs', preseason: 'Preseason' };

  var AWARDS = {
    MVP: 'Most Valuable Player', DPOY: 'Defensive Player of the Year', ROY: 'Rookie of the Year',
    SMOY: 'Sixth Man of the Year', '6MOY': 'Sixth Man of the Year', '6WOY': 'Sixth Woman of the Year', '6POY': 'Sixth Player of the Year', MIP: 'Most Improved Player', AS: 'All-Star',
    ALL1: 'All-League First Team', ALL2: 'All-League Second Team', ALL3: 'All-League Third Team',
    DEF1: 'All-Defensive First Team', DEF2: 'All-Defensive Second Team', ROOK1: 'All-Rookie First Team', ROOK2: 'All-Rookie Second Team', FMVP: 'Finals Most Valuable Player', ASMVP: 'All-Star Game MVP',
    CHAMP: 'League Champion'
  };

  function zeros() { var o = {}; COUNT.forEach(function (k) { o[k] = 0; }); return o; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }

  function ensure(save) {
    if (!save.careerStats || typeof save.careerStats !== 'object') save.careerStats = {};
    var c = save.careerStats;
    ['games', 'players', 'teams', 'leagues', 'awards'].forEach(function (k) { if (!c[k] || typeof c[k] !== 'object') c[k] = {}; });
    return c;
  }

  /* --- recording ------------------------------------------------------------ */

  // Age on Feb 1 of the season's final calendar year (Basketball-Reference convention)
  function seasonAge(birthDate, seasonYear) {
    if (!birthDate) return null;
    return Season.ageOn(birthDate, Season.dates(seasonYear).statAge);   // February 1 (single calendar year: July 1)
  }

  // Validate and complete one player's box score line; returns null if unusable
  function cleanLine(l) {
    var o = { playerId: l.playerId, started: !!l.started, mp: Math.max(0, num(l.mp)) };
    COUNT.forEach(function (k) { if (k !== 'pts') o[k] = Math.max(0, Math.round(num(l[k]))); });
    if (o.fg > o.fga || o.tp > o.tpa || o.tp > o.fg || o.tpa > o.fga || o.ft > o.fta) return null;
    o.pts = 2 * (o.fg - o.tp) + 3 * o.tp + o.ft;           // points always follow the shots
    if (l.tf != null && isFinite(l.tf)) o.tf = Math.max(0, Math.round(num(l.tf)));   // technical fouls (engine version 10+): optional, not in COUNT
    return o;
  }

  function teamTotals(lines) {
    var t = zeros();
    lines.forEach(function (l) { COUNT.forEach(function (k) { t[k] += l[k]; }); });
    t.mp = lines.reduce(function (s, l) { return s + l.mp; }, 0);
    return t;
  }

  // Basketball-Reference possession estimate (team and opponent totals)
  function possessions(tm, opp) {
    function one(a, b) {
      var orbShare = (a.orb + b.drb) > 0 ? a.orb / (a.orb + b.drb) : 0;
      return a.fga + 0.4 * a.fta - 1.07 * orbShare * (a.fga - a.fg) + a.tov;
    }
    return 0.5 * (one(tm, opp) + one(opp, tm));
  }

  /**
   * Record one completed game. Idempotent: a game id is only ever counted once.
   * @param game { id, seasonYear, competition, date,
   *               home: { teamId, players: [line] }, away: { teamId, players: [line] } }
   *        line { playerId, started, mp, fg, fga, tp, tpa, ft, fta, orb, drb, ast, stl, blk, tov, pf }
   * @returns { recorded: bool, reason? }
   */
  function recordGame(save, game) {
    var c = ensure(save);
    if (!game || typeof game.id !== 'string') return { recorded: false, reason: 'missing game id' };
    if (c.games[game.id]) return { recorded: false, reason: 'already recorded' };
    var comp = COMPETITIONS.indexOf(game.competition) !== -1 ? game.competition : 'regular';
    var year = Number.isInteger(game.seasonYear) ? game.seasonYear : save.calendar.seasonYear;
    var sides = [game.home, game.away].map(function (side) {
      var lines = (side.players || []).map(cleanLine);
      if (lines.some(function (l) { return !l; })) return null;
      return { teamId: side.teamId, lines: lines, totals: teamTotals(lines) };
    });
    if (sides.some(function (s) { return !s; })) return { recorded: false, reason: 'invalid box score' };

    var lgKey = year + '|' + comp;
    var lg = c.leagues[lgKey] || (c.leagues[lgKey] = { g: 0, mp: 0, poss: 0, totals: zeros() });
    sides.forEach(function (side, i) {
      var other = sides[1 - i];
      var key = year + '|' + comp + '|' + side.teamId;
      var ts = c.teams[key] || (c.teams[key] = { g: 0, mp: 0, team: zeros(), opp: zeros() });
      ts.g += 1;
      ts.mp += side.totals.mp;
      // average lead (BPM team adjustment): margin integrated over game time, when the game provides it
      var ld = game.lead;
      if (ld && ld.sec > 0 && Array.isArray(ld.margin) && isFinite(ld.margin[i === 0 ? 1 : 0])) {
        var L0 = ts.lead || (ts.lead = { g: 0, sec: 0, sum: 0 });
        L0.g += 1; L0.sec += ld.sec; L0.sum += ld.margin[i === 0 ? 1 : 0];     // sides are [home, away]; margin is [away, home]
      }
      COUNT.forEach(function (k) { ts.team[k] += side.totals[k]; ts.opp[k] += other.totals[k]; lg.totals[k] += side.totals[k]; });
      lg.g += 1;
      lg.mp += side.totals.mp;
      lg.poss += possessions(side.totals, other.totals);
      var team = save.teams.filter(function (t) { return t.id === side.teamId; })[0] || {};
      side.lines.forEach(function (l) {
        if (!(l.mp > 0)) return;                               // DNP / inactive: not a game played
        var p = save.players.filter(function (x) { return x.id === l.playerId; })[0] || {};
        var list = c.players[l.playerId] || (c.players[l.playerId] = []);
        var st = list.filter(function (r) { return r.seasonYear === year && r.competition === comp && r.teamId === side.teamId; })[0];
        if (!st) {
          st = { playerId: l.playerId, seasonYear: year, seasonLabel: Season.label(year), age: seasonAge(p.birthDate, year),
            teamId: side.teamId, teamAbbr: team.abbreviation || '—', position: p.position || null, competition: comp,
            firstDate: game.date || save.calendar.currentDate, g: 0, gs: 0, mp: 0 };
          if (Number.isInteger(p.jerseyNumber)) st.jersey = p.jerseyNumber;   // the number worn (scripts/jerseys.js)
          COUNT.forEach(function (k) { st[k] = 0; });
          list.push(st);
        }
        st.g += 1;
        if (l.started) st.gs += 1;
        st.mp += l.mp;
        COUNT.forEach(function (k) { st[k] += l[k]; });
        if (l.tf > 0) st.tf = (st.tf || 0) + l.tf;          // stints from before technicals were tracked have none
      });
    });
    c.games[game.id] = true;
    return { recorded: true };
  }

  function addAward(save, playerId, seasonYear, code) {
    var c = ensure(save);
    if (!AWARDS[code]) return false;
    var list = c.awards[playerId] || (c.awards[playerId] = []);
    if (list.some(function (a) { return a.seasonYear === seasonYear && a.code === code; })) return false;
    list.push({ seasonYear: seasonYear, code: code });
    return true;
  }

  /** Takes an award off a record (Commissioner Mode overrides). -> true when one was removed */
  function removeAward(save, playerId, seasonYear, code) {
    var c = ensure(save), list = c.awards[playerId];
    if (!list) return false;
    var n = list.length;
    c.awards[playerId] = list.filter(function (a) { return !(a.seasonYear === seasonYear && a.code === code); });
    return c.awards[playerId].length !== n;
  }

  /* --- formulas (full precision; rounding happens only on display) ----------- */

  function div(a, b) { return b > 0 && isFinite(a) ? a / b : null; }

  // Basic shooting and derived counting values
  function derive(t) {
    var twoP = t.fg - t.tp, twoPA = t.fga - t.tpa;
    return {
      trb: t.orb + t.drb, twoP: twoP, twoPA: twoPA,
      fgPct: div(t.fg, t.fga), tpPct: div(t.tp, t.tpa), twoPct: div(twoP, twoPA), ftPct: div(t.ft, t.fta),
      efg: div(t.fg + 0.5 * t.tp, t.fga),
      ts: div(t.pts, 2 * (t.fga + 0.44 * t.fta)),
      tpar: div(t.tpa, t.fga), ftr: div(t.fta, t.fga),
      tovPct: div(100 * t.tov, t.fga + 0.44 * t.fta + t.tov)
    };
  }

  /**
   * Team-context rates (Basketball-Reference glossary), aggregated over one
   * or more stints by summing numerators and denominators — never by
   * averaging rates.
   */
  function contextRates(stints, c) {
    var n = { orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, usg: 0 };
    var d = { orb: 0, drb: 0, trb: 0, ast: 0, stl: 0, blk: 0, usg: 0 };
    var ok = true;
    stints.forEach(function (s) {
      var ts = c.teams[s.seasonYear + '|' + s.competition + '|' + s.teamId];
      if (!ts || !(s.mp > 0) || !(ts.mp > 0)) { ok = false; return; }
      var T = ts.team, O = ts.opp, f = ts.mp / 5;
      var oppPoss = possessionsOne(O, T);
      n.orb += s.orb * f; d.orb += s.mp * (T.orb + O.drb);
      n.drb += s.drb * f; d.drb += s.mp * (T.drb + O.orb);
      n.trb += (s.orb + s.drb) * f; d.trb += s.mp * (T.orb + T.drb + O.orb + O.drb);
      n.ast += s.ast; d.ast += (s.mp / f) * T.fg - s.fg;
      n.stl += s.stl * f; d.stl += s.mp * oppPoss;
      n.blk += s.blk * f; d.blk += s.mp * (O.fga - O.tpa);
      n.usg += (s.fga + 0.44 * s.fta + s.tov) * f; d.usg += s.mp * (T.fga + 0.44 * T.fta + T.tov);
    });
    if (!ok) return null;
    var out = {};
    Object.keys(n).forEach(function (k) { var v = div(100 * n[k], d[k]); out[k] = v; });
    return out;
  }
  function possessionsOne(a, b) {
    var orbShare = (a.orb + b.drb) > 0 ? a.orb / (a.orb + b.drb) : 0;
    return a.fga + 0.4 * a.fta - 1.07 * orbShare * (a.fga - a.fg) + a.tov;
  }

  // Hollinger's unadjusted PER for one stint (Basketball-Reference formula)
  function uPER(s, ts, lg) {
    var L = lg.totals, T = ts.team;
    if (!(s.mp > 0) || !(L.fg > 0) || !(L.ft > 0) || !(L.pf > 0) || !(T.fg > 0)) return null;
    var lgTRB = L.orb + L.drb;
    if (!(lgTRB > 0)) return null;
    var factor = (2 / 3) - (0.5 * (L.ast / L.fg)) / (2 * (L.fg / L.ft));
    var vopDen = L.fga - L.orb + L.tov + 0.44 * L.fta;
    if (!(vopDen > 0)) return null;
    var VOP = L.pts / vopDen;
    var DRBp = (lgTRB - L.orb) / lgTRB;
    var tmAstFg = T.ast / T.fg;
    var trb = s.orb + s.drb;
    return (1 / s.mp) * (
      s.tp
      + (2 / 3) * s.ast
      + (2 - factor * tmAstFg) * s.fg
      + s.ft * 0.5 * (1 + (1 - tmAstFg) + (2 / 3) * tmAstFg)
      - VOP * s.tov
      - VOP * DRBp * (s.fga - s.fg)
      - VOP * 0.44 * (0.44 + 0.56 * DRBp) * (s.fta - s.ft)
      + VOP * (1 - DRBp) * (trb - s.orb)
      + VOP * DRBp * s.orb
      + VOP * s.stl
      + VOP * DRBp * s.blk
      - s.pf * ((L.ft / L.pf) - 0.44 * (L.fta / L.pf) * VOP)
    );
  }

  function teamPace(ts) {
    var tm = possessionsOne(ts.team, ts.opp), op = possessionsOne(ts.opp, ts.team);
    return ts.mp > 0 ? 48 * ((tm + op) / 2) / (ts.mp / 5) : null;
  }
  function leaguePace(lg) { return lg.mp > 0 ? 48 * lg.poss / (lg.mp / 5) : null; }

  // aPER for every stint of a league season, then the league's MP-weighted average (normalises to 15)
  var perCache = {};
  function leaguePER(c, seasonYear, comp) {
    var lgKey = seasonYear + '|' + comp;
    var lg = c.leagues[lgKey];
    if (!lg) return null;
    var stamp = lg.g + ':' + lg.mp;
    var cached = perCache[lgKey];
    if (cached && cached.stamp === stamp && cached.c === c) return cached;
    var lp = leaguePace(lg);
    var aper = {}, sum = 0, mins = 0;
    Object.keys(c.players).forEach(function (pid) {
      c.players[pid].forEach(function (s) {
        if (s.seasonYear !== seasonYear || s.competition !== comp) return;
        var ts = c.teams[seasonYear + '|' + comp + '|' + s.teamId];
        var u = ts ? uPER(s, ts, lg) : null;
        var tp = ts ? teamPace(ts) : null;
        if (u == null || !tp || !lp) return;
        var a = (lp / tp) * u;
        aper[pid + '|' + s.teamId] = a;
        sum += a * s.mp; mins += s.mp;
      });
    });
    var out = { stamp: stamp, c: c, aper: aper, lgAPER: mins > 0 ? sum / mins : null };
    perCache[lgKey] = out;
    return out;
  }

  function stintPER(c, s) {
    var L = leaguePER(c, s.seasonYear, s.competition);
    if (!L || !(L.lgAPER > 0)) return null;
    var a = L.aper[s.playerId + '|' + s.teamId];
    return a == null ? null : a * (15 / L.lgAPER);
  }

  // PER over several stints: minutes-weighted (PER is a per-minute rating)
  function aggregatePER(c, stints) {
    var sum = 0, mins = 0;
    for (var i = 0; i < stints.length; i++) {
      var v = stintPER(c, stints[i]);
      if (v == null) return null;
      sum += v * stints[i].mp; mins += stints[i].mp;
    }
    return div(sum, mins);
  }

  /* --- Win Shares, Box Plus/Minus, VORP --------------------------------------------
     Win Shares (basketball-reference.com/about/ws.html, 1973-74 to present):
       OWS = (PProd − 0.92 × lgPts/Poss × TotPoss) / MPPW
       DWS = (MP / TmMP) × TmPoss × (1.08 × lgPts/Poss − DRtg / 100) / MPPW
       MPPW (marginal points per win) = 0.32 × lgPPG × (TmPace / lgPace)
       PProd, TotPoss and DRtg are Dean Oliver's, exactly as basketball-reference.com/about/ratings.html
       gives them (oliverOffense / oliverDefense).
     Box Plus/Minus 2.0 (basketball-reference.com/about/bpm2.html):
       per 100 team possessions while on the floor: adjusted PTS, 3PM, AST, TOV, ORB, DRB, STL, BLK,
       PF, FGA, FTA × the published coefficients, interpolated by estimated position (AST, ORB, DRB,
       STL, BLK; OBPM also TOV) and offensive role (FGA, FTA), + position and role constants, + one
       team constant so the team's minute-weighted BPM equals its rating (net rating + 0.175 × average
       lead). OBPM the same way against the team's offensive rating vs. the league; DBPM = BPM − OBPM.
       Where the page gives no exact formula, the choices are documented in bpmTeam() below.
     VORP = (BPM + 2.0) × (MP / (TmMP / 5)) × (Tm G / 82)
     Game length: every input is a per-possession or per-minute rate or a share of the team's own
     minutes, so custom quarter lengths need no rescaling; WS/48 is per 48 minutes played, and
     VORP's team-games / 82 normalisation is Basketball-Reference's (shorter seasons give less VORP,
     as they do there for 66-game seasons). */

  // Oliver's individual Points Produced and Total Possessions (ratings.html)
  function oliverOffense(s, T, O) {
    if (!(s.mp > 0) || !(T.fga > 0) || !(T.fg > 0) || !(T.fta > 0) || !(T.mp > 0)) return null;
    var MP = s.mp, TMP = T.mp, FGA = s.fga, FGM = s.fg, FTA = s.fta, FTM = s.ft;
    var tmTRBopp = O.orb + O.drb;
    var qAST = ((MP / (TMP / 5)) * (1.14 * ((T.ast - s.ast) / T.fg))) +
      ((((T.ast / TMP) * MP * 5 - s.ast) / ((T.fg / TMP) * MP * 5 - FGM)) * (1 - (MP / (TMP / 5))));
    if (!isFinite(qAST)) qAST = 0;
    var fgEff = FGA > 0 ? (s.pts - FTM) / (2 * FGA) : 0;
    var FG_Part = FGA > 0 ? FGM * (1 - 0.5 * fgEff * qAST) : 0;
    var astDen = 2 * (T.fga - FGA);
    var AST_Part = astDen > 0 ? 0.5 * (((T.pts - T.ft) - (s.pts - FTM)) / astDen) * s.ast : 0;
    var FT_Part = FTA > 0 ? (1 - Math.pow(1 - (FTM / FTA), 2)) * 0.4 * FTA : 0;
    var Team_Scoring_Poss = T.fg + (1 - Math.pow(1 - (T.ft / T.fta), 2)) * T.fta * 0.4;
    var orbDen = T.orb + (tmTRBopp - O.orb);
    var Team_ORB_pct = orbDen > 0 ? T.orb / orbDen : 0;
    var Team_Play_pct = Team_Scoring_Poss / (T.fga + T.fta * 0.4 + T.tov);
    var wDen = (1 - Team_ORB_pct) * Team_Play_pct + Team_ORB_pct * (1 - Team_Play_pct);
    var Team_ORB_Weight = wDen > 0 ? ((1 - Team_ORB_pct) * Team_Play_pct) / wDen : 0;
    var ORB_Part = s.orb * Team_ORB_Weight * Team_Play_pct;
    var orbFactor = 1 - (T.orb / Team_Scoring_Poss) * Team_ORB_Weight * Team_Play_pct;
    var ScPoss = (FG_Part + AST_Part + FT_Part) * orbFactor + ORB_Part;
    var FGxPoss = (FGA - FGM) * (1 - 1.07 * Team_ORB_pct);
    var FTxPoss = FTA > 0 ? Math.pow(1 - (FTM / FTA), 2) * 0.4 * FTA : 0;
    var TotPoss = ScPoss + FGxPoss + FTxPoss + s.tov;
    var PProd_FG_Part = FGA > 0 ? 2 * (FGM + 0.5 * s.tp) * (1 - 0.5 * fgEff * qAST) : 0;
    var astShotDen = T.fg - FGM;
    var PProd_AST_Part = astShotDen > 0 && astDen > 0
      ? 2 * ((T.fg - FGM + 0.5 * (T.tp - s.tp)) / astShotDen) * 0.5 * (((T.pts - T.ft) - (s.pts - FTM)) / astDen) * s.ast : 0;
    var PProd_ORB_Part = s.orb * Team_ORB_Weight * Team_Play_pct * (T.pts / Team_Scoring_Poss);
    var PProd = (PProd_FG_Part + PProd_AST_Part + FTM) * orbFactor + PProd_ORB_Part;
    if (!isFinite(PProd) || !isFinite(TotPoss)) return null;
    return { pprod: PProd, poss: TotPoss, ortg: TotPoss > 0 ? 100 * PProd / TotPoss : null };
  }

  // Oliver's individual Stops and Defensive Rating (ratings.html)
  function oliverDefense(s, T, O, tmPoss) {
    if (!(s.mp > 0) || !(T.mp > 0) || !(O.fga > 0) || !(T.pf > 0) || !(tmPoss > 0)) return null;
    var DOR = (O.orb + T.drb) > 0 ? O.orb / (O.orb + T.drb) : 0;
    var DFG = O.fg / O.fga;
    var fmDen = DFG * (1 - DOR) + (1 - DFG) * DOR;
    var FMwt = fmDen > 0 ? (DFG * (1 - DOR)) / fmDen : 0;
    var Stops1 = s.stl + s.blk * FMwt * (1 - 1.07 * DOR) + s.drb * (1 - FMwt);
    var oppFtMiss = O.fta > 0 ? 0.4 * O.fta * Math.pow(1 - (O.ft / O.fta), 2) : 0;
    var Stops2 = (((O.fga - O.fg - T.blk) / T.mp) * FMwt * (1 - 1.07 * DOR) + ((O.tov - T.stl) / T.mp)) * s.mp + (s.pf / T.pf) * oppFtMiss;
    var Stops = Stops1 + Stops2;
    var StopPct = (Stops * T.mp) / (tmPoss * s.mp);                    // Opponent_MP = Team_MP
    var TeamDRtg = 100 * (O.pts / tmPoss);
    var oppScPoss = O.fg + (O.fta > 0 ? (1 - Math.pow(1 - (O.ft / O.fta), 2)) * O.fta * 0.4 : 0);
    if (!(oppScPoss > 0)) return null;
    var DPtsPerScPoss = O.pts / oppScPoss;
    var DRtg = TeamDRtg + 0.2 * (100 * DPtsPerScPoss * (1 - StopPct) - TeamDRtg);
    return isFinite(DRtg) ? { stops: Stops, stopPct: StopPct, drtg: DRtg } : null;
  }

  /**
   * Score margin integrated over game time, from a finished engine state's events
   * (BPM's average-lead adjustment). -> { sec, margin: [away, home] } (point-seconds) or null
   */
  function leadFromState(st) {
    if (!st || !st.done || !Array.isArray(st.events) || !st.rules) return null;
    var R = st.rules, reg = R.periods || 4;
    function elapsed(e) {
      var p = e.p || 1, before = Math.min(p - 1, reg) * R.periodSec + Math.max(0, p - 1 - reg) * R.otSec;
      var len = p > reg ? R.otSec : R.periodSec;
      return before + Math.max(0, len - (e.c || 0) / 10);
    }
    var t0 = 0, a = 0, h = 0, sum = 0;
    st.events.forEach(function (e) {
      if (typeof e.a !== 'number' || typeof e.h !== 'number' || typeof e.p !== 'number' || e.p < 1) return;
      var t = elapsed(e);
      if (t > t0) { sum += (a - h) * (t - t0); t0 = t; }
      a = e.a; h = e.h;
    });
    var end = reg * R.periodSec + Math.max(0, st.period - reg) * R.otSec;
    if (end > t0) sum += (a - h) * (end - t0);
    return end > 0 ? { sec: end, margin: [sum, -sum] } : null;
  }

  // Win Shares parts from season inputs (ws.html); exported for verification against its examples
  function marginalPointsPerWin(lgPPG, tmPace, lgPace) { return 0.32 * lgPPG * (tmPace / lgPace); }
  function offensiveWinShares(pprod, totPoss, lgPPP, mppw) { return (pprod - 0.92 * lgPPP * totPoss) / mppw; }
  function defensiveWinShares(mp, tmMP, tmDefPoss, lgPPP, drtg, mppw) { return (mp / tmMP) * tmDefPoss * (1.08 * lgPPP - drtg / 100) / mppw; }

  // OWS / DWS of one stint, or null when the season context can't support them
  function stintWS(c, s) {
    var ts = c.teams[s.seasonYear + '|' + s.competition + '|' + s.teamId], lg = c.leagues[s.seasonYear + '|' + s.competition];
    if (!ts || !lg || !(ts.mp > 0) || !(lg.poss > 0) || !(lg.g > 0) || !(s.mp > 0)) return null;
    var T = Object.assign({ mp: ts.mp }, ts.team), O = Object.assign({ mp: ts.mp }, ts.opp);
    var tmPoss = possessions(ts.team, ts.opp);
    var tp = teamPace(ts), lp = leaguePace(lg);
    if (!(tmPoss > 0) || !(tp > 0) || !(lp > 0)) return null;
    var lgPPP = lg.totals.pts / lg.poss, lgPPG = lg.totals.pts / lg.g;
    var mppw = marginalPointsPerWin(lgPPG, tp, lp);
    var off = oliverOffense(s, T, O), def = oliverDefense(s, T, O, tmPoss);
    if (!off || !def || !(mppw > 0)) return null;
    return { ows: offensiveWinShares(off.pprod, off.poss, lgPPP, mppw), dws: defensiveWinShares(s.mp, ts.mp, tmPoss, lgPPP, def.drtg, mppw) };
  }

  /* BPM 2.0 coefficients: [position/role 1 value, position/role 5 value] (bpm2.html) */
  var BPM_COEF = {
    bpm:  { pts: [0.860, 0.860], tp: [0.389, 0.389], ast: [0.580, 1.034], tov: [-0.964, -0.964], orb: [0.613, 0.181], drb: [0.116, 0.181],
            stl: [1.369, 1.008], blk: [1.327, 0.703], pf: [-0.367, -0.367], fga: [-0.560, -0.780], fta: [-0.246, -0.343], posConst: -0.818, roleConst: -2.774 },
    obpm: { pts: [0.605, 0.605], tp: [0.477, 0.477], ast: [0.476, 0.476], tov: [-0.579, -0.882], orb: [0.606, 0.422], drb: [-0.112, 0.103],
            stl: [0.177, 0.294], blk: [0.725, 0.097], pf: [-0.439, -0.439], fga: [-0.330, -0.472], fta: [-0.145, -0.208], posConst: -1.698, roleConst: -0.860 }
  };
  var ROLE_KEYS = { fga: 1, fta: 1 };          // interpolated by offensive role; the rest by position
  var POS_NUM = { PG: 1, SG: 2, SF: 3, PF: 4, C: 5 };
  var BPM_PRIOR_MIN = 50, ADJ_PTS_BASE = 1.0, THRESH_BELOW = 0.33, LEAD_EFFECT = 0.35 / 2;
  function lerp(c, x) { return c[0] + (c[1] - c[0]) * (x - 1) / 4; }
  function clamp15(x) { return Math.max(1, Math.min(5, x)); }
  // position constant: full value at 1, linear to 0 at 3, 0 above; role constant: −v at 1, 0 at 3, +v at 5
  function bpmPosConst(v, pos) { return pos < 3 ? v * (3 - pos) / 2 : 0; }
  function bpmRoleConst(v, role) { return v * (3 - role) / 2; }
  // the team-average shift to 3.0, repeated because of the [1, 5] clamp
  function centre(vals, w) {
    for (var it = 0; it < 20; it++) {
      var sw = 0, sv = 0;
      vals.forEach(function (v, i) { sw += w[i]; sv += v * w[i]; });
      var shift = sw > 0 ? 3 - sv / sw : 0;
      if (Math.abs(shift) < 1e-9) break;
      vals = vals.map(function (v) { return clamp15(v + shift); });
    }
    return vals;
  }
  // Raw BPM / OBPM of one player line (per-100 stats, position, role)
  function rawBPM(kind, x, pos, role) {
    var C = BPM_COEF[kind], sum = 0;
    ['pts', 'tp', 'ast', 'tov', 'orb', 'drb', 'stl', 'blk', 'pf', 'fga', 'fta'].forEach(function (k) { sum += lerp(C[k], ROLE_KEYS[k] ? role : pos) * x[k]; });
    return sum + bpmPosConst(C.posConst, pos) + bpmRoleConst(C.roleConst, role);
  }
  function vorpOf(bpm, mpShare, teamGames) { return (bpm + 2.0) * mpShare * (teamGames / 82); }

  /**
   * BPM / OBPM for every player of one team-season (cached per league state).
   * Choices where bpm2.html gives no exact formula (documented):
   *  · "%" inputs = the player's share of the team stat while on the floor: x / (Tm x × MP / (Tm MP / 5)).
   *  · %ThresholdPts = threshold points / the team's threshold points while on the floor, with
   *    threshold points = PTS − TSA × (Tm PTS/TSA − 0.33) and TSA = FGA + 0.44 × FTA.
   *  · Adjusted points: PTS + TSA × (1.00 − Tm PTS/TSA), the "constant points per adjusted shot attempt"
   *    that brings the team to a 1.00 points/TSA baseline (fits the page's LeBron 2017 34.9 → 30.4).
   *  · Team rating = net points per 100 possessions (not schedule-adjusted; HDSRS (srs.js) is the schedule-adjusted rating, not used here so these stats stay as they were)
   *    + 0.175 × average lead. OBPM's rating = offensive points per 100 vs. the league + half the lead term.
   *  · Average lead is measured from the play-by-play of games that recorded it (0 when none did).
   */
  var bpmCache = {};
  function bpmTeam(c, year, comp, teamId) {
    var key = year + '|' + comp + '|' + teamId, ts = c.teams[key], lg = c.leagues[year + '|' + comp];
    if (!ts || !lg) return null;
    var stamp = ts.g + ':' + ts.mp + ':' + lg.g;
    var hit = bpmCache[key];
    if (hit && hit.stamp === stamp && hit.c === c) return hit.out;
    var T = ts.team, O = ts.opp, tmPoss = possessions(T, O), f5 = ts.mp / 5;
    var tmTSA = T.fga + 0.44 * T.fta;
    var out = null;
    if (tmPoss > 0 && f5 > 0 && tmTSA > 0 && lg.poss > 0) {
      var tmPPTSA = T.pts / tmTSA, thrLevel = tmPPTSA - THRESH_BELOW, tmThresh = T.pts - tmTSA * thrLevel;
      var tmTRB = T.orb + T.drb;
      var list = [];
      Object.keys(c.players).forEach(function (pid) {
        c.players[pid].forEach(function (s) { if (s.seasonYear === year && s.competition === comp && s.teamId === teamId && s.mp > 0) list.push(s); });
      });
      var w = list.map(function (s) { return s.mp / f5; });                 // share of the team's minutes (sums to 5)
      function share(x, tx, i) { return tx > 0 ? x / (tx * w[i]) : 0; }
      var pos = list.map(function (s, i) {
        var est = 2.130 + 8.668 * share(s.orb + s.drb, tmTRB, i) - 2.486 * share(s.stl, T.stl, i) + 0.992 * share(s.pf, T.pf, i)
          - 3.536 * share(s.ast, T.ast, i) + 1.667 * share(s.blk, T.blk, i);
        var listed = POS_NUM[s.position] || 3;
        return clamp15((est * s.mp + listed * BPM_PRIOR_MIN) / (s.mp + BPM_PRIOR_MIN));
      });
      var role = list.map(function (s, i) {
        var tsa = s.fga + 0.44 * s.fta, thresh = s.pts - tsa * thrLevel;
        var est = 6.00 - 6.642 * share(s.ast, T.ast, i) - 8.544 * share(thresh, tmThresh, i);
        return clamp15((est * s.mp + 4.0 * BPM_PRIOR_MIN) / (s.mp + BPM_PRIOR_MIN));
      });
      pos = centre(pos, list.map(function (s) { return s.mp; }));
      role = centre(role, list.map(function (s) { return s.mp; }));
      var per100 = list.map(function (s, i) {
        var k = 100 / (tmPoss * w[i]), tsa = s.fga + 0.44 * s.fta;
        return { pts: (s.pts + tsa * (ADJ_PTS_BASE - tmPPTSA)) * k, tp: s.tp * k, ast: s.ast * k, tov: s.tov * k, orb: s.orb * k, drb: s.drb * k,
          stl: s.stl * k, blk: s.blk * k, pf: s.pf * k, fga: s.fga * k, fta: s.fta * k };
      });
      var rawB = per100.map(function (x, i) { return rawBPM('bpm', x, pos[i], role[i]); });
      var rawO = per100.map(function (x, i) { return rawBPM('obpm', x, pos[i], role[i]); });
      var lead = ts.lead && ts.lead.sec > 0 ? ts.lead.sum / ts.lead.sec : 0;      // average lead (points)
      var rating = 100 * (T.pts - O.pts) / tmPoss + LEAD_EFFECT * lead;
      var oRating = 100 * T.pts / tmPoss - 100 * lg.totals.pts / lg.poss + LEAD_EFFECT * lead / 2;
      var sw = w.reduce(function (a, b) { return a + b; }, 0);
      var adjB = sw > 0 ? (rating - rawB.reduce(function (a, v, i) { return a + v * w[i]; }, 0)) / sw : 0;
      var adjO = sw > 0 ? (oRating - rawO.reduce(function (a, v, i) { return a + v * w[i]; }, 0)) / sw : 0;
      out = { players: {}, rating: rating, oRating: oRating, adj: adjB, adjO: adjO, lead: lead, games: ts.g };
      list.forEach(function (s, i) {
        var b = rawB[i] + adjB, o = rawO[i] + adjO;
        // VORP's "% of team possessions played" = share of the team's minutes (bpm2.html's own example)
        out.players[s.playerId] = { bpm: b, obpm: o, dbpm: b - o, pos: pos[i], role: role[i], raw: rawB[i], vorp: vorpOf(b, s.mp / f5, ts.g) };
      });
    }
    bpmCache[key] = { stamp: stamp, c: c, out: out };
    return out;
  }
  function stintBPM(c, s) {
    var t = bpmTeam(c, s.seasonYear, s.competition, s.teamId);
    return t && t.players[s.playerId] ? t.players[s.playerId] : null;
  }

  // Over several stints: WS and VORP add up; BPM, OBPM, DBPM are minutes-weighted (per-possession ratings)
  function aggregateValue(c, stints) {
    var ows = 0, dws = 0, vorp = 0, b = 0, o = 0, mins = 0, wsOk = true, bpmOk = true;
    stints.forEach(function (s) {
      var ws = stintWS(c, s), bp = stintBPM(c, s);
      if (ws) { ows += ws.ows; dws += ws.dws; } else wsOk = false;
      if (bp) { b += bp.bpm * s.mp; o += bp.obpm * s.mp; vorp += bp.vorp; mins += s.mp; } else bpmOk = false;
    });
    var mp = stints.reduce(function (a, s) { return a + s.mp; }, 0);
    var out = { ows: null, dws: null, ws: null, ws48: null, obpm: null, dbpm: null, bpm: null, vorp: null };
    if (wsOk && stints.length) { out.ows = ows; out.dws = dws; out.ws = ows + dws; out.ws48 = mp > 0 ? (ows + dws) / mp * 48 : null; }
    if (bpmOk && mins > 0) { out.bpm = b / mins; out.obpm = o / mins; out.dbpm = out.bpm - out.obpm; out.vorp = vorp; }
    return out;
  }

  /* --- lines & tables -------------------------------------------------------- */

  function sum(stints) {
    var t = { g: 0, gs: 0, mp: 0 };
    COUNT.forEach(function (k) { t[k] = 0; });
    stints.forEach(function (s) { t.g += s.g; t.gs += s.gs; t.mp += s.mp; COUNT.forEach(function (k) { t[k] += s[k]; }); });
    t.tf = stints.reduce(function (a, s) { return a + (s.tf || 0); }, 0);   // technical fouls (no stint field = none called)
    return t;
  }

  // Every displayed value of a line (one stint, a combined season or a career)
  function line(c, stints) {
    var t = sum(stints);
    var d = derive(t);
    var ctx = contextRates(stints, c);
    var val = aggregateValue(c, stints);
    return {
      totals: t, derived: d,
      perGame: perScale(t, t.g, 1), per36: perScale(t, t.mp, 36),
      advanced: {
        per: aggregatePER(c, stints),
        ts: d.ts, tpar: d.tpar, ftr: d.ftr,
        orbPct: ctx && ctx.orb, drbPct: ctx && ctx.drb, trbPct: ctx && ctx.trb,
        astPct: ctx && ctx.ast, stlPct: ctx && ctx.stl, blkPct: ctx && ctx.blk,
        tovPct: d.tovPct, usgPct: ctx && ctx.usg,
        // Win Shares, Box Plus/Minus, VORP (see the section above); null only when the season context can't support them
        ows: val.ows, dws: val.dws, ws: val.ws, ws48: val.ws48, obpm: val.obpm, dbpm: val.dbpm, bpm: val.bpm, vorp: val.vorp
      }
    };
  }

  function perScale(t, denom, k) {
    var o = {};
    ['fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'ast', 'stl', 'blk', 'tov', 'pf', 'pts'].forEach(function (f) { o[f] = denom > 0 ? t[f] / denom * k : null; });
    o.trb = denom > 0 ? (t.orb + t.drb) / denom * k : null;
    o.twoP = denom > 0 ? (t.fg - t.tp) / denom * k : null;
    o.twoPA = denom > 0 ? (t.fga - t.tpa) / denom * k : null;
    o.mp = t.g > 0 ? t.mp / t.g : null;            // per-game minutes (per-36 tables show total MP)
    return o;
  }

  var UNAVAILABLE = {
    ows: 'Offensive Win Shares', dws: 'Defensive Win Shares', ws: 'Win Shares', ws48: 'Win Shares per 48 minutes',
    obpm: 'Offensive Box Plus/Minus', dbpm: 'Defensive Box Plus/Minus', bpm: 'Box Plus/Minus', vorp: 'Value Over Replacement Player'
  };

  /**
   * Rows for a player's tables in one competition.
   * @returns { rows: [{ kind: 'season'|'combined'|'split'|'career'|'franchise', seasonYear, label, age,
   *                    team, teamId, position, awards[], current, line, group }], hasData }
   */
  function playerRows(save, playerId, competition) {
    var c = ensure(save);
    var stints = (c.players[playerId] || []).filter(function (s) { return s.competition === competition; });
    var awards = (c.awards[playerId] || []);
    var rows = [];
    var years = [];
    stints.forEach(function (s) { if (years.indexOf(s.seasonYear) === -1) years.push(s.seasonYear); });
    years.sort(function (a, b) { return a - b; });
    years.forEach(function (y) {
      var ss = stints.filter(function (s) { return s.seasonYear === y; })
        .sort(function (a, b) { return Season.compareDates(a.firstDate, b.firstDate); });
      var aw = competition === 'preseason' ? [] : awards.filter(function (a) { return a.seasonYear === y; }).map(function (a) { return a.code; });
      var base = { seasonYear: y, label: ss[0].seasonLabel, age: ss[0].age, position: ss[ss.length - 1].position, current: y === save.calendar.seasonYear, group: y };
      if (ss.length === 1) {
        rows.push(Object.assign({ kind: 'season', team: ss[0].teamAbbr, teamId: ss[0].teamId, awards: aw, line: line(c, ss) }, base));
      } else {
        rows.push(Object.assign({ kind: 'combined', team: ss.length + 'TM', teamId: null, awards: aw, line: line(c, ss),
          teamNote: ss.map(function (s) { return s.teamAbbr; }).join(', ') }, base));
        ss.forEach(function (s) {
          rows.push(Object.assign({}, base, { kind: 'split', team: s.teamAbbr, teamId: s.teamId, awards: [], line: line(c, [s]) }));
        });
      }
    });
    var hasData = stints.length > 0;
    if (hasData) {
      rows.push({ kind: 'career', label: 'Career', line: line(c, stints), awards: [], group: Infinity });
      var franchises = [];
      stints.forEach(function (s) { if (franchises.indexOf(s.teamId) === -1) franchises.push(s.teamId); });
      if (franchises.length > 1) {
        franchises.forEach(function (fid) {
          var fs = stints.filter(function (s) { return s.teamId === fid; });
          var latest = fs.slice().sort(function (a, b) { return b.seasonYear - a.seasonYear; })[0];
          rows.push({ kind: 'franchise', label: latest.teamAbbr + ' career', team: latest.teamAbbr, teamId: fid,
            line: line(c, fs), awards: [], group: Infinity, seasons: fs.length });
        });
      }
    }
    return { rows: rows, hasData: hasData };
  }

  /* --- league leaders (with qualification) ---------------------------------- */

  // Basketball-Reference minimums (82-game basis), scaled to games played so far
  var QUALIFY = { games: 58 / 82, fg: 300, tp: 82, ft: 125, mp: 1500 };

  // Every qualified value by leader key ('pg.pts', 'pct.fg', 'adv.ws' …): { key: [ { pid, v } ] },
  // unsorted. The one qualification rule for leaders (league leaders, leaderboards). With teamId,
  // only stints with that franchise count (its season records); the minimums stay the league's.
  function qualifiedValues(save, seasonYear, competition, teamId) {
    var c = ensure(save);
    var teamGames = Object.keys(c.teams).filter(function (k) { return k.indexOf(seasonYear + '|' + competition + '|') === 0; })
      .map(function (k) { return c.teams[k].g; });
    var maxG = teamGames.length ? Math.max.apply(null, teamGames) : 0;
    if (!maxG) return {};
    var scale = maxG / 82;
    var lines = Object.keys(c.players).map(function (pid) {
      var ss = c.players[pid].filter(function (s) { return s.seasonYear === seasonYear && s.competition === competition && (!teamId || s.teamId === teamId); });
      return ss.length ? { pid: pid, line: line(c, ss) } : null;
    }).filter(Boolean);
    var out = {};
    lines.forEach(function (x) {
      var t = x.line.totals, pg = x.line.perGame, d = x.line.derived, a = x.line.advanced;
      var gOk = t.g >= Math.ceil(QUALIFY.games * maxG);
      function c2(key, v, ok) {
        if (v == null || !ok || !isFinite(v)) return;
        (out[key] = out[key] || []).push({ pid: x.pid, v: v });
      }
      ['pts', 'trb', 'ast', 'stl', 'blk', 'fg', 'fga', 'tp', 'tpa', 'ft', 'fta', 'orb', 'drb', 'mp'].forEach(function (k) {
        c2('pg.' + k, k === 'trb' ? pg.trb : pg[k], gOk);
        c2('tot.' + k, k === 'trb' ? d.trb : t[k], true);
      });
      c2('pct.fg', d.fgPct, t.fg >= QUALIFY.fg * scale);
      c2('pct.tp', d.tpPct, t.tp >= QUALIFY.tp * scale);
      c2('pct.ft', d.ftPct, t.ft >= QUALIFY.ft * scale);
      c2('pct.efg', d.efg, t.fg >= QUALIFY.fg * scale);
      c2('pct.twoP', d.twoPct, t.fg >= QUALIFY.fg * scale);
      var mpOk = t.mp >= QUALIFY.mp * scale;
      ['per', 'ts', 'orbPct', 'drbPct', 'trbPct', 'astPct', 'stlPct', 'blkPct', 'usgPct'].forEach(function (k) { c2('adv.' + k, a[k], mpOk); });
      ['ows', 'dws', 'ws', 'vorp'].forEach(function (k) { c2('adv.' + k, a[k], true); });                 // totals: no minimum
      ['ws48', 'obpm', 'dbpm', 'bpm'].forEach(function (k) { c2('adv.' + k, a[k], mpOk); });          // rates: the minutes minimum
    });
    return out;
  }

  function leagueLeaders(save, seasonYear, competition) {
    var all = qualifiedValues(save, seasonYear, competition), out = {};
    Object.keys(all).forEach(function (k) {
      var best = null;
      all[k].forEach(function (x) {
        if (!(x.v > 0)) return;                              // nobody "leads" with zero
        if (!best || x.v > best.v + 1e-12) best = { v: x.v, pids: [x.pid] };
        else if (Math.abs(x.v - best.v) <= 1e-12) best.pids.push(x.pid);
      });
      if (best) out[k] = best.pids;
    });
    return out;
  }

  // Top n qualified values for one leader key, best first (ties keep a shared rank)
  function leaderboard(save, seasonYear, competition, key, n) {
    var list = (qualifiedValues(save, seasonYear, competition)[key] || []).filter(function (x) { return x.v > 0; })
      .sort(function (a, b) { return b.v - a.v || (a.pid < b.pid ? -1 : 1); });
    list.forEach(function (x, i) { x.rank = i && Math.abs(list[i - 1].v - x.v) <= 1e-12 ? list[i - 1].rank : i + 1; });
    return n ? list.filter(function (x, i) { return i < n || x.rank === list[n - 1].rank; }) : list;
  }

  /* --- validation ------------------------------------------------------------- */

  function isValid(save) {
    var c = save.careerStats;
    if (c === undefined) return true;
    if (!c || typeof c.games !== 'object' || typeof c.players !== 'object' || typeof c.teams !== 'object' || typeof c.leagues !== 'object' || typeof c.awards !== 'object') return false;
    return Object.keys(c.players).every(function (pid) {
      return Array.isArray(c.players[pid]) && c.players[pid].every(function (s) {
        return s && s.playerId === pid && Number.isInteger(s.seasonYear) && COMPETITIONS.indexOf(s.competition) !== -1 &&
          Number.isInteger(s.g) && s.g >= 0 && Number.isInteger(s.gs) && s.gs <= s.g && s.mp >= 0 &&
          COUNT.every(function (k) { return Number.isInteger(s[k]) && s[k] >= 0; }) && (s.tf === undefined || (Number.isInteger(s.tf) && s.tf >= 0)) &&
          s.fg <= s.fga && s.tp <= s.tpa && s.tp <= s.fg && s.ft <= s.fta &&
          s.pts === 2 * (s.fg - s.tp) + 3 * s.tp + s.ft;
      });
    }) && Object.keys(c.awards).every(function (pid) {
      return Array.isArray(c.awards[pid]) && c.awards[pid].every(function (a) { return a && Number.isInteger(a.seasonYear) && AWARDS[a.code]; });
    });
  }

  return {
    oliverOffense: oliverOffense, oliverDefense: oliverDefense, marginalPointsPerWin: marginalPointsPerWin,
    offensiveWinShares: offensiveWinShares, defensiveWinShares: defensiveWinShares, rawBPM: rawBPM, bpmPosConst: bpmPosConst,
    bpmRoleConst: bpmRoleConst, vorpOf: vorpOf, bpmTeam: bpmTeam, stintWS: stintWS, leadFromState: leadFromState, BPM_COEF: BPM_COEF,
    COUNT: COUNT, COMPETITIONS: COMPETITIONS, COMP_LABELS: COMP_LABELS, AWARDS: AWARDS, UNAVAILABLE: UNAVAILABLE, QUALIFY: QUALIFY,
    ensure: ensure, recordGame: recordGame, addAward: addAward, removeAward: removeAward, seasonAge: seasonAge,
    derive: derive, possessions: possessions, contextRates: contextRates, uPER: uPER,
    line: line, playerRows: playerRows, qualifiedValues: qualifiedValues, leagueLeaders: leagueLeaders, leaderboard: leaderboard, isValid: isValid
  };
});
