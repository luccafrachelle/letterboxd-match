import { getCache } from '@vercel/functions';
import { withDetails } from './details.ts';
import { fetchList, normalizeUsername, type Film, type ListResult, type OnProgress } from './letterboxd.ts';

export interface CommonFilm {
  title: string;
  year: number | null;
  url: string;
  /** Poster que carga (CDN de Letterboxd o Wikipedia), o null. */
  poster?: string | null;
  /** Minutos. */
  duration?: number | null;
  director?: string | null;
}

export interface CompareResult {
  /** Avisos si Letterboxd no dejó leer alguna watchlist completa. */
  warnings: string[];
  userA: string;
  userB: string;
  avatarA?: string | null;
  avatarB?: string | null;
  /** Nombre visible en Letterboxd (puede diferir del usuario). */
  nameA?: string | null;
  nameB?: string | null;
  watchlistTotalA: number;
  watchlistTotalB: number;
  /** Pelis que están en la watchlist de los dos → para ver juntos. */
  watchlistCommon: CommonFilm[];
  generatedAt: string;
}

const titleYearKey = (f: Film) => `${f.title.trim().toLowerCase()}|${f.year ?? ''}`;

/** Cruza por slug y, si no coincide, por título + año. */
export function commonFilms(a: Film[], b: Film[]): Film[] {
  const slugs = new Set(b.map((f) => f.slug));
  const titles = new Set(b.map(titleYearKey));
  return a
    .filter((f) => slugs.has(f.slug) || titles.has(titleYearKey(f)))
    .sort((x, y) => x.title.localeCompare(y.title, 'es', { sensitivity: 'base' }));
}

const TTL_SECONDS = 10 * 60;

/** Caché compartida entre instancias en Vercel; en local vive en memoria. Si falla, se lee de Letterboxd. */
export async function cachedWatchlist(user: string, onProgress?: OnProgress): Promise<ListResult> {
  const cache = getCache({ namespace: 'watchlist-v1' });
  const hit = (await cache.get(user).catch(() => null)) as ListResult | null | undefined;
  if (hit) {
    onProgress?.(hit.pagesTotal, hit.pagesTotal);
    return hit;
  }
  const data = await fetchList(user, 'watchlist', onProgress);
  // Lo incompleto no se guarda.
  if (data.pagesRead === data.pagesTotal) {
    await cache.set(user, data, { ttl: TTL_SECONDS }).catch((err) => console.warn('No se pudo guardar en caché:', err));
  }
  return data;
}

const partial = (user: string, r: ListResult) =>
  r.pagesRead < r.pagesTotal
    ? [`${user}: Letterboxd solo dejó leer ${r.pagesRead} de ${r.pagesTotal} páginas de la watchlist (${r.films.length} pelis).`]
    : [];

export async function compareUsers(
  rawA: string,
  rawB: string,
  onProgress?: (who: 'a' | 'b', read: number, total: number) => void,
): Promise<CompareResult> {
  const userA = normalizeUsername(rawA);
  const userB = normalizeUsername(rawB);
  const [a, b] = await Promise.all([
    cachedWatchlist(userA, (read, total) => onProgress?.('a', read, total)),
    cachedWatchlist(userB, (read, total) => onProgress?.('b', read, total)),
  ]);
  return {
    warnings: [...partial(userA, a), ...partial(userB, b)],
    userA,
    userB,
    avatarA: a.avatar,
    avatarB: b.avatar,
    nameA: a.name,
    nameB: b.name,
    watchlistTotalA: a.films.length,
    watchlistTotalB: b.films.length,
    watchlistCommon: (await withDetails(commonFilms(a.films, b.films), (f) => f.posters)).map((f) => ({
      title: f.title,
      year: f.year,
      url: f.url,
      poster: f.poster,
      duration: f.duration,
      director: f.director,
    })),
    generatedAt: new Date().toISOString(),
  };
}
