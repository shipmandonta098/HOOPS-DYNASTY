/* ==========================================================================
   HOOPS DYNASTY — Schedule section (Team Schedule: list & calendar;
   League Schedule: daily matchups; game details). Everything is read from
   save.schedule (scripts/schedule.js) — one record per game.
   Styles: styles/schedule.css.

   HDScheduleUI.render(container, save, { header(title, intro) })
   Commissioner Mode: a gold CM marker beside games with a forced outcome; with the mode on, the
   game dialog of an upcoming game offers the outcome options, and "Force outcomes…" lets you
   select several games (cards toggle) and apply one outcome (scripts/commissioner-ui.js).
   The game dialog (openGame) offers View Matchup for an unplayed game of the current season,
   which opens the Team Comparisons section for it (HDTeamCompareUI.openMatchup); a completed game
   offers Pregame Matchup (the Game Center's Pregame tab with the snapshot taken at tip-off).
   Rivalries (scripts/rivalries-ui.js): this season's games between active rivals carry a
   class tag on the cards and the calendar; the game dialog shows the rivalry designation
   (franchise rivalry, player rivalries between the rosters) with Rivalry history.
   Previous meetings in the game dialog come from the head-to-head records (scripts/head-to-head.js):
   the five most recent before this game (never a later one for a past game), with View full
   head-to-head history (League › Head-to-Head, both teams set).
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;
  function S() { return window.HDSchedule; }
  function Sn() { return window.HDSeason; }
  // Commissioner Mode forced outcomes (scripts/commissioner-ui.js): the CM marker and its words for screen readers
  function cmTag(save, g) { return window.HDCommissionerUI ? window.HDCommissionerUI.outcomeTag(save, g) : null; }
  function cmAria(save, g) { var f = window.HDCommissioner && window.HDCommissioner.forcedFor(save, g.id); return f ? ', commissioner forced outcome' : ''; }

  var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var PHASES = [['all', 'All Phases'], ['preseason', 'Preseason'], ['regular', 'Regular Season'], ['play-in', 'Play-In Tournament'], ['playoffs', 'Playoffs'], ['finals', 'Finals']];
  var PHASE_LABEL = { preseason: 'Preseason', regular: 'Regular Season', 'play-in': 'Play-In Tournament', playoffs: 'Playoffs', finals: 'Finals' };

  // View state survives tab switches and re-renders (reset per dynasty)
  var state = null;
  function fresh(save) {
    var Y = save.calendar.seasonYear, today = save.calendar.currentDate;
    return {
      saveId: save.id, tab: 'team',
      team: { teamId: save.userTeamId, season: Y, mode: 'list', phase: 'all', filter: 'all', range: 'season', month: today.slice(0, -3), day: today, sort: 'asc', calMonth: null },
      league: { season: Y, date: null, phase: 'all' }
    };
  }

  /* --- formatting ------------------------------------------------------------------ */

  function parts(iso) { return Sn().parseDate(iso); }
  function dayLong(iso) { var p = parts(iso); return Sn().WEEKDAYS[Sn().weekday(iso)] + ', ' + Sn().MONTHS[p.month - 1] + ' ' + p.day; }
  function dayShort(iso) { var p = parts(iso); return DAYS_SHORT[Sn().weekday(iso)] + ', ' + MONTHS_SHORT[p.month - 1] + ' ' + p.day; }
  function time12(t) {
    var h = Number(t.slice(0, 2)), m = t.slice(3);
    return ((h + 11) % 12 + 1) + ':' + m + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function tipoff(g) { return time12(g.time) + (g.tz ? ' ' + g.tz : ''); }
  function b2bChip(save, g, teamId) {
    var c = S().context ? S().context(save, g, teamId) : null;
    if (!c || !c.backToBack) return null;
    var second = c.backToBack === 'second';
    return el('span', { class: 'sc-b2b', title: (second ? 'Second' : 'First') + ' night of a back-to-back' + (second ? ' — no rest: the team starts a little tired' : ''), text: second ? 'B2B 2/2' : 'B2B 1/2' });
  }
  function monthKey(iso) { return iso.slice(0, -3); }          // "2025-11"
  function monthLabel(key) { var y = Number(key.slice(0, -3)), m = Number(key.slice(-2)); return Sn().MONTHS[m - 1] + ' ' + y; }
  function recText(r) { return r.w + '–' + r.l; }

  function id(save, g, teamId) { return S().identity(save, g.seasonYear, teamId); }
  // The Schedule shows a team's secondary logo when it has one (primary otherwise)
  function badge(t) { return t.secondaryLogo || t.logo; }
  function logo(src, size, cls) { return el('img', { class: cls || 'sc-logo', src: src, alt: '', width: size, height: size, decoding: 'async' }); }

  // Result from one team's point of view: { text: 'W 112–105', win, label: 'W/OT' }
  function resultFor(g, teamId) {
    if (g.status !== 'final') return null;
    var mine = g.homeId === teamId ? g.homeScore : g.awayScore, theirs = g.homeId === teamId ? g.awayScore : g.homeScore;
    var win = mine > theirs;
    var tag = (win ? 'W' : 'L') + (g.ot ? '/' + (g.ot > 1 ? g.ot : '') + 'OT' : '');
    return { win: win, tag: tag, score: mine + '–' + theirs, text: tag + ' ' + mine + '–' + theirs };
  }

  function seasonOptions(save, selected) {
    return S().seasons(save).map(function (y) {
      return el('option', { value: String(y), selected: y === selected, text: Sn().label(y) + (y === save.calendar.seasonYear ? ' (Current)' : '') });
    });
  }
  function seasonMonths(save, y) {
    var list = [];
    S().games(save, y).forEach(function (g) { var k = monthKey(g.date); if (list.indexOf(k) === -1) list.push(k); });
    return list.sort();
  }
  function field(label, control, cls) { return el('label', { class: 'sc-field ' + (cls || '') }, [el('span', { class: 'sc-field-label', text: label }), control]); }
  function select(attrs, options) { return el('div', { class: 'hd-select-wrap' }, [el('select', Object.assign({ class: 'hd-select sc-select' }, attrs), options)]); }
  function opt(value, label, sel) { return el('option', { value: value, text: label, selected: sel }); }

  /* --- game actions (Simulate / Watch Live / results) ----------------------------- */

  function actBtn(act, g, text, primary) {
    return el('button', { class: 'hd-btn' + (primary ? ' is-primary' : ''), type: 'button', 'data-sc-act': act, 'data-act-game': g.id, text: text });
  }
  // Only the current game date is playable, in order; finished games are read-only
  function gameActions(save, g, opts) {
    var Gs = window.HDGameSim, Lg = window.HDGameLog;
    if (!Gs || !Lg) return null;
    opts = opts || {};
    var btns = [];
    if (g.status === 'final') {
      if (Lg.get(save, g.id)) { btns.push(actBtn('box', g, 'View Box Score')); btns.push(actBtn('pbp', g, 'View Play-by-Play')); btns.push(actBtn('pregame', g, 'Pregame Matchup')); }
    } else if (Gs.canPlay(save, g).ok) {
      btns.push(actBtn('sim', g, 'Simulate', true));
      btns.push(actBtn('live', g, g.status === 'in-progress' ? 'Resume Live' : 'Watch Live'));
    } else if (opts.until && Gs.canSimulateUntil(save, g)) btns.push(actBtn('until', g, 'Simulate Until Game'));
    return btns.length ? el('div', { class: 'sc-actions' }, btns) : null;
  }

  /* --- game details ------------------------------------------------------------------ */

  function openGame(save, gameId, onAction) {
    var g = S().get(save, gameId);
    if (!g) return;
    var s = S().season(save, g.seasonYear);
    var away = id(save, g, g.awayId), home = id(save, g, g.homeId);
    var ra = S().record(save, g.seasonYear, g.awayId, 'regular'), rh = S().record(save, g.seasonYear, g.homeId, 'regular');
    var fav = S().favoriteLine(save, g);
    var final = g.status === 'final';
    var teamNow = function (tid) { return (save.teams || []).filter(function (t) { return t.id === tid; })[0]; };
    // the roster's overall now (the stored team.overall isn't refreshed after roster moves)
    var liveOverall = function (tid) { return window.HDRoster ? window.HDRoster.teamOverall((save.players || []).filter(function (p) { return p.teamId === tid; })) : teamNow(tid).overall; };
    function side(t, tid, rec, score, won) {
      return el('div', { class: 'sc-gd-side' + (won ? ' is-winner' : '') }, [
        logo(badge(t), 64, 'sc-gd-logo'),
        el('strong', { class: 'sc-gd-name', text: t.fullName }),
        el('span', { class: 'sc-gd-rec', text: recText(rec) + (teamNow(tid) && !final ? ' · ' + liveOverall(tid) + ' OVR' : '') }),
        final ? el('span', { class: 'sc-gd-score', text: String(score) }) : null
      ]);
    }
    var rows = [];
    rows.push(['Date', dayLong(g.date) + ', ' + parts(g.date).year + (final ? '' : ' · ' + tipoff(g))]);
    var ev = S().eventsFor ? S().eventsFor(save, g.seasonYear).filter(function (x) { return x.date === g.date; })[0] : null;
    if (ev) rows.push(['Occasion', ev.label]);
    // Rest & travel (scripts/schedule.js context)
    if (S().context) [[g.awayId, away], [g.homeId, home]].forEach(function (x) {
      var c = S().context(save, g, x[0]);
      if (!c) return;
      var restTxt = c.restDays == null ? 'First game of the ' + (g.phase === 'preseason' ? 'preseason' : 'season') : c.restDays + (c.restDays === 1 ? ' day' : ' days') + ' of rest';
      var notes = [];
      if (c.backToBack === 'second') notes.push('second night of a back-to-back');
      else if (c.backToBack === 'first') notes.push('first night of a back-to-back');
      if (c.consecutiveRoad > 1) notes.push('game ' + c.consecutiveRoad + ' of a road trip');
      if (c.travelMiles > 0 && c.restDays != null) notes.push(c.travelMiles.toLocaleString('en-US') + ' mi travel' + (c.timeZoneChange ? ', ' + c.timeZoneChange + ' time zone' + (c.timeZoneChange > 1 ? 's' : '') : ''));
      rows.push([x[1].abbreviation + ' rest', restTxt + (notes.length ? ' · ' + notes.join(' · ') : '')]);
    });
    rows.push(['Competition', S().roundName(g, s)]);
    if (g.seriesId) { var ss = S().seriesSummary(save, g.seriesId, g.seasonYear); if (ss) rows.push(['Series', ss]); }
    rows.push([final ? 'Pregame spread' : 'Projected spread', fav.text + (g.spread && g.spread.lockedAt ? ' (locked ' + Sn().formatDate(g.spread.lockedAt, 'medium') + ')' : '')]);
    var hca = (g.spread || S().projection(save, g)).inputs.homeCourt;
    rows.push(['Home court', g.neutral ? 'Neutral site' : home.fullName + ' (+' + hca + ' pts)']);
    var arenaTeam = teamNow(g.arenaId);
    if (arenaTeam && arenaTeam.arena) rows.push(['Arena', arenaTeam.arena.name + ' · ' + arenaTeam.arena.capacity.toLocaleString('en-US') + ' seats']);
    rows.push(['Status', S().statusLabel(g)]);
    // the meetings before this game (any season, every competition), most recent first, from the
    // head-to-head records (scripts/head-to-head.js); later games are never shown for a past game
    var H = window.HDHeadToHead, h2h = [];
    if (H) ['combined', 'playin', 'preseason'].forEach(function (c) {
      H.results(save, g.homeId, g.awayId, { season: 'all', comp: c }).forEach(function (r) {
        if (r.gameId !== g.id && (r.date < g.date || (r.date === g.date && r.gameId < g.id))) h2h.push(S().get(save, r.gameId));
      });
    });
    h2h = h2h.filter(Boolean);
    h2h.sort(function (a, b) { return Sn().compareDates(b.date, a.date) || (a.id < b.id ? 1 : -1); });
    var leaders = function (tid) {
      return (save.players || []).filter(function (p) { return p.teamId === tid; }).sort(function (a, b) { return b.overall - a.overall; }).slice(0, 2)
        .map(function (p) { return window.HDPlayerIdentity.fullName(p) + ' (' + p.overall + ')'; }).join(', ');
    };
    var periods = g.periods ? el('table', { class: 'sc-periods' }, [
      el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: '' })].concat(g.periods.home.map(function (_, i) {
        return el('th', { scope: 'col', text: i < 4 ? 'Q' + (i + 1) : 'OT' + (i > 4 ? i - 3 : '') });
      })).concat([el('th', { scope: 'col', text: 'T' })]))]),
      el('tbody', null, [[away, g.periods.away, g.awayScore], [home, g.periods.home, g.homeScore]].map(function (r) {
        return el('tr', null, [el('th', { scope: 'row', text: r[0].abbreviation })].concat(r[1].map(function (v) { return el('td', { text: String(v) }); })).concat([el('td', { class: 'sc-total', text: String(r[2]) })]));
      }))
    ]) : null;
    // View Matchup (Team Comparisons, scripts/team-compare-ui.js): unplayed games of the current season
    var TCU = window.HDTeamCompareUI;
    var canMatchup = !!(TCU && TCU.canOpen && TCU.canOpen() && !final && g.status !== 'canceled' && g.seasonYear === save.calendar.seasonYear);
    var d = el('dialog', { class: 'hd-dialog sc-game-dialog', 'aria-labelledby': 'sc-gd-title' }, [
      el('div', { class: 'sc-gd-head' }, [
        el('h2', { class: 'hd-dialog-title', id: 'sc-gd-title', text: final ? 'Game Summary' : 'Matchup Preview' }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-sc-close': '', text: 'Close' })
      ]),
      el('div', { class: 'sc-gd-teams' }, [
        side(away, g.awayId, ra, g.awayScore, final && g.awayScore > g.homeScore),
        el('span', { class: 'sc-gd-at' }, [document.createTextNode(final ? S().statusLabel(g) : '@'), cmTag(save, g)]),
        side(home, g.homeId, rh, g.homeScore, final && g.homeScore > g.awayScore)
      ]),
      periods,
      el('dl', { class: 'sc-gd-info' }, rows.map(function (r) { return el('div', null, [el('dt', { text: r[0] }), el('dd', { text: r[1] })]); })),
      window.HDRivalriesUI && save.rivalries ? window.HDRivalriesUI.pregame(save, g, { link: true }) : null,
      !final && g.seasonYear === save.calendar.seasonYear ? el('div', { class: 'sc-gd-block' }, [
        el('h3', { class: 'sc-gd-sub', text: 'Top players' }),
        el('p', null, [el('strong', { text: away.abbreviation + ': ' }), document.createTextNode(leaders(g.awayId) || '—')]),
        el('p', null, [el('strong', { text: home.abbreviation + ': ' }), document.createTextNode(leaders(g.homeId) || '—')]),
        el('p', { class: 'sc-gd-note', text: canMatchup ? 'View Matchup has the full preview: leaders, injuries and availability, form, head-to-head and team stats.' : 'Highest-rated players on each roster.' })
      ]) : null,
      final && !g.boxScoreRef ? el('p', { class: 'sc-gd-note', text: 'A full box score wasn’t recorded for this game.' }) : null,
      canMatchup ? el('div', { class: 'sc-actions sc-gd-matchup' }, [el('button', { class: 'hd-btn', type: 'button', 'data-sc-matchup': g.id, text: 'View Matchup' })]) : null,
      onAction ? gameActions(save, g, { until: true }) : null,
      onAction && window.HDCommissionerUI ? window.HDCommissionerUI.outcomeControl(save, g, function (mode, msg) {
        var test = window.HDCommissioner.forceOutcome(window.HDDynasty.editableCopy(save), [g.id], mode);
        if (!test.ok) { msg.textContent = test.errors._ || test.errors.mode; return; }
        d.close(); onAction('cm-force:' + mode, g.id);
      }) : null,
      el('div', { class: 'sc-gd-block' }, [
        el('h3', { class: 'sc-gd-sub', text: 'Previous meetings' }),
        h2h.length ? el('ul', { class: 'sc-gd-h2h' }, h2h.slice(0, 5).map(function (x) {
          var a = id(save, x, x.awayId), h = id(save, x, x.homeId);
          return el('li', { text: Sn().formatDate(x.date, 'medium') + ': ' + a.abbreviation + ' ' + x.awayScore + ', ' + h.abbreviation + ' ' + x.homeScore + (x.ot ? ' (' + (x.ot > 1 ? x.ot : '') + 'OT)' : '') });
        })) : el('p', { class: 'sc-gd-note', text: final ? 'These teams hadn’t met before this game.' : 'These teams haven’t met yet.' }),
        window.HDHeadToHeadUI ? window.HDHeadToHeadUI.fullButton(g.homeId, g.awayId) : null
      ])
    ]);
    document.body.appendChild(d);
    d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); });
    d.addEventListener('click', function (e) {
      var mu = e.target.closest('[data-sc-matchup]');
      if (mu) { d.close(); TCU.openMatchup(save, mu.getAttribute('data-sc-matchup')); return; }
      var a = e.target.closest('[data-sc-act]');
      if (a && onAction) { d.close(); onAction(a.getAttribute('data-sc-act'), a.getAttribute('data-act-game')); return; }
      if (e.target.closest('[data-sc-close]') || e.target === d) d.close();
    });
    d.showModal();
  }

  /* --- team schedule: list --------------------------------------------------------------- */

  function filtered(save, st) {
    var today = save.calendar.currentDate;
    var list = S().teamGames(save, st.season, st.teamId).filter(function (g) {
      if (st.phase !== 'all' && g.phase !== st.phase) return false;
      var home = g.homeId === st.teamId;
      if (st.filter === 'home' && !home) return false;
      if (st.filter === 'away' && home) return false;
      if (st.filter === 'completed' && g.status !== 'final') return false;
      if (st.filter === 'upcoming' && (g.status === 'final' || g.status === 'canceled')) return false;
      if (st.range === 'month' && monthKey(g.date) !== st.month) return false;
      if (st.range === 'day' && g.date !== st.day) return false;
      return true;
    });
    list.sort(function (a, b) { return Sn().compareDates(a.date, b.date) || a.time.localeCompare(b.time); });
    if (st.sort === 'desc') list.reverse();
    return { list: list, today: today };
  }

  function nextGame(save, teamId, y) {
    return S().teamGames(save, y, teamId).filter(function (g) { return g.status === 'scheduled' && Sn().compareDates(g.date, save.calendar.currentDate) >= 0; })
      .sort(function (a, b) { return Sn().compareDates(a.date, b.date) || a.time.localeCompare(b.time); })[0] || null;
  }

  // "Heated rivalry" on games between active rivals, this season only (scripts/rivalries-ui.js)
  function rivalTag(save, g, opts) {
    return window.HDRivalriesUI && save.rivalries && g.seasonYear === save.calendar.seasonYear && g.status !== 'canceled' ? window.HDRivalriesUI.tag(save, g, opts) : null;
  }

  function teamCard(save, g, teamId, next) {
    var home = g.homeId === teamId;
    var oppId = home ? g.awayId : g.homeId;
    var opp = id(save, g, oppId), me = id(save, g, teamId);
    var res = resultFor(g, teamId);
    var oppRec = S().record(save, g.seasonYear, oppId, g.phase === 'preseason' ? 'preseason' : 'regular');
    var spread = S().spreadFor(save, g, teamId);
    var today = g.date === save.calendar.currentDate;
    var series = g.seriesId ? S().seriesSummary(save, g.seriesId, g.seasonYear) : null, rt = rivalTag(save, g);
    var cls = 'sc-card' + (res ? (res.win ? ' is-win' : ' is-loss') : '') + (next ? ' is-next' : '') + (today ? ' is-today' : '') +
      (g.status === 'canceled' ? ' is-canceled' : '') + (g.status === 'if-necessary' ? ' is-if' : '');
    return el('button', { class: cls, type: 'button', 'data-game-id': g.id, 'aria-label': (home ? 'Versus ' : 'At ') + opp.fullName + ', ' + dayLong(g.date) + (res ? ', ' + res.text : '') + (rt ? ', ' + rt.title : '') + cmAria(save, g) }, [
      el('span', { class: 'sc-card-ha', text: home ? 'VS' : '@' }),
      logo(badge(opp), 36),
      el('span', { class: 'sc-card-main' }, [
        el('span', { class: 'sc-card-opp' }, [el('strong', { text: opp.fullName }), el('span', { class: 'sc-card-abbr', text: ' ' + opp.abbreviation })]),
        el('span', { class: 'sc-card-meta', text: recText(oppRec) + ' · ' + dayLong(g.date) + (res ? '' : ' · ' + tipoff(g)) +
          (g.gameNumber ? ' · Game ' + g.gameNumber : '') + (series ? ' · ' + series : '') })
      ]),
      el('span', { class: 'sc-card-right' }, [
        res ? el('span', { class: 'sc-result ' + (res.win ? 'is-win' : 'is-loss'), text: res.text })
          : el('span', { class: 'sc-status', text: next ? 'Next game' : today ? 'Today' : S().statusLabel(g) }),
        el('span', { class: 'sc-card-tags' }, [cmTag(save, g), rt, b2bChip(save, g, teamId),
          g.status !== 'canceled' ? el('span', { class: 'sc-spread', text: me.abbreviation + ' ' + S().formatSpread(spread) }) : null])
      ])
    ]);
  }

  function teamHeader(save, st) {
    var t = S().identity(save, st.season, st.teamId);
    var reg = S().record(save, st.season, st.teamId, 'regular');
    var conf = { east: 'Eastern Conference', west: 'Western Conference' }[t.conference] || t.conference;
    var div = t.division && window.HDFranchises && window.HDFranchises.division(t.division);
    return el('div', { class: 'sc-team-head', style: { '--team-primary': dom.hex(t.colors.primary), '--team-secondary': dom.hex(t.colors.secondary) } }, [
      el('div', { class: 'hd-team-accent', 'aria-hidden': 'true' }, [el('span'), el('span'), el('span')]),
      logo(badge(t), 56, 'sc-team-logo'),
      el('div', { class: 'sc-team-text' }, [
        el('h2', { class: 'sc-team-name', text: t.fullName }),
        el('p', { class: 'sc-team-sub', text: conf + (div ? ' · ' + (/Division$/.test(div.name) ? div.name : div.name + ' Division') : '') + ' · ' + Sn().label(st.season) })
      ]),
      el('dl', { class: 'sc-team-stats' }, [['Record', recText(reg)], ['Last 10', reg.last10.w + reg.last10.l ? reg.last10.w + '–' + reg.last10.l : '—'],
        ['Streak', reg.streak.type ? reg.streak.type + reg.streak.count : '—']].map(function (r) {
        return el('div', null, [el('dt', { text: r[0] }), el('dd', { text: r[1] })]);
      }))
    ]);
  }

  function teamControls(save, st) {
    var teams = save.teams.slice().sort(function (a, b) { return a.fullName.localeCompare(b.fullName); });
    return el('div', { class: 'sc-controls' }, [
      field('Team', select({ 'data-sc': 'team' }, teams.map(function (t) { return opt(t.id, t.fullName + (t.id === save.userTeamId ? ' (You)' : ''), t.id === st.teamId); })), 'is-wide'),
      field('Season', select({ 'data-sc': 'season' }, seasonOptions(save, st.season))),
      el('div', { class: 'hd-segmented sc-mode', role: 'radiogroup', 'aria-label': 'View' }, [['list', 'List'], ['calendar', 'Calendar']].map(function (m) {
        return el('label', null, [el('input', { type: 'radio', name: 'sc-mode', value: m[0], checked: st.mode === m[0], 'data-sc-mode': '' }), el('span', { text: m[1] })]);
      }))
    ]);
  }

  // Strength of Schedule (scripts/sos.js) for the selected team and season: Played / Remaining /
  // Overall with league rank and difficulty tier, then the opponents by record
  function sosBlock(save, st) {
    if (!window.HDSOS) return null;
    var X = window.HDSOS, all = X.compute(save, st.season), me = all.teams[st.teamId];
    if (!me) return null;
    var past = st.season < save.calendar.seasonYear;
    function row(kind, label) {
      var m = me[kind], tier = m.tier ? X.tierLabel(m.tier) : null;
      var none = m.value == null;
      var text = none ? (m.matchups ? 'No opponent records yet' : kind === 'played' ? 'No games played yet' : 'No games left') :
        X.ordinal(m.rank) + ' hardest of ' + m.of;
      var share = none ? 0 : (m.of - m.rank + 1) / m.of;     // bar: hardest = full
      return el('div', { class: 'sc-sos-row' + (m.tier ? ' is-' + m.tier : '') }, [
        el('dt', { class: 'sc-sos-label', text: label }),
        el('dd', { class: 'sc-sos-val' }, [
          el('span', { class: 'sc-sos-num', text: X.fmt(m.value) + (m.value != null && (all.provisional || m.incomplete) ? '*' : '') }),
          el('span', { class: 'sc-sos-rank', text: text }),
          tier ? el('span', { class: 'sc-sos-tier', text: tier }) : null,
          el('span', { class: 'sc-sos-bar', 'aria-hidden': 'true' }, [el('span', { style: { width: Math.round(share * 100) + '%' } })])
        ])
      ]);
    }
    var b = me.breakdown, notes = [];
    if (all.provisional && (me.played.value != null || me.remaining.value != null)) notes.push('* Provisional: fewer than ' + Math.round(X.PROVISIONAL_SHARE * 100) + '% of the regular season has been played, so opponent records are still settling.');
    var inc = X.KINDS.filter(function (k) { return me[k].incomplete && me[k].value != null; });
    if (inc.length) notes.push((all.provisional ? '' : '* ') + 'Opponents with no games yet (apart from games against this team) are left out of the average: ' +
      inc.map(function (k) { return me[k].omitted + ' of ' + me[k].matchups + ' ' + k + ' matchups'; }).join(', ') + '.');
    var cats = [['above', 'Above .500'], ['even', 'Exactly .500'], ['below', 'Below .500'], ['none', 'No games played']];
    return el('section', { class: 'sc-sos', 'aria-labelledby': 'sc-sos-h' }, [
      el('h3', { class: 'sc-sos-h', id: 'sc-sos-h', text: 'Strength of Schedule' }),
      el('p', { class: 'sc-note sc-sos-how', text: 'Opponents’ regular-season winning percentage, not counting their games against this team; every matchup counts. ' +
        (past ? 'Final records for this season.' : 'Current records.') + ' Rank 1 is the hardest schedule.' }),
      el('dl', { class: 'sc-sos-list' }, [row('played', 'Played'), row('remaining', 'Remaining'), row('overall', 'Overall')]),
      el('table', { class: 'sc-sos-table' }, [
        el('caption', { class: 'sc-sos-cap', text: 'Matchups by opponent record' }),
        el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: 'Opponent' }), el('th', { scope: 'col', text: 'Completed' }), el('th', { scope: 'col', text: 'Remaining' })])]),
        el('tbody', null, cats.map(function (c) {
          return el('tr', null, [el('th', { scope: 'row', text: c[1] }), el('td', { text: String(b.completed[c[0]]) }), el('td', { text: String(b.remaining[c[0]]) })]);
        }))
      ]),
      notes.length ? el('p', { class: 'sc-note sc-sos-note', text: notes.join(' ') }) : null
    ]);
  }

  // Schedule Overview (expandable): totals from the generated games
  function overviewPanel(save, st, ctx) {
    if (!S().overview) return null;
    var s = S().season(save, st.season);
    if (!s || !s.games.some(function (g) { return g.phase === 'regular' && (g.homeId === st.teamId || g.awayId === st.teamId); })) return null;
    var o = S().overview(save, st.season, st.teamId);
    var rows = [['Regular-season games', o.games], ['Home', o.home], ['Away', o.away], ['Division games', o.division], ['Conference games', o.conference],
      ['Interconference games', o.interconference], ['Back-to-back sets', o.backToBacks], ['Rest advantage games', o.restAdvantage],
      ['Rest disadvantage games', o.restDisadvantage], ['Longest home stand', o.longestHomeStand], ['Longest road trip', o.longestRoadTrip],
      ['Estimated travel', o.travelMiles.toLocaleString('en-US') + ' mi']];
    var canRegen = ctx && ctx.replaceSave && st.season === save.calendar.seasonYear && S().regenerateSeason &&
      !s.games.some(function (g) { return g.status === 'final' || g.status === 'in-progress'; }) && !s.series.length;
    return el('details', { class: 'sc-overview' }, [
      el('summary', { text: 'Schedule Overview' }),
      sosBlock(save, st),
      el('dl', { class: 'sc-ov-grid' }, rows.map(function (r) { return el('div', null, [el('dt', { text: r[0] }), el('dd', { text: String(r[1]) })]); })),
      el('p', { class: 'sc-note', text: s.calendar ? 'Season: ' + Sn().formatDate(s.calendar.opening, 'medium') + ' – ' + Sn().formatDate(s.calendar.finale, 'medium') +
        (s.calendar.allStar ? ' · All-Star break ' + Sn().formatDate(s.calendar.allStar.start, 'medium') + ' – ' + Sn().formatDate(s.calendar.allStar.end, 'medium') +
          (window.HDAllStar && window.HDAllStar.host(save, st.season) ? ' (All-Star Weekend — ' + window.HDAllStar.host(save, st.season).city + ')' : '') : '') +
        ' · ' + (S().keyDates(s).deadline ? 'Trade deadline ' + Sn().formatDate(S().keyDates(s).deadline, 'medium') : 'No trade deadline') : '' }),
      canRegen ? el('button', { class: 'hd-btn is-quiet sc-regen', type: 'button', 'data-sc-regen': '', text: 'Regenerate this season’s schedule' }) : null
    ]);
  }

  function listView(save, st) {
    var months = seasonMonths(save, st.season);
    if (months.indexOf(st.month) === -1) st.month = months[0];
    var box = el('div', { class: 'sc-list-wrap' });
    box.appendChild(el('div', { class: 'sc-controls sc-filters' }, [
      field('Phase', select({ 'data-sc': 'phase' }, PHASES.map(function (p) { return opt(p[0], p[1], st.phase === p[0]); }))),
      field('Games', select({ 'data-sc': 'filter' }, [['all', 'All Games'], ['home', 'Home Games'], ['away', 'Away Games'], ['completed', 'Completed Games'], ['upcoming', 'Upcoming Games']].map(function (p) { return opt(p[0], p[1], st.filter === p[0]); }))),
      field('Show', select({ 'data-sc': 'range' }, [['season', 'Entire Season'], ['month', 'One Month'], ['day', 'One Day']].map(function (p) { return opt(p[0], p[1], st.range === p[0]); }))),
      st.range === 'month' ? field('Month', select({ 'data-sc': 'month' }, months.map(function (m) { return opt(m, monthLabel(m), m === st.month); }))) : null,
      st.range === 'day' ? field('Day', el('input', { class: 'hd-input sc-date', type: 'date', value: st.day, 'data-sc': 'day' })) : null,
      field('Order', select({ 'data-sc': 'sort' }, [['asc', 'Oldest first'], ['desc', 'Newest first']].map(function (p) { return opt(p[0], p[1], st.sort === p[0]); })))
    ]));
    var f = filtered(save, st);
    var next = nextGame(save, st.teamId, st.season);
    box.appendChild(el('p', { class: 'sc-count', role: 'status', text: f.list.length + (f.list.length === 1 ? ' game' : ' games') }));
    if (!f.list.length) { box.appendChild(el('p', { class: 'sc-empty', text: 'No games match these filters.' })); return box; }
    var current = null, section = null;
    // calendar events (trade deadline, All-Star Weekend, …) between the games they fall among
    var showEvents = (st.phase === 'all' || st.phase === 'regular') && (st.filter === 'all' || st.filter === 'upcoming' || st.filter === 'completed');
    var evs = showEvents && S().eventsFor ? S().eventsFor(save, st.season).filter(function (e) { return e.type !== 'opening-night' && e.type !== 'finale'; }) : [];
    var asc = st.sort !== 'desc', evShown = {};
    var AS_KEYS = { 'all-star-friday': ['rising'], 'all-star-saturday': ['skills', 'three', 'dunk'], 'all-star-game': ['game'] };
    function eventRow(e) {
      var acts = [];
      if (AS_KEYS[e.type] && window.HDAllStar && st.season === save.calendar.seasonYear) {
        window.HDAllStar.events(save).filter(function (x) { return AS_KEYS[e.type].indexOf(x.key) !== -1; }).forEach(function (x) {
          if (x.done) acts.push(el('button', { class: 'hd-btn', type: 'button', 'data-sc-act': 'as-view', 'data-act-game': x.key, text: x.name + ': ' + (x.kind === 'game' ? 'Box Score' : 'Results') }));
          else if (x.playable) {
            acts.push(el('button', { class: 'hd-btn is-primary', type: 'button', 'data-sc-act': 'as-sim', 'data-act-game': x.key, text: 'Simulate ' + x.name }));
            acts.push(el('button', { class: 'hd-btn', type: 'button', 'data-sc-act': 'as-live', 'data-act-game': x.key, text: 'Watch Live' }));
          }
        });
      }
      return el('li', { class: 'sc-event-row' }, [el('span', { class: 'sc-event', text: e.short }), el('span', { class: 'sc-event-text', text: e.label + ' · ' + dayLong(e.date) }),
        acts.length ? el('div', { class: 'sc-actions sc-event-acts' }, acts) : null]);
    }
    function eventsBefore(g) {
      evs.forEach(function (e) {
        if (evShown[e.date + e.type]) return;
        var c = Sn().compareDates(e.date, g.date);
        if (asc ? c <= 0 : c > 0) { evShown[e.date + e.type] = true; section.appendChild(eventRow(e)); }
      });
    }
    f.list.forEach(function (g) {
      if (g.phase !== current) {
        current = g.phase;
        section = el('ol', { class: 'sc-cards' });
        box.appendChild(el('section', { class: 'sc-phase', 'aria-label': PHASE_LABEL[g.phase] }, [el('h3', { class: 'sc-phase-title', text: PHASE_LABEL[g.phase] }), section]));
      }
      if (g.phase === 'regular') eventsBefore(g);
      section.appendChild(el('li', null, [teamCard(save, g, st.teamId, next && next.id === g.id), st.season === save.calendar.seasonYear ? gameActions(save, g, { until: next && next.id === g.id }) : null]));
    });
    return box;
  }

  /* --- team schedule: calendar ------------------------------------------------------------- */

  function calendarView(save, st) {
    var months = seasonMonths(save, st.season);
    var today = save.calendar.currentDate;
    if (!st.calMonth || months.indexOf(st.calMonth) === -1) st.calMonth = months.indexOf(monthKey(today)) !== -1 ? monthKey(today) : months[0];
    var y = Number(st.calMonth.slice(0, -3)), m = Number(st.calMonth.slice(-2));
    var first = Sn().isoDate(y, m, 1);
    var lead = Sn().weekday(first), dim = Sn().daysInMonth(y, m);
    var byDate = {}, evByDate = {};
    S().teamGames(save, st.season, st.teamId).forEach(function (g) { if (g.status !== 'canceled') (byDate[g.date] = byDate[g.date] || []).push(g); });
    if (S().eventsFor) S().eventsFor(save, st.season).forEach(function (e) { (evByDate[e.date] = evByDate[e.date] || []).push(e); });
    var idx = months.indexOf(st.calMonth);
    var me = S().identity(save, st.season, st.teamId);
    var grid = el('div', { class: 'sc-cal-grid', role: 'grid', 'aria-label': monthLabel(st.calMonth) });
    DAYS_SHORT.forEach(function (d) { grid.appendChild(el('div', { class: 'sc-cal-wd', role: 'columnheader', text: d })); });
    for (var i = 0; i < lead; i++) grid.appendChild(el('div', { class: 'sc-cal-cell is-blank', 'aria-hidden': 'true' }));
    for (var day = 1; day <= dim; day++) {
      var iso = Sn().isoDate(y, m, day);
      var gs = byDate[iso] || [];
      var cell = el('div', { class: 'sc-cal-cell' + (iso === today ? ' is-today' : ''), role: 'gridcell', 'aria-current': iso === today ? 'date' : null }, [el('span', { class: 'sc-cal-day', text: String(day) })]);
      (evByDate[iso] || []).forEach(function (e) { cell.appendChild(el('span', { class: 'sc-cal-event', title: e.label, text: e.short })); });
      gs.forEach(function (g) {
        var home = g.homeId === st.teamId, opp = id(save, g, home ? g.awayId : g.homeId), res = resultFor(g, st.teamId), rt = rivalTag(save, g, { short: true });
        cell.appendChild(el('button', { class: 'sc-cal-game' + (res ? (res.win ? ' is-win' : ' is-loss') : ''), type: 'button', 'data-game-id': g.id,
          'aria-label': (home ? 'Versus ' : 'At ') + opp.fullName + (res ? ', ' + res.text : '') + (rt ? ', ' + rt.title : '') + cmAria(save, g) }, [
          el('span', { class: 'sc-cal-opp' }, [document.createTextNode((home ? '' : '@') + opp.abbreviation), cmTag(save, g)]),
          res ? el('span', { class: 'sc-cal-res', text: (res.win ? 'W' : 'L') + (g.ot ? '/OT' : '') }) : null,
          res ? el('span', { class: 'sc-cal-line', text: res.score })
            : el('span', { class: 'sc-cal-line' }, [el('span', { class: 'sc-cal-abbr', text: me.abbreviation + ' ' }), document.createTextNode(S().formatSpread(S().spreadFor(save, g, st.teamId)))]),
          !res ? el('span', { class: 'sc-cal-time', text: tipoff(g) }) : null,
          b2bChip(save, g, st.teamId),
          rt
        ]));
      });
      grid.appendChild(cell);
    }
    return el('div', { class: 'sc-cal' }, [
      el('div', { class: 'sc-cal-nav' }, [
        el('button', { class: 'hd-btn is-quiet sc-nav-btn', type: 'button', 'data-sc-cal': 'prev', disabled: idx <= 0, 'aria-label': 'Previous month', text: '‹' }),
        el('h3', { class: 'sc-cal-title', text: monthLabel(st.calMonth) }),
        el('button', { class: 'hd-btn is-quiet sc-nav-btn', type: 'button', 'data-sc-cal': 'next', disabled: idx >= months.length - 1, 'aria-label': 'Next month', text: '›' }),
        field('Month', select({ 'data-sc': 'calMonth' }, months.map(function (k) { return opt(k, monthLabel(k), k === st.calMonth); }))),
        el('button', { class: 'hd-btn sc-today-btn', type: 'button', 'data-sc-cal': 'today', text: 'Today' })
      ]),
      grid
    ]);
  }

  /* --- league schedule ------------------------------------------------------------------------ */

  function seasonRange(save, y) {
    var gs = S().games(save, y);
    if (!gs.length) return null;
    var dates = gs.map(function (g) { return g.date; }).sort(Sn().compareDates);
    return { first: dates[0], last: dates[dates.length - 1] };
  }

  function leagueCard(save, g) {
    var away = id(save, g, g.awayId), home = id(save, g, g.homeId);
    var final = g.status === 'final';
    var ph = g.phase === 'preseason' ? 'preseason' : 'regular';
    var mine = g.awayId === save.userTeamId || g.homeId === save.userTeamId;
    var fav = S().favoriteLine(save, g);
    function row(t, tid, score, won) {
      var r = S().record(save, g.seasonYear, tid, ph);
      return el('div', { class: 'sc-lg-row' + (won ? ' is-winner' : '') }, [
        logo(badge(t), 28),
        el('span', { class: 'sc-lg-name' }, [el('span', { class: 'sc-lg-full', text: t.fullName }), el('span', { class: 'sc-lg-rec', text: ' ' + recText(r) })]),
        el('span', { class: 'sc-lg-score', text: final ? String(score) : '' })
      ]);
    }
    var series = g.seriesId ? S().seriesSummary(save, g.seriesId, g.seasonYear) : null, rt = rivalTag(save, g);
    return el('button', { class: 'sc-lg-card' + (mine ? ' is-mine' : '') + (g.status === 'canceled' ? ' is-canceled' : ''), type: 'button', 'data-game-id': g.id,
      'aria-label': away.fullName + ' at ' + home.fullName + (final ? ', final ' + g.awayScore + ' to ' + g.homeScore : ', ' + time12(g.time)) + (rt ? ', ' + rt.title : '') + cmAria(save, g) }, [
      el('div', { class: 'sc-lg-top' }, [
        el('span', { class: 'sc-lg-time', text: final ? S().statusLabel(g) : g.status === 'scheduled' ? tipoff(g) : S().statusLabel(g) }),
        el('span', { class: 'sc-lg-phase', text: S().roundName(g, S().season(save, g.seasonYear)) })
      ]),
      row(away, g.awayId, g.awayScore, final && g.awayScore > g.homeScore),
      row(home, g.homeId, g.homeScore, final && g.homeScore > g.awayScore),
      el('div', { class: 'sc-lg-foot' }, [
        el('span', { class: 'sc-spread', text: (final ? 'Pregame: ' : '') + fav.text }),
        series ? el('span', { class: 'sc-lg-series', text: series }) : null,
        rt, cmTag(save, g)
      ])
    ]);
  }

  function leagueView(save, st) {
    var range = seasonRange(save, st.season);
    var box = el('div', { class: 'sc-league' });
    if (!range) { box.appendChild(el('p', { class: 'sc-empty', text: 'No schedule exists for this season.' })); return box; }
    if (!st.date || S().seasonOfDate(st.date) !== st.season) st.date = st.season === save.calendar.seasonYear ? save.calendar.currentDate : range.first;
    var months = seasonMonths(save, st.season);
    var evAll = S().eventsFor ? S().eventsFor(save, st.season) : [];
    var strip = el('div', { class: 'sc-strip', role: 'group', 'aria-label': 'Dates' });
    for (var o = -3; o <= 3; o++) {
      var d = Sn().addDays(st.date, o);
      var n = S().gamesOn(save, d).length;
      var dayEv = evAll.filter(function (e) { return e.date === d; })[0];
      strip.appendChild(el('button', { class: 'sc-strip-day' + (o === 0 ? ' is-selected' : '') + (d === save.calendar.currentDate ? ' is-today' : ''), type: 'button',
        'data-sc-date': d, 'aria-pressed': o === 0 ? 'true' : 'false', 'aria-label': dayLong(d) + ', ' + n + (n === 1 ? ' game' : ' games') }, [
        el('span', { class: 'sc-strip-wd', text: d === save.calendar.currentDate ? 'Today' : DAYS_SHORT[Sn().weekday(d)] }),
        el('span', { class: 'sc-strip-date', text: MONTHS_SHORT[parts(d).month - 1] + ' ' + parts(d).day }),
        el('span', { class: 'sc-strip-n' + (dayEv && !n ? ' is-event' : ''), text: n ? n + ' gm' : dayEv ? dayEv.short : '—' })
      ]));
    }
    box.appendChild(el('div', { class: 'sc-controls' }, [
      field('Season', select({ 'data-sc-l': 'season' }, seasonOptions(save, st.season))),
      field('Month', select({ 'data-sc-l': 'month' }, months.map(function (k) { return opt(k, monthLabel(k), k === monthKey(st.date)); }))),
      field('Date', el('input', { class: 'hd-input sc-date', type: 'date', value: st.date, 'data-sc-l': 'date' })),
      field('Phase', select({ 'data-sc-l': 'phase' }, PHASES.map(function (p) { return opt(p[0], p[1], st.phase === p[0]); }))),
      el('button', { class: 'hd-btn sc-today-btn', type: 'button', 'data-sc-l': 'today', text: 'Today' })
    ]));
    box.appendChild(el('div', { class: 'sc-strip-nav' }, [
      el('button', { class: 'hd-btn is-quiet sc-nav-btn', type: 'button', 'data-sc-date': Sn().addDays(st.date, -1), 'aria-label': 'Previous day', text: '‹' }),
      strip,
      el('button', { class: 'hd-btn is-quiet sc-nav-btn', type: 'button', 'data-sc-date': Sn().addDays(st.date, 1), 'aria-label': 'Next day', text: '›' })
    ]));
    var list = S().gamesOn(save, st.date).filter(function (g) { return st.phase === 'all' || g.phase === st.phase; });
    var seasonRec = S().season(save, st.season);
    var dayEvents = evAll.filter(function (x) { return x.date === st.date; });
    var offDay = seasonRec && seasonRec.calendar && seasonRec.calendar.off ? seasonRec.calendar.off[st.date] : null;
    box.appendChild(el('h3', { class: 'sc-day-title' }, [document.createTextNode(dayLong(st.date) + ', ' + parts(st.date).year)].concat(
      dayEvents.map(function (x) { return el('span', { class: 'sc-event', text: x.label }); }))));
    var asCards = window.HDAllStarUI && st.season === save.calendar.seasonYear ? window.HDAllStarUI.cards(save, st.date) : null;
    if (asCards) box.appendChild(asCards);
    if (offDay) box.appendChild(el('p', { class: 'sc-note sc-offday', text: offDay + ': a league-wide day off — no regular-season games.' }));
    if (list.length) box.appendChild(el('div', { class: 'sc-lg-grid' }, list.map(function (g) { return el('div', { class: 'sc-lg-item' }, [leagueCard(save, g), gameActions(save, g)]); })));
    else if (!asCards) box.appendChild(el('p', { class: 'sc-empty', text: 'No games scheduled for this date.' }));
    return box;
  }

  /* --- section ------------------------------------------------------------------------------- */

  /* --- game actions, shared with the Playoffs tab ------------------------------------
     gameAction(save, kind, gameId, persist): 'box' | 'pbp' | 'pregame' (history: the pregame snapshot) · 'live' (Watch Live) ·
     'sim' (simulate it, then its box score) · 'until' (simulate up to it).
     persist(copy) stores a modified copy of the save and adopts it (-> Promise). */
  function gameAction(save, kind, gameId, persist) {
    var g = S().get(save, gameId);
    if (!g) return;
    if (kind.indexOf('cm-force:') === 0) { window.HDCommissionerUI.applyOutcome(save, [gameId], kind.slice(9), persist).catch(function () { window.alert('The change couldn’t be saved.'); }); return; }
    var Gs = window.HDGameSim, WL = window.HDWatchLive;
    if (kind === 'box' || kind === 'pbp' || kind === 'pregame') { WL.open(save, gameId, { mode: 'history', tab: kind }); return; }
    if (kind === 'live') { WL.open(save, gameId, { mode: 'live', persist: persist }); return; }
    if (kind === 'sim') {
      var copy = window.HDDynasty.editableCopy(save);
      var res;
      try { res = Gs.simulate(copy, gameId, { manual: true }); } catch (err) { window.alert(err.message); return; }
      if (!res.recorded) { window.alert('The game wasn’t simulated: ' + res.reason); return; }
      persist(copy).then(function () { WL.open(copy, gameId, { mode: 'history', tab: 'box', summary: true }); })
        .catch(function () { window.alert('The result couldn’t be saved.'); });
      return;
    }
    if (kind === 'until') {
      var days = Sn().daysBetween(save.calendar.currentDate, g.date);
      var a = S().identity(save, g.seasonYear, g.awayId), h = S().identity(save, g.seasonYear, g.homeId);
      if (!window.confirm('Simulate every game until ' + dayLong(g.date) + ' (' + days + (days === 1 ? ' day' : ' days') + ')? ' + a.abbreviation + ' at ' + h.abbreviation + ' will then be ready to play. Results can’t be undone.')) return;
      var c2 = window.HDDynasty.editableCopy(save);
      Gs.simulateUntil(c2, gameId);
      persist(c2).catch(function () { window.alert('The results couldn’t be saved.'); });
    }
  }

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id) state = fresh(save);
    // the in-game date moved (Advance Day / Week / to Regular Season…): views follow it to today
    if (state.today !== save.calendar.currentDate) {
      if (state.today) {
        state.league.season = save.calendar.seasonYear; state.league.date = save.calendar.currentDate;
        state.team.season = save.calendar.seasonYear; state.team.calMonth = null; state.team.day = save.calendar.currentDate;
        state.team.month = save.calendar.currentDate.slice(0, -3);
      }
      state.today = save.calendar.currentDate;
    }
    var root = el('div', { class: 'sc-root' });
    container.appendChild(root);
    state.cm = state.cm || { on: false, ids: {} };
    if (!window.HDCommissioner || !window.HDCommissioner.enabled(save)) state.cm = { on: false, ids: {} };
    function cmBar(season) {
      if (!ctx || !ctx.replaceSave || season !== save.calendar.seasonYear || !window.HDCommissionerUI) return null;
      return window.HDCommissionerUI.selectBar(save, state.cm, draw, persist);
    }
    function draw() {
      root.textContent = '';
      if (!save.schedule || !S().seasons(save).length) {
        root.appendChild(el('p', { class: 'sc-empty', text: (save.schedule && save.schedule.error) || 'No schedule has been generated for this dynasty.' }));
        return;
      }
      root.appendChild(el('div', { class: 'sc-tabs', role: 'tablist', 'aria-label': 'Schedule' }, [['team', 'Team Schedule'], ['league', 'League Schedule']].map(function (t) {
        return el('button', { class: 'sc-tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === t[0]), 'data-sc-tab': t[0], text: t[1] });
      })));
      // History starts with the league: earlier seasons have no schedule
      root.lastChild.appendChild(el('span', { class: 'sc-tabs-note', text: 'History from ' + Sn().label(save.calendar.startYear) + ' (league founded)' }));
      if (state.tab === 'team') {
        var st = state.team;
        if (!save.teams.some(function (t) { return t.id === st.teamId; })) st.teamId = save.userTeamId;
        root.appendChild(teamHeader(save, st));
        root.appendChild(teamControls(save, st));
        if (st.season !== save.calendar.seasonYear) root.appendChild(el('p', { class: 'sc-note', text: 'Viewing a past season (read-only).' }));
        var ov = overviewPanel(save, st, ctx);
        if (ov) root.appendChild(ov);
        var bar = cmBar(st.season);
        if (bar) root.appendChild(bar);
        root.appendChild(st.mode === 'calendar' ? calendarView(save, st) : listView(save, st));
      } else {
        var bar2 = cmBar(state.league.season);
        if (bar2) root.appendChild(bar2);
        root.appendChild(leagueView(save, state.league));
      }
      if (window.HDCommissionerUI) window.HDCommissionerUI.markCards(save, root, state.cm);
    }
    root.addEventListener('click', function (e) {
      var t;
      if ((t = e.target.closest('[data-sc-tab]'))) { state.tab = t.getAttribute('data-sc-tab'); draw(); root.querySelector('[data-sc-tab="' + state.tab + '"]').focus(); return; }
      if ((t = e.target.closest('[data-sc-act]'))) { act(t.getAttribute('data-sc-act'), t.getAttribute('data-act-game')); return; }
      if ((t = e.target.closest('[data-game-id]')) && state.cm.on) {
        var gid = t.getAttribute('data-game-id');
        if (!t.classList.contains('is-cm-pickable')) return;
        if (state.cm.ids[gid]) delete state.cm.ids[gid]; else state.cm.ids[gid] = true;
        var y = window.scrollY; draw(); window.scrollTo(0, y);
        var again = root.querySelector('[data-game-id="' + gid + '"]'); if (again) again.focus({ preventScroll: true });
        return;
      }
      if ((t = e.target.closest('[data-cm-sel="start"]'))) { state.cm.on = true; state.cm.ids = {}; draw(); var f0 = root.querySelector('.cm-selbar select'); if (f0) f0.focus(); return; }
      if ((t = e.target.closest('[data-game-id]'))) { openGame(save, t.getAttribute('data-game-id'), ctx && ctx.replaceSave ? act : null); return; }
      if ((t = e.target.closest('[data-sc-cal]'))) {
        var st = state.team, months = seasonMonths(save, st.season), i = months.indexOf(st.calMonth), a = t.getAttribute('data-sc-cal');
        if (a === 'prev' && i > 0) st.calMonth = months[i - 1];
        if (a === 'next' && i < months.length - 1) st.calMonth = months[i + 1];
        if (a === 'today') { st.season = save.calendar.seasonYear; st.calMonth = monthKey(save.calendar.currentDate); }
        draw(); var f = root.querySelector('[data-sc-cal="' + a + '"]'); if (f && !f.disabled) f.focus(); return;
      }
      if ((t = e.target.closest('[data-sc-date]'))) { state.league.date = t.getAttribute('data-sc-date'); state.league.season = S().seasonOfDate(state.league.date); draw(); var s2 = root.querySelector('.sc-strip-day.is-selected'); if (s2) { s2.focus(); s2.scrollIntoView({ block: 'nearest', inline: 'center' }); } return; }
      if ((t = e.target.closest('[data-sc-regen]'))) {
        if (!window.confirm('Regenerate this season’s schedule from the current league rules? No games have been played, so nothing is lost.')) return;
        var copy = window.HDDynasty.editableCopy(save);
        var res = S().regenerateSeason(copy, copy.calendar.seasonYear);
        if (!res.regenerated) { window.alert('The schedule wasn’t changed: ' + res.reason); return; }
        window.HDSaves.update(copy).then(function () { save = copy; ctx.replaceSave(copy); draw(); }).catch(function () { window.alert('The new schedule couldn’t be saved.'); });
        return;
      }
      if ((t = e.target.closest('[data-sc-l="today"]'))) { state.league.season = save.calendar.seasonYear; state.league.date = save.calendar.currentDate; draw(); return; }
    });
    // Store an updated dynasty (one write), adopt it everywhere, redraw
    function persist(copy) {
      return window.HDSaves.update(copy).then(function () { save = copy; if (ctx && ctx.replaceSave) ctx.replaceSave(copy); draw(); });
    }
    function act(kind, gameId) {
      if (kind === 'as-open') { window.HDAllStarUI.act(save, kind, gameId, persist); if (ctx && ctx.go) ctx.go('league'); return; }   // League › All-Star
      if (kind.indexOf('as-') === 0) { if (ctx && ctx.replaceSave) window.HDAllStarUI.act(save, kind, gameId, persist); return; }
      if (!ctx || !ctx.replaceSave) return;
      gameAction(save, kind, gameId, persist);
    }
    root.addEventListener('change', function (e) {
      var t = e.target, k, st = state.team, lg = state.league;
      if (t.hasAttribute('data-sc-mode')) { st.mode = t.value; draw(); root.querySelector('[data-sc-mode][value="' + st.mode + '"]').focus(); return; }
      if ((k = t.getAttribute('data-sc'))) {
        if (k === 'season') { st.season = Number(t.value); st.calMonth = null; }
        else if (k === 'day') { if (!Sn().isValidDate(t.value)) return; st.day = t.value; }
        else if (k === 'team') st.teamId = t.value;
        else st[k] = t.value;
        draw(); var f = root.querySelector('[data-sc="' + k + '"]'); if (f) f.focus(); return;
      }
      if ((k = t.getAttribute('data-sc-l'))) {
        if (k === 'season') { lg.season = Number(t.value); lg.date = null; }
        else if (k === 'month') {
          // first date in that month with games, else its first day
          var gs = S().games(save, lg.season).filter(function (g) { return monthKey(g.date) === t.value; });
          lg.date = gs.length ? gs.map(function (g) { return g.date; }).sort(Sn().compareDates)[0] : t.value + '-01';
        } else if (k === 'date') { if (!Sn().isValidDate(t.value)) return; lg.date = t.value; lg.season = S().seasonOfDate(t.value); }
        else lg[k] = t.value;
        draw(); var f2 = root.querySelector('[data-sc-l="' + k + '"]'); if (f2) f2.focus();
      }
    });
    draw();
  }

  window.HDScheduleUI = { render: render, openGame: openGame, resultFor: resultFor, gameAction: gameAction };
})();
