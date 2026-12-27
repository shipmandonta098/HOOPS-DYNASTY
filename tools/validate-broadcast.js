#!/usr/bin/env node
/* Dev tool: Broadcast play-by-play (scripts/pbp-broadcast.js). Plays real games
   (regular season, overtime, playoff, Commissioner-forced streams) and checks:
     · every field goal attempt and free throw is one attempt row then one result row
       from the same event; the attempt shows the score before it, the result the
       score after; only a made shot or free throw scores; no event gets two results
     · an attempt never gives the outcome away (no make / miss / block / assist /
       foul / points words) and a fouled missed shot's attempt comes before the foul
     · the result carries the official statistical line (HDPlayByPlay.describe):
       the same points, the same assist (and only when the engine credited one),
       a blocked shot names the blocker the engine recorded
     · context: "way downtown" only from 28 feet; pull-up / fade / step-back / catch
       and shoot / corner only when the engine chose that shot; "well defended" only
       on a contested look (version 23: contest level q 2+); "wide open" / "has all
       day" / "clear path" only at q 0 and "heavily contested" only at q 3 (never in
       an older game, which has no q), a pass to a "wide-open" teammate only when the
       engine marked it (o 1); clutch lines only in the last 24 seconds of the final
       period or overtime with the shot able to tie or lead; a game-winner only when
       that shot won the game, "the game is over" only when the shooter's team lost
     · pronouns: she / he only for players recorded F / M, never for anyone else
     · variety: weighted, rarely the same reaction twice in a row
     · deterministic, and the same rows live (only the events so far) as afterwards;
       rows never change the events; Standard (describe) is untouched
     node tools/validate-broadcast.js [games=120] */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var PBP = require('../scripts/play-by-play.js');
var B = require('../scripts/pbp-broadcast.js');

var N = Number(process.argv[2]) || 120;
var save = D.createDynasty({ leagueName: 'Broadcast League', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'broadcast-1' }, F);
var all = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; });
var problems = [], n = { games: 0, shots: 0, fts: 0, fouled: 0, ot: 0, playoff: 0, forced: 0, winners: 0, over: 0, clutch: 0, blocks: 0, assists: 0, she: 0, he: 0, they: 0, repeats: 0, pairs: 0 };
function prob(tag, e, m) { if (problems.length < 40) problems.push(tag + ' #' + (e ? e.s + ' ' + e.t : '') + ': ' + m); else problems.length++; }
function ok(c, m) { if (!c) prob('check', null, m); }

// gender by player key: a fixed mix of F / M / none, so every pronoun path is exercised
function genderOf(k) { var p = k.split(':'), x = (Number(p[0]) * 7 + Number(p[1])) % 3; return x === 0 ? 'F' : x === 1 ? 'M' : null; }
function ctxFor(st) {
  return { name: function (k) { var p = k.split(':'); return st.teams[+p[0]].players[+p[1]].short; },
    full: function (k) { var p = k.split(':'); return st.teams[+p[0]].players[+p[1]].name; },
    team: function (t) { return { abbr: st.teams[t].abbr, name: st.teams[t].name }; }, regPeriods: 4,
    person: function (k) { var g = genderOf(k); return g ? { gender: g } : {}; } };
}
var OUTCOME = /\b(makes?|misses?|good|blocked|assist|and one|foul(ed)?|PTS|AST|no good|denied|swish|count it|splash)\b/i;
var PRON = { F: /\b(She|she|her)\b/, M: /\b(He|he|his|him)\b/ };

