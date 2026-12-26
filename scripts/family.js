/* ==========================================================================
   HOOPS DYNASTY — basketball families (model: no DOM)
   Sibling and parent–child ties between players, kept by permanent player
   id (never inferred from a surname), plus the family stories they produce.

   Store: save.family = { version, links: [Link], done: { key: date }, births?: [Birth] }
     Link = { id, type: 'sibling' | 'parent', a, b, kind?, since, source }
       sibling: a < b (ids sorted), kind 'full' | 'half' | 'twin'
       parent:  a = the parent, b = the child
       source:  'generated' (a life event below) | 'legacy' (an in-league
                sibling pair from scripts/player-career.js, moved here by the
                schema 68 migration) | 'birth' (a recorded birth claimed by a
                newly generated player, below)
     done:      generation passes already evaluated ('draft:2031', 'fa:…', and
                'legacy' for the one-time conversion below):
                a reload or a second call never rolls again.
     Birth = { id, parentId, date, childId (null until a player is the child),
               checked (the pass that looked at it, once the child was 19+) }
                a child born to a player (scripts/maternity.js, recordBirth):
                a family record, not a player. The first generation pass after
                the child turns 19 looks once: CONFIG.birthProspect of the time,
                a new player of that age in the class becomes the child (the
                family's identity, the record's birth date); otherwise the child
                never becomes a player. Not every child of a player turns pro.

   Generation (assign(save, list, passKey)): for each newly generated player
   (draft prospects, generated free agents), on the player's own seeded stream
   ('family:<seed>:<id>'; nothing else is drawn from it):
     1. Sibling Rate (scripts/life-rules.js): pick a believable sibling among
        everyone in the league's history (active, free agents, prospects,
        retired) — birth dates within 8 years of the sibling and of the sibling's
        full siblings and same-parent children (twins: same class and age), at
        most 5 siblings in a family. 75% full, 25% half siblings; a twin when
        a same-age classmate is chosen (25%). A full sibling also joins the
        relative's other full siblings and the parents on record (when the
        parent was 18+ at the birth; otherwise it's a half sibling).
     2. Child Rate: only when step 1 linked nobody (no conflicting ties). A
        parent born 18–45 (mothers) / 18–55 (fathers) years earlier, with at
        most 4 children on record and no tie to the player already. A parent
        with recorded births is never picked: her children are the records
        (no duplicate children).
   Before both, recorded births whose child is now 19+ are looked at (Birth
   above); a player who becomes such a child rolls nothing else.
   The new player then takes the family's identity: surname (the women's form
   where a tradition has one; a pairing whose surname has no such form is
   skipped), naming tradition, nationality and, for full siblings and
   children, the birthplace (half siblings: the country), and the relative's
   skin tone in the portrait. Ratings, potential, position, archetype and
   height are never touched: ability is not inherited. First names are
   redrawn only when the name would collide.

   Derived relatives (members): parents, children, siblings (links, and
   children of the same parent), grandparents and grandchildren; each
   person once, the closest tie first, never the player themself.

   News (through HDNewsEvents.story; every key is one story ever):
     prospectNews(save, list)   'family-prospect:<id>'   a new prospect / free
                                agent with a relative who has played
     drafted(save, p, sel)      'family-drafted:<id>'    selected (the same
                                franchise as the relative: checked against the
                                relative's stored draft record)
     afterGame(save, g, rec)    'family-meet:<link>'     siblings as opponents
                                (the first game both played in against each
                                other: the link exists before either of the
                                newcomer's games, so it's a verified first),
                                'family-game:<link>'     parent and child in the
                                same game
     hallOfFame(save, C, ids, date)  'family-hof:<link>' a parent and child both
                                in the Hall of Fame
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var api = factory(function () {
    return node ? {
      R: require('./random.js'), Season: require('./season.js'), Identity: require('./player-identity.js'),
      Names: require('../data/name-pools.js'), Female: require('../data/name-pools-female.js'), Rules: require('./life-rules.js'),
      NE: function () { return require('./news-events.js'); }, HOF: function () { return require('./hall-of-fame.js'); },
      RP: function () { return require('./retired-players.js'); }
    } : {
      R: root.HDRandom, Season: root.HDSeason, Identity: root.HDPlayerIdentity, Names: root.HDNamePools, Female: root.HDNamePoolsFemale,
      Rules: root.HDLifeRules, NE: function () { return root.HDNewsEvents; }, HOF: function () { return root.HDHallOfFame; },
      RP: function () { return root.HDRetiredPlayers; }
    };
  });
  if (node) module.exports = api;
  else root.HDFamily = api;
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';

  var VERSION = 1;
  var CONFIG = {
    siblingYears: 8,          // birth dates of siblings at most this far apart
    maxSiblings: 5,           // siblings already on record for a candidate
    maxChildren: 4,           // children already on record for a parent
    parentMin: 18, motherMax: 45, fatherMax: 55,
    halfShare: 0.25, twinShare: 0.25,
    birthGapDays: 300,        // children of the same parent / full siblings: born this far apart, or twins (same day)
    birthAge: [19, 22],       // a recorded child is looked at once, at the first pass after turning 19 (not past 22)
    birthProspect: 0.15       // … and becomes a player this share of the time
  };
  var DAY = 86400000;

  function D() { return deps(); }

  /* --- store ---------------------------------------------------------------- */

  function ensure(save) {
    if (!save.family || typeof save.family !== 'object') save.family = { version: VERSION, links: [], done: {} };
    var f = save.family;
    if (!Array.isArray(f.links)) f.links = [];
    if (!f.done || typeof f.done !== 'object') f.done = {};
    f.version = VERSION;
    return f;
  }
  function births(save) { return save.family && Array.isArray(save.family.births) ? save.family.births : []; }
  /** A child born to a player on `date` (scripts/maternity.js). Once per parent and date. -> Birth */
  function recordBirth(save, parentId, date) {
    var f = ensure(save), id = 'b:' + parentId + ':' + date;
    if (!Array.isArray(f.births)) f.births = [];
    var b = f.births.filter(function (x) { return x.id === id; })[0];
    if (b) return b;
    b = { id: id, parentId: parentId, date: date, childId: null, checked: null };
    f.births.push(b);
    return b;
  }
  /** The player's recorded children who are not players: [Birth] */
  function birthRecords(save, pid) { return births(save).filter(function (b) { return b.parentId === pid && !b.childId; }); }
  function hasBirths(save, pid) { return births(save).some(function (b) { return b.parentId === pid; }); }
  function links(save) { return save.family && Array.isArray(save.family.links) ? save.family.links : []; }
  function isValid(f) {
    if (f == null) return true;
    if (typeof f !== 'object' || !Array.isArray(f.links) || !f.done || typeof f.done !== 'object') return false;
    if (f.births !== undefined && !(Array.isArray(f.births) && f.births.every(function (b) {
      return b && typeof b.id === 'string' && typeof b.parentId === 'string' && typeof b.date === 'string' && (b.childId === null || typeof b.childId === 'string');
    }))) return false;
    return f.links.every(function (l) {
      return l && typeof l.id === 'string' && typeof l.a === 'string' && typeof l.b === 'string' && l.a !== l.b &&
        (l.type === 'parent' || (l.type === 'sibling' && (l.kind === 'full' || l.kind === 'half' || l.kind === 'twin')));
    });
  }

  function linkId(type, a, b) { return (type === 'parent' ? 'p:' : 's:') + a + '>' + b; }
  function addLink(save, type, a, b, kind, date, source) {
    if (type === 'sibling' && b < a) { var t = a; a = b; b = t; }
    var id = linkId(type, a, b), f = ensure(save);
    if (related(save, a, b)) return null;
    var l = { id: id, type: type, a: a, b: b, since: date || null, source: source || 'generated' };
    if (type === 'sibling') l.kind = kind || 'full';
    f.links.push(l);
    return l;
  }
  // Index of the links (rebuilt when the list changes): parents / children / sibling links by id, pairs
  var CACHE = typeof WeakMap === 'function' ? new WeakMap() : null;
  function graph(save) {
    var ls = links(save), c = CACHE && CACHE.get(save);
    if (c && c.list === ls && c.n === ls.length) return c;
    c = { list: ls, n: ls.length, par: {}, kid: {}, sib: {}, pair: {} };
    ls.forEach(function (l) {
      c.pair[l.a + '|' + l.b] = c.pair[l.b + '|' + l.a] = true;
      if (l.type === 'parent') { (c.par[l.b] = c.par[l.b] || []).push(l.a); (c.kid[l.a] = c.kid[l.a] || []).push(l.b); }
      else { (c.sib[l.a] = c.sib[l.a] || []).push(l); (c.sib[l.b] = c.sib[l.b] || []).push(l); }
    });
    if (CACHE) CACHE.set(save, c);
    return c;
  }
  function related(save, a, b) { return !!graph(save).pair[a + '|' + b]; }

  /* --- people ----------------------------------------------------------------- */

  function people(save) {
    var pro = save.draft && Array.isArray(save.draft.prospects) ? save.draft.prospects : [];
    return [].concat(save.players || [], save.freeAgents || [], pro, save.retiredPlayers || []);
  }
  function index(save) {
    var o = {};
    [['players', 'active'], ['freeAgents', 'free-agent'], ['retiredPlayers', 'retired']].forEach(function (x) {
      (save[x[0]] || []).forEach(function (p) { if (!o[p.id]) o[p.id] = { p: p, status: x[1] }; });
    });
    (save.draft && save.draft.prospects || []).forEach(function (p) { if (!o[p.id]) o[p.id] = { p: p, status: 'prospect' }; });
    return o;
  }
  function parentsOf(save, id) { return (graph(save).par[id] || []).slice(); }
  function childrenOf(save, id) { return (graph(save).kid[id] || []).slice(); }
  function siblingLinks(save, id) { return (graph(save).sib[id] || []).slice(); }
  function other(l, id) { return l.a === id ? l.b : l.a; }

  function birthMs(p) {
    if (p && typeof p.birthDate === 'string') { var t = Date.parse(p.birthDate + 'T00:00:00Z'); if (isFinite(t)) return t; }
    return null;
  }
  function yearsApart(a, b) { var x = birthMs(a), y = birthMs(b); return x == null || y == null ? null : (y - x) / (365.2425 * DAY); }

  /* --- names ------------------------------------------------------------------ */

  // The family surname for someone of `gender` in tradition `origin`; null when it has no form for that gender.
  function surnameFor(origin, last, fromGender, gender) {
    var Fm = D().Female, bg = D().Names.BACKGROUNDS[origin], fem = Fm && Fm.LAST_FEMALE && Fm.LAST_FEMALE[origin];
    if (!fem || (fromGender === 'F') === (gender === 'F')) return last;            // the same form either way
    if (!bg) return null;
    var from = fromGender === 'F' ? fem : bg.last, to = gender === 'F' ? fem : bg.last, i = from.indexOf(last);
    return i === -1 ? null : to[i];
  }
  function firstPool(origin, gender) {
    var Fm = D().Female, bg = D().Names.BACKGROUNDS[origin] || D().Names.BACKGROUNDS.anglo;
    var pool = gender === 'F' && Fm && Fm.FIRST[origin] ? Fm.FIRST[origin] : bg.first;
    return pool && pool.length ? pool : bg.first;
  }

  /* --- generation ----------------------------------------------------------------- */

  function siblingCount(save, id) {
    var seen = {};
    siblingLinks(save, id).forEach(function (l) { seen[other(l, id)] = true; });
    parentsOf(save, id).forEach(function (pa) { childrenOf(save, pa).forEach(function (c) { if (c !== id) seen[c] = true; }); });
    return Object.keys(seen).length;
  }

  // p's birth fits beside these people (same day = twins, else at least birthGapDays apart)
  function spaced(p, ids, idx) {
    var x = birthMs(p);
    return ids.every(function (id) {
      var o = idx[id], y = o ? birthMs(o.p) : null;
      return x == null || y == null || x === y || Math.abs(x - y) >= CONFIG.birthGapDays * DAY;
    });
  }
  function closeKin(save, id) {
    var out = [id];
    siblingLinks(save, id).forEach(function (l) { if (l.kind !== 'half') out.push(other(l, id)); });
    parentsOf(save, id).forEach(function (pa) { childrenOf(save, pa).forEach(function (c) { if (out.indexOf(c) === -1) out.push(c); }); });
    return out;
  }

  function pickSibling(save, p, pool, classIds, rng, idx) {
    var cands = [], w = [];
    pool.forEach(function (q) {
      if (q === p || q.id === p.id || related(save, p.id, q.id)) return;
      var gap = yearsApart(q, p);
      if (gap == null || Math.abs(gap) > CONFIG.siblingYears) return;
      // a full sibling joins the whole family: within siblingYears of each of them too
      if (closeKin(save, q.id).some(function (id) { var o = idx[id], g2 = o ? yearsApart(o.p, p) : null; return g2 != null && Math.abs(g2) > CONFIG.siblingYears; })) return;
      if (siblingCount(save, q.id) >= CONFIG.maxSiblings) return;
      if (surnameFor(q.nameOrigin, q.lastName, q.gender, p.gender) == null) return;
      if (!spaced(p, closeKin(save, q.id), idx) && !(classIds[q.id] && q.age === p.age)) return;   // a same-age classmate can be a twin
      cands.push(q); w.push(1 / (1 + Math.abs(gap)));
    });
    var r = rng.next(), kindRoll = rng.next(), twinRoll = rng.next();
    if (!cands.length) return null;
    var total = w.reduce(function (s, x) { return s + x; }, 0), at = r * total, i = 0;
    for (; i < cands.length - 1; i++) { at -= w[i]; if (at < 0) break; }
    var q = cands[i];
    var twin = classIds[q.id] && q.age === p.age && (twinRoll < CONFIG.twinShare || !spaced(p, closeKin(save, q.id), idx));
    return { q: q, kind: twin ? 'twin' : kindRoll < CONFIG.halfShare ? 'half' : 'full' };
  }

  function parentFits(par, child) {
    var gap = yearsApart(par, child);
    if (gap == null || gap < CONFIG.parentMin) return false;
    return gap <= (par.gender === 'F' ? CONFIG.motherMax : CONFIG.fatherMax);
  }

  function pickParent(save, p, pool, rng, idx) {
    var r = rng.next();
    var cands = pool.filter(function (q) {
      return q !== p && q.id !== p.id && !related(save, p.id, q.id) && !hasBirths(save, q.id) && parentFits(q, p) && spaced(p, childrenOf(save, q.id), idx) &&
        childrenOf(save, q.id).length < CONFIG.maxChildren && surnameFor(q.nameOrigin, q.lastName, q.gender, p.gender) != null;
    });
    return cands.length ? cands[Math.floor(r * cands.length)] : null;
  }

  // Take the family's identity; false (nothing changed) when no free name exists.
  function adopt(p, q, used, rng, fullBirth) {
    var I = D().Identity, last = surnameFor(q.nameOrigin, q.lastName, q.gender, p.gender);
    if (last == null) return false;
    var pool = firstPool(q.nameOrigin, p.gender), name = null;
    var first = p.nameOrigin === q.nameOrigin ? p.firstName : rng.pick(pool);       // a first name from the family's naming tradition
    for (var k = 0; k < 24; k++) {
      var c = { firstName: first, lastName: last, nameOrder: q.nameOrder || 'given-first' };
      var key = I.fold(I.fullName(c));
      if (first !== q.firstName && !used[key] && !I.isBlocked(I.fullName(c))) { name = c; break; }
      first = rng.pick(pool);
    }
    if (!name) return false;
    if (p.firstName && p.lastName) delete used[I.fold(I.fullName(p))];
    p.firstName = name.firstName; p.lastName = name.lastName; p.suffix = null;
    p.nameOrder = q.nameOrder || 'given-first'; p.nameOrigin = q.nameOrigin || null;
    p.nationality = q.nationality; p.secondaryNationality = q.secondaryNationality || null;
    if (fullBirth) { p.birthCity = q.birthCity; p.birthRegion = q.birthRegion || null; p.birthCountry = q.birthCountry; }
    else if (q.birthCountry && q.birthCountry !== p.birthCountry) { p.birthCity = q.birthCity; p.birthRegion = q.birthRegion || null; p.birthCountry = q.birthCountry; }
    if (p.portrait && q.portrait && typeof q.portrait.skin === 'number') p.portrait.skin = q.portrait.skin;
    used[I.fold(I.fullName(p))] = true;
    return true;
  }

  /**
   * Evaluate the life events for newly generated players (once per passKey).
   * list: the new players (already in or about to join the save); date: when.
   * -> { ran, siblings, children, links: [Link] }
   */
  function assign(save, list, passKey, date) {
    var f = ensure(save), out = { ran: false, siblings: 0, children: 0, births: 0, links: [] };
    if (!list || !list.length || f.done[passKey]) return out;
    f.done[passKey] = date || (save.calendar && save.calendar.currentDate) || true;
    var rules = save.league && save.league.rules, sR = D().Rules.chance(rules, 'lifeSiblingRate'), cR = D().Rules.chance(rules, 'lifeChildRate');
    out.ran = true;
    var waiting = when0(f, passKey) ? births(save).filter(function (b) { return !b.childId && !b.checked; }) : [];
    if (!sR && !cR && !waiting.length) return out;
    var I = D().Identity, seed = D().R.seedOf(save) || 'family', when = f.done[passKey] === true ? null : f.done[passKey];
    var inList = {}, classIds = {};
    list.forEach(function (p) { inList[p.id] = true; classIds[p.id] = true; });
    var pool = people(save).filter(function (q) { return !inList[q.id]; }), used = {}, idx = index(save);
    list.forEach(function (p) { if (!idx[p.id]) idx[p.id] = { p: p, status: 'new' }; });     // the class isn't stored yet
    pool.concat(list).forEach(function (q) { if (q.firstName) used[I.fold(I.fullName(q))] = true; });
    // recorded births whose child is now old enough: one look each, on the record's own stream
    var claimed = {};
    waiting.forEach(function (b) {
      var age = D().Season.ageOn(b.date, when);
      if (age == null || age < CONFIG.birthAge[0]) return;
      b.checked = passKey;
      var par = idx[b.parentId], r = D().R.rng('family-birth:' + seed + ':' + b.id);
      if (age > CONFIG.birthAge[1] || !par || r.next() >= CONFIG.birthProspect) return;
      var cands = list.filter(function (p) {
        return !claimed[p.id] && p.age === age && !related(save, p.id, b.parentId) && surnameFor(par.p.nameOrigin, par.p.lastName, par.p.gender, p.gender) != null;
      });
      if (!cands.length) return;
      var p = cands[Math.floor(r.next() * cands.length)];
      if (!adopt(p, par.p, used, r, true)) return;
      p.birthDate = b.date; p.age = age;
      var l = addLink(save, 'parent', b.parentId, p.id, null, when, 'birth');
      if (l) { b.childId = p.id; claimed[p.id] = true; out.links.push(l); out.births++; }
    });
    if (!sR && !cR) return out;
    list.forEach(function (p) {
      if (claimed[p.id]) { pool.push(p); return; }
      var rng = D().R.rng('family:' + seed + ':' + p.id);
      var sib = rng.next() < sR, kid = rng.next() < cR, linked = false;
      if (sib) {
        var s = pickSibling(save, p, pool, classIds, rng, idx);
        if (s && adopt(p, s.q, used, rng, s.kind !== 'half')) {
          if (s.kind === 'twin') { p.birthDate = s.q.birthDate; p.age = s.q.age; }
          var kind = s.kind;
          var pars = kind === 'half' ? [] : parentsOf(save, s.q.id);
          if (pars.some(function (pa) { var pp = idx[pa]; return !pp || !parentFits(pp.p, p) || !spaced(p, childrenOf(save, pa), idx); })) { kind = kind === 'twin' ? 'twin' : 'half'; pars = kind === 'twin' ? pars : []; }
          var l = addLink(save, 'sibling', p.id, s.q.id, kind, when, 'generated');
          if (l) { out.links.push(l); linked = true; out.siblings++; }
          if (kind !== 'half') {
            siblingLinks(save, s.q.id).forEach(function (x) {
              if (x.kind === 'half' || other(x, s.q.id) === p.id) return;
              var y = addLink(save, 'sibling', p.id, other(x, s.q.id), 'full', when, 'generated'); if (y) out.links.push(y);
            });
            pars.forEach(function (pa) { var y = addLink(save, 'parent', pa, p.id, null, when, 'generated'); if (y) out.links.push(y); });
          }
        }
      }
      if (kid && !linked && !parentsOf(save, p.id).length && !siblingLinks(save, p.id).length) {
        var par = pickParent(save, p, pool, rng, idx);
        if (par && adopt(p, par, used, rng, true)) {
          var y = addLink(save, 'parent', par.id, p.id, null, when, 'generated');
          if (y) { out.links.push(y); out.children++; }
        }
      }
      pool.push(p);
    });
    return out;
  }

  function when0(f, passKey) { return f.done[passKey] && f.done[passKey] !== true; }

  /* --- legacy pairs (schema 68) ------------------------------------------------- */

  // In-league sibling pairs from scripts/player-career.js (relatives with a playerId) become links.
  function migrateLegacy(save) {
    var f = ensure(save);
    if (f.done.legacy) return 0;
    f.done.legacy = true;
    var n = 0, idx = index(save);
    people(save).forEach(function (p) {
      (p.relatives || []).forEach(function (r) {
        if (!r || !r.playerId || !/^(Brother|Sister|Sibling)$/.test(r.relation) || !idx[r.playerId]) return;
        if (addLink(save, 'sibling', p.id, r.playerId, 'full', null, 'legacy')) n++;
      });
    });
    return n;
  }

  /* --- reading -------------------------------------------------------------------- */

  var LABEL = {
    parent: ['Father', 'Mother', 'Parent'], child: ['Son', 'Daughter', 'Child'],
    full: ['Brother', 'Sister', 'Sibling'], half: ['Half-brother', 'Half-sister', 'Half-sibling'], twin: ['Twin brother', 'Twin sister', 'Twin'],
    grandparent: ['Grandfather', 'Grandmother', 'Grandparent'], grandchild: ['Grandson', 'Granddaughter', 'Grandchild']
  };
  function label(rel, p) { var x = LABEL[rel]; return p && p.gender === 'M' ? x[0] : p && p.gender === 'F' ? x[1] : x[2]; }

  /**
   * The player's family: [{ id, rel, relation, person, status, kind }] — closest ties first, each person once.
   * status: 'active' | 'free-agent' | 'prospect' | 'retired' (null when the person isn't in the save).
   */
  function members(save, pid) {
    var idx = index(save), seen = {}, out = [];
    seen[pid] = true;
    function add(id, rel) {
      if (seen[id]) return;
      seen[id] = true;
      var x = idx[id];
      out.push({ id: id, rel: rel, relation: label(rel, x && x.p), person: x ? x.p : null, status: x ? x.status : null });
    }
    var pars = parentsOf(save, pid);
    pars.forEach(function (id) { add(id, 'parent'); });
    childrenOf(save, pid).forEach(function (id) { add(id, 'child'); });
    siblingLinks(save, pid).forEach(function (l) { add(other(l, pid), l.kind); });
    pars.forEach(function (pa) { childrenOf(save, pa).forEach(function (id) { add(id, 'full'); }); });
    pars.forEach(function (pa) { parentsOf(save, pa).forEach(function (id) { add(id, 'grandparent'); }); });
    childrenOf(save, pid).forEach(function (c) { childrenOf(save, c).forEach(function (id) { add(id, 'grandchild'); }); });
    return out;
  }
  function hasFamily(save, pid) { var g = graph(save); return !!(g.par[pid] || g.kid[pid] || g.sib[pid]); }

  /** Short verified accomplishments: Hall of Fame, titles, MVPs, All-Star selections ([] when none / unknown). */
  function accomplishments(save, pid) {
    var out = [], HOF = D().HOF(), RP = D().RP();
    if (HOF && HOF.isMember(save, pid)) out.push('Hall of Fame');
    var a = RP && RP.accolades ? RP.accolades(save, pid) : null;
    if (a && a.counts) {
      var c = a.counts;
      if (c.champ) out.push(c.champ + '× champion');
      if (c.mvp) out.push(c.mvp + '× MVP');
      if (c.as) out.push(c.as + '× All-Star');
    }
    return out;
  }

  function age(save, p) {
    var S = D().Season, today = save.calendar && save.calendar.currentDate;
    return p && p.birthDate && today && S.ageOn ? S.ageOn(p.birthDate, today) : p ? p.age : null;
  }

  /* --- news ------------------------------------------------------------------------ */

  function full(p) { return p ? D().Identity.fullName(p) : 'a former player'; }
  function teamName(save, id) { var t = (save.teams || []).filter(function (x) { return x.id === id; })[0]; return t ? t.fullName : null; }
  function story(save, key, s, opts) { var NE = D().NE(); return NE && NE.story && save.news ? NE.story(save, key, s, opts) : null; }
  function played(p, st) { return st === 'retired' || (p && (p.experience > 0 || (p.draft && !p.prospect))); }
  // the most notable relative who has played: parents, then siblings, then grandparents
  function notable(save, pid) {
    var order = { parent: 0, twin: 1, full: 1, half: 2, grandparent: 3 };
    return members(save, pid).filter(function (m) { return m.person && order[m.rel] != null && m.status !== 'prospect' && played(m.person, m.status); })
      .sort(function (a, b) { return order[a.rel] - order[b.rel] || a.id.localeCompare(b.id); })[0] || null;
  }
  function relDesc(save, m) {
    var who = full(m.person);
    if (m.status === 'retired') return 'former player ' + who;
    var t = m.person.teamId ? teamName(save, m.person.teamId) : null;
    return t ? who + ' of the ' + t : who;
  }
  // "the son of former player X" (relation as seen from the subject)
  function tie(save, subject, m) {
    var rev = { parent: 'child', child: 'parent', grandparent: 'grandchild', grandchild: 'grandparent' }[m.rel] || m.rel;
    return 'the ' + label(rev, subject).toLowerCase() + ' of ' + relDesc(save, m);
  }

  function prospectNews(save, list, opts) {
    opts = opts || {};
    (list || []).forEach(function (p) {
      var m = notable(save, p.id);
      if (!m) return;
      var head = full(p) + ', ' + tie(save, p, m) + ', ' + (opts.freeAgent ? 'enters free agency.' : 'joins the ' + (opts.year || '') + ' draft class.').replace('the  draft', 'the draft');
      story(save, 'family-prospect:' + p.id, { category: opts.freeAgent ? 'signing' : 'draft-prospect', importance: 2, teamIds: m.person.teamId ? [m.person.teamId] : [],
        playerIds: [p.id, m.id], headline: head,
        body: full(p) + ' is ' + tie(save, p, m) + '. The family tie is on record in both players’ profiles.' }, opts.date ? { date: opts.date } : undefined);
    });
  }

  function drafted(save, p, sel) {
    var m = notable(save, p.id);
    if (!m || !sel) return null;
    var t = teamName(save, sel.teamId) || 'a team', same = m.person.draft && !m.person.draft.undrafted && m.person.draft.teamId === sel.teamId;
    var ordn = function (n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
    var details = same ? [t + ' also drafted ' + full(m.person) + ' (' + m.person.draft.year + ').'] : undefined;
    return story(save, 'family-drafted:' + p.id, { category: 'draft-pick', importance: sel.teamId === save.userTeamId ? 3 : 2, teamIds: [sel.teamId], playerIds: [p.id, m.id],
      headline: 'The ' + t + ' draft ' + full(p) + ', ' + tie(save, p, m) + ', ' + ordn(sel.overall) + ' overall.',
      body: full(p) + ' went ' + ordn(sel.overall) + ' overall to the ' + t + (same ? ', the same franchise that drafted ' + full(m.person) : '') + '.', details: details },
      sel.date ? { date: sel.date } : undefined);
  }

  // Siblings as opponents / parent and child in the same game (one story per pair, ever).
  function afterGame(save, g, rec, lines) {
    var ls = links(save);
    if (!ls.length || !g || g.phase === 'preseason' || !lines) return;
    var side = {};
    lines.forEach(function (arr, t) { arr.forEach(function (l) { if (l.mp > 0) side[l.playerId] = t; }); });
    ls.forEach(function (l) {
      if (side[l.a] == null || side[l.b] == null) return;
      var idx = index(save), A = idx[l.a] && idx[l.a].p, B = idx[l.b] && idx[l.b].p;
      if (!A || !B) return;
      var teams = [g.awayId, g.homeId];
      if (l.type === 'sibling' && side[l.a] !== side[l.b]) {
        story(save, 'family-meet:' + l.id, { category: 'milestone', importance: 2, teamIds: teams, playerIds: [l.a, l.b], gameId: g.id,
          // a generated link predates every game of the newcomer: a verified first; a legacy pair may have met before
          headline: siblingsWord(l.kind, A, B) + ' ' + full(A) + ' and ' + full(B) + ' meet as opponents' + (l.source === 'legacy' ? '.' : ' for the first time.'),
          body: full(A) + ' (' + (teamName(save, teams[side[l.a]]) || '—') + ') and ' + full(B) + ' (' + (teamName(save, teams[side[l.b]]) || '—') + ') both played in the game.' },
          { date: g.date });
      } else if (l.type === 'parent') {
        story(save, 'family-game:' + l.id, { category: 'milestone', importance: 3, teamIds: teams, playerIds: [l.a, l.b], gameId: g.id,
          headline: full(A) + ' and ' + label('child', B).toLowerCase() + ' ' + full(B) + ' play in the same game.',
          body: 'A parent and child on the same floor: ' + full(A) + ' (' + (teamName(save, teams[side[l.a]]) || '—') + ') and ' + full(B) + ' (' + (teamName(save, teams[side[l.b]]) || '—') + ') both played.' },
          { date: g.date });
      }
    });
  }
  function siblingsWord(kind, A, B) {
    var m = A.gender === 'M' && B.gender === 'M', f = A.gender === 'F' && B.gender === 'F';
    var base = m ? 'Brothers' : f ? 'Sisters' : 'Siblings';
    return kind === 'twin' ? 'Twin ' + base.toLowerCase() : kind === 'half' ? 'Half-' + base.toLowerCase() : base;
  }

  function hallOfFame(save, C, ids, date) {
    var HOF = D().HOF();
    if (!HOF || !ids || !ids.length) return;
    var idx = index(save);
    links(save).forEach(function (l) {
      if (l.type !== 'parent' || !HOF.isMember(save, l.a) || !HOF.isMember(save, l.b)) return;
      if (ids.indexOf(l.a) === -1 && ids.indexOf(l.b) === -1) return;
      var A = idx[l.a] && idx[l.a].p, B = idx[l.b] && idx[l.b].p;
      if (!A || !B) return;
      story(save, 'family-hof:' + l.id, { category: 'award', importance: 3, teamIds: [], playerIds: [l.a, l.b],
        headline: 'Two generations in the Hall of Fame: ' + full(B) + ' joins ' + label('parent', A).toLowerCase() + ' ' + full(A) + '.',
        body: full(A) + ' (class of ' + HOF.member(save, l.a).classYear + ') and ' + full(B) + ' (class of ' + HOF.member(save, l.b).classYear + ') are both Hall of Fame members.' },
        date ? { date: date } : undefined);
    });
  }

  return {
    VERSION: VERSION, CONFIG: CONFIG,
    ensure: ensure, isValid: isValid, links: links, related: related, addLink: addLink,
    parentsOf: parentsOf, childrenOf: childrenOf, siblingLinks: siblingLinks, surnameFor: surnameFor,
    assign: assign, migrateLegacy: migrateLegacy, addLink: addLink, related: related, members: members, hasFamily: hasFamily, accomplishments: accomplishments, age: age, label: label,
    prospectNews: prospectNews, drafted: drafted, afterGame: afterGame, hallOfFame: hallOfFame,
    births: births, recordBirth: recordBirth, birthRecords: birthRecords, hasBirths: hasBirths
  };
});
