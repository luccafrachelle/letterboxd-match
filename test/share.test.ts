import test from 'node:test';
import assert from 'node:assert/strict';
import { shareData } from '../src/lib/share.ts';

const html = (user: string, slugs: string[], total = 1) => `
  <section class="profile-header"><a class="avatar" href="/${user}/"><img src="https://a.ltrbxd.com/resized/avatar/${user}-0-48-0-48-crop.jpg"></a>
  <h1><a href="/${user}/">Nombre de ${user}</a></h1></section>
  <ul>${slugs.map((s) => `<li class="griditem"><div data-item-name="${s} (2001)" data-item-slug="${s}" data-item-link="/film/${s}/"></div></li>`).join('')}</ul>
  <a href="/${user}/watchlist/page/${total}/">${total}</a>`;

function serve(answer: (url: string) => Response | Promise<Response>) {
  const asked: string[] = [];
  globalThis.fetch = (async (u: any) => (asked.push(String(u)), answer(String(u)))) as typeof fetch;
  return asked;
}

test('cuenta las pelis en común leyendo solo las watchlists', async () => {
  const asked = serve((u) => new Response(u.includes('ana1') ? html('ana1', ['x', 'y', 'z']) : html('beto1', ['y', 'z', 'w'])));
  const d = await shareData(['ana1', 'beto1'], 2000);
  assert.deepEqual([...d.sides.map((x) => x.name), d.count], ['Nombre de ana1', 'Nombre de beto1', 2]);
  assert.match(d.sides[0].avatar!, /ana1/);
  assert.ok(asked.every((u) => u.startsWith('https://letterboxd.com/')), 'no tiene que buscar posters ni fichas');
});

test('si tarda demasiado, sale con los usuarios y sin número', async () => {
  serve(async () => (await new Promise((r) => setTimeout(r, 400)), new Response(html('lenta', ['x']))));
  assert.deepEqual(await shareData(['ana2', 'beto2'], 50), {
    sides: [{ name: 'ana2', avatar: null }, { name: 'beto2', avatar: null }], count: null,
  });
});

test('con una watchlist incompleta no muestra un número equivocado', async () => {
  serve((u) => (u.includes('/page/2') ? new Response('', { status: 403 }) : new Response(html(u.includes('ana3') ? 'ana3' : 'beto3', ['x'], 2))));
  const d = await shareData(['ana3', 'beto3'], 3000);
  assert.deepEqual([d.sides[0].name, d.count], ['Nombre de ana3', null]);
});

test('un usuario que no existe no rompe la imagen', async () => {
  serve(() => new Response('', { status: 404 }));
  assert.equal((await shareData(['ana4', 'beto4'], 1000)).count, null);
});

test('con un grupo cuenta las que están en todas', async () => {
  serve((u) => new Response(u.includes('ana5') ? html('ana5', ['x', 'y']) : u.includes('beto5') ? html('beto5', ['x', 'y']) : html('caro5', ['y'])));
  const d = await shareData(['ana5', 'beto5', 'caro5'], 2000);
  assert.deepEqual([d.sides.length, d.count], [3, 1]);
});
