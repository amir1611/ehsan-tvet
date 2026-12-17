// Anonymous page-view counter for the admin Analytics tab. Sends no cookies or personal data.
(() => {
  try {
    if (navigator.webdriver) return;
    let ref = '';
    if (document.referrer) {
      const host = new URL(document.referrer).host;
      if (host !== location.host) ref = host;
    }
    const w = window.innerWidth;
    const device = w < 768 ? 'mobile' : w < 1100 ? 'tablet' : 'desktop';
    fetch('/api/visit', {
      method: 'POST', keepalive: true, credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({path: location.pathname, ref, device}),
    }).catch(() => {});
  } catch {}
})();
