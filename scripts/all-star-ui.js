/* ==========================================================================
   HOOPS DYNASTY — All-Star Weekend UI
   Event cards for the Schedule (Simulate / Watch Live / results), the
   contest viewer (3-Point, Dunk, Skills: a live feed and leaderboard), the
   Watch Live source for the Rising Stars and All-Star games, and the
   All-Star Weekend screen (League › All-Star, leagueView): season choice;
   overview (host city, arena, dates, every event with Simulate Event /
   Watch Event / View Results and Simulate All-Star Weekend); rosters with
   portraits; voting results; Skills, 3-Point and Dunk (fields, round-by-round
   results); the All-Star Game (score, MVP, top scorers); event results
   (winners in gold); all-time All-Star records (HDAllStar.records).
   Commissioner Mode (on only, the current season): a bar under the overview
   (HDCommissionerUI.allStarBar: rosters, contest fields, forced results).
   Styles: styles/watch-live.css (wl-*, as-*).
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function AS() { return window.HDAllStar; }
  function Sn() { return window.HDSeason; }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function pname(save, id) { var p = AS().player(save, id); return p ? p.firstName + ' ' + p.lastName : '—'; }

  var BLURB = {
    rising: 'Rookies vs. Sophomores · 4 × 10 minutes', game: 'The league’s best: starters by the fan, player and media vote, reserves by the coaches'
  };
  // a competition's format line (older results keep the format they were played in)
  function blurb(save, key, Y, res) {
    if (BLURB[key]) return BLURB[key];
    var rec = save.allStar && save.allStar.seasons && save.allStar.seasons[Y == null ? save.calendar.seasonYear : Y];
    var field = res && Array.isArray(res.field) ? res.field : rec && rec.rosters && Array.isArray(rec.rosters[key]) ? rec.rosters[key] : null;
    var n = field ? field.length : window.HDAllStarRules.normalize(save.league.rules)[{ dunk: 'allStarDunkN', three: 'allStarThreeN', skills: 'allStarSkillsN' }[key]];
    if (res && !res.format && res.rounds && res.rounds.length) return { three: n + ' shooters · 5 racks + money balls + 2 deep balls (max 40)', dunk: n + ' dunkers · two dunks a round, five judges', skills: n + ' players · timed obstacle course' }[key];
    if (key === 'three') return n + ' shooters · five racks in a ' + AS().CONFIG.three.seconds + '-second round, money balls (34 possible) · top 3 to the final';
    if (key === 'dunk') return n + ' dunkers · two dunks a round, five judges (50 a dunk)';
    return n + ' players · six-stage timed course, then head-to-head rounds';
  }

  // Watch Live header: the coaches (away, home: the order HDAllStar.identity gives)
  function coachLabels(save, Y) {
    var r = AS().rosters(save, Y, { peek: true }), t = (r.teams || []).slice().reverse();
    return t.map(function (x) { return x.coach ? 'Coach ' + x.coach.name : ''; });
  }
  function gameRulesText(save) {
    var G = AS().gameRules(save), R = window.HDAllStarRules.normalize(save.league.rules);
    return 'Exhibition: 4 × ' + G.quarterMinutes + ' minutes, ' + Math.round(G.otSeconds / 60) + '-minute overtime, nobody fouls out, ' +
      window.HDAllStarRules.valueLabel('allStarDefense', R.allStarDefense).toLowerCase() + ' defense, injuries ' + (G.injuries ? 'possible (reduced risk)' : 'off') + '. Doesn’t count toward season stats or records.';
  }

  /* --- Watch Live source for the two games --- */
  function gameSource(key) {
    return function (work) {
      var Y = work.calendar.seasonYear, ev = AS().events(work, Y).filter(function (e) { return e.key === key; })[0];
      if (!ev) return null;
      var ident = AS().identity(work, Y, key);
      return {
        kicker: 'All-Star Weekend',
        game: { id: AS().gameId(Y, key), date: ev.date, seasonYear: Y, phase: 'all-star' },
        ident: ident,
        records: function () { return key === 'game' ? coachLabels(work, Y) : ['', '']; },
        facts: function () { return [['Event', ev.name], ['Date', dom.gameDate(ev.date)], ['Format', blurb(work, key, Y)], ['Rules', key === 'game' ? gameRulesText(work) : 'Exhibition: up-tempo, nobody fouls out. Doesn’t count toward stats or records.']]; },
        start: function () { return AS().startGame(work, key); },
        suspend: function (snap) { AS().suspendGame(work, snap); },
        finish: function (st) { return AS().finishGame(work, st); }
      };
    };
  }

  /* --- contest viewer --- */
  function openContest(save, key, opts) {
    opts = opts || {};
    var work = window.HDDynasty.editableCopy(save);
    var Y = opts.seasonYear != null ? opts.seasonYear : work.calendar.seasonYear;
    var ev = AS().events(work, Y).filter(function (e) { return e.key === key; })[0];
    var stored = work.allStar && work.allStar.seasons[Y] && work.allStar.seasons[Y].results[key];
    if (!ev && stored) ev = { key: key, kind: 'contest', name: AS().CONTEST_NAMES[key], date: null, done: true, result: stored };   // an older season
    if (!ev) return;
    var history = !!ev.done;
    var res = history ? ev.result : AS().previewContest(work, key);
    if (res.cancelled) {                          // nothing to play: record it (live) and say why
      if (!history) { AS().runContest(work, key); if (opts.persist) opts.persist(window.HDDynasty.editableCopy(work)); }
      window.alert(ev.name + ': ' + res.reason);
      return;
    }
    var shown = history ? res.feed.length : 0, timer = null, playing = false, speed = 1, finished = history;
    var d = el('dialog', { class: 'wl as-contest', 'aria-label': ev.name });
    var board = el('div', { class: 'as-board' }), feed = el('ol', { class: 'wl-feed-list as-feed' }), controls = el('div', { class: 'wl-controls', role: 'toolbar', 'aria-label': 'Playback' });
    var feedBox = el('div', { class: 'wl-feed', tabindex: '0', 'aria-label': ev.name + ' feed' }, [feed]);
    d.appendChild(el('div', { class: 'wl-shell' }, [
      el('div', { class: 'wl-top' }, [
        el('span', { class: 'wl-kicker', text: 'All-Star Competitions · ' + (history ? 'Results' : 'Watch Live') }),
        el('button', { class: 'hd-btn is-quiet is-icon wl-close', type: 'button', 'data-as': 'close', 'aria-label': 'Close' }, [dom.icon('close')])
      ]),
      el('header', { class: 'as-head' }, [el('h2', { class: 'as-title', text: ev.name }), el('p', { class: 'wl-note', text: blurb(work, key, Y, res) + (ev.date ? ' · ' + dom.gameDate(ev.date) : '') })]),
      controls,
      el('div', { class: 'as-body' }, [board, feedBox])
    ]));
    document.body.appendChild(d);

    function currentRound() { return shown ? res.feed[shown - 1].round : res.rounds[0].name; }
    function drawBoard() {
      board.textContent = '';
      // standings of each round as far as it has been revealed
      var seen = res.feed.slice(0, shown), byRound = {};
      seen.forEach(function (f) { if (f.final) (byRound[f.round] = byRound[f.round] || {})[f.playerId] = f.value; });
      var rounds = res.rounds.filter(function (r) { return history || byRound[r.name] || r.name === currentRound(); });
      if (!rounds.length) rounds = [res.rounds[0]];
      rounds.forEach(function (r) {
        var vals = byRound[r.name] || {};
        var rows = r.rows.slice().map(function (row) { return { id: row.playerId, v: history || vals[row.playerId] != null ? row : null }; });
        if (!history) rows.sort(function (x, y) { if (!x.v && !y.v) return 0; if (!x.v) return 1; if (!y.v) return -1; return res.lowWins ? x.v.value - y.v.value : y.v.value - x.v.value; });
        board.appendChild(el('section', { class: 'wl-card' }, [
          el('h3', { class: 'wl-card-title', text: r.name }),
          el('ol', { class: 'as-rank' }, rows.map(function (x) {
            var p = AS().player(work, x.id), team = p && work.teams.filter(function (t) { return t.id === p.teamId; })[0];
            return el('li', { class: x.v && finished && x.id === res.winnerId && r.name === 'Final' ? 'is-champ' : null }, [
              team ? el('img', { src: team.logo, alt: '', width: 20, height: 20 }) : el('span'),
              el('span', { class: 'as-name', text: pname(work, x.id) }),
              el('span', { class: 'as-val', text: x.v ? x.v.text : '—' })
            ]);
          }))
        ]));
      });
      if (finished) board.insertBefore(el('p', { class: 'as-champ', text: '🏆 ' + pname(work, res.winnerId) }), board.firstChild);
    }
    var lastRound = null;
    function drawFeed(reset) {
      if (reset) { feed.textContent = ''; lastRound = null; }
      for (var i = feed.querySelectorAll('.wl-ev').length; i < shown; i++) {
        var f = res.feed[i];
        if (f.round !== lastRound) { lastRound = f.round; feed.appendChild(el('li', { class: 'wl-period' }, [el('h3', { text: f.round })])); }
        feed.appendChild(el('li', { class: 'wl-ev as-ev' + (f.final ? ' is-scoring' : '') + (f.winner ? ' is-win' : '') }, [el('span', { class: 'wl-text', text: f.text })]));
      }
      if (!shown) feed.appendChild(el('li', { class: 'wl-empty-li', text: 'The contest hasn’t started yet.' }));
      else { var e0 = feed.querySelector('.wl-empty-li'); if (e0) e0.remove(); }
      feedBox.scrollTop = feedBox.scrollHeight;
    }
    function drawControls() {
      controls.textContent = '';
      if (finished) {
        controls.appendChild(el('p', { class: 'wl-done', text: history && !opts.justFinished ? 'Final results.' : 'Final — the result has been recorded.' }));
        controls.appendChild(el('button', { class: 'hd-btn is-primary', type: 'button', 'data-as': 'close', text: 'Close' }));
        return;
      }
      controls.appendChild(el('button', { class: 'hd-btn is-primary wl-play', type: 'button', 'data-as': playing ? 'pause' : 'play', text: playing ? 'Pause' : shown ? 'Play' : 'Start' }));
      controls.appendChild(el('div', { class: 'hd-segmented wl-speed', role: 'radiogroup', 'aria-label': 'Playback speed' }, [0.25, 0.5, 1, 2, 4, 8].map(function (s) {
        return el('label', null, [el('input', { type: 'radio', name: 'as-speed-' + key, value: String(s), checked: speed === s, 'data-as-speed': '' }), el('span', { text: s === 0.25 ? '¼×' : s === 0.5 ? '½×' : s + '×' })]);
      })));
      controls.appendChild(el('button', { class: 'hd-btn', type: 'button', 'data-as': 'end', text: 'Simulate to End' }));
    }
    function tick() {
      timer = null;
      if (!playing || finished) return;
      if (shown < res.feed.length) {
        shown++;
        drawFeed(); drawBoard();
        timer = setTimeout(tick, (res.feed[shown - 1].final ? 1400 : 900) / speed);
      } else complete();
    }
    var saving = Promise.resolve();
    function complete() {
      playing = false; shown = res.feed.length; finished = true;
      AS().runContest(work, key);                   // deterministic: the same result that was shown
      var copy = window.HDDynasty.editableCopy(work);
      saving = Promise.resolve(opts.persist ? opts.persist(copy) : null).catch(function () { window.alert('The result couldn’t be saved.'); });
      drawFeed(); drawBoard(); drawControls();
    }
    function close() { if (timer) clearTimeout(timer); saving.then(function () { d.close(); }); }
    d.addEventListener('click', function (e) {
      var t = e.target.closest('[data-as]'); if (!t) return;
      var a = t.getAttribute('data-as');
      if (a === 'close') {
        if (!finished && shown && !window.confirm('Leave the contest? It hasn’t finished, so no result is recorded — the same contest will be waiting for you.')) return;
        close();
      } else if (a === 'play') { playing = true; drawControls(); tick(); }
      else if (a === 'pause') { playing = false; if (timer) clearTimeout(timer); timer = null; drawControls(); }
      else if (a === 'end') { if (timer) clearTimeout(timer); complete(); }
    });
    d.addEventListener('change', function (e) { if (e.target.hasAttribute('data-as-speed')) speed = Number(e.target.value); });
    d.addEventListener('cancel', function (e) { e.preventDefault(); d.querySelector('[data-as="close"]').click(); });
    d.addEventListener('close', function () { if (timer) clearTimeout(timer); setTimeout(function () { d.remove(); if (opts.onClose) opts.onClose(); }, 0); });
    drawBoard(); drawFeed(true); drawControls();
    d.showModal();
    var f0 = d.querySelector('[data-as="play"]') || d.querySelector('[data-as="close"]'); if (f0) f0.focus();
    return { dialog: d };
  }

  /* --- schedule cards --- */
  function summary(save, ev) {
    var r = ev.result;
    if (!r) return null;
    if (r.cancelled) return r.reason;
    if (r.kind === 'game') return r.winner + (/^Team /.test(r.winner) ? ' wins ' : ' win ') + Math.max(r.score[0], r.score[1]) + '–' + Math.min(r.score[0], r.score[1]) + (r.mvp ? ' · MVP ' + pname(save, r.mvp.playerId) + ' (' + r.mvp.line + ')' : '');
    return 'Winner: ' + pname(save, r.winnerId);
  }
  function rosterLines(save, ev) {
    var ro = AS().rosters(save, save.calendar.seasonYear, { peek: true });
    function names(ids) { return ids.map(function (id) { return pname(save, id); }).join(', '); }
    if (ev.key === 'game') return gameLines(save, ro);
    if (ev.key === 'rising') { var t = ro.rising.format === 'rookies-sophomores' ? [{ fullName: 'Team Rookies' }, { fullName: 'Team Sophomores' }] : [{ fullName: 'Rising Stars A' }, { fullName: 'Rising Stars B' }]; return [[t[0].fullName, names(ro.rising.teams[0])], [t[1].fullName, names(ro.rising.teams[1])]]; }
    if (!Array.isArray(ro[ev.key])) return [['Field', '—']];
    return [['Field', names(ro[ev.key]) || '—']].concat(ro.fieldNotes && ro.fieldNotes[ev.key] ? [['Note', ro.fieldNotes[ev.key]]] : []);
  }
  // All-Star Game rosters: team, coach, starters, reserves, injury replacements and who withdrew
  function gameLines(save, ro) {
    if (!ro.teams) ro = AS().upgradeRosters(save, ro, save.calendar.seasonYear);
    var rep = {}, out = [];
    function names(ids) { return ids.map(function (id) { return pname(save, id); }).join(', ') || '—'; }
    (ro.selections || []).forEach(function (x) { if (x.role === 'replacement') rep[x.playerId] = x.for; });
    if (ro.note) out.push(['Format', ro.note]);
    ro.teams.forEach(function (t) {
      var cap = t.captainId ? ' (captain: ' + pname(save, t.captainId) + ')' : '';
      out.push([t.name, (t.coach ? 'Coach ' + t.coach.name + ', ' + (teamName(save, t.coach.teamId) || '—') + ' (' + t.coach.record + ')' : 'Coach —') + cap]);
      out.push(['Starters', names(t.starters)]);
      out.push(['Reserves', t.reserves.map(function (id) { return pname(save, id) + (rep[id] ? ' (replacing ' + pname(save, rep[id]) + ')' : ''); }).join(', ') || '—']);
    });
    var w = ro.withdrawals || [];
    if (w.length) out.push(['Withdrawn', w.map(function (x) { return pname(save, x.playerId) + (x.reason === 'injury' ? ' (injured)' : ''); }).join(', ')]);
    return out;
  }
  function teamName(save, id) { var t = save.teams.filter(function (x) { return x.id === id; })[0]; return t ? t.fullName : null; }
  // The vote board: live returns while voting is open, the final vote once rosters are announced
  function votingBlock(save, Y) {
    var v = AS().voting(save, Y == null ? save.calendar.seasonYear : Y);
    if (!v) return null;
    if (v.status === 'upcoming') return el('p', { class: 'wl-note', text: 'All-Star voting opens ' + dom.gameDate(v.opens) + '.' });
    var kids = [el('summary', { text: v.status === 'open' ? 'Voting Results (live)' : 'Voting Results' }),
      el('p', { class: 'wl-note', text: (v.status === 'open' ? 'Current returns; rosters are announced ' + dom.gameDate(v.announce) + '. ' : 'Final vote. ') +
        'Starters: fans 50%, players 25%, media 25% (ranks in each vote; lower is better).' })];
    v.pools.forEach(function (pl) {
      kids.push(el('div', { class: 'as-votes-wrap', tabindex: '0', role: 'region', 'aria-label': pl.name + ' voting results' }, [el('table', { class: 'as-votes' }, [
        el('caption', { text: pl.name }),
        el('thead', null, [el('tr', null, ['#', 'Player', 'Pos', 'Fans', 'Players', 'Media', 'Score'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]),
        el('tbody', null, pl.rows.slice(0, 15).map(function (r) {
          return el('tr', null, [r.rank, pname(save, r.id), r.pos || '—', r.fanRank, r.playerRank, r.mediaRank, r.score.toFixed(2)].map(function (c, i) { return el(i === 1 ? 'th' : 'td', i === 1 ? { scope: 'row', text: String(c) } : { text: String(c) }); }))
        }))
      ])]));
    });
    return el('details', { class: 'as-rosters' }, kids);
  }

  /** Cards for the All-Star events on a date (the Schedule's League view). */
  function cards(save, date) {
    if (!AS()) return null;
    var list = AS().eventsOn(save, date);
    if (!list.length) return null;
    return el('div', { class: 'as-cards' }, list.map(function (ev) {
      var btns = [];
      if (ev.done) btns.push(el('button', { class: 'hd-btn', type: 'button', 'data-sc-act': 'as-view', 'data-act-game': ev.key, text: ev.kind === 'game' ? 'View Box Score' : 'View Results' }));
      else if (ev.playable) {
        btns.push(el('button', { class: 'hd-btn is-primary', type: 'button', 'data-sc-act': 'as-sim', 'data-act-game': ev.key, text: 'Simulate' }));
        btns.push(el('button', { class: 'hd-btn', type: 'button', 'data-sc-act': 'as-live', 'data-act-game': ev.key, text: ev.inProgress ? 'Resume Live' : 'Watch Live' }));
      }
      var tl = AS().timeline ? AS().timeline(save, save.calendar.seasonYear) : null;
      var showRosters = save.calendar.currentDate >= (tl ? tl.announce : Sn().addDays(ev.date, -21));
      return el('article', { class: 'as-card' + (ev.done ? ' is-done' : '') }, [
        el('div', { class: 'as-card-top' }, [el('span', { class: 'as-star', 'aria-hidden': 'true', text: '★' }), el('h4', { class: 'as-card-title', text: ev.name })]),
        el('p', { class: 'as-card-sub', text: ev.done ? summary(save, ev) : blurb(save, ev.key) }),
        showRosters ? el('details', { class: 'as-rosters' }, [el('summary', { text: ev.kind === 'game' ? 'Rosters' : 'Participants' })].concat(rosterLines(save, ev).map(function (r) {
          return el('p', null, [el('strong', { text: r[0] + ': ' }), document.createTextNode(r[1])]);
        }))) : el('p', { class: 'wl-note', text: tl ? 'Rosters are announced ' + dom.gameDate(tl.announce) + '.' : 'Rosters are announced about three weeks before the weekend.' }),
        ev.key === 'game' ? votingBlock(save) : null,
        btns.length ? el('div', { class: 'sc-actions' }, btns) : null
      ]);
    }).concat([el('p', { class: 'as-open-row' }, [el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-sc-act': 'as-open', 'data-act-game': 'weekend', text: 'All-Star Weekend overview ›' })])]));
  }

  /** Handle a card action. persist(copy) -> Promise stores and adopts the dynasty. */
  function act(save, kind, key, persist) {
    if (kind === 'as-open') { showSeason(save.calendar.seasonYear); if (window.HDLeagueUI) window.HDLeagueUI.showTab(save, 'allstar'); return; }   // the caller then shows the League tab
    var ev = AS().events(save).filter(function (e) { return e.key === key; })[0];
    if (!ev) return;
    if (kind === 'as-view') {
      if (ev.kind === 'game') window.HDWatchLive.open(save, AS().gameId(save.calendar.seasonYear, key), { mode: 'history', tab: 'box', source: gameSource(key) });
      else openContest(save, key);
      return;
    }
    if (kind === 'as-live') {
      if (ev.kind === 'game') window.HDWatchLive.open(save, AS().gameId(save.calendar.seasonYear, key), { mode: 'live', source: gameSource(key), persist: persist });
      else openContest(save, key, { persist: persist });
      return;
    }
    if (kind === 'as-sim') {
      var copy = window.HDDynasty.editableCopy(save);
      try { AS().simulate(copy, key); } catch (err) { window.alert(err.message); return; }
      persist(copy).then(function () {
        if (ev.kind === 'game') window.HDWatchLive.open(copy, AS().gameId(copy.calendar.seasonYear, key), { mode: 'history', tab: 'box', summary: true, source: gameSource(key) });
        else openContest(copy, key, { justFinished: true });
      });
    }
  }

  /* --- the All-Star Weekend screen (League › All-Star) ------------------------------------------------- */
  var viewYear = null;
  function showSeason(Y) { viewYear = Y; }
  function seasonLabel(Y) { return Sn().label(Y); }
  function teamOf(save, p) { return p ? save.teams.filter(function (t) { return t.id === p.teamId; })[0] || null : null; }
  // a player with portrait, name (opens the profile) and team
  function chip(save, id, extra) {
    var p = AS().player(save, id), t = teamOf(save, p);
    return el('span', { class: 'asv-chip' }, [
      p && p.portrait && window.HDPortraits ? dom.portrait(p.portrait, { className: 'asv-portrait', jersey: t && t.colors ? { primary: t.colors.primary, secondary: t.colors.secondary } : null }) : el('span', { class: 'asv-portrait asv-noport', 'aria-hidden': 'true' }),
      el('span', { class: 'asv-chip-text' }, [
        p ? el('button', { class: 'lg-link pp-trigger', type: 'button', 'data-player-id': id, 'aria-haspopup': 'dialog', text: p.firstName + ' ' + p.lastName }) : el('span', { text: '—' }),
        el('span', { class: 'asv-chip-sub', text: [p && p.position, t ? t.abbreviation : p && !p.teamId ? 'Free agent' : null, extra].filter(Boolean).join(' · ') })
      ])
    ]);
  }
  function asPanel(id, title, kids, action) {
    return el('section', { class: 'hd-panel lg-panel asv-panel', id: 'asv-' + id, 'aria-labelledby': 'asv-' + id + '-h' }, [
      el('div', { class: 'lg-panel-head' }, [el('h2', { class: 'hd-eyebrow lg-h', id: 'asv-' + id + '-h', text: title }), action || null])
    ].concat(kids));
  }
  function note(text) { return el('p', { class: 'lg-empty', text: text }); }
  function statusText(save, ev) {
    if (ev.done) return summary(save, ev) || 'Final';
    if (ev.inProgress) return 'In progress';
    return ev.playable ? 'Today' : 'Upcoming';
  }
  // a contest's rounds as ranked tables, the champion in gold
  function roundsTable(save, res) {
    return el('div', { class: 'asv-rounds' }, res.rounds.map(function (r) {
      var champRound = r.name === 'Final';
      return el('div', { class: 'asv-round' }, [
        el('h3', { class: 'asv-round-h', text: r.name }),
        el('ol', { class: 'asv-rank' }, r.rows.map(function (x, i) {
          var win = champRound && x.playerId === res.winnerId;
          return el('li', { class: 'asv-rank-row' + (win ? ' is-gold' : '') }, [
            el('span', { class: 'asv-pos', text: String(i + 1) }),
            chip(save, x.playerId, win ? 'Champion' : null),
            el('span', { class: 'asv-val', text: x.text })
          ]);
        }))
      ]);
    }));
  }
  function contestPanel(save, Y, key, cur) {
    var rec = save.allStar.seasons[Y] || { results: {} }, res = rec.results[key], ro = rec.rosters, name = AS().CONTEST_NAMES[key];
    var ev = cur ? AS().events(save, Y).filter(function (e) { return e.key === key; })[0] : null;
    var kids = [];
    if (!res && !ev && !(ro && Array.isArray(ro[key]))) return asPanel(key, name, [note(cur && !ro ? 'Not scheduled this season (turned off in Settings › All-Star).' : 'Not held this season.')]);
    kids.push(el('p', { class: 'wl-note', text: blurb(save, key, Y, res) }));
    if (ro && ro.fieldNotes && ro.fieldNotes[key]) kids.push(el('p', { class: 'wl-note', text: ro.fieldNotes[key] }));
    if (res && res.cancelled) kids.push(note(res.reason));
    else if (res) kids.push(roundsTable(save, res));
    else if (ro && Array.isArray(ro[key])) kids.push(el('div', { class: 'asv-chips' }, ro[key].map(function (id) { return chip(save, id); })));
    else kids.push(note('The field is announced with the All-Star rosters.'));
    var changes = ro && (ro.fieldChanges || []).filter(function (c) { return c.key === key; });
    if (changes && changes.length) kids.push(el('p', { class: 'wl-note', text: 'Changes: ' + changes.map(function (c) { return pname(save, c.playerId) + ' couldn’t compete' + (c.replacementId ? ' (replaced by ' + pname(save, c.replacementId) + ')' : ''); }).join('; ') + '.' }));
    var btns = [];
    if (res && !res.cancelled) btns.push(el('button', { class: 'hd-btn', type: 'button', 'data-asv': 'view', 'data-asv-key': key, text: 'View Results' }));
    else if (ev && ev.playable) {
      btns.push(el('button', { class: 'hd-btn is-primary', type: 'button', 'data-sc-act': 'as-sim', 'data-act-game': key, text: 'Simulate Event' }));
      btns.push(el('button', { class: 'hd-btn', type: 'button', 'data-sc-act': 'as-live', 'data-act-game': key, text: 'Watch Event' }));
    }
    if (btns.length) kids.push(el('div', { class: 'sc-actions' }, btns));
    return asPanel(key, name, kids);
  }
  function rosterPanel(save, Y, ro) {
    if (!ro) {
      var tl = AS().timeline(save, Y);
      return asPanel('rosters', 'All-Star Rosters', [note(tl ? 'Rosters are announced ' + dom.gameDate(tl.announce) + '.' : 'No rosters were recorded.')]);
    }
    if (!ro.teams) ro = AS().upgradeRosters(save, ro, Y);
    var rep = {}; (ro.selections || []).forEach(function (x) { if (x.role === 'replacement') rep[x.playerId] = x.for; });
    var kids = ro.teams.map(function (t) {
      return el('div', { class: 'asv-team' }, [
        el('h3', { class: 'asv-team-h', text: t.name + (t.coach ? ' · Coach ' + t.coach.name : '') }),
        el('p', { class: 'asv-sub', text: 'Starters' }),
        el('div', { class: 'asv-chips' }, t.starters.map(function (id) { return chip(save, id, id === t.captainId ? 'Captain' : null); })),
        el('p', { class: 'asv-sub', text: 'Reserves' }),
        el('div', { class: 'asv-chips' }, t.reserves.map(function (id) { return chip(save, id, rep[id] ? 'Replacing ' + pname(save, rep[id]) : null); }))
      ]);
    });
    var w = ro.withdrawals || [];
    if (w.length) kids.push(el('p', { class: 'wl-note', text: 'Withdrawn: ' + w.map(function (x) { return pname(save, x.playerId) + (x.reason === 'injury' ? ' (injured)' : ''); }).join(', ') + '. Still All-Stars.' }));
    if (ro.note) kids.push(el('p', { class: 'wl-note', text: ro.note }));
    return asPanel('rosters', 'All-Star Rosters', [el('div', { class: 'asv-teams' }, kids)]);
  }
  function gamePanel(save, Y, cur) {
    var rec = save.allStar.seasons[Y] || { results: {} }, g = rec.results.game, kids = [];
    if (!g) {
      var dt = AS().dates(save, Y), ev = cur ? AS().events(save, Y).filter(function (e) { return e.key === 'game'; })[0] : null;
      kids.push(note(dt ? 'Played ' + dom.gameDate(dt.sunday, true) + '.' : 'Not played.'));
      if (ev && ev.playable) kids.push(el('div', { class: 'sc-actions' }, [
        el('button', { class: 'hd-btn is-primary', type: 'button', 'data-sc-act': 'as-sim', 'data-act-game': 'game', text: 'Simulate Event' }),
        el('button', { class: 'hd-btn', type: 'button', 'data-sc-act': 'as-live', 'data-act-game': 'game', text: ev.inProgress ? 'Resume Event' : 'Watch Event' })]));
      return asPanel('game', 'All-Star Game', kids);
    }
    var hi = Math.max(g.score[0], g.score[1]), lo = Math.min(g.score[0], g.score[1]);
    kids.push(el('p', { class: 'asv-final' }, [el('strong', { class: 'asv-gold-text', text: g.winner }), document.createTextNode((/^Team /.test(g.winner) ? ' defeats ' : ' defeat ') + g.loser + ' ' + hi + '–' + lo)]));
    if (g.mvp) kids.push(el('div', { class: 'asv-mvp is-gold' }, [el('span', { class: 'asv-sub', text: 'All-Star Game MVP' }), chip(save, g.mvp.playerId, g.mvp.line)]));
    var box = AS().gameBox(save, Y);
    if (box) {
      var lines = []; box.forEach(function (t) { t.lines.forEach(function (l) { if (l.played) lines.push({ l: l, team: t.name }); }); });
      lines.sort(function (a, b) { return b.l.pts - a.l.pts || b.l.reb + b.l.ast - (a.l.reb + a.l.ast); });
      kids.push(el('p', { class: 'asv-sub', text: 'Top scorers' }));
      kids.push(el('ol', { class: 'asv-rank' }, lines.slice(0, 5).map(function (x, i) {
        return el('li', { class: 'asv-rank-row' }, [el('span', { class: 'asv-pos', text: String(i + 1) }), chip(save, x.l.playerId, x.team), el('span', { class: 'asv-val', text: x.l.pts + ' PTS · ' + x.l.reb + ' REB · ' + x.l.ast + ' AST' })]);
      })));
    }
    if (cur) kids.push(el('div', { class: 'sc-actions' }, [el('button', { class: 'hd-btn', type: 'button', 'data-sc-act': 'as-view', 'data-act-game': 'game', text: 'View Box Score' })]));
    return asPanel('game', 'All-Star Game', kids);
  }
  function resultsPanel(save, Y) {
    var rec = save.allStar.seasons[Y] || { results: {} }, rows = [];
    [['rising', 'Rising Stars Challenge'], ['skills', 'Skills Challenge'], ['three', '3-Point Contest'], ['dunk', 'Slam Dunk Contest'], ['game', 'All-Star Game']].forEach(function (x) {
      var r = rec.results[x[0]];
      if (!r) return;
      var who = r.cancelled ? el('span', { class: 'lg-muted', text: 'Cancelled' }) : r.kind === 'game' ? el('span', { text: summary(save, { result: r }) }) : chip(save, r.winnerId);
      rows.push(el('li', { class: 'asv-res-row' + (r.cancelled ? '' : ' is-gold') }, [el('span', { class: 'asv-res-name', text: x[1] }), who]));
    });
    return asPanel('results', 'Event Results', rows.length ? [el('ul', { class: 'asv-res' }, rows)] : [note('No events have been completed yet.')]);
  }
  function recordsPanel(save) {
    var R = AS().records(save, 10), kids = [];
    function list(title, rows, val, explain) {
      if (!rows.length) return el('div', { class: 'asv-rec' }, [el('h3', { class: 'asv-round-h', text: title }), note('—')]);
      var shown = rows.slice(0, 10), extra = rows.length - shown.length;
      return el('div', { class: 'asv-rec' }, [el('h3', { class: 'asv-round-h', text: title }), el('ol', { class: 'asv-rank' }, shown.map(function (x, i) {
        var rank = i === 0 || val(rows[i - 1]) !== val(x) ? i + 1 : null;
        return el('li', { class: 'asv-rank-row' }, [el('span', { class: 'asv-pos', text: rank ? String(rank) : '' }), chip(save, x.playerId, x.Y ? seasonLabel(x.Y) + (x.round ? ' · ' + x.round : '') : null), el('span', { class: 'asv-val', text: val(x) })]);
      }))].concat(extra > 0 ? [el('p', { class: 'wl-note', text: '…and ' + extra + ' more tied.' })] : []).concat(explain ? [el('p', { class: 'wl-note', text: explain })] : []));
    }
    function n(x) { return String(x.n); }
    kids.push(list('Most All-Star selections', R.most.selections, n));
    kids.push(list('Most All-Star starts', R.most.starts, n));
    kids.push(list('Most All-Star Game MVPs', R.most.asmvp, n));
    kids.push(list('Most Slam Dunk Contest titles', R.most.dunk, n));
    kids.push(list('Most 3-Point Contest titles', R.most.three, n));
    kids.push(list('Most Skills Challenge titles', R.most.skills, n));
    kids.push(list('Most points in an All-Star Game', R.gamePts, function (x) { return x.pts + ' PTS'; }));
    kids.push(list('Highest 3-Point Contest score', R.three, function (x) { return x.value + ' / 34'; }, 'Contests in the 34-point format only.'));
    kids.push(list('Fastest Skills Challenge time', R.skills, function (x) { return x.value.toFixed(1) + 's'; }, 'Six-stage course only; tiebreakers excluded.'));
    return asPanel('records', 'All-Time All-Star Records', [el('div', { class: 'asv-recs' }, kids)]);
  }
  /** League › All-Star: one season's weekend (seasons to choose), every event and the all-time records. */
  var msgHost = null, lastSay = '';
  function say(text) { lastSay = text || ''; if (msgHost) msgHost.textContent = lastSay; }
  function leagueView(save, ctx, adopt) {
    msgHost = null;
    if (!AS()) return [];
    var cur = save.calendar.seasonYear, years = AS().seasonYears(save);
    if (years.indexOf(cur) === -1 && AS().dates(save, cur)) years.unshift(cur);
    if (!years.length) return [asPanel('overview', 'All-Star Weekend', [note('No All-Star Weekend has been held yet' + (window.HDAllStarRules.normalize(save.league.rules).allStarBreak === 'on' ? '.' : ': the All-Star break is off in Settings › All-Star.'))])];
    var Y = years.indexOf(viewYear) !== -1 ? viewYear : years[0], isCur = Y === cur;
    if (!save.allStar || !save.allStar.seasons) save = Object.assign({}, save, { allStar: { version: 1, seasons: {} } });
    var rec = save.allStar.seasons[Y] || { results: {} }, ro = rec.rosters || null, h = AS().host(save, Y), dt = AS().dates(save, Y);
    // the overview: host, dates, the events and their controls
    var nav = el('label', { class: 'asv-season' }, [el('span', { text: 'Season ' }), el('span', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', 'data-asv-season': '' }, years.map(function (y) { return el('option', { value: String(y), selected: y === Y, text: seasonLabel(y) }); }))])]);
    var facts = [['Host city', h ? h.city : '—'], ['Arena', h && h.arena ? h.arena : '—'], ['Dates', dt ? dom.gameDate(dt.friday) + ' – ' + dom.gameDate(dt.sunday) : '—']];
    var evs = isCur ? AS().events(save, Y) : [];
    var evList = isCur && evs.length ? el('ul', { class: 'asv-events' }, evs.map(function (ev) {
      var btns = [];
      if (ev.done) btns.push(el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-sc-act': 'as-view', 'data-act-game': ev.key, text: ev.kind === 'game' ? 'Box Score' : 'View Results' }));
      else if (ev.playable) {
        btns.push(el('button', { class: 'hd-btn is-primary', type: 'button', 'data-sc-act': 'as-sim', 'data-act-game': ev.key, text: 'Simulate Event' }));
        btns.push(el('button', { class: 'hd-btn', type: 'button', 'data-sc-act': 'as-live', 'data-act-game': ev.key, text: ev.inProgress ? 'Resume Event' : 'Watch Event' }));
      }
      return el('li', { class: 'asv-event' + (ev.done ? ' is-done' : '') }, [
        el('span', { class: 'asv-event-name' }, [el('strong', { text: ev.name }), el('span', { class: 'asv-chip-sub', text: dom.gameDate(ev.date) })]),
        el('span', { class: 'asv-event-status', text: statusText(save, ev) }),
        btns.length ? el('span', { class: 'sc-actions' }, btns) : null
      ]);
    })) : null;
    var S = Sn(), today = save.calendar.currentDate;
    var inWeekend = isCur && dt && S.compareDates(today, dt.friday) >= 0 && S.compareDates(today, dt.sunday) <= 0 && !rec.results.game;
    var overview = asPanel('overview', 'All-Star Weekend · ' + seasonLabel(Y), [
      el('dl', { class: 'asv-facts' }, facts.map(function (f) { return el('div', null, [el('dt', { text: f[0] }), el('dd', { text: f[1] })]); })),
      evList,
      inWeekend ? el('div', { class: 'sc-actions' }, [el('button', { class: 'hd-btn is-primary', type: 'button', 'data-asv': 'weekend', text: 'Simulate All-Star Weekend' }),
        el('span', { class: 'wl-note', text: 'Plays every remaining event, day by day, through the All-Star Game.' })]) : null,
      !isCur && !dt ? el('p', { class: 'wl-note', text: 'This season’s schedule is no longer kept; results are shown as recorded.' }) : null
    ], nav);
    var vb = votingBlock(save, Y);
    if (vb && vb.tagName === 'DETAILS') vb.open = true;              // its own panel: shown open
    var nodes = [overview, rosterPanel(save, Y, ro), asPanel('voting', 'Voting Results', [vb || note('No votes were recorded.')]),
      contestPanel(save, Y, 'skills', isCur), contestPanel(save, Y, 'three', isCur), contestPanel(save, Y, 'dunk', isCur),
      gamePanel(save, Y, isCur), resultsPanel(save, Y), recordsPanel(save)];
    function persist(copy) {
      return window.HDSaves.update(copy).then(function () { if (ctx && ctx.replaceSave) ctx.replaceSave(copy); if (adopt) adopt(copy); });
    }
    if (isCur && ro && ctx && ctx.replaceSave && window.HDCommissionerUI && window.HDCommissionerUI.allStarBar) {
      var cmBar = window.HDCommissionerUI.allStarBar(save, Y, persist, say);
      if (cmBar) { msgHost = el('p', { class: 'cm-status aw-cm-status', role: 'status', 'aria-live': 'polite', text: lastSay }); nodes.splice(1, 0, cmBar, msgHost); }
    }
    var wrap = el('div', { class: 'asv-root' }, nodes);
    wrap.addEventListener('change', function (e) {
      if (e.target.hasAttribute('data-asv-season')) { viewYear = Number(e.target.value); if (adopt) adopt(save, '[data-asv-season]'); }
    });
    wrap.addEventListener('click', function (e) {
      var t = e.target.closest('[data-sc-act]');
      if (t) { if (ctx && ctx.replaceSave) act(save, t.getAttribute('data-sc-act'), t.getAttribute('data-act-game'), persist); return; }
      t = e.target.closest('[data-asv]');
      if (!t) return;
      var a = t.getAttribute('data-asv');
      if (a === 'view') openContest(save, t.getAttribute('data-asv-key'), { seasonYear: Y });
      if (a === 'weekend') {
        if (!ctx || !ctx.replaceSave) return;
        var copy = window.HDDynasty.editableCopy(save), r;
        try { r = window.HDGameSim.simulateWeekend(copy); } catch (err) { window.alert(err.message); return; }
        if (r.blocked) { window.alert('The calendar can’t move until you accept a new job in the GM Office.'); return; }
        persist(copy);
      }
    });
    return [wrap];
  }

  window.HDAllStarUI = { cards: cards, act: act, openContest: openContest, gameSource: gameSource, leagueView: leagueView, showSeason: showSeason };
})();
