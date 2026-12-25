/* ==========================================================================
   HOOPS DYNASTY — League tab (model: scripts/league.js, scripts/power-rankings.js)

   HDLeagueUI.render(container, save, ctx)
   Sub-tabs (Overview by default):
   - Overview: league name, season, date and phase; league numbers (franchises,
     players, free agents, injuries, games, league PPG / pace / ORtg, reigning
     champion); previews of the Power Rankings top five, league leaders
     (category, per game / totals, link to the full Stats table), significant
     recent transactions, and the important dates with the next one highlighted.
   - Power Rankings: the official week (published weekly, persisted), movement
     arrows against the previous week, record, last 10, streak, ratings, SOS,
     team overall; sortable; teams open Team History.
   - Teams: the team directory with conference / division / search filters,
     sortable; teams open Team History.
   - Injury Report: every injured player today (HDLeague.injuryReport) with
     team / my team / conference / status / expected absence / position
     filters; hardship exception eligibility and approvals per team.
   - Transactions: the league-wide log (HDLeague.transactionLog), newest first,
     filtered by season, franchise, type and date range; 100 rows at a time.
   - League Trends: season-by-season league averages (HDLeagueTrends) as a line
     chart of the chosen statistic (per team game / league totals / per 100
     possessions) and a table; unavailable measures are listed, not estimated.
   - League Records (HDLeagueRecords): regular-season and postseason books;
     single-game (each game opens its box score), single-season (qualified),
     career and team records, top 10 with shared ranks.
   - League History: one row per season (champion in gold, runner-up, Finals
     score, best record, award winners) with links to that season's standings,
     bracket, awards, draft and statistics, and its All-Star Weekend.
   - All-Star: the All-Star Weekend screen, any season (scripts/all-star-ui.js
     HDAllStarUI.leagueView): events and controls, rosters, votes, the
     competitions, the game, results and all-time All-Star records.
   - Rivalries: franchise and player rivalries (scripts/rivalries-ui.js, HDRivalriesUI).
   - Head-to-Head: every franchise's record against every other, as a matrix, and each
     matchup's detail (scripts/head-to-head-ui.js, HDHeadToHeadUI).
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function L() { return window.HDLeague; }
  var state = null;

  var TABS = [['overview', 'Overview'], ['power', 'Power Rankings'], ['teams', 'Teams'], ['injuries', 'Injury Report'], ['transactions', 'Transactions'], ['trends', 'League Trends'], ['records', 'Records'], ['history', 'History'], ['allstar', 'All-Star'], ['rivalries', 'Rivalries'], ['h2h', 'Head-to-Head']];

  function fmtPct(p) { return p == null ? '—' : window.HDStandings.fmtPct(p); }
  function d1(v) { return v == null ? '—' : v.toFixed(1); }
  function signed(v, dp) { if (v == null) return '—'; var r = Number(v.toFixed(dp)); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(dp); }
  function int(v) { return v == null ? '—' : Math.round(v).toLocaleString('en-US'); }
  function money(v) { return v == null ? '—' : window.HDFinance.money(v); }
  function date(iso, long) { return iso ? window.HDSeason.formatDate(iso, long ? 'long' : 'medium') : '—'; }
  function fmtStat(v, f) {
    if (v == null) return '—';
    if (f === 'pct') return (100 * v).toFixed(1) + '%';
    if (f === 'signed1') return signed(v, 1);
    if (f === 'n') return v >= 100 ? int(v) : v.toFixed(1);
    return v.toFixed(1);
  }
  var MARKET = { small: 'Small', medium: 'Medium', large: 'Large' };

  function teamBtn(t, id, label) {
    return el('button', { class: 'lg-team', type: 'button', 'data-lg-team': id, title: 'Open ' + (t ? t.fullName : 'team') + ' in Team History' }, [
      t && t.logo ? el('img', { class: 'lg-logo', src: t.logo, alt: '', width: 22, height: 22, loading: 'lazy' }) : null,
      el('span', { text: label || (t ? t.fullName : '—') })
    ]);
  }
  function wstar(kind, id, label, node) { var U = window.HDWatchListUI; return U ? U.withStar(kind, id, label, node) : node; }   // the Watch List star (watchlist-ui.js)
  function playerBtn(id, name) { return withHof(id, wstar('player', id, name, el('button', { class: 'lg-link pp-trigger', type: 'button', 'data-player-id': id, 'aria-haspopup': 'dialog', text: name }))); }
  function panel(id, title, kids, action) {
    return el('section', { class: 'hd-panel lg-panel', 'aria-labelledby': 'lg-' + id + '-h' }, [
      el('div', { class: 'lg-panel-head' }, [el('h2', { class: 'hd-eyebrow lg-h', id: 'lg-' + id + '-h', text: title }), action || null])
    ].concat(kids));
  }
  function more(tab, text) { return el('button', { class: 'lg-more', type: 'button', 'data-lg-tab': tab, text: text + ' ›' }); }
  function move(m) {
    if (m == null) return el('span', { class: 'lg-move is-none', title: 'First week of the rankings', text: '—' });
    if (m === 0) return el('span', { class: 'lg-move is-same', title: 'Unchanged', 'aria-label': 'Unchanged', text: '—' });
    var up = m > 0;
    return el('span', { class: 'lg-move ' + (up ? 'is-up' : 'is-down'), title: (up ? 'Up ' : 'Down ') + Math.abs(m) + ' from last week', 'aria-label': (up ? 'Up ' : 'Down ') + Math.abs(m) },
      [el('span', { 'aria-hidden': 'true', text: up ? '▲' : '▼' }), el('span', { text: String(Math.abs(m)) })]);
  }

  // Sortable table: cols [id, label, title, value(row), cell(row) -> node|text, text?]
  function sortTable(cols, rows, sortState, key, caption) {
    var col = cols.filter(function (c) { return c[0] === sortState.key; })[0] || cols[0], sign = sortState.dir === 'asc' ? 1 : -1;
    var sorted = rows.slice().sort(function (a, b) {
      var x = col[3](a), y = col[3](b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return sign * (typeof x === 'string' ? x.localeCompare(y) : x - y);
    });
    return el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': caption + ' (scrolls sideways)' }, [
      el('table', { class: 'cs-table lg-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: caption }),
        el('thead', null, [el('tr', null, cols.map(function (c, i) {
          var on = c[0] === sortState.key;
          return el('th', { scope: 'col', class: 'cs-th' + (c[5] ? ' is-text' : '') + (i === 0 ? ' cs-sticky' : ''), 'aria-sort': on ? (sortState.dir === 'asc' ? 'ascending' : 'descending') : null }, [
            c[3] ? el('button', { class: 'cs-sort', type: 'button', 'data-lg-sort': key + ':' + c[0], title: c[2] + ' (sort)' }, [el('abbr', { title: c[2], text: c[1] })])
              : el('abbr', { title: c[2], text: c[1] })
          ]);
        }))]),
        el('tbody', null, sorted.map(function (r) {
          return el('tr', { class: 'cs-row' + (r.user ? ' is-current' : '') }, cols.map(function (c, i) {
            var v = c[4](r), kids = typeof v === 'string' || v == null ? null : [v];
            return el(i === 0 ? 'th' : 'td', { scope: i === 0 ? 'row' : null, class: (c[5] ? 'is-text' : '') + (i === 0 ? ' cs-sticky' : ''), text: kids ? null : (v == null ? '—' : v) }, kids);
          }));
        }))
      ])
    ]);
  }

  /* --- Overview ------------------------------------------------------------------------- */

  function overview(save) {
    var o = L().overview(save), out = [];
    var av = o.averages, ch = o.champion;
    var stats = [
      ['Franchises', String(o.franchises)], ['Rostered players', int(o.rostered)], ['Free agents', int(o.freeAgents)],
      ['Injured players', o.injured + (o.injured ? ' (' + o.injuredOut + ' out)' : ''), 'Players on a roster with an injury; “out” excludes day-to-day'],
      ['Games played', int(o.gamesPlayed) + ' of ' + int(o.gamesTotal), 'Regular-season games completed'], ['Games remaining', int(o.gamesRemaining), 'Regular-season games left'],
      ['League PPG', av ? d1(av.ppg) : '—', 'Points per team per game: league total ÷ team games'],
      ['Pace', av ? d1(av.pace) : '—', 'Possessions per 48 minutes (team average, weighted by games)'],
      ['Off. rating', av ? d1(av.offRtg) : '—', 'Points per 100 possessions: league points ÷ league possessions'],
      ['Reigning champion', ch ? (ch.identity ? ch.identity.fullName : ch.teamId) + ' (' + window.HDSeason.label(ch.seasonYear) + ')' : 'None yet']
    ];
    out.push(el('section', { class: 'hd-panel lg-strip', 'aria-label': 'League numbers' }, [el('dl', { class: 'lg-stats' }, stats.map(function (x) {
      return el('div', { class: 'lg-stat', title: x[2] || null }, [el('dt', { text: x[0] }), el('dd', { text: x[1] })]);
    }))]));

    var grid = el('div', { class: 'lg-grid' });
    // Power Rankings top five
    var pt = L().powerTable(save);
    grid.appendChild(panel('ov-power', 'Power Rankings', pt ? [
      el('ol', { class: 'lg-mini' }, pt.rows.slice(0, 5).map(function (r) {
        return el('li', { class: 'lg-mini-row' }, [el('span', { class: 'lg-rank', text: String(r.rank) }), move(r.move), teamBtn(r.team, r.teamId),
          el('span', { class: 'lg-muted', text: r.w + '–' + r.l })]);
      })),
      el('p', { class: 'lg-note', text: 'Week ' + pt.week.week + (pt.week.final ? ' (final)' : '') + ', ' + date(pt.week.date) })
    ] : [el('p', { class: 'lg-empty', text: 'The first Power Rankings come out on opening night.' })], more('power', 'Full rankings')));

    // Leaders
    var cats = L().LEADER_CATS, cat = cats.filter(function (c) { return c.id === state.leaderCat; })[0] || cats[0];
    var both = cat.pg && cat.tot, lead = L().leaders(save, cat.id, state.leaderMode, 5);
    var tools = el('div', { class: 'lg-tools' }, [
      el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select lg-select', 'aria-label': 'Leader category', 'data-lg-cat': '' }, cats.map(function (c) {
        return el('option', { value: c.id, text: c.label, selected: c.id === cat.id });
      }))]),
      both ? el('div', { class: 'hd-segmented lg-seg', role: 'radiogroup', 'aria-label': 'Per game or totals' }, [['perGame', 'Per game'], ['totals', 'Totals']].map(function (m) {
        return el('label', null, [el('input', { type: 'radio', name: 'lg-lmode', value: m[0], checked: lead.mode === m[0], 'data-lg-lmode': '' }), el('span', { text: m[1] })]);
      })) : el('span', { class: 'lg-muted', text: cat.tot ? 'Season total' : 'Rate (qualified players)' })
    ]);
    var lrows = lead.rows.length ? el('ol', { class: 'lg-mini' }, lead.rows.map(function (r) {
      var t = (save.teams || []).filter(function (x) { return x.id === r.teamId; })[0];
      return el('li', { class: 'lg-mini-row lg-leader' }, [el('span', { class: 'lg-rank', text: String(r.rank) }),
        r.portrait ? dom.portrait(r.portrait, { className: 'lg-portrait' }) : null,
        el('span', { class: 'lg-leader-who' }, [playerBtn(r.id, r.name), el('span', { class: 'lg-muted', text: [r.position, t ? t.abbreviation : null].filter(Boolean).join(' · ') + (r.teamIds.length > 1 ? ' (' + r.teamIds.length + ' teams)' : '') })]),
        el('span', { class: 'lg-value', text: fmtStat(r.value, lead.mode === 'totals' && cat.fmt === 'n' ? 'n' : cat.fmt) })]);
    })) : el('p', { class: 'lg-empty', text: 'No qualified players yet: leaders appear once the regular season is under way.' });
    grid.appendChild(panel('ov-leaders', 'League leaders' + (lead.seasonYear != null && lead.seasonYear !== save.calendar.seasonYear ? ' (' + window.HDSeason.label(lead.seasonYear) + ')' : ''), [tools, lrows,
      el('p', { class: 'lg-note', text: 'Regular season. Rate stats need the league-leader minimums (games, shots or minutes, scaled to games played).' })],
      lead.seasonYear != null ? el('button', { class: 'lg-more', type: 'button', 'data-lg-stats': cat.id, 'data-lg-year': String(lead.seasonYear), 'data-lg-mode': lead.mode, text: 'View full leaders ›' }) : null));

    // Transactions
    var tx = L().recentTransactions(save, 6), TX = window.HDTransactions;
    grid.appendChild(panel('ov-tx', 'Recent transactions', tx.length ? [el('ul', { class: 'lg-tx' }, tx.map(function (t) {
      var pid = t.playerIds[0];
      return el('li', null, [el('span', { class: 'lg-muted lg-tx-date', text: date(t.date) }),
        el('span', null, [playerBtn(pid, t.playerNames && t.playerNames[pid] || 'Player'), el('span', { text: ': ' + TX.textOf(TX.describe(save, t, pid)) })])]);
    })), el('p', { class: 'lg-note', text: 'Every trade, and signings, extensions, waivers and buyouts of players rated ' + L().SIGNIFICANT_OVR + '+.' })]
      : [el('p', { class: 'lg-empty', text: 'No transactions yet this league.' })]));

    // Calendar
    var cal = L().calendar(save);
    grid.appendChild(panel('ov-dates', 'Important dates', cal.events.length ? [
      cal.next ? el('p', { class: 'lg-next' }, [el('strong', { text: cal.next.label }), el('span', { text: cal.next.days === 0 ? ' · today' : ' · in ' + cal.next.days + (cal.next.days === 1 ? ' day' : ' days') + ' (' + date(cal.next.date) + ')' })]) : null,
      el('ul', { class: 'lg-dates' }, cal.events.map(function (e) {
        return el('li', { class: 'lg-date is-' + e.state + (e.next ? ' is-next' : '') + (e.major ? ' is-major' : '') }, [
          el('span', { class: 'lg-date-when', text: e.date ? date(e.date) : 'TBD' }),
          el('span', { class: 'lg-date-what', title: e.note || null, text: e.label + (e.note ? ' (' + e.note.toLowerCase() + ')' : '') }),
          el('span', { class: 'lg-muted lg-date-days', text: e.state === 'past' ? 'done' : e.state === 'today' ? 'today' : e.days != null ? e.days + 'd' : '' })
        ]);
      }))
    ] : [el('p', { class: 'lg-empty', text: 'No calendar for this season yet.' })]));
    out.push(grid);
    return out;
  }

  /* --- Power Rankings ------------------------------------------------------------------- */

  function power(save) {
    var pt = L().powerTable(save);
    if (!pt) return [panel('power', 'Power Rankings', [el('p', { class: 'lg-empty', text: 'The first official Power Rankings are published on opening night, then once a week.' })])];
    var confs = {}; (save.league.conferences || []).forEach(function (c) { confs[c.id] = c.name.replace(/ Conference$/, ''); });
    var rows = pt.rows.map(function (r) { return Object.assign({ user: r.teamId === save.userTeamId }, r); });
    var cols = [
      ['rank', 'Rk', 'Power ranking', function (r) { return r.rank; }, function (r) { return String(r.rank); }],
      ['move', 'Move', 'Places gained (▲) or lost (▼) since last week', function (r) { return r.move; }, function (r) { return move(r.move); }],
      ['team', 'Team', 'Team', function (r) { return r.team ? r.team.fullName : r.teamId; }, function (r) { return teamBtn(r.team, r.teamId); }, true],
      ['conf', 'Conf', 'Conference', function (r) { return confs[r.conference] || r.conference; }, function (r) { return confs[r.conference] || r.conference || '—'; }, true],
      ['w', 'W–L', 'Record', function (r) { return r.w; }, function (r) { return r.w + '–' + r.l; }],
      ['pct', 'Pct', 'Winning percentage', function (r) { return r.pct; }, function (r) { return fmtPct(r.pct); }],
      ['l10', 'L10', 'Last 10 games', function (r) { return r.l10 ? r.l10.w : null; }, function (r) { return r.l10 ? r.l10.w + '–' + r.l10.l : '—'; }],
      ['streak', 'Strk', 'Current streak', function (r) { return r.streak && r.streak.count ? (r.streak.type === 'W' ? 1 : -1) * r.streak.count : null; }, function (r) { return r.streak && r.streak.count ? r.streak.type + r.streak.count : '—'; }],
      ['offRtg', 'ORtg', 'Offensive rating: points per 100 possessions', function (r) { return r.offRtg; }, function (r) { return d1(r.offRtg); }],
      ['defRtg', 'DRtg', 'Defensive rating: points allowed per 100 possessions (lower is better)', function (r) { return r.defRtg == null ? null : -r.defRtg; }, function (r) { return d1(r.defRtg); }],
      ['netRtg', 'NRtg', 'Net rating', function (r) { return r.netRtg; }, function (r) { return signed(r.netRtg, 1); }],
      ['sos', 'SOS', 'Strength of schedule: opponents’ winning percentage in games played (higher = harder)', function (r) { return r.sos; }, function (r) { return r.sos == null ? '—' : r.sos.toFixed(3).replace(/^0/, '') + (r.sosRank ? ' (' + r.sosRank + ')' : ''); }],
      ['ovr', 'OVR', 'Team overall rating', function (r) { return r.overall; }, function (r) { return r.overall == null ? '—' : window.HDRatings.el(r.overall); }]
    ];
    return [panel('power', 'Power Rankings', [
      el('p', { class: 'lg-sub', text: 'Week ' + pt.week.week + (pt.week.final ? ' (final regular-season rankings)' : '') + ' · published ' + date(pt.week.date, true) + (pt.previous ? ' · movement against ' + date(pt.previous.date) : '') }),
      sortTable(cols, rows, state.powerSort, 'power', 'Power Rankings'),
      el('p', { class: 'lg-legend', text: 'Rankings weigh how teams are playing, not just their record: SRS (average margin adjusted for opponents; it already contains the net rating and strength of schedule, so those count once), winning percentage and the last 10 games’ margin, blended early in the season with the preseason projection, minus the team strength lost to players out injured. Published on opening night, then every 7 days, and a final edition when the regular season ends. Records and ratings are live; ranks are from the latest edition.' })
    ])];
  }

  /* --- Teams ------------------------------------------------------------------------------ */

  function teams(save) {
    var all = L().teams(save), confs = save.league.conferences || [], divs = save.league.divisions || [];
    var q = (state.search || '').toLowerCase().trim();
    var rows = all.filter(function (r) {
      if (state.conf && r.conference !== state.conf) return false;
      if (state.div && r.division !== state.div) return false;
      if (q && (r.fullName + ' ' + r.city + ' ' + (r.team.abbreviation || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var cols = [
      ['team', 'Team', 'Franchise', function (r) { return r.fullName; }, function (r) { return wstar('team', r.id, r.fullName, teamBtn(r.team, r.id)); }, true],
      ['city', 'City', 'City', function (r) { return r.city; }, function (r) { return r.city || '—'; }, true],
      ['conf', 'Conf', 'Conference', function (r) { return r.conferenceName; }, function (r) { return (r.conferenceName || '—').replace(/ Conference$/, ''); }, true],
      ['div', 'Div', 'Division', function (r) { return r.divisionName; }, function (r) { return (r.divisionName || '—').replace(/ Division$/, ''); }, true],
      ['market', 'Market', 'Market size', function (r) { return { small: 1, medium: 2, large: 3 }[r.marketSize] || null; }, function (r) { return MARKET[r.marketSize] || '—'; }, true],
      ['arena', 'Arena', 'Arena', function (r) { return r.arena; }, function (r) { return r.arena || '—'; }, true],
      ['cap', 'Seats', 'Arena capacity', function (r) { return r.capacity; }, function (r) { return int(r.capacity); }],
      ['owner', 'Owner', 'Owner', function (r) { return r.owner; }, function (r) { return r.owner || '—'; }, true],
      ['gm', 'GM', 'General manager', function (r) { return r.gm ? r.gm.name : null; }, function (r) { return r.gm ? r.gm.name + (r.gm.user ? ' (you)' : '') : '—'; }, true],
      ['coach', 'Coach', 'Head coach', function (r) { return r.coach ? r.coach.name : null; }, function (r) { return r.coach ? el('button', { class: 'lg-link pp-trigger', type: 'button', 'data-coach-id': r.coach.id, 'aria-haspopup': 'dialog', text: r.coach.name }) : '—'; }, true],
      ['rec', 'W–L', 'Current record', function (r) { return r.pct; }, function (r) { return r.w + r.l ? r.w + '–' + r.l : '0–0'; }],
      ['ovr', 'OVR', 'Team overall rating', function (r) { return r.overall; }, function (r) { return r.overall == null ? '—' : window.HDRatings.el(r.overall); }],
      ['age', 'Age', 'Average roster age', function (r) { return r.avgAge; }, function (r) { return d1(r.avgAge); }],
      ['pay', 'Payroll', 'Team payroll (this season)', function (r) { return r.payroll; }, function (r) { return money(r.payroll); }],
      ['space', 'Cap space', 'Salary cap minus payroll (negative: over the cap)', function (r) { return r.capSpace; }, function (r) { return money(r.capSpace); }],
      ['hype', 'Hype', 'Fan hype (0–100)', function (r) { return r.hype; }, function (r) { return r.hype == null ? '—' : String(Math.round(r.hype)); }],
      ['att', 'Avg att.', 'Average home attendance this season', function (r) { return r.avgAttendance; }, function (r) { return int(r.avgAttendance); }],
      ['titles', 'Titles', 'League championships won in this league', function (r) { return r.championships; }, function (r) { return String(r.championships); }]
    ];
    var filters = el('div', { class: 'lg-filters' }, [
      el('div', { class: 'hd-field lg-field' }, [el('label', { class: 'hd-label', for: 'lg-conf', text: 'Conference' }), el('div', { class: 'hd-select-wrap' }, [
        el('select', { class: 'hd-select', id: 'lg-conf', 'data-lg-filter': 'conf' }, [el('option', { value: '', text: 'All conferences', selected: !state.conf })].concat(confs.map(function (c) { return el('option', { value: c.id, text: c.name, selected: state.conf === c.id }); })))])]),
      divs.length ? el('div', { class: 'hd-field lg-field' }, [el('label', { class: 'hd-label', for: 'lg-div', text: 'Division' }), el('div', { class: 'hd-select-wrap' }, [
        el('select', { class: 'hd-select', id: 'lg-div', 'data-lg-filter': 'div' }, [el('option', { value: '', text: 'All divisions', selected: !state.div })].concat(divs.filter(function (d) { return !state.conf || d.conference === state.conf; }).map(function (d) { return el('option', { value: d.id, text: d.name, selected: state.div === d.id }); })))])]) : null,
      el('div', { class: 'hd-field lg-field lg-search' }, [el('label', { class: 'hd-label', for: 'lg-search', text: 'Search' }),
        el('input', { class: 'hd-input', id: 'lg-search', type: 'search', placeholder: 'Team or city', value: state.search || '', 'data-lg-search': '', autocomplete: 'off' })])
    ]);
    return [panel('teams', 'Teams', [filters, rows.length ? sortTable(cols, rows, state.teamSort, 'teams', 'Team directory') : el('p', { class: 'lg-empty', text: 'No teams match these filters.' }),
      el('p', { class: 'lg-legend', text: rows.length + ' of ' + all.length + ' teams. Payroll and cap space for the current season; attendance from this season’s home games.' })])];
  }

  function selectField(id, label, value, options, attr) {
    var a = { class: 'hd-select', id: id }; a[attr || 'data-lg-filter'] = id.replace(/^lg-/, '');
    return el('div', { class: 'hd-field lg-field' }, [el('label', { class: 'hd-label', for: id, text: label }), el('div', { class: 'hd-select-wrap' }, [
      el('select', a, options.map(function (o) {
        if (o.group) return el('optgroup', { label: o.group }, o.options.map(function (x) { return el('option', { value: x[0], text: x[1], selected: String(value) === String(x[0]) }); }));
        return el('option', { value: o[0], text: o[1], selected: String(value) === String(o[0]) });
      }))])]);
  }
  function teamOptions(save, allLabel) {
    return [['', allLabel], ['__user', 'My team']].concat((save.teams || []).slice().sort(function (a, b) { return a.fullName.localeCompare(b.fullName); }).map(function (t) { return [t.id, t.fullName]; }));
  }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }

  /* --- Injury Report ----------------------------------------------------------------------- */

  var POS_ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];
  function injuries(save) {
    var rep = L().injuryReport(save), f = state.inj, confs = save.league.conferences || [];
    if (!rep.tracked) return [panel('inj', 'Injury Report', [el('p', { class: 'lg-empty', text: 'Injuries aren’t tracked in this league, so there is no injury report.' })])];
    var team = f.team === '__user' ? save.userTeamId : f.team;
    var rows = rep.rows.filter(function (r) {
      if (team && r.teamId !== team) return false;
      if (f.conf && r.conference !== f.conf) return false;
      if (f.sev && r.severity !== f.sev) return false;
      if (f.dur && r.duration !== f.dur) return false;
      if (f.pos && r.position !== f.pos) return false;
      return true;
    }).map(function (r) { return Object.assign({ user: r.teamId && r.teamId === save.userTeamId }, r); });
    var hs = rep.hardship;
    function hsChip(tid) {
      var h = tid && hs[tid];
      if (!h || !h.state) return null;
      return el('span', { class: 'lg-chip is-' + h.state, title: h.state === 'approved' ? 'Hardship exception approved: +' + h.spots + ' roster spot' + (h.spots > 1 ? 's' : '') + ' (' + h.used + ' used)' : 'Eligible for a hardship exception (' + h.qualifying + ' qualifying absences)', text: h.state === 'approved' ? 'Hardship' : 'HS eligible' });
    }
    var positions = POS_ORDER.filter(function (p) { return rep.rows.some(function (r) { return r.position === p; }); })
      .concat(rep.rows.map(function (r) { return r.position; }).filter(function (p, i, a) { return p && POS_ORDER.indexOf(p) === -1 && a.indexOf(p) === i; }));
    var cols = [
      ['name', 'Player', 'Player', function (r) { return r.name; }, function (r) {
        return el('span', { class: 'lg-who' }, [r.player.portrait ? dom.portrait(r.player.portrait, { className: 'lg-portrait' }) : null, playerBtn(r.id, r.name)]);
      }, true],
      ['team', 'Team', 'Franchise', function (r) { var t = teamById(save, r.teamId); return t ? t.fullName : 'zz'; }, function (r) {
        var t = teamById(save, r.teamId);
        return t ? el('span', { class: 'lg-who' }, [teamBtn(t, t.id, t.abbreviation || t.fullName), hsChip(t.id)]) : el('span', { class: 'lg-muted', text: 'Free agent' });
      }, true],
      ['pos', 'Pos', 'Position', function (r) { return r.position; }, function (r) { return r.position || '—'; }, true],
      ['ovr', 'OVR', 'Overall rating', function (r) { return r.overall; }, function (r) { return r.overall == null ? '—' : window.HDRatings.el(r.overall); }],
      ['inj', 'Injury', 'Injury type', function (r) { return r.injury; }, function (r) { return r.injury.charAt(0).toUpperCase() + r.injury.slice(1) + (r.source === 'practice' ? ' (practice)' : ''); }, true],
      ['date', 'Injured', 'Date injured', function (r) { return r.date; }, function (r) { return date(r.date); }],
      ['gm', 'GM', 'Team games missed since the injury', function (r) { return r.gamesMissed; }, function (r) { return r.gamesMissed == null ? '—' : String(r.gamesMissed); }],
      ['status', 'Status', 'Injury status (the injury system’s Day-to-Day / Out / Out for season)', function (r) { return { dtd: 1, out: 2, season: 3 }[r.severity]; }, function (r) { return el('span', { class: 'lg-status is-' + r.severity, text: r.status }); }, true],
      ['est', 'Expected', 'Estimated time out', function (r) { return r.daysLeft; }, function (r) { return r.estimate.replace(/^out /, ''); }, true],
      ['ret', 'Return', 'Expected return date', function (r) { return r.returnDate; }, function (r) { return r.severity === 'season' ? 'Next season' : date(r.returnDate); }]
    ];
    var filters = el('div', { class: 'lg-filters' }, [
      selectField('lg-team', 'Franchise', f.team, teamOptions(save, 'All franchises')),
      selectField('lg-iconf', 'Conference', f.conf, [['', 'All conferences']].concat(confs.map(function (c) { return [c.id, c.name]; }))),
      selectField('lg-sev', 'Status', f.sev, [['', 'Any status'], ['dtd', 'Day-to-Day'], ['out', 'Out'], ['season', 'Out for season']]),
      selectField('lg-dur', 'Expected absence', f.dur, [['', 'Any length']].concat(rep.DURATIONS.map(function (d) { return [d.id, d.label]; }))),
      selectField('lg-pos', 'Position', f.pos, [['', 'All positions']].concat(positions.map(function (p) { return [p, p]; })))
    ]);
    var hsTeams = Object.keys(hs).filter(function (k) { return hs[k].state; }).map(function (k) { return { t: teamById(save, k), h: hs[k] }; })
      .sort(function (a, b) { return (a.h.state === 'approved' ? 0 : 1) - (b.h.state === 'approved' ? 0 : 1) || a.t.fullName.localeCompare(b.t.fullName); });
    var R = rep.rules;
    var hsPanel = panel('hs', 'Hardship exceptions', [
      hsTeams.length ? el('ul', { class: 'lg-hs' }, hsTeams.map(function (x) {
        return el('li', null, [teamBtn(x.t, x.t.id), el('span', { class: 'lg-chip is-' + x.h.state, text: x.h.state === 'approved' ? 'Approved' : 'Eligible' }),
          el('span', { class: 'lg-muted', text: x.h.state === 'approved'
            ? '+' + x.h.spots + ' temporary spot' + (x.h.spots > 1 ? 's' : '') + ', ' + x.h.used + ' used' + (x.h.approvedOn ? ' · since ' + date(x.h.approvedOn) : '')
            : x.h.qualifying + ' qualifying absences (needs ' + x.h.needed + ') · up to ' + x.h.eligibleSpots + ' spot' + (x.h.eligibleSpots > 1 ? 's' : '') })]);
      })) : el('p', { class: 'lg-empty', text: 'No team qualifies for a hardship exception right now.' }),
      el('p', { class: 'lg-note', text: 'League rule: ' + R.players + ' or more players out, each having missed ' + R.games + '+ consecutive games and still expected out ' + R.days + '+ days. Eligible teams may apply; approved teams can sign hardship 10-day contracts.' })
    ]);
    return [panel('inj', 'Injury Report', [filters,
      rows.length ? sortTable(cols, rows, state.injSort, 'inj', 'Injury report') : el('p', { class: 'lg-empty', text: rep.rows.length ? 'No injured players match these filters.' : 'No injured players right now.' }),
      el('p', { class: 'lg-legend', text: rows.length + ' of ' + rep.rows.length + ' injured players as of ' + date(rep.date, true) + '. Statuses are the injury system’s own: Day-to-Day (back within a few days), Out, Out for the season. Games missed counts the team’s completed games since the injury.' })
    ]), hsPanel];
  }

  /* --- Transactions -------------------------------------------------------------------------- */

  var STAFF_VERB = { 'coach-hired': 'named head coach of', 'coach-interim': 'named interim head coach of', 'coach-departed': 'out as head coach of', 'gm-hired': 'hired as general manager of', 'gm-departed': 'dismissed as general manager of' };
  function txDetails(save, r) {
    if (r.kind === 'staff') {
      var tid = r.teamIds[0], who = r.person.coachId ? el('button', { class: 'lg-link pp-trigger', type: 'button', 'data-coach-id': r.person.coachId, 'aria-haspopup': 'dialog', text: r.person.name }) : el('strong', { text: r.person.name + (r.person.user ? ' (you)' : '') });
      return el('span', null, [who, el('span', { text: ' ' + STAFF_VERB[r.type] + ' ' }), el('button', { class: 'lg-link', type: 'button', 'data-lg-team': tid, text: r.teamNames[tid] || 'a franchise' }),
        el('span', { text: r.type === 'gm-departed' && r.person.reason === 'not-renewed' ? ' (contract not renewed).' : r.type === 'gm-departed' && r.person.reason === 'expansion' ? ' (to run an expansion franchise).' : '.' })]);
    }
    var t = r.tx, pid = t.playerIds[0], TX = window.HDTransactions;
    var segs = TX.describe(save, t, pid);
    return el('span', null, (pid ? [playerBtn(pid, t.playerNames && t.playerNames[pid] || 'Player'), el('span', { text: ': ' })] : []).concat(segs.map(function (g) {
      if (g.player && g.player !== pid) return playerBtn(g.player, g.text);
      if (g.team) return el('button', { class: 'lg-link', type: 'button', 'data-lg-team': g.team, text: g.text });
      return el('span', { text: g.text });
    })));
  }
  function transactions(save) {
    var q = state.txq, team = q.teamId === '__user' ? save.userTeamId : q.teamId;
    var log = L().transactionLog(save, { season: q.season, teamId: team, type: q.type, from: q.from || null, to: q.to || null });
    var typeOpts = [['all', 'All types'], { group: 'Categories', options: log.categories.map(function (c) { return [c.id, c.label]; }) },
      { group: 'Types', options: Object.keys(log.types).sort(function (a, b) { return log.types[a].localeCompare(log.types[b]); }).map(function (k) { return [k, log.types[k]]; }) }];
    var filters = el('div', { class: 'lg-filters' }, [
      selectField('lg-txseason', 'Season', q.season, [['all', 'All seasons']].concat(log.seasons.map(function (y) { return [y, window.HDSeason.label(y)]; }))),
      selectField('lg-txteam', 'Franchise', q.teamId, teamOptions(save, 'All franchises')),
      selectField('lg-txtype', 'Type', q.type, typeOpts),
      el('div', { class: 'hd-field lg-field lg-date-field' }, [el('label', { class: 'hd-label', for: 'lg-txfrom', text: 'From' }), el('input', { class: 'hd-input', id: 'lg-txfrom', type: 'date', value: q.from || '', 'data-lg-filter': 'txfrom' })]),
      el('div', { class: 'hd-field lg-field lg-date-field' }, [el('label', { class: 'hd-label', for: 'lg-txto', text: 'To' }), el('input', { class: 'hd-input', id: 'lg-txto', type: 'date', value: q.to || '', 'data-lg-filter': 'txto' })])
    ]);
    var shown = log.rows.slice(0, state.txLimit);
    var body = shown.length ? el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'Transactions (scrolls sideways)' }, [el('table', { class: 'cs-table lg-table lg-txlog' }, [
      el('caption', { class: 'hd-visually-hidden', text: 'League transactions, newest first' }),
      el('thead', null, [el('tr', null, [['Date', 'In-game date'], ['Type', 'Transaction type'], ['Details', 'Players, teams, contract terms and draft picks']].map(function (h) { return el('th', { scope: 'col', class: 'cs-th is-text', title: h[1], text: h[0] }); }))]),
      el('tbody', null, shown.map(function (r) {
        return el('tr', { class: 'cs-row' + (r.teamIds.indexOf(save.userTeamId) !== -1 ? ' is-current' : '') }, [
          el('td', { class: 'is-text lg-nowrap', text: date(r.date) }),
          el('td', { class: 'is-text lg-nowrap' }, [el('span', { class: 'lg-type is-' + r.category, text: r.typeLabel })]),
          el('td', { class: 'is-text lg-txcell' }, [txDetails(save, r)])
        ]);
      }))
    ])]) : el('p', { class: 'lg-empty', text: log.total ? 'No transactions match these filters.' : 'No transactions yet in this league.' });
    return [panel('txlog', 'Transactions', [filters, body,
      log.rows.length > shown.length ? el('button', { class: 'hd-button lg-showmore', type: 'button', 'data-lg-txmore': '', text: 'Show ' + Math.min(100, log.rows.length - shown.length) + ' more' }) : null,
      el('p', { class: 'lg-legend', text: 'Showing ' + shown.length + ' of ' + log.rows.length + ' matching (' + log.total + ' in all), newest first. Completed transactions only: offers and negotiations that didn’t happen are never logged. Coaching changes come from the coaches’ records; general manager changes are yours.' })
    ])];
  }

  /* --- League Trends --------------------------------------------------------------------------- */

  var SVGNS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) { var n = document.createElementNS(SVGNS, tag); Object.keys(attrs || {}).forEach(function (k) { if (attrs[k] != null) n.setAttribute(k, attrs[k]); }); return n; }
  function trendFmt(stat, v, mode) {
    if (v == null) return '—';
    if (stat.kind === 'pct') return (100 * v).toFixed(1) + '%';
    if (mode === 'totals' && stat.kind !== 'rate') return int(v);
    return v.toFixed(1);
  }
  // one series over seasons; width from the host so text keeps its size on a phone
  function lineChart(host, pts, stat, mode) {
    var data = pts.filter(function (p) { return p.value != null; });
    host.textContent = '';
    if (!data.length) { host.appendChild(el('p', { class: 'lg-empty', text: 'No data for this statistic yet.' })); return; }
    var W = Math.max(280, Math.round(host.clientWidth || 600)), H = 220, m = { l: 52, r: 16, t: 14, b: 28 };
    var vals = data.map(function (p) { return p.value; }), lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    // a floor on the visible span, so a tenth of a point doesn't read as a surge: 6% of the level (3 points for percentages)
    var mid = (lo + hi) / 2, minSpan = stat.kind === 'pct' ? 0.03 : Math.max(Math.abs(mid) * 0.06, 1e-9);
    if (hi - lo < minSpan) { lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
    var raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map(function (f) { return f * mag; }).filter(function (x) { return x >= raw; })[0];
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    if (stat.kind !== 'pct' && lo < 0 && Math.min.apply(null, vals) >= 0) lo = 0;
    var tickDp = Math.max(0, -Math.floor(Math.log10(step * (stat.kind === 'pct' ? 100 : 1)) + 1e-9) + (step / mag === 2.5 ? 1 : 0));
    function tickText(v) { return stat.kind === 'pct' ? (100 * v).toFixed(tickDp) + '%' : mode === 'totals' && stat.kind !== 'rate' ? int(v) : v.toFixed(tickDp); }
    var x = function (i) { return data.length === 1 ? (m.l + W - m.r) / 2 : m.l + i * (W - m.l - m.r) / (data.length - 1); };
    var y = function (v) { return m.t + (hi - v) * (H - m.t - m.b) / (hi - lo); };
    var g = svg('svg', { class: 'lg-chart', width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': stat.title + ' by season, ' + trendFmt(stat, data[0].value, mode) + ' in ' + data[0].label + ' to ' + trendFmt(stat, data[data.length - 1].value, mode) + ' in ' + data[data.length - 1].label });
    for (var v = lo; v <= hi + step / 2; v += step) {
      var yy = Math.round(y(v)) + 0.5;
      g.appendChild(svg('line', { class: 'lg-grid-line', x1: m.l, x2: W - m.r, y1: yy, y2: yy }));
      var tl = svg('text', { class: 'lg-axis', x: m.l - 6, y: yy + 4, 'text-anchor': 'end' }); tl.textContent = tickText(v); g.appendChild(tl);
    }
    var every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor((W - m.l - m.r) / 64))));
    data.forEach(function (p, i) {
      if (i % every && i !== data.length - 1) return;
      var t = svg('text', { class: 'lg-axis', x: x(i), y: H - 8, 'text-anchor': 'middle' }); t.textContent = p.label; g.appendChild(t);
    });
    if (data.length > 1) g.appendChild(svg('polyline', { class: 'lg-line', points: data.map(function (p, i) { return x(i) + ',' + y(p.value); }).join(' ') }));
    var cross = svg('line', { class: 'lg-cross', y1: m.t, y2: H - m.b, x1: -10, x2: -10 }); g.appendChild(cross);
    var dots = data.map(function (p, i) { var c = svg('circle', { class: 'lg-dot', cx: x(i), cy: y(p.value), r: 4 }); g.appendChild(c); return c; });
    var readout = el('p', { class: 'lg-readout', 'aria-live': 'polite' });
    function show(i) {
      dots.forEach(function (d, j) { d.setAttribute('r', j === i ? 6 : 4); d.classList.toggle('is-on', j === i); });
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
      readout.textContent = data[i].label + ': ' + trendFmt(stat, data[i].value, mode) + ' ' + stat.label;
    }
    var hit = svg('rect', { class: 'lg-hit', x: m.l - 8, y: 0, width: W - m.l - m.r + 16, height: H, tabindex: '0', 'aria-label': 'Move along the seasons with the arrow keys' });
    var cur = data.length - 1;
    hit.addEventListener('pointermove', function (e) {
      var b = g.getBoundingClientRect(), px = (e.clientX - b.left) * W / b.width, best = 0;
      data.forEach(function (p, i) { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
      cur = best; show(best);
    });
    hit.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { cur = Math.max(0, Math.min(data.length - 1, cur + (e.key === 'ArrowLeft' ? -1 : 1))); show(cur); e.preventDefault(); }
    });
    g.appendChild(hit);
    host.appendChild(g); host.appendChild(readout);
    show(cur);
  }
  function trends(save) {
    var T = window.HDLeagueTrends, type = state.trendType, rows = T.seasons(save, type), mode = state.trendMode;
    var hasPO = T.seasons(save, 'playoffs').length > 0;
    var stat = T.STATS.filter(function (x) { return x.id === state.trendStat; })[0] || T.STATS[0];
    var tools = el('div', { class: 'lg-filters' }, [
      selectField('lg-tstat', 'Statistic', stat.id, T.STATS.map(function (x) { return [x.id, x.title + ' (' + x.label + ')']; })),
      hasPO ? selectField('lg-ttype', 'Games', type, [['regular', 'Regular season'], ['playoffs', 'Playoffs']]) : null,
      el('div', { class: 'hd-field lg-field' }, [el('span', { class: 'hd-label', text: 'Basis' }), el('div', { class: 'hd-segmented lg-seg', role: 'radiogroup', 'aria-label': 'Basis' }, T.MODES.map(function (md) {
        return el('label', { title: T.MODE_LABELS[md] }, [el('input', { type: 'radio', name: 'lg-tmode', value: md, checked: mode === md, 'data-lg-tmode': '', 'aria-label': T.MODE_LABELS[md] }), el('span', { text: { perGame: 'Per game', totals: 'Totals', per100: 'Per 100' }[md] })]);
      }))])
    ]);
    if (!rows.length) return [panel('trends', 'League Trends', [tools, el('p', { class: 'lg-empty', text: 'Trends appear once games have been played.' })])];
    var chartHost = el('div', { class: 'lg-chart-host', 'data-lg-chart': '' });
    var note = stat.kind === 'pct' || stat.kind === 'rate' ? 'Percentages and ratings are the same on every basis.' : null;
    var cols = [['season', 'Season', 'Season', function (r) { return r.seasonYear; }, function (r) { return r.label; }, true],
      ['games', 'G', 'Games recorded', function (r) { return r.games; }, function (r) { return int(r.games); }],
      ['min', 'Min', 'Minutes per game (shows the league’s game length, overtime included)', function (r) { return r.minutes; }, function (r) { return d1(r.minutes); }]]
      .concat(T.STATS.map(function (x) {
        return [x.id, x.label, x.title, function (r) { return r.values[mode][x.id]; }, function (r) {
          var v = r.values[mode][x.id];
          return x.kind === 'extra' && v != null && r.coverage.extra < r.coverage.games ? trendFmt(x, v, mode) + '*' : trendFmt(x, v, mode);
        }];
      }));
    var partial = rows.filter(function (r) { return r.coverage.extra < r.coverage.games; });
    return [panel('trends', 'League Trends', [tools, chartHost,
      el('p', { class: 'lg-note', text: stat.title + ' · ' + T.MODE_LABELS[mode] + (note ? ' · ' + note : '') + ' · ' + (type === 'playoffs' ? 'Playoffs' : 'Regular season') }),
      sortTable(cols, rows.map(function (r) { return Object.assign({ user: r.seasonYear === save.calendar.seasonYear }, r); }), state.trendSort, 'trends', 'League trends by season'),
      el('p', { class: 'lg-legend', text: 'Per team game = league total ÷ team games (each game counts once for each team); per 100 possessions uses the Basketball-Reference possession estimate. Shooting percentages are league makes ÷ attempts; AST% = assists ÷ field goals made (assists are credited only on made shots); pace is possessions per 48 minutes. Per-game values are as played: a season with shorter quarters shows lower per-game numbers (see Min).' +
        (partial.length ? ' * Points in the paint (PITP) and fast-break points (FBP) for ' + partial.map(function (r) { return r.label + ' (' + r.coverage.extra + ' of ' + r.coverage.games + ' games)'; }).join(', ') + ' come from the games whose box scores were still kept; league totals and per-100 values for those seasons are not shown.' : '') }),
      el('p', { class: 'lg-legend', text: 'Not available: ' + T.UNAVAILABLE.map(function (u) { return u.label + ' (' + u.reason.replace(/\.$/, '').toLowerCase() + ')'; }).join('; ') + '.' })
    ])];
  }

  /* --- League Records ------------------------------------------------------------------------ */

  var REC_KINDS = [['game', 'Single game'], ['season', 'Single season'], ['career', 'Career'], ['team', 'Team']];
  function fmtRec(v, f) {
    if (v == null) return '—';
    if (f === 'pct') return v.toFixed(3).replace(/^0/, '');
    if (f === 'd1') return v.toFixed(1);
    if (f === 'd3') return v.toFixed(3).replace(/^0/, '');
    return int(v);
  }
  function seasonLabel(Y) { return window.HDSeason.label(Y); }
  function playerCell(pl) {
    return el('span', { class: 'lg-who' }, [pl.portrait ? dom.portrait(pl.portrait, { className: 'lg-portrait' }) : null, playerBtn(pl.id, pl.name),
      pl.retired ? el('span', { class: 'lg-chip', title: 'Retired', text: 'Ret.' }) : null]);
  }
  function smallTeam(t, Y) {
    if (!t) return '—';
    return el('button', { class: 'lg-team', type: 'button', 'data-lg-team': t.id, 'data-lg-year': Y != null ? String(Y) : null, title: 'Open ' + t.fullName + (Y != null ? ' (' + seasonLabel(Y) + ')' : '') + ' in Team History' }, [
      t.logo ? el('img', { class: 'lg-logo', src: t.logo, alt: '', width: 22, height: 22, loading: 'lazy' }) : null, el('span', { text: t.abbreviation || t.fullName })]);
  }
  function records(save) {
    var R = window.HDLeagueRecords, book = state.recBook, kind = state.recKind;
    var stats = kind === 'game' ? R.GAME_STATS : kind === 'season' ? R.SEASON_STATS : kind === 'career' ? R.CAREER_STATS : R.TEAM_RECORDS[book];
    var key = state.recStat[kind + '|' + book] || stats[0][0];
    if (!stats.some(function (x) { return x[0] === key; })) key = stats[0][0];
    var stat = stats.filter(function (x) { return x[0] === key; })[0];
    var tools = el('div', { class: 'lg-filters' }, [
      el('div', { class: 'hd-field lg-field' }, [el('span', { class: 'hd-label', text: 'Record book' }), el('div', { class: 'hd-segmented lg-seg', role: 'radiogroup', 'aria-label': 'Record book' }, R.BOOKS.map(function (b) {
        return el('label', null, [el('input', { type: 'radio', name: 'lg-rbook', value: b[0], checked: book === b[0], 'data-lg-rbook': '' }), el('span', { text: b[1] })]);
      }))]),
      el('div', { class: 'hd-field lg-field' }, [el('span', { class: 'hd-label', text: 'Records' }), el('div', { class: 'hd-segmented lg-seg', role: 'radiogroup', 'aria-label': 'Kind of record' }, REC_KINDS.map(function (k) {
        return el('label', null, [el('input', { type: 'radio', name: 'lg-rkind', value: k[0], checked: kind === k[0], 'data-lg-rkind': '' }), el('span', { text: k[1] })]);
      }))]),
      selectField('lg-rstat', 'Category', key, stats.map(function (x) { return [x[0], kind === 'team' ? x[1] : x[2]]; }))
    ]);
    var res, cols, note = null, empty = 'No records yet: they appear as games are played.';
    var rk = ['rank', '#', 'Rank', null, function (r) { return String(r.rank); }];
    if (kind === 'game') {
      res = R.gameRecords(save, book, key, 10);
      cols = [rk, ['player', 'Player', 'Player', null, function (r) { return playerCell(r.player); }, true],
        ['value', stat[1], stat[2], null, function (r) { return el('strong', { text: fmtRec(r.value, stat[3]) }); }],
        ['team', 'Team', 'Team in that game', null, function (r) { return smallTeam(r.team, r.seasonYear); }, true],
        ['opp', 'Opp', 'Opponent', null, function (r) { return r.opponent ? (r.home ? 'vs ' : '@ ') + (r.opponent.abbreviation || r.opponent.fullName) : '—'; }, true],
        ['season', 'Season', 'Season', null, function (r) { return seasonLabel(r.seasonYear); }, true],
        ['date', 'Game', 'Open the box score', null, function (r) { return el('button', { class: 'lg-link', type: 'button', 'data-lg-game': r.gameId, title: 'Open the box score', text: date(r.date) }); }, true]];
      if (res.partial.length) note = 'For ' + res.partial.map(seasonLabel).join(', ') + ' only each player’s best game of the season is on record (older box scores were no longer kept when the record book began), so a second big game by the same player that season can be missing.';
    } else if (kind === 'season') {
      res = R.seasonRecords(save, book, key, 10);
      cols = [rk, ['player', 'Player', 'Player', null, function (r) { return playerCell(r.player); }, true],
        ['value', stat[1], stat[2], null, function (r) { return el('strong', { text: fmtRec(r.value, stat[3]) }); }],
        ['team', 'Team', 'Team(s) that season', null, function (r) { return r.teams.length ? el('span', { class: 'lg-who' }, r.teams.map(function (t) { return smallTeam(t, r.seasonYear); })) : '—'; }, true],
        ['season', 'Season', 'Season', null, function (r) { return seasonLabel(r.seasonYear) + (r.current ? ' (in progress)' : ''); }, true]];
      note = /^(pg|pct)\.|adv\.(per|ts|ws48|bpm)$/.test(key) ? 'Rate records use the league-leader minimums (games, made shots or minutes, scaled to the season’s games).' : null;
    } else if (kind === 'career') {
      res = R.careerRecords(save, book, key, 10);
      cols = [rk, ['player', 'Player', 'Player', null, function (r) { return playerCell(r.player); }, true],
        ['value', stat[1], stat[2], null, function (r) { return el('strong', { text: fmtRec(r.value, stat[3]) }); }],
        ['years', 'Seasons', 'Seasons in this league', null, function (r) { return r.seasons + ' (' + (r.from === r.to ? seasonLabel(r.from) : seasonLabel(r.from) + ' to ' + seasonLabel(r.to)) + ')'; }, true]];
      note = 'Careers in this league only; retired players keep their records.';
    } else {
      res = R.teamRecords(save, book, key, 10);
      var game = key === 'highScore' || key === 'margin', streak = key === 'winStreak' || key === 'loseStreak';
      cols = [rk, ['team', 'Team', 'Franchise (name at the time)', null, function (r) { return smallTeam(r.team, key === 'titles' ? null : r.seasonYear); }, true],
        ['value', key === 'titles' ? 'Titles' : streak ? 'Games' : key === 'margin' ? 'Margin' : key === 'highScore' ? 'Points' : 'Wins', stat[2], null, function (r) { return el('strong', { text: String(r.value) + (r.open ? '*' : '') }); }]];
      if (key === 'mostWins' || key === 'fewestWins') cols.push(['rec', 'W–L', 'Record', null, function (r) { return r.w + '–' + r.l; }]);
      if (game) cols.push(['opp', 'Opp', 'Opponent', null, function (r) { return r.opponent ? r.opponent.abbreviation || r.opponent.fullName : '—'; }, true], ['score', 'Score', 'Final score', null, function (r) { return r.score + (r.ot ? ' (OT)' : ''); }]);
      if (streak) cols.push(['span', 'Dates', 'First and last game of the streak', null, function (r) { return date(r.from) + ' – ' + date(r.to); }, true]);
      cols.push(['season', key === 'titles' ? 'Latest' : 'Season', key === 'titles' ? 'Most recent title' : 'Season', null, function (r) { return seasonLabel(r.seasonYear); }, true]);
      if (game) cols.push(['date', 'Game', 'Open the box score', null, function (r) { return el('button', { class: 'lg-link', type: 'button', 'data-lg-game': r.gameId, title: 'Open the box score', text: date(r.date) }); }, true]);
      if (streak && res.rows.some(function (r) { return r.open; })) note = '* Still going.';
      if (key === 'mostWins' || key === 'fewestWins') empty = 'No completed regular season yet.';
      if (key === 'titles') empty = 'No champion crowned yet.';
    }
    var body = res.rows.length ? el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': stat[2] + ' records (scrolls sideways)' }, [el('table', { class: 'cs-table lg-table lg-records' }, [
      el('caption', { class: 'hd-visually-hidden', text: stat[2] + ' — ' + (book === 'regular' ? 'regular season' : 'postseason') }),
      el('thead', null, [el('tr', null, cols.map(function (c) { return el('th', { scope: 'col', class: 'cs-th' + (c[5] ? ' is-text' : '') }, [el('abbr', { title: c[2], text: c[1] })]); }))]),
      el('tbody', null, res.rows.map(function (r) {
        var mine = (r.teamId || (r.teams && r.teams[0] && r.teams[0].id)) === save.userTeamId;
        return el('tr', { class: 'cs-row' + (mine ? ' is-current' : '') + (r.rank === 1 ? ' is-record' : '') }, cols.map(function (c) {
          var v = c[4](r), kids = typeof v === 'string' || v == null ? null : [v];
          return el('td', { class: c[5] ? 'is-text' : '', text: kids ? null : (v == null ? '—' : v) }, kids);
        }));
      }))
    ])]) : el('p', { class: 'lg-empty', text: empty });
    return [panel('records', 'League Records', [tools, el('p', { class: 'lg-sub', text: stat[2] + ' · ' + (book === 'regular' ? 'Regular season' : 'Postseason (playoffs, Finals and the Play-In)') + ' · top 10, ties share a rank' }), body,
      note ? el('p', { class: 'lg-legend', text: note }) : null,
      el('p', { class: 'lg-legend', text: 'Only games played in this league count: no real-world records are imported.' })])];
  }

  /* --- League History ---------------------------------------------------------------------------- */

  function history(save) {
    var R = window.HDLeagueRecords, Aw = window.HDAwards, rows = R.history(save), Hn = window.HDHonors && save.honors ? window.HDHonors : null;
    // the season's most Player of the Week honors (scripts/honors.js), ties shared
    function potwCell(Y) {
      var c = {}, names = {};
      Hn.list(save, { seasonYear: Y, type: 'POTW' }).forEach(function (h) { c[h.playerId] = (c[h.playerId] || 0) + 1; names[h.playerId] = h.playerName; });
      var top = Math.max.apply(null, [0].concat(Object.keys(c).map(function (k) { return c[k]; })));
      if (!top) return el('span', { class: 'lg-muted', text: '—' });
      return el('span', { class: 'lg-who' }, Object.keys(c).filter(function (k) { return c[k] === top; }).sort().map(function (k) { return playerBtn(k, names[k]); })
        .concat([el('span', { class: 'lg-muted', text: '×' + top })]));
    }
    var sixth = Aw && Aw.sixthLabel ? Aw.sixthLabel(save) : 'Sixth Man of the Year';
    var AW = { MVP: ['MVP', 'Most Valuable Player'], DPOY: ['DPOY', 'Defensive Player of the Year'], ROY: ['ROY', 'Rookie of the Year'], SMOY: [Aw && Aw.shortLabel ? Aw.shortLabel(save, 'SMOY') : '6MOY', sixth],
      MIP: ['MIP', 'Most Improved Player'], COTY: ['COTY', 'Coach of the Year'], EOTY: ['EOTY', 'Executive of the Year'] };
    function winnerCell(w, r) {
      if (!w) return el('span', { class: 'lg-muted', text: r.current && !r.awardsFinal ? 'Pending' : '—' });
      if (w.kind === 'player') return playerBtn(w.id, w.name);
      if (w.kind === 'coach') return el('button', { class: 'lg-link pp-trigger', type: 'button', 'data-coach-id': w.id, 'aria-haspopup': 'dialog', text: w.name });
      var t = w.teamId ? (save.teams || []).filter(function (x) { return x.id === w.teamId; })[0] : null;
      return el('span', { text: w.name || ((t ? t.fullName : 'Team') + ' front office') + (w.user ? ' (you)' : '') });
    }
    var head = [['season', 'Season', 'Season'], ['champ', 'Champion', 'League champion'], ['ru', 'Runner-up', 'Finals runner-up'], ['fin', 'Finals', 'Finals series result'],
      ['best', 'Best record', 'Best regular-season record']].concat(R.AWARD_COLS.map(function (k) { return [k, AW[k][0], AW[k][1]]; }))
      .concat(Hn ? [['potw', 'Most POTW', 'Most Player of the Week honors that season']] : []).concat([['links', 'Season pages', 'Standings, bracket, awards, draft and statistics for the season']]);
    var asYears = window.HDAllStar && window.HDAllStar.seasonYears ? window.HDAllStar.seasonYears(save) : [];
    if (!rows.length) return [panel('history', 'League History', [el('p', { class: 'lg-empty', text: 'No seasons yet.' })])];
    var table = el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'League history (scrolls sideways)' }, [el('table', { class: 'cs-table lg-table lg-history' }, [
      el('caption', { class: 'hd-visually-hidden', text: 'League history by season' }),
      el('thead', null, [el('tr', null, head.map(function (h, i) { return el('th', { scope: 'col', class: 'cs-th is-text' + (i === 0 ? ' cs-sticky' : '') }, [el('abbr', { title: h[2], text: h[1] })]); }))]),
      el('tbody', null, rows.map(function (r) {
        var Y = r.seasonYear, pending = r.current && !r.champion;
        r.allStar = asYears.indexOf(Y) !== -1;
        var links = el('span', { class: 'lg-links' }, [
          el('button', { class: 'lg-link', type: 'button', 'data-lg-go': 'standings', 'data-lg-y': String(Y), text: 'Standings' }),
          r.postseasonStarted ? el('button', { class: 'lg-link', type: 'button', 'data-lg-go': 'playoffs', 'data-lg-y': String(Y), text: 'Bracket' }) : null,
          el('button', { class: 'lg-link', type: 'button', 'data-lg-go': 'awards', 'data-lg-y': String(Y), text: 'Awards' }),
          Hn ? el('button', { class: 'lg-link', type: 'button', 'data-lg-go': 'honors', 'data-lg-y': String(Y), text: 'Honors' }) : null,
          r.draftYear ? el('button', { class: 'lg-link', type: 'button', 'data-lg-go': 'draft', 'data-lg-y': String(r.draftYear), text: 'Draft' }) : null,
          el('button', { class: 'lg-link', type: 'button', 'data-lg-go': 'stats', 'data-lg-y': String(Y), text: 'Stats' }),
          r.allStar ? el('button', { class: 'lg-link', type: 'button', 'data-lg-asy': String(Y), text: 'All-Star' }) : null
        ]);
        return el('tr', { class: 'cs-row' + (r.champion ? ' is-champion' : '') + (r.champion && r.champion === save.userTeamId ? ' is-current' : '') }, [
          el('th', { scope: 'row', class: 'is-text cs-sticky' }, [el('strong', { text: seasonLabel(Y) })]),
          el('td', { class: 'is-text lg-champ' }, [r.champion ? el('span', { class: 'lg-who' }, [el('span', { class: 'lg-trophy', 'aria-hidden': 'true', text: '🏆' }), teamBtn(r.championTeam, r.champion, r.championTeam ? r.championTeam.fullName : r.champion)]) : el('span', { class: 'lg-muted', text: pending ? 'In progress' : '—' })]),
          el('td', { class: 'is-text' }, [r.finals ? teamBtn(r.finals.runnerUpTeam, r.finals.runnerUp, r.finals.runnerUpTeam ? r.finals.runnerUpTeam.fullName : r.finals.runnerUp) : el('span', { class: 'lg-muted', text: '—' })]),
          el('td', { class: 'is-text', text: r.finals ? r.finals.score : '—' }),
          el('td', { class: 'is-text' }, [r.best ? el('span', { class: 'lg-who' }, r.best.map(function (b) { return el('span', { class: 'lg-who' }, [smallTeam(b.team, Y), el('span', { class: 'lg-muted', text: b.w + '–' + b.l })]); })) : el('span', { class: 'lg-muted', text: r.current ? 'In progress' : '—' })])
        ].concat(R.AWARD_COLS.map(function (k) { return el('td', { class: 'is-text' }, [winnerCell(r.awards[k], r)]); }))
          .concat(Hn ? [el('td', { class: 'is-text' }, [potwCell(Y)])] : []).concat([el('td', { class: 'is-text' }, [links])]));
      }))
    ])]);
    return [panel('history', 'League History', [table,
      el('p', { class: 'lg-legend', text: 'Champions are listed only once the Finals end, the best record once the regular season is over, and award winners once the awards are final. Results are never rewritten: names are as they were that season. Executive of the Year for a computer-run team goes to its front office (no name is invented).' })])];
  }

  /* --- render ------------------------------------------------------------------------------ */

  // The Hall of Fame badge (hall-of-fame-ui.js) after a member's name
  var hofSave = null;
  function withHof(id, node) { var b = window.HDHallOfFameUI && hofSave ? window.HDHallOfFameUI.badge(hofSave, id) : null; return b ? el('span', { class: 'hof-wrap' }, [node, b]) : node; }

  function render(container, save, ctx) {
    hofSave = save;
    if (!state || state.saveId !== save.id) state = { saveId: save.id, tab: 'overview', leaderCat: 'pts', leaderMode: 'perGame', powerSort: { key: 'rank', dir: 'asc' }, teamSort: { key: 'team', dir: 'asc' }, conf: '', div: '', search: '',
      inj: { team: '', conf: '', sev: '', dur: '', pos: '' }, injSort: { key: 'ovr', dir: 'desc' },
      txq: { season: save.calendar.seasonYear, teamId: '', type: 'all', from: '', to: '' }, txLimit: 100,
      trendStat: 'pts', trendMode: 'perGame', trendType: 'regular', trendSort: { key: 'season', dir: 'desc' },
      recBook: 'regular', recKind: 'game', recStat: {} };
    if (pendingTab) { state.tab = pendingTab; pendingTab = null; }
    if (window.HDPowerRankings && !save.powerRankings) window.HDPowerRankings.ensure(save);
    var root = el('div', { class: 'lg-root' });
    container.appendChild(root);

    function draw(focusSel) {
      root.textContent = '';
      var h = L().header(save);
      root.appendChild(el('div', { class: 'lg-bar' }, [
        el('p', { class: 'lg-league' }, [el('strong', { text: h.name }), el('span', { class: 'lg-muted', text: ' · ' + h.seasonLabel + ' · ' + date(h.date, true) + ' · ' + h.phase })])
      ]));
      root.appendChild(el('div', { class: 'sc-tabs lg-tabs', role: 'tablist', 'aria-label': 'League' }, TABS.map(function (t) {
        return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === t[0]), 'data-lg-tab': t[0], text: t[1] });
      })));
      var views = { power: power, teams: teams, injuries: injuries, transactions: transactions, trends: trends, records: records, history: history,
        allstar: function (sv) { return window.HDAllStarUI ? window.HDAllStarUI.leagueView(sv, ctx, function (copy, focusSel) { save = copy; draw(focusSel); }) : []; },
        rivalries: function (sv) { return window.HDRivalriesUI ? window.HDRivalriesUI.leagueView(sv, ctx) : []; },
        h2h: function (sv) { return window.HDHeadToHeadUI ? window.HDHeadToHeadUI.leagueView(sv, ctx) : []; } };
      var kids = (views[state.tab] || overview)(save);
      kids.forEach(function (k) { root.appendChild(k); });
      var ch = root.querySelector('[data-lg-chart]');
      if (ch) { var T = window.HDLeagueTrends; lineChart(ch, T.series(save, state.trendStat, state.trendMode, state.trendType), T.STATS.filter(function (x) { return x.id === state.trendStat; })[0] || T.STATS[0], state.trendMode); }
      if (focusSel) { var f = root.querySelector(focusSel); if (f) f.focus(); }
    }

    root.addEventListener('click', function (e) {
      var x;
      if ((x = e.target.closest('[data-lg-tab]'))) { state.tab = x.getAttribute('data-lg-tab'); draw('[data-lg-tab="' + state.tab + '"][role="tab"]'); return; }
      if ((x = e.target.closest('[data-lg-asy]'))) { window.HDAllStarUI.showSeason(Number(x.getAttribute('data-lg-asy'))); state.tab = 'allstar'; draw('[data-lg-tab="allstar"][role="tab"]'); return; }
      if ((x = e.target.closest('[data-lg-game]'))) { if (window.HDScheduleUI && window.HDScheduleUI.openGame) window.HDScheduleUI.openGame(save, x.getAttribute('data-lg-game'), null); return; }
      if ((x = e.target.closest('[data-lg-go]'))) {
        var Yg = Number(x.getAttribute('data-lg-y')), where = x.getAttribute('data-lg-go');
        if (where === 'standings' && window.HDStandingsUI && window.HDStandingsUI.showSeason) window.HDStandingsUI.showSeason(save, Yg);
        if (where === 'playoffs' && window.HDPlayoffsUI && window.HDPlayoffsUI.showSeason) window.HDPlayoffsUI.showSeason(save, Yg);
        if (where === 'awards' && window.HDAwardsUI && window.HDAwardsUI.showSeason) window.HDAwardsUI.showSeason(save, Yg);
        if (where === 'draft' && window.HDDraftUI && window.HDDraftUI.showYear) window.HDDraftUI.showYear(save, Yg);
        if (where === 'stats' && window.HDStatsUI && window.HDStatsUI.show) window.HDStatsUI.show(save, { year: Yg });
        if (where === 'honors') { if (window.HDHonorsUI) window.HDHonorsUI.showSeason(save, Yg); if (window.HDAwardsUI && window.HDAwardsUI.showHonors) window.HDAwardsUI.showHonors(); where = 'awards'; }
        if (ctx && ctx.go) ctx.go(where);
        return;
      }
      if ((x = e.target.closest('[data-lg-team]'))) {
        var ty = x.getAttribute('data-lg-year');
        if (window.HDTeamHistoryUI && window.HDTeamHistoryUI.showTeam) window.HDTeamHistoryUI.showTeam(save, x.getAttribute('data-lg-team'), ty ? Number(ty) : null);
        if (ctx && ctx.go) ctx.go('team-history');
        return;
      }
      if ((x = e.target.closest('[data-lg-stats]'))) {
        var cat = L().LEADER_CATS.filter(function (c) { return c.id === x.getAttribute('data-lg-stats'); })[0];
        if (cat && window.HDStatsUI && window.HDStatsUI.show) window.HDStatsUI.show(save, { category: cat.category, mode: x.getAttribute('data-lg-mode') === 'totals' ? 'totals' : 'perGame', year: Number(x.getAttribute('data-lg-year')), sortKey: cat.statsCol });
        if (ctx && ctx.go) ctx.go('stats');
        return;
      }
      if ((x = e.target.closest('[data-lg-sort]'))) {
        var parts = x.getAttribute('data-lg-sort').split(':'), which = { power: 'powerSort', teams: 'teamSort', inj: 'injSort', trends: 'trendSort' }[parts[0]], k = parts[1];
        var lowFirst = (which === 'powerSort' && k === 'rank') || ['team', 'city', 'conf', 'div', 'arena', 'owner', 'gm', 'coach', 'name', 'pos', 'inj', 'ret'].indexOf(k) !== -1;
        state[which] = state[which].key === k ? { key: k, dir: state[which].dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: lowFirst ? 'asc' : 'desc' };
        draw('[data-lg-sort="' + parts[0] + ':' + k + '"]');
        return;
      }
      if (e.target.closest('[data-lg-txmore]')) { state.txLimit += 100; draw(); }
    });
    root.addEventListener('change', function (e) {
      var t = e.target;
      if (t.hasAttribute('data-lg-cat')) { state.leaderCat = t.value; draw('[data-lg-cat]'); return; }
      if (t.hasAttribute('data-lg-lmode')) { state.leaderMode = t.value; draw('[name="lg-lmode"]:checked'); return; }
      if (t.hasAttribute('data-lg-tmode')) { state.trendMode = t.value; draw('[name="lg-tmode"]:checked'); return; }
      if (t.hasAttribute('data-lg-rbook')) { state.recBook = t.value; draw('[name="lg-rbook"]:checked'); return; }
      if (t.hasAttribute('data-lg-rkind')) { state.recKind = t.value; draw('[name="lg-rkind"]:checked'); return; }
      var f = t.getAttribute('data-lg-filter');
      if (!f) return;
      var INJ = { team: 'team', iconf: 'conf', sev: 'sev', dur: 'dur', pos: 'pos' }, TXQ = { txseason: 'season', txteam: 'teamId', txtype: 'type', txfrom: 'from', txto: 'to' };
      if (INJ[f]) state.inj[INJ[f]] = t.value;
      else if (TXQ[f]) { state.txq[TXQ[f]] = t.value; state.txLimit = 100; }
      else if (f === 'tstat') state.trendStat = t.value;
      else if (f === 'ttype') state.trendType = t.value;
      else if (f === 'rstat') state.recStat[state.recKind + '|' + state.recBook] = t.value;
      else { state[f] = t.value; if (f === 'conf') state.div = ''; }
      draw('#lg-' + f);
    });
    root.addEventListener('input', function (e) {
      if (!e.target.hasAttribute('data-lg-search')) return;
      state.search = e.target.value;
      var pos = e.target.selectionStart;
      draw('#lg-search');
      var s = root.querySelector('#lg-search'); if (s && pos != null) s.setSelectionRange(pos, pos);
    });
    draw();
  }

  // Open on a sub-tab next time the section renders (Rivalries links from other screens)
  var pendingTab = null;
  function showTab(save, tab) { pendingTab = tab; if (state && state.saveId === save.id) state.tab = tab; }

  window.HDLeagueUI = { render: render, showTab: showTab, lineChart: lineChart };   // lineChart: reused by the Finances tab (cap history)
})();
