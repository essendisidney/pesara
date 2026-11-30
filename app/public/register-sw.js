// Registers the Pesara service worker (kept out of index.html so the page needs no inline scripts).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js'); });
}
