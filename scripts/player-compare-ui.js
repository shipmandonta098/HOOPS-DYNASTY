/* ==========================================================================
   HOOPS DYNASTY — Player Comparisons section (scripts/player-compare-ui.js, HDPlayerCompareUI)
   Models: scripts/player-compare.js (HDPlayerCompare), scripts/player-compare-career.js
   (HDPlayerCompareCareer), scripts/player-compare-saved.js (HDPlayerCompareSaved). Styles: styles/player-compare.css.

   Any two players side by side: active players, free agents, retired players,
   Hall of Famers and draft prospects (OVR / POT as your scouts read them), by permanent id. Player A defaults to your team's best player,
   Player B to the best player at the same position elsewhere. Each side has a
   Change button that opens a search (name, status, team, position, age); a player
   can't be compared with themselves, and a swap button flips the sides.
   Header cards (portrait, team colours and logo, jersey, position, age, OVR / POT,
   status, injury), then tabs:
     Overview      summary rows with advantages, accomplishments, strengths and
                   weaknesses read for each player's role, a written comparison
     Biography     the stored bio, "—" where the game keeps nothing
     Statistics    each side's own sample (season / career / same age / last 5 · 10 · 20
                   games / a date range of kept box scores,
                   any season played, any competition), one shared mode (Per Game,
                   Totals, Per 36, Per 100, Advanced, Game Highs); every sample says its
                   games and minutes; values a sample can't support show "—"; a Game
                   High with one game opens it in Watch Live, "×n" if reached n times
     Career        summary (seasons, franchises, playoff / Finals appearances,
                   championships, peak OVR, earnings), regular-season and postseason
                   lines, best seasons, milestones, head-to-head (kept box scores,
                   opposite teams only; never implies who guarded whom)
     Progression   one measure (OVR, PPG, RPG, APG, TS%, PER, WS, MPG) for both players by
                   age or by season: one axis, A solid with circles, B dashed with squares,
                   names at the line ends, hover / arrow-key tooltip; the season-by-season
                   table is the chart's table view; league context per season (pace,
                   league TS%, TS+, points per 100 possessions)
     Achievements  award / title / honor counts, each expandable to its seasons; gold
                   accent on championships, Finals MVP and MVP; franchises
     Ratings       OVR / POT and every attribute group, with the HDRatings tiers;
                   rating history (real season-end snapshots, then today)
     Tendencies    style, not quality: never highlighted
     Contracts     side by side, never highlighted: a salary isn't better or worse
   Advantages: the better value is bold with a dot in that side's colour and a
   visually hidden "advantage" (never colour alone); lower-is-better stats (TOV,
   TOV%, DefRtg) read correctly; volume, role, age, size, salary and tendencies are
   never highlighted. "Show differences" adds the gap beside the leading value.
   Saved comparisons: Save comparison stores the pair (save.playerCompare, the only
   thing this section writes, through HDSaves.update); the list opens or deletes them.
   compareWith(save, id, otherId): the profile's Compare button (side B kept unless it's
   the same player) and Team Comparisons' positional matchups (both sides); the shell
   then shows this section.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function M() { return window.HDPlayerCompare; }
  function Rt() { return window.HDRatings; }

  var state = null, hooks = {}, pending = null;
  var TABS = [['overview', 'Overview'], ['bio', 'Biography'], ['stats', 'Statistics'], ['career', 'Career'], ['progression', 'Progression'], ['achievements', 'Achievements'],
    ['ratings', 'Ratings'], ['tendencies', 'Tendencies'], ['contracts', 'Contracts']];
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];

  function configure(h) { hooks = Object.assign(hooks, h || {}); }
  function canOpen() { return !!hooks.open; }
  /** From a player profile (or another screen): this player on side A (and otherId on side B), then show the section */
  function compareWith(save, id, otherId) {
    if (!hooks.open || !M().find(save, id)) return false;
    pending = { saveId: save.id, id: id, b: otherId && otherId !== id && M().find(save, otherId) ? otherId : null };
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
      state = { saveId: save.id, a: d.a, b: d.b, tab: 'overview', mode: 'perGame', diff: false, pick: null, q: {}, prog: { stat: 'ovr', x: 'age' }, f: { a: newFilter(save), b: newFilter(save) } };
    }
    // a player who has left every pool (shouldn't happen: retirement keeps him) falls back to the defaults
    if (state.a && !M().find(save, state.a)) state.a = null;
    if (state.b && !M().find(save, state.b)) state.b = null;
    if (pending && pending.saveId === save.id) {
      if (state.b === pending.id) state.b = state.a;
      state.a = pending.id; state.tab = state.tab || 'overview';
      state.f.a = newFilter(save);
      var sa = M().seasons(save, state.a); if (sa.length && sa.indexOf(state.f.a.season) === -1) state.f.a.season = sa[0];
      if (pending.b) {
        state.b = pending.b; state.f.b = newFilter(save);
        var sb = M().seasons(save, state.b); if (sb.length && sb.indexOf(state.f.b.season) === -1) state.f.b.season = sb[0];
      }
      state.pick = null;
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
            el('span', { text: h.team ? (h.teamIsCurrent ? h.team.name : 'Last team: ' + h.team.name) : h.prospect ? (h.draftYear ? h.draftYear + ' Draft class' : 'Draft class') : 'No team' })
          ]),
          el('span', { class: 'pc-status is-' + h.status, text: h.statusLabel })
        ])
      ]),
      el('dl', { class: 'pc-facts' }, [
        fact('Position', el('span', { text: h.position ? h.position + (h.positionName ? ' · ' + h.positionName : '') : '—' })),
        fact('Jersey', el('span', { text: h.jersey == null ? '—' : '#' + h.jersey })),
        fact('Age', el('span', { text: age })),
        fact('Overall', Rt().el(h.overall == null ? NaN : h.overall, { tag: 'strong', label: 'Overall' })),
        fact('Potential', h.potential == null ? el('span', { text: '—', title: 'Retired: no potential' }) : Rt().el(h.potential, { tag: 'strong', label: h.prospect ? 'Potential (your scouts’ read)' : 'Potential' }))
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
    var statusSel = el('select', { class: 'hd-select', 'data-pc-q': 'status', 'aria-label': 'Status' }, [['all', 'Everyone'], ['active', 'Active'], ['free-agent', 'Free agents'], ['retired', 'Retired'], ['hof', 'Hall of Fame'], ['prospect', 'Draft prospects']]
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
    if (f.period === 'age') {
      var ag = M().ages(save, state[side]);
      var asel = el('select', { class: 'hd-select', 'data-pc-f': 'age', 'data-side': side, 'aria-label': name + ': age' },
        ag.length ? ag.map(function (a) { return el('option', { value: String(a), text: 'Age ' + a }); }) : [el('option', { value: '', text: 'No games yet' })]);
      asel.value = f.age != null ? String(f.age) : '';
      kids.push(el('div', { class: 'hd-select-wrap' }, [asel]));
    }
    if (f.period === 'range') {
      kids.push(el('label', { class: 'pc-date' }, [el('span', { text: 'From' }), el('input', { class: 'hd-input', type: 'date', 'data-pc-f': 'from', 'data-side': side, value: f.from || '', 'aria-label': name + ': from' })]));
      kids.push(el('label', { class: 'pc-date' }, [el('span', { text: 'To' }), el('input', { class: 'hd-input', type: 'date', 'data-pc-f': 'to', 'data-side': side, value: f.to || '', 'aria-label': name + ': to' })]));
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
    var modes = M().MODES.concat(C() ? [{ id: 'highs', label: 'Game Highs' }] : []);
    var modeSeg = el('div', { class: 'hd-segmented pc-seg', role: 'radiogroup', 'aria-label': 'Stat mode' }, modes.map(function (m) {
      return el('label', null, [el('input', { type: 'radio', name: 'pc-mode', value: m.id, checked: mode === m.id, 'data-pc-mode': '' }), el('span', { text: m.label })]);
    }));
    if (mode === 'highs' && C()) {
      var hm = highsMode(save, names);
      return [
        el('div', { class: 'pc-filters' }, [filterBar(save, 'a', names.a), filterBar(save, 'b', names.b)]),
        el('div', { class: 'pc-opts' }, [modeSeg]),
        el('div', { class: 'pc-samples' }, [
          el('p', { class: 'pc-sample is-a' }, [sideTag('a', names.aShort), el('span', { text: ' ' + hm.samples[0].label + ': ' + hm.samples[0].games + (hm.samples[0].games === 1 ? ' game' : ' games') })]),
          el('p', { class: 'pc-sample is-b' }, [sideTag('b', names.bShort), el('span', { text: ' ' + hm.samples[1].label + ': ' + hm.samples[1].games + (hm.samples[1].games === 1 ? ' game' : ' games') })])
        ]),
        hm.block
      ];
    }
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
    if (C()) out.push(ratingHistoryBlock(save, names));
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

  /* --- careers (HDPlayerCompareCareer) ------------------------------------------------- */

  function C() { return window.HDPlayerCompareCareer; }
  function dash(v) { return v == null || v === '' ? '—' : String(v); }
  function stored(save, id) { return !!(save.gameLog && save.gameLog.games && save.gameLog.games[id]); }
  function gameButton(save, id, text, cls) {
    return stored(save, id) ? el('button', { class: 'pc-game ' + (cls || ''), type: 'button', 'data-pc-game': id, title: 'Open the box score', text: text })
      : el('span', { class: 'pc-game is-off ' + (cls || ''), title: 'Box score no longer stored', text: text });
  }
  // A neutral A | label | B row: a description, never an advantage
  function plainRow(label, va, vb, title) {
    function cell(side, v) { return el('div', { class: 'pc-cell is-' + side, role: 'cell' }, [typeof v === 'object' && v ? v : el('span', { class: 'pc-val', text: dash(v) })]); }
    return el('div', { class: 'pc-row is-bio', role: 'row' }, [cell('a', va), el('div', { class: 'pc-label-cell', role: 'rowheader', title: title || null, text: label }), cell('b', vb)]);
  }
  function sideCol(side, names, kids) {
    return el('div', { class: 'pc-sw is-' + side }, [el('h3', { class: 'pc-sw-title' }, [sideTag(side, side === 'a' ? names.a : names.b)])].concat(kids));
  }

  // Game Highs: a Statistics mode, each player's filter picks the season (or career) and competition
  var HIGH_FMT = { mp: 'd1', pm: 'signed' };
  function highsMode(save, names) {
    var hA = C().highs(save, state.a, state.f.a), hB = C().highs(save, state.b, state.f.b);
    var rows = [tableHead(names)].concat(hA.stats.map(function (s) {
      var ca = hA.cells[s.id], cb = hB.cells[s.id], col = { better: s.better, fmt: HIGH_FMT[s.id] || 'int', label: s.label, title: s.title };
      var e = M().edge(col, ca ? ca.v : null, cb ? cb.v : null);
      function cell(side, c) {
        var win = e === side, kids = [win ? el('span', { class: 'pc-dot', 'aria-hidden': 'true' }) : null];
        if (!c) kids.push(el('span', { class: 'pc-val', text: '—' }));
        else {
          var txt = fmt(c.v, col.fmt, 'totals');
          kids.push(c.ids.length === 1 ? gameButton(save, c.ids[0], txt, win ? 'is-win' : '') : el(win ? 'strong' : 'span', { class: 'pc-val', text: txt }));
          if (c.n > 1) kids.push(el('span', { class: 'pc-times', title: 'Reached in ' + c.n + ' games', text: '×' + c.n }));
          if (win) kids.push(el('span', { class: 'hd-visually-hidden', text: ' (advantage)' }));
        }
        return el('div', { class: 'pc-cell is-' + side + (win ? ' is-win' : '') }, kids);
      }
      return el('div', { class: 'pc-row', role: 'row' }, [cell('a', ca), el('div', { class: 'pc-label-cell', role: 'rowheader', title: s.title }, [el('span', { text: s.label })]), cell('b', cb)]);
    }));
    var notes = [];
    [['a', hA], ['b', hB]].forEach(function (x) {
      if (x[1].incomplete.length) notes.push(el('p', { class: 'pc-note' }, [sideTag(x[0], x[0] === 'a' ? names.aShort : names.bShort), el('span', { text: ' Game-by-game highs weren’t tracked for ' + x[1].incomplete.join(', ') + '.' })]));
    });
    return { samples: [hA, hB], block: block('Game Highs', [rowsTable('Game Highs', rows)].concat(notes).concat([
      el('p', { class: 'pc-note', text: 'Each player’s best single game in the sample. Select a value to open that game; “×3” means the high was reached in three games. The Last 5/10/20 samples show career highs. Minutes, attempts, turnovers and fouls are records, not advantages.' })
    ])) };
  }

  function achievementsTab(save, names) {
    var A = C().achievements(save, state.a), B = C().achievements(save, state.b);
    var col = { better: 'high', fmt: 'int' };
    function cell(side, r, e) {
      var win = e === side;
      var dot = win ? el('span', { class: 'pc-dot', 'aria-hidden': 'true' }) : null, adv = win ? el('span', { class: 'hd-visually-hidden', text: ' (advantage)' }) : null;
      var kids = [];
      if (!r.count) kids.push(el('span', { class: 'pc-val is-zero', text: '0' }));
      else kids.push(el('details', { class: 'pc-years' }, [el('summary', null, [dot, el(win ? 'strong' : 'span', { class: 'pc-val', text: String(r.count) }), adv, el('span', { class: 'hd-visually-hidden', text: ' — show seasons' })]),
        el('ul', { class: 'pc-year-list' }, r.years.map(function (y) { return el('li', { text: y }); }))]));
      return el('div', { class: 'pc-cell is-' + side + (win ? ' is-win' : '') }, kids);
    }
    var rows = [tableHead(names)];
    A.rows.forEach(function (r, i) {
      var rb = B.rows[i];
      if (!r.count && !rb.count) return;
      var e = M().edge(col, r.count, rb.count);
      rows.push(el('div', { class: 'pc-row' + (r.gold ? ' is-gold' : ''), role: 'row' }, [cell('a', r, e), el('div', { class: 'pc-label-cell', role: 'rowheader', text: r.label }), cell('b', rb, e)]));
    });
    if (A.hof || B.hof) rows.push(plainRow('Hall of Fame', A.hof ? 'Class of ' + A.hof.classYear : 'No', B.hof ? 'Class of ' + B.hof.classYear : 'No'));
    var none = rows.length === 1;
    function franchises(side, x) {
      return sideCol(side, names, x.franchises.length ? [el('ul', { class: 'pc-list is-plain' }, x.franchises.map(function (f) {
        return el('li', null, [el('details', { class: 'pc-years' }, [el('summary', null, [el('span', { class: 'pc-fr-name', text: f.name }),
          el('span', { class: 'pc-fr-span', text: ' · ' + (f.from === f.to ? f.from : f.from + ' to ' + f.to) + ' · ' + f.seasons.length + (f.seasons.length === 1 ? ' season' : ' seasons') })]),
          el('ul', { class: 'pc-year-list' }, f.seasons.map(function (y) { return el('li', { text: y }); }))])]);
      }))] : [el('p', { class: 'pc-note', text: 'No games on record in this league.' })]);
    }
    var since = [A.since, B.since].filter(Boolean)[0];
    return [
      block('Achievements', none ? [el('p', { class: 'pc-note', text: 'Neither player has a league award, title or weekly honor yet.' })] : [rowsTable('Achievements', rows),
        el('p', { class: 'pc-note', text: 'Select a count to see the seasons. Weekly and monthly honors list each season with how many that season. Only honors this league has awarded count' + (since ? ' (records begin ' + since + ')' : '') + '.' })]),
      block('Franchises', [el('div', { class: 'pc-sw-grid' }, [franchises('a', A), franchises('b', B)]),
        el('p', { class: 'pc-note', text: 'Teams each player has played regular-season or postseason games for, in order.' })])
    ];
  }

  var LINE_ROWS = [
    ['g', 'Games', 'int', null], ['mpg', 'Minutes per game', 'd1', null], ['ppg', 'Points per game', 'd1', 'high'], ['rpg', 'Rebounds per game', 'd1', 'high'],
    ['apg', 'Assists per game', 'd1', 'high'], ['spg', 'Steals per game', 'd1', 'high'], ['bpg', 'Blocks per game', 'd1', 'high'],
    ['fgPct', 'FG%', 'pct', 'high'], ['tpPct', '3P%', 'pct', 'high'], ['ftPct', 'FT%', 'pct', 'high'], ['ts', 'TS%', 'pct', 'high'],
    ['per', 'PER', 'd1', 'high'], ['ws', 'Win Shares', 'd1', 'high'], ['ws48', 'WS/48', 'd3', 'high'], ['bpm', 'BPM', 'signed1', 'high'], ['vorp', 'VORP', 'd1', 'high'],
    ['pts', 'Total points', 'int', 'high'], ['trb', 'Total rebounds', 'int', 'high'], ['ast', 'Total assists', 'int', 'high']
  ];
  function lineBlock(title, la, lb, names, note) {
    if (!la && !lb) return block(title, [el('p', { class: 'pc-note', text: 'Neither player has ' + title.toLowerCase() + ' games on record.' })]);
    var rows = [tableHead(names)].concat(LINE_ROWS.map(function (r) {
      return compareRow({ id: r[0], label: r[1], fmt: r[2], better: r[3] }, la ? la[r[0]] : null, lb ? lb[r[0]] : null, 'perGame');
    }));
    return block(title, [rowsTable(title, rows), el('p', { class: 'pc-note', text: note })]);
  }
  function headToHeadBlock(save, names) {
    var h = C().headToHead(save, state.a, state.b);
    var kids = [];
    if (!h.count) kids.push(el('p', { class: 'pc-note', text: 'No games on record with these two on opposite teams.' + (h.together ? ' They played ' + h.together + (h.together === 1 ? ' game' : ' games') + ' as teammates.' : '') }));
    else {
      kids.push(el('p', { class: 'pc-lead', text: h.count + (h.count === 1 ? ' game' : ' games') + ' on opposite teams: ' + names.aShort + '’s team ' + h.record.a + '–' + h.record.b + '.' +
        (h.together ? ' Teammates in ' + h.together + (h.together === 1 ? ' game' : ' games') + '.' : '') }));
      var cols = [['g', 'Games', 'int', null], ['mpg', 'Minutes per game', 'd1', null], ['ppg', 'Points per game', 'd1', 'high'], ['rpg', 'Rebounds per game', 'd1', 'high'], ['apg', 'Assists per game', 'd1', 'high'],
        ['spg', 'Steals per game', 'd1', 'high'], ['bpg', 'Blocks per game', 'd1', 'high'], ['tpg', 'Turnovers per game', 'd1', 'low'], ['fgPct', 'FG%', 'pct', 'high'], ['tpPct', '3P%', 'pct', 'high'], ['ts', 'TS%', 'pct', 'high']];
      kids.push(rowsTable('Head-to-head averages', [tableHead(names)].concat(cols.map(function (c) { return compareRow({ id: c[0], label: c[1], fmt: c[2], better: c[3] }, h.lines.a[c[0]], h.lines.b[c[0]], 'perGame'); }))));
      kids.push(el('div', { class: 'pc-h2h-wrap' }, [el('table', { class: 'pc-h2h' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Games on opposite teams, newest first' }),
        el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: 'Game' }), el('th', { scope: 'col', text: 'Result' }),
          el('th', { scope: 'col' }, [sideTag('a', names.aShort)]), el('th', { scope: 'col' }, [sideTag('b', names.bShort)])])]),
        el('tbody', null, h.games.map(function (g) {
          function line(x) { return x.pts + ' pts · ' + x.trb + ' reb · ' + x.ast + ' ast · ' + Math.round(x.mp) + ' min'; }
          return el('tr', null, [
            el('td', null, [gameButton(save, g.id, g.dateLabel), el('span', { class: 'pc-h2h-type', text: ' ' + g.typeLabel })]),
            el('td', { text: g.teamA + ' ' + g.scoreA + ', ' + g.teamB + ' ' + g.scoreB + (g.ot ? ' (' + (g.ot > 1 ? g.ot : '') + 'OT)' : '') }),
            el('td', { text: line(g.a) }), el('td', { text: line(g.b) })
          ]);
        }))
      ])]));
    }
    kids.push(el('p', { class: 'pc-note', text: 'Games both played on opposite teams. A box score shows they were in the same game, not that they guarded each other. ' + h.coverage }));
    return block('Head-to-head', kids);
  }
  function careerTab(save, names) {
    var A = C().career(save, state.a), B = C().career(save, state.b);
    function yearsNode(n, ys, win) { return [el(win ? 'strong' : 'span', { class: 'pc-val', text: String(n || 0) }), n ? el('span', { class: 'pc-yrs', text: ys.join(', ') }) : null]; }
    var col = { better: 'high', fmt: 'int' };
    function countRow(label, ka, ya, kb, yb) {
      var e = M().edge(col, A[ka], B[kb || ka]);
      function c(side, n, ys) { var win = e === side; return el('div', { class: 'pc-cell is-' + side + (win ? ' is-win' : '') }, [win ? el('span', { class: 'pc-dot', 'aria-hidden': 'true' }) : null].concat(yearsNode(n, ys, win)).concat([win ? el('span', { class: 'hd-visually-hidden', text: ' (advantage)' }) : null])); }
      return el('div', { class: 'pc-row', role: 'row' }, [c('a', A[ka], A[ya]), el('div', { class: 'pc-label-cell', role: 'rowheader', text: label }), c('b', B[ka], B[ya])]);
    }
    var sum = [tableHead(names),
      plainRow('Seasons in this league', A.seasons, B.seasons), plainRow('Franchises', A.franchises, B.franchises),
      countRow('Playoff appearances', 'playoffs', 'playoffYears'), countRow('Finals appearances', 'finals', 'finalsYears'), countRow('Championships', 'championships', 'championshipYears'),
      compareRow({ label: 'Peak overall', fmt: 'rating', better: 'high' }, A.peak.value, B.peak.value, 'perGame', { rating: true }),
      plainRow('Peak reached', A.peak.when, B.peak.when),
      plainRow('Career earnings', A.earnings == null ? null : fmt(A.earnings, 'money'), B.earnings == null ? null : fmt(B.earnings, 'money'), 'Pay processed in this league; earnings aren’t an advantage')];
    function best(side, x) {
      return sideCol(side, names, x.best.length ? [el('ol', { class: 'pc-list' }, x.best.map(function (b) {
        return el('li', null, [el('strong', { text: b.label + ' ' + b.teams }), el('span', { text: ' · PER ' + b.per.toFixed(1) + ' · ' + fmt(b.ppg, 'd1') + ' pts, ' + fmt(b.rpg, 'd1') + ' reb, ' + fmt(b.apg, 'd1') + ' ast · ' + b.g + ' games' })]);
      }))] : [el('p', { class: 'pc-note', text: 'No qualified season yet.' })]);
    }
    function miles(side, x) {
      return sideCol(side, names, x.milestones.length ? [el('ul', { class: 'pc-list' }, x.milestones.map(function (m) { return el('li', { text: m.text + ' (' + m.total.toLocaleString() + ')' }); }))]
        : [el('p', { class: 'pc-note', text: 'No career milestone reached yet.' })]);
    }
    return [
      el('div', { class: 'pc-opts' }, [diffToggle()]),
      block('Career summary', [rowsTable('Career summary', sum), el('p', { class: 'pc-note', text: 'Playoff appearances count seasons in a playoff series; the Play-In doesn’t count. Peak overall uses season-end snapshots and today’s rating.' })]),
      el('div', { class: 'pc-two' }, [
        lineBlock('Regular season', A.regular, B.regular, names, 'Career totals divided by games; percentages from career makes and attempts.'),
        lineBlock('Postseason', A.postseason, B.postseason, names, 'Playoff and Play-In games, as player profiles count them.')
      ]),
      el('div', { class: 'pc-two' }, [
        block('Best seasons', [el('div', { class: 'pc-sw-grid' }, [best('a', A), best('b', B)]), el('p', { class: 'pc-note', text: 'Top three regular seasons by PER, among seasons with at least 40% of the team’s games.' })]),
        block('Milestones', [el('div', { class: 'pc-sw-grid' }, [miles('a', A), miles('b', B)]), el('p', { class: 'pc-note', text: 'The highest mark passed in career regular-season totals.' })])
      ]),
      headToHeadBlock(save, names)
    ];
  }

  function contractsTab(save, names) {
    var A = C().contract(save, state.a), B = C().contract(save, state.b);
    function v(x, f) { var c = x.contract; return c ? f(c) : null; }
    function money(n) { return n == null ? null : fmt(n, 'money'); }
    var rows = [tableHead(names),
      plainRow('Status', A.statusLabel, B.statusLabel),
      plainRow(A.current && B.current ? 'Contract' : A.current || B.current ? 'Contract (or last)' : 'Last contract', v(A, function (c) { return c.type; }), v(B, function (c) { return c.type; })),
      plainRow('Team', v(A, function (c) { return c.team; }), v(B, function (c) { return c.team; })),
      plainRow('Signed', v(A, function (c) { return c.signed; }), v(B, function (c) { return c.signed; })),
      plainRow('Term', v(A, function (c) { return c.start === c.end ? c.start : c.start + ' to ' + c.end; }), v(B, function (c) { return c.start === c.end ? c.start : c.start + ' to ' + c.end; })),
      plainRow('Salary this season', v(A, function (c) { return money(c.salary); }), v(B, function (c) { return money(c.salary); })),
      plainRow('Cap hit this season', v(A, function (c) { return money(c.capHit); }), v(B, function (c) { return money(c.capHit); })),
      plainRow('Total value', v(A, function (c) { return money(c.total); }), v(B, function (c) { return money(c.total); })),
      plainRow('Average per year', v(A, function (c) { return money(c.aav); }), v(B, function (c) { return money(c.aav); })),
      plainRow('Seasons left', A.current ? A.contract.remaining : null, B.current ? B.contract.remaining : null, 'Including this season'),
      plainRow('Guaranteed money left', A.current ? money(A.contract.remainingGuaranteed) : null, B.current ? money(B.contract.remainingGuaranteed) : null),
      plainRow('Free agency', v(A, function (c) { return c.freeAgency ? c.freeAgency.year + ' (' + c.freeAgency.status + ')' : null; }), v(B, function (c) { return c.freeAgency ? c.freeAgency.year + ' (' + c.freeAgency.status + ')' : null; })),
      plainRow('No-trade clause', v(A, function (c) { return c.noTrade ? 'Yes' : 'No'; }), v(B, function (c) { return c.noTrade ? 'Yes' : 'No'; })),
      plainRow('Trade bonus', v(A, function (c) { return c.tradeBonusPct ? c.tradeBonusPct + '%' : 'None'; }), v(B, function (c) { return c.tradeBonusPct ? c.tradeBonusPct + '%' : 'None'; })),
      plainRow('Career earnings', money(A.earnings), money(B.earnings), 'Pay processed in this league')];
    function years(side, x) {
      var c = x.contract;
      if (!c) return sideCol(side, names, [el('p', { class: 'pc-note', text: 'No contract on record.' })]);
      return sideCol(side, names, [el('div', { class: 'pc-h2h-wrap' }, [el('table', { class: 'pc-h2h pc-ctable' }, [
        el('caption', { class: 'hd-visually-hidden', text: (side === 'a' ? names.a : names.b) + ': contract by season' }),
        el('thead', null, [el('tr', null, ['Season', 'Salary', 'Guarantee', 'Option'].map(function (t) { return el('th', { scope: 'col', text: t }); }))]),
        el('tbody', null, c.years.map(function (y) {
          return el('tr', { class: y.past ? 'is-past' : null }, [el('td', { text: y.label }), el('td', { text: fmt(y.salary, 'money') }), el('td', { text: dash(y.guarantee) }), el('td', { text: dash(y.option) })]);
        }))
      ])])]);
    }
    return [
      block('Contracts', [rowsTable('Contracts', rows), el('p', { class: 'pc-note', text: 'Contracts are shown side by side without marking a winner: a bigger salary isn’t better or worse on its own.' })]),
      block('Year by year', [el('div', { class: 'pc-sw-grid' }, [years('a', A), years('b', B)]), el('p', { class: 'pc-note', text: 'Seasons already played are dimmed.' })])
    ];
  }

  function ratingHistoryBlock(save, names) {
    function side(s) {
      var h = C().ratingHistory(save, state[s]);
      if (!h.length) return sideCol(s, names, [el('p', { class: 'pc-note', text: 'No rating snapshots on record.' })]);
      return sideCol(s, names, [el('div', { class: 'pc-h2h-wrap' }, [el('table', { class: 'pc-h2h pc-ctable' }, [
        el('caption', { class: 'hd-visually-hidden', text: (s === 'a' ? names.a : names.b) + ': rating history' }),
        el('thead', null, [el('tr', null, ['When', 'OVR', 'POT', 'Age', 'Team'].map(function (t) { return el('th', { scope: 'col', text: t }); }))]),
        el('tbody', null, h.slice().reverse().map(function (r) {
          return el('tr', null, [el('td', { text: r.label }), el('td', null, [Rt().el(r.ovr == null ? NaN : r.ovr)]), el('td', null, [Rt().el(r.pot == null ? NaN : r.pot)]), el('td', { text: dash(r.age) }), el('td', { text: dash(r.teamAbbr) })]);
        }))
      ])])]);
    }
    return block('Rating history', [el('div', { class: 'pc-sw-grid' }, [side('a'), side('b')]),
      el('p', { class: 'pc-note', text: 'Ratings recorded at the end of each season this league has played, newest first, then today. Seasons before the snapshots began aren’t estimated.' })]);
  }

  /* --- progression ----------------------------------------------------------------------- */

  var SVGNS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) { var n = document.createElementNS(SVGNS, tag); Object.keys(attrs || {}).forEach(function (k) { if (attrs[k] != null) n.setAttribute(k, attrs[k]); }); return n; }
  function niceStep(span) { var raw = span / 4, p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), m = raw / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; }

  // Two players over age or season, one measure, one axis. Identity: line style + marker shape + names, never colour alone.
  function progressChart(series, stat, xMode, names) {
    var all = series.a.concat(series.b);
    var wrap = el('div', { class: 'pc-chart' });
    if (!all.length) { wrap.appendChild(el('p', { class: 'pc-note', text: 'Neither player has a value to plot for ' + stat.label.toLowerCase() + '.' })); return wrap; }
    // the viewBox matches the panel's real width so labels stay at their CSS size on phones
    var host = document.querySelector('.pc-root'), avail = host && host.clientWidth ? host.clientWidth - 40 : 720;
    var W = Math.round(Math.max(280, Math.min(900, avail))), narrow = W < 520, H = narrow ? 240 : 280;
    var rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    var m = { l: Math.round(3 * rem), r: Math.round((narrow ? 4.5 : 6.5) * rem), t: 14, b: Math.round(2.2 * rem) };
    var xs = []; all.forEach(function (p) { if (xs.indexOf(p.x) === -1) xs.push(p.x); }); xs.sort(function (a, b) { return a - b; });
    var x0 = xs[0], x1 = xs[xs.length - 1], vs = all.map(function (p) { return p.v; });
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    if (stat.fmt === 'rating') { lo = Math.max(0, lo - 5); hi = Math.min(100, hi + 5); }
    if (hi === lo) { hi += stat.fmt === 'pct' ? 0.02 : 1; lo -= stat.fmt === 'pct' ? 0.02 : 1; }
    var st = niceStep(hi - lo); lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st;
    if (stat.id !== 'per' && stat.id !== 'ws' && lo < 0) lo = 0;
    var X = function (v) { return x0 === x1 ? m.l + (W - m.l - m.r) / 2 : m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r); };
    var Y = function (v) { return m.t + (hi - v) / (hi - lo) * (H - m.t - m.b); };
    var xLabel = function (v) { return xMode === 'age' ? String(v) : window.HDSeason.label(v); };
    var vText = function (v) { return v == null ? '—' : fmt(v, stat.fmt, 'perGame'); };
    var g = svg('svg', { class: 'pc-chart-svg', viewBox: '0 0 ' + W + ' ' + H, role: 'img', preserveAspectRatio: 'xMidYMid meet',
      'aria-label': stat.label + ' by ' + (xMode === 'age' ? 'age' : 'season') + ' for ' + names.a + ' and ' + names.b + '. The table below lists every value.' });
    for (var v = lo; v <= hi + 1e-9; v += st) {
      g.appendChild(svg('line', { class: 'pc-grid', x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }));
      var tl = svg('text', { class: 'pc-axis', x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }); tl.textContent = vText(v); g.appendChild(tl);
    }
    var every = Math.max(1, Math.ceil(xs.length / Math.max(2, Math.floor((W - m.l - m.r) / ((xMode === 'age' ? 2.2 : 4.5) * rem)))));
    xs.forEach(function (xv, i) {
      if ((xs.length - 1 - i) % every) return;   // counted from the latest, so the last label is always shown and never crowded
      var t = svg('text', { class: 'pc-axis', x: X(xv), y: H - 10, 'text-anchor': 'middle' }); t.textContent = xLabel(xv); g.appendChild(t);
    });
    var ends = [];
    ['a', 'b'].forEach(function (side) {
      var pts = series[side];
      if (!pts.length) return;
      if (pts.length > 1) g.appendChild(svg('polyline', { class: 'pc-line is-' + side, points: pts.map(function (p) { return X(p.x) + ',' + Y(p.v); }).join(' ') }));
      pts.forEach(function (p) {
        g.appendChild(side === 'a' ? svg('circle', { class: 'pc-mark is-a', cx: X(p.x), cy: Y(p.v), r: 4.5 })
          : svg('rect', { class: 'pc-mark is-b', x: X(p.x) - 4.5, y: Y(p.v) - 4.5, width: 9, height: 9, rx: 1.5 }));
      });
      var last = pts[pts.length - 1];
      ends.push({ side: side, x: X(last.x), y: Y(last.v), text: side === 'a' ? names.aShort : names.bShort });
    });
    // end labels, nudged apart when they'd collide
    if (ends.length === 2 && Math.abs(ends[0].y - ends[1].y) < 16) { var up = ends[0].y <= ends[1].y ? 0 : 1, mid = (ends[0].y + ends[1].y) / 2; ends[up].y = mid - 8; ends[1 - up].y = mid + 8; }
    ends.forEach(function (e) { var t = svg('text', { class: 'pc-end', x: e.x + 10, y: e.y + 4 }); t.textContent = e.text; g.appendChild(t); });
    // hover / keyboard layer: crosshair on the nearest x and a tooltip with both values
    var cross = svg('line', { class: 'pc-cross', y1: m.t, y2: H - m.b, x1: 0, x2: 0, visibility: 'hidden' }); g.appendChild(cross);
    var hit = svg('rect', { class: 'pc-hit', x: m.l - 12, y: 0, width: W - m.l - m.r + 24, height: H, tabindex: '0', 'aria-label': 'Move through the ' + (xMode === 'age' ? 'ages' : 'seasons') + ' with the arrow keys' });
    g.appendChild(hit);
    var tip = el('div', { class: 'pc-tip', role: 'status', 'aria-live': 'polite', hidden: true });
    var at = -1;
    function valueAt(side, xv) { var p = series[side].filter(function (q) { return q.x === xv; })[0]; return p ? p : null; }
    function show(i) {
      at = Math.max(0, Math.min(xs.length - 1, i));
      var xv = xs[at], px = X(xv);
      cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
      var pa = valueAt('a', xv), pb = valueAt('b', xv);
      tip.textContent = '';
      tip.appendChild(el('strong', { text: xMode === 'age' ? 'Age ' + xv : window.HDSeason.label(xv) }));
      [['a', pa], ['b', pb]].forEach(function (r) {
        tip.appendChild(el('span', { class: 'pc-tip-row' }, [sideTag(r[0], r[0] === 'a' ? names.aShort : names.bShort),
          el('span', { text: ' ' + vText(r[1] && r[1].v) + (r[1] && xMode === 'age' && r[1].season ? ' (' + r[1].season + ')' : r[1] && xMode !== 'age' && r[1].age != null ? ' (age ' + r[1].age + ')' : '') })]));
      });
      tip.hidden = false;
      var frac = px / W;
      tip.style.left = (frac * 100) + '%';
      tip.style.transform = frac > 0.6 ? 'translateX(calc(-100% - 0.75rem))' : 'translateX(0.75rem)';
    }
    function hide() { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); }
    function nearest(evt) {
      var r = g.getBoundingClientRect(), px = (evt.clientX - r.left) / r.width * W, best = 0;
      xs.forEach(function (xv, i) { if (Math.abs(X(xv) - px) < Math.abs(X(xs[best]) - px)) best = i; });
      return best;
    }
    hit.addEventListener('mousemove', function (e) { show(nearest(e)); });
    hit.addEventListener('mouseleave', hide);
    hit.addEventListener('focus', function () { show(at < 0 ? xs.length - 1 : at); });
    hit.addEventListener('blur', hide);
    hit.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show(at + (e.key === 'ArrowRight' ? 1 : -1)); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); show(e.key === 'Home' ? 0 : xs.length - 1); }
    });
    wrap.appendChild(g); wrap.appendChild(tip);
    return wrap;
  }
  function legend(names) {
    return el('div', { class: 'pc-legend', 'aria-hidden': 'true' }, [
      el('span', { class: 'pc-key is-a' }, [el('span', { class: 'pc-swatch is-a' }), el('span', { text: names.a + ' (solid, circles)' })]),
      el('span', { class: 'pc-key is-b' }, [el('span', { class: 'pc-swatch is-b' }), el('span', { text: names.b + ' (dashed, squares)' })])
    ]);
  }
  function progressionTab(save, names) {
    var P = window.HDPlayerCompareCareer, ps = state.prog, stat = P.PROGRESS_STATS.filter(function (x) { return x.id === ps.stat; })[0] || P.PROGRESS_STATS[0];
    var rows = { a: P.progression(save, state.a), b: P.progression(save, state.b) };
    function pointsOf(list) {
      var out = [];
      list.forEach(function (r) {
        var v = r[stat.id], xv = ps.x === 'age' ? r.age : r.seasonYear;
        if (v == null || xv == null) return;
        // a player traded mid-season has one row per season already (stints summed)
        out.push({ x: xv, v: v, season: r.label, age: r.age });
      });
      // today's rating for a player with no stats yet (prospects, rookies before opening night)
      return out.sort(function (a, b) { return a.x - b.x; });
    }
    var series = { a: pointsOf(rows.a), b: pointsOf(rows.b) };
    var statSel = el('select', { class: 'hd-select', 'data-pc-prog': 'stat', 'aria-label': 'Measure' }, P.PROGRESS_STATS.map(function (x) { return el('option', { value: x.id, text: x.label }); }));
    statSel.value = stat.id;
    var xSeg = el('div', { class: 'hd-segmented pc-seg', role: 'radiogroup', 'aria-label': 'Line up by' }, [['age', 'By age'], ['season', 'By season']].map(function (o) {
      return el('label', null, [el('input', { type: 'radio', name: 'pc-prog-x', value: o[0], checked: ps.x === o[0], 'data-pc-prog': 'x' }), el('span', { text: o[1] })]);
    }));
    function table(side) {
      var list = rows[side];
      if (!list.length) return sideCol(side, names, [el('p', { class: 'pc-note', text: 'No regular-season games on record.' })]);
      return sideCol(side, names, [el('div', { class: 'pc-h2h-wrap' }, [el('table', { class: 'pc-h2h pc-ctable' }, [
        el('caption', { class: 'hd-visually-hidden', text: (side === 'a' ? names.a : names.b) + ': season by season' }),
        el('thead', null, [el('tr', null, ['Season', 'Age', 'Team', 'G', 'OVR', 'PPG', 'RPG', 'APG', 'TS%', 'PER', 'WS'].map(function (t) { return el('th', { scope: 'col', text: t }); }))]),
        el('tbody', null, list.map(function (r) {
          return el('tr', null, [el('td', { text: r.label }), el('td', { text: dash(r.age) }), el('td', { text: dash(r.teams) }), el('td', { text: String(r.g) }),
            el('td', null, [r.ovr == null ? el('span', { text: '—', title: 'No rating snapshot for this season' }) : Rt().el(r.ovr)]),
            el('td', { text: fmt(r.ppg, 'd1') }), el('td', { text: fmt(r.rpg, 'd1') }), el('td', { text: fmt(r.apg, 'd1') }), el('td', { text: fmt(r.ts, 'pct') }),
            el('td', { text: fmt(r.per, 'd1') }), el('td', { text: fmt(r.ws, 'd1') })]);
        }))
      ])])]);
    }
    function eraTable(side) {
      var list = P.era(save, state[side]);
      if (!list.length) return sideCol(side, names, [el('p', { class: 'pc-note', text: 'No regular-season games on record.' })]);
      return sideCol(side, names, [el('div', { class: 'pc-h2h-wrap' }, [el('table', { class: 'pc-h2h pc-ctable' }, [
        el('caption', { class: 'hd-visually-hidden', text: (side === 'a' ? names.a : names.b) + ': league context by season' }),
        el('thead', null, [el('tr', null, [['Season'], ['League pace', 'Possessions per 48 minutes, league-wide'], ['League TS%'], ['TS%'], ['TS+', '100 × the player’s TS% ÷ the league’s'], ['PTS/100', 'Points per 100 possessions on the court']]
          .map(function (t) { return el('th', { scope: 'col', title: t[1] || null, text: t[0] }); }))]),
        el('tbody', null, list.map(function (r) {
          return el('tr', null, [el('td', { text: r.label }), el('td', { text: fmt(r.leaguePace, 'd1') }), el('td', { text: fmt(r.leagueTs, 'pct') }), el('td', { text: fmt(r.ts, 'pct') }),
            el('td', { text: r.tsPlus == null ? '—' : String(Math.round(r.tsPlus)) }), el('td', { text: fmt(r.pts100, 'd1') })]);
        }))
      ])])]);
    }
    var noRating = stat.id === 'ovr' && !series.a.length && !series.b.length;
    return [
      el('div', { class: 'pc-opts' }, [el('div', { class: 'hd-select-wrap' }, [statSel]), xSeg]),
      block(stat.label + (ps.x === 'age' ? ' by age' : ' by season'), [legend(names), progressChart(series, stat, ps.x, names),
        el('p', { class: 'pc-note', text: (stat.id === 'ovr' ? 'Overall is the rating recorded at the end of each season (today’s for the season in progress); seasons before the snapshots began have no point' + (noRating ? ', and neither player has one yet' : '') + '. ' : 'Regular seasons only, career totals ÷ games per season. ') +
          (ps.x === 'age' ? 'Lined up by age on February 1 of each season, as career statistics count it.' : 'Lined up by season.') })]),
      block('Season by season', [el('div', { class: 'pc-sw-grid' }, [table('a'), table('b')])]),
      block('League context', [el('div', { class: 'pc-sw-grid' }, [eraTable('a'), eraTable('b')]),
        el('p', { class: 'pc-note', text: 'How the league played each season, from every recorded game: pace and true shooting. TS+ puts a player’s efficiency against that season’s league (100 = league average). Points per 100 possessions come from the on-court tracking and show “—” where a season wasn’t tracked. Nothing is adjusted by estimate.' })])
    ];
  }

  /* --- saved comparisons ------------------------------------------------------------------ */

  function SV() { return window.HDPlayerCompareSaved; }
  function savedBar(save) {
    if (!SV()) return null;
    var list = SV().list(save);
    var mine = list.filter(function (x) { return (x.a === state.a && x.b === state.b) || (x.a === state.b && x.b === state.a); })[0];
    return el('div', { class: 'pc-saved' }, [
      el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-pc-save': '', disabled: !(state.a && state.b), text: mine ? 'Saved ✓' : 'Save comparison', title: mine ? 'Saved as “' + mine.name + '”' : null }),
      list.length ? el('details', { class: 'pc-saved-list' }, [el('summary', { text: 'Saved comparisons (' + list.length + ')' }),
        el('ul', { class: 'pc-list is-plain' }, list.map(function (x) {
          return el('li', { class: 'pc-saved-row' }, [
            el('button', { class: 'pc-game', type: 'button', 'data-pc-open-saved': x.id, disabled: x.missing, text: x.name }),
            el('span', { class: 'pc-note', text: ' ' + (x.missing ? 'a player is no longer on record' : 'saved ' + window.HDSeason.formatDate(x.created)) }),
            el('button', { class: 'hd-btn is-quiet pc-saved-del', type: 'button', 'data-pc-del-saved': x.id, 'aria-label': 'Delete saved comparison ' + x.name, text: 'Delete' })
          ]);
        }))]) : null
    ]);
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
      var bar = savedBar(save); if (bar) root.appendChild(bar);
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
          : state.tab === 'ratings' ? ratingsTab(save, names) : state.tab === 'tendencies' ? tendenciesTab(save, names)
          : state.tab === 'career' ? careerTab(save, names) : state.tab === 'progression' ? progressionTab(save, names) : state.tab === 'achievements' ? achievementsTab(save, names)
          : state.tab === 'contracts' ? contractsTab(save, names) : overviewTab(save, names);
        parts.forEach(function (p) { if (p) panel.appendChild(p); });
        root.appendChild(panel);
      }
      if (focusSel) { var back = root.querySelector(focusSel); if (back) back.focus(); }
    }
    // Saves the live save after fn() changed the saved comparisons; puts them back if the write fails
    function persist(fn) {
      var before = JSON.stringify(save.playerCompare || null);
      fn();
      if (!window.HDSaves) return Promise.resolve(true);
      return window.HDSaves.update(save).then(function () { return true; }).catch(function () {
        save.playerCompare = JSON.parse(before); window.alert('The saved comparisons couldn’t be saved.'); return false;
      });
    }
    // Sensible starting values for the Same Age and Date Range samples
    function periodDefaults(side) {
      var f = state.f[side], other = state.f[side === 'a' ? 'b' : 'a'];
      if (f.period === 'age') {
        var mine = M().ages(save, state[side]), theirs = M().ages(save, state[side === 'a' ? 'b' : 'a']);
        if (f.age == null || mine.indexOf(f.age) === -1) {
          var shared = mine.filter(function (a) { return theirs.indexOf(a) !== -1; });
          f.age = other.period === 'age' && mine.indexOf(other.age) !== -1 ? other.age : shared.length ? shared[shared.length - 1] : mine.length ? mine[mine.length - 1] : null;
        }
      }
      if (f.period === 'range') {
        if (!f.to) f.to = other.period === 'range' && other.to ? other.to : save.calendar.currentDate;
        if (!f.from) f.from = other.period === 'range' && other.from ? other.from : window.HDSeason.addDays(f.to, -30);
      }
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
      if ((t = e.target.closest('[data-pc-save]'))) {
        persist(function () { SV().add(save, state.a, state.b, ''); }).then(function () { draw('[data-pc-save]'); }); return;
      }
      if ((t = e.target.closest('[data-pc-del-saved]'))) {
        var did = t.getAttribute('data-pc-del-saved');
        persist(function () { SV().remove(save, did); }).then(function () { draw('[data-pc-save]'); var d = root.querySelector('.pc-saved-list'); if (d) d.open = true; }); return;
      }
      if ((t = e.target.closest('[data-pc-open-saved]'))) {
        var rec = SV().list(save).filter(function (x) { return x.id === t.getAttribute('data-pc-open-saved'); })[0];
        if (rec && !rec.missing) {
          state.a = rec.a; state.b = rec.b; state.pick = null; state.f = { a: newFilter(save), b: newFilter(save) };
          ['a', 'b'].forEach(function (sd) { var ys = M().seasons(save, state[sd]); if (ys.length && ys.indexOf(state.f[sd].season) === -1) state.f[sd].season = ys[0]; });
          draw('[data-pc-save]');
        }
        return;
      }
      if ((t = e.target.closest('[data-pc-game]'))) {
        var gid = t.getAttribute('data-pc-game');
        if (stored(save, gid) && window.HDWatchLive) window.HDWatchLive.open(save, gid, { mode: 'history', tab: 'summary' });
        return;
      }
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
      if ((t = e.target.closest('[data-pc-q]')) && state.pick) {
        // text boxes already refreshed on input; their change fires on blur, and rebuilding then would swallow the click on a result
        var qk = t.getAttribute('data-pc-q');
        if (state.q[state.pick][qk] !== t.value) { state.q[state.pick][qk] = t.value; refreshResults(); }
        return;
      }
      if ((t = e.target.closest('[data-pc-f]'))) {
        var side = t.getAttribute('data-side'), k = t.getAttribute('data-pc-f');
        state.f[side][k] = k === 'season' || k === 'age' ? (t.value === '' ? null : Number(t.value)) : t.value;
        if (k === 'period') periodDefaults(side);
        draw('[data-pc-f="' + k + '"][data-side="' + side + '"]'); return;
      }
      if ((t = e.target.closest('[data-pc-prog]'))) { state.prog[t.getAttribute('data-pc-prog')] = t.value; draw(t.getAttribute('data-pc-prog') === 'x' ? '[data-pc-prog="x"][value="' + t.value + '"]' : '[data-pc-prog="stat"]'); return; }
      if ((t = e.target.closest('[data-pc-mode]'))) { state.mode = t.value; draw('[data-pc-mode][value="' + t.value + '"]'); return; }
      if ((t = e.target.closest('[data-pc-diff]'))) { state.diff = t.checked; draw('[data-pc-diff]'); }
    });
    draw();
  }

  window.HDPlayerCompareUI = { render: render, configure: configure, canOpen: canOpen, compareWith: compareWith };
})();
