# Para ver juntos

Poné dos perfiles de Letterboxd y encontrá las pelis que están en la **watchlist de los dos**.
Muestra los posters, deja buscar, ordenar, filtrar por duración, elegir una al azar y descargar la lista en Excel.

Link compartible: `/?a=usuario1&b=usuario2`. Al pegarlo en un chat muestra una vista previa con las dos fotos y cuántas hay en común.

## Desarrollo

```bash
npm install
npm run dev        # http://localhost:4321
```

## Deploy

Astro SSR con `@astrojs/vercel`:

```bash
npx vercel --prod
```

## CLI

```bash
node scripts/common.ts usuarioA usuarioB [salida.xlsx]
```

## Tests

```bash
npm test
npm run check      # tipos
```

GitHub corre los tests, los tipos y el build en cada push.

## Notas

- Las watchlists se leen completas desde los perfiles públicos, de a 3 páginas, y se guardan 10 minutos.
- La duración y el director salen de Wikidata.
- Los posters salen del CDN de imágenes de Letterboxd; si no está ahí se usa la imagen del artículo de Wikipedia (encontrado por el identificador de Letterboxd en Wikidata), y si tampoco, un afiche generado.
