// Обкладинка для репосту з групи Facebook: зображення, яке Facebook указує для попереднього перегляду
// допису (og:image — його ж показують Telegram і Viber, коли надсилають посилання). Graph API вмісту груп
// не віддає, тому тут читається публічна сторінка допису: без входу, без токена й без маскування під браузер.
//
// Правила Facebook не дозволяють автоматично читати його сторінки без дозволу (README, «Репости з групи
// Facebook»). Тому запитів якомога менше, а якщо Facebook відмовляє, синхронізація не наполягає.

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : NAMED[name.toLowerCase()] ?? m);

// Код сторінки → адреса зображення; "" — допис його не має; null — це не сторінка допису (вхід, перевірка тощо)
export function previewOf(html, num) {
  const og = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const k = /\bproperty="og:([\w:]+)"/i.exec(tag), v = /\bcontent="([^"]*)"/i.exec(tag);
    if (k && v) og[k[1]] ??= decode(v[1]);
  }
  if (!num || !(og.url || "").includes(num)) return null;
  let u;
  try { u = new URL(og.image); } catch { return ""; }
  // фото профілю (…/t39.30808-1/…) і службові картинки Facebook — не з допису
  const own = u.protocol === "https:" && /\.(fbcdn\.net|fbsbx\.com)$/.test(u.hostname) && !u.hostname.startsWith("static.") && !/\/t\d+\.\d+-1\//.test(u.pathname);
  return own ? u.href : "";
}

// Адреса допису → адреса зображення або "". Помилка — Facebook не показав сторінку допису
export async function findCover(url) {
  const res = await fetch(url, { headers: { "User-Agent": "link-preview/1.0" }, signal: AbortSignal.timeout(20000) });
  const image = res.ok ? previewOf(await res.text(), /(\d+)\/?$/.exec(url)?.[1]) : null;
  if (image === null) throw new Error(`Facebook не показав сторінку допису (${res.status})`);
  return image;
}

// Порожній кадр: чорний чи однотонний, бо відео починається з темного екрана. JPEG стискає таке майже до нуля:
// у чорного кадру близько 0,09 біта на піксель, а в найпростішої справжньої картинки (логотип на білому) — 0,39
export function isBlank(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return false;
  for (let i = 2; i + 9 < buf.length && buf[i] === 0xff;) {
    const m = buf[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return (buf.length * 8) / (buf.readUInt16BE(i + 5) * buf.readUInt16BE(i + 7)) < 0.15;
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return false;
}
