/* ================================================
   漫旅中国 ManTravel — Destination Detail Page JS
   ================================================ */

(function () {
  'use strict';

  var BASE_URL = location.hostname === 'localhost' ? 'http://localhost:1337' : '';

  /* ---- 读取 URL 参数 ---- */
  function getParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  var slug = getParam('slug');
  if (slug) setPageCanonical('/destination.html?slug=' + encodeURIComponent(slug));

  /* ---- Navbar scroll effect ---- */
  var navbar = document.getElementById('navbar');
  function updateNavbar() {
    if (window.scrollY > 60) {
      navbar.classList.add('scrolled');
    } else {
      navbar.classList.remove('scrolled');
    }
  }
  window.addEventListener('scroll', updateNavbar, { passive: true });
  updateNavbar();

  /* ---- Mobile nav toggle ---- */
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
  if (backToTop) {
    window.addEventListener('scroll', function () {
      backToTop.classList.toggle('visible', window.scrollY > 500);
    }, { passive: true });
    backToTop.addEventListener('click', function () {
      var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    });
  }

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
    if (t.siteTitle) document.title = t.siteTitle;
    var langMap = { zh: 'zh-CN', en: 'en', es: 'es' };
    document.documentElement.lang = langMap[lang] || lang;
    currentLang = lang;
    if (persist) localStorage.setItem(LANG_KEY, lang);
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
        renderDestDetail(lang);
      }
    });
  });
  applyTranslations(currentLang);
  updateLangUI(currentLang);

  /* ---- 加载目的地详情 ---- */
  var _destVersions = null;

  function loadDestDetail() {
    if (!slug) {
      showError();
      return;
    }
    var langs = ['zh', 'en', 'es'];
    Promise.all(langs.map(function (lang) {
      return fetch(localizedApiUrl(BASE_URL + '/api/destinations?filters[dest_value][$eq]=' + encodeURIComponent(slug) + '&pagination[limit]=1', lang))
        .then(function (res) { return res.json(); })
        .then(function (json) { return { lang: lang, data: (json.data && json.data[0]) || null }; })
        .catch(function () { return { lang: lang, data: null }; });
    })).then(function (results) {
      var versions = {};
      results.forEach(function (result) {
        if (result.data) versions[result.lang] = result.data;
      });
      if (!versions.zh && !versions.en && !versions.es) {
        showError();
        return;
      }
      _destVersions = versions;
      renderDestDetail(currentLang);
    });
  }

  function renderDestDetail(lang) {
    if (!_destVersions) return;

    var d = _destVersions[lang] || _destVersions.zh || _destVersions.en || _destVersions.es;
    if (!d) return;
    var name = pickLocalized(d, 'name', lang);
    var subtitle = pickLocalized(d, 'subtitle', lang);
    var imageUrl = d.image || '';
    var mdContent = pickLocalized(d, 'content', lang);
    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];

    // 更新页面标题
    document.title = name + ' — ' + ((t && t.siteTitle) || 'ManTravel');
    var meta = document.querySelector('meta[name="description"]');
    if (meta) {
      var plain = String(subtitle || mdContent || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      var metaText = lang === 'es'
        ? 'Guía de viaje de ' + name + ': ' + plain + '. Descubre qué ver, cuándo viajar y circuitos recomendados.'
        : lang === 'en'
          ? 'Travel guide to ' + name + ': ' + plain + '. Discover what to see, when to go and recommended tours.'
          : name + '旅行指南：' + plain + '。了解景点、最佳旅行时间和推荐线路。';
      meta.setAttribute('content', metaText.slice(0, 160));
    }

    // 更新 Hero 区域
    var heroName = document.getElementById('destHeroName');
    var heroSubtitle = document.getElementById('destHeroSubtitle');
    var heroBg = document.getElementById('destHeroBg');

    if (heroName) heroName.textContent = name;
    if (heroSubtitle) heroSubtitle.textContent = subtitle;

    var heroImage = safeCssImage(apiImageUrl(imageUrl, BASE_URL));
    if (heroBg && heroImage) {
      heroBg.style.backgroundImage = heroImage;
    } else if (heroBg) {
      heroBg.className = 'dest-detail-hero-bg dest-hero-bg-' + safeClassName(slug);
    }

    // 渲染 Markdown 内容
    var skeleton = document.getElementById('destMdSkeleton');
    var body = document.getElementById('destMdBody');
    var empty = document.getElementById('destMdEmpty');

    if (skeleton) skeleton.style.display = 'none';

    if (mdContent && mdContent.trim()) {
      if (body) {
        var rendered = (typeof marked !== 'undefined')
          ? marked.parse(mdContent, { breaks: true })
          : escapeHtml(mdContent).replace(/\n/g, '<br>');
        setSafeHtml(body, rendered);
        body.style.display = 'block';
      }
      if (empty) empty.style.display = 'none';
    } else {
      if (body) body.style.display = 'none';
      if (empty) empty.style.display = 'block';
    }

    // 隐藏 loading，显示内容
    var loading = document.getElementById('destLoading');
    var content = document.getElementById('destContent');
    if (loading) loading.style.display = 'none';
    if (content) content.style.display = 'block';
  }

  function showError() {
    var loading = document.getElementById('destLoading');
    var errorEl = document.getElementById('destError');
    if (loading) loading.style.display = 'none';
    if (errorEl) errorEl.style.display = 'flex';
  }

  loadDestDetail();

})();
