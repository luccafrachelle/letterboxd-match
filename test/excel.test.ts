import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { POST } from '../src/pages/api/excel.ts';

const cuckoo = { title: 'Cuckoo', year: 1975, duration: 133, director: 'Miloš Forman', url: 'https://letterboxd.com/film/cuckoo/' };
const users = ['ana', 'beto', 'caro'].map((user) => ({ user, name: null, avatar: null, total: 5 }));

async function download(body: unknown) {
  const res = (await POST({ request: new Request('http://x/', { method: 'POST', body: JSON.stringify(body) }) } as any)) as Response;
  const wb = new ExcelJS.Workbook();
  if (res.ok) await wb.xlsx.load(await res.arrayBuffer());
  return { res, wb };
}
const row = (ws: ExcelJS.Worksheet, n: number, cols: number[]) => cols.map((c) => ws.getRow(n).getCell(c).value);

test('el Excel lleva duración y director, y con dos perfiles no agrega hojas', async () => {
  const { res, wb } = await download({ users: users.slice(0, 2), common: [cuckoo], almost: [] });
  const ws = wb.getWorksheet('Para ver juntos')!;
  assert.deepEqual(row(ws, 1, [1, 2, 3, 4]), ['Título', 'Año', 'Duración (min)', 'Director']);
  assert.deepEqual(row(ws, 2, [1, 2, 3, 4]), ['Cuckoo', 1975, 133, 'Miloš Forman']);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Para ver juntos', 'Resumen']);
  assert.match(res.headers.get('content-disposition')!, /para_ver_juntos_ana_beto\.xlsx/);
});

test('con un grupo, otra hoja dice a quién le falta cada peli', async () => {
  const { wb } = await download({ users, common: [], almost: [{ ...cuckoo, missing: 1 }] });
  const ws = wb.getWorksheet('Falta uno')!;
  assert.deepEqual(row(ws, 1, [1, 2]), ['Título', 'Le falta a']);
  assert.deepEqual(row(ws, 2, [1, 2]), ['Cuckoo', 'beto']);
});

test('rechaza datos que no son una comparación', async () => {
  assert.equal((await download({ common: 'x' })).res.status, 400);
});
