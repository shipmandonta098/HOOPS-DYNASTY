/* ==========================================================================
   HOOPS DYNASTY — Awards section (award races, final results, history)
   Shows what HDAwards (scripts/awards.js) stored: the latest snapshot of each
   race (top 10, movement since the previous snapshot) or the frozen final
   results, for the current or any past season. Opening the tab never
   recalculates anything. Award Settings edits save.awards.settings. The
   Weekly & Monthly Honors sub-tab is scripts/honors-ui.js.
   Styles: styles/awards.css.

   Commissioner Mode (on only): a bar under the toolbar (HDCommissionerUI.awardsBar)
   overrides the season's winners and All-League / All-Defensive / All-Rookie
   teams, Hall of Fame inductions and retired numbers.

   HDAwardsUI.render(container, save, ctx)   ctx: { replaceSave(next), openTeam }
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function wstar(kind, id, label, node) { var U = window.HDWatchListUI; return U ? U.withStar(kind, id, label, node) : node; }   // the Watch List star (watchlist-ui.js)
  function A() { return window.HDAwards; }
  function S() { return window.HDSeason; }
  var state = { year: null, sort: {}, tab: 'season' };

  function ident(save, Y, id) { return window.HDSchedule.identity(save, Y, id) || { fullName: id, abbreviation: '—', logo: '' }; }
  function f1(v) { return v == null ? '—' : v.toFixed(1); }
  function pct3(v) { return v == null ? '—' : (v < 1 ? v.toFixed(3).replace(/^0/, '') : v.toFixed(3)); }
  function signed(v, dig) { return v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(dig == null ? 1 : dig); }
  function money(v) { return v == null ? '—' : window.HDFinance.money(v); }

  // Stat columns per award: [key, label, title, format, better]
  var COLS = {
    MVP: [['pts', 'PTS', 'Points per game'], ['reb', 'REB', 'Rebounds per game'], ['ast', 'AST', 'Assists per game'], ['stl', 'STL', 'Steals per game'], ['blk', 'BLK', 'Blocks per game'],
      ['ts', 'TS%', 'True shooting percentage', 'pct'], ['per', 'PER', 'Player Efficiency Rating'], ['ws', 'WS', 'Win Shares'], ['bpm', 'BPM', 'Box Plus/Minus'], ['vorp', 'VORP', 'Value Over Replacement Player']],
    DPOY: [['stl', 'STL', 'Steals per game'], ['blk', 'BLK', 'Blocks per game'], ['drb', 'DRB', 'Defensive rebounds per game'], ['dws', 'DWS', 'Defensive Win Shares'],
      ['dbpm', 'DBPM', 'Defensive Box Plus/Minus'], ['onDef', 'DRtg On', 'Opponent points per 100 possessions with the player on the court', '1', 'low'], ['teamDef', 'Tm DRtg', 'Team defensive rating', '1', 'low']],
    SMOY: [['bench', 'Bench G', 'Games off the bench', 'int'], ['pts', 'PTS', 'Points per game'], ['reb', 'REB', 'Rebounds per game'], ['ast', 'AST', 'Assists per game'],
      ['ts', 'TS%', 'True shooting percentage', 'pct'], ['per', 'PER', 'Player Efficiency Rating'], ['ws', 'WS', 'Win Shares'], ['bpm', 'BPM', 'Box Plus/Minus']],
    ROY: [['pts', 'PTS', 'Points per game'], ['reb', 'REB', 'Rebounds per game'], ['ast', 'AST', 'Assists per game'], ['stl', 'STL', 'Steals per game'], ['blk', 'BLK', 'Blocks per game'],
      ['ts', 'TS%', 'True shooting percentage', 'pct'], ['per', 'PER', 'Player Efficiency Rating'], ['ws', 'WS', 'Win Shares'], ['bpm', 'BPM', 'Box Plus/Minus']],
    MIP: [['pts', 'PTS', 'Points per game'], ['dPts', '+/− PTS', 'Change in points per game from last season', 'd'], ['reb', 'REB', 'Rebounds per game'], ['dReb', '+/− REB', 'Change in rebounds per game', 'd'],
      ['ast', 'AST', 'Assists per game'], ['dAst', '+/− AST', 'Change in assists per game', 'd'], ['ts', 'TS%', 'True shooting percentage', 'pct'], ['dTs', '+/− TS%', 'Change in true shooting percentage', 'dpct'],
      ['per', 'PER', 'Player Efficiency Rating'], ['dPer', '+/− PER', 'Change in PER', 'd'], ['bpm', 'BPM', 'Box Plus/Minus'], ['dBpm', '+/− BPM', 'Change in BPM', 'd'], ['dMpg', '+/− MPG', 'Change in minutes per game', 'd']],
    COTY: [['winPct', 'Win%', 'Winning percentage under this coach', 'pct'], ['expWins', 'Exp W', 'Preseason expected wins (roster-strength projection)', 'int'],
      ['projWins', 'Proj W', 'Wins at this pace over the full season (final: actual wins)', 'int'], ['prevRecord', 'Last Season', 'The team’s record last season', 'text'],
      ['vsExp', '+/− Exp', 'Projected wins against the preseason expectation', 'dint']],
    EOTY: [['winPct', 'Win%', 'Winning percentage', 'pct'], ['prevRecord', 'Last Season', 'Record last season', 'text'], ['expWins', 'Exp W', 'Preseason expected wins', 'int'],
      ['addedVorp', 'VORP In', 'VORP of players the team brought in this season', '1'], ['lostVorp', 'VORP Out', 'VORP of players it traded away', '1'],
      ['payroll', 'Payroll', 'Team payroll', 'money'], ['net', 'Net', 'Season net income', 'money']]
  };
  function fmt(v, f) {
    if (f === 'text') return v || '—';
    if (v == null) return '—';
    if (f === 'pct') return pct3(v);
    if (f === 'int') return String(Math.round(v));
    if (f === 'd') return signed(v);
    if (f === 'dint') return signed(v, 0);
    if (f === 'dpct') return v == null ? '—' : (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1);
    if (f === 'money') return money(v);
    return f1(v);
  }

  function moveCell(m) {
    if (m === 'new') return el('span', { class: 'aw-move is-new', title: 'New to the top 10', text: 'NEW' });
    if (m == null) return el('span', { class: 'aw-move is-flat', title: 'First ranking', 'aria-label': 'First ranking', text: '—' });
    if (m === 0) return el('span', { class: 'aw-move is-flat', title: 'No change', 'aria-label': 'No change', text: '—' });
    var up = m > 0;
    return el('span', { class: 'aw-move ' + (up ? 'is-up' : 'is-down'), title: (up ? 'Up ' : 'Down ') + Math.abs(m), 'aria-label': (up ? 'Up ' : 'Down ') + Math.abs(m) + (Math.abs(m) === 1 ? ' place' : ' places') },
      [el('span', { 'aria-hidden': 'true', text: up ? '▲' : '▼' }), el('span', { 'aria-hidden': 'true', text: String(Math.abs(m)) })]);
  }
  function teamCell(save, Y, id, full) {
    var t = ident(save, Y, id);
    return el('span', { class: 'aw-team', title: t.fullName }, [t.logo ? el('img', { src: t.logo, alt: '', width: '20', height: '20', loading: 'lazy' }) : null,
      el('span', { text: full ? t.fullName : t.abbreviation })]);
  }

  function raceTable(save, Y, award, race, final) {
    var cols = COLS[award], key = award, sort = state.sort[key] || null;
    var rows = race.rows.slice();
    if (sort) {
      rows.sort(function (a, b) {
        var x = sort.k === 'gp' || sort.k === 'mpg' || sort.k === 'age' || sort.k === 'ovr' ? a[sort.k] : a.v[sort.k], y = sort.k === 'gp' || sort.k === 'mpg' || sort.k === 'age' || sort.k === 'ovr' ? b[sort.k] : b.v[sort.k];
        if (typeof x === 'string' || typeof y === 'string') { x = x ? parseInt(x, 10) : null; y = y ? parseInt(y, 10) : null; }
        if (x == null && y == null) return a.rank - b.rank; if (x == null) return 1; if (y == null) return -1;
        return (y - x) * sort.dir || a.rank - b.rank;
      });
    }
    var coach = award === 'COTY', exec = award === 'EOTY', player = !coach && !exec;
    function th(k, label, title, sortable, cls) {
      var on = sort && sort.k === k;
      return el('th', { scope: 'col', class: cls || null, title: title || null, 'aria-sort': sortable ? (on ? (sort.dir > 0 ? 'descending' : 'ascending') : 'none') : null },
        sortable ? [el('button', { class: 'aw-sort', type: 'button', 'data-aw-sort': award + '|' + k, text: label + (on ? (sort.dir > 0 ? ' ▼' : ' ▲') : '') })] : [el('span', { text: label })]);
    }
    var head = [th('rank', 'Rk', 'Award race rank', false, 'aw-rank'), th('move', '±', 'Movement since the previous ranking', false, 'aw-mv'),
      th('name', player ? 'Player' : coach ? 'Head Coach' : 'Executive', null, false, 'is-text aw-name-col')];
    if (player) head.push(th('pos', 'Pos', 'Position', false, 'is-text'), th('age', 'Age', 'Age', true));
    head.push(th('team', coach || exec ? 'Franchise' : 'Team', null, false, 'is-text'), th('record', 'W–L', coach ? 'Record under this coach' : 'Team record', false));
    if (player) head.push(th('ovr', 'OVR', 'Overall rating (not an award factor)', true), th('gp', 'GP', 'Games played', true), th('mpg', 'MPG', 'Minutes per game', true));
    cols.forEach(function (c) { head.push(th(c[0], c[1], c[2], c[3] !== 'text', null)); });
    var body = rows.map(function (r) {
      var win = final && r.rank === 1;
      var nameCell = player
        ? withHof(r.id, wstar('player', r.id, r.name, el('button', { class: 'aw-name pp-trigger', type: 'button', 'data-player-id': r.id, 'data-season': String(Y), 'aria-haspopup': 'dialog', text: r.name })))
        : coach ? el('button', { class: 'aw-name pp-trigger', type: 'button', 'data-coach-id': r.id, 'aria-haspopup': 'dialog', text: r.name + (r.interim ? ' (interim)' : '') })
          : el('span', { class: 'aw-name', text: r.name ? r.name + (r.user ? ' (you)' : '') : 'Front office' });
      var cells = [
        el('td', { class: 'aw-rank' }, [win ? dom.icon('trophy', 'aw-trophy') : null, el('span', { text: String(r.rank) })]),
        el('td', { class: 'aw-mv' }, [exec ? el('span', { class: 'aw-move is-flat', text: '—' }) : moveCell(r.move)]),
        el('th', { scope: 'row', class: 'is-text aw-name-col' }, [nameCell, win ? el('span', { class: 'hd-visually-hidden', text: ' (winner)' }) : null])
      ];
      if (player) cells.push(el('td', { class: 'is-text', text: r.pos || '—' }), el('td', { text: r.age == null ? '—' : String(r.age) }));
      cells.push(el('td', { class: 'is-text' }, [teamCell(save, Y, r.teamId, coach || exec), player && r.teams > 1 ? el('span', { class: 'aw-muted', title: 'Played for ' + r.teams + ' teams this season', text: ' ' + r.teams + 'TM' }) : null]),
        el('td', { text: r.record || '—' }));
      if (player) cells.push(el('td', null, [r.ovr != null ? window.HDRatings.el(r.ovr) : el('span', { text: '—' })]), el('td', { text: String(r.gp) }), el('td', { text: f1(r.mpg) }));
      cols.forEach(function (c) { cells.push(el('td', { class: c[3] === 'd' || c[3] === 'dint' || c[3] === 'dpct' ? (r.v[c[0]] > 0 ? 'is-up' : r.v[c[0]] < 0 ? 'is-down' : null) : null, text: fmt(r.v[c[0]], c[3]) })); });
      return el('tr', { class: win ? 'is-winner' : null }, cells);
    });
    return el('div', { class: 'aw-scroll', tabindex: '0', role: 'region', 'aria-label': A().label(save, award) + ' table (scrolls sideways)' }, [
      el('table', { class: 'aw-table' }, [el('caption', { class: 'hd-visually-hidden', text: A().label(save, award) + (final ? ' final results' : ' race') + ', ' + S().label(Y) }),
        el('thead', null, [el('tr', null, head)]), el('tbody', null, body)])
    ]);
  }

  function reqNote(view, award, race) {
    var q = race && race.req ? race.req : null, live = view.requirements[award];
    if (award === 'COTY') return 'Head coaches with at least ' + Math.round(((q && q.share) || view.settings.cotyShare || 0.5) * 100) + '% of their team’s games; results count only while each coach was in charge.';
    if (award === 'EOTY') return 'Decided at the end of the regular season from team results, improvement, results against expectations, the value (VORP) of players brought in, payroll value and finances. Teams without a named general manager are credited to the front office.';
    var games = q ? q.games : live.games, mpg = q ? q.mpg : live.mpg, share = q && q.share != null ? q.share : view.settings.sixthStartShare;
    var parts = [games + ' games', mpg + ' minutes per game'];
    if (award === 'SMOY') parts.push('more games off the bench than starts' + (share !== 0.5 ? ' (starts under ' + Math.round(share * 100) + '% of games)' : ''));
    if (award === 'ROY') parts.push('first professional season');
    if (award === 'MIP') parts.push('a previous regular season to compare' + (q && q.prevGames != null ? ' (' + q.prevGames + '+ games)' : '') + ', rookies excluded');
    return 'Eligibility: ' + parts.join(', ') + '.' + (view.finalized ? '' : ' During the season, players who can still reach the games requirement stay in the race (provisional).');
  }

  function winnersPanel(save, view) {
    var Y = view.seasonYear, W = view.season.winners, keys = A().ALL.filter(function (k) { return W[k]; });
    var list = keys.map(function (k) { return W[k]; });
    if (view.season.finalsMvp) list.push(view.season.finalsMvp);    // decided after the Finals
    if (!list.length) return null;
    return el('section', { class: 'hd-panel aw-winners', 'aria-labelledby': 'aw-winners-title' }, [
      el('h2', { class: 'aw-h2', id: 'aw-winners-title', text: S().label(Y) + ' Award Winners' }),
      el('ul', { class: 'aw-cards' }, list.map(function (w) {
        var t = ident(save, Y, w.teamId), who = null, port = null;
        if (w.kind === 'player') { var p = findPlayer(save, w.id); port = p && p.portrait ? dom.portrait(p.portrait, { className: 'aw-portrait', jersey: t.colors ? { primary: t.colors.primary, secondary: t.colors.secondary } : null }) : null; }
        if (w.kind === 'coach') { var c = findCoach(save, w.id); port = c && c.portrait ? dom.portrait(c.portrait, { className: 'aw-portrait' }) : null; }
        if (!port) port = t.logo ? el('img', { class: 'aw-portrait aw-logo', src: t.logo, alt: '', width: '56', height: '56' }) : null;
        who = w.kind === 'player' ? el('button', { class: 'aw-card-name pp-trigger', type: 'button', 'data-player-id': w.id, 'data-season': String(Y), 'aria-haspopup': 'dialog', text: w.name })
          : w.kind === 'coach' ? el('button', { class: 'aw-card-name pp-trigger', type: 'button', 'data-coach-id': w.id, 'aria-haspopup': 'dialog', text: w.name })
            : el('span', { class: 'aw-card-name', text: w.name ? w.name : t.fullName + ' front office' });
        return el('li', { class: 'aw-card' }, [
          port,
          el('div', { class: 'aw-card-body' }, [
            el('p', { class: 'aw-card-award' }, [dom.icon('trophy', 'aw-trophy'), el('span', { text: w.label + ' · ' + w.code })]),
            who,
            el('p', { class: 'aw-card-team', text: (w.kind === 'coach' ? 'Head coach, ' : w.kind === 'executive' ? (w.name ? 'General manager, ' : '') : '') + t.fullName + ' · ' + S().label(Y) }),
            el('p', { class: 'aw-card-stats', text: statLine(w) })
          ])
        ]);
      }))
    ]);
  }
  function statLine(w) {
    var v = w.v || {};
    if (w.kind === 'player') {
      if (w.award === 'FMVP') return [f1(v.pts) + ' PTS', f1(v.reb) + ' REB', f1(v.ast) + ' AST', pct3(v.fgPct) + ' FG%'].join(' · ') + ' · ' + w.gp + (w.gp === 1 ? ' Finals game' : ' Finals games');
      if (w.award === 'DPOY') return [f1(v.stl) + ' STL', f1(v.blk) + ' BLK', f1(v.dws) + ' DWS', signed(v.dbpm) + ' DBPM'].join(' · ');
      if (w.award === 'MIP') return [f1(v.pts) + ' PTS (' + signed(v.dPts) + ')', 'PER ' + f1(v.per) + ' (' + signed(v.dPer) + ')', 'BPM ' + signed(v.bpm)].join(' · ');
      return [f1(v.pts) + ' PTS', f1(v.reb) + ' REB', f1(v.ast) + ' AST', pct3(v.ts) + ' TS%', f1(v.ws) + ' WS'].join(' · ') + ' · ' + w.gp + ' GP';
    }
    if (w.kind === 'coach') return w.record + (v.expWins != null ? ' · expected ' + v.expWins + ' wins' : '') + (v.prevRecord ? ' · last season ' + v.prevRecord : '');
    return w.record + (v.prevRecord ? ' · last season ' + v.prevRecord : '') + (v.expWins != null ? ' · expected ' + v.expWins + ' wins' : '');
  }
  // All-League / All-Defensive teams of a finalized season
  var SEL_COLS = {
    ALL: [['pts', 'PTS', 'Points per game'], ['reb', 'REB', 'Rebounds per game'], ['ast', 'AST', 'Assists per game'], ['ts', 'TS%', 'True shooting percentage', 'pct'], ['ws', 'WS', 'Win Shares'], ['bpm', 'BPM', 'Box Plus/Minus']],
    ROOK: [['pts', 'PTS', 'Points per game'], ['reb', 'REB', 'Rebounds per game'], ['ast', 'AST', 'Assists per game'], ['ts', 'TS%', 'True shooting percentage', 'pct'], ['ws', 'WS', 'Win Shares'], ['bpm', 'BPM', 'Box Plus/Minus']],
    DEF: [['stl', 'STL', 'Steals per game'], ['blk', 'BLK', 'Blocks per game'], ['drb', 'DRB', 'Defensive rebounds per game'], ['dws', 'DWS', 'Defensive Win Shares'], ['dbpm', 'DBPM', 'Defensive Box Plus/Minus']]
  };
  var TEAM_ORD = ['First Team', 'Second Team', 'Third Team'];
  function selectionsPanel(save, view, key) {
    var Y = view.seasonYear, def = A().SELECTIONS[key], teams = view.season.selections && view.season.selections[key];
    var title = def.label + ' Teams', cols = SEL_COLS[key];
    var body;
    if (!teams) body = [el('p', { class: 'aw-empty', text: 'Not selected: this season ended before ' + def.label + ' Teams were chosen.' })];
    else if (!teams.length) body = [el('p', { class: 'aw-empty', text: 'No player met the eligibility requirements.' })];
    else body = teams.map(function (t, i) {
      var head = [el('th', { scope: 'col', class: 'is-text aw-name-col', text: 'Player' }), el('th', { scope: 'col', class: 'is-text', text: 'Pos' }), el('th', { scope: 'col', class: 'is-text', text: 'Team' }),
        el('th', { scope: 'col', title: 'Games played', text: 'GP' })].concat(cols.map(function (c) { return el('th', { scope: 'col', title: c[2], text: c[1] }); }));
      return el('div', { class: 'aw-sel' }, [
        el('h3', { class: 'aw-sel-h', text: TEAM_ORD[i] }),
        el('div', { class: 'aw-scroll', tabindex: '0', role: 'region', 'aria-label': def.label + ' ' + TEAM_ORD[i] + ' (scrolls sideways)' }, [
          el('table', { class: 'aw-table' }, [el('caption', { class: 'hd-visually-hidden', text: S().label(Y) + ' ' + def.label + ' ' + TEAM_ORD[i] }),
            el('thead', null, [el('tr', null, head)]),
            el('tbody', null, t.players.map(function (r) {
              return el('tr', null, [
                el('th', { scope: 'row', class: 'is-text aw-name-col' }, [withHof(r.id, wstar('player', r.id, r.name, el('button', { class: 'aw-name pp-trigger', type: 'button', 'data-player-id': r.id, 'data-season': String(Y), 'aria-haspopup': 'dialog', text: r.name })))]),
                el('td', { class: 'is-text', text: r.pos || '—' }), el('td', { class: 'is-text' }, [teamCell(save, Y, r.teamId)]), el('td', { text: String(r.gp) })
              ].concat(cols.map(function (c) { return el('td', { text: fmt(r.v[c[0]], c[3]) }); })));
            }))])
        ])
      ]);
    });
    return el('section', { class: 'hd-panel aw-race is-final', id: 'aw-' + key, 'aria-labelledby': 'aw-h-' + key, tabindex: '-1' }, [
      el('div', { class: 'aw-race-head' }, [el('h2', { class: 'aw-h2', id: 'aw-h-' + key, text: title }), el('span', { class: 'aw-code', text: key === 'ALL' ? 'ALL-LG' : key === 'ROOK' ? 'ALL-RK' : 'ALL-DEF' })]),
      el('p', { class: 'aw-req', text: (key === 'ALL' ? 'The top 15 of the final Most Valuable Player rankings, five per team, regardless of position.'
        : key === 'ROOK' ? 'The top 10 of the final Rookie of the Year rankings, five per team, regardless of position.'
        : 'The top 10 of the final Defensive Player of the Year scoring, five per team, with blocks, defensive rebounds and defensive value measured partly against each player’s position group.') +
        ' The same eligibility rules apply.' })
    ].concat(body));
  }
  function findPlayer(save, id) { return [].concat(save.players || [], save.freeAgents || [], save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0] || null; }
  function findCoach(save, id) { var it = save.coaches && save.coaches.items; if (!it) return null; var l = Array.isArray(it) ? it : Object.keys(it).map(function (k) { return it[k]; }); return l.filter(function (c) { return c.id === id; })[0] || null; }

  // The Hall of Fame badge (hall-of-fame-ui.js) after a member's name
  var hofSave = null;
  function withHof(id, node) { var b = window.HDHallOfFameUI && hofSave ? window.HDHallOfFameUI.badge(hofSave, id) : null; return b ? el('span', { class: 'hof-wrap' }, [node, b]) : node; }

  function render(container, save, ctx) {
    hofSave = save;
    ctx = ctx || {};
    var Aw = A();
    Aw.ensure(save);
    var years = Aw.years(save);
    if (state.year == null || years.indexOf(state.year) === -1) state.year = save.calendar.seasonYear;
    // sub-tabs: the season's awards, and weekly and monthly honors (scripts/honors-ui.js)
    var hasHonors = !!(window.HDHonorsUI && window.HDHonors && save.honors);
    if (!hasHonors) state.tab = 'season';
    var tabs = hasHonors ? el('div', { class: 'st-tabs-row' }, [el('div', { class: 'sc-tabs st-views', role: 'tablist', 'aria-label': 'Awards' }, [['season', 'Season Awards'], ['honors', 'Weekly & Monthly Honors']].map(function (t) {
      return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === t[0]), 'data-aw-tab': t[0], text: t[1] });
    }))]) : null;
    if (tabs) container.appendChild(tabs);
    var root = el('div', { class: 'aw-root' });
    container.appendChild(root);
    if (tabs) tabs.addEventListener('click', function (e) {
      var b = e.target.closest('[data-aw-tab]');
      if (!b || b.getAttribute('data-aw-tab') === state.tab) return;
      state.tab = b.getAttribute('data-aw-tab');
      tabs.querySelectorAll('[data-aw-tab]').forEach(function (x) { x.setAttribute('aria-selected', String(x.getAttribute('data-aw-tab') === state.tab)); });
      draw();
    });
    var honorsCtx = Object.assign({}, ctx, { replaceSave: ctx.replaceSave ? function (next) { save = next; hofSave = next; ctx.replaceSave(next); } : null });
    var msgHost = null, lastSay = '';
    function say(text) { lastSay = text || ''; if (msgHost) msgHost.textContent = lastSay; }
    // a copy changed by a commissioner action: saved like any change, then redrawn
    function persist(copy) {
      return window.HDSaves.update(copy).then(function () { save = copy; hofSave = copy; if (ctx.replaceSave) ctx.replaceSave(copy); draw(); });
    }
    draw();

    function draw() {
      root.textContent = '';
      if (state.tab === 'honors') { window.HDHonorsUI.render(root, save, honorsCtx); return; }
      var Y = state.year, view = Aw.view(save, Y), sr = view.season;
      var races = Aw.RACES.concat(view.finalized ? ['EOTY'] : []).filter(function (k) { return view.settings.enabled[k] || (sr && sr.races[k]); });
      // toolbar: season, quick navigation, settings
      var sel = el('select', { class: 'hd-select aw-year', id: 'aw-year', 'aria-label': 'Season' }, years.map(function (y) {
        return el('option', { value: String(y), selected: y === Y ? 'selected' : null, text: S().label(y) + (y === save.calendar.seasonYear ? ' (current)' : '') });
      }));
      sel.addEventListener('change', function () { state.year = Number(sel.value); draw(); });
      var settingsBtn = ctx.replaceSave ? el('button', { class: 'hd-btn is-quiet aw-settings-btn', type: 'button', 'aria-haspopup': 'dialog' }, [dom.icon('settings', 'aw-btn-icon'), el('span', { text: 'Award Settings' })]) : null;
      if (settingsBtn) settingsBtn.addEventListener('click', function () { openSettings(); });
      root.appendChild(el('div', { class: 'aw-toolbar' }, [
        el('label', { class: 'aw-year-field' }, [el('span', { class: 'hd-label', text: 'Season' }), sel]),
        el('nav', { class: 'aw-jump', 'aria-label': 'Awards' }, races.concat(view.finalized ? ['ALL', 'DEF', 'ROOK'] : []).map(function (k) {
          return el('a', { class: 'aw-chip', href: '#aw-' + k, 'data-aw-jump': k, text: k === 'SMOY' ? view.sixthShort : k === 'ALL' ? 'All-League' : k === 'DEF' ? 'All-Defensive' : k === 'ROOK' ? 'All-Rookie' : k });
        })),
        settingsBtn
      ]));
      // status notes
      var notes = [];
      if (!sr || (!Object.keys(sr.races).length && !sr.finalized)) {
        notes.push(Y === save.calendar.seasonYear ? 'The award races begin once the first regular-season game day is complete.' : 'No award records exist for this season: it was played before awards were tracked.');
      } else if (view.finalized) {
        notes.push('Final results: the regular season ended ' + S().formatDate(sr.finalDate, 'long') + '. Playoff games never change regular-season awards.');
      } else {
        var any = sr.races[Object.keys(sr.races)[0]];
        notes.push('Rankings as of ' + S().formatDate(any.date, 'long') + ' (updated after each completed game day; arrows compare with the previous update).');
        if (view.preliminary) notes.push('Early season: award rankings are preliminary and will change as more games are played.');
      }
      // Commissioner Mode: overrides for this season, the Hall of Fame and retired numbers (commissioner-ui.js)
      if (ctx.replaceSave && window.HDCommissioner && window.HDCommissioner.enabled(save) && window.HDCommissionerUI) {
        var cmBar = window.HDCommissionerUI.awardsBar(save, Y, persist, say);
        if (cmBar) { root.appendChild(cmBar); msgHost = el('p', { class: 'cm-status aw-cm-status', role: 'status', 'aria-live': 'polite', text: lastSay }); root.appendChild(msgHost); }
      }
      root.appendChild(el('div', { class: 'aw-notes', role: 'status' }, notes.map(function (n, i) { return el('p', { class: 'aw-note' + (i === 1 ? ' is-warn' : ''), text: n }); })));
      if (view.finalized) root.appendChild(winnersPanel(save, view));
      if (view.finalized) { root.appendChild(selectionsPanel(save, view, 'ALL')); root.appendChild(selectionsPanel(save, view, 'DEF')); root.appendChild(selectionsPanel(save, view, 'ROOK')); }
      if (!sr) return;
      races.forEach(function (k) {
        var race = sr.races[k], label = (sr.winners[k] && sr.winners[k].label) || Aw.label(save, k);
        var title = (view.finalized ? 'Final Award Results · ' : 'Award Race · ') + label;
        var bodyEl;
        var mipOff = k === 'MIP' ? (race && race.off) || (view.current && !view.mip.on && !race ? view.mip.reason : null) : null;
        if (mipOff) {
          bodyEl = el('p', { class: 'aw-empty', text: mipOff === 'disabled' ? 'Most Improved Player is turned off in Award Settings.'
            : mipOff === 'no-history' ? 'Most Improved Player needs a previous regular season of statistics; none exists' + (view.current ? ' yet.' : ' for this season.')
              : view.current ? 'Most Improved Player eligibility begins next season.' : 'Not awarded: Most Improved Player eligibility began the season after the league’s first.' });
        } else if (!view.settings.enabled[k] && !race) {
          bodyEl = el('p', { class: 'aw-empty', text: label + ' is turned off in Award Settings.' });
        } else if (!race || !race.rows.length) {
          bodyEl = el('p', { class: 'aw-empty', text: k === 'ROY' && race ? 'No first-year professional player ' + (view.finalized ? 'met the requirements' : 'is eligible') + ' this season (the league has no draft yet, so new players only arrive through free agency).'
            : race ? (view.finalized ? 'No candidate met the eligibility requirements.' : 'No eligible candidates yet.') : 'No ranking yet.' });
        } else bodyEl = raceTable(save, Y, k, race, view.finalized && race.final);
        root.appendChild(el('section', { class: 'hd-panel aw-race' + (view.finalized ? ' is-final' : ''), id: 'aw-' + k, 'aria-labelledby': 'aw-h-' + k, tabindex: '-1' }, [
          el('div', { class: 'aw-race-head' }, [el('h2', { class: 'aw-h2', id: 'aw-h-' + k, text: title }), el('span', { class: 'aw-code', text: k === 'SMOY' ? view.sixthShort : k })]),
          el('p', { class: 'aw-req', text: reqNote(view, k, race) }),
          bodyEl
        ]));
      });
    }

    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-aw-sort]');
      if (b) {
        var parts = b.getAttribute('data-aw-sort').split('|'), cur = state.sort[parts[0]];
        state.sort[parts[0]] = cur && cur.k === parts[1] ? (cur.dir > 0 ? { k: parts[1], dir: -1 } : null) : { k: parts[1], dir: 1 };
        draw();
        var again = root.querySelector('[data-aw-sort="' + parts.join('|') + '"]'); if (again) again.focus();
        return;
      }
      var j = e.target.closest('[data-aw-jump]');
      if (j) {
        e.preventDefault();
        var target = root.querySelector('#aw-' + j.getAttribute('data-aw-jump'));
        if (target) { target.scrollIntoView({ block: 'start', behavior: 'smooth' }); target.focus({ preventScroll: true }); }
      }
    });

    function openSettings() {
      var st = Aw.view(save, save.calendar.seasonYear).settings, sixth = Aw.sixthLabel(save);
      var rows = Aw.ALL.map(function (k) {
        var pl = Aw.PLAYER_AWARDS.indexOf(k) !== -1;
        return el('tr', null, [
          el('th', { scope: 'row', class: 'is-text' }, [el('label', { class: 'aw-check' }, [
            el('input', { type: 'checkbox', name: 'en-' + k, checked: st.enabled[k] ? 'checked' : null }), el('span', { text: k === 'SMOY' ? sixth : Aw.LABELS[k] })])]),
          el('td', null, pl ? [el('input', { class: 'hd-input aw-num', type: 'number', min: '0', max: '82', step: '1', name: 'g-' + k, value: String(st.games[k]), 'aria-label': 'Minimum games, ' + Aw.LABELS[k] })] : [el('span', { class: 'aw-muted', text: '—' })]),
          el('td', null, pl ? [el('input', { class: 'hd-input aw-num', type: 'number', min: '0', max: '40', step: '1', name: 'm-' + k, value: String(st.mpg[k]), 'aria-label': 'Minimum minutes per game, ' + Aw.LABELS[k] })] : [el('span', { class: 'aw-muted', text: '—' })])
        ]);
      });
      var shareSel = el('select', { class: 'hd-select', name: 'sixth', id: 'aw-sixth' }, Aw.SIXTH_SHARES.map(function (v) {
        return el('option', { value: String(v), selected: v === st.sixthStartShare ? 'selected' : null, text: v === 0.5 ? 'More games off the bench than starts (default)' : 'Started fewer than ' + Math.round(v * 100) + '% of games' });
      }));
      var status = el('p', { class: 'aw-form-msg', role: 'status' });
      var form = el('form', { method: 'dialog', class: 'aw-form' }, [
        el('h2', { class: 'hd-dialog-title', text: 'Award Settings' }),
        el('p', { class: 'hd-dialog-text', text: 'Games are on an 82-game basis and scale to the season’s length (' + Aw.seasonLength(save, save.calendar.seasonYear) + ' games). Changes apply from the next ranking update; final results already announced never change.' }),
        el('div', { class: 'aw-scroll' }, [el('table', { class: 'aw-table aw-set-table' }, [
          el('thead', null, [el('tr', null, [el('th', { scope: 'col', class: 'is-text', text: 'Award' }), el('th', { scope: 'col', text: 'Min games' }), el('th', { scope: 'col', text: 'Min MPG' })])]),
          el('tbody', null, rows)])]),
        el('label', { class: 'hd-label', for: 'aw-sixth', text: sixth + ' eligibility' }), shareSel,
        el('label', { class: 'hd-label', for: 'aw-mipprev', text: 'Most Improved: minimum games last season' }),
        el('input', { class: 'hd-input aw-num', id: 'aw-mipprev', type: 'number', min: '0', max: '82', step: '1', name: 'mipprev', value: String(st.mipPrevGames) }),
        el('label', { class: 'aw-check' }, [el('input', { type: 'checkbox', name: 'mipinaug', checked: st.mipInaugural ? 'checked' : null }),
          el('span', { text: 'Allow Most Improved in the league’s first season (only when a previous season of statistics exists)' })]),
        status,
        el('div', { class: 'hd-dialog-actions' }, [
          el('button', { class: 'hd-btn', type: 'button', 'data-aw-reset': '', text: 'Restore Defaults' }),
          el('button', { class: 'hd-btn', type: 'button', 'data-aw-close': '', text: 'Cancel' }),
          el('button', { class: 'hd-btn is-primary', type: 'submit', text: 'Save' })
        ])
      ]);
      var d = el('dialog', { class: 'hd-dialog aw-dialog', 'aria-label': 'Award Settings' }, [form]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); });
      d.addEventListener('click', function (e) {
        if (e.target.closest('[data-aw-close]')) d.close();
        if (e.target.closest('[data-aw-reset]')) {
          var D0 = Aw.DEFAULT_SETTINGS;
          Aw.ALL.forEach(function (k) { form.elements['en-' + k].checked = D0.enabled[k]; if (form.elements['g-' + k]) { form.elements['g-' + k].value = D0.games[k]; form.elements['m-' + k].value = D0.mpg[k]; } });
          shareSel.value = String(D0.sixthStartShare); form.elements.mipprev.value = D0.mipPrevGames; form.elements.mipinaug.checked = D0.mipInaugural;
        }
      });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = { enabled: {}, games: {}, mpg: {}, sixthStartShare: shareSel.value, mipPrevGames: form.elements.mipprev.value, mipInaugural: form.elements.mipinaug.checked, cotyShare: st.cotyShare };
        Aw.ALL.forEach(function (k) { input.enabled[k] = form.elements['en-' + k].checked; if (form.elements['g-' + k]) { input.games[k] = form.elements['g-' + k].value; input.mpg[k] = form.elements['m-' + k].value; } });
        var r = Aw.validateSettings(input);
        if (!r.valid) { status.textContent = 'Check the highlighted values: ' + Object.keys(r.errors).map(function (k) { return r.errors[k]; })[0]; return; }
        var copy = window.HDDynasty.editableCopy(save);
        Aw.setSettings(copy, r.values);
        window.HDSaves.update(copy).then(function () {
          save = copy;
          if (ctx.replaceSave) ctx.replaceSave(copy);
          d.close();
          draw();
        }).catch(function () { status.textContent = 'The settings couldn’t be saved.'; });
      });
      d.showModal();
    }
  }

  /** Opens Awards on season Y next time it renders (League History links). */
  function showSeason(save, Y) { state.year = Y; state.tab = 'season'; }
  /** Opens the Weekly & Monthly Honors sub-tab next time Awards renders. */
  function showHonors() { state.tab = 'honors'; }

  window.HDAwardsUI = { render: render, showSeason: showSeason, showHonors: showHonors };
})();
