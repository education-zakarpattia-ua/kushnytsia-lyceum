// Складає data/rooms.json — список кабінетів, з якого в адмін-панелі вибирається кабінет уроку в розкладі.
//   rooms: складається автоматично з розділу «Кабінети й напрями» (cabinets.json): «Назва в розкладі», а якщо її
//          немає — «Назва» (або «Кабінет <номер>»), плюс приміщення зі списку extra;
//   extra: інші приміщення, яких немає серед кабінетів (спортзал, майстерня…), — вписуються вручну в адмін-панелі.
// Запуск: node scripts/rooms-list.mjs (автоматично — у workflow «Оновлення розкладу й календарів»).

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = async (f, d) => { try { return JSON.parse(await readFile(path.join(root, f), "utf8")); } catch { return d; } };
const cabinets = await read("cabinets.json", { items: [] });
const cur = await read("data/rooms.json", {});
// кома розділяє кабінети груп у розкладі, тому в назвах її не буде
const clean = (x) => String(x ?? "").replace(/,/g, " ").replace(/\s+/g, " ").trim();

const extra = [...new Set((cur.extra || []).map(clean).filter(Boolean))];
const rooms = [];
const add = (n) => { if (n && !rooms.some((r) => r.toLowerCase() === n.toLowerCase())) rooms.push(n); };
for (const c of cabinets.items || []) {
  const num = clean(c?.room);
  add(clean(c?.scheduleRoom) || clean(c?.title) || (num && `Кабінет ${num}`));
}
extra.forEach(add);
rooms.sort((a, b) => a.localeCompare(b, "uk", { numeric: true }));

const out = path.join(root, "data", "rooms.json");
const text = JSON.stringify({ rooms, extra }, null, 1) + "\n";
const old = await readFile(out, "utf8").catch(() => "");
if (old !== text) await writeFile(out, text);
console.log(`Кабінетів у списку: ${rooms.length}`);
