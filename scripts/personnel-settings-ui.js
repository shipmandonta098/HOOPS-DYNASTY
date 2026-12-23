/* ==========================================================================
   HOOPS DYNASTY — Personnel & Generation settings (shared by Settings ›
   Personnel & Generation and New Dynasty › League Rules). Rendering only:
   the rules are validated by HDDynasty.validateRules (HDPersonnel.validate)
   and the shares, estimates and demographics come from HDPersonnel.

   Sections: Players, Coaches and Owners, each with Male / Female / Custom
   Distribution. Custom shows a women's share slider, men's and women's
   percentages (whole numbers; changing one sets the other so they total
   100), a distribution bar and the estimated counts for the league's size;
   it's hidden for Male and Female. Each category restores its own default.
   Settings adds the Personnel Demographics panel (actual people now, kept
   apart from the configured shares) and the notice that changes apply only
   to people generated from then on.

   HDPersonnelSettingsUI.build(opts) -> { sections: [Element], values(), set(rules), refresh(), showErrors(errors) }
     opts.prefix        unique id prefix
     opts.rules         initial rule values
     opts.sizes()       { players, coaches, owners }: how many people the estimate is for
     opts.save          Settings: the dynasty (demographics + notice); omitted in New Dynasty
     opts.onChange()    called after every change
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function P() { return window.HDPersonnel; }
  function D() { return window.HDDynasty; }

  var NOUN = { players: ['player', 'players'], coaches: ['head coach', 'head coaches'], owners: ['owner', 'owners'] };
  function plural(n, cat) { return n + ' ' + NOUN[cat][n === 1 ? 0 : 1]; }
  function intPct(v) { var s = String(v).trim(); return /^\d{1,3}$/.test(s) && Number(s) <= 100 ? Number(s) : null; }

  function build(opts) {
    var Ps = P(), O = D().RULE_OPTIONS, pre = opts.prefix, nodes = {};
    var r0 = Object.assign({}, D().DEFAULT_RULES, opts.rules || {});

    function category(cat) {
      var k = Ps.KEYS[cat], n = nodes[cat] = {}, st = Ps.setting(r0, cat), fid = pre + '-' + cat;
      var radios = Object.keys(Ps.MODES).map(function (m) {
        var inp = el('input', { type: 'radio', name: fid + '-mode', value: m, 'data-ps-mode': cat, checked: st.mode === m });
        return el('label', null, [inp, el('span', { text: O[k.mode][m].label })]);
      });
      n.slider = el('input', { class: 'ps-slider', type: 'range', min: '0', max: '100', step: '1', id: fid + '-slider', value: String(st.pct), 'data-ps-slider': cat,
        'aria-label': Ps.LABELS[cat] + ': women’s share', 'aria-valuetext': st.pct + '% women' });
      n.women = el('input', { class: 'hd-input ps-num', type: 'text', inputmode: 'numeric', maxlength: '3', id: fid + '-women', value: String(st.pct), 'data-ps-women': cat,
        'aria-describedby': fid + '-error' });
      n.men = el('input', { class: 'hd-input ps-num', type: 'text', inputmode: 'numeric', maxlength: '3', id: fid + '-men', value: String(100 - st.pct), 'data-ps-men': cat,
        'aria-describedby': fid + '-error' });
      n.barM = el('span', { class: 'ps-bar-m' });
      n.barF = el('span', { class: 'ps-bar-f' });
      n.barText = el('p', { class: 'ps-bar-legend' });
      n.custom = el('div', { class: 'ps-custom', hidden: st.mode !== 'custom' }, [
        el('div', { class: 'ps-nums' }, [
          el('div', { class: 'ps-num-field' }, [el('label', { class: 'hd-label', for: fid + '-men', text: 'Male' }), el('span', { class: 'ps-num-wrap' }, [n.men, el('span', { class: 'ps-pct', 'aria-hidden': 'true', text: '%' })])]),
          el('div', { class: 'ps-num-field' }, [el('label', { class: 'hd-label', for: fid + '-women', text: 'Female' }), el('span', { class: 'ps-num-wrap' }, [n.women, el('span', { class: 'ps-pct', 'aria-hidden': 'true', text: '%' })])])
        ]),
        n.slider,
        el('div', { class: 'ps-bar', 'aria-hidden': 'true' }, [n.barM, n.barF]),
        n.barText
      ]);
      n.detail = el('p', { class: 'hd-hint', id: fid + '-detail' });
      n.estimate = el('p', { class: 'ps-estimate', 'data-ps-estimate': cat });
      n.error = el('p', { class: 'hd-error', id: fid + '-error', role: 'alert' });
      return el('section', { class: 'hd-panel gs-panel ps-panel', 'data-ps-category': cat, 'aria-labelledby': fid + '-h' }, [
        el('div', { class: 'ps-head' }, [
          el('h3', { class: 'hd-eyebrow', id: fid + '-h', text: Ps.LABELS[cat] }),
          el('button', { class: 'hd-btn is-quiet ps-restore', type: 'button', 'data-ps-restore': cat, text: 'Restore default' })
        ]),
        el('fieldset', { class: 'hd-field nd-fieldset' }, [
          el('legend', { class: 'hd-visually-hidden', text: Ps.LABELS[cat] + ' generation' }),
          el('div', { class: 'hd-segmented nd-seg-full ps-modes', 'aria-describedby': fid + '-detail' }, radios)
        ]),
        n.detail, n.custom, n.estimate, n.error
      ]);
    }

    var sections = Ps.CATEGORIES.map(category);
    var demo = null;
    if (opts.save) {
      demo = el('section', { class: 'hd-panel gs-panel ps-panel ps-demo', 'aria-labelledby': pre + '-demo-h' }, [
        el('h3', { class: 'hd-eyebrow', id: pre + '-demo-h', text: 'Personnel Demographics' }),
        el('p', { class: 'hd-hint', text: 'Saved setting: the generation preference for new people. Active, Male and Female: the people in this league right now (players on rosters, head coaches, primary owners), which can differ from the setting.' }),
        el('div', { class: 'ps-demo-wrap', tabindex: '0', role: 'region', 'aria-label': 'Personnel demographics (scrolls sideways)' }, [demoTable(Ps.demographics(opts.save), opts.save.league && opts.save.league.rules)])
      ]);
      sections.push(demo);
    }

    // the saved generation preference ('75% female, 25% male') beside the actual counts (one decimal)
    function configured(rules, c) {
      var st = Ps.setting(rules, c);
      return st.mode === 'male' ? '100% male' : st.mode === 'female' ? '100% female' : st.pct + '% female, ' + (100 - st.pct) + '% male';
    }
    function demoTable(dm, rules) {
      function pct(n, t) { return t ? ' (' + (Math.round(1000 * n / t) / 10).toFixed(1) + '%)' : ''; }
      return el('table', { class: 'ps-demo-table' }, [
        el('caption', { class: 'hd-visually-hidden', text: 'Saved generation setting and actual personnel by gender' }),
        el('thead', null, [el('tr', null, ['Category', 'Saved setting', 'Active', 'Male', 'Female'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]),
        el('tbody', null, Ps.CATEGORIES.map(function (c) {
          var x = dm[c], t = x.total;
          return el('tr', null, [
            el('th', { scope: 'row', text: c === 'coaches' ? 'Head coaches' : c === 'owners' ? 'Primary owners' : 'Active players' }),
            el('td', { text: configured(rules, c) }),
            el('td', { text: t ? String(t) + (x.unknown ? ' (' + x.unknown + ' not recorded)' : '') : '—' }),
            el('td', { text: t ? x.male + pct(x.male, t) : '—' }),
            el('td', { text: t ? x.female + pct(x.female, t) : '—' })
          ]);
        }))
      ]);
    }

    function mode(cat) { var c = sections[Ps.CATEGORIES.indexOf(cat)].querySelector('[data-ps-mode]:checked'); return c ? c.value : Ps.DEFAULTS[cat].mode; }

    function values() {
      var v = {};
      Ps.CATEGORIES.forEach(function (cat) { var k = Ps.KEYS[cat]; v[k.mode] = mode(cat); v[k.pct] = nodes[cat].invalid != null ? nodes[cat].invalid : nodes[cat].women.value; });
      return v;
    }

    function refresh() {
      var sizes = opts.sizes ? opts.sizes() : {};
      Ps.CATEGORIES.forEach(function (cat) {
        var n = nodes[cat], m = mode(cat), k = Ps.KEYS[cat], f = n.invalid != null ? null : intPct(n.women.value);
        n.custom.hidden = m !== 'custom';
        n.detail.textContent = O[k.mode][m].detail;
        var sh = m === 'male' ? 0 : m === 'female' ? 1 : f == null ? null : f / 100;
        if (f != null) {
          n.barM.style.width = (100 - f) + '%';
          n.barF.style.width = f + '%';
          n.barText.textContent = 'Male ' + (100 - f) + '% · Female ' + f + '%';
          n.slider.setAttribute('aria-valuetext', f + '% women');
        }
        var size = sizes[cat];
        if (sh == null) n.estimate.textContent = '';
        else if (!(size > 0)) n.estimate.textContent = '';
        else {
          var e = Ps.estimate(size, sh);
          n.estimate.textContent = opts.save
            ? 'At this setting, ' + plural(size, cat) + ' (this league’s size) would be about ' + e.male + ' male and ' + e.female + ' female. It applies as new ' + NOUN[cat][1] + ' are generated.'
            : (cat === 'players' ? 'Initial rosters' : cat === 'coaches' ? 'Initial head coaches' : 'Initial owners') + ' at this league size: ' +
              plural(size, cat) + ' — ' + e.male + ' male, ' + e.female + ' female. Later generation aims for the same share over time.';
        }
      });
    }

    function showErrors(errors) {
      Ps.CATEGORIES.forEach(function (cat) {
        var k = Ps.KEYS[cat], msg = (errors && (errors[k.pct] || errors[k.mode])) || '';
        nodes[cat].error.textContent = msg;
        nodes[cat].women.setAttribute('aria-invalid', errors && errors[k.pct] ? 'true' : 'false');
        nodes[cat].men.setAttribute('aria-invalid', errors && errors[k.pct] ? 'true' : 'false');
      });
    }

    function setCat(cat, st) {
      var n = nodes[cat], s = sections[Ps.CATEGORIES.indexOf(cat)];
      s.querySelectorAll('[data-ps-mode]').forEach(function (r) { r.checked = r.value === st.mode; });
      n.women.value = String(st.pct); n.men.value = String(100 - st.pct); n.slider.value = String(st.pct); n.invalid = null;
    }
    function set(rules) { Ps.CATEGORIES.forEach(function (cat) { setCat(cat, Ps.setting(rules, cat)); }); showErrors({}); refresh(); }

    function changed() { refresh(); if (opts.onChange) opts.onChange(); }

    sections.forEach(function (sec) {
      sec.addEventListener('input', function (e) {
        var t = e.target, cat = t.getAttribute('data-ps-slider') || t.getAttribute('data-ps-women') || t.getAttribute('data-ps-men');
        if (!cat) return;
        var n = nodes[cat];
        if (t === n.men || t === n.women) {
          var clean = t.value.replace(/\D/g, '').slice(0, 3);
          if (clean !== t.value) t.value = clean;
        }
        var v = t === n.slider ? Number(t.value) : intPct(t.value);
        if (v != null) {
          var women = t === n.men ? 100 - v : v;
          if (t !== n.women) n.women.value = String(women);
          if (t !== n.men) n.men.value = String(100 - women);
          if (t !== n.slider) n.slider.value = String(women);
          n.invalid = null;
          showErrors({});
        } else {
          n.invalid = t.value === '' ? 'blank' : t.value;      // stays invalid until fixed (never corrected silently)
          showErrors(D().validateRules(Object.assign({}, D().DEFAULT_RULES, values())).errors);
        }
        changed();
      });
      sec.addEventListener('change', function (e) { if (e.target.hasAttribute('data-ps-mode')) changed(); });
      sec.addEventListener('click', function (e) {
        var b = e.target.closest('[data-ps-restore]');
        if (!b) return;
        var cat = b.getAttribute('data-ps-restore');
        setCat(cat, Ps.DEFAULTS[cat]);
        showErrors({});
        changed();
      });
    });
    refresh();
    return { sections: sections, values: values, set: set, refresh: refresh, showErrors: showErrors, KEYS: [].concat.apply([], Ps.CATEGORIES.map(function (c) { return [Ps.KEYS[c].mode, Ps.KEYS[c].pct]; })) };
  }

  window.HDPersonnelSettingsUI = { build: build };
})();
