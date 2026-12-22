import type { APIRoute } from 'astro';
import { ImageResponse } from '@vercel/og';
// Embebidas en el bundle: en Vercel no hay que ir a buscarlas al disco.
import inter from '@fontsource/inter/files/inter-latin-400-normal.woff?inline';
import serif from '@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff?inline';
import serifItalic from '@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff?inline';
import serifExt from '@fontsource/instrument-serif/files/instrument-serif-latin-ext-400-normal.woff?inline';
import { parseUsers } from '../../lib/letterboxd.ts';
import { shareData, type ShareData, type ShareSide } from '../../lib/share.ts';

const bytes = (dataUri: string) => {
  const b = Buffer.from(dataUri.slice(dataUri.indexOf(',') + 1), 'base64');
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const fonts = [
  { name: 'Serif', data: bytes(serif), style: 'normal' as const },
  { name: 'Serif', data: bytes(serifItalic), style: 'italic' as const },
  { name: 'SerifExt', data: bytes(serifExt), style: 'normal' as const },
  { name: 'Inter', data: bytes(inter), style: 'normal' as const },
];

const ORANGE = '#ff8000', GREEN = '#00e054', BLUE = '#40bcf4', VIOLET = '#b48cff', PINK = '#ff6b9d';
const COLORS = [ORANGE, BLUE, VIOLET, PINK];

/** Elemento para el generador de imágenes, sin JSX. */
const el = (type: string, style: Record<string, unknown>, children?: unknown, props = {}): any => ({
  type,
  props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children, ...props },
});

/** La foto embebida, o null si no carga o el formato no sirve (se muestra la inicial). */
async function embed(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !/^image\/(jpeg|png)/.test(type)) return null;
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
  } catch {
    return null;
  }
}

const photo = (side: ShareSide, src: string | null, color: string, left: number, size = 270) =>
  el(
    'div',
    {
      position: 'absolute', left, top: 0, width: size, height: size, borderRadius: size / 2, overflow: 'hidden', border: `6px solid ${color}`,
      background: '#1b2127', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.48, color: '#eef1f4',
    },
    src ? el('img', { width: size - 12, height: size - 12, objectFit: 'cover' }, undefined, { src, width: size - 12, height: size - 12 }) : side.name.slice(0, 1).toUpperCase(),
  );

const badge = (count: number, left = 176, top = 71) =>
  el(
    'div',
    {
      position: 'absolute', left, top, width: 128, height: 128, borderRadius: 64, border: `4px solid ${GREEN}`, background: '#0d1014',
      flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    },
    [
      el('div', { fontSize: 62, lineHeight: 1, color: GREEN }, String(count)),
      el('div', { fontFamily: 'Inter', fontSize: 15, color: '#8593a1' }, 'en común'),
    ],
  );

const title = (size: number) =>
  el('div', { fontSize: size, alignItems: 'baseline' }, [
    'Pelis en',
    el('div', {
      fontStyle: 'italic', marginLeft: size * 0.22, paddingRight: size * 0.08, color: 'transparent', backgroundClip: 'text',
      backgroundImage: `linear-gradient(90deg, ${ORANGE}, ${GREEN} 55%, ${BLUE})`,
    }, 'común'),
  ]);

const name = (side: ShareSide, align: 'flex-end' | 'flex-start') =>
  el('div', { width: 272, justifyContent: align, fontSize: side.name.length > 22 ? 34 : side.name.length > 13 ? 44 : 56, lineHeight: 1.1, wordBreak: 'break-word', textAlign: align === 'flex-end' ? 'right' : 'left' }, side.name);

/** De 3 a 4 perfiles: fotos encimadas en fila, número abajo al centro y cada nombre bajo su foto. */
function group(d: ShareData, photos: (string | null)[]) {
  const size = 240, step = 208, width = step * (d.sides.length - 1) + size;
  return [
    title(76),
    el('div', { position: 'relative', width, height: 300, marginTop: 40 }, [
      ...d.sides.map((s, i) => photo(s, photos[i], COLORS[i], i * step, size)),
      ...(d.count === null ? [] : [badge(d.count, width / 2 - 64, 166)]),
    ]),
    el('div', { width: step * d.sides.length, marginTop: 14 }, d.sides.map((s) =>
      el('div', { width: step, padding: '0 8px', justifyContent: 'center', textAlign: 'center', wordBreak: 'break-word', lineHeight: 1.1, fontSize: s.name.length > 22 ? 22 : s.name.length > 13 ? 28 : 36 }, s.name),
    )),
  ];
}

async function card(d: ShareData | null) {
  const page = (children: unknown) =>
    el('div', { width: '100%', height: '100%', padding: '0 56px', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#0d1014', color: '#eef1f4', fontFamily: 'Serif, SerifExt' }, children);
  if (!d) return page([title(150)]);
  const photos = await Promise.all(d.sides.map((s) => embed(s.avatar)));
  if (d.sides.length > 2) return page(group(d, photos));
  const [a, b] = d.sides;
  return page([
    title(76),
    el('div', { marginTop: 64, width: '100%', alignItems: 'center' }, [
      name(a, 'flex-end'),
      el('div', { position: 'relative', width: 480, height: 270, margin: '0 32px', flexShrink: 0 }, [
        photo(a, photos[0], ORANGE, 0),
        photo(b, photos[1], BLUE, 210),
        ...(d.count === null ? [] : [badge(d.count)]),
      ]),
      name(b, 'flex-start'),
    ]),
  ]);
}

/** GET /api/preview.png?a=user1&b=user2[&c=&d=] — imagen que muestran WhatsApp y las redes al pegar el link. */
export const GET: APIRoute = async ({ url }) => {
  let data: ShareData | null = null;
  try {
    data = await shareData(parseUsers(url.searchParams), 6000);
  } catch {
    // Link sin usuarios o mal escrito: imagen genérica.
  }
  // Sin número salió incompleta: no se guarda, para que la próxima pueda salir bien.
  const cache = data && data.count === null ? 'no-store' : 'public, max-age=600, s-maxage=3600';
  const image = new ImageResponse(await card(data), { width: 1200, height: 630, fonts });
  // ImageResponse agrega "guardar por un año" a su Cache-Control: se arma la respuesta aparte.
  return new Response(image.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': cache } });
};
