/* ==========================================================================
   HOOPS DYNASTY — Team History section (model: scripts/team-history.js)

   HDTeamHistoryUI.render(container, save, ctx)
   Franchise History for any franchise (picker; defaults to yours):
   - Header: logo, colors, city, conference, division, market, arena,
     seasons, all-time regular-season record, postseason record (play-in kept
     apart), playoff appearances, division / conference / league titles,
     earlier names and cities (only when they really changed).
   - Championships: gold, with the Finals opponent and series score; an
     empty state when there are none.
   - Season by season: newest first, sortable, scrolls sideways with the
     season column pinned; * marks a playoff appearance, champions in gold,
     the current season marked in progress.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function TH() { return window.HDTeamHistory; }
  function Sn() { return window.HDSeason; }
  var state = null;

  function fmtPct(p) { return window.HDStandings.fmtPct(p); }
  function d1(v) { return v == null ? '—' : v.toFixed(1); }
  function signed(v, dp) { return v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(dp); }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function hex(c) { return /^#[0-9A-Fa-f]{6}$/.test(c || '') ? c : null; }
  function names(list) { return list && list.length ? list.map(function (x) { return x.name + (x.interim ? ' (interim)' : ''); }).join(', ') : '—'; }
  var MARKET = { small: 'Small', medium: 'Medium', large: 'Large' };

  // Season table columns: id, header, tooltip, value (for sorting), cell text, text column?
  var COLS = [
    ['seasonYear', 'Season', 'Season', function (r) { return r.seasonYear; }, null, true],
    ['league', 'Lg', 'League', function (r) { return r.league; }, function (r) { return r.league; }, true],
    ['team', 'Team', 'Franchise name that season', function (r) { return r.identity.fullName; }, function (r) { return r.identity.fullName; }, true],
    ['gp', 'G', 'Games played (regular season)', function (r) { return r.gp; }, function (r) { return String(r.gp); }],
    ['w', 'W', 'Wins', function (r) { return r.w; }, function (r) { return String(r.w); }],
    ['l', 'L', 'Losses', function (r) { return r.l; }, function (r) { return String(r.l); }],
    ['pct', 'W/L%', 'Winning percentage', function (r) { return r.pct; }, function (r) { return fmtPct(r.pct); }],
    ['confRank', 'Conf', 'Finish in the conference', function (r) { return r.confRank; }, function (r) { return r.confRank ? ordinal(r.confRank) : '—'; }],
    ['divRank', 'Div', 'Finish in the division', function (r) { return r.divRank; }, function (r) { return r.divRank ? ordinal(r.divRank) : '—'; }],
    ['srs', 'SRS', 'Simple Rating System: average margin adjusted for opponents (0 = league average)', function (r) { return r.srs; }, function (r) { return signed(r.srs, 2); }],
    ['pace', 'Pace', 'Possessions per 48 minutes', function (r) { return r.pace; }, function (r) { return d1(r.pace); }],
    ['offRtg', 'ORtg', 'Offensive rating: points scored per 100 possessions', function (r) { return r.offRtg; }, function (r) { return d1(r.offRtg); }],
    ['defRtg', 'DRtg', 'Defensive rating: points allowed per 100 possessions', function (r) { return r.defRtg; }, function (r) { return d1(r.defRtg); }],
    ['netRtg', 'NRtg', 'Net rating: offensive minus defensive rating', function (r) { return r.netRtg; }, function (r) { return signed(r.netRtg, 1); }],
    ['ppg', 'PPG', 'Points per game', function (r) { return r.ppg; }, function (r) { return d1(r.ppg); }],
    ['oppPpg', 'Opp PPG', 'Opponent points per game', function (r) { return r.oppPpg; }, function (r) { return d1(r.oppPpg); }],
    ['coach', 'Coach', 'Head coach', function (r) { return names(r.coaches); }, function (r) { return names(r.coaches); }, true],
    ['gm', 'GM', 'General manager', function (r) { return names(r.gms); }, function (r) { return names(r.gms); }, true],
    ['result', 'Playoffs', 'Postseason result', function (r) { return r.result.label; }, function (r) { return r.result.label; }, true]
  ];

  function fact(label, value) { return el('div', { class: 'th-fact' }, [el('dt', { text: label }), el('dd', { text: value == null || value === '' ? '—' : String(value) })]); }

  function header(ov) {
    var t = ov.team, h = ov.header, c = t && t.colors || {};
    var swatches = ['primary', 'secondary', 'tertiary'].map(function (k) {
      var v = hex(c[k]);
      return v ? el('span', { class: 'th-swatch', style: { background: v }, title: k.charAt(0).toUpperCase() + k.slice(1) + ' color ' + v, role: 'img', 'aria-label': k + ' color ' + v }) : null;
    }).filter(Boolean);
    var place = [h.city, h.state].filter(Boolean).join(', ');
    var facts = [
      fact('Location', place || null),
      fact('Conference', h.conferenceName),
      fact('Division', h.divisionName),
      fact('Market', MARKET[h.marketSize] || h.marketSize),
      fact('Arena', h.arena ? h.arena + (h.capacity ? ' (' + h.capacity.toLocaleString('en-US') + ')' : '') : null),
      fact('In this league since', h.firstSeason),
      fact('Seasons', h.seasons ? h.seasons + ' (' + h.firstSeason + (h.seasons > 1 ? ' to ' + h.lastSeason : '') + ')' : null),
      fact('Record', h.w + h.l ? h.w + '–' + h.l + ' (' + fmtPct(h.pct) + ')' : null),
      fact('Playoff appearances', h.playoffApps),
      fact('Playoff record', h.playoffW + h.playoffL ? h.playoffW + '–' + h.playoffL : '—'),
      h.playInW + h.playInL ? fact('Play-In record', h.playInW + '–' + h.playInL) : null,
      fact('Division titles', h.divTitles),
      fact('Conference titles', h.confTitles),
      fact('Championships', h.titles),
      h.names.length ? fact('Earlier names', h.names.map(function (x) { return x.fullName + ' (' + (x.from === x.to ? x.from : x.from + ' to ' + x.to) + ')'; }).join('; ')) : null,
      h.locations.length ? fact('Earlier cities', h.locations.map(function (x) { return x.city + ' (' + (x.from === x.to ? x.from : x.from + ' to ' + x.to) + ')'; }).join('; ')) : null
    ].filter(Boolean);
    return el('section', { class: 'hd-panel th-head', style: hex(c.primary) ? { '--th-team': c.primary } : null, 'aria-label': 'Franchise overview' }, [
      el('div', { class: 'th-id' }, [
        t && t.logo ? el('img', { class: 'th-logo', src: t.logo, alt: '', width: 72, height: 72 }) : null,
        el('div', { class: 'th-id-text' }, [
          el('h2', { class: 'th-name', text: t ? t.fullName : 'Unknown franchise' }),
          el('p', { class: 'th-sub', text: [place, h.conferenceName].filter(Boolean).join(' · ') }),
          swatches.length ? el('div', { class: 'th-swatches', 'aria-label': 'Team colors' }, swatches) : null
        ])
      ]),
      el('dl', { class: 'th-facts' }, facts)
    ]);
  }

  function champs(ov) {
    var list = ov.championships;
    return el('section', { class: 'hd-panel th-champs', 'aria-labelledby': 'th-champs-h' }, [
      el('h2', { class: 'hd-eyebrow th-h', id: 'th-champs-h', text: 'Championships' }),
      list.length ? el('ul', { class: 'th-champ-list' }, list.map(function (c) {
        return el('li', { class: 'th-champ' }, [
          dom.icon('trophy', 'th-trophy'),
          el('span', { class: 'th-champ-season', text: c.label }),
          el('span', { class: 'th-champ-detail', text: c.opponent ? 'def. ' + c.opponent.fullName + (c.score ? ' ' + c.score : '') : 'League Finals' })
        ]);
      })) : el('p', { class: 'th-empty', text: 'No league championships yet. Titles appear here once they’re won.' })
    ]);
  }

  function table(ov) {
    var srt = state.sort, col = COLS.filter(function (c) { return c[0] === srt.key; })[0] || COLS[0], sign = srt.dir === 'asc' ? 1 : -1;
    var rows = ov.rows.slice().sort(function (a, b) {
      var x = col[3](a), y = col[3](b);
      if (x == null && y == null) return b.seasonYear - a.seasonYear;
      if (x == null) return 1; if (y == null) return -1;
      var d = typeof x === 'string' ? x.localeCompare(y) : x - y;
      return sign * d || b.seasonYear - a.seasonYear;
    });
    var head = el('tr', null, COLS.map(function (c, i) {
      var on = c[0] === srt.key;
      return el('th', { scope: 'col', class: 'cs-th' + (c[5] ? ' is-text' : '') + (i === 0 ? ' cs-sticky' : ''), 'aria-sort': on ? (srt.dir === 'asc' ? 'ascending' : 'descending') : null }, [
        el('button', { class: 'cs-sort', type: 'button', 'data-th-sort': c[0], title: c[2] + ' (sort)' }, [el('abbr', { title: c[2], text: c[1] })])
      ]);
    }));
    var body = rows.map(function (r) {
      var cls = 'cs-row th-row' + (r.champion ? ' is-champion' : '') + (r.current ? ' is-current' : '');
      return el('tr', { class: cls }, COLS.map(function (c, i) {
        if (i === 0) {
          return el('th', { scope: 'row', class: 'cs-sticky is-text th-season' }, [
            r.champion ? dom.icon('trophy', 'th-trophy') : null,
            el('span', { text: r.label + (r.playoffs ? '*' : '') }),
            r.current && r.inProgress ? el('span', { class: 'th-live', text: 'In progress' }) : null
          ]);
        }
        var title = c[0] === 'confRank' && r.confRank ? ordinal(r.confRank) + ' of ' + r.confSize + ' in the ' + r.confName
          : c[0] === 'divRank' && r.divRank ? ordinal(r.divRank) + ' of ' + r.divSize + ' in the ' + r.divName
          : c[0] === 'srs' && r.srs != null && r.srsProvisional ? 'Provisional: the regular season isn’t over' : null;
        return el('td', { class: (c[5] ? 'is-text' : '') + (c[0] === 'result' ? ' th-result is-' + r.result.key : ''), title: title, text: c[4](r) });
      }));
    });
    return el('section', { class: 'hd-panel th-seasons', 'aria-labelledby': 'th-seasons-h' }, [
      el('h2', { class: 'hd-eyebrow th-h', id: 'th-seasons-h', text: 'Season by season' }),
      rows.length ? el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'Season-by-season history (scrolls sideways)' }, [
        el('table', { class: 'cs-table th-table' }, [el('thead', null, [head]), el('tbody', null, body)])
      ]) : el('p', { class: 'th-empty', text: 'No seasons on record for this franchise yet.' }),
      el('p', { class: 'th-legend', text: '* Indicates a playoff appearance (the Play-In alone doesn’t count). Champions in gold. The current season updates as games are played; its SRS is provisional until the regular season ends. History starts with this league’s first season: nothing from before it is on record.' })
    ]);
  }

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = { saveId: save.id, teamId: save.userTeamId, sort: { key: 'seasonYear', dir: 'desc' } };
    if (!(save.teams || []).some(function (t) { return t.id === state.teamId; })) state.teamId = save.userTeamId;
    var root = el('div', { class: 'th-root' });
    container.appendChild(root);

    function draw() {
      root.textContent = '';
      var list = TH().franchises(save), ov = TH().overview(save, state.teamId);
      root.appendChild(el('div', { class: 'th-bar' }, [
        el('div', { class: 'hd-field th-field' }, [
          el('label', { class: 'hd-label', for: 'th-team', text: 'Franchise' }),
          el('div', { class: 'hd-select-wrap' }, [
            el('select', { class: 'hd-select', id: 'th-team', 'data-th-team': '' }, list.map(function (t) {
              return el('option', { value: t.id, text: t.fullName + (t.user ? ' (your team)' : ''), selected: t.id === state.teamId });
            }))
          ])
        ])
      ]));
      root.appendChild(header(ov));
      root.appendChild(champs(ov));
      root.appendChild(table(ov));
    }

    root.addEventListener('change', function (e) {
      var s = e.target.closest('[data-th-team]');
      if (!s) return;
      state.teamId = s.value; draw();
      var f = root.querySelector('#th-team'); if (f) f.focus();
    });
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-th-sort]');
      if (!b) return;
      var k = b.getAttribute('data-th-sort'), col = COLS.filter(function (c) { return c[0] === k; })[0];
      state.sort = state.sort.key === k ? { key: k, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: col && col[5] && k !== 'seasonYear' ? 'asc' : 'desc' };
      draw();
      var nb = root.querySelector('[data-th-sort="' + k + '"]'); if (nb) nb.focus();
    });
    draw();
  }

  window.HDTeamHistoryUI = { render: render };
})();
