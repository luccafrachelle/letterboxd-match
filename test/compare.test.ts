import test from 'node:test';
import assert from 'node:assert/strict';
import { matchFilms } from '../src/lib/compare.ts';
import { parseUsers, type Film } from '../src/lib/letterboxd.ts';
import { GET } from '../src/pages/api/compare.ts';

const film = (slug: string, title = slug): Film => ({ slug, title, year: 2001, url: `https://letterboxd.com/film/${slug}/`, rating: null, posters: [] });
const lists = (...slugs: string[]) => slugs.map((s) => [...s].map((c) => film(c)));
const slugs = (films: Film[]) => films.map((f) => f.slug).join('');

test('con dos perfiles: las de los dos, sin "falta uno"', () => {
  const r = matchFilms(lists('xyz', 'yzw'));
  assert.equal(slugs(r.common), 'yz');
  assert.deepEqual(r.almost, []);
});

test('con tres: las de todos y, aparte, las que le faltan a uno solo', () => {
  const r = matchFilms(lists('abc', 'abd', 'aec'));
  assert.equal(slugs(r.common), 'a');
  assert.deepEqual(r.almost.map((f) => [f.slug, f.missing]), [['b', 2], ['c', 1]]);
});

test('dos películas distintas con igual título y año no se confunden', () => {
  assert.deepEqual(matchFilms([[film('monster-2023', 'Monster')], [film('monster-2023-1', 'Monster')]]).common, []);
});

test('lee de 2 a 4 usuarios, ignora los vacíos y rechaza repetidos', () => {
  const parse = (q: string) => parseUsers(new URLSearchParams(q));
  assert.deepEqual(parse('a=Ana&b=@beto&c=&d=caro'), ['ana', 'beto', 'caro']);
  assert.throws(() => parse('a=ana'), /dos usuarios/);
  assert.throws(() => parse('a=ana&b=ANA'), /dos veces/);
});

/** Watchlists de una letra por peli; `pages` repite la primera página para medir la carga. */
function serve(users: Record<string, string>, pages = 1) {
  const stats = { open: 0, peak: 0, wikidata: 0 };
  globalThis.fetch = (async (u: any) => {
    const user = String(u).match(/^https:\/\/letterboxd\.com\/(\w+)\//)?.[1];
    if (String(u).includes('wikidata')) stats.wikidata++;
    if (!user) return new Response(JSON.stringify({ results: { bindings: [] } }), { headers: { 'content-type': 'application/json' } });
    stats.peak = Math.max(stats.peak, ++stats.open);
    await new Promise((r) => setTimeout(r, pages > 1 ? 350 : 5));
    stats.open--;
    if (!(user in users)) return new Response('', { status: 404 });
    const items = [...users[user]].map((c) => `<li class="griditem"><div data-item-name="${c} (2001)" data-item-slug="${c}" data-item-link="/film/${c}/"></div></li>`);
    return new Response(`<ul>${items.join('')}</ul><a href="/${user}/watchlist/page/${pages}/"></a>`);
  }) as typeof fetch;
  return stats;
}
const call = async (q: string) => {
  const res = (await GET({ url: new URL(`http://x/api/compare?${q}`) } as any)) as Response;
  return (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
};

test('manda el avance de cada perfil y al final el resultado', async () => {
  const stats = serve({ ana: 'xy', beto: 'yz', caro: 'yx' });
  const lines = await call('a=ana&b=beto&c=caro');
  assert.deepEqual(lines.slice(0, -1).map((l) => [l.who, l.read, l.total]).sort(), [[0, 1, 1], [1, 1, 1], [2, 1, 1]]);
  const { result } = lines.at(-1);
  assert.deepEqual(result.users.map((u: any) => [u.user, u.total]), [['ana', 2], ['beto', 2], ['caro', 2]]);
  assert.deepEqual(result.common.map((f: any) => f.title), ['y']);
  assert.deepEqual(result.almost.map((f: any) => [f.title, f.missing]), [['x', 1]]);
  assert.equal(stats.wikidata, 1, 'una sola consulta por comparación');
});

test('un usuario que no existe llega como error legible', async () => {
  serve({ ana: 'x' });
  assert.match((await call('a=ana&b=nadie')).at(-1).error, /No existe el usuario "nadie"/);
});

test('con cuatro perfiles no pide más de 6 páginas a la vez', async () => {
  const stats = serve({ g1: 'x', g2: 'x', g3: 'x', g4: 'x' }, 4);
  const lines = await call('a=g1&b=g2&c=g3&d=g4');
  assert.equal(lines.at(-1).result.common.length, 1);
  assert.ok(stats.peak <= 6 && stats.peak >= 4, `pico de ${stats.peak}`);
});
