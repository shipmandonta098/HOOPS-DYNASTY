/* ==========================================================================
   HOOPS DYNASTY — Finances section (the user's franchise)
   Lays out HDFranchiseFinance (scripts/franchise-finance.js), which owns every
   number: the season's booked revenue and expenses, cash, fan hype,
   attendance, ticket pricing, payroll thresholds and the frozen season
   history. This file only shows them and saves the ticket price.
   Styles: styles/team-finances.css (panels and .db-fin from dashboard.css).

   Panels: Financial Overview · Fan Support & Attendance · Ticket Pricing ·
   Revenue / Expenses (booked, plus obligations still to come) · Payroll
   Overview (HDDashboard.panels.finances, detailed: floor / cap / tax markers
   and status) beside League Rules · Team Contracts (passed in by the shell) ·
   Financial History (sortable, scrolls sideways).

   Commissioner Mode adds a gold row on top (HDCommissionerUI.financesBar).

   HDTeamFinancesUI.render(container, save, { teamContracts(save, team), replaceSave(next) })
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function FF() { return window.HDFranchiseFinance; }
  function money(v) { return window.HDFinance.money(v); }
  function usd(v) { return v == null || !isFinite(v) ? '—' : (v < 0 ? '−$' : '$') + Math.round(Math.abs(v)).toLocaleString('en-US'); }
  function num(v) { return v == null || !isFinite(v) ? '—' : Math.round(v).toLocaleString('en-US'); }
  function pct(v) { return v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%'; }
  function signed(v) { return v == null ? '—' : (v >= 0 ? '+' : '−') + money(Math.abs(v)).replace('−', ''); }
  function tone(v) { return v == null ? '' : v >= 0 ? 'is-good' : 'is-bad'; }
  function panel(title, cls, children) { return window.HDDashboard.panels.panel(title, { class: 'hd-panel db-panel ' + (cls || '') }, children); }
  function tiles(rows, cls) {
    return el('dl', { class: 'db-fin ' + (cls || '') }, rows.filter(Boolean).map(function (r) {
      return el('div', { class: r[2] || null }, [el('dt', { text: r[0] }), el('dd', { class: r[3] || null, text: r[1] }), r[4] ? el('p', { class: 'tf-sub', text: r[4] }) : null]);
    }));
  }

  var sortState = { key: 'seasonYear', dir: -1 };

  function render(container, save, opts) {
    opts = opts || {};
    var F = FF(), user = save.userTeamId, team = save.teams.filter(function (t) { return t.id === user; })[0];
    F.ensure(save);
    var m = F.summary(save, user);
    var root = el('div', { class: 'tf-root' });
    container.appendChild(root);
    var msg = el('p', { class: 'tf-msg', role: 'status', 'aria-live': 'polite' });
    // Commissioner Mode (scripts/commissioner-ui.js): Dead Money, Grant Hardship Exception (any team)
    if (window.HDCommissionerUI && window.HDCommissionerUI.financesBar) {
      var cmMsg = el('p', { class: 'tf-msg', role: 'status', 'aria-live': 'polite' });
      var cmBar = window.HDCommissionerUI.financesBar(save, function (copy) {
        return window.HDSaves.update(copy).then(function () {
          if (opts.replaceSave) opts.replaceSave(copy);
          root.remove();
          render(container, copy, opts);
        });
      }, function (t) { var m2 = container.querySelector('.tf-cm-msg'); if (m2) m2.textContent = t || ''; });  // the redrawn page's line
      if (cmBar) { cmMsg.classList.add('tf-cm-msg'); root.appendChild(cmBar); root.appendChild(cmMsg); }
    }

    /* --- 1. Financial Overview --- */
    var record = m.wins == null ? '—' : m.wins + '–' + m.losses;
    root.appendChild(panel('Financial Overview · ' + save.calendar.seasonLabel, 'tf-overview', [
      tiles([
        ['Record', record],
        ['Total revenue', money(m.totalRevenue), null, 'is-good'],
        ['Total expenses', money(m.totalExpenses), null, 'is-bad'],
        ['Net profit / loss', signed(m.net), null, tone(m.net)],
        ['Franchise cash', money(m.cash), null, tone(m.cash), 'Opened the season at ' + money(m.openingCash)]
      ], 'tf-kpis'),
      el('p', { class: 'tf-note', text: 'Revenue and expenses are what has actually been booked this season (home games, paydays); cash carries over between seasons. Cash is separate from cap space: it never lets a team exceed the league’s salary rules.' +
        (m.partial ? ' Tracking began ' + window.HDSeason.formatDate(m.trackedFrom, 'long') + '; earlier games this season weren’t recorded.' : '') })
    ]));

    /* --- 2. Fan Support & Attendance --- */
    var a = m.attendance, change = m.hypeStart == null ? null : m.hype - m.hypeStart;
    var PART = { market: 'Market', record: 'Record', recent: 'Last 10', streak: 'Streak', contention: 'Contention', stars: 'Star power', legacy: 'Franchise legacy', rebuild: 'Rebuilding progress', rivals: 'Rivalry results' };
    var parts = m.hypeParts ? Object.keys(PART).filter(function (k) { return k === 'market' || Math.abs(m.hypeParts[k]) >= 0.5; }) : [];
    root.appendChild(panel('Fan Support & Attendance', 'tf-fans', [
      el('div', { class: 'tf-hype' }, [
        el('div', { class: 'tf-hype-head' }, [
          el('span', { class: 'tf-hype-label', text: 'Fan hype' }),
          el('strong', { class: 'tf-hype-value', text: Math.round(m.hype) + ' · ' + m.hypeLabel }),
          change == null ? null : el('span', { class: 'tf-hype-change ' + tone(change), text: (change >= 0 ? '+' : '−') + Math.abs(change).toFixed(1) + ' this season' })
        ]),
        el('span', { class: 'tf-hype-track', role: 'meter', 'aria-label': 'Fan hype', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(m.hype)),
          'aria-valuetext': Math.round(m.hype) + ', ' + m.hypeLabel }, [el('span', { class: 'tf-hype-fill', style: { width: m.hype + '%' } })]),
        parts.length ? el('ul', { class: 'tf-drivers', 'aria-label': 'What drives fan hype now' }, parts.map(function (k) {
          var v = m.hypeParts[k];
          return el('li', { class: k === 'market' ? '' : tone(v) }, [el('span', { text: PART[k] }), el('strong', { text: k === 'market' ? String(Math.round(v)) : (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1) })]);
        })) : null,
        el('p', { class: 'tf-note', text: 'Hype moves a little after every game toward where results, streaks, stars and the franchise’s history point it; playoff runs and titles give it a lasting lift.' })
      ]),
      tiles([
        ['Arena capacity', num(a.capacity), null, null, team && team.arena ? team.arena.name : null],
        ['Average attendance', a.avg == null ? '—' : num(a.avg)],
        ['League rank', a.rank ? a.rank + ' of ' + a.teams : '—'],
        ['Occupancy', pct(a.occupancy)],
        ['Total attendance', a.homeGames ? num(a.total) : '—', null, null, a.homeGames + ' home ' + (a.homeGames === 1 ? 'game' : 'games')],
        ['Sellouts', a.homeGames ? String(a.sellouts) : '—'],
        a.playoffHomeGames ? ['Playoff attendance', num(a.playoffAttendance), null, null, a.playoffHomeGames + ' home playoff games'] : null
      ], 'tf-att')
    ]));

    /* --- 3. Ticket Pricing --- */
    var rg = m.tickets.range, price = m.tickets.price;
    var slider = el('input', { class: 'tf-slider', id: 'tf-price', type: 'range', min: String(rg.min), max: String(rg.max), step: '1', value: String(price), 'aria-describedby': 'tf-price-out' });
    var out = el('output', { class: 'tf-price', id: 'tf-price-out', for: 'tf-price' });
    var projAtt = el('dd'), projRev = el('dd'), projOcc = el('p', { class: 'tf-sub' });
    var useRec = el('button', { class: 'hd-btn is-quiet tf-rec', type: 'button', text: 'Use recommended' });
    function showProjection() {
      var p = +slider.value, pr = F.projection(save, user, p);
      out.textContent = '$' + p;
      projAtt.textContent = pr ? num(pr.attendance) : '—';
      projOcc.textContent = pr ? pct(pr.share) + ' of capacity' : '';
      projRev.textContent = pr ? usd(pr.ticketRevenue) : '—';
    }
    function savePrice() {
      var copy = window.HDDynasty.editableCopy(save);
      var p = FF().setTicketPrice(copy, user, +slider.value);
      window.HDSaves.update(copy).then(function () {
        save = copy;
        if (opts.replaceSave) opts.replaceSave(copy);
        msg.textContent = 'Average ticket price set to $' + p + '. It applies to future home games; games already played keep their attendance and revenue.';
      }).catch(function () { msg.textContent = 'The ticket price couldn’t be saved.'; });
    }
    slider.addEventListener('input', showProjection);
    slider.addEventListener('change', savePrice);
    useRec.addEventListener('click', function () { slider.value = String(m.tickets.recommended); showProjection(); savePrice(); });
    root.appendChild(panel('Ticket Pricing', 'tf-tickets', [
      el('div', { class: 'tf-price-field' }, [
        el('div', { class: 'tf-price-head' }, [el('label', { class: 'hd-label', for: 'tf-price', text: 'Average ticket price' }), useRec]),
        out, slider,
        el('div', { class: 'tf-range-ends' }, [el('span', { text: '$' + rg.min }), el('span', { text: '$' + rg.max })])
      ]),
      el('dl', { class: 'db-fin tf-proj' }, [
        el('div', null, [el('dt', { text: 'Recommended price' }), el('dd', { text: '$' + m.tickets.recommended })]),
        el('div', null, [el('dt', { text: 'Projected attendance (est.)' }), projAtt, projOcc]),
        el('div', null, [el('dt', { text: 'Projected ticket revenue / game (est.)' }), projRev]),
        el('div', null, [el('dt', { text: 'Ticket sales this season' }), el('dd', { text: usd(m.tickets.revenue) }),
          el('p', { class: 'tf-sub', text: m.tickets.avgPrice ? 'Average $' + m.tickets.avgPrice + ' over ' + a.homeGames + ' home games' : 'No home games yet' })])
      ]),
      el('p', { class: 'tf-note', text: 'Estimates are for an average home game. Lower prices fill more seats for less per fan; higher prices earn more per fan but can empty seats: a higher price doesn’t guarantee more revenue. Strong fan hype supports higher prices. Playoff tickets sell at a premium. The recommended price maximizes projected ticket and concession revenue.' }),
      msg
    ]));
    showProjection();

    /* --- 4. Revenue and Expense Breakdown --- */
    function breakdown(title, keys, values, total, cls) {
      return el('table', { class: 'tf-table tf-break ' + cls }, [
        el('caption', { class: 'tf-cap', text: title }),
        el('tbody', null, keys.filter(function (k) { return F.RARE.indexOf(k) === -1 || values[k]; }).map(function (k) {
          return el('tr', null, [el('th', { scope: 'row', text: F.LABELS[k] }), el('td', { text: usd(values[k] || 0) }),
            el('td', { class: 'tf-share', text: total ? pct((values[k] || 0) / total) : '—' })]);
        })),
        el('tfoot', null, [el('tr', null, [el('th', { scope: 'row', text: 'Total' }), el('td', { text: usd(total) }), el('td')])])
      ]);
    }
    root.appendChild(panel('Revenue & Expenses · ' + save.calendar.seasonLabel, 'tf-ledger', [
      el('div', { class: 'tf-two' }, [
        breakdown('Revenue', F.REVENUE, m.revenue, m.totalRevenue, 'is-rev'),
        breakdown('Expenses (paid)', F.EXPENSES, m.expenses, m.totalExpenses, 'is-exp')
      ]),
      el('h3', { class: 'tf-h3', text: 'Still to come this season (not yet paid)' }),
      tiles([
        ['Remaining player salaries', usd(m.obligations.salaryRemaining), null, null, 'Paid twice a month, November through April'],
        ['Estimated luxury tax', save.finances.config.taxEnabled === false ? 'No luxury tax' : m.obligations.taxEstimate ? usd(m.obligations.taxEstimate) : m.obligations.taxEstimate === 0 ? 'None' : '—', null, null, 'Charged when the season closes, on the payroll then'],
        m.obligations.floorEstimate ? ['Estimated minimum payroll ' + (F.floorPenaltyMode(save) === 'distribute' ? 'shortfall' : 'penalty'), usd(m.obligations.floorEstimate), null, 'is-bad',
          'Your payroll is below the league minimum; charged when the season closes, on the payroll then' + (F.floorPenaltyMode(save) === 'distribute' ? ', and paid to your players' : '')] : null,
        (function () {
          var sp = !m.closed && F.sharingProjection ? F.sharingProjection(save, user) : null;
          if (!sp) return null;
          var parts = [].concat(!sp.pct ? [] : sp.local ? ['pay ' + usd(sp.out) + ' (' + sp.pct + '% of ' + usd(sp.local) + ' local revenue)', 'receive ' + usd(sp['in'])] : ['no local revenue booked yet'],
            save.finances.config.taxDistribution && save.finances.config.taxEnabled !== false ? ['luxury tax share ' + usd(sp.taxShare)] : []);
          return ['Estimated revenue sharing', (sp.net > 0 ? '+' : '') + usd(sp.net), null, tone(sp.net), 'Settled when the season closes; so far: ' + parts.join(', ')];
        })()
      ], 'tf-oblig')
    ]));

    /* --- 5. Payroll Overview (+ thresholds) / League Rules --- */
    var c = window.HDDashboard.context(save), cfg = save.finances.config;
    var CAPTYPE = { soft: 'Soft cap', hard: 'Hard cap', none: 'No cap' }, PEN = { pay: 'Below it: pay the difference', distribute: 'Below it: the shortfall goes to your players', warning: 'Warning only' };
    var taxOff = cfg.taxEnabled === false, flat = cfg.taxMode === 'flat';
    root.appendChild(el('div', { class: 'tf-pair' }, [
      window.HDDashboard.panels.finances(save, c, { title: 'Payroll Overview', detailed: true }),
      panel('League Rules · ' + save.calendar.seasonLabel, 'tf-rules', [tiles([
        F.salaryFloor(save) == null ? ['Minimum payroll', 'None', null, null, 'This league has no minimum payroll']
          : ['Minimum payroll', money(F.salaryFloor(save)), null, null, typeof cfg.minPayroll === 'number' ? PEN[F.floorPenaltyMode(save)] : Math.round((cfg.salaryFloorPct || 0.9) * 100) + '% of the cap'],
        [cfg.capType === 'none' ? 'Salary reference' : 'Salary cap', money(cfg.salaryCap), null, null, CAPTYPE[cfg.capType || 'soft']],
        ['Luxury tax threshold', taxOff ? 'No luxury tax' : money(cfg.luxuryTax)],
        taxOff ? null : flat ? ['Tax rate', '$' + Number(cfg.taxRate).toFixed(2) + ' per $1 over'] : ['Tax brackets', money(cfg.taxBracketSize) + ' increments'],
        taxOff || flat ? null : ['Tax rates', cfg.taxRates.map(function (r) { return '$' + r.toFixed(2); }).join(' · ') + ' per $1']
      ])])
    ]));
    if (opts.teamContracts) root.appendChild(opts.teamContracts(save, c.team));

    /* --- 6. Financial History, 7. Salary Cap History --- */
    root.appendChild(historyPanel(save, F));
    if (F.capHistory) root.appendChild(capPanel(save, F));
  }

  // League Financial History: the money rules each season was played under (recorded, never recalculated
  // from today's settings), the official inflation rate, the cumulative growth index, and a chart of the cap
  function capPanel(save, F) {
    var rows = F.capHistory(save), CT = { soft: 'Soft', hard: 'Hard', none: 'No cap' }, MODE = { none: 'None', fixed: 'Fixed', random: 'Inflation' };
    var FR = window.HDFinancialRules;
    var rate = function (g) { return g ? (g.rate != null && FR ? FR.signedPct(g.rate) : (g.to >= g.from ? '+' : '−') + (Math.abs(g.to - g.from) / g.from * 100).toFixed(2).replace(/\.?0+$/, '') + '%') : '—'; };
    var table = el('table', { class: 'tf-table tf-caps' }, [
      el('caption', { class: 'hd-visually-hidden', text: 'League financial history by season' }),
      el('thead', null, [el('tr', null, [['Season', 'is-text'], ['Cap Type', 'is-text'], ['Growth Mode', 'is-text'], ['Rate', '', 'The official annual growth or inflation rate applied as the season started'],
        ['Cap Before'], ['Salary Cap'], ['Tax Line'], ['Min Payroll'], ['Min Salary', '', 'First-year minimum for a player with no experience'], ['Max Salary', '', 'First-year maximum for a 10+ season veteran'],
        ['Index', '', 'Cumulative financial growth index: 1.000 in the league’s first season, multiplied by each season’s growth']].map(function (c) {
        return el('th', { scope: 'col', class: c[1] || null, title: c[2] || null, text: c[0] });
      }))]),
      el('tbody', null, rows.map(function (r) {
        return el('tr', { class: r.seasonYear === save.calendar.seasonYear ? 'is-current' : null }, [
          el('th', { scope: 'row', class: 'is-text', text: window.HDSeason.label(r.seasonYear) + (r.seasonYear === save.calendar.seasonYear ? ' (current)' : '') }),
          el('td', { class: 'is-text', text: r.capType ? CT[r.capType] : '—' }),
          el('td', { class: 'is-text', text: r.mode ? MODE[r.mode] || '—' : '—' }),
          el('td', { text: rate(r.growth) }),
          el('td', { text: r.growth ? money(r.growth.from) : '—' }),
          el('td', { text: money(r.salaryCap) }),
          el('td', { text: r.taxEnabled === false ? 'No tax' : money(r.luxuryTax) }),
          el('td', { text: r.minPayrollOn === false ? 'None' : money(r.minPayroll) }),
          el('td', { text: r.minSalary != null ? money(r.minSalary) : '—' }),
          el('td', { text: r.maxSalary != null ? money(r.maxSalary) : r.source === 'rules' ? 'No max' : '—' }),
          el('td', { text: r.index != null ? r.index.toFixed(3) : '—' })
        ]);
      }))
    ]);
    var pts = rows.filter(function (r) { return r.salaryCap != null; }).slice().reverse().map(function (r) { return { label: window.HDSeason.label(r.seasonYear), value: r.salaryCap / 1e6 }; });
    var host = el('div', { class: 'lg-chart-host tf-capchart' });
    var LU = window.HDLeagueUI;
    if (LU && LU.lineChart && pts.length > 1) requestAnimationFrame(function () { LU.lineChart(host, pts, { title: 'Salary cap ($M)', label: 'million salary cap', kind: 'rate' }, 'avg'); });
    return panel('League Financial History', 'tf-caphist', [
      pts.length > 1 ? el('h4', { class: 'tf-sub', text: 'Salary Cap by Season ($M)' }) : null,
      pts.length > 1 ? host : null,
      el('div', { class: 'tf-scroll', tabindex: '0', role: 'region', 'aria-label': 'League financial history (scrolls sideways)' }, [table]),
      el('p', { class: 'tf-note', text: 'The league’s money rules each season was played under, as recorded then. Rate is the official growth or inflation rate applied as that season began (“—”: the cap didn’t move under the growth rule). Contracts already signed, past seasons and team cash never change when the cap moves. Seasons before these records began show what their books kept; “—” where nothing was recorded.' })
    ]);
  }

  var COLS = [
    ['seasonYear', 'Season', 'is-text'], ['wins', 'W'], ['losses', 'L'], ['hype', 'Hype', '', 'Fan hype (end of season)'],
    ['avgAttendance', 'Avg Att'], ['attendanceRank', 'Att Rk', '', 'League attendance rank'], ['avgPrice', 'Avg Price'], ['ticketRevenue', 'Ticket Rev'],
    ['revenue', 'Revenue'], ['expenses', 'Expenses'], ['net', 'Net'], ['closingCash', 'Cash', '', 'Closing cash balance'],
    ['payroll', 'Payroll'], ['salaryFloor', 'Min Payroll'], ['salaryCap', 'Cap'], ['luxuryTax', 'Tax Line'], ['taxPaid', 'Tax Paid']
  ];
  function historyPanel(save, F) {
    var host = el('div');
    function draw() {
      host.textContent = '';
      var rows = F.history(save, save.userTeamId), k = sortState.key, dir = sortState.dir;
      rows.sort(function (a, b) {
        var x = a[k], y = b[k];
        if (x == null && y == null) return b.seasonYear - a.seasonYear;
        if (x == null) return 1; if (y == null) return -1;
        return (x - y) * dir || b.seasonYear - a.seasonYear;
      });
      var cell = function (r, key) {
        var v = r[key];
        if (key === 'seasonYear') return window.HDSeason.label(v) + (r.current ? ' (current)' : '') + (r.partial ? '*' : '');
        if (key === 'wins' || key === 'losses' || key === 'avgAttendance') return v == null ? '—' : num(v);
        if (key === 'hype') return v == null ? '—' : String(Math.round(v));
        if (key === 'attendanceRank') return v == null ? '—' : String(v);
        if (key === 'avgPrice') return v == null ? '—' : '$' + v;
        if (key === 'taxPaid') return r.current ? 'At season end' : v === 0 ? 'None' : money(v);
        return money(v);
      };
      var table = el('table', { class: 'tf-table tf-history' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Financial history by season' }),
        el('thead', null, [el('tr', null, COLS.map(function (col) {
          var on = sortState.key === col[0];
          return el('th', { scope: 'col', class: col[2] || null, title: col[3] || null, 'aria-sort': on ? (sortState.dir > 0 ? 'ascending' : 'descending') : 'none' },
            [el('button', { class: 'tf-sort', type: 'button', 'data-tf-sort': col[0], text: col[1] + (on ? (sortState.dir > 0 ? ' ▲' : ' ▼') : '') })]);
        }))]),
        el('tbody', null, rows.map(function (r) {
          if (!r.tracked) return el('tr', { class: 'is-untracked' }, [el('th', { scope: 'row', class: 'is-text', text: window.HDSeason.label(r.seasonYear) }),
            el('td', { class: 'is-text', colspan: String(COLS.length - 1), text: 'Financial records unavailable: this season was played before finances were tracked.' })]);
          return el('tr', { class: r.current ? 'is-current' : null }, COLS.map(function (col, i) {
            var cls = (col[2] || '') + (col[0] === 'net' || col[0] === 'closingCash' ? ' ' + tone(r[col[0]]) : '');
            return el(i ? 'td' : 'th', i ? { class: cls || null, text: cell(r, col[0]) } : { scope: 'row', class: cls, text: cell(r, col[0]) });
          }));
        }))
      ]);
      host.appendChild(el('div', { class: 'tf-scroll', tabindex: '0', role: 'region', 'aria-label': 'Financial history (scrolls sideways)' }, [table]));
      if (rows.some(function (r) { return r.partial; })) host.appendChild(el('p', { class: 'tf-note', text: '* Tracked for part of the season only (finances began mid-season).' }));
    }
    host.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tf-sort]');
      if (!b) return;
      var k = b.getAttribute('data-tf-sort');
      sortState = { key: k, dir: sortState.key === k ? -sortState.dir : (k === 'seasonYear' ? -1 : -1) };
      draw();
      var again = host.querySelector('[data-tf-sort="' + k + '"]'); if (again) again.focus();
    });
    draw();
    return panel('Financial History', 'tf-hist', [host,
      el('p', { class: 'tf-note', text: 'Each finished season is frozen with the cap, floor and tax line that applied then. The current season updates as it’s played.' })]);
  }

  window.HDTeamFinancesUI = { render: render };
})();
