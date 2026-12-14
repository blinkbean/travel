/**
 * Stable URL slugs for tours.
 *
 * Titles are the only public identifier in the current CMS schema, so the
 * slug is derived from the Spanish title. If an editor changes a title, the
 * old URL stops resolving; add a `slug` field to the tour schema when the
 * catalogue grows.
 */

export function slugifyTourTitle(value) {
  return String(value == null ? '' : value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Map documentId/id -> slug, disambiguating duplicate titles. */
export function buildTourSlugMap(tours) {
  const used = new Set();
  const map = new Map();

  for (const tour of tours) {
    const id = String(tour.documentId || tour.id || '');
    if (!id) continue;
    const base = slugifyTourTitle(tour.title) || `tour-${id}`;
    let slug = base;
    if (used.has(slug)) {
      slug = `${base}-${id.slice(0, 6)}`;
    }
    used.add(slug);
    map.set(id, slug);
  }

  return map;
}
