import type { APIRoute } from 'astro';
import { compareUsers } from '../../lib/compare.ts';
import { LetterboxdError } from '../../lib/letterboxd.ts';

/**
 * GET /api/compare?a=user1&b=user2 — compara las watchlists públicas.
 * Responde una línea JSON por evento: el avance `{who, read, total}` y al final `{result}` o `{error}`.
 */
export const GET: APIRoute = async ({ url }) => {
  const encoder = new TextEncoder();
  let closed = false;
  const body = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        if (!closed) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
      };
      try {
        const result = await compareUsers(
          url.searchParams.get('a') ?? '',
          url.searchParams.get('b') ?? '',
          (who, read, total) => send({ who, read, total }),
        );
        send({ result });
      } catch (err) {
        if (!(err instanceof LetterboxdError)) console.error(err);
        send({ error: err instanceof LetterboxdError ? err.message : 'Error inesperado al comparar' });
      }
      if (!closed) controller.close();
    },
    cancel() {
      closed = true;
    },
  });
  return new Response(body, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform' },
  });
};
