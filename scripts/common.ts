// Uso: node scripts/common.ts <usuario> <usuario> [usuario] [usuario] [salida.xlsx]
import { writeFile } from 'node:fs/promises';
import { compareUsers } from '../src/lib/compare.ts';
import { buildWorkbook } from '../src/lib/excel.ts';
import { MAX_USERS, parseUsers } from '../src/lib/letterboxd.ts';

const args = process.argv.slice(2);
const out = args.at(-1)?.endsWith('.xlsx') ? args.pop() : undefined;
if (args.length < 2 || args.length > MAX_USERS) {
  console.error('Uso: node scripts/common.ts <usuario> <usuario> [usuario] [usuario] [salida.xlsx]');
  process.exit(1);
}

const users = parseUsers(new URLSearchParams(args.map((u, i) => ['abcd'[i], u])));
const res = await compareUsers(users);
for (const w of res.warnings) console.warn(`⚠ ${w}`);
const file = out ?? `para_ver_juntos_${users.join('_')}.xlsx`;
await writeFile(file, await buildWorkbook(res));

console.log(res.users.map((u) => `watchlist ${u.user}: ${u.total}`).join(' | '));
console.log(`para ver juntos: ${res.common.length}` + (users.length > 2 ? ` | le faltan a uno solo: ${res.almost.length}` : ''));
console.log(`Excel guardado en ${file}`);
