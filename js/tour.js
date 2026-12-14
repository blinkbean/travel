/* ================================================
   漫旅中国 ManTravel — Tour Detail Page JS
   ================================================ */

(function () {
  'use strict';

  var BASE_URL = location.hostname === 'localhost' ? 'http://localhost:1337' : '';

  var tourId = new URLSearchParams(window.location.search).get('id');
  if (tourId) setPageCanonical('/tour.html?id=' + encodeURIComponent(tourId));

  /* ---- Navbar scroll ---- */
  var navbar = document.getElementById('navbar');
  function updateNavbar() {
    navbar.classList.toggle('scrolled', window.scrollY > 60);
  }
  window.addEventListener('scroll', updateNavbar, { passive: true });
  updateNavbar();

  /* ---- Mobile nav ---- */
  var navToggle = document.getElementById('navToggle');
  var navLinks = document.getElementById('navLinks');
  navToggle.addEventListener('click', function () {
    navLinks.classList.toggle('open');
    navToggle.setAttribute('aria-expanded', navLinks.classList.contains('open'));
  });
  navLinks.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () {
      navLinks.classList.remove('open');
      navToggle.setAttribute('aria-expanded', 'false');
    });
  });
  document.addEventListener('click', function (e) {
    if (!navToggle.contains(e.target) && !navLinks.contains(e.target)) {
      navLinks.classList.remove('open');
      navToggle.setAttribute('aria-expanded', 'false');
    }
  });

  /* ---- Back to top ---- */
  var backToTop = document.getElementById('backToTop');
  window.addEventListener('scroll', function () {
    backToTop.classList.toggle('visible', window.scrollY > 500);
  }, { passive: true });
  backToTop.addEventListener('click', function () {
    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  });

  /* ---- i18n ---- */
  var LANG_KEY = 'mantravel_lang';
  var currentLang = localStorage.getItem(LANG_KEY) || 'es';
  var LANG_LABELS = { zh: '中文', en: 'English', es: 'Español' };

  function applyTranslations(lang, persist) {
    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];
    if (!t) return;
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      if (t[key] !== undefined) el.textContent = t[key];
    });
    document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
      var key = el.getAttribute('data-i18n-html');
      if (t[key] !== undefined) el.innerHTML = t[key];
    });
    document.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
      var key = el.getAttribute('data-i18n-aria');
      if (t[key] !== undefined) el.setAttribute('aria-label', t[key]);
    });
    var langMap = { zh: 'zh-CN', en: 'en', es: 'es' };
    document.documentElement.lang = langMap[lang] || lang;
    currentLang = lang;
    if (persist) localStorage.setItem(LANG_KEY, lang);
    if (!_tourVersions && t.siteTitle) document.title = t.siteTitle;
  }

  function updateLangUI(lang) {
    var label = document.getElementById('langLabel');
    if (label) label.textContent = LANG_LABELS[lang] || lang;
    document.querySelectorAll('.lang-option').forEach(function (opt) {
      var active = opt.getAttribute('data-lang') === lang;
      opt.classList.toggle('active', active);
      opt.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    var btn = document.getElementById('langDropdownBtn');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    var dropdown = document.getElementById('langSwitcher');
    if (dropdown) dropdown.classList.remove('open');
  }

  var langDropdownBtn = document.getElementById('langDropdownBtn');
  if (langDropdownBtn) {
    langDropdownBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var dropdown = document.getElementById('langSwitcher');
      var isOpen = dropdown.classList.toggle('open');
      langDropdownBtn.setAttribute('aria-expanded', isOpen);
    });
  }
  document.addEventListener('click', function (e) {
    var dropdown = document.getElementById('langSwitcher');
    if (dropdown && !dropdown.contains(e.target)) {
      dropdown.classList.remove('open');
      if (langDropdownBtn) langDropdownBtn.setAttribute('aria-expanded', 'false');
    }
  });
  document.querySelectorAll('.lang-option').forEach(function (opt) {
    opt.addEventListener('click', function () {
      var lang = this.getAttribute('data-lang');
      if (lang) {
        applyTranslations(lang, true);
        updateLangUI(lang);
        if (_tourVersions) renderTourDetail(lang);
      }
    });
  });
  applyTranslations(currentLang);
  updateLangUI(currentLang);

  /* ---- 加载线路数据 ---- */
  var _tourVersions = null;

  function loadTourDetail() {
    if (!tourId) { showError(); return; }
    var langs = ['zh', 'en', 'es'];
    Promise.all(langs.map(function (lang) {
      return fetch(localizedApiUrl(BASE_URL + '/api/tours/' + encodeURIComponent(tourId), lang))
        .then(function (res) { return res.json(); })
        .then(function (json) { return { lang: lang, data: json.data || null }; })
        .catch(function () { return { lang: lang, data: null }; });
    })).then(function (results) {
      var versions = {};
      results.forEach(function (result) {
        if (result.data) versions[result.lang] = result.data;
      });
      if (!versions.zh && !versions.en && !versions.es) { showError(); return; }
      _tourVersions = versions;
      renderTourDetail(currentLang);
    });
  }

  function updateTourSeo(d, lang, title, desc, imageUrl) {
    var plainDesc = String(desc || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    var meta = document.querySelector('meta[name="description"]');
    if (meta && plainDesc) meta.setAttribute('content', plainDesc.slice(0, 160));
    var ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle && title) ogTitle.setAttribute('content', title);
    var ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc && plainDesc) ogDesc.setAttribute('content', plainDesc.slice(0, 160));

    var url = SITE_ORIGIN + '/tour.html?id=' + encodeURIComponent(tourId);
    var image = apiImageUrl(imageUrl, BASE_URL) || '/images/beijing-1600.webp';
    if (!/^https?:\/\//i.test(image)) image = SITE_ORIGIN + image;

    var schema = {
      '@context': 'https://schema.org',
      '@type': 'TouristTrip',
      name: title,
      description: plainDesc,
      url: url,
      image: image,
      inLanguage: lang === 'zh' ? 'zh-Hans' : lang,
      provider: {
        '@type': 'TravelAgency',
        name: 'ManTravel',
        url: SITE_ORIGIN + '/'
      }
    };
    if (d.price) {
      schema.offers = {
        '@type': 'Offer',
        price: Number(d.price),
        priceCurrency: 'CNY',
        availability: 'https://schema.org/InStock'
      };
    }

    var old = document.getElementById('tour-schema');
    if (old) old.remove();
    var script = document.createElement('script');
    script.type = 'application/ld+json';
    script.id = 'tour-schema';
    script.textContent = JSON.stringify(schema);
    document.head.appendChild(script);
  }

  function renderTourDetail(lang) {
    if (!_tourVersions) return;

    var d = _tourVersions[lang] || _tourVersions.zh || _tourVersions.en || _tourVersions.es;
    if (!d) return;
    var title    = pickLocalized(d, 'title', lang);
    var route    = pickLocalized(d, 'route', lang);
    var desc     = pickLocalized(d, 'description', lang);
    var duration = pickLocalized(d, 'duration', lang);
    var highlights = pickLocalizedArray(d, 'highlights', lang);
    var detail = pickLocalized(d, 'detail', lang);
    var price = d.price ? '￥' + Number(d.price).toLocaleString() : '';
    var imageUrl = d.image || '';
    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];

    updateTourSeo(d, lang, title, desc, imageUrl);

    /* ---- 背景 ---- */
    var bgStyle = '';
    var bgClass = '';
    var bgImage = safeCssImage(apiImageUrl(imageUrl, BASE_URL));
    if (bgImage) {
      bgStyle = 'style="background-image:' + escapeAttr(bgImage) + '"';
    } else {
      bgClass = safeClassName(imageUrl) || 'tour-img-default';
    }

    /* ---- badge ---- */
    var badgeHtml = '';
    if (d.badge === 'popular') badgeHtml = '<span class="tour-detail-badge">' + escapeHtml((t && t.tourBadgePopular) || 'Most Popular') + '</span>';
    if (d.badge === 'new') badgeHtml = '<span class="tour-detail-badge tour-detail-badge-new">' + escapeHtml((t && t.tourBadgeNew) || 'New') + '</span>';

    /* ---- highlights ---- */
    var hlHtml = (Array.isArray(highlights) ? highlights : []).map(function (h) {
      return '<li><span class="hl-dot"></span>' + escapeHtml(h) + '</li>';
    }).join('');

    /* ---- price label ---- */
    var priceLabel = (t && t.priceFrom) || (lang === 'en' ? 'From' : lang === 'es' ? 'Desde' : '起价');
    var perLabel = (t && t.pricePer) || (lang === 'en' ? '/person' : lang === 'es' ? '/persona' : '/人');
    var ctaLabel = lang === 'en' ? 'Book This Tour' : lang === 'es' ? 'Reservar ahora' : '立即预订此线路';
    var backLabel = (t && t.tourBack) || (lang === 'en' ? 'Back' : lang === 'es' ? 'Volver' : '返回');
    var qrTip = (t && t.qrTip) || (lang === 'en' ? 'Scan to contact customer service on WhatsApp' : lang === 'es' ? 'Escanea para contactar al servicio al cliente por WhatsApp' : '扫码添加 WhatsApp，直接联系客服');
    var supportLabel = (t && t.contactSupport) || (lang === 'en' ? 'Contact support' : lang === 'es' ? 'Contactar con soporte' : '联系客服');
    var closeLabel = (t && t.closeDialog) || (lang === 'en' ? 'Close' : lang === 'es' ? 'Cerrar' : '关闭');

    var html =
      /* Hero */
      '<section class="tour-detail-hero">' +
        '<div class="tour-detail-hero-bg ' + escapeAttr(bgClass) + '" ' + bgStyle + '></div>' +
        '<div class="tour-detail-hero-overlay"></div>' +
        '<div class="tour-detail-hero-content">' +
          '<h1 class="tour-detail-title" style="display: flex; align-items: center;">' +
            '<button type="button" id="tourBackBtn" class="tour-detail-back" aria-label="' + escapeAttr(backLabel) + '" style="display: inline-flex; align-items: center; justify-content: center; width: 42px; height: 42px; border-radius: 50%; border: none; background-color: rgba(255,255,255,0.2); color: inherit; margin-right: 16px; cursor: pointer;">' +
              '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true"><path d="M19 12H5M5 12l7-7M5 12l7 7" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
            '</button>' +
            escapeHtml(title) +
          '</h1>' +
        '</div>' +
      '</section>' +

      /* Body */
      '<div class="tour-detail-body container">' +

        /* Left: main content */
        '<div class="tour-detail-main">' +
          '<p class="tour-detail-desc">' + escapeHtml(desc) + '</p>' +
          (detail ? '<div class="tour-detail-markdown" id="tourDetailMarkdown"></div>' : '') +
        '</div>' +

        /* Right: sidebar */
        '<aside class="tour-detail-sidebar" id="tourSidebar">' +
          '<div class="tour-sidebar-card">' +
            '<button class="sidebar-close-btn" id="sidebarCloseBtn" type="button" aria-label="' + escapeAttr(closeLabel) + '">✕</button>' +
            '<div class="tour-sidebar-qr">' +
              '<img src="images/app.webp" alt="' + escapeAttr(qrTip) + '" class="tour-sidebar-qr-img" width="340" height="340" loading="lazy" decoding="async" />' +
              '<p class="tour-sidebar-qr-tip">' + escapeHtml(qrTip) + '</p>' +
            '</div>' +
          '</div>' +
        '</aside>' +
        '<button class="sidebar-fab" id="sidebarFab" type="button" aria-label="' + escapeAttr(supportLabel) + '">💬</button>' +

      '</div>' +

      /* CTA footer */
      '<section class="dest-detail-cta">' +
        '<div class="container dest-detail-cta-inner">' +
          '<h2 class="dest-detail-cta-title">' + escapeHtml(lang === 'en' ? 'Ready to explore China?' : lang === 'es' ? '¿Listo para explorar China?' : '准备好踏上旅途了吗？') + '</h2>' +
          '<p class="dest-detail-cta-desc">' + escapeHtml(lang === 'en' ? 'Tell us your travel dream and we\'ll create a tailor-made itinerary for you.' : lang === 'es' ? 'Cuéntanos tu sueño de viaje y crearemos un itinerario a medida.' : '告诉我们您的旅行梦想，我们将在 24 小时内为您量身定制专属行程') + '</p>' +
          '<br>' +
          '<a href="index.html#contact-qr" class="btn btn-primary">' + escapeHtml(ctaLabel) + '</a>' +
        '</div>' +
      '</section>' +

      /* Footer */
      '<footer class="footer">' +
        '<div class="container footer-inner">' +
          '<div class="footer-brand">' +
            '<span class="logo-icon" aria-hidden="true">&#9772;</span>' +
            '<span class="footer-logo-text" data-i18n="logoText">ManTravel</span>' +
            '<p data-i18n-html="footerBrand">让每一次旅行<br>都成为生命中最美的故事</p>' +
          '</div>' +
          '<div class="footer-contact">' +
            '<h4 data-i18n="footerContactTitle">联系方式</h4>' +
            '<p>travel@mantravel.cn</p>' +
            '<p><a href="index.html#contact-qr">WhatsApp / WeChat</a></p>' +
            '<p><a href="/faq/">Preguntas frecuentes</a></p>' +
            '<p><a href="/como-reservar/">Cómo reservar</a></p>' +
            '<p><a href="/transporte/">Transporte</a></p>' +
            '<p data-i18n="footerAddr">地址在确认预订后提供</p>' +
          '</div>' +
        '</div>' +
        '<div class="footer-bottom">' +
          '<p data-i18n="footerCopy">© 2026 ManTravel · 官方网站：worldtravelgo.cn</p>' +
        '</div>' +
      '</footer>';

    var container = document.getElementById('tourContent');
    container.innerHTML = html;
    container.style.display = 'block';

    // Fill the Markdown block through the sanitizer, not raw innerHTML.
    var mdEl = document.getElementById('tourDetailMarkdown');
    if (mdEl && detail) {
      var rendered = (typeof marked !== 'undefined') ? marked.parse(detail) : escapeHtml(detail).replace(/\n/g, '<br>');
      setSafeHtml(mdEl, rendered);
    }

    // Translate the freshly injected footer/sidebar strings.
    applyTranslations(lang);
    document.title = title + ' — ' + ((t && t.siteTitle) || 'ManTravel');

    document.getElementById('tourLoading').style.display = 'none';

    var backBtn = document.getElementById('tourBackBtn');
    if (backBtn) {
      backBtn.addEventListener('click', function () {
        if (window.history.length > 1) {
          window.history.back();
        } else {
          window.location.href = 'index.html#tours';
        }
      });
    }

    /* ---- 手机端 sidebar 浮窗交互 ---- */
    var sidebar = document.getElementById('tourSidebar');
    var fab = document.getElementById('sidebarFab');
    var closeBtn = document.getElementById('sidebarCloseBtn');
    if (fab && sidebar && closeBtn) {
      fab.addEventListener('click', function () { sidebar.classList.add('sidebar-open'); });
      closeBtn.addEventListener('click', function () { sidebar.classList.remove('sidebar-open'); });
      sidebar.addEventListener('click', function (e) {
        if (e.target === sidebar) sidebar.classList.remove('sidebar-open');
      });
    }
  }

  function showError() {
    document.getElementById('tourLoading').style.display = 'none';
    document.getElementById('tourError').style.display = 'flex';
  }

  loadTourDetail();

})();
