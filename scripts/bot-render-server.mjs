#!/usr/bin/env node
/**
 * AI-bot renderer for ManTravel city pages.
 *
 * Why this exists:
 *   city.html is a static shell whose content is loaded by JS from Strapi.
 *   Search/LLM crawlers that do not execute JS see only placeholders.
 *
 * Safety model:
 *   - Listens on 127.0.0.1 only (nginx proxies AI-bot requests here).
 *   - Normal browser requests are never routed here by nginx. As a second
 *     guard, non-bot user agents receive the original static page unchanged.
 *   - Content is read live from the Strapi API on every request, so publishing
 *     in the admin panel is reflected without rebuilding or redeploying.
 *   - Any API/template error falls back to the original static page.
 *
 * Run:
 *   node scripts/bot-render-server.mjs
 *   API_BASE=https://worldtravelgo.cn node scripts/bot-render-server.mjs
 *
 * Env:
 *   HOST       default 127.0.0.1
 *   PORT       default 1338
 *   SITE_ROOT  default process.cwd()
 *   API_BASE   default http://127.0.0.1:1337
 *   SITE_ORIGIN default https://worldtravelgo.cn
 */

import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readFile, stat } from 'node:fs/promises';
import process from 'node:process';
import { buildTourSlugMap, slugifyTourTitle } from './lib/tour-slug.mjs';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 1338);
const SITE_ROOT = path.resolve(process.env.SITE_ROOT || process.cwd());
const API_BASE = (process.env.API_BASE || 'http://127.0.0.1:1337').replace(/\/+$/, '');
const SITE_ORIGIN = (process.env.SITE_ORIGIN || 'https://worldtravelgo.cn').replace(/\/+$/, '');

const require = createRequire(import.meta.url);
const marked = require(path.join(SITE_ROOT, 'js', 'vendor', 'marked.min.js'));

/** AI search/answer crawlers. Googlebot and Bingbot are deliberately absent. */
const BOT_UA =
  /(GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-SearchBot|Claude-User|PerplexityBot|Perplexity-User|CCBot|Google-Extended|Applebot-Extended|Meta-ExternalAgent|Bytespider|Amazonbot|cohere-ai|Diffbot|YouBot)/i;

let frontend = null;
let frontendStamp = '';

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function safeImageUrl(value) {
  const url = String(value == null ? '' : value).trim();
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  if (/^\/[^/]/.test(url)) return url;
  if (/^images\/[A-Za-z0-9._/-]+$/.test(url)) return url;
  return '';
}

/** Extract a plain object literal (`var NAME = {...}`) from a JS source file. */
function extractObjectLiteral(source, name) {
  const match = new RegExp(`(?:var|const|let)\\s+${name}\\s*=\\s*\\{`).exec(source);
  if (!match) throw new Error(`No se encontró ${name} en city.js`);

  const start = match.index + match[0].length - 1;
  let depth = 0;
  let quote = '';
  let escaped = false;

  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const literal = source.slice(start, i + 1);
        return vm.runInNewContext(`(${literal})`, Object.create(null));
      }
    }
  }
  throw new Error(`Objeto ${name} incompleto en city.js`);
}

async function loadFrontendData() {
  const [citySource, i18nSource] = await Promise.all([
    readFile(path.join(SITE_ROOT, 'js', 'city.js'), 'utf8'),
    readFile(path.join(SITE_ROOT, 'js', 'i18n.js'), 'utf8'),
  ]);

  const sandbox = Object.create(null);
  vm.createContext(sandbox);
  vm.runInContext(`${i18nSource}\n;globalThis.__TRANSLATIONS = TRANSLATIONS;`, sandbox, {
    timeout: 1000,
  });

  return {
    cityData: extractObjectLiteral(citySource, 'CITY_DATA'),
    toursData: extractObjectLiteral(citySource, 'TOURS_DATA'),
    translations: sandbox.__TRANSLATIONS && sandbox.__TRANSLATIONS.es,
  };
}

