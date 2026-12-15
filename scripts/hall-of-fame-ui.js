/* ==========================================================================
   HOOPS DYNASTY — Hall of Fame (UI)
   Lays out HDHallOfFame (scripts/hall-of-fame.js) and HDRetiredPlayers
   (scripts/retired-players.js), which own every value. Styles:
   styles/hall-of-fame.css (gold only for confirmed members: --award-gold).

   - render(container, save, ctx): the Hall of Fame section. A summary (members,
     most recent class, next ceremony, eligible candidates) and three sub-tabs:
       Inductees (default): every member by class, as cards (portrait, career
         span, class, retirement age, seasons, games, totals, per-game averages,
         honors, championships, league records, former franchises, the career
         summary) or a compact sortable table; search and filters for class,
         position, nationality, franchise and era (decade of the debut). Empty
         state for a young league.
       Eligible Players: the candidates for the next ceremony (waiting period
         served, a career worth considering), with a qualitative assessment and
         its reasons. No gold: they aren't members.
       Retired Players: the archive (HDRetiredPlayersUI.render).
   - showClass(save) -> Promise: the induction announcement for the newest
     unseen class (black and gold), one page per inductee.
   - badge(save, id): a small gold "HOF" mark for members (null otherwise).
   - profileLine(save, p): "Hall of Fame — Class of 2043" for members.
   - franchiseSection(save, teamId): Team History's franchise Hall of Fame.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  var DASH = '—';
  function HF() { return window.HDHallOfFame; }
  function RP() { return window.HDRetiredPlayers; }
  function Sn() { return window.HDSeason; }
  function num(n) { return n == null ? DASH : Number(n).toLocaleString('en-US'); }
  function one(n) { return n == null ? DASH : n.toFixed(1); }
  function seasonLabel(y) { return y == null ? DASH : Sn().label(y); }
  function fullName(p) { return ((p.firstName || '') + ' ' + (p.lastName || '')).trim(); }
  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function countryName(code) { return code && window.HDPlayerBio ? window.HDPlayerBio.countryName(code) : code || DASH; }
  function span(r) { return r.debutSeason != null ? seasonLabel(r.debutSeason) + ' to ' + seasonLabel(r.finalSeason != null ? r.finalSeason : r.retiredSeason) : DASH; }

  var HONOR_TEXT = [['MVP', 'MVP', 'MVPs'], ['FMVP', 'Finals MVP', 'Finals MVPs'], ['DPOY', 'DPOY', 'DPOYs'], ['ALL1', 'All-League 1st', 'All-League 1st'], ['ALL2', 'All-League 2nd', 'All-League 2nd'],
    ['ALL3', 'All-League 3rd', 'All-League 3rd'], ['AS', 'All-Star', 'All-Star'], ['DEF1', 'All-Defensive 1st', 'All-Defensive 1st'], ['DEF2', 'All-Defensive 2nd', 'All-Defensive 2nd'], ['CHAMP', 'Champion', 'Championships']];
  function honorChips(honors) {
    return HONOR_TEXT.filter(function (h) { return honors[h[0]] && honors[h[0]].length; }).map(function (h) {
      var n = honors[h[0]].length;
      return n === 1 ? h[1] : n + '× ' + h[2];
    });
  }

  /* --- small pieces used elsewhere --------------------------------------------- */

  function badge(save, id) {
    var m = HF() && HF().member(save, id);
    return m ? el('abbr', { class: 'hof-badge', title: 'Hall of Fame — Class of ' + m.classYear, text: 'HOF' }) : null;
  }
  function profileLine(save, p) {
    var m = p && HF() && HF().member(save, p.id);
    return m ? el('p', { class: 'hof-line' }, [dom.icon('trophy'), el('span', { text: 'Hall of Fame — Class of ' + m.classYear })]) : null;
  }

  /* --- section ---------------------------------------------------------------- */

  var state = null;
  function defaults(save) {
    return { saveId: save.id, tab: 'inductees', view: 'cards', q: '', cls: '', position: '', nationality: '', teamId: '', era: '', sort: { key: 'class', dir: 'desc' } };
  }

  function select(id, label, value, opts, key) {
    return el('div', { class: 'hd-field st-field' }, [
      el('label', { class: 'hd-label', for: id, text: label }),
      el('div', { class: 'hd-select-wrap' }, [
        el('select', { class: 'hd-select', id: id, 'data-hf-set': key }, opts.map(function (o) { return el('option', { value: o[0], text: o[1], selected: String(o[0]) === String(value) }); }))
      ])
    ]);
  }

  // Members with their archive row and evaluation (summary, records)
  function memberRows(save) {
    var h = save.hallOfFame;
    if (!h || !h.members) return [];
    var byId = {};
    RP().rows(save).forEach(function (r) { byId[r.id] = r; });
    return Object.keys(h.members).map(function (id) {
      var r = byId[id], p = (save.retiredPlayers || []).filter(function (x) { return x.id === id; })[0];
      if (!r || !p) return null;
      return { row: r, player: p, member: h.members[id] };
    }).filter(Boolean);
  }

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = defaults(save);
    var root = el('div', { class: 'st-root hf-root' });
    container.appendChild(root);
    var S = HF().settings(save), next = HF().nextCeremony(save);
    var members = memberRows(save);
    var classes = save.hallOfFame && save.hallOfFame.classes ? Object.keys(save.hallOfFame.classes).map(Number).sort(function (a, b) { return b - a; }) : [];
    var latest = classes.filter(function (y) { return save.hallOfFame.classes[y].inductees.length; })[0];
    var eligible = next ? HF().candidates(save, next.classYear) : [];

    function stat(label, value) { return el('div', { class: 'hf-stat' }, [el('dt', { text: label }), el('dd', { text: value })]); }
    root.appendChild(el('dl', { class: 'hf-overview', 'aria-label': 'Hall of Fame' }, [
      stat('Members', String(members.length)),
      stat('Most recent class', latest ? 'Class of ' + latest + ' (' + save.hallOfFame.classes[latest].inductees.length + ')' : DASH),
      stat('Next ceremony', next ? Sn().formatDate(next.date, 'medium') + ' · Class of ' + next.classYear : 'Off (League Rules)'),
      stat('Eligible candidates', next ? String(eligible.length) : DASH)
    ]));
    root.appendChild(el('div', { class: 'st-tabs-row' }, [
      el('div', { class: 'sc-tabs st-views', role: 'tablist', 'aria-label': 'Hall of Fame' }, [['inductees', 'Inductees'], ['eligible', 'Eligible Players'], ['retired', 'Retired Players']].map(function (t) {
        return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === t[0]), 'data-hf-tab': t[0], text: t[1] });
      }))
    ]));
    var host = el('div', { class: 'hf-host' });
    root.appendChild(host);

    function draw() {
      host.textContent = '';
      root.querySelectorAll('[data-hf-tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b.getAttribute('data-hf-tab') === state.tab)); });
      if (state.tab === 'retired') { window.HDRetiredPlayersUI.render(host, save, ctx); return; }
      if (state.tab === 'eligible') { drawEligible(); return; }
      drawInductees();
    }

    /* inductees */
    function drawInductees() {
      if (!members.length) {
        host.appendChild(el('div', { class: 'hf-empty' }, [
          dom.icon('trophy'),
          el('p', { text: 'The Hall of Fame has no inductees yet. Great careers will be honored as your league’s history unfolds.' }),
          el('p', { class: 'hf-empty-note', text: S.enabled ? 'Retired players become eligible ' + S.wait + (S.wait === 1 ? ' year' : ' years') + ' after retiring; the ceremony is held every offseason ' + (S.timing === 'after-finals' ? 'right after the Finals' : 'after the draft and free agency') + '.'
            : 'The Hall of Fame is turned off in League Rules.' })
        ]));
        return;
      }
      var teams = {}, nats = {}, eras = {};
      members.forEach(function (m) { m.row.teamIds.forEach(function (id) { teams[id] = true; }); if (m.row.nationality) nats[m.row.nationality] = true; if (m.row.debutSeason != null) eras[Math.floor(m.row.debutSeason / 10) * 10] = true; });
      host.appendChild(el('div', { class: 'st-filters' }, [
        el('div', { class: 'hd-field st-field st-search' }, [
          el('label', { class: 'hd-label', for: 'hf-search', text: 'Search' }),
          el('input', { class: 'hd-input', id: 'hf-search', type: 'search', autocomplete: 'off', placeholder: 'Player', value: state.q, 'data-hf-search': '' })
        ]),
        select('hf-class', 'Induction class', state.cls, [['', 'All classes']].concat(classes.filter(function (y) { return save.hallOfFame.classes[y].inductees.length; }).map(function (y) { return [String(y), 'Class of ' + y]; })), 'cls'),
        select('hf-pos', 'Position', state.position, [['', 'All positions']].concat(RP().POSITIONS.map(function (p) { return [p, p]; })), 'position'),
        select('hf-nat', 'Nationality', state.nationality, [['', 'All nationalities']].concat(Object.keys(nats).map(function (c) { return [c, countryName(c)]; }).sort(function (a, b) { return a[1].localeCompare(b[1]); })), 'nationality'),
        select('hf-team', 'Franchise', state.teamId, [['', 'All franchises']].concat((save.teams || []).filter(function (t) { return teams[t.id]; }).map(function (t) { return [t.id, t.fullName]; }).sort(function (a, b) { return a[1].localeCompare(b[1]); })), 'teamId'),
        select('hf-era', 'Career era', state.era, [['', 'All eras']].concat(Object.keys(eras).map(Number).sort().map(function (d) { return [String(d), 'Debuted in the ' + d + 's']; })), 'era')
      ]));
      host.appendChild(el('div', { class: 'st-actions' }, [
        el('div', { class: 'hd-segmented hf-view', role: 'radiogroup', 'aria-label': 'View' }, [['cards', 'Cards'], ['table', 'Table']].map(function (v) {
          return el('label', null, [el('input', { type: 'radio', name: 'hf-view', value: v[0], checked: state.view === v[0], 'data-hf-view': '' }), el('span', { text: v[1] })]);
        })),
        el('button', { class: 'hd-btn is-quiet st-reset', type: 'button', 'data-hf-reset': '', text: 'Reset filters' })
      ]));
      var list = members.filter(function (m) {
        var r = m.row, q = state.q.trim().toLowerCase();
        if (q && r.name.toLowerCase().indexOf(q) === -1) return false;
        if (state.cls && m.member.classYear !== Number(state.cls)) return false;
        if (state.position && r.position !== state.position) return false;
        if (state.nationality && r.nationality !== state.nationality) return false;
        if (state.teamId && r.teamIds.indexOf(state.teamId) === -1) return false;
        if (state.era && (r.debutSeason == null || Math.floor(r.debutSeason / 10) * 10 !== Number(state.era))) return false;
        return true;
      });
      host.appendChild(el('p', { class: 'st-count', role: 'status', text: list.length + ' of ' + members.length + (members.length === 1 ? ' member' : ' members') + '.' }));
      if (!list.length) { host.appendChild(el('p', { class: 'hf-none', text: 'No members match these filters.' })); return; }
      if (state.view === 'table') { drawTable(list); return; }
      var byClass = {};
      list.forEach(function (m) { (byClass[m.member.classYear] = byClass[m.member.classYear] || []).push(m); });
      Object.keys(byClass).map(Number).sort(function (a, b) { return b - a; }).forEach(function (y) {
        host.appendChild(el('h2', { class: 'hf-class-head' }, [dom.icon('trophy'), el('span', { text: 'Class of ' + y })]));
        host.appendChild(el('div', { class: 'hf-cards' }, byClass[y].sort(function (a, b) { return b.row.pts - a.row.pts; }).map(function (m) { return card(save, m); })));
      });
    }

    function drawTable(list) {
      var cols = [['name', 'Player', 'st-col-id hf-col-name'], ['class', 'CLASS', 'st-col-text'], ['pos', 'POS', 'st-col-text'], ['span', 'CAREER', 'st-col-text'], ['seasons', 'SEAS'],
        ['g', 'G'], ['pts', 'PTS'], ['trb', 'REB'], ['ast', 'AST'], ['ppg', 'PPG'], ['honors', 'HONORS', 'st-col-text'], ['champ', 'TITLES']];
      var val = function (m, k) {
        var r = m.row;
        return { name: r.sortName, 'class': m.member.classYear, pos: RP().POSITIONS.indexOf(r.position), span: r.debutSeason, seasons: r.seasons, g: r.g, pts: r.pts, trb: r.trb, ast: r.ast,
          ppg: r.g ? r.pts / r.g : null, honors: r.majors.length, champ: r.championships }[k];
      };
      var sorted = list.slice().sort(function (a, b) {
        var x = val(a, state.sort.key), y = val(b, state.sort.key);
        if (x == null && y != null) return 1; if (y == null && x != null) return -1;
        var c = x === y ? 0 : (typeof x === 'string' ? x.localeCompare(y) : x - y);
        return (state.sort.dir === 'asc' ? c : -c) || b.row.pts - a.row.pts;
      });
      host.appendChild(el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': 'Hall of Fame members (scrolls)' }, [
        el('table', { class: 'st-table hf-table' }, [
          el('caption', { class: 'hd-visually-hidden', text: 'Hall of Fame members' }),
          el('thead', null, [el('tr', null, cols.map(function (c) {
            var on = state.sort.key === c[0];
            return el('th', { scope: 'col', class: c[2] || null, 'aria-sort': on ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : null }, [
              el('button', { class: 'st-sort', type: 'button', 'data-hf-sort': c[0], 'aria-label': c[1] + (on ? (state.sort.dir === 'asc' ? ', sorted ascending' : ', sorted descending') : ', sort') }, [
                el('span', { text: c[1] }), el('span', { class: 'st-arrow', 'aria-hidden': 'true', text: on ? (state.sort.dir === 'asc' ? '▲' : '▼') : '' })
              ])
            ]);
          }))]),
          el('tbody', null, sorted.map(function (m, i) {
            var r = m.row;
            return el('tr', { class: (i % 2 ? 'is-alt' : '') || null }, [
              el('th', { scope: 'row', class: 'st-col-id hf-col-name' }, [el('span', { class: 'rp-id' }, [
                dom.portrait(r.portrait, { className: 'rp-portrait' }),
                el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': r.id, 'aria-haspopup': 'dialog' }, [el('span', { class: 'st-name', text: r.name })]),
                badge(save, r.id)
              ])]),
              el('td', { class: 'st-col-text', text: String(m.member.classYear) }),
              el('td', { class: 'st-col-text', text: r.position || DASH }),
              el('td', { class: 'st-col-text', text: span(r) }),
              el('td', { text: String(r.seasons) }), el('td', { text: num(r.g) }), el('td', { text: num(r.pts) }), el('td', { text: num(r.trb) }), el('td', { text: num(r.ast) }),
              el('td', { text: r.g ? one(r.pts / r.g) : DASH }),
              el('td', { class: 'st-col-text rp-col-awards', text: r.majors.join(', ') || DASH }),
              el('td', { text: r.championships ? String(r.championships) : DASH })
            ]);
          }))
        ])
      ]));
    }

    /* eligible */
    function drawEligible() {
      if (!next) { host.appendChild(el('p', { class: 'hf-none', text: 'The Hall of Fame is turned off in League Rules, so no one is on the ballot.' })); return; }
      host.appendChild(el('p', { class: 'st-count', text: eligible.length ? eligible.length + (eligible.length === 1 ? ' candidate' : ' candidates') + ' for the Class of ' + next.classYear + ' (' + Sn().formatDate(next.date, 'long') + '). Retired players become eligible ' + S.wait + (S.wait === 1 ? ' year' : ' years') + ' after retiring and need a career worth considering. Candidates who aren’t inducted stay on the ballot.'
        : 'No eligible candidates for the Class of ' + next.classYear + '. Retired players become eligible ' + S.wait + (S.wait === 1 ? ' year' : ' years') + ' after retiring, if their recorded careers merit consideration.' }));
      if (!eligible.length) return;
      var byId = {};
      RP().rows(save).forEach(function (r) { byId[r.id] = r; });
      var heads = [['Player', 'st-col-id hf-col-name'], ['POS', 'st-col-text'], ['CAREER', 'st-col-text'], ['RETIRED', 'st-col-text'], ['FIRST ELIGIBLE', 'st-col-text'], ['G'], ['PTS'], ['REB'], ['AST'],
        ['PPG'], ['RPG'], ['APG'], ['HONORS', 'st-col-text'], ['TITLES'], ['ASSESSMENT', 'st-col-text hf-col-assess']];
      host.appendChild(el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': 'Eligible players (scrolls)' }, [
        el('table', { class: 'st-table hf-table hf-eligible' }, [
          el('caption', { class: 'hd-visually-hidden', text: 'Eligible players' }),
          el('thead', null, [el('tr', null, heads.map(function (h) { return el('th', { scope: 'col', class: h[1] || null, text: h[0] }); }))]),
          el('tbody', null, eligible.map(function (ev, i) {
            var r = byId[ev.id];
            if (!r) return null;
            return el('tr', { class: (i % 2 ? 'is-alt' : '') || null }, [
              el('th', { scope: 'row', class: 'st-col-id hf-col-name' }, [el('span', { class: 'rp-id' }, [
                dom.portrait(r.portrait, { className: 'rp-portrait' }),
                el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': r.id, 'aria-haspopup': 'dialog' }, [el('span', { class: 'st-name', text: r.name })])
              ])]),
              el('td', { class: 'st-col-text', text: r.position || DASH }),
              el('td', { class: 'st-col-text', text: span(r) }),
              el('td', { class: 'st-col-text', text: r.retiredDate ? String(Sn().parseDate(r.retiredDate).year) : DASH }),
              el('td', { class: 'st-col-text', text: ev.firstEligible ? String(ev.firstEligible) : DASH }),
              el('td', { text: num(r.g) }), el('td', { text: num(r.pts) }), el('td', { text: num(r.trb) }), el('td', { text: num(r.ast) }),
              el('td', { text: r.g ? one(r.pts / r.g) : DASH }), el('td', { text: r.g ? one(r.trb / r.g) : DASH }), el('td', { text: r.g ? one(r.ast / r.g) : DASH }),
              el('td', { class: 'st-col-text rp-col-awards', text: r.majors.join(', ') || DASH }),
              el('td', { text: r.championships ? String(r.championships) : DASH }),
              el('td', { class: 'st-col-text hf-col-assess' }, [
                el('span', { class: 'hf-tier is-' + ev.tier, text: ev.tierLabel }),
                el('span', { class: 'hf-reasons', text: ev.reasons.slice(0, 3).join(' · ') + (ev.partial ? ' · Earlier seasons predate the league’s records' : '') })
              ])
            ]);
          }))
        ])
      ]));
    }

    root.addEventListener('click', function (e) {
      var t = e.target.closest('[data-hf-tab]');
      if (t) { state.tab = t.getAttribute('data-hf-tab'); draw(); t.focus(); return; }
      var s = e.target.closest('[data-hf-sort]');
      if (s) {
        var k = s.getAttribute('data-hf-sort');
        state.sort = state.sort.key === k ? { key: k, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: k === 'name' || k === 'pos' ? 'asc' : 'desc' };
        draw(); var again = host.querySelector('[data-hf-sort="' + k + '"]'); if (again) again.focus(); return;
      }
      if (e.target.closest('[data-hf-reset]')) { var keep = { tab: state.tab, view: state.view, sort: state.sort }; state = Object.assign(defaults(save), keep); draw(); }
    });
    root.addEventListener('change', function (e) {
      var k = e.target.getAttribute && e.target.getAttribute('data-hf-set');
      if (k) { state[k] = e.target.value; draw(); var f = host.querySelector('[data-hf-set="' + k + '"]'); if (f) f.focus(); return; }
      if (e.target.hasAttribute && e.target.hasAttribute('data-hf-view')) { state.view = e.target.value; draw(); var v = host.querySelector('[data-hf-view][value="' + state.view + '"]'); if (v) v.focus(); }
    });
    root.addEventListener('input', function (e) {
      if (!e.target.hasAttribute || !e.target.hasAttribute('data-hf-search')) return;
      state.q = e.target.value; draw();
      var f = host.querySelector('[data-hf-search]'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
    });
    draw();
  }

  /* --- a member's card ------------------------------------------------------------ */

  function card(save, m) {
    var r = m.row, p = m.player, ev = HF().evaluate(save, p);
    var teams = r.teamIds.map(function (id) { var t = teamOf(save, id); return t ? t.abbreviation : null; }).filter(Boolean);
    var records = HF().RECORD_KEYS.filter(function (k) { return ev.ranks[k[0]]; }).map(function (k) { return ordinal(ev.ranks[k[0]]) + ' in career ' + k[1]; });
    var fact = function (label, value) { return el('div', null, [el('dt', { text: label }), el('dd', { text: value })]); };
    return el('article', { class: 'hf-card', 'aria-label': r.name }, [
      el('header', { class: 'hf-card-head' }, [
        dom.portrait(r.portrait, { className: 'hf-portrait' }),
        el('div', { class: 'hf-card-id' }, [
          el('button', { class: 'hf-card-name pp-trigger', type: 'button', 'data-player-id': r.id, 'aria-haspopup': 'dialog', text: r.name }),
          el('p', { class: 'hf-card-sub', text: (window.HDRoster.POSITION_NAMES[r.position] || r.position || '') + ' · ' + span(r) }),
          el('p', { class: 'hf-card-class' }, [dom.icon('trophy'), el('span', { text: 'Class of ' + m.member.classYear })])
        ])
      ]),
      el('dl', { class: 'hf-facts' }, [
        fact('Seasons', String(r.seasons)), fact('Retired at', r.age == null ? DASH : String(r.age)), fact('Games', num(r.g)),
        fact('PTS · REB · AST', num(r.pts) + ' · ' + num(r.trb) + ' · ' + num(r.ast)),
        fact('Per game', r.g ? one(r.pts / r.g) + ' · ' + one(r.trb / r.g) + ' · ' + one(r.ast / r.g) : DASH),
        fact('Franchises', teams.join(', ') || DASH)
      ]),
      honorChips(ev.honors).length ? el('ul', { class: 'hf-chips', 'aria-label': 'Honors' }, honorChips(ev.honors).map(function (t) { return el('li', { text: t }); })) : null,
      records.length ? el('p', { class: 'hf-records', text: 'League records: ' + records.join(' · ') }) : null,
      el('p', { class: 'hf-summary', text: HF().summary(save, p, ev) })
    ]);
  }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

  /* --- the announcement ------------------------------------------------------------- */

  function showClass(save) {
    var c = HF() && HF().pendingClass(save);
    if (!c) return Promise.resolve(false);
    var rows = {};
    RP().rows(save).forEach(function (r) { rows[r.id] = r; });
    var list = c.inductees.map(function (id) { return { row: rows[id], player: (save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0], member: HF().member(save, id) }; })
      .filter(function (m) { return m.row && m.player; }).sort(function (a, b) { return b.row.pts - a.row.pts; });
    if (!list.length) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var at = 0;
      var body = el('div', { class: 'hf-ann-body' });
      var prev = el('button', { class: 'hd-btn', type: 'button', text: 'Previous' });
      var next = el('button', { class: 'hd-btn is-primary hf-ann-next', type: 'button' });
      var close = el('button', { class: 'hd-btn', value: 'close', text: 'Dismiss' });
      var d = el('dialog', { class: 'hd-dialog hf-dialog', 'aria-labelledby': 'hf-ann-title' }, [
        el('form', { method: 'dialog' }, [body, el('div', { class: 'hd-dialog-actions' }, [close, prev, next])])
      ]);
      function draw() {
        var m = list[at], r = m.row, ev = HF().evaluate(save, m.player);
        body.textContent = '';
        body.appendChild(el('p', { class: 'hf-ann-kicker' }, [dom.icon('trophy'), el('span', { text: 'Hall of Fame — Class of ' + c.year })]));
        body.appendChild(el('div', { class: 'hf-ann-head' }, [
          dom.portrait(r.portrait, { className: 'hf-ann-portrait' }),
          el('div', null, [
            el('h2', { class: 'hf-ann-title', id: 'hf-ann-title', text: r.name + ' has been inducted into the Hall of Fame.' }),
            el('p', { class: 'hf-card-sub', text: (window.HDRoster.POSITION_NAMES[r.position] || '') + ' · ' + span(r) + (list.length > 1 ? ' · ' + (at + 1) + ' of ' + list.length : '') })
          ])
        ]));
        body.appendChild(el('dl', { class: 'hf-facts' }, [
          ['Seasons', String(r.seasons)], ['Games', num(r.g)], ['PTS · REB · AST', num(r.pts) + ' · ' + num(r.trb) + ' · ' + num(r.ast)],
          ['Per game', r.g ? one(r.pts / r.g) + ' · ' + one(r.trb / r.g) + ' · ' + one(r.ast / r.g) : DASH]
        ].map(function (f) { return el('div', null, [el('dt', { text: f[0] }), el('dd', { text: f[1] })]); })));
        var chips = honorChips(ev.honors);
        if (chips.length) body.appendChild(el('ul', { class: 'hf-chips', 'aria-label': 'Honors' }, chips.map(function (t) { return el('li', { text: t }); })));
        body.appendChild(el('p', { class: 'hf-summary', text: HF().summary(save, m.player, ev) }));
        prev.hidden = at === 0;
        next.textContent = at < list.length - 1 ? 'Next inductee' : 'Continue';
        close.hidden = at === list.length - 1;
        next.focus();
      }
      prev.addEventListener('click', function () { if (at > 0) { at--; draw(); } });
      next.addEventListener('click', function () { if (at < list.length - 1) { at++; draw(); } else d.close('ok'); });
      document.body.appendChild(d);
      d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); resolve(true); });
      d.showModal();
      draw();
    });
  }

  /* --- Team History: the franchise's Hall of Fame ---------------------------------- */

  function franchiseSection(save, teamId) {
    if (!HF()) return null;
    var list = HF().franchiseMembers(save, teamId);
    var short = { MVP: 'MVP', FMVP: 'Finals MVP', DPOY: 'DPOY', AS: 'All-Star', ALL1: 'All-League 1st', ALL2: 'All-League 2nd', ALL3: 'All-League 3rd', DEF1: 'All-Defensive 1st', DEF2: 'All-Defensive 2nd', ROY: 'ROY', MIP: 'MIP', SMOY: '6MOY', '6MOY': '6MOY', '6WOY': '6WOY' };
    var body = !list.length ? el('p', { class: 'th-empty', text: 'No Hall of Fame members have played for this franchise yet.' })
      : el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'Franchise Hall of Fame (scrolls sideways)' }, [
        el('table', { class: 'cs-table hf-franchise' }, [
          el('thead', null, [el('tr', null, [['Player', 'is-text'], ['Class'], ['Seasons'], ['G'], ['PTS'], ['REB'], ['AST'], ['PPG'], ['Titles'], ['Awards with the franchise', 'is-text']].map(function (h) {
            return el('th', { scope: 'col', class: 'cs-th' + (h[1] ? ' ' + h[1] : ''), text: h[0] });
          }))]),
          el('tbody', null, list.map(function (m) {
            var aw = Object.keys(m.awards).map(function (k) { return (m.awards[k] > 1 ? m.awards[k] + '× ' : '') + (short[k] || k); }).join(', ');
            return el('tr', { class: 'cs-row' }, [
              el('td', { class: 'is-text' }, [el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': m.id, 'aria-haspopup': 'dialog', text: m.name }), badge(save, m.id)]),
              el('td', { text: String(m.classYear) }), el('td', { text: String(m.seasons) }), el('td', { text: num(m.g) }),
              el('td', { text: num(m.pts) }), el('td', { text: num(m.trb) }), el('td', { text: num(m.ast) }), el('td', { text: one(m.ppg) }),
              el('td', { text: m.championships ? String(m.championships) : DASH }), el('td', { class: 'is-text', text: aw || DASH })
            ]);
          }))
        ])
      ]);
    return body;
  }

  window.HDHallOfFameUI = { render: render, showClass: showClass, badge: badge, profileLine: profileLine, franchiseSection: franchiseSection };
})();
