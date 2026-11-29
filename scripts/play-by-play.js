/* ==========================================================================
   HOOPS DYNASTY — play-by-play text
   Turns structured engine events into feed lines. Text is derived, never
   stored: the same events render live and in historical games.
     HDPlayByPlay.describe(e, ctx) -> { text, scoring, team }
       ctx.name(key) -> player short name, ctx.team(t) -> { abbr, name }
     HDPlayByPlay.categories(e)   -> filter categories
     HDPlayByPlay.clock(tenths)   -> "7:42" / "24.6"
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDPlayByPlay = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FILTERS = [['all', 'All Plays'], ['scoring', 'Scoring Plays'], ['missed', 'Missed Shots'], ['rebounds', 'Rebounds'], ['assists', 'Assists'],
    ['defensive', 'Steals & Blocks'], ['turnovers', 'Turnovers'], ['fouls', 'Fouls'], ['subs', 'Substitutions'], ['timeouts', 'Timeouts']];

  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function periodName(p, regPeriods) {
    regPeriods = regPeriods || 4;
    if (p <= regPeriods) return ordinal(p) + ' Quarter';
    var ot = p - regPeriods;
    return ot === 1 ? 'Overtime' : ordinal(ot) + ' Overtime';
  }
  function periodShort(p, regPeriods) {
    regPeriods = regPeriods || 4;
    if (p <= regPeriods) return 'Q' + p;
    var ot = p - regPeriods;
    return ot === 1 ? 'OT' : ot + 'OT';
  }
  function clock(tenths) {
    var t = Math.max(0, Math.round(tenths || 0));
    if (t < 600) return (Math.floor(t / 10)) + '.' + (t % 10);
    var sec = Math.floor(t / 10), m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function categories(e) {
    switch (e.t) {
      case 'shot': return (e.r ? ['scoring'] : ['missed']).concat(e.r && e.p2 ? ['assists'] : []);
      case 'ft': return e.r ? ['scoring'] : ['missed'];
      case 'reb': case 'teamReb': return ['rebounds'];
      case 'steal': case 'block': return ['defensive'];
      case 'tov': return ['turnovers'];
      case 'foul': case 'foulOut': case 'shotFouled': return ['fouls'];
      case 'sub': return ['subs'];
      case 'timeout': return ['timeouts'];
      default: return [];
    }
  }
  function isScoring(e) { return (e.t === 'shot' || e.t === 'ft') && e.r === 1; }

  function shotText(e) {
    var dist = e.z === 'rim' && e.d <= 2 ? '' : e.d + '-foot ';
    return dist + e.st;
  }

  function describe(e, ctx) {
    var n = function (k) { return k ? ctx.name(k) : ''; };
    var team = function (t) { var x = ctx.team(t); return x ? x.name : ''; };
    var reg = ctx.regPeriods || 4;
    var text;
    switch (e.t) {
      case 'gameStart': text = 'Opening tip.'; break;
      case 'periodStart': case 'otStart': text = 'Start of the ' + periodName(e.p, reg) + '.'; break;
      case 'jumpBall': text = 'Jump ball: ' + n(e.p1) + ' vs. ' + n(e.p2) + (e.k ? ' — ' + n(e.k) + ' gains possession.' : '.'); break;
      case 'shot':
        if (e.r) {
          text = n(e.p1) + ' makes ' + shotText(e) + ' (' + e.v + ' PTS)' + (e.p2 ? ' — assist ' + n(e.p2) + ' (' + e.v2 + ' AST)' : '') + (e.k === 'and-one' ? '. And one!' : '.');
          if (e.c === 0) text = text.replace(/\.$/, '') + ' — at the buzzer!';
        } else text = n(e.p1) + ' misses ' + shotText(e) + (e.k === 'blocked' ? ' (blocked).' : '.');
        break;
      case 'shotFouled': text = n(e.p1) + ' is fouled on a ' + shotText(e) + '.'; break;
      case 'ft':
        var parts = String(e.k || '1/1').split(' ');
        var nm = parts[0].split('/');
        text = n(e.p1) + (e.r ? ' makes' : ' misses') + ' free throw ' + nm[0] + ' of ' + nm[1] + (parts[1] === 'and-one' ? ' (and-one)' : '') + (e.r ? ' (' + e.v + ' PTS).' : '.');
        break;
      case 'reb': text = n(e.p1) + ' ' + e.k + ' rebound (' + e.v + ' REB).'; break;
      case 'teamReb': text = team(e.tm) + ' team rebound.'; break;
      case 'tov':
        if (!e.p1) text = team(e.tm) + ': ' + e.k + ' (team turnover).';
        else text = n(e.p1) + ' ' + e.k + ' turnover (' + e.v + ' TO).';
        break;
      case 'steal': text = n(e.p1) + ' steal (' + e.v + ' STL).'; break;
      case 'block': text = n(e.p1) + ' block (' + e.v + ' BLK).'; break;
      case 'foul':
        text = n(e.p1) + ' ' + (e.k === 'loose ball' ? 'loose ball' : e.k) + ' foul' + (e.p2 && e.k !== 'offensive' ? ' on ' + n(e.p2) : '') +
          ' (' + e.v + ' PF' + (e.k !== 'offensive' && e.k !== 'technical' ? ', team fouls ' + e.v2 : '') + ').';
        break;
      case 'foulOut': text = n(e.p1) + ' has fouled out (' + e.v + ' PF).'; break;
      case 'sub': text = 'Substitution: ' + n(e.p1) + ' in for ' + n(e.p2) + '.'; break;
      case 'timeout': text = team(e.tm) + ' timeout (' + e.v + ' remaining).'; break;
      case 'periodEnd':
        text = e.p >= reg && e.a === e.h ? 'End of ' + (e.p === reg ? 'Regulation' : 'the ' + periodName(e.p, reg)) + ' — tied at ' + e.a + '.' : 'End of the ' + periodName(e.p, reg) + '.';
        break;
      case 'gameEnd': text = 'Final' + (e.k ? '/' + e.k : '') + '.'; break;
      default: text = e.t;
    }
    return { text: text, scoring: isScoring(e), team: e.tm };
  }

  return { FILTERS: FILTERS, describe: describe, categories: categories, isScoring: isScoring, clock: clock, periodName: periodName, periodShort: periodShort, ordinal: ordinal };
});
