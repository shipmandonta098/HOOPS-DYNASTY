/* ==========================================================================
   HOOPS DYNASTY — league news (event-driven, template-based)

   News is produced ONLY from events that actually happen in a dynasty and
   is stored inside that dynasty's save:

     save.news = { items: [item, ...] }          (oldest first)
     item = {
       id,            'news-' + hash(dynastyId | eventKey)  (unique, stable)
       eventKey,      one event -> one item (duplicates are ignored)
       dynastyId,     the save it belongs to (never shown in another dynasty)
       headline,      short ticker / list text
       body,          article text
       category,      one of CATEGORIES
       date,          in-game publication date (YYYY-MM-DD)
       seasonYear,    season start year (2025 = 2025–26)
       teamIds[], playerIds[],
       importance     1 minor update · 2 standard · 3 major story · 4 breaking news
       feed,          News Feed category (FEEDS; older items: derived from category)
       eventId,       the gameplay event (same as eventKey)
       gameId?, txId?, awardId?,   the game / transaction / award behind the story
       honorId?,                   a weekly / monthly honor (scripts/honors.js, type 'honor')
       ticker?: false              kept out of the ticker (honors with ticker announcements off)
       details?: [string],         extra facts shown when the story is expanded
       teamName?, teamLogo?        the lead franchise as it was when published
     }
   Text is written once, when the event happens, and never rebuilt: history keeps
   its original names, numbers and dates. scripts/news-events.js writes the
   gameplay stories (games, clutch plays, injuries, playoffs, transactions,
   awards, milestones) through the 'story' type.

   Gameplay systems publish with HDNews.record(save, { type, key, data }).
   Each type has a template in TEMPLATES. Templates exist for every planned
   category; a template is only used when its system emits the event —
   nothing here invents events.

   Rivalry stories (scripts/rivalries.js stories / previews, category 'rivalry', feed
   Rivalries) arrive through 'story' from HDGameSim; ticker: false keeps one out of the
   ticker (League Rules › Rivalry Ticker off).

   Events emitted today:
     league-founded, gm-hired, ownership-statement, franchise-expansion,
     franchise-relocation (at dynasty creation / save upgrade) and
     rules-change (League Rules changed in Settings, or taking effect).

   AMBIENT holds general basketball lines and gameplay tips for when no
   dynasty exists. They are not reports of events.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(
    node ? require('./random.js') : root.HDRandom,
    node ? require('./season.js') : root.HDSeason,
    node ? require('../data/franchises.js') : root.HDFranchises
  );
  if (node) module.exports = api;
  else root.HDNews = api;
})(typeof self !== 'undefined' ? self : this, function (R, Season, F) {
  'use strict';

  var CATEGORIES = Object.freeze({
    'game-result':     'Game Results',
    'performance':     'Player Performances',
    'trade':           'Trades',
    'signing':         'Free Agency',
    'extension':       'Contract Extensions',
    'injury':          'Injuries',
    'trade-request':   'Trade Requests',
    'draft-prospect':  'Draft Prospects',
    'draft-pick':      'Draft',
    'coaching':        'Coaching Changes',
    'gm-change':       'Front Office',
    'ownership':       'Ownership',
    'playoffs':        'Playoffs',
    'championship':    'Championship',
    'award':           'Awards',
    'retirement':      'Retirements',
    'milestone':       'Milestones',
    'record':          'League Records',
    'franchise':       'Expansion & Relocation',
    'league':          'League Office',
    'clutch':          'Clutch Plays',
    'team-milestone':  'Team Milestones',
    'rivalry':         'Rivalries',
    'personal':        'Personal News',     // publicly announced life events (scripts/maternity.js); the All feed only
    'memorial':        'In Memoriam'        // passings, tributes and moments of silence (scripts/deaths.js); the All feed only
  });

  // News Feed categories (the tab's filters) and which item categories feed them
  var FEEDS = Object.freeze({
    awards: 'Awards', draft: 'Draft', injuries: 'Injuries', clutch: 'Clutch Plays', playoffs: 'Playoffs',
    transactions: 'Transactions', performances: 'Player Performances', milestones: 'Team Milestones', rivalries: 'Rivalries'
  });
  var FEED_OF = {
    'award': 'awards', 'draft-prospect': 'draft', 'draft-pick': 'draft', 'injury': 'injuries', 'clutch': 'clutch',
    'playoffs': 'playoffs', 'championship': 'playoffs', 'trade': 'transactions', 'signing': 'transactions',
    'extension': 'transactions', 'retirement': 'transactions', 'coaching': 'transactions', 'gm-change': 'transactions',
    'performance': 'performances', 'milestone': 'performances', 'record': 'performances', 'team-milestone': 'milestones',
    'rivalry': 'rivalries'
  };
  var IMPORTANCE = Object.freeze({ 1: 'Minor Update', 2: 'Standard News', 3: 'Major Story', 4: 'Breaking News' });

  // The archive keeps every season. Past this size the least important stories of the
  // oldest seasons go first (minor updates, then standard news); major and breaking
  // stories are kept.
  var MAX_ITEMS = 12000;

  var AMBIENT = Object.freeze([
    'A new season brings new championship aspirations.',
    'Front offices prepare for another competitive season.',
    'Building through the draft can be the foundation of a successful franchise.',
    'Financial flexibility can create valuable opportunities in free agency.',
    'Every championship dynasty begins with a vision.',
    'Tip: Customize the league during setup to relocate, rebrand or add expansion teams.',
    'Tip: Click any player’s name to open their full profile and ratings.',
    'Tip: Ratings are color-coded — green is elite, red needs work.',
    'Tip: League rules can change in Settings until the regular season tips off.'
  ]);

  /* --- helpers ------------------------------------------------------------- */

  function team(save, id) {
    for (var i = 0; i < save.teams.length; i++) if (save.teams[i].id === id) return save.teams[i];
    return null;
  }
  function player(save, id) {
    var ps = save.players || [];
    for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i];
    return null;
  }
  function pname(p) { return p ? (p.nameOrder === 'family-first' ? p.lastName + ' ' + p.firstName : p.firstName + ' ' + p.lastName) : 'A player'; }
  function conferenceName(save, id) {
    var c = (save.league.conferences || []).filter(function (x) { return x.id === id; })[0];
    return c ? c.name : '';
  }
  function lower(s) { s = String(s || ''); return s.charAt(0).toLowerCase() + s.slice(1); }
  function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

  /* --- templates -------------------------------------------------------------
     template(save, data) -> { headline, body, category, importance,
                               teamIds, playerIds }
     ------------------------------------------------------------------------- */
  var TEMPLATES = {
    /* emitted today */
    'league-founded': function (save) {
      var confs = (save.league.conferences || []).map(function (c) { return c.name; });
      return {
        category: 'league', importance: 3, teamIds: [], playerIds: [],
        headline: save.league.name + ' tips off its inaugural ' + Season.label(save.calendar.startYear) + ' season with ' + save.teams.length + ' franchises.',
        body: 'The ' + save.league.name + ' begins play with ' + save.teams.length + ' franchises' +
          (confs.length ? ' across the ' + confs.join(' and ') : '') + '. The preseason opens on ' +
          Season.formatDate(Season.phaseStartDate(save.calendar.startYear, 'preseason'), 'long') + '.'
      };
    },
    'gm-hired': function (save, d) {
      var t = team(save, d.teamId);
      var owner = (save.owners || []).filter(function (o) { return o.teamId === d.teamId; })[0];
      return {
        category: 'gm-change', importance: 3, teamIds: [d.teamId], playerIds: [],
        headline: 'The ' + t.fullName + ' name ' + d.gmName + ' general manager.',
        body: (owner ? owner.name + ' (' + owner.title + ') has' : 'The ' + t.fullName + ' have') + ' handed ' +
          d.gmName + ' control of basketball operations ahead of the ' + Season.label(save.calendar.startYear) + ' season.'
      };
    },
    'ownership-statement': function (save, d) {
      var t = team(save, d.teamId);
      return {
        category: 'ownership', importance: 2, teamIds: [d.teamId], playerIds: [],
        headline: t.name + ' owner ' + d.ownerName + ' sets the goal: ' + lower(d.goal),
        body: d.ownerName + ' outlined expectations for the ' + t.fullName + ': ' + d.goals.join(' ')
      };
    },
    'franchise-expansion': function (save, d) {
      var t = team(save, d.teamId);
      return {
        category: 'franchise', importance: 2, teamIds: [d.teamId], playerIds: [],
        headline: 'The ' + t.fullName + ' join the ' + save.league.name + ' as an expansion franchise.',
        body: 'The ' + t.fullName + ' enter the ' + conferenceName(save, t.conference) + ' and will play at ' +
          (t.arena ? t.arena.name : 'their new arena') + '.'
      };
    },
    'franchise-relocation': function (save, d) {
      var t = team(save, d.teamId);
      return {
        category: 'franchise', importance: 2, teamIds: [d.teamId], playerIds: [],
        headline: 'The ' + t.name + ' franchise relocates from ' + d.fromCity + ' to ' + t.city + '.',
        body: 'Ahead of the inaugural season, the ' + t.name + ' move from ' + d.fromCity + ' to ' + t.city +
          (t.arena ? ', where they will play at ' + t.arena.name : '') + '.'
      };
    },
    'rules-change': function (save, d) {
      var when = d.effective === 'now' ? 'for the ' + Season.label(d.seasonYear) + ' season' : 'beginning in ' + Season.label(d.seasonYear);
      return {
        category: 'league', importance: 2, teamIds: [], playerIds: [],
        headline: 'League office ' + (d.effective === 'now' ? 'adopts ' : 'approves ') + d.changes.join(', ') + ' ' + when + '.',
        body: 'The ' + save.league.name + ' has ' + (d.effective === 'now' ? 'adopted' : 'approved') + ' rule changes ' + when + ': ' + d.changes.join('; ') + '.'
      };
    },

    // the new season's salary cap, set as the season starts (HDDynasty.applyCapGrowth)
    'salary-cap-set': function (save, d) {
      var M = function (v) { return '$' + (Math.abs(v) >= 1e12 ? (v / 1e12).toFixed(2).replace(/\.?0+$/, '') + 'T' : Math.abs(v) >= 1e9 ? (v / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B' : (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M'); };
      var pct = function (h) { return (Math.abs(h) / 100).toFixed(2).replace(/\.?0+$/, '') + '%'; };
      var season = Season.label(d.seasonYear), moved = d.to !== d.from;
      var up = d.to > d.from, infl = d.mode === 'random' && d.reason !== 'scheduled';
      var head = !moved ? 'The ' + season + ' salary cap stays at ' + M(d.to) + '.'
        : d.milestone ? 'The league salary cap surpasses ' + M(d.milestone) + ' for the first time: ' + M(d.to) + ' for the ' + season + ' season.'
        : infl && d.rate ? (up ? 'The league announces a ' + pct(d.rate) + ' salary cap increase for the ' + season + ' season.' : 'The league’s salary cap declines by ' + pct(d.rate) + ' following offseason financial adjustments.')
        : 'The ' + season + ' salary cap is set at ' + M(d.to) + (d.rate ? ', ' + (up ? 'up ' : 'down ') + pct(d.rate) : '') + '.';
      var body = moved
        ? 'The ' + save.league.name + ' ' + (d.reason === 'scheduled' ? 'set the cap at ' + M(d.to) + ' as approved by the league office'
          : infl ? 'set this offseason’s inflation rate at ' + (up ? '+' : '−') + pct(d.rate) + ': the salary cap will ' + (up ? 'rise' : 'fall') + ' from ' + M(d.from) + ' to ' + M(d.to) + ' for the ' + season + ' season'
          : 'moved the cap from ' + M(d.from) + ' to ' + M(d.to) + ' under its annual growth rule') + '.' +
          (d.scaled && (d.luxuryTax || d.minPayroll) ? ' ' + [d.luxuryTax ? 'the luxury tax line is ' + M(d.luxuryTax) : null, d.minPayroll ? 'the minimum payroll is ' + M(d.minPayroll) : null].filter(Boolean).join(' and ').replace(/^./, function (c) { return c.toUpperCase(); }) + '.' : '') +
          ' Existing contracts are unchanged.'
        : 'The ' + save.league.name + ' keeps its salary cap at ' + M(d.to) + ' for the ' + season + ' season.';
      return { category: 'league', importance: moved ? 3 : 1, teamIds: [], playerIds: [], headline: head, body: body };
    },

    /* ready for future systems (not emitted until they exist) */
    'game-result': function (save, d) {
      var w = team(save, d.winnerId), l = team(save, d.loserId);
      return { category: 'game-result', importance: d.streak >= 5 ? 2 : 1, teamIds: [d.winnerId, d.loserId], playerIds: [],
        headline: d.streak >= 3 ? 'The ' + w.fullName + ' extend their winning streak to ' + d.streak + ' games.' : 'The ' + w.fullName + ' beat the ' + l.fullName + ' ' + d.winnerScore + '–' + d.loserScore + '.',
        body: 'The ' + w.fullName + ' defeated the ' + l.fullName + ' ' + d.winnerScore + '–' + d.loserScore + '.' };
    },
    'performance': function (save, d) {
      var p = player(save, d.playerId);
      return { category: 'performance', importance: d.careerHigh ? 2 : 1, teamIds: [p.teamId], playerIds: [d.playerId],
        headline: pname(p) + ' records ' + (d.careerHigh ? 'a career-high ' : '') + d.value + ' ' + d.stat + '.',
        body: pname(p) + ' finished with ' + d.value + ' ' + d.stat + ' against the ' + (team(save, d.opponentId) || {}).fullName + '.' };
    },
    'trade': function (save, d) {
      var names = d.teamIds.map(function (id) { return team(save, id).fullName; });
      return { category: 'trade', importance: 3, teamIds: d.teamIds, playerIds: d.playerIds || [],
        headline: names[0] + ' complete a ' + (d.teamIds.length > 2 ? d.teamIds.length + '-team ' : '') + 'trade with the ' + names.slice(1).join(' and ') + '.',
        body: d.summary || '' };
    },
    'signing': function (save, d) {
      var p = player(save, d.playerId), t = team(save, d.teamId);
      return { category: 'signing', importance: 2, teamIds: [d.teamId], playerIds: [d.playerId],
        headline: 'The ' + t.fullName + ' sign ' + pname(p) + '.', body: d.terms || '' };
    },
    'extension': function (save, d) {
      var p = player(save, d.playerId), t = team(save, d.teamId);
      return { category: 'extension', importance: 2, teamIds: [d.teamId], playerIds: [d.playerId],
        headline: 'The ' + t.fullName + ' extend ' + pname(p) + '.', body: d.terms || '' };
    },
    // scripts/injuries.js: "Tyrese Maxey out for season with torn left ACL.", "Kevin Durant suffers left
    // ankle sprain in practice.", "Stephen Curry is day-to-day with a right ankle sprain."
    'injury': function (save, d) {
      var P = typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js');   // eslint-disable-line no-undef

      var p = player(save, d.playerId), bare = d.name || String(d.injury).replace(/^(a|an) /, '');   // no article
      var headline = d.seasonEnding ? pname(p) + ' out for season with ' + bare + '.'
        : d.source === 'practice' && !/illness/.test(d.injury) ? pname(p) + ' suffers ' + bare + ' in practice.'
        : d.dayToDay ? pname(p) + ' is day-to-day with ' + d.injury + '.'
        : pname(p) + ' is out ' + d.duration + ' with ' + d.injury + '.';
      var practice = d.source === 'practice' && !/illness/.test(d.injury);
      var body = practice && !d.seasonEnding ? P.fill(d.dayToDay ? '{He} {is} day-to-day.' : '{He} {is} expected to be out ' + d.duration + '.', p)
        : practice ? P.fill('{He} will miss the rest of the season.', p) : '';
      return { category: 'injury', importance: d.seasonEnding ? 3 : d.severe ? 2 : 1, teamIds: p ? [p.teamId] : [], playerIds: [d.playerId],
        headline: headline, body: body };
    },
    // A league suspension (scripts/suspensions.js): League Office, the All feed and the ticker
    'suspension': function (save, d) {
      var p = player(save, d.playerId), S = typeof HDSuspensions !== 'undefined' ? HDSuspensions : require('./suspensions.js');   // eslint-disable-line no-undef
      var t = d.teamId ? team(save, d.teamId) : null, why = S.REASONS[d.reason] ? S.REASONS[d.reason].news : 'violating league rules';
      return { category: 'league', importance: d.games >= 10 ? 3 : 2, teamIds: d.teamId ? [d.teamId] : [], playerIds: [d.playerId],
        headline: 'The league suspends ' + (t ? 'the ' + t.fullName + '’s ' : '') + pname(p) + ' ' + d.games + (d.games === 1 ? ' game' : ' games') + ' for ' + why + '.', body: '' };
    },
    'trade-request': function (save, d) {
      var p = player(save, d.playerId);
      return { category: 'trade-request', importance: 2, teamIds: [p.teamId], playerIds: [d.playerId],
        headline: pname(p) + ' requests a trade from the ' + team(save, p.teamId).fullName + '.', body: '' };
    },
    'draft-prospect': function (save, d) {
      return { category: 'draft-prospect', importance: 1, teamIds: [], playerIds: d.playerId ? [d.playerId] : [],
        headline: d.name + ' rises up draft boards.', body: '' };
    },
    'draft-pick': function (save, d) {
      var t = team(save, d.teamId);
      return { category: 'draft-pick', importance: d.overall <= 5 ? 3 : 1, teamIds: [d.teamId], playerIds: [d.playerId],
        headline: 'The ' + t.fullName + ' select ' + d.name + ' ' + ordinal(d.overall) + ' overall.', body: '' };
    },
    'coaching': function (save, d) {
      var t = team(save, d.teamId);
      return { category: 'coaching', importance: 2, teamIds: [d.teamId], playerIds: [],
        headline: 'The ' + t.fullName + ' ' + (d.hired ? 'hire ' + d.name + ' as head coach.' : 'part ways with head coach ' + d.name + '.'), body: '' };
    },
    'gm-fired': function (save, d) {
      var t = team(save, d.teamId);
      return { category: 'gm-change', importance: 3, teamIds: [d.teamId], playerIds: [],
        headline: 'The ' + t.fullName + ' dismiss general manager ' + d.gmName + '.', body: '' };
    },
    'playoffs': function (save, d) {
      var t = team(save, d.teamId);
      return { category: 'playoffs', importance: 2, teamIds: [d.teamId], playerIds: [],
        headline: d.eliminated ? 'The ' + t.fullName + ' are eliminated from playoff contention.' : 'The ' + t.fullName + ' clinch a playoff berth.', body: '' };
    },
    'championship': function (save, d) {
      var t = team(save, d.teamId);
      return { category: 'championship', importance: 4, teamIds: d.opponentId ? [d.teamId, d.opponentId] : [d.teamId], playerIds: [], gameId: d.gameId || null,
        headline: 'The ' + t.fullName + ' win the ' + Season.label(d.seasonYear) + ' ' + save.league.name + ' championship.', body: d.body || '' };
    },
    // The season's All-Star host city (scripts/all-star.js assignHost), announced when the schedule is made
    'all-star-host': function (save, d) {
      var alt = (Number(d.year) + String(d.city).length) % 2;
      return { category: 'league', importance: 2, teamIds: d.teamId ? [d.teamId] : [], playerIds: [],
        headline: d.moved ? 'The ' + d.year + ' All-Star Weekend moves from ' + d.moved + ' to ' + d.city + '.'
          : alt ? 'The ' + d.year + ' All-Star festivities will take place in ' + d.city + '.' : d.city + ' has been selected to host the ' + d.year + ' All-Star Weekend.',
        body: 'The ' + save.league.name + '’s ' + d.year + ' All-Star Weekend will be held in ' + d.city + (d.arena ? ' at ' + d.arena : '') + (d.teamName ? ', home of the ' + d.teamName : '') + ', with the All-Star Game on ' + Season.formatDate(d.game, 'long') + '.' };
    },
    // All-Star selection and game (scripts/all-star.js): only from recorded votes, rosters and results
    'all-star-voting': function (save, d) {
      if (d.kind === 'open') return { category: 'league', importance: 2, teamIds: [], playerIds: [],
        headline: 'All-Star voting is officially underway.', body: 'Fans, players and media vote for the ' + d.year + ' All-Star starters; the coaches pick the reserves. Rosters are announced ' + Season.formatDate(d.announce, 'long') + '.' };
      var p = player(save, d.playerId);
      return { category: 'league', importance: 2, teamIds: p && p.teamId ? [p.teamId] : [], playerIds: [d.playerId],
        headline: pname(p) + ' leads ' + (d.pool ? 'the ' + d.pool : 'the league') + ' in All-Star fan voting.', body: 'The first returns of the ' + d.year + ' All-Star vote are in.' };
    },
    'all-star-selection': function (save, d) {
      function names(ids) { var l = (ids || []).map(function (id) { return pname(player(save, id)); }); return l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0] || ''; }
      if (d.kind === 'starters') return { category: 'league', importance: 3, teamIds: [], playerIds: d.ids.slice(),
        headline: 'Starters named for the ' + d.year + ' ' + d.team + ': ' + names(d.ids) + '.',
        body: d.captainId ? pname(player(save, d.captainId)) + ' captains the team.' : 'Chosen by the fan, player and media vote.' };
      if (d.kind === 'reserves') return { category: 'league', importance: 2, teamIds: [], playerIds: d.ids.slice(),
        headline: 'All-Star reserves named for the ' + d.team + ': ' + names(d.ids) + '.', body: 'Chosen by the league’s head coaches.' };
      if (d.kind === 'coaches') return { category: 'league', importance: 1, teamIds: d.coaches.map(function (c) { return c.teamId; }), playerIds: [],
        headline: d.coaches.map(function (c) { return c.name; }).join(' and ') + (d.coaches.length > 1 ? ' will coach the ' : ' will coach in the ') + d.year + ' All-Star Game.',
        body: d.coaches.map(function (c) { return c.name + ' (' + (team(save, c.teamId) || {}).fullName + '): ' + c.team; }).join(' · ') };
      var p = player(save, d.playerId);
      return { category: 'award', importance: 1, teamIds: p && p.teamId ? [p.teamId] : [], playerIds: [d.playerId],
        headline: pname(p) + ' earns ' + (typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js')).fill('{his}', p) + ' first career All-Star selection.',   // eslint-disable-line no-undef
        body: d.replacement ? 'Named as an injury replacement for the ' + d.year + ' All-Star Game.' : '' };
    },
    'all-star-replacement': function (save, d) {
      var P = typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js');   // eslint-disable-line no-undef
      var p = player(save, d.playerId), r = d.replacementId ? player(save, d.replacementId) : null;
      var why = d.reason === 'injury' ? 'due to injury' : 'and has withdrawn';
      if (d.removed) return { category: 'league', importance: 2, teamIds: [p && p.teamId, r && r.teamId].filter(Boolean), playerIds: [d.playerId].concat(d.replacementId ? [d.replacementId] : []),
        headline: pname(p) + ' will not play in the ' + d.year + ' All-Star Game.' + (r ? ' ' + pname(r) + ' has been named to the ' + d.team + ' in ' + P.fill('{his}', p) + ' place.' : ''), body: '' };
      return { category: 'injury', importance: 2, teamIds: [p && p.teamId, r && r.teamId].filter(Boolean), playerIds: [d.playerId].concat(d.replacementId ? [d.replacementId] : []),
        headline: pname(p) + ' will miss the All-Star Game ' + why + '.' + (r ? ' ' + pname(r) + ' has been named as ' + P.fill('{his}', p) + ' replacement.' : ''),
        body: P.fill('{He} remain{s} a ' + d.year + ' All-Star.', p) + (d.promotedId ? ' ' + pname(player(save, d.promotedId)) + ' moves into the starting lineup for the ' + d.team + '.' : '') };
    },
    'all-star-addition': function (save, d) {
      var p = player(save, d.playerId);
      return { category: 'league', importance: 2, teamIds: p && p.teamId ? [p.teamId] : [], playerIds: [d.playerId],
        headline: pname(p) + ' has been added to the ' + d.team + ' for the ' + d.year + ' All-Star Game.', body: '' };
    },
    'all-star-game': function (save, d) {
      var single = /^Team /.test(d.winner);
      return { category: 'league', importance: 3, teamIds: [], playerIds: [],
        headline: (single ? d.winner + ' defeats ' + d.loser : 'The ' + d.winner + ' defeat the ' + d.loser) + ' ' + d.score[0] + '–' + d.score[1] + '.',
        body: 'The ' + d.year + ' All-Star Game.' };
    },
    'all-star-mvp': function (save, d) {
      var p = player(save, d.playerId);
      return { category: 'award', importance: 3, teamIds: p && p.teamId ? [p.teamId] : [], playerIds: [d.playerId],
        headline: pname(p) + ' has been named the ' + d.year + ' All-Star Game MVP after recording ' + d.pts + ' points, ' + d.reb + ' rebounds and ' + d.ast + ' assists.', body: '' };
    },
    // All-Star competitions (scripts/all-star.js): fields announced with the rosters, changes on competition day, winners
    'all-star-field': function (save, d) {
      var W = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
      if (d.kind === 'withdraw') {
        var p = player(save, d.playerId), r = d.replacementId ? player(save, d.replacementId) : null;
        return { category: 'league', importance: 1, teamIds: [p && p.teamId, r && r.teamId].filter(Boolean), playerIds: [d.playerId].concat(d.replacementId ? [d.replacementId] : []),
          headline: pname(p) + ' is unable to compete in the ' + d.name + '.' + (r ? ' ' + pname(r) + ' takes ' + (typeof HDPersonnel !== 'undefined' ? HDPersonnel : require('./personnel.js')).fill('{his}', p) + ' place.' : ''), body: '' };   // eslint-disable-line no-undef
      }
      if (d.kind === 'cancelled') return { category: 'league', importance: 1, teamIds: [], playerIds: [], headline: 'There will be no ' + d.year + ' ' + d.name + '.', body: d.note || '' };
      var n = d.ids.length, names = d.ids.map(function (id) { return pname(player(save, id)); });
      return { category: 'league', importance: 2, teamIds: [], playerIds: d.ids.slice(),
        headline: (W[n] || String(n)) + ' players have been selected to participate in the ' + d.year + ' ' + d.name + '.',
        body: names.join(', ') + '.' + (d.note ? ' ' + d.note : '') };
    },
    'all-star-contest': function (save, d) {
      var p = player(save, d.playerId);
      var tail = d.key === 'skills' && d.value != null ? ' with a final time of ' + d.value.toFixed(1) + ' seconds' : d.key === 'three' && d.value != null ? ' with ' + d.value + (d.max ? '/' + d.max : '') + ' in the final' : d.key === 'dunk' && d.value != null ? ', scoring ' + d.value + '/100 in the final' : '';
      return { category: 'award', importance: 3, teamIds: p && p.teamId ? [p.teamId] : [], playerIds: [d.playerId],
        headline: pname(p) + ' wins the ' + (d.key === 'skills' ? '' : d.year + ' ') + d.name + tail + '.', body: '' };
    },
    'award': function (save, d) {
      var p = player(save, d.playerId);
      return { category: 'award', importance: 3, teamIds: [p.teamId], playerIds: [d.playerId],
        headline: pname(p) + ' is named ' + d.award + '.', body: '' };
    },
    // Season awards (scripts/awards.js composes the headline: player, coach or front office)
    // Contract notices for the user's team (scripts/free-agency.js processShortTerm): 10-day
    // deals ending, second 10-day eligibility, the 10-day limit, guarantee dates, hardship
    'contract-notice': function (save, d) {
      return { category: 'signing', importance: 1, teamIds: d.teamId ? [d.teamId] : [], playerIds: d.playerId ? [d.playerId] : [], headline: d.headline, body: '' };
    },
    'season-award': function (save, d) {
      return { category: 'award', importance: d.importance || 3, teamIds: d.teamId ? [d.teamId] : [], playerIds: d.playerIds || (d.playerId ? [d.playerId] : []), headline: d.headline, body: d.body || '' };
    },
    // A weekly or monthly honor (scripts/honors.js): written from the stored honor's real stats, no quotes
    'honor': function (save, d) {
      var h = d.honor, st = h.stats;
      var award = { POTW: 'Player of the Week', POTM: 'Player of the Month', ROTM: 'Rookie of the Month' }[h.type] || h.type, conf = h.conferenceName ? h.conferenceName + ' ' : '';
      function f1(v) { return v == null ? '—' : v.toFixed(1); }
      function pct(v) { return v == null ? '—' : (v * 100).toFixed(1) + '%'; }
      var body = h.playerName + ' (' + (h.teamName || h.teamAbbr || '—') + ') averaged ' + f1(st.pts) + ' points, ' + f1(st.reb) + ' rebounds and ' + f1(st.ast) + ' assists on ' +
        pct(st.ts) + ' true shooting in ' + st.gp + ' game' + (st.gp === 1 ? '' : 's') + ' (' + h.label + '). ' + (st.w + st.l ? 'The team went ' + st.w + '-' + st.l + ' in that stretch.' : '');
      var details = ['Award: ' + conf + award, 'Period: ' + h.label + ' (' + Season.formatDate(h.start, 'medium') + ' – ' + Season.formatDate(h.end, 'medium') + ')',
        'Averages: ' + f1(st.pts) + ' PTS, ' + f1(st.reb) + ' REB, ' + f1(st.ast) + ' AST, ' + f1(st.stl) + ' STL, ' + f1(st.blk) + ' BLK in ' + f1(st.mpg) + ' MPG',
        'Shooting: ' + pct(st.fgPct) + ' FG, ' + pct(st.tpPct) + ' 3P, ' + pct(st.ts) + ' TS', 'Team record in the period: ' + st.w + '-' + st.l];
      (h.notable || []).forEach(function (g) {
        details.push('Notable: ' + g.pts + ' PTS, ' + g.reb + ' REB, ' + g.ast + ' AST (' + g.fg + '-' + g.fga + ' FG) ' + (g.home ? 'vs ' : 'at ') + g.opp + ', ' + Season.formatDate(g.date, 'medium') + (g.win ? ' (W)' : ' (L)'));
      });
      return { category: 'award', importance: d.ticker === false ? 1 : 2, teamIds: h.teamId ? [h.teamId] : [], playerIds: [h.playerId], honorId: h.id, ticker: d.ticker !== false,
        headline: h.playerName + ' named ' + conf + award + '.', body: body, details: details };
    },
    'retirement': function (save, d) {
      var p = player(save, d.playerId);
      return { category: 'retirement', importance: 2, teamIds: [p.teamId], playerIds: [d.playerId],
        headline: pname(p) + ' announces retirement after ' + d.seasons + ' seasons.', body: '' };
    },
    'milestone': function (save, d) {
      var p = player(save, d.playerId);
      return { category: 'milestone', importance: 2, teamIds: [p.teamId], playerIds: [d.playerId],
        headline: pname(p) + ' reaches ' + d.milestone + '.', body: '' };
    },
    'record': function (save, d) {
      return { category: 'record', importance: 3, teamIds: d.teamIds || [], playerIds: d.playerIds || [],
        headline: d.text, body: '' };
    },
    // A story written by scripts/news-events.js from a gameplay record (text already composed)
    'story': function (save, d) {
      return { category: d.category, importance: d.importance || 2, teamIds: d.teamIds || [], playerIds: d.playerIds || [],
        headline: d.headline, body: d.body || '', details: d.details, gameId: d.gameId, txId: d.txId, awardId: d.awardId, ticker: d.ticker };
    }
  };

  /* --- store --------------------------------------------------------------- */

  function ensure(save) {
    if (!save.news || !Array.isArray(save.news.items)) save.news = { items: [] };
    return save.news;
  }

  // In-memory index of published event keys (never saved; rebuilt when the list changes size)
  var INDEX = typeof WeakMap === 'function' ? new WeakMap() : null;
  function keysOf(store) {
    var ix = INDEX && INDEX.get(store);
    if (!ix || ix.items !== store.items || ix.n !== store.items.length) {
      ix = { items: store.items, n: store.items.length, keys: {} };
      store.items.forEach(function (n) { ix.keys[n.eventKey] = true; });
      if (INDEX) INDEX.set(store, ix);
    }
    return ix;
  }

  function newsId(dynastyId, eventKey) { return 'news-' + R.hash(dynastyId + '|' + eventKey).toString(36); }

  /**
   * Publish one event. Returns the new item, or null when the event was
   * already published (same key) or has no template.
   * @param event { type, key, data, date? }
   */
  function record(save, event) {
    var store = ensure(save);
    var key = event.type + ':' + event.key;
    var ix = keysOf(store);
    if (ix.keys[key]) return null;
    var tpl = TEMPLATES[event.type];
    if (!tpl) return null;
    var out = tpl(save, event.data || {});
    if (!out || !out.headline || !CATEGORIES[out.category]) return null;
    var lead = out.teamIds && out.teamIds[0] ? team(save, out.teamIds[0]) : null;
    var item = {
      id: newsId(save.id, key),
      eventKey: key,
      dynastyId: save.id,
      headline: out.headline,
      body: out.body || '',
      category: out.category,
      date: event.date || save.calendar.currentDate,
      seasonYear: event.seasonYear != null ? event.seasonYear : save.calendar.seasonYear,
      teamIds: out.teamIds || [],
      playerIds: out.playerIds || [],
      importance: event.importance || out.importance || 1,
      feed: FEED_OF[out.category] || null,
      eventId: key
    };
    ['gameId', 'txId', 'awardId', 'honorId'].forEach(function (k) { if (out[k] || event[k]) item[k] = out[k] || event[k]; });
    if (out.ticker === false) item.ticker = false;                // shown in the feed, not the ticker
    if (out.details && out.details.length) item.details = out.details.slice(0, 12);
    if (lead) { item.teamName = lead.fullName; if (lead.logo) item.teamLogo = lead.logo; }
    store.items.push(item);
    ix.keys[key] = true; ix.n = store.items.length;
    if (store.items.length > MAX_ITEMS) prune(store);
    return item;
  }

  /**
   * Rewrites a published item from its template with new data (Commissioner Mode corrects an
   * announcement: the story reads as the league's own, its id, date and place in the feed stay).
   * -> the item, or null when it was never published (or has been pruned)
   */
  function revise(save, event) {
    var store = ensure(save), key = event.type + ':' + event.key;
    var item = store.items.filter(function (n) { return n.eventKey === key; })[0];
    var tpl = TEMPLATES[event.type], out = item && tpl ? tpl(save, event.data || {}) : null;
    if (!out || !out.headline) return null;
    item.headline = out.headline; item.body = out.body || '';
    item.teamIds = out.teamIds || []; item.playerIds = out.playerIds || [];
    var lead = item.teamIds[0] ? team(save, item.teamIds[0]) : null;
    if (lead) { item.teamName = lead.fullName; if (lead.logo) item.teamLogo = lead.logo; else delete item.teamLogo; } else { delete item.teamName; delete item.teamLogo; }
    return item;
  }

  /** Takes a published item out of the feed (a Commissioner Mode correction). -> true when one was removed */
  function remove(save, type, key) {
    var store = ensure(save), k = type + ':' + key, n = store.items.length;
    store.items = store.items.filter(function (x) { return x.eventKey !== k; });
    return store.items.length !== n;
  }

  // Oldest seasons' minor updates first, then their standard news; never major or breaking
  function prune(store) {
    [1, 2].some(function (level) {
      var over = store.items.length - MAX_ITEMS;
      if (over <= 0) return true;
      var drop = store.items.map(function (n, i) { return { n: n, i: i }; }).filter(function (x) { return x.n.importance <= level; })
        .sort(function (a, b) { return a.n.seasonYear - b.n.seasonYear || a.i - b.i; }).slice(0, over);
      var gone = {};
      drop.forEach(function (x) { gone[x.i] = true; });
      store.items = store.items.filter(function (n, i) { return !gone[i]; });
      return false;
    });
    if (store.items.length > MAX_ITEMS) store.items.splice(0, store.items.length - MAX_ITEMS);
  }
  function has(save, type, key) {
    return !!(save.news && Array.isArray(save.news.items) && keysOf(save.news).keys[type + ':' + key]);
  }
  function feedOf(item) { return item.feed || FEED_OF[item.category] || null; }

  /**
   * Events that happened when the league was founded, read from the save
   * itself (league, GM hire, owner's goals, expansion teams, relocations).
   * Safe to run more than once: each event is published only once.
   */
  function addFoundingNews(save) {
    var date = Season.phaseStartDate(save.calendar.startYear, 'preseason');
    var at = { date: date, seasonYear: save.calendar.startYear };
    function rec(type, key, data) { return record(save, { type: type, key: key, data: data, date: at.date, seasonYear: at.seasonYear }); }
    // Published least to most important, so newest-first lists lead with the league
    var expansion = {};
    F.EXPANSION.forEach(function (f) { expansion[f.id] = true; });
    save.teams.forEach(function (t) {
      var catalog = F.byId(t.franchiseId);
      if (expansion[t.franchiseId] || !catalog) rec('franchise-expansion', t.id, { teamId: t.id });
      else if (catalog.city !== t.city) rec('franchise-relocation', t.id + ':' + t.city, { teamId: t.id, fromCity: catalog.city });
    });
    var owner = (save.owners || []).filter(function (o) { return o.teamId === save.userTeamId; })[0];
    var goals = owner && owner.expectations && owner.expectations.season ? owner.expectations.season.map(function (g) { return g.text; }) : [];
    if (owner && goals.length) rec('ownership-statement', save.userTeamId + ':' + save.calendar.startYear, { teamId: save.userTeamId, ownerName: owner.name, goal: goals[0], goals: goals });
    var user = team(save, save.userTeamId);
    if (user && save.gm) rec('gm-hired', save.userTeamId + ':' + save.gm.name, { teamId: save.userTeamId, gmName: save.gm.name });
    rec('league-founded', save.calendar.startYear, {});
    return save;
  }

  /* --- reading -------------------------------------------------------------- */

  // Newest first: by date, then most recently published
  function latest(save, limit) {
    var items = save && save.news && Array.isArray(save.news.items) ? save.news.items.slice() : [];
    var order = {};
    items.forEach(function (n, i) { order[n.id] = i; });
    items.sort(function (a, b) {
      return Season.compareDates(b.date, a.date) || (order[b.id] - order[a.id]);
    });
    return items.filter(function (n) { return n.dynastyId === save.id; }).slice(0, limit || items.length);
  }

  /**
   * The News Feed's list: newest first, filtered.
   * q: { view: 'league'|'mine', feed: FEEDS key|null, seasonYear: number|null, search: text }
   */
  function query(save, q) {
    q = q || {};
    var words = String(q.search || '').toLowerCase().split(/\s+/).filter(Boolean);
    return latest(save).filter(function (n) {
      if (q.seasonYear != null && n.seasonYear !== q.seasonYear) return false;
      if (q.view === 'mine' && n.teamIds.indexOf(save.userTeamId) === -1) return false;
      if (q.feed && feedOf(n) !== q.feed) return false;
      if (words.length) {
        var text = (n.headline + ' ' + n.body + ' ' + (n.details || []).join(' ') + ' ' + (n.teamName || '')).toLowerCase();
        if (!words.every(function (w) { return text.indexOf(w) !== -1; })) return false;
      }
      return true;
    });
  }
  function seasons(save) {
    var seen = {};
    ((save.news && save.news.items) || []).forEach(function (n) { if (n.dynastyId === save.id) seen[n.seasonYear] = true; });
    return Object.keys(seen).map(Number).sort(function (a, b) { return b - a; });
  }
  /**
   * Ticker headlines: the last two weeks' significant stories first (breaking, major,
   * standard; newest first within a level), then recent minor updates. A story is only
   * flagged breaking while it is at most 3 days old. -> [{ id, headline, breaking }]
   */
  function tickerItems(save, limit) {
    limit = limit || 15;
    var today = save.calendar.currentDate, all = latest(save).filter(function (n) { return n.ticker !== false; });
    function age(n) { return Season.daysBetween(n.date, today); }
    var recent = all.filter(function (n) { return age(n) <= 14; });
    var big = recent.filter(function (n) { return n.importance >= 2; }).sort(function (a, b) {
      return (b.importance >= 3 ? b.importance : 2) - (a.importance >= 3 ? a.importance : 2) || Season.compareDates(b.date, a.date);
    });
    var rest = all.filter(function (n) { return big.indexOf(n) === -1; });
    return big.concat(rest).slice(0, limit).map(function (n) {
      return { id: n.id, headline: n.headline, breaking: n.importance === 4 && age(n) <= 3 };
    });
  }

  // After a save is stored under a new id ("import as a separate dynasty")
  function rebind(save) {
    if (!save.news || !Array.isArray(save.news.items)) return save;
    save.news.items.forEach(function (n) { n.dynastyId = save.id; n.id = newsId(save.id, n.eventKey); });
    return save;
  }

  function isValid(save) {
    var n = save.news;
    if (n === undefined) return true;
    if (!n || !Array.isArray(n.items) || n.items.length > MAX_ITEMS) return false;
    var ids = {}, keys = {};
    return n.items.every(function (it) {
      var ok = it && typeof it.id === 'string' && !ids[it.id] && typeof it.eventKey === 'string' && !keys[it.eventKey] &&
        it.dynastyId === save.id && typeof it.headline === 'string' && it.headline.length > 0 && it.headline.length <= 300 &&
        typeof it.body === 'string' && it.body.length <= 4000 && Object.prototype.hasOwnProperty.call(CATEGORIES, it.category) &&
        Season.isValidDate(it.date) && Number.isInteger(it.seasonYear) && Array.isArray(it.teamIds) && Array.isArray(it.playerIds) &&
        [1, 2, 3, 4].indexOf(it.importance) !== -1 && (it.details === undefined || Array.isArray(it.details));
      if (ok) { ids[it.id] = true; keys[it.eventKey] = true; }
      return ok;
    });
  }

  return {
    CATEGORIES: CATEGORIES,
    FEEDS: FEEDS,
    FEED_OF: FEED_OF,
    IMPORTANCE: IMPORTANCE,
    TEMPLATES: TEMPLATES,
    has: has,
    feedOf: feedOf,
    query: query,
    seasons: seasons,
    tickerItems: tickerItems,
    AMBIENT: AMBIENT,
    MAX_ITEMS: MAX_ITEMS,
    record: record, revise: revise, remove: remove,
    addFoundingNews: addFoundingNews,
    latest: latest,
    rebind: rebind,
    isValid: isValid
  };
});