function check(st, tag) {
  var ev = st.events, ctx = ctxFor(st), before = JSON.stringify(ev), reg = 4, winner = st.score[0] > st.score[1] ? 0 : 1, prevReact = null;
  n.games++;
  if (ev.some(function (e) { return e.p > reg; })) n.ot++;
  for (var i = 0; i < ev.length; i++) {
    var e = ev[i], rows = B.rows(ev, i, ctx), d = PBP.describe(e, ctx), prev = ev[i - 1] || { a: 0, h: 0 };
    // live: only the events so far (plus the block the engine records with its shot)
    // (the engine emits a whole play in one step: a shot's block, a shooting foul's fouled shot)
    var end = i + 2;
    if (e.t === 'foul' && B.attemptAt(ev, i)) { end = i + 1; while (ev[end - 1].t !== 'shotFouled') end++; }
    var live = B.rows(ev.slice(0, Math.min(ev.length, end)), i, ctx);
    if (JSON.stringify(live) !== JSON.stringify(rows)) prob(tag, e, 'live rows differ from the finished game');
    if (JSON.stringify(B.rows(ev, i, ctx)) !== JSON.stringify(rows)) prob(tag, e, 'not deterministic');
    if (e.t === 'shot' || e.t === 'ft') {
      if (e.t === 'shot') n.shots++; else n.fts++;
      if (rows.length !== 2 || rows[0].kind !== 'attempt' || rows[1].kind !== 'result') { prob(tag, e, 'not attempt + result: ' + JSON.stringify(rows)); continue; }
      var at = rows[0], re = rows[1];
      if (!B.attemptAt(ev, i)) prob(tag, e, 'attemptAt false');
      if (OUTCOME.test(at.text)) prob(tag, e, 'attempt gives the result away: ' + at.text);
      if (at.score[0] !== prev.a || at.score[1] !== prev.h) prob(tag, e, 'attempt score is not the score before');
      if (re.score[0] !== e.a || re.score[1] !== e.h) prob(tag, e, 'result score is not the score after');
      if (at.scoring || re.scoring !== !!e.r) prob(tag, e, 'scoring flag');
      if (re.text.indexOf(re.lead) !== 0) prob(tag, e, 'lead is not the start of the result');
      var off = re.text.slice(re.lead.length + 1);
      // the official line: describe's text, with only the reaction-covered tails changed
      var core = d.text.replace(/ — at the buzzer!$/, '').replace(/ And one!$/, '').replace(/ \(blocked\)\.$/, '');
      if (/\.\.|!\./.test(off)) prob(tag, e, 'doubled punctuation: ' + off);
      if (off.indexOf(core.replace(/\.$/, '')) !== 0) prob(tag, e, 'official line changed: "' + off + '" vs "' + d.text + '"');
      var r = re.lead;
      if (e.t === 'shot') {
        var a = at.text, v = e.st || '';
        if (/way downtown|well beyond/.test(a) && !(e.d >= 28)) prob(tag, e, 'deep wording at ' + e.d + "'");
        if (/pull/.test(a) && !/pull-up/.test(v) && !(/transition/.test(a))) prob(tag, e, 'pull-up on a ' + v);
        if (/pull/.test(a) && /catch-and-shoot/.test(v)) prob(tag, e, 'pull-up on catch-and-shoot');
        if (/fade/.test(a) && !/fadeaway/.test(v)) prob(tag, e, 'fade on a ' + v);
        if (/step(s)? ?-?back/i.test(a) && !/stepback/.test(v)) prob(tag, e, 'step-back on a ' + v);
        if (/catch(es)? and (shoot|fire)|gets the catch/.test(a) && !/catch-and-shoot/.test(v)) prob(tag, e, 'catch-and-shoot on a ' + v);
        if (/corner/.test(a) && e.z !== 'corner3') prob(tag, e, 'corner on zone ' + e.z);
        if (/dunk|slam|throw it down/.test(a) && !/dunk/.test(v)) prob(tag, e, 'dunk words on a ' + v);
        // engine version 23: openness is the shot's contest level q (0 wide open … 3 heavily contested)
        if (/wide open|has all day|has room|clear path|all alone/i.test(a) && e.q !== 0) prob(tag, e, 'wide-open attempt on q ' + e.q);
        if (/heavily contested|in the face|into traffic|into a crowd/.test(a) && e.q !== 3) prob(tag, e, 'heavily contested attempt on q ' + e.q);
        if (/Well defended/.test(r) && e.q != null && e.q < 2) prob(tag, e, 'well defended on q ' + e.q);
        if (/Well defended/.test(r) && e.q == null) { var con = /contested/.test(v) || ev.slice(Math.max(0, i - 14), i).some(function (x) { return x.pos === e.pos && x.t === 'react' && x.k === 'contest'; }); if (!con) prob(tag, e, 'well defended without a contest'); }
        if (/dunk|Throws it down|Slams|Flushes/.test(r) && !/dunk/.test(v)) prob(tag, e, 'dunk reaction on ' + v);
        if (/three|Splash/.test(r) && !(e.pts === 3 || /three/.test(v))) prob(tag, e, 'three reaction on ' + v);
        if (e.r && /Assist:/.test(re.text) !== !!e.p2) prob(tag, e, 'assist mismatch');
        if (e.p2) n.assists++;
        if (!e.r && e.k === 'blocked') {
          n.blocks++;
          var b = ev[i + 1];
          if (!b || b.t !== 'block' || re.text.indexOf('blocked by ' + ctx.name(b.p1)) === -1) prob(tag, e, 'blocker not named: ' + re.text);
        }
        if (e.r && /make|miss/.test(r)) prob(tag, e, 'odd reaction ' + r);
        if (e.r && /No good|Can.t|Rims out|Off the mark|Comes up short|Airball|Denied|Rejected/.test(r)) prob(tag, e, 'miss reaction on a make: ' + r);
        if (!e.r && /It.s good|Splash|Nothing but net|Buries|drills|knocks|Count it|Throws it down|Lays it in|BANG|deliver/.test(r)) prob(tag, e, 'make reaction on a miss: ' + r);
        var m = e.tm === 0 ? prev.a - prev.h : prev.h - prev.a, val = e.pts || (/three|heave/.test(v) || /three|corner3|deep3|heave/.test(e.z) ? 3 : 2);
        if (/for the lead|for the tie|game on the line|for the win|before the buzzer|to tie it/.test(a)) {
          n.clutch++;
          if (!(e.p >= reg && e.c <= 240 && m <= 0 && m + val >= 0)) prob(tag, e, 'clutch attempt out of context (p' + e.p + ' c' + e.c + ' m' + m + ')');
          if (/for the win/.test(a) && !(e.c === 0 && m + val > 0)) prob(tag, e, '"for the win" not a winning shot');
        }
        if (/wins? it|Unbelievable/.test(r) && e.c === 0 && e.r) {
          n.winners++;
          if (!(e.p >= reg && winner === e.tm && m <= 0)) prob(tag, e, 'game-winner that did not win the game');
          if (ev.slice(i + 1).some(function (x) { return x.t === 'shot' && x.r; })) prob(tag, e, 'game-winner followed by a basket');
        }
        if (/game is over/.test(r)) { n.over++; if (!(winner !== e.tm && e.p >= reg && m + val >= 0)) prob(tag, e, '"the game is over" but the team did not lose, or the shot could not have saved it'); }
        if (/overtime/.test(r) && !ev.some(function (x) { return x.p === e.p + 1; })) prob(tag, e, '"headed to overtime" without overtime');
        var g = genderOf(e.p1);
        if (/\b(She|He)\b/.test(r)) { if (g === 'F') n.she++; else n.he++; }
        if (g !== 'F' && PRON.F.test(r)) prob(tag, e, 'she/her for a non-female player: ' + r);
        if (g !== 'M' && PRON.M.test(r)) prob(tag, e, 'he/his for a non-male player: ' + r);
        if (!g && /\bThey\b/.test(r)) n.they++;
        if (prevReact !== null) { n.pairs++; if (prevReact === r) n.repeats++; }
        prevReact = r;
      } else {
        if (/\b(first|second|third|final)\b/.test(at.text)) {
          var kk = String(e.k).split(' ')[0].split('/');
          var ord = { first: 1, second: 2, third: 3 }[(at.text.match(/\b(first|second|third)\b/) || [])[1]];
          if (ord && ord !== Number(kk[0])) prob(tag, e, 'free throw number: ' + at.text + ' vs ' + e.k);
        }
        if (/\bof (one|two|three)\b/.test(at.text) && { one: 1, two: 2, three: 3 }[at.text.match(/\bof (one|two|three)\b/)[1]] !== Number(String(e.k).split(' ')[0].split('/')[1])) prob(tag, e, 'free throw count: ' + at.text);
        if (/three-point play/.test(at.text) && !/and-one/.test(e.k)) prob(tag, e, 'and-one line on ' + e.k);
        if (/technical/.test(at.text) && !/technical/.test(e.k)) prob(tag, e, 'technical line on ' + e.k);
      }
    } else if (e.t === 'foul' && B.attemptAt(ev, i)) {
      n.fouled++;
      if (rows.length !== 2 || rows[0].kind !== 'attempt' || rows[1].text !== d.text) prob(tag, e, 'fouled shot: attempt then the foul');
      if (OUTCOME.test(rows[0].text)) prob(tag, e, 'fouled attempt gives it away: ' + rows[0].text);
      var j = i + 1; while (ev[j].t !== 'shotFouled') j++;
      if (rows[0].team !== ev[j].tm) prob(tag, e, 'fouled attempt team');
    } else {
      if (rows.length !== 1) prob(tag, e, rows.length + ' rows');
      else if (e.t === 'pass' && !e.df) {
        if (rows[0].text.indexOf(ctx.name(e.p1)) === -1 || rows[0].text.indexOf(ctx.name(e.p2)) === -1) prob(tag, e, 'pass line lost a player');
        if (/\bopen\b/.test(rows[0].text) && e.o !== 1) prob(tag, e, 'open pass without the engine marking it: ' + rows[0].text);
        if (/\bopen\b/.test(d.text) && e.o === 0) prob(tag, e, 'standard pass line says open on a contested look: ' + d.text);
        if (e.o === 1) { n.openPasses = (n.openPasses || 0) + 1; var nxs = ev.slice(i + 1).find(function (x) { return x.t === 'shot' || x.t === 'shotFouled' || x.t === 'tov'; }); if (!nxs || nxs.p1 !== e.p2 || nxs.q !== 0) prob(tag, e, 'wide-open pass not followed by that player\'s wide-open shot'); }
      }
      else if (e.t === 'shotFouled') { if (rows[0].text.slice(rows[0].lead.length + 1) !== d.text) prob(tag, e, 'fouled shot line'); }
      else if (rows[0].text !== d.text || rows[0].scoring !== d.scoring) prob(tag, e, 'line differs from Standard');
    }
  }
  if (JSON.stringify(ev) !== before) prob(tag, null, 'rows changed the events');
}

