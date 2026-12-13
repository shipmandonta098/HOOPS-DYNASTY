/* ==========================================================================
   HOOPS DYNASTY — GM Office section (model: scripts/gm-office.js)

   HDGMOfficeUI.render(container, save, ctx)
   - Fired: the owner's decision and the job offers (Accept → you run that team).
   - At a glance: Owner Approval (meter, trend, Hot Seat / Ultimatum, what drives
     it), Cap & Payroll (payroll, cap space, tax room, status), Trading Block
     (carousel of up to 5 slots, incoming offers badge → Trades).
   - Inbox: decisions waiting on you, filterable by kind, Open (the section that
     handles it) and Dismiss.
   - Owner Expectations: your contract, job security and this season's mandates
     with live status; the last season reviews.
   - Team Direction: Auto / Contending / Retooling / Rebuilding.
   - Finances: this season's revenue, expenses and ticket price (→ Finances).
   Persisting: editableCopy → mutate → HDSaves.update → ctx.replaceSave → draw.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function GM() { return window.HDGMOffice; }
  function Fn() { return window.HDFinance; }
  function Sn() { return window.HDSeason; }
  function Id() { return window.HDPlayerIdentity; }
  var state = null;

  function team(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function money(v) { return v == null ? '—' : Fn().money(v); }
  function signed(v) { return (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(Math.round(v * 10) / 10); }
  function salaryOf(save, p) {
    var K = window.HDContracts, c = K && K.activeContract(save, p.id), y = c && K.yearFor(c, save.calendar.seasonYear);
    return y ? y.salary : null;
  }
  function meterLevel(a) { return a == null ? '' : a < 20 ? ' is-ultimatum' : a < 35 ? ' is-hot' : a < 50 ? ' is-warn' : ' is-good'; }
  var STATUS_LABEL = { met: 'Met', failed: 'Failed', 'on-track': 'On track', 'at-risk': 'At risk', pending: 'Not started' };

  function panel(title, cls, children, aria) {
    return el('section', { class: 'hd-panel gm-card' + (cls ? ' ' + cls : ''), 'aria-label': aria || title }, [el('h2', { class: 'hd-eyebrow gm-card-title', text: title })].concat(children));
  }

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = { saveId: save.id, kind: '', showParts: false };
    var root = el('div', { class: 'gm-root' });
    container.appendChild(root);
    var msgHost = null;

    function say(t) { if (msgHost) msgHost.textContent = t || ''; }
    function commit(fn, okText) {
      var copy = window.HDDynasty.editableCopy(save), r;
      try { r = fn(copy); } catch (e) { say('Something went wrong; nothing was changed.'); return Promise.resolve(null); }
      if (r === false || (r && r.ok === false)) { say(r && r.message || 'That can’t be done right now.'); return Promise.resolve(null); }
      return window.HDSaves.update(copy).then(function () {
        save = copy;
        if (ctx && ctx.replaceSave) ctx.replaceSave(copy);
        draw();
        say(okText || '');
        return r;
      }).catch(function () { say('The change couldn’t be saved.'); return null; });
    }
    function go(section) { if (ctx && ctx.go) ctx.go(section); }

    function draw() {
      var keep = msgHost ? msgHost.textContent : '';
      root.textContent = '';
      var ov = GM().overview(save);
      msgHost = el('p', { class: 'gm-msg', role: 'status', 'aria-live': 'polite', text: keep });
      if (ov.fired) { drawFired(ov); root.appendChild(msgHost); return; }
      root.appendChild(el('div', { class: 'gm-glance' }, [approvalCard(ov), capCard(ov), blockCard(ov)]));
      root.appendChild(msgHost);
      root.appendChild(el('div', { class: 'gm-grid' }, [inboxCard(), el('div', { class: 'gm-col' }, [ownerCard(ov), directionCard(ov), financeCard()])]));
    }

    /* --- fired ----------------------------------------------------------------------- */
    function drawFired(ov) {
      var f = ov.fired, old = team(save, f.teamId), owner = (save.owners || []).filter(function (o) { return o.teamId === f.teamId; })[0];
      root.appendChild(el('div', { class: 'tr-banner gm-fired-banner is-closed', role: 'alert' }, [
        dom.icon('owner'),
        el('div', null, [
          el('p', { class: 'tr-banner-title', text: f.reason === 'not-renewed' ? 'The ' + old.fullName + ' didn’t renew your contract.' : 'You’ve been fired by the ' + old.fullName + '.' }),
          el('p', { class: 'tr-banner-text', text: (owner ? owner.name + ' made the call' : 'Ownership made the call') + ' after the ' + Sn().label(f.seasonYear) + ' season. Your career isn’t over: ' + f.offers.length + ' teams want to talk. Accept one to keep going; the season can’t advance until you do.' })
        ])
      ]));
      root.appendChild(el('h2', { class: 'hd-eyebrow gm-section-title', text: 'Job offers' }));
      root.appendChild(el('ul', { class: 'gm-offers' }, f.offers.map(function (id) {
        var info = GM().offerInfo(save, id), t = info.team;
        return el('li', { class: 'hd-panel gm-offer', style: { '--team-primary': t.colors && t.colors.primary || 'var(--accent)' } }, [
          el('img', { class: 'gm-offer-logo', src: t.logo, alt: '', width: 48, height: 48 }),
          el('div', { class: 'gm-offer-main' }, [
            el('p', { class: 'gm-offer-name', text: t.fullName }),
            el('p', { class: 'gm-offer-meta', text: info.wins + '–' + info.losses + ' last season · top-8 average ' + (info.strength == null ? '—' : info.strength) + ' OVR · payroll ' + money(info.payroll) }),
            el('p', { class: 'gm-offer-meta', text: 'Owner: ' + (info.owner ? info.owner.name + ' (' + info.owner.personality.replace(/-/g, ' ') + ')' : '—') + ' · best player: ' + (info.best ? Id().fullName(info.best) + ' (' + info.best.overall + ')' : '—') + ' · ' + info.years + '-season deal' })
          ]),
          el('button', { class: 'hd-btn is-primary', type: 'button', 'data-gm-accept': id, text: 'Accept' })
        ]);
      })));
    }

    /* --- at a glance ------------------------------------------------------------------- */
    function approvalCard(ov) {
      var a = ov.approval, sec = ov.security, t = ov.target.target, trend = a == null ? 0 : t - a;
      var kids = [
        el('div', { class: 'gm-approval-head' }, [
          el('strong', { class: 'gm-big', text: a == null ? '—' : Math.round(a) + '%' }),
          el('span', { class: 'gm-pill' + meterLevel(a), text: sec.label })
        ]),
        el('div', { class: 'gm-meter' + meterLevel(a), role: 'meter', 'aria-label': 'Owner approval', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(a || 0)) }, [
          el('span', { class: 'gm-meter-fill', style: { width: clampPct(a) + '%' } }),
          el('span', { class: 'gm-meter-mark is-hot', style: { left: GM().CONFIG.hotSeat + '%' }, title: 'Hot Seat' }),
          el('span', { class: 'gm-meter-mark is-target', style: { left: clampPct(t) + '%' }, title: 'Where approval is heading' })
        ]),
        el('p', { class: 'gm-sub', text: Math.abs(trend) < 1 ? 'Holding steady around ' + Math.round(t) + '%.' : (trend > 0 ? 'Rising' : 'Falling') + ' toward ' + Math.round(t) + '% as games are played.' })
      ];
      if (sec.note) kids.push(el('p', { class: 'gm-warn' + (sec.level === 'ultimatum' || sec.level === 'hot-seat' ? ' is-hot' : ''), text: sec.note }));
      kids.push(el('button', { class: 'gm-link', type: 'button', 'data-gm-parts': '', 'aria-expanded': String(state.showParts), text: state.showParts ? 'Hide what drives it' : 'What drives it' }));
      if (state.showParts) {
        kids.push(el('dl', { class: 'gm-parts' }, ov.target.parts.reduce(function (acc, p) {
          return acc.concat([el('dt', { text: p.label }), el('dd', { class: p.value > 0 ? 'is-good' : p.value < 0 ? 'is-bad' : '', text: signed(p.value) })]);
        }, [el('dt', { text: 'Baseline' }), el('dd', { text: String(GM().CONFIG.base) })])));
      }
      return panel('Owner Approval', 'gm-approval', kids);
    }
    function clampPct(v) { return Math.max(0, Math.min(100, v || 0)); }

    function capCard(ov) {
      var c = ov.cap, max = Math.max(c.tax * 1.15, c.payroll * 1.05);
      return panel('Cap & Payroll', 'gm-cap', [
        el('div', { class: 'gm-approval-head' }, [
          el('strong', { class: 'gm-big', text: money(c.payroll) }),
          el('span', { class: 'gm-pill' + (c.status === 'taxpayer' ? ' is-hot' : c.status === 'over-cap' ? ' is-warn' : ' is-good'), text: c.label })
        ]),
        el('div', { class: 'gm-capbar', role: 'img', 'aria-label': 'Payroll ' + money(c.payroll) + ', cap ' + money(c.cap) + ', tax line ' + money(c.tax) }, [
          el('span', { class: 'gm-capbar-fill' + (c.status === 'taxpayer' ? ' is-hot' : c.status === 'over-cap' ? ' is-warn' : ''), style: { width: (c.payroll / max * 100) + '%' } }),
          el('span', { class: 'gm-capbar-line', style: { left: (c.cap / max * 100) + '%' } }, [el('span', { text: 'Cap' })]),
          el('span', { class: 'gm-capbar-line is-tax', style: { left: (c.tax / max * 100) + '%' } }, [el('span', { text: 'Tax' })])
        ]),
        el('dl', { class: 'gm-kv' }, [
          el('dt', { text: 'Cap space' }), el('dd', { class: c.capSpace >= 0 ? 'is-good' : '', text: c.capSpace >= 0 ? money(c.capSpace) : 'Over by ' + money(-c.capSpace) }),
          el('dt', { text: 'Room under the tax' }), el('dd', { class: c.taxRoom < 0 ? 'is-bad' : '', text: c.taxRoom >= 0 ? money(c.taxRoom) : 'Over by ' + money(-c.taxRoom) }),
          el('dt', { text: 'Salary cap / tax line' }), el('dd', { text: money(c.cap) + ' / ' + money(c.tax) })
        ]),
        el('p', { class: 'gm-sub', text: 'Your league has no aprons or hard cap: the luxury tax is the only payroll line above the cap.' })
      ]);
    }

    function blockCard(ov) {
      var b = ov.block, slots = Math.max(3, Math.min(5, b.players.length || 3)), cards = [];
      for (var i = 0; i < slots; i++) {
        var p = b.players[i];
        cards.push(p ? el('li', { class: 'gm-slot' }, [
          el('button', { class: 'gm-slot-name pp-trigger', type: 'button', 'data-player-id': p.id, 'aria-haspopup': 'dialog', text: Id().fullName(p) }),
          el('span', { class: 'gm-slot-meta', text: p.position + ' · ' + p.age + ' yrs' }),
          el('span', { class: 'gm-slot-row' }, [window.HDRatings.el(p.overall), el('span', { class: 'gm-slot-sal', text: money(salaryOf(save, p)) })])
        ]) : el('li', { class: 'gm-slot is-empty' }, [el('span', { text: 'Open slot' })]));
      }
      return panel('Trading Block', 'gm-block', [
        el('div', { class: 'gm-approval-head' }, [
          el('span', { class: 'gm-sub', text: b.players.length ? b.players.length + ' player' + (b.players.length === 1 ? '' : 's') + (b.picks ? ' and ' + b.picks + ' pick' + (b.picks === 1 ? '' : 's') : '') + ' available' : (b.picks ? b.picks + ' pick' + (b.picks === 1 ? '' : 's') + ' available' : 'Nobody on the block') }),
          el('button', { class: 'gm-badge' + (b.pending ? ' is-on' : ''), type: 'button', 'data-gm-go': 'trades', text: b.pending + ' offer' + (b.pending === 1 ? '' : 's') + ' waiting' })
        ]),
        el('ul', { class: 'gm-carousel', tabindex: '0', 'aria-label': 'Players on your trading block (scrolls sideways)' }, cards),
        el('button', { class: 'gm-link', type: 'button', 'data-gm-go': 'trades', text: 'Manage the block in Trades' })
      ]);
    }

    /* --- inbox --------------------------------------------------------------------------- */
    function inboxCard() {
      var all = GM().inbox(save), counts = {};
      all.forEach(function (x) { counts[x.kind] = (counts[x.kind] || 0) + 1; });
      var list = state.kind ? all.filter(function (x) { return x.kind === state.kind; }) : all;
      var chips = [['', 'All', all.length]].concat(Object.keys(GM().KINDS).map(function (k) { return [k, GM().KINDS[k], counts[k] || 0]; }));
      return panel('Inbox · Action Items', 'gm-inbox', [
        el('div', { class: 'gm-chips', role: 'group', 'aria-label': 'Filter the inbox' }, chips.map(function (c) {
          return el('button', { class: 'gm-chip' + (state.kind === c[0] ? ' is-on' : ''), type: 'button', 'data-gm-kind': c[0], 'aria-pressed': String(state.kind === c[0]), disabled: !!(c[0] && !c[2] && state.kind !== c[0]), text: c[1] + ' (' + c[2] + ')' });
        })),
        list.length ? el('ul', { class: 'gm-items' }, list.map(function (x) {
          return el('li', { class: 'gm-item is-' + x.level }, [
            el('div', { class: 'gm-item-main' }, [
              el('p', { class: 'gm-item-title' }, [el('span', { class: 'gm-item-kind', text: GM().KINDS[x.kind] }), document.createTextNode(x.title)]),
              x.text ? el('p', { class: 'gm-item-text', text: x.text }) : null,
              x.date ? el('p', { class: 'gm-item-date', text: Sn().formatDate(x.date, 'medium') }) : null
            ]),
            el('div', { class: 'gm-item-actions' }, [
              x.section && x.section !== 'front-office' ? el('button', { class: 'hd-btn is-small', type: 'button', 'data-gm-go': x.section, text: 'Open' }) : null,
              el('button', { class: 'hd-btn is-small is-quiet', type: 'button', 'data-gm-dismiss': x.key, 'aria-label': 'Dismiss: ' + x.title, text: 'Dismiss' })
            ])
          ]);
        })) : el('p', { class: 'gm-empty', text: state.kind ? 'Nothing here right now.' : 'No decisions waiting. Your desk is clear.' })
      ]);
    }

    /* --- owner, direction, finances ------------------------------------------------------ */
    function ownerCard(ov) {
      var owner = window.HDDynasty.userOwner(save), sec = ov.security, c = sec.contract;
      var kids = [
        el('div', { class: 'gm-contract' }, [
          el('dl', { class: 'gm-kv' }, [
            el('dt', { text: 'Owner' }), el('dd', { text: owner ? owner.name : '—' }),
            el('dt', { text: 'Your contract' }), el('dd', { text: c ? 'Through ' + Sn().label(c.endSeason) + ' (' + sec.yearsLeft + (sec.yearsLeft === 1 ? ' season' : ' seasons') + ' left)' : '—' }),
            el('dt', { text: 'Job security' }), el('dd', { class: 'gm-sec' + meterLevel(sec.approval), text: sec.label + (sec.approval == null ? '' : ' · ' + Math.round(sec.approval) + '% approval') })
          ])
        ]),
        el('h3', { class: 'hd-eyebrow gm-sub-title', text: save.calendar.seasonLabel + ' mandates' })
      ];
      kids.push(ov.mandates.length ? el('ul', { class: 'gm-mandates' }, ov.mandates.map(function (m) {
        return el('li', { class: 'gm-mandate is-' + m.status }, [
          el('span', { class: 'gm-mstatus', text: STATUS_LABEL[m.status] || m.status }),
          el('div', null, [el('p', { class: 'gm-mtext', text: m.text }), el('p', { class: 'gm-mdetail', text: m.detail })])
        ]);
      })) : el('p', { class: 'gm-empty', text: 'Your mandates start with the next season.' }));
      kids.push(el('p', { class: 'gm-sub', text: 'Each mandate met at season’s end raises the owner’s view of you; each one failed lowers it. Below ' + GM().CONFIG.fireBelow + '% approval at the review, or under ' + GM().CONFIG.renewAt + '% in the last season of your deal, you’re out.' }));
      if (ov.reviews.length) {
        kids.push(el('h3', { class: 'hd-eyebrow gm-sub-title', text: 'Season reviews' }));
        kids.push(el('ul', { class: 'gm-reviews' }, ov.reviews.map(function (r) {
          var met = r.mandates.filter(function (m) { return m.status === 'met'; }).length;
          return el('li', { text: Sn().label(r.seasonYear) + ' · ' + (team(save, r.teamId) || {}).abbreviation + ': ' + met + ' of ' + r.mandates.length + ' mandates met · ' + Math.round(r.approval) + '% approval · ' +
            { retained: 'kept on', renewed: 'contract renewed', fired: 'fired', 'not-renewed': 'not renewed' }[r.outcome] });
        })));
      }
      return panel('Owner Expectations & Directives', 'gm-owner', kids);
    }

    function directionCard(ov) {
      var d = ov.direction, eff = { contending: 'Contending', retooling: 'Retooling', rebuilding: 'Rebuilding' }[d.effective];
      var opts = [['auto', 'Auto', 'Let the front office read the roster and record (now: ' + eff + ').'],
        ['contending', 'Contending', 'Win now: trade partners see you buying; owner expectations go up, losses hurt more.'],
        ['retooling', 'Retooling', 'Stay competitive while reshaping the roster.'],
        ['rebuilding', 'Rebuilding', 'Future first: trade partners see you selling vets for youth and picks; the owner is more patient with losses.']];
      return panel('Team Direction', 'gm-direction', [
        el('div', { class: 'gm-seg', role: 'radiogroup', 'aria-label': 'Team direction' }, opts.map(function (o) {
          return el('button', { class: 'gm-seg-btn' + (d.value === o[0] ? ' is-on' : ''), type: 'button', role: 'radio', 'aria-checked': String(d.value === o[0]), 'data-gm-dir': o[0], disabled: !!(d.locked && d.value !== o[0]), text: o[1] });
        })),
        el('p', { class: 'gm-sub', text: (opts.filter(function (o) { return o[0] === d.value; })[0] || opts[0])[2] }),
        d.locked ? el('p', { class: 'gm-sub', text: 'You can change direction again on ' + Sn().formatDate(d.nextChange, 'medium') + '.' }) : null,
        el('p', { class: 'gm-sub', text: 'This season’s mandates were set when the season began; a new direction shapes next season’s.' })
      ]);
    }

    function financeCard() {
      var FF = window.HDFranchiseFinance, sm = null;
      try { sm = FF && FF.summary ? FF.summary(save, save.userTeamId) : null; } catch (e) { sm = null; }
      if (!sm) return panel('Finances & Tickets', 'gm-fin', [el('p', { class: 'gm-empty', text: 'Finances are unavailable for this save.' })]);
      return panel('Finances & Tickets', 'gm-fin', [
        el('dl', { class: 'gm-kv' }, [
          el('dt', { text: 'Revenue this season' }), el('dd', { text: money(sm.totalRevenue) }),
          el('dt', { text: 'Expenses this season' }), el('dd', { text: money(sm.totalExpenses) }),
          el('dt', { text: 'Net' }), el('dd', { class: sm.net >= 0 ? 'is-good' : 'is-bad', text: (sm.net >= 0 ? '+' : '−') + money(Math.abs(sm.net)) }),
          el('dt', { text: 'Ticket price' }), el('dd', { text: sm.tickets && sm.tickets.price != null ? '$' + Math.round(sm.tickets.price) + (sm.tickets.recommended ? ' (recommended $' + Math.round(sm.tickets.recommended) + ')' : '') : '—' }),
          el('dt', { text: 'Home attendance' }), el('dd', { text: sm.attendance && sm.attendance.homeGames ? Math.round(sm.attendance.occupancy * 100) + '% of capacity' : '—' }),
          el('dt', { text: 'Fan hype' }), el('dd', { text: sm.hype != null ? Math.round(sm.hype) + (sm.hypeLabel ? ' · ' + sm.hypeLabel : '') : '—' })
        ]),
        el('button', { class: 'gm-link', type: 'button', 'data-gm-go': 'finances', text: 'Set ticket prices in Finances' })
      ]);
    }

    root.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || !root.contains(b)) return;
      var v;
      if ((v = b.getAttribute('data-gm-go'))) { go(v); return; }
      if (b.hasAttribute('data-gm-parts')) { state.showParts = !state.showParts; draw(); var t = root.querySelector('[data-gm-parts]'); if (t) t.focus(); return; }
      if (b.hasAttribute('data-gm-kind')) { state.kind = b.getAttribute('data-gm-kind'); draw(); var c = root.querySelector('[data-gm-kind="' + state.kind + '"]'); if (c) c.focus(); return; }
      if ((v = b.getAttribute('data-gm-dismiss'))) { commit(function (s) { GM().dismiss(s, v); }, 'Dismissed.'); return; }
      if ((v = b.getAttribute('data-gm-dir'))) {
        if (v === GM().directionState(save).value) return;
        var label = b.textContent;
        commit(function (s) { var r = GM().setDirection(s, v); if (!r.ok) return { ok: false, message: r.reason === 'cooldown' ? 'You can change direction again on ' + Sn().formatDate(r.until, 'medium') + '.' : 'That direction isn’t available.' }; return r; },
          'Team direction set to ' + label + '.');
        return;
      }
      if ((v = b.getAttribute('data-gm-accept'))) {
        var t2 = team(save, v);
        if (!window.confirm('Take the general manager job with the ' + t2.fullName + '? You’ll run their roster from now on, with a ' + GM().CONFIG.renewYears + '-season contract.')) return;
        commit(function (s) { var r = GM().acceptJob(s, v); return r.ok ? r : { ok: false, message: 'That offer isn’t available.' }; }, 'Welcome to the ' + t2.fullName + '.');
      }
    });

    draw();
  }

  window.HDGMOfficeUI = { render: render };
})();
