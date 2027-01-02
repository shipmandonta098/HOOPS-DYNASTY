/* ==========================================================================
   HOOPS DYNASTY — Watch Live / Game Center
   One screen for a game: live playback of the engine (spectator mode) and,
   read-only, the box score and play-by-play of finished games.

   Live playback steps the same engine state Simulate uses; playback speed
   (Real time, ¼× … 8×) only changes how fast already-decided events are
   revealed — at slow speeds the scoreboard clock runs down between plays — so it can
   never change the outcome. Only revealed events reach the scoreboard,
   feed, box score and team stats. The in-progress game (state, RNG,
   playback position) is saved at period breaks and on "Resume Later".

     HDWatchLive.open(save, gameId, {
       mode: 'live' | 'history', tab: 'pregame' | 'summary' | 'pbp' | 'box' | 'team', summary: bool,
       persist(save) -> Promise   // store the updated dynasty
     })
   The Summary tab (period scores, leaders, stat comparison, game information,
   notable events: discipline, injuries, clutch plays) is built by HDGameSummary from the same revealed events and
   box score as the other tabs, so it never shows a play before it happens.
   A league game between active rivals carries the rivalry class under the scoreboard date, and its
   Pregame tab the rivalry designation (scripts/rivalries-ui.js pregame: class, intensity, records,
   the latest event, player rivalries between the rosters). Its play-by-play adds a rivalry line to
   real events only (HDPlayByPlay.rivalryNote), from the rivalry at tip-off (the game record's
   rec.rivalry, or HDRivalries.gameContext for a game being played).
   The Pregame tab of a league game adds the pregame snapshot recorded at tip-off (or "unavailable"),
   rendered by HDTeamMatchupUI.snapshot from scripts/matchup-snapshots.js.
   Play-by-Play Style (save.display.pbpStyle, Settings): Standard is one line per event
   (HDPlayByPlay.describe). Broadcast (HDBroadcast.rows) shows a field goal or free throw as an
   attempt row, then a result row (reaction + official line), both from the same event. Live, the
   attempt row appears first with the score unchanged, then after attemptDelay (scaled by the
   playback speed; none at 8×) the event is revealed: the result row, scoreboard, box score. The
   engine and the game clock are untouched (the attempt shares the shot's clock).
   Styles: styles/watch-live.css
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function E() { return window.HDEngine; }
  function Log() { return window.HDGameLog; }
  function Sim() { return window.HDGameSim; }
  function T() { return window.HDPlayByPlay; }
  function S() { return window.HDSchedule; }
  function Sn() { return window.HDSeason; }

  // 'real': plays at the game clock (a 12-minute quarter takes about 12 minutes)
  var SPEEDS = ['real', 0.25, 0.5, 1, 2, 4, 8];
  var SPEED_LABEL = { real: 'Real time', 0.25: '¼×', 0.5: '½×' };
  function speedLabel(s) { return SPEED_LABEL[s] || s + '×'; }
  function parseSpeed(v) { if (v === 'real') return 'real'; var n = Number(v); return SPEEDS.indexOf(n) !== -1 ? n : 1; }
  // play-by-play commentary between the statistical events (engine version 4)
  var COMMENTARY = { inbound: 1, adv: 1, pass: 1, drive: 1, screen: 1, use: 1, post: 1, iso: 1, reset: 1, switch: 1, react: 1,   // switch / react: version 8
    cover: 1, duel: 1, help: 1, rot: 1, deny: 1, tdef: 1,   // version 24: defensive actions (quick beats; possession stays with the offense)
    prb: 1,     // version 25: what the rebounder does with it
    clock: 1,   // version 27: the end-of-period clock (2-for-1, holding for the last shot)
    press: 1,   // version 29: the defense spends the clock (ball pressure, a forced reset)
    zdef: 1, fcp: 1, bx1: 1, scram: 1 };  // version 30: into a zone / back to man; version 31: the full-court press; version 32: the box-and-one; version 33: the scram
  var TABS = [['pregame', 'Pregame'], ['summary', 'Summary'], ['pbp', 'Play-by-Play'], ['box', 'Box Score'], ['team', 'Team Stats']];
  var prefs = { speed: 1 };
  try { prefs.speed = parseSpeed(localStorage.getItem('hoopsDynasty.liveSpeed')); } catch (e) { /* storage blocked */ }

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function pct(m, a) { return a ? (m / a * 100).toFixed(1) : '—'; }
  function minutes(sec) { var s = Math.round(sec); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function signed(n) { return n > 0 ? '+' + n : String(n); }

  // A scheduled league game
  function scheduleSource(work, gameId) {
    var game = S().get(work, gameId);
    if (!game) return null;
    return {
      game: game,
      ident: [game.awayId, game.homeId].map(function (id) { return S().identity(work, game.seasonYear, id); }),
      records: function () { return [game.awayId, game.homeId].map(function (id) { var r = S().record(work, game.seasonYear, id, game.phase === 'preseason' ? 'preseason' : 'regular'); return r.w + '–' + r.l; }); },
      facts: function (time12) {
        var fav = S().favoriteLine(work, game);
        var arena = (work.teams.filter(function (t) { return t.id === game.homeId; })[0] || {}).arena;
        return [['Tip-off', dom.gameDate(game.date) + ' · ' + time12(game.time) + (game.tz ? ' ' + game.tz : '')],
          ['Arena', arena ? (arena.name || arena) : '—'], ['Occasion', S().roundName(game, S().season(work, game.seasonYear))], ['Pregame line', fav.text]];
      },
      start: function () { return Sim().start(work, gameId); },
      suspend: function (snap) { Sim().suspend(work, snap); },
      finish: function (st) { return Sim().finish(work, st, { manual: true }); }
    };
  }

  function open(save, gameId, opts) {
    opts = opts || {};
    var work = window.HDDynasty.editableCopy(save);
    // Where the game comes from: a scheduled league game (default) or a
    // custom source such as All-Star Weekend (opts.source(work) -> adapter)
    var src = opts.source ? opts.source(work) : scheduleSource(work, gameId);
    if (!src) return;
    var game = src.game;
    var rec = Log().get(work, gameId);
    var mode = rec ? 'history' : (opts.mode || 'live');
    var st = null, events, boxSnap, revealed;
    var ident = src.ident;

    if (mode === 'live') {
      try { st = src.start(); } catch (err) { window.alert(err.message); return; }
      events = st.events;
      revealed = Math.min(st.view || 0, events.length);
      boxSnap = snapshot();
    } else {
      events = Log().events(rec) || null;
      revealed = events ? events.length : 0;
      boxSnap = { box: Log().box(rec), leadChanges: rec.extra.leadChanges, ties: rec.extra.ties };
    }
    var ui = { tab: opts.tab || (mode === 'live' ? (revealed ? 'pbp' : 'pregame') : 'box'), playing: false, speed: prefs.speed, follow: true,
      filter: { cat: 'all', period: 'all', team: 'all', player: 'all' }, leaderCat: 'pts', timer: null, finished: mode === 'history', busy: false,
      pending: null };   // Broadcast, live: the event whose attempt row is showing, result not yet revealed

    function snapshot() {
      var b = E().box(st);
      return { box: b, leadChanges: st.extra.leadChanges, ties: st.extra.ties };
    }
    function regPeriods() { return st ? st.rules.periods : rec.rules.periods; }
    var ver = st ? st.v : rec ? rec.v || (rec.seed && rec.seed.v) || 0 : 0;   // engine version of this game
    // Team badges in the game view: the secondary logo when the team has one, else the primary
    function badge(t) { return ident[t].secondaryLogo || ident[t].logo; }
    function teamsMeta(t) { return { abbr: ident[t].abbreviation, name: ident[t].fullName, logo: badge(t) }; }
    function shortName(key) {
      var p = key.split(':'), t = Number(p[0]), i = Number(p[1]);
      if (st) return st.teams[t].players[i].short;
      var r = rec.teams[t].players[i];
      return r ? r[1] : '';
    }
    function fullName(line) {
      if (line.name && line.name !== line.short) return line.name;
      var p = (work.players || []).concat(work.retiredPlayers || []).filter(function (x) { return x.id === line.playerId; })[0];
      return p ? p.firstName + ' ' + p.lastName : line.short;
    }
    function fullByKey(key) {
      var p = key.split(':'), t = Number(p[0]), i = Number(p[1]);
      if (st) { var sp = st.teams[t].players[i]; return sp.name || sp.short; }
      var r = rec.teams[t].players[i];
      return r ? fullName({ playerId: r[0], short: r[1] }) : '';
    }
    var personCache = {};   // player key -> the player (pronouns in Broadcast rows)
    function personByKey(key) {
      if (key in personCache) return personCache[key];
      var p = String(key).split(':'), t = Number(p[0]), i = Number(p[1]), id = st ? (st.teams[t].players[i] || {}).id : (rec.teams[t].players[i] || [])[0];
      return (personCache[key] = id ? (work.players || []).concat(work.retiredPlayers || []).filter(function (x) { return x.id === id; })[0] || null : null);
    }
    var ctx = { name: shortName, full: fullByKey, team: teamsMeta, regPeriods: 4, person: personByKey };
    var BC = window.HDBroadcast && window.HDBroadcast.style(work) === 'broadcast' ? window.HDBroadcast : null;   // Play-by-Play Style
    ctx.regPeriods = regPeriods();
    // the rivalry as it stood at tip-off: kept with a finished game, read now for a live one (league games only)
    ctx.rivalry = (function () {
      var RV = window.HDRivalries, rc = rec ? rec.rivalry : (!opts.source && RV && RV.gameContext ? RV.gameContext(work, game) : null);
      if (!rc) return null;
      var keyOf = {};
      [0, 1].forEach(function (t) {
        var list = st ? st.teams[t].players.map(function (p) { return p.id; }) : rec.teams[t].players.map(function (r) { return r && r[0]; });
        list.forEach(function (id, i) { if (id) keyOf[id] = t + ':' + i; });
      });
      var pairs = (rc.p || []).map(function (x) { return [keyOf[x[0]], keyOf[x[1]]]; }).filter(function (x) { return x[0] && x[1]; });
      return { c: rc.c || null, pairs: pairs };
    })();

    /* --- dialog skeleton --- */
    var d = el('dialog', { class: 'wl', 'aria-label': ident[0].fullName + ' at ' + ident[1].fullName });
    var board = el('header', { class: 'wl-board' });
    var tabs = el('div', { class: 'wl-tabs', role: 'tablist', 'aria-label': 'Game sections' });
    var controls = el('div', { class: 'wl-controls', role: 'toolbar', 'aria-label': 'Playback' });
    var body = el('div', { class: 'wl-body' });
    var exitPanel = el('div', { class: 'wl-exit', hidden: true, role: 'alertdialog', 'aria-label': 'Leave the game' });
    d.appendChild(el('div', { class: 'wl-shell' }, [
      el('div', { class: 'wl-top' }, [
        el('span', { class: 'wl-kicker', text: (src.kicker ? src.kicker + ' · ' : '') + (opts.summary ? 'Game Summary' : mode === 'live' ? 'Watch Live' : 'Game Center') }),
        el('button', { class: 'hd-btn is-quiet is-icon wl-close', type: 'button', 'data-wl': 'close', 'aria-label': 'Close' }, [dom.icon('close')])
      ]),
      board, tabs, mode === 'live' ? controls : null, body, exitPanel
    ]));
    document.body.appendChild(d);

    /* --- derived view of the revealed events --- */
    function view() {
      var v = { a: 0, h: 0, p: 0, c: 0, sc: null, status: 'Pregame', poss: null, fouls: [0, 0], tos: [7, 7], final: false };
      var cur = null;
      for (var i = 0; i < revealed; i++) {
        var e = events[i];
        v.a = e.a; v.h = e.h; v.p = e.p; v.c = e.c; v.sc = e.sc;
        if (e.t === 'periodStart' || e.t === 'otStart') { v.fouls = [0, 0]; cur = 'live'; }
        if (e.t === 'foul' && e.k !== 'offensive' && e.k !== 'technical') v.fouls[e.tm] = e.v2;
        if (ver >= 7 && window.HDTimeouts) {      // version 7: the same caps the engine applies (Q4: 4, then 2 under 3:00; 2 per OT)
          if (e.t === 'periodStart' || e.t === 'otStart') v.tos = v.tos.map(function (x) { return window.HDTimeouts.atPeriodStart(e.p, regPeriods(), x); });
          else if (e.p) v.tos = v.tos.map(function (x) { return window.HDTimeouts.allowance(e.p, regPeriods(), e.c / 10, x); });
        }
        if (e.t === 'timeout') v.tos[e.tm] = e.v;
        if (e.t === 'periodEnd') cur = 'end';
        if (e.t === 'gameEnd') { cur = 'final'; v.final = true; v.otLabel = e.k; }
        v.poss = possAfter(e, v.poss);
      }
      var reg = regPeriods();
      if (cur === 'final') v.status = 'Final' + (v.otLabel ? '/' + v.otLabel : '');
      else if (cur === 'end') v.status = v.p === 2 ? 'Halftime' : v.p === reg && v.a === v.h ? 'End of Regulation' : 'End of ' + (v.p > reg ? T().periodName(v.p, reg) : T().ordinal(v.p) + ' Quarter');
      else if (cur === 'live') v.status = v.p > reg ? (v.p - reg > 1 ? (v.p - reg) + 'OT' : 'Overtime') : 'Live';
      if (mode === 'history' && !events) { v.a = rec.score[0]; v.h = rec.score[1]; v.final = true; v.status = 'Final' + (rec.ot ? '/' + (rec.ot > 1 ? rec.ot : '') + 'OT' : ''); }
      if (cur !== 'live') v.poss = null;
      return v;
    }
    function possAfter(e, prev) {
      switch (e.t) {
        case 'jumpBall': return e.tm;
        case 'shot': return e.r ? 1 - e.tm : prev;
        case 'reb': case 'teamReb': return e.tm;
        case 'tov': return 1 - e.tm;
        case 'steal': case 'loose': return e.tm;
        case 'ft':
          if (/ technical$/.test(String(e.k || ''))) return prev;           // a technical free throw never changes possession
          var k = String(e.k || '').split(' ')[0].split('/'); return k[0] === k[1] && e.r ? 1 - e.tm : prev;
        case 'foul': return e.k === 'offensive' ? 1 - e.tm : 1 - e.tm;
        default: return COMMENTARY[e.t] ? e.tm : prev;
      }
    }

    /* --- scoreboard --- */
    function drawBoard() {
      var v = view();
      var recs = src.records();
      function side(t) {
        var score = t === 0 ? v.a : v.h, other = t === 0 ? v.h : v.a;
        return el('div', { class: 'wl-side' + (v.final && score > other ? ' is-winner' : '') + (v.poss === t ? ' has-ball' : '') }, [
          el('img', { class: 'wl-logo', src: badge(t), alt: '', width: 56, height: 56 }),
          el('div', { class: 'wl-team' }, [
            el('span', { class: 'wl-abbr', text: ident[t].abbreviation }),
            el('span', { class: 'wl-name', text: ident[t].fullName }),
            // each part stays whole; on a narrow board the line wraps only at the separators
            el('span', { class: 'wl-rec' }, [el('span', { class: 'wl-rec-part', text: recs[t] })].concat(v.p ? [
              ' · ', el('span', { class: 'wl-rec-part', text: 'Fouls ' + v.fouls[t] }), ' · ', el('span', { class: 'wl-rec-part', text: 'TO ' + v.tos[t] })] : []))
          ]),
          el('span', { class: 'wl-score', text: String(score) }),
          el('span', { class: 'wl-ball', 'aria-label': v.poss === t ? 'Possession' : null, text: v.poss === t ? '●' : '' })
        ]);
      }
      var live = v.p && !v.final && v.status.indexOf('End') !== 0 && v.status !== 'Halftime';
      board.textContent = '';
      board.appendChild(side(0));
      board.appendChild(el('div', { class: 'wl-mid' }, [
        el('span', { class: 'wl-status' + (live ? ' is-live' : ''), text: v.status }),
        live ? el('span', { class: 'wl-clock', text: T().periodShort(v.p, regPeriods()) + ' ' + T().clock(v.c) }) : null,
        live && v.sc != null ? el('span', { class: 'wl-shot', text: 'Shot clock ' + Math.min(v.sc, st ? st.rules.shotClock : 24) }) : null,
        el('span', { class: 'wl-date', text: dom.gameDate(game.date) }),
        !opts.source && window.HDRivalriesUI && work.rivalries ? window.HDRivalriesUI.tag(work, game) : null
      ]));
      board.appendChild(side(1));
    }

    /* --- tabs --- */
    function drawTabs() {
      tabs.textContent = '';
      TABS.forEach(function (x) {
        tabs.appendChild(el('button', { class: 'wl-tab', type: 'button', role: 'tab', 'aria-selected': String(ui.tab === x[0]), 'data-wl-tab': x[0], text: x[1] }));
      });
    }

    /* --- controls --- */
    function drawControls() {
      if (mode !== 'live') return;
      controls.textContent = '';
      if (ui.finished) {
        controls.appendChild(el('p', { class: 'wl-done', text: 'Final — the result has been recorded.' }));
        controls.appendChild(el('button', { class: 'hd-btn is-primary', type: 'button', 'data-wl': 'close', text: 'Close' }));
        return;
      }
      var between = st.period === 0 || st.between;
      controls.appendChild(el('button', { class: 'hd-btn is-primary wl-play', type: 'button', 'data-wl': ui.playing ? 'pause' : 'play', 'aria-pressed': String(ui.playing),
        text: ui.playing ? 'Pause' : (revealed ? 'Play' : 'Tip Off') }));
      controls.appendChild(el('div', { class: 'hd-segmented wl-speed', role: 'radiogroup', 'aria-label': 'Playback speed' }, SPEEDS.map(function (s) {
        return el('label', { class: s === 'real' ? 'wl-speed-real' : null }, [el('input', { type: 'radio', name: 'wl-speed-' + gameId, value: String(s), checked: ui.speed === s, 'data-wl-speed': '',
          'aria-label': s === 'real' ? 'Real time (game clock)' : s < 1 ? (s === 0.5 ? 'Half speed' : 'Quarter speed') : s + ' times speed' }), el('span', { text: speedLabel(s) })]);
      })));
      controls.appendChild(el('button', { class: 'hd-btn', type: 'button', 'data-wl': 'quarter', text: between && st.period ? 'Play Next Period' : 'Skip to End of Period' }));
      if (st.period < 2 || (st.period === 2 && !st.between)) controls.appendChild(el('button', { class: 'hd-btn', type: 'button', 'data-wl': 'half', text: 'Simulate to Halftime' }));
      controls.appendChild(el('button', { class: 'hd-btn', type: 'button', 'data-wl': 'end', text: 'Simulate to End' }));
    }

    /* --- sections --- */
    function drawBody() {
      body.textContent = '';
      body.setAttribute('role', 'tabpanel');
      if (ui.tab === 'pregame') body.appendChild(pregame());
      else if (ui.tab === 'summary') body.appendChild(summarySection());
      else if (ui.tab === 'pbp') body.appendChild(feedSection());
      else if (ui.tab === 'box') body.appendChild(boxSection());
      else body.appendChild(teamStats());
    }

    function pregame() {
      var wrap = el('div', { class: 'wl-pre' });
      wrap.appendChild(el('dl', { class: 'wl-facts' }, src.facts(time12).map(function (r) { return el('div', null, [el('dt', { text: r[0] }), el('dd', { text: String(r[1]) })]); })));
      // the rivalry designation (scripts/rivalries-ui.js; league games only, no links: the game stays on screen)
      var rv = !opts.source && window.HDRivalriesUI && work.rivalries ? window.HDRivalriesUI.pregame(work, game) : null;
      if (rv) wrap.appendChild(rv);
      var teams = st ? st.teams.map(function (t) { return t.players.map(function (p) { return { short: p.short, name: p.name, pos: p.pos, ovr: p.ovr, starter: p.starter }; }); })
        : rec.teams.map(function (t) { return t.players.map(function (p) { return { short: p[1], pos: p[2], starter: !!p[3], name: fullName({ playerId: p[0], short: p[1] }) }; }); });
      wrap.appendChild(el('div', { class: 'wl-pre-grid' }, teams.map(function (list, t) {
        return el('section', { class: 'wl-card' }, [
          el('h3', { class: 'wl-card-title' }, [el('img', { src: badge(t), alt: '', width: 24, height: 24 }), document.createTextNode(ident[t].fullName + ' starters')]),
          el('ol', { class: 'wl-starters' }, list.filter(function (p) { return p.starter; }).map(function (p) {
            return el('li', null, [el('span', { class: 'wl-pos', text: p.pos }), el('span', { class: 'wl-pname', text: p.name || p.short }), p.ovr ? el('span', { class: 'wl-ovr', text: String(p.ovr) }) : null]);
          })),
          el('p', { class: 'wl-note', text: 'Bench: ' + list.filter(function (p) { return !p.starter; }).slice(0, 5).map(function (p) { return p.short; }).join(', ') + (list.length > 10 ? '…' : '') })
        ]);
      })));
      // the matchup as it stood at tip-off (scripts/matchup-snapshots.js via HDTeamMatchupUI; league games only)
      if (!opts.source && window.HDTeamMatchupUI && window.HDTeamMatchupUI.snapshot && window.HDMatchupSnapshots) wrap.appendChild(window.HDTeamMatchupUI.snapshot(work, game.id, { starters: false }));
      if (mode === 'live' && !revealed) wrap.appendChild(el('p', { class: 'wl-note', text: 'You’re watching as a spectator. The result is decided by the same engine as Simulate — playback speed never changes it.' }));
      return wrap;
    }

    // Feed
    var feedList = null, feedBox = null, jumpBtn = null, shownTo = 0, lastPeriod = 0, attemptShown = -1;
    function players() {
      var out = [];
      var src = st ? st.teams.map(function (t) { return t.players.map(function (p) { return p.short; }); }) : rec.teams.map(function (t) { return t.players.map(function (p) { return p[1]; }); });
      src.forEach(function (list, t) { list.forEach(function (n, i) { out.push([t + ':' + i, ident[t].abbreviation + ' · ' + n]); }); });
      return out;
    }
    function matches(e) {
      var f = ui.filter;
      if (f.cat !== 'all' && T().categories(e).indexOf(f.cat) === -1) return false;
      if (f.period !== 'all' && String(e.p) !== f.period) return false;
      if (f.team !== 'all' && String(T().side(e)) !== f.team) return false;
      if (f.player !== 'all' && e.p1 !== f.player && e.p2 !== f.player && e.k !== f.player) return false;
      return true;
    }
    function feedSection() {
      var wrap = el('div', { class: 'wl-feed-wrap' });
      if (!events) {
        wrap.appendChild(el('p', { class: 'wl-empty', text: 'Play-by-play isn’t available for this game. It was played before play-by-play was kept (older league games keep their box score only).' }));
        return wrap;
      }
      var maxP = 0; events.forEach(function (e) { if (e.p > maxP) maxP = e.p; });
      function sel(key, label, options) {
        return el('label', { class: 'wl-field' }, [el('span', { class: 'wl-field-label', text: label }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select', 'data-wl-filter': key }, options.map(function (o) { return el('option', { value: o[0], text: o[1], selected: ui.filter[key] === o[0] }); }))])]);
      }
      var periods = [['all', 'All Periods']];
      for (var p = 1; p <= maxP; p++) periods.push([String(p), T().periodName(p, regPeriods())]);
      var narrow = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
      var active = Object.keys(ui.filter).filter(function (k) { return ui.filter[k] !== 'all'; }).length;
      wrap.appendChild(el('details', { class: 'wl-filter-box', open: !narrow || active > 0 || ui.filtersOpen }, [
        el('summary', { class: 'wl-filter-sum', text: 'Filters' + (active ? ' (' + active + ')' : '') }),
        el('div', { class: 'wl-filters' }, [
        sel('cat', 'Show', T().FILTERS),
        sel('period', 'Period', periods),
        sel('team', 'Team', [['all', 'Both Teams'], ['0', ident[0].fullName], ['1', ident[1].fullName]]),
        sel('player', 'Player', [['all', 'All Players']].concat(players()))
      ])]));
      feedBox = el('div', { class: 'wl-feed', tabindex: '0', 'aria-label': 'Play-by-play' });
      feedList = el('ol', { class: 'wl-feed-list' });
      feedBox.appendChild(feedList);
      jumpBtn = el('button', { class: 'hd-btn is-primary wl-jump', type: 'button', 'data-wl': 'jump', hidden: true, text: 'Jump to Live ↓' });
      wrap.appendChild(feedBox);
      if (mode === 'live') wrap.appendChild(jumpBtn);
      shownTo = 0; lastPeriod = 0; attemptShown = -1;
      appendFeed();
      feedBox.addEventListener('scroll', function () {
        var atEnd = feedBox.scrollHeight - feedBox.scrollTop - feedBox.clientHeight < 40;
        ui.follow = atEnd;
        if (jumpBtn) jumpBtn.hidden = atEnd || mode !== 'live' || ui.finished;
      });
      requestAnimationFrame(function () { if (ui.follow && mode === 'live') scrollEnd(); else if (mode === 'history') feedBox.scrollTop = 0; });
      return wrap;
    }
    function scrollEnd() { if (!feedBox) return; feedBox.scrollTop = feedBox.scrollHeight; }
    // one feed row: r = { text, kind, scoring, score: [a, h], miss? } (Standard: kind 'line', the event's own score)
    function feedRow(e, team, r) {
      if (r.team != null) team = r.team;
      return el('li', { class: 'wl-ev' + (r.scoring ? ' is-scoring' : '') + (e.tm < 0 ? ' is-admin' : '') + (r.kind === 'attempt' ? ' is-attempt' : '') + (r.kind === 'result' && r.miss ? ' is-miss' : '') }, [
        el('span', { class: 'wl-seq', text: String(e.s) }),
        el('span', { class: 'wl-time', text: T().clock(e.c) }),
        team >= 0 ? el('span', { class: 'wl-ev-team' }, [el('img', { src: badge(team), alt: '', width: 20, height: 20 }), el('span', { text: ident[team].abbreviation })]) : el('span', { class: 'wl-ev-team' }),
        r.lead && r.text.indexOf(r.lead) === 0
          ? el('span', { class: 'wl-text' }, [el('span', { class: 'wl-react', text: r.lead }), document.createTextNode(r.text.slice(r.lead.length))])
          : el('span', { class: 'wl-text', text: r.text }),
        el('span', { class: 'wl-run' }, [el('span', { class: r.scoring && e.tm === 0 ? 'is-up' : null, text: String(r.score[0]) }), document.createTextNode('–'), el('span', { class: r.scoring && e.tm === 1 ? 'is-up' : null, text: String(r.score[1]) })])
      ]);
    }
    function periodHead(frag, e) {
      if (e.p !== lastPeriod && e.p > 0 && (ui.filter.period === 'all' || String(e.p) === ui.filter.period)) {
        lastPeriod = e.p;
        frag.appendChild(el('li', { class: 'wl-period' }, [el('h3', { text: T().periodName(e.p, regPeriods()) })]));
      }
    }
    function appendFeed() {
      if (!feedList || !events) return;
      var frag = document.createDocumentFragment(), added = 0;
      for (; shownTo < revealed; shownTo++) {
        var e = events[shownTo];
        periodHead(frag, e);
        if (!matches(e)) continue;
        var dsc = T().describe(e, ctx), note = T().rivalryNote ? T().rivalryNote(events, shownTo, ctx) : '';
        var list = BC ? BC.rows(events, shownTo, ctx) : [{ text: dsc.text, kind: 'line', scoring: dsc.scoring, score: [e.a, e.h] }];
        if (attemptShown === shownTo && list[0].kind === 'attempt') list = list.slice(1);     // its attempt row is already on screen
        if (note) list[list.length - 1] = Object.assign({}, list[list.length - 1], { text: list[list.length - 1].text + ' ' + note });
        list.forEach(function (r) { frag.appendChild(feedRow(e, dsc.team, r)); added++; });
      }
      // Broadcast, live: the next shot is in the air — its attempt row only, the score as it stands
      if (BC && ui.pending === revealed && revealed < events.length && attemptShown !== revealed) {
        var pe = events[revealed];
        periodHead(frag, pe);
        if (matches(pe)) { frag.appendChild(feedRow(pe, T().describe(pe, ctx).team, BC.rows(events, revealed, ctx)[0])); added++; }
        attemptShown = revealed;
      }
      if (!feedList.childNodes.length && !frag.childNodes.length) feedList.appendChild(el('li', { class: 'wl-empty-li', text: revealed ? 'No plays match these filters.' : 'The game hasn’t started yet.' }));
      else if (frag.childNodes.length) { var empty = feedList.querySelector('.wl-empty-li'); if (empty) empty.remove(); }
      feedList.appendChild(frag);
      if (added && ui.follow && mode === 'live') scrollEnd();
    }

    // Box score
    function boxSection() {
      var wrap = el('div', { class: 'wl-boxes' });
      var b = boxSnap.box;
      var reg = regPeriods();
      // line score
      var nP = Math.max(b[0].periods.length, b[1].periods.length, 4);
      var head = [el('th', { scope: 'col', text: '' })];
      for (var p = 1; p <= nP; p++) head.push(el('th', { scope: 'col', text: T().periodShort(p, reg) }));
      head.push(el('th', { scope: 'col', text: 'T' }));
      wrap.appendChild(el('div', { class: 'wl-scroll' }, [el('table', { class: 'wl-table wl-line' }, [
        el('thead', null, [el('tr', null, head)]),
        el('tbody', null, b.map(function (side, t) {
          var cells = [el('th', { scope: 'row', text: ident[t].abbreviation })];
          // a period either side has scored in has started for both: a side without an entry there scored 0
          var begun = Math.max(b[0].periods.length, b[1].periods.length);
          for (var q = 0; q < nP; q++) cells.push(el('td', { text: q < begun ? String(side.periods[q] || 0) : '' }));
          cells.push(el('td', { class: 'wl-total', text: String(side.totals.pts) }));
          return el('tr', null, cells);
        }))
      ])]));
      var COLS = ['MIN', 'PTS', 'FG', 'FG%', '3P', '3P%', 'FT', 'FT%', 'ORB', 'DRB', 'REB', 'AST', 'STL', 'DEFL', 'BLK', 'TOV', 'PF', '+/-'];
      function cells(l) {
        return [minutes(l.sec), l.pts, l.fg + '-' + l.fga, pct(l.fg, l.fga), l.tp + '-' + l.tpa, pct(l.tp, l.tpa), l.ft + '-' + l.fta, pct(l.ft, l.fta),
          l.orb, l.drb, l.orb + l.drb, l.ast, l.stl, l.defl == null ? '—' : l.defl, l.blk, l.tov, l.pf, l.pm == null ? '' : signed(l.pm)];
      }
      b.forEach(function (side, t) {
        var rows = [];
        function group(label, list) {
          rows.push(el('tr', { class: 'wl-group' }, [el('th', { scope: 'colgroup', colspan: String(COLS.length + 1), text: label })]));
          list.forEach(function (l) {
            var nameCell = el('th', { scope: 'row', class: 'wl-pcell' }, [el('span', { class: 'wl-pname', text: fullName(l) }), el('span', { class: 'wl-pos', text: l.pos }), l.out ? el('span', { class: 'wl-fo', title: l.inj && window.HDInjuries ? 'Left the game with ' + window.HDInjuries.describe(l.inj, injurySide(l)) : null,
              text: l.inj ? 'Injured' : l.tf >= 2 ? 'Ejected' : 'Fouled out' }) : null]);
            if (l.dnp) rows.push(el('tr', { class: 'is-dnp' }, [nameCell, el('td', { colspan: String(COLS.length), class: 'wl-dnp', text: 'DNP — Coach’s Decision' })]));
            else rows.push(el('tr', null, [nameCell].concat(cells(l).map(function (c) { return el('td', { text: String(c) }); }))));
          });
        }
        group('Starters', side.lines.filter(function (l) { return l.starter; }));
        group('Bench', side.lines.filter(function (l) { return !l.starter; }));
        var tt = side.totals;
        rows.push(el('tr', { class: 'wl-totals' }, [el('th', { scope: 'row', text: 'Totals' })].concat(
          cells({ sec: tt.sec, pts: tt.pts, fg: tt.fg, fga: tt.fga, tp: tt.tp, tpa: tt.tpa, ft: tt.ft, fta: tt.fta, orb: tt.orb, drb: tt.drb, ast: tt.ast, stl: tt.stl, defl: tt.defl, blk: tt.blk, tov: tt.tov, pf: tt.pf, pm: null })
            .map(function (c) { return el('td', { text: String(c) }); }))));
        wrap.appendChild(el('section', { class: 'wl-card' }, [
          el('h3', { class: 'wl-card-title' }, [el('img', { src: badge(t), alt: '', width: 24, height: 24 }), document.createTextNode(ident[t].fullName)]),
          el('div', { class: 'wl-scroll' }, [el('table', { class: 'wl-table wl-box' }, [
            el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: 'Player' })].concat(COLS.map(function (c) { return el('th', { scope: 'col', text: c }); })))]),
            el('tbody', null, rows)
          ])]),
          techNote(side)
        ]));
      });
      if (mode === 'live' && !ui.finished) wrap.appendChild(el('p', { class: 'wl-note', text: 'Updates after each possession is shown.' }));
      return wrap;
    }

    // "Technical fouls: L. Dončić 2, Head coach 1" (engine version 10+; nothing when none were called)
    // the side (left / right) of an in-game injury, from its event (engine version 14)
    function injurySide(l) {
      var key = null;
      [0, 1].forEach(function (t) { (rec || {}).teams && rec.teams[t].players.forEach(function (r, i) { if (r[0] === l.playerId) key = t + ':' + i; }); });
      if (!key && st) [0, 1].forEach(function (t) { st.teams[t].players.forEach(function (p, i) { if (p.id === l.playerId) key = t + ':' + i; }); });
      var evs = st ? st.events : (rec && window.HDGameLog ? window.HDGameLog.events(rec) : []);
      var e = (evs || []).filter(function (x) { return x.t === 'injury' && x.p1 === key; })[0];
      return e ? e.v2 : null;
    }

    function techNote(side) {
      var parts = side.lines.filter(function (l) { return l.tf > 0; }).map(function (l) { return fullName(l) + ' ' + l.tf; });
      if (side.totals.coachTech > 0) parts.push('Head coach ' + side.totals.coachTech);
      return parts.length ? el('p', { class: 'wl-note wl-tech', text: 'Technical fouls: ' + parts.join(', ') }) : null;
    }

    // Summary: a compact read of the game so far (scripts/game-summary.js)
    function playerRecord(id) {
      return (work.players || []).concat(work.retiredPlayers || []).filter(function (x) { return x.id === id; })[0] || null;
    }
    // The team's color for bars and accents: its primary, unless that nearly vanishes on this
    // theme's panels (a black primary on a dark theme): then its most visible other color
    function lum(hex) {
      var v = [1, 3, 5].map(function (i) { var c = parseInt(hex.substr(i, 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
      return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    }
    function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
    function teamColor(t) {
      var c = ident[t].colors || {}, primary = dom.hex(c.primary, '#808080');
      var m = /#[0-9a-f]{6}/i.exec(getComputedStyle(d).getPropertyValue('--surface') || ''), bg = m ? m[0] : null;
      if (!bg || contrast(primary, bg) >= 2) return primary;
      return [primary, c.secondary, c.tertiary].map(function (x) { return dom.hex(x, primary); })
        .sort(function (a, b) { return contrast(b, bg) - contrast(a, bg); })[0];
    }
    function summarySection() {
      var sum = window.HDGameSummary.build({ events: events, upto: revealed, box: boxSnap.box, regPeriods: regPeriods(), version: ver,
        extra: rec ? rec.extra : null, name: shortName, abbr: function (t) { return ident[t].abbreviation; } });
      var started = revealed > 0 || mode === 'history';
      function dash(v) { return v == null ? '—' : String(v); }
      function teamCell(t) { return el('span', { class: 'wl-sum-team' }, [el('img', { src: badge(t), alt: '', width: 22, height: 22 }), el('span', { text: ident[t].abbreviation })]); }

      // score by period: a dash until a period starts; overtime columns once played
      var line = el('section', { class: 'wl-card wl-sum-line', 'aria-label': 'Score by period' }, [
        el('h3', { class: 'wl-card-title', text: 'Scoring' }),
        el('div', { class: 'wl-scroll' }, [el('table', { class: 'wl-table wl-sum-qtr' }, [
          el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: 'Team' })].concat(sum.labels.map(function (l) { return el('th', { scope: 'col', text: l }); }))
            .concat([el('th', { scope: 'col', text: 'Total' })]))]),
          el('tbody', null, [0, 1].map(function (t) {
            return el('tr', null, [el('th', { scope: 'row' }, [teamCell(t)])].concat(sum.periods[t].map(function (v) { return el('td', { text: dash(v) }); }))
              .concat([el('td', { class: 'wl-total', text: String(sum.score[t]) })]));
          }))
        ])])
      ]);

      // game leaders
      var cat = window.HDGameSummary.CATS.filter(function (c) { return c[0] === ui.leaderCat; })[0] || window.HDGameSummary.CATS[0];
      var leaders = el('section', { class: 'wl-card wl-sum-leaders', 'aria-label': 'Game leaders' }, [
        el('div', { class: 'wl-sum-head' }, [
          el('h3', { class: 'wl-card-title', text: 'Game Leaders' }),
          el('fieldset', { class: 'hd-segmented wl-sum-cats', 'aria-label': 'Leader category' }, window.HDGameSummary.CATS.map(function (c) {
            return el('label', null, [el('input', { type: 'radio', name: 'wl-lead-' + gameId, value: c[0], checked: c[0] === cat[0], 'data-wl-leader': '', 'aria-label': c[2] }), el('span', { text: c[1] })]);
          }))
        ]),
        el('div', { class: 'wl-sum-lead-grid' }, sum.leaders[cat[0]].map(function (ld, t) { return leaderCard(ld, t, cat); }))
      ]);

      // team comparison
      var cmp = el('section', { class: 'wl-card wl-sum-cmp', 'aria-label': 'Game stats comparison', style: { '--wl-c0': teamColor(0), '--wl-c1': teamColor(1) } }, [
        el('div', { class: 'wl-sum-head' }, [el('h3', { class: 'wl-card-title', text: 'Game Stats' }),
          el('div', { class: 'wl-sum-key' }, [teamCell(0), teamCell(1)])]),
        el('ul', { class: 'wl-sum-rows' }, sum.compare.map(function (r) {
          function bar(v, t) { return el('span', { class: 'wl-sum-track is-t' + t }, [el('span', { class: 'wl-sum-fill', style: { width: (v.bar * 100).toFixed(1) + '%' } })]); }
          var better = r.values[0].value != null && r.values[1].value != null && r.values[0].text !== r.values[1].text
            ? ((r.values[0].value > r.values[1].value) !== (r.key === 'tov' || r.key === 'pf') ? 0 : 1) : -1;
          return el('li', { class: 'wl-sum-row' }, [
            el('span', { class: 'wl-sum-val' + (better === 0 ? ' is-up' : ''), text: r.values[0].text, title: r.values[0].detail || null }),
            el('span', { class: 'wl-sum-label', text: r.label }),
            el('span', { class: 'wl-sum-val is-right' + (better === 1 ? ' is-up' : ''), text: r.values[1].text, title: r.values[1].detail || null }),
            bar(r.values[0], 0), bar(r.values[1], 1)
          ]);
        }))
      ]);

      // game information
      var i = sum.info;
      var facts = [['Lead changes', dash(i.leadChanges)], ['Times tied', dash(i.ties)],
        ['Largest lead · ' + ident[0].abbreviation, dash(i.largest[0])], ['Largest lead · ' + ident[1].abbreviation, dash(i.largest[1])],
        ['Technical fouls', dash(i.technicals)], ['Flagrant fouls', dash(i.flagrants)], ['Ejections', dash(i.ejections)]];
      if (i.ot) facts.push(['Overtime periods', String(i.ot)]);
      var info = el('section', { class: 'wl-card wl-sum-info', 'aria-label': 'Game information' }, [
        el('h3', { class: 'wl-card-title', text: 'Game Information' }),
        el('dl', { class: 'wl-facts wl-sum-facts' }, facts.map(function (f) { return el('div', null, [el('dt', { text: f[0] }), el('dd', { text: f[1] })]); }))
      ]);

      // notable events: discipline, injuries, clutch plays (HDGameSummary)
      var notable = el('section', { class: 'wl-card wl-sum-notes', 'aria-label': 'Notable game events' }, [
        el('h3', { class: 'wl-card-title', text: 'Notable Events' }),
        !events ? el('p', { class: 'wl-note', text: 'Unavailable: this game kept its box score only, without play-by-play.' })
          : !sum.notable.length ? el('p', { class: 'wl-note', text: 'No notable events yet.' })
          : el('ol', { class: 'wl-sum-events' }, sum.notable.map(function (n) {
            return el('li', null, [
              el('span', { class: 'wl-sum-when', text: n.label + ' · ' + n.clock }),
              el('img', { src: badge(n.team), alt: '', width: 18, height: 18 }),
              el('span', { class: 'wl-sum-ev' }, [el('span', { class: 'wl-sum-type is-' + (n.kind || 'discipline'), text: n.type }), document.createTextNode(n.text)])
            ]);
          }))
      ]);

      var wrap = el('div', { class: 'wl-sum' }, [
        el('div', { class: 'wl-sum-col' }, [line, leaders, info, notable]),
        el('div', { class: 'wl-sum-col' }, [cmp])
      ]);
      if (!started) wrap.insertBefore(el('p', { class: 'wl-note wl-sum-wait', text: 'The summary fills in once the game tips off.' }), wrap.firstChild);
      else if (mode === 'live' && !ui.finished) wrap.appendChild(el('p', { class: 'wl-note wl-sum-wait', text: 'Through the play shown. Leaders and team stats update after each possession.' }));
      return wrap;
    }
    function leaderCard(ld, t, cat) {
      var card = el('article', { class: 'wl-lead', style: { '--wl-tc': teamColor(t) } });
      if (!ld) {
        card.appendChild(el('div', { class: 'wl-lead-top' }, [el('img', { class: 'wl-lead-logo', src: badge(t), alt: '', width: 22, height: 22 }), el('span', { class: 'wl-lead-abbr', text: ident[t].abbreviation })]));
        card.appendChild(el('p', { class: 'wl-note', text: 'No ' + cat[2].toLowerCase() + (ui.finished || mode === 'history' ? ' recorded.' : ' yet.') }));
        card.classList.add('is-empty');
        return card;
      }
      var l = ld.line, p = playerRecord(l.playerId);
      var jersey = { primary: dom.hex((ident[t].colors || {}).primary, '#808080'), secondary: dom.hex((ident[t].colors || {}).secondary, '#dddddd') };
      card.appendChild(el('div', { class: 'wl-lead-pic' }, [p && p.portrait ? dom.portrait(p.portrait, { className: 'wl-lead-portrait', jersey: jersey }) : el('span', { class: 'wl-lead-portrait is-blank', 'aria-hidden': 'true' })]));
      card.appendChild(el('div', { class: 'wl-lead-info' }, [
        el('div', { class: 'wl-lead-top' }, [el('img', { class: 'wl-lead-logo', src: badge(t), alt: '', width: 22, height: 22 }), el('span', { class: 'wl-lead-abbr', text: ident[t].abbreviation })]),
        l.playerId ? el('button', { class: 'wl-lead-name pp-trigger', type: 'button', 'data-player-id': l.playerId, 'data-season': String(game.seasonYear), 'aria-haspopup': 'dialog', text: fullName(l) })
          : el('span', { class: 'wl-lead-name', text: fullName(l) }),
        el('span', { class: 'wl-lead-meta', text: (p && p.jerseyNumber != null ? '#' + p.jerseyNumber + ' · ' : '') + (l.pos || '—') }),
        el('span', { class: 'wl-lead-stat' }, [el('strong', { text: String(ld.value) }), el('span', { text: ' ' + cat[1] })]),
        ld.tied ? el('span', { class: 'wl-lead-tie', text: 'Tied with ' + ld.tied + (ld.tied === 1 ? ' teammate' : ' teammates') }) : null
      ]));
      return card;
    }

    function teamStats() {
      var b = boxSnap.box, a = b[0].totals, h = b[1].totals;
      var rows = [
        ['Points', a.pts, h.pts], ['Field goals', a.fg + '-' + a.fga, h.fg + '-' + h.fga], ['Field goal %', pct(a.fg, a.fga), pct(h.fg, h.fga)],
        ['Three-pointers', a.tp + '-' + a.tpa, h.tp + '-' + h.tpa], ['Three-point %', pct(a.tp, a.tpa), pct(h.tp, h.tpa)],
        ['Free throws', a.ft + '-' + a.fta, h.ft + '-' + h.fta], ['Free throw %', pct(a.ft, a.fta), pct(h.ft, h.fta)],
        ['Offensive rebounds', a.orb, h.orb], ['Defensive rebounds', a.drb, h.drb], ['Total rebounds', a.reb, h.reb],
        ['Assists', a.ast, h.ast], ['Steals', a.stl, h.stl], ['Deflections', a.defl, h.defl, '—'], ['Blocks', a.blk, h.blk], ['Turnovers', a.tov, h.tov], ['Fouls', a.pf, h.pf],
        ['Points in the paint', a.paint, h.paint], ['Fast-break points', a.fastBreak, h.fastBreak], ['Second-chance points', a.second, h.second],
        ['Bench points', a.bench, h.bench], ['Points off turnovers', a.offTO, h.offTO], ['Largest lead', a.largestLead, h.largestLead]
      ];
      return el('div', { class: 'wl-card' }, [
        el('table', { class: 'wl-table wl-team-stats' }, [
          el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: ident[0].abbreviation }), el('th', { scope: 'col', text: '' }), el('th', { scope: 'col', text: ident[1].abbreviation })])]),
          el('tbody', null, rows.map(function (r) { var none = r[3] || 0; return el('tr', null, [el('td', { text: String(r[1] == null ? none : r[1]) }), el('th', { scope: 'row', text: r[0] }), el('td', { text: String(r[2] == null ? none : r[2]) })]); }))
        ]),
        el('p', { class: 'wl-note', text: 'Lead changes: ' + boxSnap.leadChanges + ' · Times tied: ' + boxSnap.ties })
      ]);
    }

    function time12(t) { var h = Number(t.slice(0, 2)), m = t.slice(3); return (h % 12 || 12) + ':' + m + (h >= 12 ? ' PM' : ' AM'); }

    /* --- playback --- */
    // seconds of wall time per second of game clock is the "speed"; 'real' = the clock itself
    function delayFor(e, prev) {
      if (ui.speed === 'real') {
        if (!prev || prev.p !== e.p) return 4000;                                 // period change: a short pause, not a 15-minute halftime
        return Math.max(350, Math.min(60000, (prev.c - e.c) * 100));             // tenths of a second -> ms; simultaneous plays still read one at a time
      }
      var s = 0.45;
      if (e.t === 'periodEnd' || e.t === 'periodStart' || e.t === 'otStart') s = 1.6;
      else if (COMMENTARY[e.t]) s = prev && prev.p === e.p ? Math.max(0.3, Math.min(1.2, (prev.c - e.c) / 10 * 0.1)) : 0.3;   // passes, drives…: quicker beats
      else if (e.t === 'sub' || e.t === 'foul' || e.t === 'teamReb' || e.t === 'steal' || e.t === 'block') s = 0.35;
      else if (prev && prev.p === e.p) s = Math.max(0.45, Math.min(2.2, (prev.c - e.c) / 10 * 0.12));
      return s * 1000 / ui.speed;
    }
    // Broadcast: the pause between a shot going up and its result (wall time only; the game clock doesn't move)
    function attemptDelay() {
      if (ui.speed === 'real') return 1200;
      if (ui.speed >= SPEEDS[SPEEDS.length - 1]) return 0;                        // the fastest speed: both rows at once, in order
      return Math.min(1800, 800 / ui.speed);
    }
    function breakDelay() { return ui.speed === 'real' ? 6000 : 2400 / ui.speed; }
    // Slow speeds: run the scoreboard clocks down between plays instead of jumping
    function stopClock() { if (ui.clockTimer) { clearInterval(ui.clockTimer); ui.clockTimer = null; } }
    function runClock(prev, next, ms) {
      stopClock();
      if (!next || !prev || next.p !== prev.p || ms < 1500 || prev.c - next.c < 20) return;
      var t0 = Date.now(), gap = prev.c - next.c, samePos = next.pos === prev.pos;
      ui.clockTimer = setInterval(function () {
        var f = Math.min(1, (Date.now() - t0) / ms), c = Math.round(prev.c - gap * f);
        var ck = d.querySelector('.wl-clock'), sh = d.querySelector('.wl-shot');
        if (ck) ck.textContent = T().periodShort(prev.p, regPeriods()) + ' ' + T().clock(c);
        if (sh && samePos && prev.sc != null) sh.textContent = 'Shot clock ' + Math.max(0, Math.min(st ? st.rules.shotClock : 24, prev.sc - Math.floor((prev.c - c) / 10)));
        if (f >= 1) stopClock();
      }, 250);
    }
    function tick() {
      ui.timer = null;
      if (!ui.playing || ui.finished) return;
      if (revealed < events.length) {
        // Broadcast: the shot goes up first (attempt row, score unchanged), the result after a beat
        var ad = attemptDelay();
        if (BC && ad > 0 && ui.pending !== revealed && BC.attemptAt(events, revealed)) {
          ui.pending = revealed;
          if (ui.tab === 'pbp') appendFeed();
          ui.timer = setTimeout(tick, ad);
          return;
        }
        ui.pending = null;
        revealed++;
        var e = events[revealed - 1];
        if (revealed === events.length) boxSnap = snapshot();
        refreshLive();
        if (e.t === 'periodEnd') persistLive();
        if (revealed < events.length) { var wait = delayFor(events[revealed], e); ui.timer = setTimeout(tick, wait); runClock(e, events[revealed], wait); }
        else { stopClock(); ui.timer = setTimeout(tick, e.t === 'periodEnd' ? breakDelay() : 0); }
        return;
      }
      if (st.done) { complete(); return; }
      // The reveal caught up with the engine: generate the next play, then wait
      // its proper delay after the last play shown (not a near-zero gap)
      var lastShown = events[revealed - 1];
      for (var guard = 0; revealed >= events.length && !st.done && guard < 50; guard++) E().step(st);
      if (revealed < events.length && lastShown) {
        var w = delayFor(events[revealed], lastShown);
        if (lastShown.t === 'periodEnd') w = Math.max(0, w - breakDelay());      // the break already paused
        ui.timer = setTimeout(tick, w); runClock(lastShown, events[revealed], w);
      } else ui.timer = setTimeout(tick, 0);
    }
    function refreshLive() {
      drawBoard();
      if (ui.tab === 'pbp') appendFeed();
      else if (ui.tab === 'box' || ui.tab === 'team' || ui.tab === 'summary') { var y = body.scrollTop; drawBody(); body.scrollTop = y; }
    }
    function play() { if (ui.finished) return; ui.playing = true; if (ui.tab === 'pregame') { ui.tab = 'pbp'; drawTabs(); drawBody(); } drawControls(); if (!ui.timer) tick(); }
    function pause() { ui.playing = false; stopClock(); if (ui.timer) { clearTimeout(ui.timer); ui.timer = null; } drawControls(); persistLive(); }
    function jumpTo(until) {
      var wasPlaying = ui.playing;
      if (ui.timer) { clearTimeout(ui.timer); ui.timer = null; }
      if (until === 'period' && st.between) E().step(st);       // the next period starts
      stopClock();
      E().run(st, until);
      ui.pending = null;
      revealed = events.length;
      boxSnap = snapshot();
      if (st.done) { complete(); return; }
      ui.playing = false;
      drawAll();
      persistLive();
      if (wasPlaying) drawControls();
    }

    var saving = Promise.resolve();
    function persist() {
      var copy = window.HDDynasty.editableCopy(work);
      saving = saving.then(function () { return opts.persist ? opts.persist(copy) : null; }).catch(function () { window.alert('The game couldn’t be saved.'); });
      return saving;
    }
    function persistLive() {
      if (mode !== 'live' || ui.finished || !st) return saving;
      var snap = clone(st); snap.view = revealed;
      src.suspend(snap);
      return persist();
    }
    function complete() {
      if (ui.finished) return saving;
      stopClock();
      ui.playing = false;
      ui.pending = null;
      revealed = events.length;
      var res = src.finish(st);
      ui.finished = true;
      boxSnap = snapshot();
      drawAll();
      if (!res.recorded && res.reason !== 'already-final') window.alert('The result couldn’t be recorded: ' + res.reason);
      return persist();
    }

    /* --- exit --- */
    function askExit() {
      if (mode !== 'live' || ui.finished) { close(); return; }
      var wasPlaying = ui.playing;
      pause();
      exitPanel.textContent = '';
      exitPanel.hidden = false;
      exitPanel.appendChild(el('div', { class: 'wl-exit-card' }, [
        el('h2', { class: 'hd-dialog-title', text: 'Leave the game?' }),
        el('p', { class: 'hd-dialog-text', text: 'Resume later from exactly this moment, or simulate the rest now.' }),
        el('div', { class: 'wl-exit-actions' }, [
          el('button', { class: 'hd-btn is-primary', type: 'button', 'data-wl-exit': 'later', text: 'Resume Later' }),
          el('button', { class: 'hd-btn', type: 'button', 'data-wl-exit': 'sim', text: 'Simulate to End' }),
          el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-wl-exit': 'cancel', text: 'Cancel' })
        ])
      ]));
      exitPanel._resume = wasPlaying;
      exitPanel.querySelector('[data-wl-exit="later"]').focus();
    }
    function close() {
      if (ui.timer) clearTimeout(ui.timer);
      stopClock();
      ui.playing = false;
      saving.then(function () { d.close(); });
    }

    function drawAll() { drawBoard(); drawTabs(); drawControls(); drawBody(); }

    d.addEventListener('cancel', function (e) { e.preventDefault(); if (!exitPanel.hidden) { exitPanel.hidden = true; return; } askExit(); });
    d.addEventListener('close', function () { if (ui.timer) clearTimeout(ui.timer); stopClock(); setTimeout(function () { d.remove(); if (opts.onClose) opts.onClose(); }, 0); });
    d.addEventListener('click', function (e) {
      var t;
      if ((t = e.target.closest('[data-wl-tab]'))) { ui.tab = t.getAttribute('data-wl-tab'); drawTabs(); drawBody(); var f = tabs.querySelector('[data-wl-tab="' + ui.tab + '"]'); if (f) f.focus(); return; }
      if ((t = e.target.closest('[data-wl-exit]'))) {
        var a = t.getAttribute('data-wl-exit');
        exitPanel.hidden = true;
        if (a === 'later') { persistLive().then(close); }
        else if (a === 'sim') { E().run(st, 'end'); complete().then(close); }
        else if (exitPanel._resume) play();
        return;
      }
      if (!(t = e.target.closest('[data-wl]'))) return;
      var act = t.getAttribute('data-wl');
      if (act === 'close') askExit();
      else if (act === 'play') play();
      else if (act === 'pause') pause();
      else if (act === 'quarter') jumpTo('period');
      else if (act === 'half') jumpTo('half');
      else if (act === 'end') { if (ui.timer) clearTimeout(ui.timer); ui.timer = null; E().run(st, 'end'); complete(); }
      else if (act === 'jump') { ui.follow = true; jumpBtn.hidden = true; scrollEnd(); }
    });
    d.addEventListener('toggle', function (e) { if (e.target.classList && e.target.classList.contains('wl-filter-box')) ui.filtersOpen = e.target.open; }, true);
    d.addEventListener('change', function (e) {
      var t = e.target;
      if (t.hasAttribute('data-wl-speed')) { stopClock(); ui.speed = parseSpeed(t.value); prefs.speed = ui.speed; try { localStorage.setItem('hoopsDynasty.liveSpeed', String(ui.speed)); } catch (err) { /* ignore */ } if (ui.timer && ui.playing) { clearTimeout(ui.timer); ui.timer = setTimeout(tick, 100); } return; }
      if (t.hasAttribute('data-wl-leader')) { ui.leaderCat = t.value; drawBody(); var lf = body.querySelector('[data-wl-leader][value="' + ui.leaderCat + '"]'); if (lf) lf.focus(); return; }
      var k = t.getAttribute('data-wl-filter');
      if (k) { ui.filter[k] = t.value; ui.follow = true; drawBody(); var f = body.querySelector('[data-wl-filter="' + k + '"]'); if (f) f.focus(); }
    });

    drawAll();
    d.showModal();
    var first = d.querySelector(mode === 'live' && !ui.finished ? '[data-wl="play"]' : '[data-wl-tab="' + ui.tab + '"]');
    if (first) first.focus();
    return { dialog: d };
  }

  window.HDWatchLive = { open: open, scheduleSource: scheduleSource };
})();
