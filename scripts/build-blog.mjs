#!/usr/bin/env node
/**
 * Build blog pages from Markdown in content/blog/.
 *
 * Usage:
 *   node scripts/build-blog.mjs
 *
 * Outputs:
 *   blog/index.html
 *   blog/<slug>/index.html
 *
 * The generated HTML is static, so it is crawlable without JavaScript.
 */

import { createRequire } from 'node:module';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const require = createRequire(import.meta.url);
const PROJECT_DIR = process.cwd();
const CONTENT_DIR = path.join(PROJECT_DIR, 'content', 'blog');
const TEMPLATE_DIR = path.join(PROJECT_DIR, 'scripts', 'templates');
const BLOG_DIR = path.join(PROJECT_DIR, 'blog');
const SITE_URL = 'https://worldtravelgo.cn';
const OG_IMAGE = `${SITE_URL}/images/beijing-1600.webp`;

const marked = require(path.join(PROJECT_DIR, 'js', 'vendor', 'marked.min.js'));

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseFrontmatter(source) {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(source);
  if (!match) return { data: {}, body: source };

  const data = {};
  for (const line of match[1].split('\n')) {
    const item = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(line.trim());
    if (!item) continue;
    let value = item[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    data[item[1]] = value;
  }
  return { data, body: source.slice(match[0].length) };
}

function stripMarkdown(value) {
  return String(value)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`>#-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntities(value) {
  return String(value)
    .replace(/&#(\d+);/g, (_match, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function slugify(value) {
  return decodeEntities(String(value))
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function enhanceImages(html) {
  let index = 0;
  return html.replace(/<img\b([^>]*)>/g, (match, attrs) => {
    index += 1;
    if (index === 1) {
      return `<img${attrs} fetchpriority="high" decoding="async">`;
    }
    return `<img${attrs} loading="lazy" decoding="async">`;
  });
}

function addHeadingIds(html) {
  const seen = new Map();
  return html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (whole, level, inner) => {
    const text = stripMarkdown(decodeEntities(inner.replace(/<[^>]+>/g, ' ')));
    let id = slugify(text) || `seccion-${level}`;
    const count = seen.get(id) || 0;
    seen.set(id, count + 1);
    if (count > 0) id = `${id}-${count + 1}`;
    return `<h${level} id="${id}">${inner}</h${level}>`;
  });
}

function extractFirstImage(markdown) {
  const match = /!\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/.exec(markdown);
  if (!match) return null;
  const src = match[1];
  if (/^https?:\/\//.test(src)) return src;
  return `${SITE_URL}${src.startsWith('/') ? '' : '/'}${src}`;
}

function extractFaqs(markdown) {
  const start = markdown.indexOf('## Preguntas frecuentes');
  if (start === -1) return [];
  const rest = markdown.slice(start + '## Preguntas frecuentes'.length);
  const next = rest.search(/\n## /);
  const section = next === -1 ? rest : rest.slice(0, next);
  const parts = section.split(/\n### /).slice(1);
  return parts
    .map((part) => {
      const [questionLine, ...answerLines] = part.split('\n');
      const answer = stripMarkdown(answerLines.join('\n'));
      return {
        question: stripMarkdown(questionLine),
        answer: answer.slice(0, 700),
      };
    })
    .filter((item) => item.question && item.answer);
}

function renderJsonLd({ title, description, h1, slug, dateIso, author, faqs, image }) {
  const canonical = `${SITE_URL}/blog/${slug}/`;
  const graph = [
    {
      '@type': 'Article',
      headline: h1,
      description,
      image: [image || OG_IMAGE],
      datePublished: dateIso,
      dateModified: dateIso,
      inLanguage: 'es',
      author: { '@type': 'Organization', name: author },
      publisher: {
        '@type': 'Organization',
        name: 'ChinaCercana',
        logo: { '@type': 'ImageObject', url: `${SITE_URL}/images/favicon.svg` },
      },
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'Guías', item: `${SITE_URL}/blog/` },
        { '@type': 'ListItem', position: 3, name: title, item: canonical },
      ],
    },
  ];

  if (faqs.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faqs.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    });
  }

  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2);
}

function fillTemplate(template, vars) {
  return template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : '',
  );
}

async function main() {
  const articleTemplate = await fs.readFile(
    path.join(TEMPLATE_DIR, 'blog-article.html'),
    'utf8',
  );
  const indexTemplate = await fs.readFile(
    path.join(TEMPLATE_DIR, 'blog-index.html'),
    'utf8',
  );
  const files = (await fs.readdir(CONTENT_DIR))
    .filter((file) => file.endsWith('.md'))
    .sort();

  const articles = [];

  for (const file of files) {
    const source = await fs.readFile(path.join(CONTENT_DIR, file), 'utf8');
    const { data, body } = parseFrontmatter(source);
    const slug = (data.slug || file.replace(/\.md$/, '')).trim();
    if (!/^[a-z0-9-]+$/.test(slug)) {
      throw new Error(`Invalid slug "${slug}" in ${file}`);
    }

    const h1Match = /^#\s+(.+)$/m.exec(body);
    const h1 = h1Match ? h1Match[1].trim() : data.title;
    const markdown = h1Match ? body.replace(h1Match[0], '') : body;
    const html = addHeadingIds(enhanceImages(marked.parse(markdown)));
    const description = data.description || '';
    const author = data.author || 'Equipo editorial de ChinaCercana';
    const dateIso = data.last_updated || new Date().toISOString().slice(0, 10);
    const date = new Date(`${dateIso}T00:00:00Z`);
    const dateText = new Intl.DateTimeFormat('es-ES', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
    const wordCount = markdown.split(/\s+/).filter(Boolean).length;
    const readTime = Math.max(1, Math.ceil(wordCount / 220));
    const faqs = extractFaqs(markdown);
    const canonical = `${SITE_URL}/blog/${slug}/`;
    const ogImage = extractFirstImage(markdown) || OG_IMAGE;

    const page = fillTemplate(articleTemplate, {
      TITLE: escapeHtml(data.title || h1),
      DESCRIPTION: escapeHtml(description),
      CANONICAL: canonical,
      OG_IMAGE: escapeHtml(ogImage),
      DATE_ISO: dateIso,
      DATE_TEXT: escapeHtml(dateText),
      AUTHOR: escapeHtml(author),
      READ_TIME: String(readTime),
      H1: escapeHtml(h1),
      CONTENT: html,
      JSONLD: renderJsonLd({
        title: data.title || h1,
        description,
        h1,
        slug,
        dateIso,
        author,
        faqs,
        image: ogImage,
      }),
    });

    const outputDir = path.join(BLOG_DIR, slug);
    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(path.join(outputDir, 'index.html'), page, 'utf8');

    articles.push({
      slug,
      title: h1,
      description,
      dateIso,
      dateText,
      readTime,
    });
    console.log(`[blog] built /blog/${slug}/ (${wordCount} words, ${faqs.length} FAQs)`);
  }

  articles.sort((a, b) => (a.dateIso < b.dateIso ? 1 : -1));
  const cards = articles
    .map(
      (article) => `        <a class="blog-card" href="/blog/${article.slug}/">
          <p class="section-tag">GUÍA DE VIAJE</p>
          <h2>${escapeHtml(article.title)}</h2>
          <p>${escapeHtml(article.description)}</p>
          <span class="blog-card-meta">Leer guía · ${article.readTime} min →</span>
        </a>`,
    )
    .join('\n');

  await fs.mkdir(BLOG_DIR, { recursive: true });
  await fs.writeFile(
    path.join(BLOG_DIR, 'index.html'),
    fillTemplate(indexTemplate, { CARDS: cards }),
    'utf8',
  );
  console.log(`[blog] built /blog/ with ${articles.length} article(s)`);
}

main().catch((error) => {
  console.error(`[blog] failed: ${error.message}`);
  process.exitCode = 1;
});
