# CLAUDE.md — Hoops Dynasty

**Before any significant change, read [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md).** It covers the architecture, feature status, the simulation engine, design decisions and current state. Then read the header comment of every module you touch; the headers are the specs.

## What this is
A browser basketball dynasty/GM game built with vanilla JS, HTML and CSS. There's no build step and no framework. UMD modules in `scripts/` expose `HD*` globals and are loaded in order by `index.html`. Saves use IndexedDB through `scripts/save-manager.js`. The site deploys to GitHub Pages on every push to `main`. The Python files at the root are an unused legacy prototype.

## Run and test
- Run: serve the repo root statically (`python3 -m http.server`) and open `index.html`.
- Fast checks: `node tools/validate-sim.js`, `node tools/validate-pbp.js`, `node tools/validate-broadcast.js`, `node tools/validate-playoffs.js`, `node tools/validate-summary.js`, `node tools/validate-financial-rules.js`, `node tools/validate-inflation.js`, `node tools/validate-all-star-rules.js` `node tools/validate-shot-defense.js`, `node tools/validate-defense-stats.js`, `node tools/validate-scheduling-methods.js`, `node tools/validate-post-rebound.js` (~30 s), `node tools/validate-foul-game.js` (~40 s), `node tools/validate-two-for-one.js` (~40 s), `node tools/validate-foul-up3.js` (~30 s), `node tools/validate-defense-clock.js` (~40 s), `node tools/validate-zone.js` (~90 s), `node tools/validate-full-court-press.js` (~2 min), `node tools/validate-box-and-one.js` (~80 s), `node tools/validate-mismatch-hunt.js` (~70 s), `node tools/validate-late-clock.js` (~50 s), `node tools/validate-preset-transfer.js` (~1 s) and `node tools/validate-defense.js` (~80 s).
- Slower checks (30–60 s each): `validate-condition.js`, `validate-schedule.js`, `validate-generation.js`, `validate-ratings.js`, `check-franchises.js`, `validate-draft-rules.js`, `validate-pick-protections.js`, `validate-pick-swaps.js`, `validate-draft-longterm.js`, `validate-all-star-selection.js`, `validate-all-star-contests.js`, `validate-tendencies.js`, `validate-shot-quality.js` (~3 min), `validate-sim-test.js`, `validate-family.js` (~2 min), `validate-maternity.js` (~4 min), `validate-deaths.js` (~4 min), `validate-league-events.js` (~5 min), `validate-commissioner.js` (~3 min), `validate-no-divisions.js` (~1 min), `validate-personnel-seasons.js` (3–5 min), `validate-financial-rules.js --season` (~80 s), `validate-financial-seasons.js` (~4 min; `--quick` ~3 s).
- For UI changes, also check in a browser (Playwright/Chromium). Check all three display modes, Extra Large text, and a phone width.

## Rules
- Make targeted changes, not rewrites. Don't expand features or add unrequested settings, stats, attributes or tendencies.
- Reuse the authoritative modules: `season.js` (dates), `schedule.js` (games), `standings.js`, `stats.js`/`career-stats.js`, `contracts.js`, `transactions.js`, `rating-config.js`, and `HDEngine` (the only sim).
- Never fabricate data. Show "—" or "unavailable" instead.
- Saves must stay backward-compatible. Bump `SCHEMA_VERSION` in `dynasty.js` and add a `MIGRATIONS` step.
- Engine changes that consume `st.rng` must be gated behind a new engine `VERSION` (or use a separate stream), so completed games still replay identically.
- Play-by-play text is derived by `HDPlayByPlay`, never stored.
- UI must use the `styles/theme.css` tokens and rem units. Keep the Original, Dark and Light modes and the text-size preference working, on both desktop and mobile.
- Logic belongs in model modules (no DOM). Rendering goes through `HDDom.el` with `textContent`.

## Workflow
- Work on the assigned `claude/...` branch. Always open a PR after pushing. Never merge without the user's explicit OK.
- No model names in commits, PRs or code.
- GitHub is reachable only through `gh api` REST; GraphQL and `gh pr` don't work here.
- Update `PROJECT_CONTEXT.md` (§3 feature status and §6 current state) when a feature lands.
