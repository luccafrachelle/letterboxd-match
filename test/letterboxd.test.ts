import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchList } from '../src/lib/letterboxd.ts';

const pageHtml = (page: number, total: number) => `
  <section class="profile-header"></section>
  <ul><li class="griditem"><div data-item-name="Peli ${page} (2001)" data-item-slug="peli-${page}" data-item-link="/film/peli-${page}/"></div></li></ul>
  <a href="/ana/watchlist/page/${total}/">${total}</a>`;

/** Sirve una watchlist de `total` páginas y mide cuántas se piden a la vez. */
function serve(total: number, blocked: number[] = []) {
  const stats = { peak: 0, asked: [] as number[] };
  let open = 0;
  globalThis.fetch = (async (input: any) => {
    const page = Number(String(input).match(/page\/(\d+)/)?.[1] ?? 1);
    stats.asked.push(page);
    stats.peak = Math.max(stats.peak, ++open);
    await new Promise((r) => setTimeout(r, 400));
    open--;
    return blocked.includes(page) ? new Response('', { status: 403 }) : new Response(pageHtml(page, total));
  }) as typeof fetch;
  return stats;
}

test('lee de a 3 páginas y conserva el orden de la watchlist', async () => {
  const stats = serve(7);
  const r = await fetchList('ana', 'watchlist');
  assert.equal(stats.peak, 3);
  assert.deepEqual(r.films.map((f) => f.slug), [1, 2, 3, 4, 5, 6, 7].map((n) => `peli-${n}`));
  assert.deepEqual([r.pagesRead, r.pagesTotal], [7, 7]);
});

test('avisa el avance página a página', async () => {
  serve(4);
  const seen: number[][] = [];
  await fetchList('ana', 'watchlist', (read, total) => seen.push([read, total]));
  assert.deepEqual(seen, [[1, 4], [2, 4], [3, 4], [4, 4]]);
});

test('si Letterboxd bloquea, deja de pedir y devuelve lo leído', async () => {
  const stats = serve(20, [3]);
  const r = await fetchList('ana', 'watchlist');
  assert.equal(r.pagesTotal, 20);
  assert.equal(r.films.length, r.pagesRead);
  assert.ok(r.pagesRead < 20);
  assert.ok(stats.asked.length <= 6, `pidió ${stats.asked.length} páginas después del bloqueo`);
});

test('si un pedido queda colgado, lo corta y reintenta', async (t) => {
  t.mock.method(AbortSignal, 'timeout', () => {
    const c = new AbortController();
    setTimeout(() => c.abort(new DOMException('tardó', 'TimeoutError')), 50);
    return c.signal;
  });
  let calls = 0;
  globalThis.fetch = ((_: any, init?: RequestInit) => {
    if (++calls > 1) return Promise.resolve(new Response(pageHtml(1, 1)));
    return new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      setTimeout(() => reject(new Error('quedó colgado')), 1500);
    });
  }) as typeof fetch;
  assert.equal((await fetchList('ana', 'watchlist')).films.length, 1);
  assert.equal(calls, 2);
});
