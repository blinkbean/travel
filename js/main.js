/* ================================================
   漫旅中国 ManTravel — Main JavaScript
   ================================================ */

(function () {
  'use strict';

  // We align hash targets ourselves so the fixed navbar and late-loading
  // fonts/images cannot leave the target under or above the viewport.
  if ('scrollRestoration' in history) {
    history.scrollRestoration = 'manual';
  }

  var BASE_URL = location.hostname === 'localhost' ? 'http://localhost:1337' : '';
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function prefersReducedMotion() {
    return !!(reduceMotion && reduceMotion.matches);
  }

  // Responsive srcset for locally stored images that have generated variants.
  var IMAGE_VARIANTS = {
    beijing: 1, shanghai: 1, guilin: 1, chengdu: 1,
    zhangjiajie: 1, tibet: 1, xian: 1, silkroad: 1
  };
  function localImageSrcset(url, width, sizes) {
    var match = /^images\/([A-Za-z0-9_-]+)\.webp$/.exec(String(url || ''));
    if (!match || !IMAGE_VARIANTS[match[1]]) return '';
    var widths = [480, 800];
    if (width && widths.indexOf(width) === -1) widths.push(width);
    widths.sort(function (a, b) { return a - b; });
    return ' srcset="' + widths.map(function (w) {
      return 'images/' + match[1] + '-' + w + '.webp ' + w + 'w';
    }).join(', ') + '" sizes="' + sizes + '"';
  }

  /* ---- Navbar scroll effect ---- */
  const navbar = document.getElementById('navbar');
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
  const navToggle = document.getElementById('navToggle');
  const navLinks = document.getElementById('navLinks');

  navToggle.addEventListener('click', function () {
    navLinks.classList.toggle('open');
    navToggle.setAttribute('aria-expanded', navLinks.classList.contains('open'));
  });

  // Close mobile nav when a link is clicked
  navLinks.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () {
      navLinks.classList.remove('open');
      navToggle.setAttribute('aria-expanded', 'false');
    });
  });

  // Close mobile nav when clicking outside
  document.addEventListener('click', function (e) {
    if (!navToggle.contains(e.target) && !navLinks.contains(e.target)) {
      navLinks.classList.remove('open');
      navToggle.setAttribute('aria-expanded', 'false');
    }
  });

  /* ---- Hero slide show ---- */
  const slides = document.querySelectorAll('.slide');
  let currentSlide = 0;
  let heroTimer = null;
  let heroPausedByUser = false;
  let heroMotionOverride = false;

  function nextSlide() {
    if (!slides.length) return;
    slides[currentSlide].classList.remove('active');
    currentSlide = (currentSlide + 1) % slides.length;
    slides[currentSlide].classList.add('active');
    warmNextHeroSlide();
  }

  function updateHeroPauseButton() {
    const btn = document.getElementById('heroPause');
    if (!btn) return;
    const t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[currentLang];
    const paused = !heroTimer;
    btn.textContent = paused ? '▶' : '❚❚';
    btn.setAttribute('aria-label', paused
      ? (t && t.playSlideshow) || 'Play slideshow'
      : (t && t.pauseSlideshow) || 'Pause slideshow');
  }

  function startHero() {
    if (heroTimer || (prefersReducedMotion() && !heroMotionOverride)) return;
    heroTimer = setInterval(nextSlide, 5000);
    updateHeroPauseButton();
  }

  function stopHero() {
    if (heroTimer) {
      clearInterval(heroTimer);
      heroTimer = null;
    }
    updateHeroPauseButton();
  }

  const heroPauseBtn = document.getElementById('heroPause');
  if (heroPauseBtn) {
    heroPauseBtn.addEventListener('click', function () {
      heroPausedByUser = !heroPausedByUser;
      if (heroPausedByUser || heroTimer) {
        stopHero();
      } else {
        heroMotionOverride = true;
        startHero();
      }
    });
  }

  startHero();
  updateHeroPauseButton();

  // 首屏只加载第一张 hero；其余图片在空闲时预热下一张，
  // 避免和首屏 API/图片抢带宽。宽屏用 1600 变体，手机用 960。
  function heroImageFor(index) {
    var width = window.innerWidth;
    var mobile = width <= 768;
    if (index === 0) {
      if (mobile) return 'images/beijing-960.webp';
      return width <= 1920 ? 'images/beijing-1600.webp' : 'images/beijing.webp';
    }
    if (index === 1) {
      if (mobile) return 'images/tibet-960.webp';
      return width <= 1920 ? 'images/tibet-1600.webp' : 'images/tibet.webp';
    }
    if (mobile || width <= 1920) return 'images/guilin-960.webp';
    return 'images/guilin.webp';
  }

  function warmHeroImage(index) {
    try {
      var img = new Image();
      img.decoding = 'async';
      img.src = heroImageFor(index);
    } catch (err) {
      // 预热失败不影响正常轮播。
    }
  }

  function warmNextHeroSlide() {
    if (slides.length) warmHeroImage((currentSlide + 1) % slides.length);
  }

  window.addEventListener('load', function () {
    var startWarmup = function () { setTimeout(warmNextHeroSlide, 800); };
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(startWarmup, { timeout: 2500 });
    } else {
      startWarmup();
    }
  }, { once: true });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopHero();
    } else if (!heroPausedByUser) {
      startHero();
    }
  });

  /* ---- Smooth scrolling for all anchor links ---- */
  function scrollToHashOnLoad() {
    if (!location.hash) return;
    let target = null;
    try {
      target = document.querySelector(location.hash);
    } catch (err) {
      return;
    }
    if (!target) return;

    // Correct the fixed-navbar offset after native anchor jumps and after
    // fonts/images have finished changing the layout.
    const align = function () {
      target.scrollIntoView({ block: 'start', behavior: 'auto' });
    };
    const stop = function () {
      if (hashAlignTimer) {
        window.clearInterval(hashAlignTimer);
        hashAlignTimer = null;
      }
    };

    if (hashAlignTimer) window.clearInterval(hashAlignTimer);
    align();
    window.setTimeout(align, 80);
    window.setTimeout(align, 500);
    window.setTimeout(align, 1500);
    hashAlignTimer = window.setInterval(align, 500);
    window.setTimeout(stop, 4000);
    ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(function (eventName) {
      window.addEventListener(eventName, stop, { once: true, passive: true });
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { window.setTimeout(align, 0); }).catch(function () {});
    }
  }

  let hashAlignTimer = null;
  window.addEventListener('DOMContentLoaded', scrollToHashOnLoad);
  window.addEventListener('load', scrollToHashOnLoad);
  window.addEventListener('pageshow', scrollToHashOnLoad);

  document.querySelectorAll('a[href^="#"]').forEach(function (anchor) {
    anchor.addEventListener('click', function (e) {
      const href = this.getAttribute('href');
      if (!href) return;

      if (href === '#' || href === '#top') {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        return;
      }

      let target = null;
      try {
        target = document.querySelector(href);
      } catch (err) {
        target = null;
      }
      if (target) {
        e.preventDefault();
        const offset = 72; // navbar height
        const top = target.getBoundingClientRect().top + window.scrollY - offset;
        window.scrollTo({ top: top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      }
    });
  });

  /* ---- Stats counter animation ---- */
  const statNums = document.querySelectorAll('.stat-num');
  let statsAnimated = false;

  function animateStats() {
    if (statsAnimated) return;
    const section = document.querySelector('.stats');
    if (!section) return;
    const rect = section.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.85) {
      statsAnimated = true;
      statNums.forEach(function (el) {
        const target = parseInt(el.getAttribute('data-target'), 10);
        const duration = 1600;
        const step = 16;
        const increment = target / (duration / step);
        let current = 0;
        const timer = setInterval(function () {
          current += increment;
          if (current >= target) {
            current = target;
            clearInterval(timer);
          }
          el.textContent = Math.floor(current).toLocaleString();
        }, step);
      });
    }
  }

  window.addEventListener('scroll', animateStats, { passive: true });
  animateStats();

  /* ---- Reviews slider ---- */
  const dotsContainer = document.getElementById('revDots');
  const prevBtn = document.getElementById('revPrev');
  const nextBtn = document.getElementById('revNext');
  const revPauseBtn = document.getElementById('revPause');
  const revStatus = document.getElementById('revStatus');

  var reviewSliderCleanup = null;
  var reviewsUserPaused = false;
  var reviewsMotionOverride = false;

  function initReviewsSlider(lang) {
    if (reviewSliderCleanup) {
      reviewSliderCleanup();
      reviewSliderCleanup = null;
    }

    var track = document.getElementById('reviewsTrack');
    if (!track) return;
    var cards = track.querySelectorAll('.review-card');
    if (!cards.length) return;

    var sliderEl = document.getElementById('reviewsSlider');
    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];

    function getVisibleCount() {
      if (window.innerWidth <= 768) return 1;
      if (window.innerWidth <= 1024) return 2;
      return 3;
    }

    function label(key, fallback) {
      return (t && t[key]) || fallback;
    }

    function pageLabel(n) {
      return label('reviewPage', 'Page {n}').replace('{n}', n);
    }

    var visibleCount = getVisibleCount();
    var currentIndex = 0;
    var totalSlides = Math.ceil(cards.length / visibleCount);
    var dots = [];
    var autoPlayTimer = null;
    var resizeTimer = null;
    var touchStartX = 0;
    var userPaused = reviewsUserPaused;

    function buildDots() {
      dotsContainer.replaceChildren();
      dots = [];
      totalSlides = Math.ceil(cards.length / visibleCount);
      for (var i = 0; i < totalSlides; i++) {
        (function (idx) {
          var dot = document.createElement('button');
          dot.type = 'button';
          dot.className = 'rev-dot' + (idx === currentIndex ? ' active' : '');
          dot.setAttribute('aria-label', pageLabel(idx + 1));
          dot.setAttribute('aria-current', idx === currentIndex ? 'true' : 'false');
          dot.addEventListener('click', function () { goTo(idx, true); });
          dotsContainer.appendChild(dot);
          dots.push(dot);
        })(i);
      }
    }

    function goTo(index, announce) {
      currentIndex = Math.max(0, Math.min(index, totalSlides - 1));
      var cardWidth = cards[0].offsetWidth + 24;
      track.style.transform = 'translateX(-' + (currentIndex * visibleCount * cardWidth) + 'px)';
      dots.forEach(function (d, i) {
        var active = i === currentIndex;
        d.classList.toggle('active', active);
        d.setAttribute('aria-current', active ? 'true' : 'false');
      });
      if (announce && revStatus) {
        revStatus.textContent = pageLabel(currentIndex + 1);
      }
    }

    function updatePauseButton() {
      if (!revPauseBtn) return;
      var paused = !autoPlayTimer;
      revPauseBtn.textContent = paused ? '▶' : '❚❚';
      revPauseBtn.setAttribute('aria-label', paused
        ? label('playSlideshow', 'Play slideshow')
        : label('pauseSlideshow', 'Pause slideshow'));
    }

    function stopAutoPlay() {
      if (autoPlayTimer) {
        clearInterval(autoPlayTimer);
        autoPlayTimer = null;
      }
      updatePauseButton();
    }

    function startAutoPlay() {
      if (userPaused || (prefersReducedMotion() && !reviewsMotionOverride)) {
        updatePauseButton();
        return;
      }
      stopAutoPlay();
      autoPlayTimer = setInterval(function () {
        goTo((currentIndex + 1) % totalSlides, false);
      }, 5000);
      updatePauseButton();
    }

    function onPrev() { goTo(currentIndex - 1 < 0 ? totalSlides - 1 : currentIndex - 1, true); }
    function onNext() { goTo((currentIndex + 1) % totalSlides, true); }
    function onEnter() { stopAutoPlay(); }
    function onLeave() { startAutoPlay(); }
    function onFocusIn() { stopAutoPlay(); }
    function onFocusOut() { startAutoPlay(); }
    function onTouchStart(e) { touchStartX = e.changedTouches[0].clientX; }
    function onTouchEnd(e) {
      var diff = touchStartX - e.changedTouches[0].clientX;
      if (Math.abs(diff) > 40) {
        goTo(diff > 0 ? (currentIndex + 1) % totalSlides : (currentIndex - 1 + totalSlides) % totalSlides, true);
      }
    }
    function onResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        var newCount = getVisibleCount();
        if (newCount !== visibleCount) {
          visibleCount = newCount;
          currentIndex = 0;
          buildDots();
          goTo(0, false);
        }
      }, 200);
    }
    function onPauseClick() {
      userPaused = !userPaused;
      reviewsUserPaused = userPaused;
      if (userPaused) {
        stopAutoPlay();
        goTo(currentIndex, false);
      } else {
        reviewsMotionOverride = true;
        startAutoPlay();
      }
    }

    prevBtn.addEventListener('click', onPrev);
    nextBtn.addEventListener('click', onNext);
    if (revPauseBtn) revPauseBtn.addEventListener('click', onPauseClick);
    if (sliderEl) {
      sliderEl.addEventListener('mouseenter', onEnter);
      sliderEl.addEventListener('mouseleave', onLeave);
      sliderEl.addEventListener('focusin', onFocusIn);
      sliderEl.addEventListener('focusout', onFocusOut);
      sliderEl.addEventListener('touchstart', onTouchStart, { passive: true });
      sliderEl.addEventListener('touchend', onTouchEnd, { passive: true });
    }
    window.addEventListener('resize', onResize);

    buildDots();
    goTo(0, false);
    startAutoPlay();

    reviewSliderCleanup = function () {
      stopAutoPlay();
      prevBtn.removeEventListener('click', onPrev);
      nextBtn.removeEventListener('click', onNext);
      if (revPauseBtn) revPauseBtn.removeEventListener('click', onPauseClick);
      if (sliderEl) {
        sliderEl.removeEventListener('mouseenter', onEnter);
        sliderEl.removeEventListener('mouseleave', onLeave);
        sliderEl.removeEventListener('focusin', onFocusIn);
        sliderEl.removeEventListener('focusout', onFocusOut);
        sliderEl.removeEventListener('touchstart', onTouchStart);
        sliderEl.removeEventListener('touchend', onTouchEnd);
      }
      window.removeEventListener('resize', onResize);
      clearTimeout(resizeTimer);
    };
  }

  /* ---- Scroll reveal animations ---- */
  const revealEls = document.querySelectorAll(
    '.tour-card, .dest-card, .stat-item, .review-card, .about-content, .contact-info, .contact-form'
  );

  revealEls.forEach(function (el, i) {
    el.classList.add('reveal');
    if (i % 3 === 1) el.classList.add('reveal-delay-1');
    if (i % 3 === 2) el.classList.add('reveal-delay-2');
  });

  const revealObserver = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });

  revealEls.forEach(function (el) { revealObserver.observe(el); });

  /* ---- Back to top button ---- */
  const backToTop = document.getElementById('backToTop');
  window.addEventListener('scroll', function () {
    backToTop.classList.toggle('visible', window.scrollY > 500);
  }, { passive: true });
  backToTop.addEventListener('click', function () {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  });

  /* ---- Notification widget ---- */
  const notifWidget = document.getElementById('notifWidget');
  const notifClose = document.getElementById('notifClose');
  const notifFab = document.getElementById('notifFab');
  const notifOverlay = document.getElementById('notifOverlay');
  const latestNoticeTitle = document.getElementById('latestNoticeTitle');
  const latestNoticeDesc = document.getElementById('latestNoticeDesc');
  const latestNoticeLink = document.getElementById('latestNoticeLink');

  // 同一个通知只自动弹出一次；用户关闭后只能点 FAB 重新打开。
  // 通知 ID 变化（发布新公告）时会重新自动弹出一次。
  var NOTICE_AUTOSHOW_KEY = 'mantravel_notice_autoshow_id';
  var noticeReady = false;
  var noticeAutoShownThisLoad = false;

  function isMobile() { return window.innerWidth <= 768; }

  function getFabCenter() {
    var r = notifFab.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function getAutoShownId() {
    try { return localStorage.getItem(NOTICE_AUTOSHOW_KEY) || ''; } catch (e) { return ''; }
  }

  function markAutoShown(id) {
    try { localStorage.setItem(NOTICE_AUTOSHOW_KEY, id); } catch (e) { /* storage unavailable */ }
  }

  function hideWidget() {
    var wr = notifWidget.getBoundingClientRect();
    var wx = wr.left + wr.width / 2, wy = wr.top + wr.height / 2;
    var fab = getFabCenter();
    var dx = fab.x - wx, dy = fab.y - wy;
    notifWidget.style.transition = 'none';
    notifWidget.style.transform = '';
    notifWidget.getBoundingClientRect(); // force reflow
    notifWidget.style.transition = '';
    notifWidget.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(0)';
    notifWidget.classList.add('notif-hidden');
    notifWidget.setAttribute('aria-hidden', 'true');
    notifOverlay.classList.remove('active');
    notifFab.classList.add('visible');
  }

  function showWidget() {
    if (!noticeReady) return;

    // Already open: only keep the mobile overlay in sync.
    if (!notifWidget.classList.contains('notif-hidden')) {
      if (isMobile()) notifOverlay.classList.add('active');
      return;
    }

    var fab = getFabCenter();
    var wr = notifWidget.getBoundingClientRect();
    var wx = wr.left + wr.width / 2, wy = wr.top + wr.height / 2;
    var dx = fab.x - wx, dy = fab.y - wy;
    notifWidget.style.transition = 'none';
    notifWidget.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(0)';
    notifWidget.classList.remove('notif-hidden');
    notifWidget.setAttribute('aria-hidden', 'false');
    notifFab.classList.remove('visible');
    notifWidget.getBoundingClientRect(); // force reflow
    requestAnimationFrame(function() {
      notifWidget.style.transition = '';
      notifWidget.style.transform = '';
      if (isMobile()) notifOverlay.classList.add('active');
    });
  }

  function hideUnavailableNotice() {
    noticeReady = false;
    notifWidget.classList.add('notif-hidden');
    notifWidget.setAttribute('aria-hidden', 'true');
    notifFab.classList.remove('visible');
    notifOverlay.classList.remove('active');
  }

  notifClose.addEventListener('click', hideWidget);
  notifFab.addEventListener('click', showWidget);
  notifOverlay.addEventListener('click', hideWidget);

  // 视口从桌面切到手机（或反向）时，保证遮罩状态正确。
  window.addEventListener('resize', function () {
    if (notifWidget.classList.contains('notif-hidden')) return;
    notifOverlay.classList.toggle('active', isMobile());
  });

  function normalizeNoticeEntity(item) {
    if (!item) return null;
    if (item.attributes) {
      return Object.assign({ id: item.id, documentId: item.documentId || item.id }, item.attributes);
    }
    return item;
  }

  function stripHtmlTags(text) {
    return String(text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function getNoticeId(notice) {
    return String(notice && (notice.documentId || notice.id || notice.title) || '');
  }

  function setLatestNoticeView(notice) {
    if (!notice) return;
    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[currentLang];
    var title = notice.title || (t && t.notifHeader) || '最新通知';
    var desc = notice.subtitle || stripHtmlTags(notice.content || '') || (t && t.notifLink) || '点击查看完整通知内容。';

    if (latestNoticeTitle) latestNoticeTitle.textContent = title;
    if (latestNoticeDesc) latestNoticeDesc.textContent = desc.length > 80 ? desc.slice(0, 80) + '...' : desc;
    if (latestNoticeLink) latestNoticeLink.setAttribute('href', 'notices.html');
  }

  function revealNotice(notice) {
    var id = getNoticeId(notice);
    setLatestNoticeView(notice);
    noticeReady = true;

    // 用户已经打开着浮窗时（例如切换语言），只更新内容，不重复弹。
    if (!notifWidget.classList.contains('notif-hidden')) return;

    if (!noticeAutoShownThisLoad && id && getAutoShownId() !== id) {
      noticeAutoShownThisLoad = true;
      markAutoShown(id);
      showWidget();
    } else {
      notifFab.classList.add('visible');
    }
  }

  function loadLatestNotice(lang) {
    var requestedLang = lang || localStorage.getItem('mantravel_lang') || 'es';
    fetch(localizedApiUrl(BASE_URL + '/api/notices/latest', requestedLang))
      .then(function (res) {
        if (!res.ok) throw new Error('latest request failed');
        return res.json();
      })
      .then(function (json) {
        if (requestedLang !== (localStorage.getItem('mantravel_lang') || 'es')) return;
        var latest = normalizeNoticeEntity(json && json.data);
        if (latest) {
          revealNotice(latest);
          return;
        }

        return fetch(localizedApiUrl(BASE_URL + '/api/notices/list', requestedLang))
          .then(function (res) {
            if (!res.ok) throw new Error('list request failed');
            return res.json();
          })
          .then(function (listJson) {
            if (requestedLang !== (localStorage.getItem('mantravel_lang') || 'es')) return;
            var first = normalizeNoticeEntity(listJson && listJson.data && listJson.data[0]);
            if (first) {
              revealNotice(first);
            } else if (!noticeReady) {
              hideUnavailableNotice();
            }
          });
      })
      .catch(function () {
        if (requestedLang !== (localStorage.getItem('mantravel_lang') || 'es')) return;
        // 首次加载失败时保持隐藏；若已有内容（如切换语言失败），保留旧内容。
        if (!noticeReady) hideUnavailableNotice();
      });
  }

  /* ---- Contact form handling ---- */
  const form = document.getElementById('contactForm');
  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();

      // Basic validation
      const nameInput = form.querySelector('#name');
      const phoneInput = form.querySelector('#phone');
      const name = nameInput.value.trim();
      const phone = phoneInput.value.trim();
      const t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[currentLang];
      if (!name || !phone) {
        showFormError(t ? t.errRequired : '请填写姓名和联系电话', [!name && nameInput, !phone && phoneInput].filter(Boolean));
        (!name ? nameInput : phoneInput).focus();
        return;
      }
      if (!/^[\d\s\+\-\(\)]{7,20}$/.test(phone)) {
        showFormError(t ? t.errPhone : '请输入有效的手机号码', [phoneInput]);
        phoneInput.focus();
        return;
      }

      // Submit to Strapi API
      var submitBtn = form.querySelector('button[type="submit"]');
      var originalText = submitBtn.textContent;
      submitBtn.textContent = (t && t.sending) || 'Sending…';
      submitBtn.disabled = true;

      var email = form.querySelector('#email').value.trim();
      var destination = form.querySelector('#destination').value.trim();
      var people = form.querySelector('#people').value.trim();
      var message = form.querySelector('#message').value.trim();

      fetch(BASE_URL + '/api/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: {
            name: name,
            phone: phone,
            email: email || null,
            message: [destination && ('目的地：' + destination), people && ('人数：' + people), message].filter(Boolean).join('\n') || null
          }
        })
      })
      .then(function (res) {
        if (!res.ok) throw new Error('Network error');
        return res.json();
      })
      .then(function () {
        try {
          window.dispatchEvent(new CustomEvent('travel:contact-submit'));
        } catch (err) {
          // Analytics must not block the success state.
        }

        var formParent = form.parentNode;
        form.style.opacity = '0';
        form.style.transform = 'translateY(10px)';
        form.style.transition = 'all .4s ease';
        setTimeout(function () {
          var tl = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[currentLang];
          var successDiv = document.createElement('div');
          successDiv.className = 'contact-form form-success';
          successDiv.setAttribute('role', 'status');
          successDiv.setAttribute('aria-live', 'polite');
          successDiv.setAttribute('tabindex', '-1');
          var icon = document.createElement('div');
          icon.className = 'success-icon';
          icon.setAttribute('aria-hidden', 'true');
          icon.textContent = '✅';
          var heading = document.createElement('h4');
          heading.textContent = (tl && tl.successTitle) || 'Inquiry sent!';
          var msg = document.createElement('p');
          setSafeHtml(msg, (tl && tl.successMsg) || 'Thank you for your inquiry. We will be in touch within 24 hours.');
          successDiv.appendChild(icon);
          successDiv.appendChild(heading);
          successDiv.appendChild(msg);
          formParent.appendChild(successDiv);
          form.style.display = 'none';
          successDiv.focus();
        }, 400);
      })
      .catch(function () {
        submitBtn.textContent = originalText;
        submitBtn.disabled = false;
        showFormError(t ? t.errNetwork || '提交失败，请稍后重试' : '提交失败，请稍后重试');
      });
    });
  }

  function showFormError(msg, fields) {
    let err = document.getElementById('formError');
    if (!err) {
      err = document.createElement('p');
      err.id = 'formError';
      err.className = 'form-error';
      err.setAttribute('role', 'alert');
      form.insertBefore(err, form.querySelector('button[type="submit"]'));
    }
    err.textContent = msg;
    err.hidden = false;
    (fields || []).forEach(function (field) {
      field.setAttribute('aria-invalid', 'true');
    });
    clearTimeout(showFormError.timer);
    showFormError.timer = setTimeout(function () {
      err.hidden = true;
      form.querySelectorAll('[aria-invalid="true"]').forEach(function (field) {
        field.removeAttribute('aria-invalid');
      });
    }, 6000);
  }

  if (form) {
    form.addEventListener('input', function (e) {
      if (e.target && e.target.getAttribute('aria-invalid') === 'true') {
        e.target.removeAttribute('aria-invalid');
      }
      const err = document.getElementById('formError');
      if (err) err.hidden = true;
    });
  }

  /* ================================================
     i18n Language Switcher
     ================================================ */

  var LANG_KEY = 'mantravel_lang';
  var currentLang = localStorage.getItem(LANG_KEY) || 'es';

  function applyTranslations(lang, persist) {
    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];
    if (!t) return;

    // data-i18n → textContent
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      if (t[key] !== undefined) {
        el.textContent = t[key];
      }
    });

    // data-i18n-html → innerHTML
    document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
      var key = el.getAttribute('data-i18n-html');
      if (t[key] !== undefined) {
        el.innerHTML = t[key];
      }
    });

    // data-i18n-placeholder → placeholder attribute
    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
      var key = el.getAttribute('data-i18n-placeholder');
      if (t[key] !== undefined) {
        el.setAttribute('placeholder', t[key]);
      }
    });

    // data-i18n-aria → aria-label attribute
    document.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
      var key = el.getAttribute('data-i18n-aria');
      if (t[key] !== undefined) {
        el.setAttribute('aria-label', t[key]);
      }
    });

    // Update <title>
    if (t.siteTitle) {
      document.title = t.siteTitle;
    }

    // Update <html lang> attribute
    var langMap = { zh: 'zh-CN', en: 'en', es: 'es' };
    document.documentElement.lang = langMap[lang] || lang;

    currentLang = lang;
    if (persist) localStorage.setItem(LANG_KEY, lang);
    updateHeroPauseButton();
  }

  // Language label map
  var LANG_LABELS = { zh: '中文', en: 'English', es: 'Español' };

  // Update button label and active option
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

  // Dropdown toggle
  var langDropdownBtn = document.getElementById('langDropdownBtn');
  if (langDropdownBtn) {
    langDropdownBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var dropdown = document.getElementById('langSwitcher');
      var isOpen = dropdown.classList.toggle('open');
      langDropdownBtn.setAttribute('aria-expanded', isOpen);
    });
  }

  // Close on outside click
  document.addEventListener('click', function (e) {
    var dropdown = document.getElementById('langSwitcher');
    if (dropdown && !dropdown.contains(e.target)) {
      dropdown.classList.remove('open');
      if (langDropdownBtn) langDropdownBtn.setAttribute('aria-expanded', 'false');
    }
  });

  // Bind language option clicks
  document.querySelectorAll('.lang-option').forEach(function (opt) {
    opt.addEventListener('click', function () {
      var lang = this.getAttribute('data-lang');
      if (lang) {
        applyTranslations(lang, true);
        updateLangUI(lang);
        loadTours(lang);
        loadDestinations(lang);
        loadReviews(lang);
        loadMoments(lang);
        loadLatestNotice(lang);
      }
    });
  });

  // Apply saved or default language on load
  applyTranslations(currentLang);
  updateLangUI(currentLang);
  loadTours(currentLang);

  /* ================================================
     Tours 动态加载
     ================================================ */

  var _toursCache = {};
  var _toursError = {};

  function showToursError(lang) {
    var grid = document.getElementById('toursGrid');
    if (!grid) return;
    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];
    grid.replaceChildren();
    var msg = document.createElement('p');
    msg.className = 'tours-load-error';
    msg.textContent = (t && t.toursLoadError) || 'Tours could not be loaded. Please try again later.';
    grid.appendChild(msg);
  }

  function loadTours(lang) {
    if (!_toursCache) _toursCache = {};
    if (!_toursError) _toursError = {};
    if (_toursCache[lang]) {
      renderTours(lang);
      return;
    }
    fetch(localizedApiUrl(BASE_URL + '/api/tours?sort=sort_order:asc&pagination[limit]=20', lang))
      .then(function (res) { return res.json(); })
      .then(function (json) {
        _toursError[lang] = false;
        _toursCache[lang] = json.data || [];
        if (currentLang === lang) renderTours(lang);
      })
      .catch(function () {
        _toursError[lang] = true;
        _toursCache[lang] = [];
        if (currentLang === lang) showToursError(lang);
      });
  }

  function renderTours(lang) {
    var grid = document.getElementById('toursGrid');
    var data = _toursCache[lang];
    if (!grid || !data) return;
    if (_toursError[lang]) {
      showToursError(lang);
      return;
    }
    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];
    var badgePopular = t ? t.tourBadgePopular : '最受欢迎';
    var badgeNew = t ? t.tourBadgeNew : '新线路';
    var priceFrom = t ? t.priceFrom : '起价';
    var pricePer = t ? t.pricePer : '/人';
    var btnDetail = t ? t.btnDetail : '了解详情';

    var fallbackTours = ['beijing.webp', 'guilin.webp', 'tibet.webp', 'chengdu.webp', 'zhangjiajie.webp', 'xian.webp'];

    grid.innerHTML = data.map(function (item, idx) {
      var title = pickLocalized(item, 'title', lang);
      var route = pickLocalized(item, 'route', lang);
      var desc = pickLocalized(item, 'description', lang);
      var duration = pickLocalized(item, 'duration', lang);
      var highlights = pickLocalizedArray(item, 'highlights', lang);
      var imageUrl = item.image ? String(item.image).trim() : '';
      var imgSrc = apiImageUrl(imageUrl, BASE_URL);
      var imgClass = '';

      if (!imgSrc) {
        var cls = safeClassName(imageUrl);
        if (/^tour-img-\d+$/.test(cls)) {
          var n = parseInt(cls.replace('tour-img-', ''), 10) - 1;
          imgSrc = 'images/' + (fallbackTours[n] || fallbackTours[idx % fallbackTours.length]);
        } else if (cls) {
          imgClass = cls;
        } else {
          imgSrc = 'images/' + fallbackTours[idx % fallbackTours.length];
        }
      }

      // 若存的是 unsplash.com/photos/... 页面链接，提示应改为 images.unsplash.com 直链
      if (/^https?:\/\/unsplash\.com\/photos\//.test(imageUrl)) {
        console.warn('[travel] 图片字段请存 images.unsplash.com 直链，而非 Unsplash 页面链接：', imageUrl);
      }

      var imgHtml = imgSrc
        ? '<img class="tour-img-media" src="' + escapeAttr(imgSrc) + '" alt="' + escapeAttr(title) + '" loading="lazy" decoding="async" fetchpriority="low"' +
          localImageSrcset(imgSrc, 800, '(max-width: 768px) 100vw, 380px') + ' />'
        : '';
      var badge = item.badge;
      var price = item.price ? '￥' + Number(item.price).toLocaleString() : '';
      var isFeatured = idx === 0;
      var tourId = encodeURIComponent(item.documentId || item.id || '');

      var badgeHtml = '';
      if (badge === 'popular') badgeHtml = '<span class="tour-badge">' + escapeHtml(badgePopular) + '</span>';
      if (badge === 'new') badgeHtml = '<span class="tour-badge tour-badge-new">' + escapeHtml(badgeNew) + '</span>';

      var highlightsHtml = (Array.isArray(highlights) ? highlights : []).map(function (h) {
        return '<li>' + escapeHtml(h) + '</li>';
      }).join('');

      return '<div class="tour-card' + (isFeatured ? ' featured' : '') + '">' +
        '<a href="tour.html?id=' + tourId + '" class="tour-img-wrap" aria-label="' + escapeAttr(title) + '">' +
          '<div class="tour-img' + (imgClass ? ' ' + escapeAttr(imgClass) : '') + '">' +
            imgHtml +
            badgeHtml +
            '<div class="tour-days">' + escapeHtml(duration) + '</div>' +
            '<div class="tour-img-overlay">' +
              '<h3 class="tour-img-title">' + escapeHtml(title) + '</h3>' +
              '<p class="tour-img-route">' + escapeHtml(route) + '</p>' +
            '</div>' +
          '</div>' +
        '</a>' +
        '<div class="tour-info">' +
          '<p class="tour-desc">' + escapeHtml(desc) + '</p>' +
          '<ul class="tour-highlights">' + highlightsHtml + '</ul>' +
          '<div class="tour-footer">' +
            '<div class="tour-price">' +
              '<span class="price-from">' + escapeHtml(priceFrom) + '</span>' +
              '<span class="price-num">' + escapeHtml(price) + '</span>' +
              '<span class="price-per">' + escapeHtml(pricePer) + '</span>' +
            '</div>' +
            '<a href="tour.html?id=' + tourId + '" class="btn btn-sm" data-tour-title="' + escapeAttr(title) + '" data-tour-route="' + escapeAttr(route) + '">' + escapeHtml(btnDetail) + '</a>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  /* ================================================
     Destinations 动态加载
     ================================================ */

  var _destsCache = {};

  function loadDestinations(lang) {
    if (!_destsCache) _destsCache = {};
    if (_destsCache[lang]) {
      renderDestinations(lang);
      return;
    }
    fetch(localizedApiUrl(BASE_URL + '/api/destinations?sort=sort_order:asc&pagination[limit]=20', lang))
      .then(function (res) { return res.json(); })
      .then(function (json) {
        _destsCache[lang] = json.data || [];
        if (currentLang === lang) renderDestinations(lang);
      })
      .catch(function () {
        _destsCache[lang] = [];
        if (currentLang === lang) {
          var grid = document.getElementById('destGrid');
          if (grid) grid.innerHTML = getFallbackDestsHtml();
          _fixDestGridLastCard();
        }
      });
  }

  function renderDestinations(lang) {
    var grid = document.getElementById('destGrid');
    var data = _destsCache[lang];
    if (!grid || !data) return;

    if (data.length === 0) {
      grid.innerHTML = getFallbackDestsHtml();
      _fixDestGridLastCard();
      return;
    }

    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];
    var exploreText = t ? t.destExplore : '探索 →';

    grid.innerHTML = data.map(function (item, idx) {
      var name = pickLocalized(item, 'name', lang);
      var subtitle = pickLocalized(item, 'subtitle', lang);
      var destValue = item.dest_value || '';
      var safeValue = safeClassName(destValue);
      var imgSrc = apiImageUrl(item.image, BASE_URL);

      // var sizeClass = idx === 0 ? ' dest-large' : '';
      var sizeClass = idx === 0 ? '' : '';
      var bgClass = (!imgSrc && safeValue) ? (' dest-' + safeValue) : '';
      var href = 'city.html?slug=' + encodeURIComponent(destValue);
      var imgHtml = imgSrc
        ? '<img class="dest-img" src="' + escapeAttr(imgSrc) + '" alt="' + escapeAttr(name) + '" loading="lazy" decoding="async" fetchpriority="low"' +
          localImageSrcset(imgSrc, 800, '(max-width: 768px) 100vw, 380px') + ' />'
        : '';

      return '<a class="dest-card' + sizeClass + bgClass + '" href="' + escapeAttr(href) + '" data-dest-value="' + escapeAttr(destValue) + '">' +
        imgHtml +
        '<div class="dest-overlay">' +
          '<h3>' + escapeHtml(name) + '</h3>' +
          '<p>' + escapeHtml(subtitle) + '</p>' +
          '<span class="dest-explore">' + escapeHtml(exploreText) + '</span>' +
        '</div>' +
      '</a>';
    }).join('');

    _fixDestGridLastCard();
  }

  function _fixDestGridLastCard() {
    var cards = Array.prototype.slice.call(document.querySelectorAll('#destGrid .dest-card:not(.dest-large)'));
    document.querySelectorAll('#destGrid .dest-card').forEach(function(c){ c.classList.remove('dest-last-odd'); });
    if (cards.length % 2 === 1) cards[cards.length - 1].classList.add('dest-last-odd');
  }

  function getFallbackDestsHtml() {
    return [
      { cls: 'dest-large', img: 'images/beijing.webp', value: 'beijing', nameZh: '北京', subZh: '故宫 · 长城 · 胡同', nameEn: 'Beijing', subEn: 'Palace · Great Wall · Hutong', nameEs: 'Pekín', subEs: 'Palacio · Gran Muralla · Hutong' },
      { cls: '', img: 'images/shanghai.webp', value: 'shanghai', nameZh: '上海', subZh: '外滩 · 弄堂 · 摩登', nameEn: 'Shanghai', subEn: 'Bund · Alleys · Skyline', nameEs: 'Shanghái', subEs: 'Bund · Callejones · Modernidad' },
      { cls: '', img: 'images/guilin.webp', value: 'guilin', nameZh: '桂林', subZh: '漓江 · 阳朔 · 山水', nameEn: 'Guilin', subEn: 'Li River · Karst · Nature', nameEs: 'Guilin', subEs: 'Río Li · Karst · Naturaleza' },
      { cls: '', img: 'images/chengdu.webp', value: 'chengdu', nameZh: '成都', subZh: '熊猫 · 火锅 · 茶馆', nameEn: 'Chengdu', subEn: 'Pandas · Hotpot · Teahouse', nameEs: 'Chengdu', subEs: 'Pandas · Hotpot · Casa de Té' },
      { cls: '', img: 'images/tibet.webp', value: 'lhasa', nameZh: '拉萨', subZh: '布达拉宫 · 圣湖 · 天空', nameEn: 'Lhasa', subEn: 'Potala · Holy Lake · Sky', nameEs: 'Lhasa', subEs: 'Potala · Lago Sagrado · Cielo' }
    ].map(function (d) {
      var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[currentLang];
      var exploreText = t ? t.destExplore : '探索 →';
      var name = currentLang === 'en' ? d.nameEn : currentLang === 'es' ? d.nameEs : d.nameZh;
      var sub = currentLang === 'en' ? d.subEn : currentLang === 'es' ? d.subEs : d.subZh;
      var href = 'city.html?slug=' + encodeURIComponent(d.value);
      return '<a class="dest-card ' + d.cls + '" href="' + escapeAttr(href) + '" data-dest-value="' + escapeAttr(d.value) + '">' +
        '<img class="dest-img" src="' + escapeAttr(d.img) + '" alt="' + escapeAttr(name) + '" loading="lazy" decoding="async" fetchpriority="low"' +
          localImageSrcset(d.img, 800, '(max-width: 768px) 100vw, 380px') + ' />' +
        '<div class="dest-overlay">' +
          '<h3>' + escapeHtml(name) + '</h3>' +
          '<p>' + escapeHtml(sub) + '</p>' +
          '<span class="dest-explore">' + escapeHtml(exploreText) + '</span>' +
        '</div>' +
      '</a>';
    }).join('');
  }

  function _bindDestCta() {
    var btn = document.getElementById('destShowAll');
    if (btn) btn.addEventListener('click', function () { window.location.href = 'destination.html'; });
  }

  _bindDestCta();
  loadDestinations(currentLang);

  /* ================================================
     Reviews 动态加载
     ================================================ */

  var _reviewsCache = {};

  function loadReviews(lang) {
    if (!_reviewsCache) _reviewsCache = {};
    if (_reviewsCache[lang]) {
      renderReviews(lang);
      return;
    }
    fetch(localizedApiUrl(BASE_URL + '/api/reviews?sort=sort_order:asc&pagination[limit]=20', lang))
      .then(function (res) { return res.json(); })
      .then(function (json) {
        _reviewsCache[lang] = json.data || [];
        if (currentLang === lang) renderReviews(lang);
      })
      .catch(function () {
        _reviewsCache[lang] = [];
        if (currentLang === lang) renderReviews(lang, true);
      });
  }

  function renderReviews(lang, useFallback) {
    var track = document.getElementById('reviewsTrack');
    if (!track) return;

    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];
    var moreLabel = (t && t.reviewMore) || 'Read full review';
    var cached = _reviewsCache[lang];
    var data = (!useFallback && cached && cached.length) ? cached : null;

    if (!data) {
      track.innerHTML = getFallbackReviewsHtml(lang);
    } else {
      track.innerHTML = data.map(function (item) {
        var text = pickLocalized(item, 'text', lang);
        var tourLabel = pickLocalized(item, 'tour_label', lang);
        var stars = Math.min(5, Math.max(1, item.stars || 5));
        var starsHtml = '★'.repeat(stars) + '☆'.repeat(5 - stars);
        var avatarChar = item.avatar_char || (item.author_name ? item.author_name.charAt(0) : '旅');
        var countryCode = item.country_code ? String(item.country_code).toLowerCase() : '';
        var hasFlag = /^[a-z]{2}$/.test(countryCode);
        var flagClass = hasFlag ? ' has-flag' : '';
        var flagStyle = hasFlag
          ? ' style="--flag-url: url(\'https://flagcdn.com/w160/' + countryCode + '.png\')"'
          : '';

        return '<div class="review-card' + flagClass + '"' + flagStyle + '>' +
          '<div class="review-stars" aria-hidden="true">' + starsHtml + '</div>' +
          '<p class="review-text">"' + escapeHtml(text) + '"</p>' +
          '<div class="review-author">' +
            '<div class="review-avatar" aria-hidden="true">' + escapeHtml(avatarChar) + '</div>' +
            '<div>' +
              '<strong>' + escapeHtml(item.author_name || '') + '</strong>' +
              '<span>' + escapeHtml(tourLabel) + '</span>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="review-more">' + escapeHtml(moreLabel) + '</button>' +
        '</div>';
      }).join('');
    }

    initReviewsSlider(lang);
  }

  function _bindReviewModal() {
    var modal = document.getElementById('reviewModal');
    if (!modal) return;
    var track = document.getElementById('reviewsTrack');
    if (track && track.dataset.modalBound !== '1') {
      track.dataset.modalBound = '1';
      track.addEventListener('click', function (e) {
        var card = e.target.closest('.review-card');
        if (!card) return;
        openReviewModal(card);
      });
    }
    var closeBtn = document.getElementById('reviewModalClose');
    if (closeBtn) closeBtn.addEventListener('click', function () { modal.close(); });

    // Fallback for browsers without `closedby="any"`: click outside closes.
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      var pressedOutside = false;
      var outside = function (e) {
        var r = modal.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      modal.addEventListener('pointerdown', function (e) { pressedOutside = outside(e); });
      modal.addEventListener('pointerup', function (e) {
        if (pressedOutside && outside(e)) modal.close();
      });
    }
  }

  function openReviewModal(card) {
    var modal = document.getElementById('reviewModal');
    if (!modal) return;
    var starsEl = card.querySelector('.review-stars');
    var textEl = card.querySelector('.review-text');
    var author = card.querySelector('.review-author');
    var avatarEl = author && author.querySelector('.review-avatar');
    var nameEl = author && author.querySelector('strong');
    var tourEl = author && author.querySelector('span');

    document.getElementById('reviewModalStars').innerHTML = starsEl ? starsEl.innerHTML : '';
    document.getElementById('reviewModalText').textContent = textEl ? textEl.textContent : '';
    document.getElementById('reviewModalAvatar').textContent = avatarEl ? avatarEl.textContent : '';
    document.getElementById('reviewModalName').textContent = nameEl ? nameEl.textContent : '';
    document.getElementById('reviewModalTour').textContent = tourEl ? tourEl.textContent : '';

    if (typeof modal.showModal === 'function') {
      modal.showModal();
    } else {
      modal.setAttribute('open', '');
    }
  }

  function getFallbackReviewsHtml(lang) {
    var fallback = [
      { avatar: '张', nameZh: '张先生', nameEn: 'Mr. Zhang', nameEs: 'Sr. Zhang', country: 'cn',
        textZh: '旅程中的每一个细节都安排得井井有条。导游知识渊博，带我们去了普通游客找不到的隐秘小巷，品尝到了最正宗的北京炸酱面。这是我旅行生涯中最特别的一次经历！',
        textEn: 'Every detail of the trip was meticulously arranged. The guide was knowledgeable and took us to hidden alleys ordinary tourists never find. Truly the most special trip of my life!',
        textEs: 'Cada detalle del viaje estuvo perfectamente organizado. El guía nos llevó a callejones escondidos que los turistas normales no encuentran. ¡La experiencia más especial de mi vida!',
        tourZh: '北京-西安-上海 · 8天', tourEn: 'Beijing-Xi\'an-Shanghai · 8 days', tourEs: 'Pekín-Xi\'an-Shanghai · 8 días' },
      { avatar: '王', nameZh: '王女士', nameEn: 'Ms. Wang', nameEs: 'Sra. Wang', country: 'cn',
        textZh: '西藏之旅超出了我所有的期待。布达拉宫在夕阳下的金色让我至今难忘。全程高原反应的关照非常贴心，氧气、药品都提前准备好了。强烈推荐！',
        textEn: 'The Tibet journey exceeded all my expectations. The golden Potala Palace at sunset is unforgettable. The altitude care was very thoughtful. Highly recommended!',
        textEs: 'El viaje al Tíbet superó todas mis expectativas. El Palacio Potala dorado al atardecer es inolvidable. ¡Muy recomendado!',
        tourZh: '神秘西藏 · 13天', tourEn: 'Mystical Tibet · 13 days', tourEs: 'Tíbet Místico · 13 días' },
      { avatar: '李', nameZh: '李先生', nameEn: 'Mr. Li', nameEs: 'Sr. Li', country: 'de',
        textZh: '作为外国人来中国旅行本来有些担心语言障碍，但全程双语导游解决了所有问题！桂林的山水美得像一幅水墨画，在漓江上漂流的那个清晨令人终生难忘。',
        textEn: 'I was worried about language barriers as a foreigner, but our bilingual guide solved everything! Guilin\'s landscapes look just like a Chinese ink painting. Unforgettable.',
        textEs: 'Tenía miedo de la barrera del idioma, pero nuestro guía bilingüe resolvió todo. Los paisajes de Guilin parecen una pintura china. Inolvidable.',
        tourZh: '桂林漓江 · 11天', tourEn: 'Guilin Li River · 11 days', tourEs: 'Río Li de Guilin · 11 días' },
      { avatar: '陈', nameZh: '陈女士', nameEn: 'Ms. Chen', nameEs: 'Sra. Chen', country: 'us',
        textZh: '张家界让我感觉自己置身阿凡达的世界！玻璃桥走到一半腿都软了，但那种震撼无法用语言描述。完全物超所值！',
        textEn: 'Zhangjiajie made me feel like I was in the Avatar world! My legs went weak halfway across the glass bridge, but the view was indescribable. Absolutely worth every penny!',
        textEs: '¡Zhangjiajie me hizo sentir en el mundo de Avatar! Las piernas me temblaron en el puente de cristal, pero la vista fue indescriptible. ¡Totalmente vale la pena!',
        tourZh: '壮美山河 · 12天', tourEn: 'Grand Landscapes · 12 days', tourEs: 'Paisajes Magníficos · 12 días' },
      { avatar: '赵', nameZh: '赵先生一家', nameEn: 'Zhao Family', nameEs: 'Familia Zhao', country: 'jp',
        textZh: '14天的全景游真的很值！每个城市都有足够的时间深度游览。成都的大熊猫基地是孩子最喜欢的环节。太贴心了，下次还要带父母再来！',
        textEn: 'The 14-day panoramic tour was truly worth it! Each city had enough time for in-depth exploration. The Chengdu Panda Base was the kids\' favorite. We\'ll definitely be back!',
        textEs: '¡El tour panorámico de 14 días realmente valió la pena! La base de pandas de Chengdu fue la favorita de los niños. ¡Definitivamente volveremos!',
        tourZh: '中国全景 · 14天', tourEn: 'China Panorama · 14 days', tourEs: 'Panorama de China · 14 días' }
    ];

    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];
    var moreLabel = (t && t.reviewMore) || 'Read full review';

    return fallback.map(function (r) {
      var name = lang === 'en' ? r.nameEn : lang === 'es' ? r.nameEs : r.nameZh;
      var text = lang === 'en' ? r.textEn : lang === 'es' ? r.textEs : r.textZh;
      var tour = lang === 'en' ? r.tourEn : lang === 'es' ? r.tourEs : r.tourZh;
      var flagClass = r.country ? ' has-flag' : '';
      var flagStyle = r.country ? ' style="--flag-url: url(\'https://flagcdn.com/w160/' + r.country + '.png\')"' : '';
      return '<div class="review-card' + flagClass + '"' + flagStyle + '>' +
        '<div class="review-stars" aria-hidden="true">★★★★★</div>' +
        '<p class="review-text">"' + escapeHtml(text) + '"</p>' +
        '<div class="review-author">' +
          '<div class="review-avatar" aria-hidden="true">' + escapeHtml(r.avatar) + '</div>' +
          '<div><strong>' + escapeHtml(name) + '</strong><span>' + escapeHtml(tour) + '</span></div>' +
        '</div>' +
        '<button type="button" class="review-more">' + escapeHtml(moreLabel) + '</button>' +
      '</div>';
    }).join('');
  }

  _bindReviewModal();
  loadReviews(currentLang);

  /* ================================================
     旅途瞬间 动态加载
     ================================================ */

  var _momentsCache = {};

  // 静态兜底数据（与 index.html 硬编码一致）
  var FALLBACK_MOMENTS = [
    { image: 'images/beijing.webp',     name_zh: '北京',      name_en: 'Beijing',     name_es: 'Pekín',       taken_at: null },
    { image: 'images/shanghai.webp',    name_zh: '上海',      name_en: 'Shanghai',    name_es: 'Shanghái',    taken_at: null },
    { image: 'images/guilin.webp',      name_zh: '桂林',      name_en: 'Guilin',      name_es: 'Guilin',      taken_at: null },
    { image: 'images/chengdu.webp',     name_zh: '成都',      name_en: 'Chengdu',     name_es: 'Chengdu',     taken_at: null },
    { image: 'images/zhangjiajie.webp', name_zh: '张家界',    name_en: 'Zhangjiajie', name_es: 'Zhangjiajie', taken_at: null },
    { image: 'images/tibet.webp',       name_zh: '西藏拉萨',  name_en: 'Lhasa',       name_es: 'Lhasa',       taken_at: null },
    { image: 'images/xian.webp',        name_zh: '西安',      name_en: "Xi'an",       name_es: "Xi'an",       taken_at: null },
    { image: 'images/silkroad.webp',    name_zh: '敦煌丝路',  name_en: 'Dunhuang',    name_es: 'Dunhuang',    taken_at: null },
  ];

  var PW_SIZE_CYCLE = ['pw-md','pw-lg','pw-sm','pw-md','pw-lg','pw-sm','pw-md','pw-lg','pw-sm','pw-md','pw-lg','pw-sm','pw-md','pw-lg','pw-sm','pw-md'];
  var PW_ROTATE    = [-11, 8, -5, 10, -7, 6, -12, 9, -4, 11, -8, 5, -10, 7, -6, 12];
  var PW_ZINDEX    = [5, 8, 3, 6, 9, 2, 7, 4, 6, 3, 8, 5, 2, 7, 4, 9];
  // 偶数idx→上排(y≈22~70px)，奇数idx→下排(y≈160~200px)，两排重叠约40~80px
  var PW_OFFSETS   = [-490, -421, -352, -283, -214, -145, -76, -7, 62, 131, 200, 269, 338, 407, 476, 545];
  var PW_TOP       = [35, 175, 60, 200, 28, 165, 70, 195, 22, 180, 55, 170, 40, 190, 65, 185];

  function renderMoments(lang) {
    var scatter = document.querySelector('.pw-scatter');
    if (!scatter) return;

    var cached = _momentsCache[lang];
    var data = (cached && cached.length) ? cached : FALLBACK_MOMENTS;

    scatter.innerHTML = data.slice(0, 16).map(function (item, idx) {
      var name = pickLocalized(item, 'name', lang);
      var imgUrl = '';
      if (item.image && item.image.url) {
        // 优先使用 Strapi 生成的 medium/small 尺寸，避免下载数 MB 的原图。
        var imageFormats = item.image.formats || {};
        var preferred = imageFormats.medium || imageFormats.small || imageFormats.thumbnail;
        imgUrl = apiImageUrl((preferred && preferred.url) || item.image.url, BASE_URL);
      } else if (typeof item.image === 'string') {
        imgUrl = apiImageUrl(item.image, BASE_URL);
      }
      if (!imgUrl) return '';
      var sizeClass = PW_SIZE_CYCLE[idx] || 'pw-md';
      var rotate = PW_ROTATE[idx] || 0;
      var zidx   = PW_ZINDEX[idx] || 1;
      var left   = 'calc(50% + ' + (PW_OFFSETS[idx] || 0) + 'px)';
      var top    = (PW_TOP[idx] || 60) + 'px';

      var dateStr = '';
      if (item.taken_at) {
        var d = new Date(item.taken_at);
        if (!isNaN(d.getTime())) {
          dateStr = d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0');
        }
      }
      var captionText = name + (dateStr ? ' · ' + dateStr : '');

      return '<div class="pw-photo ' + sizeClass + '" style="left:' + left +
        '; top:' + top +
        '; transform:rotate(' + rotate + 'deg); z-index:' + zidx + '">' +
        '<img src="' + escapeAttr(imgUrl) + '" alt="' + escapeAttr(captionText) + '" loading="lazy" decoding="async" fetchpriority="low"' +
        localImageSrcset(imgUrl, 480, '(max-width: 768px) 175px, 235px') + ' />' +
        '<span class="pw-caption">' + escapeHtml(captionText) + '</span>' +
        '</div>';
    }).join('');
  }

  function loadMoments(lang) {
    if (!_momentsCache) _momentsCache = {};
    fetch(localizedApiUrl(BASE_URL + '/api/moments?sort=sort_order:asc&pagination[limit]=20&populate=image', lang))
      .then(function (res) { return res.json(); })
      .then(function (json) {
        var data = json.data || [];
        _momentsCache[lang] = data.length ? data : null;
        if (currentLang === lang) renderMoments(lang);
      })
      .catch(function () {
        _momentsCache[lang] = null;
        if (currentLang === lang) renderMoments(lang);
      });
  }

  loadMoments(currentLang);
  loadLatestNotice(currentLang);

})();
