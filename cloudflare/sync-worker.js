// Cloudflare Worker «lyceum-sync»: вчасно запускає синхронізації сайту на GitHub (те саме, що кнопка «Run workflow»),
// бо розклад самого GitHub Actions ненадійний: запізнюється на години або пропускає запуски.
//
// Прокидається щогодини й о рівних годинах за Києвом (00:00, 02:00 … 22:00), у будь-який сезон, запускає
// обидві синхронізації. На GitHub вони стають у чергу одна за одною.
// Налаштування в Cloudflare (Workers & Pages → lyceum-sync → Settings):
//   • Variables and Secrets: секрет GITHUB_TOKEN — fine-grained токен GitHub, власник (Resource owner)
//     організація education-zakarpattia-ua, лише для цього репозиторію, з одним дозволом Actions: Read and write;
//   • Trigger events → Cron Triggers: 0 * * * *  (щогодини; зайві години Worker сам пропускає).
// Якщо запустити не вдалося, спрацювання в Cloudflare позначається помилкою, а причина є в журналі (Logs).
// Інструкція: README.md, розділ «Надійний запуск синхронізацій (Cloudflare)».

const REPO = "education-zakarpattia-ua/kushnytsia-lyceum";
const WORKFLOWS = ["sync-facebook.yml", "sync-ucoz.yml"];
const EVERY = 2;              // раз на скільки годин запускати; 1 — щогодини
const PAUSES = [5000, 20000]; // паузи перед повторними спробами, коли GitHub тимчасово не відповідає
const WHY = {
  401: "токен недійсний або прострочений",
  403: "у токена немає дозволу Actions: Read and write, або його ще не схвалила організація",
  404: "GitHub не бачить цього workflow, або токен не для цього репозиторію",
};

function kyivHour(time) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", hour: "2-digit", hourCycle: "h23" }).format(new Date(time)));
}

async function start(workflow, env) {
  for (let i = 0; ; i++) {
    let status = 0, text = "";
    try {
      const r = await fetch(`https://api.github.com/repos/${env.REPO || REPO}/actions/workflows/${workflow}/dispatches`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.GITHUB_TOKEN.trim()}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "lyceum-sync-worker",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: "main" }),
      });
      status = r.status;
      text = (await r.text()).slice(0, 200);
      if (r.ok) { console.log(`${workflow}: запущено`); return true; }
    } catch (e) { text = e.message; }
    const again = (!status || status === 429 || status >= 500) && i < PAUSES.length;
    console[again ? "warn" : "error"](`${workflow}: не запущено — ${WHY[status] || "GitHub не відповів як слід"} (${status || "немає зв'язку"}) ${text}`);
    if (!again) return false;
    await new Promise((ok) => setTimeout(ok, PAUSES[i]));
  }
}

export default {
  async scheduled(event, env) {
    const hour = kyivHour(event.scheduledTime);
    if (hour % EVERY) { console.log(`Київ, ${hour}:00 — синхронізація о рівній годині, чекаю.`); return; }
    if (!env.GITHUB_TOKEN) throw new Error("Не задано секрет GITHUB_TOKEN: синхронізації не запущено (README, «Надійний запуск синхронізацій»).");
    let failed = 0;
    for (const w of WORKFLOWS) if (!(await start(w, env))) failed++;
    if (failed) throw new Error(`Не запущено синхронізацій: ${failed} з ${WORKFLOWS.length}. Причина — у попередніх рядках журналу.`);
  },
  // Публічна адреса Worker'у не потрібна. Якщо її ввімкнути, вона нічого не запускає.
  async fetch() {
    return new Response("lyceum-sync: запускає синхронізації за розкладом.", { headers: { "content-type": "text/plain; charset=utf-8" } });
  },
};
