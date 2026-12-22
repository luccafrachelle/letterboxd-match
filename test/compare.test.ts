import test from 'node:test';
import assert from 'node:assert/strict';
import { GET } from '../src/pages/api/compare.ts';

const list = (user: string) => `<ul><li class="griditem"><div data-item-name="Una (2001)" data-item-slug="una" data-item-link="/film/una/"></div></li></ul>`;
const call = async (q: string) => {
  const res = (await GET({ url: new URL(`http://x/api/compare?${q}`) } as any)) as Response;
  return (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
};

test('manda el avance de cada perfil y al final el resultado', async () => {
  globalThis.fetch = (async (u: any) =>
    String(u).startsWith('https://letterboxd.com/') ? new Response(list('x')) : new Response(JSON.stringify({ results: { bindings: [] } }), { headers: { 'content-type': 'application/json' } })) as typeof fetch;
  const lines = await call('a=ana&b=beto');
  assert.deepEqual(lines.slice(0, -1).map((l) => [l.who, l.read, l.total]).sort(), [['a', 1, 1], ['b', 1, 1]]);
  assert.equal(lines.at(-1).result.watchlistCommon[0].title, 'Una');
});

test('un usuario que no existe llega como error legible', async () => {
  globalThis.fetch = (async () => new Response('', { status: 404 })) as typeof fetch;
  assert.match((await call('a=nadie1&b=nadie2')).at(-1).error, /No existe el usuario/);
});
