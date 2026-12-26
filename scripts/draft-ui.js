/* ==========================================================================
   HOOPS DYNASTY — Draft section
   Lays out HDDraft (scripts/draft.js), which owns every rule and number: the
   class, the Big Board, the order, the lottery, the mock, the official draft
   and its history. This file only shows them and passes the user's choices
   back. Styles: styles/draft.css (tables reuse the Stats look, the overview
   and identity cells reuse Free Agents).

   - Banner: the draft's status (locked until draft night, with the reason),
     Start Draft, or the pick on the clock. Opening the tab never starts it.
   - Overview: the upcoming draft, lottery date / status, draft date, eligible
     prospects, rounds, your picks, status.
   - Sub-tabs:
       Draft Room (while the draft runs and after it): on the clock, your
         picks, Simulate Next Pick / Until My Pick / Remaining Draft (confirmed
         when you still have picks), available prospects (Draft when you're on
         the clock), completed and upcoming picks.
       Draft Prospects: the Big Board (rank, movement), search and filters
         (position, age, nationality, OVR, POT, projected round), sortable.
       Mock Draft: both rounds, projections only (labeled; the lottery is never
         revealed early).
       Draft Order: lottery status and results, pick, round, original team,
         current owner, record, lottery, odds, protection, status.
       Draft History: a year's selections with draft-day OVR / POT apart from
         the current team, ratings and career stats.
   - Commissioner Mode (scripts/commissioner-ui.js): a gold row with Create
     Prospect / Regenerate Class / Rig Draft Lottery, Remove on Big Board rows
     while the class is open, Pick for whoever is on the clock in the Draft
     Room, Edit on each open pick in Draft Order (owner, forced selection,
     protection, swap), and CM markers on a rigged lottery, forced picks and
     the commissioner's selections.
   - Every change is made on a copy of the save and persisted (HDSaves.update,
     ctx.replaceSave). Names open profiles (delegated [data-player-id]).

   HDDraftUI.render(container, save, ctx)
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function DR() { return window.HDDraft; }
  // Commissioner Mode (scripts/commissioner-ui.js): controls only while it's on
  function CMU() { return window.HDCommissionerUI; }
  function cmOn(save) { return !!(window.HDCommissioner && window.HDCommissioner.enabled(save) && CMU()); }
  function Sn() { return window.HDSeason; }
  function Id() { return window.HDPlayerIdentity; }

  var TABS = [['room', 'Draft Room'], ['prospects', 'Draft Prospects'], ['mock', 'Mock Draft'], ['order', 'Draft Order'], ['history', 'Draft History']];
  var state = null;
  function defaults(save) {
    return { saveId: save.id, tab: 'prospects', q: '', pos: '', age: '', nat: '', ovr: '', pot: '', round: '', sort: { key: 'rank', dir: 'asc' },
      histYear: null, focus: null };
  }

  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function cityName(t) { return t ? t.city + ' ' + t.name : 'Unknown team'; }
  function teamBadge(t, extra) {
    if (!t) return el('span', { class: 'st-muted', text: '—' });
    return el('span', { class: 'st-team', title: cityName(t) }, [
      t.logo ? el('img', { src: t.logo, alt: '', width: '20', height: '20', loading: 'lazy' }) : null,
      el('span', { class: 'st-abbr', text: t.abbreviation }),
      extra ? el('span', { class: 'dr-via', text: extra }) : null
    ]);
  }
  // an undrafted prospect as the user's scouts see it (scripts/team-ops.js); drafted players show true ratings
  function seen(save, p) { return p && p.prospect && window.HDDraft.view ? window.HDDraft.view(save, save.userTeamId, p) : p; }
  function ratingCell(v) { return el('td', null, [v == null ? el('span', { class: 'st-muted', text: '—' }) : window.HDRatings.el(v)]); }
  function muted(t) { return el('span', { class: 'st-muted', text: t || '—' }); }
  function height(p) { return p && p.heightIn ? window.HDRoster.heightLabel(p.heightIn) : '—'; }
  function ageNow(save, p) { return p.birthDate && Sn().ageOn ? Sn().ageOn(p.birthDate, save.calendar.currentDate) : p.age; }
  function wstar(kind, id, label, node) { var U = window.HDWatchListUI; return U ? U.withStar(kind, id, label, node) : node; }   // the Watch List star (watchlist-ui.js)
  function nameButton(p, label) {
    return withHof(p.id, wstar('player', p.id, Id().fullName(p), el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': p.id, 'aria-haspopup': 'dialog', title: Id().fullName(p) }, [el('span', { class: 'st-name', text: label || Id().fullName(p) })])));
  }
  function playerCell(p, sub) {
    return el('th', { scope: 'row', class: 'st-col-id dr-col-name' }, [
      el('span', { class: 'fa-id' }, [
        dom.portrait(p.portrait, { className: 'fa-portrait' }),
        el('span', { class: 'fa-id-text' }, [nameButton(p), sub ? el('span', { class: 'fa-sub', text: sub }) : null])
      ])
    ]);
  }
  function natCell(p) {
    return el('td', { class: 'st-col-text dr-nat', title: p.nationality ? window.HDNationalities.countryName(p.nationality) : '' }, [
      p.nationality ? el('span', { class: 'hd-flag', html: window.HDFlags.svg(p.nationality) }) : null,
      el('span', { text: p.nationality || '—' })
    ]);
  }
  function moveCell(r) {
    if (r.move === 'new') return el('td', { class: 'dr-move is-new', title: 'New on the board' }, [el('span', { text: 'NEW' })]);
    if (r.move === 'up') return el('td', { class: 'dr-move is-up', title: 'Up ' + r.delta }, [el('span', { 'aria-hidden': 'true', text: '▲' }), el('span', { text: String(r.delta) })]);
    if (r.move === 'down') return el('td', { class: 'dr-move is-down', title: 'Down ' + (-r.delta) }, [el('span', { 'aria-hidden': 'true', text: '▼' }), el('span', { text: String(-r.delta) })]);
    return el('td', { class: 'dr-move', title: 'No change' }, [el('span', { text: '—' })]);
  }
  function select(id, label, value, opts, attr) {
    var a = { class: 'hd-select', id: id }; a[attr] = '';
    return el('div', { class: 'hd-field st-field' }, [
      el('label', { class: 'hd-label', for: id, text: label }),
      el('div', { class: 'hd-select-wrap' }, [el('select', a, opts.map(function (o) { return el('option', { value: o[0], text: o[1], selected: String(o[0]) === String(value) }); }))])
    ]);
  }
  function scroll(label, table) { return el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': label + ' (scrolls)' }, [table]); }
  function table(label, head, rows, cls) {
    return scroll(label, el('table', { class: 'st-table fa-table dr-table' + (cls ? ' ' + cls : '') }, [
      el('caption', { class: 'hd-visually-hidden', text: label }), el('thead', null, [head]), el('tbody', null, rows)
    ]));
  }
  function plainHead(cols) {
    return el('tr', null, cols.map(function (c) { return el('th', { scope: 'col', class: c[1] || null }, [el('abbr', { title: c[2] || c[0], text: c[0] })]); }));
  }
  function compare(a, b, dir) {
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    var c = typeof a === 'string' ? a.localeCompare(b) : a - b;
    return dir === 'asc' ? c : -c;
  }
  function pct(v) { return v == null ? '—' : (Math.round(v * 1000) / 10).toFixed(1) + '%'; }
  function ord(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

  function confirmBox(title, text, okLabel) {
    return new Promise(function (resolve) {
      var form = el('form', { method: 'dialog' }, [el('h2', { class: 'hd-dialog-title', text: title }), el('p', { class: 'hd-dialog-text', text: text }),
        el('div', { class: 'hd-dialog-actions' }, [
          el('button', { class: 'hd-btn', value: 'cancel', text: 'Cancel', autofocus: true }),
          el('button', { class: 'hd-btn is-primary', value: 'ok', text: okLabel })
        ])]);
      var d = el('dialog', { class: 'hd-dialog dr-dialog' }, [form]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { var v = d.returnValue; setTimeout(function () { d.remove(); }, 0); resolve(v === 'ok'); });
      d.showModal();
    });
  }

  // The Hall of Fame badge (hall-of-fame-ui.js) after a member's name
  var hofSave = null;
  function withHof(id, node) { var b = window.HDHallOfFameUI && hofSave ? window.HDHallOfFameUI.badge(hofSave, id) : null; return b ? el('span', { class: 'hof-wrap' }, [node, b]) : node; }

  function render(container, save, ctx) {
    hofSave = save;
    if (!state || state.saveId !== save.id) state = defaults(save);
    var user = save.userTeamId;
    var root = el('div', { class: 'st-root fa-root dr-root' });
    container.appendChild(root);
    var msgHost;

    function commit(fn) {
      var copy = window.HDDynasty.editableCopy(save), r;
      try { r = fn(copy); } catch (e) { say('Something went wrong; nothing was changed.'); return Promise.resolve(null); }
      if (r === false) return Promise.resolve(null);
      return window.HDSaves.update(copy).then(function () {
        save = copy;
        if (ctx && ctx.replaceSave) ctx.replaceSave(copy);
        draw();
        return r;
      }).catch(function () { say('The change couldn’t be saved.'); return null; });
    }
    // a copy changed by a commissioner action: saved like any change
    function persist(copy) {
      return window.HDSaves.update(copy).then(function () { save = copy; if (ctx && ctx.replaceSave) ctx.replaceSave(copy); draw(); });
    }
    // ['1', '1st round'], … for every round of the rules
    function roundOpts(n) { var o = []; for (var r = 1; r <= n; r++) o.push([String(r), window.HDDraftRules.roundShort(r) + ' round']); return o; }
    function say(text) { if (msgHost) msgHost.textContent = text || ''; }

    function draw() {
      var keepMsg = msgHost ? msgHost.textContent : '';
      root.textContent = '';
      var ov = DR().overview(save), st = ov.status, cur = DR().current(save);
      var running = ov.yearStatus === 'in-progress', done = ov.yearStatus === 'complete';
      if (state.tab === 'room' && !running && !done) state.tab = 'prospects';

      // banner: status, lock, Start Draft / on the clock
      var bannerText = st.message, title;
      if (running && cur) {
        var ct = teamOf(save, cur.ownerId);
        title = cur.user ? 'You’re on the clock: Round ' + cur.round + ', pick ' + cur.pick + ' (' + ord(cur.overall) + ' overall)' : 'On the clock: ' + cityName(ct) + ' · Round ' + cur.round + ', pick ' + cur.pick;
        bannerText = ov.made + ' of ' + ov.total + ' picks made.' + (ov.myPicks.length ? ' Your picks left: ' + ov.myPicks.map(function (r) { return ord(r.overall); }).join(', ') + '.' : ' You have no picks left.');
      } else title = done ? 'The ' + ov.year + ' draft is complete' : st.canStart ? 'Draft night is here' : 'The ' + ov.year + ' draft is locked';
      if (done) {
        var yd = DR().yearRec(save, ov.year);
        bannerText = (yd ? yd.selections.length + ' players drafted, ' + (yd.undrafted || []).length + ' undrafted prospects joined free agency. ' : '') + 'The next class is revealed when the new season starts.';
      }
      root.appendChild(el('div', { class: 'tr-banner dr-banner' + (st.canStart || (running && cur && cur.user) ? ' is-ready' : running || done ? '' : ' is-closed'), role: 'note' }, [
        dom.icon(st.canStart || running || done ? 'calendar' : 'lock'),
        el('div', { class: 'dr-banner-body' }, [
          el('p', { class: 'tr-banner-title', text: title }),
          el('p', { class: 'tr-banner-text', text: bannerText })
        ]),
        !running && !done ? el('button', { class: 'hd-btn is-primary dr-start', type: 'button', 'data-dr-start': '', disabled: !st.canStart, title: st.canStart ? null : st.message,
          'aria-describedby': null, text: 'Start Draft' }) : null,
        running ? el('button', { class: 'hd-btn is-primary dr-start', type: 'button', 'data-dr-tab': 'room', text: 'Draft Room' }) : null
      ]));

      var stat = function (label, value, cls, t) { return el('div', { class: 'fa-stat' + (cls ? ' ' + cls : ''), title: t || null }, [el('dt', { text: label }), el('dd', { text: value })]); };
      var statusWord = { scheduled: st.canStart ? 'Ready' : 'Locked', 'in-progress': 'In progress', complete: 'Complete', skipped: 'Not held', none: '—' }[ov.yearStatus] || '—';
      root.appendChild(el('dl', { class: 'fa-overview', 'aria-label': 'Draft overview' }, [
        stat('Draft', String(ov.year)),
        stat('Lottery', ov.lottery.label + (ov.lottery.date ? ' · ' + Sn().formatDate(ov.lottery.date, 'short') : ''), ov.lottery.key === 'completed' ? 'is-good' : '', ov.lottery.detail),
        stat('Draft night', Sn().formatDate(ov.draftDate, 'short')),
        stat(done ? 'Undrafted' : 'Eligible prospects', String(done ? ((DR().yearRec(save) || {}).undrafted || []).length : ov.prospects)),
        stat('Rounds', String(ov.rounds)),
        stat('Your picks', done ? '—' : String(ov.myPicks.length), '', ov.myPicks.map(function (r) { return 'Round ' + r.round + (r.originalTeamId !== user ? ' (via ' + (teamOf(save, r.originalTeamId) || {}).abbreviation + ')' : ''); }).join(', ')),
        stat('Status', statusWord, ov.yearStatus === 'in-progress' ? 'is-new' : st.canStart ? 'is-good' : '')
      ]));
      msgHost = el('p', { class: 'fa-msg', role: 'status', 'aria-live': 'polite', text: keepMsg });
      if (cmOn(save)) { var bar = CMU().draftBar(save, persist, say); if (bar) root.appendChild(bar); }
      root.appendChild(msgHost);

      var tabs = TABS.filter(function (t) { return t[0] !== 'room' || running || done; });
      root.appendChild(el('div', { class: 'st-tabs-row' }, [
        el('div', { class: 'sc-tabs st-views', role: 'tablist', 'aria-label': 'Draft' }, tabs.map(function (v) {
          return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === v[0]), 'data-dr-tab': v[0] }, [el('span', { text: v[1] }),
            v[0] === 'room' && running && cur && cur.user ? el('span', { class: 'tr-badge', text: '!' , 'aria-label': 'You’re on the clock' }) : null]);
        }))
      ]));
      var host = el('div', { class: 'tr-host dr-host' });
      root.appendChild(host);
      if (state.tab === 'room') drawRoom(host, ov, cur);
      else if (state.tab === 'mock') drawMock(host);
      else if (state.tab === 'order') drawOrder(host);
      else if (state.tab === 'history') drawHistory(host);
      else drawProspects(host, null);
      refocus();
    }
    function refocus() {
      var f = state.focus; state.focus = null;
      if (!f) return;
      var n = root.querySelector('[' + f[0] + '="' + f[1] + '"]');
      if (n) n.focus({ preventScroll: true });
    }

    /* --- prospects (Big Board) ---------------------------------------------------------------------- */

    function projections() {
      var m = DR().mock(save), out = {};
      m.picks.forEach(function (p) { out[p.playerId] = p; });
      return { mock: m, byId: out };
    }
    function projText(pr) {
      if (!pr) return 'Undrafted';
      return window.HDDraftRules.roundShort(pr.round) + ' rd · No. ' + pr.overall;
    }

    var COLS = [
      ['rank', 'RK', 'dr-col-rank', 'Big Board rank'], ['move', '±', null, 'Movement since the last evaluation'], ['name', 'Prospect', 'st-col-id dr-col-name'],
      ['pos', 'POS', 'st-col-text', 'Position'], ['age', 'AGE', null, 'Age today'], ['ht', 'HT', null, 'Height'], ['wt', 'WT', null, 'Weight (lb)'],
      ['nat', 'NAT', 'st-col-text', 'Nationality'], ['bg', 'PROGRAM', 'st-col-text', 'College, program or club'], ['ovr', 'OVR', null, 'Overall'], ['pot', 'POT', null, 'Potential'],
      ['proj', 'PROJ.', 'st-col-text', 'Projected spot in the mock draft (a projection)']
    ];
    function sortValue(r, key, pr) {
      var p = r.player;
      switch (key) {
        case 'rank': return r.rank; case 'move': return r.delta == null ? null : r.delta; case 'name': return p.lastName + ' ' + p.firstName;
        case 'pos': return DR().POSITIONS.indexOf(p.position); case 'age': return ageNow(save, p); case 'ht': return p.heightIn; case 'wt': return p.weightLb || null;
        case 'nat': return p.nationality || ''; case 'bg': return DR().background(p); case 'ovr': return seen(save, p).overall; case 'pot': return seen(save, p).potential;
        case 'proj': return pr[p.id] ? pr[p.id].overall : 999;
      }
      return null;
    }

    function drawProspects(host, roomCur) {
      var rows = roomCur ? DR().available(save) : DR().board(save).filter(function (r) { return r.player.prospect || r.selection; });
      if (!rows.length) {
        var y = DR().yearRec(save);
        host.appendChild(el('p', { class: 'tr-none', text: y && y.status === 'complete' ? 'This class has been drafted. The next class is revealed when the new season begins; see Draft History for the results.' : y && y.status === 'skipped' ? 'No draft was held this year (this league began after draft night). The next class is revealed when the new season begins.' : 'No prospects yet.' }));
        return;
      }
      var P = projections(), pr = P.byId;
      // Commissioner: Remove on the Big Board while the class is open; Pick for the team on the clock in the Draft Room
      var cy = DR().yearRec(save), cmCol = cmOn(save) && (roomCur ? !roomCur.user : DR().classOpen(cy));
      if (!roomCur) host.appendChild(el('p', { class: 'st-count dr-note', text: 'Prospects are ranked by ability, potential, age, size, athleticism and versatility, never by who owns the picks. Ratings don’t change before the draft, so ranks only move when an evaluation does. Projections come from the mock draft.' + (save.teamOps ? ' OVR and POT are your scouts’ read (a better Lead Scout and scouting budget read closer to the truth); true ratings show once a player is drafted.' : '') }));
      var nats = {};
      rows.forEach(function (r) { if (r.player.nationality) nats[r.player.nationality] = true; });
      host.appendChild(el('div', { class: 'st-filters dr-filters' }, [
        el('div', { class: 'hd-field st-field' }, [el('label', { class: 'hd-label', for: 'dr-q', text: 'Search' }),
          el('input', { class: 'hd-input', id: 'dr-q', type: 'search', placeholder: 'Name or program', value: state.q, 'data-dr-q': '' })]),
        select('dr-pos', 'Position', state.pos, [['', 'All']].concat(DR().POSITIONS.map(function (p) { return [p, p]; })), 'data-dr-pos'),
        select('dr-age', 'Age', state.age, [['', 'All'], ['19', '19 or younger'], ['20', '20'], ['21', '21'], ['22', '22+']], 'data-dr-age'),
        select('dr-nat', 'Nationality', state.nat, [['', 'All'], ['US', 'United States'], ['intl', 'International']].concat(Object.keys(nats).filter(function (c) { return c !== 'US'; }).sort().map(function (c) { return [c, window.HDNationalities.countryName(c)]; })), 'data-dr-nat'),
        select('dr-ovr', 'OVR', state.ovr, [['', 'Any'], ['50', '50+'], ['55', '55+'], ['60', '60+'], ['65', '65+'], ['70', '70+']], 'data-dr-ovr'),
        select('dr-pot', 'POT', state.pot, [['', 'Any'], ['60', '60+'], ['70', '70+'], ['80', '80+'], ['90', '90+']], 'data-dr-potf'),
        roomCur ? null : select('dr-round', 'Projected', state.round, [['', 'All']].concat(roundOpts(DR().overview(save).rounds)).concat([['u', 'Undrafted']]), 'data-dr-round')
      ]));
      var q = state.q.trim().toLowerCase();
      var list = rows.filter(function (r) {
        var p = r.player, a = ageNow(save, p), x = pr[p.id];
        if (q && (Id().fullName(p) + ' ' + DR().background(p)).toLowerCase().indexOf(q) === -1) return false;
        if (state.pos && p.position !== state.pos) return false;
        if (state.age && (state.age === '19' ? a > 19 : state.age === '22' ? a < 22 : a !== +state.age)) return false;
        if (state.nat && (state.nat === 'intl' ? p.nationality === 'US' : p.nationality !== state.nat)) return false;
        if (state.ovr && seen(save, p).overall < +state.ovr) return false;
        if (state.pot && seen(save, p).potential < +state.pot) return false;
        if (!roomCur && state.round && (state.round === 'u' ? !!x : !x || String(x.round) !== state.round)) return false;
        return true;
      });
      list.sort(function (a, b) { return compare(sortValue(a, state.sort.key, pr), sortValue(b, state.sort.key, pr), state.sort.dir) || a.rank - b.rank; });
      host.appendChild(el('p', { class: 'st-count', 'aria-live': 'polite', text: list.length + ' of ' + rows.length + ' prospects' }));
      var cols = COLS.slice();
      if (roomCur) cols = cols.filter(function (c) { return c[0] !== 'proj'; });
      var head = el('tr', null, cols.map(function (c) {
        var active = state.sort.key === c[0];
        return el('th', { scope: 'col', class: c[2] || null, 'aria-sort': active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : null }, [
          el('button', { class: 'st-sort', type: 'button', 'data-dr-sort': c[0], title: c[3] || c[1] }, [el('abbr', { title: c[3] || c[1], text: c[1] }), el('span', { class: 'st-arrow', 'aria-hidden': 'true', text: active ? (state.sort.dir === 'asc' ? '▲' : '▼') : '' })])
        ]);
      }).concat(roomCur && roomCur.user ? [el('th', { scope: 'col' }, [el('span', { class: 'hd-visually-hidden', text: 'Draft' })])] : [])
        .concat(cmCol ? [el('th', { scope: 'col', class: 'cm-col' }, [el('span', { class: 'hd-visually-hidden', text: 'Commissioner' })])] : []));
      var body = list.map(function (r, i) {
        var p = r.player, sel = r.selection;
        var sub = sel ? 'Drafted ' + ord(sel.overall) + ' · ' + ((teamOf(save, sel.teamId) || {}).abbreviation || '') : 'Prospect · ' + (p.prospect ? p.prospect.year + ' Draft' : '');
        var cells = [
          el('td', { class: 'dr-col-rank', text: String(r.rank) }), moveCell(r), playerCell(p, sub),
          el('td', { class: 'st-col-text', text: p.position }), el('td', { text: String(ageNow(save, p)) }), el('td', { text: height(p) }), el('td', { text: p.weightLb ? String(p.weightLb) : '—' }),
          natCell(p), el('td', { class: 'st-col-text dr-bg', text: DR().background(p) }), ratingCell(seen(save, p).overall), ratingCell(seen(save, p).potential)
        ];
        if (!roomCur) cells.push(el('td', { class: 'st-col-text', text: sel ? 'Drafted' : projText(pr[p.id]) }));
        if (roomCur && roomCur.user) cells.push(el('td', { class: 'tr-col-act' }, [el('button', { class: 'hd-btn is-primary tr-mini', type: 'button', 'data-dr-pick': p.id, 'aria-label': 'Draft ' + Id().fullName(p), text: 'Draft' })]));
        if (cmCol) cells.push(el('td', { class: 'tr-col-act cm-col' }, sel || !p.prospect ? [] : roomCur
          ? [el('button', { class: 'hd-btn cm-btn-gold tr-mini', type: 'button', 'data-cm-dr-pick': p.id, 'aria-label': 'Commissioner: pick ' + Id().fullName(p) + ' for the ' + cityName(teamOf(save, roomCur.ownerId)), text: 'Pick' })]
          : [el('button', { class: 'hd-btn cm-btn-danger tr-mini', type: 'button', 'data-cm-dr-remove': p.id, 'aria-label': 'Commissioner: remove ' + Id().fullName(p) + ' from the class', text: 'Remove' })]));
        return el('tr', { class: (i % 2 ? 'is-alt' : '') + (sel ? ' is-off' : '') }, cells);
      });
      host.appendChild(table(roomCur ? 'Available prospects' : 'Big Board', head, body));
    }

    /* --- draft room ------------------------------------------------------------------------------------- */

    function drawRoom(host, ov, cur) {
      var y = DR().yearRec(save), sels = (y && y.selections) || [];
      if (cur) {
        var t = teamOf(save, cur.ownerId), mine = ov.myPicks.length;
        host.appendChild(el('section', { class: 'hd-panel dr-clock' + (cur.user ? ' is-user' : ''), 'aria-label': 'On the clock' }, [
          el('div', { class: 'dr-clock-team' }, [
            t && t.logo ? el('img', { src: t.logo, alt: '', width: '44', height: '44' }) : null,
            el('div', null, [
              el('p', { class: 'hd-eyebrow', text: 'Round ' + cur.round + ' · Pick ' + cur.pick + ' · ' + ord(cur.overall) + ' overall' }),
              el('p', { class: 'dr-clock-name', text: (cur.user ? 'You’re on the clock: ' : 'On the clock: ') + cityName(t) }),
              cur.originalTeamId !== cur.ownerId ? el('p', { class: 'fa-sub', text: 'Pick acquired from ' + cityName(teamOf(save, cur.originalTeamId)) }) : null
            ])
          ]),
          el('div', { class: 'dr-clock-actions' }, [
            el('button', { class: 'hd-btn', type: 'button', 'data-dr-sim': 'next', disabled: cur.user, title: cur.user ? 'It’s your pick' : null, text: 'Simulate Next Pick' }),
            el('button', { class: 'hd-btn', type: 'button', 'data-dr-sim': 'mine', disabled: cur.user || !mine, title: !mine ? 'You have no picks left' : null, text: 'Simulate Until My Pick' }),
            el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-dr-sim': 'rest', text: 'Simulate Remaining Draft' })
          ])
        ]));
        if (cur.user) host.appendChild(el('p', { class: 'dr-hint', text: 'Choose a prospect below. Every pick is final and joins your roster on a rookie contract (first round: rookie scale; second round: two-year minimum, second year non-guaranteed).' }));
        drawProspects(host, cur);
        var upcoming = DR().order(save).rows.filter(function (r) { return !r.selection; }).slice(cur.user ? 1 : 1, 11);
        if (upcoming.length) {
          host.appendChild(el('h3', { class: 'tr-h3', text: 'Up next' }));
          host.appendChild(table('Upcoming picks', plainHead([['PICK'], ['RD'], ['TEAM', 'st-col-text']]), upcoming.map(function (r) {
            return el('tr', { class: r.ownerId === user ? 'is-user' : null }, [el('td', { text: String(r.overall) }), el('td', { text: String(r.round) }),
              el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, r.ownerId), r.originalTeamId !== r.ownerId ? 'via ' + (teamOf(save, r.originalTeamId) || {}).abbreviation : null)])]);
          }), 'dr-compact'));
        }
      } else {
        host.appendChild(el('p', { class: 'tr-ok', text: 'The ' + y.year + ' draft is complete: ' + sels.length + ' players drafted, ' + (y.undrafted || []).length + ' undrafted prospects joined free agency.' }));
      }
      var mineSel = sels.filter(function (s) { return s.teamId === user; });
      if (mineSel.length) {
        host.appendChild(el('h3', { class: 'tr-h3', text: 'Your picks' }));
        host.appendChild(selectionTable('Your picks', mineSel));
      }
      if (sels.length) {
        host.appendChild(el('h3', { class: 'tr-h3', text: cur ? 'Completed picks (latest first)' : 'All picks' }));
        host.appendChild(selectionTable('Completed picks', cur ? sels.slice().reverse() : sels));
      }
    }
    function selectionTable(label, sels) {
      return table(label, plainHead([['PICK'], ['RD'], ['TEAM', 'st-col-text'], ['Player', 'st-col-id dr-col-name'], ['POS', 'st-col-text'], ['AGE'], ['OVR'], ['POT'], ['PROGRAM', 'st-col-text'], ['BOARD', null, 'Big Board rank']]),
        sels.map(function (s) {
          var p = window.HDDraft.prospectById(save, s.playerId) || (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || []).filter(function (x) { return x.id === s.playerId; })[0];
          return el('tr', { class: s.teamId === user ? 'is-user' : null }, [
            el('td', null, [document.createTextNode(String(s.overall)), s.commissioner && CMU() ? CMU().tag('Commissioner’s selection') : null]), el('td', { text: String(s.round) }),
            el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, s.teamId), s.originalTeamId !== s.teamId ? 'via ' + (teamOf(save, s.originalTeamId) || {}).abbreviation : null)]),
            p ? playerCell(p, s.auto ? 'Picked automatically' : null) : el('th', { scope: 'row', class: 'st-col-id', text: s.name }),
            el('td', { class: 'st-col-text', text: s.position }), el('td', { text: String(s.age) }), ratingCell(s.ovr), ratingCell(s.pot),
            el('td', { class: 'st-col-text dr-bg', text: s.background }), el('td', { text: s.rank ? String(s.rank) : '—' })
          ]);
        }));
    }

    /* --- mock draft --------------------------------------------------------------------------------------- */

    function drawMock(host) {
      var y = DR().yearRec(save);
      if (!y || y.status === 'complete' || y.status === 'skipped') { host.appendChild(el('p', { class: 'tr-none', text: 'No mock draft: ' + (y && y.status === 'complete' ? 'the draft is complete (see Draft History).' : 'there’s no class to project yet.') })); return; }
      var m = DR().mock(save);
      var lab = { projected: 'Projection from the standings to date. The lottery isn’t simulated: lottery teams are listed by record.', final: 'Final standings; the lottery hasn’t been held, so lottery teams are listed by record.', official: 'Official order after the lottery.' }[m.mode] || '';
      host.appendChild(el('p', { class: 'tr-banner-text dr-proj', text: 'Projection only — no pick is made and no roster changes. ' + lab + ' Updated ' + (m.date ? Sn().formatDate(m.date, 'medium') : '—') + '; it changes only when the standings, pick owners, rosters or evaluations do.' }));
      var head = plainHead([['PICK'], ['TEAM', 'st-col-text'], ['Prospect', 'st-col-id dr-col-name'], ['POS', 'st-col-text'], ['AGE'], ['OVR'], ['POT'], ['PROGRAM', 'st-col-text'], ['FIT', 'st-col-text dr-col-fit', 'Projected fit']]);
      [1, 2].forEach(function (rd) {
        var picks = m.picks.filter(function (x) { return x.round === rd; });
        if (!picks.length) return;
        host.appendChild(el('h3', { class: 'tr-h3', text: rd === 1 ? 'Round 1' : 'Round 2' }));
        host.appendChild(table('Mock draft, round ' + rd, head.cloneNode(true), picks.map(function (x) {
          var p = window.HDDraft.prospectById(save, x.playerId) || (save.players || []).filter(function (q) { return q.id === x.playerId; })[0];
          if (!p) return null;
          return el('tr', { class: x.teamId === user ? 'is-user' : null }, [
            el('td', { text: String(x.overall) }),
            el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, x.teamId), x.originalTeamId !== x.teamId ? 'via ' + (teamOf(save, x.originalTeamId) || {}).abbreviation : null)]),
            playerCell(p, x.made ? 'Selected' : x.rank ? 'Big Board No. ' + x.rank : null), el('td', { class: 'st-col-text', text: p.position }), el('td', { text: String(ageNow(save, p)) }),
            ratingCell(seen(save, p).overall), ratingCell(seen(save, p).potential), el('td', { class: 'st-col-text dr-bg', text: DR().background(p) }), el('td', { class: 'st-col-text dr-col-fit', text: x.fit })
          ]);
        }).filter(Boolean)));
      });
    }

    /* --- draft order + lottery ------------------------------------------------------------------------------ */

    function drawOrder(host) {
      var o = DR().order(save), lot = DR().lotteryStatus(save), y = DR().yearRec(save);
      if (!o.rows.length) { host.appendChild(el('p', { class: 'tr-none', text: 'No draft order: ' + (y && y.status === 'skipped' ? 'no draft was held this year.' : 'there’s no draft yet.') })); return; }
      var L = y && y.lottery, rg = save.commissioner && save.commissioner.lottery;
      var rigNote = !L && rg && y && rg.year === y.year && cmOn(save) ? 'Commissioner: ' + Object.keys(rg.locks).length + (Object.keys(rg.locks).length === 1 ? ' position is' : ' positions are') + ' locked for this lottery.' : null;
      var force = (save.commissioner && save.commissioner.draftForce) || {}, cmEdit = cmOn(save) && y && (y.status === 'scheduled' || y.status === 'in-progress');
      host.appendChild(el('section', { class: 'hd-panel dr-lottery', 'aria-label': 'Draft lottery' }, [
        el('div', { class: 'dr-lottery-head' }, [
          el('div', null, [el('p', { class: 'hd-eyebrow' }, [document.createTextNode('Draft lottery'), L && L.rigged && CMU() ? CMU().tag('Lottery set by the commissioner') : null]),
            el('p', { class: 'dr-lottery-status', text: lot.label }), el('p', { class: 'fa-sub', text: lot.detail }),
            rigNote ? el('p', { class: 'cm-hint cm-rig-note', text: rigNote }) : null]),
          lot.key === 'awaiting' ? el('button', { class: 'hd-btn is-primary', type: 'button', 'data-dr-lottery': '', text: 'Hold the Lottery' }) : null
        ]),
        L ? el('ol', { class: 'dr-lottery-results' }, L.drawn.map(function (id, i) {
          var t = teamOf(save, id), seed = L.teams.indexOf(id) + 1, jump = seed - (i + 1);
          return el('li', { class: id === user ? 'is-user' : null }, [
            el('span', { class: 'dr-lr-pick', text: 'No. ' + (i + 1) }), teamBadge(t),
            el('span', { class: 'fa-sub', text: 'pre-lottery No. ' + seed + ' · ' + pct(L.odds[id] && L.odds[id][0]) + ' at No. 1' }),
            jump > 0 ? el('span', { class: 'dr-move is-up' }, [el('span', { 'aria-hidden': 'true', text: '▲' }), el('span', { text: String(jump) })]) : null
          ]);
        })) : null
      ]));
      host.appendChild(el('p', { class: 'st-count', text: o.label + (o.mode === 'projected' ? '. Provisional: lottery eligibility and odds follow the current standings.' : o.mode === 'final' ? '. Lottery teams are the teams out of the playoffs (play-in losers included).' : '.') + ' Protections: every pick is Unprotected.' }));
      var draws = L ? L.drawn.length : 4;
      var head = plainHead([['PICK'], ['RD'], ['ORIGINAL', 'st-col-text', 'Original team'], ['OWNER', 'st-col-text', 'Current owner'], ['RECORD'], ['LOTTERY', 'st-col-text', 'Lottery eligible'],
        ['ODDS', 'st-col-text', 'Chance at No. 1 · top ' + draws], ['PROTECTION', 'st-col-text'], ['STATUS', 'st-col-text']].concat(cmEdit ? [['CM', 'cm-col', 'Commissioner'] ] : []));
      [1, 2].forEach(function (rd) {
        var rows = o.rows.filter(function (r) { return r.round === rd; });
        host.appendChild(el('h3', { class: 'tr-h3', text: rd === 1 ? 'Round 1' : 'Round 2' }));
        host.appendChild(table('Draft order, round ' + rd, head.cloneNode(true), rows.map(function (r) {
          var top = r.odds ? r.odds.reduce(function (s, v) { return s + v; }, 0) : null;
          var stt = r.selection ? 'Selected: ' + r.selection.name : r.status;
          var fp = !r.selection && force[r.pickId] ? DR().prospectById(save, force[r.pickId]) : null;
          return el('tr', { class: (r.ownerId === user ? 'is-user' : '') + (r.status === 'On the clock' ? ' is-clock' : '') }, [
            el('td', null, [r.pickId ? wstar('pick', r.pickId, 'the No. ' + r.overall + ' pick in the ' + o.year + ' draft', el('span', { text: String(r.overall) })) : String(r.overall)]), el('td', { text: String(r.round) }),
            el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, r.originalTeamId))]),
            el('td', { class: 'st-col-text' }, [r.ownerId !== r.originalTeamId ? teamBadge(teamOf(save, r.ownerId)) : muted('Same')]),
            el('td', { text: r.record.w + '–' + r.record.l }),
            el('td', { class: 'st-col-text', text: rd === 1 ? (r.lottery ? 'Yes' + (r.seed ? ' (No. ' + r.seed + ')' : '') : 'No') : '—' }),
            el('td', { class: 'st-col-text', text: r.odds ? pct(r.odds[0]) + ' · ' + pct(top) : '—' }),
            el('td', { class: 'st-col-text', text: r.protection }),
            el('td', { class: 'st-col-text dr-status' + (r.status === 'Projected' || r.status === 'Lottery pending' ? ' is-proj' : '') }, [document.createTextNode(stt),
              r.selection && r.selection.commissioner && CMU() ? CMU().tag('Commissioner’s selection') : null,
              fp ? el('span', { class: 'cm-forced' }, [CMU().tag('Forced selection'), document.createTextNode(' ' + Id().fullName(fp))]) : null]),
            cmEdit ? el('td', { class: 'tr-col-act cm-col' }, r.selection || r.pickStatus !== 'active' ? [] : [el('button', { class: 'hd-btn cm-btn-gold tr-mini', type: 'button', 'data-cm-dr-edit': r.pickId, 'aria-haspopup': 'dialog', 'aria-label': 'Commissioner: pick ' + r.overall, text: 'Edit' })]) : null
          ]);
        })));
      });
    }

    /* --- history ---------------------------------------------------------------------------------------------- */

    function drawHistory(host) {
      var years = DR().historyYears(save);
      if (!years.length) { host.appendChild(el('p', { class: 'tr-none', text: 'No draft records yet.' })); return; }
      if (state.histYear == null || years.indexOf(state.histYear) === -1) state.histYear = years[0];
      host.appendChild(el('div', { class: 'st-filters' }, [select('dr-hy', 'Draft', state.histYear, years.map(function (yv) { return [yv, yv + ' Draft']; }), 'data-dr-hyear')]));
      var h = DR().history(save, state.histYear);
      host.appendChild(el('p', { class: 'st-count', text: h.league ? 'Draft-day age, OVR and POT are as recorded on draft night and never change; current ratings and team are shown apart.' : 'Drafted before this league began: these come from the players’ career backgrounds, and no ratings were recorded on draft night.' }));
      var head = plainHead([['PICK'], ['RD'], ['TEAM', 'st-col-text', 'Drafted by'], ['Player', 'st-col-id dr-col-name'], ['POS', 'st-col-text'], ['AGE', null, 'Age at the draft'],
        ['DRAFT OVR', null, 'Overall on draft night'], ['DRAFT POT', null, 'Potential on draft night'], ['NOW', 'st-col-text', 'Current team'], ['OVR', null, 'Current overall'], ['POT', null, 'Current potential'], ['CAREER', 'st-col-text', 'Regular-season career: games · points / rebounds / assists per game']]);
      host.appendChild(table(state.histYear + ' draft', head, h.rows.map(function (r) {
        var p = r.current.player, ct = r.current.status === 'active' ? teamOf(save, r.current.teamId) : null;
        var now = ct ? teamBadge(ct) : muted(r.current.status === 'retired' ? 'Retired' : r.current.status === 'free-agent' ? 'Free agent' : '—');
        return el('tr', { class: r.teamId === user ? 'is-user' : null }, [
          el('td', { text: String(r.overall) }), el('td', { text: String(r.round) }),
          el('td', { class: 'st-col-text' }, [r.teamId ? teamBadge(teamOf(save, r.teamId)) : el('span', { text: r.teamName })]),
          p ? playerCell(p, r.background) : el('th', { scope: 'row', class: 'st-col-id', text: r.name }),
          el('td', { class: 'st-col-text', text: r.position }), el('td', { text: r.ageAtDraft == null ? '—' : String(r.ageAtDraft) }),
          ratingCell(r.ovrAtDraft), ratingCell(r.potAtDraft), el('td', { class: 'st-col-text' }, [now]), ratingCell(r.current.overall), ratingCell(r.current.potential),
          el('td', { class: 'st-col-text', text: r.career ? r.career.g + ' G · ' + r.career.ppg.toFixed(1) + ' / ' + r.career.rpg.toFixed(1) + ' / ' + r.career.apg.toFixed(1) : '—' })
        ]);
      })));
    }

    /* --- events -------------------------------------------------------------------------------------------------- */

    function simulate(kind) {
      var ov = DR().overview(save), mine = ov.myPicks.length;
      var go = kind !== 'rest' || !mine ? Promise.resolve(true)
        : confirmBox('Simulate the rest of the draft?', 'You still have ' + mine + (mine === 1 ? ' pick' : ' picks') + ' (' + ov.myPicks.map(function (r) { return ord(r.overall); }).join(', ') + '). They’ll be made automatically, the way a CPU team would pick. This can’t be undone.', 'Simulate Draft');
      go.then(function (ok) {
        if (!ok) return;
        var res = null;
        commit(function (copy) {
          res = kind === 'next' ? DR().simNext(copy) : kind === 'mine' ? DR().simUntilUser(copy) : DR().simRemaining(copy, { includeUser: true });
          return res;
        }).then(function (r) {
          if (!r) return;
          var y = DR().yearRec(save);
          if (y && y.status === 'complete') say('The draft is complete.');
          else if (DR().current(save) && DR().current(save).user) say('You’re on the clock.');
          else say(kind === 'next' && r.selection ? r.selection.name + ' goes ' + ord(r.selection.overall) + ' to ' + cityName(teamOf(save, r.selection.teamId)) + '.' : '');
        });
      });
    }

    root.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t || !root.contains(t)) return;
      var v;
      if ((v = t.getAttribute('data-dr-tab'))) { state.tab = v; state.focus = ['data-dr-tab', v]; draw(); return; }
      if ((v = t.getAttribute('data-dr-sort'))) {
        state.focus = ['data-dr-sort', v];
        state.sort = state.sort.key === v ? { key: v, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: v, dir: ['rank', 'name', 'pos', 'nat', 'bg', 'proj', 'age'].indexOf(v) !== -1 ? 'asc' : 'desc' };
        draw(); return;
      }
      if (t.hasAttribute('data-dr-start')) {
        commit(function (copy) { var r = DR().start(copy); if (!r.ok) { say(r.message); return false; } return r; }).then(function (r) { if (r) { state.tab = 'room'; draw(); say('The draft is under way.'); } });
        return;
      }
      if (t.hasAttribute('data-dr-lottery')) {
        commit(function (copy) { var r = DR().runLottery(copy); return r.ran ? r : false; }).then(function (r) {
          if (r) { var w = teamOf(save, r.lottery.order[0]); say(cityName(w) + ' win the draft lottery.'); }
        });
        return;
      }
      if ((v = t.getAttribute('data-dr-sim'))) { simulate(v); return; }
      if ((v = t.getAttribute('data-cm-dr-edit'))) { CMU().pickDialog(save, v, persist, say); return; }
      if ((v = t.getAttribute('data-cm-dr-remove'))) { CMU().prospectAction(save, 'remove', v, persist, say); return; }
      if ((v = t.getAttribute('data-cm-dr-pick'))) { CMU().prospectAction(save, 'pick', v, persist, say); return; }
      if ((v = t.getAttribute('data-dr-pick'))) {
        var p = DR().prospectById(save, v); if (!p) return;
        var cur = DR().current(save);
        confirmBox('Draft ' + Id().fullName(p) + '?', Id().fullName(p) + ' (' + p.position + ', ' + DR().background(p) + ', ' + seen(save, p).overall + ' OVR / ' + seen(save, p).potential + ' POT by your scouts) with the ' + ord(cur.overall) + ' pick. The rookie contract is signed tonight. This can’t be undone.', 'Draft').then(function (ok) {
          if (!ok) return;
          commit(function (copy) { var r = DR().select(copy, v, { user: true }); if (!r.ok) { say('That pick couldn’t be made (' + r.reason + ').'); return false; } return r; })
            .then(function (r) { if (r) say('You selected ' + r.selection.name + ' ' + ord(r.selection.overall) + ' overall.'); });
        });
      }
    });
    root.addEventListener('change', function (e) {
      var t = e.target, map = { 'data-dr-pos': 'pos', 'data-dr-age': 'age', 'data-dr-nat': 'nat', 'data-dr-ovr': 'ovr', 'data-dr-potf': 'pot', 'data-dr-round': 'round' };
      for (var k in map) if (t.hasAttribute(k)) { state[map[k]] = t.value; state.focus = [k, '']; draw(); return; }
      if (t.hasAttribute('data-dr-hyear')) { state.histYear = +t.value; state.focus = ['data-dr-hyear', '']; draw(); }
    });
    var qTimer = null;
    root.addEventListener('input', function (e) {
      if (!e.target.hasAttribute('data-dr-q')) return;
      var val = e.target.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () {
        state.q = val; draw();
        var n = root.querySelector('[data-dr-q]'); if (n) { n.focus({ preventScroll: true }); n.setSelectionRange(val.length, val.length); }
      }, 200);
    });

    draw();
  }

  /** Opens Draft History on draft year D next time it renders (League History links). */
  function showYear(save, D) { state = defaults(save); state.tab = 'history'; state.histYear = D; }

  window.HDDraftUI = { render: render, showYear: showYear };
})();
