/* ==========================================================================
   HOOPS DYNASTY — Expansion section (model: scripts/expansion.js)

   HDExpansionUI.render(container, save, ctx)
   Sub-tabs:
   - Overview: current franchises, approved expansion franchises, projected league size,
     the next expansion draft and its status, inaugural seasons; incoming franchises (edit /
     cancel until processing begins); franchises still being set up; the expansion rules and
     whether today's rosters can supply every selection; the expansion offseason's steps.
   - Create Franchise: start from a ready-made expansion franchise or a custom one; the
     setup team editor (scripts/league-editor.js, manage mode, single team) for identity,
     market, arena, logos and colors, plus region and inaugural season; Submit for league
     approval → the announcement pop-up (once per franchise).
   - Protected Players / Expansion Draft: what happens and when (they open the day after the
     Finals of the season before an expansion).
   - Expansion History: completed expansions.
   Persisting: editableCopy → mutate → HDSaves.update → ctx.replaceSave → draw.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function X() { return window.HDExpansion; }
  function Sn() { return window.HDSeason; }
  function T() { return window.HDTeams; }
  function Fr() { return window.HDFranchises; }
  var TABS = [['overview', 'Expansion Overview'], ['create', 'Create Franchise'], ['protect', 'Protected Players'], ['draft', 'Expansion Draft'], ['history', 'Expansion History']];
  var state = null;

  function date(iso) { return iso ? Sn().formatDate(iso) : '—'; }
  function label(Y) { return Sn().label(Y); }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  function logo(src, size, alt) { return el('img', { class: 'xp-logo', src: src || 'assets/logos/custom.svg', alt: alt || '', width: size, height: size }); }
  function confName(id) { var c = Fr().conference(id); return c ? c.name : '—'; }
  function divName(id) { var d = Fr().division(id); return d ? d.name : '—'; }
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
      var view = { overview: overview, create: create, protect: protect, draft: draftView, history: history }[state.tab] || overview;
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
          el('p', { class: 'xp-card-meta', text: [f.team.city + (f.region ? ', ' + f.region : ''), confName(f.team.conference), divName(f.team.division)].join(' · ') }),
          el('p', { class: 'xp-card-meta', text: (f.team.arenaName || 'Arena —') + ' · ' + fmt(f.team.arenaCapacity) + ' seats · ' + (Fr().marketSize(f.team.marketSize) || { label: '—' }).label + ' market' }),
          el('p', { class: 'xp-card-meta', text: (f.status === 'approved' ? 'Approved ' + date(f.approved) + ' · inaugural season ' : 'Being set up · planned for ') + label(f.inaugural) })
        ]),
        actions && !locked ? el('div', { class: 'xp-card-actions' }, actions) : (locked && f.status === 'approved' ? el('span', { class: 'xp-tag' }, [dom.icon('lock'), el('span', { text: 'Processing' })]) : null)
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
          el('p', { class: 'xp-note' + (fz.ok ? '' : ' is-bad'), text: fz.ok
            ? 'Rules check: today’s rosters expose ' + fz.supply + ' selectable players for the ' + fz.need + ' selections needed (projection; protection lists are set after the ' + (s.season) + ' Finals).'
            : 'Rules check: only ' + fz.supply + ' players can be selected for the ' + fz.need + ' selections needed. The expansion draft can’t start until the rules (League Rules) allow it.' })
        ]));
      });
      else out.push(el('section', { class: 'hd-panel xp-panel xp-empty' }, [
        el('h2', { class: 'hd-eyebrow', text: 'No expansion planned' }),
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
    function protect() {
      var n = nextSeason(), r = X().rules(save);
      return [el('section', { class: 'hd-panel xp-panel xp-empty' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Protected Players' }),
        el('p', { text: n ? 'The protection period for the ' + n.label + ' expansion opens ' + (n.protectionOpens ? date(n.protectionOpens) : 'the day after the ' + n.season + ' Finals') + '. Every existing franchise, yours included, can then protect up to ' + r.expansionProtect + ' players; everyone else under contract can be selected.'
          : 'No expansion is planned. When the league approves a new franchise, the protection period opens the day after the Finals of the season before it joins.' }),
        el('p', { class: 'xp-note', text: 'Expansion protection is separate from the Untouchable list in Trades.' })
      ])];
    }
    function draftView() {
      var n = nextSeason(), r = X().rules(save);
      return [el('section', { class: 'hd-panel xp-panel xp-empty' }, [
        el('h2', { class: 'hd-eyebrow', text: 'Expansion Draft' }),
        el('p', { text: n ? 'The ' + n.label + ' expansion draft is held ' + draftWhen(n) + ', before the draft lottery. ' + n.franchises.map(fullName).join(' and ') + ' will make ' + r.expansionPicks + ' selections each; no existing franchise can lose more than ' + r.expansionMaxLoss + '.'
          : 'No expansion draft is scheduled.' })
      ])];
    }
    function history() {
      var h = X().overview(save).history;
      if (!h.length) return [el('section', { class: 'hd-panel xp-panel xp-empty' }, [el('h2', { class: 'hd-eyebrow', text: 'Expansion History' }), el('p', { text: 'The league hasn’t expanded yet. Completed expansions and their full expansion-draft results are kept here permanently.' })])];
      return [el('section', { class: 'hd-panel xp-panel' }, [el('h2', { class: 'hd-eyebrow', text: 'Expansion History' })])];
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
          announce(r.announcement).then(function () { say(r.announcement.headline); var h = root.querySelector('h1'); if (h) h.focus({ preventScroll: true }); });
        });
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

    draw();
  }

  window.HDExpansionUI = { render: render, announce: announce };
})();
