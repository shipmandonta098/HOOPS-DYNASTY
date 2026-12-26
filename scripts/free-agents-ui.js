/* ==========================================================================
   HOOPS DYNASTY — Free Agents section
   Lays out HDFreeAgency (scripts/free-agency.js), which owns every number:
   pool, status (UFA / RFA from the contracts), stat lines, asking terms,
   cap / roster checks and the player's decision. This file only shows them,
   filters and sorts, and runs the negotiation dialog.
   Styles: styles/free-agents.css (table look shared with styles/stats.css)

   - Sub-tabs: Available (default; can be negotiated with), Re-sign, Waivers,
     Offer Sheets and Upcoming (next summer's class from the contracts; read-only).
   - Header: the user's roster, payroll and the league's contract limits.
   - Available: search, position, type, age, OVR, POT, asking salary, years
     and "players you can afford"; sortable headers (default OVR, high
     first); pages of PAGE rows.
   - Negotiate: Player / Demands (his agent, the agent's opening position,
     ask, years, desired role) / Your offer (salary slider over the legal range
     in $100K stops plus the exact limits and his ask, length, option on the
     final season (none / player / team; invalid choices disabled with the
     reason), offered role, the agent's reaction to role and option, roster-fit
     warnings) / Financial summary (year-by-year from HDFreeAgency.salaries with
     the option year marked PO green / TO blue, structure, guaranteed, optional
     and maximum money, free-agency year, cap space now and after, roster spots,
     tax and release notes). A release is confirmed with a second click and
     happens only if he accepts. The agent answers every offer, in the third
     person: the main reason and, when one exists, what would get it done. Every offer persists a copy of the save
     (HDSaves.update, ctx.replaceSave).
   - Re-sign: your players whose contracts end this season (asking terms moved
     by morale, outlook, UFA / RFA after); Negotiate opens the same dialog in
     extension mode (deal starts next season, Bird rights: no cap / roster
     checks). Anyone not extended reaches free agency at the rollover.
   - Waivers: players released with time on their contracts, clear date,
     the user's waiver priority; Claim / Withdraw claim (decided when he
     clears).
   - Offer sheets: another team's restricted free agent opens the dialog in
     sheet mode (no options; his team can match within CONFIG.sheetDays). The
     Offer Sheets tab lists the user's pending sheets and sheets on his RFAs,
     with Match / Let him go (unanswered at the deadline: he leaves).
   - movesSection(ctx): the profile's Roster Moves for the user's players:
     Release (to waivers, dead-money note) and Buy Out (an amount slider over
     the guaranteed money owed; the agent answers and names his number).
   - Names open profiles (delegated [data-player-id] in the shell).

   HDFreeAgentsUI.render(container, save, ctx)
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function FA() { return window.HDFreeAgency; }
  function money(v) { return window.HDFinance.money(v); }

  var PAGE = 25;
  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  var AGES = [['', 'All ages'], ['-24', '24 and under'], ['25-29', '25–29'], ['30-33', '30–33'], ['34-', '34 and over']];
  var MINS = [['', 'Any'], ['50', '50+'], ['60', '60+'], ['65', '65+'], ['70', '70+'], ['75', '75+']];
  var ASKS = [['', 'Any'], ['min', 'Minimum only'], ['5000000', 'Up to $5M'], ['10000000', 'Up to $10M'], ['20000000', 'Up to $20M'], ['30000000', 'Up to $30M']];
  var UP_FILTERS = [['all', 'All'], ['UFA', 'UFA'], ['RFA', 'RFA'], ['player-option', 'Player Options'], ['team-option', 'Team Options']];
  function Pn() { return window.HDPersonnel; }
  // a reason / refusal text about player p, with p's pronouns (scripts/personnel.js fill)
  function reasonFor(map, key, p) { return map[key] == null ? undefined : Pn().fill(map[key], p); }
  var REASONS = {
    'not-available': '{He} {is} no longer a free agent.',
    'rfa-rights': 'Restricted free agent: {his} former team holds matching rights.',
    'sheet-pending': '{He} {has} signed an offer sheet; {his} team is deciding whether to match.',
    'sheet-option': 'Offer sheets can’t include options.',
    'cooldown': '{He} {has} stopped talking to your team for now.',
    'agent-refuses': 'The agent won’t take your calls: trust in you is Hostile. It only recovers as relations drift back toward neutral at the next new season.',
    'roster-full': 'Your roster is full. Release a player to make room.',
    'below-minimum': 'The offer is below the league minimum for {his} experience.',
    'above-maximum': 'The offer is above the league maximum for {his} experience.',
    'years': 'That contract is longer than the league allows.',
    'option-off': 'This league doesn’t allow that option (Settings → Financial Rules).',
    'guarantee-off': 'This league doesn’t allow that guarantee type (Settings → Financial Rules).',
    'ten-day-off': '10-day contracts are turned off in this league.',
    'hardship-off': 'Hardship exceptions are turned off in this league.',
    'over-cap': 'Not enough cap space. Over the cap you can only offer the minimum (up to 2 years).',
    'over-cap-nomin': 'Not enough cap space, and this league has no minimum-salary exception (Settings → Financial Rules).',
    'hard-cap': 'This deal would put your payroll over the hard cap. Under a hard cap every signing must fit.',
    'roster-size': 'You can’t release a player below the roster minimum.',
    'option-length': 'Options need a contract of at least 2 years.',
    'option-minimum': 'Options aren’t available on minimum contracts.',
    'option-invalid': 'That option isn’t available.',
'not-expiring': '{His} contract doesn’t end this season.',
    'not-on-roster': '{He} {is} not on your roster.',
    'on-waivers': '{He} {is} on waivers. Claim {him} from the Waivers tab, or sign {him} once {he} clear{s}.',
    'too-early': '10-day contracts open on January 5.',
    'ten-day-limit': '{He} {has} had the league’s maximum of 10-day contracts with your team this season: offer a standard contract.',
    'into-postseason': 'Too late in the season: a 10-day contract can’t run into the postseason.',
    'phase': '10-day contracts are signed during the regular season.',
    'rfa': 'Restricted free agent: only a standard offer sheet is possible.',
    'no-injury-data': 'Hardship exceptions aren’t available in this league (no injury records).',
    'no-hardship': 'Your team doesn’t have an approved hardship exception.',
    'not-qualified': 'Your team doesn’t qualify for a hardship exception.',
    'hardship-full': 'Your hardship roster spots are all in use.',
    'on-leave': '{He} {is} on maternity leave: a 10-day contract is for players who can play now.',
    'not-ten-day': '{He} {is} not on a 10-day contract with your team.'
  };
  var CONTRACT_TYPES = [['standard', 'Standard contract'], ['10-day', '10-day contract'], ['hardship', 'Hardship 10-day contract']];
  var GUARANTEES = [['full', 'Fully guaranteed'], ['partial', 'Partially guaranteed'], ['none', 'Non-guaranteed']];
  var GTD_SAYS = { secure: ['Appreciated', 'meets'], tolerates: ['Acceptable', 'open'], hesitant: ['Hesitant', 'reluctant'], opposed: ['Opposed', 'reluctant'], refuses: ['Won’t accept', 'no'] };
  var EXCEPTIONS = { 'cap-space': 'Fits under the cap', 'bird-rights': 'Bird rights (your own free agent): the cap doesn’t apply', 'minimum': 'Minimum exception: allowed over the cap', 'no-cap': 'No salary cap in this league' };
  // the over-cap text depends on the league's minimum exception (HDFinancialRules)
  function capReason(save, key) {
    if (key !== 'over-cap') return key;
    var R = window.HDFinancialRules && window.HDFinancialRules.read(save.league.rules);
    return R && R.minException === 'off' ? 'over-cap-nomin' : key;
  }

  var state = null;
  function defaults(save) {
    return { saveId: save.id, tab: 'available', search: '', position: '', type: '', age: '', ovr: '', pot: '', ask: '', years: '', afford: false,
      sort: { key: 'ovr', dir: 'desc' }, page: 0, up: 'all', upSort: { key: 'ovr', dir: 'desc' }, upPage: 0 };
  }

  function name(p) { return p.firstName + ' ' + p.lastName; }
  function d1(v) { return v == null || !isFinite(v) ? '—' : v.toFixed(1); }
  function teamOf(save, id) { return id ? (save.teams || []).filter(function (t) { return t.id === id; })[0] || null : null; }
  function seasonLabel(y) { return window.HDSeason.label(y); }

  function teamBadge(t, fallbackName) {
    if (!t) return fallbackName ? el('span', { class: 'st-abbr', title: fallbackName, text: fallbackName }) : el('span', { class: 'st-muted', text: '' });
    return el('span', { class: 'st-team', title: t.city + ' ' + t.name }, [
      t.logo ? el('img', { src: t.logo, alt: '', width: '20', height: '20', loading: 'lazy' }) : null,
      el('span', { class: 'st-abbr', text: t.abbreviation })
    ]);
  }
  function ratingCell(v) { return el('td', null, [window.HDRatings.el(v)]); }
  function wstar(kind, id, label, node) { var U = window.HDWatchListUI; return U ? U.withStar(kind, id, label, node) : node; }   // the Watch List star (watchlist-ui.js)
  function playerCell(p, extra) {
    return el('th', { scope: 'row', class: 'st-col-id fa-col-name' }, [
      el('span', { class: 'fa-id' }, [
        dom.portrait(p.portrait, { className: 'fa-portrait' }),
        el('span', { class: 'fa-id-text' }, [
          wstar('player', p.id, name(p), el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': p.id, 'aria-haspopup': 'dialog', title: name(p) }, [el('span', { class: 'st-name', text: name(p) })])),
          extra ? el('span', { class: 'fa-sub', text: extra }) : null
        ])
      ])
    ]);
  }

  function select(id, label, value, opts, key) {
    return el('div', { class: 'hd-field st-field' }, [
      el('label', { class: 'hd-label', for: id, text: label }),
      el('div', { class: 'hd-select-wrap' }, [
        el('select', { class: 'hd-select', id: id, 'data-fa-set': key }, opts.map(function (o) {
          return el('option', { value: o[0], text: o[1], selected: String(o[0]) === String(value) });
        }))
      ])
    ]);
  }

  // nulls (no stats) always sort last
  function compare(a, b, dir) {
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    var c = typeof a === 'string' ? a.localeCompare(b) : a - b;
    return dir === 'asc' ? c : -c;
  }

  function sortHead(cols, sort, attr) {
    return el('tr', null, cols.map(function (c) {
      var active = sort.key === c.id, dir = active ? sort.dir : null;
      var attrs = { scope: 'col', class: c.cls || null, 'aria-sort': active ? (dir === 'asc' ? 'ascending' : 'descending') : null };
      if (c.nosort) return el('th', attrs, [el('abbr', { title: c.title || c.label, text: c.label })]);
      var b = { class: 'st-sort', type: 'button', title: c.title || c.label,
        'aria-label': (c.title || c.label) + (active ? (dir === 'asc' ? ', sorted ascending' : ', sorted descending') : ', sort') };
      b[attr] = c.id;
      return el('th', attrs, [el('button', b, [
        el('abbr', { title: c.title || c.label, text: c.label }), el('span', { class: 'st-arrow', 'aria-hidden': 'true', text: active ? (dir === 'asc' ? '▲' : '▼') : '' })
      ])]);
    }));
  }

  function pager(total, page, attr) {
    var pages = Math.ceil(total / PAGE);
    if (pages <= 1) return null;
    var a = {}, b = {};
    a[attr] = String(page - 1); b[attr] = String(page + 1);
    return el('nav', { class: 'fa-pager', 'aria-label': 'Pages' }, [
      el('button', Object.assign({ class: 'hd-btn', type: 'button', disabled: page <= 0, text: 'Previous' }, a)),
      el('span', { class: 'fa-page', text: 'Page ' + (page + 1) + ' of ' + pages }),
      el('button', Object.assign({ class: 'hd-btn', type: 'button', disabled: page >= pages - 1, text: 'Next' }, b))
    ]);
  }

  /* --- render ---------------------------------------------------------------- */

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = defaults(save);
    var user = save.userTeamId;
    var root = el('div', { class: 'st-root fa-root' });
    container.appendChild(root);
    var tableHost, msgHost, rowsCache = null;

    function rows() { return rowsCache || (rowsCache = FA().available(save, user)); }
    // Commissioner Mode: "Sign" opens Edit Player's Sign section (the commissioner's terms, roster override)
    function cmSign(p) {
      var U = window.HDCommissionerUI;
      return U && U.signButton ? U.signButton(save, p, function (copy) {
        return window.HDSaves.update(copy).then(function () { save = copy; rowsCache = null; if (ctx && ctx.replaceSave) ctx.replaceSave(copy); draw(); });
      }) : null;
    }

    function draw() {
      root.textContent = '';
      var ov = FA().overview(save, user);
      var stat = function (label, value, cls) { return el('div', { class: 'fa-stat' + (cls ? ' ' + cls : '') }, [el('dt', { text: label }), el('dd', { text: value })]); };
      root.appendChild(el('dl', { class: 'fa-overview', 'aria-label': 'Your team' }, [
        stat('Roster', ov.rosterCount + ' / ' + ov.rosterMax),
        stat('Open spots' + (ov.heldSpots ? ' (after sheets)' : ''), String(ov.spots), ov.spots ? '' : 'is-bad'),
        stat('Payroll', money(ov.payroll)),
        stat('Salary cap', money(ov.cap)),
        stat('Cap space' + (ov.heldSalary ? ' (after sheets)' : ''), ov.capSpace == null ? '—' : money(ov.capSpace), ov.capSpace == null ? '' : ov.capSpace >= 0 ? 'is-good' : 'is-bad'),
        stat('Luxury tax', money(ov.tax)),
        stat('Min. contract', money(ov.minContract)),
        stat('Max. contract', money(ov.maxContract))
      ]));
      msgHost = el('p', { class: 'fa-msg', role: 'status', 'aria-live': 'polite' });
      root.appendChild(msgHost);
      root.appendChild(el('div', { class: 'st-tabs-row' }, [
        el('div', { class: 'sc-tabs st-views', role: 'tablist', 'aria-label': 'Free agents' }, [['available', 'Available'], ['resign', 'Re-sign' + (FA().expiring(save, user).length + FA().shortTerm(save, user).length ? ' (' + (FA().expiring(save, user).length + FA().shortTerm(save, user).length) + ')' : '')], ['waivers', 'Waivers' + (FA().waiverList(save).length ? ' (' + FA().waiverList(save).length + ')' : '')], ['sheets', 'Offer Sheets' + (FA().sheets(save, user).length ? ' (' + FA().sheets(save, user).length + ')' : '')], ['upcoming', 'Upcoming']].map(function (v) {
          return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === v[0]), 'data-fa-tab': v[0], text: v[1] });
        }))
      ]));
      if (state.tab === 'available') drawAvailableFilters(); else if (state.tab === 'waivers' || state.tab === 'resign' || state.tab === 'sheets') root.appendChild(el('div', { class: 'st-filters' }, [search()])); else drawUpcomingFilters();
      tableHost = el('div', { class: 'st-table-host' });
      root.appendChild(tableHost);
      drawTable();
    }

    function search() {
      return el('div', { class: 'hd-field st-field st-search' }, [
        el('label', { class: 'hd-label', for: 'fa-search', text: 'Search' }),
        el('input', { class: 'hd-input', id: 'fa-search', type: 'search', autocomplete: 'off', placeholder: 'Player or team', value: state.search, 'data-fa-search': '' })
      ]);
    }

    function drawAvailableFilters() {
      root.appendChild(el('div', { class: 'st-filters' }, [
        search(),
        select('fa-pos', 'Position', state.position, [['', 'All positions']].concat(POSITIONS.map(function (p) { return [p, p]; })), 'position'),
        select('fa-type', 'Type', state.type, [['', 'UFA and RFA'], ['UFA', 'UFA'], ['RFA', 'RFA']], 'type'),
        select('fa-age', 'Age', state.age, AGES, 'age'),
        select('fa-ovr', 'Overall', state.ovr, MINS, 'ovr'),
        select('fa-pot', 'Potential', state.pot, MINS, 'pot'),
        select('fa-ask', 'Asking salary', state.ask, ASKS, 'ask'),
        select('fa-years', 'Years', state.years, [['', 'Any']].concat(Array.apply(null, Array(Math.max(window.HDFinancialRules.maxYears(save.league.rules, false), window.HDFinancialRules.maxYears(save.league.rules, true)))).map(function (_, i) { return i + 1; }).map(function (y) { return [String(y), y + (y === 1 ? ' year' : ' years')]; })), 'years')
      ]));
      root.appendChild(el('div', { class: 'st-actions' }, [
        el('label', { class: 'st-toggle', title: 'Players you could pay at their asking terms today: cap space, the minimum exception or Bird rights (you may still need to release someone)' }, [
          el('input', { type: 'checkbox', checked: state.afford, 'data-fa-afford': '' }),
          el('span', { text: 'Show players you can afford' })
        ]),
        el('button', { class: 'hd-btn is-quiet st-reset', type: 'button', 'data-fa-reset': '', text: 'Reset filters' })
      ]));
    }

    function drawUpcomingFilters() {
      root.appendChild(el('div', { class: 'st-actions' }, [
        el('div', { class: 'st-cats', role: 'group', 'aria-label': 'Show' }, UP_FILTERS.map(function (f) {
          return el('button', { class: 'st-cat', type: 'button', 'aria-pressed': String(state.up === f[0]), 'data-fa-up': f[0], text: f[1] });
        }))
      ]));
      root.appendChild(el('div', { class: 'st-filters' }, [search()]));
    }

    function matchesSearch(p, extra) {
      var q = state.search.trim().toLowerCase();
      return !q || (name(p) + ' ' + (extra || '')).toLowerCase().indexOf(q) !== -1;
    }

    function filteredAvailable() {
      var age = state.age.split('-');
      var lo = age[0] ? +age[0] : 0, hi = age.length > 1 && age[1] ? +age[1] : 99;
      if (state.age && age[0] === '') { lo = 0; hi = +age[1]; }
      return rows().filter(function (r) {
        var p = r.player, t = teamOf(save, r.fromTeamId);
        if (!matchesSearch(p, (t ? t.city + ' ' + t.name + ' ' + t.abbreviation : r.fromTeamName || ''))) return false;
        if (state.position && p.position !== state.position) return false;
        if (state.type && r.status.type !== state.type) return false;
        if (state.age && (p.age < lo || p.age > hi)) return false;
        if (state.ovr && p.overall < +state.ovr) return false;
        if (state.pot && (p.potential || p.overall) < +state.pot) return false;
        if (state.ask === 'min' && !r.demand.isMinimum) return false;
        if (state.ask && state.ask !== 'min' && r.demand.salary > +state.ask) return false;
        if (state.years && r.demand.years !== +state.years) return false;
        if (state.afford && !r.affordable) return false;
        return true;
      });
    }

    function availKey(r, k) {
      var p = r.player, l = r.line;
      switch (k) {
        case 'name': return p.lastName + ' ' + p.firstName;
        case 'pos': return POSITIONS.indexOf(p.position);
        case 'age': return p.age;
        case 'ovr': return p.overall;
        case 'pot': return p.potential;
        case 'team': { var t = teamOf(save, r.fromTeamId); return t ? t.abbreviation : r.fromTeamName || null; }
        case 'type': return r.status.type;
        case 'mpg': return l ? l.mpg : null;
        case 'ppg': return l ? l.ppg : null;
        case 'rpg': return l ? l.rpg : null;
        case 'apg': return l ? l.apg : null;
        case 'per': return l ? l.per : null;
        case 'ask': return r.demand.salary;
        case 'yrs': return r.demand.years;
        case 'role': return FA().ROLE_LADDER.indexOf(r.role);
      }
      return null;
    }

    function drawTable() {
      tableHost.textContent = '';
      if (state.tab === 'available') drawAvailable(); else if (state.tab === 'waivers') drawWaivers(); else if (state.tab === 'resign') drawResign(); else if (state.tab === 'sheets') drawSheets(); else drawUpcoming();
    }

    // Your players whose contracts end this season: extend them now (the new deal starts next
    // season); anyone not extended reaches free agency at the rollover (you keep his Bird rights)
    // Your players on 10-day deals: offer a standard contract before the deal ends
    function drawShortTerm() {
      var list = FA().shortTerm(save, user).filter(function (r) { return matchesSearch(r.player, ''); });
      if (!list.length) return;
      tableHost.appendChild(el('p', { class: 'st-count', text: list.length + ' of your players ' + (list.length === 1 ? 'is' : 'are') + ' on 10-day contracts. Offer a standard contract before the deal ends, or ' +
        (list.length === 1 ? Pn().fill('{he} return{s}', list[0].player) : 'they return') + ' to free agency (a second 10-day contract is possible once, from the Available tab).' }));
      var cols = [['Player', 'st-col-id fa-col-name'], ['POS', 'st-col-text'], ['AGE'], ['OVR'], ['DEAL', 'st-col-text', '10D: 10-day contract · H10D: hardship 10-day contract'], ['ENDS', 'st-col-text', 'Earliest expiration (and 3 team games)'],
        ['GAMES', null, 'Team games played since signing / needed'], ['PAY', null, 'What the 10-day contract pays'], ['ASKING', null, 'What the player wants on a standard contract'], ['', 'st-col-text']];
      var table = el('table', { class: 'st-table fa-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Your 10-day contracts' }),
        el('thead', null, [el('tr', null, cols.map(function (c) { return el('th', { scope: 'col', class: c[1] || null, title: c[2] || null, text: c[0] }); }))]),
        el('tbody', null, list.map(function (r, i) {
          var p = r.player, code = r.kind === 'hardship' ? 'H10D' : '10D';
          return el('tr', { class: (i % 2 ? 'is-alt' : '') || null }, [
            playerCell(p),
            el('td', { class: 'st-col-text', text: p.position }),
            el('td', { text: String(p.age) }),
            ratingCell(p.overall),
            el('td', { class: 'st-col-text' }, [el('abbr', { class: 'fin-tag is-' + code.toLowerCase(), title: r.kind === 'hardship' ? 'Hardship 10-day contract' : '10-day contract #' + r.number + ' with your team', text: code + (r.number ? ' #' + r.number : '') })]),
            el('td', { class: 'st-col-text', text: window.HDSeason.formatDate(r.end, 'medium') }),
            el('td', { text: r.played + ' / ' + r.games }),
            el('td', { text: money(r.salary) }),
            el('td', { text: money(r.demand.salary) }),
            el('td', { class: 'st-col-text' }, [el('button', { class: 'hd-btn is-primary fa-negotiate', type: 'button', 'data-fa-convert': p.id, text: 'Offer contract' })])
          ]);
        }))
      ]);
      tableHost.appendChild(el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': '10-day contracts table (scrolls)' }, [table]));
    }

    function drawResign() {
      var Y = save.calendar.seasonYear;
      drawShortTerm();
      var list = FA().expiring(save, user).filter(function (r) { return matchesSearch(r.player, ''); })
        .sort(function (a, b) { return b.player.overall - a.player.overall; });
      tableHost.appendChild(el('p', { class: 'st-count', text: list.length + ' of your players have contracts ending after ' + seasonLabel(Y) +
        '. Extend them now; anyone you don’t becomes a free agent when the next season starts (you keep their Bird rights).' }));
      if (!list.length) { tableHost.appendChild(el('div', { class: 'st-empty' }, [el('p', { class: 'st-empty-title', text: 'No expiring contracts' }), el('p', { class: 'st-empty-text', text: 'Players in the last season of their deals appear here.' })])); return; }
      var cols = [['Player', 'st-col-id fa-col-name'], ['POS', 'st-col-text'], ['AGE'], ['OVR'], ['POT'], ['SALARY', null, 'Salary this season'], ['ASKING', null, 'What the player wants to stay (morale moves it)'],
        ['YRS', null, 'Years the player wants'], ['ROLE', 'st-col-text', 'Role the player wants'], ['THEN', 'st-col-text', 'Free-agent status if not extended'], ['OUTLOOK', 'st-col-text', 'The player’s contract outlook (morale)'], ['', 'st-col-text']];
      var table = el('table', { class: 'st-table fa-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Your expiring contracts' }),
        el('thead', null, [el('tr', null, cols.map(function (c) { return el('th', { scope: 'col', class: c[1] || null, title: c[2] || null, text: c[0] }); }))]),
        el('tbody', null, list.map(function (r, i) {
          var p = r.player;
          return el('tr', { class: (i % 2 ? 'is-alt' : '') || null }, [
            playerCell(p),
            el('td', { class: 'st-col-text', text: p.position }),
            el('td', { text: String(p.age) }),
            ratingCell(p.overall), ratingCell(p.potential),
            el('td', { text: r.salary == null ? '—' : money(r.salary) }),
            el('td', { text: money(r.demand.salary) }),
            el('td', { text: String(r.demand.years) }),
            el('td', { class: 'st-col-text', text: FA().roleLabel(r.role) }),
            el('td', { class: 'st-col-text' }, [el('span', { class: 'fa-type fa-type-' + r.type.toLowerCase(), text: r.type })]),
            el('td', { class: 'st-col-text fa-outlook' + (r.willing ? '' : ' is-bad'), text: r.willing ? r.outlook.summary || '—' : 'Wants to test free agency' }),
            el('td', { class: 'st-col-text' }, [el('button', { class: 'hd-btn is-primary fa-negotiate', type: 'button', 'data-fa-extend': p.id, text: 'Negotiate' })])
          ]);
        }))
      ]);
      tableHost.appendChild(el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': 'Expiring contracts table (scrolls)' }, [table]));
    }

    // Players on waivers: other teams' releases can be claimed (worst record has priority);
    // the claim is decided when he clears. Your own releases are listed for reference.
    var CLAIM_WHY = { 'roster-full': 'Your roster is full', 'over-cap': 'Not enough cap space for {his} salary', 'hard-cap': '{His} salary would put you over the hard cap', 'own-player': 'You released {him}' };
    function drawWaivers() {
      var Y = save.calendar.seasonYear, K = window.HDContracts;
      var list = FA().waiverList(save).filter(function (p) {
        var t = teamOf(save, p.fa.fromTeamId);
        return matchesSearch(p, t ? t.city + ' ' + t.name + ' ' + t.abbreviation : '');
      });
      var order = FA().waiverOrder(save), mine = order.indexOf(user) + 1;
      tableHost.appendChild(el('p', { class: 'st-count', text: list.length + ' on waivers · Released players under contract can be claimed for ' + FA().CONFIG.waiverDays +
        ' days; the claiming team takes over the contract. Your waiver priority: ' + mine + ' of ' + order.length + ' (worst record first).' }));
      if (!list.length) { tableHost.appendChild(el('div', { class: 'st-empty' }, [el('p', { class: 'st-empty-title', text: 'Nobody is on waivers' }), el('p', { class: 'st-empty-text', text: 'Players released with time left on their contracts appear here before they become free agents.' })])); return; }
      var cols = [
        { id: 'name', label: 'Player', cls: 'st-col-id fa-col-name' }, { id: 'team', label: 'FROM', title: 'Released by', cls: 'st-col-text' },
        { id: 'pos', label: 'POS', title: 'Position', cls: 'st-col-text' }, { id: 'age', label: 'AGE', title: 'Age' },
        { id: 'ovr', label: 'OVR', title: 'Overall' }, { id: 'pot', label: 'POT', title: 'Potential' },
        { id: 'salary', label: 'SALARY', title: 'Salary this season (the claiming team pays it)' }, { id: 'thru', label: 'THROUGH', title: 'Last season of the contract', cls: 'st-col-text' },
        { id: 'clears', label: 'CLEARS', title: 'Date the player clears waivers', cls: 'st-col-text' }, { id: 'act', label: '', cls: 'st-col-text' }
      ];
      var table = el('table', { class: 'st-table fa-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Players on waivers' }),
        el('thead', null, [el('tr', null, cols.map(function (c) { return el('th', { scope: 'col', class: c.cls || null, title: c.title || null, text: c.label }); }))]),
        el('tbody', null, list.map(function (p, i) {
          var chk = FA().claimCheck(save, user, p), k = save.contracts.contracts[p.fa.waivers.contractId], y = k && K.yearFor(k, Y);
          var claimed = p.fa.waivers.claims.indexOf(user) !== -1;
          var btn = chk.reason === 'own-player' ? el('span', { class: 'fa-sub', text: 'Your release' })
            : el('button', { class: 'hd-btn ' + (claimed ? 'is-quiet' : 'is-primary') + ' fa-claim', type: 'button', 'data-fa-claim': p.id, 'data-on': claimed ? '0' : '1',
              disabled: !claimed && !chk.ok, title: !claimed && !chk.ok ? reasonFor(CLAIM_WHY, chk.reason, p) || null : null, text: claimed ? 'Withdraw claim' : 'Claim' });
          return el('tr', { class: (i % 2 ? 'is-alt' : '') || null }, [
            playerCell(p),
            el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, p.fa.fromTeamId))]),
            el('td', { class: 'st-col-text', text: p.position }),
            el('td', { text: String(p.age) }),
            ratingCell(p.overall), ratingCell(p.potential),
            el('td', { text: y ? money(y.salary) : '—' }),
            el('td', { class: 'st-col-text', text: k ? seasonLabel(k.endSeason) : '—' }),
            el('td', { class: 'st-col-text', text: window.HDSeason.formatDate(p.fa.waivers.clears, 'medium') }),
            el('td', { class: 'st-col-text' }, [btn, !claimed && !chk.ok && chk.reason !== 'own-player' ? el('span', { class: 'fa-sub', text: reasonFor(CLAIM_WHY, chk.reason, p) || '' }) : null])
          ]);
        }))
      ]);
      tableHost.appendChild(el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': 'Waivers table (scrolls)' }, [table]));
    }
    function claim(pid, on) {
      var copy = window.HDDynasty.editableCopy(save);
      var r = FA().placeClaim(copy, user, pid, on);
      var p = (copy.freeAgents || []).filter(function (q) { return q.id === pid; })[0];
      if (!r.ok) { msgHost.textContent = reasonFor(CLAIM_WHY, r.reason, p) || 'The claim couldn’t be made.'; return; }
      window.HDSaves.update(copy).then(function () {
        save = copy; rowsCache = null;
        if (ctx && ctx.replaceSave) ctx.replaceSave(copy);
        draw();
        msgHost.textContent = on ? 'Claim placed on ' + name(p) + '. It’s decided when ' + Pn().pronoun(p, 'subject') + ' clear' + Pn().verb(p, 's', '') + ' waivers on ' + window.HDSeason.formatDate(p.fa.waivers.clears, 'long') + '; teams with a worse record have priority.'
          : 'Claim on ' + name(p) + ' withdrawn.';
      }).catch(function () { msgHost.textContent = 'The claim couldn’t be saved.'; });
    }

    // Offer sheets you made (waiting on the other team) and offer sheets on your restricted
    // free agents (yours to match: matching keeps him on the sheet's terms; otherwise he joins
    // the team that made it, also when the window passes without a decision)
    function drawSheets() {
      var ov = FA().overview(save, user);
      var list = FA().sheets(save, user).filter(function (r) { return matchesSearch(r.player, ''); });
      tableHost.appendChild(el('p', { class: 'st-count', text: list.length + ' pending · Another team’s restricted free agent signs an offer sheet; their team has ' + FA().CONFIG.sheetDays +
        ' days to match it. If you don’t match an offer sheet on your player by the deadline, the player joins the team that made it.' }));
      if (!list.length) { tableHost.appendChild(el('div', { class: 'st-empty' }, [el('p', { class: 'st-empty-title', text: 'No offer sheets' }), el('p', { class: 'st-empty-text', text: 'Offer sheets you make to other teams’ restricted free agents, and ones other teams make to yours, appear here.' })])); return; }
      var cols = [['Player', 'st-col-id fa-col-name'], ['POS', 'st-col-text', 'Position'], ['AGE', null, 'Age'], ['OVR', null, 'Overall'], ['POT', null, 'Potential'],
        ['OFFER FROM', 'st-col-text', 'Team that made the offer sheet'], ['RIGHTS', 'st-col-text', 'Team that can match'], ['SALARY', null, 'First-season salary'], ['TERMS', 'st-col-text', 'Contract length and total'],
        ['DECIDE BY', 'st-col-text', 'Last day to match'], ['', 'st-col-text']];
      var table = el('table', { class: 'st-table fa-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Offer sheets' }),
        el('thead', null, [el('tr', null, cols.map(function (c) { return el('th', { scope: 'col', class: c[1] || null, title: c[2] || null, text: c[0] }); }))]),
        el('tbody', null, list.map(function (r, i) {
          var p = r.player, yours = r.rightsTeamId === user, other = teamOf(save, yours ? r.teamId : r.rightsTeamId);
          var act = yours ? [
            el('button', { class: 'hd-btn is-primary fa-claim', type: 'button', 'data-fa-sheet': p.id, 'data-match': '1', disabled: ov.spots <= 0,
              title: ov.spots <= 0 ? 'Your roster is full. Release a player to make room.' : Pn().fill('Keep {him} on these terms (Bird rights)', p), text: 'Match' }),
            el('button', { class: 'hd-btn is-quiet fa-claim', type: 'button', 'data-fa-sheet': p.id, 'data-match': '0', text: 'Let ' + Pn().pronoun(p, 'object') + ' go' }),
            ov.spots <= 0 ? el('span', { class: 'fa-sub', text: 'Roster full: release a player to match' }) : null
          ] : [el('span', { class: 'fa-sub', text: 'Waiting on the ' + (other ? other.name : 'other team') })];
          return el('tr', { class: (i % 2 ? 'is-alt' : '') || null }, [
            playerCell(p),
            el('td', { class: 'st-col-text', text: p.position }),
            el('td', { text: String(p.age) }),
            ratingCell(p.overall), ratingCell(p.potential),
            el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, r.teamId))]),
            el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, r.rightsTeamId))]),
            el('td', { text: money(r.sheet.salary) }),
            el('td', { class: 'st-col-text', text: r.years.structure + ', ' + money(r.years.total) }),
            el('td', { class: 'st-col-text', text: window.HDSeason.formatDate(r.sheet.decides, 'medium') }),
            el('td', { class: 'st-col-text' }, act)
          ]);
        }))
      ]);
      tableHost.appendChild(el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': 'Offer sheets table (scrolls)' }, [table]));
    }
    function respond(pid, match) {
      var r = FA().sheets(save, user).filter(function (x) { return x.player.id === pid; })[0];
      if (!r) return;
      var p = r.player, from = teamOf(save, r.teamId), fromName = from ? from.city + ' ' + from.name : 'the other team';
      var capNote = window.HDFinancialRules && window.HDFinancialRules.read(save.league.rules).capType === 'soft' && window.HDFinancialRules.read(save.league.rules).birdRights === 'on' ? ' Bird rights: the cap doesn’t apply.' : '';
      var ask = match ? confirmBox('Match the offer sheet?', 'You keep ' + name(p) + ' on the sheet’s terms: ' + money(r.sheet.salary) + ', ' + r.years.structure + ' (' + money(r.years.total) + ' total).' + capNote, 'Match', null, 'is-primary')
        : confirmBox('Let ' + name(p) + ' go?', Pn().pronoun(p, 'subject', { cap: true }) + ' sign' + Pn().verb(p, 's', '') + ' with the ' + fromName + ' on the sheet’s terms, and you lose ' + Pn().pronoun(p, 'possessive') + ' rights.', 'Let ' + Pn().pronoun(p, 'object') + ' go');
      ask.then(function (yes) {
        if (!yes) return;
        var copy = window.HDDynasty.editableCopy(save);
        var res = FA().respondSheet(copy, pid, match);
        if (!res.ok) { msgHost.textContent = reasonFor(REASONS, capReason(save, res.reason), p) || 'That couldn’t be done.'; return; }
        window.HDSaves.update(copy).then(function () {
          save = copy; rowsCache = null;
          if (ctx && ctx.replaceSave) ctx.replaceSave(copy);
          draw();
          msgHost.textContent = res.result.matched ? 'You matched the offer sheet: ' + name(p) + ' stays.' : name(p) + ' signed with the ' + fromName + '.';
        }).catch(function () { msgHost.textContent = 'The decision couldn’t be saved.'; });
      });
    }

    function drawAvailable() {
      var all = rows(), list = filteredAvailable(), s = state.sort;
      list.sort(function (a, b) { return compare(availKey(a, s.key), availKey(b, s.key), s.dir) || b.player.overall - a.player.overall; });
      tableHost.appendChild(el('p', { class: 'st-count', text: list.length === all.length ? all.length + ' free agents' : list.length + ' of ' + all.length + ' free agents' }));
      if (!list.length) {
        tableHost.appendChild(el('div', { class: 'st-empty' }, all.length ? [
          el('p', { class: 'st-empty-title', text: 'Nothing matches these filters' }),
          el('button', { class: 'hd-btn', type: 'button', 'data-fa-reset': '', text: 'Reset filters' })
        ] : [el('p', { class: 'st-empty-title', text: 'No free agents right now' })]));
        return;
      }
      var pages = Math.ceil(list.length / PAGE);
      if (state.page >= pages) state.page = pages - 1;
      var shown = list.slice(state.page * PAGE, state.page * PAGE + PAGE);
      var cols = [
        { id: 'name', label: 'Player', cls: 'st-col-id fa-col-name' }, { id: 'pos', label: 'POS', title: 'Position', cls: 'st-col-text' },
        { id: 'age', label: 'AGE', title: 'Age' }, { id: 'ovr', label: 'OVR', title: 'Overall' }, { id: 'pot', label: 'POT', title: 'Potential' },
        { id: 'team', label: 'PREV', title: 'Previous team', cls: 'st-col-text' }, { id: 'type', label: 'TYPE', title: 'Unrestricted (UFA) or restricted (RFA) free agent', cls: 'st-col-text' },
        { id: 'season', label: 'SEASON', title: 'Season of the stats shown', cls: 'st-col-text', nosort: true },
        { id: 'mpg', label: 'MPG', title: 'Minutes per game' }, { id: 'ppg', label: 'PPG', title: 'Points per game' }, { id: 'rpg', label: 'RPG', title: 'Rebounds per game' },
        { id: 'apg', label: 'APG', title: 'Assists per game' }, { id: 'per', label: 'PER', title: 'Player Efficiency Rating' },
        { id: 'ask', label: 'ASKING', title: 'Asking salary per season' }, { id: 'yrs', label: 'YRS', title: 'Years asked for' },
        { id: 'role', label: 'ROLE', title: 'Desired role', cls: 'st-col-text' },
        { id: 'act', label: '', title: 'Negotiate', nosort: true }
      ];
      var Y = save.calendar.seasonYear;
      var table = el('table', { class: 'st-table fa-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Available free agents, ' + seasonLabel(Y) }),
        el('thead', null, [sortHead(cols, s, 'data-fa-sort')]),
        el('tbody', null, shown.map(function (r, i) {
          var p = r.player, l = r.line, rfaOther = r.status.type === 'RFA' && r.status.rightsTeamId !== user;
          var rights = r.status.type === 'RFA' ? teamOf(save, r.status.rightsTeamId) : null;
          var sorted = function (k) { return s.key === k ? 'is-sorted' : null; };
          return el('tr', { class: i % 2 ? 'is-alt' : null }, [
            playerCell(p),
            el('td', { class: 'st-col-text', text: p.position }),
            el('td', { class: sorted('age'), text: String(p.age) }),
            ratingCell(p.overall), ratingCell(p.potential),
            el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, r.fromTeamId), r.fromTeamId ? null : r.fromTeamName)]),
            el('td', { class: 'st-col-text' }, [el('span', { class: 'fa-type fa-type-' + r.status.type.toLowerCase(), title: rights ? 'Restricted: ' + rights.city + ' ' + rights.name + ' hold ' + Pn().pronoun(p, 'possessive') + ' rights' : 'Unrestricted', text: r.status.type }),
              r.tenDays ? el('abbr', { class: 'fin-tag is-10d fa-10d', title: r.tenDays + ' of ' + window.HDContractRules.tenDayTerms(save.league.rules).maxPerTeam + ' 10-day contracts with your team this season', text: '10D ×' + r.tenDays }) : null]),
            el('td', { class: 'st-col-text' + (l && !l.current ? ' fa-past' : ''), text: !l ? '—' : l.current ? 'This season' : l.label || seasonLabel(l.seasonYear) }),
            el('td', { class: sorted('mpg'), text: l ? d1(l.mpg) : '—' }),
            el('td', { class: sorted('ppg'), text: l ? d1(l.ppg) : '—' }),
            el('td', { class: sorted('rpg'), text: l ? d1(l.rpg) : '—' }),
            el('td', { class: sorted('apg'), text: l ? d1(l.apg) : '—' }),
            el('td', { class: sorted('per'), text: l ? d1(l.per) : '—' }),
            el('td', { class: sorted('ask'), text: money(r.demand.salary) }),
            el('td', { class: sorted('yrs'), text: String(r.demand.years) }),
            el('td', { class: 'st-col-text', text: FA().roleLabel(r.role) }),
            el('td', { class: 'fa-col-act' }, [el('button', { class: 'hd-btn is-primary fa-negotiate', type: 'button', 'data-fa-negotiate': p.id,
              disabled: r.check.reason === 'sheet-pending', title: r.check.reason === 'sheet-pending' || r.check.reason === 'agent-refuses' ? reasonFor(REASONS, r.check.reason, p) : rfaOther ? 'Offer sheet: ' + (rights ? rights.city + ' ' + rights.name : Pn().pronoun(p, 'possessive') + ' team') + ' can match' : 'Negotiate with ' + name(p),
              'aria-label': (rfaOther ? 'Offer sheet to ' : 'Negotiate with ') + name(p), text: r.check.reason === 'sheet-pending' ? 'Sheet pending' : r.check.reason === 'agent-refuses' ? 'Won’t talk' : rfaOther ? 'Offer Sheet' : 'Negotiate' }),
              cmSign(p)])
          ]);
        }))
      ]);
      tableHost.appendChild(el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': 'Free agents table (scrolls)' }, [table]));
      var pg = pager(list.length, state.page, 'data-fa-page');
      if (pg) tableHost.appendChild(pg);
      tableHost.appendChild(el('p', { class: 'st-note', text: 'Stats are from this regular season, or the player’s most recent one (see Season). Asking prices drop as the season goes on. RFA: their former team holds matching rights; another team’s offer is an offer sheet they have ' + FA().CONFIG.sheetDays + ' days to match.' }));
    }

    function drawUpcoming() {
      var all = FA().upcoming(save), s = state.upSort, Y = save.calendar.seasonYear;
      var list = all.filter(function (u) {
        var t = teamOf(save, u.player.teamId);
        if (!matchesSearch(u.player, t ? t.city + ' ' + t.name + ' ' + t.abbreviation : '')) return false;
        if (state.up === 'UFA' || state.up === 'RFA') return u.type === state.up;
        if (state.up === 'player-option' || state.up === 'team-option') return u.kind === state.up;
        return true;
      });
      function key(u, k) {
        var p = u.player, l = u.line, t = teamOf(save, p.teamId);
        switch (k) {
          case 'name': return p.lastName + ' ' + p.firstName;
          case 'team': return t ? t.abbreviation : null;
          case 'pos': return POSITIONS.indexOf(p.position);
          case 'age': return p.age;
          case 'ovr': return p.overall;
          case 'pot': return p.potential;
          case 'salary': return u.salary;
          case 'exp': return u.endSeason;
          case 'type': return u.type;
          case 'opt': return u.kind;
          case 'ppg': return l ? l.ppg : null;
          case 'per': return l ? l.per : null;
        }
        return null;
      }
      list.sort(function (a, b) { return compare(key(a, s.key), key(b, s.key), s.dir) || b.player.overall - a.player.overall; });
      tableHost.appendChild(el('p', { class: 'st-count', text: list.length + ' players with contracts that can end after ' + seasonLabel(Y) }));
      if (!list.length) { tableHost.appendChild(el('div', { class: 'st-empty' }, [el('p', { class: 'st-empty-title', text: 'No players match' })])); return; }
      var pages = Math.ceil(list.length / PAGE);
      if (state.upPage >= pages) state.upPage = pages - 1;
      var shown = list.slice(state.upPage * PAGE, state.upPage * PAGE + PAGE);
      var cols = [
        { id: 'name', label: 'Player', cls: 'st-col-id fa-col-name' }, { id: 'team', label: 'TEAM', title: 'Current team', cls: 'st-col-text' },
        { id: 'pos', label: 'POS', title: 'Position', cls: 'st-col-text' }, { id: 'age', label: 'AGE', title: 'Age' },
        { id: 'ovr', label: 'OVR', title: 'Overall' }, { id: 'pot', label: 'POT', title: 'Potential' },
        { id: 'salary', label: 'SALARY', title: 'Salary this season' }, { id: 'exp', label: 'EXPIRES', title: 'Last season under contract', cls: 'st-col-text' },
        { id: 'type', label: 'PROJ.', title: 'Projected free-agent type', cls: 'st-col-text' }, { id: 'opt', label: 'STATUS', title: 'Expiring contract or option', cls: 'st-col-text' },
        { id: 'ppg', label: 'PPG', title: 'Points per game (this season)' }, { id: 'per', label: 'PER', title: 'Player Efficiency Rating (this season)' }
      ];
      var KIND = { expiring: 'Expiring', 'player-option': 'Player option', 'team-option': 'Team option' };
      var table = el('table', { class: 'st-table fa-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Upcoming free agents after ' + seasonLabel(Y) }),
        el('thead', null, [sortHead(cols, s, 'data-fa-upsort')]),
        el('tbody', null, shown.map(function (u, i) {
          var p = u.player, l = u.line && u.line.current ? u.line : null;
          var note = u.kind === 'expiring' ? (u.type === 'RFA' ? Pn().fill('Restricted: {his} team can keep {him}', p) : null)
            : (u.kind === 'player-option' ? Pn().fill('Free agent only if {he} decline{s} ', p) : 'Free agent only if the team declines ') + money(u.optionSalary) + ' for ' + seasonLabel(Y + 1);
          return el('tr', { class: (i % 2 ? 'is-alt' : '') + (p.teamId === user ? ' is-user' : '') || null }, [
            playerCell(p),
            el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, p.teamId))]),
            el('td', { class: 'st-col-text', text: p.position }),
            el('td', { text: String(p.age) }),
            ratingCell(p.overall), ratingCell(p.potential),
            el('td', { text: money(u.salary) }),
            el('td', { class: 'st-col-text', text: seasonLabel(u.endSeason) }),
            el('td', { class: 'st-col-text' }, [el('span', { class: 'fa-type fa-type-' + u.type.toLowerCase(), text: u.type + (u.conditional ? '*' : '') })]),
            el('td', { class: 'st-col-text', title: note || null }, [el('span', { text: KIND[u.kind] }), note ? el('span', { class: 'fa-sub', text: note }) : null]),
            el('td', { text: l ? d1(l.ppg) : '—' }),
            el('td', { text: l ? d1(l.per) : '—' })
          ]);
        }))
      ]);
      tableHost.appendChild(el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': 'Upcoming free agents table (scrolls)' }, [table]));
      var pg = pager(list.length, state.upPage, 'data-fa-uppage');
      if (pg) tableHost.appendChild(pg);
      tableHost.appendChild(el('p', { class: 'st-note', text: '* Conditional: an option has to be declined, or the player is a restricted free agent their team can keep. Upcoming free agents can’t be negotiated with until their contracts end.' }));
    }

    /* --- negotiation ---------------------------------------------------------- */

    // mode 'extend': one of your own players whose contract ends this season (the deal
    // starts next season; Bird rights, so no cap or roster check and no release)
    // mode 'convert': one of your players on a 10-day deal: a standard contract from now
    // (the 10-day deal ends, counting what he earned; cap room or the minimum)
    function negotiate(playerId, mode) {
      var ext = mode === 'extend', conv = mode === 'convert';
      var row = (ext ? FA().expiring(save, user) : conv ? FA().shortTerm(save, user) : rows()).filter(function (r) { return r.player.id === playerId; })[0];
      if (!row) return;
      // another team's restricted free agent: the deal is an offer sheet they can match (no options)
      var sheet = !ext && !conv && row.status.type === 'RFA' && row.status.rightsTeamId !== user;
      var p = row.player, dm = row.demand, Y = save.calendar.seasonYear, Y0 = ext ? Y + 1 : Y;
      var mine = (save.players || []).filter(function (q) { return q.teamId === user; }).sort(function (a, b) { return a.overall - b.overall; });
      var ov = FA().overview(save, user);
      var full = !ext && !conv && ov.spots <= 0;
      var fmtDate = function (iso) { return iso ? window.HDSeason.formatDate(iso, 'medium') : '—'; };
      // contract type (free agents only, not offer sheets): standard, 10-day, hardship 10-day
      var canType = !ext && !conv && !sheet;
      var anyRelease = mine.length ? mine[0].id : null;
      var typeChecks = canType ? { '10-day': FA().shortCheck(save, user, p.id, '10-day', { releaseId: anyRelease }), hardship: FA().shortCheck(save, user, p.id, 'hardship') } : {};
      var typeIn = el('select', { class: 'hd-select', id: 'fa-offer-type', 'aria-describedby': 'fa-type-note' }, CONTRACT_TYPES.map(function (o) {
        return el('option', { value: o[0], text: o[1], disabled: o[0] !== 'standard' && !(typeChecks[o[0]] && typeChecks[o[0]].ok) });
      }));
      var typeNote = el('p', { class: 'fa-opt-note', id: 'fa-type-note' });
      // hardship: the qualifying count, and a request when the team qualifies without an approval
      var hsNow = canType ? FA().hardshipStatus(save, user) : null, hsR = canType ? FA().hardshipRules(save) : null;
      var hsBtn = hsNow && hsNow.available && hsNow.qualifies && !hsNow.approval ? el('button', { class: 'hd-btn fa-hardship-req', type: 'button', text: 'Request hardship exception' }) : null;
      var hsNote = hsNow && hsNow.available && !hsNow.approval ? el('p', { class: 'fa-opt-note', text: 'Hardship: ' + hsNow.out.length + ' of ' + hsR.players + ' players needed are out with injuries or illness (each ' + hsR.games + '+ games missed, ' + hsR.days + '+ more days out).' }) : null;
      var FinR = window.HDFinancialRules, LR = save.league.rules;
      var gtdIn = el('select', { class: 'hd-select', id: 'fa-offer-guarantee' }, GUARANTEES.filter(function (o) { return FinR.guaranteeAllowed(LR, o[0]); }).map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
      var PR = window.HDContractRules.PARTIAL_RANGE;
      var pctIn = el('input', { class: 'fa-slider', id: 'fa-offer-gpct', type: 'range', min: String(PR.min * 100), max: String(PR.max * 100), step: String(PR.step * 100), value: '50', 'aria-describedby': 'fa-offer-gpct-out' });
      var pctOut = el('output', { class: 'fa-salary', id: 'fa-offer-gpct-out', for: 'fa-offer-gpct' });
      var pctField = el('div', { class: 'fa-salary-field fa-gpct' }, [el('label', { class: 'hd-label', for: 'fa-offer-gpct', text: 'Guaranteed portion' }), pctOut, pctIn]);
      var gtdLabel = el('dd', { class: 'fa-sat-label' }), gtdText = el('p', { class: 'fa-sat-text' }), gtdRow = el('div', null, [el('dt', { text: 'Guarantee' }), gtdLabel]);
      // 10-day panel
      var tdWill = el('dd', { class: 'fa-sat-label' }), tdStart = el('dd'), tdEnd = el('dd'), tdGames = el('dd'), tdTotal = el('dd', { class: 'fa-total' }), tdCap = el('dd'), tdPrior = el('dd'), tdText = el('p', { class: 'fa-sat-text' });
      var tdPanel = el('div', { class: 'fa-tenday', hidden: true }, [el('dl', { class: 'fa-terms' }, [
        el('div', null, [el('dt', { text: 'Signing date' }), tdStart]),
        el('div', null, [el('dt', { text: 'Earliest expiration' }), tdEnd]),
        el('div', null, [el('dt', { text: 'Team games in the term' }), tdGames]),
        el('div', null, [el('dt', { text: 'Estimated total pay' }), tdTotal]),
        el('div', null, [el('dt', { text: 'Cap charge' }), tdCap]),
        el('div', null, [el('dt', { text: '10-day contracts with you' }), tdPrior]),
        el('div', null, [el('dt', { text: 'Agent’s response' }), tdWill])
      ]), tdText]);
      var K = window.HDContracts;
      var want = FA().desiredRole(save, p);
      var yrs = function (n) { return n + (n === 1 ? ' year' : ' years'); };

      // salary stops: the exact legal limits, his exact ask, and every $100K in between
      var stops = [dm.minimum, dm.maximum, dm.salary];
      for (var v = Math.ceil(dm.minimum / 1e5) * 1e5; v < dm.maximum; v += 1e5) stops.push(v);
      stops = stops.filter(function (x, i, a) { return x >= dm.minimum && x <= dm.maximum && a.indexOf(x) === i; }).sort(function (a, b) { return a - b; });
      var askAt = stops.indexOf(dm.salary);
      var slider = el('input', { class: 'fa-slider', id: 'fa-offer-salary', type: 'range', min: '0', max: String(stops.length - 1), step: '1', value: String(askAt),
        'aria-describedby': 'fa-offer-salary-out' });
      var salaryOut = el('output', { class: 'fa-salary', id: 'fa-offer-salary-out', for: 'fa-offer-salary' });
      var matchBtn = el('button', { class: 'hd-btn is-quiet fa-match', type: 'button', text: 'Match asking salary' });
      var maxYrs = FA().contractYearLimit(save, user, p.id, ext ? 'extend' : conv ? 'convert' : null), yearList = [];
      for (var yy = 1; yy <= maxYrs; yy++) yearList.push(yy);
      var yearsIn = el('select', { class: 'hd-select', id: 'fa-offer-years' }, yearList.map(function (y) {
        return el('option', { value: String(y), text: yrs(y), selected: y === Math.min(dm.years, maxYrs) });
      }));
      var roleIn = el('select', { class: 'hd-select', id: 'fa-offer-role' }, FA().ROLE_LADDER.slice().reverse().map(function (id) {
        return el('option', { value: id, text: FA().roleLabel(id), selected: id === want });
      }));
      var releaseIn = full ? el('select', { class: 'hd-select', id: 'fa-offer-release' }, [el('option', { value: '', text: 'Choose a player…' })].concat(mine.map(function (q) {
        var c = K.activeContract(save, q.id), y = c && K.yearFor(c, Y);
        return el('option', { value: q.id, text: name(q) + ' · ' + q.position + ' · ' + q.overall + ' OVR' + (y ? ' · ' + money(y.salary) : '') });
      }))) : null;
      var optIn = el('select', { class: 'hd-select', id: 'fa-offer-option', 'aria-describedby': 'fa-opt-note' }, [['', 'No option'], ['player', 'Player option (PO)'], ['team', 'Team option (TO)']].filter(function (o) { return !o[0] || FinR.optionAllowed(LR, o[0]); }).map(function (o) {
        return el('option', { value: o[0], text: o[1] });
      }));
      var optNote = el('p', { class: 'fa-opt-note', id: 'fa-opt-note' });
      var agent = FA().agentFor(save, p);
      var satLabel = el('dd', { class: 'fa-sat-label' }), satText = el('p', { class: 'fa-sat-text' }), fitList = el('ul', { class: 'fa-warnings' });
      var optLabel = el('dd', { class: 'fa-sat-label' }), optText = el('p', { class: 'fa-sat-text' }), optRow = el('div', null, [el('dt', { text: 'Option' }), optLabel]);
      var structure = el('dd'), guaranteed = el('dd'), optional = el('dd'), faWhen = el('dd'), optionalRow = el('div', null, [el('dt', { text: 'Conditional (option season)' }), optional]);
      var unsecured = el('dd'), capHitNow = el('dd'), expires = el('dd'), deadline = el('dd'), deadlineRow = el('div', null, [el('dt', { text: 'Guarantee deadline' }), deadline]);
      var breakdown = el('ol', { class: 'fa-years' }), total = el('dd', { class: 'fa-total' }), after = el('dd'), via = el('p', { class: 'fa-via' }), warnList = el('ul', { class: 'fa-warnings' });
      var reply = el('p', { class: 'fa-reply', role: 'status', 'aria-live': 'polite' });
      var submit = el('button', { class: 'hd-btn is-primary', type: 'submit', value: 'offer', text: sheet ? 'Make offer sheet' : 'Make offer' });
      var st = ext ? { type: 'Contract ends after ' + seasonLabel(Y) + (row.type === 'RFA' ? ' (then restricted)' : ''), rightsTeamId: null }
        : conv ? { type: (row.kind === 'hardship' ? 'Hardship 10-day' : '10-day') + ' contract, ends ' + fmtDate(row.end), rightsTeamId: null } : row.status;
      var rights = st.type === 'RFA' ? teamOf(save, st.rightsTeamId) : null;
      var selfId = ext || conv ? p.id : null;                // he doesn't compete with himself for a role
      var standardOnly = [];                                 // fields hidden for a 10-day contract
      var armed = false;                                     // a release needs a second, confirming click

      function kind() { return canType ? typeIn.value : 'standard'; }
      function guarantee() { return sheet ? { kind: 'full' } : { kind: gtdIn.value, pct: +pctIn.value / 100 }; }
      function terms() {
        return { salary: stops[+slider.value], years: +yearsIn.value, role: roleIn.value, option: optIn.value || null, releaseId: releaseIn ? releaseIn.value || null : null,
          guarantee: guarantee(), kind: kind() };
      }
      function updateTenDay(t) {
        var chk = FA().shortCheck(save, user, p.id, t.kind, { releaseId: t.releaseId });
        var base = chk.ok ? chk : FA().shortCheck(save, user, p.id, t.kind, { releaseId: anyRelease });
        var tm = base.term;
        tdStart.textContent = fmtDate(save.calendar.currentDate);
        tdEnd.textContent = tm ? fmtDate(tm.end) + (tm.shortened ? ' (cut short: the regular season ends)' : '') : '—';
        tdGames.textContent = tm ? tm.gamesIn + ' scheduled (needs ' + tm.games + ')' : '—';
        tdTotal.textContent = base.total != null ? money(base.total) + (tm ? ' (' + tm.days + ' of ' + tm.seasonDays + ' days of the minimum)' : '') : '—';
        tdCap.textContent = base.capHit != null ? money(base.capHit) : '—';
        tdPrior.textContent = t.kind === 'hardship' ? 'Hardship deals don’t count toward the limit' : (base.prior != null ? base.prior + ' of ' + window.HDContractRules.tenDayTerms(LR).maxPerTeam : '—');
        var rx = FA().shortReaction(save, user, p, t.kind);
        tdText.textContent = '“' + rx.line + '”';
        tdWill.textContent = rx.willing ? 'Open to it' : 'Not interested';
        tdWill.className = 'fa-sat-label is-' + (rx.willing ? 'open' : 'no');
        var left = ov.capSpace - (base.capHit || 0);
        after.textContent = money(left); after.className = left >= 0 ? 'is-good' : 'is-bad';
        via.textContent = chk.ok ? (chk.exception === 'minimum' ? 'Minimum exception: a 10-day contract doesn’t need cap room.' : EXCEPTIONS[chk.exception] || '') + (t.kind === 'hardship' ? ' Uses a temporary hardship roster spot; the cap and tax still count it.' : '') : reasonFor(REASONS, capReason(save, chk.reason), p) || '';
        via.className = 'fa-via ' + (chk.ok ? 'is-good' : 'is-bad');
        warnList.textContent = '';
        if (t.releaseId && t.kind === '10-day') {
          var rq = mine.filter(function (q) { return q.id === t.releaseId; })[0];
          warnList.appendChild(li(name(rq) + ' is released only if ' + Pn().pronoun(p, 'subject') + ' accept' + Pn().verb(p, 's', '') + '; ' + money(K.releaseCost(save, K.activeContract(save, t.releaseId), save.calendar.currentDate).owed) + ' stays owed.', 'is-note'));
        }
        submit.disabled = !chk.ok;
      }
      function li(text, cls) { return el('li', { class: cls || null, text: text }); }
      var OPT_WHY = { 'option-length': 'Options need a contract of at least 2 years.', 'option-minimum': 'Options aren’t available on minimum contracts.' };
      var OPT_SAYS = { likes: ['Appealing', 'meets'], tolerates: ['Acceptable', 'open'], hesitant: ['Hesitant', 'reluctant'], opposed: ['Opposed', 'reluctant'], refuses: ['Won’t accept', 'no'] };
      function update() {
        var tk = kind(), short = tk !== 'standard';
        standardOnly.forEach(function (n) { n.hidden = short; });
        tdPanel.hidden = !short;
        if (releaseField) releaseField.hidden = tk === 'hardship';
        var tc = typeChecks[tk === 'standard' ? '10-day' : tk];
        typeNote.textContent = !canType ? '' : tk !== 'standard' ? '' : ['10-day', 'hardship'].map(function (k) {
          var c = typeChecks[k]; return c && !c.ok && c.reason !== 'agent-refuses' ? (k === 'hardship' ? 'Hardship 10-day: ' : '10-day: ') + (reasonFor(REASONS, capReason(save, c.reason), p) || c.reason) : null;
        }).filter(Boolean).join(' ');
        void tc;
        armed = false; submit.textContent = sheet ? 'Make offer sheet' : 'Make offer';
        if (short) { updateTenDay(terms()); return; }
        // guarantee: the partial slider only for a partial guarantee; the agent's view
        pctField.hidden = gtdIn.value !== 'partial';
        pctOut.textContent = pctIn.value + '% of the salary guaranteed';
        pctIn.style.setProperty('--fill', (100 * (+pctIn.value - PR.min * 100) / ((PR.max - PR.min) * 100)) + '%');
        // an option must fit the length and salary: invalid choices are disabled, with the reason
        var why = null;
        Array.prototype.forEach.call(optIn.options, function (o) {
          if (!o.value) return;
          var w = sheet ? 'sheet-option' : FA().optionProblem(save, p, stops[+slider.value], +yearsIn.value, o.value);
          o.disabled = !!w; if (w) why = why || w;
          if (w && optIn.value === o.value) optIn.value = '';
        });
        optNote.textContent = why ? OPT_WHY[why] || reasonFor(REASONS, why, p) || '' : '';
        var t = terms();
        salaryOut.textContent = '$' + (t.salary / 1e6).toFixed(2) + 'M per season' + (t.salary === dm.salary ? ' · asking' : t.salary === dm.minimum ? ' · minimum' : t.salary === dm.maximum ? ' · maximum' : '');
        slider.setAttribute('aria-valuetext', '$' + (t.salary / 1e6).toFixed(2) + ' million per season');
        slider.style.setProperty('--fill', (stops.length > 1 ? 100 * +slider.value / (stops.length - 1) : 0) + '%');
        // role
        var rr = FA().roleReaction(save, p, t.role);
        satLabel.textContent = rr.label;
        satLabel.className = 'fa-sat-label is-' + rr.level;
        satText.textContent = '“' + FA().agentRoleLine(save, p, rr) + '”';
        // option: the agent's view of it
        var orx = FA().optionReaction(save, p, t.option, dm), says = OPT_SAYS[orx.level];
        optRow.hidden = !t.option; optText.hidden = !t.option;
        optLabel.textContent = says ? says[0] : '';
        optLabel.className = 'fa-sat-label is-' + (says ? says[1] : 'open');
        optText.textContent = t.option ? '“' + FA().agentOptionLine(save, p, orx) + '”' : '';
        var grx = FA().guaranteeReaction(save, p, ext ? Object.assign({ startSeason: Y + 1 }, t.guarantee) : t.guarantee, dm, t.years), gs = GTD_SAYS[grx.level];
        gtdRow.hidden = sheet; gtdText.hidden = sheet;
        gtdLabel.textContent = gs ? gs[0] : ''; gtdLabel.className = 'fa-sat-label is-' + (gs ? gs[1] : 'open');
        gtdText.textContent = '“' + FA().agentGuaranteeLine(save, p, grx) + '”';
        var fit = FA().roleFit(save, user, p, t.role, t.releaseId || selfId);
        fitList.textContent = '';
        fit.warnings.forEach(function (w) { fitList.appendChild(li(w, 'is-warn')); });
        // money (the contract module's own schedule and the cap check)
        var sch = ext ? FA().extensionSalaries(save, p, t.salary, t.years, t.option, t.guarantee) : FA().salaries(save, p, t.salary, t.years, t.option, sheet ? null : t.guarantee);
        breakdown.textContent = '';
        sch.salaries.forEach(function (x, i) {
          var opt = sch.option && i === sch.salaries.length - 1 ? (sch.option === 'player' ? 'PO' : 'TO') : null;
          var yr = sch.years[i], gc = K.guaranteeCode(yr);
          breakdown.appendChild(el('li', { class: opt ? 'is-' + opt.toLowerCase() : null }, [
            el('span', null, [document.createTextNode(seasonLabel(Y0 + i)), opt ? el('span', { class: 'fa-opt-tag is-' + opt.toLowerCase(), text: opt, title: opt === 'PO' ? 'Player option' : 'Team option' }) : null,
              gc !== 'G' ? el('span', { class: 'fa-opt-tag is-' + gc.toLowerCase(), text: gc, title: (gc === 'PG' ? money(yr.guaranteedAmount) + ' guaranteed' : 'Non-guaranteed') + ' until ' + fmtDate(yr.guaranteeDate) }) : null]),
            el('span', { text: money(x) })
          ]));
        });
        structure.textContent = sch.structure + (sch.option === 'player' ? ' (player option)' : sch.option === 'team' ? ' (team option)' : '');
        total.textContent = money(sch.total) + (sch.type === 'minimum' ? ' (minimum scale)' : t.years > 1 ? (window.HDContractRules.raiseOf(LR) ? ' (' + Math.round(window.HDContractRules.raiseOf(LR) * 100) + '% annual raises)' : ' (flat salary)') : '');
        guaranteed.textContent = money(sch.secured);
        unsecured.textContent = money(sch.unsecured) + (sch.unsecured ? ' (vests on each season’s guarantee date)' : '');
        optionalRow.hidden = !sch.option;
        optional.textContent = sch.option ? money(sch.conditional) + (sch.option === 'player' ? ' · ' + Pn().pronoun(p, 'possessive') + ' call' : ' · your call') : '';
        capHitNow.textContent = ext ? money(row.salary) + ' (current deal; the extension starts ' + seasonLabel(Y0) + ')' : money(sch.capHit);
        expires.textContent = fmtDate(sch.expires) + (sch.option ? ' (' + fmtDate(sch.expiresIfDeclined) + ' if the option is declined)' : '');
        deadlineRow.hidden = !sch.guaranteeDeadline;
        deadline.textContent = sch.guaranteeDeadline ? fmtDate(sch.guaranteeDeadline) : '';
        faWhen.textContent = sch.option ? 'Summer ' + sch.faYearIfDeclined + ' if declined, else ' + sch.faYear : 'Summer ' + sch.faYear;
        var chk = ext ? FA().extensionCheck(save, user, p.id, t.salary, t.years, { line: row.line, option: t.option })
          : conv ? FA().convertCheck(save, user, p.id, t.salary, t.years, { line: row.line, option: t.option })
          : FA().canSign(save, user, p.id, t.salary, t.years, { releaseId: t.releaseId, line: row.line, option: t.option });
        var room = ext ? null : chk.room != null ? chk.room : conv ? null : FA().canSign(save, user, p.id, t.salary, t.years, { releaseId: t.releaseId, line: row.line, ignoreRoster: true, option: t.option }).room;
        after.textContent = room != null ? money(room - t.salary) : '—';
        after.className = room != null && room - t.salary < 0 ? 'is-bad' : 'is-good';
        warnList.textContent = '';
        if (room != null && ov.cap - (room - t.salary) > ov.tax) warnList.appendChild(li('This signing puts your payroll over the luxury tax (' + money(ov.tax) + ').', 'is-warn'));
        if (t.releaseId) {
          var rc = K.activeContract(save, t.releaseId), dead = rc ? K.releaseCost(save, rc, save.calendar.currentDate).owed : null;
          var rq = mine.filter(function (q) { return q.id === t.releaseId; })[0];
          warnList.appendChild(li(name(rq) + ' is released only if ' + Pn().pronoun(p, 'subject') + ' accept' + Pn().verb(p, 's', '') + '' + (dead ? '; ' + money(dead) + ' (guaranteed or already earned) stays owed.' : '.'), 'is-note'));
        }
        if (conv && chk.ok) warnList.appendChild(li(Pn().fill('{His} 10-day contract ends when {he} sign{s}; it counts only what {he} {has} earned so far.', p), 'is-note'));
        via.textContent = chk.ok ? (ext ? (chk.exception === 'bird-rights' ? 'Bird rights: re-signing your own player isn’t limited by the cap.' : EXCEPTIONS[chk.exception] || '') : EXCEPTIONS[chk.exception] +
          (sheet ? '. Offer sheet: the ' + (rights ? rights.city + ' ' + rights.name : 'team with ' + Pn().pronoun(p, 'possessive') + ' rights') + ' get ' + FA().CONFIG.sheetDays + ' days to match; your roster spot and cap room are held until then.' : '')) : reasonFor(REASONS, capReason(save, chk.reason), p) || '';
        via.className = 'fa-via ' + (chk.ok ? 'is-good' : 'is-bad');
        submit.disabled = !chk.ok;
      }

      function section(title, children) {
        return el('section', { class: 'fa-sec' }, [el('h3', { class: 'fa-sec-title', text: title })].concat(children));
      }
      var releaseField = releaseIn ? el('div', { class: 'hd-field fa-release' }, [el('label', { class: 'hd-label', for: 'fa-offer-release', text: 'Release to make room' }), el('div', { class: 'hd-select-wrap' }, [releaseIn])]) : null;
      var salaryField = el('div', { class: 'fa-salary-field' }, [
        el('div', { class: 'fa-salary-head' }, [el('label', { class: 'hd-label', for: 'fa-offer-salary', text: 'Annual salary' }), matchBtn]),
        salaryOut, slider,
        el('div', { class: 'fa-range-ends' }, [el('span', { text: '$' + (dm.minimum / 1e6).toFixed(2) + 'M min' }), el('span', { text: '$' + (dm.maximum / 1e6).toFixed(2) + 'M max' })])
      ]);
      var stdFields = [
        el('div', { class: 'hd-field' }, [el('label', { class: 'hd-label', for: 'fa-offer-years', text: 'Contract length' }), el('div', { class: 'hd-select-wrap' }, [yearsIn])]),
        el('div', { class: 'hd-field' }, [el('label', { class: 'hd-label', for: 'fa-offer-option', text: 'Final-season option' }), el('div', { class: 'hd-select-wrap' }, [optIn]), optNote]),
        el('div', { class: 'hd-field' }, [el('label', { class: 'hd-label', for: 'fa-offer-role', text: 'Offered role' }), el('div', { class: 'hd-select-wrap' }, [roleIn])]),
        sheet ? null : el('div', { class: 'hd-field' }, [el('label', { class: 'hd-label', for: 'fa-offer-guarantee', text: 'Salary guarantee' }), el('div', { class: 'hd-select-wrap' }, [gtdIn])])
      ];
      var roleSat = el('dl', { class: 'fa-terms fa-sat' }, [el('div', null, [el('dt', { text: 'Role satisfaction' }), satLabel])]);
      var optSat = el('dl', { class: 'fa-terms fa-sat' }, [optRow]);
      var gtdSat = el('dl', { class: 'fa-terms fa-sat' }, [gtdRow]);
      var finRows = [el('div', null, [el('dt', { text: 'Structure' }), structure]),
        el('div', null, [el('dt', { text: 'Maximum total' }), total]),
        el('div', null, [el('dt', { text: 'Guaranteed' }), guaranteed]),
        el('div', null, [el('dt', { text: 'Non-guaranteed' }), unsecured]),
        optionalRow,
        el('div', null, [el('dt', { text: 'Cap hit this season' }), capHitNow]),
        el('div', null, [el('dt', { text: 'Contract expires' }), expires]),
        deadlineRow,
        el('div', null, [el('dt', { text: 'Free agent' }), faWhen])];
      standardOnly = [roleSat, salaryField, pctField, satText, fitList, optSat, optText, gtdSat, gtdText, breakdown].concat(stdFields.filter(Boolean)).concat(finRows);
      var form = el('form', { method: 'dialog', class: 'fa-form' }, [
        el('h2', { class: 'hd-dialog-title', text: ext ? 'Negotiate Extension' : conv ? 'Standard Contract' : sheet ? 'Offer Sheet' : 'Negotiate' }),
        section('Player', [el('div', { class: 'fa-who' }, [
          dom.portrait(p.portrait, { className: 'fa-portrait-lg' }),
          el('div', null, [
            el('p', { class: 'fa-who-name', text: name(p) }),
            el('p', { class: 'fa-who-meta' }, [
              document.createTextNode(p.position + ' · Age ' + p.age + ' · '), window.HDRatings.el(p.overall), document.createTextNode(' OVR · '),
              window.HDRatings.el(p.potential), document.createTextNode(' POT')
            ]),
            el('p', { class: 'fa-who-meta', text: st.type + (rights ? ' (rights: ' + rights.city + ' ' + rights.name + ')' : '') +
              (row.line ? ' · ' + d1(row.line.ppg) + ' PPG, ' + d1(row.line.mpg) + ' MPG' + (row.line.current ? '' : ' in ' + (row.line.label || seasonLabel(row.line.seasonYear))) : ' · no stats') })
          ])
        ])]),
        section('Demands', [el('div', { class: 'fa-agent' }, [
          el('p', { class: 'fa-agent-name', text: agent.name }),
          el('p', { class: 'fa-agent-title', text: 'Player Agent — Representing ' + name(p) }),
          trustLine(save, agent),
          el('p', { class: 'fa-sat-text', text: '“' + FA().agentOpening(save, p) + '”' })
        ]), el('dl', { class: 'fa-terms fa-demands' }, [
          el('div', null, [el('dt', { text: 'Asking salary' }), el('dd', { text: money(dm.salary) })]),
          el('div', null, [el('dt', { text: 'Contract length' }), el('dd', { text: yrs(dm.years) })]),
          el('div', null, [el('dt', { text: 'Desired role' }), el('dd', { class: 'fa-want', text: FA().roleLabel(want) })]),
          ext ? el('div', null, [el('dt', { text: 'Current salary' }), el('dd', { text: row.salary == null ? '—' : money(row.salary) })]) : null
        ]), ext && row.outlook && row.outlook.summary ? el('p', { class: 'fa-via', text: 'Morale: ' + row.outlook.summary }) : null]),
        section('Your offer', [
          canType ? el('div', { class: 'hd-field fa-ctype' }, [el('label', { class: 'hd-label', for: 'fa-offer-type', text: 'Contract type' }), el('div', { class: 'hd-select-wrap' }, [typeIn]), typeNote, hsNote, hsBtn]) : null,
          salaryField,
          el('div', { class: 'fa-offer' }, stdFields.concat([releaseField])),
          pctField,
          tdPanel,
          roleSat,
          satText, fitList,
          optSat, optText,
          gtdSat, gtdText
        ]),
        section('Financial summary', [
          breakdown,
          el('dl', { class: 'fa-terms' }, finRows.concat([
            ext ? null : el('div', null, [el('dt', { text: 'Roster spots' }), el('dd', { text: ov.spots + ' open (' + ov.rosterCount + ' / ' + ov.rosterMax + ')' })]),
            ext ? null : el('div', null, [el('dt', { text: 'Cap space now' }), el('dd', { class: ov.capSpace >= 0 ? 'is-good' : 'is-bad', text: money(ov.capSpace) })]),
            ext ? null : el('div', null, [el('dt', { text: 'Cap space after' }), after])
          ])),
          warnList, via
        ]),
        reply,
        el('div', { class: 'hd-dialog-actions' }, [
          el('button', { class: 'hd-btn', type: 'button', value: 'cancel', 'data-fa-close': '', text: 'Close' }),
          submit
        ])
      ]);
      var dlg = el('dialog', { class: 'hd-dialog fa-dialog', 'aria-label': 'Negotiate with ' + name(p) }, [form]);
      document.body.appendChild(dlg);
      [slider, yearsIn, roleIn, optIn, releaseIn, typeIn, gtdIn, pctIn].forEach(function (n) { if (n) { n.addEventListener('input', update); n.addEventListener('change', update); } });
      matchBtn.addEventListener('click', function () { slider.value = String(askAt); update(); });
      if (hsBtn) hsBtn.addEventListener('click', function () {
        var copy = window.HDDynasty.editableCopy(save), r = FA().requestHardship(copy, user);
        if (!r.approved) { reply.textContent = reasonFor(REASONS, r.reason, p) || 'The request was denied.'; return; }
        hsBtn.disabled = true;
        window.HDSaves.update(copy).then(function () {
          save = copy; rowsCache = null;
          if (ctx && ctx.replaceSave) ctx.replaceSave(copy);
          dlg.close();
          msgHost.textContent = 'Hardship exception approved: +' + r.spots + ' temporary roster spot' + (r.spots > 1 ? 's' : '') + ' for hardship 10-day signings.';
          negotiate(playerId, mode);
        }).catch(function () { reply.textContent = 'The request couldn’t be saved.'; hsBtn.disabled = false; });
      });
      dlg.addEventListener('close', function () { setTimeout(function () { dlg.remove(); }, 0); });
      form.querySelector('[data-fa-close]').addEventListener('click', function () { dlg.close(); });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var t = terms();
        if (t.releaseId && !armed) {                         // confirm the release before the offer goes out
          armed = true;
          var rq = mine.filter(function (q) { return q.id === t.releaseId; })[0];
          submit.textContent = 'Confirm: release ' + rq.lastName + ' if the deal is signed';
          reply.textContent = 'If ' + name(p) + ' accepts, ' + name(rq) + ' will be waived. Click again to send the offer.';
          return;
        }
        var copy = window.HDDynasty.editableCopy(save);
        var short = t.kind !== 'standard';
        var res = short ? FA().shortOffer(copy, user, p.id, { kind: t.kind, releaseId: t.kind === '10-day' ? t.releaseId : null })
          : ext ? FA().extensionOffer(copy, user, p.id, t) : conv ? FA().convertOffer(copy, user, p.id, t) : FA().offer(copy, user, p.id, t);
        if (!res.accepted && res.reason !== 'rejected') { reply.textContent = reasonFor(REASONS, capReason(save, res.reason), p) || 'The offer couldn’t be made.'; return; }
        submit.disabled = true;
        window.HDSaves.update(copy).then(function () {
          save = copy; rowsCache = null;
          if (ctx && ctx.replaceSave) ctx.replaceSave(copy);
          if (res.accepted) {
            dlg.close();
            draw();
            if (short) {
              var tm = res.contract.term;
              msgHost.textContent = name(p) + ' signed a ' + (t.kind === 'hardship' ? 'hardship 10-day' : (tm.number === 2 ? 'second 10-day' : '10-day')) + ' contract through ' + fmtDate(tm.end) +
                ': ' + money(res.contract.years[0].salary) + '. ' + agent.name + ': “' + res.message + '”';
              return;
            }
            var sc = FA().salaries(copy, p, t.salary, t.years, t.option, t.guarantee);
            var gnote = t.guarantee && t.guarantee.kind !== 'full' ? (t.guarantee.kind === 'partial' ? ', ' + Math.round(t.guarantee.pct * 100) + '% guaranteed' : ', non-guaranteed') : '';
            if (res.sheet) {
              var rt = teamOf(copy, res.rightsTeamId);
              msgHost.textContent = name(p) + ' signed your offer sheet: ' + money(t.salary) + ', ' + sc.structure + '. The ' + (rt ? rt.city + ' ' + rt.name : 'team with ' + Pn().pronoun(p, 'possessive') + ' rights') +
                ' have until ' + window.HDSeason.formatDate(res.decides, 'long') + ' to match (see Offer Sheets). ' + agent.name + ': “' + res.message + '”';
              return;
            }
            msgHost.textContent = name(p) + (ext ? ' extended from ' + seasonLabel(Y0) + ': ' : ' signed: ') + money(t.salary) + ', ' + sc.structure + gnote + ', as a ' + FA().roleLabel(res.role).toLowerCase() + '. ' + agent.name + ': “' + res.message + '”';
            return;
          }
          var said = agent.name + ': “' + res.message + '”';
          if (res.until) { reply.textContent = said + ' Talks with your team are off until ' + window.HDSeason.formatDate(res.until, 'long') + '.'; submit.disabled = true; return; }
          if (res.why === 'market') { reply.textContent = said; submit.disabled = true; return; }
          update();
          reply.textContent = said + ' Revise the offer and try again.';
        }).catch(function () { reply.textContent = 'The offer couldn’t be saved.'; submit.disabled = false; });
      });
      update();
      dlg.showModal();
    }

    /* --- events ---------------------------------------------------------------- */

    root.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || !root.contains(b)) return;
      if (b.hasAttribute('data-fa-tab')) { state.tab = b.getAttribute('data-fa-tab'); draw(); return; }
      if (b.hasAttribute('data-fa-up')) { state.up = b.getAttribute('data-fa-up'); state.upPage = 0; draw(); return; }
      if (b.hasAttribute('data-fa-reset')) { var keep = state; state = defaults(save); state.tab = keep.tab; draw(); return; }
      if (b.hasAttribute('data-fa-negotiate')) { negotiate(b.getAttribute('data-fa-negotiate')); return; }
      if (b.hasAttribute('data-fa-extend')) { negotiate(b.getAttribute('data-fa-extend'), 'extend'); return; }
      if (b.hasAttribute('data-fa-convert')) { negotiate(b.getAttribute('data-fa-convert'), 'convert'); return; }
      if (b.hasAttribute('data-fa-sheet')) { respond(b.getAttribute('data-fa-sheet'), b.getAttribute('data-match') === '1'); return; }
      if (b.hasAttribute('data-fa-claim')) { claim(b.getAttribute('data-fa-claim'), b.getAttribute('data-on') === '1'); return; }
      if (b.hasAttribute('data-fa-page')) { state.page = +b.getAttribute('data-fa-page'); drawTable(); return; }
      if (b.hasAttribute('data-fa-uppage')) { state.upPage = +b.getAttribute('data-fa-uppage'); drawTable(); return; }
      var k = b.getAttribute('data-fa-sort'), uk = b.getAttribute('data-fa-upsort');
      if (k || uk) {
        var s = k ? state.sort : state.upSort, key = k || uk;
        if (s.key === key) s.dir = s.dir === 'asc' ? 'desc' : 'asc';
        else { s.key = key; s.dir = key === 'name' || key === 'pos' || key === 'team' || key === 'type' || key === 'opt' || key === 'exp' ? 'asc' : 'desc'; }
        if (k) state.page = 0; else state.upPage = 0;
        drawTable();
        var again = root.querySelector('[' + (k ? 'data-fa-sort' : 'data-fa-upsort') + '="' + key + '"]');
        if (again) again.focus();
      }
    });
    root.addEventListener('change', function (e) {
      var t = e.target;
      if (t.hasAttribute('data-fa-set')) { state[t.getAttribute('data-fa-set')] = t.value; state.page = 0; drawTable(); }
      if (t.hasAttribute('data-fa-afford')) { state.afford = t.checked; state.page = 0; drawTable(); }
    });
    root.addEventListener('input', function (e) {
      if (e.target.hasAttribute('data-fa-search')) { state.search = e.target.value; state.page = 0; state.upPage = 0; drawTable(); }
    });

    draw();
  }

  /* --- roster moves (player profile) ----------------------------------------------- */

  function confirmBox(title, text, okLabel, extra, okClass) {
    return new Promise(function (resolve) {
      var form = el('form', { method: 'dialog' }, [el('h2', { class: 'hd-dialog-title', text: title }), el('p', { class: 'hd-dialog-text', text: text })].concat(extra || []).concat([
        el('div', { class: 'hd-dialog-actions' }, [
          el('button', { class: 'hd-btn', value: 'cancel', text: 'Cancel', autofocus: true }),
          el('button', { class: 'hd-btn ' + (okClass || 'is-solid-danger'), value: 'ok', text: okLabel })
        ])]));
      var d = el('dialog', { class: 'hd-dialog fa-move-dialog' }, [form]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { var v = d.returnValue; setTimeout(function () { d.remove(); }, 0); resolve(v === 'ok'); });
      d.showModal();
    });
  }

  var MOVE_WHY = { 'roster-size': 'You can’t go below 5 players.', 'nothing-owed': 'No guaranteed money is left: a release costs nothing more.',
    cooldown: '{His} agent has stopped talking for now.', 'not-on-roster': '{He} {is} not on your roster.' };

  /**
   * "Roster Moves" in the profile of one of the user's players: Release (to waivers;
   * guaranteed money stays as dead money) and Buy Out (negotiate part of the guaranteed
   * money with his agent, then release). ctx.onChange(nextSave) persists.
   */
  function movesSection(ctx) {
    var save = ctx.save, p = ctx.player, user = save.userTeamId;
    if (!ctx.current || !ctx.onChange || p.teamId !== user || !save.contracts) return null;
    var K = window.HDContracts, c = K.activeContract(save, p.id), Y = save.calendar.seasonYear;
    var owed = c ? K.remainingGuaranteed(c, Y) : 0;
    var bt = FA().buyoutTerms(save, user, p.id);
    var count = (save.players || []).filter(function (q) { return q.teamId === user; }).length;
    var status = el('p', { class: 'fa-moves-status', role: 'status', 'aria-live': 'polite' });
    var rel = el('button', { class: 'hd-btn is-danger', type: 'button', text: 'Release', disabled: count <= 5, title: count <= 5 ? reasonFor(MOVE_WHY, 'roster-size', p) : null });
    var buy = el('button', { class: 'hd-btn', type: 'button', text: 'Buy Out', disabled: !bt.ok, title: bt.ok ? null : reasonFor(MOVE_WHY, bt.reason, p) || null });
    rel.addEventListener('click', function () {
      var text = 'Release ' + name(p) + '? ' + (c ? '{He} go{es} on waivers for ' + FA().CONFIG.waiverDays + ' days, where another team can claim {him} and take over the contract. If nobody does, ' +
        (owed ? money(owed) + ' of guaranteed money stays on your books as dead money.' : 'nothing more is owed.') : '{He} become{s} a free agent.');
      confirmBox('Release ' + name(p) + '?', Pn().fill(text, p), 'Release').then(function (yes) {
        if (!yes) return;
        var copy = window.HDDynasty.editableCopy(save), r = FA().release(copy, user, p.id);
        if (!r.released) { status.textContent = reasonFor(MOVE_WHY, r.reason, p) || Pn().fill('{He} couldn’t be released.', p); return; }
        ctx.onChange(copy).catch(function () { status.textContent = 'The release couldn’t be saved.'; });
      });
    });
    buy.addEventListener('click', function () { buyoutDialog(ctx, p, bt.owed); });
    return el('section', { class: 'pp-section fa-moves', 'aria-labelledby': 'fa-moves-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'fa-moves-title', text: 'Roster Moves' }),
      el('p', { class: 'fa-moves-text', text: c ? money(owed) + ' guaranteed still owed through ' + seasonLabel(c.endSeason) + '. Released players go on waivers before they become free agents; a buyout settles part of that money with ' + Pn().pronoun(p, 'possessive') + ' agent first.'
        : 'No contract: a release makes ' + Pn().pronoun(p, 'object') + ' a free agent right away.' }),
      FA().expiring(save, user).some(function (r) { return r.player.id === p.id; })
        ? el('p', { class: 'fa-moves-text', text: 'This is the last season of the deal. Extend ' + Pn().pronoun(p, 'object') + ' from Free Agents → Re-sign, or ' + Pn().pronoun(p, 'subject') + ' become' + Pn().verb(p, 's', '') + ' a free agent next summer.' }) : null,
      el('div', { class: 'fa-moves-actions' }, [rel, buy]),
      status
    ]);
  }

  // The agent's trust in the user GM (scripts/reputation.js), or null without reputation data
  function trustLine(save, agent) {
    var R = window.HDReputation;
    if (!R || !save.reputation || !agent) return null;
    var t = R.agentTrust(save, agent.id), a = Math.round((R.CONFIG.agentBase - t) * R.CONFIG.askPerPoint * 1000) / 10;
    if (t < R.CONFIG.hostileBelow) return el('p', { class: 'fa-agent-title fa-agent-trust is-hostile', text: 'Trust in you: Hostile (' + Math.round(t) + ') · won’t negotiate with your team' });
    return el('p', { class: 'fa-agent-title fa-agent-trust', text: 'Trust in you: ' + R.label(t) + ' (' + Math.round(t) + ')' + (a > 0 ? ' · clients ask you ' + a + '% more' : a < 0 ? ' · clients ask you ' + (-a) + '% less' : '') });
  }

  function buyoutDialog(ctx, p, owed) {
    var save = ctx.save, user = save.userTeamId, agent = FA().agentFor(save, p);
    var step = 100000, lo = Math.max(step, Math.round(owed * 0.1 / step) * step);
    var stops = []; for (var v = lo; v < owed; v += step) stops.push(v); stops.push(owed);
    var slider = el('input', { class: 'fa-slider', id: 'fa-buyout', type: 'range', min: '0', max: String(stops.length - 1), step: '1', value: String(Math.round((stops.length - 1) * 0.85)) });
    var out = el('output', { class: 'fa-salary', for: 'fa-buyout' }), note = el('p', { class: 'fa-via' });
    var reply = el('p', { class: 'fa-reply', role: 'status', 'aria-live': 'polite' });
    var submit = el('button', { class: 'hd-btn is-primary', type: 'submit', text: 'Offer buyout' });
    function update() {
      var x = stops[+slider.value];
      out.textContent = money(x) + ' of ' + money(owed) + ' (' + Math.round(100 * x / owed) + '%)';
      slider.setAttribute('aria-valuetext', money(x) + ', ' + Math.round(100 * x / owed) + ' percent of the guaranteed money');
      slider.style.setProperty('--fill', (stops.length > 1 ? 100 * +slider.value / (stops.length - 1) : 0) + '%');
      note.textContent = 'You pay ' + money(x) + ' as dead money instead of ' + money(owed) + ' (saves ' + money(owed - x) + ').' + Pn().fill(' Then {he} go{es} on waivers.', p);
    }
    var form = el('form', { method: 'dialog', class: 'fa-form' }, [
      el('h2', { class: 'hd-dialog-title', text: 'Buy Out ' + name(p) }),
      el('div', { class: 'fa-agent' }, [el('p', { class: 'fa-agent-name', text: agent.name }), el('p', { class: 'fa-agent-title', text: 'Player Agent — Representing ' + name(p) }), trustLine(save, agent)]),
      el('div', { class: 'fa-salary-field' }, [el('label', { class: 'hd-label', for: 'fa-buyout', text: 'Buyout amount' }), out, slider]),
      note, reply,
      el('div', { class: 'hd-dialog-actions' }, [el('button', { class: 'hd-btn', type: 'button', 'data-close': '', text: 'Close' }), submit])
    ]);
    var dlg = el('dialog', { class: 'hd-dialog fa-dialog' }, [form]);
    document.body.appendChild(dlg);
    slider.addEventListener('input', update);
    form.querySelector('[data-close]').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('close', function () { setTimeout(function () { dlg.remove(); }, 0); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var copy = window.HDDynasty.editableCopy(save), x = stops[+slider.value];
      var r = FA().buyout(copy, user, p.id, x);
      if (!r.accepted && r.reason !== 'rejected') { reply.textContent = reasonFor(MOVE_WHY, r.reason, p) || 'The offer couldn’t be made.'; return; }
      submit.disabled = true;
      ctx.onChange(copy).then(function () {
        save = copy;
        if (r.accepted) { dlg.close(); return; }
        reply.textContent = agent.name + ': “' + r.message + '”' + (r.until ? ' Talks are off until ' + window.HDSeason.formatDate(r.until, 'long') + '.' : '');
        submit.disabled = !!r.until;
      }).catch(function () { reply.textContent = 'The offer couldn’t be saved.'; submit.disabled = false; });
    });
    update();
    dlg.showModal();
  }

  window.HDFreeAgentsUI = { render: render, movesSection: movesSection };
})();
