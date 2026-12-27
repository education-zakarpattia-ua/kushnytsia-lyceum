// Перевірка графіка чергування (admin/zaminy/cherguvannia.js) на справжньому розкладі ліцею.
// Дні, уроки вчителів і рівність рахуються тут ще раз, окремим способом.
// Запуск: node scripts/test-cherguvannia.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Z = require("../admin/zaminy/zaminy.js"), D = require("../admin/zaminy/cherguvannia.js"), Docx = require("../admin/zaminy/docx.js");
const T = require("../schedule.json"), staff = require("../staff.json"), classes = require("../classes.json");
let fails = 0;
const ok = (name, cond, extra) => { console.log((cond ? "✓ " : "✗ ") + name + (cond || extra === undefined ? "" : " — " + extra)); if (!cond) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ctx = Z.prepare(T, staff, classes);
const setup = (term, duty, rest) => { const J = Z.normalize({ ...rest, duty: { [term.from]: duty || {} } }); return [D.setup(ctx, J, term), J]; };
const composed = (term, duty, o, rest) => { const [S] = setup(term, duty, rest), C = D.compose(S, o), [S2, J2] = setup(term, { ...duty, plan: C.plan }, rest); return { S: S2, J: J2, C }; };

// ---------- незалежний календар і уроки ----------
const pad = (n) => String(n).padStart(2, "0"), ymd = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
function schoolDays(term) {
  const out = [];
  for (let t = Date.parse(term.from); t <= Date.parse(term.to); t += 864e5) { const d = ymd(t), w = new Date(t).getUTCDay(); if (w % 6 && !T.holidays.some((h) => d >= h.from && d <= h.to)) out.push(d); }
  return out;
}
// номер варіанта тижня: непарні й парні навчальні тижні від початку року
const mondays = [...new Set(T.terms.flatMap(schoolDays).map((d) => ymd(Date.parse(d) - ((new Date(d).getUTCDay() + 6) % 7) * 864e5)))].sort();
const variant = (d) => { const m = ymd(Date.parse(d) - ((new Date(d).getUTCDay() + 6) % 7) * 864e5); return ((mondays.indexOf(m) + (T.firstVariant === 2 ? 1 : 0)) % 2) + 1; };
function lessonsOf(name, d) {
  const w = String(new Date(d).getUTCDay()), v = variant(d); let n = 0;
  for (const c of T.classes) for (const l of c.days[w] || []) {
    if (!l) continue;
    const parts = l.s.split(" / "), s = parts.length === 2 ? parts[v - 1] : l.s, t = parts.length === 2 && v === 2 && l.t2 ? l.t2 : l.t;
    if (s.trim() && s.trim() !== "—" && [].concat(t || []).includes(name)) n++;
  }
  return n;
}
const role = (name) => (ctx.people.get(name) || {}).role || "";
const always = (name) => { const p = ctx.people.get(name); return p.support || (!p.teaches && !!p.role); }; // асистенти, вихователі… у ліцеї щодня

// ---------- увесь семестр, кожна дата окремо ----------
for (const [i, term] of T.terms.entries()) {
  const { S, C } = composed(term), days = schoolDays(term), P = S.plan, name = Z.termName(T, i);
  ok(`${name}: у графіку всі навчальні дні й лише вони (${days.length})`, same(S.rows.map((r) => r.id), days), S.rows.length);
  ok(`${name}: порожніх місць немає (${S.slots.length})`, C.empty === 0 && Object.keys(P).length === days.length * 4);
  const by = new Map();
  for (const [k, n] of Object.entries(P)) { const d = k.split("|")[0]; if (!by.has(n)) by.set(n, []); by.get(n).push(d); }
  const free = [...by].flatMap(([n, l]) => l.filter((d) => !lessonsOf(n, d) && !always(n)).map((d) => n + " " + d));
  ok(`${name}: ніхто не чергує в день без уроків`, !free.length, free.slice(0, 3).join(", "));
  const week = (d) => ymd(Date.parse(d) - ((new Date(d).getUTCDay() + 6) % 7) * 864e5);
  const twice = [...by].filter(([, l]) => new Set(l.map(week)).size < l.length);
  ok(`${name}: ніхто не чергує двічі на тиждень`, !twice.length, twice.map((x) => x[0]).join(", "));
  const n = [...by.values()].map((l) => l.length), team = S.people.filter((p) => p.share > 0);
  ok(`${name}: порівну — різниця щонайбільше одне чергування (${Math.min(...n)}–${Math.max(...n)})`, by.size === team.length && Math.max(...n) - Math.min(...n) <= 1, `${by.size}/${team.length}`);
  ok(`${name}: чергують учителі 5–11 класів, без керівництва й початкових класів`, [...by.keys()].every((x) => !/директор|початков/i.test(role(x))) && team.every((p) => ctx.people.get(p.name).teaches));
  const tot = D.totals(S);
  ok(`${name}: підсумок збігається з незалежним`, tot.rows.every((r) => same(r.list.map((x) => x.d), (by.get(r.name) || []).slice().sort())) && tot.min === Math.min(...n) && tot.max === Math.max(...n));
  ok(`${name}: накладок немає`, D.problems(S).length === 0);
  // зручність: скільки в середньому чекати до першого уроку; навмання було б помітно більше
  let wait = 0, rnd = 0, k = 0;
  for (const s of S.slots) { wait += S.info(P[s.key], s.row).early; const L = team.filter((p) => S.info(p.name, s.row).ok); rnd += L.reduce((a, p) => a + S.info(p.name, s.row).early, 0) / L.length; k++; }
  ok(`${name}: переважно в тих, хто починає з першого уроку (чекати ${(wait / k).toFixed(2)} уроку, навмання — ${(rnd / k).toFixed(2)})`, wait < rnd * 0.7);
}
const term = T.terms[1], days = schoolDays(term);
{
  const a = D.compose(setup(term)[0]), b = D.compose(setup(term)[0]), c = D.compose(setup(term)[0], { seed: 2 });
  ok("те саме — той самий графік; інший варіант відрізняється", same(a.plan, b.plan) && !same(a.plan, c.plan));
}

// ---------- повторення графіка ----------
for (const rep of [1, 2, 3, 4]) {
  const { S, C } = composed(term, { rep }), weeks = Math.min(rep, S.weeks.length);
  ok(`повторення через ${rep} тиж.: ${weeks * 5} рядків, усі дні семестру, порожніх немає`, S.rows.length === weeks * 5 && same(S.rows.flatMap((r) => r.dates).sort(), days) && C.empty === 0 && D.problems(S).length === 0);
  const wrong = S.rows.filter((r) => r.dates.some((d) => { const i = S.weeks.findIndex((w) => w.days.includes(d)); return (i % rep) + 1 !== r.w || new Date(d).getUTCDay() !== r.wd; }));
  const noLessons = S.slots.filter((s) => s.row.dates.some((d) => !lessonsOf(S.plan[s.key], d) && !always(S.plan[s.key])));
  ok(`повторення через ${rep} тиж.: тижні йдуть по черзі, уроки є в кожну дату`, !wrong.length && !noLessons.length, noLessons.map((s) => s.key).join(", "));
  const cnt = new Map(); for (const s of S.slots) cnt.set(S.plan[s.key], (cnt.get(S.plan[s.key]) || 0) + 1);
  const team = S.people.filter((p) => p.share > 0).length, most = Math.max(...cnt.values()), least = cnt.size < team ? 0 : Math.min(...cnt.values());
  ok(`повторення через ${rep} тиж.: місць порівну (${least}–${most})`, most - least <= 1);
}

// ---------- участь, дні, місця ----------
{
  const who = { "Гецко Марія Михайлівна": 0, "Барна Ганна Іванівна": 0.5, "Самолюк Ганна Федорівна": 1 }, no = { "Бабець Марина Іванівна": [1, 2, 3, 5], "Вовчук Віра Іванівна": [5] };
  const posts = [{ id: "1", n: "1 поверх", k: 2 }, { id: "7", n: "Подвір'я" }];
  const { S, C } = composed(term, { who, no, posts }), tot = new Map(D.totals(S).rows.map((r) => [r.name, r]));
  ok("власні місця: двоє на поверсі й один на подвір'ї щодня", S.slots.length === days.length * 3 && C.empty === 0 && S.slots.every((s) => s.post.id === "1" || s.j === 0));
  ok("хто не чергує — того немає; «удвічі рідше» — половина", !tot.has("Гецко Марія Михайлівна") && Math.abs(tot.get("Барна Ганна Іванівна").n * 2 - D.totals(S).max) <= 2, tot.get("Барна Ганна Іванівна").n + " з " + D.totals(S).max);
  ok("заступника додано — чергує лише в дні своїх уроків", tot.get("Самолюк Ганна Федорівна").n > 0 && tot.get("Самолюк Ганна Федорівна").list.every((x) => lessonsOf("Самолюк Ганна Федорівна", x.d)));
  ok("дні, коли не може, враховано", tot.get("Бабець Марина Іванівна").wd.join() === `0,0,0,${tot.get("Бабець Марина Іванівна").n},0` && tot.get("Вовчук Віра Іванівна").wd[4] === 0);
  ok("в один день на двох місцях ніхто не стоїть", days.every((d) => { const l = S.slots.filter((s) => s.row.id === d).map((s) => S.plan[s.key]); return new Set(l).size === l.length; }));
}

// ---------- відсутність за журналом ----------
const gm = "Гецко Марія Михайлівна", absences = [{ t: gm, from: "2027-01-18", to: "2027-02-19", why: "відпустка" }];
{
  const { S } = composed(term, {}, {}, { absences }), r = D.totals(S).rows.find((x) => x.name === gm);
  ok("під час відсутності не ставиться, після неї — чергує", r.n > 0 && r.list.every((x) => x.d > "2027-02-19"), r.list.map((x) => x.d).join(" "));
}

// ---------- доповнення, виправлення, складання серед семестру ----------
{
  const { S } = composed(term), plan = S.plan, today = "2027-03-10", some = Object.keys(plan).filter((k) => k.slice(0, 10) >= today).slice(0, 5);
  // вчитель пішов із графіка, а кілька місць спорожніли
  const broken = { ...plan }; some.forEach((k) => delete broken[k]);
  const [S1] = setup(term, { who: { [gm]: 0 }, plan: broken }), bad = D.problems(S1, today);
  ok("накладки: лише майбутні дні вибулого", bad.length > 0 && bad.every((b) => b.name === gm && b.key.slice(0, 10) >= today && /не бере участі/.test(b.text)));
  const C = D.compose(S1, { keep: true, from: today }), changed = Object.keys({ ...plan, ...C.plan }).filter((k) => plan[k] !== C.plan[k]);
  ok("«Замінити лише їх»: інші місця не змінилися, порожніх немає", C.empty === 0 && changed.every((k) => plan[k] === gm || some.includes(k)) && changed.length >= bad.length, changed.length);
  ok("минулі дні лишаються, навіть якщо людина вже не чергує", Object.keys(plan).filter((k) => k.slice(0, 10) < today).every((k) => C.plan[k] === plan[k]) && Object.entries(C.plan).some(([k, n]) => n === gm && k.slice(0, 10) < today));
  const [S2] = setup(term, { plan: C.plan, who: { [gm]: 0 } });
  ok("після заміни накладок немає", !D.problems(S2, today).length);
  // новий учасник із березня: далі чергує нарівні з іншими, а не «надолужує»
  const nw = "Самолюк Ганна Федорівна", [S3] = setup(term, { plan, who: { [nw]: 1 } }), C3 = D.compose(S3, { from: today, seed: 3 }), n = new Map();
  for (const [k, x] of Object.entries(C3.plan)) if (k.slice(0, 10) >= today) n.set(x, (n.get(x) || 0) + 1);
  const all = [...n.values()];
  ok(`складено від середини семестру: минуле те саме, далі порівну (${Math.min(...all)}–${Math.max(...all)}), новий учасник не надолужує`, Object.keys(plan).every((k) => k.slice(0, 10) >= today || C3.plan[k] === plan[k]) && n.get(nw) > 0 && Math.max(...all) - Math.min(...all) <= 3 && n.get(nw) <= Math.max(...all), n.get(nw));
  const tot = new Map(); for (const x of Object.values(C3.plan)) tot.set(x, (tot.get(x) || 0) + 1);
  tot.delete(nw);
  ok("за весь семестр у решти теж порівну", Math.max(...tot.values()) - Math.min(...tot.values()) <= 1, [...tot.values()].join(" "));
}

// ---------- заміна й обмін ----------
{
  const { S, J } = composed(term), key = S.slots[6].key, d = S.slots[6].row.id, cur = S.plan[key], L = D.candidates(S, key);
  ok("кандидати: спершу ті, хто може; причини вказано", L.every((c, i) => !i || L[i - 1].ok >= c.ok) && L.filter((c) => c.ok).every((c) => lessonsOf(c.name, d) || always(c.name)) && L.filter((c) => !c.ok).every((c) => c.why.length) && L.some((c) => c.name === cur && c.ok));
  const other = S.slots.filter((s) => D.canSwap(S, key, s.key));
  ok("обмін: обом підходить день, і ніхто не стоїть двічі", other.length > 0 && other.every((s) => { const a = cur, b = S.plan[s.key]; return (lessonsOf(a, s.row.id) || always(a)) && (lessonsOf(b, d) || always(b)) && !S.slots.some((q) => q.row === s.row && q.key !== s.key && q.key !== key && S.plan[q.key] === a); }));
  // разова заміна
  const sub = D.candidates(S, key, d).find((c) => c.ok && c.name !== cur).name, xk = `${d}|${S.slots[6].post.id}|0`;
  const J2 = Z.normalize({ ...J, absences: [{ t: cur, from: d, to: d, why: "лікарняний" }] }), day1 = D.onDate(ctx, J2, d);
  ok("черговий відсутній — видно в день заміни", day1.list.find((x) => x.name === cur).away === true && day1.list.filter((x) => x.away).length === 1);
  ok("відсутнього немає серед тих, хто може", !D.candidates(D.setup(ctx, J2, term), key, d).some((c) => c.name === cur && c.ok));
  const J3 = Z.normalize({ ...J2, duty: { [term.from]: { ...J2.duty[term.from], x: { [xk]: sub } } } }), day2 = D.onDate(ctx, J3, d), S3 = D.setup(ctx, J3, term);
  ok("разова заміна: чергує інший, за графіком — попередній, накладки немає", day2.list.some((x) => x.name === sub && x.was === cur && x.x) && !day2.list.some((x) => x.away) && !D.problems(S3).length && D.problems(D.setup(ctx, J2, term)).length === 1);
  ok("у підсумку враховано того, хто справді чергував", D.totals(S3).rows.find((r) => r.name === sub).n === D.totals(S).rows.find((r) => r.name === sub).n + 1);
  ok("нікого («-») і повернення за графіком", D.onDate(ctx, Z.normalize({ ...J, duty: { [term.from]: { ...J.duty[term.from], x: { [xk]: "-" } } } }), d).list.some((x) => !x.name && x.was === cur));
  ok("у вихідний і в канікули графіка немає", D.onDate(ctx, J, "2027-01-23") === null && D.onDate(ctx, J, "2027-03-30") === null && D.onDate(ctx, J, "2026-10-05") === null);
}

// ---------- чергові класи й адміністратори ----------
{
  const [S] = setup(term), [A] = setup(T.terms[0]), ids = T.classes.filter((c) => parseInt(c.name) >= 8).map((c) => c.id);
  const all = [...A.cls, ...S.cls];
  ok("класи 8–11 чергують по черзі, у ІІ семестрі черга продовжується", all.length === A.weeks.length + S.weeks.length && all.every((c, i) => c.id === all[i % ids.length].id) && new Set(all.slice(0, ids.length).map((c) => c.id)).size === ids.length);
  ok("класного керівника взято з розділу «Класи»", S.cls.every((c) => c.teacher === classes.items.find((x) => x.name === c.name).teacher));
  const [S2] = setup(term, { cls: [ids[0], ids[1]], cw: { [S.weeks[2].mon]: ids[1], "2020-01-06": ids[0] } });
  ok("свій перелік класів і виправлення на один тиждень", S2.cls.map((c) => c.id).slice(0, 4).join() !== "" && S2.cls[2].id === ids[1] && S2.cls.every((c, i) => i === 2 || c.id === c.auto));
  ok("чергових класів не ведуть", setup(term, { cls: [] })[0].cls.length === 0);
  const adm = D.suggestAdm(S), n = Object.values(adm);
  ok("адміністратори: на кожен день, порівну, лише керівництво", Object.keys(adm).join() === "1,2,3,4,5" && n.every((x) => /^(директор|заступник)/i.test(role(x))) && Math.max(...[...new Set(n)].map((x) => n.filter((y) => y === x).length)) <= Math.ceil(5 / new Set(n).size));
}

// ---------- журнал: зайве прибирається, зміни двох людей зливаються ----------
{
  const from = term.from, base = Z.normalize({ duty: { [from]: { plan: { "2027-01-18|1|0": "А", "2027-01-18|2|0": "Б", "2027-01-18|9|0": "В", "1-1|1|0": "Г" }, posts: D.POSTS, rep: 7, no: { А: [3, 1, 9] }, who: { А: 0.5, Б: 2 }, x: { "2027-01-18|1|0": "-", "сміття": "Д" } } } });
  ok("запис: чужі місця, типові налаштування й сміття не зберігаються", same(base.duty, { [from]: { who: { А: 0.5 }, no: { А: [1, 3] }, plan: { "2027-01-18|1|0": "А", "2027-01-18|2|0": "Б" }, x: { "2027-01-18|1|0": "-" } } }), JSON.stringify(base.duty));
  ok("з повторенням лишаються рядки «тиждень-день»", same(Z.normalize({ duty: { [from]: { rep: 2, plan: { "2027-01-18|1|0": "А", "2-5|1|0": "Б" } } } }).duty[from], { rep: 2, plan: { "2-5|1|0": "Б" } }));
  const edit = (p) => { const j = JSON.parse(JSON.stringify(base)); Object.assign(j.duty[from].plan, p); return Z.normalize(j); };
  const m = Z.merge3(base, edit({ "2027-01-18|1|0": "Мій" }), edit({ "2027-01-18|2|0": "Їхній" }));
  ok("дві людини змінили різні місця — збережено обидва", same(m.duty[from].plan, { "2027-01-18|1|0": "Мій", "2027-01-18|2|0": "Їхній" }));
  ok("порожній розділ не з'являється", !("duty" in Z.normalize({ duty: { [from]: {} } })));
}

// ---------- найдешевший потік: порівняння з перебором ----------
{
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let bad = 0;
  for (let t = 0; t < 120; t++) {
    const n = 2 + Math.floor(rnd() * 4), m = 2 + Math.floor(rnd() * 4), w = Array.from({ length: n }, () => Array.from({ length: m }, () => (rnd() < 0.25 ? null : Math.floor(rnd() * 20))));
    const arcs = []; for (let i = 0; i < n; i++) arcs.push([0, 2 + i, 1, 0]); for (let j = 0; j < m; j++) arcs.push([2 + n + j, 1, 1, 0]);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) if (w[i][j] != null) arcs.push([2 + i, 2 + n + j, 1, w[i][j]]);
    const f = D.flow(2 + n + m, arcs, 0, 1); let k = 0, c = 0; arcs.forEach((a, i) => { if (a[0] >= 2 && a[1] >= 2 + n && f[i]) { k++; c += a[3]; } });
    // перебір: найбільше пар, серед них — найдешевше
    let best = [0, 0]; const go = (i, used, kk, cc) => { if (i === n) { if (kk > best[0] || (kk === best[0] && cc < best[1])) best = [kk, cc]; return; } go(i + 1, used, kk, cc); for (let j = 0; j < m; j++) if (w[i][j] != null && !(used & (1 << j))) go(i + 1, used | (1 << j), kk + 1, cc + w[i][j]); };
    go(0, 0, 0, 0);
    if (best[0] !== k || best[1] !== c) bad++;
  }
  ok("розподіл найдешевшим потоком збігається з повним перебором (120 випадкових задач)", !bad, bad);
}

