/* ==========================================================================
   HOOPS DYNASTY — All-Star Weekend
   Friday:   Rising Stars Challenge (Rookies vs. Sophomores)  — engine game
   Saturday: Skills Challenge · 3-Point Contest · Slam Dunk Contest
   Sunday:   All-Star Game                                    — engine game

   All-Star Game selection (Settings › All-Star: HDAllStarRules game keys):
     timeline   voting opens CONFIG.votingDays before the announcement (not
                before opening night), the first returns halfway (news: each
                pool's fan-vote leader), rosters announced CONFIG.announceDays
                before the weekend and then frozen; until then voting() shows
                live returns from today's numbers and nothing is saved
     performance  this season's regular-season numbers only (HDAwards
                playerContext / poolStats): production, efficiency weighted
                by shot volume, PER, Win Shares, BPM, minutes, team results;
                shrunk for small samples; candidates need CONFIG.sample games
                (a share of the games teams have played) and minutes, looser
                when too few qualify; ratings only fill in before any games
     the vote   fans (performance first; career accomplishments, market size
                and franchise fan hype — real save data, never invented
                popularity), players and media each rank the candidates;
                the score is 50% fan rank + 25% player + 25% media (lower is
                better). Only ranks and the weighted score are shown and
                stored — there are no invented vote counts
     starters   by the vote: two backcourt + three frontcourt per team
     reserves   the coaches' vote (performance + a little team success),
                position quotas then wildcards, skipping players already
                ruled out of the game
     pools      By Conference: each conference votes for its own team (named
                from the league's conference names). Team Captains / Balanced
                / Random: one league-wide vote for 10 starters and the
                reserves, then split — captains (the top two vote-getters)
                snake-draft by merit and position ("Team <last name>"),
                Balanced evens out performance, scoring, playmaking, defense
                and positions, Random is a seeded shuffle that keeps a
                playable five ("Team Red" / "Team Blue"). When the league's
                conferences can't supply two teams, Balanced is used and the
                reason recorded (formatNote)
     coaches    the head coach of the best record in each conference (or the
                two best league-wide); with 'prevent', last season's All-Star
                coaches are passed over when anyone else is eligible
     withdrawals a selected player out injured on game day (or off every
                roster) withdraws but keeps the selection; the replacement
                (coaches' order, same pool, same position group when
                possible) joins the reserves, and a withdrawn starter's spot
                goes to the team's best-voted reserve; checked daily until the
                game (news: "X will miss the All-Star Game due to injury. Y
                has been named as his replacement.")
     a first career selection is only claimed when the league's records
     cover the player's whole career

   rosters = { version: 2, chosenOn, format, note, roster,
     votes: { date, pools: [{ key, name, rows: [{ id, teamId, pos, fanRank, playerRank, mediaRank, score, rank }] }] },
     teams: [{ key, name, abbr, color, conference, captainId, coach: { coachId, teamId, name, record }, starters, reserves }],
     selections: [{ playerId, team, role: 'starter' | 'reserve' | 'replacement', for?, teamId, first }],
     withdrawals: [{ playerId, team, date, reason, injury, replacementId, promotedId }],
     rising, three, dunk, skills }
   Older records (east / west id lists, starters first) are upgraded by
   upgradeRosters (dynasty migration 64 -> 65).

   The games use the one game engine with exhibition settings: the All-Star
   Game's quarter / overtime length (the league's Game Rules unless
   overridden), defensive intensity (pace and effort) and injury risk (off by
   default; on = a reduced share of the regular-season in-game rate) come
   from HDAllStarRules.gameRules; nobody fouls out; playing time is balanced
   (starters a little more). Nothing here counts toward season or career
   stats, standings or records; fatigue follows actual minutes (HDEnergy).
   MVP (when on): the best Game Score (HDAwards.gameScore) plus
   CONFIG.mvpWinBonus for the winning team, recorded on the career
   (ASMVP) and in the news. Contests are simulated from the relevant ratings
   and tendencies.

   save.allStar = { version, seasons: { Y: { host, rosters, results: { key: result } } } }

   Host city (scripts/all-star-rules.js chooseHost): chosen when the season's
   schedule is generated (assignHost, called by HDSchedule.generateSeason),
   stored as host = { teamId, city, arena, mode, fallback?, chosenOn } and
   announced once in the news. Records made before host cities have none ("—").
   The event days come from the season's stored calendar (HDSchedule.keyDates):
   the weekend's internal day keys stay friday / saturday / sunday (Rising
   Stars / competitions / All-Star Game) whatever weekday they fall on.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? { engine: require('./game-engine.js'), log: require('./game-log.js'), schedule: require('./schedule.js'), season: require('./season.js'), news: require('./news.js'), rules: require('./all-star-rules.js') }
      : { engine: root.HDEngine, log: root.HDGameLog, schedule: root.HDSchedule, season: root.HDSeason, news: root.HDNews, rules: root.HDAllStarRules };
  });
  if (node) module.exports = api;
  else root.HDAllStar = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var EVENTS = [
    { key: 'rising', kind: 'game', day: 'friday', name: 'Rising Stars Challenge' },
    { key: 'skills', kind: 'contest', day: 'saturday', name: 'Skills Challenge' },
    { key: 'three', kind: 'contest', day: 'saturday', name: '3-Point Contest' },
    { key: 'dunk', kind: 'contest', day: 'saturday', name: 'Slam Dunk Contest' },
    { key: 'game', kind: 'game', day: 'sunday', name: 'All-Star Game' }
  ];
  // Exhibition feel: up-tempo, lighter defense, nobody fouls out
  // (the All-Star Game's style and rules come from HDAllStarRules.gameRules: Settings › All-Star)
  var STYLE = {
    rising: { coach: { pace: 114, off: 1.06, def: 0.93, tov: 0.9 }, rules: { foulLimit: 99, quarterMinutes: 10, foulRate: 0.5, intentionalFouls: false } }
  };

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  // same rule as HDRandom.seedOf (this module keeps its own small generator)
  function seedOf(save) { return save.seed != null && save.seed !== '' ? String(save.seed) : save.id; }
  function rng(seed) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return function () { h = (h + 0x6D2B79F5) >>> 0; var t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function name(p) { return p.firstName + ' ' + p.lastName; }
  function a(p, k) { return p.attributes && typeof p.attributes[k] === 'number' ? p.attributes[k] : 50; }
  function tn(p, k) { return p.tendencies && typeof p.tendencies[k] === 'number' ? p.tendencies[k] : 50; }

  function store(save) {
    if (!save.allStar || typeof save.allStar.seasons !== 'object') save.allStar = { version: 1, seasons: {} };
    return save.allStar;
  }
  function seasonRec(save, Y) {
    var st = store(save);
    if (!st.seasons[Y]) st.seasons[Y] = { rosters: null, results: {} };
    return st.seasons[Y];
  }

  /* --- host city -------------------------------------------------------------------- */

  /** The season's host (null: none recorded). */
  function host(save, Y) {
    var st = save.allStar && save.allStar.seasons, rec = st && st[Y == null ? save.calendar.seasonYear : Y];
    return rec && rec.host ? rec.host : null;
  }
  function hostHistory(save) {
    var st = save.allStar && save.allStar.seasons, out = [];
    Object.keys(st || {}).forEach(function (y) { var h = st[y] && st[y].host; if (h) out.push({ seasonYear: Number(y), city: h.city, teamId: h.teamId }); });
    return out;
  }
  /**
   * Choose and announce the season's host (HDSchedule.generateSeason; Settings when only the host
   * rules changed). A host already chosen is kept unless the host rules now point elsewhere
   * (a regenerated preseason schedule keeps its host); `force` re-chooses.
   */
  function assignHost(save, Y, force) {
    var R = deps().rules, rules = save.league.rules, cur = host(save, Y), mode = R.normalize(rules).allStarHost;
    var pick = R.chooseHost(rules, save.teams, hostHistory(save).filter(function (h) { return h.seasonYear !== Y; }), seedOf(save), Y);
    if (!pick) return null;
    var keep = cur && !force && save.teams.some(function (t) { return t.id === cur.teamId; }) &&
      (mode === 'manual' ? cur.teamId === pick.teamId : cur.mode === mode);
    if (keep) return cur;
    pick.chosenOn = save.calendar.currentDate;
    seasonRec(save, Y).host = pick;
    var game = dates(save, Y), team = save.teams.filter(function (t) { return t.id === pick.teamId; })[0];
    if (deps().news && game) deps().news.record(save, { type: 'all-star-host', key: Y + ':' + pick.teamId, data: { seasonYear: Y, year: Number(game.sunday.slice(0, 4)), moved: cur && cur.city !== pick.city ? cur.city : null, city: pick.city, arena: pick.arena, teamId: pick.teamId, teamName: team ? team.fullName : null, game: game.sunday } });
    return pick;
  }

  /** Dates of the weekend (null when the league has no All-Star break). */
  function dates(save, Y) {
    var d = deps(), s = d.schedule.season(save, Y == null ? save.calendar.seasonYear : Y);
    if (!s || !s.calendar || !s.calendar.allStar) return null;
    var k = d.schedule.keyDates(s);
    return { friday: k.allStarFriday, saturday: k.allStarSaturday, sunday: k.allStarGame };
  }

  /** The weekend's events with their state. -> [{ key, kind, name, date, done, playable, result }] */
  function events(save, Y) {
    Y = Y == null ? save.calendar.seasonYear : Y;
    var dt = dates(save, Y);
    if (!dt) return [];
    var rec = store(save).seasons[Y], today = save.calendar.currentDate;
    return EVENTS.map(function (e) {
      var res = rec && rec.results[e.key];
      return { key: e.key, kind: e.kind, name: e.name, date: dt[e.day], done: !!res, result: res || null,
        playable: !res && dt[e.day] === today, inProgress: !res && e.kind === 'game' && !!deps().log.live(save, gameId(Y, e.key)) };
    });
  }
  function eventsOn(save, date) { return events(save, deps().schedule.seasonOfDate ? deps().schedule.seasonOfDate(date) : save.calendar.seasonYear).filter(function (e) { return e.date === date; }); }
  function gameId(Y, key) { return 'as' + Y + '-' + key; }

  /* --- selection ------------------------------------------------------------------ */
  // Lazy modules (loaded after this one in the browser; avoids require cycles in node)
  function lazy(file, global) { return function () { return typeof module === 'object' && module.exports ? require(file) : (typeof self !== 'undefined' ? self[global] : null); }; }
  var Awards = lazy('./awards.js', 'HDAwards'), Coaches = lazy('./coaches.js', 'HDCoaches'), CareerStats = lazy('./career-stats.js', 'HDCareerStats'),
    Energy = lazy('./energy.js', 'HDEnergy'), Personnel = lazy('./personnel.js', 'HDPersonnel');
  function rulesOf(save) { return deps().rules.normalize(save.league && save.league.rules); }
  var BACK = { PG: 1, SG: 1 };
  function groupOf(pos) { return BACK[pos] ? 'back' : 'front'; }

  /* All balancing in one place (checked by tools/validate-all-star-selection.js). */
  var CONFIG = {
    // sample size, scaled to the season by the games teams have played by the announcement
    sample: { games: 0.45, mpg: 15, relaxed: { games: 0.25, mpg: 8 } },
    // regular-season performance (z-scores against the league's rotation pool, HDAwards.poolStats):
    // production, efficiency (weighted by shot volume), advanced impact, minutes, and team results
    perf: { pts: 0.22, reb: 0.08, ast: 0.10, stocks: 0.06, ts: 0.10, per: 0.10, ws: 0.12, bpm: 0.12, mpg: 0.05, team: 0.10, shrink: 6, volumeFga: 12 },
    // the three starter votes: every one is mostly performance; fans also follow careers, big markets and
    // the franchise's fan hype (HDFranchiseFinance), never enough to outvote a clearly better season
    fans: { perf: 0.62, career: 0.14, market: 0.10, hype: 0.09, noise: 0.05 },
    players: { perf: 0.85, career: 0.10, noise: 0.05 },
    media: { perf: 0.80, team: 0.15, noise: 0.05 },
    weights: { fans: 0.5, players: 0.25, media: 0.25 },     // weighted rank: lower is better (ties: fan rank)
    coachesTeam: 0.1,                                       // the coaches' vote for reserves: performance + a little team success
    votingDays: 28, announceDays: 21,                       // voting opens 4 weeks before the announcement, 3 weeks before the weekend
    boardSize: 30,                                          // vote rows kept per pool once rosters are announced
    mvpWinBonus: 4                                          // All-Star Game MVP: Game Score + this for the winning team
  };

  /** Regular-season performance of every active player (null before any game). */
  function performance(save, Y) {
    var A = Awards(), ctx = A && A.playerContext ? A.playerContext(save, Y) : null;
    if (!ctx || !ctx.rows.length) return null;
    var byId = {}; save.players.forEach(function (p) { byId[p.id] = p; });
    var st = A.poolStats(ctx), z = A.zScorer(st), W = CONFIG.perf, out = [];
    ctx.rows.forEach(function (r) {
      var p = byId[r.id]; if (!p || !p.teamId) return;
      var vol = clamp((r.fga || 0) / W.volumeFga, 0, 1), shrink = r.g / (r.g + W.shrink);
      var s = (W.pts * z('pts', r.pts) + W.reb * z('reb', r.reb) + W.ast * z('ast', r.ast) + W.stocks * z('stocks', r.stocks) + W.ts * z('ts', r.ts) * vol +
        W.per * z('per', r.per) + W.ws * z('ws', r.ws) + W.bpm * z('bpm', r.bpm) + W.mpg * z('mpg', r.mpg)) * shrink + W.team * z('teamWinPct', r.teamWinPct);
      out.push({ id: r.id, teamId: p.teamId, pos: p.position, group: groupOf(p.position), g: r.g, mpg: r.mpg || 0, perf: s, teamZ: z('teamWinPct', r.teamWinPct),
        scoring: z('pts', r.pts), playmaking: z('ast', r.ast), defense: z('stocks', r.stocks) + z('dbpm', r.dbpm), pts: r.pts, reb: r.reb, ast: r.ast });
    });
    return { rows: out, maxGp: ctx.records.maxGp || 0, records: ctx.records };
  }
  function confOf(save) { var o = {}; save.teams.forEach(function (t) { o[t.id] = t.conference; }); return o; }
  /** Candidates in a pool (a conference, or the league), meeting the sample size; looser when too few qualify. */
  function candidatesIn(save, perf, pool, need) {
    var tc = confOf(save), S = CONFIG.sample, maxGp = perf ? perf.maxGp : 0;
    var rows = perf ? perf.rows.filter(function (r) { return !pool.conference || tc[r.teamId] === pool.conference; }) : [];
    function pass(sm) { return rows.filter(function (r) { return r.g >= Math.max(1, Math.ceil(sm.games * maxGp)) && r.mpg >= sm.mpg; }); }
    var list = pass(S);
    if (list.length < need) list = pass(S.relaxed);
    if (list.length < need) list = rows.slice();
    if (list.length < need) {                       // too few players with games (very early): rated players fill in, behind them
      var have = {}; list.forEach(function (r) { have[r.id] = 1; });
      save.players.filter(function (p) { return p.teamId && !have[p.id] && (!pool.conference || tc[p.teamId] === pool.conference); })
        .sort(function (a, b) { return b.overall - a.overall || a.id.localeCompare(b.id); }).slice(0, need - list.length)
        .forEach(function (p) { list.push({ id: p.id, teamId: p.teamId, pos: p.position, group: groupOf(p.position), g: 0, mpg: 0, perf: -3 + p.overall / 100, teamZ: 0, scoring: 0, playmaking: 0, defense: 0, noStats: true }); });
    }
    return list;
  }
  /** Which pools select players: each conference (By Conference) or the whole league. */
  function plan(save, R) {
    var confs = (save.league && save.league.conferences) || [], format = R.allStarFormat, note = null;
    var why = deps().rules.conferenceUnavailable(R, { conferences: confs, teams: save.teams, rosterSize: save.league.rules.rosterSize });
    if (format === 'conference' && why) { format = 'balanced'; note = why + ' This season’s teams were selected league-wide (Balanced Teams).'; }
    if (format === 'conference') return { format: format, note: note, pools: confs.map(function (c) { return { key: c.id, name: c.name, conference: c.id }; }) };
    return { format: format, note: note, pools: [{ key: 'league', name: 'League', conference: null }] };
  }

  /* --- voting --------------------------------------------------------------------- */
  function normal(save, Y, id, k) {
    var r = rng('allstar-vote:' + seedOf(save) + ':' + Y + ':' + id + ':' + k), u = Math.max(1e-9, r()), v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  var MAJOR = { MVP: 1, FMVP: 1, DPOY: 1, ALL1: 1, ALL2: 1, ALL3: 1 };
  /** All-Star selections before season Y (every role, withdrawn originals included). */
  function careerSelections(save, pid, Y) {
    var st = save.allStar && save.allStar.seasons, n = 0;
    Object.keys(st || {}).forEach(function (y) { if (Number(y) < Y && selectedIn(st[y]).indexOf(pid) !== -1) n++; });
    return n;
  }
  /**
   * A first career selection: none before, and the league's records cover the player's whole career
   * (an All-Star Weekend was held in every season he has played), so it's never claimed for a veteran
   * whose earlier seasons predate the league.
   */
  function firstSelection(save, pid, Y) {
    if (careerSelections(save, pid, Y) > 0) return false;
    var p = player(save, pid), st = (save.allStar && save.allStar.seasons) || {}, held = 0;
    Object.keys(st).forEach(function (y) { if (Number(y) < Y && st[y].rosters) held++; });
    return !!p && Number.isInteger(p.experience) && p.experience <= held;
  }
  function careerScore(save, pid, Y) {
    var aw = (save.careerStats && save.careerStats.awards && save.careerStats.awards[pid]) || [];
    var major = aw.filter(function (a) { return a.seasonYear < Y && MAJOR[a.code]; }).length;
    return Math.log(1 + careerSelections(save, pid, Y) + 0.5 * major);
  }
  function zNorm(list, key) {
    var v = list.map(function (x) { return x[key]; }).filter(function (x) { return x != null && isFinite(x); });
    var m = v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : 0;
    var sd = v.length > 1 ? Math.sqrt(v.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / (v.length - 1)) : 1;
    list.forEach(function (x) { x['z_' + key] = x[key] == null || !isFinite(x[key]) ? 0 : (x[key] - m) / (sd > 1e-9 ? sd : 1); });
  }
  /** Fan, player and media votes for a pool's candidates -> rows sorted by the weighted rank. */
  function voteRows(save, Y, cands) {
    var teamById = {}; save.teams.forEach(function (t) { teamById[t.id] = t; });
    var fin = save.finances && save.finances.teams;
    var rows = cands.map(function (c) {
      var t = teamById[c.teamId] || {};
      return { id: c.id, teamId: c.teamId, pos: c.pos, group: c.group, perf: c.perf, teamZ: c.teamZ, c: c,
        career: careerScore(save, c.id, Y), market: Math.log(Math.max(1, Number(t.population) || 1e6)),
        hype: fin && fin[c.teamId] && typeof fin[c.teamId].hype === 'number' ? fin[c.teamId].hype : null };
    });
    ['perf', 'career', 'market', 'hype'].forEach(function (k) { zNorm(rows, k); });
    var F = CONFIG.fans, Pl = CONFIG.players, M = CONFIG.media;
    rows.forEach(function (r) {
      r.fan = F.perf * r.z_perf + F.career * r.z_career + F.market * r.z_market + F.hype * r.z_hype + F.noise * normal(save, Y, r.id, 'fans');
      r.player = Pl.perf * r.z_perf + Pl.career * r.z_career + Pl.noise * normal(save, Y, r.id, 'players');
      r.media = M.perf * r.z_perf + M.team * r.teamZ + M.noise * normal(save, Y, r.id, 'media');
    });
    [['fan', 'fanRank'], ['player', 'playerRank'], ['media', 'mediaRank']].forEach(function (x) {
      rows.slice().sort(function (a, b) { return b[x[0]] - a[x[0]] || a.id.localeCompare(b.id); }).forEach(function (r, i) { r[x[1]] = i + 1; });
    });
    var W = CONFIG.weights;
    rows.forEach(function (r) { r.score = Math.round((W.fans * r.fanRank + W.players * r.playerRank + W.media * r.mediaRank) * 100) / 100; });
    rows.sort(function (a, b) { return a.score - b.score || a.fanRank - b.fanRank || b.perf - a.perf || a.id.localeCompare(b.id); });
    rows.forEach(function (r, i) { r.rank = i + 1; });
    return rows;
  }
  function coachValue(r) { return r.perf + CONFIG.coachesTeam * (r.teamZ || 0); }
  // take n rows in order, a quota per position group first, then wildcards (or whoever is left)
  function takeQuota(order, n, quota, taken) {
    var out = [], cnt = { back: 0, front: 0 };
    order.forEach(function (r) { if (out.length < n && !taken[r.id] && cnt[r.group] < (quota[r.group] || 0)) { out.push(r); cnt[r.group]++; taken[r.id] = 1; } });
    order.forEach(function (r) { if (out.length < n && !taken[r.id]) { out.push(r); taken[r.id] = 1; } });
    return out;
  }

  /* --- teams ---------------------------------------------------------------------- */
  var COLORS = ['#d63a3a', '#2f6fd6'];
  function lastName(save, id) { var p = player(save, id); return p ? p.lastName : 'All-Stars'; }
  function abbrOf(name, used) { var a = String(name).replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase() || 'AS'; while (used[a]) a = a.slice(0, 3) + (Object.keys(used).length + 1); used[a] = 1; return a; }
  function counts(list) { var c = { back: 0, front: 0 }; list.forEach(function (r) { c[r.group]++; }); return c; }
  // value of a pick for a team: merit, plus filling the positions it still needs (2 of 5 in the backcourt)
  function pickValue(r, team, size) {
    var c = counts(team), back = Math.round(size * 2 / 5), front = size - back, v = coachValue(r);
    if (r.group === 'back') v += c.back < back ? 0.6 : -0.6; else v += c.front < front ? 0.6 : -0.6;
    return v;
  }
  function snake(list, teams, first, size) {
    var rest = list.slice(), i = 0;
    while (rest.length) {
      var t = ((i + 1) >> 1) % 2 === 0 ? first : 1 - first;
      rest.sort(function (a, b) { return pickValue(b, teams[t], size) - pickValue(a, teams[t], size) || a.id.localeCompare(b.id); });
      teams[t].push(rest.shift()); i++;
    }
  }
  // greedy split into two even teams: merit, scoring, playmaking, defense and positions
  function balance(list, teams, cap) {
    function tot(t, k) { return t.reduce(function (s, r) { return s + (r[k] || 0); }, 0); }
    list.slice().sort(function (a, b) { return coachValue(b) - coachValue(a) || a.id.localeCompare(b.id); }).forEach(function (r) {
      var best = null;
      [0, 1].forEach(function (t) {
        if (teams[t].length >= cap[t]) return;
        teams[t].push(r);
        var A = teams[0], B = teams[1], ca = counts(A), cb = counts(B);
        var cost = Math.abs(tot(A, 'perf') - tot(B, 'perf')) + 0.4 * (Math.abs(tot(A, 'scoring') - tot(B, 'scoring')) + Math.abs(tot(A, 'playmaking') - tot(B, 'playmaking')) + Math.abs(tot(A, 'defense') - tot(B, 'defense'))) +
          0.8 * Math.abs(ca.back - cb.back);
        teams[t].pop();
        if (!best || cost < best.cost - 1e-9) best = { t: t, cost: cost };
      });
      teams[best.t].push(r);
    });
  }
  function playable(team, size) { var c = counts(team); return c.back >= Math.min(1, size) && c.front >= Math.min(2, size); }
  function shuffleSplit(list, r, size) {
    var a = list.slice();
    for (var tries = 0; tries < 200; tries++) {
      for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; }
      var t1 = a.slice(0, size), t2 = a.slice(size);
      if ((playable(t1, size) && playable(t2, a.length - size)) || tries === 199) return [t1, t2];
    }
    return [a.slice(0, size), a.slice(size)];
  }
  function team(key, name, abbr, color, conference, starters, reserves, captainId) {
    return { key: key, name: name, abbr: abbr, color: color, conference: conference || null, captainId: captainId || null, coach: null,
      starters: starters.map(function (r) { return r.id; }), reserves: reserves.map(function (r) { return r.id; }) };
  }
  /** League-wide formats: captains, balanced or random. */
  function splitLeague(save, Y, format, starters, reserves, n) {
    var sN = Math.floor(starters.length / 2), used = {};
    if (format === 'captains') {
      var caps = starters.slice(0, 2), A = [caps[0]], B = [caps[1]];
      snake(starters.slice(2), [A, B], 0, 5);
      var RA = [], RB = [];
      snake(reserves, [RA, RB], 1, n - 5);                  // the captain who picked second among the starters picks first now
      var na = 'Team ' + lastName(save, caps[0].id), nb = 'Team ' + lastName(save, caps[1].id);
      if (na === nb) { var pa = player(save, caps[0].id), pb = player(save, caps[1].id); na = 'Team ' + name(pa); nb = 'Team ' + name(pb); }
      return [team('a', na, abbrOf(lastName(save, caps[0].id), used), COLORS[0], null, A, RA, caps[0].id), team('b', nb, abbrOf(lastName(save, caps[1].id), used), COLORS[1], null, B, RB, caps[1].id)];
    }
    var S2, R2;
    if (format === 'random') {
      var r = rand(save, Y, 'teams');
      S2 = shuffleSplit(starters, r, sN); R2 = shuffleSplit(reserves, r, Math.ceil(reserves.length / 2));
    } else {
      S2 = [[], []]; balance(starters, S2, [sN, starters.length - sN]);
      R2 = [S2[0].slice(), S2[1].slice()];
      balance(reserves, R2, [sN + Math.ceil(reserves.length / 2), starters.length - sN + Math.floor(reserves.length / 2)]);
      R2 = [R2[0].slice(S2[0].length), R2[1].slice(S2[1].length)];
    }
    return [team('a', 'Team Red', 'RED', COLORS[0], null, S2[0], R2[0]), team('b', 'Team Blue', 'BLUE', COLORS[1], null, S2[1], R2[1])];
  }

  /* --- coaches -------------------------------------------------------------------- */
  function coachesOf(rec) {
    var r = rec && rec.rosters, o = {};
    ((r && r.teams) || []).forEach(function (t) { if (t.coach && t.coach.coachId) o[t.coach.coachId] = true; });
    return o;
  }
  function pickCoaches(save, Y, teams, records, R) {
    var C = Coaches(); if (!C || !save.coaches) return;
    var prev = R.allStarCoachRepeat === 'prevent' ? coachesOf(store(save).seasons[Y - 1]) : {}, used = {};
    var order = save.teams.map(function (t) { return { t: t, c: C.forTeam(save, t.id), r: (records && records.teams[t.id]) || { w: 0, l: 0, winPct: null } }; })
      .filter(function (x) { return x.c; })
      .sort(function (a, b) { return (b.r.winPct || 0) - (a.r.winPct || 0) || b.r.w - a.r.w || a.t.id.localeCompare(b.t.id); });
    teams.forEach(function (tm) {
      var ok = order.filter(function (x) { return (!tm.conference || x.t.conference === tm.conference) && !used[x.c.id]; });
      var pick = ok.filter(function (x) { return !prev[x.c.id]; })[0] || ok[0];      // nobody else eligible: a repeat beats no coach
      if (!pick) return;
      used[pick.c.id] = 1;
      tm.coach = { coachId: pick.c.id, teamId: pick.t.id, name: pick.c.firstName + ' ' + pick.c.lastName, gender: pick.c.gender || null, record: pick.r.w + '–' + pick.r.l };
    });
  }

  /** The All-Star Game selection (rosters, votes, coaches) from today's numbers; nothing is saved. */
  function chooseGame(save, Y) {
    var R = rulesOf(save), n = R.allStarRoster, perf = performance(save, Y), pl = plan(save, R), teams = [], board = [];
    pl.pools.forEach(function (pool) {
      var mult = pool.conference ? 1 : 2, cands = candidatesIn(save, perf, pool, Math.ceil(n * mult * 1.5));
      var votes = voteRows(save, Y, cands), taken = {};
      board.push({ key: pool.key, name: pool.name, rows: votes });
      var sN = 5 * mult, back = Math.round(sN * 2 / 5);
      var starters = takeQuota(votes, sN, { back: back, front: sN - back }, taken);
      // the coaches pass over players already ruled out of the game (fans can still vote an injured star in)
      var dt = dates(save, Y), ok = healthyOn(save, dt && dt.sunday);
      var coach = votes.filter(function (r) { var q = player(save, r.id); return q && ok(q); })
        .sort(function (a, b) { return coachValue(b) - coachValue(a) || a.id.localeCompare(b.id); });
      var rN = (n - 5) * mult, reserves = takeQuota(coach, rN, { back: Math.round(rN * 2 / 7), front: Math.round(rN * 3 / 7) }, taken);
      starters.forEach(function (r) { Object.assign(r, r.c); }); reserves.forEach(function (r) { Object.assign(r, r.c); });
      if (pool.conference) {
        var used = {}; teams.forEach(function (t) { used[t.abbr] = 1; });
        teams.push(team(pool.key, pool.name + ' All-Stars', abbrOf(pool.name, used), COLORS[teams.length % 2], pool.conference, starters, reserves));
      } else teams = splitLeague(save, Y, pl.format, starters, reserves, n);
    });
    pickCoaches(save, Y, teams, perf ? perf.records : (Awards() && Awards().teamRecords ? Awards().teamRecords(save, Y) : null), R);
    return { format: pl.format, note: pl.note, roster: n, teams: teams, board: board };
  }
  function boardRows(rows, n) {
    return rows.slice(0, n).map(function (r) { return { id: r.id, teamId: r.teamId, pos: r.pos, fanRank: r.fanRank, playerRank: r.playerRank, mediaRank: r.mediaRank, score: r.score, rank: r.rank }; });
  }

  /** Player ids recognized as All-Stars in a season record (every selection: starters, reserves, replacements, withdrawn). */
  function selectedIn(rec) {
    var r = rec && rec.rosters;
    if (!r) return [];
    if (r.selections) return r.selections.map(function (s) { return s.playerId; });
    return (Array.isArray(r.east) ? r.east : []).concat(Array.isArray(r.west) ? r.west : []);
  }
  function selections(save, Y) { var st = save.allStar && save.allStar.seasons; return st && st[Y] && st[Y].rosters && st[Y].rosters.selections ? st[Y].rosters.selections : []; }
  /** An older record (east / west id lists, starters first) in the selection shape. */
  function upgradeRosters(save, r, Y) {
    if (!r || r.version === 2 || !(r.east || r.west)) return r;
    var confs = (save.league && save.league.conferences) || [], used = {}, out = Object.assign({}, r);
    function cname(id) { var c = confs.filter(function (x) { return x.id === id; })[0]; return c ? c.name : id === 'east' ? 'Eastern Conference' : 'Western Conference'; }
    out.version = 2; out.format = 'conference'; out.note = null; out.votes = null; out.withdrawals = []; out.selections = [];
    out.teams = ['east', 'west'].filter(function (k) { return Array.isArray(r[k]); }).map(function (k, i) {
      var ids = r[k];
      ids.forEach(function (id, j) { var p = player(save, id); out.selections.push({ playerId: id, team: k, role: j < 5 ? 'starter' : 'reserve', teamId: p ? p.teamId : null }); });
      return { key: k, name: cname(k) + ' All-Stars', abbr: abbrOf(cname(k), used), color: COLORS[i % 2], conference: k, captainId: null, coach: null, starters: ids.slice(0, 5), reserves: ids.slice(5) };
    });
    out.roster = Math.max.apply(null, out.teams.map(function (t) { return t.starters.length + t.reserves.length; }).concat([0]));
    delete out.east; delete out.west;
    void Y;
    return out;
  }

  // Injuries (scripts/injuries.js): a player out on the date sits it out
  function Inj() { return typeof module === 'object' && module.exports ? require('./injuries.js') : (typeof self !== 'undefined' ? self.HDInjuries : null); }
  function healthyOn(save, date) {
    var I = Inj();
    return function (p) { return !I || !date || !I.isOut(save, p, date); };
  }
  function pickRising(save, Y) {
    var dt = dates(save, Y), ok = healthyOn(save, dt && dt.friday);
    var young = save.players.filter(function (p) { return p.teamId && Number.isInteger(p.experience) && p.experience <= 1 && ok(p); })
      .map(function (p) { return { p: p, s: score(save, p, Y) }; }).sort(function (x, y) { return y.s - x.s || x.p.id.localeCompare(y.p.id); });
    var rookies = young.filter(function (x) { return x.p.experience === 0; }).slice(0, 10);
    var sophs = young.filter(function (x) { return x.p.experience === 1; }).slice(0, 10);
    if (rookies.length >= 8 && sophs.length >= 8) return { format: 'rookies-sophomores', teams: [rookies, sophs].map(function (l) { return order(l.map(function (x) { return x.p; })); }) };
    // not enough of one class: the best young players, split evenly
    var best = save.players.filter(function (p) { return p.teamId && p.age <= 24 && ok(p); }).map(function (p) { return { p: p, s: score(save, p, Y) }; })
      .sort(function (x, y) { return y.s - x.s || x.p.id.localeCompare(y.p.id); }).slice(0, 20);
    var t1 = [], t2 = [];
    best.forEach(function (x, i) { ((i % 4 === 0 || i % 4 === 3) ? t1 : t2).push(x.p); });
    return { format: 'young-stars', teams: [order(t1), order(t2)] };
  }
  // Rising Stars: season production blended with the overall rating (unchanged)
  function score(save, p, Y) {
    var rows = save.careerStats && save.careerStats.players[p.id] ? save.careerStats.players[p.id].filter(function (r) { return r.seasonYear === Y && r.competition === 'regular'; }) : [];
    var g = 0, pts = 0, reb = 0, ast = 0, stl = 0, blk = 0;
    rows.forEach(function (r) { g += r.g; pts += r.pts; reb += (r.orb || 0) + (r.drb || 0); ast += r.ast; stl += r.stl; blk += r.blk; });
    var prod = g ? (pts + 0.6 * reb + 0.8 * ast + 1.2 * (stl + blk)) / g : 0;
    var w = Math.min(1, g / 30);
    var team = save.standings && save.standings[p.teamId], pct = team && team.wins + team.losses ? team.wins / (team.wins + team.losses) : 0.5;
    return (1 - w) * p.overall + w * (prod * 1.6 + p.overall * 0.45) + pct * 3;
  }
  var GUARD = BACK;
  // starters: two guards and three frontcourt players when possible
  function order(list) {
    var g = list.filter(function (p) { return GUARD[p.position]; }), f = list.filter(function (p) { return !GUARD[p.position]; });
    var five = g.slice(0, 2).concat(f.slice(0, 3));
    list.forEach(function (p) { if (five.length < 5 && five.indexOf(p) === -1) five.push(p); });
    return five.concat(list.filter(function (p) { return five.indexOf(p) === -1; })).map(function (p) { return p.id; });
  }
  function pickContest(save, Y, key, n) {
    var f = {
      three: function (p) { return a(p, 'threePoint') * 0.8 + tn(p, 'threePoint') * 0.15 + tn(p, 'deepRange') * 0.05; },
      dunk: function (p) { return a(p, 'dunk') * 0.45 + a(p, 'vertical') * 0.35 + tn(p, 'flashyDunk') * 0.2; },
      skills: function (p) { return a(p, 'ballHandling') * 0.3 + a(p, 'pass') * 0.25 + a(p, 'speed') * 0.25 + a(p, 'threePoint') * 0.2; }
    }[key];
    var dt = dates(save, Y), ok = healthyOn(save, dt && dt.saturday);
    return save.players.filter(function (p) { return p.teamId && ok(p); }).map(function (p) { return { p: p, s: f(p) + p.overall * 0.1 }; })
      .sort(function (x, y) { return y.s - x.s || x.p.id.localeCompare(y.p.id); }).slice(0, n).map(function (x) { return x.p.id; });
  }

  /** Rosters and fields for the weekend (chosen once at the announcement, then frozen). */
  function rosters(save, Y, opts) {
    Y = Y == null ? save.calendar.seasonYear : Y;
    var existing = store(save).seasons[Y];
    if (existing && existing.rosters) return existing.rosters;
    var g = chooseGame(save, Y), today = save.calendar.currentDate, sel = [];
    g.teams.forEach(function (t) {
      t.starters.forEach(function (id) { sel.push({ playerId: id, team: t.key, role: 'starter' }); });
      t.reserves.forEach(function (id) { sel.push({ playerId: id, team: t.key, role: 'reserve' }); });
    });
    sel.forEach(function (s) { var p = player(save, s.playerId); s.teamId = p ? p.teamId : null; s.first = firstSelection(save, s.playerId, Y); });
    var out = {
      version: 2, chosenOn: today, format: g.format, note: g.note, roster: g.roster, teams: g.teams, selections: sel, withdrawals: [],
      votes: { date: today, pools: g.board.map(function (b) { return { key: b.key, name: b.name, rows: boardRows(b.rows, CONFIG.boardSize) }; }) },
      rising: pickRising(save, Y),
      three: pickContest(save, Y, 'three', 8), dunk: pickContest(save, Y, 'dunk', 4), skills: pickContest(save, Y, 'skills', 8)
    };
    if (opts && opts.peek) return out;                     // look without announcing
    seasonRec(save, Y).rosters = out;
    announceNews(save, Y, out);
    checkWithdrawals(save, Y);
    return out;
  }

  /* --- voting, announcement and withdrawals (daily) ------------------------------- */

  /** Voting and announcement dates for a season (null: no All-Star Weekend). */
  function timeline(save, Y) {
    Y = Y == null ? save.calendar.seasonYear : Y;
    var dt = dates(save, Y); if (!dt) return null;
    var S = deps().season, sc = deps().schedule.season(save, Y), opening = sc && sc.calendar ? sc.calendar.opening : null;
    var announce = S.addDays(dt.friday, -CONFIG.announceDays), open = S.addDays(announce, -CONFIG.votingDays);
    if (opening && S.compareDates(open, opening) < 0) open = opening;
    if (S.compareDates(announce, open) < 0) announce = open;
    var span = S.daysBetween(open, announce);
    return { votingOpens: open, returns: span >= 10 ? S.addDays(open, Math.floor(span / 2)) : null, announce: announce, game: dt.sunday, rising: dt.friday, contests: dt.saturday };
  }
  /**
   * The voting board: live returns before the announcement (today's numbers; nothing saved), the frozen
   * votes afterwards. -> { status: 'upcoming' | 'open' | 'final', opens, announce, pools: [{ key, name, rows }] } or null
   */
  function voting(save, Y) {
    Y = Y == null ? save.calendar.seasonYear : Y;
    var tl = timeline(save, Y); if (!tl) return null;
    var rec = store(save).seasons[Y], S = deps().season, today = save.calendar.currentDate;
    if (rec && rec.rosters) return { status: 'final', opens: tl.votingOpens, announce: tl.announce, pools: rec.rosters.votes ? rec.rosters.votes.pools : [] };
    if (Y !== save.calendar.seasonYear || S.compareDates(today, tl.votingOpens) < 0) return { status: 'upcoming', opens: tl.votingOpens, announce: tl.announce, pools: [] };
    var g = chooseGame(save, Y);
    return { status: 'open', opens: tl.votingOpens, announce: tl.announce, pools: g.board.map(function (b) { return { key: b.key, name: b.name, rows: boardRows(b.rows, 15) }; }) };
  }
  function news(save, type, key, data) { if (deps().news) deps().news.record(save, { type: type, key: key, data: data }); }
  function gameYear(save, Y) { var dt = dates(save, Y); return dt ? Number(dt.sunday.slice(0, 4)) : Y + 1; }
  function announceNews(save, Y, r) {
    var yr = gameYear(save, Y);
    r.teams.forEach(function (t) {
      news(save, 'all-star-selection', Y + ':starters:' + t.key, { kind: 'starters', year: yr, team: t.name, ids: t.starters.slice(), captainId: t.captainId });
      news(save, 'all-star-selection', Y + ':reserves:' + t.key, { kind: 'reserves', year: yr, team: t.name, ids: t.reserves.slice() });
    });
    var coaches = r.teams.filter(function (t) { return t.coach; }).map(function (t) { return { name: t.coach.name, teamId: t.coach.teamId, team: t.name }; });
    if (coaches.length) news(save, 'all-star-selection', Y + ':coaches', { kind: 'coaches', year: yr, coaches: coaches });
    r.selections.forEach(function (s) { if (s.first) news(save, 'all-star-selection', Y + ':first:' + s.playerId, { kind: 'first', year: yr, playerId: s.playerId }); });
  }
  /**
   * A selected player who can't play (out injured on the game's date, or no longer on a roster) withdraws:
   * still an All-Star, but not in the game. The replacement comes from the same merit order (the coaches'
   * vote, same pool, same position group when possible) and is an All-Star too. A withdrawn starter's spot
   * goes to the team's best-voted reserve (same position group when possible).
   */
  function checkWithdrawals(save, Y) {
    Y = Y == null ? save.calendar.seasonYear : Y;
    var rec = store(save).seasons[Y], r = rec && rec.rosters, dt = dates(save, Y), I = Inj(), n = 0;
    if (!r || r.version !== 2 || !dt || (rec.results && rec.results.game)) return 0;
    if (deps().season.compareDates(save.calendar.currentDate, dt.sunday) > 0) return 0;
    r.teams.forEach(function (tm) {
      tm.starters.concat(tm.reserves).forEach(function (id) {
        var p = player(save, id);
        var why = !p || !p.teamId ? 'unavailable' : I && I.isOut(save, p, dt.sunday) ? 'injury' : null;
        if (why) { withdraw(save, Y, r, tm, id, why); n++; }
      });
    });
    return n;
  }
  function voteRank(r, id) {
    var best = Infinity;
    ((r.votes && r.votes.pools) || []).forEach(function (pl) { pl.rows.forEach(function (x) { if (x.id === id) best = Math.min(best, x.rank); }); });
    return best;
  }
  function withdraw(save, Y, r, tm, id, why) {
    var p = player(save, id), grp = p ? groupOf(p.position) : null, starter = tm.starters.indexOf(id) !== -1, dt = dates(save, Y);
    tm.starters = tm.starters.filter(function (x) { return x !== id; });
    tm.reserves = tm.reserves.filter(function (x) { return x !== id; });
    var w = { playerId: id, team: tm.key, date: save.calendar.currentDate, reason: why, injury: why === 'injury' && p && p.injury ? (p.injury.code || null) : null, replacementId: null, promotedId: null };
    var taken = {}; r.selections.forEach(function (s) { taken[s.playerId] = 1; });
    var ok = healthyOn(save, dt.sunday);
    var pool = candidatesIn(save, performance(save, Y), { conference: tm.conference }, 40)
      .filter(function (c) { var q = player(save, c.id); return !taken[c.id] && q && q.teamId && ok(q); })
      .sort(function (a, b) { return coachValue(b) - coachValue(a) || a.id.localeCompare(b.id); });
    var rep = pool.filter(function (c) { return c.group === grp; })[0] || pool[0];
    if (rep) {
      tm.reserves.push(rep.id);
      var rp = player(save, rep.id);
      r.selections.push({ playerId: rep.id, team: tm.key, role: 'replacement', for: id, teamId: rp ? rp.teamId : null, first: firstSelection(save, rep.id, Y) });
      w.replacementId = rep.id;
    }
    if (starter && tm.reserves.length) {
      var cands = tm.reserves.map(function (x) { var q = player(save, x); return { id: x, g: q ? groupOf(q.position) : null, v: voteRank(r, x) }; })
        .sort(function (a, b) { return (a.g === grp ? 0 : 1) - (b.g === grp ? 0 : 1) || a.v - b.v || a.id.localeCompare(b.id); });
      w.promotedId = cands[0].id;
      tm.reserves = tm.reserves.filter(function (x) { return x !== w.promotedId; });
      tm.starters.push(w.promotedId);
    }
    r.withdrawals.push(w);
    news(save, 'all-star-replacement', Y + ':' + id, { year: gameYear(save, Y), playerId: id, reason: why, replacementId: w.replacementId, team: tm.name, promotedId: w.promotedId });
    if (w.replacementId && r.selections[r.selections.length - 1].first) news(save, 'all-star-selection', Y + ':first:' + w.replacementId, { kind: 'first', year: gameYear(save, Y), playerId: w.replacementId, replacement: true });
  }
  /**
   * Every day of the season (HDGameSim.simulateDay): voting opens (news), the first returns (news: each
   * pool's fan-vote leader), the announcement (rosters frozen), then withdrawals until the game.
   */
  function announceIfDue(save) {
    var Y = save.calendar.seasonYear, tl = timeline(save, Y);
    if (!tl) return false;
    var S = deps().season, today = save.calendar.currentDate, rec = store(save).seasons[Y], announced = rec && rec.rosters;
    if (!announced && S.compareDates(today, tl.votingOpens) >= 0 && S.compareDates(today, tl.announce) < 0) {
      news(save, 'all-star-voting', Y + ':open', { kind: 'open', year: gameYear(save, Y), announce: tl.announce });
      if (tl.returns && S.compareDates(today, tl.returns) >= 0) {
        var v = voting(save, Y);
        (v && v.pools || []).forEach(function (pl) {
          var lead = pl.rows.slice().sort(function (a, b) { return a.fanRank - b.fanRank; })[0];
          if (lead) news(save, 'all-star-voting', Y + ':leader:' + pl.key, { kind: 'leader', year: gameYear(save, Y), playerId: lead.id, pool: pl.conference === null || pl.key === 'league' ? null : pl.name });
        });
      }
    }
    if (!announced && S.compareDates(today, tl.announce) >= 0) { rosters(save, Y); return true; }
    if (announced) checkWithdrawals(save, Y);
    return false;
  }
  function starLogo(color) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="' + color + '"/><path fill="#fff" d="M32 12l5.9 12 13.1 1.9-9.5 9.3 2.2 13.1L32 42.1 20.3 48.3l2.2-13.1L13 25.9 26.1 24z"/></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }
  function player(save, id) { return (save.players || []).filter(function (p) { return p.id === id; })[0] || (save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0] || null; }

  /* --- games -------------------------------------------------------------------- */

  // Balanced playing time: starters a little more, then reserves evenly tapering; sums to the regulation pool
  function minutesFor(n, starters, quarter) {
    var raw = []; for (var i = 0; i < n; i++) raw.push(i < starters ? 1.3 - i * 0.03 : 1 - (i - starters) * 0.025);
    var sum = raw.reduce(function (s, v) { return s + v; }, 0), pool = 20 * quarter;
    return raw.map(function (m) { return m * pool / sum; });
  }
  /** The All-Star Game's engine rules and style (league Game Rules unless the All-Star rules override them). */
  function gameRules(save) { return deps().rules.gameRules(save.league && save.league.rules); }
  function teamsFor(save, Y, key) {
    var r = rosters(save, Y), dt = dates(save, Y), ok = healthyOn(save, dt && (key === 'game' ? dt.sunday : dt.friday));
    if (key === 'game') {
      if (r.version !== 2) r = upgradeRosters(save, r, Y);
      var G = gameRules(save);
      return r.teams.slice().reverse().map(function (t) {
        var ids = t.starters.concat(t.reserves);
        var list = ids.map(function (x) { return player(save, x); }).filter(Boolean).filter(ok);   // hurt since the last withdrawal check: sits out
        var nStart = t.starters.map(function (x) { return player(save, x); }).filter(Boolean).filter(ok).length;
        return { id: 'all-star-' + t.key, abbr: t.abbr, name: t.name, logo: starLogo(t.color), color: t.color, coach: G.coach, players: list, minutes: minutesFor(list.length, Math.min(5, nStart), G.quarterMinutes) };
      });
    }
    function mk(id, abbr, nm, ids, color) {
      var list = ids.map(function (x) { return player(save, x); }).filter(Boolean).filter(ok);
      return { id: id, abbr: abbr, name: nm, logo: starLogo(color), color: color, coach: STYLE.rising.coach, players: list, minutes: minutesFor(list.length, 5, STYLE.rising.rules.quarterMinutes) };
    }
    var labels = r.rising.format === 'rookies-sophomores' ? [['ROOK', 'Team Rookies'], ['SOPH', 'Team Sophomores']] : [['RSA', 'Rising Stars A'], ['RSB', 'Rising Stars B']];
    return [mk('rising-a', labels[0][0], labels[0][1], r.rising.teams[0], '#7b4dd6'), mk('rising-b', labels[1][0], labels[1][1], r.rising.teams[1], '#d68a2f')];
  }
  function identity(save, Y, key) {
    var t = teamsFor(save, Y, key);
    return t.map(function (x) { return { id: x.id, abbreviation: x.abbr, fullName: x.name, logo: x.logo, color: x.color }; });
  }
  function spec(save, Y, key) {
    var dt = dates(save, Y), rules = STYLE.rising.rules;
    if (key === 'game') {
      var G = gameRules(save);
      rules = { quarterMinutes: G.quarterMinutes, otSeconds: G.otSeconds, shotClock: G.shotClock, foulLimit: G.foulLimit, foulRate: G.foulRate, intentionalFouls: false, injuries: G.injuries };
    }
    return { id: gameId(Y, key), seasonYear: Y, phase: 'all-star', date: key === 'game' ? dt.sunday : dt.friday, seed: seedOf(save), rules: rules, teams: teamsFor(save, Y, key) };
  }
  /** Engine state for an All-Star game (saved in-progress state, or a fresh tip). */
  function startGame(save, key) {
    var Y = save.calendar.seasonYear, ev = events(save, Y).filter(function (e) { return e.key === key; })[0];
    if (!ev || ev.kind !== 'game') throw new Error('Not an All-Star game');
    if (ev.done) throw new Error(ev.name + ' has already been played.');
    if (ev.date !== save.calendar.currentDate) throw new Error(ev.name + ' is played on ' + ev.date + '.');
    var live = deps().log.live(save, gameId(Y, key));
    if (live) return live;
    if (key === 'game') checkWithdrawals(save, Y);
    var E = deps().engine;
    return E.restore(E.snapshotCustom(spec(save, Y, key)));
  }
  function suspendGame(save, st) { deps().log.saveLive(save, st); }
  // Game Score (HDAwards.gameScore: scoring, efficiency, rebounds, assists, steals, blocks, turnovers, fouls) + a winning-team share
  function mvpOf(save, box, win) {
    var A = Awards(), best = null;
    [0, 1].forEach(function (t) {
      box[t].lines.forEach(function (l) {
        if (!l.played) return;
        var v = (A && A.gameScore ? A.gameScore(l) : l.pts + 0.4 * l.reb + 0.7 * l.ast) + (t === win ? CONFIG.mvpWinBonus : 0);
        if (!best || v > best.v + 1e-9 || (Math.abs(v - best.v) <= 1e-9 && l.pts > best.l.pts)) best = { l: l, v: v };
      });
    });
    return best ? { playerId: best.l.playerId, pts: best.l.pts, reb: best.l.reb, ast: best.l.ast, line: best.l.pts + ' PTS, ' + best.l.reb + ' REB, ' + best.l.ast + ' AST' } : null;
  }
  // fatigue from playing (HDEnergy, logged like a game: idempotent per game id)
  function applyEnergy(save, st) {
    var E = Energy(); if (!E || !E.afterGame || !st.stats) return;
    var players = [];
    st.teams.forEach(function (t, ti) {
      t.players.forEach(function (p, i) {
        var s = st.stats[ti] && st.stats[ti][i];
        if (!s || !(s.sec > 0)) return;
        players.push({ id: p.id, minutes: s.sec / 60, started: !!p.starter && !!(st.played && st.played[ti][i]), e0: typeof p.e0 === 'number' ? p.e0 : 100, e1: st.energy ? st.energy[ti][i] : 100, why: 'all-star' });
      });
    });
    E.afterGame(save, { gameId: st.gameId, date: st.date, ot: Math.max(0, st.period - st.rules.periods), players: players });
  }
  function finishGame(save, st) {
    var d = deps(), key = st.gameId.split('-').pop(), Y = st.seasonYear, rec = seasonRec(save, Y);
    if (rec.results[key]) return { recorded: false, reason: 'already-final' };
    if (!st.done) d.engine.run(st, 'end');
    var pack = d.log.pack(st, { manual: true });
    d.log.store(save, pack);
    var box = d.log.box(pack), win = st.score[0] > st.score[1] ? 0 : 1;
    var on = key !== 'game' || rulesOf(save).allStarMvp === 'on';
    var mvp = on ? mvpOf(save, box, win) : null;
    rec.results[key] = { kind: 'game', gameId: st.gameId, score: st.score.slice(), winner: box[win].name, loser: box[1 - win].name, teams: [box[0].name, box[1].name], mvp: mvp };
    if (st.asInj && Inj()) Inj().fromGame(save, { id: st.gameId, date: st.date, teams: st.teams }, st.events);     // All-Star injury risk on
    applyEnergy(save, st);
    var yr = gameYear(save, Y);
    if (key === 'game') {
      news(save, 'all-star-game', Y + ':result', { year: yr, winner: box[win].name, loser: box[1 - win].name, score: [st.score[win], st.score[1 - win]] });
      if (mvp && player(save, mvp.playerId)) {
        news(save, 'all-star-mvp', Y + ':' + mvp.playerId, { year: yr, playerId: mvp.playerId, pts: mvp.pts, reb: mvp.reb, ast: mvp.ast });
        if (CareerStats() && CareerStats().addAward) CareerStats().addAward(save, mvp.playerId, Y, 'ASMVP');
      }
    } else if (mvp && d.news && player(save, mvp.playerId) && player(save, mvp.playerId).teamId) {
      d.news.record(save, { type: 'award', key: 'allstar:' + st.gameId + ':mvp', data: { playerId: mvp.playerId, award: 'Rising Stars Challenge MVP (' + mvp.line + ')' } });
    }
    return { recorded: true, result: rec.results[key] };
  }
  /** Coaching appearances in All-Star Games (save.allStar records) -> [{ seasonYear, year, team }] */
  function coachAppearances(save, coachId) {
    var st = save.allStar && save.allStar.seasons, out = [];
    Object.keys(st || {}).forEach(function (y) {
      var r = st[y] && st[y].rosters;
      ((r && r.teams) || []).forEach(function (t) { if (t.coach && t.coach.coachId === coachId) out.push({ seasonYear: Number(y), year: gameYear(save, Number(y)), team: t.name }); });
    });
    return out.sort(function (a, b) { return a.seasonYear - b.seasonYear; });
  }

  /* --- contests ----------------------------------------------------------------- */
  // Each contest returns { kind: 'contest', rounds: [{ name, rows: [{ playerId, value, text }] }], feed: [{ text, round, playerId, value }], winnerId, unit }

  function threePoint(save, Y) {
    var r = rand(save, Y, 'three'), ids = rosters(save, Y).three, feed = [], rounds = [];
    function shoot(p, roundName) {
      var base = clamp(0.24 + (a(p, 'threePoint') - 50) * 0.012, 0.28, 0.74), total = 0, rackText = [];
      var moneyRack = Math.floor(r() * 5);
      for (var rack = 0; rack < 5; rack++) {
        var pts = 0, marks = '';
        for (var b = 0; b < 5; b++) {
          var money = rack === moneyRack || b === 4;
          var made = r() < base - (rack === 4 ? 0.03 : 0) + (b === 0 ? -0.02 : 0);
          if (made) pts += money ? 2 : 1;
          marks += made ? (money ? '●' : '○') : '·';
        }
        total += pts; rackText.push(marks);
        feed.push({ round: roundName, playerId: p.id, text: name(p) + ' — rack ' + (rack + 1) + (rack === moneyRack ? ' (money rack)' : '') + ': ' + marks + '  +' + pts + ' (' + total + ')', value: total });
        if (rack === 2) {
          var deep = 0;
          for (var dd = 0; dd < 2; dd++) if (r() < base - 0.14) deep += 3;
          total += deep;
          feed.push({ round: roundName, playerId: p.id, text: name(p) + ' — deep balls: ' + (deep ? '+' + deep : 'no good') + ' (' + total + ')', value: total });
        }
      }
      return total;
    }
    function round(list, nm) {
      var rows = list.map(function (p) { feed.push({ round: nm, playerId: p.id, text: name(p) + ' steps up.', value: null }); var v = shoot(p, nm); feed.push({ round: nm, playerId: p.id, text: name(p) + ' finishes with ' + v + ' points.', value: v, final: true }); return { playerId: p.id, value: v, text: v + ' pts' }; });
      rows.sort(function (x, y) { return y.value - x.value; });
      rounds.push({ name: nm, rows: rows });
      return rows;
    }
    var players = ids.map(function (id) { return player(save, id); }).filter(Boolean);
    var r1 = round(players, 'First Round');
    var finalists = r1.slice(0, 3).map(function (x) { return player(save, x.playerId); });
    var fin = round(finalists, 'Final');
    var shoot2 = 0;
    while (fin.length > 1 && fin[0].value === fin[1].value && shoot2++ < 5) {
      var tied = fin.filter(function (x) { return x.value === fin[0].value; }).map(function (x) { return player(save, x.playerId); });
      fin = round(tied, 'Shoot-off' + (shoot2 > 1 ? ' ' + shoot2 : ''));
    }
    feed.push({ round: 'Final', text: name(player(save, fin[0].playerId)) + ' wins the 3-Point Contest!', winner: true, playerId: fin[0].playerId });
    return { kind: 'contest', unit: 'pts', rounds: rounds, feed: feed, winnerId: fin[0].playerId };
  }

  var DUNKS = ['a between-the-legs slam', 'a 360 windmill', 'an off-the-backboard alley-oop', 'a reverse tomahawk', 'a double-pump reverse', 'a cradle dunk from the dotted line',
    'an elbow hang', 'a two-handed jam over a teammate', 'a behind-the-back finish', 'a 540 attempt', 'a lob off the side of the backboard', 'a free-throw-line take-off'];
  function dunk(save, Y) {
    var r = rand(save, Y, 'dunk'), ids = rosters(save, Y).dunk, feed = [], rounds = [];
    function attempt(p, nm, n) {
      var q = (a(p, 'dunk') * 0.45 + a(p, 'vertical') * 0.35 + tn(p, 'flashyDunk') * 0.2) / 100;
      var what = DUNKS[Math.floor(r() * DUNKS.length)], tries = 1;
      while (tries < 3 && r() > 0.55 + q * 0.4) tries++;
      var made = r() < 0.6 + q * 0.4 || tries < 3;
      var judges = [], score;
      for (var j = 0; j < 5; j++) judges.push(clamp(Math.round(6 + q * 3.2 + (r() - 0.35) * 2.6 - (tries - 1) * 0.6 - (made ? 0 : 2)), 6, 10));
      score = judges.reduce(function (s, v) { return s + v; }, 0);
      feed.push({ round: nm, playerId: p.id, text: name(p) + ' — dunk ' + n + ': ' + what + (tries > 1 ? ' (attempt ' + tries + ')' : '') + (made ? '' : ', missed') + '. Judges: ' + judges.join(' · ') + ' = ' + score + (score === 50 ? ' — a perfect 50!' : ''), value: score });
      return score;
    }
    function round(list, nm) {
      var rows = list.map(function (p) { var v = attempt(p, nm, 1) + attempt(p, nm, 2); feed.push({ round: nm, playerId: p.id, text: name(p) + ' totals ' + v + '.', value: v, final: true }); return { playerId: p.id, value: v, text: v + ' / 100' }; });
      rows.sort(function (x, y) { return y.value - x.value; });
      rounds.push({ name: nm, rows: rows });
      return rows;
    }
    var r1 = round(ids.map(function (id) { return player(save, id); }).filter(Boolean), 'First Round');
    var fin = round(r1.slice(0, 2).map(function (x) { return player(save, x.playerId); }), 'Final');
    var off = 0;
    while (fin[0].value === fin[1].value && off++ < 5) fin = round(fin.map(function (x) { return player(save, x.playerId); }), 'Dunk-off');
    feed.push({ round: 'Final', text: name(player(save, fin[0].playerId)) + ' wins the Slam Dunk Contest!', winner: true, playerId: fin[0].playerId });
    return { kind: 'contest', unit: 'pts', rounds: rounds, feed: feed, winnerId: fin[0].playerId };
  }

  function skills(save, Y) {
    var r = rand(save, Y, 'skills'), ids = rosters(save, Y).skills, feed = [], rounds = [];
    function run(p, nm) {
      var t = 46 - (a(p, 'ballHandling') + a(p, 'speed')) * 0.09 + (r() - 0.5) * 3, notes = [];
      var passMiss = 0; while (passMiss < 3 && r() > 0.5 + a(p, 'pass') / 200) passMiss++;
      if (passMiss) { t += passMiss * 1.6; notes.push(passMiss + ' missed pass' + (passMiss > 1 ? 'es' : '')); }
      if (r() > 0.6 + a(p, 'layups') / 250) { t += 1.8; notes.push('missed layup'); }
      var threes = 0; while (threes < 5 && r() > 0.2 + a(p, 'threePoint') / 120) threes++;
      t += threes * 1.4; notes.push(threes ? 'needed ' + (threes + 1) + ' tries from deep' : 'hit the three first try');
      t = Math.round(t * 10) / 10;
      feed.push({ round: nm, playerId: p.id, text: name(p) + ' runs the course: ' + t.toFixed(1) + 's (' + notes.join(', ') + ').', value: t, final: true });
      return t;
    }
    function round(list, nm) {
      var rows = list.map(function (p) { var v = run(p, nm); return { playerId: p.id, value: v, text: v.toFixed(1) + 's' }; });
      rows.sort(function (x, y) { return x.value - y.value; });
      rounds.push({ name: nm, rows: rows });
      return rows;
    }
    var r1 = round(ids.map(function (id) { return player(save, id); }).filter(Boolean), 'First Round');
    var sf = round(r1.slice(0, 4).map(function (x) { return player(save, x.playerId); }), 'Semifinal');
    var fin = round(sf.slice(0, 2).map(function (x) { return player(save, x.playerId); }), 'Final');
    feed.push({ round: 'Final', text: name(player(save, fin[0].playerId)) + ' wins the Skills Challenge!', winner: true, playerId: fin[0].playerId });
    return { kind: 'contest', unit: 's', lowWins: true, rounds: rounds, feed: feed, winnerId: fin[0].playerId };
  }
  function rand(save, Y, key) { return rng('allstar:' + seedOf(save) + ':' + Y + ':' + key); }

  var CONTESTS = { three: threePoint, dunk: dunk, skills: skills };
  /** Simulate a contest (deterministic) and record it. */
  function runContest(save, key) {
    var Y = save.calendar.seasonYear, rec = seasonRec(save, Y);
    if (rec.results[key]) return rec.results[key];
    var res = CONTESTS[key](save, Y);
    rec.results[key] = res;
    var ev = EVENTS.filter(function (e) { return e.key === key; })[0];
    var w = player(save, res.winnerId);
    if (deps().news && w && w.teamId) deps().news.record(save, { type: 'award', key: 'allstar:' + Y + ':' + key, data: { playerId: res.winnerId, award: 'the ' + Season().label(Y) + ' ' + ev.name + ' champion' } });
    return res;
  }
  /** Preview a contest without recording it (Watch Live plays it back, then records). */
  function previewContest(save, key) { return CONTESTS[key](save, save.calendar.seasonYear); }
  function Season() { return deps().season; }

  /** Simulate an event instantly. */
  function simulate(save, key) {
    var ev = events(save).filter(function (e) { return e.key === key; })[0];
    if (!ev) throw new Error('No All-Star event ' + key);
    if (ev.done) return ev.result;
    if (ev.date !== save.calendar.currentDate) throw new Error(ev.name + ' is played on ' + ev.date + '.');
    if (ev.kind === 'contest') return runContest(save, key);
    var st = startGame(save, key);
    deps().engine.run(st, 'end');
    return finishGame(save, st).result;
  }
  /** Advance Day: everything left on today's All-Star schedule. */
  function simulateDay(save) {
    var n = 0;
    events(save).forEach(function (e) { if (e.playable) { simulate(save, e.key); n++; } });
    return n;
  }

  return { EVENTS: EVENTS, STYLE: STYLE, CONFIG: CONFIG, host: host, assignHost: assignHost, hostHistory: hostHistory, announceIfDue: announceIfDue, dates: dates, events: events, eventsOn: eventsOn, gameId: gameId, rosters: rosters, identity: identity, teamsFor: teamsFor,
    timeline: timeline, voting: voting, chooseGame: chooseGame, performance: performance, checkWithdrawals: checkWithdrawals, selections: selections, selectedIn: selectedIn,
    careerSelections: careerSelections, upgradeRosters: upgradeRosters, coachAppearances: coachAppearances, gameRules: gameRules,
    startGame: startGame, suspendGame: suspendGame, finishGame: finishGame, previewContest: previewContest, runContest: runContest, simulate: simulate, simulateDay: simulateDay, player: player };
});
