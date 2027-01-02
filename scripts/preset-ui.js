/* ==========================================================================
   HOOPS DYNASTY — preset controls (New Dynasty, steps 1 and 2)
   One reusable component for both categories:

     HDPresetUI.bar({
       category: 'league' | 'franchises',
       mount: element,                    where the compact bar goes
       getConfig(opts) -> config          the CURRENT setup (unsaved edits included)
       apply(config, { restore })         load a working copy into the setup
       canSave() -> error message | null  current setup must be valid to save
     }) -> { refresh(), reset() }

     HDPresetUI.transfer({ mount })       the Presets screen (main menu): how many
                                          presets of each kind are on this device,
                                          Export All Presets (one file) and Import
                                          Presets (that file or a single-preset
                                          file), to move them between devices
     HDPresetUI.manageList({ mount })     the Presets screen: every saved preset,
                                          filtered by kind and sorted, with Rename,
                                          Edit Description, Duplicate, Export and
                                          Delete (loading / updating a preset needs
                                          a setup, so those stay in New Dynasty)

   Selecting / saving / updating never creates a dynasty or changes steps.
   Loading never touches the stored preset (a working copy is applied).
   Data: scripts/presets.js (model) + scripts/preset-store.js (storage).
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function P() { return window.HDPresets; }
  function S() { return window.HDPresetStore; }

  var DEFAULT_VALUE = '__default__';
  var dateFmt = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  function when(iso) { return iso ? dateFmt.format(new Date(iso)) : 'Never'; }

  /* --- files (same approach as dynasty export / import) ----------------------- */

  var isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function saveTextFile(filename, content) {
    var blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    if (isIOS && typeof File === 'function' && navigator.canShare) {
      var file = new File([blob], filename, { type: 'application/json' });
      if (navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file], title: filename }).then(function () { return 'shared'; },
          function (err) { return err && err.name === 'AbortError' ? 'cancelled' : download(); });
      }
    }
    return Promise.resolve(download());
    function download() {
      var url = URL.createObjectURL(blob);
      var a = el('a', { href: url, download: filename, rel: 'noopener' });
      a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      return 'downloaded';
    }
  }
  function readFileText(file) {
    if (typeof file.text === 'function') return file.text();
    return new Promise(function (resolve, reject) {
      var r = new FileReader(); r.onload = function () { resolve(String(r.result)); }; r.onerror = function () { reject(r.error); }; r.readAsText(file);
    });
  }

  /* --- dialogs (built on demand, removed when closed) -------------------------- */

  function modal(cls, children) {
    var d = el('dialog', { class: 'hd-dialog pr-dialog ' + (cls || '') }, children);
    document.body.appendChild(d);
    d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); });
    d.addEventListener('cancel', function () { d.returnValue = 'cancel'; });
    d.showModal();
    return d;
  }

  /** -> Promise(value of the button pressed, or 'cancel') */
  function confirm(o) {
    return new Promise(function (resolve) {
      var id = 'pr-c-' + Date.now();
      var d = modal('pr-confirm', [el('form', { method: 'dialog' }, [
        el('h2', { class: 'hd-dialog-title', id: id, text: o.title }),
        o.subject ? el('p', { class: 'pr-subject', text: o.subject }) : null,
        el('p', { class: 'hd-dialog-text', text: o.text }),
        el('div', { class: 'hd-dialog-actions' + (o.actions.length > 2 ? ' pr-actions-stack' : '') }, [el('button', { class: 'hd-btn', value: 'cancel', autofocus: true, text: 'Cancel' })].concat(
          o.actions.map(function (a) { return el('button', { class: 'hd-btn' + (a.danger ? ' is-solid-danger' : a.primary ? ' is-primary' : ''), value: a.value, text: a.label }); })))
      ])]);
      d.setAttribute('aria-labelledby', id);
      d.addEventListener('close', function () { resolve(d.returnValue || 'cancel'); });
    });
  }

  /** Name / description form. fields: { name?, description? } -> Promise(values | null) */
  function textForm(o) {
    return new Promise(function (resolve) {
      var nameInput = o.name !== undefined ? el('input', { class: 'hd-input', id: 'pr-name', maxlength: String(P().NAME_MAX), value: o.name || '', autocomplete: 'off', required: true }) : null;
      var descInput = o.description !== undefined ? el('textarea', { class: 'hd-input pr-textarea', id: 'pr-desc', maxlength: String(P().DESC_MAX), rows: '2' }) : null;
      if (descInput) descInput.value = o.description || '';
      var err = el('p', { class: 'hd-error', role: 'alert' });
      var form = el('form', { method: 'dialog', novalidate: true }, [
        el('h2', { class: 'hd-dialog-title', text: o.title }),
        o.intro ? el('p', { class: 'hd-dialog-text', text: o.intro }) : null,
        nameInput ? el('div', { class: 'hd-field pr-field' }, [el('label', { class: 'hd-label', for: 'pr-name', text: 'Preset name' }), nameInput]) : null,
        descInput ? el('div', { class: 'hd-field pr-field' }, [el('label', { class: 'hd-label', for: 'pr-desc', text: 'Description (optional)' }), descInput]) : null,
        o.extra || null,
        o.summary ? el('div', { class: 'pr-summary' }, [el('p', { class: 'pr-summary-label', text: 'This preset saves' }), el('p', { class: 'pr-summary-text', text: o.summary })]) : null,
        err,
        el('div', { class: 'hd-dialog-actions' }, [
          el('button', { class: 'hd-btn', value: 'cancel', type: 'button', 'data-pr-cancel': '', text: 'Cancel' }),
          el('button', { class: 'hd-btn is-primary', value: 'ok', type: 'submit', text: o.okLabel || 'Save' })
        ])
      ]);
      var d = modal('pr-form', [form]);
      var done = false;
      form.querySelector('[data-pr-cancel]').addEventListener('click', function () { d.close('cancel'); });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var name = nameInput ? nameInput.value.trim() : undefined;
        if (nameInput && !name) { err.textContent = 'Enter a name for the preset.'; nameInput.setAttribute('aria-invalid', 'true'); nameInput.focus(); return; }
        var problem = o.validate ? o.validate(form) : null;
        if (problem) { err.textContent = problem; return; }
        done = true;
        resolve({ name: name, description: descInput ? descInput.value.trim() : undefined, form: form });
        d.close('ok');
      });
      d.addEventListener('close', function () { if (!done) resolve(null); });
      if (nameInput) { nameInput.focus(); nameInput.select(); }
    });
  }

  /* --- the bar ----------------------------------------------------------------- */

  function bar(opts) {
    var cat = opts.category;
    var catLabel = P().CATEGORIES[cat];
    var uid = 'pr-' + cat;
    var loaded = null;              // { id, name, snapshot }
    var presets = [];

    var select = el('select', { class: 'hd-select pr-select', id: uid + '-select', 'data-pr-select': '' });
    var status = el('span', { class: 'pr-status', 'data-pr-status': '' });
    var dirty = el('span', { class: 'pr-dirty', 'data-pr-dirty': '', hidden: true, text: 'Unsaved changes' });
    var updateBtn = el('button', { class: 'hd-btn is-quiet pr-btn', type: 'button', 'data-pr-update': '', hidden: true, text: 'Update Preset' });
    var toast = el('p', { class: 'pr-toast', role: 'status', 'aria-live': 'polite', 'data-pr-toast': '' });
    var root = el('div', { class: 'pr-bar', 'data-pr-bar': cat }, [
      el('div', { class: 'pr-row' }, [
        el('label', { class: 'pr-label', for: uid + '-select', text: catLabel }),
        el('div', { class: 'hd-select-wrap pr-select-wrap' }, [select]),
        el('div', { class: 'pr-buttons' }, [
          el('button', { class: 'hd-btn is-quiet pr-btn', type: 'button', 'data-pr-save': '', text: 'Save as Preset' }),
          updateBtn,
          el('button', { class: 'hd-btn is-quiet pr-btn', type: 'button', 'data-pr-manage': '', 'aria-haspopup': 'dialog', text: 'Manage' }),
          el('button', { class: 'hd-btn is-quiet pr-btn', type: 'button', 'data-pr-restore': '', text: cat === 'league' ? 'Restore Defaults' : 'Restore Default Franchises' })
        ])
      ]),
      el('p', { class: 'pr-meta' }, [status, dirty]),
      toast
    ]);
    opts.mount.appendChild(root);

    var toastTimer = null;
    var extraToast = null;          // the Manage dialog's own status line while it's open
    function say(text, isError) {
      [toast, extraToast].forEach(function (t) { if (!t) return; t.textContent = text; t.classList.toggle('is-error', !!isError); });
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toast.textContent = ''; if (extraToast) extraToast.textContent = ''; }, 5000);
    }

    function baseline() { return loaded ? loaded.snapshot : P().defaults(cat); }
    function isDirty() { return !P().sameConfig(cat, opts.getConfig({ forCompare: true }), baseline()); }
    function refresh() {
      var d = isDirty();
      dirty.hidden = !d;
      updateBtn.hidden = !(loaded && d);
      status.textContent = loaded ? 'Loaded: ' + loaded.name : 'Using the default ' + (cat === 'league' ? 'league setup' : 'franchises');
    }

    function fillSelect() {
      select.textContent = '';
      select.appendChild(el('option', { value: DEFAULT_VALUE, text: cat === 'league' ? 'Default league setup (built-in)' : 'Default franchises (built-in)' }));
      presets.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (p) {
        select.appendChild(el('option', { value: p.id, text: p.name }));
      });
      select.value = loaded && presets.some(function (p) { return p.id === loaded.id; }) ? loaded.id : DEFAULT_VALUE;
    }
    function reload() {
      return S().list(cat).then(function (list) { presets = list; fillSelect(); refresh(); }).catch(function () { presets = []; fillSelect(); });
    }

    function snapshotLoaded(p) { loaded = { id: p.id, name: p.name, snapshot: opts.getConfig({ forCompare: true }), excluded: (p.config.excluded || []).slice(), strength: p.config.strength }; }

    function confirmReplace() {
      if (!isDirty()) return Promise.resolve(true);
      return confirm({ title: 'Load Preset?', text: 'Loading this preset will replace your current configuration. Any unsaved changes may be lost.',
        actions: [{ value: 'load', label: 'Load Preset', primary: true }] }).then(function (v) { return v === 'load'; });
    }

    function loadPreset(id) {
      return S().get(id).then(function (p) {
        if (!p) { say('That preset couldn’t be found.', true); fillSelect(); return false; }
        return confirmReplace().then(function (ok) {
          if (!ok) { fillSelect(); return false; }
          opts.apply(P().workingCopy(p), {});
          snapshotLoaded(p);
          fillSelect(); refresh();
          say('Loaded “' + p.name + '”.');
          return S().markUsed(p.id).then(function () { return reload(); }).then(function () { return true; });
        });
      });
    }

    function restoreDefaults() {
      return confirmReplace().then(function (ok) {
        if (!ok) { fillSelect(); return; }
        opts.apply(P().defaults(cat), { restore: true });
        loaded = null;
        fillSelect(); refresh();
        say(cat === 'league' ? 'League rules restored to the defaults.' : 'Default franchises restored.');
      });
    }

    select.addEventListener('change', function () {
      if (select.value === DEFAULT_VALUE) restoreDefaults();
      else loadPreset(select.value);
    });
    root.querySelector('[data-pr-restore]').addEventListener('click', restoreDefaults);

    /* --- save as new --- */
    function saveExtras() {
      if (cat === 'league') {
        return el('fieldset', { class: 'pr-fieldset' }, [
          el('legend', { class: 'hd-label', text: 'Leave out of the preset (optional)' }),
          el('div', { class: 'pr-checks' }, P().SETUP_FIELDS.map(function (f) {
            return el('label', { class: 'pr-check' }, [el('input', { type: 'checkbox', 'data-pr-exclude': f, checked: loaded && loaded.excluded.indexOf(f) !== -1 }), el('span', { text: P().SETUP_LABELS[f] })]);
          }))
        ]);
      }
      var rnd = loaded && loaded.strength === 'randomize';
      return el('fieldset', { class: 'pr-fieldset' }, [
        el('legend', { class: 'hd-label', text: 'Team strength' }),
        el('div', { class: 'pr-checks' }, [
          el('label', { class: 'pr-check' }, [el('input', { type: 'radio', name: 'pr-strength', value: 'preserve', checked: !rnd }), el('span', { text: 'Keep these team strengths' })]),
          el('label', { class: 'pr-check' }, [el('input', { type: 'radio', name: 'pr-strength', value: 'randomize', checked: rnd }), el('span', { text: 'Randomize team strengths each time it’s used' })])
        ])
      ]);
    }
    function formOpts(form) {
      if (cat === 'league') return { exclude: Array.prototype.slice.call(form.querySelectorAll('[data-pr-exclude]:checked')).map(function (i) { return i.getAttribute('data-pr-exclude'); }) };
      var r = form.querySelector('input[name="pr-strength"]:checked');
      return { strength: r ? r.value : 'preserve' };
    }

    root.querySelector('[data-pr-save]').addEventListener('click', function () {
      var problem = opts.canSave();
      if (problem) { say(problem, true); return; }
      var sumPreview = P().summary({ category: cat, config: opts.getConfig({}) });
      textForm({ title: 'Save ' + catLabel, name: '', description: '', okLabel: 'Save Preset', extra: saveExtras(), summary: sumPreview,
        validate: function (form) { return opts.canSave(formOpts(form)); } }).then(function (v) {
        if (!v) return;
        var p;
        try { p = P().create(cat, v.name, v.description, opts.getConfig(formOpts(v.form))); } catch (e) { say(e.message, true); return; }
        return S().put(p).then(function (saved) {
          loaded = { id: saved.id, name: saved.name, snapshot: opts.getConfig({ forCompare: true }), excluded: (saved.config.excluded || []).slice(), strength: saved.config.strength };
          return reload().then(function () { say('Saved “' + saved.name + '”.'); });
        }).catch(function (e) { say(e.message || 'The preset couldn’t be saved.', true); });
      });
    });

    /* --- update existing --- */
    function updatePreset(id) {
      var problem = opts.canSave();
      if (problem) { say(problem, true); return Promise.resolve(); }
      return S().get(id).then(function (p) {
        if (!p) return;
        return confirm({ title: 'Update Preset?', subject: p.name,
          text: 'Replace this preset’s saved settings with your current ones? Dynasties already created with it won’t change.',
          actions: [{ value: 'update', label: 'Update Preset', primary: true }] }).then(function (v) {
          if (v !== 'update') return;
          var cfg = opts.getConfig(cat === 'league' ? { exclude: p.config.excluded || [] } : { strength: p.config.strength });
          p.config = cfg;
          p.modifiedAt = new Date().toISOString();
          return S().put(p).then(function (saved) {
            if (loaded && loaded.id === saved.id) loaded.snapshot = opts.getConfig({ forCompare: true });
            return reload().then(function () { say('Updated “' + saved.name + '”.'); });
          }).catch(function (e) { say(e.message, true); });
        });
      });
    }
    updateBtn.addEventListener('click', function () { if (loaded) updatePreset(loaded.id); });

    /* --- manage --- */
    var SORTS = {
      name: function (a, b) { return a.name.localeCompare(b.name); },
      created: function (a, b) { return b.createdAt.localeCompare(a.createdAt); },
      modified: function (a, b) { return b.modifiedAt.localeCompare(a.modifiedAt); },
      used: function (a, b) { return (b.lastUsedAt || '').localeCompare(a.lastUsedAt || ''); }
    };
    function manage() {
      var sort = 'name';
      var listBox = el('div', { class: 'pr-list', 'data-pr-list': '' });
      var count = el('p', { class: 'pr-count', role: 'status' });
      var mtoast = el('p', { class: 'pr-toast', role: 'status', 'aria-live': 'polite', 'data-pr-mtoast': '' });
      var fileInput = el('input', { type: 'file', accept: 'application/json,.json', class: 'hd-visually-hidden', 'data-pr-file': '', tabindex: '-1' });
      var sortSel = el('select', { class: 'hd-select', id: uid + '-msort', 'data-pr-sort': '' }, [['name', 'Name'], ['created', 'Date created'], ['modified', 'Last modified'], ['used', 'Last used']].map(function (s) {
        return el('option', { value: s[0], text: s[1] });
      }));
      var d = modal('pr-manage', [
        el('div', { class: 'pr-manage-head' }, [
          el('h2', { class: 'hd-dialog-title', id: uid + '-mtitle', text: 'Manage ' + catLabel + 's' }),
          el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-pr-close': '', 'aria-label': 'Close', text: 'Close' })
        ]),
        el('div', { class: 'pr-manage-tools' }, [
          el('div', { class: 'pr-sort' }, [el('label', { class: 'hd-label', for: uid + '-msort', text: 'Sort by' }), el('div', { class: 'hd-select-wrap' }, [sortSel])]),
          el('button', { class: 'hd-btn', type: 'button', 'data-pr-import': '', text: 'Import Preset' }), fileInput
        ]),
        count, mtoast, listBox
      ]);
      d.setAttribute('aria-labelledby', uid + '-mtitle');
      extraToast = mtoast;
      d.addEventListener('close', function () { extraToast = null; });

      function draw() {
        listBox.textContent = '';
        var rows = presets.slice().sort(SORTS[sort]);
        count.textContent = rows.length + (rows.length === 1 ? ' saved preset' : ' saved presets');
        if (!rows.length) { listBox.appendChild(el('p', { class: 'pr-empty', text: 'No saved ' + catLabel.toLowerCase() + 's yet. Use Save as Preset to create one.' })); return; }
        rows.forEach(function (p) {
          listBox.appendChild(el('article', { class: 'pr-item', 'data-pr-id': p.id }, [
            el('div', { class: 'pr-item-head' }, [
              el('h3', { class: 'pr-item-name', text: p.name }),
              el('span', { class: 'pr-item-cat', text: catLabel }),
              loaded && loaded.id === p.id ? el('span', { class: 'pr-item-loaded', text: 'Loaded' }) : null
            ]),
            p.description ? el('p', { class: 'pr-item-desc', text: p.description }) : null,
            el('p', { class: 'pr-item-summary', text: P().summary(p) }),
            el('p', { class: 'pr-item-dates', text: 'Created ' + when(p.createdAt) + ' · Modified ' + when(p.modifiedAt) + ' · Last used ' + when(p.lastUsedAt) }),
            el('div', { class: 'pr-item-actions' }, [['load', 'Load'], ['rename', 'Rename'], ['describe', 'Edit Description'], ['duplicate', 'Duplicate'],
              ['update', 'Update Preset'], ['export', 'Export'], ['delete', 'Delete']].map(function (a) {
              return el('button', { class: 'hd-btn is-quiet pr-act' + (a[0] === 'delete' ? ' is-danger' : ''), type: 'button', 'data-pr-act': a[0], 'aria-label': a[1] + ': ' + p.name, text: a[1] });
            }))
          ]));
        });
      }
      function refreshList() { return reload().then(draw); }
      draw();
      sortSel.addEventListener('change', function () { sort = sortSel.value; draw(); });
      d.querySelector('[data-pr-close]').addEventListener('click', function () { d.close(); });

      d.addEventListener('click', function (e) {
        var b = e.target.closest('[data-pr-act]');
        if (!b) return;
        var id = b.closest('[data-pr-id]').getAttribute('data-pr-id');
        var p = presets.filter(function (x) { return x.id === id; })[0];
        if (!p) return;
        var act = b.getAttribute('data-pr-act');
        if (act === 'load') { d.close(); loadPreset(id); return; }
        if (act === 'rename' || act === 'describe') {
          textForm(act === 'rename' ? { title: 'Rename Preset', name: p.name } : { title: 'Edit Description', description: p.description, okLabel: 'Save' }).then(function (v) {
            if (!v) return;
            return S().get(id).then(function (cur) {
              if (act === 'rename') cur.name = v.name; else cur.description = v.description;
              cur.modifiedAt = new Date().toISOString();
              return S().put(cur);
            }).then(function (saved) {
              if (loaded && loaded.id === saved.id) loaded.name = saved.name;
              return refreshList().then(function () { refresh(); say(act === 'rename' ? 'Renamed to “' + saved.name + '”.' : 'Description saved.'); });
            }).catch(function (err) { say(err.message, true); });
          });
          return;
        }
        if (act === 'duplicate') {
          S().get(id).then(function (cur) {
            var t = new Date().toISOString();
            cur.id = P().newId(); cur.name = (cur.name + ' (Copy)').slice(0, P().NAME_MAX); cur.createdAt = t; cur.modifiedAt = t; cur.lastUsedAt = null;
            return S().put(cur);
          }).then(function (saved) { return refreshList().then(function () { say('Duplicated as “' + saved.name + '”.'); }); }).catch(function (err) { say(err.message, true); });
          return;
        }
        if (act === 'update') { updatePreset(id).then(draw); return; }
        if (act === 'export') {
          S().get(id).then(function (cur) { return saveTextFile(P().exportFilename(cur), P().exportText(cur)); })
            .then(function (r) { if (r !== 'cancelled') say('Exported “' + p.name + '”.'); }).catch(function () { say('The preset couldn’t be exported.', true); });
          return;
        }
        if (act === 'delete') {
          confirm({ title: 'Delete Preset?', subject: p.name, text: 'Are you sure you want to delete this preset? Existing dynasties created using this preset will not be affected.',
            actions: [{ value: 'delete', label: 'Delete Preset', danger: true }] }).then(function (v) {
            if (v !== 'delete') return;
            return S().remove(id).then(function () {
              if (loaded && loaded.id === id) loaded = null;
              return refreshList().then(function () { refresh(); say('Deleted “' + p.name + '”.'); });
            });
          });
        }
      });

      d.querySelector('[data-pr-import]').addEventListener('click', function () { fileInput.value = ''; fileInput.click(); });
      fileInput.addEventListener('change', function () {
        var file = fileInput.files && fileInput.files[0];
        if (!file) return;
        readFileText(file).then(function (text) {
          var p;
          try { p = P().parseImport(text, cat); } catch (err) { say(err.message, true); return; }
          var existing = presets.filter(function (x) { return x.id === p.id; })[0];
          var go = existing
            ? confirm({ title: 'Preset Already Saved', subject: existing.name, text: 'A preset with the same ID is already on this device. Replace it with the file, or keep both by importing it as a separate preset.',
              actions: [{ value: 'separate', label: 'Import as Separate Preset' }, { value: 'replace', label: 'Replace Existing Preset', danger: true }] })
            : Promise.resolve('new');
          return go.then(function (choice) {
            if (choice === 'cancel') return;
            if (choice === 'separate') {
              p.id = P().newId(); p.createdAt = new Date().toISOString(); p.modifiedAt = p.createdAt; p.lastUsedAt = null;
              if (presets.some(function (x) { return x.name === p.name; })) p.name = (p.name + ' (Imported)').slice(0, P().NAME_MAX);
            }
            return S().put(p).then(function (saved) { return refreshList().then(function () { say('Imported “' + saved.name + '”.'); }); });
          });
        }).catch(function (err) { say(err && err.message ? err.message : 'That file couldn’t be read.', true); });
      });
    }
    root.querySelector('[data-pr-manage]').addEventListener('click', manage);

    reload();
    return {
      refresh: refresh,
      reset: function () { loaded = null; return reload(); },
      loadedId: function () { return loaded ? loaded.id : null; }
    };
  }

  /* --- the Presets screen: every preset, to or from another device ------------- */

  var MAX_IMPORT_BYTES = 25 * 1024 * 1024;
  var KIND = { league: ['league preset', 'league presets'], franchises: ['franchise preset', 'franchise presets'], tendencies: ['tendency preset', 'tendency presets'] };
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function transfer(opts) {
    var root = opts.mount;
    if (!root || !P() || !S()) return null;
    var countLine = el('p', { class: 'prt-counts', 'data-prt-counts': '', role: 'status' });
    var exportBtn = el('button', { class: 'hd-btn', type: 'button', 'data-prt-export': '', text: 'Export All Presets' });
    var importBtn = el('button', { class: 'hd-btn', type: 'button', 'data-prt-import': '', text: 'Import Presets' });
    var fileInput = el('input', { type: 'file', accept: 'application/json,.json', class: 'hd-visually-hidden', 'data-prt-file': '', tabindex: '-1', 'aria-hidden': 'true' });
    var status = el('p', { class: 'prt-status', 'data-prt-status': '', role: 'status', 'aria-live': 'polite' });
    var details = el('ul', { class: 'prt-details', 'data-prt-details': '', hidden: true });
    root.appendChild(el('div', { class: 'prt-body' }, [countLine, el('div', { class: 'prt-actions' }, [exportBtn, importBtn, fileInput]), status, details]));

    var presets = [], busy = false;
    function say(text, isError, lines) {
      status.textContent = text;
      status.classList.toggle('is-error', !!isError);
      details.textContent = '';
      (lines || []).forEach(function (t) { details.appendChild(el('li', { text: t })); });
      details.hidden = !(lines && lines.length);
    }
    function reload() {
      return S().list().then(function (list) { presets = list; }, function () { presets = []; }).then(function () {
        var c = P().counts(presets);
        countLine.textContent = presets.length
          ? Object.keys(KIND).map(function (k) { return plural(c[k], KIND[k][0], KIND[k][1]); }).join(' · ')
          : 'No presets saved on this device yet.';
        exportBtn.disabled = busy || !presets.length;
        importBtn.disabled = busy;
      });
    }
    function setBusy(b) { busy = b; exportBtn.disabled = b || !presets.length; importBtn.disabled = b; }

    exportBtn.addEventListener('click', function () {
      setBusy(true);
      S().list().then(function (list) {
        if (!list.length) { say('There are no presets to export.', true); return; }
        return saveTextFile(P().bundleFilename(), P().exportAllText(list)).then(function (r) {
          if (r !== 'cancelled') say('Exported ' + plural(list.length, 'preset', 'presets') + '. Open the file on your other device with Import Presets.');
        });
      }).catch(function () { say('The presets couldn’t be exported.', true); }).then(function () { setBusy(false); });
    });

    importBtn.addEventListener('click', function () { fileInput.value = ''; fileInput.click(); });
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      fileInput.value = '';                              // the same file can be picked again
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) { say('That file is too large to be a preset file.', true); return; }
      setBusy(true);
      readFileText(file).then(function (text) {
        var got;
        try { got = P().parseAny(text); } catch (err) { say(err.message, true, err.details); return; }
        return S().list().then(function (existing) {
          var plan = P().planImport(got.presets, existing);
          var conflicts = plan.filter(function (x) { return x.status === 'conflict'; });
          var go = conflicts.length
            ? confirm({ title: conflicts.length === 1 ? 'Preset Already Saved' : 'Presets Already Saved',
                subject: conflicts.length === 1 ? conflicts[0].existing.name : plural(conflicts.length, 'preset', 'presets'),
                text: (conflicts.length === 1 ? 'A preset in this file is' : conflicts.length + ' presets in this file are') +
                  ' already on this device with different settings. ' + (conflicts.length === 1 ? 'Replace it with the file’s version, or keep both (the file’s becomes a separate preset).' : 'Replace them with the file’s versions, or keep both (the file’s become separate presets).'),
                actions: [{ value: 'keep', label: 'Keep Both' }, { value: 'replace', label: 'Replace Existing', danger: true }] })
            : Promise.resolve('keep');
          return go.then(function (mode) {
            if (mode === 'cancel') { say('Import cancelled. Your presets were not changed.'); return; }
            var toPut = P().resolveImport(plan, mode, existing);
            var same = plan.length - toPut.length;
            var failed = [];
            return toPut.reduce(function (chain, p) {
              return chain.then(function () { return S().put(p).catch(function (err) { failed.push(p.name + ': ' + (err && err.message ? err.message : 'It couldn’t be saved.')); }); });
            }, Promise.resolve()).then(function () {
              var done = toPut.length - failed.length;
              var parts = [];
              if (done) parts.push('Imported ' + plural(done, 'preset', 'presets') + '.');
              if (same) parts.push(plural(same, 'preset was', 'presets were') + ' already on this device.');
              var skipped = got.skipped.map(function (x) { return x.name + ': ' + x.reason; }).concat(failed);
              if (skipped.length) parts.push(plural(skipped.length, 'preset', 'presets') + ' couldn’t be imported:');
              if (!done && !skipped.length) parts = ['Everything in this file is already on this device.'];
              say(parts.join(' '), !done && skipped.length > 0, skipped);
            });
          });
        });
      }).catch(function (err) { say(err && err.message ? err.message : 'That file couldn’t be read.', true); })
        .then(function () { setBusy(false); return reload(); });
    });

    S().subscribe(function () { reload(); });
    reload();
    return { refresh: reload };
  }

  /* --- the Presets screen: Manage Presets (every kind, no setup to load into) ---- */

  var LIST_SORTS = {
    name: function (a, b) { return a.name.localeCompare(b.name); },
    created: function (a, b) { return b.createdAt.localeCompare(a.createdAt); },
    modified: function (a, b) { return b.modifiedAt.localeCompare(a.modifiedAt); },
    used: function (a, b) { return (b.lastUsedAt || '').localeCompare(a.lastUsedAt || ''); }
  };

  function manageList(opts) {
    var root = opts.mount;
    if (!root || !P() || !S()) return null;
    var kindSel = el('select', { class: 'hd-select', id: 'pm-kind', 'data-pm-kind': '' }, [el('option', { value: '', text: 'All presets' })].concat(
      Object.keys(P().CATEGORIES).map(function (k) { return el('option', { value: k, text: P().CATEGORIES[k] + 's' }); })));
    var sortSel = el('select', { class: 'hd-select', id: 'pm-sort', 'data-pm-sort': '' }, [['name', 'Name'], ['created', 'Date created'], ['modified', 'Last modified'], ['used', 'Last used']].map(function (x) {
      return el('option', { value: x[0], text: x[1] });
    }));
    var count = el('p', { class: 'pr-count', 'data-pm-count': '', role: 'status' });
    var status = el('p', { class: 'prt-status', 'data-pm-status': '', role: 'status', 'aria-live': 'polite' });
    var listBox = el('div', { class: 'pr-list', 'data-pm-list': '' });
    root.appendChild(el('div', { class: 'pm-body' }, [
      el('div', { class: 'pm-tools' }, [
        el('div', { class: 'pr-sort' }, [el('label', { class: 'hd-label', for: 'pm-kind', text: 'Show' }), el('div', { class: 'hd-select-wrap' }, [kindSel])]),
        el('div', { class: 'pr-sort' }, [el('label', { class: 'hd-label', for: 'pm-sort', text: 'Sort by' }), el('div', { class: 'hd-select-wrap' }, [sortSel])])
      ]),
      count, status, listBox
    ]));

    var presets = [], timer = null;
    function say(text, isError) {
      clearTimeout(timer);
      status.textContent = text; status.classList.toggle('is-error', !!isError);
      if (!isError) timer = setTimeout(function () { status.textContent = ''; }, 5000);
    }
    function draw() {
      listBox.textContent = '';
      var kind = kindSel.value;
      var rows = presets.filter(function (p) { return !kind || p.category === kind; }).sort(LIST_SORTS[sortSel.value]);
      count.textContent = rows.length === presets.length
        ? plural(rows.length, 'saved preset', 'saved presets')
        : plural(rows.length, 'preset', 'presets') + ' shown of ' + presets.length;
      if (!rows.length) {
        listBox.appendChild(el('p', { class: 'pr-empty', text: presets.length
          ? 'No saved ' + P().CATEGORIES[kind].toLowerCase() + 's on this device.'
          : 'No presets saved on this device yet. Save one in New Dynasty, or import a preset file above.' }));
        return;
      }
      rows.forEach(function (p) {
        var summary = '';
        try { summary = P().summary(p); } catch (e) { summary = ''; }
        listBox.appendChild(el('article', { class: 'pr-item', 'data-pm-id': p.id }, [
          el('div', { class: 'pr-item-head' }, [
            el('h3', { class: 'pr-item-name', text: p.name }),
            el('span', { class: 'pr-item-cat', text: P().CATEGORIES[p.category] })
          ]),
          p.description ? el('p', { class: 'pr-item-desc', text: p.description }) : null,
          summary ? el('p', { class: 'pr-item-summary', text: summary }) : null,
          el('p', { class: 'pr-item-dates', text: 'Created ' + when(p.createdAt) + ' · Modified ' + when(p.modifiedAt) + ' · Last used ' + when(p.lastUsedAt) }),
          el('div', { class: 'pr-item-actions' }, [['rename', 'Rename'], ['describe', 'Edit Description'], ['duplicate', 'Duplicate'], ['export', 'Export'], ['delete', 'Delete']].map(function (a) {
            return el('button', { class: 'hd-btn is-quiet pr-act' + (a[0] === 'delete' ? ' is-danger' : ''), type: 'button', 'data-pm-act': a[0], 'aria-label': a[1] + ' ' + p.name, text: a[1] });
          }))
        ]));
      });
    }
    function reload() {
      return S().list().then(function (list) { presets = list; }, function () { presets = []; }).then(draw);
    }
    kindSel.addEventListener('change', draw);
    sortSel.addEventListener('change', draw);

    listBox.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pm-act]');
      if (!btn) return;
      var id = btn.closest('[data-pm-id]').getAttribute('data-pm-id'), act = btn.getAttribute('data-pm-act');
      var p = presets.filter(function (x) { return x.id === id; })[0];
      if (!p) return;
      if (act === 'rename' || act === 'describe') {
        textForm(act === 'rename' ? { title: 'Rename Preset', name: p.name, okLabel: 'Rename' } : { title: 'Edit Description', description: p.description, okLabel: 'Save' }).then(function (v) {
          if (!v) return;
          return S().get(id).then(function (cur) {
            if (!cur) throw new Error('That preset is no longer on this device.');
            if (act === 'rename') cur.name = v.name; else cur.description = v.description;
            cur.modifiedAt = new Date().toISOString();
            return S().put(cur);
          }).then(function (saved) { say(act === 'rename' ? 'Renamed to “' + saved.name + '”.' : 'Description saved for “' + saved.name + '”.'); })
            .catch(function (err) { say(err && err.message ? err.message : 'The preset couldn’t be saved.', true); });
        });
      } else if (act === 'duplicate') {
        S().get(id).then(function (cur) {
          var t = new Date().toISOString();
          cur.id = P().newId(); cur.name = (cur.name + ' (Copy)').slice(0, P().NAME_MAX); cur.createdAt = t; cur.modifiedAt = t; cur.lastUsedAt = null;
          return S().put(cur);
        }).then(function (saved) { say('Duplicated as “' + saved.name + '”.'); })
          .catch(function (err) { say(err && err.message ? err.message : 'The preset couldn’t be duplicated.', true); });
      } else if (act === 'export') {
        S().get(id).then(function (cur) { return saveTextFile(P().exportFilename(cur), P().exportText(cur)); })
          .then(function (r) { if (r !== 'cancelled') say('Exported “' + p.name + '”.'); })
          .catch(function () { say('The preset couldn’t be exported.', true); });
      } else if (act === 'delete') {
        confirm({ title: 'Delete Preset?', subject: p.name, text: 'Are you sure you want to delete this preset? Existing dynasties created using this preset will not be affected.',
          actions: [{ value: 'delete', label: 'Delete Preset', danger: true }] }).then(function (v) {
          if (v !== 'delete') return;
          return S().remove(id).then(function () { say('Deleted “' + p.name + '”.'); });
        }).catch(function () { say('The preset couldn’t be deleted.', true); });
      }
    });

    S().subscribe(function () { reload(); });
    reload();
    return { refresh: reload };
  }

  window.HDPresetUI = { bar: bar, confirm: confirm, transfer: transfer, manageList: manageList };
})();