async function getFrontendData() {
  const [cityStat, i18nStat] = await Promise.all([
    stat(path.join(SITE_ROOT, 'js', 'city.js')),
    stat(path.join(SITE_ROOT, 'js', 'i18n.js')),
  ]);
  const stamp = `${cityStat.mtimeMs}:${i18nStat.mtimeMs}:${cityStat.size}:${i18nStat.size}`;
  if (frontend && stamp === frontendStamp) return frontend;

  frontend = await loadFrontendData();
  frontendStamp = stamp;
  return frontend;
}

function formatDuration(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return 'Itinerario a medida';
  if (/^0\.5\s*day$/i.test(raw)) return 'Medio día';
  const days = raw.match(/^(\d+)\s*(?:天|day|días?)$/i);
  if (days) return `${days[1]} ${days[1] === '1' ? 'día' : 'días'}`;
  return raw;
}

async function fetchJson(apiPath, timeoutMs = 8000) {
  const response = await fetch(`${API_BASE}${apiPath}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`API ${apiPath} -> ${response.status}`);
  return response.json();
}

function splitTourRoute(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return [];
  return text.split('→').map((part) => part.trim()).filter(Boolean);
}

function normalizeApiTour(item, fallbackImage) {
  const title = String(item.title || '').trim();
  const description = String(item.description || '').trim();
  const route = String(item.route || '').trim();
  const price = Number(item.price);
  const image = safeImageUrl(item.image) || safeImageUrl(item.cover && item.cover.url) || fallbackImage;
  return {
    id: item.documentId || item.id,
    title: title || 'Circuito privado por China',
    description,
    route,
    routeStops: splitTourRoute(route),
    duration: formatDuration(item.duration),
    highlights: Array.isArray(item.highlights) ? item.highlights : [],
    price: Number.isFinite(price) && price > 0 ? price : null,
    image,
    badge: String(item.badge || '').trim(),
    tag: String(item.tag || '').trim(),
  };
}

function normalizeStaticTour(item, fallbackImage) {
  return {
    id: item.id,
    title: (item.title && item.title.es) || '',
    description: (item.desc && item.desc.es) || '',
    route: (item.route && item.route.es) || '',
    routeStops: splitTourRoute((item.route && item.route.es) || ''),
    duration: item.days ? `${item.days} días` : 'Itinerario a medida',
    highlights: Array.isArray(item.highlights) ? item.highlights : [],
    price: Number.isFinite(Number(item.price)) && Number(item.price) > 0 ? Number(item.price) : null,
    image: fallbackImage,
    badge: String(item.badge || '').trim(),
    tag: String(item.tag || '').trim(),
  };
}

async function loadCityTours(slug, fallbackImage) {
  const query =
    '/api/tours?filters[destinations][dest_value][$eq]=' +
    encodeURIComponent(slug) +
    '&sort=sort_order:asc&pagination[limit]=20&locale=es';

  try {
    const json = await fetchJson(query);
    const items = Array.isArray(json.data) ? json.data : [];
    if (items.length) {
      return { tours: items.map((item) => normalizeApiTour(item, fallbackImage)), source: 'api' };
    }
  } catch (error) {
    console.warn(`[bot-render] ${slug}: API no disponible (${error.message})`);
  }

  const data = await getFrontendData();
  const staticTours = data.toursData[slug] || [];
  return {
    tours: staticTours.map((item) => normalizeStaticTour(item, fallbackImage)),
    source: 'static',
  };
}

async function fetchAllTours() {
  const json = await fetchJson('/api/tours?scope=all&pagination[limit]=100&locale=es');
  return Array.isArray(json.data) ? json.data : [];
}

function absoluteAssetUrl(value) {
  const safe = safeImageUrl(value);
  if (!safe) return `${SITE_ORIGIN}/images/beijing-1600.webp`;
  if (/^https?:\/\//i.test(safe)) return safe;
  if (safe.startsWith('/')) return `${SITE_ORIGIN}${safe}`;
  return `${SITE_ORIGIN}/${safe}`;
}

function stripHtml(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function sanitizeRichHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<(iframe|object|embed|form|input|button|link|meta)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed|form|input|button|link|meta)[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
    .replace(/\s(href|src)\s*=\s*"javascript:[^"]*"/gi, ' $1="#"')
    .replace(/\s(href|src)\s*=\s*'javascript:[^']*'/gi, " $1='#'")
    // The page hero already provides the single H1.
    .replace(/<h1(\s[^>]*)?>/gi, '<h2$1>')
    .replace(/<\/h1>/gi, '</h2>');
}

function buildTourJsonLd(tour, slug, canonical, image, description) {
  const graph = [
    {
      '@type': 'TouristTrip',
      name: tour.title,
      description,
      image,
      url: canonical,
      inLanguage: 'es',
      provider: { '@type': 'TravelAgency', name: 'ManTravel', url: `${SITE_ORIGIN}/` },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${SITE_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Circuitos', item: `${SITE_ORIGIN}/#tours` },
        { '@type': 'ListItem', position: 3, name: tour.title, item: canonical },
      ],
    },
  ];

  const price = Number(tour.price);
  if (Number.isFinite(price) && price > 0) {
    graph[0].offers = {
      '@type': 'Offer',
      price,
      priceCurrency: 'CNY',
      availability: 'https://schema.org/InStock',
    };
  }

  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2);
}

