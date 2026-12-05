// Loads the BusinessAlive embed on the sample shop page with settings from the preview link.
// Kept in its own file so the page works under a strict Content-Security-Policy (script-src 'self').
(function () {
  var q = new URLSearchParams(location.search);
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var s = document.createElement('script');
  s.src = '/embed.js';
  s.async = true;
  s.setAttribute('data-slug', q.get('slug') || 'northline');
  s.setAttribute('data-api', q.get('api') || (local ? 'http://localhost:8080' : 'https://api.businessalive.tech'));
  s.setAttribute('data-intake', location.origin);
  s.setAttribute('data-target', '#booking-widget');
  s.setAttribute('data-interval', '15');
  document.body.appendChild(s);
})();
