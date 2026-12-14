#!/usr/bin/env node
/**
 * Generate sitemap.xml from published Strapi content.
 *
 * Usage:
 *   node scripts/generate-sitemap.mjs
 *   SITE_URL=https://worldtravelgo.cn node scripts/generate-sitemap.mjs
 *
 * Run this before deploying whenever tours/destinations change.
 */

import { readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { buildTourSlugMap } from './lib/tour-slug.mjs';

const SITE_URL = (process.env.SITE_URL || 'https://worldtravelgo.cn').replace(/\/+$/, '');
const API_URL = (process.env.API_URL || SITE_URL).replace(/\/+$/, '');
const OUTPUT = process.env.SITEMAP_OUTPUT
  ? path.resolve(process.env.SITEMAP_OUTPUT)
  : path.resolve(process.cwd(), 'sitemap.xml');
const BLOG_DIR = path.resolve(process.cwd(), 'blog');

const CITY_SLUGS = [
  'beijing',
  'shanghai',
  'guilin',
  'chengdu',
  'zhangjiajie',
  'lhasa',
  'xian',
];

const STATIC_PAGES = [
  { path: '/', changefreq: 'weekly', priority: '1.0' },
  { path: '/blog/', changefreq: 'weekly', priority: '0.7' },
  { path: '/faq/', changefreq: 'monthly', priority: '0.6' },
  { path: '/como-reservar/', changefreq: 'monthly', priority: '0.6' },
  { path: '/transporte/', changefreq: 'monthly', priority: '0.6' },
  { path: '/privacy/', changefreq: 'yearly', priority: '0.3' },
  { path: '/notices.html', changefreq: 'weekly', priority: '0.5' },
];

async function addBlogPages(list, seen) {
  let entries;
  try {
    entries = await readdir(BLOG_DIR, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = path.join(BLOG_DIR, entry.name, 'index.html');
    try {
      const info = await stat(file);
      addUrl(list, seen, {
        path: `/blog/${entry.name}/`,
        lastmod: lastmod(info.mtime),
        changefreq: 'monthly',
        priority: '0.7',
      });
    } catch {
      // Skip directories that do not contain a generated article.
    }
  }
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function lastmod(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

async function fetchJson(pathname) {
  const url = `${API_URL}${pathname}`;
  const res = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    throw new Error(`GET ${url} -> ${res.status} ${res.statusText}`);
  }
  return res.json();
}

function addUrl(list, seen, entry) {
  const loc = `${SITE_URL}${entry.path}`;
  if (seen.has(loc)) return;
  seen.add(loc);
  list.push({ loc, ...entry });
}

function renderUrl(entry) {
  const lines = [`  <url>`, `    <loc>${xmlEscape(entry.loc)}</loc>`];
  if (entry.lastmod) lines.push(`    <lastmod>${entry.lastmod}</lastmod>`);
  if (entry.changefreq) lines.push(`    <changefreq>${entry.changefreq}</changefreq>`);
  if (entry.priority) lines.push(`    <priority>${entry.priority}</priority>`);
  lines.push(`  </url>`);
  return lines.join('\n');
}

async function main() {
  console.log(`[sitemap] API: ${API_URL}`);
  console.log(`[sitemap] output: ${OUTPUT}`);

  const [toursResponse, destinationsResponse] = await Promise.all([
    fetchJson('/api/tours?scope=all&pagination[limit]=100&locale=es'),
    fetchJson('/api/destinations?pagination[limit]=100&locale=es'),
  ]);

  const tours = Array.isArray(toursResponse.data) ? toursResponse.data : [];
  const destinations = Array.isArray(destinationsResponse.data) ? destinationsResponse.data : [];

  const entries = [];
  const seen = new Set();

  for (const page of STATIC_PAGES) {
    addUrl(entries, seen, {
      path: page.path,
      changefreq: page.changefreq,
      priority: page.priority,
    });
  }

  await addBlogPages(entries, seen);

  for (const slug of CITY_SLUGS) {
    // Canonical city URL: fully rendered HTML at /city/<slug>/.
    // /city.html?slug=... remains available for users and old links,
    // but its canonical (set in city.js) points here.
    addUrl(entries, seen, {
      path: `/city/${encodeURIComponent(slug)}/`,
      changefreq: 'weekly',
      priority: '0.8',
    });
  }

  const tourSlugs = buildTourSlugMap(tours);
  for (const tour of tours) {
    const id = tour.documentId || tour.id;
    if (!id) continue;
    const slug = tourSlugs.get(String(id));
    if (!slug) continue;
    addUrl(entries, seen, {
      path: `/tour/${encodeURIComponent(slug)}/`,
      lastmod: lastmod(tour.updatedAt),
      changefreq: 'weekly',
      priority: '0.9',
    });
  }

  for (const destination of destinations) {
    const slug = destination.dest_value;
    if (!slug) continue;
    addUrl(entries, seen, {
      path: `/destination.html?slug=${encodeURIComponent(slug)}`,
      lastmod: lastmod(destination.updatedAt),
      changefreq: 'weekly',
      priority: '0.8',
    });
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(renderUrl),
    '</urlset>',
    '',
  ].join('\n');

  await writeFile(OUTPUT, xml, 'utf8');
  console.log(
    `[sitemap] wrote ${entries.length} URLs (${tours.length} tours, ${destinations.length} destinations)`,
  );
}

main().catch((error) => {
  console.error(`[sitemap] failed: ${error.message}`);
  process.exitCode = 1;
});
