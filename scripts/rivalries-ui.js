/* ==========================================================================
   HOOPS DYNASTY — rivalries UI (model: scripts/rivalries.js, HDRivalries)

   HDRivalriesUI.leagueView(save, ctx) -> [node]   League › Rivalries sub-tab
     Filters: Franchises / Players; Active, Developing, Established, Heated,
     Historic, Dormant or everything on record. A sortable table (intensity by
     default) with intensity bars, class, peak, establishment season, all-time
     and current-season head-to-head, postseason series, last and next meeting.
     Each rivalry opens its detail: header, intensity, facts, postseason series,
     head-to-head (players: per-game averages, Compare Players) and the timeline
     of recorded events (games open their box score when it's kept).
   HDRivalriesUI.detail(save, id, opts) -> node    the same detail anywhere
   Other screens (PR2):
     configure({ save(), open() })   the shell: the live save and how to show League
     open(save, id)                  the rivalry's detail in League › Rivalries
     tag(save, g, { short })         "Heated rivalry" on schedule cards / calendar (active rivals)
     pregame(save, g, { link })      rivalry designation for a game: schedule game dialog,
                                     View Matchup header, Watch Live pregame
     matchupHistory(save, a, b)      View Matchup › History block
     teamSection(save, teamId)       Team History › Rivalries
     playerSection(ctx)              player profile › Rivals (Compare, history)
     [data-rv-view] / [data-rv-pcompare] links are handled by one document listener.
   Everything shown comes from the stored rivalry records and the schedule;
   missing values show "—".
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function M() { return window.HDRivalries; }
  function Sn() { return window.HDSeason; }

  var state = null;
  var STATUS = [['active', 'Active'], ['developing', 'Developing'], ['established', 'Established'], ['heated', 'Heated'], ['historic', 'Historic'], ['dormant', 'Dormant'], ['all', 'All on record']];
  var KIND_LABEL = { game: 'Game', series: 'Series', movement: 'Trade', duel: 'Duel', clutch: 'Game-winner', confront: 'Confrontation', award: 'Award race', seed: 'League Rules', level: 'Milestone', dormant: 'Dormant', reignited: 'Reignited', streak: 'Streak' };

  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function playerOf(save, id) {
    var lists = [save.players || [], save.freeAgents || [], save.retiredPlayers || []];
    for (var l = 0; l < lists.length; l++) for (var i = 0; i < lists[l].length; i++) if (lists[l][i].id === id) return lists[l][i];
    return null;
  }
  function pname(p) { return p ? [p.firstName, p.lastName].filter(Boolean).join(' ') : 'Former player'; }
  function date(iso) { return iso ? Sn().formatDate(iso, 'medium') : '—'; }
  function seasonLabel(Y) { return Y != null ? Sn().label(Y) : '—'; }
  function rec2(a, b) { return a == null ? '—' : a + '–' + b; }

  /* --- small pieces -------------------------------------------------------------- */

  function chip(cls, status) {
    var id = status === 'dormant' ? 'dormant' : status === 'teammates' ? 'teammates' : status === 'retired' ? 'retired' : cls.id;
    var text = status === 'dormant' ? 'Dormant' : status === 'teammates' ? 'Teammates' : status === 'retired' ? 'Retired' : cls.label;
    return el('span', { class: 'rv-chip is-' + id, text: text });
  }
  function bar(v, cls) {
    return el('span', { class: 'rv-bar', role: 'img', 'aria-label': 'Intensity ' + Math.round(v) + ' of 100' }, [
      el('span', { class: 'rv-bar-track' }, [el('span', { class: 'rv-bar-fill is-' + cls.id, style: { width: Math.max(2, Math.min(100, v)) + '%' } })]),
      el('span', { class: 'rv-bar-num', text: String(Math.round(v)) })
    ]);
  }
  function teamTag(save, id, opts) {
    var t = teamOf(save, id);
    return el('span', { class: 'rv-who' }, [
      t && t.logo ? el('img', { class: 'rv-logo' + (opts && opts.big ? ' is-big' : ''), src: t.logo, alt: '', width: 28, height: 28, loading: 'lazy' }) : null,
      el('span', { class: 'rv-name', text: t ? (opts && opts.full ? t.fullName : t.city || t.fullName) : 'Former franchise' })
    ]);
  }
  function playerTag(save, id, opts) {
    var p = playerOf(save, id), t = p && p.teamId ? teamOf(save, p.teamId) : null;
    return el('span', { class: 'rv-who' }, [
      p && p.portrait ? dom.portrait(p.portrait, { className: 'rv-portrait' + (opts && opts.big ? ' is-big' : '') }) : null,
      el('span', { class: 'rv-who-text' }, [
        p && !(opts && opts.plain) ? el('button', { class: 'rv-link', type: 'button', 'data-player-id': id, 'aria-haspopup': 'dialog', text: pname(p) }) : el('span', { class: 'rv-name', text: pname(p) }),
        opts && opts.team ? el('span', { class: 'rv-muted', text: t ? t.abbreviation || t.city : (p && (save.retiredPlayers || []).indexOf(p) !== -1 ? 'Retired' : 'Free agent') }) : null
      ])
    ]);
  }
  function who(save, r, id, opts) { return r.type === 'team' ? teamTag(save, id, opts) : playerTag(save, id, opts); }
  function pairLabel(save, r) {
    return r.ids.map(function (id) { return r.type === 'team' ? ((teamOf(save, id) || {}).city || 'Former franchise') : pname(playerOf(save, id)); }).join(' vs ');
  }
  function lastMeeting(save, r) {
    var h = r.h2h;
    if (r.type === 'team') return h && h.last ? date(h.last.d) + ' · ' + ((teamOf(save, h.last.w) || {}).abbreviation || '') + ' ' + h.last.sc.replace('-', '–') : '—';
    var e = r.events.filter(function (x) { return x.g || x.s; }).slice(-1)[0];
    return e ? date(e.d) : '—';
  }
  function nextMeeting(save, r) {
    var g = M().nextMeeting(save, r);
    return g ? date(g.date) + ' · ' + ((teamOf(save, g.awayId) || {}).abbreviation || '') + ' at ' + ((teamOf(save, g.homeId) || {}).abbreviation || '') : '—';
  }
  function curRecord(save, r) {
    var h = r.h2h;
    if (!h || !h.cur || h.cur.Y !== save.calendar.seasonYear) return r.type === 'team' ? '0–0' : '—';
    return (h.cur.reg[0] + h.cur.post[0]) + '–' + (h.cur.reg[1] + h.cur.post[1]);
  }

  /* --- League › Rivalries --------------------------------------------------------- */

  function leagueView(save, ctx) {
    if (!state || state.saveId !== save.id) state = { saveId: save.id, type: 'team', status: 'active', sort: { key: 'int', dir: 'desc' }, open: null };
    var host = el('div', { class: 'rv-root' });
    function draw(focus) {
      host.textContent = '';
      if (state.open && M().get(save, state.open)) {
        host.appendChild(el('button', { class: 'hd-btn is-quiet rv-back', type: 'button', 'data-rv-back': '', text: '‹ All rivalries' }));
        host.appendChild(detail(save, state.open, { ctx: ctx }));
      } else host.appendChild(listPanel(save));
      if (focus) { var f = host.querySelector(focus); if (f) f.focus(); }
    }
    host.addEventListener('click', function (e) {
      var x;
      if ((x = e.target.closest('[data-rv-open]'))) { state.open = x.getAttribute('data-rv-open'); draw('.rv-back'); host.scrollIntoView({ block: 'start' }); return; }
      if (e.target.closest('[data-rv-back]')) { var was = state.open; state.open = null; draw('[data-rv-open="' + was + '"]'); return; }
      if ((x = e.target.closest('[data-rv-sort]'))) {
        var k = x.getAttribute('data-rv-sort');
        state.sort = state.sort.key === k ? { key: k, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: k === 'name' ? 'asc' : 'desc' };
        draw('[data-rv-sort="' + k + '"]');
        return;
      }
      handleCommon(save, ctx, e);
    });
    host.addEventListener('change', function (e) {
      var t = e.target;
      if (t.hasAttribute('data-rv-type')) { state.type = t.value; draw('[name="rv-type"]:checked'); }
      if (t.hasAttribute('data-rv-status')) { state.status = t.value; draw('#rv-status'); }
    });
    draw();
    return [host];
  }

  // links shared by every rivalry view: games, teams, Compare Players
  function handleCommon(save, ctx, e) {
    var x;
    if ((x = e.target.closest('[data-rv-game]'))) { if (window.HDScheduleUI && window.HDScheduleUI.openGame) window.HDScheduleUI.openGame(save, x.getAttribute('data-rv-game'), null); return true; }
    if ((x = e.target.closest('[data-rv-compare]'))) {
      var ids = x.getAttribute('data-rv-compare').split('|');
      if (window.HDPlayerCompareUI) window.HDPlayerCompareUI.compareWith(save, ids[0], ids[1]);
      return true;
    }
    if ((x = e.target.closest('[data-rv-team]'))) {
      if (window.HDTeamHistoryUI && window.HDTeamHistoryUI.showTeam) window.HDTeamHistoryUI.showTeam(save, x.getAttribute('data-rv-team'), null);
      if (ctx && ctx.go) ctx.go('team-history');
      return true;
    }
    return false;
  }

  function listPanel(save) {
    var set = M().settings(save), rows = M().list(save, { type: state.type, status: state.status });
    var panel = el('section', { class: 'hd-panel lg-panel rv-panel', 'aria-labelledby': 'rv-list-h' });
    panel.appendChild(el('div', { class: 'lg-panel-head' }, [el('h2', { class: 'hd-eyebrow lg-h', id: 'rv-list-h', text: 'Rivalries' })]));
    panel.appendChild(el('div', { class: 'lg-tools rv-tools' }, [
      el('div', { class: 'hd-segmented', role: 'radiogroup', 'aria-label': 'Rivalry type' }, [['team', 'Franchises'], ['player', 'Players']].map(function (o) {
        return el('label', null, [el('input', { type: 'radio', name: 'rv-type', value: o[0], checked: state.type === o[0], 'data-rv-type': '' }), el('span', { text: o[1] })]);
      })),
      el('label', { class: 'hd-visually-hidden', for: 'rv-status', text: 'Status' }),
      el('div', { class: 'hd-select-wrap lg-select' }, [el('select', { class: 'hd-select', id: 'rv-status', 'data-rv-status': '' }, STATUS.map(function (o) {
        return el('option', { value: o[0], selected: state.status === o[0], text: o[1] });
      }))])
    ]));
    if (!set.on) panel.appendChild(el('p', { class: 'lg-note', text: 'Rivalry tracking is off (Settings › League Rules). Rivalries on record are shown as they stood.' }));
    else if (state.type === 'team' && !set.teams) panel.appendChild(el('p', { class: 'lg-note', text: 'Franchise rivalries are off in League Rules.' }));
    else if (state.type === 'player' && !set.players) panel.appendChild(el('p', { class: 'lg-note', text: 'Player rivalries are off in League Rules.' }));
    if (!rows.length) {
      panel.appendChild(el('p', { class: 'lg-empty', text: state.status === 'active' || state.status === 'all'
        ? 'No ' + (state.type === 'team' ? 'franchise' : 'player') + ' rivalries yet. They build from close games, overtimes, comebacks, playoff series and confrontations, and fade without them.'
        : 'No rivalries match this filter.' }));
      return panel;
    }
    var team = state.type === 'team';
    var cols = [
      ['name', 'Rivalry', 'The two ' + (team ? 'franchises' : 'players'), function (x) { return pairLabel(save, x.rec); }],
      ['int', 'Intensity', 'Current intensity (0–100)', function (x) { return x.intensity; }],
      ['cls', 'Class', 'Classification', function (x) { return x.status === 'active' ? x.intensity : -1; }],
      ['peak', 'Peak', 'Highest intensity ever', function (x) { return x.rec.peak; }],
      ['since', 'Since', 'Season the rivalry was established (first reached 20)', function (x) { return x.rec.establishedSeason; }],
      ['all', 'All-time', team ? 'All-time head-to-head, regular season and postseason (first team listed first)' : 'Head-to-head team record in games both played (first player listed first)', function (x) { var h = x.rec.h2h; return h ? (team ? h.reg[0] + h.post[0] + h.reg[1] + h.post[1] : h.g) : null; }],
      ['cur', 'This season', 'This season’s head-to-head', null],
      ['ser', 'Series', 'Postseason series won (first listed first)', function (x) { var h = x.rec.h2h; return h ? h.series[0] + h.series[1] : null; }],
      ['last', team ? 'Last meeting' : 'Last encounter', team ? 'Most recent game between them' : 'Most recent recorded encounter', function (x) { var h = x.rec.h2h; return team ? (h && h.last ? h.last.d : null) : x.rec.last; }]
    ];
    if (team) cols.push(['next', 'Next', 'Next scheduled meeting this season', null]);
    var col = cols.filter(function (c) { return c[0] === state.sort.key; })[0] || cols[1], sign = state.sort.dir === 'asc' ? 1 : -1;
    var sorted = rows.slice().sort(function (a, b) {
      var x = col[3] ? col[3](a) : null, y = col[3] ? col[3](b) : null;
      if (x == null && y == null) return b.intensity - a.intensity; if (x == null) return 1; if (y == null) return -1;
      return sign * (typeof x === 'string' ? x.localeCompare(y) : x - y) || b.intensity - a.intensity;
    });
    function cell(x, c) {
      var r = x.rec, h = r.h2h;
      switch (c) {
        case 'name': return el('button', { class: 'rv-pair', type: 'button', 'data-rv-open': r.id, title: 'Open the rivalry history' }, [
          who(save, r, r.ids[0], { plain: true }), el('span', { class: 'rv-vs', text: 'vs' }), who(save, r, r.ids[1], { plain: true })
        ]);
        case 'int': return bar(x.intensity, x.cls);
        case 'cls': return chip(x.cls, x.status);
        case 'peak': return String(Math.round(r.peak));
        case 'since': return seasonLabel(r.establishedSeason);
        case 'all': return h ? (team ? rec2(h.reg[0] + h.post[0], h.reg[1] + h.post[1]) : rec2(h.w[0], h.w[1])) : '—';
        case 'cur': return team ? curRecord(save, r) : '—';
        case 'ser': return h ? rec2(h.series[0], h.series[1]) : '—';
        case 'last': return lastMeeting(save, r);
        case 'next': return nextMeeting(save, r);
      }
      return '—';
    }
    panel.appendChild(el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'Rivalries (scrolls sideways)' }, [
      el('table', { class: 'cs-table lg-table rv-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Rivalries, ' + (team ? 'franchises' : 'players') }),
        el('thead', null, [el('tr', null, cols.map(function (c, i) {
          var on = c[0] === state.sort.key;
          return el('th', { scope: 'col', class: 'cs-th' + (i === 0 || c[0] === 'last' || c[0] === 'next' ? ' is-text' : '') + (i === 0 ? ' cs-sticky' : ''), 'aria-sort': on ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : null }, [
            c[3] ? el('button', { class: 'cs-sort', type: 'button', 'data-rv-sort': c[0], title: c[2] + ' (sort)' }, [el('abbr', { title: c[2], text: c[1] })]) : el('abbr', { title: c[2], text: c[1] })
          ]);
        }))]),
        el('tbody', null, sorted.map(function (x) {
          var mine = save.userTeamId && x.rec.type === 'team' && x.rec.ids.indexOf(save.userTeamId) !== -1;
          return el('tr', { class: 'cs-row' + (mine ? ' is-current' : '') }, cols.map(function (c, i) {
            var v = cell(x, c[0]), node = typeof v === 'string' ? null : v;
            return el(i === 0 ? 'th' : 'td', { scope: i === 0 ? 'row' : null, class: (i === 0 || c[0] === 'last' || c[0] === 'next' ? 'is-text' : '') + (i === 0 ? ' cs-sticky' : ''), text: node ? null : v }, node ? [node] : null);
          }));
        }))
      ])
    ]));
    panel.appendChild(el('p', { class: 'lg-legend', text: 'Intensity grows from recorded events and cools each season without them. ' +
      (team ? 'Records list the first franchise first.' : 'Records list the first player first: team wins in games both played.') }));
    return panel;
  }

  /* --- detail ------------------------------------------------------------------------- */

  function detail(save, id, opts) {
    opts = opts || {};
    var r = M().get(save, id);
    if (!r) return el('p', { class: 'lg-empty', text: 'This rivalry isn’t on record.' });
    var v = M().intensity(save, r), cls = M().classify(v), st = M().status(save, r), team = r.type === 'team', h = r.h2h;
    var wrap = el('div', { class: 'rv-detail' });
    // header
    wrap.appendChild(el('section', { class: 'hd-panel rv-head is-' + (st === 'active' ? cls.id : st), 'aria-labelledby': 'rv-head-h' }, [
      el('h2', { class: 'hd-visually-hidden', id: 'rv-head-h', text: pairLabel(save, r) + ' rivalry' }),
      el('div', { class: 'rv-head-pair' }, [who(save, r, r.ids[0], { big: true, full: true, team: true }), el('span', { class: 'rv-vs is-big', text: 'vs' }), who(save, r, r.ids[1], { big: true, full: true, team: true })]),
      el('div', { class: 'rv-head-meta' }, [chip(cls, st), bar(v, cls),
        st === 'dormant' ? el('span', { class: 'rv-muted', text: 'Formerly ' + M().classify(r.peak).label + ' (peak ' + Math.round(r.peak) + ')' }) : null,
        st === 'teammates' ? el('span', { class: 'rv-muted', text: 'Now teammates: the rivalry is on hold' }) : null,
        st === 'retired' ? el('span', { class: 'rv-muted', text: 'One of them has retired: the rivalry is history' }) : null]),
      r.type === 'player' ? el('div', { class: 'rv-head-actions' }, [el('button', { class: 'hd-btn', type: 'button', 'data-rv-compare': r.ids.join('|'), text: 'Compare Players' })]) : null
    ]));
    // facts
    var facts = [
      ['Peak', Math.round(r.peak) + (r.peakDate ? ' · ' + date(r.peakDate) : '')],
      ['Established', r.established ? seasonLabel(r.establishedSeason) + ' · ' + date(r.established) : 'Not yet'],
      ['Last meaningful encounter', date(r.last)]
    ];
    if (team && h) {
      var A = (teamOf(save, r.ids[0]) || {}).abbreviation || 'A', B = (teamOf(save, r.ids[1]) || {}).abbreviation || 'B';
      var streak = h.streak ? ((teamOf(save, r.ids[h.streak[0]]) || {}).abbreviation || '') + ' ' + h.streak[1] : '—';
      facts = facts.concat([
        ['Regular season (' + A + '–' + B + ')', rec2(h.reg[0], h.reg[1])],
        ['Postseason games', rec2(h.post[0], h.post[1])],
        ['Postseason series', rec2(h.series[0], h.series[1])],
        ['Finals', h.finals[0] + h.finals[1] ? rec2(h.finals[0], h.finals[1]) : '—'],
        ['This season', curRecord(save, r)],
        ['Current streak', streak],
        ['Longest streaks', A + ' ' + h.best[0] + ' · ' + B + ' ' + h.best[1]],
        ['Largest wins', [0, 1].map(function (s) { var b = h.big[s]; return (s ? B : A) + ' ' + (b ? '+' + b.m : '—'); }).join(' · ')],
        ['Next meeting', nextMeeting(save, r)]
      ]);
    } else if (team) facts.push(['Head-to-head', 'No games on record']);
    if (!team && h) facts = facts.concat([['Games against each other', String(h.g)], ['Team record (first listed first)', rec2(h.w[0], h.w[1])], ['Playoff series', rec2(h.series[0], h.series[1])]]);
    if (team && r.base && M().settings(save).geo) facts.push(['Foundation', '+' + r.base + ' (' + Object.keys(r.why || {}).map(function (k) { return { metro: 'same market', near: 'neighbors', region: 'same region', division: 'division', conference: 'conference' }[k]; }).join(', ') + ')']);
    wrap.appendChild(el('section', { class: 'hd-panel lg-panel', 'aria-labelledby': 'rv-facts-h' }, [
      el('h3', { class: 'hd-eyebrow lg-h', id: 'rv-facts-h', text: 'Head to head' }),
      el('dl', { class: 'lg-stats rv-facts' }, facts.map(function (f) { return el('div', { class: 'lg-stat' }, [el('dt', { text: f[0] }), el('dd', { text: f[1] })]); }))
    ]));
    if (team && h) {
      var big = [0, 1].filter(function (s) { return h.big[s]; });
      if (big.length) wrap.lastChild.appendChild(el('ul', { class: 'rv-list' }, big.map(function (s) {
        var bg = h.big[s], t = teamOf(save, r.ids[s]);
        return el('li', null, [el('span', { class: 'rv-muted', text: 'Largest ' + (t ? t.abbreviation || t.city : 'win') + ' win: ' }), gameLink(save, bg.g, date(bg.d) + ' · ' + seasonLabel(bg.Y) + ' · ' + bg.sc.replace('-', '–'))]);
      })));
    }
    // player head-to-head averages
    if (!team && h) wrap.appendChild(playerH2H(save, r));
    // series
    var ser = M().seriesHistory(save, r);
    wrap.appendChild(el('section', { class: 'hd-panel lg-panel', 'aria-labelledby': 'rv-ser-h' }, [
      el('h3', { class: 'hd-eyebrow lg-h', id: 'rv-ser-h', text: 'Postseason series' }),
      ser.length ? el('ul', { class: 'rv-list' }, ser.map(function (e) {
        return el('li', null, [el('span', { class: 'rv-date', text: seasonLabel(e.Y) }), el('span', { text: M().describe(save, r, e) })]);
      })) : el('p', { class: 'lg-empty', text: 'No postseason series between them on record.' })
    ]));
    // timeline
    var evs = r.events.slice().reverse();
    wrap.appendChild(el('section', { class: 'hd-panel lg-panel', 'aria-labelledby': 'rv-tl-h' }, [
      el('h3', { class: 'hd-eyebrow lg-h', id: 'rv-tl-h', text: 'Timeline' }),
      evs.length ? el('ol', { class: 'rv-timeline' }, evs.map(function (e) {
        return el('li', { class: 'rv-ev is-' + e.k }, [
          el('span', { class: 'rv-date', text: date(e.d) }),
          el('span', { class: 'rv-kind', text: KIND_LABEL[e.k] || e.k }),
          el('span', { class: 'rv-ev-text' }, [document.createTextNode(M().describe(save, r, e)), e.g && hasBox(save, e.g) ? el('button', { class: 'rv-link rv-box', type: 'button', 'data-rv-game': e.g, text: 'Box score' }) : null]),
          e.dv ? el('span', { class: 'rv-dv', title: 'Intensity change', text: '+' + e.dv.toFixed(1) }) : el('span', { class: 'rv-dv is-none' })
        ]);
      })) : el('p', { class: 'lg-empty', text: 'No notable events recorded yet.' }),
      el('p', { class: 'lg-note', text: (save.rivalries && save.rivalries.since ? 'Tracked since ' + date(save.rivalries.since) + '. ' : '') +
        ((save.rivalries && save.rivalries.backfilled && save.rivalries.backfilled.length) ? 'Earlier seasons were rebuilt from stored results (scores, overtimes, series and kept box scores only). ' : '') +
        'Minor events drop off the timeline over time; series and milestones stay.' })
    ]));
    if (!opts.ctx || !opts.listen) return wrap;
    wrap.addEventListener('click', function (e) { handleCommon(save, opts.ctx, e); });
    return wrap;
  }
  function hasBox(save, gid) { return !!(save.gameLog && save.gameLog.games && save.gameLog.games[gid]); }
  function gameLink(save, gid, text) { return hasBox(save, gid) ? el('button', { class: 'rv-link', type: 'button', 'data-rv-game': gid, text: text }) : el('span', { text: text }); }

  function playerH2H(save, r) {
    var h = r.h2h, rows = [['reg', 'Regular season'], ['post', 'Postseason']].filter(function (x) { return h[x[0]].g > 0; });
    var names = r.ids.map(function (id) { return pname(playerOf(save, id)); });
    function avg(t, k, g) { return g ? (t[k] / g).toFixed(1) : '—'; }
    var sec = el('section', { class: 'hd-panel lg-panel', 'aria-labelledby': 'rv-ph-h' }, [el('h3', { class: 'hd-eyebrow lg-h', id: 'rv-ph-h', text: 'Head-to-head averages' })]);
    if (!rows.length) { sec.appendChild(el('p', { class: 'lg-empty', text: 'No games against each other in the kept box scores.' })); return sec; }
    sec.appendChild(el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'Head-to-head averages (scrolls sideways)' }, [
      el('table', { class: 'cs-table lg-table' }, [
        el('thead', null, [el('tr', null, ['Games', 'Player', 'W–L', 'MPG', 'PPG', 'RPG', 'APG'].map(function (c, i) { return el('th', { scope: 'col', class: 'cs-th' + (i < 2 ? ' is-text' : ''), text: c }); }))]),
        el('tbody', null, [].concat.apply([], rows.map(function (x) {
          var sp = h[x[0]];
          return [0, 1].map(function (s) {
            var t = s ? sp.b : sp.a;
            return el('tr', { class: 'cs-row' }, [
              el('th', { scope: 'row', class: 'is-text', text: s ? '' : x[1] + ' (' + sp.g + ')' }), el('td', { class: 'is-text', text: names[s] }),
              el('td', { text: rec2(sp.w[s], sp.w[1 - s]) }), el('td', { text: avg(t, 'mp', sp.g) }), el('td', { text: avg(t, 'pts', sp.g) }), el('td', { text: avg(t, 'trb', sp.g) }), el('td', { text: avg(t, 'ast', sp.g) })
            ]);
          });
        })))
      ])
    ]));
    sec.appendChild(el('p', { class: 'lg-note', text: 'Games both played on opposing teams' + (h.from ? ', from ' + date(h.from) : '') + '. Box scores are kept for the current and previous season league-wide; older meetings aren’t on record. Being in the same game doesn’t mean they guarded each other.' }));
    return sec;
  }

  /* --- other screens ------------------------------------------------------------ */

  // The shell supplies the live save and how to reach League › Rivalries (scripts/game-shell.js)
  var cfg = { save: null, open: null };
  function configure(o) { Object.keys(o || {}).forEach(function (k) { cfg[k] = o[k]; }); }
  function canOpen() { return !!cfg.open; }
  /** Open a rivalry's detail in League › Rivalries */
  function open(save, id) {
    var r = M().get(save, id);
    if (!r || !cfg.open) return;
    if (!state || state.saveId !== save.id) state = { saveId: save.id, type: r.type, status: 'all', sort: { key: 'int', dir: 'desc' }, open: id };
    else { state.type = r.type; state.open = id; }
    if (window.HDLeagueUI && window.HDLeagueUI.showTab) window.HDLeagueUI.showTab(save, 'rivalries');
    Array.prototype.forEach.call(document.querySelectorAll('dialog.sc-game-dialog[open]'), function (d) { d.close(); });
    cfg.open();
  }
  function viewBtn(id, text) {
    return canOpen() ? el('button', { class: 'hd-btn is-quiet rv-view', type: 'button', 'data-rv-view': id, text: text || 'Rivalry history' }) : null;
  }
  function active(m) { return m && m.status === 'active' && m.cls.id !== 'none'; }

  /** A small "Heated rivalry" tag for a game between active rivals (schedule cards, calendar), else null */
  function tag(save, g, opts) {
    var m = M().forGame(save, g);
    if (!active(m)) return null;
    var label = m.cls.label + ' rivalry';
    return el('span', { class: 'rv-tag is-' + m.cls.id, title: label + ' · intensity ' + Math.round(m.intensity), text: opts && opts.short ? 'Rival' : label });
  }

  // "All-time ATL 12–17 · Series 2–1 · Last met May 13, 2029" from one side's view
  function teamFacts(save, r, sideId) {
    var h = r.h2h, out = [];
    if (!h) return '';
    var i = r.ids.indexOf(sideId), j = 1 - i, me = (teamOf(save, sideId) || {}).abbreviation || '';
    out.push('All-time ' + me + ' ' + (h.reg[i] + h.post[i]) + '–' + (h.reg[j] + h.post[j]));
    if (h.series[0] + h.series[1]) out.push('Playoff series ' + h.series[i] + '–' + h.series[j]);
    if (h.cur && h.cur.Y === save.calendar.seasonYear && (h.cur.reg[0] + h.cur.reg[1] + h.cur.post[0] + h.cur.post[1])) out.push('This season ' + (h.cur.reg[i] + h.cur.post[i]) + '–' + (h.cur.reg[j] + h.cur.post[j]));
    if (h.last) out.push('Last met ' + date(h.last.d));
    return out.join(' · ');
  }
  // the latest meaningful event of this season or last (older ones live in the rivalry's history)
  function latestEvent(save, r) {
    var Y = save.calendar.seasonYear;
    return r.events.filter(function (e) { return (e.k === 'game' || e.k === 'series' || e.k === 'movement' || e.k === 'reignited') && e.Y >= Y - 1; }).slice(-1)[0] || null;
  }

  /**
   * Pregame designation for a game (schedule game dialog, View Matchup header, Watch Live
   * pregame): the franchise rivalry (active or dormant) and active player rivalries between
   * the two rosters; null when there is neither. opts: { link } adds Rivalry history.
   */
  function pregame(save, g, opts) {
    opts = opts || {};
    var m = M().forGame(save, g), shown = m && (m.status === 'active' || m.status === 'dormant');
    var players = M().playerMatchups ? M().playerMatchups(save, g.awayId, g.homeId).slice(0, 3) : [];
    if (!shown && !players.length) return null;
    var kids = [];
    if (shown) {
      var r = m.rec, ev = latestEvent(save, r);
      kids.push(el('div', { class: 'rv-pre-top' }, [
        el('span', { class: 'rv-pre-label', text: m.status === 'dormant' ? 'Dormant rivalry' : 'Rivalry game' }),
        chip(m.cls, m.status), bar(m.intensity, m.cls),
        m.status === 'dormant' ? el('span', { class: 'rv-muted', text: 'Peak ' + Math.round(r.peak) + ' (' + M().classify(r.peak).label + ')' }) : null
      ]));
      var f = teamFacts(save, r, g.awayId);
      if (f) kids.push(el('p', { class: 'rv-pre-facts', text: f }));
      if (ev) kids.push(el('p', { class: 'rv-pre-last' }, [el('span', { class: 'rv-muted', text: 'Latest: ' }), document.createTextNode(M().describe(save, r, ev) + ' (' + date(ev.d) + ')')]));
    }
    if (players.length) kids.push(el('div', { class: 'rv-pre-players' }, [el('span', { class: 'rv-muted', text: 'Player rivalries: ' })].concat(players.map(function (x) {
      return el('span', { class: 'rv-pre-pair' }, [el('span', { text: pname(playerOf(save, x.rec.ids[0])) + ' vs ' + pname(playerOf(save, x.rec.ids[1])) + ' ' }), chip(x.cls, x.status)]);
    }))));
    if (opts.link && shown) { var vb = viewBtn(m.rec.id); if (vb) kids.push(el('div', { class: 'rv-pre-actions' }, [vb])); }
    return el('section', { class: 'rv-pre is-' + (shown ? (m.status === 'active' ? m.cls.id : m.status) : 'players'), 'aria-label': 'Rivalry' }, kids);
  }

  /** View Matchup › History: the rivalry between two franchises (facts, recent events), or null */
  function matchupHistory(save, a, b) {
    var r = M().between(save, a, b), st = M().status(save, r);
    if (!r || st === 'none') return null;
    var v = M().intensity(save, r), cls = M().classify(v);
    var evs = r.events.filter(function (e) { return e.k !== 'level'; }).slice(-5).reverse();
    return el('div', { class: 'rv-mh' }, [
      el('div', { class: 'rv-pre-top' }, [chip(cls, st), bar(v, cls), el('span', { class: 'rv-muted', text: 'Peak ' + Math.round(r.peak) + (r.established ? ' · established ' + seasonLabel(r.establishedSeason) : '') })]),
      el('p', { class: 'rv-pre-facts', text: teamFacts(save, r, a) }),
      evs.length ? el('ol', { class: 'rv-list' }, evs.map(function (e) {
        return el('li', null, [el('span', { class: 'rv-date', text: date(e.d) }), el('span', { text: M().describe(save, r, e) }),
          e.g && hasBox(save, e.g) ? el('button', { class: 'rv-link rv-box', type: 'button', 'data-tm-game': e.g, text: 'Box score' }) : null]);
      })) : null,
      viewBtn(r.id, 'Full rivalry history')
    ]);
  }

  function miniTable(caption, cols, rows) {
    return el('div', { class: 'cs-scroll rv-mini-scroll' }, [el('table', { class: 'cs-table rv-mini' }, [
      el('caption', { class: 'hd-visually-hidden', text: caption }),
      el('thead', null, [el('tr', null, cols.map(function (c, i) { return el('th', { scope: 'col', class: 'cs-th' + (c[2] ? ' is-text' : '') + (i === 0 ? ' cs-sticky' : ''), text: c[0] }); }))]),
      el('tbody', null, rows.map(function (x) {
        return el('tr', { class: 'cs-row' }, cols.map(function (c, i) {
          var v = c[1](x);
          return el(i === 0 ? 'th' : 'td', { scope: i === 0 ? 'row' : null, class: (c[2] ? 'is-text' : '') + (i === 0 ? ' cs-sticky' : '') }, [typeof v === 'string' ? document.createTextNode(v) : v]);
        }));
      }))
    ])]);
  }

  /** Team History: a franchise's rivalries (active, dormant), strongest first -> [nodes] */
  function teamSection(save, teamId) {
    var set = M().settings(save);
    if (!set.on || !set.teams) return [el('p', { class: 'th-empty', text: 'Franchise rivalries are off in League Rules.' })];
    var rows = M().forTeam(save, teamId);
    if (!rows.length) return [el('p', { class: 'th-empty', text: 'No rivalries on record yet. They build from close games, overtimes, comebacks, playoff series and confrontations.' })];
    var cols = [
      ['Rival', function (x) { return teamTag(save, x.opp); }, true],
      ['Intensity', function (x) { return bar(x.intensity, x.cls); }, true],
      ['Class', function (x) { return chip(x.cls, x.status); }, true],
      ['Peak', function (x) { return String(Math.round(x.rec.peak)); }],
      ['Since', function (x) { return x.rec.established ? seasonLabel(x.rec.establishedSeason) : '—'; }],
      ['All-time', function (x) { var h = x.rec.h2h, i = x.rec.ids.indexOf(teamId); return h ? (h.reg[i] + h.post[i]) + '–' + (h.reg[1 - i] + h.post[1 - i]) : '—'; }],
      ['Series', function (x) { var h = x.rec.h2h, i = x.rec.ids.indexOf(teamId); return h && h.series[0] + h.series[1] ? h.series[i] + '–' + h.series[1 - i] : '—'; }],
      ['Last meeting', function (x) { return lastMeeting(save, x.rec); }, true],
      ['', function (x) { return viewBtn(x.rec.id, 'History') || ''; }, true]
    ];
    return [miniTable('Rivalries of this franchise', cols, rows),
      el('p', { class: 'th-legend', text: 'Records are from this franchise’s side. Intensity 0–100: Developing from 20, Established 40, Heated 60, Historic 80; a dormant rivalry keeps its history.' })];
  }

  /** Player profile: Rivals (player rivalries, active and kept), or null when there are none */
  function playerSection(ctx) {
    var save = ctx.save, p = ctx.player;
    if (!save.rivalries || !M()) return null;
    var rows = M().forPlayer(save, p.id);
    if (!rows.length) return null;
    var cmp = window.HDPlayerCompareUI && window.HDPlayerCompareUI.canOpen && window.HDPlayerCompareUI.canOpen();
    var cols = [
      ['Rival', function (x) { return playerTag(save, x.opp, { team: true }); }, true],
      ['Intensity', function (x) { return bar(x.intensity, x.cls); }, true],
      ['Class', function (x) { return chip(x.cls, x.status); }, true],
      ['Peak', function (x) { return String(Math.round(x.rec.peak)); }],
      ['Games', function (x) { return x.rec.h2h ? String(x.rec.h2h.g) : '—'; }],
      ['Team W–L', function (x) { var h = x.rec.h2h, i = x.rec.ids.indexOf(p.id); return h ? h.w[i] + '–' + h.w[1 - i] : '—'; }],
      ['Last encounter', function (x) { return date(x.rec.last); }, true],
      ['', function (x) {
        return el('span', { class: 'rv-acts' }, [cmp ? el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-rv-pcompare': p.id + '|' + x.opp, text: 'Compare' }) : null, viewBtn(x.rec.id, 'History')]);
      }, true]
    ];
    return el('section', { class: 'pp-section pp-rivals', 'aria-labelledby': 'pp-rv-title' }, [
      el('div', { class: 'cs-head' }, [el('h3', { class: 'hd-eyebrow pp-section-title', id: 'pp-rv-title', text: 'Rivals' })]),
      miniTable('Player rivalries', cols, rows),
      el('p', { class: 'rv-muted rv-pp-note', text: 'Built from head-to-head duels, game-winners, confrontations, playoff series and award races. Team W–L counts games against each other with box scores on record.' })
    ]);
  }

  // one listener for the links these pieces put on other screens
  document.addEventListener('click', function (e) {
    var x, save = cfg.save && cfg.save();
    if (!save || !e.target.closest) return;
    if ((x = e.target.closest('[data-rv-view]'))) { open(save, x.getAttribute('data-rv-view')); return; }
    if ((x = e.target.closest('[data-rv-pcompare]'))) {
      var ids = x.getAttribute('data-rv-pcompare').split('|');
      if (window.HDPlayerCompareUI) window.HDPlayerCompareUI.compareWith(save, ids[0], ids[1]);
    }
  });

  window.HDRivalriesUI = { leagueView: leagueView, detail: detail, chip: chip, bar: bar, handleCommon: handleCommon, KIND_LABEL: KIND_LABEL,
    configure: configure, canOpen: canOpen, open: open, tag: tag, pregame: pregame, matchupHistory: matchupHistory, teamSection: teamSection, playerSection: playerSection };
})();
