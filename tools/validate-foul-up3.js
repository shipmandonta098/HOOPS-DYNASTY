#!/usr/bin/env node
/* Dev tool: fouling up 3 at the end of a game (engine version 28, scripts/foul-up3.js).
     A  the rules: the window (up exactly 3, the 4th quarter or overtime, under 8 s; not under 1.5 s from
        the backcourt or 3.5 s on a frontcourt inbound), a foul to give nearly always, in the bonus by the
        coach's up-3 habit and the offense's free-throw shooting; the late foul on a shooter; the
        intentional miss (down 2–3 before the last live free throw, 4 s or less); its rebound chance
     B  forced endings (each game restored into the last seconds of the 4th, up 3): fouls only inside the
        window; a foul to give nearly always taken; a bonus foul follows the coach; the grab lands before
        the clock runs out; a late foul is a shooting foul on a three (three free throws, or an and-one
        make); a bonus foul is two free throws, a foul to give a side out; every intentional miss meets
        the rule, the rule is nearly always followed, its offensive rebound rate is low, down 3 after it
        the offense looks for a three; a late missed free throw runs no flight
     C  replay: version 27 games have no up-3 late fouls or intentional misses; instant and step-by-step
        agree at version 28
     D  league totals: the same games at version 27 and 28
     node tools/validate-foul-up3.js [games=600]   (~1 min) */
'use strict';
var F = require('../data/franchises.js');
var D = require('../scripts/dynasty.js');
var E = require('../scripts/game-engine.js');
var U = require('../scripts/foul-up3.js');

var N = Number(process.argv[2]) || 600, t0 = Date.now();
var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function seq(vals) { var i = 0; return function () { return vals[i++ % vals.length]; }; }
function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : '—'; }

/* --- A ------------------------------------------------------------------------------------- */
console.log('A) the rules');
var C = function (o) { return U.chance(Object.assign({ period: 4, periods: 4, clock: 5, margin: 3, front: false, bonus: true, ft: 76, up3: 50 }, o)); };
ok(C({}) > 0 && C({ period: 5 }) > 0 && C({ period: 3 }) === 0 && C({ margin: 2 }) === 0 && C({ margin: 4 }) === 0 && C({ margin: -3 }) === 0, 'only up exactly 3, in the 4th quarter or overtime');
ok(C({ clock: 7.9 }) > 0 && C({ clock: 8 }) === 0 && C({ clock: 1.5 }) > 0 && C({ clock: 1.4 }) === 0, 'under 8 s left; not under 1.5 s from the backcourt (only a heave is left)');
ok(C({ front: true, clock: 3.5 }) > 0 && C({ front: true, clock: 3.4 }) === 0, 'not under 3.5 s on a frontcourt inbound (the catch-and-shoot comes too fast)');
ok(C({ bonus: false, up3: 0 }) === U.CONFIG.give && U.CONFIG.give >= 0.9, 'a foul to give: foul nearly always (' + U.CONFIG.give + ')');
ok(C({ up3: 80 }) > C({ up3: 50 }) && C({ up3: 50 }) > C({ up3: 10 }) && C({ up3: 0, ft: 95 }) === U.CONFIG.bonus.min, 'in the bonus: by the coach’s up-3 habit');
ok(C({ ft: 60 }) > C({ ft: 76 }) && C({ ft: 76 }) > C({ ft: 90 }) && C({ ft: 20 }) - C({ ft: 76 }) <= U.CONFIG.bonus.ftMax + 1e-9, '…more readily against poor free-throw shooters (capped)');
ok(U.decide({ period: 4, periods: 4, clock: 5, margin: 3, bonus: false }, seq([0.5])) && U.decide({ period: 4, periods: 4, clock: 5, margin: 3, bonus: false }, seq([0.99])) === null, 'decide draws against the chance');
var L = function (o) { return U.late(Object.assign({ front: false, iq: 55, three: 60, discipline: 55, fiq: 55 }, o)); };
ok(L({}) === U.CONFIG.late.base && L({ front: true }) > L({}) && L({ iq: 90, three: 90 }) > L({}) && L({ discipline: 90, fiq: 90 }) < L({}), 'the late foul: quicker on a frontcourt catch, likelier vs a smart shooter, rarer for a disciplined, smart fouler');
ok(L({ front: true, iq: 99, three: 99, discipline: 0, fiq: 0 }) <= U.CONFIG.late.max && L({ iq: 0, three: 0, discipline: 99, fiq: 99 }) >= U.CONFIG.late.min, '…within ' + U.CONFIG.late.min + '–' + U.CONFIG.late.max);
var M = function (o, r) { return U.miss(Object.assign({ period: 4, periods: 4, clock: 3, behind: 2, live: true }, o), r || seq([0.1])); };
ok(M({}) && M({ behind: 3 }) && !M({ behind: 1 }) && !M({ behind: 4 }) && !M({ behind: 0 }), 'the intentional miss: only when making it can’t tie (down 2 or 3 before it)');
ok(M({ clock: 4 }) && !M({ clock: 4.1 }) && !M({ period: 3 }) && !M({ live: false }) && !M({}, seq([0.99])), '…4 s or less, the 4th or overtime, a live last free throw, nearly always');
ok(Math.abs(U.orb(1, 1) - U.CONFIG.orb.base) < 1e-9 && U.orb(2, 1) <= U.CONFIG.orb.max && U.orb(0.3, 1) >= U.CONFIG.orb.min && U.orb(1.2, 1) > U.orb(1, 1), 'its offensive rebound chance: ' + U.CONFIG.orb.base + ' at even strength, by the two teams’ rebounding');

