/* ==========================================================================
   HOOPS DYNASTY — news events (the News Feed's stories; model, no DOM)
   Turns finished gameplay into League News stories (scripts/news.js, type
   'story'). Every story comes from a stored record — the engine's events and
   box score, the schedule and standings, the postseason series, injuries,
   transactions and award races — and is written once, when the event
   happens. Event keys make every call idempotent: a reloaded save, a game
   processed twice or a day advanced again never adds a second story.

   Hooks (all optional; each system works without this module):
     beforeGame(save, rec)                HDGameSim.finish, before game highs update
     afterGame(save, g, rec, st, pre)     HDGameSim.finish: clutch plays, performances,
                                          career highs / milestones, league records,
                                          comebacks, playoff series and championships
     afterDay(save, date)                 once a date's games are final (and after each
                                          Advance Day): clinches (top seed, first-round bye, berth,
                                          play-in) and eliminations by seeding pool, the play-in,
                                          first-round byes, reseeded rounds,
                                          first-round matchups, streaks, winning seasons,
                                          franchise win records
     deadlineNews(save, date)             HDGameSim.advanceDay, daily: the trade deadline is a
                                          week away / tomorrow / has passed (none without one)
     injury(save, p, inj) / recovered(save, p, inj, date)   scripts/injuries.js
     transaction(save, tx, describe)      scripts/transactions.js (completed moves only)
     awardRace(save, Y, award, before, after, date)          scripts/awards.js update
     (official award winners: scripts/awards.js finalize, 'season-award' template in news.js)

   Significance thresholds live in CONFIG. Nothing here invents quotes,
   rumours, reasons, diagnoses or statistics. Draft stories (class revealed,
   Big Board risers, mock updates, the lottery, picks, the recap) are written
   by scripts/draft.js through story(); undrafted rookie signings here.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      News: require('./news.js'), Season: require('./season.js'), Standings: require('./standings.js'), Schedule: require('./schedule.js'),
      Injuries: require('./injuries.js'), Log: require('./game-log.js'), Playoffs: require('./playoffs.js')
    } : { News: root.HDNews, Season: root.HDSeason, Standings: root.HDStandings, Schedule: root.HDSchedule, Injuries: root.HDInjuries, Log: root.HDGameLog, Playoffs: root.HDPlayoffs };
  });
  if (node) module.exports = api;
  else root.HDNewsEvents = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var CONFIG = {
    // player performances (one story per player and game: the most significant)
    points: 40, pointsUser: 35, pointsMajor: 50, pointsHistoric: 60,
    rebounds: 20, assists: 16, blocks: 8, steals: 7, twentyTwenty: true,
    careerHigh: { pts: 30, trb: 15, ast: 12 },  // only notable nights can be a career-high story
    careerMinGames: 30,                         // prior recorded games before a career high counts
    milestones: { pts: [10000, 15000, 20000, 25000, 30000, 35000, 40000], trb: [5000, 10000, 15000], ast: [5000, 7500, 10000] },
    // clutch plays (final period unless noted; seconds left on the game clock)
    clutchWindow: 24, clutchStandard: 5, buzzer: 1.0, defenseWindow: 10,
    fourthQuarter: 18, fourthQuarterStandard: 22, overtime: 10, overtimeStandard: 15,
    // team milestones
    winStreaks: [8, 10, 12, 15, 20, 25, 30], loseStreaks: [10, 15, 20, 25], comeback: 20, comebackMajor: 28,
    // injuries: days out
    injuryMajor: 28, injuryStandard: 10,
    // players by league rank (overall): stars, notable players
    starRank: 15, notableRank: 80,
    raceGapDays: 10                              // at most one award-race story per award in this many days
  };
  var SYSTEMS = { draft: true };                 // draft stories come from scripts/draft.js (story())

  /* --- helpers --------------------------------------------------------------- */

  function D() { return deps(); }
  function team(save, id) { for (var i = 0; i < save.teams.length; i++) if (save.teams[i].id === id) return save.teams[i]; return null; }
  function playerOf(save, id) {
    var lists = [save.players || [], save.freeAgents || [], save.retiredPlayers || []];
    for (var l = 0; l < lists.length; l++) for (var i = 0; i < lists[l].length; i++) if (lists[l][i].id === id) return lists[l][i];
    return null;
  }
  function full(p) {
    if (!p) return 'A player';
    var parts = p.nameOrder === 'surname-first' ? [p.lastName, p.firstName] : [p.firstName, p.lastName];
    if (p.suffix) parts.push(p.suffix);
    return parts.join(' ');
  }
  function last(p) { return p ? p.lastName : 'A player'; }
  // Headline short name: the nickname ("Borealis"), or the full name when two teams share it
  function city(save, id) {
    var t = team(save, id);
    if (!t) return 'A team';
    var twin = save.teams.some(function (o) { return o.id !== id && o.name === t.name; });
    return twin || !t.name ? t.fullName : t.name;
  }
  function poss(name) { return name + (/s$/.test(name) ? '’' : '’s'); }
  function fullName(save, id) { var t = team(save, id); return t ? t.fullName : 'a team'; }
  function money(v) { return v >= 1e6 ? '$' + (Math.round(v / 1e5) / 10) + ' million' : '$' + Math.round(v / 1000) + ',000'; }
  var WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  function word(n) { return WORDS[n] || String(n); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function ord(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  function d1(v) { return (Math.round(v * 10) / 10).toFixed(1); }
  // the person's own pronouns (scripts/personnel.js; they/them when none is on record)
  function Pers() { return typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js'); }  // eslint-disable-line no-undef
  function his(p) { return Pers().pronoun(p, 'possessive'); }
  function he(p) { return Pers().pronoun(p, 'subject'); }
  function is(p) { return Pers().verb(p, 'is', 'are'); }
  function was(p) { return Pers().verb(p, 'was', 'were'); }

  function publish(save, key, s, opts) {
    opts = opts || {};
    var N = D().News;
    if (!N || !save.news) return null;
    return N.record(save, { type: 'story', key: key, date: opts.date || save.calendar.currentDate, seasonYear: opts.seasonYear,
      importance: s.importance, data: s });
  }

  // League rank by overall (rostered and free agents), cached per save and date
  var RANKS = typeof WeakMap === 'function' ? new WeakMap() : null;
  function rank(save, pid) {
    var c = RANKS && RANKS.get(save);
    var stamp = save.calendar.currentDate + '|' + (save.players || []).length;
    if (!c || c.stamp !== stamp) {
      var all = (save.players || []).concat(save.freeAgents || []).slice().sort(function (a, b) { return b.overall - a.overall || (a.id < b.id ? -1 : 1); });
      c = { stamp: stamp, r: {} };
      all.forEach(function (p, i) { c.r[p.id] = i + 1; });
      if (RANKS) RANKS.set(save, c);
    }
    return c.r[pid] || 9999;
  }
  function teamRank(save, p) {
    if (!p || !p.teamId) return 99;
    var mates = (save.players || []).filter(function (q) { return q.teamId === p.teamId; }).sort(function (a, b) { return b.overall - a.overall || (a.id < b.id ? -1 : 1); });
    return mates.indexOf(p) + 1 || 99;
  }
  function star(save, pid) { return rank(save, pid) <= CONFIG.starRank; }
  function notable(save, pid) { return rank(save, pid) <= CONFIG.notableRank; }
  function isUser(save, ids) { return (ids || []).indexOf(save.userTeamId) !== -1; }

  // Season averages from the season totals (scripts/stats.js); null without games
  function seasonLine(save, pid) {
    var s = save.stats && save.stats.season && save.stats.season.players && save.stats.season.players[pid];
    if (!s || !s.gp) return null;
    return 'averaging ' + d1(s.pts / s.gp) + ' points, ' + d1(s.reb / s.gp) + ' rebounds and ' + d1(s.ast / s.gp) + ' assists in ' + plural(s.gp, 'game') + ' this season';
  }
  // A whole career in the league's records: debuted after the league began (or no debut yet)
  function fullHistory(save, p) {
    if (!p) return false;
    if (!p.debut) return true;
    var founded = D().Season.phaseStartDate(save.calendar.startYear, 'preseason');
    return D().Season.compareDates(p.debut.date, founded) >= 0;
  }
  function clock(tenths) {
    if (tenths <= 0) return '0.0 seconds';
    if (tenths < 600) { var s = tenths / 10; return (s % 1 ? s.toFixed(1) : String(s)) + (s === 1 ? ' second' : ' seconds'); }
    var sec = Math.round(tenths / 10);
    return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2);
  }
  var ORD_WORDS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
  function periodName(st, p) {
    var reg = st.rules ? st.rules.periods : 4;
    if (p <= reg) return 'the ' + (ORD_WORDS[p] || ord(p)) + ' quarter';
    return p - reg === 1 ? 'overtime' : (ORD_WORDS[p - reg] ? 'the ' + ORD_WORDS[p - reg] : 'the ' + ord(p - reg)) + ' overtime';
  }
  function score(a, b) { return Math.max(a, b) + '–' + Math.min(a, b); }

  /* --- games ---------------------------------------------------------------- */

  // Career / league bests before the game updates them (scripts/game-highs.js)
  var STATS = ['pts', 'trb', 'ast', 'stl', 'blk'];
  function beforeGame(save, rec) {
    var h = save.gameHighs, out = { players: {}, league: null, seasonsDone: save.calendar.seasonYear > save.calendar.startYear };
    if (!h || !h.players) return out;
    rec.teams.forEach(function (t) {
      t.players.forEach(function (row) {
        var pid = row[0], ph = h.players[pid] || {}, best = { g: 0 };
        STATS.forEach(function (k) { best[k] = null; });
        Object.keys(ph).forEach(function (k) {
          var comp = k.split('|')[1];
          if (comp !== 'regular' && comp !== 'playoffs') return;
          best.g += ph[k].g || 0;
          STATS.forEach(function (s) { var v = ph[k].h && ph[k].h[s] ? ph[k].h[s][0] : null; if (v != null && (best[s] == null || v > best[s])) best[s] = v; });
        });
        out.players[pid] = best;
      });
    });
    if (out.seasonsDone && h.leagues) {
      var lg = {};
      Object.keys(h.leagues).forEach(function (k) {
        var comp = k.split('|')[1];
        if (comp !== 'regular' && comp !== 'playoffs') return;
        var lead = h.leagues[k].lead || {};
        STATS.forEach(function (s) { if (lead[s] != null && (lg[s] == null || lead[s] > lg[s])) lg[s] = lead[s]; });
      });
      out.league = lg;
    }
    return out;
  }

  function lines(rec, t) {
    return D().Log.statLines(rec, t).map(function (l) {
      return { playerId: l.playerId, mp: l.mp, pts: 2 * l.fg + l.tp + l.ft, trb: l.orb + l.drb, ast: l.ast, stl: l.stl, blk: l.blk, fg: l.fg, fga: l.fga, tp: l.tp };
    });
  }
  function statText(l) {
    var parts = [plural(l.pts, 'point')];
    if (l.trb >= 5) parts.push(plural(l.trb, 'rebound'));
    if (l.ast >= 5) parts.push(plural(l.ast, 'assist'));
    if (l.stl >= 4) parts.push(plural(l.stl, 'steal'));
    if (l.blk >= 4) parts.push(plural(l.blk, 'block'));
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0];
  }
  var COMP_WORD = { regular: '', 'play-in': ' in the play-in tournament', playoffs: ' in the playoffs', finals: ' in the Finals' };

  function afterGame(save, g, rec, st, pre) {
    if (!g || g.phase === 'preseason' || !rec) return;
    var away = rec.score[0], home = rec.score[1], w = away > home ? 0 : 1, l = 1 - w;
    var ids = [g.awayId, g.homeId], ctx = {
      g: g, rec: rec, st: st, pre: pre || { players: {} }, w: w, wId: ids[w], lId: ids[l], ids: ids,
      final: score(away, home), lines: [lines(rec, 0), lines(rec, 1)], playoff: g.phase !== 'regular'
    };
    if (st && st.events) clutch(save, ctx);
    performances(save, ctx);
    if (st && st.extra) comeback(save, ctx);
    if (g.seriesId) series(save, ctx);
    // basketball families: siblings as opponents, parent and child in the same game (scripts/family.js)
    var Fam = typeof module === 'object' && module.exports ? require('./family.js') : (typeof self !== 'undefined' ? self.HDFamily : null);
    if (Fam && save.family && save.family.links.length) Fam.afterGame(save, g, rec, ctx.lines);
    // a player's first game back from maternity leave (scripts/maternity.js)
    var Mat = typeof module === 'object' && module.exports ? require('./maternity.js') : (typeof self !== 'undefined' ? self.HDMaternity : null);
    if (Mat && save.maternity && save.maternity.events.length) Mat.afterGame(save, g, ctx.lines);
  }

  /* clutch plays: from the engine's events (score after each event, period, clock) */
  function clutch(save, c) {
    var st = c.st, ev = st.events, reg = st.rules ? st.rules.periods : 4, lastP = st.period, w = c.w;
    function pid(e) { var k = String(e.p1 || '').split(':'), t = +k[0], i = +k[1]; var tm = st.teams[t]; return tm && tm.players[i] ? tm.players[i].id : null; }
    function margin(e, side) { return side === 0 ? e.a - e.h : e.h - e.a; }
    function scored(e) { return (e.t === 'shot' || e.t === 'ft') && e.r === 1 && e.pts > 0; }
    var picks = [];
    // the game-winner: the winner's last go-ahead score (it never trailed or was tied again)
    var gw = null;
    ev.forEach(function (e) { if (scored(e) && e.tm === w) { var after = margin(e, w); if (after > 0 && after - e.pts <= 0) gw = e; } });
    if (gw && gw.p === lastP && gw.c <= CONFIG.clutchWindow * 10) {
      var buzzer = gw.t === 'shot' && gw.c <= CONFIG.buzzer * 10;
      picks.push({ kind: buzzer ? 'buzzer' : gw.t === 'shot' ? 'winner' : 'winner-ft', e: gw, rank: buzzer ? 1 : gw.t === 'shot' ? 2 : 6,
        importance: buzzer ? 3 : gw.c <= CONFIG.clutchStandard * 10 ? 2 : 1 });
    }
    // a tying score at the end of a period that sent the game to overtime
    for (var p = reg; p < lastP; p++) {
      var lastScore = null;
      ev.forEach(function (e) { if (e.p === p && scored(e)) lastScore = e; });
      if (lastScore && lastScore.t === 'shot' && lastScore.a === lastScore.h && lastScore.c <= CONFIG.clutchWindow * 10) {
        picks.push({ kind: 'tie', e: lastScore, rank: 3, importance: lastScore.c <= CONFIG.clutchStandard * 10 ? 2 : 1 });
      }
    }
    // a late block or steal by the winner while protecting a one-possession lead
    for (var i = 0; i < ev.length; i++) {
      var e = ev[i];
      if (e.p !== lastP || e.c > CONFIG.defenseWindow * 10 || e.tm !== w) continue;
      if (e.t === 'block') {
        var shot = null;
        for (var j = i - 1; j >= 0 && j >= i - 3; j--) if (ev[j].t === 'shot' && ev[j].k === 'blocked') { shot = ev[j]; break; }
        var value = shot && /3|three|heave/.test(shot.z || '') ? 3 : 2, m = margin(e, w);
        if (shot && m >= 1 && m <= value) picks.push({ kind: 'block', e: e, rank: 4, importance: 2, value: value });
      } else if (e.t === 'steal') {
        var m2 = margin(e, w);
        if (m2 >= 1 && m2 <= 3) picks.push({ kind: 'steal', e: e, rank: 5, importance: 1 });
      }
    }
    // big fourth quarters and overtimes (points from scoring events)
    var q4 = {}, ot = {};
    ev.forEach(function (e) {
      if (!scored(e)) return;
      var id = pid(e);
      if (!id) return;
      if (e.p === reg) q4[id] = (q4[id] || 0) + e.pts;
      if (e.p > reg) ot[id] = (ot[id] || 0) + e.pts;
    });
    var bestQ = null;
    Object.keys(q4).forEach(function (id) {
      var need = sideOf(c, id) === w ? CONFIG.fourthQuarter : CONFIG.fourthQuarterStandard;
      if (q4[id] >= need && (!bestQ || q4[id] > q4[bestQ])) bestQ = id;
    });
    if (bestQ) picks.push({ kind: 'q4', id: bestQ, pts: q4[bestQ], rank: 7, importance: q4[bestQ] >= CONFIG.fourthQuarterStandard ? 2 : 1 });
    var bestO = null;
    Object.keys(ot).forEach(function (id) { if (ot[id] >= CONFIG.overtime && sideOf(c, id) === w && (!bestO || ot[id] > ot[bestO])) bestO = id; });
    if (bestO) picks.push({ kind: 'ot', id: bestO, pts: ot[bestO], rank: 8, importance: ot[bestO] >= CONFIG.overtimeStandard ? 2 : 1 });
    if (!picks.length) return;
    picks.sort(function (a, b) { return a.rank - b.rank; });
    var k = picks[0], id = k.id || pid(k.e), pl = playerOf(save, id);
    if (!pl) return;
    var side = sideOf(c, id), mine = c.ids[side], opp = c.ids[1 - side], won = side === w;
    var stat = lineOf(c, id), imp = Math.min(3, k.importance + (c.playoff ? 1 : 0));   // clutch plays are never Breaking
    var wc = COMP_WORD[c.g.phase] || '', res = (won ? 'The ' + city(save, mine) + ' won ' : 'The ' + city(save, opp) + ' won ') + c.final + (st.period > reg ? ' in ' + periodName(st, st.period) : '') + '.';
    var shotText = k.e && k.e.t === 'shot' ? (k.e.d > 3 ? k.e.d + '-foot ' : '') + (k.e.st || 'shot') : null;
    var before = k.e ? (side === 0 ? (k.e.a - (k.e.tm === side ? k.e.pts : 0)) + '–' + k.e.h : (k.e.h - (k.e.tm === side ? k.e.pts : 0)) + '–' + k.e.a) : null;
    var after = k.e ? (side === 0 ? k.e.a + '–' + k.e.h : k.e.h + '–' + k.e.a) : null;
    var h, b;
    if (k.kind === 'buzzer' || k.kind === 'winner') {
      var three = k.e.pts === 3;
      h = k.kind === 'buzzer'
        ? last(pl) + ' beats the buzzer as ' + city(save, mine) + ' edge ' + city(save, opp) + wc + '.'
        : last(pl) + ' sinks game-winning ' + (three ? 'three' : 'shot') + ' with ' + clock(k.e.c) + ' left' + (wc ? wc : ' against ' + city(save, opp)) + '.';
      b = full(pl) + ' hit a ' + shotText + ' with ' + clock(k.e.c) + ' left in ' + periodName(st, k.e.p) + ', turning a ' + before + ' deficit into a ' + after + ' ' + city(save, mine) + ' lead against the ' + fullName(save, opp) + '. ' + res;
    } else if (k.kind === 'winner-ft') {
      h = poss(last(pl)) + ' late free throws lift ' + city(save, mine) + ' past ' + city(save, opp) + wc + '.';
      b = full(pl) + ' made the go-ahead free throw with ' + clock(k.e.c) + ' left (' + before + ' to ' + after + '). ' + res;
    } else if (k.kind === 'tie') {
      h = last(pl) + ' forces overtime with ' + (k.e.d > 3 ? k.e.d + '-foot ' : '') + (k.e.pts === 3 ? 'three-pointer' : 'basket') + '.';
      b = poss(full(pl)) + ' ' + shotText + ' with ' + clock(k.e.c) + ' left in ' + periodName(st, k.e.p) + ' tied the game ' + after + ' against the ' + fullName(save, opp) + '. ' + res;
    } else if (k.kind === 'block') {
      h = poss(last(pl)) + ' last-second block seals ' + city(save, mine) + ' victory.';
      b = full(pl) + ' blocked a potential ' + (k.value === 3 ? 'game-tying three' : 'tying or go-ahead shot') + ' with ' + clock(k.e.c) + ' left, protecting a ' + after + ' lead over the ' + fullName(save, opp) + '. ' + res;
    } else if (k.kind === 'steal') {
      h = poss(last(pl)) + ' late steal secures ' + city(save, mine) + ' win over ' + city(save, opp) + '.';
      b = full(pl) + ' came up with a steal with ' + clock(k.e.c) + ' left and the ' + fullName(save, mine) + ' leading ' + after + '. ' + res;
    } else if (k.kind === 'q4') {
      h = last(pl) + ' scores ' + k.pts + ' in the fourth quarter ' + (won ? 'as ' + city(save, mine) + ' beat ' + city(save, opp) : 'in ' + city(save, mine) + ' loss to ' + city(save, opp)) + '.';
      b = full(pl) + ' scored ' + k.pts + ' of ' + his(pl) + ' points in the fourth quarter against the ' + fullName(save, opp) + '. ' + res;
    } else {
      h = last(pl) + ' scores ' + k.pts + ' in overtime to lift ' + city(save, mine) + ' past ' + city(save, opp) + '.';
      b = full(pl) + ' scored ' + k.pts + ' points in overtime against the ' + fullName(save, opp) + '. ' + res;
    }
    var det = [];
    if (stat) det.push(full(pl) + ': ' + statText(stat) + ' in ' + Math.round(stat.mp) + ' minutes.');
    if (k.e && k.e.t !== 'block' && k.e.t !== 'steal') det.push('Score before the play: ' + before + '; after: ' + after + ' (' + city(save, mine) + ' first).');
    det.push('Final: ' + city(save, c.ids[0]) + ' ' + c.rec.score[0] + ', ' + city(save, c.ids[1]) + ' ' + c.rec.score[1] + '.');
    publish(save, 'clutch:' + c.g.id, { category: 'clutch', importance: imp, headline: h, body: b, details: det,
      teamIds: [mine, opp], playerIds: [id], gameId: c.g.id }, { date: c.g.date, seasonYear: c.g.seasonYear });
  }
  function sideOf(c, pid) { return c.rec.teams[0].players.some(function (r) { return r[0] === pid; }) ? 0 : 1; }
  function lineOf(c, pid) { var s = sideOf(c, pid); return c.lines[s].filter(function (l) { return l.playerId === pid; })[0] || null; }

  /* player performances: big nights, triple-doubles, defense, career highs, records, milestones */
  function performances(save, c) {
    var Y = c.g.seasonYear;
    [0, 1].forEach(function (s) {
      var mine = c.ids[s], opp = c.ids[1 - s], won = s === c.w;
      c.lines[s].forEach(function (l) {
        if (!l.mp) return;
        var p = playerOf(save, l.playerId);
        if (!p) return;
        var res = ' in a ' + c.final + ' ' + city(save, mine) + (won ? ' win over the ' : ' loss to the ') + city(save, opp) + (COMP_WORD[c.g.phase] || '');
        var tens = ['pts', 'trb', 'ast', 'stl', 'blk'].filter(function (k) { return l[k] >= 10; }).length;
        var pre = c.pre.players[l.playerId] || null, lg = c.pre.league, story = null;
        // league record (since the league began; once a full season is on record)
        var recStat = lg ? ['pts', 'trb', 'ast', 'blk', 'stl'].filter(function (k) { return lg[k] != null && l[k] > lg[k] && l[k] >= 10; })[0] : null;
        var NAMES = { pts: 'points', trb: 'rebounds', ast: 'assists', blk: 'blocks', stl: 'steals' };
        if (recStat) {
          story = { importance: 4, category: 'record', headline: full(p) + ' sets league record with ' + l[recStat] + ' ' + NAMES[recStat] + '.',
            body: full(p) + ' recorded ' + l[recStat] + ' ' + NAMES[recStat] + res + ', the most in a game since the ' + save.league.name + ' began (previous best: ' + lg[recStat] + ').' };
        } else if (tens >= 4) {
          story = { importance: 4, category: 'performance', headline: full(p) + ' records a rare quadruple-double.', body: full(p) + ' finished with ' + statText(l) + res + '.' };
        } else if (l.pts >= CONFIG.pointsHistoric) {
          story = { importance: 4, category: 'performance', headline: last(p) + ' erupts for ' + l.pts + ' points' + (won ? ' in ' + city(save, mine) + ' victory' : ' against ' + city(save, opp)) + '.', body: full(p) + ' scored ' + l.pts + ' (' + l.fg + ' of ' + l.fga + ' from the field, ' + l.tp + ' threes)' + res + '.' };
        } else if (l.pts >= CONFIG.pointsMajor) {
          story = { importance: 3, category: 'performance', headline: last(p) + ' erupts for ' + l.pts + ' points' + (won ? ' in ' + city(save, mine) + ' victory' : ' against ' + city(save, opp)) + '.', body: full(p) + ' scored ' + l.pts + ' (' + l.fg + ' of ' + l.fga + ' from the field, ' + l.tp + ' threes)' + res + '.' };
        }
        // career high (a whole career in the records and a real sample)
        if (!story && pre && fullHistory(save, p) && pre.g >= CONFIG.careerMinGames) {
          var ch = ['pts', 'ast', 'trb'].filter(function (k) { return l[k] >= CONFIG.careerHigh[k] && pre[k] != null && l[k] > pre[k]; })[0];
          if (ch) story = { importance: 2, category: 'performance', headline: last(p) + ' records career-high ' + l[ch] + ' ' + NAMES[ch] + '.',
            body: full(p) + ' finished with ' + statText(l) + res + '. ' + cap(his(p)) + ' previous best was ' + pre[ch] + ' ' + NAMES[ch] + '.' };
        }
        if (!story && tens === 3) story = { importance: 2, category: 'performance', headline: full(p) + ' posts triple-double' + (won ? ' in ' + city(save, mine) + ' win.' : ' against ' + city(save, opp) + '.'), body: full(p) + ' finished with ' + statText(l) + res + '.' };
        if (!story && (l.pts >= CONFIG.points || (s === sideIdx(save, c) && l.pts >= CONFIG.pointsUser))) {
          story = { importance: l.pts >= CONFIG.points ? 2 : 1, category: 'performance', headline: last(p) + ' scores ' + l.pts + (won ? ' to lead ' + city(save, mine) + ' past ' + city(save, opp) : ' in ' + city(save, mine) + ' loss') + '.', body: full(p) + ' finished with ' + statText(l) + res + '.' };
        }
        if (!story && CONFIG.twentyTwenty && l.pts >= 20 && l.trb >= 20) story = { importance: 2, category: 'performance', headline: full(p) + ' posts ' + l.pts + '-point, ' + l.trb + '-rebound game.', body: full(p) + ' finished with ' + statText(l) + res + '.' };
        if (!story && (l.trb >= CONFIG.rebounds || l.ast >= CONFIG.assists)) {
          var k2 = l.trb >= CONFIG.rebounds ? 'trb' : 'ast';
          story = { importance: 2, category: 'performance', headline: full(p) + ' records ' + l[k2] + ' ' + NAMES[k2] + (won ? ' in ' + city(save, mine) + ' win.' : ' against ' + city(save, opp) + '.'), body: full(p) + ' finished with ' + statText(l) + res + '.' };
        }
        if (!story && (l.blk >= CONFIG.blocks || l.stl >= CONFIG.steals)) {
          var k3 = l.blk >= CONFIG.blocks ? 'blk' : 'stl';
          story = { importance: 2, category: 'performance', headline: full(p) + ' records ' + l[k3] + ' ' + NAMES[k3] + ' in dominant defensive night.', body: full(p) + ' finished with ' + statText(l) + res + '.' };
        }
        if (story) {
          story.teamIds = [mine, opp]; story.playerIds = [p.id]; story.gameId = c.g.id;
          story.details = [full(p) + ' (' + city(save, mine) + '): ' + statText(l) + ', ' + l.fg + '-' + l.fga + ' FG in ' + Math.round(l.mp) + ' minutes.'];
          var sl = seasonLine(save, p.id);
          if (sl) story.details.push(cap(he(p)) + ' ' + is(p) + ' ' + sl + '.');
          publish(save, 'perf:' + c.g.id + ':' + p.id, story, { date: c.g.date, seasonYear: Y });
        }
        milestone(save, c, p, l);
      });
    });
  }
  function sideIdx(save, c) { return c.ids[0] === save.userTeamId ? 0 : c.ids[1] === save.userTeamId ? 1 : -1; }

  // career totals crossing a milestone (regular season and playoffs, in the league's records)
  function milestone(save, c, p, l) {
    var list = save.careerStats && save.careerStats.players && save.careerStats.players[p.id];
    if (!list) return;
    var tot = { pts: 0, trb: 0, ast: 0 };
    list.forEach(function (s) { if (s.competition === 'regular' || s.competition === 'playoffs') { tot.pts += s.pts || 0; tot.trb += (s.orb || 0) + (s.drb || 0); tot.ast += s.ast || 0; } });
    var NAMES = { pts: 'points', trb: 'rebounds', ast: 'assists' };
    Object.keys(CONFIG.milestones).forEach(function (k) {
      var before = tot[k] - l[k];
      CONFIG.milestones[k].forEach(function (m) {
        if (before >= m || tot[k] < m) return;
        var where = fullHistory(save, p) ? ' career ' + NAMES[k] : ' ' + NAMES[k] + ' in the ' + save.league.name;
        publish(save, 'milestone:' + p.id + ':' + k + ':' + m, { category: 'milestone', importance: m >= CONFIG.milestones[k][1] ? 3 : 2,
          headline: full(p) + ' reaches ' + fmt(m) + where + '.',
          body: full(p) + ' passed ' + fmt(m) + where + ' against the ' + fullName(save, c.ids[1 - sideOf(c, p.id)]) + ' and now has ' + fmt(tot[k]) + '.' +
            (fullHistory(save, p) ? '' : ' Games before the league began aren’t in its records.'),
          teamIds: [c.ids[sideOf(c, p.id)]], playerIds: [p.id], gameId: c.g.id }, { date: c.g.date, seasonYear: c.g.seasonYear });
      });
    });
  }

  // a big deficit overcome (the loser's largest lead, from the engine's game totals)
  function comeback(save, c) {
    var lg = c.st.extra.largest || [0, 0], deficit = lg[1 - c.w];
    if (!(deficit >= CONFIG.comeback)) return;
    var wId = c.wId, lId = c.lId;
    publish(save, 'comeback:' + c.g.id, { category: 'team-milestone', importance: Math.min(3, (deficit >= CONFIG.comebackMajor ? 3 : 2) + (c.playoff ? 1 : 0)),
      headline: city(save, wId) + ' erase ' + deficit + '-point deficit to defeat ' + city(save, lId) + '.',
      body: 'The ' + fullName(save, wId) + ' trailed the ' + fullName(save, lId) + ' by as many as ' + deficit + ' points and won ' + c.final + (COMP_WORD[c.g.phase] || '') + '.',
      teamIds: [wId, lId], playerIds: [], gameId: c.g.id }, { date: c.g.date, seasonYear: c.g.seasonYear });
  }

  /* playoff series: results, upsets, Game 7s, conference titles and the championship */
  function seasonRec(save, Y) { return save.schedule && save.schedule.seasons && save.schedule.seasons[Y]; }
  function PFmt() { return typeof HDPlayoffFormat !== 'undefined' ? HDPlayoffFormat : require('./playoff-format.js'); }
  function roundLabel(s, sr) {
    if (sr.round === 'play-in') return 'play-in';
    if (sr.round === 'finals') return 'Finals';
    var f = PFmt().ofSeason(s);
    return D().Playoffs.roundNames(f.rounds - 1, f.split)[sr.round - 1];
  }
  // places in a pool's bracket (Q): the play-in decides seeds Q−1 and Q
  function placesOf(s) {
    var f = PFmt().ofSeason(s);
    return Math.pow(2, f.split ? f.rounds - 1 : f.rounds) - (f.split ? f.byes / 2 : f.byes);
  }
  function series(save, c) {
    var s = seasonRec(save, c.g.seasonYear);
    var sr = s && (s.series || []).filter(function (x) { return x.id === c.g.seriesId; })[0];
    if (!sr || !sr.winnerId || lastFinal(s, sr) !== c.g.id) return;
    var win = sr.winnerId, lose = win === sr.topId ? sr.bottomId : sr.topId;
    var wSeed = win === sr.topId ? sr.topSeed : sr.bottomSeed, lSeed = win === sr.topId ? sr.bottomSeed : sr.topSeed;
    var games = sr.wins[win] + sr.wins[lose], label = roundLabel(s, sr), lw = sr.conference === 'league';
    var confName = sr.conference && !lw ? confLabel(save, s, sr.conference) : '';
    // a decisive last game of a long series (Game 7 of a best of 7, Game 9 of a best of 9)
    var seven = sr.needed >= 4 && games === sr.needed * 2 - 1, upset = wSeed && lSeed && wSeed - lSeed >= 3;
    var f = PFmt().ofSeason(s), R = f.rounds - 1;
    var Y = c.g.seasonYear, h, b, imp = 2, cat = 'playoffs';
    if (sr.round === 'play-in') {
      var Q = placesOf(s), id = sr.key || sr.id;
      var note = /PI78$/.test(id) ? ' and claim the ' + (Q - 1) + ' seed' : /PI8$/.test(id) ? ' and claim the ' + Q + ' seed' : '';
      h = city(save, win) + ' beat ' + city(save, lose) + ' in the play-in' + note + '.';
      b = 'The ' + fullName(save, win) + ' defeated the ' + fullName(save, lose) + ' ' + c.final + ' in the ' + (confName ? confName + ' ' : '') + 'play-in tournament (' + sr.name + ').' +
        (/PI910$/.test(id) ? ' The ' + fullName(save, lose) + ' are eliminated; the ' + fullName(save, win) + ' play for the ' + Q + ' seed.' : /PI78$/.test(id) ? ' The ' + fullName(save, lose) + ' get a second chance for the ' + Q + ' seed.' : ' The ' + fullName(save, lose) + ' are eliminated.');
      imp = isUser(save, [win, lose]) ? 2 : 1;
    } else if (sr.round === 'finals') {
      return championship(save, c, s, sr, win, lose, games);
    } else {
      // the last pool round sends its winner to the Finals: a conference title when split by conference
      var last = sr.round === R, conf = last && !lw;
      var next = last ? 'the Finals' : 'the ' + D().Playoffs.roundNames(R, f.split)[sr.round].toLowerCase();
      h = conf ? city(save, win) + ' win the ' + confName + ' title' + (seven ? ' in Game ' + games : '') + '.'
        : last ? city(save, win) + ' reach the Finals' + (seven ? ' with a Game ' + games + ' win over ' + city(save, lose) : ', eliminating ' + city(save, lose)) + '.'
        : seven ? city(save, win) + ' eliminate ' + city(save, lose) + ' in a ' + word(games) + '-game ' + label.toLowerCase() + ' series.'
        : upset ? (wSeed - lSeed >= 5 ? 'No. ' + wSeed + ' ' + city(save, win) + ' stun top-seeded ' + city(save, lose) : city(save, win) + ' upset ' + city(save, lose)) + ' in the ' + label.toLowerCase() + '.'
        : city(save, win) + ' eliminate ' + city(save, lose) + ' in ' + word(games) + ' games.';
      b = 'The ' + (wSeed ? 'No. ' + wSeed + ' ' : '') + fullName(save, win) + ' beat the ' + (lSeed ? 'No. ' + lSeed + ' ' : '') + fullName(save, lose) + ' ' + sr.wins[win] + '–' + sr.wins[lose] +
        ' in the ' + (confName ? confName + ' ' + label.replace(/^Conference /, '').toLowerCase() : label.toLowerCase()) + (seven ? ', winning Game ' + games + ' ' + c.final : ', clinching with a ' + c.final + ' win') + '.' +
        ' They advance to ' + next + (f.reseed && !last ? ' (matchups set by reseeding once the round is complete)' : '') + '; the ' + fullName(save, lose) + ' are eliminated.';
      imp = last || upset || seven ? 3 : 2;
    }
    publish(save, 'series:' + sr.id, { category: cat, importance: imp, headline: h, body: b, teamIds: [win, lose], playerIds: [], gameId: c.g.id,
      details: [label + ': ' + city(save, win) + ' ' + sr.wins[win] + ', ' + city(save, lose) + ' ' + sr.wins[lose] + '.'] }, { date: c.g.date, seasonYear: Y });
  }
  function lastFinal(s, sr) {
    var ids = sr.games.filter(function (id) { var g = s.games.filter(function (x) { return x.id === id; })[0]; return g && g.status === 'final'; });
    return ids[ids.length - 1];
  }
  function confLabel(save, s, id) {
    var t = D().Standings.compute(save, s.seasonYear), c = t && t.conferences.filter(function (x) { return x.id === id; })[0];
    return c ? c.name : 'conference';
  }
  function championship(save, c, s, sr, win, lose, games) {
    var N = D().News, Y = c.g.seasonYear;
    var titles = 0;
    Object.keys(save.schedule.seasons).forEach(function (k) { var x = save.schedule.seasons[k]; if (x.postseason && x.postseason.champion === win) titles++; });
    if (N) N.record(save, { type: 'championship', key: String(Y), date: c.g.date, seasonYear: Y, importance: 4, data: {
      teamId: win, seasonYear: Y, opponentId: lose,
      body: 'The ' + fullName(save, win) + ' beat the ' + fullName(save, lose) + ' ' + sr.wins[win] + '–' + sr.wins[lose] + ' in the Finals' + (games === sr.needed * 2 - 1 ? ', winning Game ' + games + ' ' + c.final : ', clinching with a ' + c.final + ' win') + '. ' +
        (titles > 1 ? 'It is the franchise’s ' + ord(titles) + ' championship in the ' + save.league.name + '.' : 'It is the franchise’s first championship in the ' + save.league.name + '.'),
      gameId: c.g.id } });
  }

  /* --- once per date: standings and the postseason --------------------------- */

  function afterDay(save, date) {
    var Y = save.calendar.seasonYear, s = seasonRec(save, Y);
    if (!s) return;
    var played = s.games.filter(function (g) { return g.date === date && g.status === 'final'; });
    // standings are only today's: a date with later results already in is history (reprocessing adds nothing)
    if (s.games.some(function (g) { return g.status === 'final' && g.date > date; })) return;
    if (played.some(function (g) { return g.phase === 'regular'; }) || save.calendar.phase !== 'regular-season') standingsNews(save, Y, date, played);
    if (s.postseason) postseasonNews(save, s, date);
    matchups(save, s, date);
  }
  /**
   * The bracket as HDSchedule builds it: the field (first-round byes advance without a game) once
   * every play-in is decided, and each reseeded round once its matchups exist. Only what has
   * happened; one story each (stable keys).
   */
  function postseasonNews(save, s, date) {
    var f = PFmt().ofSeason(s), Y = s.seasonYear, at = { date: date, seasonYear: Y }, sd = s.postseason.seeds || {}, Q = placesOf(s);
    var b = f.split ? f.byes / 2 : f.byes, names = D().Playoffs.roundNames(f.rounds - 1, f.split);
    Object.keys(sd).forEach(function (pool) {
      var where = pool === 'league' ? 'the league' : 'the ' + confLabel(save, s, pool);
      // one story for the pool's byes once the field is set (each team's clinch came earlier)
      if (b && sd[pool].length === Q && f.rounds > 1) {
        var ids = sd[pool].slice(0, b);
        publish(save, 'byes:' + Y + ':' + pool, { category: 'playoffs', importance: isUser(save, ids) ? 2 : 1, teamIds: ids, playerIds: [],
          headline: 'First-round byes set' + (pool === 'league' ? '' : ' in the ' + confLabel(save, s, pool)) + '.',
          body: ids.map(function (id, i) { return 'No. ' + (i + 1) + ' ' + fullName(save, id); }).join(', ').replace(/, ([^,]*)$/, ' and $1') +
            (ids.length > 1 ? ' skip' : ' skips') + ' the first round and advance' + (ids.length > 1 ? '' : 's') + ' to the ' + names[1].toLowerCase() + ', where ' + (ids.length > 1 ? 'they meet first-round winners.' : 'a first-round winner awaits.') }, at);
      }
      if (!f.reseed) return;
      for (var r = 2; r <= f.rounds - 1; r++) {
        var rs = (s.series || []).filter(function (x) { return x.conference === pool && x.round === r; });
        if (!rs.length) continue;
        var pairs = rs.slice().sort(function (x, y) { return x.topSeed - y.topSeed; }).map(function (x) { return 'No. ' + x.topSeed + ' ' + city(save, x.topId) + ' vs. No. ' + x.bottomSeed + ' ' + city(save, x.bottomId); });
        publish(save, 'reseed:' + Y + ':' + pool + ':' + r, { category: 'playoffs', importance: rs.some(function (x) { return isUser(save, [x.topId, x.bottomId]); }) ? 2 : 1,
          teamIds: rs.reduce(function (a, x) { return a.concat([x.topId, x.bottomId]); }, []), playerIds: [],
          headline: (pool === 'league' ? '' : confLabel(save, s, pool) + ' ') + names[r - 1] + ' set after reseeding.', body: 'The highest remaining seed meets the lowest: ' + pairs.join('; ') + '.' }, at);
      }
    });
  }
  /**
   * The trade deadline countdown (HDGameSim.advanceDay, every day): a week out, the day before,
   * and the day after it passes. The deadline is the season's stored one (HDSchedule.keyDates);
   * no stories when the league has none. One story per event (stable keys).
   */
  function deadlineNews(save, date) {
    var Sc = D().Schedule, Sn = D().Season, Y = save.calendar.seasonYear, s = seasonRec(save, Y);
    if (!s || !s.calendar || !Sc || !Sc.keyDates) return;
    var dl = Sc.keyDates(s).deadline;
    if (!dl) return;
    var days = Sn.daysBetween(date, dl), at = { date: date, seasonYear: Y }, when = Sn.formatDate(dl, 'medium');
    var base = { category: 'trade', importance: 2, teamIds: [], playerIds: [] };
    function story(extra) { var o = {}; Object.keys(base).forEach(function (k) { o[k] = base[k]; }); Object.keys(extra).forEach(function (k) { o[k] = extra[k]; }); return o; }
    if (days === 7) publish(save, 'trade-deadline:' + Y + ':week', story({ headline: 'The trade deadline is one week away.',
      body: 'Teams have until the end of ' + when + ' to complete trades. After that, trading closes until the season is over.' }), at);
    else if (days === 1) publish(save, 'trade-deadline:' + Y + ':eve', story({ importance: 3, headline: 'The league’s trade deadline is tomorrow.',
      body: 'Trades can be completed through ' + when + '. After the deadline, no trades are allowed until the season is over.' }), at);
    else if (days === -1) publish(save, 'trade-deadline:' + Y + ':passed', story({ importance: 3, headline: 'The ' + dl.slice(0, 4) + ' trade deadline has officially passed.',
      body: 'The deadline was ' + when + '. Rosters can still change through free agency and waivers, but no more trades until the season is over.' }), at);
  }
  function standingsNews(save, Y, date, played) {
    var St = D().Standings, tbl = St.compute(save, Y);
    if (!tbl || tbl.provisional) return;
    var today = {};
    played.forEach(function (g) { if (g.phase === 'regular') { today[g.awayId] = true; today[g.homeId] = true; } });
    var fmtx = tbl.format, lw = fmtx.split === false;
    // the races are the seeding pool's: each conference, or the whole league when seeding is league-wide
    var pools = lw ? [{ id: 'league', name: 'league', order: tbl.league.order }] : tbl.conferences;
    var confOf = {};
    tbl.conferences.forEach(function (cf) { cf.order.forEach(function (id) { confOf[id] = cf; }); });
    pools.forEach(function (pl) {
      var where = lw ? 'the league' : 'the ' + pl.name, whose = lw ? 'the league’s' : 'the ' + pl.name + '’s';
      pl.order.forEach(function (id) {
        var r = tbl.teams[id], f = r.clinched || {}, mine = id === save.userTeamId, rank = lw ? r.poolRank : r.confRank;
        var at = { date: date, seasonYear: Y };
        if (f.z) publish(save, 'clinch:' + Y + ':z:' + id, { category: 'playoffs', importance: 3, teamIds: [id], playerIds: [],
          headline: city(save, id) + ' clinch ' + whose + ' top seed.', body: 'At ' + r.w + '–' + r.l + ', the ' + fullName(save, id) + ' are assured of the No. 1 seed in ' + where + (lw ? '' : ' playoffs') + '.' }, at);
        if (f.b && !f.z) publish(save, 'clinch:' + Y + ':b:' + id, { category: 'playoffs', importance: mine ? 3 : 2, teamIds: [id], playerIds: [],
          headline: city(save, id) + ' clinch a first-round bye.', body: 'The ' + fullName(save, id) + ' (' + r.w + '–' + r.l + ') will finish in the top ' + fmtx.byes + ' in ' + where + ' and skip the first round of the playoffs.' }, at);
        if (f.x && !f.z && !f.b) publish(save, 'clinch:' + Y + ':x:' + id, { category: 'playoffs', importance: mine ? 3 : 2, teamIds: [id], playerIds: [],
          headline: city(save, id) + ' clinch a playoff berth.', body: 'The ' + fullName(save, id) + ' (' + r.w + '–' + r.l + ') have secured a place in the ' + (lw ? '' : pl.name + ' ') + 'playoffs' + (fmtx.playIn ? ' without needing the play-in tournament' : '') + '.' }, at);
        if (f.y) {
          var dv = tbl.divisions.filter(function (x) { return x.id === r.division; })[0];
          publish(save, 'clinch:' + Y + ':y:' + id, { category: 'playoffs', importance: 2, teamIds: [id], playerIds: [],
            headline: city(save, id) + ' clinch the ' + (dv ? dv.name : 'division') + ' title.', body: 'The ' + fullName(save, id) + ' (' + r.w + '–' + r.l + ') can no longer be caught in the ' + (dv ? dv.name : 'division') + '.' }, at);
        }
        if (fmtx.playIn && f.p && !f.x) publish(save, 'clinch:' + Y + ':p:' + id, { category: 'playoffs', importance: mine ? 2 : 1, teamIds: [id], playerIds: [],
          headline: city(save, id) + ' clinch at least a play-in spot.', body: 'The ' + fullName(save, id) + ' (' + r.w + '–' + r.l + ') will finish no lower than ' + ord(fmtx.perConf) + ' in ' + where + '.' }, at);
        if (f.e) publish(save, 'clinch:' + Y + ':e:' + id, { category: 'playoffs', importance: mine ? 2 : 1, teamIds: [id], playerIds: [],
          headline: city(save, id) + ' eliminated from postseason contention.', body: 'At ' + r.w + '–' + r.l + ', the ' + fullName(save, id) + ' can no longer reach ' + whose + ' postseason places.' }, at);
        if (tbl.complete && fmtx.playIn && r.seedStatus === 'play-in') publish(save, 'playin:' + Y + ':' + id, { category: 'playoffs', importance: mine ? 2 : 1, teamIds: [id], playerIds: [],
          headline: city(save, id) + ' head to the play-in tournament as the ' + ord(rank) + ' seed.', body: 'The ' + fullName(save, id) + ' finished ' + r.w + '–' + r.l + ', ' + ord(rank) + ' in ' + where + '.' }, at);
        if (!today[id] || !confOf[id]) return;
        teamMilestones(save, Y, date, r, confOf[id]);
      });
    });
  }
  function teamMilestones(save, Y, date, r, cf) {
    var id = r.id, at = { date: date, seasonYear: Y }, mine = id === save.userTeamId;
    var sk = r.streak || {};
    if (sk.type === 'W' && CONFIG.winStreaks.indexOf(sk.count) !== -1) publish(save, 'streak:' + Y + ':' + id + ':W' + sk.count + ':' + date, { category: 'team-milestone',
      importance: sk.count >= 15 ? 3 : 2, teamIds: [id], playerIds: [],
      headline: city(save, id) + ' extend winning streak to ' + sk.count + ' games.', body: 'The ' + fullName(save, id) + ' have won ' + sk.count + ' straight and are ' + r.w + '–' + r.l + ' this season.' }, at);
    if (sk.type === 'L' && CONFIG.loseStreaks.indexOf(sk.count) !== -1) publish(save, 'streak:' + Y + ':' + id + ':L' + sk.count + ':' + date, { category: 'team-milestone',
      importance: mine ? 2 : 1, teamIds: [id], playerIds: [],
      headline: city(save, id) + ' losing streak reaches ' + sk.count + ' games.', body: 'The ' + fullName(save, id) + ' have lost ' + sk.count + ' in a row and are ' + r.w + '–' + r.l + '.' }, at);
    var G = r.gp + r.remaining, need = Math.floor(G / 2) + 1;
    if (r.w === need && r.gp < G) publish(save, 'winning:' + Y + ':' + id, { category: 'team-milestone', importance: mine ? 2 : 1, teamIds: [id], playerIds: [],
      headline: city(save, id) + ' clinch a winning season.', body: 'The ' + fullName(save, id) + ' reached ' + r.w + ' wins, assuring a winning record over the ' + G + '-game season.' }, at);
    // franchise wins record: past the most wins in any earlier season in the league
    var best = null, St = D().Standings;
    for (var y = save.calendar.startYear; y < Y; y++) {
      var t = seasonRec(save, y) ? St.compute(save, y) : null;
      var row = t && t.complete && t.teams[id];
      if (row && (best == null || row.w > best)) best = row.w;
    }
    if (best != null && r.w === best + 1) publish(save, 'franchise-wins:' + Y + ':' + id, { category: 'team-milestone', importance: 3, teamIds: [id], playerIds: [],
      headline: city(save, id) + ' set franchise record with ' + r.w + ' wins.', body: 'The ' + fullName(save, id) + ' have won ' + r.w + ' games, the most in a season since the ' + save.league.name + ' began (previous best: ' + best + ').' }, at);
  }
  // official first-round matchups, once the series exist
  function matchups(save, s, date) {
    (s.series || []).forEach(function (sr) {
      if (sr.round !== 1 || !sr.topId || !sr.bottomId) return;
      var h2h = D().Playoffs.headToHead(save, s.seasonYear, sr.topId, sr.bottomId), user = isUser(save, [sr.topId, sr.bottomId]);
      publish(save, 'matchup:' + sr.id, { category: 'playoffs', importance: user ? 3 : 2, teamIds: [sr.topId, sr.bottomId], playerIds: [],
        headline: 'No. ' + sr.topSeed + ' ' + city(save, sr.topId) + ' to face No. ' + sr.bottomSeed + ' ' + city(save, sr.bottomId) + ' in the first round.',
        body: 'The ' + fullName(save, sr.topId) + ' open the ' + (sr.conference === 'league' ? '' : confLabel(save, s, sr.conference) + ' ') + 'playoffs against the ' + fullName(save, sr.bottomId) + (sr.length === 1 ? ' (a single game).' : ' (best of ' + sr.length + ').') +
          (h2h && h2h.w + h2h.l ? ' They went ' + h2h.w + '–' + h2h.l + ' against them in the regular season.' : '') }, { date: date, seasonYear: s.seasonYear });
    });
  }

  /* --- injuries ---------------------------------------------------------------- */

  // Significant injuries only: long absences, key players, your team's rotation
  function injury(save, p, inj) {
    var I = D().Injuries;
    if (!p || !p.teamId || !I) return null;
    var tr = teamRank(save, p), mine = p.teamId === save.userTeamId, days = inj.days, st = star(save, p.id), key = tr <= 3 || st;
    var rotation = tr <= 8, imp = 0;
    if (inj.seasonEnding) imp = st ? 4 : key ? 3 : rotation ? 2 : mine ? 1 : 0;
    else if (days >= CONFIG.injuryMajor) imp = key ? 3 : rotation ? 2 : mine ? 1 : 0;
    else if (days >= CONFIG.injuryStandard) imp = key ? 2 : mine && rotation ? 1 : 0;
    else if (days > I.CONFIG.DAY_TO_DAY) imp = mine && rotation ? 1 : st ? 1 : 0;
    else imp = mine && tr <= 5 ? 1 : 0;
    if (!imp) return null;
    var what = I.describe(inj.code, inj.side), bare = I.name(inj.code, inj.side), est = I.estimate(days).replace(/^out /, '');
    var who = poss(city(save, p.teamId)) + ' ' + full(p), practice = inj.source === 'practice' && inj.code !== 'illness';
    var h = inj.seasonEnding ? who + ' out for the season with ' + bare + '.'
      : days <= I.CONFIG.DAY_TO_DAY ? who + ' day-to-day with ' + bare + '.'
      : who + ' out ' + est + ' with ' + bare + (practice ? ' suffered in practice' : '') + '.';
    var sl = seasonLine(save, p.id);
    var b = full(p) + ' (' + p.position + ', ' + fullName(save, p.teamId) + ') ' + (inj.code === 'illness' ? 'is out with an illness' : (practice ? 'was hurt in practice' : 'was injured') + ' with ' + what) +
      (inj.seasonEnding ? ' and will miss the rest of the season.' : days <= I.CONFIG.DAY_TO_DAY ? ' and is day-to-day.' : ' and is expected to be out ' + est + '.') +
      (sl ? ' ' + cap(he(p)) + ' ' + was(p) + ' ' + sl + '.' : '');
    var det = ['Status: ' + (inj.seasonEnding ? 'out for the season' : days <= I.CONFIG.DAY_TO_DAY ? 'day-to-day' : 'out ' + est) + '.', 'Expected back: ' +
      (inj.seasonEnding ? 'next season' : D().Season.formatDate(inj.returnDate, 'medium')) + '.'];
    return publish(save, 'injury:' + inj.id, { category: 'injury', importance: imp, headline: h, body: b, details: det, teamIds: [p.teamId], playerIds: [p.id], gameId: inj.gameId || null },
      { date: inj.date });
  }
  // A return from a reported injury after missing games
  function recovered(save, p, inj, date) {
    var N = D().News;
    if (!p || !p.teamId || !N || !N.has(save, 'story', 'injury:' + inj.id)) return null;
    var Sc = D().Schedule, missed = Sc.teamGames(save, save.calendar.seasonYear, p.teamId).filter(function (g) {
      return g.status === 'final' && g.phase !== 'preseason' && g.date > inj.date && g.date < date;
    }).length;
    if (missed < 3) return null;
    var key = teamRank(save, p) <= 3 || star(save, p.id);
    return publish(save, 'injury-return:' + inj.id, { category: 'injury', importance: key ? 2 : 1, teamIds: [p.teamId], playerIds: [p.id],
      headline: poss(city(save, p.teamId)) + ' ' + full(p) + ' returns after missing ' + word(missed) + ' games.',
      body: full(p) + ' is cleared to return from ' + D().Injuries.describe(inj.code, inj.side) + ' after missing ' + plural(missed, 'game') + ' for the ' + fullName(save, p.teamId) + '.' }, { date: date });
  }

  /* --- transactions (completed moves from the transaction log) ------------------ */

  function capOf(save) { return (save.finances && save.finances.config && save.finances.config.salaryCap) || save.league.rules.salaryCap || 141000000; }
  function terms(tx) {
    var m = tx.money;
    if (!m || !m.total) return '';
    return word(m.years || 1) + '-year, ' + money(m.total);
  }
  function contractDetails(tx) {
    var m = tx.money, out = [];
    if (!m) return out;
    if (m.total) out.push('Contract: ' + plural(m.years || 1, 'year') + ', ' + money(m.total) + (m.aav && m.years > 1 ? ' (' + money(m.aav) + ' a season)' : '') + '.');
    if (m.guaranteed != null && m.total && m.guaranteed < m.total) out.push('Guaranteed: ' + money(m.guaranteed) + '.');
    (m.options || []).forEach(function (o) { out.push((o.option === 'player' ? 'Player' : o.option === 'team' ? 'Team' : cap(String(o.option || 'Contract'))) + ' option' + (o.seasonYear ? ' for ' + D().Season.label(o.seasonYear) : '') + '.'); });
    return out;
  }
  function transaction(save, tx, describe) {
    if (!tx || tx.preDynasty) return null;
    var pid = tx.playerIds[0], p = pid ? playerOf(save, pid) : null, to = tx.toTeamIds[0], from = tx.fromTeamIds[0], tid = to || from;
    var involved = tx.fromTeamIds.concat(tx.toTeamIds), user = isUser(save, involved), cap0 = capOf(save), aav = tx.money && tx.money.aav || 0;
    var name = p ? full(p) : (tx.playerNames && tx.playerNames[pid]) || 'A player';
    var body = describe ? describe(pid) : '';
    var who = p ? name : name;
    function out(imp, category, h, extra) {
      return publish(save, 'tx:' + tx.key, Object.assign({ category: category, importance: imp, headline: h, body: body ? name + ' ' + body.charAt(0).toLowerCase() + body.slice(1) : '',
        teamIds: involved.filter(function (x, i, a) { return x && a.indexOf(x) === i; }), playerIds: tx.playerIds.slice(), txId: tx.id, details: contractDetails(tx) }, extra || {}), { date: tx.date, seasonYear: tx.seasonYear });
    }
    var n = notable(save, pid), st = star(save, pid);
    if (/^draft-signing:/.test(tx.key)) return null;          // a rookie's first deal: the draft's own story covers it
    switch (tx.type) {
      case 'trade': {
        var teams = involved.filter(function (x, i, a) { return a.indexOf(x) === i; });
        var three = teams.length > 2 ? ' in ' + word(teams.length) + '-team trade' : '';
        if (!pid) {   // picks only
          var pk = (tx.assets || []).filter(function (a) { return a.kind === 'pick'; });
          if (!pk.length) return null;
          to = pk[0].to; from = pk[0].from;
          var mineP = pk.filter(function (a) { return a.to === to; });
          var k0 = mineP[0];
          who = mineP.length > 1 ? word(mineP.length) + ' draft picks'
            : (k0.originalTeamId && k0.originalTeamId !== from ? poss(city(save, k0.originalTeamId)) + ' ' : '') + k0.year + ' ' + (typeof HDDraftRules !== 'undefined' ? HDDraftRules : require('./draft-rules.js')).roundWord(k0.round) + ' pick';
          return out(user ? 2 : 1, 'trade', city(save, to) + ' acquire ' + who + ' from ' + city(save, from) + (three ? three : '') + '.');
        }
        var hd = to && from && !three ? city(save, to) + ' acquire ' + who + ' from ' + city(save, from) + '.' : city(save, to || teams[0]) + ' acquire ' + who + (three || ' in trade') + '.';
        return out(tx.playerIds.some(function (x) { return star(save, x); }) ? 4 : 3, 'trade', hd, { body: describe ? describe(pid) : '' });
      }
      case 'signed-free-agent': case 're-signed': case 'signed': case 'converted-10-day': {
        // an undrafted rookie from this league's draft (scripts/draft.js marks his board rank)
        var ud = p && p.draft && p.draft.undrafted && p.draft.boardRank && !(p.experience > 0) && tx.type !== 're-signed' ? p.draft : null;
        if (ud && (user || ud.boardRank <= 45)) return out(user ? 2 : 1, 'signing', city(save, to) + ' sign undrafted rookie ' + who + (ud.boardRank <= 60 ? ' (Big Board No. ' + ud.boardRank + ')' : '') + '.');
        if (!(user || aav >= cap0 * 0.08 || n)) return null;
        var imp = aav >= cap0 * 0.25 || st ? 3 : user || aav >= cap0 * 0.1 ? 2 : 1;
        var verb = tx.type === 're-signed' ? ' re-sign ' : ' sign ';
        var hd2 = tx.type === 'converted-10-day' ? city(save, to) + ' sign ' + who + ' to a standard contract after 10-day stint.'
          : city(save, to) + verb + who + (terms(tx) ? ' to ' + terms(tx) + ' contract' : '') + '.';
        return out(imp, 'signing', hd2);
      }
      case 'offer-sheet-signed': return out(user || n ? 2 : 1, 'signing', who + ' joins ' + city(save, to) + ' after ' + city(save, tx.meta && tx.meta.rightsTeamId || from) + ' decline to match offer sheet.');
      case 'offer-sheet-matched': return out(user || n ? 2 : 1, 'signing', city(save, to) + ' match offer sheet to keep ' + who + '.');
      case 'extension':
        if (!(user || aav >= cap0 * 0.1 || st)) return null;
        return out(aav >= cap0 * 0.25 || st ? 3 : 2, 'extension', city(save, tid) + ' extend ' + who + (terms(tx) ? ' with ' + terms(tx) + ' deal' : '') + '.');
      case 'player-option-declined':
        if (!(user || n)) return null;
        return out(st ? 3 : 2, 'signing', who + ' declines player option, enters free agency.');
      case 'player-option-exercised':
        if (!(user || st)) return null;
        return out(1, 'signing', who + ' exercises player option with ' + city(save, tid) + '.');
      case 'team-option-declined':
        if (!(user || n)) return null;
        return out(user || st ? 2 : 1, 'signing', city(save, tid) + ' decline ' + who + '’s team option.');
      case 'team-option-exercised':
        if (!(user || st)) return null;
        return out(1, 'signing', city(save, tid) + ' exercise ' + who + '’s team option.');
      case 'waived':
        if (!(user || n)) return null;
        return out(user || st ? 2 : 1, 'signing', city(save, from) + ' waive ' + who + '.');
      case 'claimed':
        if (!(user || n)) return null;
        return out(user ? 2 : 1, 'signing', city(save, to) + ' claim ' + who + ' off waivers.');
      case 'buyout':
        if (!(user || n)) return null;
        return out(user || st ? 2 : 1, 'signing', city(save, from) + ' buy out ' + who + '.');
      case 'signed-10-day':
        return out(user ? 2 : 1, 'signing', city(save, to) + ' sign ' + who + ' to 10-day contract.');
      case 'signed-hardship-10-day':
        return out(2, 'signing', city(save, to) + ' sign ' + who + ' to hardship 10-day contract.');
      case 'hardship-approved': {
        var count = tx.meta && tx.meta.players ? tx.meta.players.length : null;
        return publish(save, 'tx:' + tx.key, { category: 'injury', importance: 2, teamIds: [tid], playerIds: (tx.meta && tx.meta.players) || [], txId: tx.id,
          headline: city(save, tid) + ' granted hardship exception following multiple injuries.',
          body: 'With ' + (count ? word(count) + ' players' : 'several players') + ' sidelined, the league approved a hardship exception for the ' + fullName(save, tid) + ': ' +
            plural((tx.meta && tx.meta.spots) || 1, 'temporary roster spot') + ' for hardship 10-day contracts.' }, { date: tx.date, seasonYear: tx.seasonYear });
      }
      case 'retired': {
        if (!p) return null;
        var seasons = Math.max(1, (p.experience || 0) + 1), prominent = rank(save, pid) <= CONFIG.notableRank || (p.overall || 0) >= 75;
        var imp2 = st && (p.age || 40) <= 32 ? 4 : prominent ? 3 : n ? 2 : 1;
        return publish(save, 'tx:' + tx.key, { category: 'retirement', importance: imp2, teamIds: from ? [from] : [], playerIds: [pid], txId: tx.id,
          headline: full(p) + ' announces retirement after ' + plural(seasons, 'season') + '.', body: body ? full(p) + ' ' + body.charAt(0).toLowerCase() + body.slice(1) : '' }, { date: tx.date, seasonYear: tx.seasonYear });
      }
      default: return null;
    }
  }

  /* --- awards ---------------------------------------------------------------- */

  var RACE_LABEL = { MVP: 'MVP', DPOY: 'Defensive Player of the Year', SMOY: 'Sixth Man of the Year', MIP: 'Most Improved Player', ROY: 'Rookie of the Year', COTY: 'Coach of the Year' };
  // A new No. 1 in a race (not more than once per award in CONFIG.raceGapDays)
  function awardRace(save, Y, award, before, after, date, opts) {
    opts = opts || {};
    var N = D().News;
    if (!N || !save.news || !before || !before.length || !after || !after.length) return null;
    var was = before[0], now = after[0];
    if (!was || !now || was.id === now.id) return null;
    var prefix = 'story:race:' + Y + ':' + award + ':', S = D().Season;
    var recent = save.news.items.some(function (n) { return n.eventKey.indexOf(prefix) === 0 && S.daysBetween(n.date, date) < CONFIG.raceGapDays; });
    if (recent) return null;
    var lab = award === 'MVP' ? 'MVP' : opts.label || RACE_LABEL[award] || award;
    function ln(r) { return String(r.name || '').split(' ').slice(-1)[0] || r.name; }
    var again = save.news.items.some(function (n) { return n.eventKey.indexOf(prefix) === 0 && n.playerIds && n.playerIds[0] === now.id || n.eventKey.indexOf(prefix) === 0 && now.kind !== 'player' && n.headline.indexOf(ln(now) + ' ') === 0; });
    return publish(save, 'race:' + Y + ':' + award + ':' + date, { category: 'award', importance: award === 'MVP' ? 2 : 1,
      headline: again ? ln(now) + ' moves back atop ' + lab + ' rankings, passing ' + ln(was) + '.' : ln(now) + ' overtakes ' + ln(was) + ' in latest ' + lab + ' rankings.',
      body: now.name + (now.teamId ? ' (' + fullName(save, now.teamId) + ')' : '') + ' moved to No. 1 in the ' + lab + ' race, ahead of ' + was.name + '. Races are projections until the regular season ends; the award is decided then.',
      teamIds: [now.teamId, was.teamId].filter(Boolean), playerIds: now.kind === 'player' ? [now.id] : [] }, { date: date, seasonYear: Y });
  }

  return {
    CONFIG: CONFIG, SYSTEMS: SYSTEMS,
    beforeGame: beforeGame, afterGame: afterGame, afterDay: afterDay, deadlineNews: deadlineNews,
    injury: injury, recovered: recovered, transaction: transaction, awardRace: awardRace,
    rank: rank, fullHistory: fullHistory,
    // other systems' stories (scripts/draft.js: class, lottery, picks, mock updates)
    story: function (save, key, s, opts) { return publish(save, key, s, opts); }
  };
});
