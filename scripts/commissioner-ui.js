/* ==========================================================================
   HOOPS DYNASTY — Commissioner Mode UI (gold accents; scripts/commissioner.js
   holds every rule and records the activity log)

   HDCommissionerUI.settingsSection(save, host) -> <section>
     Settings › Commissioner Mode: the enable switch (a confirmation dialog
     before turning it on; a recovery point is saved first), recovery points
     (create, restore one from this season), and the Activity Log with
     filters (season, action type, team, player) and Undo for recent actions.
     The log stays readable while the mode is off. Discipline (mode on): the
     season's technical-foul leaders with a one-game suspension each, and
     the active suspensions with Lift.
     host: { persist(copy, message) -> Promise, restore(key, after?, message?) -> Promise }
     (after(restored) -> copy to save: a structural action's undo restores its
     undo point, then re-adds the log entry as undone)
   HDCommissionerUI.editButton(save, player, onChange) -> button | null
     "Edit Player" on a player profile (current season, mode on). Opens the
     editor: biography, physical, ratings (live overall from the existing
     formula), potential, tendencies, personality, condition, career, and
     immediate injury actions (heal / assign), and immediate structural
     actions: contract (seasons, salaries, guarantees, options), move /
     release / sign, retire / bring back, add a relative, and Events &
     discipline (suspend / lift, trade request, farewell announcement,
     pregnancy and maternity leave, death: confirmed twice). Each structural
     action is validated, confirmed, then an undo point is saved
     (HDSaves.snapshot …, { undo: true }) and passed as restoreKey.
     onChange(copy) persists.
   HDCommissionerUI.createButton(save, onChange) -> button | null
     "Create Player" (League and Roster headers, mode on): the same editor on a
     random player from the league's generators, with a Placement group (free
     agency / a team with salary, seasons and jersey / the open draft class)
     and Randomize Player.
   HDCommissionerUI.indicator(save) -> boolean (the shell shows the gold
     "Commissioner Mode Active" tag when true)
   HDCommissionerUI.confirm({ title, message, confirmLabel, danger }) -> Promise<boolean>
   League administration (PR8, Settings): adminTools(save, host, status) inside
   settingsSection: franchise control, free agents, the draft (class, every
   future pick via pickDialog), expansion (withdraw, protected lists),
   restricted settings (apply now), pending actions.
   Teams (PR7, Team Management): saveTeam(save, team, persist) (held city /
   population / division changes), teamPanel(save, teamId, persist, say)
   (planned changes, finances and fans, chemistry, owner, head coach, GM).
   Trades and FA (PR6): tradesBar (Force Trade, Review Pending Trades, Require
   Commissioner Trade Approval), forceTradeDialog, reviewDialog, financesBar
   (Dead Money, Grant Hardship Exception), signButton (Free Agents tab: opens
   Edit Player's Sign section), roster-limit override boxes in the editor.
   Draft (Draft tab): draftBar (Create Prospect, Regenerate Class, Rig Draft
   Lottery), rigDialog, pickDialog (owner, forced selection, protection, swap),
   prospectAction ('remove' | 'pick'), tag(title), runAction(save, run, persist,
   { structural, confirm, label }).
   Forced outcomes (Schedule and Playoffs): outcomeTag(save, g) (the gold CM
   marker, shown whenever a game has one), outcomeControl(save, g, apply) (the
   game dialog block), selectBar / markCards (select several games in the
   Schedule, then one outcome), seriesControl (every remaining game of a playoff
   series), applyOutcome(save, ids, mode, persist).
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

    // league administration (PR8)
    if (on) sec.appendChild(adminTools(save, host, status));

    // discipline: the season's technical fouls and active suspensions
    if (on) sec.appendChild(disciplineBox(save));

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
      var sp = b.getAttribute('data-cm-tsusp') || b.getAttribute('data-cm-tlift');
      if (sp) {
        var lift = b.hasAttribute('data-cm-tlift'), nm = personName(save, sp);
        var run = function (c, o) { return lift ? C().liftSuspension(c, sp, o) : C().suspendPlayer(c, sp, 1, 'technicals', o); };
        var test = run(window.HDDynasty.editableCopy(save), {});
        if (!test.ok) { status.textContent = test.errors[Object.keys(test.errors)[0]]; return; }
        confirmDialog(lift ? { title: 'Lift the suspension?', confirmLabel: 'Lift suspension', message: nm + ' is available again from the next game.' }
          : { title: 'Suspend for one game?', danger: true, confirmLabel: 'Suspend', message: 'The league suspends ' + nm + ' one game for an accumulation of technical fouls. It’s reported in the News Feed.' })
          .then(function (yes) {
            if (!yes) return;
            b.disabled = true; status.textContent = 'Saving an undo point…';
            window.HDSaves.snapshot(save, lift ? 'Before: Lift suspension' : 'Before: Suspension', { undo: true }).catch(function () { return null; }).then(function (meta) {
              var c = window.HDDynasty.editableCopy(save), r = run(c, meta ? { restoreKey: meta.key } : {});
              if (!r.ok) { status.textContent = r.errors[Object.keys(r.errors)[0]]; b.disabled = false; return; }
              host.persist(c, r.entry.text.replace(/^Commissioner /, 'Done: '));
            });
          });
        return;
      }
      var u = b.getAttribute('data-cm-undo');
      if (u) {
        var cp = window.HDDynasty.editableCopy(save), r = C().undo(cp, u);
        if (!r.ok && r.restore) {
          // a structural action: go back to the undo point saved just before it, keep the log
          var entry = r.entry;
          confirmDialog({ title: 'Undo this action?', confirmLabel: 'Undo', message: 'The league goes back to just before: ' + entry.text })
            .then(function (yes) { if (yes) host.restore(r.restore, function (restored) { var c2 = window.HDDynasty.editableCopy(restored); C().afterRestore(c2, entry); return c2; }, 'Undone.'); });
          return;
        }
        if (!r.ok) { status.textContent = r.errors._; return; }
        host.persist(cp, 'Undone.');
      }
    });
    return sec;
  }

  function disciplineBox(save) {
    var Su = window.HDSuspensions, box = el('div', { class: 'cm-discipline' });
    if (!Su) return box;
    var Y = save.calendar.seasonYear, byId = {};
    (save.players || []).concat(save.freeAgents || []).forEach(function (p) { byId[p.id] = p; });
    var teamName = function (t) { var x = save.teams.filter(function (q) { return q.id === t; })[0]; return x ? x.fullName : 'Free agent'; };
    box.appendChild(el('h3', { class: 'cm-sub', text: 'Discipline' }));
    box.appendChild(el('p', { class: 'cm-text', text: 'Technical fouls this season (regular season and playoffs). The league never suspends anyone on its own: a suspension is your call, served in the player’s team games.' }));
    var rows = Su.technicals(save, Y).filter(function (x) { return byId[x.playerId]; }).slice(0, 15);
    if (!rows.length) box.appendChild(el('p', { class: 'cm-muted', text: 'No technical fouls yet this season.' }));
    else {
      box.appendChild(el('div', { class: 'cm-table-wrap' }, [el('table', { class: 'hd-table cm-table' }, [
        el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: 'Player' }), el('th', { scope: 'col', text: 'Team' }), el('th', { scope: 'col', class: 'is-num', text: 'Techs' }), el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: '' })])]),
        el('tbody', null, rows.map(function (x) {
          var p = byId[x.playerId], a = Su.active(save, p.id), nm = window.HDPlayerIdentity.fullName(p);
          return el('tr', null, [
            el('th', { scope: 'row', text: nm }), el('td', { text: teamName(p.teamId) }), el('td', { class: 'is-num', text: String(x.tf) }),
            el('td', { text: a ? Su.label(a) : '—' }),
            el('td', null, [a ? el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-cm-tlift': p.id, 'aria-label': 'Lift ' + nm + '’s suspension', text: 'Lift' })
              : el('button', { class: 'hd-btn cm-btn-danger', type: 'button', 'data-cm-tsusp': p.id, 'aria-label': 'Suspend ' + nm + ' one game', text: 'Suspend 1 game' })])
          ]);
        }))
      ])]));
    }
    var act = (save.suspensions ? save.suspensions.items : []).filter(function (x) { return x.status === 'active' && byId[x.playerId] && !rows.some(function (r) { return r.playerId === x.playerId; }); });
    if (act.length) {
      box.appendChild(el('h4', { class: 'cm-h4', text: 'Other active suspensions' }));
      box.appendChild(el('ul', { class: 'cm-snap-list' }, act.map(function (x) {
        var nm = window.HDPlayerIdentity.fullName(byId[x.playerId]);
        return el('li', { class: 'cm-snap' }, [el('span', { class: 'cm-snap-text' }, [el('strong', { text: nm }), el('span', { class: 'cm-muted', text: ' · ' + Su.label(x) + ' · ' + Su.REASONS[x.reason].label })]),
          el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-cm-tlift': x.playerId, 'aria-label': 'Lift ' + nm + '’s suspension', text: 'Lift' })]);
      })));
    }
    return box;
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

  // create: { nonce, destination, teamId } opens the editor on a new random player (Create Player)
  function createButton(save, onChange) {
    if (!C() || !C().enabled(save) || !onChange) return null;
    var b = el('button', { class: 'hd-btn cm-btn-gold cm-btn-create', type: 'button', 'aria-haspopup': 'dialog', text: 'Create Player' });
    b.addEventListener('click', function () { openEditor(save, null, onChange, b, { nonce: Date.now() % 100000, destination: 'fa', returnFocus: b }); });
    return b;
  }

  // "Override the roster limit" (Commissioner Mode PR6): up to HDCommissioner.ROSTER_CAP players
  function rosterBoxFor(save, pre) {
    var lim = C().rosterLimit(save, true), id = 'cm-over-' + pre + '-' + (++uid);
    return el('div', { class: 'cm-check' }, [
      el('input', { type: 'checkbox', id: id, 'data-cm-over': pre }),
      el('label', { for: id, text: 'Override the roster limit (' + save.league.rules.rosterSize + '): up to ' + lim + ' players' })
    ]);
  }
  function openEditor(save, pid, onChange, returnFocus, create) {
    function rosterBox(pre) { return rosterBoxFor(save, pre); }
    var p, pool, id = 'cme' + (++uid);
    if (create) {
      p = C().randomPlayer(save, { nonce: create.nonce, destination: create.destination });
      pool = create.destination === 'draft' ? 'prospects' : 'freeAgents';
    } else {
      var at = C().locate(save, pid);
      if (!at) return;
      p = at.p; pool = at.pool;
    }
    var active = pool === 'players' || pool === 'freeAgents';
    var PA = window.HDPlayerAttributes, PT = window.HDTendencies, PM = window.HDPlayerMental, M = window.HDMorale, N = window.HDNationalities, R = window.HDRoster, I = window.HDInjuries;
    var errBox = el('p', { class: 'cm-form-error', role: 'alert' });
    function field(key, label, input, hint) {
      var ctl = /^(INPUT|SELECT|TEXTAREA)$/.test(input.tagName) ? input : input.querySelector('input, select, textarea') || input;
      ctl.id = id + '-' + key.replace(/\./g, '-');
      return el('div', { class: 'hd-field cm-field' }, [
        el('label', { class: 'hd-label', for: ctl.id, text: label }),
        input,
        hint ? el('p', { class: 'cm-hint', id: ctl.id + '-hint', text: hint }) : null,
        el('p', { class: 'cm-field-error', id: ctl.id + '-error', 'data-cm-err': key })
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

    if (create) injBox = null;
    var Cn = window.HDContracts, Y = save.calendar.seasonYear, rng = C().salaryRange(save, p), maxY = C().maxYears(save);
    var teamsSorted = save.teams.slice().sort(function (a, b) { return a.fullName < b.fullName ? -1 : 1; });
    function teamOpts(skip) {
      var size = save.league.rules.rosterSize;
      return [['', 'Choose…']].concat(teamsSorted.filter(function (t) { return t.id !== skip; }).map(function (t) {
        return [t.id, t.fullName + ' (' + save.players.filter(function (q) { return q.teamId === t.id; }).length + '/' + size + ')'];
      }));
    }
    function withLabel(n, t) { n.setAttribute('aria-label', t); return n; }
    function millions(n) { return (Math.round(n / 10000) / 100).toFixed(2); }
    function moneyIn(key, dollars) {
      var i = el('input', { class: 'hd-input cm-num', type: 'number', inputmode: 'decimal', min: millions(rng.min), max: millions(rng.max), step: '0.01', value: dollars == null ? '' : millions(dollars), 'data-cm': key });
      if (dollars != null) { i.setAttribute('data-orig', String(dollars)); i.setAttribute('data-orig-shown', millions(dollars)); }
      return i;
    }
    function dollarsOf(inp) {
      if (!inp || inp.value === '') return NaN;
      if (inp.getAttribute('data-orig-shown') === inp.value) return Number(inp.getAttribute('data-orig'));
      return Math.round(Number(inp.value) * 100) * 10000;
    }
    function fill(t) { return window.HDPersonnel ? window.HDPersonnel.fill(t, p) : t; }
    var salaryHint = 'In $ millions: ' + millions(rng.min) + '–' + millions(rng.max) + ' (the league minimum for this player’s experience up to the cap).';
    var moveBox = null, famBox = null, placeBox = null, d0ct = null;

    if (create) {
      placeBox = group('Placement', [
        el('p', { class: 'cm-hint', text: 'A created player is a normal player: same development, contracts, morale and simulation as everyone else. Randomize re-rolls a new one from the league’s own generators.' }),
        el('div', { class: 'cm-grid' }, [
          field('place.destination', 'Goes to', wrapSel(select('place.destination', create.destination, [['fa', 'Free agency'], ['team', 'A team (signed now)'], ['draft', 'The ' + (Y + 1) + ' draft class']]))),
          el('div', { class: 'cm-team-only cm-grid is-flat' }, [
            field('place.teamId', 'Team', wrapSel(select('place.teamId', create.teamId || '', teamOpts(null)))),
            rosterBox('place'),
            field('place.salary', 'Salary per season', moneyIn('place.salary', rng.min), salaryHint),
            field('place.years', 'Seasons', num('place.years', 1, 1, maxY), '1–' + maxY + '.'),
            field('place.jerseyNumber', 'Jersey number', num('place.jerseyNumber', p.jerseyNumber, 0, 99))
          ])
        ])
      ], 'place');
    } else if (pool !== 'prospects') {
      var kids = [el('p', { class: 'cm-hint', text: 'These apply right away. Each one saves an undo point first: it can be undone from the Activity Log until the league moves on.' })];
      if (pool === 'players') {
        var ct = Cn.activeContract(save, p.id);
        if (ct && !ct.term) {
          var live = ct.years.filter(function (y) { return y.seasonYear >= Y; });
          var tbody = el('tbody');
          var addRow = function (y, i) {
            var lab = Sn().label(y.seasonYear), g = y.guarantee || 'full', gOpts = [['full', 'Guaranteed'], ['none', 'Non-guaranteed']].concat(g === 'partial' ? [['partial', 'Partial (kept)']] : []);
            tbody.appendChild(el('tr', { 'data-ct-row': String(y.seasonYear) }, [
              el('th', { scope: 'row', text: Sn().label(y.seasonYear) }),
              el('td', null, [withLabel(moneyIn('ct.salary.' + i, y.salary), lab + ' salary, $ millions'), el('p', { class: 'cm-field-error', 'data-cm-err': 'ct.salary.' + i })]),
              el('td', null, [wrapSel(withLabel(select('ct.guarantee.' + i, g, gOpts), lab + ' guarantee')), el('p', { class: 'cm-field-error', 'data-cm-err': 'ct.guarantee.' + i })]),
              el('td', null, [wrapSel(withLabel(select('ct.option.' + i, y.option || '', [['', 'None'], ['player', 'Player option'], ['team', 'Team option']]), lab + ' option')), el('p', { class: 'cm-field-error', 'data-cm-err': 'ct.option.' + i })])
            ]));
          };
          live.forEach(addRow);
          kids.push(el('div', { class: 'cm-subgroup' }, [
            el('h4', { class: 'cm-h4', text: 'Contract' }),
            el('p', { class: 'cm-hint', text: 'This season on. ' + salaryHint }),
            el('div', { class: 'cm-table-wrap' }, [el('table', { class: 'cm-table', 'aria-label': 'Contract, this season on' }, [
              el('thead', null, [el('tr', null, ['Season', 'Salary ($M)', 'Guarantee', 'Option'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]),
              tbody
            ])]),
            el('p', { class: 'cm-field-error', 'data-cm-err': 'ct.years' }),
            el('div', { class: 'cm-row' }, [
              el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-ct-add': '', text: 'Add a season' }),
              el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-ct-drop': '', text: 'Remove the last season' }),
              el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'contract', text: 'Apply contract' })
            ])
          ]));
          d0ct = { tbody: tbody, addRow: addRow };
        } else kids.push(el('p', { class: 'cm-hint', text: ct ? '10-day contracts can’t be edited.' : 'No active contract.' }));
        kids.push(el('div', { class: 'cm-subgroup' }, [
          el('h4', { class: 'cm-h4', text: 'Team' }),
          el('div', { class: 'cm-grid' }, [field('ct.teamId', 'Move to', wrapSel(select('ct.teamId', '', teamOpts(p.teamId))), fill('{His} contract goes with {him}.'))]),
          rosterBox('ct'),
          el('div', { class: 'cm-row' }, [
            el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'move', text: 'Move player' }),
            el('button', { class: 'hd-btn cm-btn-danger', type: 'button', 'data-cm-act': 'release', text: 'Release' })
          ])
        ]));
      } else if (pool === 'freeAgents') {
        kids.push(el('div', { class: 'cm-subgroup' }, [
          el('h4', { class: 'cm-h4', text: 'Sign' }),
          el('p', { class: 'cm-hint', text: fill('On your terms: {his} asking price, cap room and Bird rights don’t apply. Roster limits do, unless you override them.') }),
          el('div', { class: 'cm-grid' }, [
            field('ct.teamId', 'Team', wrapSel(select('ct.teamId', '', teamOpts(null)))),
            field('ct.salary', 'Salary per season', moneyIn('ct.salary', rng.min), salaryHint),
            field('ct.years', 'Seasons', num('ct.years', 1, 1, maxY), '1–' + maxY + '.')
          ]),
          rosterBox('ct'),
          el('div', { class: 'cm-row' }, [el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'sign', text: 'Sign player' })])
        ]));
      }
      kids.push(el('div', { class: 'cm-subgroup' }, [
        el('h4', { class: 'cm-h4', text: 'Retirement' }),
        el('div', { class: 'cm-row' }, [pool === 'retiredPlayers'
          ? el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'unretire', text: 'Bring out of retirement' })
          : el('button', { class: 'hd-btn cm-btn-danger', type: 'button', 'data-cm-act': 'retire', text: 'Retire now' })])
      ]));
      moveBox = group(pool === 'retiredPlayers' ? 'Career status' : 'Contract, team & career', kids, 'move');
    }
    if (!create) {
      var people = [];
      ['players', 'freeAgents', 'retiredPlayers'].forEach(function (k) { (save[k] || []).forEach(function (q) { if (q.id !== p.id) people.push(q); }); });
      ((save.draft && save.draft.prospects) || []).forEach(function (q) { if (q.id !== p.id) people.push(q); });
      var listId = id + '-people';
      famBox = group('Family', [
        el('p', { class: 'cm-hint', text: 'Adds a tie to the league’s family records (it shows on both profiles). A parent is at least 15 years older; twins share a birth date.' }),
        el('div', { class: 'cm-grid' }, [
          field('fam.type', 'Relationship', wrapSel(select('fam.type', 'sibling', [['sibling', 'Sibling of…'], ['child', 'Child of… (the other is the parent)'], ['parent', 'Parent of…']]))),
          field('fam.kind', 'Siblings', wrapSel(select('fam.kind', 'full', [['full', 'Full siblings'], ['half', 'Half siblings'], ['twin', 'Twins']]))),
          field('fam.person', 'Relative', el('input', { class: 'hd-input', type: 'text', list: listId, autocomplete: 'off', 'data-cm': 'fam.person', placeholder: 'Type a name' }), 'Anyone in the league’s records: players, free agents, retired players, prospects.')
        ]),
        el('datalist', { id: listId }, people.map(function (q) { return el('option', { value: window.HDPlayerIdentity.fullName(q) }); })),
        el('div', { class: 'cm-row' }, [el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'family', text: 'Add relative' })])
      ], 'fam');
      var byName = {};
      people.forEach(function (q) { byName[window.HDPlayerIdentity.fullName(q).toLowerCase()] = q.id; });
    }
    // player events and discipline (current players and free agents)
    var evBox = null;
    if (active && !create) {
      var Su = window.HDSuspensions, susp = Su && Su.active(save, p.id), Mt = window.HDMaternity, Rt = window.HDRetirement;
      var techs = Su ? (Su.technicals(save, Y).filter(function (x) { return x.playerId === p.id; })[0] || { tf: 0 }).tf : 0;
      var since = Sn().windowStart(Y), asked = !!(p.condition && p.condition.tradeRequestAt && p.condition.tradeRequestAt >= since);
      var evKids = [el('p', { class: 'cm-hint', text: 'These apply right away and are reported in the News Feed the way the league would report them (never as commissioner actions). Each can be undone until the league moves on.' })];
      evKids.push(el('div', { class: 'cm-subgroup' }, [
        el('h4', { class: 'cm-h4', text: 'Suspension' }),
        el('p', { class: 'cm-hint', text: 'Technical fouls this season: ' + techs + '. ' + fill('A suspension is served in {his} team’s regular-season and playoff games; {he} sit{s} out like an injured player.') }),
        susp ? el('div', { class: 'cm-row' }, [el('span', { text: 'Current: ' }), el('strong', { text: Su.label(susp) + ' · ' + Su.REASONS[susp.reason].label }),
          el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'lift', text: 'Lift suspension' })]) : null,
        susp ? null : el('div', { class: 'cm-grid' }, [
          field('ev.games', 'Games', num('ev.games', 1, 1, Su ? Su.MAX_GAMES : 82)),
          field('ev.reason', 'Reason', wrapSel(select('ev.reason', techs >= 2 ? 'technicals' : 'conduct', Object.keys(Su ? Su.REASONS : {}).map(function (k) { return [k, Su.REASONS[k].label]; }))))
        ]),
        susp ? null : el('div', { class: 'cm-row' }, [el('button', { class: 'hd-btn cm-btn-danger', type: 'button', 'data-cm-act': 'suspend', text: 'Suspend' })])
      ]));
      if (pool === 'players') {
        evKids.push(el('div', { class: 'cm-subgroup' }, [
          el('h4', { class: 'cm-h4', text: 'Trade request' }),
          el('p', { class: 'cm-hint', text: asked ? fill('{He} requested a trade on ' + Sn().formatDate(p.condition.tradeRequestAt, 'long') + '.') : fill('A public request: trade talks, the Watch List and {his} profile treat it like any other.') }),
          el('div', { class: 'cm-row' }, [asked
            ? el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'withdraw', text: 'Withdraw request' })
            : el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'request', text: 'Request a trade' })])
        ]));
        var retiring = Rt && Rt.isRetiring(save, p);
        evKids.push(el('div', { class: 'cm-subgroup' }, [
          el('h4', { class: 'cm-h4', text: 'Retirement announcement' }),
          el('p', { class: 'cm-hint', text: retiring ? fill('{He} has announced this is {his} final season.') : fill('{He} announce{s} that this season is {his} last, and retire{s} when it ends.') }),
          retiring ? null : el('div', { class: 'cm-row' }, [el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'farewell', text: 'Announce final season' })])
        ]));
      }
      if (p.gender === 'F' && Mt) {
        var ms = Mt.status(save, p), mbtn = null;
        if (!ms) mbtn = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'mat-announce', text: 'Announce pregnancy' });
        else if (ms.stage === 'expecting' && ms.event.leave) mbtn = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'mat-leave', text: 'Begin maternity leave' });
        else if (ms.out && ms.event.born) mbtn = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-act': 'mat-return', text: 'Clear to return' });
        evKids.push(el('div', { class: 'cm-subgroup' }, [
          el('h4', { class: 'cm-h4', text: 'Pregnancy & maternity leave' }),
          el('p', { class: 'cm-hint', text: ms ? 'Current: ' + ms.label + (ms.out && ms.returnDate ? ' · cleared to return ' + Sn().formatDate(ms.returnDate, 'long') : '') + '.' : 'No pregnancy in progress.' }),
          mbtn ? el('div', { class: 'cm-row' }, [mbtn]) : null
        ]));
      }
      evKids.push(el('div', { class: 'cm-subgroup' }, [
        el('h4', { class: 'cm-h4', text: 'Death' }),
        el('p', { class: 'cm-hint', text: fill('Records {his} passing: {he} become{s} Deceased, {his} contract ends, and the league holds its memorials. Asks twice.') }),
        el('div', { class: 'cm-row' }, [el('button', { class: 'hd-btn cm-btn-danger', type: 'button', 'data-cm-act': 'death', text: 'Record death…' })])
      ]));
      evBox = group('Events & discipline', evKids, 'events');
    }
    if (placeBox) groups.unshift(placeBox);
    var extra = [injBox, evBox, moveBox, famBox].filter(Boolean);

    var form = el('form', { class: 'cm-form', novalidate: true }, groups.concat(extra));
    var nav = el('nav', { class: 'cm-jump', 'aria-label': 'Editor sections' }, Array.prototype.map.call(groups.concat(extra), function (g) {
      return el('a', { href: '#' + g.id, class: 'cm-jump-link', text: g.querySelector('legend').textContent });
    }));
    var saveBtn = el('button', { class: 'hd-btn cm-btn-gold', type: 'submit', text: create ? 'Create player' : 'Save changes' });
    var d = el('dialog', { class: 'hd-dialog cm-editor', 'aria-labelledby': id + '-t' }, [
      el('div', { class: 'cm-editor-sheet' }, [
        el('header', { class: 'cm-editor-head' }, [
          el('div', null, [el('p', { class: 'hd-eyebrow cm-eyebrow', text: create ? 'Commissioner · Create Player' : 'Commissioner · Edit Player' }), el('h2', { class: 'hd-dialog-title', id: id + '-t', text: window.HDPlayerIdentity.fullName(p) })]),
          el('div', { class: 'cm-row' }, [
            create ? el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-random': '', text: 'Randomize Player' }) : null,
            el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-cm-close': '', 'aria-label': 'Close without saving', text: 'Close' })
          ])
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
        if (/^(inj|ct|fam|place|ev)\./.test(k)) return;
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
      var r = create ? C().previewNew(save, p, collect(), placeVal('destination')) : C().preview(save, pid, collect());
      if (!r) return;
      ovr.textContent = String(r.next.overall);
      ageOut.textContent = 'Age ' + (r.errors.birthDate ? '—' : r.next.age);
      var h = Number(d.querySelector('[data-cm="heightIn"]').value);
      heightOut.textContent = h >= 60 && h <= 96 ? R.heightLabel(h) : '—';
    }
    function placeVal(k) { var n = d.querySelector('[data-cm="place.' + k + '"]'); return n ? n.value : null; }
    function syncPlace() {
      var t = d.querySelector('.cm-team-only');
      if (t) t.hidden = placeVal('destination') !== 'team';
      var g = document.getElementById(id + '-g-cond');
      if (g) g.hidden = placeVal('destination') === 'draft';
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
      if (create) { submitCreate(); return; }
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
      if (b.hasAttribute('data-cm-random')) { reopen(create.nonce + 1); return; }
      if (b.hasAttribute('data-ct-add') && d0ct) {
        var rows = d0ct.tbody.querySelectorAll('tr');
        if (rows.length >= maxY) { showErrors({ 'ct.years': 'Contracts run at most ' + maxY + ' seasons.' }); return; }
        var lastSal = rows.length ? dollarsOf(rows[rows.length - 1].querySelector('[data-cm^="ct.salary."]')) : rng.min;
        d0ct.addRow({ seasonYear: Y + rows.length, salary: isFinite(lastSal) ? lastSal : rng.min, guarantee: 'full', option: null }, rows.length);
        return;
      }
      if (b.hasAttribute('data-ct-drop') && d0ct) {
        var rs = d0ct.tbody.querySelectorAll('tr');
        if (rs.length <= 1) { showErrors({ 'ct.years': fill('Keep at least this season (or release {him}).') }); return; }
        rs[rs.length - 1].remove();
        return;
      }
      var act = b.getAttribute('data-cm-act');
      if (act) { structural(act); return; }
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
    function reopen(nonce) {
      var keep = { nonce: nonce, destination: placeVal('destination') || create.destination, teamId: placeVal('teamId') || create.teamId };
      returnFocus = null; close();
      setTimeout(function () { openEditor(save, null, onChange, create.returnFocus, keep); }, 0);
    }
    function val(key) { var n = d.querySelector('[data-cm="' + key + '"]'); return n ? n.value : ''; }
    function prefixErrors(errs, pre, keys) {
      var o = {};
      Object.keys(errs).forEach(function (k) { o[keys.indexOf(k.split('.')[0]) !== -1 ? pre + k : k] = errs[k]; });
      return o;
    }
    // the roster-limit override box of a section ('ct' | 'place')
    function overRoster(pre) { var n = d.querySelector('[data-cm-over="' + pre + '"]'); return !!(n && n.checked); }
    function withOver(pre, run) { return function (c, o) { return run(c, Object.assign({}, o, { overrideRoster: overRoster(pre) })); }; }
    // Validate on a scratch copy, confirm, save an undo point, then apply for real
    function guarded(run, conf, mapErr) {
      var test = run(window.HDDynasty.editableCopy(save), {});
      if (!test.ok) { showErrors(mapErr ? mapErr(test.errors) : test.errors); return; }
      showErrors({});
      Promise.resolve(conf ? confirmDialog(conf) : true).then(function (yes) {
        if (!yes) return;
        errBox.textContent = 'Saving an undo point…';
        var snap = window.HDSaves && window.HDSaves.snapshot ? window.HDSaves.snapshot(save, 'Before: ' + (conf ? conf.title.replace(/\?$/, '') : 'Commissioner action'), { undo: true }).catch(function () { return null; }) : Promise.resolve(null);
        snap.then(function (meta) {
          var copy = window.HDDynasty.editableCopy(save), res = run(copy, meta ? { restoreKey: meta.key } : {});
          if (!res.ok) { showErrors(mapErr ? mapErr(res.errors) : res.errors); return; }
          errBox.textContent = meta ? '' : 'No undo point could be saved on this device: this action is final.';
          commit(copy);
        });
      });
    }
    var who = window.HDPlayerIdentity.fullName(p);
    function teamLabel(t) { var x = save.teams.filter(function (q) { return q.id === t; })[0]; return x ? x.fullName : 'the team'; }
    function structural(act) {
      if (act === 'contract') {
        var rows = Array.prototype.map.call(d0ct.tbody.querySelectorAll('tr'), function (tr, i) {
          return { seasonYear: Number(tr.getAttribute('data-ct-row')), salary: dollarsOf(tr.querySelector('[data-cm="ct.salary.' + i + '"]')), guarantee: val('ct.guarantee.' + i), option: val('ct.option.' + i) || null };
        });
        guarded(function (c, o) { return C().editContract(c, pid, { years: rows }, o); },
          { title: 'Apply this contract?', confirmLabel: 'Apply contract', message: who + '’s contract becomes ' + rows.length + (rows.length === 1 ? ' season' : ' seasons') + ' from this one on. It’s recorded as a renegotiation; pay already earned stays.' },
          function (e) { return prefixErrors(e, 'ct.', ['salary', 'guarantee', 'option', 'years']); });
      } else if (act === 'move') {
        var t = val('ct.teamId');
        guarded(withOver('ct', function (c, o) { return C().movePlayer(c, pid, t, o); }),
          { title: 'Move this player?', confirmLabel: 'Move player', message: who + fill(' and {his} contract go to the ') + teamLabel(t) + ' now.' },
          function (e) { return prefixErrors(e, 'ct.', ['teamId']); });
      } else if (act === 'release') {
        guarded(function (c, o) { return C().releasePlayer(c, pid, o); },
          { title: 'Release this player?', danger: true, confirmLabel: 'Release', message: who + ' is waived like any release: guaranteed money stays on the books as dead money, and other teams can claim ' + fill('{him}') + ' on waivers.' });
      } else if (act === 'sign') {
        var st = val('ct.teamId'), sal = dollarsOf(d.querySelector('[data-cm="ct.salary"]')), yrs = Number(val('ct.years'));
        guarded(withOver('ct', function (c, o) { return C().signPlayer(c, pid, st, sal, yrs, o); }),
          { title: 'Sign this player?', confirmLabel: 'Sign player', message: who + ' signs with the ' + teamLabel(st) + ' for ' + yrs + (yrs === 1 ? ' season' : ' seasons') + '.' },
          function (e) { return prefixErrors(e, 'ct.', ['teamId', 'salary', 'years']); });
      } else if (act === 'retire') {
        guarded(function (c, o) { return C().retirePlayer(c, pid, o); },
          { title: 'Retire this player?', danger: true, confirmLabel: 'Retire now', message: who + fill(' retires today: {his} contract ends and {he} join{s} the retired players (and may go into coaching). You can bring {him} back later.') });
      } else if (act === 'unretire') {
        guarded(function (c, o) { return C().unretirePlayer(c, pid, o); },
          { title: 'Bring this player back?', confirmLabel: 'Bring back', message: who + ' comes out of retirement as a free agent.' });
      } else if (act === 'suspend') {
        var g = Number(val('ev.games')), why = val('ev.reason');
        guarded(function (c, o) { return C().suspendPlayer(c, pid, g, why, o); },
          { title: 'Suspend this player?', danger: true, confirmLabel: 'Suspend', message: 'The league suspends ' + who + ' ' + g + (g === 1 ? ' game' : ' games') + ' (' + window.HDSuspensions.REASONS[why].label.toLowerCase() + '). It’s reported in the News Feed.' },
          function (e) { return prefixErrors(e, 'ev.', ['games', 'reason']); });
      } else if (act === 'lift') {
        guarded(function (c, o) { return C().liftSuspension(c, pid, o); }, { title: 'Lift the suspension?', confirmLabel: 'Lift suspension', message: who + fill(' is available again from {his} next game.') });
      } else if (act === 'request') {
        guarded(function (c, o) { return C().requestTrade(c, pid, o); }, { title: 'Make a trade request?', confirmLabel: 'Request a trade', message: who + ' publicly requests a trade from the ' + teamLabel(p.teamId) + '.' });
      } else if (act === 'withdraw') {
        guarded(function (c, o) { return C().withdrawTradeRequest(c, pid, o); }, null);
      } else if (act === 'farewell') {
        guarded(function (c, o) { return C().announceRetirement(c, pid, o); }, { title: 'Announce the final season?', confirmLabel: 'Announce', message: who + fill(' announces this season will be {his} last; {he} retire{s} when it ends.') });
      } else if (/^mat-/.test(act)) {
        var ma = act.slice(4), mt = { announce: ['Announce a pregnancy?', fill(' announce{s} {he} {is} expecting.')], leave: ['Begin maternity leave?', ' goes on maternity leave today and is unavailable for games.'], return: ['Clear to return?', ' is cleared to return and begins Returning to Competition.'] }[ma];
        guarded(function (c, o) { return C().maternityEvent(c, pid, ma, o); }, { title: mt[0], confirmLabel: 'Confirm', message: who + mt[1] });
      } else if (act === 'death') {
        confirmDialog({ title: 'Record this player’s death?', danger: true, confirmLabel: 'Continue', message: who + fill(' becomes Deceased: {he} leave{s} the league for good, {his} contract ends and the league announces {his} passing and holds memorials.') })
          .then(function (yes) {
            if (!yes) return;
            guarded(function (c, o) { return C().playerDeath(c, pid, o); },
              { title: 'Are you sure?', danger: true, confirmLabel: 'Record death', message: 'This is permanent once the league moves on (undo only works until the next game, transaction or day).' });
          });
      } else if (act === 'family') {
        var other = byName[val('fam.person').trim().toLowerCase()], type = val('fam.type'), kind = val('fam.kind');
        if (!other) { showErrors({ 'fam.person': 'Choose someone from the list.' }); return; }
        guarded(function (c, o) { return C().addRelative(c, pid, other, type, kind, o); }, null,
          function (e) { var o = prefixErrors(e, 'fam.', ['type', 'kind']); if (e.relative) { o['fam.person'] = e.relative; delete o.relative; } return o; });
      }
    }
    function submitCreate() {
      var dest = placeVal('destination'), ch = collect();
      var jn = intOf(val('place.jerseyNumber'));
      if (dest === 'team' && jn !== undefined) ch.jerseyNumber = jn;
      var spec = { player: p, changes: ch, destination: dest, teamId: placeVal('teamId'), salary: dollarsOf(d.querySelector('[data-cm="place.salary"]')), years: Number(placeVal('years')) };
      var where = dest === 'team' ? 'signs with the ' + teamLabel(spec.teamId) : dest === 'draft' ? 'joins the ' + (Y + 1) + ' draft class' : 'enters free agency';
      guarded(withOver('place', function (c, o) { return C().createPlayer(c, spec, o); }),
        { title: 'Create this player?', confirmLabel: 'Create player', message: window.HDPlayerIdentity.fullName(C().previewNew(save, p, ch, dest).next) + ' ' + where + '.' },
        function (e) { var o = prefixErrors(e, 'place.', ['destination', 'teamId', 'salary', 'years', 'jerseyNumber']); return o; });
    }
    if (create) {
      d.addEventListener('change', function (e) {
        if (e.target.getAttribute('data-cm') !== 'place.destination') return;
        if ((e.target.value === 'draft') !== (pool === 'prospects')) reopen(create.nonce);   // a draft-age player is generated differently
        else syncPlace();
      });
      syncPlace();
    }
    d.showModal();
    var first = d.querySelector('[data-cm="firstName"]');
    if (first) first.focus();
  }

  /* --- forced game outcomes (Schedule and Playoffs) ---------------------------------------------- */

  function abbr(save, id) { var t = save.teams.filter(function (x) { return x.id === id; })[0]; return t ? t.abbreviation : '—'; }
  function full(save, id) { var t = save.teams.filter(function (x) { return x.id === id; })[0]; return t ? t.fullName : '—'; }
  /** The small gold marker beside a manipulated game (shown whether or not the mode is on). */
  function outcomeTag(save, g) {
    var f = C() && g ? C().forcedFor(save, g.id) : null;
    if (!f) return null;
    var t = g.status === 'final' ? (f.result === 'natural' ? 'Commissioner forced outcome: ' + full(save, f.winnerId) + ' win (no such result in ' + f.tries + ' simulations; played naturally)' : 'Commissioner forced outcome: ' + full(save, f.winnerId) + ' win')
      : 'Commissioner forced outcome: ' + full(save, f.winnerId) + ' win';
    return el('span', { class: 'cm-out-tag', title: t, 'aria-label': t, role: 'img', text: 'CM' });
  }
  function modeOptions(save, g) {
    var mine = g.awayId === save.userTeamId || g.homeId === save.userTeamId, M = C().FORCE_MODES;
    return [['home', M.home + ' (' + abbr(save, g.homeId) + ')'], ['away', M.away + ' (' + abbr(save, g.awayId) + ')']]
      .concat(mine ? [['user-win', M['user-win']], ['user-loss', M['user-loss']]] : []).concat(C().forcedFor(save, g.id) ? [['clear', M.clear]] : []);
  }
  /** Game dialog block: the current forced outcome and the options (mode on, upcoming games). apply(mode). */
  function outcomeControl(save, g, apply) {
    if (!C() || !C().enabled(save) || !C().canForce(save, g).ok) return null;
    var f = C().forcedFor(save, g.id), sel = el('select', { class: 'hd-select', 'aria-label': 'Forced outcome' }, modeOptions(save, g).map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
    var msg = el('p', { class: 'cm-hint', role: 'status' });
    var box = el('div', { class: 'sc-gd-block cm-outcome' }, [
      el('h3', { class: 'sc-gd-sub cm-eyebrow', text: 'Commissioner · Outcome' }),
      el('p', { class: 'cm-hint', text: f ? 'Forced: ' + full(save, f.winnerId) + ' win. The game is still simulated in full; only a natural game ending that way is kept.' : 'Natural result. A forced outcome is still a full simulation: the engine plays the game until a natural version ends with that winner.' }),
      el('div', { class: 'cm-row' }, [el('div', { class: 'hd-select-wrap' }, [sel]), el('button', { class: 'hd-btn cm-btn-gold', type: 'button', text: 'Apply' })]),
      msg
    ]);
    box.querySelector('button').addEventListener('click', function () { apply(sel.value, msg); });
    return box;
  }
  /** Runs forceOutcome on a copy and persists it. -> Promise<result> */
  function applyOutcome(save, ids, mode, persist) {
    var copy = window.HDDynasty.editableCopy(save), r = C().forceOutcome(copy, ids, mode);
    if (!r.ok) return Promise.resolve(r);
    return Promise.resolve(persist(copy)).then(function () { return r; });
  }
  /** Schedule selection bar (mode on, this season). sel: { on, ids{} }; redraw(); persist(copy). */
  function selectBar(save, sel, redraw, persist) {
    if (!C() || !C().enabled(save)) return null;
    var n = Object.keys(sel.ids).length, M = C().FORCE_MODES;
    if (!sel.on) return el('div', { class: 'cm-selbar' }, [el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-sel': 'start', text: 'Force outcomes…' })]);
    var mode = el('select', { class: 'hd-select', 'aria-label': 'Outcome for the selected games' }, Object.keys(M).map(function (k) { return el('option', { value: k, text: M[k] }); }));
    var msg = el('span', { class: 'cm-hint', role: 'status', text: n ? '' : 'Click upcoming games to select them.' });
    var bar = el('div', { class: 'cm-selbar is-on', role: 'group', 'aria-label': 'Commissioner: forced outcomes' }, [
      el('strong', { class: 'cm-eyebrow', text: n + (n === 1 ? ' game selected' : ' games selected') }),
      el('div', { class: 'hd-select-wrap' }, [mode]),
      el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-sel': 'apply', disabled: !n, text: 'Apply' }),
      el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-cm-sel': 'cancel', text: 'Done' }),
      msg
    ]);
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cm-sel]');
      if (!b) return;
      var a = b.getAttribute('data-cm-sel');
      if (a === 'cancel') { sel.on = false; sel.ids = {}; redraw(); return; }
      if (a === 'apply') {
        applyOutcome(save, Object.keys(sel.ids), mode.value, persist).then(function (r) {
          if (!r.ok) { msg.textContent = r.errors._; return; }
          sel.ids = {}; sel.note = r.applied.length + (r.applied.length === 1 ? ' game' : ' games') + ' updated' + (r.skipped.length ? '; ' + r.skipped.length + ' skipped (' + r.skipped[0].reason.replace(/\.$/, '') + ')' : '') + '.';
          redraw();
        }).catch(function () { msg.textContent = 'Not saved.'; });
      }
    });
    if (sel.note) { msg.textContent = sel.note; sel.note = null; }
    return bar;
  }
  /** Marks selectable / selected game cards inside root while selecting. */
  function markCards(save, root, sel) {
    if (!sel.on) return;
    var S = window.HDSchedule;
    root.querySelectorAll('[data-game-id]').forEach(function (b) {
      var ok = C().canForce(save, S.get(save, b.getAttribute('data-game-id'))).ok;
      b.classList.toggle('is-cm-pickable', ok);
      b.classList.toggle('is-cm-selected', !!sel.ids[b.getAttribute('data-game-id')]);
      if (ok) b.setAttribute('aria-pressed', String(!!sel.ids[b.getAttribute('data-game-id')]));
    });
  }
  /** Series dialog block: force every remaining game of a series. apply(winnerId | 'clear', msg). */
  function seriesControl(save, games, topId, bottomId, apply) {
    if (!C() || !C().enabled(save)) return null;
    var open = games.filter(function (g) { return C().canForce(save, g).ok; });
    if (!open.length) return null;
    var any = open.some(function (g) { return C().forcedFor(save, g.id); });
    var sel = el('select', { class: 'hd-select', 'aria-label': 'Forced outcome for the remaining games' }, [[topId, full(save, topId) + ' win them'], [bottomId, full(save, bottomId) + ' win them']]
      .concat(any ? [['clear', 'Clear forced outcomes']] : []).map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
    var msg = el('p', { class: 'cm-hint', role: 'status' });
    var box = el('div', { class: 'cm-outcome' }, [
      el('h3', { class: 'sc-gd-sub cm-eyebrow', text: 'Commissioner · Remaining games (' + open.length + ')' }),
      el('div', { class: 'cm-row' }, [el('div', { class: 'hd-select-wrap' }, [sel]), el('button', { class: 'hd-btn cm-btn-gold', type: 'button', text: 'Apply' })]),
      msg
    ]);
    box.querySelector('button').addEventListener('click', function () { apply(open.map(function (g) { return g.id; }), sel.value, msg); });
    return box;
  }

  /* --- draft lottery and draft (Draft tab) ---------------------------------------------------------- */

  /** The small gold CM marker with a title. */
  function tag(title) { return el('span', { class: 'cm-out-tag', title: title, 'aria-label': title, role: 'img', text: 'CM' }); }
  /**
   * Runs a commissioner action: tried on a scratch copy first (errors come back untouched), confirmed,
   * then (structural) an undo point is saved and the action runs on a fresh copy that persist(copy) saves.
   * -> Promise<result> (result.cancelled when declined; result.final when no undo point could be saved)
   */
  function runAction(save, run, persist, o) {
    o = o || {};
    var test = run(window.HDDynasty.editableCopy(save), {});
    if (!test.ok) return Promise.resolve(test);
    return Promise.resolve(o.confirm ? confirmDialog(o.confirm) : true).then(function (yes) {
      if (!yes) return { ok: false, cancelled: true, errors: {} };
      var snap = o.structural && window.HDSaves && window.HDSaves.snapshot ? window.HDSaves.snapshot(save, 'Before: ' + (o.label || 'Commissioner action'), { undo: true }).catch(function () { return null; }) : Promise.resolve(null);
      return snap.then(function (meta) {
        var copy = window.HDDynasty.editableCopy(save), res = run(copy, meta ? { restoreKey: meta.key } : {});
        if (!res.ok) return res;
        res.final = !!o.structural && !meta;
        return Promise.resolve(persist(copy)).then(function () { return res; });
      });
    });
  }
  function errText(r) { return (r && r.errors && (r.errors._ || r.errors.teamId || r.errors.mode)) || ''; }
  function doneText(r) { return r.entry ? r.entry.text.replace(/^Commissioner /, 'Done: ') + (r.final ? ' (No undo point could be saved on this device: this is final.)' : '') : ''; }
  // a dialog shell: eyebrow, title, body, actions; returns { d, msg, close }
  function shell(title, body, actions) {
    var id = 'cm-dlg-' + (++uid), msg = el('p', { class: 'cm-form-error', role: 'alert' });
    var d = el('dialog', { class: 'hd-dialog cm-dialog cm-draft-dialog', 'aria-labelledby': id }, [
      el('p', { class: 'hd-eyebrow cm-eyebrow', text: 'Commissioner' }),
      el('h2', { class: 'hd-dialog-title', id: id, text: title })
    ].concat(body, [msg, el('div', { class: 'hd-dialog-actions' }, [el('button', { class: 'hd-btn', type: 'button', 'data-cm-close': '', text: 'Close' })].concat(actions))]));
    document.body.appendChild(d);
    d.addEventListener('click', function (e) { if (e.target.closest('[data-cm-close]') || e.target === d) d.close(); });
    d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); });
    d.showModal();
    return { d: d, msg: msg };
  }

  /** Rig Draft Lottery: a team or "drawn" for every lottery position. say(text) reports in the tab. */
  function rigDialog(save, persist, say) {
    var info = C().lotteryInfo(save);
    if (!info.ok) { say(info.reason); return; }
    var pct = function (v) { return (Math.round(v * 1000) / 10).toFixed(1) + '%'; };
    var opts = function (k) {
      return [el('option', { value: '', text: k <= info.draws ? 'Drawn with the normal odds' : 'Pre-lottery order' })].concat(info.teams.map(function (t, i) {
        return el('option', { value: t, selected: info.locks[k] === t, text: '(' + (i + 1) + ') ' + full(save, t) + ' · ' + pct(info.odds[i][0]) + ' at No. 1' });
      }));
    };
    var rows = info.teams.map(function (t, i) {
      var k = i + 1, sid = 'cm-rig-' + uid + '-' + k;
      return el('div', { class: 'cm-rig-row' }, [
        el('label', { class: 'cm-rig-pos', for: sid, text: 'No. ' + k + (k <= info.draws ? ' · drawn' : '') }),
        el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: sid, 'data-cm-rig': String(k) }, opts(k))])
      ]);
    });
    var rigged = Object.keys(info.locks).length > 0;
    var apply = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', text: 'Apply' });
    var reset = rigged ? el('button', { class: 'hd-btn', type: 'button', text: 'Reset to natural odds' }) : null;
    var sh = shell('Rig the ' + info.year + ' draft lottery', [
      el('p', { class: 'hd-dialog-text', text: 'Pick a team for any position and leave the rest alone: the lottery keeps those positions and draws the other ' + (info.draws > 1 ? 'top ' + info.draws + ' spots' : 'top spot') + ' with the normal odds when it’s held; after that the pre-lottery order follows. One team for No. 1 only, or every position for the whole order. Pick owners, protections and swaps then resolve as usual.' }),
      el('div', { class: 'cm-rig-grid' }, rows)
    ], [reset, apply].filter(Boolean));
    function go(run) {
      runAction(save, run, persist).then(function (r) {
        if (r.cancelled) return;
        if (!r.ok) { sh.msg.textContent = errText(r); return; }
        sh.d.close(); say(doneText(r));
      }).catch(function () { sh.msg.textContent = 'The change couldn’t be saved.'; });
    }
    apply.addEventListener('click', function () {
      var locks = {};
      sh.d.querySelectorAll('[data-cm-rig]').forEach(function (n) { if (n.value) locks[n.getAttribute('data-cm-rig')] = n.value; });
      go(function (c) { return C().rigLottery(c, locks); });
    });
    if (reset) reset.addEventListener('click', function () { go(function (c) { return C().resetLottery(c); }); });
  }

  /** The commissioner's row of draft actions (Create Prospect, Regenerate Class, Rig Draft Lottery). */
  function draftBar(save, persist, say) {
    if (!C() || !C().enabled(save)) return null;
    var Dr = window.HDDraft, y = Dr.yearRec(save), D = Dr.currentYear(save);
    var open = y && (y.status === 'scheduled' || (y.status === 'skipped' && y.noDraft && !y.released));
    var btns = [];
    if (open) {
      var cb = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'aria-haspopup': 'dialog', text: 'Create Prospect' });
      cb.addEventListener('click', function () { openEditor(save, null, persist, cb, { nonce: Date.now() % 100000, destination: 'draft', returnFocus: cb }); });
      btns.push(cb);
      var rb = el('button', { class: 'hd-btn cm-btn-danger', type: 'button', text: 'Regenerate Class' });
      rb.addEventListener('click', function () {
        runAction(save, function (c, o) { return C().regenerateClass(c, o); }, persist, { structural: true, label: 'Regenerate the ' + D + ' class',
          confirm: { title: 'Regenerate the ' + D + ' draft class?', danger: true, confirmLabel: 'Regenerate', message: 'All ' + y.ids.length + ' prospects (created ones too) are replaced by a new class from the same generator. The lottery and the draft order stay; watch-list entries and forced picks for the old prospects go.' } })
          .then(function (r) { if (!r.cancelled) say(r.ok ? doneText(r) : errText(r)); });
      });
      btns.push(rb);
    }
    if (C().lotteryInfo(save).ok) {
      var lb = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'aria-haspopup': 'dialog', 'data-cm-rig-open': '', text: 'Rig Draft Lottery' });
      lb.addEventListener('click', function () { rigDialog(save, persist, say); });
      btns.push(lb);
    }
    if (!btns.length) return null;
    return el('div', { class: 'cm-draft-bar', role: 'group', 'aria-label': 'Commissioner draft controls' }, [el('span', { class: 'cm-eyebrow cm-draft-bar-label', text: 'Commissioner' })].concat(btns));
  }

  /* --- Awards tab (PR10) -------------------------------------------------------------------------- */
  function anyone(save, id) { return [].concat(save.players || [], save.freeAgents || [], save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0] || null; }
  function pname(save, id) { var p = anyone(save, id), I = window.HDPlayerIdentity; return p ? (I && I.fullName ? I.fullName(p) : p.firstName + ' ' + p.lastName) : '—'; }
  function sortedTeams(save) { return save.teams.slice().sort(function (a, b) { return a.fullName < b.fullName ? -1 : 1; }); }
  function field(id, label, control) { return el('div', { class: 'cm-field' }, [el('label', { class: 'hd-label', for: id, text: label }), control.tagName === 'SELECT' ? el('div', { class: 'hd-select-wrap' }, [control]) : control]); }
  function opt(v, t, sel) { return el('option', { value: v, selected: sel ? 'selected' : null, text: t }); }
  // the season's decided awards: [{ key, label, winner name }]
  function decidedAwards(save, Y) {
    var A = window.HDAwards, sr = save.awards && save.awards.seasons && save.awards.seasons[Y], out = [];
    if (sr && sr.finalized) A.ALL.forEach(function (k) { var w = sr.winners[k]; if (w) out.push({ key: k, label: w.label, name: w.name || (full(save, w.teamId) + ' front office') }); });
    if (sr && sr.finalsMvp) out.push({ key: 'FMVP', label: 'Finals MVP', name: sr.finalsMvp.name });
    var g = save.allStar && save.allStar.seasons && save.allStar.seasons[Y] && save.allStar.seasons[Y].results && save.allStar.seasons[Y].results.game;
    if (g && (g.mvp || (save.league.rules && save.league.rules.allStarMvp === 'on'))) out.push({ key: 'ASMVP', label: 'All-Star Game MVP', name: g.mvp ? pname(save, g.mvp.playerId) : '—' });
    return out;
  }
  function awardCandidates(save, Y, key) {
    if (key === 'ASMVP') return window.HDAllStar.mvpCandidates(save, Y).map(function (c) { return { id: c.playerId, text: c.name + ' (' + c.team + ') · ' + c.pts + ' PTS, ' + c.reb + ' REB, ' + c.ast + ' AST' }; });
    return window.HDAwards.candidates(save, Y, key).map(function (c) {
      var t = (save.teams || []).filter(function (x) { return x.id === c.teamId; })[0];
      return { id: c.id, text: (c.name || (t ? t.fullName + ' front office' : '—')) + (c.kind !== 'executive' && t ? ' (' + t.abbreviation + ')' : '') + (c.rank ? ' · ranked ' + c.rank : ' · not ranked') };
    });
  }
  /** Commissioner bar of the Awards tab: overrides for season Y, the Hall of Fame and retired numbers. */
  function awardsBar(save, Y, persist, say) {
    if (!C() || !C().enabled(save)) return null;
    var btns = [], has = decidedAwards(save, Y).length, sr = save.awards && save.awards.seasons && save.awards.seasons[Y];
    function b(text, data, fn) { var x = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'aria-haspopup': 'dialog', text: text }); x.setAttribute(data, ''); x.addEventListener('click', fn); btns.push(x); }
    if (has) b('Override Award', 'data-cm-aw-override', function () { awardDialog(save, Y, persist, say); });
    if (sr && sr.selections && Object.keys(sr.selections).some(function (k) { return sr.selections[k].length; })) b('Edit Award Teams', 'data-cm-aw-teams', function () { teamsDialog(save, Y, persist, say); });
    b('Hall of Fame', 'data-cm-aw-hof', function () { hofDialog(save, persist, say); });
    b('Retire Jersey', 'data-cm-aw-jersey', function () { jerseyDialog(save, persist, say); });
    return el('div', { class: 'cm-draft-bar', role: 'group', 'aria-label': 'Commissioner award controls' }, [el('span', { class: 'cm-eyebrow cm-draft-bar-label', text: 'Commissioner' })].concat(btns));
  }
  function dialogGo(sh, save, persist, say) {
    return function (run, o) {
      runAction(save, run, persist, o).then(function (r) {
        if (r.cancelled) return;
        if (!r.ok) { sh.msg.textContent = errText(r) || (r.errors && r.errors.number) || 'That change isn’t possible.'; return; }
        sh.d.close(); say(doneText(r));
      }).catch(function () { sh.msg.textContent = 'The change couldn’t be saved.'; });
    };
  }
  function awardDialog(save, Y, persist, say) {
    var list = decidedAwards(save, Y), sid = 'cm-aw-' + (++uid), label = Sn().label(Y);
    var aSel = el('select', { class: 'hd-select', id: sid + '-a' }, list.map(function (a) { return opt(a.key, a.label, false); }));
    var wSel = el('select', { class: 'hd-select', id: sid + '-w' });
    var now = el('p', { class: 'cm-hint', role: 'status' });
    function fill() {
      var a = list.filter(function (x) { return x.key === aSel.value; })[0];
      now.textContent = 'Current winner: ' + a.name + '.';
      wSel.textContent = '';
      awardCandidates(save, Y, a.key).forEach(function (c) { wSel.appendChild(opt(c.id, c.text, false)); });
    }
    aSel.addEventListener('change', fill);
    var apply = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-aw-apply': '', text: 'Name Winner' });
    var sh = shell('Override Award · ' + label, [
      el('p', { class: 'cm-hint', text: 'The new winner replaces the old one on both players’ records, in team and league history, and in the announcement.' }),
      el('div', { class: 'cm-row cm-row-wrap' }, [field(sid + '-a', 'Award', aSel), field(sid + '-w', 'New winner', wSel)]), now
    ], [apply]);
    fill();
    var go = dialogGo(sh, save, persist, say);
    apply.addEventListener('click', function () {
      var k = aSel.value, id = wSel.value, a = list.filter(function (x) { return x.key === k; })[0];
      if (!id) { sh.msg.textContent = 'Choose a winner.'; return; }
      go(function (c, o) { return C().overrideAward(c, Y, k, id, o); }, { structural: true, label: 'Override the ' + label + ' ' + a.label,
        confirm: { title: 'Name a new ' + a.label + '?', confirmLabel: 'Name Winner', message: wSel.options[wSel.selectedIndex].text.split(' · ')[0] + ' replaces ' + a.name + ' as the ' + label + ' ' + a.label + '.' } });
    });
  }
  function teamsDialog(save, Y, persist, say) {
    var A = window.HDAwards, sr = save.awards.seasons[Y], sid = 'cm-awt-' + (++uid), label = Sn().label(Y), ORD = ['First', 'Second', 'Third'], teams = [];
    Object.keys(A.SELECTIONS).forEach(function (k) { (sr.selections[k] || []).forEach(function (t, i) { teams.push({ key: k, team: i + 1, label: A.SELECTIONS[k].label + ' ' + ORD[i] + ' Team', players: t.players }); }); });
    var tSel = el('select', { class: 'hd-select', id: sid + '-t' }, teams.map(function (t, i) { return opt(String(i), t.label, false); }));
    var slots = [0, 1, 2, 3, 4].map(function (i) { return el('select', { class: 'hd-select', id: sid + '-p' + i }); });
    var cache = {};
    function fill() {
      var t = teams[Number(tSel.value)], from = A.SELECTIONS[t.key].from;
      var cands = cache[from] || (cache[from] = A.candidates(save, Y, from));
      slots.forEach(function (sel, i) {
        sel.textContent = '';
        var cur = t.players[i] ? t.players[i].id : '';
        if (!cur || t.players.length < 5) sel.appendChild(opt('', '— none —', !cur));
        cands.forEach(function (c) { var tm = (save.teams || []).filter(function (x) { return x.id === c.teamId; })[0]; sel.appendChild(opt(c.id, c.name + (tm ? ' (' + tm.abbreviation + ')' : '') + (c.rank ? ' · ranked ' + c.rank : ''), c.id === cur)); });
      });
    }
    tSel.addEventListener('change', fill);
    var apply = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-awt-apply': '', text: 'Save Team' });
    var sh = shell('Edit Award Teams · ' + label, [
      el('p', { class: 'cm-hint', text: 'Five different players, none on another team of the same selection. Records and the announcement change with it.' }),
      field(sid + '-t', 'Team', tSel),
      el('div', { class: 'cm-awt-slots' }, slots.map(function (sel, i) { return field(sel.id, 'Player ' + (i + 1), sel); }))
    ], [apply]);
    fill();
    var go = dialogGo(sh, save, persist, say);
    apply.addEventListener('click', function () {
      var t = teams[Number(tSel.value)], ids = slots.map(function (x) { return x.value; }).filter(Boolean);
      go(function (c, o) { return C().setAwardTeam(c, Y, t.key, t.team, ids, o); }, { structural: true, label: 'Edit the ' + label + ' ' + t.label,
        confirm: { title: 'Save the ' + t.label + '?', confirmLabel: 'Save Team', message: 'The ' + label + ' ' + t.label + ' becomes: ' + ids.map(function (x) { return pname(save, x); }).join(', ') + '.' } });
    });
  }
  function hofDialog(save, persist, say) {
    var H = window.HDHallOfFame, sid = 'cm-hof-' + (++uid), mem = (save.hallOfFame && save.hallOfFame.members) || {};
    var retired = (save.retiredPlayers || []).filter(function (p) { return !mem[p.id]; }).sort(function (a, b) { return pname(save, a.id) < pname(save, b.id) ? -1 : 1; });
    var members = Object.keys(mem).sort(function (a, b) { return pname(save, a) < pname(save, b) ? -1 : 1; });
    var body = [el('p', { class: 'cm-hint', text: 'Override induction decisions. An inductee joins the Class of ' + H.commissionerClass(save) + '; a removed member stays off future ballots.' })], acts = [];
    var go;
    var inSel = el('select', { class: 'hd-select', id: sid + '-in' }, retired.map(function (p) { return opt(p.id, pname(save, p.id) + (p.retirement && p.retirement.seasonYear ? ' · retired ' + Sn().label(p.retirement.seasonYear) : ''), false); }));
    var inBtn = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-hof-induct': '', text: 'Induct', disabled: retired.length ? null : 'disabled' });
    body.push(el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: 'Induct a retired player' }),
      retired.length ? el('div', { class: 'cm-row' }, [el('label', { class: 'hd-visually-hidden', for: sid + '-in', text: 'Retired player' }), el('div', { class: 'hd-select-wrap' }, [inSel]), inBtn]) : el('p', { class: 'cm-hint', text: 'No retired players outside the Hall of Fame.' })]));
    var outSel = el('select', { class: 'hd-select', id: sid + '-out' }, members.map(function (id) { return opt(id, pname(save, id) + ' · Class of ' + mem[id].classYear, false); }));
    var outBtn = el('button', { class: 'hd-btn cm-btn-danger', type: 'button', 'data-cm-hof-remove': '', text: 'Remove' });
    body.push(el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: 'Remove a member' }),
      members.length ? el('div', { class: 'cm-row' }, [el('label', { class: 'hd-visually-hidden', for: sid + '-out', text: 'Member' }), el('div', { class: 'hd-select-wrap' }, [outSel]), outBtn]) : el('p', { class: 'cm-hint', text: 'The Hall of Fame has no members yet.' })]));
    var sh = shell('Hall of Fame', body, acts);
    go = dialogGo(sh, save, persist, say);
    inBtn.addEventListener('click', function () {
      var id = inSel.value;
      go(function (c, o) { return C().inductHallOfFame(c, id, o); }, { structural: true, label: 'Induct ' + pname(save, id), confirm: { title: 'Induct ' + pname(save, id) + '?', confirmLabel: 'Induct', message: pname(save, id) + ' joins the Hall of Fame Class of ' + H.commissionerClass(save) + ', with the usual announcement.' } });
    });
    outBtn.addEventListener('click', function () {
      var id = outSel.value;
      go(function (c, o) { return C().removeHallOfFame(c, id, o); }, { structural: true, label: 'Remove ' + pname(save, id) + ' from the Hall of Fame', confirm: { title: 'Remove ' + pname(save, id) + '?', danger: true, confirmLabel: 'Remove', message: pname(save, id) + ' leaves the Hall of Fame; the induction stories are withdrawn and later ceremonies won’t consider the player again.' } });
    });
  }
  function jerseyDialog(save, persist, say) {
    var sid = 'cm-jr-' + (++uid), by = {}, cs = (save.careerStats && save.careerStats.players) || {};
    Object.keys(cs).forEach(function (pid) { cs[pid].forEach(function (s) { if (s.competition !== 'preseason' && s.g > 0) (by[s.teamId] = by[s.teamId] || {})[pid] = true; }); });
    (save.players || []).forEach(function (p) { if (p.teamId) (by[p.teamId] = by[p.teamId] || {})[p.id] = true; });
    var tSel = el('select', { class: 'hd-select', id: sid + '-t' }, sortedTeams(save).map(function (t) { return opt(t.id, t.fullName, t.id === save.userTeamId); }));
    var pSel = el('select', { class: 'hd-select', id: sid + '-p' });
    var num = el('input', { class: 'hd-input', id: sid + '-n', type: 'number', min: '0', max: '99', step: '1', inputmode: 'numeric', placeholder: 'Most worn' });
    var taken = el('p', { class: 'cm-hint', role: 'status' });
    function fill() {
      pSel.textContent = '';
      var ids = Object.keys(by[tSel.value] || {}).filter(function (id) { return anyone(save, id); }).sort(function (a, b) { return pname(save, a) < pname(save, b) ? -1 : 1; });
      ids.forEach(function (id) { var p = anyone(save, id); pSel.appendChild(opt(id, pname(save, id) + (p.retired || (save.retiredPlayers || []).indexOf(p) !== -1 ? ' · retired' : ' · No. ' + p.jerseyNumber), false)); });
      var ret = window.HDJerseys.retiredFor(save, tSel.value);
      taken.textContent = ret.length ? 'Already retired: ' + ret.map(function (r) { return 'No. ' + r.number + ' (' + r.name + ')'; }).join(', ') + '.' : 'No numbers retired yet.';
    }
    tSel.addEventListener('change', fill);
    var apply = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-jr-apply': '', text: 'Retire Number' });
    var sh = shell('Retire Jersey', [
      el('p', { class: 'cm-hint', text: 'The franchise retires the number now, with the usual announcement. Leave the number empty for the one the player wore most there. A player wearing it keeps it.' }),
      el('div', { class: 'cm-row cm-row-wrap' }, [field(sid + '-t', 'Franchise', tSel), field(sid + '-p', 'Player', pSel), field(sid + '-n', 'Number', num)]), taken
    ], [apply]);
    fill();
    var go = dialogGo(sh, save, persist, say);
    apply.addEventListener('click', function () {
      var t = tSel.value, id = pSel.value, n = num.value === '' ? null : num.value;
      if (!id) { sh.msg.textContent = 'Choose a player.'; return; }
      go(function (c, o) { return C().retireJersey(c, t, id, n, o); }, { structural: true, label: 'Retire ' + pname(save, id) + '’s number',
        confirm: { title: 'Retire ' + pname(save, id) + '’s number?', confirmLabel: 'Retire Number', message: 'The ' + full(save, t) + ' retire ' + pname(save, id) + '’s ' + (n == null ? 'number' : 'No. ' + n) + '. It won’t be issued again.' } });
    });
  }

  /* --- All-Star weekend (League › All-Star, the current season) --------------------------- */
  function rostered(save) { return (save.players || []).filter(function (p) { return p.teamId; }).sort(function (a, b) { return (b.overall || 0) - (a.overall || 0) || (a.id < b.id ? -1 : 1); }); }
  function plabel(save, p) { return pname(save, p.id) + ' (' + abbr(save, p.teamId) + ') · ' + p.position + ' · ' + p.overall + ' OVR'; }
  /** Commissioner bar of the All-Star screen (season Y: the current one, once the rosters are announced). */
  function allStarBar(save, Y, persist, say) {
    if (!C() || !C().enabled(save) || !window.HDAllStar) return null;
    var st = window.HDAllStar.commissionerState(save, Y);
    if (!st.rosters && !st.games.length && !st.contests.length) return null;
    var btns = [];
    function b(text, data, fn) { var x = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'aria-haspopup': 'dialog', text: text }); x.setAttribute(data, ''); x.addEventListener('click', fn); btns.push(x); }
    if (st.rosters) b('Edit All-Stars', 'data-cm-as-rosters', function () { asRosterDialog(save, Y, persist, say); });
    if (st.contests.some(function (c) { return !c.done; })) b('Contest Fields', 'data-cm-as-fields', function () { asFieldDialog(save, Y, persist, say); });
    if (st.games.some(function (g) { return !g.done && !g.live; }) || st.contests.some(function (c) { return !c.cancelled && c.field.length >= 2; })) b('Results', 'data-cm-as-results', function () { asResultDialog(save, Y, persist, say); });
    if (!btns.length) return null;
    var kids = [el('span', { class: 'cm-eyebrow cm-draft-bar-label', text: 'Commissioner' })].concat(btns);
    if (!st.rosters && st.reason) kids.push(el('span', { class: 'cm-hint', text: st.reason }));
    return el('div', { class: 'cm-draft-bar', role: 'group', 'aria-label': 'Commissioner All-Star controls' }, kids);
  }
  function asRosterDialog(save, Y, persist, say) {
    var AS = window.HDAllStar, r = AS.rosters(save, Y), sid = 'cm-asr-' + (++uid), label = Sn().label(Y);
    var on = {}, chosen = [];
    r.teams.forEach(function (t) {
      t.starters.forEach(function (id) { on[id] = 1; chosen.push({ id: id, team: t, role: 'starter' }); });
      t.reserves.forEach(function (id) { on[id] = 1; chosen.push({ id: id, team: t, role: 'reserve' }); });
    });
    var named = {}; r.selections.forEach(function (x) { named[x.playerId] = 1; });
    var pool = rostered(save).filter(function (p) { return !named[p.id]; });
    function teamOpts() { return r.teams.map(function (t) { return opt(t.key, t.name, false); }); }
    function roleOpts() { return [opt('reserve', 'Reserve', true), opt('starter', 'Starter', false)]; }
    var who = el('select', { class: 'hd-select', id: sid + '-who' }, chosen.map(function (c) { return opt(c.id, pname(save, c.id) + ' · ' + c.team.name + ' · ' + (c.role === 'starter' ? 'starter' : 'reserve'), false); }));
    var repSel = el('select', { class: 'hd-select', id: sid + '-rep' }, pool.map(function (p) { return opt(p.id, plabel(save, p), false); }));
    var mvTeam = el('select', { class: 'hd-select', id: sid + '-mt' }, teamOpts()), mvRole = el('select', { class: 'hd-select', id: sid + '-mr' }, roleOpts());
    var addSel = el('select', { class: 'hd-select', id: sid + '-add' }, pool.map(function (p) { return opt(p.id, plabel(save, p), false); }));
    var addTeam = el('select', { class: 'hd-select', id: sid + '-at' }, teamOpts()), addRole = el('select', { class: 'hd-select', id: sid + '-ar' }, roleOpts());
    function btn(text, data, cls) { var x = el('button', { class: 'hd-btn ' + (cls || 'cm-btn-gold'), type: 'button', text: text }); x.setAttribute(data, ''); return x; }
    var bRep = btn('Replace', 'data-cm-asr-replace'), bMove = btn('Move', 'data-cm-asr-move'), bRem = btn('Remove', 'data-cm-asr-remove', 'cm-btn-danger'), bAdd = btn('Add', 'data-cm-asr-add');
    function sync() { var c = chosen.filter(function (x) { return x.id === who.value; })[0]; if (c) { mvTeam.value = c.team.key; mvRole.value = c.role === 'starter' ? 'reserve' : 'starter'; } }
    who.addEventListener('change', sync);
    var L = AS.ROSTER_LIMITS;
    var sh = shell('All-Star Rosters · ' + label, [
      el('p', { class: 'cm-hint', text: 'Until the All-Star Game. A player taken off the rosters is no longer an All-Star that season; a player named here is, on the career record and in the news. Teams keep ' + L.min + '–' + L.max + ' players and at most five starters.' }),
      field(sid + '-who', 'Selected player', who),
      el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: 'Replace with' }), el('div', { class: 'cm-row' }, [el('label', { class: 'hd-visually-hidden', for: sid + '-rep', text: 'Replacement' }), el('div', { class: 'hd-select-wrap' }, [repSel]), bRep])]),
      el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: 'Move to' }), el('div', { class: 'cm-row cm-row-wrap' }, [field(sid + '-mt', 'Team', mvTeam), field(sid + '-mr', 'Role', mvRole), bMove, bRem])]),
      el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: 'Add an All-Star' }), field(sid + '-add', 'Player', addSel), el('div', { class: 'cm-row cm-row-wrap' }, [field(sid + '-at', 'Team', addTeam), field(sid + '-ar', 'Role', addRole), bAdd])])
    ], []);
    sync();
    var go = dialogGo(sh, save, persist, say);
    bRep.addEventListener('click', function () {
      var a = who.value, b2 = repSel.value; if (!a || !b2) return;
      go(function (c, o) { return C().replaceAllStar(c, Y, a, b2, o); }, { structural: true, label: 'Replace ' + pname(save, a) + ' as an All-Star',
        confirm: { title: 'Replace ' + pname(save, a) + '?', confirmLabel: 'Replace', message: pname(save, b2) + ' takes ' + pname(save, a) + '’s place. ' + pname(save, a) + ' is no longer a ' + label + ' All-Star.' } });
    });
    bMove.addEventListener('click', function () {
      var a = who.value, tk = mvTeam.value, ro = mvRole.value; if (!a) return;
      go(function (c, o) { return C().moveAllStar(c, Y, a, tk, ro, o); }, { structural: true, label: 'Move ' + pname(save, a),
        confirm: { title: 'Move ' + pname(save, a) + '?', confirmLabel: 'Move', message: pname(save, a) + ' plays for the ' + mvTeam.options[mvTeam.selectedIndex].text + ' as a ' + ro + '.' } });
    });
    bRem.addEventListener('click', function () {
      var a = who.value; if (!a) return;
      go(function (c, o) { return C().removeAllStar(c, Y, a, o); }, { structural: true, label: 'Remove ' + pname(save, a) + ' as an All-Star',
        confirm: { title: 'Remove ' + pname(save, a) + '?', danger: true, confirmLabel: 'Remove', message: pname(save, a) + ' is taken off the rosters with no replacement and is no longer a ' + label + ' All-Star.' } });
    });
    bAdd.addEventListener('click', function () {
      var a = addSel.value, tk = addTeam.value, ro = addRole.value; if (!a) return;
      go(function (c, o) { return C().addAllStar(c, Y, a, tk, ro, o); }, { structural: true, label: 'Name ' + pname(save, a) + ' an All-Star',
        confirm: { title: 'Name ' + pname(save, a) + ' an All-Star?', confirmLabel: 'Add', message: pname(save, a) + ' joins the ' + addTeam.options[addTeam.selectedIndex].text + ' as a ' + ro + '.' } });
    });
  }
  function asFieldDialog(save, Y, persist, say) {
    var AS = window.HDAllStar, st = AS.commissionerState(save, Y), list = st.contests.filter(function (c) { return !c.done; }), sid = 'cm-asf-' + (++uid);
    var pool = rostered(save), N = AS.CONFIG.fieldMax;
    var cSel = el('select', { class: 'hd-select', id: sid + '-c' }, list.map(function (c) { return opt(c.key, c.name, false); }));
    var slots = [];
    for (var i = 0; i < N; i++) slots.push(el('select', { class: 'hd-select', id: sid + '-p' + i }));
    var grid = el('div', { class: 'cm-awt-slots' });
    function fill() {
      var c = list.filter(function (x) { return x.key === cSel.value; })[0], n = Math.min(N, Math.max(c.field.length + 2, 4));
      grid.textContent = '';
      slots.forEach(function (sel, i) {
        sel.textContent = '';
        if (i >= n) return;
        var cur = c.field[i] || '';
        sel.appendChild(opt('', '— none —', !cur));
        pool.forEach(function (p) { sel.appendChild(opt(p.id, plabel(save, p), p.id === cur)); });
        grid.appendChild(field(sel.id, 'Entrant ' + (i + 1), sel));
      });
    }
    cSel.addEventListener('change', fill);
    var apply = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-asf-apply': '', text: 'Save Field' });
    var sh = shell('Contest Fields · ' + Sn().label(Y), [
      el('p', { class: 'cm-hint', text: 'Until the competition is held: 2–' + N + ' players on a roster. Anyone dropped is announced as unable to compete.' }),
      field(sid + '-c', 'Competition', cSel), grid
    ], [apply]);
    fill();
    var go = dialogGo(sh, save, persist, say);
    apply.addEventListener('click', function () {
      var k = cSel.value, ids = slots.map(function (x) { return x.value; }).filter(Boolean), nm = AS.CONTEST_NAMES[k];
      go(function (c, o) { return C().setContestField(c, Y, k, ids, o); }, { structural: true, label: 'Set the ' + nm + ' field',
        confirm: { title: 'Save the ' + nm + ' field?', confirmLabel: 'Save Field', message: ids.map(function (x) { return pname(save, x); }).join(', ') + '.' } });
    });
  }
  function asResultDialog(save, Y, persist, say) {
    var AS = window.HDAllStar, st = AS.commissionerState(save, Y), sid = 'cm-asx-' + (++uid), body = [], go;
    body.push(el('p', { class: 'cm-hint', text: 'A forced result is played for real: seeded variations of the event until the chosen side wins, so every score and stat is genuine. A competition already held is run again with the new winner, and its announcement changes with it.' }));
    st.games.filter(function (g) { return !g.done && !g.live; }).forEach(function (g) {
      var sel = el('select', { class: 'hd-select', id: sid + '-' + g.key }, [opt('', 'Not forced', !g.forced)].concat(g.teams.map(function (t) { return opt(t.id, t.fullName, t.id === g.forced); })));
      var bt = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-asx-game': g.key, text: 'Set' });
      bt.addEventListener('click', function () {
        var v = sel.value || null, tn = v ? sel.options[sel.selectedIndex].text : null;
        go(function (c, o) { return C().forceAllStarGame(c, Y, g.key, v, o); }, { structural: true, label: (v ? 'Force ' : 'Clear ') + 'the ' + g.name + ' result',
          confirm: { title: v ? 'Force the ' + g.name + '?' : 'Clear the forced result?', confirmLabel: 'Set', message: v ? 'The ' + tn + ' win the ' + g.name + ' when it is played.' : 'The ' + g.name + ' is played naturally.' } });
      });
      body.push(el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: g.name + ' winner' }), el('div', { class: 'cm-row' }, [el('label', { class: 'hd-visually-hidden', for: sel.id, text: g.name + ' winner' }), el('div', { class: 'hd-select-wrap' }, [sel]), bt])]));
    });
    st.contests.filter(function (c) { return !c.cancelled && c.field.length >= 2; }).forEach(function (c) {
      var cur = c.done ? c.winnerId : c.forced;
      var sel = el('select', { class: 'hd-select', id: sid + '-' + c.key }, (c.done ? [] : [opt('', 'Not forced', !c.forced)]).concat(c.field.map(function (id) { return opt(id, pname(save, id) + (c.done && id === c.winnerId ? ' (winner)' : ''), id === cur); })));
      var bt = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-asx-contest': c.key, text: c.done ? 'Override' : 'Set' });
      bt.addEventListener('click', function () {
        var v = sel.value || null;
        go(function (x, o) { return C().forceContestWinner(x, Y, c.key, v, o); }, { structural: true, label: (c.done ? 'Override ' : 'Force ') + 'the ' + c.name + ' winner',
          confirm: { title: c.done ? 'Name a new ' + c.name + ' winner?' : v ? 'Force the ' + c.name + ' winner?' : 'Clear the forced winner?', confirmLabel: c.done ? 'Override' : 'Set',
            message: !v ? 'The ' + c.name + ' is decided naturally.' : c.done ? 'The contest is run again with ' + pname(save, v) + ' winning it, replacing ' + pname(save, c.winnerId) + ' in the results, the records and the announcement.' : pname(save, v) + ' wins the ' + c.name + ' when it is held.' } });
      });
      body.push(el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: c.name + (c.done ? ' winner (held)' : ' winner') }), el('div', { class: 'cm-row' }, [el('label', { class: 'hd-visually-hidden', for: sel.id, text: c.name + ' winner' }), el('div', { class: 'hd-select-wrap' }, [sel]), bt])]));
    });
    var sh = shell('All-Star Results · ' + Sn().label(Y), body, []);
    go = dialogGo(sh, save, persist, say);
  }

  /** A pick's commissioner dialog (Draft Order): owner, forced selection, protection, swap. */
  function pickDialog(save, pickId, persist, say) {
    var T = window.HDTrades, Dr = window.HDDraft, P = window.HDPickProtections, pk = T.pickById(save, pickId);
    if (!pk) return;
    var label = abbr(save, pk.originalTeamId) + '’s ' + pk.year + ' ' + window.HDDraftRules.roundShort(pk.round) + ' round pick';
    var body = [], acts = [], sid = 'cm-pk-' + (++uid);
    function go(run, o) {
      runAction(save, run, persist, o).then(function (r) {
        if (r.cancelled) return;
        if (!r.ok) { sh.msg.textContent = errText(r); return; }
        sh.d.close(); say(doneText(r));
      }).catch(function () { sh.msg.textContent = 'The change couldn’t be saved.'; });
    }
    // owner
    var own = el('select', { class: 'hd-select', id: sid + '-own' }, save.teams.slice().sort(function (a, b) { return a.fullName < b.fullName ? -1 : 1; }).map(function (t) { return el('option', { value: t.id, selected: t.id === pk.ownerId, text: t.fullName }); }));
    var ownBtn = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', text: 'Reassign' });
    body.push(el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: 'Owner' }),
      el('p', { class: 'cm-hint', text: 'Held by the ' + full(save, pk.ownerId) + '. Reassigning skips trade rules (no Stepien check); a pick back with its original team loses its protection.' }),
      el('div', { class: 'cm-row' }, [el('label', { class: 'hd-visually-hidden', for: sid + '-own', text: 'New owner' }), el('div', { class: 'hd-select-wrap' }, [own]), ownBtn])]));
    ownBtn.addEventListener('click', function () {
      var to = own.value;
      go(function (c, o) { return C().reassignPick(c, pickId, to, o); }, { structural: true, label: 'Reassign ' + label, confirm: { title: 'Reassign this pick?', confirmLabel: 'Reassign', message: label + ' goes to the ' + full(save, to) + '.' } });
    });
    // forced selection (the current draft, an AI owner)
    var y = Dr.yearRec(save), cmf = (save.commissioner && save.commissioner.draftForce) || {};
    if (y && pk.year === y.year && (y.status === 'scheduled' || y.status === 'in-progress') && pk.ownerId !== save.userTeamId) {
      var avail = Dr.available(save), cur = cmf[pickId] || '';
      var fsel = el('select', { class: 'hd-select', id: sid + '-f' }, [el('option', { value: '', text: 'The team’s own choice' })].concat(avail.map(function (r) {
        var p = r.player;
        return el('option', { value: p.id, selected: p.id === cur, text: 'No. ' + r.rank + ' · ' + window.HDPlayerIdentity.fullName(p) + ' (' + p.position + ', ' + p.overall + ' / ' + p.potential + ')' });
      })));
      var fBtn = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', text: 'Apply' });
      body.push(el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: 'Forced selection' }),
        el('p', { class: 'cm-hint', text: 'When this pick is made automatically, the team takes this prospect (if still available). Board rank, true OVR / POT.' }),
        el('div', { class: 'cm-row' }, [el('label', { class: 'hd-visually-hidden', for: sid + '-f', text: 'Prospect' }), el('div', { class: 'hd-select-wrap' }, [fsel]), fBtn])]));
      fBtn.addEventListener('click', function () { var v = fsel.value || null; go(function (c) { return C().forcePick(c, pickId, v); }); });
    }
    // protection: edit the terms on a pick another team holds (before they resolve); remove them
    var py = Dr.yearRec(save, pk.year), editable = pk.ownerId !== pk.originalTeamId && !pk.resolution && !T.swapOf(save, pickId) && !(py && (py.protectionsSettled || py.order));
    var curP = P.normalize(pk.protection);
    if (editable || (curP && !pk.resolution)) {
      var kids = [el('legend', { class: 'cm-legend', text: 'Protection' }), el('p', { class: 'cm-hint', text: curP ? P.label(curP) : 'Unprotected.' })];
      if (editable) {
        var lot = pk.round === 1 && window.HDDraftRules.lotteryOn(save.league.rules);
        var kSel = el('select', { class: 'hd-select', id: sid + '-pk' }, [['top', 'Top N protected']].concat(lot ? [['lottery', 'Lottery protected']] : []).map(function (o) { return el('option', { value: o[0], selected: curP ? curP.kind === o[0] : o[0] === 'top', text: o[1] }); }));
        var nIn = el('input', { class: 'hd-input cm-num', id: sid + '-pn', type: 'number', min: '1', max: String(save.teams.length - 1), step: '1', value: String(curP && curP.n ? curP.n : 5) });
        var cSel = el('select', { class: 'hd-select', id: sid + '-pc' }, P.CARRY.map(function (o) { return el('option', { value: o.id, selected: curP ? (curP.carry + '-' + curP.final) === o.id : o.id === '0-void', text: o.label }); }));
        var setBtn = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', text: curP ? 'Change terms' : 'Set protection' });
        kids.push(el('div', { class: 'cm-grid cm-prot-grid' }, [
          el('div', { class: 'cm-field' }, [el('label', { class: 'hd-label', for: sid + '-pk', text: 'Kind' }), el('div', { class: 'hd-select-wrap' }, [kSel])]),
          el('div', { class: 'cm-field' }, [el('label', { class: 'hd-label', for: sid + '-pn', text: 'Top N (within the round)' }), nIn]),
          el('div', { class: 'cm-field' }, [el('label', { class: 'hd-label', for: sid + '-pc', text: 'If it lands protected' }), el('div', { class: 'hd-select-wrap' }, [cSel])])
        ]), el('div', { class: 'cm-row' }, [setBtn]));
        var syncN = function () { nIn.disabled = kSel.value !== 'top'; };
        kSel.addEventListener('change', syncN); syncN();
        setBtn.addEventListener('click', function () {
          var cr = P.CARRY.filter(function (o) { return o.id === cSel.value; })[0] || P.CARRY[0];
          var spec = { kind: kSel.value, carry: cr.carry, final: cr.final };
          if (spec.kind === 'top') spec.n = Number(nIn.value);
          go(function (c, o) { return C().setProtection(c, pickId, spec, o); }, { structural: true, label: 'Protection terms', confirm: { title: 'Set these protection terms?', confirmLabel: 'Set terms', message: label + ' (held by the ' + full(save, pk.ownerId) + ') gets new terms; they resolve when the ' + pk.year + ' draft order is set.' } });
        });
      }
      if (curP && !pk.resolution) {
        var pBtn = el('button', { class: 'hd-btn cm-btn-danger', type: 'button', text: 'Remove protection' });
        kids.push(el('div', { class: 'cm-row' }, [pBtn]));
        pBtn.addEventListener('click', function () { go(function (c, o) { return C().removeProtection(c, pickId, o); }, { structural: true, label: 'Remove protection', confirm: { title: 'Remove this protection?', danger: true, confirmLabel: 'Remove', message: label + ' becomes unprotected: it conveys wherever it lands.' } }); });
      }
      body.push(el('fieldset', { class: 'cm-group' }, kids));
    }
    // swap
    var sw = T.swapOf(save, pickId);
    if (sw) {
      var sBtn = el('button', { class: 'hd-btn cm-btn-danger', type: 'button', text: 'Void swap' });
      body.push(el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: 'Pick swap' }),
        el('p', { class: 'cm-hint', text: T.swapLabel(save, pk) + '.' }), el('div', { class: 'cm-row' }, [sBtn])]));
      sBtn.addEventListener('click', function () { go(function (c, o) { return C().voidSwap(c, sw.id, o); }, { structural: true, label: 'Void swap', confirm: { title: 'Void this swap?', danger: true, confirmLabel: 'Void', message: 'The swap right ends: both picks stay with their owners.' } }); });
    }
    var sh = shell(label, body, acts);
  }

  /** Commissioner actions on a prospect row: remove (open class) / pick for the team on the clock. */
  function prospectAction(save, kind, playerId, persist, say) {
    var Dr = window.HDDraft, p = Dr.prospectById(save, playerId);
    if (!p) return;
    var who = window.HDPlayerIdentity.fullName(p);
    if (kind === 'remove') {
      runAction(save, function (c, o) { return C().removeProspect(c, playerId, o); }, persist, { structural: true, label: 'Remove ' + who,
        confirm: { title: 'Remove ' + who + '?', danger: true, confirmLabel: 'Remove', message: who + ' leaves the ' + Dr.currentYear(save) + ' draft class for good: never drafted, never a free agent.' } })
        .then(function (r) { if (!r.cancelled) say(r.ok ? doneText(r) : errText(r)); });
    } else {
      var cur = Dr.current(save);
      if (!cur) return;
      runAction(save, function (c, o) { return C().draftPick(c, playerId, o); }, persist, { structural: true, label: 'Pick ' + who,
        confirm: { title: 'Make this pick?', confirmLabel: 'Make pick', message: 'The ' + full(save, cur.ownerId) + ' select ' + who + ' with the No. ' + cur.overall + ' pick. It’s recorded like any selection: profile, draft history, transactions and a rookie contract.' } })
        .then(function (r) { if (!r.cancelled) say(r.ok ? doneText(r) : errText(r)); });
    }
  }

  /* --- trades and free agency (Trades and Finances tabs) ---------------------------------------------- */

  function moneyM(v) { return window.HDFinance ? window.HDFinance.money(v) : '$' + (v / 1e6).toFixed(2) + 'M'; }
  function teamSelect(save, id, value, exclude) {
    return el('select', { class: 'hd-select', id: id }, save.teams.slice().sort(function (a, b) { return a.fullName < b.fullName ? -1 : 1; })
      .filter(function (t) { return t.id !== exclude; }).map(function (t) { return el('option', { value: t.id, selected: t.id === value, text: t.fullName }); }));
  }
  function labeled(id, text, control) { return el('div', { class: 'cm-field' }, [el('label', { class: 'hd-label', for: id, text: text }), control.tagName === 'SELECT' ? el('div', { class: 'hd-select-wrap' }, [control]) : control]); }

  /** Force Trade: any two teams, any assets, acceptance never asked; restrictions lifted group by group. */
  function forceTradeDialog(save, persist, say) {
    var T = window.HDTrades, user = save.userTeamId, sid = 'cm-ft-' + (++uid);
    var others = save.teams.filter(function (t) { return t.id !== user; });
    var st = { a: user, b: others[0] ? others[0].id : null, picked: {} };
    var aSel = teamSelect(save, sid + '-a', st.a), bSel = teamSelect(save, sid + '-b', st.b);
    var colA = el('div', { class: 'cm-ft-col' }), colB = el('div', { class: 'cm-ft-col' }), status = el('div', { class: 'cm-ft-status', role: 'status', 'aria-live': 'polite' });
    var words = C().OVERRIDE_WORDS, ovBoxes = {};
    var ovList = el('div', { class: 'cm-ft-overrides' }, Object.keys(words).map(function (k) {
      var id = sid + '-ov-' + k, box = el('input', { type: 'checkbox', id: id, 'data-cm-ov': k });
      ovBoxes[k] = box;
      return el('div', { class: 'cm-check' }, [box, el('label', { for: id, text: 'Override ' + words[k] })]);
    }));
    var go = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', disabled: true, text: 'Force trade' });
    var sh = shell('Force a trade', [
      el('p', { class: 'hd-dialog-text', text: 'Build a trade between any two teams. Acceptance is forced: neither team is asked, whatever its GM would think. League restrictions still apply unless you override them below. Ownership is always checked: no player or pick can end up on two teams.' }),
      el('div', { class: 'cm-grid' }, [labeled(sid + '-a', 'Team', aSel), labeled(sid + '-b', 'Other team', bSel)]),
      el('div', { class: 'cm-ft-cols' }, [colA, colB]),
      el('fieldset', { class: 'cm-group' }, [el('legend', { class: 'cm-legend', text: 'Override restrictions' }),
        el('p', { class: 'cm-hint', text: 'Separate from acceptance: these lift league rules for this trade only.' }), ovList]),
      status
    ], [go]);
    function override() { var o = {}; Object.keys(ovBoxes).forEach(function (k) { if (ovBoxes[k].checked) o[k] = true; }); return o; }
    function deal() {
      var assets = Object.keys(st.picked).map(function (key) { var x = st.picked[key]; return { kind: x.kind, id: x.id, from: x.from, to: x.from === st.a ? st.b : st.a }; });
      return { teams: [st.a, st.b], assets: assets };
    }
    function column(host, tid) {
      host.textContent = '';
      var A = T.assetsOf(save, tid);
      host.appendChild(el('h3', { class: 'cm-h4', text: full(save, tid) + ' send' }));
      var list = el('ul', { class: 'cm-ft-list', 'aria-label': full(save, tid) + ' assets' });
      A.players.forEach(function (x) {
        var p = x.player, key = 'player:' + p.id, id = sid + '-' + key.replace(/[^a-z0-9]/gi, '');
        var c = window.HDContracts.activeContract(save, p.id), y = c && window.HDContracts.yearFor(c, save.calendar.seasonYear);
        list.appendChild(el('li', null, [el('input', { type: 'checkbox', id: id, 'data-cm-asset': key, 'data-from': tid, checked: !!st.picked[key] }),
          el('label', { for: id, text: window.HDPlayerIdentity.fullName(p) + ' · ' + p.position + ' · ' + p.overall + ' OVR · ' + (y ? moneyM(y.salary) : 'no contract') })]));
      });
      A.picks.forEach(function (x) {
        var k = x.pick, key = 'pick:' + k.id, id = sid + '-' + key.replace(/[^a-z0-9]/gi, '');
        list.appendChild(el('li', null, [el('input', { type: 'checkbox', id: id, 'data-cm-asset': key, 'data-from': tid, checked: !!st.picked[key] }),
          el('label', { for: id, text: abbr(save, k.originalTeamId) + '’s ' + k.year + ' ' + window.HDDraftRules.roundShort(k.round) + ' round pick' + (k.protection ? ' · ' + window.HDPickProtections.short(k.protection) : '') })]));
      });
      host.appendChild(list);
    }
    function check() {
      var v = C().tradeCheck(save, deal(), override());
      status.textContent = '';
      if (!deal().assets.length) { status.appendChild(el('p', { class: 'cm-hint', text: 'Pick at least one player or pick.' })); go.disabled = true; return; }
      if (v.errors.length) status.appendChild(el('ul', { class: 'cm-ft-errors' }, v.errors.map(function (e) { return el('li', { text: e.text }); })));
      if (v.overridden.length) status.appendChild(el('ul', { class: 'cm-ft-lifted', 'aria-label': 'Overridden' }, v.overridden.map(function (e) { return el('li', { text: 'Overridden: ' + e.text }); })));
      if (v.ok) status.appendChild(el('p', { class: 'cm-ft-ok', text: 'Ready: ' + C().dealText(save, deal()) + '.' }));
      go.disabled = !v.ok;
    }
    function teams() {
      st.a = aSel.value; st.b = bSel.value;
      if (st.a === st.b) { var alt = save.teams.filter(function (t) { return t.id !== st.a; })[0]; st.b = alt.id; bSel.value = st.b; }
      Object.keys(st.picked).forEach(function (k) { if (st.picked[k].from !== st.a && st.picked[k].from !== st.b) delete st.picked[k]; });
      column(colA, st.a); column(colB, st.b); check();
    }
    aSel.addEventListener('change', teams); bSel.addEventListener('change', teams);
    sh.d.addEventListener('change', function (e) {
      var key = e.target.getAttribute('data-cm-asset');
      if (key) { var i = key.indexOf(':'); if (e.target.checked) st.picked[key] = { kind: key.slice(0, i), id: key.slice(i + 1), from: e.target.getAttribute('data-from') }; else delete st.picked[key]; check(); }
      else if (e.target.hasAttribute('data-cm-ov')) check();
    });
    go.addEventListener('click', function () {
      var dl = deal(), ov = override(), text = C().dealText(save, dl);
      runAction(save, function (c, o) { return C().forceTrade(c, dl, ov, o); }, persist, { structural: true, label: 'Forced trade',
        confirm: { title: 'Force this trade?', confirmLabel: 'Force trade', message: text + '. It goes through now and is recorded like any trade (transactions, news, contracts).' } })
        .then(function (r) {
          if (r.cancelled) return;
          if (!r.ok) { sh.msg.textContent = errText(r); return; }
          sh.d.close(); say(doneText(r));
        }).catch(function () { sh.msg.textContent = 'The change couldn’t be saved.'; });
    });
    teams();
  }

  /** Review Pending Trades: AI-to-AI deals held by Require Commissioner Trade Approval. */
  function reviewDialog(save, persist, say) {
    var list = C().tradeQueue(save), pending = list.filter(function (x) { return x.item.status === 'pending'; }), done = list.filter(function (x) { return x.item.status !== 'pending'; }).slice(0, 8);
    var Sn = window.HDSeason, sh;
    function card(x) {
      var it = x.item, kids = [
        el('p', { class: 'cm-eyebrow', text: Sn.formatDate(it.date, 'long') + ' · ' + full(save, it.teams[0]) + ' and ' + full(save, it.teams[1]) }),
        el('p', { class: 'cm-review-text', text: x.text + '.' })
      ];
      if (it.status === 'pending') {
        if (!x.check.ok) kids.push(el('p', { class: 'cm-form-error', text: 'No longer valid: ' + x.check.errors[0].text }));
        var ap = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', disabled: !x.check.ok, text: 'Approve' }), ve = el('button', { class: 'hd-btn cm-btn-danger', type: 'button', text: 'Veto' });
        ap.addEventListener('click', function () { act(it.id, 'approve', x.text); });
        ve.addEventListener('click', function () { act(it.id, 'veto', x.text); });
        kids.push(el('div', { class: 'cm-row' }, [ap, ve]));
      } else kids.push(el('p', { class: 'cm-hint', text: { approved: 'Approved', vetoed: 'Vetoed', invalid: 'Became invalid' }[it.status] + (it.resolved ? ' · ' + Sn.formatDate(it.resolved, 'long') : '') }));
      return el('li', { class: 'cm-review-item' + (it.status === 'pending' ? '' : ' is-done') }, kids);
    }
    function act(id, action, text) {
      var veto = action === 'veto';
      runAction(save, function (c, o) { return C().reviewTrade(c, id, action, o); }, persist, { structural: !veto, label: veto ? 'Veto trade' : 'Approve trade',
        confirm: veto ? { title: 'Veto this trade?', danger: true, confirmLabel: 'Veto', message: text + '. It never happens; nothing is announced.' } : { title: 'Approve this trade?', confirmLabel: 'Approve', message: text + '. It goes through now, recorded and announced like any trade.' } })
        .then(function (r) {
          if (r.cancelled) return;
          if (!r.ok) { sh.msg.textContent = errText(r); return; }
          sh.d.close(); say(doneText(r));
        }).catch(function () { sh.msg.textContent = 'The change couldn’t be saved.'; });
    }
    var body = [el('p', { class: 'hd-dialog-text', text: save.commissioner.tradeApproval ? 'AI-to-AI trades the two teams agreed wait here until you approve or veto them. A held trade stays legal past the deadline; one that breaks (a player moved, a roster changed) is marked invalid.' : 'Trade approval is off: AI-to-AI trades go through on their own. Turn on Require Commissioner Trade Approval to hold them here.' })];
    body.push(pending.length ? el('ul', { class: 'cm-review-list', 'aria-label': 'Waiting for review' }, pending.map(card)) : el('p', { class: 'cm-hint', text: 'No trades are waiting for review.' }));
    if (done.length) body.push(el('h3', { class: 'cm-h4', text: 'Recently reviewed' }), el('ul', { class: 'cm-review-list', 'aria-label': 'Recently reviewed' }, done.map(card)));
    sh = shell('Review pending trades', body, []);
  }

  /** The commissioner's row in the Trades tab. */
  function tradesBar(save, persist, say) {
    if (!C() || !C().enabled(save)) return null;
    var n = C().tradeQueue(save, { pending: true }).length, on = !!save.commissioner.tradeApproval, id = 'cm-appr-' + (++uid);
    var ft = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'aria-haspopup': 'dialog', 'data-cm-force-trade': '', text: 'Force Trade' });
    var rv = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'aria-haspopup': 'dialog', 'data-cm-review': '', text: 'Review Pending Trades' + (n ? ' (' + n + ')' : '') });
    var box = el('input', { type: 'checkbox', id: id, checked: on, 'data-cm-approval': '' });
    ft.addEventListener('click', function () { forceTradeDialog(save, persist, say); });
    rv.addEventListener('click', function () { reviewDialog(save, persist, say); });
    box.addEventListener('change', function () {
      var want = box.checked;
      runAction(save, function (c) { return C().setTradeApproval(c, want); }, persist).then(function (r) { if (!r.ok) { box.checked = !want; say(errText(r)); } else say(doneText(r)); })
        .catch(function () { box.checked = !want; say('The change couldn’t be saved.'); });
    });
    return el('div', { class: 'cm-draft-bar', role: 'group', 'aria-label': 'Commissioner trade controls' }, [el('span', { class: 'cm-eyebrow cm-draft-bar-label', text: 'Commissioner' }), ft, rv,
      el('div', { class: 'cm-check cm-bar-check' }, [box, el('label', { for: id, text: 'Require Commissioner Trade Approval' })])]);
  }

  /** Dead money for any team: change or remove each season's obligation (cap charge and cash together). */
  function deadMoneyDialog(save, persist, say) {
    var sid = 'cm-dm-' + (++uid), tSel = teamSelect(save, sid + '-t', save.userTeamId), host = el('div', { class: 'cm-dm-host' }), sh;
    function draw() {
      host.textContent = '';
      var rows = C().deadMoney(save, tSel.value);
      if (!rows.length) { host.appendChild(el('p', { class: 'cm-hint', text: 'No dead money this season or later.' })); return; }
      host.appendChild(el('ul', { class: 'cm-dm-list' }, rows.map(function (r, i) {
        var inId = sid + '-a' + i, input = el('input', { class: 'hd-input cm-num', id: inId, type: 'number', min: String(r.min / 1e6), max: String(r.max / 1e6), step: '0.01', value: (r.amount / 1e6).toFixed(2) });
        var save1 = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', text: 'Change' }), rm = el('button', { class: 'hd-btn cm-btn-danger', type: 'button', text: r.min ? 'Cut to ' + moneyM(r.min) : 'Remove' });
        function run(amount, title) {
          runAction(save, function (c, o) { return C().editDeadMoney(c, r.contractId, r.seasonYear, amount, o); }, persist, { structural: true, label: 'Dead money',
            confirm: { title: title, confirmLabel: 'Apply', message: r.name + ': ' + window.HDSeason.label(r.seasonYear) + ' dead money becomes ' + moneyM(amount) + ' (cap charge and what the team still pays). Payroll, cap space and the luxury tax follow.' } })
            .then(function (res) { if (res.cancelled) return; if (!res.ok) { sh.msg.textContent = errText(res) || (res.errors && res.errors.amount) || ''; return; } sh.d.close(); say(doneText(res)); })
            .catch(function () { sh.msg.textContent = 'The change couldn’t be saved.'; });
        }
        save1.addEventListener('click', function () { run(Math.round(Number(input.value) * 1e6), 'Change this dead money?'); });
        rm.addEventListener('click', function () { run(r.min, r.min ? 'Cut this dead money?' : 'Remove this dead money?'); });
        return el('li', { class: 'cm-dm-row' }, [
          el('p', { class: 'cm-dm-name', text: r.name + ' · ' + window.HDSeason.label(r.seasonYear) + ' · ' + moneyM(r.amount) + (r.status === 'bought-out' ? ' (buyout)' : '') }),
          el('div', { class: 'cm-row' }, [el('label', { class: 'hd-label', for: inId, text: '$M' }), input, save1, rm]),
          r.min ? el('p', { class: 'cm-hint', text: moneyM(r.min) + ' already paid this season (it can’t be taken back).' }) : null
        ]);
      })));
    }
    tSel.addEventListener('change', draw);
    sh = shell('Dead money', [el('p', { class: 'hd-dialog-text', text: 'Money a team still carries for released players. Lowering it lowers both the cap charge and what the team pays from now on.' }), labeled(sid + '-t', 'Team', tSel), host], []);
    draw();
  }

  /** Grant a hardship exception to any team (regular season). */
  function hardshipDialog(save, persist, say) {
    var sid = 'cm-hs-' + (++uid), R = window.HDFreeAgency.hardshipRules(save);
    var tSel = teamSelect(save, sid + '-t', save.userTeamId);
    var sp = el('input', { class: 'hd-input cm-num', id: sid + '-s', type: 'number', min: '1', max: String(R.maxSpots), step: '1', value: '1' });
    var dy = el('input', { class: 'hd-input cm-num', id: sid + '-d', type: 'number', min: '1', max: '60', step: '1', value: '14' });
    var go = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', text: 'Grant exception' });
    var sh = shell('Grant a hardship exception', [
      el('p', { class: 'hd-dialog-text', text: 'Extra roster spots for hardship 10-day contracts, whether or not the team qualifies on injuries. They last through the days you set (regular season only); deals already signed run to the end of their term.' }),
      el('div', { class: 'cm-grid' }, [labeled(sid + '-t', 'Team', tSel), labeled(sid + '-s', 'Extra spots (1–' + R.maxSpots + ')', sp), labeled(sid + '-d', 'Days (1–60)', dy)])
    ], [go]);
    go.addEventListener('click', function () {
      var t = tSel.value, n = Number(sp.value), days = Number(dy.value);
      runAction(save, function (c, o) { return C().grantHardship(c, t, n, days, o); }, persist, { structural: true, label: 'Hardship exception',
        confirm: { title: 'Grant this exception?', confirmLabel: 'Grant', message: 'The ' + full(save, t) + ' get +' + n + ' roster spot' + (n > 1 ? 's' : '') + ' for hardship 10-day deals for ' + days + ' days.' } })
        .then(function (r) { if (r.cancelled) return; if (!r.ok) { var e = r.errors || {}; sh.msg.textContent = e._ || e.spots || e.days || e.teamId || ''; return; } sh.d.close(); say(doneText(r)); })
        .catch(function () { sh.msg.textContent = 'The change couldn’t be saved.'; });
    });
  }

  /** The commissioner's row in the Finances tab. */
  function financesBar(save, persist, say) {
    if (!C() || !C().enabled(save)) return null;
    var dm = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'aria-haspopup': 'dialog', 'data-cm-dead': '', text: 'Dead Money' });
    dm.addEventListener('click', function () { deadMoneyDialog(save, persist, say); });
    var btns = [dm];
    var R = window.HDFreeAgency.hardshipRules(save);
    if (R.on && save.calendar.phase === 'regular-season') {
      var hs = el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'aria-haspopup': 'dialog', 'data-cm-hardship': '', text: 'Grant Hardship Exception' });
      hs.addEventListener('click', function () { hardshipDialog(save, persist, say); });
      btns.push(hs);
    }
    return el('div', { class: 'cm-draft-bar', role: 'group', 'aria-label': 'Commissioner finance controls' }, [el('span', { class: 'cm-eyebrow cm-draft-bar-label', text: 'Commissioner' })].concat(btns));
  }

  /** A free agent's "Sign" button (Free Agents tab): opens Edit Player at its Sign section, on the commissioner's terms. */
  function signButton(save, p, onChange) {
    if (!C() || !C().enabled(save)) return null;
    var b = el('button', { class: 'hd-btn cm-btn-gold tr-mini', type: 'button', 'aria-haspopup': 'dialog', 'data-cm-fa-sign': p.id, 'aria-label': 'Commissioner: sign ' + window.HDPlayerIdentity.fullName(p), text: 'Sign' });
    b.addEventListener('click', function () { openEditor(save, p.id, onChange, b); });
    return b;
  }

  /* --- Team Management (PR7) ----------------------------------------------------------- */

  /**
   * Save a team from Team Management in Commissioner Mode (HDCommissioner.saveTeam): city /
   * population / division changes made after the season's first game are held for next season
   * (with an undo point); everything else saves as usual. -> Promise<{ ok, errors?, res }>
   */
  function saveTeam(save, team, persist) {
    var test = C().saveTeam(window.HDDynasty.editableCopy(save), team);
    if (!test.ok) return Promise.resolve(test);
    return runAction(save, function (c, o) { return C().saveTeam(c, team, o); }, persist, { structural: !!test.planned, label: 'Planned team change' });
  }

  /** The commissioner panel under the Team Management editor for one team. say(text) reports. */
  function teamPanel(save, teamId, persist, say) {
    if (!C() || !C().enabled(save)) return null;
    var t = save.teams.filter(function (x) { return x.id === teamId; })[0];
    if (!t) return null;
    var pid = 'cm-tp-' + (++uid), D = window.HDDynasty, Co = window.HDCoaches;
    function act(label, run, confirm, msgEl) {
      return runAction(save, run, persist, { structural: true, label: label, confirm: confirm }).then(function (r) {
        if (r.cancelled) return;
        if (!r.ok) { var e = r.errors || {}; (msgEl || {}).textContent = e._ || e[Object.keys(e)[0]] || 'Not saved.'; return; }
        say(doneText(r));
      }).catch(function () { if (msgEl) msgEl.textContent = 'The change couldn’t be saved.'; });
    }
    function err() { return el('p', { class: 'cm-form-error', role: 'alert' }); }
    function num(id, v, min, max, step) { return el('input', { class: 'hd-input cm-num', id: id, type: 'number', inputmode: 'decimal', min: String(min), max: String(max), step: String(step || 1), value: v == null ? '' : String(v) }); }
    function txt(id, v, max) { return el('input', { class: 'hd-input', id: id, type: 'text', maxlength: String(max), autocomplete: 'off', value: v == null ? '' : String(v) }); }
    function gold(text, attr) { var a = { class: 'hd-btn cm-btn-gold', type: 'button', text: text }; if (attr) a[attr] = ''; return el('button', a); }
    function danger(text, attr) { var a = { class: 'hd-btn cm-btn-danger', type: 'button', text: text }; if (attr) a[attr] = ''; return el('button', a); }
    function group(title, kids) { return el('fieldset', { class: 'cm-group cm-tp-group' }, [el('legend', { class: 'cm-eyebrow', text: title })].concat(kids)); }
    var sections = [];

    // planned changes
    var plan = C().teamPlans(save)[teamId], locks = D.teamEditLocks(save);
    if (plan || locks.city) {
      var pErr = err(), pk = [];
      if (plan) {
        var cancel = danger('Cancel planned change', 'data-cm-plan-cancel');
        cancel.addEventListener('click', function () { act('Cancel planned change', function (c, o) { return C().cancelTeamPlan(c, teamId, o); }, null, pErr); });
        pk.push(el('p', { class: 'cm-hint', text: 'Planned for ' + Sn().label(save.calendar.seasonYear + 1) + ': ' + C().planWords(save, D.editableTeams(save).filter(function (x) { return x.id === teamId; })[0], plan).join(', ') + '.' }), cancel);
      } else pk.push(el('p', { class: 'cm-hint', text: 'City, population and division changes saved above now take effect when the ' + locks.unlocksIn + ' season starts (this season’s schedule stays as it is).' }));
      sections.push(group('Planned changes', pk.concat([pErr])));
    }

    // finances and fans
    var fin = save.finances && save.finances.teams && save.finances.teams[teamId];
    if (fin) {
      var fErr = err(), cash = num(pid + '-cash', Math.round(fin.cash / 1e4) / 100, -2000, 5000, 0.01), hype = num(pid + '-hype', fin.hype, 0, 100, 0.1);
      var bc = gold('Set cash', 'data-cm-cash'), bh = gold('Set hype', 'data-cm-hype');
      bc.addEventListener('click', function () { var v = Math.round(Number(cash.value) * 1e6); act('Team cash', function (c, o) { return C().setCash(c, teamId, v, o); }, null, fErr); });
      bh.addEventListener('click', function () { var v = Number(hype.value); act('Fan hype', function (c, o) { return C().setHype(c, teamId, v, o); }, null, fErr); });
      sections.push(group('Finances & fans', [
        el('div', { class: 'cm-grid' }, [labeled(pid + '-cash', 'Cash ($M)', cash), labeled(pid + '-hype', 'Fan hype (0–100)', hype)]),
        el('p', { class: 'cm-hint', text: 'Cash changes go on this season’s books as league adjustments, so the ledger still balances.' }),
        el('div', { class: 'cm-tp-actions' }, [bc, bh]), fErr]));
    }

    // chemistry
    var roster = save.players.filter(function (p) { return p.teamId === teamId; }).sort(function (a, b) { return b.overall - a.overall; });
    if (roster.length) {
      var cErr = err(), capId = save.morale && save.morale.captains ? save.morale.captains[teamId] : null;
      var capSel = el('select', { class: 'hd-select', id: pid + '-cap' }, roster.map(function (p) { return el('option', { value: p.id, selected: p.id === capId, text: window.HDPlayerIdentity.fullName(p) + ' · ' + p.position + ' · ' + p.overall + ' OVR' }); }));
      var moodSel = el('select', { class: 'hd-select', id: pid + '-mood' }, [20, 15, 10, 5, -5, -10, -15, -20].map(function (n) { return el('option', { value: String(n), selected: n === 10, text: (n > 0 ? '+' : '') + n + (n > 0 ? ' (upbeat)' : ' (tense)') }); }));
      var days = num(pid + '-days', 14, 1, 60);
      var bcap = gold('Name captain', 'data-cm-captain'), bmood = gold('Set the mood', 'data-cm-mood');
      bcap.addEventListener('click', function () { var v = capSel.value; act('Captain', function (c, o) { return C().setCaptain(c, teamId, v, o); }, null, cErr); });
      bmood.addEventListener('click', function () { var d = Number(moodSel.value), n = Number(days.value); act('Locker-room mood', function (c, o) { return C().teamMood(c, teamId, d, n, o); }, null, cErr); });
      sections.push(group('Team chemistry', [
        el('div', { class: 'cm-grid' }, [labeled(pid + '-cap', 'Captain', capSel), labeled(pid + '-mood', 'Locker-room mood', moodSel), labeled(pid + '-days', 'For (days)', days)]),
        el('p', { class: 'cm-hint', text: 'The mood is a morale factor every player on the roster feels until it ends; morale moves toward it game by game.' }),
        el('div', { class: 'cm-tp-actions' }, [bcap, bmood]), cErr]));
    }

    // owner
    var o = C().ownerOf(save, teamId);
    if (o) {
      var oErr = err(), on = txt(pid + '-on', o.name, 80), ot = txt(pid + '-ot', o.title, 60);
      var op = el('select', { class: 'hd-select', id: pid + '-op' }, D.PERSONALITY_IDS.map(function (k) { return el('option', { value: k, selected: k === o.personality, text: cap(k.replace(/-/g, ' ')) }); }));
      var oa = num(pid + '-oa', o.traits.ambition, 0, 100), opa = num(pid + '-opa', o.traits.patience, 0, 100), os = num(pid + '-os', o.traits.spending, 0, 100), oc = num(pid + '-oc', o.confidence, 0, 100);
      var bo = gold('Save owner', 'data-cm-owner'), br = danger('Replace owner', 'data-cm-owner-replace');
      bo.addEventListener('click', function () {
        var f = { name: on.value, title: ot.value, personality: op.value, traits: { ambition: Number(oa.value), patience: Number(opa.value), spending: Number(os.value) }, confidence: Number(oc.value) };
        act('Owner edit', function (c, x) { return C().editOwner(c, teamId, f, x); }, null, oErr);
      });
      br.addEventListener('click', function () {
        act('Replace owner', function (c, x) { return C().replaceOwner(c, teamId, x); }, { title: 'Replace the owner?', confirmLabel: 'Replace', danger: true,
          message: o.name + ' sells the ' + t.fullName + '. A new principal owner keeps the franchise’s personality and objectives and starts a fresh relationship with the GM.' }, oErr);
      });
      sections.push(group('Owner', [
        el('div', { class: 'cm-grid' }, [labeled(pid + '-on', 'Name', on), labeled(pid + '-ot', 'Title', ot), labeled(pid + '-op', 'Personality', op),
          labeled(pid + '-oa', 'Ambition', oa), labeled(pid + '-opa', 'Patience', opa), labeled(pid + '-os', 'Spending', os), labeled(pid + '-oc', 'Confidence in the GM', oc)]),
        el('p', { class: 'cm-hint', text: 'A new personality or spending level rewrites the owner’s objectives to match.' }),
        el('div', { class: 'cm-tp-actions' }, [bo, br]), oErr]));
    }

    // head coach
    var hc = Co.forTeam(save, teamId);
    var hErr = err(), hk = [];
    if (hc) {
      var ins = {};
      var grid = el('div', { class: 'cm-grid' }, Co.ATTRIBUTES.map(function (a) { ins[a.key] = num(pid + '-c-' + a.key, hc.attributes[a.key], 1, 100); return labeled(pid + '-c-' + a.key, a.label, ins[a.key]); }));
      var spec = el('select', { class: 'hd-select', id: pid + '-cs' }, Object.keys(Co.SPECIALTIES).map(function (k) { return el('option', { value: k, selected: k === hc.specialty, text: Co.SPECIALTIES[k].split(' — ')[0] }); }));
      grid.appendChild(labeled(pid + '-cs', 'Specialty', spec));
      var bce = gold('Save coach', 'data-cm-coach'), bf = danger('Fire coach', 'data-cm-coach-fire');
      bce.addEventListener('click', function () {
        var a = {}; Object.keys(ins).forEach(function (k) { a[k] = Number(ins[k].value); });
        var sp = spec.value;
        act('Coach edit', function (c, x) { return C().editCoach(c, hc.id, a, sp, x); }, null, hErr);
      });
      bf.addEventListener('click', function () {
        act('Fire coach', function (c, x) { return C().changeCoach(c, teamId, null, x); }, { title: 'Fire ' + Co.fullName(hc) + '?', confirmLabel: 'Fire', danger: true,
          message: 'The best assistant becomes interim head coach. The rest of the contract is still owed.' }, hErr);
      });
      hk.push(el('p', { class: 'cm-hint', text: Co.fullName(hc) + (hc.interim ? ' (interim)' : '') + ', overall ' + Co.overall(hc) + '.' }), grid, el('div', { class: 'cm-tp-actions' }, hc.interim ? [bce] : [bce, bf]));
    }
    var cands = Co.available(save).filter(function (c) { return c.role !== 'assistant'; }).map(function (c) { return { c: c, note: 'available' }; })
      .concat(((save.coaches.assistantsByTeam || {})[teamId] || []).map(function (id) { return { c: Co.get(save, id), note: 'assistant' }; }))
      .concat(save.teams.filter(function (x) { return x.id !== teamId && save.coaches.byTeam[x.id]; }).map(function (x) { var c = Co.forTeam(save, x.id); return c && !c.interim ? { c: c, note: x.abbreviation + ' head coach' } : null; }))
      .filter(function (x) { return x && x.c; });
    if (cands.length) {
      var hire = el('select', { class: 'hd-select', id: pid + '-hire' }, cands.map(function (x) { return el('option', { value: x.c.id, text: Co.fullName(x.c) + ' · ' + Co.overall(x.c) + ' OVR · ' + x.note }); }));
      var bh2 = gold('Make head coach', 'data-cm-coach-hire');
      bh2.addEventListener('click', function () {
        var id = hire.value, pick = cands.filter(function (x) { return x.c.id === id; })[0];
        act('Coaching change', function (c, x) { return C().changeCoach(c, teamId, id, x); }, { title: 'Make ' + Co.fullName(pick.c) + ' head coach?', confirmLabel: 'Hire',
          message: (hc && !hc.interim ? Co.fullName(hc) + ' is let go (the rest of the contract is still owed). ' : '') + (/head coach/.test(pick.note) ? 'The ' + pick.note.split(' ')[0] + ' get an interim head coach.' : 'A 3-year deal.') }, hErr);
      });
      hk.push(el('div', { class: 'cm-grid' }, [labeled(pid + '-hire', 'Force a coaching change', hire)]), el('div', { class: 'cm-tp-actions' }, [bh2]));
    }
    sections.push(group('Head coach', hk.concat([hErr])));

    // general manager
    var g = C().gmOf(save, teamId);
    if (g) {
      var gErr = err(), gn = txt(pid + '-gn', g.name, 60), gk = [labeled(pid + '-gn', 'Name', gn)], gx = {};
      if (!g.user) {
        var R = C().GM_RANGES;
        gx.lean = num(pid + '-gl', g.lean, R.lean[0], R.lean[1]); gx.aggression = num(pid + '-ga', g.aggression, R.aggression[0], R.aggression[1]); gx.stubborn = num(pid + '-gs', g.stubborn, R.stubborn[0], R.stubborn[1]);
        gk.push(labeled(pid + '-gl', 'Trade lean (' + R.lean[0] + ' rebuild to +' + R.lean[1] + ' win now)', gx.lean), labeled(pid + '-ga', 'Aggression (' + R.aggression[0] + '–' + R.aggression[1] + ')', gx.aggression),
          labeled(pid + '-gs', 'Stubbornness (' + R.stubborn[0] + '–' + R.stubborn[1] + ')', gx.stubborn));
      }
      var bg = gold('Save GM', 'data-cm-gm');
      bg.addEventListener('click', function () {
        var f = { name: gn.value }; Object.keys(gx).forEach(function (k) { f[k] = Number(gx[k].value); });
        act('GM edit', function (c, x) { return C().editGM(c, teamId, f, x); }, null, gErr);
      });
      sections.push(group('General manager' + (g.user ? ' (you)' : ''), [el('div', { class: 'cm-grid' }, gk), el('div', { class: 'cm-tp-actions' }, [bg]), gErr]));
    }

    return el('section', { class: 'cm-team-panel', 'aria-label': 'Commissioner controls for the ' + t.fullName }, [
      el('p', { class: 'hd-eyebrow cm-eyebrow', text: 'Commissioner' }),
      el('h2', { class: 'cm-tp-title', text: t.fullName })
    ].concat(sections));
  }

  /* --- League administration (PR8, Settings › Commissioner Mode) ------------------------------ */

  /**
   * Admin tools: franchise control, free agents, the draft (class and every future pick), expansion
   * (withdraw, any team's protected list), scheduled rule changes that can apply now, pending actions.
   * Each action runs on a copy first (runAction); the settings screen saves and redraws with its result.
   */
  function adminTools(save, host, status) {
    var id = 'cm-ad' + (++uid), pend = null;
    function persist(copy) { pend = copy; return Promise.resolve(); }
    function say(msg) { if (pend) { var c = pend; pend = null; host.persist(c, msg); } else status.textContent = msg; }
    function go(run, o, after) {
      runAction(save, run, persist, o).then(function (r) {
        if (r.cancelled) return;
        if (!r.ok) { status.textContent = errText(r) || (r.errors && r.errors[Object.keys(r.errors)[0]]) || 'That couldn’t be done.'; return; }
        say(doneText(r) + (after ? after(r) : ''));
      }).catch(function () { status.textContent = 'The change couldn’t be saved.'; });
    }
    function group(title, hint, kids) {
      return el('fieldset', { class: 'cm-group cm-ad-group' }, [el('legend', { class: 'cm-legend', text: title })].concat(hint ? [el('p', { class: 'cm-hint', text: hint })] : [], kids));
    }
    var box = el('div', { class: 'cm-admin' }, [el('h3', { class: 'cm-sub', text: 'League administration' }),
      el('p', { class: 'cm-text', text: 'Administrative tools for the whole league. Nothing here resets the dynasty: seasons, records, stats and history stay as they are.' })]);
    var X = window.HDExpansion, Tr = window.HDTrades, DRu = window.HDDraftRules, D = window.HDDynasty;

    // franchise control
    var tSel = teamSelect(save, id + '-team', null, save.userTeamId), cs = C().controlState(save);
    var aSel = el('select', { class: 'hd-select', id: id + '-add' }, cs.others.slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; }).map(function (t) { return el('option', { value: t.teamId, text: t.name }); }));
    var me = full(save, save.userTeamId);
    box.appendChild(group('Franchise control', 'Run another franchise from today. Your GM’s career, reputation and history carry on; the team you leave is run by its own front office.', [
      el('div', { class: 'cm-row' }, [labeled(id + '-team', 'Franchise', tSel), el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-ad-switch': '', text: 'Switch control' })]),
      el('h4', { class: 'cm-ad-h', text: 'AI management' }),
      el('p', { class: 'cm-hint', text: cs.delegated ? 'The AI is running the ' + me + (cs.since ? ' since ' + Sn().formatDate(cs.since, 'medium') : '') + ': its GM signs, trades, re-signs and drafts for them, and the sim doesn’t stop for your decisions.'
        : 'Let the ' + me + '’s own GM make every decision (signings, trades, re-signings, the draft, protected lists) until you take it back. Your GM job and owner approval carry on.' }),
      el('div', { class: 'cm-row' }, [el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-ad-delegate': cs.delegated ? 'off' : 'on', text: cs.delegated ? 'Take back control' : 'Hand management to the AI' })]),
      el('h4', { class: 'cm-ad-h', text: 'Controlled franchises' }),
      el('p', { class: 'cm-hint', text: 'Control several franchises and switch between them at any time. While you manage one, the others are frozen: their GMs make no roster moves (no trades, signings, releases or re-signings). Lineups stay valid, draft picks are made for them and offer sheets go unmatched.' }),
      el('ul', { class: 'cm-ad-list' }, cs.teams.map(function (t) {
        return el('li', { class: 'cm-ad-item' }, [el('span', null, [el('strong', { text: t.name }), el('span', { class: 'cm-muted', text: t.active ? (t.mode === 'ai' ? ' · managing (AI)' : ' · managing') : ' · frozen' })]),
          t.active ? null : el('span', { class: 'cm-ad-acts' }, [
            el('button', { class: 'hd-btn cm-btn-gold tr-mini', type: 'button', 'data-cm-ad-cswitch': t.teamId, text: 'Switch' }),
            el('button', { class: 'hd-btn tr-mini', type: 'button', 'data-cm-ad-release': t.teamId, text: 'Release' })])]);
      })),
      cs.others.length ? el('div', { class: 'cm-row' }, [labeled(id + '-add', 'Also control', aSel), el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-ad-add': '', text: 'Add franchise' })]) : null
    ].filter(Boolean)));

    // free agents
    var G = C().GENERATE, nIn = el('input', { class: 'hd-input cm-ad-num', type: 'number', id: id + '-n', min: String(G.min), max: String(G.max), step: '1', value: '5', inputmode: 'numeric' });
    box.appendChild(group('Free agents', 'Random players of every position and level, added to free agency with agents and asking prices like anyone else.', [
      el('div', { class: 'cm-row' }, [labeled(id + '-n', 'Players (' + G.min + '–' + G.max + ')', nIn), el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-ad-gen': '', text: 'Generate free agents' })])
    ]));

    // the draft: the coming class and every pick still to be made
    var DY = save.calendar.seasonYear + 1, picks = Tr && Tr.picks ? Object.keys(Tr.picks(save)).map(function (k) { return Tr.picks(save)[k]; }).filter(function (k) { return k.status === 'active'; }) : [];
    var years = picks.map(function (k) { return k.year; }).filter(function (y, i, a) { return a.indexOf(y) === i; }).sort();
    var ySel = el('select', { class: 'hd-select', id: id + '-yr' }, years.map(function (y) { return el('option', { value: String(y), text: y + ' draft' }); }));
    var pickList = el('div', { class: 'cm-ad-picks' });
    function drawPicks() {
      pickList.textContent = '';
      var Y = Number(ySel.value), rows = picks.filter(function (k) { return k.year === Y; }).sort(function (a, b) { return a.round - b.round || (abbr(save, a.originalTeamId) < abbr(save, b.originalTeamId) ? -1 : 1); });
      if (!rows.length) { pickList.appendChild(el('p', { class: 'cm-muted', text: 'No picks.' })); return; }
      pickList.appendChild(el('div', { class: 'hd-table-wrap cm-ad-table-wrap' }, [el('table', { class: 'hd-table cm-ad-table' }, [
        el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: 'Pick' }), el('th', { scope: 'col', text: 'Owner' }), el('th', { scope: 'col', text: 'Terms' }), el('th', { scope: 'col', class: 'cm-col', text: '' })])]),
        el('tbody', null, rows.map(function (k) {
          var terms = [k.protection && window.HDPickProtections ? window.HDPickProtections.short(k.protection) : null].filter(Boolean).join(' · ') || '—';
          return el('tr', null, [el('td', { text: abbr(save, k.originalTeamId) + ' ' + DRu.roundShort(k.round) }), el('td', { text: full(save, k.ownerId) }), el('td', { text: terms }),
            el('td', { class: 'cm-col' }, [el('button', { class: 'hd-btn cm-btn-gold tr-mini', type: 'button', 'data-cm-ad-pick': k.id, 'aria-haspopup': 'dialog', 'aria-label': 'Edit ' + abbr(save, k.originalTeamId) + ' ' + k.year + ' ' + DRu.roundShort(k.round) + ' round pick', text: 'Edit' })])]);
        }))
      ])]));
    }
    ySel.addEventListener('change', drawPicks);
    var cy = save.draft && save.draft.years && save.draft.years[DY];
    var canRegen = !!(cy && (cy.status === 'scheduled' || (cy.status === 'skipped' && cy.noDraft && !cy.released)));
    box.appendChild(group('Draft', 'Only the coming class exists: later classes are generated when their season begins. Pick owners, protections and swaps for every draft still to come are edited here or in the Draft tab.', [
      el('div', { class: 'cm-row' }, canRegen ? [el('button', { class: 'hd-btn cm-btn-danger', type: 'button', 'data-cm-ad-regen': '', text: 'Regenerate the ' + DY + ' class' })]
        : [el('span', { class: 'cm-muted', text: 'The ' + DY + ' class can’t be regenerated now (its draft has started or is over).' })]),
      years.length ? el('div', { class: 'cm-row' }, [labeled(id + '-yr', 'Picks', ySel)]) : el('p', { class: 'cm-muted', text: 'No draft picks to edit.' }),
      pickList
    ]));
    if (years.length) drawPicks();

    // expansion
    var xa = C().expansionAdmin(save);
    if (xa.length) {
      var kids = [el('ul', { class: 'cm-ad-list' }, xa.map(function (a) {
        var f = a.franchise, nm = window.HDTeams.fullName(f.team);
        return el('li', { class: 'cm-ad-item' }, [el('span', null, [el('strong', { text: nm }), el('span', { class: 'cm-muted', text: ' · joins ' + Sn().label(f.inaugural) + (a.draft ? ' · ' + (a.draft.status === 'protection' ? 'protection period' : 'expansion draft ' + a.draft.status) : '') })]),
          a.cancel ? el('button', { class: 'hd-btn cm-btn-danger tr-mini', type: 'button', 'data-cm-ad-xcancel': f.id, 'data-name': nm, text: 'Withdraw' }) : el('span', { class: 'cm-muted', text: 'Its expansion draft has started.' })]);
      }))];
      var S = X.processingSeason(save), dr = S && X.draftOf(save, S);
      if (dr && dr.status === 'protection') {
        var pSel = el('select', { class: 'hd-select', id: id + '-pt' }, Object.keys(dr.lists).map(function (tid) { return el('option', { value: tid, text: full(save, tid) }); }));
        var plist = el('div', { class: 'cm-ad-protect' });
        var drawProt = function () {
          plist.textContent = '';
          var tid = pSel.value, L = dr.lists[tid], roster = save.players.filter(function (p) { return p.teamId === tid && X.eligible(save, p, S); }).sort(function (a, b) { return b.overall - a.overall; });
          var count = el('p', { class: 'cm-hint', role: 'status', 'aria-live': 'polite' });
          var upd = function () { var n = plist.querySelectorAll('[data-cm-ad-prot]:checked').length; count.textContent = n + ' of ' + dr.rules.protect + ' protected' + (L.confirmed ? ' · list confirmed' : '') + (L.by === 'commissioner' ? ' · set by the commissioner' : ''); };
          plist.appendChild(el('ul', { class: 'cm-ad-checks' }, roster.map(function (p) {
            var cid = id + '-pp-' + p.id.replace(/[^a-z0-9]/gi, '');
            return el('li', { class: 'cm-check' }, [el('input', { type: 'checkbox', id: cid, 'data-cm-ad-prot': p.id, checked: L.ids.indexOf(p.id) !== -1 }),
              el('label', { for: cid, text: window.HDPlayerIdentity.fullName(p) + ' · ' + p.position + ' · ' + p.overall + ' OVR · age ' + p.age })]);
          })));
          plist.appendChild(count);
          plist.appendChild(el('div', { class: 'cm-row' }, [el('button', { class: 'hd-btn cm-btn-gold', type: 'button', 'data-cm-ad-protsave': tid, text: 'Save protected list' })]));
          plist.addEventListener('change', upd); upd();
        };
        pSel.addEventListener('change', drawProt);
        kids.push(el('div', { class: 'cm-row' }, [labeled(id + '-pt', 'Protected list', pSel)]), plist);
        setTimeout(drawProt, 0);
      }
      box.appendChild(group('Expansion', 'Franchises are created, edited and approved in the Expansion tab. Here an approved franchise can be withdrawn until its expansion draft starts, and any team’s protected list changed during the protection period (confirmed or not).', kids));
    }

    // scheduled rule changes
    var rg = C().ruleGroups(save), names = D.RULE_LABELS || {};
    box.appendChild(group('Restricted league settings', 'Rule changes made in Settings that wait for next season. Some can be brought into the season under way.', [
      rg.length ? el('ul', { class: 'cm-ad-list' }, rg.map(function (g) {
        var vals = D.nextSeasonRules(save);
        return el('li', { class: 'cm-ad-item' }, [el('span', null, [el('strong', { text: g.label }), el('span', { class: 'cm-muted', text: ': ' + g.keys.map(function (k) { return (names[k] || k) + ' → ' + (D.ruleValueLabel ? D.ruleValueLabel(k, vals[k]) : vals[k]); }).join(', ') })].concat(g.can ? [] : [el('span', { class: 'cm-hint', text: g.reason })])),
          g.can ? el('button', { class: 'hd-btn cm-btn-gold tr-mini', type: 'button', 'data-cm-ad-rules': g.group, 'data-label': g.label, text: 'Apply now' }) : null]);
      })) : el('p', { class: 'cm-muted', text: 'No rule changes are waiting for next season.' })
    ]));

    // pending commissioner actions
    var pa = C().pendingActions(save);
    box.appendChild(group('Pending commissioner actions', 'What you’ve set up that hasn’t happened yet.', [
      pa.length ? el('ul', { class: 'cm-ad-list' }, pa.map(function (a) {
        return el('li', { class: 'cm-ad-item' }, [el('span', { text: a.text }), a.kind === 'trade' ? el('span', { class: 'cm-muted', text: 'Approve or veto it in Trades › Review queue.' })
          : el('button', { class: 'hd-btn tr-mini', type: 'button', 'data-cm-ad-cancel': a.kind, 'data-id': a.id, text: 'Cancel' })]);
      })) : el('p', { class: 'cm-muted', text: 'Nothing pending.' })
    ]));

    box.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || b.disabled) return;
      var v;
      if (b.hasAttribute('data-cm-ad-switch')) {
        var to = tSel.value;
        go(function (c, o) { return C().switchFranchise(c, to, o); }, { structural: true, label: 'Switch to the ' + full(save, to),
          confirm: { title: 'Run the ' + full(save, to) + '?', confirmLabel: 'Switch control', message: 'From today you run the ' + full(save, to) + '. The ' + full(save, save.userTeamId) + ' are run by their own front office; your trading block, offers and waiver claims there are dropped.' } });
      } else if ((v = b.getAttribute('data-cm-ad-cswitch'))) {
        var cto = v;
        go(function (c, o) { return C().switchControlled(c, cto, o); }, { structural: true, label: 'Switch to the ' + full(save, cto) });
      } else if ((v = b.getAttribute('data-cm-ad-release'))) {
        var rel = v;
        go(function (c, o) { return C().removeControlled(c, rel, o); }, { structural: true, label: 'Release the ' + full(save, rel),
          confirm: { title: 'Release the ' + full(save, rel) + '?', confirmLabel: 'Release', message: 'Their own GM runs them again from today, trades and signings included.' } });
      } else if (b.hasAttribute('data-cm-ad-add')) {
        var add = aSel.value;
        go(function (c, o) { return C().addControlled(c, add, o); }, { structural: true, label: 'Control the ' + full(save, add),
          confirm: { title: 'Also control the ' + full(save, add) + '?', confirmLabel: 'Add franchise', message: 'Their GM stops making roster moves while you manage another franchise. Switch to them here whenever you like.' } });
      } else if ((v = b.getAttribute('data-cm-ad-delegate'))) {
        var on = v === 'on';
        go(function (c, o) { return C().setDelegated(c, on, o); }, { structural: true, label: on ? 'Hand management to the AI' : 'Take back control',
          confirm: on ? { title: 'Hand the ' + me + ' to the AI?', confirmLabel: 'Hand over', message: 'Their GM makes every decision, trades included, until you take it back here.' } : null });
      } else if (b.hasAttribute('data-cm-ad-gen')) {
        var n = Number(nIn.value);
        go(function (c, o) { return C().generateFreeAgents(c, n, o); }, { structural: true, label: 'Generate free agents' });
      } else if (b.hasAttribute('data-cm-ad-regen')) {
        go(function (c, o) { return C().regenerateClass(c, o); }, { structural: true, label: 'Regenerate the ' + DY + ' class',
          confirm: { title: 'Regenerate the ' + DY + ' class?', danger: true, confirmLabel: 'Regenerate', message: 'Every prospect in the class is replaced by a new one; scouting and Big Board rankings start over.' } });
      } else if ((v = b.getAttribute('data-cm-ad-pick'))) {
        pickDialog(save, v, persist, say);
      } else if ((v = b.getAttribute('data-cm-ad-xcancel'))) {
        var fid = v, nm = b.getAttribute('data-name');
        go(function (c, o) { return C().cancelExpansion(c, fid, o); }, { structural: true, label: 'Withdraw the ' + nm,
          confirm: { title: 'Withdraw the ' + nm + '?', danger: true, confirmLabel: 'Withdraw', message: 'The league withdraws its approval: the franchise won’t join, and its place in the expansion draft goes.' } },
          function (r) { return r.warnings && r.warnings.length ? ' Next season can’t start until this is fixed: ' + r.warnings[0] : ''; });
      } else if ((v = b.getAttribute('data-cm-ad-protsave'))) {
        var tid = v, ids = Array.prototype.map.call(box.querySelectorAll('[data-cm-ad-prot]:checked'), function (x) { return x.getAttribute('data-cm-ad-prot'); });
        go(function (c, o) { return C().setExpansionProtection(c, tid, ids, o); }, { structural: true, label: 'Protected list' });
      } else if ((v = b.getAttribute('data-cm-ad-rules'))) {
        var gp = v, lb = b.getAttribute('data-label');
        go(function (c, o) { return C().applyRulesNow(c, gp, o); }, { structural: true, label: 'Apply ' + lb + ' now',
          confirm: { title: 'Apply the ' + lb.toLowerCase() + ' changes now?', confirmLabel: 'Apply now', message: 'They take effect this season instead of next.' } });
      } else if ((v = b.getAttribute('data-cm-ad-cancel'))) {
        var kind = v, pid = b.getAttribute('data-id');
        go(function (c, o) { return C().cancelPending(c, kind, pid, o); }, { label: 'Cancel a pending action' });
      }
    });
    return box;
  }

  window.HDCommissionerUI = { tag: tag, tradesBar: tradesBar, forceTradeDialog: forceTradeDialog, reviewDialog: reviewDialog, financesBar: financesBar, deadMoneyDialog: deadMoneyDialog,
    hardshipDialog: hardshipDialog, signButton: signButton, saveTeam: saveTeam, teamPanel: teamPanel, runAction: runAction, draftBar: draftBar, awardsBar: awardsBar, allStarBar: allStarBar, rigDialog: rigDialog, pickDialog: pickDialog, prospectAction: prospectAction,
    outcomeTag: outcomeTag, outcomeControl: outcomeControl, applyOutcome: applyOutcome, selectBar: selectBar, markCards: markCards, seriesControl: seriesControl,
    settingsSection: settingsSection, editButton: editButton, createButton: createButton, openEditor: openEditor, indicator: indicator, confirm: confirmDialog, CONFIRM_TEXT: CONFIRM_TEXT };
})();
