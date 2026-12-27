/* ==========================================================================
   HOOPS DYNASTY — Stats section (league statistical database)
   Players / Teams / Lineups × Traditional / Advanced / Opponent tables from
   HDLeagueStats.table() (scripts/league-stats.js), which owns every number:
   this file only lays them out, rounds for display and keeps the filters.
   Styles: styles/stats.css

   - Filters (season, season type, mode, team, conference, division,
     position, minimums, search) are shared across categories and views,
     and kept per dynasty while the game is open.
   - Sorting is per view; ranks follow the sorted column (the model's).
   - Highlighting comes from the model (percentile among qualified rows,
     direction-aware, volume stats never ranked); a toggle turns it off.
   - Player names open profiles (delegated [data-player-id] in the shell);
     team names and logos open the team's page (ctx.openTeam) when the
     franchise still exists.

   HDStatsUI.render(container, save, ctx)
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function wstar(kind, id, label, node) { var U = window.HDWatchListUI; return U ? U.withStar(kind, id, label, node) : node; }   // the Watch List star (watchlist-ui.js)
  function LS() { return window.HDLeagueStats; }

  var VIEWS = [['players', 'Players'], ['teams', 'Teams'], ['lineups', 'Lineups']];
  var CATEGORIES = [['traditional', 'Traditional'], ['advanced', 'Advanced'], ['opponent', 'Opponent'], ['shotDefense', 'Shot Defense'], ['defense', 'Defense']];
  // the categories a view has (Shot Defense is a team stat: HDLeagueStats.COLUMNS)
  function categoriesOf(view) { return CATEGORIES.filter(function (c) { return !!LS().COLUMNS[view][c[0]]; }); }
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  var PAGE = 200;                       // rows drawn at a time (lineup tables can be long)
  var LINEUP_MIN_DEFAULT = 10;          // shared minutes: keeps tiny samples out by default

  var state = null;
  function defaults(save) {
    return { saveId: save.id, view: 'players', category: 'traditional', year: save.calendar.seasonYear, type: 'regular', mode: 'perGame',
      sort: {}, team: '', conference: '', division: '', position: '', minGp: '', minMin: '', minLineupMin: String(LINEUP_MIN_DEFAULT), minPoss: '',
      search: '', highlight: true, shown: PAGE };
  }

  /* --- formatting (display rounding only) ---------------------------------- */

  function fmt(v, f, mode) {
    if (v == null || typeof v === 'number' && !isFinite(v)) return '—';
    if (f === 'text') return String(v);
    var whole = mode === 'totals';
    switch (f) {
      case 'int': return String(Math.round(v));
      case 'n': return whole ? Math.round(v).toLocaleString() : v.toFixed(1);
      case 'min': return whole ? Math.round(v).toLocaleString() : v.toFixed(1);
      case 'pct': return (100 * v).toFixed(1);
      case 'pct3': return v.toFixed(3).replace(/^0/, '');
      case 'd1': return v.toFixed(1);
      case 'd2': return v.toFixed(2);
      case 'd3': return v.toFixed(3).replace(/^(-?)0/, '$1');
      case 'signed': { var s = whole ? Math.round(v) : Math.round(v * 10) / 10; var t = whole ? String(Math.abs(s)) : Math.abs(s).toFixed(1); return (s > 0 ? '+' : s < 0 ? '−' : '') + t; }
      case 'signed1': { var r = Math.round(v * 10) / 10; return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(1); }
      default: return String(v);
    }
  }
  function intOr(s) { var n = parseInt(String(s).replace(/[^0-9]/g, ''), 10); return isNaN(n) || n <= 0 ? 0 : n; }
  function initials(name) { var p = String(name).split(' '); return p.length > 1 ? p[0].charAt(0) + '. ' + p.slice(1).join(' ') : name; }

  /* --- options --------------------------------------------------------------- */

  function seasonTypes(save, year) {
    var have = LS().types(save, year);
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[year];
    var playIn = (s && (typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js')).ofSeason(s).playIn) || have.indexOf('play-in') !== -1;
    var pre = (s && s.games.some(function (g) { return g.phase === 'preseason'; })) || have.indexOf('preseason') !== -1;
    return LS().TYPES.filter(function (t) { return t === 'regular' || t === 'playoffs' || (t === 'play-in' && playIn) || (t === 'preseason' && pre); });
  }
  function seasonTeams(save, year) {
    var S = window.HDSchedule, s = save.schedule && save.schedule.seasons && save.schedule.seasons[year];
    var ids = s && s.teams ? Object.keys(s.teams) : save.teams.map(function (t) { return t.id; });
    return ids.map(function (id) {
      var i = S.identity(save, year, id) || save.teams.filter(function (t) { return t.id === id; })[0] || { fullName: id };
      return { id: id, name: i.fullName || id, abbr: i.abbreviation || '', conference: i.conference, division: i.division };
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  function select(id, label, value, opts, attrs) {
    return el('div', { class: 'hd-field st-field' }, [
      el('label', { class: 'hd-label', for: id, text: label }),
      el('div', { class: 'hd-select-wrap' }, [
        el('select', Object.assign({ class: 'hd-select', id: id }, attrs || {}), opts.map(function (o) {
          return el('option', { value: o[0], text: o[1], selected: String(o[0]) === String(value) });
        }))
      ])
    ]);
  }
  function number(id, label, value, attr, hint) {
    return el('div', { class: 'hd-field st-field st-field-num' }, [
      el('label', { class: 'hd-label', for: id, text: label }),
      el('input', { class: 'hd-input', id: id, type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '0', value: value, 'data-st-num': attr, title: hint || null })
    ]);
  }

  /* --- render ---------------------------------------------------------------- */

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = defaults(save);
    var years = LS().years(save);
    if (years.indexOf(state.year) === -1) state.year = save.calendar.seasonYear;

    var root = el('div', { class: 'st-root' });
    container.appendChild(root);
    var tableHost, lastSort = null;

    function query() {
      var lineups = state.view === 'lineups';
      return {
        view: state.view, category: state.category, year: state.year, type: state.type, mode: state.mode,
        sort: state.sort[state.view], team: state.team || null, conference: state.conference || null, division: state.division || null,
        position: state.view === 'players' ? state.position || null : null,
        minGp: intOr(state.minGp), minMin: intOr(lineups ? state.minLineupMin : state.view === 'players' ? state.minMin : ''),
        minPoss: lineups ? intOr(state.minPoss) : 0, search: state.search
      };
    }

    function draw() {
      root.textContent = '';
      var types = seasonTypes(save, state.year);
      if (types.indexOf(state.type) === -1) state.type = 'regular';
      var modes = LS().MODES[state.view];
      if (modes.indexOf(state.mode) === -1) state.mode = 'perGame';
      var teams = seasonTeams(save, state.year);
      if (state.team && !teams.some(function (t) { return t.id === state.team; })) state.team = '';
      var confs = (save.league.conferences || []).map(function (c) { return [c.id, c.name]; });
      var divs = (save.league.divisions || []).map(function (d) { return [d.id, d.name]; });

      // views and categories
      root.appendChild(el('div', { class: 'st-tabs-row' }, [
        el('div', { class: 'sc-tabs st-views', role: 'tablist', 'aria-label': 'Statistics' }, VIEWS.map(function (v) {
          return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.view === v[0]), 'data-st-view': v[0], text: v[1] });
        })),
        el('div', { class: 'st-cats', role: 'group', 'aria-label': 'Category' }, categoriesOf(state.view).map(function (c) {
          return el('button', { class: 'st-cat', type: 'button', 'aria-pressed': String(state.category === c[0]), 'data-st-cat': c[0], text: c[1] });
        }))
      ]));

      // filters
      var f = [
        select('st-year', 'Season', state.year, years.map(function (y) { return [y, window.HDSeason.label(y)]; }), { 'data-st-set': 'year' }),
        select('st-type', 'Season type', state.type, types.map(function (t) { return [t, LS().TYPE_LABELS[t]]; }), { 'data-st-set': 'type' }),
        select('st-mode', 'Display', state.mode, modes.map(function (m) { return [m, LS().MODE_LABELS[m]]; }), { 'data-st-set': 'mode' })
      ];
      var more = [
        select('st-team', 'Team', state.team, [['', 'All teams']].concat(teams.map(function (t) { return [t.id, t.name]; })), { 'data-st-set': 'team' }),
        select('st-conf', 'Conference', state.conference, [['', 'All conferences']].concat(confs), { 'data-st-set': 'conference' })
      ];
      if (divs.length) more.push(select('st-div', 'Division', state.division, [['', 'All divisions']].concat(divs), { 'data-st-set': 'division' }));
      if (state.view === 'players') more.push(select('st-pos', 'Position', state.position, [['', 'All positions']].concat(POSITIONS.map(function (p) { return [p, p]; })), { 'data-st-set': 'position' }));
      if (state.view !== 'teams') more.push(number('st-mingp', 'Min. games', state.minGp, 'minGp'));
      if (state.view === 'players') more.push(number('st-minmin', 'Min. minutes', state.minMin, 'minMin', 'Total minutes played'));
      if (state.view === 'lineups') {
        more.push(number('st-minlu', 'Min. shared min.', state.minLineupMin, 'minLineupMin', 'Total minutes the five played together'));
        more.push(number('st-minposs', 'Min. possessions', state.minPoss, 'minPoss', 'Offensive possessions together'));
      }
      var placeholder = state.view === 'players' ? 'Player or team' : state.view === 'teams' ? 'Team' : 'Player or team';
      root.appendChild(el('div', { class: 'st-filters' }, f.concat([
        el('div', { class: 'hd-field st-field st-search' }, [
          el('label', { class: 'hd-label', for: 'st-search', text: 'Search' }),
          el('input', { class: 'hd-input', id: 'st-search', type: 'search', autocomplete: 'off', placeholder: placeholder, value: state.search, 'data-st-search': '' })
        ])
      ])));
      if (state.moreOpen == null) state.moreOpen = !window.matchMedia('(max-width: 640px)').matches;
      var active = (state.team ? 1 : 0) + (state.conference ? 1 : 0) + (state.division ? 1 : 0) + (state.view === 'players' && state.position ? 1 : 0) +
        (state.view !== 'teams' && intOr(state.minGp) ? 1 : 0) + (state.view === 'players' && intOr(state.minMin) ? 1 : 0) +
        (state.view === 'lineups' && intOr(state.minLineupMin) ? 1 : 0) + (state.view === 'lineups' && intOr(state.minPoss) ? 1 : 0);
      var det = el('details', { class: 'st-more-filters', open: state.moreOpen, 'data-st-more-filters': '' }, [
        el('summary', { text: 'More filters' + (active ? ' (' + active + ' on)' : '') }),
        el('div', { class: 'st-filters' }, more)
      ]);
      det.addEventListener('toggle', function () { state.moreOpen = det.open; });
      root.appendChild(det);
      root.appendChild(el('div', { class: 'st-actions' }, [
        el('label', { class: 'st-toggle' }, [
          el('input', { type: 'checkbox', checked: state.highlight, 'data-st-highlight': '' }),
          el('span', { text: 'Highlight standout numbers' })
        ]),
        el('button', { class: 'hd-btn is-quiet st-reset', type: 'button', 'data-st-reset': '', text: 'Reset filters' })
      ]));

      tableHost = el('div', { class: 'st-table-host' });
      root.appendChild(tableHost);
      drawTable();
    }

    function drawTable() {
      tableHost.textContent = '';
      var q = query(), res = LS().table(save, q);
      var cov = res.coverage;
      var label = { players: 'players', teams: 'teams', lineups: 'lineups' }[state.view];

      // notes: on-court data coverage, unavailable metrics
      var notes = [];
      var usesOnCourt = state.view === 'lineups' || state.category === 'opponent' && state.view === 'players' ||
        state.category === 'advanced' && state.view === 'players' || state.view === 'players' && state.mode === 'per100';
      if (cov.games > 0 && usesOnCourt && !cov.complete) {
        notes.push((state.view === 'lineups' ? 'Lineup' : 'On-court') + ' numbers cover ' + Math.round(cov.tracked) + ' of ' + cov.games +
          ' games. Games played before lineup tracking was added aren’t included.');
      }
      if (state.view === 'players' && state.category === 'advanced') notes.push('Win Shares and Box Plus/Minus follow Basketball-Reference’s methods (BPM 2.0); VORP = (BPM + 2.0) × share of team minutes × team games / 82.');
      if (state.category === 'shotDefense') {
        var sc = LS().shotDefenseCoverage(save, state.year, state.type);
        notes.push('How open the opponent’s field-goal attempts were, from the game engine’s contest level on every shot (heaves and shots missed while fouled aren’t field-goal attempts). Ranks follow the sorted column.' +
          (sc.tracked < sc.games ? ' Covers ' + Math.round(sc.tracked) + ' of ' + Math.round(sc.games) + ' games: games played before contest levels were added have none.' : '') +
          ' FG% by level isn’t highlighted: how open a shot is depends on the defense, whether it falls on the shooter.');
      }
      if (state.category === 'defense') {
        var dc = LS().defenseCoverage(save, state.year, state.type);
        notes.push('Defensive tracking from the game engine’s defensive actions: deflections (steals included), contests (shots defended at a contested level, plus shots contested as the help), shots defended and the opponent’s FG% on them, forced turnovers (steals + charges drawn), help rotations, closeouts after the help, and breakdowns charged. TRK counts the tracked games; per-game values are over those games.' +
          (dc.tracked < dc.games ? ' Covers ' + Math.round(dc.tracked) + ' of ' + Math.round(dc.games) + ' games: games played before the defensive actions were added have none.' : '') +
          ' Shots defended, help rotations and closeouts aren’t highlighted: they follow minutes and the scheme.');
      }
      if (state.view === 'players' && state.category === 'opponent') notes.push('Opponent production while the player was on the court, not individual matchups.');
      if (state.view === 'players' && !state.team) notes.push('A player who played for more than one team shows one combined row (e.g. 2TM). Pick a team to see the player’s stats with that team.');

      if (!cov.games) {
        tableHost.appendChild(el('div', { class: 'st-empty' }, [
          el('p', { class: 'st-empty-title', text: 'No ' + LS().TYPE_LABELS[state.type] + ' games yet' }),
          el('p', { text: 'Statistics appear here once games in ' + window.HDSeason.label(state.year) + ' are played.' })
        ]));
        return;
      }
      tableHost.appendChild(el('p', { class: 'st-count', role: 'status', text: res.rows.length === res.total ? res.rows.length + ' ' + label :
        res.rows.length + ' of ' + res.total + ' ' + label }));
      if (!res.rows.length) {
        tableHost.appendChild(el('div', { class: 'st-empty' }, [
          el('p', { class: 'st-empty-title', text: 'Nothing matches these filters' }),
          el('button', { class: 'hd-btn', type: 'button', 'data-st-reset': '', text: 'Reset filters' })
        ]));
        notes.forEach(function (n) { tableHost.appendChild(el('p', { class: 'st-note', text: n })); });
        return;
      }

      var cols = res.columns, sort = res.sort, user = save.userTeamId;
      lastSort = sort;
      var idLabel = state.view === 'players' ? 'Player' : state.view === 'teams' ? 'Team' : 'Lineup';
      var idCol = { id: 'name', label: idLabel, title: state.view === 'lineups' ? 'The five players on the floor together' : idLabel };
      var extra = state.view === 'teams' ? [] : [{ id: '_team', label: 'TEAM', title: 'Team (2TM, 3TM: played for more than one team)', fmt: 'text', nosort: true }];

      function th(c, cls) {
        var active = sort.key === c.id, dir = active ? sort.dir : null;
        var attrs = { scope: 'col', class: cls || null, 'aria-sort': active ? (dir === 'asc' ? 'ascending' : 'descending') : null };
        if (c.nosort) return el('th', attrs, [el('abbr', { title: c.title, text: c.label })]);
        return el('th', attrs, [el('button', { class: 'st-sort', type: 'button', 'data-st-sort': c.id, title: c.title,
          'aria-label': c.label + (c.title && c.title !== c.label ? ', ' + c.title : '') + (active ? (dir === 'asc' ? ', sorted ascending' : ', sorted descending') : ', sort') }, [
          el('abbr', { title: c.title, text: c.label }), el('span', { class: 'st-arrow', 'aria-hidden': 'true', text: active ? (dir === 'asc' ? '▲' : '▼') : '' })
        ])]);
      }

      function teamCell(t, year) {
        if (!t) return el('span', { class: 'st-muted', text: '—' });
        var inner = [t.logo ? el('img', { src: t.logo, alt: '', width: '20', height: '20', loading: 'lazy' }) : null, el('span', { class: 'st-abbr', text: t.abbr })];
        return t.exists && ctx && ctx.openTeam
          ? el('button', { class: 'st-team', type: 'button', 'data-st-team': t.id, title: t.name, 'aria-label': t.name + ' (open team)' }, inner)
          : el('span', { class: 'st-team', title: t.name }, inner);
      }

      function idCell(r) {
        if (r.kind === 'player') {
          return wstar('player', r.playerId, r.name, el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': r.playerId, 'data-season': String(state.year), 'aria-haspopup': 'dialog', title: r.name }, [
            el('span', { class: 'st-name', text: r.name })
          ]));
        }
        if (r.kind === 'team') {
          var t = r.team;
          var inner = [t.logo ? el('img', { src: t.logo, alt: '', width: '24', height: '24', loading: 'lazy' }) : null,
            el('span', { class: 'st-abbr st-abbr-team', text: t.abbr }), el('span', { class: 'st-name', text: t.name })];
          return t.exists && ctx && ctx.openTeam ? el('button', { class: 'st-team st-team-row', type: 'button', 'data-st-team': t.id, 'aria-label': t.name + ' (open team)' }, inner)
            : el('span', { class: 'st-team st-team-row' }, inner);
        }
        return el('span', { class: 'st-lineup' }, r.players.map(function (p, i) {
          return el('span', { class: 'st-lu-p' }, [
            el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': p.id, 'data-season': String(state.year), 'aria-haspopup': 'dialog', title: p.name, text: initials(p.name) }),
            i < r.players.length - 1 ? el('span', { class: 'st-sep', 'aria-hidden': 'true', text: ',' }) : null
          ]);
        }));
      }

      var rows = res.rows.slice(0, state.shown);
      var table = el('table', { class: 'st-table st-' + state.view + (state.highlight ? ' is-hl' : '') }, [
        el('caption', { class: 'hd-visually-hidden', text: idLabel + ' statistics, ' + CATEGORIES.filter(function (c) { return c[0] === state.category; })[0][1] + ', ' +
          LS().MODE_LABELS[state.mode] + ', ' + window.HDSeason.label(state.year) + ' ' + LS().TYPE_LABELS[state.type] }),
        el('thead', null, [el('tr', null, [
          el('th', { scope: 'col', class: 'st-col-rk' }, [el('abbr', { title: 'Rank by the sorted column', text: 'RK' })]),
          th(idCol, 'st-col-id')
        ].concat(extra.map(function (c) { return th(c, 'st-col-tm'); }), cols.map(function (c) { return th(c, c.fmt === 'text' ? 'st-col-text' : null); })))]),
        el('tbody', null, rows.map(function (r, i) {
          var isUser = r.teams.some(function (t) { return t.id === user; });
          return el('tr', { class: [i % 2 ? 'is-alt' : '', isUser ? 'is-user' : ''].join(' ').trim() || null }, [
            el('td', { class: 'st-col-rk', text: r.rank == null ? '—' : String(r.rank) }),
            el('th', { scope: 'row', class: 'st-col-id' }, [idCell(r)])
          ].concat(extra.map(function () {
            return el('td', { class: 'st-col-tm' }, [r.team ? teamCell(r.team) : el('span', { class: 'st-abbr', title: r.teams.map(function (t) { return t.name; }).join(', '), text: r.teams.length + 'TM' })]);
          }), cols.map(function (c) {
            var hl = r.hl && r.hl[c.id];
            return el('td', { class: [c.fmt === 'text' ? 'st-col-text' : '', sort.key === c.id ? 'is-sorted' : '', hl ? 'hl-' + hl : ''].join(' ').trim() || null, text: fmt(r.v[c.id], c.fmt, state.mode) });
          })));
        }))
      ]);
      tableHost.appendChild(el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': idLabel + ' statistics table (scrolls)' }, [table]));
      if (res.rows.length > rows.length) {
        tableHost.appendChild(el('button', { class: 'hd-btn st-more', type: 'button', 'data-st-more': '', text: 'Show ' + Math.min(PAGE, res.rows.length - rows.length) + ' more (' + (res.rows.length - rows.length) + ' left)' }));
      }
      if (state.highlight) {
        tableHost.appendChild(el('ul', { class: 'st-legend', 'aria-label': 'Highlight key' }, [
          ['hl-elite', 'Top 10%'], ['hl-good', 'Top 30%'], ['hl-poor', 'Bottom 25%'], ['hl-bad', 'Bottom 10%']
        ].map(function (k) { return el('li', null, [el('span', { class: 'st-key ' + k[0], 'aria-hidden': 'true' }), document.createTextNode(k[1])]); }).concat([
          el('li', { class: 'st-legend-note', text: 'Among qualified ' + label + '; lower is better where it should be. Volume stats aren’t highlighted.' })
        ])));
      }
      notes.forEach(function (n) { tableHost.appendChild(el('p', { class: 'st-note', text: n })); });
    }

    // --- events ---
    root.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-st-view]'))) { state.view = b.getAttribute('data-st-view'); state.shown = PAGE;
        if (!LS().COLUMNS[state.view][state.category]) state.category = 'traditional'; draw(); focusSel('[data-st-view="' + state.view + '"]'); return; }
      if ((b = e.target.closest('[data-st-cat]'))) { state.category = b.getAttribute('data-st-cat'); state.shown = PAGE; draw(); focusSel('[data-st-cat="' + state.category + '"]'); return; }
      if ((b = e.target.closest('[data-st-sort]'))) {
        var key = b.getAttribute('data-st-sort'), cur = lastSort || LS().DEFAULT_SORT[state.view];
        var lowFirst = key === 'name' || LS().COLUMNS[state.view][state.category].some(function (c) { return c.id === key && c.better === 'low'; });
        state.sort[state.view] = cur.key === key ? { key: key, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key: key, dir: lowFirst ? 'asc' : 'desc' };
        drawTable(); focusSel('[data-st-sort="' + key + '"]'); return;
      }
      if ((b = e.target.closest('[data-st-reset]'))) {
        var keep = { view: state.view, category: state.category, highlight: state.highlight, sort: state.sort };
        state = Object.assign(defaults(save), keep); draw(); focusSel('[data-st-reset]'); return;
      }
      if ((b = e.target.closest('[data-st-more]'))) { state.shown += PAGE; drawTable(); return; }
      if ((b = e.target.closest('[data-st-team]'))) { if (ctx && ctx.openTeam) ctx.openTeam(b.getAttribute('data-st-team'), state.year); }
    });
    root.addEventListener('change', function (e) {
      var t = e.target, k = t.getAttribute('data-st-set');
      if (k) {
        state[k] = k === 'year' ? Number(t.value) : t.value;
        if (k === 'year') { state.team = ''; }
        state.shown = PAGE; draw(); focusSel('#' + t.id); return;
      }
      if (t.hasAttribute('data-st-highlight')) { state.highlight = t.checked; drawTable(); }
    });
    var timer = null;
    root.addEventListener('input', function (e) {
      var t = e.target;
      if (t.hasAttribute('data-st-search')) state.search = t.value;
      else if (t.hasAttribute('data-st-num')) state[t.getAttribute('data-st-num')] = t.value.replace(/[^0-9]/g, '');
      else return;
      clearTimeout(timer);
      timer = setTimeout(function () { state.shown = PAGE; drawTable(); }, 180);
    });
    function focusSel(sel) { var n = root.querySelector(sel); if (n) n.focus({ preventScroll: true }); }

    draw();
  }

  // Open on a given table next time the section renders (League leaders' "View full leaders")
  function show(save, opts) {
    opts = opts || {};
    var st = defaults(save);
    st.view = 'players'; st.category = opts.category || 'traditional'; st.mode = opts.mode || 'perGame';
    if (opts.year != null) st.year = opts.year;
    if (opts.sortKey) st.sort.players = { key: opts.sortKey, dir: 'desc' };
    state = st;
  }

  window.HDStatsUI = { render: render, show: show };
})();
