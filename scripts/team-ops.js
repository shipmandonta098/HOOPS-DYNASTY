/* ==========================================================================
   HOOPS DYNASTY — team operations: the Lead Scout, the Head Trainer and the
   operational budget (Scouting, Facilities, Medical). No DOM.
   Every franchise has both staff jobs and the three budgets; the user runs
   theirs from the GM Office, CPU teams run themselves.

   Stored in save.teamOps:
     { version, seed, nextId,
       staff: { [id]: Staff },                 hired, available and departed staff
       teams: { [teamId]: { scout: id|null, trainer: id|null,
                            budget: { scouting, facilities, medical } } },   levels 1–5
       pool: { scout: [id], trainer: [id] },   candidates (refreshed each season)
       log: [ { date, teamId, text } ] }       the user's staff and budget moves (newest last)
     Staff = { id, role: 'scout'|'trainer', firstName, lastName, suffix, nameOrder, gender, age,
               nationality, portrait, rating (40–95), trait, salary,
               contract: { startSeason, endSeason } | null, teamId | null, agedIn (season) }
     Each new season staff age a year; fired staff leave the league; the pool keeps its best
     CONFIG.poolMax candidates under CONFIG.retireAge.

   EFFECTS (CONFIG.effects; every one is a real input to the simulation)
   Medical index M = 55% the trainer's rating, 45% the medical budget (0..1; no trainer counts
   as a rating of 30):
     · injury risk in games (engine version 15: a per-team factor in the game snapshot, so
       finished games replay unchanged) and in practice (HDInjuries.practiceDay):
       ×(1.16 − 0.27 M), Injury Prevention trait ×0.94
     · days out for a new injury (HDInjuries: game and practice, not season-ending ones):
       ×(1.13 − 0.20 M), Rehab Specialist ×0.92
   Facilities index F = the facilities budget (0..1):
     · overnight energy recovery (HDEnergy.recover) ×(0.94 + 0.10 F), Load Management +0.03
   Scouting index S = 60% the scout's rating, 40% the scouting budget:
     · how far off a team's read of a draft prospect is: OVR error sd = 7 − 5.5 S (POT ×1.4),
       Analytics ×0.75 on OVR, Upside Hunter ×0.75 on POT, Global Network ×0.7 for
       prospects from outside the US. The error is fixed per team and prospect (seeded) and
       changes only when the scouting staff or budget does. CPU teams draft on their own read
       (HDDraft.choose); your Big Board shows yours; true ratings appear once a player is drafted.
   Centred so the league as a whole stays at the calibrated NBA injury rates (CPU budgets run a
   little above Standard): the league-average factors are about 1; good staff and budgets beat it.

   BUDGET: each category is a level 1–5 (Minimal, Low, Standard, High, Elite) with an annual
   cost (CONFIG.costs, scaled to the salary cap like every finance number), booked with the
   monthly expenses as "Front office & operations" (the existing operations figure already pays
   for Standard budgets, so only the difference from Standard is booked: the league's finances
   are unchanged at Standard); staff salaries go to "Coaching & support staff".
   The owner sets how high you may go: the cap per category follows owner approval
   (CONFIG.capByApproval: 75+ → Elite, 55+ → High, 35+ → Standard, below → Low). Approval
   comes from results and mandates (HDGMOffice), so meeting them unlocks budget; at each new
   season a budget above the cap is cut back to it. CPU budgets follow the owner's spending.

   FRANCHISE BUDGETS RULE (HDFinancialRules budgets, save.league.rules.budgets): 'off' runs every
   team at Standard in all three categories, for the sim effects and the cost, and setBudget
   refuses ('budgets-off'). The stored levels are kept, so turning budgets back on restores them.
   Staff, their salaries and their effects are unchanged either way.

   STAFF: contracts of 3 seasons. Hiring a candidate replaces the current holder (fired);
   firing pays the rest of the contract at once (a staff expense). In the final season a
   contract can be extended 2 seasons (+5%). At each new season expired staff leave (CPU teams
   re-sign the good ones and replace the rest from the pool), and the pool tops up.
     HDTeamOps.ensure(save) / isValid(store)
     HDTeamOps.of(save, teamId)            -> { scout, trainer, budget, cap, costs, effects }
     HDTeamOps.effects(save, teamId)       -> { medical, facilities, scouting, injuryRisk, recovery, energy, sdOvr, sdPot }
     HDTeamOps.injuryRisk / recoveryFactor / energyFactor (save, teamId)
     HDTeamOps.scouted(save, teamId, prospect) -> { overall, potential, sdOvr, sdPot }
     HDTeamOps.candidates(save, role)      HDTeamOps.hire(save, staffId)   HDTeamOps.fire(save, role)
     HDTeamOps.extend(save, role)          HDTeamOps.setBudget(save, category, level)
     HDTeamOps.staffPayroll(save, teamId)  HDTeamOps.budgetCost(save, teamId)   (annual)
     HDTeamOps.onNewSeason(save)
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? { R: require('./random.js'), Identity: require('./player-identity.js'), Portraits: require('./portraits.js'), Season: require('./season.js'), Personnel: require('./personnel.js') }
      : { R: root.HDRandom, Identity: root.HDPlayerIdentity, Portraits: root.HDPortraits, Season: root.HDSeason, Personnel: root.HDPersonnel };
  });
  if (node) module.exports = api;
  else root.HDTeamOps = api;
})(typeof self !== 'undefined' ? self : this, function (depsFn) {
  'use strict';

  var cachedDeps = null;
  function Ctl() { return typeof HDControl !== 'undefined' ? HDControl : require('./control.js'); }
  function deps() { return cachedDeps || (cachedDeps = depsFn()); }

  var VERSION = 1;
  var ROLES = ['scout', 'trainer'];
  var ROLE_LABELS = { scout: 'Lead Scout', trainer: 'Head Trainer' };
  var CATEGORIES = ['scouting', 'facilities', 'medical'];
  var CATEGORY_LABELS = { scouting: 'Scouting', facilities: 'Facilities', medical: 'Medical' };
  var LEVELS = ['Minimal', 'Low', 'Standard', 'High', 'Elite'];
  var TRAITS = {
    scout: {
      analytics: { label: 'Analytics', effect: 'Reads a prospect’s current ability more precisely (OVR error ×0.75).' },
      upside: { label: 'Upside Hunter', effect: 'Reads a prospect’s ceiling more precisely (POT error ×0.75).' },
      global: { label: 'Global Network', effect: 'Sharper reads on prospects from outside the US (error ×0.7).' }
    },
    trainer: {
      prevention: { label: 'Injury Prevention', effect: 'Fewer injuries in games and practice (risk ×0.94).' },
      rehab: { label: 'Rehab Specialist', effect: 'Faster returns from new injuries (days out ×0.92).' },
      load: { label: 'Load Management', effect: 'Better overnight recovery (+3% energy recovery).' }
    }
  };
  var CONFIG = {
    contractYears: 3, extendYears: 2, extendRaise: 1.05, poolSize: 8, poolMax: 16, retireAge: 72, logKeep: 60,
    rating: { mean: 62, sd: 12, min: 40, max: 95, vacant: 30 },
    // annual salary: base + per rating point above 40 (dollars, before the cap scale)
    salary: { base: 350000, perPoint: 35000, round: 25000 },
    // annual cost per level 1–5 (dollars, before the cap scale)
    costs: { scouting: [1000000, 2000000, 3500000, 5500000, 8000000], facilities: [2000000, 4000000, 7000000, 11000000, 16000000],
      medical: [1500000, 3000000, 5000000, 8000000, 12000000] },
    defaultLevel: 3,
    capByApproval: [[75, 5], [55, 4], [35, 3], [0, 2]],
    // CPU teams: the owner's spending trait (0–100) sets every budget level
    cpuLevelBySpending: [[80, 5], [60, 4], [35, 3], [0, 2]],
    cpuKeepRating: 55,                     // a CPU team re-signs staff rated this or better
    effects: {
      medicalWeights: [0.55, 0.45], injury: [1.16, 0.27], recovery: [1.13, 0.20],
      energy: [0.94, 0.10], loadBonus: 0.03, prevention: 0.94, rehab: 0.92,
      scoutingWeights: [0.6, 0.4], sd: [7, 5.5], potSd: 1.4, analytics: 0.75, upside: 0.75, global: 0.7
    },
    baseCap: 141000000
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function today(save) { return save.calendar.currentDate; }
  function Y(save) { return save.calendar.seasonYear; }
  function scale(save) { var c = save.finances && save.finances.config && save.finances.config.salaryCap; return c > 0 ? c / CONFIG.baseCap : 1; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function ownerOf(save, teamId) { return (save.owners || []).filter(function (o) { return o.teamId === teamId; })[0] || null; }
  function fullName(s) { var I = deps().Identity; return s ? (I && I.fullName ? I.fullName(s) : s.firstName + ' ' + s.lastName) : null; }
  function seasonLabel(y) { var S = deps().Season; return S && S.label ? S.label(y) : String(y); }
  function seedOf(save) { return String(deps().R.seedOf(save)); }

  /* --- store --------------------------------------------------------------------------------- */

  function salaryFor(save, rating) {
    var S = CONFIG.salary, v = (S.base + Math.max(0, rating - 40) * S.perPoint) * scale(save);
    return Math.round(v / S.round) * S.round;
  }
  function newStaff(save, role, salt) {
    var st = save.teamOps, id = 'staff-' + (st.nextId++), r = deps().R.rng('team-ops:' + st.seed + ':' + id + ':' + salt);
    var C = CONFIG.rating, rating = Math.round(clamp(C.mean + r.normal() * C.sd, C.min, C.max));
    var age = r.int(30, 66), gender = deps().Personnel.genderFor(r, deps().Personnel.share(save.league && save.league.rules, 'coaches'));   // staff follow the Coaches setting
    var idn = deps().Identity.generateIdentity({ id: id, age: age, gender: gender }, seedOf(save) + ':staff', { usShare: 0.8 });
    var P = deps().Portraits;
    return {
      id: id, role: role, firstName: idn.firstName, lastName: idn.lastName, suffix: idn.suffix || null, nameOrder: idn.nameOrder || null,
      gender: gender, age: age, nationality: idn.nationality || null,
      portrait: P && P.generate ? P.generate('staff:' + seedOf(save) + ':' + id, { older: age >= 45, female: gender === 'F' }) : null,
      rating: rating, trait: r.pick(Object.keys(TRAITS[role])), salary: salaryFor(save, rating), contract: null, teamId: null, agedIn: Y(save)
    };
  }
  function sign(save, s, teamId, years) {
    s.teamId = teamId;
    s.contract = { startSeason: Y(save), endSeason: Y(save) + (years || CONFIG.contractYears) - 1 };
    s.salary = salaryFor(save, s.rating);
  }
  function levelFrom(table, v) { for (var i = 0; i < table.length; i++) if (v >= table[i][0]) return table[i][1]; return table[table.length - 1][1]; }
  function cpuLevel(save, teamId) { var o = ownerOf(save, teamId), sp = o && o.traits && typeof o.traits.spending === 'number' ? o.traits.spending : 50; return levelFrom(CONFIG.cpuLevelBySpending, sp); }

  function ensure(save) {
    if (!save.teamOps || typeof save.teamOps !== 'object') {
      save.teamOps = { version: VERSION, seed: deps().R.hash('team-ops:' + seedOf(save)).toString(36), nextId: 1, staff: {}, teams: {}, pool: { scout: [], trainer: [] }, log: [] };
    }
    var st = save.teamOps;
    (save.teams || []).forEach(function (t) {
      if (st.teams[t.id]) return;
      var rec = st.teams[t.id] = { scout: null, trainer: null, budget: {} };
      var lv = t.id === save.userTeamId ? CONFIG.defaultLevel : cpuLevel(save, t.id);
      CATEGORIES.forEach(function (c) { rec.budget[c] = lv; });
      ROLES.forEach(function (role) {
        var s = newStaff(save, role, t.id);
        st.staff[s.id] = s;
        sign(save, s, t.id, 1 + deps().R.rng('team-ops:len:' + st.seed + ':' + s.id).int(0, 2));     // staggered expiries
        rec[role] = s.id;
      });
    });
    topUpPool(save);
    return st;
  }
  function topUpPool(save) {
    var st = save.teamOps;
    ROLES.forEach(function (role) {
      st.pool[role] = st.pool[role].filter(function (id) { var s = st.staff[id]; return s && !s.teamId; });
      // keep the pool bounded: retirees and the weakest extra candidates leave the league
      var keep = st.pool[role].map(function (id) { return st.staff[id]; }).filter(function (s) { return s.age < CONFIG.retireAge; })
        .sort(function (a, b) { return b.rating - a.rating || (a.id < b.id ? -1 : 1); }).slice(0, CONFIG.poolMax).map(function (s) { return s.id; });
      st.pool[role].forEach(function (id) { if (keep.indexOf(id) === -1) delete st.staff[id]; });
      st.pool[role] = st.pool[role].filter(function (id) { return keep.indexOf(id) !== -1; });
      while (st.pool[role].length < CONFIG.poolSize) {
        var s = newStaff(save, role, 'pool:' + Y(save));
        st.staff[s.id] = s; st.pool[role].push(s.id);
      }
    });
  }
  function isValid(st) {
    if (!st || typeof st !== 'object' || st.version !== VERSION || !st.staff || !st.teams || !st.pool || !Array.isArray(st.log)) return false;
    var okStaff = Object.keys(st.staff).every(function (id) {
      var s = st.staff[id];
      return s && s.id === id && ROLES.indexOf(s.role) !== -1 && typeof s.rating === 'number' && TRAITS[s.role][s.trait] && s.salary >= 0;
    });
    var okTeams = Object.keys(st.teams).every(function (t) {
      var x = st.teams[t];
      return x && x.budget && CATEGORIES.every(function (c) { return Number.isInteger(x.budget[c]) && x.budget[c] >= 1 && x.budget[c] <= 5; }) &&
        ROLES.every(function (r) { return x[r] === null || (st.staff[x[r]] && st.staff[x[r]].role === r); });
    });
    return okStaff && okTeams && ROLES.every(function (r) { return Array.isArray(st.pool[r]); });
  }

  /* --- reading --------------------------------------------------------------------------------- */

  function rec(save, teamId) { var st = save.teamOps; return st && st.teams[teamId] || null; }
  function budgetsOn(save) { return !(save.league && save.league.rules && save.league.rules.budgets === 'off'); }
  var STANDARD = { scouting: 3, facilities: 3, medical: 3 };
  // the budget levels in force (Standard everywhere when the league has budgets off)
  function levels(save, teamId) { var r = rec(save, teamId); return r && budgetsOn(save) ? r.budget : STANDARD; }
  function holder(save, teamId, role) { var r = rec(save, teamId), id = r && r[role]; return id ? save.teamOps.staff[id] || null : null; }
  function view(s) { return s ? Object.assign({ name: fullName(s), traitLabel: TRAITS[s.role][s.trait].label, traitEffect: TRAITS[s.role][s.trait].effect }, s) : null; }

  function effects(save, teamId) {
    var E = CONFIG.effects, b = levels(save, teamId);
    var tr = holder(save, teamId, 'trainer'), sc = holder(save, teamId, 'scout');
    function norm(rating) { return clamp(((rating == null ? CONFIG.rating.vacant : rating) - 35) / 60, 0, 1); }
    var lvl = function (c) { return (b[c] - 1) / 4; };
    var M = E.medicalWeights[0] * norm(tr && tr.rating) + E.medicalWeights[1] * lvl('medical');
    var F = lvl('facilities');
    var S = E.scoutingWeights[0] * norm(sc && sc.rating) + E.scoutingWeights[1] * lvl('scouting');
    var injury = (E.injury[0] - E.injury[1] * M) * (tr && tr.trait === 'prevention' ? E.prevention : 1);
    var recovery = (E.recovery[0] - E.recovery[1] * M) * (tr && tr.trait === 'rehab' ? E.rehab : 1);
    var energy = E.energy[0] + E.energy[1] * F + (tr && tr.trait === 'load' ? E.loadBonus : 0);
    var sd = E.sd[0] - E.sd[1] * S;
    return { medical: M, facilities: F, scouting: S, injuryRisk: injury, recovery: recovery, energy: energy,
      sdOvr: sd * (sc && sc.trait === 'analytics' ? E.analytics : 1), sdPot: sd * E.potSd * (sc && sc.trait === 'upside' ? E.upside : 1),
      globalScout: !!(sc && sc.trait === 'global') };
  }
  function injuryRisk(save, teamId) { return save.teamOps && teamId ? effects(save, teamId).injuryRisk : 1; }
  function recoveryFactor(save, teamId) { return save.teamOps && teamId ? effects(save, teamId).recovery : 1; }
  function energyFactor(save, teamId) { return save.teamOps && teamId ? effects(save, teamId).energy : 1; }

  // a fixed standard-normal draw per team, prospect and rating
  function z(save, teamId, pid, k) {
    var r = deps().R.rng('scout:' + save.teamOps.seed + ':' + teamId + ':' + pid + ':' + k);
    var u1 = Math.max(1e-9, r.next()), u2 = r.next();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
  function scouted(save, teamId, p) {
    if (!save.teamOps || !teamId || !p) return { overall: p ? p.overall : null, potential: p ? p.potential : null, sdOvr: 0, sdPot: 0 };
    var e = effects(save, teamId), intl = p.nationality && p.nationality !== 'US', g = intl && e.globalScout ? CONFIG.effects.global : 1;
    var sdO = e.sdOvr * g, sdP = e.sdPot * g;
    var o = Math.round(clamp(p.overall + z(save, teamId, p.id, 'ovr') * sdO, 25, 99));
    var pt = Math.round(clamp(p.potential + z(save, teamId, p.id, 'pot') * sdP, o, 99));
    return { overall: o, potential: pt, sdOvr: sdO, sdPot: sdP };
  }

  function staffPayroll(save, teamId) {
    var t = 0;
    ROLES.forEach(function (role) { var s = holder(save, teamId, role); if (s) t += s.salary; });
    return t;
  }
  function levelCost(save, c, level) { return Math.round(CONFIG.costs[c][level - 1] * scale(save)); }
  function budgetCost(save, teamId) {
    var r = rec(save, teamId), out = { total: 0 };
    if (!r) return out;
    var b = levels(save, teamId);
    CATEGORIES.forEach(function (c) { out[c] = levelCost(save, c, b[c]); out.total += out[c]; });
    return out;
  }
  function standardBudgetCost(save) { return CATEGORIES.reduce(function (t, c) { return t + levelCost(save, c, CONFIG.defaultLevel); }, 0); }
  function approvalOf(save, teamId) { var o = ownerOf(save, teamId); return o && typeof o.confidence === 'number' ? o.confidence : 50; }
  function cap(save, teamId) { return teamId === save.userTeamId ? levelFrom(CONFIG.capByApproval, approvalOf(save, teamId)) : 5; }

  function of(save, teamId) {
    var r = rec(save, teamId);
    if (!r) return null;
    return { scout: view(holder(save, teamId, 'scout')), trainer: view(holder(save, teamId, 'trainer')), budget: Object.assign({}, levels(save, teamId)), budgetsOn: budgetsOn(save), cap: cap(save, teamId),
      approval: approvalOf(save, teamId), staffPayroll: staffPayroll(save, teamId), budgetCost: budgetCost(save, teamId), effects: effects(save, teamId) };
  }
  function candidates(save, role) {
    var st = save.teamOps;
    return (st && st.pool[role] || []).map(function (id) { return st.staff[id]; }).filter(function (s) { return s && !s.teamId; })
      .map(view).sort(function (a, b) { return b.rating - a.rating || (a.id < b.id ? -1 : 1); });
  }
  function log(save, teamId, text) {
    var st = save.teamOps;
    st.log.push({ date: today(save), teamId: teamId, text: text });
    if (st.log.length > CONFIG.logKeep) st.log.splice(0, st.log.length - CONFIG.logKeep);
  }

  /* --- money ------------------------------------------------------------------------------------ */

  // seasons left on a deal, counting the current one in proportion to the regular season not yet played
  function remaining(save, s) {
    if (!s || !s.contract) return 0;
    var left = s.contract.endSeason - Y(save), part = 1;
    var sea = save.schedule && save.schedule.seasons && save.schedule.seasons[Y(save)];
    if (sea && sea.games && sea.games.length) {
      var reg = sea.games.filter(function (g) { return g.phase === 'regular' && g.status !== 'canceled'; });
      if (reg.length) part = reg.filter(function (g) { return g.status !== 'final'; }).length / reg.length;
    }
    return Math.round(s.salary * (Math.max(0, left) + part));
  }
  function bookExpense(save, teamId, amount) {
    var FF = typeof module === 'object' && module.exports ? require('./franchise-finance.js') : (typeof self !== 'undefined' ? self.HDFranchiseFinance : null);
    if (FF && FF.bookExpense && save.finances) FF.bookExpense(save, teamId, 'staff', amount);
  }

  /* --- the user's moves ------------------------------------------------------------------------- */

  function release(save, teamId, role, why) {
    var s = holder(save, teamId, role);
    if (!s) return 0;
    var owed = why === 'fired' ? remaining(save, s) : 0;
    if (owed > 0) bookExpense(save, teamId, owed);
    s.teamId = null; s.contract = null;
    rec(save, teamId)[role] = null;
    return owed;
  }
  function hire(save, staffId, teamId) {
    teamId = teamId || save.userTeamId;
    var st = save.teamOps, s = st && st.staff[staffId];
    if (!s || s.teamId) return { ok: false, reason: 'not-available' };
    if (st.pool[s.role].indexOf(staffId) === -1) return { ok: false, reason: 'not-a-candidate' };
    var prev = holder(save, teamId, s.role), owed = release(save, teamId, s.role, 'fired');
    sign(save, s, teamId);
    rec(save, teamId)[s.role] = s.id;
    st.pool[s.role] = st.pool[s.role].filter(function (id) { return id !== staffId; });
    if (teamId === save.userTeamId) log(save, teamId, 'Hired ' + fullName(s) + ' as ' + ROLE_LABELS[s.role] + (prev ? ', replacing ' + fullName(prev) : '') + '.');
    return { ok: true, staff: view(s), replaced: prev ? view(prev) : null, owed: owed };
  }
  function fire(save, role, teamId) {
    teamId = teamId || save.userTeamId;
    var s = holder(save, teamId, role);
    if (!s) return { ok: false, reason: 'vacant' };
    var owed = release(save, teamId, role, 'fired');
    if (teamId === save.userTeamId) log(save, teamId, 'Fired ' + ROLE_LABELS[role] + ' ' + fullName(s) + (owed ? ' (rest of the contract paid)' : '') + '.');
    return { ok: true, owed: owed, staff: view(s) };
  }
  function canExtend(save, teamId, role) { var s = holder(save, teamId, role); return !!(s && s.contract && s.contract.endSeason === Y(save)); }
  function extend(save, role, teamId) {
    teamId = teamId || save.userTeamId;
    if (!canExtend(save, teamId, role)) return { ok: false, reason: 'not-final-season' };
    var s = holder(save, teamId, role);
    s.contract.endSeason += CONFIG.extendYears;
    s.salary = Math.round(s.salary * CONFIG.extendRaise / CONFIG.salary.round) * CONFIG.salary.round;
    if (teamId === save.userTeamId) log(save, teamId, 'Extended ' + fullName(s) + ' through ' + seasonLabel(s.contract.endSeason) + '.');
    return { ok: true, staff: view(s) };
  }
  function setBudget(save, category, level, teamId) {
    teamId = teamId || save.userTeamId;
    var r = rec(save, teamId);
    if (!r || CATEGORIES.indexOf(category) === -1 || !Number.isInteger(level) || level < 1 || level > 5) return { ok: false, reason: 'invalid' };
    if (!budgetsOn(save)) return { ok: false, reason: 'budgets-off' };
    var c = cap(save, teamId);
    if (level > c && level > r.budget[category]) return { ok: false, reason: 'owner-cap', cap: c };
    if (r.budget[category] === level) return { ok: true, changed: false };
    var from = r.budget[category];
    r.budget[category] = level;
    if (teamId === save.userTeamId) log(save, teamId, CATEGORY_LABELS[category] + ' budget ' + (level > from ? 'raised' : 'cut') + ' to ' + LEVELS[level - 1] + '.');
    return { ok: true, changed: true };
  }

  /* --- the new season ------------------------------------------------------------------------------ */

  function onNewSeason(save) {
    var st = ensure(save), out = { left: [], cut: [] };
    var pooled = {};
    ROLES.forEach(function (role) { st.pool[role].forEach(function (id) { pooled[id] = true; }); });
    Object.keys(st.staff).forEach(function (id) {
      var s = st.staff[id];
      if (!s.teamId && !pooled[id]) { delete st.staff[id]; return; }        // fired staff leave the league
      if (s.agedIn !== Y(save)) { s.age++; s.agedIn = Y(save); }          // a year older, once per season
    });
    (save.teams || []).forEach(function (t) {
      var r = st.teams[t.id], user = Ctl().human(save, t.id);      // a delegated or frozen team's staff are handled by the AI
      ROLES.forEach(function (role) {
        var s = holder(save, t.id, role);
        if (s && s.contract && s.contract.endSeason < Y(save)) {
          if (!user && s.rating >= CONFIG.cpuKeepRating) { s.contract = { startSeason: Y(save), endSeason: Y(save) + CONFIG.extendYears - 1 }; s.salary = Math.round(s.salary * CONFIG.extendRaise / CONFIG.salary.round) * CONFIG.salary.round; return; }
          release(save, t.id, role, 'expired');
          st.pool[role].push(s.id);
          if (user) { out.left.push(view(s)); log(save, t.id, ROLE_LABELS[role] + ' ' + fullName(s) + ' left when the contract ran out.'); }
        }
        if (!user && !holder(save, t.id, role)) {
          var best = candidates(save, role)[0];
          if (best) hire(save, best.id, t.id);
        }
      });
      if (user) {
        var c = cap(save, t.id);
        CATEGORIES.forEach(function (k) {
          if (r.budget[k] > c) { out.cut.push({ category: k, from: r.budget[k], to: c }); log(save, t.id, 'The owner cut the ' + CATEGORY_LABELS[k] + ' budget to ' + LEVELS[c - 1] + '.'); r.budget[k] = c; }
        });
      } else { var lv = cpuLevel(save, t.id); CATEGORIES.forEach(function (k) { r.budget[k] = lv; }); }
    });
    topUpPool(save);
    return out;
  }

  return { VERSION: VERSION, ROLES: ROLES, ROLE_LABELS: ROLE_LABELS, CATEGORIES: CATEGORIES, CATEGORY_LABELS: CATEGORY_LABELS, LEVELS: LEVELS, TRAITS: TRAITS, CONFIG: CONFIG,
    ensure: ensure, isValid: isValid, of: of, effects: effects, injuryRisk: injuryRisk, recoveryFactor: recoveryFactor, energyFactor: energyFactor, scouted: scouted,
    candidates: candidates, hire: hire, fire: fire, extend: extend, canExtend: canExtend, setBudget: setBudget, cap: cap,
    staffPayroll: staffPayroll, budgetCost: budgetCost, levelCost: levelCost, standardBudgetCost: standardBudgetCost, budgetsOn: budgetsOn, remaining: remaining, onNewSeason: onNewSeason };
});
