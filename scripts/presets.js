/* ==========================================================================
   HOOPS DYNASTY — League & Franchise presets (model; no storage, no DOM)
   Reusable New Dynasty templates. Two independent categories:

     'league'      Step 1: league name, GM name, inaugural year (each may be
                   excluded) + every League Rule (HDDynasty.validateRules /
                   DEFAULT_RULES are the authority — no hardcoded list)
     'tendencies'  Simulation Tendencies only (HDSimTendencies.KEYS), saved from
                   Settings › Tendencies / New Dynasty (scripts/tendencies-settings-ui.js)
     'franchises'  Step 2: every team in the league being set up (the same
                   editable team model the Customize dialog uses, HDTeams),
                   logos included as persistent data (data URLs / paths /
                   https URLs — never temporary object URLs)

   Preset = {
     id, category, name, description,
     formatVersion, createdAt, modifiedAt, lastUsedAt,
     config: league     { setup: { leagueName?, gmName?, inauguralYear? }, excluded: [field], rules: {...} }
             franchises { teams: [team], strength: 'preserve' | 'randomize' }
             tendencies { rules: { tendPace, tendThree, ... } }
   }
   Presets are creation templates only: no rosters, stats, contracts,
   records, transactions or progress ever go in one.

   Moving presets between devices (Settings › Presets, scripts/preset-ui.js):
     exportAllText(presets)  one file ("hoops-dynasty-presets" bundle) with
                             every saved preset, every category
     parseAny(text)          a bundle or a single-preset file -> { presets,
                             skipped: [{ name, reason }], bundle } (each
                             preset migrated and validated on its own; a bad
                             one is skipped, not the whole file)
     planImport(incoming, existing) -> [{ preset, status: 'new' | 'same' |
                             'conflict', existing }] ('same': already here
                             unchanged; 'conflict': same ID, different contents)
     resolveImport(plan, mode, existing) -> presets to store; mode for the
                             conflicts: 'replace' (the file wins) or 'keep'
                             (kept as a separate preset, a new ID); a name
                             already used in that category gets "(Imported)"
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(
    function () { return node ? require('./dynasty.js') : root.HDDynasty; },
    function () { return node ? require('./teams.js') : root.HDTeams; },
    function () { return node ? require('../data/franchises.js') : root.HDFranchises; }
  );
  if (node) module.exports = api;
  else root.HDPresets = api;
})(typeof self !== 'undefined' ? self : this, function (D, T, F) {
  'use strict';

  var FORMAT_VERSION = 1;
  var EXPORT_FORMAT = 'hoops-dynasty-preset';
  var BUNDLE_FORMAT = 'hoops-dynasty-presets', BUNDLE_VERSION = 1;
  var CATEGORIES = { league: 'League Preset', franchises: 'Franchise Preset', tendencies: 'Tendency Preset' };
  function TZ() { return typeof module === 'object' && module.exports ? require('./sim-tendencies.js') : self.HDSimTendencies; }
  var SETUP_FIELDS = ['leagueName', 'gmName', 'inauguralYear'];
  var SETUP_LABELS = { leagueName: 'League name', gmName: 'General manager name', inauguralYear: 'Inaugural season year' };
  var NAME_MAX = 60, DESC_MAX = 280;
  var TEAM_KEYS = ['id', 'franchiseId', 'city', 'name', 'abbreviation', 'division', 'conference', 'population', 'marketSize',
    'arenaName', 'arenaCapacity', 'logo', 'secondaryLogo', 'colors', 'overall'];

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function nowIso(now) { return (now || new Date()).toISOString(); }
  function newId() {
    var rand = '';
    try {
      var b = new Uint8Array(8);
      (typeof crypto !== 'undefined' ? crypto : require('crypto').webcrypto).getRandomValues(b);
      rand = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    } catch (e) { rand = Math.random().toString(16).slice(2, 18); }
    return 'preset-' + Date.now().toString(36) + '-' + rand;
  }

  /* --- configs -------------------------------------------------------------- */

  /** Tendency preset config: only the Simulation Tendencies (HDSimTendencies.KEYS), nothing else. */
  function tendencyConfig(rules) { return { rules: TZ().pick(rules) }; }

  /**
   * League config from the current setup. `rules` goes through
   * validateRules, so every rule the game knows (now or later) is included.
   * opts.exclude: ['leagueName' | 'gmName' | 'inauguralYear']
   */
  function leagueConfig(setup, rules, opts) {
    var exclude = (opts && opts.exclude) || [];
    var r = D().validateRules(rules);
    var s = {};
    SETUP_FIELDS.forEach(function (f) {
      if (exclude.indexOf(f) !== -1) return;
      var v = setup[f];
      s[f] = f === 'inauguralYear' ? Number(D().parseYear(v)) : String(v == null ? '' : v).trim();
    });
    return { setup: s, excluded: exclude.slice(), rules: r.valid ? r.values : null };
  }

  function teamOut(t) {
    var n = T().normalize(t);
    var o = {};
    TEAM_KEYS.forEach(function (k) { if (n[k] !== undefined) o[k] = n[k]; });
    // Any customization fields added to the team model later are kept too
    Object.keys(n).forEach(function (k) { if (o[k] === undefined && typeof n[k] !== 'function') o[k] = n[k]; });
    o.colors = { primary: n.colors.primary, secondary: n.colors.secondary, tertiary: n.colors.tertiary };
    if (o.secondaryLogo === undefined) o.secondaryLogo = null;
    return o;
  }
  function franchiseConfig(teams, opts) {
    return { teams: (teams || []).map(teamOut), strength: opts && opts.strength === 'randomize' ? 'randomize' : 'preserve' };
  }

  function defaults(category) {
    if (category === 'league') return { setup: {}, excluded: SETUP_FIELDS.slice(), rules: clone(D().DEFAULT_RULES) };
    return franchiseConfig(T().defaultLeague(), { strength: 'preserve' });
  }

  /* --- validation --------------------------------------------------------------- */

  function validateConfig(category, config) {
    var errors = [];
    if (!config || typeof config !== 'object') return ['The preset has no configuration.'];
    if (category === 'league') {
      if (!config.rules || typeof config.rules !== 'object') errors.push('The preset has no league rules.');
      else {
        var r = D().validateRules(config.rules);
        if (!r.valid) errors.push('Invalid league rules: ' + Object.keys(r.errors).map(function (k) { return r.errors[k]; }).join(' '));
        var unknown = Object.keys(config.rules).filter(function (k) { return !Object.prototype.hasOwnProperty.call(D().DEFAULT_RULES, k); });
        if (unknown.length) errors.push('Unknown league rules: ' + unknown.join(', ') + '.');
      }
      var s = config.setup || {};
      if (typeof s !== 'object') errors.push('Invalid league details.');
      else {
        var check = D().validateSetup({ leagueName: s.leagueName == null ? 'Placeholder' : s.leagueName, gmName: s.gmName == null ? 'Placeholder' : s.gmName,
          inauguralYear: s.inauguralYear == null ? String(D().LEAGUE_RULES.minInauguralYear) : String(s.inauguralYear) });
        Object.keys(check.errors).forEach(function (k) { errors.push(check.errors[k]); });
        Object.keys(s).forEach(function (k) { if (SETUP_FIELDS.indexOf(k) === -1) errors.push('Unknown league detail: ' + k + '.'); });
      }
    } else if (category === 'franchises') {
      if (!Array.isArray(config.teams) || !config.teams.length) return ['The preset has no franchises.'];
      var ids = {};
      var bad = config.teams.some(function (t) {
        if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !/^[A-Za-z0-9_-]{2,60}$/.test(t.id)) return true;
        if (!t.colors || typeof t.colors !== 'object') return true;
        if (ids[t.id]) { errors.push('Duplicate franchise ID: ' + t.id + '.'); return false; }
        ids[t.id] = true;
        return false;
      });
      if (bad) errors.push('One or more franchises are malformed.');
      else {
        config.teams.forEach(function (t) {
          if (!T().isLogoRef(t.logo) || (t.secondaryLogo != null && !T().isLogoRef(t.secondaryLogo))) errors.push(T().fullName(t) + ': invalid logo.');
          if (typeof t.overall !== 'number' || t.overall < 0 || t.overall > 100) errors.push(T().fullName(t) + ': invalid team strength.');
        });
        // Existing league structure rules (playoff size is checked in setup)
        T().validateLeague(config.teams).errors.forEach(function (e) { errors.push(e); });
      }
      if (config.strength !== 'preserve' && config.strength !== 'randomize') errors.push('Invalid team strength option.');
    } else if (category === 'tendencies') {
      if (!config.rules || typeof config.rules !== 'object') return ['The preset has no tendency settings.'];
      TZ().validate(config.rules).forEach(function (e) { errors.push(e.message); });
      var extra = Object.keys(config.rules).filter(function (k) { return TZ().KEYS.indexOf(k) === -1; });
      if (extra.length) errors.push('Unknown tendency settings: ' + extra.join(', ') + '.');
    } else errors.push('Unknown preset category.');
    return errors.filter(function (m, i, a) { return a.indexOf(m) === i; });
  }

  function validate(p) {
    var errors = [];
    if (!p || typeof p !== 'object') return { valid: false, errors: ['This isn’t a preset.'] };
    if (!CATEGORIES[p.category]) errors.push('Invalid preset category.');
    if (typeof p.id !== 'string' || !/^[A-Za-z0-9_-]{4,100}$/.test(p.id)) errors.push('Invalid preset ID.');
    if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > NAME_MAX) errors.push('A preset needs a name of 1–' + NAME_MAX + ' characters.');
    if (typeof p.description !== 'string' || p.description.length > DESC_MAX) errors.push('Description is too long.');
    if (!Number.isInteger(p.formatVersion) || p.formatVersion < 1 || p.formatVersion > FORMAT_VERSION) errors.push('Unsupported preset version.');
    ['createdAt', 'modifiedAt'].forEach(function (k) { if (typeof p[k] !== 'string' || isNaN(Date.parse(p[k]))) errors.push('Invalid preset dates.'); });
    if (p.lastUsedAt !== null && (typeof p.lastUsedAt !== 'string' || isNaN(Date.parse(p.lastUsedAt)))) errors.push('Invalid preset dates.');
    if (!errors.length) validateConfig(p.category, p.config).forEach(function (e) { errors.push(e); });
    errors = errors.filter(function (m, i, a) { return a.indexOf(m) === i; });
    return { valid: errors.length === 0, errors: errors };
  }

  /* --- lifecycle ---------------------------------------------------------------- */

  function create(category, name, description, config, now) {
    var t = nowIso(now);
    var p = {
      id: newId(), category: category,
      name: String(name || '').trim().replace(/\s+/g, ' '),
      description: String(description || '').trim(),
      formatVersion: FORMAT_VERSION, createdAt: t, modifiedAt: t, lastUsedAt: null,
      config: clone(config)
    };
    var v = validate(p);
    if (!v.valid) { var err = new Error(v.errors[0]); err.errors = v.errors; throw err; }
    return p;
  }

  /**
   * Older presets: merge defaults for settings added since (keeping every
   * user value). Version 1 is current; this is where v2+ upgrades go.
   */
  function migrate(p) {
    var x = clone(p);
    if (x.category === 'league' && x.config && x.config.rules) {
      var def = D().DEFAULT_RULES, r = x.config.rules;
      // presets saved before opponent quotas existed keep the distribution they were made with
      // (automatic, except the standard 82-game NBA format, which is exactly 16 / 36)
      if (r.divisionGames === undefined && r.conferenceGames === undefined && !(Number(r.seasonGames || 82) === 82 && (r.scheduleFormat || 'nba') === 'nba')) {
        r.divisionGames = 'auto'; r.conferenceGames = 'auto';
      }
      if (r.preseasonGames != null && !(Number(r.preseasonGames) >= 1)) r.preseasonGames = def.preseasonGames;
      // presets saved before the playoff settings: their one-choice format becomes the same rounds / series / play-in
      if (r.playoffRounds === undefined && (r.playoffFormat !== undefined || r.seriesLength !== undefined)) {
        var PFm = typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js');
        Object.assign(r, PFm.fromLegacy(r.playoffFormat || 'sixteen', r.seriesLength));
      }
      delete r.playoffFormat; delete r.seriesLength;
      Object.keys(def).forEach(function (k) { if (r[k] === undefined) r[k] = def[k]; });
      if (!Array.isArray(x.config.excluded)) x.config.excluded = SETUP_FIELDS.filter(function (f) { return !x.config.setup || x.config.setup[f] === undefined; });
    }
    if (x.category === 'franchises' && x.config && Array.isArray(x.config.teams)) {
      x.config.teams.forEach(function (t) { if (t && typeof t === 'object' && t.secondaryLogo === undefined) t.secondaryLogo = null; });
      if (!x.config.strength) x.config.strength = 'preserve';
    }
    if (x.category === 'tendencies' && x.config && x.config.rules) x.config.rules = TZ().pick(x.config.rules);   // settings added later: neutral
    if (x.lastUsedAt === undefined) x.lastUsedAt = null;
    if (typeof x.description !== 'string') x.description = '';
    return x;
  }

  // Working copy for the setup session (never the stored object)
  function workingCopy(p, rng) {
    var c = clone(p.config);
    if (p.category === 'franchises' && c.strength === 'randomize') {
      // Shuffle the teams' strength seeds: same league-wide talent, new order
      var vals = c.teams.map(function (t) { return t.overall; });
      var r = rng || Math.random;
      for (var i = vals.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var tmp = vals[i]; vals[i] = vals[j]; vals[j] = tmp; }
      c.teams.forEach(function (t, i2) { t.overall = vals[i2]; });
    }
    return c;
  }

  function sorted(o) { return o ? JSON.stringify(Object.keys(o).sort().map(function (k) { return [k, o[k]]; })) : 'null'; }

  // Same configuration? (used for the "Unsaved changes" indicator)
  function sameConfig(category, a, b) {
    if (!a || !b) return false;
    if (category === 'league') {
      var keys = SETUP_FIELDS.filter(function (f) { return (a.excluded || []).indexOf(f) === -1 && (b.excluded || []).indexOf(f) === -1; });
      return keys.every(function (k) { return String(a.setup[k]) === String(b.setup[k]); }) && sorted(a.rules) === sorted(b.rules);
    }
    function key(c) { return JSON.stringify(c.teams.map(teamOut)); }
    return key(a) === key(b);
  }

  /* --- summaries ------------------------------------------------------------------- */

  function summary(p) {
    var c = p.config;
    if (p.category === 'league') {
      var rs = D().rulesSummary(D().validateRules(c.rules).values);
      var out = [];
      if (c.setup.leagueName) out.push(c.setup.leagueName);
      if (c.setup.gmName) out.push('GM ' + c.setup.gmName);
      if (c.setup.inauguralYear) out.push(window_season().fromInauguralYear(c.setup.inauguralYear).label + ' start');
      out.push(rs.season, rs.playoffs, rs.players, rs.salaryCap + ' cap');
      var gl = D().gameLength(c.rules);
      if (gl.quarter !== D().DEFAULT_RULES.quarterMinutes || gl.overtime !== D().DEFAULT_RULES.overtimeMinutes) out.push(gl.quarter + '-min quarters');
      return out.join(' · ');
    }
    if (p.category === 'tendencies') {
      var Z = TZ(), changed = Z.KEYS.filter(function (k) { return c.rules && c.rules[k] !== Z.DEFAULTS[k]; });
      return changed.length ? changed.slice(0, 4).map(function (k) { return Z.LABELS[k] + ' ' + Z.fmt(k, c.rules[k]); }).join(' · ') + (changed.length > 4 ? ' · +' + (changed.length - 4) + ' more' : '') : 'Every setting neutral';
    }
    var confs = {};
    c.teams.forEach(function (t) { confs[T().normalize(t).conference] = true; });
    return c.teams.length + ' franchises · ' + Object.keys(confs).length + ' conferences' +
      (T().isCustomized(c.teams) ? ' · customized' : ' · default teams') + (c.strength === 'randomize' ? ' · strengths randomized' : '');
  }
  function window_season() {
    return typeof module === 'object' && module.exports ? require('./season.js') : (typeof self !== 'undefined' ? self : this).HDSeason;
  }

  /* --- import / export ------------------------------------------------------------- */

  function slug(text) {
    return String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'preset';
  }
  function exportFilename(p) { return 'hoops-dynasty-' + (p.category === 'franchises' ? 'franchises' : p.category) + '-' + slug(p.name) + '.json'; }
  function exportText(p, now) {
    return JSON.stringify({ format: EXPORT_FORMAT, formatVersion: p.formatVersion, category: p.category, exportedAt: nowIso(now), preset: clone(p) }, null, 2);
  }

  function ImportError(message, details) { this.name = 'ImportError'; this.message = message; this.details = details || []; }
  ImportError.prototype = Object.create(Error.prototype);

  function readJson(text) {
    if (typeof text !== 'string' || !text.trim()) throw new ImportError('The file is empty.');
    try { return JSON.parse(text.replace(/^﻿/, '')); } catch (e) { throw new ImportError('This file isn’t valid JSON.'); }
  }
  /** One exported preset object -> migrated, validated copy (throws ImportError). */
  function checkOne(p) {
    if (!p || typeof p !== 'object') throw new ImportError('This isn’t a preset.');
    if (!Number.isInteger(p.formatVersion) || p.formatVersion > FORMAT_VERSION || p.formatVersion < 1) {
      throw new ImportError('This preset was made with an unsupported version of Hoops Dynasty.');
    }
    if (!CATEGORIES[p.category]) throw new ImportError('This file has an invalid preset category.');
    var m = migrate(p);
    var v = validate(m);
    if (!v.valid) throw new ImportError('This preset is invalid: ' + v.errors[0], v.errors);
    return m;
  }

  /**
   * Parse and verify an exported preset (JSON.parse only — never executed).
   * expectedCategory guards against importing into the wrong list.
   */
  function parseImport(text, expectedCategory) {
    var data = readJson(text);
    if (data && typeof data === 'object' && data.format === BUNDLE_FORMAT) {
      throw new ImportError('This file holds several presets. Import it from Settings › Presets on the main menu.');
    }
    if (!data || typeof data !== 'object' || data.format !== EXPORT_FORMAT || !data.preset || typeof data.preset !== 'object') {
      throw new ImportError('This file isn’t a Hoops Dynasty preset.');
    }
    var p = data.preset;
    if (CATEGORIES[p.category] && data.category !== p.category) throw new ImportError('This file has an invalid preset category.');
    if (CATEGORIES[p.category] && expectedCategory && p.category !== expectedCategory) {
      throw new ImportError('This is a ' + CATEGORIES[p.category] + ', not a ' + CATEGORIES[expectedCategory] + '.');
    }
    return checkOne(p);
  }

  /* --- every preset at once (moving them to another device) ------------------------ */

  function counts(presets) {
    var c = {}; Object.keys(CATEGORIES).forEach(function (k) { c[k] = 0; });
    (presets || []).forEach(function (p) { if (c[p.category] !== undefined) c[p.category]++; });
    return c;
  }
  function bundleFilename(now) { return 'hoops-dynasty-presets-' + nowIso(now).slice(0, 10) + '.json'; }
  function exportAllText(presets, now) {
    var list = (presets || []).map(clone).sort(function (a, b) { return a.category.localeCompare(b.category) || a.name.localeCompare(b.name); });
    return JSON.stringify({ format: BUNDLE_FORMAT, formatVersion: BUNDLE_VERSION, exportedAt: nowIso(now), counts: counts(list), presets: list }, null, 2);
  }

  /** A bundle or a single-preset file -> { presets, skipped: [{ name, reason }], bundle }. Throws when nothing in it can be used. */
  function parseAny(text) {
    var data = readJson(text);
    if (!data || typeof data !== 'object' || data.format !== BUNDLE_FORMAT) return { presets: [parseImport(text)], skipped: [], bundle: false };
    if (!Number.isInteger(data.formatVersion) || data.formatVersion < 1 || data.formatVersion > BUNDLE_VERSION) {
      throw new ImportError('These presets were exported by a newer version of Hoops Dynasty. Update the game on this device and try again.');
    }
    if (!Array.isArray(data.presets)) throw new ImportError('This file isn’t a Hoops Dynasty preset file.');
    if (!data.presets.length) throw new ImportError('This file has no presets in it.');
    var out = [], skipped = [], seen = {};
    data.presets.forEach(function (p, i) {
      var name = p && typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Preset ' + (i + 1);
      try {
        var m = checkOne(p);
        if (seen[m.id]) { skipped.push({ name: name, reason: 'It appears twice in the file.' }); return; }
        seen[m.id] = true; out.push(m);
      } catch (err) { skipped.push({ name: name, reason: err.message }); }
    });
    if (!out.length) throw new ImportError('None of the presets in this file could be imported.', skipped.map(function (x) { return x.name + ': ' + x.reason; }));
    return { presets: out, skipped: skipped, bundle: true };
  }

  function sameStored(a, b) {
    return a.category === b.category && a.name === b.name && a.description === b.description && JSON.stringify(a.config) === JSON.stringify(b.config);
  }
  /** Sort each incoming preset against what's on this device. */
  function planImport(incoming, existing) {
    var byId = {}; (existing || []).forEach(function (p) { byId[p.id] = p; });
    return incoming.map(function (p) {
      var ex = byId[p.id] || null;
      return { preset: p, existing: ex, status: !ex ? 'new' : sameStored(ex, p) ? 'same' : 'conflict' };
    });
  }
  /** -> the presets to store. mode: 'replace' | 'keep' (for the conflicts). */
  function resolveImport(plan, mode, existing, now) {
    var t = nowIso(now), taken = {};
    function key(cat, name) { return cat + '\u0000' + name.toLowerCase(); }
    var replaced = {};
    plan.forEach(function (x) { if (x.status === 'conflict' && mode === 'replace') replaced[x.preset.id] = true; });
    (existing || []).forEach(function (p) { if (!replaced[p.id]) taken[key(p.category, p.name)] = true; });
    function unique(p) {
      if (!taken[key(p.category, p.name)]) return p.name;
      for (var n = 1; n < 100; n++) {
        var suffix = n === 1 ? ' (Imported)' : ' (Imported ' + n + ')';
        var name = p.name.slice(0, NAME_MAX - suffix.length) + suffix;
        if (!taken[key(p.category, name)]) return name;
      }
      return p.name;
    }
    var out = [];
    plan.forEach(function (x) {
      if (x.status === 'same') return;
      var p = clone(x.preset);
      if (x.status === 'conflict' && mode !== 'replace') { p.id = newId(); p.createdAt = t; p.modifiedAt = t; p.lastUsedAt = null; }
      p.name = unique(p);
      taken[key(p.category, p.name)] = true;
      out.push(p);
    });
    return out;
  }

  return {
    FORMAT_VERSION: FORMAT_VERSION, CATEGORIES: CATEGORIES, SETUP_FIELDS: SETUP_FIELDS, SETUP_LABELS: SETUP_LABELS,
    NAME_MAX: NAME_MAX, DESC_MAX: DESC_MAX,
    leagueConfig: leagueConfig, franchiseConfig: franchiseConfig, tendencyConfig: tendencyConfig, defaults: defaults,
    validate: validate, validateConfig: validateConfig, create: create, migrate: migrate, workingCopy: workingCopy,
    sameConfig: sameConfig, summary: summary, newId: newId,
    exportFilename: exportFilename, exportText: exportText, parseImport: parseImport, ImportError: ImportError,
    counts: counts, bundleFilename: bundleFilename, exportAllText: exportAllText, parseAny: parseAny, planImport: planImport, resolveImport: resolveImport
  };
});
