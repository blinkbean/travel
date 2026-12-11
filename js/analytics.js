/* Privacy-friendly analytics (Umami Cloud, cookieless). */
(function () {
  'use strict';

  var WEBSITE_ID = '9717dc4a-ad89-4448-9670-338e926aad94';

  // Load Umami lazily so every page only needs this one local script.
  if (!document.querySelector('script[data-website-id="' + WEBSITE_ID + '"]')) {
    var script = document.createElement('script');
    script.defer = true;
    script.src = 'https://cloud.umami.is/script.js';
    script.setAttribute('data-website-id', WEBSITE_ID);
    script.setAttribute('data-domains', 'worldtravelgo.cn,www.worldtravelgo.cn');
    document.head.appendChild(script);
  }

  function track(name, data) {
    try {
      if (window.umami && typeof window.umami.track === 'function') {
        window.umami.track(name, data || {});
      }
    } catch (err) {
      // Analytics must never break the page.
    }
  }

  // Contact form success is dispatched by main.js after the API call succeeds.
  window.addEventListener('travel:contact-submit', function () {
    track('contact_form_submit', { page: location.pathname });
  });

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;

    var langOption = target.closest('.lang-option');
    if (langOption) {
      track('language_switch', { lang: langOption.getAttribute('data-lang') || '' });
    }

    var link = target.closest('a');
    if (link) {
      var href = link.getAttribute('href') || '';
      if (href.indexOf('#contact') !== -1) {
        track('inquiry_cta_click', { page: location.pathname });
      }
      if (link.hostname && link.hostname !== location.hostname) {
        track('outbound_click', { href: link.href });
      }
    }

    if (target.closest('#notifFab')) track('notice_open', { page: location.pathname });
    if (target.closest('#notifClose')) track('notice_close', { page: location.pathname });
    if (target.closest('#contact .contact-qr-img')) track('whatsapp_qr_click', { page: location.pathname });
  }, true);
})();
