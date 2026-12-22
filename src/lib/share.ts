import { matchFilms, readWatchlists } from './compare.ts';

export interface ShareSide {
  name: string;
  avatar: string | null;
}

export interface ShareData {
  sides: ShareSide[];
  /** null si no se pudo saber con certeza: mejor sin número que con uno equivocado. */
  count: number | null;
}

/**
 * Lo que muestra la vista previa del link. WhatsApp y compañía esperan pocos segundos, así que pasado `ms`
 * sale sin fotos ni número. Quien comparte acaba de comparar: casi siempre está en caché.
 */
export async function shareData(users: string[], ms: number): Promise<ShareData> {
  const fallback: ShareData = { sides: users.map((name) => ({ name, avatar: null })), count: null };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  const lists = readWatchlists(users).catch(() => null);
  const ready = await Promise.race([lists, timeout]);
  clearTimeout(timer);
  if (!ready) return fallback;
  const complete = ready.every((l) => l.pagesRead === l.pagesTotal);
  return {
    sides: ready.map((l, i) => ({ name: l.name ?? users[i], avatar: l.avatar })),
    count: complete ? matchFilms(ready.map((l) => l.films)).common.length : null,
  };
}
