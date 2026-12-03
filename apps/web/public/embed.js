/*! BusinessAlive continuity embed v1. No cookies, no tracking, public status only.
 * <script src="https://YOUR-BUSINESSALIVE/embed.js" data-slug="your-business" data-api="https://YOUR-API"
 *         data-intake="https://YOUR-BUSINESSALIVE" data-target="#booking-widget" async></script>
 */
(function () {
  var s = document.currentScript || document.querySelector('script[data-slug][src*="embed.js"]');
  if (!s) return;
  var slug = s.getAttribute('data-slug');
  var api = (s.getAttribute('data-api') || '').replace(/\/$/, '');
  var intake = (s.getAttribute('data-intake') || new URL(s.src).origin).replace(/\/$/, '');
  var target = s.getAttribute('data-target');
  var every = Math.max(15, parseInt(s.getAttribute('data-interval') || '30', 10)) * 1000;
  if (!slug || !api) return;

  var bar = null, hidden = null;
  function css() {
    if (document.getElementById('ba-embed-css')) return;
    var st = document.createElement('style');
    st.id = 'ba-embed-css';
    st.textContent =
      '.ba-embed{box-sizing:border-box;position:sticky;top:0;z-index:2147483000;display:flex;gap:14px;align-items:center;' +
      'justify-content:space-between;flex-wrap:wrap;padding:14px 18px;background:#182C25;color:#F2F5ED;' +
      'font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;border-bottom:3px solid #D6FA7D}' +
      '.ba-embed strong{color:#D6FA7D}.ba-embed a{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;' +
      'border-radius:4px;background:#D6FA7D;color:#17221F;font-weight:700;text-decoration:none}' +
      '.ba-embed a:focus-visible{outline:3px solid #fff;outline-offset:2px}.ba-embed small{display:block;color:#B5C6B3}';
    document.head.appendChild(st);
  }
  function show(name) {
    if (!bar) {
      css();
      bar = document.createElement('div');
      bar.className = 'ba-embed';
      bar.setAttribute('role', 'status');
      bar.innerHTML = '<div><strong>Our booking system is having trouble.</strong> ' +
        '<span>You can still leave your request. It is saved and passed to us automatically.</span>' +
        '<small>Saving a request does not confirm a booking. We will reply to you directly.</small></div>' +
        '<a href="' + intake + '/b/' + encodeURIComponent(slug) + '">Leave your request</a>';
      document.body.insertBefore(bar, document.body.firstChild);
    }
    if (target && !hidden) {
      hidden = document.querySelector(target);
      if (hidden) { hidden.setAttribute('data-ba-hidden', hidden.style.display || ''); hidden.style.display = 'none'; }
    }
  }
  function hide() {
    if (bar) { bar.remove(); bar = null; }
    if (hidden) { hidden.style.display = hidden.getAttribute('data-ba-hidden') || ''; hidden = null; }
  }
  function check() {
    fetch(api + '/api/v1/public/' + encodeURIComponent(slug) + '/status', { credentials: 'omit', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.accepting && j.primary_down) show(j.name); else hide(); })
      .catch(function () { /* if BusinessAlive itself is unreachable, stay invisible */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check); else check();
  setInterval(check, every);
})();
