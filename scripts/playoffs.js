/* ==========================================================================
   HOOPS DYNASTY — playoff bracket (model; no DOM)
   The bracket is DERIVED, never stored: from the season's standings during
   the regular season (projected), from the season's postseason series once
   they exist (official). The postseason itself — seeding, play-in, series,
   advancing, the champion — is created and persisted by scripts/schedule.js
   (generatePostseason / recordResult → advanceSeries), so a past season's
   bracket is read from that season's own records: its seeds, series, teams'
   identities and format. Current standings, ratings or league settings
   never change it.

     HDPlayoffs.bracket(save, seasonYear) -> Bracket
     HDPlayoffs.seasonRoundNames(save, seasonYear) -> that season's round names from its
       format (also before every round exists), then 'League Finals'
     Bracket = {
       seasonYear, current, mode: 'none' | 'empty' | 'projected' | 'official' | 'unplayed',
       status,                     one line: where the postseason stands
       format: { key, perConf, auto, playIn, seriesLength, rounds, teams },
       played, total,              regular-season games played / scheduled
       roundNames: [..],           per conference round (1..rounds), then 'League Finals'
       conferences: { west: Conf, east: Conf },
       finals: Slot, champion: null | { side, score, seriesId }
     }
     Conf = { id, name, rounds: [[Slot]] (visual order, top to bottom), playIn: null | [Slot 7v8, Slot 9v10, Slot for the 8 seed] }
     Slot = { key, round (1.. | 'play-in' | 'finals'), conference, name, seriesId, length, needed,
              top: Side | null, bottom: Side | null, placeholders: { top, bottom },
              state: 'tbd' | 'projected' | 'pending' | 'upcoming' | 'active' | 'complete',
              winnerId, short (compact status), summary (sentence) }
     Side = { teamId, seed, wins (null before the series exists), abbr, name, fullName, logo, color, user, result: 'won' | 'lost' | null }

   Bracket shape (fixed progression; the league rules have no reseeding):
     8 per conference: 1–8 and 4–5 meet in the semifinal, 3–6 and 2–7 in the other;
     4 per conference: 1–4 and 2–3 meet in the conference final.
   Play-in (seeds 7–10): 7 v 8 (winner: 7 seed) · 9 v 10 (loser out) ·
     loser of 7 v 8 v winner of 9 v 10 (winner: 8 seed).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(
    function () { return node ? require('./schedule.js') : root.HDSchedule; },
    function () { return node ? require('./standings.js') : root.HDStandings; },
    function () { return node ? require('./season.js') : root.HDSeason; }
  );
  if (node) module.exports = api;
  else root.HDPlayoffs = api;
})(typeof self !== 'undefined' ? self : this, function (S, ST, Sn) {
  'use strict';

  var CONF_SIDES = ['west', 'east'];      // left, right
  var CONF_NAMES = { west: 'Western Conference', east: 'Eastern Conference' };

  // Round names counted back from the conference final
  function roundNames(rounds) {
    var tail = ['Conference Finals', 'Conference Semifinals', 'First Round'], out = [];
    for (var r = 1; r <= rounds; r++) out.push(tail[rounds - r] || 'Round ' + r);
    return out.concat(['League Finals']);
  }
  // A season's playoff format: conference rounds and bracket teams per conference
  function format(s) {
    var key = (s.postseason && s.postseason.format) || (s.config && s.config.playoffFormat) || 'sixteen';
    var F = (ST().FORMATS && ST().FORMATS[key]) || { perConf: 8, auto: 8, playIn: 0 };
    var teams = F.playIn ? F.perConf - 2 : F.perConf;          // play-in: 10 qualify for 8 places
    return { key: key, F: F, teams: teams, rounds: Math.round(Math.log(teams) / Math.LN2) };
  }
  /** Round names of season Y's playoff format (conference rounds, then 'League Finals'). */
  function seasonRoundNames(save, Y) { var s = S().season(save, Y); return s ? roundNames(format(s).rounds) : null; }
  // Top seeds of the first-round series, top to bottom: 1–8, 4–5, 3–6, 2–7 (4 teams: 1–4, 2–3)
  function firstRoundOrder(n) {
    var o = [1];
    while (o.length * 2 < n) { var len = o.length * 2; o = o.reduce(function (a, s) { return a.concat([s, len + 1 - s]); }, []); }
    var half = o.length / 2;
    return half >= 1 ? o.slice(0, Math.ceil(half)).concat(o.slice(Math.ceil(half)).reverse()) : o;
  }

  function side(save, Y, teamId, seed, wins) {
    if (!teamId) return null;
    var idn = S().identity(save, Y, teamId) || {};
    return { teamId: teamId, seed: seed || null, wins: wins == null ? null : wins, abbr: idn.abbreviation || '—', name: idn.name || idn.fullName || '—',
      fullName: idn.fullName || idn.name || '—', city: idn.city || '', logo: idn.secondaryLogo || idn.logo || '', color: idn.colors && idn.colors.primary || null,
      user: teamId === save.userTeamId, result: null };
  }
  function copySide(x) { if (!x) return null; var o = Object.assign({}, x); o.wins = null; o.result = null; return o; }

  function dayShort(iso) { var d = Sn().parseDate(iso); return Sn().MONTHS[d.month - 1].slice(0, 3) + ' ' + d.day; }   // "May 2"
  function slot(key, round, conf, name) {
    return { key: key, round: round, conference: conf, name: name, seriesId: null, length: null, needed: null, top: null, bottom: null,
      placeholders: { top: 'TBD', bottom: 'TBD' }, state: 'tbd', winnerId: null, short: '', summary: null };
  }
  function winnerSide(sl) { return sl && sl.winnerId ? (sl.top && sl.top.teamId === sl.winnerId ? sl.top : sl.bottom) : null; }
  function loserSide(sl) { return sl && sl.winnerId ? (sl.top && sl.top.teamId === sl.winnerId ? sl.bottom : sl.top) : null; }

  // Fill a slot from its real series: wins, state, texts (the series' teams keep the slot's rows)
  function applySeries(save, s, sl, sr) {
    var Y = s.seasonYear;
    sl.seriesId = sr.id; sl.length = sr.length; sl.needed = sr.needed; sl.winnerId = sr.winnerId || null;
    ['top', 'bottom'].forEach(function (k) {
      if (sl[k] && sr.wins[sl[k].teamId] != null) sl[k].wins = sr.wins[sl[k].teamId];
    });
    var games = sr.games.map(function (id) { return S().get(save, id); }).filter(Boolean);
    var finals = games.filter(function (g) { return g.status === 'final'; });
    if (sr.winnerId) {
      sl.state = 'complete';
      ['top', 'bottom'].forEach(function (k) { if (sl[k]) sl[k].result = sl[k].teamId === sr.winnerId ? 'won' : 'lost'; });
    } else sl.state = finals.length ? 'active' : 'upcoming';
    var a = sr.wins[sr.topId] || 0, b = sr.wins[sr.bottomId] || 0, hi = Math.max(a, b), lo = Math.min(a, b);
    var ab = function (id) { return (S().identity(save, Y, id) || {}).abbreviation || '—'; };
    if (sl.state === 'complete') sl.short = sr.length === 1 ? ab(sr.winnerId) + ' wins' : ab(sr.winnerId) + ' wins ' + hi + '–' + lo;
    else if (sl.state === 'active') sl.short = a === b ? 'Tied ' + a + '–' + b : ab(a > b ? sr.topId : sr.bottomId) + ' leads ' + hi + '–' + lo;
    else {
      var next = games.filter(function (g) { return g.status === 'scheduled' || g.status === 'in-progress'; })[0];
      sl.short = next ? (sr.length === 1 ? '' : 'Game 1 · ') + dayShort(next.date) : '';
    }
    sl.summary = S().seriesSummary(save, sr.id, Y) || (sr.length === 1 ? 'Single game' : 'Series tied 0–0');
  }

  function bracket(save, seasonYear) {
    var Y = seasonYear == null ? save.calendar.seasonYear : Number(seasonYear);
    var s = S().season(save, Y);
    var out = { seasonYear: Y, current: Y === save.calendar.seasonYear, mode: 'none', status: '', format: null, played: 0, total: 0,
      roundNames: [], conferences: {}, finals: null, champion: null };
    if (!s) { out.status = 'No schedule exists for this season.'; return out; }

    var fm = format(s), F = fm.F, rounds = fm.rounds, bracketTeams = fm.teams;
    out.format = { key: fm.key, perConf: F.perConf, auto: F.auto, playIn: F.playIn, seriesLength: s.config.seriesLength, rounds: rounds, teams: bracketTeams };
    out.roundNames = roundNames(rounds);
    var regular = s.games.filter(function (g) { return g.phase === 'regular'; });
    out.total = regular.length;
    out.played = regular.filter(function (g) { return g.status === 'final'; }).length;

    var stand = ST().compute(save, Y);
    var confNames = {};
    (stand ? stand.conferences : []).forEach(function (c) { confNames[c.id] = c.name; });

    if (s.postseason) out.mode = 'official';
    else if (!out.current) out.mode = 'unplayed';
    else if (!stand || stand.provisional) out.mode = 'empty';
    else out.mode = 'projected';

    var R1 = firstRoundOrder(bracketTeams);
    function find(k) { return S().seriesById(save, Y, 's' + Y + '-' + k); }

    CONF_SIDES.forEach(function (conf) {
      var C = { id: conf, name: confNames[conf] || CONF_NAMES[conf], rounds: [], playIn: null };
      out.conferences[conf] = C;
      var order = out.mode === 'projected' ? ST().conferenceOrder(save, Y, conf) : null;
      var seeds = out.mode === 'official' ? (s.postseason.seeds[conf] || []) : order || [];
      var seedOf = function (id) { var i = seeds.indexOf(id); return i === -1 ? null : i + 1; };

      // Play-in
      var pi = null;
      if (F.playIn && out.mode !== 'empty' && out.mode !== 'none' && out.mode !== 'unplayed') {
        var p78 = slot(conf + '-PI78', 'play-in', conf, '7 vs 8'), p910 = slot(conf + '-PI910', 'play-in', conf, '9 vs 10'), p8 = slot(conf + '-PI8', 'play-in', conf, 'For the 8 seed');
        p78.note = 'Winner: 7 seed'; p910.note = 'Loser eliminated'; p8.note = 'Winner: 8 seed';
        p8.placeholders = { top: 'Loser of 7 vs 8', bottom: 'Winner of 9 vs 10' };
        var orig = {};       // original seeds 7–10 (the postseason's seed list is replaced after the play-in)
        if (out.mode === 'projected') {
          [7, 8, 9, 10].forEach(function (n) { if (order[n - 1]) orig[order[n - 1]] = n; });
          p78.top = side(save, Y, order[6], 7); p78.bottom = side(save, Y, order[7], 8);
          p910.top = side(save, Y, order[8], 9); p910.bottom = side(save, Y, order[9], 10);
          [p78, p910].forEach(function (x) { x.state = 'projected'; });
        } else {
          var s78 = find(conf + '-PI78'), s910 = find(conf + '-PI910'), s8 = find(conf + '-PI8');
          [s78, s910].forEach(function (sr) { if (sr) { orig[sr.topId] = sr.topSeed; orig[sr.bottomId] = sr.bottomSeed; } });
          if (s78) { p78.top = side(save, Y, s78.topId, 7, 0); p78.bottom = side(save, Y, s78.bottomId, 8, 0); applySeries(save, s, p78, s78); }
          if (s910) { p910.top = side(save, Y, s910.topId, 9, 0); p910.bottom = side(save, Y, s910.bottomId, 10, 0); applySeries(save, s, p910, s910); }
          var l78 = loserSide(p78), w910 = winnerSide(p910);
          if (s8) { p8.top = side(save, Y, s8.topId, orig[s8.topId], 0); p8.bottom = side(save, Y, s8.bottomId, orig[s8.bottomId], 0); applySeries(save, s, p8, s8); }
          else {
            if (l78) p8.top = copySide(l78);
            if (w910) p8.bottom = copySide(w910);
            if (p8.top && p8.bottom) p8.state = 'pending';
          }
        }
        pi = C.playIn = [p78, p910, p8];
      }

      // Rounds
      var prev = null;
      for (var r = 1; r <= rounds; r++) {
        var list = [], idx = r === 1 ? R1 : [];
        if (r > 1) for (var i = 0; i < prev.length; i += 2) idx.push(Math.min(prev[i].idx, prev[i + 1].idx));
        idx.forEach(function (n, pos) {
          var sl = slot(conf + '-R' + r + '-' + n, r, conf, out.roundNames[r - 1]);
          sl.idx = n;
          if (r === 1) {
            var lowSeed = bracketTeams + 1 - n;
            if (out.mode === 'projected' || out.mode === 'official') {
              sl.top = side(save, Y, seeds[n - 1], n, null);
              var low = null;
              if (F.playIn && lowSeed > F.auto) {
                // a play-in place: known once that play-in game is decided
                sl.placeholders.bottom = 'Play-In winner';
                if (out.mode === 'official') {
                  var from = lowSeed === 7 ? winnerSide(pi && pi[0]) : winnerSide(pi && pi[2]);
                  if (from) { low = copySide(from); low.seed = lowSeed; }
                }
              } else low = side(save, Y, seeds[lowSeed - 1], lowSeed, null);
              sl.bottom = low;
              if (out.mode === 'projected') sl.state = sl.top ? 'projected' : 'tbd';   // a play-in place is still a projected matchup
            }
          } else {
            var a = prev[pos * 2], b = prev[pos * 2 + 1];
            sl.top = copySide(winnerSide(a)); sl.bottom = copySide(winnerSide(b));
            if (sl.top && sl.bottom) sl.state = 'pending';
          }
          if (out.mode === 'official') {
            var sr = find(conf + '-R' + r + '-' + n);
            if (sr) {
              // keep each team on its bracket row; the series says who has home court
              if (!sl.top || (sl.top.teamId !== sr.topId && sl.top.teamId !== sr.bottomId)) sl.top = side(save, Y, sr.topId, sr.topSeed);
              if (!sl.bottom || (sl.bottom.teamId !== sr.topId && sl.bottom.teamId !== sr.bottomId)) sl.bottom = side(save, Y, sl.top.teamId === sr.topId ? sr.bottomId : sr.topId, sl.top.teamId === sr.topId ? sr.bottomSeed : sr.topSeed);
              if (sl.top.seed == null) sl.top.seed = seedOf(sl.top.teamId);
              if (sl.bottom.seed == null) sl.bottom.seed = seedOf(sl.bottom.teamId);
              applySeries(save, s, sl, sr);
            } else if (sl.top && sl.bottom) sl.state = 'pending';
          }
          list.push(sl);
        });
        C.rounds.push(list);
        prev = list;
      }
    });

    // League Finals
    var fin = slot('FINALS', 'finals', null, 'League Finals');
    var cw = winnerSide(out.conferences.west.rounds[rounds - 1][0]), ce = winnerSide(out.conferences.east.rounds[rounds - 1][0]);
    fin.top = copySide(cw); fin.bottom = copySide(ce);
    if (fin.top && fin.bottom) fin.state = 'pending';
    var sf = out.mode === 'official' ? find('FINALS') : null;
    if (sf) {
      if (!fin.top) fin.top = side(save, Y, sf.topId);
      if (!fin.bottom) fin.bottom = side(save, Y, fin.top.teamId === sf.topId ? sf.bottomId : sf.topId);
      applySeries(save, s, fin, sf);
    }
    out.finals = fin;
    if (out.mode === 'official' && s.postseason.champion && fin.winnerId) {
      var w = winnerSide(fin), l = loserSide(fin);
      out.champion = { side: w, score: (w.wins || 0) + '–' + (l && l.wins || 0), seriesId: fin.seriesId };
    }
    out.status = statusText(save, s, out);
    return out;
  }

  function statusText(save, s, b) {
    if (b.mode === 'empty') return 'No regular-season games have been played yet. Seeds appear once games are played.';
    if (b.mode === 'unplayed') return 'This season’s postseason wasn’t played.';
    if (b.mode === 'projected') return 'Regular season in progress · ' + b.played + ' of ' + b.total + ' games played.';
    if (b.champion) return b.champion.side.fullName + ' won the League Finals ' + b.champion.score + '.';
    // the earliest stage still being played
    var stages = [];
    if (b.format.playIn) stages.push({ name: 'Play-In Tournament', slots: CONF_SIDES.reduce(function (a, c) { return a.concat(b.conferences[c].playIn || []); }, []) });
    for (var r = 0; r < b.format.rounds; r++) stages.push({ name: b.roundNames[r], slots: CONF_SIDES.reduce(function (a, c) { return a.concat(b.conferences[c].rounds[r]); }, []) });
    stages.push({ name: 'League Finals', slots: [b.finals] });
    for (var i = 0; i < stages.length; i++) {
      var open = stages[i].slots.filter(function (x) { return x.state !== 'complete'; });
      if (!open.length) continue;
      var started = stages[i].slots.some(function (x) { return x.state === 'active' || x.state === 'complete'; });
      return 'Postseason · ' + stages[i].name + (started ? ' in progress.' : ' up next.');
    }
    return 'Postseason complete.';
  }

  /** Every slot of a bracket, in reading order (play-in, rounds west then east, finals). */
  function slots(b) {
    var out = [];
    CONF_SIDES.forEach(function (c) { var C = b.conferences[c]; if (!C) return; (C.playIn || []).forEach(function (x) { out.push(x); }); C.rounds.forEach(function (r) { r.forEach(function (x) { out.push(x); }); }); });
    if (b.finals) out.push(b.finals);
    return out;
  }
  function findSlot(b, key) { return slots(b).filter(function (x) { return x.key === key; })[0] || null; }

  /** Regular-season meetings between two teams in a season (final games only). */
  function headToHead(save, Y, a, b) {
    var w = 0, l = 0;
    S().games(save, Y).forEach(function (g) {
      if (g.phase !== 'regular' || g.status !== 'final') return;
      if (!((g.homeId === a && g.awayId === b) || (g.homeId === b && g.awayId === a))) return;
      var aWon = (g.homeId === a) === (g.homeScore > g.awayScore);
      if (aWon) w++; else l++;
    });
    return { w: w, l: l };
  }

  return { CONF_SIDES: CONF_SIDES, bracket: bracket, slots: slots, findSlot: findSlot, headToHead: headToHead, firstRoundOrder: firstRoundOrder, roundNames: roundNames, seasonRoundNames: seasonRoundNames };
});
