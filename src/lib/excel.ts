import ExcelJS from 'exceljs';
import type { CommonFilm, CompareResult } from './compare.ts';

/** Hoja con una lista de pelis. `missing` agrega la columna "Le falta a". */
function addFilms<T extends CommonFilm>(wb: ExcelJS.Workbook, name: string, films: T[], missing?: (f: T) => string) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'Título', key: 'title', width: 45 },
    ...(missing ? [{ header: 'Le falta a', key: 'missing', width: 20 }] : []),
    { header: 'Año', key: 'year', width: 8 },
    { header: 'Duración (min)', key: 'duration', width: 15 },
    { header: 'Director', key: 'director', width: 30 },
    { header: 'Link Letterboxd', key: 'url', width: 55 },
  ];
  for (const f of films) {
    const row = ws.addRow({
      title: f.title, missing: missing?.(f), year: f.year, duration: f.duration, director: f.director,
      url: f.url ? { text: f.url, hyperlink: f.url } : '',
    });
    row.getCell('url').font = { color: { argb: 'FF0563C1' }, underline: true };
  }
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF202830' } };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: films.length + 1, column: ws.columnCount } };
}

export async function buildWorkbook(res: CompareResult): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'letterboxd-match';
  wb.created = new Date(res.generatedAt);

  addFilms(wb, 'Para ver juntos', res.common);
  if (res.almost.length) {
    addFilms(wb, 'Falta uno', res.almost, (f) => res.users[f.missing]?.user ?? '');
  }

  const sum = wb.addWorksheet('Resumen');
  sum.columns = [
    { header: 'Dato', key: 'k', width: 40 },
    { header: 'Valor', key: 'v', width: 28 },
  ];
  sum.getRow(1).font = { bold: true };
  sum.addRows([
    ...res.users.map((u) => ({ k: `Watchlist de ${u.user}`, v: u.total })),
    { k: res.users.length > 2 ? 'En la watchlist de todos' : 'En la watchlist de los dos', v: res.common.length },
    ...(res.users.length > 2 ? [{ k: 'Le faltan a uno solo', v: res.almost.length }] : []),
    ...res.warnings.map((w) => ({ k: '⚠ Incompleto', v: w })),
    { k: 'Generado', v: new Date(res.generatedAt).toLocaleString('es-UY') },
  ]);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
