/* ==========================================================================
   HOOPS DYNASTY — Game Highs section (player profile)
   Season-by-season best single games, from scripts/game-highs.js, below the
   Career Statistics tables and above Finances. One table per competition
   (Regular Season, Playoffs, Play-In and Preseason when the league plays them);
   a bold Career row is the best single game across seasons, never a sum.
   A value opens the game it came from (Game Center Summary); a high reached in
   several games lists them first. Bold marks a verified league-best game.
   Shows / hides with a toggle (remembered on this device). Styles reuse the
   Career Statistics table (styles/career-stats.css) plus styles/game-highs.css.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function GH() { return window.HDGameHighs; }

  var PREF_KEY = 'hoopsDynasty.gameHighsHidden';
  function readHidden() { try { return window.localStorage.getItem(PREF_KEY) === '1'; } catch (e) { return false; } }
  function writeHidden(v) { try { window.localStorage.setItem(PREF_KEY, v ? '1' : '0'); } catch (e) { /* not stored */ } }

  var DASH = '—';
  function fmt(k, v) {
    if (typeof v !== 'number' || !isFinite(v)) return DASH;
    if (k === 'mp') return v.toFixed(1);
    if (k === 'pm') return v > 0 ? '+' + v : String(v);
    return String(Math.round(v));
  }
  function statText(k, v) {
    var s = GH().STATS.filter(function (x) { return x[0] === k; })[0];
    return fmt(k, v) + ' ' + (s ? s[1] : k);
  }
  function dayText(iso) {
    var p = String(iso).split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2], 12)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }

  // "Oct 24, 2025 · vs BOS (home) · 42 PTS · Won 118–110 (OT)"
  function gameLine(save, playerId, rowTeams, gameId, k, v) {
    var g = GH().gameInfo(save, gameId);
    if (!g) return { text: statText(k, v) + ' · game details unavailable', box: false, id: gameId };
    var side = null, rec = save.gameLog && save.gameLog.games && save.gameLog.games[gameId];
    if (rec) rec.teams.forEach(function (t, i) { if (t.players.some(function (p) { return p[0] === playerId; })) side = i === 0 ? 'away' : 'home'; });
    if (!side) side = rowTeams.indexOf(g.awayId) !== -1 ? 'away' : 'home';
    var oppId = side === 'away' ? g.homeId : g.awayId;
    var opp = (save.teams || []).filter(function (t) { return t.id === oppId; })[0];
    var us = side === 'away' ? g.awayScore : g.homeScore, them = side === 'away' ? g.homeScore : g.awayScore;
    var score = Number.isInteger(us) && Number.isInteger(them) ? (us > them ? 'Won ' : 'Lost ') + us + '–' + them + (g.ot ? ' (' + (g.ot > 1 ? g.ot : '') + 'OT)' : '') : 'final score unavailable';
    var oppName = opp ? opp.fullName : 'opponent unavailable';
    return {
      id: gameId, box: g.boxScore,
      text: dayText(g.date) + ' · ' + (side === 'home' ? 'vs ' : 'at ') + oppName + ' (' + (side === 'home' ? 'home' : 'away') + ') · ' + statText(k, v) + ' · ' + score,
      short: dayText(g.date) + ' · ' + (side === 'home' ? 'vs ' : 'at ') + (opp ? opp.abbreviation : '—') + ' · ' + score
    };
  }

  var uidCounter = 0;
  function section(ctx0) {
    if (!GH()) return null;
    var save = ctx0.save, player = ctx0.player;
    var uid = 'gh' + (++uidCounter);
    var state = { comp: 'regular', sort: null, hidden: readHidden(), picker: null };
    var root = el('section', { class: 'pp-section pp-highs', 'aria-labelledby': uid + '-title' });

    function render() {
      root.textContent = '';
      var comps = GH().comps(save, player);
      if (comps.indexOf(state.comp) === -1) state.comp = 'regular';
      var data = GH().playerTable(save, player, state.comp);
      var bodyId = uid + '-body';

      root.appendChild(el('div', { class: 'cs-head gh-head' }, [
        el('h3', { class: 'hd-eyebrow pp-section-title', id: uid + '-title', text: 'Game Highs' }),
        el('button', { class: 'hd-btn gh-toggle', type: 'button', 'data-gh-toggle': '', 'aria-expanded': state.hidden ? 'false' : 'true', 'aria-controls': bodyId,
          text: state.hidden ? 'Show' : 'Hide' })
      ]));
      var body = el('div', { class: 'gh-body', id: bodyId, hidden: state.hidden });
      root.appendChild(body);
      if (state.hidden) return;
      body.appendChild(el('div', { class: 'hd-segmented cs-modes gh-modes', role: 'radiogroup', 'aria-label': 'Game highs competition' }, comps.map(function (c) {
        return el('label', null, [
          el('input', { type: 'radio', name: uid + '-comp', value: c, checked: state.comp === c, 'data-gh-comp': c }),
          el('span', { text: GH().COMP_LABELS[c] })
        ]);
      })));

      var startYear = save.calendar.startYear;
      var preDynasty = player.draft && Number.isInteger(player.draft.year) && player.draft.year < startYear && (player.experience || 0) > 0;
      if (preDynasty) body.appendChild(el('p', { class: 'cs-note', role: 'note', text: 'Game highs are not available for seasons before the dynasty began.' }));
      if (data.incomplete.length) {
        body.appendChild(el('p', { class: 'cs-note', role: 'note',
          text: 'Box scores from ' + data.incomplete.join(', ') + ' are no longer stored, so the game highs from ' + (data.incomplete.length > 1 ? 'those seasons' : 'that season') + ' and the career highs may be incomplete.' }));
      }
      if (!data.rows.length) {
        body.appendChild(el('p', { class: 'cs-empty', text: state.comp === 'regular' ? 'No regular-season games played yet. Game highs are recorded after every completed game.'
          : 'No ' + { playoffs: 'playoff', playin: 'play-in', preseason: 'preseason' }[state.comp] + ' games played yet.' }));
        return;
      }
      body.appendChild(el('p', { class: 'cs-legend', text: 'Bold indicates league leader. Each value is the best single game that season; select one to open that game.' }));
      body.appendChild(table(data));
      if (state.picker) body.appendChild(pickerEl(data));
    }

    function valueCell(rowKey, k, c, teams) {
      if (!c) return el('td', { text: DASH });
      var cls = (c.lead ? 'gh-lead' : '');
      var linkable = c.ids.length && (c.v > 0 || k === 'pm');
      if (!linkable) return el('td', { class: cls || null, text: fmt(k, c.v) });
      var lines = c.ids.map(function (id) { return gameLine(save, player.id, teams, id, k, c.v); });
      var label = c.n > 1 ? statText(k, c.v) + ' in ' + c.n + ' games' + (c.n > c.ids.length ? ' (the first ' + c.ids.length + ' listed)' : '') + ': ' + lines.map(function (l) { return l.short || l.text; }).join('; ')
        : lines[0].text + (lines[0].box ? '' : ' · box score no longer stored');
      if (c.lead) label += c.leadSoFar ? ' · League leader so far this season' : ' · League leader';
      return el('td', { class: cls || null }, [
        el('button', { class: 'gh-val', type: 'button', 'data-gh-row': rowKey, 'data-gh-stat': k, title: label, 'aria-label': label, text: fmt(k, c.v) })
      ]);
    }

    function table(data) {
      var cols = GH().STATS;
      var rows = data.rows.slice();
      if (state.sort) {
        var s = state.sort;
        var get = function (r) { return s.key === 'season' ? r.seasonYear : s.key === 'age' ? r.age : s.key === 'g' ? r.g : r.cells[s.key] ? r.cells[s.key].v : null; };
        rows.sort(function (a, b) {
          var va = get(a), vb = get(b);
          if (va == null && vb == null) return a.seasonYear - b.seasonYear;
          if (va == null) return 1;
          if (vb == null) return -1;
          return (va - vb) * (s.dir === 'asc' ? 1 : -1) || a.seasonYear - b.seasonYear;
        });
      }
      function th(key, label, title, opts) {
        opts = opts || {};
        var dir = state.sort && state.sort.key === key ? state.sort.dir : null;
        return el('th', { scope: 'col', class: 'cs-th' + (opts.cls ? ' ' + opts.cls : ''), 'aria-sort': dir ? (dir === 'asc' ? 'ascending' : 'descending') : null }, [
          opts.sortable === false ? el('abbr', { title: title, text: label })
            : el('button', { class: 'cs-sort', type: 'button', 'data-gh-sort': key, title: title + ' — sort' }, [el('abbr', { title: title, text: label })])
        ]);
      }
      var head = el('tr', null, [
        th('season', 'Season', 'Season', { cls: 'cs-sticky gh-season is-text' }),
        th('team', 'Team', 'Team', { cls: 'gh-sticky2 is-text', sortable: false }),
        th('age', 'Age', 'Age on February 1 of the season'),
        th('g', 'G', 'Games Played')
      ].concat(cols.map(function (c) { return th(c[0], c[1], c[2] + ' (single-game high)'); })));

      var current = save.calendar.seasonYear;
      var bodyRows = rows.map(function (r) {
        var cells = [
          el('th', { scope: 'row', class: 'cs-sticky gh-season is-text', text: r.label }),
          el('td', { class: 'gh-sticky2 is-text', title: r.teams.length > 1 ? 'Played for ' + r.teams.map(function (t) { return t.abbr; }).join(', ') : null, text: r.team }),
          el('td', { text: r.age != null ? String(r.age) : DASH }),
          el('td', { text: String(r.g) })
        ].concat(cols.map(function (c) { return valueCell(String(r.seasonYear), c[0], r.cells[c[0]], r.teams.map(function (t) { return t.id; })); }));
        return el('tr', { class: 'cs-row is-season' + (r.seasonYear === current ? ' is-current' : '') }, cells);
      });
      var allTeams = [];
      data.rows.forEach(function (r) { r.teams.forEach(function (t) { if (allTeams.indexOf(t.id) === -1) allTeams.push(t.id); }); });
      var careerRow = el('tr', { class: 'cs-row is-career' }, [
        el('th', { scope: 'row', class: 'cs-sticky gh-season is-text', text: 'Career' }),
        el('td', { class: 'gh-sticky2 is-text', text: '' }),
        el('td', { text: '' }),
        el('td', { text: String(data.career.g) })
      ].concat(cols.map(function (c) {
        var cc = data.career.cells[c[0]];
        return valueCell('career', c[0], cc ? { v: cc.v, n: cc.n, ids: cc.ids, lead: false } : null, allTeams);
      })));
      return el('div', { class: 'cs-wrap gh-wrap', tabindex: '0', role: 'region', 'aria-label': 'Game highs table (scrolls sideways)' }, [
        el('table', { class: 'cs-table gh-table' }, [
          el('caption', { class: 'hd-visually-hidden', text: 'Game highs — ' + GH().COMP_LABELS[state.comp] }),
          el('thead', null, [head]), el('tbody', null, bodyRows), el('tfoot', null, [careerRow])
        ])
      ]);
    }

    // The games behind a high reached more than once
    function pickerEl(data) {
      var p = state.picker, k = p.stat;
      var c = p.row === 'career' ? data.career.cells[k] : (data.rows.filter(function (r) { return String(r.seasonYear) === p.row; })[0] || { cells: {} }).cells[k];
      if (!c) { state.picker = null; return null; }
      var teams = [];
      data.rows.forEach(function (r) { r.teams.forEach(function (t) { teams.push(t.id); }); });
      var title = (p.row === 'career' ? 'Career high' : 'Season high') + ': ' + statText(k, c.v) + (c.n > 1 ? ' in ' + c.n + ' games' + (c.n > c.ids.length ? ' (first ' + c.ids.length + ' shown)' : '') : '');
      return el('div', { class: 'gh-picker', role: 'group', 'aria-label': title }, [
        el('div', { class: 'gh-picker-head' }, [
          el('strong', { text: title }),
          el('button', { class: 'hd-btn is-quiet gh-picker-close', type: 'button', 'data-gh-close': '', text: 'Close' })
        ]),
        el('ul', { class: 'gh-picker-list' }, c.ids.map(function (id) {
          var l = gameLine(save, player.id, teams, id, k, c.v);
          return el('li', null, [l.box ? el('button', { class: 'gh-game', type: 'button', 'data-gh-game': id, text: l.text })
            : el('span', { class: 'gh-game is-off', text: l.text + ' · box score no longer stored' })]);
        }))
      ]);
    }

    function openGame(id) {
      if (!(save.gameLog && save.gameLog.games && save.gameLog.games[id]) || !window.HDWatchLive) return;
      window.HDWatchLive.open(save, id, { mode: 'history', tab: 'summary' });
    }

    root.addEventListener('change', function (e) {
      var t = e.target;
      if (t.hasAttribute('data-gh-comp')) {
        state.comp = t.value; state.sort = null; state.picker = null; render();
        var again = root.querySelector('[data-gh-comp="' + state.comp + '"]');
        if (again) again.focus();
      }
    });
    root.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-gh-toggle]'))) {
        state.hidden = !state.hidden; writeHidden(state.hidden); render();
        root.querySelector('[data-gh-toggle]').focus();
        return;
      }
      if ((b = e.target.closest('[data-gh-sort]'))) {
        var key = b.getAttribute('data-gh-sort'), cur = state.sort;
        state.sort = !cur || cur.key !== key ? { key: key, dir: key === 'season' || key === 'age' ? 'asc' : 'desc' } : cur.dir === 'desc' ? { key: key, dir: 'asc' } : null;
        render();
        var again = root.querySelector('[data-gh-sort="' + key + '"]');
        if (again) again.focus();
        return;
      }
      if ((b = e.target.closest('[data-gh-close]'))) {
        var back = state.picker; state.picker = null; render();
        var v = back && root.querySelector('[data-gh-row="' + back.row + '"][data-gh-stat="' + back.stat + '"]');
        if (v) v.focus();
        return;
      }
      if ((b = e.target.closest('[data-gh-game]'))) { openGame(b.getAttribute('data-gh-game')); return; }
      if ((b = e.target.closest('[data-gh-row]'))) {
        var row = b.getAttribute('data-gh-row'), stat = b.getAttribute('data-gh-stat');
        var data = GH().playerTable(save, player, state.comp);
        var c = row === 'career' ? data.career.cells[stat] : (data.rows.filter(function (r) { return String(r.seasonYear) === row; })[0] || { cells: {} }).cells[stat];
        if (!c) return;
        var stored = function (id) { return !!(save.gameLog && save.gameLog.games && save.gameLog.games[id]); };
        if (c.ids.length === 1 && stored(c.ids[0])) { state.picker = null; openGame(c.ids[0]); return; }
        state.picker = { row: row, stat: stat };
        render();
        var first = root.querySelector('.gh-picker .gh-game, .gh-picker [data-gh-close]');
        if (first) first.focus();
      }
    });
    render();
    return root;
  }

  window.HDGameHighsUI = { section: section };
})();
