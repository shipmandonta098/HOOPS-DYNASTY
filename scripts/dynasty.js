/* ==========================================================================
   HOOPS DYNASTY — dynasty model (no DOM, no storage; browser or Node)

   - LEAGUE_RULES / validateSetup(): League Setup limits and checks.
   - createDynasty(): builds a brand-new dynasty from setup choices + the
     default franchise data.
   - migrate(): upgrades any older save format to the current one.
   - validateDynasty(): strict structural check used for imports and
     before anything is written to storage.
   - summarize(): the small record shown on save cards / Continue.
   - exportPayload() / parseExport() / exportFilename(): the JSON file format.
   - teamOverall(): the one place team strength is read from.

   SAVE FORMAT (schemaVersion 7)
   {
     schemaVersion: 7,
     id,                         // permanent dynasty ID, never reused
     createdAt, updatedAt, lastPlayedAt,          // ISO timestamps
     league:   { name, foundedYear, conferences[{ id, name, teamIds[] }], teamIds[],
                 rules: { seasonGames, playoffRounds, playoffSeries, playoffByes, playoffPlayIn, playoffSplit, playoffReseed, difficulty,
                          rosterSize, salaryCap, luxuryTax, playerGender, playerFemalePct, coachGender, coachFemalePct,
                          ownerGender, ownerFemalePct } },   // chosen at creation (personnel: scripts/personnel.js)
     gm:       { name, teamId },
     calendar: { startYear, seasonYear, seasonLabel, phase, currentDate },
     onboarding: { ownerIntroCompleted, completedAt },
     userTeamId,
     teams: [{ id, franchiseId, city, name, fullName, abbreviation, logo,
               secondaryLogo, colors{primary,secondary,tertiary}, marketSize,
               population, conference, division, arena{name,capacity},
               overall, ratingSource, control: 'human' | 'cpu' }],
     owners:    [owner]                           // scripts/ownership.js
     players:   [player]       // roster.js (ratings) + player-identity.js (who they are)
                               // + player-bio.js (weight, birthdate, experience)
                               // + player-career.js (draft, debut, relatives)
     rosterHistory: [{ seasonYear, seasonLabel, archivedAt, players[], lineups{} }]
                                                  // end-of-season snapshots (newest last)
     lineups:   { teamId: { PG, SG, SF, PF, C } } // player ids
     standings: { teamId: { wins, losses, streak{type,count}, conferenceRank } }
     stats:     { season: { seasonYear, teams{}, players{} } }  // totals
     finances:  { seasonYear, config{ salaryCap, luxuryTax, ... }, teams{} }
     leagueStats: { version, seasons{} }          // Stats section database (league-stats.js)
     gameHighs: { version, players{}, leagues{} } // player Game Highs (game-highs.js)
     pregameSnapshots: { version, games{} }       // the matchup at tip-off, per game (matchup-snapshots.js)
     honors: { version, settings, since, seasons{}, items[] }   // Player/Rookie of the Week/Month (honors.js)
     // Future systems (rosters, contracts, schedule, standings, history...)
     // add their own top-level keys. Unknown keys are preserved by
     // storage, export and import, so nothing is dropped between versions.
   }

   To change the format: bump SCHEMA_VERSION and add MIGRATIONS[old].
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDDynasty = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SCHEMA_VERSION = 77;

  // Sibling modules (globals in the browser, require() in Node).
  var isNode = typeof module === 'object' && module.exports;
  function dep(name, path) {
    return isNode ? require(path) : (typeof self !== 'undefined' ? self : this)[name];
  }
  // the seed generation and the sim draw from (HDRandom.seedOf: save.seed, else the save id)
  function seedOf(save) { return deps().random.seedOf(save); }

  function deps() {
    return {
      franchises: dep('HDFranchises', '../data/franchises.js'),
      owners: dep('HDOwners', '../data/owners.js'),
      roster: dep('HDRoster', './roster.js'),
      random: dep('HDRandom', './random.js'),
      ownership: dep('HDOwnership', './ownership.js'),
      stats: dep('HDStats', './stats.js'),
      finance: dep('HDFinance', './finance.js'),
      franchiseFinance: dep('HDFranchiseFinance', './franchise-finance.js'),
      awards: dep('HDAwards', './awards.js'),
      portraits: dep('HDPortraits', './portraits.js'),
      playerBio: dep('HDPlayerBio', './player-bio.js'),
      playerIdentity: dep('HDPlayerIdentity', './player-identity.js'),
      nationalities: dep('HDNationalities', '../data/nationalities.js'),
      playerCareer: dep('HDPlayerCareer', './player-career.js'),
      season: dep('HDSeason', './season.js'),
      playoffFormat: dep('HDPlayoffFormat', './playoff-format.js'),
      personnel: dep('HDPersonnel', './personnel.js'),
      draftRules: dep('HDDraftRules', './draft-rules.js'),
      financialRules: dep('HDFinancialRules', './financial-rules.js'),
      allStar: dep('HDAllStar', './all-star.js'),
      energy: dep('HDEnergy', './energy.js'),
      teams: dep('HDTeams', './teams.js'),
      playerAttributes: dep('HDPlayerAttributes', './player-attributes.js'),
      news: dep('HDNews', './news.js'),
      morale: dep('HDMorale', './morale.js'),
      mental: dep('HDPlayerMental', './player-mental.js'),
      careerStats: dep('HDCareerStats', './career-stats.js'),
      rotations: dep('HDRotations', './rotations.js'),
      contracts: dep('HDContracts', './contracts.js'),
      freeAgency: dep('HDFreeAgency', './free-agency.js'),
      transactions: dep('HDTransactions', './transactions.js'),
      coaches: dep('HDCoaches', './coaches.js'),
      staff: dep('HDStaff', './coaching-staff.js'),
      schedule: dep('HDSchedule', './schedule.js'),
      leagueStats: dep('HDLeagueStats', './league-stats.js'),
      gameHighs: dep('HDGameHighs', './game-highs.js'),
      tendencies: dep('HDTendencies', './player-tendencies.js'),
      rosterMod: dep('HDRoster', './roster.js'),
      trades: dep('HDTrades', './trades.js'),
      draft: dep('HDDraft', './draft.js'),
      gmOffice: dep('HDGMOffice', './gm-office.js'),
      powerRankings: dep('HDPowerRankings', './power-rankings.js'),
      leagueRecords: dep('HDLeagueRecords', './league-records.js'),
      teamOps: dep('HDTeamOps', './team-ops.js'),
      reputation: dep('HDReputation', './reputation.js'),
      expansion: dep('HDExpansion', './expansion.js'),
      watchlist: dep('HDWatchList', './watchlist.js'),
      snapshots: dep('HDMatchupSnapshots', './matchup-snapshots.js'),
      honors: dep('HDHonors', './honors.js'),
      development: dep('HDDevelopment', './development.js'),
      retirement: dep('HDRetirement', './retirement.js'),
      hallOfFame: dep('HDHallOfFame', './hall-of-fame.js'),
      family: dep('HDFamily', './family.js'),
      maternity: dep('HDMaternity', './maternity.js'),
      deaths: dep('HDDeaths', './deaths.js'),
      jerseys: dep('HDJerseys', './jerseys.js'),
      commissioner: dep('HDCommissioner', './commissioner.js'),
      suspensions: dep('HDSuspensions', './suspensions.js'),
      compareSaved: dep('HDPlayerCompareSaved', './player-compare-saved.js'),
      rivalries: dep('HDRivalries', './rivalries.js')
    };
  }
  var EXPORT_FORMAT = 'hoops-dynasty-save';

  // Setup limits. The player picks the INAUGURAL SEASON YEAR: the year the
  // first season ENDS (2026 -> the 2025–26 season, preseason October 2025).
  // Only technical year limits apply (see scripts/season.js); the default is
  // the current real-world year (HDSeason.currentYear()).
  var SEASON = isNode ? require('./season.js') : (typeof self !== 'undefined' ? self : this).HDSeason;
  var LEAGUE_RULES = Object.freeze({
    minInauguralYear: SEASON.MIN_INAUGURAL_YEAR,
    maxInauguralYear: SEASON.MAX_INAUGURAL_YEAR,
    nameMinLength: 2,
    nameMaxLength: 40
  });

  /* --- League rules (chosen in New Dynasty > League Rules) ---------------- */

  // All-Star Weekend rules (scripts/all-star-rules.js)
  var ASR = (isNode ? require('./all-star-rules.js') : (typeof self !== 'undefined' ? self : this).HDAllStarRules);
  var TZM = (isNode ? require('./sim-tendencies.js') : (typeof self !== 'undefined' ? self : this).HDSimTendencies);
  // Player Life Events (scripts/life-rules.js)
  var LIFE = (isNode ? require('./life-rules.js') : (typeof self !== 'undefined' ? self : this).HDLifeRules);
  var RULE_OPTIONS = Object.freeze({
    // Any whole number of regular-season games; these are just quick picks. HDSchedule.analyze checks
    // that a length fits the league's teams and calendar (every game needs two teams; density rules).
    seasonGames: [82, 72, 60, 58, 44, 41, 40, 29, 20],
    seasonGamesRange: { min: 1, max: 200 },
    // Opponent quotas per team (HDSchedule.quotasOf): a whole number or 'auto' (the generator decides).
    // Interconference games are the rest of the season when both are explicit.
    divisionGames: { min: 0, max: 200 },
    conferenceGames: { min: 0, max: 200 },
    // Regular-season window: opening night (month-day, July–December = the season's first year) and an
    // optional finale (month-day; null = automatic from the season length and Season Calendar)
    openingDate: { default: '10-21' },
    endDate: { default: null },
    // Trade deadline (HDSchedule.tradeDeadlineFor): one league-wide date, fixed when the season's
    // schedule is generated — when a share of the league's regular-season games has been played,
    // or on a month-day inside the regular season. Off: trades all regular season (never in the playoffs).
    tradeDeadline: {
      'on':  { label: 'On', detail: 'Trading closes at the deadline and reopens after the Finals.' },
      'off': { label: 'Off', detail: 'No deadline: trades are allowed throughout the regular season (still never during the playoffs).' }
    },
    tradeDeadlineMode: {
      'percent': { label: 'Share of the season', detail: 'When that share of the league’s regular-season games has been played (one league-wide date).' },
      'date':    { label: 'Calendar date', detail: 'A month and day inside the regular season.' }
    },
    tradeDeadlinePct: { min: 0, max: 100 },
    tradeDeadlineDate: { default: '02-05' },
    // Calendar format (scripts/season.js CALENDARS): from the next season (never mid-season)
    calendarFormat: {
      'dual':   { label: 'Dual calendar year', detail: 'NBA-style: the season opens in the fall and ends the next year (for example 2025–26).' },
      'single': { label: 'Single calendar year', detail: 'WNBA-style: the regular season and the playoffs fall in one calendar year (for example 2026).' }
    },
    playoffFormat: {
      'play-in': { label: '20 teams with play-in', detail: 'Top 6 per conference advance; seeds 7–10 meet in a play-in tournament.', teamsPerConference: 10 },
      'sixteen': { label: '16 teams', detail: 'Top 8 per conference advance directly.', teamsPerConference: 8 },
      'eight':   { label: '8 teams', detail: 'Only the top 4 per conference make the playoffs.', teamsPerConference: 4 }
    },
    seriesLength: [7, 5, 3],         // pre-settings shortcuts (playoffFormat / seriesLength inputs map to the rules below)
    // Playoff format (scripts/playoff-format.js): rounds, a series length per round, byes, play-in, conference split, reseeding
    playoffRoundsRange: { min: 1, max: 6 },
    playoffSeriesLengths: [1, 3, 5, 7, 9, 11],
    playoffPlayIn: { 'off': { label: 'Off', detail: 'Every playoff place is decided by the regular-season standings.' }, 'on': { label: 'On', detail: 'The last two playoff places of each bracket are decided by a play-in tournament between the next four teams.' } },
    playoffSplit: { 'on': { label: 'On', detail: 'Each conference qualifies and seeds its own half of the bracket; the conference champions meet in the League Finals.' }, 'off': { label: 'Off', detail: 'The best teams in the league standings qualify, whatever their conference, and are seeded together.' } },
    playoffReseed: { 'off': { label: 'Off', detail: 'A fixed bracket: series winners follow their bracket path.' }, 'on': { label: 'On', detail: 'After each round the highest remaining seed meets the lowest, by original seed.' } },
    difficulty: {
      'rookie':       { label: 'Rookie',       detail: 'Forgiving owners and generous CPU trade partners.' },
      'pro':          { label: 'Pro',          detail: 'A balanced, realistic front-office challenge.' },
      'all-star':     { label: 'All-Star',     detail: 'Shrewd CPU general managers and higher expectations.' },
      'hall-of-fame': { label: 'Hall of Fame', detail: 'Ruthless trade AI and owners with little patience.' }
    },
    rosterSize: { min: 13, max: 17 },
    // Hardship exception thresholds (data/contract-rules.js HARDSHIP has the same defaults).
    // Settings → League Rules (Hardship Exception); read from player injury records (scripts/injuries.js).
    hardshipPlayers: { min: 2, max: 8 },     // players out with qualifying injuries or illnesses
    hardshipGames: { min: 1, max: 10 },      // consecutive team games each has missed
    hardshipDays: { min: 3, max: 42 },       // days each is still expected to be out
    // Trades (scripts/trades.js): how many future drafts' picks can be traded
    tradePickYears: { min: 3, max: 7 },
    // Draft & Lottery (scripts/draft-rules.js holds the option texts and the lottery arithmetic)
    draftRounds: { min: 1, max: 7 }, lotteryBottom: { min: 2, max: 60 }, lotteryDraws: { min: 1, max: 40 },
    draftMinAge: { min: 17, max: 22 }, draftMaxAge: { min: 17, max: 26 }, draftClassCustom: { min: 10, max: 400 },
    rookieYears: { min: 2, max: 5 }, rookieOptionYears: { min: 0, max: 4 }, laterRoundYears: { min: 1, max: 3 },
    // Expansion (scripts/expansion.js: the same ranges as HDExpansion.OPTIONS)
    expansionProtect: { min: 4, max: 13 },
    expansionMaxLoss: { min: 1, max: 3 },
    expansionPicks: { min: 6, max: 15 },
    expansionPerYear: { min: 1, max: 4 },
    expansionOrder: {
      'alternate': { label: 'Alternating', detail: 'New franchises take turns in the same order every round.' },
      'snake': { label: 'Snake', detail: 'The order reverses every round.' }
    },
    // Hall of Fame (scripts/hall-of-fame.js)
    hofEnabled: {
      'on': { label: 'On', detail: 'An induction ceremony every offseason.' },
      'off': { label: 'Off', detail: 'No ceremonies. Members already inducted stay in the Hall of Fame.' }
    },
    hofWait: { min: 1, max: 5 },
    hofStandard: {
      'strict': { label: 'Strict', detail: 'Only the clearest all-time careers get in.' },
      'standard': { label: 'Standard', detail: 'All-time greats, and borderline careers after some years on the ballot.' },
      'lenient': { label: 'Lenient', detail: 'Strong careers get in sooner; still no automatic inductions.' }
    },
    hofTiming: {
      'after-free-agency': { label: 'After free agency', detail: 'At the end of the offseason, after the draft and free agency.' },
      'after-finals': { label: 'After the Finals', detail: 'The day the Finals end, right after the season’s retirements.' }
    },
    // Rivalries (scripts/rivalries.js)
    rivalries: { 'on': { label: 'On', detail: 'Rivalries grow from close games, overtimes, comebacks, playoff series, confrontations and trades, and fade without them.' }, 'off': { label: 'Off', detail: 'No rivalry tracking. Rivalries already on record are kept but don’t change.' } },
    rivalryTeams: { 'on': { label: 'On', detail: 'Rivalries between franchises.' }, 'off': { label: 'Off', detail: 'No franchise rivalries are tracked.' } },
    rivalryPlayers: { 'on': { label: 'On', detail: 'Rivalries between players: scoring duels, game-winners, double technicals, playoff series and award races.' }, 'off': { label: 'Off', detail: 'No player rivalries are tracked.' } },
    rivalryGeo: { 'on': { label: 'On', detail: 'Nearby cities and division opponents start with a small foundation (never a rivalry on its own).' }, 'off': { label: 'Off', detail: 'Every rivalry starts from nothing.' } },
    rivalryGrowth: { 'slow': { label: 'Slow', detail: 'Rivalries take longer to build.' }, 'standard': { label: 'Standard', detail: 'The standard pace.' }, 'fast': { label: 'Fast', detail: 'Rivalries build faster from the same events.' } },
    rivalryDecay: { 'slow': { label: 'Slow', detail: 'Rivalries cool slowly between meetings.' }, 'standard': { label: 'Standard', detail: 'Rivalries cool by about a fifth each season without meaningful meetings.' }, 'fast': { label: 'Fast', detail: 'Rivalries fade quickly without new meetings.' } },
    rivalryAttendance: { 'on': { label: 'On', detail: 'Rivalry games draw more fans (more as the rivalry grows; never past capacity or the ticket price), and results against established rivals move fan hype during the season.' }, 'off': { label: 'Off', detail: 'Rivalries don’t affect attendance or fan hype.' } },
    rivalryNews: { 'on': { label: 'On', detail: 'The News Feed reports significant rivalry developments: new intensity levels, reignitions, streaks, dramatic games, playoff rematches and big upcoming meetings.' }, 'off': { label: 'Off', detail: 'No rivalry stories in the News Feed.' } },
    rivalryTicker: { 'on': { label: 'On', detail: 'Significant rivalry stories also run in the League News ticker.' }, 'off': { label: 'Off', detail: 'Rivalry stories stay out of the ticker (they still appear in the News Feed).' } },
    expansionRookie: {
      'after-lottery': { label: 'After the lottery picks', detail: 'A new franchise picks right after the drawn lottery selections, outside the weighted lottery.' },
      'first-non-lottery': { label: 'After all lottery teams', detail: 'A new franchise picks after every lottery team and before the playoff teams.' },
      'last': { label: 'Last in each round', detail: 'A new franchise picks after every existing team.' }
    },
    // Personnel generation (scripts/personnel.js): who is generated in each category — players,
    // coaches, owners — set independently. Applies to people generated from then on; nobody who
    // already exists changes. Each category also has a women's share 0–100 for Custom Distribution
    // (playerFemalePct / coachFemalePct / ownerFemalePct).
    playerGender: {
      'male':   { label: 'Male', detail: 'Every new player is a man.' },
      'female': { label: 'Female', detail: 'Every new player is a woman: shorter at every position, far fewer dunks, women’s college powerhouses.' },
      'custom': { label: 'Custom Distribution', detail: 'Men and women in the share you choose, on the same rosters, standings, drafts and leaderboards.' }
    },
    coachGender: {
      'male':   { label: 'Male', detail: 'Every new coach is a man.' },
      'female': { label: 'Female', detail: 'Every new coach is a woman.' },
      'custom': { label: 'Custom Distribution', detail: 'Men and women in the share you choose. Gender never affects a coach’s ability, contract or hiring.' }
    },
    ownerGender: {
      'male':   { label: 'Male', detail: 'Every new owner is a man.' },
      'female': { label: 'Female', detail: 'Every new owner is a woman.' },
      'custom': { label: 'Custom Distribution', detail: 'Men and women in the share you choose. Gender never affects an owner’s wealth, personality or traits.' }
    },
    femalePct: { min: 0, max: 100 },
    // Financial Rules (scripts/financial-rules.js holds every range and the validation)
    salaryCap: { min: 1000000, max: 2000000000 },
    luxuryTax: { min: 1000000, max: 3000000000 },
    // Schedule (scripts/schedule.js) — used when a season's schedule is generated
    enablePreseason: { 'off': { label: 'Off', detail: 'No exhibition games: the season opens on opening night.' }, 'on': { label: 'On', detail: 'Exhibition games before opening night; they never count toward records or regular-season stats.' } },
    preseasonGames: [2, 3, 4, 5, 6, 8],     // quick picks; any whole number 1–20
    preseasonGamesRange: { min: 1, max: 20 },
    // Game rules (scripts/game-engine.js). Game length: four quarters of quarterMinutes,
    // overtime periods of overtimeMinutes (see gameLength)
    quarterMinutes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    overtimeMinutes: [1, 2, 3, 4, 5],
    shotClock: [20, 24, 30],
    foulLimit: [5, 6],
    // Scheduling Method (HDSchedule.methodOf): how the regular-season opponents are chosen
    schedulingMethod: {
      'conference': { label: 'Conference-Based', detail: 'Division and conference games first (NBA-style), with the division and conference quotas met exactly.' },
      'balanced':   { label: 'Balanced League', detail: 'Distributes regular-season games as evenly as possible across all franchises, regardless of conference or division alignment. Recommended for leagues with uneven conferences or unconventional league structures.' },
      'custom':     { label: 'Custom', detail: 'Your division and conference quotas, adjusted where this league’s structure needs it (with automatic adjustment on).' }
    },
    autoAdjustQuotas: {
      'on':  { label: 'On', detail: 'Quotas that can’t be met for every team are changed as little as possible; the season length never changes.' },
      'off': { label: 'Off', detail: 'Quotas are met exactly, or the schedule is refused with the reason.' }
    },
    scheduleFormat: {
      'nba':      { label: 'NBA-style', detail: 'Division rivals 4 times, conference opponents 3–4 times (rotating each year), the other conference twice.' },
      'balanced': { label: 'Balanced', detail: 'Every opponent about equally often, regardless of division or conference.' }
    },
    backToBacks: {
      'fewer':    { label: 'Fewer', detail: 'About 9 back-to-backs per team in an 82-game season.' },
      'standard': { label: 'Standard', detail: 'About 13–16 back-to-backs per team, like the modern pro game.' },
      'more':     { label: 'More', detail: 'About 18–20 back-to-backs per team: a grueling schedule.' }
    },
    seasonCalendar: {
      'compressed': { label: 'Compressed', detail: 'About 150 days for 82 games (scaled to the season length): more games in less time.' },
      'standard':   { label: 'Standard', detail: 'About 176 days for 82 games (scaled to the season length): late October to mid-April.' },
      'extended':   { label: 'Extended', detail: 'About 190 days for 82 games (scaled to the season length): more rest between games.' }
    },
    allStarBreak: { 'on': { label: 'On', detail: ASR.OPTIONS.allStarBreak.on.detail }, 'off': { label: 'Off', detail: ASR.OPTIONS.allStarBreak.off.detail } },
    holidayGames: { 'on': { label: 'On', detail: 'Five marquee matchups on Christmas Day.' }, 'off': { label: 'Off', detail: 'Christmas is an ordinary game day.' } },
    travelOptimization: { 'on': { label: 'On', detail: 'Road trips group nearby cities; long flights between back-to-backs are avoided.' }, 'off': { label: 'Off', detail: 'Opponents are scheduled without regard to travel.' } },
    densityRules: {
      'modern':  { label: 'Modern', detail: 'No 3 straight days, no 4 games in 5 nights, no 8 in 12, no 18 in 30.' },
      'relaxed': { label: 'Relaxed', detail: 'Allows tighter stretches (still never 3 straight days) for compressed seasons.' }
    }
  });
  // Schedule rules that are a choice from a list (validated generically)
  var SCHEDULE_CHOICES = ['calendarFormat', 'enablePreseason', 'schedulingMethod', 'autoAdjustQuotas', 'scheduleFormat', 'backToBacks', 'seasonCalendar', 'allStarBreak', 'holidayGames', 'travelOptimization', 'densityRules'];

  // Financial Rules defaults for a new dynasty (scripts/financial-rules.js; existing saves keep theirs: migration 58)
  var FIN = (isNode ? require('./financial-rules.js') : (typeof self !== 'undefined' ? self : this).HDFinancialRules);
  var DEFAULT_RULES = Object.freeze(Object.assign({
    seasonGames: 82,
    divisionGames: 16,
    conferenceGames: 36,
    openingDate: '10-21',
    endDate: null,
    calendarFormat: 'dual',
    tradeDeadline: 'on',
    tradeDeadlineMode: 'percent',
    tradeDeadlinePct: 65,
    tradeDeadlineDate: '02-05',
    playoffRounds: 4,                // 16-team bracket, four best-of-7 rounds, no byes, no play-in, by conference
    playoffSeries: '7,7,7,7',
    playoffByes: 0,
    playoffPlayIn: 'off',
    playoffSplit: 'on',
    playoffReseed: 'off',
    difficulty: 'pro',
    rosterSize: 15,
    hardshipPlayers: 4,
    hardshipGames: 3,
    hardshipDays: 14,
    tradePickYears: 7,
    draftEnabled: 'on',
    draftRounds: 2,
    lotteryEnabled: 'on',
    lotteryFormat: 'weighted',
    lotteryEligibility: 'non-playoff',
    lotteryBottom: 14,
    lotteryDraws: 4,
    lotteryOdds: '',
    draftMinAge: 19,
    draftMaxAge: 23,
    draftClassSize: 'auto',
    draftClassCustom: 90,
    draftQuality: 'normal',
    pickTrading: 'on',
    pickProtections: 'on',
    pickSwaps: 'on',
    stepienRule: 'on',
    rookieScale: 'on',
    rookieYears: 4,
    rookieOptionYears: 2,
    laterRoundYears: 2,
    expansionProtect: 8,
    expansionMaxLoss: 1,
    expansionPicks: 12,
    expansionPerYear: 2,
    expansionOrder: 'alternate',
    expansionRookie: 'after-lottery',
    hofEnabled: 'on',
    hofWait: 3,
    hofStandard: 'standard',
    hofTiming: 'after-free-agency',
    rivalries: 'on',
    rivalryTeams: 'on',
    rivalryPlayers: 'on',
    rivalryGeo: 'on',
    rivalryGrowth: 'standard',
    rivalryDecay: 'standard',
    rivalryAttendance: 'on',
    rivalryNews: 'on',
    rivalryTicker: 'on',
    playerGender: 'male',
    playerFemalePct: 50,
    coachGender: 'custom',
    coachFemalePct: 10,
    ownerGender: 'custom',
    ownerFemalePct: 15,
    salaryCap: FIN.DEFAULTS.salaryCap,
    luxuryTax: FIN.DEFAULTS.luxuryTax,
    enablePreseason: 'off',
    preseasonGames: 4,
    quarterMinutes: 12,
    overtimeMinutes: 5,
    shotClock: 24,
    foulLimit: 6,
    schedulingMethod: 'conference',
    autoAdjustQuotas: 'on',
    scheduleFormat: 'nba',
    backToBacks: 'standard',
    seasonCalendar: 'standard',
    allStarBreak: 'on',
    holidayGames: 'on',
    travelOptimization: 'on',
    densityRules: 'modern'
  }, (function () { var o = {}; FIN.NEW_KEYS.forEach(function (k) { o[k] = FIN.DEFAULTS[k]; }); ASR.NEW_KEYS.concat(ASR.GAME_KEYS).forEach(function (k) { o[k] = ASR.DEFAULTS[k]; }); TZM.KEYS.forEach(function (k) { o[k] = TZM.DEFAULTS[k]; }); LIFE.KEYS.forEach(function (k) { o[k] = LIFE.DEFAULTS[k]; }); return o; })()));

  var RIVALRY_RULES = ['rivalries', 'rivalryTeams', 'rivalryPlayers', 'rivalryGeo', 'rivalryGrowth', 'rivalryDecay', 'rivalryAttendance', 'rivalryNews', 'rivalryTicker'];

  // Accepts form values (strings OK; money may be given in $M via
  // salaryCapM / luxuryTaxM). -> { valid, errors{}, values }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function validateRules(input) {
    input = input || {};
    var errors = {};
    var o = RULE_OPTIONS;
    function num(v) { return typeof v === 'number' ? v : Number(String(v == null ? '' : v).replace(/[$,\s]/g, '')); }
    function money(key) {
      if (input[key + 'M'] != null && String(input[key + 'M']).trim() !== '') return Math.round(num(input[key + 'M']) * 1e6);
      return input[key] != null ? Math.round(num(input[key])) : DEFAULT_RULES[key];
    }
    var v = {
      seasonGames: input.seasonGames != null ? num(input.seasonGames) : DEFAULT_RULES.seasonGames,
      difficulty: input.difficulty || DEFAULT_RULES.difficulty,
      rosterSize: input.rosterSize != null ? num(input.rosterSize) : DEFAULT_RULES.rosterSize,
      salaryCap: money('salaryCap'),
      luxuryTax: money('luxuryTax'),
      preseasonGames: input.preseasonGames != null && input.preseasonGames !== '' ? num(input.preseasonGames) : DEFAULT_RULES.preseasonGames
    };
    // opponent quotas: a whole number or 'auto' (blank = Automatic; 0 is a real zero)
    ['divisionGames', 'conferenceGames'].forEach(function (k) {
      // absent (an older caller): the standard 16 / 36 for 82 games, otherwise Automatic, as in the migration
      var raw = input[k] !== undefined ? input[k] : Number(input.seasonGames != null ? input.seasonGames : DEFAULT_RULES.seasonGames) === 82 ? DEFAULT_RULES[k] : 'auto';
      if (raw === 'auto' || raw === null || String(raw).trim() === '') { v[k] = 'auto'; return; }
      v[k] = num(raw);
      if (!Number.isInteger(v[k]) || v[k] < o[k].min || v[k] > o[k].max) errors[k] = (k === 'divisionGames' ? 'Division' : 'Conference') + ' games must be a whole number (0 or more) or Automatic.';
    });
    // regular-season dates (month-day)
    function md(x) { var m = /^(\d{1,2})-(\d{1,2})$/.exec(String(x == null ? '' : x).trim()); if (!m) return null; var mo = Number(m[1]), d = Number(m[2]);
      return mo >= 1 && mo <= 12 && d >= 1 && d <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1] ? pad2(mo) + '-' + pad2(d) : null; }
    v.openingDate = input.openingDate == null || input.openingDate === '' ? DEFAULT_RULES.openingDate : md(input.openingDate);
    if (!v.openingDate) { errors.openingDate = 'Choose a valid opening date (month and day).'; v.openingDate = input.openingDate; }
    v.endDate = input.endDate == null || input.endDate === '' || input.endDate === 'auto' ? null : md(input.endDate);
    if (input.endDate != null && input.endDate !== '' && input.endDate !== 'auto' && !v.endDate) { errors.endDate = 'Choose a valid ending date (month and day), or leave it automatic.'; v.endDate = input.endDate; }
    // trade deadline: on / off, a share of the season (whole percent) or a month-day
    ['tradeDeadline', 'tradeDeadlineMode'].forEach(function (k) {
      v[k] = input[k] || DEFAULT_RULES[k];
      if (!Object.prototype.hasOwnProperty.call(o[k], v[k])) errors[k] = k === 'tradeDeadline' ? 'Choose whether the league has a trade deadline.' : 'Choose how the trade deadline is set.';
    });
    var rawPct = input.tradeDeadlinePct == null || String(input.tradeDeadlinePct).trim() === '' ? DEFAULT_RULES.tradeDeadlinePct : String(input.tradeDeadlinePct).trim().replace(/%$/, '');
    v.tradeDeadlinePct = num(rawPct);
    if (!Number.isInteger(v.tradeDeadlinePct) || v.tradeDeadlinePct < o.tradeDeadlinePct.min || v.tradeDeadlinePct > o.tradeDeadlinePct.max) { errors.tradeDeadlinePct = 'The trade deadline must be a whole percentage, 0–100%.'; v.tradeDeadlinePct = rawPct; }
    v.tradeDeadlineDate = input.tradeDeadlineDate == null || input.tradeDeadlineDate === '' ? DEFAULT_RULES.tradeDeadlineDate : md(input.tradeDeadlineDate);
    if (!v.tradeDeadlineDate) { errors.tradeDeadlineDate = 'Choose a valid trade deadline date (month and day).'; v.tradeDeadlineDate = input.tradeDeadlineDate; }
    ['hardshipPlayers', 'hardshipGames', 'hardshipDays'].forEach(function (k) {
      v[k] = input[k] != null && input[k] !== '' ? num(input[k]) : DEFAULT_RULES[k];
      if (!Number.isInteger(v[k]) || v[k] < o[k].min || v[k] > o[k].max) errors[k] = 'Hardship rule ' + k + ' must be ' + o[k].min + '–' + o[k].max + '.';
    });
    ['quarterMinutes', 'overtimeMinutes', 'shotClock', 'foulLimit'].forEach(function (k) {
      v[k] = input[k] != null && input[k] !== '' ? num(input[k]) : DEFAULT_RULES[k];
      if (o[k].indexOf(v[k]) === -1) errors[k] = 'Choose an option for ' + k + '.';
    });
    v.tradePickYears = input.tradePickYears != null && input.tradePickYears !== '' ? num(input.tradePickYears) : DEFAULT_RULES.tradePickYears;
    if (!Number.isInteger(v.tradePickYears) || v.tradePickYears < o.tradePickYears.min || v.tradePickYears > o.tradePickYears.max) errors.tradePickYears = 'Tradable future drafts must be ' + o.tradePickYears.min + '–' + o.tradePickYears.max + '.';
    // Simulation Tendencies (HDSimTendencies): numbers in range; missing = the neutral default
    var tzErr = {}; TZM.validate(input).forEach(function (e) { tzErr[e.key] = e.message; });
    TZM.KEYS.forEach(function (k) {
      if (tzErr[k]) errors[k] = tzErr[k];
      else v[k] = input[k] != null && input[k] !== '' ? (function () { var o = {}; o[k] = input[k]; return TZM.normalize(o)[k]; })() : DEFAULT_RULES[k];
    });
    // Player Life Events (HDLifeRules): percentages 0–100, two decimals; missing = the default
    var lfErr = {}; LIFE.validate(input).forEach(function (e) { lfErr[e.key] = e.message; });
    var lfv = LIFE.normalize(input);
    LIFE.KEYS.forEach(function (k) { if (lfErr[k]) errors[k] = lfErr[k]; else v[k] = lfv[k]; });
    // All-Star Weekend (HDAllStarRules.validate; the host franchise against the league: changeRules)
    var asv = ASR.validate(input);
    Object.keys(asv.values).forEach(function (k) { v[k] = asv.values[k]; });
    Object.keys(asv.errors).forEach(function (k) { errors[k] = asv.errors[k]; });
    // Draft & Lottery (HDDraftRules.validate; the lottery against the league: changeRules / createDynasty)
    var dr = deps().draftRules.validate(input);
    Object.keys(dr.values).forEach(function (k) { v[k] = dr.values[k]; });
    Object.keys(dr.errors).forEach(function (k) { errors[k] = dr.errors[k]; });
    var EXP_LABEL = { expansionProtect: 'Protected players per team', expansionMaxLoss: 'Players a team can lose', expansionPicks: 'Expansion-draft selections per new team', expansionPerYear: 'New franchises per offseason' };
    Object.keys(EXP_LABEL).forEach(function (k) {
      v[k] = input[k] != null && input[k] !== '' ? num(input[k]) : DEFAULT_RULES[k];
      if (!Number.isInteger(v[k]) || v[k] < o[k].min || v[k] > o[k].max) errors[k] = EXP_LABEL[k] + ' must be ' + o[k].min + '–' + o[k].max + '.';
    });
    ['expansionOrder', 'expansionRookie', 'hofEnabled', 'hofStandard', 'hofTiming'].concat(RIVALRY_RULES).forEach(function (k) {
      v[k] = input[k] || DEFAULT_RULES[k];
      if (!Object.prototype.hasOwnProperty.call(o[k], v[k])) errors[k] = 'Choose an option for ' + k + '.';
    });
    v.hofWait = input.hofWait != null && input.hofWait !== '' ? num(input.hofWait) : DEFAULT_RULES.hofWait;
    if (!Number.isInteger(v.hofWait) || v.hofWait < o.hofWait.min || v.hofWait > o.hofWait.max) errors.hofWait = 'The Hall of Fame waiting period must be ' + o.hofWait.min + '–' + o.hofWait.max + ' years.';
    if (!errors.expansionPicks && !errors.rosterSize && v.expansionPicks > v.rosterSize) errors.expansionPicks = 'Expansion-draft selections can’t exceed the roster size (' + v.rosterSize + ').';
    if (errors.quarterMinutes) errors.quarterMinutes = 'Quarter length must be a whole number of minutes, 1–12.';
    if (errors.overtimeMinutes) errors.overtimeMinutes = 'Overtime length must be a whole number of minutes, 1–5.';
    SCHEDULE_CHOICES.forEach(function (k) {
      v[k] = input[k] || DEFAULT_RULES[k];
      if (!Object.prototype.hasOwnProperty.call(o[k], v[k])) errors[k] = 'Choose an option for ' + k + '.';
    });
    // 0 is accepted while the preseason is off (older callers and presets used it for "no preseason")
    if (!Number.isInteger(v.preseasonGames) || (v.preseasonGames < o.preseasonGamesRange.min && !(v.preseasonGames === 0 && v.enablePreseason !== 'on')) || v.preseasonGames > o.preseasonGamesRange.max) errors.preseasonGames = 'Preseason games must be a whole number, ' + o.preseasonGamesRange.min + '–' + o.preseasonGamesRange.max + '.';
    if (!Number.isInteger(v.seasonGames) || v.seasonGames < o.seasonGamesRange.min || v.seasonGames > o.seasonGamesRange.max) errors.seasonGames = 'Games per season must be a whole number, ' + o.seasonGamesRange.min + '–' + o.seasonGamesRange.max + '.';
    if (!errors.seasonGames && !errors.divisionGames && !errors.conferenceGames && v.schedulingMethod !== 'balanced') {
      var dq = v.divisionGames === 'auto' ? 0 : v.divisionGames, cq = v.conferenceGames === 'auto' ? 0 : v.conferenceGames;
      if (dq > v.seasonGames) errors.divisionGames = dq + ' division games is more than the ' + v.seasonGames + '-game season.';
      else if (dq + cq > v.seasonGames) errors.conferenceGames = 'Division and conference games (' + (dq + cq) + ') add up to more than the ' + v.seasonGames + '-game season.';
    }
    // playoff format: the rules, or the pre-settings shortcuts (playoffFormat + seriesLength) from older callers and presets
    var PF = deps().playoffFormat, pin = input;
    // (they win over the new rules only where those are absent or still the defaults, e.g. Object.assign({}, DEFAULT_RULES, { playoffFormat }))
    var PKEYS = ['playoffRounds', 'playoffSeries', 'playoffByes', 'playoffPlayIn', 'playoffSplit', 'playoffReseed'];
    var newAreDefault = PKEYS.every(function (k) { return input[k] === undefined || String(input[k]) === String(DEFAULT_RULES[k]); });
    if (newAreDefault && (input.playoffFormat !== undefined || input.seriesLength !== undefined)) {
      if (input.playoffFormat !== undefined && !Object.prototype.hasOwnProperty.call(o.playoffFormat, input.playoffFormat)) errors.playoffRounds = 'Choose a playoff format.';
      if (input.seriesLength !== undefined && o.seriesLength.indexOf(num(input.seriesLength)) === -1) errors.playoffSeries = 'Choose a series length.';
      pin = PF.fromLegacy(input.playoffFormat || 'sixteen', input.seriesLength != null ? num(input.seriesLength) : 7);
    }
    var pn = PF.normalize(Object.assign({}, PF.DEFAULTS, pin.playoffRounds !== undefined ? { playoffRounds: num(pin.playoffRounds) } : {},
      pin.playoffSeries !== undefined ? { playoffSeries: pin.playoffSeries } : {}, pin.playoffByes !== undefined && pin.playoffByes !== '' ? { playoffByes: num(pin.playoffByes) } : {},
      { playoffPlayIn: pin.playoffPlayIn || DEFAULT_RULES.playoffPlayIn, playoffSplit: pin.playoffSplit || DEFAULT_RULES.playoffSplit, playoffReseed: pin.playoffReseed || DEFAULT_RULES.playoffReseed }));
    v.playoffRounds = pn.rounds;
    v.playoffSeries = PF.seriesString(pn.series);
    v.playoffByes = pn.byes;
    v.playoffPlayIn = pin.playoffPlayIn || DEFAULT_RULES.playoffPlayIn;
    v.playoffSplit = pin.playoffSplit || DEFAULT_RULES.playoffSplit;
    v.playoffReseed = pin.playoffReseed || DEFAULT_RULES.playoffReseed;
    ['playoffPlayIn', 'playoffSplit', 'playoffReseed'].forEach(function (k) { if (!Object.prototype.hasOwnProperty.call(o[k], v[k])) errors[k] = 'Choose ' + (k === 'playoffPlayIn' ? 'whether to hold a play-in tournament.' : k === 'playoffSplit' ? 'conference or league-wide seeding.' : 'whether to reseed.'); });
    if (pin.playoffSeries !== undefined && PF.seriesList(pin.playoffSeries).length !== pn.rounds) errors.playoffSeries = 'Choose a series length for each of the ' + pn.rounds + ' rounds.';
    PF.structure(v, null, { rulesOnly: true }).errors.forEach(function (e) { if (!errors[e.key]) errors[e.key] = e.text; });
    if (!Object.prototype.hasOwnProperty.call(o.difficulty, v.difficulty)) errors.difficulty = 'Choose a difficulty.';
    // personnel generation (HDPersonnel.validate: an old 'mixed' player setting reads as custom 50%)
    var pg = deps().personnel.validate(input);
    Object.keys(pg.values).forEach(function (k) { v[k] = pg.values[k]; });
    Object.keys(pg.errors).forEach(function (k) { errors[k] = pg.errors[k]; });
    if (!Number.isInteger(v.rosterSize) || v.rosterSize < o.rosterSize.min || v.rosterSize > o.rosterSize.max) {
      errors.rosterSize = 'Roster size must be ' + o.rosterSize.min + '–' + o.rosterSize.max + ' players.';
    }
    // Financial Rules (HDFinancialRules.validate: the cap, the threshold and every contract regulation)
    var fr = deps().financialRules.validate(input, DEFAULT_RULES);
    Object.keys(fr.values).forEach(function (k) { v[k] = fr.values[k]; });
    Object.keys(fr.errors).forEach(function (k) { errors[k] = fr.errors[k]; });
    return { valid: Object.keys(errors).length === 0, errors: errors, values: v };
  }

  /**
   * Game length — the one authority for how long games are (engine snapshot,
   * rotations' minute pool, Settings and New Dynasty labels all read it).
   * A missing or invalid value means the standard length (12 / 5).
   * -> { quarter, overtime, regulation (minutes), pool (5 × regulation rotation minutes) }
   */
  function gameLength(rules) {
    var r = rules || {};
    var q = Number(r.quarterMinutes), ot = Number(r.overtimeMinutes);
    if (RULE_OPTIONS.quarterMinutes.indexOf(q) === -1) q = DEFAULT_RULES.quarterMinutes;
    if (RULE_OPTIONS.overtimeMinutes.indexOf(ot) === -1) ot = DEFAULT_RULES.overtimeMinutes;
    return { quarter: q, overtime: ot, regulation: 4 * q, pool: 20 * q };
  }

  // "16 teams, 4 rounds (best of 7 each)" / "6 teams + play-in, 3 rounds (5-7-7), 2 byes, league-wide, reseeded"
  function playoffSummaryText(r) {
    var PF = deps().playoffFormat, x = PF.structure(r, null, { rulesOnly: true }), n = PF.normalize(r);
    var same = n.series.every(function (l) { return l === n.series[0]; });
    return x.bracketTeams + ' teams' + (n.playIn ? ' + play-in' : '') + ', ' + n.rounds + (n.rounds === 1 ? ' round' : ' rounds') +
      ' (' + (same ? (n.series[0] === 1 ? 'single games' : 'best of ' + n.series[0] + (n.rounds > 1 ? ' each' : '')) : 'best of ' + n.series.join('-')) + ')' +
      (n.byes ? ', ' + n.byes + (n.byes === 1 ? ' bye' : ' byes') : '') + (n.split ? '' : ', league-wide') + (n.reseed ? ', reseeded' : '');
  }

  // 'Male' / 'Female' / '60% men, 40% women'
  function personnelText(r, cat) {
    var st = deps().personnel.setting(r, cat);
    return st.mode === 'custom' ? (100 - st.pct) + '% men, ' + st.pct + '% women' : RULE_OPTIONS.playerGender[st.mode].label;
  }

  function rulesSummary(rules) {
    var r = rules || DEFAULT_RULES;
    var gl = gameLength(r);
    return {
      gameLength: gl.quarter + '-minute quarters (' + gl.regulation + '-minute games), ' + gl.overtime + '-minute overtime',
      season: r.seasonGames + ' games',
      opponents: r.divisionGames === 'auto' && r.conferenceGames === 'auto' ? 'Automatic opponents'
        : (r.divisionGames === 'auto' ? 'auto' : r.divisionGames) + ' division / ' + (r.conferenceGames === 'auto' ? 'auto' : r.conferenceGames) + ' conference',
      playoffs: playoffSummaryText(r),
      difficulty: (RULE_OPTIONS.difficulty[r.difficulty] || {}).label,
      roster: r.rosterSize + ' players',
      players: personnelText(r, 'players'),
      coaches: personnelText(r, 'coaches'),
      owners: personnelText(r, 'owners'),
      salaryCap: FIN.moneyLabel(r.salaryCap),
      luxuryTax: FIN.moneyLabel(r.luxuryTax)
    };
  }

  /* --- Changing rules during a dynasty (in-game Settings) ----------------- *
   * Before the regular season (preseason) and between seasons (offseason)
   * every rule can change and takes effect immediately. Once the regular
   * season starts, only 'anytime' rules change now; the rest are saved as
   * league.pendingRules and take effect when the next season begins.
   *   league.pendingRules = { seasonYear: <start year it applies to>, values: { key: value } }
   */
  // Scheduling rules (Settings › Scheduling): they shape a season's schedule, so they apply
  // immediately only while the current season's schedule can be rebuilt (preseason, nothing
  // played yet: the schedule is regenerated) or in the offseason (the next schedule isn't made
  // yet); otherwise they take effect next season. See changeRules.
  var SCHEDULE_RULES = ['seasonGames', 'schedulingMethod', 'autoAdjustQuotas', 'divisionGames', 'conferenceGames', 'scheduleFormat', 'enablePreseason', 'preseasonGames', 'openingDate', 'endDate', 'seasonCalendar', 'tradeDeadline', 'tradeDeadlineMode', 'tradeDeadlinePct', 'tradeDeadlineDate', 'calendarFormat'].concat(ASR.KEYS);
  // Draft & Lottery rules (scripts/draft-rules.js)
  var DRAFT_RULES = ['draftEnabled', 'draftRounds', 'lotteryEnabled', 'lotteryFormat', 'lotteryEligibility', 'lotteryBottom', 'lotteryDraws', 'lotteryOdds',
    'draftMinAge', 'draftMaxAge', 'draftClassSize', 'draftClassCustom', 'draftQuality', 'pickTrading', 'pickProtections', 'pickSwaps', 'stepienRule', 'rookieScale', 'rookieYears', 'rookieOptionYears', 'laterRoundYears'];
  var RULE_KEYS = ['calendarFormat', 'schedulingMethod', 'autoAdjustQuotas', 'divisionGames', 'conferenceGames', 'scheduleFormat', 'enablePreseason', 'preseasonGames', 'openingDate', 'endDate', 'seasonCalendar', 'tradeDeadline', 'tradeDeadlineMode', 'tradeDeadlinePct', 'tradeDeadlineDate', 'seasonGames', 'playoffRounds', 'playoffSeries', 'playoffByes', 'playoffPlayIn', 'playoffSplit', 'playoffReseed', 'difficulty', 'rosterSize', 'salaryCap', 'luxuryTax', 'quarterMinutes', 'overtimeMinutes', 'hardshipPlayers', 'hardshipGames', 'hardshipDays', 'tradePickYears',
    'expansionProtect', 'expansionMaxLoss', 'expansionPicks', 'expansionPerYear', 'expansionOrder', 'expansionRookie',
    'hofEnabled', 'hofWait', 'hofStandard', 'hofTiming'].concat(RIVALRY_RULES)
    .concat(['playerGender', 'playerFemalePct', 'coachGender', 'coachFemalePct', 'ownerGender', 'ownerFemalePct'])
    .concat(DRAFT_RULES).concat(FIN.NEW_KEYS).concat(ASR.KEYS).concat(ASR.GAME_KEYS).concat(TZM.KEYS).concat(LIFE.KEYS);
  var RULE_TIMING = Object.freeze(Object.assign({
    // Simulation Tendencies (scripts/sim-tendencies.js): the next game's pregame snapshot takes them, so a game in
    // progress or finished never changes (each game stores the settings it was played under)
  }, (function () { var o = {}; TZM.KEYS.forEach(function (k) { o[k] = 'anytime'; }); LIFE.KEYS.forEach(function (k) { o[k] = 'anytime'; }); return o; })(), {
    // the All-Star Game's selection and rules: the next selection or game that hasn't happened (announced rosters
    // and played games never change; scripts/all-star.js)
    allStarRoster: 'anytime', allStarFormat: 'anytime', allStarCoachRepeat: 'anytime', allStarMvp: 'anytime', allStarInjuryRisk: 'anytime',
    allStarQuarter: 'anytime', allStarOvertime: 'anytime', allStarDefense: 'anytime',
    // the competitions: their fields are invited with the rosters, so changes reach the next fields not yet announced
    allStarDunk: 'anytime', allStarDunkN: 'anytime', allStarThree: 'anytime', allStarThreeN: 'anytime', allStarSkills: 'anytime', allStarSkillsN: 'anytime',
    // All-Star Weekend (scripts/all-star-rules.js): the break is part of a season's schedule
    allStarBreak: 'schedule', allStarTiming: 'schedule', allStarPct: 'schedule', allStarDate: 'schedule', allStarBreakDays: 'schedule', allStarHost: 'schedule', allStarHostTeam: 'schedule',
    seasonGames: 'schedule', schedulingMethod: 'schedule', autoAdjustQuotas: 'schedule', divisionGames: 'schedule', conferenceGames: 'schedule', scheduleFormat: 'schedule',
    enablePreseason: 'schedule', preseasonGames: 'schedule', openingDate: 'schedule', endDate: 'schedule', seasonCalendar: 'schedule',
    tradeDeadline: 'schedule', tradeDeadlineMode: 'schedule', tradeDeadlinePct: 'schedule', tradeDeadlineDate: 'schedule', calendarFormat: 'schedule',
    // the playoff format: seeding races depend on it, and a postseason never changes once under way
    playoffRounds: 'next-season', playoffSeries: 'next-season', playoffByes: 'next-season',
    playoffPlayIn: 'next-season', playoffSplit: 'next-season', playoffReseed: 'next-season',
    difficulty: 'anytime',
    rosterSize: 'next-season',      // roster limits hold for the whole season
    salaryCap: 'next-season',       // a season's cap and tax line are fixed
    luxuryTax: 'next-season',
    // Game length applies to games not yet played (every game snapshots its own length,
    // so finished and in-progress games keep theirs). In season it needs confirming:
    // changeRules(save, input, { confirmGameLength: true })
    quarterMinutes: 'next-game',
    overtimeMinutes: 'next-game',
    // hardship thresholds are checked day by day: a change applies from the next check
    hardshipPlayers: 'anytime',
    hardshipGames: 'anytime',
    hardshipDays: 'anytime',
    // the pick book grows or shrinks from the next check (picks already traded keep their owner)
    tradePickYears: 'anytime',
    // expansion rules apply to expansions not yet under way (HDExpansion freezes them once a protection period opens)
    expansionProtect: 'anytime', expansionMaxLoss: 'anytime', expansionPicks: 'anytime', expansionPerYear: 'anytime',
    expansionOrder: 'anytime', expansionRookie: 'anytime',
    // the Hall of Fame reads its rules at each ceremony
    hofEnabled: 'anytime', hofWait: 'anytime', hofStandard: 'anytime', hofTiming: 'anytime',
    // rivalries read their rules at every event
    rivalries: 'anytime', rivalryTeams: 'anytime', rivalryPlayers: 'anytime', rivalryGeo: 'anytime', rivalryGrowth: 'anytime', rivalryDecay: 'anytime',
    rivalryAttendance: 'anytime', rivalryNews: 'anytime', rivalryTicker: 'anytime',
    // personnel generation: read whenever someone is generated (existing personnel never changes)
    playerGender: 'anytime', playerFemalePct: 'anytime', coachGender: 'anytime', coachFemalePct: 'anytime', ownerGender: 'anytime', ownerFemalePct: 'anytime',
    // the draft's structure is read when its order is formed: changes apply to a draft whose season
    // hasn't started (preseason, or the offseason once that year's draft is over); otherwise to the next
    draftEnabled: 'draft', draftRounds: 'draft', lotteryEnabled: 'draft', lotteryFormat: 'draft', lotteryEligibility: 'draft',
    lotteryBottom: 'draft', lotteryDraws: 'draft', lotteryOdds: 'draft',
    // prospect generation: read when the next class is generated (a class already revealed never changes)
    draftMinAge: 'anytime', draftMaxAge: 'anytime', draftClassSize: 'anytime', draftClassCustom: 'anytime', draftQuality: 'anytime',
    // pick trading and the Stepien rule are checked trade by trade; the rookie scale at each signing
    pickTrading: 'anytime', pickProtections: 'anytime', pickSwaps: 'anytime', stepienRule: 'anytime', rookieScale: 'anytime', rookieYears: 'anytime', rookieOptionYears: 'anytime', laterRoundYears: 'anytime',
    // Financial Rules: a season's money rules are fixed once it starts (hardship is checked day by day)
    taxMode: 'next-season', taxRate: 'next-season', taxBracketSize: 'next-season', taxRates: 'next-season',
    minSalaryMode: 'next-season', minSalary: 'next-season', minSalaryPct: 'next-season', maxSalaryMode: 'next-season', maxSalaryPct: 'next-season', maxSalary: 'next-season',
    maxYears: 'next-season', maxYearsOwn: 'next-season', maxRaise: 'next-season', partialGuarantees: 'next-season', nonGuaranteed: 'next-season',
    playerOptions: 'next-season', teamOptions: 'next-season', tenDay: 'next-season', tenDayDays: 'next-season', tenDayMax: 'next-season', tenDayOpens: 'next-season',
    hardship: 'anytime', hardshipMaxSpots: 'anytime',
    capType: 'next-season', minPayroll: 'next-season', minPayrollPenalty: 'next-season', taxEnabled: 'next-season',
    tradeSalaryMatch: 'next-season', tradeMatchPct: 'next-season', budgets: 'next-season', birdRights: 'next-season', minException: 'next-season',
    minPayrollEnabled: 'next-season', capGrowthMode: 'next-season', capGrowthPct: 'next-season', capGrowthMin: 'next-season', capGrowthMax: 'next-season', capGrowthScale: 'next-season',
    revenueSharing: 'next-season', revenueSharePct: 'next-season', taxDistribution: 'next-season'
  }));
  var RULE_LABELS = Object.freeze(Object.assign({}, TZM.LABELS, LIFE.LABELS, {
    allStarBreak: ASR.LABELS.allStarBreak, allStarTiming: ASR.LABELS.allStarTiming, allStarPct: ASR.LABELS.allStarPct, allStarDate: ASR.LABELS.allStarDate,
    allStarBreakDays: ASR.LABELS.allStarBreakDays, allStarHost: ASR.LABELS.allStarHost, allStarHostTeam: ASR.LABELS.allStarHostTeam,
    allStarRoster: ASR.LABELS.allStarRoster, allStarFormat: ASR.LABELS.allStarFormat, allStarCoachRepeat: ASR.LABELS.allStarCoachRepeat, allStarMvp: ASR.LABELS.allStarMvp,
    allStarInjuryRisk: ASR.LABELS.allStarInjuryRisk, allStarQuarter: ASR.LABELS.allStarQuarter, allStarOvertime: ASR.LABELS.allStarOvertime, allStarDefense: ASR.LABELS.allStarDefense,
    allStarDunk: ASR.LABELS.allStarDunk, allStarDunkN: ASR.LABELS.allStarDunkN, allStarThree: ASR.LABELS.allStarThree, allStarThreeN: ASR.LABELS.allStarThreeN,
    allStarSkills: ASR.LABELS.allStarSkills, allStarSkillsN: ASR.LABELS.allStarSkillsN,
    seasonGames: 'Season length', playoffRounds: 'Playoff rounds', playoffSeries: 'Playoff series lengths', playoffByes: 'First-round byes',
    playoffPlayIn: 'Play-in tournament', playoffSplit: 'Split by conference', playoffReseed: 'Reseed rounds',
    schedulingMethod: 'Scheduling method', autoAdjustQuotas: 'Automatically adjust scheduling quotas',
    divisionGames: 'Division games', conferenceGames: 'Conference games', scheduleFormat: 'Automatic opponent format', enablePreseason: 'Preseason',
    preseasonGames: 'Preseason games', openingDate: 'Opening date', endDate: 'Regular-season ending date', seasonCalendar: 'Automatic season window',
    calendarFormat: 'Calendar format', tradeDeadline: 'Trade deadline', tradeDeadlineMode: 'Trade deadline method', tradeDeadlinePct: 'Trade deadline (share of the season)', tradeDeadlineDate: 'Trade deadline date',
    difficulty: 'Difficulty', rosterSize: 'Roster size', salaryCap: 'Salary cap', luxuryTax: 'Luxury tax threshold',
    taxMode: 'Luxury tax method', taxRate: 'Luxury tax multiplier', taxBracketSize: 'Luxury tax bracket size', taxRates: 'Luxury tax bracket rates',
    minSalaryMode: 'Minimum salary method', minSalary: 'Minimum salary', minSalaryPct: 'Minimum salary (share of cap)', maxSalaryMode: 'Maximum salary method',
    maxSalaryPct: 'Maximum salary (share of cap)', maxSalary: 'Maximum salary', maxYears: 'Maximum contract length', maxYearsOwn: 'Maximum length re-signing own players',
    maxRaise: 'Maximum annual raise', partialGuarantees: 'Partially guaranteed contracts', nonGuaranteed: 'Non-guaranteed contracts', playerOptions: 'Player options',
    teamOptions: 'Team options', tenDay: '10-day contracts', tenDayDays: '10-day contract length', tenDayMax: '10-day contracts per player and team', tenDayOpens: '10-day signing window',
    hardship: 'Hardship exceptions', hardshipMaxSpots: 'Hardship roster spots',
    capType: 'Salary cap type', minPayroll: 'Minimum payroll', minPayrollPenalty: 'Minimum payroll penalty', taxEnabled: 'Luxury tax',
    tradeSalaryMatch: 'Trade salary matching', tradeMatchPct: 'Trade salary matching (%)', budgets: 'Franchise budgets',
    birdRights: 'Bird rights exception', minException: 'Minimum-salary exception',
    minPayrollEnabled: 'Minimum payroll', capGrowthMode: 'Annual cap growth', capGrowthPct: 'Annual cap growth rate', capGrowthMin: 'Cap growth range (low)',
    capGrowthMax: 'Cap growth range (high)', capGrowthScale: 'Thresholds follow cap growth',
    revenueSharing: 'Revenue sharing', revenueSharePct: 'Revenue sharing (share of local revenue)', taxDistribution: 'Luxury tax distribution',
    quarterMinutes: 'Quarter length', overtimeMinutes: 'Overtime length',
    hardshipPlayers: 'Hardship: players out', hardshipGames: 'Hardship: games missed', hardshipDays: 'Hardship: days still out',
    tradePickYears: 'Tradable future drafts',
    expansionProtect: 'Expansion: protected players', expansionMaxLoss: 'Expansion: players a team can lose',
    expansionPicks: 'Expansion: draft selections per new team', expansionPerYear: 'Expansion: new franchises per offseason',
    expansionOrder: 'Expansion: draft order', expansionRookie: 'Expansion: first rookie-draft pick',
    hofEnabled: 'Hall of Fame', hofWait: 'Hall of Fame waiting period', hofStandard: 'Hall of Fame standard', hofTiming: 'Hall of Fame ceremony',
    rivalries: 'Rivalries', rivalryTeams: 'Franchise rivalries', rivalryPlayers: 'Player rivalries', rivalryGeo: 'Geographic rivalries',
    rivalryGrowth: 'Rivalry growth', rivalryDecay: 'Rivalry decay', rivalryAttendance: 'Rivalry attendance and fan hype', rivalryNews: 'Rivalry news', rivalryTicker: 'Rivalry ticker',
    playerGender: 'Player generation', playerFemalePct: 'Players: women’s share', coachGender: 'Coach generation', coachFemalePct: 'Coaches: women’s share',
    ownerGender: 'Owner generation', ownerFemalePct: 'Owners: women’s share',
    draftEnabled: 'Rookie draft', draftRounds: 'Draft rounds', lotteryEnabled: 'Draft lottery', lotteryFormat: 'Lottery format',
    lotteryEligibility: 'Lottery eligibility', lotteryBottom: 'Lottery: bottom teams', lotteryDraws: 'Lottery picks drawn', lotteryOdds: 'Custom lottery odds',
    draftMinAge: 'Minimum draft age', draftMaxAge: 'Maximum prospect age', draftClassSize: 'Draft class size', draftClassCustom: 'Draft class size (custom)',
    draftQuality: 'Draft class quality', pickTrading: 'Draft pick trading', pickProtections: 'Pick protections', pickSwaps: 'Pick swaps', stepienRule: 'Stepien Rule', rookieScale: 'Rookie salary scale', rookieYears: 'Rookie scale length', rookieOptionYears: 'Rookie team options', laterRoundYears: 'Later-round contract length'
  }));

  // True while the regular season or playoffs are under way
  function seasonInProgress(save) {
    var ph = save.calendar.phase;
    return ph === 'regular-season' || ph === 'playoffs';
  }

  function ruleLocked(save, key) {
    // the calendar format changes between seasons: in the offseason it shapes the next season; otherwise it waits
    if (key === 'calendarFormat') return save.calendar.phase !== 'offseason';
    if (RULE_TIMING[key] === 'draft') return seasonInProgress(save) || draftPending(save);
    if (RULE_TIMING[key] === 'schedule') return seasonInProgress(save) || (save.calendar.phase === 'preseason' && currentSeasonStarted(save));
    return seasonInProgress(save) && RULE_TIMING[key] !== 'anytime' && RULE_TIMING[key] !== 'next-game';
  }

  // The offseason before this year's draft is held (its lottery is over: the order is being set)
  function draftPending(save) {
    if (save.calendar.phase !== 'offseason') return false;
    var y = save.draft && save.draft.years && save.draft.years[save.calendar.seasonYear + 1];
    return !!(y && (y.status === 'scheduled' || y.status === 'in-progress'));
  }

  // Rules added after a league was created read as their defaults (no change is reported)
  var LATER_RULES = ['hofEnabled', 'hofWait', 'hofStandard', 'hofTiming'].concat(RIVALRY_RULES).concat(['divisionGames', 'conferenceGames', 'openingDate', 'endDate', 'tradeDeadline', 'tradeDeadlineMode', 'tradeDeadlinePct', 'tradeDeadlineDate', 'calendarFormat']).concat(ASR.NEW_KEYS).concat(ASR.GAME_KEYS);
  function withLaterRules(r) {
    LATER_RULES.forEach(function (k) { if (r && r[k] === undefined) r[k] = k === 'divisionGames' || k === 'conferenceGames' ? 'auto' : ASR.LEGACY[k] !== undefined ? ASR.LEGACY[k] : DEFAULT_RULES[k]; });
    return r;
  }

  // Rules that will be in force next season (current + scheduled changes)
  function nextSeasonRules(save) {
    var r = withLaterRules(clone(save.league.rules));
    var p = save.league.pendingRules;
    if (p && p.values) Object.keys(p.values).forEach(function (k) { r[k] = p.values[k]; });
    return r;
  }

  function ruleValueLabel(key, value) {
    var o = RULE_OPTIONS;
    switch (key) {
      case 'seasonGames': return value + ' games';
      case 'divisionGames': case 'conferenceGames': return value === 'auto' ? 'Automatic' : value + ' games';
      case 'preseasonGames': return value + (value === 1 ? ' game' : ' games');
      case 'openingDate': case 'endDate': return value ? monthDayLabel(value) : 'Automatic';
      case 'tradeDeadlineDate': return value ? monthDayLabel(value) : '—';
      case 'tradeDeadlinePct': return value + '% of the season';
      case 'schedulingMethod': case 'autoAdjustQuotas': case 'scheduleFormat': case 'enablePreseason': case 'seasonCalendar': case 'tradeDeadline': case 'tradeDeadlineMode': case 'calendarFormat': return (o[key][value] || {}).label || String(value);
      case 'playoffRounds': return value + (Number(value) === 1 ? ' round' : ' rounds');
      case 'playoffSeries': return deps().playoffFormat.seriesList(value).map(function (l) { return l === 1 ? 'Single game' : 'Best of ' + l; }).join(' · ');
      case 'playoffByes': return Number(value) === 0 ? 'None' : value + (Number(value) === 1 ? ' bye' : ' byes');
      case 'playoffPlayIn': case 'playoffSplit': case 'playoffReseed': return (o[key][value] || {}).label || String(value);
      case 'difficulty': return (o.difficulty[value] || {}).label || String(value);
      case 'rosterSize': return value + ' players';
      case 'quarterMinutes': return value + '-minute quarters (' + 4 * value + '-minute games)';
      case 'overtimeMinutes': return value + '-minute overtime';
      case 'hardshipPlayers': return value + ' players';
      case 'hardshipGames': return value + (value === 1 ? ' game' : ' games');
      case 'hardshipDays': return value + ' days';
      case 'tradePickYears': return value + ' drafts';
      case 'allStarBreak': case 'allStarTiming': case 'allStarPct': case 'allStarBreakDays': case 'allStarHost':
      case 'allStarRoster': case 'allStarFormat': case 'allStarCoachRepeat': case 'allStarMvp': case 'allStarInjuryRisk': case 'allStarQuarter': case 'allStarOvertime': case 'allStarDefense':
      case 'allStarDunk': case 'allStarDunkN': case 'allStarThree': case 'allStarThreeN': case 'allStarSkills': case 'allStarSkillsN': return ASR.valueLabel(key, value);
      case 'allStarDate': return value ? monthDayLabel(value) : '—';
      case 'tendPace': case 'tendThree': case 'tendThreeAcc': case 'tendTwoAcc': case 'tendFtAcc': case 'tendBlock': case 'tendSteal': case 'tendTurnover':
      case 'tendOrb': case 'tendFoul': case 'tendAssist': case 'tendMid': case 'tendInside': case 'tendDunk': case 'tendFastBreak': case 'tendIso': return TZM.valueLabel(key, value);
      case 'lifeSiblingRate': case 'lifeChildRate': case 'lifePregnancy': case 'lifePregnancyRate': case 'lifeMaternityLeave': case 'lifeLeaveMin': case 'lifeLeaveMax':
      case 'lifeRecoveryMin': case 'lifeRecoveryMax': case 'lifeSalaryProtection': case 'lifeReplacements': case 'lifeCapRelief':
      case 'deathEvents': case 'deathRate': case 'deathPlayers': case 'deathRetired': case 'deathCoaches': case 'deathOwners':
      case 'aiTradeFrequency': case 'aiJerseys': return LIFE.valueLabel(key, value);
      case 'allStarHostTeam': if (!value) return '—'; var ht = deps().teams && deps().teams.defaultLeague().filter(function (t) { return t.id === value; })[0]; return ht ? ht.city : 'the chosen franchise city';
      case 'expansionProtect': case 'expansionMaxLoss': case 'expansionPicks': return value + (value === 1 ? ' player' : ' players');
      case 'expansionPerYear': return value + (value === 1 ? ' franchise' : ' franchises');
      case 'expansionOrder': case 'expansionRookie': case 'hofEnabled': case 'hofStandard': case 'hofTiming':
      case 'rivalries': case 'rivalryTeams': case 'rivalryPlayers': case 'rivalryGeo': case 'rivalryGrowth': case 'rivalryDecay':
      case 'rivalryAttendance': case 'rivalryNews': case 'rivalryTicker': return (o[key][value] || {}).label || String(value);
      case 'hofWait': return value + (value === 1 ? ' year' : ' years');
      case 'playerGender': case 'coachGender': case 'ownerGender': return (o[key][value] || {}).label || String(value);
      case 'playerFemalePct': case 'coachFemalePct': case 'ownerFemalePct': return value + '%';
      case 'draftEnabled': case 'draftRounds': case 'lotteryEnabled': case 'lotteryFormat': case 'lotteryEligibility': case 'lotteryBottom': case 'lotteryDraws': case 'lotteryOdds':
      case 'draftMinAge': case 'draftMaxAge': case 'draftClassSize': case 'draftClassCustom': case 'draftQuality': case 'pickTrading': case 'pickProtections': case 'pickSwaps': case 'stepienRule': case 'rookieScale':
      case 'rookieYears': case 'rookieOptionYears': case 'laterRoundYears':
        return deps().draftRules.valueLabel(key, value);
      default: return FIN.KEYS.indexOf(key) !== -1 ? FIN.valueLabel(key, value) : '$' + (value / 1e6).toFixed(1) + 'M';
    }
  }

  // '10-21' -> 'October 21'
  function monthDayLabel(v) {
    var m = /^(\d{2})-(\d{2})$/.exec(String(v || ''));
    return m ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(m[1]) - 1] + ' ' + Number(m[2]) : String(v);
  }

  function conferenceSizes(save) {
    var sizes = {};
    save.teams.forEach(function (t) { sizes[t.conference] = (sizes[t.conference] || 0) + 1; });
    return sizes;
  }

  var FINANCE_CONFIG_KEYS = ['salaryCap', 'luxuryTax', 'taxMode', 'taxRate', 'taxBracketSize', 'taxRates', 'taxEnabled', 'capType', 'minPayroll', 'minPayrollPenalty', 'minPayrollEnabled', 'revenueSharePct', 'taxDistribution'];

  // Effects of a rule taking effect on the rest of the save
  function applyRuleEffects(save, key, oldValue, value) {
    var x = deps();
    // the season's cap, threshold and tax method (HDFinance.taxBill reads save.finances.config)
    if (/^(salaryCap|luxuryTax|taxMode|taxRate|taxBracketSize|taxRates|taxEnabled|capType|minPayroll|minPayrollPenalty|minPayrollEnabled|revenueSharing|revenueSharePct|taxDistribution)$/.test(key) && save.finances && save.finances.config) {
      var fc = x.financialRules.financeConfig(Object.assign({}, save.league.rules, (function () { var o = {}; o[key] = value; return o; })()));
      FINANCE_CONFIG_KEYS.forEach(function (k) { save.finances.config[k] = fc[k]; });
    }
    // the draft-pick book follows the horizon (picks already traded keep their owner)
    if (key === 'tradePickYears' && x.trades && save.teams) x.trades.ensure(save);
    // the rookie draft turned on or off for a draft not yet under way (scripts/draft.js), and the pick book
    if ((key === 'draftEnabled' || key === 'draftRounds') && save.draft && x.draft && x.draft.onRulesChanged) x.draft.onRulesChanged(save);
    if ((key === 'draftEnabled' || key === 'draftRounds') && x.trades && save.teams) x.trades.ensure(save);
    if (key === 'seasonGames' && Array.isArray(save.owners) && x.ownership.rescaleWinTargets) {
      save.owners.forEach(function (o) { x.ownership.rescaleWinTargets(o, value); });
    }
    // Game length: saved rotations keep their shape on the new minute pool, flagged for review
    if (key === 'quarterMinutes' && save.rotations && x.rotations && x.rotations.rescale) {
      Object.keys(save.rotations).forEach(function (teamId) {
        var rot = save.rotations[teamId];
        if (rot && rot.minutes) save.rotations[teamId] = x.rotations.rescale(rot, 4 * oldValue, 4 * value);
      });
    }
    void oldValue;
  }

  /**
   * Change league rules during a dynasty. Mutates `save`.
   * @param input  form values (same shape validateRules accepts), describing
   *               the rules the player wants for the CURRENT season when
   *               unlocked, or for NEXT season when a rule is locked
   * @returns {{ ok, errors, applied: [{key, from, to}], scheduled: [{key, to}], cancelled: [{key}] }}
   */
  function changeRules(save, input, opts) {
    opts = opts || {};
    applyPendingRules(save);
    var check = validateRules(input);
    var result = { ok: false, errors: check.errors, applied: [], scheduled: [], cancelled: [] };
    if (!check.valid) return result;
    var want = check.values;
    // a game-length change during the season needs an explicit OK (it applies from the next game)
    var lengthKeys = ['quarterMinutes', 'overtimeMinutes'].filter(function (k) { return want[k] !== gameLength(save.league.rules)[k === 'quarterMinutes' ? 'quarter' : 'overtime']; });
    if (lengthKeys.length && seasonInProgress(save) && !opts.confirmGameLength) {
      result.needsConfirmation = lengthKeys;
      result.errors = { quarterMinutes: 'Confirm the game length change: it applies to every game from the next one on.' };
      return result;
    }
    // the playoff format must fit the league: conference halves, play-in places, enough teams
    var pp = playoffProblem(want, save.teams, save);
    if (pp) { result.errors = {}; result.errors[pp.key] = pp.text; return result; }
    // the lottery must fit the league, and outstanding traded picks block removing their draft or round
    var dp = deps().draftRules.problem(want, save.teams) || draftObligation(save, want);
    if (dp) { result.errors = {}; result.errors[dp.key] = dp.text; return result; }
    // every game needs two teams: an odd number of teams can't play an odd season length, now or
    // after an approved expansion (scripts/expansion.js)
    var X = deps().expansion;
    if (want.seasonGames % 2) {
      var sizes2 = currentSeasonStarted(save) ? [] : [{ n: save.teams.length, Y: save.calendar.seasonYear }];
      if (X && save.expansion) X.incoming(save).forEach(function (f) { sizes2.push({ n: X.projectedSize(save, f.inaugural), Y: f.inaugural }); });
      else sizes2.push({ n: save.teams.length, Y: save.calendar.seasonYear + 1 });
      var odd = sizes2.filter(function (z) { return z.n % 2; })[0];
      if (odd) {
        result.errors = { seasonGames: 'A league of ' + odd.n + ' teams' + (odd.n !== save.teams.length ? ' (from ' + seasonLabel(odd.Y) + ', after expansion)' : '') + ' can’t play a ' + want.seasonGames + '-game season: every game needs two teams. Choose an even season length.' };
        return result;
      }
    }
    // expansion rules are frozen once an expansion's protection period has opened (scripts/expansion.js)
    if (X && save.expansion && X.overview(save).status.key === 'processing') {
      var frozen = RULE_KEYS.filter(function (k) { return /^expansion/.test(k) && want[k] !== save.league.rules[k]; });
      if (frozen.length) { result.errors = {}; result.errors[frozen[0]] = 'Expansion rules are frozen while an expansion is under way.'; return result; }
    }
    // a manual All-Star host must be one of the league's franchises
    var hp = ASR.hostProblem(want, save.teams);
    if (hp) { result.errors = { allStarHostTeam: hp }; return result; }
    // the team format and roster size must fit the league (two conferences with enough players for By Conference)
    var sp = ASR.selectionProblem(want, { conferences: save.league.conferences, teams: save.teams, rosterSize: want.rosterSize });
    if (sp) { result.errors = {}; result.errors[sp.key] = sp.text; return result; }
    var rules = save.league.rules;
    var pending = save.league.pendingRules && save.league.pendingRules.values ? clone(save.league.pendingRules.values) : {};
    withLaterRules(save.league.rules);
    // scheduling changes must produce a valid schedule for the season they apply to (this one while it
    // can still be rebuilt, else the next): the league's real structure, calendar and quotas
    var Sch = deps().schedule;
    var schedChanged = SCHEDULE_RULES.filter(function (k) { return want[k] !== rules[k] || Object.prototype.hasOwnProperty.call(pending, k); });
    // the playoff format changes how long the postseason runs: it must still fit the calendar (free agency)
    var PLAYOFF_RULES = ['playoffRounds', 'playoffSeries', 'playoffByes', 'playoffPlayIn', 'playoffSplit', 'playoffReseed'];
    var playoffChanged = PLAYOFF_RULES.filter(function (k) { return String(want[k]) !== String(rules[k]); });
    // a calendar format change waits for next season, and the scheduling rules changed with it (its dates) wait too
    var formatWaits = (want.calendarFormat || 'dual') !== (rules.calendarFormat || 'dual') && ruleLocked(save, 'calendarFormat');
    function lockedKey(key) { return ruleLocked(save, key) || (formatWaits && RULE_TIMING[key] === 'schedule'); }
    if ((schedChanged.length || playoffChanged.length) && Sch && Sch.analyze && save.teams) {
      var lockedNow = ruleLocked(save, 'seasonGames') || formatWaits || (!schedChanged.length && ruleLocked(save, 'playoffRounds'));
      var Yt = lockedNow || save.calendar.phase === 'offseason' ? save.calendar.seasonYear + 1 : save.calendar.seasonYear;
      var an = Sch.analyze(save.teams, want, Yt);
      if (an.errors.length) {
        result.errors = {};
        an.errors.forEach(function (e) {
          var k = RULE_KEYS.indexOf(e.key) !== -1 ? e.key : 'seasonGames';
          if (!schedChanged.length) k = 'playoffSeries';          // only the playoff format changed: it's what doesn't fit
          if (!result.errors[k]) result.errors[k] = e.text;
        });
        return result;
      }
    }
    RULE_KEYS.forEach(function (key) {
      var to = want[key];
      if (!lockedKey(key)) {
        if (to !== rules[key]) {
          var from = rules[key];
          rules[key] = to;
          applyRuleEffects(save, key, from, to);
          result.applied.push({ key: key, from: from, to: to });
        }
        delete pending[key];
        return;
      }
      var target = Object.prototype.hasOwnProperty.call(pending, key) ? pending[key] : rules[key];
      if (to === rules[key]) {
        if (Object.prototype.hasOwnProperty.call(pending, key)) { delete pending[key]; result.cancelled.push({ key: key }); }
      } else if (to !== target) {
        pending[key] = to;
        result.scheduled.push({ key: key, to: to });
      }
    });
    // before the regular season: this season's postseason follows a playoff format change (its stored
    // snapshot and the first-round date, which depends on the play-in); once the regular season starts
    // the season keeps its format and changes wait for the next one
    var pfApplied = result.applied.filter(function (a) { return PLAYOFF_RULES.indexOf(a.key) !== -1; });
    var cs = save.schedule && save.schedule.seasons && save.schedule.seasons[save.calendar.seasonYear];
    if (pfApplied.length && cs && !cs.postseason && cs.config && (save.calendar.phase === 'preseason' || save.calendar.phase === 'offseason')) {
      cs.config.playoff = deps().playoffFormat.snapshot(rules);
      if (cs.calendar && cs.calendar.finale) cs.calendar.playoffStart = deps().season.addDays(cs.calendar.finale, cs.config.playoff.playIn ? 7 : 4);
    }
    // preseason with nothing played: the season's schedule is rebuilt with the new scheduling rules
    var schedApplied = result.applied.filter(function (a) { return RULE_TIMING[a.key] === 'schedule'; });
    var curSeason = save.schedule && save.schedule.seasons && save.schedule.seasons[save.calendar.seasonYear];
    var deadlineOnly = schedApplied.length && schedApplied.every(function (a) { return /^tradeDeadline/.test(a.key); });
    var hostOnly = schedApplied.length && schedApplied.every(function (a) { return a.key === 'allStarHost' || a.key === 'allStarHostTeam'; });
    if (deadlineOnly && save.calendar.phase === 'preseason' && curSeason && Sch && Sch.refreshTradeDeadline) {
      Sch.refreshTradeDeadline(save, save.calendar.seasonYear);       // the games stay; only the deadline moves
    } else if (hostOnly && save.calendar.phase === 'preseason' && curSeason) {
      // the games stay; only the host city is chosen again (scripts/all-star.js)
      if (curSeason.calendar && curSeason.calendar.allStar && deps().allStar) deps().allStar.assignHost(save, save.calendar.seasonYear);
    } else if (schedApplied.length && save.calendar.phase === 'preseason' && curSeason && Sch) {
      var regen = Sch.regenerateSeason(save, save.calendar.seasonYear);
      if (!regen.regenerated) {
        result.applied.forEach(function (a) { rules[a.key] = a.from; });
        result.errors = { seasonGames: 'The schedule couldn’t be rebuilt with these settings (' + regen.reason + '). Nothing was changed.' };
        result.applied = []; result.scheduled = []; result.cancelled = [];
        return result;
      }
      result.regenerated = true;
    }
    if (Object.keys(pending).length) save.league.pendingRules = { seasonYear: save.calendar.seasonYear + 1, values: pending };
    else delete save.league.pendingRules;
    // the money rules a season is played under: kept up to date until it starts (scripts/financial-rules.js)
    if (save.calendar.phase === 'preseason' && result.applied.some(function (a) { return FIN.KEYS.indexOf(a.key) !== -1; })) recordFinanceSeason(save);
    publishRuleNews(save, result);
    result.ok = true;
    result.errors = {};
    return result;
  }

  /**
   * Record a completed game everywhere statistics live: the career store
   * (scripts/career-stats.js) and, for the current regular season, the
   * dashboard's season totals (scripts/stats.js). Idempotent per game id.
   */
  function recordGame(save, game) {
    var x = deps();
    var res = x.careerStats.recordGame(save, game);
    if (!res.recorded) return res;
    var year = Number.isInteger(game.seasonYear) ? game.seasonYear : save.calendar.seasonYear;
    var season = save.stats && save.stats.season;
    if ((game.competition || 'regular') === 'regular' && season && season.seasonYear === year) {
      var sides = [game.home, game.away];
      var tot = sides.map(function (sd) {
        var t = { fg: 0, fga: 0, tp: 0, tpa: 0, ft: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, pts: 0, mp: 0 };
        sd.players.forEach(function (l) {
          Object.keys(t).forEach(function (k) { if (k !== 'pts') t[k] += l[k] || 0; });
          t.pts += 2 * ((l.fg || 0) - (l.tp || 0)) + 3 * (l.tp || 0) + (l.ft || 0);
        });
        return t;
      });
      sides.forEach(function (sd, i) {
        var t = tot[i], o = tot[1 - i];
        if (season.teams[sd.teamId]) {
          x.stats.addTeamGame(season, sd.teamId, { min: t.mp, pts: t.pts, oppPts: o.pts, fgm: t.fg, fga: t.fga, tpm: t.tp, tpa: t.tpa,
            ftm: t.ft, fta: t.fta, reb: t.orb + t.drb, ast: t.ast, stl: t.stl, blk: t.blk, tov: t.tov,
            poss: x.careerStats.possessions(t, o), oppPoss: x.careerStats.possessions(o, t) });
        }
        sd.players.forEach(function (l) {
          if (!(l.mp > 0) || !season.players[l.playerId]) return;
          x.stats.addPlayerGame(season, l.playerId, { gs: l.started ? 1 : 0, min: l.mp,
            pts: 2 * ((l.fg || 0) - (l.tp || 0)) + 3 * (l.tp || 0) + (l.ft || 0), fgm: l.fg || 0, fga: l.fga || 0, tpm: l.tp || 0, tpa: l.tpa || 0,
            ftm: l.ft || 0, fta: l.fta || 0, reb: (l.orb || 0) + (l.drb || 0), ast: l.ast || 0, stl: l.stl || 0, blk: l.blk || 0, tov: l.tov || 0 });
        });
      });
    }
    return res;
  }

  /**
   * Complete a trade (the trade engine / AI calls this once both sides
   * agree; proposals that fail never reach it). One record in the
   * transaction log, shared by every player involved; contracts move with
   * the players unchanged; lineups and captains are re-set for the teams.
   *   trade = { id, date?, assets: [
   *     { kind: 'player', playerId, from, to } |
   *     { kind: 'pick', year, round, originalTeamId?, protection?, swap?, from, to } |
   *     { kind: 'cash', amount, from, to } ] }
   * -> { completed, transaction | reason }   (idempotent per trade id)
   */
  function completeTrade(save, trade) {
    var x = deps();
    var key = 'trade:' + (trade && trade.id);
    if (!trade || !trade.id || !Array.isArray(trade.assets) || !trade.assets.length) return { completed: false, reason: 'invalid' };
    if (x.transactions.has(save, key)) return { completed: false, reason: 'duplicate' };
    var teamIds = {};
    save.teams.forEach(function (t) { teamIds[t.id] = true; });
    var byId = {};
    save.players.forEach(function (p) { byId[p.id] = p; });
    var seenPlayers = {};
    var ok = trade.assets.every(function (a) {
      if (!teamIds[a.from] || !teamIds[a.to] || a.from === a.to) return false;
      if (a.kind === 'player') {
        if (!byId[a.playerId] || byId[a.playerId].teamId !== a.from || seenPlayers[a.playerId]) return false;
        seenPlayers[a.playerId] = true; return true;
      }
      if (a.kind === 'pick') {
        if (!(Number.isInteger(a.year) && Number.isInteger(a.round) && a.round >= 1)) return false;
        // a pick tracked by the draft-pick book (scripts/trades.js) must be owned by the sender
        var book = save.draftPicks && save.draftPicks.picks, k = book && a.id && book[a.id];
        return !(book && a.id && (!k || k.ownerId !== a.from || k.status !== 'active'));
      }
      if (a.kind === 'cash') return typeof a.amount === 'number' && a.amount >= 0;
      return false;
    });
    if (!ok) return { completed: false, reason: 'invalid' };
    // Every team keeps enough players for a starting five
    var counts = {};
    save.players.forEach(function (p) { counts[p.teamId] = (counts[p.teamId] || 0) + 1; });
    trade.assets.forEach(function (a) { if (a.kind === 'player') { counts[a.from]--; counts[a.to]++; } });
    if (Object.keys(counts).some(function (t) { return counts[t] < 5; })) return { completed: false, reason: 'roster-size' };
    var date = trade.date || save.calendar.currentDate;
    var assets = trade.assets.map(function (a) {
      var out = Object.assign({}, a);
      if (a.kind === 'pick' && !out.id) out.id = 'pick-' + a.year + '-r' + a.round + '-' + (a.originalTeamId || a.from) + (a.swap ? '-swap' : '');
      return out;
    });
    var contractIds = [], bonuses = {};
    assets.forEach(function (a) {
      if (a.kind !== 'player') return;
      byId[a.playerId].teamId = a.to;
      var moved = x.contracts.transfer(save, a.playerId, a.to, date, { tradeId: trade.id });
      if (moved) { contractIds.push(moved.contractId); if (moved.bonus) bonuses[a.playerId] = moved.bonus; }
    });
    // draft-pick ownership moves with the trade (the original team is kept on the pick)
    var book = save.draftPicks && save.draftPicks.picks;
    assets.forEach(function (a) {
      var k = a.kind === 'pick' && book && book[a.id];
      if (!k) return;
      k.ownerId = a.to;
      if (a.to === k.originalTeamId) k.protection = null;           // its own pick back: no obligation left
      k.history.push({ date: date, from: a.from, to: a.to, tradeId: trade.id });
    });
    // a lineup that lost a player is rebuilt; an intact one is kept
    var involved = {};
    assets.forEach(function (a) { involved[a.from] = true; involved[a.to] = true; });
    Object.keys(involved).forEach(function (tid) {
      var list = save.players.filter(function (p) { return p.teamId === tid; });
      if (!save.lineups[tid] || !x.rosterMod.validateLineup(save.lineups[tid], list)) save.lineups[tid] = x.rosterMod.bestLineup(list);
    });
    x.morale.ensure(save);
    var tx = x.transactions.log(save, { type: 'trade', key: key, date: date, assets: assets, contractIds: contractIds,
      meta: { tradeBonuses: bonuses } });
    return { completed: true, transaction: tx };
  }

  /**
   * A player retires (completed event): his contract ends, the retirement
   * is logged, he may go into coaching (personality decides —
   * scripts/coaches.js), and he moves from the roster to the retired
   * players archive (his profile and history stay available).
   * -> { retired, coach | null, reason? }
   */
  function retirePlayer(save, playerId, date) {
    var x = deps();
    var p = save.players.filter(function (q) { return q.id === playerId; })[0];
    if (!p) return { retired: false, reason: 'not-found' };
    if (save.players.filter(function (q) { return q.teamId === p.teamId; }).length <= 5) return { retired: false, reason: 'roster-size' };
    date = date || save.calendar.currentDate;
    if (save.contracts) x.contracts.retire(save, playerId, date);
    else x.transactions.log(save, { type: 'retired', key: 'retired:' + playerId, date: date, playerIds: [playerId], fromTeamIds: [p.teamId] });
    var coach = x.coaches.considerCoaching(save, p, date);
    if (coach) x.transactions.log(save, { type: 'entered-coaching', key: 'coaching:' + playerId, date: date, playerIds: [playerId], meta: { coachId: coach.id } });
    save.players = save.players.filter(function (q) { return q.id !== playerId; });
    var archived = clone(p);
    archived.retiredDate = date;
    archived.retired = true;
    (save.retiredPlayers = save.retiredPlayers || []).push(archived);
    var lu = save.lineups[p.teamId];
    if (lu && Object.keys(lu).some(function (pos) { return lu[pos] === playerId; })) {
      save.lineups[p.teamId] = x.rosterMod.bestLineup(save.players.filter(function (q) { return q.teamId === p.teamId; }));
    }
    x.morale.ensure(save);
    return { retired: true, coach: coach };
  }

  /**
   * Moves the in-game date forward and processes everything dated up to it
   * that the save tracks today: player paychecks (scripts/contracts.js).
   * Never moves the date backward.
   */
  function advanceDate(save, iso) {
    if (!SEASON.isValidDate(iso)) throw new Error('Invalid date: ' + iso);
    if (SEASON.compareDates(iso, save.calendar.currentDate) > 0) save.calendar.currentDate = iso;
    // guarantee dates first (a salary vests before that day's paychecks), then paychecks
    if (save.contracts) { deps().contracts.vestGuarantees(save, save.calendar.currentDate); deps().contracts.accrueTo(save, save.calendar.currentDate); }
    // franchise revenue and expenses dated up to today (paydays; scripts/franchise-finance.js)
    if (save.finances && deps().franchiseFinance) deps().franchiseFinance.accrue(save, save.calendar.currentDate);
    return save;
  }

  // League-office news for rule changes (Difficulty is a player setting, not news)
  var RULE_NEWS = {
    seasonGames: function (v) { return 'a ' + v + '-game season'; },
    playoffRounds: function (v) { return Number(v) + '-round playoffs (' + Math.pow(2, Number(v)) + ' bracket places)'; },
    playoffSeries: function (v) { return 'playoff series of ' + deps().playoffFormat.seriesList(v).map(function (l) { return l === 1 ? 'one game' : 'best of ' + l; }).join(', ') + ' by round'; },
    playoffByes: function (v) { return Number(v) ? Number(v) + ' first-round ' + (Number(v) === 1 ? 'bye' : 'byes') : 'no first-round byes'; },
    playoffPlayIn: function (v) { return v === 'on' ? 'a play-in tournament' : 'no play-in tournament'; },
    playoffSplit: function (v) { return v === 'on' ? 'playoffs seeded by conference' : 'league-wide playoff seeding'; },
    playoffReseed: function (v) { return v === 'on' ? 'reseeding after every playoff round' : 'a fixed playoff bracket'; },
    rosterSize: function (v) { return v + '-player rosters'; },
    salaryCap: function (v) { return 'a ' + FIN.moneyLabel(v) + ' salary cap'; },
    luxuryTax: function (v) { return 'a ' + FIN.moneyLabel(v) + ' luxury tax threshold'; },
    quarterMinutes: function (v) { return v + '-minute quarters (' + 4 * v + '-minute games)'; },
    overtimeMinutes: function (v) { return v + '-minute overtime periods'; }
  };
  function joinAnd(list) { return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
  function publishRuleNews(save, result) {
    [['now', result.applied, save.calendar.seasonYear], ['next', result.scheduled, save.calendar.seasonYear + 1]].forEach(function (g) {
      var changes = g[1].filter(function (c) { return RULE_NEWS[c.key]; }).map(function (c) { return RULE_NEWS[c.key](c.to); });
      if (!changes.length) return;
      deps().news.record(save, {
        type: 'rules-change',
        key: save.calendar.currentDate + ':' + g[0] + ':' + changes.join('|'),
        data: { effective: g[0], seasonYear: g[2], changes: [joinAnd(changes)] }
      });
    });
  }

  /**
   * Commissioner Mode (scripts/commissioner.js): scheduled rule changes that can still reach the season
   * under way, grouped. A group applies whole, while it still can: the draft and lottery rules before
   * this year's lottery is drawn (and with no rigged lottery), the playoff format before the postseason
   * starts (it must still fit the calendar), the roster size when every roster already fits it. The
   * schedule and calendar rules (the games are set) and the money rules (a season's cap, tax and contract
   * rules are fixed once it starts) can't. -> [{ group, label, keys, can, reason }]
   */
  var NOW_GROUPS = [
    { group: 'draft', label: 'Draft and lottery', test: function (k) { return RULE_TIMING[k] === 'draft'; } },
    { group: 'playoffs', label: 'Playoff format', test: function (k) { return /^playoff/.test(k); } },
    { group: 'roster', label: 'Roster size', test: function (k) { return k === 'rosterSize'; } }
  ];
  function nowGroupOf(key) { var g = NOW_GROUPS.filter(function (x) { return x.test(key); })[0]; return g ? g.group : 'fixed'; }
  function pendingGroups(save) {
    var p = save.league && save.league.pendingRules, vals = p && p.values || {}, out = {};
    Object.keys(vals).forEach(function (k) {
      if (vals[k] === save.league.rules[k]) return;
      var g = nowGroupOf(k);
      (out[g] = out[g] || []).push(k);
    });
    return Object.keys(out).map(function (g) {
      var meta = NOW_GROUPS.filter(function (x) { return x.group === g; })[0], chk = applyNowCheck(save, g, out[g]);
      return { group: g, label: meta ? meta.label : 'Schedule, calendar and money rules', keys: out[g], can: chk.ok, reason: chk.reason || null };
    });
  }
  function applyNowCheck(save, group, keys) {
    var Y = save.calendar.seasonYear, want = nextSeasonRules(save);
    if (group === 'draft') {
      var y = save.draft && save.draft.years && save.draft.years[Y + 1];
      if (!y || y.status !== 'scheduled' || y.lottery || y.order) return { ok: false, reason: 'This year’s lottery has been drawn: the change waits for next season’s draft.' };
      if (save.commissioner && save.commissioner.lottery) return { ok: false, reason: 'Reset the rigged lottery first.' };
      var dp = deps().draftRules.problem(want, save.teams) || draftObligation(save, want);
      return dp ? { ok: false, reason: dp.text } : { ok: true };
    }
    if (group === 'playoffs') {
      var cs = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
      if (!cs || cs.postseason || save.calendar.phase === 'playoffs' || save.calendar.phase === 'offseason') return { ok: false, reason: 'This season’s postseason has started: the change waits for next season.' };
      var Sch = deps().schedule, cur = clone(save.league.rules);
      keys.forEach(function (k) { cur[k] = want[k]; });
      var an = Sch && Sch.analyze ? Sch.analyze(save.teams, cur, Y) : { errors: [] };
      return an.errors.length ? { ok: false, reason: an.errors[0].text } : { ok: true };
    }
    if (group === 'roster') {
      var n = want.rosterSize, over = (save.teams || []).filter(function (t) { return (save.players || []).filter(function (q) { return q.teamId === t.id; }).length > n; });
      return over.length ? { ok: false, reason: over.length + ' team' + (over.length === 1 ? ' has' : 's have') + ' more than ' + n + ' players (' + over.slice(0, 3).map(function (t) { return t.abbreviation; }).join(', ') + (over.length > 3 ? '…' : '') + ').' } : { ok: true };
    }
    return { ok: false, reason: 'The schedule, the calendar and a season’s money rules are set once it starts: these wait for next season.' };
  }
  /** Applies a pending group now (see pendingGroups). -> { ok, reason, applied: [{ key, from, to }] } */
  function applyPendingNow(save, group) {
    var g = pendingGroups(save).filter(function (x) { return x.group === group; })[0];
    if (!g) return { ok: false, reason: 'Nothing in that group is scheduled.' };
    if (!g.can) return { ok: false, reason: g.reason };
    var p = save.league.pendingRules, rules = save.league.rules, applied = [];
    withLaterRules(rules);
    g.keys.forEach(function (k) {
      var from = rules[k], to = p.values[k];
      rules[k] = to; delete p.values[k];
      applyRuleEffects(save, k, from, to);
      applied.push({ key: k, from: from, to: to });
    });
    if (!Object.keys(p.values).length) delete save.league.pendingRules;
    if (group === 'playoffs') {
      var cs = save.schedule.seasons[save.calendar.seasonYear];
      if (cs && cs.config) {
        cs.config.playoff = deps().playoffFormat.snapshot(rules);
        if (cs.calendar && cs.calendar.finale) cs.calendar.playoffStart = deps().season.addDays(cs.calendar.finale, cs.config.playoff.playIn ? 7 : 4);
      }
    }
    return { ok: true, applied: applied };
  }

  // Drop one scheduled change (e.g. "Cancel" next to it in Settings)
  function cancelPendingRule(save, key) {
    var p = save.league.pendingRules;
    if (!p || !p.values || !Object.prototype.hasOwnProperty.call(p.values, key)) return false;
    delete p.values[key];
    if (!Object.keys(p.values).length) delete save.league.pendingRules;
    return true;
  }

  /* --- Financial rule history and annual cap growth --------------------------------------------- */

  /**
   * save.league.financeHistory[seasonYear] = { rules: { every HDFinancialRules key }, growth }:
   * the money rules the season is played under (growth: { from, to, rate } when the cap grew into
   * it, else null). Written when a dynasty starts, when a season starts (after its scheduled
   * changes), and again for changes made in its preseason; never rewritten once the season is on.
   */
  function recordFinanceSeason(save, Y) {
    var L = save.league;
    if (!L || !L.rules) return null;
    Y = Y == null ? save.calendar.seasonYear : Y;
    var h = L.financeHistory = L.financeHistory || {}, prev = h[Y], r = FIN.read(L.rules), rules = {};
    FIN.KEYS.forEach(function (k) { rules[k] = r[k]; });
    h[Y] = { rules: rules, growth: prev && prev.growth ? prev.growth : null };
    return h[Y];
  }

  /**
   * Annual salary cap growth (HDGameSim.startNextSeason, once the calendar is on the new season and
   * before free agency). Uses the rules in force; a salaryCap change scheduled for this season wins
   * (no growth). The cap (and with capGrowthScale its thresholds) move in league.rules and the
   * season's finance config; contracts never change. Publishes the new cap ('salary-cap-set').
   * -> { applied, from, to, rate, values, reason } (idempotent per season: league.capGrowthYear)
   */
  function applyCapGrowth(save, Y) {
    var L = save.league, r = FIN.read(nextSeasonRules(save)), from = (save.finances && save.finances.config && save.finances.config.salaryCap) || r.salaryCap;
    Y = Y == null ? save.calendar.seasonYear : Y;
    if (L.capGrowthYear === Y) return { applied: false, reason: 'done', from: from, to: from };
    L.capGrowthYear = Y;
    var pend = L.pendingRules && L.pendingRules.values;
    var out = { applied: false, from: from, to: from, rate: 0, values: {}, reason: null };
    if (pend && Object.prototype.hasOwnProperty.call(pend, 'salaryCap')) out.reason = 'scheduled';
    else if (r.capGrowthMode === 'none') out.reason = 'none';
    else {
      var rnd = deps().random.rng('cap-growth:' + seedOf(save) + ':' + Y);
      var g = FIN.grow(r, FIN.growthRate(r, rnd.next), L.rules.rosterSize);
      out.rate = g.rate;
      if (!g.ok) out.reason = 'invalid';
      else {
        Object.keys(g.values).forEach(function (k) { var was = L.rules[k]; L.rules[k] = g.values[k]; applyRuleEffects(save, k, was, g.values[k]); });
        out.applied = true; out.values = g.values; out.to = L.rules.salaryCap;
        // every team's ticket price moves with the economy (revenue and expenses read the cap already;
        // attendance, capacity and hype don't change), so a price keeps its place in the new range
        var FF = deps().franchiseFinance, ft = save.finances && save.finances.teams;
        if (FF && ft && out.from > 0 && out.to !== out.from) Object.keys(ft).forEach(function (id) {
          if (ft[id] && ft[id].ticketPrice > 0) FF.setTicketPrice(save, id, ft[id].ticketPrice * out.to / out.from);
        });
      }
    }
    var h = (L.financeHistory = L.financeHistory || {});
    h[Y] = h[Y] || { rules: null, growth: null };
    // the milestone: the cap passes a round amount (its leading-digit step) no earlier season reached
    var peak = 0;
    Object.keys(h).forEach(function (y) { var c = Number(y) < Y && h[y].rules && h[y].rules.salaryCap; if (c > peak) peak = c; });
    if (out.from > peak) peak = out.from;
    var step = out.to > 0 ? Math.pow(10, Math.floor(Math.log10(out.to))) : 0, mark = step ? Math.floor(out.to / step) * step : 0;
    var milestone = out.applied && mark > peak ? mark : null;
    h[Y].growth = out.applied ? { from: out.from, to: out.to, rate: out.rate, mode: r.capGrowthMode } : null;
    if (deps().news) {
      deps().news.record(save, { type: 'salary-cap-set', key: 'salary-cap:' + Y,
        data: { seasonYear: Y, from: out.from, to: out.reason === 'scheduled' ? pend.salaryCap : out.to, rate: out.applied ? out.rate : 0, scaled: out.applied && r.capGrowthScale === 'on',
          luxuryTax: out.values.luxuryTax || null, minPayroll: out.values.minPayroll || null, reason: out.reason, mode: r.capGrowthMode, milestone: milestone } });
    }
    return out;
  }

  /**
   * Applies scheduled rule changes once their season has begun. Call at the
   * start of every season (season rollover) and whenever a save is opened.
   * @returns {Array} [{ key, from, to }] applied (empty when nothing changed)
   */
  function applyPendingRules(save) {
    var p = save.league && save.league.pendingRules;
    if (!p) return [];
    var arrived = save.calendar.seasonYear >= p.seasonYear;
    if (!arrived && seasonInProgress(save)) return [];
    // a key still locked keeps waiting (a scheduling change made once the preseason has started)
    var applied = [], keep = {};
    Object.keys(p.values || {}).forEach(function (key) {
      if (!arrived && ruleLocked(save, key)) { keep[key] = p.values[key]; return; }
      var from = save.league.rules[key];
      if (from === p.values[key]) return;
      save.league.rules[key] = p.values[key];
      applyRuleEffects(save, key, from, p.values[key]);
      applied.push({ key: key, from: from, to: p.values[key] });
    });
    if (Object.keys(keep).length) save.league.pendingRules = { seasonYear: p.seasonYear, values: keep };
    else delete save.league.pendingRules;
    return applied;
  }

  var PHASES = Object.freeze({
    'preseason':      'Preseason',
    'regular-season': 'Regular Season',
    'playoffs':       'Playoffs',
    'offseason':      'Offseason'
  });

  /* --- Small helpers ------------------------------------------------------ */

  // Season START year -> printed label: 2025 -> "2025–26" (scripts/season.js)
  function seasonLabel(startYear) {
    return deps().season.label(startYear);
  }

  function phaseLabel(phase) {
    return PHASES[phase] || 'Unknown';
  }

  // Trim and collapse internal whitespace.
  function cleanName(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function parseYear(value) {
    var text = String(value == null ? '' : value).trim();
    // Whole positive numbers only: no sign, decimals, spaces or exponents
    return /^\d+$/.test(text) ? Number(text) : NaN;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function makeId() {
    var c = typeof crypto !== 'undefined' ? crypto : null;
    if (c && typeof c.randomUUID === 'function') return 'dyn-' + c.randomUUID();
    var rand = '';
    for (var i = 0; i < 4; i++) rand += Math.random().toString(36).slice(2, 8);
    return 'dyn-' + Date.now().toString(36) + '-' + rand;
  }

  /* --- League Setup validation --------------------------------------------- */

  function validateName(value, label) {
    var name = cleanName(value);
    if (!name) return label + ' is required.';
    if (name.length < LEAGUE_RULES.nameMinLength) return label + ' must be at least ' + LEAGUE_RULES.nameMinLength + ' characters.';
    if (name.length > LEAGUE_RULES.nameMaxLength) return label + ' must be ' + LEAGUE_RULES.nameMaxLength + ' characters or fewer.';
    return null;
  }

  function validateYear(value) {
    var text = String(value == null ? '' : value).trim();
    if (!text) return 'Inaugural season year is required.';
    var year = parseYear(text);
    if (isNaN(year) || !Number.isSafeInteger(year)) return 'Enter a whole-number year, like 2026.';
    if (year < LEAGUE_RULES.minInauguralYear) {
      return 'The earliest supported year is ' + LEAGUE_RULES.minInauguralYear + ', so every player is born in 1 AD or later.';
    }
    if (year > LEAGUE_RULES.maxInauguralYear) {
      return 'The latest supported year is ' + LEAGUE_RULES.maxInauguralYear.toLocaleString('en-US') + ' (the limit of the browser’s calendar).';
    }
    return null;
  }

  // input.inauguralYear = the year the first season ENDS.
  // -> { valid, errors: { leagueName?, gmName?, inauguralYear? }, values }
  function validateSetup(input) {
    input = input || {};
    var errors = {};
    var e;
    if ((e = validateName(input.leagueName, 'League name'))) errors.leagueName = e;
    if ((e = validateName(input.gmName, 'General manager name'))) errors.gmName = e;
    if ((e = validateYear(input.inauguralYear))) errors.inauguralYear = e;
    return {
      valid: Object.keys(errors).length === 0,
      errors: errors,
      values: {
        leagueName: cleanName(input.leagueName),
        gmName: cleanName(input.gmName),
        inauguralYear: parseYear(input.inauguralYear)
      }
    };
  }

  // Team strength. Today every team uses its provisional franchise rating;
  // when rosters exist, compute from the roster here and set ratingSource.
  function teamOverall(team) {
    return team.overall;
  }

  /* --- Creation ------------------------------------------------------------ */

  /**
   * Build a new dynasty.
   * @param {object} setup       { leagueName, gmName, inauguralYear, franchiseId, rules, teams? }
   *                              seed = optional: the same seed (with the same setup) builds
   *                              the same league; without one the league is random. Stored
   *                              as save.seed either way (it defaults to the save id).
   *                              inauguralYear = year the first season ENDS
   *                              teams = the league as customized in setup
   *                              (HDTeams editable teams); default league if omitted
   * @param {object} franchises  the HDFranchises module
   * @param {Date}   [now]
   */
  function createDynasty(setup, franchises, now) {
    now = now || new Date();
    var check = validateSetup(setup);
    if (!check.valid) throw new Error('Invalid league setup: ' + JSON.stringify(check.errors));

    var problems = franchises.validate();
    if (problems.length) throw new Error('Franchise data is invalid: ' + problems.join('; '));

    var v = check.values;
    var stamp = now.toISOString();
    // 2026 -> 2025–26: the dynasty starts in the preseason of October 2025.
    var ruleCheck = validateRules(setup.rules || DEFAULT_RULES);
    if (!ruleCheck.valid) throw new Error('Invalid league rules: ' + JSON.stringify(ruleCheck.errors));
    // the first season's calendar entry (scripts/season.js): permanent, like every later season's
    var inaugural = deps().season.fromInauguralYear(v.inauguralYear, ruleCheck.values.calendarFormat);
    var calendars = {};
    calendars[inaugural.startYear] = deps().season.defaultInfo(inaugural.startYear, ruleCheck.values.calendarFormat);

    // The league as customized during setup (edited / deleted / relocated
    // teams), or the default franchises.
    var T = deps().teams;
    var source = Array.isArray(setup.teams) ? setup.teams.map(T.normalize) : T.defaultLeague();
    var pfProblem = playoffProblem(ruleCheck.values, source);
    if (pfProblem) throw new Error('Invalid playoff format: ' + pfProblem.text);
    var drProblem = deps().draftRules.problem(ruleCheck.values, source);
    if (drProblem) throw new Error('Invalid draft lottery: ' + drProblem.text);
    var leagueCheck = T.validateLeague(source, { minPerConference: playoffTeamsPerConference(ruleCheck.values) });
    if (!leagueCheck.valid) throw new Error('Invalid league teams: ' + leagueCheck.errors.join('; '));

    var userTeam = source.filter(function (t) { return t.id === setup.franchiseId; })[0];
    if (!userTeam) throw new Error('Unknown franchise: ' + setup.franchiseId);

    // Teams are copied, not referenced, so later relocations / rebrands /
    // expansion never rewrite an existing dynasty's history.
    var teams = source.map(function (f) { return teamRecord(f, f.id === userTeam.id ? 'human' : 'cpu'); });

    var id = makeId(), seed = setup.seed != null && String(setup.seed).trim() !== '' ? String(setup.seed).trim().slice(0, 64) : id;
    var save = {
      schemaVersion: SCHEMA_VERSION,
      id: id,
      seed: seed,
      createdAt: stamp,
      updatedAt: stamp,
      lastPlayedAt: stamp,
      league: {
        name: v.leagueName,
        foundedYear: inaugural.startYear,
        conferences: franchises.CONFERENCES.map(function (c) {
          return {
            id: c.id,
            name: c.name,
            teamIds: teams.filter(function (t) { return t.conference === c.id; }).map(function (t) { return t.id; })
          };
        }),
        divisions: divisionsFor(teams),
        teamIds: teams.map(function (t) { return t.id; }),
        rules: ruleCheck.values,
        calendars: calendars
      },
      gm: { name: v.gmName, teamId: userTeam.id },
      calendar: {
        startYear: inaugural.startYear,          // first season's start year
        seasonYear: inaugural.startYear,         // current season's start year
        seasonLabel: inaugural.label,
        phase: 'preseason',
        currentDate: defaultDate(inaugural.startYear, 'preseason')
      },
      userTeamId: userTeam.id,
      teams: teams
    };
    deps().season.bind(save);
    save.calendar.currentDate = defaultDate(inaugural.startYear, 'preseason');
    attachSystems(save, null);
    // League news: the founding events (scripts/news.js)
    deps().news.addFoundingNews(save);
    // Personalities, then mental attributes and personality stats, then
    // captains (chosen with the leadership stat) — scripts/morale.js,
    // scripts/player-mental.js
    deps().morale.addPersonalities(save.players, seedOf(save));
    deps().mental.addMissing(save.players, seedOf(save));
    // Tendencies for the game sim (from attributes, mental and personality)
    deps().tendencies.addMissing(save.players, seedOf(save));
    // Head coaches (scripts/coaches.js): their style shapes rotations and morale
    deps().coaches.ensure(save);
    // Assistant coaches, coach contracts and the hiring pool
    deps().staff.ensure(save);
    save.retiredPlayers = [];
    deps().morale.ensure(save);
    // Career statistics: empty until games are played (scripts/career-stats.js)
    deps().careerStats.ensure(save);
    // Contracts: every player's current deal, from league rules
    // (scripts/contracts.js, data/contract-rules.js). Earnings start empty.
    // Transaction log: draft selections from career backgrounds, then every
    // contract event (scripts/transactions.js — the single log)
    deps().transactions.ensure(save);
    deps().transactions.addDraftHistory(save);
    deps().contracts.ensure(save);
    // Free agents: the initial unsigned pool (scripts/free-agency.js), outside save.players
    deps().freeAgency.ensure(save);
    // The season's schedule (scripts/schedule.js), from the league rules
    deps().schedule.ensure(save);
    // Played games: packed box scores and play-by-play (scripts/game-log.js)
    save.gameLog = { version: 1, games: {}, live: {} };
    // Stats section database (scripts/league-stats.js): empty until games are played
    deps().leagueStats.ensure(save);
    // Player condition: energy (scripts/energy.js) and persistent morale
    deps().energy.ensure(save);
    deps().morale.ensureState(save);
    // Franchise finances (scripts/franchise-finance.js): cash, fan hype, ticket prices
    deps().franchiseFinance.ensure(save);
    // Season awards (scripts/awards.js): settings, the season record and the preseason expectations
    deps().awards.snapshotExpectation(save);
    // Trades (scripts/trades.js): draft-pick book, CPU general managers, the user's trading block
    deps().trades.ensure(save);
    // Team operations (scripts/team-ops.js): every franchise's Lead Scout, Head Trainer and budgets
    // (before the draft class, whose Big Board is ranked by the user's scouts)
    deps().teamOps.ensure(save);
    // Reputation (scripts/reputation.js): agent trust and CPU GM relations, all at their baselines
    deps().reputation.ensure(save);
    // Expansion (scripts/expansion.js): no franchises planned yet
    deps().expansion.ensure(save);
    // Watch List (scripts/watchlist.js): nothing watched yet
    deps().watchlist.ensure(save);
    // Saved player comparisons (scripts/player-compare-saved.js): none yet
    if (deps().compareSaved) deps().compareSaved.ensure(save);
    // Rivalries (scripts/rivalries.js): every franchise pair's geographic / divisional foundation
    if (deps().rivalries) deps().rivalries.ensure(save);
    // Pregame matchup snapshots (scripts/matchup-snapshots.js): one per game from tip-off on
    deps().snapshots.ensure(save);
    // Weekly and monthly honors (scripts/honors.js): every period from opening night on
    deps().honors.ensure(save);
    // The draft (scripts/draft.js): the class of the season's draft
    deps().draft.ensure(save);
    deps().gmOffice.ensure(save);
    // Power Rankings (scripts/power-rankings.js): the official weekly rankings (none before opening night)
    deps().powerRankings.ensure(save);
    deps().leagueRecords.ensure(save);
    recordFinanceSeason(save);                    // the inaugural season's money rules
    return save;
  }

  // A dynasty team from an HDTeams editable team (founding league: team id == franchise id)
  function teamRecord(f, control) {
    var T = deps().teams;
    return {
      id: f.id,
      franchiseId: f.franchiseId,
      city: f.city,
      name: f.name,
      fullName: T.fullName(f),
      abbreviation: f.abbreviation,
      logo: f.logo,
      secondaryLogo: f.secondaryLogo || null,
      colors: { primary: f.colors.primary, secondary: f.colors.secondary, tertiary: f.colors.tertiary },
      marketSize: f.marketSize,
      population: f.population,
      conference: f.conference,
      division: f.division,
      arena: { name: f.arenaName, capacity: f.arenaCapacity },
      overall: teamOverall(f),
      ratingSource: 'provisional',
      control: control
    };
  }

  // Owner genders for a league created at once (HDPersonnel.assign: exactly round(n × share) women,
  // shuffled across all franchises: never by market, quality, region or the catalog owner's gender, so
  // women and men aren't concentrated in particular franchises). A catalog owner (data/owners.js) is
  // kept wherever the drawn gender matches; elsewhere a generated owner keeps the franchise's personality
  // and traits. -> { teamId: 'M' | 'F' }
  function ownerGenders(save, teams) {
    var x = deps(), P = x.personnel, r = x.random.rng('owner-genders:' + seedOf(save));
    var gs = P.assign(teams.length, P.share(save.league.rules, 'owners'), r), out = {};
    teams.forEach(function (t, i) { out[t.id] = gs[i]; });
    return out;
  }

  // 'Owner & Chairman' <-> 'Owner & Chairwoman', 'Owner & Chair' with no gender on record (every other title is the same for anyone)
  function ownerTitle(title, gender) {
    return String(title).replace(/Chair(wo)?man/g, gender === 'F' ? 'Chairwoman' : gender === 'M' ? 'Chairman' : 'Chair');
  }

  // A newly generated owner of the given gender. The franchise's catalog owner (if any) still decides
  // personality, traits and attire: gender changes the name, title wording and portrait only.
  function generatedOwner(save, t, gender, base) {
    var x = deps(), seed = seedOf(save), used = {};
    (save.players || []).forEach(function (p) { if (p.firstName) used[x.playerIdentity.fold(x.playerIdentity.fullName(p))] = true; });
    (save.owners || []).forEach(function (o) { used[x.playerIdentity.fold(o.name)] = true; });
    var idn = x.playerIdentity.generateIdentity({ id: 'owner-' + t.id, age: 60, gender: gender }, seed + ':owner', { usShare: 0.85, used: used });
    var portrait = x.portraits.generate('owner:' + seed + ':' + t.id, { older: true, female: gender === 'F' });
    if (base) portrait.attire = base.portrait.attire;
    return {
      id: base ? base.id + '-' + gender.toLowerCase() : 'own-' + t.id, franchiseId: t.franchiseId, gender: gender,
      name: x.playerIdentity.fullName(idn), title: base ? ownerTitle(base.title, gender) : 'Principal Owner',
      personality: base ? base.personality : 'balanced',
      traits: base ? base.traits : { ambition: 60, patience: 60, spending: 55 },
      portrait: portrait
    };
  }

  /**
   * Ownership succession after an owner passes away (scripts/deaths.js): a new principal owner, gender
   * from the Owners setting, who keeps the franchise's personality, traits, objectives and the GM's
   * standing (confidence). Seeded by team and date, so it never changes on reload.
   */
  function successorOwner(save, t, old, date) {
    if (!t || !old) return null;
    var x = deps(), seed = seedOf(save), rules = save.league.rules || DEFAULT_RULES, P = x.personnel, used = {};
    var gender = P.genderFor(x.random.rng('owner-successor-gender:' + seed + ':' + t.id + ':' + date), P.share(rules, 'owners'));
    (save.players || []).forEach(function (p) { if (p.firstName) used[x.playerIdentity.fold(x.playerIdentity.fullName(p))] = true; });
    (save.owners || []).forEach(function (o) { used[x.playerIdentity.fold(o.name)] = true; });
    var idn = x.playerIdentity.generateIdentity({ id: 'owner-' + t.id + '-' + date, age: 55, gender: gender }, seed + ':owner-successor:' + date, { usShare: 0.85, used: used });
    var portrait = x.portraits.generate('owner:' + seed + ':' + t.id + ':' + date, { older: true, female: gender === 'F' });
    if (old.portrait && old.portrait.attire != null) portrait.attire = old.portrait.attire;
    var o = JSON.parse(JSON.stringify(old));
    o.id = 'own-' + t.id + '-' + String(date).replace(/-/g, '');
    o.gender = gender;
    o.name = x.playerIdentity.fullName(idn);
    o.title = ownerTitle(old.title || 'Principal Owner', gender);
    o.portrait = portrait;
    o.welcomeMessage = null;
    o.succeeded = { ownerId: old.id, name: old.name, date: date };
    return o;
  }

  /**
   * The owner of a team. gender: from ownerGenders at league creation; omitted (an expansion
   * franchise, a replacement) it is drawn from the Owners setting (HDPersonnel). The catalog owner
   * is used when the genders match; otherwise a new owner is generated (generatedOwner).
   */
  function ownerFor(save, t, gender) {
    var x = deps(), rules = save.league.rules || DEFAULT_RULES, P = x.personnel;
    if (!gender) gender = P.genderFor(x.random.rng('owner-gender:' + seedOf(save) + ':' + t.id), P.share(rules, 'owners'));
    var cat = x.owners.byFranchise(t.franchiseId);
    var base = cat && cat.gender === gender ? cat : generatedOwner(save, t, gender, cat);
    var market = x.franchises.marketSize(t.marketSize);
    return x.ownership.buildOwner(base, t, {
      gmName: save.gm.name,
      conferenceName: conferenceName(save, t.conference),
      marketLabel: market ? market.label : 'local',
      seed: seedOf(save),
      seasonGames: rules.seasonGames,
      isUserTeam: t.id === save.userTeamId
    });
  }

  // An owner's objectives rebuilt for their (edited) personality and spending (Commissioner Mode);
  // the tier still comes from the team's strength, so nothing else about the owner changes.
  function ownerExpectations(save, t, owner) {
    var x = deps(), rules = save.league.rules || DEFAULT_RULES, market = x.franchises.marketSize(t.marketSize);
    var base = { id: owner.id, franchiseId: owner.franchiseId, gender: owner.gender, name: owner.name, title: owner.title, personality: owner.personality,
      traits: owner.traits, portrait: owner.portrait };
    return x.ownership.buildOwner(base, t, { gmName: save.gm.name, conferenceName: conferenceName(save, t.conference), marketLabel: market ? market.label : 'local',
      seed: seedOf(save), seasonGames: rules.seasonGames, isUserTeam: false }).expectations;
  }

  /**
   * Adds a new franchise to a running dynasty (league expansion, scripts/expansion.js): the team,
   * its conference and division, an owner, standings, a head coach and assistants, finances,
   * draft picks for the trading horizon, a CPU general manager, scouting / training staff and
   * budgets. Players come later (the expansion draft). -> the team record
   * @param f  an HDTeams editable team; f.id is the permanent team id
   */
  function addTeam(save, f, opts) {
    opts = opts || {};
    var x = deps();
    if (save.teams.some(function (t) { return t.id === f.id; })) throw new Error('Team already in the league: ' + f.id);
    var t = teamRecord(x.teams.normalize(Object.assign({}, f)), opts.control || 'cpu');
    t.id = f.id;
    t.franchiseId = f.franchiseId || f.id;
    t.overall = 0;
    t.ratingSource = 'roster';
    if (opts.joined) t.joined = opts.joined;
    save.teams.push(t);
    save.league.teamIds.push(t.id);
    var conf = save.league.conferences.filter(function (c) { return c.id === t.conference; })[0];
    if (conf) conf.teamIds.push(t.id);
    save.league.divisions = divisionsFor(save.teams);
    if (Array.isArray(save.owners)) save.owners.push(ownerFor(save, t));
    save.standings[t.id] = { wins: 0, losses: 0, streak: { type: null, count: 0 }, conferenceRank: null };
    if (save.lineups) save.lineups[t.id] = {};
    x.coaches.ensure(save);
    x.staff.ensure(save);
    x.morale.ensure(save);
    if (save.finances) x.franchiseFinance.ensure(save);
    if (save.draftPicks || save.trades) x.trades.ensure(save);
    if (save.teamOps) x.teamOps.ensure(save);
    return t;
  }

  // Teams each conference needs for the chosen playoff format (conference brackets: its places plus the
  // play-in; league-wide: none per conference — playoffProblem checks the league's size)
  function playoffTeamsPerConference(rules) {
    var x = deps().playoffFormat.structure(rules || DEFAULT_RULES, null, { rulesOnly: true });
    return x.split && x.pools.length ? x.pools[0].need : 0;
  }
  /**
   * Traded draft picks the new draft rules would orphan: turning the draft off, or dropping rounds
   * that traded picks belong to. -> { key, text } | null (the change waits until they're resolved)
   */
  function draftObligation(save, want) {
    var book = save.draftPicks && save.draftPicks.picks, cur = deps().draftRules.read(nextSeasonRules(save));
    if (!book) return null;
    var off = want.draftEnabled === 'off' && cur.draftEnabled !== 'off', fewer = want.draftRounds < cur.draftRounds;
    if (!off && !fewer) return null;
    var owed = Object.keys(book).map(function (id) { return book[id]; }).filter(function (k) {
      return k.status === 'active' && k.ownerId !== k.originalTeamId && (off || k.round > want.draftRounds);
    });
    var sw = save.draftPicks.swaps || {};
    Object.keys(sw).forEach(function (id) {
      var x = sw[id];
      if (x && x.status === 'active' && (off || x.round > want.draftRounds)) owed.push(x);
    });
    if (!owed.length) return null;
    var DR = deps().draftRules;
    return off
      ? { key: 'draftEnabled', text: owed.length + ' traded draft pick' + (owed.length === 1 ? '' : 's') + ' or pick swap' + (owed.length === 1 ? ' is' : 's are') + ' still owed to other teams. The draft can’t be turned off until ' + (owed.length === 1 ? 'it has' : 'they have') + ' been used: picks already traded keep their owners.' }
      : { key: 'draftRounds', text: owed.length + ' traded ' + DR.roundWord(want.draftRounds + 1).replace('-round', '') + '-round-or-later pick' + (owed.length === 1 ? ' is' : 's are') + ' still owed to other teams, so the draft can’t drop below ' + cur.draftRounds + ' rounds until ' + (owed.length === 1 ? 'it has' : 'they have') + ' been used.' };
  }

  /** The playoff format against a league's teams: the first problem { key, text } or null. */
  function playoffProblem(rules, teams, save) {
    var names = {};
    ((save && save.league && save.league.conferences) || []).forEach(function (c) { names[c.id] = c.name; });
    var x = deps().playoffFormat.structure(rules || DEFAULT_RULES, teams || [], { conferenceNames: names });
    return x.errors[0] || null;
  }

  function divisionsFor(teams) {
    return deps().franchises.DIVISIONS.map(function (d) {
      return {
        id: d.id, name: d.name, conference: d.conference,
        teamIds: teams.filter(function (t) { return t.division === d.id; }).map(function (t) { return t.id; })
      };
    });
  }

  /* --- Team Management (in-game team editing) ------------------------------
     A dynasty team as an HDTeams editable team, so the setup editor's form and
     validation can be reused (scripts/league-editor.js, manage mode).

     Timing:
     - Anytime: team name, abbreviation, arena name and capacity, logos, colors.
       They also update the current season's schedule identity, so the rebrand
       shows on this season's schedule and standings. Past seasons keep theirs.
     - Between seasons only (no game of the current season played yet): city
       (rename or relocation), population (market size) and division. The
       current season's schedule is regenerated for the new alignment / travel. */
  var TEAM_STRUCTURE_FIELDS = ['city', 'population', 'division'];

  function editableTeam(t) {
    return {
      id: t.id, franchiseId: t.franchiseId || null, city: t.city, name: t.name, abbreviation: t.abbreviation,
      division: t.division, conference: t.conference, population: t.population, marketSize: t.marketSize,
      arenaName: t.arena ? t.arena.name : '', arenaCapacity: t.arena ? t.arena.capacity : 0,
      logo: t.logo, secondaryLogo: t.secondaryLogo || null,
      colors: { primary: t.colors.primary, secondary: t.colors.secondary, tertiary: t.colors.tertiary },
      overall: t.overall
    };
  }
  function editableTeams(save) { return save.teams.map(editableTeam); }

  // Has a game of the current season been played (or a playoff series made)?
  function currentSeasonStarted(save) {
    var s = save.schedule && save.schedule.seasons && save.schedule.seasons[save.calendar.seasonYear];
    if (!s) return seasonInProgress(save);
    return s.games.some(function (g) { return g.status === 'final' || g.status === 'in-progress'; }) || (s.series && s.series.length > 0);
  }
  // -> { city, population, division } (true = locked) and the season they unlock in
  function teamEditLocks(save) {
    var locked = currentSeasonStarted(save);
    return { city: locked, population: locked, division: locked, unlocksIn: locked ? seasonLabel(save.calendar.seasonYear + 1) : null };
  }

  /**
   * Edit one dynasty team. Mutates `save` only when the edit is valid.
   * @param input  an editable team (HDTeams shape) with the team's id
   * @returns {{ ok, errors: { field: message }, changed: [field], regenerated }}
   */
  function updateTeam(save, input, opts) {
    var T = deps().teams, F = deps().franchises;
    var team = save.teams.filter(function (t) { return t.id === input.id; })[0];
    var result = { ok: false, errors: {}, changed: [], regenerated: false };
    if (!team) { result.errors = { name: 'That team isn’t in this league.' }; return result; }
    var before = editableTeam(team);
    var next = T.normalize(Object.assign(T.copy(input), { id: team.id, franchiseId: before.franchiseId, overall: before.overall }));
    var errors = T.validateTeam(next, editableTeams(save));
    var locks = opts && opts.ignoreLocks ? {} : teamEditLocks(save);   // ignoreLocks: a commissioner plan (checked now, applied at rollover)
    TEAM_STRUCTURE_FIELDS.forEach(function (k) {
      if (locks[k] && next[k] !== before[k]) errors[k] = 'This can only change between seasons (from the ' + locks.unlocksIn + ' preseason).';
    });
    if (!errors.division && next.division !== before.division) {
      var need = Math.max(playoffTeamsPerConference(save.league.rules), playoffTeamsPerConference(nextSeasonRules(save)), T.LIMITS.minPerConference);
      var left = save.teams.filter(function (t) { return t.conference === before.conference && t.id !== team.id; }).length;
      if (next.conference !== before.conference && left < need) {
        errors.division = 'The ' + conferenceName(save, before.conference) + ' needs at least ' + need + ' teams for the playoff format.';
      }
    }
    if (Object.keys(errors).length) { result.errors = errors; return result; }

    ['city', 'name', 'abbreviation', 'division', 'conference', 'population', 'marketSize', 'arenaName', 'arenaCapacity', 'logo', 'secondaryLogo'].forEach(function (k) {
      if (next[k] !== before[k]) result.changed.push(k);
    });
    ['primary', 'secondary', 'tertiary'].forEach(function (k) { if (next.colors[k] !== before.colors[k]) result.changed.push(k + 'Color'); });
    if (!result.changed.length) { result.ok = true; return result; }

    var previous = JSON.parse(JSON.stringify(team));
    team.city = next.city; team.name = next.name; team.fullName = T.fullName(next);
    team.abbreviation = next.abbreviation;
    team.logo = next.logo; team.secondaryLogo = next.secondaryLogo || null;
    team.colors = { primary: next.colors.primary, secondary: next.colors.secondary, tertiary: next.colors.tertiary };
    team.population = next.population; team.marketSize = next.marketSize;
    team.conference = next.conference; team.division = next.division;
    team.arena = { name: next.arenaName, capacity: next.arenaCapacity };

    var structural = result.changed.some(function (k) { return k === 'city' || k === 'division'; });
    if (result.changed.indexOf('division') !== -1) {
      save.league.conferences.forEach(function (c) { c.teamIds = save.teams.filter(function (t) { return t.conference === c.id; }).map(function (t) { return t.id; }); });
      if (save.league.divisions) save.league.divisions = divisionsFor(save.teams);
    }
    var Y = save.calendar.seasonYear;
    var season = save.schedule && save.schedule.seasons && save.schedule.seasons[Y];
    if (structural && season && !(opts && opts.noSchedule)) {
      var regen = deps().schedule.regenerateSeason(save, Y);
      if (!regen.regenerated) {
        // put the team back exactly as it was
        Object.keys(team).forEach(function (k) { delete team[k]; });
        Object.assign(team, previous);
        if (result.changed.indexOf('division') !== -1) {
          save.league.conferences.forEach(function (c) { c.teamIds = save.teams.filter(function (t) { return t.conference === c.id; }).map(function (t) { return t.id; }); });
          if (save.league.divisions) save.league.divisions = divisionsFor(save.teams);
        }
        var field = result.changed.indexOf('division') !== -1 ? 'division' : 'city';
        result.changed = [];
        result.errors = {};
        result.errors[field] = 'The schedule couldn’t be rebuilt for this change (' + regen.reason + ').';
        return result;
      }
      result.regenerated = true;
    } else if (season && season.teams && season.teams[team.id]) {
      // rebrand: this season's identity follows (geo, conference and division stay)
      var snap = season.teams[team.id];
      snap.fullName = team.fullName; snap.city = team.city; snap.name = team.name; snap.abbreviation = team.abbreviation;
      snap.logo = team.logo; snap.secondaryLogo = team.secondaryLogo;
      snap.colors = { primary: team.colors.primary, secondary: team.colors.secondary, tertiary: team.colors.tertiary };
    }
    result.ok = true;
    return result;
  }

  // First in-game date for a phase (ISO yyyy-mm-dd), season START year.
  function defaultDate(seasonYear, phase) {
    return deps().season.phaseStartDate(seasonYear, phase);
  }

  // Calendar for the next season (2025–26 -> 2026–27). For the future
  // season rollover; archive rosters with archiveRosters() first.
  function nextSeasonCalendar(calendar) {
    return deps().season.nextCalendar(calendar);
  }

  // Full conference name, e.g. "Western Conference".
  function conferenceName(save, confId) {
    var conf = (save.league.conferences || []).filter(function (c) { return c.id === confId; })[0];
    return conf ? conf.name : String(confId);
  }

  /**
   * Adds the v3 systems (owners, rosters, lineups, standings, stats,
   * finances, onboarding) to a save that doesn't have them yet. Used by
   * createDynasty and by the v2 -> v3 migration. `userRecord` carries an
   * existing record forward so no progress is lost.
   */
  function attachSystems(save, userRecord) {
    var x = deps();
    var rules = save.league.rules || DEFAULT_RULES;

    // Rosters first: team strength is then derived from the roster.
    if (!Array.isArray(save.players)) {
      var league = x.roster.generateLeague(save.teams, seedOf(save), { rosterSize: rules.rosterSize, genderShare: x.personnel.share(rules, 'players') });
      save.players = league.players;
      save.lineups = league.lineups;
      save.teams.forEach(function (t) {
        t.overall = league.ratings[t.id];
        t.ratingSource = 'roster';
      });
    }

    // Identity (nationality, birthplace, college, pathway; names only for
    // nameless players), then weight / birthdate / experience. Fills
    // missing fields only; never overwrites.
    x.playerIdentity.addMissing(save.players, seedOf(save));
    x.playerBio.addBios(save.players, seedOf(save), save.calendar.seasonYear);
    // Attribute ratings (needs position, overall, height, weight, age)
    x.playerAttributes.addAttributes(save.players, seedOf(save));
    // Draft, debut and relatives (needs bios: uses experience).
    x.playerCareer.addCareers(save);
    // Basketball families (scripts/family.js): the in-league sibling pairs above, kept by player id
    if (x.family) x.family.migrateLegacy(save);          // once (family.done.legacy)
    if (!Array.isArray(save.rosterHistory)) save.rosterHistory = [];

    if (!Array.isArray(save.owners)) {
      var og = ownerGenders(save, save.teams);
      save.owners = [];
      save.teams.forEach(function (t) { save.owners.push(ownerFor(save, t, og[t.id])); });
    }

    if (!save.standings) {
      save.standings = {};
      save.teams.forEach(function (t) {
        var rec = t.id === save.userTeamId && userRecord ? userRecord : { wins: 0, losses: 0 };
        save.standings[t.id] = {
          wins: rec.wins, losses: rec.losses,
          streak: { type: null, count: 0 },
          conferenceRank: null      // set once games are played
        };
      });
    }

    if (!save.stats) save.stats = { season: x.stats.initSeason(save.calendar.seasonYear, save.teams, save.players) };
    if (!save.finances) save.finances = x.finance.initFinances(save.calendar.seasonYear, x.financialRules.financeConfig(rules));
    if (!save.calendar.currentDate) save.calendar.currentDate = defaultDate(save.calendar.seasonYear, save.calendar.phase);
    if (!save.onboarding) save.onboarding = { ownerIntroCompleted: false, completedAt: null };
    if (!save.commissioner) save.commissioner = { version: 1, enabled: false, log: [], seq: 0 };   // Commissioner Mode: off
    if (!save.suspensions) save.suspensions = { version: 1, items: [] };                              // league suspensions: none
    if (!save.display) save.display = { pbpStyle: 'broadcast' };                                       // Play-by-Play Style (scripts/pbp-broadcast.js)
    return save;
  }

  /* --- Migration ------------------------------------------------------------ */

  // MIGRATIONS[n] upgrades a version-n save to version n+1. Never mutate
  // the input; never drop unknown keys.
  var MIGRATIONS = {
    // v1 (single-slot save from the first New Dynasty release):
    // header fields teamName/season/wins/losses were duplicated at the top
    // level for the old Continue button; last-played didn't exist.
    1: function (s) {
      s.lastPlayedAt = s.updatedAt || s.createdAt;
      s.record = {
        wins: Number.isFinite(s.wins) ? s.wins : 0,
        losses: Number.isFinite(s.losses) ? s.losses : 0
      };
      delete s.teamName;   // derivable from teams + userTeamId
      delete s.season;     // derivable from calendar
      delete s.wins;       // moved into record
      delete s.losses;
      s.schemaVersion = 2;
      return s;
    },
    // v2 (multi-save release): no owners, rosters, standings, stats,
    // finances, in-game date or onboarding. Existing record is kept as the
    // user team's standings; everything else is initialized once and saved.
    2: function (s) {
      var record = s.record && Number.isInteger(s.record.wins) ? { wins: s.record.wins, losses: s.record.losses } : null;
      delete s.record;
      attachSystems(s, record);
      s.schemaVersion = 3;
      return s;
    },
    // v3 (GM dashboard release): no league rules. Existing dynasties get
    // the defaults, keeping whatever cap / tax their finances already use.
    3: function (s) {
      var cfg = s.finances && s.finances.config ? s.finances.config : {};
      s.league.rules = {
        seasonGames: DEFAULT_RULES.seasonGames,
        playoffFormat: 'sixteen',
        seriesLength: 7,
        difficulty: DEFAULT_RULES.difficulty,
        rosterSize: DEFAULT_RULES.rosterSize,
        salaryCap: typeof cfg.salaryCap === 'number' ? cfg.salaryCap : FIN.LEGACY.salaryCap,
        luxuryTax: typeof cfg.luxuryTax === 'number' ? cfg.luxuryTax : FIN.LEGACY.luxuryTax
      };
      s.schemaVersion = 4;
      return s;
    },
    // v4: players had no bio data and there was no roster history. Adds
    // both; existing player ratings, ages, teams and lineups are untouched.
    4: function (s) {
      deps().playerIdentity.addMissing(s.players || [], seedOf(s));
      deps().playerBio.addBios(s.players || [], seedOf(s), s.calendar.seasonYear);
      if (!Array.isArray(s.rosterHistory)) s.rosterHistory = [];
      s.schemaVersion = 5;
      return s;
    },
    // v5: players had no draft, debut or relatives. Added once; nothing
    // else about any player changes (names are never altered).
    5: function (s) {
      deps().playerCareer.addCareers(s);
      s.schemaVersion = 6;
      return s;
    },
    // v6: identity data model (birthplace, secondary nationality, naming
    // background, development pathway). Existing names, nationalities,
    // colleges and ratings are kept exactly; only missing fields are added.
    6: function (s) {
      deps().playerIdentity.addMissing(s.players || [], seedOf(s));
      s.schemaVersion = 7;
      return s;
    },
    // v7: teams had no division, population, arena or secondary logo.
    // Founding teams take them from the franchise catalog; market size,
    // names, colors and everything else stay exactly as saved.
    7: function (s) {
      var F = deps().franchises;
      (s.teams || []).forEach(function (t) {
        var f = F.byId(t.franchiseId);
        if (t.division === undefined) {
          t.division = f ? f.division : (F.DIVISIONS.filter(function (d) { return d.conference === t.conference; })[0] || F.DIVISIONS[0]).id;
        }
        if (t.population === undefined) {
          var band = F.marketSize(t.marketSize);
          t.population = f ? f.population : ({ large: 5000000, medium: 2500000, small: 1200000 }[band ? band.id : 'small']);
        }
        if (t.arena === undefined) t.arena = f ? { name: f.arena.name, capacity: f.arena.capacity } : { name: t.city + ' Arena', capacity: 18000 };
        if (t.secondaryLogo === undefined) t.secondaryLogo = null;
      });
      if (s.league && !Array.isArray(s.league.divisions)) s.league.divisions = divisionsFor(s.teams || []);
      s.schemaVersion = 8;
      return s;
    },
    // v8: players had no attribute ratings. Added once to current and
    // archived players; overall, potential and everything else unchanged.
    8: function (s) {
      var A = deps().playerAttributes;
      A.addAttributes(s.players || [], seedOf(s));
      (s.rosterHistory || []).forEach(function (h) { A.addAttributes(h.players || [], seedOf(s)); });
      s.schemaVersion = 9;
      return s;
    },
    // v9: no league news. The founding events (league, GM hire, owner's
    // goals, expansion / relocation) are published from the save's own data.
    9: function (s) {
      deps().news.addFoundingNews(s);
      s.schemaVersion = 10;
      return s;
    },
    // v10: no morale data. Players get a personality and each team a
    // captain; ratings, roles and everything else are unchanged.
    10: function (s) {
      deps().morale.ensure(s);
      s.schemaVersion = 11;
      return s;
    },
    // v11: no player gender. Every existing league was a men's league.
    11: function (s) {
      if (s.league && s.league.rules && !s.league.rules.playerGender) s.league.rules.playerGender = 'male';
      (s.players || []).forEach(function (p) { if (!p.gender) p.gender = 'M'; });
      (s.rosterHistory || []).forEach(function (h) { (h.players || []).forEach(function (p) { if (!p.gender) p.gender = 'M'; }); });
      s.schemaVersion = 12;
      return s;
    },
    // v12: no mental attributes or personality stats. Added to current
    // players (from their existing personality); ratings and captains kept.
    12: function (s) {
      deps().morale.addPersonalities(s.players || [], seedOf(s));
      deps().mental.addMissing(s.players || [], seedOf(s));
      s.schemaVersion = 13;
      return s;
    },
    // v13: no career statistics store. Added empty: no games had been
    // simulated, and pre-dynasty history is never invented.
    13: function (s) {
      deps().careerStats.ensure(s);
      s.schemaVersion = 14;
      return s;
    },
    // v14: no contracts. Every player gets a current contract ONCE, from
    // league rules; salary history starts now (nothing earned is invented).
    14: function (s) {
      if (Array.isArray(s.players) && s.finances) deps().contracts.ensure(s);
      s.schemaVersion = 15;
      return s;
    },
    // v15: contract history lived inside the contract store. It moves into
    // the single transaction log (same events, nothing invented), plus the
    // draft selections already in each player's career background.
    15: function (s) {
      deps().transactions.ensure(s);
      if (Array.isArray(s.players)) deps().transactions.addDraftHistory(s);
      if (s.contracts) deps().contracts.upgradeStore(s);
      s.schemaVersion = 16;
      return s;
    },
    // v16: no coaches. Every team gets a head coach (no playing or
    // executive history invented); retired players get an archive.
    16: function (s) {
      if (Array.isArray(s.players) && Array.isArray(s.teams)) deps().coaches.ensure(s);
      if (!Array.isArray(s.retiredPlayers)) s.retiredPlayers = [];
      s.schemaVersion = 17;
      return s;
    },
    // v17: no tendencies. Generated from each player's existing ratings,
    // mental attributes and personality (nothing else changes).
    17: function (s) {
      var T = deps().tendencies;
      T.addMissing(s.players, seedOf(s));
      T.addMissing(s.retiredPlayers, seedOf(s));
      (s.rosterHistory || []).forEach(function (h) { T.addMissing(h.players, seedOf(s)); });
      s.schemaVersion = 18;
      return s;
    },
    // v18: head coaches only. Adds assistants, coach contracts and a hiring
    // pool; existing head coaches and their attributes are kept.
    18: function (s) {
      if (s.coaches && Array.isArray(s.teams)) deps().staff.ensure(s);
      s.schemaVersion = 19;
      return s;
    },
    // v19: no schedule. The current season's schedule is generated once
    // (no results: games already recorded elsewhere are never invented here).
    19: function (s) {
      if (Array.isArray(s.teams) && s.league && s.league.rules && !s.schedule) {
        try { deps().schedule.ensure(s); } catch (e) { s.schedule = { version: 1, seasons: {}, error: e.message }; }
      }
      s.schemaVersion = 20;
      return s;
    },
    // v20: schedule rules added (defaults). Existing schedules are kept as
    // generated — never regenerated behind the player's back.
    20: function (s) {
      if (s.league && s.league.rules) Object.keys(DEFAULT_RULES).forEach(function (k) { if (s.league.rules[k] === undefined) s.league.rules[k] = DEFAULT_RULES[k]; });
      s.schemaVersion = 21;
      return s;
    },
    // 21 -> 22: game simulation (play-by-play log) and the preseason switch.
    // Existing dynasties keep the preseason they were created with.
    21: function (s) {
      if (s.league && s.league.rules) {
        var r = s.league.rules;
        if (r.enablePreseason === undefined) r.enablePreseason = Number(r.preseasonGames) > 0 ? 'on' : 'off';
        if (!(Number(r.preseasonGames) > 0)) r.preseasonGames = DEFAULT_RULES.preseasonGames;
        Object.keys(DEFAULT_RULES).forEach(function (k) { if (r[k] === undefined) r[k] = DEFAULT_RULES[k]; });
      }
      if (!s.gameLog) s.gameLog = { version: 1, games: {}, live: {} };
      s.schemaVersion = 22;
      return s;
    },
    // 22 -> 23: player condition — energy (full: the dynasty was resting) and
    // a persistent morale starting where the player's situation puts it.
    // Nothing else changes; existing condition records are kept.
    22: function (s) {
      if (Array.isArray(s.players) && Array.isArray(s.teams) && s.league && s.calendar) {
        deps().energy.ensure(s);
        try { deps().morale.ensureState(s); } catch (e) { /* morale fills in lazily on the next game */ }
      }
      s.schemaVersion = 23;
      return s;
    },
    // 23 -> 24: the Stats section's league database (scripts/league-stats.js),
    // filled from the save's career stats, game log and schedule
    23: function (s) {
      if (s.careerStats && s.calendar && Array.isArray(s.teams) && Array.isArray(s.players)) deps().leagueStats.backfill(s);
      s.schemaVersion = 24;
      return s;
    },
    // 24 -> 25: game length. A save with no (or no valid) quarter length plays the standard
    // 12-minute quarter; an explicitly chosen length is kept. Overtime becomes a rule (5 minutes,
    // what every earlier game used).
    24: function (s) {
      if (s.league && s.league.rules) {
        var r = s.league.rules;
        if (RULE_OPTIONS.quarterMinutes.indexOf(Number(r.quarterMinutes)) === -1) r.quarterMinutes = DEFAULT_RULES.quarterMinutes;
        else r.quarterMinutes = Number(r.quarterMinutes);
        if (RULE_OPTIONS.overtimeMinutes.indexOf(Number(r.overtimeMinutes)) === -1) r.overtimeMinutes = DEFAULT_RULES.overtimeMinutes;
      }
      s.schemaVersion = 25;
      return s;
    },
    // 25 -> 26: player Game Highs (scripts/game-highs.js), filled from the box scores the
    // save still keeps. Older league games whose box scores were pruned can't be recovered;
    // the profile says when a player's highs may be incomplete.
    25: function (s) {
      if (s.gameLog && s.gameLog.games) deps().gameHighs.backfill(s);
      s.schemaVersion = 26;
      return s;
    },
    // 26 -> 27: free agency (scripts/free-agency.js). An initial unsigned pool is generated
    // once into save.freeAgents; existing players, contracts and rosters are not touched.
    26: function (s) {
      if (Array.isArray(s.players) && s.contracts && s.transactions) deps().freeAgency.ensure(s);
      s.schemaVersion = 27;
      return s;
    },
    // 27 -> 28: free agents' desired roles (stored on p.fa.role); player.promise
    // (a role agreed at signing) is new and optional, so rostered players are untouched.
    27: function (s) {
      if (Array.isArray(s.players) && s.contracts && s.transactions) deps().freeAgency.ensure(s);
      s.schemaVersion = 28;
      return s;
    },
    // 28 -> 29: player agents (save.freeAgency.agents, player.agentId; a fixed fictional
    // list per dynasty, assigned once). Contract options were already in the contract data.
    28: function (s) {
      if (Array.isArray(s.players) && s.contracts && s.transactions) deps().freeAgency.ensure(s);
      s.schemaVersion = 29;
      return s;
    },
    // 29 -> 30: waivers (free agent p.fa.waivers = { clears, contractId, claims }) and
    // buyouts. New and optional: older saves have nobody on waivers.
    29: function (s) {
      s.schemaVersion = 30;
      return s;
    },
    // 30 -> 31: offer sheets (restricted free agent p.fa.sheet = { teamId, salary, years,
    // role, date, decides }). New and optional: older saves have no pending sheets.
    30: function (s) {
      s.schemaVersion = 31;
      return s;
    },
    // 31 -> 32: franchise finances (save.finances.teams: cash, fan hype, legacy, ticket price,
    // per-season ledgers; config.salaryFloorPct, config.tickets). Initialized from the market
    // and the current team; the current season is tracked from today (earlier games and
    // seasons are shown as not tracked, never invented). Contracts and results unchanged.
    31: function (s) {
      if (s.finances && s.finances.config && Array.isArray(s.teams) && s.calendar) {
        try { deps().franchiseFinance.ensure(s); } catch (e) { /* filled in lazily on the next game */ }
      }
      s.schemaVersion = 32;
      return s;
    },
    // 32 -> 33: season awards (save.awards: settings, per-season races, final results, events).
    // The current season's races start with the next completed game day; the preseason
    // expectation exists only if no regular-season game has been played yet. Earlier seasons
    // have no award history (nothing is reconstructed).
    32: function (s) {
      if (Array.isArray(s.teams) && s.calendar) {
        try { deps().awards.snapshotExpectation(s); } catch (e) { s.awards = undefined; }
      }
      s.schemaVersion = 33;
      return s;
    },
    // 33 -> 34: contract types (guarantees chosen at signing, 10-day and hardship 10-day
    // deals). Existing contracts are unchanged; the league rules gain the hardship
    // thresholds at their defaults. Guarantee dates already passed on active deals vest
    // the next time the date moves (HDContracts.vestGuarantees), as they always should have.
    33: function (s) {
      if (s.league && s.league.rules) {
        ['hardshipPlayers', 'hardshipGames', 'hardshipDays'].forEach(function (k) {
          if (!Number.isInteger(s.league.rules[k])) s.league.rules[k] = DEFAULT_RULES[k];
        });
      }
      s.schemaVersion = 34;
      return s;
    },
    // 34 → 35: archived rosters drop the players' live workload / energy log (never read for a past season)
    34: function (s) {
      (s.rosterHistory || []).forEach(function (h) { (h.players || []).forEach(function (p) { delete p.condition; }); });
      s.schemaVersion = 35;
      return s;
    },
    // 35 → 36: trades. The league rules gain the future-pick horizon (7 drafts); every team gets
    // its first- and second-round picks for those drafts; CPU general managers are named and the
    // user's trading block / untouchables start empty (scripts/trades.js). No trade is invented.
    35: function (s) {
      if (s.league && s.league.rules && !Number.isInteger(s.league.rules.tradePickYears)) s.league.rules.tradePickYears = DEFAULT_RULES.tradePickYears;
      if (Array.isArray(s.teams) && s.calendar) deps().trades.ensure(s);
      s.schemaVersion = 36;
      return s;
    },
    // 36 → 37: the draft. The class of the current season's draft is generated (new players, never
    // existing ones; scripts/draft.js). A save already past draft night marks that draft as not
    // held (its picks lapse, as they did before). Existing players and their draft records are untouched.
    36: function (s) {
      if (Array.isArray(s.teams) && s.teams.length && s.calendar) deps().draft.ensure(s);
      s.schemaVersion = 37;
      return s;
    },
    // 37 → 38: the GM Office (scripts/gm-office.js). save.gmOffice is created with the GM's
    // contract (from the dynasty's first season, four seasons), the auto direction and this
    // season's mandates. Owner approval is the owner's existing confidence, unchanged here.
    37: function (s) {
      if (Array.isArray(s.teams) && s.teams.length && s.calendar && s.userTeamId) deps().gmOffice.ensure(s);
      s.schemaVersion = 38;
      return s;
    },
    // 38 → 39: Power Rankings (scripts/power-rankings.js). save.powerRankings is created; a season
    // already under way gets its first official week now (no movement until the next one).
    38: function (s) {
      if (Array.isArray(s.teams) && s.teams.length && s.calendar && s.schedule) deps().powerRankings.ensure(s);
      else s.powerRankings = { version: 1, seasons: {} };
      s.schemaVersion = 39;
      return s;
    },
    // 39 → 40: League Trends. Each league-stats bucket gets ex { games, paint, fastBreak }, filled
    // from the box scores the game log still keeps (older league games no longer have theirs).
    39: function (s) {
      if (s.leagueStats && s.leagueStats.seasons) deps().leagueStats.backfillExtra(s);
      s.schemaVersion = 40;
      return s;
    },
    // 40 → 41: League Records (scripts/league-records.js). save.leagueRecords keeps the best single
    // games per stat; filled from the box scores the game log still keeps and, for older seasons,
    // from each player's per-season bests (HDGameHighs; those seasons are marked partial).
    40: function (s) {
      deps().leagueRecords.ensure(s);
      if (s.schedule && s.schedule.seasons) deps().leagueRecords.backfill(s);
      s.schemaVersion = 41;
      return s;
    },
    // 41 → 42: franchise single-game records (Team History). save.leagueRecords.teams keeps each
    // franchise's own best games (store version 2), filled from the same sources; seasons whose box
    // scores were already pruned go in teamsPartial. The league book is left as it was.
    41: function (s) {
      deps().leagueRecords.backfillTeams(s);
      s.schemaVersion = 42;
      return s;
    },
    // 42 → 43: team operations (scripts/team-ops.js): a Lead Scout and a Head Trainer for every
    // franchise (generated, staggered contracts), Standard budgets for the user's team, CPU budgets
    // from each owner's spending, and a pool of candidates. An undrafted class's Big Board is
    // re-ranked through the user's scouts (every prospect shows as NEW once).
    42: function (s) {
      deps().teamOps.ensure(s);
      var DR = deps().draft, y = s.draft && DR ? DR.yearRec(s) : null;
      if (y && y.board && !(y.selections || []).length && y.status !== 'complete') { y.board = null; DR.refreshBoard(s); }
      s.schemaVersion = 43;
      return s;
    },
    // 43 → 44: reputation (scripts/reputation.js): the user GM's standing with agents and CPU GMs,
    // everyone at the baseline (no past moves are scored).
    43: function (s) {
      deps().reputation.ensure(s);
      s.schemaVersion = 44;
      return s;
    },
    // 44 -> 45: league expansion (an empty store) and its league rules at their defaults
    44: function (s) {
      deps().expansion.ensure(s);
      if (s.league && s.league.rules) ['expansionProtect', 'expansionMaxLoss', 'expansionPicks', 'expansionPerYear', 'expansionOrder', 'expansionRookie'].forEach(function (k) {
        if (s.league.rules[k] == null) s.league.rules[k] = DEFAULT_RULES[k];
      });
      s.schemaVersion = 45;
      return s;
    },
    // 45 -> 46: the Watch List (an empty store; transactions before it are history, not alerts)
    45: function (s) {
      deps().watchlist.ensure(s);
      s.schemaVersion = 46;
      return s;
    },
    // 46 -> 47: pregame matchup snapshots (an empty store; games already played have none and say so)
    46: function (s) {
      deps().snapshots.ensure(s);
      s.schemaVersion = 47;
      return s;
    },
    // 47 -> 48: weekly and monthly honors. Tracking starts today: periods that ended earlier get no
    // winners (none are invented); Awards › Weekly & Monthly Honors can decide them on request.
    47: function (s) {
      deps().honors.ensure(s, { since: s.calendar && s.calendar.currentDate });
      s.schemaVersion = 48;
      return s;
    },
    // 48 -> 49: saved player comparisons (an empty list)
    48: function (s) {
      if (deps().compareSaved) deps().compareSaved.ensure(s);
      s.schemaVersion = 49;
      return s;
    },
    // 49 -> 50: rivalries. Rebuilt from the stored results (every final score, overtime and
    // series; kept box scores and comebacks; final award races; trades), seasons decaying
    // between them. Nothing a record doesn't support (old technicals, buzzer-beaters whose
    // play-by-play is gone) is reconstructed; tracking is complete from today on.
    49: function (s) {
      if (deps().rivalries) deps().rivalries.ensure(s, { backfill: true });
      s.schemaVersion = 50;
      return s;
    },
    // 50 -> 51: scheduling settings. Existing leagues keep the schedules they had: the standard
    // league (82 games, NBA format, 2 × 3 × 5) gets the explicit 16 / 36 quotas (the same exact
    // matrix), everyone else Automatic quotas (the weighted distribution as before). Opening night
    // October 21 (the Extended calendar opened a week earlier: October 15), the ending date
    // automatic. Scheduled changes and completed seasons are untouched.
    50: function (s) {
      var r = s.league && s.league.rules;
      if (r) {
        var std = Number(r.seasonGames) === 82 && (r.scheduleFormat || 'nba') === 'nba' && Array.isArray(s.teams) && (function () {
          var c = {};
          s.teams.forEach(function (t) { var x = c[t.conference] = c[t.conference] || {}; x[t.division] = (x[t.division] || 0) + 1; });
          var ks = Object.keys(c);
          return ks.length === 2 && ks.every(function (k) { var ds = Object.keys(c[k]); return ds.length === 3 && ds.every(function (d) { return d !== 'undefined' && d !== 'null' && c[k][d] === 5; }); });
        })();
        r.divisionGames = std ? 16 : 'auto';
        r.conferenceGames = std ? 36 : 'auto';
        r.openingDate = r.seasonCalendar === 'extended' ? '10-15' : '10-21';
        r.endDate = null;
        if (!(Number(r.preseasonGames) >= 1)) r.preseasonGames = DEFAULT_RULES.preseasonGames;
        // a preseason that wouldn't fit before opening night: opening moves to the first day that works
        var Sch = deps().schedule;
        if (Sch && Sch.analyze && Array.isArray(s.teams) && s.calendar) {
          for (var i = 0; i < 30; i++) {
            var errs = Sch.analyze(s.teams, r, s.calendar.seasonYear + 1).errors;
            if (!errs.some(function (e) { return e.key === 'openingDate'; })) break;
            var p = r.openingDate.split('-'), d = Number(p[1]) + 1, m = Number(p[0]);
            if (d > 31) { d = 1; m++; }
            r.openingDate = String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
          }
        }
      }
      s.schemaVersion = 51;
      return s;
    },
    // v51 -> v52: the season calendar service (scripts/season.js). Every season so far was a dual
    // calendar year season with the long-standing dates: each gets its permanent calendar entry.
    51: function (s) {
      if (s.league && s.calendar) {
        var cals = s.league.calendars = s.league.calendars || {};
        var from = Number.isInteger(s.calendar.startYear) ? s.calendar.startYear : s.calendar.seasonYear;
        for (var y = Math.min(from, s.calendar.seasonYear); y <= s.calendar.seasonYear; y++) if (!cals[y]) cals[y] = { format: 'dual', year: y };
      }
      s.schemaVersion = 52;
      return s;
    },
    // v52 -> v53: playoff format settings (scripts/playoff-format.js). The one-choice format and single
    // series length become rounds, a length per round, byes, play-in, conference split and reseeding —
    // the same postseason. Seasons already generated keep config.playoffFormat (HDPlayoffFormat.ofSeason).
    52: function (s) {
      var PF = deps().playoffFormat;
      function convert(r) {
        if (!r || r.playoffRounds !== undefined) return;
        if (r.playoffFormat === undefined && r.seriesLength === undefined) return;
        Object.assign(r, PF.fromLegacy(r.playoffFormat || 'sixteen', r.seriesLength));
        delete r.playoffFormat; delete r.seriesLength;
      }
      if (s.league && s.league.rules) convert(s.league.rules);
      if (s.league && s.league.pendingRules && s.league.pendingRules.values) {
        var pv = s.league.pendingRules.values, cur = s.league.rules || {};
        if (pv.playoffFormat !== undefined || pv.seriesLength !== undefined) {
          var legacy = PF.fromLegacy(pv.playoffFormat !== undefined ? pv.playoffFormat : (PF.legacyKey(cur) || 'sixteen'), pv.seriesLength !== undefined ? pv.seriesLength : PF.normalize(cur).series[0]);
          delete pv.playoffFormat; delete pv.seriesLength;
          Object.keys(legacy).forEach(function (k) { if (String(legacy[k]) !== String(cur[k])) pv[k] = legacy[k]; });
        }
      }
      s.schemaVersion = 53;
      return s;
    },
    // v53 -> v54: personnel generation settings (scripts/personnel.js). The player setting keeps its
    // meaning ('mixed' becomes custom 50%); coaches keep what the player setting used to give them
    // (men's league: men; women's: 65% women; mixed: 50%); owners take the default. Owners on record
    // get their catalog gender (data/owners.js); an ownership group has none (they). Nobody's existing
    // gender changes.
    53: function (s) {
      var r = s.league && s.league.rules;
      if (r && r.coachGender === undefined) {
        var old = r.playerGender || 'male';
        r.playerGender = old === 'mixed' ? 'custom' : old === 'female' ? 'female' : 'male';
        r.playerFemalePct = 50;
        r.coachGender = old === 'male' ? 'male' : 'custom';
        r.coachFemalePct = old === 'female' ? 65 : old === 'mixed' ? 50 : DEFAULT_RULES.coachFemalePct;
        r.ownerGender = DEFAULT_RULES.ownerGender;
        r.ownerFemalePct = DEFAULT_RULES.ownerFemalePct;
      }
      var cat = deps().owners;
      (s.owners || []).forEach(function (o) {
        if (o.gender !== undefined) return;
        var c = cat.OWNERS.filter(function (x) { return x.id === o.id; })[0];
        o.gender = c && c.name === o.name ? c.gender : null;
      });
      s.schemaVersion = 54;
      return s;
    },
    // v54 -> v55: Draft & Lottery settings (scripts/draft-rules.js). Every rule takes the default,
    // which is how the draft already worked (two rounds, a weighted four-pick lottery for the
    // non-playoff teams, about 1.5 prospects a pick, ages 19–23, the rookie scale, the Stepien rule).
    54: function (s) {
      var r = s.league && s.league.rules;
      if (r) DRAFT_RULES.forEach(function (k) { if (r[k] === undefined) r[k] = DEFAULT_RULES[k]; });
      s.schemaVersion = 55;
      return s;
    },
    // 55 -> 56: draft-pick protections (scripts/pick-protections.js). The new rule takes its default;
    // every existing pick stays unprotected (protection null), nothing else changes.
    55: function (s) {
      var r = s.league && s.league.rules;
      if (r && r.pickProtections === undefined) r.pickProtections = DEFAULT_RULES.pickProtections;
      var book = s.draftPicks && s.draftPicks.picks;
      if (book) Object.keys(book).forEach(function (id) { if (book[id] && typeof book[id].protection !== 'object') book[id].protection = null; });
      s.schemaVersion = 56;
      return s;
    },
    // 56 -> 57: draft-pick swaps (scripts/trades.js). The new rule takes its default; the pick book gets
    // an empty swap list. No existing pick changes.
    56: function (s) {
      var r = s.league && s.league.rules;
      if (r && r.pickSwaps === undefined) r.pickSwaps = DEFAULT_RULES.pickSwaps;
      if (s.draftPicks && typeof s.draftPicks === 'object' && (!s.draftPicks.swaps || typeof s.draftPicks.swaps !== 'object')) s.draftPicks.swaps = {};
      s.schemaVersion = 57;
      return s;
    },
    // 57 -> 58: rookie contract terms (the defaults are the contracts signed so far)
    57: function (s) {
      var r = s.league && s.league.rules;
      if (r) ['rookieYears', 'rookieOptionYears', 'laterRoundYears'].forEach(function (k) { if (r[k] === undefined) r[k] = DEFAULT_RULES[k]; });
      s.schemaVersion = 58;
      return s;
    },
    // 58 -> 59: Financial Rules. An existing dynasty gets the rules it was already playing with
    // (FIN.LEGACY: progressive tax, minimum 0.82% of the cap, maximum by experience); its cap and
    // threshold stay. The season's finance config records its tax method.
    58: function (s) {
      var r = s.league && s.league.rules;
      if (r) FIN.KEYS_59.forEach(function (k) { if (r[k] === undefined) r[k] = FIN.LEGACY[k]; });
      var c = s.finances && s.finances.config;
      if (c && c.taxMode === undefined) { c.taxMode = 'progressive'; c.taxRate = 1.5; }
      s.schemaVersion = 59;
      return s;
    },
    // 59 -> 60: Financial Rules, cap and payroll. An existing dynasty keeps a soft cap with both
    // exceptions, the luxury tax, 125% trade matching and budgets; its minimum payroll is the
    // salary floor it already had (90% of its cap), as a warning only (it never cost anything).
    59: function (s) {
      var r = s.league && s.league.rules, c = s.finances && s.finances.config;
      if (r) {
        FIN.KEYS_60.forEach(function (k) { if (r[k] === undefined && k !== 'minPayroll') r[k] = FIN.LEGACY[k]; });
        if (r.minPayroll === undefined) {
          var cap = c && typeof c.salaryCap === 'number' ? c.salaryCap : r.salaryCap, pct = c && typeof c.salaryFloorPct === 'number' ? c.salaryFloorPct : 0.9;
          r.minPayroll = Math.round(cap * pct);
        }
      }
      if (c && r) { var fc = FIN.financeConfig(r); ['taxEnabled', 'capType', 'minPayroll', 'minPayrollPenalty'].forEach(function (k) { if (c[k] === undefined) c[k] = fc[k]; }); }
      s.schemaVersion = 60;
      return s;
    },
    // 60 -> 61: minimum payroll switch (on: it keeps working as it did) and annual cap growth
    // (none: the cap stays as it was); the season in progress gets its financial rule record.
    // Earlier seasons keep only what their closed books recorded (cap, threshold, minimum).
    60: function (s) {
      var r = s.league && s.league.rules, c = s.finances && s.finances.config;
      if (r) FIN.KEYS_61.forEach(function (k) { if (r[k] === undefined) r[k] = FIN.LEGACY[k]; });
      if (c && c.minPayrollEnabled === undefined) c.minPayrollEnabled = true;
      if (r && s.calendar && Number.isInteger(s.calendar.seasonYear) && !(s.league.financeHistory && s.league.financeHistory[s.calendar.seasonYear])) recordFinanceSeason(s);
      s.schemaVersion = 61;
      return s;
    },
    // 61 -> 62: revenue sharing and luxury tax distribution, on for existing dynasties too (LEGACY =
    // the defaults: a balance fix, small markets couldn't afford a payroll near the cap); the
    // season in progress settles them when it closes. Its rule record gains the keys.
    61: function (s) {
      var r = s.league && s.league.rules, c = s.finances && s.finances.config;
      if (r) FIN.KEYS_62.forEach(function (k) { if (r[k] === undefined) r[k] = FIN.LEGACY[k]; });
      if (c && r) { var fc = FIN.financeConfig(r); if (c.revenueSharePct === undefined) c.revenueSharePct = fc.revenueSharePct; if (c.taxDistribution === undefined) c.taxDistribution = fc.taxDistribution; }
      var h = r && s.calendar && s.league.financeHistory && s.league.financeHistory[s.calendar.seasonYear];
      if (h && h.rules) FIN.KEYS_62.forEach(function (k) { if (h.rules[k] === undefined) h.rules[k] = r[k]; });
      s.schemaVersion = 62;
      return s;
    },
    // 76 -> 77: Scheduling Method (HDSchedule.methodOf): existing dynasties keep the conference-based scheduling
    // they were made with (exactly the same schedules); Custom's automatic quota adjustment starts on
    76: function (s) {
      var r = s.league && s.league.rules;
      if (r) { if (r.schedulingMethod === undefined) r.schedulingMethod = 'conference'; if (r.autoAdjustQuotas === undefined) r.autoAdjustQuotas = 'on'; }
      s.schemaVersion = 77;
      return s;
    },
    // 75 -> 76: defensive tracking (scripts/defense-actions.js tally, league-stats.js): version 24 games already
    // played gain their tallies from their replay snapshots where the game log still keeps one
    75: function (s) {
      if (s.leagueStats && s.leagueStats.seasons && s.gameLog && s.gameLog.games) deps().leagueStats.backfillDefense(s);
      s.schemaVersion = 76;
      return s;
    },
    // 74 -> 75: team shot defense (scripts/shot-quality.js, league-stats.js): version 23 games already played
    // gain their contest-level tallies from their replay snapshots where the game log still keeps one
    74: function (s) {
      if (s.leagueStats && s.leagueStats.seasons && s.gameLog && s.gameLog.games) deps().leagueStats.backfillShotDefense(s);
      s.schemaVersion = 75;
      return s;
    },
    // 73 -> 74: Play-by-Play Style (scripts/pbp-broadcast.js): Broadcast, switchable in Settings
    73: function (s) {
      if (!s.display) s.display = { pbpStyle: 'broadcast' };
      s.schemaVersion = 74;
      return s;
    },
    // 72 -> 73: league suspensions (scripts/suspensions.js): none yet
    72: function (s) {
      if (!s.suspensions) s.suspensions = { version: 1, items: [] };
      s.schemaVersion = 73;
      return s;
    },
    // 71 -> 72: Commissioner Mode (scripts/commissioner.js): off, with an empty activity log
    71: function (s) {
      if (!s.commissioner) s.commissioner = { version: 1, enabled: false, log: [], seq: 0 };
      s.schemaVersion = 72;
      return s;
    },
    // 70 -> 71: AI league activity (Settings › League Events): AI-to-AI trade frequency 1.00 (the pace the
    // league already had) and AI jersey retirements on (scripts/jerseys.js: considered from the next rollover).
    70: function (s) {
      var r = s.league && s.league.rules;
      if (r) ['aiTradeFrequency', 'aiJerseys'].forEach(function (k) { if (r[k] === undefined) r[k] = LIFE.DEFAULTS[k]; });
      s.schemaVersion = 71;
      return s;
    },
    // 69 -> 70: tragic death events (scripts/deaths.js) take their defaults: off, 0.02% a year when turned on,
    // active and retired players, coaches and owners eligible. Nothing happens until the user turns them on.
    69: function (s) {
      var r = s.league && s.league.rules;
      if (r) LIFE.DEATH_KEYS.forEach(function (k) { if (r[k] === undefined) r[k] = LIFE.DEFAULTS[k]; });
      s.schemaVersion = 70;
      return s;
    },
    // 68 -> 69: pregnancy and maternity leave (scripts/maternity.js) take their defaults (on, 1% a year, leave
    // 180–365 days, recovery 30–120, 100% pay, replacements and cap relief on). No event exists before this
    // version, and the first roll is for the day after the save is next played.
    68: function (s) {
      var r = s.league && s.league.rules;
      if (r) LIFE.MATERNITY_KEYS.forEach(function (k) { if (r[k] === undefined) r[k] = LIFE.DEFAULTS[k]; });
      s.schemaVersion = 69;
      return s;
    },
    // 67 -> 68: Player Life Events (scripts/life-rules.js) take their defaults (Sibling and Child Rate 2%), applied
    // only to players generated from now on. The in-league sibling pairs from scripts/player-career.js (relatives
    // with a playerId) become family links (scripts/family.js); fictional relatives stay in p.relatives.
    67: function (s) {
      var r = s.league && s.league.rules;
      if (r) LIFE.FAMILY_KEYS.forEach(function (k) { if (r[k] === undefined) r[k] = LIFE.DEFAULTS[k]; });
      if (deps().family) deps().family.migrateLegacy(s);   // once (family.done.legacy)
      s.schemaVersion = 68;
      return s;
    },
    // 66 -> 67: Simulation Tendencies (scripts/sim-tendencies.js) take their neutral defaults (pace 100, every
    // multiplier 1.00), which is the engine exactly as it played before; finished games keep their own snapshots.
    66: function (s) {
      var r = s.league && s.league.rules;
      if (r) TZM.KEYS.forEach(function (k) { if (r[k] === undefined) r[k] = TZM.DEFAULTS[k]; });
      s.schemaVersion = 67;
      return s;
    },
    // 65 -> 66: All-Star competition rules (scripts/all-star-rules.js CONTESTS) take their defaults: every
    // competition on with its usual field (4 dunkers, 8 shooters, 8 in the Skills Challenge), as they ran before.
    // Fields already invited and results already recorded keep their own shape (scripts/all-star.js reads both).
    65: function (s) {
      var r = s.league && s.league.rules;
      if (r) ASR.GAME_KEYS.forEach(function (k) { if (r[k] === undefined) r[k] = ASR.DEFAULTS[k]; });
      s.schemaVersion = 66;
      return s;
    },
    // 64 -> 65: All-Star selection and game rules (scripts/all-star-rules.js GAME_KEYS) take their defaults. Announced
    // rosters in the old shape (save.allStar.seasons[Y].rosters.east / .west, starters first) are rewritten into
    // the selection record (HDAllStar.upgradeRosters): the same players, teams and starters; nothing is re-picked.
    64: function (s) {
      var r = s.league && s.league.rules;
      if (r) ASR.GAME_KEYS.forEach(function (k) { if (r[k] === undefined) r[k] = ASR.DEFAULTS[k]; });
      var AS = deps().allStar, st = s.allStar && s.allStar.seasons;
      if (AS && st) Object.keys(st).forEach(function (Y) { if (st[Y] && st[Y].rosters) st[Y].rosters = AS.upgradeRosters(s, st[Y].rosters, Number(Y)); });
      s.schemaVersion = 65;
      return s;
    },
    // 63 -> 64: All-Star Weekend settings (scripts/all-star-rules.js). The new rules take their defaults,
    // except the break length: existing dynasties keep the week-long break they were made with (7 days).
    // The current season keeps its schedule; when its weekend is still ahead it gets a host city now.
    63: function (s) {
      var r = s.league && s.league.rules;
      if (r) ASR.NEW_KEYS.forEach(function (k) { if (r[k] === undefined) r[k] = ASR.LEGACY[k] !== undefined ? ASR.LEGACY[k] : ASR.DEFAULTS[k]; });
      var Y = s.calendar && s.calendar.seasonYear, cs = s.schedule && s.schedule.seasons && s.schedule.seasons[Y];
      var AS = deps().allStar, Sn = deps().season;
      if (r && cs && cs.calendar && cs.calendar.allStar && AS && Sn && s.calendar.currentDate && Sn.compareDates(s.calendar.currentDate, cs.calendar.allStar.start) < 0 &&
          !(s.allStar && s.allStar.seasons && s.allStar.seasons[Y] && s.allStar.seasons[Y].host)) {
        try { Sn.bind(s); AS.assignHost(s, Y); } catch (e) { void e; }
      }
      s.schemaVersion = 64;
      return s;
    },
    // 62 -> 63: randomized inflation draws from a normal distribution around an average (capGrowthAvg,
    // capGrowthSd) kept inside [min, max]. An existing random range keeps its mean ((min + max) / 2) and
    // its spread ((max − min) / √12); fixed growth and no growth are unchanged, and so is every season
    // already played (its cap, its rule record, its books). A scheduled range change gets the same.
    62: function (s) {
      var r = s.league && s.league.rules;
      function fill(o) { if (!o) return; var x = FIN.read(o); if (o.capGrowthAvg === undefined) o.capGrowthAvg = FIN.legacyAvg(x); if (o.capGrowthSd === undefined) o.capGrowthSd = FIN.legacySd(x); }
      fill(r);
      var p = s.league && s.league.pendingRules && s.league.pendingRules.values;
      if (p && r && (p.capGrowthMin !== undefined || p.capGrowthMax !== undefined)) {
        var x = FIN.read(Object.assign({}, r, p));
        if (p.capGrowthAvg === undefined) p.capGrowthAvg = FIN.legacyAvg(x);
        if (p.capGrowthSd === undefined) p.capGrowthSd = FIN.legacySd(x);
      }
      var h = r && s.calendar && s.league.financeHistory && s.league.financeHistory[s.calendar.seasonYear];
      if (h && h.rules) fill(h.rules);
      s.schemaVersion = 63;
      return s;
    }
  };

  function UnsupportedVersionError(version) {
    this.name = 'UnsupportedVersionError';
    this.version = version;
    this.message = version > SCHEMA_VERSION
      ? 'This save was made with a newer version of Hoops Dynasty (format ' + version + '). Update the game to open it.'
      : 'This save format (' + version + ') isn’t supported.';
  }
  UnsupportedVersionError.prototype = Object.create(Error.prototype);

  // Returns an upgraded deep copy, or throws UnsupportedVersionError.
  function migrate(save) {
    var s = clone(save);
    var version = s && s.schemaVersion;
    if (!Number.isInteger(version) || version < 1 || version > SCHEMA_VERSION) {
      throw new UnsupportedVersionError(version);
    }
    while (s.schemaVersion < SCHEMA_VERSION) {
      var step = MIGRATIONS[s.schemaVersion];
      if (!step) throw new UnsupportedVersionError(s.schemaVersion);
      s = step(s);
    }
    deps().season.bind(s);           // the loaded save's season calendars (scripts/season.js)
    return s;
  }

  /* --- Validation (current format) ----------------------------------------- */

  var HEX = /^#[0-9A-Fa-f]{6}$/;
  var ID = /^[A-Za-z0-9_-]{4,100}$/;

  function isText(v, max) { return typeof v === 'string' && v.trim().length > 0 && v.length <= max; }
  // player.agentId: optional (players added before agents existed get one on load)
  function validAgentRef(p) { return p.agentId === undefined || (typeof p.agentId === 'string' && p.agentId.length <= 20); }
  // Game years: positive, and within what the calendar can represent
  var MAX_YEAR = 275760;
  function isDate(v) { return typeof v === 'string' && v.length <= 40 && !isNaN(Date.parse(v)); }
  function isInt(v, min, max) { return Number.isInteger(v) && v >= min && v <= max; }

  // -> { valid, errors[] }. Expects the CURRENT schema (run migrate first).
  function validateDynasty(d) {
    var errors = [];
    function req(ok, msg) { if (!ok) errors.push(msg); }

    if (!d || typeof d !== 'object' || Array.isArray(d)) return { valid: false, errors: ['Not a dynasty object.'] };
    req(d.schemaVersion === SCHEMA_VERSION, 'Unexpected save format version.');
    req(typeof d.id === 'string' && ID.test(d.id), 'Missing or invalid dynasty ID.');
    req(isDate(d.createdAt), 'Missing creation date.');
    req(isDate(d.updatedAt), 'Missing last-updated date.');
    req(isDate(d.lastPlayedAt), 'Missing last-played date.');

    var league = d.league || {};
    req(isText(league.name, 80), 'Missing league name.');
    req(isInt(league.foundedYear, 1, MAX_YEAR), 'Missing league founding year.');
    req(Array.isArray(league.conferences) && league.conferences.length > 0, 'Missing conferences.');
    req(Array.isArray(league.teamIds), 'Missing league team list.');
    req(league.rules && validateRules(league.rules).valid, 'Missing or invalid league rules.');
    req(deps().news.isValid(d), 'Invalid league news.');
    req(deps().careerStats.isValid(d), 'Invalid career statistics.');
    req(deps().contracts.isValid(d), 'Invalid contract data.');
    req(deps().transactions.isValid(d), 'Invalid transaction history.');
    req(deps().coaches.isValid(d) && deps().staff.isValid(d), 'Invalid coaching staff.');
    req(deps().schedule.isValid(d), 'Invalid schedule.');
    req((d.players || []).every(function (p) { return deps().energy.isValid(p); }), 'Invalid player condition.');
    req(d.rotations === undefined || (d.rotations && typeof d.rotations === 'object' && Object.keys(d.rotations).every(function (id) { var r = d.rotations[id]; return r && r.minutes && r.units && r.positions; })), 'Invalid rotations.');
    req(d.leagueStats === undefined || (d.leagueStats && typeof d.leagueStats.seasons === 'object'), 'Invalid league statistics.');
    req(d.gameHighs === undefined || (d.gameHighs && typeof d.gameHighs.players === 'object' && typeof d.gameHighs.leagues === 'object'), 'Invalid game highs.');
    req(d.gameLog === undefined || (d.gameLog && typeof d.gameLog.games === 'object' && typeof d.gameLog.live === 'object'), 'Invalid game log.');
    req(d.retiredPlayers === undefined || (Array.isArray(d.retiredPlayers) && d.retiredPlayers.every(function (p) { return p && typeof p.id === 'string'; })), 'Invalid retired players.');
    req(!Array.isArray(d.players) || deps().morale.isValid(d), 'Invalid morale data.');
    req(d.freeAgents === undefined || (Array.isArray(d.freeAgents) && d.freeAgents.every(function (p) {
      // everything a rostered player needs, so a signing never makes the save invalid
      return p && typeof p.id === 'string' && ID.test(p.id) && p.teamId === null && isInt(p.overall, 0, 100) && isInt(p.age, 15, 50) && validPortrait(p.portrait) &&
        POSITIONS.indexOf(p.position) !== -1 && isInt(p.jerseyNumber, 0, 99) && isInt(p.experience, 0, 30) && SEASON.isValidDate(p.birthDate) &&
        validIdentity(p) && deps().playerAttributes.isValid(p.attributes) && p.draft && isInt(p.draft.year, 1, MAX_YEAR) &&
        (p.debut === null || (p.debut && SEASON.isValidDate(p.debut.date))) && Array.isArray(p.relatives) &&
        (!p.fa || !p.fa.role || (typeof p.fa.role.id === 'string' && isInt(p.fa.role.season, 1, MAX_YEAR))) && validAgentRef(p) &&
        (!p.fa || !p.fa.waivers || (SEASON.isValidDate(p.fa.waivers.clears) && typeof p.fa.waivers.contractId === 'string' &&
          Array.isArray(p.fa.waivers.claims) && p.fa.waivers.claims.every(function (t) { return typeof t === 'string'; }))) &&
        (!p.fa || !p.fa.sheet || (typeof p.fa.sheet.teamId === 'string' && p.fa.sheet.salary > 0 && Number.isInteger(p.fa.sheet.years) &&
          p.fa.sheet.years >= 1 && SEASON.isValidDate(p.fa.sheet.date) && SEASON.isValidDate(p.fa.sheet.decides) &&
          (p.fa.sheet.role === null || typeof p.fa.sheet.role === 'string'))) &&
        (p.tendencies === undefined || deps().tendencies.isValid(p.tendencies)) && deps().energy.isValid(p);
    })), 'Invalid free agents.');
    req(d.freeAgency === undefined || (d.freeAgency && typeof d.freeAgency === 'object' && typeof d.freeAgency.talks === 'object' &&
      (d.freeAgency.agents === undefined || (Array.isArray(d.freeAgency.agents) && d.freeAgency.agents.length <= 100 &&
        d.freeAgency.agents.every(function (a) { return a && isText(a.id, 20) && isText(a.name, 80); })))), 'Invalid free agency data.');
    if (league.pendingRules !== undefined) {
      var pr = league.pendingRules;
      req(pr && isInt(pr.seasonYear, 1, MAX_YEAR) && pr.values && typeof pr.values === 'object' &&
        Object.keys(pr.values).every(function (k) { return RULE_KEYS.indexOf(k) !== -1; }) &&
        league.rules && validateRules(Object.assign(clone(league.rules), pr.values)).valid, 'Invalid scheduled rule changes.');
    }

    var gm = d.gm || {};
    req(isText(gm.name, 80), 'Missing general manager name.');

    var cal = d.calendar || {};
    req(isInt(cal.startYear, 1, MAX_YEAR) && isInt(cal.seasonYear, 1, MAX_YEAR), 'Missing season year.');
    req(typeof cal.seasonLabel === 'string' && cal.seasonLabel.length <= 20, 'Missing season label.');
    req(Object.prototype.hasOwnProperty.call(PHASES, cal.phase), 'Unknown league phase.');

    req(SEASON.isValidDate(cal.currentDate), 'Missing in-game date.');
    req(d.onboarding && typeof d.onboarding.ownerIntroCompleted === 'boolean', 'Missing onboarding status.');

    var teams = Array.isArray(d.teams) ? d.teams : null;
    req(teams && teams.length >= 2 && teams.length <= 64, 'Missing or invalid team list.');
    if (teams) {
      var ids = {};
      var humans = 0;
      teams.forEach(function (t, i) {
        var where = 'Team ' + (i + 1);
        if (!t || typeof t !== 'object') { errors.push(where + ' is invalid.'); return; }
        req(typeof t.id === 'string' && ID.test(t.id) && !ids[t.id], where + ': missing or duplicate ID.');
        ids[t.id] = true;
        req(isText(t.fullName, 80) && isText(t.city, 60) && isText(t.name, 60), where + ': missing name.');
        req(typeof t.abbreviation === 'string' && /^[A-Z]{2,4}$/.test(t.abbreviation), where + ': invalid abbreviation.');
        req(deps().teams.isLogoRef(t.logo), where + ': invalid logo reference.');
        req(t.secondaryLogo === null || deps().teams.isLogoRef(t.secondaryLogo), where + ': invalid secondary logo.');
        req(t.division === null || (typeof t.division === 'string' && t.division.length <= 40), where + ': missing division.');   // null: no division
        req(isInt(t.population, 1, 100000000), where + ': invalid population.');
        req(t.arena && isText(t.arena.name, 60) && isInt(t.arena.capacity, 1, 200000), where + ': invalid arena.');
        req(t.colors && HEX.test(t.colors.primary) && HEX.test(t.colors.secondary) && HEX.test(t.colors.tertiary), where + ': invalid colors.');
        req(typeof t.conference === 'string' && t.conference.length <= 40, where + ': missing conference.');
        req(typeof t.overall === 'number' && t.overall >= 0 && t.overall <= 100, where + ': invalid overall rating.');
        req(t.control === 'human' || t.control === 'cpu', where + ': invalid control type.');
        if (t.control === 'human') humans++;
      });
      req(humans === 1, 'A dynasty must have exactly one human-controlled team.');
      req(typeof d.userTeamId === 'string' && ids[d.userTeamId], 'Selected franchise is missing from the league.');
      req(gm.teamId === d.userTeamId, 'General manager isn’t assigned to the selected franchise.');
      var human = teams.filter(function (t) { return t && t.control === 'human'; })[0];
      req(!human || human.id === d.userTeamId, 'Human-controlled team doesn’t match the selected franchise.');
    }

    if (teams && errors.length === 0) validateSystems(d, teams, req);

    // Collapse to unique messages, cap the list
    var unique = errors.filter(function (m, i) { return errors.indexOf(m) === i; }).slice(0, 8);
    return { valid: unique.length === 0, errors: unique };
  }

  var POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
  var PERSONALITY_IDS = ['championship-driven', 'patient-builder', 'business-oriented', 'balanced', 'demanding'];

  function validObjectives(list) {
    return Array.isArray(list) && list.length <= 12 && list.every(function (x) {
      return x && typeof x.id === 'string' && x.id.length <= 60 && isText(x.text, 240);
    });
  }

  function validPortrait(p) {
    return !!p && ['skin', 'hair', 'hairColor', 'attire'].every(function (k) { return isInt(p[k], 0, 31); });
  }

  var PATHWAY_TYPES = ['ncaa', 'domestic-club', 'foreign-club', 'academy', 'pro-development', 'prep'];
  function validIdentity(p) {
    var Nat = deps().nationalities;
    var pw = p.pathway;
    return Nat.isValidCode(p.nationality) &&
      (p.secondaryNationality === null || (Nat.isValidCode(p.secondaryNationality) && p.secondaryNationality !== p.nationality)) &&
      Nat.isValidCode(p.birthCountry) && isText(p.birthCity, 80) && (p.birthRegion == null || isText(p.birthRegion, 60)) &&
      (p.nameOrder === 'given-first' || p.nameOrder === 'surname-first') &&
      (p.nameOrigin === null || (typeof p.nameOrigin === 'string' && p.nameOrigin.length <= 40)) &&
      (p.suffix == null || isText(p.suffix, 8)) &&
      !!pw && PATHWAY_TYPES.indexOf(pw.type) !== -1 && isInt(pw.entryAge, 15, 40) &&
      ((pw.type === 'ncaa') === (typeof p.college === 'string')) &&
      (pw.country == null || Nat.isValidCode(pw.country));
  }

  // Owners, players, lineups, standings, stats, finances.
  function validateSystems(d, teams, req) {
    var teamIds = {};
    teams.forEach(function (t) { teamIds[t.id] = true; });

    var owners = Array.isArray(d.owners) ? d.owners : null;
    req(owners && owners.length === teams.length, 'Missing ownership data.');
    if (owners) {
      var ownerTeams = {};
      owners.forEach(function (o) {
        var ok = o && typeof o.id === 'string' && ID.test(o.id) && teamIds[o.teamId] && !ownerTeams[o.teamId] &&
          isText(o.name, 80) && isText(o.title, 60) && PERSONALITY_IDS.indexOf(o.personality) !== -1 &&
          o.traits && isInt(o.traits.ambition, 0, 100) && isInt(o.traits.patience, 0, 100) && isInt(o.traits.spending, 0, 100) &&
          isInt(o.confidence, 0, 100) && validPortrait(o.portrait) && o.expectations &&
          validObjectives(o.expectations.season) && validObjectives(o.expectations.financial) && validObjectives(o.expectations.longTerm) &&
          (o.welcomeMessage === null || isText(o.welcomeMessage, 2000)) &&
          (o.gender === undefined || o.gender === null || o.gender === 'M' || o.gender === 'F');
        req(ok, 'Invalid ownership record.');
        if (o) ownerTeams[o.teamId] = true;
      });
    }

    var players = Array.isArray(d.players) ? d.players : null;
    req(players && players.length >= teams.length * 5 && players.length <= 5000, 'Missing or invalid rosters.');
    var byTeam = {};
    if (players) {
      var seen = {};
      players.forEach(function (p) {
        var ok = p && typeof p.id === 'string' && ID.test(p.id) && !seen[p.id] && teamIds[p.teamId] &&
          isText(p.firstName, 40) && isText(p.lastName, 40) && POSITIONS.indexOf(p.position) !== -1 &&
          isInt(p.age, 15, 50) && isInt(p.overall, 0, 100) && isInt(p.jerseyNumber, 0, 99) && validPortrait(p.portrait);
        req(ok, 'Invalid player record.');
        req(p && isInt(p.weightLb, 120, 400) && SEASON.isValidDate(p.birthDate) &&
          isInt(p.experience, 0, 30) && (p.college === null || isText(p.college, 80)), 'Invalid player biography.');
        req(p && validIdentity(p), 'Invalid player identity.');
        req(p && deps().playerAttributes.isValid(p.attributes), 'Invalid player attributes.');
        req(p && (p.gender === undefined || p.gender === 'M' || p.gender === 'F'), 'Invalid player gender.');
        req(p && (p.tendencies === undefined || deps().tendencies.isValid(p.tendencies)), 'Invalid player tendencies.');
        req(p && (p.mental === undefined || deps().mental.isValidMental(p.mental)) && (p.traits === undefined || deps().mental.isValidTraits(p.traits)), 'Invalid mental attributes or personality stats.');
        req(p && (p.archetype === undefined || (typeof p.archetype === 'string' && p.archetype.length <= 40)) &&
          (p.archetypeSecondary == null || (typeof p.archetypeSecondary === 'string' && p.archetypeSecondary.length <= 40)), 'Invalid player archetype.');
        var dr = p && p.draft;
        req(dr && isInt(dr.year, 1, MAX_YEAR) && (dr.undrafted === true ||
          (isInt(dr.round, 1, 10) && isInt(dr.pick, 1, 60) && isInt(dr.overall, 1, 600) && isText(dr.teamName, 80))), 'Invalid draft record.');
        req(p && (p.debut === null || (p.debut && SEASON.isValidDate(p.debut.date) && isText(p.debut.teamName, 80) && isText(p.debut.opponentName, 80))), 'Invalid debut record.');
        req(p && validAgentRef(p), 'Invalid player agent.');
        req(p && (p.promise === undefined || (p.promise && typeof p.promise.role === 'string' && p.promise.teamId === p.teamId &&
          isInt(p.promise.until, 1, MAX_YEAR) && SEASON.isValidDate(p.promise.date))), 'Invalid role promise.');
        req(p && Array.isArray(p.relatives) && p.relatives.length <= 10 && p.relatives.every(function (r) {
          return r && isText(r.relation, 30) && isText(r.name, 80) && (r.playerId == null || typeof r.playerId === 'string');
        }), 'Invalid relatives.');
        if (!p) return;
        seen[p.id] = true;
        (byTeam[p.teamId] = byTeam[p.teamId] || []).push(p);
      });
    }

    var lineups = d.lineups && typeof d.lineups === 'object' ? d.lineups : null;
    req(lineups, 'Missing starting lineups.');
    if (lineups && players) {
      teams.forEach(function (t) {
        var lu = lineups[t.id];
        var roster = byTeam[t.id] || [];
        var ids = lu ? POSITIONS.map(function (pos) { return lu[pos]; }) : [];
        var onTeam = {};
        roster.forEach(function (p) { onTeam[p.id] = true; });
        // an expansion franchise has no lineup until its expansion draft gives it five players
        if (roster.length < 5 && lu && !Object.keys(lu).length) return;
        req(lu && ids.every(function (id) { return onTeam[id]; }) && new Set(ids).size === 5, 'Invalid starting lineup for ' + t.fullName + '.');
      });
    }

    var standings = d.standings && typeof d.standings === 'object' ? d.standings : null;
    req(standings && teams.every(function (t) {
      var s = standings[t.id];
      return s && isInt(s.wins, 0, 200) && isInt(s.losses, 0, 200);
    }), 'Missing or invalid standings.');

    req(Array.isArray(d.rosterHistory) && d.rosterHistory.every(function (h) {
      return h && isInt(h.seasonYear, 1, MAX_YEAR) && Array.isArray(h.players) && h.lineups && typeof h.lineups === 'object';
    }), 'Invalid roster history.');
    req(d.stats && d.stats.season && typeof d.stats.season.teams === 'object' && typeof d.stats.season.players === 'object', 'Missing statistics.');
    req(d.finances && d.finances.config && typeof d.finances.config.salaryCap === 'number' && d.finances.config.salaryCap > 0 &&
      typeof d.finances.config.luxuryTax === 'number' && d.finances.config.luxuryTax > 0, 'Missing financial configuration.');
    req(!d.finances || !d.finances.teams || Object.keys(d.finances.teams).every(function (id) { return deps().franchiseFinance.isValidTeam(d.finances.teams[id]); }),
      'Invalid franchise finances.');
    req(deps().awards.isValid(d), 'Invalid award records.');
    req(deps().trades.isValid(d), 'Invalid trade data.');
    req(deps().draft.isValid(d), 'Invalid draft data.');
    req(deps().gmOffice.isValid(d), 'Invalid GM Office data.');
    req(deps().powerRankings.isValid(d), 'Invalid Power Rankings data.');
    req(d.leagueRecords === undefined || deps().leagueRecords.isValid(d.leagueRecords), 'Invalid league records.');
    req(d.teamOps === undefined || deps().teamOps.isValid(d.teamOps), 'Invalid team operations data.');
    req(d.reputation === undefined || deps().reputation.isValid(d.reputation), 'Invalid reputation data.');
    req(!deps().development || deps().development.isValid(d.development), 'Invalid development data.');
    req(!deps().retirement || deps().retirement.isValid(d.retirement), 'Invalid retirement data.');
    req(!deps().hallOfFame || deps().hallOfFame.isValid(d.hallOfFame), 'Invalid Hall of Fame data.');
    req(!deps().family || deps().family.isValid(d.family), 'Invalid family data.');
    req(!deps().maternity || deps().maternity.isValid(d.maternity), 'Invalid maternity data.');
    req(!deps().deaths || deps().deaths.isValid(d.deaths), 'Invalid death event data.');
    req(!deps().jerseys || deps().jerseys.isValid(d.jerseys), 'Invalid retired jersey data.');
    req(!deps().commissioner || deps().commissioner.isValid(d.commissioner), 'Invalid Commissioner Mode data.');
    req(!deps().suspensions || deps().suspensions.isValid(d.suspensions), 'Invalid suspension data.');
    req(d.display === undefined || (d.display && (d.display.pbpStyle === 'broadcast' || d.display.pbpStyle === 'standard')), 'Invalid display settings.');
    req(d.expansion === undefined || deps().expansion.isValid(d.expansion), 'Invalid expansion data.');
    req(d.watchlist === undefined || deps().watchlist.isValid(d.watchlist), 'Invalid watch list.');
    req(d.pregameSnapshots === undefined || deps().snapshots.isValid(d.pregameSnapshots), 'Invalid pregame snapshots.');
    req(d.honors === undefined || deps().honors.isValid(d.honors), 'Invalid weekly and monthly honors.');
    req(!deps().compareSaved || deps().compareSaved.isValid(d.playerCompare), 'Invalid saved player comparisons.');
    req(d.rivalries === undefined || !deps().rivalries || deps().rivalries.isValid(d.rivalries), 'Invalid rivalries.');
  }

  /* --- Summaries ------------------------------------------------------------ */

  function userOwner(d) {
    var list = d.owners || [];
    for (var i = 0; i < list.length; i++) if (list[i].teamId === d.userTeamId) return list[i];
    return null;
  }

  function teamRoster(d, teamId) {
    return (d.players || []).filter(function (p) { return p.teamId === teamId; });
  }

  /* --- Roster seasons ------------------------------------------------------ */

  // Seasons with roster data, newest first: the current season plus any
  // archived end-of-season snapshots.
  function rosterSeasons(d) {
    var list = [{ seasonYear: d.calendar.seasonYear, seasonLabel: d.calendar.seasonLabel, current: true }];
    (d.rosterHistory || []).forEach(function (h) {
      if (h.seasonYear !== d.calendar.seasonYear) list.push({ seasonYear: h.seasonYear, seasonLabel: h.seasonLabel || seasonLabel(h.seasonYear), current: false });
    });
    return list.sort(function (a, b) { return b.seasonYear - a.seasonYear; });
  }

  // -> { players[], lineup, current } for a team in a given season
  function rosterFor(d, teamId, seasonYear) {
    if (seasonYear == null || seasonYear === d.calendar.seasonYear) {
      return { players: teamRoster(d, teamId), lineup: (d.lineups || {})[teamId] || {}, current: true };
    }
    var snap = (d.rosterHistory || []).filter(function (h) { return h.seasonYear === seasonYear; })[0];
    if (!snap) return { players: [], lineup: {}, current: false };
    return {
      players: snap.players.filter(function (p) { return p.teamId === teamId; }),
      lineup: snap.lineups[teamId] || {},
      current: false
    };
  }

  // Snapshot every roster as it stands (call at season rollover, before
  // ages / contracts / transactions move on). Replaces an existing snapshot
  // for the same season.
  function archiveRosters(d, now) {
    var snap = {
      seasonYear: d.calendar.seasonYear,
      seasonLabel: d.calendar.seasonLabel,
      archivedAt: (now || new Date()).toISOString(),
      // this summer's draftees join next season's roster, not this one's
      players: clone((d.players || []).filter(function (p) { return !(p.draft && !p.draft.undrafted && p.draft.year > d.calendar.seasonYear); })),
      lineups: clone(d.lineups),
      coaches: d.coaches ? clone(d.coaches.byTeam) : null
    };
    snap.players.forEach(function (p) { delete p.condition; });   // the live workload / energy log means nothing for a past season
    d.rosterHistory = (d.rosterHistory || []).filter(function (h) { return h.seasonYear !== snap.seasonYear; }).concat([snap]);
    return d;
  }

  /* --- Completed seasons: stored apart, shared between working copies --------------------
     A completed season's archived rosters (rosterHistory), league statistics
     (leagueStats.seasons[Y]) and schedule (schedule.seasons[Y]) never change after the
     rollover. The save manager stores them as separate records written once (splitArchive /
     joinArchive), and editableCopy() deep-copies only the live part of a save, sharing those
     seasons by reference, so saving and editing cost the same in season 10 as in season 1.
     Code must never write to a completed season's records. */
  function coldYear(d, y) { return d.calendar && Number(y) < d.calendar.seasonYear; }
  function coldParts(d) {
    var parts = [];
    (d.rosterHistory || []).forEach(function (h) { if (coldYear(d, h.seasonYear)) parts.push({ key: 'rh:' + h.seasonYear, data: h }); });
    [['ls', d.leagueStats], ['sc', d.schedule]].forEach(function (x) {
      var seasons = x[1] && x[1].seasons;
      if (seasons) Object.keys(seasons).forEach(function (y) { if (coldYear(d, y)) parts.push({ key: x[0] + ':' + y, data: seasons[y] }); });
    });
    return parts;
  }
  // The save without its completed seasons (a shallow shell: shares everything else)
  function hotShell(d) {
    var sh = Object.assign({}, d);
    if (Array.isArray(d.rosterHistory)) sh.rosterHistory = d.rosterHistory.filter(function (h) { return !coldYear(d, h.seasonYear); });
    ['leagueStats', 'schedule'].forEach(function (k) {
      if (!d[k] || !d[k].seasons) return;
      var seasons = {};
      Object.keys(d[k].seasons).forEach(function (y) { if (!coldYear(d, y)) seasons[y] = d[k].seasons[y]; });
      sh[k] = Object.assign({}, d[k], { seasons: seasons });
    });
    return sh;
  }
  /** -> { hot, parts: [{ key: 'rh:2025' | 'ls:2025' | 'sc:2025', data }] } (hot.coldParts lists the keys) */
  function splitArchive(d) {
    var parts = coldParts(d), hot = hotShell(d);
    hot.coldParts = parts.map(function (x) { return x.key; });
    return { hot: hot, parts: parts };
  }
  /** The full save from splitArchive's pieces (parts: { key: data }) */
  function joinArchive(hot, parts) {
    var d = Object.assign({}, hot), keys = d.coldParts || [];
    delete d.coldParts;
    if (!keys.length) return d;
    var rh = [];
    keys.forEach(function (k) {
      var data = parts[k], kind = k.slice(0, 2), y = k.slice(3);
      if (data == null) throw new Error('Missing archived season data (' + k + ')');
      if (kind === 'rh') rh.push(data);
      else {
        var key = kind === 'ls' ? 'leagueStats' : 'schedule';
        d[key] = Object.assign({}, d[key]);
        var seasons = {};
        seasons[y] = data;
        d[key].seasons = Object.assign(seasons, d[key].seasons);
      }
    });
    d.rosterHistory = rh.concat(d.rosterHistory || []).sort(function (a, b) { return a.seasonYear - b.seasonYear; });
    ['leagueStats', 'schedule'].forEach(function (k) {     // seasons in year order, as stored
      if (!d[k] || !d[k].seasons) return;
      var sorted = {};
      Object.keys(d[k].seasons).sort(function (a, b) { return a - b; }).forEach(function (y) { sorted[y] = d[k].seasons[y]; });
      d[k].seasons = sorted;
    });
    return d;
  }
  /** A deep copy to edit / simulate on: the live part is copied, completed seasons are shared. */
  function editableCopy(d) {
    if (!d || !d.calendar) return clone(d);
    var out = clone(hotShell(d));
    if (Array.isArray(d.rosterHistory)) {
      var hot = out.rosterHistory, j = 0;
      out.rosterHistory = d.rosterHistory.map(function (h) { return coldYear(d, h.seasonYear) ? h : hot[j++]; });
    }
    ['leagueStats', 'schedule'].forEach(function (k) {
      if (!d[k] || !d[k].seasons) return;
      var seasons = {};
      Object.keys(d[k].seasons).forEach(function (y) { seasons[y] = coldYear(d, y) ? d[k].seasons[y] : out[k].seasons[y]; });
      out[k].seasons = seasons;
    });
    return out;
  }

  function userTeam(d) {
    for (var i = 0; i < d.teams.length; i++) if (d.teams[i].id === d.userTeamId) return d.teams[i];
    return null;
  }

  // Small, card-sized view of a dynasty (stored alongside the full save so
  // lists never have to load every full dynasty).
  function summarize(d) {
    var team = userTeam(d) || {};
    return {
      id: d.id,
      schemaVersion: d.schemaVersion,
      teamId: team.id,
      fullName: team.fullName,
      abbreviation: team.abbreviation,
      logo: team.logo,
      colors: team.colors,
      overall: team.overall,
      leagueName: d.league.name,
      gmName: d.gm.name,
      seasonYear: d.calendar.seasonYear,
      seasonLabel: d.calendar.seasonLabel,
      phase: d.calendar.phase,
      record: d.standings && d.standings[d.userTeamId]
        ? { wins: d.standings[d.userTeamId].wins, losses: d.standings[d.userTeamId].losses }
        : { wins: 0, losses: 0 },
      ownerIntroCompleted: !!(d.onboarding && d.onboarding.ownerIntroCompleted),
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      lastPlayedAt: d.lastPlayedAt
    };
  }

  /* --- Export / import file format ----------------------------------------- */

  function slug(text) {
    return String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  // hoops-dynasty-atlanta-phoenix-2026-27.json
  function exportFilename(d) {
    var team = userTeam(d);
    return 'hoops-dynasty-' + slug(team ? team.fullName : 'dynasty') + '-' + slug(d.calendar.seasonLabel) + '.json';
  }

  // The complete dynasty, wrapped with a format marker. Every key of the
  // save (including ones added by future systems) is included as-is.
  function exportPayload(d, now) {
    return {
      format: EXPORT_FORMAT,
      formatVersion: d.schemaVersion,
      exportedAt: (now || new Date()).toISOString(),
      dynasty: clone(d)
    };
  }

  function ImportError(message, details) {
    this.name = 'ImportError';
    this.message = message;
    this.details = details || [];
  }
  ImportError.prototype = Object.create(Error.prototype);

  /**
   * Parse and verify an exported dynasty file. Never evaluates the content:
   * JSON.parse only, then structural validation.
   * @returns {object} the dynasty, migrated to the current format
   * @throws  {ImportError}
   */
  function parseExport(text) {
    if (typeof text !== 'string' || !text.trim()) throw new ImportError('The file is empty.');
    var data;
    try {
      data = JSON.parse(text.replace(/^﻿/, ''));
    } catch (err) {
      throw new ImportError('This file isn’t valid JSON. It may be damaged or not a Hoops Dynasty save.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new ImportError('This file isn’t a Hoops Dynasty save.');
    }

    var dynasty;
    if (data.format === EXPORT_FORMAT) {
      dynasty = data.dynasty;
      if (!dynasty || typeof dynasty !== 'object') throw new ImportError('The save file is missing its dynasty data.');
      if (data.formatVersion !== dynasty.schemaVersion) throw new ImportError('The save file’s version information is inconsistent.');
    } else if (data.schemaVersion != null && Array.isArray(data.teams)) {
      dynasty = data;   // a raw save (e.g. copied from storage by hand)
    } else {
      throw new ImportError('This file isn’t a Hoops Dynasty save.');
    }

    var migrated;
    try {
      migrated = migrate(dynasty);
    } catch (err) {
      throw new ImportError(err instanceof UnsupportedVersionError ? err.message : 'This save couldn’t be upgraded to the current format.');
    }

    var check = validateDynasty(migrated);
    if (!check.valid) throw new ImportError('This save is incomplete or damaged and can’t be imported.', check.errors);
    return migrated;
  }

  return {
    SCHEMA_VERSION: SCHEMA_VERSION,
    EXPORT_FORMAT: EXPORT_FORMAT,
    LEAGUE_RULES: LEAGUE_RULES,
    PHASES: PHASES,
    seasonLabel: seasonLabel,
    phaseLabel: phaseLabel,
    cleanName: cleanName,
    parseYear: parseYear,
    validateYear: validateYear,
    makeId: makeId,
    // News moves with a save stored under a new id (scripts/news.js)
    rebindNews: function (save) { deps().transactions.rebind(save); return deps().news.rebind(save); },
    recordGame: recordGame,
    advanceDate: advanceDate,
    completeTrade: completeTrade,
    retirePlayer: retirePlayer,
    validateSetup: validateSetup,
    RULE_OPTIONS: RULE_OPTIONS, divisionsFor: divisionsFor,
    RULE_KEYS: RULE_KEYS,
    RULE_TIMING: RULE_TIMING,
    RULE_LABELS: RULE_LABELS,
    seasonInProgress: seasonInProgress,
    ruleLocked: ruleLocked,
    nextSeasonRules: nextSeasonRules,
    ruleValueLabel: ruleValueLabel,
    changeRules: changeRules, pendingGroups: pendingGroups, applyPendingNow: applyPendingNow,
    cancelPendingRule: cancelPendingRule,
    applyPendingRules: applyPendingRules, applyCapGrowth: applyCapGrowth, recordFinanceSeason: recordFinanceSeason,
    DEFAULT_RULES: DEFAULT_RULES,
    validateRules: validateRules,
    rulesSummary: rulesSummary,
    playoffSummaryText: playoffSummaryText,
    playoffTeamsPerConference: playoffTeamsPerConference,
    playoffProblem: playoffProblem,
    gameLength: gameLength,
    teamOverall: teamOverall,
    editableTeams: editableTeams,
    teamEditLocks: teamEditLocks,
    updateTeam: updateTeam,
    createDynasty: createDynasty,
    addTeam: addTeam,
    migrate: migrate,
    validateDynasty: validateDynasty,
    userTeam: userTeam,
    userOwner: userOwner,
    teamRoster: teamRoster,
    rosterSeasons: rosterSeasons,
    rosterFor: rosterFor,
    archiveRosters: archiveRosters,
    splitArchive: splitArchive,
    joinArchive: joinArchive,
    editableCopy: editableCopy, successorOwner: successorOwner, ownerExpectations: ownerExpectations, PERSONALITY_IDS: PERSONALITY_IDS,
    defaultDate: defaultDate,
    nextSeasonCalendar: nextSeasonCalendar,
    summarize: summarize,
    exportFilename: exportFilename,
    exportPayload: exportPayload,
    parseExport: parseExport,
    ImportError: ImportError,
    UnsupportedVersionError: UnsupportedVersionError
  };
});
