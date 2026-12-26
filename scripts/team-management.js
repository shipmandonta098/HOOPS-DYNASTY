/* ==========================================================================
   HOOPS DYNASTY — in-game Team Management section (game shell → Team Management)
   The setup team editor (scripts/league-editor.js, manage mode) for the
   active dynasty: pick any team in the league and edit it. Saving goes
   through HDDynasty.updateTeam, which owns validation and timing:
   - anytime: team name, abbreviation, arena name and capacity, logos, colors;
   - between seasons only (before the current season's first game): city
     (rename or relocation), population and division.

   Commissioner Mode (scripts/commissioner-ui.js): the locked fields stay editable and are held
   for next season (HDCommissioner.saveTeam), and a commissioner panel for the open team sits
   under the editor (finances and fans, chemistry, owner, head coach, general manager).

   HDTeamManagement.render(container, save, ctx)
     ctx.replaceSave(save)   adopt the saved copy in the shell
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function D() { return window.HDDynasty; }

  // Which team is open; resets when a different dynasty opens.
  var view = { saveId: null, teamId: null };

  function render(container, save, ctx) {
    if (view.saveId !== save.id || !save.teams.some(function (t) { return t.id === view.teamId; })) {
      view = { saveId: save.id, teamId: save.userTeamId };
    }
    var current = save;

    container.appendChild(el('header', { class: 'gs-section-head' }, [
      el('p', { class: 'hd-eyebrow', text: save.league.name + ' · ' + save.calendar.seasonLabel }),
      el('h1', { class: 'gs-section-title', tabindex: '-1', text: 'Team Management' }),
      el('p', { class: 'gs-section-sub', text: 'Edit any team in the league: identity, market and arena, logos and colors.' })
    ]));
    var host = el('div', { class: 'le-manage' });
    container.appendChild(host);
    var panelHost = el('div', { class: 'cm-tp-host' }), cmMsg = el('p', { class: 'cm-tp-msg', role: 'status', 'aria-live': 'polite' });
    container.appendChild(panelHost);
    function CMU() { return window.HDCommissionerUI; }
    function cm() { return !!(CMU() && window.HDCommissioner && window.HDCommissioner.enabled(current)); }
    function adopt(copy) { return window.HDSaves.update(copy).then(function () { current = copy; ctx.replaceSave(copy); }); }
    function drawPanel() {
      panelHost.textContent = '';
      if (!cm()) return;
      var panel = CMU().teamPanel(current, view.teamId, function (copy) { return adopt(copy).then(drawPanel); }, function (t) { cmMsg.textContent = t || ''; });
      panelHost.appendChild(cmMsg);
      if (panel) panelHost.appendChild(panel);
    }

    var editor = window.HDLeagueEditor.manage({
      container: host,
      scroller: function () { return document.querySelector('.gs-main'); },
      userTeamId: save.userTeamId,
      onSave: function (team) {
        if (cm()) {
          view.teamId = team.id;
          return CMU().saveTeam(current, team, adopt).then(function (r) {
            if (r.cancelled) return { ok: false, errors: {} };
            if (!r.ok) return { ok: false, errors: r.errors };
            var nm = current.teams.filter(function (t) { return t.id === team.id; })[0].fullName;
            drawPanel();
            return { ok: true, teams: D().editableTeams(current),
              message: r.planned ? 'Saved. Held for next season: ' + r.entry.text.replace(/^Commissioner scheduled /, '').replace(/\.$/, '') + '.'
                : !r.changed.length ? 'No changes to save.' : 'The ' + nm + ' were saved.' + (r.regenerated ? ' This season’s schedule was rebuilt for the new market and alignment.' : '') };
          });
        }
        var copy = window.HDDynasty.editableCopy(current);
        var res = D().updateTeam(copy, team);
        view.teamId = team.id;
        if (!res.ok) return { ok: false, errors: res.errors };
        var name = copy.teams.filter(function (t) { return t.id === team.id; })[0].fullName;
        if (!res.changed.length) return { ok: true, teams: D().editableTeams(current), message: 'No changes to save.' };
        return window.HDSaves.update(copy).then(function () {
          current = copy;
          ctx.replaceSave(copy);
          return {
            ok: true,
            teams: D().editableTeams(copy),
            message: 'The ' + name + ' were saved.' + (res.regenerated ? ' This season’s schedule was rebuilt for the new market and alignment.' : '')
          };
        });
      }
    });
    editor.open(D().editableTeams(save), view.teamId, cm() ? {} : D().teamEditLocks(save));
    host.addEventListener('change', function (e) {
      if (e.target.hasAttribute('data-le-switch')) { view.teamId = e.target.value; cmMsg.textContent = ''; drawPanel(); }
    });
    drawPanel();
  }

  window.HDTeamManagement = { render: render };
})();
