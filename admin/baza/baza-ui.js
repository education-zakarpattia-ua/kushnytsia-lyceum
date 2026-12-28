/*
 * Вікна бази ліцею: увімкнути, створити пароль, відкрити, надрукувати запасний ключ, список людей. Спільні для сторінок «Секретар» і «Робота завуча».
 *
 * BazaUI.create({
 *   base: Baza.create(…), dlg — елемент <dialog>, print(документ у блоках docx.js), toast(текст),
 *   what: { of: "секретаря", now: [рядки: що зміниться, коли базу ввімкнуть], data: чиї дані лежатимуть },
 *   blank() — на цьому комп'ютері журналу ще немає (тоді без «Запам'ятати» після закриття вкладки тут нічого не лишиться),
 *   onOpen({ guest }) — базу відкрито: під'єднати журнал; onMode(стан, помилка) — змінився стан; onLeave() — прибрати журнал із цього комп'ютера; stop() — чому зараз вийти не можна (текст),
 *   about() — рядок «звірено о 14:05» для вікна бази; more() → { html, acts: { ім'я: дія } } — ще один блок у ньому (кнопки data-act)
 * }) →
 *   check({ ask }) — спитати сервер про стан; базу, пароль якої запам'ятовано, одразу відкрити; ask — за потреби показати вікно пароля
 *   open()         — вікно «База даних» (меню «Ще»)
 *   mode()         — "" ще не відомо | "off" не ввімкнено | "setup" немає пароля | "locked" потрібен пароль | "open" | "denied" немає в списку | "err"
 *   ready()        — перед тим, як узяти номер: за потреби спитати пароль → false, якщо без пароля не можна
 */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const say = (text) => Object.assign(new Error(text), { code: "say" }); // чого бракує у вікні: це не збій, у консоль не пишемо
  const day = (iso) => new Date(iso).toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric" });

  function create(o) {
    const B = o.base, dlg = o.dlg, of = o.what.of, $ = (s) => dlg.querySelector(s);
    let mode = "", S = null, error = null, asking = null, looking = null, work = null; // стан бази, остання відповідь сервера, помилка; відкрите вікно пароля; запит про стан; під'єднання журналу

    // ---------- вікно ----------
    // кнопки { label, cls, act }: act повертає false — вікно лишається; помилку показуємо в ньому ж. stay — закрити можна лише кнопкою. → коли вікно закрито
    // подія close запізнюється, особливо в неактивній вкладці: ту, що лишилася від попереднього вікна, пропускаємо
    const closed = () => new Promise((res) => { const f = () => { if (dlg.open) return; dlg.removeEventListener("close", f); res(); }; dlg.addEventListener("close", f); });
    for (const t of ["cancel", "keydown"]) dlg.addEventListener(t, (e) => { if ($("[data-stay]") && (t === "cancel" || e.key === "Escape")) e.preventDefault(); });
    function show(title, body, buttons, x = {}) {
      dlg.innerHTML = `<div class="dh"><h3>${esc(title)}</h3>${x.stay ? "" : '<button class="x" data-close type="button" aria-label="Закрити">×</button>'}</div>
        <div class="db bz"${x.stay ? " data-stay" : ""}>${body}<p class="small err-text" id="bzMsg" role="alert"></p></div>
        <div class="df">${buttons.map((b, i) => `<button type="button" class="btn ${b.cls || ""}" data-bz="${i}">${esc(b.label)}</button>`).join("")}</div>`;
      const run = async (act, el) => {
        if (dlg.querySelector("[data-busy]")) return;               // друге натискання, поки триває перше
        const all = dlg.querySelectorAll("button, input"), off = [...all].filter((e) => e.disabled);
        el.dataset.busy = "1"; all.forEach((e) => { e.disabled = true; }); $("#bzMsg").textContent = "";
        try { if ((await act()) !== false && el.isConnected) dlg.close(); } catch (e) { if (typeof e.code !== "string") console.error(e); if (el.isConnected) message(e); }
        if (el.isConnected) { delete el.dataset.busy; all.forEach((e) => { e.disabled = off.includes(e); }); if (dlg.open && !dlg.contains(document.activeElement)) el.focus(); }
      };
      dlg.onclick = (e) => {
        if (e.target.closest("[data-close]")) { dlg.close(); return; }
        const b = e.target.closest("[data-bz]"), a = e.target.closest("[data-act]");
        if (b) { const f = buttons[+b.dataset.bz]; run(f.act || (() => {}), b); } else if (a) run(() => x.acts[a.dataset.act](a), a);
      };
      $(".db").onkeydown = (e) => { if (e.key !== "Enter" || e.target.nodeName !== "INPUT" || e.target.type === "checkbox") return; e.preventDefault(); const p = $(e.target.dataset.enter || ".df .primary"); if (p && !p.disabled) p.click(); };
      if (!dlg.open) dlg.showModal();
      if (x.bind) x.bind();
      return closed();
    }
    function message(e) {
      const el = $("#bzMsg");
      el.innerHTML = `${esc((e && e.message) || e)}${e && e.code === "auth" ? ' <a href="../" target="_blank" rel="noopener">Відкрити адмін-панель</a>' : ""}`;
      if (e && e.code === "wrongpass" && $("#bzP1")) { $("#bzP1").disabled = false; $("#bzP1").select(); }
    }
    const free = async () => { while (dlg.open) await closed(); }; // не перебивати вікно, у якому щось пишуть
    const chk = (id, label, on) => `<label class="chk"><input type="checkbox" id="${id}"${on ? " checked" : ""}> <span>${label}</span></label>`;
    // схований логін — щоб браузер не сплутав цей пароль зі спільним паролем планувальника
    const pass = (n, label, fresh) => `<label class="field"><span>${label}</span><input type="password" id="bzP${n}" autocomplete="${fresh ? "new" : "current"}-password" spellcheck="false" maxlength="200"></label>`;
    const user = `<input class="bzu" type="text" autocomplete="username" value="база ${esc(of)}" tabindex="-1" aria-hidden="true" readonly>`;
    const see = () => { $("#bzSee").onchange = () => ["#bzP1", "#bzP2"].forEach((s) => { if ($(s)) $(s).type = $("#bzSee").checked ? "text" : "password"; }); };
    const remember = () => `${chk("bzRem", "Запам'ятати на цьому комп'ютері", !o.blank())}<small class="tip">${o.blank() ? "Поставте позначку, якщо це ваш робочий комп'ютер. Без неї тут нічого не лишиться, коли закриєте вкладку." : "Зніміть позначку, якщо цим комп'ютером користуються й інші: тоді пароль треба буде вводити щоразу."}</small>`;

    // ---------- стан ----------
    function set(m, e) { const was = `${mode} ${error && error.code}`; mode = m; error = e || null; if (o.onMode && was !== `${mode} ${error && error.code}`) o.onMode(mode, error); }
    const look = () => (looking = looking || (async () => {
      const was = mode;
      try { S = await B.state(); } catch (e) { if (typeof e.code !== "string") console.error(e); set("err", e); return; }
      set(S.mode);
      if (mode === "open" && was !== "open") await (work = o.onOpen({ guest: false }));
    })().finally(() => { looking = null; }));
    const shut = () => mode === "locked" || mode === "setup";
    async function check(x = {}) {
      await look();
      if (x.ask && shut()) { await free(); if (shut()) await ask(); }
      return mode;
    }
    const ask = () => (asking = asking || (mode === "setup" ? setup() : unlock()).finally(() => { asking = null; }));
    // пароль щойно введено: чи лишати тут журнал
    async function opened(keep) { const guest = !keep && o.blank(); S.mode = "open"; set("open"); await (work = o.onOpen({ guest })); }

    // ---------- пароль ----------
    const unlock = () => show("Пароль бази", `${user}<p>Журнал ${esc(of)} — у захищеній базі. Введіть її пароль.</p>${pass(1, "Пароль")}<div class="bzs">${chk("bzSee", "Показати пароль")}${remember()}</div><p><button type="button" class="lnk" data-act="forgot">Забули пароль?</button></p>`,
      [{ label: "Не зараз" }, { label: "Відкрити", cls: "primary", act: async () => { if (!$("#bzP1").value.trim()) throw say("Введіть пароль."); const keep = $("#bzRem").checked; await B.unlock($("#bzP1").value, keep); dlg.close(); await opened(keep); } }],
      { acts: { forgot: () => { forgot(); return false; } }, bind: () => { see(); $("#bzP1").focus(); } });

    // новий пароль: форма спільна для першого пароля й для зміни
    const newPass = (title, text, ok, act, back) => show(title, `${user}${text}${pass(1, "Пароль", true)}${pass(2, "Ще раз", true)}<div class="bzs"><div class="row"><button type="button" class="btn small" data-act="gen">Придумати за мене</button>${chk("bzSee", "Показати")}</div>${remember()}</div><p class="help">Щонайменше 10 символів, найкраще — кілька слів. Скажіть пароль особисто й лише тим, хто веде журнал.</p>`,
      [back || { label: "Не зараз" }, { label: ok, cls: "primary", act: async () => {
        const p = $("#bzP1").value, bad = window.Baza.weak(p);
        if (bad) throw say(bad);
        if (p !== $("#bzP2").value) throw say("Паролі не збігаються.");
        return act(p, $("#bzRem").checked);
      } }],
      { acts: { gen: () => { const p = window.Baza.invent(); $("#bzP1").value = $("#bzP2").value = p; $("#bzSee").checked = true; $("#bzSee").onchange(); return false; } }, bind: () => { see(); $("#bzP1").focus(); } });
    const setup = () => newPass("Пароль бази", `<p>Базу ${esc(of)} ввімкнено, і ви в її списку. Придумайте пароль: сторінка спитає його на кожному новому комп'ютері.</p>`, "Створити пароль", async (p, keep) => {
      let key;
      try { key = await B.createPassword(p, keep); } catch (e) { if (e.code !== "exists") throw e; dlg.close(); await check({ ask: true }); return; } // хтось зі списку випередив
      await spare(key, "Пароль створено.");
      await opened(keep);
    });
    // запасний ключ показуємо один раз: закрити вікно можна, лише коли його збережено
    const spare = (key, lead) => show("Запасний ключ", `<p><b>${lead}</b> Якщо його забудуть, журнал відкриє лише цей запасний ключ. Надрукуйте його й віддайте директорові в сейф. Удруге сторінка його не покаже.</p>
      <p class="bzkey">${key.split("-").map((x) => `<span>${x}</span>`).join(" ")}</p><p><button type="button" class="btn" data-act="print">Надрукувати</button></p>${chk("bzOk", "Ключ надруковано або переписано на папір")}`,
      [{ label: "Готово", cls: "primary" }],
      { stay: true, acts: { print: () => { o.print(sheet(key)); return false; } }, bind: () => { const b = $(".df .primary"); b.disabled = true; $("#bzOk").onchange = () => { b.disabled = !$("#bzOk").checked; }; } })
      .then(() => { const p = document.getElementById("print"); if (p) p.innerHTML = ""; }); // щоб ключ не надрукувався ще раз замість іншого аркуша
    function sheet(key) {
      const g = key.split("-"), p = (text, x) => Object.assign({ type: "p", text, size: 12, align: "both", after: 8 }, x);
      return { margins: [25, 20, 20, 25], blocks: [p(`Запасний ключ до бази ${of}`, { bold: true, size: 18, align: "center", after: 4 }), p(`Кушницький ліцей. Створено ${day(new Date())}, @${S.me.login}`, { align: "center", after: 24 }),
        p(g.slice(0, 4).join(" \u00a0 "), { bold: true, size: 20, align: "center", after: 10 }), p(g.slice(4).join(" \u00a0 "), { bold: true, size: 20, align: "center", after: 26 }),
        p("Аркуш зберігає директор у сейфі. Він потрібен, лише коли забуто пароль бази."),
        p("Як ним скористатися: відкрийте сторінку на будь-якому комп'ютері, у вікні «Пароль бази» натисніть «Забули пароль?», впишіть ці 48 цифр і придумайте новий пароль. Відкрити базу зможе лише людина з її списку, тож сам аркуш нічого не відкриває."),
        p("Якщо аркуш загубився: «Ще» → «База даних» → «Новий запасний ключ». Після цього старий аркуш не діє, його треба знищити.")] };
    }
    const forgot = () => show("Забули пароль", `<p>Впишіть запасний ключ з аркуша, який зберігає директор: 48 цифр.</p><label class="field"><span>Запасний ключ</span><input id="bzK" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="000000 000000 000000 …"></label>
      <p class="help">Немає аркуша? Знайдіть комп'ютер, на якому журнал відкривається без пароля. На ньому: «Ще» → «База даних» → «Змінити пароль».</p>`,
      [{ label: "Назад", act: () => { unlock(); return false; } }, { label: "Далі", cls: "primary", act: async () => {
        await B.unlockSpare($("#bzK").value);
        newPass("Новий пароль", "<p>Ключ підійшов. Придумайте новий пароль бази. Аркуш із запасним ключем поверніть у сейф: він діятиме й далі.</p>", "Зберегти пароль", async (p, keep) => { await B.changePassword(p, keep); dlg.close(); o.toast("Пароль змінено"); await opened(keep); });
        return false;
      } }], { bind: () => $("#bzK").focus() });

    // ---------- люди ----------
    const people = () => {
      const adm = S.me.admin, list = S.people || [];
      return `<h4>Хто відкриває базу</h4><ul class="bzp">${list.map((p) => `<li><b>@${esc(p.login)}</b><span class="muted small">з ${day(p.at)}</span>${adm ? `<button type="button" class="x" data-act="del" data-uid="${p.uid}" data-login="${esc(p.login)}" aria-label="Прибрати ${esc(p.login)}">×</button>` : ""}</li>`).join("")}</ul>
        ${adm ? `<div class="bza"><label class="field"><span>Додати людину: її логін на GitHub</span><input id="bzLogin" autocomplete="off" spellcheck="false" data-enter="[data-act=add]"${list.some((p) => p.login === S.me.login) ? "" : ` value="${esc(S.me.login)}"`}></label><button type="button" class="btn" data-act="add">Додати</button></div>` : ""}`;
    };
    const acts = {
      add: async () => {
        const login = $("#bzLogin").value.trim();
        if (!login) throw say("Впишіть логін.");
        await B.add(login);
        await again();
        o.toast(`Додано @${login.replace(/^@/, "")}`);
        return false;
      },
      del: async (b) => {
        const login = b.dataset.login;
        show(`Прибрати @${login}?`, `<p>Базу ${esc(of)} ця людина більше не відкриє.</p><p class="help">Те, що вже є на її комп'ютері, лишиться там. Пароль вона знає, тож потім змініть його.</p>`,
          [{ label: "Скасувати", act: async () => { await again(); return false; } }, { label: "Прибрати", cls: "danger", act: async () => { await B.remove(+b.dataset.uid); await again(); return false; } }]);
        return false;
      },
      pass: () => { newPass("Новий пароль", `<p>На комп'ютерах, де пароль запам'ятали, журнал відкриватиметься й далі. На решті сторінка спитає новий.</p>`, "Змінити пароль", async (p, keep) => { await B.changePassword(p, keep); o.toast("Пароль змінено"); }, { label: "Скасувати" }); return false; },
      spare: () => {
        show("Новий запасний ключ", "<p>Попередній аркуш після цього не діятиме, а пароль лишиться той самий.</p>", [{ label: "Скасувати" }, { label: "Зробити новий", cls: "primary", act: async () => { spare(await B.changeSpare(), "Новий запасний ключ готовий, попередній більше не діє."); return false; } }]);
        return false;
      },
      leave: () => {
        const no = o.stop();
        if (no) throw say(no);
        show("Вийти на цьому комп'ютері?", `<p>Журнал зникне з цього комп'ютера, а в базі лишиться. Щоб відкрити його тут знову, потрібен буде пароль.</p>`, [{ label: "Скасувати" }, { label: "Вийти", cls: "danger", act: async () => { B.forget(); await o.onLeave(); location.reload(); } }]);
        return false;
      },
    };
    async function again() { await look(); view(); }

    // ---------- вікно «База даних» ----------
    function view() {
      const title = `База ${of}`, ok = [{ label: "Закрити", cls: "primary" }];
      if (shut()) return ask();
      const more = (o.more && o.more()) || { html: "", acts: {} };
      if (mode === "open") return show(title, `<p><b>Журнал — у базі.</b> ${esc(o.about())}</p>${people()}${more.html}<h4>Пароль і цей комп'ютер</h4><div class="row"><button type="button" class="btn" data-act="pass">Змінити пароль</button><button type="button" class="btn" data-act="spare">Новий запасний ключ</button><button type="button" class="btn" data-act="leave">Вийти на цьому комп'ютері</button></div>`, ok, { acts: Object.assign({}, acts, more.acts) });
      if (mode === "denied") return show(title, S.me.admin ? `<p>Базу ввімкнено, але вас у її списку немає, тож журналу ви не бачите. Список можете змінити.</p>${people()}` : `<p>Журнал ${esc(of)} ведуть у базі, а вас у її списку немає.</p><p class="help">Попросіть власника сайту додати ваш логін: <b>${esc(S.me.login)}</b>.</p>`, ok, { acts });
      if (mode === "off") return S.me.admin ? turnOn(title) : show(title, `<p>Базу ще не ввімкнено.</p>${o.what.now.map((t) => `<p>${t}</p>`).join("")}<p class="help">Її вмикає власник сайту. Ось ваш логін для нього: <b>${esc(S.me.login)}</b>.</p>`, ok);
      return show(title, `<p>${esc((error && error.message) || "База не відповідає.")}</p>${error && error.code === "auth" ? '<p><a class="btn" href="../" target="_blank" rel="noopener">Відкрити адмін-панель</a></p>' : ""}`, [{ label: "Закрити" }, { label: "Спробувати ще раз", cls: "primary", act: async () => { await check(); if (mode === "err") throw error; view(); return false; } }]);
    }
    const turnOn = (title) => show(title, `${o.what.now.map((t) => `<p>${t}</p>`).join("")}<p class="help">Записи шифруються паролем ще на вашому комп'ютері: прочитати їх у базі не зможуть ні Cloudflare, ні власник сайту. Зберігається база в Європейському Союзі й нічого не коштує.</p>
      <label class="field"><span>Хто вестиме журнал: логін на GitHub</span><input id="bzLogin" autocomplete="off" spellcheck="false" value="${esc(S.me.login)}"></label><small class="tip">Зараз тут ваш. Якщо журнал веде інша людина, впишіть її логін. Пароль бази придумає той, кого додасте першим.</small>
      ${chk("bzDir", `Директор знає, що в цій базі зберігатимуться ${esc(o.what.data)}, і погодився`)}`,
      [{ label: "Скасувати" }, { label: "Увімкнути", cls: "primary", act: async () => {
        const login = $("#bzLogin").value.trim();
        if (!login) throw say("Впишіть логін.");
        if (!$("#bzDir").checked) throw say("Спершу домовтеся з директором і поставте позначку.");
        await B.add(login);
        await look();
        if (mode !== "denied") view(); else show(title, `<p><b>Базу ввімкнено для @${esc(login.replace(/^@/, ""))}.</b> Хай ця людина відкриє сторінку зі свого комп'ютера: її зустріне вікно «Пароль бази».</p>${people()}`, [{ label: "Закрити", cls: "primary" }], { acts });
        return false;
      } }]);
    async function open() {
      if (mode !== "open" || S.me.admin) await check();             // список людей міг змінитися
      return view();
    }
    async function ready() {
      if (looking) await Promise.race([looking, new Promise((res) => setTimeout(res, 6000))]); // сторінку щойно відкрито: чи є база, ще не відомо
      if (shut()) { await ask(); await new Promise((res) => setTimeout(res, 0)); await work; }
      return mode !== "locked";
    }
    // зв'язок з'явився — питаємо ще раз; пароль введено в іншій вкладці — тут питати вже не треба
    window.addEventListener("online", () => { if (mode === "err") check(); });
    setInterval(() => { if (mode === "err" && !document.hidden && !dlg.open) check({ ask: true }); }, 60000);
    window.addEventListener("storage", (e) => { if (e.key && e.key === `kushnytsia-baza:key:${B.base}` && e.newValue && shut()) { if (asking) dlg.close(); check(); } });
    return { check, open, ready, mode: () => mode, error: () => error, me: () => (S ? S.me : null) };
  }
  window.BazaUI = { create };
})();
