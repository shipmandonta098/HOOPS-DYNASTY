/* ==========================================================================
   HOOPS DYNASTY — Financial Rules settings (shared by Settings › Financial
   Rules and New Dynasty › League Rules). Rendering only: the rules, their
   validation, the summary, the warnings and the payroll preview come from
   HDFinancialRules (the same arithmetic contracts, free agency and the tax use).

   Sections: Salary Cap and Payroll (financial environment preset, cap type,
   cap, minimum payroll on/off with its amount and penalty, trade salary
   matching, payroll preview), Luxury Tax (on/off, threshold, flat multiplier or
   progressive brackets), Franchise Budgets, Contract Regulations (minimum and
   maximum salary, contract length, raises, guarantee and option types),
   Financial Exceptions (Bird rights and the minimum exception under a soft cap,
   10-day contracts, hardship exceptions), Inflation and Financial Growth (no
   growth / fixed growth / randomized inflation: one mode moves the cap; an
   inflation preset picker; minimum, maximum, average and standard deviation;
   thresholds scale or not; next season's cap; in Settings this season's and last
   season's official rates and the growth since the league began; a projection of
   the cap, tax line, minimum payroll and minimum / maximum salary after 5–50
   seasons at the expected rate, an estimate that changes nothing) and Financial
   Summary. Settings whose parent is off (or that the cap type makes moot) are
   hidden. Nothing is saved by adjusting a field. Choosing a preset fills every
   financial field (HDFinancialRules.PRESETS); the picker reads Custom as soon
   as any value differs from every preset. In Settings, a cap type or cap that
   leaves teams over the cap is flagged: they keep their contracts.

   Money is typed in millions ($M) and stored in whole dollars; the tax
   multiplier and bracket rates are typed as decimals (1.5) and stored in
   hundredths (150); the minimum as a percent of the cap (0.82) and annual cap
   growth / inflation (3.5, −2, 0.75) are stored in hundredths of a percent (82, 350, −200, 75).
   Choosing a financial environment keeps the growth settings (they have their own presets).

   HDFinancialSettingsUI.build(opts) -> { sections: [Element], values(), set(rules), refresh() -> { errors },
                                         showErrors(errors), focusError() }
     opts.prefix        unique id prefix
     opts.rules         initial rule values
     opts.save          Settings: the dynasty (your payroll in the preview); omitted in New Dynasty
     opts.rosterSize()  the roster size in the form now
     opts.timing()      optional text: when changes take effect
     opts.lockNote(key) optional element under a field (Settings: scheduled change)
     opts.onChange()    called after every change
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function D() { return window.HDDynasty; }
  function F() { return window.HDFinancialRules; }

  var KEYS = window.HDFinancialRules.KEYS.concat(['hardshipPlayers', 'hardshipGames', 'hardshipDays']);
  var SEGS = ['capType', 'minPayrollEnabled', 'capGrowthMode', 'capGrowthScale', 'revenueSharing', 'taxDistribution', 'minPayrollPenalty', 'tradeSalaryMatch', 'budgets', 'taxEnabled', 'birdRights', 'minException', 'taxMode', 'minSalaryMode', 'partialGuarantees', 'nonGuaranteed', 'playerOptions', 'teamOptions', 'tenDay', 'tenDayOpens', 'hardship'];
  var SELECTS = ['maxSalaryMode', 'maxYears', 'maxYearsOwn', 'maxRaise', 'tenDayDays', 'tenDayMax', 'hardshipMaxSpots', 'hardshipPlayers', 'hardshipGames', 'hardshipDays'];
  var MONEY = ['salaryCap', 'luxuryTax', 'taxBracketSize', 'minSalary', 'maxSalary', 'minPayroll'];

  function m(v) { return Number.isFinite(v) ? String(Math.round(v / 100) / 1e4) : ''; }               // dollars -> "7.5", $48,000 -> "0.048" (to the $100)
  function dec(v, d) { return Number.isFinite(v) ? String(Math.round(v) / d) : ''; }                   // 150 -> "1.5"
  function num(s) { var t = String(s == null ? '' : s).replace(/[$,\s%×x]/gi, ''); return t === '' || isNaN(Number(t)) ? NaN : Number(t); }
  function money(v) { return v == null || !Number.isFinite(v) ? '—' : (v < 0 ? '−' : '') + F().moneyLabel(Math.abs(v)); }

  function build(opts) {
    var Dy = D(), FR = F(), O = FR.OPTIONS, L = FR.LIMITS, HO = Dy.RULE_OPTIONS, P = opts.prefix, nodes = {};
    var r0 = Object.assign({}, Dy.DEFAULT_RULES, opts.rules || {});

    function fid(k) { return P + '-' + k; }
    var GK = ['capGrowthPct', 'capGrowthMin', 'capGrowthMax', 'capGrowthAvg', 'capGrowthSd'];
    function hint(k, text) { return el('p', { class: 'hd-hint', id: fid(k) + '-hint', 'data-fs-hint': k, text: text || '' }); }
    function error(k) { return el('p', { class: 'hd-error', id: fid(k) + '-error', 'data-fs-error': k }); }
    function note(k) { return opts.lockNote ? opts.lockNote(k) : null; }
    function describedBy(k) { return fid(k) + '-hint ' + fid(k) + '-error'; }
    function field(k, label, control, hintText) {
      var f = el('div', { class: 'hd-field gss-field fs-field', 'data-field': k, 'data-fs-field': k }, [
        el('label', { class: 'hd-label', for: fid(k), text: label }), control, hint(k, hintText), error(k), note(k)
      ]);
      nodes[k + 'Field'] = f;
      return f;
    }
    function select(k, label, items, hintText) {
      var s = el('select', { class: 'hd-select', id: fid(k), 'data-fs': k, 'aria-describedby': describedBy(k) },
        items.map(function (it) { return el('option', { value: String(it.value), text: it.label }); }));
      nodes[k] = s;
      return field(k, label, el('div', { class: 'hd-select-wrap' }, [s]), hintText);
    }
    function range(lo, hi, unit, k) {
      var out = [];
      for (var n = lo; n <= hi; n++) out.push({ value: n, label: unit(n) + (n === Dy.DEFAULT_RULES[k] ? ' (default)' : '') });
      return out;
    }
    function seg(k, label, hintText) {
      var o = O[k];
      var f = el('fieldset', { class: 'hd-field nd-fieldset gss-field fs-field', 'data-field': k, 'data-fs-field': k }, [
        el('legend', { class: 'hd-label', text: label }),
        el('div', { class: 'hd-segmented nd-seg-full', id: fid(k) }, Object.keys(o).map(function (v) {
          return el('label', null, [el('input', { type: 'radio', name: fid(k), value: v, 'data-fs': k }), el('span', { text: o[v].label })]);
        })),
        hint(k, hintText), error(k), note(k)
      ]);
      nodes[k + 'Field'] = f;
      return f;
    }
    // a text input with a prefix / suffix ($ … M, … %, × …)
    function input(k, label, pre, post, max, hintText) {
      var i = el('input', { class: 'hd-input fs-num', id: fid(k), type: 'text', inputmode: 'decimal', maxlength: String(max || 7), 'data-fs': k, 'aria-describedby': describedBy(k) });
      nodes[k] = i;
      return field(k, label, el('div', { class: 'nd-money fs-money' + (k === 'taxRates' ? ' is-long' : '') }, [el('span', { 'aria-hidden': 'true', text: pre || '' }), i, el('span', { 'aria-hidden': 'true', text: post || '' })]), hintText);
    }

    nodes.preview = el('input', { class: 'hd-input fs-num', id: fid('preview'), type: 'text', inputmode: 'decimal', maxlength: '7', 'aria-describedby': fid('preview') + '-hint' });
    var previewOut = el('dl', { class: 'sch-dl fs-preview', 'aria-live': 'polite' });
    var problems = el('div', { class: 'sch-problems', 'aria-live': 'polite' });
    var summaryBox = el('div', { class: 'sch-summary fs-summary' });
    var timing = el('p', { class: 'hd-hint sch-timing fs-timing', hidden: true });
    var you = opts.save && window.HDContracts ? window.HDContracts.teamPayroll(opts.save, opts.save.userTeamId) : null;

    var presetItems = Object.keys(FR.PRESETS).map(function (k) { return { value: k, label: FR.PRESETS[k].label }; }).concat([{ value: 'custom', label: 'Custom' }]);
    var sections = [
      el('section', { class: 'hd-panel gs-panel sch-panel fs-panel', 'aria-labelledby': fid('h-cap') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-cap'), text: 'Salary Cap and Payroll' }),
        select('preset', 'Financial Environment', presetItems, ''),
        seg('capType', 'Salary Cap Type'),
        input('salaryCap', 'Salary Cap', '$', 'M', 7),
        seg('minPayrollEnabled', 'Minimum Payroll', 'Off: no minimum, no penalty.'),
        input('minPayroll', 'Minimum Payroll Amount', '$', 'M', 7, 'Checked on each team’s final payroll when the season closes.'),
        seg('minPayrollPenalty', 'Below the Minimum'),
        seg('tradeSalaryMatch', 'Trade Salary Matching', 'For teams over the cap after a trade.'),
        input('tradeMatchPct', 'Incoming Salary Allowed', null, '%', 3, 'Of the salary a team sends out (plus about 0.07% of the cap), 100–200%.'),
        el('div', { class: 'hd-field gss-field fs-field' }, [
          el('label', { class: 'hd-label', for: fid('preview'), text: 'Payroll Preview' }),
          el('div', { class: 'nd-money fs-money' }, [el('span', { 'aria-hidden': 'true', text: '$' }), nodes.preview, el('span', { 'aria-hidden': 'true', text: 'M' })]),
          el('p', { class: 'hd-hint', id: fid('preview') + '-hint', text: you != null ? 'Starts at your current payroll. Try any payroll: nothing changes.' : 'Try any payroll: nothing changes.' }),
          previewOut
        ])
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel fs-panel', 'aria-labelledby': fid('h-tax') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-tax'), text: 'Luxury Tax' }),
        seg('taxEnabled', 'Luxury Tax', 'Off: nobody pays luxury tax.'),
        input('luxuryTax', 'Luxury Tax Threshold', '$', 'M', 7, 'Teams with payroll above this line pay luxury tax. It can equal the cap but not be below it.'),
        seg('taxMode', 'Tax Method'),
        input('taxRate', 'Tax Multiplier', '×', null, 5, 'Tax per $1 over the threshold, 0–10. At ×1.5, $10M over costs $15M.'),
        input('taxBracketSize', 'Bracket Size', '$', 'M', 6, 'Each bracket above the threshold.'),
        input('taxRates', 'Bracket Rates', '×', null, 40, 'Tax per $1 in each bracket, separated by commas (1–8 brackets). Brackets past the list add 0.5 each.')
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel fs-panel fs-wide', 'aria-labelledby': fid('h-sharing') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-sharing'), text: 'Revenue Sharing' }),
        el('div', { class: 'fs-row' }, [
          seg('revenueSharing', 'Revenue Sharing', 'Settled when each season closes.'),
          input('revenueSharePct', 'Share of Local Revenue', null, '%', 3, 'Each team pays this share of its local revenue (tickets, concessions, merchandise, sponsorship, local broadcasting) into a pool split equally among all teams, 10–100%.'),
          seg('taxDistribution', 'Luxury Tax Collected')
        ]),
        el('p', { class: 'hd-hint', text: 'The national broadcast deal and the playoff gate are never shared. Big markets pay in, small markets come out ahead: the league as a whole neither gains nor loses money.' })
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel fs-panel fs-wide', 'aria-labelledby': fid('h-budgets') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-budgets'), text: 'Franchise Budgets' }),
        seg('budgets', 'Franchise Budgets', 'Scouting, facilities and medical budgets in the GM Office. Off: every team runs Standard budgets.'),
        el('p', { class: 'hd-hint', text: 'Budget costs, revenue, expenses and opening cash all scale with the salary cap.' })
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel fs-panel fs-wide', 'aria-labelledby': fid('h-contracts') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-contracts'), text: 'Contract Regulations' }),
        el('p', { class: 'hd-hint', text: 'For contracts signed from now on: deals already signed never change.' }),
        el('div', { class: 'fs-row' }, [
          seg('minSalaryMode', 'Minimum Salary'),
          input('minSalary', 'Minimum Salary Amount', '$', 'M', 6),
          input('minSalaryPct', 'Minimum Salary (Share of Cap)', null, '%', 5),
          select('maxSalaryMode', 'Maximum Salary', Object.keys(O.maxSalaryMode).map(function (k) { return { value: k, label: O.maxSalaryMode[k].label + (k === Dy.DEFAULT_RULES.maxSalaryMode ? ' (default)' : '') }; })),
          input('maxSalaryPct', 'Maximum Salary (Share of Cap)', null, '%', 3),
          input('maxSalary', 'Maximum Salary Amount', '$', 'M', 7)
        ]),
        el('div', { class: 'fs-row' }, [
          select('maxYears', 'Maximum Contract Length', range(L.maxYears.min, L.maxYears.max, function (x) { return x + (x === 1 ? ' season' : ' seasons'); }, 'maxYears'), 'Signing another team’s free agent, and converting a 10-day contract.'),
          select('maxYearsOwn', 'Maximum Length Re-signing Own Players', range(L.maxYearsOwn.min, L.maxYearsOwn.max, function (x) { return x + (x === 1 ? ' season' : ' seasons'); }, 'maxYearsOwn'), 'Re-signing your own free agent (Bird rights) and extensions.'),
          select('maxRaise', 'Annual Raises', range(L.maxRaise.min, L.maxRaise.max, function (x) { return x ? x + '% a season' : 'None (flat salaries)'; }, 'maxRaise'), 'Multi-year deals rise by this much each season. Rookie-scale deals follow the Draft & Lottery settings.')
        ]),
        el('div', { class: 'fs-row' }, [
          seg('partialGuarantees', 'Partially Guaranteed Contracts'),
          seg('nonGuaranteed', 'Non-Guaranteed Contracts'),
          seg('playerOptions', 'Player Options'),
          seg('teamOptions', 'Team Options')
        ]),
        el('p', { class: 'hd-hint', text: 'Fully guaranteed contracts are always allowed (rookie-scale deals and offer sheets are fully guaranteed). Rookie-scale team options follow the Draft & Lottery settings.' })
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel fs-panel fs-wide', 'aria-labelledby': fid('h-exc') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-exc'), text: 'Financial Exceptions' }),
        el('div', { class: 'fs-row', 'data-fs-soft': '' }, [
          seg('birdRights', 'Bird Rights', 'Re-sign and extend your own players over the cap.'),
          seg('minException', 'Minimum-Salary Exception', 'Sign minimum contracts (and 10-day deals) over the cap.')
        ]),
        nodes.capNote = el('p', { class: 'hd-hint', text: '' }),
        el('div', { class: 'fs-row' }, [
          seg('tenDay', '10-Day Contracts'),
          select('tenDayDays', 'Contract Length', range(L.tenDayDays.min, L.tenDayDays.max, function (x) { return x + ' days'; }, 'tenDayDays'), 'Or 3 team games, whichever ends later.'),
          select('tenDayMax', 'Per Player and Team', range(L.tenDayMax.min, L.tenDayMax.max, function (x) { return x + (x === 1 ? ' contract' : ' contracts'); }, 'tenDayMax'), 'Standard 10-day deals with one team in a season; then only a standard contract.'),
          seg('tenDayOpens', 'Signing Window')
        ]),
        el('div', { class: 'fs-row' }, [
          seg('hardship', 'Hardship Exceptions', 'Temporary roster spots for hardship 10-day contracts when enough players are out with injuries or illness. Rest, fatigue and day-to-day knocks don’t count.'),
          select('hardshipPlayers', 'Players Out', range(HO.hardshipPlayers.min, HO.hardshipPlayers.max, function (x) { return x + ' players'; }, 'hardshipPlayers')),
          select('hardshipGames', 'Consecutive Games Missed (each)', range(HO.hardshipGames.min, HO.hardshipGames.max, function (x) { return x + (x === 1 ? ' game' : ' games'); }, 'hardshipGames')),
          select('hardshipDays', 'Still Expected Out (each)', range(HO.hardshipDays.min, HO.hardshipDays.max, function (x) { return x + ' days'; }, 'hardshipDays')),
          select('hardshipMaxSpots', 'Temporary Roster Spots', range(L.hardshipMaxSpots.min, L.hardshipMaxSpots.max, function (x) { return 'Up to ' + x + (x === 1 ? ' spot' : ' spots'); }, 'hardshipMaxSpots'))
        ]),
        el('p', { class: 'hd-hint', text: 'Always on: the rookie scale (draft-night rookie contracts fit under any cap). The game has no mid-level, bi-annual or traded-player exceptions yet.' })
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel fs-panel fs-wide', 'aria-labelledby': fid('h-growth') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-growth'), text: 'Inflation and Financial Growth' }),
        el('div', { class: 'fs-row' }, [
          seg('capGrowthMode', 'Financial Growth Mode'),
          select('inflationPreset', 'Inflation Preset', Object.keys(FR.INFLATION_PRESETS).map(function (k) { return { value: k, label: FR.INFLATION_PRESETS[k].label }; }).concat([{ value: 'custom', label: 'Custom' }]), ''),
          input('capGrowthPct', 'Growth Each Season', null, '%', 6, '−10% to +20%. Applied when each new season starts.')
        ]),
        el('div', { class: 'fs-row', 'data-fs-inflation': '' }, [
          input('capGrowthMin', 'Minimum Annual Inflation', null, '%', 6, 'The lowest rate a season can draw, −10% to +20%. Negative is deflation.'),
          input('capGrowthMax', 'Maximum Annual Inflation', null, '%', 6, 'The highest rate a season can draw, −10% to +20%.'),
          input('capGrowthAvg', 'Average Annual Inflation', null, '%', 6, 'The target rate draws centre on. The range’s bounds can pull the long-run observed average away from it when it isn’t in the middle.'),
          input('capGrowthSd', 'Inflation Standard Deviation', null, '%', 5, 'Controls how much annual inflation varies from the configured average. Higher values produce greater year-to-year financial fluctuations. 0 gives the average every season.')
        ]),
        el('div', { class: 'fs-row' }, [seg('capGrowthScale', 'Related Thresholds')]),
        nodes.growthOut = el('p', { class: 'hd-hint fs-growth', 'aria-live': 'polite', text: '' }),
        nodes.inflationNow = el('dl', { class: 'sch-dl fs-preview', hidden: true }),
        el('div', { class: 'hd-field gss-field fs-field', 'data-fs-field': 'projection' }, [
          el('label', { class: 'hd-label', for: fid('projYears'), text: 'Long-Term Projection' }),
          el('div', { class: 'hd-select-wrap' }, [nodes.projYears = el('select', { class: 'hd-select', id: fid('projYears'), 'aria-describedby': fid('projYears') + '-hint' },
            [5, 10, 20, 25, 50].map(function (n) { return el('option', { value: String(n), text: 'After ' + n + ' seasons' }); }))]),
          nodes.projHint = el('p', { class: 'hd-hint', id: fid('projYears') + '-hint', text: '' }),
          nodes.projOut = el('dl', { class: 'sch-dl fs-preview', 'aria-live': 'polite' })
        ]),
        el('p', { class: 'hd-hint', text: 'One league-wide rate a season, set when the new season starts and before the draft’s rookie contracts and free agency. It compounds: each season grows from the last. Contracts already signed never change, and neither do past seasons, career earnings or team cash. Maximums and minimums set as a share of the cap, the rookie scale, ticket prices, revenue, expenses and budgets follow the cap. Turning growth off keeps today’s amounts. Revenue-based growth isn’t available: the league’s revenue is itself scaled to the cap.' })
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel fs-panel fs-wide', 'aria-labelledby': fid('h-summary') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-summary'), text: 'Financial Summary' }),
        problems, summaryBox, timing
      ])
    ];

    function radio(k) { var x = null; sections.forEach(function (sec) { var i = sec.querySelector('input[name="' + fid(k) + '"]:checked'); if (i) x = i.value; }); return x; }
    function setRadio(k, v) { sections.forEach(function (sec) { sec.querySelectorAll('input[name="' + fid(k) + '"]').forEach(function (i) { i.checked = i.value === String(v); }); }); }

    function values() {
      var v = {};
      MONEY.forEach(function (k) { v[k + 'M'] = nodes[k].value; });
      SEGS.forEach(function (k) { v[k] = radio(k); });
      SELECTS.forEach(function (k) { v[k] = k === 'maxSalaryMode' ? nodes[k].value : Number(nodes[k].value); });
      var tr = num(nodes.taxRate.value), mp = num(nodes.minSalaryPct.value), xp = num(nodes.maxSalaryPct.value), tm = num(nodes.tradeMatchPct.value);
      GK.forEach(function (k) { var g = num(String(nodes[k].value).replace('−', '-')); v[k] = isNaN(g) ? nodes[k].value : Math.round(g * 100); });
      v.tradeMatchPct = isNaN(tm) ? nodes.tradeMatchPct.value : tm;
      var rs = num(nodes.revenueSharePct.value); v.revenueSharePct = isNaN(rs) ? nodes.revenueSharePct.value : rs;
      v.taxRate = isNaN(tr) ? nodes.taxRate.value : Math.round(tr * 100);
      v.minSalaryPct = isNaN(mp) ? nodes.minSalaryPct.value : Math.round(mp * 100);
      v.maxSalaryPct = isNaN(xp) ? nodes.maxSalaryPct.value : xp;
      var rates = String(nodes.taxRates.value).split(',').map(function (s) { return num(s); });
      v.taxRates = rates.some(isNaN) ? 'x' : rates.map(function (x) { return Math.round(x * 100); }).join(',');
      return v;
    }
    function set(r) {
      var x = Object.assign({}, Dy.DEFAULT_RULES, r || {});
      MONEY.forEach(function (k) { nodes[k].value = m(x[k]); });
      SEGS.forEach(function (k) { setRadio(k, x[k]); });
      SELECTS.forEach(function (k) { nodes[k].value = String(x[k]); });
      nodes.preset.value = FR.presetOf(x);
      nodes.taxRate.value = dec(x.taxRate, 100);
      nodes.minSalaryPct.value = dec(x.minSalaryPct, 100);
      nodes.maxSalaryPct.value = String(x.maxSalaryPct);
      nodes.tradeMatchPct.value = String(x.tradeMatchPct);
      nodes.revenueSharePct.value = String(x.revenueSharePct);
      GK.forEach(function (k) { nodes[k].value = dec(x[k], 100); });
      nodes.taxRates.value = FR.parseRates(x.taxRates).map(function (h) { return dec(h, 100); }).join(', ');
      if (!nodes.preview.value) nodes.preview.value = m(you != null ? you : x.salaryCap);
      refresh();
    }

    /* --- refresh ----------------------------------------------------------------------------------- */

    function show(node, on) { if (node) node.hidden = !on; }
    function hintOf0(k, text) { var p = sections.map(function (s) { return s.querySelector('[data-fs-hint="' + k + '"]'); }).filter(Boolean)[0]; if (p) p.textContent = text; }
    function row(term, value) { return el('div', { class: 'sch-pair' }, [el('dt', { text: term }), el('dd', null, [el('span', { text: value })])]); }
    var last = null;
    function refresh() {
      var raw = values(), check = Dy.validateRules(Object.assign({}, Dy.DEFAULT_RULES, raw, opts.rosterSize ? { rosterSize: opts.rosterSize() } : {})), v = check.values;
      var flat = raw.taxMode === 'flat', fixedMin = raw.minSalaryMode === 'fixed', mx = nodes.maxSalaryMode.value;
      var softCap = raw.capType === 'soft', taxOn = raw.taxEnabled !== 'off';
      show(nodes.taxModeField, taxOn); show(nodes.luxuryTaxField, taxOn);
      show(nodes.taxRateField, taxOn && flat); show(nodes.taxBracketSizeField, taxOn && !flat); show(nodes.taxRatesField, taxOn && !flat);
      show(nodes.tradeSalaryMatchField, softCap); show(nodes.tradeMatchPctField, softCap && raw.tradeSalaryMatch === 'on');
      var floorOn = raw.minPayrollEnabled !== 'off', gm = raw.capGrowthMode;
      show(nodes.minPayrollField, floorOn); show(nodes.minPayrollPenaltyField, floorOn);
      show(nodes.revenueSharePctField, raw.revenueSharing !== 'off'); show(nodes.taxDistributionField, taxOn);
      show(nodes.capGrowthPctField, gm === 'fixed'); show(nodes.capGrowthScaleField, gm !== 'none');
      sections.forEach(function (sec) { sec.querySelectorAll('[data-fs-inflation]').forEach(function (n) { n.hidden = gm !== 'random'; }); });
      show(nodes.inflationPresetField, gm !== 'fixed');
      sections.forEach(function (sec) { sec.querySelectorAll('[data-fs-soft]').forEach(function (n) { n.hidden = !softCap; }); });
      nodes.capNote.textContent = softCap ? '' : raw.capType === 'hard' ? 'Hard cap: Bird rights and the minimum exception don’t apply. Every deal must fit under the cap.' : 'No cap: there’s no cap to be over, so Bird rights and the minimum exception aren’t needed.';
      nodes.capNote.hidden = softCap;
      var capLabel = nodes.salaryCapField && nodes.salaryCapField.querySelector('label');
      if (capLabel) capLabel.textContent = raw.capType === 'none' ? 'Salary Reference' : 'Salary Cap';
      hintOf0('salaryCap', raw.capType === 'none' ? 'No cap limits signings or trades. This amount still sets maximums and minimums as a share of the cap, the rookie scale and the league’s finances.' : '');
      show(nodes.minSalaryField, fixedMin); show(nodes.minSalaryPctField, !fixedMin);
      show(nodes.maxSalaryPctField, mx === 'pct' || mx === 'tiers'); show(nodes.maxSalaryField, mx === 'fixed');
      var ten = raw.tenDay === 'on', hs = ten && raw.hardship === 'on';
      ['tenDayDaysField', 'tenDayMaxField', 'tenDayOpensField'].forEach(function (k) { show(nodes[k], ten); });
      show(nodes.hardshipField, ten);
      ['hardshipPlayersField', 'hardshipGamesField', 'hardshipDaysField', 'hardshipMaxSpotsField'].forEach(function (k) { show(nodes[k], hs); });
      // hints from the options, then the computed ones
      sections.forEach(function (sec) {
        sec.querySelectorAll('[data-fs-hint]').forEach(function (p) {
          var k = p.getAttribute('data-fs-hint'), o = O[k];
          if (o && o[raw[k]] && o[raw[k]].detail) p.textContent = o[raw[k]].detail;
        });
      });
      var errs = {};
      Object.keys(check.errors).forEach(function (k) { if (KEYS.indexOf(k) !== -1) errs[k] = check.errors[k]; });
      var ok = !Object.keys(errs).length;
      function hintOf(k, text) { var p = sections.map(function (s) { return s.querySelector('[data-fs-hint="' + k + '"]'); }).filter(Boolean)[0]; if (p) p.textContent = text; }
      hintOf('minSalary', ok ? 'For a player with no experience. Veterans’ minimums rise with experience, up to ' + money(FR.minimumFor(v, 10, v.salaryCap)) + ' at 10+ seasons.' : 'For a player with no experience; veterans’ minimums rise with experience.');
      hintOf('minSalaryPct', ok ? money(FR.minimumFor(v, 0, v.salaryCap)) + ' at this cap for a player with no experience, up to ' + money(FR.minimumFor(v, 10, v.salaryCap)) + ' at 10+ seasons. Moves with the cap.' : 'Moves with the cap; veterans’ minimums rise with experience.');
      hintOf('maxSalaryMode', ok ? (mx === 'none' ? 'No individual maximum: a contract still can’t pay more than the whole cap (' + money(v.salaryCap) + ') in a season.'
        : mx === 'tiers' ? money(FR.maximumFor(v, 0, v.salaryCap)) + ' (0–6 seasons), ' + money(FR.maximumFor(v, 7, v.salaryCap)) + ' (7–9), ' + money(FR.maximumFor(v, 10, v.salaryCap)) + ' (10+). The share is for 10+ seasons; 5 and 10 points less below that.'
        : 'First-year salary of ' + money(FR.maximumFor(v, 0, v.salaryCap)) + ' for every player.') : '');
      // payroll preview (nothing changes)
      previewOut.textContent = '';
      var pv = num(nodes.preview.value);
      if (ok && !isNaN(pv) && pv >= 0) {
        var pr = FR.preview(v, Math.round(pv * 1e6));
        if (v.capType !== 'none') previewOut.appendChild(row(pr.capSpace >= 0 ? 'Cap space' : v.capType === 'hard' ? 'Over the hard cap' : 'Over the cap', money(Math.abs(pr.capSpace))));
        if (v.taxEnabled === 'on') {
          previewOut.appendChild(row(pr.overTax ? 'Over the tax line' : 'Under the tax line', money(pr.overTax ? pr.overTax : v.luxuryTax - pr.payroll)));
          previewOut.appendChild(row('Luxury tax bill', pr.tax ? money(pr.tax) : 'None'));
        } else previewOut.appendChild(row('Luxury tax bill', 'None (no luxury tax)'));
        if (v.minPayrollEnabled === 'off') previewOut.appendChild(row('Minimum payroll', 'None'));
        else previewOut.appendChild(row('Minimum payroll', pr.floorShortfall ? money(pr.floorShortfall) + ' short' + (pr.penalty ? ': ' + money(pr.penalty) + ' penalty' : ' (warning only)') : 'Met'));
      } else previewOut.appendChild(row('Luxury tax bill', '—'));
      // the financial environment this matches, and next season's cap under the growth rule
      if (document.activeElement !== nodes.preset) nodes.preset.value = ok ? FR.presetOf(v) : 'custom';
      hintOf('preset', nodes.preset.value === 'custom' ? 'Your own values. Pick an environment to fill in every financial setting at once.' : FR.PRESETS[nodes.preset.value].detail);
      nodes.growthOut.textContent = !ok || v.capGrowthMode === 'none' ? '' : v.capGrowthMode === 'fixed'
        ? 'Next season’s cap at this rate: ' + money(FR.grow(v, v.capGrowthPct).values.salaryCap || v.salaryCap) + ' (from ' + money(v.salaryCap) + ').'
        : 'Next season’s cap: between ' + money(FR.grow(v, v.capGrowthMin).values.salaryCap || v.salaryCap) + ' and ' + money(FR.grow(v, v.capGrowthMax).values.salaryCap || v.salaryCap) + ', most likely near ' + money(FR.grow(v, FR.expectedRate(v)).values.salaryCap || v.salaryCap) + ' (from ' + money(v.salaryCap) + '). The actual rate isn’t known until it’s drawn.';
      nodes.growthOut.hidden = !nodes.growthOut.textContent;
      if (document.activeElement !== nodes.inflationPreset) nodes.inflationPreset.value = ok ? FR.inflationPresetOf(v) : 'custom';
      hintOf('inflationPreset', nodes.inflationPreset.value === 'custom' ? 'Your own inflation settings.' : FR.INFLATION_PRESETS[nodes.inflationPreset.value].detail + ' Fictional economies, not real history; adjust any value after choosing one.');
      // Settings: the official rates so far (HDFranchiseFinance.inflationStatus)
      nodes.inflationNow.textContent = '';
      var FFi = window.HDFranchiseFinance, st = opts.save && FFi && FFi.inflationStatus ? FFi.inflationStatus(opts.save) : null;
      if (st) {
        nodes.inflationNow.appendChild(row('This season’s rate', st.current == null ? 'None (no growth applied)' : FR.signedPct(st.current)));
        nodes.inflationNow.appendChild(row('Last season’s rate', st.previous == null ? 'None' : FR.signedPct(st.previous)));
        nodes.inflationNow.appendChild(row('Growth since the league began', FR.signedPct(Math.round((st.index - 1) * 10000)) + ' (index ' + st.index.toFixed(3) + ')'));
      }
      nodes.inflationNow.hidden = !st;
      // the projection: an estimate at the expected rate (no future draw is revealed; nothing changes)
      nodes.projOut.textContent = '';
      var pf = nodes.projYears.closest('[data-fs-field]');
      if (pf) pf.hidden = !ok || v.capGrowthMode === 'none';
      if (ok && v.capGrowthMode !== 'none') {
        var pj = FR.project(v, Number(nodes.projYears.value));
        nodes.projHint.textContent = 'An estimate at ' + FR.signedPct(pj.rate) + ' every season (' + (v.capGrowthMode === 'fixed' ? 'the fixed rate' : 'the average rate') + '), from today’s values: not a forecast of the actual draws.' + (pj.limit ? ' Growth stops at a money rule’s limit after about ' + pj.limit + ' seasons.' : '');
        nodes.projOut.appendChild(row(v.capType === 'none' ? 'Salary reference' : 'Salary cap', money(pj.salaryCap)));
        nodes.projOut.appendChild(row('Minimum payroll', pj.minPayroll == null ? 'None' : money(pj.minPayroll)));
        nodes.projOut.appendChild(row('Luxury tax threshold', v.taxEnabled === 'on' ? money(pj.luxuryTax) : 'No luxury tax'));
        nodes.projOut.appendChild(row('Minimum salary', money(pj.minSalary)));
        nodes.projOut.appendChild(row('Maximum salary', pj.maxSalary == null ? 'No maximum' : money(pj.maxSalary)));
      }
      // problems and summary
      problems.textContent = '';
      Object.keys(errs).forEach(function (k) { problems.appendChild(el('p', { class: 'sch-problem is-error' }, [dom.icon('alert'), el('span', { text: errs[k] })])); });
      var warns = ok ? FR.warnings(v, opts.rosterSize ? opts.rosterSize() : v.rosterSize) : [];
      // Settings: teams already over a new hard cap (or a lower cap) keep their contracts (the transition)
      if (ok && opts.save && window.HDContracts && v.capType !== 'none') {
        var cur = opts.save.league.rules, over = opts.save.teams.filter(function (t) { return window.HDContracts.teamPayroll(opts.save, t.id) > v.salaryCap; }).length;
        if (over && (v.capType !== cur.capType || v.salaryCap < cur.salaryCap)) warns.push(over + (over === 1 ? ' team’s payroll is' : ' teams’ payrolls are') + ' over ' + money(v.salaryCap) + ' now. Nobody is released and no contract changes: ' +
          (v.capType === 'hard' ? 'under a hard cap they can only shed salary (and sign draft-night rookies) until they’re back under it.' : 'they stay over the cap and use the soft-cap exceptions until their payroll comes down.'));
      }
      warns.forEach(function (t) { problems.appendChild(el('p', { class: 'sch-problem is-warning' }, [dom.icon('alert'), el('span', { text: t })])); });
      summaryBox.textContent = '';
      if (ok) {
        var dl = el('dl', { class: 'sch-dl' });
        FR.summary(v).forEach(function (r) { dl.appendChild(row(r.label, r.value)); });
        summaryBox.appendChild(dl);
      } else summaryBox.appendChild(el('p', { class: 'hd-hint', text: 'Fix the problems above to see the summary.' }));
      var t = opts.timing ? opts.timing() : '';
      timing.textContent = t || ''; timing.hidden = !t;
      last = { errors: errs };
      if (opts.onChange) opts.onChange();
      return last;
    }

    function showErrors(errors) {
      sections.forEach(function (sec) {
        sec.querySelectorAll('[data-fs-error]').forEach(function (p) {
          var k = p.getAttribute('data-fs-error');
          p.textContent = errors[k] || '';
          var inp = nodes[k] || sec.querySelector('#' + fid(k) + ' input');
          if (inp) inp.setAttribute('aria-invalid', errors[k] ? 'true' : 'false');
        });
      });
    }

    nodes.preset.addEventListener('change', function () {
      var p = FR.PRESETS[nodes.preset.value];
      if (!p) { refresh(); return; }
      var keep = {}, cur = values();
      ['hardshipPlayers', 'hardshipGames', 'hardshipDays'].forEach(function (k) { keep[k] = Number(nodes[k].value); });
      FR.GROWTH.forEach(function (k) { if (cur[k] !== undefined && cur[k] !== null && !(typeof cur[k] === 'string' && !cur[k])) keep[k] = cur[k]; });
      nodes.preview.value = '';
      set(Object.assign({}, p.values, keep));
    });
    nodes.inflationPreset.addEventListener('change', function () {
      var p = FR.INFLATION_PRESETS[nodes.inflationPreset.value];
      if (!p) { refresh(); return; }
      setRadio('capGrowthMode', p.values.capGrowthMode);
      ['capGrowthMin', 'capGrowthMax', 'capGrowthAvg', 'capGrowthSd'].forEach(function (k) { nodes[k].value = dec(p.values[k], 100); });
      refresh();
    });
    sections.forEach(function (sec) {
      sec.addEventListener('change', function (e) { if (e.target !== nodes.preset && e.target !== nodes.inflationPreset) refresh(); });
      sec.addEventListener('input', function (e) { if (e.target.tagName === 'INPUT' && e.target.type === 'text') refresh(); });
    });
    set(r0);

    return { sections: sections, values: values, set: set, refresh: refresh, showErrors: showErrors, result: function () { return last; },
      focusError: function () { var x = sections.map(function (s) { return s.querySelector('[aria-invalid="true"]'); }).filter(Boolean)[0]; if (x) x.focus(); return !!x; } };
  }

  window.HDFinancialSettingsUI = { build: build, KEYS: KEYS,
    DEFAULT_TEXT: 'Financial defaults filled in: a $150M soft cap, a $95M minimum payroll, a $168M luxury tax line taxed at ×1.5, 125% trade salary matching, franchise budgets on, a $1.2M minimum salary, a maximum of 35% of the cap, contracts up to 5 seasons with 5% raises, no annual cap growth or inflation, revenue sharing at 50% with the luxury tax going to non-taxpayers, and every contract type and exception on.' };
})();