async function renderTourPage(tour, slug) {
  const data = await getFrontendData();
  const title = String(tour.title || 'Circuito privado por China').trim();
  const route = String(tour.route || '').trim();
  const description = String(tour.description || '').trim();
  const duration = formatDuration(tour.duration);
  const highlights = Array.isArray(tour.highlights) ? tour.highlights : [];
  const detailText = String(tour.detail || '').trim();
  const cjkCount = (detailText.match(/[㐀-鿿]/g) || []).length;
  const latinCount = (detailText.match(/[A-Za-zÁÉÍÓÚÜáéíóúüÑñ]/g) || []).length;
  const detailIsSpanish = detailText.length > 40 && cjkCount <= 5 && latinCount > cjkCount;
  const detailHtml = detailIsSpanish ? sanitizeRichHtml(marked.parse(detailText)) : '';
  const price = Number(tour.price);
  const image = absoluteAssetUrl(tour.image);
  const canonical = `${SITE_ORIGIN}/tour/${encodeURIComponent(slug)}/`;
  const metaDescription = (description || stripHtml(detailHtml) || `Circuito privado por China: ${title}.`).slice(0, 160);
  const priceHtml = Number.isFinite(price) && price > 0
    ? `<span class="sidebar-price-from">Desde</span><span class="sidebar-price-num">¥${escapeHtml(price.toLocaleString('es-ES'))}</span><span class="sidebar-price-per">/pax</span>`
    : '<span class="sidebar-price-from">Precio</span><span class="sidebar-price-num">A consultar</span>';
  const highlightsHtml = highlights.length
    ? `<ul class="tour-detail-highlights">${highlights
        .map((item) => `<li><span class="hl-dot"></span>${escapeHtml(item)}</li>`)
        .join('')}</ul>`
    : '';

  const content =
    '<section class="tour-detail-hero">' +
      `<div class="tour-detail-hero-bg" style="background-image:url('${escapeAttr(image)}')"></div>` +
      '<div class="tour-detail-hero-overlay"></div>' +
      '<div class="tour-detail-hero-content">' +
        `<div class="tour-detail-meta-row"><span class="tour-detail-duration-tag">${escapeHtml(duration)}</span></div>` +
        `<h1 class="tour-detail-title">${escapeHtml(title)}</h1>` +
        (route ? `<p class="tour-detail-route-hero">${escapeHtml(route)}</p>` : '') +
      '</div>' +
    '</section>' +
    '<div class="tour-detail-body container">' +
      '<div class="tour-detail-main">' +
        (description ? `<p class="tour-detail-desc">${escapeHtml(description)}</p>` : '') +
        highlightsHtml +
        (detailHtml ? `<div class="tour-detail-markdown">${detailHtml}</div>` : '') +
      '</div>' +
      '<aside class="tour-detail-sidebar">' +
        '<div class="tour-sidebar-card">' +
          `<div class="tour-sidebar-price">${priceHtml}</div>` +
          '<div class="tour-sidebar-info">' +
            `<div class="sidebar-info-row"><span class="sidebar-info-label">Duración</span><span class="sidebar-info-val">${escapeHtml(duration)}</span></div>` +
            (route ? `<div class="sidebar-info-row"><span class="sidebar-info-label">Ruta</span><span class="sidebar-info-val">${escapeHtml(route)}</span></div>` : '') +
            '<div class="sidebar-info-row"><span class="sidebar-info-label">Idioma</span><span class="sidebar-info-val">Guía bilingüe español-chino</span></div>' +
          '</div>' +
          '<a href="/#contact-qr" class="btn btn-primary tour-sidebar-cta">Solicitar propuesta</a>' +
          '<div class="tour-sidebar-qr">' +
            '<img src="/images/app.webp" alt="Código QR para contactar con ManTravel por WhatsApp" class="tour-sidebar-qr-img" width="340" height="340" loading="lazy" decoding="async" />' +
            '<p class="tour-sidebar-qr-tip">Escanea para contactar por WhatsApp</p>' +
          '</div>' +
        '</div>' +
      '</aside>' +
    '</div>' +
    '<section class="dest-detail-cta"><div class="container dest-detail-cta-inner">' +
      '<h2 class="dest-detail-cta-title">¿Listo para explorar China?</h2>' +
      '<p class="dest-detail-cta-desc">Cuéntanos tus fechas y preparamos una propuesta a medida, sin coste.</p><br>' +
      '<a href="/#contact-qr" class="btn btn-primary">Solicitar propuesta</a>' +
    '</div></section>' +
    '<footer class="footer"><div class="container footer-inner">' +
      '<div class="footer-brand"><span class="logo-icon" aria-hidden="true">&#9772;</span>' +
      '<span class="footer-logo-text">ManTravel</span>' +
      '<p>Viajes a China a medida.<br />Guías bilingües, conductores privados y atención 24/7.</p></div>' +
      '<div class="footer-contact"><h4>Contacto</h4>' +
      '<p><a href="mailto:travel@mantravel.cn">travel@mantravel.cn</a></p>' +
      '<p><a href="/faq/">Preguntas frecuentes</a></p>' +
      '<p><a href="/como-reservar/">Cómo reservar</a></p>' +
      '<p><a href="/blog/">Guías de viaje</a></p></div>' +
    '</div><div class="footer-bottom"><p>© 2026 ManTravel · Sitio oficial: worldtravelgo.cn</p></div></footer>';

  let html = await readFile(path.join(SITE_ROOT, 'tour.html'), 'utf8');
  html = html.replace(/<head>/i, '<head>\n  <base href="/" />');
  html = translateStaticText(html, data.translations);
  html = html.replace(
    /<div class="lang-dropdown" id="langSwitcher">[\s\S]*?<button class="nav-toggle"/,
    '<button class="nav-toggle"',
  );
  html = html.replace(
    /<script[^>]+src="(?:\.\/)?js\/(?:tour|i18n|lang-menu)\.js[^"]*"[^>]*><\/script>\s*/gi,
    '',
  );
  html = html.replace(
    /<script[^>]+src="(?:\.\/)?js\/vendor\/marked\.min\.js[^"]*"[^>]*><\/script>\s*/gi,
    '',
  );
  html = html.replace(
    /<script[^>]+src="\/?js\/analytics\.js[^"]*"[^>]*><\/script>\s*/gi,
    '',
  );
  html = html.replace(
    /<div id="tourContent" style="display:none;"><\/div>/,
    `<div id="tourContent">${content}</div>`,
  );
  html = html.replace(/<\/head>/i, '<style>#tourLoading{display:none!important}</style></head>');

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(`${title} | ManTravel`)}</title>`);
  html = setMeta(html, 'name="description"', metaDescription);
  html = setMeta(html, 'property="og:title"', `${title} | ManTravel`);
  html = setMeta(html, 'property="og:description"', metaDescription);
  html = setMeta(html, 'property="og:url"', canonical);
  html = setMeta(html, 'property="og:image"', image);
  html = setMeta(html, 'property="og:type"', 'product');
  const headExtras =
    `<link rel="canonical" href="${escapeAttr(canonical)}" />\n` +
    `<script type="application/ld+json">${buildTourJsonLd(tour, slug, canonical, image, metaDescription)}</script>\n`;
  html = html.replace(/<\/head>/i, `${headExtras}</head>`);

  return { html };
}

function setMeta(html, selector, value) {
  const escaped = escapeAttr(value);
  if (selector === 'title') {
    return html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(value)}</title>`);
  }
  const regex = new RegExp(
    `<meta\\s+${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+content="[^"]*"\\s*/?>`,
    'i',
  );
  return html.replace(regex, `<meta ${selector} content="${escaped}" />`);
}

