/* ==========================================================================
   HOOPS DYNASTY — rivalries (scripts/rivalries.js, HDRivalries; model, no DOM)

   Franchise and player rivalries that grow out of recorded league events:
   close games, overtimes, buzzer-beaters, comebacks, late-season games
   between contenders, playoff series (round, Game 7s, repeat meetings),
   double technicals and ejections, trades of significant players between two
   franchises, scoring duels, contested game-winners and award races. Nothing
   is assigned at random and no NBA / WNBA rivalry is copied; geography and
   divisions only lay a small foundation (below the Developing line).

   STORAGE  save.rivalries = {
     version, since (date tracking began), backfilled [seasonYear] (seasons
     rebuilt from stored results at upgrade), txSeq (transaction cursor),
     teams:   { 'idA|idB': Rec }     one canonical record per pair: ids sorted, so
     players: { 'idA|idB': Rec }     the order of the participants never matters
     seen:    { [Y]: { gameId | 'sr:'+seriesId | 'award:'+Y: 1 } }   processed once
     wl:      { Y, teams: { id: [w, l] } }   regular-season record as of each game
     pend:    { 'idA|idB': { Y, v, n } }   game-level player encounters (duels, game-winners,
              double technicals) of pairs without a record yet; a pair gets one at
              CONFIG.playerStart (3); cleared each season
   }
   Rec = { id 't:A|B' | 'p:A|B', type 'team' | 'player', ids [A, B] (permanent ids),
     base (team: geography / division foundation, 0–14, never decays, recomputed
       each season so realignment and relocation count; off with League Rules ›
       Geographic Rivalries), value (organic intensity: grows from events, decays),
     peak, peakDate, peakSeason (highest intensity ever: never lowered),
     established, establishedSeason (first time the intensity reached 20),
     last (date of the most recent meaningful encounter), dormant (bool),
     level (highest class announced while active: drives 'level' events),
     sea { Y, n, gain } (this season's regular-season events, for diminishing returns),
     h2h (team): { reg [a, b], post [a, b], series [a, b], finals [a, b],
       cur { Y, reg [a, b], post [a, b] }, streak [side, n], best [a, b],
       big [{ m, g, d, Y, sc } | null × 2] (largest win per side), last { g, d, Y, w, sc } }
     h2h (player): { g, w [a, b], reg { g, w [a, b], a {mp, pts, trb, ast}, b {...} },
       post { ... }, series [a, b], from (first box score on record) }
     events [Event] oldest first }
   Event = { d, Y, k, dv (intensity change), g (gameId), s (seriesId), w (winner
     team / player id), sc ('112-108', winner first), p [playerIds], x {details} }
   Kinds: game (close / ot / buzzer / comeback / positioning / confrontation details
     in x), series, movement, duel, clutch, confront, award, seed, level, dormant,
     reignited, streak (x.n: a head-to-head winning streak milestone). Text is generated from the structure (describe), never stored.

   Intensity = min(100, value + base). Classes: 0–19 No Rivalry, 20–39 Developing,
   40–59 Established, 60–79 Heated, 80–100 Historic. A rivalry whose peak reached
   40 and whose intensity fell below 20 is Dormant: its history and peak stay; a
   new meaningful encounter that lifts it back to 20 reignites it.

   WEIGHTS (CONFIG.weights; calibrated over 10-season leagues, see tools/validate-rivalries.js):
     close game (≤ 3 pts) 1, overtime 2, multiple overtimes 3, buzzer-beater 3,
     late game-winner 1, comeback (≥ 18) 2, late-season game between contenders 2,
     double technical 3 / ejection 2; playoff series 7 (Conference Semifinals 9,
     Conference Finals 13, Finals 18, play-in 2), elimination after a competitive
     series 3 or a deciding Game 7 7, a repeat postseason meeting within five
     seasons +5 each (max +15); a significant player (top 60 overall) traded
     between them 2 (+1 each more, max 4).
     Players: scoring duel (each side's top scorer, both 25+) 1.5 (postseason 2),
     contested game-winner 3, double technical 4, playoff series between the
     teams' top scorers 4 (Conference Semifinals 5, Conference Finals 7, Finals 10)
     and Game 7 +3, MVP race top two 6 / top three 4, Rookie of the Year top two 4;
     × 1.2 when the two are within 3 years of age, × 0.7 when 8+ apart.
   OVERLAP: a game's items count in full for the biggest, half for the second and
     a quarter for the rest, capped at 5 (4 in the postseason, whose series carries
     the weight): a Finals Game 7 buzzer-beater isn't every bonus at full value.
   DIMINISHING RETURNS: the n-th regular-season event of a franchise pair in a season
     counts 1 / (1 + 0.35 n), and a season's regular-season gain stops at 6; for players
     every game-level event (postseason too, double technicals aside) does, capped at 6.
   HEADROOM: every gain × max(0.25, 1 − value / 130), so a few ordinary games never
     make a historic rivalry. League Rules › Rivalry Growth scales all gains.
   DECAY (each rollover, onNewSeason; League Rules › Rivalry Decay scales it):
     22% of the organic value a season (players too); × 0.3 after a postseason
     meeting, × 0.75 after any meaningful encounter that season; + 6% when either
     franchise won under 35% of its games and they didn't meet in the postseason
     (a rebuild). A retired player's rivalries are frozen and kept for good.
     Player rivalries between teammates keep decaying (they no longer compete);
     their status reads "Teammates" and resumes as soon as they're opponents again.

   HOOKS: afterGame(save, g, rec, st) from HDGameSim.finish (st optional: the
     engine's events add buzzer-beaters, contested game-winners and technicals;
     rec optional: box scores add duels, rec.extra comebacks); daily(save) from
     HDGameSim.advanceDay (trades); onNewSeason(save, oldYear) from
     HDGameSim.startNextSeason (award races, decay, dormancy, foundations).
     Each event is processed once (seen keys), deterministically, with no rng.
     Each returns the events it recorded ([{ rec, e }]) for the News Feed.
   OLDER SAVES: ensure(save, { backfill: true }) at the schema-50 upgrade replays
     every stored final result in order (scores, overtimes, series, kept box
     scores and comebacks, final award races; seasons decay between them). Events
     no stored record supports (old technicals, buzzer-beaters whose play-by-play
     is gone) are not reconstructed.

   QUERIES: list(save, filter), get(save, id), between(save, a, b), forTeam(save,
     teamId), forPlayer(save, playerId), classify(v), intensity(save, rec),
     status(save, rec), describe(save, rec, ev), meetings(save, rec, opts),
     nextMeeting(save, rec), seriesHistory(save, rec), matchup(save, gameId), forGame(save, g)
     (the same for a game record), playerMatchups(save, teamA, teamB) (active player rivalries
     between two current rosters).
   AROUND THE LEAGUE (presentation and fan interest; never the engine):
     stories(save, events) -> News Feed stories (category 'rivalry', published by
       HDGameSim through HDNews 'story'): a new class (Established and up), a
       reignition, dormancy (minor), a head-to-head streak of 5 / 7 / 10 / every 5
       (event 'streak', Established rivalries), a dramatic game (overtime, buzzer-
       beater, comeback, game-winner, double technical) between Heated or Historic
       rivals, a postseason rematch. Never an ordinary game; a class or reignition
       story absorbs the game, series or streak behind it.
     previews(save, date) -> the day's Heated / Historic meetings and playoff series
       openers between active rivals who met before (or Established ones).
     attendanceBoost(save, homeId, awayId) -> extra ticket demand by class (CONFIG.
       attendance; HDFranchiseFinance takes the larger of it and the division bonus).
     hypeEdge(save, teamId) -> fan hype from this season's results against
       Established rivals (±1 a game over .500, within ±4, after 2 games).
     gameContext(save, g) -> { c, p } the rivalry at tip-off, kept with the game
       record (rec.rivalry) for the play-by-play lines (HDPlayByPlay.rivalryNote).
     seriesOpener(save, g) -> the first game of its playoff series.
   Settings: League Rules (HDDynasty rules rivalries, rivalryTeams, rivalryPlayers,
     rivalryGeo, rivalryGrowth, rivalryDecay, rivalryAttendance (attendance and fan
     hype), rivalryNews (stories), rivalryTicker (stories in the ticker); 'anytime').
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? { Season: require('./season.js'), Geo: require('../data/geo.js'), Log: require('./game-log.js') }
      : { Season: root.HDSeason, Geo: root.HDGeo, Log: root.HDGameLog };
  });
  if (node) module.exports = api;
  else root.HDRivalries = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var CONFIG = {
    weights: {
      close: 1, ot: 2, multiOt: 3, buzzer: 3, winner: 1, comeback: 2, positioning: 2, double: 3, ejection: 2,
      series: { 'play-in': 2, 1: 7, 2: 9, 3: 13, finals: 18 }, elimination: 3, game7: 7, repeat: 5, repeatMax: 15, repeatSeasons: 5,
      movement: 2, movementMore: 1, movementMax: 4,
      duel: 1.5, duelPost: 2, clutch: 3, confront: 4, pSeries: { 1: 4, 2: 5, 3: 7, finals: 10 }, pGame7: 3,
      mvp12: 6, mvp3: 4, roy12: 4
    },
    closeMargin: 3, comebackPts: 18, duelPts: 25, seriesPpg: 15, winnerSec: 5, buzzerSec: 1,
    lateSeason: 0.75, positionGames: 3, positionExtra: 2,
    overlap: [1, 0.5, 0.25], gameCap: 5, postGameCap: 4,
    diminish: 0.35, seasonCap: 6, playerSeasonCap: 6,
    headroom: 130, headroomMin: 0.25,
    stage: { near: 3, nearX: 1.2, far: 8, farX: 0.7 },
    decay: { team: 0.22, player: 0.22, postX: 0.3, metX: 0.75, rebuild: 0.06, rebuildPct: 0.35 },
    growth: { slow: 0.7, standard: 1, fast: 1.35 }, decayRate: { slow: 0.6, standard: 1, fast: 1.5 },
    base: { metro: 50, metroPts: 10, near: 150, nearPts: 5, region: 400, regionPts: 2, division: 4, conference: 1, max: 14 },
    streakMarks: [5, 7, 10],
    attendance: { developing: 0.015, established: 0.03, heated: 0.045, historic: 0.06 }, hype: { perGame: 1, max: 4 },
    significantRank: 60, eventLimit: 40, quietLimit: 8, playerStart: 3, dropBelow: 3,
    classes: [[80, 'historic', 'Historic'], [60, 'heated', 'Heated'], [40, 'established', 'Established'], [20, 'developing', 'Developing'], [0, 'none', 'No Rivalry']],
    dormantPeak: 40
  };
  var KEEP = { series: 1, seed: 1, level: 1, dormant: 1, reignited: 1, award: 1 };
  var CLASS_RANK = { none: 0, developing: 1, established: 2, heated: 3, historic: 4 };

  function D() { return deps(); }
  function r1(v) { return Math.round(v * 10) / 10; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function cmpDate(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  function teamOf(save, id) { var ts = save.teams || []; for (var i = 0; i < ts.length; i++) if (ts[i].id === id) return ts[i]; return null; }
  function seasonRec(save, Y) { return save.schedule && save.schedule.seasons && save.schedule.seasons[Y] || null; }
  function findPlayer(save, id) {
    var lists = [save.players || [], save.freeAgents || [], save.retiredPlayers || []];
    for (var l = 0; l < lists.length; l++) for (var i = 0; i < lists[l].length; i++) if (lists[l][i].id === id) return lists[l][i];
    return null;
  }
  function isRetired(save, id) { return (save.retiredPlayers || []).some(function (p) { return p.id === id; }); }

  /* --- settings (League Rules) ------------------------------------------------ */

  var RULE_DEFAULTS = { rivalries: 'on', rivalryTeams: 'on', rivalryPlayers: 'on', rivalryGeo: 'on', rivalryGrowth: 'standard', rivalryDecay: 'standard',
    rivalryAttendance: 'on', rivalryNews: 'on', rivalryTicker: 'on' };
  function settings(save) {
    var r = (save && save.league && save.league.rules) || {}, out = {};
    Object.keys(RULE_DEFAULTS).forEach(function (k) { out[k] = r[k] != null ? r[k] : RULE_DEFAULTS[k]; });
    return {
      on: out.rivalries !== 'off', teams: out.rivalries !== 'off' && out.rivalryTeams !== 'off', players: out.rivalries !== 'off' && out.rivalryPlayers !== 'off',
      geo: out.rivalryGeo !== 'off', growth: CONFIG.growth[out.rivalryGrowth] || 1, decay: CONFIG.decayRate[out.rivalryDecay] || 1,
      attendance: out.rivalries !== 'off' && out.rivalryTeams !== 'off' && out.rivalryAttendance !== 'off',
      news: out.rivalries !== 'off' && out.rivalryNews !== 'off', ticker: out.rivalryTicker !== 'off'
    };
  }

  /* --- store ------------------------------------------------------------------ */

  function blank(save) {
    return { version: VERSION, since: save.calendar ? save.calendar.currentDate : null, backfilled: [], txSeq: lastSeq(save), teams: {}, players: {}, seen: {}, wl: null };
  }
  function lastSeq(save) {
    var items = (save.transactions && save.transactions.items) || [], m = 0;
    items.forEach(function (t) { if (typeof t.seq === 'number' && t.seq > m) m = t.seq; });
    return m;
  }
  function isValid(s) {
    return !!s && typeof s === 'object' && typeof s.version === 'number' && !!s.teams && typeof s.teams === 'object' && !!s.players && typeof s.players === 'object' && !!s.seen && typeof s.seen === 'object';
  }

  /**
   * Creates the store (once) with every franchise pair's foundation.
   * opts.backfill: rebuild from the save's stored results (the schema-50 upgrade).
   */
  function ensure(save, opts) {
    opts = opts || {};
    if (!save) return null;
    if (!isValid(save.rivalries)) {
      save.rivalries = blank(save);
      foundations(save);
      if (opts.backfill) backfill(save);
    }
    return save.rivalries;
  }

  function foundation(save, a, b) {
    var A = teamOf(save, a), B = teamOf(save, b), C = CONFIG.base, pts = 0, x = {};
    if (!A || !B) return { pts: 0, x: x };
    var ga = D().Geo.forTeam(A), gb = D().Geo.forTeam(B);
    if (ga && gb && isFinite(ga.lat) && isFinite(gb.lat)) {
      var mi = D().Geo.miles(ga, gb);
      if (mi <= C.metro) { pts += C.metroPts; x.metro = 1; }
      else if (mi <= C.near) { pts += C.nearPts; x.near = 1; }
      else if (mi <= C.region) { pts += C.regionPts; x.region = 1; }
    }
    if (A.division && A.division === B.division) { pts += C.division; x.division = 1; }
    else if (A.conference && A.conference === B.conference) { pts += C.conference; x.conference = 1; }
    return { pts: Math.min(C.max, pts), x: x };
  }
  // every current franchise pair has a record carrying its foundation (expansion teams included)
  function foundations(save) {
    var S = save.rivalries, ids = (save.teams || []).map(function (t) { return t.id; }).sort();
    for (var i = 0; i < ids.length; i++) for (var j = i + 1; j < ids.length; j++) {
      var r = rec(S, 'team', ids[i], ids[j], true), f = foundation(save, ids[i], ids[j]);
      r.base = f.pts;
      r.why = Object.keys(f.x).length ? f.x : undefined;
    }
  }

  function rec(S, type, a, b, create) {
    var map = type === 'team' ? S.teams : S.players, k = pairKey(a, b);
    if (!map[k] && create) {
      var ids = a < b ? [a, b] : [b, a];
      map[k] = { id: (type === 'team' ? 't:' : 'p:') + k, type: type, ids: ids, base: 0, value: 0, peak: 0, peakDate: null, peakSeason: null,
        established: null, establishedSeason: null, last: null, dormant: false, level: 'none', sea: null, h2h: null, events: [] };
      if (type === 'player') playerIndexDirty(S);
    }
    return map[k] || null;
  }
  function side(r, id) { return r.ids[0] === id ? 0 : r.ids[1] === id ? 1 : -1; }

  /* --- intensity and classes ----------------------------------------------------- */

  function intensity(save, r) {
    if (!r) return 0;
    var geo = save ? settings(save).geo : true;
    return Math.min(100, r1((r.value || 0) + (r.type === 'team' && geo ? r.base || 0 : 0)));
  }
  function classify(v) {
    for (var i = 0; i < CONFIG.classes.length; i++) if (v >= CONFIG.classes[i][0]) return { id: CONFIG.classes[i][1], label: CONFIG.classes[i][2] };
    return { id: 'none', label: 'No Rivalry' };
  }
  /** 'active' | 'dormant' | 'teammates' | 'retired' | 'none' */
  function status(save, r) {
    if (!r) return 'none';
    if (r.type === 'player') {
      if (isRetired(save, r.ids[0]) || isRetired(save, r.ids[1])) return r.peak >= 20 ? 'retired' : 'none';
      var a = findPlayer(save, r.ids[0]), b = findPlayer(save, r.ids[1]);
      if (a && b && a.teamId && a.teamId === b.teamId && r.peak >= 20) return 'teammates';
    }
    if (r.dormant) return 'dormant';
    return intensity(save, r) >= 20 ? 'active' : 'none';
  }

  /* --- gains ------------------------------------------------------------------- */

  function trimEvents(r) {
    var limit = r.peak >= 20 ? CONFIG.eventLimit : CONFIG.quietLimit;
    if (r.events.length <= limit) return;
    var others = r.events.filter(function (e) { return !KEEP[e.k]; });
    var drop = others.length - limit;
    if (drop <= 0) return;
    // the least significant ordinary events go first (oldest on ties)
    var order = others.map(function (e, i) { return { e: e, i: i }; }).sort(function (x, y) { return (x.e.dv || 0) - (y.e.dv || 0) || x.i - y.i; }).slice(0, drop);
    var gone = new Set(order.map(function (o) { return o.e; }));
    r.events = r.events.filter(function (e) { return !gone.has(e); });
  }
  // events recorded during afterGame / daily / onNewSeason, for the News Feed and the Watch List
  var OUT = null;
  function push(r, ev) { r.events.push(ev); if (OUT) OUT.push({ rec: r, e: ev }); trimEvents(r); }
  function collect(fn) {
    var outer = OUT, got = [];
    OUT = got;
    try { fn(); } finally { OUT = outer; if (outer) Array.prototype.push.apply(outer, got); }
    return got;
  }

  // Applies a raw gain (already combined / diminished): growth setting and headroom, peaks,
  // establishment, class changes, reignition. -> the applied change
  function gain(save, r, raw, ev) {
    var set = settings(save);
    var dv = raw > 0 ? r1(raw * set.growth * Math.max(CONFIG.headroomMin, 1 - (r.value || 0) / CONFIG.headroom)) : 0;
    var before = intensity(save, r);
    r.value = Math.min(100, r1((r.value || 0) + dv));
    var now = intensity(save, r);
    ev.dv = dv;
    if (dv >= 0.5 || KEEP[ev.k]) { push(r, ev); r.last = ev.d; }
    if (now > (r.peak || 0)) { r.peak = now; r.peakDate = ev.d; r.peakSeason = ev.Y; }
    if (now >= 20 && !r.established) { r.established = ev.d; r.establishedSeason = ev.Y; }
    if (r.dormant && now >= 20 && dv > 0) {
      r.dormant = false;
      push(r, { d: ev.d, Y: ev.Y, k: 'reignited', dv: 0, g: ev.g, s: ev.s, x: { from: before, to: now, peak: r.peak } });
    }
    var cls = classify(now).id;
    if (!r.dormant && CLASS_RANK[cls] > CLASS_RANK[r.level || 'none']) {
      r.level = cls;
      push(r, { d: ev.d, Y: ev.Y, k: 'level', dv: 0, x: { to: cls, v: now } });
    }
    return dv;
  }
  // regular-season diminishing returns and the seasonal cap
  function diminished(r, Y, raw, cap) {
    if (!r.sea || r.sea.Y !== Y) r.sea = { Y: Y, n: 0, gain: 0 };
    var v = raw / (1 + CONFIG.diminish * r.sea.n);
    v = Math.max(0, Math.min(v, cap - r.sea.gain));
    if (v > 0) { r.sea.n++; r.sea.gain = r1(r.sea.gain + v); }
    return v;
  }
  function combine(items, cap) {
    var vals = items.map(function (i) { return i.w; }).sort(function (a, b) { return b - a; }), t = 0;
    vals.forEach(function (v, i) { t += v * CONFIG.overlap[Math.min(i, CONFIG.overlap.length - 1)]; });
    return Math.min(cap, t);
  }
  function stageX(save, a, b) {
    var A = findPlayer(save, a), B = findPlayer(save, b);
    if (!A || !B || typeof A.age !== 'number' || typeof B.age !== 'number') return 1;
    var d = Math.abs(A.age - B.age), S = CONFIG.stage;
    return d <= S.near ? S.nearX : d >= S.far ? S.farX : 1;
  }

  /* --- per game ---------------------------------------------------------------- */

  function seenSet(S, Y) { return S.seen[Y] || (S.seen[Y] = {}); }
  function scoreText(g, wId) { var w = wId === g.homeId ? g.homeScore : g.awayScore, l = wId === g.homeId ? g.awayScore : g.homeScore; return w + '-' + l; }

  // regular-season W–L as of each game (our own running table: also right while backfilling)
  function wlOf(S, Y) { if (!S.wl || S.wl.Y !== Y) S.wl = { Y: Y, teams: {} }; return S.wl.teams; }
  function positioning(save, S, g) {
    var s = seasonRec(save, g.seasonYear);
    if (!s || g.phase !== 'regular') return false;
    var cfg = s.config || {}, len = cfg.seasonGames || (save.league && save.league.rules && save.league.rules.seasonGames) || 82;
    var wl = wlOf(S, g.seasonYear), a = wl[g.awayId] || [0, 0], h = wl[g.homeId] || [0, 0];
    if (Math.min(a[0] + a[1], h[0] + h[1]) < CONFIG.lateSeason * len) return false;
    var ta = s.teams && s.teams[g.awayId], th = s.teams && s.teams[g.homeId];
    if (!ta || !th || ta.conference !== th.conference) return false;
    var pf = (typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js')).ofSeason(s), spots = Math.pow(2, pf.split ? pf.rounds - 1 : pf.rounds) - (pf.split ? pf.byes / 2 : pf.byes) + (pf.playIn ? 2 : 0);
    var conf = Object.keys(s.teams).filter(function (id) { return s.teams[id].conference === ta.conference; }).map(function (id) {
      var x = wl[id] || [0, 0]; return { id: id, pct: x[0] + x[1] ? x[0] / (x[0] + x[1]) : 0, w: x[0], l: x[1] };
    }).sort(function (p, q) { return q.pct - p.pct || (p.id < q.id ? -1 : 1); });
    var rank = {}; conf.forEach(function (c, i) { rank[c.id] = i + 1; });
    if (rank[g.awayId] > spots + CONFIG.positionExtra || rank[g.homeId] > spots + CONFIG.positionExtra) return false;
    var gb = Math.abs((a[0] - a[1]) - (h[0] - h[1])) / 2;
    return gb <= CONFIG.positionGames;
  }

  function pidOf(st, k) { if (k == null) return null; var p = String(k).split(':'), t = st.teams[+p[0]]; return t && t.players[+p[1]] ? t.players[+p[1]].id : null; }
  // the engine's events: the winner's last go-ahead score, double technicals, ejections
  function engineFacts(st, wSide) {
    var out = { gw: null, doubles: [], ejected: [] };
    if (!st || !st.events) return out;
    var ev = st.events, lastP = st.period;
    ev.forEach(function (e) {
      if ((e.t === 'shot' || e.t === 'ft') && e.r === 1 && e.pts > 0 && e.tm === wSide) {
        var m = wSide === 0 ? e.a - e.h : e.h - e.a;
        if (m > 0 && m - e.pts <= 0) out.gw = e;
      }
    });
    if (out.gw && !(out.gw.p === lastP && out.gw.t === 'shot' && out.gw.c <= CONFIG.winnerSec * 10)) out.gw = null;
    for (var i = 0; i < ev.length; i++) {
      var e = ev[i];
      if (e.t === 'tech' && e.k === 'double' && ev[i + 1] && ev[i + 1].t === 'tech' && ev[i + 1].k === 'double' && ev[i + 1].tm !== e.tm) {
        out.doubles.push([pidOf(st, e.p1), pidOf(st, ev[i + 1].p1)]); i++;
      } else if (e.t === 'eject' && e.k === 'player') out.ejected.push(pidOf(st, e.p1));
    }
    if (out.gw) out.gw = { shooter: pidOf(st, out.gw.p1), defender: pidOf(st, out.gw.df), buzzer: out.gw.c <= CONFIG.buzzerSec * 10, c: out.gw.c };
    return out;
  }

  function linesOf(rec) {
    if (!rec || !rec.box) return null;
    var Log = D().Log;
    return [0, 1].map(function (t) {
      return Log.statLines(rec, t).filter(function (l) { return l.mp > 0; }).map(function (l) {
        return { id: l.playerId, mp: l.mp, pts: 2 * l.fg + l.tp + l.ft, trb: (l.orb || 0) + (l.drb || 0), ast: l.ast || 0 };
      });
    });
  }

  /**
   * A final game (HDGameSim.finish). rec / st are optional: without them only the
   * schedule's result counts (score, overtime, series).
   */
  function afterGameRun(save, g, rec, st) {
    var S = save && save.rivalries, set = settings(save);
    if (!isValid(S) || !set.on || !g || g.status !== 'final' || g.phase === 'preseason') return;
    if (!teamOf(save, g.awayId) || !teamOf(save, g.homeId)) return;
    var Y = g.seasonYear, seen = seenSet(S, Y);
    if (seen[g.id]) return;
    seen[g.id] = 1;
    var wId = g.homeScore > g.awayScore ? g.homeId : g.awayId, lId = wId === g.homeId ? g.awayId : g.homeId;
    var wSide = wId === g.homeId ? 1 : 0, margin = Math.abs(g.homeScore - g.awayScore), post = g.phase !== 'regular';
    var facts = engineFacts(st, wSide), lines = linesOf(rec);
    var pos = g.phase === 'regular' ? positioning(save, S, g) : false;
    if (g.phase === 'regular') {
      var wl = wlOf(S, Y);
      (wl[wId] = wl[wId] || [0, 0])[0]++;
      (wl[lId] = wl[lId] || [0, 0])[1]++;
    }
    if (set.teams) {
      var r = rec_(S, 'team', g.awayId, g.homeId);
      teamH2H(r, g, wId, margin);
      var W = CONFIG.weights, items = [], x = {};
      if (g.ot >= 2) { items.push({ w: W.multiOt }); x.ot = g.ot; } else if (g.ot === 1) { items.push({ w: W.ot }); x.ot = 1; }
      else if (margin <= CONFIG.closeMargin) { items.push({ w: W.close }); x.close = margin; }
      if (facts.gw) { items.push({ w: facts.gw.buzzer ? W.buzzer : W.winner }); x.gw = facts.gw.shooter; if (facts.gw.buzzer) x.buzzer = 1; }
      var largest = rec && rec.extra && rec.extra.largest, deficit = largest ? largest[1 - wSide] : 0;
      if (deficit >= CONFIG.comebackPts) { items.push({ w: W.comeback }); x.comeback = deficit; }
      if (pos) { items.push({ w: W.positioning }); x.positioning = 1; }
      if (facts.doubles.length) { items.push({ w: W.double }); x.doubles = facts.doubles; }
      if (facts.ejected.length) { items.push({ w: W.ejection }); x.ejected = facts.ejected; }
      if (items.length) {
        var raw = combine(items, post ? CONFIG.postGameCap : CONFIG.gameCap);
        if (!post) raw = diminished(r, Y, raw, CONFIG.seasonCap);
        if (raw > 0) gain(save, r, raw, { d: g.date, Y: Y, k: 'game', g: g.id, w: wId, sc: scoreText(g, wId), x: x });
      }
      // a head-to-head winning streak reaching a milestone in an established (40+) active rivalry
      var sn = r.h2h.streak[1];
      if ((CONFIG.streakMarks.indexOf(sn) !== -1 || (sn > 10 && sn % 5 === 0)) && !r.dormant && intensity(save, r) >= 40) {
        push(r, { d: g.date, Y: Y, k: 'streak', dv: 0, g: g.id, w: wId, sc: scoreText(g, wId), x: { n: sn } });
      }
    }
    if (set.players && lines) playerGame(save, S, g, lines, facts, wId);
    if (g.seriesId) seriesEnd(save, S, g);
  }
  var rec_ = function (S, type, a, b) { return rec(S, type, a, b, true); };
  /** A completed game (HDGameSim.finish; idempotent) -> the rivalry events it recorded [{ rec, e }] */
  function afterGame(save, g, rec, st) { return collect(function () { afterGameRun(save, g, rec, st); }); }

  function teamH2H(r, g, wId, margin) {
    var h = r.h2h || (r.h2h = { reg: [0, 0], post: [0, 0], series: [0, 0], finals: [0, 0], cur: null, streak: null, best: [0, 0], big: [null, null], last: null });
    var s = side(r, wId), Y = g.seasonYear, post = g.phase !== 'regular';
    if (!h.cur || h.cur.Y !== Y) h.cur = { Y: Y, reg: [0, 0], post: [0, 0] };
    (post ? h.post : h.reg)[s]++;
    (post ? h.cur.post : h.cur.reg)[s]++;
    h.streak = h.streak && h.streak[0] === s ? [s, h.streak[1] + 1] : [s, 1];
    if (h.streak[1] > h.best[s]) h.best[s] = h.streak[1];
    if (!h.big[s] || margin > h.big[s].m) h.big[s] = { m: margin, g: g.id, d: g.date, Y: Y, sc: scoreText(g, wId) };
    h.last = { g: g.id, d: g.date, Y: Y, w: wId, sc: scoreText(g, wId), ph: g.phase };
  }

  /* --- player rivalries in a game ------------------------------------------------ */

  var pIndex = new WeakMap();
  function playerIndexDirty(S) { pIndex.delete(S); }
  function playerIndex(S) {
    var idx = pIndex.get(S);
    if (idx) return idx;
    idx = {};
    Object.keys(S.players).forEach(function (k) { var r = S.players[k]; r.ids.forEach(function (id) { (idx[id] = idx[id] || []).push(k); }); });
    pIndex.set(S, idx);
    return idx;
  }
  function blankLine() { return { mp: 0, pts: 0, trb: 0, ast: 0 }; }
  function blankSplit() { return { g: 0, w: [0, 0], a: blankLine(), b: blankLine() }; }
  function addLine(t, l) { t.mp = r1(t.mp + l.mp); t.pts += l.pts; t.trb += l.trb; t.ast += l.ast; }
  function playerH2HGame(r, gid, phase, la, lb, aWon) {
    var h = r.h2h || (r.h2h = { g: 0, w: [0, 0], reg: blankSplit(), post: blankSplit(), series: [0, 0], from: null });
    var sp = phase === 'regular' ? h.reg : h.post, s = aWon ? 0 : 1;
    h.g++; h.w[s]++; sp.g++; sp.w[s]++;
    addLine(sp.a, la); addLine(sp.b, lb);
  }
  // a new player rivalry starts with the head-to-head the kept box scores show
  function seedPlayerH2H(save, r) {
    var games = (save.gameLog && save.gameLog.games) || {}, Log = D().Log, list = [];
    Object.keys(games).forEach(function (id) {
      var g = games[id];
      if (!g || !g.box || !g.teams || g.phase === 'preseason') return;
      var sa = -1, sb = -1;
      g.teams.forEach(function (t, i) { t.players.forEach(function (p) { if (p[0] === r.ids[0]) sa = i; if (p[0] === r.ids[1]) sb = i; }); });
      if (sa === -1 || sb === -1 || sa === sb) return;
      var la = null, lb = null;
      Log.statLines(g, sa).forEach(function (l) { if (l.playerId === r.ids[0] && l.mp > 0) la = l; });
      Log.statLines(g, sb).forEach(function (l) { if (l.playerId === r.ids[1] && l.mp > 0) lb = l; });
      if (!la || !lb) return;
      list.push({ id: id, d: g.date, phase: g.phase, aWon: g.score[sa] > g.score[sb],
        la: { mp: la.mp, pts: 2 * la.fg + la.tp + la.ft, trb: la.orb + la.drb, ast: la.ast }, lb: { mp: lb.mp, pts: 2 * lb.fg + lb.tp + lb.ft, trb: lb.orb + lb.drb, ast: lb.ast } });
    });
    list.sort(function (x, y) { return cmpDate(x.d, y.d) || (x.id < y.id ? -1 : 1); });
    list.forEach(function (x) { playerH2HGame(r, x.id, x.phase, x.la, x.lb, x.aWon); });
    if (r.h2h) r.h2h.from = list.length ? list[0].d : null;
    else r.h2h = { g: 0, w: [0, 0], reg: blankSplit(), post: blankSplit(), series: [0, 0], from: null };
  }
  function playerRec(save, S, a, b) {
    var r = rec(S, 'player', a, b, false);
    if (r) return r;
    r = rec(S, 'player', a, b, true);
    seedPlayerH2H(save, r);
    return r;
  }

  function playerGame(save, S, g, lines, facts, wId) {
    var Y = g.seasonYear, post = g.phase !== 'regular', W = CONFIG.weights, wSide = wId === g.homeId ? 1 : 0;
    var by = [{}, {}];
    lines.forEach(function (ls, t) { ls.forEach(function (l) { by[t][l.id] = l; }); });
    // 1. head-to-head for the rivalries already on record
    var idx = playerIndex(S);
    Object.keys(by[0]).forEach(function (pid) {
      (idx[pid] || []).forEach(function (k) {
        var r = S.players[k], other = r.ids[0] === pid ? r.ids[1] : r.ids[0];
        if (!by[1][other]) return;
        var la = r.ids[0] === pid ? by[0][pid] : by[1][other], lb = r.ids[0] === pid ? by[1][other] : by[0][pid];
        var aSide = r.ids[0] === pid ? 0 : 1;
        playerH2HGame(r, g.id, g.phase, la, lb, aSide === wSide);
      });
    });
    // 2. scoring duel: each side's top scorer, both 25+
    var top = lines.map(function (ls) { return ls.slice().sort(function (p, q) { return q.pts - p.pts || (p.id < q.id ? -1 : 1); }); });
    var t0 = top[0][0], t1 = top[1][0];
    // game-level encounters build up in S.pend until a pair has real history (CONFIG.playerStart);
    // only then does it get a record (its head-to-head seeded from the kept box scores)
    function apply(a, b, raw, ev) {
      raw *= stageX(save, a, b);
      var r = rec(S, 'player', a, b, false), k = pairKey(a, b);
      if (!r) {
        var pd = S.pend || (S.pend = {}), x = pd[k] && pd[k].Y === Y ? pd[k] : (pd[k] = { Y: Y, v: 0, n: 0 });
        x.v = r1(x.v + raw); x.n++;
        if (x.v < CONFIG.playerStart) return;
        delete pd[k];
        r = playerRec(save, S, a, b);
        raw = x.v;
        if (x.n > 1) ev.x = Object.assign({}, ev.x, { earlier: x.n - 1 });
      } else if (ev.k !== 'confront') raw = diminished(r, Y, raw, CONFIG.playerSeasonCap);
      if (raw > 0) gain(save, r, raw, ev);
    }
    if (t0 && t1 && t0.pts >= CONFIG.duelPts && t1.pts >= CONFIG.duelPts) {
      var ws = wSide === 0 ? t0.id : t1.id;
      apply(t0.id, t1.id, post ? W.duelPost : W.duel, { d: g.date, Y: Y, k: 'duel', g: g.id, w: ws, sc: scoreText(g, wId), p: [t0.id, t1.id], x: { pts: [t0.pts, t1.pts] } });
    }
    // 3. a game-winner contested by a rival: the defender is the other side's top-two scorer or already a rival
    if (facts.gw && facts.gw.shooter && facts.gw.defender) {
      var oth = top[1 - wSide].slice(0, 2).map(function (l) { return l.id; });
      if (oth.indexOf(facts.gw.defender) !== -1 || rec(S, 'player', facts.gw.shooter, facts.gw.defender, false)) {
        apply(facts.gw.shooter, facts.gw.defender, W.clutch, { d: g.date, Y: Y, k: 'clutch', g: g.id, w: facts.gw.shooter, sc: scoreText(g, wId), p: [facts.gw.shooter, facts.gw.defender], x: { buzzer: facts.gw.buzzer ? 1 : 0 } });
      }
    }
    // 4. double technicals (an actual confrontation the engine recorded)
    facts.doubles.forEach(function (pr) {
      if (!pr[0] || !pr[1]) return;
      apply(pr[0], pr[1], W.confront, { d: g.date, Y: Y, k: 'confront', g: g.id, sc: scoreText(g, wId), w: wId, p: pr, x: {} });
    });
  }

  /* --- playoff series ------------------------------------------------------------ */

  // a team's top scorers in a postseason (career stats: whole postseason with that team)
  function postScorers(save, Y, teamId) {
    var P = (save.careerStats && save.careerStats.players) || {}, out = [];
    Object.keys(P).forEach(function (pid) {
      (P[pid] || []).forEach(function (s) {
        if (s.seasonYear !== Y || s.competition !== 'playoffs' || s.teamId !== teamId || !(s.g >= 2)) return;
        var pts = s.pts != null ? s.pts : 2 * (s.fg || 0) + (s.tp || 0) + (s.ft || 0);
        if (pts / s.g >= CONFIG.seriesPpg) out.push({ id: pid, ppg: pts / s.g });
      });
    });
    return out.sort(function (a, b) { return b.ppg - a.ppg || (a.id < b.id ? -1 : 1); }).slice(0, 2);
  }
  function seriesEnd(save, S, g) {
    var s = seasonRec(save, g.seasonYear), sr = s && (s.series || []).filter(function (x) { return x.id === g.seriesId; })[0];
    if (!sr || !sr.winnerId) return;
    var seen = seenSet(S, g.seasonYear), key = 'sr:' + sr.id;
    if (seen[key]) return;
    var finals = sr.games.map(function (id) { return s.games.filter(function (x) { return x.id === id; })[0]; }).filter(function (x) { return x && x.status === 'final'; });
    if (!finals.length || finals[finals.length - 1].id !== g.id) return;
    seen[key] = 1;
    var set = settings(save), W = CONFIG.weights, win = sr.winnerId, lose = win === sr.topId ? sr.bottomId : sr.topId;
    var played = finals.length, seven = sr.needed >= 4 && played === sr.needed * 2 - 1, decider = sr.needed >= 2 && played === sr.needed * 2 - 1;
    var roundKey = sr.round === 'finals' ? 'finals' : sr.round;
    var res = { d: g.date, Y: g.seasonYear, s: sr.id, g: g.id, w: win, sc: sr.wins[win] + '-' + sr.wins[lose], x: { round: roundKey, games: played, decider: decider ? 1 : 0, seven: seven ? 1 : 0, name: sr.name || null, conf: sr.conference || null } };
    if (set.teams && teamOf(save, win) && teamOf(save, lose)) {
      var r = rec_(S, 'team', win, lose), h = r.h2h || (teamH2H(r, g, win, 0), r.h2h);
      if (sr.round !== 'play-in') { h.series[side(r, win)]++; if (sr.round === 'finals') h.finals[side(r, win)]++; }
      // repeat meetings: earlier postseason series between them within five seasons
      var prior = r.events.filter(function (e) { return e.k === 'series' && e.x && e.x.round !== 'play-in' && e.Y < g.seasonYear && g.seasonYear - e.Y <= W.repeatSeasons; }).length;
      var raw = W.series[roundKey] || 5;
      if (sr.round !== 'play-in') {
        if (seven || decider) raw += W.game7; else if (played > sr.needed) raw += W.elimination;
        raw += Math.min(W.repeatMax, prior * W.repeat);
      }
      res.x.prior = prior;
      gain(save, r, raw, Object.assign({ k: 'series' }, res));
    }
    if (set.players && sr.round !== 'play-in') {
      var A = postScorers(save, g.seasonYear, win), B = postScorers(save, g.seasonYear, lose);
      A.forEach(function (a) {
        B.forEach(function (b) {
          var pr = playerRec(save, S, a.id, b.id), raw = (W.pSeries[roundKey] || 3) + (seven ? W.pGame7 : 0);
          pr.h2h.series[side(pr, a.id)]++;
          gain(save, pr, raw * stageX(save, a.id, b.id), Object.assign({ k: 'series', p: [a.id, b.id] }, res, { w: a.id }));
        });
      });
    }
  }

  /* --- transactions (daily) -------------------------------------------------------- */

  function overallRanks(save) {
    var rank = {};
    (save.players || []).filter(function (p) { return p.teamId; }).slice().sort(function (a, b) { return (b.overall || 0) - (a.overall || 0) || (a.id < b.id ? -1 : 1); })
      .forEach(function (p, i) { rank[p.id] = i + 1; });
    return rank;
  }
  /** Trades since the last call: significant players moved directly between two franchises. */
  function dailyRun(save) {
    var S = save && save.rivalries, set = settings(save);
    if (!isValid(S)) return;
    var items = (save.transactions && save.transactions.items) || [], from = S.txSeq || 0, ranks = null;
    var fresh = items.filter(function (t) { return typeof t.seq === 'number' && t.seq > from; });
    fresh.forEach(function (t) { if (t.seq > S.txSeq) S.txSeq = t.seq; });
    if (!set.teams) return;
    fresh.forEach(function (tx) {
      if (tx.type !== 'trade' || !tx.assets || tx.preDynasty) return;
      ranks = ranks || overallRanks(save);
      trade(save, S, tx, ranks);
    });
  }
  function trade(save, S, tx, ranks) {
      var pairs = {};
      tx.assets.forEach(function (a) {
        if (a.kind !== 'player' || !a.from || !a.to || a.from === a.to || !teamOf(save, a.from) || !teamOf(save, a.to)) return;
        var pid = a.playerId || a.id;
        if (!(ranks[pid] <= CONFIG.significantRank)) return;
        var k = pairKey(a.from, a.to);
        (pairs[k] = pairs[k] || { a: a.from, b: a.to, p: [] }).p.push(pid);
      });
      Object.keys(pairs).sort().forEach(function (k) {
        var x = pairs[k], W = CONFIG.weights, r = rec_(S, 'team', x.a, x.b);
        var raw = Math.min(W.movementMax, W.movement + W.movementMore * (x.p.length - 1));
        var Y = tx.seasonYear != null ? tx.seasonYear : save.calendar.seasonYear;
        gain(save, r, raw, { d: tx.date || save.calendar.currentDate, Y: Y, k: 'movement', p: x.p, x: { tx: tx.id } });
      });
  }

  /* --- season rollover --------------------------------------------------------------- */

  function awardRaces(save, S, Y) {
    var seen = seenSet(S, Y);
    if (seen['award:' + Y] || !settings(save).players) return;
    seen['award:' + Y] = 1;
    var sa = save.awards && save.awards.seasons && save.awards.seasons[Y];
    if (!sa || !sa.races) return;
    var date = sa.finalDate || save.calendar.currentDate, W = CONFIG.weights;
    function race(code, pairs) {
      var r = sa.races[code];
      if (!r || !r.final || !r.rows) return;
      var rows = r.rows.filter(function (x) { return x.kind === 'player' || x.kind == null; }).slice().sort(function (a, b) { return a.rank - b.rank; });
      pairs.forEach(function (pp) {
        var a = rows[pp[0]], b = rows[pp[1]];
        if (!a || !b || (a.teamId && a.teamId === b.teamId)) return;
        var pr = playerRec(save, S, a.id, b.id);
        gain(save, pr, pp[2] * stageX(save, a.id, b.id), { d: date, Y: Y, k: 'award', w: a.id, p: [a.id, b.id], x: { award: code, ranks: [a.rank, b.rank] } });
      });
    }
    race('MVP', [[0, 1, W.mvp12], [0, 2, W.mvp3], [1, 2, W.mvp3]]);
    race('ROY', [[0, 1, W.roy12]]);
  }

  /** Once per rollover, with the season that just ended (before the new season's games). */
  function onNewSeasonRun(save, oldYear) {
    var S = save && save.rivalries;
    if (!isValid(S)) return;
    var set = settings(save);
    if (set.on) awardRaces(save, S, oldYear);
    var key = 'decay:' + oldYear, seen = seenSet(S, oldYear);
    if (seen[key]) return;
    seen[key] = 1;
    var date = save.calendar.currentDate, s = seasonRec(save, oldYear), pct = {};
    if (s) {
      var wl = {};
      s.games.forEach(function (g) {
        if (g.phase !== 'regular' || g.status !== 'final') return;
        var w = g.homeScore > g.awayScore ? g.homeId : g.awayId, l = w === g.homeId ? g.awayId : g.homeId;
        (wl[w] = wl[w] || [0, 0])[0]++; (wl[l] = wl[l] || [0, 0])[1]++;
      });
      Object.keys(wl).forEach(function (id) { pct[id] = wl[id][0] / (wl[id][0] + wl[id][1]); });
    }
    function decay(r) {
      if (r.type === 'player' && (isRetired(save, r.ids[0]) || isRetired(save, r.ids[1]))) return;   // frozen for good
      var C = CONFIG.decay, rate = (r.type === 'team' ? C.team : C.player) * set.decay;
      var metPost = r.events.some(function (e) { return e.Y === oldYear && e.k === 'series' && e.x && e.x.round !== 'play-in'; });
      var met = r.events.some(function (e) { return e.Y === oldYear && e.dv >= 0.5; });
      if (metPost) rate *= C.postX; else if (met) rate *= C.metX;
      if (r.type === 'team' && !metPost && (pct[r.ids[0]] < C.rebuildPct || pct[r.ids[1]] < C.rebuildPct)) rate += C.rebuild;
      r.value = r1((r.value || 0) * (1 - clamp(rate, 0, 0.9)));
      if (r.value < 0.5) r.value = 0;
    }
    function dormancy(r) {
      var now = intensity(save, r);
      if (!r.dormant && r.peak >= CONFIG.dormantPeak && now < 20) {
        r.dormant = true;
        r.level = 'none';
        push(r, { d: date, Y: oldYear + 1, k: 'dormant', dv: 0, x: { peak: r.peak, v: now } });
      }
      // a rivalry that cooled while active starts over its class announcements
      if (!r.dormant && CLASS_RANK[classify(now).id] < CLASS_RANK[r.level || 'none']) r.level = classify(now).id;
    }
    Object.keys(S.teams).forEach(function (k) { decay(S.teams[k]); });
    Object.keys(S.players).forEach(function (k) { decay(S.players[k]); });
    foundations(save);                                  // realignment, relocation, expansion teams
    Object.keys(S.teams).forEach(function (k) { dormancy(S.teams[k]); });
    Object.keys(S.players).forEach(function (k) { dormancy(S.players[k]); });
    // player pairs that never became a rivalry (peak under 20) are dropped once they cool off;
    // if they meet again they start over, their head-to-head re-seeded from the kept box scores
    Object.keys(S.players).forEach(function (k) { var r = S.players[k]; if (r.peak < 20 && r.value < CONFIG.dropBelow) delete S.players[k]; });
    playerIndexDirty(S);
    S.pend = {};                                        // encounters that never added up start over
    // processed-event keys: only this season's and the one that just ended are needed
    Object.keys(S.seen).forEach(function (y) { if (Number(y) < oldYear) delete S.seen[y]; });
    S.wl = null;
  }

  /** Daily: trades since the last call -> the rivalry events recorded [{ rec, e }] */
  function daily(save) { return collect(function () { dailyRun(save); }); }
  /** Season rollover: award races, decay, dormancy -> the rivalry events recorded [{ rec, e }] */
  function onNewSeason(save, oldYear) { return collect(function () { onNewSeasonRun(save, oldYear); }); }

  /* --- backfill (schema-50 upgrade) ---------------------------------------------------- */

  function backfill(save) {
    var S = save.rivalries, seasons = Object.keys((save.schedule && save.schedule.seasons) || {}).map(Number).sort(function (a, b) { return a - b; });
    var cur = save.calendar.seasonYear, logGames = (save.gameLog && save.gameLog.games) || {};
    var txs = ((save.transactions && save.transactions.items) || []).filter(function (t) { return t.type === 'trade' && !t.preDynasty && typeof t.seq === 'number'; })
      .sort(function (a, b) { return a.seq - b.seq; });
    var set = settings(save), ranks = overallRanks(save);   // today's ratings: the only ones on record
    seasons.forEach(function (Y) {
      var s = seasonRec(save, Y);
      if (!s || !s.games) return;
      var fin = s.games.filter(function (g) { return g.status === 'final' && g.phase !== 'preseason'; })
        .slice().sort(function (a, b) { return cmpDate(a.date, b.date) || String(a.time || '').localeCompare(String(b.time || '')) || (a.id < b.id ? -1 : 1); });
      var ti = 0, yTx = txs.filter(function (t) { return t.seasonYear === Y; });
      fin.forEach(function (g) {
        // trades made before this game's date
        while (ti < yTx.length && yTx[ti].date && cmpDate(yTx[ti].date, g.date) < 0) { if (set.on && set.teams) trade(save, S, yTx[ti], ranks); ti++; }
        afterGame(save, g, logGames[g.id] || null, null);
      });
      while (ti < yTx.length) { if (set.on && set.teams) trade(save, S, yTx[ti], ranks); ti++; }
      if (fin.length) S.backfilled.push(Y);
      if (Y < cur) onNewSeason(save, Y);
    });
  }

  /* --- league-rule seeds ------------------------------------------------------------- */

  var SEED_LEVELS = { developing: 25, established: 45, heated: 65 };
  /** A starting rivalry set by the league (League Rules): organic from here (it decays like any other). */
  function seed(save, a, b, level) {
    var S = ensure(save), v = SEED_LEVELS[level];
    if (!S || !v || a === b || !teamOf(save, a) || !teamOf(save, b)) return { ok: false, reason: 'invalid' };
    var r = rec_(S, 'team', a, b), target = v - (settings(save).geo ? r.base || 0 : 0);
    if ((r.value || 0) >= target) return { ok: false, reason: 'already' };
    var dv = r1(target - (r.value || 0));
    r.value = r1(target);
    var Y = save.calendar.seasonYear, now = intensity(save, r);
    push(r, { d: save.calendar.currentDate, Y: Y, k: 'seed', dv: dv, x: { level: level } });
    if (now > r.peak) { r.peak = now; r.peakDate = save.calendar.currentDate; r.peakSeason = Y; }
    if (!r.established) { r.established = save.calendar.currentDate; r.establishedSeason = Y; }
    r.dormant = false;
    r.level = classify(now).id;
    return { ok: true, rec: r };
  }

  /* --- queries ----------------------------------------------------------------------- */

  function get(save, id) {
    var S = save && save.rivalries;
    if (!isValid(S) || !id) return null;
    var k = String(id).slice(2);
    return (id.charAt(0) === 't' ? S.teams[k] : S.players[k]) || null;
  }
  function between(save, a, b, type) {
    var S = save && save.rivalries;
    if (!isValid(S) || !a || !b || a === b) return null;
    return (type === 'player' ? S.players : S.teams)[pairKey(a, b)] || null;
  }
  function notable(save, r) { var st = status(save, r); return st !== 'none'; }

  /**
   * Rows for the Rivalries screen. filter: { type: 'team' | 'player' | 'all',
   * status: 'active' | 'developing' | 'established' | 'heated' | 'historic' | 'dormant' | 'all' }
   * -> [{ rec, intensity, cls, status }] by intensity (then peak) — only rivalries that exist
   */
  function list(save, filter) {
    filter = filter || {};
    var S = save && save.rivalries;
    if (!isValid(S)) return [];
    var out = [], type = filter.type || 'team', want = filter.status || 'active';
    function add(map) {
      Object.keys(map).forEach(function (k) {
        var r = map[k], st = status(save, r);
        if (st === 'none') return;
        var v = intensity(save, r), c = classify(v);
        if (want === 'active' && st !== 'active') return;
        if (want === 'dormant' && st !== 'dormant') return;
        if (CLASS_RANK[want] && (st !== 'active' || c.id !== want)) return;
        out.push({ rec: r, intensity: v, cls: c, status: st });
      });
    }
    if (type === 'team' || type === 'all') add(S.teams);
    if (type === 'player' || type === 'all') add(S.players);
    return out.sort(function (a, b) { return b.intensity - a.intensity || b.rec.peak - a.rec.peak || (a.rec.id < b.rec.id ? -1 : 1); });
  }
  function forTeam(save, teamId) {
    var S = save && save.rivalries;
    if (!isValid(S)) return [];
    return Object.keys(S.teams).map(function (k) { return S.teams[k]; }).filter(function (r) { return r.ids.indexOf(teamId) !== -1 && notable(save, r); })
      .map(function (r) { var v = intensity(save, r); return { rec: r, opp: r.ids[0] === teamId ? r.ids[1] : r.ids[0], intensity: v, cls: classify(v), status: status(save, r) }; })
      .sort(function (a, b) { return b.intensity - a.intensity || b.rec.peak - a.rec.peak; });
  }
  function forPlayer(save, playerId) {
    var S = save && save.rivalries;
    if (!isValid(S)) return [];
    return (playerIndex(S)[playerId] || []).map(function (k) { return S.players[k]; }).filter(function (r) { return r && notable(save, r); })
      .map(function (r) { var v = intensity(save, r); return { rec: r, opp: r.ids[0] === playerId ? r.ids[1] : r.ids[0], intensity: v, cls: classify(v), status: status(save, r) }; })
      .sort(function (a, b) { return b.intensity - a.intensity || b.rec.peak - a.rec.peak; });
  }

  /** Games between two franchises (newest first), from the schedule: opts { limit, phase: 'regular' | 'post' } */
  function meetings(save, r, opts) {
    opts = opts || {};
    if (!r || r.type !== 'team') return [];
    var out = [], ys = Object.keys((save.schedule && save.schedule.seasons) || {}).map(Number).sort(function (a, b) { return b - a; });
    for (var i = 0; i < ys.length; i++) {
      var gs = seasonRec(save, ys[i]).games || [];
      for (var j = gs.length - 1; j >= 0; j--) {
        var g = gs[j];
        if (g.status !== 'final' || g.phase === 'preseason') continue;
        if (!((g.homeId === r.ids[0] && g.awayId === r.ids[1]) || (g.homeId === r.ids[1] && g.awayId === r.ids[0]))) continue;
        if (opts.phase === 'regular' && g.phase !== 'regular') continue;
        if (opts.phase === 'post' && g.phase === 'regular') continue;
        out.push(g);
        if (opts.limit && out.length >= opts.limit) return out;
      }
    }
    return out;
  }
  /** The next scheduled game between two franchises this season, or null */
  function nextMeeting(save, r) {
    if (!r || r.type !== 'team') return null;
    var s = seasonRec(save, save.calendar.seasonYear);
    if (!s) return null;
    return (s.games || []).filter(function (g) {
      return (g.status === 'scheduled' || g.status === 'in-progress') && g.phase !== 'preseason' &&
        ((g.homeId === r.ids[0] && g.awayId === r.ids[1]) || (g.homeId === r.ids[1] && g.awayId === r.ids[0]));
    }).sort(function (a, b) { return cmpDate(a.date, b.date); })[0] || null;
  }
  /** Postseason series between them (newest first): from the stored series events */
  function seriesHistory(save, r) {
    if (!r) return [];
    return r.events.filter(function (e) { return e.k === 'series' && e.x && e.x.round !== 'play-in'; }).slice().reverse();
  }

  /** Pregame context for a scheduled game (Schedule / View Matchup / Watch Live) or null */
  function matchup(save, gameId) {
    var S = save && save.rivalries;
    if (!isValid(S) || !settings(save).teams) return null;
    var g = null, ss = (save.schedule && save.schedule.seasons) || {};
    Object.keys(ss).some(function (y) { g = (ss[y].games || []).filter(function (x) { return x.id === gameId; })[0] || null; return !!g; });
    return g ? forGame(save, g) : null;
  }
  /** The same for a game record already in hand (schedule lists): null when the pair has no rivalry on record */
  function forGame(save, g) {
    var S = save && save.rivalries;
    if (!g || !isValid(S) || !settings(save).teams) return null;
    var r = between(save, g.awayId, g.homeId);
    if (!r || status(save, r) === 'none') return null;
    var v = intensity(save, r);
    return { rec: r, game: g, intensity: v, cls: classify(v), status: status(save, r) };
  }
  /** Active player rivalries between two franchises' current rosters (strongest first) */
  function playerMatchups(save, teamA, teamB) {
    var S = save && save.rivalries;
    if (!isValid(S) || !settings(save).players) return [];
    var team = {};
    (save.players || []).forEach(function (p) { if (p.teamId === teamA || p.teamId === teamB) team[p.id] = p.teamId; });
    var out = [];
    Object.keys(S.players).forEach(function (k) {
      var r = S.players[k], ta = team[r.ids[0]], tb = team[r.ids[1]];
      if (!ta || !tb || ta === tb || status(save, r) !== 'active') return;
      var v = intensity(save, r), c = classify(v);
      if (c.id === 'none') return;
      out.push({ rec: r, intensity: v, cls: c, status: 'active' });
    });
    return out.sort(function (a, b) { return b.intensity - a.intensity || (a.rec.id < b.rec.id ? -1 : 1); });
  }

  /* --- around the league: news, ticker, attendance, fan hype, play-by-play context ----------- */

  var CLASS_WORD = { developing: 'a developing', established: 'an established', heated: 'a heated', historic: 'a historic' };
  function clsOf(save, r) { return classify(intensity(save, r)); }
  function teamsOf(save, r) {
    if (r.type === 'team') return r.ids.slice();
    var out = [];
    r.ids.forEach(function (id) { var p = findPlayer(save, id); if (p && p.teamId && out.indexOf(p.teamId) === -1) out.push(p.teamId); });
    return out;
  }
  // the head-to-head facts, from the record (team rivalries)
  function factLine(save, r) {
    var h = r.h2h;
    if (r.type !== 'team' || !h) return '';
    var a = teamName(save, r.ids[0]), b = teamName(save, r.ids[1]);
    var reg = h.reg[0] + h.post[0] + '–' + (h.reg[1] + h.post[1]);
    var s = 'All-time: ' + a + ' ' + reg + ' against ' + b + '.';
    if (h.series[0] + h.series[1]) s += ' Playoff series: ' + a + ' ' + h.series[0] + '–' + h.series[1] + '.';
    return s;
  }

  /**
   * News Feed stories for rivalry events just recorded (afterGame / daily / onNewSeason
   * results). Only significant developments: a new class (Established and up), a
   * reignition, a rivalry going dormant, a head-to-head streak milestone, a dramatic game
   * between Heated or Historic rivals, a postseason rematch. Never every rivalry game.
   * -> [{ key, category 'rivalry', importance, headline, body, details, teamIds, playerIds, gameId?, ticker? }]
   */
  function stories(save, items) {
    var set = settings(save), out = [];
    if (!set.news || !items || !items.length) return out;
    var big = {};                                   // recs with a class / reignition story this batch
    items.forEach(function (it) { if (it.e.k === 'reignited' || (it.e.k === 'level' && CLASS_RANK[it.e.x.to] >= CLASS_RANK.established)) big[it.rec.id] = true; });
    function trigger(it) {                          // the game or series behind a level / reignition
      var same = items.filter(function (x) { return x.rec === it.rec && (x.e.k === 'game' || x.e.k === 'series' || x.e.k === 'clutch' || x.e.k === 'duel' || x.e.k === 'confront' || x.e.k === 'award' || x.e.k === 'movement'); });
      return same.length ? same[same.length - 1] : null;
    }
    items.forEach(function (it) {
      var r = it.rec, e = it.e, x = e.x || {}, team = r.type === 'team';
      if (team ? !set.teams : !set.players) return;
      var A = nm(save, r, r.ids[0]), B = nm(save, r, r.ids[1]), c = clsOf(save, r), story = null;
      var pair = A + ' and ' + B;
      var trg = trigger(it), why = trg ? describe(save, r, trg.e) : '';
      switch (e.k) {
        case 'level': {
          if (CLASS_RANK[x.to] < CLASS_RANK.established) return;
          var lbl = classify(x.v).label;
          var head = x.to === 'historic' ? pair + ' now share a historic rivalry.'
            : x.to === 'heated' ? 'The ' + A + '–' + B + ' rivalry heats up.'
            : (team ? 'The ' + A + '–' + B + ' rivalry' : 'The ' + A + '–' + B + ' player rivalry') + ' continues to intensify.';
          story = { importance: x.to === 'historic' ? 3 : 2, headline: head,
            body: (team ? 'The rivalry' : 'Their rivalry') + ' is now ' + lbl + ' (intensity ' + Math.round(x.v) + ').' + (why ? ' Latest: ' + why : '') };
          break;
        }
        case 'reignited':
          story = { importance: team ? 3 : 2, headline: (r.peak >= 80 ? 'Historic rivalry' : 'The ' + A + '–' + B + ' rivalry') + ' reignited' + (r.peak >= 80 ? ': ' + pair + '.' : '.'),
            body: 'Dormant before, the rivalry is back to ' + Math.round(x.to) + ' (peak ' + Math.round(x.peak) + ').' + (why ? ' ' + why : '') };
          break;
        case 'dormant':
          if (!team) return;
          story = { importance: 1, headline: 'The ' + A + '–' + B + ' rivalry goes dormant.',
            body: 'Without meaningful meetings it has cooled to ' + Math.round(x.v) + ' (peak ' + Math.round(x.peak) + '). Its history is kept.' };
          break;
        case 'streak': {
          if (!team || big[r.id] || items.some(function (y) { return y.rec === r && y.e.k === 'series' && y.e.x && y.e.x.prior; })) return;   // the bigger story covers it
          var W = nm(save, r, e.w), L = nm(save, r, r.ids[0] === e.w ? r.ids[1] : r.ids[0]);
          story = { importance: 2, headline: W + (x.n === CONFIG.streakMarks[0] ? ' wins its ' + ordinal(x.n) + ' straight against ' : ' extends its winning streak against ') + L + (x.n === CONFIG.streakMarks[0] ? '.' : ' to ' + x.n + ' games.'),
            body: W + ' beat ' + L + ' ' + score(e.sc) + ', a ' + c.label.toLowerCase() + ' rivalry.' };
          break;
        }
        case 'game': {
          if (!team || big[r.id] || CLASS_RANK[c.id] < CLASS_RANK.heated || !(x.ot || x.buzzer || x.comeback || x.doubles || x.gw)) return;
          var Wg = nm(save, r, e.w), Lg = nm(save, r, r.ids[0] === e.w ? r.ids[1] : r.ids[0]);
          var how = x.ot ? 'in a ' + c.label.toLowerCase() + ' ' + otWord(x.ot) + ' thriller' : x.buzzer ? 'on a buzzer-beater' : x.comeback ? 'after trailing by ' + x.comeback : x.gw ? 'on a late go-ahead basket' : 'in a chippy ' + c.label.toLowerCase() + ' rivalry game';
          story = { importance: 2, headline: Wg + ' defeats ' + Lg + ' ' + how + '.', body: describe(save, r, e) };
          break;
        }
        case 'series':
          if (!team || big[r.id] || !x.prior || x.round === 'play-in') return;
          var first = r.events.filter(function (y) { return y.k === 'series' && y.x && y.x.round !== 'play-in' && y.Y < e.Y && e.Y - y.Y <= CONFIG.weights.repeatSeasons; })
            .reduce(function (m, y) { return Math.min(m, y.Y); }, e.Y);
          story = { importance: 2, headline: nm(save, r, e.w) + ' beats ' + nm(save, r, r.ids[0] === e.w ? r.ids[1] : r.ids[0]) + ' in a playoff rematch: their ' + ordinal(x.prior + 1) + ' postseason series in ' + (e.Y - first + 1) + ' seasons.',
            body: describe(save, r, e) };
          break;
        default: return;
      }
      var details = ['Rivalry: ' + (status(save, r) === 'dormant' ? 'Dormant' : c.label) + ' · intensity ' + Math.round(intensity(save, r)) + ' · peak ' + Math.round(r.peak || 0)];
      var f = factLine(save, r);
      if (f) details.push(f);
      story.key = r.id + ':' + e.k + ':' + (e.k === 'level' ? x.to + ':' : '') + (e.g || e.s || e.d);
      story.category = 'rivalry';
      story.teamIds = teamsOf(save, r);
      story.playerIds = team ? [] : r.ids.slice();
      if (e.g) story.gameId = e.g;
      story.details = details;
      story.date = e.d;
      if (!set.ticker) story.ticker = false;
      out.push(story);
    });
    return out;
  }

  /** Is this the first game of its playoff series? */
  function seriesOpener(save, g) { var s = g && seasonRec(save, g.seasonYear); return !!s && firstOfSeries(s, g); }
  function firstOfSeries(s, g) {
    if (!g.seriesId) return false;
    return !(s.games || []).some(function (x) { return x.seriesId === g.seriesId && x.id !== g.id && (cmpDate(x.date, g.date) < 0 || (x.date === g.date && x.status === 'final')); });
  }
  /**
   * Previews of the day's significant rivalry games (scheduled matchups only): a Heated or
   * Historic rivalry meeting, or a playoff series opening between active rivals who met in an
   * earlier postseason (or Established ones). -> stories as above (key 'pre:<gameId>')
   */
  function previews(save, date) {
    var set = settings(save), S = save && save.rivalries, out = [];
    if (!set.news || !set.teams || !isValid(S)) return out;
    var s = seasonRec(save, save.calendar.seasonYear);
    if (!s) return out;
    (s.games || []).forEach(function (g) {
      if (g.date !== date || g.status !== 'scheduled' || g.phase === 'preseason' || g.phase === 'play-in') return;
      var r = between(save, g.awayId, g.homeId);
      if (!r || status(save, r) !== 'active') return;
      var c = clsOf(save, r), away = teamName(save, g.awayId), home = teamName(save, g.homeId), when = D().Season.formatDate(date, 'medium'), head = null, imp = 2;
      if (g.phase !== 'regular') {
        if (!firstOfSeries(s, g)) return;
        var past = seriesHistory(save, r), Y = save.calendar.seasonYear, run = 0;
        while (past.some(function (e) { return e.Y === Y - 1 - run; })) run++;
        var nth = { 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth' }[run + 1] || ordinal(run + 1);
        if (run >= 1) head = away + ' and ' + home + ' meet in the playoffs for the ' + nth + ' consecutive season.';
        else if (past.length) head = away + ' and ' + home + ' meet in the playoffs again: their ' + ordinal(past.length + 1) + ' postseason series.';
        else if (CLASS_RANK[c.id] >= CLASS_RANK.established) head = c.label + ' rivals ' + away + ' and ' + home + ' meet in the playoffs.';
        if (!head) return;
        if (g.phase === 'finals') imp = 3;
      } else {
        if (CLASS_RANK[c.id] < CLASS_RANK.heated) return;
        head = away + ' and ' + home + ' renew their ' + c.label.toLowerCase() + ' rivalry (' + when + ').';
      }
      var last = r.h2h && r.h2h.last, details = ['Rivalry: ' + c.label + ' · intensity ' + Math.round(intensity(save, r)) + ' · peak ' + Math.round(r.peak || 0)];
      var f = factLine(save, r);
      if (f) details.push(f);
      if (last) details.push('Last meeting: ' + nm(save, r, last.w) + ' won ' + score(last.sc) + ' (' + D().Season.formatDate(last.d, 'medium') + ').');
      var st = { key: 'pre:' + g.id, category: 'rivalry', importance: imp, headline: head, body: away + ' visit ' + home + ' on ' + when + ', ' + CLASS_WORD[c.id] + ' rivalry.',
        teamIds: [g.homeId, g.awayId], playerIds: [], gameId: g.id, details: details, date: date };
      if (!set.ticker) st.ticker = false;
      out.push(st);
    });
    return out;
  }

  /**
   * Ticket demand added by an active franchise rivalry at a home game (share of capacity,
   * before the price; League Rules › Rivalry Attendance). It replaces the finances' flat
   * division-opponent bonus when larger, so the two never add up. Capacity, price and the
   * seeded noise still apply: no rivalry game is a guaranteed sellout.
   */
  function attendanceBoost(save, homeId, awayId) {
    if (!settings(save).attendance) return 0;
    var r = between(save, homeId, awayId);
    if (!r || status(save, r) !== 'active') return 0;
    return CONFIG.attendance[clsOf(save, r).id] || 0;
  }
  /**
   * Fan hype from this season's results against Established (40+) active rivals: +/- 1 per game
   * over .500, within +/-4, after 2 games. Part of the hype target, so it fades with the season.
   */
  function hypeEdge(save, teamId) {
    var S = save && save.rivalries;
    if (!isValid(S) || !settings(save).attendance) return 0;
    var Y = save.calendar.seasonYear, diff = 0, n = 0;
    Object.keys(S.teams).forEach(function (k) {
      var r = S.teams[k], i = side(r, teamId), h = r.h2h;
      if (i === -1 || !h || !h.cur || h.cur.Y !== Y || r.dormant || intensity(save, r) < 40) return;
      var w = h.cur.reg[i] + h.cur.post[i], l = h.cur.reg[1 - i] + h.cur.post[1 - i];
      diff += w - l; n += w + l;
    });
    return n >= 2 ? clamp(diff * CONFIG.hype.perGame, -CONFIG.hype.max, CONFIG.hype.max) : 0;
  }
  /**
   * The rivalry as it stood at tip-off, kept with the game record (HDGameSim.finish) so its
   * play-by-play reads the same later: { c: class id, p: [[playerId, playerId]] } | null
   */
  function gameContext(save, g) {
    if (!g || !settings(save).on) return null;
    var fr = forGame(save, g), c = fr && fr.status === 'active' ? fr.cls.id : null;
    var p = playerMatchups(save, g.awayId, g.homeId).map(function (m) { return m.rec.ids.slice(); });
    if ((!c || c === 'none') && !p.length) return null;
    var out = {};
    if (c && c !== 'none') out.c = c;
    if (p.length) out.p = p;
    return out;
  }

  /* --- text (generated from the records; nothing invented) ---------------------------- */

  var ROUND = { 1: 'First Round', 2: 'Conference Semifinals', 3: 'Conference Finals', finals: 'Finals', 'play-in': 'Play-In' };
  // the round's name in that season's own format (league-wide brackets have no Conference Finals)
  function roundName(save, Y, round) {
    if (typeof round !== 'number') return ROUND[round] || 'playoff';
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    if (!s) return ROUND[round] || 'playoff';
    var f = (typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js')).ofSeason(s);
    return f.rounds > 1 ? (typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js')).roundNames(f.rounds, f.split)[round - 1] || 'playoff' : 'playoff';
  }
  function teamName(save, id) { var t = teamOf(save, id); return t ? (t.city || t.fullName) : 'A former franchise'; }
  function playerName(save, id) { var p = findPlayer(save, id); return p ? [p.firstName, p.lastName].filter(Boolean).join(' ') : 'A former player'; }
  function nm(save, r, id) { return r.type === 'team' ? teamName(save, id) : playerName(save, id); }
  function otWord(n) { return n === 1 ? 'overtime' : n === 2 ? 'double overtime' : n === 3 ? 'triple overtime' : n + ' overtimes'; }
  function score(sc) { return sc ? sc.replace('-', '–') : ''; }

  function describe(save, r, e) {
    var t = describeOne(save, r, e), n = e.x && e.x.earlier;
    return n ? t + ' (After ' + n + ' earlier encounter' + (n === 1 ? '' : 's') + ' that season.)' : t;
  }
  function describeOne(save, r, e) {
    var x = e.x || {}, other = function (id) { return r.ids[0] === id ? r.ids[1] : r.ids[0]; };
    switch (e.k) {
      case 'game': {
        var w = nm(save, r, e.w), l = nm(save, r, other(e.w)), parts = [];
        var lead = w + ' beat ' + l + ' ' + score(e.sc);
        if (x.ot) lead += ' in ' + otWord(x.ot);
        if (x.buzzer && x.gw) parts.push('on a buzzer-beater by ' + playerName(save, x.gw));
        else if (x.gw) parts.push('on a late go-ahead basket by ' + playerName(save, x.gw));
        if (x.comeback) parts.push('after trailing by ' + x.comeback);
        var s = lead + (parts.length ? ' ' + parts.join(', ') : '') + '.';
        if (x.positioning) s += ' A late-season game between playoff contenders.';
        if (x.doubles) s += ' ' + x.doubles.map(function (p) { return 'Double technical: ' + playerName(save, p[0]) + ' and ' + playerName(save, p[1]) + '.'; }).join(' ');
        if (x.ejected) s += ' Ejected: ' + x.ejected.map(function (p) { return playerName(save, p); }).join(', ') + '.';
        return s;
      }
      case 'series': {
        var rd = roundName(save, e.Y, x.round);
        if (r.type === 'team') {
          return nm(save, r, e.w) + ' beat ' + nm(save, r, other(e.w)) + ' ' + score(e.sc) + ' in the ' + rd + (x.seven ? ', winning Game 7' : x.decider ? ' in the deciding game' : '') + '.' +
            (x.prior ? ' Their ' + ordinal(x.prior + 1) + ' postseason meeting in ' + (CONFIG.weights.repeatSeasons + 1) + ' seasons.' : '');
        }
        var pa = e.p || r.ids;
        return playerName(save, pa[0]) + '’s team beat ' + playerName(save, pa[1]) + '’s ' + score(e.sc) + ' in the ' + rd + (x.seven ? ' (Game 7)' : '') + '.';
      }
      case 'movement':
        return (e.p || []).map(function (p) { return playerName(save, p); }).join(', ') + ' traded between ' + nm(save, r, r.ids[0]) + ' and ' + nm(save, r, r.ids[1]) + '.';
      case 'duel':
        return playerName(save, e.p[0]) + ' (' + x.pts[0] + ' pts) and ' + playerName(save, e.p[1]) + ' (' + x.pts[1] + ' pts) went head to head; ' + playerName(save, e.w) + '’s team won ' + score(e.sc) + '.';
      case 'clutch':
        return playerName(save, e.p[0]) + (x.buzzer ? ' beat the buzzer over ' : ' hit the game-winner over ') + playerName(save, e.p[1]) + ' (' + score(e.sc) + ').';
      case 'confront':
        return 'Double technical foul: ' + playerName(save, e.p[0]) + ' and ' + playerName(save, e.p[1]) + '.';
      case 'award': {
        var aw = x.award === 'ROY' ? 'Rookie of the Year' : 'MVP';
        return playerName(save, e.p[0]) + ' (' + ordinal(x.ranks[0]) + ') and ' + playerName(save, e.p[1]) + ' (' + ordinal(x.ranks[1]) + ') finished near the top of the ' + aw + ' race.';
      }
      case 'seed': return 'Set as a starting ' + (classify(SEED_LEVELS[x.level] || 20).label.toLowerCase()) + ' rivalry in League Rules.';
      case 'level': return 'The rivalry became ' + classify(x.v).label.toLowerCase() + ' (' + Math.round(x.v) + ').';
      case 'dormant': return 'The rivalry went dormant (peak ' + Math.round(x.peak) + ').';
      case 'reignited': return 'The rivalry reignited (back to ' + Math.round(x.to) + ', peak ' + Math.round(x.peak) + ').';
      case 'streak': return nm(save, r, e.w) + ' won ' + x.n + ' straight against ' + nm(save, r, other(e.w)) + ' (' + score(e.sc) + ').';
      default: return '';
    }
  }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

  return {
    VERSION: VERSION, CONFIG: CONFIG, RULE_DEFAULTS: RULE_DEFAULTS, SEED_LEVELS: SEED_LEVELS, ROUND: ROUND,
    ensure: ensure, isValid: isValid, settings: settings, foundation: foundation,
    afterGame: afterGame, daily: daily, onNewSeason: onNewSeason, seed: seed,
    get: get, between: between, list: list, forTeam: forTeam, forPlayer: forPlayer,
    intensity: intensity, classify: classify, status: status, describe: describe,
    meetings: meetings, nextMeeting: nextMeeting, seriesHistory: seriesHistory, matchup: matchup, forGame: forGame, playerMatchups: playerMatchups, pairKey: pairKey,
    stories: stories, previews: previews, attendanceBoost: attendanceBoost, hypeEdge: hypeEdge, gameContext: gameContext, seriesOpener: seriesOpener
  };
});
