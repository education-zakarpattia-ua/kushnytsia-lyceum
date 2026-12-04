// Складає data/teachers.json — список ПІБ працівників зі staff.json (розділ «Вчителі» адмін-панелі).
// З нього в адмін-панелі вибирається вчитель для уроку в розкладі. Ті, хто більше не працює, до списку не потрапляють.
// Запуск: node scripts/teachers-list.mjs (автоматично — у workflow «Оновлення розкладу й календарів»).

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const staff = JSON.parse(await readFile(path.join(root, "staff.json"), "utf8"));
const names = [];
for (const g of staff.groups || []) for (const p of g.people || []) {
  const n = String(p?.name || "").trim();
  if (n && !p.left && !names.includes(n)) names.push(n);
}
names.sort((a, b) => a.localeCompare(b, "uk"));
const out = path.join(root, "data", "teachers.json");
const text = JSON.stringify({ teachers: names }, null, 1) + "\n";
let old = ""; try { old = await readFile(out, "utf8"); } catch {}
if (old !== text) await writeFile(out, text);
console.log(`Вчителів у списку: ${names.length}`);