function translateStaticText(html, translations) {
  if (!translations) return html;
  return html.replace(
    /<([a-zA-Z0-9]+)([^>]*\bdata-i18n="([^"]+)"[^>]*)>([^<]*)<\/\1>/g,
    (whole, tag, attrs, key, inner) => {
      const value = translations[key];
      return value ? `<${tag}${attrs}>${escapeHtml(value)}</${tag}>` : whole;
    },
  );
}

function tourPublicPath(tour) {
  const slug = slugifyTourTitle(tour.title) || `tour-${tour.id}`;
  return `/tour/${encodeURIComponent(slug)}/`;
}

function renderTourCard(tour) {
  const image = tour.image
    ? ` style="background-image:url('${escapeAttr(tour.image)}')"`
    : '';
  const badge = tour.badge
    ? `<span class="city-tour-badge">${escapeHtml(tour.badge)}</span>`
    : '';
  const highlights = tour.highlights.length
    ? `<div class="city-tour-highlights">${tour.highlights
        .map((item) => `<span>${escapeHtml(item)}</span>`)
        .join('')}</div>`
    : '';
  // Only show a route when it is a real multi-stop itinerary; single
  // fragments like "la Ciudad Prohibida" add noise to cards.
  const route = tour.route && tour.route.includes('→')
    ? `<div class="city-tour-route">${escapeHtml(tour.route)}</div>`
    : '';
  const description = tour.description
    ? `<div class="city-tour-desc">${escapeHtml(tour.description)}</div>`
    : '';
  const price = tour.price
    ? `<span class="from">Desde</span> <span class="amount">¥${escapeHtml(
        tour.price.toLocaleString('es-ES'),
      )}</span><span class="per">/pax</span>`
    : '<span class="from">Precio a consultar</span>';

  return (
    '<div class="city-tour-card">' +
    `<div class="city-tour-img"${image}>${badge}</div>` +
    '<div class="city-tour-body">' +
    `<div class="city-tour-meta"><span>🗓 ${escapeHtml(tour.duration)}</span></div>` +
    `<div class="city-tour-title">${escapeHtml(tour.title)}</div>` +
    route +
    description +
    highlights +
    '<div class="city-tour-footer">' +
    `<div class="city-tour-price">${price}</div>` +
    `<a href="${escapeAttr(tourPublicPath(tour))}" class="btn btn-sm">Ver Detalles</a>` +
    '</div></div></div>'
  );
}

