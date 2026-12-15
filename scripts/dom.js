/* ==========================================================================
   HOOPS DYNASTY — shared DOM helpers for in-game screens
   el()        build elements (text is always set via textContent)
   portrait()  render an HDPortraits spec into a sized container
   gameDate()  format an in-game ISO date (yyyy-mm-dd, timezone-free)
   icon()      small stroke icons used across the game UI (static markup)
   ========================================================================== */
(function () {
  'use strict';

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (key) {
      var value = attrs[key];
      if (value == null || value === false) return;
      if (key === 'text') node.textContent = value;
      else if (key === 'html') node.innerHTML = value;        // trusted static/generated markup only
      else if (key === 'style') Object.keys(value).forEach(function (p) { node.style.setProperty(p, value[p]); });
      else if (key === 'on') Object.keys(value).forEach(function (ev) { node.addEventListener(ev, value[ev]); });
      else node.setAttribute(key, value === true ? '' : value);
    });
    (children || []).forEach(function (c) {
      if (c == null || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  // Portrait markup comes from HDPortraits.render, which validates every
  // value it emits, so it is safe to insert.
  function portrait(spec, opts) {
    opts = opts || {};
    return el('span', { class: 'hd-portrait' + (opts.className ? ' ' + opts.className : ''),
      html: window.HDPortraits.render(spec, { jersey: opts.jersey, label: opts.label }) });
  }

  function hex(c, fallback) { return /^#[0-9A-Fa-f]{6}$/.test(c) ? c : (fallback || '#808080'); }

  // In-game dates work for any supported year (see scripts/season.js)
  function gameDate(iso, long) {
    return window.HDSeason.formatDate(iso, long ? 'long' : 'short');
  }

  var ICON_PATHS = {
    dashboard: '<rect x="3" y="3" width="6" height="7" rx="1"/><rect x="11" y="3" width="6" height="4" rx="1"/><rect x="11" y="9" width="6" height="8" rx="1"/><rect x="3" y="12" width="6" height="5" rx="1"/>',
    roster: '<circle cx="7.5" cy="7" r="2.6"/><path d="M2.8 16c.4-3 2.3-4.6 4.7-4.6s4.3 1.6 4.7 4.6"/><circle cx="13.6" cy="7.6" r="2.1"/><path d="M13.2 11.4c2.2 0 3.8 1.4 4.1 4"/>',
    schedule: '<rect x="3" y="4.5" width="14" height="12.5" rx="1.5"/><path d="M3 8.5h14M7 2.5v4M13 2.5v4"/>',
    stats: '<rect x="3" y="3.5" width="14" height="13" rx="1.5"/><path d="M3 7.5h14M8 7.5v9M3 12h14"/>',
    standings: '<path d="M4 16V9M10 16V4M16 16v-5"/><path d="M2.5 16.5h15"/>',
    rotations: '<circle cx="5" cy="5" r="2"/><circle cx="5" cy="15" r="2"/><path d="M9 5h8M9 15h8M13 8l3 2-3 2M7 10h9"/>',
    league: '<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2.2 2 3.3 4.4 3.3 7S12.2 15 10 17M10 3c-2.2 2-3.3 4.4-3.3 7S7.8 15 10 17"/>',
    office: '<rect x="3" y="6.5" width="14" height="10" rx="1.5"/><path d="M7.5 6.5V4.8c0-.7.5-1.3 1.2-1.3h2.6c.7 0 1.2.6 1.2 1.3v1.7M3 11h14"/>',
    signing: '<circle cx="8" cy="6.8" r="2.8"/><path d="M2.8 16.5c.4-3.2 2.4-5 5.2-5 1.4 0 2.6.4 3.5 1.2M15 10.5v6M12 13.5h6"/>',
    finances: '<path d="M10 2.8v14.4M13.4 5.6c-.6-1.2-1.9-1.9-3.4-1.9-2 0-3.4 1.1-3.4 2.6 0 3.6 7 1.9 7 5.6 0 1.6-1.5 2.7-3.6 2.7-1.6 0-3-.7-3.6-2"/>',
    team: '<path d="M10 2.8 16 5v5c0 3.6-2.6 6.2-6 7.2-3.4-1-6-3.6-6-7.2V5Z"/><path d="M7.2 9.8 9.2 11.8 12.9 8"/>',
    owner: '<circle cx="10" cy="7" r="3"/><path d="M4 17c.5-3.4 3-5.3 6-5.3s5.5 1.9 6 5.3"/><path d="m7.2 2.6 1.3 1.2L10 2l1.5 1.8 1.3-1.2"/>',
    settings: '<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/>',
    exit: '<path d="M8 3.5H4.5A1.5 1.5 0 0 0 3 5v10a1.5 1.5 0 0 0 1.5 1.5H8M12.5 6.5 16 10l-3.5 3.5M16 10H7.5"/>',
    menu: '<path d="M3 5.5h14M3 10h14M3 14.5h14"/>',
    close: '<path d="m5 5 10 10M15 5 5 15"/>',
    play: '<path d="M6 4.5v11l9-5.5Z"/>',
    calendar: '<rect x="3" y="4.5" width="14" height="12.5" rx="1.5"/><path d="M3 8.5h14M7 2.5v4M13 2.5v4"/>',
    check: '<path d="m4.5 10.5 3.5 3.5 7.5-8"/>',
    trade: '<path d="M3 7h12M12 4l3 3-3 3M17 13H5M8 10l-3 3 3 3"/>',
    draft: '<rect x="4" y="3.5" width="12" height="14" rx="1.5"/><path d="M7.5 3.5V2.5h5v1M7 8h6M7 11h6M7 14h3.5"/>',
    expansion: '<circle cx="10" cy="10" r="7"/><path d="M10 6.5v7M6.5 10h7"/>',
    alert: '<path d="M10 3.2 17.5 16.5h-15Z"/><path d="M10 8.5v3.6M10 14.2v.3"/>',
    lock: '<rect x="4" y="9" width="12" height="8.5" rx="1.5"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>',
    chart: '<path d="M3 16.5h14M5.5 13l3.5-4 3 2.5 4-6"/>',
    playoffs: '<path d="M2.5 3.5h4v4.25M2.5 16.5h4v-4.25M6.5 7.75v4.5M6.5 10h3"/><path d="M11.5 5.5h5v2.4a2.5 2.5 0 0 1-5 0Z"/><path d="M14 10.4v2.6M12.2 14.5h3.6"/>',
    news: '<path d="M4 4h9.5v12.5H5.5A1.5 1.5 0 0 1 4 15Z"/><path d="M13.5 7.5H16v7.5a1.5 1.5 0 0 1-3 0M6.5 7h4.5M6.5 10h4.5M6.5 13h3"/>',
    history: '<path d="M3.5 10a6.5 6.5 0 1 0 1.9-4.6"/><path d="M3.2 3.2v3h3"/><path d="M10 6.5V10l2.5 1.8"/>',
    star: '<path d="M10 2.6l2.2 4.6 5 .7-3.6 3.5.9 5L10 14l-4.5 2.4.9-5-3.6-3.5 5-.7Z"/>',
    hall: '<path d="M2.5 7.5 10 3l7.5 4.5Z"/><path d="M4.5 9.5v5M8.2 9.5v5M11.8 9.5v5M15.5 9.5v5M2.5 17h15"/>',
    archive: '<path d="M3 4h14v3.2H3Z"/><path d="M4.5 7.2V16h11V7.2M8 10.4h4"/>',
    trophy: '<path d="M6 3h8v4.6a4 4 0 0 1-8 0Z"/><path d="M6 4.6H3.4v1.3a2.9 2.9 0 0 0 2.9 2.9M14 4.6h2.6v1.3a2.9 2.9 0 0 1-2.9 2.9"/><path d="M10 11.6v3M7 17.5h6l-.7-2.9H7.7Z"/>'
  };
  function icon(name, className) {
    return el('span', { class: 'hd-icon' + (className ? ' ' + className : ''), 'aria-hidden': 'true',
      html: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (ICON_PATHS[name] || '') + '</svg>' });
  }

  // Custom team logos can be web links; if one stops loading, show a
  // neutral basketball mark instead of a broken image (every screen).
  var LOGO_FALLBACK = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="#8c8c94"/>' +
    '<g fill="none" stroke="#f2f2f2" stroke-width="2.5"><path d="M4 32h56M32 4v56"/><path d="M13 12c9 9 9 31 0 40M51 12c-9 9-9 31 0 40"/></g></svg>');
  document.addEventListener('error', function (e) {
    var img = e.target;
    if (!img || img.tagName !== 'IMG' || img.getAttribute('data-logo-fallback')) return;
    if (!/^(https?:|data:)/i.test(img.getAttribute('src') || '')) return;
    img.setAttribute('data-logo-fallback', 'true');
    img.src = LOGO_FALLBACK;
  }, true);

  window.HDDom = { el: el, portrait: portrait, hex: hex, gameDate: gameDate, icon: icon };
})();
