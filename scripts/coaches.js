/* ==========================================================================
   HOOPS DYNASTY — coaches
   One head coach per team, plus a pool of available coaches (retired
   players who chose coaching). Stored in the dynasty save:

     save.coaches = {
       version: 1,
       items:  { [coachId]: Coach },
       byTeam: { [teamId]: coachId }          current head coach
     }
     Coach = {
       id, firstName, lastName, suffix, nameOrder, nameOrigin, gender,
       birthDate, nationality, birthCity, birthRegion, birthCountry,
       college, relatives: [ { relation, name, playerId? } ], portrait,
       teamId | null, status: 'employed' | 'available',
       attributes: { ...ATTRIBUTES keys (1–100) }, specialty,
       career:      [ { teamId, teamName, role, from, to } ]   coaching stints (dates null = before the league)
       asPlayer:    null | { playerId, seasons, retiredDate, lastTeamName, draft }   empty by default
       asExecutive: []                                         empty until there's history
       source: 'generated' | 'former-player'
     }

   Former players enter coaching on their own personality (considerCoaching);
   a Male or Female Coaches setting takes only that gender, a custom share
   anyone (scripts/coaching-staff.js balances the inflow at each rollover).

   Effects (single place): gameModifiers() for the game engine,
   offenseSystem() / defenseSystem() for the engine's play calling and shot
   contests (defenseSystem: engine version 23, scripts/shot-quality.js; zoneDefense: engine
   version 30, scripts/zone-defense.js; fullCourtPress: engine version 31, scripts/full-court-press.js; boxAndOne: engine version 32,
   scripts/box-and-one.js),
   progressionMultiplier() for development, scoutingError() for scouting,
   moraleFactor() / rotationSize() / rotationOrder() used by morale today,
   lobbying() for front-office requests.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(
    node ? require('./random.js') : root.HDRandom,
    node ? require('./season.js') : root.HDSeason,
    function () { return node ? require('./player-identity.js') : root.HDPlayerIdentity; },
    function () { return node ? require('./portraits.js') : root.HDPortraits; }
  );
  if (node) module.exports = api;
  else root.HDCoaches = api;
})(typeof self !== 'undefined' ? self : this, function (R, Season, Identity, Portraits) {
  'use strict';

  var VERSION = 1;

  /* kind: 'skill' = higher is better (rating colors); 'style' = a preference
     (neither good nor bad; described, not colored). */
  var ATTRIBUTES = Object.freeze([
    { key: 'offense', group: 'tactics', kind: 'skill', label: 'Offensive Scheme / IQ', desc: 'Team offensive efficiency, assist rate, fewer turnovers.' },
    { key: 'defense', group: 'tactics', kind: 'skill', label: 'Defensive Scheme / IQ', desc: 'Team defensive rating, contests, forced turnovers.' },
    { key: 'pace', group: 'tactics', kind: 'style', label: 'Pace / Tempo', desc: '1 = grind-it-out; 100 = seven seconds or less.' },
    { key: 'adjustments', group: 'tactics', kind: 'skill', label: 'In-Game Adjustments', desc: 'Second halves and out of timeouts; can erase an opponent’s momentum.' },
    { key: 'clutch', group: 'tactics', kind: 'skill', label: 'Clutch / ATO', desc: 'Execution in the final two minutes of close games and after timeouts.' },
    { key: 'rotation', group: 'tactics', kind: 'style', label: 'Rotation Flexibility', desc: 'Low: a tight 8-player rotation. High: deep 11-player lineups.' },
    { key: 'youth', group: 'development', kind: 'skill', label: 'Youth Development', desc: 'Progression multiplier for players under 24.' },
    { key: 'skills', group: 'development', kind: 'skill', label: 'Skills Specialty', desc: 'Targeted boost for one kind of player (see specialty).' },
    { key: 'talentEval', group: 'development', kind: 'skill', label: 'Talent Evaluation', desc: 'Accuracy of scouting reports on prospects and trade targets.' },
    { key: 'ego', group: 'locker', kind: 'skill', label: 'Ego / Star Management', desc: 'Keeps stars happy when touches are limited or the team is losing.' },
    { key: 'discipline', group: 'locker', kind: 'style', label: 'Discipline', desc: 'Fewer technicals and lazy possessions; too strict clashes with volatile players.' },
    { key: 'veteranBias', group: 'locker', kind: 'style', label: 'Loyalty / Veteran Bias', desc: 'High: trusted veterans get minutes over high-potential rookies.' },
    { key: 'frontOffice', group: 'locker', kind: 'style', label: 'Front Office Influence', desc: 'How loudly the coach lobbies the GM for players.' }
  ].map(Object.freeze));
  var KEYS = ATTRIBUTES.map(function (a) { return a.key; });
  var GROUPS = Object.freeze([
    { id: 'tactics', label: 'Tactical & In-Game Strategy' },
    { id: 'development', label: 'Player Development & Scouting' },
    { id: 'locker', label: 'Locker Room & Front Office' }
  ]);
  var SPECIALTIES = Object.freeze({
    'shooting': 'Shooting — turns poor shooters into floor-spacers',
    'post': 'Bigs — post play and rebounding',
    'playmaking': 'Playmaking — ball handling and passing',
    'defense': 'Perimeter defense — on-ball and steals',
    'athleticism': 'Athleticism — strength and conditioning'
  });
  var SKILL_KEYS = ATTRIBUTES.filter(function (a) { return a.kind === 'skill'; }).map(function (a) { return a.key; });

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function rate(v) { return Math.round(clamp(v, 1, 100)); }

  /* --- store ----------------------------------------------------------------- */

  function store(save) {
    if (!save.coaches || !save.coaches.items) save.coaches = { version: VERSION, items: {}, byTeam: {} };
    return save.coaches;
  }
  function get(save, id) { return (save.coaches && save.coaches.items[id]) || null; }
  function forTeam(save, teamId) { var s = save.coaches; return s ? get(save, s.byTeam[teamId]) : null; }
  function available(save) {
    var s = save.coaches;
    return s ? Object.keys(s.items).map(function (id) { return s.items[id]; }).filter(function (c) { return c.status === 'available'; }) : [];
  }
  function teamName(save, id) { var t = (save.teams || []).filter(function (x) { return x.id === id; })[0]; return t ? t.fullName : null; }
  function fullName(c) { return Identity().fullName(c); }

  // Coach overall: average of the skill attributes (styles excluded)
  function overall(c) {
    return Math.round(SKILL_KEYS.reduce(function (s, k) { return s + c.attributes[k]; }, 0) / SKILL_KEYS.length);
  }

  /* --- generation --------------------------------------------------------------- */

  function birthDate(r, seasonYear, age) {
    var y = seasonYear - age;                 // age on the season's opening day (Oct 1)
    var m = r.int(1, 12), d = r.int(1, 28);
    if (m >= 10) y -= 1;                      // born Oct–Dec: one more year back to keep the age
    return Season.isoDate(y, m, d);
  }

  // personnel generation (scripts/personnel.js): the Coaches setting decides who is generated
  function Pers() { return typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js'); }  // eslint-disable-line no-undef
  function coachShare(save) { return Pers().share(save.league && save.league.rules, 'coaches'); }

  function generateAttributes(r, age) {
    var q = clamp(64 + r.normal() * 7 + (age - 50) * 0.15, 45, 88);   // overall quality; experience helps a little
    function skill() { return rate(q + r.normal() * 9); }
    var a = {
      offense: skill(), defense: skill(), adjustments: skill(), clutch: skill(),
      youth: rate(q + r.normal() * 10 - (age - 50) * 0.2),               // younger coaches lean to development
      skills: skill(), talentEval: skill(), ego: skill(),
      pace: rate(55 + r.normal() * 14 - (age - 50) * 0.5),               // older: slower
      rotation: rate(50 + r.normal() * 15),
      discipline: rate(58 + r.normal() * 13 + (age - 50) * 0.3),
      veteranBias: rate(50 + r.normal() * 13 + (age - 50) * 0.6),
      frontOffice: rate(45 + r.normal() * 15 + (q - 60) * 0.4)
    };
    // Schemes trade off a little: few coaches are elite at both ends
    if (a.offense > 80 && a.defense > 80) a[r.chance(0.5) ? 'offense' : 'defense'] -= r.int(6, 14);
    return a;
  }

  function newCoach(save, seed, opts) {
    var r = R.rng('coach:' + R.seedOf(save) + ':' + seed);
    var age = Math.min(opts.age || r.int(36, 68), save.calendar.seasonYear - 2);   // very early inaugural years: no birth before year 1
    var gender = opts.gender || Pers().genderFor(r, coachShare(save));      // never from the player setting
    var stub = { id: 'coach-' + seed, age: age, gender: gender };
    var idn = Identity().generateIdentity(stub, R.seedOf(save) + ':coach', { usShare: 0.85, used: opts.used });
    return {
      id: 'coach-' + seed,
      firstName: idn.firstName, lastName: idn.lastName, suffix: idn.suffix, nameOrder: idn.nameOrder, nameOrigin: idn.nameOrigin,
      gender: gender,
      birthDate: birthDate(r, save.calendar.seasonYear, age),
      nationality: idn.nationality, birthCity: idn.birthCity, birthRegion: idn.birthRegion, birthCountry: idn.birthCountry,
      college: idn.college,
      relatives: [],
      portrait: Portraits().generate('coach:' + R.seedOf(save) + ':' + seed, { older: age >= 45, female: gender === 'F' }),
      teamId: null, status: 'available',
      attributes: generateAttributes(r, age),
      specialty: r.pick(Object.keys(SPECIALTIES)),
      career: [], asPlayer: null, asExecutive: [],
      source: 'generated'
    };
  }

  // Relatives: only real, existing coincidences — a coach who shares a
  // surname and nationality with a player a generation younger.
  function linkRelatives(save, coach, r) {
    var age = Season.ageOn(coach.birthDate, save.calendar.currentDate);
    var match = (save.players || []).filter(function (p) {
      return p.lastName === coach.lastName && p.nationality === coach.nationality && age - p.age >= 20 && age - p.age <= 40;
    })[0];
    if (match && r.chance(0.6)) {
      var parent = coach.gender === 'F' ? 'Mother' : coach.gender === 'M' ? 'Father' : 'Parent';
      var child = match.gender === 'F' ? 'Daughter' : match.gender === 'M' ? 'Son' : 'Child';
      coach.relatives.push({ relation: parent, name: fullName(match), playerId: match.id });
      if (!(match.relatives || []).some(function (x) { return x.coachId === coach.id; })) {
        (match.relatives = match.relatives || []).push({ relation: child, name: fullName(coach), coachId: coach.id, note: 'head coach' });
      }
    }
  }

  /** Hires a head coach for every team without one (once). */
  function ensure(save) {
    var s = store(save);
    var used = {};
    (save.players || []).forEach(function (p) { used[Identity().fold(fullName(p))] = true; });
    var initial = !Object.keys(s.items).length;
    Object.keys(s.items).forEach(function (id) { used[Identity().fold(fullName(s.items[id]))] = true; });
    // The league's first head coaches: exactly round(teams × share) women, at random franchises
    // (HDPersonnel.assign); a later vacancy (an expansion team) draws from the share.
    var need = (save.teams || []).filter(function (t) { return !(s.byTeam[t.id] && s.items[s.byTeam[t.id]]); });
    var gs = initial ? Pers().assign(need.length, coachShare(save), R.rng('coach-genders:' + R.seedOf(save))) : [];
    need.forEach(function (t, i) {
      var c = newCoach(save, t.id, { used: used, gender: gs[i] });
      c.teamId = t.id; c.status = 'employed';
      // Hired before the league began: the date isn't on record
      c.career.push({ teamId: t.id, teamName: t.fullName, role: 'Head Coach', from: null, to: null });
      linkRelatives(save, c, R.rng('coach-rel:' + R.seedOf(save) + ':' + t.id));
      s.items[c.id] = c;
      s.byTeam[t.id] = c.id;
    });
    return save;
  }

  /* --- retired players -> coaching ------------------------------------------------ */

  /**
   * Interest in coaching after retirement, from personality: leadership,
   * basketball IQ, work ethic, and a calm temperament. -> 0..0.85
   */
  function coachingInterest(p) {
    var t = p.traits || {}, m = p.mental || {};
    var score = (t.leadership || 50) * 0.35 + (m.iq || 50) * 0.3 + (t.workEthic || 50) * 0.2 + (100 - (t.volatility || 50)) * 0.15;
    return clamp((score - 52) / 35, 0, 0.85);
  }

  // A former player's coaching profile grows out of who he was as a player
  function attributesFromPlayer(r, p) {
    var t = p.traits || {}, m = p.mental || {}, a = p.attributes || {};
    function v(x, sd) { return rate(x + r.normal() * (sd || 6)); }
    var pos = p.position;
    return {
      offense: v((m.iq || 55) * 0.7 + (pos === 'PG' ? 18 : 12)),
      defense: v((m.defConsistency || 55) * 0.75 + 12),
      pace: v(pos === 'PG' || pos === 'SG' ? 62 : 45, 12),
      adjustments: v((m.iq || 55) * 0.6 + 18),
      clutch: v((m.clutch || 55) * 0.8 + 8),
      rotation: v(50, 14),
      youth: v((t.workEthic || 55) * 0.6 + (t.leadership || 50) * 0.2 + 10),
      skills: v(55, 9),
      talentEval: v((m.iq || 55) * 0.5 + 22),
      ego: v((t.leadership || 50) * 0.55 + (100 - (t.volatility || 50)) * 0.3 + 8),
      discipline: v((m.discipline || 55) * 0.8 + 12),
      veteranBias: v(50 + ((a.durability || 60) - 60) * 0.2, 12),
      frontOffice: v((t.leadership || 50) * 0.5 + (100 - (t.loyalty || 50)) * 0.3 + 10)
    };
  }
  function specialtyFromPlayer(p) {
    var a = p.attributes || {};
    var best = [['shooting', a.threePoint || 0], ['post', ((a.lowPost || 0) + (a.offRebounding || a.offensiveRebounding || 0)) / 2],
      ['playmaking', ((a.pass || 0) + (a.ballHandling || 0)) / 2], ['defense', a.perimeterDefense || 0], ['athleticism', ((a.speed || 0) + (a.vertical || 0)) / 2]]
      .sort(function (x, y) { return y[1] - x[1]; })[0];
    return best[1] ? best[0] : 'shooting';
  }

  /**
   * Called when a player retires. Decides (deterministically, from
   * personality) whether he goes into coaching; if so he joins the pool of
   * available coaches with his playing career recorded. -> coach | null
   */
  function considerCoaching(save, player, date) {
    var s = store(save);
    var id = 'coach-p-' + player.id;
    if (s.items[id]) return s.items[id];
    // a Male or Female Coaches setting (scripts/personnel.js) takes only that gender into coaching;
    // a custom share takes anyone (scripts/coaching-staff.js onNewSeason balances the inflow)
    var sh = coachShare(save);
    if ((sh <= 0 && player.gender === 'F') || (sh >= 1 && player.gender === 'M')) return null;
    var r = R.rng('coach-career:' + R.seedOf(save) + ':' + player.id);
    if (!r.chance(coachingInterest(player))) return null;
    var c = {
      id: id,
      firstName: player.firstName, lastName: player.lastName, suffix: player.suffix || null,
      nameOrder: player.nameOrder, nameOrigin: player.nameOrigin, gender: player.gender === 'F' || player.gender === 'M' ? player.gender : null,   // never guessed
      birthDate: player.birthDate, nationality: player.nationality, birthCity: player.birthCity, birthRegion: player.birthRegion || null,
      birthCountry: player.birthCountry, college: player.college,
      relatives: (player.relatives || []).map(function (x) { return { relation: x.relation, name: x.name, playerId: x.playerId || null }; }),
      portrait: player.portrait,
      teamId: null, status: 'available',
      attributes: attributesFromPlayer(r, player),
      specialty: specialtyFromPlayer(player),
      career: [],
      asPlayer: { playerId: player.id, seasons: (player.experience || 0) + 1, retiredDate: date, lastTeamName: teamName(save, player.teamId), draft: player.draft || null },
      asExecutive: [],
      source: 'former-player',
      role: 'head', interim: false, contract: null, history: []
    };
    s.items[id] = c;
    return c;
  }

  /** Head coach change: the new coach takes over; the old one becomes available. */
  function hire(save, teamId, coachId, date) {
    var s = store(save);
    var c = s.items[coachId];
    if (!c || c.status !== 'available' || !teamName(save, teamId)) return false;
    var old = forTeam(save, teamId);
    if (old) {
      old.status = 'available'; old.teamId = null; old.interim = false;
      if (old.contract !== undefined) old.contract = null;
      var stint = old.career[old.career.length - 1];
      if (stint && stint.to == null) stint.to = date;
    }
    c.status = 'employed'; c.teamId = teamId; c.role = 'head'; c.interim = false;
    // 3-year deal (staff contracts: scripts/coaching-staff.js)
    if (save.coaches.assistantsByTeam) {
      c.contract = { salary: Math.round(Math.max(2500000, overall(c) * 90000) / 50000) * 50000, startSeason: save.calendar.seasonYear,
        endSeason: save.calendar.seasonYear + 2, signedDate: date };
    }
    c.career.push({ teamId: teamId, teamName: teamName(save, teamId), role: 'Head Coach', from: date, to: null });
    s.byTeam[teamId] = coachId;
    return true;
  }

  /* --- effects ------------------------------------------------------------------- */

  // For the game engine (multipliers; 1 = neutral)
  function gameModifiers(c) {
    var a = c ? c.attributes : null;
    function f(k, span) { return a ? 1 + (a[k] - 50) / 50 * span : 1; }
    return {
      offensiveEfficiency: f('offense', 0.03),
      assistRate: f('offense', 0.05),
      turnoverRate: a ? 1 - (a.offense - 50) / 50 * 0.04 : 1,
      defensiveEfficiency: a ? 1 - (a.defense - 50) / 50 * 0.03 : 1,     // points allowed
      contestRate: f('defense', 0.05),
      forcedTurnovers: f('defense', 0.05),
      possessionsPer48: a ? Math.round((88 + a.pace * 0.16) * 10) / 10 : 96,   // 88..104
      secondHalfBoost: f('adjustments', 0.02),
      erasesMomentum: !!a && a.adjustments >= 75,
      clutchExecution: f('clutch', 0.05),
      afterTimeout: f('clutch', 0.04),
      rotationSize: rotationSize(c),
      technicalFouls: a ? 1 - (a.discipline - 50) / 100 : 1
    };
  }

  /**
   * Garbage-time habit (engine version 17): how soon he empties his bench once a game is out of
   * reach, 1–100 (high = early). Derived like lateGame(): deep-rotation, youth-developing coaches
   * get reserves in sooner; a strong veteran bias rides the starters; plus a fixed per-coach lean.
   * -> { early, label }
   */
  function garbageTime(c) {
    if (!c || !c.attributes) return { early: 50, label: garbageLabel(50) };
    var a = c.attributes, h = 7;
    for (var i = 0; i < c.id.length; i++) h = (h * 137 + c.id.charCodeAt(i)) >>> 0;
    var lean = (h % 41) - 20;
    var early = Math.round(Math.max(1, Math.min(100, 50 + (a.rotation - 50) * 0.35 + (a.youth - 50) * 0.25 - (a.veteranBias - 50) * 0.3 + lean)));
    return { early: early, label: garbageLabel(early) };
  }
  function garbageLabel(v) {
    return v >= 70 ? 'Empties the bench early' : v >= 55 ? 'Gets the reserves in a little early' : v > 45 ? 'Pulls the starters when it’s out of reach'
      : v > 30 ? 'Keeps the starters in a little longer' : 'Rides the starters';
  }

  /**
   * Late-game fouling style (scripts/intentional-foul.js), 0–100 each:
   *   foul  how early and how readily he fouls when trailing late
   *   up3   how readily he fouls when up 3 in the final seconds
   * Derived like offenseSystem(): clutch / ATO and in-game adjustments plus a
   * fixed per-coach lean — so every coach has one, with no save migration.
   */
  function lateGame(c) {
    if (!c || !c.attributes) return { foul: 50, up3: 30 };
    var a = c.attributes, h = 0;
    for (var i = 0; i < c.id.length; i++) h = (h * 131 + c.id.charCodeAt(i)) >>> 0;
    var lean1 = (h % 31) - 15, lean2 = ((h >>> 5) % 41) - 20;
    return {
      foul: Math.round(Math.max(5, Math.min(95, 15 + a.clutch * 0.45 + a.adjustments * 0.25 + lean1))),
      up3: Math.round(Math.max(0, Math.min(90, -10 + a.clutch * 0.5 + a.adjustments * 0.2 + lean2)))
    };
  }

  /**
   * Timeout habits (engine version 7, scripts/timeouts.js), derived like lateGame():
   * aggression 1–100 from In-Game Adjustments and Clutch / ATO plus a fixed per-coach
   * lean (no stored attribute, no migration); clutch also sets the rare odds of
   * calling one with none left. -> { aggr, clutch }
   */
  function timeoutAggression(c) {
    if (!c || !c.attributes) return { aggr: 50, clutch: 50 };
    var a = c.attributes, h = 0;
    for (var i = 0; i < c.id.length; i++) h = (h * 131 + c.id.charCodeAt(i)) >>> 0;
    var lean = ((h >>> 9) % 31) - 15;
    return { aggr: Math.round(Math.max(1, Math.min(100, 25 + a.adjustments * 0.35 + a.clutch * 0.15 + lean))), clutch: a.clutch };
  }

  /**
   * The coach's Offensive System: what kind of looks his play-calling hunts
   * (Stage 1 of the engine's possession pipeline). Derived from who he is —
   * specialty, pace, offensive IQ — plus a fixed per-coach lean, so every
   * coach has one (no save migration) and it never changes on its own.
   *   -> { key, name, weights: { three, rim, post, mid } (sum 1), ballMovement 0..1 }
   */
  var SYSTEM_BASE = { three: 0.37, rim: 0.31, post: 0.11, mid: 0.21 };   // ≈ the league's shot diet (tuned with tools/validate-sim.js)
  function offenseSystem(c) {
    var w = { three: SYSTEM_BASE.three, rim: SYSTEM_BASE.rim, post: SYSTEM_BASE.post, mid: SYSTEM_BASE.mid };
    var move = 0.5;
    if (c) {
      var a = c.attributes, sp = c.specialty;
      if (sp === 'shooting') w.three += 0.08;
      if (sp === 'post') { w.post += 0.07; w.three -= 0.03; }
      if (sp === 'playmaking') move += 0.15;
      var pace = (a.pace - 50) / 50;                      // -1..1: fast teams run & shoot, slow teams grind inside
      w.three += pace * 0.04; w.rim += pace * 0.03; w.post -= pace * 0.04; w.mid -= pace * 0.03;
      move += (a.offense - 50) / 50 * 0.15;
      // a personal lean (stable per coach): some love the three, some the post…
      var h = 0; for (var i = 0; i < c.id.length; i++) h = (h * 31 + c.id.charCodeAt(i)) >>> 0;
      var keys = ['three', 'rim', 'post', 'mid'], lean = keys[h % 4];
      w[lean] += 0.05 + (h % 7) / 120;
      move += ((h >> 3) % 11 - 5) / 50;
    }
    var sum = 0; Object.keys(w).forEach(function (k) { w[k] = Math.max(0.04, w[k]); sum += w[k]; });
    Object.keys(w).forEach(function (k) { w[k] = Math.round(w[k] / sum * 1000) / 1000; });
    move = Math.max(0.1, Math.min(0.95, move));
    var key = w.three >= 0.41 ? 'pace-space' : w.post >= 0.17 ? 'inside-out' : w.rim >= 0.34 ? 'drive-kick' : move >= 0.57 ? 'motion' : w.mid >= 0.26 ? 'iso' : 'balanced';
    var NAMES = { 'pace-space': 'Pace & Space', 'inside-out': 'Inside-Out', 'drive-kick': 'Drive & Kick', motion: 'Motion Offense', iso: 'Isolation / Mid-Range', balanced: 'Balanced' };
    return { key: key, name: NAMES[key], weights: w, ballMovement: Math.round(move * 100) / 100 };
  }

  /**
   * Defensive scheme (engine version 23): how his team defends, from who he is, like
   * offenseSystem(). The effects on contests and switching live in scripts/shot-quality.js
   * (SCHEMES); this only picks one. Strong defensive minds lean to an identity (switching,
   * walling off the paint, staying home); a Perimeter Defense specialty to switching or
   * running shooters off the line, a Bigs specialty to protecting the paint; fast-paced
   * coaches help aggressively and gamble on the kick-out, slow ones pack the paint; plus a
   * personal lean (stable per coach, a different hash from the offense's).
   * -> { key: 'balanced' | 'paint' | 'perimeter' | 'help' | 'home' | 'switch', name }
   */
  var DEF_NAMES = { balanced: 'Balanced', paint: 'Protect the Paint', perimeter: 'Protect the Perimeter', help: 'Aggressive Help', home: 'Stay Home on Shooters', switch: 'Switch-Heavy' };
  function defenseSystem(c) {
    if (!c || !c.attributes) return { key: 'balanced', name: DEF_NAMES.balanced };
    var a = c.attributes, sp = c.specialty, w = { balanced: 1, paint: 0.6, perimeter: 0.6, help: 0.6, home: 0.6, switch: 0.6 };
    var dq = (a.defense - 50) / 50, pace = (a.pace - 50) / 50;
    w.balanced -= Math.max(0, dq) * 0.6;                 // a defensive mind has an identity
    w.switch += dq * 0.35; w.home += dq * 0.2;
    if (sp === 'defense') { w.switch += 0.5; w.perimeter += 0.4; }
    if (sp === 'post') w.paint += 0.6;
    if (sp === 'shooting') w.perimeter += 0.25;
    w.help += pace * 0.35; w.paint -= pace * 0.3;
    var h = 11; for (var i = 0; i < c.id.length; i++) h = (h * 131 + c.id.charCodeAt(i)) >>> 0;
    var keys = ['paint', 'perimeter', 'help', 'home', 'switch', 'balanced'];
    w[keys[h % 6]] += 0.45 + (h % 5) / 20;
    var best = keys.slice().sort(function (x, y) { return w[y] - w[x] || keys.indexOf(x) - keys.indexOf(y); })[0];
    return { key: best, name: DEF_NAMES[best] };
  }

  /**
   * Zone defense (engine version 30): how often his team plays zone in the half court, from who
   * he is (the rules of a zone trip live in scripts/zone-defense.js; this only sizes the habit).
   * About one coach in seven is a zone coach (zone on a fifth to a third of half-court trips at
   * baseline); the rest go to it rarely (1–6%). A Bigs specialty and a slow pace lean to it; a
   * Perimeter Defense specialty and a fast pace away from it; a strong defensive mind plays it more
   * when he does. The look (2-3, 3-2, 1-3-1) is a stable personal pick (its own hash).
   * -> { rate (0..1, half-court trips at baseline), kind: '2-3' | '3-2' | '1-3-1', label: 'Often' | 'Sometimes' | 'Rarely' }
   */
  function zoneDefense(c) {
    if (!c || !c.attributes || !c.id) return { rate: 0.03, kind: '2-3', label: 'Rarely' };
    var a = c.attributes, sp = c.specialty, h = 2166136261 ^ 0x2f;                 // FNV-1a with a finalizer: coach ids differ by a digit or two
    for (var i = 0; i < c.id.length; i++) h = Math.imul(h ^ c.id.charCodeAt(i), 16777619) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16; h >>>= 0;
    var zoneCoach = h % 100 < 14;
    var rate = zoneCoach ? 0.18 + (h % 7) * 0.025 : 0.01 + (h % 6) * 0.01;
    var lean = (sp === 'post' ? 0.3 : 0) - (sp === 'defense' ? 0.2 : 0) - (typeof a.pace === 'number' ? (a.pace - 50) / 50 * 0.25 : 0) +
      (zoneCoach && typeof a.defense === 'number' ? (a.defense - 50) / 50 * 0.15 : 0);
    rate = Math.max(0.005, Math.min(0.4, rate * (1 + lean)));
    var k = (h >>> 7) % 10, kind = k < 6 ? '2-3' : k < 8 ? '3-2' : '1-3-1';
    return { rate: Math.round(rate * 1000) / 1000, kind: kind, label: rate >= 0.15 ? 'Often' : rate >= 0.05 ? 'Sometimes' : 'Rarely' };
  }

  // How often the coach presses full court after a dead ball (engine version 31, scripts/full-court-press.js):
  // about one coach in ten presses as a habit, the rest rarely. A fast pace and a Perimeter Defense specialty lean
  // to it, a Bigs specialty away; a pressing coach's Defensive Scheme / IQ pushes it further. Derived, never stored.
  function fullCourtPress(c) {
    if (!c || !c.attributes || !c.id) return { rate: 0.02, label: 'Rarely' };
    var a = c.attributes, sp = c.specialty, h = 2166136261 ^ 0x5c;                 // its own salt: independent of the zone habit
    for (var i = 0; i < c.id.length; i++) h = Math.imul(h ^ c.id.charCodeAt(i), 16777619) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16; h >>>= 0;
    var presser = h % 100 < 10;
    var rate = presser ? 0.22 + (h % 7) * 0.04 : 0.005 + (h % 6) * 0.007;
    var lean = (typeof a.pace === 'number' ? (a.pace - 50) / 50 * 0.35 : 0) + (sp === 'defense' ? 0.25 : 0) - (sp === 'post' ? 0.2 : 0) +
      (presser && typeof a.defense === 'number' ? (a.defense - 50) / 50 * 0.15 : 0);
    rate = Math.max(0.003, Math.min(0.6, rate * (1 + lean)));
    return { rate: Math.round(rate * 1000) / 1000, label: rate >= 0.15 ? 'Often' : rate >= 0.04 ? 'Sometimes' : 'Rarely' };
  }

  // How readily the coach goes to a box-and-one against a lone scorer (engine version 32, scripts/box-and-one.js):
  // about one coach in twelve has it in the playbook, the rest almost never. A zone coach, a Perimeter Defense specialty
  // and In-Game Adjustments lean to it; a Bigs specialty away. Derived, never stored.
  function boxAndOne(c) {
    if (!c || !c.attributes || !c.id) return { rate: 0.02, label: 'Rarely' };
    var a = c.attributes, sp = c.specialty, h = 2166136261 ^ 0x69;                 // its own salt: independent of the other habits
    for (var i = 0; i < c.id.length; i++) h = Math.imul(h ^ c.id.charCodeAt(i), 16777619) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16; h >>>= 0;
    var boxer = h % 100 < 8;
    var rate = boxer ? 0.3 + (h % 6) * 0.05 : 0.01 + (h % 5) * 0.008;
    var lean = (zoneDefense(c).rate >= 0.15 ? 0.3 : 0) + (sp === 'defense' ? 0.2 : 0) - (sp === 'post' ? 0.2 : 0) +
      (typeof a.adjustments === 'number' ? (a.adjustments - 50) / 50 * 0.25 : 0);
    rate = Math.max(0.005, Math.min(0.7, rate * (1 + lean)));
    return { rate: Math.round(rate * 1000) / 1000, label: rate >= 0.2 ? 'Often' : rate >= 0.05 ? 'Sometimes' : 'Rarely' };
  }

  function rotationSize(c) {
    if (!c) return 9;
    var r = c.attributes.rotation;
    return r < 25 ? 8 : r < 60 ? 9 : r < 85 ? 10 : 11;
  }

  // Development multiplier for a player (under 24: youth development;
  // plus the coach's specialty for matching players)
  function progressionMultiplier(c, player) {
    if (!c) return 1;
    var m = 1;
    if (player.age < 24) m *= 0.75 + c.attributes.youth / 200;                 // 0.75..1.25
    if (specialtyFits(c.specialty, player)) m *= 1 + c.attributes.skills / 1000; // up to +10%
    return Math.round(m * 1000) / 1000;
  }
  function specialtyFits(sp, p) {
    var a = p.attributes || {};
    if (sp === 'shooting') return (a.threePoint || 99) < 60;
    if (sp === 'post') return p.position === 'PF' || p.position === 'C';
    if (sp === 'playmaking') return p.position === 'PG' || p.position === 'SG';
    if (sp === 'defense') return p.position === 'SG' || p.position === 'SF';
    return true;
  }

  // Scouting fog: ± rating points of error on hidden ratings
  function scoutingError(c) { return c ? Math.max(1, Math.round(13 - c.attributes.talentEval / 9)) : 8; }

  /**
   * Bench order for playing time: veteran bias moves trusted veterans up
   * and raw young players down. -> sort score (higher plays more)
   */
  function minutesScore(c, p) {
    var vb = c ? (c.attributes.veteranBias - 50) / 10 : 0;   // -5..+5
    var adj = p.age >= 30 ? vb : p.age <= 23 ? -vb : 0;
    return p.overall + adj;
  }

  /**
   * Morale: how the head coach handles this player. -> { impact, detail } | null
   */
  function moraleFactor(c, player, ctx) {
    if (!c) return null;
    var a = c.attributes, impact = 0, notes = [];
    var star = player.overall >= 80;
    if (star) {
      var e = (a.ego - 50) / 10;                 // -5..+5
      impact += e;
      notes.push(e >= 1.5 ? 'Coach ' + c.lastName + ' keeps the stars bought in.' : e <= -1.5 ? 'Clashes with Coach ' + c.lastName + ' over touches.' : 'A workable relationship with the coach.');
    }
    var vol = player.traits ? player.traits.volatility : 50;
    if (a.discipline >= 78 && vol >= 65) { impact -= (a.discipline - 75) / 5 + 1; notes.push('Chafes under a strict, disciplined coach.'); }
    else if (a.discipline >= 70 && player.personality === 'professional') { impact += 1; notes.push('Respects the coach’s structure.'); }
    else if (a.discipline <= 30 && player.personality === 'easygoing') { impact += 1; notes.push('Enjoys the relaxed environment.'); }
    var young = player.age <= 23 && player.potential - player.overall >= 8;
    if (young && a.veteranBias >= 70) { impact -= 2; notes.push('Coach favors veterans over young players.'); }
    if (player.age >= 30 && a.veteranBias >= 70) { impact += 1.5; notes.push('The coach trusts veterans.'); }
    // Groomed Successor: the players' loyalty to the previous coach carries over
    if (c.inheritedLoyalty) { impact += c.inheritedLoyalty; notes.push(c.inheritedLoyalty > 0 ? 'Loyalty to the old staff carries over to Coach ' + c.lastName + '.' : 'Resentment from the old regime lingers.'); }
    if (!notes.length) return null;
    return { impact: Math.round(impact * 10) / 10, detail: notes.join(' ') };
  }

  // Losing streaks: star management softens the blow (multiplier)
  function streakBuffer(c, player) {
    if (!c || player.overall < 80) return 1;
    return clamp(1.3 - c.attributes.ego / 125, 0.5, 1.3);
  }

  var POS_NAMES = { PG: 'point guard', SG: 'shooting guard', SF: 'small forward', PF: 'power forward', C: 'center' };
  /**
   * What the coach is pushing the GM for, if anything (front office
   * influence). Based on the actual roster. -> { level, text } | null
   */
  function lobbying(save, teamId) {
    var c = forTeam(save, teamId);
    if (!c || c.attributes.frontOffice < 55) return null;
    var lineup = (save.lineups || {})[teamId] || {};
    var byId = {};
    (save.players || []).forEach(function (p) { byId[p.id] = p; });
    var weakest = Object.keys(lineup).map(function (pos) { return { pos: pos, p: byId[lineup[pos]] }; })
      .filter(function (x) { return x.p; }).sort(function (x, y) { return x.p.overall - y.p.overall; })[0];
    if (!weakest) return null;
    var loud = c.attributes.frontOffice >= 75;
    var wantsVet = c.attributes.veteranBias >= 60;
    var text = (loud ? 'Coach ' + c.lastName + ' is pushing hard' : 'Coach ' + c.lastName + ' would like you') + ' to ' +
      (wantsVet ? 'trade for a proven veteran ' : 'upgrade at ') + POS_NAMES[weakest.pos] +
      (wantsVet ? ' and avoid drafting raw prospects.' : '.');
    return { level: loud ? 'loud' : 'mild', text: text, position: weakest.pos };
  }

  function styleLabel(key, v) {
    if (key === 'pace') return v >= 75 ? 'Run-and-gun' : v >= 58 ? 'Up-tempo' : v >= 42 ? 'Balanced' : v >= 25 ? 'Deliberate' : 'Grind-it-out';
    if (key === 'rotation') return rotationSize({ attributes: { rotation: v } }) + '-player rotation';
    if (key === 'discipline') return v >= 78 ? 'Strict' : v >= 55 ? 'Structured' : v >= 35 ? 'Relaxed' : 'Hands-off';
    if (key === 'veteranBias') return v >= 70 ? 'Trusts veterans' : v >= 45 ? 'Balanced' : 'Plays the kids';
    if (key === 'frontOffice') return v >= 75 ? 'Lobbies loudly' : v >= 55 ? 'Makes requests' : 'Stays in their lane';
    return '';
  }
  // One-line identity for the roster tab
  function summary(c) {
    var a = c.attributes;
    var parts = [styleLabel('pace', a.pace)];
    if (a.defense - a.offense >= 8) parts.push('defense-first'); else if (a.offense - a.defense >= 8) parts.push('offense-first');
    parts.push(rotationSize(c) + '-player rotation');
    return parts.join(' · ');
  }

  /* --- validation ----------------------------------------------------------------- */

  function isValid(save) {
    var s = save.coaches;
    if (s === undefined) return true;
    if (!s || typeof s.items !== 'object' || typeof s.byTeam !== 'object') return false;
    var ok = Object.keys(s.items).every(function (id) {
      var c = s.items[id];
      return c && c.id === id && typeof c.firstName === 'string' && typeof c.lastName === 'string' && Season.isValidDate(c.birthDate) &&
        (c.status === 'employed' || c.status === 'available' || c.status === 'deceased') && c.attributes &&
        KEYS.every(function (k) { return Number.isInteger(c.attributes[k]) && c.attributes[k] >= 1 && c.attributes[k] <= 100; }) &&
        SPECIALTIES[c.specialty] && Array.isArray(c.relatives) && Array.isArray(c.career) && Array.isArray(c.asExecutive) &&
        (c.asPlayer === null || typeof c.asPlayer === 'object');
    });
    return ok && Object.keys(s.byTeam).every(function (t) { var c = s.items[s.byTeam[t]]; return c && c.teamId === t && c.status === 'employed'; });
  }

  return {
    VERSION: VERSION, ATTRIBUTES: ATTRIBUTES, KEYS: KEYS, GROUPS: GROUPS, SPECIALTIES: SPECIALTIES,
    ensure: ensure, newCoachRecord: newCoach, get: get, forTeam: forTeam, available: available, overall: overall, fullName: fullName,
    coachingInterest: coachingInterest, considerCoaching: considerCoaching, hire: hire,
    gameModifiers: gameModifiers, rotationSize: rotationSize, offenseSystem: offenseSystem, defenseSystem: defenseSystem, zoneDefense: zoneDefense, fullCourtPress: fullCourtPress, boxAndOne: boxAndOne, lateGame: lateGame, garbageTime: garbageTime, timeoutAggression: timeoutAggression, progressionMultiplier: progressionMultiplier,
    scoutingError: scoutingError, minutesScore: minutesScore, moraleFactor: moraleFactor, streakBuffer: streakBuffer,
    lobbying: lobbying, styleLabel: styleLabel, summary: summary, isValid: isValid
  };
});
