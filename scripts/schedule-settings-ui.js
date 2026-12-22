/* ==========================================================================
   HOOPS DYNASTY — Scheduling settings (shared by Settings › Scheduling and
   New Dynasty › League Rules). Rendering only: the rules are validated by
   HDDynasty.validateRules and the schedule by HDSchedule.analyze, the same
   checks the generator runs, so the summary describes the schedule that
   will actually be built.

   Sections: Regular Season (games per season, division and conference
   quotas, interconference = the rest, automatic opponent format), Season
   Calendar (opening date, optional ending date, automatic window),
   Preseason (toggle, games) and Schedule Summary (recomputed on every
   change; nothing is generated or saved by adjusting a field).

   HDScheduleSettingsUI.build(opts) -> { sections: [Element], values(), set(rules), refresh(), showErrors(errors) }
     opts.prefix      unique id prefix
     opts.rules       initial rule values (DEFAULT_RULES shape)
     opts.teams()     the league's teams (its real structure)
     opts.season()    { year: start year the settings apply to, label, confirmed?: HDSchedule season to describe as confirmed }
     opts.lockNote(key)  optional element under a field (Settings: timing / scheduled change)
     opts.onChange()  called after every change
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function D() { return window.HDDynasty; }
  function S() { return window.HDSchedule; }
  function Sn() { return window.HDSeason; }

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  function build(opts) {
    var Dy = D(), O = Dy.RULE_OPTIONS, P = opts.prefix;
    var r0 = Object.assign({}, Dy.DEFAULT_RULES, opts.rules || {});
    var nodes = {};       // key -> input/select elements

    function fid(k) { return P + '-' + k; }
    function hint(k, text) { return el('p', { class: 'hd-hint', id: fid(k) + '-hint', 'data-sch-hint': k, text: text || '' }); }
    function error(k) { return el('p', { class: 'hd-error', id: fid(k) + '-error', 'data-error': k, 'data-sch-error': k }); }
    function note(k) { return opts.lockNote ? opts.lockNote(k) : null; }
    function field(k, label, control, hintText, extra) {
      return el('div', { class: 'hd-field gss-field sch-field', 'data-field': k, 'data-sch-field': k }, [
        el('label', { class: 'hd-label', for: fid(k), text: label }), control, hint(k, hintText), error(k), extra || null, note(k)
      ]);
    }
    function numberInput(k, value, max) {
      var inp = el('input', { class: 'hd-input sch-num', id: fid(k), type: 'text', inputmode: 'numeric', maxlength: String(String(max).length), value: value == null ? '' : String(value),
        'data-rule': k, 'aria-describedby': fid(k) + '-hint ' + fid(k) + '-error' });
      nodes[k] = inp;
      return inp;
    }
    function select(k, items, value, label) {
      var s = el('select', { class: 'hd-select', id: fid(k), 'data-rule': k, 'aria-describedby': fid(k) + '-hint ' + fid(k) + '-error' },
        items.map(function (it) { return el('option', { value: String(it.value), text: it.label, selected: String(it.value) === String(value) }); }));
      if (label) s.setAttribute('aria-label', label);
      nodes[k] = s;
      return el('div', { class: 'hd-select-wrap' }, [s]);
    }
    function choices(k) { return Object.keys(O[k]).map(function (v) { var l = O[k][v].label; return { value: v, label: l + (v === Dy.DEFAULT_RULES[k] && !/standard/i.test(l) ? ' (standard)' : '') }; }); }

    // A quota: Automatic or a number (0 is a real zero)
    function quota(k, label, text) {
      var v = r0[k], auto = v === 'auto' || v == null;
      var mode = el('select', { class: 'hd-select', id: fid(k + '-mode'), 'data-sch-mode': k, 'aria-label': label + ': automatic or a set number' },
        [el('option', { value: 'auto', text: 'Automatic', selected: auto }), el('option', { value: 'set', text: 'Set number', selected: !auto })]);
      var inp = numberInput(k, auto ? (Dy.DEFAULT_RULES[k] === 'auto' ? '' : Dy.DEFAULT_RULES[k]) : v, 200);
      inp.removeAttribute('data-rule');
      nodes[k + 'Mode'] = mode;
      var wrap = el('div', { class: 'sch-quota' }, [el('div', { class: 'hd-select-wrap' }, [mode]), inp]);
      return field(k, label, wrap, text);
    }
    // A month and day pair ('MM-DD'); `optional` adds Automatic
    function monthDay(k, label, value, optional, text) {
      var md = /^(\d{2})-(\d{2})$/.exec(value || ''), m = md ? Number(md[1]) : 10, d = md ? Number(md[2]) : 21;
      var parts = [];
      if (optional) {
        var mode = el('select', { class: 'hd-select', id: fid(k + '-mode'), 'data-sch-mode': k, 'aria-label': label + ': automatic or a set date' },
          [el('option', { value: 'auto', text: 'Automatic', selected: !md }), el('option', { value: 'set', text: 'Set date', selected: !!md }) ]);
        nodes[k + 'Mode'] = mode;
        parts.push(el('div', { class: 'hd-select-wrap' }, [mode]));
        if (!md) { m = 4; d = 15; }
      }
      var ms = el('select', { class: 'hd-select', id: fid(k), 'data-sch-month': k, 'aria-label': label + ' month' }, MONTHS.map(function (n, i) { return el('option', { value: String(i + 1), text: n, selected: i + 1 === m }); }));
      var ds = el('select', { class: 'hd-select', id: fid(k + '-day'), 'data-sch-day': k, 'aria-label': label + ' day' });
      nodes[k + 'Month'] = ms; nodes[k + 'Day'] = ds;
      fillDays(k, d);
      parts.push(el('div', { class: 'sch-date', 'data-sch-date': k }, [el('div', { class: 'hd-select-wrap' }, [ms]), el('div', { class: 'hd-select-wrap sch-day' }, [ds])]));
      return field(k, label, el('div', { class: 'sch-date-row' }, parts), text);
    }
    function fillDays(k, keep) {
      var ms = nodes[k + 'Month'], ds = nodes[k + 'Day'], m = Number(ms.value), cur = keep || Number(ds.value) || 1;
      ds.textContent = '';
      for (var i = 1; i <= DAYS_IN[m - 1]; i++) ds.appendChild(el('option', { value: String(i), text: String(i), selected: i === Math.min(cur, DAYS_IN[m - 1]) }));
    }
    function seg(k, items, value) {
      return el('fieldset', { class: 'hd-field nd-fieldset gss-field sch-field', 'data-field': k, 'data-sch-field': k }, [
        el('legend', { class: 'hd-label', text: items.label }),
        el('div', { class: 'hd-segmented nd-seg-full' }, items.list.map(function (o) {
          return el('label', null, [el('input', { type: 'radio', name: fid(k), value: o.value, checked: o.value === value, 'data-rule': k }), el('span', { text: o.label })]);
        })),
        hint(k), note(k)
      ]);
    }

    var inter = el('output', { class: 'sch-calc', id: fid('inter'), 'aria-live': 'polite' });
    var summaryBox = el('div', { class: 'sch-summary', 'data-sch-summary': '' });
    var problems = el('div', { class: 'sch-problems', role: 'status', 'aria-live': 'polite' });
    var timing = el('p', { class: 'sch-timing', 'data-sch-timing': '' });

    var sections = [
      el('section', { class: 'hd-panel gs-panel sch-panel', 'aria-labelledby': fid('h-reg') }, [
        el('h2', { class: 'hd-eyebrow', id: fid('h-reg'), text: 'Regular Season' }),
        field('seasonGames', 'Games Per Season', el('div', { class: 'sch-num-row' }, [
          el('button', { class: 'hd-btn is-icon', type: 'button', 'data-sch-step': '-1', 'aria-label': 'Fewer games', text: '−' }),
          numberInput('seasonGames', r0.seasonGames, 200),
          el('button', { class: 'hd-btn is-icon', type: 'button', 'data-sch-step': '1', 'aria-label': 'More games', text: '+' })
        ]), 'Regular-season games per team. Preseason, play-in and playoff games don’t count.'),
        quota('divisionGames', 'Division Games', 'Games against division opponents, spread as evenly as possible.'),
        quota('conferenceGames', 'Conference Games', 'Games against the rest of the conference (not division games).'),
        el('div', { class: 'hd-field gss-field sch-field', 'data-sch-field': 'inter' }, [
          el('span', { class: 'hd-label', id: fid('inter-label'), text: 'Interconference Games' }), inter,
          el('p', { class: 'hd-hint', 'data-sch-hint': 'inter', text: 'Calculated: games per season − division − conference.' })
        ]),
        field('scheduleFormat', 'Automatic Opponent Format', select('scheduleFormat', choices('scheduleFormat'), r0.scheduleFormat), '')
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel', 'aria-labelledby': fid('h-cal') }, [
        el('h2', { class: 'hd-eyebrow', id: fid('h-cal'), text: 'Season Calendar' }),
        el('div', { class: 'hd-field gss-field sch-field' }, [
          el('span', { class: 'hd-label', text: 'Calendar Format' }),
          el('p', { class: 'gss-fixed', text: 'Dual calendar year' }),
          el('p', { class: 'hd-hint', text: 'Seasons start in the fall and end the next year (for example 2025–26).' })
        ]),
        monthDay('openingDate', 'Opening Night', r0.openingDate, false, 'Opening night of the regular season (the preseason begins October 1).'),
        monthDay('endDate', 'Regular-Season Ending Date', r0.endDate, true, 'Automatic: worked out from the season length and the automatic window.'),
        field('seasonCalendar', 'Automatic Window', select('seasonCalendar', choices('seasonCalendar'), r0.seasonCalendar), '')
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel', 'aria-labelledby': fid('h-pre') }, [
        el('h2', { class: 'hd-eyebrow', id: fid('h-pre'), text: 'Preseason' }),
        seg('enablePreseason', { label: 'Enable Preseason', list: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] }, r0.enablePreseason),
        field('preseasonGames', 'Preseason Games', numberInput('preseasonGames', r0.preseasonGames, 20), 'Exhibition games per team before opening night. They never count toward records, standings, awards or regular-season stats.')
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel sch-summary-panel', 'aria-labelledby': fid('h-sum') }, [
        el('h2', { class: 'hd-eyebrow', id: fid('h-sum'), text: 'Schedule Summary' }),
        timing, problems, summaryBox
      ])
    ];
    inter.setAttribute('aria-labelledby', fid('inter-label'));

    function radio(k) { var c = sections[2].querySelector('input[name="' + fid(k) + '"]:checked'); return c ? c.value : null; }
    function pad(n) { return String(n).padStart(2, '0'); }
    function mdValue(k) { return pad(nodes[k + 'Month'].value) + '-' + pad(nodes[k + 'Day'].value); }

    function values() {
      return {
        seasonGames: nodes.seasonGames.value.trim(),
        divisionGames: nodes.divisionGamesMode.value === 'auto' ? 'auto' : nodes.divisionGames.value.trim(),
        conferenceGames: nodes.conferenceGamesMode.value === 'auto' ? 'auto' : nodes.conferenceGames.value.trim(),
        scheduleFormat: nodes.scheduleFormat.value,
        openingDate: mdValue('openingDate'),
        endDate: nodes.endDateMode.value === 'auto' ? null : mdValue('endDate'),
        seasonCalendar: nodes.seasonCalendar.value,
        enablePreseason: radio('enablePreseason') || 'off',
        preseasonGames: nodes.preseasonGames.value.trim()
      };
    }

    function set(r) {
      r = Object.assign({}, Dy.DEFAULT_RULES, r || {});
      nodes.seasonGames.value = String(r.seasonGames);
      ['divisionGames', 'conferenceGames'].forEach(function (k) {
        var auto = r[k] === 'auto' || r[k] == null;
        nodes[k + 'Mode'].value = auto ? 'auto' : 'set';
        if (!auto) nodes[k].value = String(r[k]);
      });
      nodes.scheduleFormat.value = r.scheduleFormat; nodes.seasonCalendar.value = r.seasonCalendar;
      [['openingDate', r.openingDate], ['endDate', r.endDate]].forEach(function (x) {
        var md = /^(\d{2})-(\d{2})$/.exec(x[1] || '');
        if (x[0] === 'endDate') nodes.endDateMode.value = md ? 'set' : 'auto';
        if (md) { nodes[x[0] + 'Month'].value = String(Number(md[1])); fillDays(x[0], Number(md[2])); }
      });
      sections[2].querySelectorAll('input[name="' + fid('enablePreseason') + '"]').forEach(function (i) { i.checked = i.value === r.enablePreseason; });
      nodes.preseasonGames.value = String(r.preseasonGames);
      refresh();
    }

    function show(k, on) { sections.forEach(function (sec) { var x = sec.querySelector('[data-sch-field="' + k + '"]'); if (x) x.hidden = !on; }); }
    function setHint(k, text) { sections.forEach(function (sec) { var x = sec.querySelector('[data-sch-hint="' + k + '"]'); if (x) x.textContent = text; }); }

    function fmt(iso) { return iso ? Sn().formatDate(iso, 'medium') : '—'; }
    function row(term, value, sub) { return el('div', { class: 'sch-pair' }, [el('dt', { text: term }), el('dd', null, [el('span', { text: value }), sub ? el('span', { class: 'sch-sub', text: sub }) : null])]); }
    function range(c) { return !c ? '—' : c.min === c.max ? String(c.min) : c.min + '–' + c.max; }

    var lastAnalysis = null;
    function refresh() {
      var raw = values(), check = Dy.validateRules(raw), v = check.values;
      var teams = opts.teams() || [], st = S().structureOf(teams), season = opts.season ? opts.season() : { year: 2025 };
      // fields that don't apply to this league's structure
      show('divisionGames', st.hasDivisions);
      show('conferenceGames', st.hasConferences);
      show('inter', st.hasConferences);
      nodes.divisionGames.hidden = nodes.divisionGamesMode.value === 'auto';
      nodes.conferenceGames.hidden = nodes.conferenceGamesMode.value === 'auto';
      var anyAuto = (st.hasDivisions && v.divisionGames === 'auto') || (st.hasConferences && v.conferenceGames === 'auto') || (!st.hasDivisions && !st.hasConferences);
      show('scheduleFormat', anyAuto);
      setHint('scheduleFormat', ((O.scheduleFormat[v.scheduleFormat] || {}).detail || '') + ' Used for the games the quotas leave to the generator.');
      var endAuto = nodes.endDateMode.value === 'auto';
      sections[1].querySelector('[data-sch-date="endDate"]').hidden = endAuto;
      show('seasonCalendar', endAuto);
      setHint('seasonCalendar', (O.seasonCalendar[v.seasonCalendar] || {}).detail || '');
      setHint('endDate', endAuto ? 'Automatic: worked out from the season length and the automatic window.' : 'The last day of the regular season (January–June dates fall in the season’s second year). February 29 is February 28 in common years.');
      show('preseasonGames', v.enablePreseason === 'on');
      setHint('divisionGames', !st.hasDivisions ? '' : nodes.divisionGamesMode.value === 'auto' ? 'Automatic: no separate division quota.' : 'Games against division opponents, spread as evenly as possible.');
      setHint('conferenceGames', !st.hasConferences ? '' : nodes.conferenceGamesMode.value === 'auto' ? 'Automatic: no separate conference quota.' : (st.hasDivisions ? 'Games against the rest of the conference (not division games).' : 'Games against the other teams in the conference.'));

      var Q = S().quotasOf(teams, v);
      inter.textContent = Q.inter != null ? Q.inter + ' games (' + v.seasonGames + ' − ' + (Q.division || 0) + ' − ' + Q.conference + ')' : 'Automatic';

      // errors: rules first, then the schedule itself
      var errs = Object.assign({}, check.errors), an = null;
      if (check.valid) {
        an = S().analyze(teams, v, season.year);
        an.errors.forEach(function (e) { if (!errs[e.key]) errs[e.key] = e.text; });
      }
      lastAnalysis = an;
      showErrors(errs);
      problems.textContent = '';
      var list = Object.keys(errs).filter(function (k) { return k in { seasonGames: 1, divisionGames: 1, conferenceGames: 1, openingDate: 1, endDate: 1, preseasonGames: 1, teams: 1, scheduleFormat: 1, seasonCalendar: 1 }; });
      if (list.length) problems.appendChild(el('p', { class: 'sch-problem is-error', role: 'alert' }, [dom.icon('alert'), el('span', { text: errs[list[0]] })]));
      if (an) an.warnings.forEach(function (w) { problems.appendChild(el('p', { class: 'sch-problem is-warning' }, [dom.icon('alert'), el('span', { text: w })])); });

      // summary
      summaryBox.textContent = '';
      var dl = el('dl', { class: 'sch-dl' });
      var cal = an && an.calendar, ok = an && !an.errors.length;
      var G = Number(v.seasonGames), pre = an ? an.preseason : 0, c = an && an.counts;
      var lines = [
        row('Regular-season games', Number.isInteger(G) ? G + ' per team' : '—'),
        st.hasDivisions ? row('Division games', ok ? range(c && c[0]) : '—', Q.division == null ? 'Automatic' : null) : null,
        row(st.hasConferences ? (st.hasDivisions ? 'Non-division conference games' : 'Conference games') : (st.hasDivisions ? 'Non-division games' : 'Games vs. the league'), ok ? range(c && c[1]) : '—', Q.conference == null && st.hasConferences ? 'Automatic' : null),
        st.hasConferences ? row('Interconference games', ok ? range(c && c[2]) : '—', Q.inter == null ? 'Automatic' : null) : null,
        row('Preseason games', pre ? pre + ' per team' : 'None'),
        row('Total games per team', Number.isInteger(G) ? String(G + pre) : '—', pre ? 'Regular season + preseason' : null),
        row('League regular-season games', ok && an.leagueGames != null ? an.leagueGames.toLocaleString() : '—'),
        row('Calendar format', 'Dual calendar year (' + Sn().label(season.year) + ')'),
        row('Opening night', cal ? fmt(cal.opening) : '—', 'Projected'),
        row('Regular season ends', cal ? fmt(cal.finale) : '—', 'Projected' + (v.endDate ? '' : ' (automatic)')),
        row('Trade deadline', cal ? fmt(cal.allStar ? Sn().addDays(cal.allStar.game, -10) : null) || '—' : '—', cal && !cal.allStar ? 'No All-Star break: the second Thursday of February' : 'Projected: 10 days before the All-Star Game'),
        row('Estimated season duration', cal ? (Sn().daysBetween(pre ? cal.preseasonStart : cal.opening, cal.finale) + 1) + ' days' : '—',
          cal ? (pre ? 'Preseason to finale' : 'Opening night to finale') + '; playoffs can run to ' + fmt(S().postseasonEnd(cal, v)) : null)
      ];
      lines.filter(Boolean).forEach(function (pair) { dl.appendChild(pair); });
      summaryBox.appendChild(el('p', { class: 'sch-sum-head', text: 'Projected for ' + (season.label || Sn().label(season.year)) }));
      summaryBox.appendChild(dl);
      if (season.confirmed && season.confirmed.calendar) {
        var cs = season.confirmed, cc = cs.calendar, keys = S().keyDates(cs);
        var dl2 = el('dl', { class: 'sch-dl' });
        [row('Games per team', cs.config.seasonGames + ' regular season' + (cs.config.preseasonGames ? ' + ' + cs.config.preseasonGames + ' preseason' : '')),
          row('Opening night', fmt(cc.opening), 'Confirmed'), row('Regular season ends', fmt(cc.finale), 'Confirmed'), row('Trade deadline', fmt(keys.deadline), 'Confirmed')]
          .forEach(function (pair) { dl2.appendChild(pair); });
        summaryBox.appendChild(el('p', { class: 'sch-sum-head', text: 'Current schedule: ' + Sn().label(cs.seasonYear) + ' (confirmed)' }));
        summaryBox.appendChild(dl2);
      }
      timing.textContent = season.timing || '';
      timing.hidden = !season.timing;
      if (opts.onChange) opts.onChange();
      return { check: check, analysis: an, errors: errs };
    }

    function showErrors(errors) {
      sections.forEach(function (sec) {
        sec.querySelectorAll('[data-sch-error]').forEach(function (p) {
          var k = p.getAttribute('data-sch-error');
          p.textContent = errors[k] || '';
          var inp = nodes[k] || nodes[k + 'Month'];
          if (inp) inp.setAttribute('aria-invalid', errors[k] ? 'true' : 'false');
        });
      });
    }

    sections.forEach(function (sec) {
      sec.addEventListener('change', function (e) {
        var t = e.target;
        if (t.hasAttribute('data-sch-month')) fillDays(t.getAttribute('data-sch-month'));
        refresh();
      });
      sec.addEventListener('input', function (e) {
        var t = e.target;
        if (t.classList.contains('sch-num')) { var d = t.value.replace(/\D/g, ''); if (d !== t.value) t.value = d; }
        refresh();
      });
      sec.addEventListener('click', function (e) {
        var b = e.target.closest('[data-sch-step]');
        if (!b) return;
        var n = parseInt(nodes.seasonGames.value, 10);
        n = isNaN(n) ? Dy.DEFAULT_RULES.seasonGames : n + Number(b.getAttribute('data-sch-step'));
        nodes.seasonGames.value = String(Math.max(O.seasonGamesRange.min, Math.min(O.seasonGamesRange.max, n)));
        refresh();
      });
    });

    return { sections: sections, values: values, set: set, refresh: refresh, showErrors: showErrors, analysis: function () { return lastAnalysis; },
      focusError: function () { var x = sections.map(function (s) { return s.querySelector('[aria-invalid="true"]'); }).filter(Boolean)[0]; if (x) x.focus(); return !!x; } };
  }

  // The scheduling rule keys this component owns (everything else stays with its screen)
  var KEYS = ['seasonGames', 'divisionGames', 'conferenceGames', 'scheduleFormat', 'openingDate', 'endDate', 'seasonCalendar', 'enablePreseason', 'preseasonGames'];

  window.HDScheduleSettingsUI = { build: build, KEYS: KEYS };
})();
