/* ==========================================================================
   HOOPS DYNASTY — Watch List section + the Watch List star (scripts/watchlist-ui.js)
   Model: scripts/watchlist.js (HDWatchList). Styles: styles/watchlist.css.

   The star (star(kind, id, name)): an outlined star when not watched, a filled
   gold one when watched. Any screen can place one next to a player or team; a
   click toggles it right there (no navigation), saves, and updates every star
   for that player or team on the page. The shell wires it once (configure):
   the live save, and a callback to refresh the nav badge.

   The section: overview counters, then sub-tabs
     Players            the watched players' table (sortable; category / label filter;
                        retired players archived below), and a Manage panel for the
                        selected one: categories, custom labels, note, mute, remove,
                        "when added vs now", Explore Trade / View Profile
     Teams              the watched teams' table and the same Manage panel
     Activity & Alerts  newest first; category / players-teams / unread filters,
                        mark read / unread, mark all read, mute the source, remove
   Every value comes from the model; anything the game doesn't track shows "—".
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function W() { return window.HDWatchList; }
  function Sn() { return window.HDSeason; }
  var STAR = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.4l2.3 4.8 5.2.7-3.8 3.6.9 5.2L10 14.2l-4.6 2.5.9-5.2-3.8-3.6 5.2-.7Z"/></svg>';
  var TABS = [['players', 'Players'], ['teams', 'Teams'], ['alerts', 'Activity & Alerts']];
  var PAGE = 50;

  /* --- the star ---------------------------------------------------------------------------------- */

  var hooks = { save: function () { return null; }, changed: function () {} };
  var section = null;      // { redraw } while the Watch List section is on screen

  function starLabel(on, name) { return (on ? 'Remove ' : 'Add ') + (name || 'this') + (on ? ' from' : ' to') + ' the Watch List'; }
  function star(kind, id, name, opts) {
    opts = opts || {};
    var save = hooks.save(), on = !!(save && W().isWatched(save, kind, id));
    return el('button', { class: 'wt-star' + (opts.className ? ' ' + opts.className : ''), type: 'button', 'data-watch-kind': kind, 'data-watch-id': id,
      'data-watch-name': name || '', 'aria-pressed': String(on), 'aria-label': starLabel(on, name), title: starLabel(on, name), html: STAR });
  }
  /** A name element with its star beside it (same line). */
  function withStar(kind, id, name, node) { return el('span', { class: 'wt-with-star' }, [node, star(kind, id, name)]); }
  function syncStars(kind, id) {
    var save = hooks.save(), on = !!(save && W().isWatched(save, kind, id));
    document.querySelectorAll('.wt-star[data-watch-kind="' + kind + '"]').forEach(function (b) {
      if (b.getAttribute('data-watch-id') !== id) return;
      var nm = b.getAttribute('data-watch-name');
      b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', starLabel(on, nm)); b.title = starLabel(on, nm);
    });
  }
  // Saves the live save after fn(save) changed it. -> Promise<boolean>
  function persist(fn) {
    var save = hooks.save();
    if (!save) return Promise.resolve(false);
    var before = JSON.stringify(save.watchlist || null);
    var r = fn(save);
    if (r === false) return Promise.resolve(false);
    return window.HDSaves.update(save).then(function () { hooks.changed(); return true; })
      .catch(function () { save.watchlist = JSON.parse(before); hooks.changed(); window.alert('The Watch List couldn’t be saved.'); return false; });
  }
  function onStar(e) {
    var b = e.target.closest && e.target.closest('.wt-star[data-watch-kind][data-watch-id]');
    if (!b || !hooks.save()) return;
    e.preventDefault(); e.stopPropagation();
    var kind = b.getAttribute('data-watch-kind'), id = b.getAttribute('data-watch-id');
    persist(function (save) { W().ensure(save); W().toggle(save, kind, id); }).then(function () {
      syncStars(kind, id);
      if (section && section.root.isConnected) section.redraw();
    });
  }
  function configure(o) {
    if (o.save) hooks.save = o.save;
    if (o.changed) hooks.changed = o.changed;
    if (!configure.done) { document.addEventListener('click', onStar, true); configure.done = true; }
  }

  /* --- formatting -------------------------------------------------------------------------------- */

  function dash(v) { return v == null || v === '' ? '—' : String(v); }
  function d1(v) { return v == null || !isFinite(v) ? '—' : v.toFixed(1); }
  function pct(v) { return v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%'; }
  function signed(v) { return v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1); }
  function money(v) { return v == null ? '—' : window.HDFinance.money(v); }
  function date(iso) { return iso ? Sn().formatDate(iso) : '—'; }
  function seasonLabel(y) { return y == null ? '—' : Sn().label(y); }
  function teamOf(save, id) { return id ? (save.teams || []).filter(function (t) { return t.id === id; })[0] || null : null; }
  function rating(v) { return v == null ? el('td', { text: '—' }) : el('td', null, [window.HDRatings.el(v)]); }
  function teamBadge(t) {
    if (!t) return el('span', { class: 'st-muted', text: '—' });
    return el('span', { class: 'st-team', title: t.city + ' ' + t.name }, [
      t.logo ? el('img', { src: t.logo, alt: '', width: '20', height: '20', loading: 'lazy' }) : null, el('span', { class: 'st-abbr', text: t.abbreviation })
    ]);
  }
  function catLabel(kind, id) {
    var list = kind === 'team' ? W().TEAM_CATEGORIES : W().PLAYER_CATEGORIES;
    var c = list.filter(function (x) { return x.id === id; })[0];
    return c ? c.label : id;
  }
  var STATUS_TONE = { request: 'is-hot', block: 'is-hot', opportunity: 'is-maybe', ineligible: 'is-off', untouchable: 'is-off' };
  // compare-row values
  function cmpValue(key, v) {
    if (v == null) return '—';
    if (key === 'salary' || key === 'payroll') return money(v);
    if (key === 'ppg' || key === 'rpg' || key === 'apg') return d1(v);
    if (key === 'tradeStatus') return W().TRADE_STATUS[v] || v;
    if (key === 'direction') return { contending: 'Contending', rebuilding: 'Rebuilding', middle: 'Middle of the pack' }[v] || v;
    if (key === 'power' || key === 'confRank') return '#' + v;
    return String(v);
  }

  var state = null;
  function defaults(save) {
    return { saveId: save.id, tab: 'players', filter: '', sort: { key: 'added', dir: 'desc' }, tsort: { key: 'added', dir: 'desc' },
      selected: null, alerts: { category: 'all', kind: '', unread: false, shown: PAGE } };
  }

  /* --- the section ------------------------------------------------------------------------------- */

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = defaults(save);
    var root = el('div', { class: 'wt-root' });
    container.appendChild(root);
    var msgHost = null;
    section = { root: root, redraw: function () { draw(); } };
    function live() { return hooks.save() || save; }
    function say(t) { if (msgHost) msgHost.textContent = t || ''; }
    function commit(fn, msg, keepFocus) {
      return persist(fn).then(function (ok) { if (ok && msg) say(msg); draw(keepFocus); return ok; });
    }

    function draw(focusSel) {
      var s = live();
      W().ensure(s);
      var keep = msgHost ? msgHost.textContent : '';
      root.textContent = '';
      var team = window.HDDynasty.userTeam(s);
      root.appendChild(el('header', { class: 'gs-section-head' }, [
        el('p', { class: 'hd-eyebrow', text: team.fullName + ' · ' + s.calendar.seasonLabel }),
        el('h1', { class: 'gs-section-title', tabindex: '-1', text: 'Watch List' }),
        el('p', { class: 'gs-section-sub', text: 'The players and teams your front office is following: why, how they’ve changed since you started watching, and every real development about them.' })
      ]));
      root.appendChild(overviewPanel(s));
      root.appendChild(el('div', { class: 'sc-tabs wt-tabs', role: 'tablist', 'aria-label': 'Watch List' }, TABS.map(function (t) {
        var n = t[0] === 'alerts' ? W().unreadCount(s) : 0;
        return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === t[0]), 'data-wt-tab': t[0] }, [
          el('span', { text: t[1] }), n ? el('span', { class: 'wt-tab-count', 'aria-label': n + ' unread', text: String(n) }) : null
        ]);
      })));
      msgHost = el('p', { class: 'wt-msg', role: 'status', 'aria-live': 'polite', text: keep });
      root.appendChild(msgHost);
      var view = state.tab === 'teams' ? teamsView(s) : state.tab === 'alerts' ? alertsView(s) : playersView(s);
      view.forEach(function (n) { if (n) root.appendChild(n); });
      if (focusSel) { var f = root.querySelector(focusSel); if (f) f.focus(); }
    }

    function overviewPanel(s) {
      var o = W().overview(s);
      function stat(lbl, v, tab, sub) {
        return el('button', { class: 'wt-stat', type: 'button', 'data-wt-tab': tab }, [
          el('span', { class: 'wt-stat-label', text: lbl }), el('strong', { class: 'wt-stat-value', text: String(v) }), sub ? el('span', { class: 'wt-stat-sub', text: sub }) : null
        ]);
      }
      return el('section', { class: 'wt-stats', 'aria-label': 'Watch List at a glance' }, [
        stat('Watched players', o.players, 'players', o.archived ? o.archived + ' retired (archived)' : null),
        stat('Watched teams', o.teams, 'teams'),
        stat('Unread alerts', o.unread, 'alerts'),
        stat('Trade targets', o.tradeTargets, 'players', 'Tagged Trade Target'),
        stat('Upcoming free agents', o.upcomingFA, 'players', 'Free agents next offseason')
      ]);
    }

    /* --- shared table bits ---------------------------------------------------------------------- */
    function sortHead(cols, sort, attr) {
      return el('tr', null, cols.map(function (c) {
        if (!c.key) return el('th', { scope: 'col', class: c.cls || null, text: c.label });
        var on = sort.key === c.key, ba = { class: 'st-sort', type: 'button', title: c.title || null };
        ba[attr] = c.key;
        return el('th', { scope: 'col', class: c.cls || null, 'aria-sort': on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : null }, [
          el('button', ba, [el('span', { text: c.label }), on ? el('span', { class: 'st-sort-dir', 'aria-hidden': 'true', text: sort.dir === 'asc' ? '▲' : '▼' }) : null])
        ]);
      }));
    }
    function cmp(a, b, dir) {
      if (a == null && b == null) return 0;
      if (a == null) return 1;
      if (b == null) return -1;
      var c = typeof a === 'string' ? a.localeCompare(b) : a - b;
      return dir === 'asc' ? c : -c;
    }
    function scroll(label, table) { return el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': label }, [table]); }
    function chips(kind, e) {
      var list = (e.categories || []).map(function (c) { return el('span', { class: 'wt-chip', text: catLabel(kind, c) }); })
        .concat((e.labels || []).map(function (l) { return el('span', { class: 'wt-chip is-custom', text: l }); }));
      return list.length ? el('span', { class: 'wt-chips' }, list) : el('span', { class: 'st-muted', text: '—' });
    }
    function latestCell(a) {
      return el('td', { class: 'st-col-text wt-col-latest' }, a ? [el('span', { class: 'wt-latest', title: a.detail, text: a.headline.replace(/^[^:]+: /, '') }), el('span', { class: 'wt-sub', text: date(a.date) })] : [el('span', { class: 'st-muted', text: '—' })]);
    }
    function filterOptions(s, kind) {
      var cats = (kind === 'team' ? W().TEAM_CATEGORIES : W().PLAYER_CATEGORIES).map(function (c) { return ['cat:' + c.id, c.label]; });
      var labels = s.watchlist.labels.map(function (l) { return ['label:' + l, 'Label: ' + l]; });
      return [['', 'All categories']].concat(cats, labels, [['muted', 'Muted']]);
    }
    function passes(e) {
      var f = state.filter;
      if (!f) return true;
      if (f === 'muted') return !!e.muted;
      if (f.indexOf('cat:') === 0) return e.categories.indexOf(f.slice(4)) !== -1;
      if (f.indexOf('label:') === 0) return e.labels.indexOf(f.slice(6)) !== -1;
      return true;
    }
    function filterBar(s, kind, count) {
      var opts = filterOptions(s, kind);
      if (!opts.some(function (o) { return o[0] === state.filter; })) state.filter = '';
      return el('div', { class: 'st-filters wt-filters' }, [
        el('div', { class: 'hd-field st-field' }, [
          el('label', { class: 'hd-label', for: 'wt-filter', text: 'Show' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'wt-filter', 'data-wt-filter': '1' }, opts.map(function (o) {
            return el('option', { value: o[0], text: o[1], selected: o[0] === state.filter });
          }))])
        ]),
        el('p', { class: 'st-count', text: count })
      ]);
    }

    /* --- Players ------------------------------------------------------------------------------- */
    var PCOLS = [
      { label: '', cls: 'wt-col-star' },
      { key: 'name', label: 'Player', cls: 'st-col-id wt-col-name' }, { key: 'team', label: 'TEAM', cls: 'st-col-text' }, { key: 'pos', label: 'POS', cls: 'st-col-text' },
      { key: 'age', label: 'AGE' }, { key: 'ovr', label: 'OVR' }, { key: 'pot', label: 'POT' }, { key: 'gp', label: 'GP' }, { key: 'mpg', label: 'MPG' },
      { key: 'ppg', label: 'PPG' }, { key: 'rpg', label: 'RPG' }, { key: 'apg', label: 'APG' },
      { key: 'ts', label: 'TS%', title: 'True shooting percentage' }, { key: 'per', label: 'PER', title: 'Player efficiency rating' }, { key: 'bpm', label: 'BPM', title: 'Box plus/minus' },
      { key: 'salary', label: 'SALARY' }, { key: 'exp', label: 'THRU', cls: 'st-col-text', title: 'Last season of the contract' },
      { key: 'fa', label: 'FREE AGENCY', cls: 'st-col-text' }, { key: 'morale', label: 'MORALE' }, { label: 'INJURY', cls: 'st-col-text' },
      { key: 'status', label: 'TRADE STATUS', cls: 'st-col-text' }, { label: 'CATEGORIES', cls: 'st-col-text' }, { label: 'LATEST', cls: 'st-col-text' },
      { key: 'added', label: 'ADDED', cls: 'st-col-text' }, { label: '', cls: 'st-col-text' }
    ];
    function pSortVal(r, k) {
      var st = r.stats || {}, c = r.contract || {};
      switch (k) {
        case 'name': return r.player ? r.player.lastName + ' ' + r.player.firstName : r.name;
        case 'team': return r.teamAbbr || null; case 'pos': return r.position; case 'age': return r.age; case 'ovr': return r.ovr; case 'pot': return r.pot;
        case 'gp': return st.gp == null ? null : st.gp; case 'mpg': return st.mpg; case 'ppg': return st.ppg; case 'rpg': return st.rpg; case 'apg': return st.apg;
        case 'ts': return st.ts; case 'per': return st.per; case 'bpm': return st.bpm; case 'salary': return c.salary == null ? null : c.salary;
        case 'exp': return c.lastSeason == null ? null : c.lastSeason; case 'fa': return c.faYear == null ? null : c.faYear;
        case 'morale': return r.morale ? r.morale.value : null; case 'status': return r.tradeLabel || null; case 'added': return r.entry ? r.entry.added : null;
      }
      return null;
    }
    function playerRowEl(s, r, i) {
      var e = r.entry, p = r.player, st = r.stats || {}, c = r.contract, t = teamOf(s, r.teamId);
      var nameCell = el('th', { scope: 'row', class: 'st-col-id wt-col-name' }, [
        el('span', { class: 'wt-id' }, [
          p ? dom.portrait(p.portrait, { className: 'wt-portrait' }) : null,
          el('span', { class: 'wt-id-text' }, [
            p ? el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': r.id, 'aria-haspopup': 'dialog', title: r.name }, [el('span', { class: 'st-name', text: r.name })])
              : el('span', { class: 'st-name', text: r.name }),
            el('span', { class: 'wt-sub', text: r.where === 'prospect' ? 'Draft prospect · scouted ratings' : r.where === 'free-agent' ? 'Free agent' : r.where === 'retired' ? 'Retired' : (e.muted ? 'Muted' : '') })
          ])
        ])
      ]);
      var inj = r.injury;
      return el('tr', { class: (i % 2 ? 'is-alt' : '') + (state.selected === 'player:' + r.id ? ' is-selected' : '') + (r.teamId && r.teamId === s.userTeamId ? ' is-user' : '') }, [
        el('td', { class: 'wt-col-star' }, [star('player', r.id, r.name)]),
        nameCell,
        el('td', { class: 'st-col-text' }, [teamBadge(t)]), el('td', { class: 'st-col-text', text: dash(r.position) }),
        el('td', { text: dash(r.age) }), rating(r.ovr), rating(r.pot),
        el('td', { text: st.gp == null ? '—' : String(st.gp) }), el('td', { text: d1(st.mpg) }), el('td', { text: d1(st.ppg) }), el('td', { text: d1(st.rpg) }), el('td', { text: d1(st.apg) }),
        el('td', { text: pct(st.ts) }), el('td', { text: d1(st.per) }), el('td', { text: signed(st.bpm) }),
        el('td', { text: c ? money(c.salary) : '—' }), el('td', { class: 'st-col-text', text: c && c.lastSeason != null ? seasonLabel(c.lastSeason) : '—' }),
        el('td', { class: 'st-col-text', text: c ? (c.faStatus || '—') + ' ' + c.faYear + (c.options && c.options.length ? ' (option)' : '') : '—' }),
        el('td', { title: r.morale ? r.morale.mood : null, text: r.morale ? String(r.morale.value) : '—' }),
        el('td', { class: 'st-col-text' + (inj ? ' wt-hurt' : ''), title: inj ? inj.text + ' · back ' + date(inj.returnDate) : null, text: inj ? (inj.seasonEnding ? 'Out for season' : 'Out · ' + date(inj.returnDate)) : '—' }),
        el('td', { class: 'st-col-text' }, [el('span', { class: 'wt-status ' + (STATUS_TONE[r.tradeStatus] || ''), title: r.issue ? r.issue.text : r.tradeStatus === 'opportunity' ? 'Analysis, not a confirmed availability' : null, text: r.tradeLabel })]),
        el('td', { class: 'st-col-text' }, [chips('player', e)]),
        latestCell(r.latest),
        el('td', { class: 'st-col-text', text: date(e.added) }),
        el('td', { class: 'st-col-text' }, [el('button', { class: 'hd-btn wt-sm', type: 'button', 'data-wt-manage': 'player:' + r.id, 'aria-label': 'Manage ' + r.name, text: 'Manage' })])
      ]);
    }
    function playersView(s) {
      var w = s.watchlist, ids = Object.keys(w.players);
      if (!ids.length) return [emptyPanel('No players on your Watch List yet', 'Tap the star next to any player — on a roster, in Free Agents, the Trade Finder, the Draft board, stat leaders, award races, the injury report or a player profile — to follow him here.')];
      var rows = ids.map(function (id) { return W().playerRow(s, id); });
      var activeRows = rows.filter(function (r) { return !r.entry.archived && passes(r.entry); });
      var retired = rows.filter(function (r) { return r.entry.archived && passes(r.entry); });
      var sort = state.sort;
      activeRows.sort(function (a, b) { return cmp(pSortVal(a, sort.key), pSortVal(b, sort.key), sort.dir) || a.name.localeCompare(b.name); });
      var out = [filterBar(s, 'player', activeRows.length + (activeRows.length === 1 ? ' player' : ' players'))];
      out.push(activeRows.length ? scroll('Watched players', el('table', { class: 'st-table wt-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Watched players' }),
        el('thead', null, [sortHead(PCOLS, sort, 'data-wt-sort')]), el('tbody', null, activeRows.map(function (r, i) { return playerRowEl(s, r, i); }))
      ])) : el('p', { class: 'st-muted', text: 'No watched players match this filter.' }));
      if (retired.length) out.push(el('details', { class: 'wt-archive' }, [
        el('summary', { text: 'Retired players (' + retired.length + ')' }),
        el('ul', { class: 'wt-archive-list' }, retired.map(function (r) {
          return el('li', null, [star('player', r.id, r.name), r.player ? el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': r.id, 'aria-haspopup': 'dialog', text: r.name }) : el('span', { text: r.name }),
            el('span', { class: 'wt-sub', text: ' · retired ' + date(r.entry.archived) + ' · watched since ' + date(r.entry.added) })]);
        }))
      ]));
      var sel = selectedEntry(s);
      if (sel && sel.kind === 'player') out.push(managePanel(s, sel));
      return out;
    }

    /* --- Teams --------------------------------------------------------------------------------- */
    var TCOLS = [
      { label: '', cls: 'wt-col-star' }, { key: 'name', label: 'Team', cls: 'st-col-id wt-col-name' }, { key: 'w', label: 'W-L', cls: 'st-col-text' },
      { key: 'conf', label: 'CONF', title: 'Conference standing' }, { label: 'L10', cls: 'st-col-text' }, { label: 'STRK', cls: 'st-col-text' },
      { key: 'power', label: 'POWER', title: 'Power ranking' }, { key: 'ortg', label: 'ORTG' }, { key: 'drtg', label: 'DRTG' }, { key: 'net', label: 'NET' }, { key: 'pace', label: 'PACE' },
      { key: 'ovr', label: 'OVR', title: 'Team overall' }, { key: 'payroll', label: 'PAYROLL' }, { key: 'space', label: 'CAP SPACE' },
      { key: 'dir', label: 'DIRECTION', cls: 'st-col-text', title: 'The team’s official direction (its GM’s strategy)' },
      { label: 'CATEGORIES', cls: 'st-col-text' }, { label: 'LATEST', cls: 'st-col-text' }, { key: 'added', label: 'ADDED', cls: 'st-col-text' }, { label: '', cls: 'st-col-text' }
    ];
    function tSortVal(r, k) {
      switch (k) {
        case 'name': return r.name; case 'w': return r.w == null ? null : r.w - r.l; case 'conf': return r.confRank == null ? null : -r.confRank;
        case 'power': return r.power == null ? null : -r.power; case 'ortg': return r.ortg; case 'drtg': return r.drtg == null ? null : -r.drtg;
        case 'net': return r.net; case 'pace': return r.pace; case 'ovr': return r.ovr; case 'payroll': return r.payroll; case 'space': return r.capSpace;
        case 'dir': return r.directionLabel || null; case 'added': return r.entry ? r.entry.added : null;
      }
      return null;
    }
    function teamsView(s) {
      var w = s.watchlist, ids = Object.keys(w.teams);
      if (!ids.length) return [emptyPanel('No teams on your Watch List yet', 'Tap the star next to a team — in Standings, a team’s roster page, Team History or League → Teams — to follow it here.')];
      var memo = { standings: W().standingsOf(s, s.calendar.seasonYear), power: W().powerOf(s), ratings: W().ratingsOf(s) };
      var rows = ids.map(function (id) { return W().teamRow(s, id, memo); }).filter(function (r) { return passes(r.entry); });
      var sort = state.tsort;
      rows.sort(function (a, b) { return cmp(tSortVal(a, sort.key), tSortVal(b, sort.key), sort.dir) || a.name.localeCompare(b.name); });
      var out = [filterBar(s, 'team', rows.length + (rows.length === 1 ? ' team' : ' teams'))];
      out.push(rows.length ? scroll('Watched teams', el('table', { class: 'st-table wt-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Watched teams' }),
        el('thead', null, [sortHead(TCOLS, sort, 'data-wt-tsort')]),
        el('tbody', null, rows.map(function (r, i) {
          if (r.missing) return el('tr', null, [el('td', { class: 'wt-col-star' }, [star('team', r.id, r.name)]), el('th', { scope: 'row', class: 'st-col-id', text: r.name }), el('td', { colspan: String(TCOLS.length - 2), class: 'st-col-text st-muted', text: 'No longer in the league.' })]);
          var t = r.team;
          return el('tr', { class: (i % 2 ? 'is-alt' : '') + (r.user ? ' is-user' : '') + (state.selected === 'team:' + r.id ? ' is-selected' : '') }, [
            el('td', { class: 'wt-col-star' }, [star('team', r.id, r.name)]),
            el('th', { scope: 'row', class: 'st-col-id wt-col-name' }, [el('span', { class: 'wt-id' }, [
              t.logo ? el('img', { class: 'wt-logo', src: t.logo, alt: '', width: '28', height: '28', loading: 'lazy' }) : null,
              el('span', { class: 'wt-id-text' }, [el('button', { class: 'st-player', type: 'button', 'data-wt-team': r.id, text: r.name }), r.entry.muted ? el('span', { class: 'wt-sub', text: 'Muted' }) : null])
            ])]),
            el('td', { class: 'st-col-text', text: r.w == null ? '—' : r.w + '-' + r.l }), el('td', { text: r.confRank == null ? '—' : '#' + r.confRank }),
            el('td', { class: 'st-col-text', text: dash(r.l10) }), el('td', { class: 'st-col-text', text: dash(r.streak) }), el('td', { text: r.power == null ? '—' : '#' + r.power }),
            el('td', { text: d1(r.ortg) }), el('td', { text: d1(r.drtg) }), el('td', { text: signed(r.net) }), el('td', { text: d1(r.pace) }),
            rating(r.ovr), el('td', { text: money(r.payroll) }), el('td', { class: r.capSpace != null && r.capSpace < 0 ? 'wt-neg' : null, text: money(r.capSpace) }),
            el('td', { class: 'st-col-text', text: r.user ? 'Your team' : dash(r.directionLabel) }),
            el('td', { class: 'st-col-text' }, [chips('team', r.entry)]), latestCell(r.latest), el('td', { class: 'st-col-text', text: date(r.entry.added) }),
            el('td', { class: 'st-col-text' }, [el('button', { class: 'hd-btn wt-sm', type: 'button', 'data-wt-manage': 'team:' + r.id, 'aria-label': 'Manage ' + r.name, text: 'Manage' })])
          ]);
        }))
      ])) : el('p', { class: 'st-muted', text: 'No watched teams match this filter.' }));
      var sel = selectedEntry(s);
      if (sel && sel.kind === 'team') out.push(managePanel(s, sel));
      return out;
    }

    /* --- Manage (categories, labels, note, mute, remove, then vs now) --------------------------- */
    function selectedEntry(s) {
      if (!state.selected) return null;
      var i = state.selected.indexOf(':'), kind = state.selected.slice(0, i), id = state.selected.slice(i + 1);
      var e = (kind === 'team' ? s.watchlist.teams : s.watchlist.players)[id];
      if (!e) { state.selected = null; return null; }
      return { kind: kind, id: id, entry: e };
    }
    function managePanel(s, sel) {
      var kind = sel.kind, id = sel.id, e = sel.entry;
      var name = kind === 'player' ? W().playerRow(s, id).name : W().teamRow(s, id).name;
      var cats = kind === 'team' ? W().TEAM_CATEGORIES : W().PLAYER_CATEGORIES;
      var rows = W().compare(s, kind, id);
      var actions = [];
      if (kind === 'player') {
        var pr = W().playerRow(s, id);
        if (pr.player && pr.teamId && pr.teamId !== s.userTeamId && pr.where === 'roster') actions.push(el('button', { class: 'hd-btn', type: 'button', 'data-wt-explore': id, disabled: pr.tradeStatus === 'ineligible' ? true : null,
          title: pr.tradeStatus === 'ineligible' && pr.issue ? pr.issue.text : null, text: 'Explore Trade' }));
        if (pr.player) actions.push(el('button', { class: 'hd-btn', type: 'button', 'data-player-id': id, 'aria-haspopup': 'dialog', text: 'View Profile & Contract' }));
      } else actions.push(el('button', { class: 'hd-btn', type: 'button', 'data-wt-team': id, text: 'View Roster' }));
      actions.push(el('button', { class: 'hd-btn', type: 'button', 'data-wt-mute': state.selected, 'aria-pressed': String(!!e.muted), text: e.muted ? 'Unmute alerts' : 'Mute alerts' }));
      actions.push(el('button', { class: 'hd-btn is-danger', type: 'button', 'data-wt-remove': state.selected, text: 'Remove from Watch List' }));
      return el('section', { class: 'hd-panel wt-manage', 'aria-labelledby': 'wt-manage-title' }, [
        el('div', { class: 'wt-manage-head' }, [
          el('h2', { class: 'wt-manage-title', id: 'wt-manage-title', tabindex: '-1', text: name }),
          el('p', { class: 'wt-sub', text: 'Watching since ' + date(e.added) + (e.muted ? ' · alerts muted' : '') }),
          el('button', { class: 'hd-btn wt-sm wt-close', type: 'button', 'data-wt-manage': '', text: 'Close' })
        ]),
        el('fieldset', { class: 'wt-fieldset' }, [
          el('legend', { class: 'hd-eyebrow', text: 'Categories' }),
          el('div', { class: 'wt-cat-grid' }, cats.map(function (c) {
            var on = e.categories.indexOf(c.id) !== -1;
            return el('button', { class: 'wt-toggle' + (on ? ' is-on' : ''), type: 'button', 'aria-pressed': String(on), 'data-wt-cat': c.id, text: c.label });
          }))
        ]),
        el('fieldset', { class: 'wt-fieldset' }, [
          el('legend', { class: 'hd-eyebrow', text: 'Your labels' }),
          el('div', { class: 'wt-cat-grid' }, e.labels.map(function (l) {
            return el('span', { class: 'wt-chip is-custom' }, [el('span', { text: l }), el('button', { class: 'wt-chip-x', type: 'button', 'data-wt-unlabel': l, 'aria-label': 'Remove label ' + l, text: '×' })]);
          }).concat(s.watchlist.labels.filter(function (l) { return e.labels.indexOf(l) === -1; }).map(function (l) {
            return el('button', { class: 'wt-toggle', type: 'button', 'data-wt-label': l, 'aria-label': 'Add label ' + l, text: '+ ' + l });
          }))),
          el('form', { class: 'wt-inline-form', 'data-wt-newlabel': '1' }, [
            el('label', { class: 'hd-visually-hidden', for: 'wt-label-input', text: 'New label' }),
            el('input', { class: 'hd-input', id: 'wt-label-input', type: 'text', maxlength: String(W().CONFIG.maxLabel), placeholder: 'New label (e.g. Deadline target)' }),
            el('button', { class: 'hd-btn', type: 'submit', text: 'Add label' })
          ])
        ]),
        el('form', { class: 'wt-note-form', 'data-wt-note': '1' }, [
          el('label', { class: 'hd-eyebrow', for: 'wt-note', text: 'Notes' }),
          el('textarea', { class: 'hd-input wt-note', id: 'wt-note', rows: '3', maxlength: String(W().CONFIG.maxNote), text: e.note }),
          el('div', { class: 'wt-note-foot' }, [
            el('span', { class: 'wt-sub', text: e.notedAt ? 'Last edited ' + date(e.notedAt) : 'Private to your front office.' }),
            el('button', { class: 'hd-btn', type: 'submit', text: 'Save note' })
          ])
        ]),
        rows.length ? el('div', { class: 'wt-compare' }, [
          el('h3', { class: 'hd-eyebrow', text: 'When added (' + date(e.snap && e.snap.date) + ') vs now' }),
          el('table', { class: 'st-table wt-compare-table' }, [
            el('thead', null, [el('tr', null, [el('th', { scope: 'col', class: 'st-col-text', text: '' }), el('th', { scope: 'col', text: 'WHEN ADDED' }), el('th', { scope: 'col', text: 'NOW' })])]),
            el('tbody', null, rows.map(function (r) {
              var changed = cmpValue(r.key, r.then) !== cmpValue(r.key, r.now);
              return el('tr', { class: changed ? 'is-changed' : null }, [el('th', { scope: 'row', class: 'st-col-text', text: r.label }), el('td', { text: cmpValue(r.key, r.then) }), el('td', { text: cmpValue(r.key, r.now) })]);
            }))
          ])
        ]) : el('p', { class: 'st-muted', text: 'No comparison available (not in the league any more).' }),
        el('div', { class: 'wt-actions' }, actions)
      ]);
    }

    /* --- Activity & Alerts --------------------------------------------------------------------- */
    function alertsView(s) {
      var f = state.alerts;
      var list = W().alerts(s, { category: f.category, kind: f.kind || null, unread: f.unread });
      var total = s.watchlist.alerts.length, unread = W().unreadCount(s);
      var out = [el('div', { class: 'st-filters wt-filters' }, [
        el('div', { class: 'hd-field st-field' }, [
          el('label', { class: 'hd-label', for: 'wt-acat', text: 'Category' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'wt-acat', 'data-wt-aset': 'category' }, W().ALERT_CATEGORIES.map(function (c) { return el('option', { value: c.id, text: c.label, selected: c.id === f.category }); }))])
        ]),
        el('div', { class: 'hd-field st-field' }, [
          el('label', { class: 'hd-label', for: 'wt-akind', text: 'About' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'wt-akind', 'data-wt-aset': 'kind' }, [['', 'Players & teams'], ['player', 'Players'], ['team', 'Teams']].map(function (o) { return el('option', { value: o[0], text: o[1], selected: o[0] === f.kind }); }))])
        ]),
        el('label', { class: 'wt-check' }, [el('input', { type: 'checkbox', 'data-wt-aset': 'unread', checked: f.unread }), el('span', { text: 'Unread only' })]),
        el('button', { class: 'hd-btn', type: 'button', 'data-wt-allread': '1', disabled: unread ? null : true, text: 'Mark all read' })
      ])];
      if (!total) { out.push(emptyPanel('No alerts yet', 'Alerts appear as things happen to the players and teams you watch: trades, signings, releases, injuries and returns, trade requests, contract milestones and retirements. Each is dated in game time.')); return out; }
      out.push(el('p', { class: 'st-count', text: list.length + (list.length === 1 ? ' alert' : ' alerts') + ' · ' + unread + ' unread' }));
      if (!list.length) { out.push(el('p', { class: 'st-muted', text: 'No alerts match these filters.' })); return out; }
      out.push(el('ol', { class: 'wt-alerts' }, list.slice(0, f.shown).map(function (a) {
        var e = (a.kind === 'team' ? s.watchlist.teams : s.watchlist.players)[a.entityId];
        var cat = W().ALERT_CATEGORIES.filter(function (c) { return c.id === a.category; })[0];
        var link = a.kind === 'player' && W().findPlayer(s, a.entityId)
          ? el('button', { class: 'wt-alert-head pp-trigger', type: 'button', 'data-player-id': a.entityId, 'aria-haspopup': 'dialog', text: a.headline })
          : a.kind === 'team' && teamOf(s, a.entityId) ? el('button', { class: 'wt-alert-head', type: 'button', 'data-wt-team': a.entityId, text: a.headline }) : el('span', { class: 'wt-alert-head', text: a.headline });
        return el('li', { class: 'wt-alert' + (a.read ? '' : ' is-unread') }, [
          el('span', { class: 'wt-dot', 'aria-hidden': 'true' }),
          el('div', { class: 'wt-alert-main' }, [
            el('p', { class: 'wt-alert-meta' }, [el('time', { datetime: a.date, text: date(a.date) }), el('span', { text: ' · ' + (cat ? cat.label : a.category) }), a.read ? null : el('span', { class: 'hd-visually-hidden', text: ' · unread' })]),
            link,
            a.detail ? el('p', { class: 'wt-alert-detail', text: a.detail }) : null
          ]),
          el('div', { class: 'wt-alert-actions' }, [
            el('button', { class: 'hd-btn wt-sm', type: 'button', 'data-wt-read': a.id, 'data-wt-to': a.read ? 'unread' : 'read', text: a.read ? 'Mark unread' : 'Mark read' }),
            e ? el('button', { class: 'hd-btn wt-sm', type: 'button', 'data-wt-mute': a.kind + ':' + a.entityId, 'aria-pressed': String(!!e.muted), text: e.muted ? 'Unmute' : 'Mute' }) : null,
            el('button', { class: 'hd-btn wt-sm', type: 'button', 'data-wt-dismiss': a.id, 'aria-label': 'Remove alert: ' + a.headline, text: 'Remove' })
          ])
        ]);
      })));
      if (list.length > f.shown) out.push(el('button', { class: 'hd-btn wt-more', type: 'button', 'data-wt-more': '1', text: 'Show more (' + (list.length - f.shown) + ' older)' }));
      return out;
    }

    function emptyPanel(title, text) {
      return el('section', { class: 'hd-panel wt-empty' }, [el('h2', { class: 'wt-empty-title', text: title }), el('p', { text: text })]);
    }

    /* --- events --------------------------------------------------------------------------------- */
    function split(v) { var i = v.indexOf(':'); return { kind: v.slice(0, i), id: v.slice(i + 1) }; }
    root.addEventListener('click', function (ev) {
      var t = ev.target.closest('button'), v;
      if (!t || !root.contains(t)) return;
      if ((v = t.getAttribute('data-wt-tab'))) { state.tab = v; state.filter = ''; state.selected = null; say(''); draw('[data-wt-tab="' + v + '"][role="tab"]'); return; }
      if ((v = t.getAttribute('data-wt-sort'))) { state.sort = { key: v, dir: state.sort.key === v && state.sort.dir === 'desc' ? 'asc' : 'desc' }; draw('[data-wt-sort="' + v + '"]'); return; }
      if ((v = t.getAttribute('data-wt-tsort'))) { state.tsort = { key: v, dir: state.tsort.key === v && state.tsort.dir === 'desc' ? 'asc' : 'desc' }; draw('[data-wt-tsort="' + v + '"]'); return; }
      if (t.hasAttribute('data-wt-manage')) {
        v = t.getAttribute('data-wt-manage'); var back = state.selected;
        state.selected = v || null; draw(v ? '#wt-manage-title' : back ? '[data-wt-manage="' + back + '"]' : null); return;
      }
      if ((v = t.getAttribute('data-wt-team'))) { if (ctx.openTeam) ctx.openTeam(v); return; }
      if ((v = t.getAttribute('data-wt-explore'))) {
        var pl = W().findPlayer(live(), v);
        if (pl && window.HDTradesUI && window.HDTradesUI.explore) { window.HDTradesUI.explore(pl.player.teamId, v); ctx.go('trades'); }
        return;
      }
      var sel = selectedEntry(live());
      if ((v = t.getAttribute('data-wt-cat')) && sel) { commit(function (s) { return W().toggleCategory(s, sel.kind, sel.id, v); }, null, '[data-wt-cat="' + v + '"]'); return; }
      if ((v = t.getAttribute('data-wt-label')) && sel) { commit(function (s) { return !!W().addLabel(s, sel.kind, sel.id, v); }, 'Label added.', '#wt-label-input'); return; }
      if ((v = t.getAttribute('data-wt-unlabel')) && sel) { commit(function (s) { return W().removeLabel(s, sel.kind, sel.id, v); }, 'Label removed.', '#wt-label-input'); return; }
      if ((v = t.getAttribute('data-wt-mute'))) {
        var m = split(v), e = (m.kind === 'team' ? live().watchlist.teams : live().watchlist.players)[m.id];
        if (!e) return;
        var to = !e.muted;
        commit(function (s) { return W().setMuted(s, m.kind, m.id, to); }, to ? 'Alerts muted: it stays on your list, but nothing new will be reported.' : 'Alerts back on.', '[data-wt-mute="' + v + '"]'); return;
      }
      if ((v = t.getAttribute('data-wt-remove'))) {
        var r = split(v);
        commit(function (s) { return W().remove(s, r.kind, r.id); }, 'Removed from your Watch List.', '[data-wt-tab="' + state.tab + '"][role="tab"]').then(function () { state.selected = null; syncStars(r.kind, r.id); draw(); }); return;
      }
      if ((v = t.getAttribute('data-wt-read'))) { var read = t.getAttribute('data-wt-to') === 'read'; commit(function (s) { return W().markRead(s, v, read); }, null, '[data-wt-read="' + v + '"]'); return; }
      if (t.hasAttribute('data-wt-allread')) { commit(function (s) { return W().markAllRead(s) > 0; }, 'All alerts marked read.', '[data-wt-allread]'); return; }
      if ((v = t.getAttribute('data-wt-dismiss'))) { commit(function (s) { return W().removeAlert(s, v); }, 'Alert removed.', '.wt-alerts .hd-btn'); return; }
      if (t.hasAttribute('data-wt-more')) { state.alerts.shown += PAGE; draw(); return; }
    });
    root.addEventListener('change', function (ev) {
      var t = ev.target, k;
      if (t.hasAttribute('data-wt-filter')) { state.filter = t.value; draw('#wt-filter'); return; }
      if ((k = t.getAttribute('data-wt-aset'))) {
        state.alerts[k] = k === 'unread' ? t.checked : t.value; state.alerts.shown = PAGE;
        draw(k === 'unread' ? '[data-wt-aset="unread"]' : '[data-wt-aset="' + k + '"]');
      }
    });
    root.addEventListener('submit', function (ev) {
      var f = ev.target, sel = selectedEntry(live());
      ev.preventDefault();
      if (!sel) return;
      if (f.hasAttribute('data-wt-note')) { var text = f.querySelector('textarea').value; commit(function (s) { return W().setNote(s, sel.kind, sel.id, text); }, 'Note saved.', '#wt-note'); return; }
      if (f.hasAttribute('data-wt-newlabel')) {
        var val = f.querySelector('input').value;
        if (!val.trim()) return;
        commit(function (s) { return !!W().addLabel(s, sel.kind, sel.id, val); }, 'Label added.', '#wt-label-input').then(function (ok) { if (!ok) say('That label couldn’t be added (labels are limited to ' + W().CONFIG.maxLabels + ').'); });
      }
    });

    draw();
  }

  window.HDWatchListUI = { render: render, star: star, withStar: withStar, configure: configure, syncStars: syncStars };
})();
