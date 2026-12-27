/*
 * Вкладка «Повідомлення» журналу замін: форма (тема, текст, зображення), вигляд повідомлення в месенджері й список надісланого.
 * Що саме надходить у Telegram і Viber — povidomlennia.js; підключення групи чи каналу — A.notify (nadsylannia-ui.js).
 * Тема й текст, поки їх не надіслано, зберігаються в цьому браузері; зображення залишають його лише під час надсилання.
 */
(window.ZaminyTabs = window.ZaminyTabs || []).push((A) => {
  "use strict";
  const { ui, main, store, $, esc, plural } = A, M = window.Messages, GH = window.PlannerGH, S = A.notify, KINDS = window.Notify.KINDS;
  const ID = "povidomlennia", K = "kushnytsia-zaminy:msg:" + GH.repo, SHOWN = 8;
  // img: [{ id, src — що показати, blob — ще не завантажене, url — уже в сховищі }]; off — куди цього разу не надсилати; open — розгорнуті записи списку
  const st = { title: "", text: "", img: [], off: new Set(), open: new Set(), all: false, note: "", bad: false };
  let nextId = 1, loading = 0; // loading — зображення ще зменшується
  try { const d = JSON.parse(store.get(K) || "{}"); st.title = String(d.title || ""); st.text = String(d.text || ""); } catch (e) { /* пошкоджена чернетка */ }

  const targets = () => S.to().filter((t) => !st.off.has(t.kind)), message = () => ({ title: st.title, text: st.text, img: st.img.map((x) => x.src) }), empty = () => !M.compose(st) && !st.img.length;
  const keep = () => (st.title.trim() || st.text.trim() ? store.set(K, JSON.stringify({ title: st.title, text: st.text })) : store.del(K));
  const note = (text, bad) => { st.note = text || ""; st.bad = !!bad; const el = $("#msgNote"); if (el) { el.textContent = st.note; el.className = noteCls(); } };
  const noteCls = () => "small " + (st.bad ? "err-text" : "muted");
  const drop = (list) => list.forEach((x) => { if (x.blob) URL.revokeObjectURL(x.src); });
  function clear() { drop(st.img); Object.assign(st, { title: "", text: "", img: [], note: "", bad: false }); st.off.clear(); keep(); A.render(); }

  // ---------- вигляд ----------
  function view() {
    const all = S.to(), on = targets(), more = Object.keys(KINDS).find((k) => !all.some((t) => t.kind === k)); // more — ще не підключений месенджер
    return `<div class="cols msgcols"><div><section class="panel"><h2>Повідомлення колегам</h2>
      ${all.length ? `<p class="muted">Отримають усі в ${esc(all.map(S.where).join(" і в "))}.${more ? ` <button class="lnk" type="button" data-act="msg-connect" data-key="${more}">Підключити ще й ${KINDS[more]}</button>` : ""}</p>`
        : `<div class="issue warn"><span class="dot"></span><span>Групу чи канал учителів ще не підключено. <button class="lnk" type="button" data-act="msg-connect">Підключити Telegram чи Viber</button></span></div>`}
      <div class="msgform">
        <label class="field"><span>Тема</span><input type="text" id="msgTitle" autocomplete="off" value="${esc(st.title)}"></label>
        <label class="field"><span>Текст</span><textarea id="msgText" rows="8">\n${esc(st.text)}</textarea></label>
        <div class="field"><span>Зображення</span><div class="msgdrop">${st.img.length ? `<ul class="msgimgs">${st.img.map((x, i) => `<li><img src="${esc(x.src)}" alt="Зображення ${i + 1}"><button type="button" data-act="msg-rm" data-key="${x.id}" aria-label="Прибрати зображення ${i + 1}" title="Прибрати">×</button></li>`).join("")}</ul>` : ""}
          ${st.img.length < M.MAX.images ? `<button class="btn" type="button" data-act="msg-pick">Додати зображення</button><span class="small muted msghint">або перетягніть його сюди чи вставте з буфера (Ctrl+V)</span>` : ""}
          <input type="file" id="msgFile" data-act="msg-file" accept="image/*" multiple hidden></div>
          ${st.img.length ? `<p class="help small">Зображення відкриє кожен, хто має посилання на нього. Документи з особистими даними так не надсилайте.</p>` : ""}</div>
        ${all.length > 1 ? `<div class="row" role="group" aria-label="Куди надіслати">${all.map((t) => `<label class="chk"><input type="checkbox" data-act="msg-to" data-key="${t.kind}" ${st.off.has(t.kind) ? "" : "checked"}> ${t.name}: «${esc(t.title)}»</label>`).join("")}</div>` : ""}
        <p id="msgNote" class="${noteCls()}" role="status">${esc(st.note)}</p>
        <div class="row">${all.length ? `<button class="btn primary big" type="button" data-act="msg-send">Надіслати${on.length ? " в " + S.names(on.map((t) => t.kind)) : ""}</button>` : `<button class="btn primary" type="button" data-act="msg-copy">Скопіювати текст</button>`}
          <button class="btn ghost" type="button" id="msgClear" data-act="msg-clear" ${empty() ? "hidden" : ""}>Очистити</button></div>
      </div></section></div>
      <aside><section class="panel"><h3>Як це побачать колеги</h3><div id="msgView">${preview()}</div></section>${sentPanel()}</aside></div>`;
  }
  // повідомлення так, як воно надійде: зображення, під ним підпис; у Telegram тема жирна
  const bubble = (kind, p) => `<div class="msgb">${p.img ? `<div class="msgp${p.img.length > 1 ? " many" : ""}">${p.img.map((src) => `<img src="${esc(src)}" alt="Зображення">`).join("")}</div>` : ""}${p.text ? `<p>${kind === "telegram" && p.bold ? `<b>${esc(p.text.slice(0, p.bold))}</b>${esc(p.text.slice(p.bold))}` : esc(p.text)}</p>` : ""}</div>`;
  function preview() {
    if (empty()) return `<p class="muted">Тут з'явиться повідомлення, щойно почнете писати.</p>`;
    const kinds = targets().map((t) => t.kind), L = kinds.length ? kinds : [(S.to()[0] || {}).kind || "viber"], m = message();
    return L.map((k) => {
      const P = M.parts(k, m), n = P.length, apart = m.img.length && !P[0].img;
      const why = apart ? "текст задовгий для підпису під зображенням, тому надійде окремо" : m.img.length > 1 && k === "viber" ? "Viber надсилає кожне зображення окремо" : "текст довгий";
      return `${L.length > 1 ? `<h4>${KINDS[k]}</h4>` : ""}${P.map((p) => bubble(k, p)).join("")}${n > 1 ? `<p class="small muted">Це ${n} ${plural(n, "повідомлення", "повідомлення", "повідомлень")}: ${why}.</p>` : ""}`;
    }).join("");
  }
  const heading = (x) => x.title || (x.text || "").split("\n")[0].slice(0, 90) || "Зображення";
  function sentPanel() {
    const L = M.list(A.J);
    if (!L.length) return "";
    const li = (x) => {
      const open = st.open.has(x.at), via = x.via.split(",").filter((k) => KINDS[k]);
      return `<li><button class="msgs" type="button" data-act="msg-open" data-key="${esc(x.at)}" aria-expanded="${open}"><b>${esc(heading(x))}</b><span class="small muted">${esc([A.when(x.at), via.map((k) => KINDS[k]).join(", "), x.by].filter(Boolean).join(" · "))}</span></button>
        ${open ? `<div class="msgo">${M.parts(via[0], x).map((p) => bubble(via[0], p)).join("")}<button class="btn small" type="button" data-act="msg-reuse" data-key="${esc(x.at)}">Взяти за основу</button></div>` : ""}</li>`;
    };
    return `<section class="panel"><h3>Надіслані</h3><ul class="msglist">${(st.all ? L : L.slice(0, SHOWN)).map(li).join("")}</ul>${L.length > SHOWN && !st.all ? `<button class="lnk" type="button" data-act="msg-all">Показати всі (${L.length})</button>` : ""}</section>`;
  }

  // ---------- зображення ----------
  // Зменшити й зберегти як JPEG: Viber бере лише такі й до 1 МБ. Заодно зникають дані про місце й час зйомки, які телефон дописує у фото.
  async function shrink(file) {
    const src = URL.createObjectURL(file), img = new Image(), no = (why) => new Error(`«${file.name || "зображення"}»: ${why}`);
    try {
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = src; }).catch(() => { throw no("не вдалося відкрити. Збережіть його як JPEG або PNG і додайте ще раз."); });
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h || Math.max(w, h) / Math.min(w, h) > M.IMAGE.ratio) throw no("зображення надто вузьке.");
      for (const [side, q] of [[2000, 0.88], [2000, 0.76], [1600, 0.76], [1280, 0.72], [1000, 0.65]]) {
        const k = Math.min(1, side / Math.max(w, h)), c = document.createElement("canvas"), g = c.getContext("2d");
        c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high"; // прозоре тло PNG — біле
        g.drawImage(img, 0, 0, c.width, c.height);
        const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", q));
        if (blob && blob.size <= M.IMAGE.bytes) return { id: nextId++, blob, src: URL.createObjectURL(blob) };
      }
      throw no("завелике навіть після зменшення.");
    } finally { URL.revokeObjectURL(src); }
  }
  const isImage = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|hei[cf]|avif)$/i.test(f.name || "");
  async function addFiles(files) {
    const form = st.img, list = files.filter(isImage), bad = [];
    if (!list.length) { note("Це не зображення. Додати можна фото, знімок екрана чи інший файл JPEG або PNG.", true); return; }
    note("Готую зображення…"); loading++;
    for (const f of list) {
      if (form.length >= M.MAX.images) { bad.push(`В одному повідомленні може бути до ${M.MAX.images} зображень.`); break; }
      try { const x = await shrink(f); if (form === st.img) form.push(x); else drop([x]); } catch (e) { bad.push(e.message); }
    }
    loading--;
    if (form !== st.img) return; // форму тим часом очистили
    note(bad.join(" "), bad.length > 0);
    A.render();
  }

  // ---------- надсилання ----------
  function send() {
    const to = targets(), p = loading ? "Зачекайте, зображення ще готується." : to.length ? M.problem(message()) : "Виберіть, куди надіслати.";
    if (p) { note(p, true); return; }
    note("");
    const job = { m: { title: st.title.trim(), text: st.text.trim() }, img: st.img, to: to.map((t) => ({ t, done: 0 })) };
    A.openDialog("Надіслати повідомлення?", `<p>Його отримають усі в ${esc(to.map(S.where).join(" і в "))}. Скасувати надсилання звідси не можна.</p><div class="msgask">${preview()}</div>`,
      [{ label: "Ще ні" }, { label: "Надіслати", cls: "primary", action: () => { deliver(job); return false; } }]);
  }
  // job.at — коли надійшло вперше (ключ запису в списку), job.to: [{ t — куди, done — скільки частин уже надійшло, ok — надійшло все, e — помилка }]: повторна спроба надсилає лише решту
  async function deliver(job) {
    let err = null, chat = "";
    try {
      if (job.img.some((x) => !x.url)) A.busyDialog("Завантаження зображень…");
      for (const x of job.img) if (!x.url) x.url = await S.api.image(x.blob);
    } catch (e) { err = e; }
    if (!err) {
      A.busyDialog("Надсилання колегам…");
      for (const x of job.to.filter((y) => !y.ok)) {
        x.parts = M.parts(x.t.kind, Object.assign({ img: job.img.map((y) => y.url) }, job.m));
        try { const r = await S.api.post(x.t.kind, x.t, x.parts, x.done); x.ok = true; if (r.chat && r.chat !== x.t.chat) chat = r.chat; }
        catch (e) { x.e = e; x.done = e.done || 0; }
      }
    }
    A.endBusy();
    const good = job.to.filter((x) => x.ok).map((x) => x.t.kind), rest = job.to.filter((x) => !x.ok);
    if (good.length) job.at = job.at || new Date().toISOString();
    if (good.length) A.quiet((j) => S.moved(M.add(j, job.at, Object.assign({ by: GH.login(), via: good.join(","), img: job.img.map((x) => x.url) }, job.m)), chat), true);
    if (!rest.length) { clear(); A.toast(`Надіслано колегам у ${S.names(good)}`, 4500); return; }
    good.forEach((k) => st.off.add(k)); // туди вже надійшло
    const some = rest.some((x) => x.done), told = err ? [`<p class="err-text">${esc(err.message)}</p>`] : rest.map((x) => `<p class="err-text">${esc(x.e.message)}</p>${x.done ? `<p>У ${KINDS[x.t.kind]} надійшло ${x.done} з ${x.parts.length} повідомлень. «Спробувати ще раз» надішле решту.</p>` : ""}`);
    A.openDialog(good.length ? "Надіслано не всюди" : some ? "Надіслано не все" : "Не надіслано", `${good.length ? `<p>У ${S.names(good)} повідомлення надійшло.</p>` : ""}${told.join("")}<p class="help">Текст і зображення лишилися у формі.</p>`,
      [{ label: "Закрити" }, { label: "Спробувати ще раз", cls: "primary", action: () => { deliver(job); return false; } }]);
    A.render();
  }
  async function reuse(at) {
    const x = M.list(A.J).find((y) => y.at === at);
    if (!x || (!empty() && !(await A.ask("Замінити текст у формі?", "У формі вже є ненадіслане повідомлення. Замість нього буде вибране зі списку.", "Замінити")))) return;
    drop(st.img);
    Object.assign(st, { title: x.title || "", text: x.text || "", img: (x.img || []).map((url) => ({ id: nextId++, src: url, url })), note: "", bad: false });
    keep(); A.render(); window.scrollTo(0, 0); $("#msgTitle").focus();
  }

  // ---------- події ----------
  main.addEventListener("input", (e) => {
    const k = { msgTitle: "title", msgText: "text" }[e.target.id];
    if (!k) return;
    st[k] = e.target.value; keep(); note("");
    $("#msgView").innerHTML = preview(); $("#msgClear").hidden = empty();
  });
  const here = () => ui.view === ID && $("#msgText") && !$("#dlg").open;
  document.addEventListener("paste", (e) => {
    const d = e.clipboardData, files = here() && d ? [...d.files].filter(isImage) : [];
    if (!files.length || d.getData("text/plain")) return; // з Word чи Excel у буфері є і текст, і його знімок: вставляємо текст
    e.preventDefault(); addFiles(files);
  });
  const dragged = (e) => here() && e.dataTransfer && [...e.dataTransfer.types].includes("Files"), mark = (on) => main.classList.toggle("msgover", on);
  // на всю сторінку: файл, кинутий повз форму, браузер відкрив би замість неї
  document.addEventListener("dragover", (e) => { if (!dragged(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; mark(true); });
  document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) mark(false); });
  document.addEventListener("drop", (e) => { mark(false); if (!dragged(e)) return; e.preventDefault(); addFiles([...e.dataTransfer.files]); });

  return {
    id: ID, label: "Повідомлення", view,
    click: {
      "msg-send": send, "msg-clear": () => { clear(); $("#msgTitle").focus(); }, "msg-connect": (b) => S.connect(b.dataset.key),
      "msg-copy": () => { const t = M.compose(st); if (t) A.copyText(t); else note("Напишіть текст.", true); },
      "msg-pick": () => $("#msgFile").click(),
      "msg-rm": (b) => { const i = st.img.findIndex((x) => String(x.id) === b.dataset.key); drop(st.img.splice(i, i < 0 ? 0 : 1)); note(""); A.render(); },
      "msg-open": (b) => { const k = b.dataset.key; if (!st.open.delete(k)) st.open.add(k); A.render(); },
      "msg-all": () => { st.all = true; A.render(); }, "msg-reuse": (b) => reuse(b.dataset.key),
    },
    change: {
      "msg-file": (el) => { const files = [...el.files]; el.value = ""; if (files.length) addFiles(files); },
      "msg-to": (el) => { if (el.checked) st.off.delete(el.dataset.key); else st.off.add(el.dataset.key); note(""); A.render(); },
    },
  };
});
