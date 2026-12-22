// Resuelve un poster que cargue de verdad para cada peli:
// 1) el CDN de imágenes de Letterboxd (URL armada con id + slug). Falta en ~1 de cada 4 pelis;
// 2) Wikidata guarda el identificador de Letterboxd (propiedad P6127): de ahí sale el artículo
//    exacto de Wikipedia y su imagen. Se consulta de a lotes;
// 3) si Wikidata no la tiene, búsqueda por título en Wikipedia.
import type { CommonFilm } from './compare.ts';

const WIKI_API = 'https://en.wikipedia.org/w/api.php';
const SPARQL = 'https://query.wikidata.org/sparql';
const HEADERS = { 'User-Agent': 'letterboxd-match/1.0 (https://github.com/luccafrachelle/letterboxd-match)' };
const TTL_MS = 24 * 60 * 60 * 1000;
const CONCURRENCY = 8;
/** Máximo de títulos por consulta que acepta la API de Wikipedia. */
const BATCH = 50;

/** Solo se guardan los posters encontrados: un "no encontré" puede ser una falla pasajera. */
const cache = new Map<string, { at: number; url: string }>();

const fetchWithTimeout = (url: string, init: RequestInit = {}, ms = 6000) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(ms) });

async function fetchJson(url: string, init: RequestInit = {}): Promise<any> {
  const res = await fetchWithTimeout(url, { ...init, headers: { ...HEADERS, ...init.headers } });
  if (!res.ok) throw new Error(`${res.status} en ${new URL(url).host}`);
  return res.json();
}

async function mapLimit<T>(items: T[], fn: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
}

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += BATCH) out.push(items.slice(i, i + BATCH));
  return out;
}

async function firstExisting(candidates: string[]): Promise<string | null> {
  for (const url of candidates) {
    try {
      const res = await fetchWithTimeout(url, { method: 'HEAD' });
      if (res.ok && (res.headers.get('content-type') ?? '').startsWith('image/')) return url;
    } catch {
      // Se prueba la siguiente.
    }
  }
  return null;
}

/** Imagen principal de cada artículo (título → URL). */
async function articleImages(titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await Promise.all(
    chunks(titles).map(async (batch) => {
      const q = new URLSearchParams({
        action: 'query', format: 'json', formatversion: '2', prop: 'pageimages', piprop: 'thumbnail',
        pithumbsize: '460', pilimit: String(BATCH), pilicense: 'any', titles: batch.join('|'),
      });
      const data = await fetchJson(`${WIKI_API}?${q}`);
      for (const page of data?.query?.pages ?? []) {
        const src: string | undefined = page.thumbnail?.source;
        if (src && /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(src)) out.set(page.title, src.split('?')[0]);
      }
    }),
  );
  return out;
}

const slugOf = (url: string) => url.match(/\/film\/([a-z0-9-]+)\/?$/)?.[1] ?? null;

/** Slug de Letterboxd → poster, vía Wikidata. */
async function wikidataPosters(slugs: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!slugs.length) return out;
  const query = `SELECT ?s ?title WHERE {
    VALUES ?s { ${slugs.map((s) => `"${s}"`).join(' ')} }
    ?film wdt:P6127 ?s .
    ?article schema:about ?film ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title .
  }`;
  const data = await fetchJson(SPARQL, {
    method: 'POST',
    headers: { Accept: 'application/sparql-results+json' },
    body: new URLSearchParams({ query }),
  });
  const rows: { s: { value: string }; title: { value: string } }[] = data?.results?.bindings ?? [];
  const images = await articleImages([...new Set(rows.map((r) => r.title.value))]);
  for (const r of rows) {
    const img = images.get(r.title.value);
    if (img) out.set(r.s.value, img);
  }
  return out;
}

const norm = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** El artículo de la peli: "(2012 film)", después "(film)", después el título solo. Nunca la novela ni otro año. */
function pickArticle(hits: string[], title: string, year: number | null): string | null {
  const rank = (hit: string) => {
    const m = hit.match(/^(.*?)(?:\s*\(([^()]*)\))?$/);
    if (norm(hit) === norm(title)) return 3;
    if (!m || norm(m[1]) !== norm(title)) return 0;
    const note = m[2] ?? '';
    if (!/\bfilm\b/.test(note)) return 0;
    const noteYear = note.match(/\b\d{4}\b/)?.[0];
    if (!noteYear) return 2;
    return Number(noteYear) === year ? 1 : 0;
  };
  return hits.filter(rank).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

async function searchPoster(title: string, year: number | null): Promise<string | null> {
  const q = new URLSearchParams({
    action: 'query', format: 'json', list: 'search', srlimit: '8', srsearch: `${title} ${year ?? ''} film`,
  });
  const data = await fetchJson(`${WIKI_API}?${q}`);
  const hits: string[] = (data?.query?.search ?? []).map((h: { title: string }) => h.title);
  const article = pickArticle(hits, title, year);
  return article ? ((await articleImages([article])).get(article) ?? null) : null;
}

/** Devuelve las pelis con `poster` resuelto (o null si no se encontró ninguno). */
export async function withPosters<T extends CommonFilm>(
  films: T[],
  candidatesOf: (f: T) => string[],
): Promise<(T & { poster: string | null })[]> {
  const found = new Map<string, string>();
  const save = (f: T, url: string | null | undefined) => {
    if (!url) return;
    found.set(f.url, url);
    cache.set(f.url, { at: Date.now(), url });
  };
  const missing = () => films.filter((f) => !found.has(f.url));

  for (const f of films) {
    const hit = cache.get(f.url);
    if (hit && Date.now() - hit.at < TTL_MS) found.set(f.url, hit.url);
  }

  await mapLimit(missing(), async (f) => save(f, await firstExisting(candidatesOf(f))));

  try {
    const slugs = missing().map((f) => slugOf(f.url)).filter((s) => s !== null);
    const bySlug = await wikidataPosters(slugs);
    for (const f of missing()) save(f, bySlug.get(slugOf(f.url) ?? ''));
  } catch (err) {
    console.warn('Wikidata no respondió, se busca por título:', err);
  }

  await mapLimit(missing(), async (f) => {
    try {
      save(f, await searchPoster(f.title, f.year));
    } catch (err) {
      console.warn(`Sin poster para "${f.title}":`, err);
    }
  });

  return films.map((f) => ({ ...f, poster: found.get(f.url) ?? null }));
}
