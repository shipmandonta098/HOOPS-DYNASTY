/* ==========================================================================
   HOOPS DYNASTY — coaching staff: assistants, coach contracts, firing,
   interim head coaches and hiring. Builds on scripts/coaches.js (the coach
   records and the head coach of each team).

   Stored in save.coaches (next to items / byTeam):
     assistantsByTeam: { [teamId]: [coachId, ...] }       (3 per team)
   and on each coach record:
     role:      'head' | 'assistant'
     interim:   true while an assistant is acting head coach
     contract:  { salary, startSeason, endSeason, signedDate } | null (unemployed)
     assistant: { ratings: {...RATINGS}, traits: [TRAIT ids] } (assistants)
     inheritedLoyalty: morale points carried over by a Groomed Successor
     history:   [ { date, text } ]   contract & job events
   and poolRefreshedAt: the date of the last onNewSeason (season rollover).

   Hiring pool: 8 head-coach and 6 assistant candidates generated with the
   league; every season rollover (onNewSeason) balances that offseason's former
   players who went into coaching with generated candidates of the
   under-represented gender (HDPersonnel.balance, at most POOL.balanceCap) and
   tops the pool back up to POOL.head / POOL.assistant from the Coaches setting,
   so candidates keep following the setting after the first season.
   Every coach also keeps head-coach attributes (scripts/coaches.js), so an
   assistant promoted to (interim) head coach works with every existing effect.

   Effects used today: morale (player relations for bench players, Locker
   Room Glue on losing streaks, discipline lowering trade-demand risk,
   Groomed Successor loyalty). Exposed for systems still to come:
   developmentBonus() (training), teachingModifier() (game sim),
   autoSimManager() (auto-sim), scoutingReport() (fog of war),
   recruitingBoost() (free agency).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(
    node ? require('./random.js') : root.HDRandom,
    node ? require('./season.js') : root.HDSeason,
    function () { return node ? require('./coaches.js') : root.HDCoaches; },
    function () { return node ? require('./player-identity.js') : root.HDPlayerIdentity; },
    function () { return node ? require('./portraits.js') : root.HDPortraits; },
    function () { return node ? require('./news.js') : root.HDNews; }
  );
  if (node) module.exports = api;
  else root.HDStaff = api;
})(typeof self !== 'undefined' ? self : this, function (R, Season, C, Identity, Portraits, News) {
  'use strict';

  var ASSISTANTS_PER_TEAM = 3;

  var RATINGS = Object.freeze([
    { key: 'development', group: 'oncourt', label: 'Player Development', desc: 'Caps how much a player can grow in offseason and weekly training.' },
    { key: 'offTeaching', group: 'oncourt', label: 'Offensive Teaching', desc: 'Small attribute boost on the court when the assistant’s scheme matches the head coach’s.' },
    { key: 'defTeaching', group: 'oncourt', label: 'Defensive Teaching', desc: 'Small attribute boost on the court when the assistant’s scheme matches the head coach’s.' },
    { key: 'gameManagement', group: 'oncourt', label: 'Game Management / Adjustments', desc: 'How well the assistant runs rotations, foul trouble and late time-outs in auto-simmed games.' },
    { key: 'scouting', group: 'personnel', label: 'Scouting Accuracy', desc: 'Margin of error on hidden ratings and draft prospects.' },
    { key: 'recruiting', group: 'personnel', label: 'Recruiting / Free Agent Influence', desc: 'Charisma: raises the team’s appeal to free agents and prospects.' },
    { key: 'playerRelations', group: 'locker', label: 'Player Relations', desc: 'Slows morale decay for players sitting on the bench or getting limited minutes.' },
    { key: 'discipline', group: 'locker', label: 'Discipline / Authority', desc: 'Lowers the odds of off-court incidents and public trade demands.' }
  ].map(Object.freeze));
  var RATING_KEYS = RATINGS.map(function (r) { return r.key; });
  var RATING_GROUPS = Object.freeze([
    { id: 'oncourt', label: 'On-Court Coaching & Training' },
    { id: 'personnel', label: 'Personnel & Talent Evaluation' },
    { id: 'locker', label: 'Soft Skills & Team Dynamics' }
  ]);
  var TRAITS = Object.freeze({
    shotDoctor: { label: 'Shot Doctor', effect: '+3 to Mid-Range and 3-Point development in training.' },
    bigManGuru: { label: 'Frontcourt Guru', effect: 'Centers and power forwards learn post defense and rebounding faster.' },
    lockerRoomGlue: { label: 'Locker Room Glue', effect: 'Completely negates morale penalties from losing streaks.' },
    groomedSuccessor: { label: 'Groomed Successor', effect: 'Inherits 50% of the outgoing head coach’s loyalty modifier if promoted from within.' }
  });

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function rate(v) { return Math.round(clamp(v, 1, 100)); }
  function round50k(v) { return Math.round(v / 50000) * 50000; }
  function teamName(save, id) { var t = (save.teams || []).filter(function (x) { return x.id === id; })[0]; return t ? t.fullName : null; }

  /* --- store ------------------------------------------------------------------ */

  function store(save) {
    var s = save.coaches;
    if (!s.assistantsByTeam) s.assistantsByTeam = {};
    return s;
  }
  function assistants(save, teamId) {
    var s = save.coaches;
    return s && s.assistantsByTeam ? (s.assistantsByTeam[teamId] || []).map(function (id) { return s.items[id]; }).filter(Boolean) : [];
  }
  function staff(save, teamId) { var h = C().forTeam(save, teamId); return (h ? [h] : []).concat(assistants(save, teamId)); }
  function available(save, kind) {
    return C().available(save).filter(function (c) { return !kind || (kind === 'assistant' ? c.role === 'assistant' : true); });
  }
  function assistantOverall(c) {
    var r = c.assistant.ratings;
    return Math.round(RATING_KEYS.reduce(function (s, k) { return s + r[k]; }, 0) / RATING_KEYS.length);
  }
  function overall(c) { return c.role === 'assistant' && c.assistant ? assistantOverall(c) : C().overall(c); }
  function roleLabel(c) {
    if (c.status !== 'employed') return 'Available Coach';
    if (c.interim) return 'Interim Head Coach';
    return c.role === 'assistant' ? 'Assistant Coach' : 'Head Coach';
  }

  /* --- contracts --------------------------------------------------------------- */

  function salaryFor(c) {
    return c.role === 'assistant'
      ? round50k(300000 + Math.max(0, assistantOverall(c) - 40) * 25000)
      : round50k(2500000 + Math.max(0, C().overall(c) - 45) * 250000);
  }
  function contractFor(save, c, years, r, signedDate, yearsAgo) {
    var S = save.calendar.seasonYear, k = yearsAgo || 0;
    return { salary: salaryFor(c), startSeason: S - k, endSeason: S - k + years - 1, signedDate: signedDate || null };
  }
  function yearsLeft(save, c) { return c.contract ? Math.max(0, c.contract.endSeason - save.calendar.seasonYear + 1) : 0; }
  function remainingOwed(save, c) { return c.contract ? c.contract.salary * yearsLeft(save, c) : 0; }
  function note(c, date, text) { (c.history = c.history || []).push({ date: date || null, text: text }); }

  /* --- generation ------------------------------------------------------------------ */

  function generateRatings(r, age) {
    var q = clamp(58 + r.normal() * 8 + (age - 45) * 0.12, 38, 85);
    var out = {};
    RATING_KEYS.forEach(function (k) { out[k] = rate(q + r.normal() * 10); });
    return out;
  }
  function generateTraits(r, ratings) {
    var t = [];
    if (r.chance(0.14)) t.push('shotDoctor');
    else if (r.chance(0.14)) t.push('bigManGuru');
    if (ratings.playerRelations >= 65 && r.chance(0.2)) t.push('lockerRoomGlue');
    var avg = RATING_KEYS.reduce(function (s, k) { return s + ratings[k]; }, 0) / RATING_KEYS.length;
    if (avg >= 60 && r.chance(0.18) && t.length < 2) t.push('groomedSuccessor');
    return t.slice(0, 2);
  }
  // Head-coach attributes an assistant would bring if promoted
  function headAttributesFrom(r, ra, traits) {
    function v(x) { return rate(x + r.normal() * 5); }
    return {
      offense: v(ra.offTeaching), defense: v(ra.defTeaching), pace: rate(50 + r.normal() * 14), adjustments: v(ra.gameManagement),
      clutch: v(ra.gameManagement - 4), rotation: rate(50 + r.normal() * 15), youth: v(ra.development),
      skills: v(ra.development + (traits.length ? 6 : 0)), talentEval: v(ra.scouting), ego: v(ra.playerRelations),
      discipline: v(ra.discipline), veteranBias: rate(50 + r.normal() * 13), frontOffice: rate(40 + r.normal() * 12)
    };
  }

  // personnel generation (scripts/personnel.js): the Coaches setting decides who is generated
  function Pers() { return typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js'); }  // eslint-disable-line no-undef
  function coachShare(save) { return Pers().share(save.league && save.league.rules, 'coaches'); }

  // gender: given for a group generated at once (HDPersonnel.assign), else drawn from the Coaches setting
  function newAssistant(save, seed, used, gender) {
    var r = R.rng('assistant:' + R.seedOf(save) + ':' + seed);
    var age = Math.min(r.int(30, 65), save.calendar.seasonYear - 2);
    gender = gender || Pers().genderFor(r, coachShare(save));
    var idn = Identity().generateIdentity({ id: 'asst-' + seed, age: age, gender: gender }, R.seedOf(save) + ':assistant', { usShare: 0.85, used: used });
    var ratings = generateRatings(r, age);
    var traits = generateTraits(r, ratings);
    var m = r.int(1, 12), y = save.calendar.seasonYear - age - (m >= 10 ? 1 : 0);
    return {
      id: 'asst-' + seed,
      firstName: idn.firstName, lastName: idn.lastName, suffix: idn.suffix, nameOrder: idn.nameOrder, nameOrigin: idn.nameOrigin,
      gender: gender, birthDate: Season.isoDate(y, m, r.int(1, 28)),
      nationality: idn.nationality, birthCity: idn.birthCity, birthRegion: idn.birthRegion, birthCountry: idn.birthCountry,
      college: idn.college, relatives: [],
      portrait: Portraits().generate('assistant:' + R.seedOf(save) + ':' + seed, { older: age >= 45, female: gender === 'F' }),
      teamId: null, status: 'available', role: 'assistant', interim: false,
      attributes: headAttributesFrom(r, ratings, traits),
      specialty: traits.indexOf('shotDoctor') !== -1 ? 'shooting' : traits.indexOf('bigManGuru') !== -1 ? 'post' : r.pick(['playmaking', 'defense', 'athleticism', 'shooting', 'post']),
      assistant: { ratings: ratings, traits: traits },
      career: [], asPlayer: null, asExecutive: [], history: [], contract: null,
      source: 'generated'
    };
  }

  /**
   * Staff for every team (3 assistants), contracts for employed coaches,
   * and a pool of available coaches to hire. Fills missing pieces only.
   */
  function ensure(save) {
    C().ensure(save);
    var s = store(save);
    var used = {};
    (save.players || []).forEach(function (p) { used[Identity().fold(Identity().fullName(p))] = true; });
    Object.keys(s.items).forEach(function (id) { used[Identity().fold(Identity().fullName(s.items[id]))] = true; });
    // The league's first assistants: exactly round(n × share) women across every staff (HDPersonnel.assign);
    // later openings draw from the Coaches setting
    var abt = s.assistantsByTeam || {};
    var noStaff = !Object.keys(abt).some(function (k) { return (abt[k] || []).length; });
    var firstStaff = noStaff ? Pers().assign((save.teams || []).length * ASSISTANTS_PER_TEAM, coachShare(save), R.rng('asst-genders:' + R.seedOf(save))) : null, fi = 0;
    // Head coaches: role + contract (signed before the league began)
    (save.teams || []).forEach(function (t) {
      var h = C().forTeam(save, t.id);
      if (!h) return;
      if (!h.role) h.role = 'head';
      if (h.interim === undefined) h.interim = false;
      if (!h.history) h.history = [];
      if (h.contract === undefined) {
        var r = R.rng('coach-contract:' + R.seedOf(save) + ':' + h.id);
        var L = r.int(2, 5);
        h.contract = contractFor(save, h, L, r, null, r.int(0, L - 1));
      }
      var list = s.assistantsByTeam[t.id] = s.assistantsByTeam[t.id] || [];
      for (var i = list.length; i < ASSISTANTS_PER_TEAM; i++) {
        var a = newAssistant(save, t.id + '-' + (i + 1), used, firstStaff ? firstStaff[fi++] : undefined);
        var ra = R.rng('asst-contract:' + R.seedOf(save) + ':' + a.id);
        a.status = 'employed'; a.teamId = t.id;
        var La = ra.int(1, 3);
        a.contract = contractFor(save, a, La, ra, null, ra.int(0, La - 1));
        a.career.push({ teamId: t.id, teamName: t.fullName, role: 'Assistant Coach', from: null, to: null });
        s.items[a.id] = a;
        list.push(a.id);
      }
    });
    // Everyone else: role defaults; available coaches hold no contract
    Object.keys(s.items).forEach(function (id) {
      var c = s.items[id];
      if (!c.role) c.role = 'head';
      if (c.interim === undefined) c.interim = false;
      if (!c.history) c.history = [];
      if (c.contract === undefined) c.contract = null;
    });
    // A hiring pool: head coach candidates and assistants between jobs
    if (!s.poolGenerated) {
      var share = coachShare(save), hg = Pers().assign(8, share, R.rng('coach-pool-genders:' + R.seedOf(save))), ag = Pers().assign(6, share, R.rng('asst-pool-genders:' + R.seedOf(save)));
      for (var j = 1; j <= 8; j++) {
        var hc = C().newCoachRecord(save, 'pool-' + j, { used: used, gender: hg[j - 1] });
        hc.role = 'head'; hc.interim = false; hc.history = []; hc.contract = null;
        s.items[hc.id] = hc;
      }
      for (var k = 1; k <= 6; k++) { var pa = newAssistant(save, 'pool-' + k, used, ag[k - 1]); s.items[pa.id] = pa; }
      s.poolGenerated = true;
    }
    return save;
  }

  /*
   * Season rollover: new coaching candidates, so the hiring pool keeps following the Coaches setting
   * (scripts/personnel.js) every season, not only at league creation. Former players who went into
   * coaching this offseason are an inflow nobody generated; HDPersonnel.balance adds the fewest
   * generated candidates of the under-represented gender that bring that inflow to the setting (at
   * most POOL.balanceCap a season). The pool is also topped up to POOL.head head-coach and
   * POOL.assistant assistant candidates, each drawn from the setting. Nobody already in the league
   * changes; hires and firings stay the teams' decisions. -> [new coach ids]
   */
  var POOL = { head: 8, assistant: 6, balanceCap: 6 };
  function onNewSeason(save, Y) {
    var s = save.coaches;
    if (!s || !s.items) return [];
    var P = Pers(), share = coachShare(save), now = save.calendar.currentDate;
    var since = s.poolRefreshedAt || Season.addDays(now, -365);
    var items = Object.keys(s.items).map(function (id) { return s.items[id]; });
    var used = {};
    (save.players || []).concat(items).forEach(function (x) { used[Identity().fold(Identity().fullName(x))] = true; });
    var entered = items.filter(function (c) {
      return c.source === 'former-player' && c.asPlayer && c.asPlayer.retiredDate && Season.compareDates(c.asPlayer.retiredDate, since) > 0;
    });
    var r = R.rng('coach-pool:' + R.seedOf(save) + ':' + Y);
    var bal = P.balance(entered.filter(function (c) { return c.gender === 'F'; }).length, entered.filter(function (c) { return c.gender === 'M'; }).length, share, r, POOL.balanceCap);
    var avail = items.filter(function (c) { return c.status === 'available'; });
    var heads = avail.filter(function (c) { return (c.role || 'head') === 'head'; }).length, assts = avail.filter(function (c) { return c.role === 'assistant'; }).length;
    var hg = [], ag = [], i;
    for (i = 0; i < bal.F; i++) hg.push('F');
    for (i = 0; i < bal.M; i++) hg.push('M');
    while (heads + hg.length < POOL.head) hg.push(P.genderFor(r, share));
    while (assts + ag.length < POOL.assistant) ag.push(P.genderFor(r, share));
    var made = [];
    hg.forEach(function (g, n) {
      var c = C().newCoachRecord(save, 'pool-' + Y + '-' + (n + 1), { used: used, gender: g });
      c.role = 'head'; c.interim = false; c.history = []; c.contract = null;
      s.items[c.id] = c; made.push(c.id);
    });
    ag.forEach(function (g, n) { var a = newAssistant(save, 'pool-' + Y + '-' + (n + 1), used, g); s.items[a.id] = a; made.push(a.id); });
    s.poolRefreshedAt = now;
    return made;
  }

  /* --- personnel moves ------------------------------------------------------------- */

  function closeStint(c, date) { var st = c.career[c.career.length - 1]; if (st && st.to == null) st.to = date; }

  // Best assistant to step in: a Groomed Successor first, then game management
  function interimCandidate(save, teamId) {
    var list = assistants(save, teamId);
    return list.slice().sort(function (a, b) {
      var ga = a.assistant.traits.indexOf('groomedSuccessor') !== -1 ? 1 : 0, gb = b.assistant.traits.indexOf('groomedSuccessor') !== -1 ? 1 : 0;
      return gb - ga || (b.assistant.ratings.gameManagement + assistantOverall(b)) - (a.assistant.ratings.gameManagement + assistantOverall(a));
    })[0] || null;
  }

  // The outgoing head coach's loyalty modifier = his star-management morale effect (−5..+5)
  function loyaltyModifier(c) { return c ? Math.round((c.attributes.ego - 50) / 10 * 10) / 10 : 0; }

  /**
   * Terminate a coach's contract (completed GM decision). The remaining
   * salary is paid out. Firing the head coach makes the best assistant the
   * interim head coach while the team looks for a replacement.
   * -> { done, interim, owed, reason? }
   */
  function terminate(save, coachId, date) {
    var s = store(save);
    var c = s.items[coachId];
    if (!c || c.status !== 'employed') return { done: false, reason: 'not-employed' };
    date = date || save.calendar.currentDate;
    var teamId = c.teamId;
    var isHead = s.byTeam[teamId] === c.id;
    var interim = null;
    if (isHead) {
      interim = interimCandidate(save, teamId);
      if (!interim) return { done: false, reason: 'no-assistant' };
    }
    var owed = remainingOwed(save, c);
    note(c, date, 'Contract terminated by the ' + teamName(save, teamId) + (owed ? '; owed ' + money(owed) + '.' : '.'));
    closeStint(c, date);
    c.status = 'available'; c.teamId = null; c.contract = null; c.interim = false;
    if (c.role === 'assistant') s.assistantsByTeam[teamId] = (s.assistantsByTeam[teamId] || []).filter(function (id) { return id !== c.id; });
    if (isHead) {
      s.assistantsByTeam[teamId] = s.assistantsByTeam[teamId].filter(function (id) { return id !== interim.id; });
      interim.interim = true;
      s.byTeam[teamId] = interim.id;
      if (interim.assistant.traits.indexOf('groomedSuccessor') !== -1) interim.inheritedLoyalty = Math.round(loyaltyModifier(c) * 0.5 * 10) / 10;
      interim.career.push({ teamId: teamId, teamName: teamName(save, teamId), role: 'Interim Head Coach', from: date, to: null });
      note(interim, date, 'Named interim head coach of the ' + teamName(save, teamId) + '.');
      if (News() && save.news) News().record(save, { type: 'coaching', key: 'fired:' + c.id + ':' + date, date: date, data: { teamId: teamId, hired: false, name: C().fullName(c) } });
    }
    return { done: true, interim: interim, owed: owed };
  }

  /**
   * A coach passed away (scripts/deaths.js): the job ends on that date (no payout, not a firing).
   * A head coach's best assistant becomes interim head coach, as when a coach is fired.
   * -> { done, interim }
   */
  function vacate(save, coachId, date) {
    var s = store(save), c = s.items[coachId];
    if (!c || c.status === 'deceased') return { done: false };
    date = date || save.calendar.currentDate;
    var teamId = c.teamId, employed = c.status === 'employed', isHead = employed && s.byTeam[teamId] === c.id, interim = null;
    closeStint(c, date);
    c.status = 'deceased'; c.teamId = null; c.contract = null; c.interim = false; c.deceased = { date: date };
    if (employed && !isHead) s.assistantsByTeam[teamId] = (s.assistantsByTeam[teamId] || []).filter(function (id) { return id !== c.id; });
    if (isHead) {
      interim = interimCandidate(save, teamId);
      if (interim) {
        s.assistantsByTeam[teamId] = s.assistantsByTeam[teamId].filter(function (id) { return id !== interim.id; });
        interim.interim = true;
        s.byTeam[teamId] = interim.id;
        interim.career.push({ teamId: teamId, teamName: teamName(save, teamId), role: 'Interim Head Coach', from: date, to: null });
        note(interim, date, 'Named interim head coach of the ' + teamName(save, teamId) + '.');
      } else {
        // no assistant on staff: the best available head coach takes over
        delete s.byTeam[teamId];
        var pool = available(save).filter(function (x) { return x.role !== 'assistant'; }).sort(function (a, b) { return C().overall(b) - C().overall(a) || (a.id < b.id ? -1 : 1); });
        if (pool[0]) hireHead(save, teamId, pool[0].id, date, 3);
      }
    }
    return { done: true, interim: interim };
  }

  /** Extend a contract by `years` (1–5) with a raise. -> boolean */
  function extend(save, coachId, years, date) {
    var c = save.coaches && save.coaches.items[coachId];
    if (!c || c.status !== 'employed' || !c.contract || !(years >= 1 && years <= 5)) return false;
    date = date || save.calendar.currentDate;
    c.contract.endSeason += years;
    c.contract.salary = round50k(Math.max(c.contract.salary, salaryFor(c)) * (1 + 0.04 * years));
    c.contract.signedDate = date;
    note(c, date, 'Signed a ' + years + '-year extension through ' + Season.label(c.contract.endSeason) + ' at ' + money(c.contract.salary) + ' a year.');
    return true;
  }

  /**
   * Hire a head coach: an available coach, or one of the team's own staff
   * (making the interim permanent, or promoting an assistant).
   * -> { done, reason? }
   */
  function hireHead(save, teamId, coachId, date, years) {
    var s = store(save);
    var c = s.items[coachId];
    if (!c || !teamName(save, teamId)) return { done: false, reason: 'invalid' };
    var ownStaff = c.status === 'employed' && c.teamId === teamId;
    if (c.status !== 'available' && !ownStaff) return { done: false, reason: 'unavailable' };
    date = date || save.calendar.currentDate;
    years = years || 3;
    var current = s.items[s.byTeam[teamId]];
    if (current && current.id !== c.id) {
      if (current.interim) {
        // The interim goes back to his assistant job
        current.interim = false; closeStint(current, date);
        current.career.push({ teamId: teamId, teamName: teamName(save, teamId), role: 'Assistant Coach', from: date, to: null });
        s.assistantsByTeam[teamId] = (s.assistantsByTeam[teamId] || []).concat([current.id]);
        note(current, date, 'Returned to the assistant staff.');
      } else return { done: false, reason: 'has-head-coach' };
    }
    if (ownStaff && c.role === 'assistant' && !c.interim) {
      var prevHead = current && !current.interim ? current : null;
      s.assistantsByTeam[teamId] = (s.assistantsByTeam[teamId] || []).filter(function (id) { return id !== c.id; });
      if (c.assistant.traits.indexOf('groomedSuccessor') !== -1 && prevHead) c.inheritedLoyalty = Math.round(loyaltyModifier(prevHead) * 0.5 * 10) / 10;
    }
    closeStint(c, date);
    var wasInterim = c.interim;
    c.status = 'employed'; c.teamId = teamId; c.interim = false;
    c.contract = { salary: round50k(Math.max(2500000, C().overall(c) * 90000)), startSeason: save.calendar.seasonYear, endSeason: save.calendar.seasonYear + years - 1, signedDate: date };
    c.career.push({ teamId: teamId, teamName: teamName(save, teamId), role: 'Head Coach', from: date, to: null });
    s.byTeam[teamId] = c.id;
    note(c, date, (wasInterim ? 'Interim tag removed: named head coach of the ' : 'Hired as head coach of the ') + teamName(save, teamId) + ' (' + years + ' years, ' + money(c.contract.salary) + ' a year).');
    if (News() && save.news) News().record(save, { type: 'coaching', key: 'hired:' + c.id + ':' + date, date: date, data: { teamId: teamId, hired: true, name: C().fullName(c) } });
    return { done: true };
  }

  /** Hire an available coach as an assistant. */
  function hireAssistant(save, teamId, coachId, date, years) {
    var s = store(save);
    var c = s.items[coachId];
    if (!c || c.status !== 'available' || c.role !== 'assistant' || !teamName(save, teamId)) return false;
    date = date || save.calendar.currentDate;
    c.status = 'employed'; c.teamId = teamId;
    c.contract = { salary: salaryFor(c), startSeason: save.calendar.seasonYear, endSeason: save.calendar.seasonYear + (years || 2) - 1, signedDate: date };
    c.career.push({ teamId: teamId, teamName: teamName(save, teamId), role: 'Assistant Coach', from: date, to: null });
    s.assistantsByTeam[teamId] = (s.assistantsByTeam[teamId] || []).concat([c.id]);
    note(c, date, 'Hired as an assistant coach by the ' + teamName(save, teamId) + '.');
    return true;
  }

  /* --- effects -------------------------------------------------------------------- */

  function best(save, teamId, key) {
    return assistants(save, teamId).reduce(function (m, a) { return Math.max(m, a.assistant.ratings[key]); }, 0) || null;
  }
  function hasTrait(save, teamId, trait) { return assistants(save, teamId).some(function (a) { return a.assistant.traits.indexOf(trait) !== -1; }); }

  /**
   * Morale effects of the assistant staff (used by scripts/morale.js):
   *  benchBuffer   share of a bench / limited-minutes player's role penalty absorbed (0..0.5)
   *  streakImmune  Locker Room Glue: losing streaks cost no morale
   *  tradeDemand   multiplier on public trade-demand risk (discipline)
   *  incidents     multiplier on off-court incident odds (discipline)
   */
  function moraleEffects(save, teamId) {
    var pr = best(save, teamId, 'playerRelations') || 40, d = best(save, teamId, 'discipline') || 50;
    return {
      benchBuffer: clamp((pr - 40) / 120, 0, 0.5),
      streakImmune: hasTrait(save, teamId, 'lockerRoomGlue'),
      tradeDemand: Math.round(clamp(1 - (d - 50) / 200, 0.75, 1.25) * 100) / 100,
      incidents: Math.round(clamp(1 - (d - 50) / 150, 0.67, 1.33) * 100) / 100
    };
  }

  /** Training growth for a player: cap multiplier and per-attribute bonuses. */
  function developmentBonus(save, teamId, player) {
    var dev = best(save, teamId, 'development') || 50;
    var bonus = {};
    if (hasTrait(save, teamId, 'shotDoctor')) { bonus.midRange = 3; bonus.threePoint = 3; }
    if (hasTrait(save, teamId, 'bigManGuru') && (player.position === 'C' || player.position === 'PF')) {
      ['interiorDefense', 'blocks', 'offensiveRebounding', 'defensiveRebounding'].forEach(function (k) { bonus[k] = (bonus[k] || 0) + 2; });
    }
    return { growthCap: Math.round((0.8 + dev / 250) * 100) / 100, attributes: bonus };   // cap x0.8..1.2
  }

  /** On-court teaching: +0..2 to offense / defense attributes when schemes match the head coach. */
  function teachingModifier(save, teamId) {
    var h = C().forTeam(save, teamId);
    var lean = h ? h.attributes.offense - h.attributes.defense : 0;
    var off = 0, def = 0;
    assistants(save, teamId).forEach(function (a) {
      var r = a.assistant.ratings;
      if (lean >= 0 && r.offTeaching >= r.defTeaching) off = Math.max(off, Math.round((r.offTeaching - 50) / 25));
      if (lean <= 0 && r.defTeaching >= r.offTeaching) def = Math.max(def, Math.round((r.defTeaching - 50) / 25));
    });
    return { offense: clamp(off, 0, 2), defense: clamp(def, 0, 2) };
  }

  /** Who runs auto-simulated games, and how well (rotations, fouls, late time-outs). */
  function autoSimManager(save, teamId) {
    var list = assistants(save, teamId).slice().sort(function (a, b) { return b.assistant.ratings.gameManagement - a.assistant.ratings.gameManagement; });
    return list[0] ? { coachId: list[0].id, rating: list[0].assistant.ratings.gameManagement } : null;
  }

  var GRADES = ['F', 'D', 'C', 'B', 'A'];
  /**
   * Scouting fog: the head coach's talent evaluation and the best assistant
   * scout set the error. reportGrade(true potential) can be off by up to
   * `gradeError` letters (a low rating may call a C an A).
   */
  function scoutingReport(save, teamId) {
    var h = C().forTeam(save, teamId);
    var acc = Math.max(h ? h.attributes.talentEval : 40, best(save, teamId, 'scouting') || 40);
    var err = Math.max(1, Math.round(14 - acc / 8));
    return { accuracy: acc, ratingError: err, gradeError: acc >= 80 ? 0 : acc >= 60 ? 1 : 2,
      reportGrade: function (potential, rng) {
        var g = clamp(Math.floor((potential - 40) / 12), 0, 4);
        var shift = acc >= 80 ? 0 : Math.round(((rng ? rng() : Math.random()) * 2 - 1) * (acc >= 60 ? 1 : 2));
        return GRADES[clamp(g + shift, 0, 4)];
      } };
  }

  /** Free agency / prospect appeal: +0..10% team attraction. */
  function recruitingBoost(save, teamId) { var r = best(save, teamId, 'recruiting') || 40; return Math.round(clamp((r - 40) / 6, 0, 10)); }

  /* --- formatting & validation -------------------------------------------------------- */

  function money(v) { return '$' + (v >= 1e6 ? (Math.round(v / 1e5) / 10).toFixed(1) + 'M' : Math.round(v / 1e3) + 'K'); }

  function isValid(save) {
    var s = save.coaches;
    if (!s || s.assistantsByTeam === undefined) return true;
    var seen = {};
    return Object.keys(s.assistantsByTeam).every(function (t) {
      return Array.isArray(s.assistantsByTeam[t]) && s.assistantsByTeam[t].every(function (id) {
        var c = s.items[id];
        if (!c || seen[id] || c.teamId !== t || c.status !== 'employed' || c.role !== 'assistant' || s.byTeam[t] === id) return false;
        seen[id] = true;
        return c.assistant && RATING_KEYS.every(function (k) { return Number.isInteger(c.assistant.ratings[k]) && c.assistant.ratings[k] >= 1 && c.assistant.ratings[k] <= 100; }) &&
          Array.isArray(c.assistant.traits) && c.assistant.traits.every(function (x) { return TRAITS[x]; });
      });
    }) && Object.keys(s.items).every(function (id) {
      var c = s.items[id];
      var k = c.contract;
      return (c.status === 'employed') === !!k && (!k || (Number.isInteger(k.salary) && k.salary > 0 && Number.isInteger(k.startSeason) && Number.isInteger(k.endSeason) && k.endSeason >= k.startSeason));
    });
  }

  return {
    ASSISTANTS_PER_TEAM: ASSISTANTS_PER_TEAM, RATINGS: RATINGS, RATING_KEYS: RATING_KEYS, RATING_GROUPS: RATING_GROUPS, TRAITS: TRAITS,
    POOL: POOL, ensure: ensure, onNewSeason: onNewSeason, assistants: assistants, staff: staff, available: available, overall: overall, assistantOverall: assistantOverall,
    roleLabel: roleLabel, yearsLeft: yearsLeft, remainingOwed: remainingOwed, interimCandidate: interimCandidate, loyaltyModifier: loyaltyModifier,
    terminate: terminate, vacate: vacate, extend: extend, hireHead: hireHead, hireAssistant: hireAssistant,
    moraleEffects: moraleEffects, developmentBonus: developmentBonus, teachingModifier: teachingModifier, autoSimManager: autoSimManager,
    scoutingReport: scoutingReport, recruitingBoost: recruitingBoost, money: money, isValid: isValid
  };
});
