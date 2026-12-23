/* ==========================================================================
   HOOPS DYNASTY — draft-pick protections (pure: no DOM, no save mutation)
   The rules of a protected pick, shared by the pick book and trades
   (scripts/trades.js), the draft (scripts/draft.js) and the UI.

   A protection is attached when a team trades its own unprotected pick
   (League Rules › Draft & Lottery › Pick Protections on). It travels with the
   pick when the new owner trades it on, can't be edited afterwards, and is
   cleared if the original team gets the pick back.

   Spec (stored on the pick: pick.protection, null = unprotected):
     { kind: 'top' | 'lottery',
       n:     protected positions within the pick's round (kind 'top'; 1..teams-1),
       carry: drafts the obligation rolls over to when the pick lands protected (0–3),
       final: 'void' | 'unprotected'  what happens once the rollovers are used up:
              the obligation ends, or the next draft's pick conveys unprotected }
   'lottery' (first round only): protected when the original team is one of
   that draft's lottery teams (League Rules › lottery eligibility).

   Resolution (draft.js, once the order is official): a pick outside its
   protected range conveys to its owner; inside, it returns to the original
   team and, with carry left, the original team's same-round pick of the next
   draft passes to the owner carrying the same protection with one rollover
   fewer (carry 0 + final 'unprotected': that next pick conveys unprotected).

   Encumbrance: while an obligation is open, every later pick it could still
   claim (the next `carry` drafts, plus one for final 'unprotected') belongs
   to it and can't be traded by the original team.

   HDPickProtections
     KINDS, PRESETS (top 1/3/5/10, lottery), CARRY (the "if protected" choices)
     normalize(spec) -> spec | null      validate(spec, ctx) -> text | null
     label(spec) / short(spec) / carryText(spec)
     covers(spec, slot, inLottery) -> bool
     claimYears(year, spec) -> [year]   (the later drafts an obligation may claim)
     outcomes(year, spec) -> [year | null]  (the draft it conveys in; null = never)
     conveyChance(spec, slotWeights, lotteryTeams) -> 0..1 for one draft
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDPickProtections = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KINDS = ['top', 'lottery'];
  var MAX_CARRY = 3;
  var PRESETS = [
    { id: 'none', label: 'Unprotected' },
    { id: 'top-1', label: 'Top-1 protected', spec: { kind: 'top', n: 1 } },
    { id: 'top-3', label: 'Top-3 protected', spec: { kind: 'top', n: 3 } },
    { id: 'top-5', label: 'Top-5 protected', spec: { kind: 'top', n: 5 } },
    { id: 'top-10', label: 'Top-10 protected', spec: { kind: 'top', n: 10 } },
    { id: 'lottery', label: 'Lottery protected', spec: { kind: 'lottery' }, firstRound: true },
    { id: 'custom', label: 'Custom range (top N)' }
  ];
  // "If it lands protected": rollovers and what happens after the last one
  var CARRY = [
    { id: '0-void', carry: 0, final: 'void', label: 'The obligation ends' },
    { id: '0-unprotected', carry: 0, final: 'unprotected', label: 'Next draft’s pick conveys unprotected' },
    { id: '1-void', carry: 1, final: 'void', label: 'Rolls over 1 draft, then ends' },
    { id: '1-unprotected', carry: 1, final: 'unprotected', label: 'Rolls over 1 draft, then unprotected' },
    { id: '2-void', carry: 2, final: 'void', label: 'Rolls over 2 drafts, then ends' },
    { id: '2-unprotected', carry: 2, final: 'unprotected', label: 'Rolls over 2 drafts, then unprotected' },
    { id: '3-void', carry: 3, final: 'void', label: 'Rolls over 3 drafts, then ends' },
    { id: '3-unprotected', carry: 3, final: 'unprotected', label: 'Rolls over 3 drafts, then unprotected' }
  ];

  function int(v) { var n = Number(v); return Number.isInteger(n) ? n : NaN; }

  /** A clean spec, or null for unprotected / anything unreadable. */
  function normalize(spec) {
    if (!spec || typeof spec !== 'object' || KINDS.indexOf(spec.kind) === -1) return null;
    var out = { kind: spec.kind, carry: Math.max(0, Math.min(MAX_CARRY, int(spec.carry) || 0)), final: spec.final === 'unprotected' ? 'unprotected' : 'void' };
    if (spec.kind === 'top') { out.n = int(spec.n); if (!(out.n >= 1)) return null; }
    return out;
  }

  /**
   * Problems with a protection for a pick. ctx = { round, teams (league size) }. -> text | null
   */
  function validate(spec, ctx) {
    var s = normalize(spec), N = (ctx && ctx.teams) || 30, round = (ctx && ctx.round) || 1;
    if (!spec) return null;
    if (!s) return 'That protection isn’t one the game supports.';
    if (s.kind === 'lottery' && round !== 1) return 'Lottery protection applies to first-round picks only.';
    if (s.kind === 'top' && (s.n < 1 || s.n > N - 1)) return 'A protected range must be 1–' + (N - 1) + ' picks (a whole round can’t be protected).';
    return null;
  }

  function carryText(spec) {
    var s = normalize(spec);
    if (!s) return '';
    if (!s.carry) return s.final === 'unprotected' ? 'if protected, the next draft’s pick conveys unprotected' : 'if protected, the obligation ends';
    return 'if protected, rolls over ' + s.carry + (s.carry === 1 ? ' draft' : ' drafts') + ', then ' + (s.final === 'unprotected' ? 'unprotected' : 'ends');
  }
  /** "Top-5 protected" / "Lottery protected" / "Unprotected". */
  function short(spec) {
    var s = normalize(spec);
    if (!s) return 'Unprotected';
    return s.kind === 'lottery' ? 'Lottery protected' : 'Top-' + s.n + ' protected';
  }
  /** Full terms: "Top-5 protected (if protected, rolls over 1 draft, then unprotected)". */
  function label(spec) {
    var s = normalize(spec);
    return s ? short(s) + ' (' + carryText(s) + ')' : 'Unprotected';
  }

  /** Is a pick at `slot` (position within its round) protected? */
  function covers(spec, slot, inLottery) {
    var s = normalize(spec);
    if (!s) return false;
    return s.kind === 'lottery' ? !!inLottery : slot >= 1 && slot <= s.n;
  }

  /** Later drafts an obligation on the `year` pick may still claim. */
  function claimYears(year, spec) {
    var s = normalize(spec), out = [];
    if (!s) return out;
    var last = year + s.carry + (s.final === 'unprotected' ? 1 : 0);
    for (var y = year + 1; y <= last; y++) out.push(y);
    return out;
  }
  /** Every draft the obligation could convey in (null: it may end without conveying). */
  function outcomes(year, spec) {
    var s = normalize(spec);
    if (!s) return [year];
    var out = [year].concat(claimYears(year, s));
    if (s.final === 'void') out.push(null);
    return out;
  }

  /**
   * Chance a protected pick conveys in this draft. slotWeights: probabilities by position within
   * the round (index 0 = first pick); lotteryTeams: how many of those positions are lottery spots
   * (a lottery-protected pick is protected exactly when its team is one of them).
   */
  function conveyChance(spec, slotWeights, lotteryTeams) {
    var s = normalize(spec);
    if (!s) return 1;
    var lim = s.kind === 'lottery' ? (lotteryTeams || 0) : s.n, kept = 0;
    for (var i = 0; i < slotWeights.length && i < lim; i++) kept += slotWeights[i];
    return Math.max(0, Math.min(1, 1 - kept));
  }

  /** A preset id for a spec (the UI's select), or 'custom'. */
  function presetOf(spec) {
    var s = normalize(spec);
    if (!s) return 'none';
    if (s.kind === 'lottery') return 'lottery';
    var p = PRESETS.filter(function (x) { return x.spec && x.spec.kind === 'top' && x.spec.n === s.n; })[0];
    return p ? p.id : 'custom';
  }
  function carryOf(spec) { var s = normalize(spec); return s ? s.carry + '-' + s.final : '0-void'; }

  return {
    KINDS: KINDS, MAX_CARRY: MAX_CARRY, PRESETS: PRESETS, CARRY: CARRY,
    normalize: normalize, validate: validate, label: label, short: short, carryText: carryText,
    covers: covers, claimYears: claimYears, outcomes: outcomes, conveyChance: conveyChance,
    presetOf: presetOf, carryOf: carryOf
  };
});
