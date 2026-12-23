/* ==========================================================================
   HOOPS DYNASTY — Playoff settings (shared by Settings › Playoffs and New
   Dynasty › League Rules). Rendering only: the rules are validated by
   HDDynasty.validateRules and the league fit by HDPlayoffFormat.structure —
   the same checks the postseason generator relies on — so the summary
   describes the postseason that will actually be played.

   Sections: Playoff Format (rounds, split by conference), Series Lengths
   (one per round, named by round), Qualification and Byes (first-round
   byes, play-in tournament), Seeding and Bracket Rules (reseeding; home
   court) and Postseason Summary (recomputed on every change; nothing is
   saved by adjusting a field). A problem is shown, never fixed silently:
   "Use league-wide seeding" is a button the player presses.

   HDPlayoffSettingsUI.build(opts) -> { sections: [Element], values(), set(rules), refresh() -> { errors, structure },
                                        showErrors(errors), focusError() }
     opts.prefix          unique id prefix
     opts.rules           initial rule values
     opts.teams()         the league's teams (conference membership)
     opts.conferenceNames()  { id: name } (optional)
     opts.calendar(v)     optional { finale, freeAgency, draft } (ISO dates) for the postseason window
     opts.timing()        optional text: when changes take effect
     opts.lockNote(key)   optional element under a field (Settings: scheduled change)
     opts.onChange()      called after every change
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function D() { return window.HDDynasty; }
  function PF() { return window.HDPlayoffFormat; }
  function Sn() { return window.HDSeason; }

  var KEYS = ['playoffRounds', 'playoffSeries', 'playoffByes', 'playoffPlayIn', 'playoffSplit', 'playoffReseed'];
  function lenLabel(n) { return n === 1 ? 'Single game' : 'Best of ' + n; }

  function build(opts) {
    var Dy = D(), O = Dy.RULE_OPTIONS, P = opts.prefix;
    var r0 = Object.assign({}, Dy.DEFAULT_RULES, opts.rules || {});
    var nodes = {}, lengths = PF().seriesList(r0.playoffSeries);

    function fid(k) { return P + '-' + k; }
    function hint(k, text) { return el('p', { class: 'hd-hint', id: fid(k) + '-hint', 'data-pf-hint': k, text: text || '' }); }
    function error(k) { return el('p', { class: 'hd-error', id: fid(k) + '-error', 'data-pf-error': k }); }
    function note(k) { return opts.lockNote ? opts.lockNote(k) : null; }
    function select(k, items, value) {
      var s = el('select', { class: 'hd-select', id: fid(k), 'data-pf': k, 'aria-describedby': fid(k) + '-hint ' + fid(k) + '-error' },
        items.map(function (it) { return el('option', { value: String(it.value), text: it.label, selected: String(it.value) === String(value), disabled: !!it.disabled }); }));
      nodes[k] = s;
      return el('div', { class: 'hd-select-wrap' }, [s]);
    }
    function field(k, label, control, hintText) {
      return el('div', { class: 'hd-field gss-field pf-field', 'data-field': k, 'data-pf-field': k }, [
        el('label', { class: 'hd-label', for: fid(k), text: label }), control, hint(k, hintText), error(k), note(k)
      ]);
    }
    function seg(k, label, value) {
      var name = fid(k);
      return el('fieldset', { class: 'hd-field nd-fieldset gss-field pf-field', 'data-field': k, 'data-pf-field': k }, [
        el('legend', { class: 'hd-label', text: label }),
        el('div', { class: 'hd-segmented nd-seg-full', id: fid(k) }, Object.keys(O[k]).map(function (v) {
          return el('label', null, [el('input', { type: 'radio', name: name, value: v, checked: v === value, 'data-pf': k }), el('span', { text: O[k][v].label + (v === Dy.DEFAULT_RULES[k] ? ' (default)' : '') })]);
        })),
        hint(k), error(k), note(k)
      ]);
    }
    function radio(k) { var x = null; sections.forEach(function (sec) { var i = sec.querySelector('input[name="' + fid(k) + '"]:checked'); if (i) x = i.value; }); return x; }
    function setRadio(k, v) { sections.forEach(function (sec) { sec.querySelectorAll('input[name="' + fid(k) + '"]').forEach(function (i) { i.checked = i.value === v; }); }); }

    var teamCount = function () { return (opts.teams() || []).length; };
    function roundItems() {
      var out = [], n = teamCount();
      for (var r = O.playoffRoundsRange.min; r <= O.playoffRoundsRange.max; r++) {
        var places = Math.pow(2, r), fewest = r === 1 ? 2 : places / 2 + 1;     // with the most byes a bracket allows
        out.push({ value: r, label: r + (r === 1 ? ' round' : ' rounds') + ' · ' + places + ' bracket places' + (r === Dy.DEFAULT_RULES.playoffRounds ? ' (default)' : '') + (fewest > n ? ' — needs more teams' : ''), disabled: fewest > n && r !== Number(r0.playoffRounds) });
      }
      return out;
    }

    var seriesBox = el('div', { class: 'pf-series', id: fid('playoffSeries') });
    var byesWrap = el('div', { class: 'hd-select-wrap' });
    var splitAction = el('button', { class: 'hd-btn is-quiet pf-leaguewide', type: 'button', 'data-pf-leaguewide': '', hidden: true, text: 'Use league-wide seeding' });
    var problems = el('div', { class: 'sch-problems', 'aria-live': 'polite' });
    var summaryBox = el('div', { class: 'sch-summary pf-summary' });
    var timing = el('p', { class: 'hd-hint sch-timing pf-timing', hidden: true });

    var sections = [
      el('section', { class: 'hd-panel gs-panel sch-panel pf-panel', 'aria-labelledby': fid('h-format') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-format'), text: 'Playoff Format' }),
        field('playoffRounds', 'Playoff Rounds', select('playoffRounds', roundItems(), r0.playoffRounds)),
        seg('playoffSplit', 'Split by Conference', r0.playoffSplit),
        splitAction
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel pf-panel', 'aria-labelledby': fid('h-series') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-series'), text: 'Series Lengths' }),
        el('p', { class: 'hd-hint', text: 'A series ends as soon as a team has won a majority of its games: no extra games are played.' }),
        seriesBox, error('playoffSeries'), note('playoffSeries')
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel pf-panel', 'aria-labelledby': fid('h-qual') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-qual'), text: 'Qualification and Byes' }),
        el('div', { class: 'hd-field gss-field pf-field', 'data-field': 'playoffByes', 'data-pf-field': 'playoffByes' }, [
          el('label', { class: 'hd-label', for: fid('playoffByes'), text: 'First-Round Byes' }), byesWrap, hint('playoffByes'), error('playoffByes'), note('playoffByes')
        ]),
        seg('playoffPlayIn', 'Play-In Tournament', r0.playoffPlayIn)
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel pf-panel', 'aria-labelledby': fid('h-seed') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-seed'), text: 'Seeding and Bracket Rules' }),
        seg('playoffReseed', 'Reseed After Each Round', r0.playoffReseed),
        el('p', { class: 'hd-hint pf-rules', 'data-pf-seeding': '' })
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel pf-panel pf-summary-panel', 'aria-labelledby': fid('h-sum') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-sum'), text: 'Postseason Summary' }),
        problems, summaryBox, timing
      ])
    ];

    function renderByes(value) {
      var r = Number(nodes.playoffRounds.value) || 4, split = radio('playoffSplit') !== 'off';
      var P2 = Math.pow(2, split ? r - 1 : r), max = Math.max(0, P2 / 2 - 1) * (split ? 2 : 1);
      var items = [];
      for (var b = 0; b <= Math.max(max, 1); b++) items.push({ value: b, label: b === 0 ? 'None' + (Dy.DEFAULT_RULES.playoffByes === 0 ? ' (default)' : '') : b + (b === 1 ? ' bye' : ' byes') + (split && b % 2 === 0 ? ' (' + b / 2 + ' per conference)' : '') });
      if (Number.isInteger(value) && value > Math.max(max, 1)) items.push({ value: value, label: value + ' byes' });       // kept, so the problem shows
      byesWrap.textContent = '';
      byesWrap.appendChild(select('playoffByes', items, value));
    }
    function renderSeries() {
      var r = Number(nodes.playoffRounds.value) || 4, split = radio('playoffSplit') !== 'off', names = PF().roundNames(r, split);
      // keep the lengths already chosen (by position); new rounds start at best of 7
      var cur = nodes.series ? nodes.series.map(function (s) { return Number(s.value); }) : lengths;
      seriesBox.textContent = '';
      nodes.series = [];
      for (var i = 0; i < r; i++) {
        var v = cur[i] != null && !isNaN(cur[i]) ? cur[i] : 7, id = fid('series-' + (i + 1));
        var s = el('select', { class: 'hd-select', id: id, 'data-pf-series': String(i), 'aria-describedby': fid('playoffSeries') + '-error' },
          O.playoffSeriesLengths.map(function (n) { return el('option', { value: String(n), text: lenLabel(n) + ' (first to ' + PF().winsNeeded(n) + ')', selected: n === v }); }));
        if (O.playoffSeriesLengths.indexOf(v) === -1) s.appendChild(el('option', { value: String(v), text: 'Best of ' + v, selected: true }));
        nodes.series.push(s);
        seriesBox.appendChild(el('div', { class: 'hd-field pf-series-row' }, [el('label', { class: 'hd-label', for: id, text: names[i] }), el('div', { class: 'hd-select-wrap' }, [s])]));
      }
    }

    function values() {
      return {
        playoffRounds: nodes.playoffRounds.value,
        playoffSeries: nodes.series.map(function (s) { return s.value; }).join(','),
        playoffByes: nodes.playoffByes.value,
        playoffPlayIn: radio('playoffPlayIn') || 'off',
        playoffSplit: radio('playoffSplit') || 'on',
        playoffReseed: radio('playoffReseed') || 'off'
      };
    }
    function set(r) {
      r = Object.assign({}, Dy.DEFAULT_RULES, r || {});
      nodes.playoffRounds.value = String(r.playoffRounds);
      setRadio('playoffSplit', r.playoffSplit); setRadio('playoffPlayIn', r.playoffPlayIn); setRadio('playoffReseed', r.playoffReseed);
      nodes.series = null; lengths = PF().seriesList(r.playoffSeries);
      renderSeries();
      renderByes(Number(r.playoffByes));
      refresh();
    }

    function setHint(k, text) { sections.forEach(function (sec) { var x = sec.querySelector('[data-pf-hint="' + k + '"]'); if (x) x.textContent = text; }); }
    function row(term, value, sub) { return el('div', { class: 'sch-pair' }, [el('dt', { text: term }), el('dd', null, [el('span', { text: value }), sub ? el('span', { class: 'sch-sub', text: sub }) : null])]); }
    function fmt(iso) { return iso ? Sn().formatDate(iso, 'medium') : '—'; }

    var last = null;
    function refresh() {
      var raw = values(), check = Dy.validateRules(raw), v = check.values;
      var names = opts.conferenceNames ? opts.conferenceNames() : {};
      var x = PF().structure(v, opts.teams() || [], { conferenceNames: names });
      var errs = {};
      Object.keys(check.errors).forEach(function (k) { if (KEYS.indexOf(k) !== -1) errs[k] = check.errors[k]; });
      x.errors.forEach(function (e) { if (!errs[e.key]) errs[e.key] = e.text; });
      // the postseason must finish before free agency opens (the season's books close)
      var cal = opts.calendar ? opts.calendar(v) : null, window_ = null;
      if (cal && cal.finale && x.valid) {
        var start = Sn().addDays(cal.finale, x.playIn ? 3 : 4), first = Sn().addDays(cal.finale, x.playIn ? 7 : 4);
        var end = window.HDSchedule.postseasonEnd({ playoffStart: first }, v);
        window_ = { start: start, end: end };
        if (cal.freeAgency && Sn().compareDates(end, cal.freeAgency) >= 0 && !errs.playoffSeries)
          errs.playoffSeries = 'If every series went the distance the postseason would run to ' + fmt(end) + ', past ' + fmt(cal.freeAgency) + ', when free agency opens and the season ends. Shorten some series, use fewer rounds, or end the regular season earlier.';
      }
      showErrors(errs);
      var conf = x.pools.length === 2 && x.split;
      setHint('playoffRounds', 'Bracket places double with each round (' + Math.pow(2, x.rounds || 1) + ' for ' + (x.rounds || 1) + '). The league has ' + teamCount() + ' teams.');
      setHint('playoffSplit', ((O.playoffSplit[v.playoffSplit] || {}).detail || '') + (conf ? ' Conferences: ' + x.pools.map(function (p) { return (p.name || p.id) + ' (' + p.size + ' teams)'; }).join(', ') + '.' : ''));
      splitAction.hidden = !(errs.playoffSplit && v.playoffSplit === 'on');
      setHint('playoffByes', x.byes ? 'The top ' + (x.split ? x.pools[0].byes + ' seed' + (x.pools[0].byes === 1 ? '' : 's') + ' in each conference skip' : x.byes + ' seed' + (x.byes === 1 ? '' : 's') + ' skip') + ' the first round and rest until the next one.' + (x.split ? ' Byes are shared equally between the conferences.' : '') : 'Every playoff team plays in the first round.');
      var pl = x.pools[0];
      setHint('playoffPlayIn', ((O.playoffPlayIn[v.playoffPlayIn] || {}).detail || '') + (x.playIn && pl && pl.playIn ? ' Seeds ' + pl.playIn[0] + ' and ' + pl.playIn[1] + ' play for the ' + pl.playIn[0] + ' seed; ' + pl.playIn[2] + ' and ' + pl.playIn[3] + ' play to stay alive; the loser of the first meets the winner of the second for the ' + pl.playIn[1] + ' seed.' : ''));
      setHint('playoffReseed', (O.playoffReseed[v.playoffReseed] || {}).detail || '');
      sections[3].querySelector('[data-pf-seeding]').textContent = 'Seeds come from the ' + (x.split ? 'conference' : 'league') + ' standings with the usual tiebreakers; division titles don’t guarantee a place or a higher seed. The higher seed has home court in every series (' +
        'best of 7: H-H-A-A-H-A-H); the League Finals go to the better regular-season record.';

      problems.textContent = '';
      var first = KEYS.filter(function (k) { return errs[k]; })[0];
      if (first) problems.appendChild(el('p', { class: 'sch-problem is-error', role: 'alert' }, [dom.icon('alert'), el('span', { text: errs[first] })]));
      if (window_ && cal.draft && Sn().compareDates(window_.end, cal.draft) >= 0 && !first)
        problems.appendChild(el('p', { class: 'sch-problem is-warning' }, [dom.icon('alert'), el('span', { text: 'Long series could run past the usual draft date (' + fmt(cal.draft) + '): the offseason waits until the Finals end.' })]));

      summaryBox.textContent = '';
      var ok = !first, dash = '—', dl = el('dl', { class: 'sch-dl' });
      var lens = x.series.map(function (n, i) { return x.roundNames[i] + ': ' + lenLabel(n); });
      [
        row('Playoff rounds', ok ? String(x.rounds) : dash, ok ? x.roundNames.join(' · ') : null),
        row('Maximum bracket positions', ok ? String(x.positions) : dash),
        row('Main playoff teams', ok ? String(x.bracketTeams) : dash, ok && x.split ? x.bracketTeams / 2 + ' per conference' : null),
        row('Direct qualifiers', ok ? String(x.direct) : dash),
        row('Play-in participants', ok ? (x.playIn ? String(x.playInTeams) : 'None') : dash, ok && x.playIn ? 'Competing for ' + x.pools.length * 2 + ' playoff places' : null),
        row('Total postseason participants', ok ? String(x.participants) : dash, ok && x.playIn ? x.bracketTeams + ' playoff teams + ' + (x.participants - x.bracketTeams) + ' eliminated in the play-in' : null),
        row('First-round byes', ok ? (x.byes ? String(x.byes) : 'None') : dash, ok && x.byes && x.split ? x.byes / 2 + ' per conference' : null),
        row('Series lengths', ok ? lens.join(' · ') : dash),
        row('Seeding', ok ? (x.split ? 'By conference' : 'League-wide') : dash, ok && x.split ? x.pools.map(function (p) { return p.name || p.id; }).join(' and ') + ' champions meet in the League Finals' : (ok ? 'Two teams from the same conference can meet in the Finals' : null)),
        row('Bracket', ok ? (x.reseed ? 'Reseeded after each round' : 'Fixed') : dash),
        row('Most games a champion can play', ok ? String(x.maxGames) : dash, ok && x.playIn ? 'Including two play-in games' : null),
        row('Wins needed for a title', ok ? String(x.wins.min) : dash, ok && x.wins.withBye != null ? x.wins.withBye + ' with a first-round bye' : null),
        window_ ? row('Postseason window', fmt(window_.start) + ' – ' + fmt(window_.end), 'Projected, if every series goes the distance') : null
      ].filter(Boolean).forEach(function (p) { dl.appendChild(p); });
      summaryBox.appendChild(dl);
      var t = opts.timing ? opts.timing() : '';
      timing.textContent = t || ''; timing.hidden = !t;
      last = { errors: errs, structure: x, check: check };
      if (opts.onChange) opts.onChange();
      return last;
    }

    function showErrors(errors) {
      sections.forEach(function (sec) {
        sec.querySelectorAll('[data-pf-error]').forEach(function (p) {
          var k = p.getAttribute('data-pf-error');
          p.textContent = errors[k] || '';
          var inp = k === 'playoffSeries' ? (nodes.series || [])[0] : nodes[k] || sec.querySelector('#' + fid(k) + ' input');
          if (inp) inp.setAttribute('aria-invalid', errors[k] ? 'true' : 'false');
        });
      });
    }

    renderSeries();
    renderByes(Number(r0.playoffByes));
    sections.forEach(function (sec) {
      sec.addEventListener('change', function (e) {
        var t = e.target;
        if (t === nodes.playoffRounds || t.getAttribute('data-pf') === 'playoffSplit') {
          var b = Number(nodes.playoffByes.value);
          renderSeries(); renderByes(b);
        }
        refresh();
      });
      sec.addEventListener('click', function (e) {
        if (!e.target.closest('[data-pf-leaguewide]')) return;
        setRadio('playoffSplit', 'off');
        var b = Number(nodes.playoffByes.value);
        renderSeries(); renderByes(b);
        refresh();
        var r = sections[0].querySelector('input[name="' + fid('playoffSplit') + '"][value="off"]');
        if (r) r.focus();
      });
    });

    return { sections: sections, values: values, set: set, refresh: refresh, showErrors: showErrors, result: function () { return last; },
      focusError: function () { var x = sections.map(function (s) { return s.querySelector('[aria-invalid="true"]'); }).filter(Boolean)[0]; if (x) x.focus(); return !!x; } };
  }

  // the defaults' text, for a "Restore playoff defaults" status line
  var DEFAULT_TEXT = 'Default playoffs filled in: 16 teams in four best-of-7 rounds, by conference, no byes, no play-in, fixed bracket.';
  function defaults() { var d = {}; KEYS.forEach(function (k) { d[k] = D().DEFAULT_RULES[k]; }); return d; }

  window.HDPlayoffSettingsUI = { build: build, KEYS: KEYS, defaults: defaults, DEFAULT_TEXT: DEFAULT_TEXT };
})();
