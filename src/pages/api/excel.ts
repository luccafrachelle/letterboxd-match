import type { APIRoute } from 'astro';
import type { CommonFilm, CompareResult } from '../../lib/compare.ts';
import { buildWorkbook } from '../../lib/excel.ts';
import { LetterboxdError, MAX_USERS } from '../../lib/letterboxd.ts';
import { errorResponse } from '../../lib/http.ts';

const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const safeUrl = (v: unknown) => {
  const s = str(v, 500);
  return /^https:\/\/(letterboxd\.com|boxd\.it)\//.test(s) ? s : '';
};

const isList = (v: unknown): v is any[] => Array.isArray(v) && v.length <= 50000;

const film = (f: any): CommonFilm => ({
  title: str(f?.title), year: num(f?.year), duration: num(f?.duration), director: str(f?.director) || null, url: safeUrl(f?.url),
});

function sanitize(body: any): CompareResult {
  if (!isList(body?.common) || !isList(body.almost) || !isList(body.users) || body.users.length > MAX_USERS) {
    throw new LetterboxdError('Datos inválidos para generar el Excel', 400);
  }
  return {
    warnings: Array.isArray(body.warnings) ? body.warnings.slice(0, 10).map((w: unknown) => str(w)) : [],
    users: body.users.map((u: any) => ({ user: str(u?.user, 40) || '?', name: null, avatar: null, total: num(u?.total) ?? 0 })),
    common: body.common.map(film),
    almost: body.almost.map((f: any) => ({ ...film(f), missing: num(f?.missing) ?? -1 })),
    generatedAt: new Date().toISOString(),
  };
}

/** POST con el JSON de un resultado → descarga .xlsx */
export const POST: APIRoute = async ({ request }) => {
  try {
    const res = sanitize(await request.json().catch(() => null));
    const buf = await buildWorkbook(res);
    const name = `para_ver_juntos_${res.users.map((u) => u.user).join('_')}.xlsx`.replace(/[^\w.-]+/g, '_');
    return new Response(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${name}"`,
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
};
