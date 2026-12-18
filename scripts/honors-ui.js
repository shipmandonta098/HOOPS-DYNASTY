/* ==========================================================================
   HOOPS DYNASTY — Awards › Weekly & Monthly Honors (scripts/honors-ui.js, HDHonorsUI)
   The history of Player of the Week, Player of the Month and Rookie of the Month as
   HDHonors (scripts/honors.js) stored them: only announced, official honors (no
   projections), newest first, filterable by season, award, conference, month and
   week, sortable by any column. Honor Settings edits save.honors.settings. Opening the
   tab never decides anything; deciding periods from before honors were tracked
   happens only when the user asks (backfill).
   Styles: styles/awards.css (.hn-*).

   HDHonorsUI.render(container, save, ctx)   ctx: { replaceSave(next) }
   HDHonorsUI.card(save, honorId)            the article header used by the News Feed (or null)
   HDHonorsUI.playerHistory(save, playerId)  the profile's expandable honors history (or null)
   HDHonorsUI.showSeason(save, Y)            open on season Y next time (League History)
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function H() { return window.HDHonors; }
  function S() { return window.HDSeason; }
  var DASH = '—';
  var state = { saveId: null, year: null, type: '', conf: '', month: '', week: '', sort: null };

  function f1(v) { return v == null ? DASH : v.toFixed(1); }
  function pct(v) { return v == null ? DASH : (v * 100).toFixed(1) + '%'; }
  function findPlayer(save, id) { return [].concat(save.players || [], save.freeAgents || [], save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0] || null; }
  function ident(save, Y, id) { return window.HDSchedule.identity(save, Y, id) || null; }

  function teamCell(save, h) {
    var t = ident(save, h.seasonYear, h.teamId);
    return el('span', { class: 'aw-team', title: h.teamName || (t && t.fullName) || '' }, [t && t.logo ? el('img', { src: t.logo, alt: '', width: '20', height: '20', loading: 'lazy' }) : null,
      el('span', { text: h.teamAbbr || (t && t.abbreviation) || DASH })]);
  }
  function playerCell(save, h) {
    var p = findPlayer(save, h.playerId), t = ident(save, h.seasonYear, h.teamId);
    return el('span', { class: 'hn-who' }, [
      p && p.portrait ? dom.portrait(p.portrait, { className: 'hn-portrait', jersey: t && t.colors ? { primary: t.colors.primary, secondary: t.colors.secondary } : null }) : null,
      el('button', { class: 'aw-name pp-trigger', type: 'button', 'data-player-id': h.playerId, 'data-season': String(h.seasonYear), 'aria-haspopup': 'dialog', text: h.playerName })
    ]);
  }

  // [key, label, title, value(h), sort value(h), text cell?]
  var COLS = [
    ['period', 'Period', 'Award period', function (h) { return h.label; }, function (h) { return h.end; }, true],
    ['type', 'Award', 'Honor', function (h) { return H().label(h.type); }, function (h) { return h.type; }, true],
    ['conf', 'Conference', 'Conference (league-wide honors: —)', function (h) { return h.conferenceName || DASH; }, function (h) { return h.conferenceName || ''; }, true],
    ['player', 'Player', 'Player', null, function (h) { return h.playerName; }, true],
    ['team', 'Team', 'Team at the time', null, function (h) { return h.teamAbbr || ''; }, true],
    ['gp', 'GP', 'Games played in the period', function (h) { return String(h.stats.gp); }, function (h) { return h.stats.gp; }],
    ['rec', 'Team W-L', 'The team’s record in the period (games the player was on the team)', function (h) { return h.stats.w + '-' + h.stats.l; }, function (h) { var n = h.stats.w + h.stats.l; return n ? h.stats.w / n : -1; }],
    ['pts', 'PPG', 'Points per game in the period', function (h) { return f1(h.stats.pts); }, function (h) { return h.stats.pts; }],
    ['reb', 'RPG', 'Rebounds per game in the period', function (h) { return f1(h.stats.reb); }, function (h) { return h.stats.reb; }],
    ['ast', 'APG', 'Assists per game in the period', function (h) { return f1(h.stats.ast); }, function (h) { return h.stats.ast; }],
    ['ts', 'TS%', 'True shooting percentage in the period', function (h) { return pct(h.stats.ts); }, function (h) { return h.stats.ts == null ? -1 : h.stats.ts; }],
    ['gmsc', 'GmSc', 'Average Game Score in the period (overall efficiency)', function (h) { return f1(h.stats.gmsc); }, function (h) { return h.stats.gmsc; }]
  ];

  function table(save, rows) {
    var sort = state.sort;
    if (sort) {
      var col = COLS.filter(function (c) { return c[0] === sort.k; })[0];
      rows = rows.slice().sort(function (a, b) {
        var x = col[4](a), y = col[4](b);
        var d = typeof x === 'string' ? x.localeCompare(y) : x - y;
        return (sort.dir > 0 ? -d : d) || (a.end < b.end ? 1 : a.end > b.end ? -1 : 0);
      });
    }
    var head = COLS.map(function (c) {
      var on = sort && sort.k === c[0];
      return el('th', { scope: 'col', class: c[5] ? 'is-text' : null, title: c[2], 'aria-sort': on ? (sort.dir > 0 ? 'descending' : 'ascending') : 'none' },
        [el('button', { class: 'aw-sort', type: 'button', 'data-hn-sort': c[0], text: c[1] + (on ? (sort.dir > 0 ? ' ▼' : ' ▲') : '') })]);
    });
    var body = rows.map(function (h) {
      return el('tr', { class: 'is-winner', 'data-honor-id': h.id }, COLS.map(function (c) {
        if (c[0] === 'player') return el('th', { scope: 'row', class: 'is-text aw-name-col' }, [playerCell(save, h)]);
        if (c[0] === 'team') return el('td', { class: 'is-text' }, [teamCell(save, h)]);
        if (c[0] === 'type') return el('td', { class: 'is-text' }, [el('span', { class: 'hn-chip', 'data-type': h.type, text: h.type, title: H().label(h.type) })]);
        return el('td', { class: c[5] ? 'is-text' : null, text: c[3](h) });
      }));
    });
    return el('div', { class: 'aw-scroll', tabindex: '0', role: 'region', 'aria-label': 'Weekly and monthly honors (scrolls sideways)' }, [
      el('table', { class: 'aw-table hn-table' }, [el('caption', { class: 'hd-visually-hidden', text: 'Weekly and monthly honors' }),
        el('thead', null, [el('tr', null, head)]), el('tbody', null, body)])
    ]);
  }

  function select(id, label, value, options) {
    var s = el('select', { class: 'hd-select', id: id, 'data-hn-filter': id }, options.map(function (o) {
      return el('option', { value: o[0], selected: o[0] === value ? 'selected' : null, text: o[1] });
    }));
    return el('label', { class: 'hn-field' }, [el('span', { class: 'hd-label', text: label }), s]);
  }

  function render(container, save, ctx) {
    ctx = ctx || {};
    var Hn = H();
    if (state.saveId !== save.id) state = { saveId: save.id, year: null, type: '', conf: '', month: '', week: '', sort: null };
    var root = el('div', { class: 'hn-root' });
    container.appendChild(root);
    draw();

    function draw() {
      root.textContent = '';
      var years = Hn.seasons(save);
      if (state.year == null || years.indexOf(state.year) === -1) state.year = save.calendar.seasonYear;
      var Y = state.year, set = Hn.settings(save);
      var months = Hn.periods(save, Y, 'month'), weeks = Hn.periods(save, Y, 'week');
      var month = months.filter(function (m) { return m.key === state.month; })[0] || null;
      if (!month) state.month = '';
      var weekOpts = weeks.filter(function (w) { return !month || (w.end >= month.start && w.start <= month.end); });
      if (!weekOpts.some(function (w) { return w.key === state.week; })) state.week = '';
      var confs = {};
      ((save.league && save.league.conferences) || []).forEach(function (c) { confs[c.id] = c.name; });
      Hn.list(save, { seasonYear: Y }).forEach(function (h) { if (h.conferenceId && !confs[h.conferenceId]) confs[h.conferenceId] = h.conferenceName; });
      if (state.conf && !confs[state.conf]) state.conf = '';

      var settingsBtn = ctx.replaceSave ? el('button', { class: 'hd-btn is-quiet aw-settings-btn', type: 'button', 'aria-haspopup': 'dialog', 'data-hn-settings': '' }, [dom.icon('settings', 'aw-btn-icon'), el('span', { text: 'Honor Settings' })]) : null;
      root.appendChild(el('div', { class: 'aw-toolbar hn-toolbar' }, [
        select('hn-year', 'Season', String(Y), years.map(function (y) { return [String(y), S().label(y) + (y === save.calendar.seasonYear ? ' (current)' : '')]; })),
        select('hn-type', 'Award', state.type, [['', 'All']].concat(Hn.TYPES.map(function (t) { return [t, Hn.label(t)]; }))),
        select('hn-conf', 'Conference', state.conf, [['', 'All']].concat(Object.keys(confs).map(function (id) { return [id, confs[id]]; }))),
        select('hn-month', 'Month', state.month, [['', 'All']].concat(months.map(function (m) { return [m.key, m.label]; }))),
        select('hn-week', 'Week', state.week, [['', 'All']].concat(weekOpts.map(function (w) { return [w.key, w.label]; }))),
        settingsBtn
      ]));

      // notes
      var notes = [];
      var on = Hn.TYPES.filter(function (t) { return set.enabled[t]; });
      if (!on.length) notes.push('Weekly and monthly honors are turned off in Honor Settings.');
      else notes.push((Hn.byConference(save) ? 'One honor per conference' : 'League-wide honors') + ', announced the day after each period ends. Player of the Week needs ' + set.weekGames +
        ' game' + (set.weekGames === 1 ? '' : 's') + '; monthly honors need ' + Math.round(set.minShare * 100) + '% of the team’s games. Only stats from the period count.');
      var missed = Y === save.calendar.seasonYear ? Hn.missed(save, Y) : 0;
      root.appendChild(el('div', { class: 'aw-notes', role: 'status' }, notes.map(function (n) { return el('p', { class: 'aw-note', text: n }); })));
      if (missed && ctx.replaceSave) {
        root.appendChild(el('div', { class: 'hn-backfill' }, [
          el('p', { class: 'aw-note', text: 'This save began tracking honors on ' + S().formatDate(save.honors.since, 'long') + '. ' + missed + ' earlier period' + (missed === 1 ? '' : 's') +
            ' this season ' + (missed === 1 ? 'has' : 'have') + ' no winners. They can be decided now from the stored box scores of those games.' }),
          el('button', { class: 'hd-btn', type: 'button', 'data-hn-backfill': '', text: 'Decide Earlier Periods' })
        ]));
      }

      var f = { seasonYear: Y, type: state.type || null, conferenceId: state.conf || null };
      var rows = Hn.list(save, f).filter(function (h) {
        if (state.week) return h.periodKey === state.week;                       // a week: its Player of the Week honors
        if (month) return h.type === 'POTW' ? (h.end >= month.start && h.start <= month.end) : h.periodKey === month.key;
        return true;
      });
      var body;
      if (!rows.length) {
        var any = Hn.list(save, { seasonYear: Y }).length;
        body = el('p', { class: 'aw-empty', text: any ? 'No honors match these filters.'
          : Y === save.calendar.seasonYear && (save.calendar.phase === 'regular' || save.calendar.phase === 'preseason') ? 'No honors yet this season: the first Player of the Week is announced the day after opening week ends.'
            : Y === save.calendar.seasonYear ? 'No honors were announced this season.'
            : 'No honors were recorded this season (it was played before they were tracked, or they were turned off).' });
      } else body = table(save, rows);
      root.appendChild(el('section', { class: 'hd-panel aw-race is-final hn-panel', 'aria-labelledby': 'hn-h' }, [
        el('div', { class: 'aw-race-head' }, [el('h2', { class: 'aw-h2', id: 'hn-h', text: 'Weekly & Monthly Honors · ' + S().label(Y) }), el('span', { class: 'aw-code', text: rows.length + ' honor' + (rows.length === 1 ? '' : 's') })]),
        body
      ]));
    }

    root.addEventListener('change', function (e) {
      var s = e.target.closest('[data-hn-filter]');
      if (!s) return;
      var k = s.getAttribute('data-hn-filter');
      if (k === 'hn-year') { state.year = Number(s.value); state.month = ''; state.week = ''; }
      if (k === 'hn-type') state.type = s.value;
      if (k === 'hn-conf') state.conf = s.value;
      if (k === 'hn-month') { state.month = s.value; state.week = ''; }
      if (k === 'hn-week') state.week = s.value;
      draw();
      var again = root.querySelector('#' + k); if (again) again.focus();
    });
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-hn-sort]');
      if (b) {
        var k = b.getAttribute('data-hn-sort'), cur = state.sort;
        state.sort = cur && cur.k === k ? (cur.dir > 0 ? { k: k, dir: -1 } : null) : { k: k, dir: 1 };
        draw();
        var again = root.querySelector('[data-hn-sort="' + k + '"]'); if (again) again.focus();
        return;
      }
      if (e.target.closest('[data-hn-settings]')) { openSettings(); return; }
      if (e.target.closest('[data-hn-backfill]')) {
        var copy = window.HDDynasty.editableCopy(save);
        var added = Hn.backfill(copy, copy.calendar.seasonYear);
        window.HDSaves.update(copy).then(function () {
          save = copy;
          if (ctx.replaceSave) ctx.replaceSave(copy);
          draw();
          var st = root.querySelector('.aw-notes');
          if (st) st.appendChild(el('p', { class: 'aw-note', text: added.length + ' honor' + (added.length === 1 ? '' : 's') + ' decided for the earlier periods.' }));
        });
      }
    });

    function openSettings() {
      var st = Hn.settings(save);
      var status = el('p', { class: 'aw-form-msg', role: 'status' });
      var shareSel = el('select', { class: 'hd-select', name: 'minShare', id: 'hn-share' }, Hn.SHARES.map(function (v) {
        return el('option', { value: String(v), selected: Math.abs(v - st.minShare) < 1e-9 ? 'selected' : null, text: Math.round(v * 100) + '% of the team’s games' + (v === 0.5 ? ' (default)' : '') });
      }));
      var weekSel = el('select', { class: 'hd-select', name: 'weekGames', id: 'hn-week-games' }, [1, 2, 3, 4].map(function (v) {
        return el('option', { value: String(v), selected: v === st.weekGames ? 'selected' : null, text: v + ' game' + (v === 1 ? '' : 's') + (v === 2 ? ' (default)' : '') });
      }));
      var confs = (save.league.conferences || []).length;
      var form = el('form', { method: 'dialog', class: 'aw-form' }, [
        el('h2', { class: 'hd-dialog-title', text: 'Honor Settings' }),
        el('p', { class: 'hd-dialog-text', text: 'Changes apply to periods not yet announced. Honors already announced never change.' }),
        el('fieldset', { class: 'hn-set' }, [el('legend', { class: 'hd-label', text: 'Honors' })].concat(Hn.TYPES.map(function (t) {
          return el('label', { class: 'aw-check' }, [el('input', { type: 'checkbox', name: 'en-' + t, checked: st.enabled[t] ? 'checked' : null }), el('span', { text: Hn.label(t) })]);
        }))),
        el('fieldset', { class: 'hn-set' }, [el('legend', { class: 'hd-label', text: 'Given' }),
          el('label', { class: 'aw-check' }, [el('input', { type: 'radio', name: 'scope', value: 'conference', checked: st.scope === 'conference' ? 'checked' : null }), el('span', { text: 'Per conference' + (confs > 1 ? ' (' + confs + ' conferences)' : ' (the league has one conference: league-wide)') })]),
          el('label', { class: 'aw-check' }, [el('input', { type: 'radio', name: 'scope', value: 'league', checked: st.scope === 'league' ? 'checked' : null }), el('span', { text: 'League-wide' })])]),
        el('label', { class: 'hd-label', for: 'hn-week-games', text: 'Player of the Week: minimum games' }), weekSel,
        el('label', { class: 'hd-label', for: 'hn-share', text: 'Player and Rookie of the Month: minimum participation' }), shareSel,
        el('label', { class: 'aw-check' }, [el('input', { type: 'checkbox', name: 'ticker', checked: st.ticker ? 'checked' : null }), el('span', { text: 'Announce honors in the news ticker' })]),
        status,
        el('div', { class: 'hd-dialog-actions' }, [
          el('button', { class: 'hd-btn', type: 'button', 'data-hn-reset': '', text: 'Restore Defaults' }),
          el('button', { class: 'hd-btn', type: 'button', 'data-hn-close': '', text: 'Cancel' }),
          el('button', { class: 'hd-btn is-primary', type: 'submit', text: 'Save' })
        ])
      ]);
      var d = el('dialog', { class: 'hd-dialog aw-dialog', 'aria-label': 'Honor Settings' }, [form]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); });
      d.addEventListener('click', function (e) {
        if (e.target.closest('[data-hn-close]')) d.close();
        if (e.target.closest('[data-hn-reset]')) {
          var D0 = Hn.DEFAULT_SETTINGS;
          Hn.TYPES.forEach(function (t) { form.elements['en-' + t].checked = D0.enabled[t]; });
          form.querySelector('input[name="scope"][value="' + D0.scope + '"]').checked = true;
          weekSel.value = String(D0.weekGames); shareSel.value = String(D0.minShare); form.elements.ticker.checked = D0.ticker;
        }
      });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var scope = form.querySelector('input[name="scope"]:checked');
        var input = { enabled: {}, scope: scope ? scope.value : 'conference', weekGames: weekSel.value, minShare: shareSel.value, ticker: form.elements.ticker.checked };
        Hn.TYPES.forEach(function (t) { input.enabled[t] = form.elements['en-' + t].checked; });
        var r = Hn.validateSettings(input);
        if (!r.valid) { status.textContent = r.errors[Object.keys(r.errors)[0]]; return; }
        var copy = window.HDDynasty.editableCopy(save);
        Hn.setSettings(copy, r.values);
        window.HDSaves.update(copy).then(function () {
          save = copy;
          if (ctx.replaceSave) ctx.replaceSave(copy);
          d.close();
          draw();
        }).catch(function () { status.textContent = 'The settings couldn’t be saved.'; });
      });
      d.showModal();
    }
  }

  /** A player's profile: every weekly / monthly honor, expandable (Career Accolades), or null. */
  function playerHistory(save, pid) {
    var Hn = H();
    if (!Hn || !save.honors) return null;
    var list = Hn.forPlayer(save, pid);
    if (!list.length) return null;
    var rows = list.map(function (h) {
      return el('tr', null, [
        el('td', { class: 'is-text' }, [el('span', { class: 'hn-chip', title: Hn.label(h.type), text: h.type })]),
        el('td', { class: 'is-text', text: S().label(h.seasonYear) }),
        el('td', { class: 'is-text', text: h.label }),
        el('td', { class: 'is-text', title: h.teamName || '', text: h.teamAbbr || DASH }),
        el('td', { class: 'is-text', text: h.conferenceName || 'League-wide' }),
        el('td', { text: String(h.stats.gp) }),
        el('td', { text: f1(h.stats.pts) }), el('td', { text: f1(h.stats.reb) }), el('td', { text: f1(h.stats.ast) }),
        el('td', { text: pct(h.stats.ts) }), el('td', { text: h.stats.w + '-' + h.stats.l })
      ]);
    });
    var head = [['Award', 'Honor'], ['Season', 'Season'], ['Period', 'Award period'], ['Team', 'Franchise at the time'], ['Conf', 'Conference'], ['GP', 'Games played'],
      ['PPG', 'Points per game'], ['RPG', 'Rebounds per game'], ['APG', 'Assists per game'], ['TS%', 'True shooting'], ['W-L', 'Team record in the period']];
    return el('details', { class: 'hn-history' }, [
      el('summary', { class: 'hn-history-sum', text: 'Weekly & Monthly Honors history (' + list.length + ')' }),
      el('div', { class: 'aw-scroll', tabindex: '0', role: 'region', 'aria-label': 'Weekly and monthly honors history (scrolls sideways)' }, [
        el('table', { class: 'aw-table hn-hist-table' }, [
          el('caption', { class: 'hd-visually-hidden', text: 'Weekly and monthly honors, newest first' }),
          el('thead', null, [el('tr', null, head.map(function (x, i) { return el('th', { scope: 'col', class: i < 5 ? 'is-text' : null, title: x[1] }, [el('span', { text: x[0] })]); }))]),
          el('tbody', null, rows)
        ])
      ])
    ]);
  }

  /** Opens the honors sub-tab on season Y next time it renders (League History links). */
  function showSeason(save, Y) { state = { saveId: save.id, year: Y, type: '', conf: '', month: '', week: '', sort: null }; }

  /** The News Feed article header for an honor story: portrait, logo, award, conference, period, announcement. */
  function card(save, honorId) {
    var Hn = H();
    if (!Hn || !save.honors) return null;
    var h = save.honors.items.filter(function (x) { return x.id === honorId; })[0];
    if (!h) return null;
    var t = ident(save, h.seasonYear, h.teamId), p = findPlayer(save, h.playerId);
    return el('div', { class: 'hn-card' }, [
      p && p.portrait ? dom.portrait(p.portrait, { className: 'hn-card-portrait', jersey: t && t.colors ? { primary: t.colors.primary, secondary: t.colors.secondary } : null }) : null,
      el('div', { class: 'hn-card-main' }, [
        el('span', { class: 'hn-card-award', text: (h.conferenceName ? h.conferenceName + ' ' : '') + Hn.label(h.type) }),
        el('span', { class: 'hn-card-meta', text: h.label + ' · announced ' + S().formatDate(h.announced, 'medium') }),
        el('span', { class: 'hn-card-line', text: f1(h.stats.pts) + ' PPG · ' + f1(h.stats.reb) + ' RPG · ' + f1(h.stats.ast) + ' APG · ' + pct(h.stats.ts) + ' TS · team ' + h.stats.w + '-' + h.stats.l })
      ]),
      t && t.logo ? el('img', { class: 'hn-card-logo', src: t.logo, alt: h.teamName || '', width: '40', height: '40', loading: 'lazy' }) : null
    ]);
  }

  window.HDHonorsUI = { render: render, card: card, playerHistory: playerHistory, showSeason: showSeason };
})();
