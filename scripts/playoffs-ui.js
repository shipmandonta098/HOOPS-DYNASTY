/* ==========================================================================
   HOOPS DYNASTY — Playoffs section
   The bracket from HDPlayoffs (scripts/playoffs.js): projected from the
   standings during the regular season ("If the regular season ended today"),
   the official bracket once the postseason exists, and every past season's
   bracket, read-only, in the season's own format (HDPlayoffFormat): conference
   brackets left and right (Western on the left in the standard league), or a
   league-wide bracket split into its top and bottom halves; the League Finals
   and the trophy in the middle; a compact play-in bracket below when the
   season had one. A first-round bye shows as "First-Round Bye — Advances to
   Round 2", never as a game or a win; reseeded rounds say they're subject to
   reseeding. Clicking a matchup opens its series:
   records, home court, the season series, every game with its result or
   spread, and links to box scores / play-by-play / Watch Live through the
   Schedule's own actions (HDScheduleUI.gameAction / openGame). Commissioner Mode: a CM marker on
   matchups and games with a forced outcome; with the mode on, the series dialog can force the
   series' remaining games for either team (scripts/commissioner-ui.js seriesControl).
   Styles: styles/playoffs.css

   HDPlayoffsUI.render(container, save, ctx)   ctx.replaceSave(copy) adopts a saved copy
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function P() { return window.HDPlayoffs; }
  function S() { return window.HDSchedule; }
  function Sn() { return window.HDSeason; }

  // View state survives navigation (reset per dynasty and when the season rolls over)
  var state = null;

  function seedText(x) { return x && x.seed ? String(x.seed) : ''; }
  function sideName(x, ph) { return x ? x.fullName : ph; }

  /* --- a matchup box ------------------------------------------------------------------ */

  function teamRow(x, ph, phSeed, secondChance) {
    if (!x) return el('div', { class: 'po-team is-tbd' }, [
      el('span', { class: 'po-seed', text: phSeed ? String(phSeed) : '' }),
      el('span', { class: 'po-logo is-empty', 'aria-hidden': 'true' }),
      el('span', { class: 'po-abbr', text: ph === 'Play-In winner' ? 'Play-In' : ph, title: ph }),
      el('span', { class: 'po-wins' })
    ]);
    return el('div', { class: 'po-team' + (x.result === 'won' ? ' is-won' : x.result === 'lost' && !secondChance ? ' is-lost' : '') + (x.user ? ' is-user' : ''),
      style: x.user && x.color ? { '--tc': dom.hex(x.color) } : null, title: x.fullName }, [
      el('span', { class: 'po-seed', text: seedText(x) }),
      el('img', { class: 'po-logo', src: x.logo, alt: '', width: 24, height: 24, decoding: 'async' }),
      el('span', { class: 'po-abbr', text: x.abbr }),
      el('span', { class: 'po-wins', text: x.wins == null ? '' : String(x.wins) })
    ]);
  }
  function footText(sl) {
    if (sl.short) return sl.short;
    if (sl.state === 'projected') return 'Projected';
    if (sl.state === 'pending') return sl.round === 'play-in' ? 'Scheduled after the play-in' : 'Starts after the round';
    return '';
  }
  function ariaFor(sl) {
    var t = function (x, ph) { return x ? (x.seed ? '(' + x.seed + ') ' : '') + x.fullName + (x.wins != null ? ', ' + x.wins + (x.wins === 1 ? ' win' : ' wins') : '') : ph; };
    return sl.name + ': ' + t(sl.top, sl.placeholders.top) + ' versus ' + t(sl.bottom, sl.placeholders.bottom) + (footText(sl) ? '. ' + footText(sl) : '') + '. Series details';
  }
  function matchBox(sl, extra) {
    if (sl.bye) {
      // a first-round bye: the seed waits for the next round (no series, no game, no win)
      return el('div', { class: 'po-match is-bye' + (sl.projected ? ' is-projected' : '') + (extra ? ' ' + extra : ''), 'aria-label': (sl.top ? '(' + sl.top.seed + ') ' + sl.top.fullName + ': ' : '') + sl.summary }, [
        teamRow(sl.top, 'TBD', null), el('div', { class: 'po-team is-tbd po-bye-row' }, [el('span', { class: 'po-seed' }), el('span', { class: 'po-bye-text', text: 'First-Round Bye' })]),
        el('span', { class: 'po-foot', text: sl.short })
      ]);
    }
    var known = sl.top || sl.bottom;
    var bottomSeed = !sl.bottom && sl.round === 1 && sl.placeholders.bottom !== 'TBD' ? lowSeedOf(sl) : null;
    var second = /-PI78$/.test(sl.key);          // the 7 vs 8 loser still plays for the 8 seed
    var kids = [teamRow(sl.top, sl.placeholders.top, null, second), teamRow(sl.bottom, sl.placeholders.bottom, bottomSeed, second),
      el('span', { class: 'po-foot', text: footText(sl) })];
    var cls = 'po-match is-' + sl.state + (extra ? ' ' + extra : '');
    if (!known) return el('div', { class: cls, 'aria-label': sl.name + ': to be determined' }, kids);
    return el('button', { class: cls, type: 'button', 'data-po-slot': sl.key, 'aria-label': ariaFor(sl) }, kids);
  }
  // the seed a play-in place will get (bracket position of the first-round series)
  function lowSeedOf(sl) { var top = sl.top && sl.top.seed; return top ? state.b.format.positions + 1 - top : null; }

  /* --- the bracket ---------------------------------------------------------------------- */

  function column(slots, round, side, total) {
    return el('div', { class: 'po-col' }, slots.map(function (sl, i) {
      var cls = 'po-cell';
      if (round < total) cls += i % 2 ? ' is-pair-bottom' : ' is-pair-top';
      else cls += ' is-out';
      if (round > 1) cls += ' is-in';
      return el('div', { class: cls }, [matchBox(sl)]);
    }));
  }

  function trophy(b) {
    var ch = b.champion;
    return el('div', { class: 'po-trophy-block' + (ch ? ' has-champion' : '') }, [
      el('div', { class: 'po-trophy-row' }, [
        ch ? el('img', { class: 'po-champ-logo', src: ch.side.logo, alt: '', width: 56, height: 56 }) : null,
        dom.icon('trophy', 'po-trophy')
      ]),
      ch ? el('p', { class: 'po-champ-label', text: 'League Champion' }) : el('p', { class: 'po-champ-label is-quiet', text: 'Championship' }),
      ch ? el('p', { class: 'po-champ-name', text: ch.side.fullName }) : null,
      ch ? el('p', { class: 'po-champ-score', text: 'Won the League Finals ' + ch.score }) : null
    ]);
  }

  // the two halves drawn left and right: the conferences, or a league-wide bracket's top and bottom halves
  function halves(b) {
    if (b.format.split) return b.sides.map(function (c) { return { label: b.conferences[c].name, rounds: b.conferences[c].rounds }; });
    var C = b.conferences[b.sides[0]];
    return [{ label: 'Top half', rounds: C.rounds.map(function (r) { return r.slice(0, r.length / 2); }) },
      { label: 'Bottom half', rounds: C.rounds.map(function (r) { return r.slice(r.length / 2); }) }];
  }
  function bracketView(b) {
    var R = b.format.rounds, H = halves(b), west = H[0], east = H[1];
    var finalsCell = el('div', { class: 'po-col po-center' }, [el('div', { class: 'po-cell is-finals' + (R ? '' : ' is-alone') }, [
      el('div', { class: 'po-finals-wrap' }, [trophy(b), matchBox(b.finals, 'is-finals-box')])
    ])]);
    if (!R) {
      // one round: the League Finals alone
      return el('div', { class: 'po-scroll', tabindex: '0', role: 'region', 'aria-label': 'Playoff bracket' }, [
        el('div', { class: 'po-grid is-finals-only' }, [el('p', { class: 'po-round-label is-center', text: 'League Finals' }), finalsCell])]);
    }
    var cols = [], heads = [];
    for (var r = 1; r <= R; r++) { heads.push(b.roundNames[r - 1]); cols.push(el('div', { class: 'po-side is-west' }, [column(west.rounds[r - 1], r, 'west', R)])); }
    heads.push('League Finals');
    cols.push(finalsCell);
    for (var e = R; e >= 1; e--) { heads.push(b.roundNames[e - 1]); cols.push(el('div', { class: 'po-side is-east' }, [column(east.rounds[e - 1], e, 'east', R)])); }
    var n = cols.length;
    var grid = el('div', { class: 'po-grid', style: { '--po-cols': String(n), '--po-side-cols': String(R) } }, [
      el('p', { class: 'po-conf-label is-west', text: west.label }),
      el('p', { class: 'po-conf-label is-east', text: east.label })
    ].concat(heads.map(function (h, i) { return el('p', { class: 'po-round-label' + (i === R ? ' is-center' : ''), text: h }); })).concat(cols));
    return el('div', { class: 'po-scroll', tabindex: '0', role: 'region', 'aria-label': 'Playoff bracket' }, [grid]);
  }

  function playInView(b) {
    if (!b.sides.some(function (c) { return b.conferences[c].playIn; })) return null;
    var Q = b.format.teams;
    function mini(C) {
      if (!C.playIn) return null;
      var p = C.playIn;
      return el('div', { class: 'po-pi-conf' }, [
        el('h3', { class: 'po-pi-title', text: C.name }),
        el('div', { class: 'po-pi-grid' }, [
          el('div', { class: 'po-col' }, [p[0], p[1]].map(function (sl, i) {
            return el('div', { class: 'po-cell ' + (i ? 'is-pair-bottom' : 'is-pair-top') }, [el('div', { class: 'po-pi-item' }, [matchBox(sl), el('span', { class: 'po-pi-note', text: sl.note })])]);
          })),
          el('div', { class: 'po-col' }, [el('div', { class: 'po-cell is-in' }, [el('div', { class: 'po-pi-item' }, [matchBox(p[2]), el('span', { class: 'po-pi-note', text: p[2].note })])])])
        ])
      ]);
    }
    return el('section', { class: 'po-playin', 'aria-label': 'Play-In Tournament' }, [
      el('h2', { class: 'po-h2', text: 'Play-In Tournament' }),
      el('p', { class: 'sc-note', text: 'Seeds ' + (Q - 1) + '–' + (Q + 2) + (b.format.split ? ' in each conference' : '') + '. The ' + (Q - 1) + ' vs ' + Q + ' winner is the ' + (Q - 1) + ' seed; the ' + (Q + 1) + ' vs ' + (Q + 2) + ' loser is out; the ' + (Q - 1) + ' vs ' + Q + ' loser meets the ' + (Q + 1) + ' vs ' + (Q + 2) + ' winner for the ' + Q + ' seed. The play-in is separate from the playoffs: its games count toward neither regular-season nor playoff stats.' }),
      el('div', { class: 'po-pi-confs' }, b.sides.map(function (c) { return mini(b.conferences[c]); }))
    ]);
  }

  /* --- series details ------------------------------------------------------------------ */

  function recText(r) { return r.w + '–' + r.l; }
  function resultText(sl, x) {
    if (sl.round === 'finals') return x.result === 'won' ? 'League Champion' : 'Runner-up';
    if (sl.round === 'play-in') {
      var k = sl.key.split('-').pop(), Q = state.b.format.teams;
      if (k === 'PI78') return x.result === 'won' ? 'Clinched the ' + (Q - 1) + ' seed' : 'Plays for the ' + Q + ' seed';
      if (k === 'PI910') return x.result === 'won' ? 'Plays for the ' + Q + ' seed' : 'Eliminated';
      return x.result === 'won' ? 'Clinched the ' + Q + ' seed' : 'Eliminated';
    }
    return x.result === 'won' ? 'Advances' : 'Eliminated';
  }

  function seriesDialog(save, b, sl, act) {
    var Y = b.seasonYear, sr = sl.seriesId ? S().seriesById(save, Y, sl.seriesId) : null;
    var games = sr ? sr.games.map(function (id) { return S().get(save, id); }).filter(function (g) { return g && g.status !== 'canceled'; }) : [];
    function team(x, ph) {
      if (!x) return el('div', { class: 'po-sd-team is-tbd' }, [el('span', { class: 'po-logo is-empty po-sd-logo', 'aria-hidden': 'true' }), el('strong', { class: 'po-sd-name', text: ph })]);
      var rec = S().record(save, Y, x.teamId, 'regular');
      return el('div', { class: 'po-sd-team' + (x.result === 'won' ? ' is-won' : x.result === 'lost' ? ' is-lost' : '') + (x.user ? ' is-user' : ''), style: x.user && x.color ? { '--tc': dom.hex(x.color) } : null }, [
        el('img', { class: 'po-sd-logo', src: x.logo, alt: '', width: 64, height: 64 }),
        el('strong', { class: 'po-sd-name', text: (x.seed ? '(' + x.seed + ') ' : '') + x.fullName }),
        el('span', { class: 'po-sd-rec', text: 'Regular season ' + recText(rec) }),
        x.wins != null ? el('span', { class: 'po-sd-wins', text: String(x.wins) }) : null,
        x.result ? el('span', { class: 'po-sd-result', text: resultText(sl, x) }) : null
      ]);
    }
    var rows = [];
    var title = sl.round === 'finals' ? 'League Finals' : sl.round === 'play-in' ? 'Play-In Tournament · ' + sl.name : (b.format.split ? b.conferences[sl.conference].name + ' · ' : '') + sl.name;
    var status = sl.state === 'projected' ? 'Projected matchup: if the regular season ended today.'
      : sl.state === 'pending' ? 'Both teams are set. The series is scheduled once the round is complete.'
      : sl.summary || (sl.top && sl.bottom ? '' : sl.reseeded ? 'Subject to reseeding: the matchup is set once the round before is complete.' : 'Waiting for the earlier round.');
    if (sl.round === 'play-in') rows.push(['Format', 'Single game' + (sl.note ? ' · ' + sl.note : '')]);
    else {
      var len = sr ? sr.length : b.format.series[sl.round === 'finals' ? b.format.series.length - 1 : sl.round - 1];
      rows.push(['Format', len === 1 ? 'Single game' : 'Best of ' + len + ' (first to ' + (Math.floor(len / 2) + 1) + ' wins)']);
    }
    var homeId = sr ? sr.topId : null;
    if (!sr && sl.top && sl.bottom && sl.round !== 'finals' && sl.top.seed && sl.bottom.seed) homeId = sl.top.seed < sl.bottom.seed ? sl.top.teamId : sl.bottom.teamId;
    if (homeId) {
      var hs = sl.top && sl.top.teamId === homeId ? sl.top : sl.bottom;
      rows.push([sl.round === 'play-in' ? 'Host' : 'Home court', hs.fullName + (sl.round === 'finals' ? ' (better regular-season record)' : ' (higher seed)')]);
    } else if (sl.round === 'finals') rows.push(['Home court', 'The team with the better regular-season record']);
    if (sl.top && sl.bottom) {
      var h = P().headToHead(save, Y, sl.top.teamId, sl.bottom.teamId);
      rows.push(['Season series', h.w + h.l ? (h.w === h.l ? 'Tied ' + h.w + '–' + h.l : (h.w > h.l ? sl.top.abbr : sl.bottom.abbr) + ' won ' + Math.max(h.w, h.l) + '–' + Math.min(h.w, h.l)) : 'They didn’t meet in the regular season']);
    }
    var Gs = window.HDGameSim, Lg = window.HDGameLog;
    var list = games.length ? el('ol', { class: 'po-games' }, games.map(function (g) {
      var a = S().identity(save, Y, g.awayId), hm = S().identity(save, Y, g.homeId), final = g.status === 'final';
      var res = final ? (g.homeScore > g.awayScore ? hm.abbreviation : a.abbreviation) + ' ' + Math.max(g.homeScore, g.awayScore) + '–' + Math.min(g.homeScore, g.awayScore) + (g.ot ? ' (' + (g.ot > 1 ? g.ot : '') + 'OT)' : '') : S().statusLabel(g);
      var spread = S().favoriteLine(save, g).text;
      var acts = [];
      if (final) {
        if (Lg && Lg.get(save, g.id)) { acts.push(btn('box', g.id, 'Box Score')); acts.push(btn('pbp', g.id, 'Play-by-Play')); acts.push(btn('pregame', g.id, 'Pregame')); }
        else acts.push(btn('details', g.id, 'Summary'));
      } else {
        if (Gs && Gs.canPlay(save, g).ok) { acts.push(btn('sim', g.id, 'Simulate', true)); acts.push(btn('live', g.id, g.status === 'in-progress' ? 'Resume Live' : 'Watch Live')); }
        acts.push(btn('details', g.id, 'Preview'));
      }
      return el('li', { class: 'po-game' + (final ? ' is-final' : '') }, [
        el('span', { class: 'po-game-n' }, [document.createTextNode(g.gameNumber ? 'Game ' + g.gameNumber : 'Game'), window.HDCommissionerUI ? window.HDCommissionerUI.outcomeTag(save, g) : null]),
        el('span', { class: 'po-game-when', text: Sn().formatDate(g.date, 'medium') }),
        el('span', { class: 'po-game-teams', text: a.abbreviation + ' @ ' + hm.abbreviation }),
        el('span', { class: 'po-game-res', text: res }),
        el('span', { class: 'po-game-spread', title: final ? 'Pregame spread' : 'Projected spread', text: (final ? 'Spread ' : 'Line ') + spread }),
        el('span', { class: 'po-game-acts' }, acts)
      ]);
    })) : el('p', { class: 'sc-note', text: sl.state === 'projected' ? 'No games are scheduled for a projected matchup. The postseason is set when the regular season ends.' : 'No games are scheduled yet.' });
    function btn(kind, id, text, primary) { return el('button', { class: 'hd-btn' + (primary ? ' is-primary' : ''), type: 'button', 'data-po-act': kind, 'data-po-game': id, text: text }); }

    var d = el('dialog', { class: 'hd-dialog po-dialog', 'aria-labelledby': 'po-sd-title' }, [
      el('div', { class: 'po-sd-head' }, [
        el('h2', { class: 'hd-dialog-title', id: 'po-sd-title', text: title }),
        el('button', { class: 'hd-btn is-quiet', type: 'button', 'data-po-close': '', text: 'Close' })
      ]),
      status ? el('p', { class: 'po-sd-status', text: status }) : null,
      el('div', { class: 'po-sd-teams' }, [team(sl.top, sl.placeholders.top), el('span', { class: 'po-sd-vs', text: 'vs' }), team(sl.bottom, sl.placeholders.bottom)]),
      el('dl', { class: 'sc-gd-info' }, rows.map(function (r) { return el('div', null, [el('dt', { text: r[0] }), el('dd', { text: r[1] })]); })),
      sr && window.HDCommissionerUI ? window.HDCommissionerUI.seriesControl(save, games, sr.topId, sr.bottomId, function (ids, v, msg) {
        var mode = v === 'clear' ? 'clear' : 'team:' + v, test = window.HDCommissioner.forceOutcome(window.HDDynasty.editableCopy(save), ids, mode);
        if (!test.ok) { msg.textContent = test.errors._ || test.errors.mode; return; }
        d.close(); act('cm-many:' + mode, ids.join(','));
      }) : null,
      el('h3', { class: 'sc-gd-sub', text: 'Games' }),
      list
    ]);
    document.body.appendChild(d);
    d.addEventListener('close', function () { setTimeout(function () { d.remove(); }, 0); });
    d.addEventListener('click', function (e) {
      var t = e.target.closest('[data-po-act]');
      if (t) { d.close(); act(t.getAttribute('data-po-act'), t.getAttribute('data-po-game')); return; }
      if (e.target.closest('[data-po-close]') || e.target === d) d.close();
    });
    d.showModal();
    return d;
  }

  /* --- section ---------------------------------------------------------------------------- */

  function render(container, save, ctx) {
    if (!state || state.saveId !== save.id || state.year !== save.calendar.seasonYear) state = { saveId: save.id, year: save.calendar.seasonYear, season: save.calendar.seasonYear };
    var root = el('div', { class: 'po-root' });
    container.appendChild(root);
    var seasons = S().seasons(save);
    if (seasons.indexOf(state.season) === -1) state.season = save.calendar.seasonYear;

    function draw() {
      root.textContent = '';
      var b = state.b = P().bracket(save, state.season);
      root.appendChild(el('div', { class: 'po-bar' }, [
        el('div', { class: 'po-status' }, [
          el('p', { class: 'po-status-label', text: b.mode === 'projected' ? 'Projected bracket' : b.mode === 'official' ? (b.current ? 'Official bracket' : 'Final bracket (read-only)') : 'Postseason' }),
          el('p', { class: 'po-status-text', text: b.status })
        ]),
        el('label', { class: 'sc-field po-season' }, [el('span', { class: 'sc-field-label', text: 'Season' }),
          el('div', { class: 'hd-select-wrap' }, [el('select', { class: 'hd-select sc-select', 'data-po-season': '' }, seasons.map(function (y) {
            return el('option', { value: String(y), text: Sn().label(y) + (y === save.calendar.seasonYear ? ' (Current)' : ''), selected: y === state.season });
          }))])])
      ]));
      if (b.mode === 'none' || b.mode === 'empty' || b.mode === 'unplayed') {
        root.appendChild(el('div', { class: 'po-empty' }, [dom.icon('trophy', 'po-trophy'), el('p', { text: b.status }),
          b.mode === 'empty' ? el('p', { class: 'sc-note', text: 'The projected bracket appears here after the first regular-season games, seeded from the ' + (b.format && !b.format.split ? 'league' : 'conference') + ' standings.' }) : null]));
        return;
      }
      if (b.mode === 'projected') root.appendChild(el('div', { class: 'po-proj' }, [
        el('h2', { class: 'po-h2', text: 'If the regular season ended today.' }),
        el('p', { class: 'sc-note', text: 'Projected, not official: seeds come from the current ' + (b.format.split ? 'conference' : 'league') + ' standings (the Standings tab’s ranking and tiebreakers)' +
          (b.format.byes ? ', including who would have a first-round bye' : '') + (b.format.playIn ? '; play-in places stay open (no winners are picked)' : '') + '. Later rounds stay TBD until they’re decided on the court' + (b.format.reseed ? ', and are subject to reseeding' : '') + '.' })
      ]));
      root.appendChild(bracketView(b));
      var pi = playInView(b);
      if (pi) root.appendChild(pi);
      // Commissioner Mode: the CM marker on a matchup with a forced game (scripts/commissioner-ui.js)
      if (window.HDCommissioner && save.commissioner && save.commissioner.forced) root.querySelectorAll('[data-po-slot]').forEach(function (n) {
        var sl = P().findSlot(b, n.getAttribute('data-po-slot')), sr = sl && sl.seriesId ? S().seriesById(save, b.seasonYear, sl.seriesId) : null;
        var g = sr ? sr.games.map(function (id) { return S().get(save, id); }).filter(function (x) { return x && window.HDCommissioner.forcedFor(save, x.id); })[0] : null;
        var foot = g && n.querySelector('.po-foot');
        if (foot) { foot.appendChild(window.HDCommissionerUI.outcomeTag(save, g)); n.setAttribute('aria-label', n.getAttribute('aria-label') + ', commissioner forced outcome'); }
      });
      root.appendChild(el('ul', { class: 'po-legend', 'aria-label': 'Legend' }, [
        el('li', null, [el('span', { class: 'po-key is-won' }), 'Advancing']),
        el('li', null, [el('span', { class: 'po-key is-lost' }), 'Eliminated']),
        el('li', null, [el('span', { class: 'po-key is-user' }), 'Your team']),
        el('li', null, [document.createTextNode('Seeds ' + (b.format.split ? 'by conference' : 'league-wide') + '; the higher seed has home court' + (b.format.byes ? '. Byes skip the first round' : '') + (b.format.playIn ? '. Play-in places stay open until the play-in decides them' : '') +
          (b.format.reseed ? '. Future matchups are subject to reseeding: after each round the highest remaining seed meets the lowest.' : '. Fixed bracket: winners follow their bracket path.'))])
      ]));
    }

    function persist(copy) {
      return window.HDSaves.update(copy).then(function () { save = copy; if (ctx && ctx.replaceSave) ctx.replaceSave(copy); draw(); });
    }
    function act(kind, gameId) {
      if (kind.indexOf('cm-many:') === 0) { window.HDCommissionerUI.applyOutcome(save, gameId.split(','), kind.slice(8), persist).catch(function () { window.alert('The change couldn’t be saved.'); }); return; }
      if (kind === 'details') { window.HDScheduleUI.openGame(save, gameId, ctx && ctx.replaceSave ? act : null); return; }
      if (!ctx || !ctx.replaceSave) return;
      window.HDScheduleUI.gameAction(save, kind, gameId, persist);
    }
    root.addEventListener('click', function (e) {
      var t = e.target.closest('[data-po-slot]');
      if (!t) return;
      var sl = P().findSlot(state.b, t.getAttribute('data-po-slot'));
      if (sl) { var d = seriesDialog(save, state.b, sl, act); d.addEventListener('close', function () { if (document.body.contains(t)) t.focus(); }); }
    });
    root.addEventListener('change', function (e) {
      if (e.target.hasAttribute('data-po-season')) { state.season = Number(e.target.value); draw(); var f = root.querySelector('[data-po-season]'); if (f) f.focus(); }
    });
    draw();
  }

  // Open on a given season next time the section renders (Team History's bracket link)
  function showSeason(save, Y) { state = { saveId: save.id, year: save.calendar.seasonYear, season: Y }; }

  window.HDPlayoffsUI = { render: render, showSeason: showSeason };
})();
