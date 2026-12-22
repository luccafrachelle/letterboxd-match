import { sharedCache } from './cache.ts';
import { withDetails } from './details.ts';
import { createGate, fetchList, type Film, type Gate, type ListResult, type OnProgress } from './letterboxd.ts';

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

/** Peli que está en todas las watchlists menos una. */
export interface AlmostFilm extends CommonFilm {
  /** Posición en `users` de a quién le falta. */
  missing: number;
}

export interface Profile {
  user: string;
  /** Nombre visible en Letterboxd (puede diferir del usuario). */
  name: string | null;
  avatar: string | null;
  /** Pelis en su watchlist. */
  total: number;
}

export interface CompareResult {
  /** Avisos si Letterboxd no dejó leer alguna watchlist completa. */
  warnings: string[];
  users: Profile[];
  /** Pelis que están en todas las watchlists. */
  common: CommonFilm[];
  /** Con 3 o más perfiles: las que le faltan a uno solo. */
  almost: AlmostFilm[];
  generatedAt: string;
}

const byTitle = (x: Film, y: Film) => x.title.localeCompare(y.title, 'es', { sensitivity: 'base' });

/** Cruza las watchlists por slug, el identificador único de cada peli en Letterboxd. */
export function matchFilms(lists: Film[][]): { common: Film[]; almost: (Film & { missing: number })[] } {
  const slugs = lists.map((films) => new Set(films.map((f) => f.slug)));
  const all = new Map(lists.flat().map((f) => [f.slug, f]));
  const common: Film[] = [];
  const almost: (Film & { missing: number })[] = [];
  for (const film of all.values()) {
    const missing = slugs.flatMap((s, i) => (s.has(film.slug) ? [] : [i]));
    if (!missing.length) common.push(film);
    else if (missing.length === 1 && lists.length > 2) almost.push({ ...film, missing: missing[0] });
  }
  return { common: common.sort(byTitle), almost: almost.sort(byTitle) };
}

const TTL_SECONDS = 10 * 60;

const watchlists = sharedCache<ListResult>('watchlist-v1');

async function cachedWatchlist(user: string, gate: Gate, onProgress?: OnProgress): Promise<ListResult> {
  const hit = await watchlists.get(user);
  if (hit) {
    onProgress?.(hit.pagesTotal, hit.pagesTotal);
    return hit;
  }
  const data = await fetchList(user, 'watchlist', onProgress, gate);
  // Lo incompleto no se guarda.
  if (data.pagesRead === data.pagesTotal) {
    await watchlists.set(user, data, TTL_SECONDS);
  }
  return data;
}

const partial = (user: string, r: ListResult) =>
  r.pagesRead < r.pagesTotal
    ? [`${user}: Letterboxd solo dejó leer ${r.pagesRead} de ${r.pagesTotal} páginas de la watchlist (${r.films.length} pelis).`]
    : [];

/** Pedidos a Letterboxd a la vez por comparación, sin importar cuántos perfiles sean. */
const PARALLEL_REQUESTS = 6;

export function readWatchlists(
  users: string[],
  onProgress?: (who: number, read: number, total: number) => void,
): Promise<ListResult[]> {
  const gate = createGate(PARALLEL_REQUESTS);
  return Promise.all(users.map((user, i) => cachedWatchlist(user, gate, (read, total) => onProgress?.(i, read, total))));
}

const publicFilm = ({ title, year, url, poster, duration, director }: CommonFilm): CommonFilm => ({ title, year, url, poster, duration, director });

/** Compara las watchlists de 2 a 4 usuarios ya normalizados (ver `parseUsers`). */
export async function compareUsers(
  users: string[],
  onProgress?: (who: number, read: number, total: number) => void,
): Promise<CompareResult> {
  const lists = await readWatchlists(users, onProgress);
  const { common, almost } = matchFilms(lists.map((l) => l.films));
  const films = await withDetails([...common, ...almost], (f) => f.posters);
  return {
    warnings: lists.flatMap((l, i) => partial(users[i], l)),
    users: lists.map((l, i) => ({ user: users[i], name: l.name, avatar: l.avatar, total: l.films.length })),
    common: films.slice(0, common.length).map(publicFilm),
    almost: films.slice(common.length).map((f, i) => ({ ...publicFilm(f), missing: almost[i].missing })),
    generatedAt: new Date().toISOString(),
  };
}
