/* ==========================================================================
   HOOPS DYNASTY — News Feed section (League News: around the league / my team)
   Reads the stories HDNews stored as events happened (scripts/news.js,
   scripts/news-events.js); opening the tab never writes or rewrites news.
   Views: Around the League, My Team. Categories: the HDNews.FEEDS (Draft is
   listed but inactive until a draft system exists). Season selector and
   search; newest first; each story expands to its full article, details and
   links (player profile, team page, game summary). Styles: styles/news-feed.css.

   HDNewsFeedUI.render(container, save, ctx)   ctx: { openTeam, replaceSave }
   HDNewsFeedUI.focus(newsId)                  open this story next time the tab renders
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom, el = dom.el;
  function N() { return window.HDNews; }
  var PAGE = 40;
  var state = { saveId: null, view: 'league', feed: '', season: null, search: '', open: {}, limit: PAGE, focus: null };

  function playerOf(save, id) {
    var lists = [save.players || [], save.freeAgents || [], save.retiredPlayers || []];
    for (var l = 0; l < lists.length; l++) for (var i = 0; i < lists[l].length; i++) if (lists[l][i].id === id) return lists[l][i];
    return null;
  }
  function teamOf(save, id) { return (save.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function pname(p) {
    var parts = p.nameOrder === 'surname-first' ? [p.lastName, p.firstName] : [p.firstName, p.lastName];
    if (p.suffix) parts.push(p.suffix);
    return parts.join(' ');
  }
  function gameStored(save, id) {
    if (!id || !window.HDSchedule) return false;
    var g = window.HDSchedule.get(save, id);
    return !!(g && g.status === 'final');
  }

  // The story's picture: the player's portrait (first player), else the franchise logo as published
  function visual(save, n) {
    var p = n.playerIds && n.playerIds.length ? playerOf(save, n.playerIds[0]) : null;
    if (p && p.portrait) {
      var t = teamOf(save, p.teamId);
      return dom.portrait(p.portrait, { className: 'nf-pic', jersey: t && t.colors ? { primary: t.colors.primary, secondary: t.colors.secondary } : null });
    }
    var logo = n.teamLogo || (n.teamIds && n.teamIds[0] && teamOf(save, n.teamIds[0]) ? teamOf(save, n.teamIds[0]).logo : '');
    if (logo) return el('img', { class: 'nf-pic nf-logo', src: logo, alt: '', width: '40', height: '40', loading: 'lazy' });
    return el('span', { class: 'nf-pic nf-blank', 'aria-hidden': 'true' }, [dom.icon('news')]);
  }

  function item(save, n) {
    var feed = N().feedOf(n), open = !!state.open[n.id], label = feed ? N().FEEDS[feed] : (N().CATEGORIES[n.category] || 'News');
    var level = n.importance === 4 ? 'Breaking' : n.importance === 3 ? 'Major' : null;
    var bodyId = 'nf-body-' + n.id;
    var head = el('button', { type: 'button', class: 'nf-head', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': bodyId, 'data-nf-toggle': n.id }, [
      visual(save, n),
      el('span', { class: 'nf-main' }, [
        el('span', { class: 'nf-meta' }, [
          level ? el('span', { class: 'nf-level is-' + level.toLowerCase(), text: level }) : null,
          el('span', { class: 'nf-cat', text: label }),
          el('span', { class: 'nf-date', text: dom.gameDate ? dom.gameDate(n.date) : n.date })
        ]),
        el('span', { class: 'nf-headline', text: n.headline }),
        !open && n.body ? el('span', { class: 'nf-teaser', text: n.body }) : null
      ]),
      el('span', { class: 'nf-chev', 'aria-hidden': 'true' })
    ]);
    var body = null;
    if (open) {
      var links = [];
      (n.playerIds || []).slice(0, 4).forEach(function (pid) {
        var p = playerOf(save, pid);
        if (p) links.push(el('button', { type: 'button', class: 'nf-link', 'data-player-id': pid, 'data-season': String(n.seasonYear), text: pname(p) }));
      });
      (n.teamIds || []).slice(0, 2).forEach(function (tid) {
        var t = teamOf(save, tid);
        if (t) links.push(el('button', { type: 'button', class: 'nf-link', 'data-nf-team': tid, 'data-season': String(n.seasonYear), text: t.fullName }));
      });
      if (gameStored(save, n.gameId)) links.push(el('button', { type: 'button', class: 'nf-link is-game', 'data-nf-game': n.gameId, text: 'Game summary' }));
      body = el('div', { class: 'nf-body', id: bodyId }, [
        n.honorId && window.HDHonorsUI ? window.HDHonorsUI.card(save, n.honorId) : null,     // weekly / monthly honor: portrait, logo, award
        n.body ? el('p', { class: 'nf-text', text: n.body }) : null,
        n.details && n.details.length ? el('ul', { class: 'nf-details' }, n.details.map(function (d) { return el('li', { text: d }); })) : null,
        links.length ? el('div', { class: 'nf-links' }, links) : null
      ]);
    }
    return el('li', { class: 'nf-item' + (open ? ' is-open' : ''), 'data-feed': feed || 'other', 'data-news-id': n.id }, [
      el('article', { 'aria-label': n.headline }, [head, body])
    ]);
  }

  function render(container, save, ctx) {
    ctx = ctx || {};
    if (state.saveId !== save.id) { state = { saveId: save.id, view: 'league', feed: '', season: save.calendar.seasonYear, search: '', open: {}, limit: PAGE, focus: state.focus }; }
    if (state.focus) {
      // a ticker headline: show that story, whatever the filters were
      var f = ((save.news && save.news.items) || []).filter(function (x) { return x.id === state.focus; })[0];
      if (f) { state.view = 'league'; state.feed = ''; state.search = ''; state.season = f.seasonYear; state.open = {}; state.open[f.id] = true; }
    }
    var focusId = state.focus; state.focus = null;
    var team = window.HDDynasty.userTeam(save);
    var root = el('div', { class: 'nf-root' });
    container.appendChild(el('header', { class: 'gs-section-head' }, [
      el('p', { class: 'hd-eyebrow', text: team.fullName + ' · ' + save.calendar.seasonLabel }),
      el('h1', { class: 'gs-section-title', tabindex: '-1', text: 'News Feed' }),
      el('p', { class: 'gs-section-sub', text: 'Stories from games, standings, injuries, transactions and awards, written as they happened.' })
    ]));
    container.appendChild(root);

    var years = N().seasons(save);
    if (years.indexOf(save.calendar.seasonYear) === -1) years.unshift(save.calendar.seasonYear);
    var S = window.HDSeason;

    function draw() {
      root.textContent = '';
      var views = el('div', { class: 'nf-views', role: 'group', 'aria-label': 'Whose news' }, [['league', 'Around the League'], ['mine', 'My Team']].map(function (v) {
        return el('button', { type: 'button', class: 'nf-view', 'aria-pressed': state.view === v[0] ? 'true' : 'false', 'data-nf-view': v[0], text: v[1] });
      }));
      var sel = el('select', { class: 'hd-select nf-season', 'aria-label': 'Season', 'data-nf-season': '' }, years.map(function (y) {
        return el('option', { value: String(y), selected: y === state.season ? 'selected' : null, text: S.label(y) });
      }));
      var search = el('input', { class: 'hd-input nf-search', type: 'search', placeholder: 'Search news', 'aria-label': 'Search news', value: state.search, 'data-nf-search': '' });
      root.appendChild(el('div', { class: 'nf-toolbar' }, [views, el('div', { class: 'nf-filters' }, [sel, search])]));

      var feeds = [['', 'All News']].concat(Object.keys(N().FEEDS).map(function (k) { return [k, N().FEEDS[k]]; }));
      root.appendChild(el('div', { class: 'nf-chips', role: 'group', 'aria-label': 'Category' }, feeds.map(function (f) {
        var off = f[0] === 'draft' && !(window.HDNewsEvents && window.HDNewsEvents.SYSTEMS.draft);
        return el('button', { type: 'button', class: 'nf-chip', 'data-nf-feed': f[0], 'data-feed': f[0] || 'all', 'aria-pressed': state.feed === f[0] ? 'true' : 'false',
          disabled: off ? 'disabled' : null, title: off ? 'Draft news starts once the league has a draft' : null, text: f[1] });
      })));

      var list = N().query(save, { view: state.view, feed: state.feed || null, seasonYear: state.season, search: state.search });
      var shown = list.slice(0, state.limit);
      if (!list.length) {
        root.appendChild(el('p', { class: 'nf-empty', text: state.search ? 'No stories match “' + state.search + '”.' : state.view === 'mine' ? 'No stories about your team in this category yet.' : 'No stories in this category yet.' }));
      } else {
        root.appendChild(el('p', { class: 'nf-count', 'aria-live': 'polite', text: list.length === 1 ? '1 story' : list.length + ' stories' }));
        root.appendChild(el('ul', { class: 'nf-list' }, shown.map(function (n) { return item(save, n); })));
        if (list.length > shown.length) root.appendChild(el('button', { type: 'button', class: 'hd-btn nf-more', 'data-nf-more': '', text: 'Show more (' + (list.length - shown.length) + ')' }));
      }
    }
    draw();
    if (focusId) {
      var row = root.querySelector('[data-news-id="' + focusId + '"]');
      if (row) setTimeout(function () { row.scrollIntoView({ block: 'center' }); var b = row.querySelector('.nf-head'); if (b) b.focus({ preventScroll: true }); }, 0);
    }

    root.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-nf-toggle]'))) {
        var id = b.getAttribute('data-nf-toggle');
        state.open[id] = !state.open[id];
        draw();
        var again = root.querySelector('[data-nf-toggle="' + id + '"]');
        if (again) again.focus({ preventScroll: true });
        return;
      }
      if ((b = e.target.closest('[data-nf-view]'))) { state.view = b.getAttribute('data-nf-view'); state.limit = PAGE; draw(); focusSel('[data-nf-view="' + state.view + '"]'); return; }
      if ((b = e.target.closest('[data-nf-feed]'))) { state.feed = b.getAttribute('data-nf-feed'); state.limit = PAGE; draw(); focusSel('[data-nf-feed="' + state.feed + '"]'); return; }
      if ((b = e.target.closest('[data-nf-more]'))) { state.limit += PAGE; draw(); return; }
      if ((b = e.target.closest('[data-nf-team]'))) { if (ctx.openTeam) ctx.openTeam(b.getAttribute('data-nf-team'), Number(b.getAttribute('data-season'))); return; }
      if ((b = e.target.closest('[data-nf-game]'))) { window.HDScheduleUI.openGame(save, b.getAttribute('data-nf-game'), null); return; }
    });
    root.addEventListener('change', function (e) {
      if (e.target.matches('[data-nf-season]')) { state.season = Number(e.target.value); state.limit = PAGE; draw(); focusSel('[data-nf-season]'); }
    });
    var timer = null;
    root.addEventListener('input', function (e) {
      if (!e.target.matches('[data-nf-search]')) return;
      clearTimeout(timer);
      var v = e.target.value;
      timer = setTimeout(function () {
        state.search = v; state.limit = PAGE; draw();
        var s = root.querySelector('[data-nf-search]');
        if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
      }, 200);
    });
    function focusSel(q) { var x = root.querySelector(q); if (x) x.focus(); }
  }

  window.HDNewsFeedUI = { render: render, focus: function (id) { state.focus = id; } };
})();
