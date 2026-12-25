/* ==========================================================================
   HOOPS DYNASTY — Player Life Events and League Events settings (shared by Settings › Player
   Life Events and New Dynasty › League Rules). Rendering only: the rules
   are validated by HDDynasty.validateRules (HDLifeRules.validate) and the
   families themselves live in scripts/family.js.

   Families panel: Sibling Rate and Child Rate as percentages (0–100, two
   decimals), each with its help text, a per-field restore, and the expected
   number of family ties per draft class at that rate (a long-run average for
   the league's class size, never a promise). Settings adds the notice that
   changes apply only to players generated from then on.

   Pregnancy & Maternity panel (scripts/maternity.js): Pregnancy Events and
   the Annual Pregnancy Rate (with the expected announcements a year: among
   today's eligible players in Settings, per 100 eligible players in New
   Dynasty); with events on, Maternity Leave; with leave on, the leave and
   postpartum recovery ranges (days), salary protection (%), temporary roster
   replacements and cap relief. Dependent fields are hidden, not cleared:
   their values are kept and saved. Settings adds the notice that a change
   applies to pregnancies announced from then on.

   League Events (opts.group 'league'; Settings › League Events and New
   Dynasty): Tragic Death Events (off by default); with them on, the Annual
   Tragic Death Rate with the expected events a year (today's eligible people
   in Settings; per 1,000 eligible people in New Dynasty) and the Eligible
   Population (active players, retired players, coaches, owners). Before them,
   AI League Activity: AI-to-AI Trade Frequency (×, with what the value means
   and, in Settings, last season's AI-to-AI trades) and AI Jersey Retirements.
   Settings adds the notice that changes apply from now on.

   HDLifeSettingsUI.build(opts) -> { sections, values(), set(rules), refresh() -> { errors },
                                     showErrors(errors), focusError(), KEYS }
     opts.group       'life' (default: families, pregnancy & maternity) | 'league'
     opts.prefix      unique id prefix
     opts.rules       initial rule values
     opts.classSize(rules)  new players per draft class for the estimate
     opts.save        Settings: the dynasty (notice); omitted in New Dynasty
     opts.onChange()  called after every change
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function L() { return window.HDLifeRules; }

  var LEAGUE_DEFAULT_TEXT = 'League Events defaults filled in (AI-to-AI trade frequency 1.00×, AI jersey retirements on, tragic death events off; 0.02% a year when on, for active and retired players, coaches and owners).';
  var DEFAULT_TEXT = 'Player Life Events defaults filled in (Sibling Rate 2%, Child Rate 2%; pregnancy events on at 1% a year, maternity leave 180–365 days with 30–120 days of postpartum recovery, 100% salary protection, replacements and cap relief on).';

  function build(opts) {
    var LR = L(), pre = opts.prefix, nodes = {}, league = opts.group === 'league';
    var KEYS = league ? LR.LEAGUE_KEYS : LR.KEYS.filter(function (k) { return LR.LEAGUE_KEYS.indexOf(k) === -1; });
    var r0 = LR.normalize(Object.assign({}, window.HDDynasty.DEFAULT_RULES, opts.rules || {}));

    function unit(k) { return LR.TYPES[k] === 'days' ? 'days' : LR.TYPES[k] === 'mult' ? '×' : '%'; }
    function field(k, help) {
      var fid = pre + '-' + k, n = nodes[k] = {}, days = LR.TYPES[k] === 'days';
      n.input = el('input', { class: 'hd-input lf-num', type: 'text', inputmode: days || LR.TYPES[k] === 'pct' ? 'numeric' : 'decimal', maxlength: '6', id: fid, value: String(r0[k]), 'data-life': k,
        'aria-describedby': fid + '-help ' + fid + '-est ' + fid + '-error' });
      n.est = el('p', { class: 'lf-estimate', id: fid + '-est', 'aria-live': 'polite' });
      n.error = el('p', { class: 'hd-error', id: fid + '-error', role: 'alert' });
      return n.wrap = el('div', { class: 'hd-field lf-field' }, [
        el('div', { class: 'lf-field-head' }, [
          el('label', { class: 'hd-label', for: fid, text: LR.LABELS[k] }),
          el('button', { class: 'hd-btn is-quiet lf-restore', type: 'button', 'data-life-restore': k, text: 'Default (' + (LR.TYPES[k] === 'mult' ? LR.DEFAULTS[k].toFixed(2) + '×' : LR.DEFAULTS[k] + (days ? ' days' : '%')) + ')' })
        ]),
        el('span', { class: 'lf-num-wrap' }, [n.input, el('span', { class: 'lf-pct', 'aria-hidden': 'true', text: unit(k) })]),
        help === false ? el('span', { id: fid + '-help', hidden: '' }) : el('p', { class: 'hd-hint', id: fid + '-help', text: help || LR.HELP[k] }),
        n.est, n.error
      ]);
    }
    function toggle(k, short) {
      var fid = pre + '-' + k, n = nodes[k] = {};
      n.input = el('select', { class: 'hd-select', id: fid, 'data-life': k, 'aria-describedby': fid + '-help ' + fid + '-error' },
        [['on', 'On'], ['off', 'Off']].map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
      n.input.value = r0[k];
      n.est = null;
      n.error = el('p', { class: 'hd-error', id: fid + '-error', role: 'alert' });
      return n.wrap = el('div', { class: 'hd-field lf-field' }, [
        el('label', { class: 'hd-label', for: fid, text: LR.LABELS[k] }),
        el('div', { class: 'hd-select-wrap lf-select' }, [n.input]),
        el('p', { class: 'hd-hint', id: fid + '-help', text: (short ? '' : LR.HELP[k] + ' ') + 'Default: ' + (LR.DEFAULTS[k] === 'on' ? 'On.' : 'Off.') }),
        n.error
      ]);
    }
    // a min / max pair of day fields under one heading
    function pair(a, b, title, help) {
      return el('fieldset', { class: 'lf-pair', 'aria-describedby': pre + '-' + a + '-pair' }, [
        el('legend', { class: 'hd-label', text: title }),
        el('p', { class: 'hd-hint', id: pre + '-' + a + '-pair', text: help }),
        el('div', { class: 'lf-pair-fields' }, [field(a, false), field(b, false)])
      ]);
    }

    var deathBox, sections;
    if (league) {
      var popHelp = pre + '-pop-help';
      sections = [el('section', { class: 'hd-panel gs-panel lf-panel', 'aria-labelledby': pre + '-ai-h' }, [
        el('h3', { class: 'hd-eyebrow', id: pre + '-ai-h', text: 'AI League Activity' }),
        field('aiTradeFrequency'),
        toggle('aiJerseys')
      ]), el('section', { class: 'hd-panel gs-panel lf-panel', 'aria-labelledby': pre + '-death-h' }, [
        el('h3', { class: 'hd-eyebrow', id: pre + '-death-h', text: 'Tragic Death Events' }),
        el('p', { class: 'hd-hint', text: 'Career statistics, records, family ties and Hall of Fame eligibility are always kept; honors are never automatic.' }),
        toggle('deathEvents'),
        deathBox = el('div', { class: 'lf-dep' }, [
          field('deathRate'),
          el('fieldset', { class: 'lf-pair', 'aria-describedby': popHelp }, [
            el('legend', { class: 'hd-label', text: 'Eligible Population' }),
            el('p', { class: 'hd-hint', id: popHelp, text: LR.HELP.deathPopulation + ' Every person in Hoops Dynasty is fictional.' }),
            el('div', { class: 'lf-pair-fields' }, [toggle('deathPlayers', true), toggle('deathRetired', true), toggle('deathCoaches', true), toggle('deathOwners', true)])
          ])
        ]),
        opts.save ? el('p', { class: 'lf-notice', text: 'Changes apply from now on. Past events and memorials never change.' }) : null
      ])];
    }
    var panel = league ? null : el('section', { class: 'hd-panel gs-panel lf-panel', 'aria-labelledby': pre + '-fam-h' }, [
      el('h3', { class: 'hd-eyebrow', id: pre + '-fam-h', text: 'Families' }),
      el('p', { class: 'hd-hint', text: 'Each rate is the chance per newly generated player, rolled once when the player is created. Relatives share a surname, nationality and background; ratings, potential and position are never inherited.' }),
      field('lifeSiblingRate'), field('lifeChildRate'),
      opts.save ? el('p', { class: 'lf-notice', text: 'Changes apply to players generated from now on. Families already on record never change.' }) : null
    ]);
    var leaveBox, pregBox;
    var mat = league ? null : el('section', { class: 'hd-panel gs-panel lf-panel', 'aria-labelledby': pre + '-mat-h' }, [
      el('h3', { class: 'hd-eyebrow', id: pre + '-mat-h', text: 'Pregnancy & Maternity' }),
      el('p', { class: 'hd-hint', text: 'Pregnancy is never treated as an injury: it has its own availability statuses and stays off the injury report. Ratings, potential, contract value, trade value and morale are never changed by it.' }),
      toggle('lifePregnancy'),
      pregBox = el('div', { class: 'lf-dep' }, [
        field('lifePregnancyRate'),
        toggle('lifeMaternityLeave'),
        leaveBox = el('div', { class: 'lf-dep' }, [
          pair('lifeLeaveMin', 'lifeLeaveMax', 'Maternity Leave Duration', LR.HELP.lifeLeave + ' Default: 180–365 days.'),
          pair('lifeRecoveryMin', 'lifeRecoveryMax', 'Postpartum Recovery Duration', LR.HELP.lifeRecovery + ' Default: 30–120 days.'),
          field('lifeSalaryProtection'),
          toggle('lifeReplacements'),
          toggle('lifeCapRelief')
        ])
      ]),
      opts.save ? el('p', { class: 'lf-notice', text: 'Changes apply to pregnancies announced from now on. Active leaves keep the terms they started with.' }) : null
    ]);
    if (!league) sections = [panel, mat];
    sections.forEach(function (pn) {
      pn.addEventListener('input', function () { refresh(); if (opts.onChange) opts.onChange(); });
      pn.addEventListener('change', function (e) { if (e.target.tagName === 'SELECT') { refresh(); if (opts.onChange) opts.onChange(); } });
      pn.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-life-restore]');
        if (!b) return;
        var k = b.getAttribute('data-life-restore');
        nodes[k].input.value = String(LR.DEFAULTS[k]);
        refresh();
        if (opts.onChange) opts.onChange();
      });
    });

    function values() { var v = {}; KEYS.forEach(function (k) { v[k] = nodes[k].input.value.trim().replace(/%$/, ''); }); return v; }

    function refreshLeague(v, errs) {
      var te = nodes.aiTradeFrequency.est, f = Number(v.aiTradeFrequency), T = window.HDTrades;
      if (errs.aiTradeFrequency) te.textContent = '';
      else {
        var words = f === 0 ? 'Off: CPU teams never trade with each other (they still trade with you).' : f < 1 ? 'A quieter market: about ' + Math.round(f * 100) + '% of the standard pace.'
          : f === 1 ? 'The standard pace.' : f <= 2 ? 'A busier market: about ' + fmt2(f) + '× the standard pace.' : 'A very active market: CPU teams look for deals almost daily.';
        var last = opts.save && T && T.aiTradeCount && opts.save.calendar ? T.aiTradeCount(opts.save, opts.save.calendar.seasonYear - 1) : null;
        te.textContent = words + (f > 0 ? ' Each team still makes at most one trade a month.' : '') + (last != null && opts.save.calendar.seasonYear > opts.save.calendar.startYear ? ' Last season: ' + last + ' AI-to-AI ' + (last === 1 ? 'trade' : 'trades') + '.' : '');
      }
      deathBox.hidden = v.deathEvents !== 'on';
      var est = nodes.deathRate.est, x = Number(v.deathRate), X = window.HDDeaths;
      if (errs.deathRate) { est.textContent = ''; return; }
      if (x === 0) { est.textContent = 'Off: no events.'; return; }
      var c = opts.save && X ? X.eligibleCounts(opts.save, null, v) : null;
      if (c) {
        var e = x / 100 * c.total;
        est.textContent = c.total ? 'About ' + fmt2(e) + ' a year among the ' + c.total + ' eligible people today (' + c.player + ' players, ' + c.retired + ' retired players, ' + c.coach + ' coaches, ' + c.owner + ' owners): '
          + (e > 0 ? 'one every ' + fmt(1 / e) + ' years on average.' : 'none expected.') : 'Nobody is eligible: turn on at least one group.';
      } else est.textContent = 'About ' + fmt2(x * 10) + ' a year for every 1,000 eligible people (a long-run average).';
    }
    function fmt2(n) { return n >= 10 ? String(Math.round(n)) : n >= 1 ? String(Math.round(n * 10) / 10) : String(Math.round(n * 100) / 100); }

    function refresh() {
      var v = values(), errs = {}, size = opts.classSize ? opts.classSize(Object.assign({}, opts.rules || {}, v)) : null;
      LR.validate(v).forEach(function (e) { if (KEYS.indexOf(e.key) !== -1) errs[e.key] = e.message; });
      if (league) { refreshLeague(v, errs); return { errors: errs }; }
      // conditional visibility: hidden fields keep (and save) their values
      pregBox.hidden = v.lifePregnancy !== 'on';
      leaveBox.hidden = v.lifeMaternityLeave !== 'on';
      var pr = nodes.lifePregnancyRate.est, x = Number(v.lifePregnancyRate);
      if (errs.lifePregnancyRate) pr.textContent = '';
      else if (x === 0) pr.textContent = 'Off: no pregnancy announcements.';
      else {
        var M = window.HDMaternity, n = opts.save && M ? M.eligibleCount(opts.save) : null;
        pr.textContent = n != null ? 'About ' + fmt(x / 100 * n) + ' announcement' + (Math.abs(x / 100 * n - 1) < 0.05 ? '' : 's') + ' a year among the ' + n + ' eligible player' + (n === 1 ? '' : 's') + ' today (a long-run average).'
          : 'About ' + fmt(x) + ' announcement' + (x === 1 ? '' : 's') + ' a year for every 100 eligible players (a long-run average).';
      }
      if (!errs.lifeSiblingRate && !errs.lifeChildRate) {
        // a hit can still find no believable relative (age, generation): the estimate is an upper bound
        LR.FAMILY_KEYS.forEach(function (k) {
          var x = Number(v[k]);
          nodes[k].est.textContent = x === 0 ? 'Off: no new ' + (k === 'lifeSiblingRate' ? 'sibling' : 'parent–child') + ' ties.'
            : size ? 'About ' + fmt(x / 100 * size) + ' of ' + size + ' players per draft class at most (a long-run average; a roll with no believable relative creates an unrelated player).'
            : 'About ' + fmt(x) + ' in every 100 new players at most.';
        });
      } else LR.FAMILY_KEYS.forEach(function (k) { nodes[k].est.textContent = errs[k] ? '' : nodes[k].est.textContent; });
      return { errors: errs };
    }
    function fmt(n) { return n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10); }

    function showErrors(errors) {
      errors = errors || {};
      KEYS.forEach(function (k) {
        var m = errors[k] || '';
        nodes[k].error.textContent = m;
        if (m) nodes[k].input.setAttribute('aria-invalid', 'true'); else nodes[k].input.removeAttribute('aria-invalid');
      });
    }
    function focusError() {
      for (var i = 0; i < KEYS.length; i++) {
        var n = nodes[KEYS[i]];
        if (n.input.getAttribute('aria-invalid') !== 'true') continue;
        // never focus a hidden field
        if (league) { if (LR.DEATH_KEYS.indexOf(KEYS[i]) > 0) deathBox.hidden = false; }
        else if (LR.MATERNITY_KEYS.indexOf(KEYS[i]) !== -1) { pregBox.hidden = false; if (KEYS[i] !== 'lifeMaternityLeave' && LR.MATERNITY_KEYS.indexOf(KEYS[i]) > 2) leaveBox.hidden = false; }
        n.input.focus(); return true;
      }
      return false;
    }
    function set(rules) {
      var r = LR.normalize(rules);
      KEYS.forEach(function (k) { nodes[k].input.value = String(r[k]); });
      showErrors({});
      refresh();
    }

    refresh();
    return { sections: sections, values: values, set: set, refresh: refresh, showErrors: showErrors, focusError: focusError, KEYS: KEYS };
  }

  window.HDLifeSettingsUI = { build: build, DEFAULT_TEXT: DEFAULT_TEXT, LEAGUE_DEFAULT_TEXT: LEAGUE_DEFAULT_TEXT };
})();
