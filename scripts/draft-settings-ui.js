/* ==========================================================================
   HOOPS DYNASTY — Draft & Lottery settings (shared by Settings › Draft &
   Lottery and New Dynasty › League Rules). Rendering only: the rules are
   validated by HDDynasty.validateRules (HDDraftRules.validate), the league
   fit by HDDraftRules.problem, and the odds, eligible teams, class size and
   summary come from HDDraftRules — the same arithmetic the draft uses.

   Sections: Draft Structure (draft on/off, rounds), Draft Lottery (on/off,
   format, eligibility, picks drawn, the custom odds table with Normalize /
   Restore Default / Equalize, and the live odds preview), Prospect Generation
   (ages, class size, quality), Draft Pick Trading (trading, future drafts,
   Stepien Rule), Rookie Contracts (scale) and Draft Summary. Settings whose
   parent is off are hidden. Nothing is saved by adjusting a field.

   The preview never shows a lottery result: with a dynasty it names the
   lottery teams in their pre-lottery order (projected from the standings
   until the field is set, labeled as such); otherwise positions only.

   HDDraftSettingsUI.build(opts) -> { sections: [Element], values(), set(rules), refresh() -> { errors },
                                     showErrors(errors), focusError() }
     opts.prefix        unique id prefix
     opts.rules         initial rule values
     opts.teams()       the league's teams (size, playoff structure)
     opts.allRules()    every rule in the form now (live playoff format for the lottery field)
     opts.save          Settings: the dynasty (team names, standings); omitted in New Dynasty
     opts.timing()      optional text: when changes take effect
     opts.lockNote(key) optional element under a field (Settings: scheduled change)
     opts.onChange()    called after every change
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function D() { return window.HDDynasty; }
  function R() { return window.HDDraftRules; }

  var KEYS = window.HDDraftRules.KEYS.concat(['tradePickYears']);
  function pct(p) { return p == null ? '—' : p >= 0.9995 ? '100%' : p < 0.0005 && p > 0 ? '<0.1%' : (Math.round(p * 1000) / 10) + '%'; }

  function build(opts) {
    var Dy = D(), DR = R(), O = Dy.RULE_OPTIONS, P = opts.prefix, nodes = {};
    var r0 = Object.assign({}, Dy.DEFAULT_RULES, opts.rules || {});
    var odds = null, touched = false, storedOdds = r0.lotteryOdds || '';

    function fid(k) { return P + '-' + k; }
    function hint(k, text) { return el('p', { class: 'hd-hint', id: fid(k) + '-hint', 'data-ds-hint': k, text: text || '' }); }
    function error(k) { return el('p', { class: 'hd-error', id: fid(k) + '-error', 'data-ds-error': k }); }
    function note(k) { return opts.lockNote ? opts.lockNote(k) : null; }
    function select(k, items, value) {
      var s = el('select', { class: 'hd-select', id: fid(k), 'data-ds': k, 'aria-describedby': fid(k) + '-hint ' + fid(k) + '-error' },
        items.map(function (it) { return el('option', { value: String(it.value), text: it.label, selected: String(it.value) === String(value) }); }));
      nodes[k] = s;
      return el('div', { class: 'hd-select-wrap' }, [s]);
    }
    function field(k, label, control, hintText) {
      var f = el('div', { class: 'hd-field gss-field ds-field', 'data-field': k, 'data-ds-field': k }, [
        el('label', { class: 'hd-label', for: fid(k), text: label }), control, hint(k, hintText), error(k), note(k)
      ]);
      nodes[k + 'Field'] = f;
      return f;
    }
    function seg(k, label, value, choices) {
      var name = fid(k), o = choices || DR.OPTIONS[k];
      var f = el('fieldset', { class: 'hd-field nd-fieldset gss-field ds-field', 'data-field': k, 'data-ds-field': k }, [
        el('legend', { class: 'hd-label', text: label }),
        el('div', { class: 'hd-segmented nd-seg-full', id: fid(k) }, Object.keys(o).map(function (v) {
          return el('label', null, [el('input', { type: 'radio', name: name, value: v, checked: v === String(value), 'data-ds': k }), el('span', { text: o[v].label })]);
        })),
        hint(k), error(k), note(k)
      ]);
      nodes[k + 'Field'] = f;
      return f;
    }
    function range(lo, hi, unit, def, k) {
      var out = [];
      for (var n = lo; n <= hi; n++) out.push({ value: n, label: unit(n) + (n === def ? ' (default)' : '') });
      return out;
    }
    function radio(k) { var x = null; sections.forEach(function (sec) { var i = sec.querySelector('input[name="' + fid(k) + '"]:checked'); if (i) x = i.value; }); return x; }
    function setRadio(k, v) { sections.forEach(function (sec) { sec.querySelectorAll('input[name="' + fid(k) + '"]').forEach(function (i) { i.checked = i.value === String(v); }); }); }
    function n() { return (opts.teams() || []).length; }

    nodes.lotteryBottom = el('input', { class: 'hd-input ds-num', type: 'text', inputmode: 'numeric', maxlength: '2', id: fid('lotteryBottom'), value: String(r0.lotteryBottom), 'data-ds': 'lotteryBottom',
      'aria-describedby': fid('lotteryBottom') + '-hint ' + fid('lotteryBottom') + '-error' });
    nodes.draftClassCustom = el('input', { class: 'hd-input ds-num', type: 'text', inputmode: 'numeric', maxlength: '3', id: fid('draftClassCustom'), value: String(r0.draftClassCustom), 'data-ds': 'draftClassCustom',
      'aria-describedby': fid('draftClassCustom') + '-hint ' + fid('draftClassCustom') + '-error' });
    var drawsWrap = el('div', { class: 'hd-select-wrap' });
    var oddsBox = el('div', { class: 'ds-odds', id: fid('lotteryOdds') });
    var previewBox = el('div', { class: 'ds-preview' });
    var problems = el('div', { class: 'sch-problems', 'aria-live': 'polite' });
    var summaryBox = el('div', { class: 'sch-summary ds-summary' });
    var timing = el('p', { class: 'hd-hint sch-timing ds-timing', hidden: true });

    var custom = el('div', { class: 'ds-custom' }, [
      el('h4', { class: 'ds-sub', text: 'Custom Lottery Odds' }),
      el('p', { class: 'hd-hint', text: 'Enter each lottery position’s chance at the first overall pick (worst record first). They must total exactly 100%. Each later draw picks one of the remaining teams in proportion to these same odds, so a team that has won a pick drops out and its share is spread over the rest. A team’s chance of landing any drawn pick is higher than its first-pick odds.' }),
      el('div', { class: 'ds-odds-actions' }, [
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-ds-odds': 'normalize', text: 'Normalize Odds' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-ds-odds': 'default', text: 'Restore Default Odds' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-ds-odds': 'equal', text: 'Equalize Odds' })
      ]),
      el('p', { class: 'ds-odds-total', 'data-ds-total': '', 'aria-live': 'polite' }),
      oddsBox, error('lotteryOdds'), note('lotteryOdds')
    ]);
    nodes.custom = custom;


    var sections = [
      el('section', { class: 'hd-panel gs-panel sch-panel ds-panel', 'aria-labelledby': fid('h-structure') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-structure'), text: 'Draft Structure' }),
        seg('draftEnabled', 'Rookie Draft', r0.draftEnabled),
        field('draftRounds', 'Draft Rounds', select('draftRounds', range(O.draftRounds.min, O.draftRounds.max, function (x) { return x + (x === 1 ? ' round' : ' rounds'); }, Dy.DEFAULT_RULES.draftRounds), r0.draftRounds))
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel ds-panel ds-wide', 'aria-labelledby': fid('h-lottery'), 'data-ds-needs': 'draft' }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-lottery'), text: 'Draft Lottery' }),
        el('div', { class: 'ds-row' }, [
          seg('lotteryEnabled', 'Draft Lottery', r0.lotteryEnabled),
          field('lotteryFormat', 'Lottery Format', select('lotteryFormat', Object.keys(DR.OPTIONS.lotteryFormat).map(function (k) { return { value: k, label: DR.OPTIONS.lotteryFormat[k].label + (k === Dy.DEFAULT_RULES.lotteryFormat ? ' (default)' : '') }; }), r0.lotteryFormat)),
          field('lotteryEligibility', 'Lottery Eligibility', select('lotteryEligibility', Object.keys(DR.OPTIONS.lotteryEligibility).map(function (k) { return { value: k, label: DR.OPTIONS.lotteryEligibility[k].label + (k === Dy.DEFAULT_RULES.lotteryEligibility ? ' (default)' : '') }; }), r0.lotteryEligibility)),
          field('lotteryBottom', 'Bottom Teams', el('span', { class: 'ds-num-wrap' }, [nodes.lotteryBottom])),
          (function () { var f = field('lotteryDraws', 'Lottery Picks Drawn', drawsWrap); return f; })()
        ]),
        custom,
        el('div', { class: 'ds-preview-wrap', 'data-ds-preview': '' }, [el('h4', { class: 'ds-sub', text: 'Lottery Odds Preview' }), previewBox])
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel ds-panel', 'aria-labelledby': fid('h-gen') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-gen'), text: 'Prospect Generation' }),
        el('p', { class: 'hd-hint', text: 'Applies to the next class generated; a class already revealed never changes. Prospects follow Personnel & Generation (gender, names, portraits, heights) like every generated player.' }),
        field('draftMinAge', 'Minimum Draft Age', select('draftMinAge', range(O.draftMinAge.min, O.draftMinAge.max, function (x) { return 'Age ' + x; }, Dy.DEFAULT_RULES.draftMinAge), r0.draftMinAge), 'Age on opening day of the rookie season.'),
        field('draftMaxAge', 'Maximum Prospect Age', select('draftMaxAge', range(O.draftMaxAge.min, O.draftMaxAge.max, function (x) { return 'Age ' + x; }, Dy.DEFAULT_RULES.draftMaxAge), r0.draftMaxAge), 'The oldest age of ordinarily generated prospects. Older free agents stay in the league.'),
        seg('draftClassSize', 'Draft Class Size', r0.draftClassSize),
        field('draftClassCustom', 'Prospects per Class', el('span', { class: 'ds-num-wrap' }, [nodes.draftClassCustom])),
        field('draftQuality', 'Draft Class Quality', select('draftQuality', Object.keys(DR.OPTIONS.draftQuality).map(function (k) { return { value: k, label: DR.OPTIONS.draftQuality[k].label + (k === Dy.DEFAULT_RULES.draftQuality ? ' (default)' : '') }; }), r0.draftQuality))
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel ds-panel', 'aria-labelledby': fid('h-trading'), 'data-ds-needs': 'draft' }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-trading'), text: 'Draft Pick Trading' }),
        seg('pickTrading', 'Draft Pick Trading', r0.pickTrading),
        field('tradePickYears', 'Future Tradable Drafts', select('tradePickYears', range(O.tradePickYears.min, O.tradePickYears.max, function (x) { return x + ' drafts'; }, Dy.DEFAULT_RULES.tradePickYears), r0.tradePickYears), 'Counted from the next draft still to be held. Picks already traded keep their owner if you shorten it.'),
        seg('pickProtections', 'Pick Protections', r0.pickProtections),
        seg('pickSwaps', 'Pick Swaps', r0.pickSwaps),
        seg('stepienRule', 'Stepien Rule', r0.stepienRule)
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel ds-panel', 'aria-labelledby': fid('h-rookie'), 'data-ds-needs': 'draft' }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-rookie'), text: 'Rookie Contracts' }),
        seg('rookieScale', 'Rookie Salary Scale', r0.rookieScale),
        field('rookieYears', 'First-Round Contract Length', select('rookieYears', range(O.rookieYears.min, O.rookieYears.max, function (x) { return x + ' seasons'; }, Dy.DEFAULT_RULES.rookieYears), r0.rookieYears)),
        field('rookieOptionYears', 'Team-Option Seasons', select('rookieOptionYears', range(O.rookieOptionYears.min, O.rookieOptionYears.max, function (x) { return x === 0 ? 'None' : x + (x === 1 ? ' season' : ' seasons'); }, Dy.DEFAULT_RULES.rookieOptionYears), r0.rookieOptionYears), 'The last seasons of a first-round deal; the team decides a year ahead.'),
        field('laterRoundYears', 'Later-Round Contract Length', select('laterRoundYears', range(O.laterRoundYears.min, O.laterRoundYears.max, function (x) { return x + (x === 1 ? ' season' : ' seasons'); }, Dy.DEFAULT_RULES.laterRoundYears), r0.laterRoundYears), 'A minimum-salary deal; only the first season is guaranteed.'),
        el('p', { class: 'hd-hint', 'data-ds-scale': '' })
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel ds-panel ds-wide', 'aria-labelledby': fid('h-sum') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-sum'), text: 'Draft Summary' }),
        problems, summaryBox, timing
      ])
    ];

    /* --- values ------------------------------------------------------------------------------------ */

    function lotteryTeams(v) {
      var all = Object.assign({}, opts.allRules ? opts.allRules() : {}, v);
      return DR.eligibleCount(all, opts.teams() || [], n());
    }
    function oddsValue() {
      if (!odds) return storedOdds;
      return touched ? DR.oddsString(odds) : storedOdds;
    }
    function values() {
      var v = {};
      ['draftRounds', 'lotteryFormat', 'lotteryEligibility', 'draftMinAge', 'draftMaxAge', 'draftQuality', 'tradePickYears', 'rookieYears', 'rookieOptionYears', 'laterRoundYears'].forEach(function (k) { v[k] = nodes[k].value; });
      ['draftEnabled', 'lotteryEnabled', 'draftClassSize', 'pickTrading', 'pickProtections', 'pickSwaps', 'stepienRule', 'rookieScale'].forEach(function (k) { v[k] = radio(k); });
      v.lotteryBottom = nodes.lotteryBottom.value;
      v.draftClassCustom = nodes.draftClassCustom.value;
      v.lotteryDraws = nodes.lotteryDraws ? nodes.lotteryDraws.value : r0.lotteryDraws;
      v.lotteryOdds = oddsValue();
      return v;
    }
    function set(r) {
      var x = Object.assign({}, Dy.DEFAULT_RULES, r || {});
      ['draftRounds', 'lotteryFormat', 'lotteryEligibility', 'draftMinAge', 'draftMaxAge', 'draftQuality', 'tradePickYears', 'rookieYears', 'rookieOptionYears', 'laterRoundYears'].forEach(function (k) { nodes[k].value = String(x[k]); });
      ['draftEnabled', 'lotteryEnabled', 'draftClassSize', 'pickTrading', 'pickProtections', 'pickSwaps', 'stepienRule', 'rookieScale'].forEach(function (k) { setRadio(k, x[k]); });
      nodes.lotteryBottom.value = String(x.lotteryBottom);
      nodes.draftClassCustom.value = String(x.draftClassCustom);
      storedOdds = x.lotteryOdds || ''; touched = false; odds = null;
      renderDraws(Number(x.lotteryDraws));
      refresh();
    }

    function renderDraws(value) {
      var L = Math.max(1, lotteryTeams(values ? partial() : {})), items = [];
      var hi = Math.max(L, Number.isInteger(value) ? value : 1);
      for (var k = 1; k <= Math.min(hi, O.lotteryDraws.max); k++) items.push({ value: k, label: k + (k === 1 ? ' pick' : ' picks') + (k === Dy.DEFAULT_RULES.lotteryDraws ? ' (default)' : '') + (k > L ? ' — more than the lottery teams' : '') });
      drawsWrap.textContent = '';
      drawsWrap.appendChild(select('lotteryDraws', items, value));
    }
    // the form's values before the draws select exists
    function partial() {
      return { lotteryEligibility: nodes.lotteryEligibility.value, lotteryBottom: Number(nodes.lotteryBottom.value) || r0.lotteryBottom, lotteryEnabled: radio('lotteryEnabled') || r0.lotteryEnabled,
        lotteryFormat: nodes.lotteryFormat.value, draftEnabled: radio('draftEnabled') || r0.draftEnabled };
    }

    /* --- odds table and preview -------------------------------------------------------------------- */

    function syncOdds(L) {
      if (!odds) odds = DR.resample(DR.parseOdds(storedOdds), L);
      else if (odds.length !== L) odds = DR.resample(odds, L);
    }
    function renderOddsTable(L, table) {
      oddsBox.textContent = '';
      var head = el('tr', null, ['Position', 'First-pick odds', 'Top 3', 'Top 4'].map(function (t) { return el('th', { scope: 'col', text: t }); }));
      var body = el('tbody');
      odds.forEach(function (p, i) {
        var top3 = table ? table.slots[i].slice(0, 3).reduce(function (a, b) { return a + b; }, 0) : null, top4 = table ? table.slots[i].slice(0, 4).reduce(function (a, b) { return a + b; }, 0) : null;
        var inp = el('input', { class: 'hd-input ds-odds-input', type: 'text', inputmode: 'decimal', maxlength: '5', value: String(p), id: fid('odds-' + (i + 1)), 'data-ds-odd': String(i),
          'aria-label': 'Lottery position ' + (i + 1) + ': first-pick odds (percent)', 'aria-describedby': fid('lotteryOdds') + '-error' });
        body.appendChild(el('tr', null, [
          el('th', { scope: 'row', text: String(i + 1) }),
          el('td', null, [el('span', { class: 'ds-num-wrap' }, [inp, el('span', { class: 'ps-pct', 'aria-hidden': 'true', text: '%' })])]),
          el('td', { text: pct(top3) }), el('td', { text: pct(top4) })
        ]));
      });
      oddsBox.appendChild(el('div', { class: 'ds-table-scroll' }, [el('table', { class: 'ds-table' }, [el('thead', null, [head]), body])]));
    }
    function oddsTotal() { return odds.reduce(function (s, x) { return s + Math.round((isFinite(x) ? x : 0) * 10); }, 0) / 10; }

    // pre-lottery order for the form's rules: names only with a dynasty whose lottery isn't held yet
    function field_(v, L) {
      var s = opts.save, Dr = window.HDDraft;
      if (!s || !Dr || !s.draft) return null;
      var y = Dr.yearRec(s);
      if (!y || y.lottery || y.order || y.status !== 'scheduled') return null;
      var view = Object.create(s);
      view.league = Object.assign({}, s.league, { rules: Object.assign({}, s.league.rules, Dy.validateRules(Object.assign({}, opts.allRules ? opts.allRules() : {}, v)).values) });
      try { var f = Dr.lotteryField(view, Dr.currentYear(s)); return f.teams.length === L ? f : null; } catch (e) { return null; }
    }
    function teamName(id) { var t = (opts.save.teams || []).filter(function (x) { return x.id === id; })[0]; return t ? t.city + ' ' + t.name : '—'; }
    function renderPreview(v, L) {
      previewBox.textContent = '';
      var w = DR.weights(v, L), k = DR.draws(v, L, w), table = DR.oddsTable(w, k), first = DR.firstPickOdds(v, L), f = field_(v, L);
      previewBox.appendChild(el('p', { class: 'hd-hint' }, [el('strong', { text: L + ' lottery teams · ' + k + (k === 1 ? ' pick' : ' picks') + ' drawn. ' }),
        document.createTextNode(f ? (f.official ? 'Official pre-lottery order (the lottery hasn’t been held).' : 'Projected from the current standings: the field and order can still change.') : 'Lottery positions by record, worst first: teams are known once the regular season ends.'),
        document.createTextNode(table.exact ? '' : ' Pick odds are estimated from ' + table.trials.toLocaleString() + ' simulated lotteries; first-pick odds and the best and worst possible picks are exact.')]));
      var cols = ['Position', f ? 'Team' : null, 'First pick'].filter(Boolean);
      for (var j = 1; j <= Math.min(k, 4); j++) if (j > 1) cols.push('Pick ' + j);
      cols.push('Best', 'Worst');
      var body = el('tbody');
      first.forEach(function (p, i) {
        var cells = [el('th', { scope: 'row', text: String(i + 1) })];
        if (f) cells.push(el('td', { class: 'ds-team', text: teamName(f.teams[i]) }));
        cells.push(el('td', { text: (Math.round(p * 10) / 10) + '%' }));
        for (var c = 1; c < Math.min(k, 4); c++) cells.push(el('td', { text: pct(table.slots[i][c]) }));
        cells.push(el('td', { text: DR.ordinal(table.best[i]) }), el('td', { text: DR.ordinal(table.worst[i]) }));
        body.appendChild(el('tr', null, cells));
      });
      previewBox.appendChild(el('div', { class: 'ds-table-scroll' }, [el('table', { class: 'ds-table ds-preview-table' }, [
        el('thead', null, [el('tr', null, cols.map(function (t) { return el('th', { scope: 'col', text: t }); }))]), body])]));
      return table;
    }

    /* --- refresh ----------------------------------------------------------------------------------- */

    function show(node, on) { if (node) node.hidden = !on; }
    function row(term, value) { return el('div', { class: 'sch-pair' }, [el('dt', { text: term }), el('dd', null, [el('span', { text: value })])]); }
    var last = null;
    function refresh() {
      var raw = values(), check = Dy.validateRules(Object.assign({}, opts.allRules ? opts.allRules() : {}, raw)), v = check.values;
      var on = raw.draftEnabled === 'on', lot = on && raw.lotteryEnabled === 'on', fmt = nodes.lotteryFormat.value, drawn = lot && fmt !== 'inverse';
      sections.forEach(function (sec) { if (sec.getAttribute('data-ds-needs') === 'draft') sec.hidden = !on; });
      show(nodes.draftRoundsField, on);
      show(nodes.lotteryFormatField, lot); show(nodes.lotteryEligibilityField, lot); show(nodes.lotteryDrawsField, drawn);
      show(nodes.lotteryBottomField, lot && nodes.lotteryEligibility.value === 'bottom');
      show(nodes.draftClassCustomField, radio('draftClassSize') === 'custom');
      show(nodes.tradePickYearsField, raw.pickTrading === 'on'); show(nodes.stepienRuleField, raw.pickTrading === 'on'); show(nodes.pickProtectionsField, raw.pickTrading === 'on'); show(nodes.pickSwapsField, raw.pickTrading === 'on');
      ['rookieYearsField', 'rookieOptionYearsField', 'laterRoundYearsField'].forEach(function (k) { show(nodes[k], raw.rookieScale === 'on'); });
      var L = lotteryTeams(raw);
      if (nodes.lotteryDraws && Number(nodes.lotteryDraws.options[nodes.lotteryDraws.options.length - 1].value) !== Math.max(L, Number(nodes.lotteryDraws.value))) renderDraws(Number(nodes.lotteryDraws.value));
      // hints
      sections.forEach(function (sec) {
        sec.querySelectorAll('[data-ds-hint]').forEach(function (p) {
          var k = p.getAttribute('data-ds-hint'), o = DR.OPTIONS[k];
          if (o && o[raw[k]] && o[raw[k]].detail) p.textContent = o[raw[k]].detail;
        });
      });
      var hd = sections[0].querySelector('[data-ds-hint="draftRounds"]');
      if (hd) hd.textContent = n() + ' teams × ' + (Number(raw.draftRounds) || 2) + ' = ' + n() * (Number(raw.draftRounds) || 2) + ' selections (before any forfeited picks).';
      var hb = sections[1].querySelector('[data-ds-hint="lotteryBottom"]');
      if (hb) hb.textContent = 'The worst records in the league, ' + DR.LIMITS.lotteryBottom.min + '–' + Math.min(DR.LIMITS.lotteryBottom.max, n()) + '.';
      var hdr = sections[1].querySelector('[data-ds-hint="lotteryDraws"]');
      if (hdr) hdr.textContent = 'Picks 1–' + (Number(raw.lotteryDraws) || 1) + ' are drawn; the other lottery teams follow by record, worst first. A team can win only one drawn pick.';
      var hc = sections[2].querySelector('[data-ds-hint="draftClassCustom"]');
      if (hc) hc.textContent = DR.LIMITS.draftClassCustom.min + '–' + DR.LIMITS.draftClassCustom.max + ' prospects. Automatic would generate ' + DR.classSize(Object.assign({}, v, { draftClassSize: 'auto' }), n()) + '.';
      var sc = sections[4].querySelector('[data-ds-scale]');
      var rz = DR.rookieTerms(raw).raises.slice(1).map(function (x) { return Math.round((x - 1) * 100) + '%'; });
      if (sc) sc.textContent = raw.rookieScale === 'on' ? 'Salaries follow the league’s salary cap (no fixed dollar amounts): the first pick earns about 7.2% of the cap in year 1, the last first-round pick about 1.6%, with raises of ' +
        (rz.length > 1 ? rz.slice(0, -1).join(', ') + ' and ' + rz[rz.length - 1] : rz[0]) + ' after that. Contracts already signed never change.' : 'Contracts already signed never change.';
      // custom odds + preview
      var errs = {};
      Object.keys(check.errors).forEach(function (k) { if (KEYS.indexOf(k) !== -1) errs[k] = check.errors[k]; });
      show(custom, drawn && fmt === 'custom');
      show(sections[1].querySelector('[data-ds-preview]'), drawn && L > 0);
      var table = null;
      if (drawn && L > 0) {
        syncOdds(L);
        table = renderPreview(Object.assign({}, v, { lotteryOdds: DR.oddsString(odds.map(function (x) { return isFinite(x) ? x : 0; })) }, fmt === 'custom' ? {} : { lotteryOdds: v.lotteryOdds }), L);
        if (fmt === 'custom') {
          renderOddsTable(L, oddsTotal() === 100 ? table : null);
          var tot = oddsTotal();
          sections[1].querySelector('[data-ds-total]').textContent = 'Total: ' + tot + '%' + (tot === 100 ? '' : ' (must be exactly 100%)');
          if (tot !== 100 && !errs.lotteryOdds) errs.lotteryOdds = 'First-pick odds must total exactly 100% (now ' + tot + '%). Use Normalize Odds to scale them.';
        }
      }
      var pb = DR.problem(v, opts.teams() || [], n());
      if (pb && !errs[pb.key]) errs[pb.key] = pb.text;
      // summary
      problems.textContent = '';
      Object.keys(errs).forEach(function (k) { problems.appendChild(el('p', { class: 'sch-problem is-error' }, [dom.icon('alert'), el('span', { text: errs[k] })])); });
      var warn = DR.warnings(v, n(), opts.teams() || []);
      // Settings: a class already revealed is never regenerated, so more rounds now can outrun it
      var Dr = window.HDDraft, cy = opts.save && Dr && opts.save.draft ? Dr.yearRec(opts.save) : null;
      if (cy && cy.status === 'scheduled' && !cy.order && !Dy.ruleLocked(opts.save, 'draftRounds')) {
        var have = Dr.prospects(opts.save).filter(function (p) { return p.prospect && p.prospect.year === Dr.currentYear(opts.save); }).length, need = DR.selections(v, n());
        if (have < need) warn.push('The ' + Dr.currentYear(opts.save) + ' class is already set at ' + have + ' prospects: the last ' + (need - have) + ' picks of that draft would go unused. Later classes are generated for the new size.');
      }
      warn.forEach(function (t) { problems.appendChild(el('p', { class: 'sch-problem is-warning' }, [dom.icon('alert'), el('span', { text: t })])); });
      summaryBox.textContent = '';
      var dl = el('dl', { class: 'sch-dl' });
      DR.summary(v, { teams: opts.teams() || [], n: n() }).forEach(function (r) { dl.appendChild(row(r.label, r.value)); });
      summaryBox.appendChild(dl);
      summaryBox.appendChild(el('p', { class: 'hd-hint', text: 'Projected from these settings. The official draft order and each year’s class are on the Draft tab once they’re set.' }));
      var t = opts.timing ? opts.timing() : '';
      timing.textContent = t || ''; timing.hidden = !t;
      last = { errors: errs };
      if (opts.onChange) opts.onChange();
      return last;
    }

    function showErrors(errors) {
      sections.forEach(function (sec) {
        sec.querySelectorAll('[data-ds-error]').forEach(function (p) {
          var k = p.getAttribute('data-ds-error');
          p.textContent = errors[k] || '';
          var inp = nodes[k] || sec.querySelector('#' + fid(k) + ' input') || (k === 'lotteryOdds' ? oddsBox.querySelector('input') : null);
          if (inp) inp.setAttribute('aria-invalid', errors[k] ? 'true' : 'false');
        });
      });
    }

    renderDraws(Number(r0.lotteryDraws));
    sections.forEach(function (sec) {
      sec.addEventListener('input', function (e) {
        var i = e.target.getAttribute('data-ds-odd');
        if (i == null) return;
        odds[Number(i)] = Number(String(e.target.value).replace('%', '').trim());
        touched = true;
        var tot = oddsTotal();
        sections[1].querySelector('[data-ds-total]').textContent = 'Total: ' + tot + '%' + (tot === 100 ? '' : ' (must be exactly 100%)');
        if (opts.onChange) opts.onChange();
      });
      sec.addEventListener('change', function (e) {
        if (e.target.getAttribute('data-ds-odd') != null) { refresh(); var again = oddsBox.querySelector('[data-ds-odd="' + e.target.getAttribute('data-ds-odd') + '"]'); if (again) again.focus(); return; }
        refresh();
      });
      sec.addEventListener('click', function (e) {
        var b = e.target.closest('[data-ds-odds]');
        if (!b) return;
        var L = odds ? odds.length : lotteryTeams(values()), a = b.getAttribute('data-ds-odds');
        odds = a === 'normalize' ? DR.normalize(odds.map(function (x) { return isFinite(x) ? x : 0; })) : a === 'equal' ? DR.equalOdds(L) : DR.defaultOdds(L);
        touched = true;
        refresh();
      });
    });

    return { sections: sections, values: values, set: set, refresh: refresh, showErrors: showErrors, result: function () { return last; },
      focusError: function () { var x = sections.map(function (s) { return s.querySelector('[aria-invalid="true"]'); }).filter(Boolean)[0]; if (x) x.focus(); return !!x; } };
  }

  window.HDDraftSettingsUI = { build: build, KEYS: KEYS, DEFAULT_TEXT: 'Draft & lottery defaults filled in: two rounds, a weighted four-pick lottery for the non-playoff teams, automatic class size, normal quality, ages 19–23, pick trading over seven drafts with the Stepien Rule, and the rookie scale.' };
})();
