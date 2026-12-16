#!/usr/bin/env node
/* Star trades check (scripts/trades.js: elite, premium, retention, consolidation).
   On a fresh league (preseason, trade window open):
   A) elite 0..1 is relative to the league (best player 1, the 30th-best and below 0) and
      the premium, elite and retention are the same at every difficulty;
   B) retention follows the situation: a young, productive, happy cornerstone (his team's
      best, 2+ seasons left) on a contender costs the most to pry loose; a trade request, low morale, an
      expiring deal, a rebuilding team or age bring it down, never below the floor;
   C) consolidation: a pile of lesser players loses value against a star, a premium piece
      (worth near half the star) keeps its value;
   D) the market (the CPU-to-CPU package search, both sides must accept) for the top 20:
      stars rarely move and young top-5 cornerstones on contenders not at all; a trade
      request or a rebuilding team opens it, and some of those deals send back no top-30 player;
   E) the user's offers: role players and picks never buy a top-10 star from a contender;
   F) picks keep their individual value: a projected lottery pick is worth several late ones.
   node tools/validate-star-trades.js */
'use strict';
var path = require('path');
var R = path.resolve(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var T = require(R + '/scripts/trades.js');
var t0 = Date.now(), fails = 0, checks = 0;
function ok(c, msg) { checks++; console.log((c ? '  PASS ' : '  FAIL ') + msg); if (!c) fails++; }
function combos(arr, k, start, cur, out) { if (cur.length === k) { out.push(cur.slice()); return; } for (var i = start; i < arr.length; i++) { cur.push(arr[i]); combos(arr, k, i + 1, cur, out); cur.pop(); } }

var save = D.createDynasty({ leagueName: 'Star Check', gmName: 'Star Check', inauguralYear: '2026', franchiseId: 'fr-001' }, F);
T.ensure(save);
var C = T.context(save);
ok(T.tradeWindow(save).open, 'the trade window is open (' + save.calendar.phase + ')');
var all = save.players.filter(function (p) { return p.teamId; }).sort(function (a, b) { return b.overall - a.overall; });
var thr = all[29].overall;
function teamCtx(tid, C2) { var r = save.players.filter(function (p) { return p.teamId === tid; }).sort(function (a, b) { return b.overall - a.overall; }), rank = {}; r.forEach(function (p, i) { rank[p.id] = i; }); var x = (C2 || C).lg.byId[tid]; return { id: tid, dir: x.dir, wn: x.wn, rank: rank, roster: r }; }

console.log('A) elite and premium');
ok(T.elite(save, all[0], C) >= 0.9, 'the best player is elite (' + T.elite(save, all[0], C).toFixed(2) + ')');
ok(all.slice(40).every(function (p) { return T.elite(save, p, C) === 0; }), 'nobody outside the top ~30 by overall is a star');
var hard = JSON.parse(JSON.stringify(save)); hard.league.rules.difficulty = 'hall-of-fame';
var easy = JSON.parse(JSON.stringify(save)); easy.league.rules.difficulty = 'rookie';
var Ch = T.context(hard), Ce = T.context(easy), same = true;
all.slice(0, 20).forEach(function (p) {
  var ph = hard.players.filter(function (q) { return q.id === p.id; })[0], pe = easy.players.filter(function (q) { return q.id === p.id; })[0];
  var th = { id: p.teamId, dir: Ch.lg.byId[p.teamId].dir, wn: Ch.lg.byId[p.teamId].wn, rank: teamCtx(p.teamId, Ch).rank }, te = { id: p.teamId, dir: Ce.lg.byId[p.teamId].dir, wn: Ce.lg.byId[p.teamId].wn, rank: teamCtx(p.teamId, Ce).rank };
  if (T.elite(hard, ph, Ch) !== T.elite(easy, pe, Ce) || T.retention(hard, ph, th, Ch).mult !== T.retention(easy, pe, te, Ce).mult) same = false;
});
ok(same, 'elite and retention don’t depend on difficulty');

console.log('B) retention follows the situation');
var Inj = require(R + '/scripts/injuries.js');
function healthy(p) { var st = Inj.status ? Inj.status(save, p) : null; return !st || !st.out; }
// the cornerstone: young, healthy, elite, his team's best player, 2+ seasons left on his deal
function fits(p) {
  if (!(p.age <= 26 && healthy(p) && T.elite(save, p, C) >= 0.5)) return false;
  var rs = T.retention(save, p, Object.assign({}, teamCtx(p.teamId), { dir: 'contending', wn: 0.85 }), C).reasons;
  return rs.contract >= 0.1 && teamCtx(p.teamId).rank[p.id] === 0;
}
var star = all.filter(fits)[0] || all.filter(function (p) { return p.age <= 26 && healthy(p) && T.elite(save, p, C) >= 0.5; })[0] || all.filter(healthy)[0];
var tc = teamCtx(star.teamId);
function retain(mod) {
  var keep = JSON.parse(JSON.stringify({ c: star.condition })), x = C.lg.byId[star.teamId], kd = x.dir, kw = x.wn, ctx = Object.assign({}, tc);
  mod(star, ctx);
  var r = T.retention(save, star, ctx, C);
  star.condition = keep.c; x.dir = kd; x.wn = kw;
  return r.mult;
}
var corner = retain(function (p, c) { c.dir = 'contending'; c.wn = 0.85; p.condition.morale = 80; p.condition.tradeRequestAt = null; });
var asked = retain(function (p, c) { c.dir = 'contending'; c.wn = 0.85; p.condition.morale = 25; p.condition.tradeRequestAt = save.calendar.currentDate; });
var rebuild = retain(function (p, c) { c.dir = 'rebuilding'; c.wn = 0.2; p.condition.morale = 60; p.condition.tradeRequestAt = null; });
var unhappy = retain(function (p, c) { c.dir = 'contending'; c.wn = 0.85; p.condition.morale = 35; p.condition.tradeRequestAt = null; });
console.log('     ' + star.firstName + ' ' + star.lastName + ' ' + star.overall + ' (' + star.age + '): cornerstone ×' + corner.toFixed(2) + ', unhappy ×' + unhappy.toFixed(2) + ', rebuilding ×' + rebuild.toFixed(2) + ', trade request ×' + asked.toFixed(2));
var eS = T.elite(save, star, C);
if (fits(star)) ok(corner >= 1 + 0.5 * eS, 'a young, happy cornerstone on a contender costs far more than his trade value (×' + corner.toFixed(2) + ', elite ' + eS.toFixed(2) + ')');
else console.log('     (no player in this league fits the cornerstone profile; ordering checked only)');
ok(asked < unhappy && unhappy < corner && rebuild < corner, 'a trade request, low morale or a rebuild lower it');
ok(asked >= T.CONFIG.star.retain.min, 'a requested star keeps real value (×' + asked.toFixed(2) + ' ≥ ' + T.CONFIG.star.retain.min + ')');
var old = all.filter(function (p) { return p.age >= 31 && healthy(p) && T.elite(save, p, C) > 0.2; })[0];
if (old) {
  var to = teamCtx(old.teamId), ro = T.retention(save, old, Object.assign({}, to, { dir: 'rebuilding', wn: 0.2 }), C).mult, rc = T.retention(save, old, Object.assign({}, to, { dir: 'contending', wn: 0.85 }), C).mult;
  ok(ro < rc, 'a rebuilding team lets an older star (' + old.age + ') go more easily than a contender (×' + ro.toFixed(2) + ' vs ×' + rc.toFixed(2) + ')');
}

console.log('C) consolidation');
var seller = star.teamId, buyerT = null, pile = null, pileVals = null;
// a buyer with four positive-value rotation pieces (ranks 3–10)
save.teams.some(function (t) {
  if (t.id === seller) return false;
  var r = save.players.filter(function (p) { return p.teamId === t.id && p.overall < thr; }).sort(function (a, b) { return b.overall - a.overall; }).slice(2, 10);
  var pos = r.filter(function (p) { return T.evaluate(save, T.makeDeal(t.id, seller, [{ kind: 'player', id: p.id }], []), seller, C).vin > 0.01; });
  if (pos.length >= 4) { buyerT = t.id; pile = pos.slice(0, 4).map(function (p) { return { kind: 'player', id: p.id }; });
    pileVals = pile.map(function (x) { return T.evaluate(save, T.makeDeal(t.id, seller, [x], []), seller, C).vin; }).sort(function (a, b) { return b - a; }); return true; }
  return false;
});
var bRoster = save.players.filter(function (p) { return p.teamId === buyerT; }).sort(function (a, b) { return b.overall - a.overall; });
var evPile = T.evaluate(save, T.makeDeal(buyerT, seller, pile, [{ kind: 'player', id: star.id }]), seller, C);
var rest = pileVals.slice(1).reduce(function (a, v) { return a + v; }, 0);      // the pieces after the best one
ok(rest > 0 && evPile.consolidation >= 0.3 * rest, 'four rotation players: the pieces after the best lose a real share against a star (' + evPile.consolidation.toFixed(3) + ' of ' + rest.toFixed(3) + ')');
var one = T.evaluate(save, T.makeDeal(buyerT, seller, pile.slice(0, 1), [{ kind: 'player', id: star.id }]), seller, C);
ok(one.consolidation === 0, 'a single piece is never discounted');
// premium pieces: the team whose two most valuable pieces (to the seller) are worth the most
var best2 = null;
save.teams.forEach(function (t) {
  if (t.id === seller) return;
  var vals = save.players.filter(function (p) { return p.teamId === t.id; }).map(function (p) {
    return { id: p.id, v: T.evaluate(save, T.makeDeal(t.id, seller, [{ kind: 'player', id: p.id }], []), seller, C).vin };
  }).sort(function (a, b) { return b.v - a.v; });
  if (vals.length >= 2 && (!best2 || vals[1].v > best2[1].v)) best2 = vals.slice(0, 2);
});
var evBig = T.evaluate(save, T.makeDeal(null, seller, [], []), seller, C);
var dealBig = T.makeDeal(save.players.filter(function (p) { return p.id === best2[0].id; })[0].teamId, seller, best2.map(function (x) { return { kind: 'player', id: x.id }; }), [{ kind: 'player', id: star.id }]);
evBig = T.evaluate(save, dealBig, seller, C);
var grossBig = evBig.vin + evBig.consolidation;
ok(grossBig > 0 && evBig.consolidation <= 0.2 * grossBig, 'premium pieces keep nearly all their value (' + evBig.consolidation.toFixed(3) + ' of ' + grossBig.toFixed(3) + ')');

console.log('D) the market: CPU-to-CPU package search for the top 20');
save.userTeamId = '__none__';
function market(variant) {
  var tot = 0, noStar = 0, young = 0;
  all.slice(0, 20).forEach(function (s) {
    var C2 = T.context(save), keep = JSON.parse(JSON.stringify({ c: s.condition }));
    if (variant === 'request') { s.condition.tradeRequestAt = save.calendar.currentDate; s.condition.morale = 25; }
    if (variant === 'rebuild') { C2.lg.byId[s.teamId].dir = 'rebuilding'; C2.lg.byId[s.teamId].wn = 0.2; }
    var n = 0;
    save.teams.forEach(function (b) {
      if (b.id === s.teamId) return;
      var r = T.searchPackage(save, C2, s.teamId, b.id, [{ kind: 'player', id: s.id }], { mode: 'cpu', maxSize: 4 });
      if (!r) return;
      n++;
      if (!r.pkg.some(function (a) { return a.kind === 'player' && a.player.overall >= thr; })) noStar++;
      if (!T.validate(save, r.deal, C2).ok) fails++;
    });
    if (s.age <= 26 && C2.lg.byId[s.teamId].dir === 'contending' && variant === 'base' && all.indexOf(s) < 5) young += n;
    tot += n;
    s.condition = keep.c;
  });
  return { avg: tot / 20, tot: tot, noStar: noStar, young: young };
}
var mBase = market('base'), mReq = market('request'), mReb = market('rebuild');
console.log('     buyers per star (top 20): as is ' + mBase.avg.toFixed(1) + ', after a trade request ' + mReq.avg.toFixed(1) + ', on a rebuilding team ' + mReb.avg.toFixed(1) + ' (of 29)');
ok(mBase.avg <= 1.0, 'stars rarely have a market as things stand (' + mBase.avg.toFixed(1) + ' buyers each)');
ok(mBase.young === 0, 'no package pries a young top-5 cornerstone from a contender');
ok(mReq.tot >= mBase.tot && mReb.tot > mBase.tot && mReq.tot + mReb.tot >= 3 * Math.max(1, mBase.tot), 'a trade request or a rebuild opens the market (' + mBase.tot + ' → ' + mReq.tot + ' / ' + mReb.tot + ')');
ok(mReb.noStar + mReq.noStar > 0, 'some of those deals send back no top-30 player (' + (mReb.noStar + mReq.noStar) + ' of ' + (mReb.tot + mReq.tot) + ')');

console.log('E) the user: role players and picks for a top-10 star on a contender');
var bought = 0, tried = 0, boughtList = [];
[0, 15].forEach(function (ti) {
  var u = save.teams[ti]; save.userTeamId = u.id;
  var C3 = T.context(save);
  var mine = save.players.filter(function (p) { return p.teamId === u.id; }).sort(function (a, b) { return b.overall - a.overall; });
  var pool = mine.filter(function (p) { return p.overall < thr; }).slice(2, 8).map(function (p) { return { kind: 'player', id: p.id }; });
  var picks = Object.keys(T.picks(save)).map(function (k) { return T.picks(save)[k]; }).filter(function (k) { return k.ownerId === u.id && k.round === 1 && k.status === 'active'; }).slice(0, 3).map(function (k) { return { kind: 'pick', id: k.id }; });
  all.slice(0, 10).filter(function (s) { return s.teamId !== u.id && C3.lg.byId[s.teamId].dir === 'contending'; }).forEach(function (s) {
    var bench = save.players.filter(function (p) { return p.teamId === s.teamId && p.id !== s.id; }).sort(function (a, b) { return a.overall - b.overall; }).slice(0, 2).map(function (p) { return { kind: 'player', id: p.id }; });
    var got = false;
    for (var np = 1; np <= 3 && !got; np++) {
      var pc = []; combos(pool, np, 0, [], pc);
      for (var kp = 0; kp <= 3 && !got; kp++) {
        var kc = []; combos(picks, kp, 0, [], kc);
        pc.forEach(function (P) { kc.forEach(function (K) {
          if (got) return; tried++;
          var r = T.decide(save, T.makeDeal(u.id, s.teamId, P.concat(K), [{ kind: 'player', id: s.id }].concat(bench.slice(0, np - 1))), s.teamId, {}, C3);
          if (r.accept) got = true;
        }); });
      }
    }
    if (got) { bought++; boughtList.push(s.overall + '(' + s.age + ', ' + s.condition.morale + ' morale)'); }
  });
});
ok(bought === 0 && tried > 100, 'no offer of role players and picks lands one (' + tried + ' offers tried' + (bought ? '; landed ' + boughtList.join(', ') : '') + ')');

console.log('F) draft picks keep their own value');
save.userTeamId = save.teams[0].id;
var C4 = T.context(save), year = C4.nextDraft;
var byScore = save.teams.slice().sort(function (a, b) { return C4.lg.byId[a.id].score - C4.lg.byId[b.id].score; });
var lot = T.picks(save)[T.pickId(year, 1, byScore[0].id)], late = T.picks(save)[T.pickId(year, 1, byScore[byScore.length - 1].id)];
var rebuilder = { id: 'x', dir: 'rebuilding', wn: 0.2, rank: {}, roster: [] };
var evL = T.evaluate(save, T.makeDeal(byScore[0].id, byScore[5].id, [{ kind: 'pick', id: lot.id }], []), byScore[5].id, C4).vin;
var evE = T.evaluate(save, T.makeDeal(byScore[byScore.length - 1].id, byScore[5].id, [{ kind: 'pick', id: late.id }], []), byScore[5].id, C4).vin;
ok(evL >= 2 * evE, 'a projected lottery pick is worth several projected late firsts (' + (evL / evE).toFixed(1) + '×)');

console.log('\n' + checks + ' checks, ' + fails + ' failures (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
process.exit(fails ? 1 : 0);