var t0 = Date.now();
all.slice(0, N).forEach(function (g) { var st = E.create(save, g); E.run(st, 'end'); check(st, g.id); });
// overtime: keep looking until a few overtime games have been read
for (var k = N; n.ot < 3 && k < all.length; k++) { var st = E.create(save, all[k]); E.run(st, 'end'); if (st.events.some(function (e) { return e.p > 4; })) check(st, all[k].id + ' (OT)'); }
// a playoff game, and Commissioner-forced streams (salted seeds) of the same game
all.slice(0, 6).forEach(function (g) {
  var pg = Object.assign({}, g, { phase: 'playoffs', id: g.id + '-po' }), st = E.create(save, pg); E.run(st, 'end'); n.playoff++; check(st, pg.id);
  for (var s = 1; s <= 3; s++) { var fs = E.create(save, g, { seedSalt: 'cm' + s }); E.run(fs, 'end'); n.forced++; check(fs, g.id + ' cm' + s); }
});
// buzzer-beaters, built by hand (rare in a sample): a winner, a tying make, a miss that loses, a miss into overtime
(function () {
  var nm = { name: function (k) { return k === '0:0' ? 'A. Shooter' : 'B. Defender'; }, team: function () { return { abbr: 'T', name: 'T' }; }, regPeriods: 4, person: function () { return { gender: 'F' }; } };
  function game(shot, a, h) { return [{ s: 1, pos: 1, t: 'inbound', tm: 0, p1: '0:0', p: 4, c: 30, a: a, h: h }, Object.assign({ s: 2, pos: 1, t: 'shot', tm: 0, p1: '0:0', p: 4, c: 0, st: 'three-point jump shot', z: 'three', d: 25, x: 10, y: 20 }, shot)]; }
  var w = B.rows(game({ r: 1, pts: 3, v: 20, a: 101, h: 100 }, 98, 100), 1, nm);
  ok(/for the win|before the buzzer/.test(w[0].text) && /At the buzzer!|BANG/.test(w[1].lead) && !/— at the buzzer/.test(w[1].text) && /makes 25' three-point jump shot \(20 PTS\)\.$/.test(w[1].text), 'a buzzer-beater that wins: "' + w[0].text + '" / "' + w[1].text + '"');
  var t = B.rows(game({ r: 1, pts: 3, v: 20, a: 100, h: 100 }, 97, 100), 1, nm);
  ok(/tie it at the buzzer/.test(t[0].text) && t[1].lead === 'At the buzzer!', 'a buzzer-beater that ties: not a winner (' + t[1].text + ')');
  var l = B.rows(game({ r: 0, k: '', a: 98, h: 100 }, 98, 100), 1, nm);
  ok(l[1].lead === 'No good! The game is over!', 'a miss at the buzzer while behind ends the game');
  var o = B.rows(game({ r: 0, k: '', a: 100, h: 100 }, 100, 100), 1, nm);
  ok(/overtime/.test(o[1].lead) && /for the win|before the buzzer/.test(o[0].text), 'a miss at the buzzer while tied: overtime');
  var big = B.rows(game({ r: 0, k: '', a: 90, h: 100 }, 90, 100), 1, nm);
  ok(!/game is over|for the|tie/.test(big[0].text + big[1].lead), 'down ten at the buzzer: nothing dramatic');
  var q = B.rows(game({ r: 1, pts: 3, v: 20, a: 101, h: 100, p: 2 }, 98, 100).map(function (e) { return Object.assign(e, { p: 2 }); }), 1, nm);
  ok(q[1].lead === 'At the buzzer!' && !/\bwin\b|buzzer/.test(q[0].text), 'end of the half: a buzzer-beater, not a winner');
})();

// the setting: Broadcast by default (new and migrated saves), Standard when chosen
ok(B.style(save) === 'broadcast' && save.display.pbpStyle === 'broadcast', 'a new dynasty defaults to Broadcast');
ok(B.style({ display: { pbpStyle: 'standard' } }) === 'standard' && B.style({}) === 'broadcast', 'style() reads the setting');
var old = JSON.parse(JSON.stringify(save)); old.schemaVersion = 73; delete old.display;
var mg = D.migrate(old); ok(mg.display && mg.display.pbpStyle === 'broadcast' && D.validateDynasty(mg).valid, 'schema 73 → 74: Broadcast, the save validates');
var bad = JSON.parse(JSON.stringify(save)); bad.display = { pbpStyle: 'loud' }; ok(!D.validateDynasty(bad).valid, 'an unknown style does not validate');
ok(n.repeats / Math.max(1, n.pairs) < 0.02, 'reactions rarely repeat back to back (' + n.repeats + ' of ' + n.pairs + ')');
ok(n.she > 0 && n.he > 0 && n.they > 0, 'pronoun paths: she, he and they all read');
ok(n.blocks > 0 && n.assists > 0 && n.fouled > 0 && n.fts > 0 && n.ot > 0 && n.clutch > 0, 'coverage: blocks, assists, fouled shots, free throws, overtime, clutch');

console.log('Broadcast play-by-play — ' + n.games + ' games (' + n.ot + ' overtime, ' + n.playoff + ' playoff, ' + n.forced + ' forced streams) in ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
console.log('  ' + n.shots + ' shots, ' + n.fts + ' free throws, ' + n.fouled + ' fouled shots, ' + n.blocks + ' blocks named, ' + n.assists + ' assists, ' + n.clutch + ' clutch attempts, ' + n.winners + ' game-winners, ' + n.over + ' final misses');
console.log('  pronoun reactions: she ' + n.she + ', he ' + n.he + '; back-to-back repeats ' + n.repeats + ' of ' + n.pairs);
if (problems.length) { console.log('\n' + problems.length + ' problem(s):'); problems.slice(0, 40).forEach(function (p) { console.log('  ✗ ' + p); }); process.exit(1); }
console.log('All checks passed.');