/* --- B ------------------------------------------------------------------------------------- */
console.log('B) forced endings (restored into the 4th, up 3)');
var save = D.createDynasty({ leagueName: 'Up Three', gmName: 'Dev GM', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'up-three' }, F);
var games = save.schedule.seasons[save.calendar.seasonYear].games.filter(function (g) { return g.phase === 'regular'; });
var NG = Math.max(40, Math.round(N / 4)), VAR = 24;
var c = { trials: 0, outWin: 0, outLow: 0, give: [0, 0], lo: [0, 0], hi: [0, 0], fouls: 0, grabLate: 0, late: 0, lateOk: 0, bonusOk: [0, 0], giveOk: [0, 0],
  im: 0, imBad: 0, imCand: 0, imTaken: 0, imOrb: 0, imReb: 0, need3: 0, need3Ok: 0, ftFl: 0, ftFlOk: 0, won: [0, 0] };
function lastTwoOf(st, d, bonus) { st.teamFouls[d] = bonus ? 6 : 1; st.lastTwoFouls[d] = bonus ? 1 : 0; }
for (var gi = 0; gi < NG; gi++) {
  var st0 = E.create(save, games[gi]); st0.v = 28;
  while (!st0.done && !(st0.period === st0.rules.periods && !st0.between && st0.clock < 700)) E.step(st0);
  if (st0.done) continue;
  var snap = JSON.stringify(st0);
  for (var vi = 0; vi < VAR; vi++) {
    var st = JSON.parse(snap);
    var off = vi % 2, d = 1 - off, clock = [9, 7.5, 6, 5, 4, 3.6, 3.2, 2.5, 2, 1.6, 1.2, 0.8][vi % 12], front = vi % 4 >= 2, bonus = vi % 3 !== 0;
    var up3 = (vi >> 2) % 2 ? 85 : 5;
    var base = Math.max(st.score[0], st.score[1]);
    st.score[d] = base + 3; st.score[off] = base;
    st.poss = off; st.clock = clock; st.shotClock = 24; st.pz = null;
    st.ctx = { transition: false, second: false, offTO: false, run: [0, 0], keepShotClock: false, inFrontcourt: false, entry: front ? { k: 'timeout', front: true } : { k: 'dead' } };
    lastTwoOf(st, d, bonus);
    if (st.teams[d].coach) st.teams[d].coach.late = Object.assign({}, st.teams[d].coach.late || {}, { up3: up3 });
    var from = st.events.length, per = st.period;
    while (!st.done && st.period === per && !st.between) E.step(st);
    var ev = st.events.slice(from), pos0 = null;
    for (var k = 0; k < ev.length; k++) if (ev[k].pos != null) { pos0 = ev[k].pos; break; }
    c.trials++;
    var first = ev.filter(function (e) { return e.pos === pos0; });
    var fl = first.filter(function (e) { return e.t === 'foul' && (e.k === 'take-up3' || e.u3); })[0];
    var inWin = clock < 8 && clock >= (front ? 3.5 : 1.5);
    if (fl && !inWin) c.outWin++;
    if (!inWin && clock < 8 && (clock >= 1.5 || front)) c.outLow++;
    if (inWin && !bonus) { c.give[1]++; if (fl) c.give[0]++; }
    if (inWin && bonus) { var bk = up3 > 50 ? c.hi : c.lo; bk[1]++; if (fl) bk[0]++; }
    if (fl) {
      c.fouls++;
      var fi = first.indexOf(fl), nx = first.slice(fi + 1);
      // the grab's clock (a late foul: the release of the shot it landed on; a make's flight can run to 0.0 before the call)
      var rel = fl.u3 ? first.filter(function (e) { return e.t === 'shot' || e.t === 'shotFouled'; })[0] : fl;
      if (!rel || rel.c <= 0) c.grabLate++;
      if (fl.u3) {
        c.late++;
        var sf = nx.filter(function (e) { return e.t === 'shotFouled'; })[0], fts = nx.filter(function (e) { return e.t === 'ft' && !/technical/.test(e.k); });   // (an argued call's technical free throw can come first)
        var made = first.filter(function (e) { return e.t === 'shot' && e.r && e.k === 'and-one'; })[0];
        var three = function (z) { return /three|corner3|deep3/.test(z || ''); };
        if ((sf && three(sf.z) && fts.length >= 1 && /\/3$/.test(fts[0].k)) || (made && three(made.z) && fts.length === 1 && /and-one/.test(fts[0].k))) c.lateOk++;
      } else if (fl.r) { c.bonusOk[1]++; var f2 = nx.filter(function (e) { return e.t === 'ft'; }); if (f2.length >= 1 && /\/2$/.test(f2[0].k) && f2[0].p1 === fl.p2) c.bonusOk[0]++; }
      else { c.giveOk[1]++; if (!nx.some(function (e) { return e.t === 'ft'; })) c.giveOk[0]++; }
      c.won[1]++; if (st.score[d] > st.score[off] || st.period > per) c.won[0]++;
    }
    // free throws: every intentional miss meets the rule; the rule is nearly always followed
    var sc = [base, base]; sc[d] = base + 3;
    ev.forEach(function (e, i) {
      var nm = e.t === 'ft' ? String(e.k || '1/1').split(' ') : null;
      if (nm) {
        var part = nm[0].split('/'), last = part[0] === part[1], live = !nm[1] || nm[1] === 'and-one';
        var behind = e.a != null ? (e.tm === 0 ? e.h - e.a : e.a - e.h) + (e.r ? e.pts || 1 : 0) : null;
        var cand = last && live && behind != null && behind >= 2 && behind <= 3 && e.c <= 40 && e.c > 0 && e.p >= st.rules.periods;
        if (cand) { c.imCand++; if (e.im) c.imTaken++; }
        if (e.im) {
          c.im++;
          if (!cand || e.r) c.imBad++;
          for (var j = i + 1; j < ev.length && j < i + 5; j++) {
            var x = ev[j];
            if (x.t === 'reb' || x.t === 'teamReb') {
              c.imReb++; if (x.tm === e.tm) {
                c.imOrb++;
                if (behind === 3) {
                  // down 3 after the board: the offense looks for a three (or a tip under 0.3 s, the Trent Tucker rule)
                  for (var q = j + 1; q < ev.length; q++) { var y = ev[q]; if (y.t === 'shot' || y.t === 'shotFouled') { c.need3++; if (y.tm === e.tm && (/three|corner3|deep3|heave/.test(y.z) || (y.z === 'rim' && x.c <= 3))) c.need3Ok++; break; } if (y.t === 'periodEnd' || (y.t === 'tov' || y.tm !== e.tm && y.t === 'reb')) break; }
                }
              }
              break;
            }
          }
        }
        // a missed last free throw late in the period: the rebound comes at once (no flight)
        if (!e.r && last && live && e.c > 5 && e.c < 400) for (var j2 = i + 1; j2 < ev.length && j2 < i + 4; j2++) { var z = ev[j2]; if (z.t === 'reb' || z.t === 'teamReb') { c.ftFl++; if (z.c === e.c) c.ftFlOk++; break; } if (z.t === 'tov') break; }
      }
    });
  }
}
console.log('  ' + c.trials + ' forced endings from ' + NG + ' games; ' + c.fouls + ' up-3 fouls (' + c.late + ' late), ' + c.im + ' intentional misses');
ok(c.outWin === 0, 'no up-3 foul outside the window (8 s; 1.5 s backcourt, 3.5 s frontcourt) (' + c.outWin + ')');
ok(c.give[1] > 40 && c.give[0] / c.give[1] > 0.8, 'a foul to give is nearly always used (' + pct(c.give[0], c.give[1]) + ' of ' + c.give[1] + ')');
ok(c.hi[1] > 40 && c.lo[1] > 40 && c.hi[0] / c.hi[1] > c.lo[0] / c.lo[1] + 0.3, 'in the bonus the coach decides: up-3 habit 85 fouls ' + pct(c.hi[0], c.hi[1]) + ', 5 fouls ' + pct(c.lo[0], c.lo[1]));
ok(c.grabLate === 0, 'every grab lands before the clock runs out (' + c.grabLate + ' at 0.0)');
ok(c.late > 5 && c.late / c.fouls >= 0.02 && c.late / c.fouls <= 0.2, 'a foul that comes too late: ' + pct(c.late, c.fouls) + ' of up-3 fouls');
ok(c.lateOk === c.late, '…each one a shooting foul on a three: three free throws, or an and-one make (' + c.lateOk + '/' + c.late + ')');
ok(c.bonusOk[1] > 20 && c.bonusOk[0] === c.bonusOk[1], 'a bonus foul: two free throws for the player fouled (' + c.bonusOk[0] + '/' + c.bonusOk[1] + ')');
ok(c.giveOk[1] > 20 && c.giveOk[0] === c.giveOk[1], 'a foul to give: no free throws, a side out (' + c.giveOk[0] + '/' + c.giveOk[1] + ')');
ok(c.won[1] > 50 && c.won[0] / c.won[1] > 0.7, 'the team that fouled up 3 wins or gets to overtime ' + pct(c.won[0], c.won[1]) + ' of the time');
ok(c.im > 30 && c.imBad === 0, 'every intentional miss is a live last free throw, down 2–3 before it, 4 s or less, the 4th or overtime (' + c.imBad + ' wrong of ' + c.im + ')');
ok(c.imCand > 30 && c.imTaken / c.imCand > 0.8, '…and the shooter nearly always does it when the rule says so (' + pct(c.imTaken, c.imCand) + ')');
ok(c.imReb > 30 && c.imOrb / c.imReb >= 0.05 && c.imOrb / c.imReb <= 0.3, 'the offense rebounds ' + pct(c.imOrb, c.imReb) + ' of intentional misses (NBA: ~12% of missed free throws)');
ok(c.need3 === 0 || c.need3Ok === c.need3, 'down 3 after rebounding its own miss, the offense looks for a three (' + c.need3Ok + '/' + c.need3 + ')');
ok(c.ftFl > 20 && c.ftFlOk === c.ftFl, 'a missed free throw in the last 40 s runs no flight: the rebound at the same clock (' + c.ftFlOk + '/' + c.ftFl + ')');

