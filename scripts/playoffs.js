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
       format: { key, perConf, auto, playIn, byes, positions, split, reseed, series[], seriesLength, rounds (pool rounds),
                 totalRounds, teams (bracket teams per pool) },
       played, total,              regular-season games played / scheduled
       roundNames: [..],           per pool round (1..rounds), then 'League Finals' (HDPlayoffFormat.roundNames)
       sides: [poolId..],          the pools in display order: two conferences (left, right) or ['league']
       conferences: { poolId: Conf },
       finals: Slot, champion: null | { side, score, seriesId }
     }
     Conf = { id, name, rounds: [[Slot]] (visual order, top to bottom), byes, finalists (one-round formats),
              playIn: null | [Slot Q−1 v Q, Slot Q+1 v Q+2, Slot for the Q seed] }
     Slot = { key, round (1.. | 'play-in' | 'finals'), conference, name, seriesId, length, needed,
              top: Side | null, bottom: Side | null, placeholders: { top, bottom },
              state: 'tbd' | 'projected' | 'pending' | 'upcoming' | 'active' | 'complete' | 'bye',
              bye (a first-round bye: no series, no game, no win; the top seed advances), reseeded, projected,
              winnerId, short (compact status), summary (sentence) }
     Side = { teamId, seed, wins (null before the series exists), abbr, name, fullName, logo, color, user, result: 'won' | 'lost' | null }

   Bracket shape: the season's own format (HDPlayoffFormat.ofSeason; seasons keep theirs).
     Pools: each conference (split) or the whole league. P = 2 ^ pool positions; first-round
     slots in the conventional order (16: 1-16, 8-9, 4-13, 5-12, 2-15, 7-10, 3-14, 6-11); a slot
     whose low seed didn't qualify is a bye. Fixed: winners follow the bracket path. Reseeded:
     later rounds are known only once the round before is complete (the series HDSchedule made).
   Play-in (seeds Q−1..Q+2 of a pool with Q places): Q−1 v Q (winner: seed Q−1) · Q+1 v Q+2
     (loser out) · loser of the first v winner of the second (winner: seed Q).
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

  var CONF_SIDES = ['west', 'east'];      // left, right (the standard league; other leagues: their pools in order)
  var CONF_NAMES = { west: 'Western Conference', east: 'Eastern Conference', league: 'League' };

  function PF() { return typeof self !== 'undefined' && self.HDPlayoffFormat ? self.HDPlayoffFormat : require('./playoff-format.js'); }

  /** Round names: pool rounds (1..poolRounds), then 'League Finals'. split defaults to true. */
  function roundNames(poolRounds, split) { return PF().roundNames(poolRounds + 1, split !== false); }
  // A season's playoff format (HDPlayoffFormat.ofSeason) as the bracket reads it, per pool
  function format(s) {
    var f = PF().ofSeason(s), P = Math.pow(2, f.split ? f.rounds - 1 : f.rounds), b = f.split ? f.byes / 2 : f.byes, Q = P - b;
    return { key: f.legacy || 'custom', f: f, positions: P, byes: b, teams: Q, rounds: f.rounds - 1, totalRounds: f.rounds,
      perConf: Q + (f.playIn ? 2 : 0), auto: f.playIn ? Q - 2 : Q, playIn: f.playIn ? 4 : 0, split: f.split, reseed: f.reseed, series: f.series.slice() };
  }
  /** Round names of season Y's playoff format (pool rounds, then 'League Finals'). */
  function seasonRoundNames(save, Y) { var s = S().season(save, Y); if (!s) return null; var fm = format(s); return roundNames(fm.rounds, fm.split); }
  // Top seeds of the first-round slots, top to bottom (the conventional order: 1, 8, 4, 5, 2, 7, 3, 6 → 1, 4, 2, 3)
  function firstRoundOrder(n) {
    if (n < 2) return [1];
    var o = PF().seedOrder(n), out = [];
    for (var i = 0; i < o.length; i += 2) out.push(Math.min(o[i], o[i + 1]));
    return out;
  }
  // the qualification pools in display order: [left, right] for conference brackets, ['league'] otherwise
  function poolsOf(s, fm, stand) {
    if (!fm.split) return ['league'];
    var ids = s.postseason && s.postseason.seeds ? Object.keys(s.postseason.seeds) : [];
    if (!ids.length) Object.keys(s.teams).forEach(function (id) { var c = s.teams[id].conference; if (c && ids.indexOf(c) === -1) ids.push(c); });
    ids.sort(function (a, b) { var x = CONF_SIDES.indexOf(a), y = CONF_SIDES.indexOf(b); return (x === -1 ? 9 : x) - (y === -1 ? 9 : y) || String(a).localeCompare(String(b)); });
    return ids;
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

  // the team a slot sends on: its series winner, or the top seed of a first-round bye
  function advSide(sl) { return sl ? (sl.bye ? sl.top : winnerSide(sl)) : null; }

  function bracket(save, seasonYear) {
    var Y = seasonYear == null ? save.calendar.seasonYear : Number(seasonYear);
    var s = S().season(save, Y);
    var out = { seasonYear: Y, current: Y === save.calendar.seasonYear, mode: 'none', status: '', format: null, played: 0, total: 0,
      roundNames: [], sides: [], conferences: {}, finals: null, champion: null };
    if (!s) { out.status = 'No schedule exists for this season.'; return out; }

    var fm = format(s), rounds = fm.rounds, Q = fm.teams;
    out.format = { key: fm.key, perConf: fm.perConf, auto: fm.auto, playIn: fm.playIn, byes: fm.byes, positions: fm.positions, split: fm.split, reseed: fm.reseed,
      series: fm.series, seriesLength: fm.series[0], rounds: rounds, totalRounds: fm.totalRounds, teams: Q };
    out.roundNames = roundNames(rounds, fm.split);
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

    var R1 = firstRoundOrder(fm.positions), tree = fm.positions >= 2 ? S().bracketTree(fm.positions) : [];
    function find(k) { return S().seriesById(save, Y, 's' + Y + '-' + k); }
    var pools = poolsOf(s, fm, stand);
    out.sides = pools;

    pools.forEach(function (conf) {
      var C = { id: conf, name: confNames[conf] || CONF_NAMES[conf] || conf, rounds: [], playIn: null, byes: fm.byes };
      out.conferences[conf] = C;
      var order = out.mode === 'projected' ? ST().poolOrder(save, Y, conf) : null;
      var seeds = out.mode === 'official' ? (s.postseason.seeds[conf] || []) : order || [];
      var seedOf = function (id) { var i = seeds.indexOf(id); return i === -1 ? null : i + 1; };

      // Play-in: seeds Q−1..Q+2 for the last two places
      var pi = null;
      if (fm.playIn && out.mode !== 'empty' && out.mode !== 'none' && out.mode !== 'unplayed') {
        var A = Q - 1, B = Q, c1 = Q + 1, c2 = Q + 2;
        var p78 = slot(conf + '-PI78', 'play-in', conf, A + ' vs ' + B), p910 = slot(conf + '-PI910', 'play-in', conf, c1 + ' vs ' + c2), p8 = slot(conf + '-PI8', 'play-in', conf, 'For the ' + B + ' seed');
        p78.note = 'Winner: ' + A + ' seed'; p910.note = 'Loser eliminated'; p8.note = 'Winner: ' + B + ' seed';
        p8.placeholders = { top: 'Loser of ' + A + ' vs ' + B, bottom: 'Winner of ' + c1 + ' vs ' + c2 };
        var orig = {};       // original seeds Q−1..Q+2 (the postseason's seed list is replaced after the play-in)
        if (out.mode === 'projected') {
          [A, B, c1, c2].forEach(function (n) { if (order[n - 1]) orig[order[n - 1]] = n; });
          p78.top = side(save, Y, order[A - 1], A); p78.bottom = side(save, Y, order[B - 1], B);
          p910.top = side(save, Y, order[c1 - 1], c1); p910.bottom = side(save, Y, order[c2 - 1], c2);
          [p78, p910].forEach(function (x) { x.state = 'projected'; });
        } else {
          var s78 = find(conf + '-PI78'), s910 = find(conf + '-PI910'), s8 = find(conf + '-PI8');
          [s78, s910].forEach(function (sr) { if (sr) { orig[sr.topId] = sr.topSeed; orig[sr.bottomId] = sr.bottomSeed; } });
          if (s78) { p78.top = side(save, Y, s78.topId, A, 0); p78.bottom = side(save, Y, s78.bottomId, B, 0); applySeries(save, s, p78, s78); }
          if (s910) { p910.top = side(save, Y, s910.topId, c1, 0); p910.bottom = side(save, Y, s910.bottomId, c2, 0); applySeries(save, s, p910, s910); }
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
        var list = [];
        if (r === 1) {
          R1.forEach(function (n) {
            var sl = slot(conf + '-R1-' + n, 1, conf, out.roundNames[0]);
            sl.idx = n;
            var lowSeed = fm.positions + 1 - n;
            if (lowSeed > Q) {
              // a first-round bye: no series, no game, no win — the top seed waits for round 2
              sl.bye = true; sl.state = 'bye'; sl.placeholders.bottom = 'First-Round Bye';
              sl.short = 'Advances to ' + (out.roundNames[1] || 'the next round');
              sl.summary = 'First-Round Bye — Advances to ' + (out.roundNames[1] || 'the next round');
              if (out.mode === 'projected' || out.mode === 'official') sl.top = side(save, Y, seeds[n - 1], n, null);
              if (out.mode === 'projected' && sl.top) sl.projected = true;
              list.push(sl);
              return;
            }
            if (out.mode === 'projected' || out.mode === 'official') {
              sl.top = side(save, Y, seeds[n - 1], n, null);
              var low = null;
              if (fm.playIn && lowSeed > fm.auto) {
                // a play-in place: known once that play-in game is decided
                sl.placeholders.bottom = 'Play-In winner';
                if (out.mode === 'official') {
                  var from = lowSeed === Q - 1 ? winnerSide(pi && pi[0]) : winnerSide(pi && pi[2]);
                  if (from) { low = copySide(from); low.seed = lowSeed; }
                }
              } else low = side(save, Y, seeds[lowSeed - 1], lowSeed, null);
              sl.bottom = low;
              if (out.mode === 'projected') sl.state = sl.top ? 'projected' : 'tbd';   // a play-in place is still a projected matchup
            }
            officialSeries(sl);
            list.push(sl);
          });
        } else if (fm.reseed) {
          // reseeded: the matchups exist only once the round before is complete (highest remaining seed v lowest)
          var real = out.mode === 'official' ? s.series.filter(function (x) { return x.conference === conf && x.round === r; })
            .sort(function (x, y) { return (x.topSeed || 99) - (y.topSeed || 99); }) : [];
          var count = tree[r - 1] ? tree[r - 1].length : 1;
          for (var k = 0; k < count; k++) {
            var sr = real[k];
            var sl2 = slot(sr ? sr.id.replace('s' + Y + '-', '') : conf + '-R' + r + '-x' + (k + 1), r, conf, out.roundNames[r - 1]);
            sl2.idx = k + 1; sl2.reseeded = true;
            sl2.placeholders = { top: 'TBD after reseeding', bottom: 'TBD after reseeding' };
            if (sr) { sl2.top = side(save, Y, sr.topId, sr.topSeed); sl2.bottom = side(save, Y, sr.bottomId, sr.bottomSeed); applySeries(save, s, sl2, sr); }
            list.push(sl2);
          }
        } else {
          for (var i = 0; i < prev.length; i += 2) {
            var a = prev[i], b = prev[i + 1], n2 = Math.min(a.idx, b.idx);
            var sl3 = slot(conf + '-R' + r + '-' + n2, r, conf, out.roundNames[r - 1]);
            sl3.idx = n2;
            sl3.top = copySide(advSide(a)); sl3.bottom = copySide(advSide(b));
            if (out.mode === 'projected') {
              // only a bye's top seed is known ahead of the first round
              sl3.top = r === 2 && a.bye ? copySide(a.top) : null; sl3.bottom = r === 2 && b.bye ? copySide(b.top) : null;
              if (sl3.top || sl3.bottom) sl3.projected = true;
            } else if (sl3.top && sl3.bottom) sl3.state = 'pending';
            officialSeries(sl3);
            list.push(sl3);
          }
        }
        C.rounds.push(list);
        prev = list;
      }
      function officialSeries(sl) {
        if (out.mode !== 'official') return;
        var sr = find(sl.key);
        if (sr) {
          // keep each team on its bracket row; the series says who has home court
          if (!sl.top || (sl.top.teamId !== sr.topId && sl.top.teamId !== sr.bottomId)) sl.top = side(save, Y, sr.topId, sr.topSeed);
          if (!sl.bottom || (sl.bottom.teamId !== sr.topId && sl.bottom.teamId !== sr.bottomId)) sl.bottom = side(save, Y, sl.top.teamId === sr.topId ? sr.bottomId : sr.topId, sl.top.teamId === sr.topId ? sr.bottomSeed : sr.topSeed);
          if (sl.top.seed == null) sl.top.seed = seedOf(sl.top.teamId);
          if (sl.bottom.seed == null) sl.bottom.seed = seedOf(sl.bottom.teamId);
          applySeries(save, s, sl, sr);
        } else if (sl.top && sl.bottom) sl.state = 'pending';
      }
      // one-round formats: the pool's top seeds go straight to the Finals
      C.finalists = rounds ? null : seeds.slice(0, fm.split ? 1 : 2).map(function (id, i) { return out.mode === 'official' || out.mode === 'projected' ? side(save, Y, id, i + 1, null) : null; });
    });

    // League Finals: the conference champions, or the league's last two
    var fin = slot('FINALS', 'finals', null, 'League Finals');
    var feeds = [];
    pools.forEach(function (p) {
      var C = out.conferences[p];
      if (C.finalists) feeds = feeds.concat(C.finalists);
      else C.rounds[rounds - 1].forEach(function (sl) { feeds.push(advSide(sl)); });
    });
    if (out.mode === 'official' || !rounds) { fin.top = copySide(feeds[0]); fin.bottom = copySide(feeds[1]); }
    if (out.mode === 'official' && fin.top && fin.bottom) fin.state = 'pending';
    var sf = out.mode === 'official' ? find('FINALS') : null;
    if (sf) {
      if (!fin.top || (fin.top.teamId !== sf.topId && fin.top.teamId !== sf.bottomId)) fin.top = side(save, Y, sf.topId, sf.topSeed);
      if (!fin.bottom || (fin.bottom.teamId !== sf.topId && fin.bottom.teamId !== sf.bottomId)) fin.bottom = side(save, Y, fin.top.teamId === sf.topId ? sf.bottomId : sf.topId);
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
    if (b.format.playIn) stages.push({ name: 'Play-In Tournament', slots: b.sides.reduce(function (a, c) { return a.concat(b.conferences[c].playIn || []); }, []) });
    for (var r = 0; r < b.format.rounds; r++) stages.push({ name: b.roundNames[r], slots: b.sides.reduce(function (a, c) { return a.concat(b.conferences[c].rounds[r].filter(function (x) { return !x.bye; })); }, []) });
    stages.push({ name: 'League Finals', slots: [b.finals] });
    for (var i = 0; i < stages.length; i++) {
      var open = stages[i].slots.filter(function (x) { return x.state !== 'complete'; });
      if (!open.length) continue;
      var started = stages[i].slots.some(function (x) { return x.state === 'active' || x.state === 'complete'; });
      return 'Postseason · ' + stages[i].name + (started ? ' in progress.' : ' up next.');
    }
    return 'Postseason complete.';
  }

  /** Every slot of a bracket, in reading order (play-in, each pool's rounds, finals). */
  function slots(b) {
    var out = [];
    (b.sides || []).forEach(function (c) { var C = b.conferences[c]; if (!C) return; (C.playIn || []).forEach(function (x) { out.push(x); }); C.rounds.forEach(function (r) { r.forEach(function (x) { out.push(x); }); }); });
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
