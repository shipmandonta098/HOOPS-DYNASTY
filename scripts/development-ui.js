/* ==========================================================================
   HOOPS DYNASTY — player development UI (scripts/development.js)
     HDDevelopmentUI.rosterPanel(save, teamId) -> a collapsible "Offseason
       Development" panel for the current season's roster: every player's
       overall / potential change in the last offseason, biggest first
       (HDDevelopment.report). null before the first offseason.
     HDDevelopmentUI.profileSection(ctx) -> the profile's "Development" section:
       the last offseason's change (overall, potential, the attributes that
       moved most) and the rating history (end of each season from the roster
       archive, then today: HDDevelopment.history).
   Names open profiles through the page's [data-player-id] handler.
   Styles: styles/development.css.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function DV() { return window.HDDevelopment; }
  var DASH = '—';

  function signed(n) { return n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0'; }
  function moveCell(n, tag) {
    return el(tag || 'td', { class: 'dv-move' + (n > 0 ? ' is-up' : n < 0 ? ' is-down' : ''), text: signed(n) });
  }
  function rating(v, label) { return typeof v === 'number' ? window.HDRatings.el(v, { label: label }) : document.createTextNode(DASH); }
  function attrLabel(k) {
    var a = (window.HDPlayerAttributes.ATTRIBUTES || []).filter(function (x) { return x.key === k; })[0];
    return a ? a.label : k;
  }
  // "Three-Point +4, Speed −3" — the attributes that moved most
  function topChanges(changes, n) {
    return Object.keys(changes || {}).sort(function (a, b) { return Math.abs(changes[b]) - Math.abs(changes[a]) || a.localeCompare(b); })
      .slice(0, n).map(function (k) { return attrLabel(k) + ' ' + signed(changes[k]); }).join(', ');
  }
  function noteOf(r) {
    return r.raised === 'breakout' ? 'Breakout' : r.raised === 'bloomer' ? 'Late bloomer' : '';
  }

  /* --- roster ------------------------------------------------------------- */

  function rosterPanel(save, teamId) {
    if (!DV() || !save.development) return null;
    var rows = DV().report(save, teamId);
    if (!rows.length) return null;
    var up = rows.filter(function (r) { return r.delta > 0; }).length, down = rows.filter(function (r) { return r.delta < 0; }).length;
    var top = rows[0];
    var label = window.HDSeason.label(save.calendar.seasonYear - 1);
    var summary = up + ' improved · ' + down + ' declined · ' + (rows.length - up - down) + ' unchanged' +
      (top && top.delta ? ' · biggest: ' + top.name + ' ' + signed(top.delta) : '');
    return el('details', { class: 'hd-panel gs-panel dv-panel' }, [
      el('summary', { class: 'dv-summary' }, [
        el('span', { class: 'hd-eyebrow dv-title', text: 'Offseason Development' }),
        el('span', { class: 'dv-sub', text: summary })
      ]),
      el('p', { class: 'dv-hint', text: 'Changes from the end of the ' + label + ' season to now: growth toward potential, aging, work ethic, coaching, facilities, minutes and injuries.' }),
      el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'Offseason development (scrolls sideways)' }, [
        el('table', { class: 'cs-table dv-table' }, [
          el('thead', null, [el('tr', null, [['Player', 'is-text'], ['Age'], ['OVR'], ['±'], ['POT'], ['±'], ['Biggest changes', 'is-text']].map(function (h) {
            return el('th', { scope: 'col', class: 'cs-th' + (h[1] ? ' ' + h[1] : ''), text: h[0] });
          }))]),
          el('tbody', null, rows.map(function (r) {
            var note = noteOf(r);
            return el('tr', { class: 'cs-row' }, [
              el('th', { scope: 'row', class: 'is-text' }, [
                el('button', { class: 'gs-player-name pp-trigger', type: 'button', 'data-player-id': r.id, 'aria-haspopup': 'dialog', text: r.name }),
                note ? el('span', { class: 'dv-tag', text: note }) : null
              ]),
              el('td', { text: String(r.age) }),
              el('td', { class: 'dv-pair' }, [rating(r.from.ovr, 'Overall before'), el('span', { class: 'dv-arrow', 'aria-hidden': 'true', text: '→' }), rating(r.to.ovr, 'Overall now')]),
              moveCell(r.delta),
              el('td', { class: 'dv-pair' }, [rating(r.from.pot, 'Potential before'), el('span', { class: 'dv-arrow', 'aria-hidden': 'true', text: '→' }), rating(r.to.pot, 'Potential now')]),
              moveCell(r.to.pot - r.from.pot),
              el('td', { class: 'is-text dv-changes', text: topChanges(r.changes, 3) || DASH })
            ]);
          }))
        ])
      ])
    ]);
  }

  /* --- profile ------------------------------------------------------------ */

  function profileSection(ctx) {
    var p = ctx.player;
    if (!DV() || !p || p.prospect || !ctx.save.development) return null;
    var hist = ctx.current ? DV().history(ctx.save, p.id) : [];
    var dv = ctx.current && p.development && p.development.seasonYear === ctx.save.calendar.seasonYear - 1 ? p.development : null;
    if (!dv && hist.length < 2) return null;
    var teamAbbr = function (id) { var t = ctx.teamById && ctx.teamById[id]; return t ? t.abbreviation : id ? DASH : 'FA'; };
    var nodes = [el('h3', { class: 'hd-eyebrow pp-section-title', id: 'pp-dev-title', text: 'Development' })];
    if (dv) {
      var d = dv.to.ovr - dv.from.ovr, note = noteOf(dv);
      nodes.push(el('p', { class: 'dv-last' }, [
        el('span', { text: 'Last offseason: overall ' }),
        rating(dv.from.ovr, 'Overall before'), el('span', { text: ' → ' }), rating(dv.to.ovr, 'Overall now'),
        el('span', { class: 'dv-move' + (d > 0 ? ' is-up' : d < 0 ? ' is-down' : ''), text: ' (' + signed(d) + ')' }),
        el('span', { text: ' · potential ' + dv.from.pot + ' → ' + dv.to.pot }),
        note ? el('span', { class: 'dv-tag', text: note }) : null
      ]));
      var ch = topChanges(dv.changes, 5);
      if (ch) nodes.push(el('p', { class: 'dv-changes-line', text: ch }));
    }
    if (hist.length >= 2) {
      nodes.push(el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'Rating history (scrolls sideways)' }, [
        el('table', { class: 'cs-table dv-history' }, [
          el('thead', null, [el('tr', null, [['Season', 'is-text'], ['Age'], ['Team', 'is-text'], ['OVR'], ['POT'], ['±']].map(function (h) {
            return el('th', { scope: 'col', class: 'cs-th' + (h[1] ? ' ' + h[1] : ''), text: h[0] });
          }))]),
          el('tbody', null, hist.slice().reverse().map(function (h, i, arr) {
            var prev = arr[i + 1];
            return el('tr', { class: 'cs-row' + (h.point === 'now' ? ' is-current' : '') }, [
              el('td', { class: 'is-text', text: h.point === 'now' ? 'Now' : window.HDSeason.label(h.seasonYear) + ' (end)' }),
              el('td', { text: typeof h.age === 'number' ? String(h.age) : DASH }),
              el('td', { class: 'is-text', text: teamAbbr(h.teamId) }),
              el('td', null, [rating(h.ovr, 'Overall')]),
              el('td', null, [rating(h.pot, 'Potential')]),
              prev ? moveCell(h.ovr - prev.ovr) : el('td', { text: DASH })
            ]);
          }))
        ])
      ]));
    }
    return el('section', { class: 'pp-section pp-development', 'aria-labelledby': 'pp-dev-title' }, nodes);
  }

  window.HDDevelopmentUI = { rosterPanel: rosterPanel, profileSection: profileSection };
})();
