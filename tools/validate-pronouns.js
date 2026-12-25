/* ==========================================================================
   HOOPS DYNASTY — pronoun and wording validator (Personnel PR2)
   Usage: node tools/validate-pronouns.js

     A) HDPersonnel pronouns / fill: she/her for 'F', he/him for 'M', they/them
        (with plural verb agreement) when no gender is on record
     B) source scan: no hardcoded he/his/him/himself or she/her/herself in a
        string literal of scripts/*.js. Text about one person goes through
        HDPersonnel (pronoun, verb, fill); text about nobody in particular is
        written neutrally ("the player", "they")
     C) rendered text for a woman, a man and a person with no gender on record:
        agent lines, injury news, transaction descriptions, reputation events,
        morale playing-time notes. Each uses only that person's own pronouns
     D) gendered titles and relations: owner titles, player relatives
   ========================================================================== */
'use strict';
var fs = require('fs');
var path = require('path');
var R = path.join(__dirname, '..');
var F = require(R + '/data/franchises.js');
var D = require(R + '/scripts/dynasty.js');
var P = require(R + '/scripts/personnel.js');
var FA = require(R + '/scripts/free-agency.js');
var News = require(R + '/scripts/news.js');
var Tx = require(R + '/scripts/transactions.js');
var Rep = require(R + '/scripts/reputation.js');

var fails = 0, checks = 0;
function ok(c, msg) { checks++; if (!c) { fails++; console.log('  FAIL ' + msg); } else console.log('  ok   ' + msg); }
function section(t) { console.log('\n' + t); }
function clone(o) { return JSON.parse(JSON.stringify(o)); }

var MALE = /\b(he|him|his|himself)\b/i, FEMALE = /\b(she|her|hers|herself)\b/i, NEUTRAL = /\b(they|them|their|theirs|themselves)\b/i;
// only the person's own pronouns: a woman's text has no he/his, a man's no she/her, a no-gender text neither
function onlyOwn(text, g) {
  if (g === 'F') return !MALE.test(text);
  if (g === 'M') return !FEMALE.test(text);
  return !MALE.test(text) && !FEMALE.test(text);
}

/* --- A) the helpers --------------------------------------------------------------------------- */
section('A) HDPersonnel pronouns and fill');
var W = { gender: 'F' }, M = { gender: 'M' }, X = {};
ok(P.pronoun(W, 'subject') === 'she' && P.pronoun(W, 'object') === 'her' && P.pronoun(W, 'possessive') === 'her' && P.pronoun(W, 'reflexive') === 'herself', 'F: she / her / her / herself');
ok(P.pronoun(M, 'subject') === 'he' && P.pronoun(M, 'object') === 'him' && P.pronoun(M, 'possessive') === 'his' && P.pronoun(M, 'reflexive') === 'himself', 'M: he / him / his / himself');
ok(P.pronoun(X, 'subject') === 'they' && P.pronoun(X, 'object') === 'them' && P.pronoun(X, 'possessive') === 'their' && P.pronoun(X, 'reflexive') === 'themselves', 'no gender: they / them / their / themselves');
ok(P.pronoun(null, 'subject') === 'they' && P.pronoun({ gender: 'X' }, 'subject') === 'they', 'missing person or unknown value: they (never guessed)');
ok(P.verb(W, 'is', 'are') === 'is' && P.verb(X, 'is', 'are') === 'are', 'verb agreement: she is / they are');
var tpl = '{He} want{s} {his} role; {he} {is} sure of {himself}, and {he} {has} earned it. Pay {him}.';
ok(P.fill(tpl, W) === 'She wants her role; she is sure of herself, and she has earned it. Pay her.', 'fill F');
ok(P.fill(tpl, M) === 'He wants his role; he is sure of himself, and he has earned it. Pay him.', 'fill M');
ok(P.fill(tpl, X) === 'They want their role; they are sure of themselves, and they have earned it. Pay them.', 'fill no gender (plural verbs)');
ok(P.fill('{He} go{es} on waivers; {His} call. {name} stays.', X) === 'They go on waivers; Their call. {name} stays.', 'fill: -es verbs, capitals, unknown tokens left alone');

