/* ==========================================================================
   HOOPS DYNASTY — retirement UI (scripts/retirement.js)
     HDRetirementUI.showReport(save) -> Promise (resolves when closed). The
       season's retirement report, shown once (the caller marks it seen):
       first a dedicated announcement for each prominent player (portrait,
       seasons, last franchise, recorded career totals, accomplishments), then
       the report table of everyone who retired. Your team's players are
       listed first.
     HDRetirementUI.tag(save, player) -> "Retiring After Season" pill or null.
     HDRetirementUI.statusLine(save, player) -> "Retired · date · age · team" or
       the farewell line, for the profile header; null otherwise.
   Text only from recorded data; a career that began before the dynasty says
   where its recorded numbers start. Styles: styles/retirement.css.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function RT() { return window.HDRetirement; }
  function Sn() { return window.HDSeason; }
  var DASH = '—';

  function num(n) { return typeof n === 'number' ? n.toLocaleString('en-US') : DASH; }
  function teamById(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function archived(save, id) { return (save.retiredPlayers || []).filter(function (p) { return p.id === id; })[0] || null; }
  function sinceText(row, save) {
    if (row.since == null) return 'No games on record in this league';
    return 'Recorded since ' + Sn().label(row.since) + (row.seasons > (row.recorded || 0) ? ' (earlier seasons predate the league’s records)' : '');
  }

  function tag(save, p) {
    if (!RT() || !p || !RT().isRetiring(save, p)) return null;
    return el('span', { class: 'rt-tag', title: 'Has announced this will be the final season', text: 'Retiring After Season' });
  }
  function statusLine(save, p) {
    if (!p) return null;
    var r = p.retirement;
    if (p.deceased) {
      // passed away (scripts/deaths.js): not a retirement, though the archive keeps the record
      var dx = [Sn().formatDate(p.deceased.date, 'long')];
      if (typeof p.deceased.age === 'number') dx.push('age ' + p.deceased.age);
      if (r && r.deceased) { if (r.teamName) dx.push('with the ' + r.teamName); }
      else if (p.retiredDate) dx.push('retired ' + Sn().formatDate(p.retiredDate, 'long') + (r && r.teamName ? ', last with the ' + r.teamName : ''));
      return el('p', { class: 'rt-status' }, [el('span', { class: 'rt-tag is-deceased', text: 'Deceased' }), el('span', { text: dx.join(' · ') })]);
    }
    if (p.retired) {
      var bits = ['Retired'];
      if (p.retiredDate) bits.push(Sn().formatDate(p.retiredDate, 'long'));
      if (r && typeof r.age === 'number') bits.push('age ' + r.age);
      if (r && r.teamName) bits.push('last with the ' + r.teamName);
      if (r && r.seasons) bits.push(r.seasons + (r.seasons === 1 ? ' professional season' : ' professional seasons'));
      return el('p', { class: 'rt-status' }, [el('span', { class: 'rt-tag is-retired', text: 'Retired' }), el('span', { text: bits.slice(1).join(' · ') })]);
    }
    var t = tag(save, p);
    return t ? el('p', { class: 'rt-status' }, [t, el('span', { text: 'Has announced the ' + Sn().label(save.calendar.seasonYear) + ' season will be the last.' })]) : null;
  }

  /* --- the report ---------------------------------------------------------- */

  function announcementPage(save, row, i, n) {
    var p = archived(save, row.id);
    var facts = [
      ['Most recent franchise', row.teamName || DASH],
      ['Retirement age', String(row.age)],
      ['Professional seasons', String(row.seasons)],
      ['Career games', num(row.g)],
      ['Points · rebounds · assists', num(row.pts) + ' · ' + num(row.trb) + ' · ' + num(row.ast)]
    ];
    return el('div', { class: 'rt-ann' }, [
      el('p', { class: 'hd-eyebrow rt-kicker', text: n > 1 ? 'Retirement announcement · ' + (i + 1) + ' of ' + n : 'Retirement announcement' }),
      el('div', { class: 'rt-ann-head' }, [
        p && p.portrait ? dom.portrait(p.portrait, { className: 'rt-portrait' }) : null,
        el('h2', { class: 'rt-ann-title', id: 'rt-title', text: row.name + ' announces retirement after ' + row.seasons + (row.seasons === 1 ? ' professional season.' : ' professional seasons.') })
      ]),
      el('dl', { class: 'rt-facts' }, facts.map(function (f) { return el('div', null, [el('dt', { text: f[0] }), el('dd', { text: f[1] })]); })),
      el('p', { class: 'rt-note', text: sinceText(row, save) + '.' }),
      row.accomplishments.length ? el('ul', { class: 'rt-acc' }, row.accomplishments.map(function (a) { return el('li', { text: a }); })) : null
    ]);
  }

  function reportPage(save, rep) {
    var mine = save.userTeamId;
    var rows = rep.rows.slice().sort(function (a, b) {
      return ((b.teamId === mine) - (a.teamId === mine)) || (b.prominent - a.prominent) || (b.ovr - a.ovr) || a.name.localeCompare(b.name);
    });
    var yours = rows.filter(function (r) { return r.teamId === mine; }).length;
    return el('div', { class: 'rt-report' }, [
      el('p', { class: 'hd-eyebrow rt-kicker', text: 'End of season' }),
      el('h2', { class: 'rt-ann-title', id: 'rt-title', text: 'Retirement Report · ' + Sn().label(rep.seasonYear) }),
      el('p', { class: 'rt-note', text: rows.length + (rows.length === 1 ? ' player retired' : ' players retired') + (yours ? ', ' + yours + ' from your team' : '') + '. Career numbers are the league’s recorded regular-season totals.' }),
      el('div', { class: 'cs-wrap rt-wrap', tabindex: '0', role: 'region', 'aria-label': 'Retirements (scrolls sideways)' }, [
        el('table', { class: 'cs-table rt-table' }, [
          el('thead', null, [el('tr', null, [['Player', 'is-text'], ['Age'], ['Last team', 'is-text'], ['Seasons'], ['G'], ['PTS'], ['REB'], ['AST'], ['Notes', 'is-text']].map(function (h) {
            return el('th', { scope: 'col', class: 'cs-th' + (h[1] ? ' ' + h[1] : ''), text: h[0] });
          }))]),
          el('tbody', null, rows.map(function (r) {
            var t = teamById(save, r.teamId);
            var notes = (r.announced ? ['Farewell season'] : []).concat(r.midseason ? ['Retired in season'] : [], r.accomplishments.slice(0, 2));
            return el('tr', { class: 'cs-row' + (r.teamId === mine ? ' is-current' : '') }, [
              el('th', { scope: 'row', class: 'is-text' }, [el('span', { text: r.name }), r.prominent ? el('span', { class: 'rt-star', title: 'Prominent career', text: ' ★' }) : null]),
              el('td', { text: String(r.age) }),
              el('td', { class: 'is-text', text: t ? t.abbreviation : r.teamName || DASH }),
              el('td', { text: String(r.seasons) }),
              el('td', { text: num(r.g) }), el('td', { text: num(r.pts) }), el('td', { text: num(r.trb) }), el('td', { text: num(r.ast) }),
              el('td', { class: 'is-text rt-notes', text: notes.join(' · ') || DASH })
            ]);
          }))
        ])
      ])
    ]);
  }

  function showReport(save) {
    var rep = RT() && RT().pendingReport(save);
    if (!rep) return Promise.resolve(false);
    var prominent = rep.rows.filter(function (r) { return r.prominent; })
      .sort(function (a, b) { return ((b.teamId === save.userTeamId) - (a.teamId === save.userTeamId)) || b.ovr - a.ovr; });
    var pages = prominent.map(function (r, i) { return function () { return announcementPage(save, r, i, prominent.length); }; });
    pages.push(function () { return reportPage(save, rep); });
    return new Promise(function (resolve) {
      var at = 0;
      var body = el('div', { class: 'rt-body' });
      var next = el('button', { class: 'hd-btn is-primary', type: 'button' });
      var close = el('button', { class: 'hd-btn', value: 'close', text: 'Dismiss' });
      var d = el('dialog', { class: 'hd-dialog rt-dialog', 'aria-labelledby': 'rt-title' }, [
        el('form', { method: 'dialog' }, [body, el('div', { class: 'hd-dialog-actions' }, [close, next])])
      ]);
      function draw() {
        body.textContent = '';
        body.appendChild(pages[at]());
        next.textContent = at < pages.length - 1 ? (at < prominent.length - 1 ? 'Next' : 'Retirement Report') : 'Continue';
        close.hidden = at === pages.length - 1;
        d.scrollTop = 0;
        next.focus();
      }
      next.addEventListener('click', function () { if (at < pages.length - 1) { at++; draw(); } else d.close('ok'); });
      document.body.appendChild(d);
      d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); resolve(true); });
      d.showModal();
      draw();
    });
  }

  window.HDRetirementUI = { showReport: showReport, tag: tag, statusLine: statusLine };
})();
