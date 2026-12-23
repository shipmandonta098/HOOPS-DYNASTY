/* ==========================================================================
   HOOPS DYNASTY — Standings section
   Conference (default) and Division tables from HDStandings (the one
   ranking used for seeding too). Postseason cut lines follow the season's
   playoff format; clinch letters appear only when mathematically certain.
   Statistical columns sort (official rank is kept; cut lines hide while
   sorted). Past seasons are read-only, with their own conferences,
   divisions and identities.
   Styles: styles/standings.css

   HDStandingsUI.render(container, save, ctx)   ctx.openTeam(teamId) opens a team
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function wstar(kind, id, label, node) { var U = window.HDWatchListUI; return U ? U.withStar(kind, id, label, node) : node; }   // the Watch List star (watchlist-ui.js)
  function ST() { return window.HDStandings; }

  var COLS = [
    { key: 'rk', label: 'RK', title: 'Rank: official conference or division standing' },
    { key: 'team', label: 'TEAM', title: 'Team' },
    { key: 'rec', label: 'REC', title: 'Overall regular-season record (wins–losses)', sort: function (r) { return [r.pct == null ? -1 : r.pct, r.w]; } },
    { key: 'pct', label: 'WIN%', title: 'Winning percentage: wins ÷ games played', sort: function (r) { return [r.pct == null ? -1 : r.pct]; } },
    { key: 'l10', label: 'L10', title: 'Record in the last 10 games', sort: function (r) { return [frac(r.l10), r.l10.w]; } },
    { key: 'strk', label: 'STRK', title: 'Current winning (W) or losing (L) streak', sort: function (r) { return [r.streak.type === 'W' ? r.streak.count : r.streak.type === 'L' ? -r.streak.count : 0]; } },
    { key: 'pts', label: 'PTS', title: 'Points scored per game', sort: function (r) { return [r.ppg == null ? -1 : r.ppg]; } },
    { key: 'vs500', label: 'VS .500', title: 'Record against teams currently at .500 or better', sort: function (r) { return [frac(r.vs500), r.vs500.w]; } },
    { key: 'conf', label: 'CONF', title: 'Record against teams in the same conference', sort: function (r) { return [frac(r.conf), r.conf.w]; } },
    { key: 'home', label: 'HOME', title: 'Record in home games', sort: function (r) { return [frac(r.home), r.home.w]; } },
    { key: 'away', label: 'AWAY', title: 'Record in road games', sort: function (r) { return [frac(r.away), r.away.w]; } }
  ];
  // Secondary logo when the team has one (same rule as the Schedule: that
  // season's branding), primary otherwise
  function badge(save, Y, id, r) {
    var idn = window.HDSchedule && window.HDSchedule.identity ? window.HDSchedule.identity(save, Y, id) : null;
    return (idn && idn.secondaryLogo) || r.logo;
  }
  function frac(x) { return x.w + x.l ? x.w / (x.w + x.l) : -1; }
  function rec(x) { return x.w + '–' + x.l; }

  // View state survives navigation (reset per dynasty)
  var state = null;
  function fresh(save) { return { saveId: save.id, tab: null, season: save.calendar.seasonYear, sort: {} }; }
  // the table playoff places are drawn from: conference standings, or the league's when seeding is league-wide
  function poolKind(st) { return st.format.split === false ? 'league' : 'conference'; }

  function seasons(save) {
    var all = save.schedule && save.schedule.seasons ? Object.keys(save.schedule.seasons).map(Number) : [];
    return all.sort(function (a, b) { return b - a; });
  }

  function table(save, st, group, kind) {
    var rows = st.teams, fmt = st.format;
    var sortKey = state.sort[group.id];
    var official = !sortKey;
    var ids = group.order.slice();
    if (!official) {
      var col = COLS.filter(function (c) { return c.key === sortKey.key; })[0];
      ids.sort(function (a, b) {
        var x = col.sort(rows[a]), y = col.sort(rows[b]);
        for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return sortKey.dir === 'desc' ? y[i] - x[i] : x[i] - y[i];
        return group.order.indexOf(a) - group.order.indexOf(b);
      });
    }
    var showCuts = official && kind === poolKind(st) && !st.provisional;
    var head = el('tr', null, COLS.map(function (c) {
      var sorted = sortKey && sortKey.key === c.key;
      var th = el('th', { scope: 'col', class: 'sd-col-' + c.key + (c.sort ? ' is-sortable' : ''), 'aria-sort': sorted ? (sortKey.dir === 'desc' ? 'descending' : 'ascending') : (c.key === 'rk' && official ? 'ascending' : null) });
      if (c.sort) th.appendChild(el('button', { class: 'sd-sort', type: 'button', 'data-sd-sort': c.key, 'data-sd-group': group.id, title: c.title + ' — sort' }, [
        el('abbr', { title: c.title, text: c.label }), el('span', { class: 'sd-arrow', 'aria-hidden': 'true', text: sorted ? (sortKey.dir === 'desc' ? '▼' : '▲') : '' })]));
      else th.appendChild(el('abbr', { title: c.title, text: c.label }));
      return th;
    }));
    var body = el('tbody');
    ids.forEach(function (id, i) {
      var r = rows[id];
      var rank = kind === 'conference' ? r.confRank : kind === 'league' ? r.leagueRank : r.divRank;
      if (showCuts && fmt.byes && rank === fmt.byes + 1) body.appendChild(cutRow('sd-cut-bye', 'First round · seeds ' + (fmt.byes + 1) + '–' + fmt.auto));
      if (showCuts && fmt.playIn && rank === fmt.auto + 1) body.appendChild(cutRow('sd-cut-playin', 'Play-In Tournament · seeds ' + (fmt.auto + 1) + '–' + fmt.perConf));
      if (showCuts && rank === fmt.perConf + 1) body.appendChild(cutRow('sd-cut-out', 'Outside postseason'));
      var mine = id === save.userTeamId;
      var tr = el('tr', { class: (mine ? 'is-user ' : '') + (i % 2 ? 'is-alt' : ''), style: mine && r.colors ? { '--tc': dom.hex(r.colors.primary) } : null }, [
        el('td', { class: 'sd-col-rk' }, [rank == null ? '—' : String(rank)]),
        el('th', { scope: 'row', class: 'sd-col-team' }, [
          wstar('team', id, r.name, el('button', { class: 'sd-team', type: 'button', 'data-sd-team': id, title: 'Open the ' + r.name }, [
            el('img', { src: badge(save, st.seasonYear, id, r), alt: '', width: 24, height: 24, decoding: 'async' }),
            r.clinch && !st.provisional ? el('span', { class: 'sd-clinch sd-clinch-' + r.clinch, title: ST().LEGEND[r.clinch], text: r.clinch }) : null,
            el('span', { class: 'sd-name', text: r.name }),
            el('span', { class: 'sd-abbr', text: r.abbr }),
            showCuts && r.bye ? el('span', { class: 'sd-bye', title: 'In a first-round bye position', text: 'Bye' }) : null
          ]))
        ]),
        el('td', { text: rec(r) }),
        el('td', { text: ST().fmtPct(r.pct) }),
        el('td', { text: r.gp ? rec(r.l10) : '—' }),
        el('td', { class: r.streak.type === 'W' ? 'sd-win' : r.streak.type === 'L' ? 'sd-loss' : null, text: r.streak.type ? r.streak.type + r.streak.count : '—' }),
        el('td', { text: r.ppg == null ? '—' : r.ppg.toFixed(1) }),
        el('td', { text: r.gp ? rec(r.vs500) : '—' }),
        el('td', { text: r.gp ? rec(r.conf) : '—' }),
        el('td', { text: r.gp ? rec(r.home) : '—' }),
        el('td', { text: r.gp ? rec(r.away) : '—' })
      ]);
      if (showCuts && fmt.byes && rank === fmt.byes) tr.classList.add('sd-line-bye');
      if (showCuts && fmt.playIn && rank === fmt.auto) tr.classList.add('sd-line-auto');
      if (showCuts && rank === fmt.perConf) tr.classList.add(fmt.playIn ? 'sd-line-playin' : 'sd-line-playoff');
      body.appendChild(tr);
    });
    function cutRow(cls, text) { return el('tr', { class: 'sd-cut ' + cls }, [el('td', { colspan: String(COLS.length) }, [el('span', { text: text })])]); }
    return el('section', { class: 'sd-group', 'aria-label': group.name }, [
      el('div', { class: 'sd-group-head' }, [
        el('h2', { class: 'sd-group-title', text: group.name }),
        !official ? el('button', { class: 'hd-btn is-quiet sd-reset', type: 'button', 'data-sd-reset': group.id, text: 'Reset sort' }) : null
      ]),
      el('div', { class: 'sd-scroll', tabindex: '0', role: 'region', 'aria-label': group.name + ' table' }, [
        el('table', { class: 'sd-table' }, [el('thead', null, [head]), body])
      ])
    ]);
  }

  function legend(st, kind) {
    var fmt = st.format, items = [];
    if (kind === poolKind(st) && !st.provisional) {
      if (fmt.byes) items.push(el('li', null, [el('span', { class: 'sd-bye', text: 'Bye' }), 'Seeds 1–' + fmt.byes + (fmt.split === false ? '' : ' in each conference') + ': first-round bye positions']));
      if (fmt.playIn) {
        items.push(el('li', null, [el('span', { class: 'sd-key sd-key-auto' }), 'Seeds 1–' + fmt.auto + ': automatic playoff positions']));
        items.push(el('li', null, [el('span', { class: 'sd-key sd-key-playin' }), 'Seeds ' + (fmt.auto + 1) + '–' + fmt.perConf + ': play-in positions']));
      } else items.push(el('li', null, [el('span', { class: 'sd-key sd-key-playoff' }), 'Seeds 1–' + fmt.perConf + ': playoff positions']));
      items.push(el('li', null, [el('span', { class: 'sd-key sd-key-out' }), 'Below the line: outside postseason positions']));
    }
    var used = {};
    Object.keys(st.teams).forEach(function (id) { if (st.teams[id].clinch) used[st.teams[id].clinch] = true; });
    ['z', 'b', 'y', 'x', 'p', 'e'].forEach(function (k) {
      if (used[k] && (k !== 'p' || fmt.playIn)) items.push(el('li', null, [el('span', { class: 'sd-clinch sd-clinch-' + k, text: k }), ST().LEGEND[k]]));
    });
    if (!items.length) return null;
    return el('ul', { class: 'sd-legend', 'aria-label': 'Legend' }, items);
  }

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = fresh(save);
    var list = seasons(save);
    if (list.indexOf(state.season) === -1) state.season = save.calendar.seasonYear;
    var root = el('div', { class: 'sd-root' });
    container.appendChild(root);
    function draw() {
      root.textContent = '';
      var st = ST() && ST().compute(save, state.season);
      if (!st) { root.appendChild(el('p', { class: 'sc-empty', text: 'No standings exist for this season.' })); return; }
      var hasDiv = st.divisions.length > 0, hasConf = st.conferences.length > 1 || (st.conferences[0] && st.conferences[0].id);
      if (!state.tab || (state.tab === 'division' && !hasDiv)) state.tab = poolKind(st);
      root.appendChild(el('div', { class: 'sd-bar' }, [
        el('div', { class: 'sc-tabs sd-tabs', role: 'tablist', 'aria-label': 'Standings' }, (hasConf ? [['conference', 'Conference']] : []).concat(hasDiv ? [['division', 'Division']] : []).concat([['league', 'League']]).map(function (t) {
          return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === t[0]), 'data-sd-tab': t[0], text: t[1] });
        })),
        el('label', { class: 'sc-field sd-season' }, [el('span', { class: 'sc-field-label', text: 'Season' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select sc-select', 'data-sd-season': '' }, list.map(function (y) {
            return el('option', { value: String(y), text: window.HDSeason.label(y) + (y === save.calendar.seasonYear ? ' (Current)' : ''), selected: y === state.season });
          }))])])
      ]));
      var note = st.provisional ? 'No regular-season games have been played yet. Teams are listed alphabetically; ranks and postseason positions appear once games are played.'
        : state.season !== save.calendar.seasonYear ? (st.complete ? 'Final regular-season standings (read-only).' : 'Standings as the season was left (read-only).')
        : st.complete ? 'Final regular-season standings.' : null;
      var s = save.schedule.seasons[state.season];
      var champ = s && s.postseason && s.postseason.champion && s.teams[s.postseason.champion];
      if (note || champ) root.appendChild(el('p', { class: 'sc-note sd-note', text: [note, champ ? 'Champion: ' + champ.fullName + '.' : null].filter(Boolean).join(' ') }));
      var groups = state.tab === 'division' ? st.divisions : state.tab === 'league' ? [{ id: 'league', name: 'League Standings', order: st.league.order }] : st.conferences;
      root.appendChild(el('div', { class: 'sd-groups' + (state.tab === 'division' ? ' is-division' : '') }, groups.map(function (g) { return table(save, st, g, state.tab); })));
      var lg = legend(st, state.tab);
      if (lg) root.appendChild(lg);
      var poolText = poolKind(st) === 'league' ? 'the league standings (seeding is league-wide this season)' : 'the conference standings';
      if (state.tab === 'division') root.appendChild(el('p', { class: 'sc-note', text: 'Division rank doesn’t decide playoff places: seeds come from ' + poolText + '.' }));
      else if (state.tab !== poolKind(st) && !st.provisional) root.appendChild(el('p', { class: 'sc-note', text: 'Playoff places and lines are shown on the ' + (poolKind(st) === 'league' ? 'League' : 'Conference') + ' tab: seeds come from ' + poolText + '.' }));
      root.appendChild(el('details', { class: 'sd-rules' }, [el('summary', { text: 'How standings are ranked' }),
        el('p', { text: 'By winning percentage. Two tied teams: head-to-head, division leader, division record (same division), conference record, record vs. postseason teams in the conference, then the other conference, point differential. Three or more: division leader, combined head-to-head, division record (one division), conference record, record vs. postseason teams in the conference, point differential — a tie that splits starts over for the teams still level. Still tied: a fixed drawing of lots. The same ranking seeds the playoffs.' }),
        el('p', { text: 'Clinch letters appear only when mathematically certain: z first seed, b first-round bye (formats with byes), y division, x playoff berth, p at least the play-in (play-in formats), e eliminated.' })]));
    }
    root.addEventListener('click', function (e) {
      var t;
      if ((t = e.target.closest('[data-sd-tab]'))) { state.tab = t.getAttribute('data-sd-tab'); draw(); var f = root.querySelector('[data-sd-tab="' + state.tab + '"]'); if (f) f.focus(); return; }
      if ((t = e.target.closest('[data-sd-sort]'))) {
        var g = t.getAttribute('data-sd-group'), k = t.getAttribute('data-sd-sort'), cur = state.sort[g];
        state.sort[g] = !cur || cur.key !== k ? { key: k, dir: 'desc' } : cur.dir === 'desc' ? { key: k, dir: 'asc' } : null;
        if (!state.sort[g]) delete state.sort[g];
        draw(); var f2 = root.querySelector('[data-sd-sort="' + k + '"][data-sd-group="' + g + '"]'); if (f2) f2.focus(); return;
      }
      if ((t = e.target.closest('[data-sd-reset]'))) { delete state.sort[t.getAttribute('data-sd-reset')]; draw(); return; }
      if ((t = e.target.closest('[data-sd-team]'))) { if (ctx && ctx.openTeam) ctx.openTeam(t.getAttribute('data-sd-team'), state.season); }
    });
    root.addEventListener('change', function (e) {
      if (e.target.hasAttribute('data-sd-season')) { state.season = Number(e.target.value); state.sort = {}; draw(); root.querySelector('[data-sd-season]').focus(); }
    });
    draw();
  }

  /** Opens the Standings on season Y next time it renders (League History links). */
  function showSeason(save, Y) { state = fresh(save); state.season = Y; }

  window.HDStandingsUI = { render: render, showSeason: showSeason };
})();