/* --- B) source scan --------------------------------------------------------------------------- */
section('B) no hardcoded gendered pronouns in script text');
var SKIP = { 'personnel.js': 1,           // the pronoun table itself
  'maternity.js': 1 };                      // pregnancy text: events exist only for women (HDMaternity.eligible requires gender 'F')
var hits = [];
fs.readdirSync(R + '/scripts').filter(function (f) { return /\.js$/.test(f) && !SKIP[f]; }).forEach(function (f) {
  var inBlock = false;
  fs.readFileSync(R + '/scripts/' + f, 'utf8').split('\n').forEach(function (line, i) {
    var s = line;
    if (inBlock) { var e = s.indexOf('*/'); if (e === -1) return; s = s.slice(e + 2); inBlock = false; }
    s = s.replace(/\/\*.*?\*\//g, '');
    var b = s.indexOf('/*'); if (b !== -1 && s.indexOf("'", b) === -1) { inBlock = true; s = s.slice(0, b); }
    if (/^\s*(\/\/|\*)/.test(s)) return;
    // string literals only ('…' "…"), with {tokens} and HDPersonnel calls allowed
    var lits = s.match(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g) || [];
    lits.forEach(function (lit) {
      var body = lit.slice(1, -1).replace(/\{[A-Za-z]+\}/g, '');
      if (/^(she|he|her|his|him|herself|himself|She|He|Her|His)$/.test(body) && /Sister|Brother|female|portrait/.test(s)) return;
      if (MALE.test(body) || FEMALE.test(body)) hits.push(f + ':' + (i + 1) + '  ' + lit.slice(0, 90));
    });
  });
});
ok(hits.length === 0, 'every string literal is pronoun-free or uses HDPersonnel' + (hits.length ? ':\n      ' + hits.slice(0, 30).join('\n      ') : ''));

/* --- C) rendered text ------------------------------------------------------------------------- */
section('C) rendered text uses each person’s own pronouns');
var save = D.createDynasty({ leagueName: 'Pronoun Check', gmName: 'Pronoun Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'pronouns', rules: D.DEFAULT_RULES }, F);
FA.ensure(save);
var base = save.players.filter(function (p) { return p.teamId === save.userTeamId; })[0];
var people = { F: null, M: null, none: null };
Object.keys(people).forEach(function (g) {
  var p = clone(base); p.id = base.id + '-' + g;
  if (g === 'none') delete p.gender; else p.gender = g;
  save.players.push(p); people[g] = p;
});
function texts(g) {
  var p = people[g], out = [];
  out.push(FA.agentOpening(save, p));
  ['reserve', 'bench', 'rotation', 'starter', 'franchise'].forEach(function (role) {
    var rr = FA.roleReaction(save, p, role); if (rr) { out.push(rr.text || ''); out.push(FA.agentRoleLine(save, p, rr) || ''); }
  });
  out.push(FA.agentOptionLine(save, p, { option: 'player' }) || '');
  // injury news (practice injuries carry a body sentence)
  [{ dayToDay: true }, { dayToDay: false, duration: '2 weeks' }, { seasonEnding: true }].forEach(function (x, i) {
    var item = News.TEMPLATES.injury(save, Object.assign({ playerId: p.id, injury: 'a sprained ankle', name: 'sprained ankle', source: 'practice' }, x));
    out.push(item.headline + ' ' + item.body);
  });
  // transaction descriptions
  ['team-option-declined', 'player-option-exercised', 'converted-10-day', 'expansion-draft', 'signed-free-agent'].forEach(function (type) {
    var tx = { id: 'tx-' + type, type: type, date: save.calendar.currentDate, playerIds: [p.id], toTeamIds: [save.userTeamId], fromTeamIds: [], money: { salary: 1000000, years: 2 },
      meta: { optionSeason: 2027, faStatus: 'UFA', season: 2027, overall: 3, first: true }, teamNames: {}, playerNames: {} };
    tx.teamNames[save.userTeamId] = 'Pronoun Checks'; tx.playerNames[p.id] = 'Pat Check';
    try { out.push(Tx.describe(save, tx, p.id).map(function (s) { return s.text || s.name || ''; }).join('')); } catch (e) { out.push('ERROR ' + e.message); }
  });
  // reputation events
  if (save.reputation) {
    Rep.record(save, 'agent', 'pronoun-agent-' + g, 'release-guarantee', { player: p });
    Rep.record(save, 'agent', 'pronoun-agent-' + g, 'flip', { player: p });
    var evs = save.reputation.agents['pronoun-agent-' + g].events;
    evs.forEach(function (e) { out.push(e.text); });
  }
  return out.filter(Boolean);
}
['F', 'M', 'none'].forEach(function (g) {
  var t = texts(g), bad = t.filter(function (s) { return !onlyOwn(s, g); }), err = t.filter(function (s) { return /^ERROR/.test(s); });
  ok(t.length >= 15 && !err.length, g + ': ' + t.length + ' texts rendered' + (err.length ? ' (' + err[0] + ')' : ''));
  ok(!bad.length, g + ': only ' + (g === 'F' ? 'she/her' : g === 'M' ? 'he/him' : 'they/them') + (bad.length ? ' — ' + bad.slice(0, 3).join(' | ') : ''));
  if (g !== 'M') ok(t.some(function (s) { return (g === 'F' ? FEMALE : NEUTRAL).test(s); }), g + ': the pronouns actually appear (' + (g === 'F' ? 'she/her' : 'they/them') + ')');
});
var inj = News.TEMPLATES.injury(save, { playerId: people.none.id, injury: 'a sprained ankle', name: 'sprained ankle', source: 'practice', dayToDay: true });
ok(inj.body === 'They are day-to-day.', 'no gender on record: "They are day-to-day." (plural verb)');

/* --- D) titles and relations ------------------------------------------------------------------ */
section('D) gendered titles and relations');
var titles = save.owners.map(function (o) { return { g: o.gender, t: o.title }; });
ok(titles.every(function (x) { return x.g === 'F' ? !/Chairman/.test(x.t) : x.g === 'M' ? !/Chairwoman/.test(x.t) : !/Chair(wo)?man/.test(x.t); }), 'owner titles match the owner (Chairman / Chairwoman / Chair)');
var rels = [];
save.players.forEach(function (p) { (p.relatives || []).forEach(function (r) { var o = save.players.filter(function (q) { return q.id === r.playerId; })[0]; if (o) rels.push({ r: r.relation, g: o.gender }); }); });
var mixed = D.createDynasty({ leagueName: 'Pronoun Check', gmName: 'Pronoun Check', inauguralYear: '2026', franchiseId: 'fr-001', seed: 'pronouns-mixed', rules: Object.assign({}, D.DEFAULT_RULES, { playerGender: 'custom', playerFemalePct: 50 }) }, F);
mixed.players.forEach(function (p) { (p.relatives || []).forEach(function (r) { var o = mixed.players.filter(function (q) { return q.id === r.playerId; })[0]; if (o) rels.push({ r: r.relation, g: o.gender }); }); });
ok(rels.every(function (x) { return x.r !== 'Sister' || x.g === 'F'; }) && rels.every(function (x) { return x.r !== 'Brother' || x.g === 'M'; }), 'a relative is named by their own gender (' + rels.length + ' relations checked)');

console.log('\n' + (checks - fails) + '/' + checks + ' checks passed' + (fails ? ' — ' + fails + ' FAILED' : ''));
process.exit(fails ? 1 : 0);
