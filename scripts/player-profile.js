/* ==========================================================================
   HOOPS DYNASTY — player profile (dialog)
   Opened from any player name in the game (roster, lineup...). Reads only
   from the active dynasty save; for a past season it reads that season's
   archived roster snapshot.

   Sections are a registry so stats, contract, game log... can be added
   later without touching the shell. Today: Bio and Ratings (attributes,
   colored with scripts/ratings.js).

   HDPlayerProfile.init({ dialog }) -> { open(save, playerId, opts), close() }
   opts: { seasonYear, returnFocus }
   ========================================================================== */
(function () {
  'use strict';

  var dom = window.HDDom;
  var el = dom.el;

  function D() { return window.HDDynasty; }

  // Game dates of any supported year (scripts/season.js)
  function dateLabel(iso) { return window.HDSeason.formatDate(iso, 'long'); }
  function ageOn(birthIso, onIso) { return window.HDSeason.ageOn(birthIso, onIso); }

  function heightLabel(inches) {
    return window.HDRoster.heightLabel(inches) + ' (' + (inches * 2.54 / 100).toFixed(2) + ' m)';
  }

  function weightLabel(lb) {
    return lb + ' lb (' + Math.round(lb * 0.45359237) + ' kg)';
  }

  /* --- Sections ----------------------------------------------------------- */

  function bioSection(ctx) {
    var p = ctx.player, save = ctx.save;
    var Bio = window.HDPlayerBio;
    var Career = window.HDPlayerCareer;

    var age = ctx.current ? ageOn(p.birthDate, save.calendar.currentDate) : p.age;
    // a retired player: today's age and the retirement age; seasons and career span from the archive
    var arch = p.retired && window.HDRetiredPlayers ? window.HDRetiredPlayers.row(save, p) : null;

    var relatives, Fam = window.HDFamily;
    // in-league ties kept by id are listed in the Family section (scripts/family.js); fictional relatives stay here
    var famIds = {};
    if (Fam && save.family) Fam.members(save, p.id).forEach(function (m) { famIds[m.id] = true; });
    var rel = (p.relatives || []).filter(function (r) { return !(r.playerId && famIds[r.playerId]); });
    if (!rel.length) {
      relatives = el('span', { class: 'pp-none', text: Object.keys(famIds).length ? 'See Family' : 'None' });
    } else {
      relatives = el('ul', { class: 'pp-relatives' }, rel.map(function (r) {
        var other = r.playerId ? ctx.findPlayer(r.playerId) : null;
        var otherTeam = other ? ctx.teamById[other.teamId] : null;
        var name = other
          ? el('button', { class: 'pp-link', type: 'button', 'data-player-id': other.id, text: r.name })
          : r.coachId && window.HDCoaches && window.HDCoaches.get(save, r.coachId)
            ? el('button', { class: 'pp-link', type: 'button', 'data-coach-id': r.coachId, text: r.name })
            : el('span', { text: r.name });
        return el('li', null, [
          el('span', { text: r.relation + ' of ' }), name,
          r.note ? el('span', { class: 'pp-muted', text: ' (' + r.note + ')' }) : null,
          otherTeam ? el('span', { class: 'pp-muted', text: ' · ' + otherTeam.fullName }) : null
        ]);
      }));
    }

    var debut;
    if (p.debut) {
      debut = el('span', null, [
        el('time', { datetime: p.debut.date, text: dateLabel(p.debut.date) }),
        el('span', { class: 'pp-muted', text: ' · ' + p.debut.teamName + ' vs. ' + p.debut.opponentName })
      ]);
    } else {
      debut = el('span', null, [
        el('span', { text: 'Has not debuted' }),
        el('span', { class: 'pp-muted', text: ' · expected when the regular season begins' })
      ]);
    }

    var rows = [
      ['Position', window.HDRoster.POSITION_NAMES[p.position] + ' (' + p.position + ')'],
      p.archetype ? ['Archetype', window.HDPlayerRatings.archetypeLabel(p.archetype) +
        (p.archetypeSecondary ? ' / ' + window.HDPlayerRatings.archetypeLabel(p.archetypeSecondary) : '')] : null,
      ['Height', heightLabel(p.heightIn)],
      ['Weight', weightLabel(p.weightLb)],
      ['Born', el('time', { datetime: p.birthDate, text: dateLabel(p.birthDate) })],
      ['Age', arch && arch.age != null ? age + ' (retired at ' + arch.age + ')' : String(age)],
      ['Birthplace', window.HDPlayerIdentity.birthplaceLabel(p)],
      ['Nationality', el('span', { class: 'pp-nationality' }, [
        el('span', { class: 'pp-country' }, [
          el('span', { class: 'hd-flag', html: window.HDFlags.svg(p.nationality) }),
          el('span', { text: Bio.countryName(p.nationality) })
        ]),
        p.secondaryNationality ? el('span', { class: 'pp-country pp-secondary' }, [
          el('span', { class: 'pp-muted', text: 'also' }),
          el('span', { class: 'hd-flag', html: window.HDFlags.svg(p.secondaryNationality) }),
          el('span', { text: Bio.countryName(p.secondaryNationality) })
        ]) : null
      ])],
      ['Relatives', relatives],
      ['College', p.college ? p.college : el('span', { class: 'pp-none', 'aria-label': 'No college', text: '—' })],
      ['Development', window.HDPlayerIdentity.pathwayLabel(p)],
      ['Draft', Career.draftLabel(p.draft, save.league.name)],
      ['Debut', debut],
      arch ? ['Career', arch.seasons + (arch.seasons === 1 ? ' professional season' : ' professional seasons') +
        (arch.debutSeason != null ? ' · ' + window.HDSeason.label(arch.debutSeason) + ' to ' + (arch.finalSeason != null ? window.HDSeason.label(arch.finalSeason) : '—') : '')]
        : ['Experience', p.experience === 0 ? 'Rookie' : p.experience + (p.experience === 1 ? ' season' : ' seasons')]
    ];

    return el('section', { class: 'pp-section', 'aria-labelledby': 'pp-bio-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'pp-bio-title', text: 'Bio' }),
      el('dl', { class: 'pp-bio' }, rows.filter(Boolean).map(function (r) {
        return el('div', { class: 'pp-row' }, [
          el('dt', { text: r[0] }),
          el('dd', null, [typeof r[1] === 'string' ? document.createTextNode(r[1]) : r[1]])
        ]);
      }))
    ]);
  }

  function ratingsSection(ctx) {
    var p = ctx.player;
    var A = window.HDPlayerAttributes;
    var Rt = window.HDRatings;
    var section = el('section', { class: 'pp-section pp-ratings', 'aria-labelledby': 'pp-ratings-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'pp-ratings-title', text: 'Ratings' })
    ]);
    // Attributes / Tendencies toggle (remembered)
    var TD = window.HDTendencies;
    if (TD && p.tendencies) {
      var view = readRatingsView();
      var toggle = el('div', { class: 'hd-segmented pp-view-toggle', role: 'radiogroup', 'aria-label': 'Ratings view' }, [['attributes', 'Attributes'], ['tendencies', 'Tendencies']].map(function (v) {
        return el('label', null, [el('input', { type: 'radio', name: 'pp-ratings-view', value: v[0], checked: view === v[0], 'data-ratings-view': v[0] }), el('span', { text: v[1] })]);
      }));
      section.appendChild(toggle);
      var holder = el('div', { class: 'pp-ratings-body' });
      section.appendChild(holder);
      var draw = function () {
        holder.textContent = '';
        holder.appendChild(view === 'tendencies' ? tendenciesView(p) : attributesView(ctx));
      };
      toggle.addEventListener('change', function (e) {
        view = e.target.value; writeRatingsView(view); draw();
      });
      draw();
      return section;
    }
    section.appendChild(attributesView(ctx));
    return section;
  }

  var VIEW_KEY = 'hoopsDynasty.ratingsView';
  function readRatingsView() { try { return window.localStorage.getItem(VIEW_KEY) === 'tendencies' ? 'tendencies' : 'attributes'; } catch (e) { return 'attributes'; } }
  function writeRatingsView(v) { try { window.localStorage.setItem(VIEW_KEY, v); } catch (e) { /* not stored */ } }

  // Tendencies: how often, not how well — neutral bars, no rating colors
  function tendenciesView(p) {
    var TD = window.HDTendencies;
    var grid = el('div', { class: 'pp-attr-groups pp-tendencies' });
    TD.GROUPS.forEach(function (g) {
      grid.appendChild(el('div', { class: 'pp-attr-group', role: 'group', 'aria-labelledby': 'pp-td-' + g.id }, [
        el('h4', { class: 'pp-attr-group-title', id: 'pp-td-' + g.id, text: g.label }),
        el('ul', { class: 'pp-attrs' }, TD.TENDENCIES.filter(function (x) { return x.group === g.id; }).map(function (x) {
          var v = p.tendencies[x.key];
          return el('li', { class: 'pp-attr pp-tend' + (x.ends ? ' is-two' : ''), title: x.desc, 'data-tendency': x.key }, [
            el('span', { class: 'pp-attr-name' }, [document.createTextNode(x.label), el('span', { class: 'pp-tend-label', text: TD.label(x.key, v) })]),
            el('span', { class: 'pp-attr-bar pp-tend-bar', 'aria-hidden': 'true' }, [
              x.ends ? el('span', { class: 'pp-tend-mid' }) : null,
              el('span', { class: 'pp-attr-fill pp-tend-fill', style: { width: v + '%' } })
            ]),
            el('strong', { class: 'pp-attr-value pp-tend-value', 'aria-label': x.label + ': ' + v + ' of 100 — ' + TD.label(x.key, v), text: String(v) })
          ]);
        }))
      ]));
    });
    return el('div', null, [grid, el('p', { class: 'cs-legend', text: 'Tendencies are how often a player chooses each action in games (0–100), not how well they do it.' })]);
  }

  function attributesView(ctx) {
    var p = ctx.player;
    var A = window.HDPlayerAttributes;
    var Rt = window.HDRatings;
    if (!p.attributes) return el('p', { class: 'pp-none', text: 'Ratings aren’t available for this player.' });
    var grid = el('div', { class: 'pp-attr-groups' });
    // Fatigue: temporary effective ratings (scripts/energy.js) — base ratings never change
    var En = window.HDEnergy, fx = ctx.current && En && p.condition ? En.effectiveAttributes(p) : null;
    var tired = fx && Object.keys(fx).some(function (k) { return fx[k].delta < 0; });
    A.GROUPS.forEach(function (g) {
      var attrs = A.ATTRIBUTES.filter(function (a) { return a.group === g.id; });
      grid.appendChild(el('div', { class: 'pp-attr-group', role: 'group', 'aria-labelledby': 'pp-attr-' + g.id }, [
        el('h4', { class: 'pp-attr-group-title', id: 'pp-attr-' + g.id, text: g.label }),
        el('ul', { class: 'pp-attrs' }, attrs.map(function (a) {
          var v = p.attributes[a.key];
          var valid = Rt.tier(v) !== null;
          var dl = tired && fx[a.key] ? fx[a.key].delta : 0;
          return el('li', { class: 'pp-attr', title: dl ? a.label + ': ' + v + ' (' + dl + ' from fatigue: effective ' + fx[a.key].effective + ')' : null }, [
            el('span', { class: 'pp-attr-name' }, [document.createTextNode(a.label),
              dl ? el('span', { class: 'pp-fatigue', 'aria-label': dl + ' from fatigue', text: ' (' + dl + ')' }) : null]),
            el('span', { class: 'pp-attr-bar', 'aria-hidden': 'true' }, [
              el('span', { class: 'pp-attr-fill ' + Rt.className(v), style: { width: (valid ? v : 0) + '%' } })
            ]),
            Rt.el(v, { className: 'pp-attr-value', tag: 'strong' })
          ]);
        }))
      ]));
    });
    if (tired) {
      var e = Math.round(En.energyOf(p));
      grid.insertBefore(el('p', { class: 'pp-fatigue-note' }, [
        el('strong', { text: 'Energy ' + e + ' · ' + En.tier(e).label + '. ' }),
        document.createTextNode('Numbers in parentheses are temporary fatigue effects on game performance; they fade with rest. IQ, stamina, durability, potential and overall are never affected.')
      ]), grid.firstChild);
    }
    // Mental attributes (on-court IQ): multipliers on the skills above
    var PM = window.HDPlayerMental;
    if (PM && p.mental) {
      var eff = ctx.current ? PM.effectiveMental(ctx.save, p) : null;
      grid.appendChild(el('div', { class: 'pp-attr-group pp-mental', role: 'group', 'aria-labelledby': 'pp-attr-mental' }, [
        el('h4', { class: 'pp-attr-group-title', id: 'pp-attr-mental', text: 'Mental' }),
        el('ul', { class: 'pp-attrs' }, PM.MENTAL.map(function (m) {
          var v = p.mental[m.key];
          var boosted = eff && eff[m.key] > v;
          return el('li', { class: 'pp-attr', title: m.summary }, [
            el('span', { class: 'pp-attr-name' }, [
              document.createTextNode(m.label),
              boosted ? el('span', { class: 'pp-boost', title: 'Leadership boost from ' + window.HDPlayerIdentity.fullName(eff.leader), text: ' +' + (eff[m.key] - v) }) : null
            ]),
            el('span', { class: 'pp-attr-bar', 'aria-hidden': 'true' }, [
              el('span', { class: 'pp-attr-fill ' + Rt.className(v), style: { width: v + '%' } })
            ]),
            Rt.el(v, { className: 'pp-attr-value', tag: 'strong' })
          ]);
        })),
        eff && eff.boost ? el('p', { class: 'pp-boost-note', text: 'Playing with ' + window.HDPlayerIdentity.fullName(eff.leader) + ' adds +' + eff.boost + ' to IQ and composure.' }) : null
      ]));
    }
    return grid;
  }

  function personalitySection(ctx) {
    var p = ctx.player, PM = window.HDPlayerMental;
    if (!PM || !p.traits) return null;
    var t = p.traits;
    var fa = PM.freeAgencyDemand(t, {});
    var prog = PM.progressionModifiers(t);
    var aura = ctx.current ? PM.leadershipAura(ctx.save, p.teamId) : null;
    var isLeader = aura && aura.leader && aura.leader.id === p.id;
    function row(key, effect) {
      var v = t[key], tr = PM.TRAITS.filter(function (x) { return x.key === key; })[0];
      var twoEnded = !!tr.low;
      return el('li', { class: 'pt-row' }, [
        el('div', { class: 'pt-head' }, [
          el('span', { class: 'pt-label', text: tr.label }),
          el('span', { class: 'pt-desc', text: PM.traitLabel(key, v) + ' · ' + v })
        ]),
        el('div', { class: 'pt-scale' + (twoEnded ? ' is-two' : ''), role: 'img', 'aria-label': tr.label + ' ' + v + ' of 100' }, [
          twoEnded ? el('span', { class: 'pt-end', text: tr.low }) : null,
          el('span', { class: 'pt-track' }, [el('span', { class: 'pt-fill', style: { width: v + '%' } }), el('span', { class: 'pt-dot', style: { left: v + '%' } })]),
          twoEnded ? el('span', { class: 'pt-end', text: tr.high }) : null
        ]),
        el('p', { class: 'pt-effect', text: effect })
      ]);
    }
    var streakNote = t.volatility >= 65 ? 'Losing streaks hit hard; may demand a trade or cause friction in the locker room.'
      : t.volatility >= 35 ? 'Feels losing streaks but keeps it together.' : 'Stays level through losing streaks.';
    return el('section', { class: 'pp-section pp-personality', 'aria-labelledby': 'pp-personality-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'pp-personality-title', text: 'Personality' }),
      el('ul', { class: 'pt-list' }, [
        row('loyalty', fa.summary),
        row('workEthic', 'Offseason training ×' + prog.trainingPoints.toFixed(2) + (prog.peakExtensionYears > 0 ? '; holds the physical peak ~' + prog.peakExtensionYears + ' yr longer.' : prog.peakExtensionYears < 0 ? '; physical decline starts ~' + Math.abs(prog.peakExtensionYears) + ' yr earlier.' : '.')),
        row('volatility', streakNote),
        row('leadership', isLeader && aura.boost ? 'The team’s leading voice: young teammates get +' + aura.boost + ' IQ and composure.' : t.leadership >= 70 ? 'A respected voice in the locker room.' : 'Leads by example at most.')
      ])
    ]);
  }

  // Future: game log...
  function moraleSection(ctx) {
    if (!ctx.current || !window.HDMorale || !ctx.save.morale || !ctx.player.teamId || ctx.player.retired) return null;   // morale is about now, on a team
    return window.HDMoraleUI.profileSection(ctx.save, ctx.player);
  }

  // "Out · right ankle sprain · day-to-day" under the name (current season)
  function injuryLine(save, player, current) {
    var I = window.HDInjuries, st = current && I && !player.retired ? I.status(save, player) : null;
    if (!st) return null;
    var back = window.HDSeason && window.HDSeason.formatDate ? window.HDSeason.formatDate(st.returnDate) : st.returnDate;
    return el('p', { class: 'pp-injury' }, [
      el('span', { class: 'hd-inj-tag' + (st.dayToDay ? ' is-dtd' : ''), text: st.dayToDay ? 'DTD' : 'OUT' }),
      el('span', { text: I.name(st.code, st.side).replace(/^./, function (c) { return c.toUpperCase(); }) + ' · ' + st.label + (st.seasonEnding ? '' : ' · expected back ' + back) })
    ]);
  }
  // An active league suspension under the name (scripts/suspensions.js)
  function suspensionLine(save, player, current) {
    var S = window.HDSuspensions, x = current && S && save.suspensions && !player.retired ? S.active(save, player.id) : null;
    if (!x) return null;
    return el('p', { class: 'pp-injury' }, [
      el('span', { class: 'hd-inj-tag is-susp', text: 'SUSP' }),
      el('span', { text: S.label(x) + ' · ' + S.REASONS[x.reason].label })
    ]);
  }
  // Pregnancy and maternity status under the name (scripts/maternity.js; not an injury)
  function maternityLine(save, player, current) {
    var M = window.HDMaternity, st = current && M && save.maternity && !player.retired ? M.status(save, player) : null;
    if (!st) return null;
    var parts = [st.label];
    if (st.out && st.returnDate) parts.push('expected back around ' + monthYear(st.returnDate));
    if (st.stage === 'returning') parts.push('minutes restriction while regaining game conditioning');
    return el('p', { class: 'pp-injury pp-maternity' }, [
      el('span', { class: 'hd-mat-tag' + (st.out ? ' is-out' : ''), text: TAGS[st.stage] }),
      el('span', { text: parts.join(' · ') })
    ]);
  }
  var TAGS = { expecting: 'EXP', leave: 'LEAVE', recovery: 'LEAVE', returning: 'RTN' };
  function monthYear(d) { var x = window.HDSeason.parseDate(d); return x ? window.HDSeason.MONTHS[x.month - 1] + ' ' + x.year : '—'; }

  // Injury history: newest first
  function injurySection(ctx) {
    var I = window.HDInjuries, list = (ctx.player.injuryHistory || []).slice().reverse();
    if (!I || !list.length) return null;
    var fmt = function (d) { return window.HDSeason && window.HDSeason.formatDate ? window.HDSeason.formatDate(d) : d; };
    return el('section', { class: 'pp-section pp-injuries', 'aria-labelledby': 'pp-inj-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'pp-inj-title', text: 'Injuries' }),
      el('div', { class: 'cs-wrap', tabindex: '0', role: 'region', 'aria-label': 'Injury history (scrolls sideways)' }, [
        el('table', { class: 'cs-table pp-inj-table' }, [
          el('thead', null, [el('tr', null, ['Date', 'Injury', 'Where', 'Out'].map(function (h, i) { return el('th', { scope: 'col', class: 'cs-th' + (i < 3 ? ' is-text' : ''), text: h }); }))]),
          el('tbody', null, list.map(function (h) {
            var cur = ctx.player.injury && ctx.player.injury.id === h.id;
            return el('tr', { class: 'cs-row' + (cur ? ' is-current' : '') }, [
              el('td', { class: 'is-text', text: fmt(h.date) }),
              el('td', { class: 'is-text', text: I.name(h.code, h.side).replace(/^./, function (c) { return c.toUpperCase(); }) }),
              el('td', { class: 'is-text', text: h.source === 'practice' ? (h.code === 'illness' ? 'Off the court' : 'Practice') : 'Game' }),
              el('td', { text: h.seasonEnding ? 'Season' : h.days + (h.days === 1 ? ' day' : ' days') })
            ]);
          }))
        ])
      ])
    ]);
  }

  // Family (scripts/family.js): relatives by permanent id — relationship, age, team, status, accomplishments
  var STATUS = { active: 'Active', 'free-agent': 'Free agent', prospect: 'Prospect', retired: 'Retired' };
  function familySection(ctx) {
    var save = ctx.save, p = ctx.player, Fam = window.HDFamily;
    if (!Fam || !save.family) return null;
    var rows = Fam.members(save, p.id), recs = Fam.birthRecords ? Fam.birthRecords(save, p.id) : [];
    if (!rows.length && !recs.length) return null;
    return el('section', { class: 'pp-section pp-family', 'aria-labelledby': 'pp-family-title' }, [
      el('h3', { class: 'hd-eyebrow pp-section-title', id: 'pp-family-title', text: 'Family' }),
      el('ul', { class: 'pp-family-list' }, rows.map(function (m) {
        var q = m.person, team = q && q.teamId ? ctx.teamById[q.teamId] : null, age = q ? Fam.age(save, q) : null;
        var acc = q ? Fam.accomplishments(save, m.id) : [];
        var facts = [
          age != null ? 'Age ' + age : null,
          team ? team.fullName : null,
          q && q.deceased ? 'Deceased' : m.status ? STATUS[m.status] || '—' : 'Unavailable'
        ].filter(Boolean);
        return el('li', { class: 'pp-family-row' }, [
          el('span', { class: 'pp-family-rel', text: m.relation }),
          q ? el('button', { class: 'pp-link pp-family-name', type: 'button', 'data-player-id': m.id, text: window.HDPlayerIdentity.fullName(q) })
            : el('span', { class: 'pp-family-name', text: '—' }),
          el('span', { class: 'pp-muted pp-family-facts', text: facts.join(' · ') }),
          acc.length ? el('span', { class: 'pp-family-acc', text: acc.join(' · ') }) : null
        ]);
      }).concat(recs.map(function (b) {                 // children on record who are not players (scripts/maternity.js)
        var age = window.HDSeason.ageOn(b.date, save.calendar.currentDate);
        return el('li', { class: 'pp-family-row' }, [
          el('span', { class: 'pp-family-rel', text: 'Child' }),
          el('span', { class: 'pp-family-name', text: 'Born ' + window.HDSeason.formatDate(b.date, 'medium') }),
          el('span', { class: 'pp-muted pp-family-facts', text: (age != null ? 'Age ' + age + ' · ' : '') + 'Not a player' })
        ]);
      })))
    ]);
  }

  var SECTIONS = [
    { id: 'bio', label: 'Bio', render: bioSection },
    { id: 'ratings', label: 'Ratings', render: ratingsSection },
    { id: 'personality', label: 'Personality', render: personalitySection },
    { id: 'morale', label: 'Morale', render: moraleSection },
    { id: 'accolades', label: 'Career Accolades', render: function (ctx) {   // full width: honors and statistical titles
      return window.HDRetiredPlayersUI ? window.HDRetiredPlayersUI.accoladesSection(ctx) : null;
    } },
    { id: 'development', label: 'Development', render: function (ctx) {   // full width: last offseason + rating history
      return window.HDDevelopmentUI ? window.HDDevelopmentUI.profileSection(ctx) : null;
    } },
    { id: 'family', label: 'Family', render: familySection },          // full width: relatives by id
    { id: 'rivals', label: 'Rivals', render: function (ctx) {   // full width: player rivalries (scripts/rivalries-ui.js)
      return window.HDRivalriesUI ? window.HDRivalriesUI.playerSection(ctx) : null;
    } },
    { id: 'stats', label: 'Career Statistics', render: function (ctx) {     // full width, below everything else
      return window.HDCareerStatsUI && ctx.save.careerStats ? window.HDCareerStatsUI.section(ctx) : null;
    } },
    { id: 'injuries', label: 'Injuries', render: function (ctx) {     // full width: injury history (scripts/injuries.js)
      return injurySection(ctx);
    } },
    { id: 'highs', label: 'Game Highs', render: function (ctx) {      // full width, below the Advanced table
      return window.HDGameHighsUI ? window.HDGameHighsUI.section(ctx) : null;
    } },
    { id: 'moves', label: 'Roster Moves', render: function (ctx) {   // your players only: release / buy out
      return window.HDFreeAgentsUI && window.HDFreeAgentsUI.movesSection ? window.HDFreeAgentsUI.movesSection(ctx) : null;
    } },
    { id: 'finances', label: 'Finances', render: function (ctx) {    // full width, below Game Highs
      return window.HDFinancesUI && ctx.save.contracts ? window.HDFinancesUI.section(ctx) : null;
    } },
    { id: 'transactions', label: 'Transactions', render: function (ctx) {    // full width, below Finances
      return window.HDTransactionsUI && ctx.save.transactions ? window.HDTransactionsUI.section(ctx) : null;
    } }
  ];

  // Final overall (at retirement) and, when it was higher, the peak (end-of-season rating history)
  function retiredBadges(save, p) {
    var row = window.HDRetiredPlayers ? window.HDRetiredPlayers.row(save, p) : null;
    var peak = row && row.peakOvr != null && row.peakOvr > p.overall ? row.peakOvr : null;
    return el('div', { class: 'pp-badges' }, [
      el('span', { class: 'pp-badge' }, [window.HDRatings.el(p.overall, { tag: 'strong', label: 'Final overall' }), el('span', { text: 'FINAL', 'aria-hidden': 'true' })]),
      peak != null ? el('span', { class: 'pp-badge is-peak' }, [window.HDRatings.el(peak, { tag: 'strong', label: 'Peak overall' }), el('span', { text: 'PEAK', 'aria-hidden': 'true' })]) : null
    ]);
  }

  /* --- Dialog ------------------------------------------------------------- */

  function init(options) {
    var dialog = options.dialog;
    var body = dialog.querySelector('[data-pp-body]');
    var returnFocus = null;
    var state = null;

    function render() {
      var save = state.save;
      if (state.coachId) {
        window.HDCoachProfile.render(body, dialog, save, state.coachId, {
          // GM actions (extend / terminate / hire) persist through the host
          onChange: options.onSaveChange ? function (next) { return options.onSaveChange(next).then(function () { state.save = next; }); } : null
        });
        return;
      }
      var seasonYear = state.seasonYear == null ? save.calendar.seasonYear : state.seasonYear;
      var current = seasonYear === save.calendar.seasonYear;
      var pool = current ? save.players.concat(save.freeAgents || [], save.retiredPlayers || [], (save.draft && save.draft.prospects) || [])
        : ((save.rosterHistory || []).filter(function (h) { return h.seasonYear === seasonYear; })[0] || { players: [] }).players;
      var player = pool.filter(function (p) { return p.id === state.playerId; })[0];
      var teamById = {};
      save.teams.forEach(function (t) { teamById[t.id] = t; });
      body.textContent = '';
      if (!player) {
        body.appendChild(el('p', { class: 'pp-none', text: 'This player couldn’t be found.' }));
        return;
      }
      var team = teamById[player.teamId];
      // an undrafted prospect's OVR/POT are the user's scouts' read (scripts/team-ops.js)
      var shown = player.prospect && window.HDDraft && window.HDDraft.view ? window.HDDraft.view(save, save.userTeamId, player) : player;
      var colors = team ? team.colors : { primary: '#555555', secondary: '#DDDDDD', tertiary: '#999999' };
      dialog.style.setProperty('--c1', dom.hex(colors.primary));
      dialog.style.setProperty('--c2', dom.hex(colors.secondary));
      dialog.style.setProperty('--c3', dom.hex(colors.tertiary));
      var season = D().rosterSeasons(save).filter(function (s) { return s.seasonYear === seasonYear; })[0];

      var lineup = current ? (save.lineups || {})[player.teamId] : ((save.rosterHistory || []).filter(function (h) { return h.seasonYear === seasonYear; })[0] || { lineups: {} }).lineups[player.teamId];
      var starterAt = null;
      if (lineup) Object.keys(lineup).forEach(function (pos) { if (lineup[pos] === player.id) starterAt = pos; });

      body.appendChild(el('header', { class: 'pp-head' }, [
        el('div', { class: 'hd-team-accent', 'aria-hidden': 'true' }, [el('span'), el('span'), el('span')]),
        el('div', { class: 'pp-head-body' }, [
          dom.portrait(player.portrait, { className: 'pp-portrait', jersey: { primary: colors.primary, secondary: colors.secondary } }),
          el('div', { class: 'pp-ident' }, [
            el('p', { class: 'hd-eyebrow pp-team' }, [
              team ? el('img', { src: team.logo, alt: '', width: 18, height: 18 }) : null,
              el('span', { text: (team ? team.fullName : '') + (season && !current ? ' · ' + season.seasonLabel : '') })
            ]),
            el('div', { class: 'wt-name-row' }, [
              el('h2', { class: 'pp-name', id: 'pp-name', tabindex: '-1', text: window.HDPlayerIdentity.fullName(player) }),
              window.HDWatchListUI ? window.HDWatchListUI.star('player', player.id, window.HDPlayerIdentity.fullName(player), { className: 'is-large' }) : null,
              // Player Comparisons (a draft prospect's OVR / POT there are your scouts' read, as here)
              window.HDPlayerCompareUI && window.HDPlayerCompareUI.canOpen() ? el('button', { class: 'hd-btn is-quiet pp-compare', type: 'button', 'data-pp-compare': player.id, text: 'Compare' }) : null,
              // Commissioner Mode: edit this player (the current season's record only)
              current && window.HDCommissionerUI && options.onSaveChange ? window.HDCommissionerUI.editButton(save, player, function (next) {
                return options.onSaveChange(next).then(function () { state.save = next; render(); });
              }) : null
            ]),
            el('p', { class: 'pp-sub', text: player.retired ? window.HDRoster.POSITION_NAMES[player.position] + (player.deceased && player.retirement && player.retirement.deceased ? ' · Deceased ' + dateLabel(player.deceased.date) : ' · Retired ' + dateLabel(player.retiredDate))
              : player.prospect ? 'Draft prospect · ' + player.prospect.year + ' Draft · ' + window.HDRoster.POSITION_NAMES[player.position] + (window.HDDraft ? ' · ' + window.HDDraft.background(player) : '')
              : '#' + player.jerseyNumber + ' · ' + window.HDRoster.POSITION_NAMES[player.position] + (starterAt ? ' · Starter' : ' · Bench') }),
            window.HDHallOfFameUI && player.retired ? window.HDHallOfFameUI.profileLine(save, player) : null,
            injuryLine(save, player, current),
            suspensionLine(save, player, current),
            maternityLine(save, player, current),
            window.HDRetirementUI && (current || player.retired) ? window.HDRetirementUI.statusLine(save, player) : null
          ]),
          player.retired ? retiredBadges(save, player) : el('div', { class: 'pp-badges' }, [
            el('span', { class: 'pp-badge' }, [window.HDRatings.el(shown.overall, { tag: 'strong', label: player.prospect && save.teamOps ? 'Overall (your scouts’ read)' : 'Overall' }), el('span', { text: 'OVR', 'aria-hidden': 'true' })]),
            el('span', { class: 'pp-badge' }, [window.HDRatings.el(shown.potential, { tag: 'strong', label: player.prospect && save.teamOps ? 'Potential (your scouts’ read)' : 'Potential' }), el('span', { text: 'POT', 'aria-hidden': 'true' })])
          ])
        ])
      ]));

      var ctx = {
        save: save, player: player, current: current, teamById: teamById,
        // GM moves persist through the host, then the profile redraws from the new save
        onChange: options.onSaveChange ? function (next) { return options.onSaveChange(next).then(function () { state.save = next; render(); }); } : null,
        findPlayer: function (id) { return pool.filter(function (p) { return p.id === id; })[0] || null; }
      };
      var sections = el('div', { class: 'pp-sections' });
      SECTIONS.forEach(function (s) { var node = s.render(ctx); if (node) sections.appendChild(node); });
      body.appendChild(sections);
    }

    function open(save, playerId, opts) {
      opts = opts || {};
      state = opts.coach ? { save: save, coachId: playerId, seasonYear: null }
        : { save: save, playerId: playerId, seasonYear: opts.seasonYear == null ? null : opts.seasonYear };
      if (!dialog.open) returnFocus = opts.returnFocus || document.activeElement;
      render();
      if (!dialog.open) dialog.showModal();
      dialog.querySelector('.pp-sheet').scrollTop = 0;
      var name = dialog.querySelector('#pp-name');
      if (name) name.focus({ preventScroll: true });
    }

    function close() { if (dialog.open) dialog.close(); }

    dialog.addEventListener('close', function () {
      if (returnFocus && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
      returnFocus = null;
    });
    dialog.querySelector('[data-pp-close]').addEventListener('click', close);
    // Click on the backdrop (the dialog element itself, outside the sheet)
    dialog.addEventListener('click', function (e) {
      if (e.target === dialog) close();
      var cmp = e.target.closest('[data-pp-compare]');
      if (cmp && state) { window.HDPlayerCompareUI.compareWith(state.save, cmp.getAttribute('data-pp-compare')); return; }
      var coachLink = e.target.closest('[data-coach-id]');
      if (coachLink && state) { open(state.save, coachLink.getAttribute('data-coach-id'), { coach: true }); return; }
      var link = e.target.closest('[data-player-id]');
      if (link && state) open(state.save, link.getAttribute('data-player-id'), { seasonYear: state.seasonYear });
    });

    return { open: open, close: close, isOpen: function () { return dialog.open; } };
  }

  window.HDPlayerProfile = { init: init, SECTIONS: SECTIONS };
})();
