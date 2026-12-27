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
     rising, three, dunk, skills, fieldNotes?, fieldChanges?, excluded?, fieldExcluded? }
   three / dunk / skills are the competition fields (null: that competition was off that season).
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
   (ASMVP) and in the news. The Rising Stars Challenge shares the injury-risk
   setting; the competitions (no contact) carry no injury risk.

   Competitions (Settings › All-Star: enable + field size each; off = not
   held, skipped by events() and the schedule). Fields are invited with the
   rosters (inviteAll; never by overall rating or scoring average — see the
   invitation comment for the weights), healthy and on a roster on competition
   day; someone who can't compete by then is replaced (fieldChanges, news).
   Too few eligible: a looser standard, then a smaller field (at least two),
   else cancelled — always with the reason (fieldNotes). Players may enter
   several. No declines (there are no participation preferences) and no quotes.
     Skills Challenge  six stages (dribbling, a pass to a target, the ball up
                the floor, a layup, a mid-range jumper, a final three); stage
                times from ball handling / agility / passing / speed / layups /
                mid-range / three-point and IQ with controlled randomness; a
                miss adds time, CONFIG.skills.tries attempts then a penalty.
                A timed qualifying round, then head-to-head semifinals (top
                four) and a final (two players: just the final); shooting
                tiebreakers settle ties
     3-Point Contest five racks of five in a timed round; the fifth ball of a
                rack is a money ball (2), one rack is all money balls: 34
                possible. Every shot is recorded and the score is rebuilt from
                the shots. Rating, consistency (free throws), fatigue (stamina),
                clutch on money balls, the spot, no defenders. Top three to the
                final; one-rack shoot-offs settle ties
     Slam Dunk Contest two dunks a round; five judges score 6–10 each (50 a
                dunk), less a point a judge per extra attempt, CONFIG.dunk.miss
                for a dunk not completed in three attempts. Half the field (two
                to four) reach the final of two dunks; dunk-offs settle ties.
                Difficulty rises with dunk / vertical / athleticism and the
                flashy-dunk tendency, and so does the risk of a miss
   result = { kind: 'contest', format: 'racks-34' | 'judges-50' | 'course-6', field, unit, lowWins?, max?,
     rounds: [{ name, rows: [{ playerId, value, text, racks? | dunks? | stages? }] }], feed: [{ round, playerId, text, value, final?, winner? }],
     winnerId } or { kind: 'contest', cancelled: true, reason }. Older results (no format, a 40-point 3-Point
   Contest) stay viewable and count as titles, but aren't ranked with today's formats in records().
   Competing costs a little energy (CONFIG.energy; not logged as a game).
   honorsOf(save, pid): selections / starts / appearances (from the box score) / ASMVP / competition titles
   and entries, each with its seasons. records(save): all-time All-Star records.

   save.allStar = { version, seasons: { Y: { host, rosters, results: { key: result }, forced? } } } }
   forced (Commissioner Mode only): { game|rising: { winner, salt, tries, result }, dunk|three|skills: { winnerId, salt, field, result } };
   rosters, fields and results the commissioner changes stay ordinary records (see the Commissioner Mode section).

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
    var rec = store(save).seasons[Y], today = save.calendar.currentDate, R = rulesOf(save), ro = rec && rec.rosters;
    var RULE = { dunk: 'allStarDunk', three: 'allStarThree', skills: 'allStarSkills' };
    return EVENTS.filter(function (e) {
      if (e.kind !== 'contest' || (rec && rec.results[e.key])) return true;
      if (ro) return Array.isArray(ro[e.key]);             // fields are invited with the rosters (null: off that season)
      return R[RULE[e.key]] === 'on';
    }).map(function (e) {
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
    mvpWinBonus: 4,                                         // All-Star Game MVP: Game Score + this for the winning team
    // competitions (tools/validate-all-star-contests.js)
    dunk: { miss: 20 },                                     // a dunk not completed in three attempts
    three: { seconds: 60, move: 2.2, open: 0.05, minAttempts: 2.5, prior: 60 },   // round clock, walk between racks, no-defender lift, 3PA per team game to qualify, 3P% shrinkage
    skills: { tries: 3 },                                   // attempts at a stage before the time penalty
    energy: { dunk: 4, three: 2, skills: 3 },               // energy a competition costs (a game costs far more)
    forceTries: 600, fieldMax: 12                           // Commissioner Mode: variations tried for a forced result; largest field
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
  /* --- competition invitations ----------------------------------------------------- */
  var Tend = lazy('./player-tendencies.js', 'HDPlayerTendencies');
  var tenCache = {};
  // tendencies as the engine sees them (generated from the ratings when a player has none stored)
  function ten(p, k) {
    if (p.tendencies && typeof p.tendencies[k] === 'number') return p.tendencies[k];
    var T = Tend(), g = tenCache[p.id];
    if (!g && T && T.generate) { try { g = tenCache[p.id] = T.generate(p, 'engine'); } catch (e) { g = tenCache[p.id] = {}; } }
    return g && typeof g[k] === 'number' ? g[k] : 50;
  }
  function ment(p, k) { return p.mental && typeof p.mental[k] === 'number' ? p.mental[k] : 50; }
  function athletic(p) { return (a(p, 'speed') + a(p, 'agility')) / 2; }
  var NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
  var CONTEST_NAMES = { dunk: 'Slam Dunk Contest', three: '3-Point Contest', skills: 'Skills Challenge' };
  /*
   * Invitation scores (never the overall rating or scoring average):
   *   dunk    dunk 40% · vertical 30% · athleticism (speed + agility) 15% · flashy-dunk tendency 15%;
   *           eligible with dunk 60+ and vertical 55+ (50+ / any when the league has too few)
   *   three   three-point rating 40% · this season's 3P% (shrunk toward the rating with CONFIG.three.prior
   *           attempts, so one make in one try is nothing) 25% · attempts per game 10% · free throws
   *           (shooting consistency) 10% · three-point / catch-and-shoot / deep-range tendencies 15%;
   *           needs CONFIG.three.minAttempts per game teams have played (any once ratings are all there is)
   *   skills  ball handling 18% · passing 16% · speed 15% · agility 12% · layups 12% · mid-range 9% ·
   *           three-point 8% · basketball IQ 10%; at least a quarter of the field from the frontcourt
   *           (SF / PF / C) and a quarter from the backcourt when they can be found
   * Everyone invited is on a roster and healthy on competition day. Too few eligible: the field shrinks (at
   * least two) with a note, or the competition is cancelled and the note says why.
   */
  function threeStats(save, Y) {
    var out = {}, cs = save.careerStats && save.careerStats.players;
    Object.keys(cs || {}).forEach(function (pid) {
      var tp = 0, tpa = 0, g = 0;
      cs[pid].forEach(function (r) { if (r.seasonYear === Y && r.competition === 'regular') { tp += r.tp || 0; tpa += r.tpa || 0; g += r.g || 0; } });
      if (g) out[pid] = { tp: tp, tpa: tpa, g: g };
    });
    return out;
  }
  function invite(save, Y, key, n) {
    var dt = dates(save, Y), ok = healthyOn(save, dt && dt.saturday), C = CONFIG;
    var pool = save.players.filter(function (p) { return p.teamId && !p.retired && ok(p); });
    var score, elig = [function () { return true; }];
    if (key === 'dunk') {
      score = function (p) { return 0.40 * a(p, 'dunk') + 0.30 * a(p, 'vertical') + 0.15 * athletic(p) + 0.15 * ten(p, 'flashyDunk'); };
      elig = [function (p) { return a(p, 'dunk') >= 60 && a(p, 'vertical') >= 55; }, function (p) { return a(p, 'dunk') >= 50; }, function () { return true; }];
    } else if (key === 'three') {
      var st = threeStats(save, Y), rec = Awards() && Awards().teamRecords ? Awards().teamRecords(save, Y) : null, gp = rec ? rec.maxGp || 0 : 0;
      var minA = gp >= 10 ? Math.ceil(C.three.minAttempts * gp) : 0;
      score = function (p) {
        var s = st[p.id] || { tp: 0, tpa: 0, g: 0 }, prior = 0.25 + (a(p, 'threePoint') - 50) * 0.0035;      // the rating's expected 3P%
        var pct = (s.tp + C.three.prior * prior) / (s.tpa + C.three.prior);
        var vol = s.g ? clamp(s.tpa / s.g / 8, 0, 1) * 100 : 50;
        return 0.40 * a(p, 'threePoint') + 0.25 * clamp((pct - 0.28) / 0.17, 0, 1) * 100 + 0.10 * vol + 0.10 * a(p, 'freeThrow') +
          0.15 * (ten(p, 'threePoint') + ten(p, 'catchShoot') + ten(p, 'deepRange')) / 3;
      };
      elig = [function (p) { var s = st[p.id]; return a(p, 'threePoint') >= 60 && (!minA || (s && s.tpa >= minA)); }, function (p) { var s = st[p.id]; return !minA || (s && s.tpa >= minA / 2); }, function () { return true; }];
    } else {
      score = function (p) { return 0.18 * a(p, 'ballHandling') + 0.16 * a(p, 'pass') + 0.15 * a(p, 'speed') + 0.12 * a(p, 'agility') + 0.12 * a(p, 'layups') +
        0.09 * a(p, 'midRange') + 0.08 * a(p, 'threePoint') + 0.10 * ment(p, 'iq'); };
    }
    var list = [], level = 0;
    for (; level < elig.length; level++) { list = pool.filter(elig[level]); if (list.length >= n) break; }
    level = Math.min(level, elig.length - 1);
    list = list.map(function (p) { return { p: p, s: score(p) }; }).sort(function (x, y) { return y.s - x.s || x.p.id.localeCompare(y.p.id); });
    var picked = list.slice(0, n);
    if (key === 'skills' && list.length > n) {                 // different positions: a quarter of the field each way
      var need = Math.ceil(n / 4);
      ['front', 'back'].forEach(function (gr) {
        var have = picked.filter(function (x) { return groupOf(x.p.position) === gr; }).length;
        var extra = list.filter(function (x) { return picked.indexOf(x) === -1 && (groupOf(x.p.position) === gr); });
        while (have < need && extra.length) {
          var out = picked.slice().reverse().filter(function (x) { return groupOf(x.p.position) !== gr; })[0];
          if (!out) break;
          picked[picked.indexOf(out)] = extra.shift(); have++;
        }
      });
      picked.sort(function (x, y) { return y.s - x.s || x.p.id.localeCompare(y.p.id); });
    }
    var ids = picked.map(function (x) { return x.p.id; }), note = null;
    if (ids.length < 2) { note = 'Cancelled: fewer than two healthy players could take part.'; ids = []; }
    else if (ids.length < n) note = 'Only ' + ids.length + ' eligible players were available, so the field is ' + ids.length + ' instead of ' + n + '.';
    else if (level > 0) note = 'Not enough players met the usual standard, so the field includes players chosen on a looser one.';
    return { ids: ids, note: note };
  }
  /** Fields for the competitions that are on (null = off this season). */
  function inviteAll(save, Y) {
    var R = rulesOf(save), out = { fields: {}, notes: {} };
    deps().rules.CONTESTS.forEach(function (c) {
      if (R[c[0]] !== 'on') { out.fields[c[2]] = null; return; }
      var f = invite(save, Y, c[2], R[c[1]]);
      out.fields[c[2]] = f.ids; if (f.note) out.notes[c[2]] = f.note;
    });
    return out;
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
    var inv = inviteAll(save, Y);
    var out = {
      version: 2, chosenOn: today, format: g.format, note: g.note, roster: g.roster, teams: g.teams, selections: sel, withdrawals: [],
      votes: { date: today, pools: g.board.map(function (b) { return { key: b.key, name: b.name, rows: boardRows(b.rows, CONFIG.boardSize) }; }) },
      rising: pickRising(save, Y),
      three: inv.fields.three, dunk: inv.fields.dunk, skills: inv.fields.skills, fieldNotes: inv.notes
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
    ['skills', 'three', 'dunk'].forEach(function (k) {
      if (!Array.isArray(r[k])) return;
      news(save, 'all-star-field', Y + ':' + k, { kind: r[k].length ? 'field' : 'cancelled', key: k, name: CONTEST_NAMES[k], year: yr, ids: r[k].slice(), note: (r.fieldNotes && r.fieldNotes[k]) || null });
    });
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
    (r.excluded || []).forEach(function (x) { taken[x] = 1; });   // taken off the rosters by the commissioner: never brought back automatically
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
    var dt = dates(save, Y), G = gameRules(save), rules = Object.assign({}, STYLE.rising.rules, { injuries: G.injuries });   // injury risk covers both games
    if (key === 'game') {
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
    var E = deps().engine, sp = spec(save, Y, key), f = forcedOf(save, Y, key);
    if (f && f.winner) {
      // a forced result: seeded variations of the same game until one ends with that winner (as forced league games)
      var base = sp.seed, pick = null;
      for (var i = 0; i < CONFIG.forceTries && !pick; i++) {
        var salt = i ? 'cm' + i : '';
        sp.seed = base + (salt ? ':' + salt : '');
        var trial = E.restore(E.snapshotCustom(sp));
        E.run(trial, 'end');
        if (trial.teams[trial.score[0] > trial.score[1] ? 0 : 1].id === f.winner) pick = { salt: salt, tries: i + 1 };
      }
      f.salt = pick ? pick.salt : ''; f.tries = pick ? pick.tries : CONFIG.forceTries; f.result = pick ? 'forced' : 'natural';
      sp.seed = base + (f.salt ? ':' + f.salt : '');
    }
    return E.restore(E.snapshotCustom(sp));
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
  /**
   * Commissioner Mode: names a different All-Star Game MVP from the players who played in it. The
   * record, the career award (ASMVP) and the announcement change as if it had always been so.
   * -> { ok, reason, before, after }
   */
  function setMvp(save, Y, playerId) {
    var rec = save.allStar && save.allStar.seasons && save.allStar.seasons[Y], res = rec && rec.results && rec.results.game, box = gameBox(save, Y);
    if (!res || !box) return { ok: false, reason: 'The All-Star Game hasn’t been played.' };
    if (rulesOf(save).allStarMvp !== 'on' && !res.mvp) return { ok: false, reason: 'This league names no All-Star Game MVP.' };
    var line = null;
    [0, 1].forEach(function (t) { box[t].lines.forEach(function (l) { if (l.played && l.playerId === playerId) line = l; }); });
    if (!line || !player(save, playerId)) return { ok: false, reason: 'Only a player who played in the game can be named.' };
    var old = res.mvp;
    if (old && old.playerId === playerId) return { ok: false, reason: 'That player is already the MVP.' };
    var N = deps().news, date = null, CS = CareerStats();
    if (old) {
      var it = save.news && (save.news.items || []).filter(function (n) { return n.eventKey === 'all-star-mvp:' + Y + ':' + old.playerId; })[0];
      if (it) date = it.date;
      if (N && N.remove) N.remove(save, 'all-star-mvp', Y + ':' + old.playerId);
      if (CS && CS.removeAward) CS.removeAward(save, old.playerId, Y, 'ASMVP');
    }
    res.mvp = { playerId: playerId, pts: line.pts, reb: line.reb, ast: line.ast, line: line.pts + ' PTS, ' + line.reb + ' REB, ' + line.ast + ' AST' };
    if (N) N.record(save, { type: 'all-star-mvp', key: Y + ':' + playerId, date: date || undefined, data: { year: gameYear(save, Y), playerId: playerId, pts: line.pts, reb: line.reb, ast: line.ast } });
    if (CS && CS.addAward) CS.addAward(save, playerId, Y, 'ASMVP');
    return { ok: true, before: old, after: res.mvp };
  }
  /* --- Commissioner Mode (HDCommissioner is the only caller) ------------------------------------------
     From the announcement until the game: replace, add, remove and move players (team and starter / reserve).
     Selections drive the career record (honorsOf: selections, starts), so history follows. Until a
     competition is held: its field. Before a game: the winner (forced[key] = { winner: team id, salt, tries,
     result }); a contest's winner, before it is held or after (forced[key] = { winnerId, salt, field }): the
     contest is simulated again with seeded variations until that player wins, so every round and score is a
     genuine result. Announcements read as the league's own. */
  function forcedOf(save, Y, key) { var rec = store(save).seasons[Y]; return rec && rec.forced ? rec.forced[key] || null : null; }
  function playContest(save, Y, key, field) {
    var f = forcedOf(save, Y, key);
    if (!f || !f.winnerId || field.indexOf(f.winnerId) === -1) return CONTESTS[key](save, Y, field);
    var tries = f.salt != null && f.field === field.join() ? [f.salt] : null, natural = null;
    for (var i = 0; i < (tries ? 1 : CONFIG.forceTries); i++) {
      var salt = tries ? tries[0] : i ? 'cm' + i : '';
      TRIAL = {}; TRIAL[key] = salt;
      var res;
      try { res = CONTESTS[key](save, Y, field); } finally { TRIAL = null; }
      if (!natural) natural = res;
      if (res.winnerId === f.winnerId) { f.salt = salt; f.field = field.join(); f.result = 'forced'; return res; }
    }
    f.result = 'natural';
    return natural;
  }
  function editable(save, Y) {
    var rec = store(save).seasons[Y], r = rec && rec.rosters;
    if (!r || r.version !== 2) return { ok: false, reason: 'The All-Star rosters haven’t been announced.' };
    if (rec.results && rec.results.game) return { ok: false, reason: 'The All-Star Game has been played.' };
    if (deps().log.live(save, gameId(Y, 'game'))) return { ok: false, reason: 'The All-Star Game is under way.' };
    return { ok: true, rec: rec, r: r };
  }
  function teamOfSel(r, id) { return r.teams.filter(function (t) { return t.starters.indexOf(id) !== -1 || t.reserves.indexOf(id) !== -1; })[0] || null; }
  function eligibleStar(save, r, id) {
    var p = (save.players || []).filter(function (x) { return x.id === id; })[0];
    if (!p || !p.teamId) return 'Only a player on a roster can be named.';
    if (teamOfSel(r, id) || r.selections.some(function (x) { return x.playerId === id; })) return name(p) + ' has already been named an All-Star.';
    return null;
  }
  var ROSTER_LIMITS = { min: 8, max: 15, starters: 5 };
  // players the commissioner took off (rosters.excluded / fieldExcluded[key]): automatic replacements skip them
  function exclude(r, id, on) {
    var l = (r.excluded || []).filter(function (x) { return x !== id; });
    if (on) l.push(id);
    if (l.length) r.excluded = l; else delete r.excluded;
  }
  /** Replace a selected player with another (same team, same role). The player replaced is no longer an All-Star. */
  function replaceStar(save, Y, outId, inId) {
    var e = editable(save, Y); if (!e.ok) return e;
    var r = e.r, tm = teamOfSel(r, outId);
    if (!tm) return { ok: false, reason: 'That player isn’t on an All-Star team.' };
    var bad = eligibleStar(save, r, inId); if (bad) return { ok: false, reason: bad };
    var starter = tm.starters.indexOf(outId) !== -1, list = starter ? tm.starters : tm.reserves;
    list[list.indexOf(outId)] = inId;
    exclude(r, outId, true); exclude(r, inId, false);
    var old = r.selections.filter(function (x) { return x.playerId === outId; })[0];
    r.selections = r.selections.filter(function (x) { return x.playerId !== outId; });
    var ip = player(save, inId), first = firstSelection(save, inId, Y);
    r.selections.push({ playerId: inId, team: tm.key, role: starter ? 'starter' : 'reserve', teamId: ip.teamId, first: first });
    news(save, 'all-star-replacement', Y + ':' + outId, { year: gameYear(save, Y), playerId: outId, reason: 'withdrawn', replacementId: inId, team: tm.name, removed: true });
    if (first) news(save, 'all-star-selection', Y + ':first:' + inId, { kind: 'first', year: gameYear(save, Y), playerId: inId, replacement: true });
    return { ok: true, team: tm.name, before: old, starter: starter };
  }
  /** Name another All-Star (role 'starter' | 'reserve'). */
  function addStar(save, Y, id, teamKey, role) {
    var e = editable(save, Y); if (!e.ok) return e;
    var r = e.r, tm = r.teams.filter(function (t) { return t.key === teamKey; })[0];
    if (!tm) return { ok: false, reason: 'Choose an All-Star team.' };
    var bad = eligibleStar(save, r, id); if (bad) return { ok: false, reason: bad };
    if (tm.starters.length + tm.reserves.length >= ROSTER_LIMITS.max) return { ok: false, reason: 'The ' + tm.name + ' already have ' + ROSTER_LIMITS.max + ' players.' };
    if (role === 'starter' && tm.starters.length >= ROSTER_LIMITS.starters) return { ok: false, reason: 'The ' + tm.name + ' already have five starters: move one to the bench first.' };
    (role === 'starter' ? tm.starters : tm.reserves).push(id);
    exclude(r, id, false);
    var p = player(save, id), first = firstSelection(save, id, Y);
    r.selections.push({ playerId: id, team: tm.key, role: role === 'starter' ? 'starter' : 'reserve', teamId: p.teamId, first: first });
    news(save, 'all-star-addition', Y + ':' + id, { year: gameYear(save, Y), playerId: id, team: tm.name });
    if (first) news(save, 'all-star-selection', Y + ':first:' + id, { kind: 'first', year: gameYear(save, Y), playerId: id, replacement: true });
    return { ok: true, team: tm.name };
  }
  /** Take a player off the rosters without a replacement (no longer an All-Star). */
  function removeStar(save, Y, id) {
    var e = editable(save, Y); if (!e.ok) return e;
    var r = e.r, tm = teamOfSel(r, id);
    if (!tm) return { ok: false, reason: 'That player isn’t on an All-Star team.' };
    if (tm.starters.length + tm.reserves.length <= ROSTER_LIMITS.min) return { ok: false, reason: 'The ' + tm.name + ' need at least ' + ROSTER_LIMITS.min + ' players: replace this player instead.' };
    var starter = tm.starters.indexOf(id) !== -1;
    tm.starters = tm.starters.filter(function (x) { return x !== id; });
    tm.reserves = tm.reserves.filter(function (x) { return x !== id; });
    var old = r.selections.filter(function (x) { return x.playerId === id; })[0];
    r.selections = r.selections.filter(function (x) { return x.playerId !== id; });
    exclude(r, id, true);
    news(save, 'all-star-replacement', Y + ':' + id, { year: gameYear(save, Y), playerId: id, reason: 'withdrawn', replacementId: null, team: tm.name, removed: true });
    return { ok: true, team: tm.name, before: old, starter: starter };
  }
  /** Move a selected player to a team and role (starters at most five). */
  function moveStar(save, Y, id, teamKey, role) {
    var e = editable(save, Y); if (!e.ok) return e;
    var r = e.r, from = teamOfSel(r, id), to = r.teams.filter(function (t) { return t.key === teamKey; })[0];
    if (!from || !to) return { ok: false, reason: 'Choose a selected player and an All-Star team.' };
    var wasStarter = from.starters.indexOf(id) !== -1, starter = role === 'starter';
    if (from === to && wasStarter === starter) return { ok: false, reason: 'Nothing to change.' };
    if (starter && to.starters.filter(function (x) { return x !== id; }).length >= ROSTER_LIMITS.starters) return { ok: false, reason: 'The ' + to.name + ' already have five starters: move one to the bench first.' };
    if (from !== to && (to.starters.length + to.reserves.length >= ROSTER_LIMITS.max || from.starters.length + from.reserves.length <= ROSTER_LIMITS.min)) return { ok: false, reason: 'Each team keeps ' + ROSTER_LIMITS.min + '–' + ROSTER_LIMITS.max + ' players.' };
    from.starters = from.starters.filter(function (x) { return x !== id; });
    from.reserves = from.reserves.filter(function (x) { return x !== id; });
    (starter ? to.starters : to.reserves).push(id);
    r.selections.forEach(function (x) { if (x.playerId === id) { x.team = to.key; if (x.role !== 'replacement' || starter) x.role = starter ? 'starter' : 'reserve'; } });
    if (from.captainId === id && from !== to) from.captainId = null;
    return { ok: true, from: from.name, to: to.name, wasStarter: wasStarter, starter: starter };
  }
  /** A competition's field (until it is held): 2 to the field-size maximum, players on a roster. */
  function setField(save, Y, key, ids) {
    var rec = store(save).seasons[Y], ro = rec && rec.rosters;
    if (!CONTESTS[key]) return { ok: false, reason: 'Unknown competition.' };
    if (!ro || !Array.isArray(ro[key])) return { ok: false, reason: 'The ' + CONTEST_NAMES[key] + ' isn’t being held.' };
    if (rec.results && rec.results[key]) return { ok: false, reason: 'The ' + CONTEST_NAMES[key] + ' has been held.' };
    ids = (ids || []).filter(function (x, i, l) { return x && l.indexOf(x) === i; });
    if (ids.length < 2 || ids.length > CONFIG.fieldMax) return { ok: false, reason: 'Choose 2–' + CONFIG.fieldMax + ' players.' };
    var bad = ids.filter(function (x) { var p = (save.players || []).filter(function (q) { return q.id === x; })[0]; return !p || !p.teamId; })[0];
    if (bad) return { ok: false, reason: 'Only players on a roster can compete.' };
    var before = ro[key].slice(), outs = before.filter(function (x) { return ids.indexOf(x) === -1; }), ins = ids.filter(function (x) { return before.indexOf(x) === -1; });
    ro[key] = ids.slice();
    var fx = ro.fieldExcluded || (ro.fieldExcluded = {});
    fx[key] = (fx[key] || []).filter(function (x) { return ids.indexOf(x) === -1; }).concat(outs);
    outs.forEach(function (x, i) { news(save, 'all-star-field', Y + ':' + key + ':out:' + x, { kind: 'withdraw', key: key, name: CONTEST_NAMES[key], playerId: x, replacementId: ins[i] || null }); });
    return { ok: true, before: before, after: ids.slice() };
  }
  /** Force a game's winner (key game | rising; teamId as in identity(), or null to clear) before it is played. */
  function forceGame(save, Y, key, teamId) {
    var rec = store(save).seasons[Y], ev = events(save, Y).filter(function (x) { return x.key === key && x.kind === 'game'; })[0];
    if (!ev || !rec || !rec.rosters) return { ok: false, reason: 'That game isn’t scheduled yet.' };
    if (rec.results && rec.results[key]) return { ok: false, reason: ev.name + ' has been played.' };
    if (deps().log.live(save, gameId(Y, key))) return { ok: false, reason: ev.name + ' is under way.' };
    var ids = identity(save, Y, key).map(function (t) { return t.id; });
    if (teamId != null && ids.indexOf(teamId) === -1) return { ok: false, reason: 'Choose one of the two teams.' };
    var before = forcedOf(save, Y, key);
    rec.forced = rec.forced || {};
    if (teamId == null) delete rec.forced[key]; else rec.forced[key] = { winner: teamId };
    return { ok: true, name: ev.name, before: before ? before.winner : null };
  }
  /** Force (before it is held) or override (after) a competition's winner; null clears a pending force. */
  function forceContest(save, Y, key, playerId) {
    var rec = store(save).seasons[Y], ro = rec && rec.rosters, res = rec && rec.results && rec.results[key];
    if (!CONTESTS[key] || !ro) return { ok: false, reason: 'The ' + (CONTEST_NAMES[key] || 'competition') + ' isn’t being held.' };
    rec.forced = rec.forced || {};
    var prev = rec.forced[key] || null;
    if (!res) {
      if (playerId == null) { delete rec.forced[key]; return { ok: true, before: prev && prev.winnerId, after: null }; }
      if (!Array.isArray(ro[key]) || ro[key].indexOf(playerId) === -1) return { ok: false, reason: 'Choose a player in the field.' };
      rec.forced[key] = { winnerId: playerId };
      return { ok: true, before: prev && prev.winnerId, after: playerId, held: false };
    }
    if (res.cancelled) return { ok: false, reason: 'The ' + CONTEST_NAMES[key] + ' was cancelled.' };
    if (playerId === res.winnerId) return { ok: false, reason: 'That player already won it.' };
    if (res.field.indexOf(playerId) === -1) return { ok: false, reason: 'Choose a player who competed.' };
    rec.forced[key] = { winnerId: playerId };
    var again = playContest(save, Y, key, res.field.slice());
    if (again.winnerId !== playerId) { if (prev) rec.forced[key] = prev; else delete rec.forced[key]; return { ok: false, reason: 'No version of the contest could be found with that winner.' }; }
    var oldWinner = res.winnerId;
    rec.results[key] = again;
    var fin = again.rounds.filter(function (x) { return x.name === 'Final'; })[0], wr = fin && fin.rows.filter(function (x) { return x.playerId === playerId; })[0];
    var N = deps().news;
    if (N && N.revise) N.revise(save, { type: 'all-star-contest', key: Y + ':' + key, data: { key: key, name: CONTEST_NAMES[key], year: gameYear(save, Y), playerId: playerId, value: wr ? wr.value : null, max: again.max || null } });
    return { ok: true, before: oldWinner, after: playerId, held: true };
  }
  /** What the commissioner can change now (for the UI). */
  function commissionerState(save, Y) {
    var rec = store(save).seasons[Y], e = editable(save, Y), out = { rosters: e.ok, reason: e.ok ? null : e.reason, games: [], contests: [] };
    if (!rec || !rec.rosters) return out;
    var evs = events(save, Y);
    evs.forEach(function (ev) {
      var f = forcedOf(save, Y, ev.key), res = rec.results && rec.results[ev.key];
      if (ev.kind === 'game') out.games.push({ key: ev.key, name: ev.name, done: !!res, live: !!deps().log.live(save, gameId(Y, ev.key)), teams: res ? [] : identity(save, Y, ev.key), forced: f ? f.winner : null });
      else out.contests.push({ key: ev.key, name: ev.name, done: !!res, cancelled: !!(res && res.cancelled), field: res ? competed(res) : (Array.isArray(rec.rosters[ev.key]) ? rec.rosters[ev.key].slice() : []), winnerId: res ? res.winnerId : null, forced: f ? f.winnerId : null });
    });
    return out;
  }
  /** The players who played in the All-Star Game. -> [{ playerId, name, team, pts, reb, ast }] */
  function mvpCandidates(save, Y) {
    var box = gameBox(save, Y), out = [];
    if (!box) return out;
    [0, 1].forEach(function (t) { box[t].lines.forEach(function (l) { if (l.played) out.push({ playerId: l.playerId, name: l.name, team: box[t].name, pts: l.pts, reb: l.reb, ast: l.ast }); }); });
    return out.sort(function (a, b) { return b.pts - a.pts; });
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
  // Each contest returns { kind: 'contest', format, unit, lowWins?, max?, field, rounds: [{ name, rows: [{ playerId, value, text }] }],
  //   feed: [{ text, round, playerId, value, final?, winner? }], winnerId } — every value is rebuilt from the recorded attempts.
  function his(p) { return Personnel() && Personnel().fill ? Personnel().fill('{his}', p) : 'their'; }
  function short(p) { return p ? p.firstName.charAt(0) + '. ' + p.lastName : '—'; }
  var ORD = ['first', 'second', 'third', 'fourth', 'fifth'];
  var NUM = ['zero', 'one', 'two', 'three', 'four', 'five'];
  var TRIAL = null;   // a forced contest's salt while it is being searched / replayed (Commissioner Mode); null = the natural stream
  function rand(save, Y, key) { return rng('allstar:' + seedOf(save) + ':' + Y + ':' + key + (TRIAL && TRIAL[key] ? ':' + TRIAL[key] : '')); }
  function sortRows(rows, low) { return rows.sort(function (x, y) { return (low ? x.value - y.value : y.value - x.value) || x.order - y.order; }); }
  // break ties on the line: the tied players go again (tiebreak(list) -> rows) until it's settled
  function cutWithTies(rows, k, low, tiebreak) {
    if (rows.length <= k) return rows.slice();
    var line = rows[k - 1].value, above = rows.filter(function (r) { return low ? r.value < line : r.value > line; }), tied = rows.filter(function (r) { return r.value === line; });
    if (above.length + tied.length <= k) return rows.slice(0, k);
    var need = k - above.length, guard = 0;
    while (tied.length > need && guard++ < 6) {
      var res = tiebreak(tied.map(function (r) { return r.playerId; }));
      var mark = res[need - 1].value, keep = res.filter(function (r) { return low ? r.value < mark : r.value > mark; });
      if (keep.length === need) { tied = keep; break; }
      var t2 = res.filter(function (r) { return r.value === mark; });
      if (keep.length + t2.length === need || guard === 6) { tied = res.slice(0, need); break; }
      above = above.concat(keep.map(function (r) { return rows.filter(function (x) { return x.playerId === r.playerId; })[0]; }));
      need -= keep.length; tied = t2;
    }
    var ids = {}; above.concat(tied).forEach(function (r) { ids[r.playerId] = 1; });
    return rows.filter(function (r) { return ids[r.playerId]; });
  }

  /* Slam Dunk Contest: an opening round of two dunks each, then a final of two. Five judges score a completed dunk
     6–10 each (50 possible), less a point a judge for each extra attempt; a dunk not completed in three attempts
     scores CONFIG.dunk.miss. Ties for the final or the title: a dunk-off. */
  var DUNKS = [['two-handed jam', 1], ['tomahawk slam', 1], ['reverse dunk', 2], ['windmill', 2], ['cradle dunk', 2], ['alley-oop off the backboard', 3],
    ['reverse windmill dunk', 3], ['between-the-legs slam', 4], ['360 windmill', 4], ['free-throw-line take-off', 4], ['dunk over a teammate', 4], ['behind-the-back slam', 5], ['540 dunk', 5]];
  function dunk(save, Y, field) {
    var r = rand(save, Y, 'dunk'), feed = [], rounds = [], C = CONFIG.dunk, order = {};
    field.forEach(function (id, i) { order[id] = i; });
    function one(p, nm, n) {
      var q = (0.45 * a(p, 'dunk') + 0.35 * a(p, 'vertical') + 0.20 * athletic(p)) / 100, flair = ten(p, 'flashyDunk') / 100;
      var diff = clamp(Math.round(0.8 + q * 2.5 + flair * 1.5 + (r() - 0.5) * 2), 1, 5);
      var pool = DUNKS.filter(function (d) { return d[1] === diff; }), move = pool[Math.floor(r() * pool.length)][0];
      var pMake = clamp(0.93 - 0.09 * diff + (q - 0.6) * 0.7, 0.25, 0.97), tries = 0, made = false;
      while (tries < 3 && !made) {
        tries++;
        if (r() < pMake) made = true;
        else feed.push({ round: nm, playerId: p.id, text: short(p) + ' misses ' + his(p) + ' ' + ORD[tries - 1] + ' attempt.', value: null });
      }
      var score, judges = [];
      if (!made) { score = C.miss; feed.push({ round: nm, playerId: p.id, text: p.lastName + ' can’t complete the ' + move + '. Score: ' + score + '/50.', value: score }); return { score: score, made: false, tries: tries, move: move, diff: diff }; }
      var exec = q + (r() - 0.5) * 0.35;
      for (var j = 0; j < 5; j++) judges.push(clamp(Math.round(4.9 + diff * 0.5 + (exec - 0.6) * 6 + (r() - 0.5) * 2 - (tries - 1)), 6, 10));
      score = judges.reduce(function (s, v) { return s + v; }, 0);
      var how = tries === 1 ? short(p) + ' completes a' + (/^[aeiou]/i.test(move) ? 'n ' : ' ') + move + '.' : p.lastName + ' completes the dunk on ' + his(p) + ' ' + ORD[tries - 1] + ' attempt.';
      feed.push({ round: nm, playerId: p.id, text: how + (tries === 1 ? ' Judges’ score: ' : ' Score: ') + score + '/50' + (score === 50 ? ' — a perfect 50!' : score >= 47 ? ' — a sensational dunk.' : '') + ' (' + judges.join(' · ') + ')', value: score });
      return { score: score, made: true, tries: tries, move: move, diff: diff, judges: judges };
    }
    function round(ids, nm, dunks) {
      var rows = ids.map(function (id) {
        var p = player(save, id), d = [];
        for (var i = 0; i < dunks; i++) d.push(one(p, nm, i + 1));
        var v = d.reduce(function (s, x) { return s + x.score; }, 0);
        feed.push({ round: nm, playerId: id, text: short(p) + (dunks > 1 ? ' totals ' + v + '/' + 50 * dunks + '.' : ': ' + v + '/50.'), value: v, final: true });
        return { playerId: id, value: v, text: v + ' / ' + 50 * dunks, dunks: d, order: order[id] };
      });
      sortRows(rows); rounds.push({ name: nm, rows: rows });
      return rows;
    }
    var offs = 0;
    function dunkOff(ids) { offs++; return round(ids, 'Dunk-off' + (offs > 1 ? ' ' + offs : ''), 1); }
    var nFinal = field.length <= 3 ? field.length : Math.min(4, Math.max(2, Math.floor(field.length / 2)));
    var r1 = field.length > nFinal ? round(field, 'Opening Round', 2) : null;
    var finalists = r1 ? cutWithTies(r1, nFinal, false, dunkOff).map(function (x) { return x.playerId; }) : field.slice();
    var fin = round(finalists, 'Final', 2);
    var top = cutWithTies(fin, 1, false, dunkOff);
    var w = top[0].playerId;
    feed.push({ round: 'Final', playerId: w, text: name(player(save, w)) + ' wins the Slam Dunk Contest!', winner: true });
    return { kind: 'contest', format: 'judges-50', unit: 'pts', field: field.slice(), rounds: rounds, feed: feed, winnerId: w };
  }

  /* 3-Point Contest: five racks of five (corner, wing, top, wing, corner) in a CONFIG.three.seconds-second round.
     A rack's last ball is a money ball (2); the player's chosen money-ball rack is all money balls: 4 × 6 + 10 = 34.
     Shooting without defenders: the three-point rating plus a no-defense lift, shooting consistency (free throws),
     fatigue over the round (stamina), clutch on money balls, the spot; time runs out on slow shooters. The top three
     reach the final; ties are settled with a one-rack shoot-off. */
  var SPOTS = ['left corner', 'left wing', 'top of the key', 'right wing', 'right corner'];
  function threePoint(save, Y, field) {
    var r = rand(save, Y, 'three'), feed = [], rounds = [], C = CONFIG.three, order = {};
    field.forEach(function (id, i) { order[id] = i; });
    function makeP(p, spot, money, shot) {
      var v = 0.20 + (a(p, 'threePoint') - 50) * 0.007 + C.open + (a(p, 'freeThrow') - 60) * 0.0015;
      v -= shot * 0.0035 * (100 - a(p, 'stamina')) / 50;                        // tiring through the round
      if (spot === 0 || spot === 4) v += 0.03; else if (spot === 2) v -= 0.01;
      if (money) v += (ment(p, 'clutch') - 50) * 0.001;
      return clamp(v, 0.12, 0.85);
    }
    function shootRound(p, nm, racks) {
      var moneyRack = racks === 5 ? (r() < 0.7 ? (r() < 0.5 ? 0 : 4) : Math.floor(r() * 5)) : -1;
      var clock = C.seconds, shot = 0, total = 0, log = [];
      var pace = 2.25 - (a(p, 'speed') - 50) * 0.006;
      for (var k = 0; k < racks; k++) {
        var spot = racks === 5 ? k : 2, balls = [], pts = 0;
        if (k > 0) clock -= C.move;
        for (var b = 0; b < 5; b++) {
          var money = k === moneyRack || b === 4;
          if (racks === 5) { clock -= pace + (r() - 0.5) * 0.3; if (clock < 0) { balls.push({ money: money, made: false, late: true }); continue; } }
          var made = r() < makeP(p, spot, money, shot++);
          balls.push({ money: money, made: made });
          if (made) pts += money ? 2 : 1;
        }
        total += pts;
        var makes = balls.filter(function (x) { return x.made; }).length, late = balls.filter(function (x) { return x.late; }).length;
        feed.push({ round: nm, playerId: p.id, value: total, text: (k === moneyRack ? p.lastName + ' finishes the money-ball rack with ' + pts + ' points.' :
          short(p) + ' makes ' + NUM[makes] + ' of five shots from the ' + SPOTS[spot] + '.') + (late ? ' Time expires with ' + NUM[late] + ' ball' + (late > 1 ? 's' : '') + ' left.' : '') + ' (' + total + ')' });
        log.push({ spot: SPOTS[spot], money: k === moneyRack, balls: balls, points: pts });
      }
      var check = log.reduce(function (s, x) { return s + x.balls.reduce(function (t, b) { return t + (b.made ? (b.money ? 2 : 1) : 0); }, 0); }, 0);
      if (check !== total) throw new Error('3-Point Contest score mismatch');
      return { total: total, racks: log };
    }
    function round(ids, nm, racks) {
      var rows = ids.map(function (id) {
        var p = player(save, id); feed.push({ round: nm, playerId: id, text: short(p) + ' steps up.', value: null });
        var s = shootRound(p, nm, racks), max = racks === 5 ? 34 : 6;
        feed.push({ round: nm, playerId: id, text: 'Final score: ' + s.total + '/' + max + '.', value: s.total, final: true });
        return { playerId: id, value: s.total, text: s.total + ' / ' + max, racks: s.racks, order: order[id] };
      });
      sortRows(rows); rounds.push({ name: nm, rows: rows });
      return rows;
    }
    var offs = 0;
    function shootOff(ids) { offs++; return round(ids, 'Shoot-off' + (offs > 1 ? ' ' + offs : ''), 1); }
    var nFinal = Math.min(3, field.length);
    var r1 = field.length > nFinal ? round(field, 'First Round', 5) : null;
    var finalists = r1 ? cutWithTies(r1, nFinal, false, shootOff).map(function (x) { return x.playerId; }) : field.slice();
    var fin = round(finalists, 'Final', 5);
    var w = cutWithTies(fin, 1, false, shootOff)[0].playerId;
    feed.push({ round: 'Final', playerId: w, text: name(player(save, w)) + ' wins the 3-Point Contest!', winner: true });
    return { kind: 'contest', format: 'racks-34', max: 34, unit: 'pts', field: field.slice(), rounds: rounds, feed: feed, winnerId: w };
  }

  /* Skills Challenge: a six-stage course — dribbling through obstacles, a pass through a target, the ball up the
     floor, a layup, a mid-range jumper and a final three. Stage times come from the relevant ratings (and
     basketball IQ) with controlled randomness; each miss adds time and a stage gives up after CONFIG.skills.tries
     attempts with a time penalty, so a run always ends. A timed qualifying round (everyone) sends the fastest four
     (two in a field of three; none when there are only two) to head-to-head semifinals and a final; a tie is
     settled with a shooting tiebreaker. */
  function skills(save, Y, field) {
    var r = rand(save, Y, 'skills'), feed = [], rounds = [], C = CONFIG.skills, order = {};
    field.forEach(function (id, i) { order[id] = i; });
    function tryStage(p, nm, label, pMake, missCost, penalty, finishText) {
      var t = 0, n = 0;
      while (n < C.tries) {
        n++;
        if (r() < pMake) { if (n > 1) feed.push({ round: nm, playerId: p.id, text: p.lastName + ' completes the ' + label + ' on ' + his(p) + ' ' + ORD[n - 1] + ' attempt.', value: null }); else if (finishText) feed.push({ round: nm, playerId: p.id, text: finishText, value: null }); return { t: t, n: n, ok: true }; }
        t += missCost;
        if (n === 1) feed.push({ round: nm, playerId: p.id, text: p.lastName + ' misses ' + his(p) + ' first ' + label.replace(/ challenge$/, '') + ' attempt.', value: null });
      }
      feed.push({ round: nm, playerId: p.id, text: p.lastName + ' can’t finish the ' + label + ': a ' + penalty.toFixed(1) + '-second penalty.', value: null });
      return { t: t + penalty, n: n, ok: false };
    }
    function run(p, nm) {
      var iq = (ment(p, 'iq') - 50) * 0.012, stages = [];
      var drib = 8.5 - (a(p, 'ballHandling') - 50) * 0.035 - (a(p, 'agility') - 50) * 0.018 + (r() - 0.5) * 0.8;
      feed.push({ round: nm, playerId: p.id, text: short(p) + ' completes the dribbling course in ' + drib.toFixed(1) + ' seconds.', value: null });
      stages.push(drib);
      var pass = tryStage(p, nm, 'passing challenge', 0.55 + (a(p, 'pass') - 50) * 0.008, 1.2, 2.5, null); stages.push(4.6 + pass.t);
      var adv = 6.0 - (a(p, 'speed') - 50) * 0.022 + (r() - 0.5) * 0.5; stages.push(adv);
      var lay = tryStage(p, nm, 'layup', 0.78 + (a(p, 'layups') - 50) * 0.006, 1.0, 2.0, null); stages.push(3.4 + lay.t);
      var mid = tryStage(p, nm, 'mid-range jumper', 0.45 + (a(p, 'midRange') - 50) * 0.008, 1.1, 2.5, null); stages.push(4.4 + mid.t);
      var three = tryStage(p, nm, 'final three-pointer', 0.33 + (a(p, 'threePoint') - 50) * 0.008, 1.3, 3.0, p.lastName + ' makes the final three-pointer.'); stages.push(4.8 + three.t);
      var total = Math.round((stages.reduce(function (s, x) { return s + x; }, 0) - iq) * 10) / 10;
      return { time: total, stages: stages.map(function (x) { return Math.round(x * 10) / 10; }) };
    }
    function round(ids, nm) {
      var rows = ids.map(function (id) {
        var p = player(save, id), s = run(p, nm);
        feed.push({ round: nm, playerId: id, text: 'Final time: ' + s.time.toFixed(1) + ' seconds.', value: s.time, final: true });
        return { playerId: id, value: s.time, text: s.time.toFixed(1) + 's', stages: s.stages, order: order[id] };
      });
      sortRows(rows, true); rounds.push({ name: nm, rows: rows });
      return rows;
    }
    var tbs = 0;
    function tiebreak(ids) {          // shooting race: time to make a three, CONFIG.skills.tries shots at most
      tbs++;
      var nm = 'Tiebreaker' + (tbs > 1 ? ' ' + tbs : '');
      var rows = ids.map(function (id) {
        var p = player(save, id), res = tryStage(p, nm, 'tiebreaker three', 0.33 + (a(p, 'threePoint') - 50) * 0.008, 1.3, 3.0, p.lastName + ' hits the tiebreaker three.');
        var v = Math.round((1.8 + res.t + (r() - 0.5) * 0.4) * 10) / 10;
        feed.push({ round: nm, playerId: id, text: short(p) + ': ' + v.toFixed(1) + ' seconds.', value: v, final: true });
        return { playerId: id, value: v, text: v.toFixed(1) + 's', order: order[id] };
      });
      sortRows(rows, true); rounds.push({ name: nm, rows: rows });
      return rows;
    }
    function duel(a1, b1, nm) {
      var rows = round([a1, b1], nm);
      return cutWithTies(rows, 1, true, tiebreak)[0].playerId;
    }
    var w;
    if (field.length === 2) w = duel(field[0], field[1], 'Final');
    else {
      var q = round(field, 'Qualifying Round'), nQ = field.length >= 4 ? 4 : 2;
      var adv = cutWithTies(q, nQ, true, tiebreak).map(function (x) { return x.playerId; });
      if (nQ === 4) { var s1 = duel(adv[0], adv[3], 'Semifinal 1'), s2 = duel(adv[1], adv[2], 'Semifinal 2'); w = duel(s1, s2, 'Final'); }
      else w = duel(adv[0], adv[1], 'Final');
    }
    var fr = rounds.filter(function (x) { return x.name === 'Final'; })[0], wt = fr.rows.filter(function (x) { return x.playerId === w; })[0];
    feed.push({ round: 'Final', playerId: w, text: name(player(save, w)) + ' wins the Skills Challenge with a final time of ' + wt.value.toFixed(1) + ' seconds!', winner: true });
    return { kind: 'contest', format: 'course-6', unit: 's', lowWins: true, field: field.slice(), rounds: rounds, feed: feed, winnerId: w, winningTime: wt.value };
  }

  var CONTESTS = { three: threePoint, dunk: dunk, skills: skills };
  function fieldOf(save, Y, key) {
    var rec = store(save).seasons[Y], ro = rec && rec.rosters;
    return ro && Array.isArray(ro[key]) ? ro[key] : null;
  }
  /** A contest's field on competition day: anyone hurt or off a roster since the invitation is replaced (CONFIG order). */
  function contestReady(save, Y, key) {
    var rec = store(save).seasons[Y], ro = rec && rec.rosters, field = fieldOf(save, Y, key);
    if (!field || !field.length) return field;
    var dt = dates(save, Y), ok = healthyOn(save, dt && dt.saturday), changed = false;
    var next = field.map(function (id) {
      var p = player(save, id);
      if (p && p.teamId && ok(p)) return id;
      var taken = {}; field.forEach(function (x) { taken[x] = 1; });
      ((ro.fieldExcluded && ro.fieldExcluded[key]) || []).forEach(function (x) { taken[x] = 1; });
      var alt = invite(save, Y, key, field.length + 6).ids.filter(function (x) { return !taken[x]; })[0] || null;
      (ro.fieldChanges || (ro.fieldChanges = [])).push({ key: key, playerId: id, replacementId: alt, date: save.calendar.currentDate });
      news(save, 'all-star-field', Y + ':' + key + ':out:' + id, { kind: 'withdraw', key: key, name: CONTEST_NAMES[key], playerId: id, replacementId: alt });
      changed = true;
      return alt;
    }).filter(Boolean);
    if (changed) ro[key] = next;
    return next;
  }
  // fatigue from taking part: a small energy cost (HDEnergy condition), far less than a game. Not logged as a game
  // (no minutes were played); runContest records a contest once, so this happens once.
  function contestEnergy(save, Y, key, res) {
    var E = Energy(); if (!E || !E.cond) return;
    var cost = CONFIG.energy[key] || 2;
    res.field.forEach(function (id) { var p = player(save, id); if (p && p.teamId) { var c = E.cond(p); c.energy = Math.max(0, Math.round((c.energy - cost) * 10) / 10); } });
  }
  /** Simulate a contest (deterministic) and record it. A cancelled competition records why. */
  function runContest(save, key) {
    var Y = save.calendar.seasonYear, rec = seasonRec(save, Y);
    if (rec.results[key]) return rec.results[key];
    var res = previewContest(save, key);
    rec.results[key] = res;
    if (res.cancelled) return res;
    contestEnergy(save, Y, key, res);
    var w = player(save, res.winnerId), yr = gameYear(save, Y);
    var fin = res.rounds.filter(function (x) { return x.name === 'Final'; })[0], wr = fin && fin.rows.filter(function (x) { return x.playerId === res.winnerId; })[0];
    if (w) news(save, 'all-star-contest', Y + ':' + key, { key: key, name: CONTEST_NAMES[key], year: yr, playerId: res.winnerId, value: wr ? wr.value : null, max: res.max || null });
    return res;
  }
  /** Run a contest without recording it (Watch plays it back, then records the same result). */
  function previewContest(save, key) {
    var Y = save.calendar.seasonYear, field = contestReady(save, Y, key);
    if (!field || field.length < 2) {
      var ro = store(save).seasons[Y] && store(save).seasons[Y].rosters;
      return { kind: 'contest', cancelled: true, reason: (ro && ro.fieldNotes && ro.fieldNotes[key]) || 'Cancelled: fewer than two healthy players could take part.', field: field || [], rounds: [], feed: [], winnerId: null };
    }
    return playContest(save, Y, key, field);
  }
  function Season() { return deps().season; }

  /* --- history: profile honors and all-time records -------------------------------- */
  function seasonYears(save) {
    var st = save.allStar && save.allStar.seasons;
    return Object.keys(st || {}).filter(function (y) { return st[y] && (st[y].rosters || Object.keys(st[y].results || {}).length); }).map(Number).sort(function (a, b) { return b - a; });
  }
  // the players who competed in a recorded contest (older results have no field: the first round's rows)
  function competed(res) {
    if (!res || res.kind !== 'contest' || res.cancelled) return [];
    if (Array.isArray(res.field)) return res.field.slice();
    return res.rounds && res.rounds[0] ? res.rounds[0].rows.map(function (r) { return r.playerId; }) : [];
  }
  // the All-Star Game box score (game logs of All-Star games are never pruned), or null
  function gameBox(save, Y) {
    var L = deps().log, rec = L && L.get(save, gameId(Y, 'game'));
    return rec ? L.box(rec) : null;
  }
  // named a starter: chosen as one, or moved into the starting lineup for a withdrawn starter
  function startersIn(ro) {
    if (!ro || !ro.selections) return [];
    var ids = ro.selections.filter(function (x) { return x.role === 'starter'; }).map(function (x) { return x.playerId; });
    (ro.withdrawals || []).forEach(function (w) { if (w.promotedId) ids.push(w.promotedId); });
    return ids;
  }
  /**
   * A player's All-Star record -> { selections, starts, appearances, asmvp, contests: { dunk|three|skills: { wins, entries } } }
   * (each a list of season years). A selection is being named an All-Star (replacements included); an
   * appearance is playing in the game (the box score); a start is being named a starter.
   */
  function honorsOf(save, pid) {
    var st = save.allStar && save.allStar.seasons, out = { selections: [], starts: [], appearances: [], asmvp: [], contests: { dunk: { wins: [], entries: [] }, three: { wins: [], entries: [] }, skills: { wins: [], entries: [] } } };
    seasonYears(save).slice().reverse().forEach(function (Y) {
      var rec = st[Y], ro = rec.rosters, res = rec.results || {};
      if (selectedIn(rec).indexOf(pid) !== -1) out.selections.push(Y);
      if (startersIn(ro).indexOf(pid) !== -1) out.starts.push(Y);
      if (res.game) {
        var box = gameBox(save, Y);
        if (box && box.some(function (t) { return t.lines.some(function (l) { return l.playerId === pid && l.played; }); })) out.appearances.push(Y);
        if (res.game.mvp && res.game.mvp.playerId === pid) out.asmvp.push(Y);
      }
      ['dunk', 'three', 'skills'].forEach(function (k) {
        if (competed(res[k]).indexOf(pid) !== -1) out.contests[k].entries.push(Y);
        if (res[k] && res[k].winnerId === pid) out.contests[k].wins.push(Y);
      });
    });
    return out;
  }
  /**
   * All-time records -> { most: { selections, starts, asmvp, dunk, three, skills: [{ playerId, n }] },
   *   gamePts: [{ playerId, Y, pts }], three: [{ playerId, Y, value, round }], skills: [{ playerId, Y, value, round }] }
   * Top `n` each (ties at the line kept). The 3-Point and Skills records compare only results in today's
   * formats (34-point racks; the six-stage course): older contests used other scoring and aren't ranked with them.
   */
  function records(save, n) {
    n = n || 10;
    var st = save.allStar && save.allStar.seasons, tally = { selections: {}, starts: {}, asmvp: {}, dunk: {}, three: {}, skills: {} }, gamePts = [], three = [], skl = [];
    function add(k, id) { tally[k][id] = (tally[k][id] || 0) + 1; }
    seasonYears(save).forEach(function (Y) {
      var rec = st[Y], res = rec.results || {};
      selectedIn(rec).forEach(function (id) { add('selections', id); });
      startersIn(rec.rosters).forEach(function (id) { add('starts', id); });
      if (res.game) {
        if (res.game.mvp) add('asmvp', res.game.mvp.playerId);
        (gameBox(save, Y) || []).forEach(function (t) { t.lines.forEach(function (l) { if (l.played) gamePts.push({ playerId: l.playerId, Y: Y, pts: l.pts }); }); });
      }
      ['dunk', 'three', 'skills'].forEach(function (k) { if (res[k] && res[k].winnerId) add(k, res[k].winnerId); });
      if (res.three && res.three.format === 'racks-34') res.three.rounds.forEach(function (r) { if (!/^Shoot-off/.test(r.name)) r.rows.forEach(function (x) { three.push({ playerId: x.playerId, Y: Y, value: x.value, round: r.name }); }); });
      if (res.skills && res.skills.format === 'course-6') res.skills.rounds.forEach(function (r) { if (!/^Tiebreaker/.test(r.name)) r.rows.forEach(function (x) { skl.push({ playerId: x.playerId, Y: Y, value: x.value, round: r.name }); }); });
    });
    function top(list, key, low) {
      list.sort(function (a, b) { return (low ? a[key] - b[key] : b[key] - a[key]) || a.Y - b.Y || String(a.playerId).localeCompare(String(b.playerId)); });
      if (list.length <= n) return list;
      var line = list[n - 1][key];
      return list.filter(function (x, i) { return i < n || x[key] === line; });
    }
    var most = {};
    Object.keys(tally).forEach(function (k) { most[k] = top(Object.keys(tally[k]).map(function (id) { return { playerId: id, n: tally[k][id], Y: 0 }; }), 'n'); });
    return { most: most, gamePts: top(gamePts, 'pts'), three: top(three, 'value'), skills: top(skl, 'value', true) };
  }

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
    inviteAll: inviteAll, CONTEST_NAMES: CONTEST_NAMES, seasonYears: seasonYears, honorsOf: honorsOf, records: records, competed: competed, gameBox: gameBox, contestReady: contestReady,
    setMvp: setMvp, mvpCandidates: mvpCandidates, ROSTER_LIMITS: ROSTER_LIMITS, replaceStar: replaceStar, addStar: addStar, removeStar: removeStar, moveStar: moveStar,
    setField: setField, forceGame: forceGame, forceContest: forceContest, forcedOf: forcedOf, commissionerState: commissionerState,
    startGame: startGame, suspendGame: suspendGame, finishGame: finishGame, previewContest: previewContest, runContest: runContest, simulate: simulate, simulateDay: simulateDay, player: player };
});
