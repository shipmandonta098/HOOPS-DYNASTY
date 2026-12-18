/* ==========================================================================
   HOOPS DYNASTY — pregame matchup panels for Team Comparisons (scripts/team-matchup-ui.js,
   HDTeamMatchupUI). Model: scripts/team-matchup.js (HDTeamMatchup). Styles: styles/team-compare.css.
   Used by scripts/team-compare-ui.js:
     pregame(save, g, ctx)                 the pregame header of a scheduled game
     matchupTab(save, a, b, g, names)      written analysis, availability, leaders
     statsTab(save, a, b, filters, names)  stats comparison (filters, league ranks, edges) and
                                           ratings vs results
     historyTab(save, a, b, names)         recent form of both teams and the head-to-head
   Every number is the model's; anything missing shows "—". Nothing writes the save.
   Click hooks (delegated by the section): [data-tm-game] opens the game dialog,
   [data-tm-filter] / [data-tm-go] are handled by the section.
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
      el('button', { class: 'hd-btn is-quiet tm-pg-open', type: 'button', 'data-tm-game': g.id, text: 'Game details' })
    ]);
  }

  /* --- Matchup tab ----------------------------------------------------------------------------------- */

  var STATUS = { available: 'Available', 'day-to-day': 'Day-to-day', out: 'Out' };
  function availabilityCard(save, teamId, g, side, names) {
    var av = M().availability(save, teamId, g);
    var rest = av.rest ? (av.rest.days == null ? 'First game of the season' : av.rest.days + (av.rest.days === 1 ? ' day' : ' days') + ' of rest') +
      (av.rest.backToBack === 'second' ? ' · second night of a back-to-back' : av.rest.backToBack === 'first' ? ' · first night of a back-to-back' : '') +
      (av.rest.road > 1 ? ' · game ' + av.rest.road + ' of a road trip' : '') : 'No game set';
    var rows = av.rows.map(function (r) {
      var status = r.injury ? STATUS[r.status] + ': ' + r.injury.text.replace(/^(a|an) /, '') + ' (' + r.injury.label + (r.injury.seasonEnding ? '' : ', back ' + Sn().formatDate(r.injury.returnDate, 'medium')) + ')' : STATUS[r.status];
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
        el('thead', null, [el('tr', null, ['Player', 'Status', 'Energy today', 'Proj. min', 'Starts'].map(function (x, i) { return el('th', { scope: 'col', class: i === 3 ? 'tm-num' : '', text: x }); }))]),
        el('tbody', null, rows)
      ])])
    ]);
  }

  function leadersCard(save, teamId, side, names) {
    var L = M().leaders(save, teamId);
    return el('div', { class: 'tm-leaders is-' + side }, [
      el('h3', { class: 'tc-sw-title', text: names[side] }),
      L.rows.length ? el('dl', { class: 'tm-leader-list' }, L.rows.map(function (r) {
        return el('div', null, [el('dt', { text: r.label }), el('dd', null, r.player ? [player(r.player.id, r.player.name), el('span', { class: 'tm-num', text: ' ' + r.player.value })] : [el('span', { text: '—' })])]);
      })) : el('p', { class: 'tc-empty', text: 'No games played with this roster yet.' }),
      L.rows.length ? el('p', { class: 'tc-note', text: 'Per game with this team, ' + (L.type === 'playoffs' ? 'postseason' : 'regular season') + ', at least ' + L.minGames + ' games.' }) : null
    ]);
  }

  function matchupTab(save, a, b, g, names) {
    var notes = M().analysis(save, a, b, g);
    var list = notes.length ? el('ul', { class: 'tm-analysis' }, notes.map(function (n) {
      var side = n.teamId ? sideOf(n.teamId, a) : null;
      return el('li', { class: side ? 'is-' + side : 'is-neutral' }, [side ? dot(side) : el('span', { class: 'tm-neutral-dot', 'aria-hidden': 'true' }), el('span', { text: n.text })]);
    })) : el('p', { class: 'tc-empty', text: 'Nothing stands out yet: the notes appear once there are games and ratings to compare.' });
    return [
      block('Matchup analysis', 'Written from the numbers on this page: completed games, player ratings, form, rest, injuries and the schedule’s spread. The dot marks the team a note favours (an open dot: neither). These describe the matchup; they aren’t predictions.', [list]),
      block('Availability', g ? 'Injury status on game day; energy as of today (players recover overnight before the game). Projected minutes come from the game-ready rotation.' : 'Injury status and energy today. Projected minutes come from the game-ready rotation.', [
        el('div', { class: 'tm-pair' }, [availabilityCard(save, a, g, 'a', names), availabilityCard(save, b, g, 'b', names)])
      ]),
      block('Team leaders', null, [el('div', { class: 'tm-pair' }, [leadersCard(save, a, 'a', names), leadersCard(save, b, 'b', names)])])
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

  function statsTable(res, group, names) {
    var rows = res.rows.filter(function (r) { return r.group === group; }).map(function (r) {
      var edge = !r.better ? el('span', { class: 'tm-style', title: 'A style stat: higher isn’t better or worse', text: 'style' })
        : r.edge ? edgeTag(r.edge, names) : el('span', { class: 'tc-adv is-even', text: r.a == null || r.b == null ? '—' : 'Even' });
      return el('tr', null, [
        el('th', { scope: 'row', text: r.label + (r.better === -1 ? ' ↓' : '') }),
        el('td', { class: 'is-a tm-num' }, [el('strong', { text: fmt(r.a, r.fmt) }), el('span', { class: 'tc-rank', text: ordinal(r.rankA) })]),
        el('td', { class: 'is-b tm-num' }, [el('strong', { text: fmt(r.b, r.fmt) }), el('span', { class: 'tc-rank', text: ordinal(r.rankB) })]),
        el('td', { class: 'tm-num tm-lg', text: fmt(r.league, r.fmt) }),
        el('td', null, [edge])
      ]);
    });
    return el('div', { class: 'st-scroll tc-scroll' }, [el('table', { class: 'tc-table tm-table tm-stats' }, [
      el('caption', { class: 'tc-caption', text: group === 'advanced' ? 'Advanced' : 'Traditional (per game)' }),
      el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: 'Stat' }), el('th', { scope: 'col', class: 'is-a tm-num', text: names.aShort }),
        el('th', { scope: 'col', class: 'is-b tm-num', text: names.bShort }), el('th', { scope: 'col', class: 'tm-num', text: 'League' }), el('th', { scope: 'col', text: 'Edge' })])]),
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
                el('td', { text: x.stat + ' · ' + ordinal(x.statRank) }),
                el('td', { class: 'tm-verdict is-' + (x.verdict || 'none'), text: x.verdict ? VERDICT[x.verdict] : '—' })]);
            }))
          ])])
      ]);
    }
    return block('Ratings vs results', 'Each team-rating rank (players’ attributes, active rotation) next to the result it should drive, ranked in the same view. A gap of a third of the league or more is called out.', [
      el('div', { class: 'tm-pair' }, [card(a, 'a'), card(b, 'b')])
    ]);
  }

  function statsTab(save, a, b, f, names) {
    var res = M().stats(save, a, b, f);
    if (!res) return [el('p', { class: 'tc-empty', text: 'No statistics available.' })];
    f = res.filters;
    var s = res.sample;
    function sample(x, side) { return names[side + 'Short'] + ' ' + x.g + (x.g === 1 ? ' game' : ' games') + (x.g ? ' (' + x.w + '–' + x.l + ')' : '') + (x.missing ? ', ' + x.missing + ' without a box score' : ''); }
    var small = s.a.g < 5 || s.b.g < 5;
    var body = !s.a.g && !s.b.g ? [el('p', { class: 'tc-empty', text: 'No completed games in this view yet.' })]
      : [statsTable(res, 'traditional', names), statsTable(res, 'advanced', names)];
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
        ['Last 5', rec(f.last5)], ['Last 10', rec(f.last10)], ['Streak', streakText(f.streak)], ['Avg margin, last 10', fmt(f.margin10, 's1')],
        ['Net rating, last 10', fmt(f.net10, 's1')], ['Net rating, season', fmt(f.netSeason, 's1')]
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
    var since = h.allTime.since ? 'since ' + h.allTime.since + '–' + String(h.allTime.since + 1).slice(2) : '';
    function tally(t) { return t.g ? names.aShort + ' ' + t.w + '–' + t.l + ' (avg margin ' + fmt(t.margin, 's1') + ')' : 'No meetings'; }
    return [
      block('Recent form', 'This season, regular season and postseason, newest first. Open a game for its box score.', [
        el('div', { class: 'tm-pair' }, [formCard(save, a, 'a', names), formCard(save, b, 'b', names)])
      ]),
      block('Head-to-head', 'Every meeting the schedule holds' + (since ? ' (' + since + ')' : '') + '. Records are from ' + names.a + '’s side.', [
        el('dl', { class: 'tm-form-facts tm-h2h-facts' }, [
          ['This season', sr.g ? names.aShort + ' ' + sr.w + '–' + sr.l : 'Not played yet'],
          ['Regular season', tally(h.allTime.regular)],
          ['Postseason', tally(h.allTime.postseason)],
          ['Last meeting', h.last ? (h.last.win ? names.aShort : names.bShort) + ' won ' + Math.max(h.last.us, h.last.them) + '–' + Math.min(h.last.us, h.last.them) + ' · ' + Sn().formatDate(h.last.date, 'medium') : '—']
        ].map(function (x) { return el('div', null, [el('dt', { text: x[0] }), el('dd', { text: x[1] })]); })),
        el('h3', { class: 'tc-sw-sub', text: 'This season’s meetings' }), meetings,
        h.top.length ? el('h3', { class: 'tc-sw-sub', text: 'Best performances in this season’s meetings' }) : null,
        h.top.length ? el('ol', { class: 'tm-top' }, h.top.map(function (t) {
          var side = sideOf(t.teamId, a);
          return el('li', null, [dot(side), player(t.playerId, t.name), el('span', { class: 'tm-line', text: ' ' + t.pts + ' pts, ' + t.reb + ' reb, ' + t.ast + ' ast · ' + Sn().formatDate(t.date, 'medium') })]);
        })) : null
      ])
    ];
  }

  window.HDTeamMatchupUI = { pregame: pregame, matchupTab: matchupTab, statsTab: statsTab, historyTab: historyTab };
})();
