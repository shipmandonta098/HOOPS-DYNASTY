/* ==========================================================================
   HOOPS DYNASTY — All-Star Weekend UI
   Event cards for the Schedule (Simulate / Watch Live / results), the
   contest viewer (3-Point, Dunk, Skills: a live feed and leaderboard) and
   the Watch Live source for the Rising Stars and All-Star games.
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
    rising: 'Rookies vs. Sophomores · 4 × 10 minutes', game: 'East vs. West · the league’s best, chosen on stats and ratings',
    three: '8 shooters · 5 racks + money balls + 2 deep balls (max 40)', dunk: '4 dunkers · two dunks a round, five judges', skills: '8 players · timed obstacle course'
  };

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
        records: function () { return key === 'game' ? ['West', 'East'] : ['', '']; },
        facts: function () { return [['Event', ev.name], ['Date', dom.gameDate(ev.date)], ['Format', BLURB[key]], ['Rules', 'Exhibition: up-tempo, nobody fouls out. Doesn’t count toward stats or records.']]; },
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
    var ev = AS().events(work).filter(function (e) { return e.key === key; })[0] || AS().events(work, opts.seasonYear).filter(function (e) { return e.key === key; })[0];
    if (!ev) return;
    var history = !!ev.done;
    var res = history ? ev.result : AS().previewContest(work, key);
    var shown = history ? res.feed.length : 0, timer = null, playing = false, speed = 1, finished = history;
    var d = el('dialog', { class: 'wl as-contest', 'aria-label': ev.name });
    var board = el('div', { class: 'as-board' }), feed = el('ol', { class: 'wl-feed-list as-feed' }), controls = el('div', { class: 'wl-controls', role: 'toolbar', 'aria-label': 'Playback' });
    var feedBox = el('div', { class: 'wl-feed', tabindex: '0', 'aria-label': ev.name + ' feed' }, [feed]);
    d.appendChild(el('div', { class: 'wl-shell' }, [
      el('div', { class: 'wl-top' }, [
        el('span', { class: 'wl-kicker', text: 'All-Star Competitions · ' + (history ? 'Results' : 'Watch Live') }),
        el('button', { class: 'hd-btn is-quiet is-icon wl-close', type: 'button', 'data-as': 'close', 'aria-label': 'Close' }, [dom.icon('close')])
      ]),
      el('header', { class: 'as-head' }, [el('h2', { class: 'as-title', text: ev.name }), el('p', { class: 'wl-note', text: BLURB[key] + ' · ' + dom.gameDate(ev.date) })]),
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
            return el('li', { class: x.v && finished && x.id === res.winnerId && r === res.rounds[res.rounds.length - 1] ? 'is-champ' : null }, [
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
    if (r.kind === 'game') return r.winner + ' win ' + Math.max(r.score[0], r.score[1]) + '–' + Math.min(r.score[0], r.score[1]) + (r.mvp ? ' · MVP ' + pname(save, r.mvp.playerId) + ' (' + r.mvp.line + ')' : '');
    return 'Winner: ' + pname(save, r.winnerId);
  }
  function rosterLines(save, ev) {
    var ro = AS().rosters(save, save.calendar.seasonYear, { peek: true });
    function names(ids) { return ids.map(function (id) { return pname(save, id); }).join(', '); }
    if (ev.key === 'game') return [['West', names(ro.west)], ['East', names(ro.east)]];
    if (ev.key === 'rising') { var t = ro.rising.format === 'rookies-sophomores' ? [{ fullName: 'Team Rookies' }, { fullName: 'Team Sophomores' }] : [{ fullName: 'Rising Stars A' }, { fullName: 'Rising Stars B' }]; return [[t[0].fullName, names(ro.rising.teams[0])], [t[1].fullName, names(ro.rising.teams[1])]]; }
    return [['Field', names(ro[ev.key])]];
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
      var showRosters = save.calendar.currentDate >= Sn().addDays(ev.date, -21);   // announced about three weeks out
      return el('article', { class: 'as-card' + (ev.done ? ' is-done' : '') }, [
        el('div', { class: 'as-card-top' }, [el('span', { class: 'as-star', 'aria-hidden': 'true', text: '★' }), el('h4', { class: 'as-card-title', text: ev.name })]),
        el('p', { class: 'as-card-sub', text: ev.done ? summary(save, ev) : BLURB[ev.key] }),
        showRosters ? el('details', { class: 'as-rosters' }, [el('summary', { text: ev.kind === 'game' ? 'Rosters' : 'Participants' })].concat(rosterLines(save, ev).map(function (r) {
          return el('p', null, [el('strong', { text: r[0] + ': ' }), document.createTextNode(r[1])]);
        }))) : el('p', { class: 'wl-note', text: 'Rosters are announced about three weeks before the weekend.' }),
        btns.length ? el('div', { class: 'sc-actions' }, btns) : null
      ]);
    }));
  }

  /** Handle a card action. persist(copy) -> Promise stores and adopts the dynasty. */
  function act(save, kind, key, persist) {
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

  window.HDAllStarUI = { cards: cards, act: act, openContest: openContest, gameSource: gameSource };
})();
