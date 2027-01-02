/* ==========================================================================
   HOOPS DYNASTY — coach profile (rendered in the player profile dialog)
   Bio (birthdate, college, relatives), coaching attributes in three
   groups, coaching career (with awards and All-Star Game coaching
   appearances), As Player and As Executive (empty until there's history). Data: scripts/coaches.js. Styles: styles/coaches.css + the
   player profile styles.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function C() { return window.HDCoaches; }
  function dateLabel(iso) { return window.HDSeason.formatDate(iso, 'long'); }

  function row(label, value) {
    return el('div', { class: 'pp-row' }, [el('dt', { text: label }), el('dd', null, [typeof value === 'string' ? document.createTextNode(value) : value])]);
  }
  function none(text) { return el('span', { class: 'pp-none', text: text }); }

  function bio(save, c) {
    var Bio = window.HDPlayerBio;
    var known = {};
    (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || []).forEach(function (p) { known[p.id] = true; });
    var relatives = c.relatives.length ? el('ul', { class: 'pp-relatives' }, c.relatives.map(function (r) {
      return el('li', null, [el('span', { text: r.relation + ' of ' }),
        r.playerId && known[r.playerId] ? el('button', { class: 'pp-link', type: 'button', 'data-player-id': r.playerId, text: r.name }) : el('span', { text: r.name })]);
    })) : none('None');
    var team = c.teamId ? save.teams.filter(function (t) { return t.id === c.teamId; })[0] : null;
    return el('section', { class: 'pp-section', 'aria-labelledby': 'cp-bio-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'cp-bio-title', text: 'Bio' }),
      el('dl', { class: 'pp-bio' }, [
        row('Role', c.status === 'deceased' ? 'Deceased' : window.HDStaff && c.role ? window.HDStaff.roleLabel(c) + (team ? ', ' + team.fullName : '') : team ? 'Head Coach, ' + team.fullName : 'Available coach'),
        row('Born', el('time', { datetime: c.birthDate, text: dateLabel(c.birthDate) })),
        c.status === 'deceased' && c.deceased ? row('Died', el('time', { datetime: c.deceased.date, text: dateLabel(c.deceased.date) + ' (age ' + window.HDSeason.ageOn(c.birthDate, c.deceased.date) + ')' }))
          : row('Age', String(window.HDSeason.ageOn(c.birthDate, save.calendar.currentDate))),
        row('Birthplace', window.HDPlayerIdentity.birthplaceLabel(c)),
        row('Nationality', el('span', { class: 'pp-country' }, [el('span', { class: 'hd-flag', html: window.HDFlags.svg(c.nationality) }), el('span', { text: Bio.countryName(c.nationality) })])),
        row('College', c.college || el('span', { class: 'pp-none', 'aria-label': 'No college', text: '—' })),
        row('Relatives', relatives),
        row('Specialty', C().SPECIALTIES[c.specialty]),
        C().offenseSystem ? (function () {
          // the play-calling the game engine runs for his team (Stage 1 of every possession)
          var sys = C().offenseSystem(c), w = sys.weights, pc = function (v) { return Math.round(v * 100) + '%'; };
          return row('Offensive System', sys.name + ' · 3PT ' + pc(w.three) + ' · Rim ' + pc(w.rim) + ' · Post ' + pc(w.post) + ' · Mid ' + pc(w.mid) + ' · Ball movement ' + Math.round(sys.ballMovement * 100));
        })() : null,
        // how the team defends: shot contests, help and switching (the game engine, version 23)
        C().defenseSystem ? row('Defensive System', C().defenseSystem(c).name) : null,
        // how often the team plays zone in the half court, and which one (the game engine, version 30)
        C().zoneDefense ? (function () { var z = C().zoneDefense(c); return row('Zone Defense', z.label === 'Rarely' ? z.label : z.label + ' · ' + z.kind); })() : null,
        // how often the team presses full court after a dead ball (the game engine, version 31)
        C().fullCourtPress ? row('Full-Court Press', C().fullCourtPress(c).label) : null,
        C().boxAndOne ? row('Box-and-One', C().boxAndOne(c).label) : null,
        // when he empties his bench in a blowout (the game engine, version 17)
        C().garbageTime ? row('Garbage Time', C().garbageTime(c).label) : null
      ])
    ]);
  }

  function attributes(c) {
    var Rt = window.HDRatings;
    var grid = el('div', { class: 'pp-attr-groups cp-attr-groups' });
    C().GROUPS.forEach(function (g) {
      grid.appendChild(el('div', { class: 'pp-attr-group', role: 'group', 'aria-labelledby': 'cp-attr-' + g.id }, [
        el('h4', { class: 'pp-attr-group-title', id: 'cp-attr-' + g.id, text: g.label }),
        el('ul', { class: 'pp-attrs' }, C().ATTRIBUTES.filter(function (a) { return a.group === g.id; }).map(function (a) {
          var v = c.attributes[a.key];
          var style = a.kind === 'style';
          return el('li', { class: 'pp-attr' + (style ? ' cp-style' : ''), title: a.desc, 'data-attr': a.key }, [
            el('span', { class: 'pp-attr-name' }, [document.createTextNode(a.label),
              style ? el('span', { class: 'cp-style-label', text: ' · ' + C().styleLabel(a.key, v) }) : null]),
            el('span', { class: 'pp-attr-bar', 'aria-hidden': 'true' }, [
              el('span', { class: 'pp-attr-fill ' + (style ? 'cp-fill-style' : Rt.className(v)), style: { width: v + '%' } })
            ]),
            style ? el('strong', { class: 'pp-attr-value cp-style-value', text: String(v) }) : Rt.el(v, { className: 'pp-attr-value', tag: 'strong' })
          ]);
        }))
      ]));
    });
    return el('section', { class: 'pp-section pp-ratings', 'aria-labelledby': 'cp-attr-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'cp-attr-title', text: 'Coaching Attributes' }),
      grid,
      el('p', { class: 'cs-legend', text: 'Colored ratings: higher is better. Gray bars are styles — preferences, neither good nor bad.' })
    ]);
  }

  function history(save, c) {
    var ap = c.asPlayer;
    var player = ap ? (save.players || []).concat(save.freeAgents || [], save.retiredPlayers || []).filter(function (p) { return p.id === ap.playerId; })[0] : null;
    var careerList = c.career.length ? el('ul', { class: 'cp-list' }, c.career.slice().reverse().map(function (s) {
      var span = (s.from ? dateLabel(s.from) : 'Before the league began') + ' – ' + (s.to ? dateLabel(s.to) : 'present');
      return el('li', null, [el('strong', { text: s.role + ', ' + s.teamName }), el('span', { class: 'pp-muted', text: ' · ' + span })]);
    })) : el('p', { class: 'pp-none', text: 'No head coaching jobs yet.' });
    var lob = c.teamId && c.teamId === save.userTeamId ? C().lobbying(save, c.teamId) : null;   // the coach lobbies YOU
    return el('section', { class: 'pp-section cp-history', 'aria-labelledby': 'cp-career-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'cp-career-title', text: 'Career' }),
      el('h4', { class: 'pp-attr-group-title', text: 'As Coach' }), careerList,
      // Season awards (scripts/awards.js): Coach of the Year, kept through any later moves
      (c.awards || []).length ? el('ul', { class: 'cp-list cp-awards', 'aria-label': 'Awards' }, c.awards.slice().sort(function (a, b) { return b.seasonYear - a.seasonYear; }).map(function (a) {
        var t = window.HDSchedule && save ? window.HDSchedule.identity(save, a.seasonYear, a.teamId) : null;
        return el('li', { text: (a.code === 'COTY' ? 'Coach of the Year' : a.code) + ', ' + window.HDSeason.label(a.seasonYear) + (t ? ' (' + t.fullName + ')' : '') });
      })) : null,
      // All-Star Game coaching appearances (scripts/all-star.js records)
      (function () {
        var apps = window.HDAllStar && window.HDAllStar.coachAppearances ? window.HDAllStar.coachAppearances(save, c.id) : [];
        return apps.length ? el('ul', { class: 'cp-list cp-awards', 'aria-label': 'All-Star Game appearances' }, apps.slice().reverse().map(function (x) {
          return el('li', { text: 'All-Star Game coach, ' + x.year + ' (' + x.team + ')' });
        })) : null;
      })(),
      lob ? el('p', { class: 'cs-note cp-lobby', role: 'note', text: lob.text }) : null,
      el('h4', { class: 'pp-attr-group-title', text: 'As Player' }),
      ap ? el('p', { class: 'cp-text' }, [
        player ? el('button', { class: 'pp-link', type: 'button', 'data-player-id': player.id, text: 'Played ' + ap.seasons + (ap.seasons === 1 ? ' season' : ' seasons') })
          : el('span', { text: 'Played ' + ap.seasons + (ap.seasons === 1 ? ' season' : ' seasons') }),
        el('span', { text: (ap.lastTeamName ? ', last with the ' + ap.lastTeamName : '') + '; retired ' + dateLabel(ap.retiredDate) + '.' })
      ]) : el('p', { class: 'pp-none', text: 'No playing career on record.' }),
      el('h4', { class: 'pp-attr-group-title', text: 'As Executive' }),
      c.asExecutive.length ? el('ul', { class: 'cp-list' }, c.asExecutive.map(function (x) { return el('li', { text: x.role + ', ' + x.teamName }); }))
        : el('p', { class: 'pp-none', text: 'No executive history.' })
    ]);
  }

  /* --- assistant ratings & traits (scripts/coaching-staff.js) ----------------- */

  function St() { return window.HDStaff; }

  function assistantRatings(c) {
    var Rt = window.HDRatings;
    var r = c.assistant.ratings;
    var grid = el('div', { class: 'pp-attr-groups cp-attr-groups cp-assistant' });
    St().RATING_GROUPS.forEach(function (g) {
      grid.appendChild(el('div', { class: 'pp-attr-group', role: 'group', 'aria-labelledby': 'cp-ar-' + g.id }, [
        el('h4', { class: 'pp-attr-group-title', id: 'cp-ar-' + g.id, text: g.label }),
        el('ul', { class: 'pp-attrs' }, St().RATINGS.filter(function (x) { return x.group === g.id; }).map(function (x) {
          var v = r[x.key];
          return el('li', { class: 'pp-attr', title: x.desc, 'data-rating': x.key }, [
            el('span', { class: 'pp-attr-name', text: x.label }),
            el('span', { class: 'pp-attr-bar', 'aria-hidden': 'true' }, [el('span', { class: 'pp-attr-fill ' + Rt.className(v), style: { width: v + '%' } })]),
            Rt.el(v, { className: 'pp-attr-value', tag: 'strong' })
          ]);
        }))
      ]));
    });
    var traits = c.assistant.traits;
    grid.appendChild(el('div', { class: 'pp-attr-group cp-traits', role: 'group', 'aria-labelledby': 'cp-ar-traits' }, [
      el('h4', { class: 'pp-attr-group-title', id: 'cp-ar-traits', text: 'Special Traits' }),
      traits.length ? el('ul', { class: 'cp-trait-list' }, traits.map(function (t) {
        return el('li', { 'data-trait': t }, [el('span', { class: 'cp-trait', text: St().TRAITS[t].label }), el('span', { class: 'cp-trait-effect', text: St().TRAITS[t].effect })]);
      })) : el('p', { class: 'pp-none', text: 'No special traits.' })
    ]));
    return el('section', { class: 'pp-section pp-ratings', 'aria-labelledby': 'cp-attr-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'cp-attr-title', text: 'Assistant Coach Ratings' }), grid
    ]);
  }

  /* --- contract & GM actions ------------------------------------------------------- */

  function contractSection(save, c, canAct) {
    var k = c.contract;
    var rows = k ? [
      ['Salary', St().money(k.salary) + ' a year'],
      ['Signed', k.signedDate ? dateLabel(k.signedDate) : 'Before the league began'],
      ['Runs through', window.HDSeason.label(k.endSeason)],
      ['Seasons left', String(St().yearsLeft(save, c)) + ' (incl. ' + save.calendar.seasonLabel + ')'],
      ['Remaining value', St().money(St().remainingOwed(save, c))]
    ] : null;
    var actions = [];
    if (canAct && k) {
      actions.push(el('button', { class: 'hd-btn', type: 'button', 'data-cp-act': 'extend', text: 'Extend Contract' }));
      actions.push(el('button', { class: 'hd-btn is-danger', type: 'button', 'data-cp-act': 'terminate', text: 'Terminate Contract' }));
      if (c.interim) actions.unshift(el('button', { class: 'hd-btn is-primary', type: 'button', 'data-cp-act': 'permanent', text: 'Make Permanent Head Coach' }));
    }
    var hist = (c.history || []).slice().reverse();
    return el('section', { class: 'pp-section cp-contract', 'aria-labelledby': 'cp-contract-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'cp-contract-title', text: 'Contract' }),
      rows ? el('dl', { class: 'pp-bio' }, rows.map(function (r) { return row(r[0], r[1]); })) : el('p', { class: 'pp-none', text: 'Not under contract — available to hire.' }),
      actions.length ? el('div', { class: 'cp-actions' }, actions) : null,
      el('p', { class: 'cp-status', role: 'status', 'aria-live': 'polite', 'data-cp-status': '' }),
      hist.length ? el('ul', { class: 'cp-list cp-history-log' }, hist.map(function (h) {
        return el('li', null, [el('strong', { text: (h.date ? dateLabel(h.date) : 'Before the league') + ': ' }), el('span', { text: h.text })]);
      })) : null
    ]);
  }

  function dialogBox(title, text, children, okLabel, danger) {
    return new Promise(function (resolve) {
      var form = el('form', { method: 'dialog' }, [
        el('h2', { class: 'hd-dialog-title', text: title }),
        el('p', { class: 'hd-dialog-text', text: text })
      ].concat(children || []).concat([el('div', { class: 'hd-dialog-actions' }, [
        el('button', { class: 'hd-btn', value: 'cancel', text: 'Cancel', autofocus: true }),
        el('button', { class: 'hd-btn ' + (danger ? 'is-solid-danger' : 'is-primary'), value: 'ok', text: okLabel })
      ])]));
      var d = el('dialog', { class: 'hd-dialog cp-dialog' }, [form]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { var v = d.returnValue; var f = form; setTimeout(function () { d.remove(); }, 0); resolve(v === 'ok' ? f : null); });
      d.showModal();
    });
  }

  function wireActions(section, body, dialog, save, c, opts) {
    section.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cp-act]');
      if (!b) return;
      var act = b.getAttribute('data-cp-act');
      var status = body.querySelector('[data-cp-status]');
      function commit(mutate, done) {
        var copy = window.HDDynasty.editableCopy(save);
        var res = mutate(copy);
        if (res === false || (res && res.done === false)) { status.textContent = 'That couldn’t be done' + (res && res.reason === 'no-assistant' ? ': there’s no assistant to take over.' : '.'); return; }
        opts.onChange(copy).then(function () {
          render(body, dialog, copy, done || c.id, opts);
          var st = body.querySelector('[data-cp-status]'); if (st) st.textContent = typeof res === 'string' ? res : '';
        }).catch(function () { status.textContent = 'The change couldn’t be saved.'; });
      }
      if (act === 'extend') {
        var sel = el('select', { class: 'hd-select', id: 'cp-years' }, [1, 2, 3, 4, 5].map(function (n) { return el('option', { value: String(n), text: n + (n === 1 ? ' year' : ' years') }); }));
        sel.value = '2';
        dialogBox('Extend Contract', 'Add seasons to ' + C().fullName(c) + '’s contract (currently through ' + window.HDSeason.label(c.contract.endSeason) + '). Extensions come with a raise.',
          [el('div', { class: 'hd-field cp-field' }, [el('label', { class: 'hd-label', for: 'cp-years', text: 'Extension length' }), el('div', { class: 'hd-select-wrap' }, [sel])])], 'Extend Contract')
          .then(function (f) {
            if (!f) return;
            var years = Number(f.querySelector('#cp-years').value);
            commit(function (copy) { return window.HDStaff.extend(copy, c.id, years) ? 'Contract extended through ' + window.HDSeason.label(c.contract.endSeason + years) + '.' : false; });
          });
      } else if (act === 'terminate') {
        var isHead = save.coaches.byTeam[c.teamId] === c.id;
        var next = isHead ? St().interimCandidate(save, c.teamId) : null;
        var text = 'Terminate ' + C().fullName(c) + '’s contract? The remaining ' + St().money(St().remainingOwed(save, c)) + ' is still owed.' +
          (isHead ? (next ? ' ' + C().fullName(next) + ' will take over as interim head coach while you look for a replacement.' : ' There is no assistant to take over.') : '');
        dialogBox('Terminate Contract?', text, [], 'Terminate Contract', true).then(function (f) {
          if (!f) return;
          var newHead = null;
          commit(function (copy) {
            var r = window.HDStaff.terminate(copy, c.id);
            if (!r.done) return r;
            newHead = r.interim ? r.interim.id : null;
            return 'Contract terminated.' + (r.interim ? ' ' + C().fullName(r.interim) + ' is the interim head coach.' : '');
          }, null);
        });
      } else if (act === 'permanent') {
        dialogBox('Make Permanent?', 'Remove the interim tag and sign ' + C().fullName(c) + ' as head coach on a 3-year contract?', [], 'Hire as Head Coach').then(function (f) {
          if (!f) return;
          commit(function (copy) { var r = window.HDStaff.hireHead(copy, c.teamId, c.id, null, 3); return r.done ? C().fullName(c) + ' is now the head coach.' : r; });
        });
      }
    });
  }

  /** Renders a coach into the profile dialog body. opts.onChange(nextSave) -> Promise persists GM actions. */
  function render(body, dialog, save, coachId, opts) {
    opts = opts || {};
    var c = C().get(save, coachId);
    body.textContent = '';
    if (!c) { body.appendChild(el('p', { class: 'pp-none', text: 'This coach couldn’t be found.' })); return; }
    var team = c.teamId ? save.teams.filter(function (t) { return t.id === c.teamId; })[0] : null;
    var colors = team ? team.colors : { primary: '#555555', secondary: '#DDDDDD', tertiary: '#999999' };
    dialog.style.setProperty('--c1', dom.hex(colors.primary));
    dialog.style.setProperty('--c2', dom.hex(colors.secondary));
    dialog.style.setProperty('--c3', dom.hex(colors.tertiary));
    var isAssistantView = c.role === 'assistant' && c.assistant && !c.interim;
    var staffOn = !!St() && c.role;
    var ovr = staffOn ? St().overall(c) : C().overall(c);
    var label = staffOn ? St().roleLabel(c) : (team ? 'Head Coach' : 'Coach');
    body.appendChild(el('header', { class: 'pp-head' }, [
      el('div', { class: 'hd-team-accent', 'aria-hidden': 'true' }, [el('span'), el('span'), el('span')]),
      el('div', { class: 'pp-head-body' }, [
        dom.portrait(c.portrait, { className: 'pp-portrait' }),
        el('div', { class: 'pp-ident' }, [
          el('p', { class: 'hd-eyebrow pp-team' }, [team ? el('img', { src: team.logo, alt: '', width: 18, height: 18 }) : null,
            el('span', { text: team ? team.fullName : c.status === 'deceased' ? 'Deceased' : 'Available' })]),
          el('h2', { class: 'pp-name', id: 'pp-name', tabindex: '-1', text: C().fullName(c) }),
          el('p', { class: 'pp-sub', text: label + (isAssistantView ? (c.assistant.traits.length ? ' · ' + c.assistant.traits.map(function (t) { return St().TRAITS[t].label; }).join(' · ') : '') : ' · ' + C().summary(c)) })
        ]),
        el('div', { class: 'pp-badges' }, [
          el('span', { class: 'pp-badge' }, [window.HDRatings.el(ovr, { tag: 'strong', label: 'Coaching overall' }), el('span', { text: 'OVR', 'aria-hidden': 'true' })])
        ])
      ])
    ]));
    var canAct = !!opts.onChange && c.status === 'employed' && c.teamId === save.userTeamId;
    var sections = [bio(save, c), isAssistantView ? assistantRatings(c) : attributes(c)];
    if (c.interim && c.assistant) sections.push(assistantRatings(c));
    var contract = staffOn ? contractSection(save, c, canAct) : null;
    if (contract) sections.push(contract);
    sections.push(history(save, c));
    body.appendChild(el('div', { class: 'pp-sections' }, sections));
    // Listeners live on the section, which is replaced on every render
    if (canAct && contract) wireActions(contract, body, dialog, save, c, opts);
  }

  window.HDCoachProfile = { render: render };
})();
