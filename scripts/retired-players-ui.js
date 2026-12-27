/* ==========================================================================
   HOOPS DYNASTY — Retired Players archive and Career Accolades (UI)
   Lays out HDRetiredPlayers (scripts/retired-players.js), which owns every
   value. Styles: styles/retired-players.css (the table builds on the Stats
   table look, styles/stats.css).

   - render(container, save, ctx): the Retired Players section. Every retired
     player (sortable table, default newest retirement first, pages of PAGE):
     player, position, nationality, draft, debut and final seasons, retirement
     date and age, seasons, games, points, rebounds, assists, major awards,
     championships, last team. Search (name or last team) and filters for
     retirement season, draft class, position, nationality and franchise (any
     franchise he played for here). Names open the full profile.
   - accoladesSection(ctx): the profile's Career Accolades (active and retired
     players; not prospects): championships, MVP, Finals MVP, DPOY, All-Star,
     All-League, All-Defensive, ROY, MIP, Sixth Man / Woman, statistical titles
     (seasons in the tooltip and text). Only honors with a count are shown.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  var DASH = '—', PAGE = 50;
  function RP() { return window.HDRetiredPlayers; }
  function Sn() { return window.HDSeason; }
  function num(n) { return n == null ? DASH : Number(n).toLocaleString('en-US'); }
  function seasonLabel(y) { return y == null ? DASH : Sn().label(y); }

  var state = null;
  function defaults(save) {
    return { saveId: save.id, q: '', season: '', draftYear: '', position: '', nationality: '', teamId: '', hof: '', sort: { key: 'retired', dir: 'desc' }, page: 0 };
  }

  function countryName(code) {
    return code && window.HDPlayerBio && window.HDPlayerBio.countryName ? window.HDPlayerBio.countryName(code) : code || DASH;
  }

  function draftText(d) {
    if (!d) return DASH;
    if (d.undrafted) return 'Undrafted ' + d.year;
    return d.year + ' · R' + d.round + ' #' + d.pick;
  }
  function draftTitle(d) {
    if (!d) return 'No draft record';
    if (d.undrafted) return 'Undrafted in ' + d.year;
    return d.year + ' Draft, round ' + d.round + ', pick ' + d.pick + (d.overall ? ' (' + d.overall + ' overall)' : '') + (d.teamName ? ', ' + d.teamName : '');
  }

  function select(id, label, value, opts, key) {
    return el('div', { class: 'hd-field st-field' }, [
      el('label', { class: 'hd-label', for: id, text: label }),
      el('div', { class: 'hd-select-wrap' }, [
        el('select', { class: 'hd-select', id: id, 'data-rp-set': key }, opts.map(function (o) {
          return el('option', { value: o[0], text: o[1], selected: String(o[0]) === String(value) });
        }))
      ])
    ]);
  }

  var COLS = [
    { id: 'name', label: 'Player', cls: 'st-col-id rp-col-name', title: 'Player' },
    { id: 'pos', label: 'POS', cls: 'st-col-text', title: 'Primary position' },
    { id: 'nat', label: 'NAT', cls: 'st-col-text', title: 'Nationality' },
    { id: 'draft', label: 'DRAFT', cls: 'st-col-text', title: 'Draft year, round and pick' },
    { id: 'debut', label: 'DEBUT', cls: 'st-col-text', title: 'Professional debut season' },
    { id: 'final', label: 'FINAL', cls: 'st-col-text', title: 'Final season played in this league' },
    { id: 'retired', label: 'RETIRED', cls: 'st-col-text', title: 'Retirement date' },
    { id: 'age', label: 'AGE', title: 'Age at retirement' },
    { id: 'seasons', label: 'SEAS', title: 'Professional seasons' },
    { id: 'g', label: 'G', title: 'Career games (recorded regular season)' },
    { id: 'pts', label: 'PTS', title: 'Career points (recorded regular season)' },
    { id: 'trb', label: 'REB', title: 'Career rebounds (recorded regular season)' },
    { id: 'ast', label: 'AST', title: 'Career assists (recorded regular season)' },
    { id: 'awards', label: 'AWARDS', cls: 'st-col-text rp-col-awards', title: 'Major awards: MVP, Finals MVP, DPOY, All-League, All-Star, All-Defensive' },
    { id: 'champ', label: 'TITLES', title: 'Championships' },
    { id: 'team', label: 'LAST TEAM', cls: 'st-col-text', title: 'Most recent franchise' }
  ];

  function sortHead(sort) {
    return el('tr', null, COLS.map(function (c) {
      var active = sort.key === c.id, dir = active ? sort.dir : null;
      return el('th', { scope: 'col', class: c.cls || null, 'aria-sort': active ? (dir === 'asc' ? 'ascending' : 'descending') : null }, [
        el('button', { class: 'st-sort', type: 'button', title: c.title, 'data-rp-sort': c.id,
          'aria-label': c.title + (active ? (dir === 'asc' ? ', sorted ascending' : ', sorted descending') : ', sort') }, [
          el('abbr', { title: c.title, text: c.label }), el('span', { class: 'st-arrow', 'aria-hidden': 'true', text: active ? (dir === 'asc' ? '▲' : '▼') : '' })
        ])
      ]);
    }));
  }

  function rowEl(save, r, i) {
    var star = window.HDWatchListUI ? window.HDWatchListUI.star('player', r.id, r.name) : null;
    return el('tr', { class: (i % 2 ? 'is-alt' : '') || null }, [
      el('th', { scope: 'row', class: 'st-col-id rp-col-name' }, [
        el('span', { class: 'rp-id' }, [
          dom.portrait(r.portrait, { className: 'rp-portrait' }),
          el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': r.id, 'aria-haspopup': 'dialog', title: r.name }, [el('span', { class: 'st-name', text: r.name })]),
          window.HDHallOfFameUI ? window.HDHallOfFameUI.badge(save, r.id) : null,
          star
        ])
      ]),
      el('td', { class: 'st-col-text', text: r.position || DASH }),
      el('td', { class: 'st-col-text', title: countryName(r.nationality) }, r.nationality ? [
        el('span', { class: 'rp-nat' }, [el('span', { class: 'hd-flag', html: window.HDFlags.svg(r.nationality) }), el('span', { text: r.nationality })])
      ] : [document.createTextNode(DASH)]),
      el('td', { class: 'st-col-text', title: draftTitle(r.draft), text: draftText(r.draft) }),
      el('td', { class: 'st-col-text', text: seasonLabel(r.debutSeason) }),
      el('td', { class: 'st-col-text', text: seasonLabel(r.finalSeason) }),
      el('td', { class: 'st-col-text', text: r.retiredDate ? Sn().formatDate(r.retiredDate, 'medium') : DASH }),
      el('td', { text: r.age == null ? DASH : String(r.age) }),
      el('td', { text: String(r.seasons) }),
      el('td', { text: num(r.g) }),
      el('td', { text: num(r.pts) }),
      el('td', { text: num(r.trb) }),
      el('td', { text: num(r.ast) }),
      el('td', { class: 'st-col-text rp-col-awards', title: r.majors.join(', ') || null, text: r.majors.join(', ') || DASH }),
      el('td', { text: r.championships ? String(r.championships) : DASH }),
      el('td', { class: 'st-col-text', text: r.lastTeamName || DASH })
    ]);
  }

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = defaults(save);
    var root = el('div', { class: 'st-root rp-root' });
    container.appendChild(root);
    var all = RP().rows(save), opts = RP().options(save, all), tableHost;

    function draw() {
      root.textContent = '';
      if (!all.length) {
        root.appendChild(el('p', { class: 'rp-empty', text: 'No players have retired yet. Retirement decisions are made after the Finals each season, and every retired player is kept here.' }));
        return;
      }
      var seasonOpts = [['', 'All seasons']].concat(opts.seasons.map(function (y) { return [String(y), seasonLabel(y)]; }));
      var draftOpts = [['', 'All draft classes']].concat(opts.draftYears.map(function (y) { return [String(y), y + ' Draft']; }));
      if (opts.undrafted) draftOpts.push(['undrafted', 'Undrafted']);
      if (opts.noDraft) draftOpts.push(['none', 'No draft record']);
      root.appendChild(el('div', { class: 'st-filters' }, [
        el('div', { class: 'hd-field st-field st-search' }, [
          el('label', { class: 'hd-label', for: 'rp-search', text: 'Search' }),
          el('input', { class: 'hd-input', id: 'rp-search', type: 'search', autocomplete: 'off', placeholder: 'Player or team', value: state.q, 'data-rp-search': '' })
        ]),
        select('rp-season', 'Retired', state.season, seasonOpts, 'season'),
        select('rp-draft', 'Draft class', state.draftYear, draftOpts, 'draftYear'),
        select('rp-pos', 'Position', state.position, [['', 'All positions']].concat(opts.positions.map(function (p) { return [p, p]; })), 'position'),
        select('rp-nat', 'Nationality', state.nationality, [['', 'All nationalities']].concat(opts.nationalities.map(function (c) { return [c, countryName(c)]; })
          .sort(function (a, b) { return a[1].localeCompare(b[1]); })), 'nationality'),
        select('rp-team', 'Franchise', state.teamId, [['', 'All franchises']].concat(opts.teams.map(function (t) { return [t.id, t.name]; })), 'teamId'),
        window.HDHallOfFame ? select('rp-hof', 'Hall of Fame', state.hof, [['', 'All players'], ['members', 'Members'], ['not', 'Not inducted']], 'hof') : null
      ]));
      root.appendChild(el('div', { class: 'st-actions' }, [
        el('button', { class: 'hd-btn is-quiet st-reset', type: 'button', 'data-rp-reset': '', text: 'Reset filters' })
      ]));
      tableHost = el('div', { class: 'st-table-host' });
      root.appendChild(tableHost);
      drawTable();
    }

    function drawTable() {
      tableHost.textContent = '';
      var HF = window.HDHallOfFame;
      var list = RP().sort(RP().filter(all, state).filter(function (r) {
        return !state.hof || !HF || (state.hof === 'members') === HF.isMember(save, r.id);
      }), state.sort.key, state.sort.dir);
      var pages = Math.max(1, Math.ceil(list.length / PAGE));
      if (state.page >= pages) state.page = pages - 1;
      var since = all.reduce(function (m, r) { return r.recordedSince != null && (m == null || r.recordedSince < m) ? r.recordedSince : m; }, null);
      tableHost.appendChild(el('p', { class: 'st-count', role: 'status', text: (list.length === all.length ? all.length + ' retired ' + (all.length === 1 ? 'player' : 'players')
        : list.length + ' of ' + all.length + ' retired players') + '. Career numbers are the league’s recorded regular-season totals' +
        (since != null ? ' (since ' + seasonLabel(since) + '; earlier seasons predate its records)' : '') + '.' }));
      if (!list.length) { tableHost.appendChild(el('p', { class: 'rp-empty', text: 'No retired players match these filters.' })); return; }
      var shown = list.slice(state.page * PAGE, state.page * PAGE + PAGE);
      tableHost.appendChild(el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': 'Retired players table (scrolls)' }, [
        el('table', { class: 'st-table rp-table' }, [
          el('caption', { class: 'hd-visually-hidden', text: 'Retired players' }),
          el('thead', null, [sortHead(state.sort)]),
          el('tbody', null, shown.map(function (r, i) { return rowEl(save, r, i); }))
        ])
      ]));
      if (pages > 1) {
        tableHost.appendChild(el('nav', { class: 'rp-pager', 'aria-label': 'Pages' }, [
          el('button', { class: 'hd-btn', type: 'button', disabled: state.page <= 0, 'data-rp-page': String(state.page - 1), text: 'Previous' }),
          el('span', { class: 'rp-page', text: 'Page ' + (state.page + 1) + ' of ' + pages }),
          el('button', { class: 'hd-btn', type: 'button', disabled: state.page >= pages - 1, 'data-rp-page': String(state.page + 1), text: 'Next' })
        ]));
      }
    }

    root.addEventListener('change', function (e) {
      var k = e.target.getAttribute && e.target.getAttribute('data-rp-set');
      if (!k) return;
      state[k] = e.target.value; state.page = 0; drawTable();
    });
    root.addEventListener('input', function (e) {
      if (!e.target.hasAttribute || !e.target.hasAttribute('data-rp-search')) return;
      state.q = e.target.value; state.page = 0; drawTable();
    });
    root.addEventListener('click', function (e) {
      var s = e.target.closest('[data-rp-sort]');
      if (s) {
        var key = s.getAttribute('data-rp-sort');
        state.sort = state.sort.key === key ? { key: key, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' }
          : { key: key, dir: key === 'name' || key === 'pos' || key === 'nat' || key === 'team' || key === 'draft' ? 'asc' : 'desc' };
        state.page = 0; drawTable();
        var again = tableHost.querySelector('[data-rp-sort="' + key + '"]');
        if (again) again.focus();
        return;
      }
      var pg = e.target.closest('[data-rp-page]');
      if (pg && !pg.disabled) { state.page = Number(pg.getAttribute('data-rp-page')); drawTable(); return; }
      if (e.target.closest('[data-rp-reset]')) { var keep = state.sort; state = defaults(save); state.sort = keep; draw(); }
    });
    draw();
  }

  /* --- profile: Career Accolades ------------------------------------------- */

  function accoladesSection(ctx) {
    var p = ctx.player;
    if (!RP() || !p || p.prospect || !ctx.save.careerStats || !ctx.current) return null;
    var a = RP().accolades(ctx.save, p.id), c = a.counts;
    var items = [];
    function add(n, one, many, detail) { if (n) items.push({ n: n, label: n === 1 ? one : many, detail: detail || null }); }
    function teams(parts) { return parts.filter(function (x) { return x[0]; }).map(function (x) { return x[0] + ' ' + x[1]; }).join(' · '); }
    add(c.champ, 'Championship', 'Championships');
    add(c.mvp, 'Most Valuable Player', 'Most Valuable Player awards');
    add(c.fmvp, 'Finals MVP', 'Finals MVP awards');
    add(c.dpoy, 'Defensive Player of the Year', 'Defensive Player of the Year awards');
    var asr = a.allStar;
    function yrs(list) { return list && list.length ? list.map(seasonLabel).join(', ') : null; }
    add(c.as, 'All-Star selection', 'All-Star selections', asr ? yrs(asr.selections) : null);
    add(c.asStart, 'All-Star starter', 'All-Star starts', asr ? yrs(asr.starts) : null);
    add(c.asApp, 'All-Star Game appearance', 'All-Star Game appearances', asr ? yrs(asr.appearances) : null);
    add(c.asmvp, 'All-Star Game MVP', 'All-Star Game MVP awards', asr ? yrs(asr.asmvp) : null);
    add(c.allLeague, 'All-League selection', 'All-League selections', teams([[c.all1, 'First Team'], [c.all2, 'Second Team'], [c.all3, 'Third Team']]));
    add(c.allDef, 'All-Defensive selection', 'All-Defensive selections', teams([[c.def1, 'First Team'], [c.def2, 'Second Team']]));
    add(c.allRookie, 'All-Rookie selection', 'All-Rookie selections', teams([[c.rook1, 'First Team'], [c.rook2, 'Second Team']]));
    add(c.roy, 'Rookie of the Year', 'Rookie of the Year awards');
    add(c.mip, 'Most Improved Player', 'Most Improved Player awards');
    add(c.sixthMan, 'Sixth Man of the Year', 'Sixth Man of the Year awards');
    add(c.sixthWoman, 'Sixth Woman of the Year', 'Sixth Woman of the Year awards');
    add(c.sixthPlayer, 'Sixth Player of the Year', 'Sixth Player of the Year awards');
    // weekly and monthly honors (scripts/honors.js): "18× Player of the Week"
    [['potw', 'Player of the Week'], ['potm', 'Player of the Month'], ['rotm', 'Rookie of the Month']].forEach(function (x) {
      if (c[x[0]]) items.push({ n: c[x[0]] + '×', label: x[1], detail: null });
    });
    // the All-Star competitions: titles, then entries (not major awards: listed after them)
    if (asr) {
      [['dunk', 'Slam Dunk Contest title', 'Slam Dunk Contest titles'], ['three', '3-Point Contest title', '3-Point Contest titles'], ['skills', 'Skills Challenge title', 'Skills Challenge titles']].forEach(function (x) {
        add(c[x[0]], x[1], x[2], yrs(asr.contests[x[0]].wins));
      });
      var ent = [['dunk', 'Slam Dunk'], ['three', '3-Point'], ['skills', 'Skills']].filter(function (x) { return asr.contests[x[0]].entries.length; });
      add(c.contestApps, 'All-Star competition entry', 'All-Star competition entries', ent.map(function (x) { return x[1] + ' ' + yrs(asr.contests[x[0]].entries); }).join(' · '));
    }
    RP().TITLE_STATS.forEach(function (t) {
      var ys = a.titles[t[1]];
      add(ys.length, t[2], t[3], ys.map(seasonLabel).join(', '));
    });
    var hof = window.HDHallOfFame && window.HDHallOfFame.member(ctx.save, p.id);
    if (hof) items.unshift({ n: 'HOF', label: 'Hall of Fame', detail: 'Class of ' + hof.classYear, hof: true });
    var nodes = [el('h3', { class: 'hd-eyebrow pp-section-title', id: 'pp-acc-title', text: 'Career Accolades' })];
    if (!items.length) {
      nodes.push(el('p', { class: 'pp-none', text: a.since == null ? 'No games recorded in this league yet.' : 'No major honors recorded yet.' }));
    } else {
      nodes.push(el('ul', { class: 'rp-acc' }, items.map(function (x) {
        return el('li', { class: 'rp-acc-item' + (x.hof ? ' is-hof' : '') }, [
          el('strong', { class: 'rp-acc-n', text: String(x.n) }),
          el('span', { class: 'rp-acc-text' }, [
            el('span', { class: 'rp-acc-label', text: x.label }),
            x.detail ? el('span', { class: 'rp-acc-detail', text: x.detail }) : null
          ])
        ]);
      })));
    }
    var hist = window.HDHonorsUI && window.HDHonorsUI.playerHistory ? window.HDHonorsUI.playerHistory(ctx.save, p.id) : null;
    if (hist) nodes.push(hist);
    if (a.since != null) nodes.push(el('p', { class: 'rp-acc-note', text: 'From recorded seasons in this league (since ' + seasonLabel(a.since) + '). Statistical titles are per-game leads in completed regular seasons, with the Stats tab’s qualifying minimums.' }));
    return el('section', { class: 'pp-section pp-accolades', 'aria-labelledby': 'pp-acc-title' }, nodes);
  }

  window.HDRetiredPlayersUI = { render: render, accoladesSection: accoladesSection };
})();
