/* ==========================================================================
   HOOPS DYNASTY — Trades section
   Lays out HDTrades (scripts/trades.js), which owns every rule and number:
   pick ownership, legality, the CPU general managers' answers, proposals and
   execution. This file only shows them and passes the user's choices back.
   Styles: styles/trades.css (tables reuse the Stats look, styles/stats.css)

   - Overview: pending proposals, block and untouchable counts, payroll and cap
     space, roster, and the trade deadline / window (prominent banner).
   - Sub-tabs:
       Trade Finder: pick players and picks to offer, what you want back (any,
         players, picks, young talent, immediate contributors, salary relief,
         a position) and one team or all; results show both sides, salaries,
         payroll / roster impact and why the deal works for each team.
         Review, Negotiate (opens the builder) or Accept (proposed for real:
         the GM still answers; a yes is confirmed before anything moves).
       Trade Proposals: pending CPU offers and counteroffers (Accept with a
         confirmation, Decline, Counteroffer = builder prefilled, Review), the
         recent answers and completed trades.
       Trading Block: what you've made available and the return you prefer;
         add players and picks from your roster.
       Draft Picks: your picks (own and acquired) and the picks you owe, within
         the league's horizon (Settings › Draft & Lottery). Your own picks can be
         protected when you trade them (HDPickProtections; Build a Trade).
       Untouchables: players you won't move (CPU offers and the finder leave
         them out; not a no-trade clause).
   - Build a Trade: both rosters and pick lists, the legality check with every
     warning, the financial impact for both teams, Submit Trade Proposal.
     explore(teamId, playerId) (the Watch List's Explore Trade) opens it on the
     next render with that team and that player asked for.
   - Every change is made on a copy of the save and persisted (HDSaves.update,
     ctx.replaceSave). Names open profiles (delegated [data-player-id]).

   HDTradesUI.render(container, save, ctx)
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function T() { return window.HDTrades; }
  function K() { return window.HDContracts; }
  function Sn() { return window.HDSeason; }
  function money(v) { return v == null ? '—' : window.HDFinance.money(v); }

  var TABS = [['finder', 'Trade Finder'], ['proposals', 'Trade Proposals'], ['block', 'Trading Block'], ['picks', 'Draft Picks'], ['untouchables', 'Untouchables']];
  var STATUS_TEXT = { accepted: 'Accepted', declined: 'Declined', expired: 'Expired', invalid: 'No longer valid', countered: 'Countered', pending: 'Pending' };

  var state = null;
  function defaults(save) {
    return { saveId: save.id, tab: 'finder', sel: {}, pref: 'any', position: 'PG', team: '', results: null, searching: false,
      builder: null, sort: { key: 'ovr', dir: 'desc' } };
  }

  function name(p) { return p.firstName + ' ' + p.lastName; }
  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function playerOf(save, id) { return (save.players || []).filter(function (p) { return p.id === id; })[0] || null; }
  function cityName(t) { return t ? t.city + ' ' + t.name : 'Unknown team'; }
  function teamBadge(t) {
    if (!t) return el('span', { class: 'st-muted', text: '—' });
    return el('span', { class: 'st-team', title: cityName(t) }, [
      t.logo ? el('img', { src: t.logo, alt: '', width: '20', height: '20', loading: 'lazy' }) : null,
      el('span', { class: 'st-abbr', text: t.abbreviation })
    ]);
  }
  function ratingCell(v) { return el('td', null, [v == null ? el('span', { class: 'st-muted', text: '—' }) : window.HDRatings.el(v)]); }
  function wstar(kind, id, label, node) { var U = window.HDWatchListUI; return U ? U.withStar(kind, id, label, node) : node; }   // the Watch List star (watchlist-ui.js)
  function lock(title) { return el('span', { class: 'tr-lock', title: title || 'Untouchable', 'aria-label': title || 'Untouchable' }, [dom.icon('lock')]); }
  function nameButton(p) {
    return wstar('player', p.id, name(p), el('button', { class: 'st-player pp-trigger', type: 'button', 'data-player-id': p.id, 'aria-haspopup': 'dialog', title: name(p) }, [el('span', { class: 'st-name', text: name(p) })]));
  }
  function playerCell(p, extra, locked) {
    return el('th', { scope: 'row', class: 'st-col-id tr-col-name' }, [
      el('span', { class: 'fa-id' }, [
        dom.portrait(p.portrait, { className: 'fa-portrait' }),
        el('span', { class: 'fa-id-text' }, [
          el('span', { class: 'tr-name-line' }, [nameButton(p), locked ? lock() : null]),
          extra ? el('span', { class: 'fa-sub', text: extra }) : null
        ])
      ])
    ]);
  }
  function compare(a, b, dir) {
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    var c = typeof a === 'string' ? a.localeCompare(b) : a - b;
    return dir === 'asc' ? c : -c;
  }
  function select(id, label, value, opts, attr) {
    var a = { class: 'hd-select', id: id }; a[attr] = '';
    return el('div', { class: 'hd-field st-field' }, [
      el('label', { class: 'hd-label', for: id, text: label }),
      el('div', { class: 'hd-select-wrap' }, [el('select', a, opts.map(function (o) { return el('option', { value: o[0], text: o[1], selected: String(o[0]) === String(value) }); }))])
    ]);
  }
  function scroll(label, table) { return el('div', { class: 'st-scroll', tabindex: '0', role: 'region', 'aria-label': label + ' (scrolls)' }, [table]); }

  // contract facts for a player (current cap year)
  function contractOf(save, p, C) {
    var c = K().activeContract(save, p.id);
    if (!c) return { salary: null, exp: '—', expTitle: '', gtd: null };
    var fa = K().freeAgency(c), last = fa && fa.year ? fa.year - 1 : null;
    return { salary: T().salaryOf(save, p, C.baseYear), exp: last ? Sn().label(last) : '—', expTitle: fa && fa.year ? 'Free agent in the summer of ' + fa.year + (fa.conditional && fa.conditional.length ? ' (options pending)' : '') : '',
      gtd: K().remainingGuaranteed(c, save.calendar.seasonYear) };
  }

  function confirmBox(title, text, okLabel, extra) {
    return new Promise(function (resolve) {
      var form = el('form', { method: 'dialog' }, [el('h2', { class: 'hd-dialog-title', text: title }), el('p', { class: 'hd-dialog-text', text: text })].concat(extra || []).concat([
        el('div', { class: 'hd-dialog-actions' }, [
          el('button', { class: 'hd-btn', value: 'cancel', text: 'Cancel', autofocus: true }),
          el('button', { class: 'hd-btn is-primary', value: 'ok', text: okLabel })
        ])]));
      var d = el('dialog', { class: 'hd-dialog tr-dialog' }, [form]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { var v = d.returnValue; setTimeout(function () { d.remove(); }, 0); resolve(v === 'ok'); });
      d.showModal();
    });
  }

  /* --- shared pieces: asset lists, money summary, GM quote ------------------------------------------ */

  // a pick's protection (its own, or the terms being attached in this deal)
  function pickTermsText(pk, a) {
    var spec = a && a.protection;
    return spec ? T().protectionTerms({ protection: spec }) : pk.protection ? T().protectionTerms(pk) : T().protectionLabel(pk);
  }
  function swapsBlock(save, swaps) {
    if (!swaps || !swaps.length) return null;
    return el('div', { class: 'tr-swaps' }, [
      el('h4', { class: 'tr-side-title', text: 'Pick swaps' }),
      el('ul', { class: 'tr-assets' }, swaps.map(function (sw) { return el('li', { class: 'tr-asset tr-swap-item', text: T().swapPhrase(save, sw, save.userTeamId) + ' if it lands earlier.' }); }))
    ]);
  }
  function assetItem(save, a, from, C) {
    if (a.kind === 'player') {
      var p = playerOf(save, a.id);
      if (!p) return el('li', { class: 'tr-asset', text: 'A player no longer in the league' });
      var k = contractOf(save, p, C);
      return el('li', { class: 'tr-asset' }, [
        dom.portrait(p.portrait, { className: 'fa-portrait' }),
        el('span', { class: 'tr-asset-text' }, [
          el('span', { class: 'tr-name-line' }, [nameButton(p), el('span', { class: 'tr-asset-ovr' }, [window.HDRatings.el(p.overall)])]),
          el('span', { class: 'fa-sub', text: p.position + ' · Age ' + p.age + ' · POT ' + (p.potential || p.overall) + ' · ' + money(k.salary) + ' · thru ' + k.exp })
        ])
      ]);
    }
    var pk = T().pickById(save, a.id);
    if (!pk) return el('li', { class: 'tr-asset', text: 'A pick no longer available' });
    var proj = T().projection(save, pk, C);
    return el('li', { class: 'tr-asset' }, [
      el('span', { class: 'tr-pick-icon', 'aria-hidden': 'true', text: window.HDDraftRules.roundShort(pk.round) }),
      el('span', { class: 'tr-asset-text' }, [
        el('span', { class: 'tr-asset-name', text: T().pickLabel(save, pk, { ownerId: from }) }),
        el('span', { class: 'fa-sub', text: pickTermsText(pk, a) + (T().swapLabel(save, pk) ? ' · ' + T().swapLabel(save, pk) : '') + (proj.range ? ' · Projected ' + proj.text.replace('Picks ', '') : '') + (pk.originalTeamId !== from ? ' · Originally ' + (teamOf(save, pk.originalTeamId) || {}).abbreviation : '') })
      ])
    ]);
  }
  function assetColumn(save, title, assets, from, C) {
    return el('div', { class: 'tr-side' }, [
      el('h4', { class: 'tr-side-title', text: title }),
      assets.length ? el('ul', { class: 'tr-assets' }, assets.map(function (a) { return assetItem(save, a, from, C); })) : el('p', { class: 'st-muted tr-empty', text: 'Nothing' })
    ]);
  }
  function moneyRows(save, check, user, other) {
    if (!check || !check.teams || !check.teams[user]) return null;
    var cols = [user, other].filter(function (id) { return check.teams[id]; });
    var row = function (label, f, title) {
      return el('tr', null, [el('th', { scope: 'row', title: title || null, text: label })].concat(cols.map(function (id) { return el('td', null, f(check.teams[id], id)); })));
    };
    var txt = function (s, cls) { return [el('span', { class: cls || null, text: s })]; };
    return el('div', { class: 'tr-money' }, [
      el('table', { class: 'tr-money-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Financial and roster impact' }),
        el('thead', null, [el('tr', null, [el('td')].concat(cols.map(function (id) { var t = teamOf(save, id); return el('th', { scope: 'col' }, [teamBadge(t)]); })))]),
        el('tbody', null, [
          row('Salary out', function (x) { return txt(money(x.salaryOut)); }),
          row('Salary in', function (x) { return txt(money(x.salaryIn)); }),
          row('Payroll', function (x) { return txt(money(x.payrollBefore) + ' → ' + money(x.payrollAfter)); }, 'This season’s cap hits (next season’s once the Finals are over)'),
          row('Cap space', function (x) { return txt(money(x.capSpaceAfter), x.capSpaceAfter >= 0 ? 'is-good' : 'is-bad'); }, 'After the trade'),
          row('Luxury tax', function (x) { return txt(x.taxAfter || x.taxBefore ? money(x.taxBefore) + ' → ' + money(x.taxAfter) : 'Under the tax', x.taxAfter > x.taxBefore ? 'is-bad' : x.taxAfter < x.taxBefore ? 'is-good' : null); }, 'Projected tax bill on this payroll'),
          row('Roster', function (x) { return txt(x.rosterBefore + ' → ' + x.rosterAfter + ' / ' + x.rosterMax, x.rosterAfter > x.rosterMax ? 'is-bad' : null); })
        ])
      ])
    ]);
  }
  function errorsList(errors) {
    if (!errors || !errors.length) return null;
    return el('ul', { class: 'tr-errors', role: 'list' }, errors.map(function (e) { return el('li', { text: e.text }); }));
  }
  function quote(save, teamId, gm, text) {
    if (!text) return null;
    var t = teamOf(save, teamId);
    return el('figure', { class: 'tr-quote' }, [
      el('blockquote', null, [el('p', { text: '“' + text + '”' })]),
      el('figcaption', { text: '— ' + (gm || 'General manager') + ', ' + cityName(t) + ' GM' })
    ]);
  }
  function whyBlock(save, lines, label) {
    if (!lines || !lines.length) return null;
    return el('div', { class: 'tr-why' }, [el('h5', { class: 'tr-why-title', text: label }), el('ul', null, lines.map(function (l) { return el('li', { text: l }); }))]);
  }

  /* --- render ----------------------------------------------------------------------------------------- */

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = defaults(save);
    // the Watch List's Explore Trade: the builder with that player asked for
    if (pendingExplore) {
      state.tab = 'finder';
      state.builder = { teamId: pendingExplore.teamId, mine: {}, theirs: {}, fromProposalId: null, reply: null };
      state.builder.theirs[pendingExplore.playerId] = 'player';
      pendingExplore = null;
    }
    var user = save.userTeamId;
    var root = el('div', { class: 'st-root fa-root tr-root' });
    container.appendChild(root);
    var msgHost, C;

    function commit(fn, done) {
      var copy = window.HDDynasty.editableCopy(save), r;
      try { r = fn(copy); } catch (e) { msgHost.textContent = 'Something went wrong; nothing was changed.'; return Promise.resolve(null); }
      if (r === false) return Promise.resolve(null);
      return window.HDSaves.update(copy).then(function () {
        save = copy;
        if (ctx && ctx.replaceSave) ctx.replaceSave(copy);
        if (done) done(r);
        draw();
        return r;
      }).catch(function () { msgHost.textContent = 'The change couldn’t be saved.'; return null; });
    }
    function say(text) { if (msgHost) msgHost.textContent = text || ''; }
    // a copy changed by a commissioner action: saved like any change
    function cmPersist(copy) {
      return window.HDSaves.update(copy).then(function () { save = copy; if (ctx && ctx.replaceSave) ctx.replaceSave(copy); draw(); });
    }

    function draw() {
      var keepMsg = msgHost ? msgHost.textContent : '';
      root.textContent = '';
      C = T().context(save);
      var ov = T().overview(save), W = ov.window;
      var stat = function (label, value, cls, title) { return el('div', { class: 'fa-stat' + (cls ? ' ' + cls : ''), title: title || null }, [el('dt', { text: label }), el('dd', { text: value })]); };
      var dl = ov.deadline, left = dl ? Sn().daysBetween(save.calendar.currentDate, dl) : null;
      root.appendChild(el('div', { class: 'tr-banner' + (W.open ? '' : ' is-closed') + (W.open && left != null && left >= 0 && left <= 14 ? ' is-soon' : ''), role: 'note' }, [
        dom.icon(W.open ? 'schedule' : 'lock'),
        el('div', null, [
          el('p', { class: 'tr-banner-title', text: 'Trade deadline: ' + (dl ? Sn().formatDate(dl, 'long') : W.reason === 'offseason' || W.reason === 'expansion' ? '—' : 'none this season') + (W.open && left != null && left >= 0 && !W.deadlinePassed ? ' · ' + (left === 0 ? 'today' : left + (left === 1 ? ' day left' : ' days left')) : '') }),
          el('p', { class: 'tr-banner-text', text: W.label + '. ' + W.detail })
        ])
      ]));
      root.appendChild(el('dl', { class: 'fa-overview', 'aria-label': 'Trade overview' }, [
        stat('Pending proposals', String(ov.pending), ov.pending ? 'is-new' : ''),
        stat('Trading block', String(ov.block)),
        stat('Untouchables', String(ov.untouchable)),
        stat('Payroll', money(ov.payroll)),
        stat('Cap space', ov.capSpace == null ? '—' : money(ov.capSpace), ov.capSpace == null ? '' : ov.capSpace >= 0 ? 'is-good' : 'is-bad', 'Salary cap ' + money(ov.cap)),
        stat('Roster', ov.roster + ' / ' + ov.rosterMax),
        stat('Trading', W.open ? 'Open' : 'Closed', W.open ? 'is-good' : 'is-bad')
      ]));
      msgHost = el('p', { class: 'fa-msg', role: 'status', 'aria-live': 'polite', text: keepMsg });
      // Commissioner Mode (scripts/commissioner-ui.js): Force Trade, Review Pending Trades, trade approval
      var cmBar = window.HDCommissionerUI && window.HDCommissionerUI.tradesBar ? window.HDCommissionerUI.tradesBar(save, cmPersist, say) : null;
      if (cmBar) root.appendChild(cmBar);
      root.appendChild(msgHost);
      if (state.builder) { drawBuilder(); refocus(); return; }
      root.appendChild(el('div', { class: 'st-tabs-row tr-tabs-row' }, [
        el('div', { class: 'sc-tabs st-views', role: 'tablist', 'aria-label': 'Trades' }, TABS.map(function (v) {
          var label = v[1], badge = null;
          if (v[0] === 'proposals' && ov.pending) badge = el('span', { class: 'tr-badge', 'aria-label': ov.pending + ' pending', text: String(ov.pending) });
          if (v[0] === 'block' && ov.block) label += ' (' + ov.block + ')';
          if (v[0] === 'untouchables' && ov.untouchable) label += ' (' + ov.untouchable + ')';
          return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === v[0]), 'data-tr-tab': v[0] }, [el('span', { text: label }), badge]);
        })),
        el('button', { class: 'hd-btn is-primary tr-build', type: 'button', 'data-tr-build': '', disabled: !W.open, title: W.open ? null : W.detail, text: 'Build a Trade' })
      ]));
      var host = el('div', { class: 'tr-host' });
      root.appendChild(host);
      if (state.tab === 'finder') drawFinder(host);
      else if (state.tab === 'proposals') drawProposals(host);
      else if (state.tab === 'block') drawBlock(host);
      else if (state.tab === 'picks') drawPicks(host);
      else drawUntouchables(host);
      refocus();
    }
    // a redraw replaces the controls: put focus back on the one that was used
    function refocus() {
      var f = state.focus; state.focus = null;
      if (!f) return;
      var n = root.querySelector('[' + f[0] + '="' + f[1] + '"]');
      if (n) n.focus({ preventScroll: true });
    }

    /* --- Trade Finder ------------------------------------------------------------------------------- */

    function drawFinder(host) {
      var mine = T().assetsOf(save, user, C);
      host.appendChild(el('p', { class: 'st-count', text: 'Choose what you’re willing to move and what you want back. Teams answer with deals they’d actually make; nothing happens until you accept and confirm.' }));
      var rows = mine.players.map(function (x) {
        var p = x.player, k = contractOf(save, p, C), st = T().statusOf(save, { kind: 'player', id: p.id }), locked = st === 'untouchable';
        var why = locked ? 'Untouchable: remove the protection to offer this player.' : x.issue ? T().ISSUES[x.issue] : null;
        return el('tr', { class: why ? 'is-off' : null }, [
          el('td', { class: 'tr-col-check' }, [el('input', { type: 'checkbox', 'data-tr-sel': 'player:' + p.id, checked: !!state.sel[p.id], disabled: !!why, title: why, 'aria-label': 'Offer ' + name(p) })]),
          playerCell(p, why ? why : st === 'block' ? 'On the trading block' : null, locked),
          el('td', { class: 'st-col-text', text: p.position }), el('td', { text: String(p.age) }), ratingCell(p.overall), ratingCell(p.potential),
          el('td', { text: money(k.salary) }), el('td', { class: 'st-col-text', title: k.expTitle, text: k.exp })
        ]);
      });
      var pickRows = mine.picks.map(function (x) {
        var pk = x.pick, why = x.issue ? T().ISSUES[x.issue] : null;
        return el('tr', { class: why ? 'is-off' : null }, [
          el('td', { class: 'tr-col-check' }, [el('input', { type: 'checkbox', 'data-tr-sel': 'pick:' + pk.id, checked: !!state.sel[pk.id], disabled: !!why, title: why, 'aria-label': 'Offer ' + T().pickLabel(save, pk) })]),
          el('th', { scope: 'row', class: 'st-col-id tr-col-name' }, [wstar('pick', pk.id, T().pickLabel(save, pk), el('span', { text: T().pickLabel(save, pk) }))]),
          el('td', { class: 'st-col-text', colspan: '6', text: T().protectionLabel(pk) + ' · ' + T().projection(save, pk, C).text })
        ]);
      });
      var head = el('tr', null, ['', 'Player', 'POS', 'AGE', 'OVR', 'POT', 'SALARY', 'THRU'].map(function (h, i) { return el('th', { scope: 'col', class: i === 1 ? 'st-col-id tr-col-name' : i === 2 || i === 7 ? 'st-col-text' : null, text: h }); }));
      host.appendChild(el('details', { class: 'tr-pickbox', open: true }, [
        el('summary', { text: 'Your assets (' + Object.keys(state.sel).length + ' selected)' }),
        scroll('Your tradable assets', el('table', { class: 'st-table fa-table tr-table' }, [
          el('caption', { class: 'hd-visually-hidden', text: 'Your players and picks' }),
          el('thead', null, [head]), el('tbody', null, rows.concat(pickRows))
        ]))
      ]));
      var teams = (save.teams || []).filter(function (t) { return t.id !== user; }).sort(function (a, b) { return a.city.localeCompare(b.city); });
      host.appendChild(el('div', { class: 'st-filters' }, [
        select('tr-pref', 'Looking for', state.pref, T().FINDER_PREFS.map(function (p) { return [p.id, p.label]; }), 'data-tr-pref'),
        state.pref === 'position' ? select('tr-pos', 'Position', state.position, T().POSITIONS.map(function (p) { return [p, p]; }), 'data-tr-position') : null,
        select('tr-team', 'Search', state.team, [['', 'All teams']].concat(teams.map(function (t) { return [t.id, cityName(t)]; })), 'data-tr-team')
      ]));
      host.appendChild(el('div', { class: 'st-actions' }, [
        el('button', { class: 'hd-btn is-primary', type: 'button', 'data-tr-find': '', disabled: state.searching || !Object.keys(state.sel).length, text: state.searching ? 'Searching…' : 'Find Trades' }),
        Object.keys(state.sel).length ? el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-tr-clear': '', text: 'Clear selection' }) : null
      ]));
      var res = state.results;
      if (!res) return;
      if (!res.offers.length) { host.appendChild(el('p', { class: 'tr-none', text: res.reason || 'No suitable trade offers were found.' })); return; }
      host.appendChild(el('p', { class: 'st-count', text: res.offers.length + (res.offers.length === 1 ? ' team is' : ' teams are') + ' interested.' }));
      host.appendChild(el('div', { class: 'tr-cards' }, res.offers.map(function (o, i) {
        var t = teamOf(save, o.teamId);
        return el('article', { class: 'hd-panel tr-card' }, [
          el('header', { class: 'tr-card-head' }, [teamBadge(t), el('div', null, [el('h3', { class: 'tr-card-title', text: cityName(t) }), el('p', { class: 'fa-sub', text: 'GM ' + o.gm + ' · ' + dirLabel(o.teamId) })])]),
          el('div', { class: 'tr-sides' }, [assetColumn(save, 'You send', o.give, user, C), assetColumn(save, 'You receive', o.get, o.teamId, C)]),
          moneyRows(save, o.check, user, o.teamId),
          el('div', { class: 'tr-whys' }, [whyBlock(save, o.why.you, 'For you'), whyBlock(save, o.why.them, 'For the ' + (t ? t.name : 'other team'))]),
          el('div', { class: 'tr-card-actions' }, [
            el('button', { class: 'hd-btn', type: 'button', 'data-tr-review-offer': String(i), 'aria-haspopup': 'dialog', text: 'Review' }),
            el('button', { class: 'hd-btn', type: 'button', 'data-tr-negotiate': String(i), text: 'Negotiate' }),
            el('button', { class: 'hd-btn is-primary', type: 'button', 'data-tr-accept-offer': String(i), text: 'Accept' })
          ])
        ]);
      })));
    }
    function dirLabel(teamId) {
      var d = T().direction(save, teamId, C);
      return d === 'contending' ? 'Contending' : d === 'rebuilding' ? 'Rebuilding' : 'Middle of the pack';
    }
    function runFind() {
      var assets = Object.keys(state.sel).map(function (id) { return { kind: state.sel[id], id: id }; });
      state.searching = true; state.results = null; draw();
      setTimeout(function () {
        try { state.results = T().find(save, { assets: assets, pref: state.pref, position: state.pref === 'position' ? state.position : null, teamId: state.team || null }); }
        catch (e) { state.results = { offers: [], reason: 'The search couldn’t be completed.' }; }
        state.searching = false; draw();
      }, 30);
    }

    /* --- proposals ---------------------------------------------------------------------------------- */

    function drawProposals(host) {
      var all = T().proposals(save), pending = all.filter(function (x) { return x.state.actionable; });
      if (!pending.length) host.appendChild(el('p', { class: 'tr-none', text: 'No pending proposals. Teams reach out from time to time, more often for players on your trading block, in the offseason and near the deadline.' }));
      else host.appendChild(el('div', { class: 'tr-cards' }, pending.map(function (x) { return proposalCard(x); })));
      var done = all.filter(function (x) { return !x.state.actionable; }).slice(0, 15);
      if (done.length) {
        host.appendChild(el('h3', { class: 'tr-h3', text: 'Recent proposals' }));
        host.appendChild(scroll('Recent proposals', el('table', { class: 'st-table tr-table' }, [
          el('caption', { class: 'hd-visually-hidden', text: 'Recent proposals' }),
          el('thead', null, [el('tr', null, [['DATE', 'st-col-text'], ['TEAM', 'st-col-text'], ['TYPE', 'st-col-text'], ['YOU SEND', 'st-col-text'], ['YOU RECEIVE', 'st-col-text'], ['RESULT', 'st-col-text']].map(function (h) { return el('th', { scope: 'col', class: h[1], text: h[0] }); }))]),
          el('tbody', null, done.map(function (x, i) {
            var p = x.proposal, status = p.status === 'pending' ? x.state.reason : p.status;
            return el('tr', { class: i % 2 ? 'is-alt' : null }, [
              el('td', { class: 'st-col-text', text: Sn().formatDate(p.date, 'medium') }),
              el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, p.teamId))]),
              el('td', { class: 'st-col-text', text: p.kind === 'counter' ? 'Counteroffer' : 'Offer' }),
              el('td', { class: 'st-col-text', text: p.give.map(function (a) { return T().assetName(save, a, user); }).join(', ') }),
              el('td', { class: 'st-col-text', text: p.get.map(function (a) { return T().assetName(save, a, p.teamId); }).join(', ') }),
              el('td', { class: 'st-col-text', text: STATUS_TEXT[status] || status })
            ]);
          }))
        ])));
      }
      var hist = T().history(save, { teamId: user, limit: 20 });
      host.appendChild(el('h3', { class: 'tr-h3', text: 'Your completed trades' }));
      if (!hist.length) host.appendChild(el('p', { class: 'st-muted', text: 'None yet.' }));
      else host.appendChild(el('ul', { class: 'tr-history' }, hist.map(function (tx) {
        return el('li', null, [el('time', { datetime: tx.date, text: Sn().formatDate(tx.date, 'medium') }),
          el('span', { text: window.HDTransactions.tradeDetails(save, tx).map(function (d) { return window.HDTransactions.textOf(d.segs); }).join(' ') })]);
      })));
      var league = T().history(save, { limit: 12 }).filter(function (tx) { return tx.fromTeamIds.concat(tx.toTeamIds).indexOf(user) === -1; });
      if (league.length) {
        host.appendChild(el('h3', { class: 'tr-h3', text: 'Around the league' }));
        host.appendChild(el('ul', { class: 'tr-history' }, league.map(function (tx) {
          return el('li', null, [el('time', { datetime: tx.date, text: Sn().formatDate(tx.date, 'medium') }),
            el('span', { text: window.HDTransactions.tradeDetails(save, tx).map(function (d) { return window.HDTransactions.textOf(d.segs); }).join(' ') })]);
        })));
      }
    }
    function proposalCard(x) {
      var p = x.proposal, t = teamOf(save, p.teamId);
      return el('article', { class: 'hd-panel tr-card' + (p.date === save.calendar.currentDate ? ' is-new' : '') }, [
        el('header', { class: 'tr-card-head' }, [teamBadge(t), el('div', null, [
          el('h3', { class: 'tr-card-title', text: (p.kind === 'counter' ? 'Counteroffer from the ' : 'Offer from the ') + cityName(t) }),
          el('p', { class: 'fa-sub', text: 'GM ' + p.gm + ' · ' + dirLabel(p.teamId) + ' · Received ' + Sn().formatDate(p.date, 'medium') + ' · Expires ' + Sn().formatDate(p.expires, 'medium') })
        ]), p.date === save.calendar.currentDate ? el('span', { class: 'tr-new', text: 'New' }) : null]),
        quote(save, p.teamId, p.gm, p.message),
        el('div', { class: 'tr-sides' }, [assetColumn(save, 'You send', p.give, user, C), assetColumn(save, 'You receive', p.get, p.teamId, C)]),
        swapsBlock(save, p.swaps),
        moneyRows(save, x.state.check, user, p.teamId),
        el('div', { class: 'tr-card-actions' }, [
          el('button', { class: 'hd-btn', type: 'button', 'data-tr-review': p.id, 'aria-haspopup': 'dialog', text: 'Review Trade' }),
          el('button', { class: 'hd-btn', type: 'button', 'data-tr-counter': p.id, text: 'Counteroffer' }),
          el('button', { class: 'hd-btn', type: 'button', 'data-tr-decline': p.id, text: 'Decline' }),
          el('button', { class: 'hd-btn is-primary', type: 'button', 'data-tr-accept': p.id, text: 'Accept' })
        ])
      ]);
    }
    function reviewDialog(deal, teamId, gm, message) {
      var check = T().validate(save, deal, C);
      var give = deal.assets.filter(function (a) { return a.from === user; }), get = deal.assets.filter(function (a) { return a.to === user; });
      var t = teamOf(save, teamId);
      var form = el('form', { method: 'dialog', class: 'tr-review' }, [
        el('h2', { class: 'hd-dialog-title', text: 'Review Trade: ' + cityName(t) }),
        quote(save, teamId, gm, message),
        el('div', { class: 'tr-sides' }, [assetColumn(save, 'You send', give, user, C), assetColumn(save, 'You receive', get, teamId, C)]),
        swapsBlock(save, deal.swaps),
        check.ok ? el('p', { class: 'tr-ok', text: 'This trade meets every league rule the game enforces.' }) : errorsList(check.errors),
        moneyRows(save, check, user, teamId),
        el('div', { class: 'tr-whys' }, [whyBlock(save, T().why(save, deal, user, C, check), 'For you'), whyBlock(save, T().why(save, deal, teamId, C, check), 'For the ' + (t ? t.name : 'other team'))]),
        el('p', { class: 'fa-hint', text: pickRulesHint() }),
        el('div', { class: 'hd-dialog-actions' }, [el('button', { class: 'hd-btn', value: 'close', text: 'Close', autofocus: true })])
      ]);
      var d = el('dialog', { class: 'hd-dialog tr-dialog tr-dialog-wide', 'aria-label': 'Review trade' }, [form]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); });
      d.showModal();
    }
    function confirmTrade(deal, teamId) {
      var t = teamOf(save, teamId);
      var give = deal.assets.filter(function (a) { return a.from === user; }).map(function (a) { return T().assetName(save, a, user); });
      var get = deal.assets.filter(function (a) { return a.to === user; }).map(function (a) { return T().assetName(save, a, teamId); });
      return confirmBox('Complete this trade?', 'You send ' + (give.join(', ') || 'nothing') + ' to the ' + cityName(t) + ' and receive ' + (get.join(', ') || 'nothing') + '. This can’t be undone.', 'Complete Trade');
    }
    function done(r) {
      if (!r) return;
      var txt = r.message || 'Trade completed.';
      if (r.rotationsReset && r.rotationsReset.indexOf(user) !== -1) txt += ' Your rotation was reset to the coach’s default; check the Rotations page.';
      say(txt);
    }

    /* --- trading block, untouchables ------------------------------------------------------------------ */

    function playerTable(label, list, actions) {
      var cols = [['name', 'Player', 'st-col-id tr-col-name'], ['pos', 'POS', 'st-col-text'], ['age', 'AGE'], ['ovr', 'OVR'], ['pot', 'POT'], ['sal', 'SALARY'], ['exp', 'THRU', 'st-col-text'], ['gtd', 'REM. GTD', null, 'Guaranteed money still owed'], ['status', 'STATUS', 'st-col-text'], ['act', '', 'st-col-text', null, true]];
      var key = function (r, k) {
        var p = r.p;
        switch (k) { case 'name': return p.lastName; case 'pos': return T().POSITIONS.indexOf(p.position); case 'age': return p.age; case 'ovr': return p.overall; case 'pot': return p.potential;
          case 'sal': return r.k.salary; case 'exp': return r.k.exp; case 'gtd': return r.k.gtd; case 'status': return r.st || ''; }
        return null;
      };
      var rows = list.map(function (p) { return { p: p, k: contractOf(save, p, C), st: T().statusOf(save, { kind: 'player', id: p.id }) }; });
      rows.sort(function (a, b) { return compare(key(a, state.sort.key), key(b, state.sort.key), state.sort.dir); });
      var head = el('tr', null, cols.map(function (c) {
        var active = state.sort.key === c[0];
        if (c[4]) return el('th', { scope: 'col', class: c[2] || null }, [el('span', { class: 'hd-visually-hidden', text: 'Actions' })]);
        return el('th', { scope: 'col', class: c[2] || null, 'aria-sort': active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : null }, [
          el('button', { class: 'st-sort', type: 'button', 'data-tr-sort': c[0], title: c[3] || c[1] }, [el('abbr', { title: c[3] || c[1], text: c[1] }), el('span', { class: 'st-arrow', 'aria-hidden': 'true', text: active ? (state.sort.dir === 'asc' ? '▲' : '▼') : '' })])
        ]);
      }));
      return scroll(label, el('table', { class: 'st-table fa-table tr-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: label }),
        el('thead', null, [head]),
        el('tbody', null, rows.map(function (r, i) {
          var p = r.p, issue = T().playerIssue(save, p, user, C);
          return el('tr', { class: i % 2 ? 'is-alt' : null }, [
            playerCell(p, issue ? T().ISSUES[issue] : null, r.st === 'untouchable'),
            el('td', { class: 'st-col-text', text: p.position }), el('td', { text: String(p.age) }), ratingCell(p.overall), ratingCell(p.potential),
            el('td', { text: money(r.k.salary) }), el('td', { class: 'st-col-text', title: r.k.expTitle, text: r.k.exp }), el('td', { text: money(r.k.gtd) }),
            el('td', { class: 'st-col-text' }, [r.st === 'block' ? el('span', { class: 'tr-tag is-block', text: 'On the block' }) : r.st === 'untouchable' ? el('span', { class: 'tr-tag is-locked' }, [dom.icon('lock'), el('span', { text: 'Untouchable' })]) : el('span', { class: 'st-muted', text: '—' })]),
            el('td', { class: 'st-col-text tr-col-act' }, actions(p, r.st))
          ]);
        }))
      ]));
    }
    function pickTable(label, list, actions, showOwner) {
      var cols = ['YEAR', 'ROUND', 'ORIGINAL TEAM'].concat(showOwner ? ['OWNER'] : []).concat(['PROTECTION', 'SWAP', 'PROJECTED', 'TRADE STATUS']).concat(actions ? [''] : []);
      return scroll(label, el('table', { class: 'st-table tr-table tr-picks' }, [
        el('caption', { class: 'hd-visually-hidden', text: label }),
        el('thead', null, [el('tr', null, cols.map(function (h) { return el('th', { scope: 'col', class: 'st-col-text', text: h }); }))]),
        el('tbody', null, list.map(function (row, i) {
          var k = row.pick;
          return el('tr', { class: i % 2 ? 'is-alt' : null }, [
            el('td', { class: 'st-col-text', text: String(k.year) }),
            el('td', { class: 'st-col-text', text: window.HDDraftRules.roundShort(k.round) }),
            el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, k.originalTeamId))]),
            showOwner ? el('td', { class: 'st-col-text' }, [teamBadge(teamOf(save, k.ownerId))]) : null,
            el('td', { class: 'st-col-text', text: T().protectionLabel(k) }),
            el('td', { class: 'st-col-text' + (T().swapLabel(save, k) ? '' : ' st-muted'), text: T().swapLabel(save, k) || '—' }),
            el('td', { class: 'st-col-text', text: row.projection.text }),
            el('td', { class: 'st-col-text' }, [row.issue ? el('span', { class: 'is-bad', text: T().ISSUES[row.issue] || 'Not tradable' }) : el('span', { class: 'is-good', text: 'Eligible' })]),
            actions ? el('td', { class: 'st-col-text tr-col-act' }, actions(k)) : null
          ]);
        }))
      ]));
    }
    function btn(label, attr, value, cls, title) { var a = { class: 'hd-btn tr-mini' + (cls ? ' ' + cls : ''), type: 'button', text: label, title: title || null }; a[attr] = value; return el('button', a); }

    function drawBlock(host) {
      var s = save.trades, roster = (save.players || []).filter(function (p) { return p.teamId === user; });
      host.appendChild(el('p', { class: 'st-count', text: 'Players and picks on the block draw more interest from other teams. It doesn’t guarantee an offer.' }));
      host.appendChild(el('div', { class: 'st-filters' }, [
        select('tr-bpref', 'Preferred return', s.block.preference || 'best', T().PREFERENCES.map(function (p) { return [p.id, p.label]; }), 'data-tr-bpref'),
        s.block.preference === 'position' ? select('tr-bpos', 'Position', s.block.position || 'PG', T().POSITIONS.map(function (p) { return [p, p]; }), 'data-tr-bpos') : null
      ]));
      var onBlock = roster.filter(function (p) { return s.block.players.indexOf(p.id) !== -1; });
      var blockPicks = T().pickBook(save).owned.filter(function (r) { return s.block.picks.indexOf(r.pick.id) !== -1; });
      host.appendChild(el('h3', { class: 'tr-h3', text: 'On the block' }));
      if (!onBlock.length && !blockPicks.length) host.appendChild(el('p', { class: 'st-muted', text: 'Nothing on the block yet. Add players or picks below.' }));
      if (onBlock.length) host.appendChild(playerTable('Players on the block', onBlock, function (p) { return [btn('Remove', 'data-tr-status', 'player:' + p.id + ':none')]; }));
      if (blockPicks.length) host.appendChild(pickTable('Picks on the block', blockPicks, function (k) { return [btn('Remove', 'data-tr-status', 'pick:' + k.id + ':none')]; }));
      host.appendChild(el('h3', { class: 'tr-h3', text: 'Your roster' }));
      host.appendChild(playerTable('Your roster', roster.filter(function (p) { return s.block.players.indexOf(p.id) === -1; }), function (p, st) {
        return [btn('Add to Block', 'data-tr-status', 'player:' + p.id + ':block', null, st === 'untouchable' ? 'Adding this player to the block removes the untouchable status' : null)];
      }));
      var picks = T().pickBook(save).owned.filter(function (r) { return s.block.picks.indexOf(r.pick.id) === -1; });
      host.appendChild(el('h3', { class: 'tr-h3', text: 'Your picks' }));
      host.appendChild(picks.length ? pickTable('Your picks', picks, function (k) { return [btn('Add to Block', 'data-tr-status', 'pick:' + k.id + ':block')]; }) : el('p', { class: 'st-muted', text: 'You don’t own any tradable picks.' }));
    }

    function drawUntouchables(host) {
      var s = save.trades, roster = (save.players || []).filter(function (p) { return p.teamId === user; });
      host.appendChild(el('p', { class: 'st-count', text: 'Untouchable players are left out of CPU offers and the Trade Finder. This is your own choice, not a no-trade clause: remove the protection any time to trade the player.' }));
      var prot = roster.filter(function (p) { return s.untouchable.indexOf(p.id) !== -1; });
      host.appendChild(el('h3', { class: 'tr-h3', text: 'Untouchable' }));
      host.appendChild(prot.length ? playerTable('Untouchable players', prot, function (p) { return [btn('Remove', 'data-tr-status', 'player:' + p.id + ':none')]; }) : el('p', { class: 'st-muted', text: 'No untouchable players.' }));
      host.appendChild(el('h3', { class: 'tr-h3', text: 'Your roster' }));
      host.appendChild(playerTable('Your roster', roster.filter(function (p) { return s.untouchable.indexOf(p.id) === -1; }), function (p, st) {
        return [btn('Make Untouchable', 'data-tr-status', 'player:' + p.id + ':untouchable', null, st === 'block' ? 'Protecting this player takes them off the trading block' : null)];
      }));
    }

    /* --- draft picks ----------------------------------------------------------------------------------- */

    function drawPicks(host) {
      var book = T().pickBook(save);
      host.appendChild(el('p', { class: 'st-count', text: 'Tradable future drafts: ' + book.horizon + ' (' + book.nextDraft + '–' + (book.nextDraft + book.horizon - 1) + '; change it in Settings › Draft & Lottery). ' + pickRulesHint() + ' Projections appear once the next draft’s order takes shape. Picks a draft doesn’t use lapse.' }));
      host.appendChild(el('h3', { class: 'tr-h3', text: 'Your picks (' + book.owned.length + ')' }));
      host.appendChild(book.owned.length ? pickTable('Your picks', book.owned, null, false) : el('p', { class: 'st-muted', text: 'You don’t own any picks.' }));
      host.appendChild(el('h3', { class: 'tr-h3', text: 'Picks you owe (' + book.outgoing.length + ')' }));
      host.appendChild(book.outgoing.length ? pickTable('Picks you owe', book.outgoing, null, true) : el('p', { class: 'st-muted', text: 'You haven’t traded away any picks.' }));
    }

    /* --- Build a Trade ---------------------------------------------------------------------------------- */

    function pickRulesHint() {
      var r = window.HDDraftRules.read(save.league.rules);
      return (r.pickProtections === 'on' ? 'A team can protect its own pick when it trades it (Build a Trade); protections resolve once the draft order is official.' : 'Pick protections are off: no new ones can be agreed; existing ones stay in force until they resolve.') + ' ' +
        (r.pickSwaps === 'on' ? 'Pick swaps can be added in Build a Trade: the holder takes the earlier of the two picks once the order is official.' : 'Pick swaps are off: no new ones can be agreed; existing ones stay in force.');
    }
    function openBuilder(teamId, give, get, fromProposalId, swaps) {
      var b = { teamId: teamId || '', mine: {}, theirs: {}, prot: {}, swaps: (swaps || []).map(function (x) { return Object.assign({}, x); }), fromProposalId: fromProposalId || null, reply: null };
      (give || []).forEach(function (a) { b.mine[a.id] = a.kind; if (a.protection) b.prot[a.id] = a.protection; });
      (get || []).forEach(function (a) { b.theirs[a.id] = a.kind; });
      if (!b.teamId) { var t = (save.teams || []).filter(function (x) { return x.id !== user; })[0]; b.teamId = t ? t.id : ''; }
      state.builder = b; say(''); draw();
    }
    function builderDeal() {
      var b = state.builder, f = function (m, prot) {
        return Object.keys(m).map(function (id) { var a = { kind: m[id], id: id }; if (prot && prot[id] && canProtect(id)) a.protection = prot[id]; return a; });
      };
      return T().makeDeal(user, b.teamId, f(b.mine, b.prot), f(b.theirs), b.swaps);
    }
    // Pick swaps: a pair of same-draft, same-round picks (one each); either side may hold the right
    function swapOptions() {
      var b = state.builder, Tr = T(), out = [];
      if (window.HDDraftRules.read(save.league.rules).pickSwaps !== 'on') return out;
      var inDeal = {}; Object.keys(b.mine).concat(Object.keys(b.theirs)).forEach(function (id) { inDeal[id] = true; });
      (b.swaps || []).forEach(function (x) { inDeal[x.favored] = true; inDeal[x.subject] = true; });
      var ok = function (x) { return !x.issue && !inDeal[x.pick.id] && !x.pick.protection && !Tr.swapOf(save, x.pick.id) && !Tr.swapSettled(save, x.pick.year); };
      var mine = Tr.assetsOf(save, user, C).picks.filter(ok), theirs = Tr.assetsOf(save, b.teamId, C).picks.filter(ok);
      mine.forEach(function (m) {
        theirs.forEach(function (o) {
          if (m.pick.year !== o.pick.year || m.pick.round !== o.pick.round) return;
          var lm = Tr.pickLabel(save, m.pick, { ownerId: user }), lo = Tr.pickLabel(save, o.pick, { ownerId: b.teamId });
          out.push({ id: 'u:' + m.pick.id + ':' + o.pick.id, label: 'You may swap your ' + lm + ' for their ' + lo, sw: { from: b.teamId, to: user, favored: m.pick.id, subject: o.pick.id } });
          out.push({ id: 't:' + o.pick.id + ':' + m.pick.id, label: 'They may swap their ' + lo + ' for your ' + lm, sw: { from: user, to: b.teamId, favored: o.pick.id, subject: m.pick.id } });
        });
      });
      return out;
    }
    function swapEditor() {
      var b = state.builder, on = window.HDDraftRules.read(save.league.rules).pickSwaps === 'on';
      var list = (b.swaps || []).map(function (sw, i) {
        return el('li', { class: 'tr-swap-row' }, [el('span', { text: T().swapPhrase(save, sw, user) + ' if it lands earlier.' }), el('button', { class: 'hd-btn is-quiet tr-mini', type: 'button', 'data-tr-swapdel': String(i), text: 'Remove' })]);
      });
      if (!on) return el('div', { class: 'tr-swap-edit' }, [list.length ? el('ul', { class: 'tr-swap-list' }, list) : null, el('p', { class: 'fa-hint', text: 'Pick swaps are off (League Rules › Draft & Lottery).' })]);
      var opts = swapOptions();
      state.swapOpts = opts;
      return el('div', { class: 'tr-swap-edit' }, [
        el('h4', { class: 'tr-side-title', text: 'Pick swaps' }),
        list.length ? el('ul', { class: 'tr-swap-list' }, list) : null,
        opts.length ? el('div', { class: 'tr-swap-add' }, [
          el('div', { class: 'hd-field tr-prot-field' }, [
            el('label', { class: 'hd-label', for: 'tr-swap-sel', text: 'Swap right' }),
            el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: 'tr-swap-sel', 'data-tr-swapsel': '' }, opts.map(function (o) { return el('option', { value: o.id, text: o.label }); }))])
          ]),
          el('button', { class: 'hd-btn', type: 'button', 'data-tr-swapadd': '', text: 'Add Swap' })
        ]) : el('p', { class: 'st-muted', text: 'No pick pairs are available to swap (same draft and round, unprotected, not already in a swap).' }),
        el('p', { class: 'fa-hint', text: 'Once the draft order is official, the holder takes whichever of the two picks comes first; the other team gets the other one.' })
      ]);
    }
    // your own unprotected pick, with League Rules › Pick Protections on
    function canProtect(id) {
      var k = T().pickById(save, id), r = save.league && save.league.rules;
      return !!k && k.originalTeamId === user && k.ownerId === user && !k.protection && window.HDDraftRules.read(r).pickProtections === 'on';
    }
    // Protection terms for a pick you're sending: preset, custom range, rollover
    function protEditor(k) {
      var P = window.HDPickProtections, spec = (state.builder.prot || {})[k.id] || null, N = (save.teams || []).length;
      var lotto = k.round === 1 && window.HDDraftRules.lotteryOn(save.league.rules);
      var pre = spec ? (spec.custom ? 'custom' : P.presetOf(spec)) : 'none';
      var opts = P.PRESETS.filter(function (x) { return (!x.spec || x.spec.kind !== 'top' || x.spec.n <= N - 1) && (x.id !== 'lottery' || lotto); });
      var idb = 'tr-prot-' + k.id;
      var kids = [
        el('div', { class: 'hd-field tr-prot-field' }, [
          el('label', { class: 'hd-label', for: idb, text: 'Protection' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: idb, 'data-tr-prot': k.id }, opts.map(function (o) { return el('option', { value: o.id, text: o.label, selected: o.id === pre }); }))])
        ])
      ];
      if (pre === 'custom') kids.push(el('div', { class: 'hd-field tr-prot-field' }, [
        el('label', { class: 'hd-label', for: idb + '-n', text: 'Protected picks (top 1–' + (N - 1) + ')' }),
        el('input', { class: 'hd-input tr-prot-n', id: idb + '-n', type: 'number', min: '1', max: String(N - 1), step: '1', inputmode: 'numeric', value: String(spec && spec.n || 1), 'data-tr-protn': k.id })
      ]));
      if (spec) kids.push(el('div', { class: 'hd-field tr-prot-field' }, [
        el('label', { class: 'hd-label', for: idb + '-c', text: 'If it lands protected' }),
        el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', id: idb + '-c', 'data-tr-protc': k.id }, P.CARRY.map(function (o) { return el('option', { value: o.id, text: o.label, selected: o.id === P.carryOf(spec) }); }))])
      ]));
      return el('div', { class: 'tr-prot' }, kids);
    }
    function sidePicker(teamId, which, sel) {
      var A = T().assetsOf(save, teamId, C), mineSide = which === 'mine';
      var pl = A.players.map(function (x) {
        var p = x.player, k = contractOf(save, p, C), locked = mineSide && T().statusOf(save, { kind: 'player', id: p.id }) === 'untouchable';
        var why = locked ? 'Untouchable: remove the protection first.' : x.issue ? T().ISSUES[x.issue] : null;
        return el('li', { class: 'tr-opt' + (why ? ' is-off' : '') + (sel[p.id] ? ' is-on' : '') }, [
          el('label', { title: why }, [
            el('input', { type: 'checkbox', 'data-tr-b': which + ':player:' + p.id, checked: !!sel[p.id], disabled: !!why && !sel[p.id] }),
            el('span', { class: 'tr-opt-main' }, [el('span', { class: 'tr-name-line' }, [el('span', { class: 'tr-opt-name', text: name(p) }), locked ? lock() : null]),
              el('span', { class: 'fa-sub', text: why || (p.position + ' · ' + p.age + ' yrs · ' + money(k.salary) + ' thru ' + k.exp) })]),
            el('span', { class: 'tr-opt-ovr' }, [window.HDRatings.el(p.overall)])
          ])
        ]);
      });
      var pk = A.picks.map(function (x) {
        var k = x.pick, why = x.issue ? T().ISSUES[x.issue] : null;
        return el('li', { class: 'tr-opt' + (why ? ' is-off' : '') + (sel[k.id] ? ' is-on' : '') }, [
          el('label', { title: why }, [
            el('input', { type: 'checkbox', 'data-tr-b': which + ':pick:' + k.id, checked: !!sel[k.id], disabled: !!why && !sel[k.id] }),
            el('span', { class: 'tr-opt-main' }, [el('span', { class: 'tr-opt-name', text: T().pickLabel(save, k, { ownerId: teamId }) }), el('span', { class: 'fa-sub', text: why || (pickTermsText(k) + (T().swapLabel(save, k) ? ' · ' + T().swapLabel(save, k) : '') + ' · ' + T().projection(save, k, C).text) })])
          ]),
          mineSide && sel[k.id] && canProtect(k.id) ? protEditor(k) : null
        ]);
      });
      return [el('h5', { class: 'tr-why-title', text: 'Players' }), el('ul', { class: 'tr-optlist' }, pl), el('h5', { class: 'tr-why-title', text: 'Draft picks' }), pk.length ? el('ul', { class: 'tr-optlist' }, pk) : el('p', { class: 'st-muted', text: 'No tradable picks.' })];
    }
    function drawBuilder() {
      var b = state.builder, other = teamOf(save, b.teamId), uTeam = teamOf(save, user);
      var teams = (save.teams || []).filter(function (t) { return t.id !== user; }).sort(function (a, c) { return a.city.localeCompare(c.city); });
      root.appendChild(el('div', { class: 'tr-builder-head' }, [
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-tr-back': '', text: '← Back to trades' }),
        el('h3', { class: 'tr-card-title', text: b.fromProposalId ? 'Counteroffer' : 'Build a Trade' }),
        select('tr-bteam', 'Trade with', b.teamId, teams.map(function (t) { return [t.id, cityName(t)]; }), 'data-tr-bteam')
      ]));
      var mineCount = Object.keys(b.mine).length, theirCount = Object.keys(b.theirs).length, swapCount = (b.swaps || []).length;
      root.appendChild(el('div', { class: 'tr-builder' }, [
        el('section', { class: 'hd-panel tr-col', 'aria-label': 'You send' }, [el('h4', { class: 'tr-side-title' }, [teamBadge(uTeam), el('span', { text: ' You send (' + mineCount + ')' })])].concat(sidePicker(user, 'mine', b.mine))),
        el('section', { class: 'hd-panel tr-col', 'aria-label': 'You receive' }, [el('h4', { class: 'tr-side-title' }, [teamBadge(other), el('span', { text: ' You receive (' + theirCount + ')' })]),
          el('p', { class: 'fa-sub', text: 'GM ' + T().gmOf(save, b.teamId).name + ' · ' + dirLabel(b.teamId) })].concat(sidePicker(b.teamId, 'theirs', b.theirs)))
      ]));
      var deal = builderDeal(), check = T().validate(save, deal, C), empty = !mineCount && !theirCount && !swapCount;
      var summary = el('section', { class: 'hd-panel tr-summary', 'aria-label': 'Trade summary' }, [
        el('h4', { class: 'tr-side-title', text: 'Summary' }),
        el('div', { class: 'tr-sides' }, [assetColumn(save, 'You send', deal.assets.filter(function (a) { return a.from === user; }), user, C), assetColumn(save, 'You receive', deal.assets.filter(function (a) { return a.to === user; }), b.teamId, C)]),
        swapEditor(),
        empty ? el('p', { class: 'st-muted', text: 'Select players or picks on either side, or add a pick swap.' }) : check.ok ? el('p', { class: 'tr-ok', text: 'This trade meets every league rule the game enforces.' }) : errorsList(check.errors),
        empty ? null : moneyRows(save, check, user, b.teamId),
        b.reply ? quote(save, b.teamId, T().gmOf(save, b.teamId).name, b.reply.message) : null,
        b.reply && b.reply.counterText ? el('p', { class: 'fa-hint', text: 'Their counteroffer is waiting in Trade Proposals (it expires in a few days).' }) : null,
        el('p', { class: 'fa-hint', text: 'Talks left with the ' + (other ? other.name : 'team') + ' today: ' + Math.max(0, T().talksLeft(save, b.teamId)) + '. The GM answers the actual package; there’s no guarantee.' }),
        el('div', { class: 'tr-card-actions' }, [
          el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-tr-bclear': '', text: 'Clear' }),
          b.reply && b.reply.accepted ? el('button', { class: 'hd-btn is-primary', type: 'button', 'data-tr-bcomplete': '', text: 'Complete Trade' })
            : el('button', { class: 'hd-btn is-primary', type: 'button', 'data-tr-bsubmit': '', disabled: empty || !check.ok, text: 'Submit Trade Proposal' })
        ])
      ]);
      root.appendChild(summary);
    }
    function submitBuilder() {
      var b = state.builder, deal = builderDeal();
      commit(function (copy) { return T().submit(copy, deal, { revised: !!b.fromProposalId, fromProposalId: b.fromProposalId }); }, function (r) {
        b.reply = { message: r.message, accepted: !!r.accepted, counterText: r.counter ? r.counter.message : null, sig: JSON.stringify(deal.assets) };
        say(r.accepted ? 'The ' + cityName(teamOf(save, b.teamId)) + ' agreed. Complete the trade to make it official.' : r.counter ? 'They declined but sent a counteroffer.' : 'They declined.');
      });
    }
    function completeDeal(deal, teamId, after) {
      confirmTrade(deal, teamId).then(function (ok) {
        if (!ok) return;
        var res = null;
        commit(function (copy) {
          var d = T().decide(copy, deal, teamId, { own: true });
          if (!d.accept) { res = { completed: false, message: d.message }; return res; }
          res = T().execute(copy, deal, { source: 'user' });
          return res;
        }, function (r) {
          if (!r.completed) { say(r.message || 'The trade couldn’t be completed.'); return; }
          if (after) after();
          done({ message: 'Trade completed with the ' + cityName(teamOf(save, teamId)) + '.', rotationsReset: r.rotationsReset });
        });
      });
    }

    /* --- events ---------------------------------------------------------------------------------------- */

    root.addEventListener('click', function (e) {
      var t = e.target.closest('button');
      if (!t || !root.contains(t)) return;
      var v;
      if ((v = t.getAttribute('data-tr-tab'))) { state.tab = v; state.focus = ['data-tr-tab', v]; say(''); draw(); return; }
      if (t.hasAttribute('data-tr-build')) { openBuilder(state.team || null); return; }
      if (t.hasAttribute('data-tr-find')) { runFind(); return; }
      if (t.hasAttribute('data-tr-clear')) { state.sel = {}; state.results = null; draw(); return; }
      if ((v = t.getAttribute('data-tr-sort'))) { state.focus = ['data-tr-sort', v]; state.sort = state.sort.key === v ? { key: v, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: v, dir: v === 'name' || v === 'pos' ? 'asc' : 'desc' }; draw(); return; }
      if ((v = t.getAttribute('data-tr-review-offer')) != null && state.results) { var o = state.results.offers[+v]; if (o) reviewDialog(o.deal, o.teamId, o.gm, null); return; }
      if ((v = t.getAttribute('data-tr-negotiate')) != null && state.results) { var o2 = state.results.offers[+v]; if (o2) openBuilder(o2.teamId, o2.give, o2.get); return; }
      if ((v = t.getAttribute('data-tr-accept-offer')) != null && state.results) {
        var o3 = state.results.offers[+v]; if (!o3) return;
        var reply = null;
        commit(function (copy) { reply = T().submit(copy, o3.deal); return reply; }, function (r) {
          if (r.accepted) { state.results = null; completeDeal(o3.deal, o3.teamId); }
          else say(r.message + (r.counter ? ' They sent a counteroffer: see Trade Proposals.' : ''));
        });
        return;
      }
      if ((v = t.getAttribute('data-tr-review'))) { var p = proposalById(v); if (p) reviewDialog(T().proposalDeal(save, p), p.teamId, p.gm, p.message); return; }
      if ((v = t.getAttribute('data-tr-counter'))) { var p2 = proposalById(v); if (p2) openBuilder(p2.teamId, p2.give, p2.get, p2.id, p2.swaps); return; }
      if ((v = t.getAttribute('data-tr-decline'))) { commit(function (copy) { return T().respond(copy, v, 'decline'); }, function (r) { say(r.message); }); return; }
      if ((v = t.getAttribute('data-tr-accept'))) {
        var p3 = proposalById(v); if (!p3) return;
        confirmTrade(T().proposalDeal(save, p3), p3.teamId).then(function (ok) {
          if (!ok) return;
          commit(function (copy) { return T().respond(copy, v, 'accept'); }, function (r) { if (r.completed) done(r); else say(r.message); });
        });
        return;
      }
      if ((v = t.getAttribute('data-tr-status'))) {
        var parts = v.split(':'), status = parts[2] === 'none' ? null : parts[2];
        commit(function (copy) { return T().setStatus(copy, { kind: parts[0], id: parts[1] }, status); }, function (r) {
          var nm = parts[0] === 'player' ? name(playerOf(save, parts[1])) : T().pickLabel(save, T().pickById(save, parts[1]));
          say(!r.ok ? 'That change couldn’t be made.' : status === 'block' ? nm + ' is on the trading block.' + (r.cleared === 'untouchable' ? ' No longer untouchable.' : '')
            : status === 'untouchable' ? nm + ' is untouchable.' + (r.cleared === 'block' ? ' Off the trading block.' : '') : nm + ' removed.');
        });
        return;
      }
      if (t.hasAttribute('data-tr-back')) { state.builder = null; say(''); draw(); return; }
      if (t.hasAttribute('data-tr-bclear')) { state.builder.mine = {}; state.builder.theirs = {}; state.builder.prot = {}; state.builder.swaps = []; state.builder.reply = null; draw(); return; }
      if (t.hasAttribute('data-tr-swapadd')) {
        var sel = root.querySelector('[data-tr-swapsel]'), opt = sel && (state.swapOpts || []).filter(function (o) { return o.id === sel.value; })[0];
        if (opt) { state.builder.swaps = (state.builder.swaps || []).concat([opt.sw]); state.builder.reply = null; state.focus = ['data-tr-swapadd', '']; draw(); }
        return;
      }
      if ((v = t.getAttribute('data-tr-swapdel')) != null) { state.builder.swaps.splice(+v, 1); state.builder.reply = null; draw(); return; }
      if (t.hasAttribute('data-tr-bsubmit')) { submitBuilder(); return; }
      if (t.hasAttribute('data-tr-bcomplete')) { var bd = builderDeal(), tid = state.builder.teamId; completeDeal(bd, tid, function () { state.builder = null; }); return; }
    });
    function proposalById(id) { return ((save.trades && save.trades.proposals) || []).filter(function (p) { return p.id === id; })[0] || null; }

    root.addEventListener('change', function (e) {
      var t = e.target, v;
      if ((v = t.getAttribute('data-tr-sel'))) { state.focus = ['data-tr-sel', v]; var kv = v.split(':'); if (t.checked) state.sel[kv[1]] = kv[0]; else delete state.sel[kv[1]]; state.results = null; draw(); return; }
      if (t.hasAttribute('data-tr-pref')) { state.pref = t.value; state.results = null; draw(); return; }
      if (t.hasAttribute('data-tr-position')) { state.position = t.value; state.results = null; return; }
      if (t.hasAttribute('data-tr-team')) { state.team = t.value; state.results = null; return; }
      if (t.hasAttribute('data-tr-bpref') || t.hasAttribute('data-tr-bpos')) {
        var pref = t.hasAttribute('data-tr-bpref') ? t.value : save.trades.block.preference, pos = t.hasAttribute('data-tr-bpos') ? t.value : (save.trades.block.position || 'PG');
        commit(function (copy) { return T().setPreference(copy, pref, pos); }, function () { say('Preferred return saved.'); });
        return;
      }
      if (t.hasAttribute('data-tr-bteam')) { state.builder.teamId = t.value; state.builder.theirs = {}; state.builder.swaps = []; state.builder.reply = null; draw(); return; }
      if ((v = t.getAttribute('data-tr-prot')) || (v = t.getAttribute('data-tr-protc')) || (v = t.getAttribute('data-tr-protn'))) {
        var P = window.HDPickProtections, pr = state.builder.prot = state.builder.prot || {}, cur = pr[v] || null, attr = t.hasAttribute('data-tr-prot') ? 'data-tr-prot' : t.hasAttribute('data-tr-protc') ? 'data-tr-protc' : 'data-tr-protn';
        state.focus = [attr, v];
        var rest = cur ? { carry: cur.carry || 0, final: cur.final || 'void' } : { carry: 0, final: 'void' };
        if (attr === 'data-tr-prot') {
          var preset = P.PRESETS.filter(function (x) { return x.id === t.value; })[0];
          if (!preset || preset.id === 'none') delete pr[v];
          else if (preset.id === 'custom') pr[v] = Object.assign({ kind: 'top', n: cur && cur.kind === 'top' ? cur.n : 1, custom: true }, rest);
          else pr[v] = Object.assign({}, preset.spec, rest);
        } else if (attr === 'data-tr-protc' && cur) {
          var c = P.CARRY.filter(function (x) { return x.id === t.value; })[0];
          if (c) pr[v] = Object.assign({}, cur, { carry: c.carry, final: c.final });
        } else if (attr === 'data-tr-protn' && cur) {
          var n = Math.round(Number(t.value));
          if (Number.isFinite(n)) pr[v] = Object.assign({}, cur, { n: n });
        }
        state.builder.reply = null; draw(); return;
      }
      if ((v = t.getAttribute('data-tr-b'))) {
        state.focus = ['data-tr-b', v];
        var x = v.split(':'), m = x[0] === 'mine' ? state.builder.mine : state.builder.theirs;
        if (t.checked) m[x[2]] = x[1]; else { delete m[x[2]]; if (state.builder.prot) delete state.builder.prot[x[2]]; }
        state.builder.reply = null; draw();
      }
    });

    draw();
  }

  var pendingExplore = null;
  function explore(teamId, playerId) { if (teamId && playerId) pendingExplore = { teamId: teamId, playerId: playerId }; }
  window.HDTradesUI = { render: render, explore: explore };
})();
