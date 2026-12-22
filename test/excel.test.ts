import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { POST } from '../src/pages/api/excel.ts';

test('el Excel lleva duración y director', async () => {
  const body = JSON.stringify({ userA: 'ana', userB: 'beto', watchlistCommon: [
    { title: 'Cuckoo', year: 1975, duration: 133, director: 'Miloš Forman', url: 'https://letterboxd.com/film/cuckoo/' },
  ] });
  const res = (await POST({ request: new Request('http://x/', { method: 'POST', body }) } as any)) as Response;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  const ws = wb.getWorksheet('Para ver juntos')!;
  const row = (n: number) => [1, 2, 3, 4].map((c) => ws.getRow(n).getCell(c).value);
  assert.deepEqual(row(1), ['Título', 'Año', 'Duración (min)', 'Director']);
  assert.deepEqual(row(2), ['Cuckoo', 1975, 133, 'Miloš Forman']);
});
