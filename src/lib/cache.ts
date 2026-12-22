import { getCache } from '@vercel/functions';

/**
 * Caché compartida entre instancias en Vercel (en local vive en memoria).
 * Nunca hace fallar una comparación: si no responde, es como si estuviera vacía.
 */
export function sharedCache<T>(namespace: string) {
  const cache = () => getCache({ namespace });
  const get = async (key: string): Promise<T | null> => ((await cache().get(key).catch(() => null)) as T | null | undefined) ?? null;
  const set = async (key: string, value: T, ttlSeconds: number) => {
    await cache().set(key, value, { ttl: ttlSeconds }).catch((err) => console.warn('No se pudo guardar en caché:', err));
  };
  return {
    get,
    set,
    /** Los que están guardados, por clave. */
    async getMany(keys: string[]): Promise<Map<string, T>> {
      const found = new Map<string, T>();
      await Promise.all(
        keys.map(async (key) => {
          const value = await get(key);
          if (value !== null) found.set(key, value);
        }),
      );
      return found;
    },
  };
}
