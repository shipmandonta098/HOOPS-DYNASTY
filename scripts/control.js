/* ==========================================================================
   HOOPS DYNASTY — team control (model: no DOM, no dependencies)

   Who makes a franchise's decisions today. Every automation branch that
   used to skip "the user's team" asks this module instead:

     mode(save, teamId) -> 'human' | 'ai' | 'frozen'
       'human'   the team the user is managing (save.userTeamId), unless its
                 management is delegated to the AI
       'ai'      run by its CPU GM, like every other team; this includes the
                 user's own team while it's delegated
       'frozen'  another franchise the user controls (Commissioner Mode,
                 multiple franchises) while they manage a different one: its
                 GM makes no roster moves at all (no trades, signings,
                 releases, re-signings, claims, matched offer sheets, team
                 options declined); the team stays playable (lineups repaired,
                 draft picks made, a roster below the floor filled with minimum
                 deals) and is otherwise exactly as the user left it (ticket
                 price, budgets)

   STORE  save.commissioner.control = { teams: [teamId] (the controlled
          franchises, the active one included), delegated: teamId | null,
          since: date | null, stash: { teamId: { office, block, untouchable } } }
   (owned by HDCommissioner). Both powers work only while Commissioner Mode is
   on: with the mode off, or no store, the user's team is 'human' and every
   other team 'ai', exactly as before. A list that no longer contains the
   user's team (a GM Office job change outside Commissioner Mode) is stale
   and ignored, and so is a delegation of a team the user no longer runs.

   API  mode, human, ai, held, frozen, delegated, controlled, store
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDControl = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function store(save) {
    var c = save && save.commissioner;
    return c && c.enabled && c.control && typeof c.control === 'object' ? c.control : null;
  }
  function list(save) {
    var s = store(save), t = s && Array.isArray(s.teams) ? s.teams : null;
    return t && t.indexOf(save.userTeamId) !== -1 ? t : null;
  }
  function delegated(save) {
    var s = store(save);
    return !!(s && s.delegated && save.userTeamId && s.delegated === save.userTeamId);
  }
  function mode(save, teamId) {
    if (!teamId || !save) return 'ai';
    if (teamId === save.userTeamId) return delegated(save) ? 'ai' : 'human';
    var t = list(save);
    return t && t.indexOf(teamId) !== -1 ? 'frozen' : 'ai';
  }
  /** The franchises the user controls, the active one first. */
  function controlled(save) {
    var t = list(save), u = save && save.userTeamId;
    if (!u) return [];
    return [u].concat(t ? t.filter(function (id) { return id !== u; }) : []);
  }

  return {
    store: store, mode: mode, delegated: delegated, controlled: controlled,
    human: function (save, teamId) { return mode(save, teamId) === 'human'; },
    ai: function (save, teamId) { return mode(save, teamId) === 'ai'; },
    frozen: function (save, teamId) { return mode(save, teamId) === 'frozen'; },
    /** true = no CPU GM decides this team's roster (the user's, or a frozen one) */
    held: function (save, teamId) { return mode(save, teamId) !== 'ai'; }
  };
});
