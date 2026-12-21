/* ==========================================================================
   HOOPS DYNASTY — game summary (model, no DOM)
   The Watch Live "Summary" tab: score by period, game leaders, a team stat
   comparison, game information and the notable events (discipline, injuries,
   clutch plays).

   Everything is read from the game's own record; nothing is generated:
     - events: the engine events revealed so far (live: up to the playback
       position; finished: all of them), or null when the game kept its box
       score only. Period scores, lead changes, ties, largest leads,
       technicals, flagrants, ejections and the notable events come from them.
     - box: the box score shown with those events (HDEngine.box / HDGameLog.box).
       Leaders and the stat comparison come from it.
   With no events, the period scores, lead changes, ties and largest leads
   come from the box / record instead; counts the box can't give are null
   ("—"), never guessed. The same finished game gives the same summary
   whether it was watched or simulated: both store the same events and box.

     HDGameSummary.build({ events, upto, box, regPeriods, version, extra: { leadChanges, ties },
                           name(key) -> short name, abbr(t) -> team abbreviation }) -> summary
     HDGameSummary.leader(box, cat) -> [leader | null, leader | null]   cat: CATS
   Lead changes follow the engine: only when the lead passes from one team to
   the other (a tie alone isn't one); a tie counts each time the score is
   tied after a basket (never the opening 0–0).

   Notable events ({ seq, period, label, clock, team, kind, type, text }), in game order:
     kind 'discipline': technicals, flagrants, ejections, foul-outs.
     kind 'injury':     a player leaves the game hurt (engine 'injury' events, version 14+).
     kind 'clutch':     in "clutch time" (the last CLUTCH.window of the final regulation period
                        or any overtime): a basket or free throw that puts a team ahead
                        ('Go-ahead') or ties it ('Game-tying'); once the game is over, the play
                        that put the winner ahead for good becomes 'Game-winner' when it came in
                        clutch time; a block or steal in the last CLUTCH.stopWindow with the
                        game within CLUTCH.stopMargin points ('Clutch block' / 'Clutch steal').
   All of it is read from the revealed events (live playback never shows a game-winner before
   the final buzzer).
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDGameSummary = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CATS = [['pts', 'PTS', 'Points'], ['reb', 'REB', 'Rebounds'], ['ast', 'AST', 'Assists'], ['stl', 'STL', 'Steals'], ['blk', 'BLK', 'Blocks']];

  // [key, label, kind]: 'pct' rows are [made, attempts]; 'count' rows read one total
  var COMPARE = [
    ['fg', 'Field goal %', 'pct', 'fg', 'fga'], ['tp', 'Three-point %', 'pct', 'tp', 'tpa'], ['ft', 'Free throw %', 'pct', 'ft', 'fta'],
    ['reb', 'Total rebounds', 'count'], ['orb', 'Offensive rebounds', 'count'], ['drb', 'Defensive rebounds', 'count'],
    ['ast', 'Assists', 'count'], ['stl', 'Steals', 'count'], ['blk', 'Blocks', 'count'], ['tov', 'Turnovers', 'count'], ['pf', 'Personal fouls', 'count'],
    ['paint', 'Points in the paint', 'count'], ['fastBreak', 'Fast-break points', 'count'], ['second', 'Second-chance points', 'count'],
    ['bench', 'Bench points', 'count'], ['offTO', 'Points off turnovers', 'count']
  ];

  var CLUTCH = { window: 1200, stopWindow: 240, stopMargin: 3 };   // tenths of a second; points
  function Inj() { return typeof module === 'object' && module.exports ? require('./injuries.js') : (typeof self !== 'undefined' ? self.HDInjuries : null); }

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function periodShort(p, reg) { return p <= reg ? 'Q' + p : (p - reg === 1 ? 'OT' : (p - reg) + 'OT'); }
  function clock(tenths) {
    var t = Math.max(0, Math.round(tenths || 0));
    if (t < 600) return Math.floor(t / 10) + '.' + (t % 10);
    var sec = Math.floor(t / 10), s = sec % 60;
    return Math.floor(sec / 60) + ':' + (s < 10 ? '0' : '') + s;
  }

  /** Each team's leader in a category: the highest total, ties broken by box order
      (starters first, then the bench in rotation order). null when nobody has one. */
  function leader(box, cat) {
    return box.map(function (side) {
      var best = null, tied = 0;
      side.lines.forEach(function (l, i) {
        var v = cat === 'reb' ? (num(l.reb) != null ? l.reb : (l.orb || 0) + (l.drb || 0)) : num(l[cat]);
        if (!v || v <= 0) return;
        if (!best || v > best.value) { best = { index: i, line: l, value: v }; tied = 0; }
        else if (v === best.value) tied++;
      });
      if (best) best.tied = tied;
      return best;
    });
  }

  function compare(box) {
    var a = box[0].totals, h = box[1].totals;
    return COMPARE.map(function (c) {
      if (c[2] === 'pct') {
        var vals = [a, h].map(function (t) {
          var m = num(t[c[3]]), at = num(t[c[4]]);
          if (m == null || at == null) return { text: '—', value: null, detail: null };
          return at ? { text: (m / at * 100).toFixed(1) + '%', value: m / at * 100, detail: m + '-' + at } : { text: '—', value: null, detail: '0-0' };
        });
        // percentages: the bar is the percentage itself
        vals.forEach(function (v) { v.bar = v.value == null ? 0 : v.value / 100; });
        return { key: c[0], label: c[1], kind: 'pct', values: vals };
      }
      var raw = [a, h].map(function (t) { return c[0] === 'reb' && num(t.reb) == null ? (num(t.orb) != null && num(t.drb) != null ? t.orb + t.drb : null) : num(t[c[0]]); });
      // counting stats: both teams on one scale (the larger total fills the bar)
      var max = Math.max(raw[0] || 0, raw[1] || 0);
      return { key: c[0], label: c[1], kind: 'count', values: raw.map(function (v) { return { text: v == null ? '—' : String(v), value: v, bar: v == null || !max ? 0 : v / max }; }) };
    });
  }

  function notableText(e, name, abbr) {
    var who = function (k, t) { return name(k) + ' (' + abbr(t) + ')'; };
    switch (e.t) {
      case 'tech': return e.k === 'coach' ? abbr(e.tm) + ' head coach receives a technical foul.' : who(e.p1, e.tm) + (e.k === 'double' ? ' receives a double technical foul.' : ' receives a technical foul.');
      case 'eject': return e.k === 'coach' ? abbr(e.tm) + ' head coach is ejected (2 T).' : who(e.p1, e.tm) + ' is ejected (2 T).';
      case 'foulOut': return who(e.p1, e.tm) + ' fouls out (' + e.v + ' PF).';
      case 'foul':
        if (e.k === 'excessive timeout') return who(e.p1, e.tm) + ' is called for a technical foul (excessive timeout).';
        return who(e.p1, e.tm) + ' commits a Flagrant 1 foul' + (e.p2 ? ' on ' + name(e.p2) : '') + '.';
    }
    return '';
  }
  function injuryText(e, who) {
    var I = Inj();
    return who + ' leaves the game with ' + (I ? I.describe(e.k, e.v2) : 'an injury') + '.';
  }
  // a scoring play in clutch time: 'go' (go-ahead), 'tie' or 'win' (the game-winner)
  function clutchText(e, how, who, abbr, score) {
    var t = e.tm, mine = t === 0 ? score[0] : score[1], theirs = t === 0 ? score[1] : score[0];
    var line = abbr(t) + '\u00a0' + mine + '–\u2060' + theirs, ft = e.t === 'ft', shot = e.st || (e.pts === 3 ? 'three-pointer' : 'basket');
    if (how === 'tie') return who + ' ties it at ' + mine + (ft ? ' at the line.' : ' with a ' + shot + '.');
    if (how === 'win') return who + (ft ? ' makes the game-winning free throw, ' : ' hits the game-winning ' + shot + (e.c === 0 ? ' at the buzzer' : '') + ', ') + line + '.';
    return who + (ft ? ' makes a go-ahead free throw, ' : ' hits a go-ahead ' + shot + ', ') + line + '.';
  }
  function stopText(e, who, abbr, score) {
    var d = e.tm === 0 ? score[0] - score[1] : score[1] - score[0];
    return who + (e.t === 'block' ? ' blocks a shot' : ' comes up with a steal') +
      (d === 0 ? ' with the game tied.' : ' with ' + abbr(e.tm) + (d > 0 ? ' up ' : ' down ') + Math.abs(d) + '.');
  }
  function notableType(e) {
    if (e.t === 'tech') return e.k === 'coach' ? 'Coach technical' : 'Technical foul';
    if (e.t === 'eject') return 'Ejection';
    if (e.t === 'foulOut') return 'Fouled out';
    if (e.t === 'foul' && e.k === 'excessive timeout') return 'Technical foul';
    if (e.t === 'foul' && e.k === 'flagrant 1') return 'Flagrant 1';
    return null;
  }

  function build(o) {
    var reg = o.regPeriods || 4, box = o.box, ev = o.events;
    var name = o.name || function (k) { return k; }, abbr = o.abbr || function (t) { return String(t); };
    var out = { regPeriods: reg, periods: [[], []], labels: [], score: [0, 0], fromEvents: !!ev };
    var info = { leadChanges: null, ties: null, largest: [null, null], technicals: null, flagrants: null, ejections: null, ot: 0 };
    var notable = [];

    if (ev) {
      var upto = Math.min(o.upto == null ? ev.length : o.upto, ev.length);
      var pa = 0, ph = 0, last = null, maxP = 0, tech = 0, flag = 0, ej = 0;
      var took = [-1, -1];                       // the notable index of the play that last put each team ahead (-1: not a clutch play)
      var who = function (k, t) { return name(k) + ' (' + abbr(t) + ')'; };
      info.leadChanges = 0; info.ties = 0; info.largest = [0, 0];
      for (var i = 0; i < upto; i++) {
        var e = ev[i];
        if (e.p > maxP) { maxP = e.p; }
        if (e.p > 0) {
          for (var q = out.periods[0].length; q < e.p; q++) { out.periods[0].push(0); out.periods[1].push(0); }
        }
        var clutch = e.p >= reg && typeof e.c === 'number';
        if (typeof e.a === 'number' && typeof e.h === 'number' && (e.a !== pa || e.h !== ph)) {
          var before = pa - ph, after = e.a - e.h, side = after > 0 ? 0 : after < 0 ? 1 : null;
          if (side !== null && !(before > 0 ? side === 0 : before < 0 ? side === 1 : false)) took[side] = -1;     // a new lead
          if (clutch && e.c <= CLUTCH.window && (e.t === 'shot' || e.t === 'ft') && e.r === 1 && (e.tm === 0 || e.tm === 1)) {
            var bt = e.tm === 0 ? before : -before, at = e.tm === 0 ? after : -after;
            var how = bt <= 0 && at > 0 ? 'go' : bt < 0 && at === 0 ? 'tie' : null;
            if (how) {
              if (how === 'go') took[e.tm] = notable.length;
              notable.push({ seq: e.s, period: e.p, label: periodShort(e.p, reg), clock: clock(e.c), team: e.tm, kind: 'clutch', type: how === 'go' ? 'Go-ahead' : 'Game-tying', text: clutchText(e, how, who(e.p1, e.tm), abbr, [e.a, e.h]) });
            }
          }
          if (e.p > 0) { out.periods[0][e.p - 1] += e.a - pa; out.periods[1][e.p - 1] += e.h - ph; }
          pa = e.a; ph = e.h;
          var diff = pa - ph, lead = diff > 0 ? 0 : diff < 0 ? 1 : null;
          if (diff > 0) info.largest[0] = Math.max(info.largest[0], diff); else if (diff < 0) info.largest[1] = Math.max(info.largest[1], -diff);
          if (lead === null) info.ties++;
          else if (last !== null && lead !== last) info.leadChanges++;
          if (lead !== null) last = lead;
        }
        var type = notableType(e);
        if (type) {
          if (e.t === 'tech' || type === 'Technical foul') tech++;
          if (type === 'Flagrant 1') flag++;
          if (e.t === 'eject') ej++;
          notable.push({ seq: e.s, period: e.p, label: periodShort(e.p, reg), clock: clock(e.c), team: e.tm, kind: 'discipline', type: type, text: notableText(e, name, abbr) });
        } else if (e.t === 'injury' && e.p1) {
          notable.push({ seq: e.s, period: e.p, label: periodShort(e.p, reg), clock: clock(e.c), team: e.tm, kind: 'injury', type: 'Injury', text: injuryText(e, who(e.p1, e.tm)) });
        } else if ((e.t === 'block' || e.t === 'steal') && e.p1 && clutch && e.c <= CLUTCH.stopWindow && Math.abs(pa - ph) <= CLUTCH.stopMargin) {
          notable.push({ seq: e.s, period: e.p, label: periodShort(e.p, reg), clock: clock(e.c), team: e.tm, kind: 'clutch', type: e.t === 'block' ? 'Clutch block' : 'Clutch steal', text: stopText(e, who(e.p1, e.tm), abbr, [pa, ph]) });
        } else if (e.t === 'gameEnd' && pa !== ph) {
          var w = pa > ph ? 0 : 1, gw = took[w] >= 0 ? notable[took[w]] : null;
          if (gw) { var ge = ev.filter(function (x) { return x.s === gw.seq; })[0]; gw.type = 'Game-winner'; gw.text = clutchText(ge, 'win', who(ge.p1, ge.tm), abbr, [ge.a, ge.h]); }
        }
      }
      out.score = [pa, ph];
      info.technicals = tech; info.flagrants = flag; info.ejections = ej;
      info.ot = Math.max(0, maxP - reg);
    } else {
      // box score only (older league games)
      // a finished game: every period either side played counts for both (the engine opens no entry for a
      // side that scores nothing in a period, e.g. a scoreless overtime), so missing entries are 0
      var played = Math.max.apply(null, box.map(function (s) { return (s.periods || []).length; }));
      out.periods = box.map(function (s) { var r = []; for (var k = 0; k < played; k++) r.push((s.periods || [])[k] || 0); return r; });
      out.score = box.map(function (s) { return s.totals.pts; });
      var x = o.extra || {};
      info.leadChanges = num(x.leadChanges); info.ties = num(x.ties);
      info.largest = box.map(function (s) { return num(s.totals.largestLead); });
      info.ot = Math.max(0, Math.max(out.periods[0].length, out.periods[1].length) - reg);
      if ((o.version || 0) >= 10) {
        // technicals and ejections are in the box from engine version 10; flagrants only in the events
        info.technicals = 0; info.ejections = 0;
        box.forEach(function (s) {
          s.lines.forEach(function (l) { info.technicals += l.tf || 0; if ((l.tf || 0) >= 2) info.ejections++; });
          info.technicals += s.totals.coachTech || 0; if ((s.totals.coachTech || 0) >= 2) info.ejections++;
        });
      }
    }
    // regulation columns always show; overtime columns once played. Not started: null ("—")
    var n = Math.max(reg, out.periods[0].length, out.periods[1].length);
    for (var p = 1; p <= n; p++) out.labels.push(periodShort(p, reg));
    out.periods = out.periods.map(function (list) { var r = []; for (var k = 0; k < n; k++) r.push(k < list.length ? list[k] : null); return r; });
    out.info = info;
    out.notable = notable;
    out.compare = compare(box);
    out.leaders = {};
    CATS.forEach(function (c) { out.leaders[c[0]] = leader(box, c[0]); });
    return out;
  }

  return { CLUTCH: CLUTCH, CATS: CATS, COMPARE: COMPARE, build: build, leader: leader, compare: compare };
});
