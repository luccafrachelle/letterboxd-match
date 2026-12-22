// Completa cada peli con duración, director (de Wikidata) y un poster que cargue de verdad:
// 1) el CDN de imágenes de Letterboxd (URL armada con id + slug). Falta en ~1 de cada 4 pelis;
// 2) Wikidata guarda el identificador de Letterboxd (propiedad P6127): de ahí sale el artículo
//    exacto de Wikipedia y su imagen. Se consulta de a lotes;
// 3) si Wikidata no la tiene, búsqueda por título en Wikipedia.
import { sharedCache } from './cache.ts';
import type { CommonFilm } from './compare.ts';

const WIKI_API = 'https://en.wikipedia.org/w/api.php';
const SPARQL = 'https://query.wikidata.org/sparql';
const HEADERS = { 'User-Agent': 'letterboxd-match/1.0 (https://github.com/luccafrachelle/letterboxd-match)' };
const DAY = 24 * 60 * 60;
const CONCURRENCY = 8;
/** Máximo de títulos por consulta que acepta la API de Wikipedia. */
const BATCH = 50;

/** Por link de la peli. Solo se guardan los posters encontrados: un "no encontré" puede ser una falla pasajera. */
const posterCache = sharedCache<string>('poster-v1');

const fetchWithTimeout = (url: string, init: RequestInit = {}, ms = 6000) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(ms) });

async function fetchJson(url: string, init: RequestInit = {}, ms?: number): Promise<any> {
  const res = await fetchWithTimeout(url, { ...init, headers: { ...HEADERS, ...init.headers } }, ms);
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

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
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
    chunks(titles, BATCH).map(async (batch) => {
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

interface Facts {
  /** Título del artículo en la Wikipedia en inglés. */
  article: string | null;
  duration: number | null;
  director: string | null;
}

const factsCache = sharedCache<Facts>('facts-v1');

async function queryFacts(slugs: string[]): Promise<Map<string, Facts>> {
  // Duración: solo valores en minutos (Q7727). "mul" es la etiqueta común a todos los idiomas.
  const query = `SELECT ?s ?title ?min ?dirLabel WHERE {
    VALUES ?s { ${slugs.map((s) => `"${s}"`).join(' ')} }
    ?film wdt:P6127 ?s .
    OPTIONAL { ?article schema:about ?film ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title . }
    OPTIONAL {
      ?film p:P2047 ?st . ?st a wikibase:BestRank ; psv:P2047 ?v .
      ?v wikibase:quantityAmount ?min ; wikibase:quantityUnit wd:Q7727 .
    }
    OPTIONAL { ?film wdt:P57 ?dir . }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "es,en,mul,fr,pt,it,de". }
  }`;
  const data = await fetchJson(SPARQL, {
    method: 'POST',
    headers: { Accept: 'application/sparql-results+json' },
    body: new URLSearchParams({ query }),
  }, 3500);
  const rows: Record<string, { value: string } | undefined>[] = data?.results?.bindings ?? [];
  const out = new Map<string, Facts>();
  for (const slug of slugs) {
    const own = rows.filter((r) => r.s?.value === slug);
    // Con varias versiones (cine, extendida) vale la más corta.
    const minutes = own.map((r) => Math.round(Number(r.min?.value))).filter((n) => n > 0);
    // Sin etiqueta, Wikidata devuelve el código (Q123): se descarta.
    const directors = [...new Set(own.map((r) => r.dirLabel?.value))].filter((d) => d && !/^Q\d+$/.test(d));
    out.set(slug, {
      article: own.find((r) => r.title)?.title?.value ?? null,
      duration: minutes.length ? Math.min(...minutes) : null,
      director: directors.join(', ') || null,
    });
  }
  return out;
}

/** Datos de Wikidata por slug de Letterboxd. Suele tardar 1 s, pero a veces no contesta: se reintenta una vez. Si no responde, las pelis quedan sin datos y no se guarda nada. */
async function filmFacts(slugs: string[]): Promise<Map<string, Facts>> {
  const out = await factsCache.getMany(slugs);
  await mapLimit(chunks(slugs.filter((s) => !out.has(s)), 150), async (batch) => {
    try {
      const found = await queryFacts(batch).catch(() => queryFacts(batch));
      await Promise.all([...found].map(([slug, facts]) => {
        out.set(slug, facts);
        // Lo que falta puede completarse en Wikidata: se vuelve a mirar al día siguiente.
        return factsCache.set(slug, facts, facts.duration && facts.director ? 30 * DAY : DAY);
      }));
    } catch (err) {
      console.warn('Wikidata no respondió:', err);
    }
  });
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

type Details = { poster: string | null; duration: number | null; director: string | null };

/** Devuelve las pelis con poster, duración y director (null lo que no se encontró). */
export async function withDetails<T extends CommonFilm>(
  films: T[],
  candidatesOf: (f: T) => string[],
): Promise<(T & Details)[]> {
  const found = await posterCache.getMany(films.map((f) => f.url));
  const known = new Set(found.keys());
  const save = (f: T, url: string | null | undefined) => {
    if (url) found.set(f.url, url);
  };
  const missing = () => films.filter((f) => !found.has(f.url));

  const [facts] = await Promise.all([
    filmFacts(films.map((f) => slugOf(f.url)).filter((s) => s !== null)),
    mapLimit(missing(), async (f) => save(f, await firstExisting(candidatesOf(f)))),
  ]);
  const factsOf = (f: T) => facts.get(slugOf(f.url) ?? '');

  try {
    const articles = missing().map((f) => factsOf(f)?.article).filter((t) => t != null);
    const images = await articleImages(articles);
    for (const f of missing()) save(f, images.get(factsOf(f)?.article ?? ''));
  } catch (err) {
    console.warn('Wikipedia no respondió:', err);
  }

  await mapLimit(missing(), async (f) => {
    try {
      save(f, await searchPoster(f.title, f.year));
    } catch (err) {
      console.warn(`Sin poster para "${f.title}":`, err);
    }
  });

  await Promise.all([...found].filter(([key]) => !known.has(key)).map(([key, url]) => posterCache.set(key, url, 7 * DAY)));

  return films.map((f) => ({
    ...f,
    poster: found.get(f.url) ?? null,
    duration: factsOf(f)?.duration ?? null,
    director: factsOf(f)?.director ?? null,
  }));
}
