/* ==========================================================================
   HOOPS DYNASTY — Watch List section + the Watch List star (scripts/watchlist-ui.js)
   Model: scripts/watchlist.js (HDWatchList), analysis: scripts/watchlist-intel.js
   (HDWatchIntel). Styles: styles/watchlist.css.

   The star (star(kind, id, name)): an outlined star when not watched, a filled
   gold one when watched. Any screen can place one next to a player or team; a
   click toggles it right there (no navigation), saves, and updates every star
   for that player or team on the page. The shell wires it once (configure):
   the live save, and a callback to refresh the nav badge.

   The section: overview counters, then sub-tabs
     Players            the injury tracker (watched players who are out), the watched
                        players' table (sortable; category / label filter; SIGNALS =
                        trend and role signals, icon + text; retired players archived
                        below), and a Manage panel for the selected one: categories,
                        custom labels, note, mute, remove, "when added vs now", recent
                        form (last 5 / 10 / 20 / season / last season with changes
                        marked ▲ / ▼ and better / worse in words), signals, role,
                        milestones, award races, morale, Explore Trade / View Profile
     Teams              the watched teams' table (with the analytical projection), the
                        watched draft picks (owner, protection, swap rights, projection vs
                        when added), matchups to watch (rivalry / revenge reasons from the
                        records; a game can be watched by hand) and the Manage panel:
                        outlook (official strategy kept apart from the analysis), team mood,
                        the matchup with the user's team, the team's draft picks and its cap
                        outlook (next season's room is committed salary only — projected,
                        not guaranteed; cap holds aren't modelled by the game)
     League Radar       HDWatchRadar.scan: automatic discovery by opportunity type, with
                        filters (type, position, age, OVR, POT, contract, salary, franchise),
                        built-in and saved presets; the star adds an entry — nothing is ever
                        added automatically
     Activity & Alerts  notification frequency; newest first; category / players-teams /
                        importance / unread filters, held alerts on request, mark read /
                        unread, mark all read, mute the source, remove
   Every Manage panel ends with History: when added, the stored periodic snapshots
   (actual values at the time, never regenerated) and now.
   Every value comes from the model; anything the game doesn't track shows "—".
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function W() { return window.HDWatchList; }
  function I() { return window.HDWatchIntel; }
  function Sn() { return window.HDSeason; }
  function R() { return window.HDWatchRadar; }
  var STAR = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.4l2.3 4.8 5.2.7-3.8 3.6.9 5.2L10 14.2l-4.6 2.5.9-5.2-3.8-3.6 5.2-.7Z"/></svg>';
  var TABS = [['players', 'Players'], ['teams', 'Teams'], ['radar', 'League Radar'], ['alerts', 'Activity & Alerts']];
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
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
  // trend / role signals: icon + short text (never colour alone)
  var SIGNAL = {
    hot: ['▲', 'Hot', 'is-up'], cold: ['▼', 'Cold', 'is-down'], breakout: ['↑', 'Breakout', 'is-up'], slump: ['↓', 'Slump', 'is-down'],
    regression: ['!', 'Regression risk', 'is-maybe'], starter: ['→', 'Into starting lineup', 'is-info'], bench: ['←', 'To the bench', 'is-info'],
    'minutes-up': ['+', 'Minutes up', 'is-info'], 'minutes-down': ['−', 'Minutes down', 'is-info']
  };
  function signalChip(id, detail) {
    var m = SIGNAL[id] || ['•', id, ''];
    return el('span', { class: 'wt-signal ' + m[2], title: detail || null }, [el('span', { class: 'wt-signal-icon', 'aria-hidden': 'true', text: m[0] }), el('span', { text: m[1] })]);
  }
  function importanceLabel(n) { var x = W().IMPORTANCE.filter(function (i) { return i.id === (n || 2); })[0]; return x ? x.label : ''; }
  // compare-row values
  function cmpValue(key, v, save) {
    if (v == null) return '—';
    if (key === 'ownerId') { var ot = save && teamOf(save, v); return ot ? ot.abbreviation : v; }
    if (key === 'salary' || key === 'payroll') return money(v);
    if (key === 'ppg' || key === 'rpg' || key === 'apg') return d1(v);
    if (key === 'tradeStatus') return W().TRADE_STATUS[v] || v;
    if (key === 'status') return String(v).charAt(0).toUpperCase() + String(v).slice(1);
    if (key === 'direction') return { contending: 'Contending', rebuilding: 'Rebuilding', middle: 'Middle of the pack' }[v] || v;
    if (key === 'power' || key === 'confRank') return '#' + v;
    return String(v);
  }

  var state = null;
  function defaults(save) {
    return { saveId: save.id, tab: 'players', filter: '', sort: { key: 'added', dir: 'desc' }, tsort: { key: 'added', dir: 'desc' },
      selected: null, alerts: { category: 'all', kind: '', unread: false, importance: '', held: false, shown: PAGE },
      radar: { filters: R() ? R().cleanFilter({}) : {}, preset: '', shown: PAGE }, muShown: 12 };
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
      var view = state.tab === 'teams' ? teamsView(s) : state.tab === 'alerts' ? alertsView(s) : state.tab === 'radar' ? radarView(s) : playersView(s);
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
        stat('Watched teams', o.teams, 'teams', o.picks ? o.picks + (o.picks === 1 ? ' draft pick' : ' draft picks') : null),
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
      { key: 'signals', label: 'SIGNALS', cls: 'st-col-text', title: 'Trend and role signals from recent box scores (see a player’s Manage panel for the method)' },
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
        case 'morale': return r.morale ? r.morale.value : null; case 'signals': return r.signals && r.signals.length ? r.signals.length : null; case 'status': return r.tradeLabel || null; case 'added': return r.entry ? r.entry.added : null;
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
            el('span', { class: 'wt-sub', text: r.where === 'prospect' ? 'Draft prospect · scouted ratings' : r.where === 'free-agent' ? 'Free agent' : r.where === 'retired' ? 'Retired' : (e.muted ? 'Muted' : '') }),
            p && window.HDRetirementUI ? window.HDRetirementUI.tag(s, p) : null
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
        el('td', { class: 'st-col-text' }, r.signals && r.signals.length ? [el('span', { class: 'wt-chips' }, r.signals.map(function (x) { return signalChip(x.id, x.detail); }))] : [el('span', { class: 'st-muted', text: '—' })]),
        el('td', { class: 'st-col-text' }, [el('span', { class: 'wt-status ' + (STATUS_TONE[r.tradeStatus] || ''), title: r.issue ? r.issue.text : r.tradeStatus === 'opportunity' ? 'Analysis, not a confirmed availability' : null, text: r.tradeLabel })]),
        el('td', { class: 'st-col-text' }, [chips('player', e)]),
        latestCell(r.latest),
        el('td', { class: 'st-col-text', text: date(e.added) }),
        el('td', { class: 'st-col-text' }, [el('button', { class: 'hd-btn wt-sm', type: 'button', 'data-wt-manage': 'player:' + r.id, 'aria-label': 'Manage ' + r.name, text: 'Manage' })])
      ]);
    }
    function playersView(s) {
      var w = s.watchlist, ids = Object.keys(w.players);
      if (!ids.length) return [emptyPanel('No players on your Watch List yet', 'Tap the star next to any player — on a roster, in Free Agents, the Trade Finder, the Draft board, stat leaders, award races, the injury report or a player profile — to follow them here.')];
      var idx = I().index(s);
      var rows = ids.map(function (id) {
        var r = W().playerRow(s, id);
        r.signals = [];
        if (r.player && r.where === 'roster' && !r.entry.archived) {
          r.signals = I().trends(s, id, idx, r.player.age).signals;
          var ro = I().role(s, id, idx, r.player.teamId);
          if (ro && ro.change) r.signals = r.signals.concat([{ id: ro.change, label: ro.label, detail: ro.detail }]);
        }
        return r;
      });
      var activeRows = rows.filter(function (r) { return !r.entry.archived && passes(r.entry); });
      var retired = rows.filter(function (r) { return r.entry.archived && passes(r.entry); });
      var sort = state.sort;
      activeRows.sort(function (a, b) { return cmp(pSortVal(a, sort.key), pSortVal(b, sort.key), sort.dir) || a.name.localeCompare(b.name); });
      var out = [injuryTracker(s, rows.filter(function (r) { return !r.entry.archived && r.injury && r.player; })),
        filterBar(s, 'player', activeRows.length + (activeRows.length === 1 ? ' player' : ' players'))];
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

    function injuryTracker(s, hurt) {
      if (!hurt.length) return null;
      hurt.sort(function (a, b) { return (a.injury.seasonEnding ? 1 : 0) - (b.injury.seasonEnding ? 1 : 0) || (a.injury.returnDate < b.injury.returnDate ? -1 : 1); });
      return el('section', { class: 'hd-panel wt-injuries', 'aria-labelledby': 'wt-inj-title' }, [
        el('h2', { class: 'wt-panel-title', id: 'wt-inj-title', text: 'Injury tracker' }),
        el('ul', { class: 'wt-inj-list' }, hurt.map(function (r) {
          var tr = I().injuryTrack(s, r.player), inj = r.injury, t = teamOf(s, r.teamId);
          return el('li', { class: 'wt-inj' }, [
            el('div', { class: 'wt-inj-who' }, [teamBadge(t), el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': r.id, 'aria-haspopup': 'dialog', text: r.name })]),
            el('p', { class: 'wt-inj-what', text: inj.text.charAt(0).toUpperCase() + inj.text.slice(1) + (inj.seasonEnding ? ' · out for the season' : ' · ' + inj.estimate + ', expected back ' + date(inj.returnDate)) }),
            el('p', { class: 'wt-sub', text: 'Out since ' + date(r.player.injury.date) + ' · ' + (tr.gamesMissed == null ? '—' : tr.gamesMissed + (tr.gamesMissed === 1 ? ' game' : ' games') + ' missed') +
              ' · ' + tr.thisSeason + (tr.thisSeason === 1 ? ' injury' : ' injuries') + ' this season' })
          ]);
        }))
      ]);
    }

    /* --- Teams --------------------------------------------------------------------------------- */
    var TCOLS = [
      { label: '', cls: 'wt-col-star' }, { key: 'name', label: 'Team', cls: 'st-col-id wt-col-name' }, { key: 'w', label: 'W-L', cls: 'st-col-text' },
      { key: 'conf', label: 'CONF', title: 'Conference standing' }, { label: 'L10', cls: 'st-col-text' }, { label: 'STRK', cls: 'st-col-text' },
      { key: 'power', label: 'POWER', title: 'Power ranking' }, { key: 'ortg', label: 'ORTG' }, { key: 'drtg', label: 'DRTG' }, { key: 'net', label: 'NET' }, { key: 'pace', label: 'PACE' },
      { key: 'ovr', label: 'OVR', title: 'Team overall' }, { key: 'payroll', label: 'PAYROLL' }, { key: 'space', label: 'CAP SPACE' },
      { key: 'dir', label: 'DIRECTION', cls: 'st-col-text', title: 'The team’s official direction (its GM’s strategy)' },
      { key: 'proj', label: 'PROJECTION', cls: 'st-col-text', title: 'Analysis from the standings and net rating — not the team’s own plan' },
      { label: 'CATEGORIES', cls: 'st-col-text' }, { label: 'LATEST', cls: 'st-col-text' }, { key: 'added', label: 'ADDED', cls: 'st-col-text' }, { label: '', cls: 'st-col-text' }
    ];
    function tSortVal(r, k) {
      switch (k) {
        case 'name': return r.name; case 'w': return r.w == null ? null : r.w - r.l; case 'conf': return r.confRank == null ? null : -r.confRank;
        case 'power': return r.power == null ? null : -r.power; case 'ortg': return r.ortg; case 'drtg': return r.drtg == null ? null : -r.drtg;
        case 'net': return r.net; case 'pace': return r.pace; case 'ovr': return r.ovr; case 'payroll': return r.payroll; case 'space': return r.capSpace;
        case 'dir': return r.directionLabel || null; case 'proj': return r.outlook && r.outlook.projection ? ['lottery', 'fringe', 'playoff', 'contender'].indexOf(r.outlook.projection.id) : null; case 'added': return r.entry ? r.entry.added : null;
      }
      return null;
    }
    function teamsView(s) {
      var w = s.watchlist, ids = Object.keys(w.teams);
      var extra = [picksSection(s), matchupsSection(s)], sel0 = selectedEntry(s);
      if (sel0 && sel0.kind === 'pick') extra.push(managePanel(s, sel0));
      if (!ids.length) return [emptyPanel('No teams on your Watch List yet', 'Tap the star next to a team — in Standings, a team’s roster page, Team History or League → Teams — to follow it here.')].concat(extra);
      var memo = { standings: W().standingsOf(s, s.calendar.seasonYear), power: W().powerOf(s), ratings: W().ratingsOf(s) };
      var ictx = I().teamContext(s);
      var rows = ids.map(function (id) { var r = W().teamRow(s, id, memo); if (!r.missing) r.outlook = I().outlook(s, id, ictx); return r; }).filter(function (r) { return passes(r.entry); });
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
            el('td', { class: 'st-col-text', title: r.outlook && r.outlook.projection ? r.outlook.projection.detail : null,
              text: r.outlook && r.outlook.projection ? r.outlook.projection.label + (r.outlook.market && r.outlook.market.id !== 'hold' ? ' · ' + r.outlook.market.label.toLowerCase() : '') : r.outlook && r.outlook.early ? 'Too early' : '—' }),
            el('td', { class: 'st-col-text' }, [chips('team', r.entry)]), latestCell(r.latest), el('td', { class: 'st-col-text', text: date(r.entry.added) }),
            el('td', { class: 'st-col-text' }, [el('button', { class: 'hd-btn wt-sm', type: 'button', 'data-wt-manage': 'team:' + r.id, 'aria-label': 'Manage ' + r.name, text: 'Manage' })])
          ]);
        }))
      ])) : el('p', { class: 'st-muted', text: 'No watched teams match this filter.' }));
      var sel = selectedEntry(s);
      if (sel && sel.kind === 'team') out.push(managePanel(s, sel));
      return out.concat(extra);
    }

    /* --- Manage (categories, labels, note, mute, remove, then vs now) --------------------------- */
    function entryOf(s, kind, id) {
      var w = s.watchlist, b = kind === 'team' ? w.teams : kind === 'player' ? w.players : kind === 'pick' ? w.picks : kind === 'game' ? w.games : null;
      return (b && b[id]) || null;
    }
    function selectedEntry(s) {
      if (!state.selected) return null;
      var i = state.selected.indexOf(':'), kind = state.selected.slice(0, i), id = state.selected.slice(i + 1);
      var e = entryOf(s, kind, id);
      if (!e) { state.selected = null; return null; }
      return { kind: kind, id: id, entry: e };
    }
    function managePanel(s, sel) {
      var kind = sel.kind, id = sel.id, e = sel.entry;
      var pinfo = kind === 'pick' ? R().pickInfo(s, id) : null;
      var name = kind === 'player' ? W().playerRow(s, id).name : kind === 'pick' ? (pinfo ? pinfo.label : (e.snap && e.snap.label) || 'Draft pick') : W().teamRow(s, id).name;
      var cats = kind === 'team' ? W().TEAM_CATEGORIES : kind === 'pick' ? [] : W().PLAYER_CATEGORIES;
      var rows = W().compare(s, kind, id);
      var actions = [];
      if (kind === 'player') {
        var pr = W().playerRow(s, id);
        if (pr.player && pr.teamId && pr.teamId !== s.userTeamId && pr.where === 'roster') actions.push(el('button', { class: 'hd-btn', type: 'button', 'data-wt-explore': id, disabled: pr.tradeStatus === 'ineligible' ? true : null,
          title: pr.tradeStatus === 'ineligible' && pr.issue ? pr.issue.text : null, text: 'Explore Trade' }));
        if (pr.player) actions.push(el('button', { class: 'hd-btn', type: 'button', 'data-player-id': id, 'aria-haspopup': 'dialog', text: 'View Profile & Contract' }));
      } else if (kind === 'team') actions.push(el('button', { class: 'hd-btn', type: 'button', 'data-wt-team': id, text: 'View Roster' }));
      actions.push(el('button', { class: 'hd-btn', type: 'button', 'data-wt-mute': state.selected, 'aria-pressed': String(!!e.muted), text: e.muted ? 'Unmute alerts' : 'Mute alerts' }));
      actions.push(el('button', { class: 'hd-btn is-danger', type: 'button', 'data-wt-remove': state.selected, text: 'Remove from Watch List' }));
      return el('section', { class: 'hd-panel wt-manage', 'aria-labelledby': 'wt-manage-title' }, [
        el('div', { class: 'wt-manage-head' }, [
          el('h2', { class: 'wt-manage-title', id: 'wt-manage-title', tabindex: '-1', text: name }),
          el('p', { class: 'wt-sub', text: 'Watching since ' + date(e.added) + (e.muted ? ' · alerts muted' : '') }),
          el('button', { class: 'hd-btn wt-sm wt-close', type: 'button', 'data-wt-manage': '', text: 'Close' })
        ]),
        cats.length ? el('fieldset', { class: 'wt-fieldset' }, [
          el('legend', { class: 'hd-eyebrow', text: 'Categories' }),
          el('div', { class: 'wt-cat-grid' }, cats.map(function (c) {
            var on = e.categories.indexOf(c.id) !== -1;
            return el('button', { class: 'wt-toggle' + (on ? ' is-on' : ''), type: 'button', 'aria-pressed': String(on), 'data-wt-cat': c.id, text: c.label });
          }))
        ]) : null,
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
              var changed = cmpValue(r.key, r.then, s) !== cmpValue(r.key, r.now, s);
              return el('tr', { class: changed ? 'is-changed' : null }, [el('th', { scope: 'row', class: 'st-col-text', text: r.label }), el('td', { text: cmpValue(r.key, r.then, s) }), el('td', { text: cmpValue(r.key, r.now, s) })]);
            }))
          ])
        ]) : el('p', { class: 'st-muted', text: 'No comparison available (not in the league any more).' }),
        kind === 'player' ? playerIntel(s, id) : kind === 'pick' ? pickIntel(s, pinfo) : teamIntel(s, id),
        historyBlock(s, kind, id),
        el('div', { class: 'wt-actions' }, actions)
      ]);
    }

    /* --- analysis (HDWatchIntel) ----------------------------------------------------------------- */
    function block(title, kids) { return el('section', { class: 'wt-intel' }, [el('h3', { class: 'hd-eyebrow', text: title })].concat(kids)); }
    function fmtStat(key, v) {
      if (v == null) return '—';
      if (key === 'ts' || key === 'tpPct') return (v * 100).toFixed(1);
      return v.toFixed(1);
    }
    function trendTable(tr) {
      var cols = I().STATS;
      return scroll('Recent form', el('table', { class: 'st-table wt-trend-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Recent form: per game, with changes against the baseline marked' }),
        el('thead', null, [el('tr', null, [el('th', { scope: 'col', class: 'st-col-text', text: 'SPAN' }), el('th', { scope: 'col', text: 'GP' })].concat(cols.map(function (c) {
          return el('th', { scope: 'col', title: c[0] === 'gmsc36' ? 'Game Score per 36 minutes' : c[0] === 'usg36' ? 'Usage: field-goal attempts + 0.44 × free-throw attempts + turnovers, per 36 minutes' : null, text: c[1] });
        })))]),
        el('tbody', null, tr.windows.map(function (w) {
          var d = tr.deltas[w.id] || {};
          if (!w.line) return el('tr', null, [el('th', { scope: 'row', class: 'st-col-text', text: w.label }), el('td', { colspan: String(cols.length + 1), class: 'st-col-text st-muted', text: w.id === 'last' ? 'No games last season' : 'Not enough games yet' })]);
          return el('tr', null, [el('th', { scope: 'row', class: 'st-col-text', text: w.label }), el('td', { text: String(w.line.g) })].concat(cols.map(function (c) {
            var x = d[c[0]], v = fmtStat(c[0], w.line[c[0]]);
            if (!x) return el('td', { text: v });
            var word = (x.dir === 'up' ? 'up' : 'down') + ', ' + (x.good ? 'better' : 'worse');
            return el('td', { class: x.good ? 'wt-better' : 'wt-worse', title: word }, [el('span', { text: v }), el('span', { class: 'wt-arrow', 'aria-hidden': 'true', text: x.dir === 'up' ? '▲' : '▼' }), el('span', { class: 'hd-visually-hidden', text: ' (' + word + ')' })]);
          })));
        }))
      ]));
    }
    function playerIntel(s, id) {
      var f = W().findPlayer(s, id);
      if (!f || f.where !== 'roster') return null;
      var p = f.player, idx = I().index(s), tr = I().trends(s, id, idx, p.age), ro = I().role(s, id, idx, p.teamId);
      var kids = [];
      var base = tr.baseline || tr.baseline5;
      kids.push(block('Recent form', [
        trendTable(tr),
        el('p', { class: 'wt-sub', text: base ? '▲ / ▼ mark a meaningful change against ' + base.label.toLowerCase() + ' (' + base.games + ' GP) — the season row compares with last season. GMSC/36 is Game Score per 36 minutes, so playing time doesn’t inflate it.'
          : 'Not enough games for a baseline yet (' + I().CONFIG.baselineMin + ' earlier games this season or last season).' })
      ]));
      var sig = tr.signals.slice();
      if (ro && ro.change) sig.push({ id: ro.change, label: ro.label, detail: ro.detail });
      kids.push(block('Signals', [sig.length ? el('ul', { class: 'wt-signal-list' }, sig.map(function (x) { return el('li', null, [signalChip(x.id), el('span', { class: 'wt-signal-detail', text: x.detail })]); }))
        : el('p', { class: 'st-muted', text: tr.enough ? 'No streak, trend or role change right now.' : 'Not enough games to judge form yet.' }),
        ro ? el('p', { class: 'wt-sub', text: 'Role, last ' + ro.recent.g + ': ' + ro.recent.starts + ' starts, ' + ro.recent.mpg.toFixed(1) + ' MPG · ' + ro.prior.g + ' before: ' + ro.prior.starts + ' starts, ' + ro.prior.mpg.toFixed(1) + ' MPG.' }) : null]));
      var ms = I().milestones(s, id, tr).filter(function (m) { return m.inView; });
      if (ms.length) kids.push(block('Career milestones', [el('ul', { class: 'wt-plain-list' }, ms.map(function (m) {
        return el('li', { class: m.approaching ? 'is-near' : null }, [
          el('strong', { text: m.next.toLocaleString('en-US') + ' ' + m.label }),
          el('span', { text: ': ' + m.total.toLocaleString('en-US') + ' so far, ' + m.remaining.toLocaleString('en-US') + ' to go' + (m.gamesAway == null ? '' : ' (about ' + m.gamesAway + (m.gamesAway === 1 ? ' game' : ' games') + ' at the current pace)') + (m.approaching ? ' — approaching' : '') })
        ]);
      })), el('p', { class: 'wt-sub', text: 'Regular season and playoffs' + (I().fullHistory(s, p) ? '.' : ', games in this league only.') })]));
      var aw = I().awardRanks(s, id);
      kids.push(block('Award races', aw.length ? [el('ul', { class: 'wt-plain-list' }, aw.map(function (a) {
        return el('li', null, [el('strong', { text: a.label }), el('span', { text: ': ' + I().ordinal(a.rank) + (a.final ? ' (final)' : ' as of ' + date(a.date)) })]);
      }))] : [el('p', { class: 'st-muted', text: 'Not in the top 10 of any official race update this season.' })]));
      var m = I().morale(s, p);
      if (m) {
        var lines = [el('p', null, [el('strong', { text: String(m.value) }), el('span', { text: ' · ' + (m.mood ? m.mood.label : '—') })])];
        if (m.concern) lines.push(el('p', { class: 'wt-sub', text: 'Biggest concern: ' + m.concern.label + (m.concern.detail ? ' — ' + m.concern.detail : '') }));
        if (m.trend.length) lines.push(el('p', { class: 'wt-sub', text: 'Recent changes: ' + m.trend.map(function (x) { return (x.delta > 0 ? '+' : '') + x.delta + (x.why ? ' (' + x.why.toLowerCase() + ')' : '') + ' ' + date(x.date); }).join(' · ') }));
        if (p.teamId === s.userTeamId && m.complaintAt) lines.push(el('p', { class: 'wt-sub', text: 'Last complained about playing time ' + date(m.complaintAt) + '.' }));
        kids.push(block('Morale', lines));
      }
      return el('div', { class: 'wt-intel-wrap' }, kids);
    }
    function teamIntel(s, id) {
      if (!teamOf(s, id)) return null;
      var ctx = I().teamContext(s), o = I().outlook(s, id, ctx), kids = [];
      var rows = [];
      if (o.user) rows.push(['Official strategy', 'Your team']);
      else rows.push(['Official strategy', o.official ? o.official.label : '—', 'The team’s own front-office direction']);
      rows.push(['Projection (analysis)', o.projection ? o.projection.label : o.early ? 'Too early (fewer than ' + I().CONFIG.outlookGp + ' games)' : '—', o.projection ? o.projection.detail : null]);
      if (o.market) rows.push(['Trade market (analysis)', o.market.label, o.market.detail]);
      kids.push(block('Outlook', [el('dl', { class: 'wt-dl' }, rows.reduce(function (acc, r) {
        return acc.concat([el('dt', { text: r[0] }), el('dd', null, [el('span', { text: r[1] }), r[2] ? el('span', { class: 'wt-sub', text: ' ' + r[2] }) : null])]);
      }, []))]));
      var tm = I().teamMorale(s, id);
      if (tm) kids.push(block('Team mood', [el('p', { text: 'Average ' + tm.average + ' · ' + tm.counts.high + ' happy, ' + tm.counts.mid + ' content or concerned, ' + tm.counts.low + ' unhappy (' + tm.players + ' players)' })]));
      var mu = I().matchup(s, id, ctx);
      if (mu) {
        var mine = window.HDDynasty.userTeam(s);
        var head = [el('p', { text: 'Season series: ' + (mu.played ? (mu.series.w + '-' + mu.series.l + ' (your record)') : 'not played yet') +
          ' · Next meeting: ' + (mu.next ? date(mu.next.date) + (mu.next.home ? ' at home' : ' away') : '—') })];
        if (mu.paceGap != null) head.push(el('p', { class: 'wt-sub', text: 'Pace mismatch: they play ' + Math.abs(mu.paceGap).toFixed(1) + ' possessions a game ' + (mu.paceGap > 0 ? 'faster' : 'slower') + ' than you.' }));
        function rk(n) { return n == null ? '' : ' (' + I().ordinal(n) + ')'; }
        function v(key, x) { return x == null ? '—' : key === 'tpar' || key === 'efg' ? (x * 100).toFixed(1) + '%' : key === 'netRtg' ? signed(x) : x.toFixed(1); }
        head.push(scroll('Matchup', el('table', { class: 'st-table wt-compare-table' }, [
          el('caption', { class: 'hd-visually-hidden', text: 'Team style versus your team, with league ranks' }),
          el('thead', null, [el('tr', null, [el('th', { scope: 'col', class: 'st-col-text', text: '' }), el('th', { scope: 'col', text: (teamOf(s, id).abbreviation || 'THEM') }), el('th', { scope: 'col', text: (mine && mine.abbreviation) || 'YOU' })])]),
          el('tbody', null, mu.rows.map(function (r) { return el('tr', null, [el('th', { scope: 'row', class: 'st-col-text', text: r.label }), el('td', { text: v(r.key, r.them) + rk(r.themRank) }), el('td', { text: v(r.key, r.us) + rk(r.usRank) })]); }))
        ])));
        head.push(el('p', { class: 'wt-sub', text: 'League ranks of ' + mu.teams + ' (1st = best; for pace, fastest).' }));
        kids.push(block('Matchup with your team', head));
      }
      kids.push(block('Draft picks', [pickTable(s, R().teamPicks(s, id), 'Draft picks owned', true)]));
      var cap = R().capOutlook(s, id);
      if (cap) kids.push(capBlock(cap));
      return el('div', { class: 'wt-intel-wrap' }, kids);
    }

    /* --- draft picks, cap, matchups (HDWatchRadar) ------------------------------------------------ */
    function teamCell(s, id) { return el('td', { class: 'st-col-text' }, [teamBadge(teamOf(s, id))]); }
    function pickTable(s, infos, caption, withStars) {
      if (!infos.length) return el('p', { class: 'st-muted', text: 'No draft picks owned.' });
      return scroll(caption, el('table', { class: 'st-table wt-table wt-pick-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: caption }),
        el('thead', null, [el('tr', null, (withStars ? [''] : []).concat(['PICK', 'ORIGINAL', 'OWNER', 'PROTECTION', 'SWAP RIGHTS', 'PROJECTION']).map(function (h, i) {
          return el('th', { scope: 'col', class: h === '' ? 'wt-col-star' : 'st-col-text' + (h === 'PICK' ? ' st-col-id' : ''), text: h });
        }))]),
        el('tbody', null, infos.map(function (k) {
          return el('tr', { class: k.ownerId === s.userTeamId ? 'is-user' : null }, (withStars ? [el('td', { class: 'wt-col-star' }, [star('pick', k.id, k.label)])] : []).concat([
            el('th', { scope: 'row', class: 'st-col-text st-col-id', text: k.year + ' ' + window.HDDraftRules.roundShort(k.round) + ' round' }),
            teamCell(s, k.originalTeamId), teamCell(s, k.ownerId),
            el('td', { class: 'st-col-text', text: k.protection }), el('td', { class: 'st-col-text st-muted', text: k.swap }),
            el('td', { class: 'st-col-text' + (k.projection.official ? '' : ' wt-proj'), text: k.projection.text })
          ]));
        }))
      ]));
    }
    function picksSection(s) {
      var ids = Object.keys(s.watchlist.picks || {});
      var kids = [el('h2', { class: 'wt-panel-title', id: 'wt-picks-title', text: 'Watched draft picks' })];
      if (!ids.length) {
        kids.push(el('p', { class: 'st-muted', text: 'No draft picks watched. Star a pick in Trades (your pick book), the Draft order, a team’s Manage panel or the League Radar to track who owns it and where it projects.' }));
        return el('section', { class: 'hd-panel wt-section', 'aria-labelledby': 'wt-picks-title' }, kids);
      }
      var rows = ids.map(function (id) { return { id: id, e: s.watchlist.picks[id], k: R().pickInfo(s, id) }; })
        .sort(function (a, b) { return a.k && b.k ? a.k.year - b.k.year || a.k.round - b.k.round || (a.k.projection.overall || 99) - (b.k.projection.overall || 99) : a.k ? -1 : 1; });
      kids.push(scroll('Watched draft picks', el('table', { class: 'st-table wt-table wt-pick-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Watched draft picks' }),
        el('thead', null, [el('tr', null, ['', 'Pick', 'ORIGINAL', 'OWNER', 'PROTECTION', 'SWAP RIGHTS', 'PROJECTION', 'WHEN ADDED', 'ADDED', ''].map(function (h, i) {
          return el('th', { scope: 'col', class: i === 0 ? 'wt-col-star' : i === 1 ? 'st-col-id wt-col-name' : 'st-col-text', title: i === 7 ? 'The projection when you started watching' : null, text: h });
        }))]),
        el('tbody', null, rows.map(function (r, i) {
          var k = r.k, e = r.e, lbl = k ? k.label : (e.snap && e.snap.label) || r.id;
          if (!k) return el('tr', null, [el('td', { class: 'wt-col-star' }, [star('pick', r.id, lbl)]), el('th', { scope: 'row', class: 'st-col-id', text: lbl }), el('td', { colspan: '8', class: 'st-col-text st-muted', text: 'No longer in the pick book.' })]);
          var then = e.snap ? e.snap.projection : null, moved = then != null && then !== k.projection.text;
          return el('tr', { class: (i % 2 ? 'is-alt' : '') + (k.ownerId === s.userTeamId ? ' is-user' : '') + (state.selected === 'pick:' + r.id ? ' is-selected' : '') }, [
            el('td', { class: 'wt-col-star' }, [star('pick', r.id, lbl)]),
            el('th', { scope: 'row', class: 'st-col-id wt-col-name' }, [el('span', { class: 'wt-id-text' }, [el('span', { class: 'st-name', text: k.year + ' ' + window.HDDraftRules.roundShort(k.round) + '-round pick' }),
              el('span', { class: 'wt-sub', text: (k.status !== 'active' ? (k.status === 'used' ? 'Used' : 'Lapsed') : k.acquired ? 'Acquired' : 'Own pick') + (e.muted ? ' · muted' : '') })])]),
            teamCell(s, k.originalTeamId), teamCell(s, k.ownerId),
            el('td', { class: 'st-col-text', text: k.protection }), el('td', { class: 'st-col-text st-muted', text: k.swap }),
            el('td', { class: 'st-col-text' + (k.projection.official ? '' : ' wt-proj'), text: k.projection.text }),
            el('td', { class: 'st-col-text' + (moved ? ' wt-changed' : ''), text: then == null ? '—' : then + (moved ? ' (changed)' : '') }),
            el('td', { class: 'st-col-text', text: date(e.added) }),
            el('td', { class: 'st-col-text' }, [el('button', { class: 'hd-btn wt-sm', type: 'button', 'data-wt-manage': 'pick:' + r.id, 'aria-label': 'Manage ' + lbl, text: 'Manage' })])
          ]);
        }))
      ])));
      kids.push(el('p', { class: 'wt-sub', text: 'Projections cover the current draft only: from the standings to date until the lottery, then the official order. A projected slot is not a lottery result. Pick protections and swap rights aren’t part of the game yet, so every pick is unprotected.' }));
      return el('section', { class: 'hd-panel wt-section', 'aria-labelledby': 'wt-picks-title' }, kids);
    }
    function pickIntel(s, k) {
      if (!k) return null;
      var hist = k.history.map(function (h) { return date(h.date) + ': ' + ((teamOf(s, h.from) || {}).abbreviation || '—') + ' → ' + ((teamOf(s, h.to) || {}).abbreviation || '—'); });
      return el('div', { class: 'wt-intel-wrap' }, [block('The pick', [
        el('p', { text: R().pickSentence(s, k) }),
        el('dl', { class: 'wt-dl' }, [
          el('dt', { text: 'Original team' }), el('dd', null, [teamBadge(teamOf(s, k.originalTeamId))]),
          el('dt', { text: 'Current owner' }), el('dd', null, [teamBadge(teamOf(s, k.ownerId))]),
          el('dt', { text: 'Protection' }), el('dd', { text: k.protection }),
          el('dt', { text: 'Swap rights' }), el('dd', { text: k.swap }),
          el('dt', { text: 'Projection' }), el('dd', { text: k.projection.text + (k.orderLabel && !k.projection.official ? ' · ' + k.orderLabel : '') }),
          el('dt', { text: 'Ownership history' }), el('dd', { text: hist.length ? hist.join(' · ') : 'Never traded' })
        ])
      ])]);
    }
    function capBlock(c) {
      function list(items, fn) { return items.length ? el('ul', { class: 'wt-plain-list' }, items.map(function (x) { return el('li', { text: fn(x) }); })) : el('p', { class: 'st-muted', text: 'None' }); }
      return block('Cap outlook', [
        el('dl', { class: 'wt-dl' }, [
          el('dt', { text: 'Salary cap' }), el('dd', { text: money(c.cap) }),
          el('dt', { text: 'Payroll this season' }), el('dd', { text: money(c.payroll) }),
          el('dt', { text: 'Cap space now' }), el('dd', { class: c.space != null && c.space < 0 ? 'wt-neg' : null, text: money(c.space) }),
          el('dt', { text: 'Committed next season' }), el('dd', { text: money(c.nextPayroll) }),
          el('dt', { text: 'Projected room next season' }), el('dd', null, [el('span', { class: c.nextSpace != null && c.nextSpace < 0 ? 'wt-neg' : null, text: money(c.nextSpace) }),
            el('span', { class: 'wt-sub', text: ' Committed salary only — before option decisions and new signings. Projected, not guaranteed spending money.' })]),
          el('dt', { text: 'Expiring this season' }), el('dd', { text: c.expiring.length + (c.expiring.length === 1 ? ' contract, ' : ' contracts, ') + money(c.expiringTotal) + ' of relief' }),
          el('dt', { text: 'Non-guaranteed salary' }), el('dd', { text: (c.unguaranteed ? money(c.unguaranteed) : c.unguaranteed === 0 ? 'None' : '—') + (c.tenDay ? ' · ' + c.tenDay + (c.tenDay === 1 ? ' 10-day contract' : ' 10-day contracts') : '') }),
          el('dt', { text: 'Cap holds' }), el('dd', { class: 'st-muted', text: 'Not modelled by the game' })
        ]),
        el('h4', { class: 'wt-h4', text: 'Expiring contracts' }),
        list(c.expiring.slice(0, 8), function (x) { return x.name + ' · ' + money(x.salary) + (x.faStatus ? ' · ' + x.faStatus : ''); }),
        el('h4', { class: 'wt-h4', text: 'Pending options' }),
        list(c.options, function (x) { return x.name + ' · ' + (x.type === 'team' ? 'team' : 'player') + ' option for ' + seasonLabel(x.seasonYear) + ' · ' + money(x.salary) + (x.deadline ? ' · decide by ' + date(x.deadline) : ''); })
      ]);
    }
    function matchupsSection(s) {
      var w = s.watchlist, players = {};
      Object.keys(w.players).forEach(function (id) { if (!w.players[id].archived) players[id] = true; });
      var list = R().matchups(s, { teams: w.teams, players: players, games: w.games });
      var kids = [el('h2', { class: 'wt-panel-title', id: 'wt-mu-title', text: 'Matchups to watch' }),
        el('p', { class: 'wt-sub', text: 'The next ' + R().CONFIG.upcomingDays + ' days of games involving your watched teams and players, plus any game you mark. Reasons come from the records (divisions, playoff history, previous meetings, trades, former teams); nobody’s motives are guessed, and nothing changes the game.' })];
      if (!list.length) kids.push(el('p', { class: 'st-muted', text: 'No upcoming games involve your watched teams or players.' }));
      else kids.push(el('ul', { class: 'wt-mu-list' }, list.slice(0, state.muShown).map(function (m) {
        var g = m.game, on = m.watched, inv = m.involved.players.map(function (pid) { var f = W().findPlayer(s, pid); return f ? W().fullName(f.player) : null; }).filter(Boolean);
        return el('li', { class: 'wt-mu' + (on ? ' is-watched' : '') }, [
          el('div', { class: 'wt-mu-head' }, [
            el('time', { class: 'wt-mu-date', datetime: g.date, text: date(g.date) }),
            el('span', { class: 'wt-mu-teams' }, [teamBadge(teamOf(s, g.awayId)), el('span', { text: ' at ' }), teamBadge(teamOf(s, g.homeId))]),
            el('button', { class: 'hd-btn wt-sm', type: 'button', 'data-wt-game': g.id, 'aria-pressed': String(on), text: on ? 'Watching' : 'Watch game' })
          ]),
          m.reasons.length ? el('ul', { class: 'wt-mu-reasons' }, m.reasons.map(function (r) { return el('li', null, [el('strong', { text: r.label }), el('span', { text: ' — ' + r.detail })]); }))
            : el('p', { class: 'wt-sub', text: 'No rivalry or revenge angle on record.' }),
          el('p', { class: 'wt-sub', text: 'Previous meeting: ' + (m.previous || 'none this season') + (inv.length ? ' · Watched: ' + inv.join(', ') : '') })
        ]);
      })));
      if (list.length > state.muShown) kids.push(el('button', { class: 'hd-btn wt-more', type: 'button', 'data-wt-mumore': '1', text: 'Show more games (' + (list.length - state.muShown) + ')' }));
      return el('section', { class: 'hd-panel wt-section', 'aria-labelledby': 'wt-mu-title' }, kids);
    }

    /* --- History (stored snapshots) ---------------------------------------------------------------- */
    var HIST = {
      player: [['teamAbbr', 'TEAM'], ['ovr', 'OVR'], ['pot', 'POT'], ['salary', 'SALARY'], ['ppg', 'PPG'], ['rpg', 'RPG'], ['apg', 'APG'], ['morale', 'MORALE'], ['tradeStatus', 'TRADE STATUS']],
      team: [['record', 'W-L'], ['confRank', 'CONF'], ['power', 'POWER'], ['ovr', 'OVR'], ['payroll', 'PAYROLL'], ['direction', 'DIRECTION']],
      pick: [['ownerId', 'OWNER'], ['projection', 'PROJECTION'], ['status', 'STATUS']]
    };
    function historyBlock(s, kind, id) {
      var list = W().timeline(s, kind, id), cols = HIST[kind];
      if (!cols || !list.length) return null;
      var POINT = { added: 'When added', snapshot: 'Snapshot', now: 'Now' };
      function val(x, k) {
        if (k === 'record') return x.w == null ? '—' : x.w + '-' + x.l;
        if (k === 'status') return x.status ? x.status.charAt(0).toUpperCase() + x.status.slice(1) : '—';
        return cmpValue(k, x[k], s);
      }
      return el('details', { class: 'wt-history' }, [
        el('summary', { text: 'History (' + list.length + (list.length === 1 ? ' point' : ' points') + ')' }),
        scroll('History', el('table', { class: 'st-table wt-trend-table' }, [
          el('caption', { class: 'hd-visually-hidden', text: 'History: values recorded when added, at each periodic snapshot, and now' }),
          el('thead', null, [el('tr', null, [el('th', { scope: 'col', class: 'st-col-text', text: 'DATE' })].concat(cols.map(function (c) { return el('th', { scope: 'col', class: typeof list[0][c[0]] === 'string' || c[0] === 'record' || c[0] === 'ownerId' ? 'st-col-text' : null, text: c[1] }); })))]),
          el('tbody', null, list.map(function (x, i) {
            var prev = list[i - 1];
            return el('tr', { class: x.point === 'now' ? 'is-user' : null }, [el('th', { scope: 'row', class: 'st-col-text' }, [el('span', { text: date(x.date) }), el('span', { class: 'wt-sub', text: ' ' + POINT[x.point] })])].concat(cols.map(function (c) {
              var v = val(x, c[0]), changed = prev && val(prev, c[0]) !== v;
              return el('td', { class: (typeof x[c[0]] === 'string' || c[0] === 'record' || c[0] === 'ownerId' ? 'st-col-text' : '') + (changed ? ' wt-changed' : ''), text: v });
            })));
          }))
        ])),
        el('p', { class: 'wt-sub', text: 'Recorded about every ' + W().CONFIG.history.every + ' days while watched (actual values at the time; never recalculated). Older snapshots are thinned to keep the save small. Changed values are highlighted.' })
      ]);
    }

    /* --- League Radar ------------------------------------------------------------------------------ */
    function radarView(s) {
      var Rd = R(), f = state.radar.filters, items = Rd.scan(s), shown = Rd.filter(items, f), counts = Rd.counts(items, f);
      var mine = s.watchlist.radar.presets;
      var typeOf = {};
      Rd.TYPES.forEach(function (t) { typeOf[t.id] = t; });
      function field(id, label, control) { return el('div', { class: 'hd-field st-field' }, [el('label', { class: 'hd-label', for: id, text: label }), control]); }
      function sel(id, key, opts, value) { return el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: id, 'data-wt-rf': key }, opts.map(function (o) { return el('option', { value: o[0], text: o[1], selected: String(o[0]) === String(value == null ? '' : value) }); }))]); }
      function numIn(id, key, value, min, max, step) { return el('input', { class: 'hd-input wt-num', id: id, type: 'number', inputmode: 'numeric', min: String(min), max: String(max), step: step || '1', 'data-wt-rf': key, value: value == null ? '' : String(value) }); }
      var presetOpts = [el('option', { value: '', text: 'Custom filters', selected: !state.radar.preset })].concat([
        el('optgroup', { label: 'Scouting targets' }, Rd.PRESETS.map(function (p) { return el('option', { value: 'b:' + p.id, text: p.name, selected: state.radar.preset === 'b:' + p.id }); })),
        mine.length ? el('optgroup', { label: 'Your presets' }, mine.map(function (p) { return el('option', { value: 'u:' + p.id, text: p.name, selected: state.radar.preset === 'u:' + p.id }); })) : null
      ]);
      var out = [el('p', { class: 'wt-sub wt-radar-intro', text: 'Opportunities across the league today, found from public records: confirmed trade requests, expiring contracts, form, injuries, standings, cap sheets, the draft order and upcoming games. Labels marked “analysis” are observations, not what a team will do. Tap a star to watch something — nothing is added for you.' })];
      out.push(el('div', { class: 'st-filters wt-filters wt-presets' }, [
        field('wt-preset', 'Scouting preset', el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'wt-preset', 'data-wt-preset': '1' }, presetOpts)])),
        state.radar.preset.indexOf('u:') === 0 ? el('button', { class: 'hd-btn', type: 'button', 'data-wt-delpreset': state.radar.preset.slice(2), text: 'Delete preset' }) : null,
        el('form', { class: 'wt-inline-form', 'data-wt-savepreset': '1' }, [
          el('label', { class: 'hd-visually-hidden', for: 'wt-preset-name', text: 'Preset name' }),
          el('input', { class: 'hd-input', id: 'wt-preset-name', type: 'text', maxlength: String(W().CONFIG.maxPresetName), placeholder: 'Name these filters' }),
          el('button', { class: 'hd-btn', type: 'submit', disabled: mine.length >= W().CONFIG.maxPresets ? true : null, text: 'Save preset' })
        ])
      ]));
      var teams = (s.teams || []).filter(function (t) { return t.id !== s.userTeamId; }).slice().sort(function (a, b) { return (a.city + a.name).localeCompare(b.city + b.name); });
      out.push(el('div', { class: 'st-filters wt-filters wt-radar-filters' }, [
        field('wt-rf-type', 'Opportunity', sel('wt-rf-type', 'type', [['', 'All types (' + Object.keys(counts).reduce(function (n, k) { return n + counts[k]; }, 0) + ')']].concat(Rd.TYPES.map(function (t) { return [t.id, t.label + ' (' + (counts[t.id] || 0) + ')']; })), f.type)),
        field('wt-rf-pos', 'Position', sel('wt-rf-pos', 'pos', [['', 'Any']].concat(POSITIONS.map(function (p) { return [p, p]; })), f.pos)),
        field('wt-rf-agemin', 'Age from', numIn('wt-rf-agemin', 'ageMin', f.ageMin, 16, 50)),
        field('wt-rf-agemax', 'Age to', numIn('wt-rf-agemax', 'ageMax', f.ageMax, 16, 50)),
        field('wt-rf-ovr', 'Min OVR', numIn('wt-rf-ovr', 'ovrMin', f.ovrMin, 1, 99)),
        field('wt-rf-pot', 'Min POT', numIn('wt-rf-pot', 'potMin', f.potMin, 1, 99)),
        field('wt-rf-contract', 'Contract', sel('wt-rf-contract', 'contract', [['', 'Any']].concat(Rd.CONTRACT.map(function (c) { return [c.id, c.label]; })), f.contract)),
        field('wt-rf-salary', 'Max salary ($M)', numIn('wt-rf-salary', 'salaryMax', f.salaryMax == null ? null : f.salaryMax / 1e6, 0, 100, '0.5')),
        field('wt-rf-team', 'Franchise', sel('wt-rf-team', 'team', [['', 'Any']].concat(teams.map(function (t) { return [t.id, t.city + ' ' + t.name]; })), f.team)),
        el('button', { class: 'hd-btn', type: 'button', 'data-wt-rreset': '1', text: 'Clear filters' })
      ]));
      out.push(el('p', { class: 'st-count', text: shown.length + (shown.length === 1 ? ' opportunity' : ' opportunities') + (shown.length !== items.length ? ' of ' + items.length : '') }));
      if (!shown.length) { out.push(el('p', { class: 'st-muted', text: 'Nothing matches these filters today.' })); return out; }
      shown = shown.slice().sort(function (a, b) {
        var ta = Rd.TYPES.indexOf(typeOf[a.type]), tb = Rd.TYPES.indexOf(typeOf[b.type]);
        if (f.type || ta === tb) return (a.date && b.date ? (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) : 0) || (a.sortKey || 0) - (b.sortKey || 0) || (b.ovr || 0) - (a.ovr || 0) || (b.amount || 0) - (a.amount || 0) || String(a.name).localeCompare(String(b.name));
        return ta - tb;
      });
      out.push(scroll('League Radar', el('table', { class: 'st-table wt-table wt-radar-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'League Radar opportunities' }),
        el('thead', null, [el('tr', null, ['', 'OPPORTUNITY', 'Name', 'TEAM', 'POS', 'AGE', 'OVR', 'POT', 'SALARY', 'CONTRACT', 'DETAILS'].map(function (h, i) {
          return el('th', { scope: 'col', class: i === 0 ? 'wt-col-star' : i === 2 ? 'st-col-id wt-col-name' : i === 1 || i === 3 || i === 4 || i >= 9 ? 'st-col-text' : null, text: h });
        }))]),
        el('tbody', null, shown.slice(0, state.radar.shown).map(function (x, i) {
          var mark, nameNode, teamNode;
          if (x.kind === 'game') {
            var on = W().isGameWatched(s, x.id);
            mark = el('button', { class: 'hd-btn wt-sm', type: 'button', 'data-wt-game': x.id, 'aria-pressed': String(on), 'aria-label': (on ? 'Stop watching ' : 'Watch ') + x.name, text: on ? 'Watching' : 'Watch' });
            nameNode = el('span', { class: 'wt-id-text' }, [el('span', { class: 'st-name', text: x.name }), el('span', { class: 'wt-sub', text: date(x.date) })]);
            teamNode = el('span', { class: 'wt-chips' }, x.teams.map(function (t) { return teamBadge(teamOf(s, t)); }));
          } else {
            mark = star(x.kind, x.id, x.name);
            nameNode = x.kind === 'player' ? el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': x.id, 'aria-haspopup': 'dialog', text: x.name })
              : x.kind === 'team' ? el('button', { class: 'st-player', type: 'button', 'data-wt-team': x.id, text: x.name }) : el('span', { class: 'st-name', text: x.name });
            teamNode = x.teamId ? teamBadge(teamOf(s, x.teamId)) : el('span', { class: 'st-muted', text: x.kind === 'player' ? 'FA' : '—' });
          }
          var cc = x.contract ? Rd.CONTRACT.filter(function (c) { return c.id === x.contract; })[0] : null;
          return el('tr', { class: i % 2 ? 'is-alt' : null }, [
            el('td', { class: 'wt-col-star' }, [mark]),
            el('td', { class: 'st-col-text' }, [el('span', { class: 'wt-chip wt-type-' + x.type, text: typeOf[x.type] ? typeOf[x.type].label : x.type })]),
            el('th', { scope: 'row', class: 'st-col-id wt-col-name' }, [nameNode]),
            el('td', { class: 'st-col-text' }, [teamNode]),
            el('td', { class: 'st-col-text', text: dash(x.pos) }), el('td', { text: dash(x.age) }),
            x.kind === 'player' ? rating(x.ovr) : el('td', { text: '—' }), x.kind === 'player' ? rating(x.pot) : el('td', { text: '—' }),
            el('td', { text: x.kind === 'player' ? money(x.salary) : '—' }),
            el('td', { class: 'st-col-text', text: cc ? cc.label : '—' }),
            el('td', { class: 'st-col-text wt-col-latest' }, [el('span', { class: 'wt-latest', text: x.headline }), x.detail ? el('span', { class: 'wt-sub', text: x.detail + (x.previous ? ' Last meeting: ' + x.previous + '.' : '') }) : null])
          ]);
        }))
      ])));
      if (shown.length > state.radar.shown) out.push(el('button', { class: 'hd-btn wt-more', type: 'button', 'data-wt-rmore': '1', text: 'Show more (' + (shown.length - state.radar.shown) + ')' }));
      return out;
    }

    /* --- Activity & Alerts --------------------------------------------------------------------- */
    function alertsView(s) {
      var f = state.alerts;
      var list = W().alerts(s, { category: f.category, kind: f.kind || null, unread: f.unread, importance: f.importance ? Number(f.importance) : null, delivered: !f.held });
      var total = s.watchlist.alerts.length, unread = W().unreadCount(s), held = W().held(s), freq = s.watchlist.prefs.frequency;
      var out = [el('div', { class: 'st-filters wt-filters wt-freq' }, [
        el('div', { class: 'hd-field st-field' }, [
          el('label', { class: 'hd-label', for: 'wt-freq', text: 'Notifications' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'wt-freq', 'data-wt-freq': '1' }, W().FREQUENCIES.map(function (o) { return el('option', { value: o.id, text: o.label, selected: o.id === freq }); }))])
        ]),
        el('p', { class: 'wt-sub wt-freq-note', text: {
          all: 'Every alert counts toward the badge as soon as it happens.', significant: 'Only notable and major alerts count toward the badge; minor ones (streaks, small role shifts) stay in the feed.',
          daily: 'Alerts are delivered the morning after, as one daily batch.', weekly: 'Alerts are delivered each Monday as a weekly digest.', muted: 'Nothing counts toward the badge. Alerts are still recorded.' }[freq] })
      ]), el('div', { class: 'st-filters wt-filters' }, [
        el('div', { class: 'hd-field st-field' }, [
          el('label', { class: 'hd-label', for: 'wt-acat', text: 'Category' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'wt-acat', 'data-wt-aset': 'category' }, W().ALERT_CATEGORIES.map(function (c) { return el('option', { value: c.id, text: c.label, selected: c.id === f.category }); }))])
        ]),
        el('div', { class: 'hd-field st-field' }, [
          el('label', { class: 'hd-label', for: 'wt-akind', text: 'About' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'wt-akind', 'data-wt-aset': 'kind' }, [['', 'Everything'], ['player', 'Players'], ['team', 'Teams'], ['pick', 'Draft picks'], ['game', 'Watched games']].map(function (o) { return el('option', { value: o[0], text: o[1], selected: o[0] === f.kind }); }))])
        ]),
        el('div', { class: 'hd-field st-field' }, [
          el('label', { class: 'hd-label', for: 'wt-aimp', text: 'Importance' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'wt-aimp', 'data-wt-aset': 'importance' }, [['', 'Any'], ['2', 'Notable and major'], ['3', 'Major only']].map(function (o) { return el('option', { value: o[0], text: o[1], selected: o[0] === f.importance }); }))])
        ]),
        el('label', { class: 'wt-check' }, [el('input', { type: 'checkbox', 'data-wt-aset': 'unread', checked: f.unread }), el('span', { text: 'Unread only' })]),
        el('label', { class: 'wt-check' }, [el('input', { type: 'checkbox', 'data-wt-aset': 'held', checked: f.held }), el('span', { text: 'Include held alerts' })]),
        el('button', { class: 'hd-btn', type: 'button', 'data-wt-allread': '1', disabled: unread ? null : true, text: 'Mark all read' })
      ])];
      if (!total) { out.push(emptyPanel('No alerts yet', 'Alerts appear as things happen to the players and teams you watch: trades, signings, releases, injuries and returns, trade requests, hot and cold streaks, role changes, milestones, award-race moves, contract milestones, rivalry developments and retirements. Each is dated in game time.')); return out; }
      out.push(el('p', { class: 'st-count', text: list.length + (list.length === 1 ? ' alert' : ' alerts') + ' · ' + unread + ' unread' +
        (held.count && !f.held ? ' · ' + held.count + ' held by your notification setting' + (held.next ? ' (next delivery ' + date(held.next) + ')' : '') : '') }));
      if (!list.length) { out.push(el('p', { class: 'st-muted', text: 'No alerts match these filters.' })); return out; }
      out.push(el('ol', { class: 'wt-alerts' }, list.slice(0, f.shown).map(function (a) {
        var e = a.kind === 'game' ? null : entryOf(s, a.kind, a.entityId);
        var cat = W().ALERT_CATEGORIES.filter(function (c) { return c.id === a.category; })[0];
        var link = a.kind === 'player' && W().findPlayer(s, a.entityId)
          ? el('button', { class: 'wt-alert-head pp-trigger', type: 'button', 'data-player-id': a.entityId, 'aria-haspopup': 'dialog', text: a.headline })
          : a.kind === 'team' && teamOf(s, a.entityId) ? el('button', { class: 'wt-alert-head', type: 'button', 'data-wt-team': a.entityId, text: a.headline })
          : a.kind === 'pick' && e ? el('button', { class: 'wt-alert-head', type: 'button', 'data-wt-open': 'pick:' + a.entityId, text: a.headline }) : el('span', { class: 'wt-alert-head', text: a.headline });
        return el('li', { class: 'wt-alert' + (a.read ? '' : ' is-unread') }, [
          el('span', { class: 'wt-dot', 'aria-hidden': 'true' }),
          el('div', { class: 'wt-alert-main' }, [
            el('p', { class: 'wt-alert-meta' }, [el('time', { datetime: a.date, text: date(a.date) }), el('span', { text: ' · ' + (cat ? cat.label : a.category) }),
              (a.importance || 2) !== 2 ? el('span', { class: 'wt-imp is-' + (a.importance === 3 ? 'major' : 'minor'), text: importanceLabel(a.importance) }) : null,
              f.held && !W().delivered(s, a) ? el('span', { class: 'wt-imp is-held', text: 'Held' }) : null, a.read ? null : el('span', { class: 'hd-visually-hidden', text: ' · unread' })]),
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
        var m = split(v), e = entryOf(live(), m.kind, m.id);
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
      if ((v = t.getAttribute('data-wt-open'))) { state.tab = 'teams'; state.filter = ''; state.selected = v; draw('#wt-manage-title'); return; }
      if ((v = t.getAttribute('data-wt-game'))) {
        var gon = !W().isGameWatched(live(), v);
        commit(function (s) { return W().watchGame(s, v, gon); }, gon ? 'Game added to your watched games: you’ll get the result.' : 'Game removed from your watched games.', '[data-wt-game="' + v + '"]'); return;
      }
      if (t.hasAttribute('data-wt-mumore')) { state.muShown += 12; draw(); return; }
      if (t.hasAttribute('data-wt-rmore')) { state.radar.shown += PAGE; draw(); return; }
      if (t.hasAttribute('data-wt-rreset')) { state.radar.filters = R().cleanFilter({}); state.radar.preset = ''; state.radar.shown = PAGE; draw('[data-wt-rreset]'); return; }
      if ((v = t.getAttribute('data-wt-delpreset'))) { commit(function (s) { return W().removePreset(s, v); }, 'Preset deleted.', '#wt-preset').then(function () { state.radar.preset = ''; draw('#wt-preset'); }); return; }
    });
    root.addEventListener('change', function (ev) {
      var t = ev.target, k;
      if (t.hasAttribute('data-wt-filter')) { state.filter = t.value; draw('#wt-filter'); return; }
      if ((k = t.getAttribute('data-wt-rf'))) {
        var raw = t.value, f2 = Object.assign({}, state.radar.filters);
        f2[k] = k === 'salaryMax' ? (raw === '' || !isFinite(Number(raw)) ? null : Math.round(Number(raw) * 1e6)) : raw;
        state.radar.filters = R().cleanFilter(f2); state.radar.preset = ''; state.radar.shown = PAGE;
        draw('[data-wt-rf="' + k + '"]'); return;
      }
      if (t.hasAttribute('data-wt-preset')) {
        var pv = t.value, src = pv.indexOf('b:') === 0 ? R().PRESETS : live().watchlist.radar.presets;
        var pr = src.filter(function (x) { return x.id === pv.slice(2); })[0];
        state.radar.preset = pr ? pv : ''; state.radar.filters = R().cleanFilter(pr ? pr.filters : {}); state.radar.shown = PAGE;
        draw('#wt-preset'); return;
      }
      if (t.hasAttribute('data-wt-freq')) { var fq = t.value; commit(function (s) { return W().setFrequency(s, fq); }, 'Notification setting saved.', '#wt-freq'); return; }
      if ((k = t.getAttribute('data-wt-aset'))) {
        state.alerts[k] = k === 'unread' || k === 'held' ? t.checked : t.value; state.alerts.shown = PAGE;
        draw('[data-wt-aset="' + k + '"]');
      }
    });
    root.addEventListener('submit', function (ev) {
      var f = ev.target, sel = selectedEntry(live());
      ev.preventDefault();
      if (f.hasAttribute('data-wt-savepreset')) {
        var pname = f.querySelector('input').value, saved = null;
        if (!pname.trim()) return;
        commit(function (s) { saved = W().savePreset(s, pname, state.radar.filters); return !!saved; }, 'Preset saved.', '#wt-preset').then(function (ok) {
          if (ok && saved) { state.radar.preset = 'u:' + saved.id; draw('#wt-preset'); } else if (!ok) say('That preset couldn’t be saved (up to ' + W().CONFIG.maxPresets + ' presets).');
        });
        return;
      }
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
