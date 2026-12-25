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
     the current season marked in progress. Season labels and championship
     chips open that season's overview.
   - Collapsible sections (model: scripts/franchise-history.js):
     All-Time Leaders (regular season / playoffs, 13 categories, top 10, only
     production with this franchise), Franchise Records (single game, single
     season, team; game records open the box score), Awards (official
     winners recorded with this franchise), Head Coaches and General Managers
     (tenure, record for the games they were in charge, playoffs, titles,
     Coach / Executive of the Year), Retired Numbers (scripts/jerseys.js retiredFor: number,
     player, date, seasons there and why, oldest first), Rivalries (scripts/rivalries-ui.js teamSection: every
     rivalry on record with intensity, class, peak, all-time and series records from this
     franchise's side; History opens it in League › Rivalries), Head-to-Head (scripts/
     head-to-head-ui.js teamSection: overview, a sortable table of every opponent faced with the
     League matrix's season and competition filters, all-time regular season by default; an
     opponent opens the full matchup history in place).

   Season Overview (model: scripts/team-season.js), with Back and previous /
   next season:
   - Season info: record and finishes, coaches with their records, GM, owner,
     team ratings with league ranks, expected W–L, preseason projection,
     arena, attendance, result; for the current season the last and next game.
   - Roster: everyone rostered or appearing (traded, waived and retired
     players too), tagged joined / left / did not play; ratings from the
     season's snapshot.
   - Player statistics with this franchise: Per Game, Totals, Per 36,
     Advanced, Game Highs; competition picker; league leaders marked.
   - Team statistics: traditional, advanced, opponent; ranks and league average.
   - Schedule (games open the read-only game detail), postseason (play-in
     apart, link to the bracket), transactions and finances.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function TH() { return window.HDTeamHistory; }
  function TS() { return window.HDTeamSeason; }
  function FH() { return window.HDFranchiseHistory; }
  function LR() { return window.HDLeagueRecords; }
  function Sn() { return window.HDSeason; }
  var state = null;

  function fmtPct(p) { return window.HDStandings.fmtPct(p); }
  function d1(v) { return v == null ? '—' : v.toFixed(1); }
  function signed(v, dp) { if (v == null) return '—'; var r = Number(v.toFixed(dp)); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(dp); }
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
          el('div', { class: 'wt-name-row' }, [
            el('h2', { class: 'th-name', text: t ? t.fullName : 'Unknown franchise' }),
            t && window.HDWatchListUI ? window.HDWatchListUI.star('team', t.id, t.fullName, { className: 'is-large' }) : null
          ]),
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
          el('button', { class: 'th-champ-season th-link', type: 'button', 'data-th-season': String(c.seasonYear), title: 'Open the ' + c.label + ' season', text: c.label }),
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
            el('button', { class: 'th-link', type: 'button', 'data-th-season': String(r.seasonYear), title: 'Open the ' + r.label + ' season', text: r.label + (r.playoffs ? '*' : '') }),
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

  /* --- All-time leaders, records, awards, coaches and GMs (collapsible) ------------------- */

  var BOOKS = [['regular', 'Regular Season'], ['postseason', 'Playoffs']];
  var REC_KINDS = [['game', 'Single game'], ['season', 'Single season'], ['team', 'Team']];
  function fmtRec(v, f) {
    if (v == null || typeof v === 'number' && !isFinite(v)) return '—';
    if (f === 'pct' || f === 'd3') return v.toFixed(3).replace(/^(-?)0/, '$1');
    if (f === 'd1') return v.toFixed(1);
    return Math.round(v).toLocaleString('en-US');
  }
  function seasonText(Y) { return Y == null ? '—' : window.HDSeason.label(Y); }
  function fold(id, title, kids) {
    return el('details', { class: 'hd-panel th-sec th-fold', open: !state.closed[id], 'data-th-fold': id }, [
      el('summary', { class: 'th-fold-sum' }, [el('h2', { class: 'hd-eyebrow th-h', id: 'th-' + id + '-h', text: title })])
    ].concat(kids));
  }
  function seg(label, key, items, current) {
    return el('div', { class: 'hd-field th-field-s' }, [el('span', { class: 'hd-label', text: label }),
      el('div', { class: 'hd-segmented th-seg', role: 'radiogroup', 'aria-label': label }, items.map(function (b) {
        return el('label', null, [el('input', { type: 'radio', name: 'th-' + key, value: b[0], checked: current === b[0], 'data-th-set': key }), el('span', { text: b[1] })]);
      }))]);
  }
  function pick(label, key, items, current) {
    var id = 'th-' + key;
    return el('div', { class: 'hd-field th-field-s' }, [el('label', { class: 'hd-label', for: id, text: label }), el('div', { class: 'hd-select-wrap' }, [
      el('select', { class: 'hd-select', id: id, 'data-th-set': key }, items.map(function (x) { return el('option', { value: x[0], text: x[1], selected: x[0] === current }); }))])]);
  }
  function whoCell(pl, Y) {
    return el('span', { class: 'th-player' }, [pl.portrait ? dom.portrait(pl.portrait, { className: 'th-portrait' }) : null,
      el('span', null, [playerBtn(pl.id, pl.name, Y), pl.retired ? el('span', { class: 'th-tag', title: 'Retired', text: 'Retired' }) : null, hofBadge(pl.id)])]);
  }
  function recTable(label, cols, rows, userTid) {
    return el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': label + ' (scrolls sideways)' }, [el('table', { class: 'cs-table th-table th-rec' }, [
      el('caption', { class: 'hd-visually-hidden', text: label }),
      el('thead', null, [el('tr', null, cols.map(function (c) { return el('th', { scope: 'col', class: 'cs-th' + (c[3] ? ' is-text' : '') }, [el('abbr', { title: c[1], text: c[0] })]); }))]),
      el('tbody', null, rows.map(function (r) {
        return el('tr', { class: 'cs-row' + (r.rank === 1 ? ' is-record' : '') }, cols.map(function (c) {
          var v = c[2](r), kids = typeof v === 'string' || v == null ? null : [v];
          return el('td', { class: c[3] ? 'is-text' : '', text: kids ? null : (v == null ? '—' : v) }, kids);
        }));
      }))
    ])]);
  }
  function leadersPanel(save, tid) {
    var book = state.ldBook, stats = LR().CAREER_STATS, key = state.ldStat;
    if (!stats.some(function (x) { return x[0] === key; })) key = 'pts';
    var stat = stats.filter(function (x) { return x[0] === key; })[0], res = FH().leaders(save, tid, book, key, 10);
    var cols = [['#', 'Rank', function (r) { return String(r.rank); }], ['Player', 'Player', function (r) { return whoCell(r.player, r.to); }, true],
      [stat[1], stat[2] + ' with this franchise', function (r) { return el('strong', { text: fmtRec(r.value, stat[3]) }); }],
      ['Seasons', 'Seasons with this franchise', function (r) { return r.seasons + ' (' + (r.from === r.to ? seasonText(r.from) : seasonText(r.from) + ' to ' + seasonText(r.to)) + ')'; }, true],
      ['G', 'Games with this franchise', function (r) { return r.games == null ? '—' : r.games.toLocaleString('en-US'); }]];
    return fold('leaders', 'All-Time Franchise Leaders', [
      el('div', { class: 'th-tools' }, [seg('Competition', 'ldBook', BOOKS, book), pick('Category', 'ldStat', stats.map(function (x) { return [x[0], x[2]]; }), key)]),
      res.rows.length ? recTable(stat[2] + ' leaders', cols, res.rows) : el('p', { class: 'th-empty', text: book === 'regular' ? 'No games with this franchise yet.' : 'No playoff games with this franchise yet.' }),
      el('p', { class: 'th-legend', text: 'Only what players did while with this franchise counts (a player traded away keeps totals here only for the time spent here). Active and retired players; top 10, ties share a rank. Win Shares and VORP come from the box scores. ' + (book === 'postseason' ? 'Playoffs include the Finals and the Play-In.' : '') })
    ]);
  }
  function recordsPanel(save, tid) {
    var R = LR(), book = state.recBook, kind = state.recKind;
    if (book === 'postseason' && kind === 'team' && !R.TEAM_RECORDS.postseason.length) kind = 'game';
    var stats = kind === 'game' ? R.GAME_STATS : kind === 'season' ? R.SEASON_STATS : R.TEAM_RECORDS[book].filter(function (x) { return x[0] !== 'titles'; });
    var key = state.recStat[kind + '|' + book] || stats[0][0];
    if (!stats.some(function (x) { return x[0] === key; })) key = stats[0][0];
    var stat = stats.filter(function (x) { return x[0] === key; })[0], res = FH().records(save, tid, book, kind, key, 10), cols, notes = [], empty = 'No records yet: they appear as games are played.';
    var rk = ['#', 'Rank', function (r) { return String(r.rank); }];
    function gameLink(r) { return gameBtn(r.gameId, date(r.date), 'Open the box score'); }
    if (kind === 'game') {
      cols = [rk, ['Player', 'Player', function (r) { return whoCell(r.player, r.seasonYear); }, true], [stat[1], stat[2], function (r) { return el('strong', { text: fmtRec(r.value, stat[3]) }); }],
        ['Opp', 'Opponent', function (r) { return r.opponent ? (r.home ? 'vs ' : '@ ') + r.opponent.fullName : '—'; }, true],
        ['Season', 'Season', function (r) { return seasonText(r.seasonYear); }, true], ['Game', 'Open the box score', gameLink, true]];
      if (res.partial && res.partial.length) notes.push('For ' + res.partial.map(seasonText).join(', ') + ' only each player’s best game of the season is on record (older box scores were no longer kept when the record book began), so a second big game by the same player that season can be missing.');
    } else if (kind === 'season') {
      cols = [rk, ['Player', 'Player', function (r) { return whoCell(r.player, r.seasonYear); }, true], [stat[1], stat[2] + ' with this franchise', function (r) { return el('strong', { text: fmtRec(r.value, stat[3]) }); }],
        ['Season', 'Season', function (r) { return seasonText(r.seasonYear) + (r.current ? ' (in progress)' : ''); }, true]];
      if (/^(pg|pct)\.|adv\.(per|ts|ws48|bpm)$/.test(key)) notes.push('Rate records need the league-leader minimums (games, made shots or minutes, scaled to the season’s games), met with this franchise.');
      notes.push('A traded player’s season counts only the games played here.');
    } else {
      var game = key === 'highScore' || key === 'margin', streak = key === 'winStreak' || key === 'loseStreak';
      cols = [rk, [streak ? 'Games' : key === 'margin' ? 'Margin' : key === 'highScore' ? 'Points' : 'Wins', stat[2], function (r) { return el('strong', { text: String(r.value) + (r.open ? '*' : '') }); }]];
      if (key === 'mostWins' || key === 'fewestWins') cols.push(['W–L', 'Record', function (r) { return r.w + '–' + r.l; }]);
      if (game) cols.push(['Opp', 'Opponent', function (r) { return r.opponent ? r.opponent.fullName : '—'; }, true], ['Score', 'Final score', function (r) { return r.score + (r.ot ? ' (OT)' : ''); }]);
      if (streak) cols.push(['Dates', 'First and last game of the streak', function (r) { return date(r.from) + ' – ' + date(r.to); }, true]);
      cols.push(['Season', 'Season', function (r) { return seasonText(r.seasonYear); }, true]);
      if (game) cols.push(['Game', 'Open the box score', gameLink, true]);
      if (streak && res.rows.some(function (r) { return r.open; })) notes.push('* Still going.');
      if (key === 'mostWins' || key === 'fewestWins') empty = 'No completed regular season yet.';
      notes.push('Largest comeback isn’t listed: the game records don’t keep the score margin during play.');
    }
    return fold('records', 'Franchise Records', [
      el('div', { class: 'th-tools' }, [seg('Record book', 'recBook', BOOKS, book), seg('Records', 'recKind', REC_KINDS, kind),
        pick('Category', 'recStat', stats.map(function (x) { return [x[0], kind === 'team' ? x[1] : x[2]]; }), key)]),
      res.rows.length ? recTable(stat[2] + ' records', cols, res.rows) : el('p', { class: 'th-empty', text: empty }),
      notes.length ? el('p', { class: 'th-legend', text: notes.join(' ') }) : null,
      el('p', { class: 'th-legend', text: 'Top 10, ties share a rank. Only games played for this franchise in this league count: no real-world records are imported.' })
    ]);
  }
  function awardsPanel(save, tid) {
    var list = FH().awards(save, tid), t = (save.teams || []).filter(function (x) { return x.id === tid; })[0];
    function who(a) {
      if (a.kind === 'player' && a.id) return playerBtn(a.id, a.name || 'Player', a.seasonYear);
      if (a.kind === 'coach' && a.id) return el('button', { class: 'th-link pp-trigger', type: 'button', 'data-coach-id': a.id, 'aria-haspopup': 'dialog', text: a.name || 'Coach' });
      return el('span', { text: (a.name || (t ? t.fullName : 'Team') + ' front office') + (a.user ? ' (you)' : '') });
    }
    var counts = {};
    list.forEach(function (a) { counts[a.label] = (counts[a.label] || 0) + 1; });
    return fold('awards', 'Franchise Awards', list.length ? [
      el('p', { class: 'th-sub th-award-sum', text: Object.keys(counts).map(function (k) { return k + ' ×' + counts[k]; }).join(' · ') }),
      recTable('Awards won with this franchise', [['Season', 'Season', function (a) { return seasonText(a.seasonYear); }, true], ['Award', 'Award', function (a) { return a.label; }, true],
        ['Recipient', 'Player, coach or executive', who, true]], list),
      el('p', { class: 'th-legend', text: 'Official awards (frozen when the regular season ends) recorded with this franchise; an award won with another team counts there. All-Star selections aren’t recorded with a franchise, so they aren’t listed.' })
    ] : [el('p', { class: 'th-empty', text: 'No official awards won with this franchise yet.' })]);
  }
  // Weekly and monthly honors won with this franchise (scripts/honors.js)
  function honorsPanel(save, tid) {
    var Hn = window.HDHonors;
    if (!Hn || !save.honors) return null;
    var list = Hn.list(save, { teamId: tid }), counts = {};
    list.forEach(function (h) { counts[h.type] = (counts[h.type] || 0) + 1; });
    function f1(v) { return v == null ? '—' : v.toFixed(1); }
    return fold('honors', 'Weekly & Monthly Honors', list.length ? [
      el('p', { class: 'th-sub th-award-sum', text: Hn.TYPES.filter(function (k) { return counts[k]; }).map(function (k) { return Hn.label(k) + ' ×' + counts[k]; }).join(' · ') }),
      recTable('Weekly and monthly honors won with this franchise', [['Season', 'Season', function (h) { return seasonText(h.seasonYear); }, true],
        ['Period', 'Award period', function (h) { return h.label; }, true], ['Award', 'Honor', function (h) { return (h.conferenceName ? h.conferenceName + ' ' : '') + Hn.label(h.type); }, true],
        ['Player', 'Player', function (h) { return playerBtn(h.playerId, h.playerName, h.seasonYear); }, true], ['GP', 'Games played in the period', function (h) { return String(h.stats.gp); }],
        ['PPG', 'Points per game', function (h) { return f1(h.stats.pts); }], ['RPG', 'Rebounds per game', function (h) { return f1(h.stats.reb); }], ['APG', 'Assists per game', function (h) { return f1(h.stats.ast); }]], list),
      el('p', { class: 'th-legend', text: 'Player of the Week, Player of the Month and Rookie of the Month, newest first, credited to the team the player represented when the honor was announced.' })
    ] : [el('p', { class: 'th-empty', text: 'No weekly or monthly honors won with this franchise yet.' })]);
  }
  function staffPanel(save, tid) {
    var coaches = FH().coaches(save, tid), gms = FH().executives(save, tid);
    function tenure(x) { return x.fromSeason + (x.fromSeason === x.toSeason && !x.current ? '' : ' to ' + (x.current ? 'present' : x.toSeason)); }
    var ccols = [['Coach', 'Head coach', function (c) { return el('span', null, [el('button', { class: 'th-link pp-trigger', type: 'button', 'data-coach-id': c.id, 'aria-haspopup': 'dialog', text: c.name }),
        c.current ? el('span', { class: 'th-tag', text: 'Current' }) : null]); }, true],
      ['Tenure', 'Seasons in charge', tenure, true], ['Yrs', 'Seasons coached', function (c) { return String(c.seasons); }],
      ['W', 'Regular-season wins in games coached', function (c) { return String(c.w); }], ['L', 'Regular-season losses', function (c) { return String(c.l); }],
      ['W/L%', 'Winning percentage', function (c) { return fmtPct(c.pct); }], ['Playoffs', 'Seasons with a playoff game coached', function (c) { return String(c.playoffs); }],
      ['Playoff W–L', 'Postseason record (playoffs and Finals)', function (c) { return c.pw + c.pl ? c.pw + '–' + c.pl : '—'; }],
      ['Titles', 'Championships won as head coach', function (c) { return String(c.titles); }], ['COTY', 'Coach of the Year awards here', function (c) { return String(c.coty); }]];
    var gcols = [['GM', 'General manager', function (g) { return el('span', null, [el('span', { text: (g.name || 'Front office') + (g.user ? ' (you)' : '') }), g.current ? el('span', { class: 'th-tag', text: 'Current' }) : null]); }, true],
      ['Tenure', 'Seasons in charge', tenure, true], ['Yrs', 'Seasons managed', function (g) { return String(g.seasons); }],
      ['W', 'Regular-season wins during the tenure', function (g) { return String(g.w); }], ['L', 'Regular-season losses', function (g) { return String(g.l); }],
      ['W/L%', 'Winning percentage', function (g) { return fmtPct(g.pct); }], ['Playoffs', 'Playoff appearances during the tenure', function (g) { return String(g.playoffs); }],
      ['Titles', 'Championships', function (g) { return String(g.titles); }], ['EOTY', 'Executive of the Year awards here', function (g) { return String(g.eoty); }]];
    return fold('staff', 'Head Coaches and General Managers', [
      el('h3', { class: 'th-h3', text: 'Head coaches' }),
      coaches.length ? recTable('Head coaches', ccols, coaches) : el('p', { class: 'th-empty', text: 'No head coach on record.' }),
      el('h3', { class: 'th-h3', text: 'General managers' }),
      gms.length ? recTable('General managers', gcols, gms) : el('p', { class: 'th-empty', text: 'No general manager on record.' }),
      el('p', { class: 'th-legend', text: 'Records count the games each was in charge for (a change takes effect that day), not whole seasons. A title goes to whoever was in charge for the Finals game that won it.' })
    ]);
  }

  /* --- Season Overview ------------------------------------------------------------------ */

  // Same number formats as the Stats section
  function fmt(v, f, mode) {
    if (v == null || typeof v === 'number' && !isFinite(v)) return '—';
    if (f === 'text') return String(v);
    var whole = mode === 'totals';
    switch (f) {
      case 'int': return String(Math.round(v));
      case 'n': case 'min': return whole ? Math.round(v).toLocaleString('en-US') : v.toFixed(1);
      case 'pct': return (100 * v).toFixed(1);
      case 'pct3': return v.toFixed(3).replace(/^0/, '');
      case 'd1': return v.toFixed(1);
      case 'd2': return v.toFixed(2);
      case 'd3': return v.toFixed(3).replace(/^(-?)0/, '$1');
      case 'signed': case 'signed1': { var r = whole ? Math.round(v) : Math.round(v * 10) / 10; return (r > 0 ? '+' : r < 0 ? '−' : '') + (whole ? String(Math.abs(r)) : Math.abs(r).toFixed(1)); }
      default: return String(v);
    }
  }
  function money(v) { return v == null ? '—' : window.HDFinance.money(v); }
  function int(v) { return v == null ? '—' : Math.round(v).toLocaleString('en-US'); }
  function rk(r, of) { return r ? ordinal(r) + (of ? ' of ' + of : '') : null; }
  function date(iso) { return iso ? window.HDSeason.formatDate(iso, 'medium') : '—'; }
  var TYPE_LABELS = { regular: 'Regular Season', 'play-in': 'Play-In', playoffs: 'Playoffs', preseason: 'Preseason' };
  var PTABLES = [['perGame', 'Per Game'], ['totals', 'Totals'], ['per36', 'Per 36'], ['advanced', 'Advanced'], ['highs', 'Game Highs']];
  var GH_COMP = { regular: 'regular', playoffs: 'playoffs', 'play-in': 'playin', preseason: 'preseason' };

  function panel(id, title, kids, extra) {
    return el('section', { class: 'hd-panel th-sec', 'aria-labelledby': 'th-' + id + '-h' }, [
      el('div', { class: 'th-sec-head' }, [el('h2', { class: 'hd-eyebrow th-h', id: 'th-' + id + '-h', text: title })].concat(extra || []))
    ].concat(kids));
  }
  function scroller(label, table) { return el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': label + ' (scrolls sideways)' }, [table]); }
  function playerBtn(id, name, Y) {
    return el('button', { class: 'th-link pp-trigger', type: 'button', 'data-player-id': id, 'data-season': String(Y), 'aria-haspopup': 'dialog', text: name });
  }
  function gameBtn(id, text, title) { return el('button', { class: 'th-link', type: 'button', 'data-th-game': id, title: title || 'Open the game', text: text }); }
  function typePicker(name, types, current) {
    return el('div', { class: 'hd-segmented th-seg', role: 'radiogroup', 'aria-label': 'Competition' }, types.map(function (t) {
      return el('label', null, [el('input', { type: 'radio', name: name, value: t, checked: t === current, 'data-th-type': name }), el('span', { text: TYPE_LABELS[t] || t })]);
    }));
  }
  function teamLabel(idn) { return idn ? idn.fullName : 'Unknown team'; }
  function gameText(g) {
    if (!g.final) return (g.home ? 'vs ' : '@ ') + (g.opponent ? g.opponent.abbreviation : '—');
    return (g.won ? 'W ' : 'L ') + g.us + '–' + g.them + (g.ot ? (g.ot > 1 ? ' (' + g.ot + 'OT)' : ' (OT)') : '') + ' ' + (g.home ? 'vs ' : '@ ') + (g.opponent ? g.opponent.abbreviation : '—');
  }

  function seasonHead(save, o) {
    var idn = o.identity, c = idn.colors || {}, row = o.row, v = o.values, r = o.ranks, n = o.teams;
    function stat(label, val, key, title) { return el('div', { class: 'th-fact', title: title || null }, [el('dt', { text: label }), el('dd', null, [el('span', { text: val }), r[key] ? el('span', { class: 'th-rank', text: ' (' + ordinal(r[key]) + ')' }) : null])]); }
    var coachList = o.coaches.length ? el('dd', { class: 'th-list' }, o.coaches.map(function (x) {
      return el('span', null, [el('button', { class: 'th-link pp-trigger', type: 'button', 'data-coach-id': x.id, 'aria-haspopup': 'dialog', text: x.name + (x.interim ? ' (interim)' : '') }),
        el('span', { class: 'th-muted', text: ' ' + x.w + '–' + x.l + (x.pw + x.pl ? ', playoffs ' + x.pw + '–' + x.pl : '') })]);
    })) : el('dd', { text: '—' });
    var facts = [
      fact('Record', row.gp ? row.w + '–' + row.l + ' (' + fmtPct(row.pct) + ')' : '—'),
      fact('Conference', row.confRank ? rk(row.confRank, row.confSize) + ', ' + row.confName : null),
      fact('Division', row.divRank ? rk(row.divRank, row.divSize) + ', ' + row.divName : null),
      fact('League', o.leagueRank ? rk(o.leagueRank, n) : null),
      el('div', { class: 'th-fact' }, [el('dt', { text: o.coaches.length > 1 ? 'Head coaches' : 'Head coach' }), coachList]),
      fact('General manager', names(o.gms)),
      fact('Owner', o.owner ? o.owner.name : null),
      stat('PPG', d1(v.ppg), 'ppg'), stat('Opp PPG', d1(v.oppPpg), 'oppPpg'), stat('Avg margin', signed(v.mov, 1), 'mov'),
      stat('SRS', signed(v.srs, 2), 'srs', row.srsProvisional ? 'Provisional: the regular season isn’t over' : 'Simple Rating System: average margin adjusted for opponents'),
      stat('Pace', d1(v.pace), 'pace'), stat('ORtg', d1(v.offRtg), 'offRtg'), stat('DRtg', d1(v.defRtg), 'defRtg'), stat('NRtg', signed(v.netRtg, 1), 'netRtg'),
      fact('Expected W–L', row.expW != null ? row.expW + '–' + row.expL : null),
      fact('Preseason projection', o.projection ? o.projection.wins + ' wins' : null),
      fact('Arena', o.arena ? o.arena.name + (o.arena.capacity ? ' (' + int(o.arena.capacity) + ')' : '') : null),
      fact('Attendance', o.attendance ? int(o.attendance.total) + ' (' + int(o.attendance.average) + ' per game' + (o.attendance.rank ? ', ' + ordinal(o.attendance.rank) : '') + ')' : null),
      fact('Postseason', row.result ? row.result.label : null)
    ];
    if (o.current) {
      facts.push(el('div', { class: 'th-fact' }, [el('dt', { text: 'Last game' }), el('dd', null, [o.lastGame ? gameBtn(o.lastGame.id, gameText(o.lastGame) + ', ' + date(o.lastGame.date)) : el('span', { text: '—' })])]));
      facts.push(el('div', { class: 'th-fact' }, [el('dt', { text: 'Next game' }), el('dd', null, [o.nextGame ? gameBtn(o.nextGame.id, gameText(o.nextGame) + ', ' + date(o.nextGame.date)) : el('span', { text: '—' })])]));
    }
    return el('section', { class: 'hd-panel th-head', style: hex(c.primary) ? { '--th-team': c.primary } : null, 'aria-label': 'Season overview' }, [
      el('div', { class: 'th-id' }, [
        idn.logo ? el('img', { class: 'th-logo', src: idn.logo, alt: '', width: 72, height: 72 }) : null,
        el('div', { class: 'th-id-text' }, [
          el('h2', { class: 'th-name', text: o.label + ' ' + idn.fullName }),
          el('p', { class: 'th-sub', text: [row.champion ? 'League champions' : null, o.current && row.inProgress ? 'Season in progress' : null].filter(Boolean).join(' · ') || ' ' })
        ])
      ]),
      el('dl', { class: 'th-facts' }, facts)
    ]);
  }

  function rosterPanel(save, tid, Y) {
    var rows = TS().roster(save, tid, Y), R = window.HDRoster, Bio = window.HDPlayerBio;
    var head = [['Player', 'is-text cs-sticky'], ['#', '', 'Jersey number with this franchise'], ['Pos', 'is-text'], ['Age', '', 'Age that season'], ['Ht'], ['Wt'],
      ['Nat', 'is-text', 'Nationality'], ['College / program', 'is-text'], ['Exp', '', 'Seasons of league experience (R = rookie)'], ['OVR', '', 'Overall rating at the season’s snapshot'], ['POT', '', 'Potential at the season’s snapshot'],
      ['G', '', 'Games with this franchise (regular season + postseason)'], ['GS', '', 'Games started']];
    var table = el('table', { class: 'cs-table th-table' }, [
      el('thead', null, [el('tr', null, head.map(function (h) { return el('th', { scope: 'col', class: 'cs-th ' + (h[1] || ''), title: h[2] || null, text: h[0] }); }))]),
      el('tbody', null, rows.map(function (r) {
        var tags = [r.joined ? 'Joined during season' : null, r.left ? 'Left during season' : null, !r.played ? 'Did not play' : null, r.retired ? 'Retired' : null].filter(Boolean);
        return el('tr', { class: 'cs-row' + (r.played ? '' : ' th-dnp') }, [
          el('th', { scope: 'row', class: 'cs-sticky is-text' }, [el('span', { class: 'th-player' }, [
            r.portrait ? dom.portrait(r.portrait, { className: 'th-portrait' }) : null,
            el('span', null, [playerBtn(r.id, r.name, Y)].concat(tags.map(function (t) { return el('span', { class: 'th-tag', text: t }); })))
          ])]),
          el('td', { text: r.jersey == null ? '—' : String(r.jersey) }),
          el('td', { class: 'is-text', text: r.position || '—' }),
          el('td', { text: r.age == null ? '—' : String(r.age) }),
          el('td', { text: r.heightIn ? R.heightLabel(r.heightIn) : '—' }),
          el('td', { text: r.weightLb ? r.weightLb + ' lb' : '—' }),
          el('td', { class: 'is-text', title: r.nationality ? Bio.countryName(r.nationality) : null, text: r.nationality ? Bio.countryName(r.nationality) : '—' }),
          el('td', { class: 'is-text', title: r.pathway ? window.HDPlayerIdentity.pathwayLabel(r.player) : null, text: r.college || (r.pathway ? window.HDPlayerIdentity.pathwayLabel(r.player) : '—') }),
          el('td', { text: r.experience == null ? '—' : Bio.experienceLabel(r.experience) }),
          el('td', { text: r.overall == null ? '—' : String(r.overall) }),
          el('td', { text: r.potential == null ? '—' : String(r.potential) }),
          el('td', { text: String(r.games) }),
          el('td', { text: String(r.starts) })
        ]);
      }))
    ]);
    return panel('roster', 'Roster', rows.length ? [scroller('Roster', table),
      el('p', { class: 'th-legend', text: 'Everyone on the roster at any point of the season, plus anyone who played for the franchise. Ratings, age and experience are from the season’s roster snapshot; “—” where none was kept.' })]
      : [el('p', { class: 'th-empty', text: 'No roster on record for this season.' })]);
  }

  function playerStatsPanel(save, tid, Y, types) {
    var type = types.indexOf(state.pType) !== -1 ? state.pType : types[0], kind = state.pTable, kids = [];
    var seg = el('div', { class: 'hd-segmented th-seg', role: 'radiogroup', 'aria-label': 'Table' }, PTABLES.map(function (t) {
      return el('label', null, [el('input', { type: 'radio', name: 'th-ptable', value: t[0], checked: t[0] === kind, 'data-th-ptable': '' }), el('span', { text: t[1] })]);
    }));
    if (!type) return panel('pstats', 'Player statistics', [el('p', { class: 'th-empty', text: 'No games played yet this season.' })]);
    if (kind === 'highs') {
      var GH = window.HDGameHighs, rows = TS().gameHighs(save, tid, Y, GH_COMP[type]);
      var table = el('table', { class: 'cs-table th-table' }, [
        el('thead', null, [el('tr', null, [el('th', { scope: 'col', class: 'cs-th is-text cs-sticky', text: 'Player' })].concat(GH.STATS.map(function (s) { return el('th', { scope: 'col', class: 'cs-th', title: s[2], text: s[1] }); })))]),
        el('tbody', null, rows.map(function (r) {
          return el('tr', { class: 'cs-row' }, [el('th', { scope: 'row', class: 'cs-sticky is-text' }, [playerBtn(r.id, r.name, Y)])].concat(GH.STATS.map(function (s) {
            var c = r.cells[s[0]];
            if (!c || c.value == null) return el('td', { title: c && c.other ? 'Set with another team that season' : null, text: '—' });
            var txt = s[0] === 'mp' ? c.value.toFixed(1).replace(/\.0$/, '') : String(c.value);
            return el('td', { title: c.count > 1 ? 'Reached in ' + c.count + ' games' : null }, [c.gameIds && c.gameIds.length ? gameBtn(c.gameIds[0], txt + (c.count > 1 ? ' ×' + c.count : ''), 'Open the game') : el('span', { text: txt })]);
          })));
        }))
      ]);
      kids = rows.length ? [scroller('Game highs', table), el('p', { class: 'th-legend', text: 'Single-game highs in games for this franchise. A player traded during the season shows “—” where the high came with another team. ×N: reached in N games (the first opens).' })]
        : [el('p', { class: 'th-empty', text: 'No game highs on record for this competition.' })];
    } else {
      var res = TS().playerStats(save, tid, Y, type, kind), mode = TS().TABLES[kind][1];
      var cols = res.columns;
      var t2 = el('table', { class: 'cs-table th-table' }, [
        el('thead', null, [el('tr', null, [el('th', { scope: 'col', class: 'cs-th is-text cs-sticky', text: 'Player' })].concat(cols.map(function (c) { return el('th', { scope: 'col', class: 'cs-th' + (c.fmt === 'text' ? ' is-text' : ''), title: c.title, text: c.label }); })))]),
        el('tbody', null, res.rows.map(function (r) {
          return el('tr', { class: 'cs-row' }, [el('th', { scope: 'row', class: 'cs-sticky is-text' }, [playerBtn(r.id, r.name, Y)])].concat(cols.map(function (c) {
            var lead = r.leads && r.leads[c.id];
            return el('td', { class: (c.fmt === 'text' ? 'is-text' : '') + (lead ? ' cs-lead' : ''), title: lead ? 'Led the league' : null, text: fmt(r.v[c.id], c.fmt, mode) });
          })));
        }))
      ]);
      kids = res.rows.length ? [scroller('Player statistics', t2), el('p', { class: 'th-legend', text: 'Production with this franchise only. Bold: led the league (players who spent the whole season here).' })]
        : [el('p', { class: 'th-empty', text: 'No statistics on record for this competition.' })];
    }
    return panel('pstats', 'Player statistics', [el('div', { class: 'th-tools' }, [typePicker('th-ptype', types, type), seg])].concat(kids));
  }

  function teamStatsPanel(save, tid, Y, types) {
    var type = types.indexOf(state.tType) !== -1 ? state.tType : types[0];
    if (!type) return panel('tstats', 'Team statistics', [el('p', { class: 'th-empty', text: 'No games played yet this season.' })]);
    var blocks = [['traditional', 'Traditional (per game)'], ['advanced', 'Advanced'], ['opponent', 'Opponent (per game)']].map(function (b) {
      var res = TS().teamStats(save, tid, Y, type, b[0]);
      if (!res.team) return null;
      var cols = res.columns.filter(function (c) { return c.id !== 'gp' && c.id !== 'w' && c.id !== 'l'; });
      var t = el('table', { class: 'cs-table th-table th-tstats' }, [
        el('thead', null, [el('tr', null, [el('th', { scope: 'col', class: 'cs-th is-text cs-sticky', text: '' })].concat(cols.map(function (c) { return el('th', { scope: 'col', class: 'cs-th', title: c.title, text: c.label }); })))]),
        el('tbody', null, [
          el('tr', { class: 'cs-row' }, [el('th', { scope: 'row', class: 'cs-sticky is-text', text: 'Team' })].concat(cols.map(function (c) { return el('td', { text: fmt(res.team.v[c.id], c.fmt, 'perGame') }); }))),
          el('tr', { class: 'cs-row th-rankrow' }, [el('th', { scope: 'row', class: 'cs-sticky is-text', text: 'League rank' })].concat(cols.map(function (c) { return el('td', { text: res.ranks[c.id] ? ordinal(res.ranks[c.id]) : '—' }); }))),
          el('tr', { class: 'cs-row th-avgrow' }, [el('th', { scope: 'row', class: 'cs-sticky is-text', text: 'League average' })].concat(cols.map(function (c) { return el('td', { text: fmt(res.league[c.id], c.fmt, 'perGame') }); })))
        ])
      ]);
      return el('div', { class: 'th-block' }, [el('h3', { class: 'th-h3', text: b[1] }), scroller(b[1], t)]);
    }).filter(Boolean);
    return panel('tstats', 'Team statistics', [el('div', { class: 'th-tools' }, [typePicker('th-ttype', types, type)])].concat(blocks.length ? blocks : [el('p', { class: 'th-empty', text: 'No statistics on record for this competition.' })],
      [el('p', { class: 'th-legend', text: 'Ranks among all ' + (blocks.length ? TS().teamStats(save, tid, Y, type, 'traditional').teams : '') + ' teams (1st = best; for allowed stats, fewest). League average weights each team by games, shooting percentages by attempts and ratings by possessions.' })]));
  }

  function schedulePanel(save, tid, Y) {
    var games = TS().schedule(save, tid, Y);
    var phases = { preseason: 'Preseason', regular: 'Regular season', 'play-in': 'Play-In', playoffs: 'Playoffs', finals: 'Finals' };
    var t = el('table', { class: 'cs-table th-table' }, [
      el('thead', null, [el('tr', null, [['Date', 'is-text cs-sticky'], ['Type', 'is-text'], ['', 'is-text', 'Home or away'], ['Opponent', 'is-text'], ['Result', 'is-text'], ['Score'], ['OT'], ['Record', '', 'Running record (regular season, postseason apart)'], ['Attendance']].map(function (h) {
        return el('th', { scope: 'col', class: 'cs-th ' + (h[1] || ''), title: h[2] || null, text: h[0] });
      }))]),
      el('tbody', null, games.map(function (g) {
        return el('tr', { class: 'cs-row' + (g.won === true ? ' th-win' : g.won === false ? ' th-loss' : '') }, [
          el('th', { scope: 'row', class: 'cs-sticky is-text' }, [gameBtn(g.id, date(g.date))]),
          el('td', { class: 'is-text', text: phases[g.phase] || g.phase }),
          el('td', { class: 'is-text', text: g.neutral ? 'N' : g.home ? 'vs' : '@' }),
          el('td', { class: 'is-text', text: teamLabel(g.opponent) }),
          el('td', { class: 'is-text', text: g.final ? (g.won ? 'W' : 'L') : g.status === 'in-progress' ? 'In progress' : '—' }),
          el('td', { text: g.final ? g.us + '–' + g.them : '—' }),
          el('td', { text: g.ot ? (g.ot > 1 ? g.ot + 'OT' : 'OT') : '' }),
          el('td', { text: g.record || '—' }),
          el('td', { text: g.attendance == null ? '—' : int(g.attendance) })
        ]);
      }))
    ]);
    return panel('sched', 'Schedule and results', games.length ? [scroller('Schedule', t), el('p', { class: 'th-legend', text: 'Games open the read-only game detail. Attendance is recorded per game from this version on; earlier games show “—”.' })]
      : [el('p', { class: 'th-empty', text: 'No games on record.' })]);
  }

  function postseasonPanel(save, tid, Y) {
    var p = TS().postseason(save, tid, Y);
    function series(x) {
      return el('li', { class: 'th-series' + (x.won ? ' is-won' : x.won === false ? ' is-lost' : '') }, [
        el('div', { class: 'th-series-head' }, [
          el('strong', { text: x.name }),
          el('span', { text: ' vs ' + (x.oppSeed ? '(' + x.oppSeed + ') ' : '') + teamLabel(x.opponent) + ' · ' }),
          el('span', { class: 'th-series-score', text: (x.won ? 'Won ' : x.won === false ? 'Lost ' : 'Tied ') + x.w + '–' + x.l + (x.won == null ? ' (in progress)' : '') })
        ]),
        x.games.length ? el('ol', { class: 'th-series-games' }, x.games.map(function (g, i) { return el('li', null, [g.final ? gameBtn(g.id, 'G' + (i + 1) + ': ' + gameText(g)) : el('span', { class: 'th-muted', text: 'G' + (i + 1) + ': ' + date(g.date) })]); })) : null
      ]);
    }
    var kids = [];
    if (p.seed) kids.push(el('p', { class: 'th-sub', text: 'Seed: ' + ordinal(p.seed) + ' in the ' + (o_conf(save, tid, Y) || 'conference') }));
    if (p.playIn.length) kids.push(el('h3', { class: 'th-h3', text: 'Play-In' }), el('ul', { class: 'th-series-list' }, p.playIn.map(series)));
    if (p.series.length) kids.push(el('h3', { class: 'th-h3', text: 'Playoffs' }), el('ul', { class: 'th-series-list' }, p.series.map(series)));
    if (!p.playIn.length && !p.series.length) kids.push(el('p', { class: 'th-empty', text: 'No postseason games this season.' }));
    var link = el('button', { class: 'hd-btn th-bracket', type: 'button', 'data-th-bracket': String(Y), text: 'View the bracket' });
    return panel('post', 'Postseason', kids, [link]);
  }
  function o_conf(save, tid, Y) { var s = save.schedule.seasons[Y], c = s.teams[tid] && s.teams[tid].conference; var L = window.HDStandings.compute(save, Y).conferences || []; var x = L.filter(function (k) { return k.id === c; })[0]; return x ? x.name : null; }

  function transactionsPanel(save, tid, Y) {
    var list = TS().transactions(save, tid, Y);
    return panel('tx', 'Transactions', list.length ? [el('ul', { class: 'th-tx-list' }, list.map(function (x) {
      var t = x.tx, pid = t.playerIds[0];
      return el('li', { class: 'th-tx' }, [
        el('span', { class: 'th-tx-date', text: date(t.date) }),
        el('span', { class: 'th-tx-text' }, [playerBtn(pid, t.playerNames && t.playerNames[pid] || 'Player', Y), el('span', { text: ': ' })].concat(x.segments.map(function (s) {
          return s.player && s.player !== pid ? playerBtn(s.player, s.text, Y) : el('span', { text: s.text });
        })))
      ]);
    }))] : [el('p', { class: 'th-empty', text: 'No transactions on record for this season.' })]);
  }

  function financesPanel(save, tid, Y) {
    var f = TS().finances(save, tid, Y);
    if (!f) return panel('fin', 'Finances', [el('p', { class: 'th-empty', text: 'No finances on record for this season.' })]);
    function sum(o) { return o ? Object.keys(o).reduce(function (a, k) { return a + (o[k] || 0); }, 0) : null; }
    var rev = sum(f.revenue), exp = sum(f.expenses);
    var items = [['Opening cash', money(f.openingCash)], ['Revenue', money(rev)], ['Expenses', money(exp)], ['Net', money(rev != null && exp != null ? rev - exp : null)],
      ['Closing cash', f.closed ? money(f.closingCash) : 'Season open'], ['Payroll', money(f.payroll)], ['Minimum payroll', money(f.salaryFloor)], ['Salary cap', money(f.salaryCap)],
      ['Luxury tax line', money(f.luxuryTax)], ['Tax paid', money(f.taxPaid)], ['Average attendance', f.homeGames ? int(f.attendance / f.homeGames) : '—'],
      ['Ticket revenue', money(f.ticketRevenue != null ? f.ticketRevenue : f.revenue && f.revenue.tickets)], ['Hype', f.hype == null ? '—' : String(Math.round(f.hype))]];
    return panel('fin', 'Finances', [el('dl', { class: 'th-facts th-fin' }, items.map(function (x) { return fact(x[0], x[1]); })),
      f.closed ? null : el('p', { class: 'th-legend', text: 'The season is still open: figures to date.' })]);
  }

  function seasonView(root, save) {
    var tid = state.teamId, Y = state.seasonYear, o = TS().overview(save, tid, Y);
    if (!o) { state.seasonYear = null; return false; }
    var types = window.HDLeagueStats.types(save, Y);
    var t = (save.teams || []).filter(function (x) { return x.id === tid; })[0];
    root.appendChild(el('nav', { class: 'th-bar th-nav', 'aria-label': 'Season navigation' }, [
      el('button', { class: 'hd-btn', type: 'button', 'data-th-back': '', text: '← ' + (t ? t.fullName : 'Franchise') + ' history' }),
      el('div', { class: 'th-prevnext' }, [
        el('button', { class: 'hd-btn', type: 'button', 'data-th-season': o.prev == null ? '' : String(o.prev), disabled: o.prev == null, 'aria-label': 'Previous season', text: '‹ ' + (o.prev == null ? 'Previous' : window.HDSeason.label(o.prev)) }),
        el('button', { class: 'hd-btn', type: 'button', 'data-th-season': o.next == null ? '' : String(o.next), disabled: o.next == null, 'aria-label': 'Next season', text: (o.next == null ? 'Next' : window.HDSeason.label(o.next)) + ' ›' })
      ])
    ]));
    root.appendChild(seasonHead(save, o));
    root.appendChild(rosterPanel(save, tid, Y));
    root.appendChild(playerStatsPanel(save, tid, Y, types));
    root.appendChild(teamStatsPanel(save, tid, Y, types.filter(function (x) { return x !== 'preseason'; }).length ? types.filter(function (x) { return x !== 'preseason'; }) : types));
    root.appendChild(schedulePanel(save, tid, Y));
    root.appendChild(postseasonPanel(save, tid, Y));
    root.appendChild(transactionsPanel(save, tid, Y));
    root.appendChild(financesPanel(save, tid, Y));
    return true;
  }

  // Retired numbers (scripts/jerseys.js): the number, the player and why, oldest first
  function retiredNumbers(save, teamId) {
    var rows = window.HDJerseys.retiredFor(save, teamId), S = window.HDSeason;
    return fold('jerseys', 'Retired Numbers', [
      rows.length ? el('ul', { class: 'th-jerseys' }, rows.map(function (r) {
        return el('li', { class: 'th-jersey' }, [
          el('span', { class: 'th-jersey-num', 'aria-hidden': 'true', text: String(r.number) }),
          el('div', { class: 'th-jersey-body' }, [
            el('p', { class: 'th-jersey-name' }, [el('span', { class: 'hd-visually-hidden', text: 'No. ' + r.number + ', ' }),
              el('button', { class: 'th-link pp-trigger', type: 'button', 'data-player-id': r.playerId, 'aria-haspopup': 'dialog', text: r.name }), hofBadge(r.playerId)]),
            el('p', { class: 'th-jersey-meta', text: 'Retired ' + S.formatDate(r.date, 'long') + ' · ' + r.seasons + (r.seasons === 1 ? ' season' : ' seasons') + ' here' }),
            r.reasons.length ? el('p', { class: 'th-jersey-why', text: r.reasons.filter(function (x) { return !/^\d+ seasons? with the franchise$/.test(x); }).join(' · ') }) : null
          ])
        ]);
      })) : el('p', { class: 'th-empty', text: 'No numbers retired yet.' }),
      el('p', { class: 'th-legend', text: (teamId === save.userTeamId ? 'The AI never retires a number for your franchise. ' : '') +
        'CPU-run franchises consider their greats a season after they retire, on what they did here: seasons, franchise records, titles, honors and playoffs. The Hall of Fame isn’t required. A retired number is never issued again (League Rules › League Events).' })
    ]);
  }

  // The Hall of Fame badge (hall-of-fame-ui.js) after a member's name
  var hofSave = null;
  function hofBadge(id) { return window.HDHallOfFameUI && hofSave ? window.HDHallOfFameUI.badge(hofSave, id) : null; }

  function render(container, save, ctx) {
    hofSave = save;
    if (!state || state.saveId !== save.id) state = fresh(save, save.userTeamId, null);
    if (!(save.teams || []).some(function (t) { return t.id === state.teamId; })) state.teamId = save.userTeamId;
    var root = el('div', { class: 'th-root' });
    container.appendChild(root);

    function draw() {
      root.textContent = '';
      if (state.seasonYear != null && seasonView(root, save)) return;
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
      root.appendChild(leadersPanel(save, state.teamId));
      root.appendChild(recordsPanel(save, state.teamId));
      root.appendChild(awardsPanel(save, state.teamId));
      var hp = honorsPanel(save, state.teamId); if (hp) root.appendChild(hp);
      if (window.HDJerseys) root.appendChild(retiredNumbers(save, state.teamId));
      if (window.HDHallOfFameUI) root.appendChild(fold('hof', 'Franchise Hall of Fame', [
        window.HDHallOfFameUI.franchiseSection(save, state.teamId),
        el('p', { class: 'th-legend', text: 'Hall of Fame members who played for this franchise, with only what they did here: seasons, totals and championships with this franchise, and awards from seasons spent mostly here.' })
      ]));
      if (window.HDRivalriesUI && save.rivalries) root.appendChild(fold('rivalries', 'Rivalries', window.HDRivalriesUI.teamSection(save, state.teamId)));
      if (window.HDHeadToHeadUI) root.appendChild(fold('h2h', 'Head-to-Head', [window.HDHeadToHeadUI.teamSection(save, state.teamId)]));
      root.appendChild(staffPanel(save, state.teamId));
    }

    root.addEventListener('change', function (e) {
      var tp = e.target.getAttribute && e.target.getAttribute('data-th-type');
      if (tp) { if (tp === 'th-ptype') state.pType = e.target.value; else state.tType = e.target.value; draw(); var f1 = root.querySelector('[name="' + tp + '"]:checked'); if (f1) f1.focus(); return; }
      if (e.target.hasAttribute && e.target.hasAttribute('data-th-ptable')) { state.pTable = e.target.value; draw(); var f2 = root.querySelector('[name="th-ptable"]:checked'); if (f2) f2.focus(); return; }
      var set = e.target.getAttribute && e.target.getAttribute('data-th-set');
      if (set) {
        if (set === 'recStat') state.recStat[state.recKind + '|' + state.recBook] = e.target.value; else state[set] = e.target.value;
        draw();
        var f3 = root.querySelector(e.target.tagName === 'SELECT' ? '#th-' + set : '[name="th-' + set + '"]:checked'); if (f3) f3.focus();
        return;
      }
      var s = e.target.closest('[data-th-team]');
      if (!s) return;
      state.teamId = s.value; draw();
      var f = root.querySelector('#th-team'); if (f) f.focus();
    });
    root.addEventListener('toggle', function (e) {
      var id = e.target.getAttribute && e.target.getAttribute('data-th-fold');
      if (id) state.closed[id] = !e.target.open;
    }, true);
    function top() { var f = root.querySelector('.th-nav button, #th-team'); if (f) { f.focus({ preventScroll: true }); var sc = root.closest('.gs-main'); if (sc) sc.scrollTop = 0; window.scrollTo(0, 0); } }
    root.addEventListener('click', function (e) {
      var x;
      if ((x = e.target.closest('[data-th-season]'))) {
        var y = Number(x.getAttribute('data-th-season'));
        if (x.getAttribute('data-th-season') === '' || !isFinite(y)) return;
        state.seasonYear = y; draw(); top(); return;
      }
      if (e.target.closest('[data-th-back]')) { state.seasonYear = null; draw(); top(); return; }
      if ((x = e.target.closest('[data-th-game]'))) { window.HDScheduleUI.openGame(save, x.getAttribute('data-th-game'), null); return; }
      if ((x = e.target.closest('[data-th-bracket]'))) {
        if (window.HDPlayoffsUI && window.HDPlayoffsUI.showSeason) window.HDPlayoffsUI.showSeason(save, Number(x.getAttribute('data-th-bracket')));
        if (ctx && ctx.go) ctx.go('playoffs');
        return;
      }
      var b = e.target.closest('[data-th-sort]');
      if (!b) return;
      var k = b.getAttribute('data-th-sort'), col = COLS.filter(function (c) { return c[0] === k; })[0];
      state.sort = state.sort.key === k ? { key: k, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: col && col[5] && k !== 'seasonYear' ? 'asc' : 'desc' };
      draw();
      var nb = root.querySelector('[data-th-sort="' + k + '"]'); if (nb) nb.focus();
    });
    draw();
  }

  // Open on a franchise (and optionally one of its seasons) next time the section renders (League tab links)
  function showTeam(save, teamId, seasonYear) {
    state = fresh(save, teamId, seasonYear == null ? null : seasonYear);
  }
  function fresh(save, teamId, Y) {
    return { saveId: save.id, teamId: teamId, sort: { key: 'seasonYear', dir: 'desc' }, seasonYear: Y, pType: 'regular', pTable: 'perGame', tType: 'regular',
      ldBook: 'regular', ldStat: 'pts', recBook: 'regular', recKind: 'game', recStat: {}, closed: {} };
  }

  window.HDTeamHistoryUI = { render: render, showTeam: showTeam };
})();
