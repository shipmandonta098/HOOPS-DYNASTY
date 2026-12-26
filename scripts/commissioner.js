/* ==========================================================================
   HOOPS DYNASTY — Commissioner Mode (model: no DOM)

   An optional administrative sandbox, saved per dynasty, off by default. It
   adds controls to existing screens; it is not a separate game mode.

   STORE  save.commissioner = {
            version, enabled,
            log: [entry], seq,            // every administrative action, oldest first
          }
          entry = { id 'cm-<n>', seq, date, seasonYear, type, text,
                    playerIds[], teamIds[], changes[{ key, label, before, after }],
                    undo: { kind, ... } | null, after: stamp, undone?: { date } }
   Disabling hides the controls and restores the normal restrictions; nothing
   already changed is reversed, and the log stays readable. Every mutating
   call refuses while the mode is off (callers are the commissioner UI only:
   no AI path calls this module, so CPU teams never gain these privileges).

   ACTIVITY LOG  text reads like "Commissioner edited Derrick Faison's overall
   rating from 70 to 82." Filters: season, action type, player, team. The
   public News Feed never mentions commissioner actions: anything the league
   reports (an injury, a recovery) reads as it naturally would.

   UNDO  only recent actions, newest first, and only while nothing has happened
   since: the stamp taken right after the action (date, completed games,
   transactions, log length) must still match the save. Once a game is played,
   a transaction recorded or the calendar moves, the action is final. Undo is
   itself logged ("Commissioner undid: ...") and needs the mode on.

   PLAYER EDITS  editPlayer(save, id, changes) for anyone in the current pool
   (rostered players, free agents, retired players, draft prospects):
     biography   firstName, lastName, suffix, gender, birthDate (age follows,
                 via HDSeason.ageOn), nationality, birthCity, birthRegion,
                 birthCountry, college
     physical    heightIn (60–96), weightLb (120–350), position, jerseyNumber
                 (0–99, unique on the team, never a number the franchise
                 retired unless the player already wears it)
     ratings     attributes (0–100 each), potential (≥ the new overall, ≤ 100);
                 overall is ALWAYS recomputed with the existing formula
                 (HDPlayerRatings.overallFromAttributes): never typed in
     tendencies  0–100 each
     personality personality type, traits, mental attributes (0–100)
     condition   morale, energy (0–100; both keep moving day to day as usual:
                 morale drifts toward what the player's situation warrants)
     career      experience (0–30 seasons)
   Names stay unique across the league's people. healInjury / assignInjury
   use the injury model's own record (HDInjuries.add path, source
   'commissioner'), so availability, lineups and the injury report follow.

   API  enabled, ensure, setEnabled, editPlayer, healInjury, assignInjury,
        log(filter), types, canUndo, undo, find, isValid, TYPES, LIMITS
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? function (n) { return require('./' + n + '.js'); } : null, root);
  if (node) module.exports = api;
  else root.HDCommissioner = api;
})(typeof self !== 'undefined' ? self : this, function (req, root) {
  'use strict';

  var VERSION = 1;
  var G = { season: 'HDSeason', 'player-ratings': 'HDPlayerRatings', 'player-attributes': 'HDPlayerAttributes', 'player-tendencies': 'HDTendencies',
    'player-mental': 'HDPlayerMental', morale: 'HDMorale', injuries: 'HDInjuries', jerseys: 'HDJerseys', roster: 'HDRoster', 'player-identity': 'HDPlayerIdentity' };
  var cache = {};
  function mod(n) {
    if (cache[n]) return cache[n];
    var m = req ? req(n) : root[G[n]];
    if (m) cache[n] = m;
    return m || null;
  }
  // nationalities live in data/
  function Nat() { return req ? require('../data/nationalities.js') : root.HDNationalities; }   // eslint-disable-line no-undef

  var TYPES = Object.freeze({
    mode: 'Commissioner Mode',
    'player-edit': 'Player edit',
    injury: 'Injury',
    undo: 'Undo'
  });
  var LIMITS = Object.freeze({ heightIn: [60, 96], weightLb: [120, 350], rating: [0, 100], experience: [0, 30], jersey: [0, 99], age: [15, 50] });
  var SUFFIXES = [null, 'Jr.', 'Sr.', 'II', 'III', 'IV', 'V'];
  var LABELS = {
    firstName: 'first name', lastName: 'last name', suffix: 'suffix', gender: 'gender', birthDate: 'date of birth', nationality: 'nationality',
    birthCity: 'hometown', birthRegion: 'home state / region', birthCountry: 'home country', college: 'college / previous team',
    heightIn: 'height', weightLb: 'weight', position: 'position', jerseyNumber: 'jersey number', overall: 'overall rating', potential: 'potential',
    personality: 'personality', morale: 'morale', energy: 'energy', experience: 'years of experience'
  };

  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function isInt(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }
  function inRange(n, r) { return isInt(n) && n >= r[0] && n <= r[1]; }
  function enabled(save) { return !!(save && save.commissioner && save.commissioner.enabled); }
  function ensure(save) {
    var c = save.commissioner;
    if (!c || typeof c !== 'object') c = save.commissioner = {};
    if (c.version == null) c.version = VERSION;
    if (typeof c.enabled !== 'boolean') c.enabled = false;
    if (!Array.isArray(c.log)) c.log = [];
    if (!isInt(c.seq)) c.seq = c.log.length;
    return c;
  }
  function isValid(c) {
    if (c === undefined) return true;
    if (!c || typeof c !== 'object' || typeof c.enabled !== 'boolean' || !Array.isArray(c.log)) return false;
    var ids = {};
    return c.log.every(function (e) {
      if (!e || typeof e.id !== 'string' || ids[e.id] || typeof e.type !== 'string' || typeof e.text !== 'string') return false;
      ids[e.id] = true;
      return Array.isArray(e.playerIds) && Array.isArray(e.teamIds) && Array.isArray(e.changes);
    });
  }

  /* --- people ------------------------------------------------------------ */
  var POOLS = ['players', 'freeAgents', 'retiredPlayers'];
  function pools(save) {
    var out = POOLS.map(function (k) { return { key: k, list: save[k] || [] }; });
    if (save.draft && Array.isArray(save.draft.prospects)) out.push({ key: 'prospects', list: save.draft.prospects });
    return out;
  }
  function locate(save, id) {
    var ps = pools(save);
    for (var i = 0; i < ps.length; i++) {
      for (var j = 0; j < ps[i].list.length; j++) if (ps[i].list[j].id === id) return { pool: ps[i].key, list: ps[i].list, index: j, p: ps[i].list[j] };
    }
    return null;
  }
  function find(save, id) { var l = locate(save, id); return l ? l.p : null; }
  function fullName(p) { var I = mod('player-identity'); return I && I.fullName ? I.fullName(p) : ((p.firstName || '') + ' ' + (p.lastName || '')).trim(); }
  function teamName(save, id) { var t = (save.teams || []).filter(function (x) { return x.id === id; })[0]; return t ? t.fullName : null; }

  /* --- log ----------------------------------------------------------------- */
  function completedGames(save) {
    var y = save.calendar.seasonYear, s = save.schedule && save.schedule.seasons && save.schedule.seasons[y];
    return s && Array.isArray(s.games) ? s.games.filter(function (g) { return g.status === 'final'; }).length : 0;
  }
  function stamp(save) {
    var c = ensure(save);
    return { date: save.calendar.currentDate, games: completedGames(save), tx: ((save.transactions && save.transactions.items) || []).length, log: c.log.length };
  }
  function sameStamp(a, b) { return !!a && !!b && a.date === b.date && a.games === b.games && a.tx === b.tx && a.log === b.log; }

  function record(save, e) {
    var c = ensure(save);
    c.seq += 1;
    var entry = {
      id: 'cm-' + c.seq, seq: c.seq, date: save.calendar.currentDate, seasonYear: save.calendar.seasonYear,
      type: e.type, text: e.text, playerIds: e.playerIds || [], teamIds: (e.teamIds || []).filter(Boolean),
      changes: e.changes || [], undo: e.undo || null
    };
    c.log.push(entry);
    entry.after = stamp(save);
    return entry;
  }

  function log(save, f) {
    f = f || {};
    var c = save.commissioner;
    return ((c && c.log) || []).filter(function (e) {
      if (f.seasonYear != null && f.seasonYear !== '' && e.seasonYear !== Number(f.seasonYear)) return false;
      if (f.type && e.type !== f.type) return false;
      if (f.playerId && e.playerIds.indexOf(f.playerId) === -1) return false;
      if (f.teamId && e.teamIds.indexOf(f.teamId) === -1) return false;
      return true;
    }).slice().reverse();
  }
  function types(save) {
    var seen = {};
    ((save.commissioner && save.commissioner.log) || []).forEach(function (e) { seen[e.type] = true; });
    return Object.keys(seen).map(function (k) { return { id: k, label: TYPES[k] || k }; });
  }

  /* --- mode ---------------------------------------------------------------- */
  function setEnabled(save, on) {
    var c = ensure(save);
    if (c.enabled === !!on) return { ok: true, changed: false };
    c.enabled = !!on;
    record(save, { type: 'mode', text: 'Commissioner Mode ' + (on ? 'enabled.' : 'disabled.'), changes: [{ key: 'enabled', label: 'Commissioner Mode', before: !on, after: !!on }] });
    return { ok: true, changed: true };
  }
  function refuse() { return { ok: false, errors: { _: 'Commissioner Mode is off.' } }; }

  /* --- player edits ---------------------------------------------------------- */
  function show(key, v) {
    if (v == null || v === '') return '—';
    if (key === 'heightIn') { var R = mod('roster'); return R && R.heightLabel ? R.heightLabel(v) : v + ' in'; }
    if (key === 'weightLb') return v + ' lb';
    if (key === 'gender') return v === 'F' ? 'female' : v === 'M' ? 'male' : String(v);
    if (key === 'birthDate') { var S = mod('season'); return S && S.formatDate ? S.formatDate(v, 'long') : v; }
    if (key === 'nationality' || key === 'birthCountry') { var N = Nat(); return N ? N.countryName(v) : v; }
    if (key === 'personality') { var M = mod('morale'); return M && M.PERSONALITIES[v] ? M.PERSONALITIES[v].label : v; }
    return String(v);
  }
  function text(s) { return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : s; }
  var NAME_RE = /^[\p{L}][\p{L}\p{M}'’.\- ]{0,29}$/u;

  /** Validate and apply changes to a copy of p. -> { errors, next, changes } */
  function prepare(save, p, ch, here) {
    var errors = {}, next = clone(p), changes = [];
    var PA = mod('player-attributes'), PT = mod('player-tendencies'), PM = mod('player-mental'), M = mod('morale'), PR = mod('player-ratings'), R = mod('roster');
    function set(key, v) { if (JSON.stringify(next[key]) !== JSON.stringify(v)) next[key] = v; }
    // biography
    ['firstName', 'lastName'].forEach(function (k) {
      if (ch[k] === undefined) return;
      var v = text(ch[k]);
      if (!v || !NAME_RE.test(v)) errors[k] = 'Use 1–30 letters (spaces, hyphens, apostrophes and periods allowed).';
      else set(k, v);
    });
    if (ch.suffix !== undefined) { var sf = ch.suffix || null; if (SUFFIXES.indexOf(sf) === -1) errors.suffix = 'Choose a listed suffix.'; else set('suffix', sf); }
    if (ch.gender !== undefined) { if (ch.gender !== 'M' && ch.gender !== 'F') errors.gender = 'Choose male or female.'; else set('gender', ch.gender); }
    if (ch.birthDate !== undefined) {
      var S = mod('season'), bd = ch.birthDate;
      var age = /^\d{4}-\d{2}-\d{2}$/.test(bd || '') && S.ageOn ? S.ageOn(bd, save.calendar.currentDate) : NaN;
      if (!isInt(age) || age < LIMITS.age[0] || age > LIMITS.age[1]) errors.birthDate = 'The player must be ' + LIMITS.age[0] + '–' + LIMITS.age[1] + ' years old today.';
      else { set('birthDate', bd); next.age = age; }
    }
    var N = Nat();
    ['nationality', 'birthCountry'].forEach(function (k) {
      if (ch[k] === undefined) return;
      if (!N || !N.isValidCode(ch[k])) errors[k] = 'Choose a country from the list.'; else set(k, ch[k]);
    });
    ['birthCity', 'birthRegion'].forEach(function (k) {
      if (ch[k] === undefined) return;
      var v = text(ch[k]);
      if (v && v.length > 40) errors[k] = 'Keep it to 40 characters.'; else set(k, v || null);
    });
    if (ch.college !== undefined) { var cv = text(ch.college); if (cv && cv.length > 60) errors.college = 'Keep it to 60 characters.'; else set('college', cv || null); }
    // physical
    if (ch.heightIn !== undefined) { if (!inRange(ch.heightIn, LIMITS.heightIn)) errors.heightIn = 'Height must be 5′0″–8′0″.'; else set('heightIn', ch.heightIn); }
    if (ch.weightLb !== undefined) { if (!inRange(ch.weightLb, LIMITS.weightLb)) errors.weightLb = 'Weight must be 120–350 lb.'; else set('weightLb', ch.weightLb); }
    if (ch.position !== undefined) { if (!R || R.POSITIONS.indexOf(ch.position) === -1) errors.position = 'Choose a position.'; else set('position', ch.position); }
    if (ch.jerseyNumber !== undefined && here === 'players') {
      var n = ch.jerseyNumber, J = mod('jerseys');
      if (!inRange(n, LIMITS.jersey)) errors.jerseyNumber = 'Jersey numbers are 0–99.';
      else if (n !== p.jerseyNumber && (save.players || []).some(function (q) { return q.teamId === p.teamId && q.id !== p.id && q.jerseyNumber === n; })) errors.jerseyNumber = 'A teammate already wears No. ' + n + '.';
      else if (n !== p.jerseyNumber && J && J.isRetired && J.isRetired(save, p.teamId, n)) errors.jerseyNumber = 'The franchise retired No. ' + n + '.';
      else set('jerseyNumber', n);
    }
    // ratings
    if (ch.attributes) {
      var at = Object.assign({}, next.attributes);
      (PA ? PA.KEYS : Object.keys(at)).forEach(function (k) {
        if (ch.attributes[k] === undefined) return;
        if (!inRange(ch.attributes[k], LIMITS.rating)) errors['attr.' + k] = 'Ratings are 0–100.'; else at[k] = ch.attributes[k];
      });
      next.attributes = at;
    }
    var newOverall = PR.overallFromAttributes(next.attributes, next.position, next.gender);
    if (newOverall != null) next.overall = newOverall;
    if (ch.potential !== undefined) {
      if (!inRange(ch.potential, LIMITS.rating)) errors.potential = 'Potential is 0–100.';
      else next.potential = ch.potential;
    }
    if (!errors.potential && next.potential < next.overall) errors.potential = 'Potential can’t be below the overall rating (' + next.overall + ').';
    if (ch.tendencies) {
      var td = Object.assign({}, next.tendencies);
      (PT ? PT.KEYS : Object.keys(td)).forEach(function (k) {
        if (ch.tendencies[k] === undefined) return;
        if (!inRange(ch.tendencies[k], LIMITS.rating)) errors['tend.' + k] = 'Tendencies are 0–100.'; else td[k] = ch.tendencies[k];
      });
      next.tendencies = td;
    }
    // personality
    if (ch.personality !== undefined) { if (!M || !M.PERSONALITIES[ch.personality]) errors.personality = 'Choose a personality.'; else set('personality', ch.personality); }
    [['traits', PM && PM.TRAIT_KEYS, 'trait.'], ['mental', PM && PM.MENTAL_KEYS, 'mental.']].forEach(function (g) {
      if (!ch[g[0]]) return;
      var o = Object.assign({}, next[g[0]]);
      (g[1] || Object.keys(o)).forEach(function (k) {
        if (ch[g[0]][k] === undefined) return;
        if (!inRange(ch[g[0]][k], LIMITS.rating)) errors[g[2] + k] = 'Use 0–100.'; else o[k] = ch[g[0]][k];
      });
      next[g[0]] = o;
    });
    // condition and career (rostered players and free agents)
    if (here === 'players' || here === 'freeAgents') {
      ['morale', 'energy'].forEach(function (k) {
        if (ch[k] === undefined) return;
        if (!inRange(ch[k], LIMITS.rating)) errors[k] = 'Use 0–100.';
        else { next.condition = Object.assign({}, next.condition); next.condition[k] = ch[k]; }
      });
      if (ch.experience !== undefined) { if (!inRange(ch.experience, LIMITS.experience)) errors.experience = 'Use 0–30 seasons.'; else set('experience', ch.experience); }
    }
    // names stay unique
    if (!errors.firstName && !errors.lastName && (next.firstName !== p.firstName || next.lastName !== p.lastName || next.suffix !== p.suffix)) {
      var nm = fullName(next).toLowerCase();
      var taken = pools(save).some(function (x) { return x.list.some(function (q) { return q.id !== p.id && fullName(q).toLowerCase() === nm; }); });
      if (taken) errors.lastName = 'Someone in the league already has that name.';
    }
    // the change list (what the log shows)
    ['firstName', 'lastName', 'suffix', 'gender', 'birthDate', 'nationality', 'birthCity', 'birthRegion', 'birthCountry', 'college', 'heightIn', 'weightLb', 'position', 'jerseyNumber', 'overall', 'potential', 'personality', 'experience'].forEach(function (k) {
      if (JSON.stringify(p[k]) !== JSON.stringify(next[k])) changes.push({ key: k, label: LABELS[k], before: p[k] == null ? null : p[k], after: next[k] == null ? null : next[k], shownBefore: show(k, p[k]), shownAfter: show(k, next[k]) });
    });
    [['attributes', PA && PA.ATTRIBUTES], ['tendencies', PT && PT.TENDENCIES], ['traits', PM && PM.TRAITS], ['mental', PM && PM.MENTAL]].forEach(function (g) {
      var a = p[g[0]] || {}, b = next[g[0]] || {}, defs = {};
      (g[1] || []).forEach(function (d) { defs[d.key] = d.label; });
      Object.keys(b).forEach(function (k) {
        if (a[k] !== b[k]) changes.push({ key: g[0] + '.' + k, label: (defs[k] || k).toLowerCase() + (g[0] === 'tendencies' ? ' tendency' : g[0] === 'attributes' ? ' rating' : ''), before: a[k], after: b[k], shownBefore: String(a[k]), shownAfter: String(b[k]) });
      });
    });
    ['morale', 'energy'].forEach(function (k) {
      var a = p.condition && p.condition[k], b = next.condition && next.condition[k];
      if (a !== b && b != null) changes.push({ key: k, label: LABELS[k], before: a == null ? null : a, after: b, shownBefore: a == null ? '—' : String(Math.round(a)), shownAfter: String(b) });
    });
    return { errors: errors, next: next, changes: changes };
  }

  function editText(name, changes) {
    var ov = changes.filter(function (c) { return c.key === 'overall'; })[0];
    var main = changes.length === 1 ? changes[0] : ov;
    var s = 'Commissioner edited ' + name + '’s ' + (main ? main.label + ' from ' + main.shownBefore + ' to ' + main.shownAfter : 'profile');
    var more = changes.length - (main ? 1 : 0);
    return s + (more > 0 ? ' (' + more + ' more ' + (more === 1 ? 'change' : 'changes') + ')' : '') + '.';
  }

  /** -> { ok, errors, entry, player } ; nothing changes on errors */
  function editPlayer(save, id, ch) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id);
    if (!at) return { ok: false, errors: { _: 'That player couldn’t be found.' } };
    var r = prepare(save, at.p, ch || {}, at.pool);
    if (Object.keys(r.errors).length) return { ok: false, errors: r.errors };
    if (!r.changes.length) return { ok: true, entry: null, player: at.p, unchanged: true };
    var before = clone(at.p);
    at.list[at.index] = r.next;
    var name = fullName(before);
    var entry = record(save, { type: 'player-edit', text: editText(name, r.changes), playerIds: [id], teamIds: [before.teamId], changes: r.changes,
      undo: { kind: 'player', pool: at.pool, id: id, before: before } });
    return { ok: true, entry: entry, player: r.next };
  }

  /* --- injuries ----------------------------------------------------------------- */
  function healInjury(save, id) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id);
    if (!at || at.pool !== 'players' && at.pool !== 'freeAgents') return { ok: false, errors: { _: 'Only active players and free agents can be healed.' } };
    var p = at.p;
    if (!p.injury) return { ok: false, errors: { _: fullName(p) + ' isn’t injured.' } };
    var before = clone(p), inj = p.injury, I = mod('injuries');
    // ends today: the injury history keeps the record with its real length
    var hist = (p.injuryHistory || []).filter(function (h) { return h.id === inj.id; })[0];
    if (hist) { hist.returnDate = save.calendar.currentDate; hist.days = Math.max(0, daysBetween(inj.date, save.calendar.currentDate)); }
    delete p.injury;
    var entry = record(save, { type: 'injury', text: 'Commissioner healed ' + fullName(p) + ' (' + (I ? I.name(inj.code, inj.side) : inj.code) + ').', playerIds: [id], teamIds: [p.teamId],
      changes: [{ key: 'injury', label: 'injury', before: inj.code, after: null, shownBefore: I ? I.name(inj.code, inj.side) : inj.code, shownAfter: 'healthy' }],
      undo: { kind: 'player', pool: at.pool, id: id, before: before } });
    return { ok: true, entry: entry };
  }
  function daysBetween(a, b) { var S = mod('season'); return S && S.daysBetween ? S.daysBetween(a, b) : 0; }

  /** spec { code, side ('L'|'R'|null), days (1–400) } */
  function assignInjury(save, id, spec) {
    if (!enabled(save)) return refuse();
    var at = locate(save, id), I = mod('injuries');
    if (!at || at.pool !== 'players' && at.pool !== 'freeAgents') return { ok: false, errors: { _: 'Only active players and free agents can be injured.' } };
    spec = spec || {};
    var cat = I.CATALOG[spec.code], errors = {};
    if (!cat) errors.code = 'Choose an injury.';
    if (!inRange(spec.days, [1, 400])) errors.days = 'Use 1–400 days.';
    var side = cat && cat.sided ? (spec.side === 'L' || spec.side === 'R' ? spec.side : null) : null;
    if (cat && cat.sided && !side) errors.side = 'Choose left or right.';
    if (Object.keys(errors).length) return { ok: false, errors: errors };
    var p = at.p, before = clone(p), prior = p.injury;
    var inj = I.add(save, p, { id: 'inj:cm:' + save.calendar.currentDate + ':' + p.id + ':' + ensure(save).seq, code: spec.code, side: side, source: 'commissioner', date: save.calendar.currentDate, days: spec.days });
    var entry = record(save, { type: 'injury', text: 'Commissioner injured ' + fullName(p) + ' (' + I.name(inj.code, inj.side) + ', ' + spec.days + (spec.days === 1 ? ' day' : ' days') + ').',
      playerIds: [id], teamIds: [p.teamId],
      changes: [{ key: 'injury', label: 'injury', before: prior ? prior.code : null, after: inj.code, shownBefore: prior ? I.name(prior.code, prior.side) : 'healthy', shownAfter: I.name(inj.code, inj.side) + ' (out until ' + mod('season').formatDate(inj.returnDate, 'long') + ')' }],
      undo: { kind: 'player', pool: at.pool, id: id, before: before, newsKey: 'injury:' + inj.id } });
    return { ok: true, entry: entry, injury: inj };
  }

  /* --- undo ----------------------------------------------------------------------- */
  function canUndo(save, id) {
    var c = save.commissioner;
    if (!enabled(save)) return { ok: false, reason: 'Turn Commissioner Mode on to undo.' };
    var list = (c && c.log) || [], i = -1;
    for (var k = 0; k < list.length; k++) if (list[k].id === id) i = k;
    if (i === -1) return { ok: false, reason: 'Not found.' };
    var e = list[i];
    if (e.undone) return { ok: false, reason: 'Already undone.' };
    if (!e.undo) return { ok: false, reason: 'This action can’t be undone.' };
    // newest first: every later action that changed something must already be undone (undo entries themselves excepted)
    for (var j = i + 1; j < list.length; j++) if (list[j].type !== 'undo' && list[j].type !== 'mode' && !list[j].undone) return { ok: false, reason: 'Undo the newer actions first.' };
    var last = list[list.length - 1];
    var now = stamp(save);
    if (!last.after || last.after.date !== now.date || last.after.games !== now.games || last.after.tx !== now.tx) return { ok: false, reason: 'The league has moved on since (games, transactions or days): this action is final.' };
    if (last.after.log !== now.log) return { ok: false, reason: 'The log changed since.' };
    if (!sameStamp(last.after, now)) return { ok: false, reason: 'The league has moved on since.' };
    if (e.undo.kind === 'player' && !locate(save, e.undo.id)) return { ok: false, reason: 'The player is no longer in the league.' };
    return { ok: true };
  }
  function undo(save, id) {
    var chk = canUndo(save, id);
    if (!chk.ok) return { ok: false, errors: { _: chk.reason } };
    var e = save.commissioner.log.filter(function (x) { return x.id === id; })[0], u = e.undo;
    if (u.kind === 'player') {
      var at = locate(save, u.id);
      at.list[at.index] = clone(u.before);
      // an assigned injury's report goes with it (same day, nothing has happened since)
      if (u.newsKey && save.news && Array.isArray(save.news.items)) save.news.items = save.news.items.filter(function (n) { return n.eventKey !== u.newsKey; });
    }
    e.undone = { date: save.calendar.currentDate };
    var entry = record(save, { type: 'undo', text: 'Commissioner undid: ' + e.text.replace(/^Commissioner /, '').replace(/\.$/, '') + '.', playerIds: e.playerIds, teamIds: e.teamIds, changes: [] });
    return { ok: true, entry: entry };
  }

  return {
    VERSION: VERSION, TYPES: TYPES, LIMITS: LIMITS, SUFFIXES: SUFFIXES,
    enabled: enabled, ensure: ensure, isValid: isValid, setEnabled: setEnabled,
    find: find, locate: locate, editPlayer: editPlayer, preview: function (save, id, ch) { var at = locate(save, id); return at ? prepare(save, at.p, ch || {}, at.pool) : null; },
    healInjury: healInjury, assignInjury: assignInjury,
    log: log, types: types, canUndo: canUndo, undo: undo, stamp: stamp
  };
});
