/* ==========================================================================
   HOOPS DYNASTY — pregame matchup panels for Team Comparisons (scripts/team-matchup-ui.js,
   HDTeamMatchupUI). Model: scripts/team-matchup.js (HDTeamMatchup). Styles: styles/team-compare.css.
   Used by scripts/team-compare-ui.js:
     pregame(save, g, ctx)                 the pregame header of a scheduled game (with the rivalry
                                           designation when the teams are rivals)
     matchupTab(save, a, b, g, names, f)   written analysis, availability, leaders (f.leader: the
                                           leader category, [data-tm-filter=leader])
     statsTab(save, a, b, filters, names)  stats comparison (filters, league ranks, edges) and
                                           ratings vs results
     historyTab(save, a, b, names)         the rivalry (scripts/rivalries-ui.js), recent form of both
                                           teams and the head-to-head (HDTeamMatchup.headToHead, which
                                           reads scripts/head-to-head.js): this season, all-time regular
                                           season, playoffs (games and series), play-in, streak, last
                                           meeting, this season's meetings, the last five and View full
                                           head-to-head history (League › Head-to-Head, both teams set)
     snapshot(save, gameId)                the pregame snapshot recorded at tip-off (scripts/matchup-
                                           snapshots.js), or a note that none exists; used by the
                                           game screen's Pregame tab (scripts/watch-live.js)
   Every number is the model's; anything missing shows "—". Nothing writes the save.
   Click hooks (delegated by the section): [data-tm-game] opens the game dialog,
   [data-tm-filter] / [data-tm-go] / [data-tm-sort] are handled by the section.
   Sortable tables: the stats tables (f.sort.traditional / f.sort.advanced) and the availability
   tables (f.sort['avail-a'] / f.sort['avail-b']); each header is a button with data-tm-sort =
   "table|key" and aria-sort, the order comes from HDTeamMatchup.sortStats / sortAvailability.
   Stat tooltips: every stat label is a button ([data-tc-tip]) whose title is the stat's definition
   (HDTeamMatchup.define) for hover, and a tap / click shows the definition under it (aria-expanded,
   hidden); one document-level listener handles them, so they also work in the game screen's
   Pregame tab.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function M() { return window.HDTeamMatchup; }
  function Sn() { return window.HDSeason; }

  function ordinal(n) { if (n == null) return '—'; var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function rec(r) { return r ? r.w + '–' + r.l : '—'; }
  function time12(t) { if (!t) return ''; var h = Number(t.slice(0, 2)), m = t.slice(3, 5); return ((h + 11) % 12 + 1) + ':' + m + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function fmt(v, f) {
    if (v == null || !isFinite(v)) return '—';
    if (f === 'pct') return (v * 100).toFixed(1) + '%';
    if (f === 'n3') return v.toFixed(3).replace(/^0\./, '.');
    if (f === 's1') return Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1);
    return v.toFixed(1);
  }
  function block(title, note, children, cls) {
    return el('section', { class: 'tc-block' + (cls ? ' ' + cls : '') }, [el('h2', { class: 'tc-block-title', text: title }), note ? el('p', { class: 'tc-note', text: note }) : null].concat(children));
  }
  function sideOf(id, a) { return id === a ? 'a' : 'b'; }
  function dot(side) { return el('span', { class: 'tc-adv-dot is-' + side, 'aria-hidden': 'true' }); }
  function edgeTag(side, names) { return el('span', { class: 'tc-adv is-' + side }, [dot(side), names[side + 'Short']]); }
  function player(id, name) { return el('button', { class: 'st-player pp-trigger tm-player', type: 'button', 'data-player-id': id, 'aria-haspopup': 'dialog', text: name }); }
  // a stat label with its definition: hover (title) or tap to show it under the label
  function tip(id, label, suffix) {
    var def = M().define(id);
    if (!def) return el('span', { text: label + (suffix || '') });
    var defEl = el('span', { class: 'tc-tip-def', hidden: true, text: def });
    return el('span', { class: 'tc-tipwrap' }, [
      el('button', { class: 'tc-tip', type: 'button', 'data-tc-tip': '', 'aria-expanded': 'false', title: def, text: label }),
      suffix ? el('span', { text: suffix }) : null, defEl
    ]);
  }
  if (typeof document !== 'undefined' && !window.__hdTcTips) {
    window.__hdTcTips = true;
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-tc-tip]');
      if (!b) return;
      var d = b.parentNode.querySelector('.tc-tip-def'), open = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', String(open));
      if (d) d.hidden = !open;
    });
  }
  // a sortable column header: data-tm-sort "table|key"; sort = { key, dir } of that table
  function sortTh(table, key, label, sort, cls, title) {
    var on = sort && sort.key === key, dir = on && sort.dir === -1 ? -1 : 1;
    return el('th', { scope: 'col', class: cls || null, 'aria-sort': on ? (dir === 1 ? 'ascending' : 'descending') : null }, [
      el('button', { class: 'st-sort tm-sort', type: 'button', 'data-tm-sort': table + '|' + key, title: (title ? title + ' — ' : '') + 'Sort by ' + label }, [
        el('span', { text: label }), el('span', { class: 'st-arrow', 'aria-hidden': 'true', text: on ? (dir === 1 ? '▲' : '▼') : '' })])
    ]);
  }
  function streakText(s) { return s && s.count ? s.type + s.count : '—'; }

  /* --- pregame header -------------------------------------------------------------------------------- */

  function pregame(save, g) {
    var h = M().header(save, g);
    if (!h) return null;
    function team(t, where) {
      var place = t.confRank ? ordinal(t.confRank) + ' in the ' + (t.conference || 'conference') + (t.gamesBack ? ' · ' + (t.gamesBack % 1 ? t.gamesBack.toFixed(1) : t.gamesBack) + ' GB' : t.gamesBack === 0 ? ' · leads' : '') : 'Standings not set yet';
      var split = where === 'away' ? 'Road ' + rec(t.away) : 'Home ' + rec(t.home);
      var rest = t.rest ? (t.rest.days == null ? 'First game' : t.rest.days + (t.rest.days === 1 ? ' day' : ' days') + ' rest') + (t.rest.backToBack === 'second' ? ' · 2nd of a back-to-back' : t.rest.backToBack === 'first' ? ' · 1st of a back-to-back' : '') : null;
      return el('div', { class: 'tm-pg-team is-' + where }, [
        el('img', { class: 'tm-pg-logo', src: t.logo, alt: '', width: '48', height: '48' }),
        el('div', { class: 'tm-pg-id' }, [
          el('button', { class: 'tc-team-name', type: 'button', 'data-open-team': t.id, text: t.fullName }),
          el('span', { class: 'tm-pg-rec', text: rec(t.record) + ' · ' + split + ' · L10 ' + rec(t.last10) + ' · ' + streakText(t.streak) }),
          el('span', { class: 'tc-team-sub', text: place + (t.divRank ? ' · ' + ordinal(t.divRank) + ' in the ' + (t.division || 'division') : '') }),
          rest ? el('span', { class: 'tc-team-sub', text: rest }) : null
        ])
      ]);
    }
    var when = Sn().formatDate(h.date, 'long') + (h.time ? ' · ' + time12(h.time) + (h.tz ? ' ' + h.tz : '') : '');
    var facts = [
      ['Competition', h.competition + (h.gameNumber ? ' · Game ' + h.gameNumber : '')],
      h.series ? ['Series', h.series] : null,
      ['Arena', h.neutral ? 'Neutral site' + (h.arena ? ' · ' + h.arena.name : '') : h.arena ? h.arena.name + ' · ' + h.arena.capacity.toLocaleString('en-US') + ' seats' : '—'],
      [h.spread.locked ? 'Spread (locked)' : 'Projected spread', h.spread.text + (h.spread.homeCourt != null && !h.neutral ? ' · home court +' + h.spread.homeCourt : '')]
    ].filter(Boolean);
    return el('section', { class: 'tm-pregame', 'aria-label': 'Pregame' }, [
      el('div', { class: 'tm-pg-top' }, [el('span', { class: 'tc-side', text: 'Pregame · ' + (g.status === 'in-progress' ? 'in progress' : 'scheduled') }), el('span', { class: 'tm-pg-when', text: when })]),
      el('div', { class: 'tm-pg-teams' }, [team(h.away, 'away'), el('span', { class: 'tm-pg-at', 'aria-hidden': 'true', text: '@' }), team(h.home, 'home')]),
      el('dl', { class: 'tm-pg-facts' }, facts.map(function (f) { return el('div', null, [el('dt', { text: f[0] }), el('dd', { text: f[1] })]); })),
      window.HDRivalriesUI && save.rivalries ? window.HDRivalriesUI.pregame(save, g, { link: true }) : null,
      el('button', { class: 'hd-btn is-quiet tm-pg-open', type: 'button', 'data-tm-game': g.id, text: 'Game details' })
    ]);
  }

  /* --- Matchup tab ----------------------------------------------------------------------------------- */

  var STATUS = { available: 'Available', 'day-to-day': 'Day-to-day', out: 'Out' };
  function availabilityCard(save, teamId, g, side, names, sort) {
    var av = M().availability(save, teamId, g), table = 'avail-' + side;
    var rest = av.rest ? (av.rest.days == null ? 'First game of the season' : av.rest.days + (av.rest.days === 1 ? ' day' : ' days') + ' of rest') +
      (av.rest.backToBack === 'second' ? ' · second night of a back-to-back' : av.rest.backToBack === 'first' ? ' · first night of a back-to-back' : '') +
      (av.rest.road > 1 ? ' · game ' + av.rest.road + ' of a road trip' : '') : 'No game set';
    var rows = M().sortAvailability(av.rows, sort).map(function (r) {
      var status = r.leave ? STATUS[r.status] + ': ' + r.leave.label.toLowerCase() + ' (back ' + Sn().formatDate(r.leave.returnDate, 'medium') + ')'
        : r.injury ? STATUS[r.status] + ': ' + r.injury.text.replace(/^(a|an) /, '') + ' (' + r.injury.label + (r.injury.seasonEnding ? '' : ', back ' + Sn().formatDate(r.injury.returnDate, 'medium')) + ')' : STATUS[r.status];
      return el('tr', { class: r.status !== 'available' ? 'is-out' : '' }, [
        el('th', { scope: 'row' }, [player(r.id, r.name), el('span', { class: 'tm-pos', text: ' ' + r.position })]),
        el('td', { class: 'tm-status is-' + r.status, text: status }),
        el('td', { text: r.energy + '% · ' + r.tier }),
        el('td', { class: 'tm-num', text: r.minutes ? String(r.minutes) : '—' }),
        el('td', { text: r.starter || '' })
      ]);
    });
    return el('div', { class: 'tm-avail is-' + side }, [
      el('h3', { class: 'tc-sw-title', text: names[side] }),
      el('p', { class: 'tc-note', text: rest + ' · ' + av.out.length + ' unavailable · rotation energy ' + (av.energy == null ? '—' : av.energy + '%') }),
      el('div', { class: 'st-scroll tc-scroll' }, [el('table', { class: 'tc-table tm-table' }, [
        el('thead', null, [el('tr', null, [
          sortTh(table, 'name', 'Player', sort), sortTh(table, 'status', 'Status', sort),
          sortTh(table, 'energy', 'Energy today', sort, null, M().define('energy')),
          sortTh(table, 'minutes', 'Proj. min', sort, 'tm-num', M().define('minutes')),
          sortTh(table, 'starter', 'Starts', sort, null, M().define('starter'))])]),
        el('tbody', null, rows)
      ])])
    ]);
  }

  var STATUS_TAG = { out: 'Out', 'day-to-day': 'Day-to-day' };
  function leadersCard(save, teamId, side, names, stat, g) {
    var L = M().leaders(save, teamId, { date: g ? g.date : null }), row = L.rows.filter(function (r) { return r.stat === stat; })[0];
    return el('div', { class: 'tm-leaders is-' + side }, [
      el('h3', { class: 'tc-sw-title', text: names[side] }),
      row && row.top.length ? el('ol', { class: 'tm-leader-top' }, row.top.map(function (x) {
        var p = (save.players || []).filter(function (q) { return q.id === x.id; })[0];
        return el('li', null, [
          p && p.portrait && dom.portrait ? dom.portrait(p.portrait, { className: 'tm-portrait' }) : null,
          el('span', { class: 'tm-leader-id' }, [player(x.id, x.name), el('span', { class: 'tc-team-sub', text: x.position + ' · ' + x.g + ' GP' })]),
          x.status !== 'available' ? el('span', { class: 'tm-status is-' + x.status, title: x.injury || '', text: STATUS_TAG[x.status] }) : null,
          el('strong', { class: 'tm-num tm-leader-val', text: fmt(x.value, row.fmt) })
        ]);
      })) : el('p', { class: 'tc-empty', text: L.rows.length ? 'No qualifying players yet.' : 'No games played with this roster yet.' }),
      L.rows.length ? el('p', { class: 'tc-note', text: (L.type === 'playoffs' ? 'Postseason' : 'Regular season') + ' with this team, at least ' + L.minGames + ' games. Out / day-to-day: injury status on game day.' }) : null
    ]);
  }
  function leaderPicker(stat) {
    return el('div', { class: 'tc-field tm-leader-pick' }, [el('label', { class: 'tc-label', for: 'tm-leader', text: 'Category' }),
      el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'tm-leader', 'data-tm-filter': 'leader' }, M().LEADER_STATS.map(function (s) {
        return el('option', { value: s.id, text: s.label, selected: s.id === stat });
      }))])]);
  }

  function sortOf(f, table) { return f && f.sort && f.sort[table] || null; }
  function matchupTab(save, a, b, g, names, f) {
    var stat = f && f.leader && M().LEADER_STATS.some(function (s) { return s.id === f.leader; }) ? f.leader : 'pts';
    var notes = M().analysis(save, a, b, g);
    var list = notes.length ? el('ul', { class: 'tm-analysis' }, notes.map(function (n) {
      var side = n.teamId ? sideOf(n.teamId, a) : null;
      return el('li', { class: side ? 'is-' + side : 'is-neutral' }, [side ? dot(side) : el('span', { class: 'tm-neutral-dot', 'aria-hidden': 'true' }), el('span', { text: n.text })]);
    })) : el('p', { class: 'tc-empty', text: 'Nothing stands out yet: the notes appear once there are games and ratings to compare.' });
    return [
      block('Matchup analysis', 'Written from the numbers on this page: completed games, player ratings, form, rest, injuries and the schedule’s spread. The dot marks the team a note favours (an open dot: neither). These describe the matchup; they aren’t predictions.', [list]),
      block('Availability', g ? 'Injury status on game day; energy as of today (players recover overnight before the game). Projected minutes come from the game-ready rotation.' : 'Injury status and energy today. Projected minutes come from the game-ready rotation.', [
        el('div', { class: 'tm-pair' }, [availabilityCard(save, a, g, 'a', names, sortOf(f, 'avail-a')), availabilityCard(save, b, g, 'b', names, sortOf(f, 'avail-b'))])
      ]),
      block('Team leaders', M().define(stat), [leaderPicker(stat), el('div', { class: 'tm-pair' }, [leadersCard(save, a, 'a', names, stat, g), leadersCard(save, b, 'b', names, stat, g)])])
    ];
  }

  /* --- Statistics tab -------------------------------------------------------------------------------- */

  function filterBar(save, f) {
    var seasons = M().seasons(save);
    if (seasons.indexOf(f.season) === -1) seasons.unshift(f.season);
    return el('div', { class: 'tm-filters' }, [
      el('div', { class: 'tc-field' }, [el('span', { class: 'tc-label', text: 'Games' }),
        el('div', { class: 'hd-segmented tc-seg tm-seg', role: 'radiogroup', 'aria-label': 'Games counted' }, M().WINDOWS.map(function (w) {
          return el('label', null, [el('input', { type: 'radio', name: 'tm-window', value: w.id, checked: f.window === w.id, 'data-tm-filter': 'window' }), el('span', { text: w.label })]);
        }))]),
      el('div', { class: 'tc-field' }, [el('label', { class: 'tc-label', for: 'tm-comp', text: 'Competition' }),
        el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'tm-comp', 'data-tm-filter': 'competition' }, M().COMPETITIONS.map(function (c) { return el('option', { value: c.id, text: c.label, selected: c.id === f.competition }); }))])]),
      el('div', { class: 'tc-field' }, [el('label', { class: 'tc-label', for: 'tm-season', text: 'Season' }),
        el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'tm-season', 'data-tm-filter': 'season' }, seasons.map(function (y) { return el('option', { value: String(y), text: y + '–' + String(y + 1).slice(2), selected: y === f.season }); }))])])
    ]);
  }

  function statsTable(res, group, names, sort) {
    var rows = M().sortStats(res.rows.filter(function (r) { return r.group === group; }), sort).map(function (r) {
      var edge = !r.better ? el('span', { class: 'tm-style', title: 'A style stat: higher isn’t better or worse', text: 'style' })
        : r.edge ? edgeTag(r.edge, names) : el('span', { class: 'tc-adv is-even', text: r.a == null || r.b == null ? '—' : 'Even' });
      return el('tr', null, [
        el('th', { scope: 'row' }, [tip(r.id, r.label, r.better === -1 ? ' ↓' : '')]),
        el('td', { class: 'is-a tm-num' }, [el('strong', { text: fmt(r.a, r.fmt) }), el('span', { class: 'tc-rank', text: ordinal(r.rankA) })]),
        el('td', { class: 'is-b tm-num' }, [el('strong', { text: fmt(r.b, r.fmt) }), el('span', { class: 'tc-rank', text: ordinal(r.rankB) })]),
        el('td', { class: 'tm-num tm-lg', text: fmt(r.league, r.fmt) }),
        el('td', null, [edge])
      ]);
    });
    return el('div', { class: 'st-scroll tc-scroll' }, [el('table', { class: 'tc-table tm-table tm-stats' }, [
      el('caption', { class: 'tc-caption', text: group === 'advanced' ? 'Advanced' : group === 'defense' ? 'Shot defense (per game)' : group === 'tracking' ? 'Defensive tracking (per game)' : 'Traditional (per game)' }),
      el('thead', null, [el('tr', null, [sortTh(group, 'label', 'Stat', sort),
        sortTh(group, 'rankA', names.aShort, sort, 'is-a tm-num', names.a + '’s league rank'),
        sortTh(group, 'rankB', names.bShort, sort, 'is-b tm-num', names.b + '’s league rank'),
        el('th', { scope: 'col', class: 'tm-num', text: 'League' }), sortTh(group, 'edge', 'Edge', sort)])]),
      el('tbody', null, rows)
    ])]);
  }

  var VERDICT = { over: 'Results ahead of the ratings', under: 'Results behind the ratings', expected: 'In line' };
  function ratingsVsResults(save, a, b, f, names) {
    function card(id, side) {
      var r = M().ratingsVsResults(save, id, f);
      if (!r) return null;
      return el('div', { class: 'tm-rvr is-' + side }, [
        el('h3', { class: 'tc-sw-title', text: names[side] }),
        r.early ? el('p', { class: 'tc-empty', text: 'Too early: ' + r.games + ' of ' + M().CONFIG.minGames + ' games played in this view.' })
          : el('div', { class: 'st-scroll tc-scroll' }, [el('table', { class: 'tc-table tm-table' }, [
            el('thead', null, [el('tr', null, ['Rating (rank)', 'Result (rank)', ''].map(function (x) { return el('th', { scope: 'col', text: x }); }))]),
            el('tbody', null, r.rows.map(function (x) {
              return el('tr', null, [el('th', { scope: 'row', text: x.rating + ' · ' + ordinal(x.ratingRank) }),
                el('td', null, [tip(x.statId, x.stat, ' · ' + ordinal(x.statRank))]),
                el('td', { class: 'tm-verdict is-' + (x.verdict || 'none'), text: x.verdict ? VERDICT[x.verdict] : '—' })]);
            }))
          ])])
      ]);
    }
    return block('Ratings vs results', 'Each team-rating rank (players’ attributes, active rotation) next to the result it should drive, ranked in the same view. A gap of a third of the league or more is called out.', [
      el('div', { class: 'tm-pair' }, [card(a, 'a'), card(b, 'b')])
    ]);
  }

  // shot defense coverage: games with contest levels (engine version 23+) out of the view's games
  function sqNote(s) {
    var full = s.a.sqGames === s.a.g && s.b.sqGames === s.b.g;
    return el('p', { class: 'tc-note', text: 'Shot defense counts how open the opponent’s field-goal attempts were (the engine’s contest level for every shot; heaves and shots missed while fouled aren’t field-goal attempts). ' +
      (full ? '' : 'It covers the games played since contest levels were added: ' + s.a.sqGames + ' of ' + s.a.g + ' and ' + s.b.sqGames + ' of ' + s.b.g + ' games here. ') +
      'Opponent FG% by level is a style stat: how open a shot is depends on the defense, whether it falls on the shooter.' });
  }

  // defensive tracking coverage: games with the defensive actions (engine version 24+) out of the view's games
  function dtNote(s) {
    var full = s.a.dtGames === s.a.g && s.b.dtGames === s.b.g;
    return el('p', { class: 'tc-note', text: 'Defensive tracking counts what the defenders did on every possession. ' +
      (full ? '' : 'It covers the games played since the defensive actions were added: ' + s.a.dtGames + ' of ' + s.a.g + ' and ' + s.b.dtGames + ' of ' + s.b.g + ' games here. ') +
      'Help rotations and closeouts are style stats: they follow the scheme as much as the defense.' });
  }

  function statsTab(save, a, b, f, names) {
    var res = M().stats(save, a, b, f), sorts = f && f.sort || {};
    if (!res) return [el('p', { class: 'tc-empty', text: 'No statistics available.' })];
    f = res.filters;
    var s = res.sample;
    function sample(x, side) { return names[side + 'Short'] + ' ' + x.g + (x.g === 1 ? ' game' : ' games') + (x.g ? ' (' + x.w + '–' + x.l + ')' : '') + (x.missing ? ', ' + x.missing + ' without a box score' : ''); }
    var small = s.a.g < 5 || s.b.g < 5;
    var body = !s.a.g && !s.b.g ? [el('p', { class: 'tc-empty', text: 'No completed games in this view yet.' })]
      : [statsTable(res, 'traditional', names, sorts.traditional), statsTable(res, 'advanced', names, sorts.advanced),
        statsTable(res, 'defense', names, sorts.defense), sqNote(s), statsTable(res, 'tracking', names, sorts.tracking), dtNote(s)];
    return [
      block('Statistical comparison', 'From completed games only. Rank is among all ' + res.teams + ' teams in the same view (1st = best; ↓ = lower is better). Style stats such as pace and 3PA rate are ranked high to low and never called better or worse. An edge needs a gap of at least ' + M().CONFIG.edgeSD + ' league standard deviations.', [
        filterBar(save, f),
        el('p', { class: 'tc-note tm-sample' + (small ? ' is-small' : ''), text: 'Sample: ' + sample(s.a, 'a') + ' · ' + sample(s.b, 'b') + (small ? ' · small sample, read with care' : '') })
      ].concat(body)),
      ratingsVsResults(save, a, b, f, names)
    ];
  }

  /* --- Form & History tab ---------------------------------------------------------------------------- */

  function abbr(save, id) { var t = (save.teams || []).filter(function (x) { return x.id === id; })[0]; return t ? t.abbreviation : '—'; }
  function resultItem(save, r) {
    return el('li', null, [el('button', { class: 'tm-game ' + (r.win ? 'is-win' : 'is-loss'), type: 'button', 'data-tm-game': r.gameId }, [
      el('span', { class: 'tm-wl', text: r.win ? 'W' : 'L' }),
      el('span', { text: (r.home ? 'vs ' : '@ ') + abbr(save, r.opponentId) + ' ' + r.us + '–' + r.them + (r.ot ? ' (' + (r.ot > 1 ? r.ot : '') + 'OT)' : '') }),
      el('span', { class: 'tm-date', text: Sn().formatDate(r.date, 'medium') })
    ])]);
  }
  function formCard(save, id, side, names) {
    var f = M().form(save, id);
    return el('div', { class: 'tm-form is-' + side }, [
      el('h3', { class: 'tc-sw-title', text: names[side] }),
      !f.games ? el('p', { class: 'tc-empty', text: 'No games played this season yet.' }) : el('dl', { class: 'tm-form-facts' }, [
        ['Last 5', rec(f.last5)], ['Last 10', rec(f.last10)], ['Streak', streakText(f.streak)],
        ['Points, last ' + f.last10.g, fmt(f.pts10, 'n1')], ['Allowed, last ' + f.last10.g, fmt(f.opp10, 'n1')], ['Avg margin, last ' + f.last10.g, fmt(f.margin10, 's1')],
        ['Net rating, last ' + f.last10.g, fmt(f.net10, 's1')], ['Net rating, season', fmt(f.netSeason, 's1')]
      ].map(function (x) { return el('div', null, [el('dt', { text: x[0] }), el('dd', { text: x[1] })]); })),
      f.games ? el('ol', { class: 'tm-results', 'aria-label': 'Last 10 results, newest first' }, f.results.map(function (r) { return resultItem(save, r); })) : null
    ]);
  }

  function historyTab(save, a, b, names) {
    var h = M().headToHead(save, a, b), sr = h.season.record;
    var meetings = h.season.meetings.length ? el('ul', { class: 'tm-results' }, h.season.meetings.map(function (m) {
      if (m.upcoming) return el('li', null, [el('button', { class: 'tm-game is-upcoming', type: 'button', 'data-tm-game': m.gameId }, [
        el('span', { class: 'tm-wl', text: '·' }), el('span', { text: (m.home ? names.aShort + ' vs ' + names.bShort : names.aShort + ' @ ' + names.bShort) + (m.status === 'if-necessary' ? ' (if necessary)' : '') }),
        el('span', { class: 'tm-date', text: Sn().formatDate(m.date, 'medium') })])]);
      return resultItem(save, m);
    })) : el('p', { class: 'tc-empty', text: 'These teams don’t meet this season.' });
    var notMet = !sr.g ? el('p', { class: 'tc-empty', text: 'These teams have not met this season.' }) : null;
    function pastList(list) {
      return el('ul', { class: 'tm-results' }, list.map(function (m) {
        return el('li', null, [el('button', { class: 'tm-game ' + (m.win ? 'is-win' : 'is-loss'), type: 'button', 'data-tm-game': m.gameId }, [
          el('span', { class: 'tm-wl', text: m.win ? 'W' : 'L' }),
          el('span', { text: names.aShort + (m.home ? ' vs ' : ' @ ') + names.bShort + ' ' + m.us + '–' + m.them + (m.ot ? ' (' + (m.ot > 1 ? m.ot : '') + 'OT)' : '') }),
          el('span', { class: 'tm-date', text: Sn().formatDate(m.date, 'medium') })])]);
      }));
    }
    var last5 = h.last5.length ? pastList(h.last5) : null;
    var since = h.allTime.since ? 'since ' + Sn().label(h.allTime.since) : '';
    function tally(t) { return t.g ? names.aShort + ' ' + t.w + '–' + t.l + ' (avg margin ' + fmt(t.margin, 's1') + ')' : 'No meetings'; }
    var at = h.allTime, ser = at.series;
    var rivalry = window.HDRivalriesUI && save.rivalries ? window.HDRivalriesUI.matchupHistory(save, a, b) : null;
    return [
      rivalry ? block('Rivalry', 'From the rivalry record: intensity, records from ' + names.a + '’s side and the latest events.', [rivalry]) : null,
      block('Recent form', 'This season, regular season and postseason, newest first. Open a game for its box score.', [
        el('div', { class: 'tm-pair' }, [formCard(save, a, 'a', names), formCard(save, b, 'b', names)])
      ]),
      block('Head-to-head', 'From the head-to-head records: every completed game' + (since ? ' ' + since : '') + '. Playoff records count games; the play-in is kept apart. Records are from ' + names.a + '’s side.', [
        el('dl', { class: 'tm-form-facts tm-h2h-facts' }, [
          ['This season', sr.g ? names.aShort + ' ' + sr.w + '–' + sr.l : 'Not played yet'],
          ['All-time regular season', tally(at.regular)],
          ['All-time playoffs', at.postseason.g ? tally(at.postseason) + ' · series ' + (ser.played ? names.aShort + ' ' + ser.won + '–' + ser.lost : 'none completed') + (ser.ongoing ? ' (one in progress)' : '') : 'Never met in the playoffs'],
          at.playin.g ? ['Play-in', tally(at.playin)] : null,
          ['Head-to-head streak', at.streak ? (at.streak.type === 'W' ? names.aShort : names.bShort) + ' ' + at.streak.n + ' straight' : '—'],
          ['Last meeting', h.last ? (h.last.win ? names.aShort : names.bShort) + ' won ' + Math.max(h.last.us, h.last.them) + '–' + Math.min(h.last.us, h.last.them) + ' · ' + Sn().formatDate(h.last.date, 'medium') : '—']
        ].filter(Boolean).map(function (x) { return el('div', null, [el('dt', { text: x[0] }), el('dd', { text: x[1] })]); })),
        el('h3', { class: 'tc-sw-sub', text: 'This season’s meetings' }), notMet, h.season.meetings.length ? meetings : null,
        last5 ? el('h3', { class: 'tc-sw-sub', text: 'Last ' + h.last5.length + ' meetings' }) : null, last5,
        window.HDHeadToHeadUI ? window.HDHeadToHeadUI.fullButton(a, b) : null,
        h.top.length ? el('h3', { class: 'tc-sw-sub', text: 'Best performances in this season’s meetings' }) : null,
        h.top.length ? el('ol', { class: 'tm-top' }, h.top.map(function (t) {
          var side = sideOf(t.teamId, a);
          return el('li', null, [dot(side), player(t.playerId, t.name), el('span', { class: 'tm-line', text: ' ' + t.pts + ' pts, ' + t.reb + ' reb, ' + t.ast + ' ast · ' + Sn().formatDate(t.date, 'medium') })]);
        })) : null
      ])
    ];
  }

  /* --- pregame snapshot of a completed (or tipped-off) game ----------------------------------------------- */

  var SNAP_ROWS = [['pts', 'Points', 'n1'], ['oppPts', 'Points allowed', 'n1'], ['ortg', 'Offensive rating', 'n1'], ['drtg', 'Defensive rating ↓', 'n1'],
    ['net', 'Net rating', 's1'], ['pace', 'Pace', 'n1'], ['efg', 'Effective FG%', 'pct'], ['tpPct', '3P%', 'pct'], ['tovPct', 'Turnover % ↓', 'pct'], ['drbPct', 'Defensive rebound %', 'pct']];
  function snapshot(save, gameId, opts) {
    opts = opts || {};
    var SN = window.HDMatchupSnapshots, s = SN ? SN.view(save, gameId) : null;
    if (!s) return el('section', { class: 'tc-block tm-snap' }, [
      el('h3', { class: 'tc-block-title', text: 'Pregame matchup' }),
      el('p', { class: 'tc-empty', text: 'Unavailable: no pregame snapshot was recorded for this game, so how the matchup stood at tip-off isn’t known. Snapshots are kept for games played from this version on: other league games for ' + SN.CONFIG.leagueDays + ' days, your games and the postseason for ' + SN.CONFIG.keepSeasons + ' seasons.' })
    ]);
    var A = s.teams[0], H = s.teams[1];
    function rest(t) { return !t.rest ? '—' : (t.rest.days == null ? 'First game' : t.rest.days + (t.rest.days === 1 ? ' day' : ' days')) + (t.rest.b2b === 'second' ? ' · 2nd of a back-to-back' : t.rest.b2b === 'first' ? ' · 1st of a back-to-back' : ''); }
    function line(id, label, a, h) {
      var down = / ↓$/.test(label);
      return el('tr', null, [el('th', { scope: 'row' }, [tip(id, label.replace(/ ↓$/, ''), down ? ' ↓' : '')]), el('td', { class: 'tm-num', text: a }), el('td', { class: 'tm-num', text: h })]);
    }
    var rows = [
      line(null, 'Record', rec({ w: A.rec[0], l: A.rec[1] }), rec({ w: H.rec[0], l: H.rec[1] })),
      line(null, 'Last 10', A.l10 ? A.l10.join('–') : '—', H.l10 ? H.l10.join('–') : '—'),
      line(null, 'Streak', A.streak || '—', H.streak || '—'),
      line(null, 'Rest', rest(A), rest(H)),
      line(null, 'Rotation energy', A.energy == null ? '—' : String(A.energy), H.energy == null ? '—' : String(H.energy))
    ];
    [['stats', 'Regular season to date'], ['post', 'Postseason to date']].forEach(function (k) {
      if (!A[k[0]] && !H[k[0]]) return;
      var ga = A[k[0]] ? A[k[0]].g : 0, gh = H[k[0]] ? H[k[0]].g : 0;
      rows.push(el('tr', { class: 'tm-snap-sub' }, [el('th', { scope: 'rowgroup', colspan: '3', text: k[1] + ' (' + ga + ' / ' + gh + ' games)' })]));
      if (!ga && !gh) return;
      SNAP_ROWS.forEach(function (r) { rows.push(line(r[0], r[1], fmt(A[k[0]] && A[k[0]][r[0]], r[2]), fmt(H[k[0]] && H[k[0]][r[0]], r[2]))); });
    });
    function team(t) {
      return el('div', { class: 'tm-snap-team' }, [
        el('h4', { class: 'tc-sw-title', text: t.abbr }),
        opts.starters !== false && t.starters.length ? el('ol', { class: 'tm-snap-starters', 'aria-label': t.abbr + ' starters' }, t.starters.map(function (p) {
          return el('li', null, [el('span', { class: 'tm-snap-pos', text: p[2] }), player(p[0], p[1]), el('span', { class: 'tm-num', text: ' ' + p[3] })]);
        })) : null,
        t.out.length ? el('ul', { class: 'tm-snap-out', 'aria-label': t.abbr + ' unavailable' }, t.out.map(function (p) {
          return el('li', null, [el('span', { class: 'tm-status is-' + (p[7] ? 'day-to-day' : 'out'), text: p[7] ? 'Day-to-day' : 'Out' }), player(p[0], p[1]),
            el('span', { class: 'tc-team-sub', text: ' ' + p[2] + ' · ' + p[3] + ' · ' + p[4] + ', ' + p[5] + ' (back ' + Sn().formatDate(p[6], 'medium') + ')' })]);
        })) : el('p', { class: 'tc-note', text: 'No injuries at tip-off.' })
      ]);
    }
    return el('section', { class: 'tc-block tm-snap' }, [
      el('h3', { class: 'tc-block-title', text: 'Pregame matchup' }),
      el('p', { class: 'tc-note', text: 'As it stood at tip-off on ' + Sn().formatDate(s.date, 'long') + ' (recorded then; today’s rosters and stats don’t change it). Pregame line ' + s.spread.text + (s.series ? ' · ' + s.series : '') + '.' }),
      el('div', { class: 'st-scroll tc-scroll' }, [el('table', { class: 'tc-table tm-table tm-snap-table' }, [
        el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: '' }), el('th', { scope: 'col', class: 'tm-num', text: A.abbr }), el('th', { scope: 'col', class: 'tm-num', text: H.abbr })])]),
        el('tbody', null, rows)
      ])]),
      el('div', { class: 'tm-pair' }, [team(A), team(H)])
    ]);
  }

  window.HDTeamMatchupUI = { pregame: pregame, matchupTab: matchupTab, statsTab: statsTab, historyTab: historyTab, snapshot: snapshot };
})();
