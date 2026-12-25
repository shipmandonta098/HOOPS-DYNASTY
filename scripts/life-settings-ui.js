/* ==========================================================================
   HOOPS DYNASTY — Player Life Events settings (shared by Settings › Player
   Life Events and New Dynasty › League Rules). Rendering only: the rules
   are validated by HDDynasty.validateRules (HDLifeRules.validate) and the
   families themselves live in scripts/family.js.

   Families panel: Sibling Rate and Child Rate as percentages (0–100, two
   decimals), each with its help text, a per-field restore, and the expected
   number of family ties per draft class at that rate (a long-run average for
   the league's class size, never a promise). Settings adds the notice that
   changes apply only to players generated from then on.

   HDLifeSettingsUI.build(opts) -> { sections, values(), set(rules), refresh() -> { errors },
                                     showErrors(errors), focusError(), KEYS }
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

  var DEFAULT_TEXT = 'Player Life Events defaults filled in (Sibling Rate 2%, Child Rate 2%).';

  function build(opts) {
    var LR = L(), pre = opts.prefix, nodes = {};
    var r0 = LR.normalize(Object.assign({}, window.HDDynasty.DEFAULT_RULES, opts.rules || {}));

    function field(k) {
      var fid = pre + '-' + k, n = nodes[k] = {};
      n.input = el('input', { class: 'hd-input lf-num', type: 'text', inputmode: 'decimal', maxlength: '6', id: fid, value: String(r0[k]), 'data-life': k,
        'aria-describedby': fid + '-help ' + fid + '-est ' + fid + '-error' });
      n.est = el('p', { class: 'lf-estimate', id: fid + '-est', 'aria-live': 'polite' });
      n.error = el('p', { class: 'hd-error', id: fid + '-error', role: 'alert' });
      return el('div', { class: 'hd-field lf-field' }, [
        el('div', { class: 'lf-field-head' }, [
          el('label', { class: 'hd-label', for: fid, text: LR.LABELS[k] }),
          el('button', { class: 'hd-btn is-quiet lf-restore', type: 'button', 'data-life-restore': k, text: 'Default (' + LR.DEFAULTS[k] + '%)' })
        ]),
        el('span', { class: 'lf-num-wrap' }, [n.input, el('span', { class: 'lf-pct', 'aria-hidden': 'true', text: '%' })]),
        el('p', { class: 'hd-hint', id: fid + '-help', text: LR.HELP[k] }),
        n.est, n.error
      ]);
    }

    var panel = el('section', { class: 'hd-panel gs-panel lf-panel', 'aria-labelledby': pre + '-fam-h' }, [
      el('h3', { class: 'hd-eyebrow', id: pre + '-fam-h', text: 'Families' }),
      el('p', { class: 'hd-hint', text: 'Each rate is the chance per newly generated player, rolled once when the player is created. Relatives share a surname, nationality and background; ratings, potential and position are never inherited.' }),
      field('lifeSiblingRate'), field('lifeChildRate'),
      opts.save ? el('p', { class: 'lf-notice', text: 'Changes apply to players generated from now on. Families already on record never change.' }) : null
    ]);
    panel.addEventListener('input', function () { refresh(); if (opts.onChange) opts.onChange(); });
    panel.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-life-restore]');
      if (!b) return;
      var k = b.getAttribute('data-life-restore');
      nodes[k].input.value = String(LR.DEFAULTS[k]);
      refresh();
      if (opts.onChange) opts.onChange();
    });

    function values() { var v = {}; LR.KEYS.forEach(function (k) { v[k] = nodes[k].input.value.trim().replace(/%$/, ''); }); return v; }

    function refresh() {
      var v = values(), errs = {}, size = opts.classSize ? opts.classSize(Object.assign({}, opts.rules || {}, v)) : null;
      LR.validate(v).forEach(function (e) { errs[e.key] = e.message; });
      if (!errs.lifeSiblingRate && !errs.lifeChildRate) {
        // a hit can still find no believable relative (age, generation): the estimate is an upper bound
        LR.KEYS.forEach(function (k) {
          var x = Number(v[k]);
          nodes[k].est.textContent = x === 0 ? 'Off: no new ' + (k === 'lifeSiblingRate' ? 'sibling' : 'parent–child') + ' ties.'
            : size ? 'About ' + fmt(x / 100 * size) + ' of ' + size + ' players per draft class at most (a long-run average; a roll with no believable relative creates an unrelated player).'
            : 'About ' + fmt(x) + ' in every 100 new players at most.';
        });
      } else LR.KEYS.forEach(function (k) { nodes[k].est.textContent = errs[k] ? '' : nodes[k].est.textContent; });
      return { errors: errs };
    }
    function fmt(n) { return n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10); }

    function showErrors(errors) {
      errors = errors || {};
      LR.KEYS.forEach(function (k) {
        var m = errors[k] || '';
        nodes[k].error.textContent = m;
        if (m) nodes[k].input.setAttribute('aria-invalid', 'true'); else nodes[k].input.removeAttribute('aria-invalid');
      });
    }
    function focusError() {
      for (var i = 0; i < LR.KEYS.length; i++) if (nodes[LR.KEYS[i]].input.getAttribute('aria-invalid') === 'true') { nodes[LR.KEYS[i]].input.focus(); return true; }
      return false;
    }
    function set(rules) {
      var r = LR.normalize(rules);
      LR.KEYS.forEach(function (k) { nodes[k].input.value = String(r[k]); });
      showErrors({});
      refresh();
    }

    refresh();
    return { sections: [panel], values: values, set: set, refresh: refresh, showErrors: showErrors, focusError: focusError, KEYS: LR.KEYS };
  }

  window.HDLifeSettingsUI = { build: build, DEFAULT_TEXT: DEFAULT_TEXT };
})();
