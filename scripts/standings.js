/* ==========================================================================
   HOOPS DYNASTY — standings service (the one source of truth)
   Every number comes from the season's completed regular-season games in
   save.schedule (the same records the Schedule tab and the game engine
   write). Nothing is stored separately, so standings can't drift; results
   are cached per season and invalidated by a fingerprint of the results.

     HDStandings.compute(save, seasonYear) -> {
       seasonYear, played, provisional, complete,
       format: { key, perConf, auto, playIn, byes, split },   per qualification pool (HDPlayoffFormat): perConf =
                                                              places incl. play-in, auto = direct places, byes
       teams: { id: row }, conferences: [{ id, name, order: [ids] }], divisions: [{ id, name, conference, order }],
       league: { order: [ids] }                               every team, the same rules (league-wide seeding)
     }
     row = { id, name, abbr, logo, colors, conference, division, w, l, gp, pct, pf, pa, ppg, diff,
             l10: {w,l}, streak: {type,count}, vs500: {w,l}, conf: {w,l}, div: {w,l}, home: {w,l}, away: {w,l},
             remaining, confRank, leagueRank, poolRank, divRank, seedStatus: 'auto'|'play-in'|'out', bye, divLeader,
             clinch: 'z'|'b'|'y'|'x'|'p'|'e'|null, clinched: { z, b, y, x, p, e } }   each condition on its own (clinch
             shows the strongest one). poolRank = confRank when the playoffs split by conference, leagueRank otherwise;
             seedStatus and bye follow it.

   Conference and division names, assignments and the playoff format are
   the season's own (its schedule snapshot), so history never changes when
   the league is later edited.

   RANKING — overall winning percentage (exact fractions), then ties:
     Two teams:   1 head-to-head win %
                  2 division leader over a non-leader
                  3 division win % (same division only)
                  4 conference win %
                  5 win % vs. postseason-eligible teams in own conference
                  6 win % vs. postseason-eligible teams in the other conference
                  7 point differential
     Three+ teams: 1 division leader over non-leaders
                  2 combined head-to-head win % among the tied teams
                  3 division win % (all in one division only)
                  4 conference win %
                  5 win % vs. postseason-eligible teams in own conference
                  6 point differential
     A criterion that splits a multi-team tie separates it into groups;
     each group that's still tied starts over (two-team rules for two).
     Unresolved after everything: a fixed drawing of lots (seeded by the
     dynasty, season and team), the same every time.
     Division rankings use the same rules without "division leader".
     Postseason-eligible = the pool's postseason places (direct + play-in;
     the conference's, or the league's when seeding is league-wide) from a
     first ranking pass without criteria 5–6. League rankings use the
     conference rules without "division leader".

   CLINCHING — only when mathematically certain (ties counted against):
     z first seed, b first-round bye (formats with byes), y division, x direct
     playoff place, p at least the play-in (play-in formats), e eliminated from
     the postseason — within the team's pool (conference, or the league).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDStandings = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // the pre-settings formats (kept for callers that still name one)
  var FORMATS = {
    'play-in': { perConf: 10, auto: 6, playIn: 4 },
    'sixteen': { perConf: 8, auto: 8, playIn: 0 },
    'eight': { perConf: 4, auto: 4, playIn: 0 }
  };
  var PF = function () { return typeof self !== 'undefined' && self.HDPlayoffFormat ? self.HDPlayoffFormat : typeof require === 'function' ? require('./playoff-format.js') : null; };
  // a season's qualification rules per pool
  function poolFormat(s) {
    var f = PF().ofSeason(s), P = Math.pow(2, f.split ? f.rounds - 1 : f.rounds), b = f.split ? f.byes / 2 : f.byes, Q = P - b;
    return { key: f.legacy || 'custom', perConf: Q + (f.playIn ? 2 : 0), auto: f.playIn ? Q - 2 : Q, playIn: f.playIn ? 4 : 0, byes: b, split: f.split };
  }
  var CONF_NAMES = { east: 'Eastern Conference', west: 'Western Conference' };
  var DIV_NAMES = { atlantic: 'Atlantic Division', central: 'Central Division', southeast: 'Southeast Division', northwest: 'Northwest Division', pacific: 'Pacific Division', southwest: 'Southwest Division' };

  function rec() { return { w: 0, l: 0 }; }
  function pct(r) { return r.w + r.l ? r.w / (r.w + r.l) : null; }
  function hash(str) { var h = 2166136261 >>> 0; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }

  var cache = {};

  function seasonOf(save, Y) { var s = save.schedule && save.schedule.seasons; return s ? s[Y == null ? save.calendar.seasonYear : Y] || null : null; }

  function compute(save, seasonYear) {
    var Y = seasonYear == null ? save.calendar.seasonYear : seasonYear, s = seasonOf(save, Y);
    if (!s) return null;
    var regular = s.games.filter(function (g) { return g.phase === 'regular'; });
    var done = regular.filter(function (g) { return g.status === 'final'; });
    var sig = save.id + ':' + Y + ':' + done.length + ':' + done.reduce(function (a, g) { return a + g.awayScore * 3 + g.homeScore; }, 0) + ':' + regular.length;
    if (cache[save.id + ':' + Y] && cache[save.id + ':' + Y].sig === sig) return cache[save.id + ':' + Y].value;
    var value = build(save, s, regular, done);
    cache[save.id + ':' + Y] = { sig: sig, value: value };
    return value;
  }
  function invalidate() { cache = {}; }

  function build(save, s, regular, done) {
    var Y = s.seasonYear, ids = Object.keys(s.teams);
    var format = poolFormat(s);
    var rows = {};
    ids.forEach(function (id) {
      var t = s.teams[id];
      rows[id] = { id: id, name: t.fullName, abbr: t.abbreviation, logo: t.logo, colors: t.colors, conference: t.conference, division: t.division || null,
        w: 0, l: 0, gp: 0, pf: 0, pa: 0, results: [], h2h: {}, conf: rec(), div: rec(), home: rec(), away: rec(), remaining: 0 };
    });
    regular.forEach(function (g) {
      if (g.status !== 'final' && g.status !== 'canceled') { if (rows[g.homeId]) rows[g.homeId].remaining++; if (rows[g.awayId]) rows[g.awayId].remaining++; }
    });
    done.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.time < b.time ? -1 : a.time > b.time ? 1 : a.id < b.id ? -1 : 1; }).forEach(function (g) {
      var h = rows[g.homeId], a = rows[g.awayId];
      if (!h || !a) return;
      var homeWon = g.homeScore > g.awayScore;
      [[h, a, g.homeScore, g.awayScore, homeWon, true], [a, h, g.awayScore, g.homeScore, !homeWon, false]].forEach(function (x) {
        var me = x[0], op = x[1], won = x[4];
        me.gp++; me.pf += x[2]; me.pa += x[3];
        if (won) me.w++; else me.l++;
        (x[5] ? me.home : me.away)[won ? 'w' : 'l']++;
        if (me.conference === op.conference) me.conf[won ? 'w' : 'l']++;
        if (me.division && me.division === op.division) me.div[won ? 'w' : 'l']++;
        var hh = me.h2h[op.id] || (me.h2h[op.id] = { w: 0, l: 0, pf: 0, pa: 0 });
        hh[won ? 'w' : 'l']++;
        me.results.push({ opp: op.id, win: won, home: x[5] });
      });
    });
    ids.forEach(function (id) {
      var r = rows[id];
      r.pct = pct(r); r.ppg = r.gp ? r.pf / r.gp : null; r.diff = r.pf - r.pa;
      var last = r.results.slice(-10);
      r.l10 = { w: last.filter(function (x) { return x.win; }).length, l: last.filter(function (x) { return !x.win; }).length };
      var k = 0, type = null;
      for (var i = r.results.length - 1; i >= 0; i--) { var t = r.results[i].win ? 'W' : 'L'; if (!type) type = t; if (t !== type) break; k++; }
      r.streak = { type: type, count: k };
    });
    // vs .500: opponents' CURRENT win % (>= .500 with at least one game)
    ids.forEach(function (id) {
      var r = rows[id], v = rec();
      r.results.forEach(function (x) { var o = rows[x.opp]; if (o.pct != null && o.pct >= 0.5) v[x.win ? 'w' : 'l']++; });
      r.vs500 = v;
    });

    var confIds = []; ids.forEach(function (id) { if (confIds.indexOf(rows[id].conference) === -1) confIds.push(rows[id].conference); });
    var order = { east: 0, west: 1 }; confIds.sort(function (a, b) { return (order[a] == null ? 9 : order[a]) - (order[b] == null ? 9 : order[b]) || String(a).localeCompare(String(b)); });
    var divIds = []; ids.forEach(function (id) { var d = rows[id].division; if (d && divIds.indexOf(d) === -1) divIds.push(d); });
    var DIV_ORDER = ['atlantic', 'central', 'southeast', 'northwest', 'pacific', 'southwest'];
    divIds.sort(function (a, b) { var x = DIV_ORDER.indexOf(a), y = DIV_ORDER.indexOf(b); return (x === -1 ? 99 : x) - (y === -1 ? 99 : y) || a.localeCompare(b); });
    var played = done.length, provisional = played === 0;
    var ctx = { rows: rows, Y: Y, saveId: save.id, eligible: null, leaders: {} };

    function confMembers(c) { return ids.filter(function (id) { return rows[id].conference === c; }); }
    function divMembers(d) { return ids.filter(function (id) { return rows[id].division === d; }); }

    // pass 1: without the postseason-eligible criteria
    divIds.forEach(function (d) { var o = rank(divMembers(d), ctx, 'division'); ctx.leaders[o[0]] = true; });
    var pre = {};
    confIds.forEach(function (c) { pre[c] = rank(confMembers(c), ctx, 'conference'); });
    ctx.eligible = {};
    if (format.split) confIds.forEach(function (c) { pre[c].slice(0, format.perConf).forEach(function (id) { ctx.eligible[id] = true; }); });
    else rank(ids, ctx, 'league').slice(0, format.perConf).forEach(function (id) { ctx.eligible[id] = true; });
    // pass 2: full criteria
    ctx.leaders = {};
    var divisions = divIds.map(function (d) {
      var o = rank(divMembers(d), ctx, 'division');
      ctx.leaders[o[0]] = true;
      o.forEach(function (id, i) { rows[id].divRank = provisional ? null : i + 1; });
      var meta = (save.league && save.league.divisions || []).filter(function (x) { return x.id === d; })[0];
      return { id: d, name: (meta && meta.name) || DIV_NAMES[d] || d, conference: rows[o[0]].conference, order: provisional ? alpha(o, rows) : o };
    });
    var conferences = confIds.map(function (c) {
      var o = rank(confMembers(c), ctx, 'conference');
      o.forEach(function (id, i) {
        var r = rows[id];
        r.confRank = provisional ? null : i + 1;
        r.divLeader = !provisional && !!ctx.leaders[id];
      });
      var meta = (save.league && save.league.conferences || []).filter(function (x) { return x.id === c; })[0];
      return { id: c, name: (meta && meta.name) || CONF_NAMES[c] || c, order: provisional ? alpha(o, rows) : o };
    });
    var lo = rank(ids, ctx, 'league');
    lo.forEach(function (id, i) { rows[id].leagueRank = provisional ? null : i + 1; });
    var league = { order: provisional ? alpha(lo, rows) : lo };
    // qualification by pool: each conference, or the whole league
    var pools = format.split ? conferences : [league];
    pools.forEach(function (pl) {
      pl.order.forEach(function (id, i) {
        var r = rows[id];
        r.poolRank = provisional ? null : i + 1;
        r.seedStatus = provisional ? null : i < format.auto ? 'auto' : i < format.perConf ? 'play-in' : 'out';
        r.bye = !provisional && i < format.byes;
      });
    });
    var complete = regular.length > 0 && regular.every(function (g) { return g.status === 'final' || g.status === 'canceled'; });
    clinch(rows, pools, divisions, format, complete, provisional);
    ids.forEach(function (id) { delete rows[id].results; });
    return { seasonYear: Y, played: played, provisional: provisional, complete: complete, format: format,
      teams: rows, conferences: conferences, divisions: divisions, league: league };
  }
  function alpha(list, rows) { return list.slice().sort(function (a, b) { return rows[a].name.localeCompare(rows[b].name); }); }

  /* --- ranking -------------------------------------------------------------------- */

  // exact comparison of winning percentages (no rounding)
  function cmpPct(a, b) {
    var ga = a.w + a.l, gb = b.w + b.l;
    var x = ga ? a.w * gb : 0, y = gb ? b.w * ga : 0;
    if (!ga && !gb) return 0;
    if (!ga) return b.w > 0 ? 1 : 0;           // 0-0 vs. a team with wins: below; vs. winless: level
    if (!gb) return a.w > 0 ? -1 : 0;
    return y - x;                               // negative: a ahead
  }

  function rank(list, ctx, scope) {
    var rows = ctx.rows;
    var sorted = list.slice().sort(function (a, b) { return cmpPct(rows[a], rows[b]); });
    var out = [], i = 0;
    while (i < sorted.length) {
      var j = i + 1;
      while (j < sorted.length && cmpPct(rows[sorted[i]], rows[sorted[j]]) === 0) j++;
      out = out.concat(resolve(sorted.slice(i, j), ctx, scope));
      i = j;
    }
    return out;
  }

  function wl(r) { return r.w + r.l ? r.w / (r.w + r.l) : -1; }
  function h2hPct(ctx, id, against) {
    var r = { w: 0, l: 0 };
    against.forEach(function (o) { if (o === id) return; var x = ctx.rows[id].h2h[o]; if (x) { r.w += x.w; r.l += x.l; } });
    return wl(r);
  }
  function vsEligible(ctx, id, sameConf) {
    var me = ctx.rows[id], r = { w: 0, l: 0 };
    Object.keys(me.h2h).forEach(function (o) {
      if (!ctx.eligible[o] || (ctx.rows[o].conference === me.conference) !== sameConf) return;
      r.w += me.h2h[o].w; r.l += me.h2h[o].l;
    });
    return wl(r);
  }

  function criteria(group, ctx, scope) {
    var rows = ctx.rows, two = group.length === 2;
    var sameDiv = group.every(function (id) { return rows[id].division && rows[id].division === rows[group[0]].division; });
    var c = [];
    var leader = scope === 'conference' ? function (id) { return ctx.leaders[id] ? 1 : 0; } : null;
    if (two) {
      c.push(function (id) { return h2hPct(ctx, id, group); });
      if (leader) c.push(leader);
      if (sameDiv) c.push(function (id) { return wl(rows[id].div); });
      c.push(function (id) { return wl(rows[id].conf); });
      if (ctx.eligible) { c.push(function (id) { return vsEligible(ctx, id, true); }); c.push(function (id) { return vsEligible(ctx, id, false); }); }
    } else {
      if (leader) c.push(leader);
      c.push(function (id) { return h2hPct(ctx, id, group); });
      if (sameDiv) c.push(function (id) { return wl(rows[id].div); });
      c.push(function (id) { return wl(rows[id].conf); });
      if (ctx.eligible) c.push(function (id) { return vsEligible(ctx, id, true); });
    }
    c.push(function (id) { return rows[id].diff; });
    return c;
  }

  function resolve(group, ctx, scope) {
    if (group.length < 2) return group.slice();
    var crit = criteria(group, ctx, scope);
    for (var k = 0; k < crit.length; k++) {
      var f = crit[k], vals = {};
      group.forEach(function (id) { vals[id] = f(id); });
      var distinct = [];
      group.forEach(function (id) { if (distinct.indexOf(vals[id]) === -1) distinct.push(vals[id]); });
      if (distinct.length === 1) continue;
      distinct.sort(function (a, b) { return b - a; });
      var out = [];
      distinct.forEach(function (v) { out = out.concat(resolve(group.filter(function (id) { return vals[id] === v; }), ctx, scope)); });
      return out;
    }
    // drawing of lots: fixed for this dynasty, season and team
    return group.slice().sort(function (a, b) { return hash(ctx.saveId + ':' + ctx.Y + ':lots:' + a) - hash(ctx.saveId + ':' + ctx.Y + ':lots:' + b) || (a < b ? -1 : 1); });
  }

  /* --- clinching ------------------------------------------------------------------- */

  function clinch(rows, pools, divisions, format, complete, provisional) {
    Object.keys(rows).forEach(function (id) { rows[id].clinch = null; rows[id].clinched = { z: false, b: false, y: false, x: false, p: false, e: false }; });
    if (provisional) return;
    function maxW(r) { return r.w + r.remaining; }
    // clinched a top-N place: fewer than N rivals can reach this team's current wins
    function clinchedTop(r, members, n) {
      if (complete) return r.poolRank <= n;
      return members.filter(function (o) { return o !== r.id && maxW(rows[o]) >= r.w; }).length < n;
    }
    // eliminated: N rivals already have more wins than this team can reach
    function eliminatedTop(r, members, n) {
      if (complete) return r.poolRank > n;
      return members.filter(function (o) { return o !== r.id && rows[o].w > maxW(r); }).length >= n;
    }
    pools.forEach(function (c) {
      c.order.forEach(function (id) {
        var r = rows[id], f = r.clinched;
        f.z = clinchedTop(r, c.order, 1);
        f.e = !f.z && eliminatedTop(r, c.order, format.perConf);
        f.b = format.byes > 0 && !f.e && clinchedTop(r, c.order, format.byes);
        f.y = !f.e && !!r.division && divisionClinched(r, divisions);
        f.x = f.z || (!f.e && clinchedTop(r, c.order, format.auto));
        f.p = !!format.playIn && (f.x || (!f.e && clinchedTop(r, c.order, format.perConf)));
        if (f.z) r.clinch = 'z';
        else if (f.b) r.clinch = 'b';
        // a division title doesn't guarantee a playoff place: elimination shows first
        else if (eliminatedTop(r, c.order, format.perConf)) r.clinch = 'e';
        else if (r.division && divisionClinched(r, divisions)) r.clinch = 'y';
        else if (clinchedTop(r, c.order, format.auto)) r.clinch = 'x';
        else if (format.playIn && clinchedTop(r, c.order, format.perConf)) r.clinch = 'p';
      });
    });
    function divisionClinched(r, divs) {
      var d = divs.filter(function (x) { return x.id === r.division; })[0];
      if (!d) return false;
      if (complete) return d.order[0] === r.id;
      return d.order.every(function (o) { return o === r.id || maxW(rows[o]) < r.w; });
    }
  }

  var LEGEND = { z: 'Clinched first seed', b: 'Clinched a first-round bye', y: 'Clinched division', x: 'Clinched a playoff berth', p: 'Clinched at least a play-in berth', e: 'Eliminated from postseason contention' };

  /** Conference order (seeds) for postseason seeding — the same ranking the table shows. */
  function conferenceOrder(save, seasonYear, conf) {
    var st = compute(save, seasonYear);
    var c = st && st.conferences.filter(function (x) { return x.id === conf; })[0];
    return c ? c.order.slice() : [];
  }

  /** League-wide order (every team, the same tiebreakers): league-wide seeding. */
  function leagueOrder(save, seasonYear) {
    var st = compute(save, seasonYear);
    return st ? st.league.order.slice() : [];
  }
  /** A qualification pool's order: a conference id, or 'league'. */
  function poolOrder(save, seasonYear, pool) { return pool === 'league' ? leagueOrder(save, seasonYear) : conferenceOrder(save, seasonYear, pool); }

  /** Keep save.standings (dashboard, morale, …) in step: conference ranks. */
  function syncLegacy(save) {
    var st = compute(save);
    if (!st || !save.standings) return;
    Object.keys(save.standings).forEach(function (id) { var r = st.teams[id]; save.standings[id].conferenceRank = r ? r.confRank : null; });
  }

  function fmtRec(r) { return r.w + '–' + r.l; }
  function fmtPct(p) { return p == null ? '—' : p >= 1 ? '1.000' : p.toFixed(3).replace(/^0/, ''); }

  return { FORMATS: FORMATS, LEGEND: LEGEND, compute: compute, invalidate: invalidate, conferenceOrder: conferenceOrder, leagueOrder: leagueOrder, poolOrder: poolOrder, poolFormat: poolFormat, syncLegacy: syncLegacy, rank: rank, cmpPct: cmpPct, fmtRec: fmtRec, fmtPct: fmtPct };
});
