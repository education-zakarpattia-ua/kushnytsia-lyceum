/*
 * Повідомлення колегам (вкладка «Повідомлення»): тема, текст, зображення → що саме надійде в Telegram і Viber, і список надісланого.
 * Працює і в браузері, і в Node. Тест: node scripts/test-povidomlennia.mjs
 *
 * Розділ журналу (він увесь зашифрований спільним паролем):
 *   messages: { "<коли надіслано, ISO>": { by, via: "viber" чи "telegram,viber", title, text, img: [посилання на зображення] } } — останні 50
 * Самі зображення лежать у сховищі Cloudflare під випадковими адресами (cloudflare/notify-worker.js). Надсилає Notify.client (nadsylannia.js).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./zaminy.js"), require("./nadsylannia.js"));
  else root.Messages = factory(root.Zaminy, root.Notify);
})(typeof self !== "undefined" ? self : this, function (Z, N) {
  "use strict";
  const MAX = { title: 150, text: 10000, images: 5 }, KEEP = 50;
  const CAPTION = { telegram: 1024, viber: 768 }; // стільки знаків месенджер дозволяє в підписі до зображення
  const IMAGE = { bytes: 950000, ratio: 20 }; // Viber не бере понад 1 МБ, Telegram — зображень, довших за двадцять своїх ширин
  const obj = Z.obj, str = (x) => (typeof x === "string" ? x.trim() : ""), isAt = (x) => /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(x);

  function norm(x) {
    const m = {}, img = (Array.isArray(x.img) ? x.img : []).filter((u) => typeof u === "string" && /^https:\/\/[^\s"'<>]+$/.test(u));
    for (const k of ["by", "via", "title", "text"]) if (str(x[k])) m[k] = str(x[k]);
    if (img.length) m.img = img;
    return m;
  }
  Z.addPart("messages", (x) => Object.fromEntries(Object.keys(x).filter(isAt).sort().map((k) => [k, norm(obj(x[k]))]).filter(([, m]) => m.via && (m.title || m.text || m.img))), 1);

  const compose = (m) => [str(m.title), str(m.text)].filter(Boolean).join("\n\n");
  // Чому це ще не можна надіслати; "" — можна
  function problem(m) {
    const n = compose(m).length, img = (m.img || []).length;
    if (!n && !img) return "Напишіть текст або додайте зображення.";
    if (str(m.title).length > MAX.title) return `Тема задовга: ${str(m.title).length} знаків, а можна до ${MAX.title}. Перенесіть частину в текст.`;
    if (str(m.text).length > MAX.text) return `Текст задовгий: ${str(m.text).length} знаків, а можна до ${MAX.text}.`;
    if (img > MAX.images) return `Зображень ${img}, а можна до ${MAX.images}.`;
    return "";
  }
  // З яких повідомлень складається в кожному месенджері: [{ text, bold, img, card }] для Notify.client().post.
  // Короткий текст — підписом до зображення; довший іде перед ним окремо. Viber бере по одному зображенню в повідомленні, Telegram — кілька разом.
  function parts(kind, m) {
    const text = compose(m), bold = str(m.title).length, img = m.img || [], inCaption = img.length > 0 && text.length <= CAPTION[kind];
    const own = text && !inCaption ? N.chunks(text, N.SIZE[kind]).map((t, i) => ({ text: t, bold: i ? 0 : bold, card: 1 })) : [];
    return own.concat((kind === "viber" ? img.map((x) => [x]) : img.length ? [img] : []).map((g, i) => (inCaption && text && !i ? { text, bold, img: g } : { img: g })));
  }
  // Додати надіслане в журнал; at — коли (ISO), воно ж і ключ запису
  function add(J, at, m) {
    const all = Object.entries(Object.assign({}, J.messages, { [at]: m })).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-KEEP);
    return Object.assign({}, J, { messages: Object.fromEntries(all) });
  }
  // надіслане, найновіше — перше
  const list = (J) => Object.entries(obj(J.messages)).map(([at, m]) => Object.assign({ at }, m)).sort((a, b) => (a.at < b.at ? 1 : -1));

  return { MAX, KEEP, CAPTION, IMAGE, compose, problem, parts, add, list };
});
