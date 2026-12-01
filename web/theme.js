// Day and night for pesara.ke: dark from 19:00 to 06:00 on the visitor's clock, unless they chose Day or Night.
// Loaded in <head> (not inline, so the strict CSP holds) to set the look before the page paints.
(function () {
  var pref = 'auto';
  try { pref = localStorage.getItem('pesara.look') || 'auto'; } catch (e) { /* storage blocked */ }
  function apply() {
    var h = new Date().getHours();
    var mode = pref === 'auto' ? (h >= 19 || h < 6 ? 'dark' : 'light') : pref;
    document.documentElement.setAttribute('data-theme', mode);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', mode === 'dark' ? '#0D1412' : '#F4F5F1');
  }
  apply();
  window.pesaraLook = {
    get: function () { return pref; },
    set: function (p) { pref = p; try { localStorage.setItem('pesara.look', p); } catch (e) { /* fine */ } apply(); },
  };
  setInterval(apply, 60000);
})();
