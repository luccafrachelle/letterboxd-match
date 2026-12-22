import test from 'node:test';
import assert from 'node:assert/strict';
import { withDetails } from '../src/lib/details.ts';

type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>;
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
const thumb = (source: string) => ({ thumbnail: { source, width: 300, height: 450 } });

/** Reemplaza fetch: el CDN de Letterboxd no tiene nada, salvo que el test diga otra cosa. */
function mock(h: { cdn?: Handler; wikidata?: Handler; wiki?: Handler }) {
  const calls = { cdn: 0, wikidata: 0, wiki: 0 };
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    const url = new URL(String(input));
    const kind = url.host === 'a.ltrbxd.com' ? 'cdn' : url.host === 'query.wikidata.org' ? 'wikidata' : 'wiki';
    calls[kind]++;
    return h[kind]?.(url, init) ?? new Response('', { status: 403 });
  }) as typeof fetch;
  return calls;
}
const film = (slug: string, title: string, year: number) => ({ title, year, url: `https://letterboxd.com/film/${slug}/` });
const cdn = () => ['https://a.ltrbxd.com/resized/film-poster/1/1-x.jpg'];
const sparql = (rows: [string, string][]) =>
  json({ results: { bindings: rows.map(([s, t]) => ({ s: { value: s }, title: { value: t } })) } });

test('usa el poster de Letterboxd si existe, sin consultar Wikipedia', async () => {
  const calls = mock({ cdn: () => new Response('', { headers: { 'content-type': 'image/jpeg' } }) });
  const [f] = await withDetails([film('t-cdn', 'X', 2000)], cdn);
  assert.equal(f.poster, cdn()[0]);
  assert.equal(calls.wiki, 0);
});

test('resuelve por identificador de Letterboxd en una sola consulta y acepta thumb.wikimedia.org', async () => {
  const calls = mock({
    wikidata: () => sparql([['t-achmed', 'Achmed'], ['t-hud', 'Hud']]),
    wiki: () => json({ query: { pages: [
      { title: 'Achmed', ...thumb('https://thumb.wikimedia.org/a.png?utm_source=x') },
      { title: 'Hud', ...thumb('https://upload.wikimedia.org/h.jpg') },
    ] } }),
  });
  const out = await withDetails([film('t-achmed', 'Achmed', 1926), film('t-hud', 'Hud', 1994)], cdn);
  assert.deepEqual(out.map((f) => f.poster), ['https://thumb.wikimedia.org/a.png', 'https://upload.wikimedia.org/h.jpg']);
  assert.deepEqual([calls.wikidata, calls.wiki], [1, 1]);
});

test('si Wikidata no la tiene, busca por título y prefiere la película a la novela', async () => {
  mock({
    wikidata: () => sparql([]),
    wiki: (u) => u.searchParams.get('list') === 'search'
      ? json({ query: { search: [{ title: 'Cuckoo (novel)' }, { title: 'Cuckoo (film)' }, { title: 'Cuckoo' }] } })
      : json({ query: { pages: [{ title: u.searchParams.get('titles'), ...thumb(`https://upload.wikimedia.org/${u.searchParams.get('titles')}.jpg`) }] } }),
  });
  const [f] = await withDetails([film('t-cuckoo', 'Cuckoo', 1975)], cdn);
  assert.equal(f.poster, 'https://upload.wikimedia.org/Cuckoo (film).jpg');
});

test('no toma la película homónima de otro año', async () => {
  mock({
    wikidata: () => sparql([]),
    wiki: () => json({ query: { search: [{ title: 'Drive (1997 film)' }] } }),
  });
  const [f] = await withDetails([film('t-drive', 'Drive', 2011)], cdn);
  assert.equal(f.poster, null);
});

test('una falla de red no queda guardada: la próxima comparación reintenta', async () => {
  const films = [film('t-retry', 'Retry', 2001)];
  mock({ wikidata: () => { throw new Error('caído'); }, wiki: () => { throw new Error('caído'); } });
  assert.equal((await withDetails(films, cdn))[0].poster, null);
  mock({
    wikidata: () => sparql([['t-retry', 'Retry']]),
    wiki: () => json({ query: { pages: [{ title: 'Retry', ...thumb('https://upload.wikimedia.org/r.jpg') }] } }),
  });
  assert.equal((await withDetails(films, cdn))[0].poster, 'https://upload.wikimedia.org/r.jpg');
});

const fact = (s: string, min?: string, director?: string) => ({
  s: { value: s }, ...(min && { min: { value: min } }), ...(director && { dirLabel: { value: director } }),
});
const jpg = () => new Response('', { headers: { 'content-type': 'image/jpeg' } });

test('trae duración y director aunque el poster sea de Letterboxd', async () => {
  mock({ cdn: jpg, wikidata: () => json({ results: { bindings: [fact('t-info', '133', 'Miloš Forman')] } }) });
  const [f] = await withDetails([film('t-info', 'Info', 1975)], cdn);
  assert.deepEqual([f.duration, f.director], [133, 'Miloš Forman']);
});

test('con varias versiones y directores: la duración más corta y cada director una vez', async () => {
  mock({ cdn: jpg, wikidata: () => json({ results: { bindings: [
    fact('t-multi', '196', 'Joel Coen'), fact('t-multi', '147', 'Joel Coen'),
    fact('t-multi', '196', 'Ethan Coen'), fact('t-multi', '147', 'Ethan Coen'),
  ] } }) });
  const [f] = await withDetails([film('t-multi', 'Multi', 1979)], cdn);
  assert.deepEqual([f.duration, f.director], [147, 'Joel Coen, Ethan Coen']);
});

test('sin datos en Wikidata, duración y director quedan vacíos', async () => {
  mock({ cdn: jpg, wikidata: () => sparql([]) });
  const [f] = await withDetails([film('t-nada', 'Nada', 1975)], cdn);
  assert.deepEqual([f.duration, f.director], [null, null]);
});

test('si Wikidata falla una vez, reintenta en la misma comparación', async () => {
  let n = 0;
  mock({ cdn: jpg, wikidata: () => (++n === 1 ? new Response('', { status: 502 }) : json({ results: { bindings: [fact('t-502', '100', 'Alguien')] } })) });
  const [f] = await withDetails([film('t-502', 'Falla', 1990)], cdn);
  assert.deepEqual([f.duration, f.director, n], [100, 'Alguien', 2]);
});

test('lo ya averiguado no se vuelve a pedir', async () => {
  const films = [film('t-memo', 'Memo', 1991)];
  mock({ cdn: jpg, wikidata: () => json({ results: { bindings: [fact('t-memo', '90', 'Alguien')] } }) });
  const first = await withDetails(films, cdn);
  const calls = mock({});
  assert.deepEqual(await withDetails(films, cdn), first);
  assert.deepEqual(calls, { cdn: 0, wikidata: 0, wiki: 0 });
});
