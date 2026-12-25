/* ==========================================================================
   HOOPS DYNASTY — New Dynasty wizard (League Setup → Select Franchise →
   Confirm Dynasty)

   Owns the wizard's UI state. Navigation between steps goes through the
   page router (so browser/Android back works); the router calls show(step).

   HDNewDynasty.init({
     root,          // #new-dynasty-screen
     franchises,    // HDFranchises
     dynasty,       // HDDynasty
     saves,         // HDSaves (async save manager)
     navigate(step),// router: push a history entry for `step` and show it
     back(),        // router: go back one entry (previous step or title)
     onComplete(save)
   }) -> { show(step) -> step actually shown, reset() }

   Begin Dynasty always creates a NEW, independent save (its own permanent
   id); it never replaces an existing dynasty.

   Entered values live in the form controls themselves, so going Back never
   loses anything. reset() clears them after a dynasty is created.
   ========================================================================== */
(function () {
  'use strict';

  var CHECK_SVG = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.2 5 8.6 9.5 3.6"/></svg>';

  // Small DOM helper: el('span', { class: 'x', text: 'hi' }, [children])
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (key) {
      var value = attrs[key];
      if (value == null || value === false) return;
      if (key === 'text') node.textContent = value;
      else if (key === 'html') node.innerHTML = value;           // static markup only
      else if (key === 'style') Object.keys(value).forEach(function (p) { node.style.setProperty(p, value[p]); });
      else node.setAttribute(key, value === true ? '' : value);
    });
    (children || []).forEach(function (child) { if (child) node.appendChild(child); });
    return node;
  }

  function normalize(text) {
    return String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  function init(options) {
    var root = options.root;
    var F = options.franchises;
    var D = options.dynasty;
    var saves = options.saves;
    var RULES = D.LEAGUE_RULES;

    var $ = function (sel) { return root.querySelector(sel); };
    var $$ = function (sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); };

    var steps = $$('.nd-step');
    var current = 1;

    /* ------------------------------------------------------------------
       STEP 1 — League Setup
       ------------------------------------------------------------------ */
    var form = $('form.nd-step[data-step="1"]');
    var inputs = {
      leagueName: $('#nd-league-name'),
      gmName: $('#nd-gm-name'),
      inauguralYear: $('#nd-start-year')
    };
    var submitted = false;   // live re-validation only after the first attempt

    // The selected year is the year the inaugural season ENDS.
    // Defaults to the current real-world year; any supported year is allowed.
    function defaultYear() { return window.HDSeason.currentYear(); }
    // a new league has no season calendars yet: never read the last dynasty opened (scripts/season.js)
    window.HDSeason.bind(null);
    $('[data-year-hint]').textContent =
      'The year your first season ends (its postseason): with the dual calendar year format ' + defaultYear() + ' is the ' +
      window.HDSeason.fromInauguralYear(defaultYear()).label + ' season; with the single calendar year format, the ' + defaultYear() + ' season. Type any year or use − / +.';

    // League structure summary is computed from the data, not hardcoded.
    (function renderStructure() {
      var counts = {};
      F.FRANCHISES.forEach(function (t) { counts[t.conference] = (counts[t.conference] || 0) + 1; });
      $('[data-structure="teams"]').textContent = F.FRANCHISES.length;
      $('[data-structure="conferences"]').textContent = F.CONFERENCES.length;
      var list = $('[data-structure="list"]');
      list.textContent = '';
      F.CONFERENCES.forEach(function (c) {
        list.appendChild(el('li', null, [
          el('span', { text: c.name }),
          el('span', { text: counts[c.id] + ' teams' })
        ]));
      });
    })();

    function setupValues() {
      return {
        leagueName: inputs.leagueName.value,
        gmName: inputs.gmName.value,
        inauguralYear: inputs.inauguralYear.value
      };
    }

    function showErrors(errors, only) {
      Object.keys(inputs).forEach(function (field) {
        if (only && only !== field) return;
        var msg = errors[field] || '';
        inputs[field].setAttribute('aria-invalid', msg ? 'true' : 'false');
        $('[data-error-for="' + field + '"]').textContent = msg;
      });
    }

    // The inaugural season in the chosen calendar format (HDSeason): 2026 -> "2025–26" (opens October 2025)
    // or "2026" (opens May 2026); the postseason is in 2026 either way
    function seasonPreview() {
      var Sn = window.HDSeason, year = D.parseYear(inputs.inauguralYear.value), ok = !D.validateYear(inputs.inauguralYear.value);
      var format = typeof sched !== 'undefined' && sched ? sched.values().calendarFormat : D.DEFAULT_RULES.calendarFormat;
      var season = ok ? Sn.fromInauguralYear(year, format) : null;
      var pre = season ? Sn.parseDate(Sn.datesFor(Sn.defaultInfo(season.startYear, format)).preseason) : null;
      $('[data-season-label]').textContent = season ? season.label : '—';
      $('[data-season-start]').textContent = season ? '· preseason begins ' + Sn.MONTHS[pre.month - 1] + ' ' + pre.year + ' · postseason ' + year : '';
    }
    function updateSeasonLabel() {
      seasonPreview();
      if (typeof sched !== 'undefined' && sched) sched.refresh();    // the summary's season and dates follow the year
    }

    function setupIsValid() {
      return D.validateSetup(setupValues()).valid && D.validateRules(rulesValues()).valid;
    }

    Object.keys(inputs).forEach(function (field) {
      inputs[field].addEventListener('input', function () {
        // The year is never silently altered: invalid input shows an error.
        if (field === 'inauguralYear') updateSeasonLabel();
        if (submitted) showErrors(D.validateSetup(setupValues()).errors, field);
      });
      inputs[field].addEventListener('blur', function () {
        if (submitted) showErrors(D.validateSetup(setupValues()).errors, field);
      });
    });

    $$('[data-year-step]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var year = D.parseYear(inputs.inauguralYear.value);
        if (isNaN(year)) year = defaultYear();
        else year += Number(btn.getAttribute('data-year-step'));
        year = Math.min(RULES.maxInauguralYear, Math.max(RULES.minInauguralYear, year));
        inputs.inauguralYear.value = String(year);
        updateSeasonLabel();
        if (submitted) showErrors(D.validateSetup(setupValues()).errors, 'inauguralYear');
      });
    });

    /* --- Tabs: League Details | League Rules ------------------------- */
    var tabs = $$('.nd-tab');
    function selectTab(name, focus) {
      tabs.forEach(function (t) {
        var on = t.getAttribute('data-tab') === name;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        $('#' + t.getAttribute('aria-controls')).hidden = !on;
        if (on && focus) t.focus();
      });
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { selectTab(t.getAttribute('data-tab')); });
      t.addEventListener('keydown', function (e) {
        var next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        selectTab(tabs[(next + tabs.length) % tabs.length].getAttribute('data-tab'), true);
      });
    });

    /* --- League Rules -------------------------------------------------- */
    var O = D.RULE_OPTIONS;
    var ruleEls = {
      rosterSize: $('[data-rule="rosterSize"]')
    };
    function segmented(group, name, items) {
      var box = $('[data-rule-group="' + group + '"]');
      items.forEach(function (it) {
        box.appendChild(el('label', null, [
          el('input', { type: 'radio', name: name, value: it.value }),
          el('span', { text: it.label })
        ]));
      });
    }
    segmented('difficulty', 'nd-difficulty', Object.keys(O.difficulty).map(function (k) { return { value: k, label: O.difficulty[k].label }; }));
    // Schedule rules (preseason games, opponent format, back-to-backs, calendar, events, travel, density)
    // Game Length rules go in their own panel (third item: 'game'); the rest in Schedule & Games
    var SCHED = [['quarterMinutes', 'Quarter Length', 'game'], ['overtimeMinutes', 'Overtime Length', 'game'],
      ['shotClock', 'Shot Clock'], ['foulLimit', 'Foul Limit'], ['backToBacks', 'Back-to-Backs'],
      ['holidayGames', 'Christmas Day Games'],
      ['travelOptimization', 'Travel Optimization'], ['densityRules', 'Schedule Density']];
    var schedBox = $('[data-schedule-rules]'), gameBox = $('[data-game-length-rules]');
    SCHED.forEach(function (x) {
      var k = x[0], id = 'nd-sched-' + k;
      var UNIT = { preseasonGames: ' games', quarterMinutes: ' minutes', overtimeMinutes: ' minutes', shotClock: ' seconds', foulLimit: ' fouls' };
      var opts = Array.isArray(O[k]) ? O[k].filter(function (n) { return k !== 'preseasonGames' || n > 0; }).map(function (n) { return el('option', { value: String(n), text: n + UNIT[k] + (n === D.DEFAULT_RULES[k] ? ' (standard)' : '') }); })
        : Object.keys(O[k]).map(function (v) { return el('option', { value: v, text: O[k][v].label + (v === D.DEFAULT_RULES[k] ? ' (standard)' : '') }); });
      (x[2] === 'game' ? gameBox : schedBox).appendChild(el('div', { class: 'hd-field', 'data-rule-field': k }, [
        el('label', { class: 'hd-label', for: id, text: x[1] }),
        el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: id, 'data-rule': k, 'aria-describedby': id + '-detail' }, opts)]),
        el('p', { class: 'hd-hint', id: id + '-detail', 'data-rule-detail': k })
      ]));
      ruleEls[k] = $('[data-rule="' + k + '"]');
    });
    // Scheduling (scripts/schedule-settings-ui.js): checked against the league being set up (Step 2)
    var sched = window.HDScheduleSettingsUI.build({
      prefix: 'nd-sch', rules: D.DEFAULT_RULES,
      teams: function () { return typeof league !== 'undefined' && league ? league : window.HDTeams.defaultLeague(); },
      season: function () {
        var y = D.parseYear(inputs.inauguralYear.value), ok = y != null && !D.validateYear(inputs.inauguralYear.value);
        var start = ok ? y - 1 : new Date().getFullYear() - 1;
        window.HDSeason.bind(null);     // a league being set up has no season calendars (never a dynasty opened earlier)
        return { year: start, suffix: ' (inaugural season)' };
      },
      onChange: function () {
        if (typeof updateRuleDetails === 'function' && ruleEls.densityRules) updateRuleDetails(true);
        if (typeof sched !== 'undefined' && sched) seasonPreview();      // the label follows the calendar format
      }
    });
    sched.sections.forEach(function (sec) { $('[data-scheduling-rules]').appendChild(sec); });
    // Playoffs (scripts/playoff-settings-ui.js): checked against the league being set up; immediate in a new dynasty
    var pfui = window.HDPlayoffSettingsUI.build({
      prefix: 'nd-pf', rules: D.DEFAULT_RULES,
      teams: function () { return typeof league !== 'undefined' && league ? league : window.HDTeams.defaultLeague(); },
      conferenceNames: function () { var o = {}; (window.HDFranchises && window.HDFranchises.CONFERENCES || []).forEach(function (c) { o[c.id] = c.name; }); return o; },
      calendar: function () {
        var an = sched.analysis();
        if (!an || !an.calendar || !an.calendarInfo) return null;
        var sd = window.HDSeason.datesFor(an.calendarInfo);
        return { finale: an.calendar.finale, freeAgency: sd.freeAgency, draft: sd.draft };
      },
      onChange: function () { if (typeof updateRuleDetails === 'function' && ruleEls.densityRules) updateRuleDetails('pf'); }
    });
    pfui.sections.forEach(function (sec) { $('[data-playoff-rules]').appendChild(sec); });
    $('[data-pf-defaults]').addEventListener('click', function () {
      pfui.set(window.HDPlayoffSettingsUI.defaults());
      if (leaguePresets) leaguePresets.refresh();
    });
    // Personnel & Generation (scripts/personnel-settings-ui.js): estimates for the league being set up
    var psui = window.HDPersonnelSettingsUI.build({
      prefix: 'nd-ps', rules: D.DEFAULT_RULES,
      sizes: function () {
        var n = (typeof league !== 'undefined' && league ? league : window.HDTeams.defaultLeague()).length;
        var rs = typeof ruleEls !== 'undefined' && ruleEls.rosterSize ? Number(ruleEls.rosterSize.value) || D.DEFAULT_RULES.rosterSize : D.DEFAULT_RULES.rosterSize;
        return { players: n * rs, coaches: n, owners: n };
      },
      onChange: function () { if (typeof updateRuleDetails === 'function' && ruleEls.densityRules) updateRuleDetails('ps'); if (leaguePresets) leaguePresets.refresh(); }
    });
    psui.sections.forEach(function (sec) { $('[data-personnel-rules]').appendChild(sec); });
    // Draft & Lottery (scripts/draft-settings-ui.js): the lottery is checked against the league being set up
    var dsui = window.HDDraftSettingsUI.build({
      prefix: 'nd-ds', rules: D.DEFAULT_RULES,
      teams: function () { return typeof league !== 'undefined' && league ? league : window.HDTeams.defaultLeague(); },
      allRules: function () { return typeof pfui !== 'undefined' && pfui ? pfui.values() : {}; },
      onChange: function () { if (typeof updateRuleDetails === 'function' && ruleEls.densityRules) updateRuleDetails('ds'); if (leaguePresets) leaguePresets.refresh(); }
    });
    dsui.sections.forEach(function (sec) { $('[data-draft-rules]').appendChild(sec); });
    // All-Star (scripts/all-star-settings-ui.js): host cities from the league being set up
    var asui = window.HDAllStarSettingsUI.build({
      prefix: 'nd-as', rules: D.DEFAULT_RULES,
      teams: function () { return typeof league !== 'undefined' && league ? league : window.HDTeams.defaultLeague(); },
      allRules: function () { return typeof sched !== 'undefined' && sched ? sched.values() : {}; },
      year: function () { var y = D.parseYear(inputs.inauguralYear.value); return D.validateYear(inputs.inauguralYear.value) ? 2025 : window.HDSeason.startOf(y); },
      onChange: function () { if (typeof updateRuleDetails === 'function' && ruleEls.densityRules) updateRuleDetails('as'); if (leaguePresets) leaguePresets.refresh(); }
    });
    asui.sections.forEach(function (sec) { $('[data-allstar-rules]').appendChild(sec); });
    $('[data-as-defaults]').addEventListener('click', function () {
      asui.set(D.DEFAULT_RULES);
      if (leaguePresets) leaguePresets.refresh();
    });
    // Simulation Tendencies (scripts/tendencies-settings-ui.js)
    var tzui = window.HDTendenciesSettingsUI.build({
      prefix: 'nd-tz', rules: D.DEFAULT_RULES,
      testNote: 'Test Simulation needs a league to play with: it’s in Settings › Tendencies once the dynasty is created, where you can preview any change against your rosters before saving it.',
      timing: function () { return 'They apply from the first game of the new dynasty, and can be changed later in Settings › Tendencies (from the next game).'; },
      onChange: function () { if (typeof updateRuleDetails === 'function' && ruleEls.densityRules) updateRuleDetails('tz'); if (leaguePresets) leaguePresets.refresh(); }
    });
    tzui.sections.forEach(function (sec) { $('[data-tendency-rules]').appendChild(sec); });
    $('[data-tz-defaults]').addEventListener('click', function () {
      tzui.set(D.DEFAULT_RULES);
      if (leaguePresets) leaguePresets.refresh();
    });
    // Player Life Events (scripts/life-settings-ui.js)
    var lfui = window.HDLifeSettingsUI.build({
      prefix: 'nd-lf', rules: D.DEFAULT_RULES,
      classSize: function (r) {
        var n = (typeof league !== 'undefined' && league ? league : window.HDTeams.defaultLeague()).length;
        return window.HDDraftRules.classSize(Object.assign({}, typeof dsui !== 'undefined' && dsui ? dsui.values() : {}, r), n);
      },
      onChange: function () { if (leaguePresets) leaguePresets.refresh(); }
    });
    lfui.sections.forEach(function (sec) { $('[data-life-rules]').appendChild(sec); });
    $('[data-lf-defaults]').addEventListener('click', function () { lfui.set(D.DEFAULT_RULES); if (leaguePresets) leaguePresets.refresh(); });
    // League Events (scripts/life-settings-ui.js, group 'league')
    var leui = window.HDLifeSettingsUI.build({ group: 'league', prefix: 'nd-le', rules: D.DEFAULT_RULES, onChange: function () { if (leaguePresets) leaguePresets.refresh(); } });
    leui.sections.forEach(function (sec) { $('[data-league-events]').appendChild(sec); });
    $('[data-le-defaults]').addEventListener('click', function () { leui.set(D.DEFAULT_RULES); if (leaguePresets) leaguePresets.refresh(); });
    // Financial Rules (scripts/financial-settings-ui.js)
    var fsui = window.HDFinancialSettingsUI.build({
      prefix: 'nd-fs', rules: D.DEFAULT_RULES,
      rosterSize: function () { return typeof ruleEls !== 'undefined' && ruleEls.rosterSize ? Number(ruleEls.rosterSize.value) || D.DEFAULT_RULES.rosterSize : D.DEFAULT_RULES.rosterSize; },
      onChange: function () { if (typeof updateRuleDetails === 'function' && ruleEls.densityRules) updateRuleDetails('fs'); if (leaguePresets) leaguePresets.refresh(); }
    });
    fsui.sections.forEach(function (sec) { $('[data-financial-rules]').appendChild(sec); });
    $('[data-fs-defaults]').addEventListener('click', function () {
      fsui.set(D.DEFAULT_RULES);
      if (leaguePresets) leaguePresets.refresh();
    });
    $('[data-ds-defaults]').addEventListener('click', function () {
      dsui.set(D.DEFAULT_RULES);
      if (leaguePresets) leaguePresets.refresh();
    });
    $('[data-sched-defaults]').addEventListener('click', function () {
      sched.set(window.HDScheduleSettingsUI.standardRules(sched.values().calendarFormat));   // keeps the calendar format
      if (leaguePresets) leaguePresets.refresh();
    });
    $('[data-roster-hint]').textContent = 'Players per team, ' + O.rosterSize.min + '–' + O.rosterSize.max + '. Rosters are generated at this size.';

    function checked(name) {
      var r = root.querySelector('input[name="' + name + '"]:checked');
      return r ? r.value : null;
    }
    function rulesValues() {
      return Object.assign({
        difficulty: checked('nd-difficulty'),
        rosterSize: ruleEls.rosterSize.value,
        quarterMinutes: ruleEls.quarterMinutes.value, overtimeMinutes: ruleEls.overtimeMinutes.value, shotClock: ruleEls.shotClock.value, foulLimit: ruleEls.foulLimit.value,
        backToBacks: ruleEls.backToBacks.value,
        holidayGames: ruleEls.holidayGames.value,
        travelOptimization: ruleEls.travelOptimization.value, densityRules: ruleEls.densityRules.value
      }, sched.values(), pfui.values(), typeof asui !== 'undefined' && asui ? asui.values() : {}, psui.values(), dsui.values(), typeof fsui !== 'undefined' && fsui ? fsui.values() : {}, typeof tzui !== 'undefined' && tzui ? tzui.values() : {}, typeof lfui !== 'undefined' && lfui ? lfui.values() : {}, typeof leui !== 'undefined' && leui ? leui.values() : {});
    }
    function setRules(r) {
      sched.set(r);
      pfui.set(r);
      asui.set(r);
      psui.set(r);
      dsui.set(r);
      fsui.set(r);
      tzui.set(r);
      lfui.set(r);
      leui.set(r);
      root.querySelector('input[name="nd-difficulty"][value="' + r.difficulty + '"]').checked = true;
      ruleEls.rosterSize.value = String(r.rosterSize);
      SCHED.forEach(function (x) { var v = r[x[0]] != null ? r[x[0]] : D.DEFAULT_RULES[x[0]]; ruleEls[x[0]].value = String(v); });
      showRuleErrors({});
      updateRuleDetails();
    }
    var RULE_ERROR_INPUT = { rosterSize: 'rosterSize' };
    function showRuleErrors(errors) {
      if (typeof psui !== 'undefined' && psui) psui.showErrors(errors);
      if (typeof asui !== 'undefined' && asui) asui.showErrors(errors);
      if (typeof tzui !== 'undefined' && tzui) tzui.showErrors(errors);
      if (typeof lfui !== 'undefined' && lfui) lfui.showErrors(errors);
      if (typeof leui !== 'undefined' && leui) leui.showErrors(errors);
      if (typeof dsui !== 'undefined' && dsui) dsui.showErrors(errors);
      if (typeof fsui !== 'undefined' && fsui) fsui.showErrors(errors);
      Object.keys(RULE_ERROR_INPUT).forEach(function (k) {
        var msg = errors[k] || '';
        $('[data-rule-error="' + k + '"]').textContent = msg;
        ruleEls[RULE_ERROR_INPUT[k]].setAttribute('aria-invalid', msg ? 'true' : 'false');
      });
    }
    var inDetails = false;     // a panel refreshing the others calls back here: refresh each panel once
    function updateRuleDetails(fromSched) {
      if (!inDetails) {
        inDetails = true;
        try {
          if (!fromSched) sched.refresh();
          if (fromSched !== 'pf' && typeof pfui !== 'undefined' && pfui) pfui.refresh();     // the playoff panel follows the league and the calendar
          if (fromSched !== 'ps' && typeof psui !== 'undefined' && psui) psui.refresh();     // estimates follow the league size and roster size
          if (fromSched !== 'as' && typeof asui !== 'undefined' && asui) asui.refresh();     // the projected break follows the season settings; host cities the league
          if (fromSched !== 'ds' && typeof dsui !== 'undefined' && dsui) dsui.refresh();     // lottery teams follow the league and the playoff format
          if (fromSched !== 'fs' && typeof fsui !== 'undefined' && fsui) fsui.refresh();     // the affordability warning follows the roster size
          if (fromSched !== 'tz' && typeof tzui !== 'undefined' && tzui) tzui.refresh();
        } finally { inDetails = false; }
      }
      var v = rulesValues();
      $('[data-rule-detail="difficulty"]').textContent = (O.difficulty[v.difficulty] || {}).detail || '';
      SCHED.forEach(function (x) {
        var GAME_DETAIL = {
          quarterMinutes: (function () { var g = D.gameLength(v); return 'Regulation: ' + g.regulation + '-minute games (4 × ' + g.quarter + '). Rotations share ' + g.pool + ' minutes.'; })(),
          overtimeMinutes: 'Each overtime period, if the game is tied after regulation.', shotClock: 'Resets to 14 seconds after an offensive rebound.', foulLimit: 'Personal fouls before a player fouls out.' };
        if (Array.isArray(O[x[0]])) { $('[data-rule-detail="' + x[0] + '"]').textContent = GAME_DETAIL[x[0]] || ''; return; }
        $('[data-rule-detail="' + x[0] + '"]').textContent = (O[x[0]][v[x[0]]] || {}).detail || '';
      });
      // "Custom" badge on the tab when anything differs from the defaults
      var check = D.validateRules(v);
      var def = D.DEFAULT_RULES;
      var custom = !check.valid || Object.keys(def).some(function (k) { return check.values[k] !== def[k]; });
      $('[data-rules-badge]').hidden = !custom;
    }
    $('#nd-panel-rules').addEventListener('input', function (e) {
      if (e.target.closest('.sch-panel')) return;
      if (e.target === ruleEls.rosterSize) {
        var digits = ruleEls.rosterSize.value.replace(/\D/g, '').slice(0, 2);
        if (digits !== ruleEls.rosterSize.value) ruleEls.rosterSize.value = digits;
      }
      if (submitted) showRuleErrors(D.validateRules(rulesValues()).errors);
      updateRuleDetails();
    });
    $('#nd-panel-rules').addEventListener('change', function (e) { if (!e.target.closest('.sch-panel')) updateRuleDetails(); });
    $$('[data-roster-step]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var n = parseInt(ruleEls.rosterSize.value, 10);
        if (isNaN(n)) n = D.DEFAULT_RULES.rosterSize;
        else n += Number(btn.getAttribute('data-roster-step'));
        ruleEls.rosterSize.value = String(Math.min(O.rosterSize.max, Math.max(O.rosterSize.min, n)));
        if (submitted) showRuleErrors(D.validateRules(rulesValues()).errors);
        updateRuleDetails();
      });
    });
    $('[data-rules-reset]').addEventListener('click', function () { setRules(D.DEFAULT_RULES); if (leaguePresets) leaguePresets.refresh(); });

    /* --- League Presets (scripts/presets.js, preset-ui.js) ----------------- */
    var PR = window.HDPresets;
    var leaguePresets = window.HDPresetUI && PR ? window.HDPresetUI.bar({
      category: 'league',
      mount: $('[data-nd-league-presets]'),
      getConfig: function (o) { return PR.leagueConfig(setupValues(), rulesValues(), { exclude: (o && o.exclude) || [] }); },
      apply: function (config, o) {
        if (o && o.restore) inputs.inauguralYear.value = String(defaultYear());
        else {
          // Excluded fields aren't in the preset and stay as they are
          PR.SETUP_FIELDS.forEach(function (f) { if (config.setup[f] !== undefined) inputs[f].value = String(config.setup[f]); });
        }
        var r = {};
        Object.keys(D.DEFAULT_RULES).forEach(function (k) { r[k] = config.rules && config.rules[k] !== undefined ? config.rules[k] : D.DEFAULT_RULES[k]; });
        setRules(r);
        updateSeasonLabel();
        if (submitted) showErrors(D.validateSetup(setupValues()).errors);
      },
      canSave: function (o) {
        var rules = D.validateRules(rulesValues());
        if (!rules.valid) return 'Fix the League Rules before saving: ' + rules.errors[Object.keys(rules.errors)[0]];
        if (o) {
          var errs = D.validateSetup(setupValues()).errors;
          var bad = PR.SETUP_FIELDS.filter(function (f) { return errs[f] && (o.exclude || []).indexOf(f) === -1; })[0];
          if (bad) return PR.SETUP_LABELS[bad] + ': ' + errs[bad] + ' (or leave it out of the preset).';
        }
        return null;
      }
    }) : null;
    form.addEventListener('input', function () { if (leaguePresets) leaguePresets.refresh(); });
    form.addEventListener('change', function () { if (leaguePresets) leaguePresets.refresh(); });
    form.addEventListener('click', function (e) { if (leaguePresets && e.target.closest('[data-year-step], [data-roster-step], [data-name]')) setTimeout(leaguePresets.refresh, 0); });

    /* --- "Last used" names ---------------------------------------------- */
    var recent = window.HDRecentNames;
    var RECENT_FIELDS = { league: 'leagueName', gm: 'gmName' };
    var RECENT_LABELS = { league: 'league name', gm: 'GM name' };
    function renderRecent(field) {
      var box = $('[data-recent="' + field + '"]');
      var names = recent ? recent.get(field) : [];
      box.textContent = '';
      box.hidden = names.length === 0;
      if (!names.length) return;
      box.appendChild(el('span', { class: 'nd-recent-label', id: 'nd-recent-' + field, text: 'Last used' }));
      var list = el('div', { class: 'nd-recent-list', role: 'group', 'aria-labelledby': 'nd-recent-' + field });
      names.forEach(function (name) {
        list.appendChild(el('button', { class: 'nd-chip', type: 'button', title: name, 'aria-label': 'Use ' + RECENT_LABELS[field] + ' ' + name, text: name, 'data-name': name }));
      });
      list.appendChild(el('button', { class: 'nd-chip-clear', type: 'button', 'aria-label': 'Clear recent ' + RECENT_LABELS[field] + 's', text: 'Clear', 'data-clear': field }));
      box.appendChild(list);
    }
    function renderAllRecent() { renderRecent('league'); renderRecent('gm'); }
    Object.keys(RECENT_FIELDS).forEach(function (field) {
      $('[data-recent="' + field + '"]').addEventListener('click', function (e) {
        var chip = e.target.closest('[data-name]');
        var input = inputs[RECENT_FIELDS[field]];
        if (chip) {
          input.value = chip.getAttribute('data-name');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus();
        } else if (e.target.closest('[data-clear]')) {
          recent.clear(field);
          renderRecent(field);
          input.focus();
        }
      });
    });
    // Seed from existing dynasties (no-op once a list exists), then show
    // the chips. Runs at start-up and every time step 1 is shown.
    function refreshRecent() {
      if (recent && saves && saves.list) {
        return saves.list().then(function (rows) { recent.seedFrom(rows); }).catch(function () {}).then(renderAllRecent);
      }
      renderAllRecent();
      return Promise.resolve();
    }
    refreshRecent();

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      submitted = true;
      var result = D.validateSetup(setupValues());
      var rules = D.validateRules(rulesValues());
      showErrors(result.errors);
      showRuleErrors(rules.errors);
      if (!result.valid) {
        selectTab('details');
        var firstBad = Object.keys(inputs).filter(function (f) { return result.errors[f]; })[0];
        inputs[firstBad].focus();
        return;
      }
      var schedCheck = sched.refresh(), pfCheck = pfui.refresh(), asCheck = asui.refresh(), dsCheck = dsui.refresh(), fsCheck = fsui.refresh(), tzCheck = tzui.refresh(), lfCheck = lfui.refresh(), leCheck = leui.refresh();
      if (!rules.valid || Object.keys(schedCheck.errors).length || Object.keys(pfCheck.errors).length || Object.keys(asCheck.errors).length || Object.keys(dsCheck.errors).length || Object.keys(fsCheck.errors).length || Object.keys(tzCheck.errors).length || Object.keys(lfCheck.errors).length || Object.keys(leCheck.errors).length) {
        selectTab('rules');
        asui.showErrors(Object.assign({}, rules.errors, asCheck.errors));
        dsui.showErrors(Object.assign({}, rules.errors, dsCheck.errors));
        fsui.showErrors(Object.assign({}, rules.errors, fsCheck.errors));
        tzui.showErrors(Object.assign({}, rules.errors, tzCheck.errors));
        lfui.showErrors(Object.assign({}, rules.errors, lfCheck.errors));
        leui.showErrors(Object.assign({}, rules.errors, leCheck.errors));
        var badKey = Object.keys(RULE_ERROR_INPUT).filter(function (k) { return rules.errors[k]; })[0];
        if (badKey) ruleEls[RULE_ERROR_INPUT[badKey]].focus();
        else if (!sched.focusError() && !pfui.focusError() && !asui.focusError() && !dsui.focusError() && !fsui.focusError() && !tzui.focusError() && !lfui.focusError() && !leui.focusError()) { var pb = root.querySelector('.ps-panel [aria-invalid="true"]'); if (pb) pb.focus(); }
        return;
      }
      options.navigate(2);
    });

    /* ------------------------------------------------------------------
       STEP 2 — Select Franchise
       ------------------------------------------------------------------ */
    var teamList = $('[data-nd-teams]');
    var nextBtn2 = $('[data-nd-next-2]');
    var searchInput = $('#nd-search');
    var sortSelect = $('#nd-sort');
    var view = { conference: 'all', query: '', sort: 'city' };
    var cards = {};          // team id -> <label>
    var selectedId = null;
    // The league being set up: editable copies of the default franchises,
    // changed through Customize (edit / relocate / delete).
    var T = window.HDTeams;
    var league = T.defaultLeague();
    function teamById(id) { return league.filter(function (t) { return t.id === id; })[0] || null; }
    function playoffNeed() {
      return D.playoffTeamsPerConference(D.validateRules(rulesValues()).values);
    }
    function leagueProblems() {
      var errs = T.validateLeague(league, { minPerConference: playoffNeed() }).errors;
      // The schedule must be possible with these teams and this season length
      var rv = D.validateRules(rulesValues());
      if (!errs.length && rv.valid && window.HDSchedule) errs = errs.concat(window.HDSchedule.validateConfig(league, rv.values, (D.parseYear(inputs.inauguralYear.value) || new Date().getFullYear()) - 1));
      // the playoff format must fit the league as customized (conference halves, enough teams)
      var pp = !errs.length && rv.valid ? D.playoffProblem(rv.values, league) : null;
      if (pp) errs.push(pp.text + ' (League Rules › Playoffs)');
      // the lottery must fit the league as customized (League Rules › Draft & Lottery)
      var dp = !errs.length && rv.valid ? window.HDDraftRules.problem(rv.values, league) : null;
      if (dp) errs.push(dp.text + ' (League Rules › Draft & Lottery)');
      return errs;
    }

    function swatches(team, className) {
      var wrap = el('span', { class: 'hd-swatches' + (className ? ' ' + className : ''), 'aria-hidden': 'true' });
      ['primary', 'secondary', 'tertiary'].forEach(function (role) {
        wrap.appendChild(el('span', { class: 'hd-swatch', title: role + ' ' + team.colors[role], style: { '--swatch': team.colors[role] } }));
      });
      return wrap;
    }

    function ovrBlock(team) {
      return el('span', { class: 'nd-team-ovr' }, [
        window.HDRatings.el(team.overall, { className: 'nd-ovr-num' }),
        el('span', { class: 'nd-ovr-label', text: 'OVR' })
      ]);
    }

    function teamLogo(team, className, size) {
      return el('img', { class: className, src: team.logo, alt: '', width: size, height: size, decoding: 'async' });
    }

    function renderTeams() {
      teamList.textContent = '';
      cards = {};
      league.forEach(function (raw) {
        var team = T.normalize(raw);
        team.fullName = T.fullName(team);
        var conf = F.conference(team.conference);
        var market = F.marketSize(team.marketSize);
        var input = el('input', {
          class: 'hd-visually-hidden', type: 'radio', name: 'nd-franchise', value: team.id,
          'aria-label': team.fullName + ', ' + conf.name + ', ' + market.label + ' market, overall ' + team.overall
        });
        var card = el('span', { class: 'hd-option-card nd-team-card', style: { '--team-primary': team.colors.primary } }, [
          teamLogo(team, 'nd-team-logo', 48),
          el('span', { class: 'nd-team-main' }, [
            el('span', { class: 'nd-team-name', text: team.fullName }),
            el('span', { class: 'nd-team-abbr', text: team.abbreviation }),
            el('span', { class: 'nd-team-meta' }, [
              swatches(team),
              el('span', { class: 'nd-team-meta-text', text: conf.shortName + ' · ' + market.label + ' market' })
            ])
          ]),
          el('span', { class: 'nd-col' }, [swatches(team)]),
          el('span', { class: 'nd-col', text: conf.shortName }),
          el('span', { class: 'nd-col', text: market.label }),
          ovrBlock(team),
          el('span', { class: 'hd-check', 'aria-hidden': 'true', html: CHECK_SVG })
        ]);
        if (team.id === selectedId) input.checked = true;
        var label = el('label', { class: 'hd-option nd-team', 'data-id': team.id }, [input, card]);
        cards[team.id] = label;
        teamList.appendChild(label);
      });
    }

    var SORTS = {
      city: function (a, b) { return a.city.localeCompare(b.city) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id); },
      overall: function (a, b) { return b.overall - a.overall || SORTS.city(a, b); },
      market: function (a, b) {
        return F.marketSize(b.marketSize).rank - F.marketSize(a.marketSize).rank || SORTS.city(a, b);
      }
    };

    function applyView() {
      var q = normalize(view.query.trim());
      var sorted = league.map(T.normalize).sort(SORTS[view.sort]);
      var shown = 0;
      sorted.forEach(function (team) {
        var matchConf = view.conference === 'all' || team.conference === view.conference;
        // Match from the start of any word: "los" finds Los Angeles, not Apollos.
        var matchQuery = !q || [T.fullName(team), team.abbreviation].some(function (s) {
          var hay = normalize(s);
          return hay.indexOf(q) === 0 || hay.indexOf(' ' + q) !== -1;
        });
        var visible = matchConf && matchQuery;
        var card = cards[team.id];
        card.hidden = !visible;
        teamList.appendChild(card);        // re-append in sorted order (keeps state)
        if (visible) shown++;
      });
      $('[data-nd-empty]').hidden = shown !== 0;
      $('[data-nd-count]').textContent = shown === league.length
        ? 'Showing all ' + shown + ' franchises'
        : 'Showing ' + shown + ' of ' + league.length + ' franchises';
    }

    // League-level problems (e.g. too few teams in a conference for the
    // chosen playoff format) block Continue and are explained here.
    function renderLeagueStatus() {
      var problems = leagueProblems();
      $('[data-nd-league-error]').textContent = problems.length
        ? problems[0] + (/playoff|needs at least/.test(problems[0]) ? ' Change the playoff format in League Rules (step 1) or restore teams in Customize.' : '')
        : '';
      $('[data-nd-custom-badge]').hidden = !T.isCustomized(league);
      return problems.length === 0;
    }

    function renderSelection() {
      var info = $('[data-nd-selection-info]');
      info.textContent = '';
      var team = selectedId ? teamById(selectedId) : null;
      var leagueOk = renderLeagueStatus();
      nextBtn2.disabled = !team || !leagueOk;
      if (!team) {
        info.appendChild(el('span', { class: 'nd-selection-empty', text: 'Select a franchise to continue.' }));
        return;
      }
      info.appendChild(teamLogo(team, '', 40));
      info.appendChild(el('span', { class: 'nd-selection-text' }, [
        el('span', { class: 'hd-eyebrow', text: 'Your franchise' }),
        el('span', { class: 'nd-selection-name', text: T.fullName(team) })
      ]));
      var ovr = ovrBlock(team);
      ovr.classList.add('nd-selection-ovr');
      info.appendChild(ovr);
    }

    teamList.addEventListener('change', function (e) {
      if (e.target.name !== 'nd-franchise') return;
      selectedId = e.target.value;
      renderSelection();
    });

    $$('input[name="nd-conference"]').forEach(function (radio) {
      radio.addEventListener('change', function () { view.conference = radio.value; applyView(); });
    });
    searchInput.addEventListener('input', function () { view.query = searchInput.value; applyView(); });
    sortSelect.addEventListener('change', function () { view.sort = sortSelect.value; applyView(); });

    nextBtn2.addEventListener('click', function () {
      if (selectedId && teamById(selectedId) && renderLeagueStatus()) options.navigate(3);
    });

    // Randomize: picks a franchise at random from the teams currently
    // shown (respects the conference filter and search).
    $('[data-nd-random]').addEventListener('click', function () {
      var visible = league.filter(function (t) { return cards[t.id] && !cards[t.id].hidden; });
      var pool = visible.length ? visible : league;
      if (pool.length > 1 && selectedId) pool = pool.filter(function (t) { return t.id !== selectedId; });
      var pick = pool[Math.floor(Math.random() * pool.length)];
      if (!pick) return;
      var card = cards[pick.id];
      if (card.hidden) {
        // nothing visible matched: clear the filters so the pick can be seen
        view = { conference: 'all', query: '', sort: view.sort };
        $('input[name="nd-conference"][value="all"]').checked = true;
        searchInput.value = '';
        applyView();
      }
      var radio = card.querySelector('input');
      radio.checked = true;
      selectedId = pick.id;
      renderSelection();
      card.classList.toggle('is-picked', false);
      void card.offsetWidth;                     // restart the highlight
      card.classList.toggle('is-picked', true);
      card.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      radio.focus({ preventScroll: true });
    });

    // Customize: edit / relocate / delete teams in the league being set up.
    function setLeague(teams) {
      league = teams;
      if (selectedId && !teamById(selectedId)) selectedId = null;   // that franchise is gone: pick again
      renderTeams();
      applyView();
      renderSelection();
      if (franchisePresets) franchisePresets.refresh();
    }
    var editor = window.HDLeagueEditor.init({
      dialog: document.getElementById('league-editor'),
      onChange: setLeague
    });

    /* --- Franchise Presets ---------------------------------------------- */
    var franchisePresets = window.HDPresetUI && PR ? window.HDPresetUI.bar({
      category: 'franchises',
      mount: $('[data-nd-franchise-presets]'),
      getConfig: function (o) { return PR.franchiseConfig(league, { strength: o && o.strength }); },
      apply: function (config) { setLeague(config.teams.map(T.copy)); },
      canSave: function () {
        var v = T.validateLeague(league);
        return v.valid ? null : 'Fix the league before saving: ' + v.errors[0];
      }
    }) : null;
    $('[data-nd-customize]').addEventListener('click', function () {
      editor.open(league, { minPerConference: playoffNeed(), selectedId: selectedId });
    });

    /* ------------------------------------------------------------------
       STEP 3 — Confirm Dynasty
       ------------------------------------------------------------------ */
    var review = $('[data-nd-review]');
    var beginBtn = $('[data-nd-begin]');
    var saveError = $('[data-nd-save-error]');

    function renderReview() {
      var setup = D.validateSetup(setupValues()).values;
      var rs = D.rulesSummary(D.validateRules(rulesValues()).values);
      var team = T.normalize(teamById(selectedId));
      team.fullName = T.fullName(team);
      var conf = F.conference(team.conference);
      var division = F.division(team.division);
      var market = F.marketSize(team.marketSize);

      review.textContent = '';
      review.style.setProperty('--team-primary', team.colors.primary);

      review.appendChild(el('div', { class: 'nd-review-hero' }, [
        teamLogo(team, 'nd-review-logo', 96),
        el('div', { class: 'nd-review-ident' }, [
          el('p', { class: 'hd-eyebrow', text: 'Your franchise' }),
          el('h2', { class: 'nd-review-name', text: team.fullName }),
          el('p', { class: 'nd-review-sub', text: team.abbreviation + ' · ' + conf.name }),
          el('span', { class: 'nd-tier', text: F.ratingTier(team.overall) })
        ]),
        ovrBlock(team)
      ]));

      var palette = el('ul', { class: 'nd-palette', 'aria-label': 'Team colors' });
      ['primary', 'secondary', 'tertiary'].forEach(function (role) {
        palette.appendChild(el('li', null, [
          el('span', { class: 'hd-swatch', style: { '--swatch': team.colors[role] }, 'aria-hidden': 'true' }),
          el('span', { class: 'nd-palette-text' }, [
            el('span', { class: 'nd-palette-role', text: role.charAt(0).toUpperCase() + role.slice(1) }),
            el('span', { class: 'nd-palette-hex', text: team.colors[role].toUpperCase() })
          ])
        ]));
      });
      review.appendChild(palette);

      var details = [
        ['League', setup.leagueName],
        ['General Manager', setup.gmName],
        ['Inaugural Season', window.HDSeason.fromInauguralYear(setup.inauguralYear).label],
        ['Conference', conf.name + (division ? ' · ' + division.name : '')],
        ['Market Size', market.label + ' · ' + team.population.toLocaleString('en-US') + ' metro population'],
        ['Arena', team.arenaName + ' · ' + team.arenaCapacity.toLocaleString('en-US') + ' seats'],
        ['Team Overall', [window.HDRatings.el(team.overall), document.createTextNode(' · ' + F.ratingTier(team.overall))]],
        ['Season & Playoffs', rs.season + ' · ' + rs.playoffs],
        ['Players', rs.players + ' · ' + rs.roster],
        ['Coaches', rs.coaches],
        ['Owners', rs.owners],
        ['Difficulty', rs.difficulty],
        ['Game Length', rs.gameLength],
        ['Salary Cap / Tax Line', rs.salaryCap + ' / ' + rs.luxuryTax]
      ];
      var dl = el('dl', { class: 'nd-details' });
      details.forEach(function (row) {
        dl.appendChild(el('div', null, [el('dt', { text: row[0] }), Array.isArray(row[1]) ? el('dd', null, row[1]) : el('dd', { text: row[1] })]));
      });
      review.appendChild(dl);
      saveError.textContent = '';
    }

    beginBtn.addEventListener('click', function () {
      if (beginBtn.disabled) return;
      beginBtn.disabled = true;
      var setup = D.validateSetup(setupValues()).values;
      var dyn;
      try {
        dyn = D.createDynasty({
          leagueName: setup.leagueName,
          gmName: setup.gmName,
          inauguralYear: String(setup.inauguralYear),
          franchiseId: selectedId,
          rules: rulesValues(),
          teams: league
        }, F);
      } catch (err) {
        saveError.textContent = 'Something went wrong creating the dynasty. Please go back and check your setup.';
        beginBtn.disabled = false;
        return;
      }
      saves.create(dyn).then(function () {
        // Only remembered once the dynasty is safely saved.
        if (recent) { recent.remember('league', setup.leagueName); recent.remember('gm', setup.gmName); }
        options.onComplete(dyn);
      }).catch(function (err) {
        // Persistence failed: say so, keep the user's choices, allow retry.
        saveError.textContent = 'Your dynasty wasn’t saved. ' + (err && err.message ? err.message : '');
        beginBtn.disabled = false;
      });
    });

    $('[data-nd-prev]').addEventListener('click', function () { options.back(); });
    $('[data-nd-back]').addEventListener('click', function () { options.back(); });

    /* ------------------------------------------------------------------
       Step switching
       ------------------------------------------------------------------ */
    function allowedStep(step) {
      step = Math.max(1, Math.min(3, Number(step) || 1));
      if (step > 1 && !setupIsValid()) return 1;
      if (step > 2 && (!selectedId || !teamById(selectedId) || leagueProblems().length)) return 2;
      return step;
    }

    function show(step) {
      step = allowedStep(step);
      current = step;
      steps.forEach(function (s) { s.hidden = Number(s.getAttribute('data-step')) !== step; });
      $$('.nd-progress-step').forEach(function (li) {
        var n = Number(li.getAttribute('data-progress'));
        li.classList.toggle('is-done', n < step);
        if (n === step) li.setAttribute('aria-current', 'step');
        else li.removeAttribute('aria-current');
      });
      if (step === 1) refreshRecent();        // names may have changed since last visit
      if (step === 2) renderSelection();      // playoff format may have changed
      if (step === 3) renderReview();
      if (step === 3) beginBtn.disabled = false;
      root.scrollTop = 0;
      var title = $('.nd-step[data-step="' + step + '"] [data-step-title]');
      if (title) title.focus({ preventScroll: true });
      return step;
    }

    function reset() {
      form.reset();
      inputs.inauguralYear.value = String(defaultYear());
      submitted = false;
      showErrors({});
      setRules(D.DEFAULT_RULES);
      selectTab('details');
      renderAllRecent();
      updateSeasonLabel();
      selectedId = null;
      league = T.defaultLeague();
      renderTeams();
      if (leaguePresets) leaguePresets.reset();
      if (franchisePresets) franchisePresets.reset();
      view = { conference: 'all', query: '', sort: 'city' };
      $('input[name="nd-conference"][value="all"]').checked = true;
      searchInput.value = '';
      sortSelect.value = 'city';
      applyView();
      renderSelection();
      saveError.textContent = '';
    }

    reset();

    return { show: show, reset: reset, current: function () { return current; } };
  }

  window.HDNewDynasty = { init: init };
})();
