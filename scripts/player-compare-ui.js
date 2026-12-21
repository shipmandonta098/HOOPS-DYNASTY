/* ==========================================================================
   HOOPS DYNASTY — Player Comparisons section (scripts/player-compare-ui.js, HDPlayerCompareUI)
   Model: scripts/player-compare.js (HDPlayerCompare). Styles: styles/player-compare.css.

   Any two players side by side: active players, free agents, retired players and
   Hall of Famers, by permanent id. Player A defaults to your team's best player,
   Player B to the best player at the same position elsewhere. Each side has a
   Change button that opens a search (name, status, team, position, age); a player
   can't be compared with himself, and a swap button flips the sides.
   Header cards (portrait, team colours and logo, jersey, position, age, OVR / POT,
   status, injury), then tabs:
     Overview      summary rows with advantages, accomplishments, strengths and
                   weaknesses read for each player's role, a written comparison
     Biography     the stored bio, "—" where the game keeps nothing
     Statistics    each side's own sample (season / career / last 5 · 10 · 20 games,
                   any season he played, any competition), one shared mode (Per Game,
                   Totals, Per 36, Per 100, Advanced); every sample says its games
                   and minutes; values a sample can't support show "—"
     Ratings       OVR / POT and every attribute group, with the HDRatings tiers
     Tendencies    style, not quality: never highlighted
   Advantages: the better value is bold with a dot in that side's colour and a
   visually hidden "advantage" (never colour alone); lower-is-better stats (TOV,
   TOV%, DefRtg) read correctly; volume, role, age, size, salary and tendencies are
   never highlighted. "Show differences" adds the gap beside the leading value.
   The profile's Compare button: compareWith(save, id) puts that player on side A
   (side B kept unless it's the same player) and the shell shows this section.
   Nothing here writes the save.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function M() { return window.HDPlayerCompare; }
  function Rt() { return window.HDRatings; }

  var state = null, hooks = {}, pending = null;
  var TABS = [['overview', 'Overview'], ['bio', 'Biography'], ['stats', 'Statistics'], ['ratings', 'Ratings'], ['tendencies', 'Tendencies']];
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];

  function configure(h) { hooks = Object.assign(hooks, h || {}); }
  function canOpen() { return !!hooks.open; }
  /** From a player profile: this player on side A, then show the section */
  function compareWith(save, id) {
    if (!hooks.open || !M().find(save, id)) return false;
    pending = { saveId: save.id, id: id };
    hooks.open();
    return true;
  }

  /* --- formatting (display rounding only) ------------------------------------------ */

  function fmt(v, f, mode) {
    if (v == null || typeof v === 'number' && !isFinite(v)) return '—';
    var whole = mode === 'totals';
    switch (f) {
      case 'text': return String(v);
      case 'int': return Math.round(v).toLocaleString();
      case 'rating': return String(Math.round(v));
      case 'n': case 'min': return whole ? Math.round(v).toLocaleString() : v.toFixed(1);
      case 'pct': return (100 * v).toFixed(1);
      case 'pct3': return v.toFixed(3).replace(/^0/, '');
      case 'd1': return v.toFixed(1);
      case 'd2': return v.toFixed(2);
      case 'd3': return v.toFixed(3).replace(/^(-?)0/, '$1');
      case 'signed': { var s = whole ? Math.round(v) : Math.round(v * 10) / 10; return (s > 0 ? '+' : s < 0 ? '−' : '') + (whole ? String(Math.abs(s)) : Math.abs(s).toFixed(1)); }
      case 'signed1': { var r = Math.round(v * 10) / 10; return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(1); }
      case 'height': { var ft = Math.floor(v / 12); return ft + '′ ' + (v - ft * 12) + '″'; }
      case 'lb': return Math.round(v) + ' lb';
      case 'money': return window.HDFinance ? window.HDFinance.money(v) : '$' + Math.round(v).toLocaleString();
      default: return String(v);
    }
  }
  // the value as shown, back as a number: advantages compare what the reader sees (52.96 vs 53.04 shows 53.0 vs 53.0: a tie)
  function shown(v, f, mode) {
    if (v == null || typeof v !== 'number' || !isFinite(v)) return null;
    var whole = mode === 'totals';
    if (f === 'pct') return Math.round(v * 1000) / 1000;
    if (f === 'pct3' || f === 'd3') return Math.round(v * 1000) / 1000;
    if (f === 'd2') return Math.round(v * 100) / 100;
    if (f === 'int' || f === 'rating' || ((f === 'n' || f === 'min' || f === 'signed') && whole)) return Math.round(v);
    return Math.round(v * 10) / 10;
  }
  function diffText(col, va, vb, mode) {
    var d = Math.abs(va - vb);
    if (col.fmt === 'pct') return '+' + (100 * d).toFixed(1);
    return '+' + fmt(d, col.fmt === 'signed' || col.fmt === 'signed1' ? (mode === 'totals' ? 'int' : 'd1') : col.fmt, mode).replace(/^\+/, '');
  }

  /* --- side colours (team colours for dots, stripes and bars; never for text) ------- */

  function rgb(hex) { var n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function dist(x, y) { var a = rgb(x), b = rgb(y); return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow(a[2] - b[2], 2)); }
  function lum(hex) { var c = rgb(hex).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  function palette(team) {
    if (!team || !team.colors) return ['#7A8594', '#4F7CAC', '#B07A3B'];
    var all = [team.colors.primary, team.colors.secondary, team.colors.tertiary].map(function (c) { return dom.hex(c, null); }).filter(Boolean);
    function score(c) { return Math.abs(Math.log(Math.max(lum(c), 0.001) / 0.2)); }
    var first = all.length && lum(all[0]) >= 0.06 && lum(all[0]) <= 0.5 ? [all[0]] : [];
    return first.concat(all.filter(function (c) { return first.indexOf(c) === -1; }).sort(function (x, y) { return score(x) - score(y); })).concat(['#808080']);
  }
  function colors(ta, tb) {
    var a = palette(ta)[0], pb = palette(tb);
    return { a: a, b: pb.filter(function (c) { return dist(a, c) >= 90; })[0] || (dist(a, '#4F7CAC') >= 90 ? '#4F7CAC' : '#B07A3B') };
  }

  /* --- defaults -------------------------------------------------------------------- */

  function defaults(save) {
    var mine = (save.players || []).filter(function (p) { return p.teamId === save.userTeamId; }).sort(function (x, y) { return y.overall - x.overall; })[0]
      || (save.players || []).filter(function (p) { return p.teamId; }).sort(function (x, y) { return y.overall - x.overall; })[0];
    if (!mine) return { a: null, b: null };
    var other = (save.players || []).filter(function (p) { return p.teamId && p.teamId !== mine.teamId && p.position === mine.position; })
      .sort(function (x, y) { return y.overall - x.overall; })[0];
    return { a: mine.id, b: other ? other.id : null };
  }
  function newFilter(save) { return { period: 'season', season: save.calendar.seasonYear, comp: 'regular' }; }
  function ensureState(save) {
    if (!state || state.saveId !== save.id) {
      var d = defaults(save);
      state = { saveId: save.id, a: d.a, b: d.b, tab: 'overview', mode: 'perGame', diff: false, pick: null, q: {}, f: { a: newFilter(save), b: newFilter(save) } };
    }
    // a player who has left every pool (shouldn't happen: retirement keeps him) falls back to the defaults
    if (state.a && !M().find(save, state.a)) state.a = null;
    if (state.b && !M().find(save, state.b)) state.b = null;
    if (pending && pending.saveId === save.id) {
      if (state.b === pending.id) state.b = state.a;
      state.a = pending.id; state.tab = state.tab || 'overview';
      state.f.a = newFilter(save);
      var sa = M().seasons(save, state.a); if (sa.length && sa.indexOf(state.f.a.season) === -1) state.f.a.season = sa[0];
    }
    pending = null;
    ['a', 'b'].forEach(function (s) {
      var ys = state[s] ? M().seasons(save, state[s]) : [];
      if (ys.length && ys.indexOf(state.f[s].season) === -1) state.f[s].season = ys[0];
    });
  }

  /* --- pieces ------------------------------------------------------------------------ */

  function sideTag(side, label) { return el('span', { class: 'pc-tag is-' + side }, [el('span', { class: 'pc-dot', 'aria-hidden': 'true' }), el('span', { text: label })]); }

  function headerCard(save, h, side, color) {
    if (!h) {
      return el('section', { class: 'pc-card is-empty', style: { '--pc-color': color }, 'aria-label': 'Player ' + side.toUpperCase() }, [
        el('p', { class: 'pc-empty', text: 'No player picked.' }),
        el('button', { class: 'hd-btn', type: 'button', 'data-pc-change': side, text: 'Pick a player' })
      ]);
    }
    var jersey = h.team && h.team.colors ? { primary: h.team.colors.primary, secondary: h.team.colors.secondary } : null;
    var age = h.age == null ? '—' : String(h.age) + (h.retired && h.retiredAge != null ? ' (retired at ' + h.retiredAge + ')' : '');
    return el('section', { class: 'pc-card', style: { '--pc-color': color }, 'aria-label': 'Player ' + side.toUpperCase() + ': ' + h.name }, [
      el('div', { class: 'pc-card-top' }, [
        dom.portrait(h.portrait, { className: 'pc-portrait', jersey: jersey }),
        el('div', { class: 'pc-ident' }, [
          el('span', { class: 'pc-side' }, [sideTag(side, 'Player ' + side.toUpperCase())]),
          el('button', { class: 'pc-name pp-trigger', type: 'button', 'data-player-id': h.id, 'aria-haspopup': 'dialog', text: h.name }),
          el('span', { class: 'pc-team' }, [
            h.team && h.team.logo ? el('img', { src: h.team.logo, alt: '', width: '18', height: '18' }) : null,
            el('span', { text: h.team ? (h.teamIsCurrent ? h.team.name : 'Last team: ' + h.team.name) : 'No team' })
          ]),
          el('span', { class: 'pc-status is-' + h.status, text: h.statusLabel })
        ])
      ]),
      el('dl', { class: 'pc-facts' }, [
        fact('Position', el('span', { text: h.position ? h.position + (h.positionName ? ' · ' + h.positionName : '') : '—' })),
        fact('Jersey', el('span', { text: h.jersey == null ? '—' : '#' + h.jersey })),
        fact('Age', el('span', { text: age })),
        fact('Overall', Rt().el(h.overall == null ? NaN : h.overall, { tag: 'strong', label: 'Overall' })),
        fact('Potential', h.potential == null ? el('span', { text: '—', title: 'Retired: no potential' }) : Rt().el(h.potential, { tag: 'strong', label: 'Potential' }))
      ]),
      h.ratingsNote ? el('p', { class: 'pc-note', text: h.ratingsNote + '.' }) : null,
      h.injury ? el('p', { class: 'pc-injury' + (h.injury.seasonEnding ? ' is-severe' : '') }, [dom.icon('alert'), el('span', { text: h.injury.label })]) : null,
      el('button', { class: 'hd-btn is-quiet pc-change', type: 'button', 'data-pc-change': side, 'aria-expanded': String(state.pick === side), text: 'Change player' })
    ]);
  }
  function fact(label, node) { return el('div', { class: 'pc-fact' }, [el('dt', { text: label }), el('dd', null, [node])]); }

  // The search panel for one side
  function picker(save, side) {
    var q = state.q[side] = state.q[side] || { q: '', status: 'all', teamId: '', position: '', minAge: '', maxAge: '' };
    var other = state[side === 'a' ? 'b' : 'a'];
    var teamSel = el('select', { class: 'hd-select', 'data-pc-q': 'teamId', 'aria-label': 'Team' },
      [el('option', { value: '', text: 'Any team' })].concat(save.teams.slice().sort(function (x, y) { return x.fullName.localeCompare(y.fullName); })
        .map(function (t) { return el('option', { value: t.id, text: t.fullName }); })));
    teamSel.value = q.teamId;
    var statusSel = el('select', { class: 'hd-select', 'data-pc-q': 'status', 'aria-label': 'Status' }, [['all', 'Everyone'], ['active', 'Active'], ['free-agent', 'Free agents'], ['retired', 'Retired'], ['hof', 'Hall of Fame']]
      .map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
    statusSel.value = q.status;
    var posSel = el('select', { class: 'hd-select', 'data-pc-q': 'position', 'aria-label': 'Position' }, [el('option', { value: '', text: 'Any position' })]
      .concat(POSITIONS.map(function (p) { return el('option', { value: p, text: p }); })));
    posSel.value = q.position;
    return el('section', { class: 'pc-picker', id: 'pc-picker', 'aria-label': 'Choose Player ' + side.toUpperCase() }, [
      el('div', { class: 'pc-picker-head' }, [
        el('h2', { class: 'pc-block-title', text: 'Choose Player ' + side.toUpperCase() }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-pc-cancel': '', text: 'Close' })
      ]),
      el('div', { class: 'pc-picker-filters' }, [
        el('label', { class: 'pc-field pc-field-q' }, [el('span', { class: 'pc-label', text: 'Name' }),
          el('input', { class: 'hd-input', type: 'search', 'data-pc-q': 'q', value: q.q, placeholder: 'Search players', autocomplete: 'off', spellcheck: 'false' })]),
        el('label', { class: 'pc-field' }, [el('span', { class: 'pc-label', text: 'Status' }), el('div', { class: 'hd-select-wrap' }, [statusSel])]),
        el('label', { class: 'pc-field' }, [el('span', { class: 'pc-label', text: 'Team' }), el('div', { class: 'hd-select-wrap' }, [teamSel])]),
        el('label', { class: 'pc-field' }, [el('span', { class: 'pc-label', text: 'Position' }), el('div', { class: 'hd-select-wrap' }, [posSel])]),
        el('div', { class: 'pc-field pc-ages' }, [el('span', { class: 'pc-label', text: 'Age' }), el('div', { class: 'pc-age-row' }, [
          el('input', { class: 'hd-input', type: 'number', min: '15', max: '99', inputmode: 'numeric', 'data-pc-q': 'minAge', value: q.minAge, 'aria-label': 'Minimum age', placeholder: 'Min' }),
          el('span', { text: 'to', 'aria-hidden': 'true' }),
          el('input', { class: 'hd-input', type: 'number', min: '15', max: '99', inputmode: 'numeric', 'data-pc-q': 'maxAge', value: q.maxAge, 'aria-label': 'Maximum age', placeholder: 'Max' })
        ])])
      ]),
      el('div', { class: 'pc-results', 'data-pc-results': '' }, results(save, side, q, other))
    ]);
  }
  function results(save, side, q, other) {
    var r = M().search(save, { q: q.q, status: q.status, teamId: q.teamId || null, position: q.position || null,
      minAge: q.minAge === '' ? null : Number(q.minAge), maxAge: q.maxAge === '' ? null : Number(q.maxAge), exclude: other, limit: 40 });
    var otherName = other ? (M().header(save, other) || {}).name : null;
    var out = [el('p', { class: 'pc-note', 'aria-live': 'polite', text: r.total === 0 ? 'No players match.' : (r.total > r.rows.length ? 'Showing the top ' + r.rows.length + ' of ' + r.total + ' by overall.' : r.total + (r.total === 1 ? ' player.' : ' players.')) + (otherName ? ' ' + otherName + ' is on the other side.' : '') })];
    if (r.rows.length) out.push(el('ul', { class: 'pc-result-list' }, r.rows.map(function (x) {
      var st = x.hof ? 'Hall of Fame' : M().STATUS_LABELS[x.status];
      return el('li', null, [el('button', { class: 'pc-result', type: 'button', 'data-pc-pick': x.id, 'data-side': side }, [
        el('span', { class: 'pc-result-name', text: x.name }),
        el('span', { class: 'pc-result-meta', text: [x.position, x.age != null ? 'Age ' + x.age : null, x.team || null, st].filter(Boolean).join(' · ') }),
        Rt().el(x.overall == null ? NaN : x.overall, { className: 'pc-result-ovr', label: 'Overall' })
      ])]);
    })));
    return out;
  }

  // A comparison row: A value | label | B value
  function compareRow(col, va, vb, mode, opts) {
    opts = opts || {};
    var sa = shown(va, col.fmt, mode), sb = shown(vb, col.fmt, mode), e = M().edge(col, sa, sb);
    function cell(side, v, s) {
      var win = e === side;
      return el('div', { class: 'pc-cell is-' + side + (win ? ' is-win' : '') }, [
        win ? el('span', { class: 'pc-dot', 'aria-hidden': 'true' }) : null,
        opts.rating && v != null ? Rt().el(Math.round(v), { tag: win ? 'strong' : 'span' }) : el(win ? 'strong' : 'span', { class: 'pc-val', text: fmt(v, col.fmt, mode) }),
        win ? el('span', { class: 'hd-visually-hidden', text: ' (advantage)' }) : null,
        win && state.diff && s != null ? el('span', { class: 'pc-diff', text: diffText(col, sa, sb, mode) }) : null
      ]);
    }
    return el('div', { class: 'pc-row', role: 'row' }, [
      cell('a', va, sa),
      el('div', { class: 'pc-label-cell', role: 'rowheader', title: col.title || null }, [el('span', { text: col.label }), col.better === 'low' ? el('span', { class: 'pc-low', title: 'Lower is better', text: '↓' }) : null]),
      cell('b', vb, sb)
    ]);
  }
  function rowsTable(caption, rows) {
    return el('div', { class: 'pc-table', role: 'table', 'aria-label': caption }, rows);
  }
  function tableHead(names) {
    return el('div', { class: 'pc-row pc-row-head', role: 'row' }, [
      el('div', { class: 'pc-cell is-a', role: 'columnheader' }, [sideTag('a', names.aShort)]),
      el('div', { class: 'pc-label-cell', role: 'columnheader', text: '' }),
      el('div', { class: 'pc-cell is-b', role: 'columnheader' }, [sideTag('b', names.bShort)])
    ]);
  }
  function block(title, kids, cls) { return el('section', { class: 'pc-block ' + (cls || '') }, [el('h2', { class: 'pc-block-title', text: title })].concat(kids)); }
  function diffToggle() {
    return el('label', { class: 'pc-toggle' }, [el('input', { type: 'checkbox', 'data-pc-diff': '', checked: state.diff }), el('span', { text: 'Show differences' })]);
  }
  function short(name) { var p = String(name || '').split(' '); return p.length > 1 ? p[0].charAt(0) + '. ' + p.slice(1).join(' ') : name; }

  /* --- tabs -------------------------------------------------------------------------- */

  function overviewTab(save, names) {
    var o = M().overview(save, state.a, state.b);
    var rows = [tableHead(names)].concat(o.rows.map(function (r) { return compareRow(r, r.a, r.b, 'perGame', { rating: r.fmt === 'rating' }); }));
    var seasonNote = 'PPG, RPG, APG, TS% and PER: each player’s latest regular season with games (' +
      [o.seasons.a, o.seasons.b].map(function (y, i) { return (i ? names.bShort : names.aShort) + ' ' + (y == null ? '—' : window.HDSeason.label(y)); }).join(', ') +
      '). Career: games in this league, cumulative totals ÷ games.';
    function acc(side) {
      var list = o.majors[side];
      return el('div', { class: 'pc-sw is-' + side }, [el('h3', { class: 'pc-sw-title' }, [sideTag(side, side === 'a' ? names.a : names.b)]),
        list.length ? el('ul', { class: 'pc-list' }, list.map(function (t) { return el('li', { text: t }); })) : el('p', { class: 'pc-note', text: 'No league honors yet.' })]);
    }
    function sw(side) {
      var p = o.profiles[side];
      return el('div', { class: 'pc-sw is-' + side }, [
        el('h3', { class: 'pc-sw-title' }, [sideTag(side, side === 'a' ? names.a : names.b)]),
        el('h4', { class: 'pc-sub', text: 'Strengths' }),
        p.strengths.length ? el('ul', { class: 'pc-list is-good' }, p.strengths.map(function (s) { return el('li', { text: s.text }); })) : el('p', { class: 'pc-note', text: 'Nothing stands out against players at the same position.' }),
        el('h4', { class: 'pc-sub', text: 'Weaknesses' }),
        p.weaknesses.length ? el('ul', { class: 'pc-list is-bad' }, p.weaknesses.map(function (s) { return el('li', { text: s.text }); })) : el('p', { class: 'pc-note', text: 'No clear weakness for the role.' })
      ]);
    }
    var obs = o.observations;
    return [
      el('div', { class: 'pc-opts' }, [diffToggle()]),
      block('At a glance', [rowsTable('At a glance', rows), el('p', { class: 'pc-note', text: seasonNote })]),
      el('div', { class: 'pc-two' }, [
        block('Comparison', [el('p', { class: 'pc-lead', text: obs.summary })]
          .concat(obs.style.length ? [el('h3', { class: 'pc-sub', text: 'Style (how often, not how well)' }), el('ul', { class: 'pc-list' }, obs.style.map(function (t) { return el('li', { text: t }); }))] : [])
          .concat(obs.notes.map(function (t) { return el('p', { class: 'pc-note', text: t }); }))),
        block('Accomplishments', [el('div', { class: 'pc-sw-grid' }, [acc('a'), acc('b')]), el('p', { class: 'pc-note', text: 'Official league awards and championships only.' })])
      ]),
      block('Strengths and weaknesses', [el('div', { class: 'pc-sw-grid' }, [sw('a'), sw('b')]),
        el('p', { class: 'pc-note', text: 'Skills are read against the league average at each player’s position and what that position asks for: a center isn’t marked down for ball handling. Statistical standouts compare qualified players in the season named.' })])
    ];
  }

  function bioTab(save, names) {
    var A = M().biography(save, state.a), B = M().biography(save, state.b);
    var rows = [tableHead(names)].concat(A.map(function (r, i) {
      return el('div', { class: 'pc-row is-bio', role: 'row' }, [
        el('div', { class: 'pc-cell is-a', role: 'cell', text: r.value == null ? '—' : r.value }),
        el('div', { class: 'pc-label-cell', role: 'rowheader', text: r.label }),
        el('div', { class: 'pc-cell is-b', role: 'cell', text: B[i].value == null ? '—' : B[i].value })
      ]);
    }));
    return [block('Biography', [rowsTable('Biography', rows), el('p', { class: 'pc-note', text: 'The game doesn’t record hometowns or secondary positions; those rows stay “—”.' })])];
  }

  function filterBar(save, side, name) {
    var f = state.f[side], ys = M().seasons(save, state[side]);
    var per = el('select', { class: 'hd-select', 'data-pc-f': 'period', 'data-side': side, 'aria-label': name + ': sample' }, M().PERIODS.map(function (p) { return el('option', { value: p.id, text: p.label }); }));
    per.value = f.period;
    var comp = el('select', { class: 'hd-select', 'data-pc-f': 'comp', 'data-side': side, 'aria-label': name + ': competition' }, M().COMPS.map(function (c) { return el('option', { value: c.id, text: c.label }); }));
    comp.value = f.comp;
    var kids = [el('div', { class: 'hd-select-wrap' }, [per])];
    if (f.period === 'season') {
      var yr = el('select', { class: 'hd-select', 'data-pc-f': 'season', 'data-side': side, 'aria-label': name + ': season' },
        (ys.length ? ys : [save.calendar.seasonYear]).map(function (y) { return el('option', { value: String(y), text: window.HDSeason.label(y) }); }));
      yr.value = String(f.season);
      kids.push(el('div', { class: 'hd-select-wrap' }, [yr]));
    }
    kids.push(el('div', { class: 'hd-select-wrap' }, [comp]));
    return el('div', { class: 'pc-filter is-' + side }, [el('span', { class: 'pc-filter-name' }, [sideTag(side, name)]), el('div', { class: 'pc-filter-row' }, kids)]);
  }
  function sampleLine(s) {
    if (!s.games) return 'No games in this sample';
    return s.games + (s.games === 1 ? ' game' : ' games') + ' · ' + Math.round(s.minutes).toLocaleString() + ' minutes' + (s.from ? ' · ' + window.HDSeason.formatDate(s.from) + ' to ' + window.HDSeason.formatDate(s.to) : '');
  }

  function statsTab(save, names) {
    var sA = M().stats(save, state.a, state.f.a), sB = M().stats(save, state.b, state.f.b);
    var mode = state.mode, cols = mode === 'advanced' ? M().ADV : M().TRAD;
    var key = mode === 'advanced' ? 'advanced' : mode;
    var va = sA.modes[key] || {}, vb = sB.modes[key] || {};
    var modeSeg = el('div', { class: 'hd-segmented pc-seg', role: 'radiogroup', 'aria-label': 'Stat mode' }, M().MODES.map(function (m) {
      return el('label', null, [el('input', { type: 'radio', name: 'pc-mode', value: m.id, checked: mode === m.id, 'data-pc-mode': '' }), el('span', { text: m.label })]);
    }));
    var rows = [tableHead(names)].concat(cols.map(function (c) {
      var col = c;
      if (c.id === 'gp' || c.id === 'gs') col = Object.assign({}, c, { fmt: 'int' });
      return compareRow(col, va[c.id], vb[c.id], mode === 'advanced' ? 'perGame' : mode);
    }));
    var notes = [];
    [['a', sA], ['b', sB]].forEach(function (x) { if (x[1].note) notes.push(el('p', { class: 'pc-note' }, [sideTag(x[0], x[0] === 'a' ? names.aShort : names.bShort), el('span', { text: ' ' + x[1].note })])); });
    if (mode === 'per100' && !(va.pts != null) && !(vb.pts != null)) notes.unshift(el('p', { class: 'pc-note', text: 'Per 100 possessions comes from the on-court tracking, which exists for single seasons only.' }));
    return [
      el('div', { class: 'pc-filters' }, [filterBar(save, 'a', names.a), filterBar(save, 'b', names.b)]),
      el('div', { class: 'pc-opts' }, [modeSeg, diffToggle()]),
      el('div', { class: 'pc-samples' }, [
        el('p', { class: 'pc-sample is-a' }, [sideTag('a', names.aShort), el('span', { text: ' ' + sA.label + ': ' + sampleLine(sA) })]),
        el('p', { class: 'pc-sample is-b' }, [sideTag('b', names.bShort), el('span', { text: ' ' + sB.label + ': ' + sampleLine(sB) })])
      ]),
      block(M().MODES.filter(function (m) { return m.id === mode; })[0].label, [rowsTable('Statistics', rows)].concat(notes).concat([
        el('p', { class: 'pc-note', text: 'Volume (attempts, makes, minutes), usage and fouls aren’t marked as advantages. ↓ means lower is better. A dash means the sample doesn’t include that statistic.' })
      ]))
    ];
  }

  function bar(v, side) {
    return el('span', { class: 'pc-bar is-' + side, 'aria-hidden': 'true' }, [el('span', { class: 'pc-bar-fill', style: { width: (v == null ? 0 : Math.max(0, Math.min(100, v))) + '%' } })]);
  }
  function ratingsTab(save, names) {
    var A = M().ratings(save, state.a), B = M().ratings(save, state.b);
    var col = { better: 'high', fmt: 'rating' };
    function rRow(label, va, vb, title) {
      var e = M().edge(col, va, vb);
      function side(s, v) {
        var win = e === s;
        return el('div', { class: 'pc-rcell is-' + s + (win ? ' is-win' : '') }, [
          win ? el('span', { class: 'pc-dot', 'aria-hidden': 'true' }) : el('span', { class: 'pc-dot-space', 'aria-hidden': 'true' }),
          Rt().el(v == null ? NaN : v, { tag: win ? 'strong' : 'span', className: 'pc-rval' }),
          win ? el('span', { class: 'hd-visually-hidden', text: ' (advantage)' }) : null,
          bar(v, s),
          win && state.diff ? el('span', { class: 'pc-diff', text: '+' + Math.abs(va - vb) }) : el('span', { class: 'pc-diff-space', 'aria-hidden': 'true' })
        ]);
      }
      return el('div', { class: 'pc-rrow', role: 'row' }, [el('div', { class: 'pc-rlabel', role: 'rowheader', title: title || null, text: label }), side('a', va), side('b', vb)]);
    }
    var head = el('div', { class: 'pc-rrow pc-row-head', role: 'row' }, [el('div', { role: 'columnheader', text: '' }),
      el('div', { role: 'columnheader' }, [sideTag('a', names.aShort)]), el('div', { role: 'columnheader' }, [sideTag('b', names.bShort)])]);
    var out = [el('div', { class: 'pc-opts' }, [diffToggle()]),
      block('Overall', [el('div', { class: 'pc-rtable', role: 'table', 'aria-label': 'Overall' }, [head.cloneNode(true), rRow('Overall', A.overall, B.overall), rRow('Potential', A.potential, B.potential, 'Retired players have no potential')])]
        .concat([A.note ? el('p', { class: 'pc-note', text: names.a + ': ' + A.note.toLowerCase() + '.' }) : null, B.note ? el('p', { class: 'pc-note', text: names.b + ': ' + B.note.toLowerCase() + '.' }) : null].filter(Boolean)))];
    var grid = el('div', { class: 'pc-two' });
    A.groups.forEach(function (g, gi) {
      grid.appendChild(block(g.label, [el('div', { class: 'pc-rtable', role: 'table', 'aria-label': g.label }, [head.cloneNode(true)].concat(g.rows.map(function (r, i) {
        return rRow(r.label, r.value, B.groups[gi].rows[i].value, r.title);
      })))]));
    });
    out.push(grid);
    return out;
  }

  function tendenciesTab(save, names) {
    var A = M().tendencies(save, state.a), B = M().tendencies(save, state.b);
    var grid = el('div', { class: 'pc-two' });
    A.groups.forEach(function (g, gi) {
      grid.appendChild(block(g.label, [el('div', { class: 'pc-rtable', role: 'table', 'aria-label': g.label }, [
        el('div', { class: 'pc-rrow pc-row-head', role: 'row' }, [el('div', { role: 'columnheader', text: '' }), el('div', { role: 'columnheader' }, [sideTag('a', names.aShort)]), el('div', { role: 'columnheader' }, [sideTag('b', names.bShort)])])
      ].concat(g.rows.map(function (r, i) {
        var rb = B.groups[gi].rows[i];
        function side(s, x) {
          return el('div', { class: 'pc-rcell is-' + s + ' is-tend' }, [
            el('span', { class: 'pc-tval', text: x.value == null ? '—' : String(x.value) }), bar(x.value, s),
            el('span', { class: 'pc-ttext', text: x.text || '' })
          ]);
        }
        return el('div', { class: 'pc-rrow', role: 'row' }, [el('div', { class: 'pc-rlabel', role: 'rowheader', title: r.desc, text: r.label }), side('a', r), side('b', rb)]);
      })))]));
    });
    return [el('p', { class: 'pc-note', text: 'Tendencies describe how often a player does something, not how well. Neither side is marked as better.' }), grid];
  }

  /* --- render -------------------------------------------------------------------------- */

  function render(container, save, ctx) {
    ensureState(save);
    var root = el('div', { class: 'pc-root' });
    container.appendChild(root);

    function draw(focusSel) {
      root.textContent = '';
      var hA = state.a ? M().header(save, state.a) : null, hB = state.b ? M().header(save, state.b) : null;
      var col = colors(hA && hA.team, hB && hB.team);
      root.style.setProperty('--pc-a', col.a); root.style.setProperty('--pc-b', col.b);
      root.appendChild(el('div', { class: 'pc-heads' }, [
        headerCard(save, hA, 'a', col.a),
        el('button', { class: 'hd-btn is-quiet pc-swap', type: 'button', 'data-pc-swap': '', disabled: !(hA && hB), 'aria-label': 'Swap players', title: 'Swap players' }, [dom.icon('trade'), el('span', { text: 'Swap' })]),
        headerCard(save, hB, 'b', col.b)
      ]));
      if (state.pick) root.appendChild(picker(save, state.pick));
      if (!hA || !hB) {
        root.appendChild(el('p', { class: 'pc-empty', text: 'Pick two players to compare.' }));
      } else {
        var names = { a: hA.name, b: hB.name, aShort: short(hA.name), bShort: short(hB.name) };
        root.appendChild(el('div', { class: 'sc-tabs pc-tabs', role: 'tablist', 'aria-label': 'Player Comparisons' }, TABS.map(function (t) {
          return el('button', { class: 'sc-tab', type: 'button', role: 'tab', id: 'pc-tab-' + t[0], 'aria-controls': 'pc-panel', 'aria-selected': String(state.tab === t[0]), 'data-pc-tab': t[0], text: t[1] });
        })));
        var panel = el('div', { class: 'pc-panel', id: 'pc-panel', role: 'tabpanel', 'aria-labelledby': 'pc-tab-' + state.tab });
        var parts = state.tab === 'bio' ? bioTab(save, names) : state.tab === 'stats' ? statsTab(save, names)
          : state.tab === 'ratings' ? ratingsTab(save, names) : state.tab === 'tendencies' ? tendenciesTab(save, names) : overviewTab(save, names);
        parts.forEach(function (p) { if (p) panel.appendChild(p); });
        root.appendChild(panel);
      }
      if (focusSel) { var back = root.querySelector(focusSel); if (back) back.focus(); }
    }
    function choose(side, id) {
      var other = side === 'a' ? 'b' : 'a';
      if (!id || id === state[other]) return;   // never the same player on both sides
      state[side] = id; state.pick = null;
      state.f[side] = newFilter(save);
      var ys = M().seasons(save, id); if (ys.length && ys.indexOf(state.f[side].season) === -1) state.f[side].season = ys[0];
      draw('[data-pc-change="' + side + '"]');
    }
    function refreshResults() {
      var side = state.pick, box = root.querySelector('[data-pc-results]');
      if (!side || !box) return;
      box.textContent = '';
      results(save, side, state.q[side], state[side === 'a' ? 'b' : 'a']).forEach(function (n) { box.appendChild(n); });
    }

    root.addEventListener('click', function (e) {
      var t;
      if ((t = e.target.closest('[data-pc-swap]'))) {
        var x = state.a; state.a = state.b; state.b = x;
        var f = state.f.a; state.f.a = state.f.b; state.f.b = f;
        if (state.pick) state.pick = state.pick === 'a' ? 'b' : 'a';
        draw('[data-pc-swap]'); return;
      }
      if ((t = e.target.closest('[data-pc-change]'))) { var s = t.getAttribute('data-pc-change'); state.pick = state.pick === s ? null : s; draw(state.pick ? '[data-pc-q="q"]' : '[data-pc-change="' + s + '"]'); return; }
      if ((t = e.target.closest('[data-pc-cancel]'))) { var was = state.pick; state.pick = null; draw('[data-pc-change="' + was + '"]'); return; }
      if ((t = e.target.closest('[data-pc-pick]'))) { choose(t.getAttribute('data-side'), t.getAttribute('data-pc-pick')); return; }
      if ((t = e.target.closest('[data-pc-tab]'))) { state.tab = t.getAttribute('data-pc-tab'); draw('[data-pc-tab="' + state.tab + '"]'); }
    });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.pick) { var was = state.pick; state.pick = null; draw('[data-pc-change="' + was + '"]'); }
    });
    root.addEventListener('input', function (e) {
      var q = e.target.closest('[data-pc-q]');
      if (!q || !state.pick) return;
      state.q[state.pick][q.getAttribute('data-pc-q')] = q.value;
      refreshResults();
    });
    root.addEventListener('change', function (e) {
      var t;
      if ((t = e.target.closest('[data-pc-q]')) && state.pick) { state.q[state.pick][t.getAttribute('data-pc-q')] = t.value; refreshResults(); return; }
      if ((t = e.target.closest('[data-pc-f]'))) {
        var side = t.getAttribute('data-side'), k = t.getAttribute('data-pc-f');
        state.f[side][k] = k === 'season' ? Number(t.value) : t.value;
        draw('[data-pc-f="' + k + '"][data-side="' + side + '"]'); return;
      }
      if ((t = e.target.closest('[data-pc-mode]'))) { state.mode = t.value; draw('[data-pc-mode][value="' + t.value + '"]'); return; }
      if ((t = e.target.closest('[data-pc-diff]'))) { state.diff = t.checked; draw('[data-pc-diff]'); }
    });
    draw();
  }

  window.HDPlayerCompareUI = { render: render, configure: configure, canOpen: canOpen, compareWith: compareWith };
})();