// ---------- документи й текст ----------
const flat = (B) => B.flatMap((b) => (b.type === "group" ? flat(b.blocks) : [b]));
function grid(t) { // чи складаються клітинки в рівну таблицю
  const W = t.widths.length, busy = Array(W).fill(0);
  for (const r of [...(Array.isArray(t.head[0]) ? t.head : [t.head]), ...t.rows]) {
    let x = 0;
    for (const c of r) { const o = c && typeof c === "object" ? c : {}; while (busy[x] > 0) x++; for (let k = 0; k < (o.cs || 1); k++) busy[x + k] = o.rs || 1; x += o.cs || 1; }
    while (busy[x] > 0) x++;
    if (x !== W || busy.some((b) => b < 1)) return false;
    for (let k = 0; k < W; k++) busy[k]--;
  }
  return busy.every((b) => b === 0);
}
{
  const o = { school: "Ліцей", approve: true, dirPos: "Директор", dirName: "Ім'я ПРІЗВИЩЕ", signPos: "Заступник", signName: "Ім'я ПРІЗВИЩЕ", union: true, unionName: "Ім'я ГОЛОВИ", people: true, memo: D.MEMO };
  const { S, J } = composed(term, { adm: D.suggestAdm(setup(term)[0]) }), doc = D.docDuty(S, o), B = flat(doc.blocks), tab = B.filter((b) => b.type === "table"), txt = JSON.stringify(doc);
  ok("документ на семестр: рядок на кожен день, перелік за вчителями", tab.length === 2 && tab[0].rows.length === days.length && tab[1].rows.length === D.totals(S).rows.length && tab.every(grid));
  ok("документ: гриф, погодження, адміністратори, пам'ятка, підпис", /ПОГОДЖЕНО/.test(txt) && /Ім'я ГОЛОВИ/.test(txt) && /ЗАТВЕРДЖУЮ/.test(txt) && /Чергові адміністратори: понеділок/.test(txt) && !/\.\./.test(txt) && /Пам'ятка/.test(txt) && doc.blocks[doc.blocks.length - 1].type === "sign" && /на ІІ семестр 2026\/2027 навчального року/.test(txt));
  const feb = D.docDuty(S, { ...o, from: "2027-02-01", to: "2027-02-28", people: true }), t2 = flat(feb.blocks).filter((b) => b.type === "table");
  ok("документ на місяць: лише лютий", t2[0].rows.length === 20 && !/\d\d\.0[13]/.test(JSON.stringify(t2)) && /на лютий 2027 р\./.test(JSON.stringify(feb)) && t2.every(grid));
  const names = (d) => tab[0].rows[days.indexOf(d)].slice(-4), short = (n) => Z.shortName(n).replace(/\u00a0/g, " ");
  ok("у документі ті самі люди, що в графіку", days.every((d) => names(d).map((x) => x.replace(/\u00a0/g, " ")).join() === ["1", "2", "3", "4"].map((p) => short(S.plan[`${d}|${p}|0`])).join()));
  for (const rep of [1, 2]) {
    const R = composed(term, { rep, posts: [...D.POSTS, { id: "5", n: "Подвір'я", k: 2 }], adm: D.suggestAdm(setup(term)[0]) }), dd = D.docDuty(R.S, o), t = flat(dd.blocks).filter((b) => b.type === "table");
    ok(`документ із повторенням через ${rep} тиж.`, t.length === rep + 2 && t.slice(0, rep).every((x) => x.rows.length === 5 && x.head.length === 7) && t.every(grid) && dd.landscape);
  }
  // Word: правильний XML (кожен тег закрито)
  const zip = Docx.build(doc), xml = Buffer.from(zip).toString("latin1"), a = xml.indexOf("<w:document"), body = Buffer.from(xml.slice(a, xml.indexOf("</w:document>") + 13), "latin1").toString("utf8"), stack = [];
  let good = body.length > 1000; for (const m of body.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) { if (m[3]) continue; if (m[1]) { if (stack.pop() !== m[2]) good = false; } else stack.push(m[2]); }
  ok("Word: файл складено правильно", good && !stack.length && body.includes("Графік чергування вчителів"));
  const text = D.text(ctx, J, S, "2027-01-18", "2027-01-22").split("\n");
  ok("текст на тиждень: 5 днів по 4 чергові й адміністратор", /^Чергування 18\.01–22\.01, черговий клас — /.test(text[0]) && text.filter((l) => /^(1 поверх|2 поверх|3 поверх|Їдальня) — \S+ \S\. \S\.$/.test(l)).length === 20 && text.filter((l) => /^Адміністратор — /.test(l)).length === 5 && text.includes("Понеділок, 18.01"));
  const one = D.totals(S).rows[0], t1 = D.textOne(S, one.name).split("\n");
  ok("текст для одного вчителя: усі його дати", t1.length === one.n + 1 && t1[1].startsWith(one.list[0].d.slice(8) + "." + one.list[0].d.slice(5, 7)));
}

console.log(fails ? `\nНе пройдено: ${fails}` : "\nУсе пройдено");
process.exitCode = fails ? 1 : 0;
