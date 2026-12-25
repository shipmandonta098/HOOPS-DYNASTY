/* ==========================================================================
   HOOPS DYNASTY — memorial notification (rendering only; scripts/deaths.js)

   HDMemorialUI.show(save) -> Promise<ids shown | null>: one quiet dialog for
   the significant deaths the user hasn't been shown (HDDeaths.pendingNotice):
   each person's name, role, age and the date, plus the memorial plans on
   record (tributes, interim coach, ownership succession). Shown once: the
   shell marks the ids seen (HDDeaths.markSeen). No circumstances, no images.
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function X() { return window.HDDeaths; }
  function Sn() { return window.HDSeason; }
  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }

  function roleText(save, e) {
    var t = teamOf(save, e.teamId);
    if (e.kind === 'player') return e.onRoster && t ? t.fullName + ' ' + e.role : 'Free agent';
    if (e.kind === 'retired') return 'Former player';
    if (e.kind === 'coach') return (t ? t.fullName + ' ' : '') + (e.role || 'coach');
    return (t ? t.fullName + ' ' : '') + 'owner';
  }
  function plans(save, e) {
    var out = [];
    e.tributes.forEach(function (tr) { var t = teamOf(save, tr.teamId); if (t) out.push('The ' + t.fullName + ' will hold a tribute and a moment of silence at their next home game.'); });
    var interim = e.coach && e.coach.interimId && save.coaches && save.coaches.items[e.coach.interimId];
    if (interim && e.coach.head) out.push(window.HDCoaches.fullName(interim) + ' is the interim head coach' + (e.coach.teamId === save.userTeamId ? '; you can name a permanent head coach from the coaching staff.' : '.'));
    if (e.kind === 'owner' && e.successorName) out.push(e.successorName + ' succeeds ' + e.name + ' as principal owner.');
    return out;
  }

  function show(save) {
    var list = X() ? X().pendingNotice(save) : [];
    if (!list.length) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var ok = el('button', { class: 'hd-btn is-primary', value: 'ok', text: 'Continue' });
      var d = el('dialog', { class: 'hd-dialog mem-dialog', 'aria-labelledby': 'mem-title' }, [
        el('form', { method: 'dialog' }, [
          el('p', { class: 'hd-eyebrow', text: 'In Memoriam' }),
          el('h2', { class: 'mem-title', id: 'mem-title', text: list.length === 1 ? list[0].name : 'The league mourns' }),
          el('div', { class: 'mem-list' }, list.map(function (e) {
            return el('section', { class: 'mem-person' }, [
              list.length > 1 ? el('h3', { class: 'mem-name', text: e.name }) : null,
              el('p', { class: 'mem-meta', text: roleText(save, e) + (e.age != null ? ' · Age ' + e.age : '') + ' · ' + Sn().formatDate(e.date, 'long') }),
              el('ul', { class: 'mem-plans' }, plans(save, e).map(function (t) { return el('li', { text: t }); }))
            ]);
          })),
          el('div', { class: 'hd-dialog-actions' }, [ok])
        ])
      ]);
      document.body.appendChild(d);
      d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); resolve(list.map(function (e) { return e.id; })); });
      d.showModal();
      ok.focus();
    });
  }

  window.HDMemorialUI = { show: show };
})();
