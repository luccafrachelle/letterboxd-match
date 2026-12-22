import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchList, normalizeUsername, parseFilmsPage, parseLastPage, parseProfile } from '../src/lib/letterboxd.ts';

// Recortes de páginas reales de Letterboxd (diciembre de 2026), con el usuario cambiado.
const page = (name: string) => readFileSync(new URL(`./fixtures/${name}.html`, import.meta.url), 'utf8');
const serve = (html: string) => {
  globalThis.fetch = (async () => new Response(html)) as typeof fetch;
};

test('lee título, año, link y rutas del poster', () => {
  const films = parseFilmsPage(page('watchlist'));
  assert.equal(films.length, 3);
  const cuckoo = films.find((f) => f.slug === 'one-flew-over-the-cuckoos-nest')!;
  assert.equal(cuckoo.title, "One Flew Over the Cuckoo's Nest");
  assert.equal(cuckoo.year, 1975);
  assert.equal(cuckoo.url, 'https://letterboxd.com/film/one-flew-over-the-cuckoos-nest/');
  assert.match(cuckoo.posters[0], /film-poster\/5\/1\/6\/0\/0\/51600-one-flew-over-the-cuckoos-nest-0-230-0-345-crop\.jpg\?v=\w+$/);
});

test('lee nombre, foto y cantidad de páginas', () => {
  const profile = parseProfile(page('watchlist'), 'prueba');
  assert.equal(profile.name, 'Perfil de Prueba');
  assert.match(profile.avatar!, /^https:\/\/a\.ltrbxd\.com\/resized\/avatar\/.*-0-220-0-220-crop/);
  assert.equal(parseLastPage(page('watchlist')), 10);
});

test('una watchlist vacía es válida', async () => {
  serve(page('watchlist-vacia'));
  const r = await fetchList('prueba', 'watchlist');
  assert.deepEqual([r.films.length, r.pagesRead, r.pagesTotal], [0, 1, 1]);
});

test('si Letterboxd cambia la página, avisa en vez de decir que está vacía', async () => {
  serve(page('watchlist').replaceAll('griditem', 'otro-nombre').replace(/<div class="pagination">[\s\S]*/, ''));
  await assert.rejects(fetchList('prueba', 'watchlist'), /cambió/);
});

test('acepta usuario, @usuario o link, y rechaza lo demás', () => {
  for (const s of ['Prueba', '@prueba', ' https://letterboxd.com/prueba/watchlist/ ']) assert.equal(normalizeUsername(s), 'prueba');
  for (const s of ['', 'a b', '../x']) assert.throws(() => normalizeUsername(s), /inválido/);
});
