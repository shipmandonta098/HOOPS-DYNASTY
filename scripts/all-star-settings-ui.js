/* ==========================================================================
   HOOPS DYNASTY — All-Star settings (shared by Settings › All-Star and New
   Dynasty › League Rules). Rendering only: the rules are validated by
   HDDynasty.validateRules (HDAllStarRules.validate), the host against the
   league by HDAllStarRules.hostProblem, and the break's dates by
   HDSchedule.analyze — the same calendar the schedule generator builds.

   Sections: General (Enable All-Star Weekend), Scheduling (share of the
   season with a slider, or a fixed date; break length), Host City (rotating /
   random / manual with the franchise city) and All-Star Summary (problems,
   the projected break and event days for the season the settings shape, and
   when changes apply), All-Star Game (players per team, MVP award, quarter
   and overtime length — the Game Rules unless overridden —, defensive
   intensity, injury risk) and Team Assignment (By Conference / Team Captains
   / Balanced / Random — By Conference is disabled, with the reason, when the
   league's conferences can't supply two teams: HDAllStarRules
   .conferenceUnavailable — and consecutive-year coaches), Slam Dunk Contest /
   3-Point Contest / Skills Challenge (enable, number of participants — hidden
   while the competition is off) and Event Rules (event injury risk). Everything but the
   enable switch is hidden while All-Star Weekend is off. Nothing is saved by
   adjusting a field.

   HDAllStarSettingsUI.build(opts) -> { sections: [Element], values(), set(rules), refresh() -> { errors },
                                       showErrors(errors), focusError() }
     opts.prefix        unique id prefix
     opts.rules         initial rule values
     opts.teams()       the league's teams (host cities; conferences when opts.conferences is absent)
     opts.conferences() optional: the league's conferences [{ id, name, teamIds }]
     opts.allRules()    every rule in the form now (season length, dates, calendar format)
     opts.year()        the season the settings shape (projection); default 2025
     opts.timing()      optional text: when changes take effect
     opts.lockNote(key) optional element under a field (Settings: scheduled change)
     opts.onChange()    called after every change
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function D() { return window.HDDynasty; }
  function R() { return window.HDAllStarRules; }
  function Sn() { return window.HDSeason; }

  var KEYS = window.HDAllStarRules.ALL_KEYS.slice();
  var SEG_KEYS = ['allStarBreak', 'allStarTiming', 'allStarHost', 'allStarFormat', 'allStarCoachRepeat', 'allStarMvp', 'allStarDefense', 'allStarInjuryRisk', 'allStarDunk', 'allStarThree', 'allStarSkills'];
  var NUM_KEYS = ['allStarRoster', 'allStarQuarter', 'allStarOvertime', 'allStarDunkN', 'allStarThreeN', 'allStarSkillsN'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var DEFAULT_TEXT = 'All-Star defaults filled in: All-Star Weekend on, 65% of the regular season, a 5-day break, rotating host cities, 12 players per team by conference, the Game Rules’ quarter length, relaxed defense, all three competitions (4 dunkers, 8 shooters, 8 in the Skills Challenge), no injury risk.';
  function pad(n) { return String(n).padStart(2, '0'); }

  function build(opts) {
    var Dy = D(), AR = R(), P = opts.prefix, nodes = {};
    var r0 = Object.assign({}, Dy.DEFAULT_RULES, opts.rules || {});

    function fid(k) { return P + '-' + k; }
    function hint(k, text) { return el('p', { class: 'hd-hint', id: fid(k) + '-hint', 'data-as-hint': k, text: text || '' }); }
    function error(k) { return el('p', { class: 'hd-error', id: fid(k) + '-error', 'data-as-error': k }); }
    function note(k) { return opts.lockNote ? opts.lockNote(k) : null; }
    function field(k, label, control, hintText) {
      var f = el('div', { class: 'hd-field gss-field as-field', 'data-field': k, 'data-as-field': k }, [
        el('label', { class: 'hd-label', for: fid(k), text: label }), control, hint(k, hintText), error(k), note(k)
      ]);
      nodes[k + 'Field'] = f;
      return f;
    }
    function seg(k, label, value) {
      var o = AR.OPTIONS[k];
      var f = el('fieldset', { class: 'hd-field nd-fieldset gss-field as-field', 'data-field': k, 'data-as-field': k }, [
        el('legend', { class: 'hd-label', text: label }),
        el('div', { class: 'hd-segmented nd-seg-full', id: fid(k) }, Object.keys(o).map(function (v) {
          return el('label', null, [el('input', { type: 'radio', name: fid(k), value: v, checked: v === String(value), 'data-as': k }), el('span', { text: o[v].label })]);
        })),
        hint(k), error(k), note(k)
      ]);
      nodes[k + 'Field'] = f;
      return f;
    }
    function radio(k) { var x = null; sections.forEach(function (sec) { var i = sec.querySelector('input[name="' + fid(k) + '"]:checked'); if (i) x = i.value; }); return x; }
    function setRadio(k, v) { sections.forEach(function (sec) { sec.querySelectorAll('input[name="' + fid(k) + '"]').forEach(function (i) { i.checked = i.value === String(v); }); }); }
    function teams() { return (opts.teams ? opts.teams() : []) || []; }

    // share of the season: a slider and a number box kept in step
    nodes.allStarPctRange = el('input', { type: 'range', class: 'as-range', min: String(AR.LIMITS.allStarPct.min), max: String(AR.LIMITS.allStarPct.max), step: '1', value: String(r0.allStarPct),
      'aria-label': 'All-Star Game timing, share of the regular season (slider)', 'data-as-range': '' });
    nodes.allStarPct = el('input', { class: 'hd-input ds-num as-num', type: 'text', inputmode: 'numeric', maxlength: '3', id: fid('allStarPct'), value: String(r0.allStarPct), 'data-as': 'allStarPct',
      'aria-describedby': fid('allStarPct') + '-hint ' + fid('allStarPct') + '-error' });
    // fixed date: month and day
    var md0 = /^(\d{2})-(\d{2})$/.exec(r0.allStarDate || '') || [null, '02', '15'];
    nodes.allStarDateMonth = el('select', { class: 'hd-select', id: fid('allStarDate'), 'data-as-month': '', 'aria-label': 'All-Star Game date: month' },
      MONTHS.map(function (n, i) { return el('option', { value: String(i + 1), text: n, selected: i + 1 === Number(md0[1]) }); }));
    nodes.allStarDateDay = el('select', { class: 'hd-select', id: fid('allStarDate-day'), 'data-as-day': '', 'aria-label': 'All-Star Game date: day' });
    function fillDays(keep) {
      var m = Number(nodes.allStarDateMonth.value), cur = keep || Number(nodes.allStarDateDay.value) || 1;
      nodes.allStarDateDay.textContent = '';
      for (var i = 1; i <= DAYS_IN[m - 1]; i++) nodes.allStarDateDay.appendChild(el('option', { value: String(i), text: String(i), selected: i === Math.min(cur, DAYS_IN[m - 1]) }));
    }
    fillDays(Number(md0[2]));
    nodes.allStarBreakDays = el('select', { class: 'hd-select', id: fid('allStarBreakDays'), 'data-as': 'allStarBreakDays', 'aria-describedby': fid('allStarBreakDays') + '-hint ' + fid('allStarBreakDays') + '-error' });
    for (var b = AR.LIMITS.allStarBreakDays.min; b <= AR.LIMITS.allStarBreakDays.max; b++) nodes.allStarBreakDays.appendChild(el('option', { value: String(b), text: b + ' days' + (b === AR.DEFAULTS.allStarBreakDays ? ' (default)' : ''), selected: b === Number(r0.allStarBreakDays) }));
    nodes.allStarHostTeam = el('select', { class: 'hd-select', id: fid('allStarHostTeam'), 'data-as': 'allStarHostTeam', 'aria-describedby': fid('allStarHostTeam') + '-hint ' + fid('allStarHostTeam') + '-error' });
    function fillHosts(keep) {
      var list = teams().slice().sort(function (a, c) { return String(a.city).localeCompare(String(c.city)) || String(a.name).localeCompare(String(c.name)); });
      nodes.allStarHostTeam.textContent = '';
      nodes.allStarHostTeam.appendChild(el('option', { value: '', text: 'Choose a franchise city', selected: !keep }));
      list.forEach(function (t) {
        var arena = t.arena && t.arena.name ? t.arena.name : t.arenaName;
        nodes.allStarHostTeam.appendChild(el('option', { value: t.id, text: t.city + (arena ? ' (' + arena + ')' : '') + (list.filter(function (x) { return x.city === t.city; }).length > 1 ? ' — ' + (t.fullName || t.city + ' ' + t.name) : ''), selected: t.id === keep }));
      });
    }
    fillHosts(r0.allStarHostTeam);
    // All-Star Game: players per team, quarter and overtime length (the Game Rules unless overridden)
    function numSelect(k, from, to, unit, value, league) {
      var sel = el('select', { class: 'hd-select', id: fid(k), 'data-as': k, 'aria-describedby': fid(k) + '-hint ' + fid(k) + '-error' });
      if (league) sel.appendChild(el('option', { value: 'league', text: 'Game Rules', 'data-as-league': '', selected: String(value) === 'league' }));
      for (var i = from; i <= to; i++) sel.appendChild(el('option', { value: String(i), text: i + ' ' + (i === 1 ? unit.replace(/s$/, '') : unit) + (i === AR.DEFAULTS[k] ? ' (default)' : ''), selected: String(i) === String(value) }));
      nodes[k] = sel;
      return sel;
    }
    numSelect('allStarRoster', AR.LIMITS.allStarRoster.min, AR.LIMITS.allStarRoster.max, 'players', r0.allStarRoster);
    numSelect('allStarQuarter', AR.LIMITS.allStarQuarter.min, AR.LIMITS.allStarQuarter.max, 'minutes', r0.allStarQuarter, true);
    numSelect('allStarOvertime', AR.LIMITS.allStarOvertime.min, AR.LIMITS.allStarOvertime.max, 'minutes', r0.allStarOvertime, true);
    AR.CONTESTS.forEach(function (c) { numSelect(c[1], AR.LIMITS[c[1]].min, AR.LIMITS[c[1]].max, 'participants', r0[c[1]]); });
    function contestSection(c, title) {
      return el('section', { class: 'hd-panel gs-panel sch-panel as-panel', 'aria-labelledby': fid('h-' + c[2]), 'data-as-needs': 'on' }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-' + c[2]), text: title }),
        seg(c[0], 'Enable ' + title, r0[c[0]]),
        field(c[1], 'Number of Participants', el('div', { class: 'hd-select-wrap' }, [nodes[c[1]]]))
      ]);
    }
    function conferences() {
      if (opts.conferences) return opts.conferences() || [];
      var F = window.HDFranchises, by = {}, out = [];
      teams().forEach(function (t) { if (!t.conference) return; if (!by[t.conference]) { by[t.conference] = { id: t.conference, name: null, teamIds: [] }; out.push(by[t.conference]); } by[t.conference].teamIds.push(t.id); });
      out.forEach(function (c) { var f = F && F.CONFERENCES ? F.CONFERENCES.filter(function (x) { return x.id === c.id; })[0] : null; c.name = f ? f.name : c.id; });
      return out;
    }

    var problems = el('div', { class: 'sch-problems', 'aria-live': 'polite' });
    var summaryBox = el('div', { class: 'sch-summary as-summary' });
    var timing = el('p', { class: 'hd-hint sch-timing as-timing', hidden: true });

    var sections = [
      el('section', { class: 'hd-panel gs-panel sch-panel as-panel', 'aria-labelledby': fid('h-general') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-general'), text: 'General' }),
        seg('allStarBreak', 'Enable All-Star Weekend', r0.allStarBreak)
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel as-panel', 'aria-labelledby': fid('h-sched'), 'data-as-needs': 'on' }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-sched'), text: 'Scheduling' }),
        seg('allStarTiming', 'All-Star Game Scheduling', r0.allStarTiming),
        field('allStarPct', 'Share of the Regular Season', el('div', { class: 'as-pct-row' }, [nodes.allStarPctRange, el('span', { class: 'ds-num-wrap' }, [nodes.allStarPct, el('span', { class: 'ps-pct', 'aria-hidden': 'true', text: '%' })])])),
        field('allStarDate', 'All-Star Game Date', el('div', { class: 'sch-date' }, [el('div', { class: 'hd-select-wrap' }, [nodes.allStarDateMonth]), el('div', { class: 'hd-select-wrap sch-day' }, [nodes.allStarDateDay])])),
        field('allStarBreakDays', 'All-Star Break Duration', el('div', { class: 'hd-select-wrap' }, [nodes.allStarBreakDays]))
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel as-panel', 'aria-labelledby': fid('h-host'), 'data-as-needs': 'on' }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-host'), text: 'Host City' }),
        seg('allStarHost', 'Host City Selection', r0.allStarHost),
        field('allStarHostTeam', 'Host Franchise City', el('div', { class: 'hd-select-wrap' }, [nodes.allStarHostTeam]), 'The All-Star Weekend is held in this city’s arena. You don’t need to control the franchise.')
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel as-panel', 'aria-labelledby': fid('h-game'), 'data-as-needs': 'on' }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-game'), text: 'All-Star Game' }),
        field('allStarRoster', 'Players per Team', el('div', { class: 'hd-select-wrap' }, [nodes.allStarRoster])),
        seg('allStarMvp', 'All-Star Game MVP', r0.allStarMvp),
        field('allStarQuarter', 'Quarter Length', el('div', { class: 'hd-select-wrap' }, [nodes.allStarQuarter])),
        field('allStarOvertime', 'Overtime Length', el('div', { class: 'hd-select-wrap' }, [nodes.allStarOvertime])),
        seg('allStarDefense', 'Defensive Intensity', r0.allStarDefense)
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel as-panel', 'aria-labelledby': fid('h-teams'), 'data-as-needs': 'on' }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-teams'), text: 'Team Assignment' }),
        seg('allStarFormat', 'All-Star Team Format', r0.allStarFormat),
        seg('allStarCoachRepeat', 'Same Coach in Consecutive Years', r0.allStarCoachRepeat)
      ]),
      contestSection(AR.CONTESTS[0], 'Slam Dunk Contest'),
      contestSection(AR.CONTESTS[1], '3-Point Contest'),
      contestSection(AR.CONTESTS[2], 'Skills Challenge'),
      el('section', { class: 'hd-panel gs-panel sch-panel as-panel', 'aria-labelledby': fid('h-rules'), 'data-as-needs': 'on' }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-rules'), text: 'Event Rules' }),
        seg('allStarInjuryRisk', 'All-Star Event Injury Risk', r0.allStarInjuryRisk)
      ]),
      el('section', { class: 'hd-panel gs-panel sch-panel as-panel ds-wide', 'aria-labelledby': fid('h-sum') }, [
        el('h3', { class: 'hd-eyebrow', id: fid('h-sum'), text: 'All-Star Summary' }),
        problems, summaryBox, timing
      ])
    ];

    /* --- values ------------------------------------------------------------------------------------ */
    function values() {
      return {
        allStarBreak: radio('allStarBreak'), allStarTiming: radio('allStarTiming'), allStarPct: nodes.allStarPct.value.trim(),
        allStarDate: pad(nodes.allStarDateMonth.value) + '-' + pad(nodes.allStarDateDay.value),
        allStarBreakDays: nodes.allStarBreakDays.value, allStarHost: radio('allStarHost'), allStarHostTeam: nodes.allStarHostTeam.value,
        allStarRoster: nodes.allStarRoster.value, allStarFormat: radio('allStarFormat'), allStarCoachRepeat: radio('allStarCoachRepeat'), allStarMvp: radio('allStarMvp'),
        allStarInjuryRisk: radio('allStarInjuryRisk'), allStarQuarter: nodes.allStarQuarter.value, allStarOvertime: nodes.allStarOvertime.value, allStarDefense: radio('allStarDefense'),
        allStarDunk: radio('allStarDunk'), allStarDunkN: nodes.allStarDunkN.value, allStarThree: radio('allStarThree'), allStarThreeN: nodes.allStarThreeN.value,
        allStarSkills: radio('allStarSkills'), allStarSkillsN: nodes.allStarSkillsN.value
      };
    }
    function set(r) {
      var x = Object.assign({}, AR.DEFAULTS, r || {});
      SEG_KEYS.forEach(function (k) { setRadio(k, x[k]); });
      NUM_KEYS.forEach(function (k) { nodes[k].value = String(x[k]); });
      nodes.allStarPct.value = String(x.allStarPct); nodes.allStarPctRange.value = String(x.allStarPct);
      var md = /^(\d{2})-(\d{2})$/.exec(x.allStarDate || '') || [null, '02', '15'];
      nodes.allStarDateMonth.value = String(Number(md[1])); fillDays(Number(md[2]));
      nodes.allStarBreakDays.value = String(x.allStarBreakDays);
      fillHosts(x.allStarHostTeam || '');
      refresh();
    }

    /* --- refresh ----------------------------------------------------------------------------------- */
    function show(node, on) { if (node) node.hidden = !on; }
    function row(term, value) { return el('div', { class: 'sch-pair' }, [el('dt', { text: term }), el('dd', null, [el('span', { text: value })])]); }
    var last = null;
    function refresh() {
      var raw = values(), all = Object.assign({}, opts.allRules ? opts.allRules() : {}, raw), check = Dy.validateRules(all), v = check.values;
      var on = raw.allStarBreak === 'on', pctMode = raw.allStarTiming === 'percent';
      sections.forEach(function (sec) { if (sec.getAttribute('data-as-needs') === 'on') sec.hidden = !on; });
      show(nodes.allStarPctField, on && pctMode); show(nodes.allStarDateField, on && !pctMode);
      show(nodes.allStarHostTeamField, on && raw.allStarHost === 'manual');
      AR.CONTESTS.forEach(function (c) { show(nodes[c[1] + 'Field'], on && raw[c[0]] === 'on'); });   // the field size only for a competition that's on
      // hints
      sections.forEach(function (sec) {
        sec.querySelectorAll('[data-as-hint]').forEach(function (p) {
          var k = p.getAttribute('data-as-hint'), o = AR.OPTIONS[k];
          if (o && o[raw[k]] && o[raw[k]].detail) p.textContent = o[raw[k]].detail;
        });
      });
      var G = Number(v.seasonGames) || Dy.DEFAULT_RULES.seasonGames, p = Number(raw.allStarPct);
      sections[1].querySelector('[data-as-hint="allStarPct"]').textContent = AR.LIMITS.allStarPct.min + '–' + AR.LIMITS.allStarPct.max + '%. ' +
        (Number.isInteger(p) ? p + '% is about ' + Math.round(G * p / 100) + ' games into a season of ' + G + ', on the same date for every team.' : '');
      sections[1].querySelector('[data-as-hint="allStarDate"]').textContent = 'The All-Star Game’s date every season. The whole break must fit inside the regular season.';
      var L = AR.layout(Number(raw.allStarBreakDays) || AR.DEFAULTS.allStarBreakDays);
      sections[1].querySelector('[data-as-hint="allStarBreakDays"]').textContent = 'Calendar days with no regular-season games. Rising Stars on day ' + (L.rising + 1) + ', the competitions on day ' + (L.contests + 1) + ', the All-Star Game on day ' + (L.game + 1) + '; players not taking part rest.';
      // All-Star Game: the Game Rules the overrides fall back on; who's eligible for what
      var gq = Number(v.quarterMinutes) || 12, go = Number(v.overtimeMinutes) || 5;
      nodes.allStarQuarter.querySelector('[data-as-league]').textContent = 'Game Rules (' + gq + ' min)';
      nodes.allStarOvertime.querySelector('[data-as-league]').textContent = 'Game Rules (' + go + ' min)';
      var n = Number(raw.allStarRoster) || AR.DEFAULTS.allStarRoster;
      sections[3].querySelector('[data-as-hint="allStarRoster"]').textContent = '5 starters and ' + (n - 5) + ' reserves on each team, all different players. Starters are voted in by fans (50%), players (25%) and media (25%); the coaches choose the reserves.';
      sections[3].querySelector('[data-as-hint="allStarQuarter"]').textContent = raw.allStarQuarter === 'league' ? 'The league’s Game Rules: 4 × ' + gq + ' minutes.' : '4 × ' + raw.allStarQuarter + ' minutes for the All-Star Game only.';
      sections[3].querySelector('[data-as-hint="allStarOvertime"]').textContent = raw.allStarOvertime === 'league' ? 'The league’s Game Rules: ' + go + '-minute overtime periods.' : raw.allStarOvertime + '-minute overtime periods for the All-Star Game only.';
      var league = { conferences: conferences(), teams: teams(), rosterSize: Number(v.rosterSize) || Dy.DEFAULT_RULES.rosterSize };
      var why = AR.conferenceUnavailable(v, league), confInput = sections[4].querySelector('input[name="' + fid('allStarFormat') + '"][value="conference"]');
      if (confInput) { confInput.disabled = !!why; confInput.parentNode.classList.toggle('is-disabled', !!why); confInput.parentNode.title = why || ''; }
      if (why) sections[4].querySelector('[data-as-hint="allStarFormat"]').textContent = (AR.OPTIONS.allStarFormat[raw.allStarFormat] ? AR.OPTIONS.allStarFormat[raw.allStarFormat].detail + ' ' : '') + 'Not available here: ' + why;
      // errors: the rules, the host against the league, the selection against the league, the break against the season calendar
      var errs = {}, warns = [], cal = null;
      Object.keys(check.errors).forEach(function (k) { if (KEYS.indexOf(k) !== -1) errs[k] = check.errors[k]; });
      var hp = AR.hostProblem(v, teams());
      if (hp && !errs.allStarHostTeam) errs.allStarHostTeam = hp;
      var sp = !errs.allStarRoster && !errs.allStarFormat ? AR.selectionProblem(v, league) : null;
      if (sp) errs[sp.key] = sp.text;
      if (on && !Object.keys(errs).length && window.HDSchedule && teams().length >= 2) {
        try {
          var an = window.HDSchedule.analyze(teams(), v, opts.year ? opts.year() : 2025);
          cal = an.calendar;
          an.errors.forEach(function (e) { if (KEYS.indexOf(e.key) !== -1 && !errs[e.key]) errs[e.key] = e.text; });
          an.warnings.forEach(function (w) { if (/All-Star/.test(w)) warns.push(w); });
          if (!cal && an.errors.length) warns.push('The All-Star dates can’t be projected until the Scheduling settings are valid.');
        } catch (e) { void e; }
      }
      problems.textContent = '';
      Object.keys(errs).forEach(function (k) { problems.appendChild(el('p', { class: 'sch-problem is-error' }, [dom.icon('alert'), el('span', { text: errs[k] })])); });
      warns.forEach(function (t) { problems.appendChild(el('p', { class: 'sch-problem is-warning' }, [dom.icon('alert'), el('span', { text: t })])); });
      // summary
      summaryBox.textContent = '';
      var dl = el('dl', { class: 'sch-dl' }), sum = AR.summary(v, teams());
      dl.appendChild(row('All-Star Weekend', on ? 'On' : 'Off'));
      if (on) {
        dl.appendChild(row('Timing', sum[0]));
        dl.appendChild(row('Break', sum[1]));
        dl.appendChild(row('Host', sum[2].replace(/^Host: /, '')));
        var fmtLabel = AR.OPTIONS.allStarFormat[v.allStarFormat] ? AR.OPTIONS.allStarFormat[v.allStarFormat].label : '—';
        dl.appendChild(row('All-Star Game', (Number(v.allStarRoster) || '—') + ' players per team · ' + fmtLabel +
          ' · 4 × ' + (raw.allStarQuarter === 'league' ? gq : raw.allStarQuarter) + ' min · ' + AR.valueLabel('allStarDefense', raw.allStarDefense) + ' defense · injuries ' + (raw.allStarInjuryRisk === 'on' ? 'possible (reduced risk)' : 'off') + ' · MVP ' + (raw.allStarMvp === 'on' ? 'awarded' : 'not awarded')));
        var comps = [['allStarDunk', 'allStarDunkN', 'Slam Dunk'], ['allStarThree', 'allStarThreeN', '3-Point'], ['allStarSkills', 'allStarSkillsN', 'Skills']]
          .filter(function (c) { return raw[c[0]] === 'on'; }).map(function (c) { return c[2] + ' (' + raw[c[1]] + ')'; });
        dl.appendChild(row('Competitions', comps.length ? comps.join(' · ') : 'None'));
        var a = cal && cal.allStar;
        if (a) {
          var D0 = Sn().daysBetween(cal.opening, a.start), Dall = Sn().daysBetween(cal.opening, cal.finale) + 1;
          dl.appendChild(row('Projected break', Sn().formatDate(a.start, 'medium') + ' – ' + Sn().formatDate(a.end, 'medium') + ' (season ' + Sn().formatDate(cal.opening, 'medium') + ' – ' + Sn().formatDate(cal.finale, 'medium') + ')'));
          dl.appendChild(row('Events', 'Rising Stars ' + Sn().formatDate(a.rising, 'medium') + ' · Competitions ' + Sn().formatDate(a.contests, 'medium') + ' · All-Star Game ' + Sn().formatDate(a.game, 'medium')));
          dl.appendChild(row('Into the season', 'About ' + Math.round(D0 / Dall * 100) + '% of the regular-season calendar' + (a.fallback ? ' (the fixed date doesn’t fit this season: 65% is used)' : '')));
        } else if (cal && cal.allStarProblem === 'short') dl.appendChild(row('Projected break', 'None: the season is too short for an All-Star Weekend.'));
      }
      summaryBox.appendChild(dl);
      if (on) summaryBox.appendChild(el('p', { class: 'hd-hint', text: 'Projected from these settings and the Scheduling settings. The official dates and host city are fixed when the season’s schedule is made, and appear in the Schedule and on the All-Star screen.' }));
      var t = opts.timing ? opts.timing() : '';
      timing.textContent = t || ''; timing.hidden = !t;
      last = { errors: errs };
      if (opts.onChange) opts.onChange();
      return last;
    }
    function showErrors(errors) {
      sections.forEach(function (sec) {
        sec.querySelectorAll('[data-as-error]').forEach(function (p) {
          var k = p.getAttribute('data-as-error');
          p.textContent = errors[k] || '';
          var inp = k === 'allStarDate' ? nodes.allStarDateMonth : nodes[k] || sec.querySelector('#' + fid(k) + ' input');
          if (inp) inp.setAttribute('aria-invalid', errors[k] ? 'true' : 'false');
        });
      });
    }
    function focusError() {
      var errs = last ? last.errors : {}, k = KEYS.filter(function (x) { return errs[x]; })[0];
      if (!k) return false;
      showErrors(errs);
      var inp = k === 'allStarDate' ? nodes.allStarDateMonth : nodes[k] || document.getElementById(fid(k));
      if (inp && inp.focus) { (inp.querySelector ? inp.querySelector('input') || inp : inp).focus(); return true; }
      return false;
    }
    sections.forEach(function (sec) {
      sec.addEventListener('input', function (e) {
        if (e.target.hasAttribute('data-as-range')) nodes.allStarPct.value = e.target.value;
        else if (e.target === nodes.allStarPct && /^\d+$/.test(nodes.allStarPct.value.trim())) nodes.allStarPctRange.value = nodes.allStarPct.value.trim();
        refresh();
      });
      sec.addEventListener('change', function (e) {
        if (e.target.hasAttribute('data-as-month')) fillDays();
        refresh();
      });
    });
    refresh();
    return { sections: sections, values: values, set: set, refresh: refresh, showErrors: showErrors, focusError: focusError };
  }

  window.HDAllStarSettingsUI = { build: build, KEYS: KEYS, DEFAULT_TEXT: DEFAULT_TEXT };
})();
