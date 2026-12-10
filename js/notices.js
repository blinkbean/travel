(function () {
  'use strict';

  var BASE_URL = location.hostname === 'localhost' ? 'http://localhost:1337' : '';
  var listEl = document.getElementById('noticeList');
  var emptyEl = document.getElementById('noticeEmpty');
  var _noticesCache = {};
  var _noticesLoaded = {};

  function normalizeNoticeEntity(item) {
    if (!item) return null;
    if (item.attributes) return Object.assign({ id: item.id }, item.attributes);
    return item;
  }

  function formatTime(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  // 简易 Markdown 渲染（支持标题、列表、加粗、换行）
  function renderMarkdown(md) {
    if (!md) return '';
    return md
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/^#{3}\s+(.+)$/gm, '<h4>$1</h4>')
      .replace(/^#{2}\s+(.+)$/gm, '<h3>$1</h3>')
      .replace(/^#{1}\s+(.+)$/gm, '<h2>$1</h2>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/^[\*\-]\s+(.+)$/gm, '<li>$1</li>')
      .replace(/^(\d+)\.\s+(.+)$/gm, '<li>$2</li>')
      .replace(/(<li>[\s\S]*?<\/li>)/g, function(m) { return '<ul>' + m + '</ul>'; })
      .replace(/<\/ul>\s*<ul>/g, '')
      .replace(/\n{2,}/g, '</p><p>')
      .replace(/\n/g, '<br>')
      .replace(/^(?!<[hul])(.+)$/gm, function(m) {
        return m.startsWith('<') ? m : '<p>' + m + '</p>';
      });
  }

  function imgUrl(img) {
    if (!img) return null;
    var url = apiImageUrl(img.url || '', BASE_URL);
    return url || null;
  }

  function buildNoticeCard(notice, idx, lang) {
    var card = document.createElement('article');
    card.className = 'notice-card';

    var t = (typeof TRANSLATIONS !== 'undefined') && TRANSLATIONS[lang];
    var fallback = (t && t.noticesFallbackTitle) || '通知';
    var title = pickLocalized(notice, 'title', lang) || (fallback + ' #' + (idx + 1));
    var subtitle = pickLocalized(notice, 'subtitle', lang);
    var time = formatTime(notice.time || notice.publishedAt || notice.createdAt);
    var contentHtml = renderMarkdown(pickLocalized(notice, 'content', lang));
    var mainImg = imgUrl(notice.img);
    var qrImg = imgUrl(notice.qr_img);
    var qrAlt = (t && t.noticesQrTip) || 'Scan to join the group';

    var qrHtml = qrImg ?
      '<div class="notice-qr-wrap">' +
        '<img class="notice-qr" src="' + escapeAttr(qrImg) + '" alt="' + escapeAttr(qrAlt) + '" width="140" height="140" loading="lazy" decoding="async" />' +
        '<p class="notice-qr-tip">' + escapeHtml(qrAlt) + '</p>' +
      '</div>' : '';

    if (mainImg) {
      card.className += ' notice-card-banner';
      card.innerHTML =
        '<img class="notice-banner-image" src="' + escapeAttr(mainImg) + '" alt="' + escapeAttr(title) + '" loading="lazy" decoding="async" />' +
        '<div class="notice-banner-body">' +
          '<div class="notice-banner-text">' +
            '<div class="notice-card-head">' +
              '<span class="notice-index">#' + String(idx + 1).padStart(2, '0') + '</span>' +
              (time ? '<span class="notice-time">' + escapeHtml(time) + '</span>' : '') +
            '</div>' +
            '<h2 class="notice-title">' + escapeHtml(title) + '</h2>' +
            (subtitle ? '<p class="notice-subtitle">' + escapeHtml(subtitle) + '</p>' : '') +
          '</div>' +
          qrHtml +
        '</div>' +
        (contentHtml ? '<div class="notice-banner-content">' + contentHtml + '</div>' : '');
    } else {
      card.innerHTML =
        '<div class="notice-card-head">' +
          '<span class="notice-index">#' + String(idx + 1).padStart(2, '0') + '</span>' +
          (time ? '<span class="notice-time">' + escapeHtml(time) + '</span>' : '') +
        '</div>' +
        '<h2 class="notice-title">' + escapeHtml(title) + '</h2>' +
        (subtitle ? '<p class="notice-subtitle">' + escapeHtml(subtitle) + '</p>' : '') +
        (contentHtml ? '<div class="notice-content">' + contentHtml + '</div>' : '') +
        qrHtml;
    }

    return card;
  }

  function renderList(rawList, lang) {
    var list = (rawList || []).map(normalizeNoticeEntity).filter(Boolean);
    _noticesCache[lang] = list;
    _noticesLoaded[lang] = true;
    if (!list.length) {
      listEl.replaceChildren();
      emptyEl.style.display = 'block';
      return;
    }
    emptyEl.style.display = 'none';
    listEl.replaceChildren();
    list.forEach(function (item, idx) { listEl.appendChild(buildNoticeCard(item, idx, lang)); });
  }

  function loadNotices(lang) {
    var requestedLang = lang || localStorage.getItem('mantravel_lang') || 'es';
    fetch(localizedApiUrl(BASE_URL + '/api/notices/list', requestedLang))
      .then(function (res) { if (!res.ok) throw new Error(); return res.json(); })
      .then(function (json) {
        if (requestedLang !== (localStorage.getItem('mantravel_lang') || 'es')) return;
        renderList(json && json.data, requestedLang);
      })
      .catch(function () {
        fetch(localizedApiUrl(BASE_URL + '/api/notices?sort[0]=time:desc&sort[1]=sort_order:asc&sort[2]=createdAt:desc&populate=img,qr_img', requestedLang))
          .then(function (res) { if (!res.ok) throw new Error(); return res.json(); })
          .then(function (json) {
            if (requestedLang !== (localStorage.getItem('mantravel_lang') || 'es')) return;
            renderList(json && json.data, requestedLang);
          })
          .catch(function () { renderList([], requestedLang); });
      });
  }

  window.__mantravelRenderNotices = function () {
    var lang = localStorage.getItem('mantravel_lang') || 'es';
    if (_noticesLoaded[lang]) renderList(_noticesCache[lang], lang);
    else loadNotices(lang);
  };

  loadNotices(localStorage.getItem('mantravel_lang') || 'es');
})();
