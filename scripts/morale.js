/* ==========================================================================
   HOOPS DYNASTY — player morale
   Morale (0–100) is evaluated from the save itself, so it always reflects
   the league as it stands:

     playing time & role     actual role (lineup / depth) vs the role the
                             player believes he has earned, or the role
                             promised when he signed (player.promise, set by
                             scripts/free-agency.js; a shortfall against a
                             promise weighs PROMISE_BROKEN times as much)
     team success & hype     record once games are played; until then the
                             roster's strength relative to the league
     roster & trade moves    morale events recorded by future transactions
     focus & development     young players with upside want real minutes
     market & facilities     market size + ownership investment (the owner's
                             spending trait stands in for facilities)
     locker room             captain and personalities buffer / amplify
     off-court events        morale events (none are generated yet)
     temperament             a seeded personal baseline

   Stored in the save:
     player.personality       one of PERSONALITIES (seeded, never changes)
     save.morale = { captains: { teamId: playerId }, events: [event] }
       event = { id, playerId, teamId?, kind: 'roster'|'off-court', delta,
                 reason, date, expires? }   (published by future systems)

   Effects for systems that don't exist yet are exposed as functions:
     performanceModifiers()  confidence / consistency in games, incl. blowouts
     contractOutlook()       re-sign willingness, asking price, FA / trade risk
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./random.js') : root.HDRandom, node ? require('./season.js') : root.HDSeason,
    function () { return node ? require('./coaches.js') : root.HDCoaches; },
    function () { return node ? require('./coaching-staff.js') : root.HDStaff; });
  if (node) module.exports = api;
  else root.HDMorale = api;
})(typeof self !== 'undefined' ? self : this, function (R, Season, Coaches, Staff) {
  'use strict';
  // the person's own pronouns (scripts/personnel.js; they/them when no gender is on record)
  function Pers() { return typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js'); }  // eslint-disable-line no-undef

  var CONFIG = Object.freeze({
    BASE: 67,
    MIN: 3, MAX: 98,
    MOODS: [ // highest first (id: the face icon / color — high, mid, low)
      { id: 'high', min: 90, label: 'Thrilled', tier: 'thrilled' },
      { id: 'high', min: 80, label: 'Happy', tier: 'happy' },
      { id: 'mid',  min: 65, label: 'Content', tier: 'content' },
      { id: 'mid',  min: 50, label: 'Concerned', tier: 'concerned' },
      { id: 'low',  min: 30, label: 'Unhappy', tier: 'unhappy' },
      { id: 'low',  min: 0,  label: 'Disgruntled', tier: 'disgruntled' }
    ],
    // Persistent morale moves toward the evaluated (equilibrium) value after each game
    DRIFT: { rate: 0.12, up: 1.5, down: 1.5, bigDown: 2.5, bigGap: 25 },
    WINDOW: 8,                      // rolling games for playing-time satisfaction
    PLAYING_TIME: { short: 28, maxPenalty: 25, over: 20, overMax: 8, met: 4, notStarting: 3 },
    EXEMPT: ['blowout', 'fouls', 'rest', 'injury', 'ejection'],   // reduced minutes that don't count against the coach
    COMPLAINT: { below: 50, cooldownDays: 21, minRole: 12, gap: 4 },   // only rotation-level expectations, 4+ MPG short
    TRADE_REQUEST: { below: 30, games: 12, risk: 0.35, minRole: 22 },  // sustained, and only players who expect a real role
    TEMPERAMENT_SD: 7,
    ROTATION_SLOTS: 9,            // 5 starters + 4 regular rotation players
    VETERAN_AGE: 31,
    PROMISE_BROKEN: 1.3           // playing-time shortfall against a role promised at signing
  });

  // sens: multipliers on factor groups; buffer < 1 calms swings, > 1 amplifies
  var PERSONALITIES = Object.freeze({
    'leader':       { label: 'Leader',       share: 8,  role: 0.85, team: 1.1, market: 0.7, dev: 1,   swing: 0.8,
      summary: 'Steadies the locker room; takes setbacks in stride.' },
    'professional': { label: 'Professional', share: 25, role: 0.7,  team: 1,   market: 0.6, dev: 0.9, swing: 0.8,
      summary: 'Accepts any role and prepares the same way every day.' },
    'competitor':   { label: 'Competitor',   share: 20, role: 1.1,  team: 1.5, market: 0.8, dev: 1,   swing: 1,
      summary: 'Lives and dies with winning.' },
    'easygoing':    { label: 'Easygoing',    share: 20, role: 0.8,  team: 0.8, market: 0.5, dev: 0.8, swing: 0.75,
      summary: 'Hard to rattle; happy almost anywhere.' },
    'spotlight':    { label: 'Spotlight',    share: 15, role: 1.3,  team: 1,   market: 2,   dev: 1.1, swing: 1.15,
      summary: 'Wants a featured role and a big stage.' },
    'volatile':     { label: 'Volatile',     share: 12, role: 1.3,  team: 1.2, market: 1,   dev: 1.2, swing: 1.35,
      summary: 'Big highs, bigger lows — and the whole locker room hears about it.' }
  });
  var PERSONALITY_IDS = Object.keys(PERSONALITIES);

  var ROLES = ['reserve', 'bench', 'rotation', 'starter'];
  var ROLE_LABELS = { reserve: 'Reserve', bench: 'Bench', rotation: 'Rotation', starter: 'Starter' };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /* --- personalities & captains ------------------------------------------- */

  function personalityFor(seed, playerId) {
    var r = R.rng('personality:' + seed + ':' + playerId);
    var total = PERSONALITY_IDS.reduce(function (s, k) { return s + PERSONALITIES[k].share; }, 0);
    var x = r.next() * total;
    for (var i = 0; i < PERSONALITY_IDS.length; i++) { x -= PERSONALITIES[PERSONALITY_IDS[i]].share; if (x <= 0) return PERSONALITY_IDS[i]; }
    return 'professional';
  }

  // Adds a personality to any player without one (never changes existing)
  function addPersonalities(players, seed) {
    (players || []).forEach(function (p) { if (!PERSONALITIES[p.personality]) p.personality = personalityFor(seed, p.id); });
    return players;
  }

  function captainScore(p) {
    var bonus = { leader: 30, professional: 12, competitor: 6, easygoing: 0, spotlight: -4, volatile: -30 }[p.personality] || 0;
    if (p.traits) bonus = bonus / 2 + (p.traits.leadership - 50) * 0.8 - Math.max(0, p.traits.volatility - 60) * 0.5;
    return bonus + p.overall * 0.5 + Math.min(p.experience || 0, 12) * 1.5;
  }

  function pickCaptain(players) {
    return players.slice().sort(function (a, b) { return captainScore(b) - captainScore(a) || a.id.localeCompare(b.id); })[0] || null;
  }

  function ensure(save) {
    if (!save.morale || typeof save.morale !== 'object') save.morale = { captains: {}, events: [] };
    if (!save.morale.captains) save.morale.captains = {};
    if (!Array.isArray(save.morale.events)) save.morale.events = [];
    addPersonalities(save.players, R.seedOf(save));
    save.teams.forEach(function (t) {
      var roster = save.players.filter(function (p) { return p.teamId === t.id; });
      var cur = save.morale.captains[t.id];
      if (!cur || !roster.some(function (p) { return p.id === cur; })) {
        var c = pickCaptain(roster);
        if (c) save.morale.captains[t.id] = c.id; else delete save.morale.captains[t.id];
      }
    });
    return save.morale;
  }

  function setCaptain(save, teamId, playerId) {
    ensure(save);
    var p = save.players.filter(function (x) { return x.id === playerId && x.teamId === teamId; })[0];
    if (!p) return false;
    save.morale.captains[teamId] = playerId;
    return true;
  }

  /* --- roles -------------------------------------------------------------- */

  // A role promised when he signed (scripts/free-agency.js): { role, teamId, contractId, date, until }.
  // It's what the player expects from that team for the life of the deal.
  function promisedRole(p, seasonYear) {
    var pr = p && p.promise;
    return pr && pr.teamId === p.teamId && (seasonYear == null || pr.until >= seasonYear) && roleById(pr.role) ? pr.role : null;
  }
  var PROMISE_TIER = { franchise: 3, star: 3, starter: 3, sixth: 2, key: 2, rotation: 2, prospect: 1, deep: 1, reserve: 0 };

  // What the player believes he has earned
  function expectedRole(p) {
    var promised = promisedRole(p);
    if (promised) return ROLES[PROMISE_TIER[promised]];
    var i = p.overall >= 79 ? 3 : p.overall >= 72 ? 2 : p.overall >= 62 ? 1 : 0;
    if (p.age <= 23 && p.potential - p.overall >= 8 && i < 2) i = 2;            // wants development minutes
    if (p.personality === 'spotlight' && i < 3 && p.overall >= 74) i++;          // overrates his role
    if (p.personality === 'professional' && p.age >= CONFIG.VETERAN_AGE && i > 1 && p.overall < 76) i--;  // accepts a smaller role
    return ROLES[i];
  }

  // Role he actually has: lineup, then depth order by overall
  // The team's head coach (scripts/coaches.js), if the save has coaches
  function coachOf(save, teamId) { var C = Coaches(); return C && save.coaches ? C.forTeam(save, teamId) : null; }
  // Assistant staff effects (scripts/coaching-staff.js)
  function staffEffects(save, teamId) {
    var S = Staff();
    return S && save.coaches && save.coaches.assistantsByTeam ? S.moraleEffects(save, teamId) : { benchBuffer: 0, streakImmune: false, tradeDemand: 1, incidents: 1 };
  }
  function rotationSlots(save, teamId) { var C = Coaches(), c = coachOf(save, teamId); return c ? C.rotationSize(c) : CONFIG.ROTATION_SLOTS; }

  function actualRoles(save, teamId) {
    var coach = coachOf(save, teamId);
    var score = function (p) { return coach ? Coaches().minutesScore(coach, p) : p.overall; };
    var roster = save.players.filter(function (p) { return p.teamId === teamId; });
    var lineup = (save.lineups || {})[teamId] || {};
    var starters = {};
    Object.keys(lineup).forEach(function (pos) { starters[lineup[pos]] = true; });
    var bench = roster.filter(function (p) { return !starters[p.id]; })
      .sort(function (a, b) { return score(b) - score(a) || a.id.localeCompare(b.id); });
    var out = {};
    roster.forEach(function (p) { if (starters[p.id]) out[p.id] = 'starter'; });
    var rotationSpots = rotationSlots(save, teamId) - Object.keys(starters).length;
    bench.forEach(function (p, i) { out[p.id] = i < rotationSpots ? 'rotation' : i < rotationSpots + 4 ? 'bench' : 'reserve'; });
    return out;
  }

  /* --- role expectations (what the player believes his role should be) ---------- */
  // Kept separate from coach-recommended minutes (scripts/rotations.js):
  // expectations come from ability, career, contract, age and personality.
  var ROLE_CATALOG = [
    { id: 'franchise', label: 'Franchise Player', min: 34, max: 38, starter: true },
    { id: 'star', label: 'Star', min: 31, max: 36, starter: true },
    { id: 'starter', label: 'Starter', min: 26, max: 33, starter: true },
    { id: 'sixth', label: 'Sixth Player', min: 22, max: 28 },
    { id: 'key', label: 'Key Rotation Player', min: 18, max: 25 },
    { id: 'rotation', label: 'Rotation Player', min: 12, max: 20 },
    { id: 'prospect', label: 'Developmental Prospect', min: 4, max: 14 },
    { id: 'deep', label: 'Deep Bench Player', min: 2, max: 10 },
    { id: 'reserve', label: 'Reserve', min: 0, max: 6 }
  ];
  function roleById(id) { return ROLE_CATALOG.filter(function (r) { return r.id === id; })[0]; }
  function careerLast(save, p) {
    var rows = save.careerStats && save.careerStats.players[p.id];
    if (!rows) return null;
    var prev = rows.filter(function (r) { return r.competition === 'regular' && r.seasonYear < save.calendar.seasonYear && r.g > 0; })
      .sort(function (a, b) { return b.seasonYear - a.seasonYear; })[0];
    return prev ? { mpg: prev.mp / prev.g, gsShare: prev.gs / prev.g } : null;
  }
  function contractShare(save, p) {
    var K = save.contracts, cap = save.league.rules.salaryCap || 141000000;
    if (!K || !K.byPlayer || !K.byPlayer[p.id]) return 0;
    var c = K.byPlayer[p.id].map(function (id) { return K.contracts[id]; }).filter(function (x) { return x && x.status === 'active'; })[0];
    var y = c && c.years.filter(function (y) { return y.seasonYear === save.calendar.seasonYear; })[0];
    return y ? y.salary / cap : 0;
  }
  /** Expected role and playing-time range (cached per season on player.condition.expect). */
  function roleExpectation(save, p, opts) {
    var c = p.condition;
    if (!(opts && opts.fresh) && c && c.expect && c.expect.season === save.calendar.seasonYear && c.expect.teamId === p.teamId) return c.expect;
    var mates = save.players.filter(function (q) { return q.teamId === p.teamId; }).sort(function (a, b) { return b.overall - a.overall || a.id.localeCompare(b.id); });
    var rank = Math.max(0, mates.indexOf(p));
    var last = careerLast(save, p), share = contractShare(save, p), tr = p.traits || {};
    var s = p.overall;
    if (last) s += (last.mpg >= 30 ? 3 : last.mpg >= 24 ? 1 : last.mpg < 12 ? -2 : 0) + (last.gsShare >= 0.6 ? 2 : 0);
    s += share >= 0.3 ? 5 : share >= 0.2 ? 3 : share >= 0.1 ? 1 : 0;
    var ego = p.personality === 'spotlight' ? 3 : p.personality === 'volatile' ? 1 : 0;
    if ((p.personality === 'professional' || p.personality === 'easygoing') && p.age >= CONFIG.VETERAN_AGE) ego -= 2;
    if (typeof tr.loyalty === 'number') ego += (50 - tr.loyalty) / 50;          // less loyal: thinks he's owed more
    s += ego;
    var id;
    if (rank === 0 && s >= 84) id = 'franchise';
    else if (rank <= 2 && s >= 80) id = 'star';
    else if (rank <= 4 || s >= 76) id = 'starter';
    else if (p.age <= 22 && p.potential - p.overall >= 10 && p.overall < 72) id = 'prospect';
    else if (rank === 5) id = 'sixth';
    else if (rank <= 7) id = 'key';
    else if (rank <= 9) id = 'rotation';
    else if (rank <= 11) id = 'deep';
    else id = 'reserve';
    // an established veteran expects to keep playing (unless he's a team-first professional)
    if (last && p.age >= CONFIG.VETERAN_AGE && last.mpg >= 28 && ['sixth', 'key', 'rotation', 'deep', 'reserve'].indexOf(id) !== -1 && p.personality !== 'professional') id = 'sixth';
    // the role the team promised him replaces his own estimate
    var promised = promisedRole(p, save.calendar.seasonYear);
    if (promised) id = promised;
    var r = roleById(id);
    var out = { season: save.calendar.seasonYear, teamId: p.teamId, role: id, label: r.label, min: r.min, max: r.max, starter: !!r.starter, promised: !!promised };
    if (c) c.expect = out;
    return out;
  }

  // Rolling playing time vs. the expected range -> one "Playing time & role" factor
  function playingTime(save, p, P, ctx) {
    var c = p.condition, log = c && Array.isArray(c.log) ? c.log : [];
    var season = log.filter(function (x) { return x.d >= Season.windowStart(save.calendar.seasonYear); }).slice(-CONFIG.WINDOW);
    if (season.length < 3) return null;                                     // not enough games: the lineup role decides
    var exp = roleExpectation(save, p), PT = CONFIG.PLAYING_TIME;
    var exempt = 0, sum = 0, starts = 0;
    season.forEach(function (x) {
      var reg = x.m * 48 / (48 + 5 * (x.o || 0));                            // overtime minutes don't inflate the role
      if (x.why && CONFIG.EXEMPT.indexOf(x.why) !== -1) { exempt++; sum += Math.max(reg, exp.min); } else sum += reg;
      if (x.s) starts++;
    });
    var mpg = sum / season.length, impact, detail;
    var tr = p.traits || {}, accept = 0.75 + (typeof tr.volatility === 'number' ? tr.volatility / 200 : 0.25) + (typeof tr.loyalty === 'number' ? (100 - tr.loyalty) / 400 : 0.12);
    // a championship-focused veteran on a contender accepts less
    if (p.personality === 'competitor' && p.age >= CONFIG.VETERAN_AGE && ctx.winPct != null && ctx.winPct >= 0.6) accept *= 0.5;
    if (mpg < exp.min) {
      impact = -Math.min(PT.maxPenalty, (exp.min - mpg) / Math.max(exp.min, 6) * PT.short * P.role * accept);
      if (exp.starter && starts / season.length < 0.5) impact -= PT.notStarting * P.role;   // same issue (a demotion): folded into one factor
      if (exp.promised) impact *= CONFIG.PROMISE_BROKEN;                    // a broken promise stings more than a missed hope
      detail = (exp.promised ? 'Promised a ' + exp.label.toLowerCase() + ' role when ' + Pers().pronoun(p, 'subject') + ' signed. ' : '') + 'Expects ' + exp.min + '–' + exp.max + ' MPG as a ' + exp.label.toLowerCase() + '; averaging ' + mpg.toFixed(1) + ' over the last ' + season.length + ' games.';
    } else if (mpg > exp.max) {
      impact = Math.min(PT.overMax, (mpg - exp.max) / Math.max(exp.max, 6) * PT.over);
      detail = 'An expanded role: ' + mpg.toFixed(1) + ' MPG (expected ' + exp.min + '–' + exp.max + ').';
    } else { impact = PT.met; detail = 'Playing time matches ' + Pers().pronoun(p, 'possessive') + ' role (' + mpg.toFixed(1) + ' MPG; expected ' + exp.min + '–' + exp.max + ').'; }
    if (exempt) detail += ' ' + exempt + ' game' + (exempt > 1 ? 's' : '') + ' with reduced minutes for rest, fouls or a blowout aren’t held against the coach.';
    return { impact: Math.max(-PT.maxPenalty * (exp.promised ? CONFIG.PROMISE_BROKEN : 1), impact), detail: detail, mpg: mpg, games: season.length, starts: starts, expect: exp };
  }

  /* --- context shared by a team ------------------------------------------- */

  function teamContext(save, teamId) {
    ensure(save);
    var team = save.teams.filter(function (t) { return t.id === teamId; })[0];
    var roster = save.players.filter(function (p) { return p.teamId === teamId; });
    var st = save.standings && save.standings[teamId];
    var gp = st ? st.wins + st.losses : 0;
    var sorted = save.teams.map(function (t) { return t.overall; }).sort(function (a, b) { return b - a; });
    var rank = sorted.indexOf(team.overall);
    var percentile = save.teams.length > 1 ? 1 - rank / (save.teams.length - 1) : 0.5;
    var owner = (save.owners || []).filter(function (o) { return o.teamId === teamId; })[0];
    var captainId = save.morale.captains[teamId];
    var captain = roster.filter(function (p) { return p.id === captainId; })[0] || null;
    var volatileCount = roster.filter(function (p) { return p.personality === 'volatile'; }).length;
    return {
      team: team, roster: roster, roles: actualRoles(save, teamId),
      winPct: gp ? st.wins / gp : null, gamesPlayed: gp, percentile: percentile, rank: rank + 1,
      owner: owner, captain: captain, volatileCount: volatileCount
    };
  }

  /* --- evaluation ----------------------------------------------------------- */

  function moodFor(value) {
    if (typeof value !== 'number' || !isFinite(value)) return null;
    for (var i = 0; i < CONFIG.MOODS.length; i++) if (value >= CONFIG.MOODS[i].min) return CONFIG.MOODS[i];
    return CONFIG.MOODS[CONFIG.MOODS.length - 1];
  }

  /**
   * @returns { value, mood{id,label}, personality, expectedRole, role,
   *            captain(bool), factors: [{ id, label, impact, detail }] }
   */
  function evaluate(save, player, ctx) {
    ensure(save);
    ctx = ctx || teamContext(save, player.teamId);
    var P = PERSONALITIES[player.personality] || PERSONALITIES.professional;
    var factors = [];
    function add(id, label, impact, detail) { factors.push({ id: id, label: label, impact: impact, detail: detail }); }

    // Playing time & role: actual rolling minutes once games are played (below), else the lineup role
    var ptf = playingTime(save, player, P, ctx);
    var exp = expectedRole(player), act = ctx.roles[player.id] || 'reserve';
    var diff = ROLES.indexOf(act) - ROLES.indexOf(exp);
    var roleImpact = diff < 0 ? diff * 8 * P.role : diff > 0 ? Math.min(8, diff * 4) : 4;
    // Stars take a demotion much harder than fringe starters do
    if (diff < 0 && exp === 'starter') roleImpact -= Math.max(0, player.overall - 78) * 0.7 * P.role;
    // Player relations on the staff soften limited-minutes frustration
    var fx = staffEffects(save, player.teamId);
    if (roleImpact < 0 && fx.benchBuffer > 0) roleImpact *= 1 - fx.benchBuffer;
    // a promise made at signing is judged on games played, not on the depth chart the day he arrives
    var promised = promisedRole(player, save.calendar.seasonYear);
    if (ptf) add('role', 'Playing time & role', ptf.impact, ptf.detail);
    else if (promised && diff < 0) add('role', 'Playing time & role', 0,
      'Signed with the promise of a ' + roleById(promised).label.toLowerCase() + ' role; waiting to see it honored.');
    else add('role', 'Playing time & role', roleImpact,
      diff < 0 ? 'Expects a ' + ROLE_LABELS[exp].toLowerCase() + ' role; currently ' + ROLE_LABELS[act].toLowerCase() + '.'
        : diff > 0 ? 'Getting more than expected: ' + ROLE_LABELS[act].toLowerCase() + '.'
        : 'Role matches expectations (' + ROLE_LABELS[act].toLowerCase() + ').');

    // Team success & hype
    var teamImpact, teamDetail;
    if (ctx.gamesPlayed > 0) {
      teamImpact = (ctx.winPct - 0.5) * 30;
      teamDetail = 'Team record ' + Math.round(ctx.winPct * 1000) / 1000 + ' win pct.';
    } else {
      teamImpact = ctx.percentile >= 0.85 ? 7 : ctx.percentile >= 0.6 ? 3 : ctx.percentile >= 0.3 ? 0 : -5;
      teamDetail = ctx.percentile >= 0.85 ? 'Preseason contender buzz.' : ctx.percentile >= 0.6 ? 'Expected playoff team.' : ctx.percentile >= 0.3 ? 'Middle-of-the-pack expectations.' : 'Low expectations this season.';
    }
    if (teamImpact < 0) teamImpact *= player.age >= 30 ? 1.5 : player.age <= 23 ? 0.5 : 1;
    add('team', 'Team success & hype', teamImpact * P.team, teamDetail);

    // Focus & development (young players with upside)
    if (player.age <= 24 && player.potential - player.overall >= 5) {
      var dev = ROLES.indexOf(act) >= 2;
      add('development', 'Focus & development', (dev ? 4 : -6) * P.dev, dev ? 'Developing with real minutes.' : 'Wants minutes to develop.');
    }

    // Market & facilities
    var mk = ctx.team.marketSize === 'large' ? 3 : ctx.team.marketSize === 'medium' ? 1 : -1;
    if (player.personality === 'easygoing' && mk < 0) mk = 1;
    var spend = ctx.owner && ctx.owner.traits ? (ctx.owner.traits.spending - 55) / 10 : 0;
    add('market', 'Market & facilities', mk * P.market + clamp(spend, -3, 3),
      (ctx.team.marketSize === 'large' ? 'Big market' : ctx.team.marketSize === 'medium' ? 'Mid-size market' : 'Small market') +
      '; ' + (spend >= 1 ? 'ownership invests heavily in facilities.' : spend <= -1 ? 'ownership is frugal with facilities.' : 'solid facilities.'));

    // Roster & trade moves, off-court events (recorded by future systems)
    var today = save.calendar.currentDate;
    var active = save.morale.events.filter(function (e) {
      return e.playerId === player.id && (!e.expires || Season.compareDates(e.expires, today) >= 0);
    });
    var roster = active.filter(function (e) { return e.kind === 'roster'; }).reduce(function (s, e) { return s + e.delta; }, 0);
    add('moves', 'Roster & trade moves', roster, roster ? 'Reacting to recent roster moves.' : 'No recent roster moves.');
    var off = active.filter(function (e) { return e.kind === 'off-court'; });
    if (off.length) add('off-court', 'Off-court events', off.reduce(function (s, e) { return s + e.delta; }, 0), off.map(function (e) { return e.reason; }).join(' '));

    // Locker room: captain and personalities buffer or amplify swings
    // Temperament: the volatility stat sets how hard morale swings (falls
    // back to the personality type for players without stats)
    var swing = player.traits ? 0.7 + player.traits.volatility / 170 : P.swing;

    // Losing streaks hit volatile players hardest (once games are played)
    var stk = save.standings && save.standings[player.teamId] && save.standings[player.teamId].streak;
    if (stk && stk.type === 'L' && stk.count >= 3 && fx.streakImmune) {
      add('streak', 'Losing streak', 0, stk.count + '-game losing streak — the staff’s locker room glue keeps spirits up.');
    } else if (stk && stk.type === 'L' && stk.count >= 3) {
      var v = player.traits ? player.traits.volatility : 50;
      var buf = coachOf(save, player.teamId) ? Coaches().streakBuffer(coachOf(save, player.teamId), player) : 1;
      add('streak', 'Losing streak', -Math.min(12, (stk.count - 2) * (v / 50)) * buf, stk.count + '-game losing streak.');
    }
    var isCaptain = ctx.captain && ctx.captain.id === player.id;
    var lockerImpact = 0, lockerDetail = [];
    if (isCaptain) { lockerImpact += 3; lockerDetail.push('Proud to wear the captain’s armband.'); }
    else if (ctx.captain) {
      var cp = ctx.captain.personality;
      if (cp === 'leader') { swing *= 0.8; lockerImpact += 2; lockerDetail.push('Captain ' + ctx.captain.lastName + ' keeps the room steady.'); }
      else if (cp === 'professional') { swing *= 0.9; lockerDetail.push('Captain ' + ctx.captain.lastName + ' sets a professional tone.'); }
      else if (cp === 'volatile') { swing *= 1.15; lockerImpact -= 2; lockerDetail.push('Captain ' + ctx.captain.lastName + '’s moods ripple through the room.'); }
    }
    if (ctx.volatileCount >= 3) { swing *= 1.12; lockerImpact -= 2; lockerDetail.push(ctx.volatileCount + ' volatile personalities make the room tense.'); }
    add('locker', 'Locker room', lockerImpact, lockerDetail.join(' ') || 'A quiet locker room.');

    // Head coach: star management, discipline vs. temperament, veteran bias
    var cf = coachOf(save, player.teamId) && Coaches().moraleFactor(coachOf(save, player.teamId), player, ctx);
    if (cf) add('coach', 'Head coach', cf.impact, cf.detail);

    // Temperament (seeded)
    var temper = R.rng('temper:' + R.seedOf(save) + ':' + player.id).normal() * CONFIG.TEMPERAMENT_SD;

    // Swings: personality / room amplify or buffer every factor's distance from neutral
    var total = factors.reduce(function (s, f) { return s + f.impact; }, 0);
    var target = Math.round(clamp(CONFIG.BASE + temper + total * swing, CONFIG.MIN, CONFIG.MAX));
    factors.forEach(function (f) { f.impact = Math.round(f.impact * swing * 10) / 10; });
    // the player's current (persistent) morale; target = where his situation is pulling it
    var current = player.condition && typeof player.condition.morale === 'number' ? player.condition.morale : target;
    var value = Math.round(current);
    return {
      value: value, target: target, playingTime: ptf, expectation: roleExpectation(save, player), mood: moodFor(value), personality: player.personality, expectedRole: exp, role: act,
      captain: !!isCaptain, swing: Math.round(swing * 100) / 100, factors: factors
    };
  }

  function evaluateTeam(save, teamId) {
    var ctx = teamContext(save, teamId);
    var out = {};
    ctx.roster.forEach(function (p) { out[p.id] = evaluate(save, p, ctx); });
    return { players: out, context: ctx };
  }

  /* --- persistent morale: after each game --------------------------------------- */

  /** Give every player a starting morale from his situation (never resets an existing one). */
  function ensureState(save) {
    ensure(save);
    var teams = {};
    (save.players || []).forEach(function (p) {
      if (!p.teamId) return;
      if (!p.condition) p.condition = { energy: 100, morale: null, log: [] };
      if (typeof p.condition.morale !== 'number') {
        var ctx = teams[p.teamId] || (teams[p.teamId] = teamContext(save, p.teamId));
        p.condition.morale = evaluate(save, p, ctx).target;
      }
      roleExpectation(save, p);
    });
    return save;
  }

  /**
   * After a completed game: each player on both teams moves a capped step
   * toward the morale his situation now produces. Idempotent per game id.
   * -> [{ playerId, kind: 'complaint'|'trade-request', text }] new issues
   */
  function afterGame(save, gameId, teamIds, date) {
    if (!save.morale || !save.morale.captains) ensure(save);
    var out = [], D = CONFIG.DRIFT;
    if (!save.morale.processed) save.morale.processed = [];
    if (save.morale.processed.indexOf(gameId) !== -1) return out;
    save.morale.processed.push(gameId);
    if (save.morale.processed.length > 60) save.morale.processed.splice(0, save.morale.processed.length - 60);
    teamIds.forEach(function (teamId) {
      var ctx = teamContext(save, teamId), fx = staffEffects(save, teamId);
      ctx.roster.forEach(function (p) {
        if (!p.condition) p.condition = { energy: 100, morale: null, log: [] };
        var c = p.condition, ev = evaluate(save, p, ctx);
        var m = typeof c.morale === 'number' ? c.morale : ev.target, gap = ev.target - m;
        var step = clamp(gap * D.rate, -(gap < -D.bigGap ? D.bigDown : D.down), D.up);
        c.morale = Math.round(clamp(m + step, 0, 100) * 10) / 10;
        if (Math.abs(step) >= 0.3) {
          var worst = ev.factors.slice().sort(function (a, b) { return step < 0 ? a.impact - b.impact : b.impact - a.impact; })[0];
          c.moraleLog = (c.moraleLog || []).concat([{ d: date, delta: Math.round(step * 10) / 10, why: worst ? worst.label : '' }]).slice(-8);
        }
        // consequences of sustained low morale (with cooldowns; none from one ordinary game)
        var ptBad = ev.playingTime && ev.playingTime.impact < 0;
        c.low = c.morale < CONFIG.TRADE_REQUEST.below ? (c.low || 0) + 1 : 0;
        var PTd = ev.playingTime, CP = CONFIG.COMPLAINT;
        if (c.morale < CP.below && ptBad && PTd.expect.min >= CP.minRole && PTd.expect.min - PTd.mpg >= CP.gap && (!c.complaintAt || Season.daysBetween(c.complaintAt, date) >= CONFIG.COMPLAINT.cooldownDays)) {
          c.complaintAt = date;
          out.push({ playerId: p.id, teamId: teamId, kind: 'complaint', text: 'wants a bigger role: ' + ev.playingTime.detail });
        }
        var tr = p.traits || {}, outlook = contractOutlook(c.morale, p.personality, p.traits);
        var temperament = (typeof tr.volatility === 'number' && tr.volatility >= 60) || p.personality === 'spotlight' || p.personality === 'volatile';
        if (c.low >= CONFIG.TRADE_REQUEST.games && temperament && ev.expectation.min >= CONFIG.TRADE_REQUEST.minRole && outlook.tradeRequestRisk * (fx.tradeDemand || 1) >= CONFIG.TRADE_REQUEST.risk &&
          (!c.tradeRequestAt || c.tradeRequestAt < Season.windowStart(save.calendar.seasonYear))) {
          c.tradeRequestAt = date;
          out.push({ playerId: p.id, teamId: teamId, kind: 'trade-request', text: 'has requested a trade.' });
        }
      });
    });
    if (out.length) {
      save.morale.complaints = (save.morale.complaints || []).concat(out.map(function (x) { return Object.assign({ date: date }, x); })).slice(-60);
    }
    return out;
  }

  /** Why a player's morale is where it is (for the Rotations / profile breakdown). */
  function breakdown(save, p) {
    var ev = evaluate(save, p);
    var c = p.condition || {}, recent = (c.log || []).slice(-10);
    var mpg10 = recent.length ? recent.reduce(function (s, x) { return s + x.m; }, 0) / recent.length : null;
    var factors = ev.factors.filter(function (f) { return Math.abs(f.impact) >= 0.5 || f.id === 'role'; });
    var concern = ev.factors.slice().sort(function (a, b) { return a.impact - b.impact; })[0];
    return { value: ev.value, target: ev.target, mood: ev.mood, expectation: ev.expectation, mpg10: mpg10, games: recent.length,
      factors: factors, concern: concern && concern.impact < -1 ? concern : null, trend: (c.moraleLog || []).slice(-3), complaintAt: c.complaintAt || null, tradeRequestAt: c.tradeRequestAt || null };
  }

  /* --- rotation health ----------------------------------------------------- */

  /**
   * Overcrowded rotations, key contributors without minutes, excess
   * veterans — with concrete suggestions.
   * @returns { average, counts{high,mid,low}, captain, issues: [{ level, text }] }
   */
  function lockerRoomReport(save, teamId) {
    var ev = evaluateTeam(save, teamId);
    var ctx = ev.context;
    var list = ctx.roster.map(function (p) { return { p: p, m: ev.players[p.id] }; });
    var counts = { high: 0, mid: 0, low: 0 };
    list.forEach(function (x) { counts[x.m.mood.id]++; });
    var avg = list.length ? Math.round(list.reduce(function (s, x) { return s + x.m.value; }, 0) / list.length) : null;
    var issues = [];
    // Players whose own level earns regular minutes (development wishes are a separate factor)
    var wantMinutes = list.filter(function (x) { return x.p.overall >= 72; });
    var slots = rotationSlots(save, teamId);
    if (wantMinutes.length > slots) {
      var over = wantMinutes.length - slots;
      var excessVets = wantMinutes.filter(function (x) { return x.p.age >= CONFIG.VETERAN_AGE && ROLES.indexOf(x.m.role) < 2; })
        .sort(function (a, b) { return a.p.overall - b.p.overall; });
      var name = function (x) { return x.p.firstName + ' ' + x.p.lastName + ' (' + x.p.age + ', ' + x.p.overall + ' OVR)'; };
      var squeezed = wantMinutes.filter(function (x) { return ROLES.indexOf(x.m.role) < 2; })
        .sort(function (a, b) { return a.p.overall - b.p.overall; });
      var advice = excessVets.length
        ? ' Consider moving ' + excessVets.slice(0, over).map(name).join(', ') + ' so key contributors keep consistent minutes.'
        : squeezed.length
          ? ' Squeezed out: ' + squeezed.slice(0, 3).map(name).join(', ') + '. Trim the rotation or move one of them before their morale slips.'
          : '';
      issues.push({ level: 'warn', text: 'Crowded rotation: ' + wantMinutes.length + ' players expect regular minutes, but only ' + slots + ' rotation spots exist.' + advice });
    }
    var topSeven = list.slice().sort(function (a, b) { return b.p.overall - a.p.overall; }).slice(0, 7);
    topSeven.filter(function (x) { return ROLES.indexOf(x.m.role) < 2; }).forEach(function (x) {
      issues.push({ level: 'warn', text: x.p.firstName + ' ' + x.p.lastName + ' (' + x.p.overall + ' OVR) is one of the team’s best players but is outside the rotation.' });
    });
    var unhappyBench = list.filter(function (x) { return x.m.mood.id === 'low' && x.m.role !== 'starter'; });
    if (unhappyBench.length >= 3) issues.push({ level: 'warn', text: unhappyBench.length + ' bench players are unhappy with their role.' });
    var demandMult = staffEffects(save, teamId).tradeDemand;   // staff discipline / authority
    list.filter(function (x) { return contractOutlook(x.m.value, x.p.personality, x.p.traits).tradeRequestRisk * demandMult >= 0.35; }).forEach(function (x) {
      issues.push({ level: 'risk', text: x.p.firstName + ' ' + x.p.lastName + ' is unhappy enough to ask out.' });
    });
    if (!issues.length) issues.push({ level: 'ok', text: 'Minutes line up with expectations — no rotation crunch.' });
    return { average: avg, counts: counts, captain: ctx.captain, issues: issues, players: ev.players };
  }

  /* --- effects for future systems ---------------------------------------- */

  /**
   * In-game effect of morale (for the game simulation).
   * @param ctx { margin }  current score margin from the player's team view
   * @returns { offense, defense, consistency }  multipliers around 1.0;
   *          consistency scales performance variance (>1 = streakier)
   */
  function performanceModifiers(morale, ctx) {
    var m = clamp(typeof morale === 'number' ? morale : 60, 0, 100);
    var conf = (m - 60) / 40;                       // -1.5 .. +0.95
    var off = 1 + 0.03 * conf, def = 1 + 0.025 * conf;
    var consistency = 1 + Math.max(0, (60 - m) / 100);
    var margin = ctx && typeof ctx.margin === 'number' ? ctx.margin : 0;
    if (margin <= -15) {                            // trailing big: low morale folds, high morale keeps fighting
      off += m < 45 ? -0.02 : m >= 70 ? 0.01 : 0;
      def += m < 45 ? -0.025 : m >= 70 ? 0.01 : 0;
    } else if (margin >= 15) {                      // leading big: low morale coasts on defense
      def += m < 45 ? -0.02 : 0;
      consistency += m < 45 ? 0.1 : 0;
    }
    return { offense: Math.round(off * 1000) / 1000, defense: Math.round(def * 1000) / 1000, consistency: Math.round(consistency * 100) / 100 };
  }

  /**
   * Contract & roster consequences (for future contracts / free agency).
   * @returns { resignWillingness 0..1, askingPriceFactor (x market value),
   *            freeAgencyLeaveRisk 0..1, tradeRequestRisk 0..1, summary }
   */
  function contractOutlook(morale, personality, traits) {
    var m = clamp(typeof morale === 'number' ? morale : 60, 0, 100);
    var P = PERSONALITIES[personality] || PERSONALITIES.professional;
    if (traits) {
      // Personality stats refine it: temperament drives trade demands,
      // loyalty keeps players home, greed walks to the best offer
      P = { swing: 0.7 + traits.volatility / 170 };
      personality = traits.volatility >= 65 ? 'volatile' : (100 - traits.loyalty) >= 65 ? 'spotlight' : personality;
    }
    var willing = clamp((m - 25) / 60, 0, 1);
    var price = Math.round((1.12 - 0.2 * willing) * 100) / 100;   // happy: takes a reasonable deal
    var leave = clamp((70 - m) / 70 * (P.swing) * (traits ? 0.6 + (100 - traits.loyalty) / 125 : 1), 0, 1);
    var request = m >= 40 ? 0 : clamp((40 - m) / 40 * P.swing * (personality === 'volatile' || personality === 'spotlight' ? 1.3 : 0.8), 0, 1);
    var summary = m >= 70 ? 'Open to re-signing and willing to take a reasonable deal.'
      : m >= 45 ? 'Would listen to an extension at full market value.'
      : request >= 0.35 ? 'Unhappy — a real risk to walk in free agency or demand a trade.'
      : 'Unhappy — likely to test free agency.';
    return { resignWillingness: Math.round(willing * 100) / 100, askingPriceFactor: price,
      freeAgencyLeaveRisk: Math.round(leave * 100) / 100, tradeRequestRisk: Math.round(request * 100) / 100, summary: summary };
  }

  /**
   * Record a morale event (roster moves, off-court events). For future
   * systems; deduplicated by id.
   */
  function recordEvent(save, event) {
    ensure(save);
    if (save.morale.events.some(function (e) { return e.id === event.id; })) return null;
    save.morale.events.push(event);
    return event;
  }

  function isValid(save) {
    var m = save.morale;
    if (m === undefined) return true;
    if (!m || typeof m.captains !== 'object' || !Array.isArray(m.events) || m.events.length > 5000) return false;
    var ids = {};
    save.players.forEach(function (p) { ids[p.id] = p; });
    return Object.keys(m.captains).every(function (t) { var p = ids[m.captains[t]]; return p && p.teamId === t; }) &&
      m.events.every(function (e) { return e && typeof e.id === 'string' && ids[e.playerId] && (e.kind === 'roster' || e.kind === 'off-court') && typeof e.delta === 'number' && Math.abs(e.delta) <= 40 && typeof e.reason === 'string'; }) &&
      save.players.every(function (p) { return p.personality === undefined || PERSONALITIES[p.personality]; });
  }

  return {
    CONFIG: CONFIG,
    PERSONALITIES: PERSONALITIES,
    ROLE_LABELS: ROLE_LABELS,
    personalityFor: personalityFor,
    addPersonalities: addPersonalities,
    ensure: ensure,
    pickCaptain: pickCaptain,
    setCaptain: setCaptain,
    expectedRole: expectedRole, promisedRole: promisedRole,
    ROLE_CATALOG: ROLE_CATALOG, roleExpectation: roleExpectation, ensureState: ensureState, afterGame: afterGame, breakdown: breakdown,
    actualRoles: actualRoles,
    moodFor: moodFor,
    evaluate: evaluate,
    evaluateTeam: evaluateTeam,
    lockerRoomReport: lockerRoomReport,
    performanceModifiers: performanceModifiers,
    contractOutlook: contractOutlook,
    recordEvent: recordEvent,
    isValid: isValid
  };
});
