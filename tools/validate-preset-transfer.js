#!/usr/bin/env node
/* Dev tool: moving presets between devices (scripts/presets.js exportAllText / parseAny / planImport /
   resolveImport; the UI is the main menu's Presets screen, scripts/preset-ui.js transfer).
     A  export: one file with every preset of every category, counts, a dated file name
     B  import: the file reads back exactly; a single-preset file works too; a bad preset is skipped (the
        rest still import); duplicates in the file, a newer bundle version, an empty or foreign file refuse
        cleanly; the single-preset import points a bundle to the Presets screen
     C  merging with what's on the device: new / already here / different (same ID); replace or keep both;
        names already used in a category get "(Imported)"; nothing already here is duplicated
   node tools/validate-preset-transfer.js   (~1 s) */
'use strict';
var P = require('../scripts/presets.js');
var TZ = require('../scripts/sim-tendencies.js');

var fails = 0, total = 0;
function ok(c, m) { total++; if (!c) { fails++; console.log('  FAIL ' + m); } else console.log('  PASS ' + m); }
function throwsMsg(fn) { try { fn(); return null; } catch (e) { return e.name === 'ImportError' ? e.message : 'not an ImportError: ' + e.message; } }
var T0 = new Date('2027-01-02T10:00:00Z');

var lg = P.create('league', 'Classic 90s', 'Physical league', P.defaults('league'), T0);
var lg2 = P.create('league', 'Short Season', '', Object.assign(P.defaults('league'), { rules: Object.assign(P.defaults('league').rules, { seasonGames: 58 }) }), T0);
var fr = P.create('franchises', 'My Teams', '', P.defaults('franchises'), T0);
var tzr = Object.assign({}, TZ.DEFAULTS, { tendPace: 110, tendThree: 1.3 });
var tz = P.create('tendencies', 'Pace and Space', '', P.tendencyConfig(tzr), T0);
var all = [lg, lg2, fr, tz];

console.log('A) export');
var text = P.exportAllText(all, T0), data = JSON.parse(text);
ok(data.format === 'hoops-dynasty-presets' && data.formatVersion === 1 && data.presets.length === 4, 'one file with all 4 presets, every category');
ok(data.counts.league === 2 && data.counts.franchises === 1 && data.counts.tendencies === 1, 'with counts by category');
ok(P.bundleFilename(T0) === 'hoops-dynasty-presets-2027-01-02.json', 'a dated file name (' + P.bundleFilename(T0) + ')');
var KEYS = 'category,config,createdAt,description,formatVersion,id,lastUsedAt,modifiedAt,name';
ok(data.presets.every(function (p) { return Object.keys(p).sort().join() === KEYS; }) && Object.keys(data).sort().join() === 'counts,exportedAt,format,formatVersion,presets',
  'the presets themselves and nothing else (no dynasty data)');

console.log('B) import');
var back = P.parseAny(text);
var byId = {}; back.presets.forEach(function (p) { byId[p.id] = p; });
ok(back.bundle && back.presets.length === 4 && back.skipped.length === 0, 'the file reads back: 4 presets, none skipped');
ok(all.every(function (p) { return JSON.stringify(byId[p.id]) === JSON.stringify(P.migrate(p)); }), 'exactly as exported (ids, names, descriptions, dates, settings; logos included in franchise presets)');
var one = P.parseAny(P.exportText(tz, T0));
ok(!one.bundle && one.presets.length === 1 && one.presets[0].id === tz.id, 'a single exported preset imports the same way');
var broken = JSON.parse(text); broken.presets[1] = Object.assign({}, broken.presets[1], { category: 'nonsense' }); broken.presets.push(JSON.parse(JSON.stringify(broken.presets[0])));
var part = P.parseAny(JSON.stringify(broken));
ok(part.presets.length === 3 && part.skipped.length === 2 && part.skipped.some(function (x) { return /twice/.test(x.reason); }), 'a bad preset and a repeated one are skipped, the rest still import (' + part.skipped.map(function (x) { return x.name + ': ' + x.reason; }).join('; ') + ')');
var newer = JSON.parse(text); newer.formatVersion = 2;
ok(/newer version/.test(throwsMsg(function () { P.parseAny(JSON.stringify(newer)); }) || ''), 'a file from a newer version is refused with a reason');
var empty = JSON.parse(text); empty.presets = [];
ok(/no presets/.test(throwsMsg(function () { P.parseAny(JSON.stringify(empty)); }) || ''), 'an empty preset file is refused');
var allBad = JSON.parse(text); allBad.presets = allBad.presets.map(function (p) { return Object.assign({}, p, { name: '' }); });
var m = throwsMsg(function () { P.parseAny(JSON.stringify(allBad)); });
ok(/None of the presets/.test(m || ''), 'a file where nothing is usable is refused (' + m + ')');
ok(/valid JSON/.test(throwsMsg(function () { P.parseAny('{nope'); }) || '') && /isn’t a Hoops Dynasty preset/.test(throwsMsg(function () { P.parseAny('{"format":"something-else"}'); }) || '') && /empty/.test(throwsMsg(function () { P.parseAny('  '); }) || ''),
  'not JSON, a foreign file and an empty file are refused');
