/* ==========================================================================
   HOOPS DYNASTY — city geography (approximate, for scheduling only)
   Latitude / longitude, time zone and region of every city a franchise can
   call home (default league, expansion teams, relocation markets). Used to
   group road trips, limit back-to-back travel and set local tip-off times.
   No external mapping service is ever used.

   HDGeo.forTeam(team) -> { lat, lon, tz, region, state }   (fallback for
   custom cities: the center of the team's division, its conference zone)
   HDGeo.miles(a, b)   -> great-circle distance in miles
   ========================================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HDGeo = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // city: [lat, lon, tz, region, state / province / country]
  var CITIES = {
    'Atlanta': [33.75, -84.39, 'ET', 'Southeast', 'GA'], 'Boston': [42.36, -71.06, 'ET', 'Northeast', 'MA'],
    'Brooklyn': [40.68, -73.94, 'ET', 'Northeast', 'NY'], 'Charlotte': [35.23, -80.84, 'ET', 'Southeast', 'NC'],
    'Chicago': [41.88, -87.63, 'CT', 'Midwest', 'IL'], 'Cleveland': [41.5, -81.69, 'ET', 'Midwest', 'OH'],
    'Detroit': [42.33, -83.05, 'ET', 'Midwest', 'MI'], 'Indianapolis': [39.77, -86.16, 'ET', 'Midwest', 'IN'],
    'Miami': [25.76, -80.19, 'ET', 'Southeast', 'FL'], 'Milwaukee': [43.04, -87.91, 'CT', 'Midwest', 'WI'],
    'New York': [40.71, -74.01, 'ET', 'Northeast', 'NY'], 'Orlando': [28.54, -81.38, 'ET', 'Southeast', 'FL'],
    'Philadelphia': [39.95, -75.17, 'ET', 'Northeast', 'PA'], 'Toronto': [43.65, -79.38, 'ET', 'Canada', 'ON'],
    'Washington': [38.91, -77.04, 'ET', 'Northeast', 'DC'], 'Dallas': [32.78, -96.8, 'CT', 'Southwest', 'TX'],
    'Denver': [39.74, -104.99, 'MT', 'Mountain', 'CO'], 'Houston': [29.76, -95.37, 'CT', 'Southwest', 'TX'],
    'Los Angeles': [34.05, -118.24, 'PT', 'Pacific', 'CA'], 'Memphis': [35.15, -90.05, 'CT', 'South', 'TN'],
    'Minneapolis': [44.98, -93.27, 'CT', 'Midwest', 'MN'], 'New Orleans': [29.95, -90.07, 'CT', 'South', 'LA'],
    'Oklahoma City': [35.47, -97.52, 'CT', 'Southwest', 'OK'], 'Phoenix': [33.45, -112.07, 'MT', 'Mountain', 'AZ'],
    'Portland': [45.52, -122.68, 'PT', 'Pacific', 'OR'], 'Sacramento': [38.58, -121.49, 'PT', 'Pacific', 'CA'],
    'Salt Lake City': [40.76, -111.89, 'MT', 'Mountain', 'UT'], 'San Antonio': [29.42, -98.49, 'CT', 'Southwest', 'TX'],
    'San Francisco': [37.77, -122.42, 'PT', 'Pacific', 'CA'],
    'Pittsburgh': [40.44, -79.99, 'ET', 'Northeast', 'PA'], 'Seattle': [47.61, -122.33, 'PT', 'Pacific', 'WA'],
    'Providence': [41.82, -71.41, 'ET', 'Northeast', 'RI'], 'St. Louis': [38.63, -90.2, 'CT', 'Midwest', 'MO'],
    'Vancouver': [49.28, -123.12, 'PT', 'Canada', 'BC'], 'Baltimore': [39.29, -76.61, 'ET', 'Northeast', 'MD'],
    'Louisville': [38.25, -85.76, 'ET', 'South', 'KY'], 'Mexico City': [19.43, -99.13, 'CT', 'Mexico', 'CDMX'],
    'San Diego': [32.72, -117.16, 'PT', 'Pacific', 'CA'], 'Buffalo': [42.89, -78.88, 'ET', 'Northeast', 'NY'],
    'Cincinnati': [39.1, -84.51, 'ET', 'Midwest', 'OH'], 'Kansas City': [39.1, -94.58, 'CT', 'Midwest', 'MO'],
    'Albuquerque': [35.08, -106.65, 'MT', 'Mountain', 'NM'], 'Austin': [30.27, -97.74, 'CT', 'Southwest', 'TX'],
    'Birmingham': [33.52, -86.8, 'CT', 'South', 'AL'], 'Calgary': [51.05, -114.07, 'MT', 'Canada', 'AB'],
    'Columbus': [39.96, -83.0, 'ET', 'Midwest', 'OH'], 'Hartford': [41.76, -72.67, 'ET', 'Northeast', 'CT'],
    'Honolulu': [21.31, -157.86, 'HT', 'Pacific', 'HI'], 'Jacksonville': [30.33, -81.66, 'ET', 'Southeast', 'FL'],
    'Las Vegas': [36.17, -115.14, 'PT', 'Mountain', 'NV'], 'Montreal': [45.5, -73.57, 'ET', 'Canada', 'QC'],
    'Nashville': [36.16, -86.78, 'CT', 'South', 'TN'], 'Omaha': [41.26, -95.93, 'CT', 'Midwest', 'NE'],
    'Raleigh': [35.78, -78.64, 'ET', 'Southeast', 'NC'], 'Richmond': [37.54, -77.44, 'ET', 'Southeast', 'VA'],
    'Tampa': [27.95, -82.46, 'ET', 'Southeast', 'FL'], 'Virginia Beach': [36.85, -75.98, 'ET', 'Southeast', 'VA']
  };
  // Fallbacks for custom cities: the middle of each division, and its zone
  var DIVISION_CENTER = {
    atlantic: [41.4, -75.0, 'ET', 'Northeast'], central: [42.0, -85.5, 'ET', 'Midwest'], southeast: [32.0, -81.5, 'ET', 'Southeast'],
    northwest: [42.5, -108.0, 'MT', 'Mountain'], pacific: [36.0, -120.0, 'PT', 'Pacific'], southwest: [31.0, -96.0, 'CT', 'Southwest']
  };
  var TZ_OFFSET = { ET: -5, CT: -6, MT: -7, PT: -8, HT: -10 };

  function lookup(city) {
    var key = String(city || '').trim();
    var c = CITIES[key];
    if (!c) {
      var lower = key.toLowerCase();
      Object.keys(CITIES).some(function (k) { if (k.toLowerCase() === lower) { c = CITIES[k]; return true; } return false; });
    }
    return c ? { lat: c[0], lon: c[1], tz: c[2], region: c[3], state: c[4], known: true } : null;
  }

  function forTeam(team) {
    var g = lookup(team && team.city);
    if (g) return g;
    var d = DIVISION_CENTER[team && team.division] || (team && team.conference === 'west' ? DIVISION_CENTER.pacific : DIVISION_CENTER.atlantic);
    return { lat: d[0], lon: d[1], tz: d[2], region: d[3], state: null, known: false };
  }

  function miles(a, b) {
    if (!a || !b) return 0;
    var R = 3958.8, toRad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toRad, dLon = (b.lon - a.lon) * toRad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(s))));
  }

  function tzShift(a, b) { return Math.abs((TZ_OFFSET[a.tz] || 0) - (TZ_OFFSET[b.tz] || 0)); }

  return { CITIES: CITIES, TZ_OFFSET: TZ_OFFSET, lookup: lookup, forTeam: forTeam, miles: miles, tzShift: tzShift };
});
