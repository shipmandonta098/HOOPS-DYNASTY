/* ==========================================================================
   HOOPS DYNASTY — Simulation Tendencies settings (shared by Settings ›
   Tendencies and New Dynasty › League Rules). Rendering only: the values are
   validated by HDDynasty.validateRules (HDSimTendencies.validate) and the
   presets come from HDSimTendencies.PRESETS and the device's saved tendency
   presets (HDPresetStore, HDPresets category 'tendencies').

   Sections: Simulation Presets (the built-in presets and the user's saved
   ones; reads Custom once anything differs; Save as Preset / Delete preset),
   Pace, Shooting Tendencies, Defensive Tendencies, Possession Tendencies,
   Advanced Tendencies (collapsible), Simulation Testing (Settings) and the Tendencies Summary (problems,
   warnings for extreme or zero settings, when changes apply). Every setting:
   name, number box, its default, a short description with what 0 means, and
   its own Reset. Nothing is saved to the league by adjusting a field; a saved
   preset is stored on this device, apart from any dynasty.

   HDTendenciesSettingsUI.build(opts) -> { sections: [Element], values(), set(rules), refresh() -> { errors },
                                          showErrors(errors), focusError() }
     opts.prefix     unique id prefix
     opts.rules      initial rule values
     opts.timing()   optional text: when changes take effect
     opts.onChange() called after every change
     opts.testSave() optional: the dynasty to test against (Settings). Adds Simulation Testing: a test of
                     10–1,000 games on a throwaway copy (HDSimTest), these settings against the defaults
     opts.testNote   optional text in place of the test (New Dynasty: no league yet)
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function Z() { return window.HDSimTendencies; }
  function Store() { return window.HDPresetStore; }
  function Pr() { return window.HDPresets; }

  var GROUPS = [
    ['pace', 'Pace', 'How many possessions teams get. Coaches still set their own tempo around it.'],
    ['shooting', 'Shooting Tendencies', 'How often teams shoot threes, and how well every kind of shot goes in.'],
    ['defense', 'Defensive Tendencies', 'Blocks, steals and fouls.'],
    ['possession', 'Possession Tendencies', 'Turnovers, offensive rebounds and ball movement.'],
    ['advanced', 'Advanced Tendencies', 'Shot selection and play types: midrange, inside, dunks, fast breaks and isolation.']
  ];
  var DEFAULT_TEXT = 'Tendency defaults filled in: pace 100 and every multiplier 1.00, the game as it is calibrated.';

  function build(opts) {
    var T = Z(), P = opts.prefix, inputs = {}, errs = {}, resets = {}, custom = [], sections = [];
    var r0 = T.normalize(Object.assign({}, T.DEFAULTS, opts.rules || {}));
    function fid(k) { return P + '-' + k; }
    function changed() { if (opts.onChange) opts.onChange(); }

    /* --- one setting ------------------------------------------------------- */
    function row(k) {
      var L = T.LIMITS[k], pace = k === 'tendPace';
      inputs[k] = el('input', { class: 'hd-input ds-num tz-num', type: 'text', inputmode: pace ? 'numeric' : 'decimal', maxlength: pace ? '3' : '4', id: fid(k),
        value: T.fmt(k, r0[k]), 'data-tz': k, 'aria-describedby': fid(k) + '-hint ' + fid(k) + '-error' });
      resets[k] = el('button', { class: 'hd-btn is-quiet tz-reset', type: 'button', 'data-tz-reset': k, 'aria-label': 'Reset ' + T.LABELS[k] + ' to ' + T.fmt(k, T.DEFAULTS[k]), text: 'Reset' });
      errs[k] = el('p', { class: 'hd-error', id: fid(k) + '-error', 'data-tz-error': k });
      var hintText = T.HELP[k] + (pace ? ' Range ' + L[0] + '–' + L[1] + '.' : ' Range 0.00–2.00; 0 means ' + T.ZERO[k] + '.');
      return el('div', { class: 'hd-field gss-field tz-field', 'data-field': k, 'data-tz-field': k }, [
        el('div', { class: 'tz-row' }, [
          el('label', { class: 'hd-label tz-label', for: fid(k), text: T.LABELS[k] }),
          el('div', { class: 'tz-control' }, [inputs[k], el('span', { class: 'tz-default', text: 'Default ' + T.fmt(k, T.DEFAULTS[k]) }), resets[k]])
        ]),
        el('p', { class: 'hd-hint', id: fid(k) + '-hint', text: hintText }),
        errs[k]
      ]);
    }
    function panel(g, title, sub, body) {
      return el('section', { class: 'hd-panel gs-panel sch-panel tz-panel', 'aria-labelledby': fid('h-' + g), 'data-tz-group': g }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-' + g), text: title }),
        el('p', { class: 'tz-sub', text: sub })
      ].concat(body));
    }

    /* --- presets ------------------------------------------------------------ */
    var presetSel = el('select', { class: 'hd-select', id: fid('preset'), 'data-tz-preset': '', 'aria-describedby': fid('preset') + '-desc' });
    var presetDesc = el('p', { class: 'hd-hint', id: fid('preset') + '-desc', 'data-tz-preset-desc': '' });
    var saveName = el('input', { class: 'hd-input', type: 'text', maxlength: '60', id: fid('preset-name'), 'data-tz-preset-name': '', placeholder: 'Preset name' });
    var saveErr = el('p', { class: 'hd-error', 'data-tz-preset-error': '', role: 'alert' });
    var saveForm = el('div', { class: 'tz-save', hidden: true, 'data-tz-save-form': '' }, [
      el('label', { class: 'hd-label', for: fid('preset-name'), text: 'Name this preset' }),
      el('div', { class: 'tz-save-row' }, [saveName,
        el('button', { class: 'hd-btn is-primary', type: 'button', 'data-tz-save-confirm': '', text: 'Save preset' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-tz-save-cancel': '', text: 'Cancel' })]),
      saveErr
    ]);
    var delBtn = el('button', { class: 'hd-btn is-quiet', type: 'button', hidden: true, 'data-tz-delete': '', text: 'Delete preset' });
    var presetNote = el('p', { class: 'tz-note', 'data-tz-preset-note': '', 'aria-live': 'polite' });
    function fillPresets() {
      var cur = presetSel.value;
      presetSel.textContent = '';
      var gB = el('optgroup', { label: 'Built-in' }, T.PRESET_IDS.map(function (id) { return el('option', { value: id, text: T.PRESETS[id].name }); }));
      presetSel.appendChild(gB);
      if (custom.length) presetSel.appendChild(el('optgroup', { label: 'Your presets' }, custom.map(function (p) { return el('option', { value: p.id, text: p.name }); })));
      presetSel.appendChild(el('option', { value: 'custom', text: 'Custom' }));
      if (cur) presetSel.value = cur;
    }
    function loadCustom() {
      if (!Store() || !Pr()) return Promise.resolve();
      return Store().list('tendencies').then(function (list) {
        custom = (list || []).map(function (p) { return { id: p.id, name: p.name, values: Object.assign({}, T.DEFAULTS, p.config.rules) }; })
          .sort(function (a, b) { return a.name.localeCompare(b.name); });
        fillPresets(); syncPreset();
      }).catch(function () { /* no preset storage: built-ins only */ });
    }
    function syncPreset() {
      var v = values(), valid = !T.validate(v).length, id = valid ? T.presetOf(v, custom) : 'custom';
      presetSel.value = id;
      var c = custom.filter(function (p) { return p.id === id; })[0];
      presetDesc.textContent = id === 'custom' ? 'Your own mix of settings. Save it as a preset to use it again.' : c ? 'Your saved preset.' : T.PRESETS[id].description +
        (id !== 'default' && id !== 'offense' && id !== 'defense' ? ' Inspired by the era, not calibrated to its real statistics.' : '');
      delBtn.hidden = !c;
    }
    fillPresets();

    sections.push(panel('presets', 'Simulation Presets', 'A starting point for every setting below. Change anything afterwards; the preset then reads Custom. Presets only change these tendencies, never other league rules.', [
      el('div', { class: 'hd-field gss-field tz-field' }, [
        el('label', { class: 'hd-label', for: fid('preset'), text: 'Simulation Preset' }),
        el('div', { class: 'hd-select-wrap' }, [presetSel]), presetDesc
      ]),
      el('div', { class: 'tz-actions' }, [el('button', { class: 'hd-btn', type: 'button', 'data-tz-save': '', text: 'Save as Preset' }), delBtn]),
      saveForm, presetNote
    ]));

    /* --- the setting groups ------------------------------------------------ */
    GROUPS.forEach(function (g) {
      var keys = T.KEYS.filter(function (k) { return T.GROUP[k] === g[0]; });
      var body = keys.map(row);
      if (g[0] === 'advanced') {
        var det = el('details', { class: 'tz-details', 'data-tz-advanced': '' }, [el('summary', { class: 'tz-summary-toggle', text: 'Show advanced tendencies' })].concat(body));
        det.addEventListener('toggle', function () { det.querySelector('summary').textContent = det.open ? 'Hide advanced tendencies' : 'Show advanced tendencies'; });
        if (keys.some(function (k) { return r0[k] !== T.DEFAULTS[k]; })) det.open = true;
        body = [det];
      }
      sections.push(panel(g[0], g[1], g[2], body));
    });

    /* --- Simulation Testing (scripts/sim-test.js): Settings only, never the dynasty ---- */
    var test = null;
    if (opts.testSave && window.HDSimTest) {
      var ST = window.HDSimTest;
      test = { size: el('select', { class: 'hd-select', id: fid('test-size'), 'data-tz-test-size': '' }, ST.SIZES.map(function (n) { return el('option', { value: String(n), text: n.toLocaleString('en-US') + ' games', selected: n === 100 }); })),
        run: el('button', { class: 'hd-btn', type: 'button', 'data-tz-test': '', text: 'Test Simulation' }),
        cancel: el('button', { class: 'hd-btn is-quiet', type: 'button', hidden: true, 'data-tz-test-cancel': '', text: 'Cancel test' }),
        bar: el('progress', { class: 'tz-progress', max: '100', value: '0', hidden: true, 'aria-label': 'Test progress' }),
        status: el('p', { class: 'tz-note', 'aria-live': 'polite', 'data-tz-test-status': '' }),
        out: el('div', { class: 'tz-test-out', 'data-tz-test-out': '' }), handle: null, tested: null };
      sections.push(el('section', { class: 'hd-panel gs-panel sch-panel tz-panel ds-wide', 'aria-labelledby': fid('h-test'), 'data-tz-group': 'testing' }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-test'), text: 'Simulation Testing' }),
        el('p', { class: 'tz-sub', text: 'Preview what the settings above do before you save them. The test plays games between your league’s current rosters on a throwaway copy, once with these settings and once with the defaults, and compares the per-team averages. Nothing in your dynasty changes: not the date, standings, stats, injuries, fatigue, morale, contracts, transactions, awards or records.' }),
        el('div', { class: 'tz-test-row' }, [
          el('div', { class: 'hd-field gss-field' }, [el('label', { class: 'hd-label', for: fid('test-size'), text: 'Test size' }), el('div', { class: 'hd-select-wrap' }, [test.size])]),
          el('div', { class: 'tz-actions' }, [test.run, test.cancel])
        ]),
        test.bar, test.status, test.out
      ]));
    } else if (opts.testNote) {
      sections.push(el('section', { class: 'hd-panel gs-panel sch-panel tz-panel ds-wide', 'aria-labelledby': fid('h-test') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-test'), text: 'Simulation Testing' }),
        el('p', { class: 'tz-sub', text: opts.testNote })
      ]));
    }
    function fmtVal(r, v) { return v == null || !isFinite(v) ? '—' : r.fmt === 'p' ? (100 * v).toFixed(1) + '%' : v.toFixed(1); }
    function fmtDiff(r) {
      if (r.diff == null) return '—';
      var d = r.fmt === 'p' ? 100 * r.diff : r.diff, t = Math.abs(d) < 0.05 ? '0.0' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(1);
      return r.fmt === 'p' ? t + ' pp' : t;
    }
    function fmtPct(r) { if (r.pct == null) return '—'; var p = 100 * r.pct; return Math.abs(p) < 0.05 ? '0.0%' : (p > 0 ? '+' : '−') + Math.abs(p).toFixed(1) + '%'; }
    function showResults(sum, tested) {
      var ST = window.HDSimTest, rows = ST.compare(sum);
      test.out.textContent = '';
      test.out.appendChild(el('p', { class: 'sch-problem is-warning', role: 'note' }, [dom.icon ? dom.icon('alert') : null, el('span', { text: ST.noise(sum.games) })].filter(Boolean)));
      if (sum.same) test.out.appendChild(el('p', { class: 'tz-note', text: 'Every setting is at its default, so both columns are the same games.' }));
      test.out.appendChild(el('div', { class: 'ds-table-scroll' }, [el('table', { class: 'ds-table tz-test-table' }, [
        el('caption', { class: 'tz-caption', text: sum.games.toLocaleString('en-US') + ' test games · per team per game unless labeled · pp = percentage points' }),
        el('thead', null, [el('tr', null, ['Statistic', 'Your settings', 'Default', 'Difference', 'Change'].map(function (h, i) { return el('th', { scope: 'col', class: i ? 'is-num' : null, text: h }); }))]),
        el('tbody', null, rows.map(function (r) {
          return el('tr', null, [el('th', { scope: 'row', text: r.label }), el('td', { class: 'is-num', text: fmtVal(r, r.custom) }), el('td', { class: 'is-num', text: fmtVal(r, r.base) }),
            el('td', { class: 'is-num', text: fmtDiff(r) }), el('td', { class: 'is-num', text: fmtPct(r) })]);
        }))
      ])]));
      test.tested = tested;
    }
    function testBusy(on) { test.run.disabled = on; test.size.disabled = on; test.cancel.hidden = !on; test.bar.hidden = !on; }
    function startTest() {
      var v = values();
      if (T.validate(v).length) { test.status.textContent = 'Fix the settings marked above before testing them.'; focusError(); return; }
      var n = Number(test.size.value), job;
      try { job = window.HDSimTest.prepare(opts.testSave(), v, n, 'ui-' + Date.now().toString(36)); }
      catch (err) { test.status.textContent = 'The test couldn’t start: ' + err.message; return; }
      var tested = JSON.stringify(T.normalize(v));
      testBusy(true); test.bar.value = 0; test.status.textContent = 'Testing ' + n.toLocaleString('en-US') + ' games…';
      test.handle = window.HDSimTest.launch(job, {
        progress: function (d, t) { test.bar.value = Math.round(100 * d / t); test.status.textContent = 'Testing… ' + d.toLocaleString('en-US') + ' of ' + t.toLocaleString('en-US') + ' games.'; },
        done: function (sum) { test.handle = null; testBusy(false); test.status.textContent = 'Test finished: ' + sum.games.toLocaleString('en-US') + ' games.'; showResults(sum, tested); },
        error: function (msg) { test.handle = null; testBusy(false); test.status.textContent = 'The test stopped: ' + msg; }
      });
    }

    /* --- summary ------------------------------------------------------------ */
    var problems = el('div', { class: 'sch-problems', 'aria-live': 'polite', 'data-tz-problems': '' });
    var warnBox = el('ul', { class: 'tz-warnings', 'data-tz-warnings': '' });
    var changedBox = el('p', { class: 'tz-changed', 'data-tz-changed': '' });
    var timing = el('p', { class: 'hd-hint', 'data-tz-timing': '' });
    sections.push(el('section', { class: 'hd-panel gs-panel sch-panel tz-panel ds-wide', 'aria-labelledby': fid('h-summary') }, [
      el('h3', { class: 'hd-eyebrow', id: fid('h-summary'), text: 'Tendencies Summary' }),
      problems, changedBox, warnBox, timing,
      el('p', { class: 'hd-hint', text: 'These settings shape the game engine itself: every shot, turnover, foul and rebound is still a real play, and every statistic comes from those plays. Player ratings and tendencies never change. Each game keeps the settings it was played under.' })
    ]));

    /* --- behaviour ---------------------------------------------------------- */
    function values() { var v = {}; T.KEYS.forEach(function (k) { v[k] = inputs[k].value.trim(); }); return v; }
    function set(rules) {
      var r = T.normalize(Object.assign({}, T.DEFAULTS, rules || {}));
      T.KEYS.forEach(function (k) { inputs[k].value = T.fmt(k, r[k]); });
      showErrors({});
      refresh();
    }
    function refresh() {
      var v = values(), list = T.validate(v), errors = {};
      list.forEach(function (e) { errors[e.key] = e.message; });
      showErrors(errors);
      var r = T.normalize(v);
      T.KEYS.forEach(function (k) { resets[k].disabled = !errors[k] && r[k] === T.DEFAULTS[k]; });
      problems.textContent = '';
      if (list.length) problems.appendChild(el('p', { class: 'sch-problem is-error', text: list.length === 1 ? list[0].message : list.length + ' settings need fixing before you can save.' }));
      var diff = T.KEYS.filter(function (k) { return !errors[k] && r[k] !== T.DEFAULTS[k]; });
      changedBox.textContent = diff.length ? 'Changed from the defaults: ' + diff.map(function (k) { return T.LABELS[k] + ' ' + T.fmt(k, r[k]); }).join(', ') + '.' : 'Every setting is at its default: the game as it is calibrated.';
      warnBox.textContent = '';
      if (!list.length) T.warnings(v).forEach(function (w) { warnBox.appendChild(el('li', null, [dom.icon ? dom.icon('alert') : null, el('span', { text: w })].filter(Boolean))); });
      warnBox.hidden = !warnBox.childNodes.length;
      timing.textContent = opts.timing ? opts.timing() : '';
      syncPreset();
      if (test && test.tested && !test.out.querySelector('.tz-stale')) {
        if (JSON.stringify(T.normalize(v)) !== test.tested) test.out.insertBefore(el('p', { class: 'tz-note tz-stale', text: 'The settings have changed since this test. Run it again to see their effect.' }), test.out.firstChild);
      } else if (test && test.tested && JSON.stringify(T.normalize(v)) === test.tested) { var stale = test.out.querySelector('.tz-stale'); if (stale) stale.remove(); }
      return { errors: errors };
    }
    function showErrors(errors) {
      errors = errors || {};
      T.KEYS.forEach(function (k) { errs[k].textContent = errors[k] || ''; inputs[k].setAttribute('aria-invalid', errors[k] ? 'true' : 'false'); });
    }
    function focusError() {
      var bad = T.KEYS.filter(function (k) { return inputs[k].getAttribute('aria-invalid') === 'true'; })[0];
      if (!bad) return false;
      var det = inputs[bad].closest('details'); if (det) det.open = true;
      inputs[bad].focus();
      return true;
    }

    sections.forEach(function (sec) {
      sec.addEventListener('input', function (e) { if (e.target.hasAttribute('data-tz')) { refresh(); changed(); } });
      sec.addEventListener('change', function (e) {
        var tk = e.target.getAttribute('data-tz');
        if (tk && !T.validate(values()).some(function (x) { return x.key === tk; })) e.target.value = T.fmt(tk, T.normalize(values())[tk]);   // 2 -> 2.00
        if (e.target.hasAttribute('data-tz-preset')) {
          var id = presetSel.value, c = custom.filter(function (p) { return p.id === id; })[0];
          if (id === 'custom') { syncPreset(); return; }
          set(c ? c.values : T.PRESETS[id].values);
          presetNote.textContent = (c ? c.name : T.PRESETS[id].name) + ' filled in.';
          changed();
        }
      });
      sec.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        var k = b.getAttribute('data-tz-reset');
        if (k) { inputs[k].value = T.fmt(k, T.DEFAULTS[k]); refresh(); changed(); inputs[k].focus(); return; }
        if (b.hasAttribute('data-tz-save')) {
          if (T.validate(values()).length) { presetNote.textContent = 'Fix the settings marked below before saving them as a preset.'; focusError(); return; }
          saveForm.hidden = false; saveErr.textContent = ''; saveName.value = ''; saveName.focus(); return;
        }
        if (b.hasAttribute('data-tz-save-cancel')) { saveForm.hidden = true; return; }
        if (b.hasAttribute('data-tz-test')) { startTest(); return; }
        if (b.hasAttribute('data-tz-test-cancel')) { if (test.handle) test.handle.cancel(); test.handle = null; testBusy(false); test.status.textContent = 'Test cancelled.'; return; }
        if (b.hasAttribute('data-tz-save-confirm')) {
          var name = saveName.value.trim();
          if (!name) { saveErr.textContent = 'Give the preset a name.'; saveName.focus(); return; }
          if (custom.some(function (p) { return p.name.toLowerCase() === name.toLowerCase(); }) || T.PRESET_IDS.some(function (id) { return T.PRESETS[id].name.toLowerCase() === name.toLowerCase(); })) {
            saveErr.textContent = 'A preset with that name already exists.'; saveName.focus(); return;
          }
          var p;
          try { p = Pr().create('tendencies', name, '', Pr().tendencyConfig(values())); } catch (err) { saveErr.textContent = err.message; return; }
          Store().put(p).then(function () {
            saveForm.hidden = true;
            presetNote.textContent = '“' + p.name + '” saved on this device. It’s in the Simulation Preset list for every dynasty.';
            return loadCustom();
          }).catch(function (err) { saveErr.textContent = (err && err.message) || 'The preset couldn’t be saved.'; });
          return;
        }
        if (b.hasAttribute('data-tz-delete')) {
          var c = custom.filter(function (x) { return x.id === presetSel.value; })[0];
          if (!c || !window.confirm('Delete the preset “' + c.name + '” from this device? Leagues using these settings keep them.')) return;
          Store().remove(c.id).then(function () { presetNote.textContent = '“' + c.name + '” deleted.'; return loadCustom(); });
        }
      });
      sec.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target === saveName) { e.preventDefault(); sec.querySelector('[data-tz-save-confirm]').click(); }
        if (e.key === 'Escape' && e.target === saveName) { saveForm.hidden = true; }
      });
    });

    refresh();
    loadCustom();
    return { sections: sections, values: values, set: set, refresh: refresh, showErrors: showErrors, focusError: focusError,
      destroy: function () { if (test && test.handle) { test.handle.cancel(); test.handle = null; } } };
  }

  window.HDTendenciesSettingsUI = { build: build, DEFAULT_TEXT: DEFAULT_TEXT, KEYS: window.HDSimTendencies.KEYS.slice() };
})();