ok(/Presets on the main menu/.test(throwsMsg(function () { P.parseImport(text, 'league'); }) || ''), 'the one-at-a-time import (New Dynasty › Manage) points a multi-preset file to Presets on the main menu');

console.log('C) merging with this device');
var edited = JSON.parse(JSON.stringify(lg)); edited.config.rules.seasonGames = 70; edited.modifiedAt = '2027-01-03T00:00:00.000Z';
var other = P.create('tendencies', 'Pace and Space', 'made on this device', P.tendencyConfig(TZ.DEFAULTS), T0);   // same name, different preset
var device = [edited, lg2, other];
var plan = P.planImport(back.presets, device), st = {};
plan.forEach(function (x) { st[x.preset.name] = x.status; });
ok(st['Classic 90s'] === 'conflict' && st['Short Season'] === 'same' && st['My Teams'] === 'new' && st['Pace and Space'] === 'new', 'sorted into new / already here / different: ' + JSON.stringify(st));
var keep = P.resolveImport(plan, 'keep', device, T0);
var kc = keep.filter(function (p) { return p.category === 'league'; })[0];
ok(keep.length === 3 && !keep.some(function (p) { return p.id === lg2.id; }), 'what is already here unchanged is not imported again (' + keep.length + ' to store)');
ok(kc && kc.id !== lg.id && kc.name === 'Classic 90s (Imported)' && kc.lastUsedAt === null, 'keep both: the file’s version becomes a separate preset (“' + (kc && kc.name) + '”, a new ID)');
var kt = keep.filter(function (p) { return p.category === 'tendencies'; })[0];
ok(kt && kt.id === tz.id && kt.name === 'Pace and Space (Imported)', 'a name already used in that category gets “(Imported)” (“' + (kt && kt.name) + '”)');
var rep = P.resolveImport(plan, 'replace', device, T0), rc = rep.filter(function (p) { return p.category === 'league'; })[0];
ok(rc && rc.id === lg.id && rc.name === 'Classic 90s' && rc.config.rules.seasonGames === lg.config.rules.seasonGames, 'replace: the file’s version takes the same ID and name');
var twice = P.resolveImport(P.planImport(keep, device.concat(keep)), 'keep', device.concat(keep), T0);
ok(twice.length === 0, 'importing the same file again adds nothing');
var taken = [P.create('league', 'Classic 90s', '', P.defaults('league'), T0), P.create('league', 'Classic 90s (Imported)', '', P.defaults('league'), T0)];
var n3 = P.resolveImport(P.planImport([lg], taken), 'keep', taken, T0)[0];
ok(n3.name === 'Classic 90s (Imported 2)', 'and the next free name after that (“' + n3.name + '”)');
var tzOnly = P.resolveImport(P.planImport([lg], [other]), 'keep', [other], T0)[0];
ok(tzOnly.name === 'Classic 90s', 'names only clash within a category');
ok(keep.concat(rep).every(function (p) { return P.validate(p).valid; }), 'every preset to store is valid');

console.log(fails ? fails + ' of ' + total + ' preset-transfer checks FAILED' : 'All ' + total + ' preset-transfer checks passed');
process.exit(fails ? 1 : 0);
