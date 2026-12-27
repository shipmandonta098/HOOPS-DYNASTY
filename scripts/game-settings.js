/* ==========================================================================
   HOOPS DYNASTY — in-game Settings section (game shell → Settings)
   League Rules for the active dynasty, plus a shortcut to the app's display
   settings (theme, text size).

   Timing (scripts/dynasty.js changeRules):
   - Preseason / offseason: every rule can change and applies immediately.
   - Regular season / playoffs: Difficulty still applies immediately; Game
     Length (quarter and overtime length) applies from the next game after a
     confirmation; every other rule change is scheduled for next season.
   - Scheduling (Dy.SCHEDULE_RULES, the Scheduling category built by
     HDScheduleSettingsUI): applies now in the offseason, rebuilds the
     schedule in a preseason with nothing played yet, and otherwise waits for
     next season. The category's summary previews the affected schedule,
     explains every conflict with a suggested fix (never changing a value by
     itself) and blocks Save until the configuration is valid.

   - All-Star (HDAllStarSettingsUI, scripts/all-star-settings-ui.js): the same
     scheduling timing; a host-only change in a fresh preseason picks the
     host again without rebuilding the games.

   HDGameSettings.render(container, save, ctx)
     ctx.replaceSave(save)   adopt the saved copy in the shell
     ctx.openAppSettings()   open Theme & Text Size
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function D() { return window.HDDynasty; }

  var uid = 0;

  function render(container, save, ctx) {
    var Dy = D();
    var O = Dy.RULE_OPTIONS;
    var id = 'gss' + (++uid);
    var inSeason = Dy.seasonInProgress(save);
    var next = Dy.nextSeasonRules(save);
    var cur = save.league.rules;
    var pending = (save.league.pendingRules && save.league.pendingRules.values) || {};
    // next season's label in the calendar format it will be played in (HDSchedule.infoFor -> HDSeason)
    var nextLabel = window.HDSeason.labelOf((save.league.calendars && save.league.calendars[save.calendar.seasonYear + 1]) || window.HDSchedule.infoFor(save.calendar.seasonYear + 1, next));

    container.appendChild(el('header', { class: 'gs-section-head' }, [
      el('p', { class: 'hd-eyebrow', text: save.league.name }),
      el('h1', { class: 'gs-section-title', tabindex: '-1', text: 'Settings' }),
      el('p', { class: 'gs-section-sub', text: 'League rules for this dynasty, and display options.' })
    ]));

    // When can rules change?
    var phase = Dy.phaseLabel(save.calendar.phase);
    container.appendChild(el('div', { class: 'gss-banner' + (inSeason ? ' is-locked' : ''), role: 'note' }, [
      dom.icon(inSeason ? 'lock' : 'calendar', 'gss-banner-icon'),
      el('p', null, inSeason
        ? [el('strong', { text: 'The ' + save.calendar.seasonLabel + ' ' + phase.toLowerCase() + ' is under way. ' }),
           document.createTextNode('Difficulty changes apply now, and Game Length from the next game. Other rule changes are saved and take effect in the ' + nextLabel + ' season.')]
        : [el('strong', { text: phase + ': rule changes take effect immediately. ' }),
           document.createTextNode('Once the regular season starts, only Difficulty and Game Length can change until the next season.')])
    ]));

    /* --- form ---------------------------------------------------------- */
    var form = el('form', { class: 'gss-form', novalidate: true });

    function lockNote(key) {
      var wrap = el('div', { class: 'gss-rule-note', 'data-note': key });
      if (Dy.RULE_TIMING[key] === 'anytime') {
        wrap.appendChild(el('span', { class: 'gss-tag is-open', text: 'Changes apply immediately' }));
      } else if (Dy.RULE_TIMING[key] === 'next-game') {
        wrap.appendChild(el('span', { class: 'gss-tag is-open', text: inSeason ? 'Applies from the next game (asks first)' : 'Changes apply immediately' }));
      } else if (key === 'calendarFormat' && Dy.ruleLocked(save, key)) {
        wrap.appendChild(el('span', { class: 'gss-tag is-locked' }, [dom.icon('lock'), el('span', { text: 'These scheduling changes will take effect next season.' })]));
      } else if (Dy.ruleLocked ? Dy.ruleLocked(save, key) : inSeason) {
        wrap.appendChild(el('span', { class: 'gss-tag is-locked' }, [dom.icon('lock'), el('span', { text: 'Locked until ' + nextLabel })]));
      }
      if (Object.prototype.hasOwnProperty.call(pending, key)) {
        wrap.appendChild(el('span', { class: 'gss-pending' }, [
          el('span', { text: 'Now: ' + Dy.ruleValueLabel(key, cur[key]) + ' → ' + nextLabel + ': ' + Dy.ruleValueLabel(key, pending[key]) }),
          el('button', { class: 'hd-btn is-quiet gss-cancel', type: 'button', 'data-cancel': key, 'aria-label': 'Cancel the scheduled ' + Dy.RULE_LABELS[key].toLowerCase() + ' change', text: 'Cancel change' })
        ]));
      }
      return wrap;
    }

    function range(o) { var a = []; for (var n = o.min; n <= o.max; n++) a.push(n); return a; }
    function selectField(key, label, options) {
      var sel = el('select', { class: 'hd-select', id: id + '-' + key, 'data-rule': key, 'aria-describedby': id + '-' + key + '-detail' },
        options.map(function (o) { return el('option', { value: String(o.value), text: o.label, selected: String(o.value) === String(next[key]) }); }));
      return el('div', { class: 'hd-field gss-field', 'data-field': key }, [
        el('label', { class: 'hd-label', for: id + '-' + key, text: label }),
        el('div', { class: 'hd-select-wrap' }, [sel]),
        el('p', { class: 'hd-hint', id: id + '-' + key + '-detail', 'data-detail': key }),
        el('p', { class: 'hd-error', 'data-error': key }),
        lockNote(key)
      ]);
    }

    function segField(key, label, options) {
      return el('fieldset', { class: 'hd-field nd-fieldset gss-field', 'data-field': key }, [
        el('legend', { class: 'hd-label', text: label }),
        el('div', { class: 'hd-segmented nd-seg-full' + (options.length > 3 ? ' nd-seg-wrap' : '') }, options.map(function (o) {
          return el('label', null, [
            el('input', { type: 'radio', name: id + '-' + key, value: String(o.value), checked: String(o.value) === String(next[key]), 'data-rule': key }),
            el('span', { text: o.label })
          ]);
        })),
        el('p', { class: 'hd-hint', 'data-detail': key }),
        lockNote(key)
      ]);
    }

    // A starting franchise rivalry set by the league (recorded as such; it then grows or cools like any other)
    function seedField() {
      var RV = window.HDRivalries;
      if (!RV || !save.rivalries) return null;
      var teams = (save.teams || []).slice().sort(function (a, b) { return a.fullName.localeCompare(b.fullName); });
      function teamSelect(k, label) {
        return el('div', { class: 'hd-field' }, [el('label', { class: 'hd-label', for: id + '-seed-' + k, text: label }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: id + '-seed-' + k, 'data-seed': k },
            [el('option', { value: '', text: 'Choose a team' })].concat(teams.map(function (t) { return el('option', { value: t.id, text: t.fullName }); })))])]);
      }
      return el('fieldset', { class: 'hd-field nd-fieldset gss-field gss-seed' }, [
        el('legend', { class: 'hd-label', text: 'Starting Rivalry' }),
        el('p', { class: 'hd-hint', text: 'Optional: give two franchises a rivalry to start from (for example, a history from before this dynasty). It’s marked as set in League Rules, then grows or cools like any other.' }),
        teamSelect('a', 'Team'), teamSelect('b', 'Rival'),
        el('div', { class: 'hd-field' }, [el('label', { class: 'hd-label', for: id + '-seed-level', text: 'Starting level' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: id + '-seed-level', 'data-seed': 'level' },
            Object.keys(RV.SEED_LEVELS).map(function (k) { return el('option', { value: k, text: RV.classify(RV.SEED_LEVELS[k]).label + ' (' + RV.SEED_LEVELS[k] + ')' }); }))])]),
        el('button', { class: 'hd-btn', type: 'button', 'data-seed-add': '', text: 'Add rivalry' }),
        el('p', { class: 'hd-error', 'data-seed-error': '', role: 'alert' })
      ]);
    }

    var rosterInput = el('input', { class: 'hd-input nd-year-input', id: id + '-rosterSize', type: 'text', inputmode: 'numeric', maxlength: '2', 'data-rule': 'rosterSize', value: String(next.rosterSize), 'aria-describedby': id + '-roster-hint ' + id + '-rosterSize-error' });
    var rosterField = el('div', { class: 'hd-field gss-field', 'data-field': 'rosterSize' }, [
      el('label', { class: 'hd-label', for: id + '-rosterSize', text: 'Roster Size' }),
      el('div', { class: 'nd-year' }, [
        el('button', { class: 'hd-btn is-icon', type: 'button', 'data-step': '-1', 'aria-label': 'Fewer players', text: '−' }),
        rosterInput,
        el('button', { class: 'hd-btn is-icon', type: 'button', 'data-step': '1', 'aria-label': 'More players', text: '+' })
      ]),
      el('p', { class: 'hd-hint', id: id + '-roster-hint', text: 'Maximum players per team, ' + O.rosterSize.min + '–' + O.rosterSize.max + '. Applies to roster moves; current rosters aren’t trimmed or filled.' }),
      el('p', { class: 'hd-error', id: id + '-rosterSize-error', 'data-error': 'rosterSize' }),
      lockNote('rosterSize')
    ]);

    form.appendChild(el('div', { class: 'nd-rules-grid gss-grid' }, [
      el('section', { class: 'hd-panel gs-panel', 'aria-labelledby': id + '-h-comp' }, [
        el('h2', { class: 'hd-eyebrow', id: id + '-h-comp', text: 'Competition' }),
        segField('difficulty', 'Difficulty', Object.keys(O.difficulty).map(function (k) { return { value: k, label: O.difficulty[k].label }; })),
        rosterField
      ]),
      el('section', { class: 'hd-panel gs-panel', 'aria-labelledby': id + '-h-length' }, [
        el('h2', { class: 'hd-eyebrow', id: id + '-h-length', text: 'Game Length' }),
        selectField('quarterMinutes', 'Quarter Length', O.quarterMinutes.map(function (n) { return { value: n, label: n + ' minutes' + (n === Dy.DEFAULT_RULES.quarterMinutes ? ' (standard)' : '') }; })),
        selectField('overtimeMinutes', 'Overtime Length', O.overtimeMinutes.map(function (n) { return { value: n, label: n + ' minutes' + (n === Dy.DEFAULT_RULES.overtimeMinutes ? ' (standard)' : '') }; }))
      ]),
      el('section', { class: 'hd-panel gs-panel', 'aria-labelledby': id + '-h-hof' }, [
        el('h2', { class: 'hd-eyebrow', id: id + '-h-hof', text: 'Hall of Fame' }),
        el('p', { class: 'hd-hint', text: 'Retired players become eligible after a waiting period and are inducted once a year when their careers meet the standard. Changes apply from the next ceremony.' }),
        segField('hofEnabled', 'Hall of Fame', Object.keys(O.hofEnabled).map(function (k) { return { value: k, label: O.hofEnabled[k].label }; })),
        selectField('hofWait', 'Waiting Period', range(O.hofWait).map(function (n) { return { value: n, label: n + (n === 1 ? ' year' : ' years') + ' after retiring' + (n === Dy.DEFAULT_RULES.hofWait ? ' (standard)' : '') }; })),
        selectField('hofStandard', 'Induction Standard', Object.keys(O.hofStandard).map(function (k) { return { value: k, label: O.hofStandard[k].label }; })),
        selectField('hofTiming', 'Ceremony', Object.keys(O.hofTiming).map(function (k) { return { value: k, label: O.hofTiming[k].label }; }))
      ]),
      el('section', { class: 'hd-panel gs-panel', 'aria-labelledby': id + '-h-rivalries' }, [
        el('h2', { class: 'hd-eyebrow', id: id + '-h-rivalries', text: 'Rivalries' }),
        el('p', { class: 'hd-hint', text: 'Rivalries grow only from what happens in the league and appear in League › Rivalries. They don’t change how games are played; they can draw bigger crowds and make the news.' }),
        segField('rivalries', 'Rivalries', Object.keys(O.rivalries).map(function (k) { return { value: k, label: O.rivalries[k].label }; })),
        segField('rivalryTeams', 'Franchise Rivalries', Object.keys(O.rivalryTeams).map(function (k) { return { value: k, label: O.rivalryTeams[k].label }; })),
        segField('rivalryPlayers', 'Player Rivalries', Object.keys(O.rivalryPlayers).map(function (k) { return { value: k, label: O.rivalryPlayers[k].label }; })),
        segField('rivalryGeo', 'Geographic Rivalries', Object.keys(O.rivalryGeo).map(function (k) { return { value: k, label: O.rivalryGeo[k].label }; })),
        segField('rivalryGrowth', 'Rivalry Growth', Object.keys(O.rivalryGrowth).map(function (k) { return { value: k, label: O.rivalryGrowth[k].label }; })),
        segField('rivalryDecay', 'Rivalry Decay', Object.keys(O.rivalryDecay).map(function (k) { return { value: k, label: O.rivalryDecay[k].label }; })),
        segField('rivalryAttendance', 'Attendance & Fan Hype', Object.keys(O.rivalryAttendance).map(function (k) { return { value: k, label: O.rivalryAttendance[k].label }; })),
        segField('rivalryNews', 'Rivalry News', Object.keys(O.rivalryNews).map(function (k) { return { value: k, label: O.rivalryNews[k].label }; })),
        segField('rivalryTicker', 'Rivalry Ticker', Object.keys(O.rivalryTicker).map(function (k) { return { value: k, label: O.rivalryTicker[k].label }; })),
        seedField()
      ])
    ]));

    /* --- Scheduling (scripts/schedule-settings-ui.js) ------------------------ */
    var SSU = window.HDScheduleSettingsUI;
    var schedLocked = Dy.ruleLocked(save, 'seasonGames');
    var schedYear = schedLocked || save.calendar.phase === 'offseason' ? save.calendar.seasonYear + 1 : save.calendar.seasonYear;
    var curSched = window.HDSchedule.season(save, save.calendar.seasonYear);
    var sched = SSU.build({
      prefix: id, rules: next, teams: function () { return save.teams; }, lockNote: lockNote,
      season: function (v) {
        var nextLabel = window.HDSeason.labelOf((save.league.calendars && save.league.calendars[save.calendar.seasonYear + 1]) || window.HDSchedule.infoFor(save.calendar.seasonYear + 1, v || next));
        var changed = SSU.KEYS.some(function (k) { return String(sched ? sched.values()[k] : '') !== String(next[k] == null ? '' : next[k]); });
        // a calendar format change always waits for next season, with the scheduling changes made alongside it
        var fmtWaits = v && (v.calendarFormat || 'dual') !== (cur.calendarFormat || 'dual') && Dy.ruleLocked(save, 'calendarFormat');
        return { year: fmtWaits ? save.calendar.seasonYear + 1 : schedYear, confirmed: curSched,
          timing: schedLocked || fmtWaits ? (changed ? 'These scheduling changes will take effect next season (' + nextLabel + '). This season’s schedule, results and stats stay as they are.' : 'Changes made now take effect next season (' + nextLabel + ').')
            : save.calendar.phase === 'offseason' ? 'These settings shape the ' + nextLabel + ' schedule, made when the next season begins.'
            : 'No games have been played yet: saving a scheduling change rebuilds the ' + save.calendar.seasonLabel + ' schedule.' };
      },
      onChange: function () { if (typeof refresh === 'function' && initial != null) refresh('sched'); }
    });
    form.appendChild(el('div', { class: 'gss-category', 'aria-labelledby': id + '-h-scheduling' }, [
      el('div', { class: 'gss-category-head' }, [
        el('h2', { class: 'gss-category-title', id: id + '-h-scheduling', text: 'Scheduling' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-sched-defaults': '', text: 'Restore scheduling defaults' })
      ]),
      el('p', { class: 'gss-category-sub', text: 'Season length, opponents, the season calendar and the preseason. The summary updates as you change things; nothing is rebuilt until you save.' }),
      el('div', { class: 'nd-rules-grid gss-grid' }, sched.sections)
    ]));

    /* --- Playoffs (scripts/playoff-settings-ui.js) --------------------------- */
    var PSU = window.HDPlayoffSettingsUI;
    var pfLocked = Dy.ruleLocked(save, 'playoffRounds');
    var curPost = curSched && curSched.postseason;
    var pf = PSU.build({
      prefix: id + '-pf', rules: next, teams: function () { return save.teams; }, lockNote: lockNote,
      conferenceNames: function () { var o = {}; (save.league.conferences || []).forEach(function (c) { o[c.id] = c.name; }); return o; },
      calendar: function () {
        // this season's calendar when the change still applies to it, otherwise next season's projection
        var an = sched && sched.analysis(), c = !pfLocked && curSched && curSched.calendar && !curPost ? curSched.calendar : an && an.calendar;
        var inf = !pfLocked && curSched && curSched.calendar && !curPost ? window.HDSchedule.infoFor(save.calendar.seasonYear, cur) : an && an.calendarInfo;
        if (!c || !inf) return null;
        var sd = window.HDSeason.datesFor(inf);
        return { finale: c.finale, freeAgency: sd.freeAgency, draft: sd.draft };
      },
      timing: function () {
        var changed = PSU.KEYS.some(function (k) { return String(pf ? pf.values()[k] : '') !== String(next[k]); });
        if (pfLocked || curPost) return (changed ? 'These playoff changes will take effect next season (' + nextLabel + '). ' : 'Changes made now take effect next season (' + nextLabel + '). ') +
          'The ' + save.calendar.seasonLabel + ' postseason keeps the format it started with' + (curPost ? ', and completed series never change.' : '.');
        if (save.calendar.phase === 'offseason') return 'These settings shape the ' + nextLabel + ' postseason.';
        return 'The regular season hasn’t started: saving a playoff change applies it to the ' + save.calendar.seasonLabel + ' postseason.';
      },
      onChange: function () { if (typeof refresh === 'function' && initial != null) refresh('pf'); }
    });
    form.appendChild(el('div', { class: 'gss-category', 'aria-labelledby': id + '-h-playoffs' }, [
      el('div', { class: 'gss-category-head' }, [
        el('h2', { class: 'gss-category-title', id: id + '-h-playoffs', text: 'Playoffs' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-pf-defaults': '', text: 'Restore playoff defaults' })
      ]),
      el('p', { class: 'gss-category-sub', text: 'Rounds, series lengths, byes, the play-in tournament and seeding. The summary updates as you change things; nothing changes until you save.' }),
      el('div', { class: 'nd-rules-grid gss-grid pf-grid' }, pf.sections)
    ]));

    /* --- All-Star (scripts/all-star-settings-ui.js) --------------------------------- */
    var ASU = window.HDAllStarSettingsUI;
    var asLocked = Dy.ruleLocked(save, 'allStarBreak');
    var asg = ASU.build({
      prefix: id + '-as', rules: next, teams: function () { return save.teams; }, lockNote: lockNote,
      conferences: function () { return save.league.conferences || []; },
      allRules: function () { return Object.assign({}, next, sched ? sched.values() : {}, { rosterSize: Number(rosterInput.value) || next.rosterSize }); },
      year: function () { return asLocked || save.calendar.phase === 'offseason' ? save.calendar.seasonYear + 1 : save.calendar.seasonYear; },
      timing: function () {
        var changed = window.HDAllStarRules.KEYS.some(function (k) { return String(asg ? asg.values()[k] : '') !== String(next[k] == null ? '' : next[k]); });
        var evs = window.HDAllStar ? window.HDAllStar.events(save) : [], done = evs.some(function (e) { return e.done; });
        var played = evs.some(function (e) { return e.key === 'game' && e.done; }), announced = !!(save.allStar && save.allStar.seasons && save.allStar.seasons[save.calendar.seasonYear] && save.allStar.seasons[save.calendar.seasonYear].rosters);
        // All-Star Game and Team Assignment settings apply right away: teams when they're chosen, game settings when it's played
        var game = played ? 'This season’s All-Star Game has been played: All-Star Game, Team Assignment, competition and event changes apply next season.'
          : announced ? 'This season’s All-Star teams and competition fields are set: Team Assignment, roster-size and competition changes apply next season; All-Star Game and event-rule changes apply to this season’s games.'
          : 'All-Star Game, Team Assignment, competition and event changes apply to this season’s All-Star Weekend.';
        if (asLocked) return (changed ? 'These scheduling and host changes take effect next season (' + nextLabel + '). ' : 'Scheduling and host changes take effect next season (' + nextLabel + '). ') +
          'This season’s All-Star break, host city' + (done ? ', selections and results' : ' and selections') + ' stay as they are. ' + game;
        if (save.calendar.phase === 'offseason') return 'These settings shape the ' + nextLabel + ' All-Star Weekend, scheduled when the next season begins.';
        return 'No games have been played yet: saving a change to the break rebuilds the ' + save.calendar.seasonLabel + ' schedule; a host-city change keeps the games and picks the host again.';
      },
      onChange: function () { if (typeof refresh === 'function' && initial != null) refresh('as'); }
    });
    form.appendChild(el('div', { class: 'gss-category', 'aria-labelledby': id + '-h-allstar' }, [
      el('div', { class: 'gss-category-head' }, [
        el('h2', { class: 'gss-category-title', id: id + '-h-allstar', text: 'All-Star' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-as-defaults': '', text: 'Restore All-Star defaults' })
      ]),
      el('p', { class: 'gss-category-sub', text: 'All-Star Weekend: when the break falls, how long it lasts, which city hosts, the All-Star Game and how its teams are chosen. The summary updates as you change things; nothing changes until you save. Past All-Star history is always kept.' }),
      el('div', { class: 'nd-rules-grid gss-grid as-grid' }, asg.sections)
    ]));

    /* --- Personnel & Generation (scripts/personnel-settings-ui.js) ---------------- */
    var PeU = window.HDPersonnelSettingsUI;
    var ps = PeU.build({
      prefix: id + '-ps', rules: next, save: save,
      sizes: function () { var n = save.teams.length; return { players: n * (Number(rosterInput.value) || next.rosterSize), coaches: n, owners: n }; },
      onChange: function () { if (typeof refresh === 'function' && initial != null) refresh(); }
    });
    form.appendChild(el('div', { class: 'gss-category', 'aria-labelledby': id + '-h-personnel' }, [
      el('div', { class: 'gss-category-head' }, [
        el('h2', { class: 'gss-category-title', id: id + '-h-personnel', text: 'Personnel & Generation' })
      ]),
      el('p', { class: 'gss-category-sub', text: 'Who is generated as players, coaches and owners, set separately for each. Gender sets names, portraits and (players) height, never ability, potential, contracts, wealth or traits.' }),
      el('p', { class: 'ps-notice', role: 'note' }, [dom.icon('alert'), el('span', { text: window.HDPersonnel.NOTICE })]),
      el('div', { class: 'nd-rules-grid gss-grid ps-grid' }, ps.sections)
    ]));

    /* --- Draft & Lottery (scripts/draft-settings-ui.js) ----------------------------- */
    var DSU = window.HDDraftSettingsUI;
    var dsLocked = Dy.ruleLocked(save, 'draftRounds');
    var ds = DSU.build({
      prefix: id + '-ds', rules: next, save: save, teams: function () { return save.teams; }, lockNote: lockNote,
      allRules: function () { return pf ? pf.values() : {}; },
      timing: function () {
        var D0 = save.calendar.seasonYear + 1, y = save.draft && save.draft.years && save.draft.years[D0];
        var structure = dsLocked
          ? 'Draft structure (the draft, rounds and the lottery) is set for the ' + D0 + ' draft' + (seasonPhaseNow() ? '' : ' (its order is being decided)') + ': changes take effect with the ' + (D0 + 1) + ' draft, next season (' + nextLabel + ').'
          : 'Draft structure changes apply to the ' + D0 + ' draft.';
        var gen = y ? 'Prospect generation changes apply to the next class, revealed when the ' + nextLabel + ' season starts (the ' + D0 + ' class is already set).' : 'Prospect generation changes apply to the next class generated.';
        return structure + ' ' + gen + ' Pick trading, the Stepien Rule and the rookie scale apply immediately. Traded picks, signed contracts and draft history never change.';
      },
      onChange: function () { if (typeof refresh === 'function' && initial != null) refresh('ds'); }
    });
    function seasonPhaseNow() { return Dy.seasonInProgress(save); }
    form.appendChild(el('div', { class: 'gss-category', 'aria-labelledby': id + '-h-draft' }, [
      el('div', { class: 'gss-category-head' }, [
        el('h2', { class: 'gss-category-title', id: id + '-h-draft', text: 'Draft & Lottery' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-ds-defaults': '', text: 'Restore draft defaults' })
      ]),
      el('p', { class: 'gss-category-sub', text: 'The rookie draft, the lottery, prospect generation, draft-pick trading and rookie contracts. The preview and summary update as you change things; nothing changes until you save.' }),
      el('div', { class: 'nd-rules-grid gss-grid ds-grid' }, ds.sections)
    ]));

    /* --- Financial Rules (scripts/financial-settings-ui.js) ------------------------- */
    var FSU = window.HDFinancialSettingsUI;
    var fs = FSU.build({
      prefix: id + '-fs', rules: next, save: save, lockNote: lockNote,
      rosterSize: function () { return parseInt(rosterInput.value, 10) || next.rosterSize; },
      timing: function () {
        return inSeason ? 'The cap, tax and contract rules are fixed for the ' + save.calendar.seasonLabel + ' season: changes take effect in ' + nextLabel + '. Hardship exception changes apply immediately. Contracts already signed and tax already assessed never change.'
          : 'Changes apply immediately (no regular-season games yet this season). Contracts already signed never change.';
      },
      onChange: function () { if (typeof refresh === 'function' && initial != null) refresh('fs'); }
    });
    form.appendChild(el('div', { class: 'gss-category', 'aria-labelledby': id + '-h-fin' }, [
      el('div', { class: 'gss-category-head' }, [
        el('h2', { class: 'gss-category-title', id: id + '-h-fin', text: 'Financial Rules' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-fs-defaults': '', text: 'Restore financial defaults' })
      ]),
      el('p', { class: 'gss-category-sub', text: 'The salary cap, luxury tax, contract regulations and exceptions. The summary and payroll preview update as you change things; nothing changes until you save.' }),
      el('div', { class: 'nd-rules-grid gss-grid fs-grid' }, fs.sections)
    ]));

    /* --- Simulation Tendencies (scripts/tendencies-settings-ui.js) ------------------ */
    var TZU = window.HDTendenciesSettingsUI;
    var tz = TZU.build({
      prefix: id + '-tz', rules: next,
      testSave: function () { return save; },
      timing: function () { return 'Saved changes apply from the next game simulated. Games already played, and a game in progress, keep the settings they were played under; their box scores and play-by-play never change.'; },
      onChange: function () { if (typeof refresh === 'function' && initial != null) refresh('tz'); }
    });
    form.appendChild(el('div', { class: 'gss-category', 'aria-labelledby': id + '-h-tend' }, [
      el('div', { class: 'gss-category-head' }, [
        el('h2', { class: 'gss-category-title', id: id + '-h-tend', text: 'Tendencies' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-tz-defaults': '', text: 'Restore tendency defaults' })
      ]),
      el('p', { class: 'gss-category-sub', text: 'The league’s basketball environment: pace, shot selection, shooting, and how often blocks, steals, turnovers, rebounds, fouls and assists happen. The summary updates as you change things; nothing changes until you save.' }),
      el('div', { class: 'nd-rules-grid gss-grid tz-grid' }, tz.sections)
    ]));

    /* --- Player Life Events (scripts/life-settings-ui.js) ------------------------------ */
    var LFU = window.HDLifeSettingsUI;
    var lf = LFU.build({
      prefix: id + '-lf', rules: next, save: save,
      classSize: function (r) { return window.HDDraftRules.classSize(Object.assign({}, save.league.rules, r), save.teams.length); },
      onChange: function () { if (typeof refresh === 'function' && initial != null) refresh('lf'); }
    });
    form.appendChild(el('div', { class: 'gss-category', 'aria-labelledby': id + '-h-life' }, [
      el('div', { class: 'gss-category-head' }, [
        el('h2', { class: 'gss-category-title', id: id + '-h-life', text: 'Player Life Events' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-lf-defaults': '', text: 'Restore life event defaults' })
      ]),
      el('p', { class: 'gss-category-sub', text: 'Basketball families: how often new players arrive as the sibling, son or daughter of someone in the league’s history. Nothing changes until you save.' }),
      el('div', { class: 'nd-rules-grid gss-grid lf-grid' }, lf.sections)
    ]));

    /* --- League Events (scripts/life-settings-ui.js, group 'league') ------------------------ */
    var le = LFU.build({
      group: 'league', prefix: id + '-le', rules: next, save: save,
      onChange: function () { if (typeof refresh === 'function' && initial != null) refresh('le'); }
    });
    form.appendChild(el('div', { class: 'gss-category', 'aria-labelledby': id + '-h-league-events' }, [
      el('div', { class: 'gss-category-head' }, [
        el('h2', { class: 'gss-category-title', id: id + '-h-league-events', text: 'League Events' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-le-defaults': '', text: 'Restore league event defaults' })
      ]),
      el('p', { class: 'gss-category-sub', text: 'Rare events that touch the whole league. Nothing changes until you save.' }),
      el('div', { class: 'nd-rules-grid gss-grid lf-grid' }, le.sections)
    ]));

    var status = el('p', { class: 'gss-status', role: 'status', 'aria-live': 'polite' });
    var dirtyNote = el('span', { class: 'gss-dirty', hidden: true, text: 'Unsaved changes' });
    var saveBtn = el('button', { class: 'hd-btn is-primary', type: 'submit', disabled: true, text: 'Save changes' });
    form.appendChild(el('div', { class: 'gss-actions' }, [
      dirtyNote,
      el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-defaults': '', text: 'Reset to defaults' }),
      el('button', { class: 'hd-btn', type: 'button', 'data-discard': '', disabled: true, text: 'Discard' }),
      saveBtn
    ]));
    form.appendChild(status);
    container.appendChild(form);

    /* --- display settings ------------------------------------------------ */
    container.appendChild(el('section', { class: 'hd-panel gs-panel gss-display', 'aria-labelledby': id + '-h-display' }, [
      el('div', null, [
        el('h2', { class: 'hd-eyebrow', id: id + '-h-display', text: 'Display' }),
        el('p', { class: 'gss-display-text', text: 'Theme and text size apply to every dynasty on this device.' })
      ]),
      el('button', { class: 'hd-btn', type: 'button', 'data-app-settings': '', text: 'Theme & text size' })
    ]));

    /* --- Play-by-Play Style (this dynasty; saved right away; scripts/pbp-broadcast.js) --- */
    if (window.HDBroadcast) {
      var Bc = window.HDBroadcast, cur = Bc.style(save), styleSel = el('select', { class: 'hd-select', id: id + '-pbp-style', 'data-pbp-style': '', 'aria-labelledby': id + '-h-pbp', 'aria-describedby': id + '-pbp-style-detail' },
        Object.keys(Bc.STYLES).map(function (k) { return el('option', { value: k, text: Bc.STYLES[k].label, selected: k === cur }); }));
      container.appendChild(el('section', { class: 'hd-panel gs-panel gss-display gss-pbp', 'aria-labelledby': id + '-h-pbp' }, [
        el('div', null, [
          el('h2', { class: 'hd-eyebrow', id: id + '-h-pbp', text: 'Play-by-Play Style' }),
          el('p', { class: 'gss-display-text', id: id + '-pbp-style-detail', text: Bc.STYLES[cur].detail + ' Both styles show the same plays and stats.' })
        ]),
        el('div', { class: 'hd-select-wrap' }, [styleSel])
      ]));
      styleSel.addEventListener('change', function () {
        if (busy) { styleSel.value = cur; return; }
        var copy = window.HDDynasty.editableCopy(save);
        copy.display = Object.assign({}, copy.display, { pbpStyle: styleSel.value });
        persist(copy, 'Play-by-Play Style: ' + Bc.STYLES[styleSel.value].label + '.');
      });
    }

    /* --- Commissioner Mode (saved right away; scripts/commissioner-ui.js) --- */
    if (window.HDCommissionerUI) {
      container.appendChild(window.HDCommissionerUI.settingsSection(save, {
        persist: function (copy, message) { return persist(copy, message); },
        restore: function (key, after, message) {
          status.textContent = 'Restoring…';
          return window.HDSaves.restoreSnapshot(save.id, key).then(function (restored) {
            if (after) return persist(after(restored), message || 'Restored.');
            ctx.replaceSave(restored); rerender(restored, 'Recovery point restored.');
          })
            .catch(function (err) { status.textContent = 'The recovery point couldn’t be restored. ' + (err && err.message ? err.message : ''); status.classList.add('is-error'); });
        }
      }));
    }

    /* --- behaviour ----------------------------------------------------- */
    function values() {
      var v = {};
      form.querySelectorAll('[data-rule]').forEach(function (inp) {
        var k = inp.getAttribute('data-rule');
        if (SSU.KEYS.indexOf(k) !== -1 || DSU.KEYS.indexOf(k) !== -1 || FSU.KEYS.indexOf(k) !== -1) return;
        if (inp.type === 'radio') { if (inp.checked) v[k] = inp.value; }
        else v[k] = inp.value;
      });
      return Object.assign(v, sched.values(), pf.values(), asg.values(), ps.values(), ds.values(), fs.values(), tz.values(), lf.values(), le.values());
    }
    var initial = null;
    initial = JSON.stringify(Dy.validateRules(values()).values);

    // from: 'sched' / 'pf' when that component just refreshed itself (it isn't asked again)
    var inRefresh = false;
    function refresh(from) {
      if (!inRefresh) {
        inRefresh = true;
        try { if (from !== 'sched') sched.refresh(); if (from !== 'pf') pf.refresh(); if (from !== 'as') asg.refresh(); if (from !== 'ds') ds.refresh(); if (from !== 'fs') fs.refresh(); if (from !== 'tz') tz.refresh(); if (from !== 'lf') lf.refresh(); if (from !== 'le') le.refresh(); } finally { inRefresh = false; }
      }
      var check = Dy.validateRules(values());
      var v = check.values;
      form.querySelector('[data-detail="difficulty"]').textContent = (O.difficulty[v.difficulty] || {}).detail || '';
      var gl = Dy.gameLength(v);
      form.querySelector('[data-detail="quarterMinutes"]').textContent = 'Regulation: ' + gl.regulation + '-minute games (4 × ' + gl.quarter + '). Rotations share ' + gl.pool + ' minutes.';
      form.querySelector('[data-detail="overtimeMinutes"]').textContent = 'Each overtime period, if the game is tied after regulation.';
      ['hofEnabled', 'hofStandard', 'hofTiming', 'rivalries', 'rivalryTeams', 'rivalryPlayers', 'rivalryGeo', 'rivalryGrowth', 'rivalryDecay', 'rivalryAttendance', 'rivalryNews', 'rivalryTicker'].forEach(function (k) { form.querySelector('[data-detail="' + k + '"]').textContent = (O[k][v[k]] || {}).detail || ''; });
      form.querySelector('[data-detail="hofWait"]').textContent = 'Years between a player’s retirement and the first ceremony they can be inducted at.';
      var dirty = JSON.stringify(v) !== initial;
      dirtyNote.hidden = !dirty;
      saveBtn.disabled = !dirty;
      form.querySelector('[data-discard]').disabled = !dirty;
      return check;
    }

    function showErrors(errors) {
      form.querySelectorAll('[data-error]').forEach(function (p) {
        var k = p.getAttribute('data-error');
        p.textContent = errors[k] || '';
        var inp = form.querySelector('#' + id + '-' + k);
        if (inp) inp.setAttribute('aria-invalid', errors[k] ? 'true' : 'false');
      });
    }

    function rerender(s, message) {
      container.textContent = '';
      render(container, s, ctx);
      var st = container.querySelector('.gss-status');
      if (st && message) { st.textContent = message; st.classList.add('is-visible'); }
    }

    function summary(res, after) {
      var parts = [];
      res.applied.forEach(function (a) { parts.push(Dy.RULE_LABELS[a.key] + ' is now ' + Dy.ruleValueLabel(a.key, a.to) + '.'); });
      if (res.regenerated) parts.push('The ' + save.calendar.seasonLabel + ' schedule was rebuilt.');
      var sv = after || save, nl = window.HDSeason.labelOf(window.HDSchedule.infoFor(sv.calendar.seasonYear + 1, Dy.nextSeasonRules(sv)));   // next season, in its new format
      res.scheduled.forEach(function (a) { parts.push(Dy.RULE_LABELS[a.key] + ' changes to ' + Dy.ruleValueLabel(a.key, a.to) + ' in ' + nl + '.'); });
      res.cancelled.forEach(function (a) { parts.push('Scheduled ' + Dy.RULE_LABELS[a.key].toLowerCase() + ' change cancelled.'); });
      if (res.applied.some(function (a) { return a.key === 'quarterMinutes'; }) && save.rotations && Object.keys(save.rotations).length) {
        parts.push('Saved rotations were scaled to the new game length: review them in Rotations.');
      }
      return parts.join(' ') || 'No changes.';
    }

    // Persist a modified copy; the shell adopts it only once it's saved.
    var busy = false;   // a save in flight: this form's save is about to be replaced, so nothing else may build on it
    function persist(copy, message) {
      busy = true;
      saveBtn.disabled = true;
      status.textContent = 'Saving…';
      return window.HDSaves.update(copy).then(function () {
        ctx.replaceSave(copy);
        rerender(copy, message);
      }).catch(function (err) {
        status.textContent = 'Your changes weren’t saved. ' + (err && err.message ? err.message : '');
        status.classList.add('is-error');
        saveBtn.disabled = false;
        busy = false;
      });
    }

    form.addEventListener('input', function (e) { if (!e.target.closest('.sch-panel')) refresh(); });   // (the draft panels are .sch-panel too)
    form.addEventListener('change', function (e) { if (!e.target.closest('.sch-panel')) refresh(); });   // the scheduling and playoff panels refresh themselves

    form.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || busy) return;
      var step = b.getAttribute('data-step');
      if (step) {
        var n = parseInt(rosterInput.value, 10);
        n = isNaN(n) ? Dy.DEFAULT_RULES.rosterSize : n + Number(step);
        rosterInput.value = String(Math.min(O.rosterSize.max, Math.max(O.rosterSize.min, n)));
        refresh();
        return;
      }
      if (b.hasAttribute('data-discard')) { rerender(save, 'Changes discarded.'); container.querySelector('h1').focus({ preventScroll: true }); return; }
      if (b.hasAttribute('data-sched-defaults')) {
        var fmtNow = sched.values().calendarFormat;      // the calendar format is kept
        sched.set(Object.assign({}, values(), SSU.standardRules(fmtNow)));
        status.textContent = SSU.standardText(fmtNow) + ' Save to apply it.';
        return;
      }
      if (b.hasAttribute('data-as-defaults')) {
        asg.set(Dy.DEFAULT_RULES);
        status.textContent = ASU.DEFAULT_TEXT + ' Save to apply them.';
        return;
      }
      if (b.hasAttribute('data-ds-defaults')) {
        ds.set(Dy.DEFAULT_RULES);
        status.textContent = DSU.DEFAULT_TEXT + ' Save to apply them.';
        return;
      }
      if (b.hasAttribute('data-tz-defaults')) {
        tz.set(Dy.DEFAULT_RULES);
        refresh('tz');
        status.textContent = TZU.DEFAULT_TEXT + ' Save to apply them.';
        return;
      }
      if (b.hasAttribute('data-le-defaults')) {
        le.set(Dy.DEFAULT_RULES);
        refresh('le');
        status.textContent = LFU.LEAGUE_DEFAULT_TEXT + ' Save to apply them.';
      }
      if (b.hasAttribute('data-lf-defaults')) {
        lf.set(Dy.DEFAULT_RULES);
        refresh('lf');
        status.textContent = LFU.DEFAULT_TEXT + ' Save to apply them.';
        return;
      }
      if (b.hasAttribute('data-fs-defaults')) {
        fs.set(Dy.DEFAULT_RULES);
        status.textContent = FSU.DEFAULT_TEXT + ' Save to apply them.';
        return;
      }
      if (b.hasAttribute('data-pf-defaults')) {
        pf.set(PSU.defaults());
        status.textContent = PSU.DEFAULT_TEXT + ' Save to apply it.';
        return;
      }
      if (b.hasAttribute('data-defaults')) {
        var d = Dy.DEFAULT_RULES;
        sched.set(d);
        pf.set(d);
        asg.set(d);
        ps.set(d);
        ds.set(d);
        fs.set(d);
        tz.set(d);
        lf.set(d);
        le.set(d);
        form.querySelector('[data-rule="difficulty"][value="' + d.difficulty + '"]').checked = true;
        rosterInput.value = String(d.rosterSize);
        form.querySelector('[data-rule="quarterMinutes"]').value = String(d.quarterMinutes);
        form.querySelector('[data-rule="overtimeMinutes"]').value = String(d.overtimeMinutes);
        ['hofWait', 'hofStandard', 'hofTiming'].forEach(function (k) { form.querySelector('[data-rule="' + k + '"]').value = String(d[k]); });
        form.querySelector('[data-rule="hofEnabled"][value="' + d.hofEnabled + '"]').checked = true;
        ['rivalries', 'rivalryTeams', 'rivalryPlayers', 'rivalryGeo', 'rivalryGrowth', 'rivalryDecay', 'rivalryAttendance', 'rivalryNews', 'rivalryTicker'].forEach(function (k) { form.querySelector('[data-rule="' + k + '"][value="' + d[k] + '"]').checked = true; });
        showErrors({});
        refresh();
        status.textContent = 'Defaults filled in. Save to apply them.';
        return;
      }
      if (b.hasAttribute('data-seed-add')) {
        var sa = form.querySelector('[data-seed="a"]').value, sb = form.querySelector('[data-seed="b"]').value, lv = form.querySelector('[data-seed="level"]').value;
        var err = form.querySelector('[data-seed-error]');
        if (!sa || !sb || sa === sb) { err.textContent = 'Choose two different franchises.'; return; }
        var sc = window.HDDynasty.editableCopy(save), out = window.HDRivalries.seed(sc, sa, sb, lv);
        if (!out.ok) { err.textContent = out.reason === 'already' ? 'Those franchises’ rivalry is already at that level or higher.' : 'That rivalry can’t be set.'; return; }
        var na = (save.teams.filter(function (t) { return t.id === sa; })[0] || {}).fullName, nb = (save.teams.filter(function (t) { return t.id === sb; })[0] || {}).fullName;
        persist(sc, 'Starting rivalry set: ' + na + ' and ' + nb + '.');
        return;
      }
      var key = b.getAttribute('data-cancel');
      if (key) {
        var copy = window.HDDynasty.editableCopy(save);
        Dy.cancelPendingRule(copy, key);
        persist(copy, 'Scheduled ' + Dy.RULE_LABELS[key].toLowerCase() + ' change cancelled.');
      }
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var check = refresh();
      var sr = sched.refresh(), pr = pf.refresh(), ar = asg.refresh(), dr = ds.refresh(), fr = fs.refresh(), tr = tz.refresh(), lr = lf.refresh(), ler = le.refresh();
      if (!check.valid || Object.keys(sr.errors).length || Object.keys(pr.errors).length || Object.keys(ar.errors).length || Object.keys(dr.errors).length || Object.keys(fr.errors).length || Object.keys(tr.errors).length || Object.keys(lr.errors).length || Object.keys(ler.errors).length) {
        showErrors(Object.assign({}, check.errors, sr.errors));
        pf.showErrors(pr.errors);
        asg.showErrors(Object.assign({}, check.errors, ar.errors));
        ps.showErrors(check.errors);
        ds.showErrors(Object.assign({}, check.errors, dr.errors));
        fs.showErrors(Object.assign({}, check.errors, fr.errors));
        tz.showErrors(Object.assign({}, check.errors, tr.errors));
        lf.showErrors(Object.assign({}, check.errors, lr.errors));
        le.showErrors(Object.assign({}, check.errors, ler.errors));
        if (pf.focusError() || asg.focusError() || ds.focusError() || fs.focusError() || tz.focusError() || lf.focusError() || le.focusError()) return;
        var first = form.querySelector('[aria-invalid="true"]');
        if (first) first.focus();
        return;
      }
      var copy = window.HDDynasty.editableCopy(save);
      var res = Dy.changeRules(copy, values());
      if (!res.ok && res.needsConfirmation) {
        // in season: a game-length change asks first, then applies from the next game
        var gl = Dy.gameLength(check.values), was = Dy.gameLength(save.league.rules);
        var ok = window.confirm('Change the game length from ' + was.quarter + '-minute to ' + gl.quarter + '-minute quarters (' + gl.regulation + '-minute games) with ' +
          gl.overtime + '-minute overtime?\n\nIt applies from the next game. Games already played or in progress keep their length and stats. ' +
          (gl.quarter !== was.quarter ? 'Saved rotations are scaled to the new ' + gl.pool + '-minute pool for you to review.' : ''));
        if (!ok) { status.textContent = 'Game length not changed.'; return; }
        copy = window.HDDynasty.editableCopy(save);
        res = Dy.changeRules(copy, values(), { confirmGameLength: true });
      }
      if (!res.ok) {
        showErrors(res.errors);
        sched.showErrors(res.errors);
        pf.showErrors(res.errors);
        asg.showErrors(res.errors);
        ps.showErrors(res.errors);
        ds.showErrors(res.errors);
        fs.showErrors(res.errors);
        tz.showErrors(res.errors);
        lf.showErrors(res.errors);
        le.showErrors(res.errors);
        if (asg.focusError() || pf.focusError() || ds.focusError() || fs.focusError() || tz.focusError() || lf.focusError() || le.focusError()) return;
        var bad = form.querySelector('#' + id + '-' + Object.keys(res.errors)[0]);
        if (bad) bad.focus();
        return;
      }
      showErrors({});
      asg.showErrors({});
      ps.showErrors({});
      ds.showErrors({});
      fs.showErrors({});
      tz.showErrors({});
      lf.showErrors({});
      le.showErrors({});
      persist(copy, summary(res, copy));
    });

    container.querySelector('[data-app-settings]').addEventListener('click', function () { ctx.openAppSettings(); });
    refresh();
  }

  window.HDGameSettings = { render: render };
})();
