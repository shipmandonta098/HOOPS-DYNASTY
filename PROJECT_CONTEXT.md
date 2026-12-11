# Hoops Dynasty — Project Context

Compiled 2026-12-05 from the code on `main` at `78024a0` (the PR #48 merge). It reflects what the code actually does. Planned items are labeled as planned. When this file and the code disagree, the code wins, and this file should be fixed.

---

## 1. Project Overview

**Concept.** Hoops Dynasty is a single-player basketball franchise ("dynasty") management game that runs in the browser. You create a league, take over one franchise as its general manager, and run it season after season. You set rotations, play or simulate games, follow standings and stats, and deal with contracts, morale and ownership.

**Goals.**
- A deep, believable front-office simulation.
- Every number comes from real systems. Nothing is invented for display.
- Deterministic generation, so the same seed gives the same league.
- One authoritative source for each kind of data.

**Technical stack.**
- Plain HTML, CSS and vanilla JavaScript. There is no framework, no bundler and no build step.
- `index.html` loads about 60 UMD modules in order with `<script>` tags. Each module exposes a browser global (`HDEngine`, `HDSchedule`, `HDSaves`, and so on) and also works with Node `require()` for tools and tests.
- Storage: IndexedDB, with a localStorage fallback (see §2.5).
- Deploy: GitHub Pages via `.github/workflows/pages.yml`, which uploads the repo as static files on every push to `main`.
- Node scripts in `tools/` handle validation. There is no npm `package.json` and no test runner; each `tools/*.js` file runs directly with `node`.
- The Python files at the root (`main.py`, `title_screen.py`, `theme.py`, `requirements.txt` with rich and pyfiglet) are the original terminal title-screen prototype. The web game doesn't use them. They're legacy and untouched since the early commits.

**Status.**
- Playable through full seasons: create a dynasty, play or simulate every game, go through the postseason, then roll over to the next season.
- Free agency is built (Free Agents section: pool, negotiation, signings, offseason market). Trades, the draft and staff management are **not built**; Front Office is still a placeholder.

**Design philosophy.**
- Authoritative sources: one module owns each dataset, and everything else reads from it.
- No fabricated data: show "—" or "unavailable" instead of an invented number.
- Deterministic seeded RNG.
- Saves must stay backward-compatible through migrations.
- Text is derived from structured data, never stored.
- Make targeted changes instead of rewrites.

---

## 2. Architecture

### 2.1 Repository structure
```
index.html            all screens' markup + inline page router (title, settings, new/load dynasty, in-game shell)
scripts/              ~61 JS modules (~21.8k lines). Model modules have no DOM; *-ui.js modules render.
styles/               22 CSS files; theme.css holds the tokens for all three display modes
data/                 static data: franchises (30 + 13 expansion), owners, nationalities, name pools (male/female),
                      colleges, geo (cities/coords for travel), contract rules, rating config
assets/logos/         franchise primary/secondary logos
tools/                Node validators (see §6.7) + build-logos, check-franchises, demo-action-chain
.github/workflows/    pages.yml (GitHub Pages deploy)
*.py, requirements.txt  legacy terminal prototype (unused)
```

### 2.2 Key files
| Area | Files |
|---|---|
| Boot, routing, title screen | `index.html` (inline script, about lines 1159–1619) |
| Display preferences | `scripts/preferences.js` (HDPrefs, loaded first and blocking), `scripts/settings.js`, `styles/theme.css` |
| Save model, schema, migrations | `scripts/dynasty.js` (HDDynasty: `SCHEMA_VERSION = 34`, `MIGRATIONS`, `createDynasty`, `validateDynasty`, rules) |
| Storage | `scripts/save-manager.js` (HDSaves: the **only** code that touches dynasty storage) |
| In-game shell and nav | `scripts/game-shell.js` (HDGameShell: `SECTIONS`, top bar, Advance menu) |
| Calendar | `scripts/season.js` (HDSeason: the only place dates are built, parsed and formatted) |
| Schedule | `scripts/schedule.js` (HDSchedule: the single authoritative game list, postseason, `recordResult`) |
| Playoffs | `scripts/playoffs.js` (HDPlayoffs: the bracket model, derived, no DOM), `scripts/playoffs-ui.js` (HDPlayoffsUI), `styles/playoffs.css` |
| Simulation | `scripts/game-engine.js` (HDEngine), `scripts/game-sim.js` (HDGameSim: the integration path), `scripts/game-log.js` (HDGameLog) |
| Play-by-play / Watch Live | `scripts/play-by-play.js` (HDPlayByPlay), `scripts/watch-live.js` (HDWatchLive), `scripts/game-summary.js` (HDGameSummary: the Summary tab's model, no DOM) |
| Players | `roster.js`, `player-ratings.js` + `data/rating-config.js`, `player-attributes.js`, `player-identity.js`, `player-bio.js`, `player-career.js`, `player-mental.js`, `player-tendencies.js`, `portraits.js` |
| Condition | `energy.js` (HDEnergy), `morale.js` (HDMorale), `morale-ui.js` |
| Teams and staff | `coaches.js`, `coaching-staff.js`, `rotations.js`, `rotations-ui.js`, `ownership.js`, `owner-welcome.js` |
| Results data | `standings.js`, `stats.js` (season totals), `career-stats.js`, `transactions.js`, `contracts.js`, `finance.js`, `franchise-finance.js` (team cash, hype, attendance, tickets, ledgers), `news.js` |
| Free agency | `scripts/free-agency.js` (HDFreeAgency: pool, status, demands, signing rules, offers, offseason market; no DOM), `scripts/free-agents-ui.js` (HDFreeAgentsUI), `styles/free-agents.css` |
| Dynasty setup | `new-dynasty.js`, `league-editor.js`, `teams.js`, `presets.js`, `preset-store.js`, `preset-ui.js`, `recent-names.js`, `load-dynasty.js` |
| All-Star | `all-star.js`, `all-star-ui.js` |
| Not wired in | `scripts/action-chain.js` (a standalone demo of scripted action chains, used by `tools/demo-action-chain.js` only, not loaded by `index.html`); `scripts/outlet-transition.js` (a standalone outlet-pass and transition model after defensive rebounds, with its own mock test: `node scripts/outlet-transition.js`; it uses inputs the game doesn't have yet, such as vision, hands, crash count and transition defense focus) |

### 2.3 Routing and navigation
- **Top-level screens** use `body[data-screen]` and live in `index.html`: title, settings, new-dynasty, load-dynasty, owner-welcome, and dashboard (the in-game shell).
- The title menu's `ACTIONS` map covers Continue (the most recently played save), New Dynasty, Load Dynasty and Settings. **How to Play** only shows a "coming soon" toast.
- The **in-game shell** (`game-shell.js` `SECTIONS`) has: Dashboard, Roster, Rotations, Schedule, Standings, Playoffs, Stats, League *(placeholder)*, Front Office *(placeholder)*, Finances, Owner, Team Management and Settings. To add a section, add one entry with `render(container, save, ctx)`.
- Navigation is a sidebar on desktop and a slide-out drawer on phones. The top bar has the sim controls (Advance Day / Week / Month / to a milestone / to Next Season).
- Player and coach profiles open as a full-screen dialog (`player-profile.js`, `coach-profile.js`) from any player name.
- Watch Live / Game Center is its own view (`watch-live.js`).

### 2.4 State management
- There's one in-memory **save object** (the active dynasty), and the shell renders every section from it. There's no reactive store: modules mutate the save through their own APIs, and the shell persists it through HDSaves (Save & Exit, plus saves after sim actions).
- Derived data, such as standings, per-game stats, payroll, morale and play-by-play text, is computed on demand and never stored twice. Standings are cached per season using a results fingerprint.
- Device-level preferences (theme, text size, Watch Live speed, recent names) live in localStorage, separate from saves.

### 2.5 Persistent storage and saves
- **IndexedDB** database `hoops-dynasty` (v1) has two stores: `dynasties` (the full save) and `summaries` (the card data). Both are written in a single transaction, and a write only resolves after the transaction commits.
- **Fallback:** localStorage keys `hoopsDynasty.dynasty.<id>` plus the index `hoopsDynasty.dynasties`.
- **Legacy:** a single-save `hoopsDynasty.save` is migrated on first start, then renamed to `.legacy`.
- **Export/import:** JSON files via `HDDynasty.exportPayload/parseExport`. Import modes are new, replace and separate.
- **Presets** are stored separately (`preset-store.js`) and only ever hold creation templates.
- **Schema:** `SCHEMA_VERSION = 34` (34: hardship rule defaults in `league.rules`, `save.hardship` created on first use; 33: `awards`, season award races and results; 32: franchise finances; 26: `gameHighs`, the profile's Game Highs, filled once from the box scores the save still keeps; 25: game length, a missing or invalid quarter length becomes 12 and overtime 5, explicit lengths kept; 24 added `leagueStats`, the Stats section database, filled once from career stats, the game log and the schedule). `MIGRATIONS[n]` upgrades a save from version n to n+1. Unknown top-level keys are preserved. Note that the doc comment at the top of `dynasty.js` still says "schemaVersion 7"; that's stale, and the constant is the truth.

### 2.6 Data model (top-level save keys)
`id, schemaVersion, createdAt/updatedAt/lastPlayedAt, league{name, foundedYear, conferences, teamIds, rules}, gm, calendar{startYear, seasonYear, seasonLabel, phase, currentDate}, onboarding, userTeamId, teams[], owners[], players[], rosterHistory[], lineups, standings, stats{season}, finances, schedule{version, seasons{}}, gameLog{games, live}, careerStats, gameHighs, contracts, transactions, news, coaches, rotations, morale, freeAgents[], freeAgency{version, seed, initialized, talks}`, and others. Free agents are ordinary player records (teamId null) kept in `freeAgents`, like `retiredPlayers`, so roster code never sees them. Each module documents its own shape in its header comment, and those headers are reliable apart from the dynasty.js version number.

Player fields come from several modules:
- `roster.js`: id, teamId, position, age, overall, potential, archetype, jersey, height, portrait
- `player-identity.js`: names, nationality, birthplace, college, pathway
- `player-bio.js`: weight, birthDate, experience
- `player-career.js`: draft, debut, relatives
- `player-attributes.js`: `attributes` (20 keys)
- `player-mental.js`: `mental` and `traits`
- `player-tendencies.js`: `tendencies` (24 keys)
- `morale.js`: `personality`
- `energy.js`: `condition` (energy, morale, log)

### 2.7 How the systems connect
```
New Dynasty ─▶ HDDynasty.createDynasty ─▶ roster/identity/ratings/contracts/coaches/owners/schedule ─▶ HDSaves
Advance / Simulate / Watch Live ─▶ HDGameSim.start ─▶ HDEngine (snapshot → events)
   └─▶ HDGameSim.finish (atomic, idempotent):
         HDGameLog.record (box + replay snapshot) ─▶ HDSchedule.recordResult (score, standings, series)
         ─▶ HDStats (season totals) ─▶ HDCareerStats.recordGame ─▶ HDEnergy.afterGame ─▶ HDNews.record
Day change ─▶ HDEnergy.recover, contracts payday accrual, phase transitions (preseason→regular→playoffs→offseason)
Season end ─▶ HDGameSim.startNextSeason (archive rosters, age, expire and re-sign contracts, reset, new schedule)
```

---

## 3. Implemented Features

Status key: ✅ fully functional · 🟡 partial · 🔲 placeholder or unfinished · 📋 planned only

| Feature | Status | Notes |
|---|---|---|
| Title screen | ✅ | Broadcast-style menu, news ticker, Continue/New/Load/Settings. **How to Play** is 🔲 (toast only). |
| Settings (global) | ✅ | Display mode Original/Dark/Light and text size Small/Medium/Large/Extra Large via HDPrefs; applied before first paint. |
| Dynasty creation | ✅ | Three-step wizard: League Setup → Select Franchise (conference filter, Randomize, Customize League editor) → Confirm. Owner Welcome screen is shown once. |
| League rules | ✅ | Season games 82/72/58/41/29; playoff format 16 / 20 with play-in / 8; series 7/5/3; difficulty; roster 13–17; player gender (men, women, mixed); cap and tax; preseason on/off and count; Game Length: quarter 1–12 minutes and overtime 1–5 minutes (`gameLength(rules)` is the one authority: engine periods, rotation pool 5 × 4 × quarter, labels; in season it asks for confirmation and applies from the next game, rescaling saved rotations for review); shot clock 20/24/30; foul limit 5/6; schedule format; back-to-backs; calendar length; All-Star break; holiday games; travel optimization; density rules. Rules can be edited in-game (Settings), and some take effect next season (`applyPendingRules`). **Difficulty is stored but has no effect** because there's no trade AI or owner evaluation yet. |
| League and franchise presets | ✅ | Save, export and import reusable templates for steps 1 and 2. |
| Franchise customization | ✅ | Edit, delete or add teams, logos (data URLs/paths), colors, divisions, expansion franchises. |
| Team Management (in-game) | ✅ | Game shell → Team Management: the setup team editor (`league-editor.js` manage mode, `team-management.js`) with a switcher for any team. `HDDynasty.updateTeam` validates and saves. Name, abbreviation, arena, logos and colors change anytime and update the current season's schedule identity (past seasons keep theirs). City or relocation, population and division only change before the current season's first game, and the season's schedule is regenerated. No news item is published for in-game rebrands or relocations. |
| Save management | ✅ | Multiple dynasties, load screen with cards, export/import, delete, legacy migration, quota/error reporting. |
| GM dashboard | ✅ | Default section: record, conference rank, team stat categories with ranks, news, owner snapshot. |
| Player generation | ✅ | Seeded; overall distribution bands; archetypes; overall computed from attributes; potential by age; identity generated independently of ratings. |
| Attributes, ratings, tendencies | ✅ | 20 attributes, 4 mental, 4 personality traits, 24 tendencies, all 0–100. One shared rating color scale (`ratings.js`). |
| Player profiles | ✅ | Bio (flags, birthplace, draft, debut, relatives), ratings, tendencies, morale, career stats, Game Highs, finances, transactions. Coach profiles too. Game Highs (`game-highs.js` model, `game-highs-ui.js`): best single game per category by season and a Career row (best single game, never a sum), for Regular Season / Playoffs / Play-In / Preseason separately; values open the game's Summary (a list when the high was reached in several games); bold = the league's best single game ("so far" while the season is open); notes when pruned box scores make highs incomplete. |
| Career stats | 🟡 | Per Game / Totals / Per 36 / Advanced by season × competition × team. Advanced includes Win Shares (OWS / DWS / WS / WS/48, Basketball-Reference method with Oliver's points produced, possessions and DRtg), BPM 2.0 (OBPM / DBPM / BPM) and VORP, all in `career-stats.js` (documented choices where bpm2.html gives no formula; average lead recorded per game via `leadFromState`). The awards structure exists, but **nothing awards anything** (`addAward` is never called). |
| Contracts and finances | ✅ | Full contract model (guarantees, options, dead money, paydays and earnings), payroll, cap and tax display. Free-agent negotiation exists (see Free agency); player extensions are negotiated from Free Agents → Re-sign (see Free agency); no extensions for players with more than a season left. **Salary guarantees and 10-day terms** (schema 34): each season of a standard deal is fully, partially (10–90%) or non-guaranteed, separate from options; a non-full season vests on the league guarantee date (Jan 10 of the season's second calendar year, `HDContractRules.guaranteeDate`) via `vestGuarantees` in `advanceDate` (logged 'Guarantee Activated'); signed after the date it is guaranteed at once. Releases owe earned money plus the unearned guaranteed part (`earnedTo`: regular-season days elapsed, from the signing date for a mid-season deal); cap hits are never reduced. A deal signed mid-season gets no back pay: its season's money is spread over the paydays left. 10-day contracts (`c.term`) are paid by the day at the prorated minimum and expire through the calendar (`endTerm`). Designations G / PG / NG / 10D / H10D (`HDContracts.designation`, `HDFinancesUI.OPTION_KINDS`) show in the profile's Current Contract, Team Contracts, Payroll Overview, the roster's Thru column, Rotations and the Free Agents lists. **Franchise finances** (schema 32, `franchise-finance.js` model, `team-finances-ui.js`, `styles/team-finances.css`): every team has cash (carried between seasons), fan hype 0–100, a franchise legacy and a ticket price; per-season ledgers of revenue (tickets, concessions, playoff gate, broadcasting, sponsorship, merchandise) and expenses (player salaries and dead money as the contracts actually pay them, luxury tax at the close, staff, arena, travel, operations), booked per game and per payday; attendance (capacity-capped, seeded noise, price elasticity, opponent, rivalry, weekday, stars, playoffs) with league ranks; a ticket-price slider with projections and a recommended price; payroll vs salary floor (90% of the cap, configurable) / cap / tax with status chips; a frozen season history. See §6.1. |
| Free agency | ✅ | Free Agents section (`free-agency.js` model, `free-agents-ui.js`, `styles/free-agents.css`, schema 27). Initial pool of about 2 per team built with the normal player pipeline, overall bands 76–80 1% / 70–75 9% / 65–69 20% / 60–64 30% / 50–59 30% / 40–49 10% (generated players only, never above 80). Available tab: team overview (roster, payroll, cap, cap space, tax, min / max), filters, sort, paging, stats from this or the most recent season. Upcoming tab: expiring deals and pending player / team options with projected UFA / RFA. UFA / RFA from the contracts (RFA = expired rookie-scale deal; other teams can only make an offer sheet, see Offer sheets). Signing needs a roster spot (or a release in the dialog), cap room, the minimum exception (minimum, ≤2 years) or Bird rights; negotiation is salary (slider over the legal range), years and an offered role (Franchise Player / Starter / Sixth Man / Rotation Player / Developmental Prospect / Reserve, the morale ROLE_CATALOG ids). Each free agent has a stored desired role (`p.fa.role`, from league standing, last season's minutes and starts, age, potential, experience, personality, loyalty, seeded variation). He weighs all three: a private floor near the ask, raised by years mismatch (per-player weight) and a smaller role (gap × personality/age flexibility), lowered by a bigger role; a severe role gap is refused at any price; rejections give the main reason. After 4 refusals he stops talking for 7 days. The agreed role is stored as `player.promise` and replaces his expected role in morale (`roleExpectation`), so the existing playing-time factor, complaints and trade requests hold the team to it (×1.3 for a broken promise, neutral until games are played); the lineup is never changed for him. Roster-fit warnings (established starter, crowded rotation, existing promises) are advice only. **Contract options** (schema 29): No Option / Player Option / Team Option on the final season (2+ years, above the minimum; e.g. 3+1 PO), shown PO green / TO blue with structure, guaranteed, optional and maximum money and the free-agency year. A PO lowers his price (more with leverage, upside, age); a TO raises it (veterans and players with leverage more; prospects and easygoing players less) and a few with high leverage refuse any TO; seeded per player. Options feed the existing contract data, so profile, Contract History, finances, transactions and Upcoming show them. Option decisions at rollover are contextual and seeded: players opt out of a PO when the market pays clearly more (young players and competitors on losing teams lean out, older players keep the money); CPU teams keep a TO for value, rotation rank and young upside, and decline aging, overpaid or tax-straining players; the user's TOs are still exercised automatically (no decision screen). CPU deals use options selectively (`cpuStructure`: PO only for players with leverage, TO for prospects, veterans, depth and tax-tight teams; never on minimum or 1-year deals; roughly 1 in 10 deals) and run through the same `evaluate` (a TO he balks at is paid for within the room or dropped). **Agents**: each player has a persistent fictional agent (`player.agentId`, a seeded list of 28 in `save.freeAgency.agents`, shared clients, a few with big lists); the agent speaks in the negotiation (opening position, role and option views, refusals with the main reason plus what would work, acceptance), in the third person with seeded variants. No agency simulation. Signings write the contract, transaction log and news. At rollover: options decided, CPU teams re-sign or let players go, old free agents may retire, CPU rosters refill from the pool. **Waivers and buyouts** (schema 30): releasing a player under contract (the profile's Roster Moves, or the negotiate dialog) puts him on waivers for 2 days (`p.fa.waivers`); he can't be signed meanwhile. Claims are settled daily in `HDGameSim.advanceDay` (own seeded streams) and at the rollover: worst record first (team strength before 10 games); a claim needs a roster spot and cap room or a minimum-level salary; the claiming team takes over the contract and the old team's dead money from that season on is cleared. The user claims from the Free Agents **Waivers** tab; CPU teams claim a player who'd be in their top 12 at a fair salary, and a full CPU roster cuts its worst, cheap-to-release player (≥4 OVR worse) to make room. Unclaimed players clear into the pool; dead money stays. **Buyouts** (profile → Buy Out): the user offers part of the remaining guaranteed money; the agent accepts above a seeded floor (less when the market wants him, an older player on a losing team or an unhappy one is more willing, firmer after refusals) and names his number on a refusal; accepted buyouts become dead money and the player goes through waivers. **In season** (`cpuMoves`, daily): CPU teams fill open spots from the pool, occasionally swap their worst cheap player for a clearly better free agent, and losing teams buy out a veteran or two after the trade deadline (see §6.1). **Extensions / re-signing** (Free Agents → Re-sign): your players in the last season of their deals, with asking terms moved by morale (`HDMorale.contractOutlook`: a home discount when happy, more when unhappy; an unhappy player may refuse to talk and test free agency) and their outlook; the negotiate dialog in extension mode (the deal starts next season, Bird rights: no cap or roster check, same salary / years / role / option decision, refusals, counter and role promise) writes `HDContracts.extend` (an 'extension' transaction). Unextended players reach free agency at the rollover with your Bird rights (RFA rights for rookie-scale deals); the advance-to-next-season confirmation lists them. If expirations leave your roster under 8, the best available players are signed to 1-year minimum deals (reported after the rollover). **Offer sheets** (schema 31, see §6.1): another team's RFA signs an offer sheet (cap room or minimum, no options) and his team has 2 days to match; CPU teams decide in context, you decide on yours from the Offer Sheets tab; CPU teams make sheets too. **Contract types** (schema 34, see §6.1): the negotiate dialog has a Contract Type selector (Standard / 10-Day / Hardship 10-Day, each only when eligible, with the reason when not), a Salary Guarantee selector (fully / partially with a % slider / non-guaranteed) the agent prices by leverage, a 10-day panel (signing date, earliest expiration, games in the term, prorated pay, cap charge, previous 10-days) and the expanded financial summary (maximum, guaranteed, non-guaranteed, conditional option money, cap hit this season, cap space after, expiration, guarantee deadline). Your 10-day players are listed in Re-sign with a Sign Standard Contract action. Hardship exceptions are built but unavailable: the game has no injury system. Not built: the draft (so no undrafted class), qualifying offers. |
| Transactions | 🟡 | Append-only log; pre-dynasty history is reconstructed; profile section works. **Trades, waivers and signings can't be initiated** because there's no UI or AI. |
| Rotations | ✅ | Minute matrix (5 × game length), positions, Starters/Bench/Closing units, foul aggression, garbage time, coach-recommended minutes, coverage check, feedback. An invalid rotation falls back to the coach default. |
| Morale and energy | ✅ | Morale 0–100 from role, team success, market, locker room, and personality. Energy drains in-game (engine v3) and recovers overnight (stamina, age, durability, load, travel). Morale events from future systems aren't generated yet. |
| Schedule generation | ✅ | NBA-style or balanced formats, back-to-back targets, density rules, travel optimization, Christmas games, All-Star break, trade deadline marker, preseason, play-in, playoffs and Finals series. Team view has list and calendar; league view shows daily matchups. Back-to-backs: each team draws its own plan (`planBackToBacks`: a total around the target and random dates weighted by its own busy stretches, at most 2 in 14 days); a team may go back-to-back only on a pending planned date (dates expire after ~3 of its games), with a safety net when it falls behind its target's pace or is short on days. |
| Strength of Schedule | ✅ | Schedule → Schedule Overview (`scripts/sos.js` model, `schedule-ui.js` `sosBlock`): Played / Remaining / Overall SOS = average opponent regular-season win % over every matchup, each opponent's record excluding its games against the team; league rank (1 = hardest, ties at three decimals share a rank) and tier by rank fifths (Very Difficult red → Very Easy green); opponent breakdown (above / at / below .500 / no games) for completed and remaining matchups. Opponents with no eligible games are left out and flagged; provisional before 10% of the season is played. Follows the Team and Season selectors; computed on the fly from the schedule (never stored, never affects games). |
| Standings | ✅ | Conference and division views, full tiebreakers, mathematically certain clinch markers (z/y/x/p/e). |
| Playoffs tab | ✅ | Bracket: Western Conference left, Eastern right, League Finals and trophy in the middle. Projected from the standings during the regular season ("If the regular season ended today.", empty until a game is played), official once the postseason exists, every past season read-only. Play-in mini-bracket when the season has one. Series dialog: records, home court, season series, every game with result / line and links to box score, play-by-play, Watch Live and Simulate. Champion beside the trophy. |
| Game simulation | ✅ | Possession engine v13, deterministic and resumable. Instant sim, sim day, advance to date. Late-game intentional fouls (v5): trailing, foul up 3, fouls to give, flagrant / clear path. Deflections (v6): every narrated pass, inbound, drive and dribble can be deflected (out of bounds, loose-ball scramble, steal, offense recovers); DEFL in the box score and team stats. Timeouts (v7): NBA inventory and caps, legality, AI calls to advance the ball, save a loose ball, stop a run or rest a tired five; excessive-timeout technical. Defensive matchups (v8): screens can be switched, and iso / post-up / drive lines name the real defender, mismatches and elite defenders; defensive reactions follow the real result. Assist attribution (v9): an assist goes to the pass that created the basket, decided from the shot type (pull-ups, stepbacks, fadeaways, putbacks never; catch-and-shoot, off-screen, alley-oops always; drives and post shots by play and scorer) and the scorer's own steal or offensive rebound; commentary shows the pass creating an assisted drive or post finish. Technical fouls (v10): players and head coaches can draw a technical for arguing a called foul (temperament, player Discipline, coach Discipline, close late games, blowouts, the playoffs); one free throw for the opponent, no personal or team foul; ejection on a second; listed under each box score and a TF column in the Stats tab. |
| Watch Live and play-by-play | ✅ | Live playback at Real / 0.25× / 0.5× / 1× / 2× / 4× / 8×, filters, box score, team stats, possession-by-possession commentary (v4). Historical play-by-play is rebuilt by replay. |
| Game Summary tab | ✅ | In Watch Live / Game Center (Pregame · Summary · Play-by-Play · Box Score · Team Stats): score by period with overtime columns, game leaders (PTS / REB / AST / STL / BLK, portrait, number, position, profile link), a 16-row team comparison with bars in team colors, game information (lead changes, ties, largest leads, technicals, flagrants, ejections, overtimes) and notable disciplinary events. Live: only what has been shown. |
| All-Star Weekend | ✅ | Rising Stars and the All-Star Game (engine games) plus Skills, 3-Point and Dunk contests. Can be simulated or watched. |
| League news | 🟡 | Event-driven templates; game results and dynasty or rule events are published. Many template categories wait for systems that don't exist yet (trades, FA, draft, injuries). |
| Season rollover | 🟡 | "Advance to Next Season" works but is partly a stand-in: no draft, no player progression or regression, no retirements of rostered players. Ages increase, options are decided, contracts expire, pending waivers settle, CPU teams re-sign or release and refill from the free-agent pool, your unextended players reach free agency (`HDFreeAgency.offseason`), standings and totals reset, and a new schedule is generated. |
| Coaches and staff | 🟡 | Head coaches with attributes, game modifiers and assistants. The hiring and firing model exists in `coaching-staff.js`, but there's no Front Office UI. |
| Ownership | 🟡 | Owners with personality, objectives and GM confidence (starts at 75). **Nothing evaluates objectives or changes confidence yet.** |
| Stats section | ✅ | League statistical database (`league-stats.js` model, `stats-ui.js`, `styles/stats.css`): Players / Teams / Lineups × Traditional / Advanced / Opponent; season, season type (Regular, Play-In, Playoffs, Preseason kept separate), Per Game / Totals / Per 36 / Per 100; team, conference, division, position and minimum filters; search, sorting with ranks, sticky header and identity columns, direction-aware percentile highlighting (toggle). Box totals reuse `career-stats.js` formulas; on-court splits and every five-man lineup come from replaying each finished game's engine events, checked against the box score (a game that doesn't reconcile records no on-court data). Win Shares, BPM and VORP come from the same `career-stats.js` line as profiles. On-court and lineup data exist only for games played since schema 24; the UI says how many games are covered. |
| League section | 🔲 | Placeholder (leaders, comparisons). |
| Front Office (trades, FA, draft, staff) | 🔲 / 📋 | Placeholder only. |
| Season awards | ✅ | Awards section (schema 33, `awards.js` model HDAwards, `awards-ui.js`, `styles/awards.css`). Live top-10 races for MVP, DPOY, Sixth Man / Sixth Woman (by league gender; mixed leagues use both names), MIP, ROY and Coach of the Year, snapshotted once per date after that date's regular-season games finish, with movement vs the previous snapshot (▲ / ▼ / — / NEW). Opening the tab never recalculates. Finalized when the regular season completes (playoffs can't change it); Executive of the Year is computed only then. Winners go to career-stats awards (player profile Awards column), `coach.awards` (coach profile), `save.gm.awards` (your EOTY), structured events and news headlines. Award Settings: enabled awards, minimum games / MPG (NBA defaults scaled to the season length), 6MOY start share, MIP previous-season games and inaugural-season eligibility. See §6.1. |
| Injuries, progression, draft | 📋 | Not implemented. |

---

## 4. Simulation Architecture

**Single engine.** Everything uses `scripts/game-engine.js` (HDEngine, `VERSION = 13`): instant sim, Watch Live, day advancement and All-Star games. There's no second code path.

**State.** Engine state is plain JSON: the snapshot of both teams, the rules, the clock and a seeded mulberry32 `st.rng`. `snapshot`/`restore` let a game resume step by step (Watch Live) or run instantly (`runUntil`), and both produce identical results.

**Version gating.** Each completed game records the engine version it used. Code paths are gated by version, so older saved games replay byte-identically:
- v1: original
- v2: two-stage pipeline (coach system, then player tendencies)
- v3: energy and morale effects
- v4: commentary events on a **separate RNG stream** `st.nr`, seeded from `hashSeed('pbp:' + gameId + ':' + rng)`. v4 results are identical to v3 for the same snapshot.
- v5: late-game intentional fouls (`scripts/intentional-foul.js` holds the rules; `intentionalFoul()` in the engine carries them out), replacing the old `lateFoul` branch. It also fixes the last-two-minutes bonus: `lastTwoFouls` now counts, so a team's 2nd foul in a period's last 2:00 gives free throws. v5 results differ from v4 only in late-game play.
- v6: deflections (`scripts/deflections.js` holds the rules: per-action base odds, defender vs. ball-handler formula, outcome weights, scramble scoring; the engine carries them out). The v4 commentary chain becomes real: `narrate()` checks each pass / inbound / drive / iso / post-up / bring-up in order on the **main** stream, for possessions ending in a shot or a non-late foul. The first deflection decides: `deflected()` rewinds the clock, energy and minutes to the possession start (`narrateStart` keeps a copy) and plays forward to the deflected action, which then resolves as out of bounds (~45%, side out, shot clock unchanged), loose-ball scramble (~30%, hustle check; a defense win is a turnover + steal), steal (~20%, transition check) or recover (~5%, +1–2 s and −4% on the shot). A play that resumes after a deflection keeps its remaining length (`ctx.resume`), so pace holds. The pre-shot turnover roll and its steal share drop for v6 (`P.v6`). `narrate()` now runs before the block/make rolls in `shoot()` for every version; it never touched `st.rng` before v6, so v1–v5 replay byte-identically.

- v7: timeouts (`scripts/timeouts.js` holds the rules: inventory, `legal()`, `runOf()`, `decide()`, `decideSave()`; the engine's `timeoutCheck()` / `callTimeout()` / `excessiveTimeout()` carry them out; the coach's aggression comes from `HDCoaches.timeoutAggression(coach)`, derived from adjustments, clutch and a per-coach lean, so nothing is stored).
  - Inventory: 7 per game; Q4 opens capped at 4, capped at 2 under 3:00 of Q4; each overtime resets to 2. Caps are applied at every stoppage and after every step. Watch Live applies the same caps to its TO count.
  - Legality: on a dead ball (made basket, side out, violation, after a timeout) either team may call one; on a live ball (defensive or offensive rebound, steal, loose ball) only the team with it.
  - When: `timeoutCheck()` runs before **every** possession (the `step()` loop, including possessions the same team keeps). Priority: advance (last 2:00 of Q4/OT, tied or trailing by ≤ 8, after an opponent's make or a defensive rebound; frontcourt inbound with no bring-up and ~4 s saved; `ctx.advanced` stops a second advance on the same stoppage) → stop a run (`runOf(st.runLog)`: 8–0 or 10–2, odds scaled by aggression and cut late in Q4) → fatigue (dead ball, five on the floor averaging < 65 energy, > 3 timeouts left). Save possession is asked inside `deflected()`: when the defense would win a scramble, the offense may have got there first (35%) and call timeout to keep it.
  - Effects: the opponent's run counter resets (`st.runLog` cleared), the ten on the floor gain +3–5 energy (bench +1 as before), both teams get substitution checks, a break is over, and the ball is inbounded after it.
  - Excessive timeout: an AI coach with none left almost never calls one; a rare desperate blunder (about once every three seasons league-wide, likelier for low-clutch coaches) is a technical foul (no personal or team foul), one free throw for the opponent's best shooter on the floor, and the ball to the opponent.
  - The steal share of the pre-shot turnover roll rises to `P.v7.stealShare` (0.38) because saved loose balls take some steals away.
- v8: defensive matchups (`scripts/matchups.js` holds the rules: `switchChance()`, `assess()`, `reaction()`; the engine's `matchupPass()` runs inside `narrate()`).
  - Who guards whom: the defender in the same lineup slot, unless a switch changed it. `st.ctx.mx` maps offensive slot → defensive slot. It lasts until the ball changes hands (new ctx), a timeout or the period ends, and survives subs (a sub takes the slot). A deflection that ends the play rolls `mx` back to before the deflected action; a recovered pass plays on with it.
  - Switches: each screen in the chain asks `switchChance()` by the two defenders' size groups (same 55%, adjacent 30%, guard–big 12%) on the **main** stream, because the switch changes who guards the shot (`guard()` → `makeChance`, shooting fouls).
  - Notes (`assess()`, on fatigue-adjusted ratings, never overall): elite defender (relevant defense ≥ 88), else, only if the offensive player's IQ ≥ 55 can read it: tired defender, size (post: +4 in and a strength/low-post edge), speed (quickness gap ≥ 20) or skill (scorer ≥ 82 vs. defender ≤ 52). The note only changes the words: there is no matchup hunting in shot selection.
  - Reactions follow the real result (`reaction()` after the make/block rolls in `shoot()`, commentary stream): contest / recover / cut off only before a miss, separation / beaten only before a make, nothing on a block. "Draws help / a double" only before a kick-out from that drive / post-up; "forces … to give it up" only on a real play reset against an elite defender.
- v10: technical fouls (`technicalCheck()` / `technical()`, rates in `P.v10`). After a routine called foul (shooting, personal, loose ball, offensive; never intentional / take / flagrant, never in All-Star games) the fouler rolls for a technical: temperament (`traits.volatility`, packed as player field [12]), mental Discipline, ×0.6 once he has one. His head coach rolls too, scaled by the coach's Discipline (`coach.tech` from `HDCoaches.gameModifiers().technicalFouls`). Close late games, blowouts the team is losing, offensive fouls and the postseason raise the odds. A technical is one free throw for the opponent's best shooter on the floor, no personal or team foul; a second ejects (player: `st.out`, so substitutions take him off; coach: an event only). On a missed shot that was fouled it's resolved after the `shotFouled` line. Events `tech` (k player | double | coach, v count) and `eject`; box `tf`; `coachTech` per team. About 0.27 technicals per team per game (NBA 2024-25 mean ~0.3), a fifth on coaches, a season leader around 10–13. v1–v9 replay unchanged.
- v11: double technicals. About 15% of player technicals become a double technical with the player he fouled (or who drew the charge): both are charged (`tech` k double), nobody shoots. v10 never rolls for one, so v10 games replay unchanged.
- v12: shot blocking by who is actually there (`blockers()`, rates in `P.v12`). Inside (rim / close) every defender contributes by (Blocks / 60) ^ 4.6 × help-block tendency, the shooter's own defender × 1.6, and the block is credited by that contribution, so an elite rim protector takes most of them. On a jumper only the shooter's own defender can block. The block chance follows the group's strength ^ 0.25, so a rim protector lifts a team's total without wild swings. Unblocked rim / close shots get × 1.035 so FG% and scoring are unchanged. About 4.9 blocks per team per game (teams ~3.5–6, NBA 2024-25: 3.8–6.0), leader ~2.5–2.9 a game, top blocker ~29% of his team's. v1–v11 replay unchanged.
- v13: turnover types (`P.v13`). The dead-ball 22% of `turnover()` now covers traveling, step out of bounds, out of bounds, 3-second violation, double dribble, backcourt violation, carrying, offensive goaltending, 8-second violation, 5-second inbound violation and 5-second closely guarded violation. Bad pass and lost ball keep their 78% and are still the only stealable ones. 3 seconds and goaltending fall on bigs (`bigWeight`). An 8-second violation is a team turnover like the shot clock: no player in the event, the handler charged in the box. A missed last free throw can end in an offensive lane violation (`afterFreeThrows`, 0.6%). Total turnovers unchanged. v1–v12 replay unchanged.

**Possession flow.** `possession()` works like this:
0. (v5) `intentionalFoul()`. The gate (`HDIntentionalFoul.decide`) runs first, in the 4th quarter and overtime:
   - Trailing by 1–10 once the game clock is under the shot clock (at most 24 s). When trailing by 4+, it can start up to 35 s out, depending on coach aggressiveness.
   - Up exactly 3 under 8 s, by the coach's tendency.
   - Coach values come from `HDCoaches.lateGame(coach)`, which derives them; nothing is stored.
   - If the foul happens: 1.5–3.5 s run off (a clock that reaches 0 ends the period with no foul). The offense's handler is targeted (guards and good free-throw shooters), and the fouler is a defender not one foul from fouling out.
   - Outcome: a 1–2% flagrant 1 or clear path gives 2 FTs plus the ball. In the bonus, 2 FTs. Otherwise it's a foul to give: side out, and the gate runs again.
   - All-Star games turn it off (`rules.intentionalFouls: false`).
1. `maybeTimeout` (v1–v6, once per step) / `timeoutCheck` (v7, before every possession)
2. `usage` picks the handler (the ball-handler is weighted by usage and tendencies)
3. `callPlay`/`runPlay` from `PLAYBOOK`, shaped by the coach's system (`HDCoaches.gameModifiers`) and team tendencies; `runPlay` can reset the play
4. One outcome: `turnover`, `personalFoul`/`freeThrows`, or `shoot`
5. Then `afterMiss` → `rebound` (offensive or defensive) or `changePossession`

**Shots.** `chooseZone` picks a zone (rim, close, mid, long, corner3, three, deep3, heave) using tendencies such as threePoint, drive, midRange and postUp. `shotType` picks the shot (layup or dunk variants, floater, hook, jumpers and so on). `shotLocation` sets x, y and distance. `makeChance` uses attributes, defender, contest, fatigue-adjusted effective attributes, mental modifiers (clutch, iq) and the coach's off/def factors.

**Attributes in play.** `attr()` reads *effective* attributes: stored values × the energy penalty curve (`HDEnergy.CONFIG.curve`, with per-attribute sensitivity). Stored attributes never change. `ment()` reads mental attributes, and `ten()` reads tendencies via `HDTendencies.simProfile`.

**Clock.** Time is stored in tenths. `spend()` consumes the game clock and shot clock per action. Quarter length, shot clock and foul limit come from league rules. Overtime is supported, and the end of each period is handled by `startPeriod`/`endPeriod`.

**Rotations and substitutions.** `substitutions()`/`subScore()` follow the team's saved rotation (minutes, units, foul aggression, garbage time) or the coach default. They also account for fouls, fatigue and score. Players foul out at the foul limit.

**Fatigue and recovery.** Energy drains during the game according to time on court and stamina. `HDEnergy.afterGame` stores end-of-game energy once per game. `HDEnergy.recover` applies one night of recovery once per calendar date.

**Events.** Each event has fields `{s, t, p, c, sc, pos, tm, p1, p2, st, z, d, x, y, r, pts, a, h, v, v2, k}`.
- Core event types: gameStart, periodStart, otStart, jumpBall, shot, shotFouled, ft, reb, teamReb, tov, steal, block, foul, foulOut, sub, timeout, periodEnd, gameEnd.
- v6 types: `defl` (tm defense, p1 deflector, p2 intended receiver / ball handler, k oob | scramble | steal | recover, v DEFL, v2 1 = a pass) and `loose` (tm the team that came up with it, k offense | defense). A deflected pass isn't emitted as a completed pass. A steal after a deflection goes to the deflector.
- v10 types: `tech` (tm the team charged, p1 the player or none for the head coach, k player | double | coach, v his technicals this game) and `eject` (same fields, on the second); the technical free throw is an `ft` with k `1/1 technical`.
- v8: `switch` (tm offense, p1 the defender who picks up p2, mm set on a mismatch) and `react` (tm offense, p1 defender (or the driver / post player for help / double), p2 the offensive player, k contest | recover | walled | separation | beaten | forced | help | double); `iso` / `post` / `drive` and `shot` / `shotFouled` gain `df` (the defender) and iso / post / drive gain `mm` (elite | tired | size | speed | skill). `HDGameLog` FIELDS/TYPES are appended, never reordered. `HDPlayByPlay.side(e)` puts a switch and a defensive reaction under the defense's badge and team filter.
- v7: `timeout` gains k (advance | save | run | fatigue), p1 (who called it, on a save) and the run being stopped (v2–d); a `foul` with k `excessive timeout` and an `ft` labeled `1/1 technical`.
- v4 commentary types: inbound, adv, pass, drive, screen, use, post, iso, reset. They're built by `narrateStart`/`narrate` from decisions the engine already made: handler, play resets, kick-out source, assist passer and shot type. The assist always goes to the last pass. Kick-outs happen only after a drive, post-up or offensive rebound. Clocks are interpolated within the possession.

**Play-by-play text.** `HDPlayByPlay.describe(e)` turns events into text. The text is **derived and never stored**. Made shots read "X makes 25' three-point jump shot (N PTS). Assist: Y (N AST).". Layups, dunks and tip shots have no distance (PR #48). Commentary phrasing picks a variant by `(e.s*7 + e.pos) % len`.

**Box score and stats.** The engine accumulates the box score (`sec, pts, fg, fga, tp, tpa, ft, fta, orb, drb, ast, stl, blk, tov, pf, pm`, plus `defl` from v6) from the same events. Every steal counts as a deflection. `HDGameLog` stores DEFL after the fouled-out flag (`row[BOX.length + 1]`); older records have none and show "—". DEFL is shown in the Watch Live / historical box score and team stats only; it isn't in season or career stats. The snapshot's player rows carry `heightIn` at index 11 (used for length in deflections).

**How results propagate.** `HDGameSim.finish()` is atomic and idempotent, and a final game is never re-recorded. It runs these steps in order:
1. `HDGameLog` stores the box score and a pregame replay snapshot (about 7 KB) instead of the events. History replays the snapshot and checks it against the stored score and box. If the replay can't be reproduced, play-by-play is shown as unavailable rather than wrong. Snapshots are kept for the user's games, games the user watched or simulated, the postseason, and the last 3 league days.
2. `HDSchedule.recordResult` updates the score, standings and series.
3. `HDStats` adds season totals.
4. `HDCareerStats.recordGame` records career stats.
5. `HDEnergy.afterGame` stores energy.
6. `HDNews` publishes news.

**Balancing.** Baseline from `tools/validate-sim.js` (300 games, run 2026-12-05):
- Scoring: 111.6 PTS, about 103.9 possessions, 48.8% FG, 38.1% 3P (30.7 3PA), 76.0% FT
- Other: 44.0 REB (9.5 offensive), 25.3 AST, 6.3 STL, 4.1 BLK, 14.0 TOV, 19.1 PF
- Games: 1.7% overtime, 56.3% home wins, 12.5 average margin

Tunable constants live in `P`/`PLAYBOOK` (engine), `HDEnergy.CONFIG`, `HDMorale.CONFIG` and `HDCoaches.gameModifiers`. **Any rng-consuming change to v1–v3 paths breaks replay of saved games**, so new behavior needs a new VERSION gate or a separate RNG stream.

**Authoritative data sources.** The engine reads only from the pregame snapshot built by HDGameSim. That snapshot includes players' stored attributes, mental attributes and tendencies, condition, the rotation, the coach and the league rules.

---

## 5. Established Design Decisions

- **Rating scales.** Every rating is 0–100. Overall is **always computed** from attributes using a position-aware formula (`player-ratings.js` + `data/rating-config.js`) and is never assigned directly. 100 is never generated, and generation tops out at 99. One color scale for all ratings lives in `ratings.js`. Mental attributes are **not** part of overall.
- **Overall distribution** (per 450 players, scaled to league size): 3 at 95–99, 9 at 90–94, 23 at 85–89, 45 at 80–84, 72 at 75–79, 108 at 70–74, 90 at 65–69, 63 at 60–64, 32 at 50–59, and 5 at 38–49. Talent is handed out unevenly across teams (contenders, rebuilders). Market size never biases talent. Team overall is a rotation-weighted average of the top 10 players (weights 6,5,5,4,4,3,2,2,1,1).
- **Identity is independent of ratings** by construction. Ratings, height and age are generated first, and the identity generator then assigns names without seeing them. The American share is drawn per dynasty at about 73% (range 70–76%); which players are international is a seeded shuffle. Names are culturally appropriate to the naming background, and birthplace is shown as the state for U.S. players and the country otherwise. A women's or mixed league uses separate name pools, heights and colleges.
- **Determinism.** Everything is seeded (HDRandom, mulberry32). Generated data is created **once** and stored, never regenerated. `addMissing`-style functions only fill fields that are missing.
- **Season format.** A season is identified internally by its **start** year (2025 means the 2025–26 season). Players choose the inaugural year as the **end** year. Labels look like "2025–26". Phase dates are preseason Oct 1, regular season Oct 21, playoffs Apr 18 and offseason Jul 1. Phases run preseason → regular-season → playoffs → offseason. All date handling goes through `season.js`, never `Date.parse` or `Date.UTC`. Valid inaugural years run from 42 to 275000.
- **Default rules.** 82 games, 16-team playoffs (no play-in), best-of-7 series, Pro difficulty, 15-man roster, men's league, $141M cap, $171.3M tax, preseason off (4 games when on), 12-minute quarters, 5-minute overtime, 24-second shot clock, 6 fouls, NBA-style schedule, standard back-to-backs and calendar, All-Star break on, holiday games on, travel optimization on, modern density rules.
- **Scheduling.** There's one record per game in `save.schedule`, and team views filter it rather than copying it. Team identities are snapshotted per season, so relocations never rewrite history. Scores come only from `recordResult`.
- **Stat conventions.** Season totals are stored and everything else is derived; zero games played shows "—". Career stats follow Basketball-Reference organization and formulas, with stints per season × competition (regular, playoffs, preseason) × team. Age is measured on Feb 1 of the season's final year. Play-in games count as playoffs for career stats.
- **No fabrication.** History, news, transactions and earnings are recorded only for events that actually happened. Pre-dynasty records are flagged `preDynasty`.
- **UI preferences.** There are three display modes (Original, Dark and Light) via `html[data-theme]`, and four text sizes via `html[data-text-size]`, all in `styles/theme.css` tokens. New UI must use the tokens (`var(--bg)`, `var(--text)`, rem sizes), so every mode and text size works. Layout must work on desktop and phones. `HDDom.el()` sets text with `textContent`, never innerHTML. Watch Live speed persists in localStorage `hoopsDynasty.liveSpeed`.
- **Save compatibility.** Never break existing saves. Bump `SCHEMA_VERSION` and add a `MIGRATIONS[n]` step. Unknown keys are preserved. Engine versions are gated so completed games replay identically.
- **Play-by-play.** Text is derived, never stored, and commentary must not change game results (separate RNG stream). Distances appear on jump shots, but not on layups, dunks or tip shots. The bring-up must fit the possession: push only on a real break, settle after a live ball with no break, and "walks it up" only after dead balls.

---

## 6. Current Development State

**6.1 Last completed update.** **Contract types: salary guarantees, 10-day contracts and hardship exceptions** (schema 34; migration 33 → 34 adds the hardship rule defaults; existing contracts keep their guarantees, which were already per season). **Rules** (`data/contract-rules.js`): `GUARANTEE_DATE` Jan 10, `PARTIAL_RANGE` 10–90% step 5, `TEN_DAY` (opens Jan 5 of the season's second calendar year, 10 days or 3 team games whichever is longer, 2 per player per team per season), `proratedMinimum` = minimum × term days / regular-season days, `HARDSHIP` (4 players out, 3+ consecutive games missed, 14+ days still out, max 3 temporary spots; `league.rules.hardshipPlayers/Games/Days`, validated, no UI yet). **Contracts** (`scripts/contracts.js`): `applyGuarantee`, `previewYears`, `guaranteeCode`, `designation`, `payrollMix`, `seasonBounds`, `earnedTo`, `releaseCost`, `vestGuarantees` (daily, before paychecks), `accrueTerm` (10-day pay by the day), `endTerm` ('expired' logs '10-Day Expired'; 'converted' closes it at what he earned); `waive` owes earned + unearned guaranteed; `sign`/`extend` take `guarantee` and `term`; `teamPayroll` keeps an ended 10-day's charge for its season; accrual no longer back-pays a mid-season signing. **Free agency** (`scripts/free-agency.js`): `guaranteeReaction` (share of money at risk × sensitivity from leverage, ambition and flexibility: prospects, thin markets for aging players, minimum-level players and easygoing personalities mind less; a player with leverage refuses mostly-unguaranteed deals) feeds `evaluate` as a price premium and the agent's lines; `salaries` returns the full summary (secured / unsecured / conditional / cap hit / expiry / deadline); `counter` can ask for more guarantee. 10-day: `shortCheck` (window, limit, roster, never into the postseason, phase, RFA, cooldown), `shortReaction` (a player with a market for a real deal says no), `shortOffer`, `shortTerm`, `convertCheck`/`convertOffer` (a standard deal before or at expiry). Hardship: `hardshipStatus`/`requestHardship`/`processHardship` (needs `save.injuries.tracked`; approvals in `save.hardship`, +1 temporary spot per signing up to the qualifying count, works before Jan 5, cut short at the season's end, re-evaluated daily, ends when players return; no auto-release, no cap relief). `processShortTerm` runs daily in `advanceDay` (and at rollover): expiries return players to the pool with stats and history, notices (expiring tomorrow, second 10-day available, limit reached, guarantee deadline within 7 days, hardship approved/ended) as news for your team. **CPU**: `cpuGuarantee` (full for established players; partial or none for fringe, prospects, unproven, aging and regression risks), 10-days after Jan 5 when no worthwhile standard signing fills an open spot, then a second 10-day, a minimum deal (often non-guaranteed next season) or let go (`cpuAfterTenDay`); CPU hardship only with real injuries. **Transactions**: Signed 10-Day, Signed Hardship 10-Day, 10-Day Expired, Converted 10-Day, Hardship Approved/Ended. UI: `free-agents-ui.js` negotiate dialog (type / guarantee / 10-day panel / summary; 'convert' mode), Re-sign's 10-day table, Available's '10D ×n'; designations in `finances-ui.js`, `game-shell.js` (roster, Team Contracts 'Gtd' column), `dashboard.js` (Payroll Overview rows), `rotations-ui.js`; `--opt-td` token in all three themes. Checks: `tools/validate-contract-types.js`.

Before that: **Season awards / the Awards tab** (schema 33; migration 32 → 33 creates `save.awards` and records the current season's preseason expectations; earlier seasons show as not tracked). Model `scripts/awards.js` (HDAwards; `CONFIG` and `WEIGHTS` hold every formula number; no randomness; scores are never shown). Storage `save.awards = { version, settings, seasons{ Y: { expected, races{ K: { date, final, req, off?, rows[] } }, finalized, finalDate, winners, events[] } } }`. **Inputs**: regular-season lines only (`HDLeagueStats` regular bucket: per-game, TS%, PER, WS, WS/48, DWS, BPM, DBPM, VORP, on-court defensive rating), team records from `HDSchedule`; preseason, play-in and playoffs never count. Each stat is a z-score against a league pool (players with ≥30% of their team's games and ≥12 MPG), weighted, then shrunk by g/(g+6) and an availability factor. **MVP**: points, rebounds, assists, stocks, TS%, PER, WS, BPM, team win% (0.25; important, not decisive). **DPOY**: STL, BLK, DRB, DWS, DBPM, on-court DRtg (≥200 possessions), team defense, minutes. **6MOY/6WOY**: starts < 50% of games (configurable), all-round impact. **ROY**: first professional season (experience 0 and no earlier non-preseason games), modest team term. **MIP**: deltas from the previous regular season (pts, reb, ast, pts/36, TS%, PER, BPM, WS/48, role) plus current level; needs ≥25 previous games; off in the inaugural season unless enabled ('Most Improved Player eligibility begins next season.'). **COTY**: win% 0.4, vs expected wins 1.6 (expectation from a roster-strength projection, the preseason and current projections averaged), vs last season 0.5, consistency 0.15; a coach needs ≥50% of the team's games (tenures from `coach.career`, interims included). **EOTY**: win% 0.8, vs last season 1.0, vs expectation 1.2, acquisitions (VORP of players brought in minus traded away) 0.3, WS per payroll dollar vs the league 0.2, finances 0.1; no user bias. **Eligibility**: minimum games 65 MVP / DPOY / MIP, 50 6MOY, 41 ROY, scaled by season length (ceil); minimum MPG 20 / 20 / 12 / 15 / 10. During the season it's provisional (still able to reach the minimum, and has played half the team's games); a 'preliminary' notice shows until 20% of the season. Ties: score, WS, games, id. Hooks: `HDGameSim.finish` → `update(save, date)`, `updatePhase` → `finalize` before the postseason, `advanceDay` / `startNextSeason` / `createDynasty` → `snapshotExpectation`. UI `scripts/awards-ui.js`: season selector, jump chips, Award Settings dialog, winners panel, a table per award (rank, movement, player, Pos, Age, team, record, OVR, GP, MPG and award stats; sortable without changing ranks; 'Final Award Results' with gold winner rows and trophies once final). The coach profile lists Coach of the Year awards. Checks: `tools/validate-awards.js`.

Before that: **Franchise finances / the Finances tab** (schema 32; migration 31 → 32 initializes every team, earlier seasons show as not tracked). Model `scripts/franchise-finance.js` (HDFranchiseFinance; `MODEL` holds every balancing number): `save.finances.teams[id] = { cash, hype, legacy, ticketPrice, seasons{ Y: ledger } }`. **Per game** (`recordGame`, from `HDGameSim.finish`, the single path for Simulate / Watch Live / Advance Day; idempotent per game id; regular season and playoffs only, not preseason or neutral sites): home attendance = capacity × clamp(demand × (fair price / price)^1.5 × (1 + noise·0.035)), demand from hype, market, record, opponent hype and stars, division rival, weekday, home star and playoffs (floored at 0.25 before price); ticket revenue = attendance × price (playoff gate ×1.6, booked only as 'playoffs'); concessions per fan; arena cost; road travel by miles (`HDSchedule.context`); then both teams' hype moves 5% toward its target (≤1.2 a game). **Hype target** = market base (45/50/55) + record + last 10 + streak + contention + stars + legacy + rebuilding; playoffs (+3) and titles (+8) at the close, legacy decays 20% a summer and hype drifts 15% back to the market base. **Paydays** (`accrue`, from `HDDynasty.advanceDate` after contract paychecks): 1/12 of broadcasting (national 75M + local by market and hype), sponsorship, merchandise (more with stars), operations (50M) and coaching salaries; player salaries and dead money are booked from the contracts' actual earnings (`HDContracts.accrueTo` now tags earnings 'salary' / 'dead'); CPU teams re-price to the recommended price each payday, the user's price persists. **Close** (`closeSeason`, from `HDGameSim.startNextSeason`): luxury tax (`HDFinance.taxBill` on the final payroll), legacy / hype changes, a frozen snapshot with that season's cap / floor / tax line; cash carries over. Views: `summary`, `history`, `projection`, `recommendedPrice` (max of projected tickets + concessions), `payrollStatus`, `attendanceRanks`. UI `scripts/team-finances-ui.js` (HDTeamFinancesUI, the Finances section): Financial Overview, Fan Support & Attendance (hype meter, drivers, attendance tiles), Ticket Pricing (slider, estimates, saves on change), Revenue & Expenses (booked, plus salary and estimated tax still to come), Payroll Overview (`HDDashboard.panels.finances` with `detailed`: floor marker, dynamic scale, floor / tax differences, status chips) beside League Rules, Team Contracts (unchanged), Financial History (sortable, scrolls sideways). Checks: `tools/validate-finances.js`. Known: generated payrolls range very widely (some teams far below the floor, a few far over the tax, whose bills reach $200M+); that's the existing contract data and tax rules, not this model.

Before that: **Offer sheets** (schema 31): another team's restricted free agent can only be signed to an offer sheet (`HDFreeAgency.canSign` returns `sheet: true`; cap room or the minimum, no options, no Bird rights). He weighs it like any offer (`offer`); once he signs, `p.fa.sheet = { teamId, salary, years, role, date, decides }` and the offering team's roster spot and cap room are held (`sheetLoad`, counted in `canSign`, `claimCheck`, `overview` and the CPU market). His team has 2 days (`CONFIG.sheetDays`): a CPU team decides in context (`cpuMatches`: rotation rank, youth and upside, price against his value, the tax, roster room; seeded), the user from the new Free Agents **Offer Sheets** tab (`respondSheet`: Match / Let him go; unanswered at the deadline = not matched). Matched: he stays on the sheet's terms (`offer-sheet-matched`); otherwise he joins the offering team with its role promise (`offer-sheet-signed`); both logged and in the news when your team is involved. CPU teams make sheets with cap room (`cpuTender`, offseason refill and in-season open spots): decided at once between CPU teams, left to you for your RFAs. Settled daily (`processSheets` in `advanceDay`) and at the rollover. The shell warns before advancing past an undecided sheet and stops a multi-day sim when a new one arrives. `HDContracts.sign` takes `forceTxType` / `meta` / `teamNames`.

Before that: **In-season CPU moves** (no schema change): `HDFreeAgency.cpuMoves`, run daily from `HDGameSim.advanceDay` after waivers during the regular season (own seeded streams per team and day; game results untouched). CPU teams fill an open roster spot with the best free agent they can pay (cap room, or the minimum), a full team occasionally (4% of days) swaps its worst cheap player for one ≥4 OVR better who'd make its top 12 (the cut goes on waivers), and after the trade deadline a losing team (≥20 games, under .450) may buy out a veteran (29+, 55+ OVR, outside its top 6, deal ending within a year) at his floor, at most 2 a season; he goes through waivers and onto the market. Winning teams want help now, losing teams pass on veterans, no team re-signs a player it cut. Roughly 20–35 CPU signings, 3–11 buyouts and a handful of claims a season, so the Waivers tab and pool move during the year. Fixed with it: players joining a roster mid-season (signings, claims) now get a starting morale (`HDMorale.ensureState` in place of `ensure`); before, one who hadn't played yet had no condition record.

Before that: **Re-signing your own expiring players** (no schema change): `HDFreeAgency` `expiring` / `extensionDemand` / `extensionCheck` / `extensionSalaries` / `extensionOffer` (HDContracts.extend), `counter` takes a legality check; at the rollover the user's unextended players go to the pool instead of re-signing at market value, with a roster floor of 8 (1-year minimum deals); Free Agents Re-sign tab, extension mode of the negotiate dialog, profile hint, the advance confirmation lists unsigned players and the rollover message reports expirations. Opened as a PR, awaiting merge approval.

Before that: **Waivers and buyouts** (schema 30): `HDFreeAgency` `release` (waivers), `waiverList` / `claimCheck` / `placeClaim` / `waiverOrder` / `processWaivers` (daily from `advanceDay`, forced at rollover), `buyoutTerms` / `buyout` (agent floor and counter number); `HDContracts.claim` accepts bought-out contracts; Free Agents Waivers tab; profile Roster Moves (Release, Buy Out). Also: a refusal that fails only on the team option now names it, and the promise-morale test was made robust (it compared a computed target with stored morale). Opened as a PR, awaiting merge approval. Next in the series: re-signing your own expiring players, in-season CPU signings, offer sheets, the draft (weighted lottery, two rounds, live draft room).

Before that: **Contract options and player agents** (schema 29): `HDFreeAgency` `salaries` / `optionProblem` / `optionReaction` / `leverage`, option-aware `canSign` / `evaluate` / `offer` (reason 'team-option', counteroffer hints) / `sign`, contextual `decideOptions`, `cpuStructure` for CPU deals, agents (`agentFor`, `agentOpening`, `agentRoleLine`, `agentOptionLine`, dialogue templates); the negotiation dialog gets the agent header, the option selector and an option-aware financial summary; the morale cap now scales with a broken promise (the ×1.3 was lost at the −25 cap). Stacked on the negotiation PR; opened as a PR, awaiting merge approval.

Before that: **Free-agent negotiation: salary slider, desired and offered roles, role promises** (schema 28): `HDFreeAgency` gains `desiredRole` / `roleReaction` / `roleFit` and role-aware `evaluate` / `offer` (reasons for refusals), `sign` stores `player.promise`; `morale.js` `promisedRole` feeds `expectedRole` / `roleExpectation` (PROMISE_BROKEN 1.3, no penalty before games); the negotiation dialog is rebuilt in four sections with a $100K-step slider (exact limits and ask included), year-by-year salaries, role satisfaction, fit and tax warnings, and a confirm step before a release. Opened as a PR, awaiting merge approval.

Before that: **Free agency** (schema 27): `scripts/free-agency.js` (HDFreeAgency), `scripts/free-agents-ui.js`, `styles/free-agents.css`, the Free Agents nav section, `tools/validate-free-agency.js`. Hooks: `HDGameSim.startNextSeason` runs `HDFreeAgency.offseason` in place of the old auto re-sign block (the user's expiring players are still re-signed the old way); `HDContracts.sign` takes `opts.txType` ('signed-free-agent'); `HDTransactions` names players in the pool or retired (`anyPlayer`) and publishes news for the user's free-agent signings; profiles, transaction links, league stats and coach bios find free agents; the morale section is skipped for unsigned players. Opened as a PR, awaiting merge approval.

Before that: engine **v13: turnover types** (`game-engine.js` `turnover()` / `bigWeight()` / `afterFreeThrows()`, `tools/validate-turnovers.js`). Adds step out of bounds, 3-second violations, carrying, offensive goaltending, 8-second, 5-second inbound, 5-second closely guarded and lane violations, taking a share of the existing violations so total turnovers stay the same. Opened as a PR, awaiting merge approval.

Before that: engine **v12: shot blocking** (`game-engine.js` `blockers()` / `P.v12`, `tools/validate-blocks.js`).
- Before: blocks were rolled against the average of all five defenders and credited by a lottery across them. The result was about 3.9 blocks per team game, a leader at ~1.3 a game, and the top blocker with ~21% of his team's blocks.
- Now: rim protectors and the shooter's own defender decide it (see §4 v12).
- Opened as a PR, awaiting merge approval.

Before that: **Game Highs** in the player profile (`scripts/game-highs.js` HDGameHighs model, `scripts/game-highs-ui.js`, `styles/game-highs.css`, hooked into `HDGameSim.finish` after league stats, schema 26 backfill, `tools/validate-game-highs.js`).
- Box scores are the only source. League box scores are pruned after two seasons, so highs are kept in `save.gameHighs` as games finish: per player and season|comp, games played, teams, and per category [value, tie count, up to 10 game ids]. A high of 0 keeps no ids, since it links to no game. Also kept per season|comp: the league's best single game and the games seen.
- Leaders are bold only when every final game of that season and competition was recorded (`leagueVerified`).
- Competitions: play-in is its own competition here, even though career stats file it under playoffs. Preseason and postseason never touch regular-season highs.
- Size: about 370 KB per 82-game season.
- Opened as a PR, awaiting merge approval.

Before that: engine **v11: double technicals** and the technical-foul play-by-play wording (`game-engine.js`, `play-by-play.js`, `watch-live.js` `ctx.full`, `tools/validate-technicals.js`). Lines read "{Full Name} Technical Foul (1 Tech) (Unsportsmanlike Conduct)", "{Full Name} Double Technical Foul (1 Tech)", "{Team} Head Coach Technical Foul (1 Tech)" and "{Full Name} Ejected (2 Techs)" (text is derived, so games already played read the new way too). Opened as a PR, awaiting merge approval.

Before that: every team badge in Watch Live / Game Center (scoreboard, Pregame, Summary, play-by-play feed, Box Score, Team Stats) uses the team's secondary logo, falling back to the primary: one `badge(t)` helper in `watch-live.js`, the same rule as Schedule, Standings and Playoffs. The built-in franchises have no secondary logo, so they keep their primary until one is uploaded in the League Editor. Opened as a PR, awaiting merge approval (the feed alone was PR #68, merged).

Before that, the Game Summary tab in Watch Live / Game Center (PR #67, merged): `scripts/game-summary.js` (HDGameSummary, model), `summarySection` in `scripts/watch-live.js`, styles in `styles/watch-live.css`, `tools/validate-summary.js`.
- Nothing new is stored and the engine is untouched. Period scores, lead changes, ties, largest leads, technicals, flagrants, ejections and the notable events are read from the revealed events (the same ones the scoreboard reads); leaders and the comparison from the box score shown with them (live: updated after each possession, like the Box Score tab). A finished game gives the same summary from the live state and from its stored record, so Simulate and Watch Live agree.
- Box-only games (no play-by-play kept): period scores, lead changes, ties and largest leads come from the record; technicals and ejections from the box (v10+, else "—"); flagrants and notable events show as unavailable.
- Lead changes and ties follow the engine (`st.extra`): a lead change only when the lead passes from one team to the other, a tie each time a basket ties it (never 0–0). The excessive-timeout technical counts as a technical foul.
- Leaders: highest total, ties broken by box order (starters, then bench) with a "Tied with N teammates" note; none when nobody has one. Bars: percentages are the percentage; counting stats share one scale per row (the larger total fills it). Team colors fall back to the secondary / tertiary color when the primary nearly vanishes on the current theme's panels.
- Player names in the game view open the profile (a document-level `dialog.wl [data-player-id]` listener in `game-shell.js`).

Before that, engine **v10: technical fouls** (PR #66, merged) (`game-engine.js`, `game-log.js` event types `tech` / `eject` and box row [BOX.length + 2], `play-by-play.js`, `watch-live.js`, `career-stats.js` optional stint `tf`, `league-stats.js` TF column, `tools/validate-technicals.js`). Before v10 the only technical was the excessive timeout (none in a simulated season) and the coach Discipline `technicalFouls` modifier was unused; now it feeds the engine. Box scores list technicals under each team and mark an ejected player; the Stats tab players table has TF (games before v10 count none). No save schema change (the new fields are optional).

Before that: **Back-to-back variety** in schedule generation (`scripts/schedule.js` `planBackToBacks` / `B2B_PLAN`, `tools/analyze-b2b.js`): per-team random back-to-back plans replace the league-wide pace line, which opened most teams with a back-to-back and spaced them evenly. Applies to newly generated seasons only. Opened as a PR, awaiting merge approval.

Before that: **Strength of Schedule** in the Schedule Overview (`scripts/sos.js`, `schedule-ui.js`, `styles/schedule.css`, `tools/validate-sos.js`). No save format change. Opened as a PR, awaiting merge approval.

Before that: **Win Shares, BPM 2.0 and VORP** implemented in `career-stats.js` (profiles and the Stats tab share them): Oliver's PProd / TotPoss / Stops / DRtg exactly as basketball-reference.com/about/ratings.html, WS per ws.html, BPM 2.0 coefficients per bpm2.html with documented choices where the page gives no formula ("%" inputs, threshold points, adjusted points baseline 1.00 pts/TSA, OBPM team rating), VORP with team games / 82. Each game records its average lead (BPM team adjustment); older games contribute none. League leader marks for the new columns. `tools/validate-advanced.js`. No save format change. Opened as a PR, awaiting merge approval.

Before that: **Game Length** rules: quarter 1–12 minutes (default 12) and overtime 1–5 minutes (default 5) in New Dynasty, in-game Settings and League Presets. `HDDynasty.gameLength` is the single authority; the engine snapshot takes both lengths, and the default-rotation fallback uses the real minute pool instead of a fixed 240. In season, a change asks for confirmation and applies from the next game; saved rotations rescale proportionally and are flagged for review. Schema 25 migration. `tools/validate-game-length.js`. Opened as a PR, awaiting merge approval.

Before that: Engine **v9: assist attribution**. Assists go to a pass that created the basket instead of a per-zone coin flip made before the shot type existed (`creditedPasser` in `game-engine.js`); commentary for assisted drives and post finishes shows the pass creating them; `tools/validate-assists.js`. League assisted share went from about 60% (v8) to about 46%, with about 0.3 fewer turnovers and steals per team game (fewer narrated passes to deflect). Scoring and shooting are unchanged. (PR #61, merged).

Before that: New **Stats** section (league statistical database): players, teams and five-man lineups by season and season type, Traditional / Advanced / Opponent, with filters, sorting, search and highlighting. Schema 24 adds `save.leagueStats` (`scripts/league-stats.js`), recorded in `HDGameSim.finish()` and backfilled for existing saves; UI in `scripts/stats-ui.js` and `styles/stats.css`. Opened as a PR, awaiting merge approval.

Before that: New in-game **Team Management** section: the same Edit Team screen as Select Franchise → Customize League, inline, with a team switcher so any team can be edited mid-dynasty (`scripts/team-management.js`, manage mode in `scripts/league-editor.js`, `updateTeam` / `editableTeams` / `teamEditLocks` in `scripts/dynasty.js`). No save format change. Opened as a PR, awaiting merge approval.

Before that: Timeout commentary is one line with no reasoning: every timeout reads "{Team} calls timeout (N remaining)." (`timeoutText` in `scripts/play-by-play.js`). The `timeout` events still record why (k), who called it on a save (p1) and the run (v2–d); the engine, rules, energy and stats are unchanged. The excessive-timeout technical is a foul line and keeps its wording. Opened as a PR, awaiting merge approval.

Before that, the Playoffs tab (PR #56, merged): `scripts/playoffs.js` (HDPlayoffs) derives the bracket, `scripts/playoffs-ui.js` + `styles/playoffs.css` render it, a `--trophy` token per theme, `playoffs` / `trophy` icons, and the Schedule's game actions are shared as `HDScheduleUI.gameAction`. Opened as a PR on `claude/hoops-dynasty-title-typography-tjg3v9`, awaiting merge approval.
- Nothing new is stored: the bracket is read from the season's own postseason records (`schedule.seasons[Y].postseason` seeds / champion, `series`, the season's team identities), which already persist for every season, so no schema change. A past season's bracket can't change with current standings, ratings, renames or rules.
- Projected: seeds = `HDStandings.conferenceOrder` (the Standings ranking and tiebreakers); creates no series or games; empty state before the first game. Official: a series winner shows in the next round as soon as it has the needed wins (before the engine creates that round's series, which waits for the whole round). Fixed bracket, no reseeding (the league rules have no reseeding option).
- Formats: 16 teams (1–8 / 4–5 and 3–6 / 2–7), 20 with play-in (seeds 7–10; the 7 and 8 places stay open until decided), 8 teams (1–4 / 2–3); any series length.
- `node tools/validate-stats.js` (about 20 s) plays a short season with a mid-season trade and checks the Stats database: one record per game, box totals equal career stats, W/L equal standings, NETRTG = OFFRTG − DEFRTG, lineup minutes/points add up to team totals, a traded player's combined row equals his splits, no NaN/Infinity in any table, backfill and the 23 → 24 migration.
- `node tools/validate-playoffs.js` (about 3 s) checks all of that for each format plus best-of-3, history after a rollover, a rule change and a rename, and a save / load round trip.

Before that, defensive matchup context (engine v8, PR #55, merged): engine v8 (§4), `scripts/matchups.js`, play-by-play names the actual defender on isos, post-ups and drives, calls out switches, mismatches and elite defenders, and adds defensive reactions that match the real result. Opened as a PR on `claude/hoops-dynasty-title-typography-tjg3v9`, awaiting merge approval.
- v1–v7 replay byte-identically (checked against `main`, fixed league, 80 games per version).
- Fixed league, 1,200 games, per team per game, v7 → v8: PTS 114.3 → 113.7 (within run-to-run noise), FG% .492 → .490, FTA about −0.4 (consistent across samples: switched defenders change who fouls on the shot), TOV/STL/AST unchanged.
- Per team per game: about 5.7 switches (14% read as a mismatch), 5.8 named isos, 10 named post-ups, 25 named drives (about 20% of them with a mismatch or elite note), 3.4 contests, 1.0 recoveries, 4.5 help, 0.9 cut-off drives, 0.35 beaten, 0.2 separation, 0.3 doubles, 0.1 forced give-ups.
- `validate-pbp.js` rebuilds the matchups from the events and checks every named defender, switch and reaction against them (400 games pass).

Before that, timeouts (engine v7, PR #54, merged): `scripts/timeouts.js`, `HDCoaches.timeoutAggression`, play-by-play lines with the remaining count, Watch Live's TO count follows the caps.
- v1–v6 replay byte-identically (checked against `main`).
- Fixed league, 600 games, per team per game, v6 → v7: timeouts 1.20 → 2.76 (run 1.82, advance 0.58, save 0.35, fatigue 0.00), PTS 113.0 → 114.3, TOV 13.75 → 13.6, STL 6.40 → 6.46.
- The fatigue trigger as specified (< 65 average energy on the floor) practically never fires: the rotation subs tired players out first, and the five on the floor average 70+ (65–70 about 1% of the time). Left at the requested 65; raising it to about 75 would make it fire.
- `node tools/validate-pbp.js` and a scratchpad rules test pass. The rules test covers no timeout with none left, remaining counts, caps, OT reset, no live-ball timeout by the team without the ball, advance conditions, no bring-up after an advance, run thresholds and the run reset, saves after the team's own loose ball, and a forced excessive timeout.

Before that, deflections (engine v6, PR #53, merged): `scripts/deflections.js`, DEFL column and team-stats row in Watch Live, play-by-play lines for each outcome.
- v1–v5 replay byte-identically (checked against `main` on a fixed league, with and without heights in the snapshot).
- Fixed league, 600 games, per team per game, v5 → v6: DEFL 0 → 14.2, STL 6.35 → 6.40, TOV 14.3 → 13.75, PTS 114.6 → 113.0, FG% .492 → .490. Fresh leagues: DEFL median 14 (p10 9, p90 20). Outcomes: 45% out of bounds, 30% scramble (defense wins ~53%), 20% steal, 5% recover.
- Leaders run 3–3.7 DEFL per game (high-steal guards and wings); bigs are around 0.6. Correlation of steal rating with DEFL per 36 is 0.78.
- Scoring is about 1.5 PPG lower than v5, mostly because a resumed play still spends its remaining time. Left as is; it's a candidate for tuning.

Before that, PR #49 (merged) added late-game intentional fouls (engine v5) plus the last-two-minutes bonus fix. v5 vs v4: about −0.1 FTA and −0.1 PF per team per game, about 0.6 intentional fouls per game.

Also in PR #49: the bring-up commentary follows the possession's context.
- `adv` events now have four kinds:
  - `push`: a real break.
  - `settle`: a live ball with no break, or a break that fizzled.
  - `up`: a neutral bring-up.
  - `walk`: dead balls only.
- There are no set plays after a push.
- `validate-pbp.js` checks both rules.
- Results are unchanged.

Before that, PR #48 (merged as `78024a0`) removed the distance from layups, dunks and tip shots, and PR #47 added possession commentary (engine v4).

**6.2 Uncommitted changes.** None. Everything is committed on `claude/hoops-dynasty-title-typography-tjg3v9`.

**6.3 In-progress work.** None. There's no experimental or half-finished code in the repo. `scripts/action-chain.js` is a finished **standalone demo** (PR #46) that isn't wired into the game, and its approach was superseded by the v4 commentary. `scripts/outlet-transition.js` is a standalone outlet-pass and transition model (PR #51). It isn't wired in, because the engine already decides transition itself and wiring this in would change results; doing so needs an engine version bump and rebalancing.

**6.4 Known bugs.** No open bugs are known from the last sessions. Watch for:
- Watch Live at 1× takes about 8.8 minutes per game, because v4 commentary adds about 1,300 events per game. This is by design, but it's a candidate for tuning if users find it slow.

**6.5 Incomplete functionality.**
- Placeholders: League and Front Office sections, and How to Play.
- No trades or draft. Free agency covers the pool, signings, releases, waivers, buyouts, offer sheets, extensions of expiring deals and the CPU market (offseason and in season); no qualifying offers.
- No player progression or regression, retirements or injuries. Without injuries, hardship 10-day exceptions are never available (the model is built and tested against synthetic injury data), and the hardship thresholds have no League Rules control yet.
- Award caveats: there are no CPU GM identities, so a CPU team's Executive of the Year is credited to its "front office"; with no draft yet, Rookie of the Year has no candidates after the first season (rookies are only the players with experience 0 and no earlier appearances).
- Difficulty has no effect.
- Owner objectives and GM confidence are never evaluated.
- Morale events from roster or off-court systems aren't generated.
- There's no team revenue or expense ledger.
- Some advanced career stats are marked unavailable.

**6.6 Technical debt.**
- The `dynasty.js` header documents "schemaVersion 7" (the actual version is 23).
- The Python prototype files at the root are unused.
- `action-chain.js` is a dead demo module.
- There's no automated CI test run. The validators are manual Node scripts, and the browser end-to-end checks used in past sessions lived in a session scratchpad, not in the repo.
- `index.html` has a large inline router script of about 460 lines.

**6.7 Recent test results** (run 2026-12-05 on `78024a0`, all exit 0; all seven were re-run 2026-12-07 for the deflections, timeouts and matchup changes and pass). Note: `validate-sim.js` creates a new randomly seeded league on every run, so its averages vary by about ±2 PPG between runs. To compare before and after a change, use a fixed saved league.
| Tool | Result |
|---|---|
| `node tools/validate-sim.js` | Deterministic & resumable: yes; consistency checks pass (stats in §4) |
| `node tools/validate-assists.js` | Assist rules hold on every made basket (self-created shots never assisted, pass-created always, own steal / offensive rebound, none on misses or free throws), the credited player threw the last pass and the scorer didn't create the shot himself after it, box assists equal assisted baskets; prints v8 vs v9 assist rates by shot type |
| `node tools/validate-turnovers.js [n]` | Every turnover kind is known and has play-by-play text. Team turnovers have no player, and every other turnover has one. Box TOV = player events + team turnovers charged to the handler. Each v13 type appears, with the big-man types mostly on C/PF. Only bad passes and lost balls are stolen. Total turnovers unchanged against v12, and v12 has none of the new types |
| `node tools/validate-blocks.js [n]` | Every block is on a blocked miss by a defender on the floor, and on a jumper by the shooter's own defender. Blocks per team game are in the NBA range, with a team spread. Rim protectors stand out (leader, top-blocker share, C vs G, 5+ block games). Scoring and FG% are unchanged against v11, and v11 keeps its old rates |
| `node tools/validate-game-highs.js` | Short season (preseason, play-in, trade) plus part of the next, through HDGameSim. Stored highs match a brute-force pass over every box score (value, tie count, ids, games played, teams, league best). Also checks: competitions never mix; Career row = best single game and total games; 2TM without double counting; leader flags (verified and "so far"); overtime games included; idempotent; backfill and the 25 → 26 migration rebuild the same store; pruned box scores are flagged incomplete; the save validates |
| `node tools/validate-technicals.js [n]` | Every technical is followed by one technical free throw for the opponent and adds no personal or team foul; box TF = technical events; a second technical ejects and the ejected player never returns; rates (player / coach technicals and ejections per game, by temperament) in NBA-like ranges; the same games at v9 call none |
| `node tools/validate-game-length.js` | Default 12 / 5; custom 10 / 8 / 6 / 1-minute quarters and 1–5-minute overtime: periods start at their length, team minutes = 5 × (regulation + OT), production per minute level, period-by-period runs (Watch Live) agree; rotation pools and coach recommendations; in-season confirmation, in-progress and finished games untouched, rotations rescaled and flagged; 24 → 25 migration; presets |
| `node tools/validate-advanced.js` | Basketball-Reference examples (LeBron 2008-09 OWS 13.73 / DWS 6.54 / WS 20.27; BPM 2017 constants, 7.6 BPM, 6.7 VORP); simulated seasons (12- and 10-minute quarters): Σ points produced / possessions ≈ team, minutes-weighted BPM = team rating exactly, DBPM = BPM − OBPM, WS = OWS + DWS, team WS vs wins (r ≈ 0.95), traded player splits, career sums, profile = Stats tab, no NaN |
| `node tools/validate-sos.js` | Hand-built schedule with worked answers (opponent records without the evaluated team, repeat matchups, played / remaining / overall, ties, omitted opponents, non-regular and canceled games ignored); simulated league: everyone ranked, tiers follow rank, values match a brute-force recomputation, league average about .500, updates as games finish, postseason doesn't change it, save untouched |
| `node tools/analyze-b2b.js [n]` | Back-to-back distribution over n new dynasties: first back-to-back (game, day, opening week, first two games, November or later), totals per team, months with 0–1 / 3+, spacing and regularity, most in 14 days, identical patterns |
| `node tools/validate-pbp.js` | Commentary coherence checks pass (ball continuity, on-floor players, assist = last pass, clocks, v4 == v3; v6: deflected passes never arrive, loose balls, steal = deflector, box DEFL = play-by-play; v8: named defenders, switches and reactions match the rebuilt matchups and the shot) |
| `node tools/validate-condition.js` | All passed (save valid after two seasons) |
| `node tools/validate-generation.js` | All targets met |
| `node tools/validate-ratings.js` | All checks passed |
| `node tools/validate-schedule.js` | Passes (travel and density stats printed) |
| `node tools/check-franchises.js` | 30 franchises + 13 expansion, logos present |
| `node tools/validate-summary.js` | Summary tab for 300 games: period scores = engine, OT columns, lead changes / ties / largest leads = engine, leaders, bar scales, discipline counts, live positions never ahead, record = live state, box-only fallback |
| `node tools/validate-contract-types.js [seed]` | (~90 s; reproducible per seed) Full / partial / non-guaranteed deals, guarantee dates and vesting, releases of each structure before and during the season (earned + unearned guaranteed), no back pay for a mid-season signing, agent guarantee responses, 10-day window / roster / proration / term (10 days or 3 games) / never into the postseason / expiry / pay and cap / notices / second deal / limit / conversion, hardship unavailable without injury data and (synthetic injuries) qualification, rejection, temporary spot, recovery and expiry, CPU guarantee and 10-day decisions, save / load and the 33 → 34 migration |
| `node tools/validate-awards.js` | (~60 s; simulates seasons) Top-10 races and stored snapshots, movement math (rising / falling / NEW), ROY rookie rule, 6MOY / 6WOY start rule, MIP off in season 1 and ranked in season 2, finalization (records, gold winners, events, headlines, idempotent, playoffs don't change it), COTY tenure split after a firing / interim / hire, EOTY with no user bias, 29-game scaling, mixed-league labels, save / load and the 32 → 33 migration |
| `node tools/validate-finances.js [franchise]` | (~30 s; simulates a season) New-dynasty finance records (cash by market, hype, prices in range), pricing (monotone attendance, recommended beats the extremes, clamping), per-game booking (attendance ≤ capacity and varied, ticket revenue = attendance × price, no preseason, dedup, hype step cap), paydays (salaries = contract earnings, cash = opening + revenue − expenses for every team), attendance ranks, payroll status math, the rollover (tax once at the close, frozen history unaffected by later rule edits, cash carried, totals reset), save / load and the 31 → 32 migration |
| `node tools/validate-free-agency.js [n]` | (~35 s; simulates a season) Initial pool over n dynasties: size, overall bands and caps, varied pools; UFA / RFA from contracts, demands within min / max and varied; roster / cap / minimum-exception / RFA rules; rejections and the cool-off; a signing (roster, contract, payroll, waived + signed log, news, valid save, export / import, 26 → 27, 27 → 28, 28 → 29, 29 → 30 and 30 → 31 migrations, no regeneration on load); desired roles (stored, varied), role reactions, acceptance rates and reasons by salary / years / role, a role refusal of a legal offer, refused offers never release anyone; promises stored, persisted and judged by morale over weeks with a saved bench rotation; option structures and amounts (standard / PO / TO, guaranteed vs conditional), invalid structures, PO raising and TO lowering acceptance, a refusal over the TO with the agent's counter, high-leverage TO refusals, a PO signing (contract, guarantee, transaction, save / load); agents (assigned, shared, stable over save / load, varied lines); CPU structure distribution; extensions (expiring list, legality, Bird rights, lowball refused, accepted deal from next season, log, promise, morale-moved price, an unhappy player refusing; at the rollover nobody is auto re-signed, Bird rights in free agency, roster floor); waivers (release to waivers, no signing meanwhile, own-release, user claims, priority, contract takeover and dead money, clearing, CPU claims with roster cuts, never over the roster size) and buyouts (refusal with the agent's number, acceptance, dead money = buyout, through waivers, log); upcoming list; offer sheets (sheet-only for another team's RFA, no options, pending sheet held and persisted, decided at the deadline and logged, CPU matching both ways, your match / unanswered sheet, 30 → 31 migration); a full season (CPU in-season signings, buyouts only after the deadline and at most 2 per team, no team re-signing its own cut, never for the user's team, rosters ≤ size, every rostered player has a morale) and offseason (valid save, CPU rosters refilled, no player in two places, CPU deals mostly standard with options only on the final season, options exercised and declined and each recorded once) |
| `node tools/validate-playoffs.js` | Bracket checks pass for 16 / 20 (play-in) / 8-team formats: empty state, projected seeds and pairings, play-in, progression, champion, history |

**6.8 Outstanding tasks.** None are assigned. The next feature needs to come from the user (see §7).

---

## 7. Roadmap

**Implied by the existing code** (placeholders and hooks already exist, but **not yet requested** as concrete tasks; confirm with the user before starting any of them):
- Front Office: trades (CPU trade AI scaled by difficulty), free-agency extras (qualifying offers, extensions for players with years left), the draft (`generateDraftClass` exists), staff hiring and firing (model in `coaching-staff.js`).
- League section: leaders and team comparisons.
- Offseason: progression and regression (`workEthic`, `GROWTH_BY_AGE`, coach `progressionMultiplier` are ready), retirements, replacing the stand-in auto re-sign.
- Owner evaluation of objectives and GM confidence.
- Morale events from roster moves.
- How to Play screen.

**Optional suggestions** (my ideas, not requested):
- Fix the stale schema doc in `dynasty.js`.
- Commit the browser e2e checks into `tools/`.
- Add a CI workflow that runs the validators.
- Optionally shorten commentary delays in Watch Live.

---

## 8. Development Guidelines

1. **Preserve working functionality.** Run the relevant `tools/validate-*.js` files before and after a change.
2. **No feature expansion** beyond the request. Don't add settings, stats, attributes or tendencies nobody asked for.
3. **Make targeted modifications instead of rewrites.** Follow the existing module pattern: a UMD wrapper, a browser global, a header doc comment, and Node compatibility for model modules.
4. **Reuse the authoritative sources:**
   - season.js for dates
   - schedule.js for games
   - standings.js for records
   - contracts.js for money
   - transactions.js for roster history
   - stats.js and career-stats.js for numbers
   - rating-config.js for generation tuning
   - HDEngine for all simulation
5. **Keep saves backward-compatible.** Bump `SCHEMA_VERSION` with a migration, and never mutate old-version logic in migrations. **Engine changes that touch rng must be version-gated** so stored games still replay.
6. **Preserve the Original, Dark and Light display modes.** Use the `theme.css` tokens and check all three.
7. **Respect the global text-size preference.** Use rem units, no fixed px fonts, and test at Extra Large.
8. **Support desktop and mobile.** Check phone widths for the drawer nav, tables and dialogs.
9. **Never fabricate data.** Show "—" or "unavailable" instead.
10. **Keep code modular.** Logic goes in model modules (no DOM) and rendering in `*-ui.js` or the shell. Use `HDDom.el` with `textContent`.
11. **Test changes.** Use the Node validators plus a Playwright browser check for UI. Chromium is preinstalled in cloud sessions, and you serve `index.html` statically.
12. **No unrelated features without approval.**
13. **Process (user's standing preferences):**
    - Develop on the assigned `claude/...` branch.
    - Always open a PR after pushing.
    - Never merge without the user's explicit OK.
    - No model names in commits, PRs or code.
    - GitHub access is through `gh api` REST only.

---

## 9. Context Recovery Notes

- **Getting oriented:** read this file. Then read the header comment of whichever module you're touching; the headers are accurate specs. `index.html`'s `<script>` order is the dependency order.
- **Running it:** serve the repo root statically (for example `python3 -m http.server`) and open `index.html`. There's no build step. Data lives in the browser's IndexedDB.
- **Testing:** `node tools/validate-sim.js` (fast), `validate-pbp.js` (fast), then the slower ones (`validate-condition.js`, `validate-schedule.js`, `validate-generation.js`, `validate-ratings.js`, about 30–60 s each).
- **History:** about 106 commits, all feature work merged through PRs #1–#48. Major milestones:
  - Title screen (#1–2), settings (#3), New Dynasty (#4), saves (#5), owners and dashboard (#6), league rules (#7)
  - Roster and profiles (#8–10), season utility (#11–12), customize league
  - Schedule (#30–32), engine, Watch Live and Advance (#33–34), calendar, trade deadline, All-Star (#35–37)
  - Standings (#38), engine v2 (#39), secondary logos (#40–41), Rotations (#42)
  - Energy and morale with engine v3 and schema 23 (#43), slow live speeds (#44), Pages deploy (#45)
  - Action-chain demo (#46), commentary with engine v4 (#47), shot distances (#48)
- **Sensitive invariants (don't break):**
  - v1–v4 engine replay equality (v5 is the current version).
  - `HDGameSim.finish` idempotency.
  - The single storage gateway (`save-manager.js`).
  - All date handling in `season.js`.
  - Overall computed from attributes.
  - Identity generated independently of ratings.
  - Play-by-play text never stored.
- **Branch:** work branch `claude/hoops-dynasty-title-typography-tjg3v9`; default branch `main`.
