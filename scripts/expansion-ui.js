/* ==========================================================================
   HOOPS DYNASTY — Expansion section (model: scripts/expansion.js)

   HDExpansionUI.render(container, save, ctx)
   Sub-tabs:
   - Overview: current franchises, approved expansion franchises, projected league size,
     the next expansion draft and its status, inaugural seasons; incoming franchises (edit /
     cancel until processing begins); franchises still being set up; the expansion rules and
     whether today's rosters can supply every selection, and who the user runs from that season
     (stay, or take control of an incoming franchise); the expansion offseason's steps.
   - Create Franchise: start from a ready-made expansion franchise or a custom one; the
     setup team editor (scripts/league-editor.js, manage mode, single team) for identity,
     market, arena, logos and colors, plus region and inaugural season; Submit for league
     approval → the announcement pop-up (once per franchise).
   - Protected Players: your roster with eligibility, salary and years, checkboxes with lock
     icons and a counter, warnings, Use suggested list / Clear / Confirm (frozen once
     confirmed); the league's lists (submitted / published on draft day). Before the period,
     a read-only preview of the suggestion.
   - Expansion Draft: Start on draft day, the pick on the clock, Simulate Next / Remaining,
     sortable available players (position filter; Select when your franchise is on the
     clock), the selections and the results.
   - Realignment: each coming expansion season's structure (teams, season length, conference and
     division sizes), the schedule checks (blocking ones must be fixed before the season can start),
     the planned moves (Use suggested realignment / Clear plan) and every team's division for that
     season (a select per team; refused plans keep the previous one).
   - Expansion History: every completed expansion with its franchises and full selections.
   Persisting: editableCopy → mutate → HDSaves.update → ctx.replaceSave → draw.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function X() { return window.HDExpansion; }
  function Sn() { return window.HDSeason; }
  function T() { return window.HDTeams; }
  function Fr() { return window.HDFranchises; }
  var TABS = [['overview', 'Expansion Overview'], ['create', 'Create Franchise'], ['protect', 'Protected Players'], ['draft', 'Expansion Draft'], ['realign', 'Realignment'], ['history', 'Expansion History']];
  var state = null;

  function date(iso) { return iso ? Sn().formatDate(iso) : '—'; }
  function label(Y) { return Sn().label(Y); }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  function logo(src, size, alt) { return el('img', { class: 'xp-logo', src: src || 'assets/logos/custom.svg', alt: alt || '', width: size, height: size }); }
  function confName(id) { var c = Fr().conference(id); return c ? c.name : '—'; }
  function divName(id) { return X().slotName(id); }
  function fullName(f) { return T().fullName(f.team) || 'New franchise'; }

  /* --- announcement pop-up --------------------------------------------------------------------- */
  function announce(a) {
    return new Promise(function (resolve) {
      var c = a.colors || {};
      var d = el('dialog', { class: 'hd-dialog xp-announce', 'aria-labelledby': 'xp-ann-title', style: { '--xp-primary': c.primary || '#3A3D44', '--xp-secondary': c.secondary || '#E8E8EA' } }, [
        el('form', { method: 'dialog' }, [
          el('div', { class: 'xp-ann-band', 'aria-hidden': 'true' }),
          el('p', { class: 'hd-eyebrow xp-ann-kicker', text: 'Official league announcement' }),
          el('div', { class: 'xp-ann-head' }, [
            logo(a.logo, 88, a.name + ' logo'),
            el('div', null, [
              el('h2', { class: 'xp-ann-title', id: 'xp-ann-title', text: a.headline }),
              el('p', { class: 'xp-ann-city', text: a.city + (a.region ? ', ' + a.region : '') })
            ])
          ]),
          el('dl', { class: 'xp-ann-facts' }, [
            el('div', null, [el('dt', { text: 'Franchise' }), el('dd', { text: a.name })]),
            el('div', null, [el('dt', { text: 'Conference' }), el('dd', { text: a.conference })]),
            el('div', null, [el('dt', { text: 'Inaugural season' }), el('dd', { text: a.inauguralLabel })]),
            el('div', null, [el('dt', { text: 'League size' }), el('dd', { text: a.sizeFrom + ' → ' + a.sizeTo + ' teams' })])
          ]),
          el('p', { class: 'hd-dialog-text', text: a.body }),
          el('div', { class: 'hd-dialog-actions' }, [el('button', { class: 'hd-btn is-primary', value: 'ok', autofocus: true, text: 'Continue' })])
        ])
      ]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); resolve(); });
      d.showModal();
    });
  }
  function confirmBox(title, text, okLabel) {
    return new Promise(function (resolve) {
      var form = el('form', { method: 'dialog' }, [el('h2', { class: 'hd-dialog-title', text: title }), el('p', { class: 'hd-dialog-text', text: text }),
        el('div', { class: 'hd-dialog-actions' }, [
          el('button', { class: 'hd-btn', value: 'cancel', text: 'Keep it', autofocus: true }),
          el('button', { class: 'hd-btn is-primary', value: 'ok', text: okLabel })
        ])]);
      var d = el('dialog', { class: 'hd-dialog' }, [form]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { var v = d.returnValue; setTimeout(function () { d.remove(); }, 0); resolve(v === 'ok'); });
      d.showModal();
    });
  }

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = { saveId: save.id, tab: 'overview', editId: null };
    X().ensure(save);
    var root = el('div', { class: 'xp-root' });
    container.appendChild(root);
    var msgHost = null, current = save;

    function say(t) { if (msgHost) msgHost.textContent = t || ''; }
    // fn(copy) -> result (false / { ok: false } = nothing saved)
    function commit(fn) {
      var copy = window.HDDynasty.editableCopy(current), r;
      try { r = fn(copy); } catch (e) { say('Something went wrong; nothing was changed.'); return Promise.resolve(null); }
      if (r === false || (r && r.ok === false)) return Promise.resolve(r || null);
      return window.HDSaves.update(copy).then(function () { current = copy; save = copy; ctx.replaceSave(copy); return r; })
        .catch(function (err) { say('Your changes weren’t saved. ' + (err && err.message ? err.message : '')); return null; });
    }

    function draw(focusSel) {
      root.textContent = '';
      root.appendChild(el('header', { class: 'gs-section-head' }, [
        el('p', { class: 'hd-eyebrow', text: save.league.name + ' · ' + save.calendar.seasonLabel }),
        el('h1', { class: 'gs-section-title', tabindex: '-1', text: 'Expansion' }),
        el('p', { class: 'gs-section-sub', text: 'Grow the league: create new franchises, approve them, and bring them in through an expansion draft.' })
      ]));
      root.appendChild(el('div', { class: 'sc-tabs xp-tabs', role: 'tablist', 'aria-label': 'Expansion' }, TABS.map(function (t) {
        return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === t[0]), 'data-xp-tab': t[0], text: t[1] });
      })));
      msgHost = el('p', { class: 'xp-msg', role: 'status', 'aria-live': 'polite' });
      root.appendChild(msgHost);
      var view = { overview: overview, create: create, protect: protect, draft: draftView, realign: realign, history: history }[state.tab] || overview;
      view().forEach(function (k) { if (k) root.appendChild(k); });
      if (focusSel) { var f = root.querySelector(focusSel); if (f) f.focus(); }
    }

    /* --- Overview ------------------------------------------------------------------------------ */
    function stat(lbl, value, sub) {
      return el('div', { class: 'xp-stat' }, [el('span', { class: 'xp-stat-label', text: lbl }), el('strong', { class: 'xp-stat-value', text: value }), sub ? el('span', { class: 'xp-stat-sub', text: sub }) : null]);
    }
    function draftWhen(t) { return t.expansionDraft ? date(t.expansionDraft) : X().CONFIG.protectionDays + ' days after the ' + t.season + ' Finals'; }
    function franchiseCard(f, actions) {
      var locked = X().locked(save, f);
      return el('li', { class: 'xp-card', style: { '--xp-primary': f.team.colors.primary } }, [
        logo(f.team.logo, 48),
        el('div', { class: 'xp-card-main' }, [
          el('p', { class: 'xp-card-name', text: fullName(f) }),
          el('p', { class: 'xp-card-meta', text: [f.team.city + (f.region ? ', ' + f.region : ''), confName(f.team.conference), (f.team.division ? divName(f.team.division) : 'No division')].join(' · ') }),
          el('p', { class: 'xp-card-meta', text: (f.team.arenaName || 'Arena —') + ' · ' + fmt(f.team.arenaCapacity) + ' seats · ' + (Fr().marketSize(f.team.marketSize) || { label: '—' }).label + ' market' }),
          el('p', { class: 'xp-card-meta', text: (f.status === 'approved' ? 'Approved ' + date(f.approved) + ' · inaugural season ' : 'Being set up · planned for ') + label(f.inaugural) })
        ]),
        actions && !locked ? el('div', { class: 'xp-card-actions' }, actions) : (locked && f.status === 'approved' ? el('span', { class: 'xp-tag' }, [dom.icon('lock'), el('span', { text: 'Processing' })]) : null)
      ]);
    }
    // Who the user runs once season S's franchises join: the current team, or one of them
    function controlChooser(S) {
      var cv = X().controlView(save, S), mine = teamOf(save.userTeamId), list = X().incoming(save).filter(function (f) { return f.inaugural === S; });
      var fired = window.HDGMOffice && window.HDGMOffice.blocked(save);
      function choice(id, text, sub, on) {
        return el('button', { class: 'xp-choice' + (on ? ' is-on' : ''), type: 'button', 'aria-pressed': String(on), 'data-xp-control': id, 'data-xp-season': String(S), disabled: !cv.open || (fired && id !== '') }, [
          el('span', { class: 'xp-choice-title', text: text }), el('span', { class: 'xp-muted', text: sub })]);
      }
      return el('div', { class: 'xp-control', role: 'group', 'aria-label': 'Your franchise from ' + label(S) }, [
        el('p', { class: 'xp-control-head', text: 'Your franchise from ' + label(S) }),
        el('div', { class: 'xp-choices' }, [choice('', 'Stay with the ' + (mine ? mine.fullName : 'current team'), 'CPU general managers make the expansion selections.', !cv.franchise)]
          .concat(list.map(function (f) { return choice(f.id, 'Take control of the ' + fullName(f), 'You leave your team on expansion-draft day and make the ' + fullName(f) + '’s selections. Your career record carries over.', cv.franchise && cv.franchise.id === f.id); }))),
        el('p', { class: 'xp-note', text: cv.open ? 'You can change this until the protection period opens.' + (fired ? ' Accept a job in the GM Office first.' : '') : 'This choice is final.' })
      ]);
    }
    function overview() {
      var o = X().overview(save), out = [], next = o.next;
      out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'At a glance' }, [
        el('div', { class: 'xp-stats' }, [
          stat('Current franchises', String(o.teams)),
          stat('Approved expansion franchises', String(o.approved), o.drafts ? o.drafts + ' being set up' : null),
          stat('Projected league size', String(o.projected), o.projected > o.teams ? 'from ' + label(o.seasons[o.seasons.length - 1].season) : null),
          stat('Next expansion draft', next ? draftWhen(next) : '—', next ? 'Protection period opens ' + (next.protectionOpens ? date(next.protectionOpens) : 'the day after the Finals') : null),
          stat('Expansion status', o.status.text),
          stat('Inaugural season', next ? next.label : '—', next ? next.franchises.length + ' franchise' + (next.franchises.length === 1 ? '' : 's') : null)
        ])
      ]));
      // an expansion under way: protection period or expansion draft
      if (o.processing) {
        var pv = o.processing, stepText = pv.status === 'protection' ? 'Protection period: lists freeze on ' + date(pv.date) + ', the day of the expansion draft.'
          : pv.status === 'ready' ? 'Expansion draft day: lists are frozen and ' + pv.pool + ' players are exposed.'
          : 'The expansion draft is under way: ' + pv.selections.length + ' of ' + (pv.order || []).length + ' selections made.';
        out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Expansion under way' }, [
          el('h2', { class: 'hd-eyebrow', text: 'Under way · ' + pv.label + ' expansion' }),
          el('ul', { class: 'xp-cards' }, pv.teams.map(function (t) {
            var tm = t.team || (t.franchise && t.franchise.team) || {};
            return el('li', { class: 'xp-card', style: { '--xp-primary': tm.colors ? tm.colors.primary : null } }, [logo(tm.logo, 48), el('div', { class: 'xp-card-main' }, [
              el('p', { class: 'xp-card-name', text: t.name }),
              el('p', { class: 'xp-card-meta', text: t.team ? 'Joined the league ' + date(t.franchise && t.franchise.joined) : 'Joins on expansion draft day' })
            ]), el('span', { class: 'xp-tag' }, [dom.icon('lock'), el('span', { text: 'Processing' })])]);
          })),
          el('p', { text: stepText }),
          el('div', { class: 'xp-details-actions' }, [
            el('button', { class: 'hd-btn' + (pv.status === 'protection' ? ' is-primary' : ''), type: 'button', 'data-xp-tab': 'protect', text: 'Protected Players' }),
            el('button', { class: 'hd-btn' + (pv.status !== 'protection' ? ' is-primary' : ''), type: 'button', 'data-xp-tab': 'draft', text: 'Expansion Draft' })
          ])
        ]));
      }
      // incoming franchises by season
      if (o.seasons.length) o.seasons.forEach(function (s) {
        var fz = X().feasibility(save, s.season);
        out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Joining in ' + s.label }, [
          el('h2', { class: 'hd-eyebrow', text: 'Joining in ' + s.label + ' · league of ' + s.size }),
          el('ul', { class: 'xp-cards' }, s.franchises.map(function (f) {
            return franchiseCard(f, [
              el('button', { class: 'hd-btn', type: 'button', 'data-xp-edit': f.id, text: 'Edit' }),
              el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-xp-cancel': f.id, text: 'Cancel expansion' })
            ]);
          })),
          controlChooser(s.season),
          el('p', { class: 'xp-note' + (fz.ok ? '' : ' is-bad'), text: fz.ok
            ? 'Rules check: today’s rosters expose ' + fz.supply + ' selectable players for the ' + fz.need + ' selections needed (projection; protection lists are set after the ' + (s.season) + ' Finals).'
            : 'Rules check: only ' + fz.supply + ' players can be selected for the ' + fz.need + ' selections needed. The expansion draft can’t start until the rules (League Rules) allow it.' })
        ]));
      });
      else if (!o.processing) out.push(el('section', { class: 'hd-panel xp-panel xp-empty' }, [
        el('h2', { class: 'hd-eyebrow', text: o.history.length ? 'No further expansion planned' : 'No expansion planned' }),
        el('p', { text: 'The league has ' + o.teams + ' franchises. Create a new one and submit it for approval; the earliest it can join is the ' + label(o.earliest) + ' season.' }),
        el('button', { class: 'hd-btn is-primary', type: 'button', 'data-xp-tab': 'create', text: 'Create a franchise' })
      ]));
      var drafts = X().active(save).filter(function (f) { return f.status === 'draft'; });
      if (drafts.length) out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Being set up' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Being set up (not yet submitted)' }),
        el('ul', { class: 'xp-cards' }, drafts.map(function (f) {
          return franchiseCard(f, [
            el('button', { class: 'hd-btn is-primary', type: 'button', 'data-xp-edit': f.id, text: 'Continue' }),
            el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-xp-cancel': f.id, text: 'Delete' })
          ]);
        }))
      ]));
      // steps of an expansion offseason
      var steps = [
        ['Regular season concludes', null], ['Playoffs conclude', next && next.finalsEnd ? date(next.finalsEnd) : null],
        ['Protection period begins', next && next.protectionOpens ? date(next.protectionOpens) : 'The day after the Finals'],
        ['Franchises finalize protected lists', 'Up to ' + o.rules.expansionProtect + ' players each'],
        ['Expansion draft', next ? draftWhen(next) : X().CONFIG.protectionDays + ' days after the Finals'],
        ['Draft lottery', 'After the expansion draft (expansion years only)'], ['Rookie draft', null], ['Free agency', null],
        ['Remaining offseason', null], ['New season begins', next ? next.label + ' (inaugural)' : null]
      ];
      out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Expansion offseason' }, [
        el('h2', { class: 'hd-eyebrow', text: 'How an expansion offseason runs' }),
        el('ol', { class: 'xp-steps' }, steps.map(function (s2) { return el('li', null, [el('span', { text: s2[0] }), s2[1] ? el('span', { class: 'xp-muted', text: s2[1] }) : null]); })),
        el('p', { class: 'xp-note', text: 'Seasons without expansion keep the ordinary calendar (the lottery in May).' })
      ]));
      var r = o.rules, O = window.HDDynasty.RULE_OPTIONS;
      out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Expansion rules' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Expansion rules' }),
        el('dl', { class: 'xp-rules' }, [
          ['Protected players per team', r.expansionProtect], ['Players a team can lose', r.expansionMaxLoss],
          ['Selections per new franchise', r.expansionPicks], ['New franchises per offseason', r.expansionPerYear],
          ['Expansion draft order', (O.expansionOrder[r.expansionOrder] || {}).label], ['First rookie-draft pick', (O.expansionRookie[r.expansionRookie] || {}).label],
          ['League size limit', o.maxTeams + ' teams']
        ].map(function (x) { return el('div', null, [el('dt', { text: x[0] }), el('dd', { text: String(x[1]) })]); })),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-xp-go': 'settings', text: 'Change in League Rules' })
      ]));
      return out;
    }

    /* --- Create Franchise ---------------------------------------------------------------------- */
    function create() {
      var f = state.editId && X().byId(save, state.editId);
      if (f && (f.status === 'draft' || f.status === 'approved')) return editor(f);
      state.editId = null;
      var have = X().otherTeams(save, null), cat = T().availableExpansion(have).filter(function (c) { return !X().active(save).some(function (a) { return a.source === c.id; }); });
      var out = [];
      out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Start a franchise' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Start a new franchise' }),
        el('p', { class: 'xp-note', text: 'Start from a ready-made expansion franchise or build your own: any city, anywhere. Everything can be customized before you submit it for approval. Earliest inaugural season: ' + label(X().earliestInaugural(save)) + '.' }),
        el('button', { class: 'hd-btn is-primary', type: 'button', 'data-xp-new': '', text: 'Create a custom franchise' }),
        cat.length ? el('ul', { class: 'xp-catalog' }, cat.map(function (c) {
          return el('li', null, [el('button', { class: 'xp-cat', type: 'button', 'data-xp-new': c.id, 'aria-label': 'Start from the ' + c.city + ' ' + c.name }, [
            logo(c.logo && c.logo.src, 40), el('span', null, [el('strong', { text: c.city + ' ' + c.name }), el('span', { class: 'xp-muted', text: confName(c.conference) + ' · ' + (Fr().marketSize(c.marketSize) || { label: '—' }).label + ' market' })])
          ])]);
        })) : null
      ]));
      var drafts = X().active(save);
      if (drafts.length) out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Your franchises' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Your expansion franchises' }),
        el('ul', { class: 'xp-cards' }, drafts.map(function (d) { return franchiseCard(d, [el('button', { class: 'hd-btn', type: 'button', 'data-xp-edit': d.id, text: 'Edit' })]); }))
      ]));
      return out;
    }

    function editor(f) {
      var out = [], locked = X().locked(save, f);
      out.push(el('button', { class: 'hd-btn is-quiet xp-back', type: 'button', 'data-xp-back': '', text: '‹ All expansion franchises' }));
      var opts = X().inauguralOptions(save);
      if (opts.indexOf(f.inaugural) === -1) opts = [f.inaugural].concat(opts);
      var details = el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Franchise details' }, [
        el('h2', { class: 'hd-eyebrow', text: f.status === 'approved' ? 'Approved franchise · ' + fullName(f) : 'New franchise · ' + (f.team.city ? fullName(f) : 'not named yet') }),
        el('div', { class: 'xp-details' }, [
          el('div', { class: 'hd-field' }, [el('label', { class: 'hd-label', for: 'xp-region', text: 'State, province or country' }),
            el('input', { class: 'hd-input', id: 'xp-region', maxlength: String(X().CONFIG.regionMax), value: f.region || '', 'data-xp-region': '', disabled: locked }),
            el('p', { class: 'hd-error', 'data-xp-err': 'region' })]),
          el('div', { class: 'hd-field' }, [el('label', { class: 'hd-label', for: 'xp-inaugural', text: 'Inaugural season' }),
            el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'xp-inaugural', 'data-xp-inaugural': '', disabled: locked }, opts.map(function (Y) { return el('option', { value: String(Y), selected: Y === f.inaugural, text: label(Y) }); }))]),
            el('p', { class: 'hd-error', 'data-xp-err': 'inaugural' })]),
          el('div', { class: 'xp-details-actions' }, [
            el('button', { class: 'hd-btn', type: 'button', 'data-xp-details': '', disabled: locked, text: 'Save details' }),
            f.status === 'draft' ? el('button', { class: 'hd-btn is-primary', type: 'button', 'data-xp-approve': f.id, text: 'Submit for league approval' }) : null,
            el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-xp-cancel': f.id, disabled: locked, text: f.status === 'draft' ? 'Delete' : 'Cancel expansion' })
          ]),
          el('p', { class: 'hd-error', 'data-xp-err': 'rules' }), el('p', { class: 'hd-error', 'data-xp-err': 'id' })
        ])
      ]);
      out.push(details);
      var host = el('div', { class: 'le-manage xp-editor' });
      out.push(host);
      setTimeout(function () {
        var ed = window.HDLeagueEditor.manage({
          container: host,
          scroller: function () { return document.querySelector('.gs-main'); },
          userTeamId: save.userTeamId,
          single: { label: 'Identity, market, arena, logos and colors', saveLabel: 'Save franchise' },
          onSave: function (team) {
            return commit(function (copy) { return X().update(copy, f.id, team, null); }).then(function (r) {
              if (!r) return { ok: false, errors: {} };
              if (r.ok === false) return { ok: false, errors: r.errors };
              f = X().byId(save, f.id);
              var h = details.querySelector('.hd-eyebrow'); if (h) h.textContent = (f.status === 'approved' ? 'Approved franchise · ' : 'New franchise · ') + fullName(f);
              return { ok: true, teams: X().otherTeams(save, f.id).concat([f.team]), message: r.changed.length ? 'The ' + fullName(f) + ' were saved.' : 'No changes to save.' };
            });
          }
        });
        ed.open(X().otherTeams(save, f.id).concat([f.team]), f.id, locked ? { city: true, population: true, division: true, unlocksIn: '—' } : {});
      }, 0);
      return out;
    }
    function showErrs(errors) {
      root.querySelectorAll('[data-xp-err]').forEach(function (p) { p.textContent = (errors || {})[p.getAttribute('data-xp-err')] || ''; });
      var keys = Object.keys(errors || {});
      var editorKeys = keys.filter(function (k) { return ['region', 'inaugural', 'rules', 'id'].indexOf(k) === -1; });
      if (editorKeys.length) say('Fix the franchise first: ' + errors[editorKeys[0]]);
    }

    /* --- Protected Players / Expansion Draft / History --------------------------------------- */
    function nextSeason() { var o = X().overview(save); return o.next; }
    function money(v) { return v ? window.HDFinance.money(v) : '—'; }
    function yearsText(n) { return n ? n + (n === 1 ? ' yr' : ' yrs') : 'Expiring'; }
    function teamOf(id) { return save.teams.filter(function (t) { return t.id === id; })[0] || null; }
    function playerOf(id) { return save.players.filter(function (p) { return p.id === id; })[0] || null; }
    function badge(t) {
      if (!t) return el('span', { class: 'st-muted', text: '—' });
      return el('span', { class: 'st-team', title: t.fullName }, [t.logo ? el('img', { src: t.logo, alt: '', width: '20', height: '20', loading: 'lazy' }) : null, el('span', { class: 'st-abbr', text: t.abbreviation })]);
    }
    function nameCell(id, name, sub) {
      var p = playerOf(id);
      return el('th', { scope: 'row', class: 'st-col-id xp-col-name' }, [el('span', { class: 'fa-id' }, [
        p ? dom.portrait(p.portrait, { className: 'fa-portrait' }) : null,
        el('span', { class: 'fa-id-text' }, [
          p ? el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': id, 'aria-haspopup': 'dialog', title: name }, [el('span', { class: 'st-name', text: name })]) : el('span', { class: 'st-name', text: name }),
          sub ? el('span', { class: 'fa-sub', text: sub }) : null
        ])
      ])]);
    }
    function rating(v) { return el('td', null, [v == null ? el('span', { class: 'st-muted', text: '—' }) : window.HDRatings.el(v)]); }
    function sortHead(cols, key, sort) {
      return el('tr', null, cols.map(function (c) {
        if (!c[2]) return el('th', { scope: 'col', class: c[1] || null }, [c[0] ? el('abbr', { title: c[3] || c[0], text: c[0] }) : el('span', { class: 'hd-visually-hidden', text: c[3] || '' })]);
        var active = sort && sort.key === c[2];
        return el('th', { scope: 'col', class: c[1] || null, 'aria-sort': active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : null }, [
          el('button', { class: 'st-sort', type: 'button', 'data-xp-sort': key + ':' + c[2], title: c[3] || c[0] }, [el('abbr', { title: c[3] || c[0], text: c[0] }), el('span', { class: 'st-arrow', 'aria-hidden': 'true', text: active ? (sort.dir === 'asc' ? '▲' : '▼') : '' })])
        ]);
      }));
    }
    function table(lbl, head, rows, cls) {
      return el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': lbl + ' (scrolls)' }, [
        el('table', { class: 'st-table fa-table xp-table' + (cls ? ' ' + cls : '') }, [el('caption', { class: 'hd-visually-hidden', text: lbl }), el('thead', null, [head]), el('tbody', null, rows)])
      ]);
    }
    function sorted(list, sort, get) {
      return list.slice().sort(function (a, b) {
        var x = get(a, sort.key), y = get(b, sort.key), c = typeof x === 'string' ? x.localeCompare(y) : (x || 0) - (y || 0);
        return (sort.dir === 'asc' ? c : -c) || (b.ovr || 0) - (a.ovr || 0);
      });
    }
    if (!state.psort) state.psort = { key: 'ovr', dir: 'desc' };
    if (!state.dsort) state.dsort = { key: 'ovr', dir: 'desc' };

    function protect() {
      var r = X().rules(save), P = X().processingSeason(save), dr = P != null ? X().draftOf(save, P) : null, out = [];
      var tb = X().protectionTable(save);
      if (!tb.season) return [el('section', { class: 'hd-panel xp-panel xp-empty' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Protected Players' }),
        el('p', { text: 'No expansion is planned. When the league approves a new franchise, the protection period opens the day after the Finals of the season before it joins.' }),
        el('p', { class: 'xp-note', text: 'Expansion protection is separate from the Untouchable list in Trades.' })
      ])];
      if (!dr) {
        var n = nextSeason();
        out.push(el('section', { class: 'hd-panel xp-panel' }, [
          el('h2', { class: 'hd-eyebrow', text: 'Protected Players · ' + label(tb.season) + ' expansion' }),
          el('p', { text: 'The protection period opens ' + (n && n.protectionOpens ? date(n.protectionOpens) : 'the day after the ' + tb.season + ' Finals') + '. Every existing franchise, yours included, can then protect up to ' + r.expansionProtect + ' players; everyone else under contract can be selected, and no team loses more than ' + r.expansionMaxLoss + '.' }),
          el('p', { class: 'xp-note', text: 'Preview: the list the league’s staff would suggest from today’s roster. You choose your own when the period opens. Expansion protection is separate from the Untouchable list in Trades.' })
        ]));
      } else if (dr.control) {
        var cf = X().byId(save, dr.control.franchiseId), from = teamOf(dr.control.from);
        out.push(el('section', { class: 'hd-panel xp-panel' }, [
          el('h2', { class: 'hd-eyebrow', text: (dr.status === 'protection' ? 'Protection period · ' : 'Protected lists frozen · ') + label(P) + ' expansion' }),
          el('p', { text: dr.control.date ? 'You run the ' + fullName(cf) + ' now: they select players, they don’t protect any. The ' + (from ? from.fullName : 'team you left') + '’s list was set by its staff.'
            : 'You’re taking control of the ' + fullName(cf) + ' on ' + date(dr.date) + ', so the ' + (from ? from.fullName : 'current team') + '’s staff set its protected list (you can’t expose players to your own new team).' }),
          el('button', { class: 'hd-btn is-primary', type: 'button', 'data-xp-tab': 'draft', text: 'Expansion Draft' })
        ]));
        return out.concat(leagueLists(P, dr));
      } else {
        var L = dr.lists[save.userTeamId], editable = tb.open, frozen = dr.status !== 'protection';
        var head = el('section', { class: 'hd-panel xp-panel xp-protect-head' }, [
          el('h2', { class: 'hd-eyebrow', text: (frozen ? 'Protected lists frozen · ' : 'Protection period · ') + label(P) + ' expansion' }),
          el('div', { class: 'xp-counter' }, [
            el('strong', { class: 'xp-counter-value', 'aria-live': 'polite', text: tb.count + ' / ' + tb.limit }),
            el('span', { class: 'xp-muted', text: 'players protected' })
          ]),
          el('p', { text: frozen ? 'Lists froze on ' + date(dr.frozen || dr.date) + '.' + (L && L.auto ? ' Your list wasn’t confirmed in time, so it was used as it stood.' : '')
            : tb.confirmed ? 'Your list is confirmed. It can’t change before the expansion draft on ' + date(dr.date) + '.'
            : 'Choose up to ' + tb.limit + ' players, then confirm. Lists freeze on ' + date(dr.date) + ', the day of the expansion draft; an unconfirmed list is used as it stands.' }),
          editable ? el('div', { class: 'xp-details-actions' }, [
            el('button', { class: 'hd-btn', type: 'button', 'data-xp-suggest': '', text: 'Use suggested list' }),
            el('button', { class: 'hd-btn', type: 'button', 'data-xp-clear': '', text: 'Clear' }),
            el('button', { class: 'hd-btn is-primary', type: 'button', 'data-xp-confirm': '', text: 'Confirm protected list' })
          ]) : null
        ]);
        out.push(head);
        var warns = editable ? X().protectionWarnings(save) : [];
        if (warns.length) out.push(el('ul', { class: 'xp-warns', 'aria-label': 'Warnings' }, warns.map(function (w) { return el('li', { class: 'xp-warn' }, [dom.icon('alert'), el('span', { text: w.text })]); })));
      }
      var cols = [['', 'xp-col-check', null, 'Protect'], ['PLAYER', 'st-col-id', 'name'], ['POS', 'st-col-text', 'position'], ['AGE', null, 'age'], ['OVR', null, 'ovr'], ['POT', null, 'pot'],
        ['SALARY', null, 'salary', 'Salary in ' + label(tb.season)], ['YRS', null, 'years', 'Years left from ' + label(tb.season)], ['STATUS', 'st-col-text', null]];
      var rows = sorted(tb.rows, state.psort, function (x, k) { return k === 'name' ? x.name : x[k]; }).map(function (x, i) {
        var full = tb.count >= tb.limit && !x.protected;
        var box = x.eligible ? el('input', { type: 'checkbox', class: 'xp-check', 'data-xp-protect': x.id, checked: x.protected, disabled: !tb.open || full, 'aria-label': 'Protect ' + x.name, title: full ? 'All ' + tb.limit + ' protection slots are used' : null }) : null;
        var status = !x.eligible ? el('span', { class: 'xp-tag is-off', text: x.reason || 'Not eligible' })
          : x.protected ? el('span', { class: 'xp-tag is-on' }, [dom.icon('lock'), el('span', { text: 'Protected' })])
          : el('span', { class: 'xp-tag is-risk', text: 'Exposed' });
        return el('tr', { class: (i % 2 ? 'is-alt' : '') + (x.protected ? ' is-user' : '') + (!x.eligible ? ' is-off' : '') }, [
          el('td', { class: 'xp-col-check' }, [box]), nameCell(x.id, x.name, null), el('td', { class: 'st-col-text', text: x.position }), el('td', { text: String(x.age) }),
          rating(x.ovr), rating(x.pot), el('td', { text: money(x.salary) }), el('td', { text: x.eligible ? yearsText(x.years) : '—' }), el('td', { class: 'st-col-text' }, [status])
        ]);
      });
      out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Your roster' }, [
        el('h2', { class: 'hd-eyebrow', text: (teamOf(save.userTeamId) || {}).fullName + (dr ? '' : ' · suggested preview') }),
        table('Protection list', sortHead(cols, 'p', state.psort), rows)
      ]));
      return dr ? out.concat(leagueLists(P, dr)) : out;
    }
    function leagueLists(P, dr) {
      var frozen = dr.status !== 'protection', out = [];
      var lists = X().draftView(save, P).lists.filter(function (x) { return x.teamId !== save.userTeamId || dr.control; });
      out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'League lists' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Around the league' }),
        el('p', { class: 'xp-note', text: frozen ? 'Every list is final. Exposed players are on the Expansion Draft tab.' : 'CPU teams have submitted their lists. They’re published when lists freeze on draft day.' }),
        table('Protected lists by team', sortHead([['TEAM', 'st-col-text'], ['PROTECTED'], ['STATUS', 'st-col-text'], ['LOST']], 'l', null), lists.map(function (x, i) {
          return el('tr', { class: i % 2 ? 'is-alt' : '' }, [el('td', { class: 'st-col-text' }, [badge(x.team)]), el('td', { text: String(x.count) }),
            el('td', { class: 'st-col-text', text: x.confirmed ? 'Submitted' : 'Pending' }), el('td', { text: String(dr.losses[x.teamId] || 0) })]);
        }), 'xp-compact')
      ]));
      return out;
    }

    /* --- Realignment ------------------------------------------------------------------------- */
    function divOptions(sel) {
      return Fr().CONFERENCES.map(function (c) {
        return el('optgroup', { label: c.name }, Fr().DIVISIONS.filter(function (d) { return d.conference === c.id; }).map(function (d) { return el('option', { value: d.id, selected: d.id === sel, text: d.name }); })
          .concat([el('option', { value: 'none:' + c.id, selected: sel === 'none:' + c.id, text: 'No division (' + c.shortName + ')' })]));
      });
    }
    function realign() {
      var seasons = X().realignSeasons(save), out = [];
      if (!seasons.length) return [el('section', { class: 'hd-panel xp-panel xp-empty' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Realignment' }),
        el('p', { text: 'A realignment can be planned once the league approves a new franchise: it takes effect when the franchise’s first season begins, before that season’s schedule is made.' }),
        el('p', { class: 'xp-note', text: 'Between seasons, a single team’s division can also change in Team Management.' })
      ])];
      seasons.forEach(function (S) {
        var st = X().structure(save, S), sug = X().suggestRealignment(save, S), planned = {};
        (st.plan ? st.plan.moves : []).forEach(function (m) { planned[m.teamId] = m.to; });
        var nSug = Object.keys(sug).filter(function (id) { return sug[id] !== planned[id]; }).length;
        out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'League structure ' + st.label }, [
          el('h2', { class: 'hd-eyebrow', text: 'League structure · ' + st.label }),
          el('div', { class: 'xp-stats' }, [stat('Teams', String(st.teams), st.teams % 2 ? 'Odd: one team rests on every full slate' : 'Even')
            , stat('Regular season', st.seasonGames + ' games', 'per team (League Rules)')]
            .concat(st.conferences.map(function (c) { return stat(c.name, c.size + ' teams', c.divisions.length ? c.divisions.map(function (d) { return d.shortName + ' ' + d.teams.length; }).join(' · ') + (c.noDivision.length ? ' · No division ' + c.noDivision.length : '') : 'No divisions'); }))),
          st.issues.length ? el('ul', { class: 'xp-warns', 'aria-label': 'Schedule checks' }, st.issues.map(function (i) {
            return el('li', { class: 'xp-warn' + (i.severity === 'block' ? ' is-block' : '') }, [dom.icon('alert'), el('span', { text: (i.severity === 'block' ? 'Must fix: ' : '') + i.text })]);
          })) : el('p', { class: 'xp-note', text: 'The ' + st.label + ' schedule can be generated: ' + st.teams + ' teams, ' + st.seasonGames + ' games each, home and away split evenly.' }),
          st.issues.some(function (i) { return i.kind === 'schedule'; }) ? el('p', { class: 'xp-note is-bad', text: 'The ' + st.label + ' season can’t start until this is fixed in League Rules: change the setting named above (season length, division and conference quotas, or Scheduling Method). It applies from next season.' }) : null,
          st.issues.some(function (i) { return i.kind === 'schedule'; }) ? el('button', { class: 'hd-btn', type: 'button', 'data-xp-go': 'settings', text: 'Change in League Rules' }) : null
        ]));
        var mv = st.plan ? st.plan.moves : [];
        out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Planned realignment ' + st.label }, [
          el('h2', { class: 'hd-eyebrow', text: 'Planned realignment · ' + st.label }),
          mv.length ? el('ul', { class: 'xp-moves' }, mv.map(function (m) {
            return el('li', null, [el('strong', { text: m.fullName }), el('span', { class: 'xp-muted', text: divName(m.from) + ' → ' + divName(m.to) })]);
          })) : el('p', { text: 'No changes planned: every team keeps its conference and division.' }),
          el('p', { class: 'xp-note', text: st.plan && st.plan.applied ? 'Took effect on ' + date(st.plan.applied) + '.'
            : 'Takes effect when the ' + st.label + ' season begins, before its schedule is made. Completed seasons keep their alignment.' + (nSug ? ' Suggested: ' + nSug + ' more move' + (nSug === 1 ? '' : 's') + ' to even out the conferences and divisions (teams nearest the smaller group move).' : ' This alignment is balanced.') }),
          st.editable ? el('div', { class: 'xp-details-actions' }, [
            el('button', { class: 'hd-btn' + (nSug ? ' is-primary' : ''), type: 'button', 'data-xp-realign': 'suggest', 'data-xp-season': String(S), disabled: !nSug, text: 'Use suggested realignment' }),
            el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-xp-realign': 'clear', 'data-xp-season': String(S), disabled: !mv.length, text: 'Clear plan' })
          ]) : null
        ]));
        var teams = X().projectedTeams(save, S, true).sort(function (a, b) {
          var da = [];
          Fr().CONFERENCES.forEach(function (c) { Fr().DIVISIONS.forEach(function (d) { if (d.conference === c.id) da.push(d.id); }); da.push('none:' + c.id); });
          return da.indexOf(a.slot) - da.indexOf(b.slot) || String(a.fullName).localeCompare(b.fullName);
        });
        out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Divisions ' + st.label }, [
          el('h2', { class: 'hd-eyebrow', text: 'Divisions · ' + st.label }),
          table('Divisions for ' + st.label, el('tr', null, [el('th', { class: 'st-col-text', scope: 'col', text: 'TEAM' }), el('th', { class: 'st-col-text', scope: 'col', text: 'NOW' }), el('th', { class: 'st-col-text', scope: 'col', text: st.label.toUpperCase() })]),
            teams.map(function (t, i) {
              return el('tr', { class: (i % 2 ? 'is-alt' : '') + (t.slot !== t.current ? ' is-user' : '') }, [
                el('td', { class: 'st-col-text' }, [el('span', { class: 'xp-team' }, [logo(t.logo, 22), el('span', { text: t.fullName + (t.incoming ? ' (new)' : '') })])]),
                el('td', { class: 'st-col-text', text: divName(t.current) }),
                el('td', { class: 'st-col-text' }, [el('div', { class: 'hd-select-wrap xp-div-select' }, [el('select', { class: 'hd-select', 'data-xp-div': t.id, 'data-xp-season': String(S), disabled: !st.editable, 'aria-label': t.fullName + ' division in ' + st.label }, divOptions(t.slot))])])
              ]);
            }), 'xp-compact')
        ]));
      });
      return out;
    }

    function draftView() {
      var r = X().rules(save), P = X().processingSeason(save), out = [];
      var hist = X().overview(save).history, lastDone = hist.length ? hist[hist.length - 1].season : null;
      var S = P != null ? P : null;
      if (S == null) {
        var n = nextSeason();
        out.push(el('section', { class: 'hd-panel xp-panel xp-empty' }, [
          el('h2', { class: 'hd-eyebrow', text: 'Expansion Draft' }),
          el('p', { text: n ? 'The ' + n.label + ' expansion draft is held ' + draftWhen(n) + ', before the draft lottery. ' + n.franchises.map(fullName).join(' and ') + ' will make ' + r.expansionPicks + ' selections each; no existing franchise can lose more than ' + r.expansionMaxLoss + '.'
            : lastDone ? 'No expansion draft is scheduled. The ' + label(lastDone) + ' expansion draft is in Expansion History.' : 'No expansion draft is scheduled.' })
        ]));
        if (lastDone != null && !n) out = out.concat(results(lastDone));
        return out;
      }
      var v = X().draftView(save, S), cur = v.current;
      if (v.status === 'protection') {
        out.push(el('section', { class: 'hd-panel xp-panel' }, [
          el('h2', { class: 'hd-eyebrow', text: 'Expansion Draft · ' + date(v.date) }),
          el('p', { text: 'Teams are finalizing their protected lists. The draft opens on ' + date(v.date) + ': ' + v.teams.map(function (t) { return t.name; }).join(' and ') + ' make ' + v.rules.picks + ' selections each (' + (v.rules.order === 'snake' ? 'snake order' : 'alternating') + '), and no team can lose more than ' + v.rules.maxLoss + '.' }),
          el('button', { class: 'hd-btn', type: 'button', 'data-xp-tab': 'protect', text: 'Set your protected list' })
        ]));
        return out;
      }
      if (v.status === 'ready') {
        out.push(el('section', { class: 'hd-panel xp-panel' }, [
          el('h2', { class: 'hd-eyebrow', text: 'Expansion Draft · today' }),
          el('p', { text: v.pool + ' players are exposed. ' + v.teams.map(function (t) { return t.name; }).join(' and ') + ' make ' + v.rules.picks + ' selections each. If you advance past today, the draft is held automatically.' }),
          el('button', { class: 'hd-btn is-primary', type: 'button', 'data-xp-start': '', text: 'Start Expansion Draft' })
        ]));
      }
      if (cur) {
        var t = teamOf(cur.teamId);
        out.push(el('section', { class: 'hd-panel dr-clock' + (cur.user ? ' is-user' : ''), 'aria-label': 'On the clock' }, [
          el('div', { class: 'dr-clock-team' }, [t && t.logo ? el('img', { src: t.logo, alt: '', width: '44', height: '44' }) : null, el('div', null, [
            el('p', { class: 'hd-eyebrow', text: 'Round ' + cur.round + ' · Pick ' + cur.pick + ' · ' + cur.overall + ' of ' + v.order.length }),
            el('p', { class: 'dr-clock-name', text: (cur.user ? 'You’re on the clock: ' : 'On the clock: ') + (t ? t.fullName : '') })
          ])]),
          el('div', { class: 'dr-clock-actions' }, [
            el('button', { class: 'hd-btn', type: 'button', 'data-xp-sim': 'next', disabled: cur.user, text: 'Simulate Next Pick' }),
            el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-xp-sim': 'rest', text: 'Simulate Remaining' })
          ])
        ]));
      }
      if (v.status === 'ready' || v.status === 'in-progress') {
        var avail = X().available(save, S).map(function (p) {
          var e = X().draftOf(save, S).pool.filter(function (q) { return q.playerId === p.id; })[0], c = window.HDContracts.activeContract(save, p.id), y = c && window.HDContracts.yearFor(c, S);
          return { id: p.id, name: window.HDPlayerIdentity.fullName(p), team: teamOf(e.teamId), teamAbbr: (teamOf(e.teamId) || {}).abbreviation || '', position: p.position, age: p.age, ovr: p.overall, pot: p.potential,
            salary: y ? y.salary : 0, years: c ? window.HDContracts.yearsRemaining(c, S) : 0 };
        });
        if (state.dpos) avail = avail.filter(function (x) { return x.position === state.dpos; });
        var cols = [['PLAYER', 'st-col-id', 'name'], ['FROM', 'st-col-text', 'teamAbbr'], ['POS', 'st-col-text', 'position'], ['AGE', null, 'age'], ['OVR', null, 'ovr'], ['POT', null, 'pot'],
          ['SALARY', null, 'salary', 'Salary in ' + label(S)], ['YRS', null, 'years', 'Years left from ' + label(S)]];
        if (cur && cur.user) cols.push(['', 'tr-col-act', null, 'Select']);
        out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Available players' }, [
          el('h2', { class: 'hd-eyebrow', text: 'Available players' }),
          el('div', { class: 'hd-field st-field xp-filter' }, [el('label', { class: 'hd-label', for: 'xp-dpos', text: 'Position' }),
            el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'xp-dpos', 'data-xp-dpos': '' }, [['', 'All']].concat(['PG', 'SG', 'SF', 'PF', 'C'].map(function (p) { return [p, p]; })).map(function (o) { return el('option', { value: o[0], text: o[1], selected: (state.dpos || '') === o[0] }); }))])]),
          el('p', { class: 'st-count', 'aria-live': 'polite', text: avail.length + ' available' }),
          table('Available players', sortHead(cols, 'd', state.dsort), sorted(avail, state.dsort, function (x, k) { return x[k]; }).map(function (x, i) {
            var cells = [nameCell(x.id, x.name, null), el('td', { class: 'st-col-text' }, [badge(x.team)]), el('td', { class: 'st-col-text', text: x.position }), el('td', { text: String(x.age) }),
              rating(x.ovr), rating(x.pot), el('td', { text: money(x.salary) }), el('td', { text: yearsText(x.years) })];
            if (cur && cur.user) cells.push(el('td', { class: 'tr-col-act' }, [el('button', { class: 'hd-btn is-primary tr-mini', type: 'button', 'data-xp-pick': x.id, 'aria-label': 'Select ' + x.name, text: 'Select' })]));
            return el('tr', { class: (i % 2 ? 'is-alt' : '') + (x.team && x.team.id === save.userTeamId ? ' is-user' : '') }, cells);
          }))
        ]));
      }
      return out.concat(results(S));
    }
    // The selections so far (or the final results) of season S's expansion draft
    function results(S) {
      var v = X().draftView(save, S);
      if (!v || !v.selections.length) return [];
      var out = [];
      if (v.status === 'complete') out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Results' }, [
        el('h2', { class: 'hd-eyebrow', text: label(S) + ' expansion draft · complete' }),
        el('p', { class: 'tr-ok', text: 'Held ' + date(v.completed) + ': ' + v.selections.length + ' selections' + (v.shortfall ? ' (' + v.shortfall + ' short: the exposed players ran out)' : '') + '. The draft lottery and the rookie draft follow.' }),
        el('ul', { class: 'xp-cards' }, v.teams.map(function (t) {
          var mine = v.selections.filter(function (x) { return x.teamId === t.id; });
          var pay = mine.reduce(function (s, x) { return s + (x.salary || 0); }, 0);
          return el('li', { class: 'xp-card', style: { '--xp-primary': t.team ? t.team.colors.primary : null } }, [logo(t.team && t.team.logo, 48), el('div', { class: 'xp-card-main' }, [
            el('p', { class: 'xp-card-name', text: t.name }),
            el('p', { class: 'xp-card-meta', text: mine.length + ' players · team rating ' + (t.team ? t.team.overall : '—') + ' · ' + money(pay) + ' in ' + label(S) + ' salary' })
          ])]);
        }))
      ]));
      var cols = [['PICK'], ['RD'], ['TEAM', 'st-col-text'], ['PLAYER', 'st-col-id'], ['FROM', 'st-col-text'], ['POS', 'st-col-text'], ['AGE'], ['OVR'], ['POT'], ['SALARY'], ['YRS']];
      out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': 'Selections' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Selections' }),
        table('Expansion draft selections', sortHead(cols, 's', null), v.selections.slice().reverse().map(function (x, i) {
          return el('tr', { class: (i % 2 ? 'is-alt' : '') + (x.fromTeamId === save.userTeamId || x.teamId === save.userTeamId ? ' is-user' : '') }, [
            el('td', { text: String(x.overall) }), el('td', { text: String(x.round) }), el('td', { class: 'st-col-text' }, [badge(teamOf(x.teamId))]),
            nameCell(x.playerId, x.name, x.auto ? 'Auto pick' : null), el('td', { class: 'st-col-text' }, [badge(teamOf(x.fromTeamId))]), el('td', { class: 'st-col-text', text: x.position }),
            el('td', { text: String(x.age) }), rating(x.ovr), rating(x.pot), el('td', { text: money(x.salary) }), el('td', { text: yearsText(x.years) })
          ]);
        }))
      ]));
      return out;
    }
    function history() {
      var h = X().overview(save).history;
      if (!h.length) return [el('section', { class: 'hd-panel xp-panel xp-empty' }, [el('h2', { class: 'hd-eyebrow', text: 'Expansion History' }), el('p', { text: 'The league hasn’t expanded yet. Completed expansions and their full expansion-draft results are kept here permanently.' })])];
      var out = [];
      h.slice().reverse().forEach(function (rec) {
        var v = X().draftView(save, rec.season);
        out.push(el('section', { class: 'hd-panel xp-panel', 'aria-label': label(rec.season) + ' expansion' }, [
          el('h2', { class: 'hd-eyebrow', text: label(rec.season) + ' expansion · ' + rec.franchiseIds.length + ' franchise' + (rec.franchiseIds.length === 1 ? '' : 's') }),
          el('ul', { class: 'xp-cards' }, rec.franchiseIds.map(function (id) {
            var f = X().byId(save, id), t = teamOf(id), team = t || (f && f.team) || {};
            return el('li', { class: 'xp-card', style: { '--xp-primary': team.colors ? team.colors.primary : null } }, [logo(team.logo, 48), el('div', { class: 'xp-card-main' }, [
              el('p', { class: 'xp-card-name', text: t ? t.fullName : f ? fullName(f) : id }),
              el('p', { class: 'xp-card-meta', text: [(f ? f.team.city + (f.region ? ', ' + f.region : '') : null), confName(team.conference), (team.division ? divName(team.division) : 'No division')].filter(Boolean).join(' · ') }),
              el('p', { class: 'xp-card-meta', text: 'Approved ' + date(f && f.approved) + ' · joined ' + date(f && f.joined) + ' · inaugural season ' + label(rec.season) })
            ])]);
          })),
          el('p', { class: 'xp-note', text: 'Expansion draft ' + date(rec.date) + ': ' + rec.selections + ' selections' + (rec.shortfall ? ' (' + rec.shortfall + ' short)' : '') + (v ? ' · protect ' + v.rules.protect + ', max loss ' + v.rules.maxLoss + ', ' + v.rules.picks + ' picks each' : '') + '.' }),
          v && v.selections.length ? el('details', { class: 'xp-details-block' }, [el('summary', { text: 'All ' + v.selections.length + ' selections' })].concat(results(rec.season).slice(-1))) : null
        ]));
      });
      return out;
    }

    /* --- events ------------------------------------------------------------------------------- */
    root.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || !root.contains(b)) return;
      var v;
      if ((v = b.getAttribute('data-xp-tab'))) { state.tab = v; if (v !== 'create') state.editId = null; draw('[data-xp-tab="' + v + '"][role="tab"]'); return; }
      if (b.hasAttribute('data-xp-go')) { if (ctx && ctx.go) ctx.go(b.getAttribute('data-xp-go')); return; }
      if (b.hasAttribute('data-xp-back')) { state.editId = null; draw(); return; }
      if (b.hasAttribute('data-xp-edit')) { state.tab = 'create'; state.editId = b.getAttribute('data-xp-edit'); draw(); return; }
      if (b.hasAttribute('data-xp-new')) {
        var src = b.getAttribute('data-xp-new') || null, made = null;
        commit(function (copy) { var r = X().create(copy, { source: src }); made = r.franchise; return r; }).then(function (r) {
          if (!r || !made) return;
          state.tab = 'create'; state.editId = made.id; draw();
          say(src ? 'The ' + fullName(made) + ' are ready to customize.' : 'Name your franchise, then save it.');
        });
        return;
      }
      if (b.hasAttribute('data-xp-details')) {
        var id = state.editId, region = root.querySelector('[data-xp-region]').value, ina = Number(root.querySelector('[data-xp-inaugural]').value);
        commit(function (copy) { return X().update(copy, id, null, { region: region, inaugural: ina }); }).then(function (r) {
          if (!r) return;
          if (r.ok === false) { showErrs(r.errors); return; }
          showErrs({}); say('Details saved.');
        });
        return;
      }
      if (b.hasAttribute('data-xp-approve')) {
        var aid = b.getAttribute('data-xp-approve'), dirty = false;
        var region2 = root.querySelector('[data-xp-region]'), ina2 = root.querySelector('[data-xp-inaugural]');
        commit(function (copy) {
          var u = X().update(copy, aid, null, { region: region2 ? region2.value : '', inaugural: ina2 ? Number(ina2.value) : undefined });
          if (!u.ok) return u;
          var r = X().approve(copy, aid);
          if (r.ok) X().markAnnounced(copy, aid);
          return r;
        }).then(function (r) {
          if (!r) return;
          if (r.ok === false) { showErrs(r.errors); return; }
          void dirty;
          state.tab = 'overview'; state.editId = null; draw();
          announce(r.announcement).then(function () { say(r.announcement.headline + (r.warnings && r.warnings.length ? ' Note: ' + r.warnings[0] + ' See Realignment.' : '')); var h = root.querySelector('h1'); if (h) h.focus({ preventScroll: true }); });
        });
        return;
      }
      if ((v = b.getAttribute('data-xp-sort'))) {
        var parts = v.split(':'), key = { p: 'psort', d: 'dsort' }[parts[0]];
        if (!key) return;
        var cur = state[key];
        state[key] = cur.key === parts[1] ? { key: parts[1], dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key: parts[1], dir: parts[1] === 'name' || parts[1] === 'position' || parts[1] === 'teamAbbr' ? 'asc' : 'desc' };
        draw('[data-xp-sort="' + v + '"]');
        return;
      }
      if (b.hasAttribute('data-xp-suggest') || b.hasAttribute('data-xp-clear')) {
        var clear = b.hasAttribute('data-xp-clear');
        commit(function (copy) {
          var S0 = X().processingSeason(copy);
          return X().setProtected(copy, clear ? [] : X().suggest(copy, copy.userTeamId, S0, X().draftOf(copy, S0).rules.protect));
        }).then(function (r) { if (!r) return; if (r.ok === false) { say(r.message); return; } draw(); say(clear ? 'Every player is exposed until you protect someone.' : 'Suggested list applied: review it, then confirm.'); });
        return;
      }
      if (b.hasAttribute('data-xp-confirm')) {
        var tb0 = X().protectionTable(save);
        confirmBox('Confirm your protected list?', tb0.count + ' of ' + tb0.limit + ' players protected. The list is frozen once confirmed; every other player under contract can be selected (you lose at most ' + X().rules(save).expansionMaxLoss + ').', 'Confirm list').then(function (ok) {
          if (!ok) return;
          commit(function (copy) { return X().confirmProtected(copy); }).then(function (r) { if (!r) return; if (r.ok === false) { say('The list can’t be confirmed now.'); return; } draw(); say('Protected list confirmed.'); });
        });
        return;
      }
      if (b.hasAttribute('data-xp-control')) {
        var fid = b.getAttribute('data-xp-control'), S2 = Number(b.getAttribute('data-xp-season'));
        commit(function (copy) {
          if (fid) return X().setControl(copy, fid, true);
          var cv = X().controlView(copy, S2);
          return cv.franchise ? X().setControl(copy, cv.franchise.id, false) : false;
        }).then(function (r) {
          if (!r) return;
          if (r.ok === false) { say(r.message || 'That can’t change now.'); return; }
          draw('[data-xp-control="' + fid + '"]');
          var f2 = fid && X().byId(save, fid);
          say(f2 ? 'You’ll take control of the ' + fullName(f2) + ' on expansion-draft day.' : 'You’ll stay with the ' + (teamOf(save.userTeamId) || {}).fullName + '.');
        });
        return;
      }
      if ((v = b.getAttribute('data-xp-realign'))) {
        var S3 = Number(b.getAttribute('data-xp-season'));
        commit(function (copy) { return v === 'clear' ? X().setRealignment(copy, S3, null) : X().setRealignment(copy, S3, X().suggestRealignment(copy, S3), 'suggested'); }).then(function (r) {
          if (!r) return;
          if (r.ok === false) { say(r.errors.plan); return; }
          draw('[data-xp-realign="' + v + '"]');
          say(v === 'clear' ? 'Realignment plan cleared.' : 'Suggested realignment planned for ' + label(S3) + '.');
        });
        return;
      }
      if (b.hasAttribute('data-xp-start')) {
        commit(function (copy) { return X().start(copy); }).then(function (r) { if (!r) return; if (r.ok === false) { say(r.message || 'The expansion draft can’t start yet.'); return; } draw(); say('The expansion draft is under way.'); });
        return;
      }
      if ((v = b.getAttribute('data-xp-sim'))) {
        commit(function (copy) { return v === 'next' ? X().simNext(copy) : X().simRemaining(copy, { includeUser: false }); }).then(function (r) {
          if (!r) return;
          draw();
          var S1 = X().processingSeason(save), last = null;
          if (S1 == null) { var hh = X().overview(save).history; S1 = hh.length ? hh[hh.length - 1].season : null; }
          var dv = S1 != null ? X().draftView(save, S1) : null;
          if (dv && dv.selections.length) last = dv.selections[dv.selections.length - 1];
          say(dv && dv.status === 'complete' ? 'The expansion draft is complete.' : r.stopped === 'user' ? 'You’re on the clock.' : last ? 'Pick ' + last.overall + ': ' + (teamOf(last.teamId) || {}).name + ' select ' + last.name + '.' : '');
        });
        return;
      }
      if ((v = b.getAttribute('data-xp-pick'))) {
        commit(function (copy) { return X().select(copy, v, { user: true }); }).then(function (r) { if (!r) return; if (r.ok === false) { say('That player can’t be selected.'); return; } draw(); say('You selected ' + r.selection.name + '.'); });
        return;
      }
      if (b.hasAttribute('data-xp-cancel')) {
        var cid = b.getAttribute('data-xp-cancel'), f = X().byId(save, cid);
        if (!f) return;
        var isDraft = f.status === 'draft';
        confirmBox(isDraft ? 'Delete this franchise?' : 'Cancel the ' + fullName(f) + '?', isDraft ? 'The ' + (f.team.city ? fullName(f) : 'unnamed franchise') + ' will be deleted. It was never submitted, so nothing else changes.'
          : 'The league withdraws its approval and the ' + fullName(f) + ' won’t join in ' + label(f.inaugural) + '. A league news story reports the decision.', isDraft ? 'Delete' : 'Cancel expansion').then(function (ok) {
          if (!ok) return;
          commit(function (copy) { return X().cancel(copy, cid); }).then(function (r) {
            if (!r) return;
            if (r.ok === false) { say(r.reason === 'processing' ? 'This expansion is already being processed.' : 'That can’t be canceled.'); return; }
            state.editId = null; draw();
            say(r.removed ? 'Franchise deleted.' : 'The ' + fullName(f) + ' expansion was canceled.');
          });
        });
      }
    });

    root.addEventListener('change', function (e) {
      var t = e.target, v;
      if ((v = t.getAttribute('data-xp-protect'))) {
        var on = t.checked;
        commit(function (copy) {
          var S0 = X().processingSeason(copy), L = X().draftOf(copy, S0).lists[copy.userTeamId];
          var ids = L.ids.filter(function (id) { return id !== v; });
          if (on) ids.push(v);
          return X().setProtected(copy, ids);
        }).then(function (r) {
          if (!r) { t.checked = !on; return; }
          if (r.ok === false) { t.checked = !on; say(r.message); return; }
          draw('[data-xp-protect="' + v + '"]');
          var tb = X().protectionTable(save);
          say((on ? 'Protected. ' : 'Exposed. ') + tb.count + ' of ' + tb.limit + ' protected.');
        });
        return;
      }
      if ((v = t.getAttribute('data-xp-div'))) {
        var S4 = Number(t.getAttribute('data-xp-season')), to = t.value;
        commit(function (copy) {
          var map = {};
          X().projectedTeams(copy, S4, true).forEach(function (x) { if (x.slot !== x.current) map[x.id] = x.slot; });
          map[v] = to;
          return X().setRealignment(copy, S4, map, 'user');
        }).then(function (r) {
          if (!r) { draw('[data-xp-div="' + v + '"]'); return; }
          if (r.ok === false) { draw('[data-xp-div="' + v + '"]'); say(r.errors.plan); return; }
          draw('[data-xp-div="' + v + '"]');
          say('Planned: ' + divName(to) + '.');
        });
        return;
      }
      if (t.hasAttribute('data-xp-dpos')) { state.dpos = t.value || null; draw('[data-xp-dpos]'); }
    });

    draw();
  }

  window.HDExpansionUI = { render: render, announce: announce };
})();
