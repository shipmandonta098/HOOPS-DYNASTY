/* ==========================================================================
   HOOPS DYNASTY — in-game shell (front office layout)
   Sidebar navigation on desktop, slide-out drawer on phones, a top bar
   with simulation controls, and the section router. Sections render from
   the active dynasty save only.

   HDGameShell.init({
     root,                 // #dashboard-screen
     onExit(save),         // Save & Exit -> Promise (persist, go to title)
     onSettings(),         // open the global Settings screen
     onSectionChange(id)   // let the page router record the section
   }) -> { open(save, sectionId), currentId(), currentSave(), clear() }

   Adding a section = one entry in SECTIONS with a render(container, save).
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;

  function D() { return window.HDDynasty; }

  /* --- Section renderers -------------------------------------------------- */

  function sectionHeader(save, title, sub) {
    var team = D().userTeam(save);
    return el('header', { class: 'gs-section-head' }, [
      el('p', { class: 'hd-eyebrow', text: team.fullName + ' · ' + save.calendar.seasonLabel }),
      el('h1', { class: 'gs-section-title', tabindex: '-1', text: title }),
      sub ? el('p', { class: 'gs-section-sub', text: sub }) : null
    ]);
  }

  /* --- Roster: any team, any season with data ----------------------------- */

  // Which roster is being viewed; resets when a different dynasty opens.
  var rosterView = { saveId: null, teamId: null, seasonYear: null };

  function bornLabel(iso) { return window.HDSeason.formatDate(iso, 'medium'); }

  // Flag of the PRIMARY nationality; full names (incl. a second
  // nationality) in the tooltip and accessible label.
  function flag(p) {
    var Bio = window.HDPlayerBio;
    var name = Bio.countryName(p.nationality);
    var full = name + (p.secondaryNationality ? ' (also ' + Bio.countryName(p.secondaryNationality) + ')' : '');
    return el('span', { class: 'gs-country', title: full, 'aria-label': 'Nationality: ' + full }, [
      el('span', { class: 'hd-flag', html: window.HDFlags.svg(p.nationality) }),
      el('span', { 'aria-hidden': 'true', text: name })
    ]);
  }

  function renderRoster(container, save, ctx) {
    if (rosterView.saveId !== save.id) {
      rosterView = { saveId: save.id, teamId: save.userTeamId, seasonYear: save.calendar.seasonYear };
    }
    var seasons = D().rosterSeasons(save);
    if (!seasons.some(function (x) { return x.seasonYear === rosterView.seasonYear; })) rosterView.seasonYear = save.calendar.seasonYear;

    container.appendChild(sectionHeader(save, 'Roster'));

    // Team picker: grouped by conference, your team first and labelled.
    var teamSelect = el('select', { class: 'hd-select', id: 'gs-roster-team' });
    (save.league.conferences || []).forEach(function (conf) {
      var group = el('optgroup', { label: conf.name });
      save.teams.filter(function (t) { return t.conference === conf.id; })
        .sort(function (a, b) { return a.fullName.localeCompare(b.fullName); })
        .forEach(function (t) {
          group.appendChild(el('option', { value: t.id, text: t.fullName + (t.id === save.userTeamId ? ' (Your Team)' : '') }));
        });
      teamSelect.appendChild(group);
    });
    teamSelect.value = rosterView.teamId;

    var seasonSelect = el('select', { class: 'hd-select', id: 'gs-roster-season', 'aria-describedby': 'gs-roster-season-hint' });
    seasons.forEach(function (x) {
      seasonSelect.appendChild(el('option', { value: String(x.seasonYear), text: x.seasonLabel + (x.current ? ' (Current)' : '') }));
    });
    seasonSelect.value = String(rosterView.seasonYear);

    var mine = el('button', { class: 'hd-btn is-quiet gs-roster-mine', type: 'button', text: 'My Team' });
    // the franchise's history (Team History): every screen that opens a team page leads here too
    var history = el('button', { class: 'hd-btn is-quiet gs-roster-history', type: 'button', text: 'Franchise history' });
    // the Watch List star for the team on screen
    var starHost = el('span', { class: 'gs-roster-star' });
    function drawStar() {
      starHost.textContent = '';
      var t = (save.teams || []).filter(function (x) { return x.id === rosterView.teamId; })[0];
      if (t && window.HDWatchListUI) starHost.appendChild(window.HDWatchListUI.star('team', t.id, t.fullName, { className: 'is-large' }));
    }

    container.appendChild(el('div', { class: 'gs-roster-tools' }, [
      el('div', { class: 'gs-roster-field gs-roster-field-team' }, [
        el('label', { class: 'gs-roster-label', for: 'gs-roster-team', text: 'Team' }),
        el('div', { class: 'hd-select-wrap' }, [teamSelect])
      ]),
      el('div', { class: 'gs-roster-field' }, [
        el('label', { class: 'gs-roster-label', for: 'gs-roster-season', text: 'Season' }),
        el('div', { class: 'hd-select-wrap' }, [seasonSelect])
      ]),
      mine,
      history,
      starHost
    ]));
    container.appendChild(el('p', { class: 'gs-roster-hint', id: 'gs-roster-season-hint',
      text: seasons.length > 1 ? 'Past seasons show each roster as it stood at season’s end.' : 'Past seasons will appear here as your dynasty moves through each season.' }));

    var body = el('div', { class: 'gs-roster-body', 'aria-live': 'polite' });
    container.appendChild(body);

    function update() {
      rosterView.teamId = teamSelect.value;
      rosterView.seasonYear = Number(seasonSelect.value);
      mine.hidden = rosterView.teamId === save.userTeamId;
      drawStar();
      renderRosterBody(body, save, ctx);
    }
    teamSelect.addEventListener('change', update);
    seasonSelect.addEventListener('change', update);
    mine.addEventListener('click', function () { teamSelect.value = save.userTeamId; update(); teamSelect.focus(); });
    history.addEventListener('click', function () {
      if (!window.HDTeamHistoryUI || !ctx || !ctx.go) return;
      window.HDTeamHistoryUI.showTeam(save, rosterView.teamId, null);
      ctx.go('team-history');
    });
    update();
  }

  function renderRosterBody(body, save, ctx) {
    var R = window.HDRoster;
    var Bio = window.HDPlayerBio;
    var team = save.teams.filter(function (t) { return t.id === rosterView.teamId; })[0];
    var data = D().rosterFor(save, team.id, rosterView.seasonYear);
    var season = D().rosterSeasons(save).filter(function (x) { return x.seasonYear === rosterView.seasonYear; })[0];
    var jersey = { primary: dom.hex(team.colors.primary), secondary: dom.hex(team.colors.secondary) };
    var conf = (save.league.conferences || []).filter(function (x) { return x.id === team.conference; })[0];
    var overall = data.current ? D().teamOverall(team) : R.teamOverall(data.players);

    var starterPos = {};
    R.POSITIONS.forEach(function (pos) { if (data.lineup[pos]) starterPos[data.lineup[pos]] = pos; });
    var players = data.players.slice().sort(function (a, b) {
      var sa = starterPos[a.id], sb = starterPos[b.id];
      if (sa && sb) return R.POSITIONS.indexOf(sa) - R.POSITIONS.indexOf(sb);
      if (sa) return -1;
      if (sb) return 1;
      return b.overall - a.overall || a.lastName.localeCompare(b.lastName);
    });

    body.textContent = '';
    body.style.setProperty('--team-c1', dom.hex(team.colors.primary));
    body.appendChild(el('div', { class: 'gs-roster-team' }, [
      el('img', { src: team.logo, alt: '', width: 48, height: 48 }),
      el('div', { class: 'gs-roster-team-text' }, [
        el('p', { class: 'gs-roster-team-name' }, [
          el('span', { text: team.fullName }),
          team.id === save.userTeamId ? el('span', { class: 'gs-roster-you', text: 'Your Team' }) : null
        ]),
        el('p', { class: 'gs-roster-team-meta' }, [
          [(season ? season.seasonLabel : ''), players.length + ' players'].filter(Boolean).join(' · ') + ' · Team overall ',
          window.HDRatings.el(overall, { className: 'gs-team-ovr' }),
          conf ? ' · ' + conf.name : null
        ])
      ])
    ]));

    if (!players.length) {
      body.appendChild(el('p', { class: 'db-empty', text: 'No roster on record for this team in the selected season.' }));
      return;
    }

    // Morale (current season only): Locker Room panel + a smiley per player
    var morale = null, captainId = null;
    if (data.current && window.HDMorale && save.morale) {
      morale = window.HDMorale.evaluateTeam(save, team.id).players;
      captainId = save.morale.captains[team.id];
      var mine = team.id === save.userTeamId && ctx && ctx.replaceSave;
      body.appendChild(window.HDMoraleUI.lockerRoomPanel(save, team.id, mine ? {
        onCaptainChange: function (playerId) {
          var copy = window.HDDynasty.editableCopy(save);
          window.HDMorale.setCaptain(copy, team.id, playerId);
          window.HDSaves.update(copy).then(function () {
            ctx.replaceSave(copy);
            renderRosterBody(body, copy, ctx);
            var sel = body.querySelector('#lr-captain');
            if (sel) sel.focus();
          });
        }
      } : null));
    }

    // Head coach for the viewed season (archived seasons keep their coach)
    var Co = window.HDCoaches;
    var coachId = !Co || !save.coaches ? null : data.current ? save.coaches.byTeam[team.id]
      : ((save.rosterHistory || []).filter(function (h) { return h.seasonYear === rosterView.seasonYear; })[0] || {}).coaches;
    if (coachId && typeof coachId === 'object') coachId = coachId[team.id];
    var coach = coachId ? Co.get(save, coachId) : null;
    if (coach) {
      var St = window.HDStaff;
      var mineTeam = data.current && team.id === save.userTeamId;
      var lob = mineTeam ? Co.lobbying(save, team.id) : null;
      var asst = data.current && St && save.coaches.assistantsByTeam ? St.assistants(save, team.id) : [];
      var interim = !!coach.interim;
      body.appendChild(el('section', { class: 'hd-panel gs-panel gs-coach', 'aria-label': 'Coaching staff' }, [
        el('div', { class: 'gs-coach-main' }, [
          dom.portrait(coach.portrait, { className: 'gs-coach-portrait' }),
          el('div', { class: 'gs-coach-text' }, [
            el('p', { class: 'hd-eyebrow gs-coach-role' }, [document.createTextNode(interim ? 'Interim Head Coach' : 'Head Coach'),
              interim ? el('span', { class: 'gs-coach-interim', text: 'Searching for a replacement' }) : null]),
            el('button', { class: 'gs-player-name pp-trigger gs-coach-name', type: 'button', 'data-coach-id': coach.id, 'aria-haspopup': 'dialog',
              'aria-label': 'View coach profile: ' + Co.fullName(coach), text: Co.fullName(coach) }),
            el('p', { class: 'gs-coach-sub', text: Co.summary(coach) }),
            lob ? el('p', { class: 'gs-coach-lobby', text: lob.text }) : null,
            interim && mineTeam && ctx && ctx.replaceSave ? el('button', { class: 'hd-btn is-primary gs-coach-hire', type: 'button', 'data-hire-head': '', 'aria-haspopup': 'dialog', text: 'Hire a Head Coach' }) : null
          ]),
          el('span', { class: 'gs-coach-ovr' }, [window.HDRatings.el(Co.overall(coach), { tag: 'strong', label: 'Coaching overall' }), el('span', { text: 'OVR', 'aria-hidden': 'true' })])
        ]),
        asst.length ? el('div', { class: 'gs-staff' }, [
          el('p', { class: 'hd-eyebrow gs-staff-title', text: 'Assistant Coaches' }),
          el('ul', { class: 'gs-staff-list' }, asst.map(function (a) {
            return el('li', { class: 'gs-staff-item' }, [
              el('button', { class: 'gs-player-name pp-trigger gs-staff-name', type: 'button', 'data-coach-id': a.id, 'aria-haspopup': 'dialog', text: Co.fullName(a) }),
              el('span', { class: 'gs-staff-traits', text: a.assistant.traits.map(function (t) { return St.TRAITS[t].label; }).join(' · ') }),
              window.HDRatings.el(St.assistantOverall(a), { className: 'gs-staff-ovr', label: 'Assistant overall' })
            ]);
          }))
        ]) : null
      ]));
      var hireBtn = body.querySelector('[data-hire-head]');
      if (hireBtn) hireBtn.addEventListener('click', function () { openHiring(save, team, ctx, body); });
    }

    // Last offseason's rating changes (current season only; scripts/development-ui.js)
    if (data.current && window.HDDevelopmentUI) {
      var devPanel = window.HDDevelopmentUI.rosterPanel(save, team.id);
      if (devPanel) body.appendChild(devPanel);
    }

    var head = [
      ['Player', 'gs-sticky'], ['Pos'], ['OVR', 'is-num'], ['POT', 'is-num'], ['Age', 'is-num'],
      ['Born'], ['Ht', 'is-num'], ['Wt', 'is-num'], ['Exp', 'is-num', 'Seasons of league experience (R = rookie)'],
      ['Country'], ['College'], ['Salary', 'is-num', 'Salary for the season (player contract)'], ['Thru', null, 'Last season of the contract']
    ];
    // Contract money for the viewed season (scripts/contracts.js)
    var K = window.HDContracts;
    function salaryCells(p) {
      if (!K || !save.contracts) return [el('td', { class: 'is-num gs-muted-cell', text: '—' }), el('td', { class: 'gs-muted-cell', text: '—' })];
      var hit = null, thru = null;
      K.contractsOf(save, p.id).forEach(function (c) {
        var y = K.yearFor(c, rosterView.seasonYear);
        if (y && y.optionStatus !== 'declined') { hit = (hit || 0) + y.salary; thru = c; }
      });
      var last = thru ? thru.years.filter(function (y) { return y.optionStatus !== 'declined'; }).slice(-1)[0] : null;
      var tags = last && window.HDFinancesUI ? window.HDFinancesUI.tagsFor(last, thru).filter(function (t) { return t !== 'EXT'; }) : [];
      if (thru && thru.term) {                                // 10-day deal: the term's end date
        return [el('td', { class: 'is-num', text: hit == null ? '—' : window.HDFinance.money(hit) }),
          el('td', { title: (tags[0] === 'H10D' ? 'Hardship 10-day contract' : '10-day contract') + ' through ' + window.HDSeason.formatDate(thru.term.end, 'medium'),
            text: tags[0] + ' · ' + window.HDSeason.formatDate(thru.term.end, 'medium') })];
      }
      return [
        el('td', { class: 'is-num', text: hit == null ? '—' : window.HDFinance.money(hit) }),
        el('td', { title: last ? 'Contract runs through ' + window.HDSeason.label(last.seasonYear) + (tags.length ? ' (' + tags.join(', ') + ' in the final season)' : '') : null,
          text: last ? window.HDSeason.label(last.seasonYear) + (tags.length ? ' ' + tags.join('/') : '') : '—' })
      ];
    }
    // Injured (current season): OUT / DTD tag with the injury and its timeline (scripts/injuries.js)
    function injuryTag(p) {
      var I = window.HDInjuries, st = data.current && I ? I.status(save, p) : null;
      if (!st) return null;
      var text = I.name(st.code, st.side) + ', ' + st.label;
      return el('span', { class: 'hd-inj-tag' + (st.dayToDay ? ' is-dtd' : ''), title: 'Injured: ' + text, 'aria-label': 'Injured: ' + text, text: st.dayToDay ? 'DTD' : 'OUT' });
    }
    // Suspended (current season; scripts/suspensions.js): SUSP with the games left
    function suspensionTag(p) {
      var S = data.current && window.HDSuspensions && save.suspensions ? window.HDSuspensions : null, x = S ? S.active(save, p.id) : null;
      if (!x) return null;
      var text = S.label(x);
      return el('span', { class: 'hd-inj-tag is-susp', title: text, 'aria-label': text, text: 'SUSP' });
    }
    // Pregnancy and maternity (current season; scripts/maternity.js): a status tag, never the injury tag
    var Mat = data.current && window.HDMaternity && save.maternity ? window.HDMaternity : null;
    var MAT_TAG = { expecting: 'EXP', leave: 'LEAVE', recovery: 'LEAVE', returning: 'RTN' };
    function monthYear(d) { var x = window.HDSeason.parseDate(d); return x ? window.HDSeason.MONTHS[x.month - 1] + ' ' + x.year : '—'; }
    function matText(st) { return st.label + (st.out && st.returnDate ? ', expected back around ' + monthYear(st.returnDate) : st.stage === 'returning' ? ', minutes restriction' : ''); }
    function maternityTag(p) {
      var st = Mat ? Mat.status(save, p) : null;
      if (!st) return null;
      return el('span', { class: 'hd-mat-tag' + (st.out ? ' is-out' : ''), title: matText(st), 'aria-label': matText(st), text: MAT_TAG[st.stage] });
    }
    var matRows = Mat ? Mat.teamStatuses(save, team.id) : [];
    if (matRows.length) {
      body.appendChild(el('section', { class: 'hd-panel gs-panel gs-mat-panel', 'aria-labelledby': 'gs-mat-title' }, [
        el('h3', { class: 'hd-eyebrow', id: 'gs-mat-title', text: 'Maternity Leave' }),
        el('ul', { class: 'gs-mat-list' }, matRows.map(function (x) {
          return el('li', { class: 'gs-mat-row' }, [
            el('button', { class: 'gs-player-name pp-trigger', type: 'button', 'data-player-id': x.player.id, 'aria-haspopup': 'dialog', text: window.HDPlayerIdentity.fullName(x.player) }),
            el('span', { class: 'hd-mat-tag' + (x.status.out ? ' is-out' : ''), text: MAT_TAG[x.status.stage] }),
            el('span', { class: 'gs-mat-text', text: matText(x.status) })
          ]);
        })),
        el('p', { class: 'gs-mat-note', text: 'Not injuries: players on maternity leave or in postpartum recovery are unavailable for games; Expecting and Returning players are available.' })
      ]));
    }
    var table = el('table', { class: 'gs-roster' }, [
      el('caption', { class: 'hd-visually-hidden', text: team.fullName + ' roster, ' + (season ? season.seasonLabel : '') }),
      el('thead', null, [el('tr', null, head.map(function (h) {
        return el('th', { scope: 'col', class: h[1] || null, title: h[2] || null, text: h[0] });
      }))]),
      el('tbody', null, players.map(function (p) {
        var starter = starterPos[p.id];
        return el('tr', { class: starter ? 'is-starter' : null }, [
          el('th', { scope: 'row', class: 'gs-sticky' }, [el('span', { class: 'gs-player' }, [
            dom.portrait(p.portrait, { className: 'gs-player-portrait', jersey: jersey }),
            el('span', { class: 'gs-player-text' }, [
              el('span', { class: 'gs-player-name-row' }, [
                el('button', { class: 'gs-player-name pp-trigger', type: 'button', 'data-player-id': p.id,
                  'data-season': String(rosterView.seasonYear), 'aria-haspopup': 'dialog',
                  'aria-label': 'View profile: ' + window.HDPlayerIdentity.fullName(p), text: window.HDPlayerIdentity.fullName(p) }),
                window.HDWatchListUI ? window.HDWatchListUI.star('player', p.id, window.HDPlayerIdentity.fullName(p)) : null,
                morale ? window.HDMoraleUI.icon(morale[p.id], { className: 'gs-morale' }) : null,
                captainId === p.id ? el('span', { class: 'lr-c-badge', title: 'Team captain', 'aria-label': 'Team captain', text: 'C' }) : null,
                injuryTag(p),
                suspensionTag(p),
                maternityTag(p),
                data.current && window.HDRetirementUI ? window.HDRetirementUI.tag(save, p) : null
              ]),
              el('span', { class: 'gs-player-num', text: '#' + p.jerseyNumber + (starter ? ' · Starter ' + starter : ' · Bench') })
            ])
          ])]),
          el('td', { text: p.position }),
          el('td', { class: 'is-num gs-ovr' }, [window.HDRatings.el(p.overall)]),
          el('td', { class: 'is-num gs-pot' }, [window.HDRatings.el(p.potential)]),
          el('td', { class: 'is-num', text: String(p.age) }),
          el('td', null, [el('time', { datetime: p.birthDate, text: bornLabel(p.birthDate) })]),
          el('td', { class: 'is-num', text: R.heightLabel(p.heightIn) }),
          el('td', { class: 'is-num', text: p.weightLb ? p.weightLb + ' lb' : '—' }),
          el('td', { class: 'is-num', title: p.experience === 0 ? 'Rookie' : p.experience + ' seasons', text: Bio.experienceLabel(p.experience) }),
          el('td', null, [flag(p)]),
          el('td', { class: p.college ? null : 'gs-muted-cell', title: p.college ? null : 'Did not play U.S. college basketball', text: p.college || '—' })
        ].concat(salaryCells(p)));
      }))
    ]);
    body.appendChild(el('section', { class: 'hd-panel gs-panel gs-roster-panel', 'aria-label': team.fullName + ' roster' }, [
      el('div', { class: 'gs-table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Roster table (scrolls sideways)' }, [table])
    ]));
  }

  // Head coach search: available coaches plus the team's own staff
  function openHiring(save, team, ctx, rosterBody) {
    var Co = window.HDCoaches, St = window.HDStaff;
    var current = Co.forTeam(save, team.id);
    var internal = [current].concat(St.assistants(save, team.id)).filter(Boolean);
    var pool = St.available(save).slice().sort(function (a, b) { return Co.overall(b) - Co.overall(a); });
    function rowFor(c, tag) {
      return el('li', { class: 'gs-hire-row' }, [
        el('span', { class: 'gs-hire-text' }, [
          el('strong', { text: Co.fullName(c) }),
          el('span', { class: 'gs-hire-sub', text: tag + ' · Age ' + window.HDSeason.ageOn(c.birthDate, save.calendar.currentDate) + ' · ' + Co.summary(c) +
            (c.asPlayer ? ' · former player' : '') })
        ]),
        window.HDRatings.el(Co.overall(c), { className: 'gs-hire-ovr', label: 'Head coach overall' }),
        el('button', { class: 'hd-btn', type: 'button', 'data-hire': c.id, text: 'Hire' })
      ]);
    }
    var status = el('p', { class: 'hd-error', role: 'alert' });
    var d = el('dialog', { class: 'hd-dialog gs-hire-dialog', 'aria-labelledby': 'gs-hire-title' }, [
      el('h2', { class: 'hd-dialog-title', id: 'gs-hire-title', text: 'Hire a Head Coach' }),
      el('p', { class: 'hd-dialog-text', text: 'Sign a new head coach to a 3-year contract. Ratings shown are head-coach overall.' }),
      el('p', { class: 'hd-eyebrow gs-hire-group', text: 'From your staff' }),
      el('ul', { class: 'gs-hire-list' }, internal.map(function (c) { return rowFor(c, c.interim ? 'Interim head coach' : 'Assistant'); })),
      el('p', { class: 'hd-eyebrow gs-hire-group', text: 'Available coaches (' + pool.length + ')' }),
      pool.length ? el('ul', { class: 'gs-hire-list' }, pool.map(function (c) { return rowFor(c, c.role === 'assistant' ? 'Assistant' : 'Head coach'); }))
        : el('p', { class: 'hd-dialog-text', text: 'No coaches are available right now.' }),
      status,
      el('div', { class: 'hd-dialog-actions' }, [el('button', { class: 'hd-btn', type: 'button', 'data-hire-close': '', text: 'Cancel' })])
    ]);
    document.body.appendChild(d);
    d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); });
    d.addEventListener('click', function (e) {
      if (e.target.closest('[data-hire-close]')) { d.close(); return; }
      var b = e.target.closest('[data-hire]');
      if (!b) return;
      var copy = window.HDDynasty.editableCopy(save);
      var r = St.hireHead(copy, team.id, b.getAttribute('data-hire'), null, 3);
      if (!r.done) { status.textContent = 'That coach can’t be hired.'; return; }
      window.HDSaves.update(copy).then(function () {
        ctx.replaceSave(copy);
        d.close();
        renderRosterBody(rosterBody, copy, ctx);
      }).catch(function () { status.textContent = 'The hire couldn’t be saved.'; });
    });
    d.showModal();
  }

  // Every contract on the team's books this season (the payroll's parts)
  function teamContracts(save, team) {
    var K = window.HDContracts, Fn = window.HDFinance;
    if (!K || !save.contracts) return null;
    var season = save.calendar.seasonYear;
    var rows = save.players.filter(function (p) { return p.teamId === team.id; }).map(function (p) {
      var c = K.activeContract(save, p.id);
      var y = c && K.yearFor(c, season);
      return { p: p, c: c, y: y && y.optionStatus !== 'declined' ? y : null };
    }).filter(function (r) { return r.y; }).sort(function (a, b) { return b.y.capHit - a.y.capHit; });
    var dead = Object.keys(save.contracts.contracts).reduce(function (sum, id) {
      return sum + (save.contracts.contracts[id].dead || []).filter(function (d) { return d.teamId === team.id && d.seasonYear === season; })
        .reduce(function (s, d) { return s + d.amount; }, 0);
    }, 0);
    var total = K.teamPayroll(save, team.id, season);
    var types = window.HDContractRules.TYPES, KINDS = window.HDFinancesUI ? window.HDFinancesUI.OPTION_KINDS : {};
    function desig(c) {
      var code = K.designation(c, season), k = KINDS[code];
      if (!code) return document.createTextNode('—');
      var y = K.yearFor(c, season);
      var extra = (code === 'PG' || code === 'NG') && y && y.guaranteeDate ? ' until ' + window.HDSeason.formatDate(y.guaranteeDate, 'medium') : '';
      return el('abbr', { class: 'fin-tag ' + (k ? k.cls : ''), title: (k ? k.label : code) + extra, text: code });
    }
    return window.HDDashboard.panels.panel('Team Contracts · ' + save.calendar.seasonLabel, { class: 'hd-panel db-panel gs-contracts-panel' }, [
      el('div', { class: 'gs-table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Team contracts (scrolls sideways)' }, [
        el('table', { class: 'gs-roster gs-contracts' }, [
          el('caption', { class: 'hd-visually-hidden', text: team.fullName + ' contracts, ' + save.calendar.seasonLabel }),
          el('thead', null, [el('tr', null, [['Player'], ['Type'], ['Gtd'], ['Salary', 'is-num'], ['Cap Hit', 'is-num'], ['Thru'], ['Rem. Guaranteed', 'is-num']].map(function (h) {
            return el('th', { scope: 'col', class: h[1] || null, text: h[0] });
          }))]),
          el('tbody', null, rows.map(function (r) {
            return el('tr', null, [
              el('th', { scope: 'row' }, [el('button', { class: 'gs-player-name pp-trigger', type: 'button', 'data-player-id': r.p.id, 'aria-haspopup': 'dialog',
                text: window.HDPlayerIdentity.fullName(r.p) })]),
              el('td', { text: types[r.c.type] ? types[r.c.type].label : r.c.type }),
              el('td', null, [desig(r.c)]),
              el('td', { class: 'is-num', text: Fn.money(r.y.salary) }),
              el('td', { class: 'is-num', text: Fn.money(r.y.capHit) }),
              el('td', { text: r.c.term ? window.HDSeason.formatDate(r.c.term.end, 'medium') : window.HDSeason.label(r.c.endSeason) }),
              el('td', { class: 'is-num', text: Fn.money(K.remainingGuaranteed(r.c, season)) })
            ]);
          }).concat(dead ? [el('tr', null, [el('th', { scope: 'row', text: 'Dead money' }), el('td'), el('td'), el('td'), el('td', { class: 'is-num', text: Fn.money(dead) }), el('td'), el('td')])] : [])),
          el('tfoot', null, [el('tr', { class: 'gs-contracts-total' }, [el('th', { scope: 'row', text: 'Team payroll' }), el('td'), el('td'), el('td'),
            el('td', { class: 'is-num', 'data-payroll': String(total), text: Fn.money(total) }), el('td'), el('td')])])
        ])
      ])
    ]);
  }

  function renderFinances(container, save, ctx) {
    container.appendChild(sectionHeader(save, 'Finances', 'Your franchise’s money: fans, tickets, revenue, expenses and payroll against the league’s rules.'));
    window.HDTeamFinancesUI.render(container, save, { teamContracts: teamContracts, replaceSave: ctx && ctx.replaceSave });
  }

  function traitBar(label, value) {
    return el('div', { class: 'gs-trait' }, [
      el('div', { class: 'gs-trait-head' }, [el('span', { text: label }), el('strong', { text: String(value) })]),
      el('span', { class: 'gs-trait-track', role: 'meter', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(value) }, [
        el('span', { style: { width: value + '%' } })
      ])
    ]);
  }

  function renderOwner(container, save) {
    var owner = D().userOwner(save);
    var UI = window.HDOwnerUI;
    var p = UI.personality(owner);
    container.appendChild(sectionHeader(save, 'Ownership', p.summary));
    container.appendChild(el('div', { class: 'gs-grid' }, [
      el('section', { class: 'hd-panel gs-panel', 'aria-label': 'Owner profile' }, [
        UI.ownerCard(owner),
        el('div', { class: 'gs-traits' }, [
          traitBar('Competitive Ambition', owner.traits.ambition),
          traitBar('Patience', owner.traits.patience),
          traitBar('Spending Willingness', owner.traits.spending)
        ])
      ]),
      el('section', { class: 'hd-panel gs-panel', 'aria-label': 'Owner confidence' }, [
        UI.confidenceMeter(owner.confidence),
        el('p', { class: 'gs-muted', text: 'Confidence is your owner approval: it follows results against expectations, payroll and your season mandates (GM Office).' })
      ])
    ]));
    container.appendChild(UI.expectations(owner));
    if (owner.welcomeMessage) {
      container.appendChild(el('section', { class: 'hd-panel gs-panel gs-letter', 'aria-label': 'Welcome message' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Original Welcome Message' }),
        el('p', { text: owner.welcomeMessage })
      ]));
    }
  }

  var SECTIONS = [
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', render: function (c, save, ctx) { window.HDDashboard.render(c, save, ctx); } },
    { id: 'roster', label: 'Roster', icon: 'roster', render: renderRoster },
    { id: 'news', label: 'News Feed', icon: 'news', render: function (c, save, ctx) { window.HDNewsFeedUI.render(c, save, ctx); } },
    { id: 'rotations', label: 'Rotations', icon: 'rotations', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Rotations', 'Your depth chart: who plays, how many minutes, the units the coach turns to, and how fouls and blowouts are handled.'));
      window.HDRotationsUI.render(c, save, ctx);
    } },
    { id: 'schedule', label: 'Schedule', icon: 'schedule', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Schedule', 'Every game of the season: your team’s schedule and the whole league, day by day.'));
      window.HDScheduleUI.render(c, save, ctx);
    } },
    { id: 'standings', label: 'Standings', icon: 'standings', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Standings', 'Conference and division standings from every completed regular-season game.'));
      window.HDStandingsUI.render(c, save, ctx);
    } },
    { id: 'playoffs', label: 'Playoffs', icon: 'playoffs', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Playoffs', 'The postseason bracket: projected from the standings during the regular season, then every series as it’s played.'));
      window.HDPlayoffsUI.render(c, save, ctx);
    } },
    { id: 'stats', label: 'Stats', icon: 'stats', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Stats', 'League-wide statistics for players, teams and five-player lineups, from every completed game.'));
      window.HDStatsUI.render(c, save, ctx);
    } },
    { id: 'awards', label: 'Awards', icon: 'trophy', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Awards', 'The season’s award races, top 10 for each award, and the final results once the regular season ends.'));
      window.HDAwardsUI.render(c, save, ctx);
    } },
    { id: 'hall-of-fame', label: 'Hall of Fame', icon: 'hall', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Hall of Fame', 'The league’s greatest careers, the players eligible for the next class, and every player who has retired.'));
      window.HDHallOfFameUI.render(c, save, ctx);
    } },
    { id: 'team-history', label: 'Team History', icon: 'history', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Team History', 'Every franchise’s seasons in this league: records, ratings, coaches, general managers, playoff runs and championships.'));
      window.HDTeamHistoryUI.render(c, save, ctx);
    } },
    { id: 'league', label: 'League', icon: 'league', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'League', 'The whole league at a glance: numbers, Power Rankings, leaders, transactions, key dates and every franchise.'));
      window.HDLeagueUI.render(c, save, ctx);
    } },
    { id: 'front-office', label: 'GM Office', icon: 'office', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'GM Office', 'Your standing with the owner, the cap, the trading block, the decisions waiting on you, your mandates and the team’s direction.'));
      window.HDGMOfficeUI.render(c, save, ctx);
    } },
    { id: 'trades', label: 'Trades', icon: 'trade', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Trades', 'Offers from other general managers, the Trade Finder, your trading block, untouchables and draft picks.'));
      window.HDTradesUI.render(c, save, ctx);
    } },
    { id: 'team-compare', label: 'Team Comparisons', icon: 'chart', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Team Comparisons', 'Any two teams side by side: ratings built from their players, strengths and weaknesses against the league, roster construction and the projected starting matchups.'));
      window.HDTeamCompareUI.render(c, save, ctx);
    } },
    { id: 'player-compare', label: 'Player Comparisons', icon: 'stats', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Player Comparisons', 'Any two players side by side: active players, free agents, retired players and Hall of Famers. Biography, statistics, ratings, tendencies, strengths and weaknesses.'));
      window.HDPlayerCompareUI.render(c, save, ctx);
    } },
    { id: 'watchlist', label: 'Watch List', icon: 'star', render: function (c, save, ctx) { window.HDWatchListUI.render(c, save, ctx); } },
    { id: 'draft', label: 'Draft', icon: 'draft', render: function (c, save, ctx) {
      c.appendChild(sectionHeader(save, 'Draft', 'Prospects and the Big Board, the mock draft, the draft order and lottery, draft night and every past draft.'));
      window.HDDraftUI.render(c, save, ctx);
    } },
    { id: 'expansion', label: 'Expansion', icon: 'expansion', render: function (c, save, ctx) { window.HDExpansionUI.render(c, save, ctx); } },
    { id: 'free-agents', label: 'Free Agents', icon: 'signing', render: function (c, save, ctx) { window.HDFreeAgentsUI.render(c, save, ctx); } },
    { id: 'finances', label: 'Finances', icon: 'finances', render: renderFinances },
    { id: 'owner', label: 'Owner', icon: 'owner', render: renderOwner },
    { id: 'team-management', label: 'Team Management', icon: 'team', render: function (c, save, ctx) { window.HDTeamManagement.render(c, save, ctx); } },
    { id: 'settings', label: 'Settings', icon: 'settings', render: function (c, save, ctx) { window.HDGameSettings.render(c, save, ctx); } }
  ];

  function sectionById(id) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].id === id && !SECTIONS[i].action) return SECTIONS[i];
    return SECTIONS[0];
  }

  /* --- Shell ------------------------------------------------------------- */

  function init(options) {
    var root = options.root;
    var $ = function (s) { return root.querySelector(s); };
    var nav = $('#gs-nav');
    var navList = $('[data-gs-nav-list]');
    var content = $('[data-gs-content]');
    var main = $('.gs-main');
    var scrim = $('[data-gs-scrim]');
    var menuBtn = $('[data-gs-menu]');
    var exitBtn = $('[data-gs-exit]');
    var save = null;
    var active = 'dashboard';
    var profile = window.HDPlayerProfile.init({
      dialog: document.getElementById('player-profile'),
      // Coach contract moves from the profile: persist, adopt, refresh the section behind
      onSaveChange: function (next) {
        return window.HDSaves.update(next).then(function () { save = next; renderChrome(); renderNews(); show(active, false); });
      }
    });

    // League News ticker along the bottom of every section: this dynasty's
    // news only (scripts/news.js). A young dynasty has few real headlines,
    // so a handful of gameplay tips fill in until there are enough.
    // a headline opens its story in the News Feed
    var ticker = window.HDNewsTicker.create($('[data-gs-ticker]'), { label: 'League News', onSelect: function (id) {
      if (!save || !id) return;
      window.HDNewsFeedUI.focus(id);
      show('news', false);
    } });
    var IN_GAME_TIPS = window.HDNews.AMBIENT.filter(function (t) { return t.indexOf('Tip:') === 0 && t.indexOf('during setup') === -1; });
    function renderNews() {
      if (!save) { ticker.setItems([]); return; }
      // significant recent stories first; "Breaking" only while a breaking story is fresh (HDNews.tickerItems)
      var real = window.HDNews.tickerItems(save, 15).map(function (n) { return { id: n.id, headline: n.headline, breaking: n.breaking }; });
      ticker.setItems(real.length >= 5 ? real : real.concat(IN_GAME_TIPS));
    }

    // Any player name anywhere in the game content opens their profile.
    content.addEventListener('click', function (e) {
      var coachTrigger = e.target.closest('[data-coach-id]');
      if (coachTrigger && save) { profile.open(save, coachTrigger.getAttribute('data-coach-id'), { coach: true, returnFocus: coachTrigger }); return; }
      var trigger = e.target.closest('[data-player-id]');
      if (!trigger || !save) return;
      var season = trigger.getAttribute('data-season');
      profile.open(save, trigger.getAttribute('data-player-id'), {
        seasonYear: season ? Number(season) : null,
        returnFocus: trigger
      });
    });
    // ...and inside the game view (Watch Live / Game Center), which opens over the page
    document.addEventListener('click', function (e) {
      var trigger = e.target.closest && e.target.closest('dialog.wl [data-player-id]');
      if (!trigger || !save) return;
      var season = trigger.getAttribute('data-season');
      profile.open(save, trigger.getAttribute('data-player-id'), { seasonYear: season ? Number(season) : null, returnFocus: trigger });
    });
    var mobile = window.matchMedia('(max-width: 1023px)');

    // Nav items (built once)
    SECTIONS.forEach(function (s) {
      navList.appendChild(el('li', null, [
        el('button', { class: 'gs-nav-item', type: 'button', 'data-section': s.id }, [dom.icon(s.icon), el('span', { text: s.label })])
      ]));
    });

    function setDrawer(open) {
      root.classList.toggle('is-nav-open', open);
      menuBtn.setAttribute('aria-expanded', String(open));
      scrim.hidden = !open;
      // Off-canvas nav is hidden from AT and focus while closed on phones.
      nav.inert = mobile.matches && !open;
      if (open) { var first = nav.querySelector('[aria-current="page"]') || nav.querySelector('button'); if (first) first.focus(); }
    }
    mobile.addEventListener('change', function () { setDrawer(false); });

    menuBtn.addEventListener('click', function () { setDrawer(!root.classList.contains('is-nav-open')); });
    scrim.addEventListener('click', function () { setDrawer(false); menuBtn.focus(); });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && root.classList.contains('is-nav-open')) { setDrawer(false); menuBtn.focus(); }
    });

    navList.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-section]');
      if (!btn) return;
      var s = SECTIONS.filter(function (x) { return x.id === btn.getAttribute('data-section'); })[0];
      setDrawer(false);
      show(s.id, true);
    });

    exitBtn.addEventListener('click', function () {
      exitBtn.disabled = true;
      Promise.resolve(options.onExit(save)).catch(function () { /* router reports */ }).then(function () { exitBtn.disabled = false; });
    });

    function renderChrome() {
      var D_ = D();
      var team = D_.userTeam(save);
      root.style.setProperty('--c1', dom.hex(team.colors.primary));
      root.style.setProperty('--c2', dom.hex(team.colors.secondary));
      root.style.setProperty('--c3', dom.hex(team.colors.tertiary));
      var teamBox = $('[data-gs-team]');
      teamBox.textContent = '';
      teamBox.appendChild(el('img', { src: team.logo, alt: '', width: 40, height: 40 }));
      teamBox.appendChild(el('span', { class: 'gs-nav-team-text' }, [
        el('span', { class: 'gs-nav-team-name', text: team.fullName }),
        el('span', { class: 'gs-nav-team-sub', text: 'GM ' + save.gm.name })
      ]));
      $('[data-gs-date]').textContent = dom.gameDate(save.calendar.currentDate);
      $('[data-gs-date]').setAttribute('datetime', save.calendar.currentDate);
      $('[data-gs-phase]').textContent = save.calendar.seasonLabel + ' · ' + D_.phaseLabel(save.calendar.phase);
      var cm = $('[data-gs-commish]');
      if (cm) cm.hidden = !(window.HDCommissionerUI && window.HDCommissionerUI.indicator(save));
      // Today's slate for the Advance Day button
      var left = window.HDSchedule && save.schedule ? window.HDSchedule.gamesOn(save, save.calendar.currentDate).filter(function (g) { return g.status === 'scheduled' || g.status === 'in-progress'; }).length : 0;
      $('[data-gs-sim-note]').textContent = left ? left + (left === 1 ? ' game left today' : ' games left today') : 'No games left today';
      if (typeof renderAdvance === 'function' && advLabel) renderAdvance();
      // pending trade proposals on the Trades nav item
      var pend = ((save.trades && save.trades.proposals) || []).filter(function (p) { return p.status === 'pending' && p.expires >= save.calendar.currentDate; }).length;
      navBadge('trades', pend, pend === 1 ? ' pending trade proposal' : ' pending trade proposals');
      // unread Watch List alerts
      var unread = window.HDWatchList && save.watchlist ? window.HDWatchList.unreadCount(save) : 0;
      navBadge('watchlist', unread, unread === 1 ? ' unread Watch List alert' : ' unread Watch List alerts');
    }
    function navBadge(sectionId, n, what) {
      var item = navList.querySelector('[data-section="' + sectionId + '"]');
      if (!item) return;
      var badge = item.querySelector('.gs-nav-badge');
      if (!n) { if (badge) badge.remove(); item.removeAttribute('aria-description'); return; }
      if (!badge) { badge = el('span', { class: 'gs-nav-badge', 'aria-hidden': 'true' }); item.appendChild(badge); }
      badge.textContent = n > 99 ? '99+' : String(n);
      item.setAttribute('aria-description', n + what);
    }
    // View Matchup from any game dialog opens Team Comparisons for that game
    if (window.HDTeamCompareUI) window.HDTeamCompareUI.configure({ open: function () { if (save) show('team-compare', true); } });
    // Compare from a player profile opens Player Comparisons with that player
    if (window.HDPlayerCompareUI) window.HDPlayerCompareUI.configure({ open: function () { if (save) { profile.close(); show('player-compare', true); } } });
    // Rivalry history links on every screen (scripts/rivalries-ui.js) open League › Rivalries
    if (window.HDRivalriesUI) window.HDRivalriesUI.configure({ save: function () { return save; }, open: function () { if (save) { profile.close(); show('league', true); } } });
    if (window.HDHeadToHeadUI) window.HDHeadToHeadUI.configure({ save: function () { return save; }, open: function () { if (save) { profile.close(); show('league', true); } } });
    // the Watch List star on every screen: it changes the live save in place and saves it
    if (window.HDWatchListUI) window.HDWatchListUI.configure({ save: function () { return save; }, changed: function () { if (save) renderChrome(); } });

    /* Advance: the main button advances one day (or, in the preseason, to
       opening night); the menu jumps to a week, a month or a milestone of
       the season. Long jumps run in small slices so the page stays
       responsive, can be stopped, and are saved once at the end. */
    var advanceBtn = $('[data-gs-advance]'), moreBtn = $('[data-gs-advance-more]'), advMenu = $('[data-gs-advance-menu]');
    var advLabel = $('[data-gs-advance-label]');
    var running = null;
    function Sim() { return window.HDGameSim; }
    // the season's draft, if it hasn't been held: { year, date, mine (picks left), ready (draft night or under way), lottery (held) }
    function draftPending(s) {
      var DRm = window.HDDraft;
      if (!DRm || !s.draft) return null;
      var yr = DRm.yearRec(s);
      if (!yr || yr.status === 'complete' || yr.status === 'skipped') return null;
      var stx = DRm.status(s);
      return { year: yr.year, date: DRm.draftDate(yr.year), mine: window.HDControl && !window.HDControl.human(s, s.userTeamId) ? 0 : DRm.upcomingFor(s, s.userTeamId).length, ready: stx.canStart || yr.status === 'in-progress', lottery: !!yr.lottery };
    }
    function shortDate(iso) { var p = window.HDSeason.parseDate(iso); return window.HDSeason.MONTHS[p.month - 1].slice(0, 3) + ' ' + p.day; }
    function preseasonTarget() {
      if (!Sim() || save.calendar.phase !== 'preseason') return null;
      var reg = Sim().milestones(save).filter(function (m) { return m.key === 'regular'; })[0];
      return reg && window.HDSeason.compareDates(reg.date, save.calendar.currentDate) > 0 ? { kind: 'date', date: reg.date, label: 'Regular Season' } : null;
    }
    function advanceOptions() {
      var today = save.calendar.currentDate, opts = [];
      var pre = preseasonTarget();
      opts.push({ group: 'Quick' });
      if (pre) opts.push({ kind: 'day', label: 'Advance Day', when: shortDate(window.HDSeason.addDays(today, 1)) });
      opts.push({ kind: 'date', date: window.HDSeason.addDays(today, 7), label: 'Advance Week' });
      opts.push({ kind: 'date', date: Sim().addMonth(today), label: 'Advance Month' });
      opts.push({ group: 'Season' });
      Sim().milestones(save).forEach(function (m) {
        if (window.HDSeason.compareDates(m.date, today) <= 0) return;
        if (m.key === 'regular' && save.calendar.phase !== 'preseason') return;
        opts.push({ kind: 'date', date: m.date, label: 'Advance to ' + m.label, featured: m.key === 'regular' });
      });
      opts.push({ kind: 'season', label: 'Advance to Next Season', when: window.HDSeason.label(save.calendar.seasonYear + 1) });
      return opts;
    }
    function renderAdvance() {
      var pre = preseasonTarget();
      advLabel.textContent = running ? 'Stop' : pre ? 'Advance to Regular Season' : 'Advance Day';
      advanceBtn.classList.toggle('is-running', !!running);
      moreBtn.disabled = !!running;
    }
    function closeMenu() { advMenu.hidden = true; moreBtn.setAttribute('aria-expanded', 'false'); }
    function openMenu() {
      advMenu.textContent = '';
      advanceOptions().forEach(function (o) {
        if (o.group) { advMenu.appendChild(el('p', { class: 'gs-adv-group', role: 'presentation', text: o.group })); return; }
        var b = el('button', { class: 'gs-adv-item' + (o.featured ? ' is-featured' : ''), type: 'button', role: 'menuitem', tabindex: '-1' }, [
          el('span', { text: o.label }), el('span', { class: 'gs-adv-when', text: o.when || shortDate(o.date) })
        ]);
        b._target = o;
        advMenu.appendChild(b);
      });
      advMenu.hidden = false;
      moreBtn.setAttribute('aria-expanded', 'true');
      var first = advMenu.querySelector('.gs-adv-item'); if (first) first.focus();
    }
    moreBtn.addEventListener('click', function (e) { e.stopPropagation(); if (advMenu.hidden) openMenu(); else closeMenu(); });
    advMenu.addEventListener('click', function (e) {
      var b = e.target.closest('.gs-adv-item'); if (!b) return;
      closeMenu(); moreBtn.focus(); runAdvance(b._target);
    });
    advMenu.addEventListener('keydown', function (e) {
      var items = [].slice.call(advMenu.querySelectorAll('.gs-adv-item')), i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { closeMenu(); if (e.key === 'Escape') moreBtn.focus(); }
    });
    document.addEventListener('click', function (e) { if (!advMenu.hidden && !e.target.closest('.gs-advance-split')) closeMenu(); });

    advanceBtn.addEventListener('click', function () {
      if (!Sim()) return;
      if (running) { running.stop = true; return; }
      runAdvance(preseasonTarget() || { kind: 'day' });
    });

    function runAdvance(target) {
      if (running || !Sim()) return;
      // fired: a new job comes first (GM Office)
      if (window.HDGMOffice && window.HDGMOffice.blocked(save)) { show('front-office', true); $('[data-gs-sim-note]').textContent = 'You’ve been fired: accept a job offer in the GM Office to keep playing.'; return; }
      if (target.kind === 'season') {
        var nextLabel = window.HDSeason.label(save.calendar.seasonYear + 1);
        // your expiring contracts that weren't extended become free agents at the rollover
        var unsigned = window.HDFreeAgency && save.contracts && !(window.HDControl && !window.HDControl.human(save, save.userTeamId)) ? window.HDFreeAgency.expiring(save, save.userTeamId) : [];   // a delegated team re-signs like the AI
        var warn = unsigned.length ? '\n\n' + unsigned.length + ' of your players haven’t been re-signed and will become free agents: ' +
          unsigned.slice(0, 6).map(function (r) { return r.player.firstName + ' ' + r.player.lastName; }).join(', ') + (unsigned.length > 6 ? ' and ' + (unsigned.length - 6) + ' more' : '') +
          '. You keep their Bird rights in free agency; extend them first from Free Agents → Re-sign.' : '';
        var dpS = draftPending(save);
        var draftNote = dpS ? '\n\nThe ' + dpS.year + ' draft' + (dpS.lottery ? '' : ' lottery and the draft') + ' will be held automatically' + (dpS.mine ? ', your ' + dpS.mine + (dpS.mine === 1 ? ' pick' : ' picks') + ' included (the way a CPU team would pick). To make your picks yourself, use Advance to Draft and the Draft tab.' : '.') : '';
        if (!window.confirm('Simulate the rest of the ' + save.calendar.seasonLabel + ' season (playoffs included) and start ' + nextLabel + '?' + warn + draftNote + '\n\nThis can’t be undone.')) return;
      } else {
        // advancing past draft night holds the draft automatically: your picks too
        var dp = draftPending(save), untilD = target.kind === 'day' ? window.HDSeason.addDays(save.calendar.currentDate, 1) : target.date;
        if (dp && dp.mine && dp.ready && window.HDSeason.compareDates(untilD, dp.date) > 0 &&
            !window.confirm('Draft night: you still have ' + dp.mine + (dp.mine === 1 ? ' pick' : ' picks') + ' in the ' + dp.year + ' draft. Advancing holds the rest of the draft automatically, your picks included (the way a CPU team would pick).\n\nMake your picks in the Draft tab instead, or advance anyway?')) return;
      }
      // offer sheets on your restricted free agents: unanswered by the deadline, he leaves
      var FAx = window.HDFreeAgency, pendingSheets = function (s) { return FAx && FAx.sheetDecisions && s.freeAgents ? FAx.sheetDecisions(s) : []; };
      var until = target.kind === 'day' ? window.HDSeason.addDays(save.calendar.currentDate, 1) : target.kind === 'season' ? null : target.date;
      var dueSheets = pendingSheets(save).filter(function (r) { return !until || window.HDSeason.compareDates(r.sheet.decides, until) <= 0; });
      if (dueSheets.length && !window.confirm(dueSheets.map(function (r) {
        var t = (save.teams || []).filter(function (x) { return x.id === r.teamId; })[0];
        return 'The ' + (t ? t.city + ' ' + t.name : 'another team') + ' made an offer sheet to ' + r.player.firstName + ' ' + r.player.lastName + ' (decide by ' + window.HDSeason.formatDate(r.sheet.decides, 'medium') + ').';
      }).join('\n') + '\n\nIf you advance past the deadline without matching, the player joins that team. Decide in Free Agents → Offer Sheets.\n\nAdvance anyway?')) return;
      var copy = window.HDDynasty.editableCopy(save);
      var played = 0, days = 0, rolled = null, newSheet = false, draftNight = false, firedNow = false;
      var note = $('[data-gs-sim-note]');
      function done(err) {
        running = null;
        if (err) { renderAdvance(); window.alert(err.message || String(err)); return; }
        return window.HDSaves.update(copy).then(function () {
          save = copy;
          renderChrome(); renderNews();
          if (firedNow || (rolled && rolled.reason === 'gm-fired')) active = 'front-office';
          if (rolled && rolled.reason === 'expansion-structure') active = 'expansion';
          show(active);
          var bits = [];
          if (firedNow || (rolled && rolled.reason === 'gm-fired')) bits.push('You’ve been fired. Pick your next job in the GM Office');
          if (rolled && rolled.reason === 'expansion-structure') bits.push('The new season can’t start yet: ' + rolled.issues[0].text + ' Fix it in Expansion → Realignment');
          if (rolled && rolled.started) {
            bits.push('Welcome to ' + window.HDSeason.label(rolled.seasonYear));
            var fx = rolled.freeAgency || {};
            var dvRows = rolled.development && window.HDDevelopment ? window.HDDevelopment.report(copy, copy.userTeamId) : [];
            if (dvRows.length) {
              var dvUp = dvRows.filter(function (r) { return r.delta > 0; }).length, dvDown = dvRows.filter(function (r) { return r.delta < 0; }).length;
              bits.push('offseason development: ' + dvUp + ' of your players improved, ' + dvDown + ' declined (Roster → Offseason Development)');
            }
            if (fx.userExpired) bits.push(fx.userExpired + ' of your players reached free agency');
            if (fx.userSigned && fx.userSigned.length) bits.push('roster under ' + window.HDFreeAgency.CONFIG.userRosterFloor + ': ' + fx.userSigned.length + ' signed to 1-year minimum deals');
          }
          if (draftNight) bits.push('Draft night: the ' + window.HDDraft.currentYear(copy) + ' draft is ready (Draft → Start Draft)');
          if (rolled && rolled.draft && rolled.draft.ran) bits.push('the draft was held automatically');
          var dec = pendingSheets(copy).length;
          if (dec && (newSheet || (rolled && rolled.started))) bits.push(dec + (dec === 1 ? ' offer sheet' : ' offer sheets') + ' on your restricted free agents to decide (Free Agents → Offer Sheets)');
          else if (played) bits.push('Simulated ' + played + (days > 1 ? ' over ' + days + ' days' : ''));
          if (bits.length) note.textContent = bits.join(' · ') + ' · ' + note.textContent;
          retirementReport();
        }).catch(function () { renderAdvance(); window.alert('The progress couldn’t be saved.'); });
      }
      if (target.kind === 'day') {
        advanceBtn.disabled = true;
        var had1 = pendingSheets(copy).length;
        try { played = Sim().advanceDay(copy).played; days = 1; firedNow = !!(window.HDGMOffice && window.HDGMOffice.blocked(copy)); } catch (err) { advanceBtn.disabled = false; done(err); return; }
        newSheet = pendingSheets(copy).length > had1;
        done().then(function () { advanceBtn.disabled = false; });
        return;
      }
      running = { stop: false };
      renderAdvance();
      closeMenu();
      function finished() {
        if (target.kind === 'season') return Sim().seasonComplete(copy);
        return window.HDSeason.compareDates(copy.calendar.currentDate, target.date) >= 0;
      }
      (function slice() {
        try {
          var t0 = Date.now();
          while (!running.stop && !finished() && Date.now() - t0 < 60 && days < 800) {
            var had = pendingSheets(copy).length;
            var adv = Sim().advanceDay(copy);
            if (adv.blocked) { firedNow = true; running.stop = true; break; }   // stop: fired at the season review
            played += adv.played; days++;
            if (window.HDGMOffice && window.HDGMOffice.blocked(copy)) { firedNow = true; running.stop = true; }
            if (pendingSheets(copy).length > had) { newSheet = true; running.stop = true; }   // stop: a decision for you
            var dpx = target.kind !== 'season' ? draftPending(copy) : null;
            if (dpx && dpx.mine && dpx.ready && copy.calendar.currentDate === dpx.date) { draftNight = true; running.stop = true; }   // stop: draft night
          }
          note.textContent = 'Simulating… ' + shortDate(copy.calendar.currentDate) + (played ? ' · ' + played + ' games' : '');
          if (!running.stop && !finished() && days < 800) { setTimeout(slice, 0); return; }
          if (target.kind === 'season' && !running.stop && Sim().seasonComplete(copy)) rolled = Sim().startNextSeason(copy);
          done();
        } catch (err) { done(err); }
      })();
    }

    function show(id, focus) {
      var section = sectionById(id);
      active = section.id;
      navList.querySelectorAll('[data-section]').forEach(function (b) {
        if (b.getAttribute('data-section') === active) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
      });
      $('[data-gs-section-label]').textContent = section.label;
      content.textContent = '';
      section.render(content, save, {
        go: function (s) { show(s, true); },
        // Settings saved a modified copy: adopt it and refresh the chrome
        replaceSave: function (next) { save = next; if (window.HDSeason && HDSeason.bind) HDSeason.bind(save); renderChrome(); renderNews(); },
        // a team's page: its roster (any team, any season with data)
        openTeam: function (teamId, seasonYear) {
          rosterView = { saveId: save.id, teamId: teamId, seasonYear: seasonYear || save.calendar.seasonYear };
          show('roster', true);
        },
        openAppSettings: function () { options.onSettings(); }
      });
      // Commissioner Mode: Create Player in the League and Roster headers
      if ((active === 'league' || active === 'roster') && window.HDCommissionerUI) {
        var cb = window.HDCommissionerUI.createButton(save, function (next) {
          return window.HDSaves.update(next).then(function () { save = next; renderChrome(); renderNews(); show(active, false); });
        });
        var head = content.querySelector('.gs-section-head');
        if (cb && head) head.appendChild(el('div', { class: 'cm-head-actions' }, [cb]));
      }
      main.scrollTop = 0;
      if (focus) {
        var h = content.querySelector('h1');
        if (h) h.focus({ preventScroll: true });
      }
      if (options.onSectionChange) options.onSectionChange(active);
    }

    function open(nextSave, sectionId) {
      profile.close();
      save = nextSave;          // a fresh copy from storage: never shared between dynasties
      if (window.HDSeason && HDSeason.bind) HDSeason.bind(save);   // its season calendars (scripts/season.js)
      // Rule changes scheduled for a season that has now begun take effect.
      if (D().applyPendingRules(save).length) {
        window.HDSaves.update(save).catch(function () { /* saved again on exit */ });
      }
      setDrawer(false);
      renderChrome();
      renderNews();
      show(sectionId || 'dashboard', true);
      retirementReport();
    }

    // A memorial notification for significant deaths (scripts/memorial-ui.js), the season's retirement
    // report (scripts/retirement-ui.js), then the newest Hall of Fame class
    // (scripts/hall-of-fame-ui.js): each shown once, then marked seen in the save
    var announcing = false;
    function retirementReport() {
      if (!save || announcing) return;
      announcing = true;
      var rt = window.HDRetirement, rtUI = window.HDRetirementUI;
      var rep = rt && rtUI ? rt.pendingReport(save) : null, shown = save;
      // a significant death (scripts/deaths.js, scripts/memorial-ui.js) comes first, once
      var X = window.HDDeaths, memUI = window.HDMemorialUI;
      var memorial = X && memUI && X.pendingNotice(save).length ? memUI.show(save).then(function (ids) {
        if (!ids || save !== shown) return;
        var copy = D().editableCopy(save);
        X.markSeen(copy, ids);
        return window.HDSaves.update(copy).then(function () { if (save === shown) { save = copy; shown = copy; } });
      }) : Promise.resolve();
      var first = memorial.then(function () { return !rep || save !== shown ? null : rtUI.showReport(save); }).then(function (r) {
        if (!r) return;
        if (save !== shown) return;                       // another dynasty, or the save moved on meanwhile
        var copy = D().editableCopy(save);
        rt.markSeen(copy, rep.seasonYear);
        return window.HDSaves.update(copy).then(function () { if (save === shown) save = copy; });
      });
      first.then(function () {
        var hof = window.HDHallOfFame, hofUI = window.HDHallOfFameUI;
        if (!save || shown.id !== save.id || !hof || !hofUI) return;
        var cls = hof.pendingClass(save), at = save;
        if (!cls) return;
        return hofUI.showClass(save).then(function () {
          if (save !== at) return;
          var copy = D().editableCopy(save);
          hof.markSeen(copy, cls.year);
          return window.HDSaves.update(copy).then(function () { if (save === at) save = copy; });
        });
      }).catch(function () { /* shown again next time */ }).then(function () { announcing = false; });
    }

    function clear() {
      profile.close();
      save = null;
      content.textContent = '';
      ticker.setItems([]);
    }

    nav.inert = mobile.matches;

    return {
      open: open,
      show: show,
      clear: clear,
      currentId: function () { return save && save.id; },
      currentSave: function () { return save; },
      currentSection: function () { return active; }
    };
  }

  window.HDGameShell = { init: init, SECTIONS: SECTIONS };
})();
