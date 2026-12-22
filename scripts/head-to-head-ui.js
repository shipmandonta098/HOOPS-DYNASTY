/* ==========================================================================
   HOOPS DYNASTY — head-to-head records UI (scripts/head-to-head-ui.js, HDHeadToHeadUI)
   Model: scripts/head-to-head.js (HDHeadToHead). Read-only: nothing here simulates a
   game or writes to the save.

   leagueView(save, ctx)   League › Head-to-Head. The matrix: every franchise of the period
                 on both axes in one order (A–Z, by conference or by division), each cell
                 the row franchise's record against the column franchise (win % over W–L),
                 green above .500, gray at .500, red below, stronger the further from
                 .500; a dark empty cell for no meetings (never ".000"), "—" against itself.
                 Sticky header row and franchise column, scrolls both ways, franchise names
                 as tooltips, my franchise outlined (toggle). Filters: season (All Seasons
                 by default, each season, previous / next), competition (Regular Season by
                 default, Playoffs, Combined; Play-In and Preseason only when such games
                 exist) and order. A cell with meetings opens the matchup detail.
   detailView(save, a, b, st, opts)   one matchup in the period and competition chosen:
                 both franchises, record and win %, points for / against, margin, home /
                 away (neutral when any), current streak, longest streaks, largest win and
                 loss, first and last meeting, overtime and close-game records, this
                 season's series, records by competition, the playoff history (games,
                 series by round, Game 7s / winner-take-all, elimination games, every
                 series oldest first, an ongoing one apart), season by season, the rivalry
                 (HDRivalriesUI.matchupHistory, only when one is on record; head-to-head
                 never makes two teams rivals) and the game log (newest or oldest first,
                 20 a page; each game opens the game dialog with its box score and
                 play-by-play). Names in the log are the franchise's at the time.
   teamSection(save, teamId)   Team History › Head-to-Head: an overview (opponents faced, record
                 against everyone, best and worst matchups with at least MIN_MEETINGS meetings,
                 longest current head-to-head streaks, the primary rival when an Established or
                 hotter rivalry exists) over a sortable table of every opponent (GP, W, L, WIN%,
                 PTS, OPP PTS, DIFF, HOME, AWAY, L10, STRK, last meeting; winning records green,
                 losing red, best / worst tagged), with the matrix's filters (all-time regular
                 season by default). An opponent opens detailView in place (no Swap sides; a
                 link to the League matrix's detail instead).
   fullButton(a, b, text)  a "View full head-to-head history" button for other screens (View
                 Matchup); one document listener opens the matchup with open()
   open(save, a, b, f)     open a matchup in League › Head-to-Head from another screen
                 (game-shell supplies how to reach the League tab, configure({ open }))
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function M() { return window.HDHeadToHead; }
  function Sn() { return window.HDSeason; }
  var state = null;
  var PAGE = 20;
  var ORDERS = [['alpha', 'A–Z'], ['conf', 'By conference'], ['div', 'By division']];

  function fresh(save) {
    return { saveId: save.id, season: 'all', comp: 'regular', order: 'alpha', mine: true, open: null, dSeason: 'all', dComp: 'combined', page: 0, newest: true };
  }
  function ensure(save) { if (!state || state.saveId !== save.id) state = fresh(save); return state; }

  function pctText(p) { if (p == null) return '—'; var s = p.toFixed(3); return s.charAt(0) === '0' ? s.slice(1) : s; }
  function rec(x) { return x && x.g ? x.w + '–' + x.l : '0–0'; }
  function seasonLabel(Y) { return Sn().label(Y); }
  function date(iso) { return iso ? Sn().formatDate(iso, 'medium') : '—'; }
  function compLabel(id) { return M().comp(id).label; }
  function periodLabel(save, season) { return season === 'all' ? 'All seasons (since ' + seasonLabel(M().coverage(save).first) + ')' : seasonLabel(Number(season)); }
  function tone(p) {
    if (p == null) return 'is-none';
    if (Math.abs(p - 0.5) < 1e-9) return 'is-even';
    var lv = Math.min(4, Math.max(1, Math.ceil(Math.abs(p - 0.5) / 0.125 - 1e-9)));
    return (p > 0.5 ? 'is-w' : 'is-l') + lv;
  }
  function logo(t, cls) { return t && t.logo ? el('img', { class: cls || 'h2h-logo', src: t.logo, alt: '', width: 20, height: 20, loading: 'lazy' }) : null; }
  function compsFor(save) {
    var av = M().available(save);
    return M().COMPS.filter(function (c) { return (c.id !== 'playin' || av.playin) && (c.id !== 'preseason' || av.preseason); });
  }

  /* --- filters ---------------------------------------------------------------------------- */

  function filters(save, prefix, season, compId, extra) {
    var ys = M().seasons(save), cur = save.calendar.seasonYear;
    var i = season === 'all' ? -1 : ys.indexOf(Number(season));
    var older = season === 'all' ? ys[0] : ys[i + 1], newer = season === 'all' ? null : (i > 0 ? ys[i - 1] : null);
    return el('div', { class: 'lg-tools h2h-tools' }, [
      el('div', { class: 'h2h-season' }, [
        el('button', { class: 'hd-btn is-quiet h2h-step', type: 'button', 'data-h2h-step': prefix + ':' + (older != null ? older : ''), disabled: older == null, 'aria-label': 'Previous season', title: 'Previous season', text: '‹' }),
        el('label', { class: 'hd-visually-hidden', for: 'h2h-' + prefix + '-season', text: 'Season' }),
        el('div', { class: 'hd-select-wrap lg-select' }, [el('select', { class: 'hd-select', id: 'h2h-' + prefix + '-season', 'data-h2h-season': prefix },
          [el('option', { value: 'all', selected: season === 'all', text: 'All Seasons' })].concat(ys.map(function (y) {
            return el('option', { value: String(y), selected: String(season) === String(y), text: seasonLabel(y) + (y === cur ? ' (current)' : '') });
          })))]),
        el('button', { class: 'hd-btn is-quiet h2h-step', type: 'button', 'data-h2h-step': prefix + ':' + (newer != null ? newer : ''), disabled: newer == null, 'aria-label': 'Next season', title: 'Next season', text: '›' })
      ]),
      el('div', { class: 'hd-segmented h2h-comp', role: 'radiogroup', 'aria-label': 'Competition' }, compsFor(save).map(function (c) {
        return el('label', null, [el('input', { type: 'radio', name: 'h2h-' + prefix + '-comp', value: c.id, checked: compId === c.id, 'data-h2h-comp': prefix }), el('span', { text: c.label })]);
      }))
    ].concat(extra || []));
  }

  /* --- matrix ----------------------------------------------------------------------------- */

  function matrixPanel(save) {
    var st = state, m = M().matrix(save, { season: st.season, comp: st.comp, order: st.order }), list = m.teams, me = st.mine ? save.userTeamId : null;
    var panel = el('section', { class: 'hd-panel lg-panel h2h-panel', 'aria-labelledby': 'h2h-h' });
    panel.appendChild(el('div', { class: 'lg-panel-head' }, [el('h2', { class: 'hd-eyebrow lg-h', id: 'h2h-h', text: 'Head-to-Head' })]));
    panel.appendChild(filters(save, 'm', st.season, st.comp, [
      el('label', { class: 'hd-visually-hidden', for: 'h2h-order', text: 'Order' }),
      el('div', { class: 'hd-select-wrap lg-select' }, [el('select', { class: 'hd-select', id: 'h2h-order', 'data-h2h-order': '' }, ORDERS.map(function (o) {
        return el('option', { value: o[0], selected: st.order === o[0], text: o[1] });
      }))]),
      save.userTeamId ? el('label', { class: 'h2h-check' }, [el('input', { type: 'checkbox', checked: st.mine, 'data-h2h-mine': '' }), el('span', { text: 'Highlight my team' })]) : null
    ]));
    if (!list.length) { panel.appendChild(el('p', { class: 'lg-empty', text: 'No franchises on record for this season.' })); return panel; }
    var groupKey = st.order === 'conf' ? 'conference' : st.order === 'div' ? 'division' : null;
    function newGroup(i) { return groupKey && i > 0 && (list[i][groupKey] !== list[i - 1][groupKey] || (groupKey === 'division' && list[i].conference !== list[i - 1].conference)); }
    var head = el('tr', null, [el('th', { scope: 'col', class: 'h2h-corner cs-sticky' }, [el('span', { class: 'hd-visually-hidden', text: 'Row franchise’s record against the column franchise' })])].concat(list.map(function (t, j) {
      return el('th', { scope: 'col', class: 'h2h-col' + (newGroup(j) ? ' is-gcol' : '') + (t.id === me ? ' is-mine' : ''), title: t.name }, [el('abbr', { title: t.name, text: t.abbr })]);
    })));
    var body = list.map(function (r, i) {
      return el('tr', { class: (newGroup(i) ? 'is-grow' : '') + (r.id === me ? ' is-mine' : '') }, [
        el('th', { scope: 'row', class: 'h2h-row cs-sticky', title: r.name }, [logo(r), el('span', { text: r.abbr })])
      ].concat(list.map(function (c, j) {
        var cls = 'h2h-td' + (newGroup(j) ? ' is-gcol' : '') + (c.id === me ? ' is-mine-col' : '');
        if (r.id === c.id) return el('td', { class: cls + ' is-self', 'aria-label': r.abbr + ' (same franchise)' }, [el('span', { 'aria-hidden': 'true', text: '—' })]);
        var x = m.cell(r.id, c.id), label = r.abbr + ' vs ' + c.abbr + ': ';
        if (!x.g) return el('td', { class: cls + ' is-none', title: r.name + ' vs ' + c.name + ': no meetings' }, [el('span', { class: 'hd-visually-hidden', text: label + 'no meetings' })]);
        return el('td', { class: cls + ' ' + tone(x.pct) }, [el('button', { class: 'h2h-cell', type: 'button', 'data-h2h-open': r.id + '|' + c.id,
          title: r.name + ' vs ' + c.name + ': ' + rec(x) + ' (' + pctText(x.pct) + ')', 'aria-label': label + rec(x) + ', ' + pctText(x.pct) + '. Open the matchup' }, [
          el('span', { class: 'h2h-pct', text: pctText(x.pct) }), el('span', { class: 'h2h-rec', text: rec(x) })
        ])]);
      })));
    });
    panel.appendChild(el('div', { class: 'cs-wrap h2h-wrap', tabindex: '0', role: 'region', 'aria-label': 'Head-to-head matrix (scrolls both ways)' }, [
      el('table', { class: 'h2h-matrix' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Head-to-head records, ' + periodLabel(save, st.season) + ', ' + compLabel(st.comp) + '. Each cell is the row franchise’s record against the column franchise.' }),
        el('thead', null, [head]), el('tbody', null, body)
      ])
    ]));
    panel.appendChild(el('div', { class: 'h2h-legend', 'aria-label': 'Color key' }, [
      el('span', { class: 'h2h-key' }, [el('i', { class: 'h2h-sw is-l4' }), el('i', { class: 'h2h-sw is-l2' }), el('span', { text: 'Losing' })]),
      el('span', { class: 'h2h-key' }, [el('i', { class: 'h2h-sw is-even' }), el('span', { text: '.500' })]),
      el('span', { class: 'h2h-key' }, [el('i', { class: 'h2h-sw is-w2' }), el('i', { class: 'h2h-sw is-w4' }), el('span', { text: 'Winning' })]),
      el('span', { class: 'h2h-key' }, [el('i', { class: 'h2h-sw is-none' }), el('span', { text: 'No meetings' })])
    ]));
    panel.appendChild(el('p', { class: 'lg-legend', text: 'Rows are read across: each cell is the row franchise’s record against the column franchise, so the mirror cell is the same games from the other side. ' +
      'Playoff records count games, not series. Combined is regular season plus playoffs. Records come from every completed game since ' + seasonLabel(M().coverage(save).first) +
      '; franchises keep their history through relocations and rebrands.' }));
    return panel;
  }

  /* --- detail ----------------------------------------------------------------------------- */

  function fact(label, value, node) { return el('div', null, [el('dt', { text: label }), el('dd', { text: node ? null : value }, node ? [node] : null)]); }
  function gameBtn(r, text) { return el('button', { class: 'h2h-link', type: 'button', 'data-h2h-game': r.gameId, text: text }); }
  function scoreLine(r) { return (r.win ? 'W ' : 'L ') + r.us + '–' + r.them + (r.ot ? (r.ot > 1 ? ' ' + r.ot + 'OT' : ' OT') : ''); }
  function where(save, r) { var o = M().identity(save, r.opponentId, r.seasonYear); return (r.neutral ? 'vs. ' : r.home ? 'vs. ' : '@ ') + o.abbr + (r.neutral ? ' (neutral)' : ''); }
  function gameFact(save, r) { return r ? el('span', null, [gameBtn(r, scoreLine(r)), el('span', { class: 'h2h-muted', text: ' ' + where(save, r) + ' · ' + date(r.date) })]) : null; }
  function phaseText(r) {
    if (r.comp === 'regular') return 'Regular season';
    if (r.comp === 'preseason') return 'Preseason';
    if (r.comp === 'playin') return 'Play-In';
    return (r.roundLabel || 'Playoffs') + (r.gameNumber ? ' · G' + r.gameNumber : '');
  }
  function streakText(s) { return s ? s.type + s.n : '—'; }
  function wlp(x) { return x && x.g ? rec(x) + ' (' + pctText(x.pct) + ')' : '—'; }

  function statsTable(caption, rows) {
    var cols = [['GP', 'Games played'], ['W', 'Wins'], ['L', 'Losses'], ['WIN%', 'Winning percentage'], ['PTS', 'Points per game'], ['OPP', 'Opponent points per game'], ['DIFF', 'Average scoring margin']];
    return el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': caption + ' (scrolls sideways)' }, [el('table', { class: 'cs-table h2h-stats' }, [
      el('caption', { class: 'hd-visually-hidden', text: caption }),
      el('thead', null, [el('tr', null, [el('th', { scope: 'col', class: 'is-text cs-sticky', text: rows.head })].concat(cols.map(function (c) { return el('th', { scope: 'col' }, [el('abbr', { title: c[1], text: c[0] })]); }))
        .concat(rows.extra ? [el('th', { scope: 'col', class: 'is-text', text: rows.extra })] : []))]),
      el('tbody', null, rows.list.map(function (r) {
        var cls = r.s.g ? (r.s.w > r.s.l ? 'is-win' : r.s.w < r.s.l ? 'is-loss' : '') : '';
        return el('tr', { class: 'cs-row' }, [el('th', { scope: 'row', class: 'is-text cs-sticky', text: r.label }),
          el('td', { text: String(r.s.g) }), el('td', { text: String(r.s.w) }), el('td', { text: String(r.s.l) }),
          el('td', { class: cls, text: pctText(r.s.pct) }), el('td', { text: r.s.ppg == null ? '—' : r.s.ppg.toFixed(1) }), el('td', { text: r.s.oppg == null ? '—' : r.s.oppg.toFixed(1) }),
          el('td', { class: cls, text: r.s.diff == null ? '—' : (r.s.diff > 0 ? '+' : '') + r.s.diff.toFixed(1) })
        ].concat(rows.extra ? [el('td', { class: 'is-text', text: r.extra || '' })] : []));
      }))
    ])]);
  }

  function seriesText(save, s, a, b) {
    var A = M().identity(save, a, s.seasonYear), B = M().identity(save, b, s.seasonYear);
    var hi = Math.max(s.aWins, s.bWins), lo = Math.min(s.aWins, s.bWins);
    if (!s.complete) return seasonLabel(s.seasonYear) + ' — ' + s.label + ' — ' + (s.aWins === s.bWins ? 'tied ' + hi + '–' + lo : (s.aWins > s.bWins ? A.city || A.abbr : B.city || B.abbr) + ' leads ' + hi + '–' + lo) + ' (in progress)';
    return seasonLabel(s.seasonYear) + ' — ' + s.label + ' — ' + ((s.winnerId === a ? A.city || A.abbr : B.city || B.abbr)) + ' wins ' + hi + '–' + lo + '.';
  }

  function detailView(save, a, b, st, opts) {
    opts = opts || {};
    var D = M().detail(save, a, b, { season: st.dSeason, comp: st.dComp }), s = D.summary;
    var A = M().identity(save, a), B = M().identity(save, b);
    var wrap = el('div', { class: 'h2h-detail' });
    // header
    wrap.appendChild(el('section', { class: 'hd-panel h2h-head', 'aria-labelledby': 'h2h-d-h' }, [
      el('h2', { class: 'hd-visually-hidden', id: 'h2h-d-h', text: A.name + ' vs ' + B.name }),
      el('div', { class: 'h2h-head-pair' }, [
        el('span', { class: 'h2h-who' }, [logo(A, 'h2h-logo is-big'), el('span', { class: 'h2h-name', text: A.name })]),
        el('span', { class: 'h2h-score' }, [el('strong', { text: rec(s) }), el('span', { class: 'h2h-muted', text: s.g ? pctText(s.pct) : 'No meetings' })]),
        el('span', { class: 'h2h-who' }, [logo(B, 'h2h-logo is-big'), el('span', { class: 'h2h-name', text: B.name })])
      ]),
      el('p', { class: 'h2h-muted h2h-period', text: periodLabel(save, D.season) + ' · ' + compLabel(D.comp) + ' · records from ' + A.abbr + '’s side' }),
      filters(save, 'd', st.dSeason, st.dComp, opts.noSwap ? (canOpen() ? [el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-h2h-league': a + '|' + b, text: 'League head-to-head' })] : []) : [el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-h2h-open': b + '|' + a, text: 'Swap sides' })])
    ]));
    // summary
    var facts = [
      fact('Games', String(s.g)), fact('Record', wlp(s)),
      fact(A.abbr + ' points / game', s.ppg == null ? '—' : s.ppg.toFixed(1)), fact(B.abbr + ' points / game', s.oppg == null ? '—' : s.oppg.toFixed(1)),
      fact('Total points', s.pf + '–' + s.pa),
      fact('Average margin', s.diff == null ? '—' : (s.diff > 0 ? '+' : '') + s.diff.toFixed(1)),
      fact('Home (' + A.abbr + ')', wlp(s.home)), fact('Away (' + A.abbr + ')', wlp(s.away))
    ];
    if (s.neutral.g) facts.push(fact('Neutral site', wlp(s.neutral)));
    facts = facts.concat([
      fact('Current streak', streakText(s.streak)), fact('Longest win streak', s.longestW ? String(s.longestW) : '—'), fact('Longest losing streak', s.longestL ? String(s.longestL) : '—'),
      fact('Largest win', '—', gameFact(save, s.largestWin)), fact('Largest loss', '—', gameFact(save, s.largestLoss)),
      fact('First meeting', '—', gameFact(save, s.first)), fact('Most recent', '—', gameFact(save, s.last)),
      fact('Overtime games', wlp(s.ot)), fact('Close games (≤ ' + M().CLOSE + ' pts)', wlp(s.close)),
      fact(seasonLabel(save.calendar.seasonYear) + ' series', D.currentSeries.g ? rec(D.currentSeries) : 'No meetings yet')
    ]);
    wrap.appendChild(el('section', { class: 'hd-panel h2h-sec', 'aria-labelledby': 'h2h-s-h' }, [
      el('h3', { class: 'hd-eyebrow lg-h', id: 'h2h-s-h', text: 'Summary' }),
      s.g ? el('dl', { class: 'tm-form-facts h2h-facts' }, facts) : el('p', { class: 'lg-empty', text: 'These franchises have no completed ' + compLabel(D.comp).toLowerCase() + ' meetings in this period.' })
    ]));
    // by competition
    var comps = compsFor(save).map(function (c) { return { label: c.label, s: D.splits[c.id] }; });
    wrap.appendChild(el('section', { class: 'hd-panel h2h-sec', 'aria-labelledby': 'h2h-c-h' }, [
      el('h3', { class: 'hd-eyebrow lg-h', id: 'h2h-c-h', text: 'By competition' }),
      statsTable('Records by competition, ' + A.abbr + '’s side', { head: 'Competition', list: comps })
    ]));
    // playoffs
    var P = D.playoffs;
    var poKids = [el('h3', { class: 'hd-eyebrow lg-h', id: 'h2h-p-h', text: 'Playoff history' })];
    if (!P.played && !P.ongoing.length) poKids.push(el('p', { class: 'lg-empty', text: 'No playoff meetings in this period.' }));
    else {
      var pf = [fact('Playoff games', rec(P.games) + (P.games.g ? ' (' + A.abbr + ')' : '')), fact('Series', P.played ? P.played + ' · ' + A.abbr + ' ' + P.won + '–' + P.lost : '—')];
      Object.keys(P.rounds).forEach(function (k) { var R = P.rounds[k]; pf.push(fact(R.label, R.n + (R.n === 1 ? ' meeting' : ' meetings') + ' · ' + A.abbr + ' ' + R.w + '–' + R.l)); });
      if (P.winnerTakeAll.w + P.winnerTakeAll.l) pf.push(fact('Game 7s / winner-take-all', P.winnerTakeAll.w + '–' + P.winnerTakeAll.l));
      if (P.elimination.w + P.elimination.l) pf.push(fact(A.abbr + ' facing elimination', P.elimination.w + '–' + P.elimination.l));
      poKids.push(el('dl', { class: 'tm-form-facts h2h-facts' }, pf));
      if (P.series.length) poKids.push(el('ol', { class: 'h2h-series' }, P.series.map(function (x) { return el('li', { text: seriesText(save, x, a, b) }); })));
      if (P.ongoing.length) poKids.push(el('p', { class: 'h2h-ongoing', text: 'In progress: ' + P.ongoing.map(function (x) { return seriesText(save, x, a, b); }).join(' ') }));
      poKids.push(el('p', { class: 'lg-legend', text: 'Series totals count completed series only. Playoff game records count every game, Finals included; the play-in is kept apart.' }));
    }
    wrap.appendChild(el('section', { class: 'hd-panel h2h-sec', 'aria-labelledby': 'h2h-p-h' }, poKids));
    // seasons
    if (D.seasons.length) {
      wrap.appendChild(el('section', { class: 'hd-panel h2h-sec', 'aria-labelledby': 'h2h-y-h' }, [
        el('h3', { class: 'hd-eyebrow lg-h', id: 'h2h-y-h', text: 'Season by season' }),
        statsTable('Season by season, ' + compLabel(D.comp) + ', ' + A.abbr + '’s side', { head: 'Season', extra: 'Playoffs', list: D.seasons.map(function (y) {
          return { label: seasonLabel(y.seasonYear), s: y, extra: y.series.map(function (x) { return x.label + ' (' + (x.complete ? (x.winnerId === a ? A.abbr : B.abbr) + ' ' + Math.max(x.aWins, x.bWins) + '–' + Math.min(x.aWins, x.bWins) : 'in progress') + ')'; }).join(', ') || (y.playoffGames ? y.playoffGames + ' games' : '') };
        }) })
      ]));
    }
    // rivalry (only when the rivalry system has one on record)
    var RU = window.HDRivalriesUI, rv = RU && RU.matchupHistory ? RU.matchupHistory(save, a, b) : null;
    if (rv) wrap.appendChild(el('section', { class: 'hd-panel h2h-sec', 'aria-labelledby': 'h2h-r-h' }, [el('h3', { class: 'hd-eyebrow lg-h', id: 'h2h-r-h', text: 'Rivalry' }), rv]));
    // game log
    var list = st.newest ? D.meetings.slice().reverse() : D.meetings.slice();
    var pages = Math.max(1, Math.ceil(list.length / PAGE)), page = Math.min(st.page, pages - 1), rows = list.slice(page * PAGE, page * PAGE + PAGE);
    var logKids = [el('div', { class: 'lg-panel-head h2h-log-head' }, [
      el('h3', { class: 'hd-eyebrow lg-h', id: 'h2h-g-h', text: 'Game log' }),
      list.length > 1 ? el('div', { class: 'hd-segmented', role: 'radiogroup', 'aria-label': 'Order' }, [['new', 'Newest first'], ['old', 'Oldest first']].map(function (o) {
        return el('label', null, [el('input', { type: 'radio', name: 'h2h-order-log', value: o[0], checked: (o[0] === 'new') === st.newest, 'data-h2h-logorder': '' }), el('span', { text: o[1] })]);
      })) : null
    ])];
    if (!list.length) logKids.push(el('p', { class: 'lg-empty', text: 'No completed meetings in this period.' }));
    else {
      logKids.push(el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'Game log (scrolls sideways)' }, [el('table', { class: 'cs-table h2h-log' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Meetings, ' + A.abbr + '’s side' }),
        el('thead', null, [el('tr', null, [['Date', 1], ['Season', 1], ['Competition', 1], ['Game', 1], ['Result', 1], ['Margin', 0]].map(function (c, i) {
          return el('th', { scope: 'col', class: (c[1] ? 'is-text' : '') + (i === 0 ? ' cs-sticky' : ''), text: c[0] });
        }))]),
        el('tbody', null, rows.map(function (r) {
          return el('tr', { class: 'cs-row' }, [
            el('th', { scope: 'row', class: 'is-text cs-sticky' }, [gameBtn(r, date(r.date))]),
            el('td', { class: 'is-text', text: seasonLabel(r.seasonYear) }), el('td', { class: 'is-text', text: phaseText(r) }),
            el('td', { class: 'is-text', text: where(save, r) }),
            el('td', { class: 'is-text ' + (r.win ? 'is-win' : 'is-loss'), text: scoreLine(r) }),
            el('td', { text: (r.margin > 0 ? '+' : '') + r.margin })
          ]);
        }))
      ])]));
      if (pages > 1) logKids.push(el('div', { class: 'h2h-pager' }, [
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-h2h-page': String(page - 1), disabled: page === 0, text: '‹ Previous' }),
        el('span', { class: 'h2h-muted', text: 'Page ' + (page + 1) + ' of ' + pages + ' · ' + list.length + ' games' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-h2h-page': String(page + 1), disabled: page >= pages - 1, text: 'Next ›' })
      ]));
    }
    wrap.appendChild(el('section', { class: 'hd-panel h2h-sec', 'aria-labelledby': 'h2h-g-h' }, logKids));
    wrap.appendChild(el('p', { class: 'lg-legend', text: 'Every completed game since ' + seasonLabel(D.coverage.first) + ' counts once. Older box scores may be pruned; the final score is always kept.' }));
    return wrap;
  }

  /* --- League sub-tab ---------------------------------------------------------------------- */

  // One event handler for the League view and the Team History section (st: that view's state; table:
  // the filter prefix of the matrix 'm' or the team table 't'; 'd' is the detail's)
  function bind(host, save, st, draw) {
    host.addEventListener('click', function (e) {
      var x;
      if ((x = e.target.closest('[data-h2h-open]'))) {
        var ids = x.getAttribute('data-h2h-open').split('|');
        if (!st.open) { st.dSeason = st.season; st.dComp = st.comp; }
        st.open = ids; st.page = 0;
        draw('.h2h-back'); host.scrollIntoView({ block: 'start' }); return;
      }
      if (e.target.closest('[data-h2h-back]')) { var was = st.open; st.open = null; draw(was ? '[data-h2h-open="' + was.join('|') + '"]' : null); return; }
      if ((x = e.target.closest('[data-h2h-step]'))) {
        var p = x.getAttribute('data-h2h-step').split(':');
        if (p[1] === '') return;
        if (p[0] === 'd') { st.dSeason = Number(p[1]); st.page = 0; } else st.season = Number(p[1]);
        draw('[data-h2h-step^="' + p[0] + ':"]:not([disabled])'); return;
      }
      if ((x = e.target.closest('[data-h2h-page]'))) { st.page = Math.max(0, Number(x.getAttribute('data-h2h-page'))); draw('[data-h2h-page]:not([disabled])'); return; }
      if ((x = e.target.closest('[data-h2h-sort]'))) {
        var k = x.getAttribute('data-h2h-sort');
        st.sort = st.sort.key === k ? { key: k, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: k === 'team' || k === 'abbr' ? 'asc' : 'desc' };
        draw('[data-h2h-sort="' + k + '"]'); return;
      }
      if ((x = e.target.closest('[data-h2h-league]'))) { var q = x.getAttribute('data-h2h-league').split('|'); open(save, q[0], q[1], { season: st.dSeason, comp: st.dComp }); return; }
      if ((x = e.target.closest('[data-h2h-game]')) || (x = e.target.closest('[data-tm-game]'))) {
        var gid = x.getAttribute('data-h2h-game') || x.getAttribute('data-tm-game');
        if (window.HDScheduleUI && window.HDScheduleUI.openGame) window.HDScheduleUI.openGame(save, gid, null);
      }
    });
    host.addEventListener('change', function (e) {
      var t = e.target, k;
      if ((k = t.getAttribute('data-h2h-season'))) { var v = t.value === 'all' ? 'all' : Number(t.value); if (k === 'd') { st.dSeason = v; st.page = 0; } else st.season = v; draw('#h2h-' + k + '-season'); return; }
      if ((k = t.getAttribute('data-h2h-comp'))) { if (k === 'd') { st.dComp = t.value; st.page = 0; } else st.comp = t.value; draw('[name="h2h-' + k + '-comp"]:checked'); return; }
      if (t.hasAttribute('data-h2h-order')) { st.order = t.value; draw('#h2h-order'); return; }
      if (t.hasAttribute('data-h2h-mine')) { st.mine = t.checked; draw('[data-h2h-mine]'); return; }
      if (t.hasAttribute('data-h2h-logorder')) { st.newest = t.value === 'new'; st.page = 0; draw('[name="h2h-order-log"]:checked'); }
    });
  }

  function leagueView(save, ctx) {
    ensure(save);
    var host = el('div', { class: 'h2h-root' });
    function draw(focus) {
      host.textContent = '';
      if (state.open) {
        host.appendChild(el('button', { class: 'hd-btn is-quiet h2h-back', type: 'button', 'data-h2h-back': '', text: '‹ Head-to-head matrix' }));
        host.appendChild(detailView(save, state.open[0], state.open[1], state, { ctx: ctx }));
      } else host.appendChild(matrixPanel(save));
      if (focus) { var f = host.querySelector(focus); if (f) f.focus(); }
    }
    bind(host, save, state, draw);
    draw();
    return [host];
  }

  /* --- Team History › Head-to-Head ----------------------------------------------------------- */

  var tstate = {};
  var TCOLS = [
    ['team', 'Opponent', 'Opponent', function (r) { return r.ident.name; }],
    ['abbr', 'Abbr', 'Abbreviation', function (r) { return r.ident.abbr; }],
    ['g', 'GP', 'Games played', function (r) { return r.g; }],
    ['w', 'W', 'Wins', function (r) { return r.w; }],
    ['l', 'L', 'Losses', function (r) { return r.l; }],
    ['pct', 'WIN%', 'Winning percentage', function (r) { return r.pct; }],
    ['ppg', 'PTS', 'Points per game', function (r) { return r.ppg; }],
    ['oppg', 'OPP PTS', 'Opponent points per game', function (r) { return r.oppg; }],
    ['diff', 'DIFF', 'Average scoring margin', function (r) { return r.diff; }],
    ['home', 'HOME', 'Home record', function (r) { return r.home.g ? r.home.pct : null; }],
    ['away', 'AWAY', 'Away record', function (r) { return r.away.g ? r.away.pct : null; }],
    ['l10', 'L10', 'Last 10 meetings', function (r) { return r.last10.g ? r.last10.w / r.last10.g : null; }],
    ['strk', 'STRK', 'Current head-to-head streak', function (r) { return r.streak ? (r.streak.type === 'W' ? 1 : -1) * r.streak.n : null; }],
    ['last', 'Last meeting', 'Most recent meeting', function (r) { return r.last ? r.last.date : null; }]
  ];
  function sortRows(rows, sort) {
    var col = TCOLS.filter(function (c) { return c[0] === sort.key; })[0] || TCOLS[5], sign = sort.dir === 'asc' ? 1 : -1;
    return rows.slice().sort(function (a, b) {
      var x = col[3](a), y = col[3](b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return sign * (typeof x === 'string' ? x.localeCompare(y) : x - y) || b.g - a.g || a.ident.abbr.localeCompare(b.ident.abbr);
    });
  }
  function primaryRival(save, teamId) {
    var RV = window.HDRivalries;
    if (!RV || !save.rivalries || !RV.list) return null;
    var list = RV.list(save, { type: 'team', status: 'active' }).filter(function (x) {
      return x.rec.ids.indexOf(teamId) !== -1 && x.cls && ['established', 'heated', 'historic'].indexOf(x.cls.id) !== -1;
    }).sort(function (a, b) { return b.intensity - a.intensity; });
    return list[0] ? { id: list[0].rec.ids[0] === teamId ? list[0].rec.ids[1] : list[0].rec.ids[0], cls: list[0].cls, intensity: list[0].intensity } : null;
  }

  function teamTable(save, tid, st) {
    var f = { season: st.season, comp: st.comp }, O = M().teamOverview(save, tid, f), me = M().identity(save, tid);
    var Y = st.season === 'all' ? null : st.season;
    var rows = O.rows.map(function (r) { return Object.assign({ ident: M().identity(save, r.opponentId, Y) }, r); });
    var kids = [filters(save, 't', st.season, st.comp)];
    function opp(r) { return r ? M().identity(save, r.opponentId, Y).abbr + ' ' + rec(r) + ' (' + pctText(r.pct) + ')' : '—'; }
    var rival = primaryRival(save, tid);
    kids.push(el('dl', { class: 'tm-form-facts h2h-facts h2h-overview' }, [
      fact('Opponents faced', String(O.opponents)),
      fact('Record vs. everyone', O.g ? rec(O) + ' (' + pctText(O.pct) + ')' : '—'),
      fact('Best matchup', O.best ? opp(O.best) : 'Needs ' + O.min + '+ meetings'),
      fact('Worst matchup', O.worst ? opp(O.worst) : 'Needs ' + O.min + '+ meetings'),
      fact('Longest current win streak', O.hotW ? 'W' + O.hotW.streak.n + ' vs. ' + M().identity(save, O.hotW.opponentId, Y).abbr : '—'),
      fact('Longest current losing streak', O.hotL ? 'L' + O.hotL.streak.n + ' vs. ' + M().identity(save, O.hotL.opponentId, Y).abbr : '—'),
      fact('Primary rival', rival ? M().identity(save, rival.id).name + ' (' + rival.cls.label + ', ' + Math.round(rival.intensity) + ')' : 'None established')
    ]));
    if (!rows.length) { kids.push(el('p', { class: 'lg-empty', text: me.name + ' have no completed ' + compLabel(st.comp).toLowerCase() + ' games in this period.' })); return kids; }
    var sorted = sortRows(rows, st.sort);
    function cell(r, k) {
      switch (k) {
        case 'team': return el('button', { class: 'h2h-opp', type: 'button', 'data-h2h-open': tid + '|' + r.opponentId, title: 'Open the history against ' + r.ident.name }, [logo(r.ident), el('span', { text: r.ident.name })]);
        case 'abbr': return r.ident.abbr;
        case 'g': return String(r.g); case 'w': return String(r.w); case 'l': return String(r.l);
        case 'pct': return pctText(r.pct);
        case 'ppg': return r.ppg == null ? '—' : r.ppg.toFixed(1);
        case 'oppg': return r.oppg == null ? '—' : r.oppg.toFixed(1);
        case 'diff': return r.diff == null ? '—' : (r.diff > 0 ? '+' : '') + r.diff.toFixed(1);
        case 'home': return r.home.g ? rec(r.home) : '—';
        case 'away': return r.away.g ? rec(r.away) : '—';
        case 'l10': return rec(r.last10);
        case 'strk': return r.streak ? r.streak.type + r.streak.n : '—';
        case 'last': return r.last ? el('button', { class: 'h2h-link', type: 'button', 'data-h2h-game': r.last.gameId, text: (r.last.win ? 'W ' : 'L ') + r.last.us + '–' + r.last.them + ' · ' + date(r.last.date) }) : '—';
      }
      return '—';
    }
    var TEXT = { team: 1, abbr: 1, last: 1 };
    kids.push(el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'Head-to-head records (scrolls sideways)' }, [el('table', { class: 'cs-table h2h-team' }, [
      el('caption', { class: 'hd-visually-hidden', text: me.name + ' head-to-head, ' + periodLabel(save, st.season) + ', ' + compLabel(st.comp) }),
      el('thead', null, [el('tr', null, TCOLS.map(function (c, i) {
        var on = c[0] === st.sort.key;
        return el('th', { scope: 'col', class: 'cs-th' + (TEXT[c[0]] ? ' is-text' : '') + (i === 0 ? ' cs-sticky' : ''), 'aria-sort': on ? (st.sort.dir === 'asc' ? 'ascending' : 'descending') : null }, [
          el('button', { class: 'cs-sort', type: 'button', 'data-h2h-sort': c[0], title: c[2] + ' (sort)' }, [el('abbr', { title: c[2], text: c[1] })])
        ]);
      }))]),
      el('tbody', null, sorted.map(function (r) {
        var tag = O.best && r.opponentId === O.best.opponentId ? 'best' : O.worst && r.opponentId === O.worst.opponentId ? 'worst' : null;
        var tone = r.w > r.l ? 'is-win' : r.w < r.l ? 'is-loss' : '';
        return el('tr', { class: 'cs-row' + (tag ? ' is-' + tag : '') }, TCOLS.map(function (c, i) {
          var v = cell(r, c[0]), node = typeof v === 'string' ? null : v;
          var cls = (TEXT[c[0]] ? 'is-text' : '') + (i === 0 ? ' cs-sticky' : '') + (c[0] === 'pct' || c[0] === 'diff' ? ' ' + tone : '');
          var kidsC = node ? [node] : null;
          if (i === 0 && tag) kidsC = [node, el('span', { class: 'h2h-tag is-' + tag, text: tag === 'best' ? 'Best' : 'Worst' })];
          return el(i === 0 ? 'th' : 'td', { scope: i === 0 ? 'row' : null, class: cls, text: node ? null : v }, kidsC);
        }));
      }))
    ])]));
    kids.push(el('p', { class: 'lg-legend', text: 'Records are ' + me.abbr + '’s side, from every completed game since ' + seasonLabel(M().coverage(save).first) + '. Best and worst need at least ' + O.min +
      ' meetings in the period. Streaks and last 10 count meetings with that opponent only, not the overall record. Open an opponent for the full history.' }));
    return kids;
  }

  /** Team History › Head-to-Head: the overview and table for one franchise; an opponent opens its history in place. */
  function teamSection(save, teamId) {
    var key = save.id + '|' + teamId;
    var st = tstate[key] || (tstate[key] = { season: 'all', comp: 'regular', sort: { key: 'g', dir: 'desc' }, open: null, dSeason: 'all', dComp: 'regular', page: 0, newest: true });
    var host = el('div', { class: 'h2h-root h2h-th' });
    function draw(focus) {
      host.textContent = '';
      if (st.open) {
        host.appendChild(el('button', { class: 'hd-btn is-quiet h2h-back', type: 'button', 'data-h2h-back': '', text: '‹ All opponents' }));
        host.appendChild(detailView(save, st.open[0], st.open[1], st, { noSwap: true }));
      } else teamTable(save, teamId, st).forEach(function (k) { host.appendChild(k); });
      if (focus) { var f = host.querySelector(focus); if (f) f.focus(); }
    }
    bind(host, save, st, draw);
    draw();
    return host;
  }

  /* --- other screens ----------------------------------------------------------------------- */

  var cfg = { open: null, save: null };
  function configure(o) { Object.keys(o || {}).forEach(function (k) { cfg[k] = o[k]; }); }
  function canOpen() { return !!cfg.open; }
  /** Open a matchup (a's side) in League › Head-to-Head; f = { season, comp } (all-time combined by default). */
  function open(save, a, b, f) {
    if (!cfg.open || !a || !b || a === b) return;
    ensure(save);
    f = f || {};
    state.open = [a, b]; state.dSeason = f.season != null ? f.season : 'all'; state.dComp = f.comp || 'combined'; state.page = 0;
    if (window.HDLeagueUI && window.HDLeagueUI.showTab) window.HDLeagueUI.showTab(save, 'h2h');
    Array.prototype.forEach.call(document.querySelectorAll('dialog[open]'), function (d) { d.close(); });
    cfg.open();
  }

  function fullButton(a, b, text) {
    return canOpen() ? el('button', { class: 'hd-btn is-quiet h2h-full', type: 'button', 'data-h2h-full': a + '|' + b, text: text || 'View full head-to-head history' }) : null;
  }
  document.addEventListener('click', function (e) {
    var x = e.target.closest && e.target.closest('[data-h2h-full]');
    if (!x || !cfg.save) return;
    var sv = cfg.save(); if (!sv) return;
    var q = x.getAttribute('data-h2h-full').split('|');
    open(sv, q[0], q[1]);
  });

  window.HDHeadToHeadUI = { leagueView: leagueView, detailView: detailView, teamSection: teamSection, fullButton: fullButton, configure: configure, canOpen: canOpen, open: open, tone: tone, pctText: pctText };
})();