function buildJsonLd(city, canonical, tours) {
  const graph = [
    {
      '@type': 'TouristDestination',
      name: city.name,
      description: city.sub,
      image: `${SITE_ORIGIN}/${city.img}`,
      url: canonical,
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${SITE_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: city.name, item: canonical },
      ],
    },
  ];

  if (tours.length) {
    graph.push({
      '@type': 'ItemList',
      name: `Circuitos en ${city.name}`,
      itemListElement: tours.map((tour, index) => {
        const item = {
          '@type': 'TouristTrip',
          name: tour.title,
          description: tour.description,
          url: `${SITE_ORIGIN}/tour.html?id=${encodeURIComponent(tour.id)}`,
          provider: { '@type': 'TravelAgency', name: 'ManTravel', url: `${SITE_ORIGIN}/` },
        };
        if (tour.image) item.image = tour.image.startsWith('http') ? tour.image : `${SITE_ORIGIN}/${tour.image}`;
        if (tour.price) {
          item.offers = {
            '@type': 'Offer',
            price: tour.price,
            priceCurrency: 'CNY',
            availability: 'https://schema.org/InStock',
          };
        }
        return { '@type': 'ListItem', position: index + 1, item };
      }),
    });
  }

  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2);
}

async function renderCityPage(slug, publicPath) {
  const data = await getFrontendData();
  const info = data.cityData[slug];
  if (!info) throw new Error(`Ciudad no soportada: ${slug}`);

  const city = {
    name: info.es || info.en || info.zh,
    sub: info.sub.es || info.sub.en || info.sub.zh || '',
    img: info.img || 'images/beijing.webp',
  };
  const { tours, source } = await loadCityTours(slug, city.img);
  const canonical = `${SITE_ORIGIN}${publicPath}`;
  const absoluteImage = `${SITE_ORIGIN}/${city.img}`;
  const description = `Circuitos privados en ${city.name}: ${city.sub}. Itinerarios a medida con guía bilingüe y conductor privado.`;

  let html = await readFile(path.join(SITE_ROOT, 'city.html'), 'utf8');
  // The AI URLs are /city/<slug>/; make every relative asset/link
  // resolve from the site root instead of /city/<slug>/.
  html = html.replace(/<head>/i, '<head>\n  <base href="/" />');
  // City detail JS must not run on the AI URL: it reads ?slug and would
  // re-render the page as Beijing. The server output is already complete.
  html = html.replace(
    /<script[^>]+src="(?:\.\/)?js\/city\.js[^"]*"[^>]*><\/script>\s*/gi,
    '',
  );
  html = html.replace(
    /<script[^>]+src="\/?js\/analytics\.js[^"]*"[^>]*><\/script>\s*/gi,
    '',
  );
  // The language switcher depends on city.js; on this static AI page it
  // would be a dead control. Keep the rest of the header intact.
  html = html.replace(
    /<div class="lang-dropdown" id="langSwitcher">[\s\S]*?<button class="nav-toggle"/,
    '<button class="nav-toggle"',
  );
  html = translateStaticText(html, data.translations);
  // Strings that have no data-i18n key in city.html.
  html = html.replace(
    /<span id="langLabel">[\s\S]*?<\/span>/,
    '<span id="langLabel">Español</span>',
  );
  html = html.replace(
    /<p>告诉我们您的旅行梦想，我们将为您量身定制<\/p>/,
    '<p>Cuéntanos tu viaje soñado y lo diseñamos a tu medida.</p>',
  );
  html = html.replace(/aria-label="菜单"/g, 'aria-label="Menú"');
  html = setMeta(html, 'name="description"', description);
  html = setMeta(html, 'property="og:title"', `${city.name} · ${data.translations.siteTitle}`);
  html = setMeta(html, 'property="og:description"', description);
  html = setMeta(html, 'property="og:url"', canonical);
  html = setMeta(html, 'property="og:image"', absoluteImage);
  html = html.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(`${city.name} · ${data.translations.siteTitle}`)}</title>`,
  );

  // Hero
  html = html.replace(
    /<section class="city-hero" id="cityHero">/,
    `<section class="city-hero" id="cityHero" style="background-image:url('${escapeAttr(city.img)}')">`,
  );
  html = html.replace(
    /(<h1 class="city-hero-title" id="cityName">)[\s\S]*?(<\/h1>)/,
    `$1${escapeHtml(city.name)}$2`,
  );
  html = html.replace(
    /(<p class="city-hero-sub" id="citySub">)[\s\S]*?(<\/p>)/,
    `$1${escapeHtml(city.sub)}$2`,
  );
  html = html.replace(/(<p class="city-hero-tag" id="cityTag">)[\s\S]*?(<\/p>)/, '$1DESTINO$2');

  // Section headings (the static page has Chinese defaults without data-i18n keys)
  html = html.replace(/(<p class="section-tag" id="toursTag">)[\s\S]*?(<\/p>)/, '$1CIRCUITOS$2');
  html = html.replace(
    /(<h2 class="section-title" id="toursTitle">)[\s\S]*?(<\/h2>)/,
    `$1${escapeHtml(`Circuitos en ${city.name}`)}$2`,
  );
  html = html.replace(
    /(<p class="section-desc" id="toursDesc">)[\s\S]*?(<\/p>)/,
    '$1Itinerarios privados y a medida para descubrir la ciudad con guía bilingüe.$2',
  );

  // Tour grid: replace skeleton cards up to the empty-state comment.
  const cards = tours.map(renderTourCard).join('');
  html = html.replace(
    /(<div class="city-tours-grid" id="cityToursGrid">)[\s\S]*?(<\/div>\s*<!-- 无线路提示 -->)/,
    `$1${cards}$2`,
  );
  html = html.replace(
    /(<div class="city-empty" id="cityEmpty" style="display:none;">)[\s\S]*?(<\/div>)/,
    '$1<p>No hay circuitos disponibles para esta ciudad. <a href="index.html#contact-qr">Contáctanos</a> para diseñar un viaje a medida.</p>$2',
  );

  // Canonical + JSON-LD. city.html has no canonical by default.
  const headExtras =
    `<link rel="canonical" href="${escapeAttr(canonical)}" />\n` +
    `<script type="application/ld+json">${buildJsonLd(city, canonical, tours)}</script>\n`;
  html = html.replace(/<\/head>/i, `${headExtras}</head>`);

  return { html, source, tourCount: tours.length };
}

function send(res, status, body, headers = {}, method = 'GET') {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(method === 'HEAD' ? undefined : body);
}

async function sendFallback(res, method, reason) {
  try {
    const html = await readFile(path.join(SITE_ROOT, 'city.html'), 'utf8');
    send(res, 200, html, {
      'X-Bot-Render': 'fallback',
      'Cache-Control': 'private, no-store',
      Vary: 'User-Agent',
      'X-Bot-Render-Reason': reason,
    }, method);
  } catch (error) {
    console.error(`[bot-render] no se pudo leer city.html: ${error.message}`);
    send(res, 503, 'Service unavailable', { 'Cache-Control': 'no-store' }, method);
  }
}

async function handleRequest(req, res) {
  const method = req.method || 'GET';
  let slug = '';

  if (method !== 'GET' && method !== 'HEAD') {
    send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' }, method);
    return;
  }

  try {
    const url = new URL(req.url, 'http://localhost');

    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, apiBase: API_BASE }));
      return;
    }

    // Semantic tour URL: /tour/<slug>/.
    const tourMatch = /^\/tour\/([a-z0-9-]+)\/?$/.exec(url.pathname);
    if (tourMatch) {
      const requestedSlug = tourMatch[1];
      const tours = await fetchAllTours();
      const slugs = buildTourSlugMap(tours);
      const match = [...slugs.entries()].find(([, value]) => value === requestedSlug);
      const tour = match
        ? tours.find((item) => String(item.documentId || item.id) === match[0])
        : null;
      if (!tour) {
        send(res, 404, 'Not found', { 'Cache-Control': 'no-store' }, method);
        return;
      }
      slug = requestedSlug;
      const { html } = await renderTourPage(tour, requestedSlug);
      console.log(`[bot-render] tour ${slug}: ${tour.title}`);
      send(res, 200, html, {
        'X-Bot-Render': 'tour',
        'Cache-Control': 'private, no-store',
      }, method);
      return;
    }

    // Legacy tour URL: 301 to the semantic URL. If the API is unavailable,
    // serve the existing JS shell so users can still use the page.
    if (url.pathname === '/tour.html') {
      const id = String(url.searchParams.get('id') || '').trim();
      if (id) {
        try {
          const tours = await fetchAllTours();
          const slugValue = buildTourSlugMap(tours).get(id);
          if (slugValue) {
            send(res, 301, '', {
              Location: `${SITE_ORIGIN}/tour/${encodeURIComponent(slugValue)}/`,
              'Cache-Control': 'public, max-age=300',
            }, method);
            return;
          }
        } catch (error) {
          console.warn(`[bot-render] tour redirect ${id}: ${error.message}`);
        }
      }
      const html = await readFile(path.join(SITE_ROOT, 'tour.html'), 'utf8');
      send(res, 200, html, {
        'X-Bot-Render': 'tour-fallback',
        'Cache-Control': 'no-cache',
      }, method);
      return;
    }

    // AI-facing clean URL: /city/<slug>/.
    // Not covered by the Cloudflare HTML cache rule, so it cannot poison
    // the user-facing /city.html?slug=... cache entry.
    const aiMatch = /^\/city\/([a-z0-9-]+)\/?$/.exec(url.pathname);
    if (aiMatch) {
      const requestedSlug = aiMatch[1];
      const frontendData = await getFrontendData();
      if (!frontendData.cityData[requestedSlug]) {
        send(res, 404, 'Not found', { 'Cache-Control': 'no-store' }, method);
        return;
      }
      slug = requestedSlug;
      const { html, source, tourCount } = await renderCityPage(slug, `/city/${slug}/`);
      console.log(`[bot-render] ai-city ${slug}: ${tourCount} tours (${source})`);
      send(res, 200, html, {
        'X-Bot-Render': `ai-city:${source}`,
        'Cache-Control': 'private, no-store',
      }, method);
      return;
    }

    if (url.pathname !== '/city.html') {
      send(res, 404, 'Not found', { 'Cache-Control': 'no-store' }, method);
      return;
    }

    const isBot = BOT_UA.test(req.headers['user-agent'] || '');
    const requestedSlug = String(url.searchParams.get('slug') || 'beijing').trim();
    const frontendData = await getFrontendData();
    slug = frontendData.cityData[requestedSlug] ? requestedSlug : 'beijing';

    if (!isBot) {
      // Defense in depth: nginx should never route normal users here.
      const html = await readFile(path.join(SITE_ROOT, 'city.html'), 'utf8');
      send(res, 200, html, { 'X-Bot-Render': 'passthrough', 'Cache-Control': 'no-store' }, method);
      return;
    }

    const { html, source, tourCount } = await renderCityPage(
      slug,
      `/city.html?slug=${encodeURIComponent(slug)}`,
    );
    console.log(`[bot-render] city ${slug}: ${tourCount} tours (${source})`);
    send(res, 200, html, {
      'X-Bot-Render': `city:${source}`,
      'Cache-Control': 'private, no-store',
      Vary: 'User-Agent',
    }, method);
  } catch (error) {
    console.error(`[bot-render] ${slug || '- '}: ${error.message}`);
    await sendFallback(res, method, error.message.slice(0, 120));
  }
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    console.error(`[bot-render] error no controlado: ${error.stack || error.message}`);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[bot-render] listening on http://${HOST}:${PORT}`);
  console.log(`[bot-render] site root: ${SITE_ROOT}`);
  console.log(`[bot-render] API base:  ${API_BASE}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`[bot-render] ${signal}, cerrando`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
