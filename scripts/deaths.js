/* ==========================================================================
   HOOPS DYNASTY — tragic death events and memorials (model: no DOM)
   Settings › League Events (scripts/life-rules.js: deathEvents, deathRate,
   deathPlayers, deathRetired, deathCoaches, deathOwners). Off by default.

   WHO (eligible on a date, every person fictional — generated, or the fictional
   catalogs in data/; no real individual exists in the game):
     players   rosters and free agents aged CONFIG.ageMin+ (never prospects)
     retired   save.retiredPlayers aged ageMin..CONFIG.retiredAgeMax: a rare
               tragic event, not age-related mortality (which isn't modeled)
     coaches   employed head and assistant coaches up to retiredAgeMax (a coach
               who is also a retired player is rolled once: as the retired
               player when retired players are eligible, else as the coach)
     owners    each team's owner
   HOW OFTEN: the annual rate is per eligible person per year, rolled as its
   daily share 1 − (1 − p)^(1/365.25) (HDLifeRules.daily) once per calendar date
   (process from HDGameSim.advanceDay, after the date advances, before games):
   one stream per date ('deaths:<seed>:<date>'), one draw per eligible person in a
   fixed order (kind, then id). save.deaths.last stops a date from being rolled
   twice; loading a save never rolls anything.

   PROCESSING (die):
     player   status Deceased: archived in save.retiredPlayers (retiredDate = the
              date, retirement.deceased = true, deceased = { date, age }) — never
              deleted, careerStats and records untouched, family links kept, Hall
              of Fame eligibility as for any retired player (HDHallOfFame). Off the
              roster / pool (lineup refilled, morale events dropped, captain
              replaced, off the trade block and untouchables), so no trade,
              signing or game is possible. The contract ends (HDContracts.endForDeath:
              status 'terminated', a 'passed-away' transaction; salary earned through
              that date was paid, nothing further is owed or counted on the cap).
              No 'retired' transaction and no retirement report row. An active
              pregnancy event ends (HDMaternity: cancelled).
     retired  deceased = { date, age } on the archived record.
     coach    HDStaff.vacate: status 'deceased'; a head coach's best assistant
              becomes interim head coach (the existing interim process). CPU teams
              name a permanent head coach at the season's end (CONFIG.coachHire
              days later in the offseason): the best available head coach when
              clearly better, else the interim; an open assistant spot is refilled
              then. The user's team decides (Roster › coaching staff).
     owner    HDDynasty.successorOwner: a new principal owner keeps the franchise's
              personality, traits, objectives and the GM's standing; the late
              owner's record is kept on the event.

   STORE save.deaths = { version, events: [Event], last, seen }
     Event = { id, kind, personId, name, gender, teamId, date, age, role,
               significant, tributes: [{ teamId, seasons, silence }], followUp,
               owner (the late owner's record, owners only), successorId }
     silence: null (waiting for the team's next home game) | 'YYYY-MM-DD' (held) |
              'none' (no home game within CONFIG.silenceDays)

   MEMORIALS (§14; never automatic honors: Hall of Fame and jersey decisions use
   the careers on record):
     announcement  'death:<id>' (category 'memorial') for everyone
     tribute       'death-tribute:<id>:<team>': the person's current team, and for
                   players every franchise they played CONFIG.tributeSeasons+
                   recorded seasons for (or won a title with)
     silence       'death-silence:<id>:<team>': the morning of that team's next home
                   game (regular season or playoffs)
   significant (the memorial notification, pendingNotice / markSeen; one at a
   time, never repeated): an active rostered player, a retired or free-agent
   player with major honors or a Hall of Fame plaque, anyone tied to the user's
   team, any head coach, any owner.

   Wording: respectful, no circumstances, no cause, nothing graphic.

   API: CONFIG, KINDS, ensure, isValid, events, eventOf, isDeceased, deceasedInfo,
        eligible, eligibleCounts, expectedPerYear, process, die, pendingNotice,
        markSeen, deceasedLabel
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      R: require('./random.js'), Season: require('./season.js'), Rules: require('./life-rules.js'), Identity: require('./player-identity.js'),
      Personnel: require('./personnel.js'),
      Contracts: function () { return require('./contracts.js'); }, Staff: function () { return require('./coaching-staff.js'); },
      Coaches: function () { return require('./coaches.js'); }, Dynasty: function () { return require('./dynasty.js'); },
      Roster: function () { return require('./roster.js'); }, Morale: function () { return require('./morale.js'); },
      RP: function () { return require('./retired-players.js'); }, HOF: function () { return require('./hall-of-fame.js'); },
      NE: function () { return require('./news-events.js'); }
    } : {
      R: root.HDRandom, Season: root.HDSeason, Rules: root.HDLifeRules, Identity: root.HDPlayerIdentity, Personnel: root.HDPersonnel,
      Contracts: function () { return root.HDContracts; }, Staff: function () { return root.HDStaff; }, Coaches: function () { return root.HDCoaches; },
      Dynasty: function () { return root.HDDynasty; }, Roster: function () { return root.HDRoster; }, Morale: function () { return root.HDMorale; },
      RP: function () { return root.HDRetiredPlayers; }, HOF: function () { return root.HDHallOfFame; }, NE: function () { return root.HDNewsEvents; }
    };
  });
  if (node) module.exports = api;
  else root.HDDeaths = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var CONFIG = {
    ageMin: 18,
    retiredAgeMax: 75,
    tributeSeasons: 3,          // recorded seasons with a franchise for its tribute
    silenceDays: 400,           // a tribute's moment of silence waits this long for a home game
    coachHire: 14,              // CPU teams: days into the offseason (or after an offseason death)
    majorHonors: ['MVP', 'FMVP', 'DPOY', 'ALL1', 'ALL2', 'ALL3', 'AS']
  };
  var KINDS = Object.freeze({ player: 'Active player', retired: 'Retired player', coach: 'Coach', owner: 'Owner' });
  var ORDER = ['player', 'retired', 'coach', 'owner'];

  function D() { return deps(); }
  function cmp(a, b) { return D().Season.compareDates(a, b); }
  function add(d, n) { return D().Season.addDays(d, n); }
  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function ageOn(birth, date) { return birth ? D().Season.ageOn(birth, date) : null; }
  function rules(save) { return D().Rules.normalize(save.league && save.league.rules); }

  /* --- store ---------------------------------------------------------------- */

  function ensure(save) {
    if (!save.deaths || typeof save.deaths !== 'object') save.deaths = { version: VERSION, events: [], last: null, seen: {} };
    var s = save.deaths;
    if (!Array.isArray(s.events)) s.events = [];
    if (s.last === undefined) s.last = null;
    if (!s.seen || typeof s.seen !== 'object') s.seen = {};
    s.version = VERSION;
    return s;
  }
  function events(save) { return save && save.deaths && Array.isArray(save.deaths.events) ? save.deaths.events : []; }
  function isValid(s) {
    if (s == null) return true;
    var S = D().Season;
    if (typeof s !== 'object' || !Array.isArray(s.events) || !(s.last === null || S.isValidDate(s.last))) return false;
    var ids = {};
    return s.events.every(function (e) {
      if (!e || typeof e.id !== 'string' || ids[e.id] || !KINDS[e.kind] || typeof e.personId !== 'string' || !S.isValidDate(e.date) || !Array.isArray(e.tributes)) return false;
      ids[e.id] = true;
      return true;
    });
  }
  function eventOf(save, kind, personId) {
    var ev = events(save);
    for (var i = ev.length - 1; i >= 0; i--) if (ev[i].personId === personId && (!kind || ev[i].kind === kind || (kind === 'player' && ev[i].kind === 'retired'))) return ev[i];
    return null;
  }
  /** A player (record or id) who has passed away. */
  function isDeceased(save, pOrId) {
    var p = typeof pOrId === 'string' ? (save.retiredPlayers || []).filter(function (x) { return x.id === pOrId; })[0] : pOrId;
    return !!(p && p.deceased);
  }
  function deceasedInfo(p) { return p && p.deceased ? p.deceased : null; }
  /** "Deceased · March 4, 2041 (age 33)" */
  function deceasedLabel(p) {
    var x = deceasedInfo(p);
    if (!x) return null;
    return 'Deceased · ' + D().Season.formatDate(x.date, 'long') + (x.age != null ? ' (age ' + x.age + ')' : '');
  }

  /* --- eligibility ---------------------------------------------------------- */

  function eligible(save, date) {
    var r = rules(save), out = [];
    if (r.deathEvents !== 'on') return out;
    var retiredOn = r.deathRetired === 'on';
    function okAge(a, max) { return a != null && a >= CONFIG.ageMin && (max == null || a <= max); }
    if (r.deathPlayers === 'on') {
      (save.players || []).concat(save.freeAgents || []).forEach(function (p) {
        if (!p.deceased && !p.prospect && okAge(ageOn(p.birthDate, date))) out.push({ kind: 'player', id: p.id, ref: p });
      });
    }
    if (retiredOn) {
      (save.retiredPlayers || []).forEach(function (p) {
        if (!p.deceased && okAge(ageOn(p.birthDate, date), CONFIG.retiredAgeMax)) out.push({ kind: 'retired', id: p.id, ref: p });
      });
    }
    if (r.deathCoaches === 'on' && save.coaches && save.coaches.items) {
      var items = save.coaches.items;
      Object.keys(items).forEach(function (id) {
        var c = items[id];
        if (!c || c.status !== 'employed' || !okAge(ageOn(c.birthDate, date), CONFIG.retiredAgeMax)) return;
        var pid = c.asPlayer && c.asPlayer.playerId;
        if (pid && retiredOn && (save.retiredPlayers || []).some(function (p) { return p.id === pid; })) return;   // rolled as the retired player
        out.push({ kind: 'coach', id: id, ref: c });
      });
    }
    if (r.deathOwners === 'on') (save.owners || []).forEach(function (o) { if (o && o.id && o.teamId) out.push({ kind: 'owner', id: o.id, ref: o }); });
    out.sort(function (a, b) { return ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    return out;
  }
  /** -> { player, retired, coach, owner, total } eligible today (as if the feature were on: for the settings estimate). */
  function eligibleCounts(save, date, rulesOverride) {
    var tmp = { league: { rules: Object.assign({}, save.league && save.league.rules, rulesOverride || {}, { deathEvents: 'on' }) },
      players: save.players, freeAgents: save.freeAgents, retiredPlayers: save.retiredPlayers, coaches: save.coaches, owners: save.owners };
    var out = { player: 0, retired: 0, coach: 0, owner: 0, total: 0 };
    eligible(tmp, date || (save.calendar && save.calendar.currentDate)).forEach(function (x) { out[x.kind]++; out.total++; });
    return out;
  }
  /** Long-run events a year at the given annual rate (%) among `n` eligible people. */
  function expectedPerYear(ratePct, n) { return Math.max(0, ratePct) / 100 * n; }

  /* --- careers ---------------------------------------------------------------- */

  // recorded regular-season seasons per franchise (games played), and titles
  function franchiseSeasons(save, pid) {
    var lines = (save.careerStats && save.careerStats.players && save.careerStats.players[pid]) || [], by = {};
    lines.forEach(function (l) {
      if (l.competition !== 'regular' || !(l.g > 0) || !l.teamId) return;
      var b = by[l.teamId] || (by[l.teamId] = { teamId: l.teamId, years: {} });
      b.years[l.seasonYear] = true;
    });
    return Object.keys(by).map(function (t) {
      var ys = Object.keys(by[t].years).map(Number).sort(function (a, b) { return a - b; });
      return { teamId: t, seasons: ys.length, from: ys[0], to: ys[ys.length - 1] };
    }).sort(function (a, b) { return b.seasons - a.seasons || (a.teamId < b.teamId ? -1 : 1); });
  }
  function honorsOf(save, pid) { var RP = D().RP(); return RP && RP.honors ? RP.honors(save, pid) : {}; }
  function hofMember(save, pid) { var H = D().HOF(); return !!(H && H.isMember && save.hallOfFame && H.isMember(save, pid)); }
  function titleTeams(save, pid) {
    // championships with the champion's team that season (HDRetiredPlayers honors carry the years only)
    var h = honorsOf(save, pid), out = {};
    (h.CHAMP || []).forEach(function (Y) {
      var lines = (save.careerStats && save.careerStats.players && save.careerStats.players[pid]) || [];
      lines.forEach(function (l) { if (l.seasonYear === Y && l.competition === 'playoffs' && l.teamId) out[l.teamId] = true; });
    });
    return out;
  }
  function descriptor(save, p) {
    var h = honorsOf(save, p.id);
    if (hofMember(save, p.id)) return 'Hall of Famer';
    if (h.MVP && h.MVP.length) return 'former MVP';
    if (h.AS && h.AS.length) return 'former All-Star';
    return null;
  }
  function major(save, pid) { var h = honorsOf(save, pid); return hofMember(save, pid) || CONFIG.majorHonors.some(function (k) { return h[k] && h[k].length; }); }

  /* --- processing ---------------------------------------------------------- */

  function role(p) { var x = p && p.position; return x === 'PG' || x === 'SG' ? 'guard' : x === 'SF' || x === 'PF' ? 'forward' : x === 'C' ? 'center' : 'player'; }
  function full(p) { return D().Identity.fullName(p); }

  function archivePlayer(save, p, date, age) {
    var d = D(), onRoster = (save.players || []).indexOf(p) !== -1, teamId = p.teamId || (p.fa && p.fa.fromTeamId) || null, t = teamOf(save, teamId);
    var C = d.Contracts();
    if (save.contracts && C && C.endForDeath) C.endForDeath(save, p.id, date);
    if (onRoster) save.players = save.players.filter(function (q) { return q.id !== p.id; });
    else save.freeAgents = (save.freeAgents || []).filter(function (q) { return q.id !== p.id; });
    if (save.morale && Array.isArray(save.morale.events)) save.morale.events = save.morale.events.filter(function (e) { return e.playerId !== p.id; });
    var arch = JSON.parse(JSON.stringify(p));
    delete arch.retiring;
    arch.retiredDate = date;
    arch.retired = true;
    arch.deceased = { date: date, age: age };
    var seasons = franchiseSeasons(save, p.id).reduce(function (s, x) { return s + x.seasons; }, 0);
    arch.retirement = { seasonYear: save.calendar.seasonYear, date: date, age: p.age, teamId: teamId, teamName: t ? t.fullName : (p.fa && p.fa.fromTeamName) || null,
      seasons: Math.max(seasons, Number.isInteger(p.experience) ? p.experience + (p.teamId ? 1 : 0) : 0), announced: false, midseason: false, reasons: [], deceased: true };
    (save.retiredPlayers = save.retiredPlayers || []).push(arch);
    if (onRoster && p.teamId && save.lineups && save.lineups[p.teamId] && Object.keys(save.lineups[p.teamId]).some(function (k) { return save.lineups[p.teamId][k] === p.id; })) {
      var Ro = d.Roster();
      if (Ro && Ro.bestLineup) save.lineups[p.teamId] = Ro.bestLineup(save.players.filter(function (q) { return q.teamId === p.teamId; }));
    }
    if (onRoster && save.morale && d.Morale() && d.Morale().ensure) d.Morale().ensure(save);    // a new captain if needed
    if (save.trades && save.trades.block) {
      save.trades.block.players = (save.trades.block.players || []).filter(function (id) { return id !== p.id; });
      save.trades.untouchable = (save.trades.untouchable || []).filter(function (id) { return id !== p.id; });
    }
    if (save.maternity && Array.isArray(save.maternity.events)) {
      save.maternity.events.forEach(function (e) { if (e.playerId === p.id && !e.cancelled && cmp(e.ready, date) > 0) e.cancelled = date; });
    }
    return { arch: arch, teamId: teamId };
  }

  function coachOfPlayer(save, pid) {
    var it = save.coaches && save.coaches.items;
    if (!it) return null;
    var id = Object.keys(it).filter(function (k) { var c = it[k]; return c && c.asPlayer && c.asPlayer.playerId === pid && c.status !== 'deceased'; })[0];
    return id ? it[id] : null;
  }

  function tributeTeams(save, kind, pid, teamId) {
    var out = [], seen = {};
    function push(t, n) { if (t && !seen[t] && teamOf(save, t)) { seen[t] = true; out.push({ teamId: t, seasons: n || 0, silence: null }); } }
    if (kind === 'player' || kind === 'retired') {
      var champs = titleTeams(save, pid);
      franchiseSeasons(save, pid).forEach(function (x) { if (x.seasons >= CONFIG.tributeSeasons || champs[x.teamId] || x.teamId === teamId) push(x.teamId, x.seasons); });
      if (kind === 'player' && teamId) push(teamId, 0);
    } else if (teamId) push(teamId, 0);
    return out;
  }

  /**
   * One person passes away on `date`. kind: 'player' | 'retired' | 'coach' | 'owner'.
   * -> the event, or null (nobody / already deceased)
   */
  function die(save, kind, id, date) {
    var st = ensure(save), d = D(), uid = save.userTeamId, ev = null;
    var base = { id: 'death-' + kind + '-' + id + '-' + date, kind: kind, personId: id, date: date, tributes: [], followUp: null, notified: false };
    if (kind === 'player') {
      var p = (save.players || []).concat(save.freeAgents || []).filter(function (x) { return x.id === id; })[0];
      if (!p || p.deceased) return null;
      var age = ageOn(p.birthDate, date), rostered = !!p.teamId;
      var res = archivePlayer(save, p, date, age);
      ev = Object.assign(base, { name: full(p), gender: p.gender || null, teamId: res.teamId, age: age, role: role(p), onRoster: rostered });
      ev.tributes = tributeTeams(save, 'player', id, rostered ? p.teamId : null);
      ev.significant = rostered || major(save, id) || ev.tributes.some(function (t) { return t.teamId === uid; });
      var co = coachOfPlayer(save, id);
      if (co) vacateCoach(save, co, date, ev);
    } else if (kind === 'retired') {
      var r = (save.retiredPlayers || []).filter(function (x) { return x.id === id; })[0];
      if (!r || r.deceased) return null;
      var ra = ageOn(r.birthDate, date);
      r.deceased = { date: date, age: ra };
      ev = Object.assign(base, { name: full(r), gender: r.gender || null, teamId: r.retirement && r.retirement.teamId || null, age: ra, role: role(r) });
      ev.tributes = tributeTeams(save, 'retired', id, null);
      ev.significant = major(save, id) || ev.tributes.some(function (t) { return t.teamId === uid; });
      var c2 = coachOfPlayer(save, id);
      if (c2) vacateCoach(save, c2, date, ev);
    } else if (kind === 'coach') {
      var c = save.coaches && save.coaches.items && save.coaches.items[id];
      if (!c || c.status === 'deceased') return null;
      ev = Object.assign(base, { name: d.Coaches().fullName(c), gender: c.gender || null, teamId: c.teamId || null, age: ageOn(c.birthDate, date) });
      var pid = c.asPlayer && c.asPlayer.playerId, rp = pid ? (save.retiredPlayers || []).filter(function (x) { return x.id === pid; })[0] : null;
      if (rp && !rp.deceased) rp.deceased = { date: date, age: ageOn(rp.birthDate, date) };
      vacateCoach(save, c, date, ev);
      ev.tributes = tributeTeams(save, 'coach', id, ev.teamId);
      ev.significant = ev.role === 'head coach' || ev.teamId === uid;
    } else if (kind === 'owner') {
      var o = (save.owners || []).filter(function (x) { return x.id === id; })[0];
      if (!o) return null;
      var t = teamOf(save, o.teamId), Dy = d.Dynasty();
      var next = Dy && Dy.successorOwner ? Dy.successorOwner(save, t, o, date) : null;
      if (!next) return null;
      save.owners = save.owners.map(function (x) { return x === o ? next : x; });
      ev = Object.assign(base, { name: o.name, gender: o.gender || null, teamId: o.teamId, age: null, role: 'owner', owner: JSON.parse(JSON.stringify(o)), successorId: next.id, successorName: next.name });
      ev.tributes = tributeTeams(save, 'owner', id, o.teamId);
      ev.significant = true;
    }
    if (!ev) return null;
    st.events.push(ev);
    memorialNews(save, ev);
    return ev;
  }

  function vacateCoach(save, c, date, ev) {
    var S = D().Staff(), isHead = !!(save.coaches.byTeam && c.teamId && save.coaches.byTeam[c.teamId] === c.id), teamId = c.teamId;
    var r = S && S.vacate ? S.vacate(save, c.id, date) : null;
    if (ev.kind === 'coach') ev.role = isHead ? 'head coach' : c.role === 'assistant' ? 'assistant coach' : 'coach';
    ev.coach = { coachId: c.id, teamId: teamId || null, head: isHead, interimId: r && r.interim ? r.interim.id : null };
    if (teamId && !Ctl().human(save, teamId)) {
      var Y = save.calendar.seasonYear, off = D().Season.dates(Y).offseason;
      ev.followUp = { teamId: teamId, due: cmp(date, off) >= 0 ? add(date, CONFIG.coachHire) : add(off, CONFIG.coachHire), head: isHead, done: false };
    }
  }

  // CPU teams: a permanent head coach (and the open assistant spot) after the season
  function followUps(save, st, date) {
    st.events.forEach(function (e) {
      var f = e.followUp;
      if (!f || f.done || cmp(date, f.due) < 0) return;
      f.done = date;
      if (Ctl().human(save, f.teamId)) return;          // the team changed hands: the user decides
      var S = D().Staff(), C = D().Coaches();
      if (!S || !C || !save.coaches) return;
      var head = C.forTeam(save, f.teamId);
      if (head && head.interim) {
        var pool = S.available(save).filter(function (c) { return c.role !== 'assistant'; }).sort(function (a, b) { return C.overall(b) - C.overall(a) || (a.id < b.id ? -1 : 1); });
        var best = pool[0];
        var pick = best && C.overall(best) >= C.overall(head) + 3 ? best : head;
        S.hireHead(save, f.teamId, pick.id, date, 3);
      }
      var have = S.assistants(save, f.teamId).length;
      if (have < S.ASSISTANTS_PER_TEAM) {
        var as = S.available(save, 'assistant').sort(function (a, b) { return S.assistantOverall(b) - S.assistantOverall(a) || (a.id < b.id ? -1 : 1); });
        for (var i = 0; i < as.length && have < S.ASSISTANTS_PER_TEAM; i++) if (S.hireAssistant(save, f.teamId, as[i].id, date, 2)) have++;
      }
    });
  }

  /* --- news -------------------------------------------------------------------- */

  function story(save, key, s, date) { var NE = D().NE(); return NE && NE.story && save.news ? NE.story(save, key, s, { date: date }) : null; }
  function fill(text, ev) { return D().Personnel.fill(text, { gender: ev.gender }); }
  function Ctl() { return typeof HDControl !== 'undefined' ? HDControl : require('./control.js'); }
  function importance(save, ev) { return ev.teamId === save.userTeamId || ev.tributes.some(function (t) { return t.teamId === save.userTeamId; }) ? 3 : ev.significant ? 3 : 2; }
  function ageText(ev) { return ev.age != null ? ' ' + ev.name + ' was ' + ev.age + '.' : ''; }

  function memorialNews(save, ev) {
    var t = teamOf(save, ev.teamId), tn = t ? t.fullName : null, headline, body;
    var person = ev.kind === 'player' || ev.kind === 'retired' ? (save.retiredPlayers || []).filter(function (x) { return x.id === ev.personId; })[0] : null;
    if (ev.kind === 'player') {
      headline = 'The basketball community mourns the passing of ' + (ev.onRoster && tn ? tn + ' ' + ev.role + ' ' : (descriptor(save, person) ? descriptor(save, person) + ' ' : '')) + ev.name + '.';
      body = ageText(ev) + ' ' + (ev.onRoster && tn ? 'The ' + tn + ' and the league extend their condolences to ' + fill('{his}', ev) + ' family, friends and teammates.'
        : 'The league extends its condolences to ' + fill('{his}', ev) + ' family and friends.');
    } else if (ev.kind === 'retired') {
      var desc = descriptor(save, person), fr = franchiseSeasons(save, ev.personId)[0], frt = fr ? teamOf(save, fr.teamId) : null;
      headline = 'The basketball community mourns the passing of ' + (desc ? desc + ' ' : frt ? 'former ' + frt.fullName + ' ' + ev.role + ' ' : 'former player ') + ev.name + '.';
      body = ageText(ev) + ' The league extends its condolences to ' + fill('{his}', ev) + ' family and friends.';
    } else if (ev.kind === 'coach') {
      var interim = ev.coach && ev.coach.interimId && save.coaches.items[ev.coach.interimId];
      headline = (tn ? 'The ' + tn + ' mourn' : 'The league mourns') + ' the passing of ' + (ev.role || 'coach') + ' ' + ev.name + '.';
      body = ageText(ev) + (interim ? ' ' + D().Coaches().fullName(interim) + ' will serve as interim head coach.' : '') + ' The league extends its condolences to ' + fill('{his}', ev) + ' family, friends and players.';
    } else {
      headline = 'The ' + (tn || 'franchise') + ' mourn the passing of owner ' + ev.name + '.';
      body = ev.successorName + ' succeeds ' + ev.name + ' as principal owner of the ' + (tn || 'franchise') + '. The league extends its condolences to ' + fill('{his}', ev) + ' family.';
    }
    story(save, 'death:' + ev.id, { category: 'memorial', importance: importance(save, ev), teamIds: ev.teamId ? [ev.teamId] : [], playerIds: person ? [person.id] : [],
      headline: headline, body: body.trim() }, ev.date);
    ev.tributes.forEach(function (tr) {
      var tt = teamOf(save, tr.teamId);
      if (!tt) return;
      // seasons only from this league's records (earlier seasons were never recorded): stated when they mean something
      var b = tr.seasons >= CONFIG.tributeSeasons ? ev.name + ' played ' + tr.seasons + ' seasons for the franchise in this league.'
        : ev.kind === 'owner' ? 'The franchise will honor ' + ev.name + '’s years of ownership.' : 'The franchise will honor ' + ev.name + ' at its next home game.';
      story(save, 'death-tribute:' + ev.id + ':' + tr.teamId, { category: 'memorial', importance: tr.teamId === save.userTeamId ? 3 : 2, teamIds: [tr.teamId], playerIds: person ? [person.id] : [],
        headline: 'The ' + tt.fullName + ' announce a tribute honoring the late ' + ev.name + '.', body: b }, ev.date);
    });
  }

  // home games on a date (regular season or playoffs)
  function homeGamesOn(save, date) {
    var out = {}, seasons = save.schedule && save.schedule.seasons;
    if (!seasons) return out;
    var Y = save.calendar.seasonYear;
    [Y, Y + 1].forEach(function (y) {
      var s = seasons[y];
      (s && s.games || []).forEach(function (g) { if (g.date === date && g.phase !== 'preseason' && !out[g.homeId]) out[g.homeId] = g; });
    });
    return out;
  }
  function silences(save, st, date) {
    var pending = [];
    st.events.forEach(function (e) { e.tributes.forEach(function (tr) { if (tr.silence === null) pending.push({ e: e, tr: tr }); }); });
    if (!pending.length) return;
    var games = homeGamesOn(save, date);
    pending.forEach(function (x) {
      var e = x.e, tr = x.tr;
      if (cmp(date, e.date) <= 0) return;
      if (D().Season.daysBetween(e.date, date) > CONFIG.silenceDays) { tr.silence = 'none'; return; }
      var g = games[tr.teamId];
      if (!g) return;
      tr.silence = date;
      var t = teamOf(save, tr.teamId), opp = teamOf(save, g.awayId), long = tr.seasons >= CONFIG.tributeSeasons;
      var who = e.kind === 'retired' ? (long ? 'former franchise great ' : 'former player ') : e.kind === 'player' && !e.onRoster ? (long ? 'former franchise great ' : '') :
        e.kind === 'player' ? '' : e.kind === 'coach' ? (e.role || 'coach') + ' ' : 'owner ';
      story(save, 'death-silence:' + e.id + ':' + tr.teamId, { category: 'memorial', importance: tr.teamId === save.userTeamId ? 3 : 1, teamIds: [tr.teamId].concat(opp ? [opp.id] : []), playerIds: [],
        headline: 'The ' + t.fullName + ' will honor ' + who + e.name + ' before tonight’s game.',
        body: 'A moment of silence will be held before tip-off' + (opp ? ' against the ' + opp.fullName : '') + '.' }, date);
    });
  }

  /* --- daily ------------------------------------------------------------------- */

  /** Once per date (HDGameSim.advanceDay): follow-ups, moments of silence, then the day's rolls. -> [event] */
  function process(save, date) {
    var r = rules(save);
    if (!save.deaths && r.deathEvents !== 'on') return [];
    var st = ensure(save);
    if (st.last && cmp(date, st.last) <= 0) return [];
    st.last = date;
    followUps(save, st, date);
    silences(save, st, date);
    if (r.deathEvents !== 'on' || !(r.deathRate > 0)) return [];
    var q = D().Rules.daily(r.deathRate / 100), rng = D().R.rng('deaths:' + D().R.seedOf(save) + ':' + date), out = [];
    eligible(save, date).forEach(function (x) {
      if (rng.next() < q) { var e = die(save, x.kind, x.id, date); if (e) out.push(e); }
    });
    return out;
  }

  /* --- notification -------------------------------------------------------------- */

  /** The significant deaths the user hasn't been shown yet, oldest first. */
  function pendingNotice(save) {
    var st = save.deaths;
    if (!st) return [];
    return events(save).filter(function (e) { return e.significant && !st.seen[e.id]; });
  }
  function markSeen(save, ids) { var st = ensure(save); (ids || []).forEach(function (id) { st.seen[id] = true; }); }

  return {
    VERSION: VERSION, CONFIG: CONFIG, KINDS: KINDS, ensure: ensure, isValid: isValid, events: events, eventOf: eventOf,
    isDeceased: isDeceased, deceasedInfo: deceasedInfo, deceasedLabel: deceasedLabel,
    eligible: eligible, eligibleCounts: eligibleCounts, expectedPerYear: expectedPerYear, franchiseSeasons: franchiseSeasons,
    process: process, die: die, pendingNotice: pendingNotice, markSeen: markSeen
  };
});
