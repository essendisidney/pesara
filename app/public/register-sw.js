// Registers the Pesara service worker (kept out of index.html so the page needs no inline scripts).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js'); });
}

// If the app's code still has not started after 15 seconds (very slow network, or an old saved copy),
// show a way out on the opening screen instead of leaving the member on the logo.
setTimeout(function () {
  var boot = document.querySelector('#root .boot');
  if (!boot || document.getElementById('boot-help')) return;
  var help = document.createElement('div');
  help.id = 'boot-help';
  help.style.cssText = 'margin-top:28px;text-align:center;padding:0 32px;font:14px/1.4 system-ui,sans-serif;color:#E6EFEB';
  help.innerHTML = '<p style="margin:0 0 14px">Pesara is taking longer than usual to open. Check your connection, then try again.</p>'
    + '<button id="boot-retry" style="background:#FFB530;color:#0C3D38;border:0;border-radius:12px;padding:12px 28px;font:700 15px system-ui,sans-serif">Try again</button>'
    + '<p style="margin:14px 0 0"><a id="boot-reset" href="#" style="color:#D2B27C;font-size:13px">Still stuck? Refresh the app on this phone</a></p>';
  boot.appendChild(help);
  // Tell Pesara the app's code never started on this phone (public key, report-only function).
  try {
    fetch('https://xuykevtljyotigeyefok.supabase.co/rest/v1/rpc/report_client_error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: 'sb_publishable_cYxPPj6RxNKj09nUwsiChA_p573QO1T' },
      body: JSON.stringify({ p_kind: 'hang', p_message: 'App code did not start within 15s', p_route: location.pathname,
        p_user_agent: navigator.userAgent, p_app_version: 'boot' })
    }).catch(function () {});
  } catch (e) {}
  document.getElementById('boot-retry').onclick = function () { location.reload(); };
  document.getElementById('boot-reset').onclick = function (e) {
    e.preventDefault();
    // Drop the saved copy of the app; sign-in and PIN are kept.
    var jobs = [];
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }));
    }
    if (window.caches) {
      jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }));
    }
    Promise.all(jobs).catch(function () {}).then(function () { location.reload(); });
  };
}, 15000);
