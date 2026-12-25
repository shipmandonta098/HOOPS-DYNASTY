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

  /**
   * Parse and verify an exported preset (JSON.parse only — never executed).
   * expectedCategory guards against importing into the wrong list.
   */
  function parseImport(text, expectedCategory) {
    if (typeof text !== 'string' || !text.trim()) throw new ImportError('The file is empty.');
    var data;
    try { data = JSON.parse(text.replace(/^﻿/, '')); } catch (e) { throw new ImportError('This file isn’t valid JSON.'); }
    if (!data || typeof data !== 'object' || data.format !== EXPORT_FORMAT || !data.preset || typeof data.preset !== 'object') {
      throw new ImportError('This file isn’t a Hoops Dynasty preset.');
    }
    var p = data.preset;
    if (!Number.isInteger(p.formatVersion) || p.formatVersion > FORMAT_VERSION || p.formatVersion < 1) {
      throw new ImportError('This preset was made with an unsupported version of Hoops Dynasty.');
    }
    if (!CATEGORIES[p.category] || data.category !== p.category) throw new ImportError('This file has an invalid preset category.');
    if (expectedCategory && p.category !== expectedCategory) {
      throw new ImportError('This is a ' + CATEGORIES[p.category] + ', not a ' + CATEGORIES[expectedCategory] + '.');
    }
    var m = migrate(p);
    var v = validate(m);
    if (!v.valid) throw new ImportError('This preset is invalid: ' + v.errors[0], v.errors);
    return m;
  }

  return {
    FORMAT_VERSION: FORMAT_VERSION, CATEGORIES: CATEGORIES, SETUP_FIELDS: SETUP_FIELDS, SETUP_LABELS: SETUP_LABELS,
    NAME_MAX: NAME_MAX, DESC_MAX: DESC_MAX,
    leagueConfig: leagueConfig, franchiseConfig: franchiseConfig, tendencyConfig: tendencyConfig, defaults: defaults,
    validate: validate, validateConfig: validateConfig, create: create, migrate: migrate, workingCopy: workingCopy,
    sameConfig: sameConfig, summary: summary, newId: newId,
    exportFilename: exportFilename, exportText: exportText, parseImport: parseImport, ImportError: ImportError
  };
});
