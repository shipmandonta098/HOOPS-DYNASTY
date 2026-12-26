/* ==========================================================================
   HOOPS DYNASTY — Commissioner Mode UI (gold accents; scripts/commissioner.js
   holds every rule and records the activity log)

   HDCommissionerUI.settingsSection(save, host) -> <section>
     Settings › Commissioner Mode: the enable switch (a confirmation dialog
     before turning it on; a recovery point is saved first), recovery points
     (create, restore one from this season), and the Activity Log with
     filters (season, action type, team, player) and Undo for recent actions.
     The log stays readable while the mode is off.
     host: { persist(copy, message) -> Promise, restore(key) -> Promise }
   HDCommissionerUI.editButton(save, player, onChange) -> button | null
     "Edit Player" on a player profile (current season, mode on). Opens the
     editor: biography, physical, ratings (live overall from the existing
     formula), potential, tendencies, personality, condition, career, and
     immediate injury actions (heal / assign). onChange(copy) persists.
   HDCommissionerUI.indicator(save) -> boolean (the shell shows the gold
     "Commissioner Mode Active" tag when true)
   HDCommissionerUI.confirm({ title, message, confirmLabel, danger }) -> Promise<boolean>
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function C() { return window.HDCommissioner; }
  function Sn() { return window.HDSeason; }
  var uid = 0;

  var CONFIRM_TEXT = 'Commissioner Mode grants unrestricted administrative control over your league, including the ability to modify players, transactions, teams and simulation outcomes. Changes may permanently affect your dynasty. Are you sure you want to continue?';

  /* --- confirmation dialog --------------------------------------------------------- */
  function confirmDialog(o) {
    return new Promise(function (resolve) {
      var id = 'cm-confirm-' + (++uid);
      var yes = el('button', { class: 'hd-btn ' + (o.danger ? 'cm-btn-danger' : 'cm-btn-gold'), value: 'yes', text: o.confirmLabel || 'Continue' });
      var d = el('dialog', { class: 'hd-dialog cm-dialog', 'aria-labelledby': id + '-t', 'aria-describedby': id + '-m' }, [
        el('form', { method: 'dialog' }, [
          el('p', { class: 'hd-eyebrow cm-eyebrow', text: 'Commissioner' }),
          el('h2', { class: 'hd-dialog-title', id: id + '-t', text: o.title }),
          el('p', { class: 'hd-dialog-text', id: id + '-m', text: o.message }),
          o.detail ? el('p', { class: 'cm-dialog-note', text: o.detail }) : null,
          el('div', { class: 'hd-dialog-actions' }, [el('button', { class: 'hd-btn', value: 'no', text: 'Cancel' }), yes])
        ])
      ]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { var v = d.returnValue === 'yes'; setTimeout(function () { d.remove(); }, 0); resolve(v); });
      d.showModal();
      d.querySelector('button[value="no"]').focus();
    });
  }

  function indicator(save) { return !!(C() && C().enabled(save)); }

  /* --- Settings › Commissioner Mode ------------------------------------------------------------ */
  function settingsSection(save, host) {
    var id = 'cm' + (++uid), on = C().enabled(save), store = save.commissioner || { log: [] };
    var status = el('p', { class: 'cm-status', role: 'status', 'aria-live': 'polite' });
    var sec = el('section', { class: 'hd-panel gs-panel cm-settings' + (on ? ' is-on' : ''), 'aria-labelledby': id + '-h' });
    sec.appendChild(el('div', { class: 'cm-head' }, [
      el('div', null, [
        el('h2', { class: 'hd-eyebrow cm-eyebrow', id: id + '-h', text: 'Commissioner Mode' }),
        el('p', { class: 'cm-text', text: 'An administrative sandbox for this dynasty: edit players and more from the screens you already use. Off by default; turning it off hides the controls and restores the normal restrictions, without reversing anything already changed.' })
      ]),
      el('div', { class: 'cm-switch', role: 'group', 'aria-label': 'Commissioner Mode' }, [
        el('span', { class: 'cm-switch-state' + (on ? ' is-on' : ''), text: on ? 'On' : 'Off' }),
        el('button', { class: 'hd-btn ' + (on ? '' : 'cm-btn-gold'), type: 'button', 'data-cm-toggle': '', text: on ? 'Turn off' : 'Enable Commissioner Mode' })
      ])
    ]));
    sec.appendChild(status);

    // recovery points
    var snapBox = el('div', { class: 'cm-snaps', hidden: !on });
    snapBox.appendChild(el('h3', { class: 'cm-sub', text: 'Recovery points' }));
    snapBox.appendChild(el('p', { class: 'cm-text', text: 'A copy of the dynasty as it stands, kept on this device (the newest five). Commissioner Mode saves one before it turns on; a recovery point from this season can be restored.' }));
    var snapList = el('ul', { class: 'cm-snap-list' }, [el('li', { class: 'cm-muted', text: 'Loading…' })]);
    snapBox.appendChild(el('div', { class: 'cm-row' }, [el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-snap': '', text: 'Save a recovery point' })]));
    snapBox.appendChild(snapList);
    sec.appendChild(snapBox);
    function loadSnaps() {
      if (!on) return;
      window.HDSaves.snapshots(save.id).then(function (rows) {
        snapList.textContent = '';
        if (!rows.length) { snapList.appendChild(el('li', { class: 'cm-muted', text: 'No recovery points yet.' })); return; }
        rows.forEach(function (r) {
          var here = r.seasonYear === save.calendar.seasonYear;
          snapList.appendChild(el('li', { class: 'cm-snap' }, [
            el('span', { class: 'cm-snap-text' }, [el('strong', { text: r.label }), el('span', { class: 'cm-muted', text: ' · in-game ' + Sn().formatDate(r.date, 'long') + ' · saved ' + new Date(r.createdAt).toLocaleString() })]),
            here ? el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-cm-restore': r.key, 'data-cm-label': r.label, text: 'Restore' }) : el('span', { class: 'cm-muted', text: 'Earlier season (can’t be restored)' })
          ]));
        });
      }).catch(function () { snapList.textContent = ''; snapList.appendChild(el('li', { class: 'cm-muted', text: 'Recovery points aren’t available in this browser.' })); });
    }
    loadSnaps();

    // activity log
    var logBox = el('div', { class: 'cm-log' });
    logBox.appendChild(el('h3', { class: 'cm-sub', text: 'Activity Log' }));
    if (!store.log || !store.log.length) logBox.appendChild(el('p', { class: 'cm-muted', text: 'No administrative actions yet.' }));
    else logBox.appendChild(logView(save, id));
    sec.appendChild(logBox);

    sec.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.hasAttribute('data-cm-toggle')) {
        if (!on) {
          confirmDialog({ title: 'Enable Commissioner Mode?', message: CONFIRM_TEXT, detail: 'A recovery point is saved first.', confirmLabel: 'Enable' }).then(function (yes) {
            if (!yes) { status.textContent = 'Commissioner Mode stays off.'; return; }
            b.disabled = true; status.textContent = 'Saving a recovery point…';
            window.HDSaves.snapshot(save, 'Before Commissioner Mode').catch(function () { return null; }).then(function (snap) {
              var copy = window.HDDynasty.editableCopy(save);
              C().setEnabled(copy, true);
              return host.persist(copy, 'Commissioner Mode is on.' + (snap ? ' A recovery point was saved.' : ' (A recovery point couldn’t be saved on this device.)'));
            });
          });
        } else {
          var copy = window.HDDynasty.editableCopy(save);
          C().setEnabled(copy, false);
          host.persist(copy, 'Commissioner Mode is off. Everything already changed stays as it is; the log is kept.');
        }
        return;
      }
      if (b.hasAttribute('data-cm-snap')) {
        b.disabled = true; status.textContent = 'Saving a recovery point…';
        window.HDSaves.snapshot(save, 'Manual recovery point').then(function () { status.textContent = 'Recovery point saved.'; b.disabled = false; loadSnaps(); })
          .catch(function (err) { status.textContent = 'The recovery point couldn’t be saved. ' + (err && err.message || ''); b.disabled = false; });
        return;
      }
      var key = b.getAttribute('data-cm-restore');
      if (key) {
        confirmDialog({ title: 'Restore this recovery point?', danger: true, confirmLabel: 'Restore',
          message: 'The dynasty goes back to “' + b.getAttribute('data-cm-label') + '”. Everything that happened after it (games, moves, edits) is replaced. The activity log keeps every entry.' })
          .then(function (yes) { if (yes) host.restore(key); });
        return;
      }
      var u = b.getAttribute('data-cm-undo');
      if (u) {
        var cp = window.HDDynasty.editableCopy(save), r = C().undo(cp, u);
        if (!r.ok) { status.textContent = r.errors._; return; }
        host.persist(cp, 'Undone.');
      }
    });
    return sec;
  }

  function personName(save, pid) {
    var p = C().find(save, pid);
    if (p) return window.HDPlayerIdentity.fullName(p);
    var h = (save.rosterHistory || []).map(function (x) { return (x.players || []).filter(function (q) { return q.id === pid; })[0]; }).filter(Boolean)[0];
    return h ? window.HDPlayerIdentity.fullName(h) : pid;
  }

  function logView(save, id) {
    var f = { seasonYear: '', type: '', teamId: '', playerId: '' };
    var all = save.commissioner.log;
    var seasons = {}, teams = {}, people = {};
    all.forEach(function (e) { seasons[e.seasonYear] = true; e.teamIds.forEach(function (t) { teams[t] = true; }); e.playerIds.forEach(function (p) { people[p] = true; }); });
    function sel(key, label, opts) {
      return el('div', { class: 'hd-field cm-filter' }, [
        el('label', { class: 'hd-label', for: id + '-f-' + key, text: label }),
        el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: id + '-f-' + key, 'data-cm-filter': key },
          [el('option', { value: '', text: 'All' })].concat(opts.map(function (o) { return el('option', { value: o[0], text: o[1] }); })))])
      ]);
    }
    var teamName = function (t) { var x = save.teams.filter(function (q) { return q.id === t; })[0]; return x ? x.fullName : t; };
    var wrap = el('div', null, [
      el('div', { class: 'cm-filters' }, [
        sel('seasonYear', 'Season', Object.keys(seasons).map(Number).sort(function (a, b) { return b - a; }).map(function (y) { return [String(y), Sn().label(y)]; })),
        sel('type', 'Action type', C().types(save).map(function (t) { return [t.id, t.label]; })),
        sel('teamId', 'Team', Object.keys(teams).map(function (t) { return [t, teamName(t)]; }).sort(function (a, b) { return a[1] < b[1] ? -1 : 1; })),
        sel('playerId', 'Player', Object.keys(people).map(function (p) { return [p, personName(save, p)]; }).sort(function (a, b) { return a[1] < b[1] ? -1 : 1; }))
      ])
    ]);
    var list = el('ol', { class: 'cm-entries', 'aria-label': 'Commissioner actions, newest first' });
    wrap.appendChild(list);
    function draw() {
      list.textContent = '';
      var rows = C().log(save, f);
      if (!rows.length) { list.appendChild(el('li', { class: 'cm-muted', text: 'No actions match these filters.' })); return; }
      rows.slice(0, 200).forEach(function (e) {
        var u = C().canUndo(save, e.id);
        list.appendChild(el('li', { class: 'cm-entry' + (e.undone ? ' is-undone' : '') }, [
          el('div', { class: 'cm-entry-main' }, [
            el('p', { class: 'cm-entry-text' }, [el('span', { class: 'cm-entry-date', text: Sn().formatDate(e.date, 'long') + ' — ' }), el('span', { text: e.text })]),
            e.undone ? el('span', { class: 'cm-tag', text: 'Undone' }) : null,
            u.ok ? el('button', { class: 'hd-btn is-quiet cm-undo', type: 'button', 'data-cm-undo': e.id, 'aria-label': 'Undo: ' + e.text, text: 'Undo' }) : null
          ]),
          e.changes.length > 1 ? el('details', { class: 'cm-changes' }, [
            el('summary', { text: e.changes.length + ' changes' }),
            el('ul', null, e.changes.map(function (c) { return el('li', { text: cap(c.label) + ': ' + c.shownBefore + ' → ' + c.shownAfter }); }))
          ]) : null
        ]));
      });
      if (rows.length > 200) list.appendChild(el('li', { class: 'cm-muted', text: 'Showing the newest 200 of ' + rows.length + '. Narrow the filters to see more.' }));
    }
    wrap.addEventListener('change', function (e) { var k = e.target.getAttribute('data-cm-filter'); if (k) { f[k] = e.target.value; draw(); } });
    draw();
    return wrap;
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  /* --- Edit Player ------------------------------------------------------------------------- */
  function editButton(save, player, onChange) {
    if (!C() || !C().enabled(save) || !onChange || !player) return null;
    var b = el('button', { class: 'hd-btn is-quiet cm-btn-edit', type: 'button', 'aria-haspopup': 'dialog', text: 'Edit Player' });
    b.addEventListener('click', function () { openEditor(save, player.id, onChange, b); });
    return b;
  }

  function openEditor(save, pid, onChange, returnFocus) {
    var at = C().locate(save, pid);
    if (!at) return;
    var p = at.p, pool = at.pool, id = 'cme' + (++uid);
    var active = pool === 'players' || pool === 'freeAgents';
    var PA = window.HDPlayerAttributes, PT = window.HDTendencies, PM = window.HDPlayerMental, M = window.HDMorale, N = window.HDNationalities, R = window.HDRoster, I = window.HDInjuries;
    var errBox = el('p', { class: 'cm-form-error', role: 'alert' });
    function field(key, label, input, hint) {
      input.id = id + '-' + key.replace(/\./g, '-');
      return el('div', { class: 'hd-field cm-field' }, [
        el('label', { class: 'hd-label', for: input.id, text: label }),
        input,
        hint ? el('p', { class: 'cm-hint', id: input.id + '-hint', text: hint }) : null,
        el('p', { class: 'cm-field-error', id: input.id + '-error', 'data-cm-err': key })
      ]);
    }
    function num(key, v, min, max) { return el('input', { class: 'hd-input cm-num', type: 'number', inputmode: 'numeric', min: String(min), max: String(max), step: '1', value: v == null ? '' : String(v), 'data-cm': key }); }
    function txt(key, v, max) { return el('input', { class: 'hd-input', type: 'text', maxlength: String(max), value: v == null ? '' : String(v), 'data-cm': key, autocomplete: 'off' }); }
    function select(key, v, opts) {
      return el('select', { class: 'hd-select', 'data-cm': key }, opts.map(function (o) { return el('option', { value: o[0] == null ? '' : o[0], text: o[1], selected: String(o[0] == null ? '' : o[0]) === String(v == null ? '' : v) }); }));
    }
    function wrapSel(s) { return el('div', { class: 'hd-select-wrap' }, [s]); }
    function group(title, kids, gid) { return el('fieldset', { class: 'cm-group', id: id + '-g-' + gid }, [el('legend', { class: 'cm-legend', text: title })].concat(kids)); }
    var countries = Object.keys(N.COUNTRIES).map(function (k) { return [k, N.COUNTRIES[k].name]; }).sort(function (a, b) { return a[1] < b[1] ? -1 : 1; });

    var ovr = el('strong', { class: 'cm-live-ovr', text: String(p.overall) });
    var ageOut = el('span', { class: 'cm-hint', text: 'Age ' + (p.age != null ? p.age : '—') });
    var heightOut = el('span', { class: 'cm-hint', text: R.heightLabel(p.heightIn) });

    var groups = [];
    groups.push(group('Biography', [
      el('div', { class: 'cm-grid' }, [
        field('firstName', 'First name', txt('firstName', p.firstName, 30)),
        field('lastName', 'Last name', txt('lastName', p.lastName, 30)),
        field('suffix', 'Suffix', wrapSel(select('suffix', p.suffix, C().SUFFIXES.map(function (s) { return [s, s || 'None']; })))),
        field('gender', 'Gender', wrapSel(select('gender', p.gender, [['M', 'Male'], ['F', 'Female']]))),
        el('div', { class: 'hd-field cm-field' }, [el('label', { class: 'hd-label', for: id + '-birthDate', text: 'Date of birth' }),
          el('input', { class: 'hd-input', type: 'date', id: id + '-birthDate', value: p.birthDate || '', 'data-cm': 'birthDate' }), ageOut,
          el('p', { class: 'cm-field-error', 'data-cm-err': 'birthDate' })]),
        field('nationality', 'Nationality', wrapSel(select('nationality', p.nationality, countries))),
        field('birthCity', 'Hometown', txt('birthCity', p.birthCity, 40)),
        field('birthRegion', 'State / region', txt('birthRegion', p.birthRegion, 40)),
        field('birthCountry', 'Home country', wrapSel(select('birthCountry', p.birthCountry, countries))),
        field('college', 'College or previous team', txt('college', p.college, 60))
      ])
    ], 'bio'));
    groups.push(group('Physical & position', [
      el('div', { class: 'cm-grid' }, [
        el('div', { class: 'hd-field cm-field' }, [el('label', { class: 'hd-label', for: id + '-heightIn', text: 'Height (inches)' }), num('heightIn', p.heightIn, 60, 96), heightOut,
          el('p', { class: 'cm-field-error', 'data-cm-err': 'heightIn' })]),
        field('weightLb', 'Weight (lb)', num('weightLb', p.weightLb, 120, 350)),
        field('position', 'Position', wrapSel(select('position', p.position, R.POSITIONS.map(function (x) { return [x, R.POSITION_NAMES[x]]; })))),
        pool === 'players' ? field('jerseyNumber', 'Jersey number', num('jerseyNumber', p.jerseyNumber, 0, 99)) : null
      ].filter(Boolean))
    ], 'phys'));
    groups.push(group('Ratings', [
      el('p', { class: 'cm-hint' }, [el('span', { text: 'Overall is recalculated from the attributes with the game’s rating formula: ' }), ovr, el('span', { text: '.' })]),
      PA.GROUPS.map(function (g) {
        return el('div', { class: 'cm-subgroup' }, [el('h4', { class: 'cm-h4', text: g.label }), el('div', { class: 'cm-grid is-tight' },
          PA.ATTRIBUTES.filter(function (a) { return a.group === g.id; }).map(function (a) { return field('attr.' + a.key, a.label, num('attr.' + a.key, p.attributes[a.key], 0, 100)); }))]);
      }),
      el('div', { class: 'cm-grid' }, [field('potential', 'Potential', num('potential', p.potential, 0, 100), 'Never below the overall rating.')])
    ].reduce(function (a, x) { return a.concat(x); }, []), 'ratings'));
    groups.push(group('Tendencies', PT.GROUPS.map(function (g) {
      return el('div', { class: 'cm-subgroup' }, [el('h4', { class: 'cm-h4', text: g.label }), el('div', { class: 'cm-grid is-tight' },
        PT.TENDENCIES.filter(function (t) { return t.group === g.id; }).map(function (t) { return field('tend.' + t.key, t.label, num('tend.' + t.key, (p.tendencies || {})[t.key], 0, 100)); }))]);
    }), 'tend'));
    groups.push(group('Personality', [
      el('div', { class: 'cm-grid' }, [field('personality', 'Personality', wrapSel(select('personality', p.personality, Object.keys(M.PERSONALITIES).map(function (k) { return [k, M.PERSONALITIES[k].label]; }))))]),
      el('div', { class: 'cm-grid is-tight' }, PM.TRAITS.map(function (t) { return field('trait.' + t.key, t.label, num('trait.' + t.key, (p.traits || {})[t.key], 0, 100)); })
        .concat(PM.MENTAL.map(function (m) { return field('mental.' + m.key, m.label, num('mental.' + m.key, (p.mental || {})[m.key], 0, 100)); })))
    ], 'pers'));
    if (active) {
      groups.push(group('Condition & career', [
        el('div', { class: 'cm-grid is-tight' }, [
          field('morale', 'Morale', num('morale', p.condition && p.condition.morale != null ? Math.round(p.condition.morale) : null, 0, 100), 'Keeps moving toward what the player’s situation warrants.'),
          field('energy', 'Energy', num('energy', p.condition && p.condition.energy != null ? Math.round(p.condition.energy) : null, 0, 100)),
          field('experience', 'Years of experience', num('experience', p.experience, 0, 30))
        ])
      ], 'cond'));
    }
    // injuries: immediate actions
    var injBox = null;
    if (active) {
      var cat = I.CATALOG, codes = Object.keys(cat);
      var injNow = p.injury ? I.name(p.injury.code, p.injury.side) + ' · out until ' + Sn().formatDate(p.injury.returnDate, 'long') : 'Healthy';
      injBox = group('Injury', [
        el('p', { class: 'cm-hint', text: 'These apply right away (they’re logged and can be undone the same day).' }),
        el('div', { class: 'cm-row' }, [el('span', { text: 'Current: ' }), el('strong', { text: injNow }),
          p.injury ? el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-heal': '', text: 'Heal now' }) : null]),
        el('div', { class: 'cm-grid' }, [
          field('inj.code', 'Injury', wrapSel(select('inj.code', '', [['', 'Choose…']].concat(codes.map(function (k) { return [k, cap(I.name(k, cat[k].sided ? 'L' : null).replace(/^left /, ''))]; }))))),
          field('inj.side', 'Side', wrapSel(select('inj.side', '', [['', '—'], ['L', 'Left'], ['R', 'Right']]))),
          field('inj.days', 'Days out', num('inj.days', 14, 1, 400))
        ]),
        el('div', { class: 'cm-row' }, [el('button', { class: 'hd-btn cm-btn-danger', type: 'button', 'data-cm-injure': '', text: 'Assign injury' })])
      ], 'inj');
    }

    var form = el('form', { class: 'cm-form', novalidate: true }, groups.concat(injBox ? [injBox] : []));
    var nav = el('nav', { class: 'cm-jump', 'aria-label': 'Editor sections' }, Array.prototype.map.call(groups.concat(injBox ? [injBox] : []), function (g) {
      return el('a', { href: '#' + g.id, class: 'cm-jump-link', text: g.querySelector('legend').textContent });
    }));
    var saveBtn = el('button', { class: 'hd-btn cm-btn-gold', type: 'submit', text: 'Save changes' });
    var d = el('dialog', { class: 'hd-dialog cm-editor', 'aria-labelledby': id + '-t' }, [
      el('div', { class: 'cm-editor-sheet' }, [
        el('header', { class: 'cm-editor-head' }, [
          el('div', null, [el('p', { class: 'hd-eyebrow cm-eyebrow', text: 'Commissioner · Edit Player' }), el('h2', { class: 'hd-dialog-title', id: id + '-t', text: window.HDPlayerIdentity.fullName(p) })]),
          el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-cm-close': '', 'aria-label': 'Close without saving', text: 'Close' })
        ]),
        nav,
        el('div', { class: 'cm-editor-body' }, [form]),
        el('footer', { class: 'cm-editor-foot' }, [errBox, el('div', { class: 'hd-dialog-actions' }, [el('button', { class: 'hd-btn', type: 'button', 'data-cm-close': '', text: 'Cancel' }), saveBtn])])
      ])
    ]);
    form.id = id + '-form'; saveBtn.setAttribute('form', form.id);
    document.body.appendChild(d);

    function intOf(v) { if (v === '' || v == null) return undefined; var n = Number(v); return isFinite(n) ? n : NaN; }
    function collect() {
      var ch = { attributes: {}, tendencies: {}, traits: {}, mental: {} };
      d.querySelectorAll('[data-cm]').forEach(function (inp) {
        var k = inp.getAttribute('data-cm'), v = inp.value;
        if (/^inj\./.test(k)) return;
        if (/^attr\./.test(k)) { ch.attributes[k.slice(5)] = intOf(v); return; }
        if (/^tend\./.test(k)) { ch.tendencies[k.slice(5)] = intOf(v); return; }
        if (/^trait\./.test(k)) { ch.traits[k.slice(6)] = intOf(v); return; }
        if (/^mental\./.test(k)) { ch.mental[k.slice(7)] = intOf(v); return; }
        if (inp.type === 'number') { var n = intOf(v); if (n !== undefined) ch[k] = n; return; }
        ch[k] = k === 'suffix' ? (v || null) : v;
      });
      ['attributes', 'tendencies', 'traits', 'mental'].forEach(function (g) { Object.keys(ch[g]).forEach(function (k) { if (ch[g][k] === undefined) delete ch[g][k]; }); });
      return ch;
    }
    function showErrors(errs) {
      d.querySelectorAll('[data-cm-err]').forEach(function (n) {
        var k = n.getAttribute('data-cm-err'), msg = errs[k] || errs[k.replace(/^attr\./, 'attr.').replace(/^tend\./, 'tend.')] || '';
        n.textContent = msg;
        var inp = d.querySelector('[data-cm="' + k + '"]');
        if (inp) { if (msg) { inp.setAttribute('aria-invalid', 'true'); inp.setAttribute('aria-describedby', n.id || ''); } else inp.removeAttribute('aria-invalid'); }
      });
      var keys = Object.keys(errs);
      errBox.textContent = errs._ || (keys.length ? 'Fix the highlighted ' + (keys.length === 1 ? 'field' : keys.length + ' fields') + '.' : '');
      if (keys.length) { var first = d.querySelector('[aria-invalid="true"]'); if (first) first.focus(); }
    }
    function live() {
      var r = C().preview(save, pid, collect());
      if (!r) return;
      ovr.textContent = String(r.next.overall);
      ageOut.textContent = 'Age ' + (r.errors.birthDate ? '—' : r.next.age);
      var h = Number(d.querySelector('[data-cm="heightIn"]').value);
      heightOut.textContent = h >= 60 && h <= 96 ? R.heightLabel(h) : '—';
    }
    form.addEventListener('input', live);
    form.addEventListener('change', live);
    function close() { if (d.open) d.close(); }
    d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); if (returnFocus && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true }); });
    d.addEventListener('cancel', function () { /* Esc closes without saving */ });
    function commit(copy, ok) {
      saveBtn.disabled = true;
      Promise.resolve(onChange(copy)).then(function () { close(); if (ok) ok(); }).catch(function (err) { saveBtn.disabled = false; errBox.textContent = 'Not saved. ' + (err && err.message || ''); });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var copy = window.HDDynasty.editableCopy(save), res = C().editPlayer(copy, pid, collect());
      if (!res.ok) { showErrors(res.errors); return; }
      showErrors({});
      if (res.unchanged) { close(); return; }
      commit(copy);
    });
    d.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-cm-close')) { close(); return; }
      if (b.hasAttribute('data-cm-heal')) {
        var c1 = window.HDDynasty.editableCopy(save), r1 = C().healInjury(c1, pid);
        if (!r1.ok) { errBox.textContent = r1.errors._; return; }
        commit(c1);
        return;
      }
      if (b.hasAttribute('data-cm-injure')) {
        var spec = { code: d.querySelector('[data-cm="inj.code"]').value, side: d.querySelector('[data-cm="inj.side"]').value || null, days: intOf(d.querySelector('[data-cm="inj.days"]').value) };
        var c2 = window.HDDynasty.editableCopy(save), r2 = C().assignInjury(c2, pid, spec);
        if (!r2.ok) { showErrors(Object.keys(r2.errors).reduce(function (o, k) { o['inj.' + k] = r2.errors[k]; return o; }, {})); return; }
        confirmDialog({ title: 'Assign this injury?', danger: true, confirmLabel: 'Assign injury', message: window.HDPlayerIdentity.fullName(p) + ' will be out with ' + I.describe(spec.code, spec.side) + ' for ' + spec.days + (spec.days === 1 ? ' day' : ' days') + '. It’s reported like any other injury.' })
          .then(function (yes) { if (yes) commit(c2); });
      }
    });
    d.showModal();
    var first = d.querySelector('[data-cm="firstName"]');
    if (first) first.focus();
  }

  window.HDCommissionerUI = { settingsSection: settingsSection, editButton: editButton, openEditor: openEditor, indicator: indicator, confirm: confirmDialog, CONFIRM_TEXT: CONFIRM_TEXT };
})();
