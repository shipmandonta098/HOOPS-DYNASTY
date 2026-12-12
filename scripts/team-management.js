/* ==========================================================================
   HOOPS DYNASTY — in-game Team Management section (game shell → Team Management)
   The setup team editor (scripts/league-editor.js, manage mode) for the
   active dynasty: pick any team in the league and edit it. Saving goes
   through HDDynasty.updateTeam, which owns validation and timing:
   - anytime: team name, abbreviation, arena name and capacity, logos, colors;
   - between seasons only (before the current season's first game): city
     (rename or relocation), population and division.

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

    var editor = window.HDLeagueEditor.manage({
      container: host,
      scroller: function () { return document.querySelector('.gs-main'); },
      userTeamId: save.userTeamId,
      onSave: function (team) {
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
    editor.open(D().editableTeams(save), view.teamId, D().teamEditLocks(save));
    host.addEventListener('change', function (e) {
      if (e.target.hasAttribute('data-le-switch')) view.teamId = e.target.value;
    });
  }

  window.HDTeamManagement = { render: render };
})();
