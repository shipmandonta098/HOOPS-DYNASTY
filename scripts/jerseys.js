/* ==========================================================================
   HOOPS DYNASTY — retired jersey numbers (model: no DOM)

   League rule aiJerseys ('on' | 'off', default on; Settings › League Events):
   CPU-controlled franchises may retire the numbers of their greats. The user's
   franchise is never decided for the user. Off: nothing new is retired;
   numbers already retired stay retired.

   WHEN: once a season, at the rollover (HDGameSim.startNextSeason, after the
   Hall of Fame ceremony), dated that season's nominal ceremony day
   (Season.dates(Y).hofCeremony). done[oldYear] keeps it to one pass.

   WHO: retired players (save.retiredPlayers, the deceased included: death
   never qualifies anyone) at least CONFIG.waitSeasons after their final
   season, for each franchise they played CONFIG.minSeasons+ recorded regular
   seasons for. Each player × franchise is decided once (considered[team|id]);
   a "no" is looked at once more if the player later enters the Hall of Fame.
   Multiple franchises can honor the same player independently.

   EVALUATION (evaluate(save, p, teamId); internal score, never shown; only what
   the player did for THIS franchise in this league):
     value      Win Shares with the franchise (per 82 games)      × CONFIG.w.career
     peak       best 5 seasons there (WS per 82)                  × w.peak
     sustained  seasons there at 8+ WS per 82                      × w.sustained
     playoffs   playoff Win Shares there                           × w.playoffs
     honors     awards in seasons spent mostly there (HOF weights) × w.honors
     titles     championships won there, by the share of a starter's playoff
                minutes (a deep reserve gets a sliver)             CONFIG.champ each
     records    the franchise's all-time leaders (points, rebounds, assists,
                steals, blocks, Win Shares): first / top 3 / top 10, scaled by the
                franchise's recorded history (full weight at CONFIG.recordFull
                seasons: leading a 5-year-old franchise's lists means less)
     longevity  seasons there beyond CONFIG.longevityFrom          × w.longevity
     legacy     a Hall of Fame member                              + CONFIG.hof
                (never required, never enough on its own)
   Retired when score >= CONFIG.threshold. Reasons are plain lines from the same records.

   THE NUMBER: the one worn most for the franchise (careerStats stints record
   `jersey` from this version on); for older stints, the player's last number
   counts only for the franchise they retired with. Unknown → not retired (no
   number is ever invented). A number the franchise already retired for someone
   else isn't retired twice.

   PROTECTION: a retired number is never handed out by the franchise again
   (draft, free agency, expansion and arriving trades pick another free number,
   via takenFor / pick / protect). A player already wearing it when it is
   retired keeps it (grandfathered) until he or she leaves.

   STORE: save.jerseys = { version, retired: [Row], considered: { 'team|player': { year, ok } }, done: { Y: true } }
     Row = { teamId, number, playerId, name, seasonYear, date, seasons, reasons[] }
   NEWS: 'jersey:<team>:<player>' (category 'retirement'): "The Dallas Mavericks have
   announced that they will retire Marcus Johnson's No. 23 jersey."

   COMMISSIONER MODE: retire(save, teamId, playerId, number?) retires a number now (any franchise,
   the user's included), with the same announcement.

   API: CONFIG, ensure, isValid, enabled, evaluate, completeForRollover, retire, retiredFor,
        isRetired, takenFor, pick, protect, numberFor
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      Season: require('./season.js'), CS: function () { return require('./career-stats.js'); }, RP: function () { return require('./retired-players.js'); },
      HOF: function () { return require('./hall-of-fame.js'); }, FH: function () { return require('./franchise-history.js'); },
      NE: function () { return require('./news-events.js'); }
    } : {
      Season: root.HDSeason, CS: function () { return root.HDCareerStats; }, RP: function () { return root.HDRetiredPlayers; },
      HOF: function () { return root.HDHallOfFame; }, FH: function () { return root.HDFranchiseHistory; },
      NE: function () { return root.HDNewsEvents; }
    };
  });
  if (node) module.exports = api;
  else root.HDJerseys = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var CONFIG = {
    waitSeasons: 1,              // full seasons after the final one before a franchise decides
    minSeasons: 4,               // recorded regular seasons with the franchise
    threshold: 55,                // 35-season calibration (29 CPU teams): ~3 a season overall, ~4 once franchises have history; 72 of 112 Hall of Famers honored somewhere
    goodSeason: 8,               // Win Shares per 82 games
    w: { career: 0.45, peak: 0.25, sustained: 1.5, playoffs: 0.8, honors: 1, longevity: 1.25 },
    longevityFrom: 6,
    champ: 3, champShare: 0.6,
    record: { first: 3, top3: 1.5, top10: 0.5 }, recordFull: 20,
    hof: 6,
    recordKeys: [['pts', 'points'], ['trb', 'rebounds'], ['ast', 'assists'], ['stl', 'steals'], ['blk', 'blocks'], ['ws', 'Win Shares']]
  };

  function D() { return deps(); }
  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function fullName(p) { return ((p.firstName || '') + ' ' + (p.lastName || '')).trim() || p.name || 'Player'; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function ord(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function isNum(n) { return Number.isInteger(n) && n >= 0 && n <= 99; }

  function ensure(save) {
    var j = save.jerseys;
    if (!j || typeof j !== 'object') j = save.jerseys = {};
    if (!j.version) j.version = VERSION;
    if (!Array.isArray(j.retired)) j.retired = [];
    if (!j.considered || typeof j.considered !== 'object') j.considered = {};
    if (!j.done || typeof j.done !== 'object') j.done = {};
    return j;
  }
  function isValid(j) {
    if (j === undefined) return true;
    if (!j || typeof j !== 'object' || !Array.isArray(j.retired) || typeof j.considered !== 'object' || typeof j.done !== 'object') return false;
    var seen = {};
    return j.retired.every(function (r) {
      var k = r && r.teamId + '#' + r.number;
      if (!r || typeof r.teamId !== 'string' || !isNum(r.number) || typeof r.playerId !== 'string' || typeof r.name !== 'string' || seen[k]) return false;
      seen[k] = true;
      return Array.isArray(r.reasons);
    });
  }
  function enabled(save) { var r = save.league && save.league.rules; return !r || r.aiJerseys !== 'off'; }

  function Ctl() { return typeof HDControl !== 'undefined' ? HDControl : require('./control.js'); }
  /* --- the number ------------------------------------------------------------------- */

  /** The number the player wore most for the franchise (games), or null when it isn't on record. */
  function numberFor(save, p, teamId) {
    var st = ((save.careerStats && save.careerStats.players && save.careerStats.players[p.id]) || []).filter(function (s) { return s.teamId === teamId && s.competition !== 'preseason'; });
    var by = {}, best = null;
    st.forEach(function (s) { if (isNum(s.jersey)) by[s.jersey] = (by[s.jersey] || 0) + s.g; });
    Object.keys(by).forEach(function (n) { if (best == null || by[n] > by[best]) best = n; });
    if (best != null) return Number(best);
    // older stints: the last number is only known for the franchise the player retired with
    return p.retirement && p.retirement.teamId === teamId && isNum(p.jerseyNumber) ? p.jerseyNumber : null;
  }

  /* --- evaluation ------------------------------------------------------------------- */

  function seasonGames(c, Y) {
    var g = 0, pre = Y + '|regular|';
    Object.keys(c.teams).forEach(function (k) { if (k.indexOf(pre) === 0 && c.teams[k].g > g) g = c.teams[k].g; });
    return g;
  }
  // the franchise's all-time ranks, computed once per pass
  function franchiseRanks(save, teamId, memo) {
    if (memo && memo[teamId]) return memo[teamId];
    var FH = D().FH(), out = {};
    if (FH) CONFIG.recordKeys.forEach(function (k) {
      (FH.leaders(save, teamId, 'regular', k[0], 10).rows || []).forEach(function (r) { if (r.rank) (out[r.pid] = out[r.pid] || {})[k[0]] = r.rank; });
    });
    if (memo) memo[teamId] = out;
    return out;
  }

  // recorded regular seasons of the franchise (careerStats team context), once per pass
  function historyOf(save, teamId, memo) {
    var k = 'h:' + teamId;
    if (memo && memo[k] != null) return memo[k];
    var n = 0, t = (save.careerStats && save.careerStats.teams) || {};
    Object.keys(t).forEach(function (key) { var a = key.split('|'); if (a[1] === 'regular' && a[2] === teamId && t[key].g > 0) n++; });
    if (memo) memo[k] = n;
    return n;
  }

  /** -> { score, seasons, number, reasons[], titles } for what p did for teamId. */
  function evaluate(save, p, teamId, memo) {
    var d = D(), CS = d.CS(), RP = d.RP(), HOF = d.HOF(), c = CS.ensure(save), W = CONFIG.w;
    var all = c.players[p.id] || [];
    var mine = all.filter(function (s) { return s.teamId === teamId && s.competition !== 'preseason'; });
    var bySeason = {};
    mine.forEach(function (s) { (bySeason[s.seasonYear] = bySeason[s.seasonYear] || { regular: [], playoffs: [] })[s.competition].push(s); });
    var per = [], careerWS = 0, playoffWS = 0, years = Object.keys(bySeason).map(Number).sort();
    years.forEach(function (Y) {
      var reg = bySeason[Y].regular.filter(function (s) { return s.g > 0; }), po = bySeason[Y].playoffs;
      if (reg.length) {
        var g = seasonGames(c, Y), ws = CS.line(c, reg).advanced.ws || 0, scale = g ? 82 / g : 1;
        per.push({ seasonYear: Y, ws82: ws * scale }); careerWS += ws * scale;
      }
      if (po.length) playoffWS += CS.line(c, po).advanced.ws || 0;
    });
    var best = per.slice().sort(function (a, b) { return b.ws82 - a.ws82; });
    var peak = best.slice(0, 5).reduce(function (s, x) { return s + Math.max(0, x.ws82); }, 0);
    var good = per.filter(function (x) { return x.ws82 >= CONFIG.goodSeason; }).length;
    // honors earned in seasons spent mostly with this franchise; titles won with it, by contribution
    var main = {};
    all.filter(function (s) { return s.competition === 'regular'; }).forEach(function (s) { if (!main[s.seasonYear] || s.g > main[s.seasonYear].g) main[s.seasonYear] = { teamId: s.teamId, g: s.g }; });
    var H = RP.honors(save, p.id), honorPts = 0, counts = {}, titles = 0, champCredit = 0, cornerstone = 0;
    Object.keys(H).forEach(function (code) {
      H[code].forEach(function (Y) {
        if (code === 'CHAMP') {
          var ch = RP.championOf(save, Y);
          if (!ch || ch.teamId !== teamId) return;
          titles++;
          var tm = c.teams[Y + '|playoffs|' + teamId], mp = mine.filter(function (s) { return s.seasonYear === Y && s.competition === 'playoffs'; }).reduce(function (a, s) { return a + s.mp; }, 0);
          var credit = Math.max(0.1, Math.min(1, (tm && tm.mp ? mp / (tm.mp / 5) : 0) / CONFIG.champShare));
          if (credit >= 0.9) cornerstone++;
          champCredit += CONFIG.champ * credit;
          return;
        }
        if (!main[Y] || main[Y].teamId !== teamId || !HOF.CONFIG.honor[code]) return;
        counts[code] = (counts[code] || 0) + 1;
        honorPts += HOF.CONFIG.honor[code];
      });
    });
    var ranks = franchiseRanks(save, teamId, memo)[p.id] || {}, recordPts = 0;
    Object.keys(ranks).forEach(function (k) { var r = ranks[k]; recordPts += r === 1 ? CONFIG.record.first : r <= 3 ? CONFIG.record.top3 : CONFIG.record.top10; });
    recordPts *= Math.min(1, historyOf(save, teamId, memo) / CONFIG.recordFull);
    var seasons = per.length, member = HOF.isMember(save, p.id);
    var score = Math.max(0, careerWS) * W.career + peak * W.peak + good * W.sustained + Math.max(0, playoffWS) * W.playoffs +
      honorPts * W.honors + champCredit + recordPts + Math.max(0, seasons - CONFIG.longevityFrom) * W.longevity + (member ? CONFIG.hof : 0);
    // reasons, strongest first
    var reasons = [];
    if (counts.MVP) reasons.push(plural(counts.MVP, 'Most Valuable Player award', 'Most Valuable Player awards') + ' with the franchise');
    if (cornerstone) reasons.push(cornerstone === 1 ? 'A leading role on a championship team' : 'A leading role on ' + cornerstone + ' championship teams');
    else if (titles) reasons.push(plural(titles, 'championship', 'championships') + ' with the franchise');
    if (counts.FMVP) reasons.push(plural(counts.FMVP, 'Finals MVP', 'Finals MVPs'));
    if (counts.DPOY) reasons.push(plural(counts.DPOY, 'Defensive Player of the Year award', 'Defensive Player of the Year awards'));
    var allLg = (counts.ALL1 || 0) + (counts.ALL2 || 0) + (counts.ALL3 || 0);
    if (allLg) reasons.push(plural(allLg, 'All-League selection', 'All-League selections'));
    if (counts.AS) reasons.push(plural(counts.AS, 'All-Star selection', 'All-Star selections'));
    CONFIG.recordKeys.forEach(function (k) { if (ranks[k[0]] && ranks[k[0]] <= 3) reasons.push(ranks[k[0]] === 1 ? 'The franchise’s all-time leader in ' + k[1] : ord(ranks[k[0]]) + ' in franchise history in ' + k[1]); });
    if (playoffWS >= 6) reasons.push('A strong postseason record with the franchise');
    reasons.push(plural(seasons, 'season', 'seasons') + ' with the franchise');
    if (member) reasons.push('Hall of Famer');
    return { score: score, seasons: seasons, number: numberFor(save, p, teamId), reasons: reasons, titles: titles, member: member };
  }

  /* --- the yearly pass ------------------------------------------------------------- */

  function franchisesOf(save, pid) {
    var c = save.careerStats, n = {}, order = [];
    ((c && c.players && c.players[pid]) || []).forEach(function (s) {
      if (s.competition !== 'regular' || !(s.g > 0)) return;
      if (!n[s.teamId]) { n[s.teamId] = {}; order.push(s.teamId); }
      n[s.teamId][s.seasonYear] = true;
    });
    return order.map(function (t) { return { teamId: t, seasons: Object.keys(n[t]).length }; });
  }

  /** At the rollover from oldYear (HDGameSim.startNextSeason): CPU franchises decide. -> [Row] */
  function completeForRollover(save, oldYear) {
    if (!enabled(save) && !save.jerseys) return [];
    var j = ensure(save);
    if (j.done[oldYear]) return [];
    j.done[oldYear] = true;
    if (!enabled(save)) return [];
    var date = D().Season.dates(oldYear).hofCeremony, HOF = D().HOF(), memo = {}, out = [];
    (save.retiredPlayers || []).forEach(function (p) {
      var last = p.retirement && Number.isInteger(p.retirement.seasonYear) ? p.retirement.seasonYear : null;
      if (last == null || oldYear - last < CONFIG.waitSeasons) return;
      franchisesOf(save, p.id).forEach(function (f) {
        if (f.seasons < CONFIG.minSeasons || Ctl().held(save, f.teamId) || !teamOf(save, f.teamId)) return;
        var key = f.teamId + '|' + p.id, prev = j.considered[key];
        if (prev && (prev.ok || prev.hof || !HOF.isMember(save, p.id))) return;   // decided (a "no" is reopened once, for a new Hall of Famer)
        var ev = evaluate(save, p, f.teamId, memo);
        var rec = j.considered[key] = { year: oldYear, ok: false };
        if (HOF.isMember(save, p.id)) rec.hof = true;
        if (ev.score < CONFIG.threshold || ev.number == null || isRetired(save, f.teamId, ev.number)) return;
        rec.ok = true;
        var row = { teamId: f.teamId, number: ev.number, playerId: p.id, name: fullName(p), seasonYear: oldYear, date: date, seasons: ev.seasons, reasons: ev.reasons.slice(0, 4) };
        j.retired.push(row);
        out.push(row);
        news(save, row, p);
      });
    });
    return out;
  }

  /* --- Commissioner Mode (HDCommissioner is the only caller) ------------------------ */

  /**
   * A franchise retires a player's number now, announced as the franchise's own decision. Any player
   * on record with the franchise (retired or still playing: a player wearing it keeps it, as always).
   * number: 0–99, or null for the number worn most there (refused when it isn't on record). -> { ok, reason, row }
   */
  function retire(save, teamId, playerId, number, date) {
    var j = ensure(save), t = teamOf(save, teamId);
    var p = [].concat(save.retiredPlayers || [], save.players || [], save.freeAgents || []).filter(function (x) { return x.id === playerId; })[0];
    if (!t || !p) return { ok: false, reason: 'Choose a franchise and a player.' };
    var f = franchisesOf(save, playerId).filter(function (x) { return x.teamId === teamId; })[0];
    if (!f && p.teamId !== teamId) return { ok: false, reason: fullName(p) + ' never played for the ' + t.fullName + '.' };
    if (number == null) number = numberFor(save, p, teamId);
    if (number == null && p.teamId === teamId && isNum(p.jerseyNumber)) number = p.jerseyNumber;
    if (!isNum(number)) return { ok: false, reason: 'No number is on record: choose one (0–99).' };
    if (isRetired(save, teamId, number)) return { ok: false, reason: 'The ' + t.fullName + ' have already retired No. ' + number + '.' };
    if (j.retired.some(function (r) { return r.teamId === teamId && r.playerId === playerId; })) return { ok: false, reason: 'The ' + t.fullName + ' have already retired ' + fullName(p) + '’s number.' };
    var Y = save.calendar.seasonYear, ev = p.retired || save.retiredPlayers && save.retiredPlayers.indexOf(p) !== -1 ? evaluate(save, p, teamId) : null;
    var row = { teamId: teamId, number: number, playerId: playerId, name: fullName(p), seasonYear: Y, date: date || save.calendar.currentDate,
      seasons: f ? f.seasons : 0, reasons: ev ? ev.reasons.slice(0, 4) : [] };
    j.retired.push(row);
    j.considered[teamId + '|' + playerId] = { year: Y, ok: true };
    news(save, row, p);
    return { ok: true, row: row };
  }

  function news(save, row, p) {
    var NE = D().NE(), t = teamOf(save, row.teamId);
    if (!NE || !NE.story || !save.news || !t) return;
    var lead = p.deceased ? 'the late ' : '';
    var more = row.reasons.filter(function (x) { return !/ with the franchise$/.test(x) || /award|championship/.test(x); }).filter(function (x) { return !/^\d+ seasons? with the franchise$/.test(x); });
    var body = (row.seasons ? row.name + ' played ' + plural(row.seasons, 'season', 'seasons') + ' for the franchise in this league.' : '') + (more.length ? ' ' + more.join('. ') + '.' : '') +
      ' The number will not be issued again.';
    NE.story(save, 'jersey:' + row.teamId + ':' + row.playerId, {
      category: 'retirement', importance: row.teamId === save.userTeamId ? 3 : 2, teamIds: [row.teamId], playerIds: [row.playerId],
      headline: 'The ' + t.fullName + ' have announced that they will retire ' + lead + row.name + '’s No. ' + row.number + ' jersey.',
      body: body.replace(/\s+/g, ' ').trim()
    }, { date: row.date });
  }

  /* --- reading and protection ------------------------------------------------------- */

  /** The franchise's retired numbers, oldest first. */
  function retiredFor(save, teamId) {
    return ((save.jerseys && save.jerseys.retired) || []).filter(function (r) { return r.teamId === teamId; })
      .sort(function (a, b) { return a.seasonYear - b.seasonYear || a.number - b.number; });
  }
  function isRetired(save, teamId, n) { return retiredFor(save, teamId).some(function (r) { return r.number === n; }); }
  /** { number: true } retired by the franchise (to keep out of new assignments). */
  function takenFor(save, teamId) { var o = {}; retiredFor(save, teamId).forEach(function (r) { o[r.number] = true; }); return o; }
  /** A free number for a new arrival: n when free, else from `prefs`, else 0–99. taken = numbers worn on the roster. */
  function pick(save, teamId, n, taken, prefs) {
    var ret = takenFor(save, teamId), busy = function (x) { return taken[x] || ret[x]; };
    if (!busy(n)) return n;
    for (var i = 0; prefs && i < prefs.length; i++) if (!busy(prefs[i])) return prefs[i];
    for (var j = 0; j < 100; j++) if (!busy(j)) return j;
    return n;
  }
  /** A player arriving (a trade): a number the franchise retired is swapped for a free one. */
  function protect(save, teamId, p) {
    if (!p || !isRetired(save, teamId, p.jerseyNumber)) return false;
    var taken = {};
    save.players.forEach(function (q) { if (q.teamId === teamId && q.id !== p.id) taken[q.jerseyNumber] = true; });
    p.jerseyNumber = pick(save, teamId, p.jerseyNumber, taken);
    return true;
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG, ensure: ensure, isValid: isValid, enabled: enabled, evaluate: evaluate, numberFor: numberFor,
    completeForRollover: completeForRollover, retire: retire, retiredFor: retiredFor, isRetired: isRetired, takenFor: takenFor, pick: pick, protect: protect
  };
});
