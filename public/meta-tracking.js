const preferenceKey = 'ehsan-meta-measurement';
let pixel;
let allowed = false;
let pageViewSent = false;

function loadPixel(pixelId) {
  if (pixel) {
    pixel('consent','grant');
    return;
  }

  // Queue events while Meta's script loads.
  pixel = function (...args) {
    if (pixel.callMethod) pixel.callMethod(...args);
    else pixel.queue.push(args);
  };
  pixel.queue = [];
  pixel.push = pixel;
  pixel.loaded = true;
  pixel.version = '2.0';
  window.fbq = window._fbq = pixel;

  pixel('set','autoConfig',false,pixelId);
  pixel('consent','grant');
  pixel('init',pixelId);

  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.append(script);
}

export function trackLead() {
  if (allowed) pixel('track','Lead');
}

function showPreferences(pixelId) {
  let choice;
  try { choice = localStorage.getItem(preferenceKey); } catch {}
  const controls = document.createElement('div');
  controls.innerHTML = `
    <button type="button" class="meta-preference">Pilihan privasi</button>
    <section id="meta-consent" class="meta-consent" aria-labelledby="meta-consent-title" hidden>
      <h2 id="meta-consent-title">Pengukuran iklan Meta</h2>
      <p>Jika anda benarkan, Meta Pixel akan merekod lawatan halaman, penghantaran borang pertanyaan dan klik WhatsApp untuk mengukur prestasi iklan.</p>
      <div class="meta-consent-actions">
        <button type="button" class="button" data-choice="declined">Tolak</button>
        <button type="button" class="button lime" data-choice="allowed">Benarkan</button>
      </div>
    </section>`;
  const settings = controls.querySelector('.meta-preference');
  const notice = controls.querySelector('.meta-consent');
  const reject = controls.querySelector('[data-choice="declined"]');
  const settingsHost = document.querySelector('footer > div') || document.querySelector('footer') || document.querySelector('main');
  settingsHost.append(settings);
  document.body.append(notice);
  let openedFromSettings = false;
  settings.setAttribute('aria-controls','meta-consent');
  function openNotice(open) {
    notice.hidden = !open;
    settings.setAttribute('aria-expanded',String(open));
  }
  function allow() {
    loadPixel(pixelId);
    allowed = true;
    if (pageViewSent) return;
    pixel('track','PageView');
    pageViewSent = true;
  }

  openNotice(choice !== 'allowed' && choice !== 'declined');
  if (choice === 'allowed') allow();
  settings.onclick = () => {
    openedFromSettings = notice.hidden;
    openNotice(openedFromSettings);
    if (openedFromSettings) reject.focus();
  };
  for (const button of notice.querySelectorAll('[data-choice]')) {
    button.onclick = () => {
      const next = button.dataset.choice;
      try { localStorage.setItem(preferenceKey,next); } catch {}
      if (next === 'allowed') allow();
      else {
        allowed = false;
        pixel?.('consent','revoke');
      }
      openNotice(false);
      if (openedFromSettings) settings.focus();
      openedFromSettings = false;
    };
  }
  document.querySelector('#whatsapp')?.addEventListener('click',() => {
    if (allowed) pixel('trackCustom','WhatsAppClick');
  });
}

async function init() {
  if (window.top !== window) return;
  try {
    const response = await fetch('/api/meta-pixel');
    if (!response.ok) return;
    const {pixelId} = await response.json();
    if (typeof pixelId === 'string' && /^[0-9]{5,25}$/.test(pixelId)) showPreferences(pixelId);
  } catch {
    // The website stays usable when the optional tracking service is unavailable.
  }
}

init();