/* --- C ------------------------------------------------------------------------------------- */
console.log('C) replay');
var g2 = games.slice(0, Math.min(N, 200)), v27bad = 0;
g2.forEach(function (g) { var st = E.create(save, g); st.v = 27; E.run(st, 'end'); if (st.events.some(function (e) { return e.u3 || e.im; })) v27bad++; });
ok(v27bad === 0, 'version 27 games have no late up-3 fouls or intentional misses (' + v27bad + ')');
var sa = E.create(save, games[3]); sa.v = 28; E.run(sa, 'end');
var sb = E.create(save, games[3]); sb.v = 28; while (!sb.done) { E.step(sb); sb = JSON.parse(JSON.stringify(sb)); }
ok(JSON.stringify(sa.events) === JSON.stringify(sb.events) && sa.score.join() === sb.score.join(), 'instant and step-by-step (save/restore every step) agree at version 28');

/* --- D ------------------------------------------------------------------------------------- */
console.log('D) league totals');
var g3 = games.slice(0, N);
function tot(v) { var a = { pts: 0, fta: 0, fga: 0 }; g3.forEach(function (g) { var st = E.create(save, g); st.v = v; E.run(st, 'end'); a.pts += st.score[0] + st.score[1]; st.events.forEach(function (e) { if (e.t === 'ft') a.fta++; if (e.t === 'shot') a.fga++; }); }); Object.keys(a).forEach(function (k) { a[k] /= g3.length; }); return a; }
var T7 = tot(27), T8 = tot(28);
ok(Math.abs(T8.pts - T7.pts) < 1.2 && Math.abs(T8.fta - T7.fta) < 0.6 && Math.abs(T8.fga - T7.fga) < 1, 'per game v27 → v28: points ' + T7.pts.toFixed(1) + ' → ' + T8.pts.toFixed(1) + ', FTA ' + T7.fta.toFixed(1) + ' → ' + T8.fta.toFixed(1) + ', FGA ' + T7.fga.toFixed(1) + ' → ' + T8.fga.toFixed(1));

console.log(fails ? fails + ' of ' + total + ' up-3 checks FAILED (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)' : 'All ' + total + ' up-3 checks passed (' + ((Date.now() - t0) / 1000).toFixed(1) + 's)');
process.exit(fails ? 1 : 0);
