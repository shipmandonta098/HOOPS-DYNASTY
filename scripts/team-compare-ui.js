/* ==========================================================================
   HOOPS DYNASTY — Team Comparisons section (scripts/team-compare-ui.js, HDTeamCompareUI)
   Model: scripts/team-compare.js (HDTeamCompare). Styles: styles/team-compare.css.

   Any two teams side by side. Team A defaults to the user's team, Team B to its next
   opponent (any other team when the season has no game left); a swap button flips them.
   Below the header cards: the pregame header of the game this matchup is about (the game
   opened with View Matchup, else the next meeting this season; scripts/team-matchup-ui.js), then
   tabs:
     Matchup            written analysis, availability (injuries, energy, projected minutes),
                        team leaders
     Ratings            scope (Active Rotation · Starting Five · Full Roster) and condition
                        (Baseline · Game-ready) controls, then: team ratings by category in team
                        colours (HDRatings tiers, league rank, edge marker, expandable to the
                        attributes, league-average tick); strengths and weaknesses vs the league;
                        matchup edges; roster construction; projected starting matchups (PG…C)
     Statistics         completed-game stats with filters (season, last 5 / 10 / 20, home, road,
                        competition), league ranks, edges; ratings vs results
     Form & History     recent form of both teams, the head-to-head
   The Statistics and Matchup tabs' tables sort by their column headers (state.filters.sort, kept
   while the section is open) and every stat label explains itself on hover or tap
   (scripts/team-matchup-ui.js).
   View Matchup: every game dialog (HDScheduleUI.openGame: schedule list, calendar, league day,
   upcoming cards, playoffs, news) offers it for an unplayed game; openMatchup(save, gameId)
   sets the teams (your team as A when it plays) and the shell shows this section (configure).
   Nothing here writes the save.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function M() { return window.HDTeamCompare; }
  function Rt() { return window.HDRatings; }

  var state = { saveId: null, a: null, b: null, scope: 'rotation', mode: 'baseline' };

  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function ordinal(n) { if (n == null) return '—'; var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function fmt(v, d) { return v == null || isNaN(v) ? '—' : (d ? v.toFixed(d) : String(Math.round(v))); }
  function height(inches) { if (inches == null) return '—'; var i = Math.round(inches * 10) / 10, f = Math.floor(i / 12); return f + '′ ' + (Math.round((i - f * 12) * 10) / 10) + '″'; }
  function rating(v, opts) { return Rt().el(v == null ? NaN : Math.round(v), opts); }

  // Team colours for fills: a team whose primary is near-black or near-white (invisible on the dark
  // or the light theme) uses its first mid-tone colour; Team B takes another of its colours when the
  // two are hard to tell apart.
  function rgb(hex) { var n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function dist(x, y) { var a = rgb(x), b = rgb(y); return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow(a[2] - b[2], 2)); }
  function lum(hex) { var c = rgb(hex).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  function palette(t) {
    var all = [t.colors.primary, t.colors.secondary, t.colors.tertiary].map(function (c) { return dom.hex(c, null); }).filter(Boolean);
    function score(c) { return Math.abs(Math.log(Math.max(lum(c), 0.001) / 0.2)); }   // closest to a mid tone first
    var first = all.length && lum(all[0]) >= 0.06 && lum(all[0]) <= 0.5 ? [all[0]] : [];
    return first.concat(all.filter(function (c) { return first.indexOf(c) === -1; }).sort(function (x, y) { return score(x) - score(y); })).concat(['#808080']);
  }
  function colors(A, B) {
    var a = palette(A)[0], pb = palette(B);
    var b = pb.filter(function (c) { return dist(a, c) >= 90; })[0] || pb[0];
    return { a: a, b: b };
  }

  function teamSelect(save, id, value, label) {
    var sel = el('select', { class: 'hd-select', id: id, 'aria-label': label });
    var confs = (save.league && save.league.conferences) || [];
    confs.forEach(function (conf) {
      var g = el('optgroup', { label: conf.name });
      save.teams.filter(function (t) { return t.conference === conf.id; }).sort(function (x, y) { return x.fullName.localeCompare(y.fullName); })
        .forEach(function (t) { g.appendChild(el('option', { value: t.id, text: t.fullName + (t.id === save.userTeamId ? ' (Your Team)' : '') })); });
      sel.appendChild(g);
    });
    var loose = save.teams.filter(function (t) { return !confs.some(function (c) { return c.id === t.conference; }); });
    loose.forEach(function (t) { sel.appendChild(el('option', { value: t.id, text: t.fullName })); });
    sel.value = value;
    return sel;
  }

  function segmented(name, label, items, value) {
    return el('div', { class: 'hd-segmented tc-seg', role: 'radiogroup', 'aria-label': label }, items.map(function (x) {
      return el('label', null, [el('input', { type: 'radio', name: name, value: x.id, checked: value === x.id, 'data-tc': name }), el('span', { text: x.label })]);
    }));
  }

  /* --- pieces -------------------------------------------------------------------------------------- */

  function headerCard(h, color, ctx, side) {
    var rec = h.record.w + '–' + h.record.l;
    return el('section', { class: 'tc-team', style: { '--tc-color': color }, 'aria-label': 'Team ' + side + ': ' + h.fullName }, [
      el('div', { class: 'tc-team-top' }, [
        el('img', { class: 'tc-logo', src: h.logo, alt: '', width: '56', height: '56' }),
        el('div', { class: 'tc-team-id' }, [
          el('span', { class: 'tc-side', text: 'Team ' + side + (h.user ? ' · Your team' : '') }),
          el('button', { class: 'tc-team-name', type: 'button', 'data-open-team': h.id, text: h.fullName }),
          el('span', { class: 'tc-team-sub', text: [h.conference, h.division].filter(Boolean).join(' · ') || '—' })
        ])
      ]),
      el('dl', { class: 'tc-facts' }, [
        fact('Overall', rating(h.overall, { tag: 'strong' })),
        fact('Record', el('strong', { text: rec })),
        fact('Avg age', el('span', { text: fmt(h.averageAge, 1) })),
        fact('Roster', el('span', { text: String(h.rosterSize) })),
        fact('Season', el('span', { text: h.season })),
        fact('Coach', el('span', { text: h.coach || '—' }))
      ])
    ]);
  }
  function fact(label, node) { return el('div', { class: 'tc-fact' }, [el('dt', { text: label }), el('dd', null, [node])]); }

  function advantage(a, b, cmp, names, threshold) {
    if (a == null || b == null) return el('span', { class: 'tc-adv is-even', text: '—' });
    var d = a - b;
    if (Math.abs(d) < (threshold || 1)) return el('span', { class: 'tc-adv is-even', text: 'Even' });
    var who = d > 0 ? 'a' : 'b';
    return el('span', { class: 'tc-adv is-' + who, title: names[who] + ' by ' + fmt(Math.abs(d), 1) }, [
      el('span', { class: 'tc-adv-dot', 'aria-hidden': 'true' }), names[who + 'Short'] + ' +' + fmt(Math.abs(d), 1)
    ]);
  }

  function bar(value, league, side) {
    var w = value == null ? 0 : Math.max(0, Math.min(100, value));
    return el('span', { class: 'tc-bar is-' + side, 'aria-hidden': 'true' }, [
      el('span', { class: 'tc-bar-fill', style: { width: w + '%' } }),
      league != null ? el('span', { class: 'tc-bar-avg', style: { left: Math.max(0, Math.min(100, league)) + '%' } }) : null
    ]);
  }

  function ratingRow(item, names, N, cls) {
    return el('div', { class: 'tc-row ' + (cls || '') }, [
      el('div', { class: 'tc-row-label' }, [el('span', { text: item.label }), item.role ? el('span', { class: 'tc-role', title: 'Weighted by role: positions and tendencies that use this skill count more', text: 'role' }) : null]),
      el('div', { class: 'tc-row-side is-a' }, [el('span', { class: 'tc-side-tag', text: names.aShort }), rating(item.a, { className: 'tc-val' }), bar(item.a, item.league, 'a'), el('span', { class: 'tc-rank', text: ordinal(item.rankA) })]),
      el('div', { class: 'tc-row-side is-b' }, [el('span', { class: 'tc-side-tag', text: names.bShort }), rating(item.b, { className: 'tc-val' }), bar(item.b, item.league, 'b'), el('span', { class: 'tc-rank', text: ordinal(item.rankB) })]),
      el('div', { class: 'tc-row-adv' }, [advantage(item.a, item.b, null, names)])
    ]);
  }

  function ratingsSection(c, names) {
    var list = el('div', { class: 'tc-ratings' });
    list.appendChild(el('div', { class: 'tc-row tc-row-head', 'aria-hidden': 'true' }, [
      el('span', { text: 'Category' }), el('span', { class: 'is-a', text: names.aShort }), el('span', { class: 'is-b', text: names.bShort }), el('span', { text: 'Edge' })
    ]));
    c.categories.forEach(function (cat) {
      var det = el('details', { class: 'tc-cat', 'data-tc-open': 'cat-' + cat.id }, [
        el('summary', null, [ratingRow(cat, names, c.teams, 'is-cat')]),
        el('div', { class: 'tc-attrs' }, cat.attributes.map(function (x) { return ratingRow(x, names, c.teams, 'is-attr'); }))
      ]);
      list.appendChild(det);
    });
    return block('Team ratings', 'Ratings are the players’ attributes on the 0–100 scale, weighted by ' + scopeText(c.scope) + '. Rank is among all ' + c.teams + ' teams (1st = best); the tick is the league average. Open a category for its attributes.', [list]);
  }
  function scopeText(scope) {
    return scope === 'starters' ? 'the five starters equally' : scope === 'roster' ? 'every rostered player equally' : 'rotation minutes';
  }

  function block(title, note, children) {
    return el('section', { class: 'tc-block' }, [el('h2', { class: 'tc-block-title', text: title }), note ? el('p', { class: 'tc-note', text: note }) : null].concat(children));
  }

  function listItems(items, kind, empty) {
    if (!items.length) return el('p', { class: 'tc-empty', text: empty });
    return el('ul', { class: 'tc-list is-' + kind }, items.map(function (x) {
      return el('li', null, [
        el('span', { class: 'tc-list-mark', 'aria-hidden': 'true', text: kind === 'strong' ? '▲' : '▼' }),
        el('span', { class: 'tc-list-label', text: x.label }),
        el('span', { class: 'tc-list-meta', text: ordinal(x.rank) + ' of ' + x.of + ' · ' + fmt(x.value, 1) + ' (league ' + fmt(x.league, 1) + ')' })
      ]);
    }));
  }

  function strengthsSection(c, names) {
    function col(side) {
      var s = c.strengths[side];
      return el('div', { class: 'tc-sw is-' + side }, [
        el('h3', { class: 'tc-sw-title', text: names[side] }),
        el('h4', { class: 'tc-sw-sub', text: 'Strengths' }), listItems(s.strengths, 'strong', 'Nothing well above the league.'),
        el('h4', { class: 'tc-sw-sub', text: 'Weaknesses' }), listItems(s.weaknesses, 'weak', 'Nothing well below the league.')
      ]);
    }
    return block('Strengths and weaknesses', 'Against the whole league in this view: a strength is in the top 20% and well above average, a weakness in the bottom 20% and well below.', [
      el('div', { class: 'tc-sw-grid' }, [col('a'), col('b')])
    ]);
  }

  function edgesSection(c, names) {
    var body = !c.advantages.length ? el('p', { class: 'tc-empty', text: 'No clear edge either way: each side’s offence is close to what the other’s defence handles.' })
      : el('ul', { class: 'tc-edges' }, c.advantages.map(function (x) {
        var side = x.teamId === c.a.id ? 'a' : 'b';
        return el('li', { class: 'is-' + side }, [
          el('span', { class: 'tc-adv-dot', 'aria-hidden': 'true' }),
          el('strong', { text: names[side] }), el('span', { text: ' · ' + x.label }),
          el('span', { class: 'tc-list-meta', text: (x.gap >= 2 ? 'big edge' : 'clear edge') + ' (' + x.gap.toFixed(1) + ' SD)' })
        ]);
      }));
    return block('Matchup edges', 'How one team’s strengths line up against the other’s defence. These describe this pairing only: they aren’t predictions.', [body]);
  }

  var CONSTRUCTION = [
    ['teamOverall', 'Team overall', function (v) { return rating(v); }],
    ['startingOverall', 'Starting five', function (v) { return rating(v); }],
    ['benchOverall', 'Bench (minutes-weighted)', function (v) { return rating(v); }],
    ['rotationDepth', 'Rotation players', function (v) { return el('span', { text: fmt(v) }); }],
    ['height', 'Average height', function (v) { return el('span', { text: height(v) }); }],
    ['weight', 'Average weight', function (v) { return el('span', { text: v == null ? '—' : Math.round(v) + ' lb' }); }],
    ['age', 'Average age', function (v) { return el('span', { text: fmt(v, 1) }); }],
    ['count80', 'Players 80+', function (v) { return el('span', { text: fmt(v) }); }],
    ['count90', 'Players 90+', function (v) { return el('span', { text: fmt(v) }); }],
    ['injured', 'Injured', function (v) { return el('span', { text: fmt(v) }); }],
    ['energy', 'Rotation energy', function (v) { return el('span', { text: v == null ? '—' : Math.round(v) + '%' }); }]
  ];
  function constructionSection(c, names) {
    var A = c.construction.a, B = c.construction.b, R = c.construction.ranks;
    var rows = CONSTRUCTION.map(function (m) {
      var r = R[m[0]] || {};
      var rankA = r.higherBetter != null && r.a != null ? ordinal(r.a) : '', rankB = r.higherBetter != null && r.b != null ? ordinal(r.b) : '';
      return el('tr', null, [
        el('th', { scope: 'row', text: m[1] }),
        el('td', { class: 'is-a' }, [m[2](A[m[0]]), rankA ? el('span', { class: 'tc-rank', text: rankA }) : null]),
        el('td', { class: 'is-b' }, [m[2](B[m[0]]), rankB ? el('span', { class: 'tc-rank', text: rankB }) : null])
      ]);
    });
    var depthRows = M().POSITIONS.map(function (k) {
      var a = A.depth[k], b = B.depth[k];
      return el('tr', null, [el('th', { scope: 'row', text: k }),
        el('td', { class: 'is-a' }, [el('span', { text: a.count + ' · best ' }), rating(a.best)]),
        el('td', { class: 'is-b' }, [el('span', { text: b.count + ' · best ' }), rating(b.best)])]);
    });
    function table(caption, body) {
      return el('div', { class: 'st-scroll tc-scroll' }, [el('table', { class: 'tc-table' }, [
        el('caption', { class: 'tc-caption', text: caption }),
        el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: '' }), el('th', { scope: 'col', class: 'is-a', text: names.aShort }), el('th', { scope: 'col', class: 'is-b', text: names.bShort })])]),
        el('tbody', null, body)
      ])]);
    }
    return block('Roster construction', 'Bench overall is the reserves’ rating weighted by their minutes, so a deep bench of real contributors beats a long one that never plays. Rotation players play at least ' + Math.round(c.gameLength * 10 / 48) + ' of ' + c.gameLength + ' minutes.', [
      el('div', { class: 'tc-cons' }, [table('Build', rows), table('Positional depth (count · best overall)', depthRows)])
    ]);
  }

  function playerCard(p, side) {
    if (!p) return el('div', { class: 'tc-pc is-' + side }, [el('p', { class: 'tc-empty', text: 'No starter available.' })]);
    var s = p.season;
    return el('div', { class: 'tc-pc is-' + side }, [
      el('div', { class: 'tc-pc-head' }, [
        el('button', { class: 'st-player pp-trigger tc-pc-name', type: 'button', 'data-player-id': p.id, 'aria-haspopup': 'dialog', text: p.name }),
        rating(p.overall, { tag: 'strong', className: 'tc-pc-ovr', label: 'Overall' })
      ]),
      el('p', { class: 'tc-pc-meta', text: [p.position, height(p.heightIn), p.weightLb ? p.weightLb + ' lb' : null, 'age ' + p.age, p.archetype].filter(Boolean).join(' · ') }),
      el('p', { class: 'tc-pc-meta', text: 'Energy ' + p.energy + '% · ' + (s ? fmt(s.pts, 1) + ' pts, ' + fmt(s.reb, 1) + ' reb, ' + fmt(s.ast, 1) + ' ast in ' + s.g + ' g' + (s.ts != null ? ' · TS ' + (s.ts * 100).toFixed(1) + '%' : '') : 'no games this season') })
    ]);
  }

  function matchupsSection(c, names) {
    var list = c.matchups.map(function (m) {
      var edge = m.edgeTeamId == null ? el('span', { class: 'tc-adv is-even', text: m.edge == null ? '—' : 'Even' })
        : el('span', { class: 'tc-adv is-' + (m.edgeTeamId === c.a.id ? 'a' : 'b') }, [el('span', { class: 'tc-adv-dot', 'aria-hidden': 'true' }), (m.edgeTeamId === c.a.id ? names.aShort : names.bShort)]);
      return el('details', { class: 'tc-slot', 'data-tc-open': 'slot-' + m.slot }, [
        el('summary', null, [
          el('span', { class: 'tc-slot-pos', text: m.slot }),
          el('span', { class: 'tc-slot-name is-a' }, [el('span', { text: m.a ? m.a.name : '—' }), m.a ? rating(m.a.overall) : null]),
          el('span', { class: 'tc-slot-vs', text: 'vs' }),
          el('span', { class: 'tc-slot-name is-b' }, [el('span', { text: m.b ? m.b.name : '—' }), m.b ? rating(m.b.overall) : null]),
          el('span', { class: 'tc-slot-edge' }, [edge])
        ]),
        el('div', { class: 'tc-slot-body' }, [
          el('div', { class: 'tc-pcs' }, [playerCard(m.a, 'a'), playerCard(m.b, 'b')]),
          m.notes.length ? el('ul', { class: 'tc-notes' }, m.notes.map(function (n) { return el('li', { text: n.text }); })) : null,
          // Player Comparisons with these two (scripts/player-compare-ui.js)
          m.a && m.b && window.HDPlayerCompareUI && window.HDPlayerCompareUI.canOpen()
            ? el('button', { class: 'hd-btn is-quiet tc-compare', type: 'button', 'data-tc-compare': m.a.id + '|' + m.b.id, text: 'Compare ' + m.slot + 's in Player Comparisons' }) : null
        ])
      ]);
    });
    return block('Projected starting matchups', 'Projected from the current starters' + (c.mode === 'ready' ? ' with injured players replaced' : '') + '. The edge weighs overall together with each player’s scoring against the other’s defence at the spot, so it isn’t decided by overall alone. Open a position for details.', [el('div', { class: 'tc-slots' }, list)]);
  }

  /* --- the section --------------------------------------------------------------------------------- */

  var TABS = [['matchup', 'Matchup'], ['ratings', 'Ratings'], ['stats', 'Statistics'], ['history', 'Form & History']];
  function MU() { return window.HDTeamMatchupUI; }
  function MM() { return window.HDTeamMatchup; }
  var hooks = { open: null }, pending = null;

  /** The shell wires navigation once: open(gameId) shows this section for a game. */
  function configure(h) { hooks = Object.assign(hooks, h || {}); }
  function canOpen() { return !!hooks.open; }
  /** View Matchup (from any game dialog): the two teams of a scheduled game, on the Matchup tab. */
  function openMatchup(save, gameId) {
    var g = window.HDSchedule.get(save, gameId);
    if (!g || !hooks.open) return false;
    var mine = g.homeId === save.userTeamId || g.awayId === save.userTeamId;
    pending = { saveId: save.id, gameId: g.id, a: mine ? save.userTeamId : g.awayId, b: mine ? (g.homeId === save.userTeamId ? g.awayId : g.homeId) : g.homeId };
    hooks.open(g.id);
    return true;
  }

  function render(container, save, ctx) {
    if (state.saveId !== save.id || !teamOf(save, state.a) || !teamOf(save, state.b) || state.a === state.b) {
      var pair = M().defaultPair(save), same = state.saveId === save.id;
      state = { saveId: save.id, a: pair.a, b: pair.b, scope: same ? state.scope : 'rotation', mode: same ? state.mode : 'baseline',
        tab: same && state.tab ? state.tab : 'matchup', gameId: null, filters: same && state.filters ? state.filters : {} };
    }
    if (pending && pending.saveId === save.id && teamOf(save, pending.a) && teamOf(save, pending.b)) {
      state.a = pending.a; state.b = pending.b; state.gameId = pending.gameId; state.tab = 'matchup';
    }
    pending = null;
    state.tab = state.tab || 'matchup'; state.filters = state.filters || {};
    var root = el('div', { class: 'tc-root' });
    container.appendChild(root);

    function ratingsPanel(c, names) {
      var out = [
        el('div', { class: 'tc-opts' }, [
          el('div', { class: 'tc-field' }, [el('span', { class: 'tc-label', text: 'Players' }), segmented('tc-scope', 'Players counted', M().SCOPES, state.scope)]),
          el('div', { class: 'tc-field' }, [el('span', { class: 'tc-label', text: 'Condition' }), segmented('tc-mode', 'Injuries and fatigue', M().MODES, state.mode)])
        ]),
        el('p', { class: 'tc-note tc-mode-note', text: M().MODES.filter(function (m) { return m.id === state.mode; })[0].note })
      ];
      if (c.lineups.a.out.length || c.lineups.b.out.length) {
        out.push(el('p', { class: 'tc-note', text: state.mode === 'ready'
          ? 'Game-ready: ' + c.lineups.a.out.length + ' out for ' + names.aShort + ', ' + c.lineups.b.out.length + ' out for ' + names.bShort + '. Their minutes are shared out over the healthy rotation.'
          : 'Injured players are included in Baseline. Switch to Game-ready to leave them out.' }));
      }
      out.push(ratingsSection(c, names));
      out.push(el('div', { class: 'tc-two' }, [strengthsSection(c, names), edgesSection(c, names)]));
      out.push(constructionSection(c, names));
      out.push(matchupsSection(c, names));
      return out;
    }

    function draw() {
      // keep open categories and positions open across a redraw
      var opened = {}; root.querySelectorAll('details[open][data-tc-open]').forEach(function (d) { opened[d.getAttribute('data-tc-open')] = 1; });
      root.textContent = '';
      var c = M().compare(save, state.a, state.b, { scope: state.scope, mode: state.mode });
      if (!c) { root.appendChild(el('p', { class: 'tc-empty', text: 'Pick two teams to compare.' })); return; }
      var tA = teamOf(save, state.a), tB = teamOf(save, state.b), col = colors(tA, tB);
      root.style.setProperty('--tc-a', col.a); root.style.setProperty('--tc-b', col.b);
      var names = { a: c.a.fullName, b: c.b.fullName, aShort: c.a.abbreviation || 'A', bShort: c.b.abbreviation || 'B' };
      var next = M().nextOpponent(save, save.userTeamId);
      var g = MM() ? MM().game(save, state.a, state.b, state.gameId) : null;

      var selA = teamSelect(save, 'tc-team-a', state.a, 'Team A'), selB = teamSelect(save, 'tc-team-b', state.b, 'Team B');
      root.appendChild(el('div', { class: 'tc-controls' }, [
        el('div', { class: 'tc-pick' }, [
          el('div', { class: 'tc-field' }, [el('label', { class: 'tc-label', for: 'tc-team-a', text: 'Team A' }), el('div', { class: 'hd-select-wrap' }, [selA])]),
          el('button', { class: 'hd-btn is-quiet tc-swap', type: 'button', 'data-tc-swap': '', 'aria-label': 'Swap teams', title: 'Swap teams' }, [dom.icon('trade'), el('span', { text: 'Swap' })]),
          el('div', { class: 'tc-field' }, [el('label', { class: 'tc-label', for: 'tc-team-b', text: 'Team B' }), el('div', { class: 'hd-select-wrap' }, [selB])])
        ]),
        next && state.a === save.userTeamId && state.b === next.teamId ? el('p', { class: 'tc-note', text: 'Team B is your next opponent.' }) : null
      ]));
      root.appendChild(el('div', { class: 'tc-heads' }, [headerCard(c.a, col.a, ctx, 'A'), el('span', { class: 'tc-vs', 'aria-hidden': 'true', text: 'vs' }), headerCard(c.b, col.b, ctx, 'B')]));
      if (g && MU()) root.appendChild(MU().pregame(save, g));
      else root.appendChild(el('p', { class: 'tc-note', text: 'These teams have no game left on this season’s schedule: the comparison uses what they’ve done so far.' }));

      root.appendChild(el('div', { class: 'sc-tabs tc-tabs', role: 'tablist', 'aria-label': 'Team Comparisons' }, TABS.map(function (t) {
        return el('button', { class: 'sc-tab', type: 'button', role: 'tab', id: 'tc-tab-' + t[0], 'aria-controls': 'tc-panel', 'aria-selected': String(state.tab === t[0]), 'data-tc-tab': t[0], text: t[1] });
      })));
      var panel = el('div', { class: 'tc-panel', id: 'tc-panel', role: 'tabpanel', 'aria-labelledby': 'tc-tab-' + state.tab });
      var parts = state.tab === 'ratings' || !MU() ? ratingsPanel(c, names)
        : state.tab === 'stats' ? MU().statsTab(save, state.a, state.b, state.filters, names)
        : state.tab === 'history' ? MU().historyTab(save, state.a, state.b, names)
        : MU().matchupTab(save, state.a, state.b, g, names, state.filters);
      parts.forEach(function (p) { if (p) panel.appendChild(p); });
      root.appendChild(panel);
      root.appendChild(el('nav', { class: 'tc-links', 'aria-label': 'More about these teams' }, [
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-open-team': state.a, text: names.aShort + ' roster' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-open-team': state.b, text: names.bShort + ' roster' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-tc-go': 'schedule', text: 'Schedule' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-tc-go': 'standings', text: 'Standings' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-tc-go': 'stats', text: 'Stats' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-tc-go': 'team-history', text: 'Team History' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-tc-go': 'watchlist', text: 'Watch List' })
      ]));

      root.querySelectorAll('details[data-tc-open]').forEach(function (d) { if (opened[d.getAttribute('data-tc-open')]) d.open = true; });
      selA.addEventListener('change', function () { pick('a', selA.value); });
      selB.addEventListener('change', function () { pick('b', selB.value); });
    }
    function pick(side, id) {
      var other = side === 'a' ? 'b' : 'a';
      if (id === state[other]) state[other] = state[side];   // picking the other side's team swaps them
      state[side] = id; draw();
    }
    root.addEventListener('click', function (e) {
      var t = e.target.closest('[data-tc-swap]');
      if (t) { var x = state.a; state.a = state.b; state.b = x; draw(); root.querySelector('[data-tc-swap]').focus(); return; }
      if ((t = e.target.closest('[data-tc-tab]'))) { state.tab = t.getAttribute('data-tc-tab'); draw(); root.querySelector('[data-tc-tab="' + state.tab + '"]').focus(); return; }
      if ((t = e.target.closest('[data-tm-sort]'))) {   // sortable tables: a new column ascending, again descending, a third time back to the table's own order
        var sk = t.getAttribute('data-tm-sort'), parts = sk.split('|'), sorts = state.filters.sort = state.filters.sort || {}, cur = sorts[parts[0]];
        sorts[parts[0]] = !cur || cur.key !== parts[1] ? { key: parts[1], dir: 1 } : cur.dir === 1 ? { key: parts[1], dir: -1 } : null;
        draw();
        var back = root.querySelector('[data-tm-sort="' + sk + '"]'); if (back) back.focus();
        return;
      }
      if ((t = e.target.closest('[data-tm-game]'))) { if (window.HDScheduleUI) window.HDScheduleUI.openGame(save, t.getAttribute('data-tm-game'), null); return; }
      if ((t = e.target.closest('[data-tc-compare]'))) { var ids = t.getAttribute('data-tc-compare').split('|'); window.HDPlayerCompareUI.compareWith(save, ids[0], ids[1]); return; }
      if ((t = e.target.closest('[data-tc-go]'))) { if (ctx && ctx.go) ctx.go(t.getAttribute('data-tc-go')); return; }
      var team = e.target.closest('[data-open-team]');
      if (team && ctx && ctx.openTeam) ctx.openTeam(team.getAttribute('data-open-team'));
    });
    root.addEventListener('change', function (e) {
      var f = e.target.closest('[data-tm-filter]');
      if (f) {
        var k = f.getAttribute('data-tm-filter');
        state.filters[k] = k === 'season' ? Number(f.value) : f.value;
        draw();
        var back = root.querySelector(k === 'window' ? '[data-tm-filter="window"][value="' + f.value + '"]' : '[data-tm-filter="' + k + '"]');
        if (back) back.focus();
        return;
      }
      var inp = e.target.closest('[data-tc]'); if (!inp) return;
      if (inp.getAttribute('data-tc') === 'tc-scope') state.scope = inp.value; else state.mode = inp.value;
      draw();
      var again = root.querySelector('[data-tc="' + inp.getAttribute('data-tc') + '"][value="' + inp.value + '"]');
      if (again) again.focus();
    });
    draw();
  }

  window.HDTeamCompareUI = { render: render, configure: configure, canOpen: canOpen, openMatchup: openMatchup };
})();
