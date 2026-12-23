/* ==========================================================================
   HOOPS DYNASTY — season & calendar utility (single source of truth)

   Conventions
   - A season is identified internally by its START year:
       seasonYear 2025  ->  the 2025–26 season (Oct 2025 – Jun 2026)
     calendar.seasonYear in every save uses this convention.
   - Players choose an INAUGURAL SEASON YEAR, the year the season ENDS:
       2026 -> 2025–26 season, preseason begins October 2025.
   - Label = full start year + "–" + last two digits of the end year
       (1939 -> "1939–40", 2499 -> "2499–00", 9999 -> "9999–00").

   Game dates are strings "YYYY-MM-DD" (year zero-padded to 4 digits; years
   of 10000+ written in full, e.g. "10000-10-01"). They are built, parsed,
   compared and formatted ONLY here — never with Date.parse(), which can't
   read years above 9999, and never with Date.UTC(), which turns years
   0–99 into 1900–1999.

   Calendar formats (the central season calendar service)
   - Every season has a permanent ID (seasonYear, consecutive integers) and a
     calendar entry { format, year }: 'dual' (NBA-style, opens in `year` and
     ends the next year: label "2025–26") or 'single' (WNBA-style, regular
     season and postseason inside `year`: label "2026"). Defaults: dual
     year = ID, single year = ID + 1, so an inaugural year of 2026 (the year
     the first season ends) is ID 2025 = "2025–26" or "2026" either way.
   - Entries are stored per save (save.league.calendars, written when a season
     begins) and never rewritten, so history keeps its labels and dates when
     the format changes later. bind(save) makes a save's entries the ones
     label(), phaseStartDate(), dates() and seasonOfDate() read (the active
     save; HDDynasty / HDGameSim / HDSchedule bind at their entry points).
     Unknown IDs extrapolate from the nearest entry (none bound: dual, year = ID).
   - dates(Y) is every season-relative date the game uses (phases, ages,
     contract dates, lottery, draft, options, free agency, Hall of Fame,
     paydays, the All-Star month). Dual dates are the long-standing ones.
   - infoAfter(prev, Y, format): a format change never overlaps seasons: the
     next season's year moves forward until its preseason starts after the
     previous season's free agency opens (single → dual skips a calendar year;
     season IDs stay consecutive, so contract years stay consistent).

   Technical limits (the only ones enforced)
   - MIN_INAUGURAL_YEAR 42: generated rosters include players up to 39
     years old (data/rating-config.js AGE.MAX) and the calendar has no
     year 0, so every birth year stays at 1 AD or later.
   - MAX_INAUGURAL_YEAR 275000: JavaScript dates (used to name weekdays and
     months) end in September 275760; this leaves room for centuries of
     seasons after the inaugural one.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDSeason = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MIN_INAUGURAL_YEAR = 42;   // AGE.MAX (39) + 3: see above
  var MAX_INAUGURAL_YEAR = 275000;

  // Season-relative dates per calendar format: [year offset from the calendar entry's year, month, day]
  // ('nth' entries: [offset, month, weekday (0 = Sunday), n (−1 = last)])
  var CALENDARS = {
    dual: {
      label: 'Dual calendar year', example: '2025–26',
      preseason: [0, 10, 1], 'regular-season': [0, 10, 21], playoffs: [1, 4, 18], offseason: [1, 7, 1],
      ageDay: [0, 10, 1],           // ages are measured on opening day of the preseason
      statAge: [1, 2, 1],           // a season's age in stat tables (February 1)
      windowStart: [0, 7, 1], windowEnd: [1, 7, 1],   // the season's "year": July 1 to July 1
      guarantee: [1, 1, 10], tenDay: [1, 1, 5],
      lottery: { nth: [1, 5, 1, 2] }, draft: { nth: [1, 6, 4, -1] },
      options: [1, 6, 29], freeAgency: [1, 6, 30], rookieSigned: [1, 7, 8], optionDecideAhead: [0, 10, 31],
      midseason: [1, 2, 1], hofCeremony: [1, 9, 8], hofFinals: [1, 6, 30],
      allStarMonth: [1, 2], opening: '10-21', targetEnd: '04-15', tradeDeadline: '02-05',
      paydays: [[0, 11], [0, 12], [1, 1], [1, 2], [1, 3], [1, 4]],
      lastDay: [1, 6, 30]           // the postseason must be over by free agency
    },
    single: {
      label: 'Single calendar year', example: '2026',
      preseason: [0, 4, 15], 'regular-season': [0, 5, 15], playoffs: [0, 9, 18], offseason: [0, 12, 1],
      ageDay: [0, 4, 15], statAge: [0, 7, 1],
      windowStart: [-1, 12, 1], windowEnd: [0, 12, 1],
      guarantee: [0, 7, 10], tenDay: [0, 7, 5],
      lottery: { nth: [0, 10, 1, 2] }, draft: { nth: [0, 11, 4, -1] },
      options: [0, 11, 29], freeAgency: [0, 11, 30], rookieSigned: [0, 12, 8], optionDecideAhead: [0, 5, 31],
      midseason: [0, 7, 15], hofCeremony: [0, 12, 15], hofFinals: [0, 11, 30],
      allStarMonth: [0, 7], opening: '05-15', targetEnd: '09-15', tradeDeadline: '07-25',
      paydays: [[0, 5], [0, 6], [0, 7], [0, 8], [0, 9], [0, 10]],
      lastDay: [0, 11, 30]
    }
  };
  var FORMAT_KEYS = ['dual', 'single'];

  function pad2(n) { return String(n).padStart(2, '0'); }

  /* --- seasons ----------------------------------------------------------- */

  function startOf(endYear) { return Number(endYear) - 1; }
  function endOf(startYear) { return Number(startYear) + 1; }

  /* --- calendar formats and entries ------------------------------------------- */

  var REG = null;                         // the bound save's entries { [seasonYear]: { format, year } }
  function bind(save) { REG = save && save.league && save.league.calendars ? save.league.calendars : null; return save; }
  function bound() { return REG; }
  function normFormat(f) { return f === 'single' ? 'single' : 'dual'; }
  function defaultInfo(Y, format) { var f = normFormat(format); return { format: f, year: Number(Y) + (f === 'single' ? 1 : 0) }; }
  /** A season's calendar entry (bound save's, extrapolated from its nearest entry, else dual). */
  function info(Y) {
    Y = Number(Y);
    if (REG) {
      if (REG[Y]) return REG[Y];
      var keys = Object.keys(REG).map(Number).filter(function (k) { return REG[k] && Number.isFinite(REG[k].year); });
      if (keys.length) {
        var below = keys.filter(function (k) { return k <= Y; }), k = below.length ? Math.max.apply(null, below) : Math.min.apply(null, keys);
        return { format: normFormat(REG[k].format), year: REG[k].year + (Y - k) };
      }
    }
    return { format: 'dual', year: Y };
  }
  function formatOf(Y) { return info(Y).format; }
  function at(inf, spec) {
    var y = inf.year + spec[0];
    if (spec.nth) return null;
    return isoDate(y, spec[1], Math.min(spec[2], daysInMonth(y, spec[1])));
  }
  function nth(y, m, wd, n) {
    if (n > 0) { var first = isoDate(y, m, 1); return addDays(first, ((wd - weekday(first)) + 7) % 7 + (n - 1) * 7); }
    var last = isoDate(y, m, daysInMonth(y, m));
    return addDays(last, -(((weekday(last) - wd) + 7) % 7));
  }
  /** Every season-relative date for a calendar entry (see CALENDARS). */
  function datesFor(inf) {
    var c = CALENDARS[normFormat(inf.format)], out = { format: normFormat(inf.format), year: inf.year };
    Object.keys(c).forEach(function (k) {
      var v = c[k];
      if (Array.isArray(v) && v.length === 3 && typeof v[0] === 'number') out[k] = at(inf, v);
      else if (v && v.nth) out[k] = nth(inf.year + v.nth[0], v.nth[1], v.nth[2], v.nth[3]);
    });
    out.paydays = [];
    c.paydays.forEach(function (ym) { var y = inf.year + ym[0]; out.paydays.push(isoDate(y, ym[1], 15), isoDate(y, ym[1], daysInMonth(y, ym[1]))); });
    out.allStarYear = inf.year + c.allStarMonth[0]; out.allStarMonth = c.allStarMonth[1];
    out.defaultOpening = c.opening; out.defaultEnd = c.targetEnd; out.defaultTradeDeadline = c.tradeDeadline;
    return out;
  }
  function dates(Y) { return datesFor(info(Y)); }
  /** A month-day ('MM-DD' or { month, day }) inside a season: dual July–December → the first year, otherwise the second. */
  function monthDayIn(inf, md) {
    var m = typeof md === 'string' ? /^(\d{1,2})-(\d{1,2})$/.exec(md) : null;
    var mo = m ? Number(m[1]) : md.month, d = m ? Number(m[2]) : md.day;
    var y = normFormat(inf.format) === 'single' ? inf.year : (mo >= 7 ? inf.year : inf.year + 1);
    return isoDate(y, mo, Math.min(d, daysInMonth(y, mo)));
  }
  /** The next season's entry: its default, moved forward until its preseason begins after `prev`'s free agency. */
  function infoAfter(prev, Y, format) {
    var nxt = defaultInfo(Y, format);
    if (!prev) return nxt;
    var fa = datesFor(prev).freeAgency;
    while (compareDates(datesFor(nxt).preseason, fa) <= 0) nxt = { format: nxt.format, year: nxt.year + 1 };
    return nxt;
  }
  function labelOf(inf) {
    var A = Number(inf.year);
    return normFormat(inf.format) === 'single' ? String(A) : A + '–' + pad2((A + 1) % 100);
  }
  // 2025 -> "2025–26" (dual), "2026" (a single-year season with ID 2025), 1999 -> "1999–00"
  function label(startYear) { return labelOf(info(startYear)); }
  /** The season whose "year" (windowStart … windowEnd) contains a date (bound entries; else July 1 – June 30). */
  function seasonOfDate(iso) {
    var p = parseDate(iso);
    if (!p) return null;
    var Y = p.month >= 7 ? p.year : p.year - 1;
    if (!REG) return Y;
    for (var i = 0; i < 6; i++) {
      var s = windowStart(Y), e = windowStart(Y + 1);
      if (compareDates(iso, s) < 0) Y--; else if (compareDates(iso, e) >= 0) Y++; else return Y;
    }
    return Y;
  }
  function windowStart(Y) {
    if (REG && REG[Y - 1]) return datesFor(REG[Y - 1]).windowEnd;
    return dates(Y).windowStart;
  }

  // Inaugural season year (end year) -> season (format: 'dual' by default)
  function fromInauguralYear(endYear, format) {
    var start = startOf(endYear);
    return { startYear: start, endYear: Number(endYear), label: labelOf(defaultInfo(start, format)), format: normFormat(format) };
  }

  // The real-world calendar year (default inaugural season year)
  function currentYear() { return new Date().getFullYear(); }

  /* --- game dates ---------------------------------------------------------- */

  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysInMonth(y, m) { return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }

  // (2025, 10, 1) -> "2025-10-01"; (39, 10, 1) -> "0039-10-01"; (10000, ...) -> "10000-10-01"
  function isoDate(year, month, day) {
    var y = Number(year);
    return (y < 10000 ? String(y).padStart(4, '0') : String(y)) + '-' + pad2(month) + '-' + pad2(day);
  }

  // "YYYY-MM-DD" (4+ digit year) -> { year, month, day } or null if invalid
  function parseDate(text) {
    var m = /^(\d{4,6})-(\d{2})-(\d{2})$/.exec(String(text == null ? '' : text));
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
    return { year: y, month: mo, day: d };
  }

  function isValidDate(text) { return parseDate(text) !== null; }

  function compareDates(a, b) {
    var x = parseDate(a), y = parseDate(b);
    return (x.year - y.year) || (x.month - y.month) || (x.day - y.day);
  }

  // Whole years between a birth date and another date
  function ageOn(birthIso, onIso) {
    var b = parseDate(birthIso), o = parseDate(onIso);
    if (!b || !o) return null;
    var age = o.year - b.year;
    if (o.month < b.month || (o.month === b.month && o.day < b.day)) age--;
    return age;
  }

  // JavaScript Date for formatting only (setUTCFullYear keeps years 0–99 intact)
  function toJsDate(parts) {
    var d = new Date(0);
    d.setUTCFullYear(parts.year, parts.month - 1, parts.day);
    d.setUTCHours(0, 0, 0, 0);
    return d;
  }

  var FORMATS = {};
  function formatter(style) {
    if (!FORMATS[style]) {
      var opts = {
        short:  { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' },
        medium: { month: 'short', day: 'numeric', year: 'numeric' },
        long:   { month: 'long', day: 'numeric', year: 'numeric' }
      }[style] || { month: 'short', day: 'numeric', year: 'numeric' };
      opts.timeZone = 'UTC';
      FORMATS[style] = new Intl.DateTimeFormat(undefined, opts);
    }
    return FORMATS[style];
  }

  // "2025-10-01" -> "Wed, Oct 1, 2025" (short) / "Oct 1, 2025" / "October 1, 2025"
  function formatDate(iso, style) {
    var parts = parseDate(iso);
    if (!parts) return '—';
    return formatter(style || 'medium').format(toJsDate(parts));
  }

  /* --- calendar ------------------------------------------------------------ */

  function phaseStartDate(startYear, phase) {
    var d = dates(startYear);
    return d[phase] || d.preseason;
  }

  function openingDay(startYear) { return dates(startYear).ageDay; }

  // Calendar for the season after `calendar` (e.g. 2025–26 -> 2026–27); `next` = that season's
  // calendar entry when it is known (HDGameSim.startNextSeason registers it first)
  function nextCalendar(calendar, next) {
    var start = Number(calendar.seasonYear) + 1, inf = next || info(start);
    return {
      startYear: calendar.startYear,
      seasonYear: start,
      seasonLabel: labelOf(inf),
      phase: 'preseason',
      currentDate: datesFor(inf).preseason
    };
  }

  /* --- day arithmetic (no JS Date: exact for every supported year) ------- */

  // Days since 1970-01-01 in the proleptic Gregorian calendar (H. Hinnant's algorithm)
  function dayNumber(iso) {
    var p = parseDate(iso);
    if (!p) return NaN;
    var y = p.year - (p.month <= 2 ? 1 : 0);
    var era = Math.floor(y / 400);
    var yoe = y - era * 400;
    var mp = (p.month + 9) % 12;
    var doy = Math.floor((153 * mp + 2) / 5) + p.day - 1;
    var doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  function fromDayNumber(n) {
    var z = n + 719468;
    var era = Math.floor(z / 146097);
    var doe = z - era * 146097;
    var yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    var doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    var mp = Math.floor((5 * doy + 2) / 153);
    var d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    var m = mp < 10 ? mp + 3 : mp - 9;
    return isoDate(yoe + era * 400 + (m <= 2 ? 1 : 0), m, d);
  }
  function addDays(iso, n) { return fromDayNumber(dayNumber(iso) + n); }
  function daysBetween(a, b) { return dayNumber(b) - dayNumber(a); }
  // 0 = Sunday … 6 = Saturday
  function weekday(iso) { var n = dayNumber(iso); return ((n % 7) + 7 + 4) % 7; }   // 1970-01-01 was a Thursday

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // "October 2025"
  function openingMonthLabel(startYear) { var d = parseDate(dates(startYear).ageDay); return MONTHS[d.month - 1] + ' ' + d.year; }

  return {
    MIN_INAUGURAL_YEAR: MIN_INAUGURAL_YEAR,
    MAX_INAUGURAL_YEAR: MAX_INAUGURAL_YEAR,
    startOf: startOf,
    endOf: endOf,
    label: label,
    fromInauguralYear: fromInauguralYear,
    currentYear: currentYear,
    isoDate: isoDate,
    parseDate: parseDate,
    isValidDate: isValidDate,
    compareDates: compareDates,
    CALENDARS: CALENDARS, FORMAT_KEYS: FORMAT_KEYS,
    bind: bind, bound: bound, info: info, defaultInfo: defaultInfo, infoAfter: infoAfter, formatOf: formatOf,
    dates: dates, datesFor: datesFor, monthDayIn: monthDayIn, labelOf: labelOf, seasonOfDate: seasonOfDate, windowStart: windowStart,
    nthWeekday: nth,
    ageOn: ageOn,
    formatDate: formatDate,
    phaseStartDate: phaseStartDate,
    openingDay: openingDay,
    nextCalendar: nextCalendar,
    openingMonthLabel: openingMonthLabel,
    isLeap: isLeap,
    daysInMonth: daysInMonth,
    dayNumber: dayNumber,
    fromDayNumber: fromDayNumber,
    addDays: addDays,
    daysBetween: daysBetween,
    weekday: weekday,
    MONTHS: MONTHS,
    WEEKDAYS: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  };
});
