import { cachedWatchlist, commonFilms } from './compare.ts';

export interface ShareSide {
  name: string;
  avatar: string | null;
}

export interface ShareData {
  a: ShareSide;
  b: ShareSide;
  /** null si no se pudo saber con certeza: mejor sin número que con uno equivocado. */
  count: number | null;
}

/**
 * Lo que muestra la vista previa del link. WhatsApp y compañía esperan pocos segundos, así que pasado `ms`
 * sale sin fotos ni número. Quien comparte acaba de comparar: casi siempre está en caché.
 */
export async function shareData(userA: string, userB: string, ms: number): Promise<ShareData> {
  const fallback: ShareData = { a: { name: userA, avatar: null }, b: { name: userB, avatar: null }, count: null };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  const lists = Promise.all([cachedWatchlist(userA), cachedWatchlist(userB)]).catch(() => null);
  const ready = await Promise.race([lists, timeout]);
  clearTimeout(timer);
  if (!ready) return fallback;
  const [a, b] = ready;
  const complete = a.pagesRead === a.pagesTotal && b.pagesRead === b.pagesTotal;
  return {
    a: { name: a.name ?? userA, avatar: a.avatar },
    b: { name: b.name ?? userB, avatar: b.avatar },
    count: complete ? commonFilms(a.films, b.films).length : null,
  };
}
