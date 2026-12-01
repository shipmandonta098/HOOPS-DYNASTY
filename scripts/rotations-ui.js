/* ==========================================================================
   HOOPS DYNASTY — Rotations section
   1  Minute allocation (the depth chart): 240 minutes across the roster,
      players dragged in and out of the rotation, primary/secondary positions
      with their minutes spilling over across positions.
   2  Lineup units: Starting Five, Second Unit, Closing Lineup (drag players
      into position slots).
   3  Tactics: foul-trouble aggression and the garbage-time trigger.
   Saving requires exactly 240 minutes and complete units. The engine plays
   the saved rotation (scripts/rotations.js → scripts/game-engine.js).

   Drag & drop uses pointer events (mouse, pen and touch alike). Without a
   pointer: select a player (click / Enter), then choose where he goes.
   Styles: styles/rotations.css
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function Ro() { return window.HDRotations; }
  var POS = ['PG', 'SG', 'SF', 'PF', 'C'];

  // per dynasty: the draft being edited survives leaving the screen
  var state = null;

  function render(container, save, ctx) {
    var teamId = save.userTeamId;
    if (!state || state.saveId !== save.id || state.teamId !== teamId) {
      var base = Ro().get(save, teamId);
      state = { saveId: save.id, teamId: teamId, base: JSON.stringify(base), draft: base, order: null, selected: null, announce: '' };
    }
    var players = save.players.filter(function (p) { return p.teamId === teamId; });
    var byId = {}; players.forEach(function (p) { byId[p.id] = p; });
    var rot = state.draft;
    if (!state.order) state.order = players.map(function (p) { return p.id; }).sort(function (a, b) { return (rot.minutes[b] || 0) - (rot.minutes[a] || 0) || byId[b].overall - byId[a].overall; });
    state.order = state.order.filter(function (id) { return byId[id]; }).concat(players.map(function (p) { return p.id; }).filter(function (id) { return state.order.indexOf(id) === -1; }));

    var root = el('div', { class: 'ro-root' });
    container.appendChild(root);
    var live = el('p', { class: 'hd-visually-hidden', role: 'status', 'aria-live': 'polite' });

    function name(id) { var p = byId[id]; return p ? p.firstName + ' ' + p.lastName : '—'; }
    function short(id) { var p = byId[id]; return p ? p.firstName.charAt(0) + '. ' + p.lastName : '—'; }
    function dirty() { return JSON.stringify(rot) !== state.base; }
    function fill() { var v = Ro().validate(save, teamId, rot); return v.delta < 0 ? Math.max(1, Math.min(Ro().MAX, -v.delta)) : 6; }
    function say(t) { live.textContent = t; }

    /* --- actions --- */
    function setMinutes(id, m) { rot.minutes[id] = Math.max(0, Math.min(Ro().MAX, Math.round(Number(m) || 0))); }
    function removeFromUnits(id) { Ro().UNITS.forEach(function (u) { POS.forEach(function (k) { if (rot.units[u.key][k] === id) rot.units[u.key][k] = null; }); }); }
    function move(id, target) {
      if (!byId[id] || !target) return;
      if (target === 'out') { setMinutes(id, 0); removeFromUnits(id); say(name(id) + ' moved out of the rotation.'); return; }
      if (target === 'in') { if (!rot.minutes[id]) setMinutes(id, fill()); say(name(id) + ' is in the rotation with ' + rot.minutes[id] + ' minutes.'); return; }
      var m = /^unit:(\w+):(\w+)$/.exec(target);
      if (!m) return;
      var unit = rot.units[m[1]], slot = m[2];
      var from = POS.filter(function (k) { return unit[k] === id; })[0];
      if (from && from !== slot) { unit[from] = unit[slot]; }           // same unit: swap the two spots
      unit[slot] = id;
      if (!rot.minutes[id]) setMinutes(id, fill());
      var label = Ro().UNITS.filter(function (u) { return u.key === m[1]; })[0].label;
      say(name(id) + ' set at ' + slot + ' in the ' + label + '.');
    }
    function autoBalance() {
      var ids = Object.keys(rot.minutes).filter(function (id) { return rot.minutes[id] > 0; });
      var total = ids.reduce(function (a, id) { return a + rot.minutes[id]; }, 0);
      if (!ids.length || total === Ro().TOTAL) return;
      var k = Ro().TOTAL / total;
      ids.forEach(function (id) { setMinutes(id, Math.max(1, rot.minutes[id] * k)); });
      var diff = Ro().TOTAL - ids.reduce(function (a, id) { return a + rot.minutes[id]; }, 0);
      ids.sort(function (a, b) { return rot.minutes[b] - rot.minutes[a]; });
      for (var i = 0; diff !== 0 && i < ids.length * 48; i++) {
        var id = ids[i % ids.length], step = diff > 0 ? 1 : -1;
        if (rot.minutes[id] + step >= 1 && rot.minutes[id] + step <= Ro().MAX) { rot.minutes[id] += step; diff -= step; }
      }
      say('Minutes balanced to 240.');
    }

    /* --- drawing --- */
    function draw() {
      var focusKey = document.activeElement && document.activeElement.getAttribute ? document.activeElement.getAttribute('data-focus') : null;
      root.textContent = '';
      var v = Ro().validate(save, teamId, rot), saved = save.rotations && save.rotations[teamId];
      var using = !saved ? 'Using the coach’s default rotation.' : Ro().forEngine(save, teamId) ? 'Using your rotation (saved ' + (saved.savedOn ? dom.gameDate(saved.savedOn) : '') + ').' : 'Your saved rotation no longer fits the roster, so the coach’s default is in use until you update it.';
      // validation bar
      var cls = v.delta === 0 ? (v.valid ? 'is-ok' : 'is-warn') : 'is-error';
      root.appendChild(el('div', { class: 'ro-bar ' + cls }, [
        el('div', { class: 'ro-count' }, [
          el('span', { class: 'ro-count-num', text: v.total + '/' + Ro().TOTAL }),
          el('span', { class: 'ro-count-label', text: 'minutes allocated' })
        ]),
        el('p', { class: 'ro-msg', role: 'alert', text: v.valid ? (dirty() ? 'Ready to save.' : using) : 'Error: ' + v.errors[0] }),
        el('div', { class: 'ro-actions' }, [
          v.delta !== 0 ? el('button', { class: 'hd-btn', type: 'button', 'data-ro': 'balance', 'data-focus': 'balance', text: 'Auto-balance' }) : null,
          el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-ro': 'defaults', 'data-focus': 'defaults', text: 'Coach’s default' }),
          dirty() ? el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-ro': 'undo', 'data-focus': 'undo', text: 'Undo changes' }) : null,
          el('button', { class: 'hd-btn is-primary', type: 'button', 'data-ro': 'save', 'data-focus': 'save', disabled: !v.valid || !dirty(), text: 'Save Rotation' })
        ])
      ]));
      if (v.errors.length > 1 || v.warnings.length) root.appendChild(el('ul', { class: 'ro-issues' }, v.errors.slice(1).map(function (t) { return el('li', { class: 'is-error', text: t }); })
        .concat(v.warnings.map(function (t) { return el('li', { class: 'is-warn', text: t }); }))));
      if (state.selected) root.appendChild(el('p', { class: 'ro-selected', role: 'status' }, [
        el('strong', { text: name(state.selected) }), document.createTextNode(' selected — choose a rotation list or a lineup spot. '),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-ro': 'deselect', text: 'Cancel' })]));

      // 1 — minutes
      var inIds = state.order.filter(function (id) { return rot.minutes[id] > 0; }), outIds = state.order.filter(function (id) { return !(rot.minutes[id] > 0); });
      var sp = Ro().spill(rot);
      root.appendChild(el('section', { class: 'ro-section', 'aria-labelledby': 'ro-s1' }, [
        el('h2', { class: 'ro-h', id: 'ro-s1', text: 'Minute Allocation' }),
        el('p', { class: 'ro-sub', text: 'Spread 240 minutes (48 × 5 spots) across the roster. Drag players in and out of the rotation, or select one and pick where he goes.' }),
        el('div', { class: 'ro-coverage', 'aria-label': 'Minutes by position' }, POS.map(function (k) {
          var m = sp[k], pct = Math.min(100, m / 72 * 100);
          return el('div', { class: 'ro-cov' + (m < 30 ? ' is-thin' : m > 66 ? ' is-heavy' : '') }, [
            el('span', { class: 'ro-cov-pos', text: k }),
            el('span', { class: 'ro-cov-bar', 'aria-hidden': 'true' }, [el('span', { style: { width: pct + '%' } }), el('span', { class: 'ro-cov-48', style: { left: (48 / 72 * 100) + '%' } })]),
            el('span', { class: 'ro-cov-min', text: (Math.round(m * 10) / 10) + ' / 48' })
          ]);
        })),
        list('in', 'In the Rotation', inIds, 'No one yet — drag players here.'),
        list('out', 'Out of the Rotation', outIds, 'Everyone is in the rotation.')
      ]));

      // 2 — units
      root.appendChild(el('section', { class: 'ro-section', 'aria-labelledby': 'ro-s2' }, [
        el('h2', { class: 'ro-h', id: 'ro-s2', text: 'Lineup Units' }),
        el('p', { class: 'ro-sub', text: 'The groups the coach falls back on. Drag players into a spot; dropping on a filled spot in the same unit swaps them.' }),
        el('div', { class: 'ro-units' }, Ro().UNITS.map(function (u) {
          return el('article', { class: 'ro-unit' }, [
            el('div', { class: 'ro-unit-head' }, [el('h3', { text: u.label }),
              u.key === 'closing' ? el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-ro': 'closing-starters', text: 'Use starters' }) : null]),
            el('p', { class: 'ro-unit-desc', text: u.desc }),
            el('ol', { class: 'ro-slots' }, POS.map(function (k) {
              var id = rot.units[u.key][k], ps = id && rot.positions[id], off = id && ps && ps.primary !== k && ps.secondary !== k;
              var target = 'unit:' + u.key + ':' + k;
              return el('li', { class: 'ro-slot' + (id ? '' : ' is-empty'), 'data-drop': target }, [
                el('span', { class: 'ro-slot-pos', text: k }),
                id ? el('button', { class: 'ro-chip' + (state.selected === id ? ' is-selected' : ''), type: 'button', 'data-drag': id, 'data-pick': id, 'data-focus': 'chip-' + u.key + k,
                  'aria-pressed': String(state.selected === id), 'aria-label': name(id) + ', ' + u.label + ' ' + k + (off ? ', out of position' : '') }, [
                  el('span', { class: 'ro-chip-name', text: short(id) }),
                  el('span', { class: 'ro-chip-meta', text: byId[id].overall + ' · ' + ps.primary + (ps.secondary ? '/' + ps.secondary : '') }),
                  off ? el('span', { class: 'ro-off', title: 'Out of position', text: '!' }) : null
                ]) : el('span', { class: 'ro-slot-empty', text: 'Drop a player' }),
                state.selected ? el('button', { class: 'ro-place', type: 'button', 'data-place': target, 'aria-label': 'Place ' + name(state.selected) + ' at ' + k + ' in the ' + u.label, text: 'Place here' }) : null
              ]);
            }))
          ]);
        }))
      ]));

      // 3 — tactics
      var fr = Ro().foulRule(rot.foulAggression, save.league.rules.foulLimit);
      var aggrLabel = rot.foulAggression <= 20 ? 'Conservative' : rot.foulAggression < 60 ? 'Balanced' : rot.foulAggression < 85 ? 'Aggressive' : 'Very aggressive';
      var g = rot.garbage;
      root.appendChild(el('section', { class: 'ro-section', 'aria-labelledby': 'ro-s3' }, [
        el('h2', { class: 'ro-h', id: 'ro-s3', text: 'Coach / Tactical Adjustments' }),
        el('div', { class: 'ro-tactics' }, [
          el('div', { class: 'ro-tactic' }, [
            el('label', { class: 'ro-tactic-label', for: 'ro-foul', text: 'Foul Trouble Aggression' }),
            el('div', { class: 'ro-range' }, [el('span', { text: 'Conservative' }),
              el('input', { type: 'range', id: 'ro-foul', min: '0', max: '100', step: '5', value: String(rot.foulAggression), 'data-ro-input': 'foul', 'data-focus': 'foul', 'aria-valuetext': aggrLabel }),
              el('span', { text: 'Aggressive' })]),
            el('p', { class: 'ro-tactic-desc' }, [el('strong', { text: aggrLabel + ': ' }), document.createTextNode('sits a player with ' + fr.q1 + ' fouls in the 1st quarter, ' + fr.q2 + ' in the 2nd, ' + fr.q3 + ' in the 3rd' +
              (Ro().foulShift(rot.foulAggression) >= 1 ? ', and keeps him in late in the 4th.' : ', and ' + fr.q4 + ' late in the 4th.'))])
          ]),
          el('div', { class: 'ro-tactic' }, [
            el('label', { class: 'ro-check' }, [el('input', { type: 'checkbox', checked: !!g.enabled, 'data-ro-input': 'garbage-on', 'data-focus': 'garbage-on' }), el('span', { text: 'Garbage Time Trigger' })]),
            el('div', { class: 'ro-two' + (g.enabled ? '' : ' is-off') }, [
              el('label', { class: 'ro-mini', for: 'ro-gm' }, [el('span', { text: 'Margin: ' + g.margin + '+ points' }),
                el('input', { type: 'range', id: 'ro-gm', min: '10', max: '40', step: '1', value: String(g.margin), disabled: !g.enabled, 'data-ro-input': 'garbage-margin', 'data-focus': 'gm' })]),
              el('label', { class: 'ro-mini', for: 'ro-gt' }, [el('span', { text: 'Time left: under ' + g.minutes + ':00' }),
                el('input', { type: 'range', id: 'ro-gt', min: '1', max: '12', step: '1', value: String(g.minutes), disabled: !g.enabled, 'data-ro-input': 'garbage-minutes', 'data-focus': 'gt' })])
            ]),
            el('p', { class: 'ro-tactic-desc', text: g.enabled ? 'If leading or trailing by ' + g.margin + '+ points with under ' + g.minutes + ' minutes left in the 4th, the reserves (including players out of the rotation) come in.' : 'Off: the rotation plays on in blowouts.' })
          ])
        ])
      ]));
      root.appendChild(live);
      if (focusKey) { var f = root.querySelector('[data-focus="' + focusKey + '"]'); if (f) f.focus(); }
    }

    function list(key, title, ids, empty) {
      return el('div', { class: 'ro-list', 'data-drop': key }, [
        el('div', { class: 'ro-list-head' }, [el('h3', { text: title + ' (' + ids.length + ')' }),
          state.selected ? el('button', { class: 'ro-place', type: 'button', 'data-place': key, text: key === 'in' ? 'Move into rotation' : 'Move out of rotation' }) : null]),
        ids.length ? el('ol', { class: 'ro-rows' }, ids.map(function (id) { return row(id, key === 'in'); })) : el('p', { class: 'ro-empty', text: empty })
      ]);
    }
    function row(id, inRot) {
      var p = byId[id], ps = rot.positions[id], m = rot.minutes[id] || 0;
      var split = ps.secondary && ps.secondary !== ps.primary ? ps.primary + ' ' + Math.round(m * Ro().SPLIT.primary) + ' · ' + ps.secondary + ' ' + Math.round(m * Ro().SPLIT.secondary) : ps.primary + ' ' + m;
      function posSel(which) {
        var opts = (which === 'secondary' ? [['', '—']] : []).concat(POS.map(function (k) { return [k, k]; }));
        return el('select', { class: 'hd-select ro-pos', 'data-ro-pos': which, 'data-id': id, 'data-focus': which + id, 'aria-label': (which === 'primary' ? 'Primary' : 'Secondary') + ' position for ' + name(id) },
          opts.map(function (o) { return el('option', { value: o[0], text: o[1], selected: (ps[which] || '') === o[0] }); }));
      }
      return el('li', { class: 'ro-row' + (state.selected === id ? ' is-selected' : '') + (inRot ? '' : ' is-out') }, [
        el('button', { class: 'ro-grip', type: 'button', 'data-drag': id, 'data-pick': id, 'data-focus': 'grip' + id, 'aria-pressed': String(state.selected === id),
          'aria-label': 'Move ' + name(id) + (state.selected === id ? ' (selected)' : ''), title: 'Drag, or press to select' }, [el('span', { 'aria-hidden': 'true', text: '⠿' })]),
        el('div', { class: 'ro-who' }, [
          el('span', { class: 'ro-name', text: name(id) }),
          el('span', { class: 'ro-meta', text: p.overall + ' OVR · ' + p.age + ' yrs' })
        ]),
        el('div', { class: 'ro-poss' }, [posSel('primary'), el('span', { class: 'ro-slash', 'aria-hidden': 'true', text: '/' }), posSel('secondary')]),
        el('div', { class: 'ro-mins' }, [
          el('input', { type: 'range', min: '0', max: String(Ro().MAX), step: '1', value: String(m), 'data-ro-min': id, 'data-focus': 'r' + id, 'aria-label': 'Target minutes for ' + name(id) }),
          el('input', { class: 'hd-input ro-num', type: 'number', inputmode: 'numeric', min: '0', max: String(Ro().MAX), value: String(m), 'data-ro-min': id, 'data-focus': 'n' + id, 'aria-label': 'Minutes for ' + name(id) })
        ]),
        el('span', { class: 'ro-split', text: m ? split : 'DNP' })
      ]);
    }

    /* --- events --- */
    root.addEventListener('input', function (e) {
      var t = e.target, id = t.getAttribute('data-ro-min');
      if (id) {
        setMinutes(id, t.value);
        // live: keep the twin control + the counter in step without a full redraw while sliding
        var twin = root.querySelectorAll('[data-ro-min="' + id + '"]');
        twin.forEach(function (x) { if (x !== t) x.value = String(rot.minutes[id]); });
        if (t.type === 'range') { updateBar(); return; }
      }
    });
    function updateBar() {
      var v = Ro().validate(save, teamId, rot);
      var bar = root.querySelector('.ro-bar');
      bar.className = 'ro-bar ' + (v.delta === 0 ? (v.valid ? 'is-ok' : 'is-warn') : 'is-error');
      bar.querySelector('.ro-count-num').textContent = v.total + '/' + Ro().TOTAL;
      bar.querySelector('.ro-msg').textContent = v.valid ? 'Ready to save.' : 'Error: ' + v.errors[0];
      bar.querySelector('[data-ro="save"]').disabled = !v.valid || !dirty();
    }
    root.addEventListener('change', function (e) {
      var t = e.target, k;
      if (t.getAttribute('data-ro-min')) { setMinutes(t.getAttribute('data-ro-min'), t.value); draw(); return; }
      if ((k = t.getAttribute('data-ro-pos'))) {
        var id = t.getAttribute('data-id'), ps = rot.positions[id];
        ps[k] = t.value || null;
        if (ps.secondary === ps.primary) ps.secondary = null;
        draw(); return;
      }
      if ((k = t.getAttribute('data-ro-input'))) {
        if (k === 'foul') rot.foulAggression = Number(t.value);
        if (k === 'garbage-on') rot.garbage.enabled = t.checked;
        if (k === 'garbage-margin') rot.garbage.margin = Number(t.value);
        if (k === 'garbage-minutes') rot.garbage.minutes = Number(t.value);
        draw();
      }
    });
    // tactics sliders: the label follows the thumb; the section redraws on release (change)
    root.addEventListener('input', function (e) {
      var k = e.target.getAttribute('data-ro-input'), lab = e.target.closest('.ro-mini');
      if (k === 'garbage-margin' && lab) lab.firstChild.textContent = 'Margin: ' + e.target.value + '+ points';
      if (k === 'garbage-minutes' && lab) lab.firstChild.textContent = 'Time left: under ' + e.target.value + ':00';
    });
    root.addEventListener('click', function (e) {
      if (drag.suppressClick) { drag.suppressClick = false; return; }
      var t;
      if ((t = e.target.closest('[data-place]'))) { move(state.selected, t.getAttribute('data-place')); state.selected = null; draw(); return; }
      if ((t = e.target.closest('[data-pick]'))) { var id = t.getAttribute('data-pick'); state.selected = state.selected === id ? null : id; if (state.selected) say(name(id) + ' selected. Choose where he goes.'); draw(); return; }
      if (!(t = e.target.closest('[data-ro]'))) return;
      var a = t.getAttribute('data-ro');
      if (a === 'balance') autoBalance();
      if (a === 'deselect') state.selected = null;
      if (a === 'closing-starters') rot.units.closing = Object.assign({}, rot.units.starters);
      if (a === 'undo') { rot = state.draft = JSON.parse(state.base); }
      if (a === 'defaults') { rot = state.draft = Ro().defaults(save, teamId); if (rot.minutes) state.order = null; say('Coach’s default rotation loaded. Save to use it.'); }
      if (a === 'save') { persist(); return; }
      if (!state.order) state.order = players.map(function (p) { return p.id; }).sort(function (x, y) { return (rot.minutes[y] || 0) - (rot.minutes[x] || 0) || byId[y].overall - byId[x].overall; });
      draw();
    });
    root.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state.selected) { state.selected = null; draw(); } });
    function persist() {
      var copy = JSON.parse(JSON.stringify(save));
      var res = Ro().store(copy, teamId, rot);
      if (!res.valid) { draw(); return; }
      window.HDSaves.update(copy).then(function () {
        save = copy; state.base = JSON.stringify(rot);
        if (ctx && ctx.replaceSave) ctx.replaceSave(copy);
        say('Rotation saved. It’s used from the next game.');
        draw();
        var m = root.querySelector('.ro-msg'); if (m) m.textContent = 'Saved. Your rotation is used from the next game.';
      }).catch(function () { window.alert('The rotation couldn’t be saved.'); });
    }

    /* --- pointer drag & drop (mouse, pen and touch) --- */
    var drag = { id: null, ghost: null, startX: 0, startY: 0, active: false, over: null, suppressClick: false };
    root.addEventListener('pointerdown', function (e) {
      var h = e.target.closest('[data-drag]');
      if (!h || e.button > 0) return;
      drag = { id: h.getAttribute('data-drag'), src: h, ghost: null, startX: e.clientX, startY: e.clientY, active: false, over: null, suppressClick: false, pointer: e.pointerId };
      try { h.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone (or synthetic): events still bubble */ }
    });
    root.addEventListener('pointermove', function (e) {
      if (!drag.id || e.pointerId !== drag.pointer) return;
      if (!drag.active) {
        if (Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) < 6) return;
        drag.active = true;
        drag.ghost = el('div', { class: 'ro-ghost', 'aria-hidden': 'true', text: name(drag.id) });
        document.body.appendChild(drag.ghost);
        root.classList.add('is-dragging');
      }
      e.preventDefault();
      drag.ghost.style.transform = 'translate(' + (e.clientX + 12) + 'px,' + (e.clientY + 12) + 'px)';
      drag.x = e.clientX; drag.y = e.clientY;
      if (!drag.scrolling) { drag.scrolling = true; requestAnimationFrame(autoScroll); }
      var under = document.elementFromPoint(e.clientX, e.clientY);
      var zone = under && under.closest ? under.closest('[data-drop]') : null;
      if (drag.over && drag.over !== zone) drag.over.classList.remove('is-over');
      if (zone && root.contains(zone)) { zone.classList.add('is-over'); drag.over = zone; } else drag.over = null;
    });
    // near the top / bottom edge while dragging: scroll the page so far-off targets are reachable
    function scroller() {
      for (var n = root.parentElement; n && n !== document.body; n = n.parentElement) {
        var oy = getComputedStyle(n).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
      }
      return document.scrollingElement;
    }
    function autoScroll() {
      if (!drag.active) { drag.scrolling = false; return; }
      var sc = scroller(), r = sc === document.scrollingElement ? { top: 0, bottom: innerHeight } : sc.getBoundingClientRect();
      var edge = 90, v = 0;
      if (drag.y < r.top + edge) v = -Math.ceil((r.top + edge - drag.y) / 6);
      else if (drag.y > r.bottom - edge) v = Math.ceil((drag.y - (r.bottom - edge)) / 6);
      if (v) {
        sc.scrollTop += v;
        var under = document.elementFromPoint(drag.x, drag.y), zone = under && under.closest ? under.closest('[data-drop]') : null;
        if (drag.over && drag.over !== zone) drag.over.classList.remove('is-over');
        if (zone && root.contains(zone)) { zone.classList.add('is-over'); drag.over = zone; } else drag.over = null;
      }
      requestAnimationFrame(autoScroll);
    }
    function endDrag(e, cancel) {
      if (!drag.id || (e && e.pointerId !== drag.pointer)) return;
      var was = drag.active, zone = drag.over, id = drag.id;
      if (drag.ghost) drag.ghost.remove();
      if (zone) zone.classList.remove('is-over');
      root.classList.remove('is-dragging');
      drag = { id: null, suppressClick: was };
      if (was && zone && !cancel) { move(id, zone.getAttribute('data-drop')); state.selected = null; draw(); }
    }
    root.addEventListener('pointerup', function (e) { endDrag(e, false); });
    root.addEventListener('pointercancel', function (e) { endDrag(e, true); });

    draw();
  }

  window.HDRotationsUI = { render: render };
})();
